/**
 * markdown-scan.mjs —— 全仓唯一的 Markdown 结构扫描内核：围栏状态机、标题行区间索引与无头摘要。
 *
 * 零第三方依赖、零磁盘 I/O（纯字符串输入输出），供 `kit/skills/` 与 `scripts/lib/markdown.mjs`
 * 共同复用，严守单一真相源与 `arch-rules` 单向隔离边界。
 */

import { EXIT } from './exit-codes.mjs'
import { containsHomedirLeak, stripHomedirLeaks } from './git-core.mjs'

/**
 * 逐行扫描，同时给出偏移量、围栏状态与标题。所有结构判据都从这里取。
 *
 * 围栏按 CommonMark 常见形态：起始围栏可带语言标记，闭合围栏须同类字符且不短于起始长度
 * （` ``` ` 与 ` ~~~~ ` 不互相闭合）。
 * `start` 是本行首字符偏移，`end` 是本行行尾符之后的偏移（末行无行尾符时即文末）。
 */
export function scanLines(text) {
  const src = String(text ?? '')
  const out = []
  let fence = null // { marker: '`' | '~', len: n }
  let offset = 0
  let i = 0
  for (const raw of src.split('\n')) {
    const start = offset
    offset = Math.min(start + raw.length + 1, src.length)
    const line = raw.replace(/\r$/, '')
    const info = {
      line,
      raw,
      index: i,
      start,
      end: offset,
      inFence: fence !== null,
      fenceEvent: null,
      heading: null,
    }
    i += 1
    const m = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (m !== null && (fence === null || m[1][0] === fence.marker)) {
      if (fence === null) { fence = { marker: m[1][0], len: m[1].length }; info.fenceEvent = 'open' }
      else if (m[1].length >= fence.len && m[2].trim() === '') { fence = null; info.fenceEvent = 'close' }
      info.inFence = true
      out.push(info)
      continue
    }
    if (!info.inFence) {
      const h = /^(#{1,6})\s+(.+?)\s*$/.exec(line)
      if (h !== null) info.heading = { level: h[1].length, title: h[2] }
    }
    out.push(info)
  }
  return out
}

/**
 * 围栏覆盖的区间（`[起点, 终点)` 列表）。围栏扫描的唯一出口。
 *
 * 未闭合的围栏一直算到文末，避免把代码里的标记或 `#` 注释当成正文结构。
 */
export function fencedSpans(text) {
  const src = String(text ?? '')
  const spans = []
  let openAt = -1
  for (const info of scanLines(src)) {
    if (info.fenceEvent === 'open') openAt = info.start
    else if (info.fenceEvent === 'close' && openAt >= 0) { spans.push([openAt, info.end]); openAt = -1 }
  }
  if (openAt >= 0) spans.push([openAt, src.length])
  return spans
}

/**
 * 某个标记在围栏之外且独占一行的出现位置（升序）。
 */
export function markerPositions(text, marker, spans = fencedSpans(text)) {
  const src = String(text ?? '')
  const out = []
  for (let i = src.indexOf(marker); i >= 0; i = src.indexOf(marker, i + marker.length)) {
    if (spans.some(([a, b]) => i >= a && i < b)) continue
    const lineStart = src.lastIndexOf('\n', i - 1) + 1
    const before = src.slice(lineStart, i)
    if (!/^[ \t]*$/.test(before)) continue
    let lineEnd = src.indexOf('\n', i + marker.length)
    if (lineEnd < 0) lineEnd = src.length
    const after = src.slice(i + marker.length, lineEnd)
    if (!/^[ \t]*\r?$/.test(after)) continue
    out.push(i)
  }
  return out
}

/**
 * 按二级标题把一份 Markdown 切成「前言 + 若干节」。全仓唯一实现。
 */
export function splitSections(text) {
  const src = String(text ?? '')
  const lines = scanLines(src)
  const heads = lines
    .map((info, i) => ({ info, i }))
    .filter((x) => !x.info.inFence && x.info.heading !== null && x.info.heading.level === 2)
  if (heads.length === 0) return { head: src, sections: [] }
  const head = lines.slice(0, heads[0].i).map((l) => l.raw).join('\n')
  const sections = heads.map(({ info }, k) => {
    const endLine = k + 1 < heads.length ? heads[k + 1].i : lines.length
    const body = lines.slice(heads[k].i, endLine).map((l) => l.raw)
    const end = k + 1 < heads.length ? heads[k + 1].info.start : src.length
    return { heading: info.line.trim(), lines: body, text: body.join('\n'), start: info.start, end }
  })
  return { head, sections }
}

/** 识别文档头部 YAML Frontmatter 的闭合 `---` 所在 0-based 行索引；无有效 Frontmatter 返回 -1。 */
export function findFrontmatterEndLine(lines) {
  if (!Array.isArray(lines) || lines.length < 2) return -1
  if (lines[0].line.trim() !== '---') return -1
  let hasYamlKey = false
  let nonEmpty = 0
  for (let i = 1; i < lines.length; i += 1) {
    const t = lines[i].line.trim()
    if (t === '---') {
      return (nonEmpty === 0 || hasYamlKey) ? i : -1
    }
    if (t && !t.startsWith('#')) {
      nonEmpty += 1
      if (/^[A-Za-z_][A-Za-z0-9_-]*\s*:/.test(lines[i].line)) hasYamlKey = true
    }
  }
  return -1
}

function unquoteScalar(raw) {
  const s = String(raw ?? '').trim()
  if (!s || s === 'null' || s === '~') return ''
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    return s.slice(1, -1).replace(/\\n/g, ' ').replace(/\\"/g, '"').replace(/\\\\/g, '\\').trim()
  }
  if (s.startsWith('\'') && s.endsWith('\'') && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, '\'').trim()
  }
  return s
}

