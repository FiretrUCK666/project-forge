/**
 * session-orient.mjs —— 冷启动全景、拉取式实时定向 (`flow orient`)、确定性跑偏回弹与终检旁路审计单源模块。
 */

import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { degradeSkillCommands, getSkillFallbacks, resolveAvailableSkills } from './cli.mjs'
import { formatConcurrencyRadarLines, projectConcurrencyRadar } from './concurrency-radar.mjs'
import { buildContextBrief, formatContextBriefLines } from './context-brief.mjs'
import { discoverContextDocs } from './doc-locator.mjs'
import { parseDocFrontmatter } from './docs.mjs'
import { EXIT } from './exit-codes.mjs'
import { posixPath, readTextSafe } from './git.mjs'
import { readGitConfigFast, resolveGitDirFast } from './git-fast.mjs'
import { normalizeOrientRole, ROLE_BOUNDARY } from './handoff-package.mjs'
import { listTaskLedgers } from './ledger.mjs'
import { listLocalIssues } from './local-issues.mjs'
import { scanLines } from './markdown-scan.mjs'
import { detectGitModeMarkers } from './platform.mjs'
import { APPROVED_STATUS_BY_KIND, listPlanDocsSummary } from './plan-index.mjs'
import { readAgentsPrincipleLines } from './profile.mjs'
import { readAllActiveTopics, readPreInitState } from './session-state.mjs'
import { formatFlowStartCommand } from './workflow-helpers.mjs'

function stripSkillToLogicalName(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return 'dev-flow'
  const m = /(?:^|[/\\])(dev-[a-z0-9-]+)(?:[/\\]SKILL\.md)?$/i.exec(s)
  if (m) return m[1].toLowerCase()
  const clean = s.replace(/^.*[/\\]/, '').replace(/\.md$/i, '').trim()
  return clean && !/[/\\.]/.test(clean) ? clean : 'dev-flow'
}

/** 按当前角色与状态纯函数推导逻辑 Skill 名数组（零路径硬编码）。 */
export function resolveRequiredSkills({ role = 'implementer', needsVerifyTools = false } = {}) {
  const canon = normalizeOrientRole(role)
  const base = canon === 'implementer' ? ['dev-edit', 'dev-flow']
    : canon === 'reviewer' ? ['dev-review']
    : canon === 'critique' ? ['dev-plan']
    : canon === 'plan' ? ['dev-plan']
    : canon === 'explore' ? ['dev-explore']
    : ['dev-flow']
  const out = [...base]
  if (needsVerifyTools && (canon === 'implementer' || canon === 'reviewer') && !out.includes('dev-verify-tools')) {
    out.push('dev-verify-tools')
  }
  return out
}

/** 统一确定性跑偏回弹构造器：1 行根因 + 1 行恢复命令 + 纯逻辑名 requiredSkill（严禁路径）。 */
export function formatDriftRecoveryError({ code = 'BLOCKED_DRIFT', rootCause = '', recoveryCmd = '', requiredSkill = 'dev-flow', exitCode = EXIT.PRECONDITION, extra = null } = {}) {
  const skill = stripSkillToLogicalName(requiredSkill)
  const cause = String(rootCause || code).replace(/\s+/g, ' ').trim()
  const cmd = String(recoveryCmd || 'node ".agents/skills/dev-flow/scripts/flow.mjs" next').replace(/\s+/g, ' ').trim()
  return {
    ok: false,
    blocked: true,
    code,
    rootCause: cause,
    recoveryCmd: cmd,
    requiredSkill: skill,
    exitCode,
    ...(extra && typeof extra === 'object' ? extra : {}),
    text: `${code}: ${cause}\n恢复命令: ${cmd}\n必读 Skill（逻辑名）: ${skill}\n`,
  }
}

