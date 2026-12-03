/**
 * visual/layout-diagrams.mjs —— 结构类 4 镜头（`tree` / `erd` / `class` / `sequence`）确定性纯函数布局引擎。
 *
 * 单源复用 `router.mjs`（基于 `displayWidth`）与 `semantics.mjs:placeEdgeLabels` 根治 ERD/Class 标签压盖；
 * 严格零同步几何门禁耦合、零第三方依赖。
 */

import { MAX_CLASS_NODES } from './evidence-code.mjs'
import {
  collectPlacedEdgeLabels,
  expandVisualBounds,
  kahnTopoSortWithBackEdges,
  measureTextPx,
  normalizeOrthogonalPoints,
  roundCoord,
  routeEdgesOrthogonal,
  roundedOrthogonalPath,
  wrapVisualText,
} from './router.mjs'
import { placeEdgeLabels } from './semantics.mjs'

export const LEAF_STACK_THRESHOLD = 3
export const MAX_TREE_LAYOUT_NODES = 120
export const MAX_ERD_LAYOUT_NODES = 48

const treeRightReserve = (fileCount, diffReserve = 0) => (
  (Number(fileCount) > 1 ? Math.max(28, String(Number(fileCount)).length * 7.5 + 16) : 0) + diffReserve
)

function measureTreeNodeBox(label, fileCount = 0, baseH = 40, diffReserve = 0, minW = 164, maxW = 340) {
  const reserve = treeRightReserve(fileCount, diffReserve)
  const textPx = Math.ceil(measureTextPx(label, 12, { bold: true }))
  const w = Math.ceil(Math.max(minW, Math.min(maxW, 38 + reserve + textPx)))
  const titleLines = wrapVisualText(label, w - 34 - reserve, { fontSize: 12, bold: true })
  const h = Math.max(baseH, titleLines.length * 16 + 18)
  return { w, h, titleLines }
}

function countRawTreeNodes(raw) {
  if (!raw || typeof raw !== 'object') return 0
  let total = 1
  for (const c of Array.isArray(raw.children) ? raw.children : []) total += countRawTreeNodes(c)
  return total
}

function truncateTreeByBfs(root, maxNodes) {
  const kept = new Set([root])
  const queue = [root]
  while (queue.length > 0 && kept.size < maxNodes) {
    const cur = queue.shift()
    const sortedKids = [...cur.children].sort((a, b) => (
      (Number(a.isFile) - Number(b.isFile))
      || (b.fileCount - a.fileCount)
      || a.id.localeCompare(b.id)
    ))
    for (const kid of sortedKids) {
      if (kept.size >= maxNodes) break
      kept.add(kid)
      queue.push(kid)
    }
  }
  const prune = (n) => {
    n.children = n.children.filter((c) => kept.has(c))
    for (const c of n.children) prune(c)
  }
  prune(root)
}

