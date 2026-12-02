/**
 * import-graph.mjs —— 多语言静态导入解析与仓内相对路径目标映射（单一真相源）。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），供 static-gates.mjs（arch-rules）、
 * static-analyzer.mjs（依赖图/耦合度/多图证据）与 repo-map-helpers.mjs 共同复用，杜绝多套导入正则分叉。
 */

import { posix as pathPosix } from 'node:path'

import { posixPath } from './git.mjs'
import { detectImportCyclesWithResolver, evaluateImportSccGate, sccCycleKey } from './import-graph-scc.mjs'
import { resolveGoModulesFromFiles, resolveWorkspaceImportContext } from './import-graph-workspace.mjs'
import { stripCodeCommentsLines } from './static-gates-lexer.mjs'

export { evaluateImportSccGate, resolveWorkspaceImportContext, sccCycleKey }

const JS_TS_EXTS = new Set(['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'mts', 'cts'])
const FALLBACK_CODE_EXTS = ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx', '.mts', '.cts', '.py', '.rs', '.go', '.java', '.kt', '.kts']
const INDEX_FILES = ['index.ts', 'index.tsx', 'index.js', 'index.mjs', 'index.cjs', 'index.jsx', '__init__.py', 'mod.rs']

/** 读取仓库根 `go.mod` 与 `go.work` 声明的本地 Go 模块前缀映射。 */
export function resolveGoModules(repoRoot) {
  return resolveGoModulesFromFiles(repoRoot, [])
}

function normalizeWorkspaceCtx(ctxOrOpts) {
  if (!ctxOrOpts) {
    return { goModules: [], pkgRoots: [], pyRoots: null, jvmRoots: null, nodeRoots: null, rustCrates: null, tsWorkspace: null }
  }
  if (Array.isArray(ctxOrOpts)) {
    return { goModules: ctxOrOpts, pkgRoots: [], pyRoots: null, jvmRoots: null, nodeRoots: null, rustCrates: null, tsWorkspace: null }
  }
  const ws = (ctxOrOpts.workspaceCtx && typeof ctxOrOpts.workspaceCtx === 'object') ? ctxOrOpts.workspaceCtx : ctxOrOpts
  const goModules = Array.isArray(ws.goModules)
    ? ws.goModules
    : (Array.isArray(ctxOrOpts.goModules) ? ctxOrOpts.goModules : [])
  return {
    goModules,
    pkgRoots: Array.isArray(ws.pkgRoots) ? ws.pkgRoots : [],
    pyRoots: Array.isArray(ws.pyRoots) ? ws.pyRoots : null,
    jvmRoots: Array.isArray(ws.jvmRoots) ? ws.jvmRoots : null,
    nodeRoots: Array.isArray(ws.nodeRoots) ? ws.nodeRoots : null,
    rustCrates: ws.rustCrates ?? null,
    tsWorkspace: ws.tsWorkspace ?? null,
  }
}

function findEnclosingDir(normFile, dirs) {
  for (const d of dirs) {
    if (!d) return ''
    if (normFile === d || normFile.startsWith(`${d}/`)) return d
  }
  return null
}

function orderedEcoRoots(normFile, ecoRoots) {
  const seen = new Set()
  const out = []
  const enc = findEnclosingDir(normFile, ecoRoots)
  if (enc !== null) { seen.add(enc); out.push(enc) }
  for (const r of ecoRoots) {
    if (!seen.has(r)) { seen.add(r); out.push(r) }
  }
  if (!seen.has('')) out.push('')
  return out
}

function lookupTsPackage(packages, spec) {
  if (!packages || packages.size === 0) return null
  if (packages.has(spec)) return { exact: true, info: packages.get(spec), sub: '' }
  const firstSlash = spec.indexOf('/')
  if (firstSlash <= 0) return null
  if (spec.startsWith('@')) {
    const secondSlash = spec.indexOf('/', firstSlash + 1)
    if (secondSlash <= 0) return null
    const pkgName = spec.slice(0, secondSlash)
    if (packages.has(pkgName)) return { exact: false, info: packages.get(pkgName), sub: spec.slice(secondSlash + 1) }
    return null
  }
  const pkgName = spec.slice(0, firstSlash)
  if (packages.has(pkgName)) return { exact: false, info: packages.get(pkgName), sub: spec.slice(firstSlash + 1) }
  return null
}

function expandTsJsCandidates(normFile, curDir, spec, ws, preMatchedCfg = undefined, preEncNode = undefined) {
  if (spec.startsWith('.')) {
    const base = pathPosix.normalize(pathPosix.join(curDir, spec))
    return [
      base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, `${base}.cjs`,
      `${base}/index.ts`, `${base}/index.tsx`, `${base}/index.js`, `${base}/index.mjs`,
    ]
  }
  const cands = []
  const seen = new Set()
  const add = (val) => { if (val && !seen.has(val)) { seen.add(val); cands.push(val) } }
  const tsWs = ws.tsWorkspace
  const pkgHit = lookupTsPackage(tsWs?.packages, spec)
  if (pkgHit) {
    if (pkgHit.exact) {
      for (const ep of pkgHit.info.entryCandidates) add(ep)
    } else {
      const p = pkgHit.info.dirRel ? `${pkgHit.info.dirRel}/` : ''
      add(`${p}src/${pkgHit.sub}`)
      add(`${p}${pkgHit.sub}`)
    }
  }
  const matchedCfg = preMatchedCfg !== undefined
    ? preMatchedCfg
    : (tsWs?.tsconfigs?.find((cfg) => !cfg.dirRel || normFile.startsWith(`${cfg.dirRel}/`)) ?? null)
  if (matchedCfg) {
    const baseP = matchedCfg.baseUrlRel ? `${matchedCfg.baseUrlRel}/` : ''
    for (const rule of matchedCfg.paths) {
      if (rule.hasWildcard) {
        if (spec.startsWith(rule.prefix) && spec.endsWith(rule.suffix) && spec.length >= rule.prefix.length + rule.suffix.length) {
          const matchedMid = spec.slice(rule.prefix.length, spec.length - rule.suffix.length)
          for (const t of rule.targets) add(pathPosix.normalize(`${baseP}${t.replace('*', matchedMid).replace(/^\.\//, '')}`))
        }
      } else if (spec === rule.pattern) {
        for (const t of rule.targets) add(pathPosix.normalize(`${baseP}${t.replace(/^\.\//, '')}`))
      }
    }
    if (matchedCfg.hasBaseUrl) add(pathPosix.normalize(`${baseP}${spec}`))
  }
  if (spec.startsWith('@/')) {
    const rest = spec.slice(2)
    const enc = preEncNode !== undefined ? preEncNode : findEnclosingDir(normFile, ws.nodeRoots ?? ws.pkgRoots)
    if (enc) {
      add(`${enc}/src/${rest}`)
      add(`${enc}/${rest}`)
    }
    add(`src/${rest}`)
  }
  add(spec)
  return cands
}

function expandRustCandidates(normFile, curDir, spec, kind, ws, preResolvedCrate = undefined) {
  const cands = []
  const seen = new Set()
  const add = (val) => { if (val && !seen.has(val)) { seen.add(val); cands.push(val) } }
  const fileBase = pathPosix.basename(normFile)
  const fileStem = fileBase.replace(/\.rs$/i, '')
  const isModRootFile = fileBase === 'lib.rs' || fileBase === 'main.rs' || fileBase === 'mod.rs'
  const modSubDir = isModRootFile
    ? (curDir === '.' ? '' : curDir)
    : (curDir === '.' ? fileStem : pathPosix.join(curDir, fileStem))

  if (kind === 'mod') {
    if (modSubDir) {
      add(`${modSubDir}/${spec}.rs`)
      add(`${modSubDir}/${spec}/mod.rs`)
    }
    const sibling = curDir === '.' ? spec : pathPosix.join(curDir, spec)
    add(`${sibling}.rs`)
    add(`${sibling}/mod.rs`)
    return cands
  }

  const pushRustPaths = (baseDir, slashPath) => {
    const cleanSlash = slashPath.replace(/^\/+|\/+$/g, '')
    if (!cleanSlash) return
    const p = baseDir ? `${baseDir}/` : ''
    const parentSlash = cleanSlash.includes('/') ? cleanSlash.slice(0, cleanSlash.lastIndexOf('/')) : ''
    add(`${p}${cleanSlash}.rs`)
    add(`${p}${cleanSlash}/mod.rs`)
    if (parentSlash) {
      add(`${p}${parentSlash}.rs`)
      add(`${p}${parentSlash}/mod.rs`)
    }
  }

  const cratesByDir = ws.rustCrates?.byDir ?? []
  const curCrate = preResolvedCrate !== undefined
    ? preResolvedCrate
    : cratesByDir.find((c) => !c.dirRel || normFile === c.dirRel || normFile.startsWith(`${c.dirRel}/`))
  const curSrcDir = curCrate ? curCrate.srcDir : 'src'

  if (spec.startsWith('crate::')) {
    const rest = spec.slice('crate::'.length).replace(/::/g, '/')
    pushRustPaths(curSrcDir, rest)
    if (curCrate?.libPath) add(curCrate.libPath)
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
    else if (base) { add(`${base}.rs`); add(`${base}/mod.rs`) }
    return cands
  }

  const parts = spec.split('::').filter(Boolean)
  const firstSeg = parts[0] ?? ''
  if (ws.rustCrates?.byName?.has(firstSeg)) {
    const targetCrate = ws.rustCrates.byName.get(firstSeg)
    if (parts.length === 1) {
      add(targetCrate.libPath)
      return cands
    }
    const rest = parts.slice(1).join('/')
    pushRustPaths(targetCrate.srcDir, rest)
    add(targetCrate.libPath)
    return cands
  }

  if (cratesByDir.length > 0) return []
  const slash = spec.replace(/::/g, '/')
  add(slash)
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
    const seen = new Set()
    const add = (val) => { if (val && !seen.has(val)) { seen.add(val); cands.push(val) } }
    for (const rootDir of orderedEcoRoots(normFile, ws.pyRoots ?? ws.pkgRoots)) {
      const p = rootDir ? `${rootDir}/` : ''
      add(`${p}${slash}.py`)
      add(`${p}${slash}/__init__.py`)
      add(`${p}src/${slash}.py`)
      add(`${p}src/${slash}/__init__.py`)
      if (parentSlash) {
        add(`${p}${parentSlash}.py`)
        add(`${p}src/${parentSlash}.py`)
      }
    }
    add(slash)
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
    const seen = new Set()
    const add = (val) => { if (val && !seen.has(val)) { seen.add(val); cands.push(val) } }
    for (const rootDir of orderedEcoRoots(normFile, ws.jvmRoots ?? ws.pkgRoots)) {
      const p = rootDir ? `${rootDir}/` : ''
      if (ext === 'kt' || ext === 'kts') {
        add(`${p}src/main/kotlin/${slash}.kt`)
        add(`${p}src/main/kotlin/${slash}.kts`)
        add(`${p}src/main/java/${slash}.java`)
        add(`${p}src/main/java/${slash}.kt`)
      } else {
        add(`${p}src/main/java/${slash}.java`)
        add(`${p}src/main/kotlin/${slash}.kt`)
      }
      if (parentSlash) {
        add(`${p}src/main/java/${parentSlash}.java`)
        add(`${p}src/main/kotlin/${parentSlash}.kt`)
      }
    }
    add(slash)
    add(`${slash}.${ext}`)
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

function buildLineOffsets(text) {
  const offsets = [0]
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) offsets.push(i + 1)
  }
  return offsets
}

function offsetToLine(offsets, index) {
  let lo = 0
  let hi = offsets.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    if (offsets[mid] <= index) lo = mid + 1
    else hi = mid - 1
  }
  return hi + 1
}

