#!/usr/bin/env node
/**
 * preflight-kernel-parity.mjs —— 共享内核单源去重、死符号零残留、`--slot` 零残留、
 * 零循环导入（SCC = 0）、产品层 800 行上限与跨模块重复导出拦截门禁。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { findSccs } from '../../kit/skills/lib/doc-graph.mjs'
import { ECOSYSTEM_DEFS } from '../../kit/skills/lib/ecosystem-registry.mjs'
import { countTextLines, isInsideDir, isMainModule } from '../../kit/skills/lib/git-core.mjs'
import { scanLines } from '../../kit/skills/lib/markdown-scan.mjs'
import { stripCodeCommentsLines } from '../../kit/skills/lib/static-gates-lexer.mjs'
import { DOC_MAX_LINE_CHARS, REF_MAX_BYTES, REFS_TOTAL_MAX_BYTES } from '../lib/protocol.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const DEFAULT_ROOT = resolve(HERE, '..', '..')

function walkMjs(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === '.git' || ent.name === 'node_modules' || ent.name === '.worktrees' || ent.name === '.agents') continue
    const full = join(dir, ent.name)
    if (ent.isDirectory()) walkMjs(full, out)
    else if (ent.isFile() && ent.name.endsWith('.mjs')) out.push(full)
  }
  return out
}

const SINGLE_SOURCE_DEFS = Object.freeze([
  { name: 'readTextSafe', re: /\bfunction\s+readTextSafe\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'importSafeRead', re: /\bfunction\s+importSafeRead\s*\(/, canonical: null },
  { name: 'isMacOsJunkPath', re: /\bfunction\s+isMacOsJunkPath\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'isMacMetadataName', re: /\bfunction\s+isMacMetadataName\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'isMacMetadataPath', re: /\bfunction\s+isMacMetadataPath\s*\(/, canonical: null },
  { name: 'isMacOsMetadata', re: /\bfunction\s+isMacOsMetadata(?:Path)?\s*\(/, canonical: null },
  { name: 'isInsideDir', re: /\bfunction\s+isInsideDir\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'stripHomedirLeaks', re: /\bfunction\s+stripHomedirLeaks\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'containsHomedirLeak', re: /\bfunction\s+containsHomedirLeak\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'parseSshConfigHostMap', re: /\bfunction\s+parseSshConfigHostMap\s*\(/, canonical: 'kit/skills/lib/platform-probe.mjs' },
  { name: 'lookupSshHost', re: /\bfunction\s+lookupSshHost\s*\(/, canonical: 'kit/skills/lib/platform-probe.mjs' },
  { name: 'countTextLines', re: /\bfunction\s+countTextLines\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'canonicalPath', re: /\bfunction\s+canonicalPath\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'samePath', re: /\bfunction\s+samePath\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'posixPath', re: /\bfunction\s+posixPath\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'isMainModule', re: /\bfunction\s+isMainModule\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'writeAtomic', re: /\bfunction\s+writeAtomic\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'VERIFY_EXIT', re: /\bconst\s+VERIFY_EXIT\s*=/, canonical: 'kit/skills/lib/exit-codes.mjs' },
  { name: 'LIKELY_DEFAULT_BRANCHES', re: /\bconst\s+LIKELY_DEFAULT_BRANCHES\s*=/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'summarizeSkillDescription', re: /\bfunction\s+summarizeSkillDescription\s*\(/, canonical: 'kit/skills/lib/skill-discovery.mjs' },
  { name: 'DEFAULT_KIT_SKILLS_DIR', re: /\bconst\s+DEFAULT_KIT_SKILLS_DIR\s*=/, canonical: 'kit/skills/lib/skill-discovery.mjs' },
  { name: 'parseRemoteUrlHost', re: /\bfunction\s+parseRemoteUrlHost\s*\(/, canonical: 'kit/skills/lib/platform-probe.mjs' },
  { name: 'githubRepoPath', re: /\bfunction\s+githubRepoPath\s*\(/, canonical: 'kit/skills/lib/platform-probe.mjs' },
  { name: 'NON_API_CLIENT_TIERS', re: /\bconst\s+NON_API_CLIENT_TIERS\s*=/, canonical: 'kit/skills/lib/github-client.mjs' },
  { name: 'PLACEHOLDER_TEXT_RE', re: /\bconst\s+PLACEHOLDER_TEXT_RE\s*=/, canonical: 'kit/skills/lib/doc-snapshot.mjs' },
  { name: 'parseArchRuleItem', re: /\bfunction\s+parseArchRuleItem\s*\(/, canonical: 'kit/skills/lib/profile.mjs' },
  { name: 'looksLikeCommentedCode', re: /\bfunction\s+looksLikeCommentedCode\s*\(/, canonical: 'kit/skills/lib/static-gates-lexer.mjs' },
  { name: 'extractCriteria', re: /\bfunction\s+extractCriteria\s*\(/, canonical: 'kit/skills/lib/criteria-lock.mjs' },
  { name: 'DECIDED_RE', re: /\bconst\s+DECIDED_RE\s*=/, canonical: 'kit/skills/lib/pending-decisions.mjs' },
  { name: 'AGENTS_MAX_BYTES', re: /\bconst\s+AGENTS_MAX_BYTES\s*=/, canonical: 'kit/skills/lib/tool-owned.mjs' },
  { name: 'registerHostingProvider', re: /\bfunction\s+registerHostingProvider\s*\(/, canonical: 'kit/skills/lib/platform-registry.mjs' },
  { name: 'resolveCommonGitDir', re: /\bfunction\s+resolveCommonGitDir\s*\(/, canonical: 'kit/skills/lib/git-index-fast.mjs' },
  { name: 'displayWidth', re: /\bfunction\s+displayWidth\s*\(/, canonical: 'kit/skills/lib/markdown-scan.mjs' },
  { name: 'compileScopePattern', re: /\bfunction\s+compileScopePattern\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'ensureGitInfoExcludeLines', re: /\bfunction\s+ensureGitInfoExcludeLines\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'resolveFlowStateRoot', re: /\bfunction\s+resolveFlowStateRoot\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'applyTargetPlaceholder', re: /\bfunction\s+applyTargetPlaceholder\s*\(/, canonical: 'kit/skills/lib/profile.mjs' },
  { name: 'readAgentsPrincipleLines', re: /\bfunction\s+readAgentsPrincipleLines\s*\(/, canonical: 'kit/skills/lib/profile.mjs' },
  // Slice 1 收口的 15 组具名非导出核心原语（含 writeAtomic 已登记于上方，统一防静默私拷贝回潮）
  { name: 'normRel', re: /\bfunction\s+normRel\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'normRelPath', re: /\bfunction\s+normRelPath\s*\(/, canonical: 'kit/skills/lib/feature-map-graph.mjs' },
  { name: 'uniqStrings', re: /\bfunction\s+uniqStrings\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'quoteCliArg', re: /\bfunction\s+quoteCliArg\s*\(/, canonical: 'kit/skills/lib/cli.mjs' },
  { name: 'parsePositiveInt', re: /\bfunction\s+parsePositiveInt\s*\(/, canonical: 'kit/skills/lib/cli.mjs' },
  { name: 'splitCsv', re: /\bfunction\s+splitCsv\s*\(/, canonical: 'kit/skills/lib/cli.mjs' },
  { name: 'emitOut', re: /\bfunction\s+emitOut\s*\(/, canonical: 'kit/skills/lib/cli.mjs' },
  { name: 'readUtf8FileSafe', re: /\bfunction\s+readUtf8FileSafe\s*\(/, canonical: null },
  { name: 'countLinesFast', re: /\bfunction\s+countLinesFast\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
  { name: 'balanceInlineBackticks', re: /\bfunction\s+balanceInlineBackticks\s*\(/, canonical: 'kit/skills/lib/markdown-scan.mjs' },
  { name: 'blockOf', re: /\bfunction\s+blockOf\s*\(/, canonical: 'kit/skills/lib/markdown-scan.mjs' },
  { name: 'normalizeStatus', re: /\bfunction\s+normalizeStatus\s*\(/, canonical: 'kit/skills/lib/doc-frontmatter.mjs' },
  { name: 'collectFlowFeatureIds', re: /\bfunction\s+collectFlowFeatureIds\s*\(/, canonical: 'kit/skills/lib/feature-map-graph.mjs' },
  { name: 'defaultSleep', re: /\bfunction\s+defaultSleep\s*\(/, canonical: 'kit/skills/lib/platform-http.mjs' },
  { name: 'isTextBuffer', re: /\bfunction\s+isTextBuffer\s*\(/, canonical: 'kit/skills/lib/git-core.mjs' },
])

const RETIRED_DEAD_EXPORTS = Object.freeze([
  'parentOf', 'emitMarker', 'hasMarkers', 'WORKTREES_STATE_RE', 'WORKTREES_STATE_REL',
  'readTextFile', 'normVersion', 'repoRelation', 'detectTaskEntries', 'scanWorkspaceRaw',
  'supportedLanguages', 'readFeatureMapDocHint', 'findTocDrift', 'splitJudgeable', 'templateVarNames',
  'renderCatalogHtml', 'NO_ARCHITECTURE_HTML_DECISION', 'syncArchitectureMap',
])
const RETIRED_DEAD_EXPORTS_RE = new RegExp(`\\bexport\\s+(?:async\\s+)?(?:function|const|let)\\s+(${RETIRED_DEAD_EXPORTS.join('|')})\\b`, 'g')
const SINGLE_SOURCE_PREFILTER_RE = new RegExp(`\\b(?:${SINGLE_SOURCE_DEFS.map((s) => s.name).join('|')}|isMacOsMetadataPath)\\b`)

const STANDARD_ENTRYPOINT_NAMES = new Set(['runCli', 'main'])
const STANDARD_HANDLER_RE = /^handle[A-Z]/

/**
 * 跨模块重复导出白名单（严禁新增任何重复导出定义；已全部收敛清零）。
 */
