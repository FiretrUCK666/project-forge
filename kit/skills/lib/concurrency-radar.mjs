/**
 * concurrency-radar.mjs —— 多会话只读并发雷达与主干漂移交集唯一原语。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块与同层 lib/，零循环导入 `SCC = 0`）。
 * 复用 `sandbox-scope.mjs` 的 `checkScopeListsOverlap` 与 `ledger.mjs` 的 `listTaskLedgers`，
 * 全部覆盖 5 类退化边界（unborn HEAD、无远端、空仓、detached HEAD、Windows `canonicalPath` 大小写）
 * 且 0 重叠静默并行、有重叠给出非阻断预警与 `--base` / `--write-scope` 指引。
 */

import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { buildContextBrief, formatContextBriefLines } from './context-brief.mjs'
import { prepareExecInvocation } from './exec.mjs'
import { canonicalPath, gitRun, posixPath, samePath } from './git.mjs'
import {
  readGitConfigFast, readGitObjectFast, readHeadFast, resolveCommonGitDir, resolveGitDirFast, resolveRefShaFast,
} from './git-fast.mjs'
import { scanWorktreeDirtyFilesFast } from './git-status-fast.mjs'
import { listTaskLedgers } from './ledger.mjs'
import { checkScopeListsOverlap, collectTaskDeclaredScope, normalizeWriteScope } from './sandbox-scope.mjs'
import { readAllActiveTopics, readPreInitState } from './session-state.mjs'

const DEFAULT_RADAR_MAX_BYTES = 1536
const RADAR_GIT_TIMEOUT_MS = 1500

function isIgnoredRadarPath(rel) {
  const p = posixPath(String(rel ?? '').trim()).replace(/^(?:\.\/)+/, '')
  if (!p) return true
  if (p === '.worktrees' || p.startsWith('.worktrees/')) return true
  const segs = p.split('/')
  return segs.some((s) => s === '__MACOSX' || s === '.DS_Store' || s.startsWith('._'))
}

function parseGitTreeEntries(buf) {
  const entries = new Map()
  let off = 0
  while (off < buf.length) {
    const sp = buf.indexOf(0x20, off)
    if (sp < 0) break
    const mode = buf.subarray(off, sp).toString('ascii')
    const nul = buf.indexOf(0, sp + 1)
    if (nul < 0 || nul + 20 > buf.length) break
    const name = buf.subarray(sp + 1, nul).toString('utf8')
    const oid = buf.subarray(nul + 1, nul + 21).toString('hex')
    entries.set(name, { isTree: mode === '40000' || mode === '040000', oid })
    off = nul + 21
  }
  return entries
}

function readCommitTreeOidFast(gitCommonDir, commitSha) {
  const obj = readGitObjectFast(gitCommonDir, commitSha)
  if (!obj || obj.type !== 'commit' || !obj.bodyBuf) return null
  const m = /^tree ([0-9a-f]{40})/m.exec(obj.bodyBuf.toString('ascii', 0, Math.min(obj.bodyBuf.length, 128)))
  return m ? m[1] : null
}

function diffCommitTreesFast(gitCommonDir, baseSha, headSha) {
  if (!gitCommonDir || !baseSha || !headSha) return null
  if (baseSha === headSha) return []
  const t1 = readCommitTreeOidFast(gitCommonDir, baseSha)
  const t2 = readCommitTreeOidFast(gitCommonDir, headSha)
  if (!t1 || !t2) return null
  if (t1 === t2) return []
  const changed = []
  const walk = (oidA, oidB, prefix) => {
    if (oidA === oidB) return true
    const objA = oidA ? readGitObjectFast(gitCommonDir, oidA) : null
    const objB = oidB ? readGitObjectFast(gitCommonDir, oidB) : null
    if ((oidA && (!objA || objA.type !== 'tree' || !objA.bodyBuf)) || (oidB && (!objB || objB.type !== 'tree' || !objB.bodyBuf))) return false
    const mapA = objA ? parseGitTreeEntries(objA.bodyBuf) : new Map()
    const mapB = objB ? parseGitTreeEntries(objB.bodyBuf) : new Map()
    for (const name of new Set([...mapA.keys(), ...mapB.keys()])) {
      const a = mapA.get(name)
      const b = mapB.get(name)
      if (a && b && a.oid === b.oid && a.isTree === b.isTree) continue
      const full = prefix ? `${prefix}/${name}` : name
      if (a?.isTree || b?.isTree) {
        if (!walk(a?.isTree ? a.oid : null, b?.isTree ? b.oid : null, full)) return false
        if (a && !a.isTree) changed.push(full)
        if (b && !b.isTree) changed.push(full)
      } else {
        changed.push(full)
      }
    }
    return true
  }
  return walk(t1, t2, '') ? changed : null
}

