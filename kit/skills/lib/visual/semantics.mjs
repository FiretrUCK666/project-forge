/**
 * visual/semantics.mjs —— 视觉语义层核心原语：
 * 8 类通用角色分类器、图例汇总、静态导入边模块聚合、多跳下游波及链（H0 -> H1 -> H2）、
 * Git 机器真相文件增删改判定与正交边标签避障定位器。
 *
 * 严格零第三方依赖、单源复用 `displayWidth` / `git-core.mjs`，零循环导入（SCC = 0）。
 */

import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { normRel, posixPath } from '../git-core.mjs'
import { readGitIndexPathsFast, resolveGitDirFast } from '../git-fast.mjs'
import { displayWidth } from '../markdown-scan.mjs'
import { gitExecSyncSafe } from '../static-analyzer-git.mjs'

export const EDGE_LABEL_DENSE_THRESHOLD = 18

export const ROLE_DEFINITIONS = Object.freeze([
  { id: 'ui', label: '视图 / UI', labelEn: 'UI / View', icon: 'ui', palette: 'sky' },
  { id: 'entry', label: '入口 / 接口', labelEn: 'Entry / API', icon: 'entry', palette: 'indigo' },
  { id: 'service', label: '服务 / 编排', labelEn: 'Service / Flow', icon: 'service', palette: 'teal' },
  { id: 'data', label: '数据 / 存储', labelEn: 'Data / Storage', icon: 'data', palette: 'amber' },
  { id: 'cli', label: 'CLI / 工具', labelEn: 'CLI / Tool', icon: 'cli', palette: 'violet' },
  { id: 'gate', label: '门禁 / 验证', labelEn: 'Gate / Verify', icon: 'gate', palette: 'emerald' },
  { id: 'external', label: '外部 / 集成', labelEn: 'External / Adapter', icon: 'external', palette: 'rose' },
  { id: 'core', label: '核心库', labelEn: 'Core Library', icon: 'core', palette: 'slate' },
])

const ROLE_BY_ID = new Map(ROLE_DEFINITIONS.map((r) => [r.id, r]))
const CUSTOM_PALETTES = Object.freeze(['indigo', 'teal', 'amber', 'sky', 'rose', 'emerald', 'violet', 'slate'])

export const ROLE_ICON_SYMBOLS = Object.freeze({
  ui: '<symbol id="pf-ico-ui" viewBox="0 0 16 16"><rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M2 6h12M6.5 6v7.5"/></symbol>',
  entry: '<symbol id="pf-ico-entry" viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5"/><path d="M2.5 8h11M8 2.5a8 8 0 0 1 0 11M8 2.5a8 8 0 0 0 0 11"/></symbol>',
  service: '<symbol id="pf-ico-service" viewBox="0 0 16 16"><path d="M8 2l5 2.8v6.4L8 14l-5-2.8V4.8z"/><path d="M8 8l5-3.2M8 8v6M8 8L3 4.8"/></symbol>',
  data: '<symbol id="pf-ico-data" viewBox="0 0 16 16"><ellipse cx="8" cy="4.2" rx="5" ry="2"/><path d="M3 4.2v7.6c0 1.1 2.2 2 5 2s5-.9 5-2V4.2M3 8c0 1.1 2.2 2 5 2s5-.9 5-2"/></symbol>',
  cli: '<symbol id="pf-ico-cli" viewBox="0 0 16 16"><rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M5 6.2L7.5 8 5 9.8M8.5 10h2.5"/></symbol>',
  gate: '<symbol id="pf-ico-gate" viewBox="0 0 16 16"><path d="M8 2l5 2v4c0 3.2-2.1 5.1-5 6-2.9-.9-5-2.8-5-6V4z"/><path d="M5.6 8.2L7.2 9.8 10.6 6.4"/></symbol>',
  external: '<symbol id="pf-ico-external" viewBox="0 0 16 16"><path d="M6.5 9.5l3-3M5 7L3.5 8.5a2.1 2.1 0 0 0 3 3L8 10M11 9l1.5-1.5a2.1 2.1 0 0 0-3-3L8 6"/></symbol>',
  core: '<symbol id="pf-ico-core" viewBox="0 0 16 16"><rect x="3" y="3" width="4.2" height="4.2" rx="1"/><rect x="8.8" y="3" width="4.2" height="4.2" rx="1"/><rect x="3" y="8.8" width="4.2" height="4.2" rx="1"/><rect x="8.8" y="8.8" width="4.2" height="4.2" rx="1"/></symbol>',
})

