/**
 * issue-template-hydrate.mjs —— 多平台 Issue 模板水合（含 Markdown 与 YAML 表单）与结构化降级（零模板占位、零空洞套话与零字面量 `\n` 泄漏）。
 *
 * 复用 `markdown-scan.mjs` 的围栏外 HTML 注释剥离与节替换逻辑，模板目录候选单源取自
 * `platform-registry.mjs`，在无模板、local-only 或 generic-git 下安全水合；缺项留给下游 `issue-quality.mjs` 统一拦截。
 */

import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { assertNoAsciiControlChars } from './cli.mjs'
import { posixPath, readTextSafe } from './git.mjs'
import {
  normalizeEscapedNewlinesSafe,
  removeSectionIfPresent,
  replaceSectionIfPresent,
  scanLines,
  stripHtmlCommentsOutsideFences,
} from './markdown-scan.mjs'
import { ISSUE_TEMPLATE_DIRS, ISSUE_TEMPLATE_FILES } from './platform-registry.mjs'

export { normalizeEscapedNewlinesSafe }

export function normalizeEscapedNewlines(text) {
  return normalizeEscapedNewlinesSafe(text)
}

const DOUBLE_BULLET_LINE_RE = /^(\s*)(?:[-*+]\s+){2,}(?!-\s*(?:-\s*)*$)(\S.*)$/

/** 清洗围栏外冗余的多重列表前缀（如 `- - foo` -> `- foo`），保留代码围栏、单前缀复选框与 `- - -` 分隔线。 */
export function normalizeBulletLines(raw) {
  const text = String(raw ?? '')
  if (!text) return ''
  return scanLines(text).map((info) => {
    if (info.inFence) return info.line
    if (/^\s*[-*+]\s+\[[ xX]\]/.test(info.line)) return info.line
    const m = DOUBLE_BULLET_LINE_RE.exec(info.line)
    return m ? `${m[1]}- ${m[2]}` : info.line
  }).join('\n')
}

function stripYamlFrontmatter(md) {
  return String(md ?? '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '')
}

function normalizeKind(kind, caseType) {
  const k = String(kind ?? '').trim().toLowerCase()
  if (k === 'bug' || k === 'fix' || Number(caseType) === 2) return 'bug'
  return 'feature'
}

function unquoteYamlScalar(raw) {
  const s = String(raw ?? '').trim()
  if ((s.startsWith('"') && s.endsWith('"') && s.length >= 2) || (s.startsWith('\'') && s.endsWith('\'') && s.length >= 2)) {
    return s.slice(1, -1).trim()
  }
  return s
}

/**
 * 零依赖受限 YAML Issue Forms 解析器：将 `body:` 数组中的 textarea / input / dropdown / checkboxes
 * 字段转为结构化 `## <label>` Markdown 节，供后续 `replaceSectionIfPresent` 管线统一水合。
 */
export function parseYamlIssueFormToMarkdown(rawYaml) {
  const lines = String(rawYaml ?? '').replace(/\r\n/g, '\n').split('\n')
  let inBody = false
  const items = []
  let cur = null
  let inAttrs = false
  let inOptions = false
  let blockKey = null
  let blockIndent = 0

  const flushCur = () => {
    if (cur && cur.type) items.push(cur)
    cur = null
    inAttrs = false
    inOptions = false
    blockKey = null
  }

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]
    const trimmed = raw.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const indent = raw.length - raw.trimStart().length

    if (!inBody) {
      if (indent === 0 && /^body\s*:\s*$/.test(trimmed)) inBody = true
      continue
    }
    if (indent === 0 && /^[A-Za-z_][A-Za-z0-9_-]*\s*:/.test(trimmed)) {
      flushCur()
      break
    }

    if (blockKey && cur) {
      if (indent > blockIndent) {
        cur.attrs[blockKey] = cur.attrs[blockKey] ? `${cur.attrs[blockKey]}\n${trimmed}` : trimmed
        continue
      }
      blockKey = null
    }

    const typeStart = /^-\s+type\s*:\s*(\S+)/.exec(trimmed)
    if (typeStart && indent <= 4) {
      flushCur()
      cur = { type: unquoteYamlScalar(typeStart[1]).toLowerCase(), attrs: { options: [] } }
      continue
    }
    if (!cur) continue

    if (/^attributes\s*:\s*$/.test(trimmed)) {
      inAttrs = true
      inOptions = false
      continue
    }
    if (/^validations\s*:\s*$/.test(trimmed)) {
      inAttrs = false
      inOptions = false
      continue
    }
    if (!inAttrs) continue

    if (inOptions && trimmed.startsWith('-')) {
      const optLabel = /^-\s+label\s*:\s*(.+)$/.exec(trimmed)
      const optPlain = /^-\s+(.+)$/.exec(trimmed)
      const val = unquoteYamlScalar(optLabel ? optLabel[1] : (optPlain ? optPlain[1] : ''))
      if (val) cur.attrs.options.push(val)
      continue
    }

    const kv = /^([a-zA-Z_][a-zA-Z0-9_-]*)\s*:\s*(.*)$/.exec(trimmed)
    if (!kv) continue
    const k = kv[1].toLowerCase()
    const v = kv[2].trim()
    if (k === 'options') {
      inOptions = true
      continue
    }
    inOptions = false
    if (k === 'label' || k === 'description' || k === 'placeholder' || k === 'value') {
      if (/^[|>][+-]?$/.test(v)) {
        blockKey = k
        blockIndent = indent
        cur.attrs[k] = ''
      } else {
        cur.attrs[k] = unquoteYamlScalar(v)
      }
    }
  }
  flushCur()

  const sections = []
  for (const item of items) {
    if (!['textarea', 'input', 'dropdown', 'checkboxes'].includes(item.type)) continue
    const label = String(item.attrs.label ?? '').trim()
    if (!label) continue
    const bodyLines = []
    if (item.type === 'checkboxes' && item.attrs.options.length > 0) {
      for (const opt of item.attrs.options) bodyLines.push(`- [ ] ${opt}`)
    } else if (item.type === 'dropdown' && item.attrs.options.length > 0) {
      bodyLines.push(`<!-- options: ${item.attrs.options.join(' / ')} -->`)
    } else if (item.attrs.description || item.attrs.placeholder) {
      bodyLines.push(`<!-- ${String(item.attrs.description || item.attrs.placeholder).replace(/-->/g, '')} -->`)
    }
    sections.push([`## ${label}`, '', ...bodyLines].join('\n').trimEnd())
  }
  return sections.length > 0 ? `${sections.join('\n\n')}\n` : ''
}

