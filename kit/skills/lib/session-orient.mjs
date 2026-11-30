/**
 * session-orient.mjs —— 冷启动时把「这个仓现在到哪一步了」摆出来。
 *
 * ## 它治的病
 *
 * 新开的会话不知道任何背景。它跑到 `flow next`，拿到一句话：
 *
 * > 当前无活跃任务；请先运行 doc-plan.mjs triage 或 flow.mjs start --task <id> 启动任务。
 *
 * 于是它只能自己翻 `docs/` 目录、一份份读文档，才知道这个仓正在做什么、哪一步没做。
 * 而**已有的进度信息全在仓库里**——PRD/SPEC/Todo 的 frontmatter、勾选数、最近提交。
 * 只是没有任何一个入口把它们摆出来。
 *
 * 更麻烦的是另一半：PR/Issue 上的审查评论很详细（根因、建议修法、逐条核对），
 * 但那只在远端。本地是一张白纸，新会话连「去翻哪个 PR」都不知道。
 *
 * ## 这里做什么
 *
 * 只读地扫一遍仓库，输出四段：
 *
 * 1. **规划文档全景**：几份 PRD/SPEC/Todo，各是什么状态、勾了几条；
 * 2. **卡在哪**：没批准的、待拍板未清的、勾选未完成的；
 * 3. **账本里的任务**：进行中的任务、分支、阶段；
 * 4. **下一步三个候选**：按「最挡路的先做」排。
 *
 * ## 不做什么
 *
 * 不替调用方做决定，也不编造进度。扫不到就写「没有」，不猜。
 */

import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { degradeSkillCommands, getSkillFallbacks, resolveAvailableSkills } from './cli.mjs'
import { formatConcurrencyRadarLines, projectConcurrencyRadar } from './concurrency-radar.mjs'
import { buildContextBrief, formatContextBriefLines } from './context-brief.mjs'
import { discoverContextDocs } from './doc-locator.mjs'
import { listTaskLedgers } from './ledger.mjs'
import { readTextSafe } from './git.mjs'
import { readGitConfigFast, resolveGitDirFast } from './git-fast.mjs'
import { listLocalIssues } from './local-issues.mjs'
import { detectGitModeMarkers } from './platform.mjs'
import { APPROVED_STATUS_BY_KIND, listPlanDocsSummary } from './plan-index.mjs'
import { readAgentsPrincipleLines } from './profile.mjs'
import { readAllActiveTopics, readPreInitState } from './session-state.mjs'
import { formatFlowStartCommand } from './workflow-helpers.mjs'

/** 这份文档当前卡在哪一格。空数组表示它不需要人管。 */
function docBlockersOf(doc, kind) {
  const out = []
  const status = String(doc.status ?? '').toLowerCase()
  if (kind === 'prd' && !APPROVED_STATUS_BY_KIND.prd.has(status) && status !== 'dropped' && status !== 'superseded') {
    out.push('未批准（state=draft，需 critique-pass 后 approve）')
  }
  if (kind === 'spec' && !APPROVED_STATUS_BY_KIND.spec.has(status) && status !== 'superseded' && status !== 'dropped') {
    out.push('未批准（state=draft，需 critique-pass 后 approve）')
  }
  if (kind === 'todo' && ['draft', 'pending'].includes(status)) {
    out.push('未启动（Todo 仍是 draft/pending）')
  }
  if (Number(doc.totalChecks ?? 0) > 0 && Number(doc.doneChecks ?? 0) < Number(doc.totalChecks ?? 0)
    && ['implemented', 'done', 'archived'].includes(status)) {
    out.push(`勾选未完成（${doc.doneChecks}/${doc.totalChecks}）却已标 ${status}`)
  }
  return out
}

function summarize(kind, doc) {
  const checks = Number(doc.totalChecks ?? 0) > 0 ? `${doc.doneChecks}/${doc.totalChecks} 条已勾` : '无勾选项'
  return {
    kind,
    file: doc.file,
    title: String(doc.title ?? '').replace(/^[^：:]*[：:]\s*/, ''),
    status: doc.status ?? null,
    issue: doc.issue ?? null,
    checks,
    blockedBy: docBlockersOf(doc, kind),
  }
}

