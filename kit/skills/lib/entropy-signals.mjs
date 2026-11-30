/**
 * entropy-signals.mjs —— 结构降熵热点信号与高维治理纯计算单源。
 *
 * 复用 `static-analyzer.mjs`、`signals.mjs` 与 `feature-map.mjs` 构建零误报热点评分、
 * 业务域映射 Top-5 `refactoringPool`、目标四元组坐标 `[lines, churn, fanIn, scc]`
 * 与 2–4 行客观事实摘要（严守稳定老代码 `activity < 2` 零误报）。
 */

import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { findAffectedFeatures, readFeatureMapSafe } from './feature-map.mjs'
import { normRel } from './git.mjs'
import { resolveCommonGitDir } from './git-fast.mjs'
import { readSignalsJsonl } from './signals.mjs'
import { analyzeRepoStaticSync, isStaticAnalysisExcludedPath, measureFileMetricsStreaming } from './static-analyzer.mjs'
import { isTestOrFixtureFile, NEAR_LIMIT_LINES } from './static-gates-comment-hygiene.mjs'

export const HOTSPOT_EXPANSION_SCORE = 8

/**
 * 计算单文件结构降熵活跃度与评分：
 * `activity = churn + repeatSignals < 2` 时强制归零（`active: false`），确保稳定老代码零误报。
 */
export function computeEntropyScore({
  churn = 0,
  fanIn = 0,
  lines = 0,
  inCycle = false,
  repeatSignals = 0,
  coChangeCount = 0,
} = {}) {
  const c = Math.max(0, Number(churn) || 0)
  const f = Math.max(0, Number(fanIn) || 0)
  const l = Math.max(0, Number(lines) || 0)
  const r = Math.max(0, Number(repeatSignals) || 0)
  const co = Math.max(0, Number(coChangeCount) || 0)
  const activity = c + r
  if (activity < 2) return { score: 0, active: false, activity }
  const base = c * (1 + Math.log2(1 + f))
  const score = Number((
    base
    + r * 2.5
    + (inCycle ? 6 : 0)
    + Math.min(co, 5) * 1.5
    + (l > 800 ? 4 : 0)
  ).toFixed(2))
  return { score, active: true, activity }
}

function measureLinesStreamingSafe(absPath) {
  const m = measureFileMetricsStreaming(absPath)
  if (!m || m.isBinary) return { lines: 0, truncatedAnalysis: false }
  return { lines: m.lineCount, truncatedAnalysis: m.truncatedAnalysis }
}

function resolveFileFeatureDomain(featureMap, fileRel) {
  if (!featureMap || !Array.isArray(featureMap.features) || featureMap.features.length === 0) {
    return { domain: null, featureId: null, featureName: null }
  }
  const matched = findAffectedFeatures(featureMap, [fileRel])
  const feat = matched?.matchedFeatures?.[0] ?? null
  if (!feat) return { domain: null, featureId: null, featureName: null }
  return {
    domain: feat.domain ?? null,
    featureId: feat.id ?? null,
    featureName: feat.name ?? feat.id ?? null,
  }
}

function buildRepeatSignalCounts(repoRoot, { signals = null, mainRoot = repoRoot, gitDir = null, isGit = true } = {}) {
  const counts = new Map()
  let events = Array.isArray(signals) ? signals : null
  if (!events) {
    try {
      const effGitDir = gitDir ?? (isGit ? resolveCommonGitDir(mainRoot || repoRoot) : null)
      const res = readSignalsJsonl({ mainRoot: mainRoot || repoRoot, gitDir: effGitDir, isGit: Boolean(effGitDir) }, { codeOnly: true, repoRoot })
      events = res.events ?? []
    } catch {
      events = []
    }
  }
  for (const ev of events) {
    const rawTarget = normRel(ev?.targetArtifact || ev?.file || '')
    if (!rawTarget || isTestOrFixtureFile(rawTarget) || isStaticAnalysisExcludedPath(rawTarget)) continue
    counts.set(rawTarget, (counts.get(rawTarget) ?? 0) + 1)
  }
  return counts
}

