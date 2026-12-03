/**
 * visual/brief-extract.mjs —— 围栏免疫规划文档抽取器、词边界匹配与机器真相模块状态投影。
 *
 * 严格使用 `markdown-scan.mjs:scanLines` 跳过代码围栏并单点过滤 `"无"` / 占位符；
 * 文件 `added`/`modified`/`removed` 唯一以 `semantics.mjs:resolveFileDiffStatuses` 机器真相判定，
 * 绝不凭 Markdown 表格正则猜文件增删改状态。
 */

import { basename, dirname } from 'node:path'

import { extractCriteria } from '../criteria-lock.mjs'
import { parseDocFilename, parseDocFrontmatter, stripLeadingDocDatePrefix } from '../doc-frontmatter.mjs'
import { normRel, posixPath, uniqStrings } from '../git-core.mjs'
import { scanLines } from '../markdown-scan.mjs'
import { resolveFileDiffStatuses } from './semantics.mjs'
import { deriveMasterPrdBriefKey, sanitizeBriefKey } from './brief-store.mjs'

const NON_SUBSTANTIVE_RE = /^(?:无|暂无|无\.|无。|none|n\/a|null|nil|待补齐|待补充|待填写|待定|待确认|待确认[:：]?\s*无|待定[:：]?\s*无|tbd|todo|-+|—+|\.+)$/i
const TEMPLATE_ANGLE_PLACEHOLDER_RE = /^<[^>\n]{2,60}>$/
const MARKER_SUFFIX_RE = /\s*(?:\((?:new|removed|deleted)\)|（(?:新增|移除|删除|拟移除)）)\s*$/i

