/**
 * fixtures-thin-runtime-safety.mjs —— 薄运行时单源命令渲染、.env* 仅元数据治理扫描、
 * 门禁自描述提示与运行时缓存隔离正反双向行为断言。
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { equip } from '../equip.mjs'
import { hasIntentRoutingEntry } from '../lib/agents-sections.mjs'
import { reviewProject } from '../review.mjs'
import { auditFilesStreaming, auditSecurity, readTextStrictInfo, walkFiles } from '../../kit/skills/dev-govern/scripts/govern-checks.mjs'
import { formatSkillCliCommand, isThinRuntimeRepo, rewriteSkillCliCommandsInText } from '../../kit/skills/lib/runtime-cmd.mjs'
import { SKILL_ROOT, gitCommitFast, gitInit, rmTree, runAbsAsync, runNode, tmpProject, trackTempDir } from './fixtures-helpers.mjs'

const VENDORED_SCRIPT_LEAK_RE = /\.agents\/skills\/dev-[a-z-]+\/scripts\/[a-z-]+\.mjs/g

function fillGeneratedAgents(agentsPath) {
  const filled = readFileSync(agentsPath, 'utf8')
    .replace(/<!--\s*project-forge:\s*fill\b[^>]*-->/g, 'Thin-runtime safety fixture repository.')
    .replace(/^(\s*(?:quick-test|full-test|smoke-verify|merge-gate|arch-rules|high-risk|do-not-edit)\s*:\s*)<[^>]+>\s*$/gm, '$1none')
  writeFileSync(agentsPath, filled, 'utf8')
}

export function registerThinRuntimeSafetyCases(cases) {
  // 1. thin-runtime vs vendored CLI 单源命令渲染（正反双向 + 实跑可执行验证）
  cases.push(['[ThinRuntime-1] thin-runtime 全入口零 vendored 路径泄漏且 pf-run 命令可执行；vendored 仓保持原路径', async () => {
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

      // 正面：thin-runtime 装配
      const eqThin = equip(thinDir, { noBackup: true, env })
      if (eqThin.mode !== 'thin-runtime') return `预期 thin-runtime 模式，实际：${eqThin.mode}`
      if (!isThinRuntimeRepo(thinDir) || !isThinRuntimeRepo(join(thinDir, 'src'))) {
        return 'isThinRuntimeRepo 未识别 thin-runtime 根仓或其子目录'
      }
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
      const runPf = (args) => spawnSync(process.execPath, [pfRun, ...args], {
        cwd: thinDir, env, encoding: 'utf8', windowsHide: true,
      })

      const st = runPf(['flow', 'start', '--task', 'tr-task', '--case', '2', '--no-issue', '--reason', 'local fixture test for pf-run orient exit=0', '--agent', 'impl-tr', '--json'])
      if (st.status !== 0) return `thin-runtime flow start 失败：exit=${st.status} err=${st.stderr}`

      const thinChecks = [
        { args: ['flow', 'next', '--json'], expectOk: true, expectPf: true },
        { args: ['plan', '--help'], expectOk: true, expectPf: true },
        { args: ['plan', 'triage', '--summary', 'add billing module', '--json'], expectOk: true, expectPf: true },
        { args: ['plan', 'init', '--type', 'todo', '--slug', 'tr-todo', '--task', 'tr-todo', '--title', 'Thin Runtime Todo', '--agent', 'planner-tr', '--json'], expectOk: true, expectPf: true },
        { args: ['plan', 'audit', '--file', 'docs/specs/2026-01-01-bad-spec.md', '--json'], expectOk: false, expectPf: true },
        { args: ['flow', 'orient', '--task', 'tr-task', '--role', 'implementer', '--json'], expectOk: true, expectPf: true },
        { args: ['flow', 'next', '--task', 'tr-task', '--json'], expectOk: true, expectPf: true },
        { args: ['explore', '--json'], expectOk: true, expectPf: true },
        { args: ['locate', '--query', 'app', '--json'], expectOk: true, expectPf: true },
      ]

      let orientJson = null
      for (const item of thinChecks) {
        const r = runPf(item.args)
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

      // 反面：vendored 仓保持原 `.agents/skills/dev-*/scripts/*.mjs` 路径
      const eqVend = equip(vendDir, { vendor: true, noBackup: true, env })
      if (eqVend.mode !== 'vendored') return `预期 vendored 模式，实际：${eqVend.mode}`
      if (isThinRuntimeRepo(vendDir)) return 'vendored 仓被误判为 thin-runtime'
      const vendCmd = formatSkillCliCommand(vendDir, 'plan', 'triage --json')
      if (vendCmd !== 'node ".agents/skills/dev-plan/scripts/doc-plan.mjs" triage --json') {
        return `vendored 仓命令被错误改写：${vendCmd}`
      }
      const passthrough = rewriteSkillCliCommandsInText(vendCmd, vendDir)
      if (passthrough !== vendCmd) return `vendored 仓 rewriteSkillCliCommandsInText 未原样透传：${passthrough}`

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

  // 2. dev-govern 对 .env* 仅元数据扫描（0 次读正文）vs 普通代码文件仍检出内容密钥（正反双向）
  cases.push(['[ThinRuntime-2] dev-govern 对跟踪 .env.toml/.env.local 仅元数据告警且 0 次读正文，普通 .mjs 硬编码密钥仍检出', async () => {
    const fakeToken = `${'ghp'}_${'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'}`
    const dir = tmpProject({
      'README.md': '# env-meta-test\n',
      'crates/collab/.env.toml': `github_token = "${fakeToken}"\nlocal_home = "/Users/alice/private"\n`,
      '.env.local': `API_TOKEN=${fakeToken}\n`,
      '.env.example': 'API_TOKEN=replace-me\n',
      'src/leaked.mjs': `export const TOKEN = '${fakeToken}'\n`,
      'src/clean.mjs': 'export const ok = true\n',
    })
    try {
      gitInit(dir, { branch: 'main' })

      // 1) 进程内 spy：精确断言 readInfo 对 .env.toml / .env.local 的正文读取次数为 0，对 src/leaked.mjs >= 1
      const readPaths = []
      const spyReadInfo = (abs, opts) => {
        const norm = String(abs).replace(/\\/g, '/')
        readPaths.push(norm)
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
      const envReads = readPaths.filter((p) => /\/\.env(?:\.toml|\.local)$/.test(p))
      if (envReads.length > 0) {
        return `govern-checks 违规读取了 .env* 正文（${envReads.length} 次）：${envReads.join(', ')}`
      }
      const codeReads = readPaths.filter((p) => p.endsWith('/src/leaked.mjs'))
      if (codeReads.length === 0) {
        return '反面断言失败：spy 未观察到对普通源码 src/leaked.mjs 的正文读取'
      }

      const envTomlSecret = secFindings.find((f) => f.id === 'sec.secret-file.crates/collab/.env.toml')
      const envLocalSecret = secFindings.find((f) => f.id === 'sec.secret-file..env.local')
      if (!envTomlSecret || envTomlSecret.severity !== 'critical' || !String(envTomlSecret.detail ?? '').includes('not read')) {
        return `未按元数据模式检出 crates/collab/.env.toml：${JSON.stringify(secFindings)}`
      }
      if (!envLocalSecret || envLocalSecret.severity !== 'critical') {
        return `未按元数据模式检出 .env.local：${JSON.stringify(secFindings)}`
      }
      if (secFindings.some((f) => f.id === 'sec.secret-file..env.example')) {
        return '安全样例 .env.example 被误报为凭据文件'
      }
      if (secFindings.some((f) => f.id.startsWith('sec.token.crates/collab/.env.toml') || f.id.startsWith('sec.token..env.local'))) {
        return `不应对 .env* 触发正文级 token 扫描：${JSON.stringify(secFindings)}`
      }
      if (streamFindings.some((f) => f.category === 'hygiene' && (String(f.file ?? '').includes('.env.toml') || String(f.file ?? '').includes('.env.local')))) {
        return `不应对 .env* 触发 hygiene 正文扫描：${JSON.stringify(streamFindings.filter((f) => f.category === 'hygiene'))}`
      }
      if (!secFindings.some((f) => f.id.startsWith('sec.token.src/leaked.mjs:'))) {
        return `反面断言失败：普通源码 src/leaked.mjs 硬编码密钥未被检出：${JSON.stringify(secFindings)}`
      }

      // 2) CLI 端到端 govern-audit.mjs audit --json 复核
      const cli = await runAbsAsync('kit/skills/dev-govern/scripts/govern-audit.mjs', ['audit', dir, '--json'])
      if (cli.status !== 0 && cli.status !== 1) return `govern-audit CLI 异常退出：exit=${cli.status} err=${cli.stderr}`
      const report = JSON.parse(cli.stdout)
      const allFindings = [...(report.security ?? []), ...(report.hygiene ?? []), ...(report.findings ?? [])]
      if (!allFindings.some((f) => f.id === 'sec.secret-file.crates/collab/.env.toml')) {
        return `govern-audit CLI 缺少 crates/collab/.env.toml 元数据发现：${cli.stdout.slice(0, 500)}`
      }
      if (!allFindings.some((f) => f.id.startsWith('sec.token.src/leaked.mjs:'))) {
        return `govern-audit CLI 漏报 src/leaked.mjs 内容级密钥：${cli.stdout.slice(0, 500)}`
      }
      const govSkill = readFileSync(join(SKILL_ROOT, 'kit/skills/dev-govern/SKILL.md'), 'utf8')
      if (!govSkill.includes('.env*') || !govSkill.includes('正文')) {
        return 'kit/skills/dev-govern/SKILL.md 缺少 .env* 仅元数据不读正文说明'
      }
      return true
    } finally {
      rmTree(dir)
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
        return `equip 违规写入了宿主 sentinelHome/.project-forge/runtimes`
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
