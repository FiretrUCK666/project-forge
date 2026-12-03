/**
 * fixtures-thin-runtime-safety.mjs —— 薄运行时单源命令渲染、.env* 仅元数据治理扫描、
 * 门禁自描述提示与运行时缓存隔离正反双向行为断言。
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { equip } from '../equip.mjs'
import { hasIntentRoutingEntry } from '../lib/agents-sections.mjs'
import { reviewProject } from '../review.mjs'
import { auditFilesStreaming, auditSecurity, readTextStrictInfo, walkFiles } from '../../kit/skills/dev-govern/scripts/govern-checks.mjs'
import {
  formatSkillCliCommand, isThinRuntimeRepo, rewriteSkillCliCommandsDeep, rewriteSkillCliCommandsInText,
  withThinRuntimeStdioRewrite,
} from '../../kit/skills/lib/runtime-cmd.mjs'
import { SKILL_ROOT, gitCommitFast, gitInit, gitSync, rmTree, runAbsAsync, runNode, tmpProject, trackTempDir } from './fixtures-helpers.mjs'

const VENDORED_SCRIPT_LEAK_RE = /\.agents\/skills\/dev-[a-z-]+\/scripts\/[a-z-]+\.mjs/g

function fillGeneratedAgents(agentsPath) {
  const filled = readFileSync(agentsPath, 'utf8')
    .replace(/<!--\s*project-forge:\s*fill\b[^>]*-->/g, 'Thin-runtime safety fixture repository.')
    .replace(/^(\s*(?:quick-test|full-test|smoke-verify|merge-gate|arch-rules|high-risk|do-not-edit)\s*:\s*)<[^>]+>\s*$/gm, '$1none')
  writeFileSync(agentsPath, filled, 'utf8')
}

export function registerThinRuntimeSafetyCases(cases) {
  // 1. thin-runtime vs vendored CLI 单源命令渲染（全入口 + worktree 槽位 + 未提交 .agents worktree 回溯正反双向）
  cases.push(['[ThinRuntime-1] thin-runtime 全入口及 worktree 零 vendored 路径泄漏且 pf-run 可执行；vendored 仓与无本地 .agents worktree 双向对齐', async () => {
    const rtCache = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-tr1-rt-')))
    const bkDir = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-tr1-bk-')))
    const baseFiles = {
      'package.json': JSON.stringify({ name: 'tr1-demo', version: '1.0.0', scripts: { test: 'node src/app.mjs' } }, null, 2),
      '.gitignore': '.worktrees/\n',
      'README.md': '# tr1-demo\n\nThin-runtime CLI command rendering fixture.\n',
      'src/app.mjs': 'export const run = () => 42\n',
      'docs/TDD.md': '# TDD\n\n## Architecture\n\n入口 `src/app.mjs`。\n\n## Constraints\n\n保持零第三方依赖。\n',
      'docs/specs/2026-01-01-bad-spec.md': [
        '---',
        'type: spec',
        'status: draft',
        'task_id: tr-bad-spec',
        'scope_files:',
        '  - src/app.mjs',
        '---',
        '# Bad Spec',
        '',
        '## 目标',
        '',
        '引用不存在的路径 `src/missing-file.mjs`。',
        '',
      ].join('\n'),
    }
    const thinDir = tmpProject(baseFiles)
    const vendDir = tmpProject(baseFiles)
    const env = {
      ...process.env,
      PF_RUNTIME_CACHE_DIR: rtCache,
      PF_BACKUP_DIR: bkDir,
      PF_NO_REAL_AUTH_PROBE: '1',
      PF_RUNTIME_DIR: '',
    }
    try {
      gitInit(thinDir, { branch: 'main' })
      gitInit(vendDir, { branch: 'main' })

      // 正面：thin-runtime 装配（先不提交 .agents/skills/，验证不含本地 .agents 的 worktree 回溯主仓根）
      const eqThin = equip(thinDir, { noBackup: true, env })
      if (eqThin.mode !== 'thin-runtime') return `预期 thin-runtime 模式，实际：${eqThin.mode}`
      if (!isThinRuntimeRepo(thinDir) || !isThinRuntimeRepo(join(thinDir, 'src'))) {
        return 'isThinRuntimeRepo 未识别 thin-runtime 根仓或其子目录'
      }

      const uncommittedWtThin = join(thinDir, '.worktrees', 'probe-uncommitted-thin')
      gitSync(thinDir, ['worktree', 'add', '-b', 'feat/probe-thin', uncommittedWtThin, 'HEAD'])
      if (existsSync(join(uncommittedWtThin, '.agents', 'skills'))) {
        return '测试前置条件异常：uncommittedWtThin 不应包含本地 .agents/skills'
      }
      if (!isThinRuntimeRepo(uncommittedWtThin) || !isThinRuntimeRepo(join(uncommittedWtThin, 'src'))) {
        return 'MF-3 失败：不含本地 .agents/skills 的 thin-runtime worktree 未回溯主仓根识别为 true'
      }
      gitSync(thinDir, ['worktree', 'remove', '--force', uncommittedWtThin])

      const vtStub = readFileSync(join(thinDir, '.agents/skills/dev-verify-tools/SKILL.md'), 'utf8')
      if (!vtStub.includes('.git/project-forge-flow/visuals/architecture-map.html') || !vtStub.includes('禁止')) {
        return `dev-verify-tools 薄桩缺少架构图仓外输出红线：\n${vtStub}`
      }
      for (const skill of ['dev-explore', 'dev-plan', 'dev-flow', 'dev-edit', 'dev-review', 'dev-verify-tools', 'dev-govern', 'dev-iterate']) {
        const md = readFileSync(join(SKILL_ROOT, 'kit/skills', skill, 'SKILL.md'), 'utf8')
        if (!md.includes('pf-run.mjs')) return `kit/skills/${skill}/SKILL.md 缺少薄运行时 pf-run.mjs 说明`
      }

      const caThin = await runNode('compose-agents.mjs', [thinDir, '--no-backup'], { env })
      if (caThin.status !== 0) return `thinDir compose-agents 失败：${caThin.stderr}`
      fillGeneratedAgents(join(thinDir, 'AGENTS.md'))
      gitCommitFast(thinDir, 'chore: equip thin-runtime')

      const pfRun = join(thinDir, '.agents/skills/pf-run.mjs')
      const runPf = (args, cwd = thinDir) => spawnSync(process.execPath, [pfRun, ...args], {
        cwd, env, encoding: 'utf8', windowsHide: true,
      })

      const st = runPf(['flow', 'start', '--task', 'tr-task', '--case', '2', '--no-issue', '--reason', 'local fixture test for pf-run orient exit=0', '--agent', 'impl-tr', '--json'])
      if (st.status !== 0) return `thin-runtime flow start 失败：exit=${st.status} err=${st.stderr}`
      const wtSlot = join(thinDir, '.worktrees', 'impl-tr-task')
      if (!existsSync(wtSlot)) return `预期实施 worktree 槽位存在：${wtSlot}`
      writeFileSync(join(wtSlot, 'src/app.mjs'), 'export const run = () => 43\n', 'utf8')

      const thinChecks = [
        { args: ['flow', 'next', '--json'], cwd: thinDir, expectOk: true, expectPf: true },
        { args: ['plan', '--help'], cwd: thinDir, expectOk: true, expectPf: true },
        { args: ['plan', 'triage', '--summary', 'add billing module', '--json'], cwd: thinDir, expectOk: true, expectPf: true },
        { args: ['plan', 'init', '--type', 'todo', '--slug', 'tr-todo', '--task', 'tr-todo', '--title', 'Thin Runtime Todo', '--agent', 'planner-tr', '--json'], cwd: thinDir, expectOk: true, expectPf: true },
        { args: ['plan', 'audit', '--file', 'docs/specs/2026-01-01-bad-spec.md', '--json'], cwd: thinDir, expectOk: false, expectPf: true },
        { args: ['flow', 'orient', '--task', 'tr-task', '--role', 'implementer', '--json'], cwd: thinDir, expectOk: true, expectPf: true },
        { args: ['flow', 'next', '--task', 'tr-task', '--json'], cwd: thinDir, expectOk: true, expectPf: true },
        { args: ['explore', '--json'], cwd: thinDir, expectOk: true, expectPf: true },
        { args: ['locate', '--query', 'app', '--json'], cwd: thinDir, expectOk: true, expectPf: true },
        { args: ['guard', '--stage', 'pre-write', '--file', 'src/app.mjs', '--json'], cwd: thinDir, expectOk: false, expectPf: true },
        { args: ['govern', 'plan', '--json'], cwd: thinDir, expectOk: true, expectPf: true },
        { args: ['govern', 'reconcile', '--json'], cwd: thinDir, expectOk: true, expectPf: true },
        { args: ['iterate', 'cycle', '--json'], cwd: thinDir, expectOk: true, expectPf: true },
        { args: ['review', '--local', '--json'], cwd: wtSlot, expectOk: true, expectPf: true },
        { args: ['review', '--local', '--include-diff', '--json'], cwd: wtSlot, expectOk: false, expectPf: true },
        { args: ['review', 'check-empirical', '--local', '--cmd', 'node src/app.mjs', '--e2e-evidence', 'Executed node src/app.mjs in thin-runtime worktree with exit=0', '--json'], cwd: wtSlot, expectOk: true, expectPf: false },
        { args: ['review', '--local', '--include-diff', '--json'], cwd: wtSlot, expectOk: true, expectPf: true },
      ]

      let orientJson = null
      for (const item of thinChecks) {
        const r = runPf(item.args, item.cwd)
        if (item.expectOk && r.status !== 0) {
          return `thin-runtime pf-run ${item.args.join(' ')} 失败：exit=${r.status} err=${r.stderr}`
        }
        const combined = `${r.stdout ?? ''}\n${r.stderr ?? ''}`
        const leaks = combined.match(VENDORED_SCRIPT_LEAK_RE) ?? []
        if (leaks.length > 0) {
          return `thin-runtime pf-run ${item.args.join(' ')} 仍泄漏 vendored 路径（${leaks.length} 处）：${leaks.slice(0, 3).join(', ')}`
        }
        if (item.expectPf && !combined.includes('pf-run.mjs')) {
          return `thin-runtime pf-run ${item.args.join(' ')} 未渲染 pf-run.mjs 命令：\n${combined.slice(0, 400)}`
        }
        if (item.args[0] === 'flow' && item.args[1] === 'orient') {
          orientJson = JSON.parse(r.stdout)
        }
      }

      // 验证 rewriteSkillCliCommandsDeep 跳过 diffText 原始差异正文且深度重写嵌套命令
      const deepInput = {
        next: 'node ".agents/skills/dev-review/scripts/review-pack.mjs" --local',
        nested: [{ cmd: 'node .agents/skills/dev-iterate/scripts/iterate.mjs plan --json' }],
        diffText: '+node ".agents/skills/dev-flow/scripts/flow.mjs" next\n',
      }
      const deepOut = rewriteSkillCliCommandsDeep(deepInput, thinDir)
      if (!deepOut.next.includes('pf-run.mjs" review --local') || !deepOut.nested[0].cmd.includes('pf-run.mjs" iterate plan --json')) {
        return `rewriteSkillCliCommandsDeep 未深度重写嵌套命令：${JSON.stringify(deepOut)}`
      }
      if (deepOut.diffText !== deepInput.diffText) {
        return `rewriteSkillCliCommandsDeep 不应改写 diffText 原始代码差异：${deepOut.diffText}`
      }

      // 实跑一条渲染出的 pf-run.mjs 命令（验证直接可执行）
      const renderedLocate = formatSkillCliCommand(thinDir, 'locate', '--query app --json')
      if (!renderedLocate.startsWith('node ".agents/skills/pf-run.mjs" locate ')) {
        return `formatSkillCliCommand(thinDir, 'locate') 渲染异常：${renderedLocate}`
      }
      const execLocate = runPf(['locate', '--query', 'app', '--json'])
      const locateParsed = execLocate.status === 0 ? JSON.parse(execLocate.stdout) : null
      if (execLocate.status !== 0 || !locateParsed || typeof locateParsed !== 'object') {
        return `渲染出的 pf-run locate 命令执行失败：exit=${execLocate.status} err=${execLocate.stderr}`
      }
      const briefCmd = orientJson?.reanchor?.command ?? orientJson?.nextSteps?.[0] ?? ''
      if (briefCmd && VENDORED_SCRIPT_LEAK_RE.test(briefCmd)) {
        return `orientJson 含 vendored 泄漏：${briefCmd}`
      }

      // 验证 withThinRuntimeStdioRewrite 嵌套调用不会二次包装 process.stdout.write 且 finally 干净恢复原写句柄
      const realOutWrite = process.stdout.write
      const realErrWrite = process.stderr.write
      let outerOutWrite = null
      let innerOutWrite = null
      let outerErrWrite = null
      let innerErrWrite = null
      await withThinRuntimeStdioRewrite(thinDir, async () => {
        outerOutWrite = process.stdout.write
        outerErrWrite = process.stderr.write
        await withThinRuntimeStdioRewrite(thinDir, async () => {
          innerOutWrite = process.stdout.write
          innerErrWrite = process.stderr.write
        })
      })
      if (outerOutWrite === realOutWrite || outerErrWrite === realErrWrite) {
        return 'withThinRuntimeStdioRewrite 未在 thin-runtime 仓包装 stdout/stderr write'
      }
      if (innerOutWrite !== outerOutWrite || innerErrWrite !== outerErrWrite) {
        return 'withThinRuntimeStdioRewrite 嵌套调用发生二次包装'
      }
      if (process.stdout.write !== realOutWrite || process.stderr.write !== realErrWrite) {
        return 'withThinRuntimeStdioRewrite finally 未干净恢复原 stdout/stderr write 句柄'
      }
      const capturedOut = []
      const mockOutWrite = (chunk) => { capturedOut.push(String(chunk)); return true }
      process.stdout.write = mockOutWrite
      try {
        await withThinRuntimeStdioRewrite(thinDir, async () => {
          await withThinRuntimeStdioRewrite(thinDir, async () => {
            process.stdout.write('node ".agents/skills/dev-flow/scripts/flow.mjs" next\n')
          })
        })
      } finally {
        const restoredOk = process.stdout.write === mockOutWrite
        process.stdout.write = realOutWrite
        if (!restoredOk) {
          return 'withThinRuntimeStdioRewrite finally 未恢复自定义 mock write 句柄'
        }
      }
      if (capturedOut.length !== 1 || !capturedOut[0].includes('pf-run.mjs" flow next') || capturedOut[0].includes('dev-flow/scripts/flow.mjs')) {
        return `withThinRuntimeStdioRewrite 嵌套重写异常：${JSON.stringify(capturedOut)}`
      }

      // 反面：vendored 仓保持原 `.agents/skills/dev-*/scripts/*.mjs` 路径，且无本地 .agents worktree 返回 false
      const eqVend = equip(vendDir, { vendor: true, noBackup: true, env })
      if (eqVend.mode !== 'vendored') return `预期 vendored 模式，实际：${eqVend.mode}`
      if (isThinRuntimeRepo(vendDir)) return 'vendored 仓被误判为 thin-runtime'

      const uncommittedWtVend = join(vendDir, '.worktrees', 'probe-uncommitted-vend')
      gitSync(vendDir, ['worktree', 'add', '-b', 'feat/probe-vend', uncommittedWtVend, 'HEAD'])
      if (existsSync(join(uncommittedWtVend, '.agents', 'skills'))) {
        return '测试前置条件异常：uncommittedWtVend 不应包含本地 .agents/skills'
      }
      if (isThinRuntimeRepo(uncommittedWtVend) || isThinRuntimeRepo(join(uncommittedWtVend, 'src'))) {
        return 'MF-3 反面失败：vendored 主仓的无本地 .agents worktree 竟返回 true'
      }
      gitSync(vendDir, ['worktree', 'remove', '--force', uncommittedWtVend])

      const vendCmd = formatSkillCliCommand(vendDir, 'plan', 'triage --json')
      if (vendCmd !== 'node ".agents/skills/dev-plan/scripts/doc-plan.mjs" triage --json') {
        return `vendored 仓命令被错误改写：${vendCmd}`
      }
      if (rewriteSkillCliCommandsInText(vendCmd, vendDir) !== vendCmd) {
        return 'vendored 仓 rewriteSkillCliCommandsInText 未原样透传'
      }
      if (rewriteSkillCliCommandsDeep(deepInput, vendDir) !== deepInput) {
        return 'vendored 仓 rewriteSkillCliCommandsDeep 未零开销原样返回同一对象引用'
      }

      const vendPlanHelp = spawnSync(process.execPath, [join(vendDir, '.agents/skills/dev-plan/scripts/doc-plan.mjs'), '--help'], {
        cwd: vendDir, env, encoding: 'utf8', windowsHide: true,
      })
      if (vendPlanHelp.status !== 0 || !vendPlanHelp.stdout.includes('.agents/skills/dev-plan/scripts/doc-plan.mjs') || vendPlanHelp.stdout.includes('pf-run.mjs')) {
        return `vendored doc-plan --help 偏离原脚本路径：\n${vendPlanHelp.stdout.slice(0, 300)}`
      }
      const vendNext = spawnSync(process.execPath, [join(vendDir, '.agents/skills/dev-flow/scripts/flow.mjs'), 'next', '--json'], {
        cwd: vendDir, env, encoding: 'utf8', windowsHide: true,
      })
      if (vendNext.status !== 0 || !vendNext.stdout.includes('.agents/skills/dev-flow/scripts/flow.mjs') || vendNext.stdout.includes('pf-run.mjs')) {
        return `vendored flow next --json 偏离原脚本路径：\n${vendNext.stdout.slice(0, 400)}`
      }
      return true
    } finally {
      rmTree(thinDir)
      rmTree(vendDir)
      rmTree(rtCache)
      rmTree(bkDir)
    }
  }])

  // 2. dev-govern 对 .env* 仅元数据扫描（整链 CLI + node --import fs spy hook 0 次读正文）vs 普通代码文件仍检出内容密钥
  cases.push(['[ThinRuntime-2] dev-govern 全链路 CLI 对 .env/.env.local/.env.toml/.env.js/tests/.env.test.js/docs/.env.md 零 openSync/readFileSync 且普通 .mjs 硬编码密钥仍检出', async () => {
    const fakeToken = `${'ghp'}_${'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'}`
    const dir = tmpProject({
      'README.md': '# env-meta-test\n',
      '.env': `ROOT_TOKEN=${fakeToken}\n`,
      '.env.local': `API_TOKEN=${fakeToken}\n`,
      'crates/collab/.env.toml': `github_token = "${fakeToken}"\nlocal_home = "/Users/alice/private"\n`,
      '.env.js': `export const ENV_SECRET = '${fakeToken}'\n`,
      'tests/.env.test.js': `export const TEST_ENV_SECRET = '${fakeToken}'\n`,
      'docs/.env.md': `# Env Docs\n\nTOKEN=${fakeToken}\n`,
      '.env.example': 'API_TOKEN=replace-me\n',
      'src/leaked.mjs': `export const TOKEN = '${fakeToken}'\n`,
      'src/clean.mjs': 'export const ok = true\n',
    })
    const spyDir = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-env-spy-')))
    const spyLog = join(spyDir, 'fs-reads.log')
    const spyHookPath = join(spyDir, 'fs-spy-hook.mjs')
    writeFileSync(spyHookPath, [
      "import fs from 'node:fs'",
      "import { syncBuiltinESMExports } from 'node:module'",
      'const logPath = process.env.PF_FS_SPY_LOG',
      'const origOpenSync = fs.openSync.bind(fs)',
      'const origWriteSync = fs.writeSync.bind(fs)',
      'const origCloseSync = fs.closeSync.bind(fs)',
      'const origReadFileSync = fs.readFileSync.bind(fs)',
      'const origPromisesOpen = fs.promises.open.bind(fs.promises)',
      'const origPromisesReadFile = fs.promises.readFile.bind(fs.promises)',
      "const logFd = logPath ? origOpenSync(logPath, 'a') : -1",
      "if (logFd >= 0) process.once('exit', () => { try { origCloseSync(logFd) } catch {} })",
      'let recording = false',
      'const record = (op, target) => {',
      "  if (logFd < 0 || recording || typeof target !== 'string') return",
      '  recording = true',
      '  try {',
      "    origWriteSync(logFd, `${op}\\t${target.replace(/\\\\/g, '/')}\\n`, null, 'utf8')",
      '  } catch {',
      '  } finally {',
      '    recording = false',
      '  }',
      '}',
      'fs.openSync = function patchedOpenSync(p, ...rest) { record("openSync", typeof p === "string" ? p : String(p?.pathname ?? "")); return origOpenSync(p, ...rest) }',
      'fs.readFileSync = function patchedReadFileSync(p, ...rest) { record("readFileSync", typeof p === "string" ? p : String(p?.pathname ?? "")); return origReadFileSync(p, ...rest) }',
      'fs.promises.open = function patchedPromisesOpen(p, ...rest) { record("promises.open", typeof p === "string" ? p : String(p?.pathname ?? "")); return origPromisesOpen(p, ...rest) }',
      'fs.promises.readFile = function patchedPromisesReadFile(p, ...rest) { record("promises.readFile", typeof p === "string" ? p : String(p?.pathname ?? "")); return origPromisesReadFile(p, ...rest) }',
      'syncBuiltinESMExports()',
      '',
    ].join('\n'), 'utf8')
    try {
      gitInit(dir, { branch: 'main' })

      // 0) 快回归断言：fs-spy-hook 探测普通单文件只生成正常非放大日志行（无递归写放大）
      const singleProbeLog = join(spyDir, 'fs-single-probe.log')
      const singleProbe = spawnSync(
        process.execPath,
        [
          '--import', pathToFileURL(spyHookPath).href,
          '--input-type=module',
          '-e',
          "import fs from 'node:fs'; fs.readFileSync(process.argv[1], 'utf8'); const fd = fs.openSync(process.argv[1], 'r'); fs.closeSync(fd);",
          join(dir, 'src/clean.mjs'),
        ],
        {
          cwd: dir,
          env: { ...process.env, PF_FS_SPY_LOG: singleProbeLog },
          encoding: 'utf8',
          windowsHide: true,
          timeout: 15000,
        },
      )
      if (singleProbe.status !== 0) {
        return `fs-spy-hook 单文件探针失败：exit=${singleProbe.status} err=${singleProbe.error?.message || singleProbe.stderr}`
      }
      const singleProbeLines = (existsSync(singleProbeLog) ? readFileSync(singleProbeLog, 'utf8') : '').split('\n').filter(Boolean)
      const cleanProbeHits = singleProbeLines.filter((line) => (line.split('\t')[1] ?? '').endsWith('/src/clean.mjs'))
      if (singleProbeLines.length < 2 || singleProbeLines.length > 6 || cleanProbeHits.length < 2 || singleProbeLines.some((line) => line.includes('fs-single-probe.log'))) {
        return `fs-spy-hook 存在异常日志放大或漏记（共 ${singleProbeLines.length} 行）：\n${singleProbeLines.slice(0, 10).join('\n')}`
      }

      // 1) 进程内 spy：精确断言 readInfo 对非样例 .env* 的正文读取次数为 0，对 src/leaked.mjs >= 1
      const readPaths = []
      const spyReadInfo = (abs, opts) => {
        readPaths.push(String(abs).replace(/\\/g, '/'))
        return readTextStrictInfo(abs, opts)
      }
      const files = walkFiles(dir)
      const trackedSet = new Set(files.map((f) => f.rel))
      const secFindings = []
      auditSecurity(files, trackedSet, secFindings, { readInfo: spyReadInfo })
      const streamFindings = []
      await auditFilesStreaming({
        workRoot: dir,
        mainRoot: dir,
        isGit: true,
        files,
        categories: ['security', 'deadcode', 'perf', 'hygiene'],
        trackedSet,
        defaultBranch: 'main',
        devProfile: { doNotEdit: [] },
        findings: streamFindings,
        opts: { readInfo: spyReadInfo },
      })
      const forbiddenEnvPathRe = /\/\.env(?:\.(?!example$)[^/]+)?$/
      const envReads = readPaths.filter((p) => forbiddenEnvPathRe.test(p))
      if (envReads.length > 0) {
        return `govern-checks 违规读取了 .env* 正文（${envReads.length} 次）：${envReads.join(', ')}`
      }
      if (!readPaths.some((p) => p.endsWith('/src/leaked.mjs'))) {
        return '反面断言失败：spy 未观察到对普通源码 src/leaked.mjs 的正文读取'
      }
      for (const [rel, expectedSeverity] of [
        ['.env', 'critical'],
        ['.env.local', 'critical'],
        ['crates/collab/.env.toml', 'critical'],
        ['.env.js', 'critical'],
        ['tests/.env.test.js', 'info'],
        ['docs/.env.md', 'critical'],
      ]) {
        const hit = secFindings.find((f) => f.id === `sec.secret-file.${rel}`)
        if (!hit || hit.severity !== expectedSeverity || !String(hit.detail ?? '').includes('not read')) {
          return `未按元数据模式检出 ${rel}：${JSON.stringify(hit)}`
        }
      }
      if (secFindings.some((f) => f.id === 'sec.secret-file..env.example')) {
        return '安全样例 .env.example 被误报为凭据文件'
      }
      if (secFindings.some((f) => /^sec\.token\.(?:\.env|crates\/collab\/\.env\.toml|tests\/\.env\.test\.js|docs\/\.env\.md)/.test(f.id))) {
        return `不应对 .env* 触发正文级 token 扫描：${JSON.stringify(secFindings)}`
      }
      if (streamFindings.some((f) => f.category === 'hygiene' && forbiddenEnvPathRe.test(`/${String(f.file ?? '')}`))) {
        return `不应对 .env* 触发 hygiene 正文扫描：${JSON.stringify(streamFindings.filter((f) => f.category === 'hygiene'))}`
      }
      if (!secFindings.some((f) => f.id.startsWith('sec.token.src/leaked.mjs:'))) {
        return `反面断言失败：普通源码 src/leaked.mjs 硬编码密钥未被检出：${JSON.stringify(secFindings)}`
      }

      // 2) 整链 CLI 实跑 + node --import fs spy hook：覆盖 static-analyzer / git.mjs / git-status-fast.mjs / govern-tests.mjs / govern-docs.mjs / govern-audit.mjs 全链路
      const govScript = join(SKILL_ROOT, 'kit/skills/dev-govern/scripts/govern-audit.mjs')
      const cli = spawnSync(
        process.execPath,
        ['--import', pathToFileURL(spyHookPath).href, govScript, 'audit', dir, '--json'],
        {
          cwd: dir,
          env: { ...process.env, PF_FS_SPY_LOG: spyLog, PF_NO_REAL_AUTH_PROBE: '1' },
          encoding: 'utf8',
          windowsHide: true,
          timeout: 30000,
        },
      )
      if (cli.status !== 0 && cli.status !== 1) {
        return `govern-audit 全链路 CLI 异常退出：exit=${cli.status} err=${cli.error?.message || cli.stderr}`
      }
      const rawLog = existsSync(spyLog) ? readFileSync(spyLog, 'utf8') : ''
      const logLines = rawLog.split('\n').filter(Boolean)
      const spyEnvHits = logLines.filter((line) => forbiddenEnvPathRe.test(line.split('\t')[1] ?? ''))
      if (spyEnvHits.length > 0) {
        return `MF-1 失败：govern-audit 主链路仍对 .env* 调用了 openSync/readFileSync（${spyEnvHits.length} 次）：\n${spyEnvHits.slice(0, 6).join('\n')}`
      }
      if (!logLines.some((line) => (line.split('\t')[1] ?? '').endsWith('/src/leaked.mjs'))) {
        return `fs spy hook 未截获 src/leaked.mjs 读取（日志共 ${logLines.length} 条），请核查 ESM hook 生效性`
      }
      const report = JSON.parse(cli.stdout)
      const allFindings = [...(report.security ?? []), ...(report.hygiene ?? []), ...(report.findings ?? [])]
      for (const rel of ['.env', '.env.local', 'crates/collab/.env.toml', '.env.js', 'tests/.env.test.js', 'docs/.env.md']) {
        if (!allFindings.some((f) => f.id === `sec.secret-file.${rel}`)) {
          return `govern-audit CLI 缺少 ${rel} 元数据发现：${cli.stdout.slice(0, 500)}`
        }
      }
      if (!allFindings.some((f) => f.id.startsWith('sec.token.src/leaked.mjs:'))) {
        return `govern-audit CLI 漏报 src/leaked.mjs 内容级密钥：${cli.stdout.slice(0, 500)}`
      }

      // 3) 变更态（--changed）下修改 .env.js、tests/.env.test.js、docs/.env.md 与 src/leaked.mjs，再次以 fs spy hook 实证 0 次读 .env*
      writeFileSync(join(dir, '.env.js'), `export const ENV_SECRET = '${fakeToken}_changed'\n`, 'utf8')
      writeFileSync(join(dir, 'tests/.env.test.js'), `export const TEST_ENV_SECRET = '${fakeToken}_changed'\n`, 'utf8')
      writeFileSync(join(dir, 'docs/.env.md'), `# Env Docs\n\nTOKEN=${fakeToken}_changed\n`, 'utf8')
      writeFileSync(join(dir, 'src/leaked.mjs'), `export const TOKEN = '${fakeToken}'\nexport const v = 2\n`, 'utf8')
      const spyLogDirty = join(spyDir, 'fs-reads-dirty.log')
      const cliDirty = spawnSync(
        process.execPath,
        ['--import', pathToFileURL(spyHookPath).href, govScript, 'audit', dir, '--changed', '--json'],
        {
          cwd: dir,
          env: { ...process.env, PF_FS_SPY_LOG: spyLogDirty, PF_NO_REAL_AUTH_PROBE: '1' },
          encoding: 'utf8',
          windowsHide: true,
          timeout: 30000,
        },
      )
      if (cliDirty.status !== 0 && cliDirty.status !== 1) {
        return `govern-audit --changed CLI 异常退出：exit=${cliDirty.status} err=${cliDirty.error?.message || cliDirty.stderr}`
      }
      const dirtyLines = (existsSync(spyLogDirty) ? readFileSync(spyLogDirty, 'utf8') : '').split('\n').filter(Boolean)
      const dirtyEnvHits = dirtyLines.filter((line) => forbiddenEnvPathRe.test(line.split('\t')[1] ?? ''))
      if (dirtyEnvHits.length > 0) {
        return `MF-1 失败：govern-audit --changed 违规读取 .env* 正文（${dirtyEnvHits.length} 次）：\n${dirtyEnvHits.slice(0, 6).join('\n')}`
      }
      const govSkill = readFileSync(join(SKILL_ROOT, 'kit/skills/dev-govern/SKILL.md'), 'utf8')
      if (!govSkill.includes('.env*') || !govSkill.includes('正文')) {
        return 'kit/skills/dev-govern/SKILL.md 缺少 .env* 仅元数据不读正文说明'
      }
      return true
    } finally {
      rmTree(dir)
      rmTree(spyDir)
    }
  }])

  // 3. 门禁报错自描述性（secrets-are-placeholders + 意图路由 SKILL.md/pf-run.mjs）与 pf-run 路由识别
  cases.push(['[ThinRuntime-3] review/compose-agents 缺项提示自描述（secrets-are-placeholders、SKILL.md/pf-run.mjs）正反双向', async () => {
    const rtCache = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-tr3-rt-')))
    const dir = tmpProject({
      'README.md': '# hint-demo\n\nGate transparency fixture.\n',
      'src/index.mjs': 'export const ok = 1\n',
      '.env': 'SECRET=placeholder\n',
      'AGENTS.md': [
        '# AGENTS',
        '',
        '## 项目定位',
        '',
        '本仓库用于演示项目工程规范校验、本地构建验证与交付自检链路，所有核心模块位于 `src/index.mjs` 并保持零第三方依赖与清晰接口边界。',
        '',
        '## 构建与验证',
        '',
        '改完代码后运行 `node src/index.mjs` 与 `npm test` 验证入口与核心路径行为，确认无语法与回归错误。',
        '',
        '## 修改边界与规范',
        '',
        '修改 `src/` 目录代码前须保持导出签名稳定，禁止提交未清理的临时文件、禁止跳过门禁检查、禁止改动归档目录与发布产物。',
        '',
      ].join('\n'),
    })
    const env = { ...process.env, PF_RUNTIME_CACHE_DIR: rtCache, PF_NO_REAL_AUTH_PROBE: '1' }
    try {
      gitInit(dir, { branch: 'main' })
      equip(dir, { noBackup: true, env })

      const rev = await reviewProject(dir)
      const secFinding = (rev.results ?? []).find((r) => r.id === 'secrets.tracked')
      if (!secFinding || !secFinding.title.includes('secrets-are-placeholders')) {
        return `review.mjs secrets.tracked 未明示 secrets-are-placeholders：${JSON.stringify(secFinding)}`
      }
      const routingFinding = (rev.results ?? []).find((r) => r.id === 'agents.missing-intent-routing')
      if (!routingFinding || !routingFinding.title.includes('SKILL.md') || !routingFinding.title.includes('pf-run.mjs')) {
        return `review.mjs agents.missing-intent-routing 未明示 SKILL.md/pf-run.mjs：${JSON.stringify(routingFinding)}`
      }

      const ca = await runNode('compose-agents.mjs', [dir, '--check'], { env })
      if (ca.status === 0 || !ca.stderr.includes('SKILL.md') || !ca.stderr.includes('pf-run.mjs')) {
        return `compose-agents --check 缺路由报错未明示 SKILL.md/pf-run.mjs：exit=${ca.status} err=${ca.stderr}`
      }

      // 正反双向：hasIntentRoutingEntry 识别 pf-run.mjs 与 SKILL.md，无路由返回 false
      if (hasIntentRoutingEntry('# AGENTS\n\n普通文本\n')) return '无路由文本被误判为含意图路由'
      if (!hasIntentRoutingEntry('| 开工 | `node .agents/skills/pf-run.mjs flow next` |\n')) {
        return 'hasIntentRoutingEntry 未识别 .agents/skills/pf-run.mjs 路由'
      }
      if (!hasIntentRoutingEntry('| 开工 | `.agents/skills/dev-flow/SKILL.md` |\n')) {
        return 'hasIntentRoutingEntry 未识别 .agents/skills/dev-flow/SKILL.md 路由'
      }
      return true
    } finally {
      rmTree(dir)
      rmTree(rtCache)
    }
  }])

  // 4. 运行时缓存隔离零污染真实 HOME + flow next 非 --handoff 大文档仓轻量路径
  cases.push(['[ThinRuntime-4] equip 缓存隔离零写宿主 HOME + flow next 非 handoff 大文档仓跳过全量扫描且保留结构', async () => {
    const sentinelHome = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-tr4-home-')))
    const isolatedCache = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-tr4-cache-')))
    const files = {
      'README.md': '# scale-docs\n\nLarge doc repo.\n',
      'docs/TDD.md': '# TDD\n\n## Core\n\n入口 `src/app.mjs`。\n',
      'src/app.mjs': 'export const ok = true\n',
      '.gitignore': '.worktrees/\n',
    }
    for (let i = 1; i <= 320; i += 1) {
      files[`docs/notes/note-${String(i).padStart(3, '0')}.md`] = `# Note ${i}\n\nDocument body ${i}.\n`
    }
    const dir = tmpProject(files)
    const env = {
      ...process.env,
      HOME: sentinelHome,
      USERPROFILE: sentinelHome,
      PF_RUNTIME_CACHE_DIR: isolatedCache,
      PF_RUNTIME_DIR: '',
      PF_NO_REAL_AUTH_PROBE: '1',
    }
    try {
      gitInit(dir, { branch: 'main' })
      const eq = equip(dir, { noBackup: true, env })
      if (!eq.runtimeCache?.cacheDir?.startsWith(isolatedCache)) {
        return `runtimeCache 未落入隔离目录：${JSON.stringify(eq.runtimeCache)}`
      }
      if (existsSync(join(sentinelHome, '.project-forge', 'runtimes'))) {
        return 'equip 违规写入了宿主 sentinelHome/.project-forge/runtimes'
      }

      const pfRun = join(dir, '.agents/skills/pf-run.mjs')
      const t0 = performance.now()
      const lightRes = spawnSync(process.execPath, [pfRun, 'flow', 'next', '--json'], {
        cwd: dir, env, encoding: 'utf8', windowsHide: true,
      })
      const lightMs = performance.now() - t0
      if (lightRes.status !== 0) return `320 文档仓 flow next --json 失败：exit=${lightRes.status} err=${lightRes.stderr}`
      const payload = JSON.parse(lightRes.stdout)
      const cb = payload?.rehydration?.contextBrief
      if (!cb || !Array.isArray(cb.evergreenToc) || !Array.isArray(cb.otherEvergreenDocs) || typeof cb.totalEvergreenDocs !== 'number' || !Array.isArray(cb.relatedSlices) || !('featureMap' in cb) || !('docGraph' in cb)) {
        return `light 模式缺失 contextBrief 必需字段：${JSON.stringify(cb)}`
      }
      if (cb.totalEvergreenDocs > 10) {
        return `non-handoff flow next 仍全量枚举了无关文档（totalEvergreenDocs=${cb.totalEvergreenDocs}）`
      }
      if (lightMs > 15000) {
        return `320 文档仓 non-handoff flow next 耗时异常偏高：${Math.round(lightMs)}ms`
      }
      return true
    } finally {
      rmTree(dir)
      rmTree(sentinelHome)
      rmTree(isolatedCache)
    }
  }])
}
