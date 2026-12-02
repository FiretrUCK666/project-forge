/**
 * state-paths.mjs —— 仓外 2 域状态存储（`<gitCommonDir>/project-forge/{state,telemetry}/`）单一路径原语。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），零循环导入；
 * 向后兼容读取历史 `<gitCommonDir>/project-forge-{flow,govern,verify,iterate}/` 与 `.worktrees/.state/`，
 * 绝不无条件回退 `os.tmpdir()`（防止后台代理沙箱挂起与跨仓污染）。
 */

import { existsSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

import { formatClickableFileUri } from './cli-envelope.mjs'
import { canonicalPath, posixPath, readJsonSafe, resolveFlowStateRoot, sha256Text } from './git-core.mjs'
import { resolveCommonGitDir } from './git-fast.mjs'

export const STATE_DOMAINS = Object.freeze(['state', 'telemetry'])

/** 解析仓库唯一仓外根路径：Git 仓用 `<gitCommonDir>/project-forge`，非 Git 仓用 `<mainRoot>/.worktrees/.state`。 */
export function resolveProjectForgeRoot(mainRoot = process.cwd(), { gitDir = null, isGit = null } = {}) {
  const root = canonicalPath(resolve(String(mainRoot || process.cwd())))
  if (isGit === false) return join(root, '.worktrees', '.state')
  const commonDir = gitDir ? resolve(String(gitDir)) : resolveCommonGitDir(root)
  if (commonDir) return join(commonDir, 'project-forge')
  return join(root, '.worktrees', '.state')
}

/** 解析 2 域之一（`state` 运行态 或 `telemetry` 遥测态）目录路径。 */
export function resolveStateDomainDir(mainRoot = process.cwd(), domain = 'state', opts = {}) {
  const cleanDomain = domain === 'telemetry' ? 'telemetry' : 'state'
  return join(resolveProjectForgeRoot(mainRoot, opts), cleanDomain)
}

/** 仓外人工执行授权凭证（`authGrant`）落盘路径（state 域 auth-grants.json）。 */
export function resolveAuthGrantStorePath(mainRoot = process.cwd(), opts = {}) {
  return join(resolveStateDomainDir(mainRoot, 'state', opts), 'auth-grants.json')
}

/** 仓外锁目录统一路径（`state/locks`）。 */
export function resolveStateLocksDir(mainRoot = process.cwd(), opts = {}) {
  return join(resolveStateDomainDir(mainRoot, 'state', opts), 'locks')
}

/** 解析 2 域新路径与旧四域/工作树回退路径；读路径优先新域并兼容回退旧域。 */
export function resolveStatePathWithLegacy(mainRoot, filename, {
  domain = 'state',
  legacySubdir = 'project-forge-flow',
  worktreeStateRel = null,
  gitDir = null,
  isGit = null,
} = {}) {
  const root = resolve(String(mainRoot || process.cwd()))
  const primary = join(resolveStateDomainDir(root, domain, { gitDir, isGit }), filename)
  const commonDir = isGit === false ? null : (gitDir ? resolve(String(gitDir)) : resolveCommonGitDir(root))
  const legacyCandidates = []
  if (commonDir && legacySubdir) legacyCandidates.push(join(commonDir, legacySubdir, filename))
  if (worktreeStateRel) legacyCandidates.push(join(root, '.worktrees', '.state', worktreeStateRel))
  else legacyCandidates.push(join(root, '.worktrees', '.state', filename))
  const uniqueLegacy = [...new Set(legacyCandidates)].filter((p) => p !== primary)
  const existing = existsSync(primary) ? primary : (uniqueLegacy.find((p) => existsSync(p)) ?? primary)
  return {
    domain: domain === 'telemetry' ? 'telemetry' : 'state',
    primary,
    legacy: uniqueLegacy,
    active: existing,
    primaryPosix: posixPath(primary),
  }
}

/** 统一遥测信号文件路径（`telemetry/signals.jsonl`，兼容读旧 `project-forge-govern/signals.jsonl`）。 */
export function resolveTelemetrySignalsPaths(mainRoot, opts = {}) {
  return resolveStatePathWithLegacy(mainRoot, 'signals.jsonl', {
    domain: 'telemetry',
    legacySubdir: 'project-forge-govern',
    gitDir: opts.gitDir ?? null,
    isGit: opts.isGit ?? null,
  })
}

/** 统一治理基线与循环状态路径（默认保留 `.worktrees/.state/` 兼容并向 2 域 `state/` 对齐）。 */
export function resolveGovernArtifactPath(mainRoot, filename, opts = {}) {
  const root = resolve(String(mainRoot || process.cwd()))
  const legacyWt = join(root, '.worktrees', '.state', filename)
  if (opts.preferDomain === true) {
    return resolveStatePathWithLegacy(root, filename, {
      domain: 'state',
      legacySubdir: 'project-forge-govern',
      worktreeStateRel: filename,
      gitDir: opts.gitDir ?? null,
      isGit: opts.isGit ?? null,
    }).active
  }
  return legacyWt
}

/** 仓外状态域 rejected-findings.json 路径（不污染仓库工作树）。 */
export function resolveRejectedFindingsPath(mainRoot, opts = {}) {
  return join(resolveStateDomainDir(mainRoot, 'state', opts), 'rejected-findings.json')
}

/** 单源仓外视觉增量缓存目录：Git 仓走 flow 状态域下独立 `visual-cache`，非 Git 仓降级 `.worktrees/.state/visual-cache`。 */
export function resolveVisualCacheDir(mainRoot = process.cwd(), { gitDir = null, isGit = null } = {}) {
  const root = canonicalPath(resolve(String(mainRoot || process.cwd())))
  if (isGit === false) return join(root, '.worktrees', '.state', 'visual-cache')
  const commonDir = gitDir ? resolve(String(gitDir)) : resolveCommonGitDir(root)
  if (commonDir) return join(resolveFlowStateRoot(commonDir, root), 'visual-cache')
  return join(root, '.worktrees', '.state', 'visual-cache')
}

/** 单源仓外 Visual Briefs 目录：Git 仓走 flow 状态域 `briefs`，非 Git 仓降级 `.worktrees/.state/briefs`。 */
export function resolveBriefsDir(mainRoot = process.cwd(), { gitDir = null, isGit = null } = {}) {
  const root = resolve(String(mainRoot || process.cwd()))
  if (isGit === false) return join(root, '.worktrees', '.state', 'briefs')
  const commonDir = gitDir ? resolve(String(gitDir)) : resolveCommonGitDir(root)
  return commonDir ? join(resolveFlowStateRoot(commonDir, root), 'briefs') : join(root, '.worktrees', '.state', 'briefs')
}

function normLightBriefKey(raw) {
  const src = String(raw ?? '').trim().normalize('NFC')
  if (!src) return null
  const hasNonAscii = /[^\x20-\x7e]/.test(src)
  const slug = src.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/\.{2,}/g, '-').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '')
  if (!hasNonAscii && slug && slug.length <= 48) return slug
  return `${(slug || 'topic').slice(0, 36).replace(/-+$/g, '') || 'topic'}-${sha256Text(src).slice(0, 6)}`
}

