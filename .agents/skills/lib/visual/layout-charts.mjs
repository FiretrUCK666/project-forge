/**
 * visual/layout-charts.mjs —— 流程与时序类 4 镜头（`dataflow` / `lifecycle` / `timeline` / `waterfall`）
 * 与 `churnHotspots` 热点视图确定性纯函数布局引擎。
 *
 * `dataflow` 按流水线/Dockerfile 分泳道、`lifecycle` 按独立状态机分组绝不混叠、
 * `timeline` 压缩 `> 4x median` 静默期并支持中英双语摘要、`waterfall` 仅消费真实实测耗时。
 */

import {
  collectPlacedEdgeLabels,
  expandVisualBounds,
  kahnTopoSortWithBackEdges,
  measureTextPx,
  normalizeOrthogonalPoints,
  roundCoord,
  routeEdgesOrthogonal,
  roundedOrthogonalPath,
  spreadSidePorts,
  wrapVisualText,
} from './router.mjs'
import { placeEdgeLabels } from './semantics.mjs'

export const QUIET_GAP_RATIO = 4
export const MAX_DATAFLOW_LAYOUT_NODES = 60
export const TIMELINE_MAX_EVENTS = 32

function findLongestAcyclicSpine(states, transitions) {
  const adj = new Map(states.map((s) => [s, []]))
  const indeg = new Map(states.map((s) => [s, 0]))
  for (const t of transitions) {
    if (!adj.has(t.from) || !adj.has(t.to) || t.from === t.to || adj.get(t.from).includes(t.to)) continue
    adj.get(t.from).push(t.to)
    indeg.set(t.to, (indeg.get(t.to) || 0) + 1)
  }
  for (const list of adj.values()) list.sort()

  const starts = [...states].sort((a, b) => ((indeg.get(a) || 0) - (indeg.get(b) || 0)) || a.localeCompare(b))
  let best = []
  let budget = 2000
  const dfs = (cur, path, seen) => {
    if (budget <= 0) return
    budget -= 1
    if (path.length > best.length) best = [...path]
    if (path.length >= 16) return
    for (const nxt of adj.get(cur) || []) {
      if (seen.has(nxt)) continue
      seen.add(nxt)
      path.push(nxt)
      dfs(nxt, path, seen)
      path.pop()
      seen.delete(nxt)
    }
  }
  for (const s of starts) { if (budget <= 0) break; dfs(s, [s], new Set([s])) }
  return best.length > 0 ? best : states.slice(0, 1)
}

