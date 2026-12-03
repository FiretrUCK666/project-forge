/**
 * visual/render-svg.mjs —— 共享矢量 `<defs>`、首屏主图纯矢量 SSR SVG 与单源紧凑 `pf-viewmodel` Payload 打包器。
 *
 * 首屏直接 SSR 输出带 `data-node-id`/`data-edge-id`/`data-role`/`data-state` 属性的架构主图 SVG；
 * 其余 9 图与 Churn 热点以按索引紧凑 JSON 嵌入 `<script id="pf-viewmodel" type="application/json">`，
 * 兼顾分层体积预算与既有 `views.churnHotspots` 契约。
 */

import { normRel } from '../git-core.mjs'
import { escapeXml } from './layout.mjs'
import { wrapVisualText } from './router.mjs'
import { getClientI18nPayload, getStudioI18n } from './render-styles.mjs'
import { buildFileCycleIndex, renderActiveRoleSymbols } from './semantics.mjs'

const rInt = (v) => Math.round(Number(v) || 0)
const roundPathD = (d) => String(d || '').replace(/\d+\.\d+/g, (m) => String(Math.round(Number(m)))).replace(/\s+/g, ' ').replace(/\s*([MLQ])\s*/g, '$1').trim()
const mlVal = (lines, fallback) => (Array.isArray(lines) && lines.length > 1 ? lines : (fallback || ''))
const mlOpt = (lines) => (Array.isArray(lines) && lines.length > 1 ? lines : null)

/** 聚合架构节点的 `fanIn / fanOut / inCycle / cycleMembers / churnCommits`（循环严格仅取真实文件级 `analysis.cycles`）。 */
export function computeNodeCouplingMap(archNodes = [], archEdges = [], churnHotspots = null, analysisCycles = []) {
  const nodeIds = archNodes.map((n) => n.id)
  const inMap = new Map(nodeIds.map((id) => [id, 0])), outMap = new Map(nodeIds.map((id) => [id, 0]))
  for (const e of archEdges) {
    if (outMap.has(e.fromId)) outMap.set(e.fromId, outMap.get(e.fromId) + 1)
    if (inMap.has(e.toId)) inMap.set(e.toId, inMap.get(e.toId) + 1)
  }
  const churnByFile = new Map((Array.isArray(churnHotspots?.items) ? churnHotspots.items : []).filter((it) => it?.path).map((it) => [normRel(it.path), it]))
  const cycleIdx = buildFileCycleIndex(analysisCycles)
  const out = new Map()
  for (const n of archNodes) {
    const owned = [...new Set([...(n.entrypoints || []), ...(n.modules || []), ...(n.files || [])].map(normRel).filter(Boolean))]
    let churnCommits = 0, fileInCycle = Boolean(n.inCycle)
    const fileCycleMembers = new Set(Array.isArray(n.cycleMembers) ? n.cycleMembers : [])
    for (const rel of owned) {
      const ch = churnByFile.get(rel)
      if (ch) { churnCommits += Number(ch.churn) || 0; if (ch.isCycleMember) fileInCycle = true }
      const fc = cycleIdx.membersByFile.get(rel)
      if (fc) { fileInCycle = true; for (const m of fc) fileCycleMembers.add(m) }
    }
    out.set(n.id, {
      fanIn: inMap.get(n.id) || 0,
      fanOut: outMap.get(n.id) || 0,
      inCycle: fileInCycle,
      cycleMembers: fileInCycle ? [...fileCycleMembers].slice(0, 6) : [],
      churnCommits,
    })
  }
  return out
}

/** 构造共享 SVG `<defs>`（箭头标记、回边/类图标记与活跃角色图标 `<symbol>`）。 */
export function buildSharedSvgDefsHtml({ hasActiveDiff = true, roleLegend = [], hasClass = true } = {}) {
  const roleSyms = renderActiveRoleSymbols(roleLegend)
  const mk = (id, cls) => `<marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M1 2L8 5L1 8z" class="${cls}"/></marker>`
  const clsMk = hasClass
    ? '<marker id="pf-arr-tri" viewBox="0 0 12 12" refX="10" refY="6" markerWidth="8" markerHeight="8" orient="auto"><path d="M1 2L10 6L1 10z" fill="var(--pf-svg-node-fill)" stroke="var(--eg)" stroke-width="1.3"/></marker>'
      + '<marker id="pf-arr-dia" viewBox="0 0 12 12" refX="10" refY="6" markerWidth="8" markerHeight="8" orient="auto"><path d="M1 6L6 2L11 6L6 10z" fill="var(--pf-svg-node-fill)" stroke="var(--eg)" stroke-width="1.3"/></marker>'
    : ''
  const diffMks = hasActiveDiff
    ? mk('pf-arr-added', 'svg-arrow-added') + mk('pf-arr-modified', 'svg-arrow-modified')
      + mk('pf-arr-removed', 'svg-arrow-removed') + mk('pf-arr-impacted', 'svg-arrow-impacted')
    : ''
  return `<svg id="pf-svg-defs" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${mk('pf-arr-muted', 'svg-arrow-muted')}${mk('pf-arr-accent', 'svg-arrow-accent')}${mk('pf-arr-route', 'svg-arrow-route')}${diffMks}${clsMk}${roleSyms}</defs></svg>`
}

function renderSvgMultiText(x, y, cls, lines, lineH = 16, extraAttrs = '') {
  const list = Array.isArray(lines) ? lines.filter(Boolean) : [String(lines ?? '')].filter(Boolean)
  if (list.length === 0) return ''
  if (list.length === 1) return `<text x="${x}" y="${y}"${extraAttrs} class="${cls}">${escapeXml(list[0])}</text>`
  const spans = list.map((ln, idx) => `<tspan x="${x}"${idx > 0 ? ` dy="${lineH}"` : ''}>${escapeXml(ln)}</tspan>`).join('')
  return `<text x="${x}" y="${y}"${extraAttrs} class="${cls}">${spans}</text>`
}

function formatArchMetaLines(node, coupling, t) {
  const st = node.diffState || 'context'
  const d = node.changeDetail || {}
  const availW = Math.max(120, (Number(node.w) || 284) - 28)
  if ((st === 'added' || st === 'modified' || st === 'removed') && d.before && d.after) {
    return wrapVisualText(`${d.before} -> ${d.after}`, availW, { fontSize: 10.5 })
  }
  if (Array.isArray(node.summaryLines) && node.summaryLines.length > 0) return node.summaryLines
  if (node.shortSummary) return wrapVisualText(node.shortSummary, availW, { fontSize: 10.5 })
  const modCnt = (node.modules || []).length
  const hopTag = node.impactHop >= 1 ? ` · H${node.impactHop}` : ''
  const cycTag = coupling.inCycle ? ` · ${t.cycleTag}` : ''
  return [`${modCnt} ${t.fileUnit} · ${t.inShort} ${coupling.fanIn} / ${t.outShort} ${coupling.fanOut}${cycTag}${hopTag}`]
}

