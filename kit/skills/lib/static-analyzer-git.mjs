/**
 * static-analyzer-git.mjs —— 纯叶 Git 历史与 `--first-parent` 主线拓扑采集模块（SCC = 0，严禁回引 `static-analyzer.mjs`）。
 *
 * 职责：
 * 1. 保留既有 `-n <maxChurnCommits> --name-only` 文件热度 `churn` 与隐性共变 `coChanges`（跳过 >30 文件批量提交）；
 * 2. 以零正则 `git log --first-parent -n <scanLimit + 1>`（`%cI`）采集主线拓扑，自动区分 merge-commit 与 squash/rebase 工作流；
 * 3. 超扫描上限时先截掉哨兵行并按需调用 `rev-list --first-parent --count` 获取全仓精确主线总数；
 * 4. `for-each-ref` 优先剥离附注标签真实提交哈希 `%(*objectname)`，统一归一 12 位小写 hex。
 */

import { execFileSync } from 'node:child_process'

import { gitRun, posixPath } from './git.mjs'
import { isTestOrFixtureFile } from './static-gates-comment-hygiene.mjs'
import { isNonRuntimeArtifactPath } from './tool-owned.mjs'

export const MAX_COCHANGE_COMMIT_FILES = 30
export const MAINLINE_SCAN_LIMIT = 2000
export const MAINLINE_MILESTONE_CACHE_LIMIT = 200
export const TAG_CACHE_LIMIT = 500

function isExcludedPath(rel) {
  return isNonRuntimeArtifactPath(rel, { preserveUserExtensions: true })
}

export function clampMainlineScanLimit(maxMainlineCommits = MAINLINE_SCAN_LIMIT) {
  return Math.max(1, Math.min(50000, Math.floor(Number(maxMainlineCommits) || MAINLINE_SCAN_LIMIT)))
}

export function buildEmptyMainline(scanLimit = MAINLINE_SCAN_LIMIT) {
  return {
    mode: 'merge',
    scanLimit: clampMainlineScanLimit(scanLimit),
    totalCommits: 0,
    totalMerges: 0,
    totalMilestones: 0,
    scannedCount: 0,
    truncated: false,
    milestones: [],
  }
}

