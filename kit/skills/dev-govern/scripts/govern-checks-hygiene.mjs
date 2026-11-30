/**
 * govern-checks-hygiene.mjs —— 从 `govern-checks.mjs` 拆出的工作树四态巡检、清单校验与未忽略输出目录检测。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块与 `kit/skills/lib/`）。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import { MEDIA_ASSET_EXT_RE } from '../../lib/ecosystem-registry.mjs'
import { findCommandMissingNodeScripts } from '../../lib/doc-facts.mjs'
import {
  FEATURE_MAP_REL, detectScratchSolidificationHints, evaluateToolStaleness,
  readFeatureMap, readFeatureMapRaw, readFeatureMapStatus, validateFeatureMap,
  validateFeatureMapTopology,
} from '../../lib/feature-map.mjs'
import {
  COMMON_OUTPUT_DIRS, canonicalPath, gitRun, gitRunBuffer, inspectBranchMergeState,
  isInsideDir, isMacOsJunkPath, parseWorktreeListPorcelain, posixPath, readJsonSafe,
  readTextSafe, samePath, sha256Text,
} from '../../lib/git.mjs'
import { isCleanWorktreeFast, readWorktreeListFast } from '../../lib/git-status-fast.mjs'
import { listTaskLedgers } from '../../lib/ledger.mjs'
import { isAllowedExtensionPath } from '../../lib/overlay.mjs'
import { isMechanicalPlaceholderDescription } from '../../lib/module-doc-extract.mjs'
import { ARCHITECTURE_MAP_REL, verifyArchitectureMapSync } from '../../lib/architecture-map.mjs'
import { readAnalysisCacheOnlySync } from '../../lib/static-analyzer.mjs'
import { buildLexedViews } from '../../lib/static-gates-lexer.mjs'
import { PF_MANIFEST_REL } from '../../lib/tool-owned.mjs'

const OUTPUT_DIRS = [...COMMON_OUTPUT_DIRS, '.worktrees']
const MOCK_HELPER_FILE_RE = /(?:^|\/)(?:mock_[^/]+|[^/]+_mock)\.[^/]+$/i
const MOCK_HELPER_FN_RE = /\b(?:(?:async\s+)?function\s+mock_\w+|(?:const|let|var)\s+mock_\w+\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$]\w*)\s*=>|(?:def|async\s+def|fn|func)\s+mock_\w+\s*\()|^\s*(?:(?:public|private|protected|static|async|export)\s+)*mock_\w+\s*\(/

function stripYamlCommentLine(rawLine) {
  let quote = ''
  for (let i = 0; i < rawLine.length; i += 1) {
    const ch = rawLine[i]
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < rawLine.length) { i += 1; continue }
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '\'' || ch === '"') { quote = ch; continue }
    if (ch === '#' && (i === 0 || /\s/.test(rawLine[i - 1]))) return rawLine.slice(0, i)
  }
  return rawLine
}

/** 精准核验 GitHub Actions workflow 是否在 `on:` 触发 `pull_request_target` 且同一 step 内检出 `github.event.pull_request.head`。 */
export function hasUnsafePullRequestTargetCheckout(yamlText) {
  const lines = String(yamlText ?? '').replace(/\r\n/g, '\n').split('\n').map((l) => stripYamlCommentLine(l))
  let hasPrTargetTrigger = false
  let inOnBlock = false
  let onIndent = -1
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const indent = line.length - line.trimStart().length
    if (inOnBlock && indent <= onIndent) inOnBlock = false
    const onMatch = /^['"]?on['"]?\s*:\s*(.*)$/.exec(trimmed)
    if (onMatch && indent === 0) {
      const rest = onMatch[1].trim()
      if (/\bpull_request_target\b/.test(rest)) { hasPrTargetTrigger = true; break }
      if (!rest) { inOnBlock = true; onIndent = indent }
      continue
    }
    if (inOnBlock && /^(?:-\s+)?['"]?pull_request_target['"]?(?:\s*:|$)/.test(trimmed)) { hasPrTargetTrigger = true; break }
  }
  if (!hasPrTargetTrigger) return false
  let inSteps = false
  let stepsIndent = -1
  let curStepLines = []
  const flushStep = () => {
    if (curStepLines.length === 0) return false
    const joined = curStepLines.join('\n')
    curStepLines = []
    return /(?:^|\n)\s*(?:-\s+)?uses\s*:\s*['"]?actions\/checkout(?:@|\s|$)/i.test(joined)
      && /(?:^|\n)\s*ref\s*:\s*[^\n]*github\.event\.pull_request\.head\b/.test(joined)
  }
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const indent = line.length - line.trimStart().length
    if (inSteps && indent <= stepsIndent && !trimmed.startsWith('-')) {
      if (flushStep()) return true
      inSteps = false
    }
    if (/^steps\s*:\s*$/.test(trimmed)) {
      if (flushStep()) return true
      inSteps = true
      stepsIndent = indent
      continue
    }
    if (!inSteps) continue
    if (/^-\s+/.test(trimmed) && indent <= stepsIndent + 2) {
      if (flushStep()) return true
      curStepLines = [line]
    } else if (curStepLines.length > 0) curStepLines.push(line)
  }
  return flushStep()
}

/** 构造 `hygiene.large-file` 发现项：区分媒体静态资产与源码/二进制产物，并尊重 `AGENTS.md` 的 `ignore-tracked-legacy` 降级放行历史大资产。 */
export function buildLargeFileFinding(f, { trackedSet = null, decisions = null, changedSet = null } = {}) {
  const sizeMb = (f.size / (1024 * 1024)).toFixed(2)
  const isMediaAsset = MEDIA_ASSET_EXT_RE.test(f.name)
  const allowTrackedLegacy = Boolean(decisions?.has('ignore-tracked-legacy'))
  const isTrackedLegacy = Boolean(trackedSet?.has(f.rel) && !changedSet?.has(f.rel))
  if (isMediaAsset) {
    const downgraded = allowTrackedLegacy && (isTrackedLegacy || !trackedSet)
    return {
      id: `hygiene.large-file.${f.rel}`,
      category: 'hygiene',
      severity: downgraded ? 'info' : 'low',
      file: f.rel,
      title: downgraded
        ? `Tracked legacy static media asset (${sizeMb} MB, downgraded via ignore-tracked-legacy): ${f.rel}`
        : `Large static media asset (${sizeMb} MB): ${f.rel}`,
      action: downgraded
        ? 'Allowed by AGENTS.md `ignore-tracked-legacy` decision; consider Git LFS or CDN for future media additions.'
        : 'Consider Git LFS/CDN, or record `ignore-tracked-legacy` in AGENTS.md ## 取舍 for intentional tracked static assets.',
    }
  }
  return {
    id: `hygiene.large-file.${f.rel}`,
    category: 'hygiene',
    severity: 'medium',
    file: f.rel,
    title: `Large file (${sizeMb} MB): ${f.rel}`,
    action: 'Exclude build/binary artifact via .gitignore or move out of repo.',
  }
}

/** 判定路径是否属于 `mock_*` / `*_mock` 测试辅助模块文件。 */
export function isMockHelperFile(rel) {
  const p = posixPath(String(rel ?? '')).replace(/^\.\//, '')
  return Boolean(p && MOCK_HELPER_FILE_RE.test(p))
}

/** 词法去注释与字面量后标记 `mock_*` 辅助函数声明体行区间，供安全与性能扫描跳过误报。 */
export function buildMockHelperLineMask(lines = [], ext = '') {
  const arr = Array.isArray(lines) ? lines : []
  const mask = new Array(arr.length).fill(false)
  if (arr.length === 0) return mask
  const views = buildLexedViews(arr.join('\n'), ext)
  const codeLines = views.codeNoLiteralLines
  const isPy = String(ext ?? '').toLowerCase() === 'py'

  for (let i = 0; i < codeLines.length; i += 1) {
    const line = codeLines[i] ?? ''
    if (!MOCK_HELPER_FN_RE.test(line)) continue
    mask[i] = true
    if (isPy) {
      const baseIndent = line.length - line.trimStart().length
      for (let j = i + 1; j < codeLines.length; j += 1) {
        const next = codeLines[j] ?? ''
        if (!next.trim()) { mask[j] = true; continue }
        const indent = next.length - next.trimStart().length
        if (indent <= baseIndent) break
        mask[j] = true
        i = j
      }
      continue
    }
    let depth = 0
    let seenOpen = false
    for (let j = i; j < codeLines.length; j += 1) {
      const cur = codeLines[j] ?? ''
      if (j > i && !seenOpen && !cur.includes('{')) {
        if (cur.trim()) break
        continue
      }
      mask[j] = true
      for (const ch of cur) {
        if (ch === '{') { depth += 1; seenOpen = true }
        else if (ch === '}' && depth > 0) depth -= 1
      }
      if (seenOpen && depth === 0) { i = j; break }
    }
  }
  return mask
}

/** 三档有界热度查询：复用传入 analysis -> 零建图直读缓存 -> 有界定点 git log（<=50 文件 / 4s 超时），绝不回退全仓扫描。 */
export async function resolveOversizedChurnMap(workRoot, oversizedFiles = [], existingAnalysis = null) {
  if (existingAnalysis && existingAnalysis.churn && typeof existingAnalysis.churn === 'object') {
    return existingAnalysis.churn
  }
  const cached = readAnalysisCacheOnlySync(workRoot, { includeGraph: false })
  if (cached.cacheHit && cached.churn && Object.keys(cached.churn).length > 0) {
    return cached.churn
  }
  const paths = [...new Set((oversizedFiles ?? []).map((x) => posixPath(typeof x === 'string' ? x : x?.rel)).filter(Boolean))]
  if (paths.length === 0 || paths.length > 50) return {}
  const res = await gitRun(workRoot, ['--no-optional-locks', 'log', '-n', '200', '--name-only', '--format=', '--', ...paths], { timeoutMs: 4000 })
  if (!res.ok || !res.stdout) return {}
  const churn = {}
  for (const rawLine of res.stdout.split('\n')) {
    const rel = posixPath(rawLine.trim()).replace(/^\.\//, '')
    if (!rel) continue
    if (!churn[rel]) churn[rel] = { commits: 0, lastAt: null }
    churn[rel].commits += 1
  }
  return churn
}

export async function inspectWorktrees(mainRoot, isGit, defaultBranch, { currentWorkRoot = null } = {}) {
  const stale = []
  const worktreeEntries = []
  const counts = { merged: 0, squash_or_rebase_merged: 0, no_own_commits: 0, unmerged: 0, prunable: 0, orphan_dir: 0 }
  if (!isGit) return { total: 0, counts, entries: worktreeEntries, stale }

  const activeLedgerRoots = []
  try {
    for (const ldg of listTaskLedgers(mainRoot, { includeTerminal: false })) {
      if (ldg?.worktreePath) activeLedgerRoots.push(canonicalPath(resolve(mainRoot, ldg.worktreePath)))
      if (ldg?.reviewWorktreePath) activeLedgerRoots.push(canonicalPath(resolve(mainRoot, ldg.reviewWorktreePath)))
    }
  } catch { /* non-fatal */ }
  const currentCanon = currentWorkRoot ? canonicalPath(currentWorkRoot) : null
  const isActiveOwnOrLedgerWt = (wtAbs) => (
    (currentCanon && samePath(wtAbs, currentCanon))
    || activeLedgerRoots.some((ar) => samePath(wtAbs, ar))
  )

  const fastWtList = readWorktreeListFast(mainRoot)
  let rawEntries = fastWtList
  if (!rawEntries) {
    const listRes = await gitRun(mainRoot, ['worktree', 'list', '--porcelain'])
    rawEntries = listRes.ok && listRes.stdout ? parseWorktreeListPorcelain(listRes.stdout) : []
  }
  const mainCanon = canonicalPath(mainRoot)
  const registeredPaths = []

  const dotWorktreeEntries = rawEntries.filter((e) => {
    registeredPaths.push(e.path)
    if (samePath(e.path, mainCanon)) return false
    const rel = posixPath(relative(mainCanon, e.path))
    return rel.startsWith('.worktrees/')
  })
  const registeredInDotWorktrees = dotWorktreeEntries.length

  const mergeCache = { firstParentPromises: new Map(), patchIdPromises: new Map() }
  const inspected = new Array(dotWorktreeEntries.length)
  let wtCursor = 0
  const inspectOneWt = async () => {
    while (wtCursor < dotWorktreeEntries.length) {
      const idx = wtCursor
      wtCursor += 1
      const e = dotWorktreeEntries[idx]
      const rel = posixPath(relative(mainCanon, e.path))
      if (e.prunable) {
        inspected[idx] = {
          stateKey: 'prunable',
          item: { path: rel, branch: e.branch, headSha: e.head, state: 'prunable', dirty: false, reason: `prunable (${e.prunable})` },
          isStale: true,
        }
        continue
      }
      const fastCleanWt = existsSync(e.path) ? isCleanWorktreeFast(e.path) : null
      const [stRes, mergeInfo] = await Promise.all([
        fastCleanWt?.clean
          ? Promise.resolve({ ok: true, stdout: '' })
          : (existsSync(e.path) ? gitRun(e.path, ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=normal']) : Promise.resolve({ ok: false, stdout: '' })),
        inspectBranchMergeState(mainRoot, {
          branch: e.branch,
          headSha: e.head,
          defaultBranch: defaultBranch || 'main',
          cache: mergeCache,
        }),
      ])
      const dirty = Boolean(stRes.ok && stRes.stdout.trim())
      const st = mergeInfo.state
      const item = {
        path: rel,
        branch: e.branch,
        headSha: e.head,
        state: st,
        dirty,
        ownCommits: mergeInfo.ownCommits,
        isShallow: mergeInfo.isShallow,
        reason: st === 'no_own_commits'
          ? `no_own_commits: no unique commits ahead of ${defaultBranch || 'main'} (dirty=${dirty}; ask human before cleaning)`
          : `${st}: ${mergeInfo.reason}`,
      }
      const activeExcluded = isActiveOwnOrLedgerWt(e.path) && (st === 'no_own_commits' || st === 'unmerged')
      inspected[idx] = { stateKey: st, item, isStale: st !== 'unmerged' && !activeExcluded }
    }
  }
  await Promise.all(Array.from({ length: Math.min(2, dotWorktreeEntries.length) }, inspectOneWt))

  for (const res of inspected) {
    counts[res.stateKey] = (counts[res.stateKey] ?? 0) + 1
    worktreeEntries.push(res.item)
    if (res.isStale) stale.push(res.item)
  }

  const wtContainer = join(mainRoot, '.worktrees')
  if (existsSync(wtContainer)) {
    try {
      for (const d of readdirSync(wtContainer, { withFileTypes: true })) {
        if (!d.isDirectory() || d.name === '.state' || isMacOsJunkPath(d.name)) continue
        const abs = canonicalPath(join(wtContainer, d.name))
        if (!registeredPaths.some((rp) => samePath(rp, abs))) {
          counts.orphan_dir += 1
          const item = { path: `.worktrees/${d.name}`, branch: undefined, state: 'orphan_dir', dirty: false, reason: 'unregistered orphan directory inside .worktrees/' }
          worktreeEntries.push(item)
          stale.push(item)
        }
      }
    } catch { /* ignore */ }
  }

  return { total: registeredInDotWorktrees, counts, entries: worktreeEntries, stale }
}

const PF_MANAGED_SKILL_ENTRIES = new Set([
  'dev-explore', 'dev-plan', 'dev-flow', 'dev-edit', 'dev-review',
  'dev-govern', 'dev-iterate', 'dev-verify-tools', 'lib',
])

export function inspectManifest(repoRoot) {
  const skillsDir = join(repoRoot, '.agents', 'skills')
  const manifestPath = join(repoRoot, PF_MANIFEST_REL)
  if (!existsSync(skillsDir) && !existsSync(manifestPath)) {
    return { present: false, status: 'not-equipped', issues: [], customizedCount: 0 }
  }
  if (existsSync(skillsDir) && !existsSync(manifestPath)) {
    let hasPfManagedEntry = false
    try {
      for (const ent of readdirSync(skillsDir, { withFileTypes: true })) {
        if ((ent.isDirectory() || ent.isSymbolicLink()) && PF_MANAGED_SKILL_ENTRIES.has(ent.name)) {
          hasPfManagedEntry = true
          break
        }
      }
    } catch { /* ignore */ }
    if (!hasPfManagedEntry) {
      return { present: false, status: 'custom-skills-only', issues: [], customizedCount: 0 }
    }
    return {
      present: true,
      status: 'missing-manifest',
      issues: [{ file: PF_MANIFEST_REL, kind: 'missing', detail: '.agents/skills/ exists without .pf-manifest.json' }],
      customizedCount: 0,
    }
  }

  const manifest = readJsonSafe(manifestPath)
  if (!manifest || typeof manifest !== 'object' || typeof manifest.files !== 'object' || manifest.files === null) {
    return {
      present: true,
      status: 'corrupt-manifest',
      issues: [{ file: PF_MANIFEST_REL, kind: 'corrupt', detail: 'Invalid JSON or missing files map' }],
      customizedCount: 0,
    }
  }

  const disabledSet = new Set(Array.isArray(manifest.disabledSkills) ? manifest.disabledSkills.map(String) : [])
  const removedMap = manifest.removedFiles && typeof manifest.removedFiles === 'object' && !Array.isArray(manifest.removedFiles)
    ? manifest.removedFiles
    : {}
  const customizedMap = manifest.customizedFiles && typeof manifest.customizedFiles === 'object' && !Array.isArray(manifest.customizedFiles)
    ? manifest.customizedFiles
    : {}
  const pendingConflicts = manifest.pendingConflicts && typeof manifest.pendingConflicts === 'object' && !Array.isArray(manifest.pendingConflicts)
    ? manifest.pendingConflicts
    : {}
  const issues = []
  let checked = 0
  let customizedCount = 0

  const hashDiskFile = (abs) => {
    const buf = readFileSync(abs)
    const textNormHash = !buf.subarray(0, 4096).includes(0)
      ? sha256Text(buf.toString('utf8').replace(/\r\n/g, '\n'))
      : null
    const rawHash = sha256Text(buf.toString('utf8'))
    return { textNormHash, rawHash }
  }

  for (const [relKey, meta] of Object.entries(manifest.files)) {
    const norm = posixPath(relKey).replace(/^\.agents\/skills\//, '').replace(/^\/+/, '')
    if (!norm || isAllowedExtensionPath(norm) || isAllowedExtensionPath(`.agents/${norm}`)) continue
    const topSkill = norm.split('/')[0]
    if (disabledSet.has(topSkill) || Object.prototype.hasOwnProperty.call(removedMap, norm)) continue
    checked += 1

    const abs = norm.startsWith('.agents/skills/') ? join(repoRoot, norm) : join(skillsDir, norm)
    if (!existsSync(abs)) {
      issues.push({ file: norm, kind: 'missing-managed', detail: 'Managed skill file listed in manifest is missing on disk' })
      continue
    }

    const customEntry = customizedMap[norm]
    if (customEntry && typeof customEntry === 'object') {
      try {
        const { textNormHash, rawHash } = hashDiskFile(abs)
        const baseSha = typeof customEntry.baseSha256 === 'string' ? customEntry.baseSha256 : null
        if (!baseSha || textNormHash === baseSha || rawHash === baseSha) {
          customizedCount += 1
        } else {
          issues.push({ file: norm, kind: 're-edited-custom', detail: 'Customized file changed after --adopt-custom baseline; re-adopt or merge' })
        }
      } catch {
        issues.push({ file: norm, kind: 'unreadable', detail: 'Unable to hash customized file' })
      }
      continue
    }

    const expectedSha = typeof meta === 'string' ? meta : meta?.sha256
    if (typeof expectedSha === 'string' && expectedSha) {
      try {
        const { textNormHash, rawHash } = hashDiskFile(abs)
        if (textNormHash !== expectedSha && rawHash !== expectedSha) {
          issues.push({ file: norm, kind: 'drifted', detail: 'File checksum differs from manifest baseline (local modification or drift)' })
        }
      } catch {
        issues.push({ file: norm, kind: 'unreadable', detail: 'Unable to hash managed file' })
      }
    }
  }

  for (const [relKey, info] of Object.entries(pendingConflicts)) {
    issues.push({
      file: posixPath(relKey),
      kind: 'pending-conflict',
      detail: `Unresolved three-way upgrade conflict (${info?.conflictFile ?? `${relKey}.pf-conflict`})`,
    })
  }

  return {
    present: true,
    schemaVersion: manifest.schemaVersion ?? 1,
    status: issues.length === 0 ? 'ok' : 'drift-detected',
    checkedFiles: checked,
    customizedCount,
    pendingConflictCount: Object.keys(pendingConflicts).length,
    issues,
  }
}

function hasUntrackedDiskFileInDir(workRoot, dirRel, trackedSet) {
  const stack = [dirRel]
  while (stack.length > 0) {
    const relDir = stack.pop()
    let entries
    try { entries = readdirSync(join(workRoot, relDir), { withFileTypes: true }) } catch { return true }
    for (const ent of entries) {
      if (ent.isSymbolicLink() || isMacOsJunkPath(ent.name)) continue
      const rel = `${relDir}/${ent.name}`
      if (ent.isDirectory()) stack.push(rel)
      else if (ent.isFile() && !trackedSet.has(rel)) return true
    }
  }
  return false
}

async function isPureTrackedSourceDir(workRoot, dirRel, trackedSet = null) {
  if (!dirRel || dirRel === '.worktrees') return false
  if (trackedSet instanceof Set) {
    const prefix = `${dirRel}/`
    let hasTracked = false
    for (const p of trackedSet) {
      if (p.startsWith(prefix)) { hasTracked = true; break }
    }
    if (!hasTracked) return false
    if (!hasUntrackedDiskFileInDir(workRoot, dirRel, trackedSet)) return true
  } else {
    const trackedRes = await gitRunBuffer(workRoot, ['ls-files', '-z', '--', dirRel])
    if (!trackedRes.ok || !trackedRes.stdout) return false
    const hasTracked = trackedRes.stdout.toString('utf8').split('\0').some(Boolean)
    if (!hasTracked) return false
  }
  const untrackedRes = await gitRunBuffer(workRoot, ['ls-files', '--others', '--exclude-standard', '-z', '--', dirRel])
  if (!untrackedRes.ok) return false
  const hasUntracked = untrackedRes.stdout.toString('utf8').split('\0').some(Boolean)
  return !hasUntracked
}

export async function auditUnignoredOutputDirs(workRoot, mainRoot, isGit, findings, addFinding, trackedSet = null) {
  const presentOutputs = OUTPUT_DIRS.filter((d) => existsSync(join(workRoot, d)))
  if (!isGit || presentOutputs.length === 0) return

  const giTxt = readTextSafe(join(workRoot, '.gitignore')) ?? ''
  const exTxt = readTextSafe(join(mainRoot, '.git', 'info', 'exclude')) ?? ''
  const onlyWorktrees = presentOutputs.length === 1 && presentOutputs[0] === '.worktrees'
    && [giTxt, exTxt].some((t) => /^\s*\/?\.worktrees\/?\s*(?:#.*)?$/m.test(t))
  const res = onlyWorktrees
    ? { stdout: '.worktrees\0' }
    : await gitRun(workRoot, ['check-ignore', '-z', '--stdin'], { input: presentOutputs.join('\0') })
  const ignored = new Set((res.stdout || '').split('\0').filter(Boolean).map((s) => posixPath(s).replace(/\/$/, '')))
  for (const d of presentOutputs) {
    if (ignored.has(d)) continue
    if (await isPureTrackedSourceDir(workRoot, d, trackedSet)) continue
    addFinding(findings, {
      id: `hygiene.unignored-dir.${d}`,
      category: 'hygiene',
      severity: d === '.worktrees' ? 'high' : 'medium',
      file: d,
      title: `Output/workspace directory "${d}/" exists on disk and is NOT in .gitignore`,
      action: `Add "${d}/" to .gitignore.`,
    })
  }
}

const SUGGEST_IMPORT_RE = /(?:^\s*(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?|import\s*\(\s*|require\s*\(\s*)['"](\.\.?\/[^'"]+)['"]/gm

function detectSuggestedCrossFeatureDeps(workRoot, features = []) {
  const fileOwner = new Map()
  const declaredDeps = new Map()
  for (const f of features) {
    if (!f?.id) continue
    declaredDeps.set(f.id, new Set(Array.isArray(f.dependsOn) ? f.dependsOn : []))
    for (const p of [...(f.entrypoints ?? []), ...(f.modules ?? [])]) {
      const norm = posixPath(p).replace(/^\.\//, '')
      if (norm && !norm.endsWith('/') && !fileOwner.has(norm)) fileOwner.set(norm, f.id)
    }
  }
  const suggestions = new Map()
  for (const f of features) {
    if (!f?.id) continue
    const decl = declaredDeps.get(f.id)
    for (const rel of [...(f.entrypoints ?? []), ...(f.modules ?? [])]) {
      const norm = posixPath(rel).replace(/^\.\//, '')
      if (!norm || norm.endsWith('/')) continue
      const txt = readTextSafe(join(workRoot, norm), 128 * 1024)
      if (!txt) continue
      for (const m of txt.matchAll(SUGGEST_IMPORT_RE)) {
        const rawAbs = resolve(dirname(join(workRoot, norm)), m[1].trim())
        const relFromRoot = relative(resolve(workRoot), rawAbs)
        if (!relFromRoot || relFromRoot.startsWith('..') || isAbsolute(relFromRoot)) continue
        const base = posixPath(relFromRoot).replace(/^\/+/, '')
        const hit = [base, `${base}.mjs`, `${base}.js`, `${base}.ts`, `${base}.tsx`, `${base}/index.mjs`, `${base}/index.js`]
          .find((c) => fileOwner.has(c))
        const targetId = hit ? fileOwner.get(hit) : null
        if (!targetId || targetId === f.id || decl.has(targetId)) continue
        const key = `${f.id}=>${targetId}`
        if (!suggestions.has(key)) suggestions.set(key, { from: f.id, to: targetId, evidence: `${norm} -> ${hit}` })
      }
    }
  }
  return [...suggestions.values()].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to))
}

/** 联动核查 docs/feature-map.json Schema、拓扑一致性、僵尸脚本与工具过时漂移，供 `govern-audit reconcile` 调用。 */
export async function runReconcileVerifyToolsAudit(workRoot, mainRoot, gitDir, findings, addFinding) {
  const st = readFeatureMapStatus(workRoot)
  if (!st.exists) {
    return {
      present: false, status: 'missing', schemaOk: true, topologyOk: true,
      topologyErrors: [], suggestedCrossFeatureDeps: [], zombies: [], staleTools: [], solidificationHints: [],
    }
  }
  const raw = readFeatureMapRaw(workRoot)
  const schema = st.corrupt ? { ok: false, errors: [st.error], warnings: [] } : validateFeatureMap(raw)
  const topology = !st.corrupt ? validateFeatureMapTopology(raw) : { ok: true, errors: [], warnings: [], cycles: [] }
  const map = !st.corrupt ? (readFeatureMap(workRoot) ?? { version: 1, features: [] }) : { version: 1, features: [] }

  if (!schema.ok) {
    addFinding(findings, {
      id: 'docs.verify-tools-schema',
      category: 'docs',
      severity: 'high',
      file: FEATURE_MAP_REL,
      title: `feature-map.json schema error: ${schema.errors[0] ?? 'invalid schema'}`,
      action: 'Run `verify-tools.mjs audit` and fix schema errors in docs/feature-map.json.',
    })
  }
  const suggestedCrossFeatureDeps = !st.corrupt ? detectSuggestedCrossFeatureDeps(workRoot, map.features) : []
  if (suggestedCrossFeatureDeps.length > 0) {
    addFinding(findings, {
      id: 'docs.feature-map-suggested-deps',
      category: 'docs',
      severity: 'low',
      file: FEATURE_MAP_REL,
      title: `Detected ${suggestedCrossFeatureDeps.length} undeclared cross-feature import(s): ${suggestedCrossFeatureDeps.slice(0, 3).map((d) => `${d.from}->${d.to}`).join(', ')}`,
      action: 'Consider recording confirmed dependencies in feature-map dependsOn[] (advisory, non-blocking).',
    })
  }

  const zombies = []
  const staleTools = []
  const placeholderDescriptions = []
  for (const f of map.features) {
    if (typeof f.description === 'string' && f.description.trim() && isMechanicalPlaceholderDescription(f.description)) {
      placeholderDescriptions.push({ featureId: f.id, field: 'description', text: f.description.trim() })
    }
    for (const bf of f.businessFlows ?? []) {
      if (isMechanicalPlaceholderDescription(bf)) {
        placeholderDescriptions.push({ featureId: f.id, field: 'businessFlows', text: bf })
      }
    }
    for (const p of [...f.entrypoints, ...f.modules, ...f.testRefs]) {
      if (!p.endsWith('/') && !existsSync(join(workRoot, p))) {
        zombies.push({ kind: 'missing-path', featureId: f.id, path: p })
      }
    }
    for (const tool of f.verificationTools ?? []) {
      if (tool.scriptPath) {
        const absTool = resolve(workRoot, tool.scriptPath)
        if (!isInsideDir(absTool, workRoot) || !existsSync(absTool)) {
          zombies.push({ kind: 'missing-script', featureId: f.id, toolId: tool.id, path: tool.scriptPath })
        }
      } else if (tool.command) {
        for (const missingScript of findCommandMissingNodeScripts(workRoot, tool.command)) {
          zombies.push({ kind: 'missing-script', featureId: f.id, toolId: tool.id, path: missingScript })
        }
      }
      const staleRes = await evaluateToolStaleness({
        repoRoot: workRoot, gitCommonDir: gitDir, mainRoot, feature: f, tool,
      })
      if (staleRes.status === 'stale' || staleRes.status === 'missing-script') {
        staleTools.push(staleRes)
        addFinding(findings, {
          id: `docs.verify-tools-stale.${f.id}.${tool.id}`,
          category: 'docs',
          severity: tool.riskLevel === 'high' ? 'high' : 'medium',
          file: FEATURE_MAP_REL,
          title: `Verification tool "${f.id}/${tool.id}" (${tool.riskLevel}) is ${staleRes.status}: ${staleRes.reasons.join('; ')}`,
          action: 'Run `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs run` or `audit` to re-baseline.',
        })
      }
    }
  }

  if (zombies.length > 0) {
    addFinding(findings, {
      id: 'docs.verify-tools-zombie',
      category: 'docs',
      severity: 'medium',
      file: FEATURE_MAP_REL,
      title: `feature-map.json contains ${zombies.length} zombie path/script ref(s): ${zombies.slice(0, 3).map((z) => `${z.featureId}:${z.path}`).join(', ')}`,
      action: 'Run `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs clean --confirm` or update docs/feature-map.json.',
    })
  }

  if (placeholderDescriptions.length > 0) {
    addFinding(findings, {
      id: 'docs.feature-map-placeholder-desc',
      category: 'docs',
      severity: 'low',
      file: FEATURE_MAP_REL,
      title: `feature-map.json contains ${placeholderDescriptions.length} mechanical placeholder description(s): ${placeholderDescriptions.slice(0, 3).map((p) => `${p.featureId}(${p.text.slice(0, 40)})`).join(', ')}`,
      action: 'Replace mechanical path placeholders with real business descriptions or run `verify-tools.mjs sync` after adding module doc comments.',
    })
  }
  const solidificationHints = detectScratchSolidificationHints({ gitCommonDir: gitDir, mainRoot })
  const hasArchHtml = existsSync(join(workRoot, ARCHITECTURE_MAP_REL))
  const archMapCheck = !st.corrupt ? verifyArchitectureMapSync(workRoot) : { ok: true, skipped: true }
  if (!archMapCheck.ok && !archMapCheck.optedOut) {
    addFinding(findings, {
      id: 'docs.architecture-map-drift',
      category: 'docs',
      severity: hasArchHtml ? 'medium' : 'low',
      file: ARCHITECTURE_MAP_REL,
      title: `architecture-map.html is missing or out of sync with ${FEATURE_MAP_REL} (${archMapCheck.reason || 'drift'})`,
      action: 'Run `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs render` to refresh docs/architecture-map.html.',
    })
  }
  const hasHardIssues = !schema.ok || !topology.ok || zombies.length > 0 || staleTools.some((s) => s.riskLevel === 'high')
  return {
    present: true,
    status: hasHardIssues ? 'FAILED' : (staleTools.length > 0 || (hasArchHtml && !archMapCheck.ok && !archMapCheck.optedOut) ? 'WARN' : 'OK'),
    schemaOk: schema.ok,
    schemaErrors: schema.errors,
    topologyOk: topology.ok,
    topologyErrors: topology.errors,
    suggestedCrossFeatureDeps,
    zombies,
    staleTools,
    placeholderDescriptions,
    solidificationHints,
    architectureMap: {
      relPath: ARCHITECTURE_MAP_REL,
      ok: Boolean(archMapCheck.ok),
      optedOut: Boolean(archMapCheck.optedOut),
      reason: archMapCheck.reason || null,
    },
  }
}
