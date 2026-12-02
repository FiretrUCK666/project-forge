/**
 * flow-start-ergonomics.mjs —— `flow start` 低仪式直通、双态工作区领养、Plan-Only 净度校验、
 * 跨人异步认领统一前门与 `--with-orient` 组合编排。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），由 `flow-inspect.mjs` / `flow-lifecycle*.mjs` 按需懒加载。
 */

import { existsSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { emitBlockedOutput, printNextStep, withNextSteps } from '../../lib/cli.mjs'
import { readPlanCritiqueEntrySync } from '../../lib/critique-rounds.mjs'
import { isApprovingStatus } from '../../lib/doc-approval.mjs'
import { parseDocFrontmatter } from '../../lib/doc-frontmatter.mjs'
import { evaluateSliceGraph, sliceKeyOf } from '../../lib/doc-slice-graph.mjs'
import { auditDoc } from '../../dev-plan/scripts/doc-audit.mjs'
import { EXIT } from '../../lib/exit-codes.mjs'
import {
  canonicalPath, gitDiffNameStatusZ, gitRun, gitStatusPorcelainZ, normRel,
  posixPath, readTextSafe, resolveWorkspaceTopology,
} from '../../lib/git.mjs'
import { matchGlob } from '../../lib/git-core.mjs'
import { resolveHostMode } from '../../lib/harness-context.mjs'
import { createDefaultLedger, listTaskLedgers, updateTaskLedger } from '../../lib/ledger.mjs'
import { resolveApprovalBasis } from '../../lib/plan-exit-gate.mjs'
import { evaluatePlanDrift, readPlanDocsFromGitRef } from '../../lib/plan-index.mjs'
import { matchCodeowners, resolveRepoAdapter } from '../../lib/repo-adapter.mjs'
import { isOneWayBoundaryFile } from '../../lib/workflow-policy.mjs'
import { probeOpenPlanClaimRefs } from './flow-merge-claim.mjs'
import { buildOrientEnvelope } from './flow-next.mjs'
import {
  ackInboundExternalPr, applyLocalAutoClaim, backfillCriteriaFingerprint, emitBlockedStart,
  inheritExploredCredentials, markStartTriageConsumed, rollbackStartingLedger,
} from './flow-start-helpers.mjs'
import {
  buildTargetRepoContext, resolveAndHydrateTaskContexts, resolvePreferredRemoteName,
} from './flow-context.mjs'

/** 校验 `--delivery` 参数，确保只有 `impl | plan-only` 合法枚举。 */
export function resolveDeliveryKindFlag(opts = {}) {
  const raw = opts.delivery
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    const inferred = (Boolean(opts.planning) || Boolean(opts['allow-plan-bootstrap'])) ? 'plan-only' : 'impl'
    return { ok: true, deliveryKind: inferred, explicit: false }
  }
  const clean = String(raw).trim().toLowerCase()
  if (clean === 'impl' || clean === 'plan-only') {
    return { ok: true, deliveryKind: clean, explicit: true }
  }
  return {
    ok: false,
    blocked: true,
    code: 'BLOCKED_INVALID_DELIVERY_KIND',
    exitCode: EXIT.USAGE,
    reason: `BLOCKED_INVALID_DELIVERY_KIND: --delivery 仅支持 impl | plan-only，收到：${raw}`,
  }
}

/**
 * 判定单人无并发冲突低风险 Case 1–2 是否满足普通隔离特性分支直通条件（免新 Worktree 冷编译）：
 *   - 仅限单人模式（`--single-session` / `--host-mode single-session` / `adapter.authority.allowSingleSession === true`）；
 *   - `caseType <= 2`，且未显式要求 `--worktree`/`--parallel`/`--after`/`--sandbox`/`--planning`/`--adopt-dirty`/`--use-current-workspace`；
 *   - 主仓工作区干净、无兄弟链接工作树且无其他活跃任务；
 *   - 声明的 `--files` 未触碰 `high-risk`、`CODEOWNERS` 或 `one-way` 公共契约路径。
 */
