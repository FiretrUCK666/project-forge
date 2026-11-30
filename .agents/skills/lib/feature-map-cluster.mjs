/**
 * feature-map-cluster.mjs —— Feature Map CJK 安全 ID 推导、命令生态亲和校验与双向目录/包前缀匹配单源模块。
 *
 * 严格单向依赖叶子 `./feature-map-graph.mjs`、`./git-core.mjs`、`./command-lex.mjs` 与 `./static-gates-comment-hygiene.mjs`（SCC = 0）。
 */

import { basename, posix } from 'node:path'

import { commandHeadOf, splitCommandSegments, validateExecutableCommandShape } from './command-lex.mjs'
import {
  MAX_CLUSTER_ENTRYPOINTS,
  MAX_FEATURE_CLUSTERS,
  MAX_FEATURE_ENTRIES,
  normRelPath,
  resolveClusterForSource,
  selectFeatureClusters,
  slugifyFeatureId,
} from './feature-map-graph.mjs'
import { sha256Text } from './git-core.mjs'
import { TEST_FILE_RE } from './static-gates-comment-hygiene.mjs'

export {
  MAX_CLUSTER_ENTRYPOINTS,
  MAX_FEATURE_CLUSTERS,
  MAX_FEATURE_ENTRIES,
  resolveClusterForSource,
  selectFeatureClusters,
}

const GENERIC_BARE_ID_SET = new Set(['feature', 'index', 'main', 'mod', 'lib', '__init__', 'src', 'app', 'run', 'api'])
const NON_ASCII_RE = /[^\x00-\x7f]/

const ECO_BY_EXT = new Map([
  ...['js', 'mjs', 'cjs', 'mts', 'cts', 'ts', 'tsx', 'jsx', 'vue', 'svelte', 'astro'].map((e) => [e, 'jsts']),
  ['py', 'python'], ['go', 'go'], ['rs', 'rust'],
  ...['java', 'kt', 'kts', 'scala', 'groovy'].map((e) => [e, 'jvm']),
  ...['cs', 'fs', 'vb'].map((e) => [e, 'dotnet']),
  ['rb', 'ruby'], ['php', 'php'], ['swift', 'swift'], ['dart', 'dart'],
  ...['c', 'cc', 'cpp', 'cxx', 'h', 'hpp'].map((e) => [e, 'cpp']),
  ['ex', 'elixir'], ['exs', 'elixir'],
])

const CMD_ECO_BY_HEAD = Object.freeze({
  npm: 'jsts', pnpm: 'jsts', yarn: 'jsts', bun: 'jsts', node: 'jsts', npx: 'jsts', pnpx: 'jsts',
  vitest: 'jsts', jest: 'jsts', mocha: 'jsts', deno: 'jsts', eslint: 'jsts', oxlint: 'jsts', tsc: 'jsts',
  pytest: 'python', python: 'python', python3: 'python', uv: 'python', poetry: 'python', ruff: 'python', mypy: 'python',
  cargo: 'rust', rustc: 'rust',
  go: 'go',
  mvn: 'jvm', mvnw: 'jvm', 'mvnw.cmd': 'jvm', gradle: 'jvm', gradlew: 'jvm', 'gradlew.bat': 'jvm',
  dotnet: 'dotnet',
  swift: 'swift',
  bundle: 'ruby', rspec: 'ruby', rubocop: 'ruby',
  composer: 'php', phpunit: 'php',
  ctest: 'cpp', cmake: 'cpp',
  dart: 'dart', flutter: 'dart',
  mix: 'elixir',
})

function derivePathSlug(primaryPath) {
  const norm = normRelPath(primaryPath)
  if (!norm) return ''
  const segs = norm.split('/').filter(Boolean)
  if (segs.length === 0) return ''
  const stem = basename(norm).replace(/\.[^.]+$/, '')
  const meaningfulParents = segs.slice(0, -1).filter((s) => !/^(?:src|lib|app|pkg|packages|apps|crates|internal)$/i.test(s))
  const chosenParent = meaningfulParents[meaningfulParents.length - 1] ?? segs[segs.length - 2] ?? ''
  const parts = [chosenParent, stem].filter(Boolean)
  const slug = parts.join('-').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
  return slug && !GENERIC_BARE_ID_SET.has(slug) ? slug.slice(0, 56) : ''
}

