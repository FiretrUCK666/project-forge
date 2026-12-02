/**
 * flow-merge-claim.mjs —— 任务认领/接管/释放、合并前溯源/视觉门检查与 1:N 总控 Issue 关单保护。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），拆分自 flow-merge.mjs 以严守单文件 <= 800 行红线。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { emitBlockedOutput, printNextStep, withNextSteps } from '../../lib/cli.mjs'
import { buildContextBrief, extractDocBriefSeeds, formatContextBriefLines } from '../../lib/context-brief.mjs'
import { evaluateIssueCloseGuard } from '../../lib/doc-approval.mjs'
import { formatAttribution } from '../../lib/docs.mjs'
import { buildSliceGraph } from '../../lib/doc-slice-graph.mjs'
import { EXIT } from '../../lib/exit-codes.mjs'
import { gitRun, posixPath } from '../../lib/git.mjs'
import { readGitConfigFast, readGitObjectFast, resolveCommonGitDir } from '../../lib/git-fast.mjs'
import { isNonImplRoleActor, isValidActorName, resolveHostMode } from '../../lib/harness-context.mjs'
import { TERMINAL_DOC_STATUSES, rememberPreviousImplementer, resolveTaskContext, sanitizeTaskId, updateTaskLedger, verifyPlanningProvenance } from '../../lib/ledger.mjs'
import { collectMasterIssueCriteriaState } from '../../lib/master-criteria-sync.mjs'
import {
  detectDeclaredRepo, isVerifiedTier, parseFlowInputs, parseIssueNumbers, parsePfStateTags, parsePrNumber,
  parseRemoteUrls, probeForWrite, resolveIdentityLayers,
} from '../../lib/platform.mjs'
import { resolveRepoAdapter } from '../../lib/repo-adapter.mjs'
import { registerImplementer } from '../../lib/sandbox-scope.mjs'
import { createTaskBackend } from '../../lib/task-backend.mjs'
import { buildTargetRepoContext, syncTaskDocsSafe } from './flow-context.mjs'

export { collectMasterIssueCriteriaState }

function mergeClaimedImplementers(curList, actor, { phase = 'claim', isTakeover = false } = {}) {
  const base = Array.isArray(curList) ? [...curList] : []
  if (!isValidActorName(actor) || isNonImplRoleActor(actor)) return base
  const clean = String(actor).trim()
  const reg = registerImplementer({ implementers: base }, { actor: clean, writeScope: [], phase })
  if (reg.ok) return reg.implementers
  if (isTakeover) {
    const now = new Date().toISOString()
    return [{ actor: clean, writeScope: [], phase, registeredAt: now, updatedAt: now }]
  }
  return base
}

/** 解析 Issue 评论流中的最新有效认领状态（claim/takeover 激活，release 释放）。 */
export function analyzeIssueClaimState(comments = []) {
  let activeClaim = null
  for (const c of Array.isArray(comments) ? comments : []) {
    const states = Array.isArray(c?.pfStates) && c.pfStates.length > 0 ? c.pfStates : (c?.pfState ? [c.pfState] : parsePfStateTags(c?.body ?? ''))
    for (const st of states) {
      const action = String(st?.action ?? '').toLowerCase()
      if (action === 'claim' || action === 'takeover') {
        activeClaim = {
          action, actor: st.agent || st.actor || st.owner || c?.author || null,
          account: st.account ?? null,
          verifiedPlatformLogin: Boolean(st.verifiedPlatformLogin),
          agent: st.agent ?? null,
          login: c?.author ?? null, taskId: st.taskId ?? null, branch: st.branch ?? null,
          reason: st.reason ?? null, commentId: c?.id ?? null, createdAt: c?.createdAt ?? null,
        }
      } else if (action === 'release') {
        const relActor = st.agent || st.actor || c?.author || null
        if (!activeClaim || !relActor || !activeClaim.actor
          || String(relActor).toLowerCase() === String(activeClaim.actor).toLowerCase()
          || (c?.author && activeClaim.login && c.author.toLowerCase() === activeClaim.login.toLowerCase())
          || (st.taskId && activeClaim.taskId && st.taskId === activeClaim.taskId)) {
          activeClaim = null
        }
      }
    }
  }
  return activeClaim
}

function isSameClaimant(activeClaim, actor, viewerLogin) {
  if (!activeClaim) return true
  const aNorm = String(actor ?? '').trim().toLowerCase()
  const cNorm = String(activeClaim.actor ?? '').trim().toLowerCase()
  if (cNorm && aNorm) return cNorm === aNorm
  if (viewerLogin && activeClaim.login) return String(viewerLogin).trim().toLowerCase() === String(activeClaim.login).trim().toLowerCase()
  return false
}

/** 校验认领与合并前规划溯源基线及作者/实施者分离（拒绝手工篡改 `owner:` 与自建自改）。 */
export function assertClaimOrMergeProvenance({
  mainRoot, docRoot = mainRoot, ledger = {}, taskId = null, actor = null, opts = {},
} = {}) {
  const hostMode = resolveHostMode(opts)
  const humanApproved = Boolean(opts['human-approved'])
  const caseNum = Number(ledger?.caseType ?? 3)
  const cleanActor = isValidActorName(actor) ? String(actor).trim() : null

  if (cleanActor && caseNum >= 2 && hostMode !== 'single-session' && isNonImplRoleActor(cleanActor)) {
    return {
      ok: false,
      blocked: true,
      code: 'BLOCKED_MISSING_ACTOR',
      exitCode: EXIT.USAGE,
      reason: `Case ${caseNum} 多代理模式下，实施认领者（${cleanActor}）不能为调度协调者或审查角色。`,
    }
  }

  const docRels = [ledger?.specFile, ledger?.todoFile, ledger?.prdFile].filter(Boolean)
  const effectiveDocRoot = docRels.some((rel) => existsSync(resolve(docRoot, rel))) ? docRoot : mainRoot
  return verifyPlanningProvenance({
    mainRoot,
    docRoot: effectiveDocRoot,
    docRels,
    taskId: taskId ?? ledger?.taskId ?? null,
    ledger,
    implementerId: cleanActor,
    hostMode,
    humanApproved,
    isGit: existsSync(resolve(mainRoot, '.git')),
  })
}

