/**
 * session-orient.mjs —— 冷启动全景、拉取式实时定向 (`flow orient`)、确定性跑偏回弹与终检旁路审计单源模块。
 */

import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { runBypassAudit } from './bypass-audit.mjs'
import { degradeSkillCommands, getSkillFallbacks, resolveAvailableSkills } from './cli.mjs'
import {
  analyzeIssueDependencies, buildCoordinatorRehydration, buildInspectNextSteps,
  collectCoordinatorRehydration, formatConcurrencyRadarLines,
} from './concurrency-radar.mjs'
import { formatContextBriefLines } from './context-brief.mjs'
import { discoverContextDocs } from './doc-locator.mjs'
import { EXIT } from './exit-codes.mjs'
import { readTextSafe } from './git.mjs'
import { readGitConfigFast, resolveGitDirFast } from './git-fast.mjs'
import { listTaskLedgers } from './ledger.mjs'
import { listLocalIssues } from './local-issues.mjs'
import { detectGitModeMarkers } from './platform.mjs'
import { listPlanDocsSummary } from './plan-index.mjs'
import { selectPathSlicedOverlays } from './overlay.mjs'
import { resolveRepoAdapter } from './repo-adapter.mjs'
import { formatSkillCliCommand, rewriteSkillCliCommandsInText } from './runtime-cmd.mjs'

export { analyzeIssueDependencies, buildCoordinatorRehydration, buildInspectNextSteps, runBypassAudit }

const ROLE_ALIASES = Object.freeze({ impl: 'implementer', review: 'reviewer', planner: 'plan', critic: 'critique' })
export const ORIENT_CANONICAL_ROLES = Object.freeze(['implementer', 'reviewer', 'critique', 'plan', 'explore'])

/** 将 `--role` 规范化为权威角色名（兼容 `impl`/`review`/`planner`/`critic` 别名），非法值返回 null。 */
export function normalizeOrientRole(rawRole) {
  const clean = String(rawRole ?? '').trim().toLowerCase()
  if (!clean) return null
  const mapped = ROLE_ALIASES[clean] ?? clean
  return ORIENT_CANONICAL_ROLES.includes(mapped) ? mapped : null
}

/** 各角色的权威边界定义（供 `flow orient` 与 `--handoff` 共享单一真源）。 */
export const ROLE_BOUNDARY = Object.freeze(Object.fromEntries([
  ['explore', '只读探索者', 'dev-explore', ['dev-explore'], '只负责按需测绘仓库架构、模块边界与文档切片。', ['在探索阶段修改源码、配置或规划文档', '用主观猜想替代实际定位结果'], '**交回来要说清**：核心入口与可复用模块、依赖边界与影响面。'],
  ['plan', '规划设计者', 'dev-plan', ['dev-plan'], '只负责收敛需求、冻结 C1..Cn 验收标准与编写 PRD/SPEC/Todo，不参与实现。', ['多代理模式下兼任同一任务实施者', '保留未清空待拍板或 `<待填>` 强行过审'], '**交回来要说清**：文档路径、冻结 `C1..Cn`、门型与待 Critique 清单。'],
  ['critique', '规划内审者', 'dev-plan', ['dev-plan'], '只负责独立只读挑规划缺陷（`critique-scope` + 事实核对），不替规划者改文档。', ['与规划作者同一主体或 Round 2+ 复用上下文', '直接修改待审 SPEC/PRD/Todo 正文'], '**交回来要说清**：逐条结论（`pass`/`reject`）、隐患与停损状态。'],
  ['implementer', '实现者', 'dev-edit', ['dev-edit', 'dev-flow'], '只负责把认领的验收标准落进代码，并在隔离实施位跑绿门禁。', ['自己合并或替自己做独立审查', '在主工作区直接改源码', '为了门禁变绿弱化判据'], '**交回来要说清**：验收标准落实情况、实测输出与提交 SHA。'],
  ['reviewer', '审查者', 'dev-review', ['dev-review', 'dev-flow'], '只负责对着冻结验收标准独立判断，不替实现者修代码。', ['复用上一轮上下文（Round 2+ 必换新子代理）', '在实现位里改文件', '拿不到实证就默认通过'], '**交回来要说清**：逐条判据结论、实跑验证输出与 Must/Should Fix 分列。'],
  ['coordinator', '协调者', 'dev-flow', ['dev-flow'], '只负责调度与验收，不代实现者提交、不代审查者下结论。', ['自己改业务代码', '替子代理补跑漏掉的流程', '把多个任务混进同一实施位'], '**汇报要说清**：任务阶段、卡点与下一步派发对象。'],
  ['human', '需要人拍板', 'dev-flow', ['dev-flow'], '涉及门禁弱化、停损解锁或外部凭据，须由人类裁决。', ['替人做决定', '绕过这一步继续往下走'], '**交回来要说清**：卡点选项、各自代价与推荐方案。'],
  ['default', '执行者', 'dev-flow', ['dev-flow'], '只做这一轮被交代的那一段，其余交给状态机驱动。', ['越过当前阶段做后面步骤', '未拿到实证就声称做完'], '**交回来要说清**：做了什么、实测输出、还剩什么。'],
].map(([k, label, sk, requiredSkills, scope, mustNot, report]) => [k, Object.freeze({
  label, skillPath: `.agents/skills/${sk}/SKILL.md`, requiredSkills: Object.freeze(requiredSkills),
  scope, mustNot: Object.freeze(mustNot), report,
})])))

