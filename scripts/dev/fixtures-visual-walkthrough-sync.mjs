/**
 * fixtures-visual-walkthrough-sync.mjs —— Slice E4 (`visual-walkthrough-context-sync`, Issue #276)
 * C1..C6 正反双向契约断言 + 双产物（全 10 类图 architecture-map 与 Living Visual Brief）
 * 真浏览器 Chrome CDP 多视口浅深色端到端实证。
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Script } from 'node:vm'

import { extractMultiDiagramEvidence } from '../../kit/skills/lib/static-evidence.mjs'
import { analyzeRepoStatic } from '../../kit/skills/lib/static-analyzer.mjs'
import { projectVisualBriefViewModel, upsertVisualBrief } from '../../kit/skills/lib/visual-brief.mjs'
import { buildVisualModel } from '../../kit/skills/lib/visual-layout.mjs'
import { renderVisualHtml } from '../../kit/skills/lib/visual-render.mjs'
import { buildStylesCss } from '../../kit/skills/lib/visual-render-assets.mjs'
import { buildClientCameraScript } from '../../kit/skills/lib/visual-render-client-camera.mjs'
import { buildClientCoreScript } from '../../kit/skills/lib/visual-render-client.mjs'
import { buildIndexedVisualPayload } from '../../kit/skills/lib/visual-render-svg.mjs'
import { withHeadlessChromeCdp } from './cdp-helper.mjs'
import { gitCommitFast, gitInit, gitSync, rmTree, tmpProject } from './fixtures-helpers.mjs'

function extractStyleCss(html) {
  const m = /<style>([\s\S]*?)<\/style>/i.exec(html)
  return m ? m[1] : ''
}

function extractInlineScripts(html) {
  return [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .filter((m) => !/type=["']application\/json["']/i.test(m[0]))
    .map((m) => m[1])
}

function parseVisualDataJson(html) {
  const m = /<script id="pf-visual-data" type="application\/json">([\s\S]*?)<\/script>/i.exec(html)
  return m ? JSON.parse(m[1]) : null
}

function makeTenDiagramRepo() {
  const dir = tmpProject({
    'package.json': JSON.stringify({ name: 'walk-sync-demo', version: '1.0.0' }, null, 2) + '\n',
    'prisma/schema.prisma': [
      'model Account {',
      '  id Int @id',
      '  email String',
      '  tier String',
      '  createdAt DateTime',
      '  updatedAt DateTime',
      '  orders Order[]',
      '}',
      'model Order {',
      '  id Int @id',
      '  accountId Int',
      '  status String',
      '  amount Int',
      '  account Account @relation(fields: [accountId], references: [id])',
      '}',
    ].join('\n') + '\n',
    'src/ui/canvas.mjs': "import { runOrder } from '../services/order.mjs'\nexport const renderCanvas = () => runOrder()\n",
    'src/services/order.mjs': [
      "import { saveOrder } from '../db/store.mjs'",
      "export type OrderStatus = 'draft' | 'paid' | 'shipped' | 'done'",
      "export const ORDER_TRANSITIONS = { draft: ['paid'], paid: ['shipped', 'done'], shipped: ['done'] }",
      "export function runOrder(cur = 'draft') { if (cur === 'draft') return saveOrder(); return 'done' }",
    ].join('\n') + '\n',
    'src/db/store.mjs': "import { writeAudit } from './audit.mjs'\nexport class BaseRepo {}\nexport class OrderRepo extends BaseRepo {}\nexport class AuditRepo extends BaseRepo {}\nexport class RefundRepo extends BaseRepo {}\nexport const saveOrder = () => writeAudit(new OrderRepo())\n",
    'src/db/audit.mjs': 'export function writeAudit(x) { return Boolean(x) }\n',
    '.github/workflows/ci.yml': [
      'name: CI',
      'on: [push]',
      'jobs:',
      '  lint:',
      '    runs-on: ubuntu-latest',
      '    steps: [{ run: echo lint }]',
      '  test:',
      '    needs: lint',
      '    runs-on: ubuntu-latest',
      '    steps: [{ run: echo test }]',
    ].join('\n') + '\n',
    'docs/feature-map.json': JSON.stringify({
      version: 2,
      repoName: 'walk-sync-demo',
      domains: [
        { id: 'ui', name: '视图层', description: '前端交互与画布' },
        { id: 'core', name: '核心服务', description: '业务编排与落库' },
      ],
      features: [
        { id: 'canvas-ui', name: '空间画布', domain: 'ui', entrypoints: ['src/ui/canvas.mjs'], modules: ['src/ui/canvas.mjs'], tests: ['test/ui.test.mjs'], dependsOn: ['order-svc'] },
        { id: 'order-svc', name: '订单编排', domain: 'core', entrypoints: ['src/services/order.mjs'], modules: ['src/services/order.mjs'], tests: ['test/order.test.mjs'], dependsOn: ['order-repo'] },
        { id: 'order-repo', name: '订单仓储', domain: 'core', entrypoints: ['src/db/store.mjs'], modules: ['src/db/store.mjs', 'prisma/schema.prisma'], tests: ['test/repo.test.mjs'], dependsOn: [] },
      ],
      flows: [{
        id: 'checkout-flow',
        name: '下单主链路',
        actors: ['user', 'system'],
        features: ['canvas-ui', 'order-svc', 'order-repo'],
        steps: [
          { feature: 'canvas-ui', actor: 'user', action: '触发下单' },
          { feature: 'order-svc', actor: 'system', action: '校验状态机' },
          { feature: 'order-repo', actor: 'system', action: '持久化落库' },
        ],
      }],
    }, null, 2) + '\n',
  })
  gitInit(dir, { branch: 'main', message: 'feat: initial walk-sync repo' })
  gitSync(dir, ['tag', 'v0.1.0'])
  writeFileSync(join(dir, 'src/services/order.mjs'), readFileSync(join(dir, 'src/services/order.mjs'), 'utf8') + '// tick\n', 'utf8')
  gitCommitFast(dir, 'feat: order state transition update')
  gitSync(dir, ['tag', 'v0.2.0'])
  return dir
}

const SAMPLE_SPANS = [
  { id: 'sp-analyze', label: 'static-analyze', startMs: 0, durationMs: 42 },
  { id: 'sp-layout', label: 'multi-diagram-layout', startMs: 42, durationMs: 28 },
  { id: 'sp-render', label: 'render-visual-html', startMs: 70, durationMs: 14 },
]

export function registerVisualWalkthroughSyncCases(cases) {
  cases.push(['[WalkSync-C1] visual-brief/visual-layout/visual-render-svg 保留 tab/kind 元信息、非架构空目标不伪造且 architecture-map 零膨胀', async () => {
    const dir = makeTenDiagramRepo()
    try {
      const sc = upsertVisualBrief(dir, {
        briefKey: 'walk-c1',
        kind: 'task',
        title: '导览上下文同步 C1',
        verdict: '验证 tab 与 kind 元信息不丢失',
        affectedFeatures: ['order-svc'],
        goals: ['保持导览严格停留在当前视图'],
        flowDeltas: ['order-svc 异步落库链路'],
        decisions: ['客户端单源派生 9 类图步骤'],
        openQuestions: ['是否保留历史快捷键提示？'],
      })
      const proj = projectVisualBriefViewModel({ mainRoot: dir, workRoot: dir, sidecar: sc.sidecar })
      const wk = proj.visualModel.walkthrough || []
      const wfStep = wk.find((s) => s.tab === 'workflow')
      const openStep = wk.find((s) => s.tab === 'brief')
      if (!wfStep || wfStep.kind !== 'flow-delta') {
        return `visual-brief/visual-layout 丢弃了 workflow 步骤的 tab 或 kind：${JSON.stringify(wk)}`
      }
      if (!openStep || openStep.kind !== 'open') {
        return `visual-brief/visual-layout 丢弃了 brief 待确认问题步骤的 tab 或 kind：${JSON.stringify(wk)}`
      }
      if (openStep.targetId !== '') {
        return `brief 步骤违规伪造了架构 targetId（期望空串）：${JSON.stringify(openStep)}`
      }

      // 直接调用 buildVisualModel 正反测试：非 architecture 空 targetId 不得填充 tree.nodes[idx]
      const fm = JSON.parse(readFileSync(join(dir, 'docs/feature-map.json'), 'utf8'))
      const customModel = buildVisualModel({
        featureMap: fm,
        mode: 'visual-brief',
        briefSpec: {
          walkthrough: [
            { title: '蓝图待确认', detail: '不绑定画布节点', tab: 'brief', kind: 'open', targetId: '' },
            { title: '原型方案 A', detail: '原型步', tab: 'prototypes', kind: 'proto', targetId: '' },
            { title: '架构默认补全', detail: '架构空目标允许回退', tab: 'architecture', targetId: '' },
          ],
        },
      })
      if (customModel.walkthrough[0].tab !== 'brief' || customModel.walkthrough[0].targetId !== '') {
        return `buildVisualModel 破坏了 brief 步 tab/空 targetId：${JSON.stringify(customModel.walkthrough[0])}`
      }
      if (customModel.walkthrough[1].tab !== 'prototypes' || customModel.walkthrough[1].targetId !== '') {
        return `buildVisualModel 破坏了 prototypes 步 tab/空 targetId：${JSON.stringify(customModel.walkthrough[1])}`
      }
      if (customModel.walkthrough[2].tab !== 'architecture' || !customModel.walkthrough[2].targetId) {
        return `architecture 步空 targetId 未正确回退有效架构节点：${JSON.stringify(customModel.walkthrough[2])}`
      }

      // 默认树导览必须显式带 tab: 'architecture'
      const defaultModel = buildVisualModel({ featureMap: fm, mode: 'architecture-map' })
      if (!defaultModel.walkthrough.every((s) => s.tab === 'architecture')) {
        return `默认 architecture 导览步缺少 tab:'architecture'：${JSON.stringify(defaultModel.walkthrough)}`
      }

      // payload 校验：visual-brief 保留 tab/kind；architecture-map 省略 walkthrough（零膨胀）
      const briefPayload = buildIndexedVisualPayload(customModel, { mode: 'visual-brief' })
      if (!briefPayload.walkthrough || briefPayload.walkthrough[0].tab !== 'brief' || briefPayload.walkthrough[0].kind !== 'open') {
        return `visual-brief payload 未透出 tab/kind：${JSON.stringify(briefPayload.walkthrough)}`
      }
      const archPayload = buildIndexedVisualPayload(defaultModel, { mode: 'architecture-map' })
      if ('walkthrough' in archPayload) {
        return `architecture-map payload 违规包含 walkthrough 导致 JSON 膨胀：${JSON.stringify(archPayload.walkthrough)}`
      }
      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['[WalkSync-C2] 客户端 gWk() 按 (S.v, S.d, S.od) 动态派生全 10 类图与蓝图/原型步骤并单源复用 getInspectorSpec', async () => {
    const js = buildClientCoreScript({ isBrief: true, hasDiff: true, hasWalkthrough: true })
    if (!js.includes('function gWk(')) return '客户端脚本缺少上下文步骤生成器 function gWk()'
    if (!js.includes('getInspectorSpec(S.d,')) return '客户端 gWk() 未单源复用 getInspectorSpec(S.d, ...)'
    if (!js.includes('function syncWk(')) return '客户端脚本缺少切页联动重算 function syncWk()'
    if (js.includes('wk=DM.walkthrough||nodes.map')) {
      return '客户端脚本仍残留旧版全局静态数组 wk=DM.walkthrough'
    }
    if (js.includes('const st=wk[S.wi],nd=nodeById.get(st.targetId),tb=st.tab||AR')) {
      return 'rWk() 仍残留旧版强行跨页跳转回 architecture 的实现'
    }
    return true
  }])

  cases.push(['[WalkSync-C3] 10 类图 nRc 含 waterfall 整行包围盒与兜底、fCm 空 rc/有限数/宽长节点防裁切与 sMt 精确避让', async () => {
    const camJs = buildClientCameraScript()
    const coreJs = buildClientCoreScript({ isBrief: false, hasDiff: false, hasWalkthrough: true })
    if (!camJs.includes('Number.isFinite') || !camJs.includes('clp(asp(s)') || !camJs.includes('sMt(rc,{x:0,y:0,w:tw,h:th})')) {
      return 'fCm 缺少有限数校验、宽高比夹紧或 sMt 精确右侧抽屉避让计算'
    }
    if (!coreJs.includes("'waterfall'") || !coreJs.includes('function wfBox(')) {
      return 'idxTab/nRc 缺少 waterfall 整行（标签 + 耗时条）包围盒计算'
    }

    // 独立 VM 沙盒验证 fCm 面对空 rc、NaN 坐标、超宽 waterfall 行与超高 ERD 实体不抛错且零裁切
    const calls = []
    const harness = `
      const M = Math, RN = Math.round, PI = 'pf-inspector', IC = 'is-collapsed', W = { innerWidth: 1280, requestAnimationFrame: (f) => 0, cancelAnimationFrame: () => {}, addEventListener: () => {} };
      let mockRc = { width: 1200, height: 700, left: 0, top: 0 };
      const svgWf = { parentElement: null, getAttribute: () => '0 0 1000 400', getBoundingClientRect: () => mockRc };
      const svgErd = { parentElement: null, getAttribute: () => '0 0 1000 900', getBoundingClientRect: () => mockRc };
      const inspEl = { hidden: false, classList: { contains: () => false }, getBoundingClientRect: () => ({ width: 348 }) };
      let useNullRc = false;
      const D = {
        documentElement: {}, body: {},
        getElementById: (id) => id === 'pf-inspector' ? (useNullRc ? null : inspEl) : (id === 'svg-waterfall' ? svgWf : (id === 'svg-erd' ? (useNullRc ? { parentElement: null, getAttribute: () => '0 0 1000 900', getBoundingClientRect: () => ({ width: 0, height: 0 }) } : svgErd) : null)),
        addEventListener: () => {},
      };
      const G = (i) => D.getElementById(i), A = (e, k) => e && e.getAttribute ? e.getAttribute(k) : '', SA = () => {}, T = () => {}, H = () => {}, ON = () => {}, CC = (e, c) => Boolean(e && e.classList && e.classList.contains(c)), CL = () => null;
      const S = { d: 'architecture', cm: {}, sel: { tab: '', id: '' }, hov: { tab: '', id: '' }, hovEdge: '', selEdge: null };
      let mockNodeRect = { x: 10, y: 20, w: 900, h: 34, cx: 460, cy: 37 };
      const nRc = () => mockNodeRect;
      ${camJs}
      aTo = (id, nv) => { __calls.push({ id, nv }); };
      S.cm.waterfall = { base: { x: 0, y: 0, w: 1000, h: 400 }, vb: { x: 0, y: 0, w: 1000, h: 400 }, cvb: { x: 0, y: 0, w: 1000, h: 400 }, tgt: { x: 0, y: 0, w: 1000, h: 400 } };
      S.cm.erd = { base: { x: 0, y: 0, w: 1000, h: 900 }, vb: { x: 0, y: 0, w: 1000, h: 900 }, cvb: { x: 0, y: 0, w: 1000, h: 900 }, tgt: { x: 0, y: 0, w: 1000, h: 900 } };
      // 1) 超宽 waterfall 节点不得被横向裁切
      invRc();
      fCm('waterfall', 'sp1');
      // 2) 超高 ERD 实体节点不得被纵向裁切
      mockNodeRect = { x: 100, y: 40, w: 240, h: 640, cx: 220, cy: 360 };
      invRc();
      fCm('erd', 'users');
      // 3) 空/零宽 rc 不抛错且输出有效有限坐标
      useNullRc = true;
      invRc();
      fCm('erd', 'users');
      // 4) NaN 坐标被拦截不调用 aTo
      mockNodeRect = { x: NaN, y: 0, w: 100, h: 50, cx: NaN, cy: 25 };
      fCm('erd', 'bad');
    `
    new Script(harness).runInNewContext({ __calls: calls })
    if (calls.length !== 3) return `fCm 边界调用次数异常（期望 3 次有效、NaN 被拦截）：got=${calls.length} ${JSON.stringify(calls)}`
    if (calls[0].nv.w < 900 * 1.2) return `超宽 waterfall 节点被横向裁切：tw=${calls[0].nv.w}`
    if (calls[1].nv.h < 640 * 1.2) return `超高 ERD 节点被纵向裁切：th=${calls[1].nv.h}`
    for (const c of calls) {
      if (![c.nv.x, c.nv.y, c.nv.w, c.nv.h].every(Number.isFinite)) return `fCm 产生非有限坐标：${JSON.stringify(c)}`
    }
    return true
  }])

  cases.push(['[WalkSync-C4] .pf-chrome-top 统一吸顶、宽化 hasWalkthrough、通用 .is-walk-focus 零 border-left 与面板语义属性', async () => {
    const css = buildStylesCss({ isBrief: true, showProto: true, hasDiff: true, hasWaterfall: true })
    if (!css.includes('.pf-chrome-top{')) return 'CSS 缺少统一吸顶容器 .pf-chrome-top'
    if (!css.includes('.is-walk-focus{')) return 'CSS 缺少通用焦点高亮规则 .is-walk-focus'
    if (!css.includes('--pf-chrome-h')) return 'CSS 缺少 --pf-chrome-h 吸顶偏移变量'
    if (/border-left\s*:\s*[2-9](?:\.\d+)?px\s+solid/i.test(css)) {
      return 'CSS 违规包含 border-left >= 2px solid（违反 StudioUX-C9）'
    }

    // 宽化 hasWalkthrough：即使 model.walkthrough 为空数组，只要有图节点或原型/蓝图也必须渲染 #btn-walk-start
    const emptyWkModel = {
      mode: 'architecture-map',
      title: '仅多图无预设导览',
      tree: { width: 680, height: 400, domains: [], nodes: [], edges: [] },
      walkthrough: [],
      activeTabs: [{ id: 'architecture', tier: 1, title: '架构全景' }, { id: 'waterfall', tier: 3, title: '耗时瀑布' }],
      diagrams: {
        waterfall: { width: 720, height: 220, totalMs: 50, ticks: [], nodes: [{ id: 's1', label: 'boot', startMs: 0, endMs: 50, durationMs: 50, labelX: 24, y: 70, barX: 200, barW: 120, h: 32 }] },
      },
    }
    const res = renderVisualHtml({ visualModel: emptyWkModel, featureMapSha256: 'c'.repeat(64), mode: 'architecture-map' })
    if (!res.html.includes('id="btn-walk-start"')) {
      return 'hasWalkthrough 未覆盖仅有图节点（无预设 model.walkthrough）的页面'
    }
    if (!res.html.includes('<div class="pf-chrome-top"><header class="pf-topbar">')) {
      return 'HTML 未使用 .pf-chrome-top 包裹 .pf-topbar 与 #walk-bar'
    }
    return true
  }])

  cases.push(['[WalkSync-C5] sUi() 防重入 syncWk 收口、applyBpFilters 静默不劫持滚动与 syncChromeH 坐标刷新', async () => {
    const js = buildClientCoreScript({ isBrief: true, hasDiff: true, hasWalkthrough: true })
    if (!js.includes('inWk')) return '客户端脚本缺少防重入锁 inWk'
    if (!js.includes('syncChromeH')) return '客户端脚本缺少吸顶高度与相机缓存同步函数 syncChromeH'
    if (!js.includes('syncWk({silent:1})')) return 'applyBpFilters 缺少静默 syncWk({silent:1}) 调用（防止搜索时 scrollIntoView 劫持）'
    if (!js.includes('当前视图暂无可导览项')) return '点击导览遇 0 步骤视图缺少空态提示'
    return true
  }])

  cases.push(['[WalkSync-C6] Chrome CDP 真浏览器双产物实证：全 10 类图 + Living Visual Brief 多视口浅深色零劫持零重叠零异常', async () => {
    const dir = makeTenDiagramRepo()
    try {
      const analysis = await analyzeRepoStatic(dir, { useCache: false })
      const evidence = await extractMultiDiagramEvidence(dir, { analysis, telemetrySpans: SAMPLE_SPANS })
      const fm = JSON.parse(readFileSync(join(dir, 'docs/feature-map.json'), 'utf8'))

      // 产物 1：全 10 类图 architecture-map
      const archModel = buildVisualModel({ featureMap: fm, mode: 'architecture-map', analysis, evidence })
      const archRes = renderVisualHtml({ visualModel: archModel, featureMapSha256: 'd'.repeat(64), mode: 'architecture-map' })
      const archHtmlPath = join(dir, 'architecture-map.html')
      writeFileSync(archHtmlPath, archRes.html, 'utf8')

      // 产物 2：含多区块 + 2 套原型的 Living Visual Brief
      const briefModel = buildVisualModel({
        featureMap: fm,
        mode: 'visual-brief',
        analysis,
        evidence,
        diffOverlay: {
          featureChanges: {
            'order-svc': { state: 'modified', before: '同步单线程订单推进', after: '状态机事件驱动推进', scopeFiles: ['src/services/order.mjs'], criteriaRefs: ['C1'] },
          },
          addedNodes: [{ id: 'audit-log', domain: 'core', title: '审计日志', summary: '记录订单状态迁移', dependsOn: ['order-svc'] }],
        },
        briefSpec: {
          title: '下单编排与上下文导览简报',
          prototypes: [
            { title: '方案 A · 紧凑顶栏', kind: 'iframe', selected: true, caption: '默认紧凑吸顶方案', srcdoc: '<!doctype html><html><body><h3>Proto A</h3></body></html>' },
            { title: '方案 B · 分栏预览', kind: 'iframe', selected: false, caption: '双栏对比方案', srcdoc: '<!doctype html><html><body><h3>Proto B</h3></body></html>' },
          ],
          briefData: {
            verdict: '重构订单编排并补全导览同步',
            goals: ['消除跨页导览劫持', '实现全 10 类图精准聚焦'],
            nonGoals: ['不引入第三方前端框架'],
            mergedDecisions: ['采用客户端单源派生 9 类图步骤'],
            mergedOpen: ['确认空态提示文案'],
            pendingDecisions: [],
            flowDeltas: ['canvas-ui -> order-svc -> order-repo 异步审计'],
            criteria: [{ id: 'C1', checked: false, text: '任意页点击导览停留在当前页签' }],
          },
        },
      })
      const briefRes = renderVisualHtml({ visualModel: briefModel, featureMapSha256: 'e'.repeat(64), mode: 'visual-brief' })
      const briefHtmlPath = join(dir, 'living-brief.html')
      writeFileSync(briefHtmlPath, briefRes.html, 'utf8')

      // 体积红线守护
      if (archRes.bytes > 90 * 1024) return `全 10 类图 architecture-map 突破 90 KB 红线：${archRes.bytes} bytes`
      if (briefRes.bytes > 180 * 1024) return `Living Visual Brief 突破 180 KB 红线：${briefRes.bytes} bytes`

      const cdpRes = await withHeadlessChromeCdp(async (cdp) => {
        const consoleErrors = []
        const evalJs = async (expression) => {
          const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
          if (r.exceptionDetails) throw new Error(`JS exception: ${JSON.stringify(r.exceptionDetails)}`)
          return r.result?.value
        }
        const checkLayoutGeometry = async (label) => evalJs(`(() => {
          const r = (el) => el && !el.hidden ? el.getBoundingClientRect() : null;
          const ov = (a, b) => a && b && a.width > 1 && b.width > 1 && a.height > 1 && b.height > 1
            && a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
          const topbar = r(document.querySelector('.pf-topbar'));
          const walkbar = r(document.getElementById('walk-bar'));
          const hudTL = r(document.querySelector('.pf-hud-top-left'));
          const insp = r(document.getElementById('pf-inspector'));
          const bpBar = r(document.getElementById('pf-bp-toolbar'));
          const htmlOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
          return {
            label: ${JSON.stringify(label)},
            htmlOverflow,
            sw: document.documentElement.scrollWidth,
            cw: document.documentElement.clientWidth,
            topWalkOverlap: ov(topbar, walkbar),
            walkHudOverlap: ov(walkbar, hudTL),
            walkInspOverlap: ov(walkbar, insp),
            walkBpOverlap: ov(walkbar, bpBar),
          };
        })()`)

        // === Part A: architecture-map.html 全 10 类图实测 ===
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
        await cdp.send('Page.navigate', { url: pathToFileURL(archHtmlPath).href })
        await new Promise((r) => setTimeout(r, 350))

        const archCheck = await evalJs(`(async () => {
          const tabs = [...document.querySelectorAll('[data-diagram-tab]')].map((b) => b.getAttribute('data-diagram-tab'));
          const results = [];
          for (const tid of tabs) {
            document.querySelector('[data-diagram-tab="' + tid + '"]').click();
            document.getElementById('btn-walk-start').click();
            const activeTab1 = document.querySelector('[data-diagram-tab].is-active')?.getAttribute('data-diagram-tab');
            const badge1 = document.getElementById('walk-step-badge')?.textContent || '';
            const label1 = document.getElementById('walk-step-label')?.textContent || '';
            const svg = document.getElementById('svg-' + tid);
            const vb1 = svg ? svg.getAttribute('viewBox') || '' : '';
            const tf1 = svg && svg.parentElement ? svg.parentElement.style.transform || '' : '';
            document.getElementById('walk-next').click();
            const activeTab2 = document.querySelector('[data-diagram-tab].is-active')?.getAttribute('data-diagram-tab');
            const badge2 = document.getElementById('walk-step-badge')?.textContent || '';
            document.getElementById('walk-prev').click();
            const badgeBack = document.getElementById('walk-step-badge')?.textContent || '';
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
            const badgeKey = document.getElementById('walk-step-badge')?.textContent || '';
            results.push({ tid, activeTab1, activeTab2, badge1, badge2, badgeBack, badgeKey, labelLen: label1.trim().length, hasNaN: /NaN/.test(vb1 + tf1) });
          }
          // 切页同步验证：导览展开时从最后一个 tab 切回 workflow，badge 自动刷新且停留在 workflow
          document.querySelector('[data-diagram-tab="workflow"]').click();
          const syncTab = document.querySelector('[data-diagram-tab].is-active')?.getAttribute('data-diagram-tab');
          const syncOpen = !document.getElementById('walk-bar').hidden;
          const syncBadge = document.getElementById('walk-step-badge')?.textContent || '';
          // Escape 退出清理
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          const closedAfterEsc = document.getElementById('walk-bar').hidden;
          return { tabs, results, syncTab, syncOpen, syncBadge, closedAfterEsc };
        })()`)
        if (archCheck.tabs.length < 10) return `测试仓未激活全 10 类图：${JSON.stringify(archCheck.tabs)}`
        for (const row of archCheck.results) {
          if (row.activeTab1 !== row.tid || row.activeTab2 !== row.tid) {
            return `图类 ${row.tid} 导览发生跨页劫持：${JSON.stringify(row)}`
          }
          if (!row.badge1.startsWith('1 / ') || row.labelLen < 2 || row.hasNaN) {
            return `图类 ${row.tid} 导览步骤/标题/聚焦坐标异常：${JSON.stringify(row)}`
          }
          if (row.badgeBack !== row.badge1) {
            return `图类 ${row.tid} 上一步回退不一致：${JSON.stringify(row)}`
          }
        }
        if (archCheck.syncTab !== 'workflow' || !archCheck.syncOpen || !archCheck.syncBadge.startsWith('1 / ')) {
          return `切图联动同步失败：${JSON.stringify(archCheck)}`
        }
        if (!archCheck.closedAfterEsc) return 'Escape 未关闭导览栏'

        // 1280x800 & 1024x768 & 390x844 浅/深色零重叠零溢出
        await evalJs(`document.getElementById('btn-walk-start').click()`)
        for (const [vw, vh] of [[1280, 800], [1024, 768], [390, 844]]) {
          await cdp.send('Emulation.setDeviceMetricsOverride', { width: vw, height: vh, deviceScaleFactor: 1, mobile: vw < 500 })
          for (const th of ['light', 'dark']) {
            await evalJs(`document.documentElement.setAttribute('data-theme', '${th}'); window.dispatchEvent(new Event('resize'));`)
            await new Promise((r) => setTimeout(r, 40))
            const g = await checkLayoutGeometry(`arch-${vw}x${vh}-${th}`)
            if (g.htmlOverflow || g.topWalkOverlap || g.walkHudOverlap || g.walkInspOverlap) {
              return `architecture-map 布局重叠或溢出：${JSON.stringify(g)}`
            }
          }
        }

        // === Part B: Living Visual Brief (brief + prototypes + canvas + search + empty collapse) ===
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
        await cdp.send('Page.navigate', { url: pathToFileURL(briefHtmlPath).href })
        await new Promise((r) => setTimeout(r, 350))

        const briefCheck = await evalJs(`(async () => {
          // 1) brief 页点导览必须停留在 brief，不得劫持到 canvas
          document.getElementById('btn-walk-start').click();
          const v1 = document.body.getAttribute('data-mode-canvas');
          const b1 = document.getElementById('walk-step-badge')?.textContent || '';
          const l1 = document.getElementById('walk-step-label')?.textContent || '';
          const f1 = document.querySelectorAll('#panel-brief .is-walk-focus').length;
          document.getElementById('walk-next').click();
          const v2 = document.body.getAttribute('data-mode-canvas');
          const b2 = document.getElementById('walk-step-badge')?.textContent || '';

          // 2) 搜索框输入不劫持焦点与滚动，静默刷新步数
          const inp = document.getElementById('pf-bp-search');
          inp.focus();
          const yBefore = window.scrollY;
          inp.value = 'order-svc';
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          const activeAfterSearch = document.activeElement === inp;
          const yAfter = window.scrollY;
          const bSearch = document.getElementById('walk-step-badge')?.textContent || '';
          inp.value = '';
          inp.dispatchEvent(new Event('input', { bubbles: true }));

          // 3) 切到 prototypes 页签，自动联动为 P1..P2 导览且停留在 prototypes
          document.querySelector('[data-tab-target="prototypes"]').click();
          const vProto = document.body.getAttribute('data-mode-canvas');
          const pOpen = !document.getElementById('walk-bar').hidden;
          const pBadge1 = document.getElementById('walk-step-badge')?.textContent || '';
          const pLabel1 = document.getElementById('walk-step-label')?.textContent || '';
          document.getElementById('walk-next').click();
          const pBadge2 = document.getElementById('walk-step-badge')?.textContent || '';
          const pActiveTab = document.querySelector('[data-proto-tab].is-active')?.getAttribute('data-proto-tab');
          const pFocusCount = document.querySelectorAll('#panel-prototypes .is-walk-focus').length;

          // 并排对比模式下步进保持 is-compare
          document.querySelector('[data-proto-mode="compare"]').click();
          document.getElementById('walk-prev').click();
          const stillCompare = document.getElementById('pf-proto-grid').classList.contains('is-compare');

          // 4) 切到架构画布并切换 toggle-only-diff
          document.querySelector('[data-tab-target="architecture"]').click();
          const vCanv = document.body.getAttribute('data-mode-canvas');
          const cBadgeAll = document.getElementById('walk-step-badge')?.textContent || '';
          document.getElementById('btn-only-diff').click();
          const cBadgeDiff = document.getElementById('walk-step-badge')?.textContent || '';

          // 5) 退出导览清理全部 .is-walk-focus
          document.getElementById('walk-close').click();
          const focusAfterClose = document.querySelectorAll('.is-walk-focus').length;

          // 6) 空视图收起验证：清空原型卡片后切回 prototypes 并点导览
          document.querySelector('[data-tab-target="prototypes"]').click();
          document.getElementById('pf-proto-grid').innerHTML = '';
          document.getElementById('btn-walk-start').click();
          const emptyWalkHidden = document.getElementById('walk-bar').hidden;
          const toastText = document.getElementById('pf-toast')?.textContent || '';

          return {
            v1, b1, l1, f1, v2, b2,
            activeAfterSearch, scrollDelta: Math.abs(yAfter - yBefore), bSearch,
            vProto, pOpen, pBadge1, pLabel1, pBadge2, pActiveTab, pFocusCount, stillCompare,
            vCanv, cBadgeAll, cBadgeDiff, focusAfterClose, emptyWalkHidden, toastText,
          };
        })()`)

        if (briefCheck.v1 !== '0' || briefCheck.v2 !== '0') {
          return `panel-brief 点击导览被劫持到了画布：${JSON.stringify(briefCheck)}`
        }
        if (briefCheck.f1 !== 1 || !briefCheck.b1.startsWith('1 / ') || briefCheck.b1 === briefCheck.b2) {
          return `panel-brief 导览高亮或步进异常：${JSON.stringify(briefCheck)}`
        }
        if (!briefCheck.activeAfterSearch || briefCheck.scrollDelta > 2) {
          return `#pf-bp-search 输入被导览劫持焦点或滚动：${JSON.stringify(briefCheck)}`
        }
        if (briefCheck.vProto !== '0' || !briefCheck.pOpen || briefCheck.pBadge1 !== '1 / 2' || briefCheck.pBadge2 !== '2 / 2' || briefCheck.pActiveTab !== '1' || briefCheck.pFocusCount !== 1 || !briefCheck.stillCompare) {
          return `panel-prototypes 导览或并排对比联动异常：${JSON.stringify(briefCheck)}`
        }
        if (briefCheck.vCanv !== '1' || briefCheck.cBadgeAll === briefCheck.cBadgeDiff) {
          return `画布 toggle-only-diff 未同步过滤导览步数：${JSON.stringify(briefCheck)}`
        }
        if (briefCheck.focusAfterClose !== 0 || !briefCheck.emptyWalkHidden || !briefCheck.toastText.includes('暂无可导览项')) {
          return `退出清理或空态收起失败：${JSON.stringify(briefCheck)}`
        }

        // Brief 模式下 1280x800 & 390x844 浅/深色吸顶零重叠零溢出
        await evalJs(`document.querySelector('[data-tab-target="brief"]').click(); document.getElementById('btn-walk-start').click();`)
        for (const [vw, vh] of [[1280, 800], [390, 844]]) {
          await cdp.send('Emulation.setDeviceMetricsOverride', { width: vw, height: vh, deviceScaleFactor: 1, mobile: vw < 500 })
          for (const th of ['light', 'dark']) {
            await evalJs(`document.documentElement.setAttribute('data-theme', '${th}'); window.dispatchEvent(new Event('resize'));`)
            await new Promise((r) => setTimeout(r, 40))
            const g = await checkLayoutGeometry(`brief-${vw}x${vh}-${th}`)
            if (g.htmlOverflow || g.topWalkOverlap || g.walkBpOverlap) {
              return `Living Visual Brief 布局重叠或溢出：${JSON.stringify(g)}`
            }
          }
        }

        const pageErrors = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown')
        if (pageErrors.length > 0 || consoleErrors.length > 0) {
          return `Chrome 页面运行时异常：${JSON.stringify({ pageErrors, consoleErrors })}`
        }
        return true
      })

      if (cdpRes && typeof cdpRes === 'object' && cdpRes.skipped) {
        // 无 Chrome 最小容器环境回退静态 + 语法校验
        for (const code of [...extractInlineScripts(archRes.html), ...extractInlineScripts(briefRes.html)]) {
          try { new Script(code) } catch (err) { return `内联脚本语法错误：${err.message}` }
        }
        return true
      }
      return cdpRes
    } finally { rmTree(dir) }
  }])
}
