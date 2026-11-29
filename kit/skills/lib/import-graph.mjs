/**
 * import-graph.mjs —— 多语言静态导入解析与仓内相对路径目标映射（单一真相源）。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），供 static-gates.mjs（arch-rules）、
 * static-analyzer.mjs（依赖图/耦合度/多图证据）与 repo-map-helpers.mjs 共同复用，杜绝多套导入正则分叉。
 */

import { posix as pathPosix } from 'node:path'

import { posixPath } from './git.mjs'
import { resolveGoModulesFromFiles, resolveWorkspaceImportContext } from './import-graph-workspace.mjs'
import { stripCodeCommentsLines } from './static-gates-lexer.mjs'

export { resolveWorkspaceImportContext }

const JS_TS_EXTS = new Set(['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'mts', 'cts'])
const FALLBACK_CODE_EXTS = ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx', '.mts', '.cts', '.py', '.rs', '.go', '.java', '.kt', '.kts']
const INDEX_FILES = ['index.ts', 'index.tsx', 'index.js', 'index.mjs', 'index.cjs', 'index.jsx', '__init__.py', 'mod.rs']

/** 读取仓库根 `go.mod` 与 `go.work` 声明的本地 Go 模块前缀映射。 */
export function resolveGoModules(repoRoot) {
  return resolveGoModulesFromFiles(repoRoot, [])
}

function normalizeWorkspaceCtx(ctxOrOpts) {
  if (!ctxOrOpts) {
    return { goModules: [], pkgRoots: [], rustCrates: null, tsWorkspace: null }
  }
  if (Array.isArray(ctxOrOpts)) {
    return { goModules: ctxOrOpts, pkgRoots: [], rustCrates: null, tsWorkspace: null }
  }
  if (ctxOrOpts.workspaceCtx && typeof ctxOrOpts.workspaceCtx === 'object') {
    const ws = ctxOrOpts.workspaceCtx
    return {
      goModules: Array.isArray(ws.goModules) ? ws.goModules : (Array.isArray(ctxOrOpts.goModules) ? ctxOrOpts.goModules : []),
      pkgRoots: Array.isArray(ws.pkgRoots) ? ws.pkgRoots : [],
      rustCrates: ws.rustCrates ?? null,
      tsWorkspace: ws.tsWorkspace ?? null,
    }
  }
  return {
    goModules: Array.isArray(ctxOrOpts.goModules) ? ctxOrOpts.goModules : [],
    pkgRoots: Array.isArray(ctxOrOpts.pkgRoots) ? ctxOrOpts.pkgRoots : [],
    rustCrates: ctxOrOpts.rustCrates ?? null,
    tsWorkspace: ctxOrOpts.tsWorkspace ?? null,
  }
}

function findEnclosingDir(normFile, dirs) {
  for (const d of dirs) {
    if (!d) return ''
    if (normFile === d || normFile.startsWith(`${d}/`)) return d
  }
  return null
}

function orderedPkgRoots(normFile, pkgRoots) {
  const out = []
  const enc = findEnclosingDir(normFile, pkgRoots)
  if (enc !== null) out.push(enc)
  for (const r of pkgRoots) {
    if (!out.includes(r)) out.push(r)
  }
  if (!out.includes('')) out.push('')
  return out
}

function addUniq(arr, val) {
  if (val && !arr.includes(val)) arr.push(val)
}

function expandTsJsCandidates(normFile, curDir, spec, ws) {
  if (spec.startsWith('.')) {
    const base = pathPosix.normalize(pathPosix.join(curDir, spec))
    return [
      base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, `${base}.cjs`,
      `${base}/index.ts`, `${base}/index.tsx`, `${base}/index.js`, `${base}/index.mjs`,
    ]
  }
  const cands = []
  const tsWs = ws.tsWorkspace
  if (tsWs?.packages && tsWs.packages.size > 0) {
    if (tsWs.packages.has(spec)) {
      for (const ep of tsWs.packages.get(spec).entryCandidates) addUniq(cands, ep)
    } else {
      for (const [pkgName, info] of tsWs.packages.entries()) {
        if (spec.startsWith(`${pkgName}/`)) {
          const sub = spec.slice(pkgName.length + 1)
          const p = info.dirRel ? `${info.dirRel}/` : ''
          addUniq(cands, `${p}src/${sub}`)
          addUniq(cands, `${p}${sub}`)
        }
      }
    }
  }
  if (tsWs?.tsconfigs && tsWs.tsconfigs.length > 0) {
    const matchedCfg = tsWs.tsconfigs.find((cfg) => !cfg.dirRel || normFile.startsWith(`${cfg.dirRel}/`))
    if (matchedCfg) {
      const baseP = matchedCfg.baseUrlRel ? `${matchedCfg.baseUrlRel}/` : ''
      for (const rule of matchedCfg.paths) {
        if (rule.hasWildcard) {
          if (spec.startsWith(rule.prefix) && spec.endsWith(rule.suffix) && spec.length >= rule.prefix.length + rule.suffix.length) {
            const matchedMid = spec.slice(rule.prefix.length, spec.length - rule.suffix.length)
            for (const t of rule.targets) {
              const resolved = t.replace('*', matchedMid).replace(/^\.\//, '')
              addUniq(cands, pathPosix.normalize(`${baseP}${resolved}`))
            }
          }
        } else if (spec === rule.pattern) {
          for (const t of rule.targets) {
            addUniq(cands, pathPosix.normalize(`${baseP}${t.replace(/^\.\//, '')}`))
          }
        }
      }
      if (matchedCfg.hasBaseUrl) {
        addUniq(cands, pathPosix.normalize(`${baseP}${spec}`))
      }
    }
  }
  if (spec.startsWith('@/')) {
    const rest = spec.slice(2)
    const enc = findEnclosingDir(normFile, ws.pkgRoots)
    if (enc) {
      addUniq(cands, `${enc}/src/${rest}`)
      addUniq(cands, `${enc}/${rest}`)
    }
    addUniq(cands, `src/${rest}`)
  }
  addUniq(cands, spec)
  return cands
}

function expandRustCandidates(normFile, curDir, spec, kind, ws) {
  const cands = []
  const fileBase = pathPosix.basename(normFile)
  const fileStem = fileBase.replace(/\.rs$/i, '')
  const isModRootFile = fileBase === 'lib.rs' || fileBase === 'main.rs' || fileBase === 'mod.rs'
  const modSubDir = isModRootFile
    ? (curDir === '.' ? '' : curDir)
    : (curDir === '.' ? fileStem : pathPosix.join(curDir, fileStem))

  if (kind === 'mod') {
    if (modSubDir) {
      addUniq(cands, `${modSubDir}/${spec}.rs`)
      addUniq(cands, `${modSubDir}/${spec}/mod.rs`)
    }
    const sibling = curDir === '.' ? spec : pathPosix.join(curDir, spec)
    addUniq(cands, `${sibling}.rs`)
    addUniq(cands, `${sibling}/mod.rs`)
    return cands
  }

  const pushRustPaths = (baseDir, slashPath) => {
    const cleanSlash = slashPath.replace(/^\/+|\/+$/g, '')
    if (!cleanSlash) return
    const p = baseDir ? `${baseDir}/` : ''
    const parentSlash = cleanSlash.includes('/') ? cleanSlash.slice(0, cleanSlash.lastIndexOf('/')) : ''
    addUniq(cands, `${p}${cleanSlash}.rs`)
    addUniq(cands, `${p}${cleanSlash}/mod.rs`)
    if (parentSlash) {
      addUniq(cands, `${p}${parentSlash}.rs`)
      addUniq(cands, `${p}${parentSlash}/mod.rs`)
    }
  }

  const cratesByDir = ws.rustCrates?.byDir ?? []
  const curCrate = cratesByDir.find((c) => !c.dirRel || normFile === c.dirRel || normFile.startsWith(`${c.dirRel}/`))
  const curSrcDir = curCrate ? curCrate.srcDir : 'src'

  if (spec.startsWith('crate::')) {
    const rest = spec.slice('crate::'.length).replace(/::/g, '/')
    pushRustPaths(curSrcDir, rest)
    if (curCrate?.libPath) addUniq(cands, curCrate.libPath)
    return cands
  }
  if (spec.startsWith('self::')) {
    const rest = spec.slice('self::'.length).replace(/::/g, '/')
    pushRustPaths(modSubDir, rest)
    if (!isModRootFile) pushRustPaths(curDir === '.' ? '' : curDir, rest)
    return cands
  }
  if (spec.startsWith('super::')) {
    let rem = spec
    let base = modSubDir
    while (rem.startsWith('super::')) {
      rem = rem.slice('super::'.length)
      base = base && base.includes('/') ? base.slice(0, base.lastIndexOf('/')) : ''
    }
    const rest = rem.replace(/::/g, '/')
    if (rest) pushRustPaths(base, rest)
    else if (base) { addUniq(cands, `${base}.rs`); addUniq(cands, `${base}/mod.rs`) }
    return cands
  }

  const parts = spec.split('::').filter(Boolean)
  const firstSeg = parts[0] ?? ''
  if (ws.rustCrates?.byName?.has(firstSeg)) {
    const targetCrate = ws.rustCrates.byName.get(firstSeg)
    if (parts.length === 1) {
      addUniq(cands, targetCrate.libPath)
      return cands
    }
    const rest = parts.slice(1).join('/')
    pushRustPaths(targetCrate.srcDir, rest)
    addUniq(cands, targetCrate.libPath)
    return cands
  }

  if (cratesByDir.length > 0) {
    return []
  }
  const slash = spec.replace(/::/g, '/')
  addUniq(cands, slash)
  pushRustPaths(curSrcDir, slash)
  return cands
}

/**
 * 按文件扩展名与导入指示符生成仓内候选相对路径（单一真相源，供静态抽取与缓存重建共用）。
 * 第 3 参兼容旧 `{ goModules, kind }` 与新 `{ workspaceCtx, kind }` 或直接传入 `workspaceCtx`。
 */
export function expandImportCandidates(relFile, specifier, opts = {}) {
  const normFile = posixPath(relFile)
  const ext = normFile.toLowerCase().split('.').pop() ?? ''
  const curDir = pathPosix.dirname(normFile)
  const spec = String(specifier ?? '').trim()
  if (!spec) return []

  const kind = opts?.kind ?? 'import'
  const ws = normalizeWorkspaceCtx(opts)

  if (JS_TS_EXTS.has(ext)) {
    return expandTsJsCandidates(normFile, curDir, spec, ws)
  }

  if (ext === 'py') {
    const dotM = /^(\.+)(.*)$/.exec(spec)
    if (dotM) {
      let base = curDir
      for (let up = 1; up < dotM[1].length; up += 1) base = pathPosix.dirname(base)
      const sub = dotM[2].replace(/\./g, '/')
      const joined = sub ? pathPosix.normalize(base === '.' ? sub : pathPosix.join(base, sub)) : base
      return [joined, `${joined}.py`, `${joined}/__init__.py`]
    }
    const slash = spec.replace(/\./g, '/')
    const parentSlash = slash.includes('/') ? slash.slice(0, slash.lastIndexOf('/')) : ''
    const cands = []
    for (const rootDir of orderedPkgRoots(normFile, ws.pkgRoots)) {
      const p = rootDir ? `${rootDir}/` : ''
      addUniq(cands, `${p}${slash}.py`)
      addUniq(cands, `${p}${slash}/__init__.py`)
      addUniq(cands, `${p}src/${slash}.py`)
      addUniq(cands, `${p}src/${slash}/__init__.py`)
      if (parentSlash) {
        addUniq(cands, `${p}${parentSlash}.py`)
        addUniq(cands, `${p}src/${parentSlash}.py`)
      }
    }
    addUniq(cands, slash)
    return cands
  }

  if (ext === 'go') {
    const cands = [spec, `${spec}/_.go`]
    for (const gm of ws.goModules) {
      if (spec.startsWith(`${gm.mod}/`)) {
        const sub = spec.slice(gm.mod.length + 1)
        const localPkg = gm.dirRel ? `${gm.dirRel}/${sub}` : sub
        cands.unshift(localPkg, `${localPkg}/_.go`)
      }
    }
    if (ws.goModules.length === 0 && /^[^/]+\.[^/]+\/[^/]+\/.+/.test(spec)) {
      const segs = spec.split('/')
      if (segs.length >= 3) cands.unshift(segs.slice(2).join('/'), `${segs.slice(2).join('/')}/_.go`)
      if (segs.length >= 4) cands.unshift(segs.slice(3).join('/'), `${segs.slice(3).join('/')}/_.go`)
    }
    return cands
  }

  if (ext === 'java' || ext === 'kt' || ext === 'kts') {
    const slash = spec.replace(/\./g, '/')
    const parentSlash = slash.includes('/') ? slash.slice(0, slash.lastIndexOf('/')) : ''
    const cands = []
    for (const rootDir of orderedPkgRoots(normFile, ws.pkgRoots)) {
      const p = rootDir ? `${rootDir}/` : ''
      if (ext === 'kt' || ext === 'kts') {
        addUniq(cands, `${p}src/main/kotlin/${slash}.kt`)
        addUniq(cands, `${p}src/main/kotlin/${slash}.kts`)
        addUniq(cands, `${p}src/main/java/${slash}.java`)
        addUniq(cands, `${p}src/main/java/${slash}.kt`)
      } else {
        addUniq(cands, `${p}src/main/java/${slash}.java`)
        addUniq(cands, `${p}src/main/kotlin/${slash}.kt`)
      }
      if (parentSlash) {
        addUniq(cands, `${p}src/main/java/${parentSlash}.java`)
        addUniq(cands, `${p}src/main/kotlin/${parentSlash}.kt`)
      }
    }
    addUniq(cands, slash)
    addUniq(cands, `${slash}.${ext}`)
    return cands
  }

  if (ext === 'rs') {
    return expandRustCandidates(normFile, curDir, spec, kind, ws)
  }

  return [spec]
}

/** 递归展开 Rust 分组 `use` 表达式（支持嵌套 `{a, b::{c, self}, d as e}`）。 */
function expandRustUseTree(expr) {
  const clean = String(expr ?? '').trim().replace(/^::+/, '').replace(/;$/, '').trim()
  if (!clean) return []
  const braceIdx = clean.indexOf('{')
  if (braceIdx === -1) {
    const noAlias = clean.replace(/\s+as\s+[A-Za-z0-9_]+$/i, '').replace(/::\*$/, '').trim()
    return noAlias && noAlias !== '*' ? [noAlias] : []
  }
  const prefix = clean.slice(0, braceIdx).replace(/::\s*$/, '').trim()
  const closeIdx = clean.lastIndexOf('}')
  if (closeIdx <= braceIdx) return []
  const inner = clean.slice(braceIdx + 1, closeIdx)

  const items = []
  let depth = 0
  let start = 0
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]
    if (ch === '{') depth += 1
    else if (ch === '}') depth = Math.max(0, depth - 1)
    else if (ch === ',' && depth === 0) {
      items.push(inner.slice(start, i))
      start = i + 1
    }
  }
  items.push(inner.slice(start))

  const out = []
  for (const rawItem of items) {
    const item = rawItem.trim()
    if (!item || item === '*') continue
    if (item === 'self' || /^self\s+as\s+/i.test(item)) {
      if (prefix) out.push(prefix)
      continue
    }
    for (const sub of expandRustUseTree(item)) {
      out.push(prefix ? `${prefix}::${sub}` : sub)
    }
  }
  return out
}

/**
 * 剥离注释后按语言提取静态导入条目 `{ line, specifier, kind?, candidates }`。
 * 支持 JS/TS、Python、Go、Java/Kotlin、Rust；第 3 参兼容 `goModules[]` 与 `workspaceCtx`。
 */
export function extractImportsForArch(relFile, text, workspaceCtxOrGoModules = []) {
  const results = []
  const ext = posixPath(relFile).toLowerCase().split('.').pop() ?? ''
  const codeLines = stripCodeCommentsLines(text, ext)
  const stripped = codeLines.join('\n')
  const wsOpts = Array.isArray(workspaceCtxOrGoModules)
    ? { goModules: workspaceCtxOrGoModules }
    : { workspaceCtx: workspaceCtxOrGoModules }

  if (JS_TS_EXTS.has(ext)) {
    const patterns = [
      /\b(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g,
      /\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    ]
    for (const re of patterns) {
      for (const m of stripped.matchAll(re)) {
        const spec = m[1].trim()
        if (!spec) continue
        const line = stripped.slice(0, m.index ?? 0).split('\n').length
        results.push({ line, specifier: spec, candidates: expandImportCandidates(relFile, spec, wsOpts) })
      }
    }
    return results
  }

  if (ext === 'py') {
    for (let i = 0; i < codeLines.length; i += 1) {
      const code = codeLines[i].trim()
      if (!code) continue
      const fromM = /^from\s+(\.+[A-Za-z0-9_.]*|[A-Za-z0-9_.]+)\s+import\b/.exec(code)
      if (fromM) {
        const mod = fromM[1]
        results.push({ line: i + 1, specifier: mod, candidates: expandImportCandidates(relFile, mod, wsOpts) })
        continue
      }
      const impM = /^import\s+([A-Za-z0-9_.,\s]+)$/.exec(code)
      if (impM) {
        for (const seg of impM[1].split(',')) {
          const mod = seg.trim().split(/\s+as\s+/i)[0].trim()
          if (!mod) continue
          results.push({ line: i + 1, specifier: mod, candidates: expandImportCandidates(relFile, mod, wsOpts) })
        }
      }
    }
    return results
  }

  if (ext === 'go') {
    let inImportBlock = false
    for (let i = 0; i < codeLines.length; i += 1) {
      const line = codeLines[i].trim()
      if (!line) continue
      if (/^import\s*\($/.test(line)) { inImportBlock = true; continue }
      if (inImportBlock && line === ')') { inImportBlock = false; continue }
      const m = inImportBlock
        ? /^(?:[A-Za-z0-9_.]+\s+)?"([^"]+)"/.exec(line)
        : /^import\s+(?:[A-Za-z0-9_.]+\s+)?"([^"]+)"/.exec(line)
      if (!m) continue
      const spec = m[1].trim()
      results.push({ line: i + 1, specifier: spec, candidates: expandImportCandidates(relFile, spec, wsOpts) })
    }
    return results
  }

  if (ext === 'java' || ext === 'kt' || ext === 'kts') {
    for (let i = 0; i < codeLines.length; i += 1) {
      const m = /^\s*import\s+(?:static\s+)?([A-Za-z0-9_.]+)(?:\.\*)?\s*;?/.exec(codeLines[i])
      if (!m) continue
      const spec = m[1]
      results.push({ line: i + 1, specifier: spec, candidates: expandImportCandidates(relFile, spec, wsOpts) })
    }
    return results
  }

  if (ext === 'rs') {
    for (let i = 0; i < codeLines.length; i += 1) {
      const useStart = /^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+([\s\S]*)$/.exec(codeLines[i])
      if (useStart) {
        const lineNo = i + 1
        let stmt = useStart[1]
        while (!stmt.includes(';') && i + 1 < codeLines.length && stmt.length < 4096) {
          i += 1
          stmt += ` ${codeLines[i].trim()}`
        }
        const semi = stmt.indexOf(';')
        const body = semi >= 0 ? stmt.slice(0, semi) : stmt
        for (const spec of expandRustUseTree(body)) {
          results.push({ line: lineNo, specifier: spec, candidates: expandImportCandidates(relFile, spec, wsOpts) })
        }
        continue
      }
      const modM = /^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+([A-Za-z0-9_]+)\s*;/.exec(codeLines[i])
      if (modM) {
        const name = modM[1]
        results.push({ line: i + 1, specifier: name, kind: 'mod', candidates: expandImportCandidates(relFile, name, { ...wsOpts, kind: 'mod' }) })
      }
    }
  }
  return results
}

