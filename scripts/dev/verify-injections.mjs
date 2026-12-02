#!/usr/bin/env node
/**
 * verify-injections.mjs —— 语义级故障矩阵、跨代兼容金丝雀与跨层契约矩阵统一执行入口。
 *
 * 复用 `kit/skills/lib/proc-budget.mjs` 并发与低优先级调度，并保留 `0/0` 逐字替换注入棘轮门禁：
 *   1. `fixtures-semantic-faults.mjs`（核心安全与门禁不变量语义级故障矩阵）
 *   2. `fixtures-schema-compat.mjs`（v0/v1/v2/v3 向后兼容金丝雀）
 *   3. `fixtures-cross-layer-contract.mjs`（orient === reviewPack / survey === review === govern 跨层契约）
 *
 * 用法：node scripts/dev/verify-injections.mjs [--only <keyword>] [--jobs 4]
 */

import { existsSync, readdirSync, rmSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { flushAndExit } from '../../kit/skills/lib/cli.mjs'
import { killProcessTree, supportsSafeDetachedSpawn } from '../../kit/skills/lib/exec.mjs'
import { applyLowPriority, resolveWorkerConcurrency } from '../../kit/skills/lib/proc-budget.mjs'
import { isMainModule } from '../lib/text.mjs'
import { resolveOnlyCandidateFiles } from './fixtures.mjs'
import { parseWorkerBudget } from './fixtures-runtime-budget.mjs'
import { INJECTIONS, VERBATIM_INJECTION_RATCHET_MAX, evaluateVerbatimInjectionRatchet } from './injections-data.mjs'

export { VERBATIM_INJECTION_RATCHET_MAX, evaluateVerbatimInjectionRatchet }

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..', '..')
const MATRIX_TIMEOUT_MS = 120000

export const SEMANTIC_MATRIX_FILES = Object.freeze([
  'fixtures-semantic-faults.mjs',
  'fixtures-schema-compat.mjs',
  'fixtures-cross-layer-contract.mjs',
])

/** 仅当全部选中注入均不触及 `docs/archive/` 时才允许跳过复制 `docs/archive`。 */
export function shouldSkipDocsArchive(injections) {
  for (const inj of injections ?? []) {
    if (!inj) continue
    const rels = [inj.file, ...(inj.alsoDropIn ?? []), ...(inj.alsoPatches ?? []).map((p) => p?.file)]
    for (const rel of rels) {
      const norm = String(rel ?? '').replace(/\\/g, '/')
      if (norm === 'docs/archive' || norm.startsWith('docs/archive/') || norm.includes('/docs/archive/')) return false
    }
  }
  return true
}

/** 构造隔离测试子进程环境：注入共享只读 Git/Bare 种子并显式删除装备种子防遮蔽 `kit/skills/**`。 */
export function buildInjectionChildEnv(baseEnv = process.env, sharedGitSeeds = {}) {
  const childEnv = {
    ...baseEnv,
    ...sharedGitSeeds,
    PF_NO_REAL_AUTH_PROBE: baseEnv?.PF_NO_REAL_AUTH_PROBE || '1',
  }
  delete childEnv.PF_SHARED_EQUIP_SEED
  delete childEnv.PF_SHARED_EQUIP_GIT_SEED
  return childEnv
}

/** 一次性收集基线目录树的直接子项名集合 `Map<dirRel, Set<string>>`。 */
export function collectBaseDirChildren(rootDir) {
  const map = new Map()
  if (!rootDir || !existsSync(rootDir)) return map
  const walk = (absDir, dirRel) => {
    const names = new Set()
    const subdirs = []
    for (const ent of readdirSync(absDir, { withFileTypes: true })) {
      names.add(ent.name)
      if (ent.isDirectory()) subdirs.push([join(absDir, ent.name), dirRel ? `${dirRel}/${ent.name}` : ent.name])
    }
    map.set(dirRel, names)
    for (const [subAbs, subRel] of subdirs) walk(subAbs, subRel)
  }
  walk(rootDir, '')
  return map
}

/** 按基线目录子项集确定性清理槽位新增残余文件或子目录。 */
export function pruneResidualByDirChildren(slotRoot, baseDirChildren) {
  if (!baseDirChildren || !slotRoot || !existsSync(slotRoot)) return 0
  let removed = 0
  for (const [dirRel, allowedNames] of baseDirChildren.entries()) {
    const dirAbs = dirRel ? join(slotRoot, dirRel) : slotRoot
    if (!existsSync(dirAbs)) continue
    let entries
    try { entries = readdirSync(dirAbs) } catch { continue }
    for (const name of entries) {
      if (allowedNames.has(name)) continue
      try {
        rmSync(join(dirAbs, name), { recursive: true, force: true, maxRetries: 5, retryDelay: 30 })
        removed += 1
      } catch { /* ignore */ }
    }
  }
  return removed
}

const HEAVY_EXPECT_RE = /(?:C5\/C6|多轮失效|写操作必须|multi-platform|collab|concurrency|onboarding|empirical|stoploss)/i

/** 估算单条注入相对成本用于 LPT（最长耗时优先）槽位派发。 */
export function estimateInjectionCost(inj, candidateFileCount = 0) {
  if (!inj) return 0
  if (inj.runner === 'preflight') {
    if (inj.phase === 'e2e') return 6000
    if (inj.phase === 'suite') return 4000
    if (inj.phase === 'contracts') return 1500
    return 5000
  }
  let score = 800 + Math.min(candidateFileCount, 20) * 350
  if (inj.domain) score += 600
  if (HEAVY_EXPECT_RE.test(`${inj.expect ?? ''} ${inj.file ?? ''}`)) score += 2000
  return score
}

export function buildLptOrder(items, getCandidateCount = (inj) => resolveOnlyCandidateFiles(inj?.expect ?? '').files.length) {
  return items
    .map((inj, origIdx) => ({ inj, origIdx, score: estimateInjectionCost(inj, getCandidateCount(inj)) }))
    .sort((a, b) => (b.score - a.score) || (a.origIdx - b.origIdx))
}

function runMatrixFileAsync(file, { only = null, jobs = 2 } = {}) {
  return new Promise((resolveDone) => {
    const useDetached = supportsSafeDetachedSpawn()
    const args = [join(HERE, 'fixtures.mjs'), '--fixture-files', file, '--jobs', String(Math.max(1, jobs))]
    if (only) args.push('--only', only)
    const child = spawn(process.execPath, args, {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      detached: useDetached,
      env: buildInjectionChildEnv(process.env),
    })
    if (child.pid) applyLowPriority(child.pid)
    let out = ''
    let err = ''
    let settled = false
    let timedOut = false
    let killFallback
    const finish = (status) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (killFallback) clearTimeout(killFallback)
      resolveDone({ file, status: timedOut ? 1 : (status ?? 1), timedOut, out, err })
    }
    const timer = setTimeout(() => {
      timedOut = true
      killProcessTree(child, useDetached)
      killFallback = setTimeout(() => finish(1), 3000)
      killFallback.unref?.()
    }, MATRIX_TIMEOUT_MS)
    timer.unref?.()
    child.stdout?.on('data', (c) => { out += c })
    child.stderr?.on('data', (c) => { err += c })
    child.on('close', finish)
    child.on('error', (e) => { err += `\n${e.message}`; finish(1) })
  })
}