/**
 * 零候选分配静态导入指示符抽取器：返回 `{ line, specifier, kind? }[]`。
 * 供 `static-analyzer.mjs` 扫描期直调，彻底消除热路径候选数组膨胀。
 */
export function extractImportSpecifiers(relFile, text) {
  const results = []
  const ext = posixPath(relFile).toLowerCase().split('.').pop() ?? ''
  const codeLines = stripCodeCommentsLines(text, ext)

  if (JS_TS_EXTS.has(ext)) {
    const stripped = codeLines.join('\n')
    const lineOffsets = buildLineOffsets(stripped)
    const patterns = [
      /\b(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g,
      /\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    ]
    for (const re of patterns) {
      for (const m of stripped.matchAll(re)) {
        const spec = m[1].trim()
        if (!spec) continue
        results.push({ line: offsetToLine(lineOffsets, m.index ?? 0), specifier: spec })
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
        results.push({ line: i + 1, specifier: fromM[1] })
        continue
      }
      const impM = /^import\s+([A-Za-z0-9_.,\s]+)$/.exec(code)
      if (impM) {
        for (const seg of impM[1].split(',')) {
          const mod = seg.trim().split(/\s+as\s+/i)[0].trim()
          if (mod) results.push({ line: i + 1, specifier: mod })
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
      if (spec) results.push({ line: i + 1, specifier: spec })
    }
    return results
  }

  if (ext === 'java' || ext === 'kt' || ext === 'kts') {
    for (let i = 0; i < codeLines.length; i += 1) {
      const m = /^\s*import\s+(?:static\s+)?([A-Za-z0-9_.]+)(?:\.\*)?\s*;?/.exec(codeLines[i])
      if (m) results.push({ line: i + 1, specifier: m[1] })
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
          results.push({ line: lineNo, specifier: spec })
        }
        continue
      }
      const modM = /^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+([A-Za-z0-9_]+)\s*;/.exec(codeLines[i])
      if (modM) {
        results.push({ line: i + 1, specifier: modM[1], kind: 'mod' })
      }
    }
  }
  return results
}

/**
 * 剥离注释后按语言提取静态导入条目 `{ line, specifier, kind?, candidates }`。
 * `candidates` 采用可枚举懒求值 getter，100% 兼容外部调用方同时消除热路径无用展开。
 */
export function extractImportsForArch(relFile, text, workspaceCtxOrGoModules = []) {
  const wsOpts = Array.isArray(workspaceCtxOrGoModules)
    ? { goModules: workspaceCtxOrGoModules }
    : { workspaceCtx: workspaceCtxOrGoModules }
  return extractImportSpecifiers(relFile, text).map((imp) => {
    const entry = imp.kind ? { line: imp.line, specifier: imp.specifier, kind: imp.kind } : { line: imp.line, specifier: imp.specifier }
    let cached = null
    Object.defineProperty(entry, 'candidates', {
      enumerable: true,
      configurable: true,
      get() {
        if (cached === null) {
          cached = expandImportCandidates(relFile, imp.specifier, imp.kind ? { ...wsOpts, kind: imp.kind } : wsOpts)
        }
        return cached
      },
    })
    return entry
  })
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

function resolveFileInSet(raw, fileSet, lookupGoDir = null) {
  const c = normCandidate(raw)
  if (!c) return null
  if (fileSet.has(c)) return c
  if (c.endsWith('/_.go')) return lookupGoDir ? lookupGoDir(c.slice(0, -5)) : null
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
    if (fileSet.has(`${c}/${idxFile}`)) return `${c}/${idxFile}`
  }
  return lookupGoDir ? lookupGoDir(c) : null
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
    return list.find((f) => f.endsWith('.go') && !f.endsWith('_test.go')) ?? list.find((f) => f.endsWith('.go')) ?? null
  }
  for (const raw of candidates) {
    const hit = resolveFileInSet(raw, fileSet, lookupGoPkg)
    if (hit) return hit
  }
  return null
}