function escapeRe(s) {
  return String(s ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function cleanMdInline(raw, maxLen = 0) {
  const s = String(raw ?? '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!maxLen || s.length <= maxLen) return s
  return `${s.slice(0, Math.max(12, maxLen - 1)).trimEnd()}…`
}

/** 单点负向与占位符过滤：拦截纯 `"无"`、`none`、`N/A`、`<占位>` 与空文本。 */
export function isNonSubstantiveBriefText(raw) {
  const clean = cleanMdInline(raw)
  if (!clean) return true
  if (NON_SUBSTANTIVE_RE.test(clean)) return true
  if (TEMPLATE_ANGLE_PLACEHOLDER_RE.test(clean)) return true
  return false
}

function cleanScopePath(raw) {
  const txt = String(raw ?? '').trim().replace(/^`|`$/g, '').replace(MARKER_SUFFIX_RE, '').trim()
  if (!txt) return null
  const rel = normRel(txt)
  if (!rel || NON_SUBSTANTIVE_RE.test(rel)) return null
  return rel
}

function parseScopeFilesFromFrontmatter(fmData) {
  const raw = fmData?.scope_files
  if (!raw) return []
  const list = Array.isArray(raw) ? raw : String(raw).split(',')
  return uniqStrings(list.map(cleanScopePath).filter(Boolean))
}

/** 仅提取表格中的职责说明文本（跳过围栏），绝不推断文件 `added/modified/removed` 状态。 */
function extractTableFileDescriptions(mdText) {
  const notes = new Map()
  let tableHeader = null
  const scanned = scanLines(String(mdText ?? '').replace(/\r\n/g, '\n'))
  for (let i = 0; i < scanned.length; i += 1) {
    if (scanned[i].inFence) { tableHeader = null; continue }
    const line = scanned[i].line.trim()
    if (!line.startsWith('|')) { tableHeader = null; continue }
    const cells = line.split('|').slice(1, -1).map((c) => c.trim())
    if (cells.length < 3) { tableHeader = null; continue }
    if (cells.every((c) => /^[-:\s]+$/.test(c))) continue

    const nextLine = (scanned[i + 1]?.line || '').trim()
    const isHeader = nextLine.startsWith('|') && nextLine.split('|').slice(1, -1).every((c) => /^[-:\s]+$/.test(c.trim()))
    if (isHeader || (!tableHeader && /^(?:模块|文件|路径|file|module|path)/i.test(cells[0]))) {
      let fileColIdx = cells.findIndex((c) => /(?:模块|文件|路径|file|module|path)/i.test(c))
      if (fileColIdx < 0) fileColIdx = 0
      const kindColIdx = cells.findIndex((c, idx) => idx !== fileColIdx && /(?:变更性质|改动性质|性质|操作|类型|action|kind|change)/i.test(c))
      let summaryColIdx = cells.findIndex((c, idx) => idx !== fileColIdx && idx !== kindColIdx && /(?:核心职责|改什么|变更内容|摘要|说明|职责|描述|summary|what|description)/i.test(c))
      if (summaryColIdx < 0) summaryColIdx = kindColIdx >= 0 && kindColIdx + 1 < cells.length ? kindColIdx + 1 : (cells.length - 1)
      tableHeader = { fileColIdx, summaryColIdx }
      continue
    }

    if (!tableHeader || tableHeader.fileColIdx >= cells.length || tableHeader.summaryColIdx >= cells.length) continue
    const summaryCell = cleanMdInline(cells[tableHeader.summaryColIdx], 240)
    if (isNonSubstantiveBriefText(summaryCell)) continue
    const rawFileCell = cells[tableHeader.fileColIdx] || ''
    const tokens = [...rawFileCell.matchAll(/`([^`]+)`/g)].map((m) => m[1])
    const candidates = tokens.length > 0 ? tokens : rawFileCell.split(/[、,，\s]+/)
    for (const cand of candidates) {
      const rel = cleanScopePath(cand)
      if (!rel || !rel.includes('.') || notes.has(rel)) continue
      notes.set(rel, summaryCell)
    }
  }
  return notes
}

/** 围栏免疫结构化字段抽取：严格通过 `scanLines` 跳过 `inFence` 行，提取目标、非目标、决策与 `D1..Dn` 决策表。 */
export function extractStructuredDocFields(docText) {
  const goals = []
  const nonGoals = []
  const decisions = []
  const structuredDecisions = []
  const impactPaths = []
  let specSummaryLine = ''

  const scanned = scanLines(String(docText ?? '').replace(/\r\n/g, '\n'))
  let curHeading = ''
  let inDecisionTable = false
  let decCounter = 0

  for (const info of scanned) {
    if (info.inFence) { inDecisionTable = false; continue }
    const line = info.line.trim()
    if (info.heading) {
      curHeading = info.heading.title.trim()
      inDecisionTable = /(?:决策表|关键决策|架构决策|设计决策|备选方案与否决理由)/.test(curHeading)
      continue
    }
    if (!line) continue

    const oneLiner = /^-\s+\*\*变更一句话\*\*\s*[:：]\s*(.+)$/.exec(line)
    if (oneLiner) {
      const val = cleanMdInline(oneLiner[1])
      if (!isNonSubstantiveBriefText(val)) {
        if (!specSummaryLine) specSummaryLine = val
        goals.push(val)
      }
      continue
    }
    const whatChange = /^-\s+\*\*(?:要改什么|目标)\*\*\s*[:：]\s*(.+)$/.exec(line)
    if (whatChange) {
      const val = cleanMdInline(whatChange[1])
      if (!isNonSubstantiveBriefText(val)) goals.push(val)
      continue
    }
    const notChange = /^-\s+\*\*(?:本期不做|不改什么|明确不做|非目标)\*\*\s*[:：]\s*(.+)$/.exec(line)
    if (notChange) {
      const val = cleanMdInline(notChange[1])
      if (!isNonSubstantiveBriefText(val)) nonGoals.push(val)
      continue
    }
    const impactLine = /^-\s+\*\*(?:影响路径|涉及文件|变更文件)\*\*\s*[:：]\s*(.+)$/.exec(line)
    if (impactLine) {
      for (const tok of impactLine[1].matchAll(/`([^`]+)`/g)) {
        const rel = cleanScopePath(tok[1])
        if (rel && rel.includes('.')) impactPaths.push(rel)
      }
      continue
    }
    const decidedLine = /^(?:-\s+)?(?:已定|已确认|已拍板|结论)\s*[:：]\s*(.+)$/.exec(line)
    if (decidedLine) {
      const val = cleanMdInline(decidedLine[1], 240)
      if (!isNonSubstantiveBriefText(val)) {
        decisions.push(val)
        decCounter += 1
        structuredDecisions.push({ id: `D${decCounter}`, title: val.slice(0, 64), kind: 'technical', conclusion: val, rationale: '' })
      }
      continue
    }

    if (inDecisionTable && line.startsWith('|')) {
      const cells = line.split('|').slice(1, -1).map((c) => c.trim())
      if (cells.length >= 3 && !cells.every((c) => /^[-:\s]+$/.test(c)) && !/^(?:决策|方案|选项|id|decision)/i.test(cells[0])) {
        const c0 = cleanMdInline(cells[0], 120)
        const c1 = cleanMdInline(cells[1], 80)
        const c2 = cleanMdInline(cells[2], 240)
        const c3 = cells[3] ? cleanMdInline(cells[3], 240) : ''
        if (/备选方案与否决理由/.test(curHeading)) {
          if (/(?:\(已选\)|（已选）|已选)/.test(c0) && !isNonSubstantiveBriefText(c1)) {
            const text = `${c0}：${c1}`
            decisions.push(text)
            decCounter += 1
            structuredDecisions.push({ id: `D${decCounter}`, title: c0, kind: 'technical', conclusion: c1, rationale: c2 })
          }
        } else if (!isNonSubstantiveBriefText(c0) && !isNonSubstantiveBriefText(c2)) {
          const isKindCol = /^(?:business|technical)$/i.test(c1)
          const dm = /^(D\d+)\s*[:：]\s*(.+)$/.exec(c0)
          decCounter += 1
          const id = dm ? dm[1] : `D${decCounter}`
          const title = dm ? dm[2] : c0
          const conclusion = isKindCol ? c2 : c1
          const rationale = isKindCol ? c3 : c2
          if (!isNonSubstantiveBriefText(conclusion)) {
            decisions.push(`${id}: ${title} — ${conclusion}`)
            structuredDecisions.push({ id, title, kind: isKindCol ? c1.toLowerCase() : 'technical', conclusion, rationale })
          }
        }
      }
      continue
    }

    const bullet = /^(?:[-*]|\d+\.)\s+(.+)$/.exec(line)
    if (bullet && !/^\[[ xX]\]\s*C\d+/i.test(bullet[1])) {
      const val = cleanMdInline(bullet[1], 240)
      if (isNonSubstantiveBriefText(val)) continue
      if (/(?:产品目标|核心目标|^(?:\d+(?:\.\d+)?\.?\s*)?目标(?:\s|$|与))/.test(curHeading)) goals.push(val)
      else if (/(?:明确不做|Non-Goals|不在本次范围|非目标)/i.test(curHeading)) nonGoals.push(val)
      else if (/(?:架构决策|关键决策|设计决策|已拍板决策)/.test(curHeading)) decisions.push(val)
    }
  }

  return {
    specSummaryLine,
    goals: uniqStrings(goals).filter((x) => !isNonSubstantiveBriefText(x)).slice(0, 12),
    nonGoals: uniqStrings(nonGoals).filter((x) => !isNonSubstantiveBriefText(x)).slice(0, 12),
    decisions: uniqStrings(decisions).filter((x) => !isNonSubstantiveBriefText(x)).slice(0, 16),
    structuredDecisions: structuredDecisions.slice(0, 16),
    impactPaths: uniqStrings(impactPaths).slice(0, 120),
  }
}

/** 词边界任务文档匹配：精确比对 `task_id`/`slug`，回退文件名词边界避免 `auth` 误匹配 `oauth`/`author`。 */
function docMatchesTaskStrict(doc, norm) {
  const targetTask = norm.taskId ? sanitizeBriefKey(norm.taskId) : null
  const targetKey = sanitizeBriefKey(norm.briefKey)
  const docTask = doc.taskId ? sanitizeBriefKey(doc.taskId) : (doc.data?.task_id ? sanitizeBriefKey(doc.data.task_id) : null)
  const docSlug = parseDocFilename(doc.rel)?.slug ? sanitizeBriefKey(parseDocFilename(doc.rel).slug) : null

  if (targetTask && docTask) return docTask === targetTask
  if (targetTask && docSlug) return docSlug === targetTask
  if (docTask) return docTask === targetKey
  if (docSlug) return docSlug === targetKey

  const base = basename(posixPath(doc.rel || ''), '.md').toLowerCase()
  const key = (targetTask || targetKey).toLowerCase()
  if (!key || !base) return false
  return new RegExp(`(?:^|[-_/.])${escapeRe(key)}(?:$|[-_/.])`, 'i').test(base)
}

/** 按简报类型精准筛选关联规划文档（workRoot 优先去重 + 词边界防误收）。 */
export function selectRelevantPlanDocs({ allDocs = [], norm, masterRel = null, effWork = '' }) {
  const dedup = new Map()
  for (const d of Array.isArray(allDocs) ? allDocs : []) {
    if (!d) continue
    const rel = normRel(d.rel)
    if (!rel) continue
    const prev = dedup.get(rel)
    if (!prev || (effWork && d.root === effWork && prev.root !== effWork)) dedup.set(rel, d)
  }
  const unique = [...dedup.values()]
  const active = unique.filter((d) => !d.archived)
  const archived = unique.filter((d) => d.archived)

  if (norm.kind === 'master-prd') {
    const masterNorm = masterRel ? normRel(masterRel) : null
    const masterBase = masterNorm ? basename(masterNorm) : null
    const isMatch = (d) => (
      (masterNorm && normRel(d.rel) === masterNorm)
      || (d.kind === 'prd' && deriveMasterPrdBriefKey(d.rel) === norm.briefKey)
      || (masterBase && d.kind === 'spec' && typeof d.data?.related_prd === 'string' && d.data.related_prd.endsWith(masterBase))
    )
    const out = []
    const seen = new Set()
    for (const d of [...active.filter(isMatch), ...archived.filter(isMatch)]) {
      const k = `${d.kind}:${basename(normRel(d.rel))}`
      if (!seen.has(k)) { seen.add(k); out.push(d) }
    }
    return out
  }

  if (norm.kind === 'task') {
    const pick = (kind) => {
      const act = active.filter((d) => d.kind === kind && docMatchesTaskStrict(d, norm))
      return act.length > 0 ? act : archived.filter((d) => d.kind === kind && docMatchesTaskStrict(d, norm))
    }
    const merged = [...pick('spec'), ...pick('todo')]
    if (merged.length > 0) return merged
    const fb = active.filter((d) => d.kind !== 'prd' && docMatchesTaskStrict(d, norm))
    return fb.length > 0 ? fb : archived.filter((d) => d.kind !== 'prd' && docMatchesTaskStrict(d, norm))
  }

  const topicAct = active.filter((d) => docMatchesTaskStrict(d, norm))
  return topicAct.length > 0 ? topicAct : archived.filter((d) => docMatchesTaskStrict(d, norm))
}

function mapFilesToFeatureIds(scopeFiles, featureMap) {
  const features = Array.isArray(featureMap?.features) ? featureMap.features : []
  const byFeature = new Map()
  const addHit = (fid, rel) => {
    if (!byFeature.has(fid)) byFeature.set(fid, [])
    const arr = byFeature.get(fid)
    if (!arr.includes(rel)) arr.push(rel)
  }
  const metas = features.map((f) => {
    const owned = uniqStrings([...(f.entrypoints ?? []), ...(f.modules ?? []), ...(f.files ?? []), ...(f.tests ?? [])].map(normRel))
    const dirCounts = new Map()
    for (const p of owned) {
      const d = posixPath(dirname(p))
      if (d && d !== '.') dirCounts.set(d, (dirCounts.get(d) || 0) + 1)
    }
    return { id: f.id, ownedSet: new Set(owned), dirCounts }
  })

  const exactHitFeatures = new Set()
  const unmapped = []
  for (const fp of scopeFiles) {
    const exact = metas.filter((m) => m.ownedSet.has(fp))
    if (exact.length > 0) {
      for (const hit of exact) { addHit(hit.id, fp); exactHitFeatures.add(hit.id) }
    } else {
      unmapped.push(fp)
    }
  }
  for (const fp of unmapped) {
    const fpDir = posixPath(dirname(fp))
    if (!fpDir || fpDir === '.') continue
    let bestScore = -1
    let tiedIds = []
    for (const m of metas) {
      let mBest = -1
      for (const [dir, count] of m.dirCounts.entries()) {
        let depth = 0
        if (fpDir === dir) depth = dir.split('/').length * 2
        else if (fpDir.startsWith(`${dir}/`)) depth = dir.split('/').length * 2 - 1
        else continue
        const score = depth * 1000 + Math.min(999, count)
        if (score > mBest) mBest = score
      }
      if (mBest < 0) continue
      if (mBest > bestScore) { bestScore = mBest; tiedIds = [m.id] }
      else if (mBest === bestScore) tiedIds.push(m.id)
    }
    if (tiedIds.length === 1) {
      addHit(tiedIds[0], fp)
    } else if (tiedIds.length > 1) {
      const preferred = tiedIds.filter((id) => exactHitFeatures.has(id))
      if (preferred.length === 1) addHit(preferred[0], fp)
    }
  }
  return byFeature
}

/** 汇总围栏免疫文档提取、Git 机器真相文件状态与模块变更说明。 */
export function extractPlanDocProjection({
  repoRoot = null,
  baseRef = null,
  relevantDocs = [],
  featureMap = null,
  manualFeatureChanges = {},
  prDiff = null,
} = {}) {
  const scopeFiles = []
  const fileNotes = new Map()
  const goals = []
  const nonGoals = []
  const decisions = []
  const structuredDecisions = []
  const criteriaById = new Map()
  let specSummaryLine = ''

  for (const doc of Array.isArray(relevantDocs) ? relevantDocs : []) {
    const text = String(doc?.text ?? '')
    const data = doc?.data ?? parseDocFrontmatter(text)?.data ?? {}
    for (const f of parseScopeFilesFromFrontmatter(data)) scopeFiles.push(f)
    for (const [rel, what] of extractTableFileDescriptions(text).entries()) {
      if (!fileNotes.has(rel)) fileNotes.set(rel, what)
      scopeFiles.push(rel)
    }
    const fields = extractStructuredDocFields(text)
    if (!specSummaryLine && fields.specSummaryLine) specSummaryLine = fields.specSummaryLine
    goals.push(...fields.goals)
    nonGoals.push(...fields.nonGoals)
    decisions.push(...fields.decisions)
    structuredDecisions.push(...fields.structuredDecisions)
    scopeFiles.push(...fields.impactPaths)

    for (const c of extractCriteria(text)) {
      if (!criteriaById.has(c.id)) {
        criteriaById.set(c.id, { id: c.id, checked: Boolean(c.checked), text: `${c.id}: ${cleanMdInline(c.text)}` })
      }
    }
  }
  for (const mf of Array.isArray(prDiff?.materialFiles) ? prDiff.materialFiles : []) {
    const rel = cleanScopePath(mf)
    if (rel) scopeFiles.push(rel)
  }

  const uniqueScope = uniqStrings(scopeFiles).slice(0, 120)
  const fileDiffTruth = resolveFileDiffStatuses({ repoRoot, baseRef, scopeFiles: uniqueScope, prDiff })
  const mappedByFeature = mapFilesToFeatureIds(uniqueScope, featureMap)
  const autoModifiedFeatureIds = [...mappedByFeature.keys()]

  const mergedFeatureChanges = { ...(manualFeatureChanges ?? {}) }
  for (const [fid, rels] of mappedByFeature.entries()) {
    const statuses = rels.map((r) => fileDiffTruth[r] || 'modified')
    let derivedState = 'modified'
    if (statuses.length > 0 && statuses.every((s) => s === 'removed' || s === 'planned-remove')) derivedState = 'removed'
    else if (statuses.length > 0 && statuses.every((s) => s === 'added' || s === 'planned-add')) derivedState = 'added'
    const noteItems = rels.map((r) => (fileNotes.has(r) ? `${basename(r)}: ${fileNotes.get(r)}` : null)).filter(Boolean)
    const prev = mergedFeatureChanges[fid]
    if (prev) {
      mergedFeatureChanges[fid] = {
        ...prev,
        ...(prev.state ? {} : { state: derivedState }),
        ...(prev.note || (prev.before && prev.after) ? {} : (noteItems.length ? { note: noteItems.join('；'), noteItems } : {})),
        scopeFiles: prev.scopeFiles?.length ? prev.scopeFiles : rels.slice(0, 24),
      }
    } else {
      mergedFeatureChanges[fid] = {
        state: derivedState,
        ...(noteItems.length ? { note: noteItems.join('；'), noteItems } : {}),
        scopeFiles: rels.slice(0, 24),
      }
    }
  }

  const criteria = [...criteriaById.values()].sort((a, b) => {
    const na = Number(/^C(\d+)$/i.exec(a.id)?.[1] ?? 9999)
    const nb = Number(/^C(\d+)$/i.exec(b.id)?.[1] ?? 9999)
    return na - nb
  })

  return {
    specSummaryLine,
    goals: uniqStrings(goals).filter((x) => !isNonSubstantiveBriefText(x)).slice(0, 12),
    nonGoals: uniqStrings(nonGoals).filter((x) => !isNonSubstantiveBriefText(x)).slice(0, 12),
    decisions: uniqStrings(decisions).filter((x) => !isNonSubstantiveBriefText(x)).slice(0, 16),
    structuredDecisions: structuredDecisions.slice(0, 16),
    criteria,
    scopeFiles: uniqueScope,
    fileDiffTruth,
    autoModifiedFeatureIds,
    mergedFeatureChanges,
  }
}

/** 计算 `1:N` 总控 PRD 下子切片拓扑波次（按 `depends_on` 精确求层，按 `masterPrdRel` 过滤并 1:1 去重）。 */
export function computeChildSlicesWithWaves({ sliceGraph, masterRel }) {
  const normMaster = masterRel ? normRel(masterRel) : null
  const masterBase = normMaster ? basename(normMaster) : null
  const filtered = (sliceGraph?.slices ?? []).filter((s) => {
    if (!normMaster) return true
    const mRel = s?.masterRel ? normRel(s.masterRel) : ''
    if (!mRel) return false
    return mRel === normMaster || (Boolean(masterBase) && (mRel === masterBase || mRel.endsWith(`/${masterBase}`)))
  })
  const canonicalSliceKey = (s) => {
    const raw = s?.key || parseDocFilename(s?.rel ?? '')?.slug || basename(normRel(s?.rel ?? ''), '.md')
    const stripped = stripLeadingDocDatePrefix(raw)
    return (stripped || String(raw || '')).toLowerCase()
  }
  const specKeyByRel = new Map()
  const specKeyByBase = new Map()
  for (const s of filtered) {
    if (s.kind !== 'spec' || !s.rel) continue
    const rel = normRel(s.rel)
    const ck = canonicalSliceKey(s)
    specKeyByRel.set(rel, ck)
    const base = basename(rel)
    if (!specKeyByBase.has(base)) specKeyByBase.set(base, ck)
  }
  const dedup = new Map()
  for (const s of filtered) {
    let canonKey = canonicalSliceKey(s)
    if (s.kind === 'todo' && s.relatedSpec) {
      const specRel = normRel(s.relatedSpec)
      const specBase = basename(specRel)
      if (specKeyByRel.has(specRel)) canonKey = specKeyByRel.get(specRel)
      else if (specKeyByBase.has(specBase)) canonKey = specKeyByBase.get(specBase)
      else {
        const relSlug = parseDocFilename(specRel)?.slug
        if (relSlug) canonKey = stripLeadingDocDatePrefix(relSlug).toLowerCase()
      }
    }
    if (!canonKey) canonKey = s.key || s.rel
    const prev = dedup.get(canonKey)
    if (!prev || (prev.kind !== 'spec' && s.kind === 'spec')) dedup.set(canonKey, s)
  }
  const unique = [...dedup.values()]
  const byKey = new Map(unique.filter((s) => s.key).map((s) => [s.key, s]))
  const keySet = new Set(byKey.keys())
  const waveByKey = new Map()
  const remaining = new Set(keySet)
  let wave = 1
  while (remaining.size > 0) {
    const ready = [...remaining].filter((k) => {
      const deps = byKey.get(k)?.dependsOn ?? []
      return deps.every((d) => !keySet.has(d) || waveByKey.has(d))
    })
    if (ready.length === 0) break
    for (const k of ready) { waveByKey.set(k, wave); remaining.delete(k) }
    wave += 1
  }
  for (const k of remaining) waveByKey.set(k, wave)

  return unique
    .map((s) => ({
      key: s.key,
      rel: s.rel,
      title: String(s.title || s.data?.title || s.key).trim(),
      status: s.status || 'draft',
      done: Boolean(s.archived || ['implemented', 'merged', 'done'].includes(String(s.status ?? '').toLowerCase())),
      wave: waveByKey.get(s.key) ?? 1,
      dependsOn: Array.isArray(s.dependsOn) ? s.dependsOn : [],
    }))
    .sort((a, b) => (a.wave - b.wave) || a.key.localeCompare(b.key))
}

/** 生成父简报、子切片与兄弟切片双向相对导航链接。 */
export function buildBriefNavLinks({ norm, childSlices = [], isMasterContext = false }) {
  const parentBriefHref = norm.parentBriefKey ? `./${sanitizeBriefKey(norm.parentBriefKey)}.html` : null
  const childBriefLinks = isMasterContext
    ? childSlices.map((sl) => ({
        key: sl.key,
        title: sl.title,
        status: sl.status,
        wave: sl.wave,
        href: `./${sanitizeBriefKey(sl.key)}.html?from=${encodeURIComponent(norm.briefKey)}`,
      }))
    : []
  const selfKey = sanitizeBriefKey(norm.taskId || norm.briefKey)
  const siblingBriefLinks = !isMasterContext && childSlices.length > 1
    ? childSlices
        .filter((sl) => sanitizeBriefKey(sl.key) !== selfKey && sanitizeBriefKey(sl.key) !== norm.briefKey)
        .map((sl) => ({
          key: sl.key,
          title: sl.title,
          status: sl.status,
          wave: sl.wave,
          href: `./${sanitizeBriefKey(sl.key)}.html${norm.parentBriefKey ? `?from=${encodeURIComponent(norm.parentBriefKey)}` : ''}`,
        }))
    : []
  return { parentBriefHref, childBriefLinks, siblingBriefLinks }
}
