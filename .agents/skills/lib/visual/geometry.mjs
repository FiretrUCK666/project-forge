/**
 * visual/geometry.mjs —— 纯 Node 7 项确定性几何不变量校验器（零浏览器依赖、零第三方依赖）。
 *
 * 单源复用 `./router.mjs:measureTextPx` 与 `../markdown-scan.mjs:displayWidth`，
 * 对 10 种架构图与热点视图的纯函数布局输出执行 O((N + E) log N + K) 扫描线几何断言。
 */

import { displayWidth } from '../markdown-scan.mjs'
import { measureTextPx } from './router.mjs'

export const GEOMETRY_VIOLATION_CODES = Object.freeze({
  NODE_OVERLAP: 'NODE_OVERLAP',
  OUT_OF_BOUNDS: 'OUT_OF_BOUNDS',
  EDGE_CROSSES_BOX: 'EDGE_CROSSES_BOX',
  EMPTY_ACTIVE_DIAGRAM: 'EMPTY_ACTIVE_DIAGRAM',
  LABEL_OVERLAP_BOX: 'LABEL_OVERLAP_BOX',
  TEXT_OVERFLOW_BOX: 'TEXT_OVERFLOW_BOX',
  TEXT_TRUNCATED: 'TEXT_TRUNCATED',
})

const PATH_CMD_RE = /([MLHVQCSZ])([^MLHVQCSZ]*)/gi
const PATH_NUM_RE = /-?\d+(?:\.\d+)?/g
const TRUNCATED_TAIL_RE = /(?:\.\.\.|…)$/

/** 解析正交 SVG path `d` 字符串为折线控制点序列。 */
export function parseOrthogonalPathPoints(pathD) {
  const d = String(pathD || '').trim()
  if (!d) return []
  const pts = []
  let cx = 0
  let cy = 0
  for (const m of d.matchAll(PATH_CMD_RE)) {
    const cmd = m[1].toUpperCase()
    const nums = (m[2].match(PATH_NUM_RE) || []).map(Number).filter(Number.isFinite)
    if (cmd === 'M' || cmd === 'L') {
      for (let i = 0; i + 1 < nums.length; i += 2) {
        cx = nums[i]
        cy = nums[i + 1]
        pts.push({ x: cx, y: cy })
      }
    } else if (cmd === 'H') {
      for (const x of nums) {
        cx = x
        pts.push({ x: cx, y: cy })
      }
    } else if (cmd === 'V') {
      for (const y of nums) {
        cy = y
        pts.push({ x: cx, y: cy })
      }
    } else if (cmd === 'Q') {
      for (let i = 0; i + 3 < nums.length; i += 4) {
        cx = nums[i + 2]
        cy = nums[i + 3]
        pts.push({ x: nums[i], y: nums[i + 1] }, { x: cx, y: cy })
      }
    } else if (cmd === 'C') {
      for (let i = 0; i + 5 < nums.length; i += 6) {
        cx = nums[i + 4]
        cy = nums[i + 5]
        pts.push({ x: (nums[i] + nums[i + 2]) / 2, y: (nums[i + 1] + nums[i + 3]) / 2 }, { x: cx, y: cy })
      }
    }
  }
  return pts
}

function isBoxValid(b) {
  return Boolean(b && Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.w) && Number.isFinite(b.h) && b.w >= 0 && b.h >= 0)
}

function computeOverlapArea(a, b, eps = 0.5) {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return (ox > eps && oy > eps) ? Math.round(ox * oy * 10) / 10 : 0
}

function segmentIntersectsRectInterior(p1, p2, rect, eps = 0.5) {
  const rx1 = rect.x + eps
  const rx2 = rect.x + rect.w - eps
  const ry1 = rect.y + eps
  const ry2 = rect.y + rect.h - eps
  if (rx2 <= rx1 || ry2 <= ry1) return false
  const dx = p2.x - p1.x
  const dy = p2.y - p1.y
  let t0 = 0
  let t1 = 1
  const clip = (p, q) => {
    if (Math.abs(p) < 1e-9) return q >= 0
    const r = q / p
    if (p < 0) {
      if (r > t1) return false
      if (r > t0) t0 = r
    } else {
      if (r < t0) return false
      if (r < t1) t1 = r
    }
    return true
  }
  if (!clip(-dx, p1.x - rx1) || !clip(dx, rx2 - p1.x) || !clip(-dy, p1.y - ry1) || !clip(dy, ry2 - p1.y)) return false
  return t1 - t0 > 1e-4
}

