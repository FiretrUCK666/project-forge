/**
 * path-intent.mjs —— 有界路径与语义意图解析内核（<= 350 行）。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块与叶子模块 `./ecosystem-registry.mjs`、`./git-core.mjs`）：
 * 1. `stripNegatedClauses(text)`：中英文否定语境剥离，遇转折词立即终止，根治否定句误升 Case 4/5；
 * 2. `isUriWithScheme(token)`：RFC 3986 URI scheme 判定，严格排除 Windows 单字母盘符与 `file.ext:line`；
 * 3. `resolveRepoPathWithMonorepoFallback`：工作区子包相对路径回退解析；
 * 4. `buildImplicitNewDirClosure`：从 `(new)` 声明路径推导合法仓内祖先目录集合，拦截路径穿越；
 * 5. `isPureDocPath`：纯文档文件与纯文档目录统一判定。
 */

import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { CODE_EXT_RE, CONFIG_DATA_EXT_RE, PURE_DOC_EXT_RE, UI_FILE_EXT_RE } from './ecosystem-registry.mjs'
import { isInsideDir, posixPath } from './git-core.mjs'

const CLAUSE_SPLIT_RE = /([,，;；.。!！?？\n]|但(?:是)?|不过|然而|而是|却|\b(?:but|however|yet|although|though|instead|except)\b)/i
const ZH_NEGATION_RE = /(?:不(?:再)?(?:改|修改|变动|动|涉及|影响|破坏|改变|新增|添加|增加|需要|含|包含|碰|冲突|打破|推翻|违背|弱化|跳过|放宽|绕过|削弱|迁移)|无(?:需|须|外部|契约|接口|架构|破坏)|非(?:破坏|契约|跨模块)|未(?:改|修改|涉及|触及|改变|弱化|跳过)|免(?:改|动))/
const EN_NEGATION_RE = /\b(?:without\s+(?:changing|modifying|touching|breaking|altering|updating|affecting|adding|weakening|skipping|bypassing|relaxing)|no\s+(?:external\s+|api\s+|schema\s+|breaking\s+|contract\s+|code\s+|tdd\s+)*(?:change|changes|modification|modifications|conflict|conflicts|impact|breaking)|not\s+(?:changing|modifying|touching|breaking|affecting|conflicting|weakening|skipping|bypassing)|(?:do|does|did|will|should)\s+not\s+(?:change|modify|touch|break|affect|conflict|alter|weaken|skip|bypass|relax)|(?:don't|doesn't|didn't|won't)\s+(?:change|modify|touch|break|affect|conflict|alter|weaken|skip|bypass|relax)|never\s+(?:change|modify|touch|break|weaken|skip|bypass))\b/i

/**
 * 预处理中英文否定语境：将否定触发词之后直至标点或转折词（但/然而/however/but 等）的子句剥离，
 * 保留转折后的真实正向需求，避免「不改外部契约」误触发 Case 4/5。
 */
export function stripNegatedClauses(text) {
  const src = String(text ?? '')
  if (!src) return ''
  const parts = src.split(CLAUSE_SPLIT_RE)
  const out = []
  for (let i = 0; i < parts.length; i += 1) {
    const seg = parts[i]
    if (!seg) continue
    if (i % 2 === 1) {
      out.push(seg)
      continue
    }
    let cleaned = seg
    const zhM = ZH_NEGATION_RE.exec(cleaned)
    if (zhM) cleaned = cleaned.slice(0, zhM.index)
    const enM = EN_NEGATION_RE.exec(cleaned)
    if (enM) cleaned = cleaned.slice(0, enM.index)
    out.push(cleaned)
  }
  return out.join('').replace(/[ \t]{2,}/g, ' ').trim()
}

const WIN_DRIVE_PATH_RE = /^[a-zA-Z]:[\\/]/
const RFC3986_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]+:/
const FILE_LINE_ANCHOR_RE = /\.[a-z0-9]{1,8}:\d+(?:-\d+)?$/i

/**
 * 依据 RFC 3986 判断 token 是否为带 scheme 的 URI（`classpath:`、`jar:`、`urn:`、`http:`、`file:`、`vscode:` 等）。
 * 严格排除单字母 Windows 盘符路径（`C:\...`、`D:/...`）及带行号后缀的文件路径（`doc-audit.mjs:156-170`）。
 */
export function isUriWithScheme(token) {
  const s = String(token ?? '').trim()
  if (!s) return false
  if (WIN_DRIVE_PATH_RE.test(s)) return false
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s)) return true
  if (/^classpath\*:/i.test(s)) return true
  if (FILE_LINE_ANCHOR_RE.test(s)) return false
  return RFC3986_SCHEME_RE.test(s)
}

function isUnsafeRepoRel(norm) {
  if (!norm || norm.startsWith('/') || WIN_DRIVE_PATH_RE.test(norm)) return true
  const segs = norm.split('/').filter(Boolean)
  return segs.includes('..')
}

/**
 * 仓库路径解析（支持 monorepo 子包根回退）：
 * 先校验仓库根相对路径，未命中时按 `packageRoots` 顺序回退解析并严守 `isInsideDir` 边界。
 */
