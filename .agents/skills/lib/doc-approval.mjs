/**
 * doc-approval.mjs —— 规划批准态、负责人溯源、仓外 `authGrant` v2 与两段式人类确认唯一真理模块。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），零 Visual 导入（`briefState` 由调用方注入）。
 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

import { buildHumanReviewPacket } from './cli-envelope.mjs'
import { critiqueTextFingerprint, parseDocFilename, parseDocFrontmatter } from './doc-frontmatter.mjs'
import { evaluateTextSubstance } from './evidence-substance.mjs'
import { withFileLockSync } from './exec.mjs'
import { EXIT } from './exit-codes.mjs'
import { normRel, posixPath, readJsonSafe, readTextSafe, resolveFlowStateRoot, sha256Text, writeJsonAtomic } from './git-core.mjs'
import { readGitTreeBlobTextFast, readHeadFast, resolveCommonGitDir, resolveGitDirFast } from './git-fast.mjs'
import { resolveEffectivePlanMode } from './pending-decisions.mjs'
import { resolveAuthGrantStorePath, resolveStateLocksDir } from './state-paths.mjs'

/** 历史负责人集合的字段名。自审判定按「历史 ∪ 当前」比对，不只看当前字段。 */
export const PREVIOUS_OWNERS_KEY = 'previous_owners'

/** 各文档类型里「已批准」的档位。 */
export const APPROVING_STATUS = Object.freeze({
  prd: new Set(['active']),
  spec: new Set(['approved', 'implementing']),
  todo: new Set(['active']),
})

function normStatus(value) {
  return String(value ?? '').trim().toLowerCase()
}

function makeErr(code, message, exitCode = EXIT.USAGE, extra = null) {
  return Object.assign(new Error(message), { code, exitCode, ...(extra ?? {}) })
}

/** 给定的状态是不是该类型的「已批准」档位。 */
export function isApprovingStatus(kind, status) {
  const set = APPROVING_STATUS[kind]
  return Boolean(set) && set.has(normStatus(status))
}

/** 给定的状态值是否属于任何一种文档的「已批准」档位（与具体类型无关）。 */
export function isApprovingStatusValue(status) {
  const st = normStatus(status)
  return Object.values(APPROVING_STATUS).some((set) => set.has(st))
}

/** 归一化参与人标识（去前导 `@`、小写）。 */
export function normOwnerId(value) {
  return String(value ?? '').trim().replace(/^@/, '').toLowerCase()
}

/** 历史负责人集合 ∪ 当前负责人（去重保序）。 */
export function collectOwnerHistory(fmData) {
  const out = []
  const seen = new Set()
  const push = (v) => {
    const s = String(v ?? '').trim()
    if (!s || s === 'null') return
    const key = normOwnerId(s)
    if (!key || seen.has(key)) return
    seen.add(key)
    out.push(s)
  }
  push(fmData?.owner)
  const prev = fmData?.[PREVIOUS_OWNERS_KEY]
  if (Array.isArray(prev)) for (const p of prev) push(p)
  else if (typeof prev === 'string') for (const p of prev.split(',')) push(p)
  return out
}

/** 计算仅覆盖负责人、账号与变更留痕字段的规范化 SHA256 哈希，用于仓外防篡改校验（含 `owner_account`）。 */
export function computeOwnerHeaderHash(fmData = {}) {
  const owner = normOwnerId(fmData?.owner)
  const ownerAccount = normOwnerId(fmData?.owner_account)
  const rawPrev = fmData?.[PREVIOUS_OWNERS_KEY]
  const prevList = Array.isArray(rawPrev) ? rawPrev : (typeof rawPrev === 'string' ? rawPrev.split(',') : [])
  const previousOwners = [...new Set(prevList.map(normOwnerId).filter(Boolean))].sort()
  const ownerChangedReason = String(fmData?.owner_changed_reason ?? '').trim()
  const payload = ownerAccount ? { owner, ownerAccount, previousOwners, ownerChangedReason } : { owner, previousOwners, ownerChangedReason }
  return sha256Text(JSON.stringify(payload))
}

