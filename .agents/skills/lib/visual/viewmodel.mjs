/**
 * visual/viewmodel.mjs —— 单向只读 VisualViewModel v2 构建器与严格单调状态优先级内核。
 *
 * 融合 10 镜头三层证据、Git Churn 热点、`H0 -> H1 -> H2` 多跳波及链、8 类角色图例、
 * 双语 Verdict（含纯架构态中性徽章）与无 `feature-map.json` 自动合成模块图。
 * 严格零第三方依赖（仅 Node 18+ 内置模块），零仓内 HTML 写入。
 */

import { existsSync, mkdirSync } from 'node:fs'
import { basename, isAbsolute, join, resolve } from 'node:path'

import { formatClickableFileUri } from '../cli-envelope.mjs'
import { FEATURE_MAP_REL, readFeatureMapStatus } from '../feature-map.mjs'
import { computeFeatureMapFingerprint } from '../feature-map-graph.mjs'
import { posixPath, resolveFlowStateRoot, writeAtomic } from '../git-core.mjs'
import { resolveCommonGitDir } from '../git-fast.mjs'
import { isPlanDocApproved } from '../plan-index.mjs'
import { resolveRepoAdapter } from '../repo-adapter.mjs'
import { analyzeRepoStaticSync } from '../static-analyzer.mjs'
import { extractPlanDocProjection } from './brief-extract.mjs'
import { DIAGRAM_TITLES, DIAGRAM_TITLES_EN, extractMultiDiagramEvidenceSync } from './evidence.mjs'
import { renderVisualViewModelHtml } from './render.mjs'
import {
  buildFeatureDependencyEdges,
  buildRoleLegend,
  classifyFeatureRole,
  computeImpactPropagation,
  resolveArchitectureEdgeMetadata,
  resolveDomainTitle,
} from './semantics.mjs'

export const VISUAL_VIEWMODEL_SCHEMA_VERSION = 2