export function resolveRepoPathWithMonorepoFallback(repoRoot, rawPath, { packageRoots = [] } = {}) {
  const clean = posixPath(String(rawPath ?? '')).trim().replace(/^\.\//, '').replace(/\/+$/, '')
  if (!repoRoot || isUnsafeRepoRel(clean)) {
    return { exists: false, resolvedRel: clean, viaPackageRoot: null }
  }
  const rootAbs = resolve(repoRoot, clean)
  if (isInsideDir(rootAbs, repoRoot) && existsSync(rootAbs)) {
    return { exists: true, resolvedRel: clean, viaPackageRoot: null }
  }
  for (const rawPkg of Array.isArray(packageRoots) ? packageRoots : []) {
    const pkgRoot = posixPath(String(rawPkg ?? '')).trim().replace(/^\.\//, '').replace(/^\/+|\/+$/g, '')
    if (!pkgRoot || pkgRoot === '.' || isUnsafeRepoRel(pkgRoot)) continue
    const candidateRel = `${pkgRoot}/${clean}`
    const candAbs = resolve(repoRoot, candidateRel)
    if (isInsideDir(candAbs, repoRoot) && existsSync(candAbs)) {
      return { exists: true, resolvedRel: candidateRel, viaPackageRoot: pkgRoot }
    }
  }
  return { exists: false, resolvedRel: clean, viaPackageRoot: null }
}

/**
 * 从文档内全部 `(new)` 声明路径推导合法仓内相对祖先目录闭包。
 * 严格拒绝含 `..` 路径穿越、绝对路径或 Windows 盘符的非法声明。
 */
export function buildImplicitNewDirClosure(declaredNewPaths) {
  const dirs = new Set()
  for (const raw of declaredNewPaths ?? []) {
    const s = posixPath(String(raw ?? '')).trim()
    if (!s || s.startsWith('/') || WIN_DRIVE_PATH_RE.test(s)) continue
    const isDirDecl = s.endsWith('/')
    const clean = s.replace(/^\.\//, '').replace(/\/+$/, '')
    if (!clean) continue
    const segs = clean.split('/').filter(Boolean)
    if (segs.length === 0 || segs.includes('..') || segs.includes('.')) continue
    const limit = isDirDecl ? segs.length : segs.length - 1
    for (let i = 1; i <= limit; i += 1) {
      dirs.add(segs.slice(0, i).join('/'))
    }
  }
  return dirs
}

const PURE_DOC_NAME_RE = /(?:^|\/)(?:README|CONTRIBUTING|CHANGELOG|LICENSE|COPYING|NOTICE|AUTHORS|SECURITY|CODE_OF_CONDUCT)(?:\.[A-Za-z0-9_-]+)?$/i
const NON_DOC_AREA_RE = /^(?:\.[^/]+|templates|kit)(?:\/|$)/i
const PURE_DOC_DIR_RE = /^(?:docs|doc|documentation|references)(?:\/|$)/i

/**
 * 判断单个仓库相对路径（文件或目录）是否属于纯文档资产。
 * 排除 `.github/`、`.agents/`、`templates/`、`kit/`、`AGENTS.md`、`SKILL.md` 及代码/脚本/配置文件；
 * 放行纯文档文件与纯文档目录（如 `docs/todo`、`docs/specs`）。
 */
export function isPureDocPath(filePath) {
  const norm = posixPath(String(filePath ?? '')).trim().replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+$/, '')
  if (!norm || NON_DOC_AREA_RE.test(norm)) return false
  if (norm === 'SKILL.md' || norm === 'AGENTS.md' || norm.endsWith('/SKILL.md') || norm.endsWith('/AGENTS.md')) {
    return false
  }
  if (PURE_DOC_EXT_RE.test(norm)) return true
  if (PURE_DOC_NAME_RE.test(norm) && !CODE_EXT_RE.test(norm) && !CONFIG_DATA_EXT_RE.test(norm)) {
    return true
  }
  if (PURE_DOC_DIR_RE.test(norm)) {
    const base = norm.slice(norm.lastIndexOf('/') + 1)
    if (!base.includes('.')) return true
    if (CODE_EXT_RE.test(norm) || CONFIG_DATA_EXT_RE.test(norm) || UI_FILE_EXT_RE.test(norm)) return false
  }
  return false
}

/** 校验某个新建相对路径的父目录是否已有磁盘落点或位于隐式新建父目录闭包内。 */
export function newPathParentAvailable(repoRoot, targetRel, declaredNewDirs, implicitClosure) {
  const clean = posixPath(String(targetRel ?? '')).trim().replace(/^\.\//, '').replace(/\/+$/, '')
  if (!clean || isUnsafeRepoRel(clean)) return false
  const parentRel = posixPath(dirname(clean))
  if (parentRel === '.' || parentRel === '') return true
  if (declaredNewDirs?.has(parentRel) || implicitClosure?.has(parentRel)) return true
  const parentAbs = resolve(repoRoot, parentRel)
  return isInsideDir(parentAbs, repoRoot) && existsSync(parentAbs)
}

const SAFE_ENV_TEMPLATE_RE = /^\.env\.(?:example|sample|template)$/i
const SENSITIVE_CREDENTIAL_BASE_RE = /^(?:\.env(?:\..+)?|\.pypirc|\.netrc|id_(?:rsa|ed25519|ecdsa))$|\.(?:pem|key|p12|pfx|keystore)$/i

/** 判定相对路径是否指向敏感凭据或环境变量文件（仅放行 `.env.example`/`.env.sample`/`.env.template`）。 */
export function isSensitiveCredentialPath(relPath) {
  const norm = posixPath(String(relPath ?? '')).trim().replace(/^\.\//, '').replace(/^\/+/, '')
  if (!norm) return false
  const base = norm.slice(norm.lastIndexOf('/') + 1)
  if (!base || SAFE_ENV_TEMPLATE_RE.test(base)) return false
  return SENSITIVE_CREDENTIAL_BASE_RE.test(base)
}