/**
 * 只读同步探测单个工作树的未提交/暂存/新增脏文件与可选基线后已提交文件（Fail-Soft，永不抛错或锁索引）。
 */
export function collectWorktreeChangedFilesSync(worktreeAbs, baseSha = null) {
  if (!worktreeAbs || !existsSync(worktreeAbs)) return []
  const files = new Set()
  const addPath = (raw) => {
    const p = posixPath(String(raw ?? '').trim()).replace(/^(?:\.\/)+/, '').replace(/\/+$/, '')
    if (p && !isIgnoredRadarPath(p)) files.add(p)
  }
  const fastDirty = scanWorktreeDirtyFilesFast(worktreeAbs)
  if (fastDirty?.ok) {
    for (const p of fastDirty.dirtyFiles) addPath(p)
  } else {
    try {
      const inv = prepareExecInvocation('git', ['--no-optional-locks', 'status', '--porcelain', '-z', '-uall'], { cwd: worktreeAbs })
      const raw = execFileSync(inv.cmd, inv.args, {
        cwd: worktreeAbs,
        encoding: 'utf8',
        env: inv.env,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: RADAR_GIT_TIMEOUT_MS,
      })
      const tokens = String(raw ?? '').split('\0')
      for (let i = 0; i < tokens.length; i += 1) {
        const tok = tokens[i]
        if (!tok || tok.length < 4) continue
        const xy = tok.slice(0, 2)
        const filePart = tok.slice(3)
        addPath(filePart)
        if ((xy[0] === 'R' || xy[0] === 'C' || xy[1] === 'R' || xy[1] === 'C') && i + 1 < tokens.length) {
          i += 1
          addPath(tokens[i])
        }
      }
    } catch { /* Fail-Soft: unborn/detached/non-git/timeout */ }
  }

  if (baseSha && typeof baseSha === 'string' && baseSha.trim()) {
    const cleanBase = baseSha.trim()
    let fastDiff = null
    try {
      const wtGitDir = resolveGitDirFast(worktreeAbs)
      const commonDir = resolveCommonGitDir(worktreeAbs) ?? wtGitDir
      const headOid = wtGitDir ? (readHeadFast(wtGitDir, commonDir)?.oid ?? null) : null
      if (commonDir && headOid) fastDiff = diffCommitTreesFast(commonDir, cleanBase, headOid)
    } catch { /* fallback to git diff */ }
    if (Array.isArray(fastDiff)) {
      for (const p of fastDiff) addPath(p)
    } else {
      try {
        const invDiff = prepareExecInvocation('git', ['--no-optional-locks', 'diff', '--name-only', `${cleanBase}..HEAD`], { cwd: worktreeAbs })
        const diffOut = execFileSync(invDiff.cmd, invDiff.args, {
          cwd: worktreeAbs,
          encoding: 'utf8',
          env: invDiff.env,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'ignore'],
          timeout: RADAR_GIT_TIMEOUT_MS,
        })
        for (const line of String(diffOut ?? '').split(/\r?\n/)) addPath(line)
      } catch { /* Fail-Soft */ }
    }
  }

  return [...files].sort()
}