function layoutSingleLifecycleMachine(machine, {
  nodeW = 144, nodeH = 54, gapX = 56, branchGapY = 82, arcStep = 26, pad = 28, headH = 38, hasDiff = false, idPrefix = '',
} = {}) {
  const diffReserve = hasDiff ? 56 : 0
  const transitions = Array.isArray(machine?.transitions) ? machine.transitions : []
  const stateSet = new Set(Array.isArray(machine?.states) ? machine.states : [])
  for (const t of transitions) { if (t?.from) stateSet.add(t.from); if (t?.to) stateSet.add(t.to) }
  const states = [...stateSet].sort()
  if (states.length === 0) return null

  const nodeIdOf = (s) => (idPrefix ? `${idPrefix}${s}` : s)
  const spineIds = findLongestAcyclicSpine(states, transitions)
  const spineIndex = new Map(spineIds.map((s, i) => [s, i]))
  const offSpine = states.filter((s) => !spineIndex.has(s))
  const maxStatePx = states.reduce((mx, s) => Math.max(mx, measureTextPx(s, 12, { bold: true })), 0)
  const effNodeW = Math.ceil(Math.max(nodeW, Math.min(280, maxStatePx + 34 + diffReserve)))
  const maxLblPx = transitions.reduce((mx, t) => {
    const lb = String(t?.label || '').trim()
    return lb ? Math.max(mx, Math.ceil(measureTextPx(lb, 10)) + 26) : mx
  }, 0)
  const effGapX = Math.max(gapX, Math.min(128, maxLblPx))
  const linesByState = new Map(states.map((s) => [s, wrapVisualText(s, effNodeW - 34 - diffReserve, { fontSize: 12, bold: true })]))
  const effNodeH = Math.max(nodeH, ...[...linesByState.values()].map((ls) => ls.length * 16 + 22))
  const topArcTransitions = transitions.filter(
    (t) => spineIndex.has(t.from) && spineIndex.has(t.to) && t.from !== t.to && spineIndex.get(t.to) !== spineIndex.get(t.from) + 1,
  )
  const spineY = roundCoord(headH + pad + Math.max(1, topArcTransitions.length) * arcStep + 18)
  const branchY = roundCoord(spineY + effNodeH + branchGapY)

  const nodes = []
  const boxMap = new Map()
  spineIds.forEach((s, idx) => {
    const x = roundCoord(pad + idx * (effNodeW + effGapX))
    const nid = nodeIdOf(s)
    const box = {
      id: nid, rawState: s, machineId: machine.id, machineName: machine.name,
      ...(machine.file ? { source: machine.file } : {}),
      label: s, shortLabel: s, titleLines: linesByState.get(s), onSpine: true, spineIndex: idx,
      x, y: spineY, w: effNodeW, h: effNodeH, cx: roundCoord(x + effNodeW / 2), cy: roundCoord(spineY + effNodeH / 2),
    }
    nodes.push(box)
    boxMap.set(nid, box)
  })
  const maxOffCols = Math.max(4, Math.min(6, spineIds.length || 5))
  const offRowGap = 44
  offSpine.forEach((s, idx) => {
    const col = idx % maxOffCols
    const row = Math.floor(idx / maxOffCols)
    const x = roundCoord(pad + col * (effNodeW + effGapX))
    const y = roundCoord(branchY + row * (effNodeH + offRowGap))
    const nid = nodeIdOf(s)
    const box = {
      id: nid, rawState: s, machineId: machine.id, machineName: machine.name,
      ...(machine.file ? { source: machine.file } : {}),
      label: s, shortLabel: s, titleLines: linesByState.get(s), onSpine: false, spineIndex: -1,
      x, y, w: effNodeW, h: effNodeH, cx: roundCoord(x + effNodeW / 2), cy: roundCoord(y + effNodeH / 2),
    }
    nodes.push(box)
    boxMap.set(nid, box)
  })

  const topPortUsage = new Map()
  const topPortPools = new Map()
  const topPortCursor = new Map()
  for (const t of topArcTransitions) {
    const fId = nodeIdOf(t.from)
    const tId = nodeIdOf(t.to)
    topPortUsage.set(fId, (topPortUsage.get(fId) || 0) + 1)
    topPortUsage.set(tId, (topPortUsage.get(tId) || 0) + 1)
  }
  for (const [id, cnt] of topPortUsage.entries()) topPortPools.set(id, spreadSidePorts(boxMap.get(id), 'top', cnt, 16))
  const takeTopPort = (id) => {
    const idx = topPortCursor.get(id) || 0
    topPortCursor.set(id, idx + 1)
    return (topPortPools.get(id) || [])[idx] || { x: boxMap.get(id).cx, y: boxMap.get(id).y, side: 'top' }
  }

  const edges = []
  const branchEdgeInputs = []
  let arcLane = 0
  transitions.forEach((t, idx) => {
    const fId = nodeIdOf(t.from)
    const tId = nodeIdOf(t.to)
    const src = boxMap.get(fId)
    const dst = boxMap.get(tId)
    if (!src || !dst || src.id === dst.id) return
    const label = String(t.label || t.event || `${t.from}->${t.to}`).trim()
    if (src.onSpine && dst.onSpine && dst.spineIndex === src.spineIndex + 1) {
      const pts = normalizeOrthogonalPoints([{ x: roundCoord(src.x + src.w), y: src.cy }, { x: dst.x, y: dst.cy }])
      edges.push({
        id: `lc:${fId}->${tId}:${idx}`, fromId: fId, toId: tId, machineId: machine.id,
        label, isTopArc: false, isRollback: false, isBackEdge: false,
        points: pts, pathD: roundedOrthogonalPath(pts, 8),
      })
    } else if (src.onSpine && dst.onSpine) {
      arcLane += 1
      const p1 = takeTopPort(fId)
      const p2 = takeTopPort(tId)
      const archY = roundCoord(spineY - arcLane * arcStep)
      const pts = normalizeOrthogonalPoints([p1, { x: p1.x, y: archY }, { x: p2.x, y: archY }, p2])
      const isRollback = dst.spineIndex < src.spineIndex
      edges.push({
        id: `lc:${fId}->${tId}:${idx}`, fromId: fId, toId: tId, machineId: machine.id,
        label, isTopArc: true, isRollback, isBackEdge: isRollback,
        points: pts, pathD: roundedOrthogonalPath(pts, 10),
      })
    } else {
      branchEdgeInputs.push({ id: `lc:${fId}->${tId}:${idx}`, fromId: fId, toId: tId, machineId: machine.id, label, isTopArc: false, isRollback: false, isBackEdge: false })
    }
  })

  if (branchEdgeInputs.length > 0) {
    for (const e of routeEdgesOrthogonal(branchEdgeInputs, boxMap, nodes, { clearance: 14, pad: 14 }).edges) {
      edges.push(e)
    }
  }

  let maxX = Math.max(420, measureTextPx(machine.name || '', 13, { bold: true }) + 120)
  let maxY = spineY + effNodeH + pad
  for (const n of nodes) {
    if (n.x + n.w + pad > maxX) maxX = roundCoord(n.x + n.w + pad)
    if (n.y + n.h + pad > maxY) maxY = roundCoord(n.y + n.h + pad)
  }
  for (const e of edges) {
    for (const p of e.points || []) {
      if (p.x + pad > maxX) maxX = roundCoord(p.x + pad)
      if (p.y + pad > maxY) maxY = roundCoord(p.y + pad)
    }
  }
  return {
    id: machine.id, name: machine.name || machine.id, file: machine.file || '',
    width: roundCoord(maxX), height: roundCoord(maxY), spineIds: spineIds.map(nodeIdOf),
    nodes, edges, topArcCount: arcLane,
  }
}

