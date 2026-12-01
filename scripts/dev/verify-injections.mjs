#!/usr/bin/env node
/**
 * 故障注入复验：逐个把关键判据拆掉，确认对应的断言真的变红。
 *
 * 这不是测试的一部分，是**证明测试不是空的**。测试全绿有两种可能——代码对了，或者
 * 测试什么都没测；只有亲眼看到它红过，才排除后一种。
 *
 * 用法：node scripts/dev/verify-injections.mjs [--only I12] [--jobs 6]
 */

import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { flushAndExit } from '../../kit/skills/lib/cli.mjs'
import { killProcessTree, supportsSafeDetachedSpawn } from '../../kit/skills/lib/exec.mjs'
import { applyLowPriority, resolveWorkerConcurrency } from '../../kit/skills/lib/proc-budget.mjs'
import { isMainModule } from '../lib/text.mjs'
import { resolveOnlyCandidateFiles } from './fixtures.mjs'
import { createSharedFixtureSeeds } from './fixtures-helpers.mjs'
import { parseWorkerBudget } from './fixtures-runtime-budget.mjs'
import { INJECTIONS, VERBATIM_INJECTION_RATCHET_MAX, evaluateVerbatimInjectionRatchet } from './injections-data.mjs'

export { VERBATIM_INJECTION_RATCHET_MAX, evaluateVerbatimInjectionRatchet }

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..', '..')
const INJ_STEP_TIMEOUT_MS = 90000

/**
 * 复验必须在**独立副本**里做，而且每条注入各用一份独立子进程。
 * SANDBOX / STAGING 仅在主入口初始化，避免测试夹具导入纯函数时泄漏空临时目录。
 */
let SANDBOX = ''
let STAGING = ''
let SHARED_GIT_SEEDS = {}
let BASE_DIR_CHILDREN = null

/** 复制时跳过的相对目录：`.git` 复验用不上，`node_modules` 与 `.worktrees` 是本地状态（基于相对路径校验以兼容在 worktree 内直接运行）。 */
const COPY_SKIP = /(?:^|[\\/])(?:\.git|node_modules|\.worktrees)(?:[\\/]|$)/
const COPY_SKIP_WITH_ARCHIVE = /(?:^|[\\/])(?:\.git|node_modules|\.worktrees|docs[\\/]archive)(?:[\\/]|$)/

/** 仅当全部选中注入均不触及 `docs/archive/` 时才允许跳过复制 `docs/archive`。 */
export function shouldSkipDocsArchive(injections) {
  for (const inj of injections ?? []) {
    if (!inj) continue
    const rels = [inj.file, ...(inj.alsoDropIn ?? []), ...(inj.alsoPatches ?? []).map((p) => p?.file)]
    for (const rel of rels) {
      const norm = String(rel ?? '').replace(/\\/g, '/')
      if (norm === 'docs/archive' || norm.startsWith('docs/archive/') || norm.includes('/docs/archive/')) {
        return false
      }
    }
  }
  return true
}

function cloneTree(from, to, { skipDocsArchive = false } = {}) {
  const skipRe = skipDocsArchive ? COPY_SKIP_WITH_ARCHIVE : COPY_SKIP
  cpSync(from, to, {
    recursive: true,
    filter: (src) => src === from || !skipRe.test(relative(from, src)),
  })
  return to
}

function removeTree(dir) {
  if (!dir) return
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch { /* 留给系统清理 */ }
}

/**
 * 构造注入子进程环境：注入共享只读 Git/Bare 种子，并**显式删除**装备种子变量，
 * 防止外层环境携带的 `PF_SHARED_EQUIP_SEED` / `PF_SHARED_EQUIP_GIT_SEED` 遮蔽 `kit/skills/**` 故障注入。
 */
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

/**
 * 一次性收集基线目录树的直接子项名集合 `Map<dirRel, Set<string>>`：
 * 不依赖 NTFS `mtimeMs`（避免 1–15.6ms 同 tick 漏检竞态）。
 */
export function collectBaseDirChildren(rootDir) {
  const map = new Map()
  if (!rootDir || !existsSync(rootDir)) return map
  const walk = (absDir, dirRel) => {
    const names = new Set()
    const subdirs = []
    for (const ent of readdirSync(absDir, { withFileTypes: true })) {
      names.add(ent.name)
      if (ent.isDirectory()) {
        subdirs.push([join(absDir, ent.name), dirRel ? `${dirRel}/${ent.name}` : ent.name])
      }
    }
    map.set(dirRel, names)
    for (const [subAbs, subRel] of subdirs) walk(subAbs, subRel)
  }
  walk(rootDir, '')
  return map
}