export function evaluateLowRiskBranchPassThrough({
  mainRoot, caseType, opts = {}, state = {}, filesList = [], taskId = '',
} = {}) {
  const caseNum = Number(caseType ?? 3)
  if (caseNum > 2) return { eligible: false, reason: 'case-gt-2' }
  if (opts.worktree || opts.parallel || opts.after || opts.sandbox || opts.planning || opts['adopt-dirty'] || opts['use-current-workspace']) {
    return { eligible: false, reason: 'explicit-isolation-flag' }
  }
  const adapter = resolveRepoAdapter(mainRoot, { changedFiles: filesList })
  const singleDev = resolveHostMode(opts) === 'single-session' || adapter.authority?.allowSingleSession === true
  if (!singleDev) return { eligible: false, reason: 'multi-agent-mode' }
  if ((state.dirty ?? []).length > 0) return { eligible: false, reason: 'dirty-main' }
  if ((state.worktrees ?? []).length > 1) return { eligible: false, reason: 'sibling-worktree-exists' }
  const otherActive = listTaskLedgers(mainRoot, { includeTerminal: false, includePendingCleanup: false, repoRoot: mainRoot })
    .filter((t) => t.taskId !== taskId)
  if (otherActive.length > 0) return { eligible: false, reason: 'sibling-active-task' }

  const highRisk = adapter.highRisk ?? []
  const coRules = adapter.codeowners?.rules ?? []
  for (const rel of filesList) {
    const clean = normRel(rel)
    if (!clean) continue
    const hitHigh = highRisk.some((p) => {
      const pat = posixPath(String(p ?? '').trim()).replace(/^\.\//, '')
      return pat && (pat.endsWith('/') ? clean.startsWith(pat) : (matchGlob(clean, pat) || clean === pat))
    })
    if (hitHigh) return { eligible: false, reason: `high-risk-file:${clean}` }
    if (matchCodeowners(coRules, clean).matched) return { eligible: false, reason: `codeowners-file:${clean}` }
    if (isOneWayBoundaryFile(clean, { repoRoot: mainRoot })) return { eligible: false, reason: `one-way-file:${clean}` }
  }
  return { eligible: true, reason: 'single-dev-low-risk-branch' }
}

/**
 * 若 `--with-orient` 开启，在 `flow start` 返回载荷中直接附带实时定向信封（省去二次调用往返）。
 */
export async function attachStartOrientEnvelope({ opts, roots, taskId, payload }) {
  if (!opts['with-orient']) return payload
  const orientRes = await buildOrientEnvelope({ task: taskId, role: opts.role || 'implementer' }, roots)
  if (!orientRes.ok) return payload
  return { ...payload, orient: orientRes.payload }
}

/**
 * `flow start --use-current-workspace` 双态领养：
 *   - 态 A（`host-worktree`：共享 `gitCommonDir`）：直绑当前外部工作树到共享账本，零套娃；
 *   - 态 B（`isolated-clone`：独立 `.git`）：本地影子账本（`ledgerProvenance: 'git-reconstructed'`, `acceptanceSource: 'git-pr-truth'`），不新建 worktree。
 */
export async function handleUseCurrentWorkspaceStart({
  opts, roots, state, taskId, slug, caseType, role, providerId, branch, baseBranch, baseSha,
  initialDocs, linkedIssues, issueBinding, startIdentity, implementerId, prNumber,
  issueContext, issueContextUnavailable, prContext, prContextUnavailable, prPatch,
  deliveryKind, milestoneVal, filesList, stackFields, depMeta, createdIssue,
}) {
  const topo = await resolveWorkspaceTopology(roots.cwd, roots)
  const isHostWt = topo.topology === 'host-worktree' || topo.topology === 'managed-worktree'
  const currentBranch = state.branch && state.branch !== '(detached)' ? state.branch : null
  let effectiveBranch = currentBranch || branch

  if (!currentBranch || currentBranch === baseBranch) {
    const swExist = await gitRun(roots.workTreeRoot, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])
    const swRes = await gitRun(roots.workTreeRoot, swExist.ok ? ['switch', branch] : ['switch', '-c', branch])
    if (!swRes.ok) throw new Error(`--use-current-workspace 切换特性分支 ${branch} 失败：${swRes.stderr}`)
    effectiveBranch = branch
  }

  const wtRel = isHostWt
    ? posixPath(relative(canonicalPath(roots.mainRoot), canonicalPath(roots.workTreeRoot)))
    : null
  const ledger = createDefaultLedger({
    taskId, slug, caseType, tier: 2,
    isolation: isHostWt ? 'worktree' : 'branch',
    workspaceTopology: topo.topology,
    ...(topo.topology === 'isolated-clone' ? { ledgerProvenance: 'git-reconstructed', acceptanceSource: 'git-pr-truth' } : { acceptanceSource: 'shared-ledger' }),
    role, providerId, branch: effectiveBranch, baseBranch, baseSha,
    worktreePath: wtRel,
    reviewWorktreePath: isHostWt ? `.worktrees/review-${taskId}` : null,
    depsMode: 'adopted-workspace',
    todoFile: initialDocs.todoFile ?? null,
    specFile: initialDocs.specFile ?? null,
    prdFile: initialDocs.prdFile ?? null,
    linkedIssues, issueBinding, prNumber, implementerId,
    account: startIdentity.account,
    verifiedPlatformLogin: startIdentity.verifiedPlatformLogin,
    agent: startIdentity.agent,
    issueContext, issueContextUnavailable, prContext, prContextUnavailable, ...prPatch,
    status: 'started',
    planning: false,
    planBootstrap: deliveryKind === 'plan-only',
    deliveryKind,
    ...stackFields, ...depMeta,
    ...(milestoneVal ? { milestone: milestoneVal } : {}),
    ...(filesList.length > 0 ? { files: filesList } : {}),
  })
  applyLocalAutoClaim(ledger, { role, isPlanning: false, implementerId, opts })
  if (!ledger.claimedAt && implementerId && implementerId !== 'local-agent') {
    ledger.claimedAt = new Date().toISOString()
    ledger.claimedBy = implementerId
  }
  inheritExploredCredentials({ mainRoot: roots.mainRoot, docRoot: roots.workTreeRoot, ledger })
  backfillCriteriaFingerprint(roots.workTreeRoot, ledger)
  await updateTaskLedger(roots.mainRoot, ledger.taskId, ledger, { createIfMissing: true })
  markStartTriageConsumed(roots.mainRoot, { taskId: ledger.taskId, slug: ledger.slug })

  const nextSteps = [
    { skill: 'dev-flow', text: `node ".agents/skills/dev-flow/scripts/flow.mjs" ship --task ${taskId} --agent ${implementerId || '<agent>'}` },
  ]
  const outPayload = await attachStartOrientEnvelope({
    opts, roots, taskId,
    payload: { ...ledger, workspaceTopologyInfo: topo, ...(createdIssue ? { createdIssue } : {}) },
  })
  if (opts.json) {
    process.stdout.write(`${JSON.stringify(withNextSteps(outPayload, nextSteps, { repoRoot: roots.mainRoot }), null, 2)}\n`)
  } else {
    process.stdout.write(`任务 ${taskId} 已领养当前工作区（topology=${topo.topology}, branch=${effectiveBranch}, acceptanceSource=${ledger.acceptanceSource}）。\n`)
    printNextStep(nextSteps, { repoRoot: roots.mainRoot })
  }
  return { exitCode: EXIT.OK }
}