function readFrontmatterFields(lines, fmEnd) {
  const fields = {}
  if (fmEnd <= 0) return fields
  for (let i = 1; i < fmEnd; i += 1) {
    const raw = lines[i].line
    const kv = /^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/.exec(raw)
    if (!kv) continue
    const key = kv[1].toLowerCase()
    const tail = kv[2].trim()
    if (!['summary', 'description', 'abstract', 'excerpt', 'title'].includes(key)) continue
    if (/^[|>][+-]?$/.test(tail)) {
      const parts = []
      let j = i + 1
      while (j < fmEnd && (lines[j].line.trim() === '' || /^\s+/.test(lines[j].line))) {
        const piece = lines[j].line.trim()
        if (piece) parts.push(piece)
        j += 1
      }
      if (parts.length > 0) fields[key] = parts.join(' ')
      i = j - 1
    } else if (tail) {
      const val = unquoteScalar(tail)
      if (val) fields[key] = val
    }
  }
  return fields
}

function cleanInlineMarkdown(raw) {
  return String(raw ?? '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

function truncateText(text, maxLength = 180) {
  const s = String(text ?? '').trim()
  if (s.length <= maxLength) return s
  return `${s.slice(0, Math.max(12, maxLength - 3)).trimEnd()}...`
}

function extractFirstParagraph(lines, startIdx, endIdxExclusive, maxLength = 180) {
  const collected = []
  let inHtmlComment = false
  for (let i = Math.max(0, startIdx); i < Math.min(lines.length, endIdxExclusive); i += 1) {
    const info = lines[i]
    if (info.inFence) {
      if (collected.length > 0) break
      continue
    }
    const t = info.line.trim()
    if (inHtmlComment) {
      if (t.includes('-->')) inHtmlComment = false
      continue
    }
    if (t.startsWith('<!--')) {
      if (!t.includes('-->')) inHtmlComment = true
      if (collected.length > 0) break
      continue
    }
    if (!t) {
      if (collected.length > 0) break
      continue
    }
    if (info.heading !== null) {
      if (collected.length > 0) break
      continue
    }
    if (/^(?:---+|\*\*\*+|___+)$/.test(t)) {
      if (collected.length > 0) break
      continue
    }
    if (/^\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(t)) continue
    if (/^\[?!\[[^\]]*\]\([^)]*\)\]?(?:\([^)]*\))?$/.test(t)) continue

    const stripped = t.replace(/^>\s*/, '').replace(/^[-*+]\s+/, '').trim()
    if (!stripped) continue
    collected.push(stripped)
    if (collected.length >= 3 || collected.join(' ').length >= maxLength) break
  }
  return truncateText(cleanInlineMarkdown(collected.join(' ')), maxLength)
}

/**
 * 为 Markdown 构建精确标题-行区间索引（1-based 行号，跳过代码围栏与 YAML Frontmatter）。
 *
 * 每节 `endLine` 延伸至下一同级或更高级标题之前（去掉末尾纯空行，且保证 `endLine >= startLine`）。
 *
 * @param {string} text
 * @returns {Array<{ level: number, title: string, startLine: number, endLine: number, summary: string }>}
 */
