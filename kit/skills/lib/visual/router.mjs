/**
 * visual/router.mjs —— 正交避障路由引擎、单源 `displayWidth` 文本测量折行与 Kahn 显式回边分层器。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），单源复用 `../markdown-scan.mjs:displayWidth`，
 * 禁止重复实现文本宽度函数。
 */

import { displayWidth } from '../markdown-scan.mjs'

export function roundCoord(value) {
  const n = Math.round(Number(value) * 10) / 10
  return Object.is(n, -0) ? 0 : n
}

export function truncateVisualLabel(text, maxWidth = 28) {
  const s = String(text ?? '').trim()
  if (displayWidth(s) <= maxWidth) return s
  const budget = Math.max(4, maxWidth - 3)
  let acc = 0
  let out = ''
  for (const ch of s) {
    const w = displayWidth(ch)
    if (acc + w > budget) break
    out += ch
    acc += w
  }
  return `${out}...`
}

const charPxWidth = (ch, fontSize, bold, mono) => {
  const fs = Math.max(8, Number(fontSize) || 12)
  return displayWidth(ch) >= 2 ? fs * (bold ? 1.04 : 1.02) : fs * (mono ? 0.63 : (bold ? 0.63 : 0.59))
}

/** 基于单源 `displayWidth`（CJK 双宽）的保守像素宽度估算，避免跨平台字体下文本溢框。 */
export function measureTextPx(text, fontSize = 12, { bold = false, mono = false } = {}) {
  let px = 0
  for (const ch of String(text ?? '')) px += charPxWidth(ch, fontSize, bold, mono)
  return px
}

/** 按 CJK 双宽与自然断词边界自动折行，默认 `maxLines = 0` 全量保留绝不截断。 */
export function wrapVisualText(text, availPx, { fontSize = 12, bold = false, mono = false, maxLines = 0 } = {}) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (!s) return []
  const maxPx = Math.max(32, Number(availPx) || 120)
  const measure = (t) => measureTextPx(t, fontSize, { bold, mono })
  if (measure(s) <= maxPx) return [s]
  const chPx = (ch) => charPxWidth(ch, fontSize, bold, mono)
  const tokens = s.match(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]|[^\s/_\-.:·：、，。；\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+[/_\-.:·：、，。；]?|[/_\-.:·：、，。；]|\s+/g) || [s]
  const lines = []
  const lineHadSpace = []
  let cur = ''
  let curPx = 0
  let nextSpaceBreak = false
  const flush = (afterSpace = false) => {
    const endedSpace = /\s$/.test(cur)
    const trimmed = cur.trim()
    if (trimmed) { lines.push(trimmed); lineHadSpace.push(nextSpaceBreak) }
    cur = ''; curPx = 0; nextSpaceBreak = afterSpace || endedSpace
  }
  for (const tok of tokens) {
    if (/^\s+$/.test(tok)) {
      if (!cur) { nextSpaceBreak = true; continue }
      const sw = chPx(' ')
      if (curPx + sw <= maxPx) { cur += ' '; curPx += sw } else flush(true)
      continue
    }
    const tw = measure(tok)
    if (cur && curPx + tw > maxPx) flush(false)
    if (tw <= maxPx) { cur += tok; curPx += tw }
    else {
      for (const ch of tok) {
        const cw = chPx(ch)
        if (cur && curPx + cw > maxPx) flush(false)
        cur += ch; curPx += cw
      }
    }
  }
  flush(false)
  if (lines.length >= 2 && displayWidth(lines[lines.length - 1]) <= 1) {
    const [prev, last] = [lines[lines.length - 2], lines[lines.length - 1]]
    const sep = lineHadSpace[lines.length - 1] ? ' ' : ''
    const merged = `${prev}${sep}${last}`
    if (measure(merged) <= maxPx + 1) { lines[lines.length - 2] = merged; lines.pop(); lineHadSpace.pop() }
    else if (displayWidth(prev) > 3) {
      const extM = !sep ? /(\.[A-Za-z0-9]{1,3})$/.exec(prev) : null
      if (extM && prev.length > extM[1].length + 1 && measure(`${extM[1]}${last}`) <= maxPx) {
        lines[lines.length - 2] = prev.slice(0, prev.length - extM[1].length); lines[lines.length - 1] = `${extM[1]}${last}`
      } else {
        const chars = [...prev]
        for (let k = 1; k <= 2 && chars.length - k >= 2; k += 1) {
          const [cp, ct] = [chars.slice(0, chars.length - k).join('').trimEnd(), `${chars.slice(chars.length - k).join('').trimStart()}${sep}${last}`]
          if (cp && displayWidth(ct) >= 2 && measure(ct) <= maxPx) { lines[lines.length - 2] = cp; lines[lines.length - 1] = ct; break }
        }
      }
    }
  }
  return maxLines > 0 && lines.length > maxLines ? [...lines.slice(0, maxLines - 1), lines.slice(maxLines - 1).join(' ')] : lines
}

/** 将文本按 `displayWidth` 适配至盒子像素宽内。 */
export function fitVisualTextToWidth(text, boxWidth, {
  fontSize = 12, padX = 20, leftReserve = 0, rightReserve = 0, minUnits = 4,
} = {}) {
  const s = String(text ?? '').trim()
  if (!s) return ''
  const availPx = Math.max(24, Number(boxWidth || 0) - Number(padX || 0) - Number(leftReserve || 0) - Number(rightReserve || 0))
  const unitPx = Math.max(5, Number(fontSize || 12) * 0.62)
  return truncateVisualLabel(s, Math.max(Number(minUnits) || 4, Math.floor(availPx / unitPx)))
}