export function gitExecSyncSafe(cwd, args, asBuffer = false) {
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

export function buildGitHistoryArgs(maxChurnCommits = 200, maxMainlineCommits = MAINLINE_SCAN_LIMIT) {
  const churnLimit = Math.max(1, Math.min(2000, Number(maxChurnCommits) || 200))
  const scanLimit = clampMainlineScanLimit(maxMainlineCommits)
  return {
    churnLimit,
    scanLimit,
    logArgs: ['--no-optional-locks', 'log', '-n', String(churnLimit), '--name-only', '--format=__PF_C__%H%x1f%aI%x1f%P%x1f%s'],
    tagArgs: [
      '--no-optional-locks', 'for-each-ref', '--sort=-creatordate',
      '--format=%(refname:short)%09%(creatordate:iso-strict)%09%(objectname)%09%(*objectname)%09%(subject)',
      'refs/tags',
    ],
    mainlineArgs: ['--no-optional-locks', 'log', '--first-parent', '-n', String(scanLimit + 1), '--format=%H%x1f%cI%x1f%P%x1f%s'],
    countCommitsArgs: ['--no-optional-locks', 'rev-list', '--first-parent', '--count', 'HEAD'],
    countMergesArgs: ['--no-optional-locks', 'rev-list', '--first-parent', '--merges', '--count', 'HEAD'],
  }
}

export function parseTagOutput(tagRes) {
  const tags = []
  if (tagRes?.ok && tagRes.stdout) {
    for (const rawLine of tagRes.stdout.replace(/\r\n/g, '\n').split('\n')) {
      if (!rawLine.trim()) continue
      const [name, date, objSha, peeledSha, ...rest] = rawLine.split('\t')
      const cleanName = String(name || '').trim()
      if (!cleanName) continue
      const rawSha = String(peeledSha || '').trim() || String(objSha || '').trim()
      const commitSha = rawSha ? rawSha.slice(0, 12).toLowerCase() : null
      tags.push({
        name: cleanName,
        date: String(date || '').trim() || null,
        sha: commitSha,
        subject: rest.join('\t').trim(),
      })
    }
  }
  return tags.slice(0, TAG_CACHE_LIMIT)
}

function parseMainlineLines(stdout, scanLimit) {
  const rawScanned = []
  if (!stdout) return { scanned: rawScanned, truncated: false }
  for (const rawLine of stdout.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim()
    if (!line) continue
    const [sha, date, parentsRaw, ...subjectParts] = line.split('\x1f')
    const cleanSha = String(sha || '').trim().slice(0, 12).toLowerCase()
    if (!cleanSha) continue
    const parents = String(parentsRaw || '').trim().split(/\s+/).filter(Boolean).map((p) => p.slice(0, 12).toLowerCase())
    rawScanned.push({
      sha: cleanSha,
      date: String(date || '').trim() || null,
      subject: subjectParts.join('\x1f').trim(),
      parents,
    })
  }
  const truncated = rawScanned.length > scanLimit
  const scanned = truncated ? rawScanned.slice(0, scanLimit) : rawScanned
  return { scanned, truncated }
}

function parseCountOutput(res) {
  if (!res?.ok || !res.stdout) return null
  const n = Number.parseInt(String(res.stdout).trim(), 10)
  return Number.isInteger(n) && n >= 0 ? n : null
}

export function parseMainlineOutput(mainlineRes, scanLimit = MAINLINE_SCAN_LIMIT, countMeta = null) {
  const effLimit = clampMainlineScanLimit(scanLimit)
  if (!mainlineRes?.ok || !mainlineRes.stdout) {
    return { mainline: buildEmptyMainline(effLimit), merges: [] }
  }
  const { scanned, truncated } = parseMainlineLines(mainlineRes.stdout, effLimit)
  const mainlineMerges = scanned.filter((c) => c.parents.length >= 2)
  const mode = mainlineMerges.length >= 2 ? 'merge' : 'first-parent'
  const totalCommits = Number.isInteger(countMeta?.totalCommits) && countMeta.totalCommits >= scanned.length
    ? countMeta.totalCommits
    : scanned.length
  const totalMerges = Number.isInteger(countMeta?.totalMerges) && countMeta.totalMerges >= mainlineMerges.length
    ? countMeta.totalMerges
    : mainlineMerges.length
  const milestones = (mode === 'merge' ? mainlineMerges : scanned).slice(0, MAINLINE_MILESTONE_CACHE_LIMIT)
  const totalMilestones = mode === 'merge' ? totalMerges : totalCommits
  return {
    mainline: {
      mode,
      scanLimit: effLimit,
      totalCommits,
      totalMerges,
      totalMilestones,
      scannedCount: scanned.length,
      truncated,
      milestones,
    },
    merges: mainlineMerges.slice(0, MAINLINE_MILESTONE_CACHE_LIMIT),
  }
}

export function parseGitHistoryOutputs(logRes, tagRes, mainlineRes = null, countMeta = null) {
  const churn = {}
  const commitCounts = {}
  const pairCounts = new Map()
  let skippedBulkCommits = 0
  let degradedReason = null
  if (!logRes?.ok) {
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
        if (!isExcludedPath(rel) && !isTestOrFixtureFile(rel)) {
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
        const [, date] = line.slice(8).split('\x1f')
        curDate = date || null
        continue
      }
      const rel = posixPath(line).replace(/^\.\//, '')
      if (rel) curFiles.add(rel)
    }
    flushCommit()
  }

  const tags = parseTagOutput(tagRes)
  const scanLimit = clampMainlineScanLimit(countMeta?.scanLimit ?? MAINLINE_SCAN_LIMIT)
  let mainline
  let merges
  if (countMeta?.cachedMainline) {
    mainline = countMeta.cachedMainline
    merges = Array.isArray(countMeta.cachedMerges) ? countMeta.cachedMerges : []
  } else {
    const parsed = parseMainlineOutput(mainlineRes, scanLimit, countMeta)
    mainline = parsed.mainline
    merges = parsed.merges
  }

  return { churn, commitCounts, pairCounts, skippedBulkCommits, merges, tags, mainline, degradedReason }
}

function normalizeCollectOpts(opts) {
  if (typeof opts === 'number') {
    return { maxChurnCommits: opts, maxMainlineCommits: MAINLINE_SCAN_LIMIT, cachedMainline: null, cachedMerges: null }
  }
  return {
    maxChurnCommits: opts?.maxChurnCommits ?? 200,
    maxMainlineCommits: opts?.maxMainlineCommits ?? MAINLINE_SCAN_LIMIT,
    cachedMainline: opts?.cachedMainline ?? null,
    cachedMerges: opts?.cachedMerges ?? null,
  }
}

export async function collectGitHistory(repoRoot, opts = {}) {
  const { maxChurnCommits, maxMainlineCommits, cachedMainline, cachedMerges } = normalizeCollectOpts(opts)
  const { scanLimit, logArgs, tagArgs, mainlineArgs, countCommitsArgs, countMergesArgs } = buildGitHistoryArgs(maxChurnCommits, maxMainlineCommits)
  if (cachedMainline) {
    const [logRes, tagRes] = await Promise.all([gitRun(repoRoot, logArgs), gitRun(repoRoot, tagArgs)])
    return parseGitHistoryOutputs(logRes, tagRes, null, { scanLimit, cachedMainline, cachedMerges })
  }
  const [logRes, tagRes, mainlineRes] = await Promise.all([
    gitRun(repoRoot, logArgs),
    gitRun(repoRoot, tagArgs),
    gitRun(repoRoot, mainlineArgs),
  ])
  const countMeta = { scanLimit, totalCommits: null, totalMerges: null }
  if (mainlineRes.ok && mainlineRes.stdout) {
    const { scanned, truncated } = parseMainlineLines(mainlineRes.stdout, scanLimit)
    if (truncated) {
      const hasMergeMode = scanned.filter((c) => c.parents.length >= 2).length >= 2
      const [commitsRes, mergesRes] = await Promise.all([
        gitRun(repoRoot, countCommitsArgs),
        hasMergeMode ? gitRun(repoRoot, countMergesArgs) : Promise.resolve({ ok: false, stdout: '' }),
      ])
      countMeta.totalCommits = parseCountOutput(commitsRes)
      countMeta.totalMerges = parseCountOutput(mergesRes)
    }
  }
  return parseGitHistoryOutputs(logRes, tagRes, mainlineRes, countMeta)
}

export function collectGitHistorySync(repoRoot, opts = {}) {
  const { maxChurnCommits, maxMainlineCommits, cachedMainline, cachedMerges } = normalizeCollectOpts(opts)
  const { scanLimit, logArgs, tagArgs, mainlineArgs, countCommitsArgs, countMergesArgs } = buildGitHistoryArgs(maxChurnCommits, maxMainlineCommits)
  const logRes = gitExecSyncSafe(repoRoot, logArgs, false)
  const tagRes = gitExecSyncSafe(repoRoot, tagArgs, false)
  if (cachedMainline) {
    return parseGitHistoryOutputs(logRes, tagRes, null, { scanLimit, cachedMainline, cachedMerges })
  }
  const mainlineRes = gitExecSyncSafe(repoRoot, mainlineArgs, false)
  const countMeta = { scanLimit, totalCommits: null, totalMerges: null }
  if (mainlineRes.ok && mainlineRes.stdout) {
    const { scanned, truncated } = parseMainlineLines(mainlineRes.stdout, scanLimit)
    if (truncated) {
      const hasMergeMode = scanned.filter((c) => c.parents.length >= 2).length >= 2
      countMeta.totalCommits = parseCountOutput(gitExecSyncSafe(repoRoot, countCommitsArgs, false))
      if (hasMergeMode) {
        countMeta.totalMerges = parseCountOutput(gitExecSyncSafe(repoRoot, countMergesArgs, false))
      }
    }
  }
  return parseGitHistoryOutputs(logRes, tagRes, mainlineRes, countMeta)
}

export function buildDegradedHistory(isGit, isUnborn, scanLimit = MAINLINE_SCAN_LIMIT) {
  return {
    churn: {},
    commitCounts: {},
    pairCounts: new Map(),
    skippedBulkCommits: 0,
    merges: [],
    tags: [],
    mainline: buildEmptyMainline(scanLimit),
    degradedReason: !isGit ? 'non-git-repo' : (isUnborn ? 'unborn-head' : null),
  }
}