/**
 * 按基线目录子项集确定性清理槽位新增残余：
 * 对每个基线目录执行轻量 `readdirSync(dirAbs)`（无 `withFileTypes`），凡不在基线 `Set` 中的文件或整棵新增子目录一律递归删除。
 */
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

/** 用 spawn + Promise 而不是 spawnSync：关闭 stdin、隔离装备种子并附带 90s 看门狗强杀树防止并发挂死。 */
function runNodeAsync(scriptPath, args, cwd, label = '') {
  return new Promise((resolveDone) => {
    const useDetached = supportsSafeDetachedSpawn()
    const child = spawn(process.execPath, [scriptPath, ...args], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      detached: useDetached,
      env: buildInjectionChildEnv(process.env, SHARED_GIT_SEEDS),
    })
    if (child.pid) applyLowPriority(child.pid)
    let out = ''
    let err = ''
    let settled = false
    let timedOut = false
    let killFallback
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (killFallback) clearTimeout(killFallback)
      resolveDone({ out, err, timedOut, step: label })
    }
    const timer = setTimeout(() => {
      timedOut = true
      killProcessTree(child, useDetached)
      killFallback = setTimeout(finish, 3000)
      killFallback.unref?.()
    }, INJ_STEP_TIMEOUT_MS)
    timer.unref?.()
    child.stdout?.on('data', (chunk) => { out += chunk })
    child.stderr?.on('data', (chunk) => { err += chunk })
    child.on('close', finish)
    child.on('error', (error) => { err += `\n${error.message}`; finish() })
  })
}

const CANDIDATE_FILES_CACHE = new Map()

function getCandidateFilesForExpect(expect) {
  if (!expect) return []
  if (!CANDIDATE_FILES_CACHE.has(expect)) {
    CANDIDATE_FILES_CACHE.set(expect, resolveOnlyCandidateFiles(expect).files)
  }
  return CANDIDATE_FILES_CACHE.get(expect)
}

const HEAVY_EXPECT_RE = /(?:C5\/C6|多轮失效|写操作必须|multi-platform|collab|concurrency|onboarding|empirical|stoploss)/i

/** 估算单条注入相对成本用于 LPT（最长耗时优先）槽位派发，消除尾部空转。 */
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

export function buildLptOrder(items, getCandidateCount = (inj) => getCandidateFilesForExpect(inj.expect).length) {
  return items
    .map((inj, origIdx) => ({ inj, origIdx, score: estimateInjectionCost(inj, getCandidateCount(inj)) }))
    .sort((a, b) => (b.score - a.score) || (a.origIdx - b.origIdx))
}

async function runFixturesIn(root, expect = '', injId = '', { domain = '', fixtureFiles = [] } = {}) {
  const args = []
  if (domain) args.push('--domain', domain)
  else if (fixtureFiles.length > 0) args.push('--fixture-files', fixtureFiles.join(','))
  if (expect) args.push('--only', expect, '--bail-on', expect)
  const { out, err, timedOut, step } = await runNodeAsync(
    join(root, 'scripts', 'dev', 'fixtures.mjs'),
    args,
    root,
    `${injId || 'inj'}:fixtures`,
  )
  const all = `${out}\n${err}`
  return {
    timedOut,
    timedOutStep: step,
    failed: all.split('\n').filter((l) => l.startsWith('FAIL')),
    summary: all.split('\n').filter((l) => /行为断言/.test(l)).join(' '),
  }
}

async function runPreflightIn(root, injId = '', { phase = '' } = {}) {
  const args = phase ? ['--only-phase', phase] : []
  const { out, err, timedOut, step } = await runNodeAsync(
    join(root, 'scripts', 'dev', 'preflight.mjs'),
    args,
    root,
    `${injId || 'inj'}:preflight${phase ? `:${phase}` : ''}`,
  )
  return {
    timedOut,
    timedOutStep: step,
    failed: `${out}\n${err}`.split('\n').filter((l) => l.startsWith('FAIL')),
  }
}

