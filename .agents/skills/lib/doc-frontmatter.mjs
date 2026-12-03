/**
 * doc-frontmatter.mjs —— 工程文档 YAML Frontmatter 零依赖解析、序列化与原子更新。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），由 docs.mjs 汇总重导出。
 */

import { basename } from 'node:path'

import { readTextSafe, sha256Text, writeAtomic } from './git.mjs'
import { scanLines } from './markdown-scan.mjs'

export const DOC_STANDARD_NAME_RE = /^(\d{6})(?:-issue(\d+))?-([a-z0-9\u4e00-\u9fa5][a-z0-9\u4e00-\u9fa5-]*)-(prd|spec|todo)\.md$/
export const DOC_LEGACY_NAME_RE = /^(\d{6})(?:-issue(\d+))?-([a-z0-9\u4e00-\u9fa5][a-z0-9\u4e00-\u9fa5-]*)\.md$/

/** 无论项目是什么形态，都必须回答的核心主干章节 id 表（只减不增）。 */
export const FORM_INDEPENDENT_CORE = Object.freeze({
  prd: Object.freeze(['goal', 'non-goals', 'acceptance']),
  spec: Object.freeze(['goal', 'non-goals', 'acceptance']),
  todo: Object.freeze(['goal', 'non-goals', 'acceptance']),
  tdd: Object.freeze(['background', 'arch', 'build']),
})

/** 单源状态字面量归一化（去首尾空白并转小写，非字符串返回空串）。 */
export function normalizeStatus(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

/** 从 Frontmatter 的 `issue` 字段提取正整数编号（`null` 表示未绑定，`NaN` 表示格式非法）。 */
export function extractFrontmatterIssueInt(val) {
  if (val === undefined || val === null || val === '') return null
  if (typeof val === 'number') return Number.isInteger(val) && val > 0 ? val : NaN
  const s = String(val).trim()
  if (!s) return null
  if (/^#?\d+$/.test(s)) {
    const n = Number(s.replace(/^#/, ''))
    return n > 0 ? n : NaN
  }
  const urlMatch = /\/issues\/(\d+)(?:[/?#]|$)/.exec(s)
  return urlMatch ? Number(urlMatch[1]) : NaN
}

/** 循环剥离 slug 前导 `YYMMDD-` 日期前缀（仅在剩余非空时生效），避免双重 `YYMMDD-YYMMDD-`。 */
export function stripLeadingDocDatePrefix(slug) {
  let cur = String(slug ?? '').trim()
  while (/^\d{6}-/.test(cur)) {
    const next = cur.slice(7).replace(/^-+/, '')
    if (!next) break
    cur = next
  }
  return cur
}

export function parseDocFilename(name) {
  const base = basename(String(name ?? '').trim())
  const std = DOC_STANDARD_NAME_RE.exec(base)
  if (std) return { date: std[1], issue: std[2] ? Number(std[2]) : null, slug: std[3], kind: std[4], legacy: false }
  const leg = DOC_LEGACY_NAME_RE.exec(base)
  if (leg) return { date: leg[1], issue: leg[2] ? Number(leg[2]) : null, slug: leg[3], kind: null, legacy: true }
  return null
}

export const CUSTOM_DECL_REL = Object.freeze({
  prd: Object.freeze(['docs/templates/prd.md', 'docs/templates/prd-template.md', 'docs/.templates/prd.md', 'doc/templates/prd.md', 'doc/templates/prd-template.md', '.github/prd-template.md', '.github/prd_template.md']),
  spec: Object.freeze(['docs/templates/spec.md', 'docs/templates/spec-template.md', 'docs/.templates/spec.md', 'doc/templates/spec.md', 'doc/templates/spec-template.md', '.github/spec-template.md', '.github/spec_template.md']),
  todo: Object.freeze(['docs/templates/todo.md', 'docs/templates/todo-template.md', 'docs/.templates/todo.md', 'doc/templates/todo.md', 'doc/templates/todo-template.md', '.github/todo-template.md', '.github/todo_template.md']),
  tdd: Object.freeze(['docs/templates/tdd.md', 'docs/templates/tdd-template.md', 'docs/.templates/tdd.md', 'doc/templates/tdd.md', 'doc/templates/tdd-template.md', '.github/tdd-template.md', '.github/tdd_template.md']),
})

export function splitInlineArrayItems(inner) {
  const items = []
  let cur = ''
  let quote = null
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < inner.length) {
        cur += ch + inner[i + 1]
        i += 1
        continue
      }
      if (ch === quote) {
        if (quote === '\'' && inner[i + 1] === '\'') {
          cur += '\'\''
          i += 1
          continue
        }
        quote = null
      }
      cur += ch
    } else if (ch === '"' || ch === '\'') {
      quote = ch
      cur += ch
    } else if (ch === ',') {
      if (cur.trim()) items.push(cur.trim())
      cur = ''
    } else {
      cur += ch
    }
  }
  if (cur.trim()) items.push(cur.trim())
  return items
}

export function parseYamlScalar(raw) {
  const s = String(raw ?? '').trim()
  if (!s || s === 'null' || s === '~') return null
  if (s === 'true') return true
  if (s === 'false') return false
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)) return Number(s)
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    return s.slice(1, -1)
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\')
  }
  if (s.startsWith('\'') && s.endsWith('\'') && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, '\'')
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim()
    if (!inner) return []
    return splitInlineArrayItems(inner).map((item) => parseYamlScalar(item))
  }
  return s
}

