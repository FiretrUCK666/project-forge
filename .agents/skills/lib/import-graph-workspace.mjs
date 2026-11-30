/**
 * import-graph-workspace.mjs —— 多栈工作区导入上下文发现器（单源复用）。
 *
 * 一次解析并缓存：
 * - `goModules`: 根与子包 `go.mod` / `go.work`
 * - `pkgRoots`: 含 Java/Kotlin/Node/Python/Go/Rust 清单的目录（按深度降序）
 * - `rustCrates`: Cargo workspace 成员与各 crate `[package].name` / `[lib].path` / `srcDir`
 * - `tsWorkspace`: 子包 `package.json#name` 源码入口与 `tsconfig.json` `baseUrl`/`paths`
 *
 * 零第三方依赖（仅 `node:*` 与同层叶子模块 `./git.mjs`、`./profile-sniffer-packages.mjs`）。
 */

import { existsSync, readdirSync } from 'node:fs'
import { join, posix as pathPosix, relative } from 'node:path'

import { isMacOsJunkPath, posixPath, readJsonSafe, readTextSafe } from './git.mjs'
import { readJsoncSafe, shouldSkipSegment } from './profile-sniffer-packages.mjs'

const PKG_ROOT_MANIFESTS = new Set([
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'package.json',
  'pyproject.toml',
  'setup.py',
  'setup.cfg',
  'go.mod',
  'Cargo.toml',
])

const PY_MANIFESTS = new Set(['pyproject.toml', 'setup.py', 'setup.cfg'])
const JVM_MANIFESTS = new Set(['pom.xml', 'build.gradle', 'build.gradle.kts'])

const BUILD_OUT_PREFIX_RE = /^(?:dist|build|out|lib|esm|cjs)(?:\/(?:esm|cjs|mjs))?\//i

function joinRel(dirRel, sub) {
  const cleanSub = posixPath(String(sub ?? '').trim()).replace(/^\.\//, '').replace(/^\/+/, '')
  if (!cleanSub) return dirRel || ''
  return dirRel ? pathPosix.normalize(`${dirRel}/${cleanSub}`) : pathPosix.normalize(cleanSub)
}

function walkManifestAndTsconfigFiles(repoRoot) {
  const hits = []
  const queue = [repoRoot]
  let visitedDirs = 0
  while (queue.length > 0 && visitedDirs < 6000) {
    const dir = queue.shift()
    visitedDirs += 1
    let entries = []
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { continue }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (entry.isSymbolicLink() || isMacOsJunkPath(entry.name)) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!shouldSkipSegment(entry.name)) queue.push(full)
      } else if (entry.isFile()) {
        if (PKG_ROOT_MANIFESTS.has(entry.name) || entry.name === 'tsconfig.json' || entry.name === 'go.work') {
          hits.push(posixPath(relative(repoRoot, full)))
        }
      }
    }
  }
  return hits
}

function parseTomlSection(text, sectionHeader) {
  const norm = String(text ?? '').replace(/\r\n/g, '\n')
  const escaped = sectionHeader.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`^\\s*\\[${escaped}\\]\\s*$`, 'm')
  const m = re.exec(norm)
  if (!m) return ''
  const rest = norm.slice(m.index + m[0].length)
  const next = /^\s*\[/m.exec(rest)
  return next ? rest.slice(0, next.index) : rest
}

function parseTomlStringValue(body, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`^\\s*${escaped}\\s*=\\s*["']([^"']+)["']`, 'm')
  return re.exec(body)?.[1]?.trim() ?? null
}

function parseTomlStringArray(body, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`^\\s*${escaped}\\s*=\\s*\\[([\\s\\S]*?)\\]`, 'm')
  const m = re.exec(body)
  if (!m) return []
  const out = []
  for (const sm of m[1].matchAll(/["']([^"']+)["']/g)) {
    const v = posixPath(sm[1].trim()).replace(/^\.\//, '').replace(/\/+$/, '')
    if (v) out.push(v)
  }
  return out
}

