/**
 * fixtures-visual-canvas-ux.mjs —— 视觉画布根治双向回归断言：
 * 1) 真实文件级 SCC 橙线/循环双向证伪（本仓 SCC=0 零误报 + 合成 2 文件真环必报 + 非文件环互依赖不误报）；
 * 2) 三层架构边胶囊（显式 relations/flows > 跨语言静态导入证据含 index/mod/__init__ > 声明依赖）、
 *    零 feature-map 合成仓自动胶囊与 3 项 Should Fix 双向验证；
 * 3) Node vm 实跑客户端运行时：单层 GPU 相机（零 360ms commitViewBox 闪屏、克隆导出 viewBox 准确）、
 *    悬停按需胶囊与 1 跳预览 vs 多跳选中、边详情源码 refs、workflow Inspector 隔离与 10 镜头防空跳。
 */

import { readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createContext, Script } from 'node:vm'

import { analyzeRepoStaticSync } from '../../kit/skills/lib/static-analyzer.mjs'
import {
  buildCompactViewModelPayload,
  buildVisualViewModel,
  computeNodeCouplingMap,
  computeVisualLayouts,
  extractFileErdEvidence,
  extractModuleStem,
  extractMultiDiagramEvidenceSync,
  renderOutOfRepoArchitectureView,
  renderVisualViewModelHtml,
  scanBraceBlock,
  verifyDiagramGeometry,
  verifyVisualLayoutGeometry,
} from '../../kit/skills/lib/visual/index.mjs'
import { buildClientSvgBuildersScript } from '../../kit/skills/lib/visual/render-svg.mjs'
import { rmTree, SKILL_ROOT, tmpProject } from './fixtures-helpers.mjs'

