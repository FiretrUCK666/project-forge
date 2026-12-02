/**
 * doc-snapshot.mjs —— 规划文档客观结构快照、跨轮防退化比对、总控 PRD 闭环评估与极简工单底线校验。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），零反引号/驼峰数量门槛与零 5 段工单模板正则。
 */

import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { readPlanCritiqueEntrySync } from './critique-store.mjs'
import { parseDocFrontmatter } from './doc-frontmatter.mjs'
import { prepareExecInvocation } from './exec.mjs'
import { EXIT } from './exit-codes.mjs'
import { posixPath, readTextSafe } from './git.mjs'
import { hasDotGitInAncestors, readHeadFast, resolveGitDirFast } from './git-fast.mjs'
import { scanLines, stripHtmlCommentsOutsideFences, stripMarkdownCodeSpans } from './markdown-scan.mjs'
import { collectMasterPrdSpecTexts, evaluateMasterPrdClosureState } from './master-criteria-sync.mjs'
import { DECIDED_RE, analyzePendingDecisions } from './pending-decisions.mjs'
import { indexPlanDocs, resolvePlanDocRoots } from './plan-index.mjs'

export { collectMasterPrdSpecTexts, evaluateMasterPrdClosureState }

export const PLACEHOLDER_TEXT_RE = /(?:待补齐|待补充|待填写|待核实|\bTBD\b|\bFIXME\b|<!--\s*(?:project-forge:\s*)?fill)/i
export const VAGUE_FLUFF_RE = /(?:提高质量|提升质量|保证稳定|确保稳定|保持稳定|确保安全|优化体验|提升体验|增强体验|改善体验|完善功能|优化功能|增强功能|做好测试|提升性能|改善性能|优化性能|增强健壮性|提升健壮性|代码整洁|按需处理|合理设计|合理规划|全面优化|整体提升|正常工作|正常运行|improve\s+(?:experience|quality|performance)|enhance\s+(?:experience|stability|quality)|ensure\s+stability|optimize\s+feature)/i

export const ISSUE_QUALITY_RULES = Object.freeze({
  version: 2,
  singleChannel: 'hydrateIssueBody -> validateIssueBodyQuality -> TaskBackend.createIssue',
  exitCode: EXIT.FACT,
  code: 'BLOCKED_ISSUE_QUALITY_INCOMPLETE',
  baselineItems: Object.freeze(['nonEmpty', 'validDocRefs']),
})

