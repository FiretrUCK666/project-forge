/**
 * plan-next.mjs —— 跨宿主抗压缩规划状态机与薄交接锚点生成器。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），供 `doc-plan.mjs next` 与 `flow.mjs next` 单源共用。
 */

import { existsSync } from 'node:fs'
import { relative, resolve } from 'node:path'

import { buildContextBrief, extractDocPaths, formatContextBriefLines } from './context-brief.mjs'
import { formatConcurrencyRadarLines, projectConcurrencyRadar } from './concurrency-radar.mjs'
import { collectExcludedReviewers, critiqueTextFingerprint, parseCritiqueRounds, readPlanCritiqueEntrySync } from './critique-rounds.mjs'
import { summarizeTargetEntropy } from './entropy-signals.mjs'
import { gitStatusPorcelainZ, posixPath } from './git.mjs'
import { readTaskLedger, sanitizeTaskId } from './ledger.mjs'
import { evaluateMutability } from './mutability.mjs'
import { analyzePendingDecisions, resolveEffectivePlanMode } from './pending-decisions.mjs'
import { resolveCritiqueReadiness } from './plan-exit-gate.mjs'
import { TERMINAL_DOC_STATUSES, indexPlanDocs, isPlanDocApproved, resolveExplicitDoc, resolveLinkedPlanGraph } from './plan-index.mjs'
import { readAgentsPrincipleLines } from './profile.mjs'
import { resolveRepoAdapter } from './repo-adapter.mjs'
import { formatSkillCliCommand } from './runtime-cmd.mjs'
import { readPreInitState } from './session-state.mjs'
import { readVisualBriefSummaryLight } from './state-paths.mjs'
import { formatFlowStartCommand } from './workflow-helpers.mjs'

const EMPTY_WT = Object.freeze({ exists: false, worktreePath: null, branch: null, dirtyCount: 0, activeActor: null, owner: null })
const EMPTY_CRITIQUE = Object.freeze({ round: 0, nextRound: 1, excludedReviewers: [], findings: [], stopLossActive: false, readiness: null })

/** 判断当前规划文档/目录是否处于 sandbox 隔离沙箱上下文（抑制外环 `flow start --case 3` 噪音）。 */
export function isSandboxPlanContext({ repoRoot = null, mainRoot = null, ledger = null } = {}) {
  if (ledger?.sandboxMode === true) return true
  if (typeof ledger?.worktreePath === 'string' && /(?:^|\/)\.worktrees\/sandbox-/i.test(posixPath(ledger.worktreePath))) return true
  if (!repoRoot) return false
  if (/(?:^|\/)\.worktrees\/sandbox-/i.test(posixPath(resolve(repoRoot)))) return true
  return Boolean(mainRoot && posixPath(relative(resolve(mainRoot), resolve(repoRoot))).startsWith('.worktrees/sandbox-'))
}

function selectTargetPlanningDoc({ explicitDoc, taskId, ledger, allDocs }) {
  if (explicitDoc) return { selectedDoc: explicitDoc, masterPrd: null, childSlices: [] }
  const isActive = (d) => !TERMINAL_DOC_STATUSES.has(d.status) && !d.rel.startsWith('docs/archive/')
  const activeDocs = allDocs.filter(isActive)
  const boundFiles = new Set([ledger?.prdFile, ledger?.specFile, ledger?.todoFile].filter(Boolean).map((p) => posixPath(p)))
  if (taskId || boundFiles.size > 0) {
    const hits = activeDocs.filter((d) => boundFiles.has(d.rel) || Boolean(taskId && d.data?.task_id && sanitizeTaskId(d.data.task_id) === sanitizeTaskId(taskId)))
    if (hits.length > 0) {
      const hit = hits.find((d) => d.kind === 'prd' && !isPlanDocApproved(d))
        ?? hits.find((d) => d.kind === 'spec' && !isPlanDocApproved(d))
        ?? hits.find((d) => d.kind === 'prd')
        ?? hits.find((d) => d.kind === 'spec')
        ?? hits[0]
      return { selectedDoc: hit, masterPrd: null, childSlices: [] }
    }
  }
  const activePrds = activeDocs.filter((d) => d.kind === 'prd')
  const activeSpecs = activeDocs.filter((d) => d.kind === 'spec')
  const activeTodos = activeDocs.filter((d) => d.kind === 'todo')
  const masterPrd = activePrds.find((p) => p.data?.multi_spec === true) ?? activePrds[0] ?? null
  const childSlices = masterPrd ? activeSpecs.filter((s) => typeof s.data?.related_prd === 'string' && s.data.related_prd.includes(masterPrd.rel.split('/').pop())) : []
  if (masterPrd && !isPlanDocApproved(masterPrd)) return { selectedDoc: masterPrd, masterPrd, childSlices }
  const nextSlice = childSlices.find((s) => !isPlanDocApproved(s))
    ?? activeSpecs.find((s) => !isPlanDocApproved(s))
    ?? activePrds.find((p) => p.rel !== masterPrd?.rel && !isPlanDocApproved(p))
    ?? activeTodos.find((t) => !isPlanDocApproved(t))
    ?? activeSpecs[0] ?? activeTodos[0] ?? masterPrd ?? null
  return { selectedDoc: nextSlice, masterPrd, childSlices }
}

