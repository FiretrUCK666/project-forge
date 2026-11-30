/**
 * fixtures-write-probe-runtime.mjs —— 写操作联网探测通道静态门禁与 5 组独立并行 fake-gh 运行态双态断言。
 *
 * 静态全量扫描置首注册：保障 I115/I145 等注入命中时毫秒级触发 `--bail-on` 退出，其余 5 组运行态并行派发。
 */

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  SKILL_ROOT, gitCommitFast, gitInit, gitSync, issueTokenFor, rmTree, runAbsAsync, seedExploredFor, tmpProject,
} from './fixtures-helpers.mjs'
import { collectKitWriteProbeTargets, scanKitWriteProbeViolations } from './write-probe-audit.mjs'

function createWriteProbeSandbox() {
  const sb = tmpProject({})
  const binDir = join(sb, 'bin')
  const isoHome = join(sb, 'home')
  mkdirSync(binDir, { recursive: true })
  mkdirSync(isoHome, { recursive: true })
  const fakeGhJs = join(binDir, 'fake-gh.mjs')
  writeFileSync(fakeGhJs, [
    "import { appendFileSync } from 'node:fs'",
    'const args = process.argv.slice(2)',
    "if (process.env.FAKE_GH_LOG) appendFileSync(process.env.FAKE_GH_LOG, args.join(' ') + '\\n')",
    "const ok = process.env.FAKE_GH_AUTH === '1'",
    "if (args[0] === 'auth' && args[1] === 'status') {",
    "  if (ok) { process.stdout.write('github.com\\n  Logged in to github.com account alice (oauth_token)\\n'); process.exit(0) }",
    "  process.stderr.write('You are not logged in to any GitHub hosts.\\n'); process.exit(1)",
    '}',
    'if (!ok) process.exit(1)',
    "if (args[0] === 'issue' && args[1] === 'create') { process.stdout.write('https://github.com/acme/demo/issues/101\\n'); process.exit(0) }",
    "if (args[0] === 'issue' && args[1] === 'edit') process.exit(0)",
    "if (args[0] === 'pr' && (args[1] === 'merge' || args[1] === 'edit')) process.exit(0)",
    "if (args[0] === 'pr' && args[1] === 'view') {",
    "  process.stdout.write(JSON.stringify({ number: Number(args[2]) || 91, title: 'p', state: 'MERGED', body: '', url: 'https://github.com/acme/demo/pull/91', headRefName: 'fix/mq', baseRefName: 'main', mergedAt: '2026-11-18T00:00:00Z', author: { login: 'alice' } })); process.exit(0)",
    '}',
    "if (args[0] === 'api') {",
    "  const ep = args[1] || ''",
    "  if (ep.includes('/comments')) { process.stdout.write(JSON.stringify({ id: 1, html_url: 'https://github.com/acme/demo/issues/1#c1', body: '' })); process.exit(0) }",
    "  if (ep.includes('/check-runs')) { process.stdout.write(JSON.stringify({ total_count: 1, check_runs: [{ name: 'ci', status: 'completed', conclusion: 'success' }] })); process.exit(0) }",
    "  if (ep.includes('/status')) { process.stdout.write(JSON.stringify({ state: 'success', statuses: [] })); process.exit(0) }",
    '}',
    'process.exit(1)',
  ].join('\n'), 'utf8')
  if (process.platform === 'win32') {
    writeFileSync(join(binDir, 'gh.cmd'), `@echo off\r\n"${process.execPath}" "${fakeGhJs}" %*\r\n`, 'utf8')
  } else {
    const shPath = join(binDir, 'gh')
    writeFileSync(shPath, `#!/bin/sh\nexec "${process.execPath}" "${fakeGhJs}" "$@"\n`, 'utf8')
    chmodSync(shPath, 0o755)
  }

  const sepPath = process.platform === 'win32' ? ';' : ':'
  const childEnv = (authOk, logFile) => {
    const env = { ...process.env }
    delete env.GH_TOKEN; delete env.GITHUB_TOKEN; delete env.PF_MCP_GITHUB; delete env.MCP_GITHUB_AVAILABLE; delete env.Path
    env.PATH = `${binDir}${sepPath}${process.env.PATH ?? process.env.Path ?? ''}`
    env.PF_NO_REAL_AUTH_PROBE = '0'
    env.FAKE_GH_AUTH = authOk ? '1' : '0'
    env.FAKE_GH_LOG = logFile
    env.HOME = isoHome; env.USERPROFILE = isoHome; env.XDG_CONFIG_HOME = isoHome
    env.GIT_CONFIG_NOSYSTEM = '1'; env.GIT_CONFIG_GLOBAL = ''; env.SSH_AUTH_SOCK = ''
    return env
  }

  const dir = tmpProject({
    '.gitignore': '.worktrees/\n',
    'package.json': '{"name":"demo","version":"1.0.0","repository":"https://github.com/acme/demo.git"}\n',
    'AGENTS.md': '```yaml\nquick-test: exit 0\nfull-test: exit 0\nsmoke-verify: none\nmerge-gate: exit 0\n```\n',
    'README.md': '# demo\n',
    'src/app.mjs': 'export const v = 1\n',
  })
  gitInit(dir, { branch: 'main', name: 'alice', email: 'alice@example.com', origin: 'https://github.com/acme/demo.git' })
  gitSync(dir, ['config', 'core.autocrlf', 'false'])
  return {
    sb,
    binDir,
    dir,
    childEnv,
    cleanup() {
      rmTree(dir)
      rmTree(sb)
    },
  }
}