function loadTemplateEntry(absPath, relPath) {
  const raw = readTextSafe(absPath)
  if (!raw) return null
  if (/\.ya?ml$/i.test(relPath)) {
    const converted = parseYamlIssueFormToMarkdown(raw)
    return converted ? { path: posixPath(relPath), raw: converted, isYamlForm: true } : null
  }
  return { path: posixPath(relPath), raw, isYamlForm: false }
}

export function resolveIssueTemplate(repoRoot, kind = 'feature', opts = {}) {
  if (opts?.templatePath) {
    const abs = join(repoRoot, opts.templatePath)
    const loaded = loadTemplateEntry(abs, opts.templatePath)
    if (loaded) return loaded
  }
  if (!repoRoot) return null

  const normKind = normalizeKind(kind)
  const preferredStems = normKind === 'bug'
    ? ['bug_report', 'bug', 'defect']
    : ['feature_request', 'feature', 'enhancement']
  const keywordRe = normKind === 'bug' ? /\bbug\b|缺陷|故障/i : /\bfeat|feature|需求|特性|改进/i

  for (const dirRel of ISSUE_TEMPLATE_DIRS) {
    const dir = join(repoRoot, ...dirRel.split('/'))
    if (!existsSync(dir)) continue
    let entries = []
    try {
      entries = readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isFile() && /\.(?:md|ya?ml)$/i.test(d.name) && !/^config\.ya?ml$/i.test(d.name))
        .map((d) => d.name)
        .sort()
    } catch {
      continue
    }
    if (entries.length === 0) continue

    for (const stem of preferredStems) {
      const hit = entries.find((name) => name.replace(/\.(?:md|ya?ml)$/i, '').toLowerCase() === stem)
      if (hit) {
        const loaded = loadTemplateEntry(join(dir, hit), `${dirRel}/${hit}`)
        if (loaded) return loaded
      }
    }
    for (const name of entries) {
      const raw = readTextSafe(join(dir, name))
      if (raw && keywordRe.test(`${name}\n${raw.slice(0, 400)}`)) {
        const loaded = loadTemplateEntry(join(dir, name), `${dirRel}/${name}`)
        if (loaded) return loaded
      }
    }
    for (const name of entries) {
      const loaded = loadTemplateEntry(join(dir, name), `${dirRel}/${name}`)
      if (loaded) return loaded
    }
  }

  for (const fileRel of ISSUE_TEMPLATE_FILES) {
    const abs = join(repoRoot, ...fileRel.split('/'))
    if (existsSync(abs)) {
      const loaded = loadTemplateEntry(abs, fileRel)
      if (loaded) return loaded
    }
  }
  return null
}