async function inspectWorktreeInterruption({ mainRoot, selectedDoc, taskId, ledger }) {
  const effTask = taskId ?? (selectedDoc?.data?.task_id ? sanitizeTaskId(selectedDoc.data.task_id) : null)
  const wtRel = ledger?.worktreePath
    ?? (selectedDoc && resolve(selectedDoc.root).toLowerCase() !== resolve(mainRoot).toLowerCase()
      ? posixPath(relative(mainRoot, selectedDoc.root))
      : (effTask && existsSync(resolve(mainRoot, '.worktrees', `impl-${effTask}`)) ? `.worktrees/impl-${effTask}` : null))
  if (!wtRel || !existsSync(resolve(mainRoot, wtRel))) {
    return { ...EMPTY_WT, worktreePath: wtRel ?? null, branch: ledger?.branch ?? null, owner: selectedDoc?.data?.owner ?? null }
  }
  let dirtyCount = 0
  try {
    const st = await gitStatusPorcelainZ(resolve(mainRoot, wtRel))
    if (st.ok) dirtyCount = (st.entries ?? []).length
  } catch { /* ignore */ }
  const activeActor = ledger?.claimedBy ?? ledger?.implementerId ?? selectedDoc?.data?.owner ?? null
  return {
    exists: true,
    worktreePath: wtRel,
    branch: ledger?.branch ?? selectedDoc?.data?.branch ?? null,
    dirtyCount,
    activeActor: activeActor && activeActor !== 'local-agent' ? activeActor : null,
    owner: selectedDoc?.data?.owner ?? null,
  }
}

const makePlanState = (overrides) => ({
  ok: true, ownerRole: 'coordinator', doc: null, taskId: null, planMode: null, masterPrd: null, sliceSummary: null,
  interruptedWorktree: { ...EMPTY_WT }, pendingDecisions: { found: false, total: 0, unresolved: [] },
  critique: { ...EMPTY_CRITIQUE }, reviewChoices: [], blockingReasons: [], ...overrides,
})

