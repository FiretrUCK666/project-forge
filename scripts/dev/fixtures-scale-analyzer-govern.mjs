/**
 * fixtures-scale-analyzer-govern.mjs —— Slice E10A（`scale-analyzer-govern-deentropy`）C1–C6 全量正反双向行为与性能断言。
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import * as docFacts from '../../kit/skills/lib/doc-facts.mjs'
import * as featureMapMod from '../../kit/skills/lib/feature-map.mjs'
import * as importGraph from '../../kit/skills/lib/import-graph.mjs'
import { extractSourceFileDocSummary } from '../../kit/skills/lib/module-doc-extract.mjs'
import { classifyTestFileTier, detectTestTierMetadata } from '../../kit/skills/lib/profile-sniffer.mjs'
import {
  analyzeRepoStatic, readAnalysisCacheOnlySync, resolveAnalysisCachePath,
} from '../../kit/skills/lib/static-analyzer.mjs'
import { extractTimelineEvidence } from '../../kit/skills/lib/static-evidence.mjs'
import { extractErdEvidence } from '../../kit/skills/lib/static-evidence-erd.mjs'
import * as staticGates from '../../kit/skills/lib/static-gates.mjs'
import * as staticGatesLexer from '../../kit/skills/lib/static-gates-lexer.mjs'
import { layoutTimelineDiagram, selectTimelineWindow } from '../../kit/skills/lib/visual-layout-charts.mjs'
import { buildClientDiagramsScript } from '../../kit/skills/lib/visual-render-client-diagrams.mjs'
import { auditFilesStreaming, auditHygiene, walkFiles } from '../../kit/skills/dev-govern/scripts/govern-checks.mjs'
import { runReconcileVerifyToolsAudit } from '../../kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs'
import { auditDocs } from '../../kit/skills/dev-govern/scripts/govern-docs.mjs'
import { auditTests } from '../../kit/skills/dev-govern/scripts/govern-tests.mjs'
import { handleAudit } from '../../kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs'
import { handleSync } from '../../kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs'
import * as preflightMod from './preflight.mjs'
import { gitCommitFast, gitInit, rmTree, tmpProject } from './fixtures-helpers.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

function makeLargeCodeText(linesCount, bodyLine = 'export const v = 1') {
  const arr = []
  for (let i = 0; i < linesCount; i += 1) arr.push(`export function fn_${i}(x) { if (x > ${i}) return x + ${i}; return ${i}; }`)
  if (bodyLine) arr.push(bodyLine)
  return `${arr.join('\n')}\n`
}

export function registerScaleAnalyzerGovernCases(cases) {
  // C1: 反向 O(1) 导入索引、setup.py/setup.cfg、子目录 Cargo workspace 与 10k+ 文件 / 275 包根性能回归
  cases.push(['scale-analyzer-govern-c1: 反向 O(1) 索引、setup.py/setup.cfg、子目录 Cargo workspace 与 10k+ 文件性能回归', () => {
    const igSrc = readFileSync(join(ROOT, 'kit/skills/lib/import-graph.mjs'), 'utf8')
    if (/\bfunction\s+addUniq\b/.test(igSrc)) {
      throw new Error('import-graph.mjs still defines linear addUniq')
    }
    if (typeof importGraph.extractImportSpecifiers !== 'function'
      || typeof importGraph.buildModuleResolutionIndex !== 'function'
      || typeof importGraph.resolveImportWithIndex !== 'function') {
      throw new Error('import-graph.mjs missing O(1) index exports')
    }

    const dir = tmpProject({
      'py/legacy/setup.py': 'from setuptools import setup\nsetup(name="legacy")\n',
      'py/legacy/legacy/util.py': 'def ok(): return 1\n',
      'py/legacy/legacy/main.py': 'from legacy.util import ok\nimport requests\n',
      'py/cfgpkg/setup.cfg': '[metadata]\nname = cfgpkg\n',
      'py/cfgpkg/src/cfgpkg/core.py': 'X = 1\n',
      'py/cfgpkg/src/cfgpkg/app.py': 'from cfgpkg.core import X\n',
      'rust/Cargo.toml': '[workspace]\nmembers = ["crates/*"]\nexclude = ["crates/ignored"]\n',
      'rust/crates/core-lib/Cargo.toml': '[package]\nname = "core-lib"\nversion = "0.1.0"\n',
      'rust/crates/core-lib/src/lib.rs': 'pub fn hello() {}\n',
      'rust/crates/app/Cargo.toml': '[package]\nname = "app"\nversion = "0.1.0"\n',
      'rust/crates/app/src/main.rs': 'use core_lib::hello;\nuse serde::Serialize;\nfn main() { hello(); }\n',
      'rust/crates/ignored/Cargo.toml': '[package]\nname = "ignored"\nversion = "0.1.0"\n',
      'rust/crates/ignored/src/lib.rs': 'pub fn skip() {}\n',
    })
    try {
      const files = [
        'py/legacy/setup.py', 'py/legacy/legacy/util.py', 'py/legacy/legacy/main.py',
        'py/cfgpkg/setup.cfg', 'py/cfgpkg/src/cfgpkg/core.py', 'py/cfgpkg/src/cfgpkg/app.py',
        'rust/Cargo.toml', 'rust/crates/core-lib/Cargo.toml', 'rust/crates/core-lib/src/lib.rs',
        'rust/crates/app/Cargo.toml', 'rust/crates/app/src/main.rs',
        'rust/crates/ignored/Cargo.toml', 'rust/crates/ignored/src/lib.rs',
      ]
      const ws = importGraph.resolveWorkspaceImportContext(dir, files)
      if (!Array.isArray(ws.pyRoots) || !ws.pyRoots.includes('py/legacy') || !ws.pyRoots.includes('py/cfgpkg')) {
        throw new Error(`pyRoots missing setup.py/setup.cfg dirs: ${JSON.stringify(ws.pyRoots)}`)
      }
      if (!ws.rustCrates?.byName?.has('core_lib') || ws.rustCrates?.byName?.has('ignored')) {
        throw new Error(`subdir Cargo workspace members/exclude mismatch: ${JSON.stringify([...(ws.rustCrates?.byName?.keys() ?? [])])}`)
      }
      const fileSet = new Set(files)
      const modIdx = importGraph.buildModuleResolutionIndex(fileSet, ws)
      const pyImps = importGraph.extractImportSpecifiers('py/legacy/legacy/main.py', readFileSync(join(dir, 'py/legacy/legacy/main.py'), 'utf8'))
      if (importGraph.resolveImportWithIndex('py/legacy/legacy/main.py', pyImps[0], modIdx, ws) !== 'py/legacy/legacy/util.py') {
        throw new Error('setup.py Python import did not resolve')
      }
      if (importGraph.resolveImportWithIndex('py/legacy/legacy/main.py', pyImps[1], modIdx, ws) !== null) {
        throw new Error('external Python import requests must resolve to null')
      }
      const rsImps = importGraph.extractImportSpecifiers('rust/crates/app/src/main.rs', readFileSync(join(dir, 'rust/crates/app/src/main.rs'), 'utf8'))
      if (importGraph.resolveImportWithIndex('rust/crates/app/src/main.rs', rsImps[0], modIdx, ws) !== 'rust/crates/core-lib/src/lib.rs') {
        throw new Error('subdir Cargo workspace cross-crate import failed')
      }
      if (importGraph.resolveImportWithIndex('rust/crates/app/src/main.rs', rsImps[1], modIdx, ws) !== null) {
        throw new Error('external Rust crate must resolve to null')
      }

      // 兼容懒 candidates getter
      const archImps = importGraph.extractImportsForArch('py/legacy/legacy/main.py', 'from legacy.util import ok\n', ws)
      if (!Array.isArray(archImps[0]?.candidates) || !archImps[0].candidates.includes('py/legacy/legacy/util.py')) {
        throw new Error(`extractImportsForArch lazy candidates broken: ${JSON.stringify(archImps[0]?.candidates)}`)
      }

      // 10,000+ 文件 / 275 跨生态包根模拟性能回归（< 2000ms）
      const bigFiles = []
      const pyRoots = []
      const jvmRoots = []
      const nodeRoots = []
      const tsPkgs = new Map()
      for (let p = 0; p < 100; p += 1) {
        const pr = `py/svc_${p}`
        pyRoots.push(pr)
        for (let k = 0; k < 40; k += 1) bigFiles.push(`${pr}/src/pkg_${p}/mod_${k}.py`)
      }
      for (let j = 0; j < 100; j += 1) {
        const jr = `jvm/svc_${j}`
        jvmRoots.push(jr)
        for (let k = 0; k < 35; k += 1) bigFiles.push(`${jr}/src/main/java/com/acme/s${j}/Cls${k}.java`)
      }
      for (let n = 0; n < 75; n += 1) {
        const nr = `packages/web_${n}`
        nodeRoots.push(nr)
        tsPkgs.set(`@acme/web_${n}`, { dirRel: nr, entryCandidates: [`${nr}/src/index.ts`] })
        bigFiles.push(`${nr}/src/index.ts`)
        for (let k = 0; k < 39; k += 1) bigFiles.push(`${nr}/src/f_${k}.ts`)
      }
      const bigSet = new Set(bigFiles)
      const bigWs = {
        goModules: [{ mod: 'example.com/mono', dirRel: '' }],
        pkgRoots: [...pyRoots, ...jvmRoots, ...nodeRoots],
        pyRoots,
        jvmRoots,
        nodeRoots,
        rustCrates: { byName: new Map(), byDir: [] },
        tsWorkspace: { packages: tsPkgs, tsconfigs: [] },
      }
      const t0 = performance.now()
      const bigIdx = importGraph.buildModuleResolutionIndex(bigSet, bigWs)
      let resolvedCount = 0
      for (let i = 0; i < 100; i += 1) {
        const pyT = importGraph.resolveImportWithIndex(`py/svc_${i}/src/pkg_${i}/mod_0.py`, { specifier: `pkg_${i}.mod_1` }, bigIdx, bigWs)
        if (pyT === `py/svc_${i}/src/pkg_${i}/mod_1.py`) resolvedCount += 1
        const pyExt = importGraph.resolveImportWithIndex(`py/svc_${i}/src/pkg_${i}/mod_0.py`, { specifier: 'external_pkg.foo' }, bigIdx, bigWs)
        if (pyExt !== null) throw new Error('external python spec matched local file')
        const jvmT = importGraph.resolveImportWithIndex(`jvm/svc_${i}/src/main/java/com/acme/s${i}/Cls0.java`, { specifier: `com.acme.s${i}.Cls1` }, bigIdx, bigWs)
        if (jvmT === `jvm/svc_${i}/src/main/java/com/acme/s${i}/Cls1.java`) resolvedCount += 1
        const jvmExt = importGraph.resolveImportWithIndex(`jvm/svc_${i}/src/main/java/com/acme/s${i}/Cls0.java`, { specifier: 'org.external.Missing' }, bigIdx, bigWs)
        if (jvmExt !== null) throw new Error('external jvm spec matched local file')
      }
      for (let n = 0; n < 75; n += 1) {
        const tsT = importGraph.resolveImportWithIndex(`packages/web_${n}/src/f_0.ts`, { specifier: `@acme/web_${n}/f_1` }, bigIdx, bigWs)
        if (tsT === `packages/web_${n}/src/f_1.ts`) resolvedCount += 1
      }
      const elapsedMs = performance.now() - t0
      if (bigSet.size < 10000 || resolvedCount !== 275 || elapsedMs >= 2000) {
        throw new Error(`scale regression failed: files=${bigSet.size}, resolved=${resolvedCount}, elapsedMs=${Math.round(elapsedMs)}`)
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // C2: govern-checks.mjs 零全仓 analyzeRepoStatic 回退 + readAnalysisCacheOnlySync({ includeGraph: false })
  cases.push(['scale-analyzer-govern-c2: govern-checks 零全仓回退、<=800L 与 includeGraph:false 零建图直读缓存', async () => {
    const gcSrc = readFileSync(join(ROOT, 'kit/skills/dev-govern/scripts/govern-checks.mjs'), 'utf8')
    if (/\banalyzeRepoStatic\b/.test(gcSrc)) {
      throw new Error('govern-checks.mjs must not import or call analyzeRepoStatic')
    }
    const gcLines = staticGates.countTextLines(gcSrc)
    if (gcLines > 800) {
      throw new Error(`govern-checks.mjs exceeded 800 lines: ${gcLines}`)
    }

    const dir = tmpProject({
      'sub/big.mjs': makeLargeCodeText(820, 'export const rev = 1'),
      'other/small.mjs': 'export const ok = 1\n',
    })
    gitInit(dir)
    gitCommitFast(dir, 'feat: rev 1')
    try {
      // 冷仓仅 1 次提交 -> 不触发 churn escalation
      const filesCold1 = walkFiles(dir, 'sub')
      const findings1 = []
      await auditHygiene(dir, dir, true, filesCold1, 'main', {}, findings1, {})
      if (!findings1.some((f) => f.id === 'hygiene.god-file.sub/big.mjs')) {
        throw new Error('expected hygiene.god-file for oversized sub/big.mjs')
      }
      if (findings1.some((f) => f.id === 'hygiene.god-file-churn-escalation.sub/big.mjs')) {
        throw new Error('1-commit oversized file should not trigger churn escalation')
      }

      // 再提交 2 次（累计 3 次）-> 冷仓定点 git log 触发 churn escalation
      writeFileSync(join(dir, 'sub/big.mjs'), makeLargeCodeText(820, 'export const rev = 2'), 'utf8')
      gitCommitFast(dir, 'feat: rev 2')
      writeFileSync(join(dir, 'sub/big.mjs'), makeLargeCodeText(820, 'export const rev = 3'), 'utf8')
      gitCommitFast(dir, 'feat: rev 3')

      const findingsCold3 = []
      await auditHygiene(dir, dir, true, walkFiles(dir, 'sub'), 'main', {}, findingsCold3, {})
      if (!findingsCold3.some((f) => f.id === 'hygiene.god-file-churn-escalation.sub/big.mjs')) {
        throw new Error(`cold targeted git log missed churn escalation: ${JSON.stringify(findingsCold3.map((f) => f.id))}`)
      }

      // 构建热缓存并验证 readAnalysisCacheOnlySync({ includeGraph: false }) 零建图直读 churn
      await analyzeRepoStatic(dir, { useCache: true })
      const cachePath = resolveAnalysisCachePath(dir)
      if (!readFileSync(cachePath, 'utf8')) throw new Error('expected analysis cache file')
      const noGraph = readAnalysisCacheOnlySync(dir, { includeGraph: false })
      if (!noGraph.cacheHit || noGraph.nodes.length !== 0 || Number(noGraph.churn?.['sub/big.mjs']?.commits ?? 0) < 3) {
        throw new Error(`includeGraph:false mismatch: ${JSON.stringify({ hit: noGraph.cacheHit, nodes: noGraph.nodes.length, churn: noGraph.churn })}`)
      }
      const withGraph = readAnalysisCacheOnlySync(dir)
      if (!withGraph.cacheHit || withGraph.nodes.length < 2) {
        throw new Error(`default includeGraph:true should still build nodes: ${withGraph.nodes.length}`)
      }

      const findingsHot = []
      await auditHygiene(dir, dir, true, walkFiles(dir, 'sub'), 'main', {}, findingsHot, {})
      if (!findingsHot.some((f) => f.id === 'hygiene.god-file-churn-escalation.sub/big.mjs')) {
        throw new Error('hot cache missed churn escalation')
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // C3: 单源 ASSERTION_RE、大小写敏感 TEST_FILE_RE、单源 isExplicitTestFileName、Rust tests/ 分层、Go 子模块自导入豁免、do-not-edit & mock_*
  cases.push(['scale-analyzer-govern-c3: 单源断言、TEST_FILE_RE 大小写、Rust tests 分层、Go 自模块豁免与 do-not-edit/mock 过滤', async () => {
    // 1) TEST_FILE_RE 大小写精准判定
    for (const prod of ['src/RateLimit.java', 'src/Audit.java', 'src/Exit.java', 'src/Permit.kt', 'src/Commit.cs', 'src/Unit.swift', 'Docs/Specs/demo.MD', 'docs/spec/foo_test.MD', 'README.MD']) {
      if (staticGates.TEST_FILE_RE.test(prod)) throw new Error(`TEST_FILE_RE false positive on ${prod}`)
    }
    for (const testP of ['src/RateLimitTest.java', 'src/RateLimitTests.java', 'src/OrderIT.java', 'src/OrderIT.kt', 'pkg/Tests/App.ts', 'pkg/TEST/helper.py', 'src/foo.test.ts', 'src/test_bar.py']) {
      if (!staticGates.TEST_FILE_RE.test(testP)) throw new Error(`TEST_FILE_RE false negative on ${testP}`)
    }

    // 2) 单源 ASSERTION_RE（仅在 static-gates-lexer.mjs 定义）与 require.resolve/context 拒判
    const sgSrc = readFileSync(join(ROOT, 'kit/skills/lib/static-gates.mjs'), 'utf8')
    if (/\bexport\s+const\s+ASSERTION_RE\s*=/.test(sgSrc)) {
      throw new Error('static-gates.mjs must re-export ASSERTION_RE instead of redefining it')
    }
    if (staticGates.ASSERTION_RE !== staticGatesLexer.ASSERTION_RE) {
      throw new Error('ASSERTION_RE is not single-sourced between static-gates.mjs and static-gates-lexer.mjs')
    }
    for (const pos of ['require.NoError(t, err)', 'require.Equal(t, 1, x)', 'assert.Equal(t, a, b)', 'expectLogic(foo)', 'assertOutput(res)', 'AssertState(s)']) {
      if (!staticGates.hasBehavioralAssertion(pos)) throw new Error(`hasBehavioralAssertion missed valid assertion: ${pos}`)
    }
    for (const neg of ["const fs = require('fs')", "const p = require.resolve('fs')", "const ctx = require.context('./', false)", "test('empty', () => { const x = 1 })"]) {
      if (staticGates.hasBehavioralAssertion(neg)) throw new Error(`hasBehavioralAssertion false positive on: ${neg}`)
    }

    // 3) 单源 isExplicitTestFileName 排除 .setup./.helper./.fixture.
    if (typeof staticGates.isExplicitTestFileName !== 'function') {
      throw new Error('static-gates.mjs must export isExplicitTestFileName')
    }
    for (const sup of ['auth.setup.ts', 'db.helper.test.ts', 'seed.helpers.js', 'user.fixture.ts', 'data.fixtures.mjs']) {
      if (staticGates.isExplicitTestFileName(sup, 0)) throw new Error(`isExplicitTestFileName should exclude support file ${sup}`)
    }
    if (staticGates.isExplicitTestFileName('RateLimit.java', 0) || !staticGates.isExplicitTestFileName('RateLimitTest.java', 0) || !staticGates.isExplicitTestFileName('OrderIT.java', 0)) {
      throw new Error('isExplicitTestFileName Java/IT case sensitivity mismatch')
    }
    const gtSrc = readFileSync(join(ROOT, 'kit/skills/dev-govern/scripts/govern-tests.mjs'), 'utf8')
    if (/const\s+isExplicitTestFile\s*=\s*\/\\/.test(gtSrc)) {
      throw new Error('govern-tests.mjs must reuse single-source isExplicitTestFileName')
    }

    // 4) Rust 子目录 Cargo.toml & */tests/*.rs -> integration
    const rustDir = tmpProject({
      'crates/engine/Cargo.toml': '[package]\nname = "engine"\nversion = "0.1.0"\n',
      'crates/engine/tests/int_test.rs': '#[test]\nfn it_works() { assert_eq!(1, 1); }\n',
      'services/api/go.mod': 'module example.com/org/api\ngo 1.22\n',
    })
    try {
      const meta = detectTestTierMetadata(rustDir, ['crates/engine/Cargo.toml', 'crates/engine/tests/int_test.rs', 'services/api/go.mod'])
      if (!meta.hasCargo || !meta.hasGoMod) throw new Error(`detectTestTierMetadata missed subdir manifests: ${JSON.stringify(meta)}`)
      const cls1 = classifyTestFileTier('crates/engine/tests/int_test.rs', '', meta)
      const cls2 = classifyTestFileTier('crates/engine/tests/int_test.rs', '', null)
      if (cls1.tier !== 'integration' || cls2.tier !== 'integration') {
        throw new Error(`Rust */tests/*.rs should classify as integration: ${JSON.stringify({ cls1, cls2 })}`)
      }
    } finally {
      rmTree(rustDir)
    }

    // 5) Go 子模块自导入豁免 + 跨模块禁引仍拦截 + 单根仓禁引仍拦截
    const goDir = tmpProject({
      'go.work': 'go 1.22\nuse (\n  ./services/billing\n  ./services/secret\n)\n',
      'services/billing/go.mod': 'module example.com/org/billing\ngo 1.22\n',
      'services/billing/pkg/calc/calc.go': 'package calc\nfunc Add(a, b int) int { return a + b }\n',
      'services/billing/cmd/main.go': 'package main\nimport "example.com/org/billing/pkg/calc"\nfunc main() { _ = calc.Add(1, 2) }\n',
      'services/billing/cmd/bad.go': 'package main\nimport "example.com/org/secret/pkg/key"\nfunc bad() { _ = key.Val }\n',
      'services/secret/go.mod': 'module example.com/org/secret\ngo 1.22\n',
      'services/secret/pkg/key/key.go': 'package key\nconst Val = 1\n',
    })
    try {
      const okRes = staticGates.evaluateArchRules(goDir, ['services/billing/cmd/main.go'], ['services/billing/** -> **/pkg/**'])
      if (!okRes.ok) throw new Error(`Go submodule self-import should be exempt: ${JSON.stringify(okRes.violations)}`)
      const badRes = staticGates.evaluateArchRules(goDir, ['services/billing/cmd/bad.go'], ['services/billing/** -> **/pkg/**'])
      if (badRes.ok || badRes.violations.length === 0) throw new Error('Go cross-submodule forbidden import must be blocked')
    } finally {
      rmTree(goDir)
    }

    const singleGoDir = tmpProject({
      'go.mod': 'module example.com/app\ngo 1.22\n',
      'internal/secret/s.go': 'package secret\nconst K = 1\n',
      'cmd/app/main.go': 'package main\nimport "example.com/app/internal/secret"\nfunc main() { _ = secret.K }\n',
    })
    try {
      const singleBad = staticGates.evaluateArchRules(singleGoDir, ['cmd/app/main.go'], ['cmd/** -> internal/secret/**'])
      if (singleBad.ok || singleBad.violations.length === 0) throw new Error('Single-root Go arch-rule violation must be blocked')
    } finally {
      rmTree(singleGoDir)
    }

    // 6) do-not-edit 在 govern-checks & govern-docs 统一生效 + mock_* 过滤
    if (typeof staticGates.isDoNotEditPath !== 'function') throw new Error('static-gates.mjs must export isDoNotEditPath')
    const govDir = tmpProject({
      'README.md': '# Demo\n',
      'AGENTS.md': '# Demo\n\n## Dev Profile\n\n```yaml\nquick-test: none\nfull-test: none\nsmoke-verify: none\nmerge-gate: none\narch-rules: none\nhigh-risk: none\ndo-not-edit: vendor/, docs/legacy/\n```\n',
      'docs/TDD.md': '# TDD\n\n## 1. 架构\n\n仅包含 `src/` 模块。\n\n## 2. 模块与边界\n\n`src/app.js` 负责主逻辑。\n\n## 3. 数据流与状态\n\n输入经校验输出。\n\n## 4. 关键不变量\n\n零外部依赖。\n',
      'docs/legacy/broken.md': '[dead](./missing-file.md)\n\n```mermaid\nflowchart LR\n  A["这是一个超级超级超级超级超级超级长的中文标题测试超过十二个全角字符"] --> B["结束"]\n```\n',
      'vendor/bad.js': 'const f = new Function("return 1")\nfetch("https://example.com")\n',
      'src/mock_helper.js': 'export function runMock() { const f = new Function("return 1"); return fetch("https://example.com") }\n',
      'src/app.js': 'export function mock_fetch_stub() { return fetch("https://example.com") }\nexport function realProd(x) { return new Function("return " + x)() }\n',
      'tests/db.setup.ts': 'export const dbUrl = "sqlite://mem"\n',
    })
    try {
      const devProfile = { 'do-not-edit': ['vendor/', 'docs/legacy/'], 'quick-test': [], 'full-test': [], 'smoke-verify': [], 'merge-gate': [] }
      const files = walkFiles(govDir)
      const findings = []
      await auditFilesStreaming({
        workRoot: govDir, mainRoot: govDir, isGit: false, files,
        categories: ['security', 'perf', 'hygiene'], trackedSet: new Set(), defaultBranch: 'main', devProfile, findings, opts: {},
      })
      await auditDocs(govDir, false, files, devProfile, 'main', '', { hasHighRiskKey: false }, findings, { allDocs: true })
      auditTests(govDir, files, devProfile, { hasQuickKey: true, hasFullKey: true }, findings)

      if (findings.some((f) => f.file.startsWith('vendor/') || f.file.startsWith('docs/legacy/'))) {
        throw new Error(`do-not-edit paths leaked into findings: ${JSON.stringify(findings.filter((f) => f.file.startsWith('vendor/') || f.file.startsWith('docs/legacy/')))}`)
      }
      if (findings.some((f) => f.file === 'src/mock_helper.js')) {
        throw new Error(`mock_* file should be skipped: ${JSON.stringify(findings.filter((f) => f.file === 'src/mock_helper.js'))}`)
      }
      if (findings.some((f) => f.id.startsWith('perf.network-no-timeout.src/app.js'))) {
        throw new Error('mock_fetch_stub function body should be skipped by perf scan')
      }
      if (!findings.some((f) => f.id.startsWith('sec.dynamic-exec.src/app.js'))) {
        throw new Error('real prod dynamic exec in src/app.js must still be caught')
      }
      if (findings.some((f) => f.id === 'tests.zero-assertion.tests/db.setup.ts')) {
        throw new Error('tests/db.setup.ts should not trigger tests.zero-assertion')
      }
    } finally {
      rmTree(govDir)
    }
    return true
  }])

  // C4: sanitizeFeatureEntry 保留显式 ASCII id、GENERIC_BARE_ID_SET、verify-tools sync 净度、单源 findCommandMissingNodeScripts 与 module-doc-extract
  cases.push(['scale-analyzer-govern-c4: feature-map 净度与 ID 保护、单源 CWD 脚本校验与 module-doc-extract 断词', async () => {
    // 1) sanitizeFeatureEntry 保留显式合法 ASCII id，deriveFeatureId 避免裸通用词碰撞
    const preserved = featureMapMod.sanitizeFeatureEntry({ id: 'api', name: 'API', entrypoints: ['src/api/server.ts'], modules: ['src/api/server.ts'], verificationTools: [] })
    if (preserved.id !== 'api') throw new Error(`sanitizeFeatureEntry mutated explicit ASCII id "api" -> "${preserved.id}"`)
    for (const [bare, p1, p2] of [
      ['__init__', 'pkg/orders/__init__.py', 'pkg/users/__init__.py'],
      ['src', 'pkg/orders/src.ts', 'pkg/users/src.ts'],
      ['app', 'pkg/orders/app.py', 'pkg/users/app.py'],
      ['run', 'pkg/orders/run.py', 'pkg/users/run.py'],
      ['api', 'pkg/orders/api.ts', 'pkg/users/api.ts'],
    ]) {
      const a = featureMapMod.deriveFeatureId(bare, p1)
      const b = featureMapMod.deriveFeatureId(bare, p2)
      if (a === bare || b === bare || a === b) throw new Error(`GENERIC_BARE_ID_SET collision for ${bare}: ${a} vs ${b}`)
    }

    // 2) module-doc-extract: 跳表格/代码块、剥 Javadoc 标签、词边界截断
    const javaDoc = [
      '/**',
      ' * | ColA | ColB |',
      ' * | --- | --- |',
      ' * Handles {@code OrderRequest} via {@link PaymentService#charge} with {@literal a < b} checks across distributed billing pipeline workers without breaking boundaries.',
      ' */',
      'public class OrderHandler {}',
    ].join('\n')
    const sum = extractSourceFileDocSummary('OrderHandler.java', javaDoc)
    if (!sum || sum.includes('|') || sum.includes('{@code') || sum.includes('{@link') || sum.includes('{@literal')) {
      throw new Error(`module-doc-extract leaked table or javadoc tag: ${JSON.stringify(sum)}`)
    }
    if (!sum.includes('OrderRequest') || !sum.includes('PaymentService#charge')) {
      throw new Error(`module-doc-extract dropped javadoc inner content: ${JSON.stringify(sum)}`)
    }
    if (sum.endsWith('…')) {
      const beforeEllipsis = sum.slice(0, -1)
      // 确认没有半截英文单词截断（检查原始全文紧接字符不是字母）
      const cleanFull = 'Handles OrderRequest via PaymentService#charge with a < b checks across distributed billing pipeline workers without breaking boundaries'
      if (cleanFull.startsWith(beforeEllipsis) && /[A-Za-z]/.test(cleanFull[beforeEllipsis.length] ?? '') && /[A-Za-z]$/.test(beforeEllipsis)) {
        throw new Error(`module-doc-extract cut mid-word: ${JSON.stringify(sum)}`)
      }
    }

    // 3) 单源 findCommandMissingNodeScripts 支持 cd <subdir> && node ... 与拦截越界逃逸
    if (typeof docFacts.findCommandMissingNodeScripts !== 'function') {
      throw new Error('doc-facts.mjs must export findCommandMissingNodeScripts')
    }
    const dir = tmpProject({
      'package.json': JSON.stringify({ name: 'demo', scripts: { test: 'cd frontend && node scripts/check.mjs' } }),
      'frontend/scripts/check.mjs': 'console.log("ok")\n',
      'src/orders/index.mjs': 'export function createOrder() { return 1 }\n',
      'src/no-doc/bare.mjs': 'export const x = 1\n',
    })
    try {
      const okScripts = docFacts.findCommandMissingNodeScripts(dir, 'cd frontend && node scripts/check.mjs')
      if (okScripts.length !== 0) throw new Error(`valid cd+node script flagged missing: ${JSON.stringify(okScripts)}`)
      const evalScripts = docFacts.findCommandMissingNodeScripts(dir, 'node -e "console.log(\'fake.mjs\')"')
      if (evalScripts.length !== 0) throw new Error(`node -e flagged as script: ${JSON.stringify(evalScripts)}`)
      const missScripts = docFacts.findCommandMissingNodeScripts(dir, 'cd frontend && node scripts/nope.mjs')
      if (missScripts.length === 0) throw new Error('missing cd+node script not detected')
      const escapeScripts = docFacts.findCommandMissingNodeScripts(dir, 'cd .. && node evil.mjs')
      if (escapeScripts.length === 0) throw new Error('outside repo cd .. escape not detected')

      // verify-tools sync 清理悬空/自环 dependsOn 且零机械占位，audit + reconcile 双处零僵尸
      const prefill = featureMapMod.prefillFeatureMapFromRepoMap(dir, {
        featureMap: [
          { feature: 'orders', source: 'src/orders/index.mjs', symbols: ['createOrder'] },
          { feature: 'bare', source: 'src/no-doc/bare.mjs' },
        ],
        businessFlows: { flows: [{ surface: 'cli', name: 'bare', entry: 'src/no-doc/bare.mjs', source: 'src/no-doc/bare.mjs' }] },
        featureTopology: {
          dependsOnByFeatureId: {
            'orders-index': ['orders-index', 'nonexistent-ghost'],
            bare: ['orders-index'],
          },
        },
      }, { write: true })
      for (const f of prefill.featureMap.features) {
        if ((f.dependsOn ?? []).includes('nonexistent-ghost') || (f.dependsOn ?? []).includes(f.id)) {
          throw new Error(`dangling or self-loop dependsOn leaked: ${JSON.stringify(f)}`)
        }
        for (const bf of f.businessFlows ?? []) {
          if (/^\[(?:cli|job|route|ui|api)\]\s+/.test(bf) || /主入口\s*\(/.test(bf)) {
            throw new Error(`mechanical placeholder leaked into businessFlows: ${JSON.stringify(bf)}`)
          }
        }
      }

      // 注入 cd frontend && node scripts/check.mjs 验证工具并检查 audit 与 reconcile 两处零误报
      const fm = featureMapMod.readFeatureMap(dir)
      fm.features[0].verificationTools.push({
        id: 'verify-frontend-cwd', kind: 'command', command: 'cd frontend && node scripts/check.mjs',
        scriptPath: null, riskLevel: 'medium', triggerHints: ['frontend'],
      })
      featureMapMod.writeFeatureMap(dir, fm)
      const roots = { workTreeRoot: dir, mainRoot: dir, gitDir: null }
      const auditRes = await handleAudit({ json: false }, roots)
      if (!auditRes.schema.ok || auditRes.zombies.length > 0 || auditRes.placeholderDescriptions.length > 0) {
        throw new Error(`verify-tools audit failed on clean synced map: ${JSON.stringify({ schema: auditRes.schema, zombies: auditRes.zombies, ph: auditRes.placeholderDescriptions })}`)
      }
      const recFindings = []
      const recRes = await runReconcileVerifyToolsAudit(dir, dir, null, recFindings, (arr, item) => arr.push(item))
      if (recRes.zombies.length > 0) {
        throw new Error(`reconcile misreported cd+node script as zombie: ${JSON.stringify(recRes.zombies)}`)
      }

      // handleSync 真实运行测试
      const syncDir = tmpProject({
        'src/alpha.mjs': 'export function runAlpha() { return 1 }\n',
      })
      try {
        const syncRes = await handleSync({ json: false }, { workTreeRoot: syncDir, mainRoot: syncDir, gitDir: null })
        if (!syncRes.ok) throw new Error('handleSync failed')
        const syncAudit = await handleAudit({ json: false }, { workTreeRoot: syncDir, mainRoot: syncDir, gitDir: null })
        if (!syncAudit.schema.ok || syncAudit.topologyErrors.length > 0 || syncAudit.placeholderDescriptions.length > 0) {
          throw new Error(`handleSync output failed self-audit: ${JSON.stringify({ schema: syncAudit.schema, topo: syncAudit.topologyErrors, ph: syncAudit.placeholderDescriptions })}`)
        }
      } finally {
        rmTree(syncDir)
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // C5: ERD 0 关系不激活 + migrations 优先于 deploy + 浅克隆 CHANGELOG.md 时间线降级与 sourceMode 透传
  cases.push(['scale-analyzer-govern-c5: ERD 零空壳与目录优先级、浅克隆 CHANGELOG 时间线降级与 sourceMode 透传', () => {
    // 1) ERD 0 关系孤立表不激活
    const dir = tmpProject({
      'db/isolated.sql': 'CREATE TABLE users (id INT PRIMARY KEY, name TEXT);\nCREATE TABLE logs (id INT PRIMARY KEY, msg TEXT);\n',
    })
    try {
      const isoErd = extractErdEvidence(dir, ['db/isolated.sql'])
      if (isoErd.active) throw new Error(`0-relation isolated ERD should be inactive: ${JSON.stringify(isoErd)}`)
    } finally {
      rmTree(dir)
    }

    // 2) migrations/ 优先级高于 deploy/ 且不被旧副本覆写或混入过时字段
    const prioDir = tmpProject({
      'deploy/initdb/001_schema.sql': [
        'CREATE TABLE users (id INT PRIMARY KEY, legacy_col TEXT);',
        'CREATE TABLE orders (id INT PRIMARY KEY, user_id INT REFERENCES users(id));',
      ].join('\n'),
      'migrations/002_users.sql': [
        'CREATE TABLE users (id INT PRIMARY KEY, email TEXT);',
        'CREATE TABLE orders (id INT PRIMARY KEY, user_id INT REFERENCES users(id));',
      ].join('\n'),
    })
    try {
      // 刻意把 deploy/ 排在前面验证内部优先级排序
      const prioErd = extractErdEvidence(prioDir, ['deploy/initdb/001_schema.sql', 'migrations/002_users.sql'])
      if (!prioErd.active) throw new Error('expected ERD active with FK relation')
      const users = prioErd.data.entities.find((e) => e.name === 'users')
      if (!users || users.source !== 'migrations/002_users.sql') {
        throw new Error(`migrations/ should win over deploy/: ${JSON.stringify(users)}`)
      }
      if (users.fields.some((f) => f.toLowerCase().startsWith('legacy_col'))) {
        throw new Error(`stale deploy/ field polluted migrations/ entity: ${JSON.stringify(users.fields)}`)
      }
    } finally {
      rmTree(prioDir)
    }

    // 3) 浅克隆 CHANGELOG.md 时间线降级与无 CHANGELOG 保持关闭
    const clDir = tmpProject({
      'CHANGELOG.md': [
        '# Changelog',
        '',
        '## [Unreleased]',
        '- wip change',
        '',
        '## [1.2.0] - 2026-05-01',
        '- Added O(1) module index',
        '',
        '## [1.1.0] - 2026-04-01',
        '- Added ERD reconciliation',
      ].join('\n'),
    })
    try {
      const shallowAnalysis = {
        repoRoot: clDir,
        repoFiles: ['CHANGELOG.md', 'src/index.mjs'],
        tags: [],
        merges: [],
        mainline: { mode: 'first-parent', milestones: [{ sha: 'abc1234', date: '2026-05-01', subject: 'init' }], totalCommits: 1, totalMerges: 0, totalMilestones: 1 },
      }
      const tl = extractTimelineEvidence(shallowAnalysis, { repoRoot: clDir })
      if (!tl.active || tl.data.sourceMode !== 'changelog-fallback' || tl.data.stats.sourceFile !== 'CHANGELOG.md') {
        throw new Error(`shallow clone CHANGELOG fallback failed: ${JSON.stringify(tl)}`)
      }
      if (tl.data.events.some((e) => /unreleased/i.test(e.id))) {
        throw new Error('CHANGELOG fallback must skip Unreleased section')
      }
      const win = selectTimelineWindow(tl.data.events, tl.data.stats, 32, { sourceMode: 'changelog-fallback' })
      if (!win.windowSummary.includes('CHANGELOG.md') || win.windowSummary.includes('主线共')) {
        throw new Error(`selectTimelineWindow summary did not reflect changelog-fallback: ${win.windowSummary}`)
      }
      const laid = layoutTimelineDiagram(tl.data)
      if (!laid.meta.windowSummary.includes('CHANGELOG.md') || laid.meta.sourceMode !== 'changelog-fallback') {
        throw new Error(`layoutTimelineDiagram did not propagate changelog-fallback: ${JSON.stringify(laid.meta)}`)
      }
      const clientJs = buildClientDiagramsScript(['timeline'], ['timeline'], false)
      if (!clientJs.includes('changelog-fallback') || !clientJs.includes('CHANGELOG.md')) {
        throw new Error('visual-render-client-diagrams.mjs missing changelog-fallback Inspector label')
      }

      // 反例：无 CHANGELOG.md 的单提交浅克隆仓保持 timeline 不激活
      const noCl = extractTimelineEvidence({ ...shallowAnalysis, repoFiles: ['src/index.mjs'] }, { repoRoot: clDir })
      if (noCl.active) throw new Error(`shallow clone without CHANGELOG must stay inactive: ${JSON.stringify(noCl)}`)
    } finally {
      rmTree(clDir)
    }
    return true
  }])

  // C6: kit/ 文本文件零 EOF 尾空行门禁（兼容 LF/CRLF 并跳过二进制）
  cases.push(['scale-analyzer-govern-c6: preflight checkKitTrailingBlankLines 拦截 LF/CRLF 尾空行并跳过二进制', () => {
    if (typeof preflightMod.checkKitTrailingBlankLines !== 'function') {
      throw new Error('scripts/dev/preflight.mjs must export checkKitTrailingBlankLines')
    }
    const dir = tmpProject({
      'kit/skills/clean.mjs': 'export const ok = 1\n',
      'kit/skills/lf-blank.mjs': 'export const badLf = 1\n\n',
      'kit/skills/crlf-blank.mjs': 'export const badCrlf = 1\r\n\r\n',
      'kit/skills/ws-blank.md': '# Title\r\n  \r\n',
    })
    mkdirSync(join(dir, 'kit/skills'), { recursive: true })
    writeFileSync(join(dir, 'kit/skills/bin.dat'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x0a, 0x0a]))
    try {
      const fails = []
      const notes = []
      preflightMod.checkKitTrailingBlankLines({
        ROOT: dir,
        rel: (p) => p.slice(dir.length + 1).replace(/\\/g, '/'),
        walk: (d) => [
          join(d, 'skills/clean.mjs'),
          join(d, 'skills/lf-blank.mjs'),
          join(d, 'skills/crlf-blank.mjs'),
          join(d, 'skills/ws-blank.md'),
          join(d, 'skills/bin.dat'),
        ],
        fail: (m) => fails.push(m),
        note: (m) => notes.push(m),
      })
      if (!fails.some((m) => m.includes('lf-blank.mjs'))) throw new Error(`LF trailing blank line not caught: ${JSON.stringify(fails)}`)
      if (!fails.some((m) => m.includes('crlf-blank.mjs'))) throw new Error(`CRLF trailing blank line not caught: ${JSON.stringify(fails)}`)
      if (!fails.some((m) => m.includes('ws-blank.md'))) throw new Error(`whitespace trailing blank line not caught: ${JSON.stringify(fails)}`)
      if (fails.some((m) => m.includes('clean.mjs') || m.includes('bin.dat'))) {
        throw new Error(`clean or binary file falsely flagged: ${JSON.stringify(fails)}`)
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])
}