function expandSimpleDirGlob(repoRoot, pattern, knownDirs) {
  const clean = posixPath(pattern).replace(/^\.\//, '').replace(/\/+$/, '')
  if (!clean) return []
  if (!clean.includes('*')) return [clean]
  const esc = clean.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '.*').replace(/\*/g, '[^/]+')
  const re = new RegExp(`^${esc}$`)
  const matched = new Set()
  for (const d of knownDirs) {
    if (re.test(d)) matched.add(d)
  }
  const starIdx = clean.indexOf('*')
  const prefix = starIdx > 0 ? clean.slice(0, starIdx).replace(/\/+$/, '') : ''
  const baseAbs = prefix ? join(repoRoot, prefix) : repoRoot
  if (existsSync(baseAbs)) {
    try {
      for (const ent of readdirSync(baseAbs, { withFileTypes: true })) {
        if (!ent.isDirectory() || shouldSkipSegment(ent.name)) continue
        const cand = prefix ? `${prefix}/${ent.name}` : ent.name
        if (re.test(cand) && existsSync(join(repoRoot, cand, 'Cargo.toml'))) matched.add(cand)
      }
    } catch { /* ignore */ }
  }
  return [...matched]
}

function resolveRustCrates(repoRoot, cargoDirs) {
  const uniqueCargoDirs = [...new Set(cargoDirs)]
  const dirSet = new Set(uniqueCargoDirs)
  const excludedDirs = new Set()

  for (const wsDirRel of uniqueCargoDirs) {
    const wsCargoPath = wsDirRel ? join(repoRoot, wsDirRel, 'Cargo.toml') : join(repoRoot, 'Cargo.toml')
    const wsCargoTxt = readTextSafe(wsCargoPath)
    if (!wsCargoTxt) continue
    const wsSec = parseTomlSection(wsCargoTxt, 'workspace')
    if (!wsSec) continue
    const excludes = parseTomlStringArray(wsSec, 'exclude')
    for (const exPat of excludes) {
      const joinedEx = joinRel(wsDirRel, exPat)
      for (const expanded of expandSimpleDirGlob(repoRoot, joinedEx, uniqueCargoDirs)) {
        excludedDirs.add(expanded)
      }
    }
    const members = parseTomlStringArray(wsSec, 'members')
    for (const pat of members) {
      const joinedPat = joinRel(wsDirRel, pat)
      for (const expanded of expandSimpleDirGlob(repoRoot, joinedPat, uniqueCargoDirs)) {
        if (!excludedDirs.has(expanded) && existsSync(join(repoRoot, expanded, 'Cargo.toml'))) {
          dirSet.add(expanded)
        }
      }
    }
  }
  for (const ex of excludedDirs) dirSet.delete(ex)

  const byName = new Map()
  const byDir = []
  for (const dirRel of [...dirSet].sort((a, b) => b.length - a.length || a.localeCompare(b))) {
    const cargoPath = dirRel ? join(repoRoot, dirRel, 'Cargo.toml') : join(repoRoot, 'Cargo.toml')
    const txt = readTextSafe(cargoPath)
    if (!txt) continue
    const pkgSec = parseTomlSection(txt, 'package')
    const pkgName = parseTomlStringValue(pkgSec, 'name')
    if (!pkgName) continue
    const libSec = parseTomlSection(txt, 'lib')
    const explicitLibPath = parseTomlStringValue(libSec, 'path')
    const libRel = explicitLibPath ? joinRel(dirRel, explicitLibPath) : joinRel(dirRel, 'src/lib.rs')
    const srcDir = explicitLibPath
      ? (pathPosix.dirname(libRel) === '.' ? '' : pathPosix.dirname(libRel))
      : joinRel(dirRel, 'src')
    const crateIdent = pkgName.replace(/-/g, '_')
    const info = { name: pkgName, crateIdent, dirRel, srcDir, libPath: libRel }
    byName.set(crateIdent, info)
    byName.set(pkgName, info)
    byDir.push(info)
  }
  byDir.sort((a, b) => b.dirRel.length - a.dirRel.length || a.dirRel.localeCompare(b.dirRel))
  return { byName, byDir }
}