/**
 * 两套门禁都问，但按代价排序。
 * 判据只有一条：拆掉一处之后，只要有任何一道门禁报出来，就算有人看着它。
 */
async function runBothIn(root, injOrExpect, injId = '') {
  const inj = typeof injOrExpect === 'object' && injOrExpect !== null
    ? injOrExpect
    : { expect: injOrExpect, id: injId }
  const expect = inj.expect
  const id = inj.id || injId
  const fixtureFiles = getCandidateFilesForExpect(expect)
  if (!expect) {
    const pre = await runPreflightIn(root, id)
    if (pre.timedOut) return pre
    const fix = await runFixturesIn(root, '', id)
    if (fix.timedOut) return fix
    return { failed: [...pre.failed, ...fix.failed] }
  }
  if (inj.runner === 'preflight') {
    if (inj.phase) {
      const fastPre = await runPreflightIn(root, id, { phase: inj.phase })
      if (fastPre.timedOut || fastPre.failed.some((line) => line.includes(expect))) return fastPre
    }
    const pre = await runPreflightIn(root, id)
    if (pre.timedOut || pre.failed.some((line) => line.includes(expect))) return pre
    const fix = await runFixturesIn(root, expect, id, { fixtureFiles })
    if (fix.timedOut) return fix
    return { failed: [...pre.failed, ...fix.failed] }
  }
  if (inj.domain) {
    const domFix = await runFixturesIn(root, expect, id, { domain: inj.domain })
    if (domFix.timedOut || domFix.failed.some((line) => line.includes(expect))) return domFix
  }
  const fix = await runFixturesIn(root, expect, id, { fixtureFiles })
  if (fix.timedOut) return fix
  if (fix.failed.some((line) => line.includes(expect))) return fix
  const pre = await runPreflightIn(root, id)
  if (pre.timedOut) return pre
  if (pre.failed.some((line) => line.includes(expect))) return pre
  return { failed: [...pre.failed, ...fix.failed] }
}

/**
 * 在复用的 worker 干净基线副本上精确修改目标文件并运行对应门禁，结束后还原被修改文件并以基线目录子项集清除全部新增残余。
 */
async function runInjectionInSlot(inj, root) {
  const modifiedRels = []
  try {
    const targets = [[inj.file, inj.from, inj.to]]
    for (const other of inj.alsoDropIn ?? []) targets.push([other, inj.from, inj.to])
    for (const patch of inj.alsoPatches ?? []) targets.push([patch.file, patch.from, patch.to])

    for (const [rel, from, to] of targets) {
      const full = join(root, rel)
      const original = readFileSync(full, 'utf8')
      const lfOriginal = original.replace(/\r\n/g, '\n')
      const lfFrom = String(from).replace(/\r\n/g, '\n')
      if (!lfOriginal.includes(lfFrom)) {
        return { id: inj.id, what: inj.what, skipped: `${rel} 里找不到要替换的那一段` }
      }
      if (!modifiedRels.includes(rel)) modifiedRels.push(rel)
      const replaced = lfOriginal.replace(lfFrom, String(to).replace(/\r\n/g, '\n'))
      writeFileSync(full, original.includes('\r\n') ? replaced.replace(/\n/g, '\r\n') : replaced, 'utf8')
    }

    let result = await runBothIn(root, inj)
    if (result.timedOut) {
      result = await runBothIn(root, inj)
    }
    if (result.timedOut) {
      return { id: inj.id, what: inj.what, skipped: `执行超时 (>${INJ_STEP_TIMEOUT_MS}ms): ${result.timedOutStep}` }
    }
    const sample = result.failed.find((line) => line.includes(inj.expect))
    return { id: inj.id, what: inj.what, hit: Boolean(sample), sample }
  } finally {
    for (const rel of modifiedRels) {
      const src = join(STAGING, rel)
      const dst = join(root, rel)
      if (existsSync(src)) {
        mkdirSync(dirname(dst), { recursive: true })
        copyFileSync(src, dst)
      }
    }
    pruneResidualByDirChildren(root, BASE_DIR_CHILDREN)
  }
}