function binarySearchBound(len, pred) {
  let lo = 0
  let hi = len
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (pred(mid)) lo = mid + 1
    else hi = mid
  }
  return lo
}

function buildSweepIndex(boxes) {
  const sorted = []
  for (let i = 0; i < boxes.length; i += 1) {
    const box = boxes[i]
    if (!isBoxValid(box)) continue
    sorted.push({ box, id: String(box.id || i), x1: box.x, x2: box.x + box.w, y1: box.y, y2: box.y + box.h, origIdx: i })
  }
  sorted.sort((a, b) => (a.x1 - b.x1) || (a.y1 - b.y1) || (a.origIdx - b.origIdx))
  const prefixMaxX2 = new Float64Array(sorted.length)
  let run = -Infinity
  for (let i = 0; i < sorted.length; i += 1) {
    if (sorted[i].x2 > run) run = sorted[i].x2
    prefixMaxX2[i] = run
  }
  return {
    sorted,
    lowerBoundMaxX2: (threshold) => binarySearchBound(sorted.length, (i) => prefixMaxX2[i] <= threshold),
    upperBoundX1: (limit) => binarySearchBound(sorted.length, (i) => sorted[i].x1 < limit),
  }
}

function hasFullTooltip(owner, truncatedText) {
  const tip = String(owner?.tooltip ?? owner?.fullTitle ?? '').trim()
  return Boolean(tip && tip.length > truncatedText.length && !TRUNCATED_TAIL_RE.test(tip))
}

function checkBoundsForBox(box, width, height, eps, diagramId, elementId, label, violations) {
  if (!isBoxValid(box) || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    violations.push({ diagramId, code: GEOMETRY_VIOLATION_CODES.OUT_OF_BOUNDS, elementId, targetId: elementId, message: `${label} "${elementId}" or canvas has non-finite geometry coordinates` })
    return false
  }
  if (box.x < -eps || box.y < -eps || box.x + box.w > width + eps || box.y + box.h > height + eps) {
    violations.push({ diagramId, code: GEOMETRY_VIOLATION_CODES.OUT_OF_BOUNDS, elementId, targetId: elementId, message: `${label} "${elementId}" (${box.x},${box.y},${box.w}x${box.h}) exceeds canvas ${width}x${height}` })
    return false
  }
  return true
}

function scanPairwiseOverlaps(sorted, eps, diagramId, kindLabel, violations) {
  let count = 0
  for (let i = 0; i < sorted.length; i += 1) {
    const a = sorted[i]
    const xLimit = a.x2 - eps
    for (let j = i + 1; j < sorted.length; j += 1) {
      const b = sorted[j]
      if (b.x1 >= xLimit) break
      if (b.y2 <= a.y1 + eps || b.y1 >= a.y2 - eps) continue
      const area = computeOverlapArea(a.box, b.box, eps)
      if (area > 0) {
        count += 1
        violations.push({ diagramId, code: GEOMETRY_VIOLATION_CODES.NODE_OVERLAP, elementId: `${a.id}|${b.id}`, aId: a.id, bId: b.id, area, message: `${kindLabel} "${a.id}" and "${b.id}" overlap (area=${area})` })
      }
    }
  }
  return count
}