function formatCriteriaLines(fields) {
  const raw = Array.isArray(fields?.criteria) ? fields.criteria.filter((c) => String(c ?? '').trim()) : []
  if (raw.length === 0) return ''
  return raw.map((c, idx) => {
    const t = String(c).trim()
    return /^- \[[ xX]\]\s+C\d+\b/.test(t) ? t : `- [ ] C${idx + 1}: ${t}`
  }).join('\n')
}

function normalizeFilesList(rawFiles) {
  if (Array.isArray(rawFiles)) {
    return rawFiles.map((f) => posixPath(String(f ?? '')).trim()).filter(Boolean)
  }
  if (typeof rawFiles === 'string' && rawFiles.trim()) {
    return rawFiles.split(/[\s,]+/).map((f) => posixPath(f).trim()).filter(Boolean)
  }
  return []
}

function formatDocRefsValue(rawDocRefs) {
  if (Array.isArray(rawDocRefs)) {
    return rawDocRefs
      .map((p) => String(p ?? '').trim())
      .filter(Boolean)
      .map((p) => (/^[-*]/.test(p) || p.includes('`') ? p : `- \`${posixPath(p)}\``))
      .join('\n')
  }
  return normalizeEscapedNewlines(String(rawDocRefs ?? '')).trim()
}

function buildSectionValues(fields = {}) {
  const metaParts = [
    fields.caseType ? `Case ${fields.caseType}` : null,
    fields.source ? `source=${fields.source}` : null,
    fields.tier ? `tier=${fields.tier}` : null,
    fields.taskId ? `task=${fields.taskId}` : null,
    fields.category ? `category=${fields.category}` : null,
    fields.severity ? `severity=${String(fields.severity).toLowerCase()}` : null,
  ].filter(Boolean)

  const summary = normalizeEscapedNewlines(
    fields.summary || fields.context || fields.problem || '',
  ).trim()
  const actualLines = [metaParts.length > 0 ? metaParts.join(' | ') : null, summary || null].filter((x) => x !== null)
  if (fields.findingsSummary) actualLines.push('', normalizeEscapedNewlines(fields.findingsSummary).trim())
  if (fields.baseline) actualLines.push('', `- 已核实基线：${normalizeEscapedNewlines(fields.baseline).trim()}`)
  if (fields.limitations) actualLines.push(`- 已知局限：${normalizeEscapedNewlines(fields.limitations).trim()}`)

  const expected = normalizeEscapedNewlines(fields.expected || '').trim()

  const reproParts = []
  if (fields.repro) reproParts.push(normalizeEscapedNewlines(fields.repro).trim())
  if (fields.reproEvidence) reproParts.push(`- 最小复现：${normalizeEscapedNewlines(fields.reproEvidence).trim()}`)
  if (fields.pocCommand) reproParts.push(`- 复现命令：\`${String(fields.pocCommand).trim()}\``)

  const files = normalizeFilesList(fields.files)
  const docRefsFormatted = formatDocRefsValue(fields.docRefs)
  const scopeLines = []
  if (fields.scope) scopeLines.push(normalizeEscapedNewlines(fields.scope).trim())
  if (fields.taskId) scopeLines.push(`- 任务标识：\`${fields.taskId}\``)
  if (files.length > 0) {
    scopeLines.push(`- 涉及路径：${files.slice(0, 12).map((f) => `\`${f}\``).join('、')}`)
  }

  const impactLines = []
  if (fields.impact) impactLines.push(normalizeEscapedNewlines(fields.impact).trim())
  if (fields.severityBasis) impactLines.push(`- 严重度依据：${normalizeEscapedNewlines(fields.severityBasis).trim()}`)
  if (impactLines.length > 0 && files.length > 0 && !impactLines.some((l) => files.some((f) => l.includes(f)))) {
    impactLines.push(`- 涉及路径：${files.slice(0, 12).map((f) => `\`${f}\``).join('、')}`)
  }
  const combinedImpact = impactLines.length > 0
    ? [...impactLines, ...(fields.scope ? [normalizeEscapedNewlines(fields.scope).trim()] : [])].join('\n').trim()
    : scopeLines.join('\n').trim()
  const standaloneScope = impactLines.length > 0 ? '' : scopeLines.join('\n').trim()

  const extraLines = []
  if (fields.rootCause) extraLines.push(`- 根因与影响：${normalizeEscapedNewlines(fields.rootCause).trim()}`)
  if (fields.extra) extraLines.push(normalizeEscapedNewlines(fields.extra).trim())
  if (fields.stopLossPacket) {
    const p = fields.stopLossPacket
    if (p.reason) extraLines.push(`- 停损判定：${p.reason}`)
    if (Array.isArray(p.hotspotFiles) && p.hotspotFiles.length > 0) {
      extraLines.push(`- 热点文件：${p.hotspotFiles.map((f) => `\`${posixPath(f)}\``).join('、')}`)
    }
    if (Array.isArray(p.repeatedFingerprints) && p.repeatedFingerprints.length > 0) {
      extraLines.push(`- 重复指纹：${p.repeatedFingerprints.map((fp) => `\`${fp}\``).join('、')}`)
    }
    if (p.docPlanBridge) extraLines.push(`- 交接命令：\`${p.docPlanBridge}\``)
  }

  return {
    actual: normalizeBulletLines(actualLines.join('\n').trim()),
    expected,
    repro: normalizeBulletLines(reproParts.join('\n').trim()),
    scope: normalizeBulletLines(standaloneScope),
    impact: normalizeBulletLines(combinedImpact),
    extra: normalizeBulletLines(extraLines.join('\n').trim()),
    criteria: formatCriteriaLines(fields),
    environment: normalizeEscapedNewlines(fields.environment || '').trim(),
    alternatives: normalizeEscapedNewlines(fields.alternatives || fields.rootCause || '').trim(),
    outOfScope: normalizeBulletLines(normalizeEscapedNewlines(fields.outOfScope || '').trim()),
    docRefs: docRefsFormatted,
  }
}

