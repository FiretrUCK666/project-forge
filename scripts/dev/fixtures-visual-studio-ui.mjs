/**
 * fixtures-visual-studio-ui.mjs —— VS-3 正交路由、十图纯函数布局与完整双语 Spatial Studio
 * DOM/SVG/JS 语法、双语 i18n、安全红线（零宿主路径/XSS/URI 白名单/沙盒/512KB）与分层体积预算双向断言。
 */

import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createContext, Script } from 'node:vm'

import { buildVisualViewModel, renderVisualViewModelHtml } from '../../kit/skills/lib/visual/index.mjs'
import { FORBIDDEN_PLATFORM_RE } from '../lib/protocol.mjs'
import { SKILL_ROOT } from './fixtures-helpers.mjs'

const WORK_ROOT = SKILL_ROOT

function assertAllScriptsValid(htmlText, label) {
  const blocks = [...String(htmlText || '').matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)]
  let jsCount = 0
  let jsonCount = 0
  for (const m of blocks) {
    if (/type=["']application\/json["']/i.test(m[0])) {
      jsonCount += 1
      try {
        JSON.parse(m[1])
      } catch (err) {
        return `${label} 内嵌 JSON <script> 解析失败：${err.message}`
      }
      continue
    }
    jsCount += 1
    try {
      new Script(m[1])
    } catch (err) {
      return `${label} 内联 JS vm.Script 语法校验失败：${err.message}`
    }
  }
  if (jsonCount === 0) return `${label} 缺少 application/json 数据块`
  if (jsCount === 0) return `${label} 缺少可执行客户端 <script>`
  return null
}

function runClientStudioProbe(htmlText) {
  const vmMatch = /<script[^>]*id="pf-viewmodel"[^>]*>([\s\S]*?)<\/script>/i.exec(htmlText)
  const blocks = [...String(htmlText || '').matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)]
  const jsBlock = blocks.find((m) => !/type=["']application\/json["']/i.test(m[0]))?.[1] || ''
  const vmText = vmMatch ? vmMatch[1] : '{}'
  const makeEl = (id = '', textContent = '') => ({
    id, textContent, innerHTML: '', value: '', hidden: false, disabled: false, dataset: {},
    style: {}, classList: { toggle() {}, contains() { return false }, add() {}, remove() {} },
    getAttribute() { return '' }, setAttribute() {}, removeAttribute() {},
    addEventListener() {}, querySelector() { return null }, querySelectorAll() { return [] },
    closest() { return null }, getBoundingClientRect() { return { left: 0, top: 0, width: 1200, height: 800, bottom: 80 } },
    focus() {}, select() {}, scrollIntoView() {},
  })
  const vmEl = makeEl('pf-viewmodel', vmText)
  const doc = {
    documentElement: makeEl('html'), body: makeEl('body'),
    getElementById: (id) => (id === 'pf-viewmodel' ? vmEl : null),
    querySelector: () => null, querySelectorAll: () => [],
    createElement: (t) => makeEl(t), createElementNS: (_ns, t) => makeEl(t),
    addEventListener() {}, getSelection: () => ({ toString: () => '' }),
  }
  const win = {
    document: doc, innerWidth: 1440, innerHeight: 900,
    location: { hash: '', search: '' }, history: { pushState() {}, replaceState() {} },
    localStorage: { getItem: () => null, setItem() {} },
    navigator: {}, matchMedia: () => ({ matches: false }),
    addEventListener() {}, requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    setTimeout: () => 0, clearTimeout() {}, getComputedStyle: () => ({ getPropertyValue: () => '' }),
    URL: { createObjectURL: () => '', revokeObjectURL() {} },
  }
  const instrumented = jsBlock.replace(/\}\)\(\);\s*$/, ';globalThis.__PF_PROBE__={S,DM,I18N,getInspectorSpec,getEdgeInspectorSpec,buildDiagramContext};})();')
  const ctx = createContext({
    window: win, document: doc, localStorage: win.localStorage, navigator: win.navigator,
    location: win.location, history: win.history, setTimeout: win.setTimeout, clearTimeout: win.clearTimeout,
    URLSearchParams, URL: win.URL, console, Math, Number, String, Array, Object, Set, Map, JSON, RegExp, Date, Boolean,
  })
  new Script(instrumented).runInContext(ctx)
  return ctx.__PF_PROBE__
}