function resolveGitProbeSummary(mainRoot) {
  const out = {
    isGit: false,
    gitDir: null,
    unbornHead: false,
    detachedHead: false,
    hasRemote: false,
    headSha: null,
    branch: null,
    degradedReasons: [],
  }
  try {
    const gitDir = resolveGitDirFast(mainRoot)
    if (!gitDir) {
      out.degradedReasons.push('not-git-repo')
      return out
    }
    out.isGit = true
    out.gitDir = gitDir
    const head = readHeadFast(gitDir, gitDir)
    if (!head || !head.oid) {
      out.unbornHead = true
      out.branch = head?.branch ?? null
      out.degradedReasons.push('unborn-head')
    } else {
      out.headSha = head.oid
      out.detachedHead = Boolean(head.detached)
      out.branch = head.detached ? null : head.branch
      if (out.detachedHead) out.degradedReasons.push('detached-head')
    }
    const cfg = readGitConfigFast(gitDir, { systemMap: false })
    out.hasRemote = Boolean(cfg?.remoteText && cfg.remoteText.trim().length > 0)
    if (!out.hasRemote) out.degradedReasons.push('no-remote')
  } catch {
    out.degradedReasons.push('git-probe-error')
  }
  return out
}

function computeRadarOverlaps(siblings, currentScope) {
  const overlaps = []
  const warnings = []
  if (!Array.isArray(currentScope) || currentScope.length === 0) return { overlaps, warnings }
  for (const entry of siblings ?? []) {
    const effectiveSibScope = normalizeWriteScope([...(entry.writeScope ?? []), ...(entry.changedFiles ?? [])])
    if (effectiveSibScope.length === 0) continue
    const ov = checkScopeListsOverlap(currentScope, effectiveSibScope)
    if (!ov.overlap) continue
    overlaps.push({
      siblingTaskId: entry.taskId,
      siblingBranch: entry.branch ?? null,
      siblingWorktree: entry.worktreePath,
      conflicts: ov.conflicts,
    })
    const pairDesc = ov.conflicts.slice(0, 3).map((c) => `${c.a}<->${c.b}`).join('、')
    const hint = entry.branch
      ? `建议基于其分支堆叠（--base ${entry.branch}）或拆开 --write-scope`
      : '建议错开 --write-scope 或串行合入'
    warnings.push({
      code: 'WARN_CONCURRENT_SCOPE_OVERLAP',
      siblingTaskId: entry.taskId,
      message: `并发雷达提醒：与活跃兄弟任务 ${entry.taskId}（${entry.status ?? 'active'}）存在写域重叠（${pairDesc}）；${hint}。`,
    })
  }
  return { overlaps, warnings }
}

/** 单源纯内存补算并发雷达重叠与预警（供异步 I/O 并发预扫描兄弟后注入当前工作区脏文件复用）。 */
export function applyRadarCurrentOverlap(radar, { currentFiles = [], currentWriteScope = [] } = {}) {
  if (!radar || typeof radar !== 'object') return radar
  const currentScope = normalizeWriteScope([...(currentWriteScope ?? []), ...(currentFiles ?? [])])
  if (currentScope.length === 0) return radar
  const { overlaps, warnings } = computeRadarOverlaps(radar.siblings, currentScope)
  return { ...radar, hasOverlap: overlaps.length > 0, overlaps, warnings }
}

function resolveMainHeadShaFast(gitDir, baseBranch) {
  if (!gitDir || !baseBranch) return null
  return resolveRefShaFast(gitDir, `refs/heads/${baseBranch}`)
    ?? resolveRefShaFast(gitDir, `refs/remotes/origin/${baseBranch}`)
    ?? null
}

/**
 * 只读并发雷达主原语（同步、零写入、Fail-Soft）。
 * 识别其他活跃工作树/账本任务与当前任务/改动写域的重叠及活跃主题清单。
 */
