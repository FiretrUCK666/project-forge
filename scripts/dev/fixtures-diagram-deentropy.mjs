/**
 * fixtures-diagram-deentropy.mjs —— 静态分析、10 类图质量与 verify-tools 盲区口径单源根治（C1–C7）正反双向回归断言。
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { generateRepoMap } from '../../kit/skills/dev-explore/scripts/repo-map.mjs'
import { handleAudit } from '../../kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs'
import { resolveRepoRoots } from '../../kit/skills/lib/git.mjs'
import { isStaticAnalysisExcludedPath, analyzeRepoStatic, analyzeRepoStaticSync, resolveAnalysisCachePath } from '../../kit/skills/lib/static-analyzer.mjs'
import { TEST_FILE_RE, UI_VISUAL_EXT_RE } from '../../kit/skills/lib/static-gates.mjs'
import { gitCommitFast, gitInit, rmTree, tmpProject } from './fixtures-helpers.mjs'

function writeFiles(dir, map) {
  for (const [rel, content] of Object.entries(map)) {
    const abs = join(dir, rel)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, content, 'utf8')
  }
}

export function registerDiagramDeentropyCases(cases) {
  cases.push(['diagram-deentropy: C1 static-analyzer excludes tool-owned & __mocks__, preserves custom skills & purges stale cache', async () => {
    if (!isStaticAnalysisExcludedPath('.agents/skills/dev-flow/scripts/flow.mjs')) throw new Error('builtin skill must be excluded')
    if (!isStaticAnalysisExcludedPath('.agents/skills/lib/git.mjs')) throw new Error('builtin lib must be excluded')
    if (!isStaticAnalysisExcludedPath('src/__mocks__/db.js')) throw new Error('__mocks__ must be excluded')
    if (isStaticAnalysisExcludedPath('src/app.mjs')) throw new Error('business src must not be excluded')
    if (isStaticAnalysisExcludedPath('.agents/skills/my-custom/index.mjs')) throw new Error('custom skill must be preserved')
    if (isStaticAnalysisExcludedPath('.agents/forge-overlays/extra.mjs')) throw new Error('forge-overlays must be preserved')

    const dir = tmpProject('deentropy-c1-')
    try {
      gitInit(dir)
      writeFiles(dir, {
        'src/app.mjs': "import { run } from './service.mjs'\nexport function main() { return run() }\n",
        'src/service.mjs': "import { load } from './repo.mjs'\nexport function run() { return load() }\n",
        'src/repo.mjs': 'export function load() { return 1 }\n',
        '.agents/skills/dev-flow/scripts/flow.mjs': "import { x } from '../../lib/git.mjs'\nexport const f = x\n",
        '.agents/skills/lib/git.mjs': 'export const x = 1\n',
        '.agents/skills/.pf-manifest.json': '{}\n',
        '.agents/skills/my-custom/index.mjs': 'export const custom = true\n',
        '.agents/forge-overlays/hook.mjs': 'export const overlay = true\n',
        'src/__mocks__/service.mjs': 'export function run() { return 0 }\n',
        '__mocks__/db.js': 'export const mockDb = true\n',
      })
      gitCommitFast(dir, 'init c1 fixture')

      const cachePath = resolveAnalysisCachePath(dir)
      mkdirSync(dirname(cachePath), { recursive: true })
      writeFileSync(cachePath, JSON.stringify({
        schemaVersion: 2,
        files: {
          '.agents/skills/dev-flow/scripts/flow.mjs': { size: 10, mtimeMs: 1, imports: [], symbols: [], lang: 'js' },
          'src/__mocks__/service.mjs': { size: 10, mtimeMs: 1, imports: [], symbols: [], lang: 'js' },
        },
      }), 'utf8')

      const asyncRes = await analyzeRepoStatic(dir, { useCache: true })
      const syncRes = analyzeRepoStaticSync(dir, { useCache: true })

      for (const [label, res] of [['async', asyncRes], ['sync', syncRes]]) {
        const allPaths = [...res.repoFiles, ...res.nodes.map((n) => n.id), ...Object.keys(res.churn)]
        if (allPaths.some((p) => p.startsWith('.agents/skills/dev-flow/') || p.startsWith('.agents/skills/lib/') || p.includes('__mocks__'))) {
          throw new Error(`${label} analysis leaked excluded path: ${allPaths.join(', ')}`)
        }
        if (!res.repoFiles.includes('src/app.mjs')) throw new Error(`${label} missing src/app.mjs`)
        if (!res.repoFiles.includes('.agents/skills/my-custom/index.mjs')) throw new Error(`${label} dropped custom skill`)
        if (!res.repoFiles.includes('.agents/forge-overlays/hook.mjs')) throw new Error(`${label} dropped forge-overlays`)
      }

      const cachedAfter = JSON.parse(readFileSync(cachePath, 'utf8'))
      const cachedKeys = Object.keys(cachedAfter.files || {})
      if (cachedKeys.some((k) => isStaticAnalysisExcludedPath(k))) {
        throw new Error(`stale excluded cache keys survived: ${cachedKeys.join(', ')}`)
      }

      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['diagram-deentropy: C6 TEST_FILE_RE, UI_VISUAL_EXT_RE & repo-map exclude planning docs & non-code data', async () => {
    const mustMatchTest = [
      'packages/app/tests/auth.ts', 'src/foo.test.ts', 'src/bar.spec.js', 'test_runner.py',
      'spec/user_spec.rb', 'e2e/login.feature', 'src/FooTest.java', 'src/a_test.go', 'src/foo_unittest.cpp', 'MyApp.Tests/Bar.cs',
    ]
    for (const p of mustMatchTest) {
      if (!TEST_FILE_RE.test(p)) throw new Error(`TEST_FILE_RE missed real test path: ${p}`)
    }
    const mustNotMatchTest = [
      'docs/specs/261129-foo-spec.md', 'docs/specs/foo.spec.md', 'docs/archive/specs/old.md',
      'docs/todo/261129-bar_test.txt', 'tests/README.md', 'docs/prd/main.md',
      'scripts/dev/fixtures-diagram-deentropy.mjs', 'src/Contest.tsx', 'src/SpecView.vue',
    ]
    for (const p of mustNotMatchTest) {
      if (TEST_FILE_RE.test(p)) throw new Error(`TEST_FILE_RE falsely matched non-test path: ${p}`)
    }

    const mustMatchUi = ['src/Contest.tsx', 'src/SpecView.vue', 'web/App.jsx', 'styles/main.scss', 'ui/icon.svg']
    for (const p of mustMatchUi) {
      if (!UI_VISUAL_EXT_RE.test(p)) throw new Error(`UI_VISUAL_EXT_RE missed UI file: ${p}`)
    }
    const mustNotMatchUi = [
      'src/Contest.test.tsx', 'tests/Button.tsx', 'src/__tests__/App.jsx',
      'src/__mocks__/Icon.svg', 'packages/ui/fixtures/Card.tsx', 'e2e/page.html', 'docs/specs/foo.spec.md',
    ]
    for (const p of mustNotMatchUi) {
      if (UI_VISUAL_EXT_RE.test(p)) throw new Error(`UI_VISUAL_EXT_RE falsely matched test/fixture/doc: ${p}`)
    }

    const dir = tmpProject('deentropy-c6-')
    try {
      gitInit(dir)
      writeFiles(dir, {
        'src/index.mjs': 'export const ok = true\n',
        'docs/specs/261129-demo.spec.md': '# spec\n',
        'docs/archive/specs/old.md': '# old\n',
        'tests/README.md': '# tests\n',
        'tests/data.json': '{"a":1}\n',
        'tests/index.test.mjs': 'export const t = 1\n',
      })
      gitCommitFast(dir, 'init c6')
      const map = await generateRepoMap(dir, { writeFeatureMap: true })
      const fmRaw = JSON.parse(readFileSync(join(dir, 'docs/feature-map.json'), 'utf8'))
      const allTestRefs = fmRaw.features.flatMap((f) => f.testRefs || [])
      if (map.testFiles.some((p) => /\.(?:md|json)$/i.test(p) || p.startsWith('docs/'))) {
        throw new Error(`repoMap.testFiles leaked doc/data: ${map.testFiles.join(', ')}`)
      }
      if (allTestRefs.some((p) => /\.(?:md|json)$/i.test(p) || p.startsWith('docs/'))) {
        throw new Error(`feature-map.json testRefs leaked doc/data: ${allTestRefs.join(', ')}`)
      }
      if (!map.testFiles.includes('tests/index.test.mjs')) {
        throw new Error(`repoMap.testFiles missing real test file: ${map.testFiles.join(', ')}`)
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['diagram-deentropy: C7 L3 cluster single-source, sync -> audit 0 false positives & unmapped new domain detected', async () => {
    const dir = tmpProject('deentropy-c7-')
    try {
      gitInit(dir)
      const files = {}
      const tddRows = [
        '# TDD',
        '',
        '## Feature Map',
        '| 功能 | 入口与模块 | 验证命令 |',
        '| --- | --- | --- |',
      ]
      for (let i = 1; i <= 6; i += 1) {
        const idx = String(i).padStart(2, '0')
        files[`core/f${idx}/index.ts`] = `export const f${idx} = ${i}\n`
        files[`core/f${idx}/helper.ts`] = `export const h${idx} = ${i}\n`
        tddRows.push(`| tdd-f${idx} | \`core/f${idx}/index.ts\` | node -e "process.exit(0)" |`)
      }
      files['docs/TDD.md'] = `${tddRows.join('\n')}\n`

      for (let i = 1; i <= 34; i += 1) {
        const idx = String(i).padStart(2, '0')
        files[`src/mod${idx}/index.ts`] = `export const m${idx} = ${i}\n`
        files[`src/mod${idx}/impl.ts`] = `export const impl${idx} = ${i}\n`
      }
      for (let b = 1; b <= 16; b += 1) {
        files[`src/mod01/b${String(b).padStart(2, '0')}/index.tsx`] = `export const B${b} = () => null\n`
      }
      for (const rootEp of [
        'index.ts', 'main.ts', 'cli.ts', 'server.ts', 'app.ts', 'AlphaApp.ts',
        'BetaApp.ts', 'GammaApp.ts', 'DeltaApp.ts', 'EpsilonApp.ts', 'ZetaApp.ts', 'EtaApp.ts',
      ]) {
        files[rootEp] = `export const ep = '${rootEp}'\n`
      }
      files['api/routes/__init__.py'] = ''
      files['api/routes/users.py'] = 'def get_users():\n    return []\n'

      writeFiles(dir, files)
      gitCommitFast(dir, 'init c7 large repo')

      const map = await generateRepoMap(dir, { writeFeatureMap: true })
      if (!Array.isArray(map.allCodeFiles) || map.allCodeFiles.length < 70) {
        throw new Error('repoMap missing non-enumerable allCodeFiles')
      }
      if (!map.featureClusterQuota || !(map.featureClusterQuota.selectedKeys instanceof Set)) {
        throw new Error('repoMap missing non-enumerable featureClusterQuota')
      }
      if (Object.keys(map).includes('allCodeFiles') || Object.keys(map).includes('featureClusterQuota')) {
        throw new Error('allCodeFiles and featureClusterQuota must be non-enumerable')
      }
      if (map.businessFlows.surfaces.routes.some((r) => r.endsWith('__init__.py'))
        || map.businessFlows.flows.some((fl) => String(fl.entry).endsWith('__init__.py'))) {
        throw new Error('__init__.py leaked into businessFlows')
      }

      const roots = await resolveRepoRoots(dir)
      const origWrite = process.stdout.write.bind(process.stdout)
      process.stdout.write = () => true
      let auditAfterSync
      try {
        auditAfterSync = await handleAudit({ json: true }, roots)
      } finally {
        process.stdout.write = origWrite
      }
      const unmappedAfterSync = (auditAfterSync.blindSpots || []).filter((b) => b.kind === 'unmapped-entrypoint')
      if (unmappedAfterSync.length !== 0) {
        throw new Error(`expected 0 unmapped-entrypoint right after sync, got ${unmappedAfterSync.length}: ${JSON.stringify(unmappedAfterSync.slice(0, 5))}`)
      }
      if (!(auditAfterSync.omittedEntrypointClusters > 0)) {
        throw new Error(`expected omittedEntrypointClusters > 0, got ${auditAfterSync.omittedEntrypointClusters}`)
      }

      // Negative check: add brand-new unmapped high-priority domain without syncing -> must be reported!
      writeFiles(dir, {
        'src/aaa_new_domain/index.ts': 'export const a = 1\n',
        'src/aaa_new_domain/main.ts': 'export const b = 2\n',
        'src/aaa_new_domain/server.ts': 'export const c = 3\n',
        'src/aaa_new_domain/app.ts': 'export const d = 4\n',
        'src/aaa_new_domain/cli.ts': 'export const e = 5\n',
      })
      process.stdout.write = () => true
      let auditAfterNewDomain
      try {
        auditAfterNewDomain = await handleAudit({ json: true }, roots)
      } finally {
        process.stdout.write = origWrite
      }
      const unmappedAfterNew = (auditAfterNewDomain.blindSpots || []).filter((b) => b.kind === 'unmapped-entrypoint')
      if (!unmappedAfterNew.some((b) => b.path.startsWith('src/aaa_new_domain/'))) {
        throw new Error(`new unmapped domain entrypoint was not detected: ${JSON.stringify(unmappedAfterNew)}`)
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])
}