function makeRichTenDiagramFixture({ locale = 'zh-CN', injectHostPath = '', injectXss = '' } = {}) {
  const isEn = locale === 'en'
  const domains = [
    { id: 'entry', name: isEn ? 'Entry Layer' : '接入入口域' },
    { id: 'auth', name: isEn ? 'Auth Domain' : '认证安全域' },
    { id: 'core', name: isEn ? 'Core Engine' : '核心引擎域' },
    { id: 'data', name: isEn ? 'Storage Layer' : '数据存储域' },
    { id: 'cli', name: isEn ? 'CLI Tools' : 'CLI 工具域' },
    { id: 'gate', name: isEn ? 'Quality Gates' : '门禁校验域' },
    { id: 'ext', name: isEn ? 'External Adapters' : '外部集成域' },
  ]
  const features = [
    { id: 'gateway', domain: 'entry', title: isEn ? 'HTTP Gateway' : 'HTTP 网关入口', description: `${isEn ? 'Public HTTP entrypoint' : '对外 HTTP 入口'}${injectHostPath ? ` [${injectHostPath}]` : ''}`, entrypoints: ['src/entry/gateway.mjs'], modules: ['src/entry/gateway.mjs'], dependsOn: ['auth-svc'] },
    { id: 'auth-svc', domain: 'auth', title: isEn ? 'Token Auth Service' : '双轨令牌认证服务', entrypoints: ['src/auth/service.mjs'], modules: ['src/auth/service.mjs', 'src/auth/token.mjs'], dependsOn: ['user-repo'] },
    { id: 'engine-core', domain: 'core', title: isEn ? 'Layout & Router Core' : '正交布局与路由内核', entrypoints: ['src/core/engine.mjs'], modules: ['src/core/engine.mjs'], dependsOn: ['auth-svc', 'user-repo'] },
    { id: 'user-repo', domain: 'data', title: isEn ? 'User Repository' : '用户与凭据存储库', entrypoints: ['src/data/user-repo.mjs'], modules: ['src/data/user-repo.mjs'], dependsOn: [] },
    { id: 'cli-runner', domain: 'cli', title: isEn ? 'CLI Runner' : '命令行调度器', entrypoints: ['src/cli/run.mjs'], modules: ['src/cli/run.mjs'], dependsOn: ['engine-core'] },
    { id: 'gate-check', domain: 'gate', title: isEn ? 'Static Gate' : '静态门禁扫描器', entrypoints: ['src/gate/check.mjs'], modules: ['src/gate/check.mjs'], dependsOn: ['cli-runner'] },
    { id: 'ext-client', domain: 'ext', title: isEn ? 'Remote Client' : '远端托管客户端', entrypoints: ['src/ext/client.mjs'], modules: ['src/ext/client.mjs'], dependsOn: ['gateway'] },
  ]
  const featureMap = {
    version: 2,
    repoName: 'studio-demo',
    domains,
    features,
    flows: [
      {
        id: 'main-request',
        title: isEn ? 'Main Request Flow' : '主请求处理流',
        actors: ['user', 'service', 'data'],
        features: ['gateway', 'auth-svc', 'user-repo'],
        steps: [
          { feature: 'gateway', actor: 'user', action: isEn ? 'Receive request' : '接收请求' },
          { feature: 'auth-svc', actor: 'service', action: isEn ? 'Verify token' : '校验令牌' },
          { feature: 'user-repo', actor: 'data', action: isEn ? 'Load account' : '读取账户' },
        ],
      },
    ],
  }

  const evidence = {
    activeTabs: [
      { id: 'architecture', tier: 1, title: '架构全景', titleEn: 'Architecture' },
      { id: 'workflow', tier: 1, title: '主流程', titleEn: 'Workflow' },
      { id: 'tree', tier: 1, title: '目录树', titleEn: 'Directory Tree' },
      { id: 'erd', tier: 2, title: '数据实体 (ERD)', titleEn: 'Entity Relations (ERD)' },
      { id: 'class', tier: 2, title: '类型继承关系', titleEn: 'Class & Types' },
      { id: 'sequence', tier: 2, title: '调用时序链', titleEn: 'Call Sequence' },
      { id: 'lifecycle', tier: 2, title: '状态生命周期', titleEn: 'State Lifecycle' },
      { id: 'dataflow', tier: 2, title: 'CI 与构建流水线', titleEn: 'CI & Build Pipeline' },
      { id: 'timeline', tier: 2, title: '演进时间线', titleEn: 'Evolution Timeline' },
      { id: 'waterfall', tier: 3, title: '实测耗时瀑布', titleEn: 'Telemetry Waterfall' },
    ],
    skippedTabs: [],
    diagrams: {
      architecture: { id: 'architecture', tier: 1, empty: false, source: 'feature-map', synthesized: false, domains, nodes: [], edges: [] },
      workflow: {
        id: 'workflow',
        tier: 1,
        empty: false,
        source: 'multi-root-dag',
        lanes: ['src/entry', 'src/auth', 'src/data'],
        roots: ['src/entry/gateway.mjs', 'src/cli/run.mjs'],
        nodes: [
          { id: 'src/entry/gateway.mjs', label: 'gateway.mjs', depth: 0, rootId: 'src/entry/gateway.mjs', lane: 'src/entry' },
          { id: 'src/auth/service.mjs', label: 'service.mjs', depth: 1, rootId: 'src/entry/gateway.mjs', lane: 'src/auth' },
          { id: 'src/data/user-repo.mjs', label: 'user-repo.mjs', depth: 2, rootId: 'src/entry/gateway.mjs', lane: 'src/data' },
          { id: 'src/cli/run.mjs', label: 'run.mjs', depth: 0, rootId: 'src/cli/run.mjs', lane: 'src/entry' },
        ],
        edges: [
          { from: 'src/entry/gateway.mjs', to: 'src/auth/service.mjs', isBackEdge: false },
          { from: 'src/auth/service.mjs', to: 'src/data/user-repo.mjs', isBackEdge: false },
          { from: 'src/data/user-repo.mjs', to: 'src/auth/service.mjs', isBackEdge: true },
          { from: 'src/cli/run.mjs', to: 'src/auth/service.mjs', isBackEdge: false },
        ],
        steps: [],
      },
      tree: {
        id: 'tree',
        tier: 1,
        empty: false,
        totalFiles: 12,
        shownNodes: 8,
        truncated: false,
        root: {
          name: 'studio-demo',
          path: '',
          isFile: false,
          fileCount: 12,
          children: [
            {
              name: 'src',
              path: 'src',
              isFile: false,
              fileCount: 10,
              children: [
                { name: 'gateway.mjs', path: 'src/gateway.mjs', isFile: true, fileCount: 1, children: [] },
                { name: 'service.mjs', path: 'src/service.mjs', isFile: true, fileCount: 1, children: [] },
                { name: 'token.mjs', path: 'src/token.mjs', isFile: true, fileCount: 1, children: [] },
                { name: 'user-repo.mjs', path: 'src/user-repo.mjs', isFile: true, fileCount: 1, children: [] },
              ],
            },
            { name: 'README.md', path: 'README.md', isFile: true, fileCount: 1, children: [] },
          ],
        },
      },
      erd: {
        id: 'erd',
        tier: 2,
        entities: [
          { name: 'Tenant', source: 'prisma/schema.prisma', fields: ['id:Int', 'name:String', 'projects:Project[]'], totalFieldCount: 3 },
          { name: 'Project', source: 'prisma/schema.prisma', fields: ['id:Int', 'tenantId:Int', 'slug:String'], totalFieldCount: 3 },
          { name: 'Session', source: 'db/schema.sql', fields: ['id:BIGINT', 'project_id:BIGINT', 'expires_at:TIMESTAMP'], totalFieldCount: 3 },
        ],
        relations: [
          { from: 'Project', to: 'Tenant', label: 'tenantId' },
          { from: 'Session', to: 'Project', label: 'project_id' },
        ],
      },
      class: {
        id: 'class',
        tier: 2,
        classes: ['BaseStore', 'Storage', 'PgStore', 'AuthController'],
        nodes: [
          { id: 'BaseStore', name: 'BaseStore', kind: 'class', file: 'src/data/base.ts', degree: 1 },
          { id: 'Storage', name: 'Storage', kind: 'trait', file: 'src/data/storage.rs', degree: 2 },
          { id: 'PgStore', name: 'PgStore', kind: 'struct', file: 'src/data/pg.rs', degree: 2 },
          { id: 'AuthController', name: 'AuthController', kind: 'interface', file: 'src/auth/iface.ts', degree: 1 },
        ],
        edges: [
          { from: 'PgStore', to: 'Storage', kind: 'implements', file: 'src/data/pg.rs' },
          { from: 'PgStore', to: 'BaseStore', kind: 'extends', file: 'src/data/pg.rs' },
          { from: 'AuthController', to: 'Storage', kind: 'embeds', file: 'src/auth/iface.ts' },
        ],
        truncated: false,
        totalClasses: 4,
        coverage: 1,
      },
      sequence: {
        id: 'sequence',
        tier: 2,
        subtitle: '模块调用链（静态导入）',
        subtitleEn: 'Module Call Chain (Static Imports)',
        maxHops: 3,
        participants: ['src/entry/gateway.mjs', 'src/auth/service.mjs', 'src/data/user-repo.mjs', 'src/core/engine.mjs'],
        steps: [
          { hop: 1, from: 'src/entry/gateway.mjs', to: 'src/auth/service.mjs', symbols: ['verifyToken'], label: 'verifyToken()' },
          { hop: 2, from: 'src/auth/service.mjs', to: 'src/data/user-repo.mjs', symbols: ['findUser'], label: 'findUser()' },
          { hop: 3, from: 'src/data/user-repo.mjs', to: 'src/core/engine.mjs', symbols: ['auditLog'], label: 'auditLog()' },
        ],
        chains: [
          {
            id: 'seq-1',
            entry: 'src/entry/gateway.mjs',
            label: 'gateway.mjs',
            maxHops: 3,
            participants: ['src/entry/gateway.mjs', 'src/auth/service.mjs', 'src/data/user-repo.mjs', 'src/core/engine.mjs'],
            steps: [
              { hop: 1, from: 'src/entry/gateway.mjs', to: 'src/auth/service.mjs', symbols: ['verifyToken'], label: 'verifyToken()' },
              { hop: 2, from: 'src/auth/service.mjs', to: 'src/data/user-repo.mjs', symbols: ['findUser'], label: 'findUser()' },
              { hop: 3, from: 'src/data/user-repo.mjs', to: 'src/core/engine.mjs', symbols: ['auditLog'], label: 'auditLog()' },
            ],
          },
          {
            id: 'seq-2',
            entry: 'src/cli/run.mjs',
            label: 'run.mjs',
            maxHops: 3,
            participants: ['src/cli/run.mjs', 'src/core/engine.mjs', 'src/auth/service.mjs', 'src/data/user-repo.mjs'],
            steps: [
              { hop: 1, from: 'src/cli/run.mjs', to: 'src/core/engine.mjs', symbols: ['runEngine'], label: 'runEngine()' },
              { hop: 2, from: 'src/core/engine.mjs', to: 'src/auth/service.mjs', symbols: ['verifyToken'], label: 'verifyToken()' },
              { hop: 3, from: 'src/auth/service.mjs', to: 'src/data/user-repo.mjs', symbols: ['findUser'], label: 'findUser()' },
            ],
          },
        ],
      },
      lifecycle: {
        id: 'lifecycle',
        tier: 2,
        machines: [
          {
            id: 'src/auth/order.ts::OrderStatus',
            name: 'OrderStatus',
            file: 'src/auth/order.ts',
            states: ['draft', 'paid', 'shipped', 'cancelled'],
            transitions: [
              { from: 'draft', to: 'paid', file: 'src/auth/order.ts' },
              { from: 'paid', to: 'shipped', file: 'src/auth/order.ts' },
              { from: 'paid', to: 'draft', file: 'src/auth/order.ts' },
              { from: 'draft', to: 'cancelled', file: 'src/auth/order.ts' },
            ],
          },
          {
            id: 'src/core/job.ts::JobPhase',
            name: 'JobPhase',
            file: 'src/core/job.ts',
            states: ['queued', 'running', 'done'],
            transitions: [
              { from: 'queued', to: 'running', file: 'src/core/job.ts' },
              { from: 'running', to: 'done', file: 'src/core/job.ts' },
            ],
          },
        ],
        activeMachineId: 'src/auth/order.ts::OrderStatus',
        states: ['draft', 'paid', 'shipped', 'cancelled'],
        transitions: [
          { from: 'draft', to: 'paid', file: 'src/auth/order.ts' },
          { from: 'paid', to: 'shipped', file: 'src/auth/order.ts' },
          { from: 'paid', to: 'draft', file: 'src/auth/order.ts' },
          { from: 'draft', to: 'cancelled', file: 'src/auth/order.ts' },
        ],
      },
      dataflow: {
        id: 'dataflow',
        tier: 2,
        lanes: [
          {
            id: '.github/workflows/ci.yml',
            name: 'Main CI',
            source: '.github/workflows/ci.yml',
            kind: 'ci-pipeline',
            stages: [
              { id: 'ci:lint', label: 'lint', source: '.github/workflows/ci.yml' },
              { id: 'ci:test', label: 'test', source: '.github/workflows/ci.yml' },
              { id: 'ci:build', label: 'build', source: '.github/workflows/ci.yml' },
            ],
            edges: [
              { from: 'ci:lint', to: 'ci:test', source: '.github/workflows/ci.yml' },
              { from: 'ci:test', to: 'ci:build', source: '.github/workflows/ci.yml' },
            ],
          },
          {
            id: 'Dockerfile',
            name: 'Dockerfile',
            source: 'Dockerfile',
            kind: 'docker-build',
            stages: [
              { id: 'Dockerfile:builder', label: 'builder', source: 'Dockerfile' },
              { id: 'Dockerfile:runner', label: 'runner', source: 'Dockerfile' },
            ],
            edges: [{ from: 'Dockerfile:builder', to: 'Dockerfile:runner', source: 'Dockerfile' }],
          },
        ],
        stages: [
          { id: 'ci:lint', label: 'lint', laneId: '.github/workflows/ci.yml' },
          { id: 'ci:test', label: 'test', laneId: '.github/workflows/ci.yml' },
          { id: 'ci:build', label: 'build', laneId: '.github/workflows/ci.yml' },
          { id: 'Dockerfile:builder', label: 'builder', laneId: 'Dockerfile' },
          { id: 'Dockerfile:runner', label: 'runner', laneId: 'Dockerfile' },
        ],
        edges: [
          { from: 'ci:lint', to: 'ci:test', laneId: '.github/workflows/ci.yml' },
          { from: 'ci:test', to: 'ci:build', laneId: '.github/workflows/ci.yml' },
          { from: 'Dockerfile:builder', to: 'Dockerfile:runner', laneId: 'Dockerfile' },
        ],
      },
      timeline: {
        id: 'timeline',
        tier: 2,
        sourceMode: 'merge',
        stats: { totalEvents: 4, totalTags: 2 },
        events: [
          { kind: 'tag', id: 'v0.1.0', date: '2026-01-01', sha: '1111111', label: 'v0.1.0 · Initial release' },
          { kind: 'merge', id: '2222222', date: '2026-01-03', sha: '2222222', label: 'feat: add auth token' },
          { kind: 'merge', id: '3333333', date: '2026-01-05', sha: '3333333', label: 'fix: tighten routing' },
          { kind: 'tag', id: 'v0.2.0', date: '2026-05-10', sha: '4444444', label: 'v0.2.0 · Spatial Studio' },
        ],
      },
      waterfall: {
        id: 'waterfall',
        tier: 3,
        totalMs: 120,
        spans: [
          { id: 'sp-parse', label: 'parse-ast', startMs: 0, durationMs: 36, endMs: 36 },
          { id: 'sp-layout', label: 'layout-10-diagrams', startMs: 36, durationMs: 54, endMs: 90 },
          { id: 'sp-render', label: 'render-studio-html', startMs: 90, durationMs: 30, endMs: 120 },
        ],
      },
    },
  }

  const analysis = {
    nodes: [
      { id: 'src/auth/service.mjs', relPath: 'src/auth/service.mjs', lines: 220, fanIn: 4, fanOut: 2, churnCommits: 9, inCycle: true },
      { id: 'src/core/engine.mjs', relPath: 'src/core/engine.mjs', lines: 340, fanIn: 3, fanOut: 2, churnCommits: 6, inCycle: false },
      { id: 'src/entry/gateway.mjs', relPath: 'src/entry/gateway.mjs', lines: 180, fanIn: 1, fanOut: 2, churnCommits: 4, inCycle: false },
    ],
    edges: [
      { from: 'src/entry/gateway.mjs', to: 'src/auth/service.mjs' },
      { from: 'src/auth/service.mjs', to: 'src/data/user-repo.mjs' },
    ],
    cycles: [['src/auth/service.mjs', 'src/data/user-repo.mjs']],
    churn: { 'src/auth/service.mjs': { commits: 9 }, 'src/core/engine.mjs': { commits: 6 }, 'src/entry/gateway.mjs': { commits: 4 } },
    coupling: {},
  }

  return buildVisualViewModel({
    mode: 'visual-brief',
    locale,
    title: `${isEn ? 'Spatial Studio Upgrade' : '空间画布双语升级'}${injectXss}`,
    repoName: 'studio-demo',
    featureMap,
    analysis,
    evidence,
    diffOverlay: {
      modified: ['auth-svc'],
      addedNodes: [{ id: 'audit-log', domain: 'gate', title: isEn ? 'Audit Logger' : '审计日志器', summary: isEn ? 'Record verification trail' : '记录审批与变更轨迹', dependsOn: ['auth-svc'] }],
      removed: [{ id: 'legacy-cookie', reason: isEn ? 'Replaced by dual token' : '由双轨令牌替代', replacementId: 'auth-svc' }],
      featureChanges: {
        'auth-svc': {
          state: 'modified',
          before: isEn ? 'Single cookie check' : '旧版单轨 Cookie',
          after: isEn ? 'Dual-track token & cookie' : '双轨令牌与会话校验',
          scopeFiles: ['src/auth/service.mjs', 'src/auth/token.mjs'],
          criteriaRefs: ['C1', 'C2'],
          note: `${isEn ? 'Migrated token check' : '已切换双轨校验'}${injectHostPath ? ` [${injectHostPath}]` : ''}`,
        },
      },
    },
    brief: {
      kind: 'task',
      confirmedState: 'confirmed',
      summary: `${isEn ? 'Upgrade orthogonal router and full bilingual studio' : '升级正交布局与双语空间画布'}${injectHostPath ? ` (${injectHostPath})` : ''}`,
      goals: [isEn ? 'Deterministic 10-diagram layouts' : '确定性 10 镜头纯函数布局'],
      nonGoals: [isEn ? 'No external CDN' : '不引入外网 CDN'],
      decisions: [isEn ? 'D1: Split client runtime into canvas and studio modules' : 'D1: 客户端拆分为画布与 Studio 双模块'],
      structuredDecisions: [
        { id: 'D1', title: isEn ? 'Modular Client Runtime' : '模块化客户端拆分', kind: 'technical', conclusion: isEn ? 'Split into canvas and studio modules' : '拆分为画布与 Studio 两模块', rationale: isEn ? 'Keep every file under 650 lines' : '保证单文件远低于 800 行上限' },
      ],
      openQuestions: [],
      pendingDecisions: [],
      criteria: [
        { id: 'C1', checked: true, text: isEn ? 'C1: All 10 diagrams lay out deterministically' : 'C1: 全部 10 镜头确定性布局' },
        { id: 'C2', checked: false, text: isEn ? 'C2: Bilingual Spatial Studio complete' : 'C2: 双语 Spatial Studio 交互完整' },
      ],
      scopeFiles: ['src/auth/service.mjs', 'src/auth/token.mjs'],
      fileDiffTruth: { 'src/auth/service.mjs': 'modified', 'src/auth/token.mjs': 'added' },
      flowDeltas: [isEn ? 'Auth middleware validates dual tokens' : '认证中间件校验双轨令牌'],
      childSlices: [
        { key: 'vs-1', title: isEn ? 'VS-1 Gate' : 'VS-1 人审门禁', status: 'implemented', done: true, wave: 1, dependsOn: [] },
        { key: 'vs-2', title: isEn ? 'VS-2 Extractors' : 'VS-2 十图证据', status: 'implemented', done: true, wave: 2, dependsOn: ['vs-1'] },
        { key: 'vs-3', title: isEn ? 'VS-3 Studio UI' : 'VS-3 空间画布', status: 'implementing', done: false, wave: 3, dependsOn: ['vs-2'] },
      ],
      critiqueRounds: [{ file: 'docs/specs/vs3.md', rounds: 2, lastRound: 2, lastVerdict: 'passed', approved: true }],
      prototypes: [
        { id: 'dir-a', title: isEn ? 'Direction A' : '方向 A 空间工作台', selected: true, kind: 'iframe', srcdoc: '<!doctype html><div>Safe Direction A</div>', caption: isEn ? 'Primary candidate' : '首选方案' },
        { id: 'dir-b', title: isEn ? 'Direction B' : '方向 B 紧凑蓝图', selected: false, kind: 'url', url: 'https://example.com/dir-b', caption: isEn ? 'Alternative' : '备选方案' },
        { id: 'bad-js', title: 'Bad JS', selected: false, kind: 'url', url: 'javascript:alert(1)' },
        { id: 'bad-data', title: 'Bad Data', selected: false, kind: 'url', url: 'data:text/html,<script>alert(1)</script>' },
        { id: 'bad-vb', title: 'Bad VB', selected: false, kind: 'url', url: 'vbscript:msgbox(1)' },
        { id: 'huge-proto', title: 'Huge Inline', selected: false, kind: 'iframe', srcdoc: `<div>${'A'.repeat(520 * 1024)}</div>` },
      ],
      nav: {
        parentBriefHref: './master-visual-studio.html',
        childBriefLinks: [
          { key: 'vs-1', title: isEn ? 'VS-1 Gate' : 'VS-1 人审门禁', status: 'implemented', wave: 1, href: './vs-1.html?from=master-visual-studio' },
          { key: 'vs-2', title: isEn ? 'VS-2 Extractors' : 'VS-2 十图证据', status: 'implemented', wave: 2, href: './vs-2.html?from=master-visual-studio' },
          { key: 'vs-3', title: isEn ? 'VS-3 Studio UI' : 'VS-3 空间画布', status: 'implementing', wave: 3, href: './vs-3.html?from=master-visual-studio' },
        ],
        siblingBriefLinks: [
          { key: 'vs-1', title: isEn ? 'VS-1 Gate' : 'VS-1 人审门禁', status: 'implemented', wave: 1, href: './vs-1.html?from=master-visual-studio' },
          { key: 'vs-2', title: isEn ? 'VS-2 Extractors' : 'VS-2 十图证据', status: 'implemented', wave: 2, href: './vs-2.html?from=master-visual-studio' },
        ],
      },
    },
    verdict: {
      state: 'implementing',
      status: isEn ? 'Implementing' : '实施中',
      tone: 'pass',
      priority: 4,
      summary: `${isEn ? 'VS-3 Spatial Studio implementation in progress' : 'VS-3 空间画布与布局引擎实施中'}${injectHostPath ? ` (${injectHostPath})` : ''}`,
    },
  })
}