/** 构造主 Agent 紧凑重锚块（供 `flow next` 注入，防长上下文漂移，纯逻辑名无路径）。 */
export function buildMainAgentReanchor({ phase = 'idle', ownerRole = 'coordinator', taskId = null, worktreePath = null, role = null, targetPaths = [], targetDocs = [] } = {}) {
  const canon = normalizeOrientRole(role ?? ownerRole) ?? (phase === 'needs-review' ? 'reviewer' : (phase === 'planning' ? 'plan' : 'implementer'))
  const requiredSkills = resolveRequiredSkills({ role: canon })
  const pullCommand = taskId
    ? `node ".agents/skills/dev-flow/scripts/flow.mjs" orient --task ${taskId} --role ${canon} --json`
    : 'node ".agents/skills/dev-flow/scripts/flow.mjs" next --json'
  return {
    guardrails: [
      '主 Agent 只调度与验收，严禁直接改业务源码、代提或代合。',
      '派发子代理只带极短锚点，由子代理首步拉取 orient 并按逻辑名加载 requiredSkills。',
      '审查与 Critique Round 2+ 强制新建独立子代理，严禁复用历史上下文。',
    ],
    dispatchAnchor: {
      taskId,
      phase,
      ownerRole,
      role: canon,
      worktreePath,
      requiredSkills,
      pullCommand,
      ...(targetDocs.length > 0 ? { targetDocs } : {}),
      ...(targetPaths.length > 0 ? { targetPaths } : {}),
    },
  }
}