export function registerWriteProbeRuntimeCases(cases) {
  // 静态全量扫描置首：I115/I145 命中即刻退出，避免串行跑完 5 组 fake-gh 运行态
  cases.push(['写操作必须联网探通道：全量静态门禁、shared 导出与合成正反样本', async () => {
    const sharedMod = await import('./test-shared.mjs')
    if (typeof sharedMod.probeForWrite !== 'function') return 'shared.mjs 缺少 probeForWrite 导出'
    const { probeForWrite } = await import('../../kit/skills/lib/platform.mjs')
    if (typeof probeForWrite !== 'function') return 'platform.mjs probeForWrite 没导出'

    const realViolations = scanKitWriteProbeViolations(collectKitWriteProbeTargets(SKILL_ROOT))
    if (realViolations.length > 0) {
      return `全量扫描检出写路径未联网探测：${realViolations.map((v) => `${v.file}:${v.line}(${v.rule})`).join('; ')}`
    }
    const synOk = scanKitWriteProbeViolations([
      { file: 'kit/skills/dev-flow/scripts/ro.mjs', text: 'await probeGitHubEnv({ cwd, remoteUrls, probeNetwork: Boolean(opts.probeAuth) })\n' },
      { file: 'kit/skills/dev-flow/scripts/ro2.mjs', text: 'await probeGitHubEnv({\n  remoteUrls,\n  cwd,\n  probeNetwork: true,\n})\n' },
    ])
    if (synOk.length > 0) return `合法只读 probeGitHubEnv 被误报：${JSON.stringify(synOk)}`

    const synBadSamples = [
      ['键序倒置', 'await probeGitHubEnv({ remoteUrls, cwd })'],
      ['多行参数', 'await probeGitHubEnv({\n  remoteUrls,\n  cwd,\n})'],
      ['probeNetwork:false', 'await probeGitHubEnv({ cwd, remoteUrls, probeNetwork: false })'],
      ['写入口缺probeForWrite', 'await ghClient.createIssue({ repo, title })\nawait backend.postComment({ repo, number, body })'],
      ['仅注释出现probeForWrite', '// await probeForWrite({ cwd })\nawait backend.postComment({ repo, number, body })'],
    ]
    for (const [label, sample] of synBadSamples) {
      const hits = scanKitWriteProbeViolations([{ file: 'kit/skills/dev-flow/scripts/syn.mjs', text: sample }])
      if (hits.length === 0) return `静态扫描器漏放合成违规样本（${label}）`
    }
    return true
  }])

  cases.push(['写操作必须联网探通道：只读 inspectWorkspace 惰性与 start --create-issue 双态', async () => {
    const ctx = createWriteProbeSandbox()
    try {
      const { resolveRepoRoots } = await import('./test-shared.mjs')
      const { inspectWorkspace } = await import('../../kit/skills/dev-flow/scripts/flow-inspect.mjs')
      const roots = await resolveRepoRoots(ctx.dir)

      const logRo = join(ctx.sb, 'ro.log')
      const envKeys = ['PF_NO_REAL_AUTH_PROBE', 'GH_TOKEN', 'GITHUB_TOKEN', 'PF_MCP_GITHUB', 'MCP_GITHUB_AVAILABLE', 'FAKE_GH_LOG', 'FAKE_GH_AUTH', 'HOME', 'USERPROFILE', 'XDG_CONFIG_HOME', 'GIT_CONFIG_NOSYSTEM', 'GIT_CONFIG_GLOBAL', 'SSH_AUTH_SOCK']
      const saved = Object.fromEntries(envKeys.map((k) => [k, Object.prototype.hasOwnProperty.call(process.env, k) ? process.env[k] : undefined]))
      const savedPaths = Object.getOwnPropertyNames(process.env).filter((k) => k.toLowerCase() === 'path').map((k) => [k, process.env[k]])
      try {
        delete process.env.Path
        delete process.env.PATH
        Object.assign(process.env, ctx.childEnv(true, logRo))
        delete process.env.GH_TOKEN
        delete process.env.GITHUB_TOKEN
        if (!process.env.PATH || !process.env.PATH.includes(ctx.binDir)) {
          return `测试隔离环境丢失 PATH：PATH=${String(process.env.PATH)}`
        }
        const ro = await inspectWorkspace(ctx.dir, { roots })
        if (ro.github.trackB.tier !== 'none' || existsSync(logRo)) {
          return `只读 inspectWorkspace 破坏了惰性默认：tier=${ro.github.trackB.tier}, logged=${existsSync(logRo)}`
        }
      } finally {
        delete process.env.Path
        delete process.env.PATH
        for (const [pk, pv] of savedPaths) if (pv !== undefined) process.env[pk] = pv
        for (const k of envKeys) {
          if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]
        }
      }

      mkdirSync(join(ctx.dir, 'docs', 'todo'), { recursive: true })
      const ciTodoRel = 'docs/todo/261124-ci-create-todo.md'
      writeFileSync(join(ctx.dir, ciTodoRel), [
        '---', 'kind: todo', 'title: Real Issue', 'status: active', 'scope_files: [src/app.mjs]', '---', '',
        '# Real Issue', '',
        '## 任务范围与验证基准',
        '- **影响路径**：`src/app.mjs`',
        '- **本期不做**：不动 `README.md`',
        '## 验收标准与执行清单',
        '- [ ] C1: `src/app.mjs` 检查通过',
      ].join('\n'), 'utf8')
      gitCommitFast(ctx.dir, 'docs: add ci-create todo', { files: [ciTodoRel], name: 'alice', email: 'alice@example.com' })
      const logCiPos = join(ctx.sb, 'ci-pos.log')
      const ciPos = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['start', '--task', 'ci-pos', '--slug', 'ci-pos', '--create-issue', '--title', 'Real Issue', '--case', '3', '--todo', ciTodoRel, '--implementer', 'alice', '--allow-plan-bootstrap', '--json'], { cwd: ctx.dir, env: ctx.childEnv(true, logCiPos), windowsHide: true })
      if (ciPos.status !== 0) return `start --create-issue 正向失败(${ciPos.status})：${ciPos.stderr || ciPos.stdout}`
      const ciPosJson = JSON.parse(ciPos.stdout)
      if (ciPosJson.createdIssue?.number !== 101 || !readFileSync(logCiPos, 'utf8').includes('issue create')) {
        return `start --create-issue 未走 gh-cli 建单：${ciPos.stdout}`
      }
      const logCiNeg = join(ctx.sb, 'ci-neg.log')
      const ciNeg = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['start', '--task', 'ci-neg', '--slug', 'ci-neg', '--create-issue', '--title', 'Neg Issue', '--case', '3', '--todo', ciTodoRel, '--allow-plan-bootstrap', '--json'], { cwd: ctx.dir, env: ctx.childEnv(false, logCiNeg), windowsHide: true })
      if (ciNeg.status !== 4 || !ciNeg.stdout.includes('ACTION_REQUIRED_CREATE_ISSUE_DELEGATED')) {
        return `start --create-issue 反向未阻断为 exit 4：status=${ciNeg.status}, out=${ciNeg.stdout}, err=${ciNeg.stderr}`
      }
      return true
    } finally { ctx.cleanup() }
  }, 6000])

  cases.push(['写操作必须联网探通道：review-pack record 双写与降级双态', async () => {
    const ctx = createWriteProbeSandbox()
    try {
      const { writeTaskLedger, readTaskLedger } = await import('../../kit/skills/lib/ledger.mjs')
      await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['start', '--task', 'rec-t', '--case', '2', '--slug', 'rec-t', '--implementer', 'alice', '--no-issue', '--reason', '回归夹具测试 review-pack record 双写'], { cwd: ctx.dir })
      await seedExploredFor(ctx.dir, 'rec-t')
      const logRecPos = join(ctx.sb, 'rec-pos.log')
      await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['claim', '--task', 'rec-t', '--agent', 'alice'], { cwd: ctx.dir, env: ctx.childEnv(true, logRecPos), windowsHide: true })
      const wtPos = join(ctx.dir, '.worktrees', 'impl-rec-t')
      writeFileSync(join(wtPos, 'src/app.mjs'), 'export const v = 3\n')
      gitSync(wtPos, ['add', '-A'])
      gitCommitFast(wtPos, 'r1', { name: 'alice', email: 'alice@example.com' })
      writeTaskLedger(ctx.dir, { ...readTaskLedger(ctx.dir, 'rec-t'), prNumber: 88, linkedIssues: [77] })
      const vPos1 = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['verify', '--task', 'rec-t', '--mode', 'full'], { cwd: ctx.dir })
      if (vPos1.status !== 0) return `rec-t r1 verify 失败：status=${vPos1.status}, err=${vPos1.stderr}`
      const recPos = await runAbsAsync('kit/skills/dev-review/scripts/review-pack.mjs', [
        'record', '--task', 'rec-t', '--round', '1', '--verdict', 'pass', '--reviewer-id', 'rev-x',
        '--review-token', await issueTokenFor(ctx.dir, 'rec-t', 1), '--evidence', 'real fake-gh verified', '--json',
      ], { cwd: ctx.dir, env: ctx.childEnv(true, logRecPos), windowsHide: true })
      const recPosJson = recPos.status === 0 ? JSON.parse(recPos.stdout) : null
      if (!recPosJson?.githubSync?.synced || !readFileSync(logRecPos, 'utf8').includes('/issues/88/comments')) {
        return `review-pack record 正向未走 gh-cli 双写：status=${recPos.status}, out=${recPos.stdout}, err=${recPos.stderr}`
      }
      writeFileSync(join(wtPos, 'src/app.mjs'), 'export const v = 4\n')
      gitCommitFast(wtPos, 'r2', { files: ['src/app.mjs'], name: 'alice', email: 'alice@example.com' })
      const vPos2 = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['verify', '--task', 'rec-t', '--mode', 'full'], { cwd: ctx.dir })
      if (vPos2.status !== 0) return `rec-t r2 verify 失败：status=${vPos2.status}, err=${vPos2.stderr}`
      const logRecNeg = join(ctx.sb, 'rec-neg.log')
      const recNeg = await runAbsAsync('kit/skills/dev-review/scripts/review-pack.mjs', [
        'record', '--task', 'rec-t', '--round', '2', '--verdict', 'pass', '--reviewer-id', 'rev-y',
        '--review-token', await issueTokenFor(ctx.dir, 'rec-t', 2), '--evidence', 'real fake-gh negative', '--json',
      ], { cwd: ctx.dir, env: ctx.childEnv(false, logRecNeg), windowsHide: true })
      const recNegSync = recNeg.status === 0 ? JSON.parse(recNeg.stdout).githubSync : null
      if (recNeg.status !== 0 || recNegSync?.offlineOrNoCreds !== true || recNegSync?.tier !== 'none' || (recNegSync?.delegatedPayloads?.targets?.length ?? 0) < 2) {
        return `review-pack record 反向未安全降级：status=${recNeg.status}, out=${recNeg.stdout}`
      }
      return true
    } finally { ctx.cleanup() }
  }, 6000])

  cases.push(['写操作必须联网探通道：flow-batch merge-queue 真合并与防虚报双态', async () => {
    const ctx = createWriteProbeSandbox()
    try {
      const { writeTaskLedger, readTaskLedger } = await import('../../kit/skills/lib/ledger.mjs')
      for (const [tid, pr] of [['mq-pos', 91], ['mq-neg', 92]]) {
        await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['start', '--task', tid, '--case', '2', '--slug', tid, '--implementer', 'alice', '--no-issue', '--reason', '回归夹具测试 merge-queue'], { cwd: ctx.dir })
        await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['claim', '--task', tid, '--agent', 'alice'], { cwd: ctx.dir })
        await seedExploredFor(ctx.dir, tid)
        const wt = join(ctx.dir, '.worktrees', `impl-${tid}`)
        writeFileSync(join(wt, 'src/app.mjs'), `export const v = '${tid}'\n`)
        gitCommitFast(wt, tid, { files: ['src/app.mjs'], name: 'alice', email: 'alice@example.com' })
        await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['verify', '--task', tid, '--mode', 'full'], { cwd: ctx.dir })
        await runAbsAsync('kit/skills/dev-review/scripts/review-pack.mjs', ['record', '--task', tid, '--round', '1', '--verdict', 'pass', '--reviewer-id', 'rev-mq', '--review-token', await issueTokenFor(ctx.dir, tid, 1), '--evidence', 'mq verified'], { cwd: ctx.dir })
        writeTaskLedger(ctx.dir, { ...readTaskLedger(ctx.dir, tid), prNumber: pr })
      }
      const logMqPos = join(ctx.sb, 'mq-pos.log')
      const mqPos = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['batch', 'merge-queue', '--tasks', 'mq-pos', '--agent', 'rev-mq', '--json'], { cwd: ctx.dir, env: ctx.childEnv(true, logMqPos), windowsHide: true })
      const mqPosJson = mqPos.status === 0 ? JSON.parse(mqPos.stdout) : null
      if (!mqPosJson?.ok || mqPosJson?.processed?.[0]?.status !== 'merged' || !readFileSync(logMqPos, 'utf8').includes('pr merge 91')) {
        return `flow-batch 正向未走 gh-cli 合并：status=${mqPos.status}, out=${mqPos.stdout}, err=${mqPos.stderr}`
      }
      const logMqNeg = join(ctx.sb, 'mq-neg.log')
      const mqNeg = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['batch', 'merge-queue', '--tasks', 'mq-neg', '--agent', 'rev-mq', '--json'], { cwd: ctx.dir, env: ctx.childEnv(false, logMqNeg), windowsHide: true })
      const mqNegJson = mqNeg.stdout ? JSON.parse(mqNeg.stdout) : null
      if (mqNeg.status === 0 || mqNegJson?.ok !== false || mqNegJson?.processed?.[0]?.status === 'merged') {
        return `flow-batch 反向虚报合并成功：status=${mqNeg.status}, out=${mqNeg.stdout}`
      }
      return true
    } finally { ctx.cleanup() }
  }, 6000])

  cases.push(['写操作必须联网探通道：flow-sync 有无 PR 自动探测双态', async () => {
    const ctx = createWriteProbeSandbox()
    try {
      const { writeTaskLedger, readTaskLedger } = await import('../../kit/skills/lib/ledger.mjs')
      gitSync(ctx.dir, ['branch', 'old-base'])
      writeFileSync(join(ctx.dir, 'upstream.mjs'), 'export const up = 1\n')
      gitCommitFast(ctx.dir, 'advance main', { files: ['upstream.mjs'], name: 'alice', email: 'alice@example.com' })

      await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['start', '--task', 'sy-pr', '--case', '2', '--slug', 'sy-pr', '--base', 'old-base', '--implementer', 'alice', '--no-issue', '--reason', '回归夹具测试 flow sync'], { cwd: ctx.dir })
      const wtSy = join(ctx.dir, '.worktrees', 'impl-sy-pr')
      writeFileSync(join(wtSy, 'sy-pr.mjs'), 'export const s = 1\n')
      gitCommitFast(wtSy, 'sy-pr commit', { files: ['sy-pr.mjs'], name: 'alice', email: 'alice@example.com' })
      writeTaskLedger(ctx.dir, { ...readTaskLedger(ctx.dir, 'sy-pr'), prNumber: 95 })
      const logSy = join(ctx.sb, 'sy.log')
      const syRes = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['sync', '--task', 'sy-pr', '--onto', 'main', '--json'], { cwd: ctx.dir, env: ctx.childEnv(true, logSy), windowsHide: true })
      const syJson = syRes.status === 0 ? JSON.parse(syRes.stdout) : null
      if (!syJson?.prBaseUpdate?.ok || !readFileSync(logSy, 'utf8').includes('pr edit 95')) {
        return `flow-sync 有 prNumber 时未自动触发 probeForWrite：status=${syRes.status}, out=${syRes.stdout}, err=${syRes.stderr}`
      }
      await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['start', '--task', 'sy-par', '--case', '2', '--slug', 'sy-par', '--base', 'old-base', '--implementer', 'alice', '--no-issue', '--reason', '回归夹具测试 flow sync'], { cwd: ctx.dir })
      writeTaskLedger(ctx.dir, { ...readTaskLedger(ctx.dir, 'sy-par'), parentBranch: 'main', parentPrNumber: 94 })
      const logSyPar = join(ctx.sb, 'sy-par.log')
      const syParRes = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['sync', '--task', 'sy-par', '--json'], { cwd: ctx.dir, env: ctx.childEnv(true, logSyPar), windowsHide: true })
      if (syParRes.status !== 0 || !readFileSync(logSyPar, 'utf8').includes('pr view 94')) {
        return `flow-sync 有 parentPrNumber 时未自动触发 probeForWrite：status=${syParRes.status}, log=${existsSync(logSyPar) ? readFileSync(logSyPar, 'utf8') : 'none'}`
      }
      await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['start', '--task', 'sy-none', '--case', '2', '--slug', 'sy-none', '--base', 'old-base', '--implementer', 'alice', '--no-issue', '--reason', '回归夹具测试 flow sync'], { cwd: ctx.dir })
      const logSyNone = join(ctx.sb, 'sy-none.log')
      const syNoneRes = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['sync', '--task', 'sy-none', '--onto', 'main', '--json'], { cwd: ctx.dir, env: ctx.childEnv(true, logSyNone), windowsHide: true })
      if (syNoneRes.status !== 0 || existsSync(logSyNone)) {
        return `flow-sync 无 PR/父 PR 且无 --probe-auth 时不应探测网络：status=${syNoneRes.status}, logged=${existsSync(logSyNone)}`
      }
      return true
    } finally { ctx.cleanup() }
  }, 6000])

  cases.push(['写操作必须联网探通道：govern-audit issues 建单与 runtimeOpts 透传双态', async () => {
    const ctx = createWriteProbeSandbox()
    try {
      const { runCli: runGovernCli } = await import('../../kit/skills/dev-govern/scripts/govern-audit.mjs')
      writeFileSync(join(ctx.dir, 'src/leak.mjs'), `const tok = '${'ghp_' + 'x'.repeat(36)}'\n`)
      gitCommitFast(ctx.dir, 'add finding', { files: ['src/leak.mjs'], name: 'alice', email: 'alice@example.com' })
      const logGovPos = join(ctx.sb, 'gov-pos.log')
      const govPos = await runAbsAsync('kit/skills/dev-govern/scripts/govern-audit.mjs', ['issues', ctx.dir, '--apply-issues', '--json'], { cwd: ctx.dir, env: ctx.childEnv(true, logGovPos), windowsHide: true })
      const govPosJson = govPos.status === 0 ? JSON.parse(govPos.stdout) : null
      if (!govPosJson?.applyResult?.applied?.length || !readFileSync(logGovPos, 'utf8').includes('issue create')) {
        return `govern-audit issues 正向未走 gh-cli 建单：status=${govPos.status}, out=${govPos.stdout}, err=${govPos.stderr}`
      }
      const logGovNeg = join(ctx.sb, 'gov-neg.log')
      const govNeg = await runAbsAsync('kit/skills/dev-govern/scripts/govern-audit.mjs', ['issues', ctx.dir, '--apply-issues', '--json'], { cwd: ctx.dir, env: ctx.childEnv(false, logGovNeg), windowsHide: true })
      if (govNeg.status === 0 || !/gh.*CLI|GitHub token/i.test(govNeg.stderr)) {
        return `govern-audit issues 反向未返回 gh CLI / GitHub token 错误：status=${govNeg.status}, err=${govNeg.stderr}`
      }
      let forwarded = false
      const origOut = process.stdout.write.bind(process.stdout)
      process.stdout.write = () => true
      let rtCode = 1
      try {
        rtCode = await runGovernCli(['issues', ctx.dir, '--apply-issues', '--json'], {
          _ghProbe: { env: { providerId: 'github', trackB: { tier: 'gh-cli' } }, client: { tier: 'gh-cli', createIssue: async () => { forwarded = true; return { ok: true, number: 1, url: 'u' } } } },
        })
      } finally {
        process.stdout.write = origOut
      }
      if (rtCode !== 0 || !forwarded) return `govern-audit main/runCli 未透传 runtimeOpts._ghProbe：code=${rtCode}, forwarded=${forwarded}`
      return true
    } finally { ctx.cleanup() }
  }, 5000])
}