function extractPkgEntryCandidates(dirRel, pkg) {
  const cands = []
  const pushCand = (rel) => {
    const clean = posixPath(String(rel ?? '').trim()).replace(/^\.\//, '').replace(/^\/+/, '')
    if (!clean || clean.startsWith('..') || clean.includes('*')) return
    const full = joinRel(dirRel, clean)
    if (!cands.includes(full)) cands.push(full)
    if (/\.(?:js|mjs|cjs)$/i.test(clean)) {
      const stem = clean.replace(/\.(?:js|mjs|cjs)$/i, '')
      const stripped = BUILD_OUT_PREFIX_RE.test(stem) ? stem.replace(BUILD_OUT_PREFIX_RE, '') : stem
      for (const alt of [`src/${stripped}.ts`, `src/${stripped}.tsx`, `${stripped}.ts`, `${stripped}.tsx`, `src/${stripped}/index.ts`]) {
        const altFull = joinRel(dirRel, alt)
        if (!cands.includes(altFull)) cands.push(altFull)
      }
    }
  }
  const collectExports = (val) => {
    if (typeof val === 'string') { pushCand(val); return }
    if (Array.isArray(val)) { for (const x of val) collectExports(x); return }
    if (val && typeof val === 'object') {
      if (val['.']) collectExports(val['.'])
      else {
        for (const k of ['types', 'import', 'default', 'require', 'module']) {
          if (val[k]) collectExports(val[k])
        }
      }
    }
  }
  if (typeof pkg.source === 'string') pushCand(pkg.source)
  if (pkg.exports) collectExports(pkg.exports)
  if (typeof pkg.module === 'string') pushCand(pkg.module)
  if (typeof pkg.main === 'string') pushCand(pkg.main)
  for (const def of ['src/index.ts', 'src/index.tsx', 'src/index.mts', 'src/index.js', 'src/index.mjs', 'index.ts', 'index.tsx', 'index.js', 'index.mjs']) {
    const full = joinRel(dirRel, def)
    if (!cands.includes(full)) cands.push(full)
  }
  return cands
}

function loadTsconfigResolved(repoRoot, dirRel) {
  const cfgPath = dirRel ? join(repoRoot, dirRel, 'tsconfig.json') : join(repoRoot, 'tsconfig.json')
  const cfg = readJsoncSafe(cfgPath)
  if (!cfg || typeof cfg !== 'object') return null
  let baseOpts = {}
  if (typeof cfg.extends === 'string' && cfg.extends.startsWith('.')) {
    const extRel = joinRel(dirRel, cfg.extends.endsWith('.json') ? cfg.extends : `${cfg.extends}.json`)
    const parentCfg = readJsoncSafe(join(repoRoot, extRel))
    if (parentCfg?.compilerOptions && typeof parentCfg.compilerOptions === 'object') {
      baseOpts = parentCfg.compilerOptions
    }
  }
  const co = { ...baseOpts, ...(cfg.compilerOptions && typeof cfg.compilerOptions === 'object' ? cfg.compilerOptions : {}) }
  const baseUrlRaw = typeof co.baseUrl === 'string' ? co.baseUrl.trim() : ''
  const baseUrlRel = baseUrlRaw ? joinRel(dirRel, baseUrlRaw) : dirRel
  const paths = []
  if (co.paths && typeof co.paths === 'object') {
    for (const [pattern, rawTargets] of Object.entries(co.paths)) {
      if (!Array.isArray(rawTargets) || rawTargets.length === 0) continue
      const starIdx = pattern.indexOf('*')
      const prefix = starIdx >= 0 ? pattern.slice(0, starIdx) : pattern
      const suffix = starIdx >= 0 ? pattern.slice(starIdx + 1) : ''
      const targets = rawTargets.map((t) => String(t ?? '').trim()).filter(Boolean)
      if (targets.length > 0) paths.push({ pattern, hasWildcard: starIdx >= 0, prefix, suffix, targets })
    }
  }
  if (!baseUrlRaw && paths.length === 0) return null
  return { dirRel, hasBaseUrl: Boolean(baseUrlRaw), baseUrlRel, paths }
}

/** 读取仓库根与子包 `go.mod` / `go.work` 声明的本地 Go 模块前缀映射。 */
export function resolveGoModulesFromFiles(repoRoot, goModDirs = []) {
  const modules = []
  const seen = new Set()
  const readMod = (dirRel) => {
    const p = dirRel ? join(repoRoot, dirRel, 'go.mod') : join(repoRoot, 'go.mod')
    const txt = readTextSafe(p)
    const mod = txt ? /^module\s+(\S+)/m.exec(txt)?.[1]?.trim() : undefined
    const key = `${mod}\0${dirRel}`
    if (mod && !seen.has(key)) {
      seen.add(key)
      modules.push({ mod, dirRel })
    }
  }
  readMod('')
  const gowork = readTextSafe(join(repoRoot, 'go.work'))
  if (gowork) {
    for (const m of gowork.matchAll(/^\s*(?:use\s+)?(\.\/[^\s)]+|[^\s()./][^\s()]*)/gm)) {
      const sub = posixPath(m[1]).replace(/^\.\//, '').replace(/\/+$/, '')
      if (sub && sub !== 'go' && !/^(?:go|use|replace)$/.test(sub)) readMod(sub)
    }
  }
  for (const d of goModDirs) readMod(d)
  modules.sort((a, b) => b.mod.length - a.mod.length || a.dirRel.localeCompare(b.dirRel))
  return modules
}

/**
 * 一次发现并缓存多栈工作区导入上下文（Java/Kotlin/Python/Rust/Go/TS-JS 单源复用）。
 */
export function resolveWorkspaceImportContext(repoRoot, fileRelList = null) {
  const files = Array.isArray(fileRelList)
    ? fileRelList.map((f) => posixPath(String(f ?? '')).replace(/^\.\//, ''))
    : walkManifestAndTsconfigFiles(repoRoot)

  const pkgRootSet = new Set()
  const pyRootSet = new Set()
  const jvmRootSet = new Set()
  const nodeRootSet = new Set()
  const cargoDirs = []
  const goModDirs = []
  const nodePkgDirs = []
  const tsconfigDirs = new Set()

  for (const rel of files) {
    if (!rel) continue
    const segs = rel.split('/')
    if (segs.slice(0, -1).some((s) => shouldSkipSegment(s))) continue
    const base = segs[segs.length - 1]
    const dirRel = segs.length > 1 ? segs.slice(0, -1).join('/') : ''
    if (PKG_ROOT_MANIFESTS.has(base)) {
      pkgRootSet.add(dirRel)
      if (base === 'Cargo.toml') cargoDirs.push(dirRel)
      else if (base === 'go.mod') goModDirs.push(dirRel)
      else if (base === 'package.json') { nodePkgDirs.push(dirRel); nodeRootSet.add(dirRel) }
      else if (PY_MANIFESTS.has(base)) pyRootSet.add(dirRel)
      else if (JVM_MANIFESTS.has(base)) jvmRootSet.add(dirRel)
    } else if (base === 'tsconfig.json') {
      tsconfigDirs.add(dirRel)
    }
  }

  for (const rootFile of PKG_ROOT_MANIFESTS) {
    if (existsSync(join(repoRoot, rootFile))) {
      pkgRootSet.add('')
      if (rootFile === 'Cargo.toml' && !cargoDirs.includes('')) cargoDirs.push('')
      else if (rootFile === 'go.mod' && !goModDirs.includes('')) goModDirs.push('')
      else if (rootFile === 'package.json') {
        if (!nodePkgDirs.includes('')) nodePkgDirs.push('')
        nodeRootSet.add('')
      } else if (PY_MANIFESTS.has(rootFile)) pyRootSet.add('')
      else if (JVM_MANIFESTS.has(rootFile)) jvmRootSet.add('')
    }
  }
  if (existsSync(join(repoRoot, 'tsconfig.json'))) tsconfigDirs.add('')

  const sortRootsDesc = (set) => [...set].sort((a, b) => {
    const da = a ? a.split('/').length : 0
    const db = b ? b.split('/').length : 0
    return (db - da) || (b.length - a.length) || a.localeCompare(b)
  })
  const pkgRoots = sortRootsDesc(pkgRootSet)
  const pyRoots = sortRootsDesc(pyRootSet)
  const jvmRoots = sortRootsDesc(jvmRootSet)
  const nodeRoots = sortRootsDesc(nodeRootSet)

  const goModules = resolveGoModulesFromFiles(repoRoot, goModDirs)
  const rustCrates = resolveRustCrates(repoRoot, cargoDirs)

  const tsPackages = new Map()
  for (const dirRel of [...new Set(nodePkgDirs)].sort((a, b) => a.localeCompare(b))) {
    const pkgPath = dirRel ? join(repoRoot, dirRel, 'package.json') : join(repoRoot, 'package.json')
    const pkg = readJsonSafe(pkgPath)
    if (!pkg || typeof pkg !== 'object') continue
    const name = typeof pkg.name === 'string' ? pkg.name.trim() : ''
    if (name) {
      tsPackages.set(name, { dirRel, entryCandidates: extractPkgEntryCandidates(dirRel, pkg) })
    }
  }

  const tsconfigs = []
  for (const dirRel of [...tsconfigDirs]) {
    const parsed = loadTsconfigResolved(repoRoot, dirRel)
    if (parsed) tsconfigs.push(parsed)
  }
  tsconfigs.sort((a, b) => b.dirRel.length - a.dirRel.length || a.dirRel.localeCompare(b.dirRel))

  return {
    repoRoot,
    goModules,
    pkgRoots,
    pyRoots,
    jvmRoots,
    nodeRoots,
    rustCrates,
    tsWorkspace: { packages: tsPackages, tsconfigs },
  }
}