/** 无环合边：保留主边并按 DFS 可达性拦截次边引入的环。 */
export function mergeAcyclicEdgePairs(primaryPairs, secondaryPairs = []) {
  const out = [], seen = new Set(), adj = new Map()
  const canReach = (start, target) => {
    if (start === target) return true
    const visited = new Set([start]), stack = [start]
    while (stack.length > 0) {
      for (const nxt of adj.get(stack.pop()) || []) {
        if (nxt === target) return true
        if (!visited.has(nxt)) { visited.add(nxt); stack.push(nxt) }
      }
    }
    return false
  }
  const add = (u, v, checkCycle) => {
    if (!u || !v || u === v) return
    const key = `${u}\0${v}`
    if (seen.has(key) || (checkCycle && canReach(v, u))) return
    seen.add(key); (adj.get(u) || adj.set(u, []).get(u)).push(v); out.push([u, v])
  }
  for (const [u, v] of primaryPairs || []) add(u, v, false)
  for (const [u, v] of secondaryPairs || []) add(u, v, true)
  return out
}

/** Kahn 拓扑分层排序（显式标记回边 `backEdgeKeys`，绝不静默丢弃环边）。 */
export function kahnTopoSortWithBackEdges(ids, edgePairs, tieBreakCmp = (a, b) => a.localeCompare(b)) {
  const uniqueIds = [...new Set(ids)], idSet = new Set(uniqueIds)
  const indeg = new Map(uniqueIds.map((id) => [id, 0])), adj = new Map(uniqueIds.map((id) => [id, new Set()]))
  const cleanPairs = []
  for (const [u, v] of edgePairs || []) {
    if (!idSet.has(u) || !idSet.has(v) || u === v || adj.get(u).has(v)) continue
    adj.get(u).add(v); indeg.set(v, (indeg.get(v) || 0) + 1); cleanPairs.push([u, v])
  }
  const visited = new Set(), order = []
  while (visited.size < uniqueIds.length) {
    const ready = uniqueIds.filter((id) => !visited.has(id) && (indeg.get(id) || 0) <= 0).sort(tieBreakCmp)
    const cur = ready[0] || uniqueIds.filter((id) => !visited.has(id)).sort((a, b) => ((indeg.get(a) || 0) - (indeg.get(b) || 0)) || tieBreakCmp(a, b))[0]
    visited.add(cur); order.push(cur)
    for (const nxt of adj.get(cur) || []) if (!visited.has(nxt)) indeg.set(nxt, Math.max(0, (indeg.get(nxt) || 0) - 1))
  }
  const pos = new Map(order.map((id, i) => [id, i])), backEdgeKeys = new Set(), forwardAdj = new Map(uniqueIds.map((id) => [id, []]))
  for (const [u, v] of cleanPairs) {
    if ((pos.get(u) ?? 0) >= (pos.get(v) ?? 0)) backEdgeKeys.add(`${u}->${v}`)
    else forwardAdj.get(u).push(v)
  }
  const rank = new Map(uniqueIds.map((id) => [id, 0]))
  for (const u of order) {
    const r = rank.get(u) || 0
    for (const v of forwardAdj.get(u) || []) if ((rank.get(v) || 0) < r + 1) rank.set(v, r + 1)
  }
  return { rank, order, backEdgeKeys }
}

export function normalizeOrthogonalPoints(rawPts) {
  const pts = []
  for (const p of Array.isArray(rawPts) ? rawPts : []) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
    const [x, y, prev] = [roundCoord(p.x), roundCoord(p.y), pts[pts.length - 1]]
    if (prev && Math.abs(prev.x - x) < 0.5 && Math.abs(prev.y - y) < 0.5) continue
    if (pts.length >= 2) {
      const [a, b] = [pts[pts.length - 2], pts[pts.length - 1]]
      if ((Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - x) < 0.5) || (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - y) < 0.5)) {
        pts[pts.length - 1] = { x, y }; continue
      }
    }
    pts.push({ x, y })
  }
  return pts
}

export function roundedOrthogonalPath(rawPts, radius = 10) {
  const pts = normalizeOrthogonalPoints(rawPts)
  if (pts.length < 2) return pts.length === 1 ? `M ${pts[0].x} ${pts[0].y}` : ''
  const parts = [`M ${pts[0].x} ${pts[0].y}`]
  for (let i = 1; i < pts.length - 1; i += 1) {
    const [p0, p1, p2] = [pts[i - 1], pts[i], pts[i + 1]]
    const [dx1, dy1, dx2, dy2] = [p1.x - p0.x, p1.y - p0.y, p2.x - p1.x, p2.y - p1.y]
    const [len1, len2] = [Math.hypot(dx1, dy1), Math.hypot(dx2, dy2)]
    const cr = Math.min(radius, len1 / 2, len2 / 2)
    if (cr < 1 || len1 < 1 || len2 < 1) { parts.push(`L ${p1.x} ${p1.y}`); continue }
    parts.push(`L ${roundCoord(p1.x - (dx1 / len1) * cr)} ${roundCoord(p1.y - (dy1 / len1) * cr)} Q ${p1.x} ${p1.y} ${roundCoord(p1.x + (dx2 / len2) * cr)} ${roundCoord(p1.y + (dy2 / len2) * cr)}`)
  }
  const last = pts[pts.length - 1]
  return `${parts.join(' ')} L ${last.x} ${last.y}`
}

