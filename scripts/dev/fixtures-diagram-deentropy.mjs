/**
 * fixtures-diagram-deentropy.mjs —— 静态分析、10 类图质量与 verify-tools 盲区口径单源根治（C1–C7）正反双向回归断言。
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { generateRepoMap } from '../../kit/skills/dev-explore/scripts/repo-map.mjs'
import { handleAudit } from '../../kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs'
import { resolveRepoRoots } from '../../kit/skills/lib/git.mjs'
import { isStaticAnalysisExcludedPath, analyzeRepoStatic, analyzeRepoStaticSync, resolveAnalysisCachePath } from '../../kit/skills/lib/static-analyzer.mjs'
import { extractMultiDiagramEvidence } from '../../kit/skills/lib/static-evidence.mjs'
import { extractErdEvidence, singularizeCandidates } from '../../kit/skills/lib/static-evidence-erd.mjs'
import { TEST_FILE_RE, UI_VISUAL_EXT_RE } from '../../kit/skills/lib/static-gates.mjs'
import { verifyDiagramGeometry } from '../../kit/skills/lib/visual-geometry-check.mjs'
import { buildVisualModel, layoutFlowDag } from '../../kit/skills/lib/visual-layout.mjs'
import { layoutDataflowDiagram, layoutLifecycleDiagram, layoutWaterfallDiagram } from '../../kit/skills/lib/visual-layout-charts.mjs'
import { layoutClassDiagram, layoutErdDiagram, layoutSequenceDiagram } from '../../kit/skills/lib/visual-layout-diagrams.mjs'
import { displayWidth, measureTextPx, mergeAcyclicEdgePairs, wrapTextToLines } from '../../kit/skills/lib/visual-router.mjs'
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
      const ev = await extractMultiDiagramEvidence(dir, { analysis: asyncRes })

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
      const treeStr = JSON.stringify(ev.diagrams.tree ?? {})
      if (treeStr.includes('dev-flow') || treeStr.includes('__mocks__')) {
        throw new Error('tree diagram still contains excluded tool-owned or __mocks__ paths')
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['diagram-deentropy: C2 sequence & workflow fallback exclude test/fixture files (mixed & pure-test repos)', async () => {
    const mixed = tmpProject('deentropy-c2-mix-')
    const pureTest = tmpProject('deentropy-c2-test-')
    try {
      gitInit(mixed)
      writeFiles(mixed, {
        'src/routes/orders.mjs': "import { createOrder } from '../services/order.mjs'\nexport const handle = createOrder\n",
        'src/services/order.mjs': "import { calc } from '../domain/pricing.mjs'\nexport const createOrder = () => calc()\n",
        'src/domain/pricing.mjs': "import { save } from '../db/store.mjs'\nexport const calc = () => save()\n",
        'src/db/store.mjs': 'export const save = () => true\n',
        'tests/order.test.mjs': "import { a } from './helpers/a.mjs'\nexport const t = a\n",
        'tests/helpers/a.mjs': "import { b } from './b.mjs'\nexport const a = b\n",
        'tests/helpers/b.mjs': "import { c } from './c.mjs'\nexport const b = c\n",
        'tests/helpers/c.mjs': "import { save } from '../../src/db/store.mjs'\nexport const c = save\n",
        'fixtures/seed.mjs': "import { save } from '../src/db/store.mjs'\nexport const seed = save\n",
      })
      gitCommitFast(mixed, 'init c2 mixed')
      const evMix = await extractMultiDiagramEvidence(mixed, { useCache: false })
      if (!evMix.diagrams.sequence) throw new Error('mixed repo should activate sequence diagram for business chain')
      const participants = evMix.diagrams.sequence.participants || []
      if (participants.some((p) => /test|fixture/i.test(p))) {
        throw new Error(`sequence leaked test/fixture participant: ${participants.join(', ')}`)
      }
      if (participants[0] !== 'src/routes/orders.mjs') {
        throw new Error(`expected business route root, got ${participants[0]}`)
      }
      const wfSteps = evMix.diagrams.workflow?.steps || []
      if (wfSteps.some((s) => /test|fixture/i.test(String(s.id || '')))) {
        throw new Error(`workflow static fallback leaked test/fixture: ${JSON.stringify(wfSteps)}`)
      }

      gitInit(pureTest)
      writeFiles(pureTest, {
        'tests/a.test.mjs': "import { b } from './b.test.mjs'\nexport const a = b\n",
        'tests/b.test.mjs': "import { c } from './c.test.mjs'\nexport const b = c\n",
        'tests/c.test.mjs': "import { d } from './d.test.mjs'\nexport const c = d\n",
        'tests/d.test.mjs': 'export const d = 1\n',
      })
      gitCommitFast(pureTest, 'init c2 pure test')
      const evPure = await extractMultiDiagramEvidence(pureTest, { useCache: false })
      if (evPure.diagrams.sequence) throw new Error('pure-test repo must not activate sequence diagram')
      if (evPure.diagrams.workflow && evPure.diagrams.workflow.steps?.length > 0) {
        throw new Error('pure-test repo must not emit test workflow fallback steps')
      }
      return true
    } finally {
      rmTree(mixed)
      rmTree(pureTest)
    }
  }])

  cases.push(['diagram-deentropy: C3 ERD SQLAlchemy FK 100%, multi-decorator mapping, singularizeCandidates & ambiguity guard', () => {
    const checkCand = (input, expected) => {
      const cands = singularizeCandidates(input)
      if (!cands.includes(expected)) throw new Error(`singularizeCandidates(${input}) missing ${expected}: ${JSON.stringify(cands)}`)
    }
    checkCand('users', 'user')
    checkCand('releases', 'release')
    checkCand('responses', 'response')
    checkCand('databases', 'database')
    checkCand('statuses', 'status')
    checkCand('aliases', 'alias')
    checkCand('people', 'person')
    checkCand('addresses', 'address')

    const dir = tmpProject('deentropy-c3-')
    try {
      const files = {
        'api/models/dify.py': [
          'class Tenant(Base):',
          "    __tablename__ = 'tenants'",
          '    id = Column(String, primary_key=True)',
          '',
          'class Account(Base):',
          "    __tablename__ = 'accounts'",
          '    id = Column(String, primary_key=True)',
          "    tenant_id = Column(String, ForeignKey('tenants.id'))",
          '',
          'class App(Base):',
          "    __tablename__ = 'apps'",
          '    id = Column(String, primary_key=True)',
          "    tenant_id = Column(String, ForeignKey('tenants.id'))",
          "    created_by = Column(String, ForeignKey('accounts.id'))",
          '',
          'class WorkflowRun(Base):',
          "    __tablename__ = 'workflow_runs'",
          '    id = Column(String, primary_key=True)',
          "    app_id = Column(String, ForeignKey('apps.id'))",
          "    account_id = Column(String, ForeignKey('public.accounts.id'))",
        ].join('\n'),
        'db/schema.sql': [
          'CREATE TABLE users (id INT PRIMARY KEY, email VARCHAR(255));',
          'CREATE TABLE releases (id INT PRIMARY KEY, tag VARCHAR(64));',
          'CREATE TABLE responses (id INT PRIMARY KEY, body TEXT);',
          'CREATE TABLE databases (id INT PRIMARY KEY, dsn TEXT);',
          'CREATE TABLE statuses (id INT PRIMARY KEY, code VARCHAR(32));',
          'CREATE TABLE people (id INT PRIMARY KEY, full_name VARCHAR(128));',
          'CREATE TABLE audit_logs (id INT PRIMARY KEY, user_id INT REFERENCES users(id));',
          'CREATE TABLE entries (id INT PRIMARY KEY, note TEXT);',
        ].join('\n'),
        'src/models/entities.ts': [
          '@Entity()',
          "@Table({ name: 'users' })",
          'export class User {',
          '  @PrimaryGeneratedColumn()',
          '  id: number',
          '}',
          '@Entity()',
          'export class Release {',
          '  @PrimaryColumn()',
          '  id: number',
          '}',
          '@Entity()',
          'export class Response {',
          '  @PrimaryColumn()',
          '  id: number',
          '}',
          '@Entity()',
          'export class Database {',
          '  @PrimaryColumn()',
          '  id: number',
          '}',
          '@Entity()',
          'export class Status {',
          '  @PrimaryColumn()',
          '  id: number',
          '}',
          '@Entity()',
          'export class Entry {',
          '  @PrimaryColumn()',
          '  id: number',
          '}',
          '@Entity()',
          'export class Entries {',
          '  @PrimaryColumn()',
          '  id: number',
          '}',
        ].join('\n'),
        'java/Person.java': [
          '@Entity',
          '@Table(name = "people")',
          'public class Person {',
          '  private Long id;',
          '}',
        ].join('\n'),
        'prisma/schema.prisma': [
          'model AuditLog {',
          '  id Int @id',
          '  @@map("audit_logs")',
          '}',
        ].join('\n'),
      }
      writeFiles(dir, files)
      const res = extractErdEvidence(dir, Object.keys(files))
      if (!res.active) throw new Error('ERD should be active')
      const names = new Set(res.data.entities.map((e) => e.name))

      for (const dup of ['users', 'releases', 'responses', 'databases', 'statuses', 'people', 'audit_logs']) {
        if (names.has(dup)) throw new Error(`duplicate table entity not merged: ${dup}`)
      }
      for (const model of ['User', 'Release', 'Response', 'Database', 'Status', 'Person', 'AuditLog', 'Tenant', 'Account', 'App', 'WorkflowRun']) {
        if (!names.has(model)) throw new Error(`missing canonical model entity: ${model}`)
      }
      if (!names.has('entries') || !names.has('Entry') || !names.has('Entries')) {
        throw new Error(`ambiguous stem models must not silently absorb table 'entries': ${[...names].join(', ')}`)
      }
      const userEnt = res.data.entities.find((e) => e.name === 'User')
      if (!userEnt.fields.some((f) => f.startsWith('email:'))) {
        throw new Error(`SQL column not merged into User model: ${JSON.stringify(userEnt.fields)}`)
      }

      const relPairs = new Set(res.data.relations.map((r) => `${r.from}->${r.to}`))
      const expectedFks = ['Account->Tenant', 'App->Tenant', 'App->Account', 'WorkflowRun->App', 'WorkflowRun->Account', 'AuditLog->User']
      for (const pair of expectedFks) {
        if (!relPairs.has(pair)) throw new Error(`missing remapped FK ${pair}; got ${[...relPairs].join(', ')}`)
      }
      const laid = layoutErdDiagram(res.data)
      if (laid.edges.length < expectedFks.length) {
        throw new Error(`layoutErdDiagram dropped relations: ${laid.edges.length} < ${expectedFks.length}`)
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['diagram-deentropy: C4 natural path wrap, no single-char orphan, Math.ceil widths, dataflow zero-crossing & 500-node <1000ms', () => {
    const pathLines = wrapTextToLines('api/providers/trace/TooltipContext.tsx', 120, { fontSize: 12, bold: true })
    if (pathLines.length < 2) throw new Error(`expected multi-line wrap for long path, got ${JSON.stringify(pathLines)}`)
    for (const ln of pathLines) {
      if (measureTextPx(ln, 12, { bold: true }) > 121) throw new Error(`wrapped line overflowed maxPx: "${ln}"`)
    }
    if (displayWidth(pathLines[pathLines.length - 1]) <= 1) {
      throw new Error(`single-char orphan line produced: ${JSON.stringify(pathLines)}`)
    }

    const tightWidth = Math.floor(measureTextPx('TooltipContext.tsx', 12, { bold: true }))
    const tightLines = wrapTextToLines('TooltipContext.tsx', tightWidth, { fontSize: 12, bold: true })
    if (tightLines.some((l) => displayWidth(l) <= 1)) {
      throw new Error(`subpixel orphan line in TooltipContext.tsx: ${JSON.stringify(tightLines)}`)
    }
    if (tightLines.join('').includes(' ')) {
      throw new Error(`unexpected space inserted during no-space orphan merge: ${JSON.stringify(tightLines)}`)
    }

    const shortGuard = wrapTextToLines('ab x', 32, { fontSize: 12 })
    if (shortGuard.some((l) => !l)) throw new Error(`empty line from short predecessor guard: ${JSON.stringify(shortGuard)}`)

    const seq = layoutSequenceDiagram({
      participants: ['src/TooltipContext.tsx', 'kit/skills/lib/git-worktree-env.mjs', 'api/providers/trace/handler.ts'],
      steps: [
        { hop: 1, from: 'src/TooltipContext.tsx', to: 'kit/skills/lib/git-worktree-env.mjs' },
        { hop: 2, from: 'kit/skills/lib/git-worktree-env.mjs', to: 'api/providers/trace/handler.ts' },
      ],
    })
    for (const n of seq.nodes) {
      if (n.titleLines.length > 1 && displayWidth(n.titleLines[n.titleLines.length - 1]) <= 1) {
        throw new Error(`sequence single-char orphan in ${n.shortLabel}: ${JSON.stringify(n.titleLines)}`)
      }
    }
    const seqGeo = verifyDiagramGeometry(seq)
    if (seqGeo.violations.some((v) => v.code === 'TEXT_OVERFLOW_BOX')) {
      throw new Error(`sequence TEXT_OVERFLOW_BOX: ${JSON.stringify(seqGeo.violations)}`)
    }

    const lc = layoutLifecycleDiagram({ states: ['TooltipContext.tsx', 'git-worktree-env.mjs'], transitions: [{ from: 'TooltipContext.tsx', to: 'git-worktree-env.mjs' }] })
    const wf = layoutWaterfallDiagram({ spans: [{ id: 's1', label: 'git-worktree-env.mjs', startMs: 0, durationMs: 25 }] })
    const cls = layoutClassDiagram({ classes: ['TooltipContextProvider', 'BaseContextProvider'], edges: [{ from: 'TooltipContextProvider', to: 'BaseContextProvider', kind: 'extends' }] })
    for (const d of [lc, wf, cls]) {
      for (const n of d.nodes) {
        if (n.titleLines.length > 1 && displayWidth(n.titleLines[n.titleLines.length - 1]) <= 1) {
          throw new Error(`${d.id} orphan line: ${JSON.stringify(n.titleLines)}`)
        }
      }
    }

    // 48-node 4-column dataflow with cross-column & cross-row edges: EDGE_CROSSES_BOX = 0
    const dfStages = []
    const dfEdges = []
    for (let c = 0; c < 4; c += 1) {
      for (let r = 0; r < 12; r += 1) {
        const id = `ci.yml:s${c}_r${String(r).padStart(2, '0')}`
        dfStages.push({ id, label: `stage_${c}_job_${r}_TooltipContext`, source: 'ci.yml', kind: 'ci-job' })
        if (c > 0) {
          dfEdges.push({ from: `ci.yml:s${c - 1}_r${String(r).padStart(2, '0')}`, to: id })
          if (r % 3 === 0) {
            const alt = (r + 5) % 12
            dfEdges.push({ from: `ci.yml:s${c - 1}_r${String(alt).padStart(2, '0')}`, to: id })
          }
        }
      }
    }
    const dfLaid = layoutDataflowDiagram({ stages: dfStages, edges: dfEdges })
    const dfGeo = verifyDiagramGeometry(dfLaid)
    const boxCrosses = dfGeo.violations.filter((v) => v.code === 'EDGE_CROSSES_BOX')
    const textOverflows = dfGeo.violations.filter((v) => v.code === 'TEXT_OVERFLOW_BOX')
    if (boxCrosses.length > 0) {
      throw new Error(`48-node dataflow EDGE_CROSSES_BOX=${boxCrosses.length}: ${JSON.stringify(boxCrosses.slice(0, 3))}`)
    }
    if (textOverflows.length > 0) {
      throw new Error(`48-node dataflow TEXT_OVERFLOW_BOX=${textOverflows.length}: ${JSON.stringify(textOverflows.slice(0, 3))}`)
    }

    // 500-node / ~1000-edge scale performance budget < 1000ms
    const scaleDomains = Array.from({ length: 10 }, (_, i) => ({ id: `dom-${i}`, name: `域 ${i}` }))
    const scaleFeatures = Array.from({ length: 500 }, (_, i) => ({
      id: `feat-${String(i).padStart(3, '0')}`,
      title: `模块 ${i}`,
      domain: `dom-${i % 10}`,
      modules: [`src/dom-${i % 10}/m${i}.mjs`],
      entrypoints: [`src/dom-${i % 10}/m${i}.mjs`],
      dependsOn: i >= 2 ? [`feat-${String(i - 1).padStart(3, '0')}`, `feat-${String(i - 2).padStart(3, '0')}`] : [],
    }))
    const t0 = performance.now()
    const scaleModel = buildVisualModel({ featureMap: { version: 2, domains: scaleDomains, features: scaleFeatures, flows: [] } })
    const elapsedMs = performance.now() - t0
    if (scaleModel.tree.nodes.length !== 500) throw new Error(`expected 500 nodes, got ${scaleModel.tree.nodes.length}`)
    if (elapsedMs >= 1000) throw new Error(`500-node buildVisualModel + geometry check exceeded 1000ms budget: ${elapsedMs.toFixed(1)}ms`)
    return true
  }])

  cases.push(['diagram-deentropy: C5 workflow acyclic flow-step merge (1-hop & 2-hop), on-demand other lane & no entry-chains hijack', () => {
    const merged = mergeAcyclicEdgePairs(
      [['portal', 'auth'], ['auth', 'billing'], ['billing', 'db']],
      [['db', 'billing'], ['db', 'portal'], ['billing', 'portal'], ['auth', 'extra']],
    )
    const pairStrs = merged.map(([u, v]) => `${u}->${v}`)
    if (pairStrs.includes('db->billing') || pairStrs.includes('db->portal') || pairStrs.includes('billing->portal')) {
      throw new Error(`reverse 1-hop/2-hop cycle leaked into merged edges: ${pairStrs.join(', ')}`)
    }
    if (!pairStrs.includes('auth->extra')) throw new Error(`acyclic dep edge dropped: ${pairStrs.join(', ')}`)

    const fmWithOther = {
      version: 2,
      domains: [{ id: 'core', name: '核心' }, { id: 'svc', name: '服务' }],
      features: [
        { id: 'db', title: '存储', domain: 'core', actors: ['system'], dependsOn: [] },
        { id: 'auth', title: '鉴权', domain: 'svc', actors: ['system'], dependsOn: ['db'] },
        { id: 'billing', title: '计费', domain: 'svc', actors: ['system'], dependsOn: ['db', 'auth'] },
        { id: 'portal', title: '前端', domain: 'svc', actors: ['user'], dependsOn: ['auth', 'billing'] },
        { id: 'orphan', title: '独立工具', domain: 'misc', actors: [], dependsOn: [] },
      ],
      flows: [{
        id: 'checkout',
        title: '下单流',
        actors: ['user', 'system'],
        steps: [
          { feature: 'portal', actor: 'user', action: '下单' },
          { feature: 'auth', actor: 'system', action: '鉴权' },
          { feature: 'billing', actor: 'system', action: '计费' },
          { feature: 'db', actor: 'system', action: '落库' },
        ],
      }],
    }
    const flow = layoutFlowDag(fmWithOther, null)
    const rankById = new Map(flow.nodes.map((n) => [n.id, n.rank]))
    if (!(rankById.get('portal') < rankById.get('auth') && rankById.get('auth') < rankById.get('billing') && rankById.get('billing') < rankById.get('db'))) {
      throw new Error(`workflow ranks ignored flow steps order: ${JSON.stringify([...rankById.entries()])}`)
    }
    const orphanNode = flow.nodes.find((n) => n.id === 'orphan')
    if (orphanNode?.laneId !== 'other') {
      throw new Error(`unmatched actor node should land in 'other' lane, got ${orphanNode?.laneId}`)
    }

    const fmNoOther = { ...fmWithOther, features: fmWithOther.features.filter((f) => f.id !== 'orphan') }
    const flowNoOther = layoutFlowDag(fmNoOther, null)
    if (flowNoOther.lanes.some((l) => l.id === 'other')) {
      throw new Error('other lane must not be created when all features match actor lanes')
    }

    const modelNoHijack = buildVisualModel({
      featureMap: {
        version: 2,
        domains: [{ id: 'auth', name: '鉴权域' }, { id: 'pay', name: '支付域' }],
        features: [
          { id: 'login', title: '登录', domain: 'auth', dependsOn: [] },
          { id: 'charge', title: '扣款', domain: 'pay', dependsOn: ['login'] },
        ],
        flows: [],
      },
      evidence: {
        diagrams: {
          workflow: {
            id: 'workflow',
            tier: 1,
            empty: false,
            source: 'entry-chains',
            lanes: ['scripts'],
            steps: [{ index: 0, id: 'scripts/foo.mjs', label: 'foo.mjs', fanOut: 2 }],
          },
        },
      },
    })
    if (modelNoHijack.flow.flows.some((f) => f.id === 'static-entry-chains')) {
      throw new Error('entry-chains must not hijack workflow when featureMap.features already exists')
    }
    const laneIds = modelNoHijack.flow.lanes.map((l) => l.id)
    if (!laneIds.includes('auth') || !laneIds.includes('pay')) {
      throw new Error(`expected real domain lanes preserved, got ${laneIds.join(', ')}`)
    }
    return true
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
