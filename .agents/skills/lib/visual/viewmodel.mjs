/**
 * visual/viewmodel.mjs —— 单向只读 VisualViewModel v1 构建器与严格单调状态优先级内核。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），零仓内 HTML 写入。
 * 产出 2+1 真实数据视图：
 *   1. `dependencyGraph`（域-模块 4 态依赖图）；
 *   2. `blueprint`（变更蓝图与决策卡）；
 *   3. `churnHotspots`（Git Churn 热点树）。
 */

import { existsSync, mkdirSync } from 'node:fs'
import { basename, isAbsolute, join, resolve } from 'node:path'

import { formatClickableFileUri } from '../cli-envelope.mjs'
import { parseDocFrontmatter } from '../doc-frontmatter.mjs'
import { FEATURE_MAP_REL, readFeatureMapStatus } from '../feature-map.mjs'
import { computeFeatureMapFingerprint } from '../feature-map-graph.mjs'
import { resolveCommonGitDir } from '../git-fast.mjs'
import { posixPath, resolveFlowStateRoot, writeAtomic } from '../git.mjs'
import { isPlanDocApproved } from '../plan-index.mjs'
import { resolveRepoAdapter } from '../repo-adapter.mjs'
import { analyzeRepoStaticSync } from '../static-analyzer.mjs'
import { renderVisualViewModelHtml } from './render.mjs'

export const VISUAL_VIEWMODEL_SCHEMA_VERSION = 1

export const VISUAL_STATE_PRIORITY = Object.freeze({
  draft: 0,
  confirmed: 1,
  stale: 2,
  approved: 3,
  implementing: 4,
  in_review: 5,
  merged: 6,
})

const VERDICT_LABELS = Object.freeze({
  'zh-CN': Object.freeze({
    merged: { status: '已完成', tone: 'pass' },
    in_review: { status: '审查中', tone: 'pass' },
    implementing: { status: '实施中', tone: 'pass' },
    approved: { status: '已批准', tone: 'pass' },
    stale: { status: '待重审', tone: 'warn' },
    confirmed: { status: '已确认', tone: 'pass' },
    draft: { status: '草稿', tone: 'warn' },
  }),
  en: Object.freeze({
    merged: { status: 'Merged', tone: 'pass' },
    in_review: { status: 'In Review', tone: 'pass' },
    implementing: { status: 'Implementing', tone: 'pass' },
    approved: { status: 'Approved', tone: 'pass' },
    stale: { status: 'Needs Review', tone: 'warn' },
    confirmed: { status: 'Confirmed', tone: 'pass' },
    draft: { status: 'Draft', tone: 'warn' },
  }),
})

const ACTIVE_LEDGER_IMPLEMENTING = new Set(['implementing', 'started', 'verified', 'finalized'])
const ACTIVE_LEDGER_REVIEW = new Set(['in_review', 'submitted', 'local-ready', 'awaiting-upstream-merge'])
const TERMINAL_LEDGER_MERGED = new Set(['merged', 'cleaned'])

/** 解析视觉界面语言（支持 `zh-CN` / `en`，`auto` 时回读适配器配置并默认 `zh-CN`）。 */
export function resolveVisualLocale(repoRoot = null, explicitLocale = null) {
  const raw = String(explicitLocale ?? '').trim().toLowerCase()
  if (raw === 'en' || raw.startsWith('en-')) return 'en'
  if (raw === 'zh' || raw.startsWith('zh-')) return 'zh-CN'
  if (repoRoot) {
    try {
      const adapter = resolveRepoAdapter(repoRoot)
      const loc = String(adapter?.locale ?? '').trim().toLowerCase()
      if (loc === 'en' || loc.startsWith('en-')) return 'en'
    } catch { /* fallback default */ }
  }
  return 'zh-CN'
}

function makeVerdict(state, locale) {
  const lang = locale === 'en' ? 'en' : 'zh-CN'
  const meta = VERDICT_LABELS[lang][state] ?? VERDICT_LABELS[lang].draft
  return {
    state,
    status: meta.status,
    tone: meta.tone,
    priority: VISUAL_STATE_PRIORITY[state] ?? 0,
  }
}

