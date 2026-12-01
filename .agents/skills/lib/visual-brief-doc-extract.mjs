/**
 * visual-brief-doc-extract.mjs —— 从 PRD/SPEC 自动投影范围文件、模块改动说明、目标/非目标/决策与验收标准。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），保持 `visual-brief.mjs <= 650` 行。
 */

import { basename, dirname } from 'node:path'

import { extractCriteria } from './criteria-lock.mjs'
import { parseDocFilename } from './doc-frontmatter.mjs'
import { posixPath } from './git.mjs'
import { scanLines } from './markdown-scan.mjs'
import { deriveMasterPrdBriefKey, isTemplatePlaceholderText, sanitizeBriefKey, uniqClean } from './visual-brief-store.mjs'
import { clipAtSemanticBoundary } from './visual-layout.mjs'

const NEW_MARKER_RE = /\s*(?:\(new\)|（新增）)\s*$/i
const REMOVED_MARKER_RE = /\s*(?:\(removed\)|\(deleted\)|（移除）|（删除）|（拟移除）)\s*$/i
const MD_BOLD_RE = /\*\*([^*]+)\*\*/g
const GENERIC_STEM_SET = new Set(['index', 'main', 'lib', 'core', 'util', 'utils', 'helper', 'helpers', 'scripts', 'src', 'test', 'tests', 'mjs', 'js', 'ts', 'tsx', 'jsx', 'json', 'md'])

function cleanMdInline(raw, maxLen = 0) {
  const s = String(raw ?? '')
    .replace(MD_BOLD_RE, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!maxLen || s.length <= maxLen) return s
  return clipAtSemanticBoundary(s, maxLen).preview
}