function buildFallbackIssueBody(fields = {}, sec) {
  const lines = []
  if (sec.actual) lines.push('## 背景与现象', '', sec.actual)
  if (sec.impact) lines.push('', '## 影响面与严重度', '', sec.impact)
  if (sec.scope && sec.scope !== sec.impact) lines.push('', '## 范围与依据', '', sec.scope)
  if (sec.extra) lines.push('', '## 根因与影响', '', sec.extra)
  if (sec.repro) lines.push('', '## 复现线索', '', sec.repro)
  if (sec.expected) lines.push('', '## 期望与方案', '', sec.expected)
  else if (sec.alternatives && !sec.extra) lines.push('', '## 期望与方案', '', sec.alternatives)
  if (sec.criteria) lines.push('', '## 验收标准', '', sec.criteria)
  if (sec.outOfScope) lines.push('', '## 不在本次范围', '', sec.outOfScope)
  if (sec.docRefs) lines.push('', '## 关联的设计产物', '', sec.docRefs)
  if (fields.nextStep) lines.push('', '## [NEXT STEP]', '', `[NEXT STEP] ${String(fields.nextStep).trim()}`)
  const out = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
  return out ? `${out}\n` : ''
}

/**
 * 水合工单正文：优先读取 `.github/ISSUE_TEMPLATE/` 模板（剥离 frontmatter 与围栏外 HTML 注释），
 * 填充真实结构化字段并剥离未填占位与空节，绝不捏造套话；无模板或 0 匹配时结构化降级并保留 `rawExplicit`。
 */