/** 有限并发槽位池：仅预建 `lanes` 份隔离副本，按 LPT 顺序派发，每条注入独享干净子进程。 */
async function runWithSlotPool(items, limit, { skipDocsArchive = false } = {}) {
  const results = new Array(items.length)
  const ordered = buildLptOrder(items)
  const laneCount = Math.min(limit, ordered.length)
  let cursor = 0
  const lanes = Array.from({ length: laneCount }, async (_, laneIdx) => {
    const slotRoot = cloneTree(STAGING, join(SANDBOX, `slot-${laneIdx}`), { skipDocsArchive })
    try {
      while (cursor < ordered.length) {
        const entry = ordered[cursor++]
        results[entry.origIdx] = await runInjectionInSlot(entry.inj, slotRoot)
      }
    } finally {
      removeTree(slotRoot)
    }
  })
  await Promise.all(lanes)
  return results
}

if (isMainModule(import.meta.url, process.argv[1])) {
  const onlyEq = process.argv.find((a) => a.startsWith('--only='))
  const onlyIndex = process.argv.indexOf('--only')
  const argvOnly = onlyEq ? onlyEq.slice('--only='.length) : (onlyIndex >= 0 ? process.argv[onlyIndex + 1] : undefined)
  const jobsEq = process.argv.find((a) => a.startsWith('--jobs='))
  const jobsIndex = process.argv.indexOf('--jobs')
  const rawJobs = jobsEq ? jobsEq.slice('--jobs='.length) : (jobsIndex >= 0 ? process.argv[jobsIndex + 1] : null)
  const isDarwinCi = process.platform === 'darwin' && Boolean(process.env.CI)
  const envBudget = parseWorkerBudget(process.env)
  const resolvedJobs = resolveWorkerConcurrency({
    requestedJobs: rawJobs,
    cap: isDarwinCi ? 2 : (rawJobs !== null ? Infinity : 6),
  })
  const jobs = envBudget !== null ? Math.min(resolvedJobs, envBudget) : resolvedJobs

  const holes = []
  for (let i = 0; i < INJECTIONS.length; i += 1) if (!(i in INJECTIONS)) holes.push(i)
  if (holes.length > 0) {
    process.stderr.write(`注入表有 ${holes.length} 处空洞（位置 ${holes.join(', ')}）——多半是某处多了一个逗号。\n`)
    await flushAndExit(1)
  }

  const ratchet = evaluateVerbatimInjectionRatchet(INJECTIONS)
  if (!ratchet.ok) {
    process.stderr.write(`FAIL  ${ratchet.reason}\n`)
    await flushAndExit(1)
  }

  const onlyIds = argvOnly
    ? new Set(String(argvOnly).split(',').map((s) => s.trim()).filter(Boolean))
    : null
  const selected = onlyIds ? INJECTIONS.filter((i) => onlyIds.has(i.id)) : INJECTIONS
  if (argvOnly && selected.length === 0) {
    process.stderr.write(`没有注入匹配 --only ${argvOnly}：编号写错时会一条都不跑，而「没跑」看着和「全过」一样。\n`)
    await flushAndExit(1)
  }

  SANDBOX = mkdtempSync(join(tmpdir(), 'pf-inj-'))
  STAGING = join(SANDBOX, 'base')
  process.on('exit', () => removeTree(SANDBOX))

  const skipDocsArchive = shouldSkipDocsArchive(selected)
  cloneTree(ROOT, STAGING, { skipDocsArchive })
  BASE_DIR_CHILDREN = collectBaseDirChildren(STAGING)
  SHARED_GIT_SEEDS = await createSharedFixtureSeeds(join(SANDBOX, 'seeds'), { includeEquip: false })

  const results = await runWithSlotPool(selected, jobs, { skipDocsArchive })

  const badItems = []
  for (const result of results) {
    if (result.skipped) {
      process.stdout.write(`${result.id} 跳过：${result.skipped}\n`)
      badItems.push(`${result.id}(跳过:${result.skipped})`)
    } else if (result.hit) {
      process.stdout.write(`${result.id} 红了（正确）：${result.what}\n    ${result.sample.slice(0, 110)}\n`)
    } else {
      process.stdout.write(`${result.id} **没红**（判据被拆掉却没人报）：${result.what}\n`)
      badItems.push(`${result.id}(没红)`)
    }
  }

  const bad = badItems.length
  process.stdout.write(bad === 0
    ? `\n故障注入复验：${selected.length} 条判据都能被抓到。\n`
    : `\n故障注入复验未通过：${bad} 处有问题（${badItems.slice(0, 8).join('; ')}）。\n`)
  await flushAndExit(bad === 0 ? 0 : 1)
}
