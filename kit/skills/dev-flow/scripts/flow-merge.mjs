/**
 * flow-merge.mjs —— merge（前置门禁共享校验/堆叠/依赖/CI/止损/generic-git）、claim 与 release。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），由 flow.mjs 与 flow-batch.mjs 调度。
 */

import { EXIT } from '../../lib/exit-codes.mjs'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { emitBlockedOutput, hasSkillSupport, printNextStep, resolveTextOrFileOption, withNextSteps } from '../../lib/cli.mjs'
import { buildEscalatedResolvedComment } from '../../lib/doc-comments.mjs'
import { buildMergeComments, formatAttribution } from '../../lib/docs.mjs'
import { evaluateReleaseReason } from '../../lib/evidence-substance.mjs'
import { evaluateRemoteChecks } from '../../lib/gate-truth.mjs'
import { detectInProgressGitOp, gitRun, gitStatusPorcelainZ, resolveDefaultBranch, samePath, withMergeLock } from '../../lib/git.mjs'
import { enforceSlotBoundary, resolveHostMode } from '../../lib/harness-context.mjs'
import { readGitConfigFast, readHeadFast, resolveGitDirFast } from '../../lib/git-fast.mjs'
import { resolveTaskContext, updateTaskLedger } from '../../lib/ledger.mjs'
import {
  detectDeclaredRepo, parseRemoteUrls, parseRemotesTopology, probeForWrite, resolveIdentityLayers, resolveProviderHint,
} from '../../lib/platform.mjs'
import { parseAgentsProfile } from '../../lib/profile.mjs'
import { collectAllImplementerActors } from '../../lib/sandbox-scope.mjs'
import { classifyDoorType, detectGateWeakening, gitDiffRawEntriesAndText, matchGlob } from '../../lib/static-gates.mjs'
import { createTaskBackend } from '../../lib/task-backend.mjs'
import { syncLocalDefaultBranchAfterMerge } from '../../lib/task-backend-local.mjs'
import { formatDriftRecoveryError } from '../../lib/session-orient.mjs'
import { markTriageConsumed } from '../../lib/session-state.mjs'
import { checkStackedParentMerged, checkUnresolvedDependencies } from '../../lib/task-graph.mjs'
import { detectMilestoneGovernOpportunity } from '../../lib/workflow-helpers.mjs'
import {
  hasRepoCiWorkflow,
  resolveEffectiveBaseSha, validatePreMergeShaAndWorktree, validateReviewRecordClosure,
} from '../../lib/workflow-policy.mjs'
import { collectMergedArchivedRenames, syncCollaborationSurfaces } from '../../lib/collab-sync.mjs'
import { syncIssueSummaryBody } from '../../lib/plan-sync.mjs'
import { syncVerifyCacheOnMerge } from '../../lib/verify-state.mjs'
import { buildCleanupChecklist, handleAbort, handleCleanup, handleStatus, printCleanupChecklistText } from './flow-cleanup.mjs'
import { buildTargetRepoContext, getChangedFiles } from './flow-context.mjs'
import { collectTaskRuntimeSnapshot } from './flow-lifecycle-helpers.mjs'
import { runLifecycleGovernHook, runLifecycleVisualBriefHook } from './flow-lifecycle-hooks.mjs'
import {
  analyzeIssueClaimState, assertClaimOrMergeProvenance,
  evaluateMasterIssueCloseGuard, handleClaim, handleRelease, releaseGitClaimLease,
} from './flow-merge-claim.mjs'
import { runTrialMerge } from './flow-trial-merge.mjs'
import { guardSandboxPreSubmitOrFinalize } from './flow-sandbox.mjs'

export { analyzeIssueClaimState, handleAbort, handleClaim, handleCleanup, handleRelease, handleStatus }

export const MERGE_STALE_LABELS = Object.freeze([
  'planning', 'in-progress', 'in-review', 'changes-requested', 'needs-human-decision',
])
const NON_MERGE_COORDINATOR_RE = /(?:^|[-_.])(?:coordinator|orchestrator|dispatcher|planner)(?:$|[-_.])/i

async function removeLabelsBestEffort(backend, { repo = null, taskId = null, number, labels, isPr = false }) {
  for (const label of labels) {
    await Promise.resolve(backend.removeLabel({
      ...(repo ? { repo } : {}),
      ...(taskId ? { taskId } : {}),
      number,
      label,
      ...(isPr ? { isPr: true } : {}),
    })).catch(() => ({ ok: false }))
  }
}