/** `lifecycle` 按独立状态机分组布局（绝不混叠不同状态机，主干脊柱 + 顶部回退弧 + 避障标签）。 */
export function layoutLifecycleDiagram(evidence, opts = {}) {
  const pad = opts.pad ?? 36
  const groupGapY = 34
  const rawMachines = Array.isArray(evidence?.machines) && evidence.machines.length > 0
    ? evidence.machines
    : (Array.isArray(evidence?.states) && evidence.states.length > 0
        ? [{ id: 'lifecycle-main', name: 'Lifecycle', file: '', states: evidence.states, transitions: evidence.transitions ?? [] }]
        : [])
  if (rawMachines.length === 0) {
    return {
      id: 'lifecycle', kind: 'lifecycle', active: false, width: 420, height: 260,
      boxes: [], nodes: [], edges: [], labels: [], spineIds: [], groups: [], machines: [],
      meta: { stateCount: 0, machineCount: 0, topArcCount: 0 },
    }
  }

  const seenStateNames = new Set()
  let hasCollision = false
  for (const m of rawMachines) {
    for (const s of m.states ?? []) {
      if (seenStateNames.has(s)) { hasCollision = true; break }
      seenStateNames.add(s)
    }
  }

  const allNodes = []
  const allEdges = []
  const allSpineIds = []
  const groups = []
  const machineSummaries = []
  let curY = pad
  let totalTopArcs = 0

  rawMachines.forEach((m, mIdx) => {
    const prefix = hasCollision && rawMachines.length > 1 ? `${m.name || `m${mIdx + 1}`}:` : ''
    const laid = layoutSingleLifecycleMachine(m, { ...opts, idPrefix: prefix })
    if (!laid) return
    const gx = pad
    const gy = roundCoord(curY)
    const groupBox = {
      id: laid.id, title: laid.name, file: laid.file, isContainer: true,
      x: gx, y: gy, w: laid.width, h: laid.height,
    }
    groups.push(groupBox)
    for (const n of laid.nodes) {
      n.x = roundCoord(n.x + gx)
      n.y = roundCoord(n.y + gy)
      n.cx = roundCoord(n.x + n.w / 2)
      n.cy = roundCoord(n.y + n.h / 2)
      allNodes.push(n)
    }
    for (const e of laid.edges) {
      e.points = (e.points || []).map((p) => ({ x: roundCoord(p.x + gx), y: roundCoord(p.y + gy) }))
      e.pathD = roundedOrthogonalPath(e.points, e.isTopArc ? 10 : 8)
      allEdges.push(e)
    }
    allSpineIds.push(...laid.spineIds)
    totalTopArcs += laid.topArcCount
    machineSummaries.push({ id: laid.id, name: laid.name, file: laid.file, stateCount: laid.nodes.length, transitionCount: laid.edges.length })
    curY = roundCoord(gy + laid.height + groupGapY)
  })

  const maxW = groups.reduce((mx, g) => Math.max(mx, g.w), 420)
  for (const g of groups) g.w = maxW

  let dims = expandVisualBounds(allNodes, allEdges, groups, pad, 460)
  const headerObs = groups.map((g) => ({ x: g.x, y: g.y, w: g.w, h: 36 }))
  const { edgeLabelsDeferred } = placeEdgeLabels(allEdges, [...allNodes, ...headerObs], { canvasW: dims.width, canvasH: dims.height })
  dims = expandVisualBounds(allNodes, allEdges, groups, pad, 460)
  const labels = collectPlacedEdgeLabels(allEdges)
  return {
    id: 'lifecycle', kind: 'lifecycle', active: allNodes.length > 0, width: dims.width, height: dims.height,
    boxes: allNodes, nodes: allNodes, edges: allEdges, labels, spineIds: allSpineIds,
    groups, machines: machineSummaries, edgeLabelsDeferred,
    meta: { stateCount: allNodes.length, machineCount: machineSummaries.length, topArcCount: totalTopArcs },
  }
}