function normScopeEntry(raw) {
  const txt = String(raw ?? '').trim().replace(/^`|`$/g, '').trim()
  if (!txt) return null
  const isNew = NEW_MARKER_RE.test(txt)
  const isRemoved = REMOVED_MARKER_RE.test(txt)
  const rel = posixPath(txt.replace(NEW_MARKER_RE, '').replace(REMOVED_MARKER_RE, '').trim()).replace(/^\.\//, '').replace(/^\/+/, '')
  if (!rel || /^(?:none|null|无)$/i.test(rel)) return null
  return { rel, isNew, isRemoved }
}

function parseScopeFilesFromFrontmatter(fmData) {
  const raw = fmData?.scope_files
  if (!raw) return []
  const list = Array.isArray(raw) ? raw : String(raw).split(',')
  const out = []
  const seen = new Set()
  for (const item of list) {
    const parsed = normScopeEntry(item)
    if (!parsed || seen.has(parsed.rel)) continue
    seen.add(parsed.rel)
    out.push(parsed)
  }
  return out
}

function extractFileNotesFromTables(mdText) {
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

    // 表头驱动状态机：动态识别文件路径列、变更性质列与摘要职责列，兼容 3 列及 4+ 列变更表
    const nextLine = (scanned[i + 1]?.line || '').trim()
    const isHeaderRow = nextLine.startsWith('|') && nextLine.split('|').slice(1, -1).every((c) => /^[-:\s]+$/.test(c.trim()))
    if (isHeaderRow || (!tableHeader && /^(?:模块|文件|路径|file|module|path)/i.test(cells[0]))) {
      let fileColIdx = cells.findIndex((c) => /(?:模块|文件|路径|file|module|path)/i.test(c))
      if (fileColIdx < 0) fileColIdx = 0
      const kindColIdx = cells.findIndex((c, idx) => idx !== fileColIdx && /(?:变更性质|改动性质|性质|操作|类型|action|kind|change)/i.test(c))
      let summaryColIdx = cells.findIndex((c, idx) => idx !== fileColIdx && idx !== kindColIdx && /(?:核心职责|改什么|变更内容|摘要|说明|职责|描述|summary|what|description)/i.test(c))
      if (summaryColIdx < 0) {
        summaryColIdx = kindColIdx >= 0 && kindColIdx + 1 < cells.length ? kindColIdx + 1 : (cells.length - 1)
      }
      tableHeader = { fileColIdx, kindColIdx, summaryColIdx }
      continue
    }

    const fileIdx = tableHeader ? tableHeader.fileColIdx : 0
    const kindIdx = tableHeader ? tableHeader.kindColIdx : 1
    const sumIdx = tableHeader ? tableHeader.summaryColIdx : 2
    if (fileIdx >= cells.length || sumIdx >= cells.length) continue
    const kindCell = kindIdx >= 0 && kindIdx < cells.length ? cleanMdInline(cells[kindIdx], 32) : ''
    if (kindIdx >= 0 && !/(?:新增|修改|移除|删除|重构|升级|收口|同步|add|mod|rem|upd)/i.test(kindCell)) continue
    const summaryCell = cleanMdInline(cells[sumIdx], 0)
    if (!summaryCell) continue
    const rawFileCell = cells[fileIdx] || ''
    const fileTokens = [...rawFileCell.matchAll(/`([^`]+)`/g)].map((m) => m[1])
    const candidates = fileTokens.length > 0 ? fileTokens : rawFileCell.split(/[、,，\s]+/)
    const isNewRow = /(?:新增|add)/i.test(kindCell)
    const isRemovedRow = /(?:移除|删除|废弃|下线|rem|del)/i.test(kindCell)
    for (const cand of candidates) {
      const parsed = normScopeEntry(cand)
      if (!parsed) continue
      const isDirKey = parsed.rel.endsWith('/') || !parsed.rel.includes('.')
      if (!isDirKey && !parsed.rel.includes('.')) continue
      if (!notes.has(parsed.rel)) {
        notes.set(parsed.rel, {
          kind: kindCell || (isRemovedRow ? '移除' : (isNewRow ? '新增' : '修改')),
          what: summaryCell,
          isNew: parsed.isNew || isNewRow,
          isRemoved: parsed.isRemoved || isRemovedRow,
        })
      }
    }
  }
  return notes
}

function extractImpactLinePaths(mdText) {
  const out = []
  const seen = new Set()
  for (const rawLine of String(mdText ?? '').split(/\r?\n/)) {
    const m = /^\s*-\s*\*\*(?:影响路径|涉及文件|变更文件)\*\*\s*[:：]\s*(.+)$/.exec(rawLine)
    if (!m) continue
    for (const tok of m[1].matchAll(/`([^`]+)`/g)) {
      const parsed = normScopeEntry(tok[1])
      if (!parsed || !parsed.rel.includes('.') || seen.has(parsed.rel)) continue
      seen.add(parsed.rel)
      out.push(parsed)
    }
  }
  return out
}