export async function syncMergedIssuesAndEscalations({
  backend, repo = null, mainRoot, implRoot, ledger, taskId, baseBranch, currentHead = '', mergeCommit = null,
  issueCommentBody, statePayload, mergeComments, syncFailures, issueCloseDecisions, mergeNotes = '',
}) {
  const uniqueLinked = [...new Set(
    (ledger?.linkedIssues ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0),
  )]
  const isBootstrap = ledger?.planBootstrap === true
  const terminalFiles = [
    ledger?.archivedSpecFile ?? ledger?.specFile,
    ledger?.archivedTodoFile ?? ledger?.todoFile,
    ledger?.archivedPrdFile ?? ledger?.prdFile,
  ].filter(Boolean)
  const renamedPaths = collectMergedArchivedRenames(ledger, terminalFiles)

  for (const iss of uniqueLinked) {
    try {
      const closeGuard = evaluateMasterIssueCloseGuard({
        mainRoot, implRoot, issueNumber: iss, ledger, taskId, baseBranch,
      })
      const issBody = closeGuard.progressNote ? `${issueCommentBody}\n\n${closeGuard.progressNote}` : issueCommentBody
      const issCmt = judgeCommentOutcome(await backend.postComment({
        ...(repo ? { repo } : {}),
        ...(taskId ? { taskId } : {}),
        number: iss,
        body: issBody,
        statePayload,
      }))
      mergeComments.push({ target: `Issue #${iss}`, targetKind: 'issue', number: iss, ...issCmt })
      if (!issCmt.ok) syncFailures.push({ target: `Issue #${iss}`, targetKind: 'issue', number: iss, phase: 'merge', error: issCmt.reason || issCmt.error || 'comment_failed' })

      const labelsToRemove = closeGuard.shouldClose
        ? MERGE_STALE_LABELS
        : MERGE_STALE_LABELS.filter((l) => l !== 'planning')
      await removeLabelsBestEffort(backend, { repo, taskId, number: iss, labels: labelsToRemove })

      if (!isBootstrap && (closeGuard.shouldClose || closeGuard.masterPrd)) {
        const surfaceRes = await syncCollaborationSurfaces({
          stage: 'merged',
          backend,
          targetRepo: repo,
          mainRoot,
          implRoot,
          ledger,
          linkedIssues: [iss],
          prNumber: null,
          headSha: currentHead,
          mergeCommit,
          renamedPaths,
          closeGuardByIssue: new Map([[iss, closeGuard]]),
        })
        if (surfaceRes.issueBodyRefresh?.ok === false) {
          syncFailures.push({ target: `Issue #${iss}`, phase: 'merge', error: 'issue_body_sync_failed' })
        }
      }

      if (closeGuard.shouldClose) {
        await backend.closeIssue({
          ...(repo ? { repo } : {}),
          number: iss,
          reason: `merged into ${baseBranch}`,
        })
        issueCloseDecisions.push({ issue: iss, action: 'closed', reason: closeGuard.reason ?? 'merged' })
      } else {
        issueCloseDecisions.push({
          issue: iss,
          action: 'kept-open',
          reason: closeGuard.reason,
          masterPrd: closeGuard.masterPrd,
          remainingSiblings: closeGuard.remainingSiblings,
        })
      }
    } catch (err) {
      const msg = err?.message ?? String(err)
      mergeComments.push({ target: `Issue #${iss}`, targetKind: 'issue', number: iss, ok: false, reason: msg })
      syncFailures.push({ target: `Issue #${iss}`, targetKind: 'issue', number: iss, phase: 'merge', error: msg })
    }
  }

  const linkedSet = new Set(uniqueLinked)
  const escalatedList = [...new Set(
    (ledger?.escalatedIssues ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0 && !linkedSet.has(n)),
  )]
  for (const escNum of escalatedList) {
    try {
      if (typeof backend.getIssue === 'function') {
        const curIss = await Promise.resolve(backend.getIssue({ ...(repo ? { repo } : {}), number: escNum })).catch(() => null)
        if (curIss?.ok && String(curIss.state ?? '').toUpperCase() === 'CLOSED') continue
      }
      const escBody = buildEscalatedResolvedComment({
        taskId,
        baseBranch,
        prNumber: ledger?.prNumber ?? null,
        prUrl: ledger?.prUrl ?? null,
        prRefPrefix: backend?.prRefPrefix ?? '#',
        branch: ledger?.branch ?? null,
        mergeNotes,
      })
      const escCmt = judgeCommentOutcome(await backend.postComment({
        ...(repo ? { repo } : {}),
        ...(taskId ? { taskId } : {}),
        number: escNum,
        body: escBody,
        statePayload: { ...statePayload, escalatedResolved: true },
      }))
      mergeComments.push({ target: `Escalated Issue #${escNum}`, targetKind: 'issue', number: escNum, ...escCmt })
      await removeLabelsBestEffort(backend, { repo, taskId, number: escNum, labels: MERGE_STALE_LABELS })
      const escBodyOk = await syncIssueSummaryBody(backend, {
        repo,
        number: escNum,
        summaryBlock: null,
        markAllCriteriaDone: true,
      })
      if (escBodyOk === false) syncFailures.push({ target: `Escalated Issue #${escNum}`, phase: 'merge', error: 'issue_body_sync_failed' })
      await backend.closeIssue({
        ...(repo ? { repo } : {}),
        number: escNum,
        reason: `resolved by merge into ${baseBranch}`,
      })
      issueCloseDecisions.push({ issue: escNum, action: 'closed', reason: 'escalated-e2e-resolved' })
    } catch (err) {
      const msg = err?.message ?? String(err)
      mergeComments.push({ target: `Escalated Issue #${escNum}`, targetKind: 'issue', number: escNum, ok: false, reason: msg })
      syncFailures.push({ target: `Escalated Issue #${escNum}`, targetKind: 'issue', number: escNum, phase: 'merge', error: msg })
    }
  }
}

/** 合并后统一回写 PR 评论/标签与关联/升级 Issue 勾选框及关单状态（供 flow merge 与 flow batch merge-queue 共用）。 */
export async function syncPostMergeTargets({
  backend, repo = null, mainRoot, implRoot, ledger, taskId, baseBranch, currentHead, mergeRes,
  effectiveReviewer = null, stopLossActive = false, gateFindings = [], ghLogin = null, ghTier = null,
  includePrComment = false, mergeComments = [], syncFailures = [], issueCloseDecisions = [], mergeNotes = '',
  remoteTarget = null,
}) {
  const mergeImplLayers = resolveIdentityLayers({
    ...(ghLogin !== undefined && ghLogin !== null ? { ghLogin } : {}),
    ...(ghTier !== undefined && ghTier !== null ? { ghTier } : {}),
    ledgerAccount: ledger.account,
    ledgerAgent: ledger.agent ?? ledger.claimedBy ?? ledger.implementerId,
    ledgerVerifiedPlatformLogin: ledger.verifiedPlatformLogin,
  })
  const implementerDisplay = formatAttribution({ ...mergeImplLayers, capabilities: backend.capabilities })
  const reviewerDisplay = effectiveReviewer
    ? formatAttribution({ agent: effectiveReviewer, capabilities: backend.capabilities })
    : ''
  const mergeCommitSha = mergeRes?.mergeCommit ?? mergeRes?.mergedSha ?? mergeRes?.sha ?? null
  const mergeBypassed = [
    stopLossActive ? '独立审查停损（STOP_LOSS_ESCALATE）' : null,
    (gateFindings ?? []).length > 0 ? `门禁弱化检查（${(gateFindings ?? []).map((f) => f.type).join(', ')}）` : null,
  ].filter(Boolean)
  const { prCommentBody, issueCommentBody } = buildMergeComments({
    prNumber: ledger.prNumber ?? null,
    prUrl: ledger.prUrl ?? null,
    prRefPrefix: backend?.prRefPrefix ?? '#',
    branch: ledger.branch,
    baseBranch,
    headSha: currentHead,
    mergeCommit: mergeCommitSha,
    reviewerId: effectiveReviewer,
    reviewerDisplay,
    implementerDisplay,
    linkedIssues: ledger.linkedIssues ?? [],
    issueContext: ledger.issueContext ?? [],
    remoteTarget,
    humanApprovedReason: ledger.humanApprovedReason ?? null,
    bypassed: mergeBypassed,
    mergeNotes,
  })
  const baseStatePayload = ledger.prNumber && includePrComment
    ? { taskId, action: 'merged', prNumber: ledger.prNumber, reviewerId: effectiveReviewer ?? null }
    : { taskId, action: 'merged', branch: ledger.branch, reviewerId: effectiveReviewer ?? null }

  if (includePrComment && ledger.prNumber) {
    const prPrefix = backend?.prRefPrefix ?? '#'
    const prTargetLabel = `${prPrefix === '!' ? 'MR' : 'PR'} ${prPrefix}${ledger.prNumber}`
    try {
      const prCmt = judgeCommentOutcome(await backend.postComment({
        repo,
        number: ledger.prNumber,
        isPr: true,
        body: prCommentBody,
        statePayload: baseStatePayload,
      }))
      mergeComments.push({ target: prTargetLabel, targetKind: 'pr', number: ledger.prNumber, ...prCmt })
      if (!prCmt.ok) syncFailures.push({ target: prTargetLabel, targetKind: 'pr', number: ledger.prNumber, phase: 'merge', error: prCmt.reason || prCmt.error || 'comment_failed' })
      await removeLabelsBestEffort(backend, { repo, number: ledger.prNumber, labels: MERGE_STALE_LABELS, isPr: true })
      const prSurface = await syncCollaborationSurfaces({
        stage: 'merged',
        backend,
        targetRepo: repo,
        mainRoot,
        implRoot,
        ledger,
        linkedIssues: [],
        prNumber: ledger.prNumber,
        headSha: currentHead,
        mergeCommit: mergeCommitSha,
        currentLogin: ghLogin ?? null,
        reviewerDisplay,
        summary: mergeNotes,
        verifiedCmd: ledger?.verifiedCmd ?? '',
        remoteTarget,
      })
      if (prSurface.prBodyRefresh && !prSurface.prBodyRefresh.ok && !prSurface.prBodyRefresh.skipped) {
        syncFailures.push({ target: prTargetLabel, targetKind: 'pr', number: ledger.prNumber, phase: 'merge', error: prSurface.prBodyRefresh.warning || 'pr_body_sync_failed' })
      }
    } catch (err) {
      const msg = err?.message ?? String(err)
      mergeComments.push({ target: prTargetLabel, targetKind: 'pr', number: ledger.prNumber, ok: false, reason: msg })
      syncFailures.push({ target: prTargetLabel, targetKind: 'pr', number: ledger.prNumber, phase: 'merge', error: msg })
    }
  }

  if ((ledger.linkedIssues ?? []).length > 0 || (ledger.escalatedIssues ?? []).length > 0) {
    await syncMergedIssuesAndEscalations({
      backend,
      repo,
      mainRoot,
      implRoot,
      ledger,
      taskId,
      baseBranch,
      currentHead,
      mergeCommit: mergeCommitSha,
      issueCommentBody,
      statePayload: baseStatePayload,
      mergeComments,
      syncFailures,
      issueCloseDecisions,
      mergeNotes,
    })
  }
  return { mergeComments, syncFailures, issueCloseDecisions }
}

