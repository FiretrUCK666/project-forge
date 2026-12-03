/**
 * doc-plan-brief.mjs —— `doc-plan.mjs` 抽离的 `note` / `triage` / `brief` 处理器。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块与同层 lib/），位于 `kit/skills/dev-plan/scripts`
 * 对拍扫描作用域内以保持 `doc-plan.mjs < 790` 行并确保所有 `opts.*` 读取点完整可检。
 */

import { spawn } from 'node:child_process'
import { resolve } from 'node:path'

import { printNextStep, withNextSteps } from '../../lib/cli.mjs'
import { formatConcurrencyRadarLines, projectConcurrencyRadar } from '../../lib/concurrency-radar.mjs'
import { formatContextBriefLines } from '../../lib/context-brief.mjs'
import { computePrDiffContext } from '../../lib/diff-materiality.mjs'
import { parseDocFrontmatter } from '../../lib/doc-frontmatter.mjs'
import { EXIT } from '../../lib/exit-codes.mjs'
import { gitStatusPorcelainZ, readTextSafe } from '../../lib/git.mjs'
import { readTaskLedger, sanitizeTaskId } from '../../lib/ledger.mjs'
import { resolveDocPlanMode } from '../../lib/pending-decisions.mjs'
import { formatSkillCliCommand } from '../../lib/runtime-cmd.mjs'
import { appendPreInitNote, matchTopicForContext, normalizeTopicId, readSessionState, recordTriageDecision } from '../../lib/session-state.mjs'
import { triageTask } from './doc-audit.mjs'

function openInBrowser(uri) {
  try {
    const plat = process.platform
    const cmd = plat === 'win32' ? 'cmd' : (plat === 'darwin' ? 'open' : 'xdg-open')
    const args = plat === 'win32' ? ['/c', 'start', '', uri] : [uri]
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true })
    child.unref()
    return { opened: true, uri }
  } catch (err) {
    return { opened: false, uri, error: err instanceof Error ? err.message : String(err) }
  }
}

export async function handleNoteSubcommand({ opts, cli, repoRoot, mainRoot }) {
  const deadEndList = opts['dead-end'] ?? []
  const decisionList = Array.isArray(opts.decision) ? opts.decision : (opts.decision ? [opts.decision] : [])
  const hasNote = Boolean(
    opts.topic || decisionList.length > 0 || opts.reset
    || (opts.fact?.length ?? 0) > 0 || (opts.resolve?.length ?? 0) > 0 || (opts.drop?.length ?? 0) > 0
    || (opts.exclude?.length ?? 0) > 0 || (opts.anchor?.length ?? 0) > 0 || (opts.open?.length ?? 0) > 0
    || deadEndList.length > 0,
  )
  if (!hasNote) throw new Error('note 至少需要传入 --topic / --fact / --resolve / --drop / --reset / --decision / --dead-end / --exclude / --anchor / --open 之一')

  const prevSess = readSessionState(mainRoot)
  const topicMatch = matchTopicForContext(prevSess?.topics, { topic: opts.topic ?? null, worktreePath: repoRoot })
  if (!opts.topic && topicMatch.ambiguous) {
    const out = { ok: false, ambiguous: true, availableTopics: topicMatch.availableTopics, message: `存在多个活跃主题（${topicMatch.availableTopics.join(', ')}），请显式传入 --topic <id> 以免跨会话串台。` }
    if (cli.json) process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
    else process.stdout.write(`${out.message}\n`)
    return 0
  }

  const noteRes = appendPreInitNote(mainRoot, {
    topic: opts.topic ?? (topicMatch.matchedKey ?? null),
    facts: opts.fact ?? [],
    resolve: opts.resolve ?? [],
    drop: opts.drop ?? [],
    reset: Boolean(opts.reset),
    decisions: decisionList,
    deadEnds: deadEndList,
    exclusions: opts.exclude ?? [],
    anchors: opts.anchor ?? [],
    openQuestions: opts.open ?? [],
  })

  const out = { ok: true, ...noteRes }
  if (cli.json) {
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
  } else {
    process.stdout.write(`已写入 Working Brief（topic=${noteRes.topicId}, ${noteRes.byteSize} B）：facts=${Object.keys(noteRes.preInit.facts ?? {}).length}, decisions=${noteRes.preInit.decisions.length}, deadEnds=${(noteRes.preInit.deadEnds ?? []).length}, nonGoals=${noteRes.preInit.nonGoals.length}, anchors=${noteRes.preInit.anchors.length}, open=${(noteRes.preInit.unresolvedOpen ?? noteRes.preInit.openQuestions).length}\n`)
  }
  return 0
}