/**
 * 严格单调生命周期状态优先级裁决：
 * `merged/cleaned > in_review/submitted/local-ready > implementing/started/verified/finalized > approved > stale（仅未批准规划态）> confirmed > draft`。
 * 显式忽略 `finalize` 写入的 Todo `done` 对未审状态的污染。
 */
export function resolveBriefVerdictMeta({
  relevantDocs = [],
  ledger = null,
  confirmedState = 'draft',
  briefKind = '',
  childSlices = [],
  locale = 'zh-CN',
} = {}) {
  const lang = locale === 'en' ? 'en' : 'zh-CN'
  const docs = Array.isArray(relevantDocs) ? relevantDocs : []
  const prdDoc = docs.find((d) => d?.kind === 'prd') || null
  const specDoc = docs.find((d) => d?.kind === 'spec') || null
  const slices = Array.isArray(childSlices) ? childSlices : []
  const isMultiSpecPrd = Boolean(prdDoc && (prdDoc.data?.multi_spec === true || String(prdDoc.data?.multi_spec).toLowerCase() === 'true'))

  if (briefKind === 'master-prd' || isMultiSpecPrd) {
    const prdSt = String(prdDoc?.status ?? prdDoc?.data?.status ?? '').trim().toLowerCase()
    const prdTerminal = Boolean(prdDoc && (prdDoc.archived || ['implemented', 'merged'].includes(prdSt)))
    if (slices.length > 0) {
      const stOf = (s) => String(s?.status ?? '').trim().toLowerCase()
      const isMergedSlice = (s) => Boolean(s?.done) || ['implemented', 'merged', 'cleaned'].includes(stOf(s))
      const isRunningSlice = (s) => !isMergedSlice(s) && [
        'implementing', 'started', 'verified', 'finalized', 'in_review', 'submitted', 'local-ready', 'awaiting-upstream-merge', 'active',
      ].includes(stOf(s))
      const doneCnt = slices.filter(isMergedSlice).length
      if (doneCnt === slices.length && prdTerminal) return makeVerdict('merged', lang)
      if (doneCnt > 0 || slices.some(isRunningSlice)) return makeVerdict('implementing', lang)
      if (slices.every((s) => stOf(s) === 'approved') || prdSt === 'approved' || (prdDoc && isPlanDocApproved(prdDoc))) {
        return makeVerdict('approved', lang)
      }
    } else {
      if (prdTerminal) return makeVerdict('merged', lang)
      if (prdSt === 'approved' || (prdDoc && isPlanDocApproved(prdDoc))) return makeVerdict('approved', lang)
      if (prdSt === 'active') return makeVerdict('implementing', lang)
    }
    if (confirmedState === 'stale') return makeVerdict('stale', lang)
    if (confirmedState === 'confirmed') return makeVerdict('confirmed', lang)
    return makeVerdict('draft', lang)
  }

  const ledSt = String(ledger?.status ?? '').trim().toLowerCase()
  const primary = specDoc || prdDoc || docs.find((d) => d?.kind === 'todo') || docs[0] || null
  const primaryIsTodo = String(primary?.kind ?? '').toLowerCase() === 'todo'
  const docSt = String(primary?.status ?? primary?.data?.status ?? '').trim().toLowerCase()
  const hasActiveUnmergedLedger = ACTIVE_LEDGER_REVIEW.has(ledSt) || ACTIVE_LEDGER_IMPLEMENTING.has(ledSt)

  // Tier 6: merged / cleaned（绝不因 Todo done 提前标已完成）
  if (TERMINAL_LEDGER_MERGED.has(ledSt)) return makeVerdict('merged', lang)
  if (!hasActiveUnmergedLedger && !primaryIsTodo && (primary?.archived || ['implemented', 'merged'].includes(docSt))) {
    return makeVerdict('merged', lang)
  }

  // Tier 5: in_review / submitted / local-ready
  if (ACTIVE_LEDGER_REVIEW.has(ledSt)) return makeVerdict('in_review', lang)
  if (!primaryIsTodo && ['in_review', 'submitted', 'local-ready'].includes(docSt)) {
    return makeVerdict('in_review', lang)
  }

  // Tier 4: implementing / started / verified / finalized
  if (ACTIVE_LEDGER_IMPLEMENTING.has(ledSt)) return makeVerdict('implementing', lang)
  if (!primaryIsTodo && ['implementing', 'started', 'verified', 'finalized'].includes(docSt)) {
    return makeVerdict('implementing', lang)
  }

  // Tier 3: approved（已批准状态绝不被 stale 覆写）
  if (docSt === 'approved' || (primary && isPlanDocApproved(primary))) {
    return makeVerdict('approved', lang)
  }

  // Tier 2: stale（仅未批准规划态允许生效）
  if (confirmedState === 'stale') return makeVerdict('stale', lang)
  // Tier 1: confirmed
  if (confirmedState === 'confirmed') return makeVerdict('confirmed', lang)
  // Tier 0: draft
  return makeVerdict('draft', lang)
}

