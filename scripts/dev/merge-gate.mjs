#!/usr/bin/env node
/**
 * merge-gate.mjs —— 合入门禁编排器：按流水线结构派生清单，经三阶段 CPU 预算 DAG 实跑，输出四档结论。
 *
 * ## 三阶段 CPU 预算 DAG
 *
 * 1. Stage 1 (`fast-readonly`)：非重型只读校验步（含 `eval-routing-refusal.mjs`）有限并发，任一步失败即阻断，不进入 Stage 2/3；
 * 2. Stage 2 (`exclusive-bench`)：`bench.mjs` 绝对独占执行，零并发争抢保校准精度，失败立即短路阻断 Stage 3；
 * 3. Stage 3 (`heavy-parallel`)：`fixtures.mjs` / `verify-injections.mjs` / `e2e-zip-harness.mjs` / `blind-run-harness.mjs`
 *    按 `maxConcurrentHeavy` 核预算错峰并发，经 `PF_WORKER_BUDGET` 透传核上限且不改写派生命令文本。
 *
 * 用法：
 *   node scripts/dev/merge-gate.mjs             # 派生并三阶段实跑
 *   node scripts/dev/merge-gate.mjs --dry-run   # 只派生，不跑（结论一定是 unverified）
 *   node scripts/dev/merge-gate.mjs --json
 */

import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { flushAndExit, parseStandardCli } from '../../kit/skills/lib/cli.mjs'
import { EXIT } from '../../kit/skills/lib/exit-codes.mjs'
import { deriveMergeGate, formatMergeGate, GATE_VERDICT } from '../../kit/skills/lib/gate-truth.mjs'
import { isMainModule } from '../../kit/skills/lib/git.mjs'
import { applyLowPriority, resolveWorkerConcurrency } from '../../kit/skills/lib/proc-budget.mjs'
import { buildMergeGateTimingSummary } from './fixtures-runtime-budget.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

/** 将单条派生命令划入三阶段之一：`exclusive-bench` | `heavy-parallel` | `fast-readonly`。 */
export function classifyGateStep(cmd) {
  const s = String(cmd ?? '')
  if (/\bbench\.mjs\b/.test(s)) return 'exclusive-bench'
  if (/(?:fixtures\.mjs|verify-injections\.mjs|e2e-zip-harness\.mjs|blind-run-harness\.mjs)/.test(s)) {
    return 'heavy-parallel'
  }
  return 'fast-readonly'
}

function heavyStepWeight(cmd) {
  const s = String(cmd ?? '')
  if (/fixtures\.mjs/.test(s)) return 45
  if (/verify-injections\.mjs/.test(s)) return 30
  if (/e2e-zip-harness\.mjs/.test(s)) return 25
  return 25
}

function allocateWaveBudgets(waveItems, totalBudget) {
  const k = waveItems.length
  if (k === 0) return []
  if (k === 1) return [totalBudget]
  const totalWeight = waveItems.reduce((acc, it) => acc + it.weight, 0)
  const raw = waveItems.map((it) => (totalBudget * it.weight) / totalWeight)
  const alloc = raw.map((v) => Math.max(2, Math.floor(v)))
  let sum = alloc.reduce((acc, v) => acc + v, 0)
  while (sum > totalBudget) {
    let maxIdx = -1
    for (let i = 0; i < k; i += 1) {
      if (alloc[i] > 2 && (maxIdx < 0 || alloc[i] > alloc[maxIdx])) maxIdx = i
    }
    if (maxIdx < 0) break
    alloc[maxIdx] -= 1
    sum -= 1
  }
  if (sum < totalBudget) {
    const order = raw
      .map((v, i) => ({ i, rem: v - alloc[i] }))
      .sort((a, b) => (b.rem - a.rem) || (a.i - b.i))
    let cursor = 0
    while (sum < totalBudget && order.length > 0) {
      alloc[order[cursor % order.length].i] += 1
      sum += 1
      cursor += 1
    }
  }
  return alloc
}

/**
 * 规划三阶段 CPU 预算调度计划：
 * - Stage 1 (`fast-readonly`)：并发 `Math.min(budget, 4)`；
 * - Stage 2 (`exclusive-bench`)：绝对独占（并发固定 `1`）；
 * - Stage 3 (`heavy-parallel`)：`maxConcurrentHeavy = budget <= 3 ? 1 : Math.min(heavySteps.length, Math.floor(budget / 2), 3)`，
 *   按权重分配且任意时刻活跃步预算总和 `<= budget`、单路下限 `2` 核（`budget <= 3` 时串行独享 `budget`）。
 */