function checkEdgesAndLabels(diagramLayout, idx, width, height, eps, diagramId, violations) {
  const rawEdges = Array.isArray(diagramLayout?.edges) ? diagramLayout.edges : []
  let crossings = 0
  let outOfBounds = 0
  let labelOverlaps = 0

  for (const edge of rawEdges) {
    if (!edge) continue
    const fromId = String(edge.fromId || edge.from || '')
    const toId = String(edge.toId || edge.to || '')
    const edgeId = String(edge.id || `${fromId}->${toId}`)
    const pts = Array.isArray(edge.points) && edge.points.length >= 2 ? edge.points : parseOrthogonalPathPoints(edge.pathD)
    if (pts.length < 2) continue

    for (const p of pts) {
      if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y) || p.x < -eps || p.y < -eps || p.x > width + eps || p.y > height + eps) {
        outOfBounds += 1
        violations.push({ diagramId, code: GEOMETRY_VIOLATION_CODES.OUT_OF_BOUNDS, elementId: edgeId, targetId: edgeId, message: `Edge "${edgeId}" point (${p?.x},${p?.y}) exceeds canvas ${width}x${height}` })
        break
      }
    }

    let edgeCrossed = false
    for (let k = 0; k < pts.length - 1 && !edgeCrossed; k += 1) {
      const p1 = pts[k]
      const p2 = pts[k + 1]
      if (!Number.isFinite(p1?.x) || !Number.isFinite(p1?.y) || !Number.isFinite(p2?.x) || !Number.isFinite(p2?.y)) continue
      const segMinX = Math.min(p1.x, p2.x)
      const segMaxX = Math.max(p1.x, p2.x)
      const segMinY = Math.min(p1.y, p2.y)
      const segMaxY = Math.max(p1.y, p2.y)
      const lo = idx.lowerBoundMaxX2(segMinX + eps)
      const hi = idx.upperBoundX1(segMaxX - eps)
      for (let i = lo; i < hi; i += 1) {
        const cand = idx.sorted[i]
        if (cand.x2 <= segMinX + eps || cand.y2 <= segMinY + eps || cand.y1 >= segMaxY - eps) continue
        const bid = String(cand.box.id || '')
        if (bid && (bid === fromId || bid === toId)) continue
        if (segmentIntersectsRectInterior(p1, p2, cand.box, eps)) {
          crossings += 1
          edgeCrossed = true
          violations.push({ diagramId, code: GEOMETRY_VIOLATION_CODES.EDGE_CROSSES_BOX, elementId: edgeId, edgeId, boxId: bid, message: `Edge "${edgeId}" crosses node "${bid}"` })
          break
        }
      }
    }
  }

  if (!diagramLayout?.edgeLabelsDeferred) {
    const labelEntries = []
    const seenEdgeIds = new Set()
    for (const edge of rawEdges) {
      if (!edge || edge.labelDeferred || !isBoxValid(edge.labelBox)) continue
      const eid = String(edge.id || `${edge.fromId || ''}->${edge.toId || ''}`)
      seenEdgeIds.add(eid)
      labelEntries.push({ id: eid, label: String(edge.label || eid), lb: edge.labelBox })
    }
    for (const lbl of Array.isArray(diagramLayout?.labels) ? diagramLayout.labels : []) {
      if (!lbl || !isBoxValid(lbl)) continue
      const eid = String(lbl.edgeId || lbl.id || '')
      if (eid && seenEdgeIds.has(eid)) continue
      labelEntries.push({ id: eid || 'label', label: String(lbl.text || lbl.label || eid), lb: lbl })
    }

    const activeLabels = []
    for (const item of labelEntries) {
      const { id: eid, label, lb } = item
      if (!checkBoundsForBox(lb, width, height, eps, diagramId, `label:${eid}`, 'Edge label', violations)) outOfBounds += 1
      const lo = idx.lowerBoundMaxX2(lb.x + eps)
      const hi = idx.upperBoundX1(lb.x + lb.w - eps)
      for (let i = lo; i < hi; i += 1) {
        const cand = idx.sorted[i]
        if (cand.x2 <= lb.x + eps || cand.y2 <= lb.y + eps || cand.y1 >= lb.y + lb.h - eps) continue
        const area = computeOverlapArea(lb, cand.box, eps)
        if (area > 0) {
          labelOverlaps += 1
          violations.push({ diagramId, code: GEOMETRY_VIOLATION_CODES.LABEL_OVERLAP_BOX, elementId: eid, edgeId: eid, boxId: String(cand.box.id || ''), area, message: `Edge label "${label}" overlaps node "${cand.box.id}" (area=${area})` })
          break
        }
      }
      for (const prev of activeLabels) {
        const pArea = computeOverlapArea(lb, prev.lb, eps)
        if (pArea > 0) {
          labelOverlaps += 1
          violations.push({ diagramId, code: GEOMETRY_VIOLATION_CODES.LABEL_OVERLAP_BOX, elementId: eid, edgeId: eid, boxId: prev.id, area: pArea, message: `Edge label "${label}" overlaps edge label "${prev.label}" (area=${pArea})` })
          break
        }
      }
      activeLabels.push(item)
    }
  }
  return { crossings, outOfBounds, labelOverlaps }
}