/**
 * Root Cause B：1:N 总控 Issue 关单保护。
 * 经 `buildSliceGraph(mainRoot)` 检查关联 Issue 是否对应 `multi_spec: true` 总控 PRD 且仍有未完成兄弟切片；
 * 只要还有任意兄弟切片未完（`!done && !archived`），严禁自动关闭总控 Issue（仅记录进展）。
 */
export function evaluateMasterIssueCloseGuard({
  mainRoot,
  implRoot = null,
  issueNumber,
  ledger = {},
  taskId = null,
  baseBranch = null,
} = {}) {
  const issNum = Number(issueNumber)
  const closeCheck = evaluateIssueCloseGuard({ ledger, issueNumber: issNum })
  if (!closeCheck.shouldClose) {
    let matchedMaster = null
    if (mainRoot && (ledger?.prdFile || ledger?.archivedPrdFile || Number.isInteger(issNum))) {
      try {
        const g0 = buildSliceGraph(mainRoot)
        const ledgerPrd = ledger?.prdFile ? posixPath(ledger.prdFile) : (ledger?.archivedPrdFile ? posixPath(ledger.archivedPrdFile) : null)
        matchedMaster = [...(g0.masters ?? []), ...(g0.prds ?? [])]
          .filter((p) => p && p.data?.multi_spec === true)
          .find((p) => (Number(p.data?.issue) > 0 && Number(p.data?.issue) === issNum)
            || (ledgerPrd && (posixPath(p.rel) === ledgerPrd || posixPath(p.rel).endsWith(`/${ledgerPrd.split('/').pop()}`))))
          ?? null
      } catch { /* ignore */ }
    }
    return {
      shouldClose: false,
      isMasterPrd: Boolean(matchedMaster),
      ...(matchedMaster ? { masterPrd: matchedMaster.rel } : {}),
      reason: closeCheck.reason,
      remainingSiblings: [],
      progressNote: matchedMaster
        ? `[规划引导合并保护] 本 PR 为总控 PRD \`${matchedMaster.rel}\` 的规划交付（deliveryKind=${ledger?.deliveryKind ?? 'plan-only'}），保留 Master Issue #${issNum} 开启（Part of #${issNum}）。`
        : `[规划交付保护] 当前任务 deliveryKind=${ledger?.deliveryKind ?? 'plan-only'}，保留 Issue #${issNum} 开启（Part of #${issNum}）。`,
    }
  }
  if (!mainRoot || !Number.isInteger(issNum) || issNum <= 0) {
    return { shouldClose: true, isMasterPrd: false, remainingSiblings: [], progressNote: null }
  }
  const graph = buildSliceGraph(mainRoot)
  const prds = [...(graph.masters ?? []), ...(graph.prds ?? [])]
    .filter((p) => p && p.data?.multi_spec === true)
  if (prds.length === 0) {
    return { shouldClose: true, isMasterPrd: false, remainingSiblings: [], progressNote: null }
  }

  const implSliceState = new Map()
  let implGraph = null
  if (implRoot && existsSync(implRoot)) {
    try {
      implGraph = buildSliceGraph(implRoot)
      for (const s of implGraph.slices ?? []) {
        if (s.kind === 'spec' && s.key) implSliceState.set(s.key, s)
      }
    } catch { /* ignore */ }
  }

  const ledgerPrdNorm = ledger?.prdFile ? posixPath(ledger.prdFile) : (ledger?.archivedPrdFile ? posixPath(ledger.archivedPrdFile) : null)
  const ledgerSpecNorm = ledger?.specFile ? posixPath(ledger.specFile) : (ledger?.archivedSpecFile ? posixPath(ledger.archivedSpecFile) : null)
  const allSlices = [...(graph.slices ?? []), ...(implGraph?.slices ?? [])]
  const isSliceSpecIssue = allSlices.some((s) => s.kind === 'spec' && Number(s.data?.issue) === issNum)
  const isSliceTaskOwnIssue = Boolean(ledgerSpecNorm) && ledger?.planBootstrap !== true
  const master = prds.find((p) => {
    const masterIssue = Number(p.data?.issue)
    if (Number.isInteger(masterIssue) && masterIssue > 0) return masterIssue === issNum
    if (isSliceSpecIssue || isSliceTaskOwnIssue) return false
    if (ledgerPrdNorm && (posixPath(p.rel) === ledgerPrdNorm || posixPath(p.rel).endsWith(`/${ledgerPrdNorm.split('/').pop()}`))) return true
    return false
  })
  if (!master) {
    return { shouldClose: true, isMasterPrd: false, remainingSiblings: [], progressNote: null }
  }

  const siblings = (graph.slices ?? []).filter((s) => s.kind === 'spec' && s.masterRel === master.rel)
  const remainingSiblings = []
  for (const sib of siblings) {
    const implOverlay = sib.key ? implSliceState.get(sib.key) : null
    const st = String(implOverlay?.status ?? sib.status ?? '').toLowerCase()
    const isSelf = (taskId && sib.key === taskId)
      || (ledgerSpecNorm && (posixPath(sib.rel) === ledgerSpecNorm || posixPath(sib.rel).split('/').pop() === ledgerSpecNorm.split('/').pop()))
    const isTerminal = isSelf || Boolean(sib.done || sib.archived || implOverlay?.done || implOverlay?.archived || TERMINAL_DOC_STATUSES.has(st))
    if (!isTerminal) {
      remainingSiblings.push({
        taskId: sib.key,
        rel: sib.rel,
        status: st || 'pending',
      })
    }
  }

  if (remainingSiblings.length > 0) {
    const baseLabel = baseBranch || ledger?.baseBranch || '默认基线'
    const names = remainingSiblings.map((s) => `\`${s.taskId}\` (${s.status})`).join('、')
    const progressNote = [
      `[1:N 切片合并进展] 切片 \`${taskId ?? ledger?.taskId ?? 'unknown'}\` 已合入 \`${baseLabel}\`。`,
      `- 关联总控 PRD：\`${master.rel}\`（\`multi_spec: true\`）`,
      `- 尚有 ${remainingSiblings.length} 个未完成兄弟切片：${names}`,
      `- 按总控关单保护门禁保留 Issue #${issNum} 开启，待全部兄弟切片达成终态后自动关闭。`,
    ].join('\n')
    return {
      shouldClose: false,
      isMasterPrd: true,
      masterPrd: master.rel,
      reason: 'master-prd-incomplete-slices',
      remainingSiblings,
      progressNote,
    }
  }

  return {
    shouldClose: true,
    isMasterPrd: true,
    masterPrd: master.rel,
    reason: 'all-slices-terminal',
    remainingSiblings: [],
    progressNote: null,
  }
}