export function expandVisualBounds(nodes, edges, groups = [], pad = 32, minW = 420, minH = 260) {
  const xs = [], ys = [], items = [...(nodes || []), ...(groups || [])]
  for (const item of items) {
    if (!item || !Number.isFinite(item.x) || !Number.isFinite(item.y)) continue
    xs.push(item.x, item.x + (item.w || 0)); ys.push(item.y, item.y + (item.h || 0))
  }
  for (const e of edges || []) {
    for (const p of e.points || []) if (Number.isFinite(p.x) && Number.isFinite(p.y)) { xs.push(p.x); ys.push(p.y) }
    if (e.labelBox) { xs.push(e.labelBox.x, e.labelBox.x + e.labelBox.w); ys.push(e.labelBox.y, e.labelBox.y + e.labelBox.h) }
  }
  if (!xs.length || !ys.length) return { width: minW, height: minH }
  const dx = Math.min(...xs) < pad ? roundCoord(pad - Math.min(...xs)) : 0
  const dy = Math.min(...ys) < pad ? roundCoord(pad - Math.min(...ys)) : 0
  if (dx > 0 || dy > 0) {
    for (const item of items) {
      if (!item || !Number.isFinite(item.x) || !Number.isFinite(item.y)) continue
      item.x = roundCoord(item.x + dx); item.y = roundCoord(item.y + dy)
      if (Number.isFinite(item.cx)) item.cx = roundCoord(item.x + (item.w || 0) / 2)
      if (Number.isFinite(item.cy)) item.cy = roundCoord(item.y + (item.h || 0) / 2)
      if (Number.isFinite(item.anchorX)) item.anchorX = roundCoord(item.anchorX + dx)
      if (Number.isFinite(item.anchorY)) item.anchorY = roundCoord(item.anchorY + dy)
    }
    for (const e of edges || []) {
      if (Array.isArray(e.points) && e.points.length > 0) {
        e.points = e.points.map((p) => ({ x: roundCoord(p.x + dx), y: roundCoord(p.y + dy) }))
        e.pathD = roundedOrthogonalPath(e.points, 8)
      }
      if (Number.isFinite(e.labelX)) e.labelX = roundCoord(e.labelX + dx)
      if (Number.isFinite(e.labelY)) e.labelY = roundCoord(e.labelY + dy)
      if (e.labelBox) e.labelBox = { ...e.labelBox, x: roundCoord(e.labelBox.x + dx), y: roundCoord(e.labelBox.y + dy) }
    }
  }
  return { width: Math.max(minW, roundCoord(Math.max(...xs) + dx + pad)), height: Math.max(minH, roundCoord(Math.max(...ys) + dy + pad)), dx, dy }
}

export function spreadSidePorts(box, side, count, pad = 16) {
  const n = Math.max(1, Math.floor(Number(count) || 1)), isHoriz = side === 'top' || side === 'bottom'
  const span = isHoriz ? box.w : box.h, start = isHoriz ? box.x : box.y
  const fixed = side === 'top' ? box.y : (side === 'bottom' ? box.y + box.h : (side === 'left' ? box.x : box.x + box.w))
  const effPad = Math.min(Math.max(0, pad), Math.max(0, span / 4))
  return Array.from({ length: n }, (_, i) => {
    const coord = roundCoord(start + (n === 1 ? span / 2 : effPad + ((span - effPad * 2) * i) / (n - 1)))
    return { x: isHoriz ? coord : roundCoord(fixed), y: isHoriz ? roundCoord(fixed) : coord, side, index: i }
  })
}

const getBoxFromMap = (boxMap, id) => (!boxMap ? null : (boxMap instanceof Map ? boxMap.get(id) : boxMap[id]) || null)
const boxCenter = (b) => ({ cx: Number.isFinite(b.cx) ? b.cx : b.x + b.w / 2, cy: Number.isFinite(b.cy) ? b.cy : b.y + b.h / 2 })

function chooseSides(src, dst, edge) {
  const [sc, dc] = [boxCenter(src), boxCenter(dst)]
  const [dx, dy] = [dc.cx - sc.cx, dc.cy - sc.cy]
  const horiz = Math.abs(dx) >= Math.abs(dy)
  return {
    outSide: edge.outSide || (horiz ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'bottom' : 'top')),
    inSide: edge.inSide || (horiz ? (dx >= 0 ? 'left' : 'right') : (dy >= 0 ? 'top' : 'bottom')),
  }
}

const sortPortGroup = (group, isHoriz, peerKey) => group.sort((a, b) => {
  const [ac, bc] = [boxCenter(a[peerKey]), boxCenter(b[peerKey])]
  return (isHoriz ? (ac.cx - bc.cx) : (ac.cy - bc.cy)) || a.id.localeCompare(b.id)
})