/** 按目录分组索引仓内文件列表，加速 Go 包目录及后缀回退解析。 */
export function buildDirFileIndex(fileSet) {
  const dirMap = new Map()
  for (const rel of fileSet ?? []) {
    const norm = posixPath(rel).replace(/^\.\//, '').replace(/^\/+/, '')
    if (!norm) continue
    const dir = pathPosix.dirname(norm)
    if (!dirMap.has(dir)) dirMap.set(dir, [])
    dirMap.get(dir).push(norm)
  }
  for (const list of dirMap.values()) list.sort()
  return dirMap
}

function normCandidate(raw) {
  const clean = posixPath(String(raw ?? '').trim()).replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+$/, '')
  if (!clean || clean === '.' || clean === '..' || clean.startsWith('../')) return ''
  return clean
}

/**
 * 将导入候选列表精确映射到仓内已有文件的相对路径（找不到则返回 `null`）。
 * 兼容 TS ESM `.js -> .ts/.tsx` 映射、无后缀索引补全与 Go 包目录回退。
 */
export function resolveLocalImportTarget(candidates, fileSet, { dirIndex = null } = {}) {
  if (!Array.isArray(candidates) || candidates.length === 0 || !fileSet || fileSet.size === 0) return null
  const idx = dirIndex ?? null

  const lookupGoPkg = (pkgDir) => {
    if (!pkgDir) return null
    const list = idx ? idx.get(pkgDir) : [...fileSet].filter((f) => pathPosix.dirname(f) === pkgDir).sort()
    if (!list || list.length === 0) return null
    const nonTest = list.find((f) => f.endsWith('.go') && !f.endsWith('_test.go'))
    return nonTest ?? list.find((f) => f.endsWith('.go')) ?? null
  }

  for (const raw of candidates) {
    const c = normCandidate(raw)
    if (!c) continue
    if (fileSet.has(c)) return c

    if (c.endsWith('/_.go')) {
      const hit = lookupGoPkg(c.slice(0, -5))
      if (hit) return hit
      continue
    }

    if (/\.(?:js|mjs|cjs)$/i.test(c)) {
      const stem = c.replace(/\.(?:js|mjs|cjs)$/i, '')
      for (const alt of ['.ts', '.tsx', '.mts', '.cts', '.jsx']) {
        if (fileSet.has(`${stem}${alt}`)) return `${stem}${alt}`
      }
    }

    for (const ext of FALLBACK_CODE_EXTS) {
      if (fileSet.has(`${c}${ext}`)) return `${c}${ext}`
    }
    for (const idxFile of INDEX_FILES) {
      const joined = `${c}/${idxFile}`
      if (fileSet.has(joined)) return joined
    }
    const goHit = lookupGoPkg(c)
    if (goHit) return goHit
  }
  return null
}