function buildInteractiveVmProbe(htmlText, tabIds) {
  const jsBlock = [...htmlText.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .find((m) => !/application\/json/i.test(m[0]))?.[1] || ''
  const vmJson = htmlText.match(/<script id="pf-viewmodel"[^>]*>([\s\S]*?)<\/script>/)?.[1] || '{}'

  const byId = new Map()
  const makeEl = (tag, id = '') => {
    const attrs = {}
    const cls = new Set()
    const listeners = new Map()
    const el = {
      tagName: tag.toUpperCase(),
      id,
      textContent: '',
      value: '',
      hidden: false,
      disabled: false,
      dataset: {},
      style: {},
      parentElement: null,
      children: [],
      _vbWrites: 0,
      _innerHTML: '',
      _innerHtmlWrites: 0,
      _hoverPills: [],
      get innerHTML() { return el._innerHTML },
      set innerHTML(v) {
        el._innerHTML = String(v ?? '')
        el._innerHtmlWrites += 1
        if (el._isHoverLayer) {
          const pills = []
          for (const m of el._innerHTML.matchAll(/<g class="([^"]*svg-edge-lbl[^"]*)" data-from-id="([^"]*)" data-to-id="([^"]*)"[^>]*>[\s\S]*?<rect x="(-?\d+)" y="(-?\d+)"/g)) {
            const p = makeEl('g')
            for (const tok of m[1].split(/\s+/).filter(Boolean)) p.classList.add(tok)
            p.setAttribute('data-from-id', m[2])
            p.setAttribute('data-to-id', m[3])
            p._rectX = Number(m[4]); p._rectY = Number(m[5])
            p.closest = (s) => (s.includes('svg-edge-lbl') ? p : null)
            pills.push(p)
          }
          el._hoverPills = pills
        }
      },
      get outerHTML() { return `<${tag} viewBox="${attrs.viewBox || ''}">${el._innerHTML}</${tag}>` },
      classList: {
        toggle(c, b) { const on = b === undefined ? !cls.has(c) : Boolean(b); if (on) cls.add(c); else cls.delete(c); return on },
        contains(c) { return cls.has(c) },
        add(c) { cls.add(c) },
        remove(c) { cls.delete(c) },
      },
      getAttribute(k) { return attrs[k] ?? '' },
      setAttribute(k, v) { if (k === 'viewBox') el._vbWrites += 1; attrs[k] = String(v) },
      removeAttribute(k) { delete attrs[k] },
      addEventListener(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, []); listeners.get(ev).push(fn) },
      dispatch(ev, payload) { for (const fn of listeners.get(ev) || []) fn(payload) },
      querySelector(sel) {
        if (sel === 'svg') return el.children.find((c) => c.tagName === 'SVG') || null
        if (sel === '.svg-hover-labels') return el._hoverLayer || null
        return null
      },
      querySelectorAll(sel) {
        if (sel === '.svg-node[data-node-id]') return el._nodeEls || []
        if (sel === '.svg-edge[data-from-id]') return el._edgeEls || []
        if (sel === '.svg-edge-lbl') return el._isHoverLayer ? el._hoverPills : (el._labelEls || [])
        return []
      },
      closest() { return null },
      getBoundingClientRect() { return { left: 0, top: 0, width: 1200, height: 800, bottom: 80 } },
      cloneNode() {
        const cp = makeEl(tag, id)
        for (const [k, v] of Object.entries(attrs)) cp.setAttribute(k, v)
        cp._vbWrites = 0
        cp.prepend = () => {}
        cp.insertBefore = () => {}
        return cp
      },
      prepend() {},
      insertBefore() {},
      appendChild(c) { c.parentElement = el; el.children.push(c) },
      remove() {},
      focus() {},
      select() {},
      scrollIntoView() {},
    }
    if (id) byId.set(id, el)
    return el
  }

  const stage = makeEl('div', 'pf-canvas-stage')
  const hosts = {}
  const parsedVm = JSON.parse(vmJson)
  for (const tid of tabIds) {
    const h = makeEl('div')
    h.setAttribute('data-svg-host', tid)
    const svg = makeEl('svg', `svg-${tid}`)
    svg.setAttribute('viewBox', '-24 -76 1200 700')
    svg.setAttribute('data-base-vb', '-24 -76 1200 700')
    svg._vbWrites = 0
    svg._hoverLayer = makeEl('g')
    svg._hoverLayer._isHoverLayer = true
    if (tid === 'architecture') {
      svg._nodeEls = (parsedVm.tree?.nodes || []).map((n) => {
        const g = makeEl('g')
        g.setAttribute('data-node-id', n.id)
        g.setAttribute('data-role', n.role || 'core')
        return g
      })
      svg._edgeEls = (parsedVm.tree?.edges || []).map((e) => {
        const p = makeEl('path')
        p.setAttribute('data-from-id', e.fromId)
        p.setAttribute('data-to-id', e.toId)
        return p
      })
      svg._labelEls = []
    }
    h.appendChild(svg)
    stage.appendChild(h)
    hosts[tid] = h
  }
  const vmEl = makeEl('script', 'pf-viewmodel')
  vmEl.textContent = vmJson
  const toastEl = makeEl('div', 'pf-toast')
  makeEl('aside', 'pf-inspector')
  makeEl('div', 'passport-content')
  makeEl('span', 'zoom-readout')
  makeEl('div', 'route-status-text')

  const rafQueue = []
  const docListeners = new Map()
  const doc = {
    documentElement: makeEl('html'),
    body: makeEl('body'),
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => {
      const hm = /^\[data-svg-host="([^"]+)"\]$/.exec(sel)
      return hm ? (hosts[hm[1]] || null) : null
    },
    querySelectorAll: (sel) => (sel === '[data-svg-host]' ? Object.values(hosts) : []),
    createElement: (t) => makeEl(t),
    createElementNS: (_ns, t) => makeEl(t),
    addEventListener(ev, fn) { if (!docListeners.has(ev)) docListeners.set(ev, []); docListeners.get(ev).push(fn) },
    dispatch(ev, payload) { for (const fn of docListeners.get(ev) || []) fn(payload) },
    getSelection: () => ({ toString: () => '' }),
  }
  const winListeners = new Map()
  const win = {
    document: doc,
    innerWidth: 1440,
    innerHeight: 900,
    location: { hash: '', search: '' },
    history: { pushState() {}, replaceState() {} },
    localStorage: { getItem: () => null, setItem() {} },
    navigator: {},
    matchMedia: () => ({ matches: true }),
    addEventListener(ev, fn) { if (!winListeners.has(ev)) winListeners.set(ev, []); winListeners.get(ev).push(fn) },
    dispatch(ev, payload) { for (const fn of winListeners.get(ev) || []) fn(payload) },
    requestAnimationFrame(fn) { rafQueue.push(fn); return rafQueue.length },
    cancelAnimationFrame() {},
    setTimeout: () => 0,
    clearTimeout() {},
    getComputedStyle: () => Object.assign([], { getPropertyValue: () => '#EAF0F6' }),
    URL: { createObjectURL: () => '', revokeObjectURL() {} },
  }
  const flushRaf = () => { while (rafQueue.length) rafQueue.shift()() }
  const instrumented = jsBlock.replace(
    /\}\)\(\);\s*$/,
    ';globalThis.__P__={S,DM,I18N,getInspectorSpec,getEdgeInspectorSpec,selectNode,syncHighlight,buildStandaloneSvgMarkup,zoomBy,fitCamera};})();',
  )
  const ctx = createContext({
    window: win, document: doc, localStorage: win.localStorage, navigator: win.navigator,
    location: win.location, history: win.history, setTimeout: win.setTimeout, clearTimeout: win.clearTimeout,
    getComputedStyle: win.getComputedStyle,
    URLSearchParams, URL: win.URL, console, Math, Number, String, Array, Object, Set, Map, JSON, RegExp, Date, Boolean,
  })
  new Script(instrumented).runInContext(ctx)
  return { P: ctx.__P__, jsBlock, stage, hosts, byId, toastEl, doc, win, flushRaf, makeEl }
}