/**
 * 一次写评论的成败，从后端返回值里读。
 *
 * 后端在没有直连凭据时返回的是「未成功 + 已转交宿主代理」——`ok: false` 加 `delegated: true`。
 * 这种失败是**没发出去**，不是「发了但被别人接着做了」。所以判据只看 `ok`：
 * 只要不是成功，就当作未发出，并把后端给的原因原样带出来。
 */
export function judgeCommentOutcome(result) {
  if (result && result.ok === true) return { ok: true }
  const reason = result?.skipped
    ? `后端不支持写评论（${result.reason ?? 'client-unsupported'}）`
    : (result?.delegated ? '后端没有直连凭据，评论已转交宿主代理但未由本工具发出' : (result?.reason ?? '后端返回未成功'))
  return { ok: false, reason }
}

/**
 * 统一合并前置门禁校验（被 flow-merge 与 flow-batch FIFO 合并队列共同复用）。
 */
export async function assertPreMergeGates({
  mainRoot, gitDir, taskId, ledger, opts = {}, profile: preProfile = null, backend = null, targetRepo = null,
} = {}) {
  if (ledger.role === 'contributor-fork') {
    return emitBlockedOutput({ opts, code: 'BLOCKED_FORK_CANNOT_MERGE', reason: 'contributor-fork 无权合并上游仓库 PR，请等待上游维护者合并。', exitCode: EXIT.FACT })
  }
  if (ledger.role === 'clone-readonly' || ledger.role === 'undetermined') {
    return emitBlockedOutput({ opts, code: 'BLOCKED_ROLE_CANNOT_MERGE', reason: `当前身份为 ${ledger.role}，不允许执行合并。`, exitCode: EXIT.FACT })
  }
  const sbGuard = guardSandboxPreSubmitOrFinalize(ledger, { ...opts, repoRoot: mainRoot }, 'merge')
  if (!sbGuard.ok) return { ok: false, exitCode: sbGuard.exitCode, code: sbGuard.code }

  const implRoot = ledger.worktreePath ? resolve(mainRoot, ledger.worktreePath) : mainRoot
  if (!existsSync(implRoot)) throw new Error(`实施工作区不存在：${implRoot}`)
  if (ledger.tier !== 1 && !samePath(implRoot, mainRoot)) {
    const mainStPre = await gitStatusPorcelainZ(mainRoot)
    const dirtyMainEntries = mainStPre.ok ? (mainStPre.entries ?? []).filter((e) => e.file && !e.file.startsWith('.worktrees/')) : []
    const mainGate = enforceSlotBoundary({ mainRoot, implRoot, caseType: ledger.caseType, isDirtyMain: dirtyMainEntries.length > 0, commits: ledger.baseSha ? 1 : 0 })
    if (!mainGate.ok) {
      if (opts.json) process.stdout.write(`${JSON.stringify({ ok: false, blocked: true, code: mainGate.code, reason: mainGate.reason }, null, 2)}\n`)
      process.stderr.write(`${mainGate.code}: ${mainGate.reason}\n`)
      return { ok: false, exitCode: mainGate.exitCode, code: mainGate.code }
    }
  }

  const fastHeadOid = readHeadFast(resolveGitDirFast(implRoot), gitDir)?.oid ?? null
  const effectiveBase = await resolveEffectiveBaseSha(implRoot, ledger, { gitCommonDir: gitDir })
  const [stZ, headRes, diffNsRes] = await Promise.all([
    gitStatusPorcelainZ(implRoot),
    fastHeadOid ? Promise.resolve({ ok: true, stdout: fastHeadOid }) : gitRun(implRoot, ['rev-parse', 'HEAD']),
    !effectiveBase
      ? Promise.resolve(null)
      : (fastHeadOid && fastHeadOid === effectiveBase ? Promise.resolve({ ok: true, entries: [] }) : gitDiffRawEntriesAndText(implRoot, `${effectiveBase}..HEAD`)),
  ])
  const op = await detectInProgressGitOp(implRoot, { statusEntries: stZ.entries })
  if (op.inProgress) throw new Error(`BLOCKED_GIT_CONFLICT_IN_PROGRESS: 工作区正处于 ${op.op} 冲突状态，请先解决冲突`)
  if (stZ.entries.length > 0) {
    return emitBlockedOutput({ opts, code: 'BLOCKED_DIRTY_WORKTREE', reason: '实施工作区存在未提交改动，请先提交并验证后再执行 merge。', exitCode: EXIT.FACT })
  }
  if (ledger.planning === true || ledger.status === 'planning') {
    return emitBlockedOutput({ opts, code: 'BLOCKED_PLAN_NOT_READY', reason: `任务 ${taskId} 仍处于规划阶段（planning），请先批准规划并运行 flow.mjs start --task ${taskId} 转入实施后再合并。`, exitCode: EXIT.FACT, extra: { taskId } })
  }

  const currentHead = headRes.ok ? headRes.stdout.trim() : null
  if (!ledger.verifiedHead || (currentHead && ledger.verifiedHead !== currentHead) || ledger.lastVerifyExitCode !== 0) {
    return emitBlockedOutput({ opts, code: 'BLOCKED_NOT_VERIFIED', reason: '合并前必须有匹配当前 HEAD 的实证通过记录。', exitCode: EXIT.FACT })
  }

  const stackDefault = ledger.stackTargetBase || ledger.baseBranch || await resolveDefaultBranch(mainRoot, { strict: true })
  const stackGate = await checkStackedParentMerged(mainRoot, ledger, { backend, targetRepo, defaultBranch: stackDefault })
  if (stackGate.blocked) {
    if (opts.json) process.stdout.write(`${JSON.stringify(stackGate, null, 2)}\n`)
    process.stderr.write(`${stackGate.message}\n`)
    return { ok: false, exitCode: stackGate.exitCode ?? EXIT.FACT, code: stackGate.code }
  }

  if (Array.isArray(ledger.unresolvedBlockers) && ledger.unresolvedBlockers.length > 0) {
    const depGate = checkUnresolvedDependencies({ unresolvedBlockers: ledger.unresolvedBlockers }, { force: Boolean(opts.force) })
    if (depGate.blocked) {
      if (opts.json) process.stdout.write(`${JSON.stringify(depGate, null, 2)}\n`)
      process.stderr.write(`${depGate.message}\n`)
      return { ok: false, exitCode: depGate.exitCode ?? EXIT.FACT, code: depGate.code }
    }
  }

  const profile = preProfile ?? parseAgentsProfile(mainRoot)
  const sharedDiffEntries = diffNsRes?.ok ? diffNsRes.entries : undefined
  const [gateFindings] = await Promise.all([
    detectGateWeakening(implRoot, effectiveBase, ledger.baseBranch, { headSha: currentHead, nameStatusEntries: sharedDiffEntries }),
  ])
  const snap = await collectTaskRuntimeSnapshot({
    mainRoot, gitDir, ledger, profile, evaluateNext: false, gateFindingsOverride: gateFindings,
  })
  const changed = snap.changedFiles
  const hasDevReview = snap.hasDevReview
  const policy = snap.policy
  const evidence = snap.evidence
  const evCheck = snap.evidenceValidation
  if (!evCheck.ok) {
    if (opts.json) process.stdout.write(`${JSON.stringify({ ok: false, blocked: true, code: evCheck.code, reason: evCheck.reason, policy }, null, 2)}\n`)
    process.stderr.write(`${evCheck.code}: ${evCheck.reason}\n`)
    return { ok: false, exitCode: evCheck.exitCode ?? EXIT.FACT, code: evCheck.code }
  }

  const highRiskHits = changed.filter((f) => profile.highRisk.some((pat) => matchGlob(f, pat)))
  const rounds = ledger.rounds ?? []
  const lastRound = rounds.length > 0 ? rounds[rounds.length - 1] : null
  const effectiveReviewer = lastRound?.reviewerId ?? ledger.reviewerId ?? ledger.lastReview?.reviewerId
  if (gateFindings.length > 0 && !opts['human-approved']) {
    const doorInfo = classifyDoorType({ changedFiles: changed, highRisk: profile.highRisk, gateWeakened: true })
    const summary = gateFindings.map((f) => `[${f.type}] ${f.file}: ${f.detail}`).join('; ')
    const gateNext = [{ skill: 'dev-flow', text: `node ".agents/skills/dev-flow/scripts/flow.mjs" merge --task ${taskId} --human-approved` }]
    if (opts.json) {
      process.stdout.write(`${JSON.stringify(withNextSteps({
        ok: false, blocked: true, code: 'BLOCKED_GATE_WEAKENING', doorType: doorInfo.doorType, findings: gateFindings,
        nextStep: '请向人类报告上述门禁弱化发现，获准后再附 --human-approved 重试 merge',
      }, gateNext, { repoRoot: mainRoot }), null, 2)}\n`)
    } else {
      process.stderr.write(`BLOCKED_GATE_WEAKENING (one-way door): 检测到门禁弱化改动，须人类确认：${summary}\n`)
      printNextStep(gateNext, { repoRoot: mainRoot })
    }
    return { ok: false, exitCode: EXIT.HUMAN, code: 'BLOCKED_GATE_WEAKENING' }
  }

  const stopLossActive = Boolean(ledger.lastReview?.stopLossTriggered || lastRound?.stopLossTriggered)
  const humanApprovedUnlock = Boolean(opts['human-approved'] || ledger.humanApprovedStopLoss)
  if (stopLossActive && !humanApprovedUnlock) {
    return emitBlockedOutput({ opts, code: 'BLOCKED_STOP_LOSS_ESCALATE', reason: '独立审查已触发停损升级（STOP_LOSS_ESCALATE），须人类裁决后带 --human-approved --reason "..." 放行。', exitCode: EXIT.HUMAN })
  }
  if (stopLossActive && opts['human-approved']) {
    // 解锁停损是放行点里最重的一个：它让「连续两轮同一阻塞项」或「三轮未收口」的结论
    // 直接失效。此前这里在缺省 `--reason` 时自动填一句占位串，等于校验点要求理由、
    // 调用点却自己编一个——校验被绕过，而账本里留下一句谁也没说过的「理由」。
    const reasonCheck = evaluateReleaseReason(opts.reason, { subject: '停损解锁理由' })
    if (!reasonCheck.ok) {
      const msg = `BLOCKED_STOP_LOSS_REASON_REQUIRED: ${reasonCheck.reason} 解锁停损必须写清：为什么这次可以放过、放过的代价是什么。\n`
      if (opts.json) process.stdout.write(`${JSON.stringify({ ok: false, blocked: true, code: 'BLOCKED_STOP_LOSS_REASON_REQUIRED', stopLoss: true, message: msg.trim() }, null, 2)}\n`)
      process.stderr.write(msg)
      return { ok: false, exitCode: EXIT.HUMAN, code: 'BLOCKED_STOP_LOSS_REASON_REQUIRED' }
    }
    ledger.humanApprovedStopLoss = true
    ledger.humanApprovedReason = reasonCheck.cleaned
  }

  if (!hasDevReview && policy.humanApprovalRequired) {
    const hasApprove = Boolean(opts['human-approved'])
    const reasonCheck = evaluateReleaseReason(opts.reason, { subject: '高风险人工确认理由' })
    if (!hasApprove || !reasonCheck.ok) {
      const msg = `BLOCKED_HIGH_RISK_HUMAN_APPROVAL: 未装配 dev-review 且触及高风险/one-way 边界（${policy.reasons.join('；')}），须人类确认并同时附加 --human-approved --reason "<确认原因>"。\n`
      if (opts.json) process.stdout.write(`${JSON.stringify({ ok: false, blocked: true, code: 'BLOCKED_HIGH_RISK_HUMAN_APPROVAL', reasons: policy.reasons, message: msg.trim() }, null, 2)}\n`)
      process.stderr.write(msg)
      return { ok: false, exitCode: EXIT.HUMAN, code: 'BLOCKED_HIGH_RISK_HUMAN_APPROVAL' }
    }
    ledger.humanApprovedReason = reasonCheck.cleaned
  }

  const normActor = (v) => String(v ?? '').trim().toLowerCase().replace(/^@/, '')
  const implementerSet = new Set(collectAllImplementerActors(ledger).map(normActor).filter(Boolean))
  const callerActor = normActor(opts['reviewer-id'] ?? opts.agent ?? opts.actor ?? opts.reviewer)
  let allowSingleSessionHuman = false
  if (resolveHostMode(opts) === 'single-session' && Boolean(opts['human-approved'])) {
    const reasonCheck = evaluateReleaseReason(opts.reason, { subject: '单会话人工终审理由' })
    if (!reasonCheck.ok) {
      return emitBlockedOutput({ opts, code: 'BLOCKED_SHALLOW_OVERRIDE_REASON', reason: `${reasonCheck.reason} 单会话人工终审合并必须写清已完成的核验、省略独立审查的风险与应对。`, exitCode: EXIT.USAGE, extra: { taskId, hostMode: 'single-session' } })
    }
    allowSingleSessionHuman = true
    ledger.singleSessionHumanMerge = { by: callerActor || 'human-maintainer', reason: reasonCheck.cleaned, at: new Date().toISOString(), headSha: currentHead ?? null }
  }
  const mergeDrift = (code, reason, cmd) => {
    const d = formatDriftRecoveryError({ code, rootCause: reason, recoveryCmd: cmd, requiredSkill: 'dev-flow' })
    return { rootCause: d.rootCause, recoveryCmd: d.recoveryCmd, requiredSkill: d.requiredSkill }
  }
  const requiresReview = hasDevReview && (policy.independentReviewRequired || (policy.riskTier !== 'low' && (rounds.length > 0 || Boolean(ledger.lastReview))))
  if (callerActor && !allowSingleSessionHuman && (requiresReview || (hasDevReview && Number(ledger.caseType ?? 3) >= 2) || Boolean(opts['reviewer-id'])) && implementerSet.has(callerActor)) {
    const reason = `实施者（${callerActor}）禁止自合并自己实施或认领的任务，须由本次通过独立审查的审查人执行 flow.mjs merge。`
    return emitBlockedOutput({ opts, code: 'BLOCKED_SELF_MERGE', reason, exitCode: EXIT.FACT, extra: { actor: callerActor, taskId, ...mergeDrift('BLOCKED_SELF_MERGE', reason, `node ".agents/skills/dev-flow/scripts/flow.mjs" merge --task ${taskId} --reviewer-id <revId>`) } })
  }
  const revNorm = normActor(effectiveReviewer)
  if (requiresReview && !allowSingleSessionHuman) {
    if (!revNorm || implementerSet.has(revNorm)) {
      const reason = `触碰高风险路径或需要独立审查（hits=${highRiskHits.join(',') || `case ${ledger.caseType}`}），必须存在 reviewerId !== implementerId 的独立审查 PASS 记录。`
      return emitBlockedOutput({ opts, code: 'BLOCKED_REQUIRES_INDEPENDENT_REVIEW', reason, exitCode: EXIT.FACT, extra: mergeDrift('BLOCKED_REQUIRES_INDEPENDENT_REVIEW', reason, `node ".agents/skills/dev-flow/scripts/flow.mjs" next --task ${taskId} --handoff`) })
    }
    if (!stopLossActive) {
      if (ledger.reviewPassed !== true) {
        const reason = `独立审查未通过（reviewPassed=${ledger.reviewPassed}）。`
        return emitBlockedOutput({ opts, code: 'BLOCKED_REVIEW_NOT_PASSED', reason, exitCode: EXIT.FACT, extra: mergeDrift('BLOCKED_REVIEW_NOT_PASSED', reason, `node ".agents/skills/dev-flow/scripts/flow.mjs" next --task ${taskId}`) })
      }
      const closureCheck = validateReviewRecordClosure({ ledger, lastRound, policy, hasDevReview, stopLossActive })
      if (!closureCheck.ok) {
        return emitBlockedOutput({ opts, code: closureCheck.code, reason: closureCheck.reason, exitCode: closureCheck.exitCode ?? EXIT.FACT, extra: mergeDrift(closureCheck.code, closureCheck.reason, `node ".agents/skills/dev-review/scripts/review-pack.mjs" record --task ${taskId} --verdict pass --reviewer-id <revId>`) })
      }
    }
  }

  if (profile.mergeAuthority === 'human' && !opts['human-approved']) {
    return emitBlockedOutput({ opts, code: 'BLOCKED_HUMAN_MERGE_AUTHORITY', reason: '项目「取舍」声明了 merge-authority: human，请经人类确认后附加 --human-approved。', exitCode: EXIT.HUMAN })
  }
  if (requiresReview && !allowSingleSessionHuman && !(profile.mergeAuthority === 'human' && opts['human-approved']) && !(stopLossActive && humanApprovedUnlock)) {
    if (!callerActor) {
      const reason = `独立审查通过后的合并必须显式声明执行人（--agent ${effectiveReviewer || '<reviewerId>'}），严禁匿名或由主调度代合。`
      return emitBlockedOutput({ opts, code: 'BLOCKED_MISSING_ACTOR', reason, exitCode: EXIT.USAGE, extra: { taskId, expectedReviewer: effectiveReviewer || null, ...mergeDrift('BLOCKED_MISSING_ACTOR', reason, `node ".agents/skills/dev-flow/scripts/flow.mjs" merge --task ${taskId} --agent ${effectiveReviewer || '<reviewerId>'}`) } })
    }
    if (NON_MERGE_COORDINATOR_RE.test(callerActor) || callerActor !== revNorm) {
      const cmd = `node ".agents/skills/dev-flow/scripts/flow.mjs" merge --task ${taskId} --agent ${effectiveReviewer}`
      const reason = `三权分立硬门禁拒绝 ${callerActor} 代合：主调度与非本轮审查人禁止合入，须由本次通过独立审查的审查人执行：${cmd}`
      return emitBlockedOutput({ opts, code: 'BLOCKED_ROLE_CANNOT_MERGE', reason, exitCode: EXIT.FACT, extra: { actor: callerActor, expectedReviewer: effectiveReviewer || null, taskId, ...mergeDrift('BLOCKED_ROLE_CANNOT_MERGE', reason, cmd) } })
    }
  }

  const shaGate = validatePreMergeShaAndWorktree({
    currentHead,
    evidence,
    ledger,
    lastRound,
    dirtyCount: stZ.entries.length,
    requiresReview: requiresReview && !allowSingleSessionHuman,
    stopLossActive,
  })
  if (!shaGate.ok) {
    const drift = formatDriftRecoveryError({
      code: shaGate.code,
      rootCause: shaGate.reason,
      recoveryCmd: `node ".agents/skills/dev-flow/scripts/flow.mjs" verify --task ${taskId} --mode full --json`,
      requiredSkill: 'dev-flow',
      exitCode: EXIT.FACT,
      extra: { reason: shaGate.reason },
    })
    if (opts.json) process.stdout.write(`${JSON.stringify(drift, null, 2)}\n`)
    process.stderr.write(drift.text)
    return { ok: false, exitCode: EXIT.FACT, code: shaGate.code }
  }

  const provActor = (ledger.claimedBy && ledger.claimedBy !== 'local-agent' ? ledger.claimedBy : null)
    ?? (ledger.agent && ledger.agent !== 'local-agent' ? ledger.agent : null)
    ?? (ledger.implementerId && ledger.implementerId !== 'local-agent' ? ledger.implementerId : null)
  const provGate = assertClaimOrMergeProvenance({
    mainRoot, docRoot: implRoot, ledger, taskId, actor: provActor, opts,
  })
  if (provGate.blocked) {
    if (opts.json) process.stdout.write(`${JSON.stringify({ ok: false, blocked: true, ...provGate }, null, 2)}\n`)
    process.stderr.write(`${provGate.code}: ${provGate.reason}\n`)
    return { ok: false, exitCode: provGate.exitCode ?? EXIT.FACT, code: provGate.code }
  }

  return { ok: true, implRoot, currentHead, profile, changed, policy, evidence, effectiveReviewer, stopLossActive, gateFindings }
}