const claimRef = (taskId) => `refs/pf/claims/${sanitizeTaskId(taskId)}`
const claimWildcardSpec = () => ['+refs/pf/claims/', '*:refs/pf/claims/', '*'].join('')
const isLocalOrOfflineClaim = (role, opts) => role === 'local-only' || role === 'local-ledger-only' || Boolean(opts?.offline)
const claimRemote = (remoteUrls, role, opts = {}) => (!remoteUrls || Object.keys(remoteUrls).length === 0 || isLocalOrOfflineClaim(role, opts)) ? null : (remoteUrls.origin ? 'origin' : Object.keys(remoteUrls)[0])
export async function fetchGitClaimRefs(mainRoot, { remoteUrls = {}, role = 'local-only', branch = null, opts = {} } = {}) {
  const remote = claimRemote(remoteUrls, role, opts)
  if (!remote || opts?.['skip-fetch'] || opts?._ghClient) return { ok: false, skipped: true, remote }
  const res = await gitRun(mainRoot, ['fetch', '--no-tags', remote, claimWildcardSpec()]).catch(() => ({ ok: false }))
  if (branch) await gitRun(mainRoot, ['fetch', '--no-tags', remote, branch]).catch(() => null)
  return { ok: Boolean(res?.ok), remote }
}
function parseClaimCommitBody(raw) {
  const txt = String(raw ?? '').trim()
  if (!txt) return {}
  try { return JSON.parse(txt) } catch { /* fall through to two-paragraph format */ }
  const splitIdx = txt.search(/\r?\n\r?\n/)
  const jsonPart = splitIdx >= 0 ? txt.slice(splitIdx).trim() : txt.slice(txt.indexOf('{')).trim()
  try { return JSON.parse(jsonPart) } catch { return {} }
}
export async function readGitClaimLease(mainRoot, taskId) {
  const ref = claimRef(taskId)
  const show = await gitRun(mainRoot, ['show-ref', '--verify', '--', ref]).catch(() => ({ ok: false, stdout: '' }))
  if (!show?.ok) return null
  const oid = show.stdout.trim().split(/\s+/)[0]
  const body = await gitRun(mainRoot, ['log', '-1', '--format=%B', oid]).catch(() => ({ ok: false, stdout: '' }))
  return { ref, oid, ...parseClaimCommitBody(body.stdout) }
}
function parseCommitPayloadFromObject(rawBuf) {
  if (!rawBuf) return {}
  const text = Buffer.isBuffer(rawBuf) ? rawBuf.toString('utf8') : String(rawBuf)
  const bodyIdx = text.indexOf('\n\n')
  return parseClaimCommitBody(bodyIdx >= 0 ? text.slice(bodyIdx + 2) : text)
}

/** 零 spawn 极速读取本地全部 `refs/pf/claims/*`（散列 ref + `packed-refs` + 对象直读），保 `flow next <= 300ms`。 */
export function readAllLocalGitClaimLeasesFast(mainRoot, gitDir = null) {
  const commonDir = gitDir ? (resolveCommonGitDir(gitDir, { treatAsGitDir: true }) ?? gitDir) : resolveCommonGitDir(mainRoot)
  if (!commonDir || !existsSync(commonDir)) return []
  const refsMap = new Map()
  const packedPath = join(commonDir, 'packed-refs')
  if (existsSync(packedPath)) {
    try {
      for (const ln of readFileSync(packedPath, 'utf8').split('\n')) {
        const m = /^([0-9a-f]{40})\s+(refs\/pf\/claims\/\S+)$/i.exec(ln.trim())
        if (m) refsMap.set(m[2], m[1].toLowerCase())
      }
    } catch { /* ignore */ }
  }
  const claimsRoot = join(commonDir, 'refs', 'pf', 'claims')
  const walk = (dir, prefix) => {
    if (!existsSync(dir)) return
    let entries = []
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const abs = join(dir, e.name)
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      if (e.isDirectory()) walk(abs, rel)
      else if (e.isFile()) {
        try {
          const oid = readFileSync(abs, 'utf8').trim()
          if (/^[0-9a-f]{40}$/i.test(oid)) refsMap.set(`refs/pf/claims/${rel}`, oid.toLowerCase())
        } catch { /* ignore */ }
      }
    }
  }
  walk(claimsRoot, '')
  const out = []
  for (const [ref, oid] of [...refsMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const obj = readGitObjectFast(commonDir, oid)
    const meta = obj?.data ? parseCommitPayloadFromObject(obj.data) : {}
    const key = ref.slice('refs/pf/claims/'.length)
    out.push({ ref, key, oid, ...meta })
  }
  return out
}

/** 探测跨平台 `refs/pf/claims/plan-*` 未合规划 PR 锁；命中则阻断 `BLOCKED_OPEN_PLAN_PR`（`EXIT.FACT`）。 */
export function probeOpenPlanClaimRefs(mainRoot, { sliceKey = null, issueNumber = null, gitDir = null } = {}) {
  const leases = readAllLocalGitClaimLeasesFast(mainRoot, gitDir)
  const wantKey = sliceKey ? String(sliceKey).trim().toLowerCase() : null
  const wantIssue = Number.isInteger(Number(issueNumber)) && Number(issueNumber) > 0 ? Number(issueNumber) : null
  for (const lease of leases) {
    if (!lease.key.startsWith('plan-')) continue
    const suffix = lease.key.slice('plan-'.length).toLowerCase()
    const keyHit = wantKey && (suffix === wantKey || String(lease.taskId ?? '').trim().toLowerCase() === wantKey)
    const issueHit = wantIssue !== null && (
      suffix === `issue-${wantIssue}`
      || Number(lease.issue) === wantIssue
      || (Array.isArray(lease.issues) && lease.issues.map(Number).includes(wantIssue))
    )
    if (keyHit || issueHit) {
      return {
        blocked: true,
        code: 'BLOCKED_OPEN_PLAN_PR',
        exitCode: EXIT.FACT,
        lease,
        reason: `BLOCKED_OPEN_PLAN_PR: 检测到未合并规划 PR 占位租约 ${lease.ref}（持有者=${lease.actor ?? 'unknown'}），请待规划 PR 合入后再认领实施。`,
      }
    }
  }
  return { blocked: false, code: null, exitCode: EXIT.OK, lease: null }
}