export function bundleSharedTrunk(edges, boxMap, { clearance = 14, pad = 16 } = {}) {
  const assignments = new Map(), outGroups = new Map(), inGroups = new Map(), items = [], trunks = []
  const pushMap = (map, key, val) => (map.get(key) || map.set(key, []).get(key)).push(val)
  for (let idx = 0; idx < (edges || []).length; idx += 1) {
    const edge = edges[idx], id = String(edge?.id || `${edge?.fromId}->${edge?.toId}#${idx}`)
    const [src, dst] = [getBoxFromMap(boxMap, edge?.fromId), getBoxFromMap(boxMap, edge?.toId)]
    if (!src || !dst) continue
    const rec = { id, edge, src, dst, ...chooseSides(src, dst, edge) }
    items.push(rec); pushMap(outGroups, `${edge.fromId}|${rec.outSide}`, rec); pushMap(inGroups, `${edge.toId}|${rec.inSide}`, rec)
  }
  for (const [key, group] of outGroups.entries()) {
    const side = group[0].outSide, isHoriz = side === 'top' || side === 'bottom'
    sortPortGroup(group, isHoriz, 'dst')
    const ports = spreadSidePorts(group[0].src, side, group.length, pad)
    let trunk = null
    if (group.length >= 2) {
      const s = group[0].src, [ax, sz] = isHoriz ? ['y', 'h'] : ['x', 'w'], pos = side === 'right' || side === 'bottom'
      const edgeCoord = pos ? s[ax] + s[sz] : s[ax]
      const peer = pos ? Math.min(...group.map((g) => g.dst[ax])) : Math.max(...group.map((g) => g.dst[ax] + g.dst[sz]))
      const rawCoord = pos
        ? (peer > edgeCoord + 4 ? Math.min(edgeCoord + clearance, (edgeCoord + peer) / 2) : edgeCoord + clearance)
        : (peer < edgeCoord - 4 ? Math.max(edgeCoord - clearance, (edgeCoord + peer) / 2) : edgeCoord - clearance)
      trunk = { key, axis: ax, coord: roundCoord(rawCoord), side, groupSize: group.length }; trunks.push(trunk)
    }
    group.forEach((rec, i) => { rec.srcPort = ports[i]; rec.trunk = trunk })
  }
  for (const group of inGroups.values()) {
    const side = group[0].inSide
    sortPortGroup(group, side === 'top' || side === 'bottom', 'src')
    const ports = spreadSidePorts(group[0].dst, side, group.length, pad)
    group.forEach((rec, i) => { rec.dstPort = ports[i] })
  }
  for (const rec of items) assignments.set(rec.id, { srcPort: rec.srcPort, dstPort: rec.dstPort, outSide: rec.outSide, inSide: rec.inSide, trunk: rec.trunk || null })
  return { assignments, trunks }
}

const sameBox = (a, b) => Boolean(a && b && ((a.id && b.id && a.id === b.id) || (Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5)))

function buildAxisIndex(boxes, loKey, hiKey) {
  const sorted = [...boxes].sort((a, b) => a[loKey] - b[loKey]), prefixMax = new Float64Array(sorted.length), channels = []
  let run = -Infinity
  for (let i = 0; i < sorted.length; i += 1) { if (sorted[i][hiKey] > run) run = sorted[i][hiKey]; prefixMax[i] = run }
  if (sorted.length > 0) {
    let curEnd = sorted[0][hiKey]
    for (let i = 1; i < sorted.length; i += 1) {
      if (sorted[i][loKey] > curEnd + 2) channels.push(roundCoord((curEnd + sorted[i][loKey]) / 2))
      if (sorted[i][hiKey] > curEnd) curEnd = sorted[i][hiKey]
    }
  }
  return { sorted, prefixMax, channels }
}

function buildObstacleIndex(obstacles) {
  const boxes = []
  let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const b of obstacles || []) {
    if (!b || b.isContainer || !Number.isFinite(b.x) || !Number.isFinite(b.y) || !(b.w > 0) || !(b.h > 0)) continue
    const [x2, y2] = [b.x + b.w, b.y + b.h]
    boxes.push({ id: b.id, x: b.x, y: b.y, w: b.w, h: b.h, x2, y2 })
    if (b.x < minX) minX = b.x; if (x2 > maxX) maxX = x2
    if (b.y < minY) minY = b.y; if (y2 > maxY) maxY = y2
  }
  const [ax, ay] = [buildAxisIndex(boxes, 'x', 'x2'), buildAxisIndex(boxes, 'y', 'y2')]
  return { boxes, byX: ax.sorted, prefixMaxX2: ax.prefixMax, byY: ay.sorted, prefixMaxY2: ay.prefixMax, channelXs: ax.channels, channelYs: ay.channels, baseBounds: boxes.length > 0 ? { minX, maxX, minY, maxY } : null }
}

function lowerBound(len, getVal, limit) {
  let lo = 0, hi = len
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (getVal(mid) < limit) lo = mid + 1; else hi = mid }
  return lo
}
const upperBoundProp = (arr, prop, limit) => lowerBound(arr.length, (i) => arr[i][prop], limit) - 1
function nearestChannels(sortedArr, target) {
  if (!sortedArr?.length) return []
  const lo = lowerBound(sortedArr.length, (i) => sortedArr[i], target)
  return [...(lo < sortedArr.length ? [sortedArr[lo]] : []), ...(lo > 0 ? [sortedArr[lo - 1]] : [])]
}