if (isMainModule(import.meta.url, process.argv[1])) {
  const onlyEq = process.argv.find((a) => a.startsWith('--only='))
  const onlyIdx = process.argv.indexOf('--only')
  const argvOnly = onlyEq ? onlyEq.slice('--only='.length) : (onlyIdx >= 0 ? process.argv[onlyIdx + 1] : null)
  const jobsEq = process.argv.find((a) => a.startsWith('--jobs='))
  const jobsIdx = process.argv.indexOf('--jobs')
  const rawJobs = jobsEq ? jobsEq.slice('--jobs='.length) : (jobsIdx >= 0 ? process.argv[jobsIdx + 1] : null)
  const isDarwinCi = process.platform === 'darwin' && Boolean(process.env.CI)
  const envBudget = parseWorkerBudget(process.env)
  const resolvedJobs = resolveWorkerConcurrency({
    requestedJobs: rawJobs,
    cap: isDarwinCi ? 2 : (rawJobs !== null ? Infinity : 4),
  })
  const jobs = envBudget !== null ? Math.min(resolvedJobs, envBudget) : resolvedJobs

  const ratchet = evaluateVerbatimInjectionRatchet(INJECTIONS)
  if (!ratchet.ok) {
    process.stderr.write(`FAIL  ${ratchet.reason}\n`)
    await flushAndExit(1)
  }

  const perFileJobs = Math.max(1, Math.floor(jobs / Math.min(jobs, SEMANTIC_MATRIX_FILES.length)))
  const results = await Promise.all(
    SEMANTIC_MATRIX_FILES.map((file) => runMatrixFileAsync(file, { only: argvOnly, jobs: perFileJobs })),
  )

  let matchedTotal = 0
  let failedFiles = 0
  for (const r of results) {
    const combined = `${r.out}\n${r.err}`
    const zeroMatch = /没有命中任何|--only[^\n]*0 项|共 0 项/.test(combined)
    if (argvOnly && zeroMatch && r.status === 0) continue
    const passM = /行为断言：(\d+)\s*项通过/.exec(combined) ?? /行为断言：(\d+)\s*通过/.exec(combined)
    if (passM) matchedTotal += Number(passM[1])
    if (r.status !== 0) {
      failedFiles += 1
      process.stderr.write(`FAIL  [${r.file}] exit=${r.status}${r.timedOut ? ' (timeout)' : ''}\n${r.out}\n${r.err}\n`)
    } else {
      process.stdout.write(`PASS  [${r.file}] ${r.out.trim().split('\n').pop() ?? 'ok'}\n`)
    }
  }
  if (argvOnly && matchedTotal === 0 && failedFiles === 0) {
    process.stderr.write(`FAIL  --only ${argvOnly} 未命中语义故障/兼容/跨层契约矩阵中的任何用例。\n`)
    await flushAndExit(1)
  }
  process.stdout.write(failedFiles === 0
    ? `\n语义故障与契约矩阵复验：3 套矩阵全部通过（逐字注入棘轮 ${ratchet.verbatimCount}/${ratchet.maxAllowed}）。\n`
    : `\n语义故障与契约矩阵复验未通过：${failedFiles} 套矩阵失败。\n`)
  await flushAndExit(failedFiles === 0 ? 0 : 1)
}