const ANGLE_PLACEHOLDER_RE = /<[^>\n]{1,120}>/g
const ANGLE_PLACEHOLDER_SINGLE_RE = /<[^>\n]{1,120}>/
const EXACT_STUB_RE = /^(?:待补齐|待补充|待填写|待核实|待定|待确认|暂无|暂缺|无|没有|略|同上|tbd|tba|todo|fixme|none|n\/a|na|-+|—+|_+)$/i
const PLAN_DOC_PATH_RE = /(?:^|[\s`'"(\[（:：,、])((?:\.\/)?docs\/(?:archive\/)?(?:prd|specs|todo)\/[^\s`'")\]>]+?\.md)(?=$|[\s`'")\]>,，。；;、])/gi

const SECTION_SPECS = Object.freeze([
  { id: 'non-goals', label: '不做什么', keywords: ['本期不做', '明确不做', '非目标', 'Non-Goals', '不在本次范围', '范围外', 'Out of scope', '不做'] },
  { id: 'goal', label: '要做什么', keywords: ['要解决的问题', '背景与边界', '背景', '目标', '要改什么', '任务范围', '需求描述', '动机', '现状', 'Why', 'Problem', 'Motivation', 'Goal', 'Overview'] },
  { id: 'design', label: '设计方案与契约变更', keywords: ['设计方案', '契约变更', '接口变更', '方案与契约'] },
  { id: 'alternatives', label: '备选方案与否决理由', keywords: ['备选方案', '否决理由', '方案对比'] },
  { id: 'reuse', label: '复用既有模块', keywords: ['复用既有模块', '复用模块', '可复用', '已有能力'] },
])

const INLINE_CHECK_LABELS = Object.freeze([
  { id: 'goal', label: '要改什么 / 目标', re: /^-\s+\*\*(?:要改什么|要做什么|目标|影响路径|改动路径|修改文件)\*\*\s*[:：]\s*(.*)$/ },
  { id: 'non-goals', label: '本期不做', re: /^-\s+\*\*(?:本期不做|非目标|不做|不改什么|不动什么)\*\*\s*[:：]\s*(.*)$/ },
  { id: 'reuse', label: '复用既有模块', re: /^-\s+\*\*(?:复用既有模块|复用模块)\*\*\s*[:：]\s*(.*)$/ },
])

const SUB_NON_GOALS_RE = /^###\s*(?:明确不做|本期不做|非目标|Non-Goals|不在本次范围|范围外|Out\s+of\s+scope)/i
const SUB_GOAL_RE = /^###\s*(?:本次要做|In\s+Scope|要改什么|要做什么|目标|本次范围)/i

/** 判断剥离空白、注释与列表标记后的值是否属于无实质内容占位桩。 */
export function isStubValue(rawText) {
  const stripped = String(rawText ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(ANGLE_PLACEHOLDER_RE, '')
    .replace(/^\s*[-*]\s+/, '')
    .replace(/^\s*\d+[.、)]\s+/, '')
    .replace(/^\s*\*\*[^*\n]+\*\*\s*[:：]\s*/, '')
    .replace(/[。.;；,，:：\s]+$/g, '')
    .replace(/^[。.;；,，:：\s]+/g, '')
    .trim()
  if (!stripped) return true
  if (EXACT_STUB_RE.test(stripped)) return true
  if (PLACEHOLDER_TEXT_RE.test(stripped) && stripped.length <= 24) return true
  return false
}

function normalizeSectionText(raw) {
  return String(raw ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n')
    .filter((l) => !/^\s*>/.test(l))
    .join('\n')
    .trim()
}

function isEmptyTableShell(sectionText) {
  const nonEmpty = String(sectionText ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
  if (nonEmpty.length === 0) return true
  if (nonEmpty.some((l) => !l.startsWith('|'))) return false
  const dataRows = nonEmpty.filter((l) => !/^\|(?:\s*:?-+:?\s*\|)+$/.test(l))
  return dataRows.length <= 1
}

function hasExplicitStubOnlyContent(sectionText) {
  const lines = String(sectionText ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('>') && !/^\|(?:\s*:?-+:?\s*\|)+$/.test(l) && !/^#{3,6}\s+/.test(l))
  if (lines.length === 0) return true
  const withoutAngles = lines.filter((l) => !ANGLE_PLACEHOLDER_SINGLE_RE.test(stripMarkdownCodeSpans(l)) || PLACEHOLDER_TEXT_RE.test(stripMarkdownCodeSpans(l)))
  if (withoutAngles.length === 0) return false
  return withoutAngles.every((l) => isStubValue(l))
}

function collectObjectiveRefs(text) {
  const src = String(text ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/^#{1,6}\s+[^\n]*$/gm, '')
  const out = new Set()
  for (const m of src.matchAll(/`([^`\n]+)`/g)) {
    const tok = m[1].trim()
    if (!tok || /^<[^>\n]+>$/.test(tok) || PLACEHOLDER_TEXT_RE.test(tok)) continue
    out.add(`\`${tok}\``)
  }
  for (const m of src.matchAll(/\bC\d+\b/g)) out.add(m[0].toUpperCase())
  return [...out].sort()
}

function splitNamedSections(bodyText) {
  const scanned = scanLines(String(bodyText ?? '').replace(/\r\n/g, '\n'))
  const blocks = []
  let cur = null
  for (const info of scanned) {
    if (!info.inFence && /^##\s+(.+)$/.test(info.line)) {
      if (cur) blocks.push(cur)
      cur = { title: info.line.replace(/^##\s+/, '').trim(), line: info.index + 1, lines: [] }
      continue
    }
    if (cur) cur.lines.push({ lineNo: info.index + 1, text: info.line, inFence: info.inFence })
  }
  if (cur) blocks.push(cur)
  return blocks
}

function matchSectionId(title) {
  const low = String(title ?? '').toLowerCase()
  for (const spec of SECTION_SPECS) {
    if (spec.keywords.some((kw) => low.includes(kw.toLowerCase()))) return spec.id
  }
  return null
}

function splitSubSectionsWithLineNos(blk) {
  const subs = []
  const preLines = []
  let cur = null
  for (const ln of blk.lines) {
    if (!ln.inFence && /^###\s+/.test(ln.text)) {
      if (cur) subs.push(cur)
      cur = { title: ln.text.replace(/^###\s+/, '').trim(), rawHeading: ln.text, lineNo: ln.lineNo, lines: [] }
      continue
    }
    if (cur) cur.lines.push(ln.text)
    else preLines.push(ln.text)
  }
  if (cur) subs.push(cur)
  return { preLines, subs }
}

function resolveInspectableUnits(blk) {
  const id = matchSectionId(blk.title)
  if (!id) return []
  const rawSec = blk.lines.map((l) => l.text).join('\n')
  if (id === 'non-goals' || id === 'goal') {
    const { preLines, subs } = splitSubSectionsWithLineNos(blk)
    const hasScopedSubs = subs.some((s) => SUB_NON_GOALS_RE.test(s.rawHeading) || SUB_GOAL_RE.test(s.rawHeading))
    if (hasScopedSubs) {
      const units = []
      if (normalizeSectionText(preLines.join('\n'))) {
        units.push({ id, label: blk.title, lineNo: blk.line, rawText: preLines.join('\n'), key: `${blk.line}:pre:${id}` })
      }
      for (const sub of subs) {
        const subId = SUB_NON_GOALS_RE.test(sub.rawHeading)
          ? 'non-goals'
          : (SUB_GOAL_RE.test(sub.rawHeading) ? 'goal' : (id === 'non-goals' ? 'goal' : id))
        units.push({ id: subId, label: sub.title, lineNo: sub.lineNo, rawText: sub.lines.join('\n'), key: `${sub.lineNo}:sub:${subId}` })
      }
      return units
    }
  }
  return [{ id, label: blk.title, lineNo: blk.line, rawText: rawSec, key: `${blk.line}:${id}` }]
}

/** 客观结构校验核心章节：仅拦截空壳、空表与纯占位词，不要求反引号或驼峰标识符计数。 */
export function checkCoreSubstantiveness(bodyText, docType) {
  if (!['prd', 'spec', 'todo'].includes(docType)) return []
  const errors = []
  const blocks = splitNamedSections(bodyText)
  const seenKeys = new Set()

  const inspectChunk = ({ id, label, lineNo, rawText, key }) => {
    if (seenKeys.has(key)) return
    seenKeys.add(key)
    const cleaned = normalizeSectionText(rawText)
    if (!cleaned || isEmptyTableShell(cleaned)) {
      errors.push({
        code: 'DOC_STUB_PLACEHOLDER',
        line: lineNo,
        section: id,
        message: `第 ${lineNo} 行「${label}」为空壳或空表，缺少实质内容`,
        fixHint: `请为「${label}」补充真实说明或明确边界。`,
      })
      return
    }
    if (hasExplicitStubOnlyContent(cleaned)) {
      errors.push({
        code: 'DOC_STUB_PLACEHOLDER',
        line: lineNo,
        section: id,
        message: `第 ${lineNo} 行「${label}」仅含占位词（如待补齐/暂无/暂缺/无），不允许过审`,
        fixHint: `请将「${label}」替换为具体说明或明确排除对象。`,
      })
    }
  }

  for (const blk of blocks) {
    if (!matchSectionId(blk.title)) continue
    for (let li = 0; li < blk.lines.length; li += 1) {
      const ln = blk.lines[li]
      if (ln.inFence) continue
      for (const itemSpec of INLINE_CHECK_LABELS) {
        const m = itemSpec.re.exec(ln.text.trim())
        if (!m) continue
        let tailClean = m[1].trim().replace(/<!--[\s\S]*?-->/g, '').trim()
        if (!tailClean) {
          const parentIndent = ln.text.length - ln.text.trimStart().length
          const childLines = []
          for (let j = li + 1; j < blk.lines.length; j += 1) {
            const sub = blk.lines[j]
            if (sub.inFence) break
            const subTrim = sub.text.trim()
            if (!subTrim) { if (childLines.length > 0) break; continue }
            if ((sub.text.length - sub.text.trimStart().length) <= parentIndent) break
            const cleanedChild = subTrim.replace(/<!--[\s\S]*?-->/g, '').trim()
            if (cleanedChild) childLines.push(cleanedChild)
          }
          if (childLines.length > 0) tailClean = childLines.join('\n')
        }
        const tailNoCode = stripMarkdownCodeSpans(tailClean)
        if (ANGLE_PLACEHOLDER_SINGLE_RE.test(tailNoCode) && !PLACEHOLDER_TEXT_RE.test(tailNoCode)) continue
        const isMultilineStub = tailClean.includes('\n')
          ? tailClean.split('\n').every((cl) => isStubValue(cl))
          : isStubValue(tailClean)
        if (isMultilineStub) {
          errors.push({
            code: 'DOC_STUB_PLACEHOLDER',
            line: ln.lineNo,
            section: itemSpec.id,
            message: `第 ${ln.lineNo} 行「${itemSpec.label}」为占位桩（${tailClean || '空'}），不允许通过`,
            fixHint: `请填写具体的「${itemSpec.label}」。`,
          })
        }
      }
    }
    for (const unit of resolveInspectableUnits(blk)) inspectChunk(unit)
  }

  return errors
}

/** 客观判定文本非空、非空表且非占位桩。 */
export function isSubstantiveText(rawText) {
  const cleaned = normalizeSectionText(rawText)
  if (!cleaned || isEmptyTableShell(cleaned) || hasExplicitStubOnlyContent(cleaned)) return false
  if (ANGLE_PLACEHOLDER_SINGLE_RE.test(stripMarkdownCodeSpans(cleaned))) return false
  return true
}

/** 抽取规划文档的结构化快照，供跨轮防退化对比与 critique_anchors 落盘。 */
export function extractDocSnapshot(rawText) {
  const norm = String(rawText ?? '').replace(/\r\n/g, '\n')
  const body = norm.replace(/^---\n[\s\S]*?\n---\n*/, '')
  const blocks = splitNamedSections(body)
  const sections = {}
  const allAnchors = new Set()
  const coreSections = new Set()

  for (const blk of blocks) {
    for (const unit of resolveInspectableUnits(blk)) {
      const { id, rawText: rawUnit } = unit
      const substantive = isSubstantiveText(rawUnit)
      const refs = collectObjectiveRefs(rawUnit)
      if (!sections[id]) {
        sections[id] = { present: Boolean(normalizeSectionText(rawUnit)), substantive, anchors: new Set(refs) }
      } else {
        sections[id].present = sections[id].present || Boolean(normalizeSectionText(rawUnit))
        sections[id].substantive = sections[id].substantive || substantive
        for (const a of refs) sections[id].anchors.add(a)
      }
      if (substantive) coreSections.add(id)
      for (const a of refs) allAnchors.add(a)
    }
  }

  const fmSnap = parseDocFrontmatter(norm)
  const droppedCriteriaSet = new Set(
    (Array.isArray(fmSnap.data?.dropped_criteria) ? fmSnap.data.dropped_criteria : [])
      .map((x) => String(x ?? '').trim().toUpperCase())
      .filter((x) => /^C\d+$/.test(x)),
  )
  for (const dm of body.matchAll(/^-\s+已作废条款（[^）]+）：(C\d+)\b/gm)) droppedCriteriaSet.add(dm[1].toUpperCase())

  let criteriaCount = 0
  for (const info of scanLines(body)) {
    if (info.inFence) continue
    if (/^\s*-\s*\[[ xX]\]\s*C\d+\b/.test(info.line)) {
      criteriaCount += 1
      for (const a of collectObjectiveRefs(info.line)) allAnchors.add(a)
    }
  }

  const pending = analyzePendingDecisions(norm)
  let decidedCount = 0
  for (const blk of blocks) {
    if (!/(?:待拍板|未决问题|待确认事项|开放问题|待定事项|open\s+questions?)/i.test(blk.title)) continue
    for (const ln of blk.lines) {
      if (DECIDED_RE.test(ln.text)) decidedCount += 1
    }
  }

  const serializedSections = {}
  for (const [k, v] of Object.entries(sections)) {
    serializedSections[k] = { present: v.present, substantive: v.substantive, anchors: [...v.anchors].sort() }
  }

  return {
    sections: serializedSections,
    anchors: [...allAnchors].sort(),
    coreSections: [...coreSections].sort(),
    pendingResolved: decidedCount,
    pendingUnresolved: pending.unresolved.length,
    criteriaCount,
    droppedCriteria: [...droppedCriteriaSet].sort(),
  }
}

/** 安全反序列化 frontmatter 中的 critique_anchors 单行快照。 */
export function parseCritiqueAnchors(rawVal) {
  if (!rawVal) return null
  try {
    const obj = typeof rawVal === 'string' ? JSON.parse(rawVal) : rawVal
    if (!obj || typeof obj !== 'object' || !Array.isArray(obj.anchors)) return null
    return {
      sections: obj.sections && typeof obj.sections === 'object' ? obj.sections : {},
      anchors: [...obj.anchors],
      coreSections: Array.isArray(obj.coreSections) ? obj.coreSections : [],
      pendingResolved: Number(obj.pendingResolved ?? 0) || 0,
      pendingUnresolved: Number(obj.pendingUnresolved ?? 0) || 0,
      criteriaCount: Number(obj.criteriaCount ?? 0) || 0,
      droppedCriteria: Array.isArray(obj.droppedCriteria) ? obj.droppedCriteria : [],
    }
  } catch {
    return null
  }
}

/** 对比基线与当前快照，输出跨轮防退化阻断项（DOC_REGRESSION_*）与结构化 delta。 */
export function checkDocRegression(baselineSnap, currentSnap, baselineSource = null) {
  const curAnchors = currentSnap?.anchors ?? []
  if (!baselineSnap) {
    return {
      errors: [],
      delta: {
        hasBaseline: false, baselineSource: null, anchorsBefore: 0, anchorsAfter: curAnchors.length,
        anchorsAdded: [], anchorsRemoved: [], pendingResolved: currentSnap?.pendingResolved ?? 0, coreSectionsLost: [],
      },
    }
  }

  const baseAnchors = baselineSnap.anchors ?? []
  const baseSet = new Set(baseAnchors)
  const curSet = new Set(curAnchors)
  const anchorsAdded = curAnchors.filter((a) => !baseSet.has(a))
  const anchorsRemoved = baseAnchors.filter((a) => !curSet.has(a))
  const coreSectionsLost = []
  const errors = []

  for (const [id, baseSec] of Object.entries(baselineSnap.sections ?? {})) {
    if (!baseSec?.substantive) continue
    const curSec = currentSnap.sections?.[id]
    if (!curSec || !curSec.present) {
      coreSectionsLost.push(id)
      errors.push({
        code: 'DOC_REGRESSION_CORE_EMPTIED',
        line: 1,
        section: id,
        message: `跨轮退化：基线中已充实的「${id}」章节在当前版本被清空或删除`,
        fixHint: '恢复该核心/设计章节的实质性内容，禁止借修订名义删空已确认方案。',
      })
      continue
    }
    if (!curSec.substantive) {
      coreSectionsLost.push(id)
      errors.push({
        code: 'DOC_REGRESSION_CORE_DEGRADED',
        line: 1,
        section: id,
        message: `跨轮退化：基线中已充实的「${id}」章节被改回占位桩`,
        fixHint: '保留具体技术方案或边界说明，不得退化为空壳占位。',
      })
    }
  }

  const baseCriteria = Number(baselineSnap.criteriaCount ?? 0) || 0
  const curCriteria = Number(currentSnap?.criteriaCount ?? 0) || 0
  const baseDropped = new Set(Array.isArray(baselineSnap?.droppedCriteria) ? baselineSnap.droppedCriteria : [])
  const newlyDroppedCount = (Array.isArray(currentSnap?.droppedCriteria) ? currentSnap.droppedCriteria : [])
    .filter((id) => !baseDropped.has(id)).length
  if (baseCriteria > 0 && (curCriteria + newlyDroppedCount) < baseCriteria) {
    errors.push({
      code: 'DOC_REGRESSION_CRITERIA_DROPPED',
      line: 1,
      section: 'acceptance',
      message: `跨轮退化：基线冻结的验收标准从 ${baseCriteria} 条缩水至 ${curCriteria} 条（禁止静默删减 C* 条目）`,
      fixHint: '恢复被删减的 C* 验收条目；若确需变更范围请运行 `doc-plan clarify --drop-criterion C<N> --reason "..." --by user`。',
    })
  }

  const resolvedByCount = Math.max(0, (currentSnap.pendingResolved ?? 0) - (baselineSnap.pendingResolved ?? 0))
  const resolvedByClear = Math.max(0, (baselineSnap.pendingUnresolved ?? 0) - (currentSnap.pendingUnresolved ?? 0))

  return {
    errors,
    delta: {
      hasBaseline: true, baselineSource, anchorsBefore: baseAnchors.length, anchorsAfter: curAnchors.length,
      anchorsAdded, anchorsRemoved, pendingResolved: Math.max(resolvedByCount, resolvedByClear), coreSectionsLost,
    },
  }
}

/** 仅在存在 Git 历史与 HEAD 提交时同步读取 `HEAD:<relPath>` 文档，未提交或无提交仓安全返回 null。 */
export function readGitHeadFileSync(repoRoot, relPath) {
  if (!repoRoot || !relPath || !hasDotGitInAncestors(repoRoot)) return null
  const gitDir = resolveGitDirFast(repoRoot)
  if (gitDir) {
    const headInfo = readHeadFast(gitDir)
    if (existsSync(join(gitDir, 'HEAD')) && !headInfo?.oid) return null
  }
  try {
    const inv = prepareExecInvocation('git', ['show', `HEAD:${posixPath(relPath)}`], { cwd: repoRoot })
    return execFileSync(inv.cmd, inv.args, {
      cwd: repoRoot, encoding: 'utf8', env: inv.env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: 4000,
    })
  } catch {
    return null
  }
}

/** 按优先级解析跨轮基线快照：`baselineText` -> `frontmatter.critique_anchors` -> `HEAD:<relDoc>` -> `plan-critique-state.json`。 */
export function resolveBaselineSnapshotSync({ repoRoot, mainRoot = repoRoot, gitDir = null, taskId = null, relDoc, fmData = null, baselineText = null }) {
  if (typeof baselineText === 'string' && baselineText.trim()) {
    return { snap: extractDocSnapshot(baselineText), source: 'baseline-text' }
  }
  const critiqueAnchors = parseCritiqueAnchors(fmData?.critique_anchors)
  if (critiqueAnchors) return { snap: critiqueAnchors, source: 'critique-anchors' }
  const headText = readGitHeadFileSync(repoRoot, relDoc)
  if (typeof headText === 'string' && headText.trim()) {
    return { snap: extractDocSnapshot(headText), source: 'git-head' }
  }
  if (repoRoot && relDoc) {
    try {
      const { entry } = readPlanCritiqueEntrySync({ repoRoot, mainRoot, gitDir, taskId, fmData, relDoc })
      const ledgerAnchors = parseCritiqueAnchors(entry?.anchors)
      if (ledgerAnchors) return { snap: ledgerAnchors, source: 'plan-critique-state' }
    } catch { /* ignore sidecar read error */ }
  }
  return { snap: null, source: null }
}

function parseMarkdownSections(md) {
  const sections = []
  let cur = null
  for (const info of scanLines(md)) {
    if (!info.inFence) {
      const h = /^(#{2,3})\s+(.+?)\s*$/.exec(info.line)
      const b = !h ? /^\*\*([^*]+?)\*\*\s*(?:[:：]\s*)?$/.exec(info.line.trim()) : null
      if (h || b) {
        if (cur) sections.push(cur)
        const rawTitle = (h ? h[2] : b[1]).trim()
        const normTitle = rawTitle.replace(/^(?:\d+[.)、]\s*|[一二三四五六七八九十]+[、.)]\s*)/, '').replace(/[:：]\s*$/, '').trim()
        cur = { title: rawTitle, normTitle, lines: [] }
        continue
      }
    }
    if (cur) cur.lines.push(info.raw)
  }
  if (cur) sections.push(cur)
  return sections.map((s) => ({ ...s, text: s.lines.join('\n').trim() }))
}

function findMatchingSections(sections, candidates) {
  const lowCands = candidates.map((c) => c.toLowerCase())
  return sections.filter((s) => lowCands.some((c) => s.normTitle.toLowerCase() === c || s.normTitle.toLowerCase().includes(c)))
}

function extractSectionBullets(sections, headings, { max = 4, excludeRe = null } = {}) {
  const lines = []
  const seen = new Set()
  for (const sec of findMatchingSections(sections, headings)) {
    for (const info of scanLines(sec.text)) {
      if (info.inFence) continue
      const ln = info.line.trim()
      if (!ln || ln.startsWith('|') || ln.startsWith('#') || /^(?:[-*_]\s*){3,}$/.test(ln)) continue
      if (excludeRe && excludeRe.test(ln)) continue
      const stripped = ln.replace(/^(?:[-*+]|\d+\.)\s+/, '').trim()
      if (stripped.length < 4 || isStubValue(stripped)) continue
      const norm = stripped.replace(/\s+/g, ' ').toLowerCase()
      if (seen.has(norm)) continue
      seen.add(norm)
      lines.push(`- ${stripped}`)
      if (lines.length >= max) return lines
    }
  }
  return lines
}

function resolveDocOnDisk(repoRoot, mainRoot, rawRef) {
  const norm = posixPath(String(rawRef ?? '')).replace(/^\.\//, '').trim()
  if (!norm) return null
  const roots = resolvePlanDocRoots({ repoRoot, mainRoot, includeWorktrees: true })
  const candidates = [norm]
  const activeM = /^docs\/(prd|specs|todo)\/(.+)$/.exec(norm)
  if (activeM) candidates.push(`docs/archive/${activeM[1]}/${activeM[2]}`)
  for (const r of roots) {
    for (const rel of candidates) {
      const abs = join(r.dir, rel)
      if (existsSync(abs)) return { requested: norm, resolvedRel: rel, abs, rootDir: r.dir, source: r.source }
    }
  }
  return null
}

/** 从非代码围栏正文抽取所有引用的 `docs/{prd,specs,todo}/...md` 路径。 */
export function extractPlanDocRefsFromText(text) {
  const cleaned = stripHtmlCommentsOutsideFences(String(text ?? ''))
  const seen = new Set()
  const out = []
  for (const info of scanLines(cleaned)) {
    if (info.inFence) continue
    PLAN_DOC_PATH_RE.lastIndex = 0
    for (const m of info.line.matchAll(PLAN_DOC_PATH_RE)) {
      const norm = posixPath(m[1]).replace(/^\.\//, '').replace(/[.,;，；:：]+$/, '')
      if (norm && !seen.has(norm)) { seen.add(norm); out.push(norm) }
    }
  }
  return out
}

function collectPlanDocPresence(repoRoot, mainRoot, explicitRefs, bodyText) {
  const explicit = explicitRefs.map((r) => posixPath(String(r ?? '')).replace(/^\.\//, '').trim()).filter(Boolean)
  const allRefs = [...new Set([...explicit, ...extractPlanDocRefsFromText(bodyText)])]
  const verifiedDocRefs = []
  const invalidDocRefs = []
  if (allRefs.length === 0) return { verifiedDocRefs, invalidDocRefs }
  if (!repoRoot && !mainRoot) return { verifiedDocRefs: [], invalidDocRefs: explicit }
  const indexed = indexPlanDocs({ repoRoot: repoRoot || mainRoot, mainRoot: mainRoot || repoRoot, includeArchive: true, includeWorktrees: true })
  const indexedSet = new Set(indexed.map((d) => d.rel))
  for (const ref of allRefs) {
    if (indexedSet.has(ref) || resolveDocOnDisk(repoRoot, mainRoot, ref)) verifiedDocRefs.push(ref)
    else invalidDocRefs.push(ref)
  }
  return { verifiedDocRefs, invalidDocRefs }
}

/** 从真实在盘规划文档提取摘要、影响文件、Out of Scope 与验收标准，供水合复用。 */
export function extractPlanDocContext(repoRoot, docPaths = [], opts = {}) {
  const mainRoot = opts.mainRoot ?? repoRoot
  const list = (Array.isArray(docPaths) ? docPaths : [docPaths])
    .map((p) => posixPath(String(p ?? '')).replace(/^\.\//, '').trim())
    .filter(Boolean)
  const verifiedDocRefs = []
  const invalidDocRefs = []
  const filesSet = new Set()
  const criteria = []
  const seenCriteriaIds = new Set()
  const outOfScopeLines = []
  const seenOutOfScope = new Set()
  let title = ''
  let summary = ''
  const backgroundLines = []
  let expected = ''

  for (const ref of list) {
    const resolved = resolveDocOnDisk(repoRoot, mainRoot, ref)
    if (!resolved) { invalidDocRefs.push(ref); continue }
    verifiedDocRefs.push(ref)
    const raw = readTextSafe(resolved.abs) ?? ''
    const fm = parseDocFrontmatter(raw)
    if (!title) {
      const fmTitle = typeof fm.data?.title === 'string' ? fm.data.title.trim() : ''
      const h1Raw = /^#\s+(.+)$/m.exec(fm.body || raw)?.[1]?.trim() ?? ''
      title = fmTitle || h1Raw
        .replace(/\s*[—–-]\s*(?:功能设计规范|技术设计规范|产品需求文档|实现任务清单|任务清单|设计规范|需求文档)(?:[（(][^）)]*[）)])?\s*$/i, '')
        .replace(/^(?:SPEC|PRD|Todo|TODO|规范|规格|任务)\s*[:：]\s*/i, '')
        .trim()
    }
    if (Array.isArray(fm.data?.scope_files)) {
      for (const f of fm.data.scope_files) {
        const clean = posixPath(String(f ?? '')).replace(/^\.\//, '').trim()
        if (clean && !/[*]/.test(clean)) filesSet.add(clean)
      }
    }
    const body = stripHtmlCommentsOutsideFences(fm.body || raw)
    const sections = parseMarkdownSections(body)
    if (!summary) {
      const sentenceMatch = /^-\s+\*\*(?:变更一句话|要改什么|目标)\*\*\s*[:：]\s*(.+)$/m.exec(body)
      if (sentenceMatch) summary = sentenceMatch[1].trim()
      else {
        const bgSec = findMatchingSections(sections, ['背景与边界声明', '要做什么', '要解决的问题', '背景', '任务范围与验证基准'])[0]
        const firstLine = bgSec?.text.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('|') && !l.startsWith('#'))
        if (firstLine) summary = firstLine.replace(/^[-*]\s+/, '').trim()
      }
    }
    if (backgroundLines.length === 0) {
      backgroundLines.push(...extractSectionBullets(
        sections,
        ['真实业务痛点', '背景与边界声明', '要解决的问题', '背景', '要做什么'],
        { max: 4, excludeRe: /^-\s+\*\*(?:本期不做|不改什么|不在本次范围|非目标)\*\*\s*[:：]/ },
      ))
      if (backgroundLines.length === 0) {
        const whatMatch = /^-\s+\*\*要改什么\*\*\s*[:：]\s*(.+)$/m.exec(body)
        if (whatMatch && !isStubValue(whatMatch[1])) backgroundLines.push(`- ${whatMatch[1].trim()}`)
      }
    }
    if (!expected) {
      const expLines = extractSectionBullets(sections, ['设计方案与契约变更', '期望与方案', '方案概述', '方案'], { max: 3 })
      if (expLines.length > 0) expected = expLines.join('\n')
    }
    if (outOfScopeLines.length === 0) {
      const pushOos = (lineText) => {
        const stripped = String(lineText ?? '').trim().replace(/^(?:[-*+]\s+)+/, '').trim()
        const norm = stripped.replace(/\s+/g, ' ').toLowerCase()
        if (!stripped || /^(?:[-*_]\s*){3,}$/.test(stripped) || seenOutOfScope.has(norm)) return
        seenOutOfScope.add(norm)
        outOfScopeLines.push(`- ${stripped}`)
      }
      for (const m of body.matchAll(/^-\s+\*\*(?:本期不做|不改什么|不在本次范围|非目标)\*\*\s*[:：]\s*(.+)$/gm)) {
        if (m[1].trim() && !isStubValue(m[1])) pushOos(m[1])
      }
      const nonGoalSec = findMatchingSections(sections, ['不在本次范围', '本期不做', '非目标', 'Out of Scope'])[0]
      if (nonGoalSec && outOfScopeLines.length === 0) {
        for (const ln of nonGoalSec.text.split('\n').map((l) => l.trim()).filter(Boolean)) {
          if (!ln.startsWith('|') && !ln.startsWith('#') && !isStubValue(ln)) pushOos(ln)
        }
      }
    }
    for (const info of scanLines(body)) {
      if (info.inFence) continue
      const cm = /^\s*-\s+\[[ xX]\]\s+C(\d+)\s*[:：]\s*(.+)$/.exec(info.line)
      if (cm) {
        const cid = `C${Number(cm[1])}`
        if (!seenCriteriaIds.has(cid)) { seenCriteriaIds.add(cid); criteria.push(`- [ ] ${cid}: ${cm[2].trim()}`) }
      }
      if (filesSet.size < 8) {
        const pathLine = /^-\s+\*\*(?:影响路径|涉及路径)\*\*\s*[:：]\s*(.+)$/.exec(info.line.trim())
        if (pathLine) {
          for (const pm of pathLine[1].matchAll(/`([^`\n]+\.[A-Za-z0-9]{1,8})`/g)) filesSet.add(posixPath(pm[1]).trim())
        }
      }
    }
  }

  return {
    verifiedDocRefs, invalidDocRefs, title, summary,
    background: backgroundLines.join('\n'),
    expected: expected || summary,
    files: [...filesSet],
    outOfScope: outOfScopeLines.slice(0, 6).join('\n'),
    criteria: [...criteria],
    docRefsText: verifiedDocRefs.map((p) => `- \`${p}\``).join('\n'),
  }
}

function hasUnfilledTemplatePlaceholders(text) {
  const stripped = stripMarkdownCodeSpans(String(text ?? ''))
  if (/^\s*\d+[.、)]\s*$/m.test(stripped)) return true
  if (/^\s*-\s*\[[ xX]\]\s*(?:C\d+\s*[:：]?)?\s*$/m.test(stripped)) return true
  if (/^\s*-\s*(?:操作系统与版本|相关运行时\s*\/\s*工具的版本|项目版本或提交标识)\s*[:：]\s*$/m.test(stripped)) return true
  return false
}

/** 极简客观工单校验：仅要求非空实质正文、无未填模板占位、且若引用规划文档路径则须在盘存在（零 5 段模板正则）。 */
export function validateIssueBodyQuality(body, opts = {}) {
  const repoRoot = opts.repoRoot ?? null
  const mainRoot = opts.mainRoot ?? repoRoot
  const cleanBody = stripHtmlCommentsOutsideFences(String(body ?? '').replace(/\r\n/g, '\n')).trim()

  const explicitRefs = [
    opts.spec, opts.todo, opts.prd,
    ...(Array.isArray(opts.docRefs) ? opts.docRefs : (opts.docRefs ? [opts.docRefs] : [])),
  ].filter(Boolean)

  const { verifiedDocRefs, invalidDocRefs } = collectPlanDocPresence(repoRoot, mainRoot, explicitRefs, cleanBody)
  const hasRealLinkedPlanDoc = verifiedDocRefs.length > 0 && invalidDocRefs.length === 0
  const missing = []
  const reasons = []

  const nonEmptyLines = cleanBody.split('\n').map((l) => l.trim()).filter((l) => l && !/^#{1,6}\s+/.test(l))
  const hasUnfilled = Boolean(cleanBody) && hasUnfilledTemplatePlaceholders(cleanBody)
  const nonEmptyOk = Boolean(cleanBody) && nonEmptyLines.length > 0 && !nonEmptyLines.every((l) => isStubValue(l)) && !hasUnfilled

  if (!cleanBody) {
    missing.push('nonEmpty')
    reasons.push('Issue 正文为空，请简要说明背景、目标或复现现象。')
  } else if (hasUnfilled) {
    missing.push('nonEmpty')
    reasons.push('Issue 正文仍含未填模板占位行（如空列表 1./2. 或空白复选框）。')
  } else if (!nonEmptyOk) {
    missing.push('nonEmpty')
    reasons.push('Issue 正文仅含占位词（如 TBD/待补齐/无），请补充实质说明。')
  }

  const validDocRefsOk = invalidDocRefs.length === 0
  if (!validDocRefsOk) {
    missing.push('validDocRefs')
    reasons.push(`存在仓内不存在的设计文档引用：${invalidDocRefs.join(', ')}`)
  }

  const ok = missing.length === 0
  return {
    ok,
    code: ok ? null : ISSUE_QUALITY_RULES.code,
    exitCode: ok ? EXIT.OK : EXIT.FACT,
    missing,
    reasons,
    hasRealLinkedPlanDoc,
    verifiedDocRefs,
    invalidDocRefs,
    checks: { nonEmpty: nonEmptyOk, validDocRefs: validDocRefsOk, noUnfilledPlaceholders: !hasUnfilled },
  }
}