function collectCoordinatorRehydration(mainRoot, {
  activeTask = null,
  selectedPaths = [],
  selectedKeywords = [],
  retroHint = null,
  concurrencyRadar = null,
  listed = null,
  profile = null,
} = {}) {
  const planSummary = listed ?? listPlanDocsSummary(mainRoot, { includeWorktrees: true, includeArchive: false })
  const activeTopics = readAllActiveTopics(mainRoot)
  const preInit = activeTopics[0] ?? readPreInitState(mainRoot)
  const taskPaths = [
    ...(Array.isArray(activeTask?.files) ? activeTask.files : []),
    ...(Array.isArray(activeTask?.scopeFiles) ? activeTask.scopeFiles : []),
    activeTask?.specFile,
    activeTask?.todoFile,
    activeTask?.prdFile,
  ].filter(Boolean)
  const mergedAnchors = [...new Set([
    ...activeTopics.flatMap((t) => t.anchors ?? []),
    ...(preInit?.anchors ?? []),
    ...taskPaths,
    ...(Array.isArray(selectedPaths) ? selectedPaths.filter(Boolean) : []),
  ])]
  const mergedKeywords = [...new Set([
    ...activeTopics.map((t) => t.topic).filter(Boolean),
    ...(preInit?.topic ? [preInit.topic] : []),
    activeTask?.taskId,
    activeTask?.slug,
    ...(Array.isArray(selectedKeywords) ? selectedKeywords.filter(Boolean) : []),
  ].filter(Boolean))]
  const contextBrief = buildContextBrief(mainRoot, {
    paths: mergedAnchors,
    keywords: mergedKeywords,
    excludeFiles: ['AGENTS.md'],
    ...(profile ? { profile } : {}),
  })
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
  const stuck = [
    ...prdSummaries.flatMap((d) => d.blockedBy.map((why) => ({ file: d.file, why }))),
    ...specSummaries.flatMap((d) => d.blockedBy.map((why) => ({ file: d.file, why }))),
    ...todoSummaries.flatMap((d) => d.blockedBy.map((why) => ({ file: d.file, why }))),
  ]
  const remediationTodos = (planSummary.todos ?? [])
    .filter((d) => {
      if (typeof d.hasRetroSource === 'boolean') return d.hasRetroSource
      const txt = readTextSafe(join(mainRoot, d.file)) ?? ''
      return /^source:\s*retro\b/mi.test(txt) || /retro/i.test(d.file)
    })
    .map((d) => d.file)

  return {
    rehydration: {
      principleLines,
      activeTopics,
      preInit,
      contextBrief,
      concurrencyRadar: radar,
      stuck,
      retroHint: retroHint ?? null,
      remediationTodos,
    },
    docSummaries: { tdd: planSummary.tdd ? summarize('tdd', planSummary.tdd) : null, prd: prdSummaries, specs: specSummaries, todos: todoSummaries },
  }
}

/**
 * 单源组装协调者全量机械重注入载荷（全态共用，严禁精简或二次拷贝）：
 * - 完整 `principleLines`（`AGENTS.md` 高维原则锚点）
 * - 完整 `activeTopics` / `preInit`（全部 `facts`、`decisions`、`nonGoals`、`deadEnds`、`anchors`、`open`）
 * - 完整 `contextBrief`（`evergreenToc`、`doc-locate --section` 与 `matchedFlows`）
 * - 完整 `concurrencyRadar`（兄弟会话并发雷达）
 * - 完整 `stuck` 规划卡点、`retroHint` 与 `remediationTodos` 待消化提醒
 */
export function buildCoordinatorRehydration(mainRoot, opts = {}) {
  return collectCoordinatorRehydration(mainRoot, opts).rehydration
}