export function planMergeGateSchedule(preparedSteps, totalBudget) {
  const budget = Math.max(1, Math.floor(Number(totalBudget) || 1))
  const fastEntries = []
  const benchEntries = []
  const heavyEntries = []

  for (const entry of preparedSteps ?? []) {
    const stage = classifyGateStep(entry?.step?.cmd)
    if (stage === 'exclusive-bench') benchEntries.push({ ...entry, stage })
    else if (stage === 'heavy-parallel') heavyEntries.push({ ...entry, stage, weight: heavyStepWeight(entry?.step?.cmd) })
    else fastEntries.push({ ...entry, stage })
  }

  heavyEntries.sort((a, b) => (b.weight - a.weight) || (a.idx - b.idx))
  const maxConcurrentHeavy = heavyEntries.length === 0
    ? 0
    : (budget <= 3 ? 1 : Math.min(heavyEntries.length, Math.floor(budget / 2), 3))

  let scheduledHeavy
  if (maxConcurrentHeavy <= 1) {
    scheduledHeavy = heavyEntries.map((item) => ({ ...item, workerBudget: budget }))
  } else {
    const firstWave = heavyEntries.slice(0, maxConcurrentHeavy)
    const waveBudgets = allocateWaveBudgets(firstWave, budget)
    const minWaveBudget = Math.max(2, Math.min(...waveBudgets))
    scheduledHeavy = heavyEntries.map((item, pos) => ({
      ...item,
      workerBudget: pos < maxConcurrentHeavy ? waveBudgets[pos] : minWaveBudget,
    }))
  }

  return {
    totalBudget: budget,
    stage1: {
      name: 'fast-readonly',
      concurrency: fastEntries.length > 0 ? Math.min(budget, 4, fastEntries.length) : 0,
      entries: fastEntries,
    },
    stage2: {
      name: 'exclusive-bench',
      concurrency: benchEntries.length > 0 ? 1 : 0,
      entries: benchEntries,
    },
    stage3: {
      name: 'heavy-parallel',
      maxConcurrentHeavy,
      entries: scheduledHeavy,
    },
  }
}

function runStepAsync(step, cwd, extraEnv = {}, stage = 'fast-readonly') {
  return new Promise((resolvePromise) => {
    const started = Date.now()
    const child = spawn(step.cmd, {
      cwd,
      shell: true,
      windowsHide: true,
      env: { ...process.env, ...extraEnv },
    })
    if (child.pid && stage !== 'exclusive-bench') applyLowPriority(child.pid)
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      try { child.kill() } catch { /* ignore */ }
    }, 30 * 60 * 1000)
    child.stdout?.on('data', (c) => { stdout = `${stdout}${c}`.slice(-4000) })
    child.stderr?.on('data', (c) => { stderr = `${stderr}${c}`.slice(-4000) })
    const done = (status, error = null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolvePromise({
        ...step,
        stage,
        status: status ?? 1,
        durationMs: Date.now() - started,
        stdoutTail: stdout.slice(-1200),
        stderrTail: stderr.slice(-1200),
        error,
      })
    }
    child.on('error', (err) => done(1, String(err?.message ?? err)))
    child.on('close', (code) => done(code ?? 1, null))
  })
}

async function runPoolBounded(tasks, concurrency = 4) {
  const results = new Array(tasks.length)
  let nextIdx = 0
  const width = Math.max(1, Math.min(concurrency, tasks.length))
  const workers = Array.from({ length: width }, async () => {
    while (nextIdx < tasks.length) {
      const idx = nextIdx++
      results[idx] = await tasks[idx]()
    }
  })
  await Promise.all(workers)
  return results
}

/**
 * 执行三阶段 DAG：
 * - Stage 1 任一步失败即阻断，跳过 Stage 2 与 Stage 3；
 * - Stage 2 独占串行，任一步失败立即短路阻断 Stage 3；
 * - Stage 3 按 `maxConcurrentHeavy` 并发并通过 `entry.workerBudget` 透传核预算。
 */