/** 拉取式 `flow orient` 纯函数投影：实时从 Git + 账本 + receipts + 风险轴计算最小必需定向载荷。 */
export function buildTaskOrientation({
  mainRoot,
  taskId = null,
  ledger = null,
  role = 'implementer',
  profile = null,
  policy = null,
  evidence = null,
  evidenceValidation = null,
  changedFiles = [],
  headSha = null,
  baseSha = null,
  dirty = 0,
  contextBrief = null,
} = {}) {
  const canon = normalizeOrientRole(role)
  if (!canon) return null
  const boundary = ROLE_BOUNDARY[canon] ?? ROLE_BOUNDARY.default
  const effTask = taskId ?? ledger?.taskId ?? null
  const riskAxes = {
    riskTier: policy?.riskTier ?? 'medium',
    faultInjectionRequired: Boolean(policy?.faultInjectionRequired),
    visualCheckRequired: Boolean(policy?.visualCheckRequired),
    independentReviewRequired: policy?.independentReviewRequired !== false,
    outerLowRiskDocEligible: Boolean(policy?.outerLowRiskDocEligible),
  }
  const staleReceipts = []
  if (evidence?.headSha && headSha && evidence.headSha !== headSha) staleReceipts.push('evidence')
  if (ledger?.verifiedHead && headSha && ledger.verifiedHead !== headSha) staleReceipts.push('verifiedHead')
  if (ledger?.reviewPassedHead && headSha && ledger.reviewPassedHead !== headSha) staleReceipts.push('reviewPassedHead')

  const evidenceFresh = Boolean(evidence && (!headSha || evidence.headSha === headSha) && evidenceValidation?.ok !== false)
  const reviewFresh = Boolean(ledger?.reviewPassed && headSha && ledger.reviewPassedHead === headSha)
  const requiredSkills = resolveRequiredSkills({ role: canon, needsVerifyTools: Boolean(contextBrief?.featureMap?.entries?.length > 0) })
  const conditionalGuidance = {
    faultInjection: riskAxes.faultInjectionRequired && (canon === 'reviewer' || canon === 'implementer')
      ? `命中高风险路径：须执行故障注入验证（review-pack check-fault --phase fail --task ${effTask ?? '<id>'} --cmd "<验证命令>" --json）。`
      : null,
    visualCheck: riskAxes.visualCheckRequired
      ? `命中前端/UI 路径：须执行真实渲染与浅深色截图核验（verify --visual-evidence "<摘要>" --visual-checked）。`
      : null,
  }
  const targetDocs = [ledger?.specFile, ledger?.todoFile, ledger?.prdFile, existsSync(join(mainRoot, 'docs/TDD.md')) ? 'docs/TDD.md' : null].filter(Boolean)
  const targetPaths = [...new Set([...(Array.isArray(ledger?.files) ? ledger.files : []), ...changedFiles])].slice(0, 20)
  const legalNextActions = []

  if (canon === 'explore') {
    legalNextActions.push({ action: '只读定位目标文档与符号入口（有 shell 可用 doc-locate/repo-map，无 shell 直接只读检索）', command: `node ".agents/skills/dev-explore/scripts/doc-locate.mjs" --list` })
  } else if (canon === 'implementer') {
    if (dirty > 0 || !evidenceFresh || staleReceipts.includes('evidence')) {
      legalNextActions.push({ action: '运行词法门禁自检', command: 'node ".agents/skills/dev-edit/scripts/edit-gate.mjs" --changed --final --json' })
      legalNextActions.push({ action: '重新跑全量/门禁实证并绑定当前 HEAD', command: `node ".agents/skills/dev-flow/scripts/flow.mjs" verify --task ${effTask ?? '<id>'} --mode full --json` })
    } else if (ledger?.lastSubmittedHead !== headSha) {
      legalNextActions.push({ action: '当前 HEAD 实证新鲜，提交独立审查', command: `node ".agents/skills/dev-flow/scripts/flow.mjs" submit --task ${effTask ?? '<id>'} --agent <implId> --json` })
    } else {
      legalNextActions.push({ action: '当前 HEAD 已提审，等待独立审查结果或按 flow status 跟进', command: `node ".agents/skills/dev-flow/scripts/flow.mjs" status --task ${effTask ?? '<id>'} --json` })
    }
  } else if (canon === 'reviewer') {
    legalNextActions.push({ action: '先运行实证核验（严禁未核先看 diff）', command: `node ".agents/skills/dev-review/scripts/review-pack.mjs" check-empirical --task ${effTask ?? '<id>'} --json` })
    if (riskAxes.faultInjectionRequired) {
      legalNextActions.push({ action: '高风险路径须完成故障注入检查', command: `node ".agents/skills/dev-review/scripts/review-pack.mjs" check-fault --phase fail --task ${effTask ?? '<id>'} --cmd "<验证命令>" --json` })
    }
    legalNextActions.push({ action: '拉取审查数据包并记录结论', command: `node ".agents/skills/dev-review/scripts/review-pack.mjs" --task ${effTask ?? '<id>'} --include-diff --json` })
    if (reviewFresh) {
      legalNextActions.push({ action: '当前 HEAD 审查已通过，可执行合并', command: `node ".agents/skills/dev-flow/scripts/flow.mjs" merge --task ${effTask ?? '<id>'} --reviewer-id <revId> --json` })
    }
  } else if (canon === 'critique') {
    const doc = ledger?.specFile ?? ledger?.prdFile ?? '<spec>'
    legalNextActions.push({ action: '只读拉取规划内审范围并提交独立结论', command: `node ".agents/skills/dev-plan/scripts/doc-plan.mjs" critique-scope --file "${doc}" --json` })
  } else {
    const doc = ledger?.specFile ?? ledger?.todoFile ?? ledger?.prdFile ?? null
    legalNextActions.push({ action: '核查规划文档自检与下一步状态', command: doc ? `node ".agents/skills/dev-plan/scripts/doc-plan.mjs" audit --file "${doc}" --json` : 'node ".agents/skills/dev-plan/scripts/doc-plan.mjs" next --json' })
  }

  const lines = [
    `# flow orient (${canon}${effTask ? ` | task=${effTask}` : ''})`,
    `- 必读 Skill（逻辑名）: ${requiredSkills.join(', ')}`,
    `- 角色边界: ${boundary.label} — ${boundary.scope}`,
    `- 实时状态: head=${headSha ? headSha.slice(0, 7) : '-'} | dirty=${dirty} | risk=${riskAxes.riskTier} | stale=[${staleReceipts.join(', ') || 'none'}]`,
    ...(conditionalGuidance.faultInjection ? [`- 故障注入指引: ${conditionalGuidance.faultInjection}`] : []),
    ...(conditionalGuidance.visualCheck ? [`- 视觉核验指引: ${conditionalGuidance.visualCheck}`] : []),
    '- 合法下一步:',
    ...legalNextActions.map((a) => `  - ${a.action}: \`${a.command}\``),
  ]

  return {
    ok: true,
    taskId: effTask,
    role: canon,
    shellMode: canon === 'explore' ? 'optional-readonly' : 'shell-enabled',
    requiredSkills,
    roleBoundary: { label: boundary.label, scope: boundary.scope, mustNot: [...boundary.mustNot], report: boundary.report },
    worktreePath: canon === 'reviewer' ? (ledger?.reviewWorktreePath ?? (effTask ? `.worktrees/review-${effTask}` : null)) : (ledger?.worktreePath ?? null),
    branch: ledger?.branch ?? null,
    headSha,
    baseSha,
    dirty,
    riskAxes,
    conditionalGuidance,
    staleReceipts,
    receipts: {
      evidenceHead: evidence?.headSha ?? null,
      evidenceFresh,
      fastPathKind: evidence?.fastPathKind ?? null,
      reviewPassedHead: ledger?.reviewPassedHead ?? null,
      reviewFresh,
    },
    targetDocs,
    targetPaths,
    commands: profile ? { quick: profile.quickTest ?? null, smoke: profile.smokeVerify ?? null, full: profile.fullTest ?? null, mergeGate: profile.mergeGate ?? null } : null,
    legalNextActions,
    text: `${lines.join('\n')}\n`,
  }
}