export function projectConcurrencyRadar(mainRoot, {
  currentTaskId = null,
  currentWorkRoot = null,
  currentFiles = undefined,
  currentWriteScope = [],
  baseBranch = null,
  baseSha = null,
  ledgers = null,
} = {}) {
  const effMain = resolve(String(mainRoot || process.cwd()))
  const curWork = currentWorkRoot ? resolve(String(currentWorkRoot)) : null
  const curWorkCanon = curWork ? canonicalPath(curWork) : null
  const gitInfo = resolveGitProbeSummary(effMain)

  let allLedgers = []
  try {
    allLedgers = Array.isArray(ledgers) ? ledgers : (listTaskLedgers(effMain, { includeTerminal: false }) ?? [])
  } catch {
    allLedgers = []
    gitInfo.degradedReasons.push('ledger-read-error')
  }

  let activeTopics = []
  try {
    activeTopics = (readAllActiveTopics(effMain) ?? []).map((t) => ({
      topicId: t.topicId,
      topic: t.topic ?? t.topicId,
      decisionsCount: (t.decisions ?? []).length,
      deadEndsCount: (t.deadEnds ?? []).length,
      openCount: (t.unresolvedOpen ?? t.openQuestions ?? []).length,
    }))
  } catch {
    activeTopics = []
  }

  const declaredCurrentScope = normalizeWriteScope([...(currentWriteScope ?? []), ...(currentFiles ?? [])])
  const hasCandidateSibling = allLedgers.some((ldg) => {
    if (!ldg || typeof ldg !== 'object' || !ldg.taskId) return false
    if (currentTaskId && String(ldg.taskId) === String(currentTaskId)) return false
    const sibAbs = ldg.worktreePath ? resolve(effMain, ldg.worktreePath) : null
    return !(curWorkCanon && sibAbs && samePath(curWorkCanon, sibAbs))
  })
  const currentChangedFiles = currentFiles === undefined && declaredCurrentScope.length === 0 && hasCandidateSibling && curWork && existsSync(curWork)
    ? collectWorktreeChangedFilesSync(curWork, baseSha)
    : []
  const currentScope = normalizeWriteScope([...declaredCurrentScope, ...currentChangedFiles])
  const siblings = []

  for (const ldg of allLedgers) {
    if (!ldg || typeof ldg !== 'object' || !ldg.taskId) continue
    if (currentTaskId && String(ldg.taskId) === String(currentTaskId)) continue
    const sibAbs = ldg.worktreePath ? resolve(effMain, ldg.worktreePath) : null
    if (curWorkCanon && sibAbs && samePath(curWorkCanon, sibAbs)) continue

    const sibScope = collectTaskDeclaredScope(ldg)
    const sibExists = sibAbs ? existsSync(sibAbs) : false
    const sibChangedFiles = sibExists ? collectWorktreeChangedFilesSync(sibAbs, ldg.baseSha ?? null) : []
    siblings.push({
      taskId: ldg.taskId,
      status: ldg.status ?? 'unknown',
      branch: ldg.branch ?? null,
      worktreePath: ldg.worktreePath ? posixPath(ldg.worktreePath) : null,
      worktreeExists: sibExists,
      writeScope: sibScope,
      changedFiles: sibChangedFiles,
      sandboxMode: Boolean(ldg.sandboxMode),
    })
  }
  const { overlaps, warnings } = computeRadarOverlaps(siblings, currentScope)

  let mainDrift = null
  if (gitInfo.isGit && !gitInfo.unbornHead && baseBranch && baseSha) {
    const mainHeadSha = resolveMainHeadShaFast(gitInfo.gitDir, baseBranch)
    const drifted = Boolean(mainHeadSha && mainHeadSha !== baseSha)
    mainDrift = {
      baseBranch,
      baseSha,
      mainHeadSha,
      drifted,
      overlappingFiles: [],
    }
  }

  return {
    ok: true,
    isGit: gitInfo.isGit,
    unbornHead: gitInfo.unbornHead,
    detachedHead: gitInfo.detachedHead,
    hasRemote: gitInfo.hasRemote,
    degraded: gitInfo.degradedReasons.length > 0,
    degradedReasons: gitInfo.degradedReasons,
    siblingCount: siblings.length,
    siblings,
    activeTopicsCount: activeTopics.length,
    activeTopics,
    hasOverlap: overlaps.length > 0,
    overlaps,
    mainDrift,
    warnings,
  }
}