/** Step 5 建 worktree 失败精准 CAS 回滚：新建删 `:<ref>`，`--takeover` 恢复原 `previousOid`，杜绝僵尸锁。 */
export async function rollbackGitClaimLeaseCas(mainRoot, taskId, { previousOid = '', newOid = '', remoteUrls = {}, role = 'local-only', opts = {} } = {}) {
  const ref = claimRef(taskId)
  const expectedNew = String(newOid ?? '').trim()
  const prev = String(previousOid ?? '').trim()
  if (prev) {
    await gitRun(mainRoot, expectedNew ? ['update-ref', ref, prev, expectedNew] : ['update-ref', ref, prev]).catch(() => null)
  } else {
    await gitRun(mainRoot, expectedNew ? ['update-ref', '-d', ref, expectedNew] : ['update-ref', '-d', ref]).catch(() => null)
  }
  const remote = claimRemote(remoteUrls, role, opts)
  if (remote && !opts?.['skip-push'] && !opts?._ghClient) {
    const leaseFlag = expectedNew ? `--force-with-lease=${ref}:${expectedNew}` : '--force-with-lease'
    const refspec = prev ? `${prev}:${ref}` : `:${ref}`
    await gitRun(mainRoot, ['push', remote, refspec, leaseFlag]).catch(() => null)
  }
  return { rolledBack: true, ref, restoredOid: prev || null }
}

export async function acquireGitClaimLease(mainRoot, taskId, payload = {}, { remoteUrls = {}, role = 'local-only', takeover = false, opts = {} } = {}) {
  await fetchGitClaimRefs(mainRoot, { remoteUrls, role, branch: payload.branch, opts })
  const existing = await readGitClaimLease(mainRoot, taskId)
  const previousOid = existing?.oid ?? ''
  const nextActor = String(payload.actor || payload.agent || payload.account || '').trim().toLowerCase()
  const prevActor = String(existing?.actor || existing?.agent || existing?.account || '').trim().toLowerCase()
  if (existing && !takeover && (!prevActor || !nextActor || prevActor !== nextActor)) {
    return { ok: false, blocked: true, code: 'BLOCKED_ISSUE_ALREADY_CLAIMED', exitCode: EXIT.FACT, lease: existing }
  }
  const treeRes = await gitRun(mainRoot, ['mktree'], { input: '' }).catch(() => ({ ok: false, stdout: '' }))
  const treeOid = (treeRes?.ok && treeRes.stdout.trim()) ? treeRes.stdout.trim() : '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
  const subjectActor = String(payload.actor || payload.agent || payload.account || 'local').trim() || 'local'
  const commitMsg = `chore(claim): ${takeover ? 'takeover' : 'claim'} ${sanitizeTaskId(taskId)} by ${subjectActor}\n\n${JSON.stringify(payload)}`
  const commit = await gitRun(mainRoot, ['-c', 'user.name=pf', '-c', 'user.email=pf@local', 'commit-tree', treeOid, '-m', commitMsg])
  if (!commit.ok) return { ok: true, skipped: true, previousOid }
  const newOid = commit.stdout.trim()
  const ref = claimRef(taskId)
  const cas = await gitRun(mainRoot, ['update-ref', ref, newOid, previousOid])
  if (!cas.ok) return { ok: false, blocked: true, code: 'BLOCKED_ISSUE_ALREADY_CLAIMED', exitCode: EXIT.FACT, lease: await readGitClaimLease(mainRoot, taskId) }
  const remote = claimRemote(remoteUrls, role, opts)
  if (remote && !opts?.['skip-push'] && !opts?._ghClient) {
    const pushRes = await gitRun(mainRoot, ['push', remote, `${ref}:${ref}`, `--force-with-lease=${ref}:${previousOid}`])
    if (!pushRes.ok) {
      const lsRes = await gitRun(mainRoot, ['ls-remote', remote, ref]).catch(() => ({ ok: false, stdout: '' }))
      const afterOid = (lsRes?.ok ? (lsRes.stdout.trim().split(/\s+/)[0] ?? '') : '').toLowerCase()
      const raceDetected = Boolean(afterOid && afterOid !== previousOid.toLowerCase())
      if (raceDetected) {
        await gitRun(mainRoot, previousOid ? ['update-ref', ref, previousOid] : ['update-ref', '-d', ref]).catch(() => null)
        await fetchGitClaimRefs(mainRoot, { remoteUrls, role, opts })
        return { ok: false, blocked: true, code: 'BLOCKED_ISSUE_ALREADY_CLAIMED', exitCode: EXIT.FACT, afterOid, lease: await readGitClaimLease(mainRoot, taskId) }
      }
      return {
        ok: true,
        ref,
        oid: newOid,
        previousOid,
        afterOid: afterOid || null,
        warning: {
          code: 'WARN_GIT_CLAIM_REF_UNSUPPORTED',
          message: `WARN_GIT_CLAIM_REF_UNSUPPORTED: 远端 ${remote} 拒绝自定义引用 ${ref}（afterOid 未变动），已安全降级为本地租约。`,
        },
      }
    }
  }
  return { ok: true, ref, oid: newOid, previousOid }
}
export async function releaseGitClaimLease(mainRoot, taskId, { remoteUrls = {}, role = 'local-only', opts = {} } = {}) {
  const ref = claimRef(taskId)
  await gitRun(mainRoot, ['update-ref', '-d', ref]).catch(() => null)
  const remote = claimRemote(remoteUrls, role, opts)
  if (remote && !opts?.['skip-push'] && !opts?._ghClient) await gitRun(mainRoot, ['push', remote, `:${ref}`]).catch(() => null)
}