const DUPLICATE_EXPORT_ALLOWLIST = Object.freeze({})

const STATIC_REL_IMPORT_RE = /(?:^|[\n;])\s*(?:import|export)\s+(?:[^'"()]*?\s+from\s+)?['"](\.[^'"]+)['"]/g
const DYNAMIC_REL_IMPORT_RE = /\bimport\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g
const EXPORT_DEF_RE = /^\s*export\s+(?:async\s+)?(?:function|const|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm

export const MAX_REL_IMPORT_FANOUT = 34
export const PSEUDO_SPLIT_ALLOWLIST = Object.freeze(new Set([
  'kit/skills/dev-explore/scripts/repo-map-helpers.mjs',
  'kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs',
  'kit/skills/dev-flow/scripts/flow-start-helpers.mjs',
  'kit/skills/dev-govern/scripts/govern-state.mjs',
  'kit/skills/dev-plan/scripts/doc-audit-helpers.mjs',
  'kit/skills/dev-plan/scripts/doc-plan-ops.mjs',
  'kit/skills/dev-review/scripts/review-empirical-state.mjs',
  'kit/skills/lib/session-state.mjs',
  'kit/skills/lib/verify-state.mjs',
  'kit/skills/lib/workflow-helpers.mjs',
  'scripts/lib/compose-agents-helpers.mjs',
  'scripts/lib/review-helpers.mjs',
  'scripts/lib/update-ops.mjs',
]))

const DECLARATIVE_TABLE_MARKER_RE = /\b(?:Object\.freeze|defineCommandSpec|ERROR_CATALOG|BLOCK_CODE_TIERS|new\s+(?:Set|Map)\s*\(\s*\[)\b/
const CONTROL_FLOW_LINE_RE = /^\s*(?:if|else|for|while|switch|try|catch|finally|return|throw|class|async\s+function|function)\b/
const FUNC_DEF_RE = /\b(?:async\s+)?function\b|=>\s*\{/g

/**
 * 纯声明数据表（CommandSpec / ERROR_CATALOG / 只读冻结映射）800 行豁免判定（单源共享给 preflight-suite 与 fixtures）。
 * 普通业务逻辑文件或含大量函数定义/控制流的文件一律返回 false。
 */
export function isDeclarativeDataTableExempt(relPath, text) {
  const codeText = stripCodeCommentsLines(String(text ?? ''), 'mjs').join('\n')
  if (!DECLARATIVE_TABLE_MARKER_RE.test(codeText)) return false
  const funcDefs = (codeText.match(FUNC_DEF_RE) ?? []).length
  if (funcDefs > 12) return false
  const nonEmpty = codeText.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('import ') && !l.startsWith('export {'))
  if (nonEmpty.length < 40) return false
  const controlLines = nonEmpty.filter((l) => CONTROL_FLOW_LINE_RE.test(l)).length
  return (controlLines / nonEmpty.length) <= 0.12
}

function getRelImports(entry) {
  if (Array.isArray(entry?._relImports)) return entry._relImports
  const rel = String(entry?.rel ?? '')
  const codeText = String(entry?.codeText ?? '')
  const baseDir = dirname(rel)
  const list = []
  for (const re of [STATIC_REL_IMPORT_RE, DYNAMIC_REL_IMPORT_RE]) {
    re.lastIndex = 0
    let m
    while ((m = re.exec(codeText)) !== null) {
      const spec = m[1].trim()
      if (!spec.startsWith('.')) continue
      list.push({ spec, target: relative('.', resolve('.', baseDir, spec)).replace(/\\/g, '/') })
    }
  }
  if (entry && typeof entry === 'object' && Object.isExtensible(entry)) entry._relImports = list
  return list
}

/** 扫描 Plumbing（kit/skills/lib/）向 Porcelain（kit/skills/dev-<skill>/scripts/）的非法反向导入。 */
export function scanPlumbingToPorcelain(entries) {
  const violations = []
  for (const entry of entries) {
    const rel = String(entry?.rel ?? '')
    if (!rel.startsWith('kit/skills/lib/')) continue
    for (const { spec, target } of getRelImports(entry)) {
      if (/^kit\/skills\/dev-[^/]+\/scripts\//.test(target)) {
        violations.push({ from: rel, to: target, spec })
      }
    }
  }
  return violations
}

/** 扫描生产模块相对导入扇出上限，阻断巨型中枢文件继续膨胀。 */
export function scanImportFanout(entries, { maxFanout = MAX_REL_IMPORT_FANOUT } = {}) {
  const violations = []
  for (const entry of entries) {
    const targets = new Set()
    for (const { target } of getRelImports(entry)) targets.add(target)
    if (targets.size > maxFanout) {
      violations.push({ rel: entry.rel, fanout: targets.size, limit: maxFanout })
    }
  }
  return violations
}

/** 反 `-helpers`/`-ops`/`-state` 伪拆分棘轮：仅允许既有存量白名单，严禁新增伪拆分文件名。 */
export function scanPseudoSplitRatchet(entries, allowlist = PSEUDO_SPLIT_ALLOWLIST) {
  const violations = []
  for (const { rel } of entries) {
    if (/(?:-helpers|-ops|-state)\.mjs$/.test(rel) && !allowlist.has(rel)) {
      violations.push({ rel })
    }
  }
  return violations
}

/** 扫描 `kit/skills/lib/` 与 `scripts/lib/` 零生产调用方死库文件（防止零引用兼容聚合层再次随包发布）。 */
export function scanDeadProdLibModules(entries) {
  const fileSet = new Set(entries.map((e) => e.rel))
  const inDegree = new Map(entries.map((e) => [e.rel, 0]))
  for (const entry of entries) {
    const seen = new Set()
    for (const { target } of getRelImports(entry)) {
      if (target !== entry.rel && fileSet.has(target) && !seen.has(target)) {
        seen.add(target)
        inDegree.set(target, (inDegree.get(target) ?? 0) + 1)
      }
    }
  }
  return [...fileSet]
    .filter((rel) => (rel.startsWith('kit/skills/lib/') || rel.startsWith('scripts/lib/')) && (inDegree.get(rel) ?? 0) === 0)
    .sort()
}

/** 扫描产品层全部静态与动态相对导入，基于 Tarjan SCC 阻断任何循环导入。 */
export function scanCircularImports(entries) {
  const fileSet = new Set(entries.map((e) => e.rel))
  const edges = new Map(entries.map((e) => [e.rel, new Set()]))
  for (const entry of entries) {
    const set = edges.get(entry.rel)
    for (const { target } of getRelImports(entry)) {
      if (fileSet.has(target)) set.add(target)
    }
  }
  return findSccs([...fileSet].sort(), edges)
}

/** 扫描跨模块重复导出定义（排除 `export { ... } from ...` 重导出与标准入口）。 */
export function scanDuplicateExportDefs(entries, allowlist = DUPLICATE_EXPORT_ALLOWLIST) {
  const defs = new Map()
  for (const { rel, codeText } of entries) {
    EXPORT_DEF_RE.lastIndex = 0
    let m
    while ((m = EXPORT_DEF_RE.exec(codeText)) !== null) {
      const name = m[1]
      if (STANDARD_ENTRYPOINT_NAMES.has(name) || STANDARD_HANDLER_RE.test(name)) continue
      if (!defs.has(name)) defs.set(name, new Set())
      defs.get(name).add(rel)
    }
  }
  const violations = []
  for (const [name, fileSet] of [...defs.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (fileSet.size < 2) continue
    const files = [...fileSet].sort()
    const allowed = Array.isArray(allowlist[name]) ? [...allowlist[name]].sort() : null
    if (allowed && allowed.length === files.length && allowed.every((f, idx) => f === files[idx])) {
      continue
    }
    violations.push({ name, files })
  }
  return violations
}

const ECO_REGEX_SOURCE_CANONICAL = 'kit/skills/lib/ecosystem-registry.mjs'
const PURE_URL_LINE_RE = /^\s*(?:[-*]\s+)?(?:<)?https?:\/\/\S+(?:>)?\s*$/
const MD_TABLE_SEP_RE = /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*(?::?-{3,}:?\s*\|?)?\s*$/

const EXT_TO_ECO = new Map()
for (const def of ECOSYSTEM_DEFS) {
  for (const ext of def.exts ?? []) {
    const low = String(ext || '').toLowerCase().replace(/^\./, '')
    if (low && !EXT_TO_ECO.has(low)) EXT_TO_ECO.set(low, def.kind)
  }
}

/** 扫描 `scripts/` 与 `kit/skills/` 中散落的跨 `>= 3` 生态且含 `>= 6` 源码扩展名的硬编码多语言大正则。 */
export function scanMultiEcoRegexViolations(entries) {
  const violations = []
  const regexLitRe = /(?:^|[=(:,[!&|?;\s])\/((?:\\\/|\[(?:\\\]|[^\]])*\]|[^/\r\n])+)\/[gimsuyd]*/g
  for (const { rel, codeText } of entries) {
    if (rel === ECO_REGEX_SOURCE_CANONICAL || rel.startsWith('scripts/dev/')) continue
    const lines = String(codeText ?? '').split('\n')
    for (let idx = 0; idx < lines.length; idx += 1) {
      const line = lines[idx]
      if (!line.includes('/') || !line.includes('|')) continue
      regexLitRe.lastIndex = 0
      let m
      while ((m = regexLitRe.exec(line)) !== null) {
        const body = m[1]
        if (!body || body.length < 16 || !body.includes('|')) continue
        const tokens = body.match(/[a-z0-9]{1,6}/gi) ?? []
        const exts = new Set()
        const ecos = new Set()
        for (const t of tokens) {
          const low = t.toLowerCase()
          const eco = EXT_TO_ECO.get(low)
          if (eco) {
            exts.add(low)
            ecos.add(eco)
          }
        }
        if (exts.size >= 6 && ecos.size >= 3) {
          violations.push({
            rel,
            line: idx + 1,
            extCount: exts.size,
            ecoCount: ecos.size,
            ecos: [...ecos].sort(),
            sample: `/${body.slice(0, 72)}${body.length > 72 ? '...' : ''}/`,
          })
          break
        }
      }
    }
  }
  return violations
}

// 校验 references/*.md 单文件/总量字节预算，及 references/*.md 与 kit/skills/<name>/SKILL.md 单行长度上限（600 字符）。
export function scanDocBudgetViolations(root = DEFAULT_ROOT, {
  refMaxBytes = REF_MAX_BYTES,
  refsTotalMaxBytes = REFS_TOTAL_MAX_BYTES,
  maxLineChars = DOC_MAX_LINE_CHARS,
  readText = (p) => readFileSync(p, 'utf8').replace(/^\uFEFF/, ''),
} = {}) {
  const violations = []
  const refsDir = join(root, 'references')
  const docFiles = []
  let refsTotalBytes = 0

  if (existsSync(refsDir)) {
    for (const ent of readdirSync(refsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!ent.isFile() || !ent.name.endsWith('.md')) continue
      const abs = join(refsDir, ent.name)
      const relPath = `references/${ent.name}`
      const text = readText(abs)
      const bytes = Buffer.byteLength(text, 'utf8')
      refsTotalBytes += bytes
      if (bytes > refMaxBytes) {
        violations.push({ kind: 'ref-max-bytes', rel: relPath, bytes, limit: refMaxBytes })
      }
      docFiles.push({ rel: relPath, text })
    }
    if (refsTotalBytes > refsTotalMaxBytes) {
      violations.push({ kind: 'refs-total-bytes', rel: 'references/', bytes: refsTotalBytes, limit: refsTotalMaxBytes })
    }
  }

  const kitSkillsDir = join(root, 'kit', 'skills')
  if (existsSync(kitSkillsDir)) {
    for (const ent of readdirSync(kitSkillsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!ent.isDirectory()) continue
      const abs = join(kitSkillsDir, ent.name, 'SKILL.md')
      if (!existsSync(abs)) continue
      docFiles.push({ rel: `kit/skills/${ent.name}/SKILL.md`, text: readText(abs) })
    }
  }

  for (const { rel: relPath, text } of docFiles) {
    for (const info of scanLines(String(text ?? '').replace(/\r\n/g, '\n'))) {
      if (info.inFence) continue
      const line = info.raw
      if (line.length <= maxLineChars) continue
      if (PURE_URL_LINE_RE.test(line) || MD_TABLE_SEP_RE.test(line)) continue
      violations.push({ kind: 'doc-line-too-long', rel: relPath, line: info.index + 1, length: line.length, limit: maxLineChars })
    }
  }
  return { violations, refsTotalBytes, checkedDocs: docFiles.length }
}

export function runKernelParityChecks({ ROOT = DEFAULT_ROOT, rel, readText, walk, getCodeText, fail, note } = {}) {
  const relFn = rel ?? ((p) => p.slice(ROOT.length + 1).replace(/\\/g, '/'))
  const readFn = readText ?? ((p) => readFileSync(p, 'utf8').replace(/^\uFEFF/, ''))
  const walkMjsFn = typeof walk === 'function' ? (dir) => walk(dir, (f) => f.endsWith('.mjs')) : (dir) => walkMjs(dir)
  const codeTextFn = typeof getCodeText === 'function'
    ? (abs, text) => getCodeText(abs, text)
    : (_abs, text) => stripCodeCommentsLines(text, 'mjs').join('\n')
  const failures = []
  const failFn = fail ?? ((msg) => failures.push(msg))
  const noteFn = note ?? (() => {})

  const productFiles = [
    ...walkMjsFn(join(ROOT, 'kit', 'skills')),
    ...walkMjsFn(join(ROOT, 'scripts')).filter((f) => !relFn(f).startsWith('scripts/dev/')),
  ]
  const parsedEntries = []

  for (const abs of productFiles) {
    const fileRel = relFn(abs)
    const text = readFn(abs)
    const codeText = codeTextFn(abs, text)
    parsedEntries.push({ rel: fileRel, text, codeText })

    const lines = countTextLines(text)
    if (lines > 800 && !isDeclarativeDataTableExempt(fileRel, text)) {
      failFn(`内核对等：${fileRel} 有 ${lines} 行，超过产品脚本单文件 800 行上限`)
    }

    if (text.includes('--slot') && /(?:^|[\s'"`])--slot(?:[\s'"`=]|$)/.test(text)) {
      failFn(`内核对等：${fileRel} 仍残留废弃参数 --slot`)
    }

    if (SINGLE_SOURCE_PREFILTER_RE.test(text)) {
      for (const spec of SINGLE_SOURCE_DEFS) {
        if (spec.re.test(text) && fileRel !== spec.canonical) {
          failFn(`内核对等：${fileRel} 存在重复实现 ${spec.name}（唯一真源为 ${spec.canonical ?? '已移除'}）`)
        }
      }
    }

    RETIRED_DEAD_EXPORTS_RE.lastIndex = 0
    const seenDead = new Set()
    let dm
    while ((dm = RETIRED_DEAD_EXPORTS_RE.exec(text)) !== null) {
      if (seenDead.has(dm[1])) continue
      seenDead.add(dm[1])
      failFn(`内核对等：${fileRel} 仍导出已清理的零引用死符号 ${dm[1]}`)
    }
  }

  const sccs = scanCircularImports(parsedEntries)
  for (const scc of sccs) {
    failFn(`内核对等：检测到生产代码循环导入 SCC（${scc.length} 个文件）：${scc.join(' -> ')}`)
  }

  const p2pViolations = scanPlumbingToPorcelain(parsedEntries)
  for (const v of p2pViolations) {
    failFn(`内核对等：Plumbing -> Porcelain 反向导入违例：${v.from} -> ${v.to}`)
  }

  const fanoutViolations = scanImportFanout(parsedEntries)
  for (const v of fanoutViolations) {
    failFn(`内核对等：${v.rel} 相对导入扇出 ${v.fanout} 超过上限 ${v.limit}`)
  }

  const pseudoSplitViolations = scanPseudoSplitRatchet(parsedEntries)
  for (const v of pseudoSplitViolations) {
    failFn(`内核对等：禁止新增伪拆分文件 ${v.rel}（-helpers/-ops/-state 后缀受棘轮冻结）`)
  }

  const dupViolations = scanDuplicateExportDefs(parsedEntries)
  for (const v of dupViolations) {
    failFn(`内核对等：检测到未登记的跨模块重复导出定义 ${v.name}：${v.files.join(', ')}`)
  }

  const deadLibs = scanDeadProdLibModules(parsedEntries)
  for (const deadLib of deadLibs) {
    failFn(`内核对等：检测到零生产调用方库模块 ${deadLib}（仅限测试用的聚合出口须迁入 scripts/dev/，禁止随包分发）`)
  }

  const multiEcoRegexes = scanMultiEcoRegexViolations(parsedEntries)
  for (const v of multiEcoRegexes) {
    failFn(`内核对等：${v.rel}:${v.line} 存在硬编码跨生态多语言大正则（${v.ecoCount} 生态 / ${v.extCount} 扩展名：${v.sample}），请统一消费 ${ECO_REGEX_SOURCE_CANONICAL}`)
  }

  const docBudget = scanDocBudgetViolations(ROOT, { readText: readFn })
  for (const v of docBudget.violations) {
    if (v.kind === 'ref-max-bytes') {
      failFn(`内核对等：${v.rel} 体积 ${v.bytes}B 超过单份参考文档上限 ${v.limit}B`)
    } else if (v.kind === 'refs-total-bytes') {
      failFn(`内核对等：references/*.md 总体积 ${v.bytes}B 超过总上限 ${v.limit}B`)
    } else if (v.kind === 'doc-line-too-long') {
      failFn(`内核对等：${v.rel}:${v.line} 单行 ${v.length} 字符超过上限 ${v.limit} 字符，请拆行精简`)
    }
  }

  const sample800 = `${Array.from({ length: 800 }, (_, i) => `const l${i} = ${i}`).join('\n')}\n`
  if (countTextLines(sample800) !== 800) {
    failFn(`内核对等：countTextLines 对 800 行末尾换行文本返回 ${countTextLines(sample800)}（预期 800）`)
  }
  const editGateRel = join(ROOT, 'kit', 'skills', 'dev-edit', 'scripts', 'edit-gate.mjs')
  if (existsSync(editGateRel) && !readFn(editGateRel).includes('countTextLines')) {
    failFn('内核对等：edit-gate.mjs 未复用 static-gates.mjs 的 countTextLines')
  }

  if (isInsideDir('/tmp/repo2', '/tmp/repo') || !isInsideDir('/tmp/repo/sub', '/tmp/repo')) {
    failFn('内核对等：isInsideDir 路径分隔符前缀边界判定失效（/tmp/repo2 与 /tmp/repo 混淆）')
  }

  noteFn(`内核对等：${productFiles.length} 个产品脚本通过 ${SINGLE_SOURCE_DEFS.length} 项单源、SCC=0 零循环导入、<=800 行上限与跨模块去重门禁`)
  return { ok: failures.length === 0, checked: productFiles.length, sccCount: sccs.length, failures }
}

if (isMainModule(import.meta.url, process.argv[1])) {
  const notes = []
  const res = runKernelParityChecks({ note: (m) => notes.push(m) })
  for (const n of notes) process.stdout.write(`  ${n}\n`)
  if (!res.ok) {
    for (const f of res.failures) process.stderr.write(`FAIL  ${f}\n`)
    process.exit(1)
  }
  process.stdout.write('preflight-kernel-parity: PASS\n')
  process.exit(0)
}
