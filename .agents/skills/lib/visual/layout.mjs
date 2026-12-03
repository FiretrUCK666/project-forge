/**
 * visual/layout.mjs —— `architecture` 域树分层、`workflow` 多根调用流与 10 镜头 + Churn 热点统一纯函数调度器。
 *
 * 根治底部域裁断（逐行精确累加 `rowHeights` 并经 `expandVisualBounds` 兜底覆盖全量边与域盒）；
 * 严格零同步几何校验耦合、零第三方依赖。
 */

import { DIAGRAM_TITLES, DIAGRAM_TITLES_EN } from './evidence.mjs'
import {
  layoutChurnHotspotsView,
  layoutDataflowDiagram,
  layoutLifecycleDiagram,
  layoutTimelineDiagram,
  layoutWaterfallDiagram,
} from './layout-charts.mjs'
import {
  layoutClassDiagram,
  layoutErdDiagram,
  layoutSequenceDiagram,
  layoutTreeDiagram,
} from './layout-diagrams.mjs'
import {
  collectPlacedEdgeLabels,
  expandVisualBounds,
  kahnTopoSortWithBackEdges,
  measureTextPx,
  mergeAcyclicEdgePairs,
  roundCoord,
  routeEdgesOrthogonal,
  wrapVisualText,
} from './router.mjs'
import { buildRoleLegend, compactEdgeActionLabel, placeEdgeLabels, resolveDomainTitle } from './semantics.mjs'

export const VISUAL_DIFF_STATES = Object.freeze(['added', 'modified', 'removed', 'impacted', 'context'])

const SAFE_HREF_PROTOCOLS = new Set(['http:', 'https:', 'file:'])

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function escapeXml(value) {
  return escapeHtml(value)
}

export function escapeJsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

/** 按句读或词边界语义截取预览文本，避免在路径或标识符中间切断。 */
export function clipAtSemanticBoundary(raw, maxLen = 150) {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim()
  if (!maxLen || s.length <= maxLen) return { preview: s, truncated: false }
  const minPos = Math.floor(maxLen * 0.5)
  const searchEnd = Math.min(s.length, maxLen + 1)
  let cut = -1
  for (const mk of ['。', '；', '！', '？', '. ', '; ']) {
    const idx = s.lastIndexOf(mk, searchEnd)
    if (idx >= minPos) cut = Math.max(cut, idx + mk.trimEnd().length)
  }
  if (cut < minPos) {
    for (const mk of ['，', '、', '：', '）', ', ', ') ']) {
      const idx = s.lastIndexOf(mk, searchEnd)
      if (idx >= minPos) cut = Math.max(cut, idx + (mk.endsWith(' ') ? mk.length - 1 : mk.length))
    }
  }
  if (cut < minPos) {
    const isTok = (ch) => /[A-Za-z0-9_./:-]/.test(ch || '')
    let pos = maxLen
    if (isTok(s[pos - 1]) && isTok(s[pos])) {
      let fwd = pos
      while (fwd < s.length && fwd - maxLen <= 44 && isTok(s[fwd])) fwd += 1
      if (fwd < s.length && !isTok(s[fwd])) pos = fwd
      else {
        let back = pos - 1
        while (back > minPos && isTok(s[back])) back -= 1
        if (back >= minPos) pos = back
      }
    }
    cut = pos
  }
  const preview = s.slice(0, cut).replace(/[，、：；,;:\s]+$/, '').trim()
  if (!preview || preview.length >= s.length) return { preview: s, truncated: false }
  return { preview: `${preview}...`, truncated: true }
}