/**
 * 跨人异步认领统一前门（`flow start --issue N [--slice <key>] [--with-orient]`）：
 *   1. 经 `readPlanDocsFromGitRef` 直读远端/基线 Git Tree 中的规划文档；
 *   2. 按 `--slice` 与 `sliceKeyOf` 锁定目标切片；
 *   3. 探查未合规划 PR 租约（`BLOCKED_OPEN_PLAN_PR`）；
 *   4. 评估 `planned_at` 三档漂移，返回解析出的文档路径、切片键与漂移提醒。
 */
export async function prepareUnifiedIssueClaimFrontDoor({
  roots, state, opts, linkedIssues = [], taskId, baseBranch, baseSha,
} = {}) {
  const issueNum = Number(linkedIssues[0])
  if (!Number.isInteger(issueNum) || issueNum <= 0) return { ok: true, matched: false, driftWarnings: [] }

  const candidateRefs = [
    baseBranch ? `refs/remotes/origin/${baseBranch}` : null,
    baseBranch ? `refs/heads/${baseBranch}` : null,
    baseSha || null,
    'HEAD',
  ].filter(Boolean)

  let gitDocs = []
  let refUsed = null
  for (const ref of candidateRefs) {
    const res = await readPlanDocsFromGitRef(roots.mainRoot, ref)
    if (res.ok && res.docs.length > 0) {
      gitDocs = res.docs
      refUsed = ref
      break
    }
  }
  if (gitDocs.length === 0) return { ok: true, matched: false, driftWarnings: [] }

  const wantSlice = opts.slice ? String(opts.slice).trim().toLowerCase() : null
  const matching = gitDocs.filter((d) => {
    const docIss = Number(d.data?.issue)
    const key = String(sliceKeyOf(d) ?? '').trim().toLowerCase()
    const issueMatch = Number.isInteger(docIss) && docIss === issueNum
    const sliceMatch = wantSlice ? (key === wantSlice || d.rel.toLowerCase().includes(wantSlice)) : true
    return wantSlice ? (sliceMatch && (issueMatch || !Number.isInteger(docIss))) : issueMatch
  })
  if (matching.length === 0) return { ok: true, matched: false, driftWarnings: [], refUsed }

  const specDoc = matching.find((d) => d.kind === 'spec') ?? null
  const todoDoc = matching.find((d) => d.kind === 'todo') ?? null
  const prdDoc = matching.find((d) => d.kind === 'prd') ?? null
  const primary = specDoc ?? todoDoc ?? prdDoc
  const resolvedSliceKey = (wantSlice ? String(opts.slice).trim() : null) || sliceKeyOf(primary) || taskId

  const openPlanLock = probeOpenPlanClaimRefs(roots.mainRoot, {
    sliceKey: resolvedSliceKey,
    issueNumber: issueNum,
    gitDir: roots.gitDir,
  })
  if (openPlanLock.blocked) {
    return {
      ok: false,
      blocked: true,
      code: 'BLOCKED_OPEN_PLAN_PR',
      exitCode: EXIT.FACT,
      reason: openPlanLock.reason,
      lease: openPlanLock.lease,
    }
  }

  const plannedAt = String(todoDoc?.data?.planned_at ?? specDoc?.data?.planned_at ?? primary?.data?.planned_at ?? '').trim() || null
  const scopeFiles = Array.isArray(specDoc?.data?.scope_files) ? specDoc.data.scope_files : []
  const drift = plannedAt
    ? await evaluatePlanDrift(roots.mainRoot, {
        plannedAt,
        scopeFiles,
        docText: primary?.text ?? '',
        baseRef: refUsed || baseSha || 'HEAD',
      })
    : { tier: 0, status: 'untracked', warning: null }
  const driftWarnings = drift.warning
    ? [{ code: drift.code ?? 'WARN_PLAN_DRIFT', tier: drift.tier, message: drift.warning, overlappingFiles: drift.overlappingFiles ?? [], missingSymbols: drift.missingSymbols ?? [] }]
    : []

  return {
    ok: true,
    matched: true,
    refUsed,
    sliceKey: resolvedSliceKey,
    specFile: specDoc?.rel ?? null,
    todoFile: todoDoc?.rel ?? null,
    prdFile: prdDoc?.rel ?? null,
    plannedAt,
    drift,
    driftWarnings,
  }
}