export function indentOf(line) {
  let n = 0
  while (n < line.length && line[n] === ' ') n += 1
  return n
}

/** 共享 YAML 块标量读取器（支持 `|`、`|-`|`|+`、`>`、`>-`、`>+`），供文档与技能解析共用。 */
export function readYamlBlockScalar(lines, startIdx, parentIndent = 0, indicator = '|') {
  const indStr = String(indicator ?? '|').trim()
  const folded = indStr.startsWith('>')
  const keepTrailing = indStr.endsWith('+')
  const collected = []
  let minIndent = Infinity
  let i = startIdx
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      collected.push('')
      i += 1
      continue
    }
    const ind = indentOf(line)
    if (ind <= parentIndent) break
    if (ind < minIndent) minIndent = ind
    collected.push(line)
    i += 1
  }
  if (!keepTrailing) {
    while (collected.length > 0 && collected[collected.length - 1] === '') collected.pop()
  }
  const base = Number.isFinite(minIndent) ? minIndent : parentIndent + 2
  const stripped = collected.map((l) => (l === '' ? '' : l.slice(base)))
  if (!folded) {
    const joined = stripped.join('\n')
    return { value: keepTrailing ? joined : joined.trim(), nextIdx: i }
  }
  const out = []
  for (const l of stripped) {
    if (!l) {
      if (out.length > 0 && out[out.length - 1] !== '\n') out.push('\n')
    } else {
      out.push(l)
    }
  }
  return { value: out.join(' ').replace(/\s*\n\s*/g, '\n').trim(), nextIdx: i }
}