/** `tree` 轮廓紧排 + BFS 权重裁剪 + `>= 3` 叶子纵向堆叠布局。 */
export function layoutTreeDiagram(evidence, {
  nodeH = 40, leafH = 34, levelGapY = 54, nodeGapX = 24, leafGapY = 10, spineInset = 18, pad = 36,
  maxNodes = MAX_TREE_LAYOUT_NODES, hasDiff = false, repoName = '',
} = {}) {
  const diffReserve = hasDiff ? 56 : 0
  const rootRaw = evidence?.root
  if (!rootRaw || typeof rootRaw !== 'object') {
    return {
      id: 'tree', kind: 'tree', active: false, width: 420, height: 260, boxes: [], nodes: [], edges: [], labels: [], groups: [],
      meta: { stackedLeafGroups: 0, totalNodes: 0, truncated: false, totalBeforeTruncate: 0, keptCount: 0 },
    }
  }
  const totalBeforeTruncate = countRawTreeNodes(rootRaw)

  let seq = 0
  let stackedLeafGroups = 0
  const buildInternal = (raw, depth, parentId) => {
    const id = String(raw.path || raw.name || `node-${seq += 1}`).trim() || `node-${seq += 1}`
    const label = depth === 0 && repoName ? repoName : String(raw.name || raw.path || id).trim()
    const children = (Array.isArray(raw.children) ? raw.children : []).map((c) => buildInternal(c, depth + 1, id))
    const isLeaf = children.length === 0
    const fileCount = Number(raw.fileCount) || (isLeaf ? 1 : 0)
    const { w, h, titleLines } = measureTreeNodeBox(label, fileCount, isLeaf ? leafH : nodeH, diffReserve)
    return {
      id, parentId, label, shortLabel: label, titleLines, path: String(raw.path ?? ''),
      isFile: Boolean(raw.isFile), isSummary: Boolean(raw.isSummary), fileCount,
      depth, w, h, children, isStackedLeaf: false, x: 0, y: 0,
    }
  }
  const root = buildInternal(rootRaw, 0, null)
  const cap = Math.max(1, Number(maxNodes) || MAX_TREE_LAYOUT_NODES)
  if (totalBeforeTruncate > cap) truncateTreeByBfs(root, cap)

  const shiftSubtree = (sub, dx, dy) => {
    sub.x = roundCoord(sub.x + dx)
    sub.y = roundCoord(sub.y + dy)
    for (const c of sub.children) shiftSubtree(c, dx, dy)
  }

  const packSubtree = (node) => {
    const leafKids = node.children.filter((c) => c.children.length === 0)
    const branchKids = node.children.filter((c) => c.children.length > 0)
    const stackLeaves = leafKids.length >= LEAF_STACK_THRESHOLD
    if (stackLeaves) stackedLeafGroups += 1
    if (node.children.length === 0) {
      node.x = 0
      node.y = 0
      return { width: node.w, height: node.h, leftContour: [0], rightContour: [node.w] }
    }

    const childBlocks = []
    const childTopY = node.h + levelGapY
    if (stackLeaves) {
      const colW = Math.max(...leafKids.map((c) => c.w))
      let curY = childTopY
      for (const lf of leafKids) {
        lf.isStackedLeaf = true
        lf.w = colW
        lf.x = spineInset
        lf.y = curY
        curY += lf.h + leafGapY
      }
      const stackH = curY - leafGapY
      const span = Math.max(1, Math.ceil((stackH - childTopY) / (nodeH + levelGapY)))
      childBlocks.push({
        kind: 'leaf-stack', leaves: leafKids, spineX: 0, maxY: stackH,
        leftContour: Array.from({ length: span + 1 }, () => 0),
        rightContour: Array.from({ length: span + 1 }, () => spineInset + colW),
      })
    }

    for (const kid of stackLeaves ? branchKids : node.children) {
      const m = packSubtree(kid)
      shiftSubtree(kid, 0, childTopY)
      childBlocks.push({ kind: 'subtree', node: kid, maxY: childTopY + m.height, leftContour: m.leftContour, rightContour: m.rightContour })
    }

    const mergedLeft = [...childBlocks[0].leftContour]
    const mergedRight = [...childBlocks[0].rightContour]
    let totalMaxY = childBlocks[0].maxY
    for (let i = 1; i < childBlocks.length; i += 1) {
      const blk = childBlocks[i]
      const sharedDepth = Math.min(mergedRight.length, blk.leftContour.length)
      let shift = 0
      for (let d = 0; d < sharedDepth; d += 1) shift = Math.max(shift, mergedRight[d] + nodeGapX - blk.leftContour[d])
      shift = roundCoord(shift)
      if (blk.kind === 'leaf-stack') {
        blk.spineX = roundCoord(blk.spineX + shift)
        for (const lf of blk.leaves) lf.x = roundCoord(lf.x + shift)
      } else {
        shiftSubtree(blk.node, shift, 0)
      }
      for (let d = 0; d < blk.rightContour.length; d += 1) {
        const rVal = roundCoord(blk.rightContour[d] + shift)
        const lVal = roundCoord(blk.leftContour[d] + shift)
        if (d < mergedRight.length) {
          mergedRight[d] = Math.max(mergedRight[d], rVal)
          mergedLeft[d] = Math.min(mergedLeft[d], lVal)
        } else {
          mergedRight.push(rVal)
          mergedLeft.push(lVal)
        }
      }
      if (blk.maxY > totalMaxY) totalMaxY = blk.maxY
    }

    const cLeft = Math.min(...mergedLeft)
    const cRight = Math.max(...mergedRight)
    const rootX = roundCoord(cLeft + ((cRight - cLeft) - node.w) / 2)
    const normShift = rootX < 0 ? roundCoord(-rootX) : 0
    node.x = roundCoord(rootX + normShift)
    node.y = 0
    if (normShift > 0) {
      for (const blk of childBlocks) {
        if (blk.kind === 'leaf-stack') {
          blk.spineX = roundCoord(blk.spineX + normShift)
          for (const lf of blk.leaves) lf.x = roundCoord(lf.x + normShift)
        } else {
          shiftSubtree(blk.node, normShift, 0)
        }
      }
    }
    const finalLeft = [node.x, ...mergedLeft.map((v) => roundCoord(v + normShift))]
    const finalRight = [roundCoord(node.x + node.w), ...mergedRight.map((v) => roundCoord(v + normShift))]
    return { width: Math.max(...finalRight), height: totalMaxY, leftContour: finalLeft, rightContour: finalRight }
  }

  packSubtree(root)
  shiftSubtree(root, pad, pad)

  const nodes = []
  const edges = []
  const collect = (n) => {
    const cx = roundCoord(n.x + n.w / 2)
    const cy = roundCoord(n.y + n.h / 2)
    nodes.push({
      id: n.id, parentId: n.parentId, label: n.label, shortLabel: n.shortLabel, titleLines: n.titleLines,
      path: n.path, isFile: n.isFile, isSummary: n.isSummary, isStackedLeaf: n.isStackedLeaf,
      fileCount: n.fileCount, depth: n.depth, x: n.x, y: n.y, w: n.w, h: n.h, cx, cy,
    })
    const barY = roundCoord(n.y + n.h + Math.min(22, levelGapY / 2))
    const pBottom = { x: cx, y: roundCoord(n.y + n.h) }
    for (const c of n.children) {
      const pts = c.isStackedLeaf
        ? normalizeOrthogonalPoints([
            pBottom,
            { x: pBottom.x, y: barY },
            { x: roundCoord(c.x - spineInset + 4), y: barY },
            { x: roundCoord(c.x - spineInset + 4), y: roundCoord(c.y + c.h / 2) },
            { x: c.x, y: roundCoord(c.y + c.h / 2) },
          ])
        : normalizeOrthogonalPoints([
            pBottom,
            { x: pBottom.x, y: barY },
            { x: roundCoord(c.x + c.w / 2), y: barY },
            { x: roundCoord(c.x + c.w / 2), y: c.y },
          ])
      edges.push({ id: `${n.id}->${c.id}`, fromId: n.id, toId: c.id, points: pts, pathD: roundedOrthogonalPath(pts, 8) })
      collect(c)
    }
  }
  collect(root)

  const dims = expandVisualBounds(nodes, edges, [], pad)
  return {
    id: 'tree', kind: 'tree', active: nodes.length > 0, width: dims.width, height: dims.height,
    boxes: nodes, nodes, edges, labels: [], groups: [],
    meta: { stackedLeafGroups, totalNodes: nodes.length, truncated: totalBeforeTruncate > nodes.length || Boolean(evidence.truncated), totalBeforeTruncate, keptCount: nodes.length },
  }
}