/** `dataflow` 按流水线/Dockerfile 分泳道 DAG 布局 + 阶段列 Kahn 分层 + `placeEdgeLabels`。 */
export function layoutDataflowDiagram(evidence, {
  nodeW = 196, nodeH = 54, colGap = 68, rowGap = 22, lanePadX = 22, laneHeadH = 42, lanePadBottom = 22, laneGapY = 28, pad = 36,
  maxNodes = MAX_DATAFLOW_LAYOUT_NODES, hasDiff = false, locale = 'zh-CN',
} = {}) {
  const isEn = locale === 'en'
  const diffReserve = hasDiff ? 56 : 0
  const rawLanes = Array.isArray(evidence?.lanes) && evidence.lanes.length > 0
    ? evidence.lanes
    : (Array.isArray(evidence?.stages) && evidence.stages.length > 0
        ? [{ id: 'pipeline', name: isEn ? 'Build Pipeline' : '构建流水线', source: '', kind: 'ci-pipeline', stages: evidence.stages, edges: evidence.edges ?? [] }]
        : [])
  if (rawLanes.length === 0) {
    return {
      id: 'dataflow', kind: 'dataflow', active: false, width: 420, height: 260,
      boxes: [], nodes: [], edges: [], labels: [], groups: [], lanes: [],
      meta: { stageCount: 0, laneCount: 0, truncated: false, totalBeforeTruncate: 0, keptCount: 0 },
    }
  }

  const allNodes = []
  const allEdges = []
  const groups = []
  const laneMeta = []
  const boxMap = new Map()
  let curY = pad
  let totalBeforeTruncate = 0
  let keptTotal = 0

  for (const lane of rawLanes) {
    const stageMap = new Map()
    for (const s of Array.isArray(lane.stages) ? lane.stages : []) {
      const id = String(s?.id || '').trim()
      if (id) stageMap.set(id, { id, label: String(s.label || (id.includes(':') ? id.split(':').pop() : id)), source: String(s.source || lane.source || ''), kind: String(s.kind || lane.kind || 'stage'), laneId: lane.id })
    }
    for (const e of Array.isArray(lane.edges) ? lane.edges : []) {
      if (e?.from && !stageMap.has(e.from)) stageMap.set(e.from, { id: e.from, label: e.from.split(':').pop(), source: lane.source || '', kind: 'stage', laneId: lane.id })
      if (e?.to && !stageMap.has(e.to)) stageMap.set(e.to, { id: e.to, label: e.to.split(':').pop(), source: lane.source || '', kind: 'stage', laneId: lane.id })
    }
    let ids = [...stageMap.keys()].sort()
    totalBeforeTruncate += ids.length
    if (ids.length === 0) continue
    const remBudget = Math.max(2, maxNodes - keptTotal)
    if (ids.length > remBudget) ids = ids.slice(0, remBudget)
    keptTotal += ids.length

    const keptSet = new Set(ids)
    const laneEdges = (Array.isArray(lane.edges) ? lane.edges : []).filter((e) => keptSet.has(e.from) && keptSet.has(e.to) && e.from !== e.to)
    const { rank, backEdgeKeys } = kahnTopoSortWithBackEdges(ids, laneEdges.map((e) => [e.from, e.to]), (a, b) => a.localeCompare(b))
    const byCol = new Map()
    for (const id of ids) {
      const r = rank.get(id) || 0
      if (!byCol.has(r)) byCol.set(r, [])
      byCol.get(r).push(stageMap.get(id))
    }
    const cols = [...byCol.keys()].sort((a, b) => a - b)
    const colPlans = cols.map((c) => {
      const sorted = byCol.get(c).sort((a, b) => a.id.localeCompare(b.id))
      const maxPx = sorted.reduce((mx, item) => Math.max(mx, measureTextPx(item.label, 12, { bold: true })), 0)
      const w = Math.ceil(Math.max(nodeW, Math.min(300, maxPx + 34 + diffReserve)))
      const items = sorted.map((item) => {
        const titleLines = wrapVisualText(item.label, w - 34 - diffReserve, { fontSize: 12, bold: true })
        return { item, titleLines, h: Math.max(nodeH, titleLines.length * 16 + 24) }
      })
      const stackH = items.reduce((sum, it, i) => sum + it.h + (i > 0 ? rowGap : 0), 0)
      return { c, w, items, stackH }
    })

    const maxStackH = Math.max(nodeH, ...colPlans.map((p) => p.stackH))
    const contentW = colPlans.reduce((sum, p, i) => sum + p.w + (i > 0 ? colGap : 0), 0)
    const laneW = Math.max(440, contentW + lanePadX * 2)
    const laneH = laneHeadH + maxStackH + lanePadBottom
    const gx = pad
    const gy = roundCoord(curY)
    groups.push({ id: lane.id, title: lane.name || lane.id, source: lane.source || '', kind: lane.kind || 'ci-pipeline', isContainer: true, x: gx, y: gy, w: laneW, h: laneH })
    laneMeta.push({ id: lane.id, name: lane.name || lane.id, source: lane.source || '', stageCount: ids.length })

    let cx = gx + lanePadX
    colPlans.forEach((plan, cIdx) => {
      let ny = gy + laneHeadH
      plan.items.forEach(({ item, titleLines, h }) => {
        const nx = roundCoord(cx)
        const node = {
          ...item, shortLabel: item.label, titleLines, stageIndex: cIdx,
          x: nx, y: roundCoord(ny), w: plan.w, h, cx: roundCoord(nx + plan.w / 2), cy: roundCoord(ny + h / 2),
        }
        allNodes.push(node)
        boxMap.set(node.id, node)
        ny += h + rowGap
      })
      cx += plan.w + colGap
    })

    for (let idx = 0; idx < laneEdges.length; idx += 1) {
      const e = laneEdges[idx]
      allEdges.push({
        id: `df:${e.from}->${e.to}:${idx}`, fromId: e.from, toId: e.to, laneId: lane.id,
        label: String(e.label || e.artifact || ''), isBackEdge: backEdgeKeys.has(`${e.from}->${e.to}`),
      })
    }
    curY = roundCoord(gy + laneH + laneGapY)
  }

  const uniformW = groups.reduce((mx, g) => Math.max(mx, g.w), 440)
  for (const g of groups) g.w = uniformW

  const { edges } = routeEdgesOrthogonal(allEdges, boxMap, allNodes, { clearance: 14, pad: 14, maxGridAxis: 128 })
  let dims = expandVisualBounds(allNodes, edges, groups, pad, 460)
  const headObs = groups.map((g) => ({ x: g.x, y: g.y, w: g.w, h: 36 }))
  const { edgeLabelsDeferred } = placeEdgeLabels(edges, [...allNodes, ...headObs], { canvasW: dims.width, canvasH: dims.height })
  dims = expandVisualBounds(allNodes, edges, groups, pad, 460)
  const labels = collectPlacedEdgeLabels(edges)
  return {
    id: 'dataflow', kind: 'dataflow', active: allNodes.length > 0, width: dims.width, height: dims.height,
    boxes: allNodes, nodes: allNodes, edges, labels, groups, lanes: laneMeta, edgeLabelsDeferred,
    meta: { stageCount: allNodes.length, laneCount: groups.length, truncated: totalBeforeTruncate > allNodes.length, totalBeforeTruncate, keptCount: allNodes.length },
  }
}

