/**
 * static-analyzer.mjs —— 零 Token、纯 Node 18+ 增量静态分析器。
 *
 * 复用 `import-graph.mjs`、`symbol-index.mjs` 与 `doc-graph.mjs` 的 `findSccs`，
 * 构建全仓模块导入图、耦合指标（fanIn/fanOut/cycles）与 Git 热度，
 * 增量缓存落盘至 `<gitCommonDir>/project-forge-flow/analysis-cache.json`（零工作区污染）。
 */

import { countLinesFast } from './static-gates.mjs'
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'

import { findSccs } from './doc-graph.mjs'
import {
  BROAD_CODE_EXT_RE, COMMON_SKIP_DIRS, gitLsFilesTextAndCode, gitRunBuffer,
  isMacOsJunkPath, posixPath, readJsonSafe, readTextSafe, withFileLockSync, writeAtomic,
} from './git.mjs'
import { readGitIndexEntriesFast, readGitIndexPathsFast, readHeadFast, resolveCommonGitDir, resolveGitDirFast } from './git-fast.mjs'
import { isCleanWorktreeFast } from './git-status-fast.mjs'
import {
  buildModuleResolutionIndex, extractImportSpecifiers,
  resolveImportWithIndex, resolveWorkspaceImportContext,
} from './import-graph.mjs'
import {
  MAINLINE_MILESTONE_CACHE_LIMIT, MAINLINE_SCAN_LIMIT, MAX_COCHANGE_COMMIT_FILES, TAG_CACHE_LIMIT,
  buildDegradedHistory, buildEmptyMainline, clampMainlineScanLimit, collectGitHistory, collectGitHistorySync,
  gitExecSyncSafe,
} from './static-analyzer-git.mjs'
import {
  extractFileClassEvidence, extractFileErdEvidence, extractFileLifecycleEvidence,
} from './static-evidence-extractors.mjs'
import { isTestOrFixtureFile } from './static-gates-comment-hygiene.mjs'
import { extractSymbols, isSymbolCandidatePath } from './symbol-index.mjs'
import { isNonRuntimeArtifactPath } from './tool-owned.mjs'

export { MAINLINE_SCAN_LIMIT, MAX_COCHANGE_COMMIT_FILES, isNonRuntimeArtifactPath }

export const ANALYSIS_CACHE_SCHEMA_VERSION = 4
export const MAX_ANALYZE_FILE_BYTES = 512 * 1024
const STREAM_CHUNK_BYTES = 64 * 1024
const BINARY_PROBE_BYTES = 8192
export const MAX_ANALYSIS_CACHE_BYTES = 128 * 1024 * 1024
export const COCHANGE_MIN_SHARED = 4
export const COCHANGE_MIN_RATIO = 0.5
const MAX_COCHANGE_PAIRS = 100