/** 终检旁路审计：显性暴露绕过 flow 的未批准 SPEC、未勾选/未归档 Todo 与缺失审查回执的已合入记录。 */
export function runBypassAudit(mainRoot, { taskId = null, includeCleaned = false } = {}) {
  const findings = []
  const scanDir = (dirRel, kind) => {
    const absDir = join(mainRoot, dirRel)
    if (!existsSync(absDir)) return
    let names = []
    try { names = readdirSync(absDir).filter((n) => n.endsWith('.md')).sort() } catch { return }
    for (const name of names) {
      const rel = posixPath(join(dirRel, name))
      const text = readTextSafe(join(absDir, name)) ?? ''
      if (!/^---\r?\n/.test(text)) continue
      const fm = parseDocFrontmatter(text)?.data ?? {}
      const status = String(fm.status ?? '').trim().toLowerCase()
      const docTask = fm.task_id ? String(fm.task_id).trim() : null
      if (taskId && docTask && docTask !== taskId && !rel.includes(taskId)) continue
      if (status === 'superseded' || status === 'dropped') continue
      if (kind === 'spec' && (status === 'implemented' || status === 'done' || fm.implemented === true)) {
        const approvedOk = fm.approved === true || String(fm.approved).toLowerCase() === 'true'
        const critiqueOk = /^(?:passed|skipped|override)\b/i.test(String(fm.plan_critique ?? '').trim())
        if (!approvedOk || !critiqueOk) {
          findings.push({ code: 'BYPASS_UNAPPROVED_SPEC', file: rel, taskId: docTask, detail: `SPEC 已标 ${status} 但 approved=${String(fm.approved ?? false)} / plan_critique=${String(fm.plan_critique ?? 'none')}` })
        }
      }
      if (kind === 'todo') {
        if (status === 'done' || status === 'archived') {
          let unchecked = 0
          for (const info of scanLines(text.replace(/\r\n/g, '\n'))) {
            if (info.inFence) continue
            if (/^\s*-\s+\[\s\]\s+/.test(info.line) && !/waived|豁免/i.test(info.line)) unchecked += 1
          }
          if (unchecked > 0) {
            findings.push({ code: 'BYPASS_UNCHECKED_TODO', file: rel, taskId: docTask, detail: `Todo 已标 ${status} 但仍有 ${unchecked} 条未勾选` })
          }
          if (!rel.startsWith('docs/archive/')) {
            findings.push({ code: 'BYPASS_UNARCHIVED_TODO', file: rel, taskId: docTask, detail: `Todo 已标 ${status} 但仍滞留 ${rel}` })
          }
        }
      }
    }
  }
  scanDir('docs/specs', 'spec')
  scanDir('docs/archive/specs', 'spec')
  scanDir('docs/todo', 'todo')
  scanDir('docs/archive/todo', 'todo')

  let ledgers = []
  try { ledgers = listTaskLedgers(mainRoot, { includeTerminal: true }) ?? [] } catch { ledgers = [] }
  for (const t of ledgers) {
    if (taskId && t.taskId !== taskId) continue
    const isMerged = t.status === 'merged' || (includeCleaned && Boolean(t.mergedAt))
    if (!isMerged) continue
    if (t.todoFile && !posixPath(t.todoFile).startsWith('docs/archive/') && existsSync(join(mainRoot, t.todoFile))) {
      findings.push({ code: 'BYPASS_UNARCHIVED_TODO', file: posixPath(t.todoFile), taskId: t.taskId, detail: `任务 ${t.taskId} 已合入但 Todo 仍未归档` })
    }
    const caseType = Number(t.caseType ?? 2)
    const needsReview = caseType >= 2 && !t.planBootstrap && !t.singleSessionHumanMerge && !(t.policy?.riskTier === 'low' && t.policy?.independentReviewRequired === false)
    const hasPassRound = Array.isArray(t.rounds) && t.rounds.some((r) => String(r?.verdict ?? '').toLowerCase() === 'pass')
    if (needsReview && (!t.reviewPassed || !hasPassRound)) {
      findings.push({ code: 'BYPASS_MISSING_REVIEW_RECEIPT', file: null, taskId: t.taskId, detail: `任务 ${t.taskId} 已合入但缺少有效独立审查通过回执` })
    }
  }
  return { ok: findings.length === 0, count: findings.length, findings }
}