const UI_ROLE_EXTS = new Set(['css', 'scss', 'less', 'html', 'htm', 'svg', 'qml', 'xaml', 'vue', 'svelte', 'jsx', 'tsx'])
const DATA_ROLE_EXTS = new Set(['sql', 'prisma', 'graphql', 'gql', 'proto'])

const SIGNAL_RULES = Object.freeze([
  { id: 'gate', segRe: /^(?:tests?|spec|specs|verify|gate|gates|audit|check|checks|lint|review|govern|preflight|fixtures?|bench|guard|guards|policy)$/i, nameRe: /(?:verify|gate|audit|lint|review|govern|preflight|fixture|bench|guard|policy|test)/i },
  { id: 'ui', segRe: /^(?:ui|views?|pages?|components?|screens?|widgets?|frontend|render|canvas|layout|themes?)$/i, nameRe: /(?:render|canvas|layout|panel|theme|widget|view|page|ui|component)/i, extSet: UI_ROLE_EXTS },
  { id: 'data', segRe: /^(?:db|data|store|storage|repos?|repository|models?|schemas?|migrations?|cache|sql|ledger|state|persist)$/i, nameRe: /(?:store|storage|schema|model|db|sql|ledger|cache|persist|migration|state)/i, extSet: DATA_ROLE_EXTS },
  { id: 'cli', segRe: /^(?:cli|cmd|bin|scripts?|tools?|skills?|commands?|survey|equip|handoff)$/i, nameRe: /(?:^cli|cli$|command|survey|equip|handoff|bin)/i },
  { id: 'external', segRe: /^(?:external|adapters?|clients?|providers?|platform|remote|plugins?|webhooks?|sdk|cloud|infra|deploy|ci|\.github)$/i, nameRe: /(?:adapter|provider|platform|remote|plugin|webhook|sdk|cloud|deploy|client|external)/i },
  { id: 'service', segRe: /^(?:services?|domain|usecases?|workflows?|flow|orchestrat\w*|engine|pipeline|planner|scheduler|worker|job|lifecycle)$/i, nameRe: /(?:service|workflow|flow|engine|pipeline|planner|scheduler|worker|lifecycle|orchestrat)/i },
  { id: 'entry', segRe: /^(?:api|routes?|router|controllers?|handlers?|server|http|grpc|rpc|gateway|endpoints?|main|app)$/i, nameRe: /(?:^api|route|controller|handler|server|gateway|endpoint|entry)/i },
])

function roundNum(v) {
  return Math.round(Number(v || 0) * 10) / 10
}