function resolvePlanPhase({ selectedDoc, relDoc, effTask, planOnly, pending, auditErrors, stopLossActive, continueShaUnchanged, rejectUnfixed, readiness, continueActive, lastRound, nextRound, excludedReviewers, masterPrdInfo, childSlices, allDocs, repoRoot, effMain, gitDir }) {
  const blockingReasons = []
  let reviewChoices = []
  const cmdPlan = (sub) => formatSkillCliCommand(effMain, 'plan', sub)
  const cmdFlow = (sub) => formatSkillCliCommand(effMain, 'flow', sub)
  if (pending.unresolved.length > 0) {
    blockingReasons.push('BLOCKED_PENDING_DECISIONS')
    return { phase: 'needs-clarification', ownerRole: 'human', blockingReasons, reviewChoices, nextAction: `还有 ${pending.unresolved.length} 条待拍板项未清空；向用户确认后写入 doc-plan clarify --by user。`, command: cmdPlan(`clarify --file "${relDoc}" --question "${pending.unresolved[0].text.slice(0, 60)}" --decision "已定：<结论>" --by user`) }
  }
  if (auditErrors.length > 0) {
    blockingReasons.push(auditErrors[0].code || 'AUDIT_FAILED')
    return { phase: 'needs-audit-fix', ownerRole: 'planner', blockingReasons, reviewChoices, nextAction: `文档自审未通过（${auditErrors[0].code}: ${auditErrors[0].message}）；请续聊或恢复 planner 修订后再审。`, command: cmdPlan(`audit --file "${relDoc}"`) }
  }
  if (selectedDoc.kind === 'todo') {
    return {
      phase: planOnly ? 'plan-only-handoff' : 'ready-for-impl',
      ownerRole: planOnly ? 'coordinator' : 'implementer',
      blockingReasons, reviewChoices,
      nextAction: planOnly ? 'Todo 自审通过：提交纯文档 PR 并同步 Master Issue 后停止。' : 'Todo 自审通过（Case 3 无需 Critique）：派发独立 implementer 进隔离 worktree 实施。',
      command: planOnly ? cmdFlow('next') : formatFlowStartCommand({ taskId: effTask ?? 'task', caseType: 3, todo: relDoc, repoRoot: effMain }),
    }
  }
  if (stopLossActive) {
    blockingReasons.push('STOP_LOSS_ESCALATE')
    return { phase: 'stop-loss', ownerRole: 'human', blockingReasons, reviewChoices, nextAction: `规划 Critique 触发第 ${lastRound?.round ?? 3} 轮停损熔断；须由人类决定 critique-override 或 critique-continue。`, command: cmdPlan(`critique-override --file "${relDoc}" --human-approved --reason "<维护者裁决原因>"`) }
  }
  if (continueShaUnchanged || rejectUnfixed) {
    blockingReasons.push(continueShaUnchanged ? 'HUMAN_REVISION_REQUESTED' : 'CRITIQUE_REJECTED')
    return {
      phase: 'needs-revision', ownerRole: 'planner', blockingReasons, reviewChoices,
      nextAction: continueShaUnchanged ? '收到人类修改意见：优先续聊既有 planner 修订后重跑 audit 并由新 critic 复核。' : `Round ${lastRound?.round ?? 1} 独立 Critique 退回：优先续聊既有 planner 修清 Must Fix 后重跑 audit。`,
      command: cmdPlan(`audit --file "${relDoc}"`),
    }
  }
  if (readiness.blocked || continueActive) {
    blockingReasons.push(readiness.basis || (continueActive ? 'HUMAN_REVISION_REQUESTED' : 'CRITIQUE_UNREADY'))
    return { phase: 'needs-critique', ownerRole: 'critic', blockingReasons, reviewChoices, nextAction: `请新建独立只读 critic 子代理（排除：${excludedReviewers.join(', ') || '作者'}）运行 critique-scope 给出 Round ${nextRound} 结论。`, command: cmdPlan(`critique-scope --file "${relDoc}" --round ${nextRound}`) }
  }
  if (!isPlanDocApproved(selectedDoc)) {
    reviewChoices = [
      { id: 'approve-impl', label: 'Approve（锁定并转入隔离实现）', command: cmdPlan(`approve --file "${relDoc}"`) },
      { id: 'approve-plan-only', label: 'Approve · Plan-Only（仅合入规划文档供团队认领）', command: `${cmdPlan(`approve --file "${relDoc}"`)} && ${cmdPlan(`next --file "${relDoc}" --plan-only --handoff`)}` },
      { id: 'dismiss-revise', label: 'Dismiss / 要求修改（退回 planner 续改）', command: cmdPlan(`critique-continue --file "${relDoc}" --reason "<具体修改意见>"`) },
      { id: 'keep-planning', label: 'Keep planning（继续澄清并写入 clarify）', command: cmdPlan(`clarify --file "${relDoc}" --question "<待核实项>" --decision "<已定：...>" --by user`) },
    ]
    return { phase: 'needs-human-review', ownerRole: 'human', blockingReasons, reviewChoices, nextAction: '规划内审与结构检查均已通过；请用户做最终拍板：Approve / Dismiss / Keep planning。', command: cmdPlan(`approve --file "${relDoc}"`) }
  }
  if (planOnly) {
    const graph = resolveLinkedPlanGraph({ repoRoot: selectedDoc.root || repoRoot, mainRoot: effMain, file: relDoc, doc: selectedDoc, allDocs })
    const unready = graph.nodes.filter((n) => {
      if (n.inert) return false
      if (!isPlanDocApproved(n)) return true
      if (n.kind !== 'prd' && n.kind !== 'spec') return false
      const { entry } = readPlanCritiqueEntrySync({ repoRoot: n.root || selectedDoc.root, mainRoot: effMain, gitDir, taskId: n.taskId ?? effTask, fmData: n.data, relDoc: n.rel })
      return resolveCritiqueReadiness({ rel: n.rel, kind: n.kind, docType: n.kind, text: n.text, data: n.data, ledgerEntry: entry }).blocked
    })
    if (unready.length > 0) {
      const targetNode = unready[0]
      blockingReasons.push('BLOCKED_PLAN_NOT_READY')
      return {
        phase: targetNode.kind === 'todo' ? 'needs-spec-approval' : 'needs-critique',
        ownerRole: targetNode.kind === 'todo' ? 'human' : 'critic',
        blockingReasons, reviewChoices,
        nextAction: `关联规划图仍有未就绪节点 ${targetNode.rel} (status=${targetNode.status})，须整图审批就绪后才可进入 Plan-Only。`,
        command: targetNode.kind === 'todo' ? cmdPlan(`approve --file "${targetNode.data?.related_spec ? targetNode.rel : relDoc}"`) : cmdPlan(`next --file "${targetNode.rel}" --plan-only --handoff`),
      }
    }
    return { phase: 'plan-only-handoff', ownerRole: 'coordinator', blockingReasons, reviewChoices, nextAction: '规划已批准（Plan-Only 团队异步交付）：合入规划文档 PR 并同步 Master Issue 后停下，等待其他成员认领 readySlices。', command: cmdFlow('next') }
  }
  return {
    phase: 'ready-for-impl', ownerRole: 'implementer', blockingReasons, reviewChoices,
    nextAction: selectedDoc.kind === 'prd' && masterPrdInfo && childSlices.length === 0 ? '总控 PRD 已就绪，请为下一切片创建 SPEC+Todo 或启动隔离实现。' : '规划已批准，移交独立 implementer 子代理在隔离 worktree 内开工实现。',
    command: formatFlowStartCommand({ taskId: effTask ?? 'task', caseType: selectedDoc.kind === 'todo' ? 3 : 4, spec: selectedDoc.kind === 'spec' ? relDoc : null, todo: selectedDoc.kind === 'todo' ? relDoc : null, repoRoot: effMain }),
  }
}