export async function handleTriageSubcommand({ opts, cli, roots, repoRoot, mainRoot, resolveCliPlanMode }) {
  const deadEndList = opts['dead-end'] ?? []
  const decisionList = Array.isArray(opts.decision) ? opts.decision : (opts.decision ? [opts.decision] : [])
  const hasPreInitNote = Boolean(
    opts.topic || decisionList.length > 0 || opts.reset
    || (opts.fact?.length ?? 0) > 0 || (opts.resolve?.length ?? 0) > 0 || (opts.drop?.length ?? 0) > 0
    || (opts.exclude?.length ?? 0) > 0 || (opts.anchor?.length ?? 0) > 0 || (opts.open?.length ?? 0) > 0
    || deadEndList.length > 0,
  )
  const summary = opts.summary ?? opts._.join(' ')
  if (!summary && !hasPreInitNote) throw new Error('triage 需要传入 --summary "<需求描述>"')
  let noteRes = null
  if (hasPreInitNote) {
    noteRes = appendPreInitNote(mainRoot, {
      topic: opts.topic ?? (summary || null),
      facts: opts.fact ?? [],
      resolve: opts.resolve ?? [],
      drop: opts.drop ?? [],
      reset: Boolean(opts.reset),
      decisions: decisionList,
      deadEnds: deadEndList,
      exclusions: opts.exclude ?? [],
      anchors: opts.anchor ?? [],
      openQuestions: opts.open ?? [],
    })
    if (!summary) {
      if (cli.json) process.stdout.write(`${JSON.stringify({ ok: true, ...noteRes }, null, 2)}\n`)
      else process.stdout.write(`已写入 Working Brief（topic=${noteRes.topicId}, ${noteRes.byteSize} B）。\n`)
      return 0
    }
  }
  const rawFilesOpt = opts.files !== undefined ? String(opts.files).trim() : ''
  const isNumericFiles = rawFilesOpt !== '' && /^\d+$/.test(rawFilesOpt)
  const filesAsPaths = (rawFilesOpt !== '' && !isNumericFiles)
    ? rawFilesOpt.split(',').map((s) => s.trim()).filter(Boolean)
    : []
  const filesNum = isNumericFiles ? Number(rawFilesOpt) : (filesAsPaths.length > 0 ? filesAsPaths.length : undefined)
  let triagePaths = []
  if (opts.paths !== undefined) {
    triagePaths = String(opts.paths).split(',').map((s) => s.trim()).filter(Boolean)
    if (filesAsPaths.length > 0) triagePaths = [...new Set([...triagePaths, ...filesAsPaths])]
  } else if (filesAsPaths.length > 0) {
    triagePaths = filesAsPaths
  } else if (filesNum !== 0 && roots.isGit && !opts.topic) {
    triagePaths = (await gitStatusPorcelainZ(repoRoot)).entries.map((e) => e.file)
  }
  const explicitPlanMode = resolveCliPlanMode(opts['plan-mode'])
  const result = triageTask({
    summary,
    files: filesNum,
    touchesContract: Boolean(opts['touches-contract']),
    conflictsTdd: Boolean(opts['conflicts-tdd']),
    docOnly: Boolean(opts['doc-only']),
    bugfix: Boolean(opts.bugfix),
    paths: triagePaths,
    repoRoot,
  })
  result.planMode = resolveDocPlanMode({
    kind: result.docsRequired?.includes('docs/specs/') ? 'spec' : (result.docsRequired?.length ? 'todo' : null),
    caseType: result.caseType,
    doorType: result.doorType,
    explicit: explicitPlanMode,
  })
  try {
    recordTriageDecision(mainRoot, {
      caseType: result.caseType,
      summary,
      paths: triagePaths,
      doorType: result.doorType,
      planMode: result.planMode,
      recommendedEntry: result.recommendedEntry,
      topic: opts.topic ?? null,
    })
  } catch { /* non-fatal on non-writable root */ }

  const steps = result.caseType === 5
    ? [{ skill: 'dev-plan', text: `已阻断直接拆解！先更新 docs/TDD.md 并经独立确认后再拆解：${formatSkillCliCommand(mainRoot, 'plan', 'init --kind tdd --slug tdd --title "<项目名>"')}` }]
    : result.recommendedEntry === 'plan-first'
      ? [{
          skill: 'dev-plan',
          text: result.prdRequired
            ? `创建总控 PRD（1:N 多切片，亦可用 --kind all 一次建齐）：${formatSkillCliCommand(mainRoot, 'plan', 'init --kind prd --multi-spec --slug <slug> --title "<标题>" --agent <id>')}`
            : `创建 SPEC+Todo: ${formatSkillCliCommand(mainRoot, 'plan', 'init --kind pair --slug <slug> --title "<标题>" --agent <id>')}`,
        }]
      : result.recommendedEntry === 'sandbox'
        ? [{ skill: 'dev-flow', text: `进入隔离沙箱高频迭代：${formatSkillCliCommand(mainRoot, 'flow', 'start --sandbox --task <id> --slug <slug> --agent <id>')}` }]
        : [{ skill: 'dev-flow', text: `低风险原地微调（或按需建位）：${formatSkillCliCommand(mainRoot, 'flow', 'start --task <id> --case 1 --slug <slug> --agent <id>')}` }]

  result.concurrencyRadar = projectConcurrencyRadar(mainRoot, { currentWorkRoot: repoRoot, currentFiles: triagePaths })
  if (noteRes?.preInit) {
    result.activeTopic = {
      topicId: noteRes.topicId,
      decisions: noteRes.preInit.decisions ?? [],
      deadEnds: noteRes.preInit.deadEnds ?? [],
    }
  }
  if (cli.json) {
    process.stdout.write(`${JSON.stringify(withNextSteps(result, steps, { repoRoot: mainRoot }), null, 2)}\n`)
  } else {
    process.stdout.write(`分流结论：Case ${result.caseType} (${result.action}) | 推荐入口: ${result.recommendedEntry}${result.sandboxPocAllowed ? ' (可 --sandbox 探路)' : ''}${result.blocked ? ' [BLOCKED]' : ''}\n`)
    process.stdout.write(`- 门型: ${result.doorType} | 规划内审档位: ${result.critiqueTier} | 规划态: ${result.planMode}\n- 理由: ${result.reason}\n`)
    process.stdout.write(`- 必建文档: ${result.docsRequired.join(', ') || '无 (0 文档)'}\n`)
    process.stdout.write(`- Red-Green 回归测试: ${result.redGreenRequired ? '强制' : '不需要'} | 独立审查: ${result.needsReview ? '需要' : '低风险免除'}\n`)
    for (const w of result.coupledSyncWarnings ?? []) {
      process.stdout.write(`  * 联动提醒: 触及 ${w.touchedTriggers.join(', ')} -> 检查同步 ${w.expectedCompanions.join(', ')}\n`)
    }
    const radarLines = formatConcurrencyRadarLines(result.concurrencyRadar)
    if (radarLines.length > 0) process.stdout.write(`${radarLines.join('\n')}\n`)
    const briefLines = formatContextBriefLines(result.contextBrief)
    if (briefLines.length > 0) process.stdout.write(`${briefLines.join('\n')}\n`)
    printNextStep(steps, { repoRoot: mainRoot })
  }
  return 0
}