function lookupDirAncestor(dirRel, container, cache, isMap = false) {
  if (cache.has(dirRel)) return cache.get(dirRel)
  let cur = dirRel === '.' ? '' : dirRel
  let found = null
  while (cur) {
    if (container.has(cur)) { found = isMap ? container.get(cur) : cur; break }
    const slash = cur.lastIndexOf('/')
    cur = slash >= 0 ? cur.slice(0, slash) : ''
  }
  if (found === null && container.has('')) found = isMap ? container.get('') : ''
  cache.set(dirRel, found)
  return found
}

function pickBestCandidate(hits, encRoot, preferExt = null) {
  if (!hits || hits.length === 0) return null
  if (hits.length === 1) return hits[0]
  const prefix = encRoot ? `${encRoot}/` : ''
  let best = hits[0]
  let bestScore = -1
  for (const h of hits) {
    let score = 0
    if (encRoot && h.startsWith(prefix)) score += 4
    else if (encRoot === '' && !h.includes('/')) score += 2
    if (preferExt && h.endsWith(preferExt)) score += 1
    if (score > bestScore) { bestScore = score; best = h }
  }
  return best
}

/**
 * 单趟扫描 `fileSet` 构建按语言反向 O(1) 模块解析索引，将多栈大仓构图复杂度收敛为 `O(F + I)`。
 */