/** 从受管规划文档集合提取目标、非目标、已拍板决策、验收清单与影响路径。 */
export function extractCompactPlanProjection({ relevantDocs = [], featureMap = null, manualFeatureChanges = {}, prDiff = null } = {}) {
  const goals = []
  const nonGoals = []
  const decisions = []
  const criteria = []
  const scopeFiles = []
  const seenGoals = new Set()
  const seenNonGoals = new Set()
  const seenDecisions = new Set()
  const seenCriteria = new Set()
  const seenScope = new Set()
  let specSummaryLine = ''

  const pushUniq = (arr, set, val, max = 20) => {
    const clean = String(val ?? '').trim()
    if (!clean || set.has(clean) || arr.length >= max) return
    set.add(clean)
    arr.push(clean)
  }

  for (const doc of Array.isArray(relevantDocs) ? relevantDocs : []) {
    const text = String(doc?.text ?? '')
    const data = doc?.data ?? parseDocFrontmatter(text)?.data ?? {}
    if (Array.isArray(data.scope_files)) {
      for (const f of data.scope_files) pushUniq(scopeFiles, seenScope, posixPath(String(f ?? '')).replace(/^\.\//, ''), 120)
    }
    const lines = text.replace(/\r\n/g, '\n').split('\n')
    for (const line of lines) {
      const mSummary = /^-\s+\*\*(?:变更一句话|要改什么|目标)\*\*\s*[:：]\s*(.+)$/.exec(line.trim())
      if (mSummary) {
        if (!specSummaryLine) specSummaryLine = mSummary[1].trim()
        pushUniq(goals, seenGoals, mSummary[1].trim(), 12)
      }
      const mNonGoal = /^-\s+\*\*(?:本期不做|不改什么|明确不做|非目标)\*\*\s*[:：]\s*(.+)$/.exec(line.trim())
      if (mNonGoal) pushUniq(nonGoals, seenNonGoals, mNonGoal[1].trim(), 12)
      const mDec = /(?:已定|已确认|已拍板|结论)\s*[:：]\s*(.+)$/.exec(line.trim())
      if (mDec) pushUniq(decisions, seenDecisions, mDec[1].trim().slice(0, 240), 16)
      const mCrit = /^\s*-\s*\[([ xX])\]\s+(C\d+)\s*[:：]\s*(.+)$/.exec(line)
      if (mCrit && !seenCriteria.has(mCrit[2])) {
        seenCriteria.add(mCrit[2])
        criteria.push({ id: mCrit[2], checked: mCrit[1].toLowerCase() === 'x', text: `${mCrit[2]}: ${mCrit[3].trim()}` })
      }
    }
  }

  for (const f of Array.isArray(prDiff?.materialFiles) ? prDiff.materialFiles : []) {
    pushUniq(scopeFiles, seenScope, posixPath(String(f ?? '')).replace(/^\.\//, ''), 120)
  }

  const featureList = Array.isArray(featureMap?.features) ? featureMap.features : []
  const scopeSet = new Set(scopeFiles)
  const autoModifiedFeatureIds = []
  for (const feat of featureList) {
    const refs = [...(feat?.entrypoints ?? []), ...(feat?.modules ?? []), ...(feat?.tests ?? [])]
      .map((p) => posixPath(String(p ?? '')).replace(/^\.\//, ''))
    if (refs.some((r) => scopeSet.has(r))) autoModifiedFeatureIds.push(feat.id)
  }

  return {
    specSummaryLine,
    goals,
    nonGoals,
    decisions,
    criteria,
    scopeFiles,
    autoModifiedFeatureIds,
    mergedFeatureChanges: { ...(manualFeatureChanges ?? {}) },
  }
}

function buildDependencyGraphView(featureMap, diffOverlay = {}, analysis = null) {
  const rawDomains = Array.isArray(featureMap?.domains) ? featureMap.domains : []
  const rawFeatures = Array.isArray(featureMap?.features) ? featureMap.features : []
  const domainTitleMap = new Map(rawDomains.map((d) => [String(d.id), String(d.title || d.id)]))

  const addedNodes = Array.isArray(diffOverlay?.addedNodes) ? diffOverlay.addedNodes : []
  const removedList = Array.isArray(diffOverlay?.removed) ? diffOverlay.removed : []
  const modifiedSet = new Set(Array.isArray(diffOverlay?.modified) ? diffOverlay.modified : [])
  const impactedSet = new Set(Array.isArray(diffOverlay?.impacted) ? diffOverlay.impacted : [])
  const removedMap = new Map(removedList.map((r) => [typeof r === 'string' ? r : r?.id, r]))
  const featureChanges = diffOverlay?.featureChanges && typeof diffOverlay.featureChanges === 'object' ? diffOverlay.featureChanges : {}

  const nodes = []
  const seenIds = new Set()

  for (const f of rawFeatures) {
    const id = String(f?.id ?? '').trim()
    if (!id || seenIds.has(id)) continue
    seenIds.add(id)
    const domain = String(f.domain || 'core')
    const fc = featureChanges[id] || null
    let diffState = 'context'
    if (removedMap.has(id) || fc?.state === 'removed') diffState = 'removed'
    else if (modifiedSet.has(id) || fc?.state === 'modified') diffState = 'modified'
    else if (impactedSet.has(id) || fc?.state === 'impacted') diffState = 'impacted'
    nodes.push({
      id,
      title: String(f.title || f.name || id),
      domain,
      domainTitle: domainTitleMap.get(domain) || domain,
      diffState,
      description: String(f.description || f.summary || ''),
      entrypoints: Array.isArray(f.entrypoints) ? f.entrypoints.slice(0, 6) : [],
      modules: Array.isArray(f.modules) ? f.modules.slice(0, 12) : [],
      dependsOn: Array.isArray(f.dependsOn) ? f.dependsOn.filter(Boolean) : [],
      changeDetail: fc,
    })
  }

  for (const add of addedNodes) {
    const id = String(add?.id ?? '').trim()
    if (!id || seenIds.has(id)) continue
    seenIds.add(id)
    const domain = String(add.domain || 'planned')
    nodes.push({
      id,
      title: String(add.title || id),
      domain,
      domainTitle: domainTitleMap.get(domain) || domain,
      diffState: 'added',
      description: String(add.summary || add.description || ''),
      entrypoints: [],
      modules: [],
      dependsOn: Array.isArray(add.dependsOn) ? add.dependsOn.filter(Boolean) : [],
      changeDetail: featureChanges[id] || { state: 'added', note: add.summary || '' },
    })
  }

  const nodeIdSet = new Set(nodes.map((n) => n.id))
  const edges = []
  const reverseDeps = new Map()
  for (const n of nodes) {
    for (const dep of n.dependsOn) {
      if (!nodeIdSet.has(dep) || dep === n.id) continue
      edges.push({ from: n.id, to: dep, kind: 'dependsOn' })
      if (!reverseDeps.has(dep)) reverseDeps.set(dep, [])
      reverseDeps.get(dep).push(n.id)
    }
  }

  // 自动传播 1 跳下游波及态（仅将受影响 context 节点标为 impacted）
  for (const n of nodes) {
    if (n.diffState !== 'modified' && n.diffState !== 'removed') continue
    for (const downstreamId of reverseDeps.get(n.id) ?? []) {
      const target = nodes.find((x) => x.id === downstreamId)
      if (target && target.diffState === 'context') target.diffState = 'impacted'
    }
  }

  const domainIds = [...new Set([...rawDomains.map((d) => String(d.id)), ...nodes.map((n) => n.domain)])]
  const domains = domainIds.map((id) => ({
    id,
    title: domainTitleMap.get(id) || id,
    nodeCount: nodes.filter((n) => n.domain === id).length,
  })).filter((d) => d.nodeCount > 0)

  const overlayCounts = { added: 0, modified: 0, removed: 0, impacted: 0, context: 0 }
  for (const n of nodes) overlayCounts[n.diffState] = (overlayCounts[n.diffState] ?? 0) + 1

  const cycles = Array.isArray(analysis?.cycles) ? analysis.cycles.slice(0, 20) : []
  return { domains, nodes, edges, cycles, overlayCounts }
}

function buildChurnHotspotsView(analysis = null, featureMap = null) {
  const cycleFiles = new Set()
  for (const cyc of Array.isArray(analysis?.cycles) ? analysis.cycles : []) {
    const members = Array.isArray(cyc) ? cyc : (Array.isArray(cyc?.nodes) ? cyc.nodes : [])
    for (const p of members) {
      const clean = posixPath(String(p ?? '')).replace(/^\.\//, '')
      if (clean) cycleFiles.add(clean)
    }
  }
  const featByFile = new Map()
  for (const f of Array.isArray(featureMap?.features) ? featureMap.features : []) {
    for (const rel of [...(f?.entrypoints ?? []), ...(f?.modules ?? [])]) {
      const clean = posixPath(String(rel ?? '')).replace(/^\.\//, '')
      if (clean && !featByFile.has(clean)) featByFile.set(clean, String(f.domain || 'core'))
    }
  }

  const churnMap = analysis?.churn && typeof analysis.churn === 'object' ? analysis.churn : {}
  const couplingMap = analysis?.coupling && typeof analysis.coupling === 'object' ? analysis.coupling : {}
  const byPath = new Map()

  for (const node of Array.isArray(analysis?.nodes) ? analysis.nodes : []) {
    const cleanRel = posixPath(String(node?.relPath ?? node?.id ?? '')).replace(/^\.\//, '')
    if (!cleanRel) continue
    const coup = couplingMap[cleanRel]
    const ch = churnMap[cleanRel]
    const churn = Number(node.churnCommits ?? (typeof ch === 'object' ? ch?.commits : ch) ?? 0) || 0
    const lineCount = Number(node.lines ?? node.lineCount ?? 0) || 0
    const fanIn = Number(node.fanIn ?? coup?.fanIn ?? 0) || 0
    const fanOut = Number(node.fanOut ?? coup?.fanOut ?? 0) || 0
    const isCycleMember = Boolean(node.inCycle || coup?.inCycle || cycleFiles.has(cleanRel))
    byPath.set(cleanRel, { churn, lineCount, fanIn, fanOut, isCycleMember })
  }

  for (const [rel, ch] of Object.entries(churnMap)) {
    const cleanRel = posixPath(rel).replace(/^\.\//, '')
    if (!cleanRel || byPath.has(cleanRel)) continue
    const churn = Number(typeof ch === 'object' ? (ch?.commits ?? ch?.churn ?? 0) : ch) || 0
    const coup = couplingMap[cleanRel]
    if (churn <= 0 && !coup) continue
    byPath.set(cleanRel, {
      churn,
      lineCount: 0,
      fanIn: Number(coup?.fanIn ?? 0) || 0,
      fanOut: Number(coup?.fanOut ?? 0) || 0,
      isCycleMember: Boolean(coup?.inCycle || cycleFiles.has(cleanRel)),
    })
  }

  const filesObj = analysis?.files && typeof analysis.files === 'object' ? analysis.files : {}
  for (const [rel, meta] of Object.entries(filesObj)) {
    const cleanRel = posixPath(rel).replace(/^\.\//, '')
    if (!cleanRel || !meta || typeof meta !== 'object' || byPath.has(cleanRel)) continue
    byPath.set(cleanRel, {
      churn: Number(meta.churn ?? meta.commits ?? meta.gitChurn ?? 0) || 0,
      lineCount: Number(meta.lineCount ?? meta.lines ?? 0) || 0,
      fanIn: Number(meta.fanIn ?? 0) || 0,
      fanOut: Number(meta.fanOut ?? 0) || 0,
      isCycleMember: Boolean(meta.inCycle || cycleFiles.has(cleanRel)),
    })
  }

  const items = []
  for (const [cleanRel, meta] of byPath.entries()) {
    const score = meta.churn * 3 + meta.fanIn * 2 + Math.round(meta.lineCount / 100)
    items.push({
      path: cleanRel,
      domain: featByFile.get(cleanRel) || cleanRel.split('/')[0] || 'root',
      churn: meta.churn,
      lineCount: meta.lineCount,
      fanIn: meta.fanIn,
      fanOut: meta.fanOut,
      score,
      isCycleMember: meta.isCycleMember,
    })
  }
  items.sort((a, b) => b.churn - a.churn || b.score - a.score || a.path.localeCompare(b.path))
  const topItems = items.slice(0, 40)
  const maxChurn = topItems.reduce((m, it) => Math.max(m, it.churn), 0)
  return { totalFiles: items.length, maxChurn, items: topItems }
}

/** 构建严格单向只读 VisualViewModel v1（2+1 真实数据视图 + 严格单调状态 + i18n）。 */
export function buildVisualViewModel({
  repoRoot = null,
  mode = 'architecture',
  locale = null,
  title = '',
  repoName = '',
  featureMap = null,
  featureMapSha256 = '',
  analysis = null,
  diffOverlay = {},
  brief = null,
  verdict = null,
  telemetrySpans = null,
} = {}) {
  const resolvedLocale = resolveVisualLocale(repoRoot, locale)
  const fm = featureMap && typeof featureMap === 'object' ? featureMap : { version: 2, domains: [], features: [] }
  const fp = featureMapSha256 || computeFeatureMapFingerprint(fm)
  const resolvedRepoName = String(repoName || fm.repoName || fm.project || (repoRoot ? basename(resolve(repoRoot)) : 'project')).trim()
  const resolvedTitle = String(title || (resolvedLocale === 'en' ? `${resolvedRepoName} — Architecture & Change View` : `${resolvedRepoName} — 架构与变更视图`)).trim()

  const dependencyGraph = buildDependencyGraphView(fm, diffOverlay, analysis)
  const churnHotspots = buildChurnHotspotsView(analysis, fm)
  const blueprint = {
    kind: brief?.kind || (mode === 'visual-brief' ? 'task' : 'architecture'),
    confirmedState: brief?.confirmedState || 'draft',
    summary: String(brief?.summary || verdict?.summary || ''),
    goals: Array.isArray(brief?.goals) ? brief.goals : [],
    nonGoals: Array.isArray(brief?.nonGoals) ? brief.nonGoals : [],
    decisions: Array.isArray(brief?.decisions) ? brief.decisions : [],
    openQuestions: Array.isArray(brief?.openQuestions) ? brief.openQuestions : [],
    pendingDecisions: Array.isArray(brief?.pendingDecisions) ? brief.pendingDecisions : [],
    criteria: Array.isArray(brief?.criteria) ? brief.criteria : [],
    scopeFiles: Array.isArray(brief?.scopeFiles) ? brief.scopeFiles : [],
    flowDeltas: Array.isArray(brief?.flowDeltas) ? brief.flowDeltas : [],
    childSlices: Array.isArray(brief?.childSlices) ? brief.childSlices : [],
    critiqueRounds: Array.isArray(brief?.critiqueRounds) ? brief.critiqueRounds : [],
    activeWorktrees: Array.isArray(brief?.activeWorktrees) ? brief.activeWorktrees : [],
    prototypes: Array.isArray(brief?.prototypes) ? brief.prototypes : [],
    nav: brief?.nav || { parentBriefHref: null, childBriefLinks: [], siblingBriefLinks: [] },
  }

  const resolvedVerdict = verdict && verdict.state
    ? verdict
    : makeVerdict('draft', resolvedLocale)

  const activeTabs = [{ id: 'dependency-graph', label: resolvedLocale === 'en' ? 'Dependency Graph' : '域-模块依赖图' }]
  const hasBlueprintContent = Boolean(
    mode === 'visual-brief'
    || blueprint.goals.length > 0 || blueprint.decisions.length > 0
    || blueprint.criteria.length > 0 || blueprint.scopeFiles.length > 0,
  )
  if (hasBlueprintContent) {
    activeTabs.push({ id: 'blueprint', label: resolvedLocale === 'en' ? 'Change Blueprint' : '变更蓝图决策卡' })
  }
  if (churnHotspots.items.length > 0) {
    activeTabs.push({ id: 'churn-hotspots', label: resolvedLocale === 'en' ? 'Git Churn Hotspots' : 'Git 热点树' })
  }
  if (blueprint.prototypes.length > 0) {
    activeTabs.push({ id: 'prototypes', label: resolvedLocale === 'en' ? 'Prototypes' : '方案原型' })
  }

  return Object.freeze({
    schemaVersion: VISUAL_VIEWMODEL_SCHEMA_VERSION,
    mode,
    locale: resolvedLocale,
    repoName: resolvedRepoName,
    title: resolvedTitle,
    featureMapSha256: fp,
    verdict: {
      state: resolvedVerdict.state,
      status: resolvedVerdict.status,
      tone: resolvedVerdict.tone,
      priority: resolvedVerdict.priority ?? VISUAL_STATE_PRIORITY[resolvedVerdict.state] ?? 0,
      summary: String(verdict?.summary || blueprint.summary || ''),
    },
    overlayCounts: dependencyGraph.overlayCounts,
    activeTabs,
    ...(Array.isArray(telemetrySpans) ? { telemetrySpans } : {}),
    views: {
      dependencyGraph,
      blueprint,
      churnHotspots,
    },
  })
}

/** 解析仓外只读视觉输出路径（绝不落盘进仓库跟踪区）。 */
export function resolveOutOfRepoVisualPath(mainRoot, fileName = 'architecture-map.html') {
  const root = resolve(String(mainRoot || process.cwd()))
  const commonDir = resolveCommonGitDir(root)
  const baseDir = commonDir
    ? join(resolveFlowStateRoot(commonDir, root), 'visuals')
    : join(root, '.worktrees', '.state', 'visuals')
  return join(baseDir, basename(String(fileName || 'architecture-map.html')))
}

/** 按需仓外渲染只读架构视图（供 `verify-tools.mjs render` 显式调用，零仓内 HTML 写入）。 */
export function renderOutOfRepoArchitectureView(workRoot, {
  mainRoot = workRoot,
  outPath = null,
  locale = null,
  write = true,
  telemetrySpans = null,
} = {}) {
  const effWork = resolve(String(workRoot || process.cwd()))
  const effMain = resolve(String(mainRoot || effWork))
  const fmStatus = readFeatureMapStatus(effWork)
  if (!fmStatus.exists || fmStatus.corrupt || !fmStatus.raw) {
    return {
      ok: false,
      schemaVersion: VISUAL_VIEWMODEL_SCHEMA_VERSION,
      message: `${FEATURE_MAP_REL} 不存在或损坏，请先运行 verify-tools.mjs sync 生成功能地图`,
    }
  }
  let analysis = null
  try {
    analysis = analyzeRepoStaticSync(effWork, { cacheRoot: effMain })
  } catch { analysis = null }

  const viewModel = buildVisualViewModel({
    repoRoot: effWork,
    mode: 'architecture',
    locale,
    featureMap: fmStatus.raw,
    analysis,
    telemetrySpans,
  })
  const rendered = renderVisualViewModelHtml(viewModel)
  const targetAbs = outPath
    ? (isAbsolute(outPath) ? outPath : resolve(effWork, outPath))
    : resolveOutOfRepoVisualPath(effMain, 'architecture-map.html')

  let written = false
  if (write) {
    mkdirSync(resolve(targetAbs, '..'), { recursive: true })
    writeAtomic(targetAbs, rendered.html)
    written = true
  }
  return {
    ok: true,
    schemaVersion: VISUAL_VIEWMODEL_SCHEMA_VERSION,
    outPath: targetAbs,
    htmlUri: formatClickableFileUri(targetAbs),
    bytes: rendered.bytes,
    written,
    locale: viewModel.locale,
    featureMapSha256: viewModel.featureMapSha256,
    activeTabs: viewModel.activeTabs,
    ...(Array.isArray(telemetrySpans) ? { telemetrySpans, telemetrySpansCount: telemetrySpans.length } : {}),
    viewModel,
  }
}