function parseBriefFeatureSpecs(rawAffected, rawAdded, rawRemoved) {
  const affectedFeatures = []
  const featureChanges = {}
  for (const raw of rawAffected) {
    const s = String(raw ?? '').trim()
    if (!s) continue
    const eqIdx = s.indexOf('=')
    if (eqIdx === 0) {
      throw Object.assign(new Error(`INVALID_FEATURE_CHANGE: --affected-feature 缺少模块 ID："${s}"`), { code: 'INVALID_FEATURE_CHANGE', exitCode: EXIT.USAGE })
    }
    if (eqIdx < 0) {
      affectedFeatures.push(s)
      continue
    }
    const id = s.slice(0, eqIdx).trim()
    const body = s.slice(eqIdx + 1).trim()
    if (!id) throw Object.assign(new Error(`INVALID_FEATURE_CHANGE: --affected-feature 缺少模块 ID："${s}"`), { code: 'INVALID_FEATURE_CHANGE', exitCode: EXIT.USAGE })
    affectedFeatures.push(id)
    const arrowMatch = /^(.*?)\s*(?:->|=>|::)\s*(.*)$/.exec(body)
    if (arrowMatch && arrowMatch[1].trim() && arrowMatch[2].trim()) {
      featureChanges[id] = { state: 'modified', before: arrowMatch[1].trim(), after: arrowMatch[2].trim(), note: body }
    } else if (body) {
      featureChanges[id] = { state: 'modified', note: body }
    }
  }
  const validFeatureId = (id) => /^[a-z0-9][a-z0-9._-]{0,79}$/i.test(id) && !id.includes('..')
  const addedFeatures = []
  for (const raw of rawAdded) {
    const parts = String(raw ?? '').split('|').map((x) => x.trim())
    if (parts.length < 4 || !parts[0] || !parts[1] || !parts[2] || !validFeatureId(parts[0])) {
      throw Object.assign(new Error(`INVALID_FEATURE_CHANGE: --add-feature 须为 "id|domain|title|summary[|dependsOnCsv]"，收到："${raw}"`), { code: 'INVALID_FEATURE_CHANGE', exitCode: EXIT.USAGE })
    }
    addedFeatures.push({
      id: parts[0], domain: parts[1], title: parts[2], summary: parts[3],
      dependsOn: parts[4] ? parts[4].split(',').map((x) => x.trim()).filter(Boolean) : [],
    })
  }
  const removedFeatures = []
  for (const raw of rawRemoved) {
    const parts = String(raw ?? '').split('|').map((x) => x.trim())
    if (parts.length < 2 || !parts[0] || !parts[1] || !validFeatureId(parts[0])) {
      throw Object.assign(new Error(`INVALID_FEATURE_CHANGE: --remove-feature 须为 "id|reason[|replacementId]"，收到："${raw}"`), { code: 'INVALID_FEATURE_CHANGE', exitCode: EXIT.USAGE })
    }
    removedFeatures.push({ id: parts[0], reason: parts[1], ...(parts[2] ? { replacementId: parts[2] } : {}) })
  }
  return { affectedFeatures, featureChanges, addedFeatures, removedFeatures }
}