function buildRehydrationLines(rehydration, { includeStuck = true, includeRadar = true } = {}) {
  if (!rehydration) return []
  const lines = []
  const activeTopics = Array.isArray(rehydration.activeTopics) ? rehydration.activeTopics : []
  const preInit = rehydration.preInit ?? null
  const topicsToRender = activeTopics.length > 0 ? activeTopics : (preInit ? [preInit] : [])
  if (topicsToRender.length > 0) {
    lines.push('## 预初始化讨论缓冲（Working Brief，init 时按 topic 吸收）')
    lines.push('')
    for (const t of topicsToRender) {
      const label = t.topic || t.topicId || 'default'
      lines.push(`### 主题：${label} (\`${t.topicId || label}\`)`)
      const factEntries = Object.entries(t.facts ?? {})
      if (factEntries.length > 0) {
        lines.push(`- 已定事实（${factEntries.length}）：${factEntries.map(([k, v]) => `${k}=${v}`).join('；')}`)
      }
      if ((t.decisions ?? []).length > 0) lines.push(`- 已定结论（${t.decisions.length}）：${t.decisions.join('；')}`)
      if ((t.deadEnds ?? []).length > 0) lines.push(`- 已证伪死路（${t.deadEnds.length}）：${t.deadEnds.join('；')}`)
      const nonGoals = t.nonGoals ?? t.exclusions ?? []
      if (nonGoals.length > 0) lines.push(`- 明确不做（${nonGoals.length}）：${nonGoals.join('；')}`)
      if ((t.anchors ?? []).length > 0) lines.push(`- 技术锚点（${t.anchors.length}）：${t.anchors.join('、')}`)
      const openItems = Array.isArray(t.open) && t.open.length > 0
        ? t.open.map((o) => `${o.id ? `${o.id} ` : ''}[${o.status || 'open'}] ${o.text}`)
        : (t.openQuestions ?? [])
      if (openItems.length > 0) lines.push(`- 待拍板问题（${openItems.length}）：${openItems.join('；')}`)
      lines.push('')
    }
  }

  const principleLines = Array.isArray(rehydration.principleLines) ? rehydration.principleLines : []
  if (principleLines.length > 0) {
    lines.push('## 高维原则锚点', '', ...principleLines, '')
  }

  if (includeRadar) {
    const radarLines = formatConcurrencyRadarLines(rehydration.concurrencyRadar)
    if (radarLines.length > 0) {
      lines.push('## 兄弟会话并发雷达', '', ...radarLines, '')
    }
  }

  const briefLines = formatContextBriefLines(rehydration.contextBrief)
  if (briefLines.length > 0) {
    lines.push(...briefLines, '')
  }

  const stuck = Array.isArray(rehydration.stuck) ? rehydration.stuck : []
  if (includeStuck && stuck.length > 0) {
    lines.push('## 规划文档卡点', '')
    for (const s of stuck) lines.push(`- \`${s.file}\`：${s.why}`)
    lines.push('')
  }

  const retroHint = rehydration.retroHint ?? null
  const remediationTodos = Array.isArray(rehydration.remediationTodos) ? rehydration.remediationTodos : []
  if (retroHint || remediationTodos.length > 0) {
    lines.push('## 待消化治理提醒', '')
    if (retroHint?.message) {
      lines.push(`- ${retroHint.message}${retroHint.command ? `（命令：\`${retroHint.command}\`）` : ''}`)
    }
    for (const f of remediationTodos) {
      lines.push(`- 待闭环复盘 Todo：\`${f}\``)
    }
    lines.push('')
  }

  return lines
}

/** 渲染完整协调者 Re-Hydration 文本块（统一经过技能降级收口）。 */
export function formatCoordinatorRehydrationBlock(rehydration, mainRoot, opts = {}) {
  const lines = buildRehydrationLines(rehydration, opts)
  if (lines.length === 0) return ''
  return `${degradeOrientationLines(lines, mainRoot).join('\n').trimEnd()}\n`
}

/**
 * 生成冷启动全景。
 *
 * @param {string} mainRoot 主仓根
 * @returns {{ docs: object, tasks: object, stuck: Array, nextSteps: Array, rehydration: object, text: string }}
 */