function isConfirmedMergeResult(res) {
  if (!res || typeof res !== 'object') return false
  if (res.delegated === true || res.blocked === true || res.ok === false || res.merged === false) return false
  return Boolean(
    res.merged === true
    || res.trialMerged === true
    || res.localMerge === true
    || res.alreadyMerged === true
    || res.localBranchMissing === true
    || res.localBranchCurrent === true
  )
}

export async function handleMerge(opts, roots) {
  return withMergeLock(roots.gitDir, roots.mainRoot, () => runHandleMergeLocked(opts, roots), {
    alreadyHeld: Boolean(opts.mergeLockHeld),
  })
}

async function runHandleMergeLocked(opts, roots) {
  const ctx = await resolveTaskContext(roots, opts)
  const { taskId, ledger } = ctx
  const mergeNoteBase = ledger.worktreePath ? resolve(roots.mainRoot, ledger.worktreePath) : roots.mainRoot
  const mergeNotes = resolveTextOrFileOption(mergeNoteBase, opts)

  const fastCfg = roots.gitDir ? readGitConfigFast(roots.gitDir) : null
  const remoteRes = fastCfg ? { ok: true, stdout: fastCfg.remoteText } : await gitRun(roots.mainRoot, ['remote', '-v'])
  const remoteUrls = parseRemoteUrls(remoteRes.stdout)
  const topology = parseRemotesTopology(remoteRes.stdout, { providerHint: resolveProviderHint({ ledger }) })
  const declaredRepo = detectDeclaredRepo(roots.mainRoot)
  const targetCtx = buildTargetRepoContext(ledger.role, remoteUrls, declaredRepo, topology, { cwd: roots.mainRoot, providerHint: ledger.providerId })
  const originFull = targetCtx.targetRepo ?? targetCtx.originFull
  const pushRemote = targetCtx.pushRemote
  const effectiveProviderId = ledger.providerId && ledger.providerId !== 'none' ? ledger.providerId : targetCtx.providerId
  const canUseGhApi = Boolean(ledger.role === 'maintainer' && targetCtx.capabilities?.api === true && originFull)
  const ghProbe = canUseGhApi ? (opts._ghProbe ?? (await probeForWrite({ cwd: roots.mainRoot, remoteUrls }))) : null
  const backend = createTaskBackend({
    role: ledger.role, providerId: effectiveProviderId, targetRepo: originFull,
    client: opts._ghClient ?? ghProbe?.client, pushRemote, mainRoot: roots.mainRoot, gitDir: roots.gitDir,
  })

  const gate = await assertPreMergeGates({
    mainRoot: roots.mainRoot, gitDir: roots.gitDir, taskId, ledger, opts, backend, targetRepo: originFull,
  })
  if (!gate.ok) return { exitCode: gate.exitCode, code: gate.code }

  const { implRoot, currentHead, profile, changed, policy, evidence, effectiveReviewer, stopLossActive, gateFindings } = gate
  const baseBranch = ledger.baseBranch || await resolveDefaultBranch(roots.mainRoot, { strict: true })
  if (!baseBranch) {
    if (opts.json) process.stdout.write(`${JSON.stringify({ ok: false, blocked: true, code: 'BLOCKED_MISSING_DEFAULT_BRANCH', taskId }, null, 2)}\n`)
    process.stderr.write('BLOCKED_MISSING_DEFAULT_BRANCH: 找不到可用的默认基线分支，无法执行合并。\n')
    return { exitCode: EXIT.FACT, code: 'BLOCKED_MISSING_DEFAULT_BRANCH' }
  }
  let mergeRes = null
  let genericSyncRes = null
  // 本次合并发出的回告逐条记成败：两条合并路径共用一份，报告里统一列出未发出的那些。
  const mergeComments = []
  const syncFailures = []
  const issueCloseDecisions = []

  if (canUseGhApi && ledger.prNumber) {
    if (currentHead) {
      const checks = await backend.getCommitChecks({ repo: originFull, ref: currentHead })
      const ciRequired = hasRepoCiWorkflow(implRoot)
      const ciBlock = (code, msg) => {
        if (opts.json) process.stdout.write(`${JSON.stringify({ ok: false, blocked: true, code, head: currentHead, checks }, null, 2)}\n`)
        process.stderr.write(`${msg}\n`)
        return { exitCode: EXIT.FACT }
      }
      if (checks?.ok) {
        const verdict = evaluateRemoteChecks(checks, { ciRequired, headSha: currentHead })
        if (verdict.blocking && !opts['human-approved']) return ciBlock(verdict.code, verdict.message)
      } else if (checks && !checks.skipped && ciRequired && !opts['human-approved']) {
        const verdict = evaluateRemoteChecks(checks, { ciRequired, headSha: currentHead })
        return ciBlock(verdict.code ?? 'BLOCKED_CI_UNVERIFIED', verdict.message
          ?? `BLOCKED_CI_UNVERIFIED: 无法核验当前 HEAD (${currentHead.slice(0, 7)}) 远端 CI 状态（${checks.error ?? 'unknown'}），拒绝盲目合并。`)
      }
    }
    try {
      mergeRes = await backend.mergePr({ repo: originFull, number: ledger.prNumber, method: opts.method ?? 'merge', sha: currentHead })
    } catch (err) {
      mergeRes = { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
    if (!mergeRes?.delegated && (!mergeRes?.ok || !mergeRes?.merged) && typeof backend.getPr === 'function') {
      const readback = await backend.getPr(originFull, ledger.prNumber).catch(() => null)
      if (readback?.ok && readback.merged === true) {
        mergeRes = { ok: true, merged: true, alreadyMerged: true, state: 'MERGED' }
      }
    }
    if (mergeRes.delegated) {
      const delNext = ['请在宿主 MCP 完成合并并回读 state=MERGED 后，再向人展示待清理清单。']
      if (opts.json) process.stdout.write(`${JSON.stringify(withNextSteps({ taskId, mergeDelegated: mergeRes }, delNext, { repoRoot: roots.mainRoot }), null, 2)}\n`)
      else {
        process.stdout.write(`无直连远端托管平台 API 凭据（provider=${effectiveProviderId}），已生成合并代理载荷：${JSON.stringify(mergeRes.jsonPayload)}\n`)
        printNextStep(delNext, { repoRoot: roots.mainRoot })
      }
      return { exitCode: EXIT.OK }
    }
    if (!mergeRes.ok || !mergeRes.merged) {
      const detail = mergeRes.headMismatch ? `409 HEAD 漂移(${mergeRes.error ?? ''})`
        : (mergeRes.mergeBlocked ? `405 合并受阻(${mergeRes.error ?? ''})` : (mergeRes.state ?? mergeRes.error))
      const prPrefix = backend?.prRefPrefix ?? '#'
      const prLabel = `${prPrefix === '!' ? 'MR' : 'PR'} ${prPrefix}${ledger.prNumber}`
      throw new Error(`${prLabel} 合并或回读确认 MERGED 失败（${detail}）`)
    }
    if (!opts._ghProbe) {
      await syncLocalDefaultBranchAfterMerge({ mainRoot: roots.mainRoot, gitDir: roots.gitDir, remote: pushRemote, baseBranch, fetch: true })
    }
    await syncVerifyCacheOnMerge({
      gitCommonDir: roots.gitDir, mainRoot: roots.mainRoot,
      slotKeys: [ledger.reviewWorktreePath, ledger.worktreePath].filter(Boolean), verifiedSha: currentHead,
    }).catch(() => null)
    await syncPostMergeTargets({
      backend, repo: originFull, mainRoot: roots.mainRoot, implRoot, ledger, taskId, baseBranch, currentHead, mergeRes,
      effectiveReviewer, stopLossActive, gateFindings, ghLogin: ghProbe?.env?.trackB?.login, ghTier: ghProbe?.env?.trackB?.tier,
      includePrComment: true, mergeComments, syncFailures, issueCloseDecisions, mergeNotes,
      remoteTarget: targetCtx,
    })
  } else if (ledger.branch || ledger.role === 'generic-git' || targetCtx.capabilities?.api !== true || backend?.kind === 'generic-git' || backend?.kind === 'local-only') {
    const isGenericRemote = ledger.role === 'generic-git' || backend?.kind === 'generic-git'
    mergeRes = isGenericRemote
      ? await backend.mergePr({ humanApproved: Boolean(opts['human-approved']), reason: opts.reason ?? '', ledger, branch: ledger.branch, baseBranch, mergeLockHeld: true })
      : await backend.mergePr({ ledger, mainRoot: roots.mainRoot, baseBranch, profile, evidence, policy, changedFiles: changed, runVerify: true, trialMerger: runTrialMerge, mergeLockHeld: true })
    if (mergeRes.blocked) {
      if (opts.json) process.stdout.write(`${JSON.stringify({ ok: false, ...mergeRes }, null, 2)}\n`)
      process.stderr.write(`${mergeRes.message}\n`)
      return { exitCode: mergeRes.exitCode ?? EXIT.FACT, ...(mergeRes.code ? { code: mergeRes.code } : {}) }
    }
    if (isGenericRemote && mergeRes?.merged && !opts._ghProbe) {
      genericSyncRes = await syncLocalDefaultBranchAfterMerge({ mainRoot: roots.mainRoot, gitDir: roots.gitDir, remote: pushRemote, baseBranch, fetch: Boolean(mergeRes?.fetched) })
    }
    const mergedConfirmed = isConfirmedMergeResult(mergeRes)
    if (mergedConfirmed) {
      await syncVerifyCacheOnMerge({
        gitCommonDir: roots.gitDir, mainRoot: roots.mainRoot,
        slotKeys: [ledger.reviewWorktreePath, ledger.worktreePath].filter(Boolean), verifiedSha: currentHead,
      }).catch(() => null)
    }
    if (((ledger.linkedIssues ?? []).length > 0 || (ledger.escalatedIssues ?? []).length > 0) && mergedConfirmed) {
      await syncPostMergeTargets({
        backend, mainRoot: roots.mainRoot, implRoot, ledger, taskId, baseBranch, currentHead, mergeRes,
        effectiveReviewer, stopLossActive, gateFindings, includePrComment: false, mergeComments, syncFailures, issueCloseDecisions, mergeNotes,
        remoteTarget: targetCtx,
      })
    }
  }

  if (!isConfirmedMergeResult(mergeRes)) {
    const failCode = mergeRes?.code || (mergeRes?.delegated ? 'BLOCKED_MERGE_MCP_DELEGATE' : 'BLOCKED_REMOTE_NOT_MERGED')
    const failMsg = mergeRes?.message || `${failCode}: 未确认目标分支/PR 已完成实际合并（status=${mergeRes?.state ?? 'unknown'}），拒绝将账本标记为 merged。`
    if (opts.json) process.stdout.write(`${JSON.stringify({ ok: false, blocked: true, code: failCode, ...(mergeRes && typeof mergeRes === 'object' ? mergeRes : {}) }, null, 2)}\n`)
    process.stderr.write(`${failMsg}\n`)
    return { exitCode: mergeRes?.exitCode ?? EXIT.FACT, code: failCode }
  }

  ledger.status = 'merged'
  if (mergeRes?.state === 'MERGED' || mergeRes?.merged === true) ledger.prState = 'MERGED'
  ledger.mergedAt = new Date().toISOString()
  ledger.mergeComments = mergeComments
  if (syncFailures.length > 0) {
    ledger.syncFailures = [...(Array.isArray(ledger.syncFailures) ? ledger.syncFailures : []), ...syncFailures]
  }
  await runLifecycleGovernHook({ stage: 'merge', mainRoot: roots.mainRoot, implRoot, taskId, ledger, opts })
  await runLifecycleVisualBriefHook({ stage: 'merge', mainRoot: roots.mainRoot, implRoot, taskId, ledger, opts })
  await releaseGitClaimLease(roots.mainRoot, taskId, { remoteUrls, role: ledger.role, opts }).catch(() => null)
  await updateTaskLedger(roots.mainRoot, taskId, (cur) => ({
    ...cur,
    status: 'merged',
    ...(mergeRes?.state === 'MERGED' || mergeRes?.merged === true ? { prState: 'MERGED' } : {}),
    ...(ledger.humanApprovedStopLoss ? { humanApprovedStopLoss: true } : {}),
    ...(ledger.humanApprovedReason ? { humanApprovedReason: ledger.humanApprovedReason } : {}),
    ...(ledger.singleSessionHumanMerge ? { singleSessionHumanMerge: ledger.singleSessionHumanMerge } : {}),
    mergedAt: ledger.mergedAt,
    mergeComments,
    ...(syncFailures.length > 0 ? { syncFailures: [...(Array.isArray(cur?.syncFailures) ? cur.syncFailures : []), ...syncFailures] } : {}),
  }), { createIfMissing: true, defaults: ledger })
  markTriageConsumed(roots.mainRoot, { taskId, slug: ledger?.slug ?? null, terminal: true })
  const verifiedRemoteMerged = Boolean(
    mergeRes?.trialMerged
    || (mergeRes?.merged && mergeRes?.verified !== false && ['merged', 'squash_or_rebase_merged', 'no_own_commits', 'fast-forward'].includes(mergeRes?.mergeState)),
  )
  const checklist = await buildCleanupChecklist(roots.mainRoot, ledger, remoteUrls, originFull, pushRemote, {
    skipRemoteProbe: Boolean(opts._ghProbe || opts._ghClient),
    _ghProbe: opts._ghProbe,
    _ghClient: opts._ghClient,
    gitDir: roots.gitDir,
    mergeStateOverride: (mergeRes?.trialMerged || (verifiedRemoteMerged && genericSyncRes?.synced === false))
      ? { state: 'merged', ownCommits: 0, isShallow: false, reason: `已合入 ${baseBranch}` }
      : null,
    knownCleanWorktrees: ledger.worktreePath ? [ledger.worktreePath] : [],
  })
  const unreported = mergeComments.filter((c) => !c.ok)
  const governOpp = detectMilestoneGovernOpportunity({ mainRoot: roots.mainRoot, gitDir: roots.gitDir, isGit: roots.isGit })
  const warnings = governOpp ? [governOpp] : []
  const mergeNext = [{ skill: 'dev-flow', text: `node ".agents/skills/dev-flow/scripts/flow.mjs" cleanup --task ${taskId}` }]
  if (opts.json) process.stdout.write(`${JSON.stringify(withNextSteps({ taskId, status: ledger.status, mergeRes, pendingCleanupChecklist: checklist, ...(warnings.length > 0 ? { warnings } : {}), ...(issueCloseDecisions.length > 0 ? { issueCloseDecisions } : {}), ...(mergeComments.length > 0 ? { mergeComments } : {}), ...(unreported.length > 0 ? { unreportedComments: unreported } : {}), ...(syncFailures.length > 0 ? { syncFailures } : {}) }, mergeNext, { repoRoot: roots.mainRoot }), null, 2)}\n`)
  else {
    process.stdout.write(`合并状态已确认（task=${taskId}, status=${ledger.status}）。未自动删除任何分支或 Worktree。\n`)
    for (const d of issueCloseDecisions.filter((x) => x.action === 'kept-open')) {
      process.stdout.write(`[1:N 关单保护] Issue #${d.issue} 保留开启（${d.masterPrd} 仍有 ${d.remainingSiblings?.length ?? '?'} 个未完成兄弟切片）。\n`)
    }
    // 回告没发出去必须看得见：静默吞掉等于对外部提案人一声不吭地合了单。
    for (const u of unreported) {
      process.stdout.write(`回告未发出：${u.target}（${u.reason}）\n`)
      const isPrTarget = u.targetKind === 'pr' || /^(?:PR|MR)\s*[#!]/i.test(String(u.target ?? ''))
      if (isPrTarget) {
        process.stdout.write(`  补发提示：请在远端托管平台页面为 ${u.target} 补发合并回告评论。\n`)
      } else {
        const num = u.number ?? String(u.target).replace(/^[^#]*#/, '')
        process.stdout.write(`  补发命令：node .agents/skills/dev-flow/scripts/flow.mjs issue comment --issue ${num} --body "<回告正文>"\n`)
      }
    }
    for (const w of warnings) {
      process.stdout.write(`提醒 ${w.code}: ${w.message}\n`)
    }
    printCleanupChecklistText(checklist)
    printNextStep(mergeNext, { repoRoot: roots.mainRoot })
  }
  return { exitCode: EXIT.OK }
}