function hashStr(s) {
  let h = 2166136261
  const txt = String(s || 'core')
  for (let i = 0; i < txt.length; i += 1) {
    h ^= txt.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function extOfRel(fp) {
  const dot = fp.lastIndexOf('.')
  return dot >= 0 ? fp.slice(dot + 1).toLowerCase() : ''
}

/** 域展示标题单源解析：优先 `name`（中文/展示名），再回退 `title` 与 `id`。 */
export function resolveDomainTitle(domainObj, fallbackId = 'core') {
  if (!domainObj || typeof domainObj !== 'object') return String(fallbackId || 'core')
  return String(domainObj.name || domainObj.title || domainObj.id || fallbackId).trim() || String(fallbackId || 'core')
}

/** 两级数据驱动通用角色分类器（优先显式 `role`，其次跨语言路径与图结构信号）。 */
export function classifyFeatureRole(feature = {}, domain = null, analysis = null) {
  const explicit = String(feature?.role || domain?.role || '').trim()
  if (explicit) {
    const low = explicit.toLowerCase()
    if (ROLE_BY_ID.has(low)) return { ...ROLE_BY_ID.get(low) }
    const palette = CUSTOM_PALETTES[hashStr(low) % CUSTOM_PALETTES.length]
    return { id: low, label: explicit, labelEn: explicit, icon: 'core', palette }
  }

  const paths = [...new Set([
    ...(Array.isArray(feature?.entrypoints) ? feature.entrypoints : []),
    ...(Array.isArray(feature?.modules) ? feature.modules : []),
    ...(Array.isArray(feature?.files) ? feature.files : []),
  ].map(normRel).filter(Boolean))]

  const scores = new Map()
  const addScore = (roleId, weight) => scores.set(roleId, (scores.get(roleId) || 0) + weight)

  for (const fp of paths) {
    const segs = fp.split('/').filter(Boolean)
    const fileName = segs[segs.length - 1] || ''
    const stem = fileName.replace(/\.[^.]+$/, '')
    const dirSegs = segs.slice(0, -1)
    const ext = extOfRel(fileName)
    for (const rule of SIGNAL_RULES) {
      if (rule.extSet?.has(ext)) addScore(rule.id, 6)
      for (let i = 0; i < dirSegs.length; i += 1) {
        if (rule.segRe.test(dirSegs[i])) addScore(rule.id, i === dirSegs.length - 1 ? 4 : 2)
      }
      if (rule.nameRe && rule.nameRe.test(stem)) addScore(rule.id, 3)
    }
  }

  for (const token of [String(feature?.id || ''), String(domain?.id || '')].filter(Boolean)) {
    const parts = token.split(/[-_./\s]+/).filter(Boolean)
    for (const rule of SIGNAL_RULES) {
      if (parts.some((p) => rule.segRe.test(p))) addScore(rule.id, 2)
    }
  }

  if (analysis && Array.isArray(analysis.nodes) && paths.length > 0) {
    const byId = new Map(analysis.nodes.map((n) => [normRel(n.id), n]))
    const isTopEntry = paths.some((p) => {
      const n = byId.get(p)
      return n && Number(n.fanIn) === 0 && Number(n.fanOut) > 0 && p.split('/').length <= 2
    })
    if (isTopEntry) addScore('entry', 3)
  }

  let bestId = 'core'
  let bestScore = 0
  for (const def of ROLE_DEFINITIONS) {
    const sc = scores.get(def.id) || 0
    if (sc > bestScore) { bestScore = sc; bestId = def.id }
  }
  return { ...ROLE_BY_ID.get(bestId) }
}

/** 构造严格过滤空分类（`count >= 1`）的角色图例表。 */
export function buildRoleLegend(nodes = [], { locale = 'zh-CN', roleMetaById = null } = {}) {
  const counts = new Map()
  const metaMap = roleMetaById instanceof Map ? roleMetaById : new Map()
  for (const n of Array.isArray(nodes) ? nodes : []) {
    const rid = String(n?.role || '').trim()
    if (rid) counts.set(rid, (counts.get(rid) || 0) + 1)
  }
  const isEn = locale === 'en'
  const ordered = []
  for (const def of ROLE_DEFINITIONS) {
    const cnt = counts.get(def.id) || 0
    if (cnt >= 1) ordered.push({ ...def, label: isEn ? def.labelEn : def.label, count: cnt })
  }
  for (const [rid, cnt] of [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (cnt < 1 || ROLE_BY_ID.has(rid)) continue
    const meta = metaMap.get(rid)
    const palette = meta?.palette || CUSTOM_PALETTES[hashStr(rid) % CUSTOM_PALETTES.length]
    ordered.push({ id: rid, label: meta?.label || rid, icon: meta?.icon || 'core', palette, count: cnt })
  }
  return ordered
}

/** 按活跃图例输出纯矢量 SVG `<symbol>` 片段。 */
export function renderActiveRoleSymbols(roleLegend = []) {
  const icons = new Set()
  for (const item of Array.isArray(roleLegend) ? roleLegend : []) {
    if (item && Number(item.count) >= 1) icons.add(item.icon || item.id || 'core')
  }
  return [...icons].map((ico) => ROLE_ICON_SYMBOLS[ico] || ROLE_ICON_SYMBOLS.core).filter(Boolean).join('')
}

const GENERIC_ENTRY_STEMS = new Set(['index', 'mod', '__init__'])

/** 从 `analysis.cycles`（文件级真实 SCC > 1）构造文件循环索引与边级真环判定器。 */
export function buildFileCycleIndex(analysisOrCycles = null) {
  const rawCycles = Array.isArray(analysisOrCycles)
    ? analysisOrCycles
    : (Array.isArray(analysisOrCycles?.cycles) ? analysisOrCycles.cycles : [])
  const cycleFiles = new Set()
  const groupsByFile = new Map()
  const membersByFile = new Map()
  let groupIdx = 0
  for (const cyc of rawCycles) {
    const rawMembers = Array.isArray(cyc) ? cyc : (Array.isArray(cyc?.nodes) ? cyc.nodes : [])
    const uniq = [...new Set(rawMembers.map((p) => normRel(p)).filter(Boolean))].sort()
    if (uniq.length < 2) continue
    const gid = groupIdx
    groupIdx += 1
    for (const f of uniq) {
      cycleFiles.add(f)
      if (!groupsByFile.has(f)) groupsByFile.set(f, new Set())
      groupsByFile.get(f).add(gid)
      if (!membersByFile.has(f)) membersByFile.set(f, new Set())
      for (const m of uniq) membersByFile.get(f).add(m)
    }
  }
  const isCycleFileEdge = (fromFile, toFile) => {
    const nf = normRel(fromFile)
    const nt = normRel(toFile)
    if (!nf || !nt || nf === nt) return false
    const gf = groupsByFile.get(nf)
    const gt = groupsByFile.get(nt)
    if (!gf || !gt) return false
    for (const g of gf) if (gt.has(g)) return true
    return false
  }
  return { cycleFiles, membersByFile, isCycleFileEdge }
}

/** 跨语言提取模块短名：去除扩展名，通用入口（`index`/`mod`/`__init__`）自动回退父目录名。 */
export function extractModuleStem(relPath) {
  const norm = normRel(relPath)
  if (!norm) return ''
  const segs = norm.split('/').filter(Boolean)
  const file = segs[segs.length - 1] || ''
  let stem = file.replace(/(?:\.d)?\.[^.]+$/, '') || file
  if (GENERIC_ENTRY_STEMS.has(stem.toLowerCase()) && segs.length >= 2) {
    stem = segs[segs.length - 2]
  }
  return stem
}

/** 将静态导入目标模块频次压缩为语言无关的紧凑边证据标签（如 `git-core (4)` / `git-core +2`）。 */
export function formatImportEdgeLabel(targetCounts) {
  const entries = targetCounts instanceof Map
    ? [...targetCounts.entries()]
    : (targetCounts && typeof targetCounts === 'object' ? Object.entries(targetCounts) : [])
  const clean = entries.filter(([k, v]) => Boolean(k) && Number(v) > 0)
    .sort((a, b) => (Number(b[1]) - Number(a[1])) || String(a[0]).localeCompare(String(b[0])))
  if (clean.length === 0) return ''
  if (clean.length === 1) {
    const [stem, cnt] = clean[0]
    return Number(cnt) > 1 ? `${stem} (${cnt})` : stem
  }
  return `${clean[0][0]} +${clean.length - 1}`
}

/**
 * 三层确定性架构边胶囊解析器（跨语言、零硬编码词典、零文案正则）：
 * 1) `featureMap.relations` / `featureMap.flows` 相邻步动作标签；
 * 2) 真实静态导入证据目标 stem 频次聚合；
 * 3) 纯声明依赖兜底（`声明依赖` / `declared`）。
 */
export function resolveArchitectureEdgeMetadata(edges = [], featureMap = null, { locale = 'zh-CN' } = {}) {
  const isEn = locale === 'en'
  const relExact = new Map()
  const relRev = new Map()
  for (const rel of Array.isArray(featureMap?.relations) ? featureMap.relations : []) {
    const f = String(rel?.from ?? '').trim()
    const t = String(rel?.to ?? '').trim()
    const lbl = String(rel?.label ?? '').trim()
    if (f && t && f !== t && lbl) {
      if (!relExact.has(`${f}->${t}`)) relExact.set(`${f}->${t}`, lbl)
      if (!relRev.has(`${t}->${f}`)) relRev.set(`${t}->${f}`, lbl)
    }
  }
  const flowExact = new Map()
  const flowRev = new Map()
  for (const fl of Array.isArray(featureMap?.flows) ? featureMap.flows : []) {
    const steps = Array.isArray(fl?.steps) ? fl.steps : []
    for (let i = 0; i < steps.length - 1; i += 1) {
      const a = String(steps[i]?.feature ?? '').trim()
      const b = String(steps[i + 1]?.feature ?? '').trim()
      const act = String(steps[i]?.action ?? '').trim()
      if (!a || !b || a === b || !act) continue
      if (!flowExact.has(`${a}->${b}`)) flowExact.set(`${a}->${b}`, act)
      if (!flowRev.has(`${b}->${a}`)) flowRev.set(`${b}->${a}`, act)
    }
  }
  return (Array.isArray(edges) ? edges : []).map((e) => {
    if (!e || typeof e !== 'object') return e
    const f = String(e.from ?? '')
    const t = String(e.to ?? '')
    const k = `${f}->${t}`
    const explicit = relExact.get(k) || relRev.get(k) || flowExact.get(k) || flowRev.get(k) || ''
    let label = ''
    let labelTier = 0
    if (explicit) {
      label = compactEdgeActionLabel(explicit, 22)
      labelTier = 1
    } else if (e.label) {
      label = compactEdgeActionLabel(e.label, 22)
      labelTier = Number(e.labelTier) || 2
    } else {
      let auto = e.autoLabel || ''
      if (!auto && e.targetCounts) auto = formatImportEdgeLabel(e.targetCounts)
      if (!auto && Array.isArray(e.callDetails) && e.callDetails.length > 0) {
        const counts = new Map()
        for (const d of e.callDetails) {
          const st = extractModuleStem(d?.to)
          if (st) counts.set(st, (counts.get(st) || 0) + 1)
        }
        auto = formatImportEdgeLabel(counts)
      }
      if (auto) {
        label = compactEdgeActionLabel(auto, 18)
        labelTier = 2
      } else if ((e.source || 'declared') === 'declared') {
        label = isEn ? 'declared' : '声明依赖'
        labelTier = 3
      }
    }
    const refs = Array.isArray(e.refs) && e.refs.length > 0
      ? e.refs.slice(0, 4)
      : (Array.isArray(e.callDetails)
          ? [...new Set(e.callDetails.map((d) => (d?.from && d?.to ? `${normRel(d.from)} -> ${normRel(d.to)}` : '')).filter(Boolean))].sort().slice(0, 4)
          : [])
    return {
      ...e,
      ...(label ? { label, labelTier } : {}),
      ...(refs.length > 0 ? { refs } : {}),
    }
  })
}

/**
 * 将 `static-analyzer.mjs` 文件级导入边聚合为模块级依赖边：
 * `importer` 导入 `imported` 映射为传播边 `{ fromId: importedFeature, toId: importerFeature }`
 * 与依赖边 `{ from: importerFeature, to: importedFeature }`，并绑定真实文件级循环判定与代码证据摘要。
 */
export function buildFeatureDependencyEdges(features = [], analysis = null) {
  const cycleIdx = buildFileCycleIndex(analysis)
  const fileToFeatures = new Map()
  for (const f of Array.isArray(features) ? features : []) {
    if (!f?.id) continue
    const owned = [
      ...(Array.isArray(f.entrypoints) ? f.entrypoints : []),
      ...(Array.isArray(f.modules) ? f.modules : []),
      ...(Array.isArray(f.files) ? f.files : []),
    ].map(normRel).filter(Boolean)
    for (const fp of owned) {
      if (!fileToFeatures.has(fp)) fileToFeatures.set(fp, [])
      const arr = fileToFeatures.get(fp)
      if (!arr.includes(f.id)) arr.push(f.id)
    }
  }

  const pairDetails = new Map()
  const pairCallCount = new Map()
  const pairTargetCounts = new Map()
  const pairRefs = new Map()
  const pairCycleSet = new Set()
  const extraDependents = new Map()
  for (const e of Array.isArray(analysis?.edges) ? analysis.edges : []) {
    const importerPath = normRel(e?.from)
    const importedPath = normRel(e?.to)
    if (!importerPath || !importedPath || importerPath === importedPath) continue
    const importerFeats = fileToFeatures.get(importerPath) || []
    const importedFeats = fileToFeatures.get(importedPath) || []
    const isFileCycle = cycleIdx.isCycleFileEdge(importerPath, importedPath)
    const targetStem = extractModuleStem(importedPath)
    const refStr = `${importerPath} -> ${importedPath}`
    for (const importerId of importerFeats) {
      for (const importedId of importedFeats) {
        if (importerId === importedId) continue
        const edgeKey = `${importedId}->${importerId}`
        if (!pairDetails.has(edgeKey)) pairDetails.set(edgeKey, [])
        const list = pairDetails.get(edgeKey)
        if (list.length < 8) {
          list.push({ from: importerPath, to: importedPath, specifier: String(e.specifier || ''), line: Number(e.line) || 0 })
        }
        pairCallCount.set(edgeKey, (pairCallCount.get(edgeKey) || 0) + 1)
        if (targetStem) {
          if (!pairTargetCounts.has(edgeKey)) pairTargetCounts.set(edgeKey, new Map())
          const tc = pairTargetCounts.get(edgeKey)
          tc.set(targetStem, (tc.get(targetStem) || 0) + 1)
        }
        if (!pairRefs.has(edgeKey)) pairRefs.set(edgeKey, new Set())
        pairRefs.get(edgeKey).add(refStr)
        if (isFileCycle) pairCycleSet.add(edgeKey)
        if (!extraDependents.has(importedId)) extraDependents.set(importedId, new Set())
        extraDependents.get(importedId).add(importerId)
      }
    }
  }

  const edges = []
  for (const [edgeKey, callDetails] of [...pairDetails.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const sepIdx = edgeKey.indexOf('->')
    const targetCounts = pairTargetCounts.get(edgeKey) || new Map()
    const refs = [...(pairRefs.get(edgeKey) || [])].sort().slice(0, 4)
    edges.push({
      id: edgeKey,
      fromId: edgeKey.slice(0, sepIdx),
      toId: edgeKey.slice(sepIdx + 2),
      callDetails,
      callCount: pairCallCount.get(edgeKey) || callDetails.length,
      hasFileCycle: pairCycleSet.has(edgeKey),
      targetCounts,
      autoLabel: formatImportEdgeLabel(targetCounts),
      refs,
    })
  }
  return { edges, extraDependents, callDetailsByEdge: pairDetails }
}

/**
 * Git 机器真相文件增删改判定（单源取代文档表格正则猜测）：
 * 1. 优先消费 `prDiff.entries`（来自 `git diff --name-status`）；
 * 2. 查 Git 仓库工作区与 `baseRef` 的 `git diff --name-status` 与 `git status --porcelain`；
 * 3. 对规划期 `scopeFiles` 结合 `git ls-tree(baseRef)` / Git 索引与 `existsSync` 判定 `added` / `modified` / `removed`。
 */
export function resolveFileDiffStatuses({ repoRoot = null, baseRef = null, scopeFiles = [], prDiff = null } = {}) {
  const statusByFile = {}
  const allowedStatuses = new Set(['added', 'modified', 'removed', 'planned', 'planned-add', 'planned-remove'])
  const setStatus = (rel, st) => {
    const clean = normRel(rel)
    if (clean && allowedStatuses.has(st)) statusByFile[clean] = st
  }
  const mapGitCode = (code) => {
    const c = String(code ?? '').trim().toUpperCase()
    if (c.startsWith('A') || c === '??') return 'added'
    if (c.startsWith('D')) return 'removed'
    return 'modified'
  }

  for (const ent of Array.isArray(prDiff?.entries) ? prDiff.entries : []) {
    if (ent?.file) setStatus(ent.file, mapGitCode(ent.status))
  }
  for (const [f, code] of Object.entries(prDiff?.fileStatuses ?? {})) {
    setStatus(f, mapGitCode(code))
  }

  const root = repoRoot ? resolve(String(repoRoot)) : null
  const isGit = Boolean(root && resolveGitDirFast(root))
  let baseTreeSet = null
  const loadBaseSet = () => {
    if (baseTreeSet !== null) return baseTreeSet
    baseTreeSet = new Set()
    if (!root || !isGit) return baseTreeSet
    if (baseRef) {
      const lsBase = gitExecSyncSafe(root, ['--no-optional-locks', 'ls-tree', '-r', '--name-only', baseRef], false)
      if (lsBase.ok && lsBase.stdout) {
        for (const l of lsBase.stdout.split(/\r?\n/)) { const c = normRel(l); if (c) baseTreeSet.add(c) }
        return baseTreeSet
      }
    }
    const fastIdx = readGitIndexPathsFast(root)
    if (fastIdx) {
      for (const p of fastIdx) baseTreeSet.add(normRel(p))
      return baseTreeSet
    }
    const lsHead = gitExecSyncSafe(root, ['--no-optional-locks', 'ls-files'], false)
    if (lsHead.ok && lsHead.stdout) {
      for (const l of lsHead.stdout.split(/\r?\n/)) { const c = normRel(l); if (c) baseTreeSet.add(c) }
    }
    return baseTreeSet
  }

  if (root && isGit) {
    const diffArgs = baseRef
      ? ['--no-optional-locks', 'diff', '--name-status', '-M', baseRef]
      : ['--no-optional-locks', 'diff', '--name-status', '-M', 'HEAD']
    const nsRes = gitExecSyncSafe(root, diffArgs, false)
    if (nsRes.ok && nsRes.stdout) {
      for (const line of nsRes.stdout.replace(/\r\n/g, '\n').split('\n')) {
        if (!line.trim()) continue
        const parts = line.split('\t')
        if (parts.length < 2) continue
        const code = parts[0].trim()
        const file = parts.length >= 3 ? parts[2] : parts[1]
        if (file && !statusByFile[normRel(file)]) setStatus(file, mapGitCode(code))
      }
    }
    const stRes = gitExecSyncSafe(root, ['--no-optional-locks', 'status', '--porcelain'], false)
    if (stRes.ok && stRes.stdout) {
      for (const line of stRes.stdout.replace(/\r\n/g, '\n').split('\n')) {
        if (line.length < 4) continue
        const xy = line.slice(0, 2)
        const rawPath = line.slice(3).trim().replace(/^"(.*)"$/, '$1')
        const rel = normRel(rawPath.includes(' -> ') ? rawPath.split(' -> ').pop() : rawPath)
        if (!rel || statusByFile[rel]) continue
        if (xy === '??' || xy.includes('A')) setStatus(rel, 'added')
        else if (xy.includes('D')) setStatus(rel, 'removed')
        else setStatus(rel, 'modified')
      }
    }
  }

  for (const rawFile of Array.isArray(scopeFiles) ? scopeFiles : []) {
    const rel = normRel(rawFile)
    if (!rel || statusByFile[rel]) continue
    const onDisk = root ? existsSync(join(root, rel)) : false
    if (isGit) {
      const inBase = loadBaseSet().has(rel)
      if (inBase && !onDisk) setStatus(rel, 'planned-remove')
      else if (!inBase) setStatus(rel, 'planned-add')
      else setStatus(rel, 'planned')
    } else {
      setStatus(rel, onDisk ? 'planned' : 'planned-add')
    }
  }
  return statusByFile
}

/**
 * 计算多跳下游波及链（`H0 -> H1 -> H2`）：
 * `edges` 中 `{ from: importer, to: dependency }` 表示 `importer` 依赖 `dependency`，
 * 因此当 `dependency`（H0）变更时，影响传播到 `importer`（H1），再传播到依赖 `importer` 的节点（H2）。
 */
export function computeImpactPropagation(nodes = [], edges = [], directChangedIds = [], { maxHops = 2 } = {}) {
  const nodeIds = new Set((Array.isArray(nodes) ? nodes : []).map((n) => n?.id).filter(Boolean))
  const reverseAdj = new Map()
  for (const e of Array.isArray(edges) ? edges : []) {
    const importer = e?.from
    const dep = e?.to
    if (!importer || !dep || importer === dep || !nodeIds.has(importer) || !nodeIds.has(dep)) continue
    if (!reverseAdj.has(dep)) reverseAdj.set(dep, [])
    if (!reverseAdj.get(dep).includes(importer)) reverseAdj.get(dep).push(importer)
  }
  for (const list of reverseAdj.values()) list.sort()

  const hopById = new Map()
  const pathById = new Map()
  const queue = []
  for (const rawId of Array.isArray(directChangedIds) ? directChangedIds : []) {
    if (!nodeIds.has(rawId) || hopById.has(rawId)) continue
    hopById.set(rawId, 0)
    pathById.set(rawId, [rawId])
    queue.push(rawId)
  }

  const limit = Math.max(1, Math.min(4, Number(maxHops) || 2))
  while (queue.length > 0) {
    const cur = queue.shift()
    const curHop = hopById.get(cur)
    if (curHop >= limit) continue
    const curPath = pathById.get(cur)
    for (const downstream of reverseAdj.get(cur) ?? []) {
      if (hopById.has(downstream)) continue
      hopById.set(downstream, curHop + 1)
      pathById.set(downstream, [...curPath, downstream])
      queue.push(downstream)
    }
  }

  const chains = []
  for (const [id, hop] of [...hopById.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))) {
    if (hop >= 1) {
      chains.push({ targetId: id, hop, path: pathById.get(id) })
    }
  }
  return { hopById, pathById, chains }
}

/** 按自然子句边界压缩边标签至 `maxWidth`（单源复用 `displayWidth`）。 */
export function compactEdgeActionLabel(raw, maxWidth = 18) {
  const full = String(raw || '').replace(/\s+/g, ' ').trim()
  if (!full) return ''
  if (displayWidth(full) <= maxWidth) return full
  const clause = full.split(/[、，,；;（(]|(?<=[\u4e00-\u9fa5])(?:并|及|与|且|或)(?=[\u4e00-\u9fa5])/)[0].trim()
  if (clause && displayWidth(clause) <= maxWidth) return clause
  let acc = 0
  let out = ''
  for (const ch of (clause || full)) {
    const w = displayWidth(ch)
    if (acc + w > maxWidth) break
    out += ch
    acc += w
  }
  return out.trim()
}

/** 估算边标签胶囊像素宽度（单源复用 `displayWidth`）。 */
export function estimateEdgePillWidth(text) {
  let px = 0
  for (const ch of String(text || '')) px += displayWidth(ch) >= 2 ? 10.8 : 6.4
  return Math.max(42, Math.min(176, Math.ceil(px) + 18))
}

function boxesOverlap(a, b, pad = 2) {
  return (a.x < b.x + b.w + pad) && (a.x + a.w + pad > b.x) && (a.y < b.y + b.h + pad) && (a.y + a.h + pad > b.y)
}

function longestSegmentMidpoint(pts) {
  let bestSeg = null
  for (let i = 0; i < pts.length - 1; i += 1) {
    const len = Math.abs((pts[i + 1].x ?? 0) - (pts[i].x ?? 0)) + Math.abs((pts[i + 1].y ?? 0) - (pts[i].y ?? 0))
    if (!bestSeg || len > bestSeg.len) bestSeg = { a: pts[i], b: pts[i + 1], len }
  }
  if (!bestSeg) return null
  return { mx: (bestSeg.a.x + bestSeg.b.x) / 2, my: (bestSeg.a.y + bestSeg.b.y) / 2, len: bestSeg.len }
}

/** 证据边语义胶囊避障定位器（按优先级贪心非重叠精选 + 全边记录按需中点 `labelX/labelY`）。 */
export function placeEdgeLabels(edges = [], obstacles = [], {
  denseThreshold = EDGE_LABEL_DENSE_THRESHOLD,
  maxPlaced = 36,
  canvasW = Infinity,
  canvasH = Infinity,
} = {}) {
  const list = Array.isArray(edges) ? edges : []
  const hardLimit = Math.max(400, (Number(denseThreshold) || EDGE_LABEL_DENSE_THRESHOLD) * 24)
  if (list.length > hardLimit) {
    for (const e of list) {
      if (!e || typeof e !== 'object') continue
      const pts = Array.isArray(e.points) ? e.points : []
      const mid = pts.length >= 2 ? longestSegmentMidpoint(pts) : null
      if (mid) { e.labelX = roundNum(mid.mx); e.labelY = roundNum(mid.my) }
      e.labelDeferred = Boolean(e.label)
      delete e.labelBox
    }
    return { edgeLabelsDeferred: true, edges: list }
  }
  const obsBoxes = (Array.isArray(obstacles) ? obstacles : []).filter(
    (b) => b && !b.isContainer && Number.isFinite(b.x) && Number.isFinite(b.y) && b.w > 0 && b.h > 0,
  )
  const scoreEdge = (e) => (
    (e?.labelTier === 1 ? 1000 : 0)
    + (e?.impacted ? 500 : 0)
    + (e?.isBackEdge ? 300 : 0)
    + Math.min(200, Number(e?.callCount) || 0)
    + (e?.labelTier === 2 ? 50 : 0)
  )
  const ordered = list
    .map((e, idx) => ({ e, idx, sc: scoreEdge(e) }))
    .sort((a, b) => (b.sc - a.sc) || String(a.e?.id || '').localeCompare(String(b.e?.id || '')) || (a.idx - b.idx))
  const placedBoxes = []
  const offsets = [[0, 0], [0, -13], [0, 13], [-16, 0], [16, 0], [0, -24], [0, 24]]
  for (const { e } of ordered) {
    if (!e || !e.label) continue
    const pts = Array.isArray(e.points) ? e.points : []
    const mid = pts.length >= 2 ? longestSegmentMidpoint(pts) : null
    if (mid) { e.labelX = roundNum(mid.mx); e.labelY = roundNum(mid.my) }
    if (!mid || mid.len < 16 || placedBoxes.length >= maxPlaced) {
      e.labelDeferred = true
      delete e.labelBox
      continue
    }
    const pw = estimateEdgePillWidth(e.label)
    const ph = 18
    let chosen = null
    for (const [ox, oy] of offsets) {
      const cand = { x: roundNum(mid.mx + ox - pw / 2), y: roundNum(mid.my + oy - ph / 2), w: pw, h: ph }
      if (cand.x < 6 || cand.y < 6 || cand.x + cand.w > canvasW - 6 || cand.y + cand.h > canvasH - 6) continue
      if (obsBoxes.some((b) => boxesOverlap(cand, b, 6)) || placedBoxes.some((b) => boxesOverlap(cand, b, 6))) continue
      chosen = cand
      break
    }
    if (chosen) {
      e.labelBox = chosen
      e.labelX = roundNum(chosen.x + chosen.w / 2)
      e.labelY = roundNum(chosen.y + chosen.h / 2)
      e.labelDeferred = false
      placedBoxes.push(chosen)
    } else {
      e.labelDeferred = true
      delete e.labelBox
    }
  }
  return { edgeLabelsDeferred: false, edges: list }
}