export function buildModuleResolutionIndex(fileSet, workspaceCtx = null) {
  const ws = normalizeWorkspaceCtx(workspaceCtx)
  const pyRootSet = new Set(ws.pyRoots ?? ws.pkgRoots)
  const jvmRootSet = new Set(ws.jvmRoots ?? ws.pkgRoots)
  const nodeRootSet = new Set(ws.nodeRoots ?? ws.pkgRoots)
  const pyRootByDir = new Map()
  const jvmRootByDir = new Map()
  const nodeRootByDir = new Map()

  const tsconfigExact = new Map()
  for (const cfg of ws.tsWorkspace?.tsconfigs ?? []) tsconfigExact.set(cfg.dirRel, cfg)
  const tsconfigByDir = new Map()

  const crateExact = new Map()
  for (const cr of ws.rustCrates?.byDir ?? []) crateExact.set(cr.dirRel, cr)
  const crateByDir = new Map()

  const goDirEntry = new Map()
  const pyModuleMap = new Map()
  const jvmClassMap = new Map()
  const pushMap = (map, key, val) => {
    if (!key) return
    let arr = map.get(key)
    if (!arr) { arr = [val]; map.set(key, arr); return }
    if (!arr.includes(val)) arr.push(val)
  }

  for (const rel of fileSet ?? []) {
    const dot = rel.lastIndexOf('.')
    if (dot < 0) continue
    const ext = rel.slice(dot + 1).toLowerCase()

    if (ext === 'go') {
      const slash = rel.lastIndexOf('/')
      const dir = slash >= 0 ? rel.slice(0, slash) : ''
      const cur = goDirEntry.get(dir)
      if (!cur) {
        goDirEntry.set(dir, rel)
      } else {
        const curIsTest = cur.endsWith('_test.go')
        const relIsTest = rel.endsWith('_test.go')
        if ((curIsTest && !relIsTest) || (curIsTest === relIsTest && rel < cur)) {
          goDirEntry.set(dir, rel)
        }
      }
      continue
    }

    if (ext === 'py') {
      const slash = rel.lastIndexOf('/')
      const dir = slash >= 0 ? rel.slice(0, slash) : ''
      const encPy = lookupDirAncestor(dir, pyRootSet, pyRootByDir)
      const addPySub = (subRel) => {
        const stem = subRel.slice(0, -3)
        pushMap(pyModuleMap, stem, rel)
        if (stem.endsWith('/__init__')) pushMap(pyModuleMap, stem.slice(0, -9), rel)
        if (subRel.startsWith('src/')) {
          const srcStem = stem.slice(4)
          pushMap(pyModuleMap, srcStem, rel)
          if (srcStem.endsWith('/__init__')) pushMap(pyModuleMap, srcStem.slice(0, -9), rel)
        }
      }
      addPySub(rel)
      if (encPy && rel.startsWith(`${encPy}/`)) addPySub(rel.slice(encPy.length + 1))
      continue
    }

    if (ext === 'java' || ext === 'kt' || ext === 'kts') {
      const noExt = rel.slice(0, dot)
      const srcMainM = /(?:^|\/)src\/main\/(?:java|kotlin)\/(.+)$/.exec(noExt)
      if (srcMainM) pushMap(jvmClassMap, srcMainM[1], rel)
      pushMap(jvmClassMap, noExt, rel)
    }
  }

  return {
    fileSet,
    goDirEntry,
    pyModuleMap,
    jvmClassMap,
    pyRootSet,
    jvmRootSet,
    nodeRootSet,
    pyRootByDir,
    jvmRootByDir,
    nodeRootByDir,
    tsconfigExact,
    tsconfigByDir,
    crateExact,
    crateByDir,
  }
}