function decorateErdFieldTag(rawField, fkSet) {
  const s = String(rawField ?? '').trim()
  const col = (s.split(':')[0] || s).trim().toLowerCase()
  if (col === 'id' || /\b(?:primary|@id)\b/i.test(s)) return `[PK] ${s}`
  if (fkSet.has(col) || /_id$|^.+id$/i.test(col) && col !== 'id' && fkSet.has(col.replace(/_?id$/i, ''))) return `[FK] ${s}`
  return s
}

/** `erd` 实体关系卡盒分层布局 + Kahn 回边标记 + `placeEdgeLabels` 防压盖定位。 */
export function layoutErdDiagram(evidence, {
  cardW = 232, headerH = 38, rowH = 22, cardPadBottom = 12, gapX = 74, gapY = 74, pad = 40,
  maxNodes = MAX_ERD_LAYOUT_NODES, maxCols = 6, hasDiff = false,
} = {}) {
  const diffReserve = hasDiff ? 56 : 0
  const entities = Array.isArray(evidence?.entities) ? evidence.entities : []
  const relations = Array.isArray(evidence?.relations) ? evidence.relations : []
  if (entities.length === 0) {
    return {
      id: 'erd', kind: 'erd', active: false, width: 420, height: 260, boxes: [], nodes: [], edges: [], labels: [], groups: [],
      meta: { entityCount: 0, relationCount: 0, truncated: false, totalBeforeTruncate: 0, keptCount: 0 },
    }
  }

  const fkByEntity = new Map()
  for (const r of relations) {
    if (!r?.from) continue
    if (!fkByEntity.has(r.from)) fkByEntity.set(r.from, new Set())
    if (r.label) fkByEntity.get(r.from).add(String(r.label).trim().toLowerCase())
  }

  const entMap = new Map()
  for (const e of entities) {
    const name = String(e?.name || '').trim()
    if (!name) continue
    const fkSet = fkByEntity.get(name) || new Set()
    const rawFields = Array.isArray(e.fields) ? e.fields.map(String) : []
    const taggedFields = rawFields.map((f) => decorateErdFieldTag(f, fkSet))
    const totalFieldCount = Number.isFinite(Number(e.totalFieldCount))
      ? Math.max(rawFields.length, Math.floor(Number(e.totalFieldCount)))
      : rawFields.length
    const visFields = taggedFields.slice(0, 12)
    const maxFieldPx = visFields.reduce((mx, f) => Math.max(mx, measureTextPx(f, 10.5, { mono: true })), 0)
    const namePx = measureTextPx(name, 13, { bold: true }) + 38 + diffReserve
    const w = Math.ceil(Math.max(cardW, Math.min(360, Math.max(namePx, maxFieldPx + 28))))
    const titleLines = wrapVisualText(name, w - 34 - diffReserve, { fontSize: 13, bold: true })
    const wrappedFields = visFields.flatMap((f) => wrapVisualText(f, w - 26, { fontSize: 10.5, mono: true }))
    entMap.set(name, { id: name, label: name, shortLabel: name, titleLines, wrappedFields, w, source: String(e.source || ''), fields: taggedFields, totalFieldCount })
  }

  const totalBeforeTruncate = entMap.size
  const cap = Math.max(1, Number(maxNodes) || MAX_ERD_LAYOUT_NODES)
  let ids = [...entMap.keys()].sort()
  if (ids.length > cap) {
    const deg = new Map(ids.map((id) => [id, 0]))
    for (const r of relations) {
      if (entMap.has(r.from) && entMap.has(r.to) && r.from !== r.to) {
        deg.set(r.from, (deg.get(r.from) || 0) + 1)
        deg.set(r.to, (deg.get(r.to) || 0) + 1)
      }
    }
    ids = [...ids]
      .sort((a, b) => (((deg.get(b) || 0) * 10 + (entMap.get(b)?.fields.length || 0)) - ((deg.get(a) || 0) * 10 + (entMap.get(a)?.fields.length || 0))) || a.localeCompare(b))
      .slice(0, cap).sort()
  }

  const keptSet = new Set(ids)
  const keptRelations = relations.filter((r) => keptSet.has(r.from) && keptSet.has(r.to) && r.from !== r.to)
  const { rank, backEdgeKeys } = kahnTopoSortWithBackEdges(ids, keptRelations.map((r) => [r.to, r.from]), (a, b) => a.localeCompare(b))
  const byTier = new Map()
  for (const id of ids) {
    const t = rank.get(id) || 0
    if (!byTier.has(t)) byTier.set(t, [])
    byTier.get(t).push(entMap.get(id))
  }

  const nodes = []
  const boxMap = new Map()
  let curY = pad
  for (const t of [...byTier.keys()].sort((a, b) => a - b)) {
    const rowItems = byTier.get(t).sort((a, b) => a.id.localeCompare(b.id))
    for (let offset = 0; offset < rowItems.length; offset += maxCols) {
      const slice = rowItems.slice(offset, offset + maxCols)
      let maxH = 0
      let curX = pad
      slice.forEach((ent) => {
        const visibleFields = ent.fields.slice(0, 12)
        const extraFieldCount = Math.max(0, ent.totalFieldCount - visibleFields.length)
        const fldLineCount = Math.max(1, (ent.wrappedFields?.length || visibleFields.length) + (extraFieldCount > 0 ? 1 : 0))
        const headH = Math.max(headerH, 20 + Math.max(1, ent.titleLines?.length || 1) * 18)
        const h = headH + fldLineCount * rowH + cardPadBottom
        const w = ent.w || cardW
        const node = { ...ent, visibleFields, extraFieldCount, headH, tier: t, x: curX, y: curY, w, h, cx: roundCoord(curX + w / 2), cy: roundCoord(curY + h / 2) }
        nodes.push(node)
        boxMap.set(node.id, node)
        curX += w + gapX
        if (h > maxH) maxH = h
      })
      curY += maxH + gapY
    }
  }

  const rawEdges = keptRelations.filter((r) => boxMap.has(r.from) && boxMap.has(r.to) && r.from !== r.to).map((r, idx) => {
    const hasMany = entMap.get(r.to)?.fields?.some((f) => f.includes('[]')) || r.cardinality === '1:N'
    const card = r.cardinality === '1:1' ? '1:1' : (hasMany || r.label ? '1:N' : '1:1')
    const baseLbl = String(r.label || 'fk').trim()
    return {
      id: `erd:${r.from}->${r.to}:${idx}`, fromId: r.from, toId: r.to,
      label: baseLbl ? `${baseLbl} (${card})` : card, cardinality: card,
      isBackEdge: backEdgeKeys.has(`${r.to}->${r.from}`),
    }
  })
  const { edges } = routeEdgesOrthogonal(rawEdges, boxMap, nodes, { clearance: 14, pad: 16 })
  let dims = expandVisualBounds(nodes, edges, [], pad)
  const { edgeLabelsDeferred } = placeEdgeLabels(edges, nodes, { canvasW: dims.width, canvasH: dims.height })
  dims = expandVisualBounds(nodes, edges, [], pad)
  const labels = collectPlacedEdgeLabels(edges)
  return {
    id: 'erd', kind: 'erd', active: nodes.length > 0, width: dims.width, height: dims.height,
    boxes: nodes, nodes, edges, labels, groups: [], edgeLabelsDeferred,
    meta: { entityCount: nodes.length, relationCount: edges.length, truncated: totalBeforeTruncate > nodes.length, totalBeforeTruncate, keptCount: nodes.length },
  }
}