function docBlockersOf(doc, kind) {
  const out = []
  const status = String(doc.status ?? '').toLowerCase()
  if (kind === 'prd' && !APPROVED_STATUS_BY_KIND.prd.has(status) && status !== 'dropped' && status !== 'superseded') {
    out.push('未批准（state=draft，需 critique-pass 后 approve）')
  }
  if (kind === 'spec' && !APPROVED_STATUS_BY_KIND.spec.has(status) && status !== 'superseded' && status !== 'dropped') {
    out.push('未批准（state=draft，需 critique-pass 后 approve）')
  }
  if (kind === 'todo' && ['draft', 'pending'].includes(status)) out.push('未启动（Todo 仍是 draft/pending）')
  if (Number(doc.totalChecks ?? 0) > 0 && Number(doc.doneChecks ?? 0) < Number(doc.totalChecks ?? 0) && ['implemented', 'done', 'archived'].includes(status)) {
    out.push(`勾选未完成（${doc.doneChecks}/${doc.totalChecks}）却已标 ${status}`)
  }
  return out
}

function summarize(kind, doc) {
  const checks = Number(doc.totalChecks ?? 0) > 0 ? `${doc.doneChecks}/${doc.totalChecks} 条已勾` : '无勾选项'
  return {
    kind, file: doc.file, title: String(doc.title ?? '').replace(/^[^：:]*[：:]\s*/, ''),
    status: doc.status ?? null, issue: doc.issue ?? null, checks, blockedBy: docBlockersOf(doc, kind),
  }
}

function collectCoordinatorRehydration(mainRoot, { activeTask = null, selectedPaths = [], selectedKeywords = [], retroHint = null, concurrencyRadar = null, listed = null, profile = null } = {}) {
  const planSummary = listed ?? listPlanDocsSummary(mainRoot, { includeWorktrees: true, includeArchive: false })
  const activeTopics = readAllActiveTopics(mainRoot)
  const preInit = activeTopics[0] ?? readPreInitState(mainRoot)
  const taskPaths = [...(Array.isArray(activeTask?.files) ? activeTask.files : []), ...(Array.isArray(activeTask?.scopeFiles) ? activeTask.scopeFiles : []), activeTask?.specFile, activeTask?.todoFile, activeTask?.prdFile].filter(Boolean)
  const mergedAnchors = [...new Set([...activeTopics.flatMap((t) => t.anchors ?? []), ...(preInit?.anchors ?? []), ...taskPaths, ...(Array.isArray(selectedPaths) ? selectedPaths.filter(Boolean) : [])])]
  const mergedKeywords = [...new Set([...activeTopics.map((t) => t.topic).filter(Boolean), ...(preInit?.topic ? [preInit.topic] : []), activeTask?.taskId, activeTask?.slug, ...(Array.isArray(selectedKeywords) ? selectedKeywords.filter(Boolean) : [])].filter(Boolean))]
  const contextBrief = buildContextBrief(mainRoot, { paths: mergedAnchors, keywords: mergedKeywords, excludeFiles: ['AGENTS.md'], ...(profile ? { profile } : {}) })
  const principleLines = readAgentsPrincipleLines(mainRoot)
  const radar = concurrencyRadar ?? projectConcurrencyRadar(mainRoot, {
    currentTaskId: activeTask?.taskId ?? null,
    currentWorkRoot: activeTask?.worktreePath ? join(mainRoot, activeTask.worktreePath) : mainRoot,
    currentFiles: Array.isArray(selectedPaths) ? selectedPaths : [],
    baseBranch: activeTask?.baseBranch ?? null,
    baseSha: activeTask?.baseSha ?? null,
  })
  const prdSummaries = (planSummary.prds ?? []).map((d) => summarize('prd', d))
  const specSummaries = (planSummary.specs ?? []).map((d) => summarize('spec', d))
  const todoSummaries = (planSummary.todos ?? []).map((d) => summarize('todo', d))
  const stuck = [...prdSummaries, ...specSummaries, ...todoSummaries].flatMap((d) => d.blockedBy.map((why) => ({ file: d.file, why })))
  const remediationTodos = (planSummary.todos ?? []).filter((d) => {
    if (typeof d.hasRetroSource === 'boolean') return d.hasRetroSource
    return /^source:\s*retro\b/mi.test(readTextSafe(join(mainRoot, d.file)) ?? '') || /retro/i.test(d.file)
  }).map((d) => d.file)

  return {
    rehydration: { principleLines, activeTopics, preInit, contextBrief, concurrencyRadar: radar, stuck, retroHint: retroHint ?? null, remediationTodos },
    docSummaries: { tdd: planSummary.tdd ? summarize('tdd', planSummary.tdd) : null, prd: prdSummaries, specs: specSummaries, todos: todoSummaries },
  }
}

