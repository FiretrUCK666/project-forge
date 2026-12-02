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

import { projectVisualBriefViewModel, resolveBriefVerdictMeta } from '../../kit/skills/lib/visual-brief.mjs'
import { gitInit, rmTree, tmpProject } from './fixtures-helpers.mjs'

export function registerVisualBriefTruthCases(cases) {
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
      if (projected.viewModel.verdict.status !== '实施中') {
        return `端到端投影总控 PRD 仍误标状态：${JSON.stringify(projected.viewModel.verdict)}`
      }
      if (projected.liveProjection.childSlices.length !== 2) {
        return `端到端投影未识别 2 个子切片：${JSON.stringify(projected.liveProjection.childSlices)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])
}