export function registerVisualCanvasUxCases(cases) {
  cases.push(['[VUX-1-CyclesAndCapsules] 橙线/循环双向证伪、三层架构胶囊、零清单合成胶囊与 3 项 Should Fix 回归', async () => {
    // 1. 本仓（文件级 SCC = 0）架构全景 0 误报橙线、0 误报 inCycle、存在常驻不重叠真实胶囊与 refs、HTML < 320KB、0 几何违例
    const repoOut = renderOutOfRepoArchitectureView(SKILL_ROOT, { write: false, includeLayouts: true })
    if (!repoOut.ok || repoOut.bytes >= 320 * 1024) {
      return `本仓 architecture-map 渲染失败或超 320KB 预算：ok=${repoOut.ok}, bytes=${repoOut.bytes}`
    }
    const repoArch = repoOut._layouts.architecture
    const repoBackEdges = repoArch.edges.filter((e) => e.isBackEdge)
    if (repoBackEdges.length !== 0) {
      return `本仓（SCC=0）架构全景仍误报 ${repoBackEdges.length} 条橙色回边：${repoBackEdges.slice(0, 4).map((e) => e.id).join(', ')}`
    }
    const repoCpl = computeNodeCouplingMap(repoArch.nodes, repoArch.edges, repoOut.viewModel.views.churnHotspots, repoOut.viewModel.views.dependencyGraph.cycles)
    const falseInCycle = [...repoCpl.entries()].filter(([, v]) => v.inCycle).map(([k]) => k)
    if (falseInCycle.length !== 0) {
      return `本仓（SCC=0）computeNodeCouplingMap 仍误报循环节点：${falseInCycle.join(', ')}`
    }
    const repoLabeled = repoArch.edges.filter((e) => Boolean(e.label))
    const repoPermanent = repoArch.edges.filter((e) => e.label && e.labelBox && !e.labelDeferred)
    const repoDeferred = repoArch.edges.filter((e) => e.label && (!e.labelBox || e.labelDeferred) && Number.isFinite(e.labelX) && Number.isFinite(e.labelY))
    const repoWithRefs = repoArch.edges.filter((e) => Array.isArray(e.refs) && e.refs.length > 0)
    if (repoLabeled.length === 0 || repoPermanent.length === 0 || repoDeferred.length === 0 || repoWithRefs.length === 0) {
      return `本仓架构全景胶囊或源码 refs 不完整：labeled=${repoLabeled.length}, perm=${repoPermanent.length}, def=${repoDeferred.length}, refs=${repoWithRefs.length}`
    }
    const repoGeo = verifyVisualLayoutGeometry(repoOut._layouts)
    if (!repoGeo.ok) return `本仓含常驻胶囊架构图存在几何违例：${JSON.stringify(repoGeo.violations.slice(0, 6))}`

    // [MF-1 + SF-1] 验证 buildCompactViewModelPayload 去重 refFiles 表，且 buildArchSvg(payload) 在省略 d 后仍为每条边生成有效正交 M...L... 路径
    const repoPayload = buildCompactViewModelPayload(repoOut.viewModel, repoOut._layouts, { couplingMap: repoCpl })
    if (!Array.isArray(repoPayload.tree.refFiles) || repoPayload.tree.refFiles.length === 0) {
      return 'SF-1 回归：buildCompactViewModelPayload 未输出去重表 tree.refFiles'
    }
    const sampleIdxEdge = repoPayload.tree.edges.find((e) => Array.isArray(e.refs) && e.refs.length > 0)
    if (!sampleIdxEdge || !Array.isArray(sampleIdxEdge.refs[0]) || typeof sampleIdxEdge.refs[0][0] !== 'number') {
      return `SF-1 回归：tree.edges[].refs 未编码为紧凑索引对：${JSON.stringify(sampleIdxEdge)}`
    }
    const archBuilderSrc = `const E=(s)=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');const toLines=(v)=>(Array.isArray(v)?v.filter(Boolean):(v!=null&&v!==''?[String(v)]:[]));const joinLines=(v)=>(Array.isArray(v)?v.join(''):String(v==null?'':v));const AR='architecture';const I18N=${JSON.stringify(repoPayload.i18n)};${buildClientSvgBuildersScript({ lazyTabIds: ['architecture'], hasWaterfall: false, hasChurn: false })};globalThis.__SVG__=buildArchSvg(globalThis.__DATA__);`
    const archCtx = createContext({ __DATA__: repoPayload, Math, Number, String, Array, Object, Set, Map })
    new Script(archBuilderSrc).runInContext(archCtx)
    const archSvgPaths = [...String(archCtx.__SVG__ || '').matchAll(/<path class="svg-edge[^"]*"[^>]*\bd="([^"]*)"/g)]
    if (archSvgPaths.length !== repoPayload.tree.edges.length || archSvgPaths.some((m) => !/^M-?\d+ -?\d+L/.test(m[1]))) {
      return `MF-1 回归：buildArchSvg(payload) 存在断裂空路径：matched=${archSvgPaths.length}, expected=${repoPayload.tree.edges.length}`
    }

    // 跨语言通用入口 stem 解析验证（index / mod / __init__ 回退父目录）
    if (extractModuleStem('src/auth/index.ts') !== 'auth' || extractModuleStem('crates/store/mod.rs') !== 'store' || extractModuleStem('pkg/billing/__init__.py') !== 'billing') {
      return 'extractModuleStem 未正确将 index/mod/__init__ 归并为父目录名'
    }

    // 2. 双向证伪合成仓：A<->B 有真实 2 文件环（必标 isBackEdge + inCycle）；A<->C 仅普通互依赖无文件环（必不误报）；三层胶囊全覆盖
    const cycDir = tmpProject({
      'package.json': JSON.stringify({ name: 'cycle-capsule-dual', type: 'module' }),
      'src/a/index.mjs': "import { b1 } from '../b/two.mjs'\nexport const a1 = () => b1()\n",
      'src/a/helper.mjs': "import { c2 } from '../c/util.mjs'\nexport const a2 = () => c2()\n",
      'src/b/two.mjs': "import { a1 } from '../a/index.mjs'\nexport const b1 = () => a1()\n",
      'src/c/entry.mjs': "import { a2 } from '../a/helper.mjs'\nexport const c1 = () => a2()\n",
      'src/c/util.mjs': 'export const c2 = () => 1\n',
      'src/d/decl.mjs': 'export const d1 = () => 2\n',
    })
    try {
      const analysis = analyzeRepoStaticSync(cycDir, { useCache: false })
      const fm = {
        version: 2,
        repoName: 'cycle-capsule-dual',
        domains: [{ id: 'core', name: '核心域' }],
        relations: [{ from: 'feat-c', to: 'feat-a', label: '显式关系语义' }],
        features: [
          { id: 'feat-a', domain: 'core', title: 'Alpha', modules: ['src/a/index.mjs', 'src/a/helper.mjs'], dependsOn: [] },
          { id: 'feat-b', domain: 'core', title: 'Beta', modules: ['src/b/two.mjs'], dependsOn: [] },
          { id: 'feat-c', domain: 'core', title: 'Gamma', modules: ['src/c/entry.mjs', 'src/c/util.mjs'], dependsOn: [] },
          { id: 'feat-d', domain: 'core', title: 'Delta', modules: ['src/d/decl.mjs'], dependsOn: ['feat-c'] },
        ],
        flows: [],
      }
      const ev = extractMultiDiagramEvidenceSync(cycDir, { analysis, featureMap: fm, useCache: false })
      const vm = buildVisualViewModel({ repoRoot: cycDir, mode: 'architecture', locale: 'zh-CN', featureMap: fm, analysis, evidence: ev })
      const arch = computeVisualLayouts(vm).architecture
      const cpl = computeNodeCouplingMap(arch.nodes, arch.edges, vm.views.churnHotspots, vm.views.dependencyGraph.cycles)
      const edgeAB = arch.edges.find((e) => e.fromId === 'feat-a' && e.toId === 'feat-b')
      const edgeBA = arch.edges.find((e) => e.fromId === 'feat-b' && e.toId === 'feat-a')
      const edgeAC = arch.edges.find((e) => e.fromId === 'feat-a' && e.toId === 'feat-c')
      const edgeCA = arch.edges.find((e) => e.fromId === 'feat-c' && e.toId === 'feat-a')
      const edgeCD = arch.edges.find((e) => e.fromId === 'feat-c' && e.toId === 'feat-d')
      if (!edgeAB?.isBackEdge || !edgeBA?.isBackEdge || !cpl.get('feat-a')?.inCycle || !cpl.get('feat-b')?.inCycle) {
        return `真文件环未标出 isBackEdge/inCycle：AB=${edgeAB?.isBackEdge}, BA=${edgeBA?.isBackEdge}, cplA=${cpl.get('feat-a')?.inCycle}, cplB=${cpl.get('feat-b')?.inCycle}`
      }
      if (edgeAC?.isBackEdge || edgeCA?.isBackEdge || cpl.get('feat-c')?.inCycle) {
        return `普通跨模块互依赖（非文件环）被误报成循环：AC=${edgeAC?.isBackEdge}, CA=${edgeCA?.isBackEdge}, cplC=${cpl.get('feat-c')?.inCycle}`
      }
      if (edgeAC?.label !== '显式关系语义' || edgeAB?.label !== 'a' || edgeCD?.label !== '声明依赖') {
        return `三层胶囊标签异常：AC=${edgeAC?.label}, AB(index->parent)=${edgeAB?.label}, CD(declared)=${edgeCD?.label}`
      }
      if (!(edgeAB?.refs || []).some((r) => r.includes('src/b/two.mjs -> src/a/index.mjs'))) {
        return `架构边缺少真实文件级导入 refs：${JSON.stringify(edgeAB?.refs)}`
      }

      // 3. 无 feature-map.json 合成模块仓同样产出真实代码证据胶囊与真环判定
      const synthEv = extractMultiDiagramEvidenceSync(cycDir, { analysis, featureMap: { version: 2, domains: [], features: [] }, useCache: false })
      const synthVm = buildVisualViewModel({ repoRoot: cycDir, mode: 'architecture', locale: 'en', analysis, evidence: synthEv })
      const synthArch = computeVisualLayouts(synthVm).architecture
      if (!synthArch.edges.some((e) => e.label && Array.isArray(e.refs) && e.refs.length > 0) || !synthArch.edges.some((e) => e.isBackEdge)) {
        return `无 feature-map 合成模块图未生成真实代码证据胶囊或文件级真环：${JSON.stringify(synthArch.edges.map((e) => ({ id: e.id, l: e.label, bk: e.isBackEdge, refs: e.refs })))}`
      }

      // 4. 3 项 Should Fix 双向验证（availW<=0 窄框 / Rust 生命周期单引号 / 同字节数 mtimeMs 缓存失效）
      const zeroAvailRes = verifyDiagramGeometry({
        id: 'narrow-box', kind: 'architecture', active: true, width: 300, height: 200,
        nodes: [{ id: 'tiny', titleLines: ['LongTitleText'], x: 20, y: 20, w: 20, h: 60 }],
        edges: [],
      })
      if (zeroAvailRes.ok || !zeroAvailRes.violations.some((v) => v.code === 'TEXT_OVERFLOW_BOX')) {
        return `geometry.mjs 未拦截 availW<=0 窄框文本溢出：${JSON.stringify(zeroAvailRes)}`
      }
      const rustSrc = "struct User<'a> { pub name: &'a str, pub tag: &'static str, pub sep: '}' }\nconst after = 1;"
      const rustBlk = scanBraceBlock(rustSrc, rustSrc.indexOf('{'), { rustLifetimes: true })
      if (!rustBlk || !rustBlk.body.includes("&'a str") || !rustBlk.body.includes("&'static str") || !rustBlk.body.includes("'}'")) {
        return `scanBraceBlock(rustLifetimes:true) 未正确跳过 Rust 生命周期或字符字面量花括号：${JSON.stringify(rustBlk)}`
      }
      const jsStrSrc = "{ a: 'hello { world }', b: 'foo;bar }', c: 'x,y}' }"
      const jsBlk = scanBraceBlock(jsStrSrc, 0)
      if (!jsBlk || !jsBlk.body.includes("'foo;bar }'") || !jsBlk.body.includes("'x,y}'")) {
        return `MF-3 回归：scanBraceBlock 默认路径误将非 Rust 单引号判作生命周期导致提前截断：${JSON.stringify(jsBlk)}`
      }
      const typeOrmSrc = "@Entity()\nexport class User {\n  @Column({ default: 'x,y}' })\n  tag: string;\n  @Column({ default: 'foo;bar }' })\n  note: string;\n  @ManyToOne(() => Org)\n  org: Org;\n}\n@Entity()\nexport class Org {\n  @PrimaryGeneratedColumn()\n  id: number;\n}\n"
      const typeOrmErd = extractFileErdEvidence('src/entities/user.entity.ts', typeOrmSrc)
      const userEnt = typeOrmErd?.entities?.find((e) => e.name === 'User')
      if (!userEnt || !userEnt.fields.includes('tag') || !userEnt.fields.includes('note') || !typeOrmErd.relations.some((r) => r.from === 'User' && r.to === 'Org')) {
        return `MF-3 回归：TypeORM 含逗号/分号+花括号单引号默认值的实体被截断丢失：${JSON.stringify(typeOrmErd)}`
      }
      const rustErd = extractFileErdEvidence('src/models.rs', "#[derive(Queryable)]\n#[diesel(table_name = users)]\npub struct User<'a> {\n  pub id: i32,\n  pub name: &'a str,\n}\n")
      if (!rustErd || !rustErd.entities.some((e) => e.name === 'User')) {
        return `extractFileErdEvidence 未能提取含生命周期的 Rust Diesel struct：${JSON.stringify(rustErd)}`
      }
      const cacheDir = tmpProject({ 'prisma/schema.prisma': 'model Alpha {\n  id Int @id\n  b  Beta @relation(fields: [id], references: [id])\n}\nmodel Beta {\n  id Int @id\n}\n' })
      try {
        const a1 = analyzeRepoStaticSync(cacheDir, { useCache: false })
        const e1 = extractMultiDiagramEvidenceSync(cacheDir, { analysis: a1, cacheRoot: cacheDir, useCache: true })
        const schemaPath = join(cacheDir, 'prisma/schema.prisma')
        const updated = readFileSync(schemaPath, 'utf8').replaceAll('Beta', 'Zeta')
        writeFileSync(schemaPath, updated, 'utf8')
        const future = new Date(Date.now() + 5000)
        utimesSync(schemaPath, future, future)
        const e2 = extractMultiDiagramEvidenceSync(cacheDir, { analysis: a1, cacheRoot: cacheDir, useCache: true })
        if (!e1.diagrams.erd?.entities?.some((x) => x.name === 'Beta') || !e2.diagrams.erd?.entities?.some((x) => x.name === 'Zeta')) {
          return `evidence 缓存在同字节数就地编辑后未因 mtimeMs 变化失效：e2=${JSON.stringify(e2.diagrams.erd?.entities)}`
        }
      } finally {
        rmTree(cacheDir)
      }
    } finally {
      rmTree(cycDir)
    }
    return true
  }])

  cases.push(['[VUX-2-GpuCameraAndCrossViewJumps] Node vm 实跑单层 GPU 相机（零 360ms 闪屏）、1 跳悬停/动态胶囊、工作流隔离与 10 镜头防空跳', async () => {
    const fm = {
      version: 2, repoName: 'vm-ux-demo',
      domains: [{ id: 'core', name: '核心域' }],
      features: [
        { id: 'f-gw', domain: 'core', title: '网关', modules: ['src/gw.mjs'], dependsOn: ['f-auth', 'f-only-arch'] },
        { id: 'f-auth', domain: 'core', title: '认证', modules: ['src/auth.mjs'], dependsOn: ['f-db'] },
        { id: 'f-db', domain: 'core', title: '存储', modules: ['src/db.mjs'], dependsOn: [] },
        { id: 'f-only-arch', domain: 'core', title: '仅架构节点', modules: ['src/arch.mjs'], dependsOn: [] },
      ],
      flows: [{
        id: 'main', title: '主链路', actors: ['user', 'system'], features: ['f-gw', 'f-auth', 'f-db'],
        steps: [
          { feature: 'f-gw', actor: 'user', action: '入口验签' },
          { feature: 'f-auth', actor: 'system', action: '加载会话' },
          { feature: 'f-db', actor: 'system', action: '落盘读取' },
        ],
      }],
    }
    const analysis = {
      nodes: [
        { id: 'src/gw.mjs', fanIn: 0, fanOut: 2 }, { id: 'src/auth.mjs', fanIn: 1, fanOut: 1 },
        { id: 'src/db.mjs', fanIn: 1, fanOut: 0 }, { id: 'src/arch.mjs', fanIn: 1, fanOut: 0 },
      ],
      edges: [
        { from: 'src/gw.mjs', to: 'src/auth.mjs' }, { from: 'src/gw.mjs', to: 'src/arch.mjs' },
        { from: 'src/auth.mjs', to: 'src/db.mjs' },
      ],
      cycles: [], churn: {},
    }
    const evidence = {
      activeTabs: [
        { id: 'architecture', tier: 1, title: '架构全景' }, { id: 'workflow', tier: 1, title: '主流程' },
        { id: 'sequence', tier: 2, title: '调用时序链' }, { id: 'lifecycle', tier: 2, title: '状态生命周期' },
      ],
      skippedTabs: [],
      diagrams: {
        architecture: { id: 'architecture', tier: 1, empty: false, source: 'feature-map', synthesized: false, domains: fm.domains, nodes: [], edges: [] },
        workflow: { id: 'workflow', tier: 1, empty: false, source: 'feature-map', lanes: ['user', 'system'], flows: fm.flows, steps: fm.flows[0].steps },
        sequence: {
          id: 'sequence', tier: 2, maxHops: 2,
          participants: ['src/gw.mjs', 'src/auth.mjs'],
          steps: [{ hop: 1, from: 'src/gw.mjs', to: 'src/auth.mjs', label: 'check()' }],
          chains: [
            { id: 'c1', entry: 'src/gw.mjs', label: 'gw', maxHops: 1, participants: ['src/gw.mjs', 'src/auth.mjs'], steps: [{ hop: 1, from: 'src/gw.mjs', to: 'src/auth.mjs', label: 'check()' }] },
            { id: 'c2', entry: 'src/arch.mjs', label: 'arch', maxHops: 1, participants: ['src/arch.mjs', 'src/db.mjs'], steps: [{ hop: 1, from: 'src/arch.mjs', to: 'src/db.mjs', label: 'read()' }] },
          ],
        },
        lifecycle: {
          id: 'lifecycle', tier: 2,
          machines: [
            { id: 'm1', name: 'Order', file: 'src/order.mjs', states: ['open', 'closed'], transitions: [{ from: 'open', to: 'closed', file: 'src/order.mjs' }] },
            { id: 'm2', name: 'Job', file: 'src/job.mjs', states: ['queued', 'done'], transitions: [{ from: 'queued', to: 'done', file: 'src/job.mjs' }] },
          ],
          activeMachineId: 'm1', states: ['open', 'closed'], transitions: [{ from: 'open', to: 'closed', file: 'src/order.mjs' }],
        },
      },
    }
    const vm = buildVisualViewModel({ mode: 'architecture', locale: 'zh-CN', repoName: 'vm-ux-demo', featureMap: fm, analysis, evidence })
    const out = renderVisualViewModelHtml(vm)
    const { P, jsBlock, stage, hosts, byId, toastEl, doc, win, flushRaf, makeEl } = buildInteractiveVmProbe(out.html, ['architecture', 'workflow', 'sequence', 'lifecycle'])

    if (jsBlock.includes('commitViewBox') || jsBlock.includes('360')) {
      return '客户端脚本仍残留 commitViewBox 或 360ms viewBox 提交定时切换'
    }

    // A. 单层 GPU 相机断言：初始挂载后，滚轮缩放、画布拖拽平移、点击节点绝不重写活 DOM <svg viewBox>
    const archSvg = byId.get('svg-architecture')
    const initWrites = archSvg._vbWrites
    const initVb = archSvg.getAttribute('viewBox')
    stage.dispatch('wheel', { preventDefault() {}, deltaMode: 0, deltaX: 0, deltaY: -100, ctrlKey: true, clientX: 600, clientY: 400 })
    flushRaf()
    stage.dispatch('pointerdown', { button: 0, clientX: 500, clientY: 300, target: stage, preventDefault() {} })
    win.dispatch('pointermove', { clientX: 620, clientY: 360 })
    flushRaf()
    win.dispatch('pointerup', {})
    P.selectNode('architecture', 'f-gw', {})
    if (archSvg._vbWrites !== initWrites || archSvg.getAttribute('viewBox') !== initVb) {
      return `单层 GPU 相机违规在交互期重写活 DOM <svg viewBox>：writes ${initWrites}->${archSvg._vbWrites}`
    }
    if (!String(hosts.architecture.style.transform || '').includes('translate3d(') || !String(hosts.architecture.style.transform || '').includes('scale(')) {
      return `平移缩放后 .pf-svg-host 缺少 GPU translate3d+scale 变换：${hosts.architecture.style.transform}`
    }
    const exportedSvg = P.buildStandaloneSvgMarkup()
    if (!exportedSvg.includes('viewBox="') || exportedSvg.includes(`viewBox="${initVb}"`) || archSvg._vbWrites !== initWrites) {
      return 'buildStandaloneSvgMarkup 未对克隆副本写入当前 c.vb 或误改活 DOM viewBox'
    }

    // B. 架构悬停 1 跳 vs 点击选中多跳 + 按需悬停胶囊 + 边详情源码 refs 断言
    P.S.sel = { tab: '', id: '' }
    P.S.hov = { tab: 'architecture', id: 'f-db' }
    P.syncHighlight()
    const gwEl = archSvg._nodeEls.find((g) => g.getAttribute('data-node-id') === 'f-gw')
    const authEl = archSvg._nodeEls.find((g) => g.getAttribute('data-node-id') === 'f-auth')
    if (!authEl.classList.contains('is-downstream') || gwEl.classList.contains('is-downstream')) {
      return '架构全景悬停预览应仅高亮 1 跳直连邻居（auth 亮、2 跳 gw 不亮）'
    }
    P.S.hov = { tab: '', id: '' }
    P.S.sel = { tab: 'architecture', id: 'f-db' }
    P.S.re = 1
    P.syncHighlight()
    if (!gwEl.classList.contains('is-downstream')) {
      return '点击选中节点并开启追踪波及时应展开 2 跳下游 f-gw'
    }
    // 模拟两条重叠未常驻边（共享相同 lp），验证 [MF-2]：(a) pointerdown->pointerup->click 点中悬停胶囊不误清空且打开 Edge Inspector；(b) 悬停避障偏移胶囊零坐标抖动、不重建 innerHTML
    const gwEdges = P.DM.tree.edges.filter((e) => e.toId === 'f-gw')
    if (gwEdges.length >= 2) {
      for (const e of gwEdges) { delete e.lb; e.lp = [320, 240] }
      P.S.hov = { tab: '', id: '' }
      P.S.hovEdge = ''
      P.S.sel = { tab: 'architecture', id: 'f-gw' }
      P.S.io = 1
      P.syncHighlight()
      const pills0 = archSvg._hoverLayer._hoverPills
      if (pills0.length < 2) {
        return `MF-2 前置失败：未渲染 2 个重叠候选悬停胶囊：${archSvg._hoverLayer.innerHTML}`
      }
      const displaced = pills0[1]
      const dispKey = `${displaced.getAttribute('data-from-id')}->${displaced.getAttribute('data-to-id')}`
      const origX = displaced._rectX
      const origY = displaced._rectY
      const writesBeforeHover = archSvg._hoverLayer._innerHtmlWrites

      // (b-1) 选中态下悬停第 2 个避障偏移胶囊：不得重建 innerHTML、坐标零位移
      P.S.hovEdge = dispKey
      P.syncHighlight()
      if (archSvg._hoverLayer._innerHtmlWrites !== writesBeforeHover || displaced._rectX !== origX || displaced._rectY !== origY) {
        return `MF-2 回归：悬停偏移胶囊触发 innerHTML 重建或坐标抖动：writes ${writesBeforeHover}->${archSvg._hoverLayer._innerHtmlWrites}`
      }

      // (b-2) 纯悬停态下光标从节点移入偏移胶囊（hl 清空、仅保留 ek）：同样不得重建 innerHTML 或逃逸位移
      P.S.sel = { tab: '', id: '' }
      P.S.hov = { tab: '', id: '' }
      P.S.hovEdge = dispKey
      P.syncHighlight()
      if (archSvg._hoverLayer._innerHtmlWrites !== writesBeforeHover || archSvg._hoverLayer.innerHTML === '') {
        return `MF-2 回归：纯悬停移入偏移胶囊触发重建逃逸或清空：writes ${writesBeforeHover}->${archSvg._hoverLayer._innerHtmlWrites}`
      }

      // (a) 模拟真实浏览器顺序 pointerdown -> pointerup -> click 点击动态悬停胶囊：pointerup 不得清空 .svg-hover-labels，click 必须打开 Edge Inspector
      P.S.sel = { tab: 'architecture', id: 'f-gw' }
      P.S.io = 1
      P.syncHighlight()
      const pillTarget = archSvg._hoverLayer._hoverPills[1]
      stage.dispatch('pointerdown', { button: 0, clientX: 320, clientY: 220, target: pillTarget, preventDefault() {} })
      win.dispatch('pointerup', {})
      if (archSvg._hoverLayer.innerHTML === '' || P.S.io !== 1) {
        return `MF-2 回归：点击悬停胶囊时 pointerup 误执行 clearSelection 清空了悬停胶囊`
      }
      doc.dispatch('click', { target: pillTarget })
      if (!P.S.selEdge || P.S.selEdge.f !== pillTarget.getAttribute('data-from-id') || P.S.selEdge.t !== pillTarget.getAttribute('data-to-id') || P.S.io !== 1) {
        return `MF-2 回归：点击悬停胶囊未能打开对应 Edge Inspector：selEdge=${JSON.stringify(P.S.selEdge)}, io=${P.S.io}`
      }
      P.S.sel = { tab: '', id: '' }; P.S.selEdge = null; P.S.hovEdge = ''; P.S.io = 0
      P.syncHighlight()
      if (archSvg._hoverLayer.innerHTML !== '') {
        return '取消选中后 .svg-hover-labels 未清空'
      }
    }
    const edgeSpec = P.getEdgeInspectorSpec('architecture', 'f-auth', 'f-gw')
    if (!edgeSpec?.an?.some((a) => String(a.copy || '').includes('src/gw.mjs -> src/auth.mjs'))) {
      return `SF-1/EdgeInspector 回归：架构边详情未解码呈现真实文件级导入 refs 锚点：${JSON.stringify(edgeSpec)}`
    }

    // C. workflow Inspector 100% 诚实分离 + 跨视图自动防空跳
    const wfNodesSet = new Set((P.DM.diagrams?.workflow?.nodes || []).map((n) => n.id))
    const wfSpec = P.getInspectorSpec('workflow', 'f-gw')
    const badWfJump = [...(wfSpec?.uI || []), ...(wfSpec?.dI || [])].filter((it) => it.tab !== 'workflow' || !wfNodesSet.has(it.id))
    if (!wfSpec || badWfJump.length > 0 || !(wfSpec.extraRelSec?.items || []).some((it) => it.id === 'f-only-arch' && it.tab === 'architecture')) {
      return `workflow Inspector 未诚实隔离主流程上下游与架构额外依赖：${JSON.stringify({ uI: wfSpec?.uI, dI: wfSpec?.dI, extra: wfSpec?.extraRelSec })}`
    }
    P.selectNode('workflow', 'f-only-arch', { focus: true })
    if (P.S.d !== 'architecture' || P.S.sel.id !== 'f-only-arch' || !toastEl.innerHTML.includes(P.I18N.toastSwitchedArch)) {
      return `非架构视图点击缺失节点未自动切至架构全景并提示：d=${P.S.d}, sel=${JSON.stringify(P.S.sel)}, toast=${toastEl.innerHTML}`
    }

    // D. lifecycle 与 sequence 跨子镜头跳转自动切 S.lcMid / S.seqIdx，且切回旧子镜头清理失效选中态
    P.S.lcMid = 'm1'
    const lcM2Node = (P.DM.diagrams?.lifecycle?.nodes || []).find((n) => n.mid === 'm2')?.id
    P.selectNode('lifecycle', lcM2Node, { focus: true })
    if (P.S.d !== 'lifecycle' || P.S.lcMid !== 'm2' || P.S.sel.id !== lcM2Node) {
      return `lifecycle 跨状态机跳转未自动切换 S.lcMid：lcMid=${P.S.lcMid}, sel=${JSON.stringify(P.S.sel)}`
    }
    const lcBtnM1 = makeEl('button'); lcBtnM1.setAttribute('data-lc-machine', 'm1'); lcBtnM1.closest = (s) => (s === '[data-lc-machine]' ? lcBtnM1 : null)
    doc.dispatch('click', { target: lcBtnM1 })
    if (P.S.lcMid !== 'm1' || P.S.sel.id !== '' || P.S.io !== 0) {
      return `lifecycle 切换状态机后未清空失效选中态：lcMid=${P.S.lcMid}, sel=${JSON.stringify(P.S.sel)}, io=${P.S.io}`
    }
    P.S.seqIdx = 0
    P.selectNode('sequence', 'src/arch.mjs', { focus: true })
    if (P.S.d !== 'sequence' || P.S.seqIdx !== 1 || P.S.sel.id !== 'src/arch.mjs') {
      return `sequence 跨入口链跳转未自动切换 S.seqIdx：seqIdx=${P.S.seqIdx}, sel=${JSON.stringify(P.S.sel)}`
    }
    const seqBtn0 = makeEl('button'); seqBtn0.setAttribute('data-seq-chain', '0'); seqBtn0.closest = (s) => (s === '[data-seq-chain]' ? seqBtn0 : null)
    doc.dispatch('click', { target: seqBtn0 })
    if (P.S.seqIdx !== 0 || P.S.sel.id !== '' || P.S.io !== 0) {
      return `sequence 切换入口链后未清空失效选中态：seqIdx=${P.S.seqIdx}, sel=${JSON.stringify(P.S.sel)}, io=${P.S.io}`
    }

    // E. 高密度图（> 25 边，本仓 202 边）默认启用聚焦连线模式 S.ef = 1
    const repoOut = renderOutOfRepoArchitectureView(SKILL_ROOT, { write: false })
    const repoHtml = renderVisualViewModelHtml(repoOut.viewModel).html
    const repoProbe = buildInteractiveVmProbe(repoHtml, ['architecture'])
    if (repoProbe.P.S.ef !== 1 || P.S.ef !== 0) {
      return `高密度连线默认模式异常：repo(202 edges) ef=${repoProbe.P.S.ef}, small(3 edges) ef=${P.S.ef}`
    }
    return true
  }])
}