function isSegmentBlockedAlongAxis(fixed, lo, hi, sorted, prefixMax, fixLo, fixHi, spanLo, spanHi, skipA, skipB, eps) {
  for (let i = upperBoundProp(sorted, fixLo, fixed - eps); i >= 0; i -= 1) {
    if (prefixMax[i] <= fixed + eps) break
    const b = sorted[i]
    if (b[fixHi] > fixed + eps && hi > b[spanLo] + eps && lo < b[spanHi] - eps && !sameBox(b, skipA) && !sameBox(b, skipB)) return true
  }
  return false
}
const isPointInObstacles = (pt, idx, skipA = null, skipB = null, eps = 0.5) => isSegmentBlockedAlongAxis(pt.x, pt.y, pt.y, idx.byX, idx.prefixMaxX2, 'x', 'x2', 'y', 'y2', skipA, skipB, eps)
function isSegmentBlockedByObstacles(x1, y1, x2, y2, idx, skipA = null, skipB = null, eps = 0.5) {
  if (Math.abs(y1 - y2) < 0.01) return isSegmentBlockedAlongAxis(y1, Math.min(x1, x2), Math.max(x1, x2), idx.byY, idx.prefixMaxY2, 'y', 'y2', 'x', 'x2', skipA, skipB, eps)
  if (Math.abs(x1 - x2) < 0.01) return isSegmentBlockedAlongAxis(x1, Math.min(y1, y2), Math.max(y1, y2), idx.byX, idx.prefixMaxX2, 'x', 'x2', 'y', 'y2', skipA, skipB, eps)
  return false
}

function computeEscapePoint(port, clearance, idx, skipA = null, skipB = null) {
  const side = port.side || ''
  const horiz = side === 'right' || side === 'left'
  if (!horiz && side !== 'bottom' && side !== 'top') return { x: roundCoord(port.x), y: roundCoord(port.y) }
  const positive = side === 'right' || side === 'bottom'
  const [sorted, prefixMax, fixLo, fixHi, movLo, movHi] = horiz
    ? [idx.byY, idx.prefixMaxY2, 'y', 'y2', 'x', 'x2']
    : [idx.byX, idx.prefixMaxX2, 'x', 'x2', 'y', 'y2']
  const [fixed, moved] = [port[fixLo], port[movLo]]
  let dist = clearance
  for (let i = upperBoundProp(sorted, fixLo, fixed - 0.5); i >= 0; i -= 1) {
    if (prefixMax[i] <= fixed + 0.5) break
    const b = sorted[i]
    if (b[fixHi] <= fixed + 0.5 || sameBox(b, skipA) || sameBox(b, skipB)) continue
    if (positive && b[movLo] >= moved - 0.5) dist = Math.min(dist, Math.max(4, (b[movLo] - moved) / 2))
    else if (!positive && b[movHi] <= moved + 0.5) dist = Math.min(dist, Math.max(4, (moved - b[movHi]) / 2))
  }
  const delta = positive ? dist : -dist
  return horiz ? { x: roundCoord(port.x + delta), y: roundCoord(port.y) } : { x: roundCoord(port.x), y: roundCoord(port.y + delta) }
}

function compressAxisCoords(mandatory, optional, maxAxis) {
  const dedup = (vals) => {
    const out = []
    for (const v of vals.filter(Number.isFinite).map(roundCoord).sort((a, b) => a - b)) {
      if (out.length === 0 || Math.abs(v - out[out.length - 1]) >= 0.5) out.push(v)
    }
    return out
  }
  const all = dedup([...mandatory, ...optional])
  if (all.length <= maxAxis) return all
  const mandSet = dedup(mandatory)
  const rest = all.filter((v) => !mandSet.some((m) => Math.abs(m - v) < 0.5))
  const keep = Math.max(0, maxAxis - mandSet.length)
  const picked = keep > 0 && rest.length > 0
    ? Array.from({ length: keep }, (_, i) => rest[Math.min(rest.length - 1, Math.floor((i * rest.length) / keep))])
    : []
  return dedup([...mandSet, ...picked])
}

class MinHeap {
  constructor() { this.items = [] }
  get size() { return this.items.length }
  push(node) {
    const a = this.items; a.push(node)
    for (let i = a.length - 1; i > 0;) {
      const p = (i - 1) >> 1
      if (a[p].cost <= a[i].cost) break
      ;[a[p], a[i]] = [a[i], a[p]]; i = p
    }
  }
  pop() {
    const a = this.items
    if (!a.length) return null
    const top = a[0], last = a.pop()
    if (a.length) {
      a[0] = last
      for (let i = 0, len = a.length; ;) {
        const l = i * 2 + 1, r = l + 1
        let best = i
        if (l < len && a[l].cost < a[best].cost) best = l
        if (r < len && a[r].cost < a[best].cost) best = r
        if (best === i) break
        ;[a[i], a[best]] = [a[best], a[i]]; i = best
      }
    }
    return top
  }
}

function measurePath(pts) {
  let length = 0
  for (let i = 1; i < pts.length; i += 1) length += Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y)
  return { bends: Math.max(0, pts.length - 2), length: roundCoord(length) }
}