/**
 * `flow start --delivery plan-only` 100% 变更净度与逐份审批门禁：
 *   - 检查 `git diff base..HEAD` + 工作区全部 100% 变更文件；
 *   - 只要混入任意非受管规划目录文件（含代码、CI、策略、`docs/archive/**` 等）即以 `BLOCKED_PLAN_ONLY_CONTAMINATED_DIFF` 硬阻断；
 *   - 逐份核验新增/修改的规划文档均已 `approved` 且过 Critique SHA，且切片依赖图无环/无重叠。
 */
export async function evaluatePlanOnlyDeliveryDiff({
  repoRoot, mainRoot = null, gitDir = null, taskId = null, baseSha = null, headSha = 'HEAD', adapter = null,
} = {}) {
  const root = resolve(String(repoRoot || process.cwd()))
  const effMainRoot = mainRoot ? resolve(String(mainRoot)) : root
  const effAdapter = adapter ?? resolveRepoAdapter(root)
  const prdDir = normRel(effAdapter.docs?.prdDir ?? 'docs/prd').replace(/\/+$/, '')
  const specsDir = normRel(effAdapter.docs?.specsDir ?? 'docs/specs').replace(/\/+$/, '')
  const todoDir = normRel(effAdapter.docs?.todoDir ?? 'docs/todo').replace(/\/+$/, '')
  const archiveDir = normRel(effAdapter.docs?.archiveDir ?? 'docs/archive').replace(/\/+$/, '')
  const allowedPrefixes = [prdDir, specsDir, todoDir].filter(Boolean).map((d) => `${d}/`)

  const [diffRes, stRes] = await Promise.all([
    baseSha ? gitDiffNameStatusZ(root, [`${baseSha}..${headSha}`]) : Promise.resolve({ ok: true, entries: [] }),
    gitStatusPorcelainZ(root),
  ])
  if (!diffRes?.ok || !stRes?.ok) {
    const errDetail = !diffRes?.ok
      ? (diffRes?.stderr || `git diff ${baseSha}..${headSha} 失败`)
      : (stRes?.stderr || 'git status 失败')
    return {
      ok: false,
      blocked: true,
      code: 'BLOCKED_PLAN_ONLY_DIFF_FAILED',
      exitCode: EXIT.FACT,
      changedFiles: [],
      reason: `BLOCKED_PLAN_ONLY_DIFF_FAILED: 无法可靠读取 plan-only 变更范围（${String(errDetail).trim()}）。`,
    }
  }
  const allFiles = new Set()
  for (const e of diffRes?.entries ?? []) {
    if (e?.file) allFiles.add(normRel(e.file))
    if (e?.oldFile) allFiles.add(normRel(e.oldFile))
  }
  for (const e of stRes?.entries ?? []) {
    if (e?.file) allFiles.add(normRel(e.file))
    if (e?.oldFile) allFiles.add(normRel(e.oldFile))
  }
  const changedFiles = [...allFiles].filter(Boolean).sort()
  if (changedFiles.length === 0) {
    return {
      ok: false,
      blocked: true,
      code: 'BLOCKED_PLAN_ONLY_EMPTY_DIFF',
      exitCode: EXIT.FACT,
      changedFiles: [],
      reason: 'BLOCKED_PLAN_ONLY_EMPTY_DIFF: delivery=plan-only 未检测到任何受管规划文档变更，禁止空交付。',
    }
  }

  const contaminated = changedFiles.filter((f) => {
    if (archiveDir && (f === archiveDir || f.startsWith(`${archiveDir}/`))) return true
    if (!f.endsWith('.md')) return true
    return !allowedPrefixes.some((pref) => f.startsWith(pref))
  })
  if (contaminated.length > 0) {
    return {
      ok: false,
      blocked: true,
      code: 'BLOCKED_PLAN_ONLY_CONTAMINATED_DIFF',
      exitCode: EXIT.FACT,
      changedFiles,
      contaminated,
      reason: `BLOCKED_PLAN_ONLY_CONTAMINATED_DIFF: delivery=plan-only 严禁混入受管规划目录之外的文件（违规：${contaminated.slice(0, 8).join(', ')}）。`,
    }
  }

  const unreadyDocs = []
  for (const rel of changedFiles) {
    const abs = join(root, rel)
    if (!existsSync(abs)) continue
    const text = readTextSafe(abs) ?? ''
    const fm = parseDocFrontmatter(text)
    if (!fm.hasFrontmatter) {
      unreadyDocs.push({ file: rel, reason: '缺少有效 YAML Frontmatter' })
      continue
    }
    const dirKind = rel.startsWith(`${specsDir}/`)
      ? 'spec'
      : (rel.startsWith(`${prdDir}/`) ? 'prd' : (rel.startsWith(`${todoDir}/`) ? 'todo' : ''))
    const fmKind = String(fm.data?.kind ?? '').trim().toLowerCase()
    if (!fmKind || (dirKind && fmKind !== dirKind)) {
      unreadyDocs.push({ file: rel, reason: `Frontmatter kind (${fmKind || '缺失'}) 与目录类型 (${dirKind || '未知'}) 不一致` })
      continue
    }
    const docType = dirKind || fmKind
    const auditRes = auditDoc({ repoRoot: root, file: rel })
    if (!auditRes.ok) {
      const topErrs = (auditRes.errors ?? []).slice(0, 3).map((e) => `[${e.code}] ${e.message}`).join('；')
      unreadyDocs.push({ file: rel, reason: `doc-plan audit 未通过（${topErrs || '存在结构或语义错误'}）` })
      continue
    }
    if (docType === 'spec' || docType === 'prd') {
      const { entry: planCritiqueEntry } = readPlanCritiqueEntrySync({
        repoRoot: root,
        mainRoot: effMainRoot,
        gitDir,
        taskId: taskId ?? fm.data?.task_id ?? null,
        fmData: fm.data,
        relDoc: rel,
      })
      const basis = resolveApprovalBasis({
        rel,
        docType,
        kind: docType,
        data: fm.data,
        text,
        repoRoot: root,
        planCritiqueEntry,
      })
      const statusLow = String(fm.data?.status ?? '').trim().toLowerCase()
      const approved = docType === 'prd'
        ? (fm.data?.approved === true || isApprovingStatus('prd', statusLow) || statusLow === 'approved' || statusLow === 'done')
        : (fm.data?.approved === true || isApprovingStatus('spec', statusLow))
      if (!approved) {
        unreadyDocs.push({ file: rel, reason: '尚未通过 doc-plan approve（status/approved 未就绪）' })
        continue
      }
      if (!basis?.hasBasis) {
        unreadyDocs.push({ file: rel, reason: basis?.evidence || basis?.basis || '缺少有效 plan_critique SHA 或授权留痕凭证' })
      }
    }
  }

  const graphRes = evaluateSliceGraph(root)
  if (!graphRes.ok && (graphRes.errors?.length ?? 0) > 0) {
    const errList = graphRes.errors.slice(0, 3).map((e) => (typeof e === 'string' ? e : (e?.message || e?.code || JSON.stringify(e))))
    unreadyDocs.push({ file: 'slice-graph', reason: errList.join('；') })
  }

  if (unreadyDocs.length > 0) {
    return {
      ok: false,
      blocked: true,
      code: 'BLOCKED_PLAN_ONLY_DOC_UNREADY',
      exitCode: EXIT.FACT,
      changedFiles,
      unreadyDocs,
      reason: `BLOCKED_PLAN_ONLY_DOC_UNREADY: plan-only 交付包含未达标规划文档（${unreadyDocs.map((u) => `${u.file}: ${u.reason}`).join('；')}）。`,
    }
  }

  return { ok: true, blocked: false, changedFiles, verifiedPlanDocs: changedFiles.length }
}

