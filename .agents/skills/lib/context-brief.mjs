/**
 * context-brief.mjs —— 常青文档目录（evergreenToc）、Top-N 按需切片（relatedSlices）与
 * feature-map 业务流/验证工具的只读装配内核（Fail-Soft 降级，零第三方依赖）。
 */

import { existsSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'

import { quoteCliArg } from './cli.mjs'
import { parseDocFrontmatter } from './doc-frontmatter.mjs'
import { locateTopSlicesForPaths } from './doc-locator.mjs'
import { matchFeatureMapForPaths, readFeatureMapStatus, sliceFeatureMapContext } from './feature-map.mjs'
import { canonicalPath, readTextSafe } from './git.mjs'
import { normRel, uniqStrings } from './git-core.mjs'
import { indexMarkdownSections } from './markdown-scan.mjs'
import { discoverEvergreenDocs, resolveAuthoritativeTddPath } from './profile.mjs'
import { formatSkillCliCommand } from './runtime-cmd.mjs'

function buildDocLocateCmd(relPath, sectionTitle = null, repoRoot = null) {
  const base = formatSkillCliCommand(repoRoot, 'locate', `--file ${quoteCliArg(relPath, { always: true })}`, { quoteScript: false })
  if (!sectionTitle) return base
  const sec = sectionTitle.length > 44 ? sectionTitle.slice(0, 40).trimEnd() : sectionTitle
  return `${base} --section ${quoteCliArg(sec, { always: true })}`
}

/** 从规划文档抽取「影响路径」/ `scope_files` 声明的源码或配置相对路径。 */
export function extractDocPaths(text) {
  const body = String(text ?? '').replace(/\r\n/g, '\n')
  if (!body) return []
  const parts = []
  const section = /^##[^\n]*(?:影响路径|影响范围|涉及文件|改动路径)[^\n]*\n([\s\S]*?)(?=^##\s|$(?![\s\S]))/m.exec(body)?.[1]
  if (section) parts.push(section)
  const inline = /^-\s*\*\*(?:影响路径|影响范围|涉及文件|改动路径)\*\*\s*[:：]\s*(.+)$/gm
  for (const m of body.matchAll(inline)) parts.push(m[1])

  const fm = parseDocFrontmatter(body)
  const found = []
  for (const s of Array.isArray(fm?.data?.scope_files) ? fm.data.scope_files : []) {
    const rel = normRel(s)
    if (rel && !/[*?{}]/.test(rel) && !/\s/.test(rel)) found.push(rel)
  }
  for (const part of parts) {
    for (const m of part.matchAll(/`([^`\n]+)`/g)) {
      const rel = normRel(m[1])
      if (!/[/\\]/.test(rel) || /^(?:TODO|TBD)$/i.test(rel) || /[*?{}\s]/.test(rel)) continue
      if (/^(?:\.agents|node_modules|dist|build)\//.test(rel)) continue
      found.push(rel)
    }
  }
  return [...new Set(found)]
}

/** 从任务的 SPEC/Todo/PRD 文档提取影响路径与关键词种子（只读 Fail-Soft）。 */
export function extractDocBriefSeeds(docRoots, docRels = []) {
  const roots = (Array.isArray(docRoots) ? docRoots : [docRoots]).filter(Boolean)
  const paths = []
  const keywords = []
  for (const rel of uniqStrings(docRels)) {
    const text = roots.map((r) => join(r, rel)).filter(existsSync).map((abs) => readTextSafe(abs) ?? '').find(Boolean) ?? ''
    if (!text) continue
    for (const p of extractDocPaths(text)) if (!paths.includes(p)) paths.push(p)
    const title = parseDocFrontmatter(text)?.data?.title
    if (typeof title === 'string' && title.trim()) keywords.push(title.trim())
  }
  return { paths, keywords: uniqStrings(keywords) }
}

function emptyBrief(warning = null) {
  return {
    evergreenToc: [], otherEvergreenDocs: [], totalEvergreenDocs: 0, relatedSlices: [],
    featureMap: {
      exists: false, corrupt: false, warning, totalFeaturesCount: 0,
      matchedFeatures: [], businessFlows: [], verificationTools: [], testRefs: [],
      featureOverview: [], domainSummary: [], upstream: [], downstream: [], matchedFlows: [],
    },
    docGraph: null,
  }
}

function scoreEvergreenPriority(doc, normPaths, kwTokens) {
  const rel = doc.path
  const low = rel.toLowerCase()
  let score = normPaths.includes(rel) ? 120 : 0
  if (low.endsWith('/agents.md')) {
    const pkgDir = rel.slice(0, -'AGENTS.md'.length)
    score += normPaths.some((p) => p.startsWith(pkgDir)) ? 110 : 5
  }
  const dirPrefixes = new Set()
  for (const p of normPaths) {
    const segs = p.split('/')
    for (let i = 1; i < segs.length; i += 1) dirPrefixes.add(`${segs.slice(0, i).join('/')}/`)
    const stem = basename(p).replace(/\.[^.]+$/, '').toLowerCase()
    if (stem.length >= 3 && low.includes(stem)) score += 45
  }
  if ([...dirPrefixes].some((pref) => rel.startsWith(pref))) score += 50
  if (kwTokens.some((kw) => kw.length >= 3 && low.includes(kw))) score += 25
  if (doc.source === 'profile' || doc.source === 'frontmatter') score += 30
  else if (doc.source === 'entry-link') score += 20
  if (low === 'docs/tdd.md') score += 18
  else if (low === 'architecture.md' || low === 'docs/architecture.md') score += 14
  else if (low.endsWith('-tdd.md')) score += 12
  return score
}

/** 构建统一只读上下文简报（evergreenToc + Top-N relatedSlices + featureMap）。 */
export function buildContextBrief(repoRoot, {
  paths = [], keywords = [], excludeFiles = [], limit = 3, budgetLines = 48,
  maxEvergreenDocs = 4, maxHeadings = 10, maxDomains = 6, maxNeighbors = 6,
  maxFlows = 6, role = 'implementer', profile = null, knownClean = false, extraDocFiles = null, light = false,
} = {}) {
  if (!repoRoot) return emptyBrief()
  let root
  try {
    root = canonicalPath(repoRoot)
    if (!existsSync(root) || !statSync(root).isDirectory()) return emptyBrief()
  } catch { return emptyBrief() }

  const normPaths = uniqStrings((paths ?? []).map(normRel))
  const normExcludes = new Set(uniqStrings([...(excludeFiles ?? []), 'AGENTS.md'].map(normRel)))
  const authTddPath = (() => { try { return normRel(resolveAuthoritativeTddPath(root, profile?.decisions) ?? '') } catch { return '' } })()
  const cleanKeywords = uniqStrings(keywords)
  const kwTokens = cleanKeywords.flatMap((k) => k.toLowerCase().split(/[\s,，;；/]+/)).filter((t) => t.length >= 2)

  const byPath = new Map()
  let docGraphSummary = null
  const docCache = {}
  const addEvergreen = (rawPath, source, family = '', stem = '') => {
    const p = normRel(rawPath)
    if (p && !normExcludes.has(p) && !byPath.has(p)) byPath.set(p, { path: p, source, family, stem })
  }
  if (light) {
    if (authTddPath && existsSync(join(root, authTddPath))) addEvergreen(authTddPath, 'convention', 'tdd', 'tdd')
    for (const rawEv of profile?.evergreenDocs ?? []) {
      const p = normRel(rawEv)
      if (p && !/[*?]/.test(p) && /\.(?:md|mdx)$/i.test(p) && existsSync(join(root, p))) addEvergreen(p, 'profile')
    }
    for (const cand of ['ARCHITECTURE.md', 'docs/ARCHITECTURE.md']) if (existsSync(join(root, cand))) addEvergreen(cand, 'convention', 'architecture', 'architecture')
  } else {
    try {
      const ev = discoverEvergreenDocs(root, { ...(profile ? { profile } : {}), outCache: docCache })
      for (const d of ev?.markdownDocs ?? []) addEvergreen(d?.path, d.source ?? 'convention', d.family ?? '', d.stem ?? '')
      for (const u of ev?.docGraph?.unaccountedDocs ?? []) addEvergreen(u?.path, 'unaccounted', u.stem ?? '', u.stem ?? '')
      const dg = ev?.docGraph
      if (dg) {
        for (const ent of dg.accounted?.entry ?? []) {
          if (/\/agents\.md$/i.test(ent?.path ?? '')) addEvergreen(ent.path, 'sub-agents', 'agents', 'agents')
        }
        docGraphSummary = {
          entryCount: dg.accounted.entry.length, authorityCount: dg.accounted.registeredAuthority.length,
          unaccountedCount: dg.accounted.unaccounted.length,
          nonMarkdownAuthorities: (dg.nonMarkdownDocs ?? []).map((d) => d.path).slice(0, 8),
          unaccountedDocs: (dg.unaccountedDocs ?? []).map((d) => d.path).slice(0, 8),
          brokenLinksCount: (dg.brokenLinks ?? []).length, brokenAnchorsCount: (dg.brokenAnchors ?? []).length,
          anchorWarningsCount: (dg.anchorWarnings ?? []).length, cyclesCount: (dg.cycles ?? []).length,
          redirectChainsCount: (dg.redirectChains ?? []).length, orphansCount: (dg.orphans ?? []).length,
        }
      }
    } catch { /* Fail-Soft */ }
  }

  const sortedEvergreen = [...byPath.values()].sort((a, b) => {
    if (authTddPath) {
      if (a.path === authTddPath && b.path !== authTddPath) return -1
      if (b.path === authTddPath && a.path !== authTddPath) return 1
    }
    const diff = scoreEvergreenPriority(b, normPaths, kwTokens) - scoreEvergreenPriority(a, normPaths, kwTokens)
    return diff !== 0 ? diff : a.path.localeCompare(b.path)
  })

  const maxDocs = Math.max(0, Number(maxEvergreenDocs) || 0)
  const maxHeads = Math.max(0, Number(maxHeadings) || 0)
  const evergreenToc = []
  const reusedTextCache = docCache.textCache instanceof Map ? docCache.textCache : null
  for (const doc of sortedEvergreen.slice(0, maxDocs)) {
    try {
      const cached = reusedTextCache?.get(doc.path)
      const abs = join(root, doc.path)
      const text = cached !== undefined ? cached : (existsSync(abs) ? readTextSafe(abs, 512 * 1024) : undefined)
      if (!text) continue
      const allH2 = indexMarkdownSections(text).filter((s) => s.level === 2)
      evergreenToc.push({
        path: doc.path, source: doc.source,
        headings: allH2.slice(0, maxHeads).map((s) => ({ title: s.title, line: s.startLine })),
        sectionCount: allH2.length, locateCommand: buildDocLocateCmd(doc.path, null, root),
      })
    } catch { /* Fail-Soft */ }
  }
  const otherEvergreenDocs = sortedEvergreen.slice(maxDocs, maxDocs + 12).map((d) => d.path)

  let relatedSlices = []
  if (!light) {
    try {
      const preloadedFiles = docCache.fileSet instanceof Set && Array.isArray(extraDocFiles) ? [...docCache.fileSet, ...extraDocFiles] : null
      const rawSlices = locateTopSlicesForPaths(root, {
        paths: normPaths, keywords: cleanKeywords, excludeFiles: [...normExcludes],
        priorityFiles: sortedEvergreen.map((d) => d.path), limit, budgetLines, knownClean,
        textCache: reusedTextCache, preloadedFiles,
      })
      relatedSlices = (rawSlices ?? []).map(({ absPath, relPath, kind, section, startLine, endLine, score, summary, locateCommand }) => (
        { absPath, relPath, kind, section, startLine, endLine, score, summary, locateCommand }
      ))
    } catch { relatedSlices = [] }
  }

  let featureMap = emptyBrief().featureMap
  try {
    const fm = matchFeatureMapForPaths(root, normPaths, cleanKeywords)
    const status = fm.exists && !fm.corrupt ? readFeatureMapStatus(root) : null
    const allFeatures = status && !status.corrupt && Array.isArray(status.featureMap?.features) ? status.featureMap.features : []
    const matchedFeatures = (fm.matchedFeatures ?? []).map((f) => ({
      id: f.id, name: f.name, ...(f.domain ? { domain: f.domain } : {}),
      matchedBy: f.matchedBy ?? [], matchedFiles: f.matchedFiles ?? [],
      businessFlows: f.businessFlows ?? [], testRefs: f.testRefs ?? [],
    }))
    const topo = fm.exists && !fm.corrupt && status?.featureMap
      ? sliceFeatureMapContext(status.featureMap, { matchedFeatureIds: matchedFeatures.map((f) => f.id), keywords: cleanKeywords, role, maxDomains, maxNeighbors, maxFlows })
      : { domainSummary: [], upstream: [], downstream: [], matchedFlows: [] }
    const featureOverview = fm.exists && !fm.corrupt && matchedFeatures.length === 0 && allFeatures.length > 0
      ? allFeatures.slice(0, 8).map((f) => ({ id: f.id, name: f.name, entrypoints: (f.entrypoints ?? []).slice(0, 3), businessFlows: (f.businessFlows ?? []).slice(0, 2) }))
      : []
    featureMap = {
      exists: Boolean(fm.exists), corrupt: Boolean(fm.corrupt), warning: fm.warning ?? null,
      totalFeaturesCount: allFeatures.length, matchedFeatures, businessFlows: fm.businessFlows ?? [],
      verificationTools: (fm.verificationTools ?? []).map((t) => ({
        id: t.id, featureId: t.featureId ?? null, featureName: t.featureName ?? null,
        kind: t.kind, command: t.command ?? null, scriptPath: t.scriptPath ?? null, riskLevel: t.riskLevel ?? 'medium',
      })),
      testRefs: fm.testRefs ?? [], featureOverview,
      domainSummary: topo.domainSummary, upstream: topo.upstream, downstream: topo.downstream, matchedFlows: topo.matchedFlows,
    }
  } catch { featureMap = emptyBrief().featureMap }

  return { evergreenToc, otherEvergreenDocs, totalEvergreenDocs: sortedEvergreen.length, relatedSlices, featureMap, docGraph: docGraphSummary }
}

/** 将 contextBrief 格式化为有界紧凑的文本行数组。 */
export function formatContextBriefLines(brief, {
  title = '--- Context Brief (Evergreen Docs & Feature Map) ---',
  maxSlices = 3, maxFlows = 6, maxTools = 4, maxDomains = 6, maxNeighbors = 6,
  role = 'implementer', includeFeatureMap = true, repoRoot = null,
} = {}) {
  if (!brief || typeof brief !== 'object') return []
  const toc = Array.isArray(brief.evergreenToc) ? brief.evergreenToc : []
  const others = Array.isArray(brief.otherEvergreenDocs) ? brief.otherEvergreenDocs : []
  const slices = (Array.isArray(brief.relatedSlices) ? brief.relatedSlices : []).slice(0, Math.max(0, maxSlices))
  const fm = brief.featureMap ?? null
  const hasFm = Boolean(includeFeatureMap && fm && (fm.exists || fm.corrupt))
  if (toc.length === 0 && others.length === 0 && slices.length === 0 && !hasFm) return []

  const lines = [title]
  for (const doc of toc) {
    const hSummary = (doc.headings ?? []).length > 0 ? doc.headings.map((h) => `${h.title}(L${h.line})`).join(' | ') : '(no ## headings)'
    lines.push(`  Evergreen [${doc.source}] ${doc.path}: ${hSummary}`, `    cmd: ${doc.locateCommand}`)
  }
  if (others.length > 0) {
    const total = Number(brief.totalEvergreenDocs) || (toc.length + others.length)
    const hasThinCmd = !repoRoot && [...toc, ...slices].some((x) => String(x?.locateCommand ?? '').includes('pf-run.mjs'))
    const locateSample = hasThinCmd ? 'node ".agents/skills/pf-run.mjs" locate --file <path>' : formatSkillCliCommand(repoRoot, 'locate', '--file <path>', { quoteScript: false })
    lines.push(`  Other Evergreen (${total} total): ${others.join(', ')} (run: ${locateSample})`)
  }
  if (slices.length > 0) {
    lines.push(`  Related Slices (${slices.length}):`)
    for (const s of slices) {
      const sum = s.summary ? ` — ${s.summary.length > 80 ? `${s.summary.slice(0, 77)}...` : s.summary}` : ''
      lines.push(`    - ${s.relPath}:${s.startLine}-${s.endLine}${s.section ? ` (${s.section})` : ''}${sum}`, `      cmd: ${s.locateCommand}`)
    }
  }
  if (hasFm) {
    if (fm.corrupt) {
      lines.push(`  Feature Map: CORRUPT (${fm.warning ?? 'invalid JSON'})`)
    } else {
      const domains = (fm.domainSummary ?? []).slice(0, Math.max(0, maxDomains))
      const upstream = (fm.upstream ?? []).slice(0, Math.max(0, maxNeighbors))
      const downstream = (fm.downstream ?? []).slice(0, Math.max(0, maxNeighbors))
      const topoFlows = (fm.matchedFlows ?? []).slice(0, Math.min(6, Math.max(0, maxFlows)))
      const flows = (fm.businessFlows ?? []).slice(0, Math.max(0, maxFlows))
      const tools = (fm.verificationTools ?? []).slice(0, Math.max(0, maxTools))
      const sections = {
        domains: () => domains.length && lines.push(`  Domains (${domains.length}): ${domains.map((d) => `${d.id}(${d.featureCount}${d.matchedCount ? `/${d.matchedCount}*` : ''})`).join(', ')}`),
        neighbors: () => {
          if (upstream.length) lines.push(`  Upstream (${upstream.length}): ${upstream.map((n) => `${n.id}${n.entrypoint ? `[${n.entrypoint}]` : ''}`).join(', ')}`)
          if (downstream.length) lines.push(`  Downstream (${downstream.length}): ${downstream.map((n) => `${n.id}${n.entrypoint ? `[${n.entrypoint}]` : ''}`).join(', ')}`)
        },
        topo: () => { if (topoFlows.length) { lines.push(`  Topology Flows (${topoFlows.length}):`); topoFlows.forEach((mf) => lines.push(`    - ${mf.summary}`)) } },
        flowsTools: () => {
          if (flows.length) { lines.push(`  Business Flows (${fm.businessFlows.length}):`); flows.forEach((bf) => lines.push(`    - ${bf}`)) }
          if (tools.length) { lines.push(`  Verification Tools (${fm.verificationTools.length}):`); tools.forEach((vt) => lines.push(`    - [${vt.id}] (${vt.riskLevel ?? 'medium'}) ${vt.command || vt.scriptPath || '(no cmd)'}`)) }
        },
      }
      const archFocused = ['explore', 'plan', 'critique', 'critic'].includes(role)
      for (const key of (archFocused ? ['domains', 'topo', 'neighbors', 'flowsTools'] : ['neighbors', 'flowsTools', 'topo', 'domains'])) sections[key]()
      if ((fm.matchedFeatures?.length ?? 0) === 0 && (fm.featureOverview?.length ?? 0) > 0) {
        lines.push(`  Feature Map Overview (${fm.totalFeaturesCount ?? fm.featureOverview.length} features, no exact path match):`)
        for (const ov of fm.featureOverview.slice(0, 6)) lines.push(`    - ${ov.id} (${ov.name})${ov.entrypoints?.length ? ` [${ov.entrypoints.join(', ')}]` : ''}`)
      }
    }
  }
  return lines
}