export function indexMarkdownSections(text) {
  const src = String(text ?? '')
  const lines = scanLines(src)
  const totalLines = lines.length > 1 && lines[lines.length - 1].raw === '' ? lines.length - 1 : lines.length
  const fmEnd = findFrontmatterEndLine(lines)

  const heads = []
  for (let i = fmEnd + 1; i < totalLines; i += 1) {
    const info = lines[i]
    if (!info.inFence && info.heading !== null) {
      heads.push({ idx: i, level: info.heading.level, title: info.heading.title })
    }
  }

  return heads.map((h, k) => {
    let endIdx = totalLines
    for (let m = k + 1; m < heads.length; m += 1) {
      if (heads[m].level <= h.level) {
        endIdx = heads[m].idx
        break
      }
    }
    let trimmedEnd = endIdx
    while (trimmedEnd > h.idx + 1 && lines[trimmedEnd - 1].line.trim() === '') {
      trimmedEnd -= 1
    }
    const ownEnd = k + 1 < heads.length ? Math.min(heads[k + 1].idx, trimmedEnd) : trimmedEnd
    const summary = extractFirstParagraph(lines, h.idx + 1, ownEnd)
      || extractFirstParagraph(lines, h.idx + 1, trimmedEnd)
      || ''
    return {
      level: h.level,
      title: h.title,
      startLine: h.idx + 1,
      endLine: Math.max(h.idx + 1, trimmedEnd),
      summary,
    }
  })
}

/**
 * 提取文档摘要（兼容无 Frontmatter / 无 H1 的无头文档与纯文本）。
 *
 * 回退优先级：`Frontmatter 摘要(summary/description/abstract/excerpt) -> Frontmatter title -> H1 -> 首段非空非围栏正文 -> 首个标题`。
 *
 * @param {string} text
 * @param {{ maxLength?: number }} [options]
 * @returns {string}
 */
export function extractHeadlessSummary(text, { maxLength = 180 } = {}) {
  const src = String(text ?? '')
  if (!src.trim()) return ''
  const lines = scanLines(src)
  const totalLines = lines.length > 1 && lines[lines.length - 1].raw === '' ? lines.length - 1 : lines.length
  const fmEnd = findFrontmatterEndLine(lines)
  const fm = readFrontmatterFields(lines, fmEnd)

  for (const key of ['summary', 'description', 'abstract', 'excerpt']) {
    if (fm[key]) return truncateText(cleanInlineMarkdown(fm[key]), maxLength)
  }
  if (fm.title) return truncateText(cleanInlineMarkdown(fm.title), maxLength)

  let firstAnyHeading = ''
  for (let i = fmEnd + 1; i < totalLines; i += 1) {
    const info = lines[i]
    if (!info.inFence && info.heading !== null) {
      if (info.heading.level === 1) return truncateText(cleanInlineMarkdown(info.heading.title), maxLength)
      if (!firstAnyHeading) firstAnyHeading = cleanInlineMarkdown(info.heading.title)
    }
  }

  const para = extractFirstParagraph(lines, fmEnd + 1, totalLines, maxLength)
  if (para) return para
  return truncateText(firstAnyHeading, maxLength)
}

/**
 * 剥除 Markdown 围栏代码块与行内反引号片段（支持单反引号与多反引号包裹），
 * 供占位符检查与核心节实质性扫描隔离代码参数示例（如 `` `--top <n>` ``）。
 */