export async function executeMergeGateSchedule(schedule, totalSteps, runner) {
  const resultsByIdx = new Array(totalSteps)
  const stageDurationsMs = { fastReadonlyMs: 0, exclusiveBenchMs: 0, heavyParallelMs: 0 }
  const startedAll = Date.now()

  // Stage 1: fast-readonly
  if (schedule.stage1.entries.length > 0) {
    const t1 = Date.now()
    const s1Results = await runPoolBounded(
      schedule.stage1.entries.map((entry) => () => runner(entry, {})),
      schedule.stage1.concurrency,
    )
    stageDurationsMs.fastReadonlyMs = Date.now() - t1
    let s1Failed = false
    for (let i = 0; i < schedule.stage1.entries.length; i += 1) {
      resultsByIdx[schedule.stage1.entries[i].idx] = s1Results[i]
      if (s1Results[i].status !== 0) s1Failed = true
    }
    if (s1Failed) {
      return { resultsByIdx, stageDurationsMs, totalWallMs: Date.now() - startedAll, shortCircuitedAt: 'fast-readonly' }
    }
  }

  // Stage 2: exclusive-bench (strictly serial, exclusive, short-circuits Stage 3 on failure)
  if (schedule.stage2.entries.length > 0) {
    const t2 = Date.now()
    let s2Failed = false
    for (const entry of schedule.stage2.entries) {
      const res = await runner(entry, {})
      resultsByIdx[entry.idx] = res
      if (res.status !== 0) {
        s2Failed = true
        break
      }
    }
    stageDurationsMs.exclusiveBenchMs = Date.now() - t2
    if (s2Failed) {
      return { resultsByIdx, stageDurationsMs, totalWallMs: Date.now() - startedAll, shortCircuitedAt: 'exclusive-bench' }
    }
  }

  // Stage 3: heavy-parallel
  if (schedule.stage3.entries.length > 0) {
    const t3 = Date.now()
    const s3Results = await runPoolBounded(
      schedule.stage3.entries.map((entry) => () => runner(entry, { PF_WORKER_BUDGET: String(entry.workerBudget) })),
      schedule.stage3.maxConcurrentHeavy,
    )
    stageDurationsMs.heavyParallelMs = Date.now() - t3
    for (let i = 0; i < schedule.stage3.entries.length; i += 1) {
      resultsByIdx[schedule.stage3.entries[i].idx] = s3Results[i]
    }
  }

  return { resultsByIdx, stageDurationsMs, totalWallMs: Date.now() - startedAll, shortCircuitedAt: null }
}

function printHelp() {
  process.stdout.write([
    '用法：node scripts/dev/merge-gate.mjs [--dry-run] [--json] [--jobs <n>]',
    '',
    '从流水线结构派生合入门禁清单，按三阶段 CPU 预算 DAG 实跑，输出四档结论。',
    '  --dry-run   只派生不执行（结论为 unverified，不是通过）',
    '  --json      机读输出',
    '  --jobs <n>  显式覆盖总并发核预算',
  ].join('\n') + '\n')
}