/** 外部 PR 独立只读隔离审查工作树启动（从 `flow-inspect.mjs` 下沉以守 744L 行数预算）。 */
export async function handleExternalPrReviewStart({
  opts, roots, state, taskId, slug, caseType, role, providerId, baseBranch, baseSha, linkedIssues, effectiveExternalPr,
}) {
  const targetCtx = buildTargetRepoContext(role, state.remoteUrls ?? {}, state.declaredRepo, state.remotesTopology ? { origin: state.remotesTopology[0] } : null, { cwd: roots.mainRoot })
  const { targetRepo } = targetCtx
  const {
    issueContext, issueContextUnavailable, prContext, prContextUnavailable, prPatch,
  } = await resolveAndHydrateTaskContexts({
    mainRoot: roots.mainRoot, gitDir: roots.gitDir, remoteUrls: state.remoteUrls ?? {},
    providerId, role, targetRepo, issueNumbers: linkedIssues, prNumber: effectiveExternalPr, opts,
  })
  const reviewRel = `.worktrees/review-pr-${effectiveExternalPr}`
  const reviewAbs = join(roots.mainRoot, reviewRel)
  let targetSha = opts['pr-ref'] ?? null
  if (!targetSha) {
    const fetchRemote = resolvePreferredRemoteName(state.remotesTopology, state.identity.providerId ?? targetCtx.providerId ?? 'github')
    const fullRef = (targetCtx.mrRefPattern ?? 'refs/pull/{id}/head').replace(/\{id\}/g, String(effectiveExternalPr))
    const fetchSpec = fullRef.replace(/^refs\//, '')
    const fetchRes = await gitRun(roots.mainRoot, ['fetch', fetchRemote, fetchSpec])
    if (fetchRes.ok) {
      const fh = await gitRun(roots.mainRoot, ['rev-parse', 'FETCH_HEAD'])
      if (fh.ok) targetSha = fh.stdout.trim()
    } else {
      const localRef = await gitRun(roots.mainRoot, ['rev-parse', '--verify', fullRef])
      if (localRef.ok) targetSha = localRef.stdout.trim()
    }
  }
  if (!targetSha) throw new Error(`无法拉取外部 PR #${effectiveExternalPr} 的提交（可传入 --pr-ref 指定本地测试 ref）`)
  if (!existsSync(reviewAbs)) {
    const wtAdd = await gitRun(roots.mainRoot, ['worktree', 'add', '--detach', reviewAbs, targetSha])
    if (!wtAdd.ok) throw new Error(`创建外部 PR 审查位失败：${wtAdd.stderr}`)
  }
  const inboundAck = await ackInboundExternalPr(roots, state, effectiveExternalPr, opts)
  const ledger = createDefaultLedger({
    taskId, slug, caseType, tier: 3, isolation: 'review-pr', role: 'inbound-external-pr', providerId: state.identity.providerId ?? 'none',
    branch: null, baseBranch, baseSha: baseSha ?? targetSha, worktreePath: null, reviewWorktreePath: reviewRel,
    linkedIssues, prNumber: effectiveExternalPr, implementerId: `external-pr-${effectiveExternalPr}`,
    issueContext, issueContextUnavailable, prContext, prContextUnavailable, ...prPatch,
    status: 'review-ready', untrustedScanPassed: false, untrustedApproved: false, humanApprovedExec: false,
    inboundAck,
  })
  await updateTaskLedger(roots.mainRoot, ledger.taskId, ledger, { createIfMissing: true })
  const extNextSteps = [{ skill: 'dev-review', text: `node ".agents/skills/dev-review/scripts/review-pack.mjs" --pr ${effectiveExternalPr} --untrusted-scan` }]
  if (opts.json) process.stdout.write(`${JSON.stringify(withNextSteps(ledger, extNextSteps, { repoRoot: roots.mainRoot }), null, 2)}\n`)
  else {
    process.stdout.write(`已建立外部 PR 审查隔离位：${reviewRel}（detached @ ${targetSha.slice(0, 7)}，未挂载依赖）\n`)
    printNextStep(extNextSteps, { repoRoot: roots.mainRoot })
  }
  return { exitCode: EXIT.OK }
}

/**
 * Tier 2 工作树事务化制备：统一 CAS 租约抢占（跨人协作全角色 + 切片键）、`worktree add`、共享依赖挂载、
 * `--adopt-dirty` 原子迁入及任一步骤失败时的全资源精准回滚（占位账本、CAS 租约、依赖解绑、新建空 worktree/分支）。
 */
export async function provisionTier2StartWorktree({
  opts, roots, state, taskId, branch, baseSha, implAbs, isPlanning, isBootstrap, explicitPlanOnly,
  frontDoor, linkedIssues, implementerId, role, admit, checkBranchRef, adoptPrecheck, mountSharedDeps,
}) {
  let step5ClaimRollback = null
  let claimLeaseWarning = null
  if (!isPlanning && !isBootstrap && !explicitPlanOnly) {
    const claimMod = await import('./flow-merge-claim.mjs')
    const claimLeaseKey = frontDoor.sliceKey ?? taskId
    const planLock = claimMod.probeOpenPlanClaimRefs(roots.mainRoot, {
      sliceKey: claimLeaseKey, issueNumber: linkedIssues[0] ?? null, gitDir: roots.gitDir,
    })
    if (planLock.blocked) {
      if (admit.placeholderCreated) rollbackStartingLedger(roots.mainRoot, taskId, roots.gitDir)
      const res = emitBlockedOutput({ opts, code: 'BLOCKED_OPEN_PLAN_PR', reason: planLock.reason, exitCode: EXIT.FACT, extra: { lease: planLock.lease } })
      return { blocked: true, exitCode: res.exitCode }
    }
    const validClaimActor = Boolean(implementerId && implementerId !== 'local-agent')
    if (validClaimActor) {
      const leaseRes = await claimMod.acquireGitClaimLease(roots.mainRoot, claimLeaseKey, {
        taskId, sliceKey: claimLeaseKey, actor: implementerId, branch, claimedAt: new Date().toISOString(),
      }, { remoteUrls: state.remoteUrls ?? {}, role, opts })
      if (leaseRes?.blocked) {
        if (admit.placeholderCreated) rollbackStartingLedger(roots.mainRoot, taskId, roots.gitDir)
        const res = emitBlockedOutput({
          opts, code: 'BLOCKED_ISSUE_ALREADY_CLAIMED',
          reason: `任务 ${claimLeaseKey} 的 Git 租约已被 ${leaseRes.lease?.actor ?? '他人'} 持有。`,
          exitCode: EXIT.FACT, extra: { lease: leaseRes.lease },
        })
        return { blocked: true, exitCode: res.exitCode }
      }
      if (leaseRes?.warning) claimLeaseWarning = leaseRes.warning
      if (leaseRes?.oid) {
        step5ClaimRollback = {
          leaseKey: claimLeaseKey, previousOid: leaseRes.previousOid ?? '', newOid: leaseRes.oid,
          remoteUrls: state.remoteUrls ?? {}, role, opts,
        }
      }
    }
  }

  let depMount = { mode: 'deferred-planning', mounted: [], mountedPaths: [] }
  let createdWorktree = false
  let createdBranch = false
  const rollbackAll = async () => {
    const [{ rollbackFailedStartWorktree }, { rollbackGitClaimLeaseCas }] = await Promise.all([
      import('./flow-adopt-dirty.mjs'),
      import('./flow-merge-claim.mjs'),
    ])
    await rollbackFailedStartWorktree({
      mainRoot: roots.mainRoot, targetRoot: implAbs, branch, createdWorktree, createdBranch,
      depMount, placeholderCreated: admit.placeholderCreated, taskId, gitDir: roots.gitDir,
      step5ClaimRollback, rollbackStartingLedger, rollbackGitClaimLeaseCas,
    })
  }
  try {
    if (!existsSync(implAbs)) {
      const hasBranch = await checkBranchRef()
      const wtRes = await gitRun(roots.mainRoot, hasBranch.ok ? ['worktree', 'add', implAbs, branch] : ['worktree', 'add', '-b', branch, implAbs, baseSha])
      if (!wtRes.ok) throw new Error(`创建实施 worktree 失败：${wtRes.stderr}`)
      createdWorktree = true
      createdBranch = !hasBranch.ok
    }
    depMount = isPlanning ? depMount : mountSharedDeps(roots.mainRoot, implAbs)
  } catch (err) {
    await rollbackAll()
    throw err
  }

  let adoptResult = null
  if (opts['adopt-dirty']) {
    const { adoptDirtyChangesIntoWorktree } = await import('./flow-adopt-dirty.mjs')
    try {
      adoptResult = await adoptDirtyChangesIntoWorktree({
        mainRoot: roots.mainRoot, targetRoot: implAbs, gitDir: roots.gitDir,
        entries: adoptPrecheck?.entries ?? null, label: `adopt-${taskId}`,
        onBeforeVerify: opts._onBeforeAdoptVerify ?? null,
      })
    } catch (err) {
      await rollbackAll()
      throw err
    }
    if (adoptResult.blocked) {
      await rollbackAll()
      const res = emitBlockedStart(opts, adoptResult)
      return { blocked: true, exitCode: res.exitCode }
    }
  }
  return { blocked: false, depMount, adoptResult, claimLeaseWarning }
}