function formatYamlScalar(val) {
  if (val === null || val === undefined) return 'null'
  if (typeof val === 'boolean' || typeof val === 'number') return String(val)
  if (Array.isArray(val)) {
    return `[${val.map((item) => formatYamlScalar(item)).join(', ')}]`
  }
  const s = String(val)
  const needsQuote = s === ''
    || /^\s|\s$/.test(s)
    || /^(?:true|false|null|~)$/i.test(s)
    || /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(s)
    || /[\n\r"':#\[\]{},&*!|>@`]/.test(s)
    || s.startsWith('- ')
  if (!needsQuote) return s
  const escaped = s
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t')
  return `"${escaped}"`
}

/** 零依赖解析文档头部 YAML Frontmatter，兼容旧式列表元数据。 */
export function parseDocFrontmatter(text) {
  const norm = String(text ?? '').replace(/\r\n/g, '\n')
  if (norm.startsWith('---\n') || norm === '---') {
    const fmMatch = /^---\n([\s\S]*?)\n---(?:\n([\s\S]*))?$/.exec(norm)
      ?? /^---\n---(?:\n([\s\S]*))?$/.exec(norm)
    if (!fmMatch) {
      return {
        hasFrontmatter: false, malformedFrontmatter: true, data: {}, keyOrder: [],
        body: norm, legacy: false, syntaxErrors: ['Frontmatter 缺少闭合的 `---` 分隔行'],
      }
    }
    const fmRaw = fmMatch.length === 3 ? fmMatch[1] : ''
    const body = fmMatch.length === 3 ? (fmMatch[2] ?? '') : (fmMatch[1] ?? '')
    const data = {}
    const keyOrder = []
    const syntaxErrors = []
    const fmLines = fmRaw ? fmRaw.split('\n') : []
    for (let i = 0; i < fmLines.length; i += 1) {
      const rawLine = fmLines[i]
      if (!rawLine.trim() || /^\s*#/.test(rawLine)) continue
      const kv = /^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/.exec(rawLine)
      if (!kv) {
        syntaxErrors.push(`Frontmatter 第 ${i + 2} 行格式无效：${rawLine}`)
        continue
      }
      const key = kv[1]
      const tail = kv[2].trim()
      if (!keyOrder.includes(key)) keyOrder.push(key)
      if (/^[|>][+-]?$/.test(tail)) {
        const blk = readYamlBlockScalar(fmLines, i + 1, 0, tail)
        data[key] = blk.value
        i = blk.nextIdx - 1
      } else if (!tail) {
        const blockItems = []
        let j = i + 1
        while (j < fmLines.length && /^\s+-\s+(.*)$/.test(fmLines[j])) {
          blockItems.push(parseYamlScalar(/^\s+-\s+(.*)$/.exec(fmLines[j])[1]))
          j += 1
        }
        if (blockItems.length > 0) {
          data[key] = blockItems
          i = j - 1
        } else {
          data[key] = null
        }
      } else {
        data[key] = parseYamlScalar(tail)
      }
    }
    return {
      hasFrontmatter: true,
      malformedFrontmatter: syntaxErrors.length > 0,
      data, keyOrder, body, legacy: false, syntaxErrors,
    }
  }

  const headerChunk = norm.split(/\n##\s+/)[0]
  const data = {}
  const keyOrder = []
  const pushField = (k, v) => {
    if (v === undefined) return
    if (!keyOrder.includes(k)) keyOrder.push(k)
    data[k] = v
  }
  const titleMatch = /^#\s+(.+)$/m.exec(headerChunk)
  if (titleMatch) pushField('title', titleMatch[1].replace(/^(?:PRD|SPEC|Todo)\s*[:：]\s*/i, '').trim())
  const statusMatch = /^(?:>\s*\*\*状态\*\*\s*[:：]|-\s*\*\*状态\*\*\s*[:：]|(?:-\s+)?Status\s*:)\s*`?([A-Za-z0-9_-]+)`?/mi.exec(headerChunk)
  if (statusMatch) pushField('status', statusMatch[1].toLowerCase())
  const critiqueMatch = /^(?:-\s+)?Plan Critique:\s*(.+)$/mi.exec(headerChunk)
  if (critiqueMatch) pushField('plan_critique', critiqueMatch[1].trim())
  const createdMatch = /^(?:-\s+)?(?:Created|Date):\s*([0-9-]+)/mi.exec(headerChunk)
  if (createdMatch) pushField('created', createdMatch[1].trim())
  const plannedMatch = /^(?:-\s+)?(?:\*\*)?Planned at(?:\*\*)?[:：]\s*`?([^`\n]+)`?/mi.exec(headerChunk)
  if (plannedMatch) pushField('planned_at', plannedMatch[1].trim())
  const ownerMatch = /^(?:-\s+)?(?:\*\*)?(?:Owner|提出方)(?:\*\*)?[:：]\s*(.+)$/mi.exec(headerChunk)
  if (ownerMatch) pushField('owner', ownerMatch[1].trim())
  const relSpecMatch = /^(?:-\s+)?Related SPEC:\s*(.+)$/mi.exec(headerChunk)
  if (relSpecMatch && !/^(?:无|none)$/i.test(relSpecMatch[1].trim())) pushField('related_spec', relSpecMatch[1].trim())
  const relPrdMatch = /^(?:-\s+)?Related PRD:\s*(.+)$/mi.exec(headerChunk)
  if (relPrdMatch && !/^(?:无|none)$/i.test(relPrdMatch[1].trim())) pushField('related_prd', relPrdMatch[1].trim())

  return {
    hasFrontmatter: false, malformedFrontmatter: false,
    data, keyOrder, body: norm, legacy: true, syntaxErrors: [],
  }
}

/** 单源剥离文件开头 YAML Frontmatter（严禁 `/m` 误删正文 `---` 水平线），先归一 `\r\n`。 */
export function stripDocFrontmatter(text) {
  const norm = String(text ?? '').replace(/\r\n/g, '\n')
  const fm = parseDocFrontmatter(norm)
  return fm.hasFrontmatter ? String(fm.body ?? '').replace(/^\n+/, '') : norm
}

/** 将结构化 Frontmatter 键按顺序序列化为干净 YAML `--- ... ---` 块。 */
export function serializeDocFrontmatter(data, keyOrder = []) {
  const ordered = []
  const seen = new Set()
  for (const k of keyOrder) {
    if (!seen.has(k) && Object.prototype.hasOwnProperty.call(data, k) && data[k] !== undefined) {
      seen.add(k)
      ordered.push(k)
    }
  }
  for (const k of Object.keys(data ?? {})) {
    if (!seen.has(k) && data[k] !== undefined) {
      seen.add(k)
      ordered.push(k)
    }
  }
  const lines = ['---']
  for (const k of ordered) lines.push(`${k}: ${formatYamlScalar(data[k])}`)
  lines.push('---')
  return `${lines.join('\n')}\n`
}

/** 原位更新或补齐文档 YAML Frontmatter 字段并原子写回。 */
export function updateDocFrontmatter(filePath, patch = {}, { defaultKeyOrder = [] } = {}) {
  const raw = readTextSafe(filePath)
  if (raw === undefined) throw new Error(`无法读取文档文件：${filePath}`)
  const parsed = parseDocFrontmatter(raw)
  const merged = { ...parsed.data }
  for (const [k, v] of Object.entries(patch ?? {})) {
    if (v !== undefined) merged[k] = v
  }
  const keyOrder = [...defaultKeyOrder, ...parsed.keyOrder, ...Object.keys(merged)]
  const cleanBody = parsed.body.replace(/^\n+/, '')
  const nextText = `${serializeDocFrontmatter(merged, keyOrder)}\n${cleanBody.endsWith('\n') ? cleanBody : `${cleanBody}\n`}`
  writeAtomic(filePath, nextText)
  return { file: filePath, data: merged }
}

/**
 * 判断 `docs/{prd,specs,todo}/*` 下的 Markdown 文档是否属于本工具受管规划文档。
 * 目标仓原生的普通文档（无论无 frontmatter 或带自定义元数据）返回 false 并由调用方原样 preserve；
 * 若携带受管 `kind:`/`plan` 等关键信号，即使 Frontmatter 受损仍返回 true 以便严格拦截。
 */
export function isManagedPlanDoc(rel, text = '') {
  const normRel = String(rel ?? '').replace(/\\/g, '/').replace(/^\.\//, '')
  if (!/\.md$/i.test(normRel)) return false
  const normText = String(text ?? '').replace(/\r\n/g, '\n')
  const head = normText.split('\n').slice(0, 60).join('\n')

  if (normText.startsWith('---\n')) {
    const fmClose = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normText)
    const fmBlock = fmClose ? fmClose[1] : head.slice(4)
    if (/^\s*kind\s*:\s*['"]?(?:prd|specs?|todos?|plan)['"]?(?:\s*#.*)?$/im.test(fmBlock)) return true
    if (/^\s*(?:plan_critique|plan|planned_at|related_prd|related_spec|related_todo|high_risk_paths)\s*:/im.test(fmBlock)) return true
    if (/^\s*task_id\s*:/im.test(fmBlock) && /^\s*(?:status|approved|owner|branch)\s*:/im.test(fmBlock)) return true
  } else {
    if (/^\s*(?:plan_critique|planned_at|related_prd|related_spec|related_todo|high_risk_paths)\s*:/im.test(head)) return true
    if (/^\s*task_id\s*:/im.test(head) && /^\s*(?:status|approved|owner|branch)\s*:/im.test(head)) return true
  }
  if (/^(?:-\s+)?(?:Plan Critique|Related (?:SPEC|PRD|Todo))\s*:/im.test(head)) return true
  if (/^(?:-\s+)?(?:\*\*)?Planned at(?:\*\*)?\s*[:：]/im.test(head)) return true
  if (/^#\s*(?:PRD|SPEC|Todo)\s*[:：]/m.test(head)) return true
  if (/<!--\s*(?:project-forge:|section:)/i.test(normText)) return true
  return false
}

/** 严格基于 Frontmatter 或受管注释标记判断规划文档归属（跳过纯手写 brownfield 文档）。 */
export function isPfFrontmatterManagedDoc(relDoc, text) {
  const norm = String(text ?? '').replace(/\r\n/g, '\n')
  if (!norm.startsWith('---\n')) return /<!--\s*(?:project-forge:|section:)/i.test(norm)
  const fmClose = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(norm)
  const fmBlock = fmClose ? fmClose[1] : norm.split('\n').slice(1, 60).join('\n')
  if (/^\s*kind\s*:\s*['"]?(?:prd|specs?|todos?|plan)['"]?(?:\s*#.*)?$/im.test(fmBlock)) return true
  if (/^\s*(?:plan_critique|plan|planned_at|related_prd|related_spec|related_todo|high_risk_paths)\s*:/im.test(fmBlock)) return true
  return /^\s*task_id\s*:/im.test(fmBlock) && /^\s*(?:status|approved|owner|branch)\s*:/im.test(fmBlock)
}

/** 剥离易变生命周期元字段与实现期进展（勾选状态 / 实现说明），确保 link 与 finalize 后不误触发陈旧锁定。 */
export function stripCritiqueMeta(text) {
  const norm = String(text ?? '').replace(/\r\n/g, '\n')
  const fm = parseDocFrontmatter(norm)
  const stableMeta = {
    kind: fm.data?.kind ?? null,
    title: fm.data?.title ?? null,
    tier: fm.data?.tier ?? null,
    high_risk_paths: Array.isArray(fm.data?.high_risk_paths) ? fm.data.high_risk_paths : [],
  }
  const volatileLineRe = /^(?:-\s+)?(?:Plan Critique|Status|Issue|PR|Updated|Branch|Owner|Related\s+(?:SPEC|PRD|Todo)|plan_critique|critique_anchors|critique_rounds|critique_override|critique_findings|updated|issue|pr|status|related_prd|related_spec|related_todo|approved|implemented|done_at|branch|owner)\s*:/i
  const volatileTableRowRe = /^\|\s*(?:当前状态|建单\s*\/\s*更新|创建\s*\/\s*更新|更新日期|Updated|分支\s*\/\s*基线|分支\s*\/\s*Issue\s*\/\s*PR|负责人\s*\/\s*(?:审批|内审状态)|内审状态|关联\s*Issue[^|]*|关联\s*PRD\s*\/\s*Todo|关联设计\s*\/\s*任务单|关联文档|归档时间)\s*\|/i
  const kept = []
  let inImplNote = false
  for (const info of scanLines(String(fm.body ?? norm))) {
    const rawLine = info.line
    if (!info.inFence && /^##\s+实现说明\s*$/.test(rawLine.trim())) { inImplNote = true; continue }
    if (!info.inFence && inImplNote && /^##\s+/.test(rawLine.trim())) inImplNote = false
    if (inImplNote || volatileLineRe.test(rawLine.trim()) || (!info.inFence && volatileTableRowRe.test(rawLine.trim()))) continue
    kept.push(info.inFence ? rawLine : rawLine.replace(/^(\s*-\s*)\[[xX]\](\s+C\d+\s*[:：])/, '$1[ ]$2'))
  }
  const cleanBody = kept
    .join('\n')
    .replace(/(\.\.\/)archive\/(prd|specs|todo)\//gi, '$1$2/')
    .replace(/\bdocs\/archive\/(prd|specs|todo)\//gi, 'docs/$1/')
    .replace(/(\bdocs\/(?:prd|specs|todo)\/\d{6})-issue\d+-/gi, '$1-')
    .trim()
  return `${JSON.stringify(stableMeta)}\n${cleanBody}`
}

/** 正文指纹单源实现：剥离易变生命周期元字段后取 SHA256 前 12 位（下沉至此以保 SCC = 0）。 */
export function critiqueTextFingerprint(rawText) {
  return sha256Text(stripCritiqueMeta(rawText)).slice(0, 12)
}