async function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) { printHelp(); return EXIT.OK }
  const cli = parseStandardCli(argv, { booleanFlags: ['dry-run'], valueFlags: ['dir', 'jobs'], positionalDir: 'first' })
  const repoRoot = cli.targetDir === process.cwd() ? ROOT : cli.targetDir

  const derived = deriveMergeGate(repoRoot)
  const lines = formatMergeGate(derived)

  if (derived.verdict === GATE_VERDICT.NOT_APPLICABLE) {
    if (cli.json) process.stdout.write(`${JSON.stringify({ ...derived, executed: [] }, null, 2)}\n`)
    else process.stdout.write(`${lines.join('\n')}\n`)
    return EXIT.OK
  }
  if (derived.blocking) {
    if (cli.json) process.stdout.write(`${JSON.stringify({ ...derived, executed: [] }, null, 2)}\n`)
    else {
      process.stdout.write(`${lines.join('\n')}\n`)
      process.stderr.write(`合入门禁结论为 ${derived.verdict}：派生阶段就断了，一步都没跑。\n`)
    }
    return EXIT.FACT
  }

  if (cli.flags['dry-run']) {
    const out = { ...derived, executed: [], dryRun: true }
    if (cli.json) process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
    else process.stdout.write(`${lines.join('\n')}\n只派生未执行：结论停在 unverified，不是通过。\n`)
    return EXIT.OK
  }

  const pipelineEnv = derived.evidenceEnv ?? { CI: 'true' }
  const stepTempDirs = []
  const substitutePlatformContext = (cmd) => {
    const raw = String(cmd ?? '')
    let stepTemp = null
    const getTemp = () => {
      if (!stepTemp) {
        stepTemp = mkdtempSync(join(tmpdir(), 'pf-mg-'))
        stepTempDirs.push(stepTemp)
      }
      return stepTemp.replace(/\\/g, '/')
    }
    return raw
      .replace(/\$\{\{\s*runner\.temp\s*\}\}/g, () => getTemp())
      .replace(/\$\{\{[^}]+?\}\}/g, '')
  }
  const cleanupStepTemps = () => {
    for (const d of stepTempDirs) {
      try { rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) } catch { /* ignore */ }
    }
  }

  try {
    const preparedSteps = derived.steps.map((step, idx) => ({
      idx,
      step: { ...step, cmd: substitutePlatformContext(step.cmd) },
    }))
    const requestedJobs = cli.opts?.jobs ?? cli.flags?.jobs ?? null
    const totalBudget = resolveWorkerConcurrency({ requestedJobs, cap: Infinity })
    const schedule = planMergeGateSchedule(preparedSteps, totalBudget)

    const { resultsByIdx, stageDurationsMs, totalWallMs } = await executeMergeGateSchedule(
      schedule,
      preparedSteps.length,
      (entry, budgetEnv) => runStepAsync(entry.step, repoRoot, { ...pipelineEnv, ...budgetEnv }, entry.stage),
    )

    const executed = []
    for (let i = 0; i < resultsByIdx.length; i += 1) {
      const res = resultsByIdx[i]
      if (!res) continue
      executed.push(res)
      const ok = res.status === 0 ? 'ok' : 'FAIL'
      if (!cli.json) {
        process.stdout.write(`[${ok}] (${res.durationMs}ms) ${res.file}:${res.startLine} ${res.cmd.split('\n')[0].slice(0, 90)}\n`)
      }
    }

    const firstFail = executed.find((e) => e.status !== 0)
    const allRan = executed.length === derived.steps.length
    const verdict = firstFail ? GATE_VERDICT.FAILED : (allRan ? GATE_VERDICT.PASSED : GATE_VERDICT.UNVERIFIED)
    const scheduleSummary = buildMergeGateTimingSummary(executed, stageDurationsMs, totalWallMs)
    const payload = {
      ...derived,
      verdict,
      executed,
      scheduleSummary,
      blocking: verdict === GATE_VERDICT.FAILED,
      reasons: [
        ...derived.reasons,
        firstFail ? `第 ${executed.indexOf(firstFail) + 1} 步失败（exit=${firstFail.status}）：${firstFail.cmd.split('\n')[0]}` : null,
        allRan ? `全部 ${executed.length} 步已实跑` : `只跑了 ${executed.length}/${derived.steps.length} 步`,
      ].filter(Boolean),
    }

    if (cli.json) process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`)
    else {
      process.stdout.write(`\n合入门禁结论：${verdict}（${executed.length}/${derived.steps.length} 步，总墙钟 ${scheduleSummary.totalWallMs}ms）\n`)
      process.stdout.write(`  - 阶段耗时：fast-readonly=${stageDurationsMs.fastReadonlyMs}ms | exclusive-bench=${stageDurationsMs.exclusiveBenchMs}ms | heavy-parallel=${stageDurationsMs.heavyParallelMs}ms（预算 ${totalBudget} 核）\n`)
      if (scheduleSummary.top5.length > 0) {
        process.stdout.write(`  - Top-5 耗时：${scheduleSummary.top5.map((t) => `${t.cmd.slice(0, 42)}(${t.durationMs}ms)`).join(' | ')}\n`)
      }
      for (const r of payload.reasons) process.stdout.write(`  - ${r}\n`)
    }

    if (verdict === GATE_VERDICT.FAILED) {
      const e = firstFail
      if (e.stderrTail) process.stderr.write(`${e.stderrTail}\n`)
      else if (e.stdoutTail) process.stderr.write(`${e.stdoutTail}\n`)
      return EXIT.FACT
    }
    return EXIT.OK
  } finally {
    cleanupStepTemps()
  }
}

if (isMainModule(import.meta.url, process.argv[1])) {
  main(process.argv.slice(2))
    .then((code) => flushAndExit(code))
    .catch((err) => {
      process.stderr.write(`merge-gate 错误：${err instanceof Error ? err.message : String(err)}\n`)
      return flushAndExit(1)
    })
}