/** 服务端渲染首屏纯矢量 `<svg id="svg-architecture">`（带 `data-node-id`/`data-edge-id`/`data-role`/`data-state`）。 */
export function renderArchitectureSvg(archLayout, { couplingMap = new Map(), locale = 'zh-CN' } = {}) {
  const t = getStudioI18n(locale)
  const w = Math.max(640, Math.round(Number(archLayout?.width) || 960))
  const h = Math.max(400, Math.round(Number(archLayout?.height) || 540))
  const padX = 24
  const padTop = 76
  const padBottom = 84
  const vb = `${-padX} ${-padTop} ${w + padX * 2} ${h + padTop + padBottom}`
  const hasDiff = (archLayout?.nodes || []).some((n) => n?.diffState && n.diffState !== 'context')
  const edgesFocusCls = (archLayout?.edges || []).length > 25 ? ' is-edges-focus' : ''
  const roleIconMap = new Map((archLayout?.roleLegend || []).map((r) => [r.id, r.icon || r.id]))
  const parts = [
    `<svg id="svg-architecture" class="pf-studio-svg${hasDiff ? ' has-diff' : ''}${edgesFocusCls}" viewBox="${vb}" data-base-vb="${vb}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${escapeXml(t.tabCanvas)}"><g class="svg-world">`,
  ]

  const domains = Array.isArray(archLayout?.domains) ? archLayout.domains : []
  domains.forEach((z, idx) => {
    const code = String(idx + 1).padStart(2, '0')
    const hh = Math.max(36, Math.round(Number(z.headH) || 36))
    const headD = `M${z.x} ${z.y + 12}Q${z.x} ${z.y} ${z.x + 12} ${z.y}L${z.x + z.w - 12} ${z.y}Q${z.x + z.w} ${z.y} ${z.x + z.w} ${z.y + 12}L${z.x + z.w} ${z.y + hh}L${z.x} ${z.y + hh}Z`
    const zLines = Array.isArray(z.titleLines) && z.titleLines.length > 0 ? z.titleLines : [z.title || z.shortTitle || z.id]
    parts.push(
      `<g class="svg-zone" data-domain-id="${escapeXml(z.id)}">`
      + `<rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="12" class="svg-zone-box"/>`
      + `<path d="${headD}" class="svg-zone-head"/>`
      + `<text x="${z.x + 14}" y="${z.y + 24}" class="svg-zone-code">${code}</text>`
      + renderSvgMultiText(z.x + 38, z.y + 24, 'svg-zone-title', zLines, 18)
      + `<text x="${z.x + z.w - 14}" y="${z.y + 24}" text-anchor="end" class="svg-zone-meta">${Number(z.featureCount) || 0} ${escapeXml(t.modUnit)}</text>`
      + `<line x1="${z.x}" y1="${z.y + hh}" x2="${z.x + z.w}" y2="${z.y + hh}" class="svg-zone-divider"/>`
      + '</g>',
    )
  })

  const edges = Array.isArray(archLayout?.edges) ? archLayout.edges : []
  const deferLabels = Boolean(archLayout?.edgeLabelsDeferred)
  const edgeSvg = edges.map((e) => {
    const st = e.edgeState && e.edgeState !== 'context' ? e.edgeState : 'context'
    const cls = `svg-edge${st !== 'context' ? ` pf-edge-${escapeXml(st)}` : ''}${e.isBackEdge ? ' is-back-edge' : ''}`
    const mk = st !== 'context' ? `url(#pf-arr-${escapeXml(st)})` : (e.isBackEdge ? 'url(#pf-arr-route)' : 'url(#pf-arr-muted)')
    const pathEl = `<path class="${cls}" data-edge-id="${escapeXml(e.id)}" data-from-id="${escapeXml(e.fromId)}" data-to-id="${escapeXml(e.toId)}"${e.isBackEdge ? ' data-back-edge="1"' : ''} d="${escapeXml(roundPathD(e.pathD))}" marker-end="${mk}"/>`
    if (!deferLabels && e.label && e.labelBox && !e.labelDeferred) {
      const lb = e.labelBox
      return pathEl + `<g class="svg-edge-lbl" data-edge-id="${escapeXml(e.id)}" data-from-id="${escapeXml(e.fromId)}" data-to-id="${escapeXml(e.toId)}"><title>${escapeXml(e.label)}</title><rect x="${rInt(lb.x)}" y="${rInt(lb.y)}" width="${rInt(lb.w)}" height="${rInt(lb.h)}" rx="4" class="svg-edge-pill"/><text x="${rInt(lb.x + lb.w / 2)}" y="${rInt(lb.y + lb.h / 2 + 3.5)}" text-anchor="middle" class="svg-edge-pill-txt">${escapeXml(e.label)}</text></g>`
    }
    return pathEl
  }).join('')
  parts.push(`<g class="svg-edges-layer">${edgeSvg}</g>`)

  const nodes = Array.isArray(archLayout?.nodes) ? archLayout.nodes : []
  const nodeSvg = nodes.map((n) => {
    const st = n.diffState || 'context'
    const isDiff = st !== 'context'
    const role = n.role || 'core'
    const roleIcon = roleIconMap.get(role) || role
    const cpl = couplingMap.get(n.id) || { fanIn: 0, fanOut: 0, inCycle: false }
    const cls = isDiff ? `svg-node pf-diff-${escapeXml(st)}` : 'svg-node'
    const idLines = Array.isArray(n.idLines) && n.idLines.length > 0 ? n.idLines : [n.id]
    const titleLines = Array.isArray(n.titleLines) && n.titleLines.length > 0 ? n.titleLines : [n.title || n.shortTitle || n.id]
    const metaLines = formatArchMetaLines(n, cpl, t)
    const titleY = n.y + 18 + Math.max(1, idLines.length) * 14 + 18
    const metaY = titleY + (titleLines.length - 1) * 18 + 24
    const diffTag = t.diffTags[st]
    const badgeSvg = isDiff && diffTag
      ? `<rect x="${n.x + n.w - 60}" y="${n.y + 9}" width="50" height="18" rx="9" class="svg-diff-pill-${escapeXml(st)}"/><text x="${n.x + n.w - 35}" y="${n.y + 21.5}" text-anchor="middle" class="svg-diff-tag svg-diff-${escapeXml(st)}">${escapeXml(diffTag)}</text>`
      : ''
    const titleCls = st === 'removed' ? 'svg-node-title is-removed' : 'svg-node-title'
    return `<g class="${cls}" data-node-id="${escapeXml(n.id)}" data-role="${escapeXml(role)}" data-state="${escapeXml(st)}" tabindex="0">`
      + `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="10" class="svg-node-box"/>`
      + `<use href="#pf-ico-${escapeXml(roleIcon)}" x="${n.x + 12}" y="${n.y + 11}" width="14" height="14" class="svg-role-ico"/>`
      + renderSvgMultiText(n.x + 30, n.y + 22, 'svg-node-id', idLines, 14)
      + badgeSvg
      + renderSvgMultiText(n.x + 14, titleY, titleCls, titleLines, 18)
      + renderSvgMultiText(n.x + 14, metaY, 'svg-node-meta', metaLines, 15)
      + '</g>'
  }).join('')
  parts.push(`<g class="svg-nodes-layer">${nodeSvg}</g><g class="svg-hover-labels"></g></g></svg>`)
  return parts.join('')
}

function compactEdgeItem(e, deferLabels = false) {
  const hasPlaced = !deferLabels && e.label && e.labelBox && !e.labelDeferred
  return {
    f: e.fromId,
    t: e.toId,
    d: roundPathD(e.pathD),
    ...(e.isBackEdge ? { bk: 1 } : {}),
    ...(e.kind ? { k: e.kind } : {}),
    ...(e.lineStyle && e.lineStyle !== 'solid' ? { ls: e.lineStyle } : {}),
    ...(e.marker && e.marker !== 'hollow-triangle' ? { mk: e.marker } : {}),
    ...(e.isRollback ? { rb: 1 } : {}),
    ...(e.cardinality ? { c: e.cardinality } : {}),
    ...(e.edgeState && e.edgeState !== 'context' ? { es: e.edgeState } : {}),
    ...(hasPlaced ? { l: e.label, lb: [rInt(e.labelBox.x), rInt(e.labelBox.y), rInt(e.labelBox.w), rInt(e.labelBox.h)] } : (e.label ? { l: e.label } : {})),
  }
}