/** 评估当前仓库或指定规划文档/任务的单一确定性下一步状态（抗压缩、跨宿主通用）。 */
export async function evaluatePlanNextState({
  repoRoot = process.cwd(), mainRoot = repoRoot, gitDir = null, isGit = false,
  taskId = null, file = null, planOnly = false, ledger = null, auditDocFn = null,
} = {}) {
  const effMain = resolve(mainRoot || repoRoot)
  const resolvedTaskId = taskId ? sanitizeTaskId(taskId) : null
  const activeLedger = ledger ?? (resolvedTaskId ? readTaskLedger(effMain, resolvedTaskId) : null)
  const allDocs = indexPlanDocs({ repoRoot, mainRoot: effMain, taskId: resolvedTaskId, ledger: activeLedger, file, includeArchive: false, includeWorktrees: true, managedOnly: true })
  const explicitDoc = resolveExplicitDoc(repoRoot, effMain, file, allDocs)
  const { selectedDoc, masterPrd, childSlices } = selectTargetPlanningDoc({ explicitDoc, taskId: resolvedTaskId, ledger: activeLedger, allDocs })
  const preInit = readPreInitState(effMain, { taskId: resolvedTaskId, slug: selectedDoc?.data?.slug ?? null, branch: activeLedger?.branch ?? selectedDoc?.data?.branch ?? null, worktreePath: activeLedger?.worktreePath ?? (selectedDoc?.locationType === 'worktree' ? selectedDoc.root : null) })
  const concurrencyRadar = projectConcurrencyRadar(effMain, { currentTaskId: resolvedTaskId, currentWorkRoot: activeLedger?.worktreePath ? resolve(effMain, activeLedger.worktreePath) : repoRoot })
  const deliveryMode = planOnly ? 'plan-only' : 'impl'

  if (!selectedDoc) {
    return makePlanState({
      mainRoot: effMain,
      phase: 'needs-triage', deliveryMode, taskId: resolvedTaskId, preInit, concurrencyRadar,
      visualBrief: readVisualBriefSummaryLight(effMain, [preInit?.briefKey, resolvedTaskId, preInit?.topic]),
      contextBrief: buildContextBrief(repoRoot || effMain, { paths: preInit?.anchors ?? [], keywords: preInit?.topic ? [preInit.topic] : [], excludeFiles: ['AGENTS.md'] }),
      nextAction: '当前无在途规划文档；先跑 dev-explore 核清仓内复用，再执行 doc-plan.mjs triage 定档分流。',
      command: formatSkillCliCommand(effMain, 'plan', 'triage --summary "<需求描述>"'),
    })
  }

  const relDoc = selectedDoc.rel
  const effTask = resolvedTaskId ?? (selectedDoc.data?.task_id ? sanitizeTaskId(selectedDoc.data.task_id) : null)
  const docLedger = activeLedger ?? (effTask ? readTaskLedger(effMain, effTask) : null)
  const docPlanMode = resolveEffectivePlanMode({
    kind: selectedDoc.kind,
    tier: selectedDoc.data?.tier ?? null,
    caseType: selectedDoc.data?.case ?? selectedDoc.data?.case_type ?? null,
    doorType: selectedDoc.data?.door_type ?? null,
    multiSpec: selectedDoc.data?.multi_spec === true,
    adapter: resolveRepoAdapter(effMain),
    docText: selectedDoc.text,
  })
  const interruptedWorktree = await inspectWorktreeInterruption({ mainRoot: effMain, selectedDoc, taskId: effTask, ledger: docLedger })
  const docScopePaths = [...(Array.isArray(selectedDoc.data?.scope_files) ? selectedDoc.data.scope_files : []), ...extractDocPaths(selectedDoc.text), ...(preInit?.anchors ?? [])]
  const contextBrief = buildContextBrief(selectedDoc.root || repoRoot || effMain, { paths: docScopePaths, keywords: [effTask, selectedDoc.data?.title, preInit?.topic].filter(Boolean), excludeFiles: [relDoc, 'AGENTS.md'] })
  const masterPrdInfo = masterPrd ? { file: masterPrd.rel, status: masterPrd.status, approved: isPlanDocApproved(masterPrd) } : null
  const visualBrief = readVisualBriefSummaryLight(effMain, [docLedger?.briefKey, effTask, selectedDoc?.slug, preInit?.briefKey, masterPrd?.rel, relDoc])
  const sliceSummary = childSlices.length > 0 ? { totalSlices: childSlices.length, approvedSlices: childSlices.filter((s) => isPlanDocApproved(s)).length, pendingSlices: childSlices.filter((s) => !isPlanDocApproved(s)).map((s) => s.rel) } : null

  if (TERMINAL_DOC_STATUSES.has(selectedDoc.status) || relDoc.startsWith('docs/archive/')) {
    return makePlanState({
      mainRoot: effMain,
      phase: 'terminal-archived', deliveryMode, taskId: effTask, planMode: docPlanMode, masterPrd: masterPrdInfo, sliceSummary, interruptedWorktree, preInit, visualBrief, contextBrief, concurrencyRadar,
      doc: { file: relDoc, kind: selectedDoc.kind, status: selectedDoc.status, approved: isPlanDocApproved(selectedDoc), root: selectedDoc.root, locationType: selectedDoc.locationType },
      nextAction: `文档 ${relDoc} 已处于终态（status=${selectedDoc.status}），无需继续规划或开工；如需新需求请运行 flow next。`,
      command: formatSkillCliCommand(effMain, 'flow', 'next'),
    })
  }

  const pending = analyzePendingDecisions(selectedDoc.text)
  const { entry: critiqueEntry } = readPlanCritiqueEntrySync({ repoRoot: selectedDoc.root, mainRoot: effMain, gitDir, taskId: effTask, fmData: selectedDoc.data, relDoc })
  const rounds = parseCritiqueRounds(selectedDoc.data, selectedDoc.text, critiqueEntry)
  const lastRound = rounds.length > 0 ? rounds[rounds.length - 1] : null
  const nextRound = rounds.reduce((m, r) => Math.max(m, Number(r?.round) || 0), 0) + 1
  const excludedReviewers = collectExcludedReviewers(rounds, selectedDoc.data?.owner)
  const currentSha = critiqueTextFingerprint(selectedDoc.text)
  const readiness = resolveCritiqueReadiness({ rel: relDoc, kind: selectedDoc.kind, docType: selectedDoc.kind, text: selectedDoc.text, data: selectedDoc.data, ledgerEntry: critiqueEntry, repoRoot: selectedDoc.root })
  const auditErrors = ((typeof auditDocFn === 'function' ? auditDocFn({ repoRoot: selectedDoc.root, file: relDoc }) : null)?.errors ?? []).filter((e) => e.code !== 'BLOCKED_PENDING_DECISIONS')
  const continueActive = Boolean(critiqueEntry?.continued?.active)
  const continueFromSha = critiqueEntry?.continued?.fromSha ?? critiqueEntry?.continued?.sha ?? null
  const continueShaUnchanged = Boolean(continueActive && (!continueFromSha || continueFromSha === currentSha))
  const rejectUnfixed = Boolean(lastRound?.verdict === 'rejected' && (!lastRound.sha || lastRound.sha === currentSha))
  const stopLossActive = Boolean(lastRound?.stopLossTriggered && readiness.blocked && !continueActive)
  const reviewFindings = [
    ...(continueActive && critiqueEntry?.continued?.reason ? [`[用户修改意见] ${critiqueEntry.continued.reason}`] : []),
    ...(lastRound?.verdict === 'rejected' ? ((lastRound.findings ?? []).length > 0 ? lastRound.findings.map(String) : (lastRound.summary ? [lastRound.summary] : [])) : []),
  ]
  const routed = resolvePlanPhase({ selectedDoc, relDoc, effTask, planOnly, pending, auditErrors, stopLossActive, continueShaUnchanged, rejectUnfixed, readiness, continueActive, lastRound, nextRound, excludedReviewers, masterPrdInfo, childSlices, allDocs, repoRoot, effMain, gitDir })
  const docMut = evaluateMutability({ kind: selectedDoc.kind, status: selectedDoc.status, approved: isPlanDocApproved(selectedDoc), file: relDoc })
  const isCase4Spec = selectedDoc.kind === 'spec' || String(selectedDoc.data?.tier ?? '').trim().toLowerCase() === 'l3' || Number(selectedDoc.data?.case ?? selectedDoc.data?.case_type ?? 0) >= 4
  const entropySummary = isCase4Spec ? summarizeTargetEntropy(selectedDoc.root || repoRoot || effMain, docScopePaths, { cacheOnly: true, mainRoot: effMain, gitDir, isGit }) : null

  return makePlanState({
    mainRoot: effMain, ...routed, mutability: docMut.mutability, deliveryMode, taskId: effTask, planMode: docPlanMode,
    masterPrd: masterPrdInfo, sliceSummary, interruptedWorktree, pendingDecisions: pending, preInit, visualBrief, contextBrief, concurrencyRadar,
    principleLines: readAgentsPrincipleLines(effMain), ...(entropySummary ? { entropySummary } : {}),
    doc: { file: relDoc, kind: selectedDoc.kind, status: selectedDoc.status, approved: isPlanDocApproved(selectedDoc), mutability: docMut.mutability, root: selectedDoc.root, locationType: selectedDoc.locationType, sha: currentSha },
    critique: { round: rounds.length, nextRound, excludedReviewers, findings: reviewFindings, stopLossActive, continueActive, readiness },
  })
}