/** `class` 拓扑分层 + 半列交错布局：保留 `kind: class|interface|trait|struct` 与 `extends`/`implements`/`embeds` 线型区分。 */
export function layoutClassDiagram(evidence, {
  cardW = 208, cardH = 68, gapX = 64, gapY = 76, pad = 44, maxNodes = MAX_CLASS_NODES, hasDiff = false, locale = 'zh-CN',
} = {}) {
  const isEn = locale === 'en'
  const diffReserve = hasDiff ? 56 : 0
  const rawEdges = Array.isArray(evidence?.edges) ? evidence.edges : []
  const kindByName = new Map()
  const sourceByClass = new Map()
  const nameSet = new Set(Array.isArray(evidence?.classes) ? evidence.classes : [])
  for (const nd of Array.isArray(evidence?.nodes) ? evidence.nodes : []) {
    if (!nd?.id) continue
    nameSet.add(nd.id)
    if (nd.kind) kindByName.set(nd.id, String(nd.kind))
    if (nd.file) sourceByClass.set(nd.id, String(nd.file))
  }
  for (const e of rawEdges) {
    if (e?.from) { nameSet.add(e.from); if (e.file && !sourceByClass.has(e.from)) sourceByClass.set(e.from, String(e.file)) }
    if (e?.to) {
      nameSet.add(e.to)
      if (!kindByName.has(e.to) && e.kind === 'implements') kindByName.set(e.to, 'interface')
      if (e.file && !sourceByClass.has(e.to)) sourceByClass.set(e.to, String(e.file))
    }
  }
  let ids = [...nameSet].sort()
  const totalBeforeTruncate = ids.length
  if (ids.length === 0) {
    return {
      id: 'class', kind: 'class', active: false, width: 420, height: 260, boxes: [], nodes: [], edges: [], labels: [], groups: [],
      meta: { halfColStaggered: false, truncated: false, totalBeforeTruncate: 0, keptCount: 0 },
    }
  }
  const cap = Math.max(1, Number(maxNodes) || MAX_CLASS_NODES)
  if (ids.length > cap) {
    const deg = new Map(ids.map((id) => [id, 0]))
    for (const e of rawEdges) {
      if (e?.from && e?.to && e.from !== e.to) {
        if (deg.has(e.from)) deg.set(e.from, deg.get(e.from) + 1)
        if (deg.has(e.to)) deg.set(e.to, deg.get(e.to) + 1)
      }
    }
    ids = [...ids].sort((a, b) => ((deg.get(b) || 0) - (deg.get(a) || 0)) || a.localeCompare(b)).slice(0, cap).sort()
  }
  const keptSet = new Set(ids)
  const keptEdges = rawEdges.filter((e) => e?.from && e?.to && keptSet.has(e.from) && keptSet.has(e.to) && e.from !== e.to)
  const { rank, backEdgeKeys } = kahnTopoSortWithBackEdges(ids, keptEdges.map((e) => [e.to, e.from]), (a, b) => a.localeCompare(b))

  const byLayer = new Map()
  for (const id of ids) {
    const r = rank.get(id) || 0
    if (!byLayer.has(r)) byLayer.set(r, [])
    byLayer.get(r).push(id)
  }

  const maxNamePx = ids.reduce((mx, cls) => Math.max(mx, measureTextPx(cls, 13, { bold: true })), 0)
  const effCardW = Math.ceil(Math.max(cardW, Math.min(340, maxNamePx + 44 + diffReserve)))
  const layers = [...byLayer.keys()].sort((a, b) => a - b)
  const halfStep = roundCoord((effCardW + gapX) / 2)
  const maxCols = 5
  const nodes = []
  const boxMap = new Map()
  let halfColStaggered = false
  let curY = pad
  for (const layer of layers) {
    const group = byLayer.get(layer).sort()
    const isOdd = layer % 2 === 1
    if (isOdd && group.length > 0) halfColStaggered = true
    const rowCount = Math.max(1, Math.ceil(group.length / maxCols))
    const subRowHeights = Array.from({ length: rowCount }, () => cardH)
    const plans = group.map((cls, idx) => {
      const subRow = Math.floor(idx / maxCols)
      const titleLines = wrapVisualText(cls, effCardW - 34 - diffReserve, { fontSize: 13, bold: true })
      const nh = Math.max(cardH, titleLines.length * 18 + 34)
      if (nh > subRowHeights[subRow]) subRowHeights[subRow] = nh
      return { cls, subRow, subCol: idx % maxCols, titleLines }
    })
    const subRowYs = []
    let rY = curY
    for (let r = 0; r < rowCount; r += 1) { subRowYs[r] = rY; rY += subRowHeights[r] + gapY }
    plans.forEach(({ cls, subRow, subCol, titleLines }) => {
      const rowOffsetX = pad + ((isOdd && subRow % 2 === 0) ? halfStep : 0)
      const x = roundCoord(rowOffsetX + subCol * (effCardW + gapX))
      const y = roundCoord(subRowYs[subRow])
      const nh = subRowHeights[subRow]
      const src = sourceByClass.get(cls) || ''
      const kind = kindByName.get(cls) || 'class'
      const node = {
        id: cls, label: cls, shortLabel: cls, titleLines, kind,
        ...(src ? { source: src } : {}),
        layer, staggered: isOdd, x, y, w: effCardW, h: nh, cx: roundCoord(x + effCardW / 2), cy: roundCoord(y + nh / 2),
      }
      nodes.push(node)
      boxMap.set(cls, node)
    })
    curY = roundCoord(rY)
  }

  const styleMap = {
    extends: { lineStyle: 'solid', marker: 'hollow-triangle', label: isEn ? 'extends' : '继承' },
    implements: { lineStyle: 'dashed', marker: 'hollow-triangle', label: isEn ? 'implements' : '实现' },
    embeds: { lineStyle: 'dotted', marker: 'hollow-diamond', label: isEn ? 'embeds' : '组合' },
  }
  const edgeInputs = keptEdges.filter((e) => boxMap.has(e.from) && boxMap.has(e.to) && e.from !== e.to).map((e, idx) => {
    const kind = String(e.kind || 'extends')
    const st = styleMap[kind] || styleMap.extends
    return {
      id: `cls:${e.from}->${e.to}:${kind}:${idx}`, fromId: e.from, toId: e.to, kind,
      label: st.label, lineStyle: st.lineStyle, marker: st.marker, outSide: 'top', inSide: 'bottom',
      isBackEdge: backEdgeKeys.has(`${e.to}->${e.from}`),
    }
  })
  const { edges } = routeEdgesOrthogonal(edgeInputs, boxMap, nodes, { clearance: 14, pad: 16 })
  let dims = expandVisualBounds(nodes, edges, [], pad)
  const { edgeLabelsDeferred } = placeEdgeLabels(edges, nodes, { canvasW: dims.width, canvasH: dims.height })
  dims = expandVisualBounds(nodes, edges, [], pad)
  const labels = collectPlacedEdgeLabels(edges)
  return {
    id: 'class', kind: 'class', active: nodes.length > 0, width: dims.width, height: dims.height,
    boxes: nodes, nodes, edges, labels, groups: [], edgeLabelsDeferred,
    meta: { halfColStaggered, layerCount: layers.length, truncated: totalBeforeTruncate > nodes.length, totalBeforeTruncate, keptCount: nodes.length },
  }
}

