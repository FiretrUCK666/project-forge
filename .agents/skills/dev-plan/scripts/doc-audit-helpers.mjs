/**
 * doc-audit-helpers.mjs —— 规划文档审计的 Frontmatter 行号定位、占位检查与路径提取纯函数。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），供 doc-audit.mjs 调用以控制单文件体积。
 */

import { existsSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

import { extractFrontmatterIssueInt, parseDocFrontmatter } from '../../lib/doc-frontmatter.mjs'
export { extractFrontmatterIssueInt }
import { PLACEHOLDER_TEXT_RE } from '../../lib/doc-snapshot.mjs'
import { isInsideDir, posixPath, readTextSafe } from '../../lib/git.mjs'
import { TERMINAL_DOC_STATUSES } from '../../lib/ledger.mjs'
import { stripMarkdownCodeSpans } from '../../lib/markdown-scan.mjs'
import {
  buildImplicitNewDirClosure, isUriWithScheme, newPathParentAvailable, resolveRepoPathWithMonorepoFallback,
} from '../../lib/path-intent.mjs'
import { formatSkillCliCommand } from '../../lib/runtime-cmd.mjs'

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

const ZERO_COUNT_PLACEHOLDER_RE = /(?:(?:0|零|无|没有)\s*(?:处|个|条|项)?\s*(?:剩余|遗留|未决|未清理)?\s*(?:待补齐|待补充|待填写|待核实|\bTBD\b|\bFIXME\b)|\b(?:0|zero|no(?:\s+remaining|\s+open|\s+unresolved)?)\s+(?:TBD|FIXME)s?\b|\|\s*(?:\b(?:TBD|FIXME)\b|待补齐|待补充|待填写|待核实)(?:\s*[/／、,]\s*(?:\b(?:TBD|FIXME)\b|待补齐|待补充|待填写|待核实))*\s*\|\s*(?:0(?![.\d])|零|无)\s*(?:处|个|条|项)?\s*(?=\|)|(?:\b(?:TBD|FIXME)\b|待补齐|待补充|待填写|待核实)\s*(?:[:：=]\s*|为\s*|共计?\s*)?\s*0(?![.\d])(?:\s*(?:处|个|条|项))?)/gi
const AUDIT_STAT_PLACEHOLDER_RE = /(?:(?:统计|核验|排查|扫描|检查|清零|汇总|计数|audit|scan|check|count)\s*\b(?:TBD|FIXME)\b|\b(?:TBD|FIXME)\b\s*(?:统计|核验|排查|扫描|检查|数量|计数|占比|清零|汇总|count|audit|check|scan))(?!\s*[:：]\s*(?!0(?![.\d])|零|无|没有|zero|none)\S)/gi

/** 收集单行文本或 Frontmatter 字符串字段中的未清理占位符错误（排除零计数/统计语境并输出精确命中词）。 */
export function collectPlaceholderErrors(rawText, strippedText, lineNo, errors) {
  const nonCodeText = stripMarkdownCodeSpans(strippedText, { preserveBareAngle: true })
  const effectiveText = nonCodeText.replace(ZERO_COUNT_PLACEHOLDER_RE, ' ').replace(AUDIT_STAT_PLACEHOLDER_RE, ' ')
  const phMatch = PLACEHOLDER_TEXT_RE.exec(effectiveText)
  const fillMatch = phMatch ? null : FILL_COMMENT_RE.exec(rawText)
  if (phMatch || fillMatch) {
    const trigger = (phMatch?.[0] ?? fillMatch?.[0] ?? 'placeholder').trim()
    errors.push({
      code: 'UNRESOLVED_PLACEHOLDER',
      line: lineNo,
      trigger,
      message: `第 ${lineNo} 行包含未清理占位符文本「${trigger}」`,
      fixHint: `请将第 ${lineNo} 行的「${trigger}」替换为真实结论、路径或可运行验证命令（统计语境请写明「0 处 ${trigger}」或用反引号包裹规则名）。`,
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
        trigger: `<${inner}>`,
        message: `第 ${lineNo} 行存在模板尖括号占位 <${inner}>`,
        fixHint: `请将第 ${lineNo} 行的 <${inner}> 替换为真实具体内容（如代码示例或命令行占位请用反引号包裹）。`,
      })
    }
  }
}

