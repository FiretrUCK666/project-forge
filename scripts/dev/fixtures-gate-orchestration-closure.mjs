/**
 * fixtures-gate-orchestration-closure.mjs —— 切片 B（C1–C8）门禁修补、沙箱编排闭环、多平台一致性与预算校验正反双向夹具。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  EXIT, gitSync, gitInit, runAbsAsync, runNode, tmpProject, rmTree,
} from './fixtures-helpers.mjs'
import { resolveRepoRoots } from '../../kit/skills/lib/git.mjs'
import { computeEmpiricalRequirements } from '../../kit/skills/dev-review/scripts/review-empirical.mjs'
import { evaluatePassBlockers } from '../../kit/skills/dev-review/scripts/review-locks.mjs'
import { projectConcurrencyRadar, formatConcurrencyRadarLines } from '../../kit/skills/lib/concurrency-radar.mjs'
import { evaluateNextState } from '../../kit/skills/lib/workflow-policy-next.mjs'
import { collectExcludedReviewers } from '../../kit/skills/lib/critique-rounds.mjs'
import { updateTaskLedger, createDefaultLedger, createExploredEvidence } from '../../kit/skills/lib/ledger.mjs'
import { guardSandboxPreSubmitOrFinalize, handleSandboxStart } from '../../kit/skills/dev-flow/scripts/flow-sandbox.mjs'
import {
  GITCODE_PROVIDER, GITEA_PROVIDER, GITEE_PROVIDER, GITHUB_PROVIDER, GITLAB_PROVIDER,
  parseRemotesTopology,
} from '../../kit/skills/lib/platform.mjs'
import { claimsOf } from '../lib/claims.mjs'
import { isSensitiveSecretFile, matchSecretContentLine } from '../../kit/skills/lib/credential-scan.mjs'
import { checkCoreSubstantiveness } from '../../kit/skills/lib/doc-snapshot.mjs'
import { measureAgentsBytes } from '../lib/protocol.mjs'
import { customSkillsBlock } from '../lib/agents-defaults.mjs'
import { collectStaleCommandsInfo } from '../lib/review-helpers.mjs'
import { survey } from '../survey.mjs'
import { protectBranch } from '../equip-ci.mjs'
import { formatLinkedChangeLine } from '../../kit/skills/lib/collab-render.mjs'
import {
  buildClaimComments,
  buildMergeComments,
  buildReviewComments,
  buildSubmitComments,
} from '../../kit/skills/lib/doc-comments.mjs'

export function registerGateOrchestrationClosureCases(cases) {
  cases.push(['[GOC-C1] 高风险故障注入门禁与终审 evaluatePassBlockers 单源对齐', async () => {
    const reqWithTests = computeEmpiricalRequirements({
      diff: { files: [{ file: 'src/core.mjs', status: 'M' }], untracked: [], bytes: 180 },
      behavioralGate: { runtimeFilesTouched: ['src/core.mjs'], smokeRequired: false, visualFilesChanged: [], empiricalVisualCheckRequired: false },
      effectiveProfile: { 'quick-test': ['node --test'], 'high-risk': ['src/core.mjs'], explicitNone: new Set(['smoke-verify']) },
      task: { caseType: 4 },
    })
    if (reqWithTests.faultRequired !== true) {
      return `smoke-verify: none 但有 quick-test 时高风险改动应判 faultRequired=true：${JSON.stringify(reqWithTests)}`
    }

    const reqAllNone = computeEmpiricalRequirements({
      diff: { files: [{ file: 'src/core.mjs', status: 'M' }], untracked: [], bytes: 180 },
      behavioralGate: { runtimeFilesTouched: ['src/core.mjs'], smokeRequired: false, visualFilesChanged: [], empiricalVisualCheckRequired: false },
      effectiveProfile: { 'high-risk': ['src/core.mjs'], explicitNone: new Set(['quick-test', 'full-test', 'smoke-verify', 'merge-gate']) },
      task: { caseType: 4 },
    })
    if (reqAllNone.faultRequired !== false) {
      return `四项全 none 时应豁免 faultRequired=false：${JSON.stringify(reqAllNone)}`
    }
    if (reqAllNone.faultExemptReason !== 'smoke-explicit-none-no-test-commands') {
      return `faultExemptReason 应为 smoke-explicit-none-no-test-commands，实为 ${reqAllNone.faultExemptReason}`
    }

    // 终审 evaluatePassBlockers 与 computeEmpiricalRequirements 单源一致
    const dir = tmpProject({
      'AGENTS.md': '# app\n\n## Dev Profile\n\n```yaml\nquick-test: node --test\nfull-test: none\nsmoke-verify: none\nmerge-gate: none\nhigh-risk: src/core.mjs\n```\n',
      'src/core.mjs': 'export const v = 1\n',
    })
    gitInit(dir, { branch: 'main' })
    try {
      const baseSha = gitSync(dir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      gitSync(dir, ['checkout', '-b', 'feat/goc-c1'])
      writeFileSync(join(dir, 'src/core.mjs'), 'export const v = 2\n', 'utf8')
      gitSync(dir, ['add', 'src/core.mjs'])
      gitSync(dir, ['-c', 'user.name=Dev', '-c', 'user.email=dev@local.dev', 'commit', '-m', 'feat: update core'])
      const headSha = gitSync(dir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      const roots = await resolveRepoRoots(dir)

      const ledger = {
        taskId: 'goc-c1',
        caseType: 4,
        branch: 'feat/goc-c1',
        baseBranch: 'main',
        baseSha,
        verifiedHead: headSha,
        worktreePath: '.',
      }
      const passRes = await evaluatePassBlockers({
        mainRoot: dir,
        targetRoot: dir,
        gitDir: roots.gitDir,
        taskId: 'goc-c1',
        ledger,
        headSha,
        enforceGates: false,
        receipt: { mechanicalPackSeen: true, empiricalVerified: { headSha } },
      })
      const blockers = passRes?.blockers ?? []
      if (!blockers.some((b) => /故障注入/.test(b))) {
        return `evaluatePassBlockers 在 smoke-verify: none + quick-test 下漏拦未闭环故障注入：${JSON.stringify(blockers)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[GOC-C2] 沙箱写域同步、Case4 promote、sandbox-needs-spec 衔接与完整实施者并集', async () => {
    const scopeMod = await import('../../kit/skills/lib/sandbox-scope.mjs')
    if (typeof scopeMod.collectTaskDeclaredScope !== 'function' || typeof scopeMod.collectAllImplementerActors !== 'function') {
      return 'sandbox-scope.mjs 缺少 collectTaskDeclaredScope 或 collectAllImplementerActors 导出'
    }
    const declared = scopeMod.collectTaskDeclaredScope({
      files: ['src/a.mjs'],
      scopeFiles: ['src/b.mjs'],
      writeScope: ['src/c/**'],
      implementers: [{ actor: 'impl-1', writeScope: ['src/d/**'] }],
    })
    for (const expected of ['src/a.mjs', 'src/b.mjs', 'src/c/**', 'src/d/**']) {
      if (!declared.includes(expected)) return `collectTaskDeclaredScope 遗漏 ${expected}：${JSON.stringify(declared)}`
    }

    const actors = scopeMod.collectAllImplementerActors({
      previousImplementers: ['impl-old'],
      implementers: [{ actor: 'impl-sub1' }, { actor: 'impl-sub2' }],
      claimedBy: 'impl-claim',
      agent: 'impl-agent',
      implementerId: 'impl-id',
    })
    const excluded = collectExcludedReviewers([{ round: 1, reviewerId: 'rev-1' }], actors)
    for (const a of ['impl-old', 'impl-sub1', 'impl-sub2', 'impl-claim', 'impl-agent', 'impl-id', 'rev-1']) {
      if (!excluded.includes(a)) return `collectExcludedReviewers 遗漏历史参与人 ${a}：${JSON.stringify(excluded)}`
    }

    // 两个互不重叠 writeScope 沙箱在 evaluateNextState 中不应退化为 missing-scope 串行
    const dir = tmpProject({
      '.gitignore': '.worktrees/\n',
      'README.md': '# sb\n',
      'src/a/one.mjs': 'export const a = 1\n',
      'src/b/two.mjs': 'export const b = 2\n',
      'docs/specs/261129-sb-approved-spec.md': '---\nkind: spec\ntitle: SB Approved\nstatus: approved\napproved: true\nplan_critique: passed\ntask_id: sb-needs\n---\n# SPEC\n',
    })
    gitInit(dir, { branch: 'main' })
    const { recordAuthGrant: grantGoc } = await import('../../kit/skills/lib/doc-approval.mjs')
    grantGoc(dir, { scope: 'repo-autonomous', userQuote: '维护者显式授予 GOC-C2 沙箱晋升测试仓级常规审批权限' })
    try {
      const roots = await resolveRepoRoots(dir)
      const headSha = gitSync(dir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      const state = { commits: 1, defaultBranch: 'main', branch: 'main', head: headSha, remoteUrls: {}, worktrees: [] }
      const r1 = await handleSandboxStart({
        opts: { 'write-scope': 'src/a/**', agent: 'impl-a', json: true },
        roots, state, taskId: 'sb-a', slug: 'sb-a', role: 'local-only', providerId: 'none',
      })
      const r2 = await handleSandboxStart({
        opts: { 'write-scope': 'src/b/**', agent: 'impl-b', json: true },
        roots, state, taskId: 'sb-b', slug: 'sb-b', role: 'local-only', providerId: 'none',
      })
      if (r1.exitCode !== 0 || r2.exitCode !== 0) return `创建沙箱失败：r1=${r1.exitCode}, r2=${r2.exitCode}`

      const l1 = JSON.parse(readFileSync(join(dir, '.worktrees/.state/tasks/sb-a.json'), 'utf8'))
      const l2 = JSON.parse(readFileSync(join(dir, '.worktrees/.state/tasks/sb-b.json'), 'utf8'))
      if (!Array.isArray(l1.scopeFiles) || !l1.scopeFiles.includes('src/a/**')) {
        return `handleSandboxStart 未同步 writeScope 到顶层 scopeFiles：${JSON.stringify(l1.scopeFiles)}`
      }

      const nextWave = evaluateNextState({
        activeTasks: [l1, l2],
        allLedgers: [l1, l2],
        repoRoot: dir,
      })
      const wave1Ids = nextWave.wavePlan?.waves?.[0]?.tasks?.map((x) => x.taskId) ?? []
      if (!wave1Ids.includes('sb-a') || !wave1Ids.includes('sb-b')) {
        return `互不重叠双沙箱在 evaluateNextState 中退化串行：${JSON.stringify(nextWave.wavePlan)}`
      }

      // sandbox-needs-spec 已批准 SPEC 时应指向 flow.mjs promote
      const nextApproved = evaluateNextState({
        activeTasks: [{ taskId: 'sb-needs', slug: 'sb-approved', status: 'sandbox-needs-spec', sandboxMode: true, specFile: 'docs/specs/261129-sb-approved-spec.md' }],
        selectedTask: { taskId: 'sb-needs', slug: 'sb-approved', status: 'sandbox-needs-spec', sandboxMode: true, specFile: 'docs/specs/261129-sb-approved-spec.md' },
        taskRuntime: { dirty: 0, commitsAheadOfBase: 1 },
        repoRoot: dir,
      })
      if (!String(nextApproved.command ?? '').includes('flow.mjs" promote --task sb-needs')) {
        return `已批 SPEC 的 sandbox-needs-spec 应指向 promote，实为：${nextApproved.command}`
      }

      // guardSandboxPreSubmitOrFinalize 保持 3 参签名守护 I981
      if (guardSandboxPreSubmitOrFinalize.length > 3) {
        return `guardSandboxPreSubmitOrFinalize 参数数量变更（破坏 I981）：${guardSandboxPreSubmitOrFinalize.length}`
      }
      const guardRes = guardSandboxPreSubmitOrFinalize(l1, { json: false, repoRoot: dir }, 'submit')
      if (guardRes.ok !== false || guardRes.code !== 'BLOCKED_SANDBOX_PROMOTE_REQUIRED') {
        return `guardSandboxPreSubmitOrFinalize 未阻断未晋升沙箱：${JSON.stringify(guardRes)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[GOC-C3] 并发雷达补盲兄弟 worktree 脏文件与 flow inspect 文本透出', async () => {
    const dir = tmpProject({
      '.gitignore': '.worktrees/\n',
      'README.md': '# radar\n',
      'src/shared.mjs': 'export const x = 1\n',
      'src/other.mjs': 'export const y = 2\n',
    })
    gitInit(dir, { branch: 'main' })
    try {
      const baseSha = gitSync(dir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      const wtRel = '.worktrees/impl-sib-a'
      const wtAbs = join(dir, wtRel)
      gitSync(dir, ['worktree', 'add', '-b', 'feat/sib-a', wtAbs, 'main'])
      // 兄弟 worktree 修改共享文件与新增未跟踪文件，但账本不声明 writeScope
      writeFileSync(join(wtAbs, 'src/shared.mjs'), 'export const x = 99\n', 'utf8')
      writeFileSync(join(wtAbs, 'src/brand-new.mjs'), 'export const z = 3\n', 'utf8')
      await updateTaskLedger(dir, 'sib-a', createDefaultLedger({
        taskId: 'sib-a',
        slug: 'sib-a',
        status: 'claimed',
        branch: 'feat/sib-a',
        baseBranch: 'main',
        baseSha,
        worktreePath: wtRel,
      }), { createIfMissing: true })

      const radarHit = projectConcurrencyRadar(dir, {
        currentTaskId: 'sib-b',
        currentFiles: ['src/shared.mjs'],
      })
      const sib = radarHit.siblings.find((s) => s.taskId === 'sib-a')
      if (!sib || !Array.isArray(sib.changedFiles) || !sib.changedFiles.includes('src/shared.mjs') || !sib.changedFiles.includes('src/brand-new.mjs')) {
        return `并发雷达未探测到兄弟 worktree 脏文件与未跟踪文件：${JSON.stringify(sib)}`
      }
      if (!radarHit.hasOverlap || !radarHit.warnings.some((w) => w.code === 'WARN_CONCURRENT_SCOPE_OVERLAP')) {
        return `重叠脏文件未触发 WARN_CONCURRENT_SCOPE_OVERLAP：${JSON.stringify(radarHit)}`
      }

      const radarMiss = projectConcurrencyRadar(dir, {
        currentTaskId: 'sib-b',
        currentFiles: ['src/other.mjs'],
      })
      if (radarMiss.hasOverlap !== false) {
        return `不重叠文件不应误报 hasOverlap=true：${JSON.stringify(radarMiss)}`
      }

      const lines = formatConcurrencyRadarLines(radarHit)
      if (!lines.some((l) => l.includes('sib-a'))) {
        return `formatConcurrencyRadarLines 未包含活跃兄弟摘要：${JSON.stringify(lines)}`
      }

      const insp = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['inspect', '--dir', dir])
      if (insp.status !== 0 || !insp.stdout.includes('sib-a')) {
        return `flow inspect 文本模式未透出并发雷达活跃兄弟：status=${insp.status} stdout=${insp.stdout}`
      }

      // MF-1 回归：主仓也修改共享文件 src/shared.mjs 时，flow inspect --json 必须检出 hasOverlap=true 与 WARN_CONCURRENT_SCOPE_OVERLAP；不重叠时为 false
      writeFileSync(join(dir, 'src/other.mjs'), 'export const y = 20\n', 'utf8')
      const inspNoOv = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['inspect', '--dir', dir, '--json'])
      const noOvData = JSON.parse(inspNoOv.stdout)
      if (inspNoOv.status !== 0 || noOvData.concurrencyRadar?.hasOverlap !== false) {
        return `flow inspect 仅改不重叠文件不应误报 hasOverlap=true：${JSON.stringify(noOvData.concurrencyRadar)}`
      }
      writeFileSync(join(dir, 'src/shared.mjs'), 'export const x = 42\n', 'utf8')
      const inspOv = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['inspect', '--dir', dir, '--json'])
      const ovData = JSON.parse(inspOv.stdout)
      if (inspOv.status !== 0 || ovData.concurrencyRadar?.hasOverlap !== true
        || !(ovData.concurrencyRadar?.warnings ?? []).some((w) => w.code === 'WARN_CONCURRENT_SCOPE_OVERLAP')) {
        return `flow inspect 未检出当前工作树与兄弟工作树共享文件重叠：${JSON.stringify(ovData.concurrencyRadar)}`
      }

      // MF-2 回归：5 类 .gitignore 目录忽略与否定规则组合 + 正向 !keep 必须与真实 git status --porcelain -z -uall 严格一致
      const { scanWorktreeDirtyFilesFast } = await import('../../kit/skills/lib/git-status-fast.mjs')
      const { collectWorktreeChangedFilesSync } = await import('../../kit/skills/lib/concurrency-radar.mjs')
      const parseGitStatusPaths = (repoDir) => {
        const raw = gitSync(repoDir, ['--no-optional-locks', 'status', '--porcelain', '-z', '-uall'], { encoding: 'utf8' }).stdout
        const out = []
        const toks = raw.split('\0')
        for (let i = 0; i < toks.length; i += 1) {
          const t = toks[i]
          if (!t || t.length < 4) continue
          out.push(t.slice(3))
          if (/[RC]/.test(t.slice(0, 2))) i += 1
        }
        return [...new Set(out)].sort()
      }
      const igMatrix = [
        ['node_modules/ + !docs/keep.md', '.gitignore', 'node_modules/\n!docs/keep.md\n', { 'node_modules/pkg/index.js': 'x', 'docs/keep.md': 'ok' }, null],
        ['build/ + !build/keep.txt', '.gitignore', 'build/\n!build/keep.txt\n', { 'build/keep.txt': 'x', 'build/out.js': 'y' }, null],
        ['out/* + !out/keep.txt', '.gitignore', 'out/*\n!out/keep.txt\n', { 'out/keep.txt': 'ok', 'out/drop.js': 'x', 'out/sub/deep.js': 'y' }, null],
        ['dist + !src/keep.txt', '.gitignore', 'dist\n!src/keep.txt\n', { 'dist/a.js': 'x', 'src/keep.txt': 'ok' }, null],
        ['dist/ + git add -f dist/tracked.js + dist/untracked.js', '.gitignore', 'dist/\n', { 'dist/tracked.js': 't', 'dist/untracked.js': 'u' }, 'dist/tracked.js'],
      ]
      for (const [label, igFile, igContent, extraFiles, forceTrack] of igMatrix) {
        const caseDir = tmpProject({ [igFile]: igContent, 'README.md': '# ig\n' })
        gitInit(caseDir, { branch: 'main' })
        try {
          for (const [rel, val] of Object.entries(extraFiles)) {
            const abs = join(caseDir, rel)
            mkdirSync(join(abs, '..'), { recursive: true })
            writeFileSync(abs, val, 'utf8')
          }
          if (forceTrack) gitSync(caseDir, ['add', '-f', forceTrack])
          const expected = parseGitStatusPaths(caseDir)
          const fast = scanWorktreeDirtyFilesFast(caseDir)
          if (forceTrack) {
            if (fast !== null) return `${label} 含强制跟踪忽略目录应返回 null 回退 git status，实为 ${JSON.stringify(fast)}`
          } else if (!fast?.ok || JSON.stringify(fast.dirtyFiles) !== JSON.stringify(expected)) {
            return `${label} scanWorktreeDirtyFilesFast 与 git status 不一致：fast=${JSON.stringify(fast?.dirtyFiles)} expected=${JSON.stringify(expected)}`
          }
          const combined = collectWorktreeChangedFilesSync(caseDir)
          if (JSON.stringify(combined) !== JSON.stringify(expected)) {
            return `${label} collectWorktreeChangedFilesSync 与 git status 不一致：got=${JSON.stringify(combined)} expected=${JSON.stringify(expected)}`
          }
        } finally {
          rmTree(caseDir)
        }
      }

      // 验证零子进程 scanWorktreeDirtyFilesFast 同时覆盖 staged / unstaged / untracked 与否定忽略规则
      writeFileSync(join(wtAbs, '.gitignore'), '.worktrees/\n.env.*\n!.env.example\n', 'utf8')
      writeFileSync(join(wtAbs, '.env.local'), 'SECRET=1\n', 'utf8')
      writeFileSync(join(wtAbs, '.env.example'), 'SECRET=placeholder\n', 'utf8')
      writeFileSync(join(wtAbs, 'src/staged.mjs'), 'export const s = 1\n', 'utf8')
      gitSync(wtAbs, ['add', 'src/staged.mjs'])
      const fastScan = scanWorktreeDirtyFilesFast(wtAbs)
      if (!fastScan?.ok
        || !fastScan.dirtyFiles.includes('src/shared.mjs')
        || !fastScan.dirtyFiles.includes('src/brand-new.mjs')
        || !fastScan.dirtyFiles.includes('src/staged.mjs')
        || !fastScan.dirtyFiles.includes('.env.example')
        || fastScan.dirtyFiles.includes('.env.local')) {
        return `scanWorktreeDirtyFilesFast 结果不符合预期：${JSON.stringify(fastScan)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[GOC-C4] emitBlockedOutput JSON 纯净输出、formatNextStepLines 与 finalize 防误重渲', async () => {
    const cliMod = await import('../../kit/skills/lib/cli.mjs')
    if (typeof cliMod.emitBlockedOutput !== 'function' || typeof cliMod.formatNextStepLines !== 'function') {
      return 'cli.mjs 缺少 emitBlockedOutput 或 formatNextStepLines 单源导出'
    }
    const dir = tmpProject({
      '.gitignore': '.worktrees/\n',
      'README.md': '# c4\n',
      'AGENTS.md': '# c4\n\n```yaml\nquick-test: exit 0\nfull-test: exit 0\nsmoke-verify: none\nmerge-gate: exit 0\n```\n',
      'docs/feature-map.json': JSON.stringify({ version: 1, features: [] }, null, 2),
      'docs/architecture-map.html': '<!-- SENTINEL_DO_NOT_RERENDER -->\n',
      'docs/todo/261129-c4-arch-todo.md': '---\nkind: todo\ntitle: C4 Arch\nstatus: active\nowner: planner-c4\ntask_id: c4-arch\n---\n# Todo\n\n- [x] C1: done\n',
    })
    gitInit(dir, { branch: 'main' })
    try {
      // 1. Case 5 --json 必须向 stdout 输出可解析 JSON
      const rCase5 = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['start', '--dir', dir, '--case', '5', '--slug', 'tdd-conflict', '--json'])
      if (rCase5.status !== EXIT.FACT) return `Case 5 退出码应为 ${EXIT.FACT}，实为 ${rCase5.status}`
      let parsedC5
      try { parsedC5 = JSON.parse(rCase5.stdout) } catch { return `Case 5 --json stdout 不可解析：${JSON.stringify(rCase5.stdout)}` }
      if (parsedC5.blocked !== true || parsedC5.code !== 'BLOCKED_CASE_5_TDD_CONFLICT') {
        return `Case 5 JSON 字段不符：${JSON.stringify(parsedC5)}`
      }

      // 2. 纯归档 finalize 不应无故重渲 architecture-map.html
      const baseSha = gitSync(dir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      await updateTaskLedger(dir, 'c4-arch', createDefaultLedger({
        taskId: 'c4-arch',
        slug: 'c4-arch',
        caseType: 3,
        tier: 1,
        role: 'local-only',
        status: 'claimed',
        claimedAt: new Date().toISOString(),
        claimedBy: 'impl-c4',
        implementerId: 'impl-c4',
        branch: 'main',
        baseBranch: 'main',
        baseSha,
        worktreePath: '.',
        todoFile: 'docs/todo/261129-c4-arch-todo.md',
        explored: createExploredEvidence({ at: new Date().toISOString(), source: 'repo-map', tier: 'single-pass', symbolCount: 1, by: 'impl-c4' }),
      }), { createIfMissing: true })

      const rFin = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['finalize', '--dir', dir, '--task', 'c4-arch', '--skip-govern', '--reason', '离线夹具聚焦验证纯文档归档不误重渲架构图，跳过治理巡检的代价是不扫描其余非变更目录', '--no-tdd', '--json'])
      if (rFin.status !== 0) return `finalize 失败：status=${rFin.status} stderr=${rFin.stderr}`
      const archHtml = readFileSync(join(dir, 'docs/architecture-map.html'), 'utf8')
      if (!archHtml.includes('SENTINEL_DO_NOT_RERENDER')) {
        return '纯文档归档 finalize 误重渲覆盖了 docs/architecture-map.html'
      }

      // 3. submit --json 脏树必须输出合法 JSON
      writeFileSync(join(dir, 'dirty.txt'), 'dirty\n', 'utf8')
      const rSub = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['submit', '--dir', dir, '--task', 'c4-arch', '--agent', 'impl-c4', '--json'])
      let parsedSub
      try { parsedSub = JSON.parse(rSub.stdout) } catch { return `submit 脏树 --json stdout 为空或非法：${JSON.stringify(rSub.stdout)}` }
      if (parsedSub.code !== 'BLOCKED_DIRTY_WORKTREE') {
        return `submit 脏树 JSON code 不符：${JSON.stringify(parsedSub)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[GOC-C5] 多平台 branchProtection 对齐、equip-ci 降级与 resolveProviderHint 透传', async () => {
    if (GITHUB_PROVIDER.capabilities.branchProtection !== true) return 'GitHub branchProtection 应为 true'
    for (const p of [GITLAB_PROVIDER, GITCODE_PROVIDER, GITEE_PROVIDER, GITEA_PROVIDER]) {
      if (p.capabilities.branchProtection !== false) {
        return `${p.id} 尚未实现自动分支保护写 API，branchProtection 应为 false`
      }
    }

    const platMod = await import('../../kit/skills/lib/platform.mjs')
    if (typeof platMod.resolveProviderHint !== 'function') {
      return 'platform.mjs 缺少 resolveProviderHint 导出'
    }
    const hint = platMod.resolveProviderHint({ ledger: { providerId: 'gitlab' }, env: {} })
    if (hint !== 'gitlab') return `resolveProviderHint 应返回 gitlab，实为 ${hint}`

    const topo = parseRemotesTopology('origin\thttps://git.corp.example/org/app.git (fetch)\norigin\thttps://git.corp.example/org/app.git (push)\n', { providerHint: hint })
    if (topo.providerId !== 'gitlab') {
      return `带 providerHint=gitlab 的自建远端不应退化 generic-git，实为 ${topo.providerId}`
    }

    const dir = tmpProject({ 'README.md': '# gl\n' })
    gitInit(dir, { branch: 'main' })
    gitSync(dir, ['remote', 'add', 'origin', 'https://gitlab.com/acme/demo.git'])
    try {
      const bp = await protectBranch(dir, {})
      if (bp.status !== 'SKIPPED_UNSUPPORTED' || bp.fallbackToHooks !== true) {
        return `GitLab --protect-branch 应返回 SKIPPED_UNSUPPORTED：${JSON.stringify(bp)}`
      }
      if (/未解析到有效的 GitHub owner\/repo/.test(bp.message || '')) {
        return `非 GitHub 平台误报 GitHub owner/repo 错误：${bp.message}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[GOC-C6] 路径冒号拆词、占位/并置单测 PEM 豁免、多行本期不做与 stripDocFrontmatter', async () => {
    const fmMod = await import('../../kit/skills/lib/doc-frontmatter.mjs')
    if (typeof fmMod.stripDocFrontmatter !== 'function') return 'doc-frontmatter.mjs 缺少 stripDocFrontmatter'
    const docWithHr = '---\r\ntitle: demo\r\n---\r\n\r\n# Body\r\n\r\n---\r\nMiddle Section\r\n---\r\n\r\nAfter HR\r\n'
    const stripped = fmMod.stripDocFrontmatter(docWithHr)
    if (!stripped.includes('# Body') || !stripped.includes('Middle Section') || !stripped.includes('After HR') || !stripped.includes('---')) {
      return `stripDocFrontmatter 误删正文水平线：${JSON.stringify(stripped)}`
    }

    // 中英文冒号拆词与 OPTIONAL_INFRA_DIRS
    const cl = claimsOf('检查 `路径：src/a.mjs` 与 `path:src/b.mjs`\n\n```yaml\nhigh-risk: build/, dist/, coverage/, node_modules/\n```\n')
    if (!cl.paths.includes('src/a.mjs') || !cl.paths.includes('src/b.mjs')) {
      return `claimsOf 未支持中英文冒号拆词：${JSON.stringify(cl.paths)}`
    }
    if (cl.dirs.some((d) => ['build/', 'dist/', 'coverage/', 'node_modules/'].includes(d))) {
      return `OPTIONAL_INFRA_DIRS 未排除构建目录：${JSON.stringify(cl.dirs)}`
    }

    // 凭据扫描：无害 .env.development 豁免 + 并置单测截断 PEM 豁免 + 真实完整 PEM 仍强拦截
    if (isSensitiveSecretFile('.env.development', 'API_URL=http://localhost:3000\nJWT_SECRET=placeholder_secret\n', '.env.development')) {
      return '无害本地 .env.development 不应报敏感文件'
    }
    const pemBegin = ['-----BEGIN', ' PRIVATE KEY-----'].join('')
    const pemEnd = ['-----END', ' PRIVATE KEY-----'].join('')
    const truncPem = `const mockKey = \`${pemBegin}\nMIIEpAIBAAKCAQEA\`\n`
    if (matchSecretContentLine(pemBegin, { contentText: truncPem, relPath: 'src/auth.test.ts' }).length !== 0) {
      return '并置单测中的截断 mock PEM 头不应触发 critical'
    }
    const realPem = [
      pemBegin,
      'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7testrealblock1234567890',
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/==',
      pemEnd,
    ].join('\n')
    const shortCompletePem = [pemBegin, 'MIIEpAIBAAKCAQEA', pemEnd].join('\n')
    if (matchSecretContentLine(pemBegin, { contentText: realPem, relPath: 'src/auth.test.ts' }).length === 0
      || matchSecretContentLine(pemBegin, { contentText: shortCompletePem, relPath: 'src/auth.test.ts' }).length === 0) {
      return '真实完整多行 PEM 私钥块即使在单测中也必须拦截'
    }

    // doc-substantive 放行多行缩进本期不做，拒绝空或占位缩进
    const multiOk = '## 一、背景与边界声明\n\n- **要改什么**：改造 `src/a.mjs`\n- **本期不做**：\n  - 不改动 `src/b.mjs`\n  - 不新增外部依赖\n'
    const errsOk = checkCoreSubstantiveness(multiOk, 'spec')
    if (errsOk.length > 0) return `合法多行缩进本期不做被误报：${JSON.stringify(errsOk)}`
    const multiStub = '## 一、背景与边界声明\n\n- **要改什么**：改造 `src/a.mjs`\n- **本期不做**：\n  - 暂无\n'
    const errsStub = checkCoreSubstantiveness(multiStub, 'spec')
    if (!errsStub.some((e) => e.code === 'DOC_STUB_PLACEHOLDER')) {
      return `占位缩进本期不做应报 DOC_STUB_PLACEHOLDER：${JSON.stringify(errsStub)}`
    }
    return true
  }])

  cases.push(['[GOC-C7] 受管区排填计量、自有技能摘要、零依赖 Node、handoff 截断与命令/署名校准', async () => {
    const toolMod = await import('../../kit/skills/lib/tool-owned.mjs')
    if (typeof toolMod.measureAgentsManagedBreakdown !== 'function') {
      return 'tool-owned.mjs 缺少 measureAgentsManagedBreakdown 导出'
    }
    const sampleAgents = [
      '<!-- project-forge: begin 意图路由 -->',
      'route-body',
      '<!-- project-forge: end 意图路由 -->',
      '<!-- project-forge: begin 项目定位 -->',
      'p'.repeat(26000),
      '<!-- project-forge: end 项目定位 -->',
    ].join('\n')
    const mb = measureAgentsBytes(sampleAgents)
    if (mb.managedOversize !== false || mb.managedBytes > 2000) {
      return `用户填充节 项目定位 不应计入 managedBytes：${JSON.stringify(mb)}`
    }

    // 自有技能描述压缩为单行 <= 120 字符
    const longDesc = '第一行很长的描述'.repeat(20) + '\n第二行补充细节'
    const skBlock = customSkillsBlock({
      layout: { customSkills: [{ name: 'my-skill', path: '.agents/skills/my-skill', description: longDesc }] },
    })
    if (skBlock.includes('\n') || skBlock.length > 220) {
      return `customSkillsBlock 应压缩为紧凑单行摘要：${JSON.stringify(skBlock)}`
    }

    // 零依赖 Node 仓省略 npm install
    const zeroDepDir = tmpProject({
      'package.json': JSON.stringify({ name: 'zero-dep-node', version: '1.0.0', scripts: { test: 'node --test' } }),
      'README.md': '# zero\n',
      'index.mjs': 'export const ok = true\n',
    })
    gitInit(zeroDepDir, { branch: 'main' })
    try {
      const facts = await survey(zeroDepDir)
      if (facts.commands?.install) {
        return `零依赖 Node 仓不应生成 install 命令，实为：${facts.commands.install}`
      }
    } finally {
      rmTree(zeroDepDir)
    }

    // handoff: clean && truncated 不吞警告 + openapi.yaml > 256KB 不截断
    const hDir = tmpProject({
      'README.md': '# handoff-test\n',
      'openapi.yaml': 'openapi: 3.0.0\n' + 'a'.repeat(270 * 1024),
    })
    gitInit(hDir, { branch: 'main' })
    try {
      const scanOpenApi = JSON.parse((await runNode('handoff.mjs', [hDir, '--scan', '--json'])).stdout)
      if (scanOpenApi.truncated !== false) {
        return `非工程大文本 openapi.yaml 不应触发 truncated：${JSON.stringify(scanOpenApi.scanCoverage)}`
      }
      mkdirSync(join(hDir, 'docs'), { recursive: true })
      writeFileSync(join(hDir, 'docs/huge-own.md'), 'x'.repeat(270 * 1024), 'utf8')
      const { scan: scanHandoff, toText: handoffToText } = await import('../handoff.mjs')
      const truncScan = scanHandoff(hDir, { streamScanMaxBytes: 260 * 1024 })
      const scanTruncTxt = handoffToText(truncScan)
      if (!/未扫全|truncated/.test(scanTruncTxt) || !scanTruncTxt.includes('docs/huge-own.md')) {
        return `clean && truncated 时文本模式吞掉了未扫全警告：${scanTruncTxt}`
      }
    } finally {
      rmTree(hDir)
    }

    // review-helpers 等价目录标志归一
    const stale = collectStaleCommandsInfo('```sh\npnpm --dir web test\n```\n', { commands: { test: 'pnpm -C web test' } })
    if (stale !== null) {
      return `pnpm -C web test 与 pnpm --dir web test 应判等价，实报缺失：${JSON.stringify(stale)}`
    }

    // review.mjs local-only 取舍豁免占位署名
    const localIdDir = tmpProject({
      'README.md': '# local-id\n',
      'AGENTS.md': '# local-id\n\n## 取舍\n\n```text\n- `git-identity`：纯本地沙箱项目暂用默认署名\n```\n',
    })
    gitInit(localIdDir, { branch: 'main' })
    gitSync(localIdDir, ['config', 'user.name', 'Your Name'])
    gitSync(localIdDir, ['config', 'user.email', 'you@example.com'])
    try {
      const rev = JSON.parse((await runNode('review.mjs', [localIdDir, '--json'])).stdout)
      const hit = (rev.findings ?? []).find((f) => f.id === 'git.identity.placeholder')
      if (hit && hit.level === 'missing') {
        return `local-only 声明 git-identity 取舍后不应报 missing：${JSON.stringify(hit)}`
      }
    } finally {
      rmTree(localIdDir)
    }

    return true
  }])

  cases.push(['[GOC-C5b] 协同评论单源关联 PR/MR 独立行与首提/同轮 HEAD 更新 artBlock 实证对等', async () => {
    const ghUrl = 'https://github.com/acme/demo/pull/259'
    const glUrl = 'https://gitlab.example/acme/demo/-/merge_requests/19'

    // 1) formatLinkedChangeLine 正反用例（PR vs MR，裸 URL 行尾零标点，全空返回空串）
    if (formatLinkedChangeLine({ prNumber: 259, prUrl: ghUrl, prRefPrefix: '#' }) !== `- **关联 PR**：${ghUrl}`) {
      return `formatLinkedChangeLine GitHub URL 输出异常：${formatLinkedChangeLine({ prNumber: 259, prUrl: ghUrl, prRefPrefix: '#' })}`
    }
    if (formatLinkedChangeLine({ prNumber: 19, prUrl: glUrl, prRefPrefix: '!' }) !== `- **关联 MR**：${glUrl}`) {
      return `formatLinkedChangeLine GitLab URL 输出异常：${formatLinkedChangeLine({ prNumber: 19, prUrl: glUrl, prRefPrefix: '!' })}`
    }
    if (formatLinkedChangeLine({ prNumber: 19, prRefPrefix: '!' }) !== '- **关联 MR**：!19') {
      return `formatLinkedChangeLine GitLab 编号输出异常`
    }
    if (formatLinkedChangeLine({ prNumber: null, prUrl: null, prRefPrefix: '#' }) !== '') {
      return 'formatLinkedChangeLine 无有效引用时应返回空串'
    }

    // 2) claim / submit(首提 + HEAD 更新 + 返工) / review / merge 双边统一关联 PR/MR 独立行且纯净分支行
    const arts = [
      { relPath: 'shots/before.png', stage: 'before', bytes: 100, sha256Prefix: '111111111111', uploaded: { providerId: 'gitlab', url: '/up/before.png', markdown: '![before.png](/up/before.png)' } },
      { relPath: 'shots/after.png', stage: 'after', bytes: 120, sha256Prefix: '222222222222', uploaded: { providerId: 'gitlab', url: '/up/after.png', markdown: '![after.png](/up/after.png)' } },
    ]

    const claimGl = buildClaimComments({
      action: 'claim', taskId: 't-mr', agent: 'impl-a', branch: 'feat/mr',
      prNumber: 19, prUrl: glUrl, prRefPrefix: '!', issues: [8],
    })
    const expectedMrLine = `- **关联 MR**：${glUrl}`
    if (claimGl.prCommentBody.includes(glUrl) || !claimGl.prCommentBody.includes('- **关联 Issue**：#8')
      || !claimGl.issueCommentBody.includes(expectedMrLine)) {
      return `buildClaimComments PR 评论应移除自指 URL 保留关联 Issue，Issue 评论应保留关联 MR 行：\nPR:\n${claimGl.prCommentBody}\nISS:\n${claimGl.issueCommentBody}`
    }

    const firstWithArts = buildSubmitComments({
      isRework: false, isHeadUpdate: false, round: 1, shortHead: 'abc1234', actorDisplay: '`impl-a`',
      branch: 'feat/demo', verifiedCmd: 'node t.mjs', prNumber: 259, prUrl: ghUrl, prRefPrefix: '#',
      linkedIssues: [262], artifacts: arts,
    })
    const firstNoArts = buildSubmitComments({
      isRework: false, isHeadUpdate: false, round: 1, shortHead: 'abc1234', actorDisplay: '`impl-a`',
      branch: 'feat/demo', verifiedCmd: 'node t.mjs', prNumber: 259, prUrl: ghUrl, prRefPrefix: '#',
      linkedIssues: [262], artifacts: [],
    })
    const headUpdWithArts = buildSubmitComments({
      isRework: false, isHeadUpdate: true, round: 1, shortHead: 'def5678', actorDisplay: '`impl-a`',
      branch: 'feat/demo', verifiedCmd: 'node t.mjs', prNumber: 19, prUrl: glUrl, prRefPrefix: '!',
      linkedIssues: [262], artifacts: arts,
    })
    const reworkGl = buildSubmitComments({
      isRework: true, round: 2, shortHead: '999aaaa', actorDisplay: '`impl-a`',
      branch: 'feat/demo', verifiedCmd: 'node t.mjs', prNumber: 19, prUrl: glUrl, prRefPrefix: '!',
      linkedIssues: [262], reworkSummary: '修完问题', artifacts: arts,
    })

    const expectedPrLine = `- **关联 PR**：${ghUrl}`
    for (const [label, body, isPrSide, expLink, selfUrl] of [
      ['first-pr', firstWithArts.prCommentBody, true, expectedPrLine, ghUrl],
      ['first-iss', firstWithArts.issueCommentBodyFor(262), false, expectedPrLine, ghUrl],
      ['head-pr', headUpdWithArts.prCommentBody, true, expectedMrLine, glUrl],
      ['head-iss', headUpdWithArts.issueCommentBodyFor(262), false, expectedMrLine, glUrl],
      ['rework-pr', reworkGl.prCommentBody, true, expectedMrLine, glUrl],
      ['rework-iss', reworkGl.issueCommentBodyFor(262), false, expectedMrLine, glUrl],
    ]) {
      if (body.includes('分支 / PR') || body.includes(`${ghUrl}）`) || body.includes(`${glUrl}）`)) {
        return `${label} 仍残留旧分支/PR 混排或 URL 后紧贴全角括号：\n${body}`
      }
      if (!body.includes('- **分支**：`feat/demo`（HEAD `')) {
        return `${label} 缺少纯净分支行：\n${body}`
      }
      if (isPrSide) {
        if (body.includes(selfUrl) || !body.includes('- **关联 Issue**：#262')) {
          return `${label} PR 评论应移除自指自身 URL 并保留关联 Issue：\n${body}`
        }
      } else if (!body.includes(expLink)) {
        return `${label} Issue 评论缺少独立关联行：\n${body}`
      }
      if (!body.includes('#### 最新实证附件与对比') || !body.includes('| 改前实证 | 改后实证 |')) {
        return `${label} 缺少最新实证附件与双列对比块：\n${body}`
      }
    }
    // 反面用例：无附件时零空段、不出现附件标题
    if (firstNoArts.prCommentBody.includes('#### 最新实证附件与对比')
      || firstNoArts.issueCommentBodyFor(262).includes('#### 最新实证附件与对比')
      || firstNoArts.prCommentBody.includes('\n\n\n')) {
      return `无附件首次提审不应输出实证附件标题或多余空行：\n${firstNoArts.prCommentBody}`
    }

    // 3) merge 与 review 双边去自指 URL（PR 评论不含自身 URL 且保留关联 Issue，Issue 评论保留单次关联 PR/MR 行）
    const mergedGh = buildMergeComments({
      prNumber: 259, prUrl: ghUrl, prRefPrefix: '#', branch: 'feat/demo', baseBranch: 'main',
      headSha: 'abc1234', mergeCommit: 'fedcba9', reviewerId: 'rev-1', linkedIssues: [262],
    })
    if (mergedGh.prCommentBody.includes('变更链接') || mergedGh.issueCommentBody.includes('变更链接')
      || mergedGh.prCommentBody.includes(ghUrl) || !mergedGh.prCommentBody.includes('- **关联 Issue**：#262')
      || !mergedGh.issueCommentBody.includes(expectedPrLine)) {
      return `buildMergeComments PR 评论应去自指 URL 保留关联 Issue，Issue 评论应保留关联 PR 独立行：\nPR:\n${mergedGh.prCommentBody}\nISS:\n${mergedGh.issueCommentBody}`
    }

    const revGl = buildReviewComments({
      round: 1, verdict: 'pass', baseSha: '1111111', headSha: '2222222',
      criteria: [{ id: 'C1', text: '条款一' }], criteriaStatusText: 'fail: 无 / pass: C1',
      faultInjectionText: '已注入并复绿', empiricalSummary: 'exit 0',
      prNum: 19, prUrl: glUrl, prRefPrefix: '!', linkedIssues: [262],
    })
    const prUrlHits = (revGl.prCommentBody.match(/https:\/\/gitlab\.example\/acme\/demo\/-\/merge_requests\/19/g) ?? []).length
    const issUrlHits = (revGl.issueCommentBody.match(/https:\/\/gitlab\.example\/acme\/demo\/-\/merge_requests\/19/g) ?? []).length
    if (revGl.prCommentBody.includes('关联变更') || revGl.issueCommentBody.includes('关联变更')
      || prUrlHits !== 0 || !revGl.prCommentBody.includes('- **关联 Issue**：#262')
      || !revGl.issueCommentBody.includes(expectedMrLine) || issUrlHits !== 1) {
      return `buildReviewComments PR 评论应零自指 URL 且输出关联 Issue，Issue 评论应单次输出关联 MR（prHits=${prUrlHits}, issHits=${issUrlHits}）：\nPR:\n${revGl.prCommentBody}\nISS:\n${revGl.issueCommentBody}`
    }

    return true
  }])
}