/**
 * CJK 安全且防通用词碰撞的 Feature ID 推导器：
 * - 普通有辨识度 ASCII 名称保持向后兼容；
 * - 含非 ASCII/CJK 字符或落入裸 `feature`/`index`/`main`/`mod`/`lib` 时，
 *   优先以父目录+文件词干回退并结合确定性短哈希防止碰撞。
 */
export function deriveFeatureId(name, primaryPath = '') {
  const rawName = String(name ?? '').trim()
  const normPath = normRelPath(primaryPath)
  const asciiSlug = rawName
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
  const hasNonAscii = NON_ASCII_RE.test(rawName)

  if (asciiSlug && !hasNonAscii && !GENERIC_BARE_ID_SET.has(asciiSlug)) {
    return asciiSlug
  }

  const pathSlug = derivePathSlug(normPath)
  if (!hasNonAscii && pathSlug) {
    return pathSlug.slice(0, 64)
  }

  if (rawName || normPath) {
    const hash6 = sha256Text(`${rawName}\0${normPath}`).slice(0, 6)
    const base = (asciiSlug && !GENERIC_BARE_ID_SET.has(asciiSlug))
      ? asciiSlug
      : (pathSlug || 'feature')
    return `${base.slice(0, 56)}-${hash6}`
  }

  return slugifyFeatureId(rawName)
}

/** 校验验证命令所属生态与功能模块集合源码生态是否亲和（拦截异生态命令误绑）。 */
export function isCommandEcosystemCompatible(cmd, modules = []) {
  const modEcos = new Set()
  for (const m of modules ?? []) {
    const ext = normRelPath(m).split('.').pop()?.toLowerCase() ?? ''
    const eco = ECO_BY_EXT.get(ext)
    if (eco) modEcos.add(eco)
  }
  if (modEcos.size === 0) return true

  const cmdEcos = new Set()
  for (const seg of splitCommandSegments(cmd)) {
    const headRaw = commandHeadOf(seg)
    if (!headRaw) continue
    const base = headRaw.split(/[/\\]/).pop().toLowerCase().replace(/\.exe$/, '')
    if (base === 'make' || base === 'just' || base === 'task' || base === 'sh' || base === 'bash') return true
    const eco = CMD_ECO_BY_HEAD[base]
    if (eco) cmdEcos.add(eco)
  }
  if (cmdEcos.size === 0) return true
  for (const eco of cmdEcos) {
    if (modEcos.has(eco)) return true
  }
  return false
}