function buildRoleContract({ role, docFile, round, excludedReviewers = [], command = '', worktreePath = null, repoRoot = null }) {
  const wt = worktreePath ? `在隔离目录 ${worktreePath} 内执行：` : ''
  const planCmd = (sub) => formatSkillCliCommand(repoRoot, 'plan', sub)
  const map = {
    critic: ['critic', 'fresh-readonly-required', 'dev-plan', ['dev-plan'], ['严禁修改代码/文档或提交（严格只读）', `严禁复用作者或历史复核人（排除：${excludedReviewers.join(', ') || '作者'}）`, '严禁跳过 critique-scope 直接 critique-pass'], [`${wt}${planCmd(`critique-scope --file "${docFile}" --round ${round}`)}`, `${wt}${planCmd(`critique-pass --file "${docFile}" --reviewer <criticId> --round ${round} --summary "<复核结论>"`)}`]],
    planner: ['planner', 'resume-or-spawn', 'dev-plan', ['dev-plan'], ['严禁直接改业务源码或自行 approve', '严禁在主仓脏工作区落盘', 'interactive 模式禁代用户拍板'], [`${wt}先读 ${docFile} 与退回 Findings 逐条修订`, `${wt}${planCmd(`audit --file "${docFile}"`)}`]],
    implementer: ['implementer', 'resume-or-spawn', 'dev-flow', ['dev-edit', 'dev-flow'], ['严禁触碰主仓，须在隔离 impl worktree 实施', '严禁自审或自合 PR'], [command].filter(Boolean)],
    human: ['human', 'human-decision', 'dev-plan', ['dev-plan'], ['仅主协调者在待拍板归零后发起最终拍板'], [command].filter(Boolean)],
  }
  const [subagentRole, dispatchMode, sk, requiredSkills, mustNot, nextCommands] = map[role] ?? ['coordinator', 'coordinator-only', 'dev-plan', ['dev-plan'], ['主协调者只调度与验收，严禁代写源码或代提'], [command].filter(Boolean)]
  return { subagentRole, dispatchMode, requiredSkill: `.agents/skills/${sk}/SKILL.md`, requiredSkills, mustNot, nextCommands }
}