function escapeToPerimeter(pt, box, idx, { minX, maxX, minY, maxY }, skipA = null, skipB = null) {
  const rays = [
    { side: 'top', pts: [pt, { x: pt.x, y: minY }], len: Math.abs(pt.y - minY) },
    { side: 'bottom', pts: [pt, { x: pt.x, y: maxY }], len: Math.abs(maxY - pt.y) },
    { side: 'left', pts: [pt, { x: minX, y: pt.y }], len: Math.abs(pt.x - minX) },
    { side: 'right', pts: [pt, { x: maxX, y: pt.y }], len: Math.abs(maxX - pt.x) },
  ].sort((a, b) => a.len - b.len)
  for (const r of rays) if (!isSegmentBlockedByObstacles(r.pts[0].x, r.pts[0].y, r.pts[1].x, r.pts[1].y, idx, skipA, skipB)) return r
  const cands = []
  const tryAxis = (isX, g) => {
    const mid = isX ? { x: g, y: pt.y } : { x: pt.x, y: g }
    if (isSegmentBlockedByObstacles(pt.x, pt.y, mid.x, mid.y, idx, skipA, skipB)) return
    const d1 = isX ? Math.abs(pt.x - g) : Math.abs(pt.y - g)
    const ends = isX ? [['top', g, minY, Math.abs(pt.y - minY)], ['bottom', g, maxY, Math.abs(maxY - pt.y)]] : [['left', minX, g, Math.abs(pt.x - minX)], ['right', maxX, g, Math.abs(maxX - pt.x)]]
    for (const [side, ex, ey, d2] of ends) if (!isSegmentBlockedByObstacles(mid.x, mid.y, ex, ey, idx)) cands.push({ side, pts: [pt, mid, { x: ex, y: ey }], len: d1 + d2 })
  }
  for (const cx of nearestChannels(idx.channelXs, pt.x)) tryAxis(true, cx)
  for (const cy of nearestChannels(idx.channelYs, pt.y)) tryAxis(false, cy)
  if (box) {
    for (const gy of [roundCoord(box.y - 6), roundCoord(box.y + box.h + 6)]) tryAxis(false, gy)
    for (const gx of [roundCoord(box.x - 6), roundCoord(box.x + box.w + 6)]) tryAxis(true, gx)
  }
  return cands.sort((a, b) => a.len - b.len)[0] || null
}

function connectOnPerimeter(pS, sideS, pD, sideD, { minX, maxX, minY, maxY }) {
  if (sideS === sideD) return []
  const order = ['top', 'right', 'bottom', 'left']
  const after = { top: { x: maxX, y: minY }, right: { x: maxX, y: maxY }, bottom: { x: minX, y: maxY }, left: { x: minX, y: minY } }
  const before = { top: { x: minX, y: minY }, right: { x: maxX, y: minY }, bottom: { x: maxX, y: maxY }, left: { x: minX, y: maxY } }
  const walk = (step, c) => { const out = []; for (let i = order.indexOf(sideS); order[i] !== sideD; i = (i + step) % 4) out.push(c[order[i]]); return out }
  const [cw, ccw] = [walk(1, after), walk(3, before)]
  return measurePath([pS, ...cw, pD]).length <= measurePath([pS, ...ccw, pD]).length ? cw : ccw
}

function buildFallbackEnvelopeRoute(srcPort, dstPort, idx, clearance, radius, { sEsc = null, dEsc = null, srcBox = null, dstBox = null } = {}) {
  const bb = idx.baseBounds
  const pts4 = [srcPort, dstPort, sEsc, dEsc].filter(Boolean)
  const [xs, ys] = [pts4.map((p) => p.x), pts4.map((p) => p.y)]
  const bounds = {
    minX: Math.max(8, roundCoord(Math.min(bb ? bb.minX : Infinity, ...xs) - clearance)),
    maxX: roundCoord(Math.max(bb ? bb.maxX : -Infinity, ...xs) + clearance),
    minY: Math.max(8, roundCoord(Math.min(bb ? bb.minY : Infinity, ...ys) - clearance)),
    maxY: roundCoord(Math.max(bb ? bb.maxY : -Infinity, ...ys) + clearance),
  }
  const [escStart, escEnd] = [sEsc || srcPort, dEsc || dstPort]
  const escS = escapeToPerimeter(escStart, srcBox, idx, bounds, sEsc ? null : srcBox, sEsc ? null : dstBox)
  const escD = escapeToPerimeter(escEnd, dstBox, idx, bounds, dEsc ? null : srcBox, dEsc ? null : dstBox)
  if (escS && escD) {
    const corners = connectOnPerimeter(escS.pts[escS.pts.length - 1], escS.side, escD.pts[escD.pts.length - 1], escD.side, bounds)
    const pts = normalizeOrthogonalPoints([srcPort, ...escS.pts, ...corners, ...[...escD.pts].reverse(), dstPort])
    return { points: pts, pathD: roundedOrthogonalPath(pts, radius), routedFallback: true, ...measurePath(pts) }
  }
  const railY = Math.abs(srcPort.y - bounds.minY) + Math.abs(dstPort.y - bounds.minY) <= Math.abs(srcPort.y - bounds.maxY) + Math.abs(dstPort.y - bounds.maxY) ? bounds.minY : bounds.maxY
  const pickClearX = (pt, box) => (!isSegmentBlockedByObstacles(pt.x, pt.y, pt.x, railY, idx, box, null) ? pt.x : (
    [...nearestChannels(idx.channelXs, pt.x), bounds.minX, bounds.maxX]
      .find((cx) => !isSegmentBlockedByObstacles(pt.x, pt.y, cx, pt.y, idx, box, null) && !isSegmentBlockedByObstacles(cx, pt.y, cx, railY, idx))
      ?? (Math.abs(pt.x - bounds.minX) <= Math.abs(pt.x - bounds.maxX) ? bounds.minX : bounds.maxX)
  ))
  const [sCol, dCol] = [pickClearX(escStart, srcBox), pickClearX(escEnd, dstBox)]
  const pts = normalizeOrthogonalPoints([srcPort, escStart, { x: sCol, y: escStart.y }, { x: sCol, y: railY }, { x: dCol, y: railY }, { x: dCol, y: escEnd.y }, escEnd, dstPort])
  return { points: pts, pathD: roundedOrthogonalPath(pts, radius), routedFallback: true, ...measurePath(pts) }
}

