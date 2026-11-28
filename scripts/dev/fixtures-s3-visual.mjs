/**
 * fixtures-s3-visual.mjs —— Slice 3 (`visual-brief-sync-and-diagram-craft`, Issue #254)
 * C1..C11 正反双向行为断言：
 * - 单源 syncVisualBrief 与 5 里程碑 [SHOW USER]
 * - 5 级 resolveBriefTargetKey / workRoot 穿透 / 生命周期 verdictStatus
 * - 可读兄弟链接（零 issue-N.html 404）/ 任意列变更表 / 静态导入方向归一与反向 BFS impacted
 * - --remove-prototype 闭环与 PROTOTYPE_ID_NOT_FOUND
 * - 两级通用 8 类角色分类（含纯 CLI/纯库/空仓反例）与按需 SVG symbol / 单源 roleLegend
 * - 双通道正交视觉与常青 0 脏态
 * - 证据链路语义、>18 边短路退让、LABEL_OVERLAP_BOX 与 500 节点 / 1000 边 < 1000 ms
 * - 目录树根名隔离、裁剪前移零绕过、CJK fitTextToBoxWidth 与按图分治 TEXT_OVERFLOW_BOX（waterfall 校 labelW）
 * - Figma 级跨平台 rAF 阻尼相机 4 项确定性边界
 * - 蓝图整卡点击排除交互子元素、90 KB / 180 KB 体积红线与全 10 类图双向 Inspector
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Script } from 'node:vm'

import { detectDirtyDiffOverlay, renderArchitectureMapAsync } from '../../kit/skills/lib/architecture-map.mjs'
import { analyzeRepoStatic } from '../../kit/skills/lib/static-analyzer.mjs'
import { extractMultiDiagramEvidence } from '../../kit/skills/lib/static-evidence.mjs'
import { extractPlanDocProjection } from '../../kit/skills/lib/visual-brief-doc-extract.mjs'
import {
  readBriefSidecar,
  removePrototypeAttachment,
  resolveBriefPaths,
  resolveBriefTargetKey,
  resolveEffectiveWorkRoot,
  resolveSliceBriefKey,
  stagePrototypeAttachment,
} from '../../kit/skills/lib/visual-brief-store.mjs'
import { formatShowUserNotice, syncVisualBrief } from '../../kit/skills/lib/visual-brief-sync.mjs'
import {
  projectVisualBriefViewModel,
  resolveBriefVerdictMeta,
  upsertVisualBrief,
} from '../../kit/skills/lib/visual-brief.mjs'
import { GEOMETRY_VIOLATION_CODES, verifyDiagramGeometry } from '../../kit/skills/lib/visual-geometry-check.mjs'
import { buildVisualModel, computeDiffOverlay } from '../../kit/skills/lib/visual-layout.mjs'
import { renderVisualHtml } from '../../kit/skills/lib/visual-render.mjs'
import { buildClientDiagramsScript } from '../../kit/skills/lib/visual-render-client-diagrams.mjs'
import { displayWidth, fitTextToBoxWidth } from '../../kit/skills/lib/visual-router.mjs'
import {
  buildFeatureDependencyEdges,
  buildRoleLegend,
  classifyFeatureRole,
  EDGE_LABEL_DENSE_THRESHOLD,
  placeEdgeLabels,
} from '../../kit/skills/lib/visual-semantics.mjs'
import { gitCommitFast, gitInit, gitSync, rmTree, runAbsAsync, tmpProject } from './fixtures-helpers.mjs'

const DOC_PLAN = 'kit/skills/dev-plan/scripts/doc-plan.mjs'
const VERIFY_TOOLS = 'kit/skills/dev-verify-tools/scripts/verify-tools.mjs'

function extractInlineScripts(html) {
  return [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .filter((m) => !/type=["']application\/json["']/i.test(m[0]))
    .map((m) => m[1])
}

function parseVisualDataJson(html) {
  const m = /<script id="pf-visual-data" type="application\/json">([\s\S]*?)<\/script>/i.exec(html)
  return m ? JSON.parse(m[1]) : null
}

function makeSampleFeatureMap() {
  return {
    version: 2,
    repoName: 's3-demo-repo',
    domains: [
      { id: 'ui-layer', name: '前端视图层', description: '页面与画布' },
      { id: 'svc-layer', name: '业务服务层', description: '核心编排' },
      { id: 'data-layer', name: '数据持久层', description: '存储与模型' },
    ],
    features: [
      { id: 'web-canvas', name: '交互画布视图', domain: 'ui-layer', entrypoints: ['src/ui/canvas.mjs'], modules: ['src/ui/canvas.mjs'], tests: ['test/ui.test.mjs'], dependsOn: ['order-svc'] },
      { id: 'order-svc', name: '订单编排服务', domain: 'svc-layer', entrypoints: ['src/services/order.mjs'], modules: ['src/services/order.mjs'], tests: ['test/order.test.mjs'], dependsOn: ['db-store'] },
      { id: 'db-store', name: '数据存储仓', domain: 'data-layer', entrypoints: ['src/db/store.mjs'], modules: ['src/db/store.mjs'], tests: [], dependsOn: [] },
      { id: 'gate-check', name: '质量门禁校验', domain: 'svc-layer', entrypoints: ['src/verify/gate.mjs'], modules: ['src/verify/gate.mjs'], tests: ['test/gate.test.mjs'], dependsOn: ['order-svc'] },
    ],
    flows: [
      {
        id: 'main-flow',
        name: '主链路',
        actors: ['user', 'system'],
        features: ['db-store', 'order-svc', 'web-canvas'],
        steps: [
          { feature: 'db-store', actor: 'system', action: '读取实体' },
          { feature: 'order-svc', actor: 'system', action: '编排订单' },
          { feature: 'web-canvas', actor: 'user', action: '渲染视图' },
        ],
      },
    ],
  }
}

export function registerS3VisualCases(cases) {
  cases.push(['[S3Visual-C1] 单源 syncVisualBrief 穿透 workRoot、verify/submit 自动注入 3-dot prDiff 与父 PRD 联动', async () => {
    const dir = tmpProject({
      'package.json': '{"name":"s3-c1","version":"1.0.0"}\n',
      'src/db/store.mjs': 'export const load = () => 1\n',
      'src/services/order.mjs': "import { load } from '../db/store.mjs'\nexport const runOrder = () => load()\n",
      'docs/feature-map.json': JSON.stringify(makeSampleFeatureMap(), null, 2) + '\n',
    })
    gitInit(dir, { branch: 'main', message: 'chore: init' })
    try {
      gitSync(dir, ['checkout', '-b', 'feat/s3-sync'])
      writeFileSync(join(dir, 'src/db/store.mjs'), 'export const load = () => 2\n', 'utf8')
      gitCommitFast(dir, 'feat: update store')

      upsertVisualBrief(dir, {
        briefKey: 's3-sync',
        kind: 'task',
        taskId: 's3-sync',
        title: 'S3 Sync Test',
      })
      const synced = await syncVisualBrief({
        mainRoot: dir,
        workRoot: dir,
        stage: 'verify',
        taskId: 's3-sync',
        ledger: { taskId: 's3-sync', baseBranch: 'main', status: 'verified' },
        showUser: true,
      })
      if (!synced?.ok || !synced.summary?.htmlUri) {
        return `syncVisualBrief 未返回有效 summary: ${JSON.stringify(synced)}`
      }
      if (!synced.prDiff || synced.prDiff.degraded || !synced.prDiff.materialFiles.includes('src/db/store.mjs')) {
        return `verify 阶段未自动注入真实 3-dot prDiff: ${JSON.stringify(synced.prDiff)}`
      }
      if (!synced.showUserNotice?.text?.includes('[SHOW USER]') || !synced.showUserNotice.text.includes('file://')) {
        return `verify 阶段未生成统一 [SHOW USER] 提醒块: ${JSON.stringify(synced.showUserNotice)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[S3Visual-C2] 5 级 resolveBriefTargetKey、workRoot 穿透与 resolveBriefVerdictMeta 生命周期融合（正反双向）', async () => {
    const dir = tmpProject({
      'package.json': '{"name":"s3-c2","version":"1.0.0"}\n',
      'src/db/store.mjs': 'export const a = 1\n',
      'docs/feature-map.json': JSON.stringify(makeSampleFeatureMap(), null, 2) + '\n',
    })
    gitInit(dir)
    try {
      upsertVisualBrief(dir, {
        briefKey: 'visual-craft',
        kind: 'task',
        taskId: 'visual-craft',
        title: 'Visual Craft',
      })
      // 正向：从带 issue254- 前缀的文件名解析出可读 slug key
      const hitKey = resolveBriefTargetKey({
        mainRoot: dir,
        workRoot: dir,
        file: 'docs/specs/261128-issue254-visual-craft-spec.md',
      })
      if (hitKey !== 'visual-craft') {
        return `resolveBriefTargetKey 未从 issue254- 文件名解析出 visual-craft，实得：${hitKey}`
      }
      // 正向：workRoot 优先穿透 ledger.worktreePath
      const wtDir = join(dir, '.worktrees', 'impl-visual-craft')
      mkdirSync(wtDir, { recursive: true })
      const eff = resolveEffectiveWorkRoot({ mainRoot: dir, workRoot: dir, ledger: { worktreePath: '.worktrees/impl-visual-craft' } })
      if (!eff.endsWith('impl-visual-craft')) {
        return `resolveEffectiveWorkRoot 未穿透 worktreePath，实得：${eff}`
      }
      // 正向 + 反向：已批准 SPEC 不得错标「草稿」，stale 必须优先「待重审」
      const vApproved = resolveBriefVerdictMeta({
        relevantDocs: [{ kind: 'spec', status: 'approved', data: { approved: true, status: 'approved' } }],
        ledger: null,
        confirmedState: 'draft',
      })
      if (vApproved.status !== '已批准' || vApproved.tone !== 'pass') {
        return `已批准 SPEC 错标状态：${JSON.stringify(vApproved)}`
      }
      const vImpl = resolveBriefVerdictMeta({
        relevantDocs: [{ kind: 'spec', status: 'approved', data: { approved: true, status: 'approved' } }],
        ledger: { status: 'started' },
        confirmedState: 'draft',
      })
      if (vImpl.status !== '实施中' || vImpl.tone !== 'pass') {
        return `实施中任务未融合为「实施中」：${JSON.stringify(vImpl)}`
      }
      const vStale = resolveBriefVerdictMeta({
        relevantDocs: [{ kind: 'spec', status: 'approved', data: { approved: true, status: 'approved' } }],
        ledger: { status: 'started' },
        confirmedState: 'stale',
      })
      if (vStale.status !== '待重审' || vStale.tone !== 'warn') {
        return `stale 状态未优先保持「待重审」：${JSON.stringify(vStale)}`
      }
      const vDraft = resolveBriefVerdictMeta({
        relevantDocs: [{ kind: 'spec', status: 'draft', data: { approved: false, status: 'draft' } }],
        ledger: null,
        confirmedState: 'draft',
      })
      if (vDraft.status !== '草稿' || vDraft.tone !== 'warn') {
        return `普通草稿状态异常：${JSON.stringify(vDraft)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[S3Visual-C3] 可读兄弟链接（消除 issue-N.html 404）、任意列变更表抽取与静态边方向归一反向 BFS impacted', async () => {
    const dir = tmpProject({
      'package.json': '{"name":"s3-c3","version":"1.0.0"}\n',
      'docs/feature-map.json': JSON.stringify(makeSampleFeatureMap(), null, 2) + '\n',
    })
    gitInit(dir)
    try {
      // 1. resolveSliceBriefKey 消除裸 issue-248.html 404
      const sliceKey = resolveSliceBriefKey(dir, {
        key: 'issue-248',
        rel: 'docs/specs/261128-issue248-s1-onboard-spec.md',
        data: { task_id: 's1-onboard' },
      })
      if (sliceKey !== 's1-onboard' || sliceKey === 'issue-248') {
        return `resolveSliceBriefKey 未映射为可读 key，实得：${sliceKey}`
      }

      // 2. 任意 4 列表格（含行数估算列）与无 frontmatter scope_files 自动补抽
      const specMd = [
        '## 系统变更全景',
        '| 模块 / 文件 | 现有/预估行数 | 变更性质 | 核心职责 |',
        '| --- | --- | --- | --- |',
        '| `src/db/store.mjs` | 120L / ~180L | 修改 | 增加只读缓存层 |',
        '',
        '## 五、冻结的验收标准',
        '- [ ] C1: `src/db/store.mjs` 缓存命中。',
      ].join('\n')
      const proj = extractPlanDocProjection({
        relevantDocs: [{ rel: 'docs/specs/261128-demo-spec.md', data: {}, text: specMd }],
        featureMap: makeSampleFeatureMap(),
      })
      if (!proj.scopeFiles.includes('src/db/store.mjs') || !proj.autoModifiedFeatureIds.includes('db-store')) {
        return `4 列变更表未自动抽取路径或未映射模块：${JSON.stringify(proj)}`
      }
      if (!proj.mergedFeatureChanges['db-store']?.note?.includes('增加只读缓存层')) {
        return `4 列变更表未提取「核心职责」摘要列：${JSON.stringify(proj.mergedFeatureChanges['db-store'])}`
      }

      // 3. 静态导入方向归一：importer(order-svc) imports imported(db-store) => db-store 改动必须波及 order-svc（非反向！）
      const fmNoDeps = {
        version: 2,
        repoName: 'no-deps-repo',
        domains: [{ id: 'core', name: 'Core' }],
        features: [
          { id: 'db-store', name: 'DB Store', domain: 'core', entrypoints: ['src/db/store.mjs'], modules: ['src/db/store.mjs'], dependsOn: [] },
          { id: 'order-svc', name: 'Order Svc', domain: 'core', entrypoints: ['src/services/order.mjs'], modules: ['src/services/order.mjs'], dependsOn: [] },
          { id: 'web-canvas', name: 'Web Canvas', domain: 'core', entrypoints: ['src/ui/canvas.mjs'], modules: ['src/ui/canvas.mjs'], dependsOn: [] },
        ],
      }
      const staticAnalysis = {
        nodes: [
          { id: 'src/db/store.mjs' },
          { id: 'src/services/order.mjs' },
          { id: 'src/ui/canvas.mjs' },
        ],
        edges: [
          { from: 'src/services/order.mjs', to: 'src/db/store.mjs', specifier: '../db/store.mjs', line: 1 },
          { from: 'src/ui/canvas.mjs', to: 'src/services/order.mjs', specifier: '../services/order.mjs', line: 1 },
        ],
      }
      const depAgg = buildFeatureDependencyEdges(fmNoDeps.features, staticAnalysis)
      const propEdge = depAgg.edges.find((e) => e.fromId === 'db-store' && e.toId === 'order-svc')
      if (!propEdge) {
        return `静态导入方向归一错误（应为 imported=db-store -> importer=order-svc）：${JSON.stringify(depAgg.edges)}`
      }
      const overlay = computeDiffOverlay(fmNoDeps, { modified: ['db-store'] }, { analysis: staticAnalysis })
      if (overlay.states.get('order-svc') !== 'impacted' || overlay.states.get('web-canvas') !== 'impacted') {
        return `缺少 dependsOn 时静态边反向 BFS 未推导出多跳 impacted：${JSON.stringify([...overlay.states.entries()])}`
      }
      // 反例：修改最下游 web-canvas 不得把上游 db-store 误标为 impacted
      const revOverlay = computeDiffOverlay(fmNoDeps, { modified: ['web-canvas'] }, { analysis: staticAnalysis })
      if (revOverlay.states.get('db-store') !== 'context' || revOverlay.states.get('order-svc') !== 'context') {
        return `静态导入方向反转！修改下游 web-canvas 错误波及了上游：${JSON.stringify([...revOverlay.states.entries()])}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[S3Visual-C4] 5 里程碑 [SHOW USER] 输出与 --remove-prototype 完整闭环（含非法 ID 拦截）', async () => {
    const dir = tmpProject({
      'package.json': '{"name":"s3-c4","version":"1.0.0"}\n',
      'proto-a.html': '<div>Proto A</div>\n',
      'src/app.mjs': 'export const ok = 1\n',
      'docs/feature-map.json': JSON.stringify(makeSampleFeatureMap(), null, 2) + '\n',
    })
    gitInit(dir)
    try {
      // 1. formatShowUserNotice 契约
      const notice = formatShowUserNotice({
        stage: 'verify',
        brief: { briefKey: 'demo', confirmedState: 'confirmed', htmlUri: 'file:///tmp/demo.html' },
      })
      if (!notice.text.includes('[SHOW USER]') || !notice.text.includes('file:///tmp/demo.html')) {
        return `formatShowUserNotice 输出不合规范：${JSON.stringify(notice)}`
      }

      // 2. verify-tools render 输出 [SHOW USER]
      const vtRes = await runAbsAsync(VERIFY_TOOLS, ['render', dir], { cwd: dir })
      if (vtRes.status !== 0 || !vtRes.stdout.includes('[SHOW USER]') || !vtRes.stdout.includes('file://')) {
        return `verify-tools render 未输出 [SHOW USER] 提醒块：${vtRes.stdout}\n${vtRes.stderr}`
      }

      // 3. --prototype -> --confirm -> --remove-prototype 闭环（含 stale 指纹推进与暂存文件清理）
      const addRes = await runAbsAsync(DOC_PLAN, [
        'brief', '--topic', 'proto-del', '--title', 'Proto Delete Demo',
        '--prototype', '方案A=proto-a.html', '--confirm', '--json',
      ], { cwd: dir })
      if (addRes.status !== 0) return `添加原型失败：${addRes.stderr || addRes.stdout}`
      const addJson = JSON.parse(addRes.stdout)
      const protoId = addJson.sidecar?.prototypes?.[0]?.id
      const stagedFile = addJson.sidecar?.prototypes?.[0]?.stagedFile
      if (!protoId || !stagedFile) return `原型未暂存：${JSON.stringify(addJson.sidecar?.prototypes)}`
      const stagedAbs = join(resolveBriefPaths(dir, 'proto-del').prototypesDir, stagedFile)
      if (!existsSync(stagedAbs)) return `原型暂存文件不存在：${stagedAbs}`

      const rmRes = await runAbsAsync(DOC_PLAN, [
        'brief', '--topic', 'proto-del', '--remove-prototype', protoId, '--json',
      ], { cwd: dir })
      if (rmRes.status !== 0) return `--remove-prototype 失败：${rmRes.stderr || rmRes.stdout}`
      const rmJson = JSON.parse(rmRes.stdout)
      if (rmJson.sidecar?.prototypes?.length !== 0 || existsSync(stagedAbs)) {
        return `--remove-prototype 未清理 sidecar 或暂存文件：${JSON.stringify(rmJson.sidecar?.prototypes)}`
      }
      if (rmJson.visualBrief?.confirmedState !== 'stale') {
        return `移除已确认简报原型后 confirmedState 应变为 stale，实得：${rmJson.visualBrief?.confirmedState}`
      }

      // 反向：非法 ID 必须报 PROTOTYPE_ID_NOT_FOUND
      const badRm = await runAbsAsync(DOC_PLAN, [
        'brief', '--topic', 'proto-del', '--remove-prototype', 'non-existent-proto', '--json',
      ], { cwd: dir })
      if (badRm.status === 0 || !(`${badRm.stdout}${badRm.stderr}`).includes('PROTOTYPE_ID_NOT_FOUND')) {
        return `移除不存在原型 ID 未报 PROTOTYPE_ID_NOT_FOUND：status=${badRm.status}, out=${badRm.stdout}, err=${badRm.stderr}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[S3Visual-C5] 两级通用 8 类角色分类、纯 CLI/纯库/空仓反例零空分类、单源 roleLegend 与按需 SVG symbol', async () => {
    // 1. 优先级 1：显式 feature.role 与自定义 role 保留
    const explicitRole = classifyFeatureRole({ id: 'x', role: 'physics', modules: ['src/ui/x.css'] }, {}, null)
    if (explicitRole.id !== 'physics' || explicitRole.label !== 'physics') {
      return `显式自定义 role 未保留：${JSON.stringify(explicitRole)}`
    }
    // 2. 优先级 2：8 类通用信号命中
    const rUi = classifyFeatureRole({ id: 'a', modules: ['src/ui/panel.mjs'] }, {}, null)
    const rData = classifyFeatureRole({ id: 'b', modules: ['src/db/store.sql'] }, {}, null)
    const rCli = classifyFeatureRole({ id: 'c', modules: ['bin/cli.mjs'] }, {}, null)
    const rGate = classifyFeatureRole({ id: 'd', modules: ['src/verify/gate.mjs'] }, {}, null)
    if (rUi.id !== 'ui' || rData.id !== 'data' || rCli.id !== 'cli' || rGate.id !== 'gate') {
      return `通用结构信号分类错误：${JSON.stringify([rUi, rData, rCli, rGate])}`
    }
    // 3. 反例：纯 CLI / 纯库 / 空仓的 roleLegend 绝不得包含 count===0 的空分类
    const cliOnlyModel = buildVisualModel({
      featureMap: {
        version: 2,
        repoName: 'pure-cli',
        features: [{ id: 'cli-main', title: 'CLI Main', modules: ['bin/tool.mjs'], entrypoints: ['bin/tool.mjs'] }],
      },
    })
    const cliLegend = cliOnlyModel.tree.roleLegend || []
    if (cliLegend.length !== 1 || cliLegend[0].id !== 'cli' || cliLegend.some((r) => !r.count || r.count <= 0)) {
      return `纯 CLI 仓 roleLegend 含有空分类或分类错误：${JSON.stringify(cliLegend)}`
    }
    const emptyLegend = buildRoleLegend([])
    if (emptyLegend.length !== 0) return `空仓 roleLegend 必须为空数组：${JSON.stringify(emptyLegend)}`

    // 4. HTML 输出：单源 tree.roleLegend + 节点仅存短键 role（无 roleLabel/roleIcon/rolePalette）+ 按需 <symbol>
    const html = renderVisualHtml({ visualModel: cliOnlyModel, featureMapSha256: 'a'.repeat(64) }).html
    const payload = parseVisualDataJson(html)
    const n0 = payload?.tree?.nodes?.[0]
    if (!n0?.role || n0.roleLabel || n0.roleIcon || n0.rolePalette) {
      return `节点 JSON 违反单源紧凑契约（应仅存短键 role）：${JSON.stringify(n0)}`
    }
    if (!html.includes('id="pf-ico-cli"') || html.includes('id="pf-ico-ui"') || html.includes('id="pf-ico-data"')) {
      return 'SVG defs 未按本图活跃角色按需输出 <symbol>（泄露了未出现的角色图标）'
    }
    if (!html.includes('pf-role-legend')) {
      return '画布缺少左下角交互式角色图例 .pf-role-legend'
    }
    return true
  }])

  cases.push(['[S3Visual-C7] 证据驱动边语义、>18 边提前短路退让、LABEL_OVERLAP_BOX 检出与 500 节点 / 1000 边 < 1000 ms', async () => {
    if (EDGE_LABEL_DENSE_THRESHOLD !== 18) return `EDGE_LABEL_DENSE_THRESHOLD 应为 18，实得 ${EDGE_LABEL_DENSE_THRESHOLD}`

    // 1a. 中等密度图 (24 边 <= 18*8) 贪心非重叠放置常驻边胶囊
    const medEdges = Array.from({ length: 24 }, (_, i) => ({
      id: `e-${i}`, fromId: `n-${i}`, toId: `n-${i + 1}`, label: `step ${i}`,
      points: [{ x: 100, y: 100 + i * 28 }, { x: 300, y: 100 + i * 28 }],
    }))
    const medRes = placeEdgeLabels(medEdges, [])
    const medPlaced = medEdges.filter((e) => e.labelBox && !e.labelDeferred)
    if (medRes.edgeLabelsDeferred || medPlaced.length === 0) {
      return `edges.length=24 应贪心放置非重叠常驻胶囊：${JSON.stringify({ deferred: medRes.edgeLabelsDeferred, placed: medPlaced.length })}`
    }

    // 1b. 超高密度图 (>18*8=144 边) 提前短路退让
    const denseEdges = Array.from({ length: 160 }, (_, i) => ({
      id: `d-${i}`, fromId: `n-${i}`, toId: `n-${i + 1}`, label: `step ${i}`,
      points: [{ x: 100, y: 100 + i * 20 }, { x: 300, y: 100 + i * 20 }],
    }))
    const denseRes = placeEdgeLabels(denseEdges, [])
    if (!denseRes.edgeLabelsDeferred) {
      return `edges.length=160 > 144 未触发提前短路退让：${JSON.stringify(denseRes)}`
    }

    // 2. LABEL_OVERLAP_BOX 门禁正反校验
    if (GEOMETRY_VIOLATION_CODES.LABEL_OVERLAP_BOX !== 'LABEL_OVERLAP_BOX') {
      return 'GEOMETRY_VIOLATION_CODES 缺少 LABEL_OVERLAP_BOX'
    }
    const badLabelGeo = verifyDiagramGeometry({
      id: 'architecture',
      kind: 'architecture',
      width: 600,
      height: 300,
      nodes: [
        { id: 'a', x: 20, y: 80, w: 140, h: 60, shortTitle: 'A' },
        { id: 'b', x: 220, y: 80, w: 140, h: 60, shortTitle: 'B' },
      ],
      edges: [
        {
          id: 'e1', fromId: 'a', toId: 'b',
          points: [{ x: 160, y: 110 }, { x: 220, y: 110 }],
          label: 'calls',
          labelBox: { x: 230, y: 95, w: 50, h: 20 }, // 故意压在节点 b 上
        },
      ],
    })
    if (badLabelGeo.ok || !badLabelGeo.violations.some((v) => v.code === 'LABEL_OVERLAP_BOX')) {
      return `未检出人工注入的 LABEL_OVERLAP_BOX：${JSON.stringify(badLabelGeo)}`
    }
    const badPairLabelGeo = verifyDiagramGeometry({
      id: 'architecture',
      kind: 'architecture',
      width: 600,
      height: 300,
      nodes: [
        { id: 'a', x: 20, y: 20, w: 120, h: 50, shortTitle: 'A' },
        { id: 'b', x: 400, y: 20, w: 120, h: 50, shortTitle: 'B' },
      ],
      edges: [
        { id: 'e1', fromId: 'a', toId: 'b', points: [{ x: 140, y: 45 }, { x: 400, y: 45 }], label: 'calls', labelBox: { x: 220, y: 120, w: 60, h: 18 } },
        { id: 'e2', fromId: 'b', toId: 'a', points: [{ x: 400, y: 55 }, { x: 140, y: 55 }], label: 'reads', labelBox: { x: 240, y: 126, w: 60, h: 18 } },
      ],
    })
    if (badPairLabelGeo.ok || !badPairLabelGeo.violations.some((v) => v.code === 'LABEL_OVERLAP_BOX')) {
      return `未检出人工注入的边胶囊互叠 LABEL_OVERLAP_BOX：${JSON.stringify(badPairLabelGeo)}`
    }

    // 3. 500 节点 / 1000 边大仓性能 < 1000 ms
    const bigFeatures = Array.from({ length: 500 }, (_, i) => ({
      id: `mod-${i}`,
      name: `Module ${i}`,
      domain: `dom-${i % 10}`,
      modules: [`src/d${i % 10}/m${i}.mjs`],
      dependsOn: i >= 2 ? [`mod-${i - 1}`, `mod-${i - 2}`] : (i === 1 ? ['mod-0'] : []),
    }))
    const bigDomains = Array.from({ length: 10 }, (_, i) => ({ id: `dom-${i}`, name: `Domain ${i}` }))
    const t0 = performance.now()
    const bigModel = buildVisualModel({ featureMap: { version: 2, repoName: 'mega-500', domains: bigDomains, features: bigFeatures } })
    const elapsed = performance.now() - t0
    if (elapsed >= 1000) {
      return `500 节点 / ~1000 边 buildVisualModel + verifyMultiDiagramGeometry 超出 1000 ms 预算：${Math.round(elapsed)} ms`
    }
    if (!bigModel.tree.edgeLabelsDeferred) {
      return '500 节点高密度图未启用 edgeLabelsDeferred 短路退让'
    }
    return true
  }])

  cases.push(['[S3Visual-C8] 目录树根名与长中文 briefTitle 彻底解耦、裁剪前移零绕过、CJK 文本适配与 waterfall labelW 分治校验', async () => {
    // 1. fitTextToBoxWidth 对 CJK 严格控宽
    const fitted = fitTextToBoxWidth('超长中文规划简报标题不应该撑爆目录树节点卡片宽度与右侧数字计数', 160, { fontSize: 12, padX: 20, rightReserve: 36 })
    if (displayWidth(fitted) * 7.5 > 112) {
      return `fitTextToBoxWidth CJK 截断结果仍偏宽：${fitted} (dw=${displayWidth(fitted)})`
    }

    // 2. TEXT_OVERFLOW_BOX 按图分治：waterfall 校验 labelW 豁免细甘特条 node.w=4，而超长标签必须报 TEXT_OVERFLOW_BOX
    if (GEOMETRY_VIOLATION_CODES.TEXT_OVERFLOW_BOX !== 'TEXT_OVERFLOW_BOX') {
      return 'GEOMETRY_VIOLATION_CODES 缺少 TEXT_OVERFLOW_BOX'
    }
    const wfOk = verifyDiagramGeometry({
      id: 'waterfall',
      kind: 'waterfall',
      width: 720,
      height: 220,
      nodes: [{ id: 'sp1', label: 'short', shortLabel: 'short', labelX: 32, labelW: 180, x: 228, y: 72, w: 4, h: 34 }],
      edges: [],
    })
    if (!wfOk.ok) return `waterfall 细甘特条 w=4 不应被 TEXT_OVERFLOW_BOX 误报：${JSON.stringify(wfOk.violations)}`

    const treeOverflow = verifyDiagramGeometry({
      id: 'tree',
      kind: 'tree',
      width: 480,
      height: 260,
      nodes: [{ id: 'root', label: '非常非常长的中文简报标题直接撑爆两百像素目录树根框并压住计数', shortLabel: '非常非常长的中文简报标题直接撑爆两百像素目录树根框并压住计数', fileCount: 366, x: 36, y: 36, w: 180, h: 40 }],
      edges: [],
    })
    if (treeOverflow.ok || !treeOverflow.violations.some((v) => v.code === 'TEXT_OVERFLOW_BOX')) {
      return `目录树超宽中文标题压住 366 计数未被 TEXT_OVERFLOW_BOX 检出：${JSON.stringify(treeOverflow)}`
    }

    // 3. Brief 模式下 Hero 展示长中文 briefTitle，但目录树根节点保持真实仓库目录名且无溢出
    const dir = tmpProject({
      'package.json': '{"name":"real-repo-name","version":"1.0.0"}\n',
      'src/ui/canvas.mjs': 'export const c = 1\n',
      'src/services/order.mjs': 'export const o = 1\n',
      'src/db/store.mjs': 'export const s = 1\n',
      'docs/feature-map.json': JSON.stringify(makeSampleFeatureMap(), null, 2) + '\n',
    })
    gitInit(dir)
    try {
      const longTitle = 'Living Visual Brief 单源全链路同步与多尺度 10 类图双通道视觉体系深度重构计划'
      const up = upsertVisualBrief(dir, {
        briefKey: 'title-sep',
        kind: 'task',
        taskId: 'title-sep',
        title: longTitle,
        affectedFeatures: ['order-svc'],
      })
      const briefHtml = readFileSync(up.htmlPath, 'utf8')
      const payload = parseVisualDataJson(briefHtml)
      const treeRoot = payload?.diagrams?.tree?.nodes?.[0]
      if (!treeRoot || treeRoot.t.includes('单源全链路同步')) {
        return `目录树根节点被长中文简报标题污染：${JSON.stringify(treeRoot)}`
      }
      if (!briefHtml.includes(`<h2 class="pf-h1">${longTitle}</h2>`)) {
        return '变更蓝图 Hero <h2> 未正确显示 model.briefTitle'
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[S3Visual-C9] Figma 级跨平台画布手势与 rAF 阻尼相机 4 项边界、蓝图整卡排除与体积红线（<= 90KB / <= 180KB）', async () => {
    const dir = tmpProject({
      'prisma/schema.prisma': 'model Account { id Int @id\n orders Order[] }\nmodel Order { id Int @id\n accountId Int\n account Account @relation(fields: [accountId], references: [id]) }\n',
      'src/ui/canvas.mjs': "import { order } from '../services/order.mjs'\nexport const draw = () => order()\n",
      'src/services/order.mjs': "import { store } from '../db/store.mjs'\nexport type OrderStatus = 'draft' | 'paid' | 'done'\nexport const ORDER_TRANSITIONS = { draft: ['paid'], paid: ['done'] }\nexport const order = () => store()\n",
      'src/db/store.mjs': 'export class BaseRepo {}\nexport class OrderRepo extends BaseRepo {}\nexport const store = () => 1\n',
      'src/verify/gate.mjs': 'export const check = () => true\n',
      '.github/workflows/ci.yml': 'name: CI\non: [push]\njobs:\n  lint:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo lint\n  test:\n    needs: lint\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo test\n',
      'docs/feature-map.json': JSON.stringify(makeSampleFeatureMap(), null, 2) + '\n',
    })
    gitInit(dir, { branch: 'main', message: 'chore: init' })
    try {
      const analysis = await analyzeRepoStatic(dir, { useCache: false })
      const evidence = await extractMultiDiagramEvidence(dir, {
        analysis,
        telemetrySpans: [
          { id: 's1', label: 'analyze', startMs: 0, durationMs: 12 },
          { id: 's2', label: 'render', startMs: 12, durationMs: 8 },
        ],
      })
      const fm = makeSampleFeatureMap()
      const model = buildVisualModel({ featureMap: fm, analysis, evidence })
      if (!model.geometryReport?.ok) {
        return `10 类图 geometryReport 未全绿：${JSON.stringify(model.geometryReport)}`
      }
      const rendered = renderVisualHtml({ visualModel: model, featureMapSha256: 'e'.repeat(64) })
      if (rendered.bytes > 90 * 1024) {
        return `4 功能全 10 图 HTML 突破 90 KB（92,160 B）红线：${rendered.bytes} bytes`
      }
      const js = extractInlineScripts(rendered.html).join('\n')
      for (const code of extractInlineScripts(rendered.html)) {
        try { new Script(code) } catch (err) { return `内联脚本语法错误：${err.message}` }
      }
      // 相机 4 项边界静态核验：deltaMode 归一、Math.exp 连续缩放、无旧 0.88/1.14 离散跳格、Space/button===1/blur 复位、prefers-reduced-motion
      if (js.includes('0.88:1.14') || js.includes('0.88 : 1.14')) {
        return '画布滚轮仍残留旧版 0.88 / 1.14 离散跳格缩放'
      }
      if (rendered.html.includes('feDropShadow')) {
        return 'HTML 仍残留高耗 SVG feDropShadow 高斯模糊滤镜（MF1）'
      }
      if (!rendered.html.includes('.pf-dialog-card.pf-cmdk-card{display:flex')) {
        return '缺少高优先级 .pf-dialog-card.pf-cmdk-card flex 滚动修复（#1208）'
      }
      if (!rendered.html.includes('.pf-canvas-shell.has-inspector .pf-hud-bottom')) {
        return '缺少 has-inspector 底部 Flex 容器避让规则（MF3/#1239）'
      }
      for (const token of ['deltaMode', 'Math.exp', 'prefers-reduced-motion', 'blur', 'wheelMode', 'pf-help-dialog', 'schedVb', 'rLg', 'svg-edge-pill', 'edgeRcByTab']) {
        if (!js.includes(token)) return `客户端脚本缺少关键锚点：${token}`
      }
      if (js.includes('TH[(TH.indexOf(thP)+1)%3]')) {
        return '主题按钮仍使用 3 态轮询导致首击无变化（#1207-1）'
      }
      // 常青 0 脏态
      const cleanArch = await renderArchitectureMapAsync(dir, { write: false })
      if (!cleanArch.ok || detectDirtyDiffOverlay(cleanArch.html).dirty) {
        return `常青 architecture-map 存在脏态：${JSON.stringify(detectDirtyDiffOverlay(cleanArch.html))}`
      }
      // Brief 模式下验证整卡点击排除交互子元素
      const briefModel = buildVisualModel({
        featureMap: fm,
        analysis,
        evidence,
        mode: 'visual-brief',
        diffOverlay: { modified: ['order-svc'] },
      })
      const briefHtml = renderVisualHtml({ visualModel: briefModel, featureMapSha256: 'e'.repeat(64), mode: 'visual-brief' }).html
      const briefJs = extractInlineScripts(briefHtml).join('\n')
      if (!briefJs.includes('[data-copy-path]') || !briefJs.includes('data-slice-id')) {
        return '蓝图整卡点击未实现或未排除交互子元素 [data-copy-path]'
      }
      // #1265/#1266/#1267 回归护栏：HTML 容器真 GPU translate3d+overflow:visible、护眼深色低眩光、图例双态 toggle、无常态 0.76 降透明
      if (!briefHtml.includes('.pf-studio-svg{overflow:visible}') || !briefHtml.includes('--pf-bg:#121821') || briefHtml.includes('opacity:.76')) {
        return 'CSS 缺少 overflow:visible / 低眩光深色板，或仍残留常态 opacity:.76 降透明规则（#1265/#1267）'
      }
      if (!briefJs.includes('translate3d(') || !briefJs.includes('b===undefined?e.classList.toggle(c)')) {
        return '客户端脚本缺少 HTML 容器 translate3d GPU 预览或双态 toggle 修复（#1265/#1266）'
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[S3Visual-C10] MF4 flow verify --json 与 doc-plan audit/note 单源同步 + 中等密度图贪心精选常驻边胶囊', async () => {
    // 1. 中等密度 25 边架构图贪心非重叠放置常驻边胶囊（不再 1 个都不显示）
    const medFeats = Array.from({ length: 12 }, (_, i) => ({
      id: `svc-${i}`,
      name: `Service ${i}`,
      domain: i < 6 ? 'dom-a' : 'dom-b',
      modules: [`src/${i < 6 ? 'a' : 'b'}/svc-${i}.mjs`],
      dependsOn: i >= 2 ? [`svc-${i - 1}`, `svc-${i - 2}`] : (i === 1 ? ['svc-0'] : []),
    }))
    const medFlows = [{
      id: 'f1',
      title: 'Main',
      steps: medFeats.map((f, idx) => ({ feature: f.id, actor: 'sys', action: `步骤${idx + 1}交接` })),
    }]
    const medModel = buildVisualModel({
      featureMap: { version: 2, repoName: 'med-25', domains: [{ id: 'dom-a', name: 'A' }, { id: 'dom-b', name: 'B' }], features: medFeats, flows: medFlows },
    })
    const placedPills = (medModel.tree.edges || []).filter((e) => e.labelBox && !e.labelDeferred)
    if (placedPills.length === 0 || !medModel.geometryReport?.ok) {
      return `中等密度图未放置非重叠常驻边胶囊或几何违例：placed=${placedPills.length}, ok=${medModel.geometryReport?.ok}`
    }

    // 2. doc-plan note + audit --json 单源刷新 visualBrief
    const dir = tmpProject({
      'package.json': '{"name":"s3-mf4","version":"1.0.0"}\n',
      'src/app.mjs': 'export const ok = 1\n',
      'docs/feature-map.json': JSON.stringify(makeSampleFeatureMap(), null, 2) + '\n',
    })
    gitInit(dir, { branch: 'main', message: 'chore: init' })
    try {
      const note1 = await runAbsAsync(DOC_PLAN, ['note', '--topic', 'mf4-topic', '--decision', '决策一', '--json'], { cwd: dir })
      const note2 = await runAbsAsync(DOC_PLAN, ['note', '--topic', 'mf4-topic', '--decision', '决策二', '--json'], { cwd: dir })
      if (note1.status !== 0 || note2.status !== 0) return `doc-plan note 失败：${note2.stderr}`
      const jNote2 = JSON.parse(note2.stdout || '{}')
      if (!jNote2.visualBrief?.htmlUri) return `doc-plan note 多轮未通过 syncVisualBrief 生成简报：${note2.stdout}`

      const initTodo = await runAbsAsync(DOC_PLAN, [
        'init', '--kind', 'todo', '--slug', 'mf4-audit', '--title', 'MF4 Audit',
        '--agent', 'planner-mf4',
        '--scope', 'src/app.mjs', '--criteria', '运行 node src/app.mjs 退出码 0',
        '--in-place', '--json',
      ], { cwd: dir })
      if (initTodo.status !== 0) return `init todo 失败：${initTodo.stderr}`
      const todoRel = JSON.parse(initTodo.stdout || '{}').file
      const todoAbs = join(dir, todoRel)
      const cleanedTodo = readFileSync(todoAbs, 'utf8')
        .replace(/<!-- section: (?:risk|rollback|coordination|breakpoint) optional -->[\s\S]*?<!-- \/section -->\s*/g, '')
        .replace(/<[^>]+>/g, '确认项')
      writeFileSync(todoAbs, cleanedTodo, 'utf8')
      const aud = await runAbsAsync(DOC_PLAN, ['audit', '--file', todoRel, '--json'], { cwd: dir })
      if (aud.status !== 0) return `audit todo 失败：${aud.stdout || aud.stderr}`
      const jAud = JSON.parse(aud.stdout || '{}')
      if (!jAud.visualBrief?.htmlUri) return `doc-plan audit --json 未透出单源 visualBrief：${aud.stdout}`

      // 3. #1241 自动推导 added/removed 四态、人话变更说明（绝不退化裸文件列表）与生命周期时态同步
      const proj1241 = extractPlanDocProjection({
        relevantDocs: [{
          rel: 'docs/specs/261129-auto-state-spec.md',
          data: { scope_files: ['src/new/added.mjs (new)', 'src/old/legacy.mjs (removed)', 'src/flow/run.mjs'] },
          text: [
            '# Auto State Spec',
            '## 背景',
            '- **要改什么**：统一单源同步通道并清除旧路径。',
            '## 验收标准',
            '- [ ] C1: 升级 `dev-flow` 工作流主入口，支持人话变更说明自动提取',
          ].join('\n'),
        }],
        featureMap: {
          version: 2,
          features: [
            { id: 'new-mod', title: '新增模块', modules: ['src/new/added.mjs'], dependsOn: [] },
            { id: 'old-mod', title: '废弃模块', modules: ['src/old/legacy.mjs'], dependsOn: [] },
            { id: 'dev-flow', title: '研发工作流', modules: ['src/flow/run.mjs'], dependsOn: ['new-mod'] },
            { id: 'down-ui', title: '下游视图', modules: ['src/ui/app.mjs'], dependsOn: ['dev-flow'] },
          ],
        },
        prDiff: { hunks: { files: [{ file: 'src/flow/run.mjs', addedCount: 12, removedCount: 3 }] } },
      })
      if (proj1241.mergedFeatureChanges['new-mod']?.state !== 'added' || proj1241.mergedFeatureChanges['old-mod']?.state !== 'removed') {
        return `全新增/全移除模块未自动推导 added/removed 四态：${JSON.stringify(proj1241.mergedFeatureChanges)}`
      }
      const flowNote = proj1241.mergedFeatureChanges['dev-flow']?.note || ''
      if (!flowNote || /^涉及 \d+ 个变更文件/.test(flowNote)) {
        return `模块改动说明退化为裸文件名列表：${flowNote}`
      }
      const fm1241 = {
        version: 2,
        repoName: 'tense-demo',
        domains: [{ id: 'core', name: 'Core' }],
        features: [
          { id: 'dev-flow', title: '研发工作流', domain: 'core', modules: ['src/flow/run.mjs'], dependsOn: [] },
          { id: 'down-ui', title: '下游视图', domain: 'core', modules: ['src/ui/app.mjs'], dependsOn: ['dev-flow'] },
        ],
      }
      const planModel = buildVisualModel({
        featureMap: fm1241,
        mode: 'visual-brief',
        diffOverlay: { featureChanges: { 'dev-flow': { state: 'modified', note: '单源 syncVisualBrief 与五里程碑提示' } } },
        briefSpec: { verdict: { status: '规划草稿', tone: 'warn', summary: '' } },
      })
      const verifiedModel = buildVisualModel({
        featureMap: fm1241, mode: 'visual-brief',
        diffOverlay: { featureChanges: { 'dev-flow': { state: 'modified', note: '单源 syncVisualBrief 与五里程碑提示' } } },
        briefSpec: { verdict: { status: '审查中', tone: 'pass', summary: '' } },
      })
      const planReason = planModel.tree.nodes.find((n) => n.id === 'down-ui')?.impactReasons?.[0] || ''
      const verifiedReason = verifiedModel.tree.nodes.find((n) => n.id === 'down-ui')?.impactReasons?.[0] || ''
      if (!planReason.includes('计划修改') || !planReason.includes('syncVisualBrief') || !verifiedReason.includes('已修改')) return `impactReasons 时态或人话异常：${planReason} / ${verifiedReason}`
      const brief1244 = renderVisualHtml({ visualModel: verifiedModel, mode: 'visual-brief', featureMapSha256: 'b'.repeat(64) }).html
      const domIdx = brief1244.indexOf('pf-bp-domain-row'), stateIdx = brief1244.indexOf('pf-bp-state-row')
      if (domIdx < 0 || stateIdx < 0 || domIdx > stateIdx || !brief1244.includes('pf-dom-tab') || !brief1244.includes('pf-state-chip')) return `蓝图筛选行顺序异常：${domIdx}/${stateIdx}`
      if (!brief1244.includes('本次新增说明') || !brief1244.includes('本次移除说明') || !brief1244.includes('受波及原因说明') || !brief1244.includes('本次修改与波及说明')) return 'Inspector 缺少四态动态标题'
      const archDir = tmpProject({
        'package.json': '{"name":"s3-archived-spec","version":"1.0.0"}\n',
        'src/plan.mjs': 'export const run = () => 1\n',
        'docs/feature-map.json': JSON.stringify({ version: 2, repoName: 's3-archived-spec', domains: [{ id: 'core', name: '核心域' }], features: [{ id: 'dev-plan', title: '规划内核', domain: 'core', modules: ['src/plan.mjs'], dependsOn: [] }] }) + '\n',
        'docs/archive/specs/261129-issue99-archived-demo-spec.md': ['---', 'managed_by: project-forge', 'kind: spec', 'task_id: archived-demo', 'status: implemented', 'scope_files:', '  - src/plan.mjs', '---', '# Archived Demo Spec', '## 目标', '- 保持归档后规划简报人话说明完整无损。', '## 架构决策', '- 归档回退仅精准匹配当前任务 SPEC 与 Todo。', '## 文件级变更清单', '| 文件 | 类型 | 说明 |', '| --- | --- | --- |', '| `src/plan.mjs` | 修改 | 升级单源同步与归档态人话说明提取 |', '## 验收标准', '- [x] C1: 归档后 dev-plan 抽屉仍显示人话说明'].join('\n'),
      })
      gitInit(archDir, { branch: 'main', message: 'chore: init' })
      try {
        const archBrief = upsertVisualBrief(archDir, { workRoot: archDir, briefKey: 'archived-demo', taskId: 'archived-demo', kind: 'task', title: 'Archived Demo' })
        const archHtml = readFileSync(archBrief.htmlPath, 'utf8')
        const wkSteps = parseVisualDataJson(archHtml)?.walkthrough || []
        if (!archHtml.includes('升级单源同步与归档态人话说明提取') || !archHtml.includes('保持归档后规划简报人话说明完整无损') || !archHtml.includes('归档回退仅精准匹配当前任务')) return '归档 SPEC 后 upsertVisualBrief 丢失人话改动说明/目标/决策'
        if (wkSteps.length < 3 || !wkSteps.some((s) => String(s.title || '').includes('规划内核'))) return `导览未串联变更模块（#1268）：steps=${wkSteps.length}`
        const longModel = buildVisualModel({ featureMap: { version: 2, repoName: 'long-title-demo', domains: [{ id: 'd1', name: '一个很长的中文业务域名称用于验证零截断多行折行' }], features: [{ id: 'very-long-feature-identifier-for-wrap', title: '超长中文模块标题验证自动多行折行零省略号截断', description: '这是一段很长的模块职责说明用于验证自动折行撑高卡片而不出现三点截断', domain: 'd1', modules: ['src/plan.mjs'], dependsOn: [] }] }, mode: 'architecture-map' })
        const longNode = longModel.tree.nodes[0]
        if (!longModel.geometryReport?.ok || longNode.h <= 114 || (longNode.titleLines || []).some((l) => l.includes('...')) || (longNode.summaryLines || []).some((l) => l.includes('...'))) return `#1269 零截断折行异常：h=${longNode.h} ok=${longModel.geometryReport?.ok}`
        const fullDiagJs = buildClientDiagramsScript(null, null, true)
        if (!fullDiagJs.includes('treeDiffInfo') || !fullDiagJs.includes('实体字段') || !fullDiagJs.includes('交互步骤') || !fullDiagJs.includes('提交信息') || !archHtml.includes('data-copy-label')) return '#1269 缺少单源 treeDiffInfo 或 10 类图详情段/哈希复制标签'
        if (!archHtml.includes('.pf-canvas-shell.has-inspector .pf-hud-top-left{top:10px')) return '#1283 768px 媒体查询缺少 .pf-canvas-shell.has-inspector 优先级对齐'
      } finally { rmTree(archDir) }
      return true
    } finally { rmTree(dir) }
  }])
}