function layoutSingleSequenceChain(chain, {
  headW = 168, headH = 46, colGap = 64, firstMsgGap = 52, rowH = 58, selfLoopW = 48, selfLoopH = 24, pad = 36, hasDiff = false,
} = {}) {
  const diffReserve = hasDiff ? 56 : 0
  const steps = Array.isArray(chain?.steps) ? chain.steps : []
  const partOrder = []
  const seen = new Set()
  const addPart = (p) => { const id = String(p || '').trim(); if (id && !seen.has(id)) { seen.add(id); partOrder.push(id) } }
  for (const p of Array.isArray(chain?.participants) ? chain.participants : []) addPart(p)
  for (const s of steps) { addPart(s?.from); addPart(s?.to) }
  if (partOrder.length === 0) {
    return { id: chain?.id || 'seq-1', label: chain?.label || '', entry: chain?.entry || '', width: 420, height: 260, nodes: [], edges: [], lifelines: [], messages: [], labels: [] }
  }

  const maxMsgPx = steps.reduce((mx, s) => Math.max(mx, measureTextPx(String(s?.label || ''), 10.5)), 0)
  const effColGap = Math.max(colGap, Math.min(148, Math.ceil(maxMsgPx * 0.45)))
  const partPlans = partOrder.map((pid) => {
    const shortName = pid.includes('/') ? pid.split('/').pop() : pid
    const w = Math.ceil(Math.max(headW, Math.min(280, measureTextPx(shortName, 12, { bold: true }) + 34 + diffReserve)))
    const titleLines = wrapVisualText(shortName, w - 34 - diffReserve, { fontSize: 12, bold: true })
    const h = Math.max(headH, titleLines.length * 16 + 22)
    return { pid, shortName, w, h, titleLines }
  })
  const effHeadH = Math.max(headH, ...partPlans.map((p) => p.h))
  const nodes = []
  const partMap = new Map()
  let curX = pad
  partPlans.forEach(({ pid, shortName, w, titleLines }, idx) => {
    const x = roundCoord(curX)
    const y = pad
    const isFilePath = /[/.]/.test(pid) && !/\s/.test(pid)
    const box = {
      id: pid, label: pid, shortLabel: shortName, titleLines,
      ...(isFilePath ? { source: pid } : {}),
      index: idx, x, y, w, h: effHeadH, cx: roundCoord(x + w / 2), cy: roundCoord(y + effHeadH / 2),
    }
    nodes.push(box)
    partMap.set(pid, box)
    curX += w + effColGap
  })

  const messages = []
  const edges = []
  const labels = []
  let curY = pad + effHeadH + firstMsgGap
  steps.forEach((s, idx) => {
    const src = partMap.get(s.from)
    const dst = partMap.get(s.to)
    if (!src || !dst) return
    const isSelfCall = src.id === dst.id
    const y = roundCoord(curY)
    const syms = Array.isArray(s.symbols) ? s.symbols : []
    const label = String(s.label || (syms.length > 0 ? `${syms.slice(0, 2).join(', ')}()` : (s.action || `hop ${s.hop ?? idx + 1}`))).trim()
    const pts = isSelfCall
      ? normalizeOrthogonalPoints([{ x: src.cx, y }, { x: roundCoord(src.cx + selfLoopW), y }, { x: roundCoord(src.cx + selfLoopW), y: roundCoord(y + selfLoopH) }, { x: src.cx, y: roundCoord(y + selfLoopH) }])
      : normalizeOrthogonalPoints([{ x: src.cx, y }, { x: dst.cx, y }])
    const labelX = isSelfCall ? roundCoord(src.cx + selfLoopW + 6) : roundCoord((src.cx + dst.cx) / 2)
    const labelY = isSelfCall ? roundCoord(y + selfLoopH / 2) : roundCoord(y - 12)
    const pw = Math.max(42, Math.min(180, Math.ceil(measureTextPx(label, 10.5)) + 16))
    const labelBox = { x: roundCoord(labelX - pw / 2), y: roundCoord(labelY - 9), w: pw, h: 18 }
    curY += isSelfCall ? (rowH + selfLoopH) : rowH
    const edgeId = `seq:${idx + 1}:${src.id}->${dst.id}`
    const pathD = roundedOrthogonalPath(pts, 6)
    const msg = { id: edgeId, hop: s.hop ?? idx + 1, fromId: src.id, toId: dst.id, label, symbols: syms, y, isSelfCall, labelX, labelY, labelBox, points: pts, pathD }
    messages.push(msg)
    edges.push({ id: edgeId, fromId: src.id, toId: dst.id, label, symbols: syms, isSelfCall, labelX, labelY, labelBox, points: pts, pathD })
    labels.push({ id: `lbl:${edgeId}`, edgeId, text: label, ...labelBox })
  })

  const lifelineBottomY = roundCoord(Math.max(pad + effHeadH + 80, curY + 14))
  const lifelines = nodes.map((n) => ({ participantId: n.id, x: n.cx, y1: roundCoord(n.y + n.h), y2: lifelineBottomY }))
  const dims = expandVisualBounds(nodes, edges, [], pad)
  return {
    id: chain?.id || 'seq-1', label: chain?.label || nodes[0]?.shortLabel || 'Primary', entry: chain?.entry || nodes[0]?.id || '',
    width: dims.width, height: Math.max(dims.height, roundCoord(lifelineBottomY + pad)),
    nodes, edges, lifelines, messages, labels,
  }
}

