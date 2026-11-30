/**
 * static-evidence.mjs —— 3 层证据驱动的 10 类图表静态证据抽取与激活门控引擎。
 *
 * Tier 1（常驻）：`architecture`、`workflow`、`tree`
 * Tier 2（严阈按需，无证据零空 Tab）：`erd`、`class`（>=3 边）、`sequence`（>=3 跳）、
 * `lifecycle`（>=2 状态且 >=1 迁移）、`dataflow`（>=2 阶段且 >=1 依赖边）、`timeline`（tags+merges>=2）
 * Tier 3（仅真实实测遥测）：`waterfall`（显式传入合法 `telemetrySpans` 时激活，绝不伪造耗时）
 */

import { basename, join, resolve } from 'node:path'

import { readFeatureMapSafe } from './feature-map.mjs'
import { posixPath, readTextSafe } from './git.mjs'
import { MAX_ANALYZE_FILE_BYTES, analyzeRepoStatic, analyzeRepoStaticSync } from './static-analyzer.mjs'
import { extractErdEvidence } from './static-evidence-erd.mjs'
import { extractFileClassEvidence, extractFileLifecycleEvidence } from './static-evidence-extractors.mjs'
import { isTestOrFixtureFile } from './static-gates.mjs'
import { isNonRuntimeArtifactPath } from './tool-owned.mjs'

export const DIAGRAM_TIERS = Object.freeze({
  tier1: Object.freeze(['architecture', 'workflow', 'tree']),
  tier2: Object.freeze(['erd', 'class', 'sequence', 'lifecycle', 'dataflow', 'timeline']),
  tier3: Object.freeze(['waterfall']),
})

export const ALL_DIAGRAM_IDS = Object.freeze([
  ...DIAGRAM_TIERS.tier1,
  ...DIAGRAM_TIERS.tier2,
  ...DIAGRAM_TIERS.tier3,
])

const DIAGRAM_TITLES = Object.freeze({
  architecture: '架构全景',
  workflow: '主流程',
  tree: '目录树',
  erd: '数据实体 (ERD)',
  class: '类型继承关系',
  sequence: '调用时序链',
  lifecycle: '状态生命周期',
  dataflow: '管道与工作流数据流',
  timeline: '演进时间线',
  waterfall: '实测耗时瀑布',
})

const STORYBOOK_FILE_RE = /\.(?:stories|story)\.[^/]+$/i

