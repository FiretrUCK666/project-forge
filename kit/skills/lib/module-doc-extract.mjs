/**
 * module-doc-extract.mjs —— 跨语言源码注释模块说明抽取与机械路径占位检测单源。
 *
 * 严格零第三方依赖（仅 `node:fs`、`node:path` 与 `./git.mjs`）：
 * 按确定性优先级抽取 JavaDoc/JSDoc、Python docstring、Rust `//!`/`///`、Go `package` 前导 `//`、
 * SQL `COMMENT ON`/前导 `--` 或同目录 `README.md` 首句（`<= 120` 字符），
 * 替代 `[job] Foo.java (path...)` 类机械路径占位，绝不凭文件名臆造语义。
 */

import { existsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { posixPath, readTextSafe } from './git.mjs'

const MAX_READ_BYTES = 8 * 1024
const MAX_SUMMARY_LEN = 120

const NOISE_LINE_RE = /^(?:@generated\b|SPDX-License-Identifier\b|Copyright\s*(?:\(c\)|\d{4})|Licensed\s+under\b|All\s+rights\s+reserved\b|DO\s+NOT\s+EDIT\b|-\*-\s*coding\b|coding[:=]\s*utf-?8|eslint-|@ts-|noqa|pylint:|rubocop:|fmt:off|prettier-ignore)/i
const DOC_TAG_LINE_RE = /^@(?:param|returns?|throws?|author|since|version|see|deprecated|license|copyright|fileoverview|module|package)\b/i

const MECHANICAL_PLACEHOLDER_PATTERNS = [
  /^\[(?:job|route|ui|cli|api|service|worker|cron|entry)\]\s+\S+(?:\s+\([^)]+\))?$/i,
  /^[^\s()（）]+(?:\s+主入口|\s+运行态入口|\s+运行态模块|\s+模块|\s+入口)\s*[（(][^()（）]+[）)]$/,
  /^(?:entry|module|service|handler|controller|job|route|cli)\s*[:：]\s*[A-Za-z0-9_./-]+$/i,
  /^(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.[A-Za-z0-9]{1,8}$/,
]

/** 精准识别 `feature-map` 中残留的机械路径占位描述（不误判真实业务/源码注释说明）。 */
export function isMechanicalPlaceholderDescription(text) {
  const s = String(text ?? '').trim()
  if (!s) return true
  return MECHANICAL_PLACEHOLDER_PATTERNS.some((re) => re.test(s))
}

const MD_TABLE_ROW_RE = /^\s*\||^\s*:?-{2,}:?\s*\|/
const JAVADOC_INLINE_TAG_RE = /\{@(?:code|literal|linkplain|link|value)\s+([^}]+)\}/gi
const HTML_TAG_RE = /<\/?[a-z][a-z0-9]*(?:\s[^>]*)?\/?>/gi

function truncateAtWordBoundary(text, maxLen = MAX_SUMMARY_LEN) {
  if (text.length <= maxLen) return text
  const budget = maxLen - 1
  const slice = text.slice(0, budget)
  let cut = slice
  if (/[A-Za-z0-9_]/.test(text[budget] ?? '') && /[A-Za-z0-9_]$/.test(slice)) {
    const minIdx = Math.floor(budget * 0.5)
    for (let i = slice.length - 1; i >= minIdx; i -= 1) {
      if (/[\s,，;；:：、。！？!?()（）\-—–/]/.test(slice[i])) {
        cut = slice.slice(0, i)
        break
      }
    }
  }
  return `${cut.replace(/[\s,，;；:：、\-—–]+$/, '').trimEnd()}…`
}

function cleanAndTruncateSentence(rawText) {
  const cleaned = String(rawText ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(JAVADOC_INLINE_TAG_RE, '$1')
    .replace(HTML_TAG_RE, ' ')
    .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned || cleaned.length < 4) return null
  if (NOISE_LINE_RE.test(cleaned)) return null

  // 截取首句（尊重中英文句末标点，避免截断带扩展名的标识符或路径中的点号）
  const sentEnd = /^(.*?[。！？!?])(?:\s|$)|^(.*?\.)(?:\s+[A-Z\u4e00-\u9fa5]|$)/.exec(cleaned)
  let first = (sentEnd ? (sentEnd[1] ?? sentEnd[2]) : cleaned).trim()
  first = first.replace(/[。.;；:,，\-—–]+$/, '').trim()
  if (!first || first.length < 4) return null
  if (/^[A-Za-z0-9_.:/-]+$/.test(first)) return null
  if (isMechanicalPlaceholderDescription(first)) return null
  return truncateAtWordBoundary(first, MAX_SUMMARY_LEN)
}