function medianPositive(values) {
  const pos = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b)
  if (pos.length === 0) return 0
  const mid = Math.floor(pos.length / 2)
  return pos.length % 2 === 1 ? pos[mid] : (pos[mid - 1] + pos[mid]) / 2
}

function compareTimelineEvents(a, b) {
  const ta = a?.date ? Date.parse(String(a.date)) : NaN
  const tb = b?.date ? Date.parse(String(b.date)) : NaN
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb
  return String(a?.date ?? '').localeCompare(String(b?.date ?? ''))
    || (a?.kind === 'tag' ? 0 : 1) - (b?.kind === 'tag' ? 0 : 1)
    || String(a?.id ?? '').localeCompare(String(b?.id ?? ''))
}

function buildTimelineWindowSummary({ totalCount, displayedTags, displayedMilestones, totalTags, omittedCount, sampledTags, sourceMode = 'merge', sourceFile = 'CHANGELOG.md', locale = 'zh-CN' }) {
  const isEn = locale === 'en'
  if (sourceMode === 'changelog-fallback') {
    const src = sourceFile || 'CHANGELOG.md'
    if (isEn) {
      return omittedCount === 0
        ? `${src}: ${totalCount} releases (changelog fallback)`
        : `${src}: ${displayedTags}/${totalTags} releases shown, ${omittedCount} omitted`
    }
    return omittedCount === 0
      ? `${src} 共 ${totalCount} 个版本 · 已全量展示（浅克隆降级）`
      : `${src} 共 ${totalCount} 个版本 · 抽样展示 ${displayedTags}/${totalTags} 个版本，已省略 ${omittedCount} 个`
  }
  if (isEn) {
    if (omittedCount === 0) return `${totalCount} mainline events (${displayedTags} tags, ${displayedMilestones} milestones)`
    return sampledTags
      ? `${totalCount} events · ${displayedTags}/${totalTags} sampled tags, ${omittedCount} omitted`
      : `${totalCount} events · ${displayedTags} tags + ${displayedMilestones} recent, ${omittedCount} omitted`
  }
  if (omittedCount === 0) {
    const parts = [...(displayedTags > 0 ? [`${displayedTags} 个版本标签`] : []), ...(displayedMilestones > 0 ? [`${displayedMilestones} 条里程碑`] : [])]
    return `主线共 ${totalCount} 条 · 已全量展示${parts.length > 0 ? `（${parts.join(' + ')}）` : ''}`
  }
  if (sampledTags) {
    return `主线共 ${totalCount} 条 · 抽样展示 ${displayedTags}/${totalTags} 个版本标签${displayedMilestones > 0 ? ` + 最近 ${displayedMilestones} 条` : ''}，已省略 ${omittedCount} 条`
  }
  return `主线共 ${totalCount} 条 · 展示 ${displayedTags} 个版本标签 + 最近 ${displayedMilestones} 条，已省略早期 ${omittedCount} 条`
}