/**
 * 异步计算主干漂移交集（用于 `verify`/`submit` 阶段检测基线以来默认分支改动与本分支改动的文件交集）。
 * 严格 Fail-Soft，遇 unborn HEAD / 无远端 / 空仓 / detached HEAD / 无基线时安全返回零交集不抛错。
 */
export async function computeMainDriftIntersection({
  mainRoot,
  workRoot = mainRoot,
  baseBranch = null,
  baseSha = null,
  changedFiles = [],
} = {}) {
  const effMain = resolve(String(mainRoot || process.cwd()))
  const effWork = resolve(String(workRoot || effMain))
  const empty = {
    baseBranch: baseBranch ?? null,
    baseSha: baseSha ?? null,
    mainHeadSha: null,
    drifted: false,
    mainChangedFiles: [],
    overlappingFiles: [],
    warning: null,
    degradedReason: null,
  }
  const gitInfo = resolveGitProbeSummary(effMain)
  if (!gitInfo.isGit) return { ...empty, degradedReason: 'not-git-repo' }
  if (gitInfo.unbornHead) return { ...empty, degradedReason: 'unborn-head' }
  const targetBranch = String(baseBranch ?? '').trim()
  if (!targetBranch || !baseSha) return { ...empty, degradedReason: 'missing-base-ref' }

  const mainHeadSha = resolveMainHeadShaFast(gitInfo.gitDir, targetBranch)
  if (!mainHeadSha) return { ...empty, degradedReason: 'base-branch-not-found' }
  if (mainHeadSha === baseSha) {
    return { ...empty, mainHeadSha, drifted: false }
  }

  try {
    const diffRes = await gitRun(effWork, ['--no-optional-locks', 'diff', '--name-only', `${baseSha}..${mainHeadSha}`])
    if (!diffRes.ok) return { ...empty, mainHeadSha, drifted: true, degradedReason: 'git-diff-unavailable' }
    const mainChangedFiles = diffRes.stdout
      .split(/\r?\n/)
      .map((s) => posixPath(s.trim()))
      .filter(Boolean)
    const curSet = new Set((changedFiles ?? []).map((f) => posixPath(String(f ?? '').trim())).filter(Boolean))
    const overlappingFiles = mainChangedFiles.filter((f) => curSet.has(f))
    const warning = overlappingFiles.length > 0
      ? {
          code: 'WARN_MAIN_DRIFT_OVERLAP',
          overlappingFiles,
          message: `主干漂移预警：基线 ${targetBranch} 已前进至 ${mainHeadSha.slice(0, 7)} 且与本任务改动存在 ${overlappingFiles.length} 个重叠文件（${overlappingFiles.slice(0, 5).join(', ')}）；建议合并前同步基线防冲突。`,
        }
      : null
    return {
      baseBranch: targetBranch,
      baseSha,
      mainHeadSha,
      drifted: true,
      mainChangedFiles,
      overlappingFiles,
      warning,
      degradedReason: null,
    }
  } catch {
    return { ...empty, mainHeadSha, drifted: true, degradedReason: 'git-diff-error' }
  }
}