/** 单源构造 `flow.mjs start` 指引命令，统一附带 `--agent` 避免缺参撞墙。 */
export function formatFlowStartCommand({ taskId = '<id>', caseType = null, slug = null, spec = null, todo = null, prd = null, agent = '<implId>', extraFlags = '', repoRoot = null } = {}) {
  const parts = ['start', `--task ${taskId || '<id>'}`]
  if (slug) parts.push(`--slug ${slug}`)
  if (caseType !== null && caseType !== undefined && caseType !== '') parts.push(`--case ${caseType}`)
  if (spec) parts.push(`--spec "${spec}"`)
  if (todo) parts.push(`--todo "${todo}"`)
  if (prd) parts.push(`--prd "${prd}"`)
  if (extraFlags && String(extraFlags).trim()) parts.push(String(extraFlags).trim())
  parts.push(`--agent ${agent || '<implId>'}`)
  return formatSkillCliCommand(repoRoot, 'flow', parts.join(' '))
}

function stripSkillToLogicalName(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return 'dev-flow'
  const m = /(?:^|[/\\])(dev-[a-z0-9-]+)(?:[/\\]SKILL\.md)?$/i.exec(s)
  if (m) return m[1].toLowerCase()
  const clean = s.replace(/^.*[/\\]/, '').replace(/\.md$/i, '').trim()
  return clean && !/[/\\.]/.test(clean) ? clean : 'dev-flow'
}

/** 按当前角色与状态纯函数推导逻辑 Skill 名数组（单源复用 ROLE_BOUNDARY，零路径硬编码）。 */
export function resolveRequiredSkills({ role = 'implementer', needsVerifyTools = false } = {}) {
  const canon = normalizeOrientRole(role)
  const out = [...(ROLE_BOUNDARY[canon]?.requiredSkills ?? ['dev-flow'])]
  if (needsVerifyTools && (canon === 'implementer' || canon === 'reviewer') && !out.includes('dev-verify-tools')) {
    out.push('dev-verify-tools')
  }
  return out
}