function buildCoChangeIndex(coChanges = []) {
  const map = new Map()
  const push = (from, peer, shared, ratio) => {
    if (!map.has(from)) map.set(from, [])
    map.get(from).push({ peer, shared, ratio })
  }
  for (const item of Array.isArray(coChanges) ? coChanges : []) {
    const a = normRel(item?.a)
    const b = normRel(item?.b)
    if (!a || !b || a === b) continue
    push(a, b, Number(item.shared ?? 0), Number(item.ratio ?? 0))
    push(b, a, Number(item.shared ?? 0), Number(item.ratio ?? 0))
  }
  for (const list of map.values()) {
    list.sort((x, y) => y.shared - x.shared || y.ratio - x.ratio || x.peer.localeCompare(y.peer))
  }
  return map
}

function buildSccIndex(cycles = []) {
  const byFile = new Map()
  for (const cyc of Array.isArray(cycles) ? cycles : []) {
    const nodes = Array.isArray(cyc?.nodes) ? cyc.nodes.map(normRel).filter(Boolean) : (Array.isArray(cyc) ? cyc.map(normRel).filter(Boolean) : [])
    if (nodes.length < 2) continue
    const sorted = [...new Set(nodes)].sort()
    for (const n of sorted) byFile.set(n, { size: sorted.length, nodes: sorted })
  }
  return byFile
}

/**
 * 构建全仓结构降熵候选池与单文件索引：
 * - 消费传入 `analysis` 或按需 `analyzeRepoStaticSync(repoRoot, { cacheOnly })`；
 * - 融合 `signals.jsonl` 复发计数与 `docs/feature-map.json` 真实业务域；
 * - 跳过测试/夹具/排除路径与 `activity < 2` 稳定老代码。
 */
export function buildDeEntropyPool(repoRoot, {
  analysis = null,
  cacheOnly = false,
  featureMap = null,
  signals = null,
  mainRoot = repoRoot,
  gitDir = null,
  isGit = true,
  topN = 5,
} = {}) {
  const effAnalysis = analysis ?? analyzeRepoStaticSync(repoRoot, { cacheOnly, useCache: true })
  const effFeatureMap = featureMap ?? (repoRoot ? (readFeatureMapSafe(repoRoot)?.data ?? null) : null)
  const repeatMap = buildRepeatSignalCounts(repoRoot, { signals, mainRoot, gitDir, isGit })
  const coChangeMap = buildCoChangeIndex(effAnalysis?.coChanges)
  const sccMap = buildSccIndex(effAnalysis?.cycles)

  const byFile = {}
  const activeList = []
  for (const node of Array.isArray(effAnalysis?.nodes) ? effAnalysis.nodes : []) {
    const file = normRel(node?.relPath || node?.id)
    if (!file || isTestOrFixtureFile(file) || isStaticAnalysisExcludedPath(file)) continue
    const lines = Number(node?.lines ?? 0)
    const churn = Number(node?.churnCommits ?? effAnalysis?.churn?.[file]?.commits ?? 0)
    const fanIn = Number(node?.fanIn ?? effAnalysis?.coupling?.[file]?.fanIn ?? 0)
    const sccInfo = sccMap.get(file) ?? null
    const scc = sccInfo ? sccInfo.size : 0
    const inCycle = Boolean(node?.inCycle || scc >= 2)
    const repeatSignals = repeatMap.get(file) ?? 0
    const coChangePeers = coChangeMap.get(file) ?? []
    const coChangeCount = coChangePeers.length
    const { score, active, activity } = computeEntropyScore({
      churn, fanIn, lines, inCycle, repeatSignals, coChangeCount,
    })
    const dom = resolveFileFeatureDomain(effFeatureMap, file)
    const entry = {
      file,
      score,
      active,
      activity,
      lines,
      truncatedAnalysis: Boolean(node?.truncatedAnalysis),
      churn,
      fanIn,
      scc,
      sccNodes: sccInfo?.nodes ?? [],
      inCycle,
      repeatSignals,
      coChangeCount,
      coChangePeers,
      coords: [lines, churn, fanIn, scc],
      domain: dom.domain,
      featureId: dom.featureId,
      featureName: dom.featureName,
    }
    byFile[file] = entry
    if (active && score > 0) activeList.push(entry)
  }

  activeList.sort((a, b) => (
    b.score - a.score
    || b.churn - a.churn
    || b.fanIn - a.fanIn
    || a.file.localeCompare(b.file)
  ))
  const limit = Math.max(0, Number(topN) || 5)
  const refactoringPool = activeList.slice(0, limit)
  return {
    refactoringPool,
    byFile,
    totalActive: activeList.length,
    cacheHit: Boolean(effAnalysis?.cacheHit ?? (effAnalysis?.nodes?.length > 0)),
    coChanges: Array.isArray(effAnalysis?.coChanges) ? effAnalysis.coChanges : [],
  }
}