function resolveNodeTextSpec(n, diagramKind) {
  if (diagramKind === 'waterfall') return { availW: (Number.isFinite(n.labelW) ? n.labelW : 180) - 8, fontSize: 12, styleOpts: { bold: true } }
  if (diagramKind === 'churn-hotspots') return { availW: (Number.isFinite(n.labelW) ? n.labelW : 260) - 12, fontSize: 11.5, styleOpts: { mono: true } }
  if (diagramKind === 'tree') {
    const rightReserve = Number(n.fileCount) > 1 ? Math.max(28, String(Number(n.fileCount)).length * 7.5 + 16) : 0
    return { availW: n.w - 34 - rightReserve, fontSize: 12, styleOpts: { bold: true } }
  }
  if (diagramKind === 'architecture') return { availW: n.w - 28, fontSize: 13, styleOpts: { bold: true } }
  if (diagramKind === 'workflow' || diagramKind === 'erd' || diagramKind === 'class') return { availW: n.w - 24, fontSize: 13, styleOpts: { bold: true } }
  if (diagramKind === 'timeline') return { availW: n.w - 20, fontSize: 12, styleOpts: { bold: true } }
  if (diagramKind === 'sequence' || diagramKind === 'lifecycle' || diagramKind === 'dataflow') return { availW: n.w - 28, fontSize: 12, styleOpts: { bold: true } }
  return { availW: n.w - 16, fontSize: 12, styleOpts: { bold: true } }
}

function checkTextInvariants(diagramLayout, checkNodes, diagramId, diagramKind, violations) {
  let textOverflows = 0
  let textTruncations = 0
  const checkLineFit = (lines, availW, fontSize, styleOpts, elementId, kindLabel, owner, useDisplayWidthFallback = false) => {
    for (const rawLine of lines) {
      const ln = String(rawLine || '').trim()
      if (!ln) continue
      if (TRUNCATED_TAIL_RE.test(ln) && !hasFullTooltip(owner, ln)) {
        textTruncations += 1
        violations.push({ diagramId, code: GEOMETRY_VIOLATION_CODES.TEXT_TRUNCATED, elementId, targetId: elementId, message: `${kindLabel} "${elementId}" line "${ln}" is truncated without full tooltip` })
      }
      const estPx = useDisplayWidthFallback ? displayWidth(ln) * (fontSize * 0.62) : measureTextPx(ln, fontSize, styleOpts)
      if (availW > 0 && estPx > availW + 8) {
        textOverflows += 1
        violations.push({ diagramId, code: GEOMETRY_VIOLATION_CODES.TEXT_OVERFLOW_BOX, elementId, targetId: elementId, message: `${kindLabel} "${elementId}" line "${ln}" (${Math.round(estPx)}px) exceeds available width (${Math.round(availW)}px)` })
      }
    }
  }

  for (const dom of Array.isArray(diagramLayout?.domains) ? diagramLayout.domains : []) {
    if (!dom || !Number.isFinite(dom.w)) continue
    const dLines = Array.isArray(dom.titleLines) && dom.titleLines.length > 0 ? dom.titleLines : [dom.shortTitle || dom.title || '']
    const metaReserve = Math.max(58, measureTextPx(`${Number(dom.featureCount) || 0} 模块`, 11, { mono: true }) + 22)
    checkLineFit(dLines, dom.w - 44 - metaReserve, 13, { bold: true }, String(dom.id || 'domain'), 'Domain', dom)
  }
  for (const ln of Array.isArray(diagramLayout?.lanes) ? diagramLayout.lanes : []) {
    if (!ln || !Number.isFinite(ln.labelW)) continue
    const lLines = Array.isArray(ln.titleLines) && ln.titleLines.length > 0 ? ln.titleLines : [ln.shortTitle || ln.title || '']
    checkLineFit(lLines, ln.labelW - 24, 13, { bold: true }, String(ln.id || 'lane'), 'Lane', ln)
  }
  for (const grp of Array.isArray(diagramLayout?.groups) ? diagramLayout.groups : []) {
    if (!grp || !Number.isFinite(grp.w) || diagramKind === 'architecture' || diagramKind === 'workflow') continue
    const gLines = Array.isArray(grp.titleLines) && grp.titleLines.length > 0 ? grp.titleLines : [grp.title || '']
    checkLineFit(gLines, grp.w - 28, 13, { bold: true }, String(grp.id || 'group'), 'Group', grp)
  }

  for (const n of checkNodes) {
    if (!isBoxValid(n)) continue
    const nid = String(n.id || 'unknown')
    const hasTitleLines = Array.isArray(n.titleLines) && n.titleLines.length > 0
    const tLines = hasTitleLines ? n.titleLines : [String(n.shortTitle || n.shortLabel || n.title || n.label || '').trim()].filter(Boolean)
    if (tLines.length > 0) {
      const spec = resolveNodeTextSpec(n, diagramKind)
      checkLineFit(tLines, spec.availW, spec.fontSize, spec.styleOpts, nid, 'Node', n, !hasTitleLines && diagramKind !== 'churn-hotspots')
    }
    if (Array.isArray(n.summaryLines) && n.summaryLines.length > 0) checkLineFit(n.summaryLines, n.w - 24, 10.5, {}, nid, 'Node summary', n)
    if (Array.isArray(n.wrappedFields) && n.wrappedFields.length > 0) checkLineFit(n.wrappedFields, n.w - 24, 10.5, { mono: true }, nid, 'Entity field', n)
  }
  return { textOverflows, textTruncations }
}