export async function handleRelease(opts, roots) {
  const ctx = await resolveTaskContext(roots, opts)
  const { taskId, ledger } = ctx
  const reason = String(opts.reason ?? '').trim()

  const fastCfg = roots.gitDir ? readGitConfigFast(roots.gitDir) : null
  const remoteRes = fastCfg ? { ok: true, stdout: fastCfg.remoteText } : await gitRun(roots.mainRoot, ['remote', '-v'])
  const remoteUrls = parseRemoteUrls(remoteRes.stdout)
  const declaredRepo = detectDeclaredRepo(roots.mainRoot)
  const targetCtx = buildTargetRepoContext(ledger.role, remoteUrls, declaredRepo, null, { cwd: roots.mainRoot, providerHint: ledger.providerId })
  const { targetRepo } = targetCtx

  const skipApi = ledger.role === 'local-only' || ledger.role === 'generic-git' || targetCtx.capabilities?.api !== true || (ledger.linkedIssues ?? []).length === 0 || !targetRepo
  const releaseResults = []
  if (!skipApi) {
    const ghProbe = opts._ghProbe ?? (await probeForWrite({ cwd: roots.mainRoot, remoteUrls }))
    const ghClient = opts._ghClient ?? ghProbe.client
    const backend = createTaskBackend({ role: ledger.role, providerId: ledger.providerId, targetRepo, client: ghClient, mainRoot: roots.mainRoot, gitDir: roots.gitDir })
    const relLayers = resolveIdentityLayers({
      explicitAgent: opts.agent,
      ghLogin: ghProbe.env?.trackB?.login ?? ghClient?.login,
      ghTier: ghProbe.env?.trackB?.tier ?? ghClient?.tier ?? (ghClient ? 'authenticated' : null),
      ledgerAccount: ledger.account,
      ledgerAgent: ledger.agent ?? ledger.claimedBy ?? ledger.implementerId,
      ledgerVerifiedPlatformLogin: ledger.verifiedPlatformLogin,
    })
    const actorDisplay = formatAttribution({ ...relLayers, capabilities: backend.capabilities })
    const rel = await backend.releaseTask({
      taskId, issues: ledger.linkedIssues,
      account: relLayers.account, verifiedPlatformLogin: relLayers.verifiedPlatformLogin, agent: relLayers.agent,
      actor: relLayers.agent || relLayers.account, actorDisplay, branch: ledger.branch, reason,
    })
    releaseResults.push(...(rel.results ?? []))
  } else {
    const localBackend = createTaskBackend({ role: ledger.role, providerId: ledger.providerId, targetRepo, mainRoot: roots.mainRoot, gitDir: roots.gitDir })
    const relLayers = resolveIdentityLayers({
      explicitAgent: opts.agent,
      ledgerAccount: ledger.account,
      ledgerAgent: ledger.agent ?? ledger.claimedBy ?? ledger.implementerId,
      ledgerVerifiedPlatformLogin: ledger.verifiedPlatformLogin,
    })
    const actorDisplay = formatAttribution({ ...relLayers, capabilities: localBackend.capabilities })
    await localBackend.releaseTask({
      taskId, issues: ledger.linkedIssues,
      account: relLayers.account, verifiedPlatformLogin: relLayers.verifiedPlatformLogin, agent: relLayers.agent,
      actor: relLayers.agent || relLayers.account, actorDisplay, branch: ledger.branch, reason,
    })
  }

  ledger.status = 'released'
  ledger.releasedAt = new Date().toISOString()
  ledger.releaseReason = reason || null
  ledger.claimedAt = null
  ledger.claimedBy = null
  await releaseGitClaimLease(roots.mainRoot, taskId, { remoteUrls, role: ledger.role, opts })
  await updateTaskLedger(roots.mainRoot, taskId, (cur) => ({
    ...cur,
    status: 'released',
    releasedAt: ledger.releasedAt,
    releaseReason: ledger.releaseReason,
    claimedAt: null,
    claimedBy: null,
  }), { createIfMissing: true, defaults: ledger })

  const releaseNext = [
    { skill: 'dev-flow', text: `如需由其他人接手：node ".agents/skills/dev-flow/scripts/flow.mjs" claim --task ${taskId} --agent <agent>` },
    { skill: 'dev-flow', text: `或安全放弃任务与工作区：node ".agents/skills/dev-flow/scripts/flow.mjs" abort --task ${taskId} --confirm` },
  ]
  if (opts.json) {
    process.stdout.write(`${JSON.stringify(withNextSteps({ ok: true, taskId, role: ledger.role, mode: skipApi ? 'local-ledger-only' : 'remote-synced', status: ledger.status, reason: ledger.releaseReason, releaseResults }, releaseNext, { repoRoot: roots.mainRoot }), null, 2)}\n`)
  } else {
    process.stdout.write(`任务 ${taskId} 已释放认领（status=released${skipApi ? '，仅本地账本' : `, issues=${ledger.linkedIssues.join(',')}`}）。\n`)
    printNextStep(releaseNext, { repoRoot: roots.mainRoot })
  }
  return { exitCode: EXIT.OK }
}

function buildClaimNextSteps(ledger, taskId) {
  const slotLabel = ledger?.worktreePath ? posixPath(ledger.worktreePath) : '当前工作区'
  return [
    { skill: 'dev-edit', text: `1. 在隔离工作位 ${slotLabel} 内完成修改并运行编辑门禁自检：node ".agents/skills/dev-edit/scripts/edit-gate.mjs" --changed --json` },
    { skill: 'dev-flow', text: `2. 改动完成后执行归档与提交前同步：node ".agents/skills/dev-flow/scripts/flow.mjs" finalize --task ${taskId}` },
    { skill: 'dev-flow', text: `3. 提交后运行分层实证锁定当前 HEAD：node ".agents/skills/dev-flow/scripts/flow.mjs" verify --task ${taskId}` },
  ]
}

function computeClaimContextBrief(roots, claimRoot, ledger, taskId) {
  const docRels = [ledger?.specFile, ledger?.todoFile, ledger?.prdFile].filter(Boolean)
  const seeds = extractDocBriefSeeds([claimRoot, roots?.mainRoot], docRels)
  const paths = [...new Set([...seeds.paths, ...(Array.isArray(ledger?.files) ? ledger.files : [])])]
  const keywords = [taskId, ledger?.slug, ...seeds.keywords].filter(Boolean)
  const briefRoot = claimRoot && existsSync(claimRoot) ? claimRoot : (roots?.mainRoot ?? claimRoot)
  return buildContextBrief(briefRoot, { paths, keywords, excludeFiles: docRels })
}