export async function handleBriefSubcommand({ opts, cli, repoRoot, mainRoot }) {
  const {
    emitShowUserNotice,
    formatShowUserNotice,
    getVisualBriefSummary,
    readBriefSidecar,
    sanitizeBriefKey,
    upsertVisualBrief,
  } = await import('../../lib/visual/index.mjs')
  const topicId = opts.topic ? normalizeTopicId(opts.topic) : null
  const taskId = opts.task ? sanitizeTaskId(opts.task) : null
  const ledger = taskId ? readTaskLedger(mainRoot, taskId) : null
  const effectiveWorkRoot = ledger?.worktreePath ? resolve(mainRoot, ledger.worktreePath) : repoRoot

  const title = opts.title ?? null
  const verdict = opts.verdict ?? null
  const rawAffected = opts['affected-feature'] ?? []
  const rawAdded = opts['add-feature'] ?? []
  const rawRemoved = opts['remove-feature'] ?? []
  const { affectedFeatures, featureChanges, addedFeatures, removedFeatures } = parseBriefFeatureSpecs(rawAffected, rawAdded, rawRemoved)
  const flowDeltas = opts['flow-delta'] ?? []
  const prototypesToAdd = opts.prototype ?? []
  const removePrototypeIds = opts['remove-prototype'] ?? []
  const selectPrototypeId = opts['select-prototype'] ?? null
  const sourceSkill = opts['source-skill'] ?? ''
  const prDiffBase = opts['pr-diff-base'] ? String(opts['pr-diff-base']).trim() : null
  const parentBriefRaw = opts['parent-brief'] ? String(opts['parent-brief']).trim() : null
  const parentBriefKey = parentBriefRaw ? sanitizeBriefKey(parentBriefRaw) : undefined
  const confirm = Boolean(opts.confirm)
  const openBrowser = Boolean(opts['open-browser'])

  const briefDecisions = Array.isArray(opts.decision) ? opts.decision : (opts.decision ? [opts.decision] : [])
  const hasMutation = Boolean(
    title || verdict || confirm || selectPrototypeId || sourceSkill || prDiffBase || parentBriefKey
    || rawAffected.length > 0 || rawAdded.length > 0 || rawRemoved.length > 0
    || flowDeltas.length > 0 || prototypesToAdd.length > 0 || removePrototypeIds.length > 0
    || briefDecisions.length > 0 || (opts.exclude?.length ?? 0) > 0 || (opts.open?.length ?? 0) > 0,
  )

  const sess = readSessionState(mainRoot)
  const briefTopicMatch = matchTopicForContext(sess?.topics, { topic: topicId, taskId, worktreePath: effectiveWorkRoot })
  const resolvedTopic = topicId || (!taskId ? (briefTopicMatch.matchedKey ?? null) : null)
  const resolvedKey = sanitizeBriefKey(
    ledger?.briefKey
    || taskId
    || (resolvedTopic && sess?.topics?.[resolvedTopic]?.briefKey)
    || resolvedTopic
    || (opts._[0] ? String(opts._[0]) : null)
    || 'default',
  )

  const existing = readBriefSidecar(mainRoot, resolvedKey)
  if (!hasMutation && !existing && !topicId && !taskId && !opts._[0]) {
    const latest = getVisualBriefSummary(mainRoot, { workRoot: effectiveWorkRoot })
    if (!latest) {
      const emptyOut = { ok: true, exists: false, visualBrief: null, message: '当前尚无仓外 Living Visual Brief；请传入 --topic <id> 或 --task <id> 创建。' }
      if (cli.json) process.stdout.write(`${JSON.stringify(emptyOut, null, 2)}\n`)
      else process.stdout.write(`${emptyOut.message}\n`)
      return 0
    }
    const browserRes = openBrowser ? openInBrowser(latest.htmlUri) : null
    const out = { ok: true, exists: true, visualBrief: latest, ...(browserRes ? { browser: browserRes } : {}) }
    if (cli.json) process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
    else process.stdout.write(`Living Visual Brief [${latest.briefKey}] (${latest.confirmedState}): ${latest.htmlUri}\n`)
    return 0
  }

  const effectivePrBase = prDiffBase || existing?.prDiffBase || null
  let prDiff = null
  if (effectivePrBase) {
    try {
      prDiff = await computePrDiffContext(effectiveWorkRoot, { baseRef: effectivePrBase })
    } catch { prDiff = null }
  }

  const res = upsertVisualBrief(mainRoot, {
    workRoot: effectiveWorkRoot,
    briefKey: resolvedKey,
    kind: existing?.kind ?? (taskId ? 'task' : 'topic'),
    ...(parentBriefKey !== undefined ? { parentBriefKey } : {}),
    ...(prDiffBase ? { prDiffBase } : {}),
    prDiff,
    topicId: resolvedTopic,
    taskId,
    title: title ?? existing?.title ?? resolvedKey,
    verdict: verdict ?? undefined,
    affectedFeatures,
    featureChanges,
    addedFeatures,
    removedFeatures,
    flowDeltas,
    decisions: briefDecisions,
    nonGoals: opts.exclude ?? [],
    openQuestions: opts.open ?? [],
    prototypesToAdd,
    removePrototypeIds,
    selectPrototypeId,
    sourceSkill,
    confirm,
  })

  const browserRes = openBrowser ? openInBrowser(res.htmlUri) : null
  const showUserNotice = formatShowUserNotice({ stage: 'brief', brief: res.summary, title: res.sidecar.title })
  const payload = {
    ok: true,
    briefKey: res.briefKey,
    visualBrief: res.summary,
    ...(showUserNotice ? { showUserNotice } : {}),
    sidecar: res.sidecar,
    liveProjection: res.liveProjection,
    bytes: res.bytes,
    ...(prDiff ? { prDiff: { range: prDiff.range, materialFiles: prDiff.materialFiles, degraded: prDiff.degraded } } : {}),
    ...(browserRes ? { browser: browserRes } : {}),
  }

  const topicTriage = (resolvedTopic && sess?.topics?.[resolvedTopic]?.triage)
    || (existing?.topicId && sess?.topics?.[existing.topicId]?.triage)
    || sess?.triage
    || null
  const topicRecommended = topicTriage?.recommendedEntry
    || (topicTriage?.caseType === 3 && topicTriage?.doorType === 'two-way' ? 'sandbox' : null)
  const confirmedNext = topicRecommended === 'sandbox'
    ? [{ skill: 'dev-flow', text: `简报已确认（sandbox 分流），可直接进入隔离沙箱迭代：${formatSkillCliCommand(mainRoot, 'flow', `start --sandbox --task ${taskId || res.briefKey} --slug ${res.briefKey} --agent <id>`)}` }]
    : [{ skill: 'dev-plan', text: '简报已确认，可继续执行 doc-plan.mjs init 或 next --handoff。' }]
  const nextSteps = res.summary.confirmedState !== 'confirmed'
    ? (selectPrototypeId && topicRecommended === 'sandbox'
        ? [{ skill: 'dev-flow', text: `已选定原型，可确认快照或直接进隔离沙箱：${formatSkillCliCommand(mainRoot, 'flow', `start --sandbox --task ${taskId || res.briefKey} --slug ${res.briefKey} --agent <id>`)}` }]
        : [{ skill: 'dev-plan', text: `确认简报快照：${formatSkillCliCommand(mainRoot, 'plan', `brief --${taskId ? `task ${taskId}` : `topic ${res.briefKey}`} --confirm`)}` }])
    : confirmedNext

  if (cli.json) {
    process.stdout.write(`${JSON.stringify(withNextSteps(payload, nextSteps, { repoRoot: mainRoot }), null, 2)}\n`)
  } else {
    process.stdout.write(`Living Visual Brief [${res.briefKey}] (${res.summary.confirmedState}, ${res.bytes} B)\n`)
    process.stdout.write(`- HTML: ${res.htmlUri}\n`)
    process.stdout.write(`- Prototypes: ${res.summary.prototypeCount}${res.summary.selectedPrototypeId ? ` (selected=${res.summary.selectedPrototypeId})` : ''}\n`)
    if (showUserNotice) emitShowUserNotice(showUserNotice, { json: false })
    printNextStep(nextSteps, { repoRoot: mainRoot })
  }
  return 0
}

