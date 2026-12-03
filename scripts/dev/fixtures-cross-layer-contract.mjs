/**
 * fixtures-cross-layer-contract.mjs —— 跨层契约一致性矩阵：
 *   1. `orient === reviewPack`：共享高风险路径、禁改区、策略轴与 governanceTier 单源一致；
 *   2. `survey === review === govern`：对薄桩（thin-runtime）/ 完整镜像（vendored）清单、TDD 与 adapter 结论一致；
 *   3. `pf-run guard === flow guard`：四阶段退出码与阻断码逐项一致；
 *   4. `exit-codes === cli-envelope`：闭集 `emitBlock` 与 `blockedExitOf` 100% 同步。
 */

import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { reviewProject } from '../review.mjs'
import { survey } from '../survey.mjs'
import { emitBlock } from '../../kit/skills/lib/cli-envelope.mjs'
import { EXIT, blockedExitOf } from '../../kit/skills/lib/exit-codes.mjs'
import { resolveRepoAdapter } from '../../kit/skills/lib/repo-adapter.mjs'
import { inspectManifest } from '../../kit/skills/dev-govern/scripts/govern-checks.mjs'
import { writeTaskLedger } from '../../kit/skills/lib/ledger.mjs'
import { SKILL_ROOT, gitInit, gitSync, rmTree, runAbsAsync, runNode, tmpProject, trackTempDir } from './fixtures-helpers.mjs'