export const VISUAL_STATE_PRIORITY = Object.freeze({
  architecture: 0,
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
    architecture: { status: '架构全景', tone: 'neutral' },
    merged: { status: '已完成', tone: 'pass' },
    in_review: { status: '审查中', tone: 'pass' },
    implementing: { status: '实施中', tone: 'pass' },
    approved: { status: '已批准', tone: 'pass' },
    stale: { status: '待重审', tone: 'warn' },
    confirmed: { status: '已确认', tone: 'pass' },
    draft: { status: '草稿', tone: 'warn' },
  }),
  en: Object.freeze({
    architecture: { status: 'Architecture', tone: 'neutral' },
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

  if (briefKind === 'master-prd' || (isMultiSpecPrd && !specDoc)) {
    const prdSt = String(prdDoc?.status ?? prdDoc?.data?.status ?? '').trim().toLowerCase()
    const prdTerminal = Boolean(prdDoc && (prdDoc.archived || ['implemented', 'done', 'merged'].includes(prdSt)))
    if (slices.length > 0) {
      const stOf = (s) => String(s?.status ?? '').trim().toLowerCase()
      const isMergedSlice = (s) => Boolean(s?.done) || ['implemented', 'done', 'merged', 'cleaned'].includes(stOf(s))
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

  if (TERMINAL_LEDGER_MERGED.has(ledSt)) return makeVerdict('merged', lang)
  if (!hasActiveUnmergedLedger && !primaryIsTodo && (primary?.archived || ['implemented', 'merged'].includes(docSt))) {
    return makeVerdict('merged', lang)
  }
  if (ACTIVE_LEDGER_REVIEW.has(ledSt)) return makeVerdict('in_review', lang)
  if (!primaryIsTodo && ['in_review', 'submitted', 'local-ready'].includes(docSt)) return makeVerdict('in_review', lang)
  if (ACTIVE_LEDGER_IMPLEMENTING.has(ledSt)) return makeVerdict('implementing', lang)
  if (!primaryIsTodo && ['implementing', 'started', 'verified', 'finalized'].includes(docSt)) return makeVerdict('implementing', lang)
  if (docSt === 'approved' || (primary && isPlanDocApproved(primary))) return makeVerdict('approved', lang)
  if (confirmedState === 'stale') return makeVerdict('stale', lang)
  if (confirmedState === 'confirmed') return makeVerdict('confirmed', lang)
  return makeVerdict('draft', lang)
}

/** 兼容入口：委托围栏免疫的 `brief-extract.mjs:extractPlanDocProjection`。 */
export function extractCompactPlanProjection(opts = {}) {
  return extractPlanDocProjection(opts)
}

function buildDependencyGraphView(featureMap, diffOverlay = {}, analysis = null, archDiagram = null, locale = 'zh-CN') {
  const rawDomains = Array.isArray(featureMap?.domains) ? featureMap.domains : []
  const rawFeatures = Array.isArray(featureMap?.features) ? featureMap.features : []
  const useSynthesized = rawFeatures.length === 0 && Array.isArray(archDiagram?.nodes) && archDiagram.nodes.length > 0

  const domainMap = new Map(rawDomains.map((d) => [String(d.id), d]))
  const domainTitleOf = (id) => resolveDomainTitle(domainMap.get(String(id)), String(id))

  const addedNodes = Array.isArray(diffOverlay?.addedNodes) ? diffOverlay.addedNodes : []
  const removedList = Array.isArray(diffOverlay?.removed) ? diffOverlay.removed : []
  const modifiedSet = new Set(Array.isArray(diffOverlay?.modified) ? diffOverlay.modified : [])
  const impactedSet = new Set(Array.isArray(diffOverlay?.impacted) ? diffOverlay.impacted : [])
  const removedMap = new Map(removedList.map((r) => [typeof r === 'string' ? r : r?.id, r]))
  const featureChanges = diffOverlay?.featureChanges && typeof diffOverlay.featureChanges === 'object' ? diffOverlay.featureChanges : {}

  const nodes = []
  const seenIds = new Set()

  if (useSynthesized) {
    for (const sn of archDiagram.nodes) {
      const id = String(sn?.id ?? '').trim()
      if (!id || seenIds.has(id)) continue
      seenIds.add(id)
      const dom = String(sn.domain || 'root')
      const fc = featureChanges[id] || null
      let diffState = 'context'
      if (removedMap.has(id) || fc?.state === 'removed') diffState = 'removed'
      else if (modifiedSet.has(id) || fc?.state === 'modified') diffState = 'modified'
      else if (impactedSet.has(id) || fc?.state === 'impacted') diffState = 'impacted'
      nodes.push({
        id,
        title: String(sn.label || id),
        domain: dom,
        domainTitle: String(sn.domainTitle || dom),
        role: sn.role || 'core',
        diffState,
        impactHop: null,
        impactPath: [],
        description: '',
        entrypoints: [],
        modules: Array.isArray(sn.files) ? sn.files.slice(0, 12) : [],
        ...(sn.inCycle ? { inCycle: true } : {}),
        ...(Array.isArray(sn.cycleMembers) && sn.cycleMembers.length > 0 ? { cycleMembers: sn.cycleMembers.slice(0, 6) } : {}),
        dependsOn: [],
        changeDetail: fc,
      })
    }
  } else {
    const truncatedKeep = archDiagram?.truncated && Array.isArray(archDiagram?.nodes) && archDiagram.nodes.length > 0
      ? new Set([
          ...archDiagram.nodes.map((n) => String(n?.id ?? '').trim()),
          ...modifiedSet,
          ...impactedSet,
          ...removedMap.keys(),
          ...Object.keys(featureChanges),
        ].filter(Boolean))
      : null
    for (const f of rawFeatures) {
      const id = String(f?.id ?? '').trim()
      if (!id || seenIds.has(id)) continue
      if (truncatedKeep && !truncatedKeep.has(id)) continue
      seenIds.add(id)
      const domain = String(f.domain || 'core')
      const fc = featureChanges[id] || null
      let diffState = 'context'
      if (removedMap.has(id) || fc?.state === 'removed') diffState = 'removed'
      else if (fc?.state === 'added') diffState = 'added'
      else if (modifiedSet.has(id) || fc?.state === 'modified') diffState = 'modified'
      else if (impactedSet.has(id) || fc?.state === 'impacted') diffState = 'impacted'
      const roleInfo = classifyFeatureRole(f, domainMap.get(domain) || null, analysis)
      nodes.push({
        id,
        title: String(f.title || f.name || id),
        domain,
        domainTitle: domainTitleOf(domain),
        role: roleInfo.id,
        diffState,
        impactHop: null,
        impactPath: [],
        description: String(f.description || f.summary || ''),
        entrypoints: Array.isArray(f.entrypoints) ? f.entrypoints.slice(0, 6) : [],
        modules: Array.isArray(f.modules) ? f.modules.slice(0, 12) : [],
        dependsOn: Array.isArray(f.dependsOn) ? f.dependsOn.filter(Boolean) : [],
        changeDetail: fc,
      })
    }
  }

  for (const add of addedNodes) {
    const id = String(add?.id ?? '').trim()
    if (!id || seenIds.has(id)) continue
    seenIds.add(id)
    const domain = String(add.domain || 'planned')
    const roleInfo = classifyFeatureRole(add, domainMap.get(domain) || null, analysis)
    nodes.push({
      id,
      title: String(add.title || id),
      domain,
      domainTitle: domainTitleOf(domain),
      role: roleInfo.id,
      diffState: 'added',
      impactHop: 0,
      impactPath: [id],
      description: String(add.summary || add.description || ''),
      entrypoints: [],
      modules: [],
      dependsOn: Array.isArray(add.dependsOn) ? add.dependsOn.filter(Boolean) : [],
      changeDetail: featureChanges[id] || { state: 'added', note: add.summary || '' },
    })
  }

  const nodeIdSet = new Set(nodes.map((n) => n.id))
  const edgeMap = new Map()
  const addEdge = (from, to, kind = 'dependsOn', source = 'declared', meta = null) => {
    if (!nodeIdSet.has(from) || !nodeIdSet.has(to) || from === to) return
    const key = `${from}->${to}`
    const prev = edgeMap.get(key)
    if (prev) {
      if (prev.source !== source) prev.source = 'both'
      if (meta?.hasFileCycle) prev.hasFileCycle = true
      if (meta?.callCount) prev.callCount = meta.callCount
      if (meta?.autoLabel && !prev.autoLabel) prev.autoLabel = meta.autoLabel
      if (meta?.label && !prev.label) prev.label = meta.label
      if (meta?.refs?.length && !prev.refs?.length) prev.refs = meta.refs
      if (meta?.callDetails?.length && !prev.callDetails?.length) prev.callDetails = meta.callDetails
      return
    }
    edgeMap.set(key, {
      from,
      to,
      kind,
      source,
      ...(meta?.hasFileCycle ? { hasFileCycle: true } : {}),
      ...(meta?.callCount ? { callCount: meta.callCount } : {}),
      ...(meta?.autoLabel ? { autoLabel: meta.autoLabel } : {}),
      ...(meta?.label ? { label: meta.label } : {}),
      ...(meta?.refs?.length ? { refs: meta.refs } : {}),
      ...(meta?.callDetails?.length ? { callDetails: meta.callDetails } : {}),
    })
  }

  if (useSynthesized) {
    for (const e of archDiagram.edges ?? []) {
      addEdge(e.from, e.to, 'imports', 'inferred', {
        hasFileCycle: Boolean(e.hasFileCycle),
        callCount: e.callCount ?? e.weight ?? 0,
        autoLabel: e.autoLabel || '',
        label: e.label || '',
        refs: e.refs || [],
      })
    }
  } else {
    for (const n of nodes) {
      for (const dep of n.dependsOn) addEdge(n.id, dep, 'dependsOn', 'declared')
    }
    const { edges: inferred } = buildFeatureDependencyEdges(rawFeatures, analysis)
    for (const inf of inferred) {
      addEdge(inf.toId, inf.fromId, 'imports', 'inferred', {
        hasFileCycle: Boolean(inf.hasFileCycle),
        callCount: inf.callCount,
        autoLabel: inf.autoLabel,
        refs: inf.refs,
        callDetails: inf.callDetails,
      })
    }
  }

  const edges = resolveArchitectureEdgeMetadata([...edgeMap.values()], featureMap, { locale })
  const directChangedIds = nodes
    .filter((n) => n.diffState === 'added' || n.diffState === 'modified' || n.diffState === 'removed')
    .map((n) => n.id)
  const prop = computeImpactPropagation(nodes, edges, directChangedIds, { maxHops: 2 })
  for (const n of nodes) {
    const hop = prop.hopById.get(n.id)
    if (hop === 0) {
      n.impactHop = 0
      n.impactPath = prop.pathById.get(n.id) || [n.id]
    } else if (hop >= 1) {
      n.impactHop = hop
      n.impactPath = prop.pathById.get(n.id) || []
      if (n.diffState === 'context') n.diffState = 'impacted'
    }
  }

  const domainIds = [...new Set([...rawDomains.map((d) => String(d.id)), ...nodes.map((n) => n.domain)])]
  const domains = domainIds
    .map((id) => ({
      id,
      name: useSynthesized ? id : domainTitleOf(id),
      title: useSynthesized ? id : domainTitleOf(id),
      nodeCount: nodes.filter((n) => n.domain === id).length,
    }))
    .filter((d) => d.nodeCount > 0)

  const overlayCounts = { added: 0, modified: 0, removed: 0, impacted: 0, context: 0 }
  for (const n of nodes) overlayCounts[n.diffState] = (overlayCounts[n.diffState] ?? 0) + 1
  const cycles = Array.isArray(analysis?.cycles) ? analysis.cycles.slice(0, 20) : []
  const roleLegend = buildRoleLegend(nodes, { locale })

  return {
    domains,
    nodes,
    edges,
    cycles,
    overlayCounts,
    roleLegend,
    propagationChains: prop.chains,
    synthesized: useSynthesized,
    truncated: Boolean(archDiagram?.truncated),
    totalNodes: Number.isFinite(archDiagram?.totalNodes) ? archDiagram.totalNodes : nodes.length,
    coverage: Number.isFinite(archDiagram?.coverage) ? archDiagram.coverage : 1,
  }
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
    byPath.set(cleanRel, {
      churn: Number(node.churnCommits ?? (typeof ch === 'object' ? ch?.commits : ch) ?? 0) || 0,
      lineCount: Number(node.lines ?? node.lineCount ?? 0) || 0,
      fanIn: Number(node.fanIn ?? coup?.fanIn ?? 0) || 0,
      fanOut: Number(node.fanOut ?? coup?.fanOut ?? 0) || 0,
      isCycleMember: Boolean(node.inCycle || coup?.inCycle || cycleFiles.has(cleanRel)),
    })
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

  const items = []
  for (const [cleanRel, meta] of byPath.entries()) {
    const score = meta.churn * 3 + meta.fanIn * 2 + Math.round(meta.lineCount / 100)
    items.push({ path: cleanRel, domain: featByFile.get(cleanRel) || cleanRel.split('/')[0] || 'root', ...meta, score })
  }
  items.sort((a, b) => b.churn - a.churn || b.score - a.score || a.path.localeCompare(b.path))
  const topItems = items.slice(0, 40)
  return { totalFiles: items.length, maxChurn: topItems.reduce((m, it) => Math.max(m, it.churn), 0), items: topItems }
}

/** 构建严格单向只读 VisualViewModel v2（10 镜头三层证据 + Churn 热点 + 机器真相蓝图 + 双语单调 Verdict）。 */
export function buildVisualViewModel({
  repoRoot = null,
  mainRoot = null,
  mode = 'architecture',
  locale = null,
  title = '',
  repoName = '',
  featureMap = null,
  featureMapSha256 = '',
  analysis = null,
  evidence = null,
  diffOverlay = {},
  brief = null,
  verdict = null,
  telemetrySpans = null,
} = {}) {
  const resolvedLocale = resolveVisualLocale(mainRoot || repoRoot, locale)
  const fm = featureMap && typeof featureMap === 'object' ? featureMap : { version: 2, domains: [], features: [] }
  const fp = featureMapSha256 || computeFeatureMapFingerprint(fm)
  const effectiveNameRoot = mainRoot || repoRoot
  const resolvedRepoName = String(repoName || fm.repoName || fm.project || (effectiveNameRoot ? basename(resolve(effectiveNameRoot)) : 'project')).trim()
  const resolvedTitle = String(title || (resolvedLocale === 'en' ? `${resolvedRepoName} — Architecture & Change View` : `${resolvedRepoName} — 架构与变更视图`)).trim()

  let resolvedEvidence = evidence
  if (!resolvedEvidence && (analysis || telemetrySpans)) {
    try {
      resolvedEvidence = extractMultiDiagramEvidenceSync(repoRoot || mainRoot || process.cwd(), {
        mainRoot: mainRoot || repoRoot,
        analysis: analysis || { repoFiles: [], nodes: [], edges: [], churn: {}, cycles: [] },
        featureMap: fm,
        telemetrySpans,
        useCache: Boolean(repoRoot || mainRoot),
      })
    } catch {
      resolvedEvidence = { activeTabs: [], skippedTabs: [], diagrams: {}, budget: null }
    }
  }
  const diagrams = resolvedEvidence?.diagrams && typeof resolvedEvidence.diagrams === 'object' ? resolvedEvidence.diagrams : {}
  const dependencyGraph = buildDependencyGraphView(fm, diffOverlay, analysis, diagrams.architecture ?? null, resolvedLocale)
  const churnHotspots = buildChurnHotspotsView(analysis, fm)

  const blueprint = {
    kind: brief?.kind || (mode === 'visual-brief' ? 'task' : 'architecture'),
    confirmedState: brief?.confirmedState || (mode === 'architecture' ? 'architecture' : 'draft'),
    summary: String(brief?.summary || verdict?.summary || ''),
    goals: Array.isArray(brief?.goals) ? brief.goals : [],
    nonGoals: Array.isArray(brief?.nonGoals) ? brief.nonGoals : [],
    decisions: Array.isArray(brief?.decisions) ? brief.decisions : [],
    structuredDecisions: Array.isArray(brief?.structuredDecisions) ? brief.structuredDecisions : [],
    openQuestions: Array.isArray(brief?.openQuestions) ? brief.openQuestions : [],
    pendingDecisions: Array.isArray(brief?.pendingDecisions) ? brief.pendingDecisions : [],
    criteria: Array.isArray(brief?.criteria) ? brief.criteria : [],
    scopeFiles: Array.isArray(brief?.scopeFiles) ? brief.scopeFiles : [],
    fileDiffTruth: brief?.fileDiffTruth && typeof brief.fileDiffTruth === 'object' ? brief.fileDiffTruth : {},
    impactChains: dependencyGraph.propagationChains,
    flowDeltas: Array.isArray(brief?.flowDeltas) ? brief.flowDeltas : [],
    childSlices: Array.isArray(brief?.childSlices) ? brief.childSlices : [],
    critiqueRounds: Array.isArray(brief?.critiqueRounds) ? brief.critiqueRounds : [],
    activeWorktrees: Array.isArray(brief?.activeWorktrees) ? brief.activeWorktrees : [],
    prototypes: Array.isArray(brief?.prototypes) ? brief.prototypes : [],
    walkthrough: Array.isArray(brief?.walkthrough) ? brief.walkthrough : [],
    nav: brief?.nav || { parentBriefHref: null, childBriefLinks: [], siblingBriefLinks: [] },
  }

  const resolvedVerdict = verdict && verdict.state
    ? verdict
    : makeVerdict(mode === 'architecture' ? 'architecture' : 'draft', resolvedLocale)

  const isEn = resolvedLocale === 'en'
  const activeTabs = []
  const hasBlueprintContent = Boolean(
    mode === 'visual-brief'
    || blueprint.goals.length > 0 || blueprint.decisions.length > 0
    || blueprint.criteria.length > 0 || blueprint.scopeFiles.length > 0,
  )
  const depTab = { id: 'dependency-graph', tier: 1, label: isEn ? 'Dependency Graph' : '域-模块依赖图' }
  const bpTab = { id: 'blueprint', tier: 1, label: isEn ? 'Change Blueprint' : '变更蓝图决策卡' }
  if (mode === 'visual-brief' && hasBlueprintContent) {
    activeTabs.push(bpTab, depTab)
  } else {
    activeTabs.push(depTab)
    if (hasBlueprintContent) activeTabs.push(bpTab)
  }

  for (const tab of resolvedEvidence?.activeTabs ?? []) {
    if (!tab?.id || tab.id === 'architecture') continue
    activeTabs.push({
      id: tab.id,
      tier: tab.tier,
      label: isEn ? (tab.titleEn || DIAGRAM_TITLES_EN[tab.id] || tab.id) : (tab.title || DIAGRAM_TITLES[tab.id] || tab.id),
    })
  }
  if (churnHotspots.items.length > 0) {
    activeTabs.push({ id: 'churn-hotspots', tier: 1, label: isEn ? 'Git Churn Hotspots' : 'Git 热点树' })
  }
  if (blueprint.prototypes.length > 0) {
    activeTabs.push({ id: 'prototypes', tier: 1, label: isEn ? 'Prototypes' : '方案原型' })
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
    diagrams,
    diagramSummary: {
      activeIds: Object.keys(diagrams),
      skippedTabs: resolvedEvidence?.skippedTabs ?? [],
      budget: resolvedEvidence?.budget ?? null,
    },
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

/** 按需仓外渲染只读架构视图（无 `feature-map.json` 时自动合成模块图，损坏时报错拦截）。 */
export function renderOutOfRepoArchitectureView(workRoot, {
  mainRoot = workRoot,
  outPath = null,
  locale = null,
  write = true,
  telemetrySpans = null,
  includeLayouts = false,
} = {}) {
  const effWork = resolve(String(workRoot || process.cwd()))
  const effMain = resolve(String(mainRoot || effWork))
  const fmStatus = readFeatureMapStatus(effWork)
  if (fmStatus.exists && fmStatus.corrupt) {
    return {
      ok: false,
      schemaVersion: VISUAL_VIEWMODEL_SCHEMA_VERSION,
      message: `${FEATURE_MAP_REL} JSON 损坏，请先修复或重新运行 verify-tools.mjs sync`,
    }
  }
  const rawFeatureMap = fmStatus.exists && fmStatus.raw ? fmStatus.raw : { version: 2, domains: [], features: [], flows: [] }
  let analysis = null
  try { analysis = analyzeRepoStaticSync(effWork, { cacheRoot: effMain }) } catch { analysis = null }
  const evidence = extractMultiDiagramEvidenceSync(effWork, {
    mainRoot: effMain,
    analysis,
    featureMap: rawFeatureMap,
    telemetrySpans,
    cacheRoot: effMain,
  })

  const viewModel = buildVisualViewModel({
    repoRoot: effWork,
    mainRoot: effMain,
    mode: 'architecture',
    locale,
    featureMap: rawFeatureMap,
    analysis,
    evidence,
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
    activeDiagramIds: Object.keys(viewModel.diagrams),
    ...(Array.isArray(telemetrySpans) ? { telemetrySpans, telemetrySpansCount: telemetrySpans.length } : {}),
    viewModel,
    ...(includeLayouts ? { _layouts: rendered.layouts } : {}),
  }
}