export async function handleClaim(opts, roots) {
  const ctx = await resolveTaskContext(roots, opts)
  const { taskId, ledger } = ctx
  const parsedPos = parseFlowInputs(opts._ ?? [])
  const extraIssues = [
    ...(opts.issue || opts.issues ? parseIssueNumbers([opts.issue, opts.issues], { strict: true }) : []),
    ...parsedPos.issues.map((i) => i.number),
  ]
  if (extraIssues.length > 0) ledger.linkedIssues = [...new Set([...(ledger.linkedIssues ?? []), ...extraIssues])]
  const claimPr = opts.pr !== undefined ? parsePrNumber(opts.pr, { strict: true }) : (parsedPos.prs[0]?.number ?? null)
  if (claimPr) ledger.prNumber = claimPr

  const isTakeover = Boolean(opts.takeover)
  const takeoverReason = String(opts.reason ?? '').trim()
  if (isTakeover && !takeoverReason) {
    return emitBlockedOutput({ opts, code: 'BLOCKED_TAKEOVER_REASON_REQUIRED', reason: '--takeover 必须同时传入 --reason "<接管原因>"。', exitCode: EXIT.FACT })
  }
  if (isTakeover && !isValidActorName(opts.agent)) {
    const msg = 'BLOCKED_MISSING_ACTOR: --takeover 接管认领必须显式指定合法 --agent <id>，禁止匿名回退旧实施者。'
    if (opts.json) process.stdout.write(`${JSON.stringify({ ok: false, blocked: true, code: 'BLOCKED_MISSING_ACTOR', reason: msg }, null, 2)}\n`)
    process.stderr.write(`${msg}\n`)
    return { exitCode: EXIT.USAGE }
  }

  const rawPrevAgent = ledger.agent ?? ledger.claimedBy ?? ledger.implementerId ?? null
  const prevAgent = (rawPrevAgent && String(rawPrevAgent).trim() !== 'local-agent') ? String(rawPrevAgent).trim() : null
  const claimRoot = ledger.worktreePath ? resolve(roots.mainRoot, ledger.worktreePath) : roots.mainRoot
  const explicitOrAgent = String(opts.agent ?? '').trim() || prevAgent || null
  const provGate = assertClaimOrMergeProvenance({
    mainRoot: roots.mainRoot, docRoot: claimRoot, ledger, taskId, actor: explicitOrAgent, opts,
  })
  if (provGate.blocked) {
    if (opts.json) process.stdout.write(`${JSON.stringify({ ok: false, blocked: true, ...provGate }, null, 2)}\n`)
    process.stderr.write(`${provGate.code}: ${provGate.reason}\n`)
    return { exitCode: provGate.exitCode ?? EXIT.FACT }
  }

  const fastCfg = roots.gitDir ? readGitConfigFast(roots.gitDir) : null
  const remoteRes = fastCfg ? { ok: true, stdout: fastCfg.remoteText } : await gitRun(roots.mainRoot, ['remote', '-v'])
  const remoteUrls = parseRemoteUrls(remoteRes.stdout)
  const declaredRepo = detectDeclaredRepo(roots.mainRoot)
  const targetCtx = buildTargetRepoContext(ledger.role, remoteUrls, declaredRepo, null, { cwd: roots.mainRoot, providerHint: ledger.providerId })
  const { targetRepo } = targetCtx

  const adapterZeroApi = Boolean(resolveRepoAdapter(roots.mainRoot)?.tickets?.zeroApi)
  const skipApi = Boolean(opts.offline) || adapterZeroApi || ledger.role === 'local-only' || ledger.role === 'local-ledger-only' || ledger.role === 'generic-git' || targetCtx.capabilities?.api !== true || (ledger.linkedIssues ?? []).length === 0 || !targetRepo
  if (skipApi) {
    const gitNameRes = await gitRun(roots.mainRoot, ['config', 'user.name']).catch(() => ({ ok: false, stdout: '' }))
    const localLayers = resolveIdentityLayers({
      explicitAgent: opts.agent,
      gitName: gitNameRes.ok ? gitNameRes.stdout.trim() : null,
      ledgerAccount: ledger.account,
      ledgerAgent: prevAgent,
      ledgerVerifiedPlatformLogin: ledger.verifiedPlatformLogin,
    })
    const nextLocalActor = String(opts.agent ?? '').trim() || localLayers.agent || localLayers.account || null
    if (nextLocalActor) {
      ledger.previousImplementers = rememberPreviousImplementer(ledger, nextLocalActor)
    }
    if (localLayers.account) {
      ledger.account = localLayers.account
      ledger.verifiedPlatformLogin = localLayers.verifiedPlatformLogin
    }
    if (localLayers.agent) {
      ledger.agent = localLayers.agent
      ledger.implementerId = localLayers.agent
    } else if (!ledger.implementerId && localLayers.account) {
      ledger.implementerId = localLayers.account
    }
    if ((ledger.linkedIssues ?? []).length > 0 && existsSync(claimRoot)) {
      await syncTaskDocsSafe(claimRoot, ledger)
    }
    const localBackend = createTaskBackend({ role: ledger.role, providerId: ledger.providerId, targetRepo, mainRoot: roots.mainRoot, gitDir: roots.gitDir })
    const actorDisplay = formatAttribution({ ...localLayers, capabilities: localBackend.capabilities })
    const localClaim = await localBackend.claimTask({
      taskId, issues: ledger.linkedIssues, issueContext: ledger.issueContext ?? [], remoteTarget: targetCtx,
      prNumber: ledger.prNumber, prUrl: ledger.prUrl ?? null,
      account: localLayers.account, verifiedPlatformLogin: localLayers.verifiedPlatformLogin, agent: localLayers.agent,
      actor: localLayers.agent || localLayers.account, actorDisplay, branch: ledger.branch,
      takeover: isTakeover, reason: takeoverReason,
    })
    if (localClaim?.blocked) {
      if (opts.json) process.stdout.write(`${JSON.stringify({ blocked: true, taskId, ...localClaim }, null, 2)}\n`)
      process.stderr.write(`${localClaim.message}\n`)
      return { exitCode: localClaim.exitCode ?? EXIT.FACT }
    }
    const casClaim = await acquireGitClaimLease(roots.mainRoot, taskId, {
      taskId, actor: String(opts.agent ?? '').trim() || localLayers.agent || localLayers.account || null,
      branch: ledger.branch, claimedAt: new Date().toISOString(), takeover: isTakeover,
    }, { remoteUrls, role: ledger.role, takeover: isTakeover, opts })
    if (casClaim?.blocked) {
      const msg = `BLOCKED_ISSUE_ALREADY_CLAIMED: 任务 ${taskId} 的 Git 租约 ${casClaim.lease?.ref ?? ''} 已被 ${casClaim.lease?.actor ?? '他人'} 持有，如需接管请传 --takeover --agent <id> --reason "<原因>"。`
      if (opts.json) process.stdout.write(`${JSON.stringify({ blocked: true, code: 'BLOCKED_ISSUE_ALREADY_CLAIMED', taskId, lease: casClaim.lease }, null, 2)}\n`)
      process.stderr.write(`${msg}\n`)
      return { exitCode: EXIT.FACT }
    }
    const nextLocalStatus = ledger.sandboxMode === true ? (ledger.status || 'sandbox-iterating') : 'claimed'
    const claimPhase = ledger.sandboxMode === true ? 'sandbox' : 'claim'
    ledger.status = nextLocalStatus
    ledger.pendingClaim = false
    ledger.claimedAt = new Date().toISOString()
    ledger.claimedBy = localLayers.agent || localLayers.account || String(opts.agent ?? '').trim() || null
    ledger.implementers = mergeClaimedImplementers(ledger.implementers, ledger.claimedBy, { phase: claimPhase, isTakeover })
    if (isTakeover) {
      ledger.takeoverReason = takeoverReason
      ledger.takenOverAt = ledger.claimedAt
    }
    await updateTaskLedger(roots.mainRoot, taskId, (cur) => ({
      ...cur,
      ...(extraIssues.length > 0 ? { linkedIssues: [...new Set([...(cur.linkedIssues ?? []), ...extraIssues])] } : {}),
      ...(claimPr ? { prNumber: claimPr } : {}),
      ...(nextLocalActor ? { previousImplementers: rememberPreviousImplementer(cur, nextLocalActor) } : {}),
      ...(localLayers.account ? { account: localLayers.account, verifiedPlatformLogin: localLayers.verifiedPlatformLogin } : {}),
      ...(localLayers.agent ? { agent: localLayers.agent, implementerId: localLayers.agent } : (!cur.implementerId && localLayers.account ? { implementerId: localLayers.account } : {})),
      status: cur.sandboxMode === true ? (cur.status || 'sandbox-iterating') : 'claimed',
      claimEpoch: (Number(cur.claimEpoch) || 0) + 1,
      pendingClaim: false,
      claimedAt: ledger.claimedAt,
      claimedBy: ledger.claimedBy,
      implementers: mergeClaimedImplementers(cur.implementers, ledger.claimedBy, { phase: cur.sandboxMode === true ? 'sandbox' : 'claim', isTakeover }),
      ...(isTakeover ? { takeoverReason, takenOverAt: ledger.claimedAt } : {}),
    }), { createIfMissing: true, defaults: ledger })
    const contextBrief = computeClaimContextBrief(roots, claimRoot, ledger, taskId)
    const localClaimNext = buildClaimNextSteps(ledger, taskId)
    const localWarnings = casClaim?.warning ? [casClaim.warning] : []
    if (opts.json) process.stdout.write(`${JSON.stringify(withNextSteps({ taskId, role: ledger.role, mode: 'local-ledger-only', status: ledger.status, takeover: isTakeover, ...(localWarnings.length > 0 ? { warnings: localWarnings } : {}), contextBrief }, localClaimNext, { repoRoot: roots.mainRoot }), null, 2)}\n`)
    else {
      process.stdout.write(`已在本地账本登记认领（role=${ledger.role}，未触碰平台 API）。\n`)
      for (const w of localWarnings) process.stdout.write(`- [提醒] ${w.message}\n`)
      const briefLines = formatContextBriefLines(contextBrief)
      if (briefLines.length > 0) process.stdout.write(`${briefLines.join('\n')}\n`)
      printNextStep(localClaimNext, { repoRoot: roots.mainRoot })
    }
    return { exitCode: EXIT.OK }
  }

  const ghProbe = opts._ghProbe ?? (await probeForWrite({ cwd: roots.mainRoot, remoteUrls }))
  const ghClient = opts._ghClient ?? ghProbe.client
  const backend = createTaskBackend({ role: ledger.role, providerId: ledger.providerId, targetRepo, client: ghClient, mainRoot: roots.mainRoot, gitDir: roots.gitDir })
  const onlineLayers = resolveIdentityLayers({
    explicitAgent: opts.agent,
    ghLogin: ghProbe.env?.trackB?.login ?? ghClient?.login,
    ghTier: ghProbe.env?.trackB?.tier ?? ghClient?.tier ?? (ghClient ? 'authenticated' : null),
    ledgerAccount: ledger.account,
    ledgerAgent: prevAgent,
    ledgerVerifiedPlatformLogin: ledger.verifiedPlatformLogin,
  })
  const nextOnlineActor = String(opts.agent ?? '').trim() || onlineLayers.agent || onlineLayers.account || null
  if (nextOnlineActor) {
    ledger.previousImplementers = rememberPreviousImplementer(ledger, nextOnlineActor)
  }
  if (onlineLayers.account) {
    ledger.account = onlineLayers.account
    ledger.verifiedPlatformLogin = onlineLayers.verifiedPlatformLogin
  }
  if (onlineLayers.agent) {
    ledger.agent = onlineLayers.agent
    ledger.implementerId = onlineLayers.agent
  } else if (!ledger.implementerId && onlineLayers.account) {
    ledger.implementerId = onlineLayers.account
  }
  if ((ledger.linkedIssues ?? []).length > 0 && existsSync(claimRoot)) {
    await syncTaskDocsSafe(claimRoot, ledger)
  }
  const actorKey = onlineLayers.agent || onlineLayers.account
  const actorDisplay = formatAttribution({ ...onlineLayers, capabilities: backend.capabilities })
  const canQueryComments = Boolean(opts._ghClient) || isVerifiedTier(ghProbe?.env?.trackB?.tier)
  const activeClaimsByIssue = new Map()
  if (canQueryComments) {
    for (const num of ledger.linkedIssues) {
      const listRes = await backend.listComments({ repo: targetRepo, number: num })
      if (!listRes.ok) continue
      const activeClaim = analyzeIssueClaimState(listRes.comments)
      if (activeClaim && !isSameClaimant(activeClaim, actorKey, ghProbe.env.trackB.login)) {
        if (!isTakeover) {
          const takeoverCmd = `node ".agents/skills/dev-flow/scripts/flow.mjs" claim --task ${taskId} --takeover --agent <id> --reason "<接管原因>"`
          if (opts.json) {
            process.stdout.write(`${JSON.stringify(withNextSteps({
              blocked: true, code: 'BLOCKED_ISSUE_ALREADY_CLAIMED', taskId, issue: num, activeClaim,
              nextStep: takeoverCmd,
            }, [{ skill: 'dev-flow', text: takeoverCmd }], { repoRoot: roots.mainRoot }), null, 2)}\n`)
          }
          process.stderr.write(`BLOCKED_ISSUE_ALREADY_CLAIMED: Issue #${num} 已被 ${activeClaim.actor ?? activeClaim.login ?? '他人'} 认领（分支=${activeClaim.branch ?? '未知'}），且尚无 release/takeover；如需接管请传 --takeover --agent <id> --reason "<接管原因>"。\n`)
          return { exitCode: EXIT.FACT }
        }
        activeClaimsByIssue.set(num, activeClaim)
      }
    }
  }

  const casClaim = await acquireGitClaimLease(roots.mainRoot, taskId, {
    taskId, actor: String(opts.agent ?? '').trim() || actorKey || null,
    branch: ledger.branch, claimedAt: new Date().toISOString(), takeover: isTakeover,
  }, { remoteUrls, role: ledger.role, takeover: isTakeover, opts })
  if (casClaim?.blocked) {
    const msg = `BLOCKED_ISSUE_ALREADY_CLAIMED: 任务 ${taskId} 的 Git 租约 ${casClaim.lease?.ref ?? ''} 已被 ${casClaim.lease?.actor ?? '他人'} 持有，如需接管请传 --takeover --agent <id> --reason "<原因>"。`
    if (opts.json) process.stdout.write(`${JSON.stringify({ blocked: true, code: 'BLOCKED_ISSUE_ALREADY_CLAIMED', taskId, lease: casClaim.lease }, null, 2)}\n`)
    process.stderr.write(`${msg}\n`)
    return { exitCode: EXIT.FACT }
  }

  const prevClaim = [...activeClaimsByIssue.values()][0] ?? null
  const prevActors = [...activeClaimsByIssue.values()].map((c) => c.agent ?? c.actor ?? c.login).filter(Boolean)
  if (isTakeover && prevActors.length > 0 && nextOnlineActor) {
    for (const prev of prevActors) {
      ledger.previousImplementers = rememberPreviousImplementer(
        { previousImplementers: ledger.previousImplementers, implementerId: prev },
        nextOnlineActor,
      )
    }
  }
  const claimOut = await backend.claimTask({
    taskId, issues: ledger.linkedIssues, issueContext: ledger.issueContext ?? [], remoteTarget: targetCtx,
    prNumber: ledger.prNumber, prUrl: ledger.prUrl ?? null,
    account: onlineLayers.account, verifiedPlatformLogin: onlineLayers.verifiedPlatformLogin,
    agent: onlineLayers.agent, actor: actorKey, actorDisplay, branch: ledger.branch,
    takeover: isTakeover, reason: takeoverReason,
    previousActor: prevActors[0] ?? null, previousAccount: prevClaim?.account ?? null,
    previousVerifiedPlatformLogin: Boolean(prevClaim?.verifiedPlatformLogin),
    previousAgent: prevClaim?.agent ?? prevActors[0] ?? null,
  })
  const claimResults = claimOut.results ?? []
  const prTakeoverResult = claimOut.prResult ?? null

  const nextOnlineStatus = ledger.sandboxMode === true ? (ledger.status || 'sandbox-iterating') : 'claimed'
  const onlineClaimPhase = ledger.sandboxMode === true ? 'sandbox' : 'claim'
  ledger.status = nextOnlineStatus
  ledger.pendingClaim = false
  ledger.claimedAt = new Date().toISOString()
  ledger.claimedBy = onlineLayers.agent || onlineLayers.account || String(opts.agent ?? '').trim() || null
  ledger.implementers = mergeClaimedImplementers(ledger.implementers, ledger.claimedBy, { phase: onlineClaimPhase, isTakeover })
  if (isTakeover) {
    ledger.takeoverReason = takeoverReason
    ledger.takenOverAt = ledger.claimedAt
  }
  await updateTaskLedger(roots.mainRoot, taskId, (cur) => ({
    ...cur,
    ...(extraIssues.length > 0 ? { linkedIssues: [...new Set([...(cur.linkedIssues ?? []), ...extraIssues])] } : {}),
    ...(claimPr ? { prNumber: claimPr } : {}),
    ...(ledger.previousImplementers ? { previousImplementers: [...new Set([...(cur.previousImplementers ?? []), ...ledger.previousImplementers])] } : {}),
    ...(onlineLayers.account ? { account: onlineLayers.account, verifiedPlatformLogin: onlineLayers.verifiedPlatformLogin } : {}),
    ...(onlineLayers.agent ? { agent: onlineLayers.agent, implementerId: onlineLayers.agent } : (!cur.implementerId && onlineLayers.account ? { implementerId: onlineLayers.account } : {})),
    status: cur.sandboxMode === true ? (cur.status || 'sandbox-iterating') : 'claimed',
    claimEpoch: (Number(cur.claimEpoch) || 0) + 1,
    pendingClaim: false,
    claimedAt: ledger.claimedAt,
    claimedBy: ledger.claimedBy,
    implementers: mergeClaimedImplementers(cur.implementers, ledger.claimedBy, { phase: cur.sandboxMode === true ? 'sandbox' : 'claim', isTakeover }),
    ...(isTakeover ? { takeoverReason, takenOverAt: ledger.claimedAt } : {}),
  }), { createIfMissing: true, defaults: ledger })
  const contextBrief = computeClaimContextBrief(roots, claimRoot, ledger, taskId)
  const claimNext = buildClaimNextSteps(ledger, taskId)
  const onlineWarnings = casClaim?.warning ? [casClaim.warning] : []
  if (opts.json) {
    process.stdout.write(`${JSON.stringify(withNextSteps({ taskId, role: ledger.role, targetRepo, takeover: isTakeover, claimResults, ...(prTakeoverResult ? { prTakeoverResult } : {}), ...(onlineWarnings.length > 0 ? { warnings: onlineWarnings } : {}), contextBrief }, claimNext, { repoRoot: roots.mainRoot }), null, 2)}\n`)
  } else {
    process.stdout.write(`任务 ${taskId} 已${isTakeover ? '接管' : '认领'}（target=${targetRepo}, issues=${ledger.linkedIssues.join(',')}）。\n`)
    for (const w of onlineWarnings) process.stdout.write(`- [提醒] ${w.message}\n`)
    const briefLines = formatContextBriefLines(contextBrief)
    if (briefLines.length > 0) process.stdout.write(`${briefLines.join('\n')}\n`)
    printNextStep(claimNext, { repoRoot: roots.mainRoot })
  }
  return { exitCode: EXIT.OK }
}
