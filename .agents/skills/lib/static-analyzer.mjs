/**
 * static-analyzer.mjs —— 零 Token、纯 Node 18+ 增量静态分析器。
 *
 * 复用 `import-graph.mjs`、`symbol-index.mjs` 与 `doc-graph.mjs` 的 `findSccs`，
 * 构建全仓模块导入图、耦合指标（fanIn/fanOut/cycles）与 Git 热度，
 * 增量缓存落盘至 `<gitCommonDir>/project-forge-flow/analysis-cache.json`（零工作区污染）。
 */

import { execFileSync } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'

import { findSccs } from './doc-graph.mjs'
import {
  BROAD_CODE_EXT_RE, COMMON_SKIP_DIRS, gitLsFilesTextAndCode, gitRun, gitRunBuffer,
  isMacOsJunkPath, posixPath, readJsonSafe, readTextSafe, withFileLockSync, writeAtomic,
} from './git.mjs'
import { readGitIndexEntriesFast, readGitIndexPathsFast, readHeadFast, resolveCommonGitDir, resolveGitDirFast } from './git-fast.mjs'
import { isCleanWorktreeFast } from './git-status-fast.mjs'
import {
  buildDirFileIndex, expandImportCandidates, extractImportsForArch,
  resolveLocalImportTarget, resolveWorkspaceImportContext,
} from './import-graph.mjs'
import {
  extractFileClassEvidence, extractFileErdEvidence, extractFileLifecycleEvidence,
} from './static-evidence-extractors.mjs'
import { isTestOrFixtureFile } from './static-gates-comment-hygiene.mjs'
import { extractSymbols, isSymbolCandidatePath } from './symbol-index.mjs'
import { isNonRuntimeArtifactPath } from './tool-owned.mjs'

export { isNonRuntimeArtifactPath }

export const ANALYSIS_CACHE_SCHEMA_VERSION = 3
export const MAX_ANALYZE_FILE_BYTES = 512 * 1024
export const MAX_ANALYSIS_CACHE_BYTES = 128 * 1024 * 1024
export const MAX_COCHANGE_COMMIT_FILES = 30
export const COCHANGE_MIN_SHARED = 4
export const COCHANGE_MIN_RATIO = 0.5
const MAX_COCHANGE_PAIRS = 100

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

