/**
 * fixtures-guard-ergonomics-handoff.mjs —— 薄路由 Guard、`.githooks/pre-commit`、自包含快照与 `--adopt-dirty`、
 * `flow ship`、双态领养、低风险分支直通、原生委托与统一 `max-file-lines`、显式 `surfaces`、条件双镜头、
 * 精细停滞熔断、`--delivery plan-only`、统一前门、PR 授权审计块与决策表 `kind` 列的正反双向断言。
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { critiqueTextFingerprint } from '../../kit/skills/lib/critique-rounds.mjs'
import { EXIT } from '../../kit/skills/lib/exit-codes.mjs'
import { evaluateGuardCheck } from '../../kit/skills/lib/guard-check.mjs'
import { resolveRepoRoots, resolveWorkspaceTopology } from '../../kit/skills/lib/git.mjs'
import {
  parseStructuredDecisionTable, verifyBusinessDecisionsAgainstContext,
} from '../../kit/skills/lib/pending-decisions.mjs'
import { hydratePrTemplateBody, mergeRefreshedPrBody } from '../../kit/skills/lib/pr-template-hydrate.mjs'
import { resolveEffectiveMaxFileLines } from '../../kit/skills/lib/profile.mjs'
import { evaluateSurfaceVerification, resolveRepoAdapter } from '../../kit/skills/lib/repo-adapter.mjs'
import {
  applyStagnationReset, computeStagnationFingerprint, evaluateStagnationState,
} from '../../kit/skills/lib/review-stagnation.mjs'
import { readZip, stripCommonPrefix, writeZip } from '../../kit/skills/lib/snapshot-zip.mjs'
import { resolveWorktreeAdapterEnv } from '../../kit/skills/lib/worktree-dep-pool.mjs'
import { mergeAdapterNativeCheckers, runOptionalNativeChecks } from '../../kit/skills/dev-edit/scripts/edit-gate-scope.mjs'
import { adoptDirtyChangesIntoWorktree } from '../../kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs'
import { evaluatePlanOnlyDeliveryDiff } from '../../kit/skills/dev-flow/scripts/flow-start-ergonomics.mjs'
import { assessDoor, assessStructuralGate, evaluateReviewLensPlan } from '../../kit/skills/dev-review/scripts/review-gates.mjs'
import { equip } from '../equip.mjs'
import { installGitHooks } from '../lib/equip-bootstrap.mjs'
import { detectGitHooksState } from '../lib/survey-docs.mjs'
import { readZip as proxyReadZip, stripCommonPrefix as proxyStrip, writeZip as proxyWriteZip } from '../zip.mjs'
import { gitCommitFast, gitInit, gitSync, rmTree, runAbsAsync, tmpProject } from './fixtures-helpers.mjs'

function makeBaseAgents(extraProfile = '') {
  return [
    '# app',
    '',
    '## Dev Profile',
    '',
    '```yaml',
    'quick-test: node -e "process.exit(0)"',
    'full-test: node -e "process.exit(0)"',
    'smoke-verify: node -e "process.exit(0)"',
    'merge-gate: node -e "process.exit(0)"',
    'high-risk: src/core/',
    'do-not-edit: docs/archive/, docs/release-notes/',
    ...(extraProfile ? [extraProfile] : []),
    '```',
    '',
  ].join('\n')
}

export function registerGuardErgonomicsHandoffCases(cases) {
  cases.push(['[C1-1] pf-run.mjs guard 与 flow guard 四阶段 POSIX 0/2 + 精确放行与阻断正反双向', async () => {
    const dir = tmpProject({
      'AGENTS.md': makeBaseAgents(),
      'src/app.mjs': 'export const a = 1\n',
      'docs/guide.md': '# Guide\n',
      'docs/archive/old.md': '# Old Archive\n',
      'docs/release-notes/v1.0.0.md': '# v1.0.0\n',
    })
    try {
      gitInit(dir, { branch: 'main', commit: false })
      // 1. unborn HEAD 必须放行
      const unborn = evaluateGuardCheck({ repoRoot: dir, stage: 'pre-commit' })
      if (!unborn.allowed || unborn.exitCode !== EXIT.OK) return `unborn HEAD 应放行：${JSON.stringify(unborn)}`

      gitSync(dir, ['add', '-A'])
      gitSync(dir, ['-c', 'user.name=Dev', '-c', 'user.email=dev@local.dev', 'commit', '-m', 'init'])

      // 2. 受保护分支 main 修改源码：pre-write / pre-commit / stop-check 均 exit 2 阻断并提示 --adopt-dirty
      writeFileSync(join(dir, 'src/app.mjs'), 'export const a = 2\n', 'utf8')
      gitSync(dir, ['add', 'src/app.mjs'])
      const pwBlk = await runAbsAsync('kit/skills/pf-run.mjs', ['guard', '--stage', 'pre-write', '--file', 'src/app.mjs', '--dir', dir, '--json'])
      if (pwBlk.status !== EXIT.USAGE || !pwBlk.stdout.includes('BLOCKED_GUARD_PROTECTED_BRANCH')) {
        return `受保护分支 pre-write 应 exit 2 阻断：status=${pwBlk.status} out=${pwBlk.stdout}`
      }
      const pcBlk = await runAbsAsync('kit/skills/pf-run.mjs', ['guard', '--stage', 'pre-commit', '--dir', dir, '--json'])
      const flowGuardBlk = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['guard', '--stage', 'pre-commit', '--dir', dir, '--json'])
      if (pcBlk.status !== EXIT.USAGE || flowGuardBlk.status !== EXIT.USAGE || !pcBlk.stdout.includes('--adopt-dirty')) {
        return `pf-run guard 与 flow guard pre-commit 应一致阻断：pf=${pcBlk.status} flow=${flowGuardBlk.status}`
      }
      const stopBlk = evaluateGuardCheck({ repoRoot: dir, stage: 'stop-check' })
      if (stopBlk.allowed || stopBlk.exitCode !== EXIT.USAGE || stopBlk.code !== 'BLOCKED_GUARD_STOP_CHECK') {
        return `受保护分支脏源码 stop-check 应 exit 2：${JSON.stringify(stopBlk)}`
      }
      // PF_ALLOW_DIRECT_COMMIT=1 显式放行
      const bypassOk = evaluateGuardCheck({ repoRoot: dir, stage: 'pre-commit', env: { PF_ALLOW_DIRECT_COMMIT: '1' } })
      if (!bypassOk.allowed || bypassOk.exitCode !== EXIT.OK) return `PF_ALLOW_DIRECT_COMMIT=1 应放行：${JSON.stringify(bypassOk)}`
      // merge 态放行
      writeFileSync(join(dir, '.git', 'MERGE_HEAD'), `${'a'.repeat(40)}\n`, 'utf8')
      const mergeOk = evaluateGuardCheck({ repoRoot: dir, stage: 'pre-commit' })
      rmSync(join(dir, '.git', 'MERGE_HEAD'), { force: true })
      if (!mergeOk.allowed) return `MERGE_HEAD 合并态应放行：${JSON.stringify(mergeOk)}`

      // 3. 恢复源码，验证 Case 1 纯文档与 docs.releaseNotes 新增文件放行
      gitSync(dir, ['reset', '--hard', 'HEAD'])
      writeFileSync(join(dir, 'docs/guide.md'), '# Guide updated\n', 'utf8')
      writeFileSync(join(dir, 'docs/release-notes/v1.1.0.md'), '# v1.1.0\n', 'utf8')
      gitSync(dir, ['add', 'docs/guide.md', 'docs/release-notes/v1.1.0.md'])
      const docOk = evaluateGuardCheck({ repoRoot: dir, stage: 'pre-commit' })
      if (!docOk.allowed) return `Case 1 纯文档与新增 release-notes 应放行：${JSON.stringify(docOk)}`

      // 3b. 首次 S3 接入提交（新增 .pf-manifest.json + 钩子 + AGENTS.md）放行，混入源码仍阻断
      const onboardOk = evaluateGuardCheck({
        repoRoot: dir, stage: 'pre-commit',
        files: [
          { status: 'A', file: '.agents/skills/.pf-manifest.json' },
          { status: 'A', file: '.agents/skills/pf-run.mjs' },
          { status: 'A', file: '.githooks/pre-commit' },
          { status: 'M', file: 'AGENTS.md' },
        ],
      })
      if (!onboardOk.allowed) return `首次 S3 接入提交应放行：${JSON.stringify(onboardOk)}`
      const onboardLeak = evaluateGuardCheck({
        repoRoot: dir, stage: 'pre-commit',
        files: [
          { status: 'A', file: '.agents/skills/.pf-manifest.json' },
          { status: 'M', file: 'src/app.mjs' },
        ],
      })
      if (onboardLeak.allowed) return `首次接入混入业务源码仍须阻断：${JSON.stringify(onboardLeak)}`

      // 4. 任意特性分支修改已有归档文件仍阻断 BLOCKED_GUARD_DO_NOT_EDIT
      gitSync(dir, ['reset', '--hard', 'HEAD'])
      rmSync(join(dir, 'docs/release-notes/v1.1.0.md'), { force: true })
      gitSync(dir, ['switch', '-c', 'feat/guard-check'])
      writeFileSync(join(dir, 'docs/archive/old.md'), '# Tampered\n', 'utf8')
      gitSync(dir, ['add', 'docs/archive/old.md'])
      const archBlk = evaluateGuardCheck({ repoRoot: dir, stage: 'pre-commit' })
      if (archBlk.allowed || archBlk.code !== 'BLOCKED_GUARD_DO_NOT_EDIT' || archBlk.exitCode !== EXIT.USAGE) {
        return `修改已有归档文件应阻断 BLOCKED_GUARD_DO_NOT_EDIT：${JSON.stringify(archBlk)}`
      }

      // 5. pre-push 阻断直推 main，放行删远端分支与 PF_ALLOW_DIRECT_PUSH=1
      const pushBlk = evaluateGuardCheck({
        repoRoot: dir, stage: 'pre-push',
        stdinText: `refs/heads/main ${'b'.repeat(40)} refs/heads/main ${'a'.repeat(40)}\n`,
      })
      if (pushBlk.allowed || pushBlk.exitCode !== EXIT.USAGE) return `pre-push 直推 main 应阻断：${JSON.stringify(pushBlk)}`
      const pushDel = evaluateGuardCheck({
        repoRoot: dir, stage: 'pre-push',
        stdinText: `(delete) ${'0'.repeat(40)} refs/heads/main ${'a'.repeat(40)}\n`,
      })
      if (!pushDel.allowed) return `pre-push 删分支应放行：${JSON.stringify(pushDel)}`
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[C1-2] .githooks/pre-commit 装配、.husky 严格 preserve 与 equip 顶层 pf-run.mjs 墓碑兼容', async () => {
    const cleanDir = tmpProject({ 'README.md': '# clean\n' })
    const huskyDir = tmpProject({ 'README.md': '# husky\n', '.husky/pre-commit': '#!/bin/sh\necho custom\n' })
    const eqDir = tmpProject({ 'README.md': '# eq\n' })
    try {
      gitInit(cleanDir, { branch: 'main' })
      const inst = installGitHooks(cleanDir)
      if (inst.status !== 'installed' || !existsSync(join(cleanDir, '.githooks/pre-commit')) || !existsSync(join(cleanDir, '.githooks/pre-push'))) {
        return `installGitHooks 未同时安装 pre-push 与 pre-commit：${JSON.stringify(inst)}`
      }
      const st = detectGitHooksState(cleanDir)
      if (st.hasConflict || !st.installed || !st.preCommitInstalled) {
        return `detectGitHooksState 未识别双受管钩子：${JSON.stringify(st)}`
      }

      gitInit(huskyDir, { branch: 'main' })
      const pres = installGitHooks(huskyDir)
      if (pres.action !== 'preserve' || existsSync(join(huskyDir, '.githooks/pre-commit'))) {
        return `遇 .husky 未严格 preserve：${JSON.stringify(pres)}`
      }

      // equip 同步顶层单文件 pf-run.mjs，删除后应入 removedFiles 而非 disabledSkills
      gitInit(eqDir, { branch: 'main' })
      equip(eqDir, { noBackup: true })
      const pfRunAbs = join(eqDir, '.agents/skills/pf-run.mjs')
      if (!existsSync(pfRunAbs)) return 'equip 未同步顶层 .agents/skills/pf-run.mjs'
      rmSync(pfRunAbs)
      const reEq = equip(eqDir, { noBackup: true })
      if ((reEq.disabledSkills ?? []).includes('pf-run.mjs') || !(reEq.removedFiles ?? []).includes('pf-run.mjs')) {
        return `删除顶层 pf-run.mjs 误标 disabledSkills 或漏记 removedFiles：${JSON.stringify({ disabled: reEq.disabledSkills, removed: reEq.removedFiles })}`
      }
      return true
    } finally {
      rmTree(cleanDir); rmTree(huskyDir); rmTree(eqDir)
    }
  }])

  cases.push(['[C2-1] snapshot-zip 自包含与 scripts/zip.mjs 薄重导出兼容 + --adopt-dirty 原子迁入与哈希失配保护', async () => {
    const rawZip = writeZip([{ name: 'pkg/a.txt', data: Buffer.from('hello-c2', 'utf8') }])
    const proxyZip = proxyWriteZip([{ name: 'pkg/a.txt', data: Buffer.from('hello-c2', 'utf8') }])
    const e1 = stripCommonPrefix(readZip(rawZip))
    const e2 = proxyStrip(proxyReadZip(proxyZip))
    if (e1[0]?.name !== 'a.txt' || e2[0]?.data?.toString('utf8') !== 'hello-c2') {
      return 'scripts/zip.mjs 薄重导出与 snapshot-zip.mjs 行为不一致'
    }

    const dir = tmpProject({ 'AGENTS.md': makeBaseAgents(), 'src/a.mjs': 'export const x = 1\n' })
    const faultDir = tmpProject({ 'AGENTS.md': makeBaseAgents(), 'src/a.mjs': 'export const x = 1\n' })
    try {
      gitInit(dir, { branch: 'main' })
      writeFileSync(join(dir, 'src/a.mjs'), 'export const x = 99\n', 'utf8')
      writeFileSync(join(dir, 'src/new-file.mjs'), 'export const y = 42\n', 'utf8')
      const adoptRes = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'adopt-ok', '--case', '2', '--agent', 'impl-a', '--no-issue', '--reason', '测试 adopt-dirty 原子自救', '--adopt-dirty', '--json',
      ], { cwd: dir })
      if (adoptRes.status !== 0) return `flow start --adopt-dirty 失败：${adoptRes.stderr || adoptRes.stdout}`
      const out = JSON.parse(adoptRes.stdout)
      if (!out.adoptedDirty?.ok || !out.adoptedDirty?.mainReset || !existsSync(out.adoptedDirty.snapshotPath)) {
        return `adopt-dirty 回执缺快照或未复位主仓：${JSON.stringify(out.adoptedDirty)}`
      }
      const wtDir = join(dir, out.worktreePath)
      if (readFileSync(join(wtDir, 'src/a.mjs'), 'utf8') !== 'export const x = 99\n' || !existsSync(join(wtDir, 'src/new-file.mjs'))) {
        return 'adopt-dirty 未完整迁入修改与未跟踪文件'
      }
      const mainAfterA = readFileSync(join(dir, 'src/a.mjs'), 'utf8').replace(/\r\n/g, '\n')
      const mainHasNew = existsSync(join(dir, 'src/new-file.mjs'))
      if (mainAfterA !== 'export const x = 1\n' || mainHasNew) {
        return `adopt-dirty 校验通过后未正确清理主仓（a=${JSON.stringify(mainAfterA)}, hasNew=${mainHasNew}, adopted=${JSON.stringify(out.adoptedDirty)}）`
      }

      // 故障注入：校验前破坏目标文件字节 -> 必须阻断 BLOCKED_ADOPT_DIRTY_HASH_MISMATCH 且绝不复位主仓
      gitInit(faultDir, { branch: 'main' })
      const targetWt = join(faultDir, '.worktrees/impl-fault')
      gitSync(faultDir, ['worktree', 'add', '-b', 'fix/fault', targetWt, 'main'])
      writeFileSync(join(faultDir, 'src/a.mjs'), 'export const x = 777\n', 'utf8')
      const rootsFault = await resolveRepoRoots(faultDir)
      const mismatch = await adoptDirtyChangesIntoWorktree({
        mainRoot: faultDir,
        targetRoot: targetWt,
        gitDir: rootsFault.gitDir,
        onBeforeVerify: ({ targetRoot }) => {
          writeFileSync(join(targetRoot, 'src/a.mjs'), 'CORRUPTED\n', 'utf8')
        },
      })
      if (!mismatch.blocked || mismatch.code !== 'BLOCKED_ADOPT_DIRTY_HASH_MISMATCH' || mismatch.mainReset !== false) {
        return `哈希失配未阻断或误复位主仓：${JSON.stringify(mismatch)}`
      }
      if (readFileSync(join(faultDir, 'src/a.mjs'), 'utf8') !== 'export const x = 777\n') {
        return '哈希失配时主仓源码被误重置！'
      }
      return true
    } finally {
      rmTree(dir); rmTree(faultDir)
    }
  }])

  cases.push(['[C2-2] flow ship 先 edit-gate -> 先 verify 再 commit -> 同树 6 维干净回执 -> 幂等重跑', async () => {
    const dir = tmpProject({
      'AGENTS.md': makeBaseAgents(),
      'src/calc.mjs': 'export function add(a, b) { return a + b }\n',
      'test.mjs': 'import { add } from "./src/calc.mjs"; if (add(1, 2) !== 3) process.exit(1)\n',
    })
    writeFileSync(join(dir, 'AGENTS.md'), makeBaseAgents().replace(/node -e "process\.exit\(0\)"/g, 'node test.mjs'), 'utf8')
    try {
      gitInit(dir, { branch: 'main' })
      gitSync(dir, ['config', 'user.name', 'Test User'])
      gitSync(dir, ['config', 'user.email', 'test@example.com'])
      const st = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'ship-t1', '--case', '2', '--agent', 'impl-ship', '--no-issue', '--reason', '测试 flow ship 幂等闭环', '--json',
      ], { cwd: dir })
      if (st.status !== 0) return `start 失败：${st.stderr}`
      const wtDir = join(dir, JSON.parse(st.stdout).worktreePath)
      const headBefore = gitSync(wtDir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()

      // 反面：代码测试失败时 flow ship 绝不提前 commit
      writeFileSync(join(wtDir, 'src/calc.mjs'), 'export function add(a, b) { return a - b }\n', 'utf8')
      const badShip = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'ship', '--task', 'ship-t1', '--agent', 'impl-ship', '--mode', 'full', '--json',
      ], { cwd: wtDir })
      const headAfterFail = gitSync(wtDir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      if (badShip.status === 0 || headAfterFail !== headBefore) {
        return `verify 失败时 flow ship 误放行或提前 commit：exit=${badShip.status} headChanged=${headAfterFail !== headBefore}`
      }

      // 正面：修复后执行 flow ship -> verify -> commit -> 同树 6 维回执 -> submit
      writeFileSync(join(wtDir, 'src/calc.mjs'), 'export function add(a, b) { return a + b + 0 }\n', 'utf8')
      const okShip = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'ship', '--task', 'ship-t1', '--agent', 'impl-ship', '--mode', 'full',
        '--e2e-evidence', 'node test.mjs executed src/calc.mjs add(1,2)=3 and exited 0',
        '--message', 'fix: verify ship order', '--json',
      ], { cwd: wtDir })
      if (okShip.status !== 0) return `flow ship 正向失败：${okShip.stderr || okShip.stdout}`
      const s1 = JSON.parse(okShip.stdout)
      if (!s1.committed || !s1.sameTreeReceiptPromoted || s1.status !== 'local-ready') {
        return `flow ship 未签发同树 6 维干净回执或未提交：${JSON.stringify(s1)}`
      }

      // 幂等重跑：不重复 commit 且跳过重复 submit
      const rerun = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'ship', '--task', 'ship-t1', '--agent', 'impl-ship', '--mode', 'full', '--json',
      ], { cwd: wtDir })
      if (rerun.status !== 0) return `flow ship 幂等重跑失败：${rerun.stderr || rerun.stdout}`
      const s2 = JSON.parse(rerun.stdout)
      if (s2.committed !== false || s2.idempotentSubmitSkipped !== true) {
        return `flow ship 幂等重跑不满足幂等契约：${JSON.stringify(s2)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[C2-3] --with-orient、双态 --use-current-workspace、单人低风险 Case 2 直通与 scopes[].worktreeEnv', async () => {
    const baseDir = tmpProject({
      'AGENTS.md': makeBaseAgents(),
      '.project-forge/adapter.json': JSON.stringify({
        schemaVersion: 1,
        scopes: [{ dir: 'apps/web', worktreeEnv: { WEB_BUILD_DIR: '{worktreeRoot}/.build-{taskId}' } }],
      }, null, 2),
      'apps/web/index.mjs': 'export const web = 1\n',
      'src/util.mjs': 'export const u = 1\n',
      'src/core/secret.mjs': 'export const c = 1\n',
    })
    const hostWtParent = tmpProject({})
    const hostWtDir = join(hostWtParent, 'ext-host-wt')
    const cloneDir = tmpProject({ 'AGENTS.md': makeBaseAgents(), 'src/u.mjs': 'export const u = 1\n' })
    try {
      gitInit(baseDir, { branch: 'main' })
      // 1. scopes[].worktreeEnv 透传与占位符展开
      const wtEnv = resolveWorktreeAdapterEnv({
        mainRoot: baseDir, worktreeRoot: '/wt/t1', taskId: 't1', changedFiles: ['apps/web/index.mjs'],
      })
      if (wtEnv.WEB_BUILD_DIR !== '/wt/t1/.build-t1') {
        return `scopes[].worktreeEnv 未透传或占位符未展开：${JSON.stringify(wtEnv)}`
      }

      // 2. 单人无冲突低风险 Case 2 分支直通 + --with-orient
      const directRes = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'low-c2', '--case', '2', '--single-session', '--agent', 'solo-dev', '--files', 'src/util.mjs',
        '--no-issue', '--reason', '测试单人低风险 Case 2 直通', '--with-orient', '--json',
      ], { cwd: baseDir })
      if (directRes.status !== 0) return `单人低风险 Case 2 直通失败：${directRes.stderr || directRes.stdout}`
      const dOut = JSON.parse(directRes.stdout)
      if (dOut.isolation !== 'branch' || dOut.worktreePath !== null || dOut.lowRiskBranchPassThrough !== true || !dOut.orient) {
        return `单人低风险 Case 2 未直通或缺少 orient：${JSON.stringify({ iso: dOut.isolation, wt: dOut.worktreePath, pass: dOut.lowRiskBranchPassThrough, hasOrient: Boolean(dOut.orient) })}`
      }
      gitSync(baseDir, ['switch', 'main'])

      // 反面：触及 high-risk 路径即使 single-session 也必须升阶 Tier 2 Worktree
      const hrRes = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'hr-c2', '--case', '2', '--single-session', '--agent', 'solo-dev', '--files', 'src/core/secret.mjs',
        '--no-issue', '--reason', '测试高风险不可分支直通', '--json',
      ], { cwd: baseDir })
      if (hrRes.status !== 0) return `高风险 Case 2 start 失败：${hrRes.stderr}`
      const hrOut = JSON.parse(hrRes.stdout)
      if (hrOut.isolation !== 'worktree' || !hrOut.worktreePath) {
        return `触及 high-risk 的 Case 2 被误放行直通：${JSON.stringify(hrOut)}`
      }

      // 3. --use-current-workspace 态 A（host-worktree）与态 B（isolated-clone）
      gitSync(baseDir, ['worktree', 'add', '-b', 'feat/host-slot', hostWtDir, 'main'])
      const topoA = await resolveWorkspaceTopology(hostWtDir)
      if (topoA.topology !== 'host-worktree') return `外部 worktree 应判为 host-worktree，收到：${JSON.stringify(topoA)}`
      const adoptA = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'host-a', '--case', '2', '--agent', 'impl-a', '--no-issue', '--reason', '测试宿主工作树领养', '--use-current-workspace', '--json',
      ], { cwd: hostWtDir })
      if (adoptA.status !== 0) return `host-worktree 领养失败：${adoptA.stderr || adoptA.stdout}`
      const outA = JSON.parse(adoptA.stdout)
      if (outA.workspaceTopology !== 'host-worktree' || outA.acceptanceSource !== 'shared-ledger') {
        return `态 A 领养字段错误：${JSON.stringify(outA)}`
      }

      gitInit(cloneDir, { branch: 'main' })
      const adoptB = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'clone-b', '--case', '2', '--agent', 'impl-b', '--no-issue', '--reason', '测试独立克隆领养', '--use-current-workspace', '--with-orient', '--json',
      ], { cwd: cloneDir })
      if (adoptB.status !== 0) return `isolated-clone 领养失败：${adoptB.stderr || adoptB.stdout}`
      const outB = JSON.parse(adoptB.stdout)
      if (outB.workspaceTopology !== 'isolated-clone' || outB.acceptanceSource !== 'git-pr-truth' || outB.ledgerProvenance !== 'git-reconstructed' || !outB.orient) {
        return `态 B 领养字段错误：${JSON.stringify(outB)}`
      }
      return true
    } finally {
      rmTree(hostWtParent); rmTree(baseDir); rmTree(cloneDir)
    }
  }])

  cases.push(['[C3-1] 原生 nativeCheckers 委托、统一三处 max-file-lines（Rust 扣除与 none）及显式 surfaces', async () => {
    const rustProd = Array.from({ length: 40 }, (_, i) => `pub fn f_${i}() -> i32 { ${i} }`).join('\n')
    const rustTests = `#[cfg(test)]\nmod tests {\n${Array.from({ length: 860 }, (_, i) => `  #[test] fn t_${i}() { assert_eq!(${i}, ${i}); }`).join('\n')}\n}\n`
    const dir = tmpProject({
      'AGENTS.md': makeBaseAgents('max-file-lines: 800'),
      '.project-forge/adapter.json': JSON.stringify({
        schemaVersion: 1,
        nativeCheckers: ['node -e "process.exit(0)"'],
        surfaces: { http: ['src/api/**'] },
      }, null, 2),
      'src/lib.rs': `${rustProd}\n${rustTests}`,
      'src/api/server.mjs': 'export const port = 3000\n',
    })
    try {
      gitInit(dir, { branch: 'main' })
      // 1. 原生委托优先执行
      const merged = mergeAdapterNativeCheckers(dir, { hasNativeConfig: false, configured: [] }, ['src/api/server.mjs'])
      const runNat = await runOptionalNativeChecks(dir, merged)
      if (!runNat.delegatedToNative || runNat.results[0]?.status !== 'passed') {
        return `nativeCheckers 未优先委托执行：${JSON.stringify(runNat)}`
      }
      // 2. review-gates 统一 max-file-lines + Rust 测试块扣除 & none 禁用
      const rustGate = assessStructuralGate({
        reviewRoot: dir, mainRoot: dir,
        diff: { files: [{ status: 'A', file: 'src/lib.rs' }], untracked: [], text: '' },
        devProfile: { 'max-file-lines': 800, 'arch-rules': [] },
      })
      if (rustGate.godFiles.length !== 0) {
        return `Rust #[cfg(test)] 测试块未从 review-gates 行数中扣除：${JSON.stringify(rustGate.godFiles)}`
      }
      const noneCap = resolveEffectiveMaxFileLines({ 'max-file-lines': 'none' })
      if (!noneCap.disabled || noneCap.lineCap !== null) return `max-file-lines: none 未正确禁用：${JSON.stringify(noneCap)}`
      const noneGate = assessStructuralGate({
        reviewRoot: dir, mainRoot: dir,
        diff: { files: [{ status: 'A', file: 'src/lib.rs' }], untracked: [], text: '' },
        devProfile: { 'max-file-lines': null, 'arch-rules': [] },
      })
      if (noneGate.godFiles.length !== 0) return `max-file-lines: null 仍误报 godFiles：${JSON.stringify(noneGate.godFiles)}`

      // 3. 显式 surfaces 配对与无头 --surface-blocked-reason
      const adapter = resolveRepoAdapter(dir, { changedFiles: ['src/api/server.mjs'] })
      const surfBlocked = evaluateSurfaceVerification({ repoRoot: dir, changedFiles: ['src/api/server.mjs'], mode: 'full', adapter })
      if (!surfBlocked.blocked || surfBlocked.code !== 'BLOCKED_SURFACE_CHECK_REQUIRED') {
        return `命中 http 表面未提供实证应阻断 BLOCKED_SURFACE_CHECK_REQUIRED：${JSON.stringify(surfBlocked)}`
      }
      const surfHeadless = evaluateSurfaceVerification({
        repoRoot: dir, changedFiles: ['src/api/server.mjs'], mode: 'full', adapter,
        surfaceBlockedReason: 'CI headless container disallows binding local TCP ports',
      })
      if (!surfHeadless.ok || !surfHeadless.headlessProbe) {
        return `合法 --surface-blocked-reason 未附探针放行：${JSON.stringify(surfHeadless)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[C3-2] 条件双镜头、one-way 单源与精细 2 轮停滞熔断（错误数下降不误熔断、1 次重置、3 轮 exit 4）', async () => {
    const lens1 = evaluateReviewLensPlan({ task: { caseType: 1 }, diff: { files: [{ file: 'README.md' }], untracked: [], bytes: 100, text: '+hi' } })
    if (!lens1.exempt) return `Case 1 非高风险应免审：${JSON.stringify(lens1)}`
    const lens2A = evaluateReviewLensPlan({ task: { caseType: 2 }, diff: { files: [{ file: 'src/a.mjs' }], untracked: [], bytes: 120, text: '+const x = 1' } })
    if (lens2A.lensB || !lens2A.lensA) return `低风险小改动 Case 2 应仅镜头 A：${JSON.stringify(lens2A)}`
    const lens3AB = evaluateReviewLensPlan({ task: { caseType: 3 }, diff: { files: [{ file: 'src/a.mjs' }], untracked: [], bytes: 120, text: '+export function foo() {}' } })
    if (!lens3AB.lensA || !lens3AB.lensB || lens3AB.lensBChecklist.length === 0) {
      return `Case 3 新增公共抽象未展开镜头 B：${JSON.stringify(lens3AB)}`
    }

    const doorOneWay = assessDoor({
      reviewRoot: process.cwd(), mainRoot: process.cwd(),
      diff: { files: [{ status: 'M', file: '.project-forge/adapter.json' }], untracked: [], bytes: 200 },
      devProfile: { 'do-not-edit': [] }, hrHits: [], parity: {}, task: { caseType: 2 }, gateWeakenedHits: [],
    })
    if (doorOneWay.doorType !== 'one-way') return `.project-forge/adapter.json 应经单源判定为 one-way：${JSON.stringify(doorOneWay)}`

    // 停滞熔断正反双向
    const fp1 = computeStagnationFingerprint({ gateId: 'edit-gate', primaryFile: 'src/a.mjs', errorSig: '2026-12-01T10:00:00Z Error at src/a.mjs:42:5' })
    const fp2 = computeStagnationFingerprint({ gateId: 'edit-gate', primaryFile: 'src/a.mjs', errorSig: '2026-12-02T11:30:00Z Error at src/a.mjs:99:1' })
    if (fp1.key !== fp2.key) return `时间戳与行号变化不应分裂同一逻辑指纹：${fp1.key} vs ${fp2.key}`

    // 错误数下降绝不误熔断
    const s1 = evaluateStagnationState(null, { gateId: 'tests', primaryFile: 'src/a.mjs', errorSig: 'TypeError mismatch', errorCount: 5, diffSha: 'aaa', round: 1 })
    const s2Prog = evaluateStagnationState(s1.state, { gateId: 'tests', primaryFile: 'src/a.mjs', errorSig: 'TypeError mismatch', errorCount: 2, diffSha: 'bbb', round: 2 })
    if (s2Prog.stagnated || !s2Prog.errorCountDecreased) return `错误数从 5 降至 2 不得误熔断：${JSON.stringify(s2Prog)}`

    // 连续 2 轮同指纹无收敛 -> BLOCKED_STAGNATION_MELTDOWN (exit 3)
    const st1 = evaluateStagnationState(null, { gateId: 'tests', primaryFile: 'src/b.mjs', errorSig: 'Assertion failed', errorCount: 2, diffSha: 'c1', round: 1 })
    const st2 = evaluateStagnationState(st1.state, { gateId: 'tests', primaryFile: 'src/b.mjs', errorSig: 'Assertion failed', errorCount: 2, diffSha: 'c2', round: 2 })
    if (!st2.stagnated || st2.code !== 'BLOCKED_STAGNATION_MELTDOWN' || st2.exitCode !== EXIT.FACT) {
      return `连续 2 轮无收敛应触发 BLOCKED_STAGNATION_MELTDOWN(exit 3)：${JSON.stringify(st2)}`
    }
    // 缺假设 -> exit 2；首次重置 -> ok；二次重置 -> BLOCKED_STAGNATION_RESET_EXHAUSTED
    const badReset = applyStagnationReset(st2.state, { hypothesis: 'short' })
    if (badReset.ok || badReset.code !== 'BLOCKED_MISSING_HYPOTHESIS' || badReset.exitCode !== EXIT.USAGE) {
      return `空/短假设应阻断 BLOCKED_MISSING_HYPOTHESIS：${JSON.stringify(badReset)}`
    }
    const okReset = applyStagnationReset(st2.state, { hypothesis: 'Switch parser from regex to line scanner to fix edge case' })
    if (!okReset.ok || okReset.resetCount !== 1) return `首次重置应放行：${JSON.stringify(okReset)}`
    const secondReset = applyStagnationReset(okReset.state, { hypothesis: 'Another hypothesis that must be blocked' })
    if (secondReset.ok || secondReset.code !== 'BLOCKED_STAGNATION_RESET_EXHAUSTED') {
      return `第二次重置应阻断 BLOCKED_STAGNATION_RESET_EXHAUSTED：${JSON.stringify(secondReset)}`
    }
    // 第 3 轮失败 -> waiting_human (exit 4，零绕过 Next:)
    const st3 = evaluateStagnationState(okReset.state, { gateId: 'tests', primaryFile: 'src/b.mjs', errorSig: 'Assertion failed', errorCount: 2, diffSha: 'c3', round: 3 })
    if (st3.status !== 'waiting_human' || st3.code !== 'BLOCKED_STAGNATION_WAITING_HUMAN' || st3.exitCode !== EXIT.HUMAN || st3.next !== null) {
      return `3 轮耗尽应转 waiting_human (exit 4 且零绕过 Next:)：${JSON.stringify(st3)}`
    }
    return true
  }])

  cases.push(['[C4] --delivery plan-only 100% 净度、统一认领前门、PR 不可抑制授权审计块与决策表 kind 反核', async () => {
    const dir = tmpProject({
      'AGENTS.md': makeBaseAgents(),
      'src/app.mjs': 'export const app = 1\n',
      'docs/archive/old.md': '# old\n',
    })
    try {
      gitInit(dir, { branch: 'main' })
      const { recordAuthGrant: grantGeh } = await import('../../kit/skills/lib/doc-approval.mjs')
      grantGeh(dir, { scope: 'repo-autonomous', userQuote: '维护者显式授予 plan-only 与统一认领前门测试仓级常规审批权限' })
      const baseSha = gitSync(dir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      // 1. flow start --delivery plan-only 消除 planning: true 死锁 + 100% 净度正反检验
      const poStart = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'plan-only-t1', '--case', '4', '--delivery', 'plan-only', '--agent', 'planner-a', '--no-issue', '--reason', '测试 plan-only 交付', '--json',
      ], { cwd: dir })
      if (poStart.status !== 0) return `plan-only start 失败：${poStart.stderr || poStart.stdout}`
      const poOut = JSON.parse(poStart.stdout)
      if (poOut.deliveryKind !== 'plan-only' || poOut.planning !== false) {
        return `plan-only 未置 deliveryKind=plan-only 且 planning=false：${JSON.stringify({ dk: poOut.deliveryKind, p: poOut.planning })}`
      }
      const poWt = join(dir, poOut.worktreePath)
      mkdirSync(join(poWt, 'docs/specs'), { recursive: true })
      const specBodyDraft = [
        '---',
        'kind: spec',
        'title: "Auth Slice"',
        'status: approved',
        'tier: L3',
        'created: 2026-12-02',
        'updated: 2026-12-02',
        'issue: 77',
        'task_id: auth-slice',
        'owner: planner-a',
        'approved: true',
        'implemented: false',
        'plan_critique: "passed (reviewer=critic-1, round=1, sha=placeholder)"',
        'related_prd: null',
        'related_todo: null',
        '---',
        '',
        '# SPEC: Auth Slice',
        '',
        '## 要解决的问题',
        '- 为 `src/app.mjs` 补齐认证切片规划并在交付前完成审批留痕。',
        '',
        '## 本期不做',
        '- 不修改生产代码，不触碰 `docs/archive/`。',
        '',
        '## 验收标准',
        '- [ ] C1: `src/app.mjs` 规划契约通过独立审核并产出确定退出码 `0`。',
        '',
      ].join('\n')
      const realSpecSha = critiqueTextFingerprint(specBodyDraft)
      const specText = specBodyDraft.replace('sha=placeholder', `sha=${realSpecSha}`)
      writeFileSync(join(poWt, 'docs/specs/261202-issue77-auth-slice-spec.md'), specText, 'utf8')
      gitCommitFast(poWt, 'docs: add approved auth slice')
      const pureOk = await evaluatePlanOnlyDeliveryDiff({ repoRoot: poWt, baseSha, headSha: 'HEAD' })
      if (!pureOk.ok || pureOk.verifiedPlanDocs !== 1) return `纯净 plan-only diff 应通过：${JSON.stringify(pureOk)}`

      // 反面：篡改已过审 SPEC 正文使 Critique SHA 失效 -> 必须阻断 BLOCKED_PLAN_ONLY_DOC_UNREADY
      writeFileSync(join(poWt, 'docs/specs/261202-issue77-auth-slice-spec.md'), `${specText}\n## Tampered\n`, 'utf8')
      const staleSpec = await evaluatePlanOnlyDeliveryDiff({ repoRoot: poWt, baseSha, headSha: 'HEAD' })
      if (!staleSpec.blocked || staleSpec.code !== 'BLOCKED_PLAN_ONLY_DOC_UNREADY') {
        return `plan-only 篡改 SPEC 正文使 SHA 失效时应阻断 BLOCKED_PLAN_ONLY_DOC_UNREADY：${JSON.stringify(staleSpec)}`
      }
      writeFileSync(join(poWt, 'docs/specs/261202-issue77-auth-slice-spec.md'), specText, 'utf8')

      // 混入代码文件 -> 100% 阻断 BLOCKED_PLAN_ONLY_CONTAMINATED_DIFF
      writeFileSync(join(poWt, 'src/leak.mjs'), 'export const leak = 1\n', 'utf8')
      const contamCode = await evaluatePlanOnlyDeliveryDiff({ repoRoot: poWt, baseSha, headSha: 'HEAD' })
      if (!contamCode.blocked || contamCode.code !== 'BLOCKED_PLAN_ONLY_CONTAMINATED_DIFF') {
        return `plan-only 混入代码文件应阻断：${JSON.stringify(contamCode)}`
      }
      rmSync(join(poWt, 'src/leak.mjs'))
      // 混入 docs/archive/ -> 同样阻断
      writeFileSync(join(poWt, 'docs/archive/old.md'), '# touched\n', 'utf8')
      const contamArch = await evaluatePlanOnlyDeliveryDiff({ repoRoot: poWt, baseSha, headSha: 'HEAD' })
      if (!contamArch.blocked || contamArch.code !== 'BLOCKED_PLAN_ONLY_CONTAMINATED_DIFF') {
        return `plan-only 混入 docs/archive 应阻断：${JSON.stringify(contamArch)}`
      }
      gitSync(poWt, ['checkout', '--', 'docs/archive/old.md'])

      // 2. 统一前门 flow start --issue 77 --slice auth-slice --with-orient 与 flow claim --issue 别名
      mkdirSync(join(dir, 'docs/specs'), { recursive: true })
      writeFileSync(join(dir, 'docs/specs/261202-issue77-auth-slice-spec.md'), readFileSync(join(poWt, 'docs/specs/261202-issue77-auth-slice-spec.md'), 'utf8'), 'utf8')
      gitCommitFast(dir, 'docs: merge approved auth slice onto main')
      const claimAlias = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'claim', '--issue', '77', '--slice', 'auth-slice', '--case', '4', '--agent', 'impl-remote', '--offline', '--json',
      ], { cwd: dir })
      if (claimAlias.status !== 0) return `flow claim --issue 统一前门别名失败：${claimAlias.stderr || claimAlias.stdout}`
      const claimOut = JSON.parse(claimAlias.stdout)
      if (!claimOut.specFile?.includes('issue77-auth-slice') || !claimOut.orient) {
        return `统一认领前门未绑定远端树切片或未返回 orient：${JSON.stringify({ spec: claimOut.specFile, hasOrient: Boolean(claimOut.orient) })}`
      }

      // 3. PR 顶部不可抑制授权审计块（新建与刷新合并均置顶保留）
      const prBody = hydratePrTemplateBody({
        repoRoot: dir, taskId: 'auth-pr',
        ledger: { taskId: 'auth-pr', caseType: 4, branch: 'feat/auth', baseBranch: 'main', baseSha, planMode: 'autonomous', finalized: true },
        authGrant: { mode: 'agent-attested', userQuote: 'Approved full autonomous wave delivery', issuedBy: 'maintainer', recordedAt: '2026-12-02T00:00:00Z', baseRefOid: baseSha },
        currentHead: baseSha,
      })
      if (!prBody.startsWith('<!-- pf-auth-audit:start -->') || !prBody.includes('Approved full autonomous wave delivery')) {
        return `PR 顶部未注入不可抑制授权审计块：\n${prBody.slice(0, 300)}`
      }
      const refreshed = mergeRefreshedPrBody('## 变更摘要\n\n手写旧内容\n\n<!-- pf-state:{"taskId":"auth-pr"} -->\n', prBody)
      if (!refreshed.body.startsWith('<!-- pf-auth-audit:start -->')) {
        return `mergeRefreshedPrBody 未在顶部强制保活授权审计块：\n${refreshed.body.slice(0, 300)}`
      }

      // 4. 结构化决策表 kind: business | technical（缺省保守 business）+ Critic 反核
      const docWithTable = [
        '## 决策表',
        '',
        '| 决策 | 结论 | kind | 依据 |',
        '| --- | --- | --- | --- |',
        '| 内部缓存实现 | 使用 Map LRU | technical | 性能优化 |',
        '| 默认计费周期 | 改为按年扣费 | business | AI 自行决定 |',
        '| 导出数据脱敏 | 保留手机号后四位 | | 缺省列测试 |',
        '',
      ].join('\n')
      const parsedRows = parseStructuredDecisionTable(docWithTable)
      if (parsedRows.length !== 3 || parsedRows[0].kind !== 'technical' || parsedRows[2].kind !== 'business' || !parsedRows[2].defaultedToBusiness) {
        return `决策表 kind 解析或保守默认 business 失败：${JSON.stringify(parsedRows)}`
      }
      const unverified = verifyBusinessDecisionsAgainstContext({ docText: docWithTable, issueBody: '本需求只涉及性能优化', preInitOpenQuestions: [] })
      if (!unverified.blocked || unverified.code !== 'BLOCKED_UNVERIFIED_BUSINESS_DECISION' || unverified.unverified.length !== 2) {
        return `未经证实的 business 决策未被拦：${JSON.stringify(unverified)}`
      }
      const verified = verifyBusinessDecisionsAgainstContext({
        docText: docWithTable,
        issueBody: '产品确认默认计费周期改为按年扣费',
        preInitOpenQuestions: [{ question: '导出数据脱敏规则', status: 'resolved', answer: '保留手机号后四位' }],
      })
      if (!verified.ok || verified.blocked) {
        return `有原 Issue 与 preInit.openQuestions 实证的 business 决策被误拦：${JSON.stringify(verified)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])
}