export function buildCoordinatorRehydration(mainRoot, opts = {}) {
  return collectCoordinatorRehydration(mainRoot, opts).rehydration
}

function buildRehydrationLines(rehydration, { includeStuck = true, includeRadar = true } = {}) {
  if (!rehydration) return []
  const lines = []
  const topics = Array.isArray(rehydration.activeTopics) && rehydration.activeTopics.length > 0 ? rehydration.activeTopics : (rehydration.preInit ? [rehydration.preInit] : [])
  if (topics.length > 0) {
    lines.push('## 预初始化讨论缓冲（Working Brief）', '')
    for (const t of topics) {
      const label = t.topic || t.topicId || 'default'
      lines.push(`### 主题：${label} (\`${t.topicId || label}\`)`)
      const factEntries = Object.entries(t.facts ?? {})
      if (factEntries.length > 0) lines.push(`- 已定事实（${factEntries.length}）：${factEntries.map(([k, v]) => `${k}=${v}`).join('；')}`)
      if ((t.decisions ?? []).length > 0) lines.push(`- 已定结论（${t.decisions.length}）：${t.decisions.join('；')}`)
      if ((t.deadEnds ?? []).length > 0) lines.push(`- 已证伪死路（${t.deadEnds.length}）：${t.deadEnds.join('；')}`)
      const nonGoals = t.nonGoals ?? t.exclusions ?? []
      if (nonGoals.length > 0) lines.push(`- 明确不做（${nonGoals.length}）：${nonGoals.join('；')}`)
      if ((t.anchors ?? []).length > 0) lines.push(`- 技术锚点（${t.anchors.length}）：${t.anchors.join('、')}`)
      const openItems = Array.isArray(t.open) && t.open.length > 0 ? t.open.map((o) => `${o.id ? `${o.id} ` : ''}[${o.status || 'open'}] ${o.text}`) : (t.openQuestions ?? [])
      if (openItems.length > 0) lines.push(`- 待拍板问题（${openItems.length}）：${openItems.join('；')}`)
      lines.push('')
    }
  }
  if ((rehydration.principleLines ?? []).length > 0) lines.push('## 高维原则锚点', '', ...rehydration.principleLines, '')
  if (includeRadar) {
    const radarLines = formatConcurrencyRadarLines(rehydration.concurrencyRadar)
    if (radarLines.length > 0) lines.push('## 兄弟会话并发雷达', '', ...radarLines, '')
  }
  const briefLines = formatContextBriefLines(rehydration.contextBrief)
  if (briefLines.length > 0) lines.push(...briefLines, '')
  if (includeStuck && (rehydration.stuck ?? []).length > 0) lines.push('## 规划文档卡点', '', ...rehydration.stuck.map((s) => `- \`${s.file}\`：${s.why}`), '')
  if (rehydration.retroHint || (rehydration.remediationTodos ?? []).length > 0) {
    lines.push('## 待消化治理提醒', '')
    if (rehydration.retroHint?.message) lines.push(`- ${rehydration.retroHint.message}${rehydration.retroHint.command ? `（命令：\`${rehydration.retroHint.command}\`）` : ''}`)
    for (const f of rehydration.remediationTodos ?? []) lines.push(`- 待闭环复盘 Todo：\`${f}\``)
    lines.push('')
  }
  return lines
}

export function formatCoordinatorRehydrationBlock(rehydration, mainRoot, opts = {}) {
  const lines = buildRehydrationLines(rehydration, opts)
  return lines.length === 0 ? '' : `${degradeOrientationLines(lines, mainRoot).join('\n').trimEnd()}\n`
}