/** 将单个非首屏镜头压缩为客户端即时 SVG 渲染所需的紧凑按索引 JSON 对象。 */
export function compactDiagramForPayload(kind, d) {
  if (!d || typeof d !== 'object') return null
  const base = { w: rInt(d.width) || 640, h: rInt(d.height) || 360 }
  const mapBox = (n) => ({ x: rInt(n.x), y: rInt(n.y), w: rInt(n.w), h: rInt(n.h) })
  const mapEdges = () => (d.edges || []).map((e) => compactEdgeItem(e, Boolean(d.edgeLabelsDeferred)))
  if (kind === 'workflow') {
    return {
      ...base,
      stages: (d.stages || []).map((s) => ({ t: s.title, x: rInt(s.x), y: rInt(s.y), w: rInt(s.w) })),
      lanes: (d.lanes || []).map((l) => ({ id: l.id, t: mlVal(l.titleLines, l.title), ...mapBox(l), lw: rInt(l.labelW) })),
      nodes: (d.nodes || []).map((n) => ({ id: n.id, t: mlVal(n.titleLines, n.title), ...(mlOpt(n.idLines) ? { il: mlOpt(n.idLines) } : {}), ...(n.shortSummary ? { s: mlVal(n.summaryLines, n.shortSummary) } : {}), ...(n.role && n.role !== 'service' ? { rl: n.role } : {}), ...(n.diffState && n.diffState !== 'context' ? { ds: n.diffState } : {}), ...mapBox(n) })),
      edges: mapEdges(),
    }
  }
  if (kind === 'tree') {
    return { ...base, nodes: (d.nodes || []).map((n) => ({ id: n.id, t: mlVal(n.titleLines, n.label), ...(n.parentId ? { p: n.parentId } : {}), ...(n.path && n.path !== n.id ? { fp: n.path } : {}), ...(n.fileCount ? { fc: n.fileCount } : {}), ...(n.isFile ? { lf: 1 } : {}), ...(n.isStackedLeaf ? { sl: 1 } : {}), ...mapBox(n) })) }
  }
  if (kind === 'erd') {
    return { ...base, nodes: (d.nodes || []).map((n) => ({ id: n.id, t: mlVal(n.titleLines, n.label), ...(n.headH && rInt(n.headH) > 38 ? { hh: rInt(n.headH) } : {}), ...(n.source ? { src: n.source } : {}), flds: (n.wrappedFields || n.visibleFields || []).slice(0, 24), ...(Array.isArray(n.fields) && n.fields.length > 12 ? { aflds: n.fields.slice(0, 48) } : {}), ...(n.extraFieldCount ? { ex: n.extraFieldCount } : {}), ...mapBox(n) })), edges: mapEdges() }
  }
  if (kind === 'class') {
    return { ...base, nodes: (d.nodes || []).map((n) => ({ id: n.id, t: mlVal(n.titleLines, n.label), k: n.kind || 'class', ...(n.source ? { src: n.source } : {}), ...mapBox(n) })), edges: mapEdges() }
  }
  if (kind === 'sequence') {
    const mapChain = (ch) => ({
      id: ch.id, l: ch.label, en: ch.entry, w: rInt(ch.width), h: rInt(ch.height),
      nodes: (ch.nodes || []).map((n) => ({ id: n.id, t: mlVal(n.titleLines, n.shortLabel || n.label), ...(n.source ? { src: n.source } : {}), ...mapBox(n) })),
      lifelines: (ch.lifelines || []).map((ll) => ({ x: rInt(ll.x), y1: rInt(ll.y1), y2: rInt(ll.y2) })),
      messages: (ch.messages || []).map((m) => ({ f: m.fromId, t: m.toId, ...(m.hop ? { hp: m.hop } : {}), d: roundPathD(m.pathD), ...(m.label ? { l: m.label } : {}), lx: rInt(m.labelX), ly: rInt(m.labelY) })),
    })
    const chains = Array.isArray(d.chains) && d.chains.length > 0 ? d.chains.map(mapChain) : [mapChain(d)]
    return { ...chains[0], chains }
  }
  if (kind === 'lifecycle') {
    return {
      ...base,
      groups: (d.groups || []).map((g) => ({ id: g.id, t: g.title, ...(g.file ? { src: g.file } : {}), ...mapBox(g) })),
      machines: (d.machines || []).map((m) => ({ id: m.id, n: m.name, f: m.file, sc: m.stateCount, tc: m.transitionCount })),
      nodes: (d.nodes || []).map((n) => ({ id: n.id, t: mlVal(n.titleLines, n.label), ...(n.onSpine ? { sp: 1 } : {}), ...(n.machineId ? { mid: n.machineId } : {}), ...(n.source ? { src: n.source } : {}), ...mapBox(n) })),
      edges: (d.edges || []).map((e) => ({ ...compactEdgeItem(e, Boolean(d.edgeLabelsDeferred)), ...(e.machineId ? { mid: e.machineId } : {}) })),
    }
  }
  if (kind === 'dataflow') {
    return {
      ...base,
      groups: (d.groups || []).map((g) => ({ id: g.id, t: g.title, ...(g.source ? { src: g.source } : {}), ...mapBox(g) })),
      nodes: (d.nodes || []).map((n) => ({ id: n.id, t: mlVal(n.titleLines, n.label), ...(n.source ? { src: n.source } : {}), ...(n.stageIndex ? { si: n.stageIndex } : {}), ...mapBox(n) })),
      edges: mapEdges(),
    }
  }
  if (kind === 'timeline') {
    const meta = d.meta || {}, ns = d.nodes || [], cw = rInt(ns[0]?.w) || 248
    const ch = ns.length > 0 ? Math.min(...ns.map((n) => rInt(n.h) || 62)) : 62
    const breaks = (d.quietBreaks || []).map((b) => ({ x: rInt(b.x), y: rInt(b.y), l: b.label }))
    return {
      ...base, ...(cw !== 248 ? { cw } : {}), ...(ch !== 62 ? { ch } : {}),
      ...(meta.windowSummary ? { sum: meta.windowSummary } : {}),
      ...(Number.isFinite(meta.totalCount) && meta.totalCount !== ns.length ? { tot: meta.totalCount } : {}),
      ...(meta.omittedCount > 0 ? { om: meta.omittedCount } : {}),
      ...(meta.sourceMode && meta.sourceMode !== 'merge' ? { md: meta.sourceMode } : {}),
      axis: d.axis ? { x1: rInt(d.axis.x1), x2: rInt(d.axis.x2), y: rInt(d.axis.y) } : null,
      ...(breaks.length > 0 ? { breaks } : {}),
      nodes: ns.map((n) => ({ id: n.id, t: mlVal(n.titleLines, n.label), dt: String(n.date || '').slice(0, 10), ...(n.sha ? { sha: String(n.sha).slice(0, 10) } : {}), ...(n.commitSubject ? { sub: n.commitSubject } : {}), ...(n.kind === 'tag' ? { k: 'tag' } : {}), x: rInt(n.x), y: rInt(n.y), ...(rInt(n.w) !== cw ? { w: rInt(n.w) } : {}), ...(rInt(n.h) !== ch ? { h: rInt(n.h) } : {}) })),
    }
  }
  if (kind === 'waterfall') {
    return { ...base, totalMs: d.totalMs || 0, ticks: (d.ticks || []).map((tk) => ({ l: tk.label, x: rInt(tk.x) })), nodes: (d.nodes || []).map((n) => ({ id: n.id, t: mlVal(n.titleLines, n.label), ...(n.startMs ? { st: n.startMs } : {}), en: n.endMs || 0, lx: rInt(n.labelX), y: rInt(n.y), bx: rInt(n.barX), bw: rInt(n.barW), h: rInt(n.h), ms: n.durationMs })) }
  }
  if (kind === 'churn-hotspots') {
    return { ...base, maxChurn: d.maxChurn || 0, totalFiles: d.totalFiles || 0, nodes: (d.nodes || []).map((n) => ({ id: n.id, t: mlVal(n.titleLines, n.label), dm: n.domain, ch: n.churn, loc: n.lineCount, fi: n.fanIn, fo: n.fanOut, ...(n.isCycleMember ? { cyc: 1 } : {}), sc: n.score, pct: n.pct, lx: rInt(n.labelX), y: rInt(n.y), bx: rInt(n.barX), bw: rInt(n.barW), h: rInt(n.h) })) }
  }
  return null
}