/** 对单个纯函数布局结果执行全部 7 项确定性几何不变量校验。 */
export function verifyDiagramGeometry(diagramLayout, { allowContainerOverlap = true, active, epsilon = 0.5 } = {}) {
  const diagramId = String(diagramLayout?.id || diagramLayout?.kind || 'diagram')
  const diagramKind = String(diagramLayout?.kind || diagramId).toLowerCase()
  const isActive = active !== undefined ? Boolean(active) : (diagramLayout?.active !== false)
  const width = Number(diagramLayout?.width)
  const height = Number(diagramLayout?.height)
  const rawNodes = Array.isArray(diagramLayout?.nodes) ? diagramLayout.nodes : []
  const rawEdges = Array.isArray(diagramLayout?.edges) ? diagramLayout.edges : []
  const violations = []
  let outOfBounds = 0

  if (isActive && rawNodes.length === 0) {
    violations.push({ diagramId, code: GEOMETRY_VIOLATION_CODES.EMPTY_ACTIVE_DIAGRAM, elementId: diagramId, message: `Active diagram "${diagramId}" has 0 nodes` })
  }
  if (!isActive && rawNodes.length === 0) {
    return {
      ok: true, diagramId,
      stats: { nodeCount: 0, edgeCount: 0, overlaps: 0, crossings: 0, outOfBounds: 0, labelOverlaps: 0, textOverflows: 0, textTruncations: 0 },
      violations,
    }
  }

  for (const n of rawNodes) {
    if (!checkBoundsForBox(n, width, height, epsilon, diagramId, String(n?.id || 'unknown'), 'Node', violations)) outOfBounds += 1
  }
  const containers = [
    ...(Array.isArray(diagramLayout?.domains) ? diagramLayout.domains : []),
    ...(Array.isArray(diagramLayout?.lanes) ? diagramLayout.lanes : []),
    ...(diagramKind !== 'architecture' && diagramKind !== 'workflow' && Array.isArray(diagramLayout?.groups) ? diagramLayout.groups : []),
  ].filter((c) => c && (c.isContainer || isBoxValid(c)))
  for (const c of containers) {
    if (!checkBoundsForBox(c, width, height, epsilon, diagramId, String(c?.id || 'container'), 'Container', violations)) outOfBounds += 1
  }
  const ax = diagramLayout?.axis
  if (ax && Number.isFinite(ax.x1) && Number.isFinite(ax.x2) && (ax.x1 < -epsilon || ax.x2 > width + epsilon || ax.y < -epsilon || ax.y > height + epsilon)) {
    outOfBounds += 1
    violations.push({ diagramId, code: GEOMETRY_VIOLATION_CODES.OUT_OF_BOUNDS, elementId: 'axis', message: `Timeline axis (${ax.x1}..${ax.x2}, y=${ax.y}) exceeds canvas ${width}x${height}` })
  }
  for (const ll of Array.isArray(diagramLayout?.lifelines) ? diagramLayout.lifelines : []) {
    if (ll && Number.isFinite(ll.x) && (ll.x < -epsilon || ll.x > width + epsilon || ll.y1 < -epsilon || ll.y2 > height + epsilon)) {
      outOfBounds += 1
      violations.push({ diagramId, code: GEOMETRY_VIOLATION_CODES.OUT_OF_BOUNDS, elementId: `lifeline:${ll.participantId || ''}`, message: `Sequence lifeline "${ll.participantId}" exceeds canvas ${width}x${height}` })
    }
  }

  const checkNodes = allowContainerOverlap ? rawNodes.filter((n) => n && !n.isContainer && n.kind !== 'container') : rawNodes.filter(Boolean)
  const nodeIdx = buildSweepIndex(checkNodes)
  let overlaps = scanPairwiseOverlaps(nodeIdx.sorted, epsilon, diagramId, 'Nodes', violations)
  if (containers.length > 1) overlaps += scanPairwiseOverlaps(buildSweepIndex(containers).sorted, epsilon, diagramId, 'Containers', violations)

  const edgeStats = checkEdgesAndLabels(diagramLayout, nodeIdx, width, height, epsilon, diagramId, violations)
  const textStats = checkTextInvariants(diagramLayout, checkNodes, diagramId, diagramKind, violations)
  return {
    ok: violations.length === 0,
    diagramId,
    stats: {
      nodeCount: rawNodes.length, edgeCount: rawEdges.length, overlaps,
      crossings: edgeStats.crossings, outOfBounds: outOfBounds + edgeStats.outOfBounds,
      labelOverlaps: edgeStats.labelOverlaps, textOverflows: textStats.textOverflows, textTruncations: textStats.textTruncations,
    },
    violations,
  }
}