/** 构造规划态主 Agent 紧凑重锚载荷（防长上下文漂移，纯逻辑 Skill 名无路径硬编码）。 */
export function buildPlanReanchor({ state, repoRoot = state?.mainRoot ?? null } = {}) {
  const s = state ?? {}
  const role = s.ownerRole ?? 'coordinator'
  const rc = buildRoleContract({ role, docFile: s.doc?.file ?? '', round: s.critique?.nextRound ?? 1, excludedReviewers: s.critique?.excludedReviewers ?? [], command: s.command ?? '', repoRoot })
  const orientRole = role === 'critic' ? 'critique' : (role === 'implementer' ? 'implementer' : 'plan')
  return {
    guardrails: [
      '主 Agent 仅调度与验收，严禁直接代写业务源码或跳过独立 Critique 自行 approve。',
      '派发子代理只传极短锚点，由子代理首步拉取状态并按逻辑名加载 requiredSkills。',
      'Round 2+ Critique / Review 必须新建全新独立子代理，严禁复用历史上下文。',
    ],
    dispatchAnchor: {
      taskId: s.taskId ?? null, phase: s.phase ?? 'unknown', ownerRole: role, role: orientRole,
      docFile: s.doc?.file ?? null, worktreePath: s.interruptedWorktree?.worktreePath ?? null,
      requiredSkills: [...rc.requiredSkills],
      pullCommand: s.taskId
        ? formatSkillCliCommand(repoRoot, 'flow', `orient --task ${s.taskId} --role ${orientRole} --json`)
        : formatSkillCliCommand(repoRoot, 'plan', `next${s.doc?.file ? ` --file "${s.doc.file}"` : ''} --json`),
    },
  }
}