/** 构造单源 `<script id="pf-viewmodel" type="application/json">` 紧凑载荷（保留 `views.churnHotspots` 并剔除超大原型 `srcdoc`）。 */
export function buildCompactViewModelPayload(viewModel, layouts, { couplingMap = new Map() } = {}) {
  const vm = viewModel || {}
  const locale = layouts.locale || (vm.locale === 'en' ? 'en' : 'zh-CN')
  const arch = layouts.architecture || { width: 680, height: 400, domains: [], nodes: [], edges: [], roleLegend: [] }
  const bp = vm.views?.blueprint || {}
  const churn = vm.views?.churnHotspots || { totalFiles: 0, maxChurn: 0, items: [] }
  const isBrief = vm.mode === 'visual-brief'
  const activeTabs = layouts.activeDiagramTabs || [{ id: 'architecture', tier: 1, title: 'Architecture' }]
  const activeTabIds = activeTabs.map((t) => t.id)

  const diagrams = {}
  for (const tab of activeTabs) {
    if (tab.id === 'architecture') continue
    const compacted = compactDiagramForPayload(tab.id, layouts.diagrams[tab.id])
    if (compacted) diagrams[tab.id] = compacted
  }

  const refFiles = []
  const refFileIdx = new Map()
  const internRefFile = (p) => {
    if (refFileIdx.has(p)) return refFileIdx.get(p)
    const idx = refFiles.length
    refFileIdx.set(p, idx)
    refFiles.push(p)
    return idx
  }
  const archEdgesCompact = (arch.edges || []).map((e) => {
    const hasPlaced = !arch.edgeLabelsDeferred && e.label && e.labelBox && !e.labelDeferred
    const encodedRefs = []
    for (const r of Array.isArray(e.refs) ? e.refs.slice(0, 4) : []) {
      const s = String(r || '')
      const sep = s.indexOf(' -> ')
      if (sep > 0) encodedRefs.push([internRefFile(s.slice(0, sep)), internRefFile(s.slice(sep + 4))])
      else if (s) encodedRefs.push(s)
    }
    return {
      fromId: e.fromId, toId: e.toId,
      ...(e.edgeState && e.edgeState !== 'context' ? { edgeState: e.edgeState } : {}),
      ...(e.isBackEdge ? { bk: 1 } : {}),
      ...(e.label ? { l: e.label } : {}),
      ...(hasPlaced
        ? { lb: [rInt(e.labelBox.x), rInt(e.labelBox.y), rInt(e.labelBox.w), rInt(e.labelBox.h)] }
        : (e.label && Number.isFinite(e.labelX) && Number.isFinite(e.labelY) ? { lp: [rInt(e.labelX), rInt(e.labelY)] } : {})),
      ...(encodedRefs.length > 0 ? { refs: encodedRefs } : {}),
    }
  })

  return {
    schemaVersion: vm.schemaVersion || 2,
    mode: vm.mode || 'architecture',
    locale,
    title: vm.title || vm.repoName || 'Visual Studio',
    repoName: vm.repoName || 'project',
    hasActiveDiff: Boolean(layouts.hasDiff),
    defaultTab: isBrief ? 'brief' : 'architecture',
    verdict: vm.verdict || { state: 'architecture', status: '', tone: 'neutral' },
    overlayCounts: vm.overlayCounts || { added: 0, modified: 0, removed: 0, impacted: 0, context: 0 },
    ...(bp.nav?.parentBriefHref ? { parentBriefHref: bp.nav.parentBriefHref } : {}),
    ...(Array.isArray(bp.nav?.childBriefLinks) && bp.nav.childBriefLinks.length > 0 ? { childBriefLinks: bp.nav.childBriefLinks } : {}),
    ...(Array.isArray(bp.nav?.siblingBriefLinks) && bp.nav.siblingBriefLinks.length > 0 ? { siblingBriefLinks: bp.nav.siblingBriefLinks } : {}),
    activeTabs,
    i18n: getClientI18nPayload(locale, activeTabIds),
    views: {
      churnHotspots: {
        totalFiles: Number(churn.totalFiles) || 0,
        maxChurn: Number(churn.maxChurn) || 0,
        items: (churn.items || []).slice(0, 40),
      },
    },
    tree: {
      width: rInt(arch.width) || 680,
      height: rInt(arch.height) || 400,
      ...(Array.isArray(arch.roleLegend) && arch.roleLegend.length > 0 ? { roleLegend: arch.roleLegend.map((r) => ({ id: r.id, label: r.label, count: r.count, ...(r.icon && r.icon !== r.id ? { icon: r.icon } : {}) })) } : {}),
      ...(arch.edgeLabelsDeferred ? { edgeLabelsDeferred: true } : {}),
      domains: (arch.domains || []).map((d) => ({
        id: d.id, title: d.title, ...(mlOpt(d.titleLines) ? { tl: mlOpt(d.titleLines) } : {}),
        ...(d.headH && rInt(d.headH) > 36 ? { hh: rInt(d.headH) } : {}),
        x: rInt(d.x), y: rInt(d.y), w: rInt(d.w), h: rInt(d.h), featureCount: d.featureCount || 0,
      })),
      nodes: (arch.nodes || []).map((n) => {
        const cpl = couplingMap.get(n.id) || { fanIn: 0, fanOut: 0, inCycle: false, cycleMembers: [], churnCommits: 0 }
        const st = n.diffState || 'context'
        const item = {
          id: n.id, title: n.title, domain: n.domain, diffState: st, x: rInt(n.x), y: rInt(n.y), w: rInt(n.w), h: rInt(n.h),
          ...(n.domainTitle && n.domainTitle !== n.domain ? { domainTitle: n.domainTitle } : {}),
          ...(n.role && n.role !== 'core' ? { role: n.role } : {}),
          ...(cpl.fanIn ? { fanIn: cpl.fanIn } : {}), ...(cpl.fanOut ? { fanOut: cpl.fanOut } : {}),
          ...(cpl.inCycle ? { inCycle: true } : {}), ...(cpl.cycleMembers?.length ? { cycleMembers: cpl.cycleMembers } : {}),
          ...(cpl.churnCommits ? { churnCommits: cpl.churnCommits } : {}),
          ...(n.impactHop != null ? { impactHop: n.impactHop } : {}),
          ...(Array.isArray(n.impactPath) && n.impactPath.length > 1 ? { impactPath: n.impactPath } : {}),
          ...(n.description && n.description !== n.title ? { description: n.description } : {}),
          ...(n.entrypoints?.length ? { entrypoints: n.entrypoints.slice(0, 6) } : {}),
          ...(n.modules?.length ? { modules: n.modules.slice(0, 12) } : {}),
        }
        if (st !== 'context' && n.changeDetail && typeof n.changeDetail === 'object') {
          const d = n.changeDetail
          const cd = {
            ...(d.before ? { before: d.before } : {}), ...(d.after ? { after: d.after } : {}),
            ...(d.note ? { note: d.note } : {}), ...(d.reason ? { reason: d.reason } : {}),
            ...(d.replacementId ? { replacementId: d.replacementId } : {}),
            ...(d.noteItems?.length ? { noteItems: d.noteItems.slice(0, 12) } : {}),
            ...(d.scopeFiles?.length ? { scopeFiles: d.scopeFiles.slice(0, 20) } : {}),
            ...(d.criteriaRefs?.length ? { criteriaRefs: d.criteriaRefs.slice(0, 10) } : {}),
          }
          if (Object.keys(cd).length > 0) item.changeDetail = cd
        }
        return item
      }),
      ...(refFiles.length > 0 ? { refFiles } : {}),
      edges: archEdgesCompact,
    },
    diagrams,
    ...(Array.isArray(bp.walkthrough) && bp.walkthrough.length > 0 ? { walkthrough: bp.walkthrough } : {}),
  }
}

