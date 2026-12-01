/**
 * fixtures-visual-brief-truth.mjs —— `visual-brief-render-truth` (Issue #308)
 * 4 项 Living Visual Brief 与架构图根因缺陷正反双向行为断言：
 * C1 空壳域过滤 + 左上角浮动 HUD safe top inset；
 * C2 multi_spec 总控 PRD 状态聚合真值；
 * C3 模板尖括号占位符提取/存储/重同步清洗（不误杀泛型与路径占位）；
 * C4 layoutFlowDag 真实业务流驱动紧凑排布与去蜘蛛网穿线（含实仓与无头 Chrome CDP 校验）。
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Script } from 'node:vm'

import { extractPlanDocProjection } from '../../kit/skills/lib/visual-brief-doc-extract.mjs'
import { normalizeSidecar, readBriefSidecar, writeBriefSidecar } from '../../kit/skills/lib/visual-brief-store.mjs'
import { projectVisualBriefViewModel, resolveBriefVerdictMeta, upsertVisualBrief } from '../../kit/skills/lib/visual-brief.mjs'
import { verifyDiagramGeometry } from '../../kit/skills/lib/visual-geometry-check.mjs'
import { buildVisualModel, layoutFlowDag } from '../../kit/skills/lib/visual-layout.mjs'
import { buildClientCameraScript } from '../../kit/skills/lib/visual-render-client.mjs'
import { renderVisualHtml } from '../../kit/skills/lib/visual-render.mjs'
import { withHeadlessChromeCdp } from './cdp-helper.mjs'
import { gitInit, rmTree, tmpProject } from './fixtures-helpers.mjs'

function runCameraSafeInsetProbe(tabId, vbStr, stageRect, hudRect) {
  const camJs = buildClientCameraScript()
  const box = { result: null, fitResult: null }
  const hudEl = hudRect ? `{ getBoundingClientRect: () => (${JSON.stringify(hudRect)}) }` : 'null'
  const harness = `
    const M = Math, RN = Math.round, PI = 'pf-inspector', IC = 'is-collapsed',
      W = { innerWidth: ${stageRect.width || 1280}, matchMedia: () => ({ matches: true }), requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, addEventListener: () => {} };
    const svgEl = { parentElement: null, getAttribute: (k) => (k === 'data-base-vb' || k === 'viewBox') ? ${JSON.stringify(vbStr)} : '', getBoundingClientRect: () => (${JSON.stringify(stageRect)}) };
    const hudNode = ${hudEl};
    const D = {
      documentElement: {}, body: {},
      getElementById: (id) => id === 'svg-${tabId}' ? svgEl : null,
      querySelector: (sel) => sel === '.pf-hud-top-left' ? hudNode : null,
      addEventListener: () => {},
    };
    const G = (i) => D.getElementById(i), A = (e, k) => e && e.getAttribute ? e.getAttribute(k) : '', SA = () => {}, T = () => {}, H = () => {}, ON = () => {}, CC = () => false, CL = () => null;
    const S = { d: '${tabId}', cm: {}, sel: { tab: '', id: '' }, hov: { tab: '', id: '' }, hovEdge: '', selEdge: null };
    const nRc = () => null;
    ${camJs}
    __out.result = cOf('${tabId}');
    ftC('${tabId}');
    __out.fitResult = S.cm['${tabId}'].vb;
  `
  new Script(harness).runInNewContext({ __out: box, clearTimeout, setTimeout })
  return box
}

export function registerVisualBriefTruthCases(cases) {
  cases.push(['[VisualBriefTruth-C1] resolveDomains 严格过滤 0 模块空壳域（含虚拟节点归属反例）与初始 fit-to-view 预留 HUD safe top inset', async () => {
    const fm = {
      version: 2,
      repoName: 'EmptyDomainDemo',
      domains: [
        { id: 'core', name: '核心域' },
        { id: 'svc', name: '服务域' },
        { id: 'empty-shell-1', name: '空壳域一' },
        { id: 'empty-shell-2', name: '空壳域二' },
      ],
      features: [
        { id: 'f-core', title: '核心引擎', domain: 'core', modules: ['src/core.mjs'], dependsOn: [] },
        { id: 'f-svc', title: '业务服务', domain: 'svc', modules: ['src/svc.mjs'], dependsOn: ['f-core'] },
      ],
    }

    // 正例：无模块归属的显式声明空域绝不能进入架构画布
    const m = buildVisualModel({ featureMap: fm, mode: 'architecture-map' })
    const zeroDomains = m.tree.domains.filter((d) => d.featureCount === 0)
    if (zeroDomains.length > 0) {
      return `架构画布仍渲染了 0 模块空壳域：${zeroDomains.map((d) => d.id).join(', ')}`
    }
    if (m.tree.domains.length !== 2) {
      return `期望仅保留 2 个非空域，实得 ${m.tree.domains.length}：${m.tree.domains.map((d) => d.id).join(', ')}`
    }

    // 反例：若 diffOverlay.addedNodes 将新增虚拟节点归入 empty-shell-1，该域必须保留，而 empty-shell-2 仍过滤
    const mVirt = buildVisualModel({
      featureMap: fm,
      diffOverlay: { addedNodes: [{ id: 'f-new', title: '新增能力', domain: 'empty-shell-1', summary: '新规划模块' }] },
      mode: 'visual-brief',
    })
    const virtIds = mVirt.tree.domains.map((d) => d.id)
    if (!virtIds.includes('empty-shell-1') || virtIds.includes('empty-shell-2')) {
      return `虚拟节点归属域保留判定错误：${JSON.stringify(virtIds)}`
    }

    // 正例：初始 fit-to-view 与 ftC('architecture') 为左上角浮动 HUD 预留 safe top inset，避免首行遮挡
    const stageRect = { width: 1280, height: 720, left: 0, top: 0 }
    const hudRect = { top: 14, left: 14, bottom: 98, right: 420, width: 406, height: 84 }
    const probe = runCameraSafeInsetProbe('architecture', '-24 -76 2400 1600', stageRect, hudRect)
    const vb = probe.result?.vb
    if (!vb) return 'cOf("architecture") 未返回 viewBox'
    const sc = Math.min(stageRect.width / vb.w, stageRect.height / vb.h)
    const oy = (stageRect.height - vb.h * sc) / 2
    const worldZeroScreenY = oy + (0 - vb.y) * sc
    if (worldZeroScreenY < hudRect.bottom + 8) {
      return `初始 fit-to-view 未给左上角 HUD 预留安全上内边距：worldZeroScreenY=${worldZeroScreenY.toFixed(1)}, hudBottom=${hudRect.bottom}, vb=${JSON.stringify(vb)}`
    }
    const fitVb = probe.fitResult
    const fitSc = Math.min(stageRect.width / fitVb.w, stageRect.height / fitVb.h)
    const fitOy = (stageRect.height - fitVb.h * fitSc) / 2
    const fitZeroScreenY = fitOy + (0 - fitVb.y) * fitSc
    if (fitZeroScreenY < hudRect.bottom + 8) {
      return `ftC("architecture") 重置适配后丢失 safe top inset：fitZeroScreenY=${fitZeroScreenY.toFixed(1)}`
    }
    return true
  }])

  cases.push(['[VisualBriefTruth-C2] multi_spec 总控 PRD 不因规划 PR 合并误标「已完成」并按子切片聚合进度（正反双向）', async () => {
    const activeMasterPrd = { kind: 'prd', status: 'active', archived: false, data: { status: 'active', multi_spec: true } }
    const mergedBootstrapLedger = { status: 'merged', planBootstrap: true }

    // 正例 1：2/4 子切片已完成，规划引导 PR 已合并 -> 应为「实施中」，绝非「已完成」
    const vPartial = resolveBriefVerdictMeta({
      relevantDocs: [activeMasterPrd],
      ledger: mergedBootstrapLedger,
      confirmedState: 'draft',
      briefKind: 'master-prd',
      childSlices: [
        { key: 's1', status: 'implemented', done: true },
        { key: 's2', status: 'implemented', done: true },
        { key: 's3', status: 'approved', done: false },
        { key: 's4', status: 'approved', done: false },
      ],
    })
    if (vPartial.status !== '实施中') {
      return `部分完成总控 PRD 状态误判：${JSON.stringify(vPartial)}`
    }

    // 正例 2：全部子切片已批准未开工，规划引导 PR 已合并 -> 应为「已批准」
    const vApprovedAll = resolveBriefVerdictMeta({
      relevantDocs: [activeMasterPrd],
      ledger: mergedBootstrapLedger,
      confirmedState: 'draft',
      briefKind: 'master-prd',
      childSlices: [
        { key: 's1', status: 'approved', done: false },
        { key: 's2', status: 'approved', done: false },
      ],
    })
    if (vApprovedAll.status !== '已批准') {
      return `全部已批准未开工总控 PRD 状态误判：${JSON.stringify(vApprovedAll)}`
    }

    // 正例 3：子切片虽全终态但总控 PRD 仍 active 未归档 -> 仍不标「已完成」，保持「实施中」
    const vPrdStillActive = resolveBriefVerdictMeta({
      relevantDocs: [activeMasterPrd],
      ledger: mergedBootstrapLedger,
      confirmedState: 'draft',
      briefKind: 'master-prd',
      childSlices: [
        { key: 's1', status: 'implemented', done: true },
        { key: 's2', status: 'done', done: true },
      ],
    })
    if (vPrdStillActive.status === '已完成') {
      return `总控 PRD 仍为 active 未归档时不应标「已完成」：${JSON.stringify(vPrdStillActive)}`
    }

    // 反例 1：全部子切片终态 且 总控 PRD 已完成/归档 -> 必须标「已完成」
    const vAllDone = resolveBriefVerdictMeta({
      relevantDocs: [{ kind: 'prd', status: 'done', archived: true, data: { status: 'done', multi_spec: true } }],
      ledger: mergedBootstrapLedger,
      confirmedState: 'draft',
      briefKind: 'master-prd',
      childSlices: [
        { key: 's1', status: 'implemented', done: true },
        { key: 's2', status: 'merged', done: true },
      ],
    })
    if (vAllDone.status !== '已完成' || vAllDone.tone !== 'pass') {
      return `全部切片终态且总控 PRD 已归档应标「已完成」：${JSON.stringify(vAllDone)}`
    }

    // 反例 2：普通非 multi_spec 实施任务合并后仍标「已完成」
    const vNormalMerged = resolveBriefVerdictMeta({
      relevantDocs: [{ kind: 'spec', status: 'implemented', data: { status: 'implemented' } }],
      ledger: { status: 'merged' },
      confirmedState: 'draft',
    })
    if (vNormalMerged.status !== '已完成') {
      return `普通已合入任务不应受 multi_spec 影响：${JSON.stringify(vNormalMerged)}`
    }

    // 端到端投影校验：模拟真实仓 active multi_spec PRD + 部分完成子切片 + 已合并 bootstrap 账本
    const dir = tmpProject({
      'package.json': '{"name":"multi-prd-truth","version":"1.0.0"}\n',
      'docs/feature-map.json': JSON.stringify({
        version: 2,
        domains: [{ id: 'core', name: '核心' }],
        features: [{ id: 'engine', title: '引擎', domain: 'core', modules: ['src/a.mjs'] }],
      }, null, 2),
      'src/a.mjs': 'export const a = 1\n',
      'docs/prd/261201-demo-master-prd.md': [
        '---',
        'kind: prd',
        'title: 总控重构计划',
        'status: active',
        'multi_spec: true',
        'approved: true',
        '---',
        '# 总控重构计划',
        '## 目标',
        '- 清理跨层耦合',
      ].join('\n'),
      'docs/archive/specs/261201-slice-one-spec.md': [
        '---',
        'kind: spec',
        'title: 切片一',
        'status: implemented',
        'approved: true',
        'implemented: true',
        'task_id: slice-one',
        'related_prd: ../../prd/261201-demo-master-prd.md',
        'scope_files: [src/a.mjs]',
        '---',
        '# 切片一',
        '- [x] C1: 完成基础收敛',
      ].join('\n'),
      'docs/specs/261201-slice-two-spec.md': [
        '---',
        'kind: spec',
        'title: 切片二',
        'status: approved',
        'approved: true',
        'task_id: slice-two',
        'related_prd: ../prd/261201-demo-master-prd.md',
        'scope_files: [src/a.mjs]',
        '---',
        '# 切片二',
        '- [ ] C1: 完成后续收尾',
      ].join('\n'),
    })
    gitInit(dir)
    try {
      const ledgerDir = join(dir, '.git', 'project-forge-flow', 'tasks')
      mkdirSync(ledgerDir, { recursive: true })
      writeFileSync(join(ledgerDir, 'demo-master.json'), JSON.stringify({
        taskId: 'demo-master',
        briefKey: 'demo-master',
        status: 'merged',
        planBootstrap: true,
        prdFile: 'docs/prd/261201-demo-master-prd.md',
      }, null, 2), 'utf8')
      const projected = projectVisualBriefViewModel({
        mainRoot: dir,
        workRoot: dir,
        sidecar: { briefKey: 'demo-master', kind: 'task', taskId: 'demo-master', title: '总控重构计划' },
      })
      if (projected.visualModel.verdict.status !== '实施中') {
        return `端到端投影总控 PRD 仍误标状态：${JSON.stringify(projected.visualModel.verdict)}`
      }
      if (projected.liveProjection.childSlices.length !== 2) {
        return `端到端投影未识别 2 个子切片：${JSON.stringify(projected.liveProjection.childSlices)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[VisualBriefTruth-C3] 提取/清洗/重同步清除模板尖括号占位符且不误杀合法泛型与路径模式（正反双向）', async () => {
    const docText = [
      '---',
      'kind: prd',
      'title: 占位清洗测试',
      'status: active',
      '---',
      '# 占位清洗测试',
      '## 核心目标',
      '- <这件事做成之后，哪个可观察的指标会变；不写「提升体验」这类形容词>',
      '- 支持 Array<string> 和 Map<string, number> 零拷贝序列化',
      '- 保持 docs/TDD.md 瘦身至 < 35KB 且回退 .agents/skills/<name>/SKILL.md',
      '## 明确不做',
      '- <明确排除的扩展设想，防止需求蔓延>',
      '- 不引入第三方依赖',
      '## 门型与决策',
      '- **门型判定**：<two-way | one-way>',
      '- **门型判定**：two-way（保持 Promise<void> 向后兼容）',
    ].join('\n')

    const extracted = extractPlanDocProjection({
      relevantDocs: [{ rel: 'docs/prd/261201-clean-prd.md', kind: 'prd', text: docText, data: {} }],
      featureMap: { features: [] },
    })
    const allExtracted = [...extracted.goals, ...extracted.nonGoals, ...extracted.decisions]
    if (allExtracted.some((s) => s.includes('哪个可观察的指标会变') || s.includes('明确排除的扩展设想') || s.includes('<two-way | one-way>'))) {
      return `extractPlanDocProjection 残留模板占位符：${JSON.stringify(allExtracted)}`
    }
    if (!extracted.goals.some((s) => s.includes('Array<string>') && s.includes('Map<string, number>'))) {
      return `误杀了包含合法泛型 Array<string> 的目标行：${JSON.stringify(extracted.goals)}`
    }
    if (!extracted.goals.some((s) => s.includes('< 35KB') && s.includes('.agents/skills/<name>/SKILL.md'))) {
      return `误杀了包含数值比较或路径模式的合法目标行：${JSON.stringify(extracted.goals)}`
    }
    if (!extracted.decisions.some((s) => s.includes('Promise<void>'))) {
      return `误杀了包含合法泛型 Promise<void> 的决策行：${JSON.stringify(extracted.decisions)}`
    }

    // 正例 + 重同步清洗：旧 sidecar JSON 残留占位符在 normalizeSidecar / readBriefSidecar / upsertVisualBrief 后必须彻底清除
    const dirtyNorm = normalizeSidecar({
      briefKey: 'legacy-dirty',
      kind: 'task',
      title: '旧残留清洗',
      goals: ['<这件事做成之后，哪个可观察的指标会变；不写「提升体验」这类形容词>', '保留 Record<string, unknown> 契约'],
      nonGoals: ['<明确排除的扩展设想，防止需求蔓延>', '不改归档区'],
      decisions: ['门型：<two-way | one-way>', '门型：two-way'],
    }, 'legacy-dirty')
    if (dirtyNorm.goals.length !== 1 || dirtyNorm.nonGoals.length !== 1 || dirtyNorm.decisions.length !== 1) {
      return `normalizeSidecar 未精准清洗旧占位符：${JSON.stringify({ goals: dirtyNorm.goals, nonGoals: dirtyNorm.nonGoals, decisions: dirtyNorm.decisions })}`
    }

    const dir = tmpProject({
      'package.json': '{"name":"clean-brief","version":"1.0.0"}\n',
      'docs/feature-map.json': JSON.stringify({ version: 2, domains: [{ id: 'core', name: '核心' }], features: [{ id: 'a', title: 'A', domain: 'core', modules: ['src/a.mjs'] }] }),
      'src/a.mjs': 'export const a = 1\n',
    })
    gitInit(dir)
    try {
      // 直接写入含历史占位符的原始 JSON 模拟旧残留
      writeBriefSidecar(dir, 'legacy-dirty', {
        schemaVersion: 1,
        briefKey: 'legacy-dirty',
        kind: 'task',
        title: '旧残留清洗',
        goals: ['<这件事做成之后，哪个可观察的指标会变；不写「提升体验」这类形容词>', '使用 <svg> 纯矢量渲染'],
        nonGoals: ['<明确排除的扩展设想，防止需求蔓延>'],
        decisions: ['门型：<two-way | one-way>', '采用单源清洗'],
        affectedFeatures: ['a'],
      })
      const readClean = readBriefSidecar(dir, 'legacy-dirty')
      if (readClean.goals.length !== 1 || !readClean.goals[0].includes('<svg>') || readClean.nonGoals.length !== 0 || readClean.decisions.length !== 1) {
        return `readBriefSidecar 未清洗旧残留或误杀 <svg>：${JSON.stringify(readClean)}`
      }
      const up = upsertVisualBrief(dir, { briefKey: 'legacy-dirty', goals: ['新增目标'] })
      const persisted = JSON.parse(readFileSync(up.jsonPath, 'utf8'))
      const persistedJoined = JSON.stringify(persisted)
      if (persistedJoined.includes('哪个可观察的指标会变') || persistedJoined.includes('明确排除的扩展设想') || persistedJoined.includes('<two-way | one-way>')) {
        return `重同步写盘 JSON 仍残留旧占位符：${persistedJoined}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[VisualBriefTruth-C4] layoutFlowDag 以真实业务流优先排布紧凑阶段列与收敛边数，并验证实仓几何与无头 Chrome 零遮挡', async () => {
    // 1. 构造含真实业务流 + 高扇出底层共享库 + 跨流静态依赖的 featureMap
    const fmWithFlows = {
      version: 2,
      domains: [{ id: 'core', name: '核心' }, { id: 'svc', name: '服务' }],
      features: [
        { id: 'hub-cli', title: '共享CLI库', domain: 'core', actors: [], dependsOn: [] },
        { id: 'hub-exit', title: '共享退出码', domain: 'core', actors: [], dependsOn: [] },
        { id: 'step1', title: '入口勘察', domain: 'svc', actors: ['explore'], dependsOn: ['hub-cli', 'hub-exit'] },
        { id: 'step2', title: '规划设计', domain: 'svc', actors: ['planner'], dependsOn: ['hub-cli', 'hub-exit', 'step1'] },
        { id: 'step3', title: '实现门禁', domain: 'svc', actors: ['implementer'], dependsOn: ['hub-cli', 'hub-exit', 'step1', 'step2'] },
        { id: 'step4', title: '独立审查', domain: 'svc', actors: ['reviewer'], dependsOn: ['hub-cli', 'hub-exit', 'step1', 'step2', 'step3'] },
        { id: 'ci-check', title: 'CI校验', domain: 'core', actors: [], dependsOn: ['step4'] },
      ],
      flows: [{
        id: 'main-flow',
        title: '主研发流',
        actors: ['explore', 'planner', 'implementer', 'reviewer'],
        steps: [
          { feature: 'step1', actor: 'explore', action: '勘察' },
          { feature: 'step2', actor: 'planner', action: '规划' },
          { feature: 'step3', actor: 'implementer', action: '实施' },
          { feature: 'step4', actor: 'reviewer', action: '审查' },
          { feature: 'step2', actor: 'planner', action: '返工回环' },
        ],
      }],
    }
    const flow = layoutFlowDag(fmWithFlows, null)
    // 正例：不得把 hub-cli / hub-exit 对 4 个流节点的 8 条底层静态依赖全塞进主流程
    const hubFanOut = flow.edges.filter((e) => e.fromId === 'hub-cli' || e.fromId === 'hub-exit')
    if (hubFanOut.length > 0) {
      return `高扇出底层共享库依赖渗入主流程造成蜘蛛网：${JSON.stringify(hubFanOut.map((e) => `${e.fromId}->${e.toId}`))}`
    }
    // 孤立下游 ci-check 仍通过局部直接依赖挂接到 step4
    if (!flow.edges.some((e) => e.fromId === 'step4' && e.toId === 'ci-check')) {
      return `孤立节点 ci-check 缺少局部直接依赖边：${JSON.stringify(flow.edges.map((e) => `${e.fromId}->${e.toId}`))}`
    }
    const rMap = new Map(flow.nodes.map((n) => [n.id, n.rank]))
    if (!(rMap.get('step1') < rMap.get('step2') && rMap.get('step2') < rMap.get('step3') && rMap.get('step3') < rMap.get('step4'))) {
      return `主流程拓扑顺序被破坏：${JSON.stringify([...rMap.entries()])}`
    }
    if (flow.stages.length > 5) {
      return `主流程阶段列未收敛：stages=${flow.stages.length}`
    }
    const geoSynth = verifyDiagramGeometry({ id: 'workflow', kind: 'workflow', ...flow })
    if (!geoSynth.ok) return `合成主流程几何校验失败：${JSON.stringify(geoSynth.violations.slice(0, 3))}`

    // 反例：无 flows 时仍回退按 dependsOn 建图排阶段
    const fmNoFlows = {
      version: 2,
      domains: [{ id: 'core', name: '核心' }],
      features: [
        { id: 'a', title: 'A', domain: 'core', dependsOn: [] },
        { id: 'b', title: 'B', domain: 'core', dependsOn: ['a'] },
        { id: 'c', title: 'C', domain: 'core', dependsOn: ['b'] },
      ],
      flows: [],
    }
    const fallbackFlow = layoutFlowDag(fmNoFlows, null)
    if (fallbackFlow.edges.length !== 2 || fallbackFlow.stages.length !== 3) {
      return `无 flows 回退 dependsOn 排布异常：edges=${fallbackFlow.edges.length}, stages=${fallbackFlow.stages.length}`
    }

    // 2. 本仓真实 docs/feature-map.json 全量实测：0 空域、紧凑主流程、0 几何违规
    const realFm = JSON.parse(readFileSync(join(process.cwd(), 'docs/feature-map.json'), 'utf8'))
    const realModel = buildVisualModel({ featureMap: realFm, mode: 'architecture-map' })
    if (realModel.tree.domains.some((d) => d.featureCount === 0)) {
      return `实仓架构全景仍含 0 模块空壳域：${realModel.tree.domains.filter((d) => d.featureCount === 0).map((d) => d.id).join(', ')}`
    }
    if (realModel.flow.stages.length > 9 || realModel.flow.edges.length > 25) {
      return `实仓主流程仍过于稀疏或边数爆炸：stages=${realModel.flow.stages.length}, edges=${realModel.flow.edges.length}, w=${realModel.flow.width}`
    }
    if (!realModel.geometryReport.ok) {
      return `实仓几何自检存在违规：${JSON.stringify(realModel.geometryReport)}`
    }

    // 3. 若本机有 Headless Chrome，真实渲染浅/深色并校验首行域卡不被左上角 HUD 遮挡
    const tmpDir = tmpProject({ 'package.json': '{"name":"cdp-hud-check","version":"1.0.0"}\n' })
    try {
      const rendered = renderVisualHtml({ visualModel: realModel, featureMapSha256: 'b'.repeat(64), mode: 'architecture-map' })
      const htmlPath = join(tmpDir, 'arch-map.html')
      writeFileSync(htmlPath, rendered.html, 'utf8')
      const cdpRes = await withHeadlessChromeCdp(async (cdp) => {
        const evalJs = async (expression) => {
          const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
          if (r.exceptionDetails) throw new Error(`JS exception: ${JSON.stringify(r.exceptionDetails)}`)
          return r.result?.value
        }
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
        await cdp.send('Page.navigate', { url: pathToFileURL(htmlPath).href })
        const checkView = async (theme) => evalJs(`(async () => {
          document.documentElement.setAttribute('data-theme', ${JSON.stringify(theme)});
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const hud = document.querySelector('.pf-hud-top-left');
          const zones = [...document.querySelectorAll('#svg-architecture .svg-zone')];
          const hr = hud ? hud.getBoundingClientRect() : null;
          let minZoneTop = Infinity;
          for (const z of zones) {
            const zr = z.getBoundingClientRect();
            if (zr.top < minZoneTop) minZoneTop = zr.top;
          }
          const emptyZones = zones.filter((z) => /\\b0\\s*模块/.test(z.textContent || '')).length;
          return { hudBottom: hr ? Math.round(hr.bottom) : 0, minZoneTop: Math.round(minZoneTop), emptyZones, zoneCount: zones.length };
        })()`)
        const light = await checkView('light')
        const dark = await checkView('dark')
        const wf = await evalJs(`(async () => {
          document.querySelector('[data-diagram-tab="workflow"]')?.click();
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const hud = document.querySelector('.pf-hud-top-left');
          const lanes = [...document.querySelectorAll('#svg-workflow .svg-zone')];
          const hr = hud ? hud.getBoundingClientRect() : null;
          let minLaneTop = Infinity;
          for (const l of lanes) {
            const lr = l.getBoundingClientRect();
            if (lr.top < minLaneTop) minLaneTop = lr.top;
          }
          return { hudBottom: hr ? Math.round(hr.bottom) : 0, minLaneTop: Math.round(minLaneTop), laneCount: lanes.length };
        })()`)
        const pageErrors = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown')
        if (pageErrors.length > 0) return `Chrome 页面异常：${JSON.stringify(pageErrors)}`
        for (const [label, st] of [['light', light], ['dark', dark]]) {
          if (st.emptyZones > 0) return `${label} 主题仍渲染空壳域：${JSON.stringify(st)}`
          if (st.hudBottom > 0 && st.minZoneTop < st.hudBottom) {
            return `${label} 主题左上角 HUD 遮挡首行域卡：${JSON.stringify(st)}`
          }
        }
        if (wf.hudBottom > 0 && wf.minLaneTop < wf.hudBottom) {
          return `主流程视图左上角 HUD 遮挡首行泳道：${JSON.stringify(wf)}`
        }
        return true
      })
      if (cdpRes !== true && !cdpRes?.skipped) return typeof cdpRes === 'string' ? cdpRes : `CDP 检查失败：${JSON.stringify(cdpRes)}`
    } finally {
      rmTree(tmpDir)
    }
    return true
  }, 20000])
}