/** 带节点与网格预算的正交避障折线路由（快速 L/Z 直连 + Dijkstra 障碍网格 + 超大规模包络退让）。 */
export function routeOrthogonalObstacleGrid(srcPort, dstPort, obstacles = [], {
  clearance = 14, bendPenalty = 18, maxGridAxis = 64, maxGridCells = 8192,
  srcBox = null, dstBox = null, trunk = null, radius = 10, _obstacleIndex = null,
} = {}) {
  const sPort = { x: roundCoord(srcPort.x), y: roundCoord(srcPort.y), side: srcPort.side || '' }
  const dPort = { x: roundCoord(dstPort.x), y: roundCoord(dstPort.y), side: dstPort.side || '' }
  const allBoxes = _obstacleIndex || buildObstacleIndex(obstacles)
  const boxes = allBoxes.boxes
  if (isPointInObstacles(sPort, allBoxes, srcBox, dstBox) || isPointInObstacles(dPort, allBoxes, srcBox, dstBox)) {
    return buildFallbackEnvelopeRoute(sPort, dPort, allBoxes, clearance, radius, { srcBox, dstBox })
  }
  const sEsc = computeEscapePoint(sPort, clearance, allBoxes, srcBox, dstBox)
  const dEsc = computeEscapePoint(dPort, clearance, allBoxes, srcBox, dstBox)
  if (isPointInObstacles(sEsc, allBoxes) || isPointInObstacles(dEsc, allBoxes)
    || isSegmentBlockedByObstacles(sPort.x, sPort.y, sEsc.x, sEsc.y, allBoxes, srcBox, dstBox)
    || isSegmentBlockedByObstacles(dEsc.x, dEsc.y, dPort.x, dPort.y, allBoxes, srcBox, dstBox)) {
    return buildFallbackEnvelopeRoute(sPort, dPort, allBoxes, clearance, radius, { sEsc, dEsc, srcBox, dstBox })
  }

  const [midX, midY] = [roundCoord((sEsc.x + dEsc.x) / 2), roundCoord((sEsc.y + dEsc.y) / 2)]
  const fastCands = [
    [sPort, sEsc, { x: sEsc.x, y: dEsc.y }, dEsc, dPort],
    [sPort, sEsc, { x: dEsc.x, y: sEsc.y }, dEsc, dPort],
    [sPort, sEsc, { x: midX, y: sEsc.y }, { x: midX, y: dEsc.y }, dEsc, dPort],
    [sPort, sEsc, { x: sEsc.x, y: midY }, { x: dEsc.x, y: midY }, dEsc, dPort],
  ]
  for (const rawCand of fastCands) {
    const pts = normalizeOrthogonalPoints(rawCand)
    let clear = true
    for (let i = 0; i < pts.length - 1; i += 1) {
      const skip = i === 0 || i === pts.length - 2
      if (isSegmentBlockedByObstacles(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, allBoxes, skip ? srcBox : null, skip ? dstBox : null)) { clear = false; break }
    }
    if (clear) return { points: pts, pathD: roundedOrthogonalPath(pts, radius), routedFallback: false, ...measurePath(pts) }
  }
  if (boxes.length > 100) return buildFallbackEnvelopeRoute(sPort, dPort, allBoxes, clearance, radius, { sEsc, dEsc, srcBox, dstBox })

  const bb = allBoxes.baseBounds
  const mandX = [sPort.x, dPort.x, sEsc.x, dEsc.x, midX, Math.max(8, Math.min(sPort.x, dPort.x, sEsc.x, dEsc.x, bb ? bb.minX : Infinity) - clearance), Math.max(sPort.x, dPort.x, sEsc.x, dEsc.x, bb ? bb.maxX : -Infinity) + clearance]
  const mandY = [sPort.y, dPort.y, sEsc.y, dEsc.y, midY, Math.max(8, Math.min(sPort.y, dPort.y, sEsc.y, dEsc.y, bb ? bb.minY : Infinity) - clearance), Math.max(sPort.y, dPort.y, sEsc.y, dEsc.y, bb ? bb.maxY : -Infinity) + clearance]
  if (trunk && Number.isFinite(trunk.coord)) (trunk.axis === 'x' ? mandX : mandY).push(trunk.coord)
  const optX = [...(allBoxes.channelXs || []), ...boxes.flatMap((b) => [Math.max(8, b.x - clearance), b.x2 + clearance])]
  const optY = [...(allBoxes.channelYs || []), ...boxes.flatMap((b) => [Math.max(8, b.y - clearance), b.y2 + clearance])]

  const effAxis = Math.min(160, Math.max(maxGridAxis, boxes.length * 2 + 16))
  let [xs, ys] = [compressAxisCoords(mandX, optX, effAxis), compressAxisCoords(mandY, optY, effAxis)]
  if (xs.length * ys.length > maxGridCells) {
    const scale = Math.sqrt(maxGridCells / (xs.length * ys.length))
    xs = compressAxisCoords(mandX, optX, Math.max(mandX.length, Math.floor(xs.length * scale)))
    ys = compressAxisCoords(mandY, optY, Math.max(mandY.length, Math.floor(maxGridCells / Math.max(1, xs.length))))
  }
  const [nx, ny] = [xs.length, ys.length]
  const findIdx = (arr, target) => arr.reduce((best, v, i) => (Math.abs(v - target) < Math.abs(arr[best] - target) ? i : best), 0)
  const [sx, sy, tx, ty] = [findIdx(xs, sEsc.x), findIdx(ys, sEsc.y), findIdx(xs, dEsc.x), findIdx(ys, dEsc.y)]
  const [dist, prev] = [new Float64Array(nx * ny * 3).fill(Infinity), new Int32Array(nx * ny * 3).fill(-1)]
  const stateId = (ix, iy, dir) => ((iy * nx + ix) * 3) + dir
  const startState = stateId(sx, sy, sPort.side === 'left' || sPort.side === 'right' ? 0 : (sPort.side === 'top' || sPort.side === 'bottom' ? 1 : 2))
  dist[startState] = 0
  const heap = new MinHeap(); heap.push({ state: startState, cost: 0 })

  const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 1], [0, -1, 1]]
  let goalState = -1
  while (heap.size > 0) {
    const cur = heap.pop()
    if (cur.cost > dist[cur.state]) continue
    const dir = cur.state % 3, cell = (cur.state - dir) / 3, ix = cell % nx, iy = (cell - ix) / nx
    if (ix === tx && iy === ty) { goalState = cur.state; break }
    const [x1, y1] = [xs[ix], ys[iy]]
    for (const [dx, dy, ndir] of DIRS) {
      const [nix, niy] = [ix + dx, iy + dy]
      if (nix < 0 || nix >= nx || niy < 0 || niy >= ny) continue
      const [x2, y2] = [xs[nix], ys[niy]]
      if (isSegmentBlockedByObstacles(x1, y1, x2, y2, allBoxes)) continue
      const segLen = Math.abs(x2 - x1) + Math.abs(y2 - y1)
      const turnCost = dir !== 2 && dir !== ndir ? bendPenalty : 0
      const trunkBonus = trunk && ((trunk.axis === 'x' && ndir === 1 && Math.abs(x2 - trunk.coord) < 0.6) || (trunk.axis === 'y' && ndir === 0 && Math.abs(y2 - trunk.coord) < 0.6)) ? -Math.min(4, segLen * 0.05) : 0
      const nextCost = cur.cost + Math.max(0.1, segLen + turnCost + trunkBonus), ns = stateId(nix, niy, ndir)
      if (nextCost < dist[ns]) { dist[ns] = nextCost; prev[ns] = cur.state; heap.push({ state: ns, cost: nextCost }) }
    }
  }
  if (goalState < 0) return buildFallbackEnvelopeRoute(sPort, dPort, allBoxes, clearance, radius, { sEsc, dEsc, srcBox, dstBox })

  const gridPts = []
  for (let walk = goalState; walk >= 0; walk = prev[walk]) {
    const cell = (walk - (walk % 3)) / 3
    gridPts.push({ x: xs[cell % nx], y: ys[(cell - (cell % nx)) / nx] })
  }
  const pts = normalizeOrthogonalPoints([sPort, ...gridPts.reverse(), dPort])
  return { points: pts, pathD: roundedOrthogonalPath(pts, radius), routedFallback: false, ...measurePath(pts) }
}

