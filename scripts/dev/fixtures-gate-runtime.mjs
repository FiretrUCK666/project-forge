/**
 * fixtures-gate-runtime.mjs —— 门禁引擎架构提速与防耗时膨胀防线（C1–C5）纯确定性正反双向行为断言。
 *
 * 严格零墙钟毫秒上限断言（杜绝共享 CI VM 抖红），仅验证隔离语义、核预算公式、短路拓扑、
 * 多 Job 防假绿解析与静态防膨胀结构门禁。
 */

import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { deriveMergeGate, GATE_VERDICT } from '../../kit/skills/lib/gate-truth.mjs'
import {
  SKILL_ROOT, cloneSeededEquippedRepo, createSharedFixtureSeeds, gitSync, rmTree, tmpProject, trackTempDir,
} from './fixtures-helpers.mjs'
import {
  ALLOWED_PREFLIGHT_PHASES, MAX_DECLARED_CASE_COST_MS, UNDECLARED_SLOW_CASE_MS,
  checkPreflightInjectionPhases, checkRuntimeBudgetContracts, evaluateProfileBudget,
  parseWorkerBudget, scanDeclaredCaseCosts, scanEquipCallsInLoops,
} from './fixtures-runtime-budget.mjs'
import { classifyGateStep, executeMergeGateSchedule, planMergeGateSchedule } from './merge-gate.mjs'
import { checkWorkflowAggregatorContract } from './preflight-contracts.mjs'