/** 组装抗压缩规划交接包（保留 `--handoff` 兼容，复用紧凑角色契约）。 */
export function buildPlanHandoff({ state, deliveryMode = state?.deliveryMode ?? 'impl' } = {}) {
  const s = state ?? {}
  const docFile = s.doc?.file ?? '(待通过 triage 确定)'
  const wt = s.interruptedWorktree ?? {}
  const role = s.ownerRole ?? 'coordinator'
  const rc = buildRoleContract({ role, docFile, round: s.critique?.nextRound ?? 1, excludedReviewers: s.critique?.excludedReviewers ?? [], command: s.command ?? '', worktreePath: wt.worktreePath ?? null, repoRoot: s.mainRoot ?? null })
  const principleLines = Array.isArray(s.principleLines) ? s.principleLines : (s.mainRoot ? readAgentsPrincipleLines(s.mainRoot) : [])
  const receiptTemplate = [
    '1. status: PASS | BLOCKED | NEEDS_REVISION',
    `2. artifact: ${docFile} (sha/worktree)`,
    '3. evidence: 实跑命令与关键输出摘要',
    '4. findings: 逐条 Must Fix / 风险清单（无则写 none）',
    '5. nextStep: 下一节点精确命令',
  ]
  const lines = [
    `## 规划态交接包（phase=${s.phase ?? 'unknown'} | owner=${role} | dispatch=${rc.dispatchMode} | mode=${deliveryMode}）`, '',
    `- **目标文档**：\`${docFile}\`${s.doc?.kind ? ` (${s.doc.kind}, status=${s.doc.status}, sha=${s.doc.sha ?? '-'})` : ''}`,
    `- **隔离工作位**：${wt.worktreePath ? `\`${wt.worktreePath}\` (branch=${wt.branch ?? '-'}, dirty=${wt.dirtyCount})` : '尚未建隔离 worktree'}`,
    `- **必读 Skill**：\`${rc.requiredSkills.join(', ')}\`（\`${rc.requiredSkill}\`）`,
  ]
  if (s.masterPrd) lines.push(`- **总控 PRD**：\`${s.masterPrd.file}\` (status=${s.masterPrd.status})${s.sliceSummary ? ` | 切片 ${s.sliceSummary.approvedSlices}/${s.sliceSummary.totalSlices}` : ''}`)
  if (s.visualBrief) lines.push(`- **Living Visual Brief**：\`${s.visualBrief.briefKey}\` (state=${s.visualBrief.confirmedState}, prototypes=${s.visualBrief.prototypeCount}${s.visualBrief.selectedPrototypeId ? `, selected=${s.visualBrief.selectedPrototypeId}` : ''}) -> ${s.visualBrief.htmlUri}`)
  if (principleLines.length > 0) lines.push('', '### 高维原则锚点', ...principleLines.slice(0, 4).map((p) => `- ${p}`))
  if (s.entropySummary && (s.entropySummary.factsLines?.length > 0 || Object.keys(s.entropySummary.coordsByFile ?? {}).length > 0)) {
    lines.push('', '### Case 4 目标结构降熵坐标', ...Object.entries(s.entropySummary.coordsByFile ?? {}).slice(0, 5).map(([f, c]) => `- ${f}: [lines=${c[0]}, churn=${c[1]}, fanIn=${c[2]}, scc=${c[3]}]`), ...(s.entropySummary.factsLines ?? []).map((fl) => `- ${fl}`))
  }
  if (s.preInit) {
    lines.push('', '### 预初始化讨论缓冲', ...(s.preInit.topic ? [`- 主题：${s.preInit.topic}`] : []), ...(s.preInit.decisions?.length ? [`- 已定结论：${s.preInit.decisions.join('；')}`] : []), ...(s.preInit.deadEnds?.length ? [`- 已证伪死路：${s.preInit.deadEnds.join('；')}`] : []), ...(s.preInit.exclusions?.length ? [`- 明确不做：${s.preInit.exclusions.join('；')}`] : []), ...(s.preInit.anchors?.length ? [`- 锚点：${s.preInit.anchors.join('、')}`] : []), ...(s.preInit.openQuestions?.length ? [`- 待拍板：${s.preInit.openQuestions.join('；')}`] : []))
  }
  const radarLines = formatConcurrencyRadarLines(s.concurrencyRadar)
  if (radarLines.length > 0) lines.push('', '### 兄弟会话并发雷达', ...radarLines)
  if (s.pendingDecisions?.unresolved?.length > 0) lines.push('', '### 未清空待拍板问题', ...s.pendingDecisions.unresolved.slice(0, 6).map((u) => `- L${u.line}: ${u.text}`))
  if (s.critique?.findings?.length > 0) lines.push('', '### 本轮须闭环修改意见 / 退回 Findings', ...s.critique.findings.map((f) => `- ${f}`))
  const briefLines = formatContextBriefLines(s.contextBrief)
  if (briefLines.length > 0) lines.push('', ...briefLines)
  if (s.reviewChoices?.length > 0) lines.push('', '### 人类最终拍板三态出口', ...s.reviewChoices.map((ch) => `- **${ch.label}**：\`${ch.command}\``))
  lines.push('', '### 角色红线（Must Not）', ...rc.mustNot.map((m) => `- ${m}`), '', '### 调度与断点约束')
  if (role === 'planner' || role === 'implementer') {
    lines.push(`- **写手续聊优先**：优先向当前仍活跃或休眠的原 \`${role}\` 子代理直接发送更新指令；若原会话已结束，再新建同角色子代理续作。`)
    if (wt.exists && wt.dirtyCount > 0) lines.push(`- **中断恢复红线**：工作树 \`${wt.worktreePath}\` 留有 ${wt.dirtyCount} 处半成品改动（原认领者：${wt.activeActor ?? '未知'}），严禁主 Agent 代写/代提，须唤醒或新派同角色子代理带 \`--takeover\` 接手。`)
  } else if (role === 'critic') {
    lines.push(`- **复审强制换新**：必须新建全新独立只读 critic 子代理（排除：${(s.critique?.excludedReviewers ?? []).join(', ') || '作者'}）。`)
  } else if (role === 'human') {
    lines.push('- **禁代拍**：仅主 Agent 在 `pendingDecisions` 归零后向用户发起最终三态确认。')
  }
  if (deliveryMode === 'plan-only' || s.phase === 'plan-only-handoff') lines.push('- **Plan-Only 团队交付**：仅合入纯规划文档 PR 并同步 Master Issue 后停下，等待其他成员认领 `readySlices`。')
  lines.push('', '### 可执行命令链', ...rc.nextCommands.map((c) => `- \`${c}\``), '', '### 5 字段回执模板', ...receiptTemplate.map((r) => `- ${r}`), '', `- **下一步命令**：\`${s.command ?? ''}\``)

  return {
    fields: {
      phase: s.phase, ownerRole: role, subagentRole: rc.subagentRole, dispatchMode: rc.dispatchMode,
      requiredSkill: rc.requiredSkill, requiredSkills: rc.requiredSkills, mustNot: rc.mustNot, nextCommands: rc.nextCommands,
      receiptTemplate, principleLines, ...(s.entropySummary ? { entropySummary: s.entropySummary } : {}),
      deliveryMode, taskId: s.taskId ?? null, docFile: s.doc?.file ?? null, worktreePath: wt.worktreePath ?? null,
      interruptedDirtyCount: wt.dirtyCount ?? 0, masterPrd: s.masterPrd?.file ?? null,
      excludedReviewers: s.critique?.excludedReviewers ?? [], findingsCount: s.critique?.findings?.length ?? 0,
      pendingCount: s.pendingDecisions?.unresolved?.length ?? 0, visualBrief: s.visualBrief ?? null, command: s.command ?? null,
    },
    prompt: `${lines.join('\n')}\n`,
  }
}