/** 生成冷启动全景（只读扫描规划文档、账本与本地工单，不猜进度）。 */
export function buildSessionOrientation(mainRoot, { retroHint = null } = {}) {
  const listed = listPlanDocsSummary(mainRoot, { includeWorktrees: true, includeArchive: false })
  const { rehydration, docSummaries } = collectCoordinatorRehydration(mainRoot, { listed, retroHint })
  const { activeTopics, preInit, contextBrief, principleLines, concurrencyRadar, stuck, remediationTodos } = rehydration
  let contextDocs = { architecture: null, subAgents: [], headlessDocs: [], contextIndex: [], docLocateHints: [] }
  try { contextDocs = discoverContextDocs(mainRoot) } catch { /* ignore */ }
  const docs = { tdd: docSummaries.tdd, architecture: contextDocs.architecture, subAgents: contextDocs.subAgents, headlessDocs: contextDocs.headlessDocs, prd: docSummaries.prd, specs: docSummaries.specs, todos: docSummaries.todos }

  let tasks = []
  try {
    tasks = (listTaskLedgers(mainRoot, { includeTerminal: false }) ?? []).map((t) => ({
      taskId: t.taskId ?? null, status: t.status ?? null, branch: t.branch ?? null,
      worktreePath: t.worktreePath ?? null, specFile: t.specFile ?? null, todoFile: t.todoFile ?? null,
    }))
  } catch { tasks = [] }

  let openLocalIssues = []
  let pendingLocalMigration = false
  let isLocalOnlyRepo = true
  try {
    const fastGitDir = resolveGitDirFast(mainRoot)
    openLocalIssues = listLocalIssues({ mainRoot, gitDir: fastGitDir, state: 'open' }).issues ?? []
    if (fastGitDir) {
      const cfg = readGitConfigFast(fastGitDir, { systemMap: false })
      const hasRemote = Boolean(cfg?.remoteText && cfg.remoteText.trim().length > 0)
      const markers = detectGitModeMarkers(fastGitDir, { hasRemote })
      isLocalOnlyRepo = !hasRemote || Boolean(markers.localMode)
      if (openLocalIssues.length > 0) pendingLocalMigration = hasRemote && !markers.localMode
    }
  } catch { openLocalIssues = [] }

  const nextSteps = []
  const unapprovedPrd = docs.prd.filter((d) => d.blockedBy.some((b) => b.includes('未批准')))
  const unapprovedSpec = docs.specs.filter((d) => d.blockedBy.some((b) => b.includes('未批准')))
  const openTodo = docs.todos.filter((d) => !['done', 'archived', 'dropped'].includes(String(d.status ?? '').toLowerCase()))
  if (unapprovedPrd.length > 0) nextSteps.push({ action: `先把 ${unapprovedPrd.length} 份 PRD 走完独立 Critique 并 approve`, command: `node .agents/skills/dev-plan/scripts/doc-plan.mjs critique-scope --file "${unapprovedPrd[0].file}"` })
  if (unapprovedSpec.length > 0) nextSteps.push({ action: `再把 ${unapprovedSpec.length} 份 SPEC 走完独立 Critique 并 approve`, command: `node .agents/skills/dev-plan/scripts/doc-plan.mjs audit "${unapprovedSpec[0].file}"` })
  if (openTodo.length > 0 && tasks.length === 0) nextSteps.push({ action: `为未闭环的 Todo 起隔离工作位（共 ${openTodo.length} 份）`, command: formatFlowStartCommand({ taskId: '<id>', todo: openTodo[0].file }) })
  if (tasks.length > 0) nextSteps.unshift({ action: `有 ${tasks.length} 个账本任务在跑，先看它卡在哪`, command: `node .agents/skills/dev-flow/scripts/flow.mjs next --task ${tasks[0].taskId}` })
  if (nextSteps.length === 0) nextSteps.push({ action: '没有未闭环的规划文档，也没有账本任务——可以接新需求了', command: 'node .agents/skills/dev-plan/scripts/doc-plan.mjs triage "<需求一句话>"' })

  const lines = ['# 这个仓现在到哪一步了', '', '## 规划文档全景', '']
  if (docs.tdd) lines.push(`- **TDD**：\`${docs.tdd.file}\`（常青架构，随时可读）`)
  if (docs.architecture) lines.push(`- **ARCHITECTURE**：\`${docs.architecture.file}\` — ${docs.architecture.summary || '架构概览'}`)
  if (docs.subAgents.length > 0) lines.push(`- **子目录 AGENTS.md**：${docs.subAgents.length} 份`, ...docs.subAgents.slice(0, 6).map((s) => `  - \`${s.file}\` — ${s.summary || '子目录约定'}`))
  if (docs.headlessDocs.length > 0) lines.push(`- **无头/非 Frontmatter 文档**：${docs.headlessDocs.length} 份`, ...docs.headlessDocs.slice(0, 6).map((h) => `  - \`${h.file}\` — ${h.summary || '无摘要'}`))
  lines.push(`- **PRD**：${docs.prd.length} 份`, ...docs.prd.map((d) => `  - \`${d.file}\` — ${d.status ?? '无状态'} · ${d.checks}${d.issue ? ` · Issue #${d.issue}` : ''}`))
  lines.push(`- **SPEC**：${docs.specs.length} 份`, ...docs.specs.map((d) => `  - \`${d.file}\` — ${d.status ?? '无状态'} · ${d.checks}${d.issue ? ` · Issue #${d.issue}` : ''}`))
  lines.push(`- **Todo**：${docs.todos.length} 份`, ...docs.todos.map((d) => `  - \`${d.file}\` — ${d.status ?? '无状态'} · ${d.checks}${d.issue ? ` · Issue #${d.issue}` : ''}`))
  if (contextDocs.docLocateHints.length > 0) lines.push(`- **按需定位锚点（勿整篇通读）**：\`${contextDocs.docLocateHints[0]}\``)
  lines.push('')

  if (tasks.length > 0) lines.push('## 账本里的任务', '', ...tasks.map((t) => `- \`${t.taskId}\` — ${t.status ?? '无状态'} · 分支 \`${t.branch ?? '-'}\` · 实施位 \`${t.worktreePath ?? '(分支模式)'}\``), '')
  if (openLocalIssues.length > 0) {
    lines.push('## 未闭环本地工单', '', ...openLocalIssues.slice(0, 10).map((it) => `- #${it.number} [${it.state}] ${it.title}${it.assignees?.length ? `（认领：${it.assignees.join(', ')}）` : ''}`))
    if (openLocalIssues.length > 10) lines.push(`- ... 其余 ${openLocalIssues.length - 10} 条请运行 \`flow.mjs issue list\``)
    if (pendingLocalMigration) lines.push('- **切回远端迁移提示**：建议运行 `node ".agents/skills/dev-flow/scripts/flow.mjs" issue migrate` 将本地工单迁回远端。')
    lines.push('')
  }
  lines.push('## 卡在哪', '', ...(stuck.length === 0 ? ['没有卡住的文档。'] : stuck.map((s) => `- \`${s.file}\`：${s.why}`)), '')
  lines.push('## 下一步（按挡路程度排）', '', ...nextSteps.slice(0, 3).flatMap((s, i) => [`${i + 1}. ${s.action}`, `   \`${s.command}\``]), '')
  lines.push(...buildRehydrationLines(rehydration, { includeStuck: false, includeRadar: true }))

  if (existsSync(join(mainRoot, 'AGENTS.md')) && /dev-review|review-pack/.test(readTextSafe(join(mainRoot, 'AGENTS.md')) ?? '')) {
    lines.push(isLocalOnlyRepo
      ? '> **纯本地模式**：当前未绑定远端，工单与审查上下文均在本地账本与 `flow.mjs issue list` 中维护。'
      : '> **审查细节不在本地**：PR/Issue 上的评论才有根因与建议修法；本地账本只记结论与轮次。', '')
  }

  return {
    docs, remediationTodos, contextIndex: contextDocs.contextIndex, docLocateHints: contextDocs.docLocateHints,
    contextBrief, principleLines, concurrencyRadar, preInit, activeTopics, tasks,
    localIssues: openLocalIssues.map((i) => ({ number: i.number, title: i.title, state: i.state, labels: i.labels ?? [], assignees: i.assignees ?? [] })),
    pendingLocalMigration, stuck, rehydration, nextSteps: nextSteps.slice(0, 3),
    text: `${degradeOrientationLines(lines, mainRoot).join('\n').trimEnd()}\n`,
  }
}

function degradeOrientationLines(lines, mainRoot) {
  const skillsInfo = resolveAvailableSkills(mainRoot)
  if (skillsInfo.hasSkillsDir) return lines
  const fallbackMap = getSkillFallbacks(undefined)
  return lines.map((line) => degradeSkillCommands(line, skillsInfo, fallbackMap))
}