export function hydrateIssueBody(repoRoot, kind = 'feature', fields = {}, opts = {}) {
  const rawExplicit = typeof fields?.rawBody === 'string' ? normalizeEscapedNewlines(fields.rawBody).trim() : ''
  if (rawExplicit) assertNoAsciiControlChars(rawExplicit, 'Issue rawBody')
  if (fields?.summary) assertNoAsciiControlChars(String(fields.summary), 'Issue summary')
  if (rawExplicit && /^##\s+/m.test(rawExplicit) && !opts.forceTemplate) {
    return `${stripHtmlCommentsOutsideFences(rawExplicit).replace(/\n{3,}/g, '\n\n').trim()}\n`
  }

  const effectiveFields = rawExplicit && !fields.summary
    ? { ...fields, summary: rawExplicit }
    : fields
  const normKind = normalizeKind(kind, effectiveFields.caseType)
  const sec = buildSectionValues(effectiveFields)
  const tpl = opts.noTemplate ? null : resolveIssueTemplate(repoRoot, normKind, opts)
  if (!tpl) return buildFallbackIssueBody(effectiveFields, sec)

  let md = stripHtmlCommentsOutsideFences(stripYamlFrontmatter(tpl.raw))
  let matchedCount = 0
  const applyReplace = (candidates, val) => {
    const r = replaceSectionIfPresent(md, candidates, val)
    md = r.text
    if (r.matched) matchedCount += 1
    return r.matched
  }
  const replaceOrRemove = (candidates, val) => {
    if (val) applyReplace(candidates, val)
    else md = removeSectionIfPresent(md, candidates).text
  }

  replaceOrRemove(['期望发生什么', '期望的用法与结果', '期望与方案', '预期行为', 'Expected Behavior', 'Expected Result', 'Expected'], sec.expected)
  replaceOrRemove([
    '实际发生什么', '想解决什么问题', '背景与现象', '问题概述', '问题描述', '现象',
    'Actual Behavior', 'Describe the bug', 'What happened', 'What happened?', 'Problem', 'Context', 'Summary', 'Description', 'Is your feature request related to a problem?',
  ], sec.actual)
  const reproCandidates = ['怎么复现', '复现步骤', 'Steps to Reproduce', 'To Reproduce', 'Reproduction']
  if (sec.repro) applyReplace(reproCandidates, sec.repro)
  else md = removeSectionIfPresent(md, reproCandidates).text
  replaceOrRemove(['环境', '版本与环境', 'Environment', 'Desktop', 'System Info'], sec.environment)
  replaceOrRemove(['影响面与严重度', '影响范围', '范围与依据', 'Scope', 'Impact'], sec.impact)
  replaceOrRemove(['备选方案，以及不这样做的后果', '备选方案', 'Alternatives', 'Describe alternatives you\'ve considered'], sec.alternatives)
  replaceOrRemove(['补充信息', 'Additional Context', 'Additional context', '根因与影响'], sec.extra)
  replaceOrRemove(['验收标准', 'Acceptance Criteria'], sec.criteria)
  replaceOrRemove(['不在本次范围', 'Out of Scope'], sec.outOfScope)
  const docRefsMatched = sec.docRefs
    ? applyReplace(['关联的设计产物', 'Related Docs', 'Related Issues'], sec.docRefs)
    : (md = removeSectionIfPresent(md, ['关联的设计产物', 'Related Docs', 'Related Issues']).text, false)

  if (matchedCount === 0) {
    const fallback = buildFallbackIssueBody(effectiveFields, sec).trimEnd()
    const customTrimmed = md.trim()
    const parts = [fallback]
    if (customTrimmed && !fallback.includes(customTrimmed)) {
      parts.push(customTrimmed)
    }
    if (rawExplicit && !parts.some((p) => p.includes(rawExplicit))) {
      parts.push(rawExplicit)
    }
    md = parts.join('\n\n')
  } else if (rawExplicit && !md.includes(rawExplicit)) {
    const stripped = md.trimEnd()
    md = stripped ? `${stripped}\n\n${rawExplicit}` : rawExplicit
  }

  if (matchedCount > 0 && sec.docRefs && !docRefsMatched) {
    const nextStepIdx = md.search(/^##\s+\[NEXT STEP\]/m)
    const docRefSec = `## 关联的设计产物\n\n${sec.docRefs}`
    md = nextStepIdx >= 0
      ? `${md.slice(0, nextStepIdx).trimEnd()}\n\n${docRefSec}\n\n${md.slice(nextStepIdx).trimStart()}`
      : `${md.trimEnd()}\n\n${docRefSec}`
  }

  if (effectiveFields.nextStep && !/\[NEXT STEP\]/.test(md)) {
    md = `${md.trimEnd()}\n\n## [NEXT STEP]\n\n[NEXT STEP] ${String(effectiveFields.nextStep).trim()}`
  }
  const rendered = `${md.replace(/\n{3,}/g, '\n\n').trim()}\n`
  assertNoAsciiControlChars(rendered, 'Issue 模板渲染正文')
  return rendered
}