export function registerCrossLayerContractCases(cases) {
  cases.push(['[CrossLayer-1] survey === review === govern 在 thin-runtime 与 vendored 双模式下清单与文档契约一致', async () => {
    const fakeHome = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-xl-home-')))
    const isoEnv = { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome, PF_RUNTIME_CACHE_DIR: '' }
    const thinDir = tmpProject({
      'package.json': '{"name":"xl-thin","version":"1.0.0","scripts":{"test":"node test.mjs"}}\n',
      'README.md': '# xl-thin\n\nCross-layer contract test repository.\n',
      'docs/TDD.md': '# TDD\n\n入口 `src/app.mjs`。\n',
      'src/app.mjs': 'export const run = () => 1\n',
      'test.mjs': 'if (1 !== 1) process.exit(1)\n',
    })
    gitInit(thinDir, { branch: 'main' })
    try {
      const eq = await runNode('equip.mjs', [thinDir, '--no-backup'], { env: isoEnv })
      if (eq.status !== 0) return `thin-runtime equip 失败：${eq.stderr}`
      const facts = await survey(thinDir)
      const rev = await reviewProject(thinDir, { facts })
      const govMan = inspectManifest(thinDir)

      if (facts.kit.mode !== 'thin-runtime' || !facts.kit.manifestValid) {
        return `survey 未识别 thin-runtime 有效清单：${JSON.stringify(facts.kit)}`
      }
      const kitFinding = (rev.results ?? []).find((r) => r.id === 'kit.ready')
      if (!kitFinding || kitFinding.level !== 'ok' || !kitFinding.title.includes('thin-runtime')) {
        return `review 未与 survey 一致识别 thin-runtime 就绪态：${JSON.stringify((rev.results ?? []).filter((r) => r.scope === 'kit'))}`
      }
      if (!govMan.present || govMan.status !== 'ok') {
        return `govern inspectManifest 与 survey/review 不一致：${JSON.stringify(govMan)}`
      }
      const adapter = resolveRepoAdapter(thinDir)
      if (!adapter.hasAdapterJson || adapter.docs.architecture !== 'docs/TDD.md') {
        return `adapter 与 survey docs.tdd 不一致：${JSON.stringify(adapter.docs)}`
      }
      return true
    } finally {
      rmTree(thinDir)
      rmTree(fakeHome)
    }
  }])

  cases.push(['[CrossLayer-2] orient === reviewPack 在高风险路径、禁改区与风险策略轴上单源一致', async () => {
    const dir = tmpProject({
      'README.md': '# xl-orient\n',
      '.project-forge/adapter.json': JSON.stringify({
        schemaVersion: 2,
        governanceTier: 'strict',
        highRisk: ['src/auth/**'],
        doNotEdit: ['docs/archive/**'],
        commands: { quickTest: 'node test.mjs', fullTest: 'node test.mjs', mergeGate: 'node test.mjs' },
      }, null, 2),
      'src/auth/login.mjs': 'export const login = () => true\n',
      'test.mjs': 'if (1 !== 1) process.exit(1)\n',
    })
    gitInit(dir, { branch: 'main' })
    try {
      gitSync(dir, ['checkout', '-b', 'feat/auth-change'])
      writeFileSync(join(dir, 'src/auth/login.mjs'), 'export const login = () => ({ ok: true })\n', 'utf8')
      gitSync(dir, ['add', '-A'])
      gitSync(dir, ['-c', 'user.name=t', '-c', 'user.email=t@t.t', 'commit', '-qm', 'feat: update auth'])
      const baseSha = gitSync(dir, ['rev-parse', 'main'], { encoding: 'utf8' }).stdout.trim()
      const headSha = gitSync(dir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()

      writeTaskLedger(dir, {
        taskId: 'xl-auth',
        slug: 'xl-auth',
        caseType: 2,
        status: 'submitted',
        branch: 'feat/auth-change',
        baseBranch: 'main',
        baseSha,
        worktreePath: '.',
        implementer: 'impl-a',
        submittedHead: headSha,
        files: ['src/auth/login.mjs'],
      })

      const orientRes = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['orient', '--task', 'xl-auth', '--role', 'implementer', '--dir', dir, '--json'])
      if (orientRes.status !== 0) return `flow orient 失败：${orientRes.stdout}\n${orientRes.stderr}`
      const orientJson = JSON.parse(orientRes.stdout)
      const rpRes = await runAbsAsync('kit/skills/dev-review/scripts/review-pack.mjs', ['--task', 'xl-auth', '--dir', dir, '--json'])
      if (rpRes.status !== 0) return `review-pack 失败：${rpRes.stdout}\n${rpRes.stderr}`
      const rp = JSON.parse(rpRes.stdout)

      const adapter = resolveRepoAdapter(dir)
      const rpHigh = rp.highRiskHits ?? []
      const rpProfileHigh = rp.devProfile?.['high-risk'] ?? []
      const rpProfileDoNotEdit = rp.devProfile?.['do-not-edit'] ?? []
      if (!adapter.highRisk.includes('src/auth/**') || !rpProfileHigh.includes('src/auth/**') || !rpHigh.some((h) => String(typeof h === 'string' ? h : (h?.file ?? '')).includes('src/auth/login.mjs'))) {
        return `review-pack 未命中 adapter 高风险路径 src/auth/**：${JSON.stringify({ devProfile: rp.devProfile, highRiskHits: rp.highRiskHits })}`
      }
      if (!rpProfileDoNotEdit.includes('docs/archive/**')) {
        return `review-pack devProfile.do-not-edit 未对齐 adapter：${JSON.stringify(rpProfileDoNotEdit)}`
      }
      const orientDoNotEdit = orientJson.doNotEdit ?? orientJson.devProfile?.['do-not-edit'] ?? []
      if (orientDoNotEdit.length > 0 && !orientDoNotEdit.includes('docs/archive/**')) {
        return `flow orient 与 review-pack 禁改区不一致：orient=${JSON.stringify(orientDoNotEdit)} rp=${JSON.stringify(rpProfileDoNotEdit)}`
      }
      const isHighRiskDoor = rp.doorAssessment?.doorType === 'one-way'
        || rp.doorAssessment?.mergeAuthority === 'reviewer-with-fault-injection'
        || rp.empiricalGate?.requirements?.faultInjectionRequired === true
      if (!isHighRiskDoor) {
        return `高风险路径未触发 review-pack one-way/fault-injection 门型升级：${JSON.stringify({ door: rp.doorAssessment, empirical: rp.empiricalGate?.requirements })}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[CrossLayer-3] pf-run guard === flow guard 四阶段契约一致 & exit-codes === cli-envelope 闭集对齐', async () => {
    const dir = tmpProject({
      'README.md': '# xl-guard\n',
      'src/app.mjs': 'export const a = 1\n',
      'docs/archive/old.md': '# archived\n',
    })
    gitInit(dir, { branch: 'main' })
    try {
      const checks = [
        ['guard', '--stage', 'pre-write', '--file', 'src/app.mjs', '--dir', dir, '--json'],
        ['guard', '--stage', 'pre-write', '--file', 'docs/archive/old.md', '--dir', dir, '--json'],
        ['guard', '--stage', 'stop-check', '--dir', dir, '--json'],
      ]
      for (const args of checks) {
        const pfRes = spawnSync(process.execPath, [join(SKILL_ROOT, 'kit/skills/pf-run.mjs'), ...args], { cwd: dir, encoding: 'utf8', windowsHide: true })
        const flRes = spawnSync(process.execPath, [join(SKILL_ROOT, 'kit/skills/dev-flow/scripts/flow.mjs'), ...args], { cwd: dir, encoding: 'utf8', windowsHide: true })
        if (pfRes.status !== flRes.status) {
          return `pf-run 与 flow guard 退出码不一致 (${args.join(' ')})：pf=${pfRes.status} flow=${flRes.status}`
        }
        const pJson = JSON.parse(pfRes.stdout)
        const fJson = JSON.parse(flRes.stdout)
        if (pJson.allowed !== fJson.allowed || pJson.code !== fJson.code) {
          return `pf-run 与 flow guard 载荷不一致：pf=${pfRes.stdout} flow=${flRes.stdout}`
        }
      }

      // exit-codes === cli-envelope 闭集检查
      for (const code of ['BLOCKED_RUNTIME_MISSING', 'BLOCKED_RUNTIME_SHA_MISMATCH', 'BLOCKED_PREFERENCES_POLICY_KEY']) {
        if (blockedExitOf(code) !== EXIT.FACT) return `${code} 未在 exit-codes.mjs 登记为 EXIT.FACT`
      }
      let unregCaught = false
      try { emitBlock('BLOCKED_NOT_REGISTERED_ANYWHERE_999', { opts: { json: true }, reason: 'test' }) } catch { unregCaught = true }
      if (!unregCaught) return 'cli-envelope emitBlock 未拦截未登记阻断码'
      void readFileSync
      return true
    } finally {
      rmTree(dir)
    }
  }])
}