/** 从剥除注释后的正文中提取候选仓库相对路径（自动跳过 RFC 3986 URI）。 */
export function extractLinePathCandidates(strippedLine) {
  const cands = new Set()
  for (const bm of strippedLine.matchAll(/`([^`\n]+)`/g)) {
    const tok = bm[1].trim().replace(/\s*(?:\(\s*new\s*\)|（\s*new\s*）|\[\s*new\s*\]|新建|新增)\s*$/i, '').trim()
    if (isUriWithScheme(tok)) continue
    if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.*{}-][A-Za-z0-9_.*{}/-]*$/.test(tok) && !tok.includes(' ')) {
      if (PATH_PREFIX_RE.test(tok) || /\.[a-z]{1,5}$/i.test(tok)) cands.add(tok)
    }
  }
  const withoutUris = strippedLine
    .replace(/\b(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\/?[A-Za-z0-9_./:-]+/gi, ' ')
    .replace(/[A-Za-z][A-Za-z0-9+.-]+\*?:[^\s`'"()[\]<>，。；,]+/g, (tok) => (isUriWithScheme(tok) ? ' ' : tok))
  for (const pm of withoutUris.matchAll(/(?:^|[\s(（:：,])([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\/?)/g)) {
    const cand = pm[1].trim()
    if (isUriWithScheme(cand)) continue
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

function probeArchivedPlanDoc(repoRoot, cleanRel) {
  const m = /^docs\/(prd|specs|todo)\/([^/]+\.md)$/.exec(String(cleanRel ?? ''))
  if (!m) return null
  const archRel = `docs/archive/${m[1]}/${m[2]}`
  const archAbs = join(repoRoot, archRel)
  if (!existsSync(archAbs)) return null
  const txt = readTextSafe(archAbs)
  if (txt === undefined) return null
  const st = String(parseDocFrontmatter(txt)?.data?.status ?? 'archived').trim().toLowerCase()
  return TERMINAL_DOC_STATUSES.has(st) ? archRel : null
}

/** 解析正文相对路径候选：支持 `./`/`../`、monorepo 子包回退及活跃/归档双态，严守 `repoRoot` 边界。 */
export function resolveDocBodyPathCandidate({
  repoRoot, absDoc, rawCand, declaredNewFiles = new Set(), declaredNewDirs = new Set(), packageRoots = [],
}) {
  const cleanNoSlash = String(rawCand ?? '').replace(/\/+$/, '')
  const isDotRel = rawCand.startsWith('./') || rawCand.startsWith('../')
  if (!isDotRel) {
    let directExists = existsSync(join(repoRoot, cleanNoSlash)) || declaredNewFiles.has(cleanNoSlash) || declaredNewDirs.has(cleanNoSlash)
    if (!directExists && Array.isArray(packageRoots) && packageRoots.length > 0) {
      const mono = resolveRepoPathWithMonorepoFallback(repoRoot, cleanNoSlash, { packageRoots })
      if (mono.exists) directExists = true
    }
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
  let existsAtDoc = existsSync(docResolved) || declaredNewFiles.has(relFromRoot) || declaredNewDirs.has(relFromRoot)
  if (!existsAtDoc && rawCand.startsWith('./')) {
    const rootCand = cleanNoSlash.replace(/^\.\//, '')
    if (existsSync(join(repoRoot, rootCand)) || declaredNewFiles.has(rootCand) || declaredNewDirs.has(rootCand)) {
      return { insideRepo: true, cleanRel: rootCand, parentRel: posixPath(dirname(rootCand)), exists: true }
    }
    if (Array.isArray(packageRoots) && packageRoots.length > 0) {
      const mono = resolveRepoPathWithMonorepoFallback(repoRoot, rootCand, { packageRoots })
      if (mono.exists) return { insideRepo: true, cleanRel: mono.resolvedRel, parentRel: posixPath(dirname(mono.resolvedRel)), exists: true }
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

const CONVENTION_DOC_DIRS = new Set([
  'docs/prd', 'docs/specs', 'docs/todo', 'docs/archive', 'docs/archive/prd', 'docs/archive/specs', 'docs/archive/todo',
])

/** 两遍校验规划文档正文中的 `(new)` 新建路径与引用路径（含隐式父目录闭包、URI 豁免与 monorepo 回退）。 */
export function auditDocBodyPaths({ repoRoot, absDoc, relDoc, bodyLines, packageRoots = [], errors, warnings }) {
  const declaredNewDirs = new Set()
  const declaredNewFiles = new Set()
  const pendingNewEntries = []
  const validNewPathsForClosure = []
  const docsFolderExists = existsSync(join(repoRoot, 'docs'))

  for (const item of bodyLines) {
    if (item.skipPathCheck) continue
    for (const rawCand of extractLinePathCandidates(item.pathScanLine)) {
      if (isUriWithScheme(rawCand) || /[*?{}<>]/.test(rawCand)) continue
      if (!candHasNewAnnotation(item.pathScanLine, rawCand)) continue
      const resolved = resolveDocBodyPathCandidate({ repoRoot, absDoc, rawCand, declaredNewFiles, declaredNewDirs, packageRoots })
      if (!resolved.cleanRel || resolved.cleanRel === relDoc) continue
      pendingNewEntries.push({ item, rawCand, resolved })
      if (resolved.insideRepo && !rawCand.includes('..')) {
        const targetForClosure = rawCand.endsWith('/') ? `${resolved.cleanRel}/` : resolved.cleanRel
        validNewPathsForClosure.push(targetForClosure)
      }
    }
  }

  const implicitClosure = buildImplicitNewDirClosure(validNewPathsForClosure)
  for (const d of implicitClosure) declaredNewDirs.add(d)

  for (const { item, rawCand, resolved } of pendingNewEntries) {
    if (!resolved.insideRepo) {
      errors.push({
        code: 'NEW_PATH_MISSING_PARENT',
        line: item.lineNo,
        path: resolved.cleanRel,
        message: `第 ${item.lineNo} 行标注新建路径 "${resolved.cleanRel}" 超出仓库根目录范围`,
        fixHint: '请使用仓库内部合法相对路径。',
      })
      continue
    }
    let targetRel = resolved.cleanRel
    let parentRel = resolved.parentRel
    let parentExists = newPathParentAvailable(repoRoot, targetRel, declaredNewDirs, implicitClosure)
    if (!parentExists && rawCand.startsWith('./')) {
      const rootCand = rawCand.replace(/^\.\//, '').replace(/\/+$/, '')
      if (newPathParentAvailable(repoRoot, rootCand, declaredNewDirs, implicitClosure)) {
        targetRel = rootCand
        parentRel = posixPath(dirname(rootCand))
        parentExists = true
      }
    }
    if (parentExists) {
      if (rawCand.endsWith('/')) declaredNewDirs.add(targetRel)
      declaredNewFiles.add(targetRel)
    } else {
      errors.push({
        code: 'NEW_PATH_MISSING_PARENT',
        line: item.lineNo,
        path: targetRel,
        message: `第 ${item.lineNo} 行标注新建路径 "${targetRel}"，但其父目录 "${parentRel}" 不存在`,
        fixHint: `请核实父目录 ${parentRel} 真实存在（或先声明上级新建目录并补充真实基础路径）。`,
      })
    }
  }

  for (const item of bodyLines) {
    if (item.skipPathCheck) continue
    for (const rawCand of extractLinePathCandidates(item.pathScanLine)) {
      if (isUriWithScheme(rawCand) || /[*?{}<>]/.test(rawCand)) continue
      if (rawCand.startsWith('docs/archive/') && /归档|archive/i.test(item.rawLine)) continue
      if (candHasNewAnnotation(item.pathScanLine, rawCand)) continue
      const resolved = resolveDocBodyPathCandidate({ repoRoot, absDoc, rawCand, declaredNewFiles, declaredNewDirs, packageRoots })
      if (!resolved.cleanRel || resolved.cleanRel === relDoc) continue
      if (resolved.insideRepo && docsFolderExists && CONVENTION_DOC_DIRS.has(resolved.cleanRel)) continue
      if (resolved.archivedAt) {
        warnings.push({
          code: 'WARN_ARCHIVED_LIFECYCLE_PATH',
          line: item.lineNo,
          path: resolved.cleanRel,
          archivedAt: resolved.archivedAt,
          message: `第 ${item.lineNo} 行引用的 "${resolved.cleanRel}" 已随生命周期归档至 "${resolved.archivedAt}"`,
        })
        continue
      }
      if (!resolved.insideRepo || !resolved.exists) {
        errors.push({
          code: 'HALLUCINATED_PATH',
          line: item.lineNo,
          path: resolved.cleanRel,
          trigger: resolved.cleanRel,
          message: `第 ${item.lineNo} 行引用了仓库中不存在的路径 "${resolved.cleanRel}"（疑似未核实编造路径）`,
          fixHint: `先核对真实路径；若确实为本任务拟新建文件，请写成 \`${resolved.cleanRel} (new)\` 并保证父目录存在。`,
          fixCmd: formatSkillCliCommand(repoRoot, 'locate', `--file "${resolved.cleanRel}"`, { quoteScript: false }),
        })
      }
    }
  }
}