/** 校验验证命令是否作用域对齐目标功能（生态亲和 + 目录参数 + 显式子包/测试路径）。 */
export function isCommandScopedToFeatureCore(cmd, { modules = [], testRefs = [], packages = [], matchTestsFn = null } = {}) {
  if (!validateExecutableCommandShape(cmd, { allowNone: false }).ok) return false
  const text = String(cmd).trim()
  const normMods = [...new Set((Array.isArray(modules) ? modules : []).map(normRelPath).filter(Boolean))]
  const normRefs = new Set((Array.isArray(testRefs) ? testRefs : []).map(normRelPath).filter(Boolean))
  if (normMods.length === 0) return true
  if (!isCommandEcosystemCompatible(text, normMods)) return false
  const dirFlagM = /(?:--prefix|--dir|--cwd|-C)\s+['"]?([^\s'"]+)['"]?/.exec(text)
  if (dirFlagM) {
    const scopeDir = normRelPath(dirFlagM[1])
    if (scopeDir && scopeDir !== '.') return normMods.some((m) => m === scopeDir || m.startsWith(`${scopeDir}/`))
  }
  const pkgDirs = (Array.isArray(packages) ? packages : []).map((p) => normRelPath(p?.dirRel)).filter(Boolean)
  const tokens = text.split(/[\s"'`;|&()]+/).map((t) => normRelPath(t)).filter((t) => t && !t.startsWith('-'))
  const explicitTestTargets = []
  const explicitPkgTargets = []
  for (const tok of tokens) {
    if (TEST_FILE_RE.test(tok)) { explicitTestTargets.push(tok); continue }
    const hitPkg = pkgDirs.find((d) => tok === d || tok.startsWith(`${d}/`))
    if (hitPkg) explicitPkgTargets.push(hitPkg)
  }
  if (explicitPkgTargets.length > 0 && !explicitPkgTargets.some((d) => normMods.some((m) => m === d || m.startsWith(`${d}/`)))) return false
  if (explicitTestTargets.length > 0) {
    return explicitTestTargets.some((t) => normRefs.has(t) || normMods.some((m) => {
      const mDir = posix.dirname(m); const tDir = posix.dirname(t)
      return (mDir !== '.' && (tDir === mDir || tDir.startsWith(`${mDir}/`) || mDir.startsWith(`${tDir}/`)))
        || (typeof matchTestsFn === 'function' && matchTestsFn(m, [t]).length > 0)
    }))
  }
  return true
}

/** 双向路径/目录前缀精确匹配（支持目录条目及无尾斜杠包目录路径）。 */
export function pathMatchesFeatureEntryCore(changedFile, entry) {
  const cf = normRelPath(changedFile)
  const pat = normRelPath(entry)
  if (!cf || !pat) return false
  if (cf === pat) return true
  if (pat.endsWith('/') && cf.startsWith(pat)) return true
  const cfClean = cf.replace(/\/+$/, '')
  const patClean = pat.replace(/\/+$/, '')
  if (!cfClean || !patClean) return false
  if (cfClean.startsWith(`${patClean}/`)) return true
  if (patClean.startsWith(`${cfClean}/`)) return true
  return false
}

const GENERIC_SHARED_DIRS = new Set(['src', 'lib', 'app', 'packages', 'apps', 'crates', 'services', 'modules', 'libs', 'tests', 'test'])

function deriveFeatureExclusivePrefixes(features) {
  const prefixOwners = new Map()
  const register = (prefix, fid) => {
    const clean = normRelPath(prefix).replace(/\/+$/, '')
    if (!clean || clean === '.') return
    if (!prefixOwners.has(clean)) prefixOwners.set(clean, new Set())
    prefixOwners.get(clean).add(fid)
  }

  for (const f of features ?? []) {
    const fid = String(f?.id ?? '').trim()
    if (!fid) continue
    const paths = [...(f.entrypoints ?? []), ...(f.modules ?? [])].map(normRelPath).filter(Boolean)
    for (const p of paths) {
      const dir = p.endsWith('/') ? p.replace(/\/+$/, '') : posix.dirname(p)
      if (!dir || dir === '.') continue
      const segs = dir.split('/').filter(Boolean)
      if (segs.length >= 2) {
        register(dir, fid)
        const srcIdx = segs.findIndex((s) => s === 'src' || s === 'lib')
        if (srcIdx >= 1) register(segs.slice(0, srcIdx).join('/'), fid)
      } else if (segs.length === 1 && !GENERIC_SHARED_DIRS.has(segs[0].toLowerCase())) {
        register(segs[0], fid)
      }
    }
  }

  const exclusiveByPrefix = []
  for (const [prefix, owners] of prefixOwners.entries()) {
    if (owners.size === 1) {
      exclusiveByPrefix.push({ prefix, featureId: [...owners][0], depth: prefix.split('/').length })
    }
  }
  exclusiveByPrefix.sort((a, b) => (b.depth - a.depth) || (b.prefix.length - a.prefix.length) || a.prefix.localeCompare(b.prefix))
  return exclusiveByPrefix
}

/**
 * 为精确文件列表未命中的变更文件按「最深专属目录/包前缀」回溯归属功能，
 * 消除单聚类 20 文件截断导致的漏配，同时绝不跨包误归属。
 */
export function matchUnmatchedFilesByDeepestPrefix(features, unmatchedFiles = []) {
  const hitByFeatureId = new Map()
  if (!Array.isArray(features) || features.length === 0 || !Array.isArray(unmatchedFiles) || unmatchedFiles.length === 0) {
    return hitByFeatureId
  }
  const exclusivePrefixes = deriveFeatureExclusivePrefixes(features)
  if (exclusivePrefixes.length === 0) return hitByFeatureId

  for (const cfRaw of unmatchedFiles) {
    const cf = normRelPath(cfRaw).replace(/\/+$/, '')
    if (!cf) continue
    const best = exclusivePrefixes.find((p) => (
      cf === p.prefix || cf.startsWith(`${p.prefix}/`) || p.prefix.startsWith(`${cf}/`)
    ))
    if (!best) continue
    if (!hitByFeatureId.has(best.featureId)) hitByFeatureId.set(best.featureId, [])
    hitByFeatureId.get(best.featureId).push(cfRaw)
  }
  return hitByFeatureId
}