function normalizeBaseCycleSets(baseCycles) {
  if (!Array.isArray(baseCycles)) return []
  return baseCycles
    .map((c) => {
      const nodes = Array.isArray(c?.nodes) ? c.nodes : (Array.isArray(c) ? c : [])
      return new Set(nodes.map(normRel).filter(Boolean))
    })
    .filter((s) => s.size >= 2)
}

function readAddedCount(diffAddedByFile, file) {
  if (!diffAddedByFile) return null
  if (diffAddedByFile instanceof Map) return Number(diffAddedByFile.get(file) ?? 0)
  if (typeof diffAddedByFile === 'object') return Number(diffAddedByFile[file] ?? 0)
  return null
}

/**
 * 为目标文件集合生成结构四元组坐标 `[lines, churn, fanIn, scc]` 与 3 类客观降熵事实信号：
 * `HOTSPOT_EXPANSION`、`NEW_SCC_CYCLE`、`MISSED_COCHANGE_COMPANION`。
 * 全部未命中时 `factsLines` 为 `[]`（严格零噪声）；命中时输出 2–4 行客观事实。
 */
export function summarizeTargetEntropy(repoRoot, targetFiles = [], {
  analysis = null,
  cacheOnly = false,
  diffAddedByFile = null,
  baseCycles = null,
  featureMap = null,
  signals = null,
  mainRoot = repoRoot,
  gitDir = null,
  isGit = true,
} = {}) {
  const normTargets = [...new Set((targetFiles ?? []).map(normRel).filter((f) => (
    f && !isStaticAnalysisExcludedPath(f) && !isTestOrFixtureFile(f)
  )))].sort()
  if (normTargets.length === 0) {
    return { coordsByFile: {}, signals: [], factsLines: [], missedCompanions: [], hotspots: [], newCycles: [], cacheHit: false }
  }

  const pool = buildDeEntropyPool(repoRoot, {
    analysis, cacheOnly, featureMap, signals, mainRoot, gitDir, isGit, topN: 10,
  })
  const targetSet = new Set(normTargets)
  const baseSets = normalizeBaseCycleSets(baseCycles)
  const coordsByFile = {}
  const hitSignals = []
  const hotspots = []
  const newCycles = []
  const missedCompanions = []
  const seenCompanionKeys = new Set()
  const seenCycleKeys = new Set()

  for (const file of normTargets) {
    let info = pool.byFile[file]
    if (!info) {
      const abs = repoRoot ? join(repoRoot, file) : ''
      const measured = abs && existsSync(abs) ? measureLinesStreamingSafe(abs) : { lines: 0, truncatedAnalysis: false }
      info = {
        file, score: 0, active: false, activity: 0, lines: measured.lines, truncatedAnalysis: measured.truncatedAnalysis,
        churn: 0, fanIn: 0, scc: 0, sccNodes: [], inCycle: false, repeatSignals: 0, coChangeCount: 0, coChangePeers: [],
        coords: [measured.lines, 0, 0, 0],
      }
    }
    coordsByFile[file] = info.coords

    const addedCount = readAddedCount(diffAddedByFile, file)
    const isExpanding = addedCount === null ? true : addedCount > 0
    if (info.active && (info.score >= HOTSPOT_EXPANSION_SCORE || info.lines >= NEAR_LIMIT_LINES) && isExpanding) {
      const item = {
        type: 'HOTSPOT_EXPANSION',
        file,
        score: info.score,
        lines: info.lines,
        churn: info.churn,
        fanIn: info.fanIn,
        ...(addedCount !== null ? { addedLines: addedCount } : {}),
      }
      hitSignals.push(item)
      hotspots.push(item)
    }

    if (info.scc >= 2 && info.sccNodes.length >= 2) {
      const coveredByBase = baseSets.some((bs) => info.sccNodes.every((n) => bs.has(n)))
      if (!coveredByBase) {
        const cycKey = info.sccNodes.join('|')
        if (!seenCycleKeys.has(cycKey)) {
          seenCycleKeys.add(cycKey)
          const item = { type: 'NEW_SCC_CYCLE', file, scc: info.scc, nodes: info.sccNodes }
          hitSignals.push(item)
          newCycles.push(item)
        }
      }
    }

    for (const peerInfo of info.coChangePeers ?? []) {
      if (targetSet.has(peerInfo.peer)) continue
      const pairKey = file < peerInfo.peer ? `${file}\0${peerInfo.peer}` : `${peerInfo.peer}\0${file}`
      if (seenCompanionKeys.has(pairKey)) continue
      seenCompanionKeys.add(pairKey)
      const item = {
        type: 'MISSED_COCHANGE_COMPANION',
        file,
        peer: peerInfo.peer,
        shared: peerInfo.shared,
        ratio: peerInfo.ratio,
      }
      hitSignals.push(item)
      missedCompanions.push(item)
    }
  }

  const factsLines = []
  if (hitSignals.length > 0) {
    if (hotspots.length > 0) {
      const topH = hotspots.slice(0, 2).map((h) => `${h.file} (lines=${h.lines}, churn=${h.churn}, fanIn=${h.fanIn}, score=${h.score})`)
      factsLines.push(`Hotspot expansion (${hotspots.length}): ${topH.join('; ')}`)
    }
    if (newCycles.length > 0) {
      const topC = newCycles.slice(0, 2).map((c) => `scc=${c.scc} [${c.nodes.slice(0, 4).join(' -> ')}]`)
      factsLines.push(`New SCC cycle (${newCycles.length}): ${topC.join('; ')}`)
    }
    if (missedCompanions.length > 0) {
      const topM = missedCompanions.slice(0, 2).map((m) => `${m.file} <-> ${m.peer} (shared=${m.shared}, ratio=${m.ratio})`)
      factsLines.push(`Missed co-change companion (${missedCompanions.length}): ${topM.join('; ')}`)
    }
    if (factsLines.length < 2) {
      const coordPreview = normTargets
        .slice(0, 3)
        .map((f) => `${f}=[${(coordsByFile[f] ?? [0, 0, 0, 0]).join(',')}]`)
        .join(', ')
      factsLines.push(`Target coords [lines,churn,fanIn,scc]: ${coordPreview}`)
    }
  }

  return {
    coordsByFile,
    signals: hitSignals,
    factsLines: factsLines.slice(0, 4),
    missedCompanions,
    hotspots,
    newCycles,
    cacheHit: pool.cacheHit,
  }
}

/** 将 Top-5 结构降熵重构池格式化为紧凑文本行（供 `govern-state.mjs` 薄调用）。 */
export function formatDeEntropyPoolLines(refactoringPool = []) {
  if (!Array.isArray(refactoringPool) || refactoringPool.length === 0) return []
  const lines = ['', `--- Top-${refactoringPool.length} Structural De-Entropy Pool ---`]
  for (let i = 0; i < refactoringPool.length; i += 1) {
    const item = refactoringPool[i]
    const domainTag = item.domain || item.featureId ? ` [${item.domain || item.featureId}]` : ''
    const extra = []
    if (item.scc >= 2) extra.push(`scc=${item.scc}`)
    if (item.coChangeCount > 0) extra.push(`coChange=${item.coChangeCount}`)
    if (item.repeatSignals > 0) extra.push(`signals=${item.repeatSignals}`)
    const suffix = extra.length > 0 ? ` (${extra.join(', ')})` : ''
    lines.push(`  ${i + 1}. ${item.file}${domainTag} — score=${item.score}, lines=${item.lines}, churn=${item.churn}, fanIn=${item.fanIn}${suffix}`)
  }
  return lines
}