/** `doc-plan approve` 前置异步 Brief 懒加载桥：交互审批文档自动补渲/刷新仓外 Brief，保持 `approveSpec` 纯同步。 */
export async function prepareApproveBriefState({ repoRoot, mainRoot, file, taskId = null } = {}) {
  if (!file || !mainRoot) return null
  try {
    const raw = readTextSafe(resolve(repoRoot || mainRoot, file)) ?? readTextSafe(resolve(mainRoot, file)) ?? ''
    const fm = parseDocFrontmatter(raw)?.data ?? {}
    const kind = String(fm.kind ?? '').toLowerCase()
    const isInteractiveTarget = kind === 'spec' || kind === 'prd' || kind === 'tdd'
      || /docs\/(?:specs|prd)\//i.test(String(file).replace(/\\/g, '/'))
    if (!isInteractiveTarget) return null
    const { ensureBriefForApprove } = await import('../../lib/visual/index.mjs')
    return ensureBriefForApprove({ mainRoot, workRoot: repoRoot || mainRoot, file, taskId })
  } catch {
    return null
  }
}

/** `doc-plan approve` 后置异步 Brief 确认桥：在人类批准落盘后原子写入 `confirmedFingerprint` 并重渲 HTML。 */
export async function syncApprovedBriefConfirmation({ repoRoot, mainRoot, file, taskId = null, briefState = null } = {}) {
  if (!briefState?.briefKey || !mainRoot) return null
  try {
    const { confirmBriefForApprove } = await import('../../lib/visual/index.mjs')
    return confirmBriefForApprove({ mainRoot, workRoot: repoRoot || mainRoot, briefKey: briefState.briefKey, file, taskId })
  } catch {
    return null
  }
}
