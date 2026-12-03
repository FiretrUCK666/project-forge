/**
 * fixtures-visual-geometry-scale.mjs —— VS-4 纯 Node 7 项确定性几何门禁、
 * 8 生态跨语言全 10 镜头激活、零 feature-map 小仓、500 节点大仓压测与 CLI `--verify-geometry` 双向夹具。
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { analyzeRepoStaticSync } from '../../kit/skills/lib/static-analyzer.mjs'
import {
  ALL_DIAGRAM_IDS,
  buildVisualViewModel,
  computeVisualLayouts,
  extractMultiDiagramEvidenceSync,
  renderVisualViewModelHtml,
} from '../../kit/skills/lib/visual/index.mjs'
import { FORBIDDEN_PLATFORM_RE } from '../lib/protocol.mjs'
import { gitCommitFast, gitInit, gitSync, rmTree, runAbsAsync, SKILL_ROOT, tmpProject } from './fixtures-helpers.mjs'

const VERIFY_TOOLS = 'kit/skills/dev-verify-tools/scripts/verify-tools.mjs'
const GEOMETRY_REL = 'kit/skills/lib/visual/geometry.mjs'

function makeSampleTelemetrySpans() {
  return [
    { id: 'sp-scan', label: 'Static Analyzer Scan', startMs: 0, durationMs: 42, depth: 0 },
    { id: 'sp-erd', label: 'ERD & Class Extractors', startMs: 42, durationMs: 36, depth: 1 },
    { id: 'sp-layout', label: 'Orthogonal Layout Pass', startMs: 78, durationMs: 54, depth: 1 },
    { id: 'sp-render', label: 'Spatial Studio HTML Render', startMs: 132, durationMs: 28, depth: 0 },
  ]
}

export function registerVisualGeometryScaleCases(cases) {
  cases.push(['[VS4-C1-Geometry] 纯 Node 7 项确定性几何门禁结构边界、零 CDP 与 7 类违例正反双向断言', async () => {
    const geoAbs = join(SKILL_ROOT, GEOMETRY_REL)
    if (!existsSync(geoAbs)) return `缺少纯 Node 几何校验模块：${GEOMETRY_REL}`
    const geoSrc = readFileSync(geoAbs, 'utf8')
    const lineCount = geoSrc.replace(/\r\n/g, '\n').split('\n').length
    if (lineCount >= 500) return `${GEOMETRY_REL} 行数超标：${lineCount}L >= 500L`
    if (/\b(?:cdp|puppeteer|playwright|chromium|chrome|devtools)\b/i.test(geoSrc)) {
      return `${GEOMETRY_REL} 违规引入浏览器/CDP 依赖字样`
    }
    const platHit = FORBIDDEN_PLATFORM_RE.exec(geoSrc)
    if (platHit) return `${GEOMETRY_REL} 触犯 checkPlatformLock 禁词：${platHit[0]}`
    if (/\bfunction\s+(?:displayWidth|measureTextPx)\s*\(/.test(geoSrc)) {
      return `${GEOMETRY_REL} 重复实现了 displayWidth 或 measureTextPx，必须单源复用`
    }

    const geoMod = await import('../../kit/skills/lib/visual/geometry.mjs')
    const idxMod = await import('../../kit/skills/lib/visual/index.mjs')
    const { GEOMETRY_VIOLATION_CODES, verifyDiagramGeometry, verifyVisualLayoutGeometry } = geoMod
    if (typeof verifyVisualLayoutGeometry !== 'function' || typeof verifyDiagramGeometry !== 'function') {
      return 'geometry.mjs 缺少 verifyVisualLayoutGeometry / verifyDiagramGeometry 导出'
    }
    if (typeof idxMod.verifyVisualLayoutGeometry !== 'function' || !idxMod.GEOMETRY_VIOLATION_CODES) {
      return 'visual/index.mjs 未重导出 verifyVisualLayoutGeometry / GEOMETRY_VIOLATION_CODES'
    }
    const expectedCodes = [
      'NODE_OVERLAP', 'OUT_OF_BOUNDS', 'EDGE_CROSSES_BOX', 'EMPTY_ACTIVE_DIAGRAM',
      'LABEL_OVERLAP_BOX', 'TEXT_OVERFLOW_BOX', 'TEXT_TRUNCATED',
    ]
    for (const c of expectedCodes) {
      if (GEOMETRY_VIOLATION_CODES[c] !== c) return `GEOMETRY_VIOLATION_CODES 缺少 ${c}`
    }

    // 正向：合法图 0 违例
    const cleanDiagram = {
      id: 'architecture',
      kind: 'architecture',
      active: true,
      width: 720,
      height: 360,
      domains: [{ id: 'core', title: '核心引擎', titleLines: ['核心引擎'], isContainer: true, x: 24, y: 24, w: 660, h: 280, headH: 36, featureCount: 2 }],
      nodes: [
        { id: 'n1', title: 'Auth Core', titleLines: ['Auth Core'], x: 48, y: 80, w: 220, h: 100 },
        { id: 'n2', title: 'Token Store', titleLines: ['Token Store'], x: 380, y: 80, w: 220, h: 100 },
      ],
      edges: [
        {
          id: 'n1->n2', fromId: 'n1', toId: 'n2', label: '签发令牌',
          points: [{ x: 268, y: 130 }, { x: 380, y: 130 }],
          labelBox: { x: 292, y: 100, w: 64, h: 18 },
          labelDeferred: false,
        },
      ],
      edgeLabelsDeferred: false,
    }
    const posRes = verifyVisualLayoutGeometry({ diagrams: { architecture: cleanDiagram } })
    if (!posRes.ok || posRes.diagramsChecked !== 1 || posRes.checkedDiagrams !== 1 || posRes.violations.length !== 0) {
      return `合法几何图被误报违例：${JSON.stringify(posRes)}`
    }

    // 反面 1：NODE_OVERLAP
    const overlapRes = verifyDiagramGeometry({
      id: 'arch-ov', kind: 'architecture', active: true, width: 600, height: 300,
      nodes: [
        { id: 'a', titleLines: ['Alpha'], x: 40, y: 40, w: 180, h: 80 },
        { id: 'b', titleLines: ['Beta'], x: 160, y: 70, w: 180, h: 80 },
      ],
      edges: [],
    })
    if (overlapRes.ok || !overlapRes.violations.some((v) => v.code === 'NODE_OVERLAP')) {
      return `未检出 NODE_OVERLAP：${JSON.stringify(overlapRes)}`
    }

    // 反面 2：OUT_OF_BOUNDS（节点越界 + 边锚点越界）
    const oobRes = verifyDiagramGeometry({
      id: 'arch-oob', kind: 'architecture', active: true, width: 400, height: 240,
      nodes: [{ id: 'a', titleLines: ['Alpha'], x: 280, y: 40, w: 180, h: 80 }],
      edges: [{ id: 'e1', fromId: 'a', toId: 'b', points: [{ x: 420, y: 80 }, { x: 450, y: 80 }] }],
    })
    if (oobRes.ok || oobRes.violations.filter((v) => v.code === 'OUT_OF_BOUNDS').length < 2) {
      return `未同时检出节点与边越界 OUT_OF_BOUNDS：${JSON.stringify(oobRes)}`
    }

    // 反面 3：EDGE_CROSSES_BOX
    const crossRes = verifyDiagramGeometry({
      id: 'arch-cross', kind: 'architecture', active: true, width: 800, height: 300,
      nodes: [
        { id: 'src', titleLines: ['Source'], x: 40, y: 80, w: 140, h: 80 },
        { id: 'mid', titleLines: ['Obstacle'], x: 280, y: 80, w: 140, h: 80 },
        { id: 'dst', titleLines: ['Target'], x: 520, y: 80, w: 140, h: 80 },
      ],
      edges: [{ id: 'src->dst', fromId: 'src', toId: 'dst', points: [{ x: 180, y: 120 }, { x: 520, y: 120 }] }],
    })
    if (crossRes.ok || !crossRes.violations.some((v) => v.code === 'EDGE_CROSSES_BOX' && v.boxId === 'mid')) {
      return `未检出 EDGE_CROSSES_BOX：${JSON.stringify(crossRes)}`
    }

    // 反面 4：EMPTY_ACTIVE_DIAGRAM
    const emptyRes = verifyDiagramGeometry({ id: 'workflow', kind: 'workflow', active: true, width: 640, height: 320, nodes: [], edges: [] })
    if (emptyRes.ok || !emptyRes.violations.some((v) => v.code === 'EMPTY_ACTIVE_DIAGRAM')) {
      return `未检出 EMPTY_ACTIVE_DIAGRAM：${JSON.stringify(emptyRes)}`
    }
    const inactiveEmpty = verifyDiagramGeometry({ id: 'erd', kind: 'erd', active: false, width: 420, height: 260, nodes: [], edges: [] })
    if (!inactiveEmpty.ok) return `非活跃空图被误报违例：${JSON.stringify(inactiveEmpty)}`

    // 反面 5：LABEL_OVERLAP_BOX（标签压盖节点 + 双标签互相压盖）
    const lblRes = verifyDiagramGeometry({
      id: 'arch-lbl', kind: 'architecture', active: true, width: 800, height: 360,
      nodes: [
        { id: 'n1', titleLines: ['N1'], x: 40, y: 60, w: 160, h: 80 },
        { id: 'n2', titleLines: ['N2'], x: 340, y: 60, w: 160, h: 80 },
      ],
      edges: [
        { id: 'e1', fromId: 'n1', toId: 'n2', label: '压节点', points: [{ x: 200, y: 100 }, { x: 340, y: 100 }], labelBox: { x: 160, y: 90, w: 80, h: 20 }, labelDeferred: false },
        { id: 'e2', fromId: 'n2', toId: 'n1', label: '互压A', points: [{ x: 340, y: 110 }, { x: 200, y: 110 }], labelBox: { x: 240, y: 200, w: 80, h: 20 }, labelDeferred: false },
        { id: 'e3', fromId: 'n1', toId: 'n2', label: '互压B', points: [{ x: 200, y: 120 }, { x: 340, y: 120 }], labelBox: { x: 260, y: 205, w: 80, h: 20 }, labelDeferred: false },
      ],
      edgeLabelsDeferred: false,
    })
    if (lblRes.ok || lblRes.violations.filter((v) => v.code === 'LABEL_OVERLAP_BOX').length < 2) {
      return `未同时检出标签压框与标签互压 LABEL_OVERLAP_BOX：${JSON.stringify(lblRes)}`
    }

    // 反面 6：TEXT_OVERFLOW_BOX（CJK 双宽 + 超长单行溢框）
    const overflowRes = verifyDiagramGeometry({
      id: 'arch-ovf', kind: 'architecture', active: true, width: 500, height: 260,
      nodes: [{ id: 'n1', titleLines: ['这是一段极其冗长的中文架构标题必然超出窄卡片内边距可用宽度'], x: 40, y: 40, w: 140, h: 80 }],
      edges: [],
    })
    if (overflowRes.ok || !overflowRes.violations.some((v) => v.code === 'TEXT_OVERFLOW_BOX')) {
      return `未检出 TEXT_OVERFLOW_BOX：${JSON.stringify(overflowRes)}`
    }

    // 反面 7：TEXT_TRUNCATED（无完整 tooltip 的截断必抓红；带完整非截断 tooltip 放行）
    const truncRes = verifyDiagramGeometry({
      id: 'arch-trunc', kind: 'architecture', active: true, width: 500, height: 260,
      nodes: [{ id: 'n1', titleLines: ['AuthGateway...'], x: 40, y: 40, w: 220, h: 80 }],
      edges: [],
    })
    if (truncRes.ok || !truncRes.violations.some((v) => v.code === 'TEXT_TRUNCATED')) {
      return `未检出 TEXT_TRUNCATED：${JSON.stringify(truncRes)}`
    }
    const truncWithTooltip = verifyDiagramGeometry({
      id: 'arch-trunc-ok', kind: 'architecture', active: true, width: 500, height: 260,
      nodes: [{ id: 'n1', titleLines: ['AuthGateway...'], tooltip: 'AuthGatewayFullService', x: 40, y: 40, w: 220, h: 80 }],
      edges: [],
    })
    if (!truncWithTooltip.ok) {
      return `附带完整 tooltip 的节点被误报 TEXT_TRUNCATED：${JSON.stringify(truncWithTooltip)}`
    }

    return true
  }])

  cases.push(['[VS4-C2-Polyglot] 8 生态跨语言真实样本全 10 镜头自动激活、HTML <320KB 且 7 项几何 0 违例', async () => {
    const { verifyVisualLayoutGeometry } = await import('../../kit/skills/lib/visual/geometry.mjs')
    const dir = tmpProject({
      'package.json': JSON.stringify({ name: 'polyglot-monorepo', private: true, workspaces: ['packages/*'] }, null, 2),
      'packages/api/src/entry.ts': [
        "import { authorizeRequest } from './auth-service.ts'",
        'export interface HttpHandler { handle(): void }',
        'export class BaseHandler {}',
        'export class ApiGateway extends BaseHandler implements HttpHandler {',
        '  handle() { return authorizeRequest("tok") }',
        '}',
      ].join('\n'),
      'packages/api/src/auth-service.ts': [
        "import { loadAccount } from './account-repo.ts'",
        'export type OrderStatus = "draft" | "approved" | "shipped" | "closed"',
        'export const ORDER_TRANSITIONS = {',
        '  draft: ["approved"],',
        '  approved: ["shipped", "draft"],',
        '  shipped: ["closed"],',
        '}',
        'export function authorizeRequest(token: string) { return loadAccount(token) }',
      ].join('\n'),
      'packages/api/src/account-repo.ts': [
        "import { recordAudit } from './audit-log.ts'",
        'export function loadAccount(id: string) { return recordAudit(id) }',
      ].join('\n'),
      'packages/api/src/audit-log.ts': 'export function recordAudit(id: string) { return { id, ok: true } }\n',
      'services/py_worker/worker.py': [
        'from enum import Enum',
        'class BaseWorker:',
        '    pass',
        'class BillingWorker(BaseWorker):',
        '    pass',
        'class WorkerPhase(Enum):',
        '    IDLE = "idle"',
        '    RUNNING = "running"',
        '    DONE = "done"',
        'WORKER_TRANSITIONS = {"IDLE": ["RUNNING"], "RUNNING": ["DONE", "IDLE"]}',
      ].join('\n'),
      'crates/engine/src/storage.rs': [
        'pub trait StoragePort {}',
        'pub struct DiskStore { pub path: String }',
        'impl StoragePort for DiskStore {}',
        'diesel::table! {',
        '  shipments (id) {',
        '    id -> Int4,',
        '    warehouse_id -> Int4,',
        '  }',
        '}',
        'diesel::table! {',
        '  warehouses (id) {',
        '    id -> Int4,',
        '  }',
        '}',
        'diesel::joinable!(shipments -> warehouses (warehouse_id));',
      ].join('\n'),
      'cmd/billing/models.go': [
        'package billing',
        'type BaseModel struct { ID uint }',
        'type Account struct {',
        '  BaseModel',
        '  Name string `gorm:"size:120"`',
        '}',
        'type Invoice struct {',
        '  ID uint `gorm:"primaryKey"`',
        '  AccountID uint `gorm:"index"`',
        '  Account Account `gorm:"foreignKey:AccountID;references:ID"`',
        '}',
      ].join('\n'),
      'jvm/src/main/java/OrderController.java': [
        'public interface Auditable {}',
        'public class BaseController {}',
        'public class OrderController extends BaseController implements Auditable {}',
      ].join('\n'),
      'db/schema.sql': [
        'CREATE TABLE organizations (id BIGINT PRIMARY KEY, title TEXT NOT NULL);',
        'CREATE TABLE members (id BIGINT PRIMARY KEY, org_id BIGINT REFERENCES organizations(id), email TEXT);',
      ].join('\n'),
      'prisma/schema.prisma': [
        'model Workspace {',
        '  id Int @id',
        '  name String',
        '  tokens ApiToken[]',
        '}',
        'model ApiToken {',
        '  id Int @id',
        '  workspaceId Int',
        '  workspace Workspace @relation(fields: [workspaceId], references: [id])',
        '}',
      ].join('\n'),
      '.github/workflows/ci.yml': [
        'name: Polyglot CI',
        'on: [push]',
        'jobs:',
        '  lint:',
        '    runs-on: ubuntu-latest',
        '    steps: [{ run: echo lint }]',
        '  test:',
        '    needs: lint',
        '    runs-on: ubuntu-latest',
        '    steps: [{ run: echo test }]',
        '  package:',
        '    needs: [lint, test]',
        '    runs-on: ubuntu-latest',
        '    steps: [{ run: echo package }]',
      ].join('\n'),
      '.gitlab-ci.yml': [
        'stages:',
        '  - prepare',
        '  - verify',
        'install_job:',
        '  stage: prepare',
        '  script: [echo install]',
        'verify_job:',
        '  stage: verify',
        '  needs: [install_job]',
        '  script: [echo verify]',
      ].join('\n'),
      'Dockerfile': [
        'FROM node:20-alpine AS builder',
        'RUN echo build',
        'FROM node:20-alpine AS runtime',
        'COPY --from=builder /app /app',
      ].join('\n'),
      'README.md': '# Polyglot Monorepo\n',
    })
    try {
      gitInit(dir, { branch: 'main', name: 'Tester', email: 'tester@example.dev', message: 'feat: initial polyglot workspace' })
      gitSync(dir, ['config', 'user.name', 'Tester'])
      gitSync(dir, ['config', 'user.email', 'tester@example.dev'])
      gitSync(dir, ['tag', 'v0.1.0'])
      writeFileSync(join(dir, 'README.md'), '# Polyglot Monorepo\n\nUpdated release notes.\n', 'utf8')
      gitCommitFast(dir, 'feat: add billing service', { files: ['README.md'], name: 'Tester', email: 'tester@example.dev' })
      gitSync(dir, ['tag', 'v0.2.0'])

      const analysis = analyzeRepoStaticSync(dir, { useCache: false })
      const spans = makeSampleTelemetrySpans()
      const evidence = extractMultiDiagramEvidenceSync(dir, { analysis, telemetrySpans: spans, useCache: false })
      const activeIds = new Set(Object.keys(evidence.diagrams || {}))
      const missing = ALL_DIAGRAM_IDS.filter((id) => !activeIds.has(id))
      if (missing.length > 0) {
        return `8 生态跨语言仓未全量激活 10 镜头，缺失：[${missing.join(', ')}]，skipped=${JSON.stringify(evidence.skippedTabs)}`
      }

      const vm = buildVisualViewModel({
        repoRoot: dir,
        mode: 'architecture',
        locale: 'zh-CN',
        repoName: 'polyglot-monorepo',
        analysis,
        evidence,
        telemetrySpans: spans,
      })
      const rendered = renderVisualViewModelHtml(vm)
      if (rendered.bytes >= 320 * 1024) {
        return `8 生态全 10 镜头 Studio HTML 超出 320KB 预算：${rendered.bytes} B`
      }
      const geo = verifyVisualLayoutGeometry(rendered.layouts)
      if (!geo.ok || geo.diagramsChecked < 10) {
        return `8 生态全 10 镜头几何校验存在违例或覆盖不足（checked=${geo.diagramsChecked}）：${JSON.stringify(geo.violations.slice(0, 8))}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[VS4-C2-ZeroManifest] 零 docs/feature-map.json 小仓零配置首屏非空、自动合成模块图与 blueprint 优先', async () => {
    const { verifyVisualLayoutGeometry } = await import('../../kit/skills/lib/visual/geometry.mjs')
    const dir = tmpProject({
      'package.json': JSON.stringify({ name: 'mini-zero-map', type: 'module' }, null, 2),
      'src/app.mjs': "import { verify } from './auth.mjs'\nexport function run(x) { return verify(x) }\n",
      'src/auth.mjs': "import { readUser } from './store.mjs'\nexport function verify(x) { return readUser(x) }\n",
      'src/store.mjs': "import { fmt } from './util.mjs'\nexport function readUser(x) { return fmt(x) }\n",
      'src/util.mjs': 'export function fmt(x) { return String(x || "") }\n',
    })
    try {
      gitInit(dir, { branch: 'main', name: 'Tester', email: 'tester@example.dev', message: 'feat: init mini repo' })
      if (existsSync(join(dir, 'docs', 'feature-map.json'))) return '测试前不应存在 docs/feature-map.json'

      // 1. CLI render --verify-geometry 在零 feature-map 小仓直接通过
      const cliRes = await runAbsAsync(VERIFY_TOOLS, ['render', '--dir', dir, '--verify-geometry', '--json'], { cwd: dir })
      if (cliRes.status !== 0) return `零 feature-map 小仓 render --verify-geometry 失败：${cliRes.stderr || cliRes.stdout}`
      const payload = JSON.parse(cliRes.stdout || '{}')
      if (!payload.ok || !payload.geometryCheck?.ok || payload.geometryCheck.violations.length !== 0) {
        return `零 feature-map 小仓 geometryCheck 异常：${JSON.stringify(payload.geometryCheck)}`
      }
      if (!payload.viewModel?.views?.dependencyGraph?.synthesized || (payload.viewModel.views.dependencyGraph.nodes?.length ?? 0) === 0) {
        return `零 feature-map 小仓未自动合成非空模块图：${JSON.stringify(payload.viewModel?.views?.dependencyGraph)}`
      }
      if (existsSync(join(dir, 'docs', 'architecture-map.html'))) {
        return 'render 不得在仓内写入 docs/architecture-map.html'
      }

      // 2. visual-brief 模式下 blueprint 优先且 0 几何违例
      const analysis = analyzeRepoStaticSync(dir, { useCache: false })
      const evidence = extractMultiDiagramEvidenceSync(dir, { analysis, useCache: false })
      const briefVm = buildVisualViewModel({
        repoRoot: dir,
        mode: 'visual-brief',
        locale: 'zh-CN',
        repoName: 'mini-zero-map',
        analysis,
        evidence,
        brief: { goals: ['零清单小仓首屏非空'], criteria: [{ id: 'C1', checked: false, text: 'C1: 零配置可读' }] },
      })
      if (briefVm.activeTabs[0]?.id !== 'blueprint') {
        return `visual-brief 模式下首标签非 blueprint：${JSON.stringify(briefVm.activeTabs)}`
      }
      const rendered = renderVisualViewModelHtml(briefVm)
      const geo = verifyVisualLayoutGeometry(rendered.layouts)
      if (!geo.ok) return `零清单 visual-brief 布局存在几何违例：${JSON.stringify(geo.violations)}`
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[VS4-C2-Scale500] 500 节点大仓压测：有界裁剪诚实标注、HTML <320KB、耗时有界且 7 项几何 0 违例', async () => {
    const { verifyVisualLayoutGeometry } = await import('../../kit/skills/lib/visual/geometry.mjs')
    const files = { 'package.json': JSON.stringify({ name: 'mega-500-scale', type: 'module' }) }
    const fmDomains = Array.from({ length: 25 }, (_, d) => ({ id: `dom-${String(d + 1).padStart(2, '0')}`, name: `业务域 ${d + 1}` }))
    const fmFeatures = []
    for (let i = 0; i < 500; i += 1) {
      const domIdx = i % 25
      const domId = fmDomains[domIdx].id
      const rel = `src/${domId}/mod_${String(i + 1).padStart(3, '0')}.mjs`
      const depIdx = i > 0 ? i - 1 : -1
      const depDom = depIdx >= 0 ? fmDomains[depIdx % 25].id : null
      const depRel = depIdx >= 0 ? `../${depDom}/mod_${String(depIdx + 1).padStart(3, '0')}.mjs` : null
      files[rel] = depRel
        ? `import { fn_${depIdx} } from '${depRel}'\nexport function fn_${i}(x) { return fn_${depIdx}(x) + 1 }\n`
        : `export function fn_${i}(x) { return Number(x || 0) + 1 }\n`
      fmFeatures.push({
        id: `feat-${String(i + 1).padStart(3, '0')}`,
        name: `模块 ${i + 1}`,
        domain: domId,
        description: `规模压测合成业务能力单元 #${i + 1}`,
        entrypoints: [rel],
        modules: [rel],
        dependsOn: depIdx >= 0 ? [`feat-${String(depIdx + 1).padStart(3, '0')}`] : [],
      })
    }
    const dir = tmpProject(files)
    try {
      const t0 = performance.now()
      const analysis = analyzeRepoStaticSync(dir, { useCache: false })
      const featureMap = { version: 2, repoName: 'mega-500-scale', domains: fmDomains, features: fmFeatures, flows: [] }
      const evidence = extractMultiDiagramEvidenceSync(dir, { analysis, featureMap, useCache: false })

      const archEv = evidence.diagrams?.architecture
      const treeEv = evidence.diagrams?.tree
      if (!archEv?.truncated || !(archEv.coverage > 0 && archEv.coverage < 1) || archEv.totalNodes !== 500) {
        return `500 节点大仓 architecture 未诚实标注 truncated/coverage：${JSON.stringify({ truncated: archEv?.truncated, coverage: archEv?.coverage, totalNodes: archEv?.totalNodes })}`
      }
      if (!treeEv?.truncated || !(treeEv.coverage > 0 && treeEv.coverage < 1)) {
        return `500 节点大仓 tree 未诚实标注 truncated/coverage：${JSON.stringify({ truncated: treeEv?.truncated, coverage: treeEv?.coverage })}`
      }

      // 直接传入完整 500 节点 featureMap，验证 ViewModel 自动消费有界裁剪并标注 truncated/coverage
      const vm = buildVisualViewModel({
        repoRoot: dir,
        mode: 'architecture',
        locale: 'zh-CN',
        repoName: 'mega-500-scale',
        featureMap,
        analysis,
        evidence,
      })
      if (!vm.views.dependencyGraph.truncated || vm.views.dependencyGraph.totalNodes !== 500 || !(vm.views.dependencyGraph.coverage > 0 && vm.views.dependencyGraph.coverage < 1)) {
        return `500 节点大仓 ViewModel dependencyGraph 未诚实标注 truncated/coverage：${JSON.stringify({ truncated: vm.views.dependencyGraph.truncated, totalNodes: vm.views.dependencyGraph.totalNodes, coverage: vm.views.dependencyGraph.coverage })}`
      }
      const rendered = renderVisualViewModelHtml(vm)
      const geo = verifyVisualLayoutGeometry(rendered.layouts)
      const elapsedMs = Math.round(performance.now() - t0)

      if (rendered.bytes >= 320 * 1024) {
        return `500 节点大仓渲染 HTML 超出 320KB 预算：${rendered.bytes} B`
      }
      if (!geo.ok) {
        return `500 节点大仓渲染存在几何违例（elapsed=${elapsedMs}ms）：${JSON.stringify(geo.violations.slice(0, 8))}`
      }
      if (elapsedMs > 15000) {
        return `500 节点大仓全链路耗时过长：${elapsedMs}ms > 15000ms`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }, 6000])

  cases.push(['[VS4-C1-CLI] 本仓真实 CLI verify-tools render --verify-geometry 0 违例、默认渲染不运行几何检查与帮助契约', async () => {
    const helpRes = await runAbsAsync(VERIFY_TOOLS, ['--help'], { cwd: SKILL_ROOT })
    if (helpRes.status !== 0 || !helpRes.stdout.includes('--verify-geometry')) {
      return `verify-tools --help 缺少 --verify-geometry 声明：\n${helpRes.stdout}`
    }
    const skillMd = readFileSync(join(SKILL_ROOT, 'kit', 'skills', 'dev-verify-tools', 'SKILL.md'), 'utf8')
    if (!skillMd.includes('--verify-geometry')) {
      return 'kit/skills/dev-verify-tools/SKILL.md 未登记 --verify-geometry'
    }

    // 默认 render --check 不运行 geometryCheck（0ms 生产渲染开销）
    const plainRes = await runAbsAsync(VERIFY_TOOLS, ['render', '--dir', SKILL_ROOT, '--check', '--json'], { cwd: SKILL_ROOT })
    if (plainRes.status !== 0) return `本仓默认 render --check 失败：${plainRes.stderr || plainRes.stdout}`
    const plainPayload = JSON.parse(plainRes.stdout || '{}')
    if (!plainPayload.ok || plainPayload.geometryCheck !== undefined) {
      return `未传 --verify-geometry 时不应运行 geometryCheck：${JSON.stringify(plainPayload.geometryCheck)}`
    }

    // 显式 --verify-geometry 在本仓全活跃镜头 0 违例通过
    const geoRes = await runAbsAsync(VERIFY_TOOLS, ['render', '--dir', SKILL_ROOT, '--check', '--verify-geometry', '--json'], { cwd: SKILL_ROOT })
    if (geoRes.status !== 0) return `本仓 render --verify-geometry 失败：${geoRes.stderr || geoRes.stdout}`
    const geoPayload = JSON.parse(geoRes.stdout || '{}')
    if (!geoPayload.ok || !geoPayload.geometryCheck?.ok || geoPayload.geometryCheck.violations.length !== 0 || geoPayload.geometryCheck.diagramsChecked < 3) {
      return `本仓 render --verify-geometry 结果异常：${JSON.stringify(geoPayload.geometryCheck)}`
    }

    // 超长路径 churn-hotspots 回归锁定（验证自动折行零溢框，不再受 360px 硬上限截断或溢入柱状条）
    const { layoutChurnHotspotsView, verifyDiagramGeometry } = await import('../../kit/skills/lib/visual/index.mjs')
    const longPathLayout = layoutChurnHotspotsView({
      totalFiles: 2,
      maxChurn: 12,
      items: [
        { path: 'packages/enterprise-billing/src/controllers/subscriptions/recurring-invoice-settlement-controller.ts', domain: 'billing', churn: 12, lineCount: 420, fanIn: 4, fanOut: 7, isCycleMember: false, score: 50 },
        { path: 'kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs', domain: 'dev-flow', churn: 8, lineCount: 260, fanIn: 2, fanOut: 5, isCycleMember: false, score: 30 },
      ],
    })
    const longPathGeo = verifyDiagramGeometry(longPathLayout)
    if (!longPathGeo.ok) {
      return `超长路径 churn-hotspots 布局存在几何违例：${JSON.stringify(longPathGeo.violations)}`
    }
    return true
  }])
}