/** 无损保标签有界时间线窗口选择。 */
export function selectTimelineWindow(events, stats = null, maxEvents = TIMELINE_MAX_EVENTS, { sourceMode = 'merge', locale = 'zh-CN' } = {}) {
  const list = (Array.isArray(events) ? events : []).filter(Boolean).slice().sort(compareTimelineEvents)
  const effMax = Math.max(2, Math.floor(Number(maxEvents) || TIMELINE_MAX_EVENTS))
  const tagEvents = list.filter((e) => e.kind === 'tag'), milestoneEvents = list.filter((e) => e.kind !== 'tag')
  const rawTotal = Number(stats?.totalEvents)
  const totalCount = Number.isFinite(rawTotal) && rawTotal >= list.length ? rawTotal : list.length
  let kept, displayedTags, displayedMilestones, sampledTags = false, omittedTags = 0

  if (list.length <= effMax) {
    kept = list; displayedTags = tagEvents.length; displayedMilestones = milestoneEvents.length
  } else if (tagEvents.length <= effMax) {
    const rem = effMax - tagEvents.length, keptMilestones = rem > 0 ? milestoneEvents.slice(-rem) : []
    kept = [...tagEvents, ...keptMilestones].sort(compareTimelineEvents)
    displayedTags = tagEvents.length; displayedMilestones = keptMilestones.length
  } else {
    const n = tagEvents.length, pickedIdx = new Set(), keptTags = []
    for (let i = 0; i < effMax; i += 1) {
      const idx = Math.round((i * (n - 1)) / (effMax - 1))
      if (!pickedIdx.has(idx)) { pickedIdx.add(idx); keptTags.push(tagEvents[idx]) }
    }
    kept = keptTags; displayedTags = keptTags.length; displayedMilestones = 0
    sampledTags = true; omittedTags = tagEvents.length - keptTags.length
  }

  const omittedCount = Math.max(0, totalCount - kept.length)
  const windowSummary = buildTimelineWindowSummary({ totalCount, displayedTags, displayedMilestones, totalTags: tagEvents.length, omittedCount, sampledTags, sourceMode, sourceFile: stats?.sourceFile || 'CHANGELOG.md', locale })
  return { events: kept, windowSummary, totalCount, displayedCount: kept.length, displayedTags, displayedMilestones, totalTags: tagEvents.length, omittedCount, omittedTags, sampledTags }
}

