/**
 * doc-audit-helpers.mjs —— 规划文档审计的 Frontmatter 行号定位、占位检查与路径提取纯函数。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），供 doc-audit.mjs 调用以控制单文件体积。
 */

import { existsSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

import { parseDocFrontmatter } from '../../lib/doc-frontmatter.mjs'
import { PLACEHOLDER_TEXT_RE } from '../../lib/doc-substantive.mjs'
import { isInsideDir, posixPath, readTextSafe } from '../../lib/git.mjs'
import { stripMarkdownCodeSpans } from '../../lib/markdown-scan.mjs'

const ANGLE_PLACEHOLDER_RE = /<([^>\n]{1,60})>/g
export const PATH_PREFIX_RE = /^(?:src|lib|kit|scripts|tests?|spec|app|apps|packages|pkg|cmd|internal|docs|templates|references|\.github)\//

/** 在已拆行的文档头部 Frontmatter 中查找指定键的 1-based 行号。 */
export function findFmKeyLine(lines, fmEndIdx, key) {
  if (fmEndIdx < 0) return 1
  const re = new RegExp(`^${key}\\s*:`)
  for (let idx = 1; idx < fmEndIdx; idx += 1) {
    if (re.test(lines[idx])) return idx + 1
  }
  return 1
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

function isGenericOrJsxAngle(rawText, matchIdx, rawMatch, inner) {
  if (!inner || /@/.test(inner) || /^https?:\/\//i.test(inner)) return true
  if (matchIdx > 0 && /[A-Za-z0-9_:]/.test(rawText[matchIdx - 1])) return true
  if (rawMatch.endsWith('/>')) return true
  if (/^[A-Z][A-Za-z0-9_.]*(?:,\s*[A-Z][A-Za-z0-9_.?]*)*$/.test(inner)) return true
  if (/^(?:string|number|boolean|void|unknown|any|never|null|undefined|u8|u16|u32|u64|usize|i32|i64|f64|bool|char|str)(?:\s*[|,]\s*[A-Za-z0-9_.\s|]+)*$/.test(inner)) return true
  return false
}

const FILL_COMMENT_RE = /<!--\s*(?:project-forge:\s*)?fill/i

/** Frontmatter 机器/审计字段白名单：由工具写入，包含 SHA/摘要/数值比较，不走正文模板占位检查。 */
export const MACHINE_FRONTMATTER_KEYS = Object.freeze(new Set([
  'plan_critique',
  'critique_anchors',
  'critique_rounds',
  'critique_override',
  'critique_findings',
  'owner_changed_reason',
  'dropped_reason',
  'superseded_by',
  'supersedes',
]))

function isMathComparisonAngle(rawText, matchIdx, rawMatch, rawInner) {
  if (!rawInner) return false
  if (rawInner.startsWith('=')) return true
  if (rawText[matchIdx + rawMatch.length] === '=') return true
  if (/^\s+\d/.test(rawInner)) return true
  if (/^\d+(?:\.\d+)?(?:[A-Za-z%]+)?(?:\s+|$)/.test(rawInner) && /\s/.test(rawInner)) return true
  return false
}

/** 结构化校验 YAML Frontmatter 标量占位符：跳过机器/审计字段，仅对手写标量执行占位检测。 */
export function collectFrontmatterPlaceholderErrors(fmData, lines, fmEndIdx, errors) {
  if (!fmData || typeof fmData !== 'object') return
  for (const [k, v] of Object.entries(fmData)) {
    if (MACHINE_FRONTMATTER_KEYS.has(k)) continue
    if (typeof v === 'string') collectPlaceholderErrors(v, v, findFmKeyLine(lines, fmEndIdx, k), errors)
  }
}

/** 收集单行文本或 Frontmatter 字符串字段中的未清理占位符错误。 */
export function collectPlaceholderErrors(rawText, strippedText, lineNo, errors) {
  const nonCodeText = stripMarkdownCodeSpans(strippedText, { preserveBareAngle: true })
  if (PLACEHOLDER_TEXT_RE.test(nonCodeText) || FILL_COMMENT_RE.test(rawText)) {
    errors.push({
      code: 'UNRESOLVED_PLACEHOLDER',
      line: lineNo,
      message: `第 ${lineNo} 行包含未清理占位符文本`,
      fixHint: '请将「待补充/TBD/FIXME/fill」替换为真实结论、路径或可运行验证命令。',
    })
  }
  for (const am of nonCodeText.matchAll(ANGLE_PLACEHOLDER_RE)) {
    const rawInner = am[1]
    const inner = rawInner.trim()
    if (isMathComparisonAngle(nonCodeText, am.index ?? 0, am[0], rawInner)) continue
    if (isGenericOrJsxAngle(nonCodeText, am.index ?? 0, am[0], inner)) continue
    const looksPlaceholder = /[\u4e00-\u9fa5]|\||^(?:todo|tbd|path|file|cmd|slug|title|id|N|target|module|name|reason|owner|status|branch|spec|prd|placeholder|example|two-way\s*\|\s*one-way)$/i.test(inner)
      || /(?:^|[:：]\s*|-+\s+)<[^>]+>/.test(nonCodeText)
    if (looksPlaceholder) {
      errors.push({
        code: 'UNRESOLVED_ANGLE_PLACEHOLDER',
        line: lineNo,
        message: `第 ${lineNo} 行存在模板尖括号占位 <${inner}>`,
        fixHint: `请将 <${inner}> 替换为真实具体内容。`,
      })
    }
  }
}

/** 从剥除注释后的正文中提取候选仓库相对路径。 */
export function extractLinePathCandidates(strippedLine) {
  const cands = new Set()
  for (const bm of strippedLine.matchAll(/`([^`\n]+)`/g)) {
    const tok = bm[1].trim().replace(/\s*(?:\(\s*new\s*\)|（\s*new\s*）|\[\s*new\s*\]|新建|新增)\s*$/i, '').trim()
    if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.*{}-][A-Za-z0-9_.*{}/-]*$/.test(tok) && !tok.includes(' ')) {
      if (PATH_PREFIX_RE.test(tok) || /\.[a-z]{1,5}$/i.test(tok)) cands.add(tok)
    }
  }
  const withoutHttpRoutes = strippedLine.replace(/\b(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\/?[A-Za-z0-9_./:-]+/gi, ' ')
  for (const pm of withoutHttpRoutes.matchAll(/(?:^|[\s(（:：,])([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\/?)/g)) {
    const cand = pm[1].trim()
    if (PATH_PREFIX_RE.test(cand)) cands.add(cand)
  }
  return [...cands]
}

/** 判断同一行内的候选路径是否带有 `(new)` / `新建` 显式声明。 */
export function candHasNewAnnotation(strippedLine, rawCand) {
  const escCand = rawCand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const nearNewRe = new RegExp(
    `(?:新建|新增文件)\\s*[:：]?\\s*[\`"'“「]?[^\\s\`"'”」]*${escCand}(?![A-Za-z0-9_./-])`
    + `|(?<![A-Za-z0-9_./-])${escCand}[^\\n,;，；]{0,20}(?:\\(\\s*new\\s*\\)|（\\s*new\\s*）|\\[\\s*new\\s*\\]|新建|新增)`,
    'i',
  )
  return nearNewRe.test(strippedLine)
}

const TERMINAL_ARCHIVED_STATUSES = new Set(['implemented', 'done', 'archived'])

function probeArchivedPlanDoc(repoRoot, cleanRel) {
  const m = /^docs\/(prd|specs|todo)\/([^/]+\.md)$/.exec(String(cleanRel ?? ''))
  if (!m) return null
  const archRel = `docs/archive/${m[1]}/${m[2]}`
  const archAbs = join(repoRoot, archRel)
  if (!existsSync(archAbs)) return null
  const txt = readTextSafe(archAbs)
  if (txt === undefined) return null
  const st = String(parseDocFrontmatter(txt)?.data?.status ?? 'archived').trim().toLowerCase()
  return TERMINAL_ARCHIVED_STATUSES.has(st) ? archRel : null
}

/** 解析正文相对路径候选：对 `./` 与 `../` 先按文档目录解析并校验不出 `repoRoot`（支持活跃/归档双态）。 */
export function resolveDocBodyPathCandidate({ repoRoot, absDoc, rawCand, declaredNewFiles = new Set(), declaredNewDirs = new Set() }) {
  const cleanNoSlash = String(rawCand ?? '').replace(/\/+$/, '')
  const isDotRel = rawCand.startsWith('./') || rawCand.startsWith('../')
  if (!isDotRel) {
    const directExists = existsSync(join(repoRoot, cleanNoSlash)) || declaredNewFiles.has(cleanNoSlash) || declaredNewDirs.has(cleanNoSlash)
    const archivedAt = !directExists ? probeArchivedPlanDoc(repoRoot, cleanNoSlash) : null
    return {
      insideRepo: true,
      cleanRel: cleanNoSlash,
      parentRel: posixPath(dirname(cleanNoSlash)),
      exists: directExists || Boolean(archivedAt),
      ...(archivedAt ? { archivedAt } : {}),
    }
  }
  const docResolved = resolve(dirname(absDoc), cleanNoSlash)
  if (!isInsideDir(docResolved, repoRoot)) {
    return { insideRepo: false, cleanRel: cleanNoSlash, parentRel: null, exists: false }
  }
  const relFromRoot = posixPath(relative(repoRoot, docResolved)).replace(/^\.\//, '')
  const existsAtDoc = existsSync(docResolved) || declaredNewFiles.has(relFromRoot) || declaredNewDirs.has(relFromRoot)
  if (!existsAtDoc && rawCand.startsWith('./')) {
    const rootCand = cleanNoSlash.replace(/^\.\//, '')
    if (existsSync(join(repoRoot, rootCand)) || declaredNewFiles.has(rootCand) || declaredNewDirs.has(rootCand)) {
      return { insideRepo: true, cleanRel: rootCand, parentRel: posixPath(dirname(rootCand)), exists: true }
    }
  }
  const archivedAt = !existsAtDoc ? probeArchivedPlanDoc(repoRoot, relFromRoot) : null
  return {
    insideRepo: true,
    cleanRel: relFromRoot,
    parentRel: posixPath(dirname(relFromRoot)),
    exists: existsAtDoc || Boolean(archivedAt),
    ...(archivedAt ? { archivedAt } : {}),
  }
}