export function registerVisualStudioUiCases(cases) {
  cases.push(['[VS3-C1-Layout] 正交路由单源 displayWidth、Kahn 显式回边与全部 10 镜头+Churn 确定性纯布局', async () => {
    const router = await import('../../kit/skills/lib/visual/router.mjs')
    const layoutMod = await import('../../kit/skills/lib/visual/layout.mjs')

    // 1. 单源复用 displayWidth + CJK 双宽测量与折行
    const routerSrc = readFileSync(join(WORK_ROOT, 'kit/skills/lib/visual/router.mjs'), 'utf8')
    if (/\bfunction\s+displayWidth\s*\(/.test(routerSrc)) {
      return 'router.mjs 禁止重复定义 displayWidth，必须从 ../markdown-scan.mjs 单源导入'
    }
    const cjkPx = router.measureTextPx('中文架构模块', 12)
    const asciiPx = router.measureTextPx('abcdef', 12)
    if (!(cjkPx > asciiPx * 1.4)) {
      return `CJK 双宽测量异常：cjkPx=${cjkPx}, asciiPx=${asciiPx}`
    }
    const wrapped = router.wrapVisualText('超长中文架构模块名称需要正确按可用宽度自动折行而绝不溢框', 110, { fontSize: 12 })
    if (!Array.isArray(wrapped) || wrapped.length < 2) {
      return `CJK 文本未正确自动折行：${JSON.stringify(wrapped)}`
    }

    // 2. Kahn 拓扑显式标记回边（不静默丢环）
    const topo = router.kahnTopoSortWithBackEdges(['a', 'b', 'c'], [['a', 'b'], ['b', 'c'], ['c', 'a']])
    if (topo.order.length !== 3 || topo.backEdgeKeys.size < 1) {
      return `kahnTopoSortWithBackEdges 未保留全部节点或未显式标记回边：${JSON.stringify({ order: topo.order, back: [...topo.backEdgeKeys] })}`
    }

    // 3. 10 镜头 + Churn 确定性布局与防裁断/防压盖断言
    const vm = makeRichTenDiagramFixture({ locale: 'zh-CN' })
    const layouts = layoutMod.computeVisualLayouts(vm)
    const expectedIds = ['architecture', 'workflow', 'tree', 'erd', 'class', 'sequence', 'lifecycle', 'dataflow', 'timeline', 'waterfall', 'churn-hotspots']
    for (const id of expectedIds) {
      const diag = layouts.diagrams[id]
      if (!diag || !(diag.width > 0) || !(diag.height > 0) || !Array.isArray(diag.nodes) || diag.nodes.length === 0) {
        return `镜头 ${id} 布局为空或尺寸非法：${JSON.stringify({ w: diag?.width, h: diag?.height, n: diag?.nodes?.length })}`
      }
      if (!Array.isArray(diag.boxes) || diag.boxes.length !== diag.nodes.length) {
        return `镜头 ${id} 缺少供 VS-4 消费的 boxes 数组`
      }
    }

    // 多行 7 域 architecture 底部零裁断断言
    const arch = layouts.diagrams.architecture
    for (const d of arch.domains ?? []) {
      if (d.y + d.h > arch.height + 0.5 || d.x + d.w > arch.width + 0.5) {
        return `architecture 域 ${d.id} 越出画布边界被裁断：box=(${d.x},${d.y},${d.w},${d.h}) canvas=(${arch.width},${arch.height})`
      }
    }

    // workflow 保留显式 isBackEdge
    if (!(layouts.diagrams.workflow.edges ?? []).some((e) => e.isBackEdge === true)) {
      return 'workflow 布局丢失了显式回边 isBackEdge 标记'
    }

    // tree >=3 叶子纵向叠放
    if (!(layouts.diagrams.tree.meta?.stackedLeafGroups >= 1)) {
      return `tree 未对 >=3 叶子启用纵向堆叠：${JSON.stringify(layouts.diagrams.tree.meta)}`
    }

    // erd 接入 placeEdgeLabels，任意已放置 labelBox 不得压盖实体框
    const erd = layouts.diagrams.erd
    const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
    for (const e of erd.edges ?? []) {
      if (!e.labelBox) continue
      for (const n of erd.nodes ?? []) {
        if (overlaps(e.labelBox, n)) {
          return `erd 边标签 ${e.label} 压盖实体框 ${n.id}`
        }
      }
    }

    // class 区分 kind 与实/虚线
    const clsNodes = new Map(layouts.diagrams.class.nodes.map((n) => [n.id, n]))
    if (clsNodes.get('Storage')?.kind !== 'trait' || clsNodes.get('PgStore')?.kind !== 'struct') {
      return `class 布局未保留 kind 标注：${JSON.stringify(layouts.diagrams.class.nodes)}`
    }
    const implEdge = layouts.diagrams.class.edges.find((e) => e.kind === 'implements')
    const extEdge = layouts.diagrams.class.edges.find((e) => e.kind === 'extends')
    if (implEdge?.lineStyle !== 'dashed' || extEdge?.lineStyle !== 'solid') {
      return `class 继承/实现虚实线区分异常：impl=${implEdge?.lineStyle}, ext=${extEdge?.lineStyle}`
    }

    // sequence 多入口链 + 真实符号
    if ((layouts.diagrams.sequence.chains?.length ?? 0) < 2) {
      return `sequence 未保留多入口切换链：${JSON.stringify(layouts.diagrams.sequence.chains)}`
    }

    // lifecycle 多状态机分组绝不混叠（分组边界盒互不相交）
    const lc = layouts.diagrams.lifecycle
    if ((lc.groups?.length ?? 0) < 2 || (lc.machines?.length ?? 0) < 2) {
      return `lifecycle 未按状态机独立分组：groups=${lc.groups?.length}, machines=${lc.machines?.length}`
    }
    if (overlaps(lc.groups[0], lc.groups[1])) {
      return `lifecycle 两个独立状态机分组发生混叠重叠：${JSON.stringify(lc.groups)}`
    }

    // dataflow 按流水线分泳道
    if ((layouts.diagrams.dataflow.groups?.length ?? 0) < 2) {
      return `dataflow 未按多流水线分泳道：${JSON.stringify(layouts.diagrams.dataflow.groups)}`
    }

    // timeline 压缩 >4x 静默期
    if ((layouts.diagrams.timeline.quietBreaks?.length ?? 0) < 1) {
      return 'timeline 未对 >4x 中位间隔的静默期插入视觉压缩断口'
    }

    // waterfall 真实耗时条
    if (layouts.diagrams.waterfall.totalMs !== 120 || layouts.diagrams.waterfall.nodes.length !== 3) {
      return `waterfall 布局异常：${JSON.stringify(layouts.diagrams.waterfall.meta)}`
    }

    return true
  }])

  cases.push(['[VS3-C2-StudioUI] 完整双语 Spatial Studio 交互还原、10 镜头 HUD、JS 语法验真与中英零混杂', async () => {
    const vmZh = makeRichTenDiagramFixture({ locale: 'zh-CN' })
    const outZh = renderVisualViewModelHtml(vmZh)
    const parseErrZh = assertAllScriptsValid(outZh.html, 'studio-zh')
    if (parseErrZh) return parseErrZh

    const requiredAnchors = [
      'id="pf-parent-bar"', 'class="pf-sibling-rail"', 'id="btn-cmdk"', 'id="btn-walk-start"',
      'id="btn-help"', 'id="btn-theme"', 'id="btn-followup-ctx"', 'id="walk-bar"',
      'id="panel-brief"', 'id="panel-canvas"', 'id="panel-prototypes"', 'id="pf-inspector"',
      'id="pf-cmdk"', 'id="prompt-dialog"', 'id="pf-selection-float"', 'id="clipboard-fallback"',
      'id="pf-bp-workspace"', 'id="pf-bp-search"', 'id="pf-role-legend"',
      'id="btn-reach-mode"', 'id="btn-route-mode"', 'id="btn-edge-mode"', 'id="btn-wheel-mode"',
      'id="btn-only-diff"', 'id="btn-reset-layout"', 'id="zoom-readout"',
      'data-act="zoom-fit"', 'data-act="export-svg"', 'data-act="export-png"',
      'data-proto-mode="compare"', 'pf-wave-panel', 'pf-decision-panel', 'pf-chain-panel', 'pf-criteria-sec',
      'id="pf-viewmodel"', 'data-diagram-tab="architecture"', 'data-diagram-tab="workflow"',
      'data-diagram-tab="tree"', 'data-diagram-tab="erd"', 'data-diagram-tab="class"',
      'data-diagram-tab="sequence"', 'data-diagram-tab="lifecycle"', 'data-diagram-tab="dataflow"',
      'data-diagram-tab="timeline"', 'data-diagram-tab="waterfall"', 'data-diagram-tab="churn-hotspots"',
    ]
    for (const anchor of requiredAnchors) {
      if (!outZh.html.includes(anchor)) {
        return `zh-CN Spatial Studio 缺失关键界面/交互锚点：${anchor}`
      }
    }
    if (!outZh.html.includes('· 证') || !outZh.html.includes('变更蓝图') || !outZh.html.includes('向 AI 提问')) {
      return 'zh-CN Spatial Studio 缺少中文双语角标或核心顶栏文案'
    }

    // MF-2 + MF-3 运行时实证：在 node:vm 沙盒中实跑渲染出的客户端脚本，校验次入口链边检视与双语 Inspector 纯度
    const probeZh = runClientStudioProbe(outZh.html)
    if (!probeZh || probeZh.I18N?.dockRoute !== '路径探测') {
      return `MF-3 回归：zh-CN 客户端 I18N 缺少 dockRoute：${JSON.stringify(probeZh?.I18N?.dockRoute)}`
    }
    probeZh.S.seqIdx = 0
    const seqEdge0 = probeZh.getEdgeInspectorSpec('sequence', 'src/entry/gateway.mjs', 'src/auth/service.mjs')
    if (seqEdge0?.title !== 'verifyToken()') {
      return `MF-2 回归：sequence 主入口链(seqIdx=0)边检视未命中 verifyToken()：${JSON.stringify(seqEdge0)}`
    }
    probeZh.S.seqIdx = 1
    const seqEdge1 = probeZh.getEdgeInspectorSpec('sequence', 'src/cli/run.mjs', 'src/core/engine.mjs')
    if (seqEdge1?.title !== 'runEngine()') {
      return `MF-2 回归：sequence 切换次入口链(seqIdx=1)后边检视未命中 runEngine()：${JSON.stringify(seqEdge1)}`
    }
    const zhTabs = ['architecture', 'workflow', 'tree', 'erd', 'class', 'sequence', 'lifecycle', 'dataflow', 'timeline', 'waterfall', 'churn-hotspots']
    const bannedZhInspWords = ['Path (R)', 'Global View', 'Participant', 'Milestone', 'Hotspot', 'shown', 'total', 'Stage ', 'hops', 'start', 'dur', 'end', 'items', 'base', 'sub', 'Span', 'Flow', 'Tag', 'fanIn', 'fanOut', 'LOC', 'ERD']
    for (const tab of zhTabs) {
      const firstId = tab === 'architecture'
        ? probeZh.DM.tree?.nodes?.[0]?.id
        : (tab === 'sequence' ? probeZh.DM.diagrams?.sequence?.chains?.[0]?.nodes?.[0]?.id : probeZh.DM.diagrams?.[tab]?.nodes?.[0]?.id)
      probeZh.S.seqIdx = 0
      const sp = firstId ? probeZh.getInspectorSpec(tab, firstId) : null
      if (!sp) return `MF-3 回归：zh-CN 镜头 ${tab} 节点 ${firstId} Inspector 返回空`
      const texts = [sp.pill, sp.uT, sp.dT, sp.aT, ...(sp.metrics || []).map((m) => String(m[1])), probeZh.buildDiagramContext(tab, '', 'boundary', '')]
      for (const txt of texts) {
        for (const bad of bannedZhInspWords) {
          if (String(txt) === bad || (bad.endsWith(' ') && String(txt).startsWith(bad))) {
            return `MF-3 回归：zh-CN 镜头 ${tab} Inspector 残留硬编码英文「${bad}」（实得「${txt}」）`
          }
        }
      }
    }

    // 英文模式全量双语验证（零中文 UI 残留）
    const vmEn = makeRichTenDiagramFixture({ locale: 'en' })
    const outEn = renderVisualViewModelHtml(vmEn)
    const parseErrEn = assertAllScriptsValid(outEn.html, 'studio-en')
    if (parseErrEn) return parseErrEn
    const probeEn = runClientStudioProbe(outEn.html)
    const enSeqSp = probeEn.getInspectorSpec('sequence', probeEn.DM.diagrams?.sequence?.chains?.[0]?.nodes?.[0]?.id)
    const enGlobalCtx = probeEn.buildDiagramContext('architecture', '', 'boundary', '')
    if (enSeqSp?.pill !== 'Participant' || !enGlobalCtx.includes('Global View') || probeEn.I18N?.inspRouteBtn !== 'Path (R)') {
      return `MF-3 回归：en Inspector 英文词条异常：pill=${enSeqSp?.pill}, ctx=${enGlobalCtx}`
    }
    for (const enTok of ['Change Blueprint', 'Architecture Canvas', 'Prototypes', 'Ask AI', '· E', 'Changed Modules', 'Compare Side-by-Side']) {
      if (!outEn.html.includes(enTok)) {
        return `en Spatial Studio 缺少英文双语界面文案：${enTok}`
      }
    }
    // 剔除 JSON 中的用户数据 subtitle 后，英文 DOM/JS 不得残留硬编码中文界面文案
    const enWithoutJson = outEn.html.replace(/<script[^>]*type="application\/json"[^>]*>[\s\S]*?<\/script>/gi, '')
    for (const leakedZh of ['变更蓝图', '架构画布', '向 AI 提问', '追踪波及', '路径探测', '适配全图', '已拍板决策', '冻结验收标准清单', '· 证']) {
      if (enWithoutJson.includes(leakedZh)) {
        return `en Spatial Studio DOM/JS 残留硬编码中文文案：${leakedZh}`
      }
    }

    // 检查全部 9 个 VS-3 视觉模块存在、<=650L、零 FORBIDDEN_PLATFORM_RE
    const visualModules = [
      'router.mjs', 'layout-diagrams.mjs', 'layout-charts.mjs', 'layout.mjs',
      'render-svg.mjs', 'render-styles.mjs', 'render-client-canvas.mjs', 'render-client-studio.mjs', 'render.mjs',
    ]
    for (const mod of visualModules) {
      const abs = join(WORK_ROOT, 'kit', 'skills', 'lib', 'visual', mod)
      if (!existsSync(abs)) return `缺少 VS-3 模块：kit/skills/lib/visual/${mod}`
      const txt = readFileSync(abs, 'utf8')
      const lines = txt.replace(/\r\n/g, '\n').split('\n').length
      if (lines > 650) return `kit/skills/lib/visual/${mod} 超 650 行规格上限（实测 ${lines}L）`
      const hit = FORBIDDEN_PLATFORM_RE.exec(txt)
      if (hit) return `kit/skills/lib/visual/${mod} 触犯 checkPlatformLock 禁词：${hit[0]}`
    }

    return true
  }])

  cases.push(['[VS3-C3-SecurityAndBudget] 安全红线（零宿主路径含Win双反斜杠/XSS/协议白名单/沙盒/512KB/?from=白名单）与分层体积预算（<180KB/<320KB）', async () => {
    const homeNative = homedir()
    const homeFwd = homeNative.replace(/\\/g, '/')
    const homeJsonEsc = homeNative.replace(/\\/g, '\\\\')
    const xssPayload = '<script>alert("vs3-xss")</script>'
    const vmRich = makeRichTenDiagramFixture({ locale: 'zh-CN', injectHostPath: `${homeNative}\\secret\\a.mjs ${homeFwd}/secret-project/file.mjs`, injectXss: xssPayload })
    const outRich = renderVisualViewModelHtml(vmRich)

    // 1. 全 10 镜头 Studio 体积 < 320 KB
    if (outRich.bytes >= 320 * 1024) {
      return `全 10 镜头 Studio HTML 超出 320 KB 分层预算：${outRich.bytes} B`
    }

    // 2. 纯简报（无多图激活）体积 < 180 KB 且跳过非必要懒渲染 SVG 构建器（SF-1）
    const vmLite = buildVisualViewModel({
      mode: 'visual-brief',
      locale: 'zh-CN',
      title: 'Lite Brief',
      repoName: 'lite-demo',
      featureMap: {
        version: 2,
        domains: [{ id: 'core', name: '核心域' }],
        features: [{ id: 'auth', domain: 'core', title: '认证', modules: ['src/auth.mjs'], dependsOn: [] }],
      },
      evidence: { activeTabs: [{ id: 'architecture', tier: 1, title: '架构全景' }], skippedTabs: [], diagrams: {} },
      diffOverlay: { modified: ['auth'] },
      brief: { kind: 'task', goals: ['轻简报体积预算'], decisions: ['D1: 保持轻量'], criteria: [{ id: 'C1', checked: true, text: 'C1: <180KB' }] },
      verdict: { state: 'confirmed', status: '已确认', tone: 'pass', priority: 1 },
    })
    const outLite = renderVisualViewModelHtml(vmLite)
    if (outLite.bytes >= 180 * 1024) {
      return `纯简报 HTML 超出 180 KB 分层预算：${outLite.bytes} B`
    }
    if (outLite.html.includes('function buildWorkflowSvg') || outLite.html.includes('function buildErdSvg') || outLite.html.includes('function buildWaterfallSvg')) {
      return 'SF-1 回归：纯简报无多图激活时仍注入了未使用的客户端 SVG 构建器'
    }

    // 3. 零宿主机绝对路径泄露（涵盖正斜杠、原生单反斜杠与 JSON 转义双反斜杠，且必须实证载荷已落入 #pf-viewmodel）
    const vmJsonMatch = outRich.html.match(/<script id="pf-viewmodel" type="application\/json">([\s\S]*?)<\/script>/)
    if (!vmJsonMatch) return '缺少内嵌 #pf-viewmodel JSON 载荷'
    const vmJsonRaw = vmJsonMatch[1]
    const vmPayload = JSON.parse(vmJsonRaw)
    const gwNode = (vmPayload.tree?.nodes || []).find((n) => n.id === 'gateway')
    const authNode = (vmPayload.tree?.nodes || []).find((n) => n.id === 'auth-svc')
    for (const [field, val] of [
      ['verdict.summary', vmPayload.verdict?.summary],
      ['tree.nodes[gateway].description', gwNode?.description],
      ['tree.nodes[auth-svc].changeDetail.note', authNode?.changeDetail?.note],
    ]) {
      const s = String(val || '')
      if (!s.includes('~\\secret\\a.mjs') || !s.includes('~/secret-project/file.mjs')) {
        return `MF-1 回归：注入宿主路径未在 #pf-viewmodel.${field} 完成清洗落位：${JSON.stringify(s)}`
      }
    }
    for (const marker of new Set([homeNative, homeFwd, homeJsonEsc].filter((s) => s.length >= 4))) {
      if (outRich.html.includes(marker) || vmJsonRaw.includes(marker)) {
        return `MF-1 回归：落盘 HTML 或内嵌 JSON 泄露了宿主机绝对路径（形态：${marker.slice(0, 12)}...）`
      }
    }
    const cycMeta = { tag: 'cycle-guard' }; cycMeta.self = cycMeta
    const outCycle = renderVisualViewModelHtml({ ...vmLite, verdict: { ...vmLite.verdict, meta: cycMeta } })
    if (!outCycle.html.includes('cycle-guard')) return 'stripHomedirDeep 循环引用防护未保留正常字段'

    // 4. 零未转义 XSS 与外部联网请求
    if (outRich.html.includes(xssPayload)) {
      return '渲染 HTML 未转义标题中的 <script> XSS 载荷'
    }
    if (/<(?:script|link)\b[^>]+https?:\/\//i.test(outRich.html)) {
      return '渲染 HTML 含外部联网脚本或样式依赖'
    }

    // 5. 危险协议拦截 + 合法链接保留 + iframe 严禁 allow-same-origin + 512KB 拦截
    if (/(?:href|src)="\s*(?:javascript|data|vbscript):/i.test(outRich.html)) {
      return '渲染 HTML 放行了 javascript:/data:/vbscript: 危险协议'
    }
    if (!outRich.html.includes('href="https://example.com/dir-b"')) {
      return '渲染 HTML 误伤了合法 https: 原型链接'
    }
    const iframeMatches = [...outRich.html.matchAll(/<iframe\b[^>]*>/gi)]
    if (iframeMatches.length === 0) return '合法 HTML 原型未渲染沙盒 iframe'
    for (const im of iframeMatches) {
      if (!/sandbox="allow-scripts"/i.test(im[0]) || /allow-same-origin/i.test(im[0])) {
        return `原型 iframe 沙盒属性不安全：${im[0]}`
      }
    }
    if (outRich.html.includes('A'.repeat(1024))) {
      return '超过 512 KB 的原型 srcdoc 未被阻止内联渲染'
    }

    // 6. ?from= 白名单正则正反校验
    const { SAFE_FROM_BRIEF_RE_SRC } = await import('../../kit/skills/lib/visual/render-client-studio.mjs')
    const fromRe = new RegExp(SAFE_FROM_BRIEF_RE_SRC)
    if (!fromRe.test('master-visual-studio') || fromRe.test('../evil') || fromRe.test('javascript:alert(1)') || fromRe.test('http://evil.com')) {
      return `?from= 白名单正则校验异常：${SAFE_FROM_BRIEF_RE_SRC}`
    }

    return true
  }])
}
