/**
 * fixtures-wave-a-stability.mjs —— Wave A（P0/P1 零返工止血、TOML 单源、4 处源码 Bug、Tier 1 防挂起与 671 棘轮）正反双向行为断言。
 */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

import {
  gitInit,
  rmTree,
  runAbsAsync,
  tmpProject,
} from './fixtures-helpers.mjs'

export function registerWaveAStabilityCases(cases) {
  // ── C1a: P0-1 零依赖 Node 豁免 node_modules 与 worktree-deps 空挂载 ──────
  cases.push(['[WaveA-C1a] P0-1 零依赖 Node 豁免 node_modules 与 worktree-deps 空挂载，有依赖或损坏 JSON 仍 Fail-Closed', async () => {
    const {
      hasMissingNodeModulesForCmd,
      packageRequiresNodeModules,
    } = await import('../../kit/skills/lib/evidence-substance.mjs')
    const { runCommandList } = await import('../../kit/skills/dev-review/scripts/review-empirical-state.mjs')
    const { compareLockfiles, mountSharedDeps } = await import('../../kit/skills/lib/worktree-deps.mjs')

    const zeroDir = tmpProject({
      'package.json': JSON.stringify({ name: 'zero-dep-pkg', version: '1.0.0', scripts: { test: 'node --test' }, dependencies: {}, devDependencies: {} }),
      'package-lock.json': JSON.stringify({ name: 'zero-dep-pkg', lockfileVersion: 3, packages: {} }),
      'test/ok.test.mjs': "import test from 'node:test'\nimport assert from 'node:assert/strict'\ntest('ok', () => assert.equal(1 + 1, 2))\n",
    })
    const depDir = tmpProject({ 'package.json': JSON.stringify({ name: 'with-dep-pkg', version: '1.0.0', scripts: { test: 'vitest run' }, devDependencies: { vitest: '^1.0.0' } }) })
    const wsDir = tmpProject({ 'package.json': JSON.stringify({ name: 'ws-pkg', workspaces: ['packages/*'] }) })
    const brokenDir = tmpProject({ 'package.json': '{ invalid json' })
    const noPkgDir = tmpProject({ 'README.md': '# no package json\n' })
    const wtDir = tmpProject({
      'package.json': JSON.stringify({ name: 'zero-dep-pkg', version: '1.0.0', scripts: { test: 'node --test' } }),
      'package-lock.json': JSON.stringify({ name: 'zero-dep-pkg', lockfileVersion: 3, packages: {} }),
    })

    try {
      for (const d of [zeroDir, depDir, wsDir, brokenDir, noPkgDir]) gitInit(d)
      if (typeof packageRequiresNodeModules !== 'function') return '缺少 packageRequiresNodeModules 导出'
      if (packageRequiresNodeModules(zeroDir) !== false) return '零依赖 package.json 应返回 packageRequiresNodeModules=false'
      if (hasMissingNodeModulesForCmd('npm test', zeroDir)) return '零依赖 package.json 不应触发 hasMissingNodeModulesForCmd'
      const runZero = await runCommandList(['npm test'], { cwd: zeroDir, env: process.env, stopOnFail: true })
      if (!runZero[0]?.ok || runZero[0]?.envFailure) return `零依赖 Node 项目 runCommandList 不应报 BLOCKED_ENV_UNAVAILABLE：${JSON.stringify(runZero)}`
      const cmpZero = compareLockfiles(zeroDir, wtDir)
      if (cmpZero.units.some((u) => u.ecosystem === 'node')) return `零依赖 Node 单元不应进入 worktree-deps 挂载队列：${JSON.stringify(cmpZero.units)}`
      const mountZero = mountSharedDeps(zeroDir, wtDir)
      if (mountZero.mounted.length !== 0 || mountZero.mode !== 'none') return `零依赖 Node 不应创建空依赖挂载：${JSON.stringify(mountZero)}`
      mkdirSync(join(zeroDir, 'node_modules'), { recursive: true })
      const mountEmptyNm = mountSharedDeps(zeroDir, wtDir)
      if (mountEmptyNm.mounted.length !== 0 || mountEmptyNm.mode !== 'none') return `零依赖空 node_modules 不应创建空挂载：${JSON.stringify(mountEmptyNm)}`

      // 反面边界：声明任意依赖 / workspaces / 损坏 JSON / 缺 package.json 一律 Fail-Closed
      if (packageRequiresNodeModules(depDir) !== true) return '含 devDependencies 应返回 true'
      if (!hasMissingNodeModulesForCmd('pnpm test', depDir)) return '含 devDependencies 且缺 node_modules 仍应触发前置短路'
      const runDep = await runCommandList(['pnpm test'], { cwd: depDir, env: process.env, stopOnFail: true })
      if (runDep[0]?.envFailure?.code !== 'BLOCKED_ENV_UNAVAILABLE') return `含依赖缺 node_modules 未报 BLOCKED_ENV_UNAVAILABLE：${JSON.stringify(runDep)}`
      if (packageRequiresNodeModules(wsDir) !== true) return '含非空 workspaces 应返回 true'
      if (packageRequiresNodeModules(brokenDir) !== true) return '损坏 package.json 应 Fail-Closed 返回 true'
      if (!hasMissingNodeModulesForCmd('npm test', brokenDir)) return '损坏 package.json 应触发缺 node_modules 拦截'
      if (packageRequiresNodeModules(noPkgDir) !== true) return '缺少 package.json 应 Fail-Closed 返回 true'
      return true
    } finally {
      for (const d of [zeroDir, depDir, wsDir, brokenDir, noPkgDir, wtDir]) rmTree(d)
    }
  }])

  // ── C1b: P0-2 删除测试数据夹具不误杀，删除可执行测试源码仍硬阻断 ─────────
  cases.push(['[WaveA-C1b] P0-2 isExecutableTestSourcePath 放行数据夹具删除、硬阻断可执行测试源码删除', async () => {
    const { isExecutableTestSourcePath } = await import('../../kit/skills/lib/ecosystem-registry.mjs')
    const { detectGateWeakeningInEntry } = await import('../../kit/skills/lib/static-gates.mjs')
    if (typeof isExecutableTestSourcePath !== 'function') return 'ecosystem-registry 缺少 isExecutableTestSourcePath 导出'

    for (const nonExec of ['test/fixtures/bom.json', 'test/__fixtures__/helper.mjs', 'tests/testdata/sample.yaml', 'tests/snapshot.snap', 'tests/schema.sql', 'tests/payload.xml', 'test/data.csv', 'test/config.toml', 'src/app.mjs']) {
      if (isExecutableTestSourcePath(nonExec)) return `非可执行测试数据/夹具被误判为测试源码：${nonExec}`
    }
    for (const execTest of ['test/foo.test.mjs', 'tests/auth.spec.ts', 'tests/test_api.py', 'pkg/store_test.go', 'src/lib_test.rs', 'src/test/AppTest.java']) {
      if (!isExecutableTestSourcePath(execTest)) return `真实可执行测试源码未被识别：${execTest}`
    }

    const delFixtureHits = detectGateWeakeningInEntry({ file: 'test/fixtures/bom.json', status: 'D', added: [], removed: ['{"bom":true}'] })
    if (delFixtureHits.some((h) => h.type === 'deleted-test-file')) return `删除纯数据夹具 test/fixtures/bom.json 误报 deleted-test-file：${JSON.stringify(delFixtureHits)}`
    const delExecHits = detectGateWeakeningInEntry({ file: 'test/foo.test.mjs', status: 'D', added: [], removed: ['assert.equal(1, 1)'] })
    if (!delExecHits.some((h) => h.type === 'deleted-test-file')) return `删除真实可执行测试源码 test/foo.test.mjs 未触发 deleted-test-file：${JSON.stringify(delExecHits)}`
    return true
  }])

  // ── C2a: P1-1 govern-evergreen 接入 path-intent ─────────────────────────
  cases.push(['[WaveA-C2a] P1-1 govern-evergreen 对 jar:/classpath: URI 零 stale 误报并拦截真实断链', async () => {
    const { checkEvergreenAuthorityDocs } = await import('../../kit/skills/dev-govern/scripts/govern-evergreen.mjs')
    const dir = tmpProject({
      'package.json': JSON.stringify({ name: 'mono-p11', workspaces: ['packages/*'] }),
      'packages/api/package.json': JSON.stringify({ name: '@mono/api' }),
      'packages/api/src/server.ts': 'export const ok = true\n',
      'AGENTS.md': '# mono-p11\n\n- 架构指引：[guide](docs/guide.md)\n',
      'docs/guide.md': [
        '---',
        'evergreen: true',
        '---',
        '# mono-p11 Guide',
        '',
        '## 参考说明',
        '- Spring 资源：`classpath:application.yml`、`classpath*:META-INF/spring.factories`、`jar:file:///opt/app.jar!/BOOT-INF/classes/app.yml`、`file:///etc/hosts`',
        '- 子包源码：`src/server.ts`',
        '- 真实缺失路径：`src/ghost-missing.mjs`',
        '',
      ].join('\n'),
      'README.md': '# mono-p11\n\n常青文档路径解析测试。\n',
    })
    try {
      const files = [
        { rel: 'package.json', name: 'package.json' },
        { rel: 'packages/api/package.json', name: 'package.json' },
        { rel: 'packages/api/src/server.ts', name: 'server.ts' },
        { rel: 'AGENTS.md', name: 'AGENTS.md' },
        { rel: 'docs/guide.md', name: 'guide.md' },
        { rel: 'README.md', name: 'README.md' },
      ]
      const findings = []
      checkEvergreenAuthorityDocs(dir, files, readFileSync(join(dir, 'AGENTS.md'), 'utf8'), null, findings)
      const stale = findings.filter((f) => f.id.startsWith('docs.authority-stale-path.'))
      if (stale.some((f) => /jar:|classpath:|file:|src\/server\.ts/.test(f.id))) {
        return `URI 或 monorepo 相对路径触发了 stale 误报：${JSON.stringify(stale)}`
      }
      if (!stale.some((f) => f.id.includes('src/ghost-missing.mjs'))) {
        return `真实缺失路径 src/ghost-missing.mjs 未被检出：${JSON.stringify(stale)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // ── C2b: P1-3 toml-lite 单源 + Rust 虚拟 workspace + rust-toolchain ─────
  cases.push(['[WaveA-C2b] P1-3 toml-lite 分段隔离 Cargo.toml 虚拟 workspace/publish 与 rust-toolchain.toml', async () => {
    const tomlLite = await import('../../kit/skills/lib/toml-lite.mjs')
    const { detectEcosystem } = await import('../lib/survey-ecosystem.mjs')
    const { collectReleaseTagIssues } = await import('../lib/review-helpers.mjs')

    const virtualCargo = [
      '[workspace]',
      'resolver = "2"',
      'members = [',
      '  "crates/core",',
      '  "crates/cli",',
      ']',
      '',
      '[workspace.dependencies]',
      'serde = { version = "1.0.195", features = ["derive"] }',
      '',
      '[workspace.dependencies.tokio]',
      'version = "1.38.0"',
      'publish = true',
      '',
    ].join('\n')

    const sections = tomlLite.parseTomlSections(virtualCargo)
    if (tomlLite.getTomlSectionField(sections, 'package', 'version') !== undefined) {
      return `虚拟 workspace 不应有 [package].version：${JSON.stringify(sections)}`
    }
    if (tomlLite.getTomlSectionField(sections, 'workspace.dependencies.tokio', 'version') !== '1.38.0') {
      return `分段解析丢失了 [workspace.dependencies.tokio].version：${JSON.stringify(sections)}`
    }

    const virtualDir = tmpProject({
      'Cargo.toml': virtualCargo,
      'rust-toolchain.toml': '[toolchain]\nchannel = "1.81.0"\ncomponents = ["clippy"]\n',
      'crates/core/Cargo.toml': '[package]\nname = "demo-core"\nversion = "0.1.0"\npublish = false\n',
      'crates/core/src/lib.rs': 'pub fn ok() -> bool { true }\n',
    })
    const wsPkgDir = tmpProject({
      'Cargo.toml': [
        '[workspace]',
        'members = ["crates/a"]',
        '[workspace.package]',
        'version = "2.4.0"',
        'rust-version = "1.78"',
        '[workspace.dependencies.serde]',
        'version = "1.0.200"',
      ].join('\n'),
      'crates/a/Cargo.toml': '[package]\nname = "a"\nversion.workspace = true\n',
      'crates/a/src/lib.rs': 'pub fn a() {}\n',
    })
    const privAppDir = tmpProject({
      'Cargo.toml': [
        '[package]',
        'name = "private-app"',
        'version = "0.3.0"',
        'publish = false',
        '',
        '[dependencies.anyhow]',
        'version = "1.0.86"',
        'publish = true',
      ].join('\n'),
      'src/main.rs': 'fn main() {}\n',
    })
    const pubCrateDir = tmpProject({
      'Cargo.toml': '[package]\nname = "pub-crate"\nversion = "1.2.3"\n',
      'src/lib.rs': 'pub fn v() {}\n',
    })

    try {
      const ecoVirt = detectEcosystem(virtualDir)
      if (ecoVirt.declaredVersion) return `Rust 虚拟 workspace 误取依赖版本为 declaredVersion：${ecoVirt.declaredVersion}`
      if (ecoVirt.publishable) return `Rust 虚拟 workspace 不应判为 publishable：${JSON.stringify(ecoVirt)}`
      if (!ecoVirt.runtimeRequirements.some((r) => r.includes('1.81.0'))) {
        return `rust-toolchain.toml channel 未被探测：${JSON.stringify(ecoVirt.runtimeRequirements)}`
      }
      const tagVirt = collectReleaseTagIssues({ ecosystem: ecoVirt, git: { tags: ['v0.1.0'] } })
      if (tagVirt.tagMismatch) return `虚拟 workspace 不应触发 tagMismatch：${JSON.stringify(tagVirt)}`

      const ecoWsPkg = detectEcosystem(wsPkgDir)
      if (ecoWsPkg.declaredVersion !== '2.4.0') {
        return `[workspace.package] version 应为 2.4.0（不穿透至 serde 1.0.200），实为：${ecoWsPkg.declaredVersion}`
      }
      if (!ecoWsPkg.runtimeRequirements.some((r) => r.includes('1.78'))) {
        return `[workspace.package] rust-version 未读取：${JSON.stringify(ecoWsPkg.runtimeRequirements)}`
      }

      const ecoPriv = detectEcosystem(privAppDir)
      if (!ecoPriv.private || ecoPriv.publishable) {
        return `publish = false 的 Rust 应用应为 private=true, publishable=false：${JSON.stringify(ecoPriv)}`
      }
      const tagPriv = collectReleaseTagIssues({ ecosystem: ecoPriv, git: { tags: ['v0.1.0'] } })
      if (tagPriv.tagMismatch) return `private 应用包不应报 tagMismatch：${JSON.stringify(tagPriv)}`

      const ecoPub = detectEcosystem(pubCrateDir)
      if (!ecoPub.publishable || ecoPub.declaredVersion !== '1.2.3') {
        return `可发布 Rust crate 解析错误：${JSON.stringify(ecoPub)}`
      }
      const tagPub = collectReleaseTagIssues({ ecosystem: ecoPub, git: { tags: ['v1.0.0'] } })
      if (!tagPub.tagMismatch) return `可发布 crate 版本与标签不匹配时仍应报 tagMismatch：${JSON.stringify(tagPub)}`
      return true
    } finally {
      rmTree(virtualDir)
      rmTree(wsPkgDir)
      rmTree(privAppDir)
      rmTree(pubCrateDir)
    }
  }])

  // ── C2c: P1-4 isTestCommandIntent 白名单与 CI 副作用/未知生态拦截 ───────
  cases.push(['[WaveA-C2c] P1-4 isTestCommandIntent 显式白名单与 CI 副作用/未知脚本不覆盖主生态', async () => {
    const { isTestCommandIntent } = await import('../../kit/skills/lib/command-lex.mjs')
    const { extractStructuredCiSteps, pickRootMatchedCiCommand } = await import('../../kit/skills/lib/profile-sniffer-ci.mjs')
    const { sniffLayeredCommands } = await import('../../kit/skills/lib/profile-sniffer.mjs')

    for (const bad of [
      'bash scripts/clear-target-dir.sh',
      'python3 scripts/github-pr-comment.py',
      'pip install -r requirements.txt',
      'cargo clippy --fix --allow-dirty',
      'npm run check --publish',
      'node scripts/sync-icons.mjs',
    ]) {
      if (isTestCommandIntent(bad)) return `非测试/副作用命令被误判为测试意图：${bad}`
    }
    for (const good of [
      'node --test',
      'cargo test --workspace',
      'pytest -q',
      'node scripts/run-tests.mjs',
      'node scripts/dev/preflight.mjs',
    ]) {
      if (!isTestCommandIntent(good)) return `合法测试命令被误杀：${good}`
    }

    const dir = tmpProject({
      'Cargo.toml': '[package]\nname = "rust-ci-demo"\nversion = "0.1.0"\n',
      'src/lib.rs': 'pub fn ok() -> bool { true }\n',
      '.github/workflows/a-ops.yml': [
        'name: ops',
        'jobs:',
        '  ops:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - run: bash scripts/clear-target-dir.sh',
        '      - run: python3 scripts/github-check-label.py',
        '      - run: cargo clippy --fix --allow-dirty',
        '      - run: cargo test > report.xml',
        '      - run: npm run verify --publish',
        '      - run: ./scripts/check-custom-meta.sh',
      ].join('\n'),
    })
    try {
      const ci = extractStructuredCiSteps(dir)
      const allCmds = ci.steps.map((s) => s.cmd)
      for (const forbidden of ['clear-target-dir', 'github-check-label.py', '--fix', '--allow-dirty', 'report.xml', '--publish']) {
        if (allCmds.some((c) => c.includes(forbidden))) {
          return `extractStructuredCiSteps 泄露了副作用/运维命令（${forbidden}）：${JSON.stringify(allCmds)}`
        }
      }
      const picked = pickRootMatchedCiCommand(['./scripts/check-custom-meta.sh'], new Set(['rust']), 'cargo test', 'cargo test')
      if (picked !== 'cargo test') {
        return `未知生态脚本覆盖了已探测主生态测试命令：picked=${picked}`
      }
      const sniffed = sniffLayeredCommands(dir)
      if (sniffed.quickTest !== 'cargo test') {
        return `未知 CI 脚本覆盖了 Rust 根清单测试命令：${JSON.stringify(sniffed.quickTest)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // ── C2d: P1-9 doc-plan.mjs audit 空规划范围退 0 且标明 applicable: false ─
  cases.push(['[WaveA-C2d] P1-9 doc-plan.mjs audit 空规划范围退 0 且明示 applicable: false，真实失败仍非零', async () => {
    const emptyDir = tmpProject({
      'README.md': '# empty-plan\n\n无受管规划文档。\n',
    })
    const badDir = tmpProject({
      'docs/specs/261201-bad-spec.md': '---\nkind: spec\ntitle: Bad\nstatus: bogus\nowner: tester\n---\n# Bad\n',
    })
    try {
      const resJson = await runAbsAsync('kit/skills/dev-plan/scripts/doc-plan.mjs', ['audit', '.', '--json'], { cwd: emptyDir })
      if (resJson.status !== 0) return `空规划范围 audit --json 退出码应为 0，实为 ${resJson.status}：${resJson.stdout}${resJson.stderr}`
      const payload = JSON.parse(resJson.stdout)
      if (payload.ok !== true || payload.applicable !== false) {
        return `空规划范围 audit JSON 应为 ok=true, applicable=false：${resJson.stdout}`
      }
      const resTxt = await runAbsAsync('kit/skills/dev-plan/scripts/doc-plan.mjs', ['audit', '.'], { cwd: emptyDir })
      if (resTxt.status !== 0) return `空规划范围 audit 文本退出码应为 0，实为 ${resTxt.status}`
      if (!/applicable:\s*false/.test(resTxt.stdout) || !/未适用/.test(resTxt.stdout) || /全部通过/.test(resTxt.stdout)) {
        return `空规划范围 audit 文本输出未清晰标明 applicable: false / 未适用：${resTxt.stdout}`
      }

      const resBad = await runAbsAsync('kit/skills/dev-plan/scripts/doc-plan.mjs', ['audit', '.', '--json'], { cwd: badDir })
      if (resBad.status === 0) return `真实审计失败不应退 0：${resBad.stdout}`
      return true
    } finally {
      rmTree(emptyDir)
      rmTree(badDir)
    }
  }])

  // ── C2e: P1-10 explorationStrategy 与 AGENTS.md fill 彻底脱钩 ───────────
  cases.push(['[WaveA-C2e] P1-10 explorationStrategy 在 fills=0 与 fills=7 下输出完全一致', async () => {
    const { survey } = await import('../survey.mjs')
    const baseFiles = {
      'package.json': JSON.stringify({ name: 'p10-demo', version: '1.0.0' }),
      'README.md': '# p10-demo\n\n探索策略幂等验证。\n',
      'src/alpha/a.mjs': 'export const a = 1\n',
      'src/beta/b.mjs': 'export const b = 2\n',
    }
    const dirFill0 = tmpProject({
      ...baseFiles,
      'AGENTS.md': [
        '# p10-demo',
        '<!-- project-forge: begin 项目定位 -->',
        '## 项目定位',
        '小型工具仓。',
        '<!-- project-forge: end 项目定位 -->',
        '',
      ].join('\n'),
    })
    const dirFill7 = tmpProject({
      ...baseFiles,
      'AGENTS.md': [
        '# p10-demo',
        '<!-- project-forge: begin 项目定位 -->',
        '## 项目定位',
        '<!-- project-forge: fill 1 -->',
        '<!-- project-forge: fill 2 -->',
        '<!-- project-forge: fill 3 -->',
        '<!-- project-forge: fill 4 -->',
        '<!-- project-forge: fill 5 -->',
        '<!-- project-forge: fill 6 -->',
        '<!-- project-forge: fill 7 -->',
        '<!-- project-forge: end 项目定位 -->',
        '',
      ].join('\n'),
    })
    try {
      gitInit(dirFill0, { branch: 'main' })
      gitInit(dirFill7, { branch: 'main' })
      const s0 = await survey(dirFill0)
      const s7 = await survey(dirFill7)
      if ((s0.docs?.agentsMarkers?.fills?.length ?? 0) !== 0 || (s7.docs?.agentsMarkers?.fills?.length ?? 0) !== 7) {
        return `前置 fills 数量不符：s0=${s0.docs?.agentsMarkers?.fills?.length}, s7=${s7.docs?.agentsMarkers?.fills?.length}`
      }
      if (JSON.stringify(s0.explorationStrategy) !== JSON.stringify(s7.explorationStrategy)) {
        return `fills=0 与 fills=7 下 explorationStrategy 漂移：\ns0=${JSON.stringify(s0.explorationStrategy)}\ns7=${JSON.stringify(s7.explorationStrategy)}`
      }
      return true
    } finally {
      rmTree(dirFill0)
      rmTree(dirFill7)
    }
  }])

  // ── C3: 4 处源码实证真 Bug 全部闭合 ─────────────────────────────────────
  cases.push(['[WaveA-C3] 4 处源码实证真 Bug：EXIT.FACT、review-pack 收据复用、行事总纲正则与 govern 摘要透出', async () => {
    const { EXIT } = await import('../../kit/skills/lib/exit-codes.mjs')
    const { formatDriftRecoveryError } = await import('../../kit/skills/lib/session-orient.mjs')
    const { DAY1_PREMISE_INSTRUCTION, readAgentsPrincipleLines } = await import('../../kit/skills/lib/profile.mjs')
    const { summarizeGovernHookOutput } = await import('../../kit/skills/lib/cli.mjs')
    const { runLifecycleGovernHook } = await import('../../kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs')
    const { collectGateReceiptKey, writeGateReceipt } = await import('../../kit/skills/lib/gate-receipt.mjs')
    const { parseDevProfile } = await import('../../kit/skills/lib/profile.mjs')
    const { gitRun } = await import('../../kit/skills/lib/git.mjs')

    // Bug 1: session-orient.mjs:47
    const errObj = formatDriftRecoveryError({ code: 'BLOCKED_DRIFT', rootCause: 'drift test' })
    if (errObj.exitCode !== EXIT.FACT) {
      return `Bug 1: formatDriftRecoveryError 默认 exitCode 应为 EXIT.FACT(3)，实为 ${String(errObj.exitCode)}`
    }

    // Bug 3: profile.mjs:666 现行模板 + 旧模板双兼容
    const modernDir = tmpProject({
      'AGENTS.md': [
        '<!-- project-forge: begin 行事总纲 -->',
        '## 行事总纲与决策准则',
        '',
        '- **准则**：治本不治标、保持清朗。',
        '- **信任倒金字塔**：静态门禁 > 端到端实证 > 独立审查 > 文档约定。',
        '- **改前改后**：非平凡选型反证优先；改后凭实证汇报。',
        '<!-- project-forge: end 行事总纲 -->',
      ].join('\n'),
    })
    const legacyDir = tmpProject({
      'AGENTS.md': [
        '<!-- project-forge: begin 行事总纲 -->',
        '- **四条准则与高维认知**：旧版原则条目。',
        '<!-- project-forge: end 行事总纲 -->',
      ].join('\n'),
    })
    // Bug 2: review-pack.mjs:510 传入 task/headSha/baseSha 恢复干净收据复用
    const rpDir = tmpProject({
      'AGENTS.md': '## Dev Profile\n```yaml\nquick-test: node -e "process.exit(0)"\nfull-test: node -e "process.exit(0)"\nsmoke-verify: none\nmerge-gate: none\narch-rules: none\nhigh-risk: none\ndo-not-edit: none\n```\n',
      'src/app.mjs': 'export const a = 1\n',
    })
    // Bug 4: flow-lifecycle-hooks.mjs:643-661 非严格态透出 govern 摘要
    const govDir = tmpProject({
      '.agents/skills/dev-govern/scripts/govern-audit.mjs': [
        'process.stdout.write(JSON.stringify({ ok: false, findings: [{ id: "docs.stale", severity: "medium", title: "Stale doc path" }] }) + "\\n")',
        'process.exit(1)',
      ].join('\n'),
    })

    try {
      const modernLines = readAgentsPrincipleLines(modernDir)
      if (modernLines.length !== 3 || modernLines.some((l) => l.includes(DAY1_PREMISE_INSTRUCTION))) {
        return `Bug 3: 现行 AGENTS.md 行事总纲未被真实提取：${JSON.stringify(modernLines)}`
      }
      const legacyLines = readAgentsPrincipleLines(legacyDir)
      if (!legacyLines.some((l) => l.includes('四条准则与高维认知'))) {
        return `Bug 3: 旧版标题向后兼容失效：${JSON.stringify(legacyLines)}`
      }

      // Bug 2 实证
      gitInit(rpDir, { branch: 'main', name: 't', email: 't@t.t' })
      const baseSha = (await gitRun(rpDir, ['rev-parse', 'HEAD'])).stdout.trim()
      writeFileSync(join(rpDir, 'src/app.mjs'), 'export const a = 2\n', 'utf8')
      await gitRun(rpDir, ['add', 'src/app.mjs'])
      await gitRun(rpDir, ['-c', 'user.name=t', '-c', 'user.email=t@t.t', 'commit', '-m', 'feat: update app'])
      const headSha = (await gitRun(rpDir, ['rev-parse', 'HEAD'])).stdout.trim()
      const prof = parseDevProfile(rpDir)
      const rk = await collectGateReceiptKey({
        workTreeRoot: rpDir,
        gitCommonDir: join(rpDir, '.git'),
        baseSha,
        headSha,
        profile: prof,
      })
      if (!rk.valid) return `Bug 2 前置 gate-receipt key 无效：${JSON.stringify(rk)}`
      writeGateReceipt({
        gitCommonDir: join(rpDir, '.git'),
        taskId: null,
        key: rk,
        producer: 'edit-gate',
        checks: {
          structuralHygiene: { ok: true, count: 0 },
          archRules: { ok: true, violations: 0 },
        },
      })
      const rpRes = await runAbsAsync('kit/skills/dev-review/scripts/review-pack.mjs', ['pack', '--base', baseSha, '--json'], { cwd: rpDir })
      if (rpRes.status !== 0) return `Bug 2 review-pack 执行失败：${rpRes.stderr}`
      const rpJson = JSON.parse(rpRes.stdout)
      if (rpJson.structuralGate?.reusedGateReceipt !== true) {
        return `Bug 2 review-pack 未复用干净 gate-receipt（reusedGateReceipt=${rpJson.structuralGate?.reusedGateReceipt}）：${JSON.stringify(rpJson.structuralGate)}`
      }

      // Bug 4 实证
      if (typeof summarizeGovernHookOutput !== 'function') return 'Bug 4: cli.mjs 缺少 summarizeGovernHookOutput 导出'
      let capturedErr = ''
      const origWrite = process.stderr.write.bind(process.stderr)
      process.stderr.write = (chunk, ...rest) => {
        capturedErr += String(chunk)
        return true
      }
      let hookRes
      try {
        hookRes = await runLifecycleGovernHook({
          stage: 'finalize',
          mainRoot: govDir,
          implRoot: govDir,
          taskId: 't-gov',
          ledger: { taskId: 't-gov' },
          opts: { json: false },
        })
      } finally {
        process.stderr.write = origWrite
      }
      if (!hookRes?.ok || hookRes.hookOk !== false || !hookRes.governSummary || hookRes.governSummary.findingsCount !== 1) {
        return `Bug 4: 非严格态未暴露 govern 摘要计数：${JSON.stringify(hookRes)}`
      }
      if (!capturedErr.includes('Stale doc path')) {
        return `Bug 4: 非严格态非 JSON 模式未向 stderr 输出紧凑告警：${JSON.stringify(capturedErr)}`
      }
      return true
    } finally {
      rmTree(modernDir)
      rmTree(legacyDir)
      rmTree(rpDir)
      rmTree(govDir)
    }
  }])

  // ── C4a: Tier 1 探索出口过滤 .env* / 凭据文件 ───────────────────────────
  cases.push(['[WaveA-C4a] Tier 1 探索出口经 isSensitiveCredentialPath 过滤 .env*/pem/key 并保留 .env.example', async () => {
    const { isSensitiveCredentialPath } = await import('../../kit/skills/lib/path-intent.mjs')
    const { listIndexableDocs, locateDocuments } = await import('../../kit/skills/lib/doc-locator.mjs')
    const { generateRepoMap } = await import('../../kit/skills/dev-explore/scripts/repo-map.mjs')

    if (typeof isSensitiveCredentialPath !== 'function') return 'path-intent.mjs 缺少 isSensitiveCredentialPath 导出'

    for (const secretPath of ['.env', '.env.local', '.env.toml', 'deploy/.env.production', 'certs/server.pem', 'keys/private.key']) {
      if (!isSensitiveCredentialPath(secretPath)) return `敏感凭据路径未被识别：${secretPath}`
    }
    for (const safePath of ['.env.example', '.env.sample', '.env.template', 'config/.env.example', 'src/index.mjs', 'docs/env-guide.md']) {
      if (isSensitiveCredentialPath(safePath)) return `合法模板或普通路径被误杀：${safePath}`
    }

    const dir = tmpProject({
      'README.md': '# secret-filter-demo\n\n敏感路径过滤测试。\n',
      'src/app.mjs': 'export const run = () => "secret-token-query"\n',
      '.env': 'API_KEY=super-secret-value\n',
      '.env.toml': 'token = "super-secret-value"\n',
      '.env.local': 'DB_PASS=super-secret-value\n',
      '.env.example': 'API_KEY=replace-me\n',
      'certs/server.pem': 'mock-cert-fixture-data\n',
      'certs/api.key': 'super-secret-value\n',
    })
    try {
      gitInit(dir)
      const map = await generateRepoMap(dir)
      if (!Number.isInteger(map.skippedSensitiveCount) || map.skippedSensitiveCount < 5) {
        return `repo-map 未统计 skippedSensitiveCount（实为 ${map.skippedSensitiveCount}）`
      }
      const allMapPaths = JSON.stringify([map.entrypoints, map.hotspots, map.reusableModules, map.docIndex])
      if (/\.env\.toml|\.env\.local|server\.pem|api\.key/.test(allMapPaths)) {
        return `repo-map 输出泄露了敏感凭据路径：${allMapPaths}`
      }

      const loc = locateDocuments(dir, { query: 'super-secret-value', scope: 'all' })
      if (!Number.isInteger(loc.skippedSensitiveCount) || loc.skippedSensitiveCount < 5) {
        return `locateDocuments 未统计 skippedSensitiveCount：${JSON.stringify(loc)}`
      }
      if ((loc.slices ?? []).some((s) => isSensitiveCredentialPath(s.relPath))) {
        return `locateDocuments 泄露了敏感文件切片：${JSON.stringify(loc.slices)}`
      }

      const explicitLoc = locateDocuments(dir, { file: '.env.toml' })
      if ((explicitLoc.slices ?? []).length !== 0 || explicitLoc.skippedSensitiveCount !== 1) {
        return `locateDocuments --file .env.toml 未拦截敏感文件：${JSON.stringify(explicitLoc)}`
      }

      const listed = listIndexableDocs(dir, { scope: 'all' })
      if (!Number.isInteger(listed.skippedSensitiveCount) || listed.skippedSensitiveCount < 5) {
        return `listIndexableDocs 未统计 skippedSensitiveCount：${JSON.stringify(listed)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // ── C4b: Tier 1 实盘 4 处无条件 os.tmpdir() 治理 + S1-S2 分片追踪 ───────
  cases.push(['[WaveA-C4b] Tier 1 4 处实盘 os.tmpdir() 治理与 session-state S1-S2 exploreShards 持久化追踪', async () => {
    const { runIterationSuites } = await import('../../kit/skills/dev-iterate/scripts/iterate.mjs')
    const { createGitHubClient } = await import('../../kit/skills/lib/github-client.mjs')
    const { executeGitHubRestWithRetry } = await import('../../kit/skills/lib/platform-http.mjs')
    const { bootstrapEmpty } = await import('../lib/equip-bootstrap.mjs')
    const {
      getExploreShardProgress,
      readSessionState,
      recordExploreShardStatus,
      recordStepState,
      resolveSessionStatePath,
    } = await import('../../kit/skills/lib/session-state.mjs')

    const gitDirRepo = tmpProject({
      'AGENTS.md': '## Dev Profile\n```yaml\nquick-test: node -e "process.exit(0)"\nfull-test: none\nsmoke-verify: none\nmerge-gate: none\n```\n',
      'src/app.mjs': 'export const ok = 1\n',
    })
    const bootDir = mkdtempSync(join(tmpdir(), 'pf-wave-a-boot-'))
    const preGitBootDir = mkdtempSync(join(tmpdir(), 'pf-wave-a-pregit-'))
    const nonGitDir = mkdtempSync(join(tmpdir(), 'pf-wave-a-nogit-'))

    try {
      gitInit(gitDirRepo)
      const gitCommon = resolve(gitDirRepo, '.git')

      // 1. github-client.mjs:57 在 Git 仓内落于 <gitCommonDir>/project-forge-flow/tmp/ 且 finally 清理
      let capturedGhFile = null
      const ghClient = createGitHubClient({
        tier: 'gh-cli',
        cwd: gitDirRepo,
        repo: 'acme/demo',
        runner: async (_bin, args) => {
          const idx = args.indexOf('--body-file')
          if (idx >= 0) capturedGhFile = args[idx + 1]
          return { ok: true, code: 0, stdout: 'https://github.com/acme/demo/issues/42\n', stderr: '' }
        },
      })
      const created = await ghClient.createIssue({ repo: 'acme/demo', title: 't', body: 'hello body' })
      if (!created.ok || !capturedGhFile) return `github-client mock 创建失败：${JSON.stringify(created)}`
      if (!resolve(capturedGhFile).startsWith(resolve(gitCommon, 'project-forge-flow', 'tmp'))) {
        return `github-client 未优先使用 <gitCommonDir>/project-forge-flow/tmp/：${capturedGhFile}`
      }
      if (existsSync(capturedGhFile)) return `github-client 未在 finally 立即清理临时文件：${capturedGhFile}`

      // 2. platform-http.mjs:467 在 Git 仓内落于 <gitCommonDir>/project-forge-flow/tmp/ 且 finally 清理
      let capturedHttpFile = null
      await executeGitHubRestWithRetry({
        channel: 'gh-cli',
        method: 'POST',
        path: '/repos/acme/demo/issues',
        body: { title: 'x' },
        cwd: gitDirRepo,
        runner: async (_bin, args) => {
          const idx = args.indexOf('--input')
          if (idx >= 0) capturedHttpFile = args[idx + 1]
          return { ok: true, code: 0, stdout: '{"number":7}', stderr: '' }
        },
      })
      if (!capturedHttpFile || !resolve(capturedHttpFile).startsWith(resolve(gitCommon, 'project-forge-flow', 'tmp'))) {
        return `platform-http 未优先使用 <gitCommonDir>/project-forge-flow/tmp/：${capturedHttpFile}`
      }
      if (existsSync(capturedHttpFile)) return `platform-http 未在 finally 立即清理临时文件：${capturedHttpFile}`

      // 非 Git 仓优雅回退 os.tmpdir() 且 finally 清理
      let capturedFallbackFile = null
      await executeGitHubRestWithRetry({
        channel: 'gh-cli',
        method: 'POST',
        path: '/repos/acme/demo/issues',
        body: { title: 'y' },
        cwd: nonGitDir,
        runner: async (_bin, args) => {
          const idx = args.indexOf('--input')
          if (idx >= 0) capturedFallbackFile = args[idx + 1]
          return { ok: true, code: 0, stdout: '{"number":8}', stderr: '' }
        },
      })
      if (!capturedFallbackFile || existsSync(capturedFallbackFile)) {
        return `platform-http 非 Git 回退未正确清理：${capturedFallbackFile}`
      }

      // 3. iterate.mjs:272 使用 <gitCommonDir>/project-forge-iterate/tmp/ 且 finally 清理
      const iterRes = await runIterationSuites(gitDirRepo, { isGit: true, gitDir: gitCommon, writeSignals: false })
      if (!iterRes.ok) return `iterate runIterationSuites 失败：${JSON.stringify(iterRes)}`
      const iterTmpRoot = join(gitCommon, 'project-forge-iterate', 'tmp')
      if (existsSync(iterTmpRoot) && readdirSync(iterTmpRoot).length > 0) {
        return `iterate.mjs 未在 finally 清理 <gitCommonDir>/project-forge-iterate/tmp/ 残留：${readdirSync(iterTmpRoot)}`
      }

      // 4. equip-bootstrap.mjs:294 瞬时清理无残留，已有 .git 跳过临时目录
      const beforeBootTmps = new Set(readdirSync(tmpdir()).filter((n) => n.startsWith('pf-boot-gtpl-')))
      const bootRes = bootstrapEmpty(bootDir, { stack: 'universal', name: 'wave-a-boot' })
      if (!bootRes.gitInitialized) return `bootstrapEmpty git init 失败：${JSON.stringify(bootRes)}`
      const afterBootTmps = readdirSync(tmpdir()).filter((n) => n.startsWith('pf-boot-gtpl-') && !beforeBootTmps.has(n))
      if (afterBootTmps.length > 0) {
        return `equip-bootstrap 未在 finally 立即清理 pf-boot-gtpl 临时目录：${JSON.stringify(afterBootTmps)}`
      }
      gitInit(preGitBootDir)
      const preRes = bootstrapEmpty(preGitBootDir, { stack: 'universal', name: 'pre-git' })
      if (preRes.gitInitialized) return '已有 .git 时 bootstrapEmpty 不应重复初始化'

      // 5. session-state.mjs exploreShards 持久化与旧文件向后兼容
      if (typeof recordExploreShardStatus !== 'function' || typeof getExploreShardProgress !== 'function') {
        return 'session-state.mjs 缺少 recordExploreShardStatus / getExploreShardProgress 导出'
      }
      const statePath = resolveSessionStatePath(gitDirRepo)
      mkdirSync(dirname(statePath), { recursive: true })
      writeFileSync(statePath, JSON.stringify({ schemaVersion: 2, steps: { S1: { ok: true } }, triageByTask: {} }), 'utf8')
      const legacyProg = getExploreShardProgress(gitDirRepo)
      if (!Array.isArray(legacyProg.expected) || legacyProg.expected.length !== 0 || legacyProg.allCompleted !== false) {
        return `旧 session-state.json 未归一化 exploreShards：${JSON.stringify(legacyProg)}`
      }

      recordExploreShardStatus(gitDirRepo, { expected: ['architecture-boundaries', 'verification-runtime'] })
      recordExploreShardStatus(gitDirRepo, { shardId: 'architecture-boundaries', summary: 'mapped core modules' })
      // 其他写入不得覆盖 exploreShards
      recordStepState(gitDirRepo, { step: 'S1', ok: true, summary: 'survey done' })
      const midProg = getExploreShardProgress(gitDirRepo)
      if (midProg.completedCount !== 1 || midProg.pending.length !== 1 || midProg.pending[0] !== 'verification-runtime' || midProg.allCompleted) {
        return `exploreShards 半完成状态异常：${JSON.stringify(midProg)}`
      }
      recordExploreShardStatus(gitDirRepo, { shardId: 'verification-runtime', summary: 'verified ci cmds' })
      const doneProg = getExploreShardProgress(gitDirRepo)
      if (!doneProg.allCompleted || doneProg.completedCount !== 2 || doneProg.pending.length !== 0) {
        return `exploreShards 全完成状态异常：${JSON.stringify(doneProg)}`
      }
      const persisted = readSessionState(gitDirRepo)
      if (!persisted?.exploreShards?.completed?.['verification-runtime']?.at) {
        return `session-state.json 未持久化 exploreShards：${JSON.stringify(persisted)}`
      }
      return true
    } finally {
      rmTree(gitDirRepo)
      rmTree(bootDir)
      rmTree(preGitBootDir)
      rmTree(nonGitDir)
    }
  }])

  // ── C4c: 671 条逐字注入只降不增棘轮 + SKILL.md 红线与预算核验 ───────────
  cases.push(['[WaveA-C4c] 671 条逐字注入只降不增棘轮（正反双向）与 dev-explore/dev-review SKILL.md 红线预算', async () => {
    const { evaluateVerbatimInjectionRatchet, VERBATIM_INJECTION_RATCHET_MAX } = await import('./verify-injections.mjs')
    const { INJECTIONS } = await import('./injections-data.mjs')
    const { evaluateKitSkillBudget } = await import('./preflight.mjs')

    if (VERBATIM_INJECTION_RATCHET_MAX !== 628 || VERBATIM_INJECTION_RATCHET_MAX > 671) {
      return `VERBATIM_INJECTION_RATCHET_MAX 应锁定实盘 628（<= 671），实为 ${VERBATIM_INJECTION_RATCHET_MAX}`
    }
    if (typeof evaluateVerbatimInjectionRatchet !== 'function') {
      return 'verify-injections.mjs 缺少 evaluateVerbatimInjectionRatchet 导出'
    }
    const baseRes = evaluateVerbatimInjectionRatchet(INJECTIONS)
    if (!baseRes.ok || baseRes.verbatimCount !== 628) {
      return `实盘 628 条基线棘轮校验失败：${JSON.stringify(baseRes)}`
    }
    const overRes = evaluateVerbatimInjectionRatchet([...INJECTIONS, { id: 'I_SYNTHETIC', file: 'x.mjs', from: 'a', to: 'b', expect: 'x' }])
    if (overRes.ok || overRes.excess !== 1) {
      return `新增第 629 条逐字注入未被棘轮硬阻断：${JSON.stringify(overRes)}`
    }
    const lowerRes = evaluateVerbatimInjectionRatchet(INJECTIONS.slice(0, 627))
    if (!lowerRes.ok || lowerRes.verbatimCount !== 627) {
      return `注销旧逐字注入条目（下降）应允许通过：${JSON.stringify(lowerRes)}`
    }

    const root = resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..')
    for (const skill of ['dev-explore', 'dev-review']) {
      const md = readFileSync(join(root, 'kit', 'skills', skill, 'SKILL.md'), 'utf8')
      if (!/\.env/.test(md) || !/\.pem|\.key|凭据/.test(md)) {
        return `kit/skills/${skill}/SKILL.md 缺少 .env*/凭据文件过滤红线`
      }
      const budget = evaluateKitSkillBudget(skill, md)
      if (!budget.ok || budget.warnings.length > 0) {
        return `kit/skills/${skill}/SKILL.md 超出 KIT_SKILL_WARN_BYTES 预算：${JSON.stringify(budget)}`
      }
    }
    return true
  }])

  // ── R2 回归：doc-locator 空种子剪枝单调上界与 local-issues items/ 漂移探测 ─
  cases.push(['[WaveA-R2] doc-locator 空种子单调上界剪枝保序（含 frontmatter kind:spec 常青文档）与 items/ 漂移探测等价', async () => {
    const { buildContextBrief } = await import('../../kit/skills/lib/context-brief.mjs')
    const { inspectWorkspace } = await import('../../kit/skills/dev-flow/scripts/flow-inspect.mjs')
    const { gitRun } = await import('../../kit/skills/lib/git.mjs')
    const dir = tmpProject({
      'AGENTS.md': '# r2-demo\n\n- 权威设计：[evergreen](docs/evergreen-design.md)\n',
      'docs/evergreen-design.md': '---\nkind: spec\nevergreen: true\n---\n# Evergreen Design\n\n## 核心架构\n常青架构设计。\n',
      'docs/TDD.md': '# TDD\n\n## 系统架构\n基础架构说明。\n',
      'docs/specs/a-spec.md': '# Spec A\n\n## 接口设计\n规格内容。\n',
      'docs/adr/001.md': '# ADR 001\n\n## 决策\n决策一。\n',
      'docs/adr/002.md': '# ADR 002\n\n## 决策\n决策二。\n',
      '.github/CODEOWNERS': '* @acme\n',
    })
    try {
      gitInit(dir, { branch: 'main' })
      const b3 = buildContextBrief(dir, { limit: 3 }); const b10 = buildContextBrief(dir, { limit: 10 })
      const top3 = (b3.relatedSlices ?? []).map((s) => s.relPath); const fullTop3 = (b10.relatedSlices ?? []).slice(0, 3).map((s) => s.relPath)
      if (!top3.includes('docs/evergreen-design.md')) return `空种子剪枝漏掉 frontmatter kind:spec 常青文档：top3=${JSON.stringify(top3)} fullTop3=${JSON.stringify(fullTop3)}`
      if (JSON.stringify(top3) !== JSON.stringify(fullTop3)) return `limit=3 与 limit=10 前 3 不一致：top3=${JSON.stringify(top3)} fullTop3=${JSON.stringify(fullTop3)}`
      await gitRun(dir, ['remote', 'add', 'origin', 'https://github.com/acme/r2-demo.git'])
      const cleanInsp = await inspectWorkspace(dir, { probeAuth: false })
      if ((cleanInsp.driftWarnings ?? []).some((w) => w.code === 'WARN_UNMIGRATED_LOCAL_ISSUES')) return `无本地工单误报：${JSON.stringify(cleanInsp.driftWarnings)}`
      const itemsDir = join(dir, '.git', 'project-forge-flow', 'issues', 'items')
      mkdirSync(itemsDir, { recursive: true })
      writeFileSync(join(itemsDir, '1.json'), JSON.stringify({ number: 1, title: 'local bug', state: 'OPEN' }), 'utf8')
      const driftInsp = await inspectWorkspace(dir, { probeAuth: false })
      if (!(driftInsp.driftWarnings ?? []).some((w) => w.code === 'WARN_UNMIGRATED_LOCAL_ISSUES')) return `仅 items/ 无 index.json 未检出漂移：${JSON.stringify(driftInsp.driftWarnings)}`
      return true
    } finally { rmTree(dir) }
  }])
}
