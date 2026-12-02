/**
 * ledger.mjs —— 任务账本统一原子读写、并发安全落盘与零记忆上下文自动推断。
 *
 * 账本统一存于主仓 `<mainRoot>/.worktrees/.state/tasks/<taskId>.json`，
 * 支持显式 `--task` -> CWD worktree -> 当前分支 -> `--pr`/`--issue` -> 唯一未闭环任务推断。
 */

import { existsSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { randomBytes } from 'node:crypto'

import { parseDocFrontmatter } from './doc-frontmatter.mjs'
import {
  readPlanningProvenanceIndex,
  recordPlanningProvenanceCore,
  verifyPlanningProvenance,
} from './doc-approval.mjs'
import {
  canonicalPath, gitRun, posixPath, readJsonSafe, readTextSafe, resolveRepoRoots, samePath, withFileLock, withFileLockSync, writeJsonAtomic,
} from './git.mjs'
import { hasDotGitInAncestors, readHeadFast, resolveCommonGitDir, resolveGitDirFast } from './git-fast.mjs'
import { parseIssueNumbers, parsePrNumber } from './github-parse.mjs'
import { resolveStateLocksDir } from './state-paths.mjs'

export { readPlanningProvenanceIndex, verifyPlanningProvenance }

export const LEDGER_SCHEMA_VERSION = 1
export const TERMINAL_TASK_STATUSES = Object.freeze(new Set(['cleaned', 'aborted']))

/** 将历史或新账本在内存中归一至最新 schemaVersion（零下游版本分支）。 */
export function normalizeLedgerSchema(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw
  const deliveryKind = raw.deliveryKind === 'plan-only' ? 'plan-only' : 'impl'
  const claimEpoch = Number.isInteger(Number(raw.claimEpoch)) && Number(raw.claimEpoch) >= 0 ? Number(raw.claimEpoch) : 0
  return {
    ...raw,
    schemaVersion: LEDGER_SCHEMA_VERSION,
    deliveryKind,
    claimEpoch,
    externalRef: raw.externalRef ?? null,
    plannedAt: raw.plannedAt ?? null,
    workspaceTopology: raw.workspaceTopology ?? null,
    stagnation: raw.stagnation ?? null,
  }
}
export const TERMINAL_DOC_STATUSES = Object.freeze(new Set(['implemented', 'done', 'archived', 'superseded', 'dropped']))
const PRE_SUBMIT_STATUSES = new Set(['planned', 'planning', 'started', 'claimed', 'released', 'sandbox-iterating', 'sandbox-ready-to-promote', 'sandbox-needs-spec'])
const OPEN_TASK_STATUSES = new Set(['planned', 'planning', 'starting', 'started', 'claimed', 'released', 'sandbox-iterating', 'sandbox-ready-to-promote', 'sandbox-needs-spec', 'finalized', 'verified', 'verify-failed', 'submitted', 'rework', 'review-ready', 'awaiting-upstream-merge', 'local-ready'])

/**
 * 单源任务活性分类：`'active' | 'terminal-pending-cleanup' | 'terminal'`。
 * 将 `'merged'` 与工作树缺失/已归档/主线已前进的孤儿任务归入 `'terminal-pending-cleanup'`，
 * 从活跃任务集中剥离，仅在 `pendingCleanupTasks` 提示而不阻塞 `flow next` / `resolveTaskContext`。
 */
export function classifyTaskLiveness(ledger, { repoRoot = null, graph = null, headOid = undefined } = {}) {
  if (!ledger || typeof ledger !== 'object') return 'terminal'
  const status = String(ledger.status ?? '').trim().toLowerCase()
  if (TERMINAL_TASK_STATUSES.has(status)) return 'terminal'
  if (status === 'merged') return 'terminal-pending-cleanup'

  if (status === 'starting') {
    const startTs = Date.parse(ledger.updatedAt || ledger.startedAt || '')
    if (Number.isFinite(startTs) && (Date.now() - startTs) < 60_000) return 'active'
  }

  if (repoRoot) {
    if (ledger.worktreePath && !existsSync(resolve(repoRoot, ledger.worktreePath))) {
      return 'terminal-pending-cleanup'
    }
    if (ledger.isolation === 'review-pr' && ledger.reviewWorktreePath && !existsSync(resolve(repoRoot, ledger.reviewWorktreePath))) {
      return 'terminal-pending-cleanup'
    }
    if (
      ledger.isolation === 'in-place'
      && !ledger.worktreePath
      && status === 'started'
      && !ledger.claimedAt
      && !ledger.finalized
      && !ledger.verifiedHead
      && ledger.branch
      && ledger.baseBranch
      && ledger.branch === ledger.baseBranch
      && ledger.baseSha
    ) {
      const curHead = headOid !== undefined ? headOid : (readHeadFast(resolveGitDirFast(repoRoot))?.oid ?? null)
      if (curHead && ledger.baseSha !== curHead) return 'terminal-pending-cleanup'
    }
  }

  if (PRE_SUBMIT_STATUSES.has(status)) {
    const boundDoc = ledger.specFile || (!ledger.specFile ? ledger.todoFile : null)
    if (boundDoc && graph?.slices) {
      const normBound = posixPath(boundDoc)
      const hit = graph.slices.find((s) => posixPath(s.rel) === normBound || (ledger.taskId && s.key === ledger.taskId))
      if (hit && (hit.archived || hit.done || TERMINAL_DOC_STATUSES.has(String(hit.status ?? '').toLowerCase()))) {
        return 'terminal-pending-cleanup'
      }
    } else if (boundDoc && repoRoot) {
      const absDoc = resolve(repoRoot, boundDoc)
      if (existsSync(absDoc)) {
        const fm = parseDocFrontmatter(readTextSafe(absDoc) ?? '')
        if (TERMINAL_DOC_STATUSES.has(String(fm.data?.status ?? '').toLowerCase())) {
          return 'terminal-pending-cleanup'
        }
      } else if (ledger.archivedSpecFile || ledger.archivedTodoFile) {
        return 'terminal-pending-cleanup'
      }
    }
  }

  return 'active'
}

/**
 * 发一枚独立审查令牌。**只由 `flow next` 在 `needs-review` 阶段调用。**
 *
 * 令牌的形状刻意不透明（前缀 `pf-rv-` 便于在日志里认出来，其余是随机字节），
 * 它不承载任何可推导的信息：能推导的东西就等于能自己造。
 */
export function issueReviewToken(round, { reviewerId = null, headSha = null } = {}) {
  const bytes = randomBytes(18)
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  return {
    token: `pf-rv-${hex}`,
    round: Number(round) || 1,
    reviewerId: reviewerId ? String(reviewerId).trim() : null,
    headSha: headSha ? String(headSha).trim() : null,
    issuedAt: new Date().toISOString(),
    consumedAt: null,
  }
}

/**
 * 取这一轮的一次性审查令牌：有未消费且绑定一致的就复用，否则重发并写回账本。
 *
 * @returns {{ token: string, entry: object, issued: boolean }}
 */
export function ensureReviewToken(mainRoot, ledger, round, { reviewerId = null, headSha = null } = {}) {
  const wantReviewer = reviewerId ? String(reviewerId).trim().toLowerCase() : null
  const wantHead = headSha ? String(headSha).trim() : null
  let result = null
  const { ledger: saved } = updateTaskLedgerSync(mainRoot, ledger.taskId, (cur) => {
    const list = Array.isArray(cur?.reviewTokens) ? cur.reviewTokens : []
    const existing = list.find((t) => {
      if (!t || Number(t.round) !== Number(round) || t.consumedAt || t.revokedAt) return false
      if (t.headSha && wantHead && t.headSha !== wantHead) return false
      if (t.reviewerId && wantReviewer && String(t.reviewerId).trim().toLowerCase() !== wantReviewer) return false
      return true
    })
    if (existing) {
      let changed = false
      if (wantHead && !existing.headSha) { existing.headSha = wantHead; changed = true }
      if (reviewerId && !existing.reviewerId) { existing.reviewerId = String(reviewerId).trim(); changed = true }
      result = { token: existing.token, entry: existing, issued: false }
      return changed ? { reviewTokens: list } : undefined
    }
    const entry = issueReviewToken(round, { reviewerId, headSha })
    const nextTokens = [...list, entry]
    result = { token: entry.token, entry, issued: true }
    return { reviewTokens: nextTokens }
  }, { createIfMissing: true, defaults: ledger })
  if (ledger && typeof ledger === 'object') ledger.reviewTokens = saved.reviewTokens
  return result
}

/**
 * 消费一枚令牌。校验令牌存在、未消费、round 一致，以及绑定的 headSha / reviewerId 一致。
 */
export function consumeReviewToken(ledger, token, round, { reviewerId = null, headSha = null } = {}) {
  const value = String(token ?? '').trim()
  if (!value) return { ok: false, reason: 'MISSING_REVIEW_TOKEN' }
  const list = Array.isArray(ledger?.reviewTokens) ? ledger.reviewTokens : []
  const hit = list.find((t) => t && t.token === value)
  if (!hit) return { ok: false, reason: 'UNKNOWN_REVIEW_TOKEN' }
  if (hit.consumedAt) return { ok: false, reason: 'REVIEW_TOKEN_ALREADY_CONSUMED' }
  if (hit.revokedAt) return { ok: false, reason: `REVIEW_TOKEN_REVOKED: 令牌已因 reopen 撤销（${hit.revokedReason || hit.revokedAt}），请重跑 flow.mjs next 获取新令牌` }
  if (Number(hit.round) !== Number(round)) {
    return { ok: false, reason: `REVIEW_TOKEN_ROUND_MISMATCH: 令牌是 Round ${hit.round} 的，当前记 Round ${round}` }
  }
  const gotHead = headSha ? String(headSha).trim() : null
  if (hit.headSha && gotHead && hit.headSha !== gotHead) {
    return {
      ok: false,
      code: 'BLOCKED_REVIEW_TOKEN_BINDING',
      reason: `REVIEW_TOKEN_HEAD_MISMATCH: 令牌绑定 HEAD=${hit.headSha.slice(0, 7)}，当前 HEAD=${gotHead.slice(0, 7)}，请重跑 flow.mjs next 刷新令牌`,
    }
  }
  const gotReviewer = reviewerId ? String(reviewerId).trim().toLowerCase() : null
  if (hit.reviewerId && gotReviewer && String(hit.reviewerId).trim().toLowerCase() !== gotReviewer) {
    return {
      ok: false,
      code: 'BLOCKED_REVIEW_TOKEN_BINDING',
      reason: `REVIEW_TOKEN_REVIEWER_MISMATCH: 令牌绑定审查人=${hit.reviewerId}，当前传参=${reviewerId}`,
    }
  }
  hit.consumedAt = new Date().toISOString()
  return { ok: true, entry: hit }
}

/** `flow rework --reopen` 时原子撤销未消费审查令牌并重置已提交/通过状态。 */
export function revokeUnconsumedReviewTokens(ledger, reason = 'manual reopen') {
  const reopenAt = new Date().toISOString()
  const cleanReason = String(reason ?? '').trim() || 'manual reopen'
  let revokedCount = 0
  if (Array.isArray(ledger.reviewTokens)) {
    ledger.reviewTokens = ledger.reviewTokens.map((tok) => {
      if (!tok || tok.consumedAt || tok.revokedAt) return tok
      revokedCount += 1
      return { ...tok, revokedAt: reopenAt, revokedReason: cleanReason }
    })
  }
  ledger.reviewPassed = false
  ledger.reviewPassedHead = null
  ledger.submitted = false
  ledger.localReady = false
  ledger.reopenedAt = reopenAt
  ledger.reopenReason = cleanReason
  ledger.reopenHistory = [...(Array.isArray(ledger.reopenHistory) ? ledger.reopenHistory : []), { at: reopenAt, reason: cleanReason, revokedTokensCount: revokedCount }]
  return revokedCount
}

/** 校验并清洗 taskId，兼容 ASCII 与中文字符，防止路径穿越。 */
export function sanitizeTaskId(taskId) {
  const raw = String(taskId ?? '').trim().normalize('NFC')
  if (!raw || raw.includes('..') || /[/\\:\0\s]/.test(raw) || !/^[\p{L}\p{N}][\p{L}\p{N}._-]{0,80}$/u.test(raw)) {
    throw new Error(`非法的 taskId：「${raw}」（仅允许字母/中文/数字、点、下划线、连字符）`)
  }
  return raw
}

function defaultSlug(text) {
  return String(text ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'task'
}

/** 返回任务账本绝对路径：.worktrees/.state/tasks/<taskId>.json */
export function taskLedgerPath(mainRoot, taskId) {
  return join(mainRoot, '.worktrees', '.state', 'tasks', `${sanitizeTaskId(taskId)}.json`)
}

export function normalizeExploredEvidence(raw) {
  if (!raw || typeof raw !== 'object') return null
  const at = typeof raw.at === 'string' && raw.at.trim() ? raw.at.trim() : null
  const tier = typeof raw.tier === 'string' && raw.tier.trim() ? raw.tier.trim() : null
  const symNum = Number(raw.symbolCount ?? raw.symbols ?? raw.indexedSymbols)
  if (!at || !tier || !Number.isFinite(symNum) || symNum < 0) return null
  const by = typeof raw.by === 'string' && raw.by.trim() ? raw.by.trim() : undefined
  const source = typeof raw.source === 'string' && raw.source.trim() ? raw.source.trim() : undefined
  const evRaw = raw.evergreenDocsCount
  const evergreenDocsCount = evRaw !== undefined && evRaw !== null && Number.isFinite(Number(evRaw)) && Number(evRaw) >= 0
    ? Math.floor(Number(evRaw))
    : undefined
  const fmRaw = raw.featureMapCount
  const featureMapCount = fmRaw !== undefined && fmRaw !== null && Number.isFinite(Number(fmRaw)) && Number(fmRaw) >= 0
    ? Math.floor(Number(fmRaw))
    : undefined
  return {
    at,
    tier,
    symbolCount: Math.floor(symNum),
    ...(by ? { by } : {}),
    ...(source ? { source } : {}),
    ...(evergreenDocsCount !== undefined ? { evergreenDocsCount } : {}),
    ...(featureMapCount !== undefined ? { featureMapCount } : {}),
  }
}

export function createExploredEvidence({
  at = new Date().toISOString(),
  tier = 'direct-read',
  symbolCount = 0,
  by,
  source = 'repo-map',
  evergreenDocsCount,
  featureMapCount,
} = {}) {
  return normalizeExploredEvidence({ at, tier, symbolCount, by, source, evergreenDocsCount, featureMapCount })
}

export function hasExploredEvidence(ledger) {
  return normalizeExploredEvidence(ledger?.explored) !== null
}

/** 构建符合跨模块统一契约的默认任务账本结构。 */
export function createDefaultLedger(partial = {}) {
  const taskId = sanitizeTaskId(partial.taskId)
  const role = partial.role ?? 'local-only'
  const deliveryKind = partial.deliveryKind === 'plan-only' ? 'plan-only' : 'impl'
  const claimEpoch = Number.isInteger(Number(partial.claimEpoch)) && Number(partial.claimEpoch) >= 0 ? Number(partial.claimEpoch) : 0
  return {
    schemaVersion: LEDGER_SCHEMA_VERSION,
    taskId,
    slug: partial.slug ?? defaultSlug(taskId),
    deliveryKind,
    claimEpoch,
    externalRef: partial.externalRef ?? null,
    plannedAt: partial.plannedAt ?? null,
    workspaceTopology: partial.workspaceTopology ?? null,
    acceptanceSource: partial.acceptanceSource ?? null,
    lowRiskBranchPassThrough: Boolean(partial.lowRiskBranchPassThrough),
    stagnation: partial.stagnation ?? null,
    caseType: partial.caseType ?? 3,
    tier: partial.tier ?? 2,
    isolation: partial.isolation ?? 'worktree',
    role,
    providerId: partial.providerId ?? (role === 'local-only' ? 'none' : null),
    branch: partial.branch ?? null,
    baseBranch: partial.baseBranch ?? null,
    baseSha: partial.baseSha ?? null,
    worktreePath: partial.worktreePath ?? null,
    reviewWorktreePath: partial.reviewWorktreePath ?? null,
    reviewWorktreeHead: partial.reviewWorktreeHead ?? null,
    depsMode: partial.depsMode ?? 'none',
    /**
     * 工具自己挂载的共享依赖相对路径清单（按工作位索引 + 扁平汇总）。
     * `cleanup` 只依实际挂盘清单逐条自动解绑，不靠 `depsMode === 'shared'` 一股脑放行。
     */
    mountedDeps: Array.isArray(partial.mountedDeps) ? partial.mountedDeps : [],
    mountedDepsByWorktree: (partial.mountedDepsByWorktree && typeof partial.mountedDepsByWorktree === 'object' && !Array.isArray(partial.mountedDepsByWorktree))
      ? partial.mountedDepsByWorktree
      : {},
    todoFile: partial.todoFile ?? null,
    specFile: partial.specFile ?? null,
    prdFile: partial.prdFile ?? null,
    archivedTodoFile: partial.archivedTodoFile ?? null,
    archivedSpecFile: partial.archivedSpecFile ?? null,
    archivedPrdFile: partial.archivedPrdFile ?? null,
    privateDocsDir: partial.privateDocsDir ?? null,
    linkedIssues: Array.isArray(partial.linkedIssues) ? partial.linkedIssues : [],
    /** 开工期确定性 Issue 绑定审计记录（reused / created / exempt）。 */
    issueBinding: partial.issueBinding && typeof partial.issueBinding === 'object' && !Array.isArray(partial.issueBinding)
      ? partial.issueBinding
      : null,
    /** 验收标准冻结指纹（批准时记录 C1..Cn 指纹，用于后续防漂移校验）。 */
    criteriaFingerprint: partial.criteriaFingerprint ?? null,
    criteriaFrozenFrom: partial.criteriaFrozenFrom ?? null,
    criteriaFrozenAt: partial.criteriaFrozenAt ?? null,
    issueContext: Array.isArray(partial.issueContext) ? partial.issueContext : [],
    issueContextUnavailable: Array.isArray(partial.issueContextUnavailable) ? partial.issueContextUnavailable : [],
    issueContextAck: partial.issueContextAck && typeof partial.issueContextAck === 'object'
      ? {
          issues: Array.isArray(partial.issueContextAck.issues) ? partial.issueContextAck.issues.map(Number).filter(Boolean) : [],
          reason: typeof partial.issueContextAck.reason === 'string' ? partial.issueContextAck.reason : '',
          at: typeof partial.issueContextAck.at === 'string' ? partial.issueContextAck.at : null,
          by: typeof partial.issueContextAck.by === 'string' ? partial.issueContextAck.by : null,
        }
      : null,
    prNumber: partial.prNumber ?? null,
    prState: partial.prState ?? null,
    prUrl: partial.prUrl ?? null,
    prTitleSource: partial.prTitleSource ?? null,
    prContext: partial.prContext && typeof partial.prContext === 'object' && !Array.isArray(partial.prContext)
      ? partial.prContext
      : null,
    prContextUnavailable: partial.prContextUnavailable && typeof partial.prContextUnavailable === 'object' && !Array.isArray(partial.prContextUnavailable)
      ? partial.prContextUnavailable
      : null,
    prBaseSha: partial.prBaseSha ?? null,
    prHeadSha: partial.prHeadSha ?? null,
    finalized: Boolean(partial.finalized),
    finalizedHead: partial.finalizedHead ?? null,
    verifiedHead: partial.verifiedHead ?? null,
    verifiedCmd: partial.verifiedCmd ?? null,
    verifiedMode: partial.verifiedMode ?? null,
    verifiedTarget: partial.verifiedTarget ?? null,
    verifiedDirtyHash: partial.verifiedDirtyHash ?? null,
    lastVerifyExitCode: partial.lastVerifyExitCode ?? null,
    visualFilesChanged: Array.isArray(partial.visualFilesChanged) ? partial.visualFilesChanged : [],
    empiricalVisualCheckRequired: Boolean(partial.empiricalVisualCheckRequired),
    visualVerifiedHead: partial.visualVerifiedHead ?? null,
    visualCheckEvidence: partial.visualCheckEvidence ?? null,
    /** 环境无法渲染时的诚实报阻说明（与 visualCheckEvidence 分离）。 */
    visualBlockedReason: partial.visualBlockedReason ?? null,
    implementerId: partial.implementerId ?? null,
    claimedBy: partial.claimedBy ?? null,
    reviewerId: partial.reviewerId ?? null,
    account: partial.account ?? null,
    verifiedPlatformLogin: Boolean(partial.verifiedPlatformLogin),
    agent: partial.agent ?? null,
    reviewEmpirical: partial.reviewEmpirical ?? null,
    /** 探索证据（flow next / flow merge / review-pack 共用单源形态）。 */
    explored: normalizeExploredEvidence(partial.explored),
    /** 独立审查的一次性令牌清单（由 flow next 签发，单次消费）。 */
    reviewTokens: Array.isArray(partial.reviewTokens) ? partial.reviewTokens : [],
    rounds: Array.isArray(partial.rounds) ? partial.rounds : [],
    lastReview: partial.lastReview ?? null,
    reviewPassed: Boolean(partial.reviewPassed),
    reviewPassedHead: partial.reviewPassedHead ?? null,
    humanApprovedStopLoss: Boolean(partial.humanApprovedStopLoss),
    humanApprovedReason: partial.humanApprovedReason ?? null,
    rebuts: Array.isArray(partial.rebuts) ? partial.rebuts : [],
    planning: Boolean(partial.planning),
    sandboxMode: Boolean(partial.sandboxMode),
    sandboxWorktreePath: partial.sandboxWorktreePath ?? null,
    promotedFromSandbox: Boolean(partial.promotedFromSandbox),
    promotedAt: partial.promotedAt ?? null,
    pocStatus: partial.pocStatus ?? null,
    planSyncKeys: Array.isArray(partial.planSyncKeys) ? partial.planSyncKeys : [],
    planCritique: (partial.planCritique && typeof partial.planCritique === 'object' && !Array.isArray(partial.planCritique))
      ? partial.planCritique
      : {},
    syncFailures: Array.isArray(partial.syncFailures) ? partial.syncFailures : [],
    status: partial.status ?? 'started',
    ...partial,
    explored: normalizeExploredEvidence(partial.explored),
    /** 历史实施者集合（含接管前的原认领人），供三处自审判定按「历史 ∪ 当前」比对。 */
    previousImplementers: Array.isArray(partial.previousImplementers) ? partial.previousImplementers.map(String) : [],
    implementers: Array.isArray(partial.implementers) ? partial.implementers : [],
    /** 关联的 E2E/阻塞升级工单号（flow merge 合并后自动关闭仍 OPEN 的升级工单）。 */
    escalatedIssues: Array.isArray(partial.escalatedIssues)
      ? [...new Set(partial.escalatedIssues.map(Number).filter((n) => Number.isInteger(n) && n > 0))]
      : [],
    taskId,
  }
}

/** 归一化参与人标识（去前导 `@`、小写）。 */
function normActor(value) {
  return String(value ?? '').trim().replace(/^@/, '').toLowerCase()
}

/**
 * 历史实施者集合 ∪ 当前实施者（去重保序）。
 *
 * 三处自审判定（代码审查、规划 Critique、作者即实施者）都按这份集合比对，
 * 不只看当前字段：一次接管就能让原实施者换个身份回来审自己的活。
 */
export function collectImplementerHistory(ledger) {
  const out = []
  const seen = new Set()
  const push = (v) => {
    const s = String(v ?? '').trim()
    if (!s) return
    const key = normActor(s)
    if (!key || seen.has(key)) return
    seen.add(key)
    out.push(s)
  }
  push(ledger?.implementerId)
  push(ledger?.claimedBy)
  for (const p of Array.isArray(ledger?.previousImplementers) ? ledger.previousImplementers : []) push(p)
  for (const imp of Array.isArray(ledger?.implementers) ? ledger.implementers : []) push(typeof imp === 'string' ? imp : imp?.actor)
  return out
}

/** 把即将被替换的实施者记进历史（接管与重新认领时调用）。 */
export function rememberPreviousImplementer(ledger, nextActor) {
  const out = []
  const seen = new Set()
  const nextKey = normActor(nextActor)
  const push = (v) => {
    const s = String(v ?? '').trim()
    if (!s) return
    const key = normActor(s)
    if (!key || key === nextKey || seen.has(key)) return
    seen.add(key)
    out.push(s)
  }
  for (const p of Array.isArray(ledger?.previousImplementers) ? ledger.previousImplementers : []) push(p)
  push(ledger?.implementerId)
  push(ledger?.claimedBy)
  return out
}

export function readTaskLedger(mainRoot, taskId) {
  const raw = readJsonSafe(taskLedgerPath(mainRoot, taskId))
  return raw ? normalizeLedgerSchema(raw) : null
}

/** 将 `mountSharedDeps` 实际挂载/已挂载的单元路径同步写入账本，供 `cleanup` 精确识别工具挂载。 */
export function recordMountedDepsInLedger(ledger, worktreeRel, mountResult) {
  if (!ledger || typeof ledger !== 'object') return []
  const rawList = Array.isArray(mountResult?.mountedPaths)
    ? mountResult.mountedPaths
    : [...(mountResult?.mounted ?? []), ...(mountResult?.alreadyMounted ?? [])].map((item) => (typeof item === 'string' ? item : item?.path))
  const normalizedPaths = [...new Set(
    rawList
      .map((p) => posixPath(String(p ?? '').trim()).replace(/^(?:\.\/)+/, '').replace(/^\/+|\/+$/g, ''))
      .filter((p) => p && p !== '.'),
  )].sort()
  const wtKey = posixPath(String(worktreeRel ?? '').trim()).replace(/^(?:\.\/)+/, '').replace(/\/+$/, '')
  const byWt = (ledger.mountedDepsByWorktree && typeof ledger.mountedDepsByWorktree === 'object' && !Array.isArray(ledger.mountedDepsByWorktree))
    ? { ...ledger.mountedDepsByWorktree }
    : {}
  if (wtKey) byWt[wtKey] = normalizedPaths
  ledger.mountedDepsByWorktree = byWt
  const flat = new Set()
  for (const arr of Object.values(byWt)) {
    if (Array.isArray(arr)) for (const p of arr) if (p) flat.add(p)
  }
  if (!wtKey) for (const p of normalizedPaths) flat.add(p)
  ledger.mountedDeps = [...flat].sort()
  return normalizedPaths
}

function writeTaskLedgerUnlocked(mainRoot, ledger) {
  const p = taskLedgerPath(mainRoot, ledger.taskId)
  const existing = readJsonSafe(p)
  const safeInput = { ...ledger }
  if (existing?.status === 'merged' && !['merged', 'cleaned'].includes(String(safeInput.status ?? '').toLowerCase())) {
    safeInput.status = 'merged'
    if (existing.prState === 'MERGED' && (!safeInput.prState || String(safeInput.prState).toUpperCase() === 'UNKNOWN')) {
      safeInput.prState = 'MERGED'
    }
  }
  const stamped = {
    ...createDefaultLedger(safeInput),
    updatedAt: new Date().toISOString(),
  }
  if (!stamped.createdAt) stamped.createdAt = stamped.updatedAt
  writeJsonAtomic(p, stamped)
  return p
}

function resolveLedgerLockDir(mainRoot) {
  return resolveStateLocksDir(mainRoot)
}

function finalizeLedgerPatchUnlocked(mainRoot, id, base, nextRaw) {
  if (nextRaw === undefined) return { ledger: base, path: taskLedgerPath(mainRoot, id) }
  const next = { ...(nextRaw ?? {}) }
  if (base.status === 'merged' && next.status !== undefined && !['merged', 'cleaned'].includes(String(next.status).toLowerCase())) {
    next.status = 'merged'
    if (base.prState === 'MERGED' && String(next.prState ?? '').toUpperCase() === 'UNKNOWN') {
      next.prState = 'MERGED'
    }
  }
  const merged = createDefaultLedger({ ...base, ...next, taskId: id })
  const path = writeTaskLedgerUnlocked(mainRoot, merged)
  return { ledger: readTaskLedger(mainRoot, id) ?? merged, path }
}

/** 加锁同步兼容写封装：内部经与 `updateTaskLedger` 相同的互斥锁落盘，供尚未迁移的同步调用方平滑过渡。 */
export function writeTaskLedger(mainRoot, ledger) {
  const id = sanitizeTaskId(ledger.taskId)
  const lockPath = join(resolveLedgerLockDir(mainRoot), `ledger-${id}.lock`)
  return withFileLockSync(lockPath, () => writeTaskLedgerUnlocked(mainRoot, { ...ledger, taskId: id }))
}

/** 同步原子读取、局部转换并写回任务账本（锁内局部 patch，保留 `merged` 终态单调性）。 */
export function updateTaskLedgerSync(mainRoot, taskId, updater, { createIfMissing = false, defaults = {} } = {}) {
  const id = sanitizeTaskId(taskId)
  const lockPath = join(resolveLedgerLockDir(mainRoot), `ledger-${id}.lock`)
  return withFileLockSync(lockPath, () => {
    const existing = readTaskLedger(mainRoot, id)
    if (!existing && !createIfMissing) {
      throw new Error(`找不到任务账本：${id}（请先运行 flow.mjs start --task ${id}）`)
    }
    const base = existing ? createDefaultLedger(existing) : createDefaultLedger({ ...defaults, taskId: id })
    const nextRaw = typeof updater === 'function' ? updater(structuredClone(base)) : { ...base, ...updater }
    return finalizeLedgerPatchUnlocked(mainRoot, id, base, nextRaw)
  })
}

/** 原子读取、转换并写回任务账本（防止直接裸写丢失契约默认值，且经文件锁防并发竞态）。 */
export async function updateTaskLedger(mainRoot, taskId, updater, { createIfMissing = false, defaults = {} } = {}) {
  const id = sanitizeTaskId(taskId)
  const lockPath = join(resolveLedgerLockDir(mainRoot), `ledger-${id}.lock`)
  return withFileLock(lockPath, async () => {
    const existing = readTaskLedger(mainRoot, id)
    if (!existing && !createIfMissing) {
      throw new Error(`找不到任务账本：${id}（请先运行 flow.mjs start --task ${id}）`)
    }
    const base = existing ? createDefaultLedger(existing) : createDefaultLedger({ ...defaults, taskId: id })
    const nextRaw = typeof updater === 'function' ? await updater(structuredClone(base)) : { ...base, ...updater }
    return finalizeLedgerPatchUnlocked(mainRoot, id, base, nextRaw)
  })
}

/** 从工作树或主仓路径解析账本所在的主仓根路径（避免误读 worktree 下的空账本目录）。 */
export async function resolveLedgerRoot(repoRoot, explicitLedgerRoot = null) {
  if (explicitLedgerRoot) return explicitLedgerRoot
  const commonDir = resolveCommonGitDir(repoRoot)
  if (commonDir && basename(commonDir) === '.git') return dirname(commonDir)
  if (hasDotGitInAncestors(repoRoot)) {
    const roots = await resolveRepoRoots(repoRoot).catch(() => null)
    if (roots?.mainRoot) return roots.mainRoot
  }
  return repoRoot
}

export function listTaskLedgers(mainRoot, { includeTerminal = true, includePendingCleanup = includeTerminal, repoRoot = mainRoot, graph = null } = {}) {
  const dir = join(mainRoot, '.worktrees', '.state', 'tasks')
  if (!existsSync(dir)) return []
  const effRoot = repoRoot ?? mainRoot
  let headOid
  const out = []
  try {
    for (const name of readdirSync(dir).sort()) {
      if (!name.endsWith('.json')) continue
      const data = readJsonSafe(join(dir, name))
      if (!data || !data.taskId) continue
      if (!includeTerminal && TERMINAL_TASK_STATUSES.has(String(data.status ?? '').trim().toLowerCase())) continue
      const norm = normalizeLedgerSchema(data)
      if (headOid === undefined) {
        headOid = (!includeTerminal || !includePendingCleanup) && effRoot
          ? (readHeadFast(resolveGitDirFast(effRoot))?.oid ?? null)
          : null
      }
      const liveness = classifyTaskLiveness(norm, { repoRoot: effRoot, graph, headOid })
      if (!includeTerminal && liveness === 'terminal') continue
      if (!includePendingCleanup && liveness === 'terminal-pending-cleanup') continue
      out.push(norm)
    }
  } catch { /* 忽略不可读条目 */ }
  return out
}

/** 将所有账本按 `classifyTaskLiveness` 分为 active / pendingCleanup / terminal 三桶。 */
export function collectTaskLivenessBuckets(mainRoot, { repoRoot = mainRoot, graph = null } = {}) {
  const all = listTaskLedgers(mainRoot, { includeTerminal: true, includePendingCleanup: true })
  const effRoot = repoRoot ?? mainRoot
  const headOid = effRoot ? (readHeadFast(resolveGitDirFast(effRoot))?.oid ?? null) : null
  const active = []
  const pendingCleanup = []
  const terminal = []
  for (const data of all) {
    const liveness = classifyTaskLiveness(data, { repoRoot: effRoot, graph, headOid })
    if (liveness === 'terminal') terminal.push(data)
    else if (liveness === 'terminal-pending-cleanup') pendingCleanup.push(data)
    else active.push(data)
  }
  return { all, active, pendingCleanup, terminal }
}

/**
 * 零记忆任务上下文自动推断：
 *   1. 显式 `opts.task`；
 *   2. 当前 CWD 所在 worktree（匹配 `worktreePath` / `reviewWorktreePath` 或 `.worktrees/(impl|review)-<id>`）；
 *   3. 当前 Git 分支匹配活跃账本 `branch`；
 *   4. `--pr <M>` 或 `--issue <N>` 匹配活跃账本；
 *   5. 全仓仅存在 1 个未闭环任务时自动命中。
 */
export async function resolveTaskContext(roots, opts = {}, { requireExisting = true } = {}) {
  const mainRoot = roots?.mainRoot ?? process.cwd()
  const workRoot = roots?.workTreeRoot ?? mainRoot
  const active = listTaskLedgers(mainRoot, { includeTerminal: false, repoRoot: mainRoot })

  if (opts.task !== undefined && String(opts.task).trim() !== '') {
    const taskId = sanitizeTaskId(opts.task)
    const ledger = readTaskLedger(mainRoot, taskId)
    if (!ledger && requireExisting) {
      const hint = active.length > 0
        ? `当前未闭环任务：${active.map((t) => t.taskId).join(', ')}`
        : '当前无任何任务账本，请先运行 flow.mjs start'
      throw new Error(`找不到任务账本：${taskId}（${hint}）`)
    }
    return { taskId, ledger: ledger ?? null, source: 'explicit', activeTasks: active }
  }

  // 2. CWD worktree match
  if (roots?.isWorktree || posixPath(workRoot).includes('/.worktrees/')) {
    const wtMatch = active.find((t) =>
      (t.worktreePath && samePath(workRoot, join(mainRoot, t.worktreePath)))
      || (t.sandboxWorktreePath && samePath(workRoot, join(mainRoot, t.sandboxWorktreePath)))
      || (t.reviewWorktreePath && samePath(workRoot, join(mainRoot, t.reviewWorktreePath))))
    if (wtMatch) {
      return { taskId: wtMatch.taskId, ledger: wtMatch, source: 'worktree', activeTasks: active }
    }
    const baseMatch = /^(?:impl|review|sandbox)-(.+)$/.exec(basename(canonicalPath(workRoot)))
    if (baseMatch) {
      const cand = readTaskLedger(mainRoot, baseMatch[1])
      if (cand) return { taskId: cand.taskId, ledger: cand, source: 'worktree-dirname', activeTasks: active }
    }
  }

  // 3. Current branch match
  if (roots?.isGit) {
    const fastHead = readHeadFast(roots.workTreeGitDir ?? resolveGitDirFast(workRoot), roots.gitDir)
    const curBranch = fastHead
      ? (fastHead.branch ?? '')
      : ((await gitRun(workRoot, ['symbolic-ref', '--short', 'HEAD'])).stdout?.trim() ?? '')
    if (curBranch) {
      const brMatches = active.filter((t) => t.branch === curBranch)
      if (brMatches.length === 1) {
        return { taskId: brMatches[0].taskId, ledger: brMatches[0], source: 'branch', activeTasks: active }
      }
    }
  }

  // 4. --pr or --issue match
  if (opts.pr !== undefined && String(opts.pr).trim() !== '') {
    const prNum = parsePrNumber(opts.pr)
    const prMatch = prNum ? active.find((t) => Number(t.prNumber) === prNum) : null
    if (prMatch) return { taskId: prMatch.taskId, ledger: prMatch, source: 'pr', activeTasks: active }
  }
  if (opts.issue !== undefined && String(opts.issue).trim() !== '') {
    const issNums = parseIssueNumbers(opts.issue)
    const issMatches = issNums.length > 0
      ? active.filter((t) => Array.isArray(t.linkedIssues) && issNums.some((n) => t.linkedIssues.includes(n)))
      : []
    if (issMatches.length === 1) {
      return { taskId: issMatches[0].taskId, ledger: issMatches[0], source: 'issue', activeTasks: active }
    }
  }

  // 5. Sole open/unclosed task
  const openTasks = active.filter((t) => OPEN_TASK_STATUSES.has(String(t.status ?? '').toLowerCase()))
  if (openTasks.length === 1) {
    return { taskId: openTasks[0].taskId, ledger: openTasks[0], source: 'sole-open', activeTasks: active }
  }
  if (active.length === 1) {
    return { taskId: active[0].taskId, ledger: active[0], source: 'sole-active', activeTasks: active }
  }

  if (active.length === 0) {
    throw new Error('未检测到活跃任务且未传 --task <id>；请先运行 `flow.mjs start --task <id> --slug <slug>` 创建任务。')
  }
  const choices = active.map((t) => `  - --task ${t.taskId} (status=${t.status}, branch=${t.branch ?? '-'})`).join('\n')
  throw new Error(`存在 ${active.length} 个未闭环任务，无法自动消歧，请显式追加以下任一参数：\n${choices}`)
}

/**
 * 下一个审查轮次。
 *
 * ## 为什么必须只有一个派生式
 *
 * 这件事此前在五处各算一遍，其中两种算法并存：
 *
 * - `rounds.length + 1`（签令、打印命令）—— 轮次有空档时算错；
 * - `Math.max(...) + 1`（diff 基线、变更记录、rebind）—— 这个是对的。
 *
 * 空档（`rounds = [1, 3]`）时前者给 3、后者给 4：令牌按 4 签、命令让人照 3 跑，
 * 于是 `REVIEW_TOKEN_ROUND_MISMATCH`，而且没有出口。
 *
 * 判据就是「取最大轮次加一」——**空档不是异常，是正常历史**（某轮被撤销、
 * 某轮只审了一部分）。按条数算等于假设轮次永远连续，那个假设不成立。
 *
 * @param {object} ledger 任务账本
 * @returns {number} 下一个轮次，最小为 1
 */
export function nextReviewRound(ledger) {
  const rounds = Array.isArray(ledger?.rounds) ? ledger.rounds : []
  const nums = rounds.map((r) => Number(r?.round ?? r) || 0).filter((n) => n > 0)
  return nums.length > 0 ? Math.max(...nums) + 1 : 1
}

/**
 * 这个任务当前是不是返工态——**从账本读出，不是从开关读入**。
 *
 * 判据是两件已经发生过的事：末轮结论是退回，且那一轮的审查令牌已被消费。
 * 两个条件都成立，说明有人真的审过、真的退回过；缺任何一个都还没到返工。
 *
 * 为什么不收一个 `--rework` 开关：真实返工本来就能从账本读出来。留着开关，
 * 模型会先传参数、再换路试——参数成了「我要走返工分支」的自我声明，
 * 而账本里的历史才是事实。
 */
export function deriveReworkState(ledger) {
  const rounds = Array.isArray(ledger?.rounds) ? ledger.rounds : []
  const sorted = [...rounds].sort((a, b) => (Number(a?.round) || 0) - (Number(b?.round) || 0))
  const last = sorted.length > 0 ? sorted[sorted.length - 1] : null
  const verdict = String(last?.verdict ?? '').toLowerCase()
  const tokens = Array.isArray(ledger?.reviewTokens) ? ledger.reviewTokens : []
  const lastRoundNum = Number(last?.round) || 0
  const consumed = tokens.some((t) => Number(t?.round) === lastRoundNum && (t?.consumed === true || Boolean(t?.consumedAt)))
  const isRework = Boolean(last) && (verdict === 'changes' || verdict === 'changes-requested' || verdict === 'rejected') && consumed
  return {
    isRework,
    round: lastRoundNum,
    verdict: verdict || null,
    tokenConsumed: consumed,
    reason: isRework ? `账本 Round ${lastRoundNum} 结论为 ${verdict} 且该轮审查令牌已消费` : '账本里没有已消费令牌的退回轮次',
  }
}

export function recordPlanningProvenance(mainRoot, opts = {}) {
  const res = recordPlanningProvenanceCore(mainRoot, opts)
  const cleanTaskId = opts?.taskId ? sanitizeTaskId(opts.taskId) : null
  if (res.changed && cleanTaskId && res.entry) {
    const lockPath = join(resolveLedgerLockDir(mainRoot), `ledger-${cleanTaskId}.lock`)
    withFileLockSync(lockPath, () => {
      const ledger = readTaskLedger(mainRoot, cleanTaskId)
      if (ledger) writeTaskLedgerUnlocked(mainRoot, { ...ledger, planningProvenance: res.entry })
    })
  }
  return res
}