export function buildSessionOrientation(mainRoot, { retroHint = null } = {}) {
  const listed = listPlanDocsSummary(mainRoot, { includeWorktrees: true, includeArchive: false })
  const { rehydration, docSummaries } = collectCoordinatorRehydration(mainRoot, { listed, retroHint })
  const { activeTopics, preInit, contextBrief, principleLines, concurrencyRadar, stuck, remediationTodos } = rehydration
  let contextDocs = { architecture: null, subAgents: [], headlessDocs: [], contextIndex: [], docLocateHints: [] }
  try {
    contextDocs = discoverContextDocs(mainRoot)
  } catch {
    contextDocs = { architecture: null, subAgents: [], headlessDocs: [], contextIndex: [], docLocateHints: [] }
  }
  const docs = {
    tdd: docSummaries.tdd,
    architecture: contextDocs.architecture,
    subAgents: contextDocs.subAgents,
    headlessDocs: contextDocs.headlessDocs,
    prd: docSummaries.prd,
    specs: docSummaries.specs,
    todos: docSummaries.todos,
  }

  // 账本里的任务：`listTaskLedgers` 返回的是活跃任务，读不出来就当没有。
  let tasks = []
  try {
    // 只看未终结的任务：已清理的历史任务摆出来只会淹没真正的进度。
    tasks = (listTaskLedgers(mainRoot, { includeTerminal: false }) ?? []).map((t) => ({
      taskId: t.taskId ?? null,
      status: t.status ?? null,
      branch: t.branch ?? null,
      worktreePath: t.worktreePath ?? null,
      specFile: t.specFile ?? null,
      todoFile: t.todoFile ?? null,
    }))
  } catch {
    tasks = []
  }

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
      if (openLocalIssues.length > 0) {
        pendingLocalMigration = hasRemote && !markers.localMode
      }
    }
  } catch {
    openLocalIssues = []
  }

  // 下一步候选：按「最挡路的先做」排。三条，不多不少——太多了等于没排。
  const nextSteps = []
  const unapprovedPrd = docs.prd.filter((d) => d.blockedBy.some((b) => b.includes('未批准')))
  const unapprovedSpec = docs.specs.filter((d) => d.blockedBy.some((b) => b.includes('未批准')))
  const openTodo = docs.todos.filter((d) => !['done', 'archived', 'dropped'].includes(String(d.status ?? '').toLowerCase()))
  if (unapprovedPrd.length > 0) {
    nextSteps.push({
      action: `先把 ${unapprovedPrd.length} 份 PRD 走完独立 Critique 并 approve`,
      command: `node .agents/skills/dev-plan/scripts/doc-plan.mjs critique-scope --file "${unapprovedPrd[0].file}"`,
    })
  }
  if (unapprovedSpec.length > 0) {
    nextSteps.push({
      action: `再把 ${unapprovedSpec.length} 份 SPEC 走完独立 Critique 并 approve`,
      command: `node .agents/skills/dev-plan/scripts/doc-plan.mjs audit "${unapprovedSpec[0].file}"`,
    })
  }
  if (openTodo.length > 0 && tasks.length === 0) {
    nextSteps.push({
      action: `为未闭环的 Todo 起隔离工作位（共 ${openTodo.length} 份）`,
      command: formatFlowStartCommand({ taskId: '<id>', todo: openTodo[0].file }),
    })
  }
  if (tasks.length > 0) {
    nextSteps.unshift({
      action: `有 ${tasks.length} 个账本任务在跑，先看它卡在哪`,
      command: `node .agents/skills/dev-flow/scripts/flow.mjs next --task ${tasks[0].taskId}`,
    })
  }
  if (nextSteps.length === 0) {
    nextSteps.push({
      action: '没有未闭环的规划文档，也没有账本任务——可以接新需求了',
      command: 'node .agents/skills/dev-plan/scripts/doc-plan.mjs triage "<需求一句话>"',
    })
  }

  const lines = []
  lines.push('# 这个仓现在到哪一步了')
  lines.push('')
  lines.push('> 由 `flow next` 冷启动时自动生成：只读扫描规划文档与账本，不猜进度。')
  lines.push('> 新会话不必自己翻目录——先看这一段。')
  lines.push('')

  lines.push('## 规划文档全景')
  lines.push('')
  if (docs.tdd) lines.push(`- **TDD**：\`${docs.tdd.file}\`（常青架构，随时可读）`)
  if (docs.architecture) {
    lines.push(`- **ARCHITECTURE**：\`${docs.architecture.file}\` — ${docs.architecture.summary || '架构概览'}`)
  }
  if (docs.subAgents.length > 0) {
    lines.push(`- **子目录 AGENTS.md**：${docs.subAgents.length} 份`)
    for (const sub of docs.subAgents.slice(0, 6)) {
      lines.push(`  - \`${sub.file}\` — ${sub.summary || '子目录约定'}`)
    }
  }
  if (docs.headlessDocs.length > 0) {
    lines.push(`- **无头/非 Frontmatter 文档**：${docs.headlessDocs.length} 份（已提取首段摘要）`)
    for (const hd of docs.headlessDocs.slice(0, 6)) {
      lines.push(`  - \`${hd.file}\` — ${hd.summary || '无摘要'}`)
    }
  }
  lines.push(`- **PRD**：${docs.prd.length} 份`)
  for (const d of docs.prd) lines.push(`  - \`${d.file}\` — ${d.status ?? '无状态'} · ${d.checks}${d.issue ? ` · Issue #${d.issue}` : ''}`)
  lines.push(`- **SPEC**：${docs.specs.length} 份`)
  for (const d of docs.specs) lines.push(`  - \`${d.file}\` — ${d.status ?? '无状态'} · ${d.checks}${d.issue ? ` · Issue #${d.issue}` : ''}`)
  lines.push(`- **Todo**：${docs.todos.length} 份`)
  for (const d of docs.todos) lines.push(`  - \`${d.file}\` — ${d.status ?? '无状态'} · ${d.checks}${d.issue ? ` · Issue #${d.issue}` : ''}`)
  if (contextDocs.docLocateHints.length > 0) {
    lines.push(`- **按需定位锚点（勿整篇通读）**：\`${contextDocs.docLocateHints[0]}\``)
  }
  lines.push('')

  if (tasks.length > 0) {
    lines.push('## 账本里的任务')
    lines.push('')
    for (const t of tasks) {
      lines.push(`- \`${t.taskId}\` — ${t.status ?? '无状态'} · 分支 \`${t.branch ?? '-'}\` · 实施位 \`${t.worktreePath ?? '(分支模式)'}\``)
    }
    lines.push('')
  }

  if (openLocalIssues.length > 0) {
    lines.push('## 未闭环本地工单')
    lines.push('')
    for (const it of openLocalIssues.slice(0, 10)) {
      lines.push(`- #${it.number} [${it.state}] ${it.title}${it.assignees?.length ? `（认领：${it.assignees.join(', ')}）` : ''}`)
    }
    if (openLocalIssues.length > 10) lines.push(`- ... 其余 ${openLocalIssues.length - 10} 条请运行 \`flow.mjs issue list\``)
    if (pendingLocalMigration) {
      lines.push('- **切回远端迁移提示**：仓库已绑定远端，建议运行 `node ".agents/skills/dev-flow/scripts/flow.mjs" issue migrate` 将本地工单迁回远端。')
    }
    lines.push('')
  }

  lines.push('## 卡在哪')
  lines.push('')
  if (stuck.length === 0) {
    lines.push('没有卡住的文档。')
  } else {
    for (const s of stuck) lines.push(`- \`${s.file}\`：${s.why}`)
  }
  lines.push('')

  lines.push('## 下一步（按挡路程度排）')
  lines.push('')
  nextSteps.slice(0, 3).forEach((s, i) => {
    lines.push(`${i + 1}. ${s.action}`)
    lines.push(`   \`${s.command}\``)
  })
  lines.push('')

  lines.push(...buildRehydrationLines(rehydration, { includeStuck: false, includeRadar: true }))

  // 仅在绑定远端且非 local-only 时提示远端评论位置；纯本地仓统一走本地工单与本地账本。
  const hasAgents = existsSync(join(mainRoot, 'AGENTS.md'))
  if (hasAgents) {
    const agentsText = readTextSafe(join(mainRoot, 'AGENTS.md')) ?? ''
    if (/dev-review|review-pack/.test(agentsText)) {
      if (isLocalOnlyRepo) {
        lines.push('> **纯本地模式**：当前未绑定远端，工单与审查上下文均在本地账本与 `flow.mjs issue list` 中维护，无需推送远端或查询远端审查。')
        lines.push('')
      } else {
        lines.push('> **审查细节不在本地**：PR/Issue 上的评论才有根因与建议修法（逐条核对表、Must Fix、故障注入记录）。')
        lines.push('> 要读它们，先 `flow next --task <id>` 拿到编号，再去对应远端看；本地账本只记结论与轮次。')
        lines.push('')
      }
    }
  }

  return {
    docs,
    remediationTodos,
    contextIndex: contextDocs.contextIndex,
    docLocateHints: contextDocs.docLocateHints,
    contextBrief,
    principleLines,
    concurrencyRadar,
    preInit,
    activeTopics,
    tasks,
    localIssues: openLocalIssues.map((i) => ({ number: i.number, title: i.title, state: i.state, labels: i.labels ?? [], assignees: i.assignees ?? [] })),
    pendingLocalMigration,
    stuck,
    rehydration,
    // 结构化字段保留原值：这是给程序用的，不经降级。
    nextSteps: nextSteps.slice(0, 3),
    text: `${degradeOrientationLines(lines, mainRoot).join('\n').trimEnd()}\n`,
  }
}

/**
 * 正文里指向未装配技能的命令，改成等价的通用做法。
 *
 * ## 为什么不能在每一处命令定义点做
 *
 * 正文里的套件命令有两个来源：本文件写死的几处，与 `doc-locator.mjs` 运行时拼出来的
 * 「按需定位锚点」。后者根本不是字面量，只改前者会漏掉它。所以在**渲染出口**统一收口：
 * 这里逐行走一遍 `cli.mjs` 的降级判定，两种来源一次覆盖。
 *
 * ## 为什么降级不是「把话说少」
 *
 * 替换结果必须仍指向一个可执行的动作类别（原生 git、项目本地测试……）。只把命令删掉、
 * 或者只说一句「没装套件」，读的人拿到的是一句拒绝而不是一条路。
 */
function degradeOrientationLines(lines, mainRoot) {
  const skillsInfo = resolveAvailableSkills(mainRoot)
  // 技能目录都不存在时才谈得上「未装配」：已装配的仓里这些命令是能跑的，照打。
  if (skillsInfo.hasSkillsDir) return lines
  const fallbackMap = getSkillFallbacks(undefined)
  return lines.map((line) => degradeSkillCommands(line, skillsInfo, fallbackMap))
}