/** 单源判断路径是否属于测试、Storybook、夹具或非运行时产物（用于 workflow/class/sequence/lifecycle 噪音过滤）。 */
export function isEvidenceTestFixturePath(rel) {
  const p = posixPath(String(rel || '')).replace(/^\.\//, '')
  return isTestOrFixtureFile(p)
    || STORYBOOK_FILE_RE.test(p)
    || /(?:^|\/)fixtures[^/]*(?:\/|$)/i.test(p)
    || isNonRuntimeArtifactPath(p)
}

export { isEvidenceTestFixturePath as isTestFixturePath }
const isTestFixturePath = isEvidenceTestFixturePath

function buildArchitectureDiagram(analysis, featureMap) {
  const fmFeatures = Array.isArray(featureMap?.features) ? featureMap.features : []
  if (fmFeatures.length > 0) {
    const domains = Array.isArray(featureMap?.domains) ? featureMap.domains : []
    const nodes = fmFeatures.map((f) => ({
      id: f.id,
      label: f.name || f.id,
      domain: f.domain || 'default',
      moduleCount: (f.modules ?? []).length,
    }))
    const edges = []
    for (const f of fmFeatures) {
      for (const dep of Array.isArray(f.dependsOn) ? f.dependsOn : []) {
        edges.push({ from: f.id, to: dep })
      }
    }
    return { id: 'architecture', tier: 1, empty: false, source: 'feature-map', domains, nodes, edges }
  }
  const byGroup = new Map()
  for (const n of analysis.nodes) {
    const segs = n.id.split('/')
    const grp = segs.length > 1 ? segs.slice(0, Math.min(2, segs.length - 1)).join('/') : '.'
    if (!byGroup.has(grp)) byGroup.set(grp, [])
    byGroup.get(grp).push(n.id)
  }
  const domains = [...byGroup.keys()].sort().map((id) => ({ id, name: id, count: byGroup.get(id).length }))
  return {
    id: 'architecture',
    tier: 1,
    empty: analysis.nodes.length === 0,
    source: analysis.nodes.length > 0 ? 'static-imports' : 'empty',
    domains,
    nodes: analysis.nodes.map((n) => ({ id: n.id, label: basename(n.id), lang: n.lang, fanIn: n.fanIn, fanOut: n.fanOut, inCycle: n.inCycle })),
    edges: analysis.edges.map((e) => ({ from: e.from, to: e.to })),
  }
}

function buildWorkflowDiagram(analysis, featureMap) {
  const fmFlows = Array.isArray(featureMap?.flows) ? featureMap.flows : []
  if (fmFlows.length > 0) {
    const lanes = [...new Set(fmFlows.flatMap((fl) => fl.actors ?? []))]
    const steps = fmFlows.flatMap((fl) => (fl.steps ?? []).map((s, idx) => ({
      flowId: fl.id,
      index: idx,
      feature: s.feature,
      actor: s.actor || 'system',
      action: s.action || s.feature,
    })))
    return { id: 'workflow', tier: 1, empty: steps.length === 0, source: 'feature-map', lanes, flows: fmFlows, steps }
  }
  const entries = analysis.nodes.filter((n) => !isTestFixturePath(n.id) && n.fanIn === 0 && n.fanOut > 0).slice(0, 12)
  return {
    id: 'workflow',
    tier: 1,
    empty: entries.length === 0,
    source: entries.length > 0 ? 'entry-chains' : 'empty',
    lanes: [...new Set(entries.map((e) => e.id.split('/')[0] || 'root'))],
    steps: entries.map((e, i) => ({ index: i, id: e.id, label: basename(e.id), fanOut: e.fanOut })),
  }
}

function buildTreeDiagram(repoRoot, analysis, featureMap) {
  const rootName = String(featureMap?.repoName || featureMap?.project || '').trim() || basename(resolve(repoRoot))
  const rootNode = { name: rootName, path: '', children: new Map(), fileCount: 0 }
  for (const rel of analysis.repoFiles) {
    const parts = posixPath(rel).split('/').filter(Boolean)
    let cur = rootNode
    cur.fileCount += 1
    let acc = ''
    for (let i = 0; i < parts.length; i += 1) {
      const seg = parts[i]
      acc = acc ? `${acc}/${seg}` : seg
      if (!cur.children.has(seg)) {
        cur.children.set(seg, { name: seg, path: acc, isFile: i === parts.length - 1, children: new Map(), fileCount: 0 })
      }
      cur = cur.children.get(seg)
      cur.fileCount += 1
    }
  }
  const serialize = (node, depth = 0) => ({
    name: node.name,
    path: node.path,
    isFile: Boolean(node.isFile),
    fileCount: node.fileCount,
    children: depth >= 6 ? [] : [...node.children.values()].sort((a, b) => a.name.localeCompare(b.name)).map((c) => serialize(c, depth + 1)),
  })
  return {
    id: 'tree',
    tier: 1,
    empty: analysis.repoFiles.length === 0,
    totalFiles: analysis.repoFiles.length,
    root: serialize(rootNode),
  }
}

function extractClassEvidence(repoRoot, nodes, evidenceCache = null) {
  const edges = []
  const seen = new Set()
  const addEdge = (from, to, kind, file) => {
    const f = String(from ?? '').trim()
    const t = String(to ?? '').trim()
    if (!f || !t || f === t || t === 'object' || t === 'Object') return
    const key = `${f}\0${t}\0${kind}`
    if (seen.has(key)) return
    seen.add(key)
    edges.push({ from: f, to: t, kind, file })
  }

  for (const n of nodes) {
    if (isTestFixturePath(n.id)) continue
    let fileEdges
    if (evidenceCache && Object.prototype.hasOwnProperty.call(evidenceCache, n.id)) {
      fileEdges = evidenceCache[n.id]?.classEdges ?? []
    } else {
      const txt = readTextSafe(join(repoRoot, n.id), MAX_ANALYZE_FILE_BYTES)
      fileEdges = txt ? extractFileClassEvidence(n.id, txt) : []
    }
    for (const e of fileEdges) addEdge(e.from, e.to, e.kind, n.id)
  }

  const classNames = [...new Set(edges.flatMap((e) => [e.from, e.to]))].sort()
  const active = edges.length >= 3
  return {
    active,
    reason: active ? `发现 ${edges.length} 条类型继承/接口实现边` : `仅发现 ${edges.length} 条类型边（低于阈值 >=3）`,
    threshold: '>=3 inheritance/interface edges',
    data: { id: 'class', tier: 2, classes: classNames, edges },
  }
}

function isSequenceExcludedPath(rel) {
  const p = posixPath(String(rel || '')).replace(/^\.\//, '')
  return !p || /^\.github(?:\/|$)/i.test(p) || isTestFixturePath(p)
}

function extractSequenceEvidence(analysis, featureMap = null) {
  const adj = new Map()
  for (const e of analysis.edges) {
    if (isSequenceExcludedPath(e.from) || isSequenceExcludedPath(e.to)) continue
    if (!adj.has(e.from)) adj.set(e.from, [])
    adj.get(e.from).push(e.to)
  }
  for (const list of adj.values()) list.sort()

  const fmEntrypoints = new Set()
  for (const f of Array.isArray(featureMap?.features) ? featureMap.features : []) {
    for (const ep of Array.isArray(f?.entrypoints) ? f.entrypoints : []) {
      const norm = posixPath(String(ep ?? '')).replace(/^\.\//, '')
      if (norm) fmEntrypoints.add(norm)
    }
  }

  const fmPriority = (id) => (fmEntrypoints.has(id) ? 0 : 1)
  const entryPriority = (id) => (/(?:route|router|controller|handler|cli|main|index|page|app)/i.test(id) ? 0 : 1)
  const starts = [...analysis.nodes]
    .filter((n) => !isSequenceExcludedPath(n.id) && (adj.get(n.id)?.length ?? 0) > 0)
    .sort((a, b) => (
      (fmPriority(a.id) - fmPriority(b.id))
      || (a.fanIn - b.fanIn)
      || (entryPriority(a.id) - entryPriority(b.id))
      || a.id.localeCompare(b.id)
    ))
    .slice(0, 60)

  let bestChain = []
  const MAX_DEPTH = 8
  let visitBudget = 2000

  const dfs = (cur, path, visited) => {
    if (visitBudget <= 0) return
    visitBudget -= 1
    if (path.length > bestChain.length) bestChain = [...path]
    if (path.length >= MAX_DEPTH) return
    for (const nxt of adj.get(cur) ?? []) {
      if (visited.has(nxt)) continue
      visited.add(nxt)
      path.push(nxt)
      dfs(nxt, path, visited)
      path.pop()
      visited.delete(nxt)
    }
  }

  for (const s of starts) {
    if (visitBudget <= 0) break
    dfs(s.id, [s.id], new Set([s.id]))
  }

  const maxHops = Math.max(0, bestChain.length - 1)
  const steps = []
  for (let i = 0; i < bestChain.length - 1; i += 1) {
    steps.push({ hop: i + 1, from: bestChain[i], to: bestChain[i + 1] })
  }
  const active = maxHops >= 3
  return {
    active,
    reason: active ? `发现最长 ${maxHops} 跳跨参与者调用链` : `最长调用链仅 ${maxHops} 跳（低于阈值 >=3 跳）`,
    threshold: '>=3 cross-participant hops',
    data: { id: 'sequence', tier: 2, maxHops, participants: bestChain, steps },
  }
}

function extractLifecycleEvidence(repoRoot, nodes, evidenceCache = null) {
  const states = new Set()
  const transitions = []
  const seenTrans = new Set()

  const addTransition = (from, to, file) => {
    const f = String(from ?? '').trim()
    const t = String(to ?? '').trim()
    if (!f || !t || f === t) return
    const key = `${f}->${t}`
    if (seenTrans.has(key)) return
    seenTrans.add(key)
    transitions.push({ from: f, to: t, file })
  }

  for (const n of nodes) {
    if (isTestFixturePath(n.id)) continue
    let lc
    if (evidenceCache && Object.prototype.hasOwnProperty.call(evidenceCache, n.id)) {
      lc = evidenceCache[n.id]?.lifecycle ?? null
    } else {
      const txt = readTextSafe(join(repoRoot, n.id), MAX_ANALYZE_FILE_BYTES)
      lc = txt ? extractFileLifecycleEvidence(n.id, txt) : null
    }
    if (!lc) continue
    for (const s of lc.states ?? []) states.add(s)
    for (const tr of lc.transitions ?? []) addTransition(tr.from, tr.to, n.id)
  }

  const stateList = [...states].sort()
  const active = stateList.length >= 2 && transitions.length >= 1
  return {
    active,
    reason: active ? `发现 ${stateList.length} 个状态与 ${transitions.length} 条状态迁移边` : `状态(${stateList.length})或迁移边(${transitions.length})未达激活阈值`,
    threshold: '>=2 states and >=1 transition',
    data: { id: 'lifecycle', tier: 2, states: stateList, transitions },
  }
}

function extractDataflowEvidence(repoRoot, repoFiles) {
  const stages = new Map()
  const edges = []
  const seenEdge = new Set()
  const addStage = (id, source, kind) => {
    const clean = String(id ?? '').trim()
    if (clean && !stages.has(clean)) stages.set(clean, { id: clean, source, kind })
  }
  const addEdge = (from, to, source) => {
    const f = String(from ?? '').trim()
    const t = String(to ?? '').trim()
    if (!f || !t || f === t) return
    const key = `${f}->${t}`
    if (seenEdge.has(key)) return
    seenEdge.add(key)
    edges.push({ from: f, to: t, source })
  }

  const wfFiles = repoFiles.filter((r) => /^\.github\/workflows\/[^/]+\.ya?ml$/i.test(r))
  for (const rel of wfFiles) {
    const txt = readTextSafe(join(repoRoot, rel), MAX_ANALYZE_FILE_BYTES)
    if (!txt) continue
    const lines = txt.split('\n')
    let inJobs = false
    let jobsIndent = -1
    let curJob = null
    let jobIndent = -1
    let inNeedsList = false
    let needsIndent = -1

    for (const raw of lines) {
      const code = raw.replace(/\s+#.*$/, '')
      const trimmed = code.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const indent = code.length - code.trimStart().length

      if (!inJobs) {
        if (/^jobs\s*:\s*$/.test(trimmed)) { inJobs = true; jobsIndent = indent }
        continue
      }
      if (indent <= jobsIndent) { inJobs = false; curJob = null; inNeedsList = false; continue }

      if (jobIndent < 0 || indent === jobIndent) {
        const jm = /^([A-Za-z0-9_-]+)\s*:\s*$/.exec(trimmed)
        if (jm) {
          jobIndent = indent
          curJob = jm[1]
          inNeedsList = false
          addStage(`${rel}:${curJob}`, rel, 'ci-job')
          continue
        }
      }
      if (!curJob || indent <= jobIndent) continue
      if (inNeedsList && indent <= needsIndent) inNeedsList = false

      const needsInline = /^needs\s*:\s*(.+)$/.exec(trimmed)
      if (needsInline) {
        const val = needsInline[1].trim()
        const deps = val.startsWith('[') && val.endsWith(']')
          ? val.slice(1, -1).split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean)
          : [val.replace(/^['"]|['"]$/g, '')].filter(Boolean)
        for (const dep of deps) {
          addStage(`${rel}:${dep}`, rel, 'ci-job')
          addEdge(`${rel}:${dep}`, `${rel}:${curJob}`, rel)
        }
        continue
      }
      if (/^needs\s*:\s*$/.test(trimmed)) { inNeedsList = true; needsIndent = indent; continue }
      if (inNeedsList) {
        const item = /^-\s+([A-Za-z0-9_-]+)/.exec(trimmed)
        if (item) {
          addStage(`${rel}:${item[1]}`, rel, 'ci-job')
          addEdge(`${rel}:${item[1]}`, `${rel}:${curJob}`, rel)
        }
      }
    }
  }

  for (const rel of repoFiles.filter((r) => /(?:^|\/)Dockerfile(?:\.[A-Za-z0-9_-]+)?$/i.test(r))) {
    const txt = readTextSafe(join(repoRoot, rel), MAX_ANALYZE_FILE_BYTES)
    if (!txt) continue
    const knownStages = new Set()
    let stageIndex = 0
    let currentStage = null
    const pendingRefs = []
    for (const rawLine of txt.replace(/\r\n/g, '\n').split('\n')) {
      const trimmed = rawLine.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const fromM = /^FROM\s+(?:--\S+\s+)*\S+(?:\s+AS\s+([A-Za-z0-9_.-]+))?/i.exec(trimmed)
      if (fromM) {
        currentStage = fromM[1] || `stage-${stageIndex}`
        stageIndex += 1
        knownStages.add(currentStage)
        addStage(`${rel}:${currentStage}`, rel, 'docker-stage')
        continue
      }
      if (!currentStage) continue
      for (const cm of trimmed.matchAll(/--from=([A-Za-z0-9_.-]+)/gi)) {
        pendingRefs.push({ from: cm[1], to: currentStage })
      }
    }
    for (const ref of pendingRefs) {
      if (knownStages.has(ref.from) && ref.from !== ref.to) {
        addEdge(`${rel}:${ref.from}`, `${rel}:${ref.to}`, rel)
      }
    }
  }

  const stageList = [...stages.values()]
  const active = stageList.length >= 2 && edges.length >= 1
  return {
    active,
    reason: active ? `发现 ${stageList.length} 个管道/CI 阶段与 ${edges.length} 条依赖边` : `仅发现 ${stageList.length} 个阶段与 ${edges.length} 条依赖边（低于阈值）`,
    threshold: '>=2 stages and >=1 dependency edge',
    data: { id: 'dataflow', tier: 2, stages: stageList, edges },
  }
}

function normHexSha(sha) {
  const s = String(sha ?? '').trim().toLowerCase()
  return /^[0-9a-f]{7,40}$/.test(s) ? s : ''
}

function isSameCommitSha(a, b) {
  if (!a || !b) return false
  return a === b || (a.length >= 7 && b.length >= 7 && (a.startsWith(b) || b.startsWith(a)))
}

function compareChronoEvents(a, b) {
  const ta = a?.date ? Date.parse(String(a.date)) : NaN
  const tb = b?.date ? Date.parse(String(b.date)) : NaN
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb
  return String(a?.date ?? '').localeCompare(String(b?.date ?? ''))
    || (a.kind === 'tag' ? 0 : 1) - (b.kind === 'tag' ? 0 : 1)
    || String(a?.id ?? '').localeCompare(String(b?.id ?? ''))
}

const CHANGELOG_FILE_RE = /^(?:changelog|changes|history|releases)\.md$/i
const CHANGELOG_SKIP_HEADING_RE = /^(?:unreleased|changelog|change\s*log|history|releases?)$/i
const CHANGELOG_VERSION_RE = /^v?\d+\.\d+(?:\.\d+)?(?:[-+][A-Za-z0-9._-]+)?$/i

function parseChangelogFallbackEvents(repoRoot, repoFiles) {
  if (!repoRoot) return null
  const candidates = Array.isArray(repoFiles)
    ? repoFiles.filter((r) => !r.includes('/') && CHANGELOG_FILE_RE.test(r)).sort((a, b) => (/^changelog\.md$/i.test(a) ? -1 : (/^changelog\.md$/i.test(b) ? 1 : a.localeCompare(b))))
    : ['CHANGELOG.md', 'CHANGES.md', 'HISTORY.md', 'RELEASES.md']
  for (const rel of candidates) {
    const text = readTextSafe(join(repoRoot, rel), MAX_ANALYZE_FILE_BYTES)
    if (!text) continue
    const lines = text.replace(/\r\n/g, '\n').split('\n')
    const rawItems = []
    let cur = null
    for (const rawLine of lines) {
      const hm = /^#{1,2}\s+(.+)$/.exec(rawLine.trim())
      if (hm) {
        if (cur) rawItems.push(cur)
        cur = null
        const heading = hm[1].trim()
        const tokM = /^\[?([^\]\s()]+)\]?/.exec(heading)
        const ver = tokM?.[1]?.trim() ?? ''
        if (!ver || CHANGELOG_SKIP_HEADING_RE.test(ver) || !CHANGELOG_VERSION_RE.test(ver)) continue
        const dateM = /\b(\d{4}-\d{2}-\d{2})\b/.exec(heading)
        cur = { id: ver, date: dateM?.[1] ?? '', summary: '' }
        continue
      }
      if (cur && !cur.summary) {
        const bullet = rawLine.trim().replace(/^[-*+]\s+/, '').trim()
        if (bullet && !/^#{1,6}\s+/.test(bullet)) {
          cur.summary = bullet.slice(0, 80)
        }
      }
    }
    if (cur) rawItems.push(cur)
    if (rawItems.length < 2) continue
    const hasDates = rawItems.some((x) => Boolean(x.date))
    const ordered = hasDates ? [...rawItems].sort(compareChronoEvents) : [...rawItems].reverse()
    const events = ordered.map((item) => ({
      kind: 'tag',
      id: item.id,
      date: item.date,
      sha: '',
      label: item.summary ? `${item.id} · ${item.summary}` : item.id,
      ...(item.summary ? { commitSubject: item.summary } : {}),
    }))
    return { sourceFile: rel, events }
  }
  return null
}

export function extractTimelineEvidence(analysis, { repoRoot = null } = {}) {
  const hasMainline = Boolean(analysis?.mainline && Array.isArray(analysis.mainline.milestones))
  const sourceMode = hasMainline ? String(analysis.mainline.mode || 'merge') : 'merge'
  const rawMilestones = hasMainline ? analysis.mainline.milestones : (Array.isArray(analysis?.merges) ? analysis.merges : [])
  const rawTags = Array.isArray(analysis?.tags) ? analysis.tags : []

  const milestoneShas = rawMilestones.map((m) => normHexSha(m?.sha))
  const absorbedMilestoneIdx = new Set()
  const events = []

  for (let i = 0; i < rawTags.length; i += 1) {
    const t = rawTags[i]
    const tagName = String(t?.name || '').trim()
    if (!tagName) continue
    const tagSha = normHexSha(t?.sha)
    let matchedIdx = -1
    if (tagSha) {
      for (let j = 0; j < rawMilestones.length; j += 1) {
        if (isSameCommitSha(tagSha, milestoneShas[j])) {
          matchedIdx = j
          break
        }
      }
    }
    const matched = matchedIdx >= 0 ? rawMilestones[matchedIdx] : null
    if (matchedIdx >= 0) absorbedMilestoneIdx.add(matchedIdx)
    const tagSub = String(t?.subject || '').trim()
    const mSub = String(matched?.subject || '').trim()
    const baseSub = tagSub || mSub
    const label = !baseSub
      ? tagName
      : (baseSub.startsWith(tagName) ? baseSub : `${tagName} · ${baseSub}`)
    const commitSubject = mSub || (tagSub && tagSub !== tagName ? tagSub : '')
    events.push({
      kind: 'tag',
      id: tagName,
      date: t?.date || matched?.date || '',
      sha: matched?.sha || t?.sha || '',
      label,
      ...(commitSubject ? { commitSubject } : {}),
    })
  }

  const msKind = sourceMode === 'first-parent' ? 'commit' : 'merge'
  for (let j = 0; j < rawMilestones.length; j += 1) {
    if (absorbedMilestoneIdx.has(j)) continue
    const m = rawMilestones[j]
    const sha = String(m?.sha || '').trim()
    const id = sha || `ms-${j + 1}`
    const sub = String(m?.subject || '').trim()
    events.push({
      kind: msKind,
      id,
      date: m?.date || '',
      sha,
      label: sub || `${msKind} ${id}`,
    })
  }

  events.sort(compareChronoEvents)
  const totalMainlineCommits = hasMainline ? Number(analysis.mainline.totalCommits ?? rawMilestones.length) : rawMilestones.length
  const totalMainlineMerges = hasMainline ? Number(analysis.mainline.totalMerges ?? 0) : rawMilestones.length
  const totalMainlineMilestones = hasMainline ? Number(analysis.mainline.totalMilestones ?? rawMilestones.length) : rawMilestones.length
  const mergedSameShaCount = absorbedMilestoneIdx.size
  const unshownOlder = Math.max(0, totalMainlineMilestones - rawMilestones.length)
  const stats = {
    totalMainlineMilestones,
    totalMainlineCommits,
    totalMainlineMerges,
    totalTags: rawTags.length,
    mergedSameShaCount,
    totalEvents: events.length + unshownOlder,
  }

  const active = events.length >= 2
  if (!active) {
    const resolvedRoot = repoRoot || analysis?.repoRoot || null
    const clFallback = parseChangelogFallbackEvents(resolvedRoot, analysis?.repoFiles)
    if (clFallback && clFallback.events.length >= 2) {
      const clStats = {
        ...stats,
        totalTags: clFallback.events.length,
        totalEvents: clFallback.events.length,
        sourceFile: clFallback.sourceFile,
      }
      return {
        active: true,
        reason: `浅克隆降级：从 ${clFallback.sourceFile} 解析到 ${clFallback.events.length} 个版本节`,
        threshold: 'deduped timeline events >= 2',
        data: { id: 'timeline', tier: 2, sourceMode: 'changelog-fallback', stats: clStats, events: clFallback.events },
      }
    }
  }
  return {
    active,
    reason: active
      ? `发现 ${stats.totalEvents} 条主线里程碑与版本标签（去重后 ${events.length} 条）`
      : `仅发现 ${events.length} 条标签/主线记录（低于阈值 >=2）`,
    threshold: 'deduped timeline events >= 2',
    data: { id: 'timeline', tier: 2, sourceMode, stats, events },
  }
}

function extractWaterfallEvidence(telemetrySpans) {
  if (!Array.isArray(telemetrySpans) || telemetrySpans.length === 0) {
    return {
      active: false,
      reason: '未提供真实实测 telemetrySpans（Tier 3 绝不伪造耗时）',
      threshold: 'non-empty validated telemetrySpans',
      data: null,
    }
  }
  const valid = []
  for (const sp of telemetrySpans) {
    if (!sp || typeof sp !== 'object') continue
    const id = String(sp.id ?? '').trim()
    const label = String(sp.label ?? '').trim()
    const startMs = Number(sp.startMs)
    const durationMs = Number(sp.durationMs)
    if (!id || !label || !Number.isFinite(startMs) || startMs < 0 || !Number.isFinite(durationMs) || durationMs < 0) {
      continue
    }
    valid.push({ id, label, startMs, durationMs, endMs: startMs + durationMs })
  }
  const active = valid.length > 0
  return {
    active,
    reason: active ? `载入 ${valid.length} 条实测遥测 span` : '传入 telemetrySpans 均未通过非负有限数值校验',
    threshold: 'non-empty validated telemetrySpans',
    data: active ? { id: 'waterfall', tier: 3, spans: valid, totalMs: Math.max(...valid.map((s) => s.endMs)) } : null,
  }
}

/**
 * 同步 3 层 10 类图表静态证据抽取主入口：返回 `{ activeTabs, skippedTabs, diagrams }`，确保零空 Tab。
 */
export function extractMultiDiagramEvidenceSync(repoRoot, {
  analysis = null,
  featureMap = null,
  telemetrySpans = null,
  cacheRoot = null,
  useCache = true,
} = {}) {
  const root = resolve(String(repoRoot || process.cwd()))
  const resolvedAnalysis = analysis ?? analyzeRepoStaticSync(root, { cacheRoot, useCache })
  const fmLoaded = featureMap ? { data: featureMap } : readFeatureMapSafe(root)
  const fmData = fmLoaded?.data ?? null
  const evidenceCache = resolvedAnalysis.evidenceCache ?? null

  const activeTabs = []
  const skippedTabs = []
  const diagrams = {}

  const tier1Diagrams = {
    architecture: buildArchitectureDiagram(resolvedAnalysis, fmData),
    workflow: buildWorkflowDiagram(resolvedAnalysis, fmData),
    tree: buildTreeDiagram(root, resolvedAnalysis, fmData),
  }
  for (const id of DIAGRAM_TIERS.tier1) {
    const diag = tier1Diagrams[id]
    if (diag && !diag.empty) {
      diagrams[id] = diag
      activeTabs.push({ id, tier: 1, title: DIAGRAM_TITLES[id], reason: 'Tier 1 常驻视图' })
    } else {
      skippedTabs.push({
        id,
        tier: 1,
        title: DIAGRAM_TITLES[id],
        reason: `${DIAGRAM_TITLES[id]}当前无可渲染节点或文件（空视图不展示）`,
        threshold: 'non-empty static or feature-map evidence',
      })
    }
  }

  const tier2Results = {
    erd: extractErdEvidence(root, resolvedAnalysis.repoFiles, { evidenceCache }),
    class: extractClassEvidence(root, resolvedAnalysis.nodes, evidenceCache),
    sequence: extractSequenceEvidence(resolvedAnalysis, fmData),
    lifecycle: extractLifecycleEvidence(root, resolvedAnalysis.nodes, evidenceCache),
    dataflow: extractDataflowEvidence(root, resolvedAnalysis.repoFiles),
    timeline: extractTimelineEvidence(resolvedAnalysis, { repoRoot: root }),
  }
  for (const id of DIAGRAM_TIERS.tier2) {
    const res = tier2Results[id]
    if (res.active) {
      diagrams[id] = res.data
      activeTabs.push({ id, tier: 2, title: DIAGRAM_TITLES[id], reason: res.reason })
    } else {
      skippedTabs.push({ id, tier: 2, title: DIAGRAM_TITLES[id], reason: res.reason, threshold: res.threshold })
    }
  }

  const wf = extractWaterfallEvidence(telemetrySpans)
  if (wf.active) {
    diagrams.waterfall = wf.data
    activeTabs.push({ id: 'waterfall', tier: 3, title: DIAGRAM_TITLES.waterfall, reason: wf.reason })
  } else {
    skippedTabs.push({ id: 'waterfall', tier: 3, title: DIAGRAM_TITLES.waterfall, reason: wf.reason, threshold: wf.threshold })
  }

  return { activeTabs, skippedTabs, diagrams }
}

/**
 * 3 层 10 类图表静态证据抽取主入口（异步）：返回 `{ activeTabs, skippedTabs, diagrams }`，确保零空 Tab。
 */
export async function extractMultiDiagramEvidence(repoRoot, {
  analysis = null,
  featureMap = null,
  telemetrySpans = null,
  cacheRoot = null,
  useCache = true,
} = {}) {
  const root = resolve(String(repoRoot || process.cwd()))
  const resolvedAnalysis = analysis ?? await analyzeRepoStatic(root, { cacheRoot, useCache })
  return extractMultiDiagramEvidenceSync(root, {
    analysis: resolvedAnalysis,
    featureMap,
    telemetrySpans,
    cacheRoot,
    useCache,
  })
}