/** 零 `visual/` 导入纯 JSON 轻读仓外 Visual Brief 摘要（供 `plan-next` 与 `flow-lifecycle-hooks` 复用，绝不写盘）。 */
export function readVisualBriefSummaryLight(mainRoot, candidates = []) {
  if (!mainRoot) return null
  const dir = resolveBriefsDir(mainRoot)
  if (!existsSync(dir)) return null
  const keys = []
  for (const raw of Array.isArray(candidates) ? candidates : [candidates]) {
    const s = String(raw ?? '').trim()
    if (!s) continue
    const k = normLightBriefKey(s.endsWith('.md') ? basename(s, '.md').replace(/^\d{6,8}-(?:issue\d+-)?/i, '').replace(/-(?:prd|spec|todo)$/i, '') : s)
    if (k && !keys.includes(k)) keys.push(k)
  }
  for (const key of keys) {
    const jsonPath = join(dir, `${key}.json`)
    if (!existsSync(jsonPath)) continue
    const sc = readJsonSafe(jsonPath)
    if (!sc || typeof sc !== 'object') continue
    const htmlPath = join(dir, `${key}.html`)
    const protos = Array.isArray(sc.prototypes) ? sc.prototypes : []
    const selected = protos.find((p) => p?.selected) ?? null
    return {
      briefKey: String(sc.briefKey || key),
      kind: String(sc.kind || 'topic'),
      title: String(sc.title || key),
      confirmedState: sc.confirmedAt && sc.confirmedFingerprint ? 'confirmed' : 'draft',
      confirmedAt: sc.confirmedAt ?? null,
      htmlPath,
      htmlUri: formatClickableFileUri(htmlPath),
      jsonPath,
      prototypeCount: protos.length,
      selectedPrototypeId: selected?.id ?? null,
      updatedAt: sc.updatedAt ?? null,
    }
  }
  return null
}