export function registerGateRuntimeCases(cases) {
  cases.push(['[GateRuntime-C1] verify-injections 确定性目录子项集清理、清除装备种子防遮蔽、docs/archive 条件跳过与无导入泄漏', async () => {
    const viMod = await import('./verify-injections.mjs')
    const isoTmp = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-imp-check-')))
    try {
      const viUrl = pathToFileURL(join(SKILL_ROOT, 'scripts', 'dev', 'verify-injections.mjs')).href
      const impProbe = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(viUrl)})`], {
        cwd: SKILL_ROOT,
        encoding: 'utf8',
        windowsHide: true,
        env: { ...process.env, TMP: isoTmp, TEMP: isoTmp, TMPDIR: isoTmp },
      })
      if (impProbe.status !== 0) return `导入 verify-injections.mjs 探针失败：${impProbe.stderr}`
      const leakedDirs = readdirSync(isoTmp).filter((n) => n.startsWith('pf-inj-'))
      if (leakedDirs.length > 0) {
        return `导入 verify-injections.mjs 不应泄漏空临时目录：${JSON.stringify(leakedDirs)}`
      }
    } finally { rmTree(isoTmp) }

    // 正反：确定性 Map<dirRel, Set<string>> 清理（同 tick 新增文件、新增嵌套目录与子目录新增项）
    const slot = tmpProject({
      'a.txt': 'base-a\n',
      'sub/b.txt': 'base-b\n',
      'sub/deep/c.txt': 'base-c\n',
    })
    try {
      const baseMap = viMod.collectBaseDirChildren(slot)
      if (!(baseMap instanceof Map) || !baseMap.get('')?.has('a.txt') || !baseMap.get('sub/deep')?.has('c.txt')) {
        return `collectBaseDirChildren 基线收集不完整：${JSON.stringify([...baseMap.keys()])}`
      }
      // 同 tick 写入新增根文件、新增深层目录与子目录新增文件
      writeFileSync(join(slot, 'residual.tmp'), 'extra\n', 'utf8')
      mkdirSync(join(slot, 'extra-dir', 'nested', 'leaf'), { recursive: true })
      writeFileSync(join(slot, 'extra-dir', 'nested', 'leaf', 'z.txt'), 'z\n', 'utf8')
      mkdirSync(join(slot, 'sub', 'extra-sub'), { recursive: true })
      writeFileSync(join(slot, 'sub', 'extra-sub', 'y.txt'), 'y\n', 'utf8')

      const removed = viMod.pruneResidualByDirChildren(slot, baseMap)
      if (removed < 3) return `pruneResidualByDirChildren 删除计数异常：removed=${removed}`
      if (existsSync(join(slot, 'residual.tmp')) || existsSync(join(slot, 'extra-dir')) || existsSync(join(slot, 'sub', 'extra-sub'))) {
        return 'pruneResidualByDirChildren 漏清了同 tick 新增残余文件或嵌套目录'
      }
      if (!existsSync(join(slot, 'a.txt')) || !existsSync(join(slot, 'sub/b.txt')) || !existsSync(join(slot, 'sub/deep/c.txt'))) {
        return 'pruneResidualByDirChildren 误删了基线文件'
      }
    } finally { rmTree(slot) }

    // 正反：buildInjectionChildEnv 注入只读 Git/Bare 种子并显式删除装备种子防遮蔽 kit/skills/** 注入
    const childEnv = viMod.buildInjectionChildEnv(
      {
        PATH: '/usr/bin',
        PF_SHARED_EQUIP_SEED: '/outer/equip-seed',
        PF_SHARED_EQUIP_GIT_SEED: '/outer/equip-git-seed',
      },
      {
        PF_SHARED_GIT_SEED: '/seed/git',
        PF_SHARED_BARE_SEED: '/seed/bare',
        PF_SHARED_EQUIP_SEED: '/injected/equip-seed',
        PF_SHARED_EQUIP_GIT_SEED: '/injected/equip-git-seed',
      },
    )
    if (childEnv.PF_SHARED_GIT_SEED !== '/seed/git' || childEnv.PF_SHARED_BARE_SEED !== '/seed/bare') {
      return `buildInjectionChildEnv 未保留共享 Git/Bare 种子：${JSON.stringify(childEnv)}`
    }
    if ('PF_SHARED_EQUIP_SEED' in childEnv || 'PF_SHARED_EQUIP_GIT_SEED' in childEnv) {
      return `buildInjectionChildEnv 未显式删除装备种子环境变量，将遮蔽 kit/skills 注入：${JSON.stringify(childEnv)}`
    }

    // 正反：docs/archive 条件跳过
    if (viMod.shouldSkipDocsArchive([{ file: 'scripts/survey.mjs' }, { file: 'kit/skills/lib/git.mjs' }]) !== true) {
      return '无 docs/archive 目标时应允许跳过复制 docs/archive'
    }
    if (viMod.shouldSkipDocsArchive([{ file: 'docs/archive/specs/old.md' }]) !== false) {
      return 'file 命中 docs/archive 时不得跳过复制'
    }
    if (viMod.shouldSkipDocsArchive([{ file: 'scripts/a.mjs', alsoPatches: [{ file: 'docs/archive/todo/x.md' }] }]) !== false) {
      return 'alsoPatches 命中 docs/archive 时不得跳过复制'
    }

    // 正向：LPT 排序将高成本注入排在低成本前
    const ordered = viMod.buildLptOrder(
      [
        { id: 'fast', runner: 'preflight', phase: 'contracts', expect: 'x' },
        { id: 'heavy', runner: 'preflight', phase: 'e2e', expect: 'y' },
      ],
      () => 1,
    )
    if (ordered[0].inj.id !== 'heavy') return `LPT 调度未将高成本排前：${JSON.stringify(ordered.map((x) => x.inj.id))}`
    return true
  }])

  cases.push(['[GateRuntime-C2] cloneSeededEquippedRepo 隔离复刻、非 main 分支 ref 改名与补提交干净工作树', async () => {
    const seedRoot = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-seed-test-')))
    const devRepo = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-clone-dev-')))
    const nestedRepo = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-clone-nested-')))
    try {
      const gitOnlySeeds = await createSharedFixtureSeeds(join(seedRoot, 'git-only'), { includeEquip: false })
      if (!existsSync(join(gitOnlySeeds.PF_SHARED_GIT_SEED, 'HEAD')) || !existsSync(join(gitOnlySeeds.PF_SHARED_BARE_SEED, 'HEAD'))) {
        return `createSharedFixtureSeeds(includeEquip:false) 未生成有效 Git/Bare 种子：${JSON.stringify(gitOnlySeeds)}`
      }
      if ('PF_SHARED_EQUIP_SEED' in gitOnlySeeds || 'PF_SHARED_EQUIP_GIT_SEED' in gitOnlySeeds) {
        return 'includeEquip:false 不应产出装备种子路径'
      }

      // 1. 非 main 单段分支 + excludeSkills + files + origin
      await cloneSeededEquippedRepo(devRepo, {
        branch: 'develop',
        excludeSkills: ['dev-review'],
        files: {
          'README.md': '# cloned-dev\n',
          'src/index.mjs': 'export const ok = 1\n',
        },
        name: 'alice',
        email: 'alice@example.com',
        origin: 'https://github.com/acme/demo.git',
        message: 'init develop',
      })
      if (lstatSync(join(devRepo, '.agents')).isSymbolicLink()) {
        return 'cloneSeededEquippedRepo 违反零符号链接隔离契约'
      }
      if (!existsSync(join(devRepo, '.agents/skills/dev-flow/SKILL.md')) || existsSync(join(devRepo, '.agents/skills/dev-review'))) {
        return 'cloneSeededEquippedRepo excludeSkills 未生效或缺失基础技能'
      }
      const curBranch = gitSync(devRepo, ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      const headSha = gitSync(devRepo, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      const porcelain = gitSync(devRepo, ['status', '--porcelain'], { encoding: 'utf8' }).stdout.trim()
      const originUrl = gitSync(devRepo, ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).stdout.trim()
      if (curBranch !== 'develop' || !/^[0-9a-f]{40}$/.test(headSha)) {
        return `非 main 分支改名失败或出现 unborn branch：branch=${curBranch} head=${headSha}`
      }
      if (existsSync(join(devRepo, '.git', 'refs', 'heads', 'main'))) {
        return '非 main 分支改名后残留了旧 refs/heads/main'
      }
      if (porcelain !== '') {
        return `cloneSeededEquippedRepo 返回工作树不干净：${porcelain}`
      }
      if (originUrl !== 'https://github.com/acme/demo.git') {
        return `origin 配置未写入：${originUrl}`
      }

      // 2. 嵌套分支名 release/v2 同样安全改名且零 unborn branch
      await cloneSeededEquippedRepo(nestedRepo, {
        branch: 'release/v2',
        files: { 'README.md': '# nested\n' },
      })
      const nestedBranch = gitSync(nestedRepo, ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      const nestedPorcelain = gitSync(nestedRepo, ['status', '--porcelain'], { encoding: 'utf8' }).stdout.trim()
      if (nestedBranch !== 'release/v2' || nestedPorcelain !== '') {
        return `嵌套分支改名或干净提交失败：branch=${nestedBranch} status=${nestedPorcelain}`
      }
      return true
    } finally {
      rmTree(seedRoot)
      rmTree(devRepo)
      rmTree(nestedRepo)
    }
  }])

  cases.push(['[GateRuntime-C3] merge-gate 三阶段分类、核预算公式(2/4/5/6/14)、bench 独占与 Stage 2 失败短路', async () => {
    if (classifyGateStep('node scripts/dev/bench.mjs') !== 'exclusive-bench') {
      return 'bench.mjs 未归类为 exclusive-bench'
    }
    for (const heavyCmd of [
      'node scripts/dev/fixtures.mjs',
      'node scripts/dev/verify-injections.mjs --jobs 4',
      'node scripts/dev/e2e-zip-harness.mjs',
      'node scripts/dev/blind-run-harness.mjs',
    ]) {
      if (classifyGateStep(heavyCmd) !== 'heavy-parallel') {
        return `${heavyCmd} 未归类为 heavy-parallel`
      }
    }
    if (classifyGateStep('node scripts/dev/preflight.mjs') !== 'fast-readonly') {
      return 'preflight.mjs 应归类为 fast-readonly'
    }

    const sampleSteps = [
      'node scripts/dev/preflight.mjs',
      'node scripts/dev/gap-coverage.mjs',
      'node scripts/dev/bench.mjs',
      'node scripts/dev/e2e-zip-harness.mjs',
      'node scripts/compose-agents.mjs . --check',
      'node scripts/dev/fixtures.mjs',
      'node scripts/dev/verify-injections.mjs --jobs 4',
    ].map((cmd, idx) => ({ idx, step: { cmd, file: '.github/workflows/check.yml', startLine: idx + 1 } }))

    // 验证 totalBudget = 2 / 4 / 5 / 6 / 14 五档核预算分配不变量
    const p2 = planMergeGateSchedule(sampleSteps, 2)
    if (p2.stage2.concurrency !== 1 || p2.stage3.maxConcurrentHeavy !== 1 || !p2.stage3.entries.every((e) => e.workerBudget === 2)) {
      return `totalBudget=2 应串行且每步获 2 核：${JSON.stringify(p2.stage3)}`
    }

    const p4 = planMergeGateSchedule(sampleSteps, 4)
    if (p4.stage3.maxConcurrentHeavy !== 2 || p4.stage3.entries.some((e) => e.workerBudget < 2)
      || p4.stage3.entries[0].workerBudget + p4.stage3.entries[1].workerBudget > 4) {
      return `totalBudget=4 预算分配违反上界或下限：${JSON.stringify(p4.stage3)}`
    }

    const p5 = planMergeGateSchedule(sampleSteps, 5)
    const p5Budgets = p5.stage3.entries.map((e) => e.workerBudget)
    if (p5.stage3.maxConcurrentHeavy !== 2 || p5Budgets[0] + p5Budgets[1] > 5 || p5Budgets[0] + p5Budgets[2] > 5 || p5Budgets.some((b) => b < 2)) {
      return `totalBudget=5 两路活跃总和超限或低于下限：${JSON.stringify(p5Budgets)}`
    }

    const p6 = planMergeGateSchedule(sampleSteps, 6)
    const p6Budgets = p6.stage3.entries.map((e) => e.workerBudget)
    if (p6.stage3.maxConcurrentHeavy !== 3 || p6Budgets.join(',') !== '2,2,2') {
      return `totalBudget=6 应得 2/2/2，实际：${JSON.stringify(p6Budgets)}`
    }

    const p14 = planMergeGateSchedule(sampleSteps, 14)
    const byCmd14 = Object.fromEntries(p14.stage3.entries.map((e) => [
      e.step.cmd.includes('fixtures') ? 'fixtures' : (e.step.cmd.includes('verify-injections') ? 'inj' : 'e2e'),
      e.workerBudget,
    ]))
    if (p14.stage3.maxConcurrentHeavy !== 3 || byCmd14.fixtures !== 6 || byCmd14.inj !== 4 || byCmd14.e2e !== 4) {
      return `totalBudget=14 应得 6/4/4，实际：${JSON.stringify(byCmd14)}`
    }

    // 反面 1：Stage 2 bench.mjs 失败必须立即短路阻断 Stage 3（绝不运行任何重步骤）
    const stage3RanOnBenchFail = []
    const benchFailRes = await executeMergeGateSchedule(p14, sampleSteps.length, async (entry) => {
      if (entry.stage === 'heavy-parallel') stage3RanOnBenchFail.push(entry.step.cmd)
      return { ...entry.step, stage: entry.stage, status: entry.stage === 'exclusive-bench' ? 1 : 0, durationMs: 1 }
    })
    if (benchFailRes.shortCircuitedAt !== 'exclusive-bench' || stage3RanOnBenchFail.length !== 0) {
      return `Stage 2 失败未短路阻断 Stage 3：short=${benchFailRes.shortCircuitedAt} ran=${JSON.stringify(stage3RanOnBenchFail)}`
    }

    // 反面 2：Stage 1 失败阻断 Stage 2 与 Stage 3
    const afterS1Ran = []
    const s1FailRes = await executeMergeGateSchedule(p14, sampleSteps.length, async (entry) => {
      if (entry.stage !== 'fast-readonly') afterS1Ran.push(entry.stage)
      return { ...entry.step, stage: entry.stage, status: entry.idx === 0 ? 1 : 0, durationMs: 1 }
    })
    if (s1FailRes.shortCircuitedAt !== 'fast-readonly' || afterS1Ran.length !== 0) {
      return `Stage 1 失败未阻断后续阶段：short=${s1FailRes.shortCircuitedAt} ran=${JSON.stringify(afterS1Ran)}`
    }

    // 正向：Stage 2 绝对独占（运行期间活跃数 === 1）且 Stage 3 收到精确 PF_WORKER_BUDGET
    let activeNow = 0
    let benchActiveMax = 0
    const receivedBudgets = {}
    const okRes = await executeMergeGateSchedule(p14, sampleSteps.length, async (entry, env) => {
      activeNow += 1
      if (entry.stage === 'exclusive-bench') benchActiveMax = Math.max(benchActiveMax, activeNow)
      if (entry.stage === 'heavy-parallel') receivedBudgets[entry.step.cmd] = env.PF_WORKER_BUDGET
      await Promise.resolve()
      activeNow -= 1
      return { ...entry.step, stage: entry.stage, status: 0, durationMs: 2 }
    })
    if (okRes.shortCircuitedAt !== null || benchActiveMax !== 1) {
      return `Stage 2 bench 未保持独占：benchActiveMax=${benchActiveMax}`
    }
    if (receivedBudgets['node scripts/dev/fixtures.mjs'] !== '6'
      || receivedBudgets['node scripts/dev/verify-injections.mjs --jobs 4'] !== '4'
      || receivedBudgets['node scripts/dev/e2e-zip-harness.mjs'] !== '4') {
      return `Stage 3 PF_WORKER_BUDGET 透传不匹配：${JSON.stringify(receivedBudgets)}`
    }
    return true
  }])

  cases.push(['[GateRuntime-C4] check.yml 三 Job 并行拓扑、deriveMergeGate 精确 12 步与多 needs 防假绿校验', async () => {
    const realWf = readFileSync(join(SKILL_ROOT, '.github/workflows/check.yml'), 'utf8')
    const realAgg = checkWorkflowAggregatorContract(realWf)
    if (!realAgg.ok) return `真实 check.yml 未通过多 Job 防假绿校验：${JSON.stringify(realAgg.failures)}`
    for (const jobName of ['gates-core', 'gates-fixtures', 'gates-injections']) {
      if (!realAgg.upstreamJobs.includes(jobName) || !realAgg.needs.includes(jobName)) {
        return `真实 check.yml 缺少预期上游 Job ${jobName}：${JSON.stringify(realAgg)}`
      }
    }

    const derived = deriveMergeGate(SKILL_ROOT)
    if (derived.verdict !== GATE_VERDICT.UNVERIFIED || derived.steps.length !== 12) {
      return `check.yml 拆分后 deriveMergeGate 应精确派生 12 步且 verdict=unverified，实际：verdict=${derived.verdict} steps=${derived.steps.length}`
    }

    // 正向：标量 needs / 行内数组 / 多行 YAML 列表均通过
    const multiLineWf = [
      'name: check',
      'jobs:',
      '  a:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - run: echo a',
      '  b:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - run: echo b',
      '  check:',
      '    needs:',
      '      - a',
      '      - b',
      '    if: always()',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - run: |',
      '          test "${{ needs.a.result }}" = "success"',
      '          test "${{ needs.b.result }}" = "success"',
    ].join('\n')
    const mlRes = checkWorkflowAggregatorContract(multiLineWf)
    if (!mlRes.ok) return `合法多行 YAML needs 被误拦：${JSON.stringify(mlRes.failures)}`

    // 反面 1：漏掉单路 needs.gates-fixtures.result 校验必须阻断
    const missingSingleResult = realWf.replace(/if \[ "\$\{\{ needs\.gates-fixtures\.result \}\}"[\s\S]*?fi\n/, '')
    const r1 = checkWorkflowAggregatorContract(missingSingleResult)
    if (r1.ok || !r1.failures.some((m) => m.includes('needs.gates-fixtures.result'))) {
      return `删掉单路 needs.gates-fixtures.result 校验未被拦截：${JSON.stringify(r1)}`
    }

    // 反面 2：check.needs 漏列上游 Job 必须阻断
    const missingUpstreamNeed = realWf.replace('needs: [gates-core, gates-fixtures, gates-injections]', 'needs: [gates-core, gates-fixtures]')
    const r2 = checkWorkflowAggregatorContract(missingUpstreamNeed)
    if (r2.ok || !r2.failures.some((m) => m.includes('gates-injections'))) {
      return `check.needs 漏列 gates-injections 未被拦截：${JSON.stringify(r2)}`
    }

    // 反面 3：缺少 if: always() 必须阻断
    const missingAlways = realWf.replace('    if: always()\n', '')
    const r3 = checkWorkflowAggregatorContract(missingAlways)
    if (r3.ok || !r3.failures.some((m) => m.includes('if: always()'))) {
      return `缺少 if: always() 未被拦截：${JSON.stringify(r3)}`
    }
    return true
  }])

  cases.push(['[GateRuntime-C5] fixtures-runtime-budget 静态结构门禁正反拦截与显式预算诊断（零墙钟断言）', async () => {
    // 1. costMs > MAX_DECLARED_CASE_COST_MS 正反双向
    const okCost = scanDeclaredCaseCosts(`cases.push(['ok', async () => true, ${MAX_DECLARED_CASE_COST_MS}])\n// cases.push(['comment', () => true, 99000])\n`, 'fixtures-sample.mjs')
    if (okCost.length !== 0) return `合法 costMs 或注释样本被误报：${JSON.stringify(okCost)}`
    const badCost = scanDeclaredCaseCosts(`cases.push([\n  'too-slow',\n  async () => true,\n  ${MAX_DECLARED_CASE_COST_MS + 1000},\n])\n`, 'fixtures-sample.mjs')
    if (badCost.length !== 1 || badCost[0].rule !== 'runtime-budget.max-case-cost') {
      return `超限 costMs 未被拦截：${JSON.stringify(badCost)}`
    }

    // 2. 循环内裸调 equip() 正反双向 + 装备专题豁免
    const okLoop = scanEquipCallsInLoops([
      'for (const x of list) { await seedEquippedSkills(x) }',
      'for (let i = 0; i < 3; i += 1) arr.push(i)',
      'equip(outsideDir, { noBackup: true })',
      '// for (const x of list) { equip(x) }',
    ].join('\n'), 'fixtures-sample.mjs')
    if (okLoop.length !== 0) return `合法循环或循环外 equip 被误报：${JSON.stringify(okLoop)}`

    const badLoop = scanEquipCallsInLoops('for (const x of list) {\n  equip(x, { noBackup: true })\n}\n', 'fixtures-sample.mjs')
    if (badLoop.length !== 1 || badLoop[0].rule !== 'runtime-budget.equip-in-loop') {
      return `循环内裸调 equip() 未被拦截：${JSON.stringify(badLoop)}`
    }
    const exemptLoop = scanEquipCallsInLoops('for (const x of list) { equip(x) }\n', 'fixtures-equip.mjs')
    if (exemptLoop.length !== 0) return `装备专题夹具豁免失效：${JSON.stringify(exemptLoop)}`

    // 3. preflight 注入 phase 校验正反双向
    const phaseOk = checkPreflightInjectionPhases([
      ...ALLOWED_PREFLIGHT_PHASES.map((p, idx) => ({ id: `P${idx}`, runner: 'preflight', phase: p })),
      { id: 'F1', file: 'scripts/a.mjs' },
    ])
    if (!phaseOk.ok || phaseOk.checked !== ALLOWED_PREFLIGHT_PHASES.length) {
      return `合法 preflight phase 校验失败：${JSON.stringify(phaseOk)}`
    }
    const phaseBad = checkPreflightInjectionPhases([
      { id: 'P_MISSING', runner: 'preflight' },
      { id: 'P_INVALID', runner: 'preflight', phase: 'bogus' },
    ])
    if (phaseBad.ok || phaseBad.violations.length !== 2) {
      return `缺失或非法 preflight phase 未被拦截：${JSON.stringify(phaseBad)}`
    }

    // 4. 显式诊断 evaluateProfileBudget 与 parseWorkerBudget
    const prof = evaluateProfileBudget(
      [
        { index: 0, name: 'fast', ms: 1200, worker: 'w-0' },
        { index: 1, name: 'declared-slow', ms: UNDECLARED_SLOW_CASE_MS + 2000, worker: 'w-1' },
        { index: 2, name: 'undeclared-slow', ms: UNDECLARED_SLOW_CASE_MS + 1000, worker: 'w-2' },
      ],
      [0, 12000, 0],
    )
    if (prof.ok || prof.undeclaredSlow.length !== 1 || prof.undeclaredSlow[0].name !== 'undeclared-slow') {
      return `evaluateProfileBudget 识别异常：${JSON.stringify(prof)}`
    }
    if (parseWorkerBudget({ PF_WORKER_BUDGET: '6' }) !== 6 || parseWorkerBudget({ PF_WORKER_BUDGET: '0' }) !== null || parseWorkerBudget({}) !== null) {
      return 'parseWorkerBudget 边界解析异常'
    }

    // 5. 真实仓库静态契约全绿
    const realContract = checkRuntimeBudgetContracts(SKILL_ROOT)
    if (!realContract.ok) return `真实仓库防膨胀静态门禁未通过：${JSON.stringify(realContract.violations)}`
    return true
  }])
}
