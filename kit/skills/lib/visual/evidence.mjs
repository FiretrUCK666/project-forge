/**
 * visual/evidence.mjs —— 3 层证据门控的 10 镜头跨语言静态与实测证据抽取注册表。
 *
 * Tier 1（常驻）：`architecture`、`workflow`、`tree`
 * Tier 2（证据自动激活）：`erd`、`class`、`sequence`、`lifecycle`、`dataflow`、`timeline`
 * Tier 3（实测耗时激活）：`waterfall`
 *
 * 配备确定性大仓预算（`maxFiles` / `maxBytes` / `maxMs`）与基于 `state-paths.mjs:resolveVisualCacheDir`
 * 的仓外增量缓存（`blobSha + extractorVer`），严守零第三方依赖与 `checkPlatformLock`。
 */

import { mkdirSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

import { readFeatureMapSafe } from '../feature-map.mjs'
import { posixPath, readJsonSafe, readTextSafe, writeJsonAtomic } from '../git-core.mjs'
import { readGitIndexEntriesFast, readHeadFast, resolveCommonGitDir, resolveGitDirFast } from '../git-fast.mjs'
import { resolveVisualCacheDir } from '../state-paths.mjs'
import { MAX_ANALYZE_FILE_BYTES, analyzeRepoStatic, analyzeRepoStaticSync } from '../static-analyzer.mjs'
import { buildGitHistoryArgs, gitExecSyncSafe, parseMainlineOutput, parseTagOutput } from '../static-analyzer-git.mjs'
import { isTestOrFixtureFile } from '../static-gates-comment-hygiene.mjs'
import { isNonRuntimeArtifactPath } from '../tool-owned.mjs'
import {
  extractClassEvidence,
  extractDataflowEvidence,
  extractFileClassEvidence,
  extractFileStateMachineDefs,
  extractLifecycleEvidence,
  extractSequenceEvidence,
} from './evidence-code.mjs'
import { extractErdEvidence, extractFileErdEvidence } from './evidence-erd.mjs'
import {
  buildFeatureDependencyEdges,
  buildFileCycleIndex,
  classifyFeatureRole,
  extractModuleStem,
  formatImportEdgeLabel,
  resolveDomainTitle,
} from './semantics.mjs'

export const VISUAL_EXTRACTOR_VERSION = 'v2.1'
export const DEFAULT_EVIDENCE_BUDGET = Object.freeze({
  maxFiles: 1500, maxBytes: 24 * 1024 * 1024, maxMs: 3000, maxArchNodes: 80, maxTreeNodes: 120, timelineCommits: 400,
})
export const DIAGRAM_TIERS = Object.freeze({
  tier1: Object.freeze(['architecture', 'workflow', 'tree']),
  tier2: Object.freeze(['erd', 'class', 'sequence', 'lifecycle', 'dataflow', 'timeline']),
  tier3: Object.freeze(['waterfall']),
})
export const ALL_DIAGRAM_IDS = Object.freeze([...DIAGRAM_TIERS.tier1, ...DIAGRAM_TIERS.tier2, ...DIAGRAM_TIERS.tier3])
export const DIAGRAM_TITLES = Object.freeze({
  architecture: '架构全景', workflow: '主流程', tree: '目录树', erd: '数据实体 (ERD)', class: '类型继承关系',
  sequence: '调用时序链', lifecycle: '状态生命周期', dataflow: 'CI 与构建流水线', timeline: '演进时间线', waterfall: '实测耗时瀑布',
})
export const DIAGRAM_TITLES_EN = Object.freeze({
  architecture: 'Architecture', workflow: 'Workflow', tree: 'Directory Tree', erd: 'Entity Relations (ERD)', class: 'Class & Types',
  sequence: 'Call Sequence', lifecycle: 'State Lifecycle', dataflow: 'CI & Build Pipeline', timeline: 'Evolution Timeline', waterfall: 'Telemetry Waterfall',
})

const STORYBOOK_FILE_RE = /\.(?:stories|story)\.[^/]+$/i
const CHANGELOG_FILE_RE = /^(?:changelog|changes|history|releases)\.md$/i
const CHANGELOG_SKIP_HEADING_RE = /^(?:unreleased|changelog|change\s*log|history|releases?)$/i
const CHANGELOG_VERSION_RE = /^v?\d+\.\d+(?:\.\d+)?(?:[-+][A-Za-z0-9._-]+)?$/i
const ENV_SECRET_FILE_RE = /(?:^|\/)\.env(?:\.[^/]+)?$/i

/** 单源判断路径是否属于测试、夹具或非运行时产物。 */
export function isEvidenceTestFixturePath(rel) {
  const p = posixPath(String(rel || '')).replace(/^\.\//, '')
  return isTestOrFixtureFile(p) || STORYBOOK_FILE_RE.test(p)
    || /(?:^|\/)fixtures[^/]*(?:\/|$)/i.test(p) || isNonRuntimeArtifactPath(p)
}

function createEvidenceCacheSession(repoRoot, cacheRoot, useCache, budget) {
  const cacheDir = resolveVisualCacheDir(cacheRoot || repoRoot)
  const cachePath = join(cacheDir, 'evidence-cache-v2.json')
  const prevRaw = useCache ? readJsonSafe(cachePath, 16 * 1024 * 1024) : null
  const prevFiles = prevRaw?.extractorVer === VISUAL_EXTRACTOR_VERSION && prevRaw.files && typeof prevRaw.files === 'object' ? prevRaw.files : {}
  const nextFiles = { ...prevFiles }
  const blobShas = readGitIndexEntriesFast(repoRoot) || new Map()
  const startMs = Date.now()
  let scannedFiles = 0
  let scannedBytes = 0
  let truncated = false
  let dirty = false
  const textMemo = new Map()

  const readFileEntry = (rel) => {
    const norm = posixPath(String(rel || '')).replace(/^\.\//, '')
    if (!norm || ENV_SECRET_FILE_RE.test(norm)) return null
    if (textMemo.has(norm)) return textMemo.get(norm)
    const abs = join(repoRoot, norm)
    let st
    try { st = statSync(abs) } catch { return null }
    if (!st.isFile() || st.size > MAX_ANALYZE_FILE_BYTES) return null

    const blobSha = blobShas.get(norm) || null
    const cached = prevFiles[norm]
    if (cached && cached.size === st.size && cached.mtimeMs === st.mtimeMs && (blobSha ? cached.blobSha === blobSha : !cached.blobSha)) {
      const entry = {
        cached: true, erd: cached.erd ?? null, classInfo: cached.classInfo ?? null, lifecycleDefs: cached.lifecycleDefs ?? [],
        get text() { return readTextSafe(abs, MAX_ANALYZE_FILE_BYTES) ?? '' },
      }
      textMemo.set(norm, entry)
      return entry
    }
    if (scannedFiles >= budget.maxFiles || scannedBytes + st.size > budget.maxBytes || (Date.now() - startMs) > budget.maxMs) {
      truncated = true
      return null
    }
    const text = readTextSafe(abs, MAX_ANALYZE_FILE_BYTES)
    if (text === undefined) return null
    scannedFiles += 1
    scannedBytes += st.size
    const erd = extractFileErdEvidence(norm, text)
    const classInfo = extractFileClassEvidence(norm, text)
    const lifecycleDefs = extractFileStateMachineDefs(norm, text)
    nextFiles[norm] = { blobSha, size: st.size, mtimeMs: st.mtimeMs, erd, classInfo, lifecycleDefs }
    dirty = true
    const entry = { cached: false, text, erd, classInfo, lifecycleDefs }
    textMemo.set(norm, entry)
    return entry
  }

  const flush = (timelineMeta = null) => {
    if (!useCache || (!dirty && !timelineMeta && prevRaw?.extractorVer === VISUAL_EXTRACTOR_VERSION)) return
    try {
      mkdirSync(cacheDir, { recursive: true })
      writeJsonAtomic(cachePath, {
        extractorVer: VISUAL_EXTRACTOR_VERSION, updatedAt: new Date().toISOString(),
        timeline: timelineMeta ?? prevRaw?.timeline ?? null, files: nextFiles,
      })
    } catch { /* non-fatal cache write */ }
  }

  const getStats = (totalFiles) => ({ truncated, scannedFiles, totalFiles, scannedBytes, elapsedMs: Date.now() - startMs, cachePath })
  return { readFileEntry, flush, getStats, prevTimeline: prevRaw?.timeline ?? null }
}

function finalizeArchDiagram(scoredNodes, allEdges, { maxNodes, source, synthesized, domById = null }) {
  const totalNodes = scoredNodes.length
  const truncated = totalNodes > maxNodes
  const kept = truncated
    ? [...scoredNodes].sort((a, b) => b.importance - a.importance || a.id.localeCompare(b.id)).slice(0, maxNodes)
    : scoredNodes
  const keptSet = new Set(kept.map((n) => n.id))
  const edges = truncated ? allEdges.filter((e) => keptSet.has(e.from) && keptSet.has(e.to)) : allEdges
  const domainIds = [...new Set(kept.map((n) => n.domain))]
  if (!domById) domainIds.sort()
  const domains = domainIds.map((id) => {
    const title = domById ? resolveDomainTitle(domById.get(id), id) : id
    return { id, name: title, title, count: kept.filter((n) => n.domain === id).length }
  })
  return {
    id: 'architecture', tier: 1, empty: kept.length === 0,
    source: kept.length > 0 ? source : 'empty', synthesized: kept.length > 0 && synthesized,
    domains, nodes: kept, edges, truncated, totalNodes,
    coverage: totalNodes > 0 ? Number((kept.length / totalNodes).toFixed(3)) : 1,
  }
}

/** Tier 1 `architecture`：融合声明 `dependsOn` + 静态导入聚合边；缺失 `featureMap` 时按 2 级目录聚簇合成模块图并做重要度裁剪。 */
function buildArchitectureDiagram(analysis, featureMap, maxNodes = DEFAULT_EVIDENCE_BUDGET.maxArchNodes) {
  const fmFeatures = Array.isArray(featureMap?.features) ? featureMap.features : []
  const analysisNodes = Array.isArray(analysis?.nodes) ? analysis.nodes : []
  const analysisEdges = Array.isArray(analysis?.edges) ? analysis.edges : []
  const churnMap = analysis?.churn && typeof analysis.churn === 'object' ? analysis.churn : {}

  if (fmFeatures.length > 0) {
    const domById = new Map((Array.isArray(featureMap?.domains) ? featureMap.domains : []).map((d) => [String(d.id), d]))
    const { edges: inferredEdges } = buildFeatureDependencyEdges(fmFeatures, analysis)
    const validIds = new Set(fmFeatures.map((f) => f.id))
    const edgeMap = new Map()
    for (const f of fmFeatures) {
      for (const dep of Array.isArray(f.dependsOn) ? f.dependsOn : []) {
        if (validIds.has(dep) && dep !== f.id) edgeMap.set(`${f.id}->${dep}`, { from: f.id, to: dep, source: 'declared' })
      }
    }
    for (const inf of inferredEdges) {
      if (!validIds.has(inf.toId) || !validIds.has(inf.fromId) || inf.toId === inf.fromId) continue
      const key = `${inf.toId}->${inf.fromId}`
      const prev = edgeMap.get(key)
      if (prev) {
        prev.source = 'both'
        prev.callCount = inf.callCount
        prev.hasFileCycle = Boolean(prev.hasFileCycle || inf.hasFileCycle)
        if (inf.autoLabel) prev.autoLabel = inf.autoLabel
        if (inf.refs?.length) prev.refs = inf.refs
      } else {
        edgeMap.set(key, {
          from: inf.toId,
          to: inf.fromId,
          source: 'inferred',
          callCount: inf.callCount,
          hasFileCycle: Boolean(inf.hasFileCycle),
          ...(inf.autoLabel ? { autoLabel: inf.autoLabel } : {}),
          ...(inf.refs?.length ? { refs: inf.refs } : {}),
        })
      }
    }
    const allEdges = [...edgeMap.values()]
    const degIn = new Map()
    const degOut = new Map()
    for (const e of allEdges) { degOut.set(e.from, (degOut.get(e.from) || 0) + 1); degIn.set(e.to, (degIn.get(e.to) || 0) + 1) }

    const scored = fmFeatures.map((f) => {
      const files = [...(f.entrypoints ?? []), ...(f.modules ?? [])].map((p) => posixPath(String(p || '')).replace(/^\.\//, ''))
      const churn = files.reduce((s, fp) => s + (Number(churnMap[fp]?.commits ?? churnMap[fp] ?? 0) || 0), 0)
      const domId = String(f.domain || 'core')
      const role = classifyFeatureRole(f, domById.get(domId) || null, analysis)
      const fanIn = degIn.get(f.id) || 0
      const fanOut = degOut.get(f.id) || 0
      return {
        id: f.id, label: String(f.title || f.name || f.id), domain: domId, domainTitle: resolveDomainTitle(domById.get(domId), domId),
        role: role.id, moduleCount: (f.modules ?? []).length, fanIn, fanOut, churn, importance: fanIn + fanOut + churn,
      }
    })
    return finalizeArchDiagram(scored, allEdges, { maxNodes, source: 'feature-map', synthesized: false, domById })
  }

  const prodNodes = analysisNodes.filter((n) => n?.id && !isEvidenceTestFixturePath(n.id))
  const sourceNodes = prodNodes.length > 0 ? prodNodes : analysisNodes
  const makeClusters = (depth) => {
    const map = new Map()
    for (const n of sourceNodes) {
      const segs = posixPath(n.id).split('/').filter(Boolean)
      const cid = segs.length <= 1 ? 'root' : segs.slice(0, Math.min(depth, segs.length - 1)).join('/')
      if (!map.has(cid)) map.set(cid, [])
      map.get(cid).push(n)
    }
    return map
  }
  let clusterMap = makeClusters(2)
  if (clusterMap.size > maxNodes) clusterMap = makeClusters(1)

  const cycleIdx = buildFileCycleIndex(analysis)
  const fileToCluster = new Map()
  const synthNodes = []
  for (const [cid, list] of [...clusterMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const files = list.map((n) => posixPath(String(n.id || '')).replace(/^\.\//, ''))
    for (const f of files) fileToCluster.set(f, cid)
    const topDom = cid.includes('/') ? cid.split('/')[0] : cid
    const role = classifyFeatureRole({ id: cid, modules: files }, { id: topDom }, analysis)
    const churn = list.reduce((s, n) => s + (Number(n.churnCommits) || Number(churnMap[n.id]?.commits ?? 0) || 0), 0)
    const fanIn = list.reduce((s, n) => s + (Number(n.fanIn) || 0), 0)
    const fanOut = list.reduce((s, n) => s + (Number(n.fanOut) || 0), 0)
    const cycMembers = new Set()
    for (const f of files) {
      const m = cycleIdx.membersByFile.get(f)
      if (m) for (const x of m) cycMembers.add(x)
    }
    const inCycle = cycMembers.size > 0 || list.some((n) => Boolean(n.inCycle))
    synthNodes.push({
      id: cid, label: cid, domain: topDom, domainTitle: topDom, role: role.id, moduleCount: files.length,
      files: files.slice(0, 12), fanIn, fanOut, churn, inCycle,
      ...(cycMembers.size > 0 ? { cycleMembers: [...cycMembers].slice(0, 6) } : {}),
      importance: fanIn + fanOut + churn + files.length,
    })
  }
  const edgeAgg = new Map()
  for (const e of analysisEdges) {
    const fromPath = posixPath(String(e?.from || '')).replace(/^\.\//, '')
    const toPath = posixPath(String(e?.to || '')).replace(/^\.\//, '')
    const cf = fileToCluster.get(fromPath)
    const ct = fileToCluster.get(toPath)
    if (!cf || !ct || cf === ct) continue
    const ek = `${cf}->${ct}`
    let rec = edgeAgg.get(ek)
    if (!rec) {
      rec = { from: cf, to: ct, weight: 0, hasFileCycle: false, targetCounts: new Map(), refs: new Set() }
      edgeAgg.set(ek, rec)
    }
    rec.weight += 1
    if (cycleIdx.isCycleFileEdge(fromPath, toPath)) rec.hasFileCycle = true
    const stem = extractModuleStem(toPath)
    if (stem) rec.targetCounts.set(stem, (rec.targetCounts.get(stem) || 0) + 1)
    if (fromPath && toPath) rec.refs.add(`${fromPath} -> ${toPath}`)
  }
  const allEdges = [...edgeAgg.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, rec]) => {
    const autoLabel = formatImportEdgeLabel(rec.targetCounts)
    const refs = [...rec.refs].sort().slice(0, 4)
    return {
      from: rec.from,
      to: rec.to,
      source: 'inferred',
      weight: rec.weight,
      callCount: rec.weight,
      hasFileCycle: rec.hasFileCycle,
      ...(autoLabel ? { autoLabel } : {}),
      ...(refs.length > 0 ? { refs } : {}),
    }
  })
  return finalizeArchDiagram(synthNodes, allEdges, { maxNodes, source: 'synthesized-modules', synthesized: true })
}

/** Tier 1 `workflow`：优先消费 `featureMap.flows[]`；降级时从 Top 4–6 入口做有界 BFS 生成真实多根调用流 DAG，保留显式回边，无导入边诚实隐藏。 */
function buildWorkflowDiagram(analysis, featureMap) {
  const fmFlows = Array.isArray(featureMap?.flows) ? featureMap.flows : []
  if (fmFlows.length > 0) {
    const lanes = [...new Set(fmFlows.flatMap((fl) => fl.actors ?? []))]
    const steps = fmFlows.flatMap((fl) => (fl.steps ?? []).map((s, idx) => ({
      flowId: fl.id, index: idx, feature: s.feature, actor: s.actor || 'system', action: s.action || s.feature,
    })))
    return { id: 'workflow', tier: 1, empty: steps.length === 0, source: 'feature-map', lanes, flows: fmFlows, steps }
  }
  const adj = new Map()
  for (const e of Array.isArray(analysis?.edges) ? analysis.edges : []) {
    if (!e?.from || !e?.to || e.from === e.to || isEvidenceTestFixturePath(e.from) || isEvidenceTestFixturePath(e.to)) continue
    if (!adj.has(e.from)) adj.set(e.from, [])
    if (!adj.get(e.from).includes(e.to)) adj.get(e.from).push(e.to)
  }
  for (const list of adj.values()) list.sort()
  if (adj.size === 0) return { id: 'workflow', tier: 1, empty: true, source: 'empty', lanes: [], roots: [], nodes: [], edges: [], steps: [] }

  const entryHint = (id) => (/(?:cli|main|index|app|server|route|entry|handler|controller)/i.test(id) ? 0 : 1)
  const roots = (analysis?.nodes ?? [])
    .filter((n) => n?.id && !isEvidenceTestFixturePath(n.id) && (adj.get(n.id)?.length ?? 0) > 0)
    .sort((a, b) => (a.fanIn === 0 ? 0 : 1) - (b.fanIn === 0 ? 0 : 1) || entryHint(a.id) - entryHint(b.id) || (b.fanOut - a.fanOut) || a.id.localeCompare(b.id))
    .slice(0, 6).map((c) => c.id)

  const depthByNode = new Map()
  const rootByNode = new Map()
  const dagNodes = []
  const dagEdges = []
  const seenEdge = new Set()
  const queue = []
  for (const r of roots) {
    if (depthByNode.has(r) || dagNodes.length >= 36) continue
    depthByNode.set(r, 0); rootByNode.set(r, r)
    dagNodes.push({ id: r, label: basename(r), depth: 0, rootId: r, lane: r.split('/')[0] || 'root' })
    queue.push(r)
  }
  while (queue.length > 0) {
    const cur = queue.shift()
    const curDepth = depthByNode.get(cur)
    const curRoot = rootByNode.get(cur)
    if (curDepth >= 4) continue
    for (const nxt of adj.get(cur) ?? []) {
      const ek = `${cur}->${nxt}`
      if (depthByNode.has(nxt)) {
        if (!seenEdge.has(ek)) { seenEdge.add(ek); dagEdges.push({ from: cur, to: nxt, isBackEdge: depthByNode.get(nxt) <= curDepth }) }
        continue
      }
      if (dagNodes.length >= 36) continue
      depthByNode.set(nxt, curDepth + 1); rootByNode.set(nxt, curRoot)
      dagNodes.push({ id: nxt, label: basename(nxt), depth: curDepth + 1, rootId: curRoot, lane: nxt.split('/')[0] || 'root' })
      queue.push(nxt)
      if (!seenEdge.has(ek)) { seenEdge.add(ek); dagEdges.push({ from: cur, to: nxt, isBackEdge: false }) }
    }
  }
  return {
    id: 'workflow', tier: 1, empty: dagEdges.length === 0, source: dagEdges.length > 0 ? 'multi-root-dag' : 'empty',
    lanes: [...new Set(dagNodes.map((n) => n.lane))], roots, nodes: dagNodes, edges: dagEdges,
    steps: dagNodes.map((n, i) => ({ index: i, id: n.id, label: n.label, depth: n.depth, lane: n.lane })),
  }
}

/** Tier 1 `tree`：单层按深度 BFS + 子文件权重裁剪（严格 `<= maxTreeNodes`，保留全量重要顶层目录，超预算聚合成摘要节点）。 */
function buildTreeDiagram(repoRoot, analysis, featureMap, maxNodes = DEFAULT_EVIDENCE_BUDGET.maxTreeNodes, mainRoot = null) {
  const repoFiles = Array.isArray(analysis?.repoFiles) ? analysis.repoFiles : []
  const rootName = String(featureMap?.repoName || featureMap?.project || '').trim() || basename(resolve(mainRoot || repoRoot))
  const fullRoot = { name: rootName, path: '', isFile: false, children: new Map(), fileCount: 0 }
  for (const rel of repoFiles) {
    const parts = posixPath(rel).split('/').filter(Boolean)
    let cur = fullRoot
    cur.fileCount += 1
    let acc = ''
    for (let i = 0; i < parts.length; i += 1) {
      const seg = parts[i]
      acc = acc ? `${acc}/${seg}` : seg
      if (!cur.children.has(seg)) cur.children.set(seg, { name: seg, path: acc, isFile: i === parts.length - 1, children: new Map(), fileCount: 0 })
      cur = cur.children.get(seg)
      cur.fileCount += 1
    }
  }

  const budget = Math.max(8, Number(maxNodes) || DEFAULT_EVIDENCE_BUDGET.maxTreeNodes)
  const outRoot = { name: fullRoot.name, path: '', isFile: false, fileCount: fullRoot.fileCount, children: [] }
  let usedNodes = 1
  let truncated = false
  const queue = [{ src: fullRoot, dst: outRoot, depth: 0 }]

  while (queue.length > 0) {
    const { src, dst, depth } = queue.shift()
    if (depth >= 6 || src.children.size === 0) continue
    const ranked = [...src.children.values()].sort((a, b) => (a.isFile === b.isFile ? 0 : (a.isFile ? 1 : -1)) || (b.fileCount - a.fileCount) || a.name.localeCompare(b.name))
    const remaining = budget - usedNodes
    if (remaining <= 0) { truncated = true; continue }
    const overflow = ranked.length > remaining
    if (overflow) truncated = true
    const keepCount = overflow ? Math.max(0, remaining - 1) : ranked.length
    for (const ch of ranked.slice(0, keepCount)) {
      const copy = { name: ch.name, path: ch.path, isFile: ch.isFile, fileCount: ch.fileCount, children: [] }
      dst.children.push(copy)
      usedNodes += 1
      if (!ch.isFile && ch.children.size > 0) queue.push({ src: ch, dst: copy, depth: depth + 1 })
    }
    const omitted = ranked.slice(keepCount)
    if (omitted.length > 0 && usedNodes < budget) {
      const dirs = omitted.filter((x) => !x.isFile).length
      const files = omitted.length - dirs
      const parts = [...(dirs > 0 ? [`${dirs} dirs`] : []), ...(files > 0 ? [`${files} files`] : [])]
      dst.children.push({
        name: `... (+${parts.join(', ')})`, path: '', isFile: false, isSummary: true,
        omittedDirs: dirs, omittedFiles: files, fileCount: omitted.reduce((s, x) => s + x.fileCount, 0), children: [],
      })
      usedNodes += 1
    }
  }
  return {
    id: 'tree', tier: 1, empty: repoFiles.length === 0, totalFiles: repoFiles.length, shownNodes: usedNodes, truncated,
    coverage: repoFiles.length > 0 ? Number(Math.min(1, usedNodes / Math.max(1, repoFiles.length)).toFixed(3)) : 1, root: outRoot,
  }
}

const normHexSha = (sha) => (/^[0-9a-f]{7,40}$/.test(String(sha ?? '').trim().toLowerCase()) ? String(sha).trim().toLowerCase() : '')
const isSameCommitSha = (a, b) => Boolean(a && b && (a === b || (a.length >= 7 && b.length >= 7 && (a.startsWith(b) || b.startsWith(a)))))

function compareChronoEvents(a, b) {
  const ta = a?.date ? Date.parse(String(a.date)) : NaN
  const tb = b?.date ? Date.parse(String(b.date)) : NaN
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb
  return String(a?.date ?? '').localeCompare(String(b?.date ?? ''))
    || (a.kind === 'tag' ? 0 : 1) - (b.kind === 'tag' ? 0 : 1)
    || String(a?.id ?? '').localeCompare(String(b?.id ?? ''))
}

function parseChangelogFallbackEvents(repoRoot, repoFiles) {
  if (!repoRoot) return null
  const candidates = Array.isArray(repoFiles) && repoFiles.length > 0
    ? repoFiles.filter((r) => !r.includes('/') && CHANGELOG_FILE_RE.test(r)).sort((a, b) => (/^changelog\.md$/i.test(a) ? -1 : (/^changelog\.md$/i.test(b) ? 1 : a.localeCompare(b))))
    : ['CHANGELOG.md', 'CHANGES.md', 'HISTORY.md', 'RELEASES.md']
  for (const rel of candidates) {
    const text = readTextSafe(join(repoRoot, rel), MAX_ANALYZE_FILE_BYTES)
    if (!text) continue
    const rawItems = []
    let cur = null
    for (const rawLine of text.replace(/\r\n/g, '\n').split('\n')) {
      const hm = /^#{1,2}\s+(.+)$/.exec(rawLine.trim())
      if (hm) {
        if (cur) rawItems.push(cur)
        cur = null
        const heading = hm[1].trim()
        const ver = /^\[?([^\]\s()]+)\]?/.exec(heading)?.[1]?.trim() ?? ''
        if (!ver || CHANGELOG_SKIP_HEADING_RE.test(ver) || !CHANGELOG_VERSION_RE.test(ver)) continue
        cur = { id: ver, date: /\b(\d{4}-\d{2}-\d{2})\b/.exec(heading)?.[1] ?? '', summary: '' }
      } else if (cur && !cur.summary) {
        const bullet = rawLine.trim().replace(/^[-*+]\s+/, '').trim()
        if (bullet && !/^#{1,6}\s+/.test(bullet)) cur.summary = bullet.slice(0, 80)
      }
    }
    if (cur) rawItems.push(cur)
    if (rawItems.length < 2) continue
    const ordered = rawItems.some((x) => Boolean(x.date)) ? [...rawItems].sort(compareChronoEvents) : [...rawItems].reverse()
    return {
      sourceFile: rel,
      events: ordered.map((item) => ({
        kind: 'tag', id: item.id, date: item.date, sha: '',
        label: item.summary ? `${item.id} · ${item.summary}` : item.id,
        ...(item.summary ? { commitSubject: item.summary } : {}),
      })),
    }
  }
  return null
}

/** Tier 2 `timeline`：纯仓外有界 Git 主线（`-n 400` + `refs/tags`），浅克隆自动降级 `CHANGELOG.md`。 */
export function extractTimelineEvidence(analysis, { repoRoot = null, maxCommits = DEFAULT_EVIDENCE_BUDGET.timelineCommits, cachedTimeline = null } = {}) {
  let effMainline = Array.isArray(analysis?.mainline?.milestones) ? analysis.mainline : null
  let effTags = Array.isArray(analysis?.tags) ? analysis.tags : null
  let nextCacheMeta = null

  if ((!effMainline || effMainline.milestones.length === 0) && repoRoot && resolveGitDirFast(repoRoot)) {
    const headSha = readHeadFast(resolveGitDirFast(repoRoot), resolveCommonGitDir(repoRoot))?.oid || null
    if (cachedTimeline && headSha && cachedTimeline.headSha === headSha && cachedTimeline.maxCommits === maxCommits) {
      effMainline = cachedTimeline.mainline; effTags = cachedTimeline.tags
    } else {
      const { tagArgs, mainlineArgs } = buildGitHistoryArgs(50, maxCommits)
      effMainline = parseMainlineOutput(gitExecSyncSafe(repoRoot, mainlineArgs, false), maxCommits).mainline
      effTags = parseTagOutput(gitExecSyncSafe(repoRoot, tagArgs, false))
      if (headSha) nextCacheMeta = { headSha, maxCommits, mainline: effMainline, tags: effTags }
    }
  }

  const hasMainline = Boolean(Array.isArray(effMainline?.milestones))
  const sourceMode = hasMainline ? String(effMainline.mode || 'merge') : 'merge'
  const rawMilestones = (hasMainline ? effMainline.milestones : (Array.isArray(analysis?.merges) ? analysis.merges : [])).slice(0, maxCommits)
  const rawTags = Array.isArray(effTags) ? effTags : []
  const milestoneShas = rawMilestones.map((m) => normHexSha(m?.sha))
  const absorbedIdx = new Set()
  const events = []

  for (const t of rawTags) {
    const tagName = String(t?.name || '').trim()
    if (!tagName) continue
    const tagSha = normHexSha(t?.sha)
    const matchedIdx = tagSha ? milestoneShas.findIndex((ms) => isSameCommitSha(tagSha, ms)) : -1
    const matched = matchedIdx >= 0 ? rawMilestones[matchedIdx] : null
    if (matchedIdx >= 0) absorbedIdx.add(matchedIdx)
    const mSub = String(matched?.subject || '').trim()
    const baseSub = String(t?.subject || '').trim() || mSub
    const label = !baseSub ? tagName : (baseSub.startsWith(tagName) ? baseSub : `${tagName} · ${baseSub}`)
    events.push({ kind: 'tag', id: tagName, date: t?.date || matched?.date || '', sha: matched?.sha || t?.sha || '', label, ...(mSub ? { commitSubject: mSub } : {}) })
  }
  const msKind = sourceMode === 'first-parent' ? 'commit' : 'merge'
  for (let j = 0; j < rawMilestones.length; j += 1) {
    if (absorbedIdx.has(j)) continue
    const m = rawMilestones[j]
    const sha = String(m?.sha || '').trim()
    const id = sha || `ms-${j + 1}`
    events.push({ kind: msKind, id, date: m?.date || '', sha, label: String(m?.subject || '').trim() || `${msKind} ${id}` })
  }
  events.sort(compareChronoEvents)

  const totalMainlineMilestones = hasMainline ? Number(effMainline.totalMilestones ?? rawMilestones.length) : rawMilestones.length
  const stats = {
    totalMainlineMilestones,
    totalMainlineCommits: hasMainline ? Number(effMainline.totalCommits ?? rawMilestones.length) : rawMilestones.length,
    totalMainlineMerges: hasMainline ? Number(effMainline.totalMerges ?? 0) : rawMilestones.length,
    totalTags: rawTags.length, mergedSameShaCount: absorbedIdx.size,
    totalEvents: events.length + Math.max(0, totalMainlineMilestones - rawMilestones.length),
  }

  if (events.length < 2) {
    const fb = parseChangelogFallbackEvents(repoRoot || analysis?.repoRoot || null, analysis?.repoFiles)
    if (fb && fb.events.length >= 2) {
      return {
        active: true, reason: `浅克隆降级：从 ${fb.sourceFile} 解析到 ${fb.events.length} 个版本节`, threshold: 'deduped timeline events >= 2', cacheMeta: nextCacheMeta,
        data: { id: 'timeline', tier: 2, sourceMode: 'changelog-fallback', stats: { ...stats, totalTags: fb.events.length, totalEvents: fb.events.length, sourceFile: fb.sourceFile }, events: fb.events },
      }
    }
  }
  const active = events.length >= 2
  return {
    active, threshold: 'deduped timeline events >= 2', cacheMeta: nextCacheMeta,
    reason: active ? `发现 ${stats.totalEvents} 条主线里程碑与版本标签（去重后 ${events.length} 条）` : `仅发现 ${events.length} 条标签/主线记录（低于阈值 >=2）`,
    data: { id: 'timeline', tier: 2, sourceMode, stats, events },
  }
}

/** Tier 3 `waterfall`：仅消费透传的真实 `telemetrySpans`（兼容 `{ id, label }` 与 `{ name }`），绝不伪造耗时。 */
export function extractWaterfallEvidence(telemetrySpans) {
  if (!Array.isArray(telemetrySpans) || telemetrySpans.length === 0) {
    return { active: false, reason: '未提供真实实测 telemetrySpans（Tier 3 绝不伪造耗时）', threshold: 'non-empty validated telemetrySpans', data: null }
  }
  const valid = []
  for (let idx = 0; idx < telemetrySpans.length; idx += 1) {
    const sp = telemetrySpans[idx]
    if (!sp || typeof sp !== 'object') continue
    const id = String(sp.id ?? sp.name ?? `span-${idx + 1}`).trim()
    const label = String(sp.label ?? sp.title ?? sp.name ?? sp.id ?? '').trim()
    const startMs = Number(sp.startMs)
    const durationMs = Number(sp.durationMs)
    if (!id || !label || !Number.isFinite(startMs) || startMs < 0 || !Number.isFinite(durationMs) || durationMs < 0) continue
    valid.push({
      id, label, startMs, durationMs, endMs: startMs + durationMs,
      ...(sp.category ? { category: String(sp.category).trim() } : {}),
      ...(sp.parentId ? { parentId: String(sp.parentId).trim() } : {}),
    })
  }
  const active = valid.length > 0
  return {
    active, threshold: 'non-empty validated telemetrySpans',
    reason: active ? `载入 ${valid.length} 条实测遥测 span` : '传入 telemetrySpans 均未通过非负有限数值校验',
    data: active ? { id: 'waterfall', tier: 3, spans: valid, totalMs: Math.max(...valid.map((s) => s.endMs)) } : null,
  }
}

/** 同步 10 镜头三层证据抽取主入口：返回 `{ activeTabs, skippedTabs, diagrams, budget }`。 */
export function extractMultiDiagramEvidenceSync(repoRoot, {
  mainRoot = null, analysis = null, featureMap = null, telemetrySpans = null, cacheRoot = null, useCache = true, budget = {},
} = {}) {
  const root = resolve(String(repoRoot || process.cwd()))
  const effCacheRoot = cacheRoot || mainRoot || root
  const effBudget = { ...DEFAULT_EVIDENCE_BUDGET, ...(budget || {}) }
  const resolvedAnalysis = analysis ?? analyzeRepoStaticSync(root, { cacheRoot: effCacheRoot, useCache })
  const fmData = featureMap ?? readFeatureMapSafe(root)?.data ?? null
  const cacheSession = createEvidenceCacheSession(root, effCacheRoot, useCache, effBudget)
  const activeTabs = []
  const skippedTabs = []
  const diagrams = {}
  const pushTab = (id, tier, active, reason, threshold, data) => {
    const meta = { id, tier, title: DIAGRAM_TITLES[id], titleEn: DIAGRAM_TITLES_EN[id], reason }
    if (active) { diagrams[id] = data; activeTabs.push(meta) }
    else skippedTabs.push({ ...meta, threshold })
  }

  const tier1 = {
    architecture: buildArchitectureDiagram(resolvedAnalysis, fmData, effBudget.maxArchNodes),
    workflow: buildWorkflowDiagram(resolvedAnalysis, fmData),
    tree: buildTreeDiagram(root, resolvedAnalysis, fmData, effBudget.maxTreeNodes, mainRoot),
  }
  for (const id of DIAGRAM_TIERS.tier1) {
    const d = tier1[id]
    pushTab(id, 1, Boolean(d && !d.empty), d && !d.empty ? 'Tier 1 常驻视图' : `${DIAGRAM_TITLES[id]}当前无可渲染节点或导入边`, 'non-empty static or feature-map evidence', d)
  }

  const timelineRes = extractTimelineEvidence(resolvedAnalysis, { repoRoot: root, maxCommits: effBudget.timelineCommits, cachedTimeline: cacheSession.prevTimeline })
  const tier2 = {
    erd: extractErdEvidence(root, resolvedAnalysis.repoFiles, { readFileEntry: cacheSession.readFileEntry }),
    class: extractClassEvidence(root, resolvedAnalysis.nodes, { readFileEntry: cacheSession.readFileEntry }),
    sequence: extractSequenceEvidence(root, resolvedAnalysis, fmData, { readFileEntry: cacheSession.readFileEntry }),
    lifecycle: extractLifecycleEvidence(root, resolvedAnalysis, { readFileEntry: cacheSession.readFileEntry }),
    dataflow: extractDataflowEvidence(root, resolvedAnalysis.repoFiles),
    timeline: timelineRes,
  }
  for (const id of DIAGRAM_TIERS.tier2) {
    const r = tier2[id]
    pushTab(id, 2, r.active, r.reason, r.threshold, r.data)
  }
  const wf = extractWaterfallEvidence(telemetrySpans)
  pushTab('waterfall', 3, wf.active, wf.reason, wf.threshold, wf.data)

  cacheSession.flush(timelineRes.cacheMeta)
  return { activeTabs, skippedTabs, diagrams, budget: cacheSession.getStats((resolvedAnalysis.repoFiles ?? []).length) }
}

/** 异步 10 镜头三层证据抽取主入口。 */
export async function extractMultiDiagramEvidence(repoRoot, opts = {}) {
  const root = resolve(String(repoRoot || process.cwd()))
  const effCacheRoot = opts.cacheRoot || opts.mainRoot || root
  const resolvedAnalysis = opts.analysis ?? await analyzeRepoStatic(root, { cacheRoot: effCacheRoot, useCache: opts.useCache !== false })
  return extractMultiDiagramEvidenceSync(root, { ...opts, analysis: resolvedAnalysis })
}