function pickParagraphFromLines(lines) {
  const buf = []
  let inFence = false
  for (const raw of lines) {
    const line = String(raw ?? '').trim()
    if (/^(?:```|~~~)/.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    if (!line) {
      if (buf.length > 0) break
      continue
    }
    if (/^[-=*_~#]{3,}$/.test(line) || MD_TABLE_ROW_RE.test(line)) continue
    if (NOISE_LINE_RE.test(line) || DOC_TAG_LINE_RE.test(line)) {
      if (buf.length > 0) break
      continue
    }
    const strippedHeading = line.replace(/^#{1,6}\s+/, '').trim()
    if (!strippedHeading) continue
    // 跳过 `foo.mjs —— ` 仅文件名前缀，保留真实说明主体
    const withoutFilePrefix = strippedHeading.replace(/^[A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,8}\s*(?:——|--|—|:|：|-)\s*/, '').trim()
    buf.push(withoutFilePrefix || strippedHeading)
    if (buf.join(' ').length >= MAX_SUMMARY_LEN) break
  }
  return cleanAndTruncateSentence(buf.join(' '))
}

function extractBlockComment(lines, startIdx) {
  const collected = []
  for (let i = startIdx; i < lines.length && i < startIdx + 40; i += 1) {
    let cur = lines[i]
    if (i === startIdx) cur = cur.replace(/^\s*\/\*+\s?/, '')
    const endIdx = cur.indexOf('*/')
    const piece = (endIdx >= 0 ? cur.slice(0, endIdx) : cur).replace(/^\s*\*\s?/, '')
    collected.push(piece)
    if (endIdx >= 0) break
  }
  return pickParagraphFromLines(collected)
}

function extractLeadingLineComments(lines, startIdx, prefixRe) {
  const collected = []
  for (let i = startIdx; i < lines.length && i < startIdx + 30; i += 1) {
    const m = prefixRe.exec(lines[i])
    if (!m) break
    collected.push(m[1])
  }
  return pickParagraphFromLines(collected)
}

function extractPythonDocstring(lines) {
  let idx = 0
  while (idx < lines.length && idx < 15) {
    const t = lines[idx].trim()
    if (!t || t.startsWith('#')) { idx += 1; continue }
    break
  }
  if (idx >= lines.length) return null
  const first = lines[idx].trim()
  const quoteMatch = /^(?:[rRuUfFbB]{0,2})("""|''')/.exec(first)
  if (!quoteMatch) {
    const firstCommentIdx = lines.findIndex((l, i) => i < 10 && /^\s*#\s*[^!]/.test(l) && !NOISE_LINE_RE.test(l.replace(/^\s*#\s*/, '')))
    return firstCommentIdx >= 0 ? extractLeadingLineComments(lines, firstCommentIdx, /^\s*#\s?(.*)$/) : null
  }
  const delim = quoteMatch[1]
  const afterOpen = first.slice(quoteMatch[0].length)
  const sameLineClose = afterOpen.indexOf(delim)
  if (sameLineClose >= 0) return pickParagraphFromLines([afterOpen.slice(0, sameLineClose)])
  const collected = [afterOpen]
  for (let i = idx + 1; i < lines.length && i < idx + 35; i += 1) {
    const closeIdx = lines[i].indexOf(delim)
    if (closeIdx >= 0) {
      collected.push(lines[i].slice(0, closeIdx))
      break
    }
    collected.push(lines[i])
  }
  return pickParagraphFromLines(collected)
}

function extractSqlDoc(text, lines) {
  const commentOn = /\bCOMMENT\s+ON\s+(?:TABLE|COLUMN|FUNCTION|VIEW|MATERIALIZED\s+VIEW|SCHEMA|INDEX)\s+[^\s;]+\s+IS\s+'((?:[^']|'')+)'/i.exec(text)
  if (commentOn) {
    const s = cleanAndTruncateSentence(commentOn[1].replace(/''/g, '\''))
    if (s) return s
  }
  const firstDash = lines.findIndex((l, i) => i < 15 && /^\s*--/.test(l))
  if (firstDash >= 0) {
    const s = extractLeadingLineComments(lines, firstDash, /^\s*--+\s?(.*)$/)
    if (s) return s
  }
  const firstBlock = lines.findIndex((l, i) => i < 15 && /^\s*\/\*/.test(l))
  if (firstBlock >= 0) return extractBlockComment(lines, firstBlock)
  return null
}

function extractReadmeSummary(readmeText) {
  const lines = String(readmeText ?? '').replace(/\r\n/g, '\n').split('\n')
  let idx = 0
  if (lines[0]?.trim() === '---') {
    idx = 1
    while (idx < lines.length && lines[idx].trim() !== '---') idx += 1
    idx += 1
  }
  const para = []
  let inFence = false
  for (let i = idx; i < lines.length && i < idx + 60; i += 1) {
    const t = lines[i].trim()
    if (/^(?:```|~~~)/.test(t)) { inFence = !inFence; continue }
    if (inFence) continue
    if (!t) {
      if (para.length > 0) break
      continue
    }
    if (/^#{1,6}\s+/.test(t) || /^\[!\[/.test(t) || /^!\[/.test(t) || /^</.test(t) || /^[-=*_]{3,}$/.test(t) || MD_TABLE_ROW_RE.test(t)) continue
    para.push(t)
    if (para.join(' ').length >= MAX_SUMMARY_LEN) break
  }
  return cleanAndTruncateSentence(para.join(' '))
}

/** 从单个源码文件内容提取模块顶部文档注释首句（`<= 120` 字符）。 */
export function extractSourceFileDocSummary(filePath, text) {
  const raw = String(text ?? '')
  if (!raw.trim()) return null
  const ext = posixPath(filePath).toLowerCase().split('.').pop() ?? ''
  const lines = raw.replace(/\r\n/g, '\n').split('\n').slice(0, 60)

  if (ext === 'py' || ext === 'pyi') return extractPythonDocstring(lines)
  if (ext === 'sql') return extractSqlDoc(raw.slice(0, MAX_READ_BYTES), lines)
  if (ext === 'md' || ext === 'mdx') return extractReadmeSummary(raw)

  if (ext === 'rs') {
    const innerIdx = lines.findIndex((l, i) => i < 15 && /^\s*\/\/!/.test(l))
    if (innerIdx >= 0) return extractLeadingLineComments(lines, innerIdx, /^\s*\/\/!\s?(.*)$/)
    const outerIdx = lines.findIndex((l, i) => i < 25 && /^\s*\/\/\//.test(l))
    if (outerIdx >= 0) return extractLeadingLineComments(lines, outerIdx, /^\s*\/\/\/\s?(.*)$/)
  }

  if (ext === 'go') {
    const pkgIdx = lines.findIndex((l) => /^\s*package\s+[A-Za-z0-9_]+/.test(l))
    if (pkgIdx > 0) {
      let start = pkgIdx - 1
      while (start >= 0 && /^\s*\/\//.test(lines[start])) start -= 1
      if (start + 1 < pkgIdx) {
        const s = extractLeadingLineComments(lines, start + 1, /^\s*\/\/\s?(.*)$/)
        if (s) return s
      }
    }
  }

  // Java/Kotlin/JS/TS/C#/Dart/Swift/Go/Rust/PHP 通用块注释与前导行注释
  let idx = 0
  if (lines[0]?.startsWith('#!')) idx = 1
  while (idx < lines.length && idx < 25) {
    const t = lines[idx].trim()
    if (!t) { idx += 1; continue }
    if (t.startsWith('/**') || t.startsWith('/*')) {
      const s = extractBlockComment(lines, idx)
      if (s) return s
      while (idx < lines.length && !lines[idx].includes('*/')) idx += 1
      idx += 1
      continue
    }
    if (t.startsWith('///')) {
      const s = extractLeadingLineComments(lines, idx, /^\s*\/\/\/\s?(.*)$/)
      if (s) return s
      while (idx < lines.length && lines[idx].trim().startsWith('///')) idx += 1
      continue
    }
    if (t.startsWith('//')) {
      while (idx < lines.length && lines[idx].trim().startsWith('//')) idx += 1
      continue
    }
    if ((ext === 'java' || ext === 'kt' || ext === 'kts') && (/^package\s+/.test(t) || /^import\s+/.test(t) || /^@/.test(t))) {
      idx += 1
      continue
    }
    break
  }
  return null
}

/**
 * 按优先级从目标模块源码文件或同目录 `README.md` 提取模块说明首句（`<= 120` 字符）。
 * 找不到真实文档注释时返回 `null`（绝不臆造语义）。
 */
export function extractModuleDocSummary(repoRoot, filePaths = []) {
  if (!repoRoot) return null
  const list = Array.isArray(filePaths) ? filePaths : [filePaths]
  const dirsToCheck = new Set()

  for (const rawRel of list.slice(0, 6)) {
    const rel = posixPath(String(rawRel ?? '').trim()).replace(/^\.\//, '').replace(/\/+$/, '')
    if (!rel) continue
    const abs = join(repoRoot, rel)
    if (!existsSync(abs)) continue
    let st
    try { st = statSync(abs) } catch { continue }
    if (st.isDirectory()) {
      dirsToCheck.add(abs)
      continue
    }
    if (!st.isFile()) continue
    dirsToCheck.add(dirname(abs))
    const text = readTextSafe(abs, MAX_READ_BYTES)
    if (!text) continue
    const summary = extractSourceFileDocSummary(rel, text)
    if (summary) return summary
  }

  for (const dir of dirsToCheck) {
    for (const name of ['README.md', 'readme.md', 'README.mdx']) {
      const readmeAbs = join(dir, name)
      if (!existsSync(readmeAbs)) continue
      const text = readTextSafe(readmeAbs, MAX_READ_BYTES)
      const summary = text ? extractReadmeSummary(text) : null
      if (summary) return summary
    }
  }
  return null
}