function countLinesFast(text) {
  const norm = String(text ?? '').replace(/\r\n/g, '\n')
  if (!norm) return 0
  const parts = norm.split('\n')
  if (parts[parts.length - 1] === '') parts.pop()
  return parts.length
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

function gitExecSyncSafe(cwd, args, asBuffer = false) {
  try {
    const out = execFileSync('git', args, {
      cwd,
      encoding: asBuffer ? 'buffer' : 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 8000,
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
    })
    return { ok: true, stdout: out }
  } catch {
    return { ok: false, stdout: asBuffer ? Buffer.alloc(0) : '' }
  }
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

function parseGitHistoryOutputs(logRes, tagRes) {
  const churn = {}
  const commitCounts = {}
  const pairCounts = new Map()
  const merges = []
  const tags = []
  let skippedBulkCommits = 0
  let degradedReason = null
  if (!logRes.ok) {
    degradedReason = 'git-log-unavailable'
  } else if (logRes.stdout) {
    let curDate = null
    let curFiles = new Set()
    const flushCommit = () => {
      if (curFiles.size === 0) return
      if (curFiles.size > MAX_COCHANGE_COMMIT_FILES) {
        skippedBulkCommits += 1
        curFiles = new Set()
        return
      }
      const eligibleForCoChange = []
      for (const rel of curFiles) {
        if (!churn[rel]) {
          churn[rel] = { commits: 1, lastAt: curDate }
        } else {
          churn[rel].commits += 1
          if (!churn[rel].lastAt && curDate) churn[rel].lastAt = curDate
        }
        commitCounts[rel] = (commitCounts[rel] ?? 0) + 1
        if (!isStaticAnalysisExcludedPath(rel) && !isTestOrFixtureFile(rel)) {
          eligibleForCoChange.push(rel)
        }
      }
      if (eligibleForCoChange.length >= 2) {
        eligibleForCoChange.sort()
        for (let i = 0; i < eligibleForCoChange.length; i += 1) {
          const a = eligibleForCoChange[i]
          for (let j = i + 1; j < eligibleForCoChange.length; j += 1) {
            const key = `${a}\0${eligibleForCoChange[j]}`
            pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1)
          }
        }
      }
      curFiles = new Set()
    }

    for (const rawLine of logRes.stdout.replace(/\r\n/g, '\n').split('\n')) {
      const line = rawLine.trim()
      if (!line) continue
      if (line.startsWith('__PF_C__')) {
        flushCommit()
        const [sha, date, parentsRaw, subject] = line.slice(8).split('\x1f')
        curDate = date || null
        const parents = String(parentsRaw || '').trim().split(/\s+/).filter(Boolean)
        if (parents.length >= 2) {
          merges.push({
            sha: (sha || '').slice(0, 12),
            date: curDate,
            subject: (subject || '').trim(),
            parents: parents.map((p) => p.slice(0, 12)),
          })
        }
        continue
      }
      const rel = posixPath(line).replace(/^\.\//, '')
      if (rel) curFiles.add(rel)
    }
    flushCommit()
  }

  if (tagRes.ok && tagRes.stdout) {
    for (const rawLine of tagRes.stdout.replace(/\r\n/g, '\n').split('\n')) {
      if (!rawLine.trim()) continue
      const [name, date, sha, ...rest] = rawLine.split('\t')
      if (!name) continue
      tags.push({
        name: name.trim(),
        date: (date || '').trim() || null,
        sha: (sha || '').trim() || null,
        subject: rest.join('\t').trim(),
      })
    }
  }

  return { churn, commitCounts, pairCounts, skippedBulkCommits, merges, tags, degradedReason }
}

function buildGitHistoryArgs(maxChurnCommits) {
  const limit = Math.max(1, Math.min(2000, Number(maxChurnCommits) || 200))
  return {
    logArgs: ['--no-optional-locks', 'log', '-n', String(limit), '--name-only', '--format=__PF_C__%H%x1f%aI%x1f%P%x1f%s'],
    tagArgs: ['--no-optional-locks', 'for-each-ref', '--sort=-creatordate', '--format=%(refname:short)%09%(creatordate:iso-strict)%09%(objectname:short)%09%(subject)', 'refs/tags'],
  }
}

async function collectGitHistory(repoRoot, maxChurnCommits) {
  const { logArgs, tagArgs } = buildGitHistoryArgs(maxChurnCommits)
  const [logRes, tagRes] = await Promise.all([gitRun(repoRoot, logArgs), gitRun(repoRoot, tagArgs)])
  return parseGitHistoryOutputs(logRes, tagRes)
}

function collectGitHistorySync(repoRoot, maxChurnCommits) {
  const { logArgs, tagArgs } = buildGitHistoryArgs(maxChurnCommits)
  return parseGitHistoryOutputs(gitExecSyncSafe(repoRoot, logArgs, false), gitExecSyncSafe(repoRoot, tagArgs, false))
}

function buildDegradedHistory(isGit, isUnborn) {
  return {
    churn: {},
    commitCounts: {},
    pairCounts: new Map(),
    skippedBulkCommits: 0,
    merges: [],
    tags: [],
    degradedReason: !isGit ? 'non-git-repo' : (isUnborn ? 'unborn-head' : null),
  }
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
  const dirIndex = buildDirFileIndex(fileSet)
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
      const candidates = Array.isArray(imp.candidates)
        ? imp.candidates
        : expandImportCandidates(rel, imp.specifier, { workspaceCtx, kind: imp.kind })
      const target = resolveLocalImportTarget(candidates, fileSet, { dirIndex })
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
  includeGitChurn = true, currentHeadSha = null,
}) {
  const validTextFiles = listedFiles.filter((f) => !f.isBinary && f.size <= MAX_ANALYZE_FILE_BYTES && !isStaticAnalysisExcludedPath(f.rel))
  const repoFiles = validTextFiles.map((f) => f.rel).sort()
  const codeFiles = validTextFiles.filter((f) => isCodeAnalyzable(f.rel))
  const schemaOnlyFiles = validTextFiles.filter((f) => !isCodeAnalyzable(f.rel) && f.rel.toLowerCase().endsWith('.prisma'))
  const cleanChurn = {}
  for (const [k, v] of Object.entries(history?.churn ?? {})) {
    if (!isStaticAnalysisExcludedPath(k)) cleanChurn[k] = v
  }

  const workspaceCtx = resolveWorkspaceImportContext(root, repoFiles)
  const cacheState = useCache ? loadAnalysisCache(cachePath) : { files: {}, gitMeta: null, existed: false, recovered: false }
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
    const text = readTextSafe(f.full, MAX_ANALYZE_FILE_BYTES)
    if (text === undefined) continue
    const ext = f.rel.includes('.') ? f.rel.split('.').pop().toLowerCase() : ''
    const rawImports = extractImportsForArch(f.rel, text, workspaceCtx)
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
      imports: compactImports,
      symbols: symInfo.symbols,
      symbolSupported: symInfo.supported,
      lang: symInfo.lang,
      metrics: {
        lines: countLinesFast(text),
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
    const text = readTextSafe(f.full, MAX_ANALYZE_FILE_BYTES)
    if (text === undefined) continue
    const erd = extractFileErdEvidence(f.rel, text, 'prisma')
    const entry = {
      blobSha,
      mtimeMs,
      size,
      schemaOnly: true,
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
  const nextGitMeta = (isGit && includeGitChurn && currentHeadSha)
    ? { headSha: currentHeadSha, churn: cleanChurn, coChanges, skippedBulkCommits, cachedAt: new Date().toISOString() }
    : null
  const needGitMetaWrite = Boolean(nextGitMeta && (!cacheState.gitMeta || cacheState.gitMeta.headSha !== currentHeadSha))
  const shouldWriteCache = useCache && (misses > 0 || cacheState.recovered || !cacheState.existed || prevKeysCount !== nextKeysCount || hasExcludedPrevKeys || needGitMetaWrite)
  if (shouldWriteCache && (nextKeysCount > 0 || cacheState.recovered || hasExcludedPrevKeys || needGitMetaWrite)) {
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
    tags: history.tags,
    merges: history.merges,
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
 * 并内存重建模块图与 `gitMeta`（`churn`/`coChanges`），缓存缺失时安全返回 `cacheHit: false`。
 */
export function readAnalysisCacheOnlySync(repoRoot, { cacheRoot = null } = {}) {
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
      cacheStats: { hits: 0, misses: 0, total: 0, cachePath, useCache: true, cacheOnly: true, recovered: cacheState.recovered },
    }
  }
  const analyzedByRel = new Map(entries)
  const cleanChurn = {}
  for (const [k, v] of Object.entries(cacheState.gitMeta?.churn ?? {})) {
    if (!isStaticAnalysisExcludedPath(k)) cleanChurn[k] = v
  }
  const workspaceCtx = resolveWorkspaceImportContext(root, [])
  const { nodes, edges, coupling, cycles } = buildGraphFromAnalyzedMap(analyzedByRel, workspaceCtx, cleanChurn)
  const coChanges = Array.isArray(cacheState.gitMeta?.coChanges) ? cacheState.gitMeta.coChanges : []
  return {
    repoRoot: root,
    cacheHit: true,
    nodes,
    edges,
    coupling,
    cycles,
    churn: cleanChurn,
    coChanges,
    skippedBulkCommits: Number(cacheState.gitMeta?.skippedBulkCommits ?? 0),
    headSha: cacheState.gitMeta?.headSha ?? null,
    cacheStats: { hits: analyzedByRel.size, misses: 0, total: analyzedByRel.size, cachePath, useCache: true, cacheOnly: true, recovered: false },
  }
}

/**
 * 统一零 Token 增量静态分析入口（异步）：
 * 输出 `{ nodes, edges, coupling, cycles, churn, coChanges, skippedBulkCommits, tags, merges, cacheStats, repoFiles, isGit, degradedReason }`。
 */
export async function analyzeRepoStatic(repoRoot, {
  useCache = true, cacheRoot = null, includeGitChurn = true, maxChurnCommits = 200, cacheOnly = false,
} = {}) {
  if (cacheOnly) return readAnalysisCacheOnlySync(repoRoot, { cacheRoot })
  const ctx = resolveAnalysisContext(repoRoot, cacheRoot)
  if (ctx.missing) return buildEmptyAnalysis(ctx.root, ctx.cachePath, useCache)
  const { root, cachePath, isGit, currentHeadSha, isUnborn } = ctx
  const [listed, gitIndexState, history] = await Promise.all([
    gitLsFilesTextAndCode(root, { isGit, probeBinary: true, maxFiles: Infinity, excludeFn: isStaticAnalysisExcludedPath }),
    isGit ? readGitIndexBlobShas(root) : Promise.resolve({ shaMap: new Map(), dirtySet: new Set() }),
    (isGit && includeGitChurn && !isUnborn)
      ? collectGitHistory(root, maxChurnCommits)
      : Promise.resolve(buildDegradedHistory(isGit, isUnborn)),
  ])
  return finalizeAnalysisGraph({
    root, cachePath, isGit, listedFiles: listed.files, gitIndexState, history, useCache,
    includeGitChurn, currentHeadSha,
  })
}

/**
 * 同步零 Token 增量静态分析入口（与 `analyzeRepoStatic` 共享同一缓存与构图管线，供同步投影与 `<5ms` `cacheOnly` 复用）。
 */
export function analyzeRepoStaticSync(repoRoot, {
  useCache = true, cacheRoot = null, includeGitChurn = true, maxChurnCommits = 200, cacheOnly = false,
} = {}) {
  if (cacheOnly) return readAnalysisCacheOnlySync(repoRoot, { cacheRoot })
  const ctx = resolveAnalysisContext(repoRoot, cacheRoot)
  if (ctx.missing) return buildEmptyAnalysis(ctx.root, ctx.cachePath, useCache)
  const { root, cachePath, isGit, currentHeadSha, isUnborn } = ctx
  const listed = listFilesSync(root, { isGit, maxFiles: Infinity })
  const gitIndexState = isGit ? readGitIndexBlobShasSync(root) : { shaMap: new Map(), dirtySet: new Set() }
  const history = (isGit && includeGitChurn && !isUnborn)
    ? collectGitHistorySync(root, maxChurnCommits)
    : buildDegradedHistory(isGit, isUnborn)
  return finalizeAnalysisGraph({
    root, cachePath, isGit, listedFiles: listed.files, gitIndexState, history, useCache,
    includeGitChurn, currentHeadSha,
  })
}