/** 批量正交路由：自动分摊端口、归并共享主干并保留全部边元数据（含 `isBackEdge`）。 */
export function routeEdgesOrthogonal(edges, boxMap, obstacles, {
  clearance = 12, pad = 14, bendPenalty = 18, maxGridAxis = 64, maxGridCells = 8192, radius = 10,
} = {}) {
  const bundled = bundleSharedTrunk(edges, boxMap, { clearance, pad })
  const obstacleIndex = buildObstacleIndex(obstacles)
  const routed = []
  for (let idx = 0; idx < (edges || []).length; idx += 1) {
    const edge = edges[idx]
    const id = String(edge?.id || `${edge?.fromId}->${edge?.toId}#${idx}`)
    const assign = bundled.assignments.get(id)
    if (!assign) continue
    const res = routeOrthogonalObstacleGrid(assign.srcPort, assign.dstPort, obstacles, {
      clearance, bendPenalty, maxGridAxis, maxGridCells,
      srcBox: getBoxFromMap(boxMap, edge.fromId), dstBox: getBoxFromMap(boxMap, edge.toId),
      trunk: assign.trunk, radius, _obstacleIndex: obstacleIndex,
    })
    routed.push({ ...edge, id, srcPort: assign.srcPort, dstPort: assign.dstPort, trunk: assign.trunk, points: res.points, pathD: res.pathD, routedFallback: res.routedFallback, bends: res.bends })
  }
  return { edges: routed, trunks: bundled.trunks }
}

/** 汇总所有已通过 `placeEdgeLabels` 无碰撞放置的边标签盒，供渲染与 VS-4 几何门禁直接消费。 */
export function collectPlacedEdgeLabels(edges = []) {
  const labels = []
  for (const e of Array.isArray(edges) ? edges : []) {
    if (!e || !e.label || e.labelDeferred || !e.labelBox) continue
    const edgeId = e.id || `${e.fromId}->${e.toId}`
    labels.push({ id: `lbl:${edgeId}`, edgeId, text: e.label, x: e.labelBox.x, y: e.labelBox.y, w: e.labelBox.w, h: e.labelBox.h })
  }
  return labels
}