/** `sequence` 多入口链 + 真实导入符号消息箭头布局（支持 Studio 切换多条入口链）。 */
export function layoutSequenceDiagram(evidence, opts = {}) {
  const rawChains = Array.isArray(evidence?.chains) && evidence.chains.length > 0
    ? evidence.chains.slice(0, 5)
    : (Array.isArray(evidence?.steps) && evidence.steps.length > 0
        ? [{ id: 'seq-1', label: 'Primary', entry: evidence.participants?.[0] || '', participants: evidence.participants || [], steps: evidence.steps }]
        : [])
  if (rawChains.length === 0) {
    return {
      id: 'sequence', kind: 'sequence', active: false, width: 420, height: 260,
      boxes: [], nodes: [], edges: [], labels: [], lifelines: [], messages: [], chains: [], groups: [],
      meta: { participantCount: 0, messageCount: 0, chainCount: 0 },
    }
  }
  const laidChains = rawChains.map((ch) => layoutSingleSequenceChain(ch, opts))
  const primary = laidChains[0]
  return {
    id: 'sequence', kind: 'sequence', active: primary.nodes.length > 0,
    width: primary.width, height: primary.height,
    boxes: primary.nodes, nodes: primary.nodes, edges: primary.edges, labels: primary.labels,
    lifelines: primary.lifelines, messages: primary.messages, chains: laidChains, groups: [],
    meta: { participantCount: primary.nodes.length, messageCount: primary.messages.length, chainCount: laidChains.length },
  }
}