/** 构造一条仓外 `planningProvenance` 溯源基线记录。 */
export function buildPlanningProvenanceEntry({ docRel, fmData = {}, taskId = null, existingEntry = null } = {}) {
  const curOwners = collectOwnerHistory(fmData)
  const existingPrev = Array.isArray(existingEntry?.previousOwners) ? existingEntry.previousOwners : []
  const planningOwner = existingEntry?.planningOwner ?? (String(fmData?.owner ?? '').trim() || curOwners[0] || null)
  const mergedSet = new Set()
  const previousOwners = []
  for (const cand of [existingEntry?.planningOwner, ...existingPrev, ...curOwners]) {
    const clean = String(cand ?? '').trim()
    const key = normOwnerId(clean)
    if (!clean || !key || mergedSet.has(key)) continue
    mergedSet.add(key)
    previousOwners.push(clean)
  }
  const docRelPaths = [...new Set([...(Array.isArray(existingEntry?.docRelPaths) ? existingEntry.docRelPaths : []), docRel].filter(Boolean))].sort()
  return {
    planningOwner,
    previousOwners,
    docRelPaths,
    ownerHeaderHash: computeOwnerHeaderHash(fmData),
    ...(taskId ? { taskId } : (existingEntry?.taskId ? { taskId: existingEntry.taskId } : {})),
    recordedAt: existingEntry?.recordedAt ?? new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

function resolveProvenanceStorePath(mainRoot) {
  const commonDir = resolveCommonGitDir(mainRoot)
  return commonDir
    ? join(resolveFlowStateRoot(commonDir, mainRoot), 'planning-provenance.json')
    : join(mainRoot, '.worktrees', '.state', 'planning-provenance.json')
}

export function readPlanningProvenanceIndex(mainRoot) {
  const storePath = resolveProvenanceStorePath(mainRoot)
  const raw = readJsonSafe(storePath)
  return {
    storePath,
    version: 1,
    byDoc: (raw?.byDoc && typeof raw.byDoc === 'object' && !Array.isArray(raw.byDoc)) ? raw.byDoc : {},
    byTask: (raw?.byTask && typeof raw.byTask === 'object' && !Array.isArray(raw.byTask)) ? raw.byTask : {},
  }
}

function provenanceCandidateKeys(docRel) {
  const norm = posixPath(String(docRel ?? '')).replace(/^\.\//, '')
  if (!norm) return []
  const keys = [norm]
  const arch = /^docs\/archive\/(prd|specs|todo)\/([^/]+)$/.exec(norm)
  if (arch) keys.push(`docs/${arch[1]}/${arch[2]}`)
  return keys
}

export function recordPlanningProvenanceCore(mainRoot, {
  docRoot = mainRoot, docRels = [], taskId = null, fmByRel = null, isLegitimateTransfer = false, renameMap = null,
} = {}) {
  const lockPath = join(resolveStateLocksDir(mainRoot), 'provenance.lock')
  return withFileLockSync(lockPath, () => {
    const idx = readPlanningProvenanceIndex(mainRoot)
    const cleanTaskId = taskId ? String(taskId).trim() : null
    if (renameMap instanceof Map) {
      for (const [oldRel, newRel] of renameMap.entries()) {
        const oldNorm = posixPath(oldRel)
        const newNorm = posixPath(newRel)
        if (idx.byDoc[oldNorm] && !idx.byDoc[newNorm]) {
          idx.byDoc[newNorm] = { ...idx.byDoc[oldNorm], docRelPaths: [...new Set([...(idx.byDoc[oldNorm].docRelPaths ?? []), newNorm])].sort() }
        }
      }
    }
    let changed = false
    let latestEntry = null
    for (const rawRel of docRels) {
      const docRel = posixPath(String(rawRel ?? '')).replace(/^\.\//, '')
      if (!docRel) continue
      const abs = join(docRoot, docRel)
      let fmData = fmByRel?.[docRel] ?? null
      if (!fmData && existsSync(abs)) {
        const parsed = parseDocFrontmatter(readTextSafe(abs) ?? '')
        if (parsed.hasFrontmatter) fmData = parsed.data
      }
      if (!fmData) continue
      const curHash = computeOwnerHeaderHash(fmData)
      const existingEntry = idx.byDoc[docRel] ?? null
      if (existingEntry && !isLegitimateTransfer && existingEntry.ownerHeaderHash && existingEntry.ownerHeaderHash !== curHash) continue
      const nextEntry = buildPlanningProvenanceEntry({ docRel, fmData, taskId: cleanTaskId, existingEntry })
      idx.byDoc[docRel] = nextEntry
      if (cleanTaskId) idx.byTask[cleanTaskId] = nextEntry
      latestEntry = nextEntry
      changed = true
    }
    if (changed) writeJsonAtomic(idx.storePath, { version: 1, byDoc: idx.byDoc, byTask: idx.byTask })
    return { storePath: idx.storePath, entry: latestEntry, changed }
  })
}

function readGitHeadTextSync(docRoot, normRel) {
  const wtGitDir = resolveGitDirFast(docRoot)
  const commonDir = wtGitDir ? (resolveCommonGitDir(wtGitDir, { treatAsGitDir: true }) ?? wtGitDir) : null
  if (wtGitDir && commonDir) {
    const head = readHeadFast(wtGitDir, commonDir)
    if (head && !head.oid) return null
    if (head?.oid) {
      const fast = readGitTreeBlobTextFast(commonDir, head.oid, normRel)
      if (fast !== null) return (fast.exists && fast.text) ? fast.text : null
    }
  }
  const res = spawnSync('git', ['show', `HEAD:${normRel}`], { cwd: docRoot, encoding: 'utf8', windowsHide: true })
  return (res.status === 0 && res.stdout) ? res.stdout : null
}

function readGitHeadFrontmatterSync(docRoot, normRel) {
  const text = readGitHeadTextSync(docRoot, normRel)
  if (!text) return null
  const parsed = parseDocFrontmatter(text)
  return parsed.hasFrontmatter ? parsed.data : null
}

/** 核验无 `sha=` 旧戳是否确实来自 Git HEAD 历史遗留文档（阻断新文件手填无 `sha=` `passed` 伪造）。 */
export function hasLegacyNoShaPassedInGit(docRoot, docRel) {
  if (!docRoot || !docRel) return false
  const normRel = posixPath(String(docRel)).replace(/^\.\//, '')
  const headText = readGitHeadTextSync(docRoot, normRel)
  if (!headText) return false
  const headFm = parseDocFrontmatter(headText)
  const headStamp = String(headFm.data?.plan_critique ?? (/^(?:-\s+)?Plan Critique:\s*(.+)$/mi.exec(headText)?.[1] ?? '')).trim()
  return /^passed\b/i.test(headStamp) && !/\bsha=/i.test(headStamp)
}

/** 三点防绕过溯源校验：对照工作区 Frontmatter、仓外溯源账本与 `HEAD` 基线，拦截篡改与自建自改。 */
export function verifyPlanningProvenance({
  mainRoot, docRoot = mainRoot, docRels = [], taskId = null, ledger = null,
  implementerId = null, hostMode = 'multi-agent', humanApproved = false, isGit = true,
} = {}) {
  const idx = readPlanningProvenanceIndex(mainRoot)
  const cleanTaskId = taskId ? String(taskId).trim() : null
  const allAuthors = []
  const seenAuthorKeys = new Set()
  const addAuthor = (raw) => {
    const s = String(raw ?? '').trim()
    const key = normOwnerId(s)
    if (!s || !key || seenAuthorKeys.has(key)) return
    seenAuthorKeys.add(key)
    allAuthors.push(s)
  }
  const implClean = String(implementerId ?? '').trim()
  const implInvalid = !implClean || /^(?:null|undefined|unknown|none|local-agent|<[^>]+>)$/i.test(implClean)
  const implKey = implInvalid ? '' : normOwnerId(implClean)
  const waivedSingleSession = hostMode === 'single-session' && Boolean(humanApproved)

  for (const rawRel of docRels) {
    const normRel = posixPath(String(rawRel ?? '')).replace(/^\.\//, '')
    if (!normRel) continue
    const abs = join(docRoot, normRel)
    if (!existsSync(abs)) continue
    const workParsed = parseDocFrontmatter(readTextSafe(abs) ?? '')
    if (!workParsed.hasFrontmatter) continue
    const workFm = workParsed.data
    const workHash = computeOwnerHeaderHash(workFm)

    const candKeys = provenanceCandidateKeys(normRel)
    let rec = candKeys.map((k) => idx.byDoc[k]).find(Boolean) ?? null
    if (!rec && ledger?.planningProvenance?.docRelPaths?.some((p) => candKeys.includes(p))) rec = ledger.planningProvenance
    if (!rec && cleanTaskId && idx.byTask[cleanTaskId]?.docRelPaths?.some((p) => candKeys.includes(p))) rec = idx.byTask[cleanTaskId]

    const headFm = isGit ? readGitHeadFrontmatterSync(docRoot, normRel) : null
    if (rec?.ownerHeaderHash && rec.ownerHeaderHash !== workHash) {
      return {
        ok: false, blocked: true, code: 'BLOCKED_PROVENANCE_TAMPERED', exitCode: EXIT.FACT, file: normRel,
        recordedOwners: rec.previousOwners ?? [rec.planningOwner].filter(Boolean),
        currentOwners: collectOwnerHistory(workFm),
        reason: `BLOCKED_PROVENANCE_TAMPERED: ${normRel} 的负责人/溯源字段被手动篡改（工作区哈希 ${workHash.slice(0, 12)} !== 仓外基线 ${rec.ownerHeaderHash.slice(0, 12)}），请回退后经 \`doc-plan.mjs link --owner <新负责人> --owner-reason "<原因>"\` 留痕变更。`,
      }
    }
    if (!rec && headFm && computeOwnerHeaderHash(headFm) !== workHash) {
      return {
        ok: false, blocked: true, code: 'BLOCKED_PROVENANCE_TAMPERED', exitCode: EXIT.FACT, file: normRel,
        recordedOwners: collectOwnerHistory(headFm), currentOwners: collectOwnerHistory(workFm),
        reason: `BLOCKED_PROVENANCE_TAMPERED: 存量文档 ${normRel} 在未走 \`doc-plan.mjs link --owner-reason\` 的情况下直接修改了 owner/previous_owners（相对 HEAD 已漂移），请经合规通道留痕后再继续。`,
      }
    }

    const fileAuthors = []
    const pushFileAuthor = (v) => {
      const s = String(v ?? '').trim()
      if (!s) return
      fileAuthors.push(s)
      addAuthor(s)
    }
    if (rec?.planningOwner) pushFileAuthor(rec.planningOwner)
    for (const p of rec?.previousOwners ?? []) pushFileAuthor(p)
    for (const p of collectOwnerHistory(headFm)) pushFileAuthor(p)
    for (const p of collectOwnerHistory(workFm)) pushFileAuthor(p)

    if (implKey && !waivedSingleSession) {
      const matched = fileAuthors.find((a) => !/^(?:null|undefined|unknown|none|local-agent|<[^>]+>)$/i.test(a) && normOwnerId(a) === implKey)
      if (matched) {
        return {
          ok: false, blocked: true, code: 'BLOCKED_AUTHOR_IS_IMPLEMENTER', exitCode: EXIT.FACT,
          author: String(matched).trim(), implementerId: implClean, file: normRel,
          reason: `${normRel} 的规划作者（${String(matched).trim()}）与实施者（${implClean}）为同一主体；多代理模式下禁止同一代理既写验收标准又实施。`,
        }
      }
    }
  }
  return { ok: true, blocked: false, exitCode: EXIT.OK, authors: allAuthors }
}

/** 单源 Issue 关单守卫：`plan-only` / `planBootstrap` 与未闭环总控 PRD 一律 `Part of` 绝不误关单。 */
export function evaluateIssueCloseGuard({ ledger = {}, issueNumber = null, masterClosure = null, prdIssueNum = null } = {}) {
  if (ledger?.deliveryKind === 'plan-only' || ledger?.planBootstrap === true) {
    return { shouldClose: false, keyword: 'Part of', reason: 'plan-only-delivery' }
  }
  if (masterClosure?.applies && masterClosure?.isMasterPrd
    && masterClosure.state !== 'ready-auto-close' && masterClosure.state !== 'already-archived'
    && Number(issueNumber) === Number(prdIssueNum)) {
    return { shouldClose: false, keyword: 'Part of', reason: 'master-prd-open-slices' }
  }
  return { shouldClose: true, keyword: 'Fixes', reason: 'impl-delivery' }
}

export const AUTH_GRANT_SCOPES = Object.freeze(['doc', 'master-prd', 'repo-autonomous', 'topic-autonomous'])
const ONE_WAY_DOC_RE = /(?:^|\n)[^\n]*门型[^\n]*[:：]\s*`?one-way`?(?=\s|$|[；;，,。])/i
const INERT_STATUS_SET = new Set(['superseded', 'dropped', 'archived'])

function normApprovalRel(p) {
  return p ? (normRel(p) || null) : null
}

function isDocOneWay(fmData = {}, docText = '') {
  if (String(fmData?.door_type ?? fmData?.doorType ?? '').trim().toLowerCase() === 'one-way') return true
  const txt = String(docText ?? '')
  return ONE_WAY_DOC_RE.test(txt) && !/two-way\s*\|\s*one-way/i.test(txt)
}

function inferApprovalDocKind(docRel, fmData = {}) {
  const explicit = normStatus(fmData?.kind)
  if (['prd', 'spec', 'todo', 'tdd'].includes(explicit)) return explicit
  const norm = normApprovalRel(docRel)?.toLowerCase() ?? ''
  if (norm === 'docs/tdd.md') return 'tdd'
  if (norm.startsWith('docs/prd/') || norm.startsWith('docs/archive/prd/')) return 'prd'
  if (norm.startsWith('docs/specs/') || norm.startsWith('docs/archive/specs/')) return 'spec'
  if (norm.startsWith('docs/todo/') || norm.startsWith('docs/archive/todo/')) return 'todo'
  return parseDocFilename(norm)?.kind ?? 'spec'
}

function resolveDocMode(kind, fmData, docText, adapter) {
  return resolveEffectivePlanMode({
    kind, tier: fmData?.tier ?? null, caseType: fmData?.case ?? fmData?.case_type ?? null,
    doorType: isDocOneWay(fmData, docText) ? 'one-way' : 'two-way',
    multiSpec: fmData?.multi_spec === true, adapter, docText,
  })
}

function readHeadOidSync(root) {
  if (!root) return null
  const wtGitDir = resolveGitDirFast(root)
  const commonDir = wtGitDir ? (resolveCommonGitDir(wtGitDir, { treatAsGitDir: true }) ?? wtGitDir) : null
  return (wtGitDir && commonDir) ? (readHeadFast(wtGitDir, commonDir)?.oid ?? null) : null
}

function computeTddShaSync(mainRoot, docRoot = mainRoot) {
  for (const base of [docRoot, mainRoot].filter(Boolean)) {
    const abs = join(base, 'docs', 'TDD.md')
    if (existsSync(abs)) {
      const txt = readTextSafe(abs)
      if (txt !== undefined) return critiqueTextFingerprint(txt)
    }
  }
  return null
}

/** 计算两段式人工呈递回执指纹（绑定文档相对路径、正文指纹与可选 Brief 指纹）。 */
export function computePresentationSha({ docRel = '', docSha = '', briefFingerprint = null } = {}) {
  return sha256Text(`${normApprovalRel(docRel) ?? ''}|${String(docSha ?? '').trim().toLowerCase()}|${String(briefFingerprint ?? '').trim()}`).slice(0, 12)
}

/** 从仓外 state 域 auth-grants.json 读取 v2 授权账本（向后兼容 v1，永不写入 Git Frontmatter）。 */
export function readAuthGrantStore(mainRoot) {
  const storePath = resolveAuthGrantStorePath(mainRoot)
  const raw = readJsonSafe(storePath)
  const grants = (Array.isArray(raw?.grants) ? raw.grants : [])
    .map((g) => (g && typeof g === 'object' ? { ...g, scope: g.scope || 'doc' } : null))
    .filter(Boolean)
  const pendingReviews = (raw?.pendingReviews && typeof raw.pendingReviews === 'object' && !Array.isArray(raw.pendingReviews))
    ? { ...raw.pendingReviews }
    : {}
  return { storePath, schemaVersion: 2, grants, pendingReviews }
}

function mutateAuthGrantStore(mainRoot, mutator) {
  const lockPath = join(resolveStateLocksDir(mainRoot), 'auth-grants.lock')
  return withFileLockSync(lockPath, () => {
    const store = readAuthGrantStore(mainRoot)
    const now = new Date().toISOString()
    const { grants, pendingReviews, result } = mutator(store, now)
    writeJsonAtomic(store.storePath, { schemaVersion: 2, updatedAt: now, grants, pendingReviews })
    return result
  })
}

/** 读取单文档当前挂起的人工呈递回执（抗长对话压缩与跨代理交接）。 */
export function readPendingReview(mainRoot, docRel) {
  const norm = normApprovalRel(docRel)
  return (mainRoot && norm) ? (readAuthGrantStore(mainRoot).pendingReviews[norm] ?? null) : null
}

/** 写入或刷新单文档两段式人工呈递回执 `pendingReviews[docRel]`。 */
export function recordPendingReview(mainRoot, { docRel, docSha, briefFingerprint = null, briefHtmlPath = null } = {}) {
  const norm = normApprovalRel(docRel)
  if (!mainRoot || !norm) return null
  const presentationSha = computePresentationSha({ docRel: norm, docSha, briefFingerprint })
  return mutateAuthGrantStore(mainRoot, (store, now) => {
    const entry = {
      presentationSha, docRel: norm,
      docSha: String(docSha ?? '').trim().toLowerCase() || null,
      briefFingerprint: briefFingerprint ? String(briefFingerprint).trim() : null,
      briefHtmlPath: briefHtmlPath ? String(briefHtmlPath).trim() : null,
      presentedAt: now,
    }
    return { grants: store.grants, pendingReviews: { ...store.pendingReviews, [norm]: entry }, result: entry }
  })
}

/** 在仓外 `state/` 原子落盘 `authGrant` v2 授权凭证（同锁清理该文档 `pendingReviews`）。 */
export function recordAuthGrant(mainRoot, {
  scope = 'doc', docRel = null, docSha = null, taskId = null, topicId = null,
  mode = 'agent-attested', userQuote = '', oobRef = '', issuedBy = '',
  baseRefOid = null, tddSha = null, presentationSha = null,
} = {}) {
  const normScope = normStatus(scope || 'doc')
  if (!AUTH_GRANT_SCOPES.includes(normScope)) {
    throw makeErr('INVALID_INPUT_PAYLOAD', `INVALID_INPUT_PAYLOAD: 不支持的授权域「${scope}」（仅允许 ${AUTH_GRANT_SCOPES.join(' | ')}）`)
  }
  const normMode = normStatus(mode || 'agent-attested')
  if (normMode !== 'agent-attested' && normMode !== 'platform-oob') {
    throw makeErr('INVALID_INPUT_PAYLOAD', `INVALID_INPUT_PAYLOAD: 不支持的 authGrant 模式「${mode}」（仅允许 agent-attested | platform-oob）`)
  }
  const cleanQuote = String(userQuote ?? '').trim()
  const cleanOob = String(oobRef ?? '').trim()
  if (normMode === 'agent-attested') {
    const sub = evaluateTextSubstance(cleanQuote, { minChars: 6, subject: '人类授权原话' })
    if (!sub.ok) throw makeErr('BLOCKED_SHALLOW_OVERRIDE_REASON', `BLOCKED_SHALLOW_OVERRIDE_REASON: ${sub.reason}`)
  }
  if (normMode === 'platform-oob' && !cleanOob) {
    throw makeErr('BLOCKED_HUMAN_APPROVAL_REQUIRED', 'BLOCKED_HUMAN_APPROVAL_REQUIRED: platform-oob 授权必须附带平台外带凭据引用（oobRef）。', EXIT.HUMAN, { waiting: true })
  }
  const normDoc = normApprovalRel(docRel)
  const cleanTask = taskId ? String(taskId).trim() : null
  const cleanTopic = topicId ? String(topicId).trim().toLowerCase() : null
  return mutateAuthGrantStore(mainRoot, (store, now) => {
    const entry = {
      id: `ag-${sha256Text(`${normScope}|${normDoc ?? ''}|${cleanTask ?? ''}|${cleanTopic ?? ''}|${normMode}|${cleanQuote}|${cleanOob}|${Date.now()}`).slice(0, 12)}`,
      scope: normScope, docRel: normDoc, docSha: docSha ? String(docSha).trim().toLowerCase() : null, taskId: cleanTask,
      ...(cleanTopic ? { topicId: cleanTopic } : {}), mode: normMode,
      ...(cleanQuote ? { userQuote: cleanQuote } : {}), ...(cleanOob ? { oobRef: cleanOob } : {}),
      issuedBy: String(issuedBy ?? '').trim() || 'human',
      baseRefOid: baseRefOid ? String(baseRefOid).trim() : readHeadOidSync(mainRoot),
      tddSha: tddSha != null ? String(tddSha).trim().toLowerCase() : computeTddShaSync(mainRoot),
      ...(presentationSha ? { presentationSha } : {}), recordedAt: now,
    }
    const grants = [
      ...store.grants.filter((g) => !(g.scope === entry.scope && g.docRel === entry.docRel && g.taskId === entry.taskId && (g.topicId ?? null) === (entry.topicId ?? null) && g.mode === entry.mode)),
      entry,
    ]
    const pendingReviews = { ...store.pendingReviews }
    if (normDoc) delete pendingReviews[normDoc]
    return { grants, pendingReviews, result: { ok: true, grant: entry, storePath: store.storePath } }
  })
}

function grantSatisfiesMode(g, requiredMode) {
  if (!g) return false
  if (requiredMode === 'platform-oob') return g.mode === 'platform-oob' && Boolean(g.oobRef)
  return (g.mode === 'platform-oob' && Boolean(g.oobRef)) || (g.mode === 'agent-attested' && Boolean(g.userQuote))
}

function evaluateMasterPrdInheritance({ mainRoot, docRoot, docRel, docText, fmData, grants, requiredMode }) {
  const rawRelPrd = typeof fmData?.related_prd === 'string' ? fmData.related_prd.trim() : ''
  if (!rawRelPrd || /^(?:无|none|null)$/i.test(rawRelPrd)) return null
  const specAbs = resolve(docRoot || mainRoot, docRel)
  const prdAbs = [resolve(dirname(specAbs), rawRelPrd), resolve(docRoot || mainRoot, rawRelPrd), resolve(mainRoot, rawRelPrd)].find((p) => existsSync(p)) ?? null
  if (!prdAbs) return null
  const prdRel = normApprovalRel(relative(docRoot || mainRoot, prdAbs))
  const prdGrant = grants.find((g) => g.scope === 'master-prd' && normApprovalRel(g.docRel) === prdRel)
  if (!prdGrant) return null

  const prdText = readTextSafe(prdAbs) ?? ''
  const prdFm = parseDocFrontmatter(prdText).data ?? {}
  const curPrdSha = critiqueTextFingerprint(prdText)
  if (prdGrant.docSha && prdGrant.docSha !== curPrdSha) {
    return { ok: false, driftReason: 'master_prd_sha_drift', detail: `父总控 PRD (${prdRel}) 正文指纹已变更（${prdGrant.docSha} -> ${curPrdSha}），须重新人工确认` }
  }
  const fn = parseDocFilename(docRel)
  const sliceTokens = [...new Set([fmData?.task_id, fn?.slug].map((x) => String(x ?? '').trim().toLowerCase()).filter(Boolean))]
  if (sliceTokens.length > 0 && !sliceTokens.some((tok) => prdText.toLowerCase().includes(tok))) {
    return { ok: false, driftReason: 'unplanned_slice', detail: `子切片 ${docRel}（${sliceTokens.join('/')}）未在父总控 PRD (${prdRel}) 中规划登记` }
  }
  if (isDocOneWay(fmData, docText)) {
    return { ok: false, driftReason: 'door_escalated_one_way', detail: `子切片 ${docRel} 为 one-way 不可逆门型，禁止自动继承总控 PRD 授权` }
  }
  const specHr = Array.isArray(fmData?.high_risk_paths) ? fmData.high_risk_paths.map((x) => String(x ?? '').trim()).filter(Boolean) : []
  const prdHr = Array.isArray(prdFm?.high_risk_paths) ? prdFm.high_risk_paths.map((x) => String(x ?? '').trim()).filter(Boolean) : []
  const undeclaredHr = specHr.filter((p) => !prdHr.includes(p) && !prdText.includes(p))
  if (fmData?.conflicts_tdd === true || undeclaredHr.length > 0) {
    return { ok: false, driftReason: 'high_risk_scope_drift', detail: `子切片 ${docRel} 引入父 PRD 未声明的高风险边界（${undeclaredHr.join(', ') || 'conflicts_tdd'}）` }
  }
  const curTddSha = computeTddShaSync(mainRoot, docRoot)
  if (!grantSatisfiesMode(prdGrant, requiredMode)) {
    return { ok: false, driftReason: 'authority_or_tdd_drift', detail: `当前仓库要求 ${requiredMode}，父 PRD 授权模式（${prdGrant.mode}）不满足` }
  }
  if (prdGrant.tddSha && curTddSha && prdGrant.tddSha !== curTddSha) {
    return { ok: false, driftReason: 'authority_or_tdd_drift', detail: `docs/TDD.md 架构基线已漂移（${prdGrant.tddSha} -> ${curTddSha}），继承授权失效` }
  }
  return { ok: true, mode: prdGrant.mode, scope: 'master-prd', inheritedFrom: prdRel, grant: prdGrant, fromStore: true }
}

/** 核验仓外 state 域 auth-grants.json v2 是否存在满足当前 `adapter.authority`、正文 SHA、5 项防漂移与 4 红线的有效授权。 */
export function verifyAuthGrant(mainRoot, {
  docRel = null, docSha = null, docKind = null, docText = '', fmData = null, docRoot = mainRoot,
  taskId = null, topicId = null, adapter = null, humanApproved = false, userQuote = '', oobRef = '', allowInline = false,
} = {}) {
  const requiredMode = adapter?.authority?.mode === 'platform-oob' ? 'platform-oob' : 'agent-attested'
  const normDoc = normApprovalRel(docRel)
  const cleanTask = taskId ? String(taskId).trim() : null
  const cleanTopic = topicId ? String(topicId).trim().toLowerCase() : null
  const effDocSha = docSha ? String(docSha).trim().toLowerCase() : (docText ? critiqueTextFingerprint(docText) : null)
  const effKind = docKind || (normDoc ? inferApprovalDocKind(normDoc, fmData ?? {}) : null)
  const store = mainRoot ? readAuthGrantStore(mainRoot) : { grants: [] }
  let driftReason = null
  let driftDetail = ''

  for (const g of store.grants) {
    if (g.scope !== 'doc' && g.scope !== 'master-prd') continue
    const docHit = normDoc && g.docRel && normApprovalRel(g.docRel) === normDoc
    const taskHit = !normDoc && cleanTask && g.taskId && g.taskId === cleanTask
    if ((!docHit && !taskHit) || !grantSatisfiesMode(g, requiredMode)) continue
    if (g.docSha && effDocSha && g.docSha !== effDocSha) {
      driftReason = 'doc_sha_drift'
      driftDetail = `${normDoc} 正文已改动（授权 SHA=${g.docSha} !== 当前=${effDocSha}），须重新人工确认`
      continue
    }
    return { ok: true, mode: g.mode, scope: g.scope, grant: g, fromStore: true }
  }

  if (effKind === 'spec' && normDoc && fmData && mainRoot) {
    const inh = evaluateMasterPrdInheritance({ mainRoot, docRoot, docRel: normDoc, docText, fmData, grants: store.grants, requiredMode })
    if (inh?.ok) return inh
    if (inh && !inh.ok) { driftReason = inh.driftReason; driftDetail = inh.detail }
  }

  const oneWay = isDocOneWay(fmData ?? {}, docText)
  const isCase5 = effKind === 'tdd' || fmData?.conflicts_tdd === true
  const curTddSha = mainRoot ? computeTddShaSync(mainRoot, docRoot) : null
  if (!oneWay && !isCase5) {
    const autoGrant = store.grants.find((g) => {
      if (g.scope !== 'repo-autonomous' && g.scope !== 'topic-autonomous') return false
      if (!grantSatisfiesMode(g, requiredMode)) return false
      if (g.tddSha && curTddSha && g.tddSha !== curTddSha) return false
      if (g.scope === 'repo-autonomous') return true
      const gTopic = String(g.topicId ?? '').trim().toLowerCase()
      return Boolean(gTopic && ((cleanTopic && gTopic === cleanTopic) || (cleanTask && gTopic === cleanTask.toLowerCase())))
    })
    if (autoGrant) return { ok: true, mode: autoGrant.mode, scope: autoGrant.scope, grant: autoGrant, fromStore: true }
  }

  const cleanOob = String(oobRef ?? '').trim()
  if (cleanOob) return { ok: true, mode: 'platform-oob', scope: 'doc', grant: { mode: 'platform-oob', oobRef: cleanOob }, fromStore: false }
  const cleanQuote = String(userQuote ?? '').trim()
  if (allowInline && humanApproved && requiredMode === 'agent-attested' && cleanQuote.length >= 4) {
    return { ok: true, mode: 'agent-attested', scope: 'doc', grant: { mode: 'agent-attested', userQuote: cleanQuote }, fromStore: false }
  }
  return { ok: false, requiredMode, grant: null, fromStore: false, driftReason, driftDetail }
}

function buildDocReviewPacket({ mainRoot, docRoot, docRel, docKind, reason, briefState = null }) {
  const artifacts = [{ label: `${String(docKind || 'plan').toUpperCase()} 文档`, path: docRel, kind: docKind || 'plan' }]
  if (briefState?.htmlPath) artifacts.push({ label: 'Living Visual Brief', absPath: briefState.htmlPath, kind: 'visual-brief' })
  return buildHumanReviewPacket({
    title: `等待人类确认规划文档：${docRel}`, reason, artifacts,
    workRoot: docRoot || mainRoot, mainRoot: mainRoot || docRoot,
    promptLines: [
      '请先点击上方链接审阅完整规划文档（与可视化简报）后再回复明确确认意见；',
      '未获人类明确确认前，代理严禁自行继续审批或编码。',
    ],
  })
}

/** 规划文档审批前单源人工授权与两段式 `pendingReviews` 门禁（纯同步，`briefState` 由调用方注入）。 */
export function assertHumanApprovalForDoc({
  mainRoot, docRoot = mainRoot, docRel, docKind = null, taskId = null, topicId = null,
  fmData = {}, docText = '', adapter = null, humanApproved = false, userQuote = '', oobRef = '',
  issuedBy = 'human', briefState = null, requireHumanApproval = false,
  skipCritiqueReason = '', hostMode = 'multi-agent',
} = {}) {
  const kind = docKind || inferApprovalDocKind(docRel, fmData)
  const effMode = resolveDocMode(kind, fmData, docText, adapter)
  if (effMode !== 'interactive' && requireHumanApproval !== true) {
    return { required: false, ok: true, planMode: effMode }
  }

  const docSha = critiqueTextFingerprint(docText)
  const verified = verifyAuthGrant(mainRoot, { docRel, docSha, docKind: kind, docText, fmData, docRoot, taskId, topicId, adapter, oobRef })
  const targetScope = (kind === 'prd' && fmData?.multi_spec === true) ? 'master-prd' : 'doc'
  if (verified.ok) {
    const persisted = (!verified.fromStore && mainRoot)
      ? recordAuthGrant(mainRoot, {
          scope: targetScope, docRel, docSha, taskId, topicId, mode: verified.mode,
          userQuote: verified.grant?.userQuote ?? '', oobRef: verified.grant?.oobRef ?? '',
          issuedBy, tddSha: computeTddShaSync(mainRoot, docRoot),
        }).grant
      : verified.grant
    return { required: true, ok: true, planMode: effMode, grant: persisted, inheritedFrom: verified.inheritedFrom ?? null }
  }

  const briefFp = briefState?.briefFingerprint ?? null
  const presentationSha = computePresentationSha({ docRel, docSha, briefFingerprint: briefFp })
  const cleanSkip = String(skipCritiqueReason ?? '').trim()
  const isSingleSessionSkip = Boolean(hostMode === 'single-session' && humanApproved && cleanSkip && verified.requiredMode === 'agent-attested')
  const effectiveQuote = String(userQuote ?? '').trim() || (isSingleSessionSkip ? cleanSkip : '')
  const pending = mainRoot ? readPendingReview(mainRoot, docRel) : null

  if (humanApproved && verified.requiredMode === 'agent-attested' && (isSingleSessionSkip || (pending && pending.presentationSha === presentationSha))) {
    const rec = recordAuthGrant(mainRoot, {
      scope: targetScope, docRel, docSha, taskId, topicId, mode: 'agent-attested',
      userQuote: effectiveQuote, issuedBy, presentationSha, tddSha: computeTddShaSync(mainRoot, docRoot),
    })
    return { required: true, ok: true, planMode: effMode, grant: rec.grant }
  }

  const recordedPending = mainRoot
    ? recordPendingReview(mainRoot, { docRel, docSha, briefFingerprint: briefFp, briefHtmlPath: briefState?.htmlPath ?? null })
    : { presentationSha }
  const modeHint = verified.driftDetail || (verified.requiredMode === 'platform-oob'
    ? '当前策略要求 platform-oob 维护者外带审批凭证（--oob-ref）'
    : (humanApproved
      ? '检测到首次呈递前偷带 --human-approved 或呈递后文档/简报已变更，已写入最新呈递回执，须先向人类展示并获取确认原话'
      : '当前文档为交互审批态且缺少匹配正文指纹的仓外人类授权，已写入呈递回执，等待人类审阅确认'))
  const reasonText = `BLOCKED_HUMAN_APPROVAL_REQUIRED: ${docRel} 缺少有效人类确认授权——${modeHint}。`
  const reviewPacket = buildDocReviewPacket({ mainRoot, docRoot, docRel, docKind: kind, reason: reasonText, briefState })
  const outSha = recordedPending?.presentationSha ?? presentationSha
  throw makeErr('BLOCKED_HUMAN_APPROVAL_REQUIRED', reasonText, EXIT.HUMAN, {
    waiting: true, presentationSha: outSha, driftReason: verified.driftReason ?? null, reviewPacket,
    details: {
      presentationSha: outSha, ...(verified.driftReason ? { driftReason: verified.driftReason } : {}),
      reviewArtifacts: reviewPacket.reviewArtifacts,
      humanReview: { title: reviewPacket.title, reason: reviewPacket.reason, promptLines: reviewPacket.promptLines },
    },
  })
}

function failPlan(reason, code = 'BLOCKED_PLAN_NOT_READY', exitCode = EXIT.FACT, extra = null) {
  return { ok: false, blocked: true, code, exitCode, reason, ...(extra ?? {}) }
}

/** 唯一真理同步规划审批校验（覆盖状态、Critique 正文指纹、历史旧戳边界与仓外 `authGrant` v2，零 Visual 导入）。 */
export function verifyPlanApprovalState({
  mainRoot, docRoot = mainRoot, docRel, docText = null, fmData = null, docKind = null,
  taskId = null, topicId = null, adapter = null, ledgerEntry = null, briefState = null,
  requireAuthGrant = true, checkLegacyNoShaInGit = true,
} = {}) {
  const normDoc = normApprovalRel(docRel)
  if (!normDoc) return failPlan('缺少目标规划文档路径')
  const abs = resolve(docRoot || mainRoot, normDoc)
  const text = docText ?? (existsSync(abs) ? readTextSafe(abs) : null)
  if (text == null) return failPlan(`${normDoc} 不存在或不可读`)
  const fm = fmData ?? parseDocFrontmatter(text).data ?? {}
  const kind = docKind || inferApprovalDocKind(normDoc, fm)
  const st = normStatus(fm?.status)
  if (INERT_STATUS_SET.has(st)) return failPlan(`${normDoc} 已作废（status=${st}）`)
  if ((normDoc.startsWith('docs/archive/specs/') && st === 'implemented' && fm?.approved === true)
    || (normDoc.startsWith('docs/archive/prd/') && st === 'done')) {
    return { ok: true, blocked: false, exitCode: EXIT.OK, kind, basis: 'archived-finalized' }
  }

  const effMode = resolveDocMode(kind, fm, text, adapter)
  if (kind === 'todo' && effMode === 'autonomous') {
    return { ok: true, blocked: false, exitCode: EXIT.OK, kind, planMode: effMode, basis: 'not-applicable' }
  }

  const statusReady = isApprovingStatus(kind, st)
    || (kind === 'spec' && (fm?.approved === true || st === 'in_review' || st === 'implemented'))
    || (kind === 'prd' && (st === 'in_review' || st === 'done'))
  if (!statusReady) return failPlan(`${normDoc} 尚未进入已批准状态（status=${st || '空'}, approved=${fm?.approved === true}）`)

  const currentSha = critiqueTextFingerprint(text)
  const stamp = typeof fm?.plan_critique === 'string' ? fm.plan_critique.trim() : ''
  const critiqueWord = normStatus(stamp).split(/[\s(]+/)[0]
  let critiqueOk = false
  let critiqueErr = `${normDoc} 缺少有效规划内审记录（plan_critique=${stamp || '空'}）`
  const fmOv = typeof fm?.critique_override === 'string' ? fm.critique_override.trim() : ''
  const fmOvObj = (() => {
    if (fm?.critique_override && typeof fm.critique_override === 'object') return fm.critique_override
    if (fmOv.startsWith('{')) { try { return JSON.parse(fmOv) } catch { return null } }
    return null
  })()
  const fmOvApproved = fmOvObj?.approved === true || /^approved\b/i.test(fmOv)
  if (critiqueWord === 'passed') {
    const stampSha = /\bsha=([a-f0-9]{8,64})\b/i.exec(stamp)?.[1]?.toLowerCase() ?? ''
    const lastPassed = Array.isArray(ledgerEntry?.rounds) ? [...ledgerEntry.rounds].reverse().find((r) => r?.verdict === 'passed') : null
    const recSha = stampSha || String(lastPassed?.artifact_baseline?.shortSha ?? lastPassed?.sha ?? '').trim().toLowerCase()
    if (recSha) {
      critiqueOk = currentSha.startsWith(recSha) || recSha.startsWith(currentSha)
      if (!critiqueOk) critiqueErr = `${normDoc} 在 critique-pass 后正文已改动（recorded=${recSha} !== current=${currentSha}）`
    } else if (checkLegacyNoShaInGit && hasLegacyNoShaPassedInGit(docRoot || mainRoot, normDoc)) {
      critiqueOk = true
    } else {
      critiqueErr = `${normDoc} 的 passed 印记缺少 sha= 正文指纹绑定且非 Git 历史旧文档`
    }
  } else if (critiqueWord === 'skipped') {
    const skipAuth = ledgerEntry?.skipApproved
    const skipSha = String(skipAuth?.sha ?? '').trim().toLowerCase()
    critiqueOk = Boolean(skipAuth?.approved === true && skipAuth?.humanApproved === true && skipAuth?.hostMode === 'single-session' && skipSha && skipSha === currentSha)
    if (!critiqueOk) critiqueErr = `${normDoc} 的 skipped 跳过内审缺少匹配当前正文 SHA 的仓外授权记录`
  } else if (ledgerEntry?.override?.approved === true || fmOvApproved) {
    const ovSha = String(ledgerEntry?.override?.sha ?? fmOvObj?.sha ?? (/\bsha=([a-f0-9]{8,64})\b/i.exec(fmOv)?.[1] ?? '')).trim().toLowerCase()
    const ovReason = String(ledgerEntry?.override?.reason ?? fmOvObj?.reason ?? (/reason=([^)]+)/i.exec(fmOv)?.[1] ?? '')).trim()
    critiqueOk = Boolean(ovReason && (!ovSha || ovSha === currentSha))
    if (!critiqueOk) critiqueErr = `${normDoc} 的 critique-override 已过期或缺少原因`
  }
  if (!critiqueOk) return failPlan(critiqueErr)

  if (effMode === 'interactive' && requireAuthGrant !== false) {
    const auth = verifyAuthGrant(mainRoot, {
      docRel: normDoc, docSha: currentSha, docKind: kind, docText: text, fmData: fm, docRoot, taskId: taskId ?? fm?.task_id ?? null, topicId, adapter,
    })
    if (!auth.ok) {
      const reason = `BLOCKED_HUMAN_APPROVAL_REQUIRED: ${normDoc} 缺少匹配当前正文 SHA(${currentSha}) 的仓外人类确认授权${auth.driftDetail ? `（${auth.driftDetail}）` : ''}，禁止绕过人类审批直接生效。`
      const reviewPacket = buildDocReviewPacket({ mainRoot, docRoot, docRel: normDoc, docKind: kind, reason, briefState })
      return failPlan(reason, 'BLOCKED_HUMAN_APPROVAL_REQUIRED', EXIT.HUMAN, { waiting: true, driftReason: auth.driftReason ?? null, reviewPacket })
    }
    return { ok: true, blocked: false, exitCode: EXIT.OK, kind, planMode: effMode, grant: auth.grant, inheritedFrom: auth.inheritedFrom ?? null }
  }
  return { ok: true, blocked: false, exitCode: EXIT.OK, kind, planMode: effMode }
}

/** 供 `doc-plan.mjs authorize --auth-scope` 调用的仓外授权落盘入口。 */
export function authorizePlanScope(mainRoot, {
  docRoot = mainRoot, authScope, file = null, taskId = null, topicId = null,
  reason = '', oobRef = '', issuedBy = 'human', adapter = null,
} = {}) {
  const scope = normStatus(authScope)
  if (!AUTH_GRANT_SCOPES.includes(scope)) {
    throw makeErr('INVALID_INPUT_PAYLOAD', `INVALID_INPUT_PAYLOAD: --auth-scope 仅支持 ${AUTH_GRANT_SCOPES.join(' | ')}，收到：${authScope || '(空)'}`)
  }
  const requiredMode = adapter?.authority?.mode === 'platform-oob' ? 'platform-oob' : 'agent-attested'
  const cleanOob = String(oobRef ?? '').trim()
  const mode = cleanOob ? 'platform-oob' : 'agent-attested'
  if (requiredMode === 'platform-oob' && mode !== 'platform-oob') {
    throw makeErr('BLOCKED_HUMAN_APPROVAL_REQUIRED', 'BLOCKED_HUMAN_APPROVAL_REQUIRED: 当前仓配置了 platform-oob，authorize 必须提供 --oob-ref <凭据>。', EXIT.HUMAN, { waiting: true })
  }
  let docRel = null
  let docSha = null
  if (scope === 'doc' || scope === 'master-prd') {
    if (!file || !String(file).trim()) {
      throw makeErr('INVALID_INPUT_PAYLOAD', `INVALID_INPUT_PAYLOAD: --auth-scope ${scope} 必须传入 --file <docPath>`)
    }
    const abs = resolve(docRoot || mainRoot, String(file).trim())
    if (!existsSync(abs)) throw makeErr('FILE_NOT_FOUND', `FILE_NOT_FOUND: 找不到目标文档 ${file}`, EXIT.ACTION)
    docRel = normApprovalRel(relative(docRoot || mainRoot, abs))
    docSha = critiqueTextFingerprint(readTextSafe(abs) ?? '')
  } else if (scope === 'topic-autonomous' && !String(topicId ?? taskId ?? '').trim()) {
    throw makeErr('INVALID_INPUT_PAYLOAD', 'INVALID_INPUT_PAYLOAD: --auth-scope topic-autonomous 必须传入 --topic <主题> 或 --task <id>')
  }
  return recordAuthGrant(mainRoot, {
    scope, docRel, docSha, taskId, topicId: topicId ?? (scope === 'topic-autonomous' ? taskId : null),
    mode, userQuote: reason, oobRef: cleanOob, issuedBy,
    baseRefOid: readHeadOidSync(mainRoot), tddSha: computeTddShaSync(mainRoot, docRoot),
  })
}