/** 统一确定性跑偏回弹构造器：1 行根因 + 1 行恢复命令 + 纯逻辑名 requiredSkill（严禁路径）。 */
export function formatDriftRecoveryError({ code = 'BLOCKED_DRIFT', rootCause = '', recoveryCmd = '', requiredSkill = 'dev-flow', exitCode = EXIT.FACT, extra = null, repoRoot = null } = {}) {
  const skill = stripSkillToLogicalName(requiredSkill)
  const cause = String(rootCause || code).replace(/\s+/g, ' ').trim()
  const rawCmd = String(recoveryCmd || formatSkillCliCommand(repoRoot, 'flow', 'next')).replace(/\s+/g, ' ').trim()
  const cmd = repoRoot ? rewriteSkillCliCommandsInText(rawCmd, repoRoot) : rawCmd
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
export function buildMainAgentReanchor({ phase = 'idle', ownerRole = 'coordinator', taskId = null, worktreePath = null, role = null, targetPaths = [], targetDocs = [], repoRoot = null } = {}) {
  const canon = normalizeOrientRole(role ?? ownerRole) ?? (phase === 'needs-review' ? 'reviewer' : (phase === 'planning' ? 'plan' : 'implementer'))
  const requiredSkills = resolveRequiredSkills({ role: canon })
  const pullCommand = taskId
    ? formatSkillCliCommand(repoRoot, 'flow', `orient --task ${taskId} --role ${canon} --json`)
    : formatSkillCliCommand(repoRoot, 'flow', 'next --json')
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

/** 构造 <=5 行无状态 Git 锚点（供 Swarm/原生多代理派发，不灌源码正文）。 */
export function buildStatelessBriefSnippet({ taskId = '<id>', role = 'implementer', baseSha = null, specFile = null, branch = null, repoRoot = null } = {}) {
  const r = normalizeOrientRole(role) ?? 'implementer'
  const cmd = formatSkillCliCommand(repoRoot, 'flow', `orient --task ${taskId || '<id>'} --role ${r}${baseSha ? ` --base ${String(baseSha).slice(0, 12)}` : ''}${specFile ? ` --spec "${specFile}"` : ''} --json`)
  return [`Task: ${taskId || '<id>'} | Role: ${r}${branch ? ` | Branch: ${branch}` : ''}`, ...(specFile ? [`Spec: ${specFile}`] : []), `Orient: ${cmd}`].join('\n')
}

/** 构造固定 3 行 P2P 交接卡（Handoff Card）。 */
export function formatP2pHandoffCard({ taskId = '<id>', role = 'reviewer', branch = '-', headSha = '-', worktreePath = '-', nextCommand = '', repoRoot = null } = {}) {
  const shortHead = headSha && headSha !== '-' ? String(headSha).slice(0, 8) : '-'
  const rawNext = String(nextCommand || formatSkillCliCommand(repoRoot, 'flow', `orient --task ${taskId} --role ${role} --json`)).trim()
  const next = repoRoot ? rewriteSkillCliCommandsInText(rawNext, repoRoot) : rawNext
  return [`[Handoff Card] task=${taskId} role=${role} branch=${branch} head=${shortHead}`, `Worktree: ${worktreePath || '-'}`, `Next: ${next}`].join('\n')
}

/** 独立 clone 零本地账本水合（`git-reconstructed`）：直接基于 Git 分支/HEAD/基线与 SPEC 构造定向。 */
export function reconstructOrientationFromGit({ mainRoot, taskId = null, role = 'implementer', baseSha = null, specFile = null, branch = null, headSha = null, changedFiles = [], dirty = 0, profile = null, commitsBehindBase = 0 } = {}) {
  const syntheticLedger = { taskId: taskId || (branch ? branch.replace(/^[^/]+\//, '') : 'reconstructed'), branch, baseSha, specFile, worktreePath: null, claimEpoch: 0 }
  return buildTaskOrientation({ mainRoot, taskId: syntheticLedger.taskId, ledger: syntheticLedger, role, profile, changedFiles, headSha, baseSha, dirty, commitsBehindBase, source: 'git-reconstructed' })
}

/** 拉取式 `flow orient` 纯函数投影：实时从 Git + 账本 + receipts + 风险轴计算最小必需定向载荷（旧 claimEpoch 永不阻断）。 */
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
  commitsBehindBase = 0,
  source = 'ledger',
} = {}) {
  const canon = normalizeOrientRole(role)
  if (!canon) return null
  const boundary = ROLE_BOUNDARY[canon] ?? ROLE_BOUNDARY.default
  const effTask = taskId ?? ledger?.taskId ?? null
  const worktreePath = canon === 'reviewer' ? (ledger?.reviewWorktreePath ?? (effTask ? `.worktrees/review-${effTask}` : null)) : (ledger?.worktreePath ?? null)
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
  const anchorDoc = (rel) => {
    if (!rel) return null
    if (canon !== 'reviewer' || !worktreePath || rel.startsWith(`${worktreePath}/`) || rel.startsWith('.worktrees/')) return rel
    return `${worktreePath.replace(/\/+$/, '')}/${rel.replace(/^\.\//, '')}`
  }
  const rawDocs = [ledger?.specFile, ledger?.archivedSpecFile, ledger?.todoFile, ledger?.archivedTodoFile, ledger?.prdFile, mainRoot && existsSync(join(mainRoot, 'docs/TDD.md')) ? 'docs/TDD.md' : null].filter(Boolean)
  const targetDocs = [...new Set(rawDocs.map(anchorDoc).filter(Boolean))]
  const targetPaths = [...new Set([...(Array.isArray(ledger?.files) ? ledger.files : []), ...changedFiles])].slice(0, 20)
  const isUntrustedPr = ledger?.role === 'inbound-external-pr'
  const overlaySlice = mainRoot ? selectPathSlicedOverlays(mainRoot, targetPaths, { baseRefOid: baseSha ?? ledger?.baseSha ?? null, untrustedExternalPr: isUntrustedPr }) : { source: 'none', selected: [], omittedIds: [], blockedOverlays: [] }
  const adapter = mainRoot ? resolveRepoAdapter(mainRoot, { baseRefOid: baseSha ?? ledger?.baseSha ?? null, untrustedExternalPr: isUntrustedPr }) : null
  const baseDrift = Number(commitsBehindBase) > 0 ? { behind: Number(commitsBehindBase), baseRef: ledger?.baseBranch ?? baseSha ?? 'main', code: 'BASE_DRIFT', warning: `BASE DRIFT: 当前分支落后基线 ${commitsBehindBase} 个提交，建议先同步基线再提交或审查。` } : null
  const legalNextActions = []

  if (canon === 'explore') {
    legalNextActions.push({ action: '只读定位目标文档与符号入口（有 shell 可用 doc-locate/repo-map，无 shell 直接只读检索）', command: formatSkillCliCommand(mainRoot, 'locate', '--list') })
  } else if (canon === 'implementer') {
    if (dirty > 0 || !evidenceFresh || staleReceipts.includes('evidence')) {
      legalNextActions.push({ action: '运行词法门禁自检', command: formatSkillCliCommand(mainRoot, 'edit', '--changed --final --json') })
      legalNextActions.push({ action: '重新跑全量/门禁实证并绑定当前 HEAD', command: formatSkillCliCommand(mainRoot, 'flow', `verify --task ${effTask ?? '<id>'} --mode full --json`) })
    } else if (ledger?.lastSubmittedHead !== headSha) {
      legalNextActions.push({ action: '当前 HEAD 实证新鲜，提交独立审查', command: formatSkillCliCommand(mainRoot, 'flow', `submit --task ${effTask ?? '<id>'} --agent <implId> --json`) })
    } else {
      legalNextActions.push({ action: '当前 HEAD 已提审，等待独立审查结果或按 flow status 跟进', command: formatSkillCliCommand(mainRoot, 'flow', `status --task ${effTask ?? '<id>'} --json`) })
    }
  } else if (canon === 'reviewer') {
    legalNextActions.push({ action: '先生成上下文隔离审查包（不含 diff，同步只读 review 工作树）', command: formatSkillCliCommand(mainRoot, 'review', `pack --task ${effTask ?? '<id>'} --json`) })
    legalNextActions.push({ action: '再运行实证核验（严禁未核先看 diff）', command: formatSkillCliCommand(mainRoot, 'review', `check-empirical --task ${effTask ?? '<id>'} --json`) })
    if (riskAxes.faultInjectionRequired) {
      legalNextActions.push({ action: '高风险路径须完成故障注入检查', command: formatSkillCliCommand(mainRoot, 'review', `check-fault --phase fail --task ${effTask ?? '<id>'} --cmd "<验证命令>" --json`) })
    }
    legalNextActions.push({ action: '实证闭环后拉取 diff 并记录结论', command: formatSkillCliCommand(mainRoot, 'review', `--task ${effTask ?? '<id>'} --include-diff --json`) })
    if (reviewFresh) {
      legalNextActions.push({ action: '当前 HEAD 审查已通过，可执行合并', command: formatSkillCliCommand(mainRoot, 'flow', `merge --task ${effTask ?? '<id>'} --reviewer-id <revId> --json`) })
    }
  } else if (canon === 'critique') {
    const doc = ledger?.specFile ?? ledger?.prdFile ?? '<spec>'
    legalNextActions.push({ action: '只读拉取规划内审范围并提交独立结论', command: formatSkillCliCommand(mainRoot, 'plan', `critique-scope --file "${doc}" --json`) })
  } else {
    const doc = ledger?.specFile ?? ledger?.todoFile ?? ledger?.prdFile ?? null
    legalNextActions.push({ action: '核查规划文档自检与下一步状态', command: doc ? formatSkillCliCommand(mainRoot, 'plan', `audit --file "${doc}" --json`) : formatSkillCliCommand(mainRoot, 'plan', 'next --json') })
  }

  const briefSnippet = buildStatelessBriefSnippet({ taskId: effTask, role: canon, baseSha: baseSha ?? ledger?.baseSha ?? null, specFile: ledger?.specFile ?? null, branch: ledger?.branch ?? null, repoRoot: mainRoot })
  const handoffCard = formatP2pHandoffCard({ taskId: effTask, role: canon, branch: ledger?.branch ?? '-', headSha, worktreePath, nextCommand: legalNextActions[0]?.command ?? '', repoRoot: mainRoot })
  const lines = [
    `# flow orient (${canon}${effTask ? ` | task=${effTask}` : ''}${source !== 'ledger' ? ` | source=${source}` : ''})`,
    `- 必读 Skill（逻辑名）: ${requiredSkills.join(', ')}`,
    `- 角色边界: ${boundary.label} — ${boundary.scope}`,
    `- 实时状态: head=${headSha ? headSha.slice(0, 7) : '-'} | dirty=${dirty} | risk=${riskAxes.riskTier} | stale=[${staleReceipts.join(', ') || 'none'}]`,
    ...(baseDrift ? [`- ${baseDrift.warning}`] : []),
    ...(conditionalGuidance.faultInjection ? [`- 故障注入指引: ${conditionalGuidance.faultInjection}`] : []),
    ...(conditionalGuidance.visualCheck ? [`- 视觉核验指引: ${conditionalGuidance.visualCheck}`] : []),
    '- 合法下一步:',
    ...legalNextActions.map((a) => `  - ${a.action}: \`${a.command}\``),
  ]

  return {
    ok: true, source, taskId: effTask, role: canon, claimEpoch: Number(ledger?.claimEpoch ?? 0),
    shellMode: canon === 'explore' ? 'optional-readonly' : 'shell-enabled',
    requiredSkills,
    roleBoundary: { label: boundary.label, scope: boundary.scope, mustNot: [...boundary.mustNot], report: boundary.report },
    worktreePath, branch: ledger?.branch ?? null, headSha, baseSha, dirty, riskAxes, conditionalGuidance, staleReceipts, baseDrift,
    overlays: overlaySlice,
    adapterSummary: adapter ? { source: adapter.source, governanceTier: adapter.governanceTier, locale: adapter.locale, authority: adapter.authority, tickets: adapter.tickets } : null,
    receipts: { evidenceHead: evidence?.headSha ?? null, evidenceFresh, fastPathKind: evidence?.fastPathKind ?? null, reviewPassedHead: ledger?.reviewPassedHead ?? null, reviewFresh },
    targetDocs, targetPaths, briefSnippet, handoffCard,
    commands: profile ? { quick: profile.quickTest ?? null, smoke: profile.smokeVerify ?? null, full: profile.fullTest ?? null, mergeGate: profile.mergeGate ?? null } : null,
    legalNextActions,
    text: `${lines.join('\n')}\n`,
  }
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
export function buildSessionOrientation(mainRoot, { retroHint = null, light = false } = {}) {
  const listed = listPlanDocsSummary(mainRoot, { includeWorktrees: true, includeArchive: false })
  const { rehydration, docSummaries } = collectCoordinatorRehydration(mainRoot, { listed, retroHint, light })
  const { activeTopics, preInit, contextBrief, principleLines, concurrencyRadar, stuck, remediationTodos } = rehydration
  let contextDocs = { architecture: null, subAgents: [], headlessDocs: [], contextIndex: [], docLocateHints: [] }
  try { contextDocs = discoverContextDocs(mainRoot, { light }) } catch { /* ignore */ }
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
  if (unapprovedPrd.length > 0) nextSteps.push({ action: `先把 ${unapprovedPrd.length} 份 PRD 走完独立 Critique 并 approve`, command: formatSkillCliCommand(mainRoot, 'plan', `critique-scope --file "${unapprovedPrd[0].file}"`, { quoteScript: false }) })
  if (unapprovedSpec.length > 0) nextSteps.push({ action: `再把 ${unapprovedSpec.length} 份 SPEC 走完独立 Critique 并 approve`, command: formatSkillCliCommand(mainRoot, 'plan', `audit "${unapprovedSpec[0].file}"`, { quoteScript: false }) })
  if (openTodo.length > 0 && tasks.length === 0) nextSteps.push({ action: `为未闭环的 Todo 起隔离工作位（共 ${openTodo.length} 份）`, command: formatFlowStartCommand({ taskId: '<id>', todo: openTodo[0].file, repoRoot: mainRoot }) })
  if (tasks.length > 0) nextSteps.unshift({ action: `有 ${tasks.length} 个账本任务在跑，先看它卡在哪`, command: formatSkillCliCommand(mainRoot, 'flow', `next --task ${tasks[0].taskId}`, { quoteScript: false }) })
  if (nextSteps.length === 0) nextSteps.push({ action: '没有未闭环的规划文档，也没有账本任务——可以接新需求了', command: formatSkillCliCommand(mainRoot, 'plan', 'triage "<需求一句话>"', { quoteScript: false }) })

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
    if (pendingLocalMigration) lines.push(`- **切回远端迁移提示**：建议运行 \`${formatSkillCliCommand(mainRoot, 'flow', 'issue migrate')}\` 将本地工单迁回远端。`)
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
  if (skillsInfo.hasSkillsDir) {
    return skillsInfo.isThinRuntime ? lines.map((line) => rewriteSkillCliCommandsInText(line, mainRoot)) : lines
  }
  const fallbackMap = getSkillFallbacks(undefined)
  return lines.map((line) => degradeSkillCommands(line, skillsInfo, fallbackMap))
}