/** 统一校验 `computeVisualLayouts()` 多镜头输出或图映射表，返回确定性聚合报告。 */
export function verifyVisualLayoutGeometry(layoutResult, opts = {}) {
  const diagramMap = (layoutResult && typeof layoutResult === 'object' && layoutResult.diagrams && typeof layoutResult.diagrams === 'object')
    ? layoutResult.diagrams
    : ((layoutResult && typeof layoutResult === 'object' && Array.isArray(layoutResult.nodes))
        ? { [String(layoutResult.id || layoutResult.kind || 'diagram')]: layoutResult }
        : (layoutResult && typeof layoutResult === 'object' ? layoutResult : {}))

  const perDiagram = {}
  const violations = []
  for (const [id, layout] of Object.entries(diagramMap)) {
    if (!layout || typeof layout !== 'object') continue
    if (layout.active === false && (!Array.isArray(layout.nodes) || layout.nodes.length === 0)) continue
    const res = verifyDiagramGeometry({ ...layout, id: layout.id || id }, opts)
    if (String(layout.kind || id).toLowerCase() === 'sequence' && Array.isArray(layout.chains) && layout.chains.length > 1) {
      for (let i = 1; i < layout.chains.length; i += 1) {
        const ch = layout.chains[i]
        const chRes = verifyDiagramGeometry({ ...ch, id: `${id}:${ch?.id || i}`, kind: 'sequence', active: true }, opts)
        res.violations.push(...chRes.violations)
        if (!chRes.ok) res.ok = false
      }
    }
    perDiagram[id] = res
    violations.push(...res.violations)
  }
  const checkedDiagrams = Object.keys(perDiagram).length
  return { ok: violations.length === 0, checkedDiagrams, diagramsChecked: checkedDiagrams, totalViolations: violations.length, violations, perDiagram }
}