/** 格式化并发雷达紧凑提示行（0 兄弟且无漂移预警时返回空数组，静默不打扰；超预算按字节裁剪）。 */
export function formatConcurrencyRadarLines(radar, { maxBytes = DEFAULT_RADAR_MAX_BYTES } = {}) {
  if (!radar || typeof radar !== 'object') return []
  const lines = []
  const siblings = Array.isArray(radar.siblings) ? radar.siblings : []
  const warnings = Array.isArray(radar.warnings) ? radar.warnings : []
  const driftOverlaps = Array.isArray(radar.mainDrift?.overlappingFiles) ? radar.mainDrift.overlappingFiles : []
  if (siblings.length === 0 && warnings.length === 0 && driftOverlaps.length === 0) return []

  if (siblings.length > 0) {
    const desc = siblings
      .slice(0, 6)
      .map((s) => {
        const scopeHint = (s.writeScope?.length ?? 0) > 0
          ? `, scope=${s.writeScope.slice(0, 2).join(',')}${s.writeScope.length > 2 ? '…' : ''}`
          : ((s.changedFiles?.length ?? 0) > 0
              ? `, 改动=${s.changedFiles.length}项(${s.changedFiles.slice(0, 2).join(',')}${s.changedFiles.length > 2 ? '…' : ''})`
              : '')
        return `${s.taskId}(${s.status}${s.branch ? `, ${s.branch}` : ''}${scopeHint})`
      })
      .join('、')
    lines.push(`- 兄弟活跃任务（${siblings.length}）：${desc}${siblings.length > 6 ? ' 等' : ''}`)
  }
  for (const w of warnings.slice(0, 5)) {
    lines.push(`- [并发预警] ${w.message}`)
  }
  if (driftOverlaps.length > 0) {
    lines.push(`- [主干漂移] 与 ${radar.mainDrift.baseBranch} 重叠文件（${driftOverlaps.length}）：${driftOverlaps.slice(0, 5).join(', ')}`)
  }

  while (lines.length > 1 && Buffer.byteLength(lines.join('\n'), 'utf8') > maxBytes) {
    lines.pop()
  }
  return lines
}

/** 改前统一装配 contextBrief + concurrencyRadar + 活跃 topic 投影（供 edit-gate --pre-edit 复用）。 */
export function buildPreEditEnrichment({ workTreeRoot, mainRoot, checkedFiles = [], taskId = null, taskLedger = null, isWorktree = false } = {}) {
  const contextBrief = buildContextBrief(workTreeRoot, {
    paths: checkedFiles,
    keywords: taskLedger ? [taskLedger.taskId, taskLedger.slug].filter(Boolean) : [],
    excludeFiles: ['AGENTS.md'],
    limit: 3,
    budgetLines: 32,
    role: 'implementer',
  })
  const concurrencyRadar = projectConcurrencyRadar(mainRoot, {
    currentTaskId: taskId ?? taskLedger?.taskId ?? null,
    currentWorkRoot: workTreeRoot,
    currentFiles: checkedFiles,
    baseBranch: taskLedger?.baseBranch ?? null,
    baseSha: taskLedger?.baseSha ?? null,
  })
  const preTopic = readPreInitState(mainRoot, {
    taskId: taskId ?? taskLedger?.taskId ?? null,
    slug: taskLedger?.slug ?? null,
    branch: taskLedger?.branch ?? null,
    worktreePath: taskLedger?.worktreePath ?? (isWorktree ? workTreeRoot : null),
  })
  const activeTopic = preTopic ? { topicId: preTopic.topicId, decisions: preTopic.decisions ?? [], deadEnds: preTopic.deadEnds ?? [] } : null
  return { contextBrief, concurrencyRadar, activeTopic }
}

/** 格式化改前附加上下文行（并发雷达 + 常青简报 + 活跃 topic 决策与死路）。 */
export function formatPreEditEnrichmentLines(res = {}) {
  const out = []
  const radarLines = formatConcurrencyRadarLines(res.concurrencyRadar)
  if (radarLines.length > 0) out.push('', '--- Concurrency Radar ---', ...radarLines)
  const briefLines = formatContextBriefLines(res.contextBrief)
  if (briefLines.length > 0) out.push('', ...briefLines)
  if (res.activeTopic && ((res.activeTopic.decisions?.length ?? 0) > 0 || (res.activeTopic.deadEnds?.length ?? 0) > 0)) {
    out.push('', `--- Active Topic (${res.activeTopic.topicId}) ---`)
    for (const d of res.activeTopic.decisions ?? []) out.push(`  - 决策: ${d}`)
    for (const e of res.activeTopic.deadEnds ?? []) out.push(`  - 死路: ${e}`)
  }
  return out
}