function splitMarkdownSections(mdText) {
  const sections = []
  let curHeading = ''
  let curLines = []
  for (const info of scanLines(String(mdText ?? '').replace(/\r\n/g, '\n'))) {
    const h = !info.inFence && /^(#{2,4})\s+(.+)$/.exec(info.line.trim())
    if (h) {
      if (curHeading || curLines.length > 0) sections.push({ heading: curHeading, lines: curLines })
      curHeading = h[2].trim()
      curLines = []
    } else {
      curLines.push(info.line)
    }
  }
  if (curHeading || curLines.length > 0) sections.push({ heading: curHeading, lines: curLines })
  return sections
}

function extractBulletsFromLines(lines, limit = 6) {
  const out = []
  for (const rawLine of lines) {
    const m = /^\s*(?:[-*]|\d+\.)\s+(.+)$/.exec(rawLine)
    if (!m) continue
    const txt = cleanMdInline(m[1], 0)
    if (!txt || /^\[[ xX]\]\s*C\d+/i.test(txt) || /^(?:无|待确认[:：]?\s*无)$/i.test(txt) || isTemplatePlaceholderText(txt)) continue
    out.push(txt)
    if (out.length >= limit) break
  }
  return out
}

function extractStructuredFieldsFromDoc(docText) {
  const goals = []
  const nonGoals = []
  const decisions = []
  let specSummaryLine = ''
  const sections = splitMarkdownSections(docText)

  for (const rawLine of String(docText ?? '').split(/\r?\n/)) {
    const oneLiner = /^\s*-\s*\*\*变更一句话\*\*\s*[:：]\s*(.+)$/.exec(rawLine)
    if (oneLiner && !specSummaryLine) {
      const val = cleanMdInline(oneLiner[1], 0)
      if (!isTemplatePlaceholderText(val)) specSummaryLine = val
    }
    const whatToChange = /^\s*-\s*\*\*要改什么\*\*\s*[:：]\s*(.+)$/.exec(rawLine)
    if (whatToChange) goals.push(cleanMdInline(whatToChange[1], 0))
    const notChange = /^\s*-\s*\*\*(?:不改什么|本期不做)\*\*\s*[:：]\s*(.+)$/.exec(rawLine)
    if (notChange) nonGoals.push(cleanMdInline(notChange[1], 0))
    const confirmed = /^\s*-\s*已确认\s*[:：]\s*(.+)$/.exec(rawLine)
    if (confirmed) decisions.push(cleanMdInline(confirmed[1], 0))
    const door = /^\s*-\s*\*\*门型判定\*\*\s*[:：]\s*(.+)$/.exec(rawLine)
    if (door) decisions.push(`门型：${cleanMdInline(door[1], 0)}`)
  }

  for (const sec of sections) {
    const h = sec.heading
    if (/(?:产品目标|核心目标|^(?:\d+(?:\.\d+)?\.?\s*)?目标(?:\s|$|与))/.test(h)) {
      goals.push(...extractBulletsFromLines(sec.lines, 5))
    } else if (/(?:明确不做|Non-Goals|不在本次范围|非目标)/i.test(h)) {
      nonGoals.push(...extractBulletsFromLines(sec.lines, 5))
    } else if (/(?:架构决策|关键决策|设计决策|已拍板决策)/.test(h)) {
      decisions.push(...extractBulletsFromLines(sec.lines, 6))
    } else if (/备选方案与否决理由/.test(h)) {
      for (const rawLine of sec.lines) {
        const line = rawLine.trim()
        if (!line.startsWith('|')) continue
        const cells = line.split('|').slice(1, -1).map((c) => c.trim())
        if (cells.length >= 2 && /(?:\(已选\)|（已选）|已选)/.test(cells[0])) {
          decisions.push(`${cleanMdInline(cells[0], 0)}：${cleanMdInline(cells[1], 0)}`)
        }
      }
    }
  }

  const keepReal = (arr) => uniqClean(arr).filter((x) => !isTemplatePlaceholderText(x))
  const cleanGoals = keepReal(goals)
  if (cleanGoals.length === 0 && specSummaryLine) cleanGoals.push(specSummaryLine)
  return {
    goals: cleanGoals.slice(0, 6),
    nonGoals: keepReal(nonGoals).slice(0, 6),
    decisions: keepReal(decisions).slice(0, 8),
    specSummaryLine,
  }
}

function docMatchesTask(doc, norm) {
  const targetTask = norm.taskId ? sanitizeBriefKey(norm.taskId) : null
  const targetKey = sanitizeBriefKey(norm.briefKey)
  const docTask = doc.taskId ? sanitizeBriefKey(doc.taskId) : (doc.data?.task_id ? sanitizeBriefKey(doc.data.task_id) : null)
  const docSlug = parseDocFilename(doc.rel)?.slug ? sanitizeBriefKey(parseDocFilename(doc.rel).slug) : null
  if (targetTask && docTask && docTask === targetTask) return true
  if (targetTask && docSlug && docSlug === targetTask) return true
  if (docTask && docTask === targetKey) return true
  if (docSlug && docSlug === targetKey) return true
  return false
}

/**
 * 按简报类型精确筛选关联规划文档（优先 workRoot 去重）：
 * - `kind === 'task'`：仅命中该切片 SPEC（若无则 Todo），绝不混入 Master PRD 或兄弟切片；
 * - `kind === 'master-prd'`：聚合 Master PRD + 关联全部活跃子切片 SPEC；
 * - `kind === 'topic'`：仅按 taskId / briefKey 精确命中。
 */
export function selectRelevantPlanDocs({ allDocs = [], norm, masterRel = null, effWork = '' }) {
  const dedup = new Map()
  for (const d of allDocs) {
    if (!d) continue
    const rel = posixPath(d.rel || '')
    if (!rel) continue
    const existing = dedup.get(rel)
    if (!existing || (effWork && d.root === effWork && existing.root !== effWork)) {
      dedup.set(rel, d)
    }
  }
  const allUnique = [...dedup.values()]
  const activeDocs = allUnique.filter((d) => !d.archived)
  const archivedDocs = allUnique.filter((d) => d.archived)

  if (norm.kind === 'master-prd') {
    const masterNorm = masterRel ? posixPath(masterRel) : null
    const masterBase = masterNorm ? basename(masterNorm) : null
    const isMatch = (d) => (
      (masterNorm && posixPath(d.rel) === masterNorm)
      || (d.kind === 'prd' && deriveMasterPrdBriefKey(d.rel) === norm.briefKey)
      || (masterBase && d.kind === 'spec' && typeof d.data?.related_prd === 'string' && d.data.related_prd.includes(masterBase))
    )
    const out = []
    const seenBase = new Set()
    for (const d of [...activeDocs.filter(isMatch), ...archivedDocs.filter(isMatch)]) {
      const bk = `${d.kind}:${basename(posixPath(d.rel))}`
      if (seenBase.has(bk)) continue
      seenBase.add(bk)
      out.push(d)
    }
    return out
  }

  if (norm.kind === 'task') {
    const pickKind = (kind) => {
      const act = activeDocs.filter((d) => d.kind === kind && docMatchesTask(d, norm))
      if (act.length > 0) return act
      return archivedDocs.filter((d) => d.kind === kind && docMatchesTask(d, norm))
    }
    const specs = pickKind('spec')
    const todos = pickKind('todo')
    const merged = [...specs, ...todos]
    if (merged.length > 0) return merged
    const fallbackAct = activeDocs.filter((d) => d.kind !== 'prd' && docMatchesTask(d, norm))
    return fallbackAct.length > 0 ? fallbackAct : archivedDocs.filter((d) => d.kind !== 'prd' && docMatchesTask(d, norm))
  }

  const topicAct = activeDocs.filter((d) => docMatchesTask(d, norm))
  return topicAct.length > 0 ? topicAct : archivedDocs.filter((d) => docMatchesTask(d, norm))
}

function ownedPathsOfFeature(f) {
  return [...new Set([
    ...(Array.isArray(f?.entrypoints) ? f.entrypoints : []),
    ...(Array.isArray(f?.modules) ? f.modules : []),
    ...(Array.isArray(f?.files) ? f.files : []),
    ...(Array.isArray(f?.tests) ? f.tests : []),
    ...(Array.isArray(f?.testRefs) ? f.testRefs : []),
  ].map((p) => posixPath(String(p || '')).replace(/^\.\//, '')).filter(Boolean))]
}

/**
 * 将 `scope_files` 精准映射到 `featureMap.features[]`：
 * 1. 先精确匹配 `entrypoints`/`modules`/`tests`/`testRefs`；
 * 2. 未精确命中者（如 `(new)` 新增文件）按最长目录前缀 + 该目录拥有文件数择优归属单个最近模块。
 */
export function mapScopeFilesToFeatures(scopeEntries = [], featureMap = {}) {
  const features = Array.isArray(featureMap?.features) ? featureMap.features : []
  const byFeature = new Map()
  const addHit = (fid, entry) => {
    if (!byFeature.has(fid)) byFeature.set(fid, [])
    const arr = byFeature.get(fid)
    if (!arr.some((x) => x.rel === entry.rel)) arr.push(entry)
  }

  const featureMeta = features.map((f) => {
    const owned = ownedPathsOfFeature(f)
    const ownedSet = new Set(owned)
    const dirCounts = new Map()
    for (const p of owned) {
      const dir = posixPath(dirname(p))
      if (dir && dir !== '.') dirCounts.set(dir, (dirCounts.get(dir) || 0) + 1)
    }
    return { id: f.id, ownedSet, dirCounts }
  })

  for (const entry of scopeEntries) {
    const fp = entry.rel
    const exactHits = featureMeta.filter((fm) => fm.ownedSet.has(fp))
    if (exactHits.length > 0) {
      for (const hit of exactHits) addHit(hit.id, entry)
      continue
    }
    const fpDir = posixPath(dirname(fp))
    if (!fpDir || fpDir === '.') continue
    let best = null
    for (const fm of featureMeta) {
      for (const [dir, count] of fm.dirCounts.entries()) {
        let depth = 0
        if (fpDir === dir) depth = dir.split('/').length * 2
        else if (fpDir.startsWith(`${dir}/`)) depth = dir.split('/').length * 2 - 1
        else continue
        const score = depth * 1000 + Math.min(999, count)
        if (!best || score > best.score || (score === best.score && fm.id.localeCompare(best.id) < 0)) {
          best = { id: fm.id, score }
        }
      }
    }
    if (best) addHit(best.id, entry)
  }

  return byFeature
}

function criteriaOrderNum(id) {
  const m = /^C(\d+)$/i.exec(String(id || ''))
  return m ? Number(m[1]) : 9999
}

function lookupFileNote(rel, fileNotes, baseCount) {
  if (fileNotes.has(rel)) return fileNotes.get(rel)
  for (const [k, info] of fileNotes.entries()) {
    const dirK = k.endsWith('/') ? k : (!k.includes('.') ? `${k}/` : '')
    if (dirK && rel.startsWith(dirK)) return info
  }
  const bn = basename(rel)
  if (bn && (baseCount.get(bn) || 0) === 1) {
    for (const [k, info] of fileNotes.entries()) {
      if (basename(k) === bn) return info
    }
  }
  return null
}

function collectMatchTokens(fid, featureMeta, rels) {
  const toks = new Set()
  const add = (raw) => {
    const s = String(raw || '').trim().toLowerCase()
    if (s.length >= 3 && !GENERIC_STEM_SET.has(s)) toks.add(s)
  }
  add(fid)
  for (const seg of String(fid || '').split(/[-_./]+/)) if (seg.length >= 4) add(seg)
  const title = String(featureMeta?.title || featureMeta?.name || '').trim()
  if (title.length >= 2) toks.add(title.toLowerCase())
  for (const seg of title.split(/[\s、，,：:（()）/·]+/)) if (seg.length >= 3) add(seg)
  for (const r of rels) {
    add(r)
    const bn = basename(r)
    add(bn)
    const stem = bn.replace(/\.[^.]+$/, '')
    add(stem)
    for (const part of stem.split(/[-_.]+/)) if (part.length >= 4) add(part)
  }
  return [...toks]
}

function deriveModuleDiffState({ entries, fileNotes, baseCount, prStatusByFile }) {
  if (!entries.length) return 'modified'
  let addedCnt = 0
  let removedCnt = 0
  for (const e of entries) {
    const fn = lookupFileNote(e.rel, fileNotes, baseCount)
    const st = prStatusByFile.get(e.rel) || ''
    const isRem = Boolean(e.isRemoved || fn?.isRemoved || /(?:移除|删除|废弃|下线)/i.test(fn?.kind || '') || st === 'D')
    const isAdd = !isRem && Boolean(e.isNew || fn?.isNew || /(?:新增)/i.test(fn?.kind || '') || st === 'A')
    if (isRem) removedCnt += 1
    else if (isAdd) addedCnt += 1
  }
  if (removedCnt === entries.length) return 'removed'
  if (addedCnt === entries.length) return 'added'
  return 'modified'
}

function synthesizeModuleChangeNote({
  fid,
  featureMeta,
  entries,
  fileNotes,
  baseCount,
  criteria,
  docHighlights,
  specSummaryLine,
  goals,
  prHunkStats,
  prCommitSubjects = [],
  derivedState,
}) {
  const rels = entries.map((e) => e.rel)
  const noteParts = []
  const seenNote = new Set()
  for (const e of entries) {
    const fn = lookupFileNote(e.rel, fileNotes, baseCount)
    if (fn?.what) {
      const prefix = (e.isRemoved || fn.isRemoved) ? '[移除] ' : ((e.isNew || fn.isNew || fn.kind === '新增') ? '[新增] ' : '')
      const line = `${prefix}${basename(e.rel)}: ${cleanMdInline(fn.what, 0)}`
      if (!seenNote.has(line)) { seenNote.add(line); noteParts.push(line) }
    }
  }

  const tokens = collectMatchTokens(fid, featureMeta, rels)
  const matchesTokens = (text) => {
    const low = String(text || '').toLowerCase()
    return tokens.some((tok) => low.includes(tok))
  }
  const matchedCriteria = criteria.filter((c) => matchesTokens(c.text))
  const matchedDocBullets = docHighlights.filter((b) => matchesTokens(b)).slice(0, 3)

  let noteItems = []
  if (noteParts.length > 0) {
    noteItems = noteParts
  } else if (matchedCriteria.length > 0) {
    noteItems = matchedCriteria.slice(0, 4).map((c) => `${c.id}: ${cleanMdInline(c.text, 0)}`)
  } else if (matchedDocBullets.length > 0) {
    noteItems = matchedDocBullets
  } else if (rels.length > 0) {
    let addSum = 0
    let delSum = 0
    const perFileFactual = []
    for (const r of rels) {
      const hs = prHunkStats.get(r)
      if (hs) {
        addSum += hs.added
        delSum += hs.removed
        const symPart = hs.symbols?.length ? `（涉及 ${hs.symbols.slice(0, 3).join('、')}）` : ''
        perFileFactual.push(`${basename(r)}: +${hs.added}/-${hs.removed} 行${symPart}`)
      }
    }
    const statTag = (addSum || delSum) ? `（+${addSum}/-${delSum} 行）` : ''
    const ctx = cleanMdInline(specSummaryLine || goals[0] || '', 0)
    if (ctx) {
      noteItems = [`${ctx}${statTag}`]
    } else if (perFileFactual.length > 0) {
      const commitHead = Array.isArray(prCommitSubjects) && prCommitSubjects.length > 0 ? cleanMdInline(prCommitSubjects[0], 0) : ''
      noteItems = commitHead ? [`提交摘要：${commitHead}`, ...perFileFactual.slice(0, 4)] : perFileFactual.slice(0, 4)
    }
  }

  return {
    note: noteItems.join('；'),
    noteItems,
    scopeFiles: rels.slice(0, 24),
    criteriaRefs: matchedCriteria.map((c) => c.id).slice(0, 12),
  }
}

/**
 * 汇总匹配规划文档的自动投影结果：范围文件、模块映射、模块级改动说明、目标/非目标/决策与验收标准。
 */
export function extractPlanDocProjection({ relevantDocs = [], featureMap = {}, manualFeatureChanges = {}, prDiff = null }) {
  const scopeEntries = []
  const seenScope = new Set()
  const fileNotes = new Map()
  const goals = []
  const nonGoals = []
  const decisions = []
  const docHighlights = []
  const criteriaById = new Map()
  let specSummaryLine = ''
  const addScope = (se) => {
    if (!se?.rel || seenScope.has(se.rel)) return
    seenScope.add(se.rel)
    scopeEntries.push(se)
  }

  for (const d of relevantDocs) {
    for (const se of parseScopeFilesFromFrontmatter(d.data)) addScope(se)
    const tblNotes = extractFileNotesFromTables(d.text)
    for (const [rel, info] of tblNotes.entries()) {
      if (!fileNotes.has(rel)) fileNotes.set(rel, info)
      if (rel.includes('.') && !rel.endsWith('/')) addScope({ rel, isNew: Boolean(info.isNew), isRemoved: Boolean(info.isRemoved) })
    }
    for (const imp of extractImpactLinePaths(d.text)) addScope(imp)
    const fields = extractStructuredFieldsFromDoc(d.text)
    goals.push(...fields.goals)
    nonGoals.push(...fields.nonGoals)
    decisions.push(...fields.decisions)
    if (!specSummaryLine && fields.specSummaryLine) specSummaryLine = fields.specSummaryLine
    for (const sec of splitMarkdownSections(d.text)) {
      if (/^(?:验收|风险|回滚|完成后|附录)/.test(sec.heading)) continue
      docHighlights.push(...extractBulletsFromLines(sec.lines, 8))
    }

    for (const c of extractCriteria(d.text)) {
      if (!criteriaById.has(c.id)) {
        criteriaById.set(c.id, { id: c.id, text: cleanMdInline(c.text, 0), checked: Boolean(c.checked), source: d.rel })
      }
    }
  }
  const prStatusByFile = new Map()
  const prHunkStats = new Map()
  const prCommitSubjects = Array.isArray(prDiff?.commitSubjects) ? prDiff.commitSubjects.map((s) => String(s || '').trim()).filter(Boolean) : []
  for (const [k, v] of Object.entries(prDiff?.fileStatuses || {})) {
    const p = normScopeEntry(k)
    if (p) prStatusByFile.set(p.rel, String(v || '').toUpperCase())
  }
  for (const hf of Array.isArray(prDiff?.hunks?.files) ? prDiff.hunks.files : []) {
    const p = normScopeEntry(hf?.file)
    if (!p) continue
    const syms = []
    for (const ln of Array.isArray(hf.lines) ? hf.lines : []) {
      const m = /^[+-]\s*(?:export\s+)?(?:async\s+)?(?:function|class|const)\s+([A-Za-z_][A-Za-z0-9_]{2,})/.exec(String(ln || ''))
      if (m && !syms.includes(m[1])) syms.push(m[1])
      if (syms.length >= 4) break
    }
    prHunkStats.set(p.rel, { added: Number(hf.addedCount) || 0, removed: Number(hf.removedCount) || 0, symbols: syms })
    if (hf.status && !prStatusByFile.has(p.rel)) prStatusByFile.set(p.rel, String(hf.status).toUpperCase())
  }
  for (const mf of Array.isArray(prDiff?.materialFiles) ? prDiff.materialFiles : []) {
    const parsed = normScopeEntry(mf)
    if (parsed) addScope(parsed)
  }

  const baseCount = new Map()
  for (const k of fileNotes.keys()) {
    const bn = basename(k)
    if (bn) baseCount.set(bn, (baseCount.get(bn) || 0) + 1)
  }
  const featureMetaById = new Map((Array.isArray(featureMap?.features) ? featureMap.features : []).map((f) => [f.id, f]))
  const cleanHighlights = uniqClean(docHighlights)
  const cleanGoals = uniqClean(goals).slice(0, 6)

  const criteria = [...criteriaById.values()].sort((a, b) => criteriaOrderNum(a.id) - criteriaOrderNum(b.id))
  const mappedByFeature = mapScopeFilesToFeatures(scopeEntries, featureMap)
  const autoModifiedFeatureIds = [...mappedByFeature.keys()]

  const mergedFeatureChanges = {}
  for (const [fid, val] of Object.entries(manualFeatureChanges || {})) {
    mergedFeatureChanges[fid] = { ...val }
  }
  for (const [fid, entries] of mappedByFeature.entries()) {
    const derivedState = deriveModuleDiffState({ entries, fileNotes, baseCount, prStatusByFile })
    const synth = synthesizeModuleChangeNote({
      fid,
      featureMeta: featureMetaById.get(fid) || null,
      entries,
      fileNotes,
      baseCount,
      criteria,
      docHighlights: cleanHighlights,
      specSummaryLine,
      goals: cleanGoals,
      prHunkStats,
      prCommitSubjects,
      derivedState,
    })
    const prev = mergedFeatureChanges[fid]
    if (prev) {
      mergedFeatureChanges[fid] = {
        ...prev,
        ...(prev.state ? {} : { state: derivedState }),
        ...(prev.note || (prev.before && prev.after) ? {} : { note: synth.note, noteItems: synth.noteItems }),
        scopeFiles: prev.scopeFiles?.length ? prev.scopeFiles : synth.scopeFiles,
        criteriaRefs: prev.criteriaRefs?.length ? prev.criteriaRefs : synth.criteriaRefs,
      }
    } else {
      mergedFeatureChanges[fid] = {
        state: derivedState,
        note: synth.note,
        noteItems: synth.noteItems,
        scopeFiles: synth.scopeFiles,
        criteriaRefs: synth.criteriaRefs,
      }
    }
  }

  return {
    scopeFiles: scopeEntries.map((e) => e.rel),
    autoModifiedFeatureIds,
    mergedFeatureChanges,
    goals: cleanGoals,
    nonGoals: uniqClean(nonGoals).slice(0, 6),
    decisions: uniqClean(decisions).slice(0, 8),
    criteria,
    specSummaryLine,
  }
}

function parseExplicitSliceWave(slice, masterPrdText = '') {
  const fmWave = Number(slice?.data?.wave)
  if (Number.isInteger(fmWave) && fmWave >= 1) return fmWave
  const titleText = `${slice?.title || ''} ${slice?.rel || ''}`
  const tm = /(?:wave\s*|第\s*|W)(\d+)/i.exec(titleText)
  if (tm && Number(tm[1]) >= 1) return Number(tm[1])
  if (masterPrdText && slice?.key) {
    const keyRe = new RegExp(`(?:Wave\\s*|W|第\\s*)(\\d+)[^\\n]*${String(slice.key).replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}`, 'i')
    const pm = keyRe.exec(masterPrdText)
    if (pm && Number(pm[1]) >= 1) return Number(pm[1])
  }
  return 1
}

export function computeChildSlicesWithWaves({ sliceGraph, masterRel, masterPrdText = '', resolveBriefKey }) {
  if (!masterRel) return []
  const normMaster = String(masterRel).replace(/\\/g, '/')
  const masterBase = normMaster.split('/').pop()
  const raw = sliceGraph.slices
    .filter((s) => s.kind === 'spec' && s.masterRel && (
      String(s.masterRel).replace(/\\/g, '/') === normMaster
      || (masterBase && String(s.masterRel).replace(/\\/g, '/').split('/').pop() === masterBase)
    ))
    .map((s) => ({
      key: s.key, title: String(s.data?.title || s.key).trim(), rel: s.rel, data: s.data || {},
      status: s.status, done: s.done, dependsOn: Array.isArray(s.dependsOn) ? s.dependsOn : [],
      scopeCount: s.scopeFiles.length,
    }))
  const sliceByKey = new Map(raw.map((s) => [s.key, s]))
  const waveMemo = new Map()
  const computeWave = (key, visiting = new Set()) => {
    if (waveMemo.has(key)) return waveMemo.get(key)
    if (visiting.has(key)) return 1
    visiting.add(key)
    const sl = sliceByKey.get(key)
    let depth = 1, hasDep = false
    for (const dep of sl?.dependsOn || []) {
      if (sliceByKey.has(dep)) { hasDep = true; depth = Math.max(depth, computeWave(dep, visiting) + 1) }
    }
    if (!hasDep && sl) depth = Math.max(depth, parseExplicitSliceWave(sl, masterPrdText))
    visiting.delete(key)
    waveMemo.set(key, depth)
    return depth
  }
  return raw
    .map((s) => ({ ...s, briefKey: resolveBriefKey(s), wave: computeWave(s.key) }))
    .sort((a, b) => (a.wave - b.wave) || a.key.localeCompare(b.key))
}