/**
 * 基于 `buildModuleResolutionIndex` 执行 O(1) 语言感知本地导入解析（外部包直接返回 `null`）。
 */
export function resolveImportWithIndex(relFile, imp, moduleIndex, workspaceCtx = null) {
  if (!moduleIndex?.fileSet || moduleIndex.fileSet.size === 0) return null
  const spec = String(imp?.specifier ?? '').trim()
  if (!spec) return null
  const normFile = posixPath(relFile)
  const dot = normFile.lastIndexOf('.')
  const ext = dot >= 0 ? normFile.slice(dot + 1).toLowerCase() : ''
  const slashIdx = normFile.lastIndexOf('/')
  const curDir = slashIdx >= 0 ? normFile.slice(0, slashIdx) : '.'
  const ws = normalizeWorkspaceCtx(workspaceCtx)
  const { fileSet, goDirEntry } = moduleIndex

  if (JS_TS_EXTS.has(ext)) {
    if (spec.startsWith('.')) {
      const base = pathPosix.normalize(curDir === '.' ? spec : `${curDir}/${spec}`)
      return resolveFileInSet(base, fileSet)
    }
    const matchedCfg = lookupDirAncestor(curDir, moduleIndex.tsconfigExact, moduleIndex.tsconfigByDir, true)
    const encNode = spec.startsWith('@/') ? lookupDirAncestor(curDir, moduleIndex.nodeRootSet, moduleIndex.nodeRootByDir) : null
    for (const cand of expandTsJsCandidates(normFile, curDir, spec, ws, matchedCfg, encNode)) {
      const hit = resolveFileInSet(cand, fileSet)
      if (hit) return hit
    }
    return null
  }

  if (ext === 'py') {
    const dotM = /^(\.+)(.*)$/.exec(spec)
    if (dotM) {
      let base = curDir
      for (let up = 1; up < dotM[1].length; up += 1) base = pathPosix.dirname(base)
      const sub = dotM[2].replace(/\./g, '/')
      const joined = sub ? pathPosix.normalize(base === '.' ? sub : `${base}/${sub}`) : base
      for (const c of [joined, `${joined}.py`, `${joined}/__init__.py`]) {
        if (fileSet.has(c)) return c
      }
      return null
    }
    const slash = spec.replace(/\./g, '/')
    const encPy = lookupDirAncestor(curDir, moduleIndex.pyRootSet, moduleIndex.pyRootByDir)
    const direct = moduleIndex.pyModuleMap.get(slash)
    if (direct) return pickBestCandidate(direct, encPy)
    const lastSlash = slash.lastIndexOf('/')
    if (lastSlash > 0) {
      const parent = moduleIndex.pyModuleMap.get(slash.slice(0, lastSlash))
      if (parent) return pickBestCandidate(parent, encPy)
    }
    return fileSet.has(slash) ? slash : null
  }

  if (ext === 'go') {
    for (const gm of ws.goModules) {
      if (spec.startsWith(`${gm.mod}/`)) {
        const sub = spec.slice(gm.mod.length + 1)
        const localPkg = gm.dirRel ? `${gm.dirRel}/${sub}` : sub
        if (fileSet.has(localPkg)) return localPkg
        const hit = goDirEntry.get(localPkg)
        if (hit) return hit
      }
    }
    if (ws.goModules.length === 0 && /^[^/]+\.[^/]+\/[^/]+\/.+/.test(spec)) {
      const segs = spec.split('/')
      if (segs.length >= 4) {
        const hit = goDirEntry.get(segs.slice(3).join('/'))
        if (hit) return hit
      }
      if (segs.length >= 3) {
        const hit = goDirEntry.get(segs.slice(2).join('/'))
        if (hit) return hit
      }
    }
    return fileSet.has(spec) ? spec : (goDirEntry.get(spec) ?? null)
  }

  if (ext === 'java' || ext === 'kt' || ext === 'kts') {
    const slash = spec.replace(/\./g, '/')
    const encJvm = lookupDirAncestor(curDir, moduleIndex.jvmRootSet, moduleIndex.jvmRootByDir)
    const preferExt = ext === 'java' ? '.java' : '.kt'
    const direct = moduleIndex.jvmClassMap.get(slash)
    if (direct) return pickBestCandidate(direct, encJvm, preferExt)
    const lastSlash = slash.lastIndexOf('/')
    if (lastSlash > 0) {
      const parent = moduleIndex.jvmClassMap.get(slash.slice(0, lastSlash))
      if (parent) return pickBestCandidate(parent, encJvm, preferExt)
    }
    return fileSet.has(slash) ? slash : (fileSet.has(`${slash}.${ext}`) ? `${slash}.${ext}` : null)
  }

  if (ext === 'rs') {
    const curCrate = lookupDirAncestor(curDir, moduleIndex.crateExact, moduleIndex.crateByDir, true)
    const cands = expandRustCandidates(normFile, curDir, spec, imp?.kind ?? 'import', ws, curCrate)
    for (const c of cands) {
      if (fileSet.has(c)) return c
    }
    return null
  }

  return resolveFileInSet(spec, fileSet, (d) => goDirEntry.get(d) ?? null)
}
export const detectMultiLangImportCycles = (repoRoot, files, opts = {}) => detectImportCyclesWithResolver({ repoRoot, files, ...opts, extractImports: extractImportsForArch, buildIndex: buildModuleResolutionIndex, resolveImport: resolveImportWithIndex, workspaceCtx: opts.workspaceCtx ?? resolveWorkspaceImportContext(repoRoot, files) })
