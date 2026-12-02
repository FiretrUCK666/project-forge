/**
 * fixtures-visual-ten-diagrams.mjs —— VS-2 十镜头跨语言三层证据门控提取器、
 * 机器真相 Diff、VisualViewModel v2、主干 12 项缺陷根治与 Brief 5 里程碑联动双向断言。
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { extractCiPipelineDags } from '../../kit/skills/lib/ci-manifest-parser.mjs'
import { critiqueTextFingerprint } from '../../kit/skills/lib/doc-frontmatter.mjs'
import { EXIT } from '../../kit/skills/lib/exit-codes.mjs'
import { evaluatePlanNextState } from '../../kit/skills/lib/plan-next.mjs'
import { resolveVisualCacheDir } from '../../kit/skills/lib/state-paths.mjs'
import { analyzeRepoStaticSync } from '../../kit/skills/lib/static-analyzer.mjs'
import { runLifecycleVisualBriefHook } from '../../kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs'
import { FORBIDDEN_PLATFORM_RE } from '../lib/protocol.mjs'
import { gitCommitFast, gitInit, gitSync, rmTree, runAbsAsync, SKILL_ROOT, tmpProject } from './fixtures-helpers.mjs'

const DOC_PLAN = 'kit/skills/dev-plan/scripts/doc-plan.mjs'
const VERIFY_TOOLS = 'kit/skills/dev-verify-tools/scripts/verify-tools.mjs'

function makeCleanSpec(slug, extraBody = '', extraFm = '') {
  return [
    '---',
    'kind: spec',
    `title: Spec ${slug}`,
    'status: draft',
    'tier: L3',
    'created: 2026-12-03',
    'updated: 2026-12-03',
    'issue: null',
    'pr: null',
    `branch: feat/${slug}`,
    'owner: planner-vs2',
    'planned_at: 0000000000000000000000000000000000000000',
    'approved: false',
    'implemented: false',
    'plan_critique: "pending"',
    `task_id: ${slug}`,
    ...(extraFm ? [extraFm] : []),
    '---',
    '',
    `# Spec ${slug}`,
    '',
    '## 一、背景与边界声明',
    '',
    '- **变更一句话**：落地安全认证引擎并补齐审计链路。',
    '- **要改什么**：更新 `src/auth.mjs` 并新增 `src/token.mjs`。',
    '- **本期不做**：不修改无关用户资料接口。',
    '- **复用既有模块**：`src/auth.mjs`。',
    '',
    '## 二、设计方案与契约变更',
    '',
    '- 已确认：采用双轨令牌校验策略以防重放攻击。',
    '',
    '```markdown',
    '- 已确认：围栏示例代码假决策，绝不进入决策卡',
    '- **要改什么**：围栏内假目标',
    '```',
    '',
    '- **要改什么**：无',
    '- 已确认：无',
    '',
    '## 三、备选方案与否决理由',
    '',
    '保持单源模块，否决复制工具函数。',
    '',
    '## 四、改动清单与影响面',
    '',
    '| 文件 | 变更性质 | 改什么 |',
    '| --- | --- | --- |',
    '| `src/auth.mjs` | 新增 | 故意在表格误标新增以验证 Git 机器真相 |',
    '| `src/token.mjs` | 修改 | 新增令牌签发器 |',
    '| `src/legacy.mjs` | 修改 | 已删除的旧模块 |',
    '',
    '## 五、冻结的验收标准',
    '',
    '<!-- criteria:start -->',
    '- [ ] C1: 认证引擎单元测试全绿',
    '<!-- criteria:end -->',
    '',
    '## 六、高风险点、门型与回滚路径',
    '',
    '- **门型与回滚路径**：`two-way`；直接 git revert 回滚。',
    '',
    '## 实现说明',
    '',
    '- 待实现后补充。',
    extraBody,
    '',
  ].join('\n')
}

export function registerVisualTenDiagramsCases(cases) {
  cases.push(['[VS2-C1-Base] resolveVisualCacheDir、平台中性 extractCiPipelineDags 与 visual/ 零违禁平台词', async () => {
    if (typeof resolveVisualCacheDir !== 'function') return 'state-paths.mjs 缺少 resolveVisualCacheDir 导出'
    if (typeof extractCiPipelineDags !== 'function') return 'ci-manifest-parser.mjs 缺少 extractCiPipelineDags 导出'

    const gitDirRepo = tmpProject({
      '.github/workflows/ci.yml': [
        'name: Main CI',
        'on: [push]',
        'jobs:',
        '  lint:',
        '    runs-on: ubuntu-latest',
        '    steps: [{ run: echo lint }]',
        '  test:',
        '    needs: lint',
        '    runs-on: ubuntu-latest',
        '    steps: [{ run: echo test }]',
        '  build:',
        '    needs: [lint, test]',
        '    runs-on: ubuntu-latest',
        '    steps: [{ run: echo build }]',
      ].join('\n'),
      '.gitlab-ci.yml': [
        'stages:',
        '  - prepare',
        '  - verify',
        '  - package',
        'install_deps:',
        '  stage: prepare',
        '  script: [echo install]',
        'unit_test:',
        '  stage: verify',
        '  needs: [install_deps]',
        '  script: [echo test]',
        'release_pkg:',
        '  stage: package',
        '  script: [echo pkg]',
      ].join('\n'),
    })
    const nonGitRepo = tmpProject({ 'README.md': '# plain dir\n' })
    try {
      gitInit(gitDirRepo)
      const gitCache = resolveVisualCacheDir(gitDirRepo)
      if (!gitCache.includes('visual-cache') || !gitCache.replace(/\\/g, '/').includes('/.git/')) {
        return `Git 仓 resolveVisualCacheDir 未落在仓外 .git 状态域：${gitCache}`
      }
      const nonGitCache = resolveVisualCacheDir(nonGitRepo, { isGit: false })
      if (!nonGitCache.replace(/\\/g, '/').endsWith('/.worktrees/.state/visual-cache')) {
        return `非 Git 仓 resolveVisualCacheDir 未降级至 .worktrees/.state/visual-cache：${nonGitCache}`
      }

      const ciDag = extractCiPipelineDags(gitDirRepo)
      if (!Array.isArray(ciDag.pipelines) || ciDag.pipelines.length < 2) {
        return `extractCiPipelineDags 未同时识别双平台 CI 流水线：${JSON.stringify(ciDag)}`
      }
      const ghPipe = ciDag.pipelines.find((p) => p.source === '.github/workflows/ci.yml')
      const multiPipe = ciDag.pipelines.find((p) => p.source === '.gitlab-ci.yml')
      if (!ghPipe || ghPipe.edges.length < 3) {
        return `GitHub Actions DAG 边缺失（期望 >=3）：${JSON.stringify(ghPipe)}`
      }
      if (!multiPipe || multiPipe.edges.length < 2) {
        return `多阶段 CI 清单 DAG 边缺失（期望 >=2，含 needs 与 stages 顺序边）：${JSON.stringify(multiPipe)}`
      }

      // 校验 visual/ 目录全文件严守 checkPlatformLock（零 FORBIDDEN_PLATFORM_RE 命中）
      const visualDir = join(SKILL_ROOT, 'kit', 'skills', 'lib', 'visual')
      for (const name of ['evidence-erd.mjs', 'evidence-code.mjs', 'evidence.mjs', 'semantics.mjs', 'brief-extract.mjs', 'viewmodel.mjs', 'brief-store.mjs', 'brief-controller.mjs', 'index.mjs']) {
        const abs = join(visualDir, name)
        if (!existsSync(abs)) return `缺少 VS-2 视觉模块：kit/skills/lib/visual/${name}`
        const txt = readFileSync(abs, 'utf8')
        const hit = FORBIDDEN_PLATFORM_RE.exec(txt)
        if (hit) return `kit/skills/lib/visual/${name} 触犯 checkPlatformLock 禁词：${hit[0]}`
      }
      return true
    } finally {
      rmTree(gitDirRepo)
      rmTree(nonGitRepo)
    }
  }])

  cases.push(['[VS2-C1-ERD-Class] 跨生态 ERD（含 Go GORM / Rust Diesel 与块扫描）+ 11 语言 Class（含多行 Rust impl / kind / 60 节点裁剪）', async () => {
    const { extractErdEvidence } = await import('../../kit/skills/lib/visual/evidence-erd.mjs')
    const { extractClassEvidence } = await import('../../kit/skills/lib/visual/evidence-code.mjs')

    const erdDir = tmpProject({
      'prisma/schema.prisma': 'model Tenant {\n  id Int @id\n  projects Project[]\n}\nmodel Project {\n  id Int @id\n  tenantId Int\n  tenant Tenant @relation(fields: [tenantId], references: [id])\n}\n',
      'db/schema.sql': [
        'CREATE TABLE invoices (',
        '  id BIGINT PRIMARY KEY,',
        '  amount NUMERIC(10, 2) NOT NULL,',
        '  customer_id BIGINT REFERENCES customers(id)',
        ');',
        'CREATE TABLE customers (id BIGINT PRIMARY KEY);',
      ].join('\n'),
      'go/models.go': [
        'package models',
        'type Account struct {',
        '  ID uint `gorm:"primaryKey"`',
        '  Name string `gorm:"size:120"`',
        '}',
        'type Payment struct {',
        '  ID uint `gorm:"primaryKey"`',
        '  AccountID uint `gorm:"index"`',
        '  Account Account `gorm:"foreignKey:AccountID;references:ID"`',
        '}',
      ].join('\n'),
      'rust/schema.rs': [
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
      'ts/entity.ts': [
        '@Entity("audit_logs")',
        'export class AuditLog {',
        '  @PrimaryGeneratedColumn() id: number;',
        '  @ManyToOne(() => Tenant) tenant: Tenant;',
        '  helper() { if (true) { return 1 } }',
        '}',
      ].join('\n'),
    })
    const soloErdDir = tmpProject({
      'db/solo.sql': 'CREATE TABLE orphan_only (id INT PRIMARY KEY, name TEXT);\n',
    })
    const classDir = tmpProject({
      'src/poly.rs': [
        'pub trait Storage<T> {}',
        'pub struct PgStore<T> { inner: T }',
        'impl<T: Clone>',
        '  Storage<T>',
        '  for PgStore<T>',
        'where',
        '  T: Send + Sync',
        '{',
        '}',
        'impl Debug for PgStore<String> {}',
      ].join('\n'),
      'src/dotnet.cs': 'public interface ICache {}\npublic class RedisCache : BaseCache, ICache {}\n',
      'src/app.php': 'interface Mailer {}\nclass SmtpMailer extends BaseMailer implements Mailer {}\n',
      'src/model.rb': 'module Auditable\nend\nclass BillingJob < BaseJob\n  include Auditable\nend\n',
      'src/native.cpp': 'class BaseBuffer {};\nclass RingBuffer : public BaseBuffer {};\n',
      'src/ios.swift': 'protocol Renderable {}\nstruct CardView : Renderable {}\n',
      'src/flutter.dart': 'class HomeWidget extends StatelessWidget implements Trackable {}\n',
    })
    const bigClassFiles = {}
    for (let i = 0; i < 72; i += 1) {
      bigClassFiles[`src/c${i}.ts`] = `export interface IBase${i % 5} {}\nexport class Service${i} extends CoreBase implements IBase${i % 5} {}\n`
    }
    const bigClassDir = tmpProject(bigClassFiles)

    try {
      const erdFiles = ['prisma/schema.prisma', 'db/schema.sql', 'go/models.go', 'rust/schema.rs', 'ts/entity.ts']
      const erdRes = extractErdEvidence(erdDir, erdFiles)
      if (!erdRes.active) return `多生态 ERD 未激活：${JSON.stringify(erdRes)}`
      const rels = erdRes.data.relations
      if (!rels.some((r) => r.from === 'Payment' && r.to === 'Account')) {
        return `Go GORM foreignKey 关系缺失：${JSON.stringify(rels)}`
      }
      if (!rels.some((r) => r.from === 'shipments' && r.to === 'warehouses')) {
        return `Rust Diesel joinable! 关系缺失：${JSON.stringify(rels)}`
      }
      if (!rels.some((r) => r.from === 'AuditLog' && r.to === 'Tenant')) {
        return `TypeORM 嵌套大括号块扫描失败：${JSON.stringify(rels)}`
      }
      const soloRes = extractErdEvidence(soloErdDir, ['db/solo.sql'])
      if (soloRes.active) return `反例失败：孤立实体无关系边不应激活 ERD：${JSON.stringify(soloRes)}`

      const classNodes = ['src/poly.rs', 'src/dotnet.cs', 'src/app.php', 'src/model.rb', 'src/native.cpp', 'src/ios.swift', 'src/flutter.dart'].map((id) => ({ id }))
      const clsRes = extractClassEvidence(classDir, classNodes)
      if (!clsRes.active) return `多语言 Class 未激活：${JSON.stringify(clsRes)}`
      const cEdges = clsRes.data.edges
      if (!cEdges.some((e) => e.from === 'PgStore' && e.to === 'Storage' && e.kind === 'implements')) {
        return `多行 Rust impl<T> Trait for Struct where 未识别：${JSON.stringify(cEdges)}`
      }
      if (cEdges.some((e) => e.to === 'Debug')) return `Rust 噪音 trait Debug 未被过滤：${JSON.stringify(cEdges)}`
      for (const [f, t] of [['RedisCache', 'ICache'], ['SmtpMailer', 'Mailer'], ['BillingJob', 'BaseJob'], ['RingBuffer', 'BaseBuffer'], ['CardView', 'Renderable'], ['HomeWidget', 'StatelessWidget']]) {
        if (!cEdges.some((e) => e.from === f && e.to === t)) {
          return `跨语言继承/实现边缺失 ${f} -> ${t}：${JSON.stringify(cEdges)}`
        }
      }
      const nodeKinds = new Map((clsRes.data.nodes ?? []).map((n) => [n.id, n.kind]))
      if (nodeKinds.get('Storage') !== 'trait' || nodeKinds.get('PgStore') !== 'struct' || nodeKinds.get('ICache') !== 'interface' || nodeKinds.get('RedisCache') !== 'class') {
        return `Class 节点 kind 标注缺失或错误：${JSON.stringify([...nodeKinds.entries()])}`
      }

      const bigRes = extractClassEvidence(bigClassDir, Object.keys(bigClassFiles).map((id) => ({ id })))
      if (!bigRes.active || !bigRes.data.truncated || (bigRes.data.nodes?.length ?? 0) > 60 || !(bigRes.data.coverage > 0 && bigRes.data.coverage < 1)) {
        return `Class > 60 节点未按度数裁剪或未标注 truncated/coverage：${JSON.stringify({ truncated: bigRes.data?.truncated, count: bigRes.data?.nodes?.length, coverage: bigRes.data?.coverage })}`
      }
      return true
    } finally {
      rmTree(erdDir)
      rmTree(soloErdDir)
      rmTree(classDir)
      rmTree(bigClassDir)
    }
  }])

  cases.push(['[VS2-C1-All10] 两遍跨文件分组 Lifecycle、多入口+符号 Sequence、分泳道 Dataflow、多根 DAG Workflow、BFS Tree、Timeline 缓存与 Waterfall', async () => {
    const { extractMultiDiagramEvidenceSync } = await import('../../kit/skills/lib/visual/evidence.mjs')

    const richFiles = {
      'src/states/order-status.ts': "export type OrderStatus = 'draft' | 'paid' | 'shipped'\n",
      'src/states/order-machine.ts': [
        "import type { OrderStatus } from './order-status.ts'",
        "export const ORDER_TRANSITIONS = { draft: ['paid'], paid: ['shipped'] }",
        'export const nextOrder = (s: OrderStatus) => ORDER_TRANSITIONS[s]',
      ].join('\n') + '\n',
      'src/states/job-phase.ts': [
        "export type JobPhase = 'queued' | 'running' | 'failed'",
        "export const JOB_TRANSITIONS = { queued: ['running'], running: ['failed'] }",
      ].join('\n') + '\n',
      'src/entry-a.mjs': "import { dispatchOrder } from './svc-a.mjs'\nexport const runA = () => dispatchOrder()\n",
      'src/svc-a.mjs': "import { persistRecord } from './repo-a.mjs'\nexport const dispatchOrder = () => persistRecord()\n",
      'src/repo-a.mjs': "import { emitAudit } from './sink-a.mjs'\nexport const persistRecord = () => emitAudit()\n",
      'src/sink-a.mjs': "import { dispatchOrder } from './svc-a.mjs'\nexport const emitAudit = () => Boolean(dispatchOrder)\n",
      'src/entry-b.mjs': "import { runBilling } from './svc-b.mjs'\nexport const runB = () => runBilling()\n",
      'src/svc-b.mjs': "import { chargeCard } from './repo-b.mjs'\nexport const runBilling = () => chargeCard()\n",
      'src/repo-b.mjs': "import { writeReceipt } from './sink-b.mjs'\nexport const chargeCard = () => writeReceipt()\n",
      'src/sink-b.mjs': 'export const writeReceipt = () => true\n',
      'Dockerfile': [
        'FROM node:20 AS builder',
        'RUN npm run build',
        'FROM node:20-slim AS runner',
        'COPY --from=builder /app/dist /app/dist',
      ].join('\n') + '\n',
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
      'CHANGELOG.md': '# Changelog\n\n## v0.2.0 (2026-02-01)\n- Added multi-lens\n\n## v0.1.0 (2026-01-01)\n- Initial release\n',
    }
    // 构造大目录树验证 BFS 权重裁剪 <= 120 且不丢失靠后顶层目录 z-tail/
    for (let d = 0; d < 25; d += 1) {
      const prefix = `dir-${String(d).padStart(2, '0')}`
      for (let f = 0; f < 6; f += 1) {
        richFiles[`${prefix}/f${f}.txt`] = `content ${d}-${f}\n`
      }
    }
    richFiles['z-tail/last.txt'] = 'tail file\n'

    const richDir = tmpProject(richFiles)
    const noImportDir = tmpProject({ 'scripts/a.sh': 'echo a\n', 'scripts/b.sh': 'echo b\n' })
    try {
      gitInit(richDir, { branch: 'main', message: 'feat: initial commit' })
      const analysis = analyzeRepoStaticSync(richDir, { useCache: false })
      const ev = extractMultiDiagramEvidenceSync(richDir, {
        analysis,
        telemetrySpans: [{ name: 'parse', startMs: 0, durationMs: 18 }, { id: 'layout', label: 'Layout', startMs: 18, durationMs: 9 }],
      })

      // 1. architecture: 无 feature-map 自动合成模块图
      if (!ev.diagrams.architecture || ev.diagrams.architecture.source !== 'synthesized-modules' || ev.diagrams.architecture.nodes.length === 0) {
        return `无 feature-map 时 architecture 未自动合成模块图：${JSON.stringify(ev.diagrams.architecture)}`
      }
      // 2. workflow: 多根真实调用流 DAG + 回边标注
      const wf = ev.diagrams.workflow
      if (!wf || wf.source !== 'multi-root-dag' || (wf.roots?.length ?? 0) < 2 || !wf.edges.some((e) => e.isBackEdge === true)) {
        return `workflow 未生成多根真实 DAG 或缺失显式回边标记：${JSON.stringify(wf)}`
      }
      // 反例：无导入边语言诚实隐藏 workflow
      const noImpAnalysis = analyzeRepoStaticSync(noImportDir, { useCache: false })
      const noImpEv = extractMultiDiagramEvidenceSync(noImportDir, { analysis: noImpAnalysis })
      if (noImpEv.diagrams.workflow) {
        return `反例失败：无导入边仓库不应伪造 workflow：${JSON.stringify(noImpEv.diagrams.workflow)}`
      }
      // 3. tree: 单层 BFS 权重裁剪 <= 120 节点且保留 z-tail/
      const countTreeNodes = (node) => 1 + (node.children ?? []).reduce((s, c) => s + countTreeNodes(c), 0)
      const treeTotal = countTreeNodes(ev.diagrams.tree.root)
      const topNames = (ev.diagrams.tree.root.children ?? []).map((c) => c.name)
      if (treeTotal > 120 || !topNames.includes('z-tail') || !ev.diagrams.tree.truncated) {
        return `tree BFS 权重裁剪异常：total=${treeTotal}, hasZTail=${topNames.includes('z-tail')}, truncated=${ev.diagrams.tree.truncated}`
      }
      // 4. sequence: 多入口链 + symbol-index 真实符号标注
      const seq = ev.diagrams.sequence
      if (!seq || (seq.chains?.length ?? 0) < 2 || !seq.steps.some((s) => Array.isArray(s.symbols) && s.symbols.length > 0)) {
        return `sequence 缺少多入口链或真实导出符号标注：${JSON.stringify(seq)}`
      }
      // 5. lifecycle: 两遍跨文件解析 + 按状态机分组不混叠
      const lc = ev.diagrams.lifecycle
      if (!lc || (lc.machines?.length ?? 0) < 2) {
        return `lifecycle 两遍跨文件或分组失败：${JSON.stringify(lc)}`
      }
      const orderM = lc.machines.find((m) => m.states.includes('draft') && m.states.includes('paid'))
      const jobM = lc.machines.find((m) => m.states.includes('queued') && m.states.includes('running'))
      if (!orderM || !jobM || orderM.transitions.length < 2 || orderM.states.includes('queued')) {
        return `lifecycle 跨文件状态机丢失或混叠：${JSON.stringify(lc.machines)}`
      }
      // 6. dataflow: 按流水线分泳道（CI + Dockerfile）
      const df = ev.diagrams.dataflow
      if (!df || (df.lanes?.length ?? 0) < 2) {
        return `dataflow 未按 CI 与 Dockerfile 分泳道：${JSON.stringify(df)}`
      }
      // 7. timeline: 单提交浅历史自动降级 CHANGELOG.md，且仓外缓存落盘
      if (!ev.diagrams.timeline || ev.diagrams.timeline.sourceMode !== 'changelog-fallback') {
        return `timeline 未在单提交仓库降级解析 CHANGELOG.md：${JSON.stringify(ev.diagrams.timeline)}`
      }
      if (!existsSync(join(resolveVisualCacheDir(richDir), 'evidence-cache-v2.json'))) {
        return '仓外视觉增量缓存未落盘到 resolveVisualCacheDir'
      }
      // 8. waterfall: 真实消费 telemetrySpans，不传时隐藏
      if (!ev.diagrams.waterfall || ev.diagrams.waterfall.spans.length !== 2) {
        return `waterfall 未消费 telemetrySpans：${JSON.stringify(ev.diagrams.waterfall)}`
      }
      const noWfEv = extractMultiDiagramEvidenceSync(richDir, { analysis })
      if (noWfEv.diagrams.waterfall) return '反例失败：未传 telemetrySpans 时不应激活 waterfall'
      return true
    } finally {
      rmTree(richDir)
      rmTree(noImportDir)
    }
  }])

  cases.push(['[VS2-C2-VM2-Truth] 机器真相 Diff、围栏免疫、"无"过滤、词边界匹配、boundDocsFingerprint 防假 stale、12 项缺陷全修与 5 里程碑联动', async () => {
    const {
      VISUAL_VIEWMODEL_SCHEMA_VERSION,
      buildVisualViewModel,
      computeBriefFingerprint,
      projectVisualBriefViewModel,
      readBriefSidecar,
      upsertVisualBrief,
    } = await import('../../kit/skills/lib/visual/index.mjs')

    if (VISUAL_VIEWMODEL_SCHEMA_VERSION !== 2) {
      return `VISUAL_VIEWMODEL_SCHEMA_VERSION 应为 2，实为 ${VISUAL_VIEWMODEL_SCHEMA_VERSION}`
    }

    const masterPrdBase = '---\nkind: prd\ntitle: Auth Suite\nstatus: active\napproved: true\ntask_id: auth-suite\nmulti_spec: true\nplan_critique: "pending"\n---\n# Auth Suite\n- 切片：`auth`、`oauth`\n'
    const masterPrdText = masterPrdBase.replace('plan_critique: "pending"', `plan_critique: "passed (reviewer=critic-v2, round=1, sha=${critiqueTextFingerprint(masterPrdBase)})"`)
    const dir = tmpProject({
      'package.json': '{"name":"vs2-truth-demo","version":"1.0.0"}\n',
      'AGENTS.md': '# Demo\n\n## Dev Profile\n\n```yaml\nquick-test: node -e "process.exit(0)"\nfull-test: node -e "process.exit(0)"\nsmoke-verify: none\nmerge-gate: node -e "process.exit(0)"\nhigh-risk: src/critical/\ndo-not-edit: docs/archive/\n```\n',
      'src/auth.mjs': 'export const verify = (t) => Boolean(t)\n',
      'src/legacy.mjs': 'export const old = 1\n',
      'src/api.mjs': "import { verify } from './auth.mjs'\nexport const api = (t) => verify(t)\n",
      'src/web.mjs': "import { api } from './api.mjs'\nexport const render = (t) => api(t)\n",
      'docs/feature-map.json': JSON.stringify({
        version: 2,
        domains: [
          { id: 'core', name: '核心域' },
          { id: 'edge', name: '接入层' },
        ],
        features: [
          { id: 'auth', name: '认证', domain: 'core', entrypoints: ['src/auth.mjs'], modules: ['src/auth.mjs'], dependsOn: [] },
          { id: 'api', name: '接口', domain: 'edge', entrypoints: ['src/api.mjs'], modules: ['src/api.mjs'], dependsOn: ['auth'] },
          { id: 'web', name: '界面', domain: 'edge', entrypoints: ['src/web.mjs'], modules: ['src/web.mjs'], dependsOn: ['api'] },
        ],
      }, null, 2),
      'docs/prd/261203-auth-suite-prd.md': masterPrdText,
      'docs/specs/261203-auth-spec.md': makeCleanSpec('auth', '', 'related_prd: ../prd/261203-auth-suite-prd.md\nscope_files: [src/auth.mjs, src/token.mjs, src/legacy.mjs]'),
      'docs/specs/261203-oauth-spec.md': makeCleanSpec('oauth', '- 已确认：OAuth 独立切片决策，绝不能混入 auth 切片', 'related_prd: ../prd/261203-auth-suite-prd.md\nscope_files: [src/api.mjs]'),
      'docs/specs/261203-author-spec.md': makeCleanSpec('author', '- 已确认：Author 独立切片决策，绝不能混入 auth 切片'),
    })
    const noFmDir = tmpProject({
      'src/a.mjs': "import { b } from './b.mjs'\nexport const a = () => b()\n",
      'src/b.mjs': 'export const b = () => 1\n',
    })
    try {
      gitInit(dir, { branch: 'main', message: 'feat: init truth repo' })
      // 制造真实 Git 工作区变更：改 src/auth.mjs（老文件，虽表格误写新增），增 src/token.mjs，删 src/legacy.mjs
      writeFileSync(join(dir, 'src/auth.mjs'), 'export const verify = (t) => Boolean(t && t.length > 2)\n', 'utf8')
      writeFileSync(join(dir, 'src/token.mjs'), 'export const issueToken = () => "tk"\n', 'utf8')
      rmSync(join(dir, 'src/legacy.mjs'), { force: true })

      const up = upsertVisualBrief(dir, {
        briefKey: 'auth',
        kind: 'task',
        taskId: 'auth',
        parentBriefKey: 'auth-suite',
        title: 'Auth Upgrade',
        confirm: true,
      })
      const vm = up.viewModel
      if (vm.schemaVersion !== 2) return `Brief ViewModel schemaVersion 异常：${vm.schemaVersion}`

      // 1. 机器真相 Diff：auth.mjs 必须为 modified（绝非表格猜的 added），token.mjs 为 added，legacy.mjs 为 removed
      const fdt = vm.views.blueprint.fileDiffTruth ?? {}
      if (fdt['src/auth.mjs'] !== 'modified' || fdt['src/token.mjs'] !== 'added' || fdt['src/legacy.mjs'] !== 'removed') {
        return `Git 机器真相 Diff 判定错误：${JSON.stringify(fdt)}`
      }
      // 2. 围栏免疫 + "无"过滤 + 词边界任务匹配（不混入 oauth/author）
      const allText = [...vm.views.blueprint.goals, ...vm.views.blueprint.decisions].join('\n')
      if (allText.includes('围栏示例代码假决策') || allText.includes('围栏内假目标')) {
        return `围栏免疫失效，代码块文本混入蓝图：${allText}`
      }
      if (vm.views.blueprint.goals.some((g) => g === '无') || vm.views.blueprint.decisions.some((d) => d === '无')) {
        return `单点负向过滤失效，仍出现"无"：${JSON.stringify({ goals: vm.views.blueprint.goals, decisions: vm.views.blueprint.decisions })}`
      }
      if (allText.includes('OAuth 独立切片决策') || allText.includes('Author 独立切片决策')) {
        return `词边界匹配失效，auth 误混入了 oauth/author 文档：${allText}`
      }
      // 3. domain.name 中文名、H0 -> H1 -> H2 传播链、siblingBriefLinks、首屏 blueprint 优先
      const coreDom = vm.views.dependencyGraph.domains.find((d) => d.id === 'core')
      if (!coreDom || coreDom.title !== '核心域') {
        return `domain.name 中文名未优先采用：${JSON.stringify(coreDom)}`
      }
      const webNode = vm.views.dependencyGraph.nodes.find((n) => n.id === 'web')
      const apiNode = vm.views.dependencyGraph.nodes.find((n) => n.id === 'api')
      if (apiNode?.impactHop !== 1 || webNode?.impactHop !== 2 || webNode?.diffState !== 'impacted') {
        return `H0->H1->H2 传播链缺失：api=${JSON.stringify(apiNode)}, web=${JSON.stringify(webNode)}`
      }
      if (!(vm.views.blueprint.nav?.siblingBriefLinks ?? []).some((s) => s.key === 'oauth')) {
        return `siblingBriefLinks 未列出兄弟切片 oauth：${JSON.stringify(vm.views.blueprint.nav)}`
      }
      if (vm.activeTabs[0]?.id !== 'blueprint') {
        return `visual-brief 模式首屏应优先 blueprint Tab：${JSON.stringify(vm.activeTabs)}`
      }

      // 4. 纯 architecture 模式不标「草稿」+ worktree 下用主仓名
      const archVm = buildVisualViewModel({
        repoRoot: join(dir, '.worktrees', 'impl-auth'),
        mainRoot: dir,
        mode: 'architecture',
        locale: 'zh-CN',
        featureMap: JSON.parse(readFileSync(join(dir, 'docs/feature-map.json'), 'utf8')),
      })
      if (archVm.verdict.status === '草稿' || archVm.verdict.state === 'draft') {
        return `纯 architecture 态不应误标草稿：${JSON.stringify(archVm.verdict)}`
      }
      if (archVm.repoName === 'impl-auth') {
        return `Worktree 下应使用主仓名而非目录名 impl-auth：${archVm.repoName}`
      }

      // 5. boundDocsFingerprint：仅改元数据不假 stale，改方案正文必真 stale
      const specAbs = join(dir, 'docs/specs/261203-auth-spec.md')
      const origSpec = readFileSync(specAbs, 'utf8')
      writeFileSync(specAbs, origSpec.replace('updated: 2026-12-03', 'updated: 2026-12-09').replace('issue: null', 'issue: 999'), 'utf8')
      const afterMeta = projectVisualBriefViewModel({ mainRoot: dir, workRoot: dir, sidecar: readBriefSidecar(dir, 'auth') })
      if (afterMeta.confirmedState !== 'confirmed') {
        return `仅改元数据误触发假 stale：${afterMeta.confirmedState}`
      }
      writeFileSync(specAbs, origSpec.replace('采用双轨令牌校验策略以防重放攻击。', '改为三轨硬件密钥校验并新增离线吊销表。'), 'utf8')
      const afterBody = projectVisualBriefViewModel({ mainRoot: dir, workRoot: dir, sidecar: readBriefSidecar(dir, 'auth') })
      if (afterBody.confirmedState !== 'stale') {
        return `修改 SPEC 实质正文后未触发 confirmed -> stale：${afterBody.confirmedState}`
      }
      if (computeBriefFingerprint(up.sidecar, { boundDocsFingerprint: 'aaa' }) === computeBriefFingerprint(up.sidecar, { boundDocsFingerprint: 'bbb' })) {
        return 'computeBriefFingerprint 未纳入 boundDocsFingerprint'
      }

      // 6. 无 feature-map.json 的 verify-tools render 自动合成模块图不失败
      gitInit(noFmDir)
      const noFmRender = await runAbsAsync(VERIFY_TOOLS, ['render', '--dir', noFmDir, '--json'], { cwd: noFmDir })
      if (noFmRender.status !== 0) return `无 feature-map.json 仓 verify-tools render 失败：${noFmRender.stderr || noFmRender.stdout}`
      const noFmJson = JSON.parse(noFmRender.stdout)
      if (!noFmJson.ok || noFmJson.schemaVersion !== 2 || !(noFmJson.viewModel?.views?.dependencyGraph?.nodes?.length > 0)) {
        return `无 feature-map.json 未降级合成模块图：${noFmRender.stdout}`
      }

      // 7. 5 里程碑 Brief 联动：plan-next 与 flow-lifecycle-hooks 纯 JSON 轻读透出 visualBrief，doc-plan approve 自动补渲并同步确认
      const pn = await evaluatePlanNextState({ repoRoot: dir, mainRoot: dir, taskId: 'auth', file: 'docs/specs/261203-auth-spec.md' })
      if (!pn.visualBrief || pn.visualBrief.briefKey !== 'auth') {
        return `plan-next 未轻读透出 visualBrief 摘要：${JSON.stringify(pn.visualBrief)}`
      }
      const hookRes = await runLifecycleVisualBriefHook({ stage: 'verify', mainRoot: dir, taskId: 'auth', ledger: { taskId: 'auth', briefKey: 'auth' } })
      if (!hookRes?.visualBrief || hookRes.visualBrief.briefKey !== 'auth' || !hookRes.showUserNotice?.uri) {
        return `flow-lifecycle-hooks 未透出仓外 visualBrief 与 showUserNotice：${JSON.stringify(hookRes)}`
      }

      // 8. doc-plan approve 自动补渲 Brief（退 4 带 Brief artifact）+ 二段人工确认后同步写 confirmedFingerprint
      writeFileSync(join(dir, 'src/legacy.mjs'), 'export const old = 1\n', 'utf8')
      writeFileSync(specAbs, origSpec.replace('- **要改什么**：无\n', '').replace('- 已确认：无\n', ''), 'utf8')
      const authMaster = await runAbsAsync(DOC_PLAN, ['authorize', '--auth-scope', 'doc', '--file', 'docs/prd/261203-auth-suite-prd.md', '--human-approved', '--reason', 'fixture approved master prd', '--json'], { cwd: dir })
      if (authMaster.status !== 0) return `master PRD authorize 失败：${authMaster.stderr} ${authMaster.stdout}`
      const cp = await runAbsAsync(DOC_PLAN, ['critique-pass', '--file', 'docs/specs/261203-auth-spec.md', '--reviewer', 'critic-v2', '--round', '1', '--json'], { cwd: dir })
      if (cp.status !== 0) return `critique-pass 失败：${cp.stderr} ${cp.stdout}`
      const app1 = await runAbsAsync(DOC_PLAN, ['approve', '--file', 'docs/specs/261203-auth-spec.md', '--json'], { cwd: dir })
      if (app1.status !== EXIT.HUMAN) return `首次 approve 应退 4：${app1.status} ${app1.stdout}`
      const p1 = JSON.parse(app1.stdout)
      if (!Array.isArray(p1.reviewArtifacts) || !p1.reviewArtifacts.some((a) => a.kind === 'visual-brief')) {
        return `approve 退 4 未附带 Living Visual Brief 链接：${app1.stdout}`
      }
      const app2 = await runAbsAsync(DOC_PLAN, [
        'approve', '--file', 'docs/specs/261203-auth-spec.md', '--human-approved',
        '--reason', '已审阅规格书与最新可视化简报，同意按 two-way 推进', '--json',
      ], { cwd: dir })
      if (app2.status !== 0) return `二段人类确认 approve 失败：${app2.status} ${app2.stderr} ${app2.stdout}`
      const scConfirmed = readBriefSidecar(dir, 'auth')
      if (!scConfirmed?.confirmedAt || !scConfirmed?.confirmedFingerprint) {
        return `approve 批准后未原子写入 Brief confirmedFingerprint：${JSON.stringify(scConfirmed)}`
      }
      return true
    } finally {
      rmTree(dir)
      rmTree(noFmDir)
    }
  }])
}