/** 构造客户端 10 镜头 + Churn 热点即时纯矢量 SVG 渲染器脚本片段（与 SSR SVG 共用同一 `render-svg.mjs` 真相源）。 */
export function buildClientSvgBuildersScript({ lazyTabIds = null, hasWaterfall = true, hasChurn = false } = {}) {
  const lazySet = Array.isArray(lazyTabIds) ? new Set(lazyTabIds) : null
  const needSvg = (id) => !lazySet || lazySet.has(id)
  const builders = []
  const entries = []

  if (needSvg('architecture')) {
    builders.push(`function buildArchSvg(data) {
  const tr = data.tree || { width: 680, height: 400, domains: [], nodes: [], edges: [] };
  const rim = new Map((tr.roleLegend || []).map((r) => [r.id, r.icon || r.id]));
  const nm = new Map((tr.nodes || []).map((n) => [n.id, n]));
  const fallbackD = (f, t) => {
    const a = nm.get(f), b = nm.get(t);
    if (!a || !b) return '';
    const acx = a.x + a.w / 2, acy = a.y + a.h / 2, bcx = b.x + b.w / 2, bcy = b.y + b.h / 2;
    const dx = bcx - acx, dy = bcy - acy, z = Math.abs(dx) >= Math.abs(dy);
    const x1 = Math.round(z ? (dx >= 0 ? a.x + a.w : a.x) : acx), y1 = Math.round(z ? acy : (dy >= 0 ? a.y + a.h : a.y));
    const x2 = Math.round(z ? (dx >= 0 ? b.x : b.x + b.w) : bcx), y2 = Math.round(z ? bcy : (dy >= 0 ? b.y : b.y + b.h));
    const mx = Math.round((x1 + x2) / 2), my = Math.round((y1 + y2) / 2);
    return z ? 'M' + x1 + ' ' + y1 + 'L' + mx + ' ' + y1 + 'L' + mx + ' ' + y2 + 'L' + x2 + ' ' + y2 : 'M' + x1 + ' ' + y1 + 'L' + x1 + ' ' + my + 'L' + x2 + ' ' + my + 'L' + x2 + ' ' + y2;
  };
  let out = (tr.domains || []).map((z, idx) => {
    const x = z.x, y = z.y, w = z.w, x2 = x + w, hh = Math.max(36, z.hh || 36);
    const hd = 'M' + x + ' ' + (y + 12) + 'Q' + x + ' ' + y + ' ' + (x + 12) + ' ' + y + 'L' + (x2 - 12) + ' ' + y + 'Q' + x2 + ' ' + y + ' ' + x2 + ' ' + (y + 12) + 'L' + x2 + ' ' + (y + hh) + 'L' + x + ' ' + (y + hh) + 'Z';
    return '<g class="svg-zone" data-domain-id="' + E(z.id) + '">' + svgRect(x, y, w, z.h, 12, 'svg-zone-box') + '<path d="' + hd + '" class="svg-zone-head"/>' + svgText(x + 14, y + 24, 'svg-zone-code', String(idx + 1).padStart(2, '0')) + svgMultiText(x + 38, y + 24, 'svg-zone-title', z.tl || z.title || z.id, 18) + svgText(x2 - 14, y + 24, 'svg-zone-meta', (z.featureCount || 0) + ' ' + I18N.modUnit, ' text-anchor="end"') + svgLine(x, y + hh, x2, y + hh, 'svg-zone-divider') + '</g>';
  }).join('');
  out += '<g class="svg-edges-layer">' + (tr.edges || []).map((e) => {
    const st = e.edgeState && e.edgeState !== 'context' ? e.edgeState : 'context';
    const cls = 'svg-edge' + (st !== 'context' ? ' pf-edge-' + E(st) : '') + (e.bk ? ' is-back-edge' : '');
    const p = svgEdge(e.fromId, e.toId, e.d || fallbackD(e.fromId, e.toId), cls, ' marker-end="url(#pf-arr-' + (st !== 'context' ? E(st) : (e.bk ? 'route' : 'muted')) + ')"', e.bk);
    return !tr.edgeLabelsDeferred && e.l && e.lb ? p + svgEdgePillBox(e.fromId, e.toId, e.lb, e.l) : p;
  }).join('') + '</g><g class="svg-nodes-layer">' + (tr.nodes || []).map((n) => {
    const st = n.diffState || 'context', isD = st !== 'context', rl = n.role || 'core', ic = rim.get(rl) || rl;
    const il = toLines(n.il || n.id), tl = toLines(n.tl || n.title || n.id);
    const meta = n.description || ((n.modules?.length || 0) + ' ' + I18N.fileUnit + ' · ' + I18N.inShort + ' ' + (n.fanIn || 0) + ' / ' + I18N.outShort + ' ' + (n.fanOut || 0) + (n.inCycle ? ' · ' + I18N.cycleTag : ''));
    const sl = toLines(n.sl || meta), ty = n.y + 18 + il.length * 14 + 18, my = ty + (tl.length - 1) * 18 + 24;
    const badge = isD && I18N.diffTags[st] ? svgRect(n.x + n.w - 60, n.y + 9, 50, 18, 9, 'svg-diff-pill-' + E(st)) + svgText(n.x + n.w - 35, n.y + 21.5, 'svg-diff-tag svg-diff-' + E(st), I18N.diffTags[st], ' text-anchor="middle"') : '';
    return '<g class="' + (isD ? 'svg-node pf-diff-' + E(st) : 'svg-node') + '" data-node-id="' + E(n.id) + '" data-role="' + E(rl) + '" data-state="' + E(st) + '" tabindex="0">' + svgRect(n.x, n.y, n.w, n.h, 10, 'svg-node-box') + svgIcon(n.x + 12, n.y + 11, ic, 14) + svgMultiText(n.x + 30, n.y + 22, 'svg-node-id', il, 14) + badge + svgMultiText(n.x + 14, ty, 'svg-node-title' + (st === 'removed' ? ' is-removed' : ''), tl, 18) + svgMultiText(n.x + 14, my, 'svg-node-meta', sl, 15) + '</g>';
  }).join('') + '</g><g class="svg-hover-labels"></g>';
  return wrapSvg('architecture', tr.width, tr.height, out, 'architecture', (data.hasActiveDiff ? ' has-diff' : '') + ((tr.edges || []).length > 25 ? ' is-edges-focus' : ''));
}`)
    entries.push('architecture: buildArchSvg')
  }

  if (needSvg('workflow')) {
    builders.push(`function buildWorkflowSvg(d) {
  let out = (d.stages || []).map((s) => svgText(s.x + s.w / 2, s.y + 20, 'svg-zone-meta', s.t, ' text-anchor="middle"')).join('');
  out += (d.lanes || []).map((l, i) => '<g class="svg-zone">' + svgRect(l.x, l.y, l.w, l.h, 10, 'svg-zone-box') + svgLine(l.x + l.lw, l.y, l.x + l.lw, l.y + l.h, 'svg-zone-divider') + svgText(l.x + 14, l.y + 26, 'svg-zone-code', 'L' + (i + 1)) + svgMultiText(l.x + 14, l.y + 46, 'svg-zone-title', l.t, 18) + '</g>').join('');
  out += '<g class="svg-edges-layer">' + (d.edges || []).map((e) => {
    const cls = 'svg-edge' + (e.es ? ' pf-edge-' + E(e.es) : '') + (e.bk ? ' is-back-edge' : '');
    const p = svgEdge(e.f, e.t, e.d, cls, ' marker-end="url(#pf-arr-' + (e.es ? E(e.es) : (e.bk ? 'route' : 'muted')) + ')"', e.bk);
    return e.l && e.lb ? p + svgEdgePillBox(e.f, e.t, e.lb, e.l) : p;
  }).join('') + '</g><g class="svg-nodes-layer">' + (d.nodes || []).map((n) => {
    const fn = nodeById.get(n.id), rl = n.rl || fn?.role || 'service', ds = n.ds || (fn?.diffState !== 'context' ? fn?.diffState : '') || '';
    const il = toLines(n.il || n.id), tl = toLines(n.t || fn?.title || n.id), sl = toLines(n.s || fn?.description || '');
    const ty = n.y + 18 + il.length * 14 + 18, my = ty + (tl.length - 1) * 18 + 20;
    return openNodeG(n.id, joinLines(tl), joinLines(sl) || n.id, '', rl, ds) + svgRect(n.x, n.y, n.w, n.h, 9, 'svg-node-box') + svgIcon(n.x + 10, n.y + 11, rl, 12) + svgMultiText(n.x + 26, n.y + 21, 'svg-node-id', il, 14) + diffBadgeSvg(n.x, n.y, n.w, n.h, ds) + svgMultiText(n.x + 12, ty, 'svg-node-title' + (ds === 'removed' ? ' is-removed' : ''), tl, 18) + (sl.length ? svgMultiText(n.x + 12, my, 'svg-node-meta', sl, 15) : '') + '</g>';
  }).join('') + '</g>';
  return wrapSvg('workflow', d.w, d.h, out, 'workflow');
}`)
    entries.push('workflow: buildWorkflowSvg')
  }

  if (needSvg('tree')) {
    builders.push(`function buildTreeSvg(d) {
  const nm = new Map((d.nodes || []).map((n) => [n.id, n]));
  const es = (d.nodes || []).filter((n) => n.p && nm.has(n.p)).map((n) => {
    const a = nm.get(n.p), px = Math.round(a.x + a.w / 2), py = a.y + a.h, by = py + 22, cx = Math.round(n.x + n.w / 2), cy = Math.round(n.y + n.h / 2), sx = n.x - 14;
    return { f: n.p, t: n.id, d: n.sl ? 'M' + px + ' ' + py + 'L' + px + ' ' + by + 'L' + sx + ' ' + by + 'L' + sx + ' ' + cy + 'L' + n.x + ' ' + cy : 'M' + px + ' ' + py + 'L' + px + ' ' + by + 'L' + cx + ' ' + by + 'L' + cx + ' ' + n.y };
  });
  const body = '<g class="svg-edges-layer">' + es.map((e) => svgEdge(e.f, e.t, e.d, 'svg-edge', '')).join('') + '</g><g class="svg-nodes-layer">' + (d.nodes || []).map((n) => {
    const rl = n.lf ? 'core' : 'entry', tl = toLines(n.t), my = Math.round(n.y + n.h / 2), ty = Math.round(n.y + (n.h - (tl.length - 1) * 16) / 2 + 4);
    return openNodeG(n.id, joinLines(tl), (n.fc ? n.fc + ' ' + I18N.fileUnit : I18N.fileUnit) + ' · ' + n.id, '', rl, '') + svgRect(n.x, n.y, n.w, n.h, 7, 'svg-node-box') + svgIcon(n.x + 8, my - 6, rl, 12) + svgMultiText(n.x + 24, ty, 'svg-node-title', tl, 16, ' style="font-size:12px"') + (n.fc > 1 ? svgText(n.x + n.w - 10, my + 4, 'svg-node-meta', n.fc, ' text-anchor="end"') : '') + '</g>';
  }).join('') + '</g>';
  return wrapSvg('tree', d.w, d.h, body, 'tree');
}`)
    entries.push('tree: buildTreeSvg')
  }

  if (needSvg('erd')) {
    builders.push(`function buildErdSvg(d) {
  const edgesH = (d.edges || []).map((e) => { const p = svgEdge(e.f, e.t, e.d, 'svg-edge' + (e.bk ? ' is-back-edge' : ''), ' marker-end="url(#pf-arr-accent)"', e.bk); return e.l && e.lb ? p + svgEdgePillBox(e.f, e.t, e.lb, e.l) : p; }).join('');
  const nodesH = (d.nodes || []).map((n) => {
    const hh = Math.max(36, n.hh || 36), y0 = n.y + hh + 20;
    let rows = (n.flds || []).map((f, i) => svgText(n.x + 12, y0 + i * 22, 'svg-node-meta', String(f))).join('');
    if (n.ex > 0) rows += svgText(n.x + 12, y0 + (n.flds?.length || 0) * 22, 'svg-node-id', '+' + n.ex + ' ' + I18N.inspFields);
    return openNodeG(n.id, joinLines(n.t), ((n.aflds || n.flds || []).length) + ' ' + I18N.inspFields, '', 'data', '') + svgRect(n.x, n.y, n.w, n.h, 9, 'svg-node-box') + svgLine(n.x, n.y + hh, n.x + n.w, n.y + hh, 'svg-zone-divider') + svgIcon(n.x + 10, n.y + 12, 'data', 12) + svgMultiText(n.x + 26, n.y + 23, 'svg-node-title', n.t, 18) + rows + '</g>';
  }).join('');
  return wrapSvg('erd', d.w, d.h, '<g class="svg-edges-layer">' + edgesH + '</g><g class="svg-nodes-layer">' + nodesH + '</g>', 'erd');
}`)
    entries.push('erd: buildErdSvg')
  }

  if (needSvg('class')) {
    builders.push(`function buildClassSvg(d) {
  const edgesH = (d.edges || []).map((e) => {
    const dash = e.ls === 'dashed' ? ' stroke-dasharray="6 4"' : (e.ls === 'dotted' ? ' stroke-dasharray="2 3"' : '');
    const p = svgEdge(e.f, e.t, e.d, 'svg-edge' + (e.bk ? ' is-back-edge' : ''), dash + ' marker-end="url(#pf-arr-' + (e.mk === 'hollow-diamond' ? 'dia' : 'tri') + ')"', e.bk);
    return e.l && e.lb ? p + svgEdgePillBox(e.f, e.t, e.lb, e.l) : p;
  }).join('');
  const nodesH = (d.nodes || []).map((n) => {
    const k = n.k || 'class', rl = (k === 'interface' || k === 'trait') ? 'service' : 'core';
    return openNodeG(n.id, joinLines(toLines(n.t)), k, '', rl, '') + svgRect(n.x, n.y, n.w, n.h, 9, 'svg-node-box') + svgIcon(n.x + 10, n.y + 11, rl, 12) + svgText(n.x + 26, n.y + 21, 'svg-node-id', '<<' + k + '>>') + svgMultiText(n.x + n.w / 2, n.y + 42, 'svg-node-title', n.t, 17, ' text-anchor="middle"') + '</g>';
  }).join('');
  return wrapSvg('class', d.w, d.h, '<g class="svg-edges-layer">' + edgesH + '</g><g class="svg-nodes-layer">' + nodesH + '</g>', 'class');
}`)
    entries.push('class: buildClassSvg')
  }

  if (needSvg('sequence')) {
    builders.push(`function buildSequenceSvg(d) {
  const ch = (Array.isArray(d.chains) && d.chains.length > 0 ? d.chains : [d])[S.seqIdx] || (d.chains ? d.chains[0] : d);
  const ll = '<g class="svg-lifelines">' + (ch.lifelines || []).map((l) => svgLine(l.x, l.y1, l.x, l.y2, 'svg-lifeline')).join('') + '</g>';
  const ms = '<g class="svg-edges-layer">' + (ch.messages || []).map((m) => svgEdge(m.f, m.t, m.d, 'svg-edge is-active', ' marker-end="url(#pf-arr-accent)"') + (m.l ? svgEdgePillCenter(m.f, m.t, m.lx, m.ly - 2, m.l) : '')).join('') + '</g>';
  const ns = '<g class="svg-nodes-layer">' + (ch.nodes || []).map((n) => simpleNodeCard(n, 'entry', n.src || n.id, ' is-axis-locked', 8)).join('') + '</g>';
  return wrapSvg('sequence', ch.w || d.w, ch.h || d.h, ll + ms + ns, 'sequence');
}`)
    entries.push('sequence: buildSequenceSvg')
  }

  if (needSvg('lifecycle')) {
    builders.push(`function buildLifecycleSvg(d) {
  const mf = S.lcMid || '';
  const groups = (d.groups || []).filter((g) => !mf || g.id === mf);
  const gHtml = groups.map((g) => '<g class="svg-zone">' + svgRect(g.x, g.y, g.w, g.h, 12, 'svg-zone-box') + svgText(g.x + 14, g.y + 24, 'svg-zone-title', g.t) + (g.src ? svgText(g.x + g.w - 14, g.y + 24, 'svg-zone-meta', g.src, ' text-anchor="end"') : '') + svgLine(g.x, g.y + 34, g.x + g.w, g.y + 34, 'svg-zone-divider') + '</g>').join('');
  const eHtml = '<g class="svg-edges-layer">' + (d.edges || []).filter((e) => !mf || e.mid === mf).map((e) => {
    const p = svgEdge(e.f, e.t, e.d, e.rb || e.bk ? 'svg-edge pf-edge-modified is-back-edge' : 'svg-edge is-active', ' marker-end="url(#pf-arr-' + (e.rb || e.bk ? 'route' : 'accent') + ')"', e.rb || e.bk);
    return e.l && e.lb ? p + svgEdgePillBox(e.f, e.t, e.lb, e.l) : p;
  }).join('') + '</g>';
  const nHtml = '<g class="svg-nodes-layer">' + (d.nodes || []).filter((n) => !mf || n.mid === mf).map((n) => simpleNodeCard(n, n.sp ? 'service' : 'gate', n.sp ? 'spine' : 'branch', n.sp ? '' : ' is-downstream', 10)).join('') + '</g>';
  return wrapSvg('lifecycle', d.w, d.h, gHtml + eHtml + nHtml, 'lifecycle');
}`)
    entries.push('lifecycle: buildLifecycleSvg')
  }

  if (needSvg('dataflow')) {
    builders.push(`function buildDataflowSvg(d) {
  const gHtml = (d.groups || []).map((g) => '<g class="svg-zone">' + svgRect(g.x, g.y, g.w, g.h, 10, 'svg-zone-box') + svgText(g.x + 14, g.y + 24, 'svg-zone-title', g.t) + (g.src ? svgText(g.x + g.w - 14, g.y + 24, 'svg-zone-meta', g.src, ' text-anchor="end"') : '') + svgLine(g.x, g.y + 34, g.x + g.w, g.y + 34, 'svg-zone-divider') + '</g>').join('');
  const eHtml = '<g class="svg-edges-layer">' + (d.edges || []).map((e) => { const p = svgEdge(e.f, e.t, e.d, 'svg-edge is-active' + (e.bk ? ' is-back-edge' : ''), ' marker-end="url(#pf-arr-accent)"', e.bk); return e.l && e.lb ? p + svgEdgePillBox(e.f, e.t, e.lb, e.l) : p; }).join('') + '</g>';
  const nHtml = '<g class="svg-nodes-layer">' + (d.nodes || []).map((n) => simpleNodeCard(n, 'service', n.src || n.id, '', 8)).join('') + '</g>';
  return wrapSvg('dataflow', d.w, d.h, gHtml + eHtml + nHtml, 'dataflow');
}`)
    entries.push('dataflow: buildDataflowSvg')
  }

  if (needSvg('timeline')) {
    builders.push(`function buildTimelineSvg(d) {
  const ay = d.axis ? d.axis.y : 0, cw = d.cw || 248, ch = d.ch || 62;
  const axH = d.axis ? svgLine(d.axis.x1, ay, d.axis.x2, ay, 'svg-axis') : '';
  const brH = (d.breaks || []).map((b) => '<path class="svg-quiet-break" d="M' + (b.x - 6) + ' ' + (b.y - 8) + 'L' + (b.x - 2) + ' ' + (b.y + 8) + 'M' + (b.x + 2) + ' ' + (b.y - 8) + 'L' + (b.x + 6) + ' ' + (b.y + 8) + '"/>' + svgText(b.x, b.y - 13, 'svg-node-meta', b.l, ' text-anchor="middle"')).join('');
  const stems = d.axis ? '<g class="svg-edges-layer">' + (d.nodes || []).map((n) => svgLine(Math.round(n.x + (n.w || cw) / 2), n.y < ay ? n.y + (n.h || ch) : n.y, Math.round(n.x + (n.w || cw) / 2), ay, 'svg-edge')).join('') + '</g>' : '';
  const ns = '<g class="svg-nodes-layer">' + (d.nodes || []).map((n) => {
    const nw = n.w || cw, nh = n.h || ch, isTag = n.k === 'tag', rl = isTag ? 'external' : 'service';
    const mt = (n.dt ? n.dt + ' · ' : '') + (isTag ? (I18N.diagRoleLabels.timeline?.external || 'Tag') : (I18N.diagRoleLabels.timeline?.service || 'Milestone'));
    return openNodeG(n.id, joinLines(n.t), mt, ' is-axis-locked', rl, '') + svgRect(n.x, n.y, nw, nh, 8, 'svg-node-box') + svgIcon(n.x + 9, n.y + 10, rl, 12) + svgText(n.x + 25, n.y + 20, 'svg-node-id', mt) + svgMultiText(n.x + 10, n.y + 40, 'svg-node-title', n.t, 16, ' style="font-size:12px"') + '</g>';
  }).join('') + '</g>';
  return wrapSvg('timeline', d.w, d.h, axH + brH + stems + ns, 'timeline');
}`)
    entries.push('timeline: buildTimelineSvg')
  }

  if (needSvg('waterfall') && hasWaterfall) {
    builders.push(`function buildWaterfallSvg(d) {
  const tks = (d.ticks || []).map((tk) => svgLine(tk.x, 48, tk.x, d.h - 20, 'svg-zone-divider') + svgText(tk.x, 40, 'svg-node-meta', tk.l, ' text-anchor="middle"')).join('');
  const ns = '<g class="svg-nodes-layer">' + (d.nodes || []).map((n) => {
    const rt = d.totalMs ? (n.ms || 0) / d.totalMs : 0, rl = rt >= 0.35 ? 'external' : (rt >= 0.15 ? 'data' : 'service');
    const tl = toLines(n.t), my = Math.round(n.y + n.h / 2) + 4, ty = Math.round(n.y + (n.h - (tl.length - 1) * 16) / 2 + 4);
    return openNodeG(n.id, joinLines(tl), n.ms + 'ms', ' is-axis-locked', rl, '') + svgMultiText(n.lx, ty, 'svg-node-title', tl, 16, ' style="font-size:12px"') + svgRect(n.bx, n.y + 5, n.bw, Math.max(12, n.h - 10), 4, 'svg-wf-bar') + svgText(n.bx + n.bw + 6, my, 'svg-node-meta', n.ms + 'ms') + '</g>';
  }).join('') + '</g>';
  return wrapSvg('waterfall', d.w, d.h, tks + ns, 'waterfall');
}`)
    entries.push('waterfall: buildWaterfallSvg')
  }

  if (needSvg('churn-hotspots') && hasChurn) {
    builders.push(`function buildChurnSvg(d) {
  const ns = '<g class="svg-nodes-layer">' + (d.nodes || []).map((n) => {
    const rl = n.cyc || n.pct >= 65 ? 'external' : (n.pct >= 30 ? 'data' : 'service'), tl = toLines(n.t), my = Math.round(n.y + n.h / 2) + 4, ty = Math.round(n.y + (n.h - (tl.length - 1) * 15) / 2 + 4);
    const stat = n.ch + ' ' + I18N.commitsLbl + ' · ' + n.loc + 'L · ' + n.fi + '/' + n.fo + (n.cyc ? ' · ' + I18N.churnCycleBadge : '');
    return openNodeG(n.id, joinLines(tl), stat, ' is-axis-locked', rl, '') + svgMultiText(n.lx, ty, 'svg-node-id', tl, 15) + svgRect(n.bx, n.y + 6, n.bw, Math.max(14, n.h - 12), 5, 'svg-wf-bar') + svgText(n.bx + n.bw + 8, my, 'svg-node-meta', stat) + '</g>';
  }).join('') + '</g>';
  return wrapSvg('churn-hotspots', d.w, d.h, ns, 'churn-hotspots');
}`)
    entries.push("'churn-hotspots': buildChurnSvg")
  }

  return `
function svgRect(x, y, w, h, rx, cls) { return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + rx + '" class="' + cls + '"/>'; }
function svgLine(x1, y1, x2, y2, cls) { return '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" class="' + cls + '"/>'; }
function svgText(x, y, cls, txt, extra) { return '<text x="' + x + '" y="' + y + '"' + (extra || '') + ' class="' + cls + '">' + E(txt) + '</text>'; }
function svgIcon(x, y, role, sz) { return '<use href="#pf-ico-' + E(role || 'core') + '" x="' + x + '" y="' + y + '" width="' + (sz || 12) + '" height="' + (sz || 12) + '" class="svg-role-ico"/>'; }
function svgMultiText(x, y, cls, lines, lh, extra) {
  const arr = toLines(lines);
  if (!arr.length) return '';
  if (arr.length === 1) return svgText(x, y, cls, arr[0], extra);
  return '<text x="' + x + '" y="' + y + '"' + (extra || '') + ' class="' + cls + '">' + arr.map((s, i) => '<tspan x="' + x + '"' + (i ? ' dy="' + (lh || 16) + '"' : '') + '>' + E(s) + '</tspan>').join('') + '</text>';
}
function svgEdge(f, t, d, cls, extra, bk) { return '<path class="' + (cls || 'svg-edge') + '" data-edge-id="' + E(f + '->' + t) + '" data-from-id="' + E(f) + '" data-to-id="' + E(t) + '"' + (bk ? ' data-back-edge="1"' : '') + ' d="' + E(d) + '"' + (extra || '') + '/>'; }
function svgEdgePillBox(f, t, lb, lbl) {
  const ox = Math.round(lb[0] + lb[2] / 2), oy = Math.round(lb[1] + lb[3] / 2);
  return '<g class="svg-edge-lbl" data-from-id="' + E(f) + '" data-to-id="' + E(t) + '" data-ox="' + ox + '" data-oy="' + oy + '"><title>' + E(lbl) + '</title>' + svgRect(lb[0], lb[1], lb[2], lb[3], 4, 'svg-edge-pill') + svgText(ox, Math.round(lb[1] + lb[3] / 2 + 3.5), 'svg-edge-pill-txt', lbl, ' text-anchor="middle"') + '</g>';
}
function svgEdgePillCenter(f, t, x, y, lbl) {
  let w = 0; for (const c of String(lbl || '')) w += c.charCodeAt(0) > 127 ? 10.8 : 6.4;
  const pw = Math.max(42, Math.min(184, Math.ceil(w) + 18));
  return svgEdgePillBox(f, t, [Math.round(x - pw / 2), Math.round(y - 9), pw, 18], lbl);
}
function openNodeG(id, title, meta, extraCls, role, ds) { return '<g class="svg-node' + (extraCls || '') + (ds ? ' pf-diff-' + E(ds) : '') + '" data-node-id="' + E(id) + '" data-diag-title="' + E(title || id) + '" data-diag-meta="' + E(meta || '') + '" data-role="' + E(role || 'core') + '" data-state="' + E(ds || 'context') + '" tabindex="0">'; }
function diffBadgeSvg(x, y, w, h, ds) {
  const tag = ds && I18N.diffTags ? I18N.diffTags[ds] : '';
  if (!tag || w < 64) return '';
  const sm = h < 68, pw = sm ? 44 : 50, ph = sm ? 16 : 18, px = x + w - (sm ? pw + 6 : pw + 10), py = sm ? Math.round(y + (h - ph) / 2) : y + 9;
  return svgRect(px, py, pw, ph, sm ? 8 : 9, 'svg-diff-pill-' + E(ds)) + svgText(px + pw / 2, py + (sm ? 11.5 : 12.5), 'svg-diff-tag svg-diff-' + E(ds), tag, ' text-anchor="middle"');
}
function simpleNodeCard(n, role, meta, extraCls, rx) {
  const tl = toLines(n.t), ty = Math.round(n.y + (n.h - (tl.length - 1) * 16) / 2 + 4);
  return openNodeG(n.id, joinLines(tl), meta, extraCls, role, '') + svgRect(n.x, n.y, n.w, n.h, rx || 8, 'svg-node-box') + svgIcon(n.x + 9, Math.round(n.y + n.h / 2) - 6, role, 12) + svgMultiText(n.x + n.w / 2 + 5, ty, 'svg-node-title', tl, 16, ' text-anchor="middle" style="font-size:12px"') + '</g>';
}
function wrapSvg(id, w, h, body, label, extraCls) {
  const W0 = Math.max(480, Math.round(+w || 720)), H0 = Math.max(280, Math.round(+h || 400));
  const vb = '-24 -76 ' + (W0 + 48) + ' ' + (H0 + 160);
  return '<svg id="svg-' + E(id) + '" class="pf-studio-svg' + (extraCls || '') + '" viewBox="' + vb + '" data-base-vb="' + vb + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="' + E(label || id) + '"><g class="svg-world">' + body + '</g></svg>';
}
${builders.join('\n')}
const DIAG_BUILDERS = { ${entries.join(', ')} };
function buildDiagramSvg(tabId, data) {
  if (tabId === AR) return DIAG_BUILDERS.architecture ? DIAG_BUILDERS.architecture(data) : '';
  const d = data.diagrams && data.diagrams[tabId];
  return d && DIAG_BUILDERS[tabId] ? DIAG_BUILDERS[tabId](d) : '';
}`
}