/** 将本地路径规范化为不含宿主机绝对前缀的相对路径。 */
export function toSafeRelPath(rawPath) {
  let p = String(rawPath ?? '').trim()
  if (!p) return ''
  p = p.replace(/^file:\/\/\/?/i, '').replace(/\\/g, '/')
  p = p.replace(/^[a-zA-Z]:\/(?:Users|Documents and Settings)\/[^/]+\//i, '').replace(/^\/(?:Users|home)\/[^/]+\//i, '')
  return p.replace(/^[a-zA-Z]:\//, '').replace(/^\/+/, '').replace(/^\.\//, '')
}

/** 严格 URI 白名单校验：放行 `http:`/`https:`/`file:` 与安全相对路径 `./...`，拦 `javascript:`/`data:`/`vbscript:`/`//`。 */
export function sanitizeVisualHref(rawUrl) {
  const s = String(rawUrl ?? '').trim()
  if (!s || /[\u0000-\u001f\u007f]/.test(s)) return ''
  if (s.startsWith('//')) return ''
  if (/^\.\/[^\\]+$/.test(s) && !s.includes('..')) return s
  const compact = s.replace(/[\u0000-\u0020]+/g, '')
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(compact)
  if (!schemeMatch) return ''
  const scheme = `${schemeMatch[1].toLowerCase()}:`
  if (!SAFE_HREF_PROTOCOLS.has(scheme)) return ''
  try {
    const parsed = new URL(compact)
    return SAFE_HREF_PROTOCOLS.has(parsed.protocol.toLowerCase()) ? s : ''
  } catch {
    return ''
  }
}

/** 图片源地址白名单校验（额外放行安全 `data:image/(png|jpeg|jpg|webp|gif);base64,...`）。 */
export function sanitizeVisualImgSrc(rawSrc) {
  const s = String(rawSrc ?? '').trim()
  if (!s || /[\u0000-\u001f\u007f]/.test(s)) return ''
  const compact = s.replace(/[\u0000-\u0020]+/g, '')
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(compact)) return compact
  return sanitizeVisualHref(s)
}

const resolveEdgeState = (src, dst) => (
  (src.diffState === 'added' || dst.diffState === 'added')
    ? 'added'
    : ((src.diffState === 'removed' || dst.diffState === 'removed')
        ? 'removed'
        : ((src.diffState !== 'context' || dst.diffState !== 'context') ? 'impacted' : 'context'))
)

const ACTOR_TITLES_ZH = Object.freeze({
  maintainer: '维护与治理', planner: '规划与设计', coordinator: '主调度协调',
  implementer: '实施与验证', reviewer: '独立审查', explore: '只读探索',
  critic: '内审批评', human: '人工拍板', user: '终端用户', system: '系统引擎',
})

function formatActorLabel(actor, locale) {
  const key = String(actor || '').trim()
  if (!key) return locale === 'en' ? 'System' : '系统引擎'
  if (locale === 'en') return key
  return ACTOR_TITLES_ZH[key.toLowerCase()] || key
}

/** `architecture` 域树分层布局（融合声明 `dependsOn` + 静态导入聚合边，逐行累加 `rowHeights` 彻底杜绝底部域裁断）。 */
export function layoutArchitectureDiagram(viewModel, { locale = 'zh-CN' } = {}) {
  const isEn = locale === 'en'
  const graph = viewModel?.views?.dependencyGraph || {}
  const rawNodes = Array.isArray(graph.nodes) ? graph.nodes : []
  const rawEdges = Array.isArray(graph.edges) ? graph.edges : []
  const rawDomains = Array.isArray(graph.domains) ? graph.domains : []

  if (rawNodes.length === 0) {
    return {
      id: 'architecture', kind: 'architecture', active: false, width: 680, height: 400,
      boxes: [], nodes: [], edges: [], labels: [], domains: [], groups: [], roleLegend: [], edgeLabelsDeferred: false,
      meta: { domainCount: 0, nodeCount: 0, edgeCount: 0, synthesized: Boolean(graph.synthesized) },
    }
  }

  const nodeById = new Map(rawNodes.map((n) => [n.id, n]))
  const domMap = new Map()
  for (const d of rawDomains) {
    if (!d?.id) continue
    domMap.set(String(d.id), { id: String(d.id), title: resolveDomainTitle(d, String(d.id)), featureIds: [] })
  }
  for (const n of rawNodes) {
    const domId = String(n.domain || 'core')
    if (!domMap.has(domId)) domMap.set(domId, { id: domId, title: String(n.domainTitle || domId), featureIds: [] })
    domMap.get(domId).featureIds.push(n.id)
  }
  const activeDomains = [...domMap.values()].filter((d) => d.featureIds.length > 0)

  // Provider -> consumer directed edges (`dep -> importer`) so topological order flows upstream -> downstream
  const directedPairs = []
  const seenEdge = new Set()
  const edgeMetaByKey = new Map()
  for (const e of rawEdges) {
    const dep = e?.to
    const imp = e?.from
    if (!dep || !imp || dep === imp || !nodeById.has(dep) || !nodeById.has(imp)) continue
    const k = `${dep}->${imp}`
    if (seenEdge.has(k)) continue
    seenEdge.add(k)
    directedPairs.push([dep, imp])
    edgeMetaByKey.set(k, e)
  }

  const domEdges = []
  const crossDeg = new Map(activeDomains.map((d) => [d.id, 0]))
  const seenDom = new Set()
  for (const [u, v] of directedPairs) {
    const du = String(nodeById.get(u)?.domain || 'core')
    const dv = String(nodeById.get(v)?.domain || 'core')
    if (du === dv) continue
    const dk = `${du}->${dv}`
    if (seenDom.has(dk)) continue
    seenDom.add(dk)
    domEdges.push([du, dv])
    crossDeg.set(du, (crossDeg.get(du) || 0) + 1)
    crossDeg.set(dv, (crossDeg.get(dv) || 0) + 1)
  }
  const { rank: domRank } = kahnTopoSortWithBackEdges(
    activeDomains.map((d) => d.id),
    domEdges,
    (a, b) => ((crossDeg.get(b) || 0) - (crossDeg.get(a) || 0)) || a.localeCompare(b),
  )

  const orderedDomains = activeDomains.map((d) => {
    const intraSet = new Set(d.featureIds)
    const intraPairs = directedPairs.filter(([u, v]) => intraSet.has(u) && intraSet.has(v))
    const { order } = kahnTopoSortWithBackEdges(d.featureIds, intraPairs, (a, b) => a.localeCompare(b))
    return { ...d, featureIds: order, layer: domRank.get(d.id) || 0, crossDeg: crossDeg.get(d.id) || 0 }
  }).sort((a, b) => (a.layer - b.layer) || (b.crossDeg - a.crossDeg) || (b.featureIds.length - a.featureIds.length) || a.id.localeCompare(b.id))

  const cardW = 284
  const domPadX = 26
  const domPadBottom = 24
  const canvasPad = 40
  const edgeDensity = directedPairs.length / Math.max(1, rawNodes.length)
  const dt = Math.max(0, Math.min(1, (edgeDensity - 0.8) / 2.2))
  const cardGapX = Math.round(48 + 36 * dt)
  const cardGapY = Math.round(34 + 20 * dt)
  const domGapX = Math.round(72 + 28 * dt)
  const domGapY = Math.round(84 + 24 * dt)
  const domCols = orderedDomains.length <= 1 ? 1 : (orderedDomains.length <= 4 ? 2 : 3)

  const preppedDomains = orderedDomains.map((dom) => {
    const items = dom.featureIds.map((fid) => nodeById.get(fid)).filter(Boolean)
    const innerCols = items.length <= 1 ? 1 : (items.length >= 6 ? 3 : 2)
    const innerRows = Math.max(1, Math.ceil(items.length / innerCols))
    const cardPlans = items.map((feat) => {
      const diffState = feat.diffState || 'context'
      const isDiff = diffState !== 'context'
      const idLines = wrapVisualText(feat.id, cardW - 30 - (isDiff ? 66 : 14), { fontSize: 10.5, mono: true })
      const titleLines = wrapVisualText(feat.title || feat.id, cardW - 28, { fontSize: 13, bold: true })
      const rawSummary = String(feat.description || '').trim()
      const summaryLines = rawSummary ? wrapVisualText(rawSummary, cardW - 28, { fontSize: 10.5 }) : []
      const idBlockH = Math.max(1, idLines.length) * 14
      const titleTop = 18 + idBlockH + 8
      const sumTop = titleTop + Math.max(1, titleLines.length) * 18 + 6
      const neededH = Math.max(112, sumTop + Math.max(1, summaryLines.length) * 15 + 12)
      return { feat, diffState, idLines, titleLines, rawSummary, summaryLines, neededH }
    })
    const innerRowHeights = Array.from({ length: innerRows }, (_, r) => {
      const slice = cardPlans.slice(r * innerCols, (r + 1) * innerCols)
      return Math.max(112, ...slice.map((p) => p.neededH))
    })
    const rawW = domPadX * 2 + innerCols * cardW + Math.max(0, innerCols - 1) * cardGapX
    const modMetaText = isEn ? `${items.length} mod` : `${items.length} 模块`
    const metaReserve = Math.max(58, measureTextPx(modMetaText, 11, { mono: true }) + 22)
    const domTitleLines = wrapVisualText(dom.title, rawW - 48 - metaReserve, { fontSize: 13, bold: true })
    const headStripH = domTitleLines.length > 1 ? (22 + domTitleLines.length * 18) : 36
    const domHeaderH = headStripH + 18
    const innerTotalH = innerRowHeights.reduce((a, b) => a + b, 0) + Math.max(0, innerRows - 1) * cardGapY
    return {
      dom, items, cardPlans, innerCols, innerRows, innerRowHeights, domTitleLines, headStripH, domHeaderH,
      w: rawW, h: domHeaderH + innerTotalH + domPadBottom,
    }
  })

  const rowCount = Math.ceil(preppedDomains.length / domCols)
  const colWidths = Array.from({ length: domCols }, () => 0)
  const rowHeights = Array.from({ length: rowCount }, () => 0)
  preppedDomains.forEach((pd, idx) => {
    const c = idx % domCols
    const r = Math.floor(idx / domCols)
    colWidths[c] = Math.max(colWidths[c], pd.w)
    rowHeights[r] = Math.max(rowHeights[r], pd.h)
  })
  const colOffsets = []
  const rowOffsets = []
  let accX = canvasPad
  let accY = canvasPad
  for (let c = 0; c < domCols; c += 1) { colOffsets[c] = accX; accX += colWidths[c] + domGapX }
  for (let r = 0; r < rowCount; r += 1) { rowOffsets[r] = accY; accY += rowHeights[r] + domGapY }

  const baseW = Math.max(680, accX - domGapX + canvasPad)
  if (domCols === 1 && colWidths[0] < baseW - canvasPad * 2) colOffsets[0] = Math.round((baseW - colWidths[0]) / 2)

  const domainBoxes = []
  const featureBoxes = []
  const featureBoxMap = new Map()
  preppedDomains.forEach((pd, idx) => {
    const col = idx % domCols
    const row = Math.floor(idx / domCols)
    const x = colOffsets[col]
    const y = rowOffsets[row]
    const w = colWidths[col]
    const h = rowHeights[row]
    const modMetaText = isEn ? `${pd.items.length} mod` : `${pd.items.length} 模块`
    const metaReserve = Math.max(58, measureTextPx(modMetaText, 11, { mono: true }) + 22)
    const finalTitleLines = wrapVisualText(pd.dom.title, w - 48 - metaReserve, { fontSize: 13, bold: true })
    domainBoxes.push({
      id: pd.dom.id, title: pd.dom.title, shortTitle: pd.dom.title, titleLines: finalTitleLines,
      headH: pd.headStripH, domHeaderH: pd.domHeaderH, layer: pd.dom.layer, isContainer: true,
      x, y, w, h, row, col, featureCount: pd.items.length,
    })
    const startX = x + Math.round((w - (pd.innerCols * cardW + Math.max(0, pd.innerCols - 1) * cardGapX)) / 2)
    let rAccY = y + pd.domHeaderH
    const rowYOffsets = []
    for (let r = 0; r < pd.innerRows; r += 1) { rowYOffsets[r] = rAccY; rAccY += pd.innerRowHeights[r] + cardGapY }
    pd.cardPlans.forEach((plan, fIdx) => {
      const fCol = fIdx % pd.innerCols
      const fRow = Math.floor(fIdx / pd.innerCols)
      const fx = startX + fCol * (cardW + cardGapX)
      const fy = rowYOffsets[fRow]
      const fh = pd.innerRowHeights[fRow]
      const { feat, diffState, idLines, titleLines, rawSummary, summaryLines } = plan
      const box = {
        ...feat,
        idLines, shortTitle: feat.title || feat.id, titleLines, shortSummary: rawSummary, summaryLines,
        domainTitle: pd.dom.title, x: fx, y: fy, w: cardW, h: fh,
        cx: roundCoord(fx + cardW / 2), cy: roundCoord(fy + fh / 2), diffState,
      }
      featureBoxes.push(box)
      featureBoxMap.set(feat.id, box)
    })
  })

  const rawRoutedEdges = []
  for (const [dep, imp] of directedPairs) {
    const src = featureBoxMap.get(dep)
    const dst = featureBoxMap.get(imp)
    if (!src || !dst) continue
    const edgeState = resolveEdgeState(src, dst)
    const meta = edgeMetaByKey.get(`${dep}->${imp}`) || {}
    const isBackEdge = Boolean(meta.hasFileCycle)
    const label = meta.label ? compactEdgeActionLabel(meta.label, 22) : ''
    rawRoutedEdges.push({
      id: `${src.id}->${dst.id}`, fromId: src.id, toId: dst.id,
      edgeState, source: meta.source || 'declared', impacted: edgeState !== 'context', isBackEdge,
      ...(meta.callCount ? { callCount: meta.callCount } : {}),
      ...(meta.labelTier ? { labelTier: meta.labelTier } : {}),
      ...(Array.isArray(meta.refs) && meta.refs.length > 0 ? { refs: meta.refs } : {}),
      ...(label ? { label } : {}),
    })
  }

  const { edges } = routeEdgesOrthogonal(rawRoutedEdges, featureBoxMap, featureBoxes, { clearance: 14, pad: 14, bendPenalty: 18, radius: 10 })
  const domHeadObs = domainBoxes.map((d) => ({ x: d.x, y: d.y, w: d.w, h: Math.max(36, d.headH || 36) }))
  let dims = expandVisualBounds(featureBoxes, edges, domainBoxes, canvasPad, baseW, 400)
  const { edgeLabelsDeferred } = placeEdgeLabels(edges, [...featureBoxes, ...domHeadObs], { maxPlaced: 28, canvasW: dims.width, canvasH: dims.height })
  dims = expandVisualBounds(featureBoxes, edges, domainBoxes, canvasPad, baseW, 400)
  const labels = collectPlacedEdgeLabels(edges)
  const roleLegend = Array.isArray(graph.roleLegend) && graph.roleLegend.length > 0
    ? graph.roleLegend
    : buildRoleLegend(featureBoxes, { locale })

  return {
    id: 'architecture', kind: 'architecture', active: featureBoxes.length > 0,
    width: dims.width, height: dims.height,
    boxes: featureBoxes, nodes: featureBoxes, edges, labels,
    domains: domainBoxes, groups: domainBoxes, roleLegend, edgeLabelsDeferred,
    meta: { domainCount: domainBoxes.length, nodeCount: featureBoxes.length, edgeCount: edges.length, synthesized: Boolean(graph.synthesized) },
  }
}

/** `workflow` 多根泳道与调用流 DAG 布局（显式保留 `isBackEdge`，支持 `feature-map` 与 `multi-root-dag` 双形态）。 */
export function layoutWorkflowDiagram(viewModel, { locale = 'zh-CN' } = {}) {
  const isEn = locale === 'en'
  const wfEv = viewModel?.diagrams?.workflow || null
  const graph = viewModel?.views?.dependencyGraph || {}
  const graphNodeMap = new Map((graph.nodes || []).map((n) => [n.id, n]))
  if (!wfEv || wfEv.empty) {
    return {
      id: 'workflow', kind: 'workflow', active: false, width: 640, height: 320,
      boxes: [], nodes: [], edges: [], labels: [], lanes: [], stages: [], groups: [],
      meta: { source: wfEv?.source || 'empty', nodeCount: 0, edgeCount: 0 },
    }
  }

  const wfNodes = []
  const rawPairs = []
  const explicitBackSet = new Set()
  const edgeLabelMap = new Map()
  const laneMap = new Map()

  if (wfEv.source === 'multi-root-dag' && Array.isArray(wfEv.nodes) && wfEv.nodes.length > 0) {
    for (const n of wfEv.nodes) {
      const laneId = String(n.lane || 'root')
      if (!laneMap.has(laneId)) laneMap.set(laneId, { id: laneId, title: laneId })
      const gn = graphNodeMap.get(n.id)
      wfNodes.push({
        id: n.id, title: String(n.label || n.id), description: gn?.description || '',
        laneId, diffState: gn?.diffState || 'context', role: gn?.role || 'service',
      })
    }
    for (const e of Array.isArray(wfEv.edges) ? wfEv.edges : []) {
      if (!e?.from || !e?.to || e.from === e.to) continue
      rawPairs.push([e.from, e.to])
      if (e.isBackEdge) explicitBackSet.add(`${e.from}->${e.to}`)
    }
  } else {
    const rawFlows = Array.isArray(wfEv.flows) ? wfEv.flows : []
    const stepByFeat = new Map()
    for (const fl of rawFlows) {
      const steps = Array.isArray(fl?.steps) ? fl.steps : []
      for (let i = 0; i < steps.length; i += 1) {
        const st = steps[i]
        const fid = String(st?.feature || '').trim()
        if (!fid) continue
        const actor = String(st?.actor || st?.lane || 'system').trim()
        if (!laneMap.has(actor)) laneMap.set(actor, { id: actor, title: formatActorLabel(actor, locale) })
        if (!stepByFeat.has(fid)) stepByFeat.set(fid, { actor, action: String(st?.action || '').trim() })
        if (i + 1 < steps.length) {
          const nxt = String(steps[i + 1]?.feature || '').trim()
          if (nxt && nxt !== fid) {
            rawPairs.push([fid, nxt])
            if (st?.action) edgeLabelMap.set(`${fid}->${nxt}`, compactEdgeActionLabel(st.action, 16))
          }
        }
      }
    }
    const usedIds = new Set([...stepByFeat.keys()])
    for (const fid of usedIds) {
      const gn = graphNodeMap.get(fid)
      const meta = stepByFeat.get(fid)
      wfNodes.push({
        id: fid, title: gn?.title || fid, description: meta?.action || gn?.description || '',
        laneId: meta?.actor || 'system', diffState: gn?.diffState || 'context', role: gn?.role || 'service',
      })
    }
    if (wfNodes.length === 0 && Array.isArray(wfEv.steps)) {
      for (const s of wfEv.steps) {
        const id = String(s.feature || s.id || '').trim()
        if (!id || usedIds.has(id)) continue
        usedIds.add(id)
        const laneId = String(s.actor || s.lane || 'system')
        if (!laneMap.has(laneId)) laneMap.set(laneId, { id: laneId, title: formatActorLabel(laneId, locale) })
        wfNodes.push({ id, title: String(s.action || s.label || id), description: '', laneId, diffState: 'context', role: 'service' })
      }
    }
  }

  if (wfNodes.length === 0) {
    return {
      id: 'workflow', kind: 'workflow', active: false, width: 640, height: 320,
      boxes: [], nodes: [], edges: [], labels: [], lanes: [], stages: [], groups: [],
      meta: { source: wfEv.source, nodeCount: 0, edgeCount: 0 },
    }
  }

  const nodeIds = wfNodes.map((n) => n.id)
  const idSet = new Set(nodeIds)
  const validPairs = rawPairs.filter(([u, v]) => idSet.has(u) && idSet.has(v) && u !== v)
  const acyclicPairs = mergeAcyclicEdgePairs([], validPairs.filter(([u, v]) => !explicitBackSet.has(`${u}->${v}`)))
  const { rank, backEdgeKeys } = kahnTopoSortWithBackEdges(nodeIds, acyclicPairs, (a, b) => a.localeCompare(b))
  for (const bk of explicitBackSet) backEdgeKeys.add(bk)
  const maxRank = Math.max(0, ...rank.values())

  const labelColW = 160
  const nodeW = 248
  const colGap = 68
  const nodeGapY = 26
  const lanePadY = 22
  const pad = 28
  const stageHeadH = 38
  const stages = Array.from({ length: maxRank + 1 }, (_, r) => ({
    index: r, title: isEn ? `Stage ${r + 1}` : `阶段 ${r + 1}`,
    x: pad + labelColW + 24 + r * (nodeW + colGap), y: pad, w: nodeW,
  }))
  const baseW = Math.max(680, labelColW + 24 + (maxRank + 1) * nodeW + maxRank * colGap + pad * 2)

  const lanes = []
  const flowNodes = []
  const flowNodeMap = new Map()
  let curY = pad + stageHeadH

  for (const lane of laneMap.values()) {
    const items = wfNodes.filter((n) => n.laneId === lane.id)
    if (items.length === 0) continue
    const byRank = new Map()
    for (const item of items) {
      const r = rank.get(item.id) || 0
      if (!byRank.has(r)) byRank.set(r, [])
      byRank.get(r).push(item)
    }
    let maxColH = 0
    const plannedByRank = new Map()
    for (const [r, group] of byRank.entries()) {
      let colH = 0
      const plans = group.map((item) => {
        const isDiff = item.diffState !== 'context'
        const idLines = wrapVisualText(item.id, nodeW - 26 - (isDiff ? 56 : 12), { fontSize: 10.5, mono: true })
        const titleLines = wrapVisualText(item.title, nodeW - 24, { fontSize: 13, bold: true })
        const summaryLines = item.description ? wrapVisualText(item.description, nodeW - 24, { fontSize: 10.5 }) : []
        const nh = Math.max(88, 18 + Math.max(1, idLines.length) * 14 + 8 + Math.max(1, titleLines.length) * 18 + (summaryLines.length ? 6 + summaryLines.length * 15 : 0) + 12)
        return { item, idLines, titleLines, summaryLines, nh }
      })
      for (let i = 0; i < plans.length; i += 1) colH += plans[i].nh + (i > 0 ? nodeGapY : 0)
      if (colH > maxColH) maxColH = colH
      plannedByRank.set(r, plans)
    }
    const laneTitleLines = wrapVisualText(lane.title, labelColW - 26, { fontSize: 13, bold: true })
    const laneH = Math.max(96, 46 + laneTitleLines.length * 18 + 16, lanePadY * 2 + maxColH)
    lanes.push({ id: lane.id, title: lane.title, shortTitle: lane.title, titleLines: laneTitleLines, isContainer: true, x: pad, y: curY, w: baseW - pad * 2, h: laneH, labelW: labelColW })
    for (const [r, plans] of plannedByRank.entries()) {
      let ny = curY + lanePadY
      for (const p of plans) {
        const nx = pad + labelColW + 24 + r * (nodeW + colGap)
        const node = {
          id: p.item.id, title: p.item.title, shortTitle: p.item.title,
          idLines: p.idLines, titleLines: p.titleLines, shortSummary: p.item.description, summaryLines: p.summaryLines,
          role: p.item.role, diffState: p.item.diffState, laneId: lane.id, rank: r,
          x: nx, y: ny, w: nodeW, h: p.nh, cx: roundCoord(nx + nodeW / 2), cy: roundCoord(ny + p.nh / 2),
        }
        flowNodes.push(node)
        flowNodeMap.set(node.id, node)
        ny += p.nh + nodeGapY
      }
    }
    curY += laneH + 16
  }

  const seenPair = new Set()
  const rawFlowEdges = []
  for (const [u, v] of validPairs) {
    const k = `${u}->${v}`
    if (seenPair.has(k)) continue
    seenPair.add(k)
    const src = flowNodeMap.get(u)
    const dst = flowNodeMap.get(v)
    if (!src || !dst) continue
    const edgeState = resolveEdgeState(src, dst)
    const isBackEdge = backEdgeKeys.has(k)
    const lbl = edgeLabelMap.get(k) || ''
    rawFlowEdges.push({
      id: `wf:${k}`, fromId: u, toId: v, edgeState, impacted: edgeState !== 'context', isBackEdge,
      ...(lbl ? { label: lbl } : {}),
    })
  }
  const { edges } = routeEdgesOrthogonal(rawFlowEdges, flowNodeMap, flowNodes, { clearance: 14, pad: 14, bendPenalty: 18, radius: 10 })
  let dims = expandVisualBounds(flowNodes, edges, lanes, pad, baseW, 320)
  const { edgeLabelsDeferred } = placeEdgeLabels(edges, flowNodes, { canvasW: dims.width, canvasH: dims.height })
  dims = expandVisualBounds(flowNodes, edges, lanes, pad, baseW, 320)
  const labels = collectPlacedEdgeLabels(edges)
  return {
    id: 'workflow', kind: 'workflow', active: flowNodes.length > 0,
    width: dims.width, height: dims.height,
    boxes: flowNodes, nodes: flowNodes, edges, labels, lanes, stages, groups: lanes, edgeLabelsDeferred,
    meta: { source: wfEv.source, nodeCount: flowNodes.length, edgeCount: edges.length, backEdgeCount: edges.filter((e) => e.isBackEdge).length },
  }
}

/** 统一编排全 10 镜头 + Churn 热点确定性纯函数布局（不运行同步几何校验）。 */
export function computeVisualLayouts(viewModel) {
  const vm = viewModel && typeof viewModel === 'object' ? viewModel : {}
  const locale = vm.locale === 'en' ? 'en' : 'zh-CN'
  const isEn = locale === 'en'
  const oc = vm.overlayCounts || {}
  const hasDiff = ((oc.added || 0) + (oc.modified || 0) + (oc.removed || 0) + (oc.impacted || 0)) > 0
  const evDiagrams = vm.diagrams && typeof vm.diagrams === 'object' ? vm.diagrams : {}

  const architecture = layoutArchitectureDiagram(vm, { locale })
  const diagrams = { architecture }

  if (evDiagrams.workflow && !evDiagrams.workflow.empty) {
    const wf = layoutWorkflowDiagram(vm, { locale })
    if (wf.active) diagrams.workflow = wf
  }
  if (evDiagrams.tree && !evDiagrams.tree.empty) {
    const tr = layoutTreeDiagram(evDiagrams.tree, { hasDiff, repoName: vm.repoName || '' })
    if (tr.active) diagrams.tree = tr
  }
  if (evDiagrams.erd) {
    const erd = layoutErdDiagram(evDiagrams.erd, { hasDiff })
    if (erd.active) diagrams.erd = erd
  }
  if (evDiagrams.class) {
    const cls = layoutClassDiagram(evDiagrams.class, { hasDiff, locale })
    if (cls.active) diagrams.class = cls
  }
  if (evDiagrams.sequence) {
    const seq = layoutSequenceDiagram(evDiagrams.sequence, { hasDiff })
    if (seq.active) diagrams.sequence = seq
  }
  if (evDiagrams.lifecycle) {
    const lc = layoutLifecycleDiagram(evDiagrams.lifecycle, { hasDiff })
    if (lc.active) diagrams.lifecycle = lc
  }
  if (evDiagrams.dataflow) {
    const df = layoutDataflowDiagram(evDiagrams.dataflow, { hasDiff, locale })
    if (df.active) diagrams.dataflow = df
  }
  if (evDiagrams.timeline) {
    const tl = layoutTimelineDiagram(evDiagrams.timeline, { locale })
    if (tl.active) diagrams.timeline = tl
  }
  if (evDiagrams.waterfall) {
    const wfl = layoutWaterfallDiagram(evDiagrams.waterfall)
    if (wfl.active) diagrams.waterfall = wfl
  }
  if (vm.views?.churnHotspots?.items?.length > 0) {
    const ch = layoutChurnHotspotsView(vm.views.churnHotspots)
    if (ch.active) diagrams['churn-hotspots'] = ch
  }

  const tierOf = (id) => (id === 'waterfall' ? 3 : (['architecture', 'workflow', 'tree', 'churn-hotspots'].includes(id) ? 1 : 2))
  const titleOf = (id) => {
    if (id === 'churn-hotspots') return isEn ? 'Churn Hotspots' : 'Git 热点树'
    return isEn ? (DIAGRAM_TITLES_EN[id] || id) : (DIAGRAM_TITLES[id] || id)
  }
  const orderedIds = ['architecture', 'workflow', 'tree', 'erd', 'class', 'sequence', 'lifecycle', 'dataflow', 'timeline', 'waterfall', 'churn-hotspots']
  const activeDiagramTabs = orderedIds
    .filter((id) => Boolean(diagrams[id] && (id === 'architecture' || diagrams[id].active)))
    .map((id) => ({ id, tier: tierOf(id), title: titleOf(id) }))

  return { locale, hasDiff, architecture, diagrams, activeDiagramTabs }
}