export function stripMarkdownCodeSpans(text, { preserveBareAngle = false } = {}) {
  const src = String(text ?? '')
  if (!src.includes('`') && !src.includes('~')) return src
  const spans = fencedSpans(src)
  let out = src
  if (spans.length > 0) {
    let buf = ''
    let cursor = 0
    for (const [a, b] of spans) {
      if (a > cursor) buf += src.slice(cursor, a)
      buf += '\n'
      cursor = Math.max(cursor, b)
    }
    if (cursor < src.length) buf += src.slice(cursor)
    out = buf
  }
  return out.replace(/(`+)([^\n]*?)\1/g, (full, _ticks, inner) => {
    if (preserveBareAngle && /^\s*<[^>\n]+>\s*$/.test(inner)) return full
    return ''
  })
}

/**
 * 将 Markdown 标题文本归一化为 GitHub 兼容的锚点 slug（保留 Unicode 字母数字、`_` 与 `-`）。
 */
export function slugifyHeading(rawTitle) {
  let s = String(rawTitle ?? '').trim()
  if (!s) return ''
  s = s.replace(/\s*\{#([A-Za-z0-9_.-]+)\}\s*$/, '')
  s = s.replace(/\s+#+\s*$/, '')
  s = s.replace(/<[^>]+>/g, '')
  s = cleanInlineMarkdown(s)
  return s
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-')
}

/**
 * 提取 Markdown 全部有效标题与显式 HTML 锚点的归一化 slug 集合（跳过 YAML Frontmatter 与代码围栏）。
 *
 * @param {string} text
 * @returns {Set<string>}
 */
export function extractHeadingSlugs(text) {
  const src = String(text ?? '')
  const slugs = new Set()
  if (!src.trim()) return slugs
  const lines = scanLines(src)
  const fmEnd = findFrontmatterEndLine(lines)
  const seenCounts = new Map()

  for (let i = fmEnd + 1; i < lines.length; i += 1) {
    const info = lines[i]
    if (info.inFence) continue
    if (info.heading !== null) {
      const raw = info.heading.title
      const customM = /\s*\{#([A-Za-z0-9_.-]+)\}\s*$/.exec(raw)
      if (customM) slugs.add(customM[1].toLowerCase())
      const base = slugifyHeading(raw)
      if (base) {
        const cnt = seenCounts.get(base) ?? 0
        seenCounts.set(base, cnt + 1)
        const indexed = cnt === 0 ? base : `${base}-${cnt}`
        slugs.add(indexed)
        const collapsed = indexed.replace(/-{2,}/g, '-')
        if (collapsed && collapsed !== indexed) slugs.add(collapsed)
        if (indexed.includes('_')) {
          const dashed = indexed.replace(/_/g, '-').replace(/-{2,}/g, '-')
          if (dashed) slugs.add(dashed)
        }
      }
    }
    for (const am of info.line.matchAll(/<a\s+(?:id|name)\s*=\s*["']([^"']+)["']/gi)) {
      const id = am[1].trim().toLowerCase()
      if (id) slugs.add(id)
    }
  }
  return slugs
}

const PLACEHOLDER_PATH_SEG_RE = /^(?:\.{2,}|…|\*|<[^>\s]+>)$/
const GENERIC_SYSTEM_SUBDIR_RE = /^(?:temp|tmp|local|roaming|system32)$/i
const WIN_HOST_ABS_PATH_RE = /(?:file:\/\/\/?)?(?<![A-Za-z0-9_])[A-Za-z]:[/\\](?:Users|WINDOWS|Windows|Temp|tmp|ProgramData|AppData)[/\\]([^\s`'")\]<>]+)/gi
const WIN_ANY_DRIVE_PATH_RE = /(?:file:\/\/\/?)?(?<![A-Za-z0-9_])[A-Za-z]:[/\\]([^\s`'")\]<>]+)/g
const POSIX_HOME_ABS_PATH_RE = /(?:file:\/\/|(?<![A-Za-z0-9_.:/-]))\/(?:Users|home)\/([A-Za-z0-9._-]+)\/([^\s`'")\]<>]+)/g
const POSIX_TMP_ABS_PATH_RE = /(?:file:\/\/|(?<![A-Za-z0-9_.:/-]))\/(?:private\/tmp|tmp|var\/folders)\/([^\s`'")\]<>]+)/g
const DOUBLE_BULLET_PREFIX_RE = /^\s*-\s+-\s+(?!-\s*(?:-\s*)*$)\S/
const LITERAL_ESCAPED_NL_RE = /(?<![A-Za-z]:)\\n/
const DETAILS_TAG_RE = /<(\/?)details(?:\s[^>]*)?>/gi
const MANAGED_PLAN_SUMMARY_RE = /<!--\s*pf:plan-summary:start\s*-->([\s\S]*?)<!--\s*pf:plan-summary:end\s*-->/g

function isPlaceholderPathSeg(seg) {
  const clean = String(seg ?? '').replace(/[,，。、;；:：]+$/, '')
  return !clean || PLACEHOLDER_PATH_SEG_RE.test(clean)
}

function isPlaceholderPathTail(tail) {
  const segs = String(tail ?? '').replace(/\\/g, '/').split('/').filter(Boolean)
  if (segs.length === 0) return true
  if (isPlaceholderPathSeg(segs[0])) return true
  if (segs.length === 2 && GENERIC_SYSTEM_SUBDIR_RE.test(segs[0]) && isPlaceholderPathSeg(segs[1])) return true
  return segs.every((seg) => isPlaceholderPathSeg(seg))
}

function redactLeakTail(prefix, tail) {
  const segs = String(tail ?? '').replace(/\\/g, '/').split('/').filter(Boolean)
  const last = (segs[segs.length - 1] ?? 'file').replace(/[,，。、;；:：]+$/, '')
  return `${prefix}:${last || 'file'}`
}

/**
 * 检测文本中是否包含宿主机绝对路径泄漏（返回脱敏诊断摘要列表，不含原始用户名/盘符全路径）：
 * - 全文（含围栏与 HTML 注释内外）零豁免拦截当前宿主机 `os.homedir()`；
 * - 围栏外（含行内反引号与 `file:///` URI）拦截具名非占位段的跨平台 Windows/POSIX 绝对路径，
 *   同时放行文档示例占位写法（如 `C:/Users/...`、`C:/Windows/Temp/...`、`/tmp/...`）与普通 URL 路径。
 */
export function findHostAbsolutePathLeaks(text) {
  const src = String(text ?? '')
  if (!src) return []
  const leaks = []
  const addLeak = (tag) => { if (!leaks.includes(tag)) leaks.push(tag) }
  if (containsHomedirLeak(src)) addLeak('homedir-path')
  for (const info of scanLines(src)) {
    if (info.inFence) continue
    const line = info.line
    for (const m of line.matchAll(WIN_HOST_ABS_PATH_RE)) {
      if (!isPlaceholderPathTail(m[1])) addLeak(redactLeakTail('win-host-path', m[1]))
    }
    for (const m of line.matchAll(POSIX_HOME_ABS_PATH_RE)) {
      if (!isPlaceholderPathSeg(m[1])) addLeak(redactLeakTail('posix-home-path', m[2]))
    }
    for (const m of line.matchAll(POSIX_TMP_ABS_PATH_RE)) {
      if (!isPlaceholderPathTail(m[1])) addLeak(redactLeakTail('posix-tmp-path', m[1]))
    }
  }
  return leaks
}

function defaultHostPathReplacer(match) {
  const segs = String(match ?? '').replace(/\\/g, '/').split('/').filter(Boolean)
  const last = (segs[segs.length - 1] ?? '').replace(/[,，。、;；:：]+$/, '')
  return last && !/^[A-Za-z]:$/.test(last) ? `.../${last}` : '...'
}

/** 剥离宿主机主目录及跨平台真实绝对路径/file URI（保留占位写法如 `C:/Users/...` 与 `/tmp/...`）。 */
export function redactHostAbsolutePaths(text, { replacer, includeAnyWinDrive = false } = {}) {
  const fn = typeof replacer === 'function' ? replacer : defaultHostPathReplacer
  let out = stripHomedirLeaks(String(text ?? ''))
    .replace(WIN_HOST_ABS_PATH_RE, (m, tail) => (isPlaceholderPathTail(tail) ? m : fn(m)))
    .replace(POSIX_HOME_ABS_PATH_RE, (m, u) => (isPlaceholderPathSeg(u) ? m : fn(m)))
    .replace(POSIX_TMP_ABS_PATH_RE, (m, tail) => (isPlaceholderPathTail(tail) ? m : fn(m)))
  if (includeAnyWinDrive) {
    out = out.replace(WIN_ANY_DRIVE_PATH_RE, (m, tail) => {
      const segs = String(tail ?? '').replace(/\\/g, '/').split('/').filter(Boolean)
      const isWinSysPlaceholder = segs.length >= 2 && /^(?:Users|WINDOWS|Windows|Temp|tmp|ProgramData|AppData)$/i.test(segs[0]) && isPlaceholderPathTail(segs.slice(1).join('/'))
      return (isPlaceholderPathTail(tail) || isWinSysPlaceholder) ? m : fn(m)
    })
  }
  return out
}

function findClosingBacktickRun(src, openStart) {
  const len = src.length
  let tickEnd = openStart
  while (tickEnd < len && src[tickEnd] === '`') tickEnd += 1
  const tickLen = tickEnd - openStart
  let j = tickEnd
  while (j < len) {
    if (src[j] === '`') {
      let cEnd = j
      while (cEnd < len && src[cEnd] === '`') cEnd += 1
      if (cEnd - j === tickLen) return { tickEnd, closeIdx: cEnd }
      j = cEnd
    } else {
      j += 1
    }
  }
  return { tickEnd, closeIdx: -1 }
}

/** 扫描单行全部成对行内反引号区间 `[start, end)` 与首个未闭合反引号下标（全闭合为 `-1`）。 */
export function scanBacktickSpans(line) {
  const src = String(line ?? '')
  const spans = []
  let unclosedIdx = -1
  let outside = ''
  let i = 0
  while (i < src.length) {
    if (src[i] === '\\' && i + 1 < src.length && (src[i + 1] === '`' || src[i + 1] === '\\')) {
      outside += src.slice(i, i + 2)
      i += 2
      continue
    }
    if (src[i] === '`') {
      const { closeIdx } = findClosingBacktickRun(src, i)
      if (closeIdx >= 0) {
        spans.push([i, closeIdx])
        i = closeIdx
        continue
      }
      unclosedIdx = i
      break
    }
    outside += src[i]
    i += 1
  }
  return { spans, unclosedIdx, ok: unclosedIdx < 0, outside }
}

/** 单源配平行内反引号：`mode='strip'` 剥离孤立反引号保留正文，`mode='truncate'` 截断至未闭合处并清理尾标点。 */
export function balanceInlineBackticks(str, { mode = 'strip' } = {}) {
  let out = String(str ?? '')
  if (!out.includes('`')) return out
  for (let guard = 0; guard < 16; guard += 1) {
    const { unclosedIdx } = scanBacktickSpans(out)
    if (unclosedIdx < 0) return out
    if (mode === 'truncate') {
      out = unclosedIdx > 0
        ? out.slice(0, unclosedIdx).replace(/[\s、，,;；:：(\[（-]+$/, '').trimEnd()
        : out.replace(/^`+/, '').trimStart()
    } else {
      const { tickEnd } = findClosingBacktickRun(out, unclosedIdx)
      out = `${out.slice(0, unclosedIdx)}${out.slice(tickEnd)}`
    }
  }
  return out.replace(/`/g, '')
}

function throwMalformedBody(label, detail) {
  const err = new Error(`BLOCKED_MALFORMED_MARKDOWN_BODY: ${label}${detail}`)
  err.code = 'BLOCKED_MALFORMED_MARKDOWN_BODY'
  err.exitCode = EXIT.FACT
  throw err
}

function normalizeLegacyLineKey(line) {
  return String(line ?? '').trimEnd().replace(/^(\s*-\s+\[)[xX](\]\s+)/, '$1 $2')
}

function collectBaselineStats(baselineBody) {
  const withoutManaged = String(baselineBody ?? '').replace(/\r\n/g, '\n').replace(MANAGED_PLAN_SUMMARY_RE, '')
  const clean = stripHtmlCommentsOutsideFences(withoutManaged)
  const lineCounts = new Map()
  let fenceOpen = false
  let detailsDepth = 0
  let detailsUnderflow = false
  for (const info of scanLines(clean)) {
    if (info.fenceEvent === 'open') { fenceOpen = true; continue }
    if (info.fenceEvent === 'close') { fenceOpen = false; continue }
    if (info.inFence) continue
    const k = normalizeLegacyLineKey(info.line)
    if (k) lineCounts.set(k, (lineCounts.get(k) ?? 0) + 1)
    for (const dm of scanBacktickSpans(info.line).outside.matchAll(DETAILS_TAG_RE)) {
      detailsDepth += dm[1] === '/' ? -1 : 1
      if (detailsDepth < 0) detailsUnderflow = true
    }
  }
  return { lineCounts, fenceOpen, detailsDepth, detailsUnderflow }
}

/**
 * 校验待发送到远端平台或本地工单的 Markdown 正文满足结构与隐私四不变量：
 * (a) 零宿主机绝对路径泄漏；(b) 零围栏外双列表前缀 `- - `；(c) 零围栏外未闭合行内反引号；
 * (d) 零围栏外字面量 `\n`、零未闭合围栏/`<details>` 与零单行折叠多节标题。
 * 传入 `opts.baselineBody` 时启用增量校验：`os.homedir()` 仍全文零豁免硬拦，托管块与新增/改动行严守四不变量，
 * 未改动的历史遗留行不阻断既有工单/PR 的受管刷新。
 */
export function assertWellFormedMarkdownBody(body, label = 'markdown正文', opts = {}) {
  const text = String(body ?? '').replace(/\r\n/g, '\n').trim()
  if (!text) return
  const hasBaseline = typeof opts?.baselineBody === 'string' && opts.baselineBody.trim().length > 0
  if (hasBaseline) {
    if (containsHomedirLeak(text)) throwMalformedBody(label, '包含宿主机绝对路径泄漏（homedir-path），请收敛为仓库相对路径或安全文件名。')
    for (const mm of text.matchAll(MANAGED_PLAN_SUMMARY_RE)) {
      if (mm[1]?.trim()) assertWellFormedMarkdownBody(mm[1], `${label}（托管摘要块）`)
    }
  }
  const hostLeaks = findHostAbsolutePathLeaks(text)
  if (hostLeaks.length > 0) {
    if (!hasBaseline) throwMalformedBody(label, `包含宿主机绝对路径泄漏（${hostLeaks.slice(0, 3).join(', ')}），请收敛为仓库相对路径或安全文件名。`)
  }
  const baseStats = hasBaseline ? collectBaselineStats(opts.baselineBody) : null
  const cleanText = stripHtmlCommentsOutsideFences(text)
  const scanned = scanLines(cleanText)
  const nonEmptyLines = cleanText.split('\n').filter((l) => l.trim().length > 0)
  let fenceOpen = false
  let headingCount = 0
  let detailsDepth = 0
  let detailsUnderflow = false
  for (const info of scanned) {
    if (info.fenceEvent === 'open') { fenceOpen = true; continue }
    if (info.fenceEvent === 'close') { fenceOpen = false; continue }
    if (info.inFence) continue
    const k = normalizeLegacyLineKey(info.line)
    let isLegacy = false
    if (baseStats && k && (baseStats.lineCounts.get(k) ?? 0) > 0) {
      baseStats.lineCounts.set(k, baseStats.lineCounts.get(k) - 1)
      isLegacy = true
    }
    const bt = scanBacktickSpans(info.line)
    for (const dm of bt.outside.matchAll(DETAILS_TAG_RE)) {
      detailsDepth += dm[1] === '/' ? -1 : 1
      if (detailsDepth < 0) {
        detailsUnderflow = true
        if (!hasBaseline) throwMalformedBody(label, `第 ${info.index + 1} 行出现未匹配的多余 </details> 标签。`)
      }
    }
    if (isLegacy) continue
    if (hasBaseline) {
      const lineLeaks = findHostAbsolutePathLeaks(info.line)
      if (lineLeaks.length > 0) throwMalformedBody(label, `第 ${info.index + 1} 行新增/修改内容包含宿主机绝对路径泄漏（${lineLeaks.slice(0, 3).join(', ')}），请收敛为仓库相对路径或安全文件名。`)
    }
    if (DOUBLE_BULLET_PREFIX_RE.test(info.line)) throwMalformedBody(label, `第 ${info.index + 1} 行出现冗余双列表前缀（- - ），请清洗列表格式。`)
    if (!bt.ok) throwMalformedBody(label, `第 ${info.index + 1} 行存在未闭合的行内反引号，请保持反引号配对。`)
    const hMatches = bt.outside.match(/(?:^|\s)#{2,6}\s+\S/g)
    if (hMatches) {
      headingCount += hMatches.length
      if (hMatches.length >= 2) throwMalformedBody(label, ' 出现同多行标题折叠到单行，请保留正常换行。')
    }
    if (LITERAL_ESCAPED_NL_RE.test(bt.outside)) throwMalformedBody(label, `第 ${info.index + 1} 行围栏外残留字面量 \\n，请转换为真实换行。`)
  }
  if (fenceOpen && (!baseStats || !baseStats.fenceOpen)) throwMalformedBody(label, '存在未闭合的代码围栏（``` 或 ~~~）。')
  if (detailsUnderflow && baseStats && !baseStats.detailsUnderflow) throwMalformedBody(label, '新增内容出现未匹配的多余 </details> 标签。')
  if (detailsDepth > 0 && (!baseStats || detailsDepth > baseStats.detailsDepth)) throwMalformedBody(label, '存在未闭合的 <details> 折叠块。')
  if (!hasBaseline && headingCount >= 2 && nonEmptyLines.length <= 2) {
    throwMalformedBody(label, ` 存在 ${headingCount} 个章节标题但有效行数仅 ${nonEmptyLines.length} 行，疑似换行丢失。`)
  }
}

export function stripHtmlCommentsOutsideFences(md) {
  const out = []
  let inComment = false
  for (const info of scanLines(String(md ?? '').replace(/\r\n/g, '\n'))) {
    if (info.inFence) { out.push(info.line); continue }
    const line = info.line
    let i = 0
    const len = line.length
    let buf = ''
    while (i < len) {
      if (inComment) {
        const endIdx = line.indexOf('-->', i)
        if (endIdx < 0) { i = len; break }
        inComment = false
        i = endIdx + 3
        continue
      }
      if (line[i] === '\\' && i + 1 < len && (line[i + 1] === '`' || line[i + 1] === '\\')) {
        buf += line.slice(i, i + 2)
        i += 2
        continue
      }
      if (line[i] === '`') {
        const { tickEnd, closeIdx } = findClosingBacktickRun(line, i)
        const spanEnd = closeIdx >= 0 ? closeIdx : tickEnd
        buf += line.slice(i, spanEnd)
        i = spanEnd
        continue
      }
      if (line.startsWith('<!--', i)) {
        const end = line.indexOf('-->', i + 4)
        if (end >= 0) { i = end + 3; continue }
        inComment = true
        break
      }
      buf += line[i]
      i += 1
    }
    if (!inComment || buf.trim().length > 0) out.push(buf.trimEnd())
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n')
}

function parseSectionHeaderLine(line) {
  const s = String(line ?? '')
  const h = /^(#{2,3})\s+(.+?)\s*$/.exec(s)
  if (h) return { kind: 'heading', level: h[1].length, title: h[2] }
  const b = /^\*\*([^*]+?)\*\*\s*(?:[:：]\s*)?$/.exec(s.trim())
  if (b) return { kind: 'bold', level: 4, title: b[1] }
  return null
}

function endsCurrentSection(outerHdr, nextHdr) {
  if (!nextHdr) return false
  if (outerHdr.kind === 'bold') return true
  return nextHdr.kind === 'heading' && nextHdr.level <= outerHdr.level
}

function matchHeadingCandidates(rawTitle, headingCandidates) {
  const clean = String(rawTitle ?? '')
    .replace(/^(?:\d+[.)、]\s*|[一二三四五六七八九十]+[、.)]\s*)/, '')
    .replace(/[:：]\s*$/, '')
    .trim()
  const low = clean.toLowerCase()
  return headingCandidates.some((cand) => (cand instanceof RegExp ? cand.test(clean) : String(cand).trim().toLowerCase() === low))
}

function findSectionRange(md, headingCandidates) {
  const scanned = scanLines(String(md ?? '').replace(/\r\n/g, '\n'))
  for (let i = 0; i < scanned.length; i += 1) {
    if (scanned[i].inFence) continue
    const hdr = parseSectionHeaderLine(scanned[i].line)
    if (!hdr || !matchHeadingCandidates(hdr.title, headingCandidates)) continue
    let end = scanned.length
    for (let j = i + 1; j < scanned.length; j += 1) {
      if (!scanned[j].inFence && endsCurrentSection(hdr, parseSectionHeaderLine(scanned[j].line))) { end = j; break }
    }
    return { lines: scanned.map((s) => s.line), start: i, end }
  }
  return null
}

export function replaceSectionIfPresent(md, headingCandidates, newBody) {
  const found = findSectionRange(md, headingCandidates)
  if (!found) return { matched: false, text: md }
  const { lines, start, end } = found
  const replacement = [lines[start], '', ...String(newBody ?? '').split('\n'), '']
  return { matched: true, text: [...lines.slice(0, start), ...replacement, ...lines.slice(end)].join('\n') }
}

export function removeSectionIfPresent(md, headingCandidates) {
  const found = findSectionRange(md, headingCandidates)
  if (!found) return { matched: false, text: md }
  const { lines, start, end } = found
  return { matched: true, text: [...lines.slice(0, start), ...lines.slice(end)].join('\n') }
}

function isWideCodePoint(cp) {
  return (cp >= 0x1100 && cp <= 0x115f)
    || (cp >= 0x2013 && cp <= 0x2027)
    || (cp >= 0x2e80 && cp <= 0x303f)
    || (cp >= 0x3040 && cp <= 0x33ff)
    || (cp >= 0x3400 && cp <= 0x4dbf)
    || (cp >= 0x4e00 && cp <= 0x9fff)
    || (cp >= 0xac00 && cp <= 0xd7af)
    || (cp >= 0xf900 && cp <= 0xfaff)
    || (cp >= 0xfe10 && cp <= 0xfe6f)
    || (cp >= 0xff01 && cp <= 0xff60)
    || (cp >= 0xffe0 && cp <= 0xffe6)
    || cp > 0xffff
}

/** 计算单行字符显示宽度（单源原语：完整支持代理对/全角/汉字计 2 单位，半角 ASCII 计 1 单位）。 */
export function displayWidth(str) {
  let w = 0
  for (const ch of String(str ?? '')) {
    const cp = ch.codePointAt(0) ?? 0
    w += isWideCodePoint(cp) ? 2 : 1
  }
  return w
}

/** 围栏与行内反引号安全换行归一化：仅在代码围栏与行内反引号外将 `\n` 展开为真实换行，保护 Windows 盘符路径（如 `C:\new`）。 */
export function normalizeEscapedNewlinesSafe(text) {
  const src = String(text ?? '').replace(/\r\n/g, '\n')
  if (!src.includes('\\n')) return src
  const expandLine = (line) => {
    if (!line.includes('\\n')) return line
    let out = ''
    for (let i = 0; i < line.length;) {
      if (line[i] === '`') {
        const { tickEnd, closeIdx } = findClosingBacktickRun(line, i)
        const end = closeIdx >= 0 ? closeIdx : tickEnd
        out += line.slice(i, end); i = end
      } else {
        const nextTick = line.indexOf('`', i)
        const end = nextTick < 0 ? line.length : nextTick
        out += line.slice(i, end).replace(/(?<![A-Za-z]:)\\n/g, '\n'); i = end
      }
    }
    return out
  }
  return scanLines(src).map((info) => (info.inFence ? info.line : expandLine(info.line))).join('\n')
}