/** `timeline` 演进时间线布局：静默期 `> 4x median` 自动压缩插入断口标记。 */
export function layoutTimelineDiagram(evidence, {
  cardW = 248, cardH = 62, minStepX = 148, maxStepX = 236, compressedGapX = 160, stemH = 32, pad = 28,
  maxEvents = TIMELINE_MAX_EVENTS, locale = 'zh-CN',
} = {}) {
  const isEn = locale === 'en', rawEvents = Array.isArray(evidence?.events) ? evidence.events : []
  const sourceMode = String(evidence?.sourceMode || 'merge')
  if (rawEvents.length === 0) {
    return { id: 'timeline', kind: 'timeline', active: false, width: 420, height: 220, boxes: [], nodes: [], edges: [], labels: [], axis: null, quietBreaks: [], groups: [], meta: { eventCount: 0, quietBreakCount: 0, totalCount: 0, windowSummary: '', sourceMode } }
  }
  const win = selectTimelineWindow(rawEvents, evidence?.stats ?? null, maxEvents, { sourceMode, locale })
  const events = win.events.map((ev, idx) => {
    const ts = ev?.date ? Date.parse(String(ev.date)) : NaN
    const cleanLbl = String(ev?.label || ev?.id || `event ${idx + 1}`).trim().replace(/^Merge pull request #(\d+) from [^/]+\/(?:feat\/|fix\/|chore\/|docs\/)?(.+)$/i, 'PR #$1 $2')
    const titleLines = wrapVisualText(cleanLbl, cardW - 22, { fontSize: 12, bold: true })
    return { id: String(ev?.id || `ev-${idx + 1}`), kind: String(ev?.kind || 'event'), date: String(ev?.date || ''), ts: Number.isFinite(ts) ? ts : null, sha: String(ev?.sha || ''), commitSubject: String(ev?.commitSubject || '').trim(), label: cleanLbl, titleLines, nh: Math.max(cardH, 32 + titleLines.length * 16 + 8) }
  }).sort((a, b) => ((a.ts !== null && b.ts !== null && a.ts !== b.ts) ? a.ts - b.ts : (a.date.localeCompare(b.date) || a.id.localeCompare(b.id))))

  const rawDeltas = []
  for (let i = 1; i < events.length; i += 1) rawDeltas.push(events[i].ts !== null && events[i - 1].ts !== null ? Math.max(0, events[i].ts - events[i - 1].ts) : 0)
  const medDelta = medianPositive(rawDeltas)
  const maxTopH = Math.max(cardH, ...events.filter((_, i) => i % 2 === 0).map((e) => e.nh))
  const axisY = roundCoord(pad + maxTopH + stemH + 8)
  const quietBreaks = [], anchorXs = [roundCoord(pad + cardW / 2)]
  for (let i = 1; i < events.length; i += 1) {
    const delta = rawDeltas[i - 1], prevX = anchorXs[i - 1]
    const isQuietGap = medDelta > 0 && delta > medDelta * QUIET_GAP_RATIO
    let step = minStepX
    if (isQuietGap) {
      step = Math.max(minStepX, compressedGapX)
      const days = Math.round(delta / 86400000)
      quietBreaks.push({ index: i - 1, afterEventId: events[i - 1].id, beforeEventId: events[i].id, rawGapMs: delta, ratio: roundCoord(delta / medDelta), x: roundCoord(prevX + step / 2), y: axisY, label: isEn ? (days >= 1 ? `${days}d quiet gap` : 'quiet gap') : (days >= 1 ? `省略 ${days} 天静默期` : '静默压缩断口') })
    } else if (medDelta > 0 && delta > 0) {
      step = roundCoord(Math.max(minStepX, Math.min(maxStepX, minStepX + ((delta / (medDelta * QUIET_GAP_RATIO)) * (maxStepX - minStepX)))))
    }
    anchorXs.push(roundCoord(prevX + step))
  }

  const lastRightBySide = { top: -Infinity, bottom: -Infinity }, nodes = [], edges = []
  events.forEach((ev, idx) => {
    const side = idx % 2 === 0 ? 'top' : 'bottom'
    let ax = anchorXs[idx]
    const desiredLeft = roundCoord(ax - cardW / 2)
    if (desiredLeft < lastRightBySide[side] + 16) {
      const shift = roundCoord(lastRightBySide[side] + 16 - desiredLeft)
      for (let k = idx; k < anchorXs.length; k += 1) anchorXs[k] = roundCoord(anchorXs[k] + shift)
      for (const qb of quietBreaks) if (qb.index >= idx - 1) qb.x = roundCoord((anchorXs[qb.index] + anchorXs[qb.index + 1]) / 2)
      ax = anchorXs[idx]
    }
    const x = roundCoord(ax - cardW / 2), y = side === 'top' ? roundCoord(axisY - stemH - ev.nh) : roundCoord(axisY + stemH)
    lastRightBySide[side] = x + cardW
    nodes.push({ id: ev.id, kind: ev.kind, date: ev.date, sha: ev.sha, ...(ev.commitSubject ? { commitSubject: ev.commitSubject } : {}), label: ev.label, shortLabel: ev.label, titleLines: ev.titleLines, side, anchorX: ax, anchorY: axisY, x, y, w: cardW, h: ev.nh, cx: roundCoord(x + cardW / 2), cy: roundCoord(y + ev.nh / 2) })
    const stemPts = normalizeOrthogonalPoints([{ x: ax, y: side === 'top' ? roundCoord(y + ev.nh) : y }, { x: ax, y: axisY }])
    edges.push({ id: `tl-stem:${ev.id}`, fromId: ev.id, toId: `axis:${ev.id}`, points: stemPts, pathD: roundedOrthogonalPath(stemPts, 4) })
  })
  const axis = { x1: roundCoord(Math.max(pad, anchorXs[0] - 24)), x2: roundCoord(anchorXs[anchorXs.length - 1] + 24), y: axisY }
  const dims = expandVisualBounds(nodes, edges, [], pad, 460, 220)
  return {
    id: 'timeline', kind: 'timeline', active: nodes.length > 0, width: Math.max(dims.width, roundCoord(axis.x2 + pad)), height: dims.height,
    boxes: nodes, nodes, edges, labels: [], axis, quietBreaks, groups: [],
    meta: { eventCount: nodes.length, quietBreakCount: quietBreaks.length, totalCount: win.totalCount, displayedTags: win.displayedTags, displayedMilestones: win.displayedMilestones, omittedCount: win.omittedCount, omittedTags: win.omittedTags, windowSummary: win.windowSummary, sourceMode },
  }
}

/** `waterfall` 实测耗时甘特条布局（仅消费真实非负有限 `telemetrySpans`）。 */
export function layoutWaterfallDiagram(evidence, { labelColW = 180, trackW = 480, rowH = 34, rowGap = 12, headH = 40, pad = 32 } = {}) {
  const valid = []
  for (const sp of Array.isArray(evidence?.spans) ? evidence.spans : []) {
    if (!sp || typeof sp !== 'object') continue
    const id = String(sp.id ?? '').trim(), label = String(sp.label ?? '').trim(), startMs = Number(sp.startMs), durationMs = Number(sp.durationMs)
    if (!id || !label || !Number.isFinite(startMs) || startMs < 0 || !Number.isFinite(durationMs) || durationMs < 0) continue
    valid.push({ id, label, startMs, durationMs, endMs: roundCoord(startMs + durationMs), depth: Math.max(0, Math.floor(Number(sp.depth) || 0)) })
  }
  if (!valid.length) return { id: 'waterfall', kind: 'waterfall', active: false, width: 420, height: 220, boxes: [], nodes: [], edges: [], labels: [], ticks: [], totalMs: 0, groups: [], meta: { spanCount: 0 } }
  const maxLblPx = valid.reduce((mx, s) => Math.max(mx, measureTextPx(s.label, 12, { bold: true }) + s.depth * 12), 0)
  const effLabelColW = Math.ceil(Math.max(labelColW, Math.min(340, maxLblPx + 18)))
  const totalMs = Math.max(1, ...valid.map((s) => s.endMs)), trackX = pad + effLabelColW + 16
  let curY = pad + headH
  const nodes = valid.map((sp) => {
    const labelW = roundCoord(Math.max(60, effLabelColW - sp.depth * 12)), titleLines = wrapVisualText(sp.label, labelW - 8, { fontSize: 12, bold: true })
    const nh = Math.max(rowH, titleLines.length * 16 + 14), y = roundCoord(curY); curY += nh + rowGap
    const barX = roundCoord(Math.min(trackX + trackW - 4, trackX + (sp.startMs / totalMs) * trackW))
    const barW = roundCoord(Math.min(trackX + trackW - barX, Math.max(4, (sp.durationMs / totalMs) * trackW)))
    return { id: sp.id, label: sp.label, shortLabel: sp.label, titleLines, startMs: sp.startMs, durationMs: sp.durationMs, endMs: sp.endMs, depth: sp.depth, labelX: roundCoord(pad + sp.depth * 12), labelW, barX, barW, x: barX, y, w: barW, h: nh, cx: roundCoord(barX + barW / 2), cy: roundCoord(y + nh / 2) }
  })
  const ticks = Array.from({ length: 5 }, (_, i) => ({ ms: roundCoord(totalMs * (i / 4)), label: `${roundCoord(totalMs * (i / 4))}ms`, x: roundCoord(trackX + (i / 4) * trackW) }))
  return { id: 'waterfall', kind: 'waterfall', active: nodes.length > 0, width: roundCoord(trackX + trackW + pad + 56), height: roundCoord(curY - rowGap + pad), boxes: nodes, nodes, edges: [], labels: [], ticks, totalMs, groups: [], meta: { spanCount: nodes.length } }
}

/** 保留的 Git Churn 热点视图确定性布局（供画布热点图与 Inspector 联动）。 */
export function layoutChurnHotspotsView(churnHotspots, { labelColW = 260, trackW = 360, rowH = 34, rowGap = 10, headH = 40, pad = 32 } = {}) {
  const items = Array.isArray(churnHotspots?.items) ? churnHotspots.items.slice(0, 32) : []
  if (!items.length) return { id: 'churn-hotspots', kind: 'churn-hotspots', active: false, width: 420, height: 220, boxes: [], nodes: [], edges: [], labels: [], groups: [], maxChurn: 0, totalFiles: 0, meta: { itemCount: 0 } }
  const maxChurn = Math.max(1, Number(churnHotspots?.maxChurn) || Math.max(...items.map((it) => Number(it.churn) || 0), 1))
  const effLabelW = Math.ceil(Math.max(labelColW, Math.min(420, items.reduce((mx, it) => Math.max(mx, measureTextPx(it.path, 11.5, { mono: true })), 0) + 20)))
  const trackX = pad + effLabelW + 18
  let curY = pad + headH
  const nodes = items.map((it) => {
    const titleLines = wrapVisualText(it.path, effLabelW - 12, { fontSize: 11.5, mono: true })
    const nh = Math.max(rowH, titleLines.length * 15 + 14)
    const y = roundCoord(curY)
    curY += nh + rowGap
    const ratio = Math.min(1, (Number(it.churn) || 0) / maxChurn)
    const barW = roundCoord(Math.max(8, ratio * trackW))
    return {
      id: it.path, label: it.path, shortLabel: it.path, titleLines, source: it.path, domain: it.domain || 'root',
      churn: Number(it.churn) || 0, lineCount: Number(it.lineCount) || 0, fanIn: Number(it.fanIn) || 0, fanOut: Number(it.fanOut) || 0,
      isCycleMember: Boolean(it.isCycleMember), score: Number(it.score) || 0, pct: Math.round(ratio * 100),
      labelX: pad, labelW: effLabelW, barX: trackX, barW, x: trackX, y, w: barW, h: nh,
      cx: roundCoord(trackX + barW / 2), cy: roundCoord(y + nh / 2),
    }
  })
  return { id: 'churn-hotspots', kind: 'churn-hotspots', active: nodes.length > 0, width: roundCoord(trackX + trackW + pad + 110), height: roundCoord(curY - rowGap + pad), boxes: nodes, nodes, edges: [], labels: [], groups: [], maxChurn, totalFiles: Number(churnHotspots?.totalFiles) || items.length, meta: { itemCount: nodes.length, maxChurn, totalFiles: Number(churnHotspots?.totalFiles) || items.length } }
}