/** 分层文件计量：<=512KB 单次直读；>512KB 以 64KB 缓冲流式计行并保留前 512KB 切片标 truncatedAnalysis。 */
export function measureFileMetricsStreaming(absPath, { maxLexBytes = MAX_ANALYZE_FILE_BYTES } = {}) {
  let st
  try { st = statSync(absPath) } catch { return null }
  if (!st.isFile()) return null
  const size = st.size
  if (size === 0) return { text: '', bytes: 0, lineCount: 0, isBinary: false, hasBom: false, truncatedAnalysis: false, analyzedBytes: 0 }
  if (size <= maxLexBytes) {
    try {
      const buf = readFileSync(absPath)
      if (buf.subarray(0, Math.min(BINARY_PROBE_BYTES, buf.length)).includes(0)) {
        return { text: null, bytes: size, lineCount: 0, isBinary: true, hasBom: false, truncatedAnalysis: false, analyzedBytes: 0 }
      }
      const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
      const text = buf.toString('utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
      return { text, bytes: size, lineCount: countLinesFast(text), isBinary: false, hasBom, truncatedAnalysis: false, analyzedBytes: size }
    } catch { return null }
  }
  let fd
  try {
    fd = openSync(absPath, 'r')
    const chunk = Buffer.allocUnsafe(STREAM_CHUNK_BYTES)
    const headChunks = []
    let headCollected = 0
    let totalRead = 0
    let newlineCount = 0
    let lastByte = -1
    let hasBom = false
    let pos = 0
    while (true) {
      const n = readSync(fd, chunk, 0, STREAM_CHUNK_BYTES, pos)
      if (n <= 0) break
      if (pos === 0) hasBom = n >= 3 && chunk[0] === 0xef && chunk[1] === 0xbb && chunk[2] === 0xbf
      if (pos < BINARY_PROBE_BYTES) {
        const probeEnd = Math.min(n, BINARY_PROBE_BYTES - pos)
        for (let i = 0; i < probeEnd; i += 1) {
          if (chunk[i] === 0) return { text: null, bytes: size, lineCount: 0, isBinary: true, hasBom: false, truncatedAnalysis: false, analyzedBytes: 0 }
        }
      }
      if (headCollected < maxLexBytes) {
        const take = Math.min(n, maxLexBytes - headCollected)
        headChunks.push(Buffer.from(chunk.subarray(0, take)))
        headCollected += take
      }
      for (let i = 0; i < n; i += 1) if (chunk[i] === 0x0a) newlineCount += 1
      lastByte = chunk[n - 1]
      totalRead += n
      pos += n
    }
    const lineCount = totalRead === 0 ? 0 : (lastByte === 0x0a ? newlineCount : newlineCount + 1)
    const text = (headChunks.length > 0 ? Buffer.concat(headChunks, headCollected).toString('utf8') : '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
    return { text, bytes: size, lineCount, isBinary: false, hasBom, truncatedAnalysis: true, analyzedBytes: headCollected }
  } catch { return null } finally {
    if (fd !== undefined) try { closeSync(fd) } catch { /* ignore */ }
  }
}

/** 单源判断路径是否应被静态分析排除（委托 `isNonRuntimeArtifactPath`，放行用户自定义 `.agents/` 扩展与 `.github/workflows/`）。 */
export function isStaticAnalysisExcludedPath(rel) {
  return isNonRuntimeArtifactPath(rel, { preserveUserExtensions: true })
}

/**
 * 解析仓外静态分析增量缓存路径：
 * Git 仓落在 `<gitCommonDir>/project-forge-flow/analysis-cache.json`，
 * 非 Git 仓回退 `<repoRoot>/.worktrees/.state/analysis-cache.json`。
 */
export function resolveAnalysisCachePath(repoRoot, cacheRoot = null) {
  const root = resolve(String(cacheRoot || repoRoot || process.cwd()))
  const commonDir = resolveCommonGitDir(root)
  if (commonDir) return join(commonDir, 'project-forge-flow', 'analysis-cache.json')
  return join(root, '.worktrees', '.state', 'analysis-cache.json')
}

function isCodeAnalyzable(rel) {
  const p = posixPath(rel)
  return BROAD_CODE_EXT_RE.test(p) || isSymbolCandidatePath(p)
}

function loadAnalysisCache(cachePath) {
  if (!existsSync(cachePath)) return { files: {}, gitMeta: null, existed: false, recovered: false }
  const raw = readJsonSafe(cachePath, MAX_ANALYSIS_CACHE_BYTES)
  if (!raw || typeof raw !== 'object' || raw.schemaVersion !== ANALYSIS_CACHE_SCHEMA_VERSION || !raw.files || typeof raw.files !== 'object') {
    return { files: {}, gitMeta: null, existed: true, recovered: true }
  }
  const gitMeta = raw.gitMeta && typeof raw.gitMeta === 'object' ? raw.gitMeta : null
  return { files: raw.files, gitMeta, existed: true, recovered: false }
}

function serializeBoundedCache(filesMap, maxBytes = MAX_ANALYSIS_CACHE_BYTES, gitMeta = null) {
  const payloadObj = gitMeta
    ? { schemaVersion: ANALYSIS_CACHE_SCHEMA_VERSION, gitMeta, files: filesMap }
    : { schemaVersion: ANALYSIS_CACHE_SCHEMA_VERSION, files: filesMap }
  const fullPayload = JSON.stringify(payloadObj)
  const fullBytes = Buffer.byteLength(fullPayload, 'utf8')
  if (fullBytes <= maxBytes) return { payload: fullPayload, bytes: fullBytes, truncated: false }
  const metaPart = gitMeta ? `"gitMeta":${JSON.stringify(gitMeta)},` : ''
  const header = `{"schemaVersion":${ANALYSIS_CACHE_SCHEMA_VERSION},${metaPart}"files":{`
  const footer = '}}'
  let curBytes = Buffer.byteLength(header, 'utf8') + Buffer.byteLength(footer, 'utf8')
  const parts = []
  for (const key of Object.keys(filesMap).sort()) {
    const entryStr = `${JSON.stringify(key)}:${JSON.stringify(filesMap[key])}`
    const addBytes = Buffer.byteLength(entryStr, 'utf8') + (parts.length > 0 ? 1 : 0)
    if (curBytes + addBytes > maxBytes) break
    parts.push(entryStr)
    curBytes += addBytes
  }
  if (parts.length === 0) return { payload: null, bytes: fullBytes, truncated: true }
  const bounded = `${header}${parts.join(',')}${footer}`
  return { payload: bounded, bytes: Buffer.byteLength(bounded, 'utf8'), truncated: true }
}

function parseGitIndexBlobShas(lsBuf, diffBuf) {
  const shaMap = new Map()
  const dirtySet = new Set()
  if (lsBuf) {
    for (const tok of lsBuf.toString('utf8').split('\0')) {
      if (!tok) continue
      const tab = tok.indexOf('\t')
      if (tab < 0) continue
      const meta = tok.slice(0, tab).trim().split(/\s+/)
      const sha = meta[1]
      const rel = posixPath(tok.slice(tab + 1)).replace(/^\.\//, '')
      if (rel && sha && /^[0-9a-f]{40,64}$/i.test(sha)) shaMap.set(rel, sha)
    }
  }
  if (diffBuf) {
    for (const tok of diffBuf.toString('utf8').split('\0')) {
      const rel = posixPath(tok).replace(/^\.\//, '')
      if (rel) dirtySet.add(rel)
    }
  }
  return { shaMap, dirtySet }
}

async function readGitIndexBlobShas(repoRoot) {
  if (isCleanWorktreeFast(repoRoot)?.clean) {
    const fastMap = readGitIndexEntriesFast(repoRoot)
    if (fastMap) return { shaMap: fastMap, dirtySet: new Set() }
  }
  const [lsRes, diffRes] = await Promise.all([
    gitRunBuffer(repoRoot, ['--no-optional-locks', 'ls-files', '-s', '-z']),
    gitRunBuffer(repoRoot, ['--no-optional-locks', 'diff', '--no-ext-diff', '--name-only', '-z']),
  ])
  return parseGitIndexBlobShas(lsRes.ok ? lsRes.stdout : null, diffRes.ok ? diffRes.stdout : null)
}

function probeBinarySync(filePath) {
  let fd
  try {
    const st = statSync(filePath)
    if (!st.isFile()) return { exists: false, isBinary: false, size: 0 }
    if (st.size === 0) return { exists: true, isBinary: false, size: 0 }
    const len = Math.min(4096, st.size)
    const buf = Buffer.allocUnsafe(len)
    fd = openSync(filePath, 'r')
    const n = readSync(fd, buf, 0, len, 0)
    for (let i = 0; i < n; i += 1) if (buf[i] === 0) return { exists: true, isBinary: true, size: st.size }
    return { exists: true, isBinary: false, size: st.size }
  } catch {
    return { exists: false, isBinary: false, size: 0 }
  } finally {
    if (fd !== undefined) try { closeSync(fd) } catch { /* ignore */ }
  }
}

function listFilesSync(root, { isGit = true, maxFiles = Infinity } = {}) {
  const files = []
  let truncated = false
  const pushFile = (relPath) => {
    const rel = posixPath(relPath).replace(/^(?:\.\/)+/, '')
    if (!rel || isMacOsJunkPath(rel) || isStaticAnalysisExcludedPath(rel)) return
    const segs = rel.split('/')
    if (segs.slice(0, -1).some((s) => COMMON_SKIP_DIRS.has(s))) return
    const full = join(root, rel)
    const probe = probeBinarySync(full)
    if (!probe.exists) return
    if (files.length >= maxFiles) { truncated = true; return }
    files.push({ rel, name: basename(rel), full, size: probe.size, isBinary: probe.isBinary, isText: !probe.isBinary })
  }

  if (isGit) {
    const fastIdxPaths = isCleanWorktreeFast(root)?.clean ? readGitIndexPathsFast(root) : null
    if (fastIdxPaths) {
      for (const p of [...fastIdxPaths].sort()) { if (truncated) break; pushFile(p) }
      return { files, truncated }
    }
    const res = gitExecSyncSafe(root, ['--no-optional-locks', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], true)
    if (res.ok) {
      for (const p of res.stdout.toString('utf8').split('\0').filter(Boolean).sort()) {
        if (truncated) break
        pushFile(p)
      }
      return { files, truncated }
    }
  }

  const queue = [root]
  while (queue.length > 0 && !truncated) {
    const dir = queue.shift()
    let entries = []
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { continue }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (entry.isSymbolicLink() || isMacOsJunkPath(entry.name)) continue
      const full = join(dir, entry.name)
      const rel = posixPath(relative(root, full))
      if (entry.isDirectory()) {
        if (!COMMON_SKIP_DIRS.has(entry.name) && !isStaticAnalysisExcludedPath(`${rel}/`)) queue.push(full)
      } else if (entry.isFile()) {
        pushFile(rel)
        if (truncated) break
      }
    }
  }
  return { files, truncated }
}

function readGitIndexBlobShasSync(repoRoot) {
  if (isCleanWorktreeFast(repoRoot)?.clean) {
    const fastMap = readGitIndexEntriesFast(repoRoot)
    if (fastMap) return { shaMap: fastMap, dirtySet: new Set() }
  }
  const lsRes = gitExecSyncSafe(repoRoot, ['--no-optional-locks', 'ls-files', '-s', '-z'], true)
  const diffRes = gitExecSyncSafe(repoRoot, ['--no-optional-locks', 'diff', '--no-ext-diff', '--name-only', '-z'], true)
  return parseGitIndexBlobShas(lsRes.ok ? lsRes.stdout : null, diffRes.ok ? diffRes.stdout : null)
}

function isCacheEntryFresh(cached, { blobSha, mtimeMs, size }) {
  if (!cached || typeof cached !== 'object') return false
  if (cached.size !== size) return false
  if (blobSha) return cached.blobSha === blobSha
  return !cached.blobSha && cached.mtimeMs === mtimeMs
}

function resolveAnalysisContext(repoRoot, cacheRoot) {
  const root = resolve(String(repoRoot || process.cwd()))
  const cachePath = resolveAnalysisCachePath(root, cacheRoot)
  if (!existsSync(root)) return { root, cachePath, missing: true }
  const wtGitDir = resolveGitDirFast(root)
  const commonDir = resolveCommonGitDir(root)
  const isGit = Boolean(wtGitDir && existsSync(wtGitDir))
  const headInfo = isGit ? readHeadFast(wtGitDir, commonDir) : null
  const currentHeadSha = headInfo?.oid ?? null
  const isUnborn = Boolean(isGit && headInfo && !currentHeadSha)
  return { root, cachePath, missing: false, isGit, currentHeadSha, isUnborn }
}

function buildEmptyAnalysis(root, cachePath, useCache, { cacheOnly = false } = {}) {
  return {
    repoRoot: root,
    isGit: false,
    cacheHit: false,
    degradedReason: 'missing-repo-root',
    repoFiles: [],
    nodes: [],
    edges: [],
    coupling: {},
    cycles: [],
    churn: {},
    coChanges: [],
    skippedBulkCommits: 0,
    tags: [],
    merges: [],
    mainline: buildEmptyMainline(),
    evidenceCache: {},
    cacheStats: { hits: 0, misses: 0, total: 0, cachePath, useCache, cacheOnly, recovered: false },
  }
}

function computeCoChangePairs({ fileSet, edges, history, cleanChurn }) {
  const pairCounts = history?.pairCounts
  if (!(pairCounts instanceof Map) || pairCounts.size === 0) return []
  const directEdgeSet = new Set()
  for (const e of edges) {
    const key = e.from < e.to ? `${e.from}\0${e.to}` : `${e.to}\0${e.from}`
    directEdgeSet.add(key)
  }
  const commitCounts = history.commitCounts ?? {}
  const out = []
  for (const [key, shared] of pairCounts.entries()) {
    if (shared < COCHANGE_MIN_SHARED) continue
    if (directEdgeSet.has(key)) continue
    const sep = key.indexOf('\0')
    if (sep <= 0) continue
    const a = key.slice(0, sep)
    const b = key.slice(sep + 1)
    if (!fileSet.has(a) || !fileSet.has(b)) continue
    if (isStaticAnalysisExcludedPath(a) || isStaticAnalysisExcludedPath(b)) continue
    if (isTestOrFixtureFile(a) || isTestOrFixtureFile(b)) continue
    const commitsA = Number(commitCounts[a] ?? cleanChurn[a]?.commits ?? 0)
    const commitsB = Number(commitCounts[b] ?? cleanChurn[b]?.commits ?? 0)
    const denom = Math.max(commitsA, commitsB)
    if (denom <= 0) continue
    const ratio = Number((shared / denom).toFixed(3))
    if (ratio < COCHANGE_MIN_RATIO) continue
    out.push({ a, b, shared, ratio, commitsA, commitsB })
  }
  out.sort((x, y) => y.shared - x.shared || y.ratio - x.ratio || x.a.localeCompare(y.a) || x.b.localeCompare(y.b))
  return out.slice(0, MAX_COCHANGE_PAIRS)
}

function buildGraphFromAnalyzedMap(analyzedByRel, workspaceCtx, cleanChurn) {
  const fileSet = new Set(analyzedByRel.keys())
  const moduleIndex = buildModuleResolutionIndex(fileSet, workspaceCtx)
  const adj = new Map()
  const inDeg = new Map()
  const outDeg = new Map()
  for (const rel of fileSet) {
    adj.set(rel, new Set())
    inDeg.set(rel, 0)
    outDeg.set(rel, 0)
  }

  const edges = []
  const seenEdgeKeys = new Set()
  for (const rel of [...fileSet].sort()) {
    const info = analyzedByRel.get(rel)
    for (const imp of info?.imports ?? []) {
      const target = resolveImportWithIndex(rel, imp, moduleIndex, workspaceCtx)
      if (!target || target === rel) continue
      const key = `${rel}\0${target}`
      if (seenEdgeKeys.has(key)) continue
      seenEdgeKeys.add(key)
      adj.get(rel).add(target)
      outDeg.set(rel, (outDeg.get(rel) ?? 0) + 1)
      inDeg.set(target, (inDeg.get(target) ?? 0) + 1)
      edges.push({ from: rel, to: target, specifier: imp.specifier, line: imp.line })
    }
  }

  const rawSccs = findSccs(fileSet, adj)
  const cycles = rawSccs.map((comp, idx) => ({ id: `scc-${idx + 1}`, nodes: comp }))
  const sccByNode = new Map()
  for (const cyc of cycles) {
    for (const n of cyc.nodes) sccByNode.set(n, cyc.id)
  }

  const coupling = {}
  const nodes = []
  for (const rel of [...fileSet].sort()) {
    const info = analyzedByRel.get(rel)
    const sccId = sccByNode.get(rel) ?? null
    const inCycle = sccId !== null
    const fanIn = inDeg.get(rel) ?? 0
    const fanOut = outDeg.get(rel) ?? 0
    const fileChurn = cleanChurn[rel] ?? { commits: 0, lastAt: null }
    coupling[rel] = { fanIn, fanOut, inCycle, sccId }
    nodes.push({
      id: rel,
      relPath: rel,
      lang: info.lang,
      lines: info.metrics?.lines ?? 0,
      bytes: info.metrics?.bytes ?? info.size ?? 0,
      truncatedAnalysis: Boolean(info.truncatedAnalysis),
      symbols: info.symbols ?? [],
      symbolCount: (info.symbols ?? []).length,
      fanIn,
      fanOut,
      inCycle,
      sccId,
      churnCommits: fileChurn.commits,
      lastCommitAt: fileChurn.lastAt,
    })
  }
  return { fileSet, nodes, edges, coupling, cycles }
}

function finalizeAnalysisGraph({
  root, cachePath, isGit, listedFiles, gitIndexState, history, useCache,
  includeGitChurn = true, currentHeadSha = null, preloadedCacheState = null,
}) {
  const validTextFiles = listedFiles.filter((f) => !f.isBinary && !isStaticAnalysisExcludedPath(f.rel))
  const repoFiles = validTextFiles.map((f) => f.rel).sort()
  const codeFiles = validTextFiles.filter((f) => isCodeAnalyzable(f.rel))
  const schemaOnlyFiles = validTextFiles.filter((f) => !isCodeAnalyzable(f.rel) && f.rel.toLowerCase().endsWith('.prisma'))
  const cleanChurn = {}
  for (const [k, v] of Object.entries(history?.churn ?? {})) {
    if (!isStaticAnalysisExcludedPath(k)) cleanChurn[k] = v
  }

  const workspaceCtx = resolveWorkspaceImportContext(root, repoFiles)
  const cacheState = preloadedCacheState ?? (useCache ? loadAnalysisCache(cachePath) : { files: {}, gitMeta: null, existed: false, recovered: false })
  const prevCacheFiles = cacheState.files
  const nextCacheFiles = {}
  const evidenceCache = {}

  let hits = 0
  let misses = 0
  const analyzedByRel = new Map()

  const toEvidenceSlice = (entry) => ({
    classEdges: Array.isArray(entry.classEdges) ? entry.classEdges : [],
    lifecycle: entry.lifecycle ?? null,
    erd: entry.erd ?? null,
  })

  for (const f of codeFiles) {
    let mtimeMs = 0
    let size = f.size
    try {
      const st = statSync(f.full)
      mtimeMs = Math.trunc(st.mtimeMs)
      size = st.size
    } catch { continue }

    const blobSha = isGit && !gitIndexState.dirtySet.has(f.rel)
      ? (gitIndexState.shaMap.get(f.rel) ?? null)
      : null
    const prev = useCache ? prevCacheFiles[f.rel] : null

    if (useCache && isCacheEntryFresh(prev, { blobSha, mtimeMs, size })) {
      hits += 1
      nextCacheFiles[f.rel] = prev
      analyzedByRel.set(f.rel, prev)
      evidenceCache[f.rel] = toEvidenceSlice(prev)
      continue
    }

    misses += 1
    const measured = measureFileMetricsStreaming(f.full, { maxLexBytes: MAX_ANALYZE_FILE_BYTES })
    if (!measured || measured.isBinary || typeof measured.text !== 'string') continue
    const text = measured.text
    const ext = f.rel.includes('.') ? f.rel.split('.').pop().toLowerCase() : ''
    const rawImports = extractImportSpecifiers(f.rel, text)
    const compactImports = rawImports.map((imp) => (
      imp.kind && imp.kind !== 'import'
        ? { specifier: imp.specifier, line: imp.line, kind: imp.kind }
        : { specifier: imp.specifier, line: imp.line }
    ))
    const symInfo = extractSymbols(text, ext)
    const classEdges = extractFileClassEvidence(f.rel, text, ext)
    const lifecycle = extractFileLifecycleEvidence(f.rel, text, ext)
    const erd = extractFileErdEvidence(f.rel, text, ext)
    const entry = {
      blobSha,
      mtimeMs,
      size,
      truncatedAnalysis: measured.truncatedAnalysis,
      imports: compactImports,
      symbols: symInfo.symbols,
      symbolSupported: symInfo.supported,
      lang: symInfo.lang,
      metrics: {
        lines: measured.lineCount,
        bytes: size,
        ext,
      },
      ...(classEdges.length > 0 ? { classEdges } : {}),
      ...(lifecycle ? { lifecycle } : {}),
      ...(erd ? { erd } : {}),
    }
    nextCacheFiles[f.rel] = entry
    analyzedByRel.set(f.rel, entry)
    evidenceCache[f.rel] = toEvidenceSlice(entry)
  }

  // `.prisma` 不属于代码图节点，仅写入缓存与 `evidenceCache` 供 ERD 增量复用，绝不污染 `nodes`/`coupling`/`cycles`
  for (const f of schemaOnlyFiles) {
    let mtimeMs = 0
    let size = f.size
    try {
      const st = statSync(f.full)
      mtimeMs = Math.trunc(st.mtimeMs)
      size = st.size
    } catch { continue }

    const blobSha = isGit && !gitIndexState.dirtySet.has(f.rel)
      ? (gitIndexState.shaMap.get(f.rel) ?? null)
      : null
    const prev = useCache ? prevCacheFiles[f.rel] : null

    if (useCache && isCacheEntryFresh(prev, { blobSha, mtimeMs, size })) {
      hits += 1
      nextCacheFiles[f.rel] = prev
      evidenceCache[f.rel] = toEvidenceSlice(prev)
      continue
    }

    misses += 1
    const measured = measureFileMetricsStreaming(f.full, { maxLexBytes: MAX_ANALYZE_FILE_BYTES })
    if (!measured || measured.isBinary || typeof measured.text !== 'string') continue
    const erd = extractFileErdEvidence(f.rel, measured.text, 'prisma')
    const entry = {
      blobSha,
      mtimeMs,
      size,
      schemaOnly: true,
      truncatedAnalysis: measured.truncatedAnalysis,
      ...(erd ? { erd } : {}),
    }
    nextCacheFiles[f.rel] = entry
    evidenceCache[f.rel] = toEvidenceSlice(entry)
  }

  const { fileSet, nodes, edges, coupling, cycles } = buildGraphFromAnalyzedMap(analyzedByRel, workspaceCtx, cleanChurn)
  const coChanges = computeCoChangePairs({ fileSet, edges, history, cleanChurn })
  const skippedBulkCommits = Number(history?.skippedBulkCommits ?? 0)

  let cacheTruncated = false
  let cacheBytes = 0
  const prevKeys = Object.keys(prevCacheFiles)
  const hasExcludedPrevKeys = prevKeys.some((k) => isStaticAnalysisExcludedPath(k))
  const prevKeysCount = prevKeys.length
  const nextKeysCount = Object.keys(nextCacheFiles).length
  const nextMainline = history?.mainline ?? buildEmptyMainline()
  const nextTags = Array.isArray(history?.tags) ? history.tags.slice(0, TAG_CACHE_LIMIT) : []
  const nextMerges = Array.isArray(history?.merges) ? history.merges.slice(0, MAINLINE_MILESTONE_CACHE_LIMIT) : []
  const nextGitMeta = (isGit && includeGitChurn && currentHeadSha)
    ? {
        headSha: currentHeadSha,
        churn: cleanChurn,
        coChanges,
        skippedBulkCommits,
        mainline: nextMainline,
        tags: nextTags,
        merges: nextMerges,
        cachedAt: new Date().toISOString(),
      }
    : null
  const needGitMetaWrite = Boolean(nextGitMeta && (!cacheState.gitMeta || cacheState.gitMeta.headSha !== currentHeadSha))
  const needMainlineMetaWrite = Boolean(
    nextGitMeta && cacheState.gitMeta && cacheState.gitMeta.headSha === currentHeadSha
    && cacheState.gitMeta.mainline?.scanLimit !== nextGitMeta.mainline?.scanLimit,
  )
  const shouldWriteCache = useCache && (misses > 0 || cacheState.recovered || !cacheState.existed || prevKeysCount !== nextKeysCount || hasExcludedPrevKeys || needGitMetaWrite || needMainlineMetaWrite)
  if (shouldWriteCache && (nextKeysCount > 0 || cacheState.recovered || hasExcludedPrevKeys || needGitMetaWrite || needMainlineMetaWrite)) {
    try {
      withFileLockSync(`${cachePath}.lock`, () => {
        const latestState = cacheState.recovered ? { files: {}, gitMeta: null } : loadAnalysisCache(cachePath)
        const merged = {}
        for (const [k, v] of Object.entries(latestState.files)) {
          if (!isStaticAnalysisExcludedPath(k)) merged[k] = v
        }
        for (const [k, v] of Object.entries(nextCacheFiles)) {
          if (!isStaticAnalysisExcludedPath(k)) merged[k] = v
        }
        const effectiveGitMeta = nextGitMeta ?? latestState.gitMeta ?? null
        const serialized = serializeBoundedCache(merged, MAX_ANALYSIS_CACHE_BYTES, effectiveGitMeta)
        cacheTruncated = serialized.truncated
        cacheBytes = serialized.bytes
        if (serialized.payload !== null) {
          mkdirSync(dirname(cachePath), { recursive: true })
          writeAtomic(cachePath, serialized.payload)
        }
      })
    } catch { /* 仓外缓存写入异常时保持分析结果可读 */ }
  } else if (useCache && existsSync(cachePath)) {
    try { cacheBytes = statSync(cachePath).size } catch { cacheBytes = 0 }
  }

  return {
    repoRoot: root,
    isGit,
    cacheHit: misses === 0 && hits > 0,
    degradedReason: history.degradedReason,
    repoFiles,
    nodes,
    edges,
    coupling,
    cycles,
    churn: cleanChurn,
    coChanges,
    skippedBulkCommits,
    tags: nextTags,
    merges: nextMerges,
    mainline: nextMainline,
    evidenceCache,
    cacheStats: {
      hits,
      misses,
      total: hits + misses,
      cachePath,
      useCache,
      recovered: cacheState.recovered,
      truncated: cacheTruncated,
      cacheBytes,
    },
  }
}

/**
 * 零子进程纯缓存读取入口（`<5ms`）：仅读 `<gitCommonDir>/project-forge-flow/analysis-cache.json`
 * 并内存重建模块图与 `gitMeta`（`churn`/`coChanges`/`mainline`/`tags`/`merges`），缓存缺失时安全返回 `cacheHit: false`。
 */
export function readAnalysisCacheOnlySync(repoRoot, { cacheRoot = null, includeGraph = true } = {}) {
  const root = resolve(String(repoRoot || process.cwd()))
  const cachePath = resolveAnalysisCachePath(root, cacheRoot)
  const cacheState = loadAnalysisCache(cachePath)
  const entries = Object.entries(cacheState.files ?? {}).filter(([rel, info]) => (
    info && typeof info === 'object' && !info.schemaOnly && !isStaticAnalysisExcludedPath(rel)
  ))
  if (!cacheState.existed || cacheState.recovered || entries.length === 0) {
    return {
      repoRoot: root,
      cacheHit: false,
      nodes: [],
      edges: [],
      coupling: {},
      cycles: [],
      churn: {},
      coChanges: [],
      skippedBulkCommits: 0,
      tags: [],
      merges: [],
      mainline: buildEmptyMainline(),
      cacheStats: { hits: 0, misses: 0, total: 0, cachePath, useCache: true, cacheOnly: true, recovered: cacheState.recovered },
    }
  }
  const cleanChurn = {}
  for (const [k, v] of Object.entries(cacheState.gitMeta?.churn ?? {})) {
    if (!isStaticAnalysisExcludedPath(k)) cleanChurn[k] = v
  }
  const coChanges = Array.isArray(cacheState.gitMeta?.coChanges) ? cacheState.gitMeta.coChanges : []
  const metaTail = {
    churn: cleanChurn,
    coChanges,
    skippedBulkCommits: Number(cacheState.gitMeta?.skippedBulkCommits ?? 0),
    headSha: cacheState.gitMeta?.headSha ?? null,
    tags: Array.isArray(cacheState.gitMeta?.tags) ? cacheState.gitMeta.tags : [],
    merges: Array.isArray(cacheState.gitMeta?.merges) ? cacheState.gitMeta.merges : [],
    mainline: cacheState.gitMeta?.mainline && Array.isArray(cacheState.gitMeta.mainline.milestones)
      ? cacheState.gitMeta.mainline
      : buildEmptyMainline(),
  }
  if (!includeGraph) {
    return {
      repoRoot: root,
      cacheHit: true,
      nodes: [],
      edges: [],
      coupling: {},
      cycles: [],
      ...metaTail,
      cacheStats: { hits: entries.length, misses: 0, total: entries.length, cachePath, useCache: true, cacheOnly: true, recovered: false },
    }
  }
  const analyzedByRel = new Map(entries)
  const workspaceCtx = resolveWorkspaceImportContext(root, [])
  const { nodes, edges, coupling, cycles } = buildGraphFromAnalyzedMap(analyzedByRel, workspaceCtx, cleanChurn)
  return {
    repoRoot: root,
    cacheHit: true,
    nodes,
    edges,
    coupling,
    cycles,
    ...metaTail,
    cacheStats: { hits: analyzedByRel.size, misses: 0, total: analyzedByRel.size, cachePath, useCache: true, cacheOnly: true, recovered: false },
  }
}

function resolveCachedMainlineOpts(cacheState, useCache, currentHeadSha, maxMainlineCommits) {
  const scanLimit = clampMainlineScanLimit(maxMainlineCommits)
  const canReuse = Boolean(
    useCache
    && currentHeadSha
    && cacheState?.gitMeta?.headSha === currentHeadSha
    && cacheState.gitMeta.mainline?.scanLimit === scanLimit
    && Array.isArray(cacheState.gitMeta.mainline.milestones),
  )
  return {
    scanLimit,
    cachedMainline: canReuse ? cacheState.gitMeta.mainline : null,
    cachedMerges: canReuse && Array.isArray(cacheState.gitMeta.merges) ? cacheState.gitMeta.merges : null,
  }
}

/**
 * 统一零 Token 增量静态分析入口（异步）：
 * 输出 `{ nodes, edges, coupling, cycles, churn, coChanges, skippedBulkCommits, tags, merges, mainline, cacheStats, repoFiles, isGit, degradedReason }`。
 */
export async function analyzeRepoStatic(repoRoot, {
  useCache = true, cacheRoot = null, includeGitChurn = true, maxChurnCommits = 200, maxMainlineCommits = MAINLINE_SCAN_LIMIT, cacheOnly = false,
} = {}) {
  if (cacheOnly) return readAnalysisCacheOnlySync(repoRoot, { cacheRoot })
  const ctx = resolveAnalysisContext(repoRoot, cacheRoot)
  if (ctx.missing) return buildEmptyAnalysis(ctx.root, ctx.cachePath, useCache)
  const { root, cachePath, isGit, currentHeadSha, isUnborn } = ctx
  const preloadedCacheState = useCache ? loadAnalysisCache(cachePath) : { files: {}, gitMeta: null, existed: false, recovered: false }
  const { scanLimit, cachedMainline, cachedMerges } = resolveCachedMainlineOpts(preloadedCacheState, useCache, currentHeadSha, maxMainlineCommits)
  const [listed, gitIndexState, history] = await Promise.all([
    gitLsFilesTextAndCode(root, { isGit, probeBinary: true, maxFiles: Infinity, excludeFn: isStaticAnalysisExcludedPath }),
    isGit ? readGitIndexBlobShas(root) : Promise.resolve({ shaMap: new Map(), dirtySet: new Set() }),
    (isGit && includeGitChurn && !isUnborn)
      ? collectGitHistory(root, { maxChurnCommits, maxMainlineCommits: scanLimit, cachedMainline, cachedMerges })
      : Promise.resolve(buildDegradedHistory(isGit, isUnborn, scanLimit)),
  ])
  return finalizeAnalysisGraph({
    root, cachePath, isGit, listedFiles: listed.files, gitIndexState, history, useCache,
    includeGitChurn, currentHeadSha, preloadedCacheState,
  })
}

/**
 * 同步零 Token 增量静态分析入口（与 `analyzeRepoStatic` 共享同一缓存与构图管线，供同步投影与 `<5ms` `cacheOnly` 复用）。
 */
export function analyzeRepoStaticSync(repoRoot, {
  useCache = true, cacheRoot = null, includeGitChurn = true, maxChurnCommits = 200, maxMainlineCommits = MAINLINE_SCAN_LIMIT, cacheOnly = false,
} = {}) {
  if (cacheOnly) return readAnalysisCacheOnlySync(repoRoot, { cacheRoot })
  const ctx = resolveAnalysisContext(repoRoot, cacheRoot)
  if (ctx.missing) return buildEmptyAnalysis(ctx.root, ctx.cachePath, useCache)
  const { root, cachePath, isGit, currentHeadSha, isUnborn } = ctx
  const preloadedCacheState = useCache ? loadAnalysisCache(cachePath) : { files: {}, gitMeta: null, existed: false, recovered: false }
  const { scanLimit, cachedMainline, cachedMerges } = resolveCachedMainlineOpts(preloadedCacheState, useCache, currentHeadSha, maxMainlineCommits)
  const listed = listFilesSync(root, { isGit, maxFiles: Infinity })
  const gitIndexState = isGit ? readGitIndexBlobShasSync(root) : { shaMap: new Map(), dirtySet: new Set() }
  const history = (isGit && includeGitChurn && !isUnborn)
    ? collectGitHistorySync(root, { maxChurnCommits, maxMainlineCommits: scanLimit, cachedMainline, cachedMerges })
    : buildDegradedHistory(isGit, isUnborn, scanLimit)
  return finalizeAnalysisGraph({
    root, cachePath, isGit, listedFiles: listed.files, gitIndexState, history, useCache,
    includeGitChurn, currentHeadSha, preloadedCacheState,
  })
}
