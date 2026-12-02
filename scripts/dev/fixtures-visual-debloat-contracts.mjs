/**
 * fixtures-visual-debloat-contracts.mjs —— VisualViewModel v1 单向翻转、官僚正则清退、
 * worktree-deps 迁移、结构防腐门禁、git-fast === git-cli 与全仓 CommandSpec/错误码契约双向测试。
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { blockedExitOf, EXIT } from '../../kit/skills/lib/exit-codes.mjs'
import {
  listRefsFast,
  readGitConfigFast,
  readGitIndexPathsFast,
  readHeadFast,
  readLooseCommitLogFast,
  resolveCommonGitDir,
  resolveDefaultBranchFast,
  resolveGitDirFast,
  resolveRefShaFast,
} from '../../kit/skills/lib/git-fast.mjs'
import { extractLineCommentInfo } from '../../kit/skills/lib/static-gates-lexer.mjs'
import { analyzeRepoStaticSync } from '../../kit/skills/lib/static-analyzer.mjs'
import { projectVisualBriefViewModel } from '../../kit/skills/lib/visual-brief.mjs'
import { ENTRY_SPECS, HAND_ROLLED_SPECS } from './preflight-command-spec.mjs'
import { evaluateExitCodeParity, LEGACY_UNREGISTERED_BLOCKED_BASELINE } from './exit-code-parity.mjs'
import { gitCommitFast, gitInit, gitSync, rmTree, runAbsAsync, SKILL_ROOT, tmpProject } from './fixtures-helpers.mjs'
import {
  isDeclarativeDataTableExempt,
  scanImportFanout,
  scanPlumbingToPorcelain,
  scanPseudoSplitRatchet,
} from './preflight-kernel-parity.mjs'

function walkMjsFiles(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === '.git' || ent.name === 'node_modules' || ent.name === '.worktrees' || ent.name === '.agents') continue
    const full = join(dir, ent.name)
    if (ent.isDirectory()) walkMjsFiles(full, out)
    else if (ent.isFile() && ent.name.endsWith('.mjs')) out.push(full)
  }
  return out
}

export function registerVisualDebloatContractsCases(cases) {
  cases.push(['[VisualDebloat-C1] Visual 层压至 <=5 文件 / <=1800 行、取消入库 architecture-map.html 且核心路径零视觉导入', async () => {
    const libDir = join(SKILL_ROOT, 'kit', 'skills', 'lib')
    const visualFiles = readdirSync(libDir)
      .filter((n) => /^(?:visual-|static-evidence|architecture-map)/.test(n) && n.endsWith('.mjs'))
      .sort()
    let totalLines = 0
    for (const name of visualFiles) {
      totalLines += readFileSync(join(libDir, name), 'utf8').replace(/\r\n/g, '\n').split('\n').length
    }
    if (visualFiles.length > 5) return `Visual 层文件数超限：${visualFiles.length} > 5 (${visualFiles.join(', ')})`
    if (totalLines > 1800) return `Visual 层总行数超限：${totalLines} > 1800 (${visualFiles.join(', ')})`

    if (existsSync(join(SKILL_ROOT, 'docs', 'architecture-map.html'))) {
      return 'docs/architecture-map.html 仍存在仓库跟踪区，未彻底取消入库'
    }
    if (blockedExitOf('BLOCKED_ARCHITECTURE_MAP_DRIFT') !== null) {
      return 'exit-codes.mjs 仍保留 BLOCKED_ARCHITECTURE_MAP_DRIFT'
    }
    for (const rel of ['.gitattributes', 'templates/agents-project.md', 'references/survey.md']) {
      const txt = readFileSync(join(SKILL_ROOT, rel), 'utf8')
      if (txt.includes('architecture-map.html')) return `${rel} 仍残留 architecture-map.html 引用`
    }

    const coreNoVisualImportFiles = [
      'kit/skills/dev-edit/scripts/edit-gate.mjs',
      'kit/skills/dev-explore/scripts/doc-locate.mjs',
      'kit/skills/dev-explore/scripts/repo-map.mjs',
      'kit/skills/dev-flow/scripts/flow-cleanup.mjs',
      'kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs',
      'kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs',
      'kit/skills/dev-flow/scripts/flow-next.mjs',
      'kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs',
      'kit/skills/dev-plan/scripts/doc-plan-ops.mjs',
      'kit/skills/dev-plan/scripts/doc-plan.mjs',
      'kit/skills/lib/doc-plan-clarify.mjs',
      'kit/skills/lib/plan-next.mjs',
      'kit/skills/lib/handoff-package.mjs',
      'kit/skills/lib/gate-receipt.mjs',
      'kit/skills/lib/workflow-helpers.mjs',
      'kit/skills/lib/static-analyzer.mjs',
      'kit/skills/lib/static-gates.mjs',
      'kit/skills/lib/feature-map-graph.mjs',
      'kit/skills/dev-verify-tools/scripts/verify-tools.mjs',
      'kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs',
      'scripts/lib/survey-docs.mjs',
    ]
    const visualImportRe = /from\s+['"][^'"]*(?:visual-|static-evidence|architecture-map)/
    for (const rel of coreNoVisualImportFiles) {
      const txt = readFileSync(join(SKILL_ROOT, rel), 'utf8')
      if (visualImportRe.test(txt)) return `核心热路径文件仍导入 Visual/architecture-map：${rel}`
    }
    return true
  }])

  cases.push(['[VisualDebloat-C1b] VisualViewModel v1 2+1 视图、严格单调状态优先级（根治 P1-5）与离线 file:// 仓外渲染', async () => {
    const vmMod = await import('../../kit/skills/lib/visual-viewmodel.mjs')
    const htmlMod = await import('../../kit/skills/lib/visual-html.mjs')
    const { resolveBriefVerdictMeta, buildVisualViewModel } = vmMod
    const { renderVisualViewModelHtml } = htmlMod

    // P1-5 正反测试：严格单调优先级 merged/cleaned > in_review/submitted > implementing/finalized > approved > stale > confirmed > draft
    const mergedStale = resolveBriefVerdictMeta({
      relevantDocs: [{ kind: 'spec', status: 'implemented', data: { status: 'implemented', approved: true } }],
      ledger: { status: 'merged' },
      confirmedState: 'stale',
    })
    if (mergedStale.state !== 'merged' || mergedStale.status === '待重审') {
      return `P1-5 回归：已合并任务受 confirmedState=stale 污染：${JSON.stringify(mergedStale)}`
    }

    const finalizedTodoDone = resolveBriefVerdictMeta({
      relevantDocs: [
        { kind: 'spec', status: 'approved', data: { status: 'approved', approved: true } },
        { kind: 'todo', status: 'done', data: { status: 'done' } },
      ],
      ledger: { status: 'finalized' },
      confirmedState: 'stale',
    })
    if (finalizedTodoDone.state !== 'implementing') {
      return `P1-5 回归：finalize 写入的 Todo done 污染了未审状态：${JSON.stringify(finalizedTodoDone)}`
    }

    const onlyTodoDone = resolveBriefVerdictMeta({
      relevantDocs: [{ kind: 'todo', status: 'done', data: { status: 'done' } }],
      ledger: { status: 'submitted' },
      confirmedState: 'draft',
    })
    if (onlyTodoDone.state !== 'in_review') {
      return `P1-5 回归：submitted 状态被 Todo done 误判为已完成：${JSON.stringify(onlyTodoDone)}`
    }

    const approvedStale = resolveBriefVerdictMeta({
      relevantDocs: [{ kind: 'spec', status: 'approved', data: { status: 'approved', approved: true } }],
      ledger: null,
      confirmedState: 'stale',
    })
    if (approvedStale.state !== 'approved') {
      return `P1-5 回归：已批准规划被 stale 覆盖：${JSON.stringify(approvedStale)}`
    }

    const draftStale = resolveBriefVerdictMeta({
      relevantDocs: [{ kind: 'spec', status: 'draft', data: { status: 'draft', approved: false } }],
      ledger: null,
      confirmedState: 'stale',
    })
    if (draftStale.state !== 'stale') {
      return `P1-5 回归：未批准规划态未保留 stale：${JSON.stringify(draftStale)}`
    }

    const enVerdict = resolveBriefVerdictMeta({
      relevantDocs: [{ kind: 'spec', status: 'approved', data: { status: 'approved', approved: true } }],
      ledger: { status: 'in_review' },
      confirmedState: 'draft',
      locale: 'en',
    })
    if (enVerdict.state !== 'in_review' || !/review/i.test(enVerdict.status)) {
      return `locale=en 英文状态输出异常：${JSON.stringify(enVerdict)}`
    }

    // 真实 git 仓库 + 真实 analyzeRepoStaticSync() + verify-tools render E2E（验证 MF-1/MF-2/MF-3）
    const dir = tmpProject({
      'src/auth.mjs': 'export const verify = (t) => Boolean(t)\n',
      'src/api.mjs': "import { verify } from './auth.mjs'\nexport const handle = (t) => verify(t)\n",
      'docs/feature-map.json': JSON.stringify({
        version: 2,
        domains: [{ id: 'core', title: 'Core' }],
        features: [
          { id: 'auth', domain: 'core', title: 'Auth', entrypoints: ['src/auth.mjs'], modules: ['src/auth.mjs'], dependsOn: [] },
          { id: 'api', domain: 'core', title: 'API', entrypoints: ['src/api.mjs'], modules: ['src/api.mjs'], dependsOn: ['auth'] },
        ],
      }, null, 2),
    })
    try {
      gitInit(dir, { branch: 'main', name: 'Tester', email: 'tester@example.com', message: 'feat: init visual repo' })
      writeFileSync(join(dir, 'src', 'api.mjs'), "import { verify } from './auth.mjs'\nexport const handle = (t) => verify(t) && true\n", 'utf8')
      gitCommitFast(dir, 'fix: bump api churn', { files: ['src/api.mjs'], name: 'Tester', email: 'tester@example.com' })
      const realAnalysis = analyzeRepoStaticSync(dir, { useCache: false })
      const demoFeatureMap = JSON.parse(readFileSync(join(dir, 'docs', 'feature-map.json'), 'utf8'))
      const unsafeAndSafePrototypes = [
        { title: 'XSS Link', url: 'javascript:alert(1)' },
        { title: 'Data Link', url: 'data:text/html,<script>alert(1)</script>' },
        { title: 'VB Link', url: 'vbscript:msgbox(1)' },
        { title: 'XSS Img', kind: 'img', src: 'javascript:alert(2)' },
        { title: 'Valid HTTPS', url: 'https://example.com/mock' },
        { title: 'Valid Relative', url: './proto.html' },
      ]

      const viewModel = buildVisualViewModel({
        repoRoot: dir,
        mode: 'visual-brief',
        locale: 'zh-CN',
        title: 'Demo <script>alert(1)</script>',
        repoName: 'demo-repo',
        featureMap: demoFeatureMap,
        analysis: realAnalysis,
        diffOverlay: { modified: ['auth'], impacted: ['api'], addedNodes: [{ id: 'audit', domain: 'core', title: 'Audit' }] },
        brief: {
          goals: ['验证单向只读视图'],
          decisions: ['已定：取消入库 HTML'],
          criteria: [{ id: 'C1', checked: true, text: 'C1: 离线可读' }],
          prototypes: unsafeAndSafePrototypes,
        },
        verdict: mergedStale,
      })
      if (viewModel.schemaVersion !== 1) return `VisualViewModel schemaVersion 异常：${viewModel.schemaVersion}`
      if (!viewModel.views?.dependencyGraph || !viewModel.views?.blueprint || !viewModel.views?.churnHotspots) {
        return `VisualViewModel 缺少 2+1 视图：${Object.keys(viewModel.views ?? {}).join(',')}`
      }
      if (viewModel.views.churnHotspots.totalFiles < 2 || viewModel.views.churnHotspots.maxChurn < 2) {
        return `MF-1 回归：真实 analyzeRepoStaticSync 产物未映射到 churnHotspots：${JSON.stringify(viewModel.views.churnHotspots)}`
      }
      if (!viewModel.activeTabs.some((t) => t.id === 'churn-hotspots')) {
        return `MF-1 回归：activeTabs 缺少 churn-hotspots：${JSON.stringify(viewModel.activeTabs)}`
      }

      const rendered = renderVisualViewModelHtml(viewModel)
      if (rendered.bytes > 180 * 1024) return `Visual HTML 超 180KB 预算：${rendered.bytes}`
      if (rendered.html.includes('<script>alert(1)</script>')) return 'Visual HTML 存在未转义 XSS'
      if (/<(?:script|link)\b[^>]+https?:\/\//i.test(rendered.html)) return 'Visual HTML 含外部联网脚本/样式依赖'
      if (!rendered.html.includes('<svg') || !rendered.html.includes('pf-viewmodel')) {
        return 'Visual HTML 缺少内联 SVG 或 pf-viewmodel JSON 数据块'
      }
      if (/<h3[^>]*>\s*<\/h3>/i.test(rendered.html) || !rendered.html.includes('<h3>变更模块</h3>')) {
        return 'MF-2 回归：zh-CN 渲染含空 <h3></h3> 或缺少「变更模块」标题'
      }
      if (/(?:href|src)="\s*(?:javascript|data|vbscript):/i.test(rendered.html) || /href="javascript:/i.test(rendered.html)) {
        return 'MF-3 回归：渲染 HTML 放行了非法协议 href/src'
      }
      if (!rendered.html.includes('href="https://example.com/mock"') || !rendered.html.includes('href="./proto.html"')) {
        return 'MF-3 回归：合法 https: 或相对 ./ 原型链接未正常渲染'
      }

      const viewModelEn = buildVisualViewModel({
        repoRoot: dir,
        mode: 'visual-brief',
        locale: 'en',
        title: 'Demo EN',
        repoName: 'demo-repo',
        featureMap: demoFeatureMap,
        analysis: realAnalysis,
        diffOverlay: { modified: ['auth'] },
        brief: { goals: ['Verify English blueprint title'] },
        verdict: enVerdict,
      })
      const renderedEn = renderVisualViewModelHtml(viewModelEn)
      if (/<h3[^>]*>\s*<\/h3>/i.test(renderedEn.html) || !renderedEn.html.includes('<h3>Changed Modules</h3>')) {
        return 'MF-2 回归：en 渲染含空 <h3></h3> 或缺少 Changed Modules 标题'
      }

      // verify-tools render 仓外落盘、不写入 docs/architecture-map.html，且实测 churnHotspots > 0
      const res = await runAbsAsync('kit/skills/dev-verify-tools/scripts/verify-tools.mjs', ['render', '--dir', dir, '--json'])
      if (res.status !== 0) return `verify-tools render 失败：${res.stderr || res.stdout}`
      if (existsSync(join(dir, 'docs', 'architecture-map.html'))) {
        return 'verify-tools render 仍在仓库内写入 docs/architecture-map.html'
      }
      const parsed = JSON.parse(res.stdout)
      if (!parsed.ok || !parsed.outPath || !existsSync(parsed.outPath)) {
        return `verify-tools render 未落盘仓外 HTML：${res.stdout}`
      }
      if (!Array.isArray(parsed.activeTabs) || !parsed.activeTabs.some((t) => t.id === 'churn-hotspots')) {
        return `MF-1 回归：verify-tools render 输出 activeTabs 缺少 churn-hotspots：${res.stdout}`
      }
      const outHtml = readFileSync(parsed.outPath, 'utf8')
      const vmMatch = outHtml.match(/<script[^>]*id="pf-viewmodel"[^>]*>([\s\S]*?)<\/script>/)
      const embeddedVm = vmMatch ? JSON.parse(vmMatch[1].replace(/\\u003c/g, '<')) : null
      if (!embeddedVm || (embeddedVm.views?.churnHotspots?.totalFiles ?? 0) < 2 || (embeddedVm.views?.churnHotspots?.maxChurn ?? 0) < 2) {
        return `MF-1 回归：verify-tools render 落盘 HTML 内嵌 churnHotspots 异常：${JSON.stringify(embeddedVm?.views?.churnHotspots)}`
      }
    } finally {
      rmTree(dir)
    }

    // SF-1：projectVisualBriefViewModel 按 masterPrdRel 精准过滤 childSlices 并计算真实拓扑波次
    const briefDir = tmpProject({
      'docs/prd/261201-prd-a-prd.md': '---\nkind: prd\ntitle: PRD A\nstatus: active\nmulti_spec: true\n---\n# PRD A\n\n- [ ] C1: Base\n- [ ] C2: Next\n',
      'docs/prd/261201-prd-b-prd.md': '---\nkind: prd\ntitle: PRD B\nstatus: active\nmulti_spec: true\n---\n# PRD B\n\n- [ ] C1: Other\n',
      'docs/specs/261201-slice-1-spec.md': '---\nkind: spec\ntitle: Slice 1\nstatus: approved\napproved: true\ntask_id: slice-1\nrelated_prd: ../prd/261201-prd-a-prd.md\ndepends_on: []\n---\n# Slice 1\nC1\n',
      'docs/todo/261201-slice-1-todo.md': '---\nkind: todo\ntitle: Slice 1 Todo\nstatus: active\ntask_id: slice-1\nrelated_prd: ../prd/261201-prd-a-prd.md\ndepends_on: []\n---\n# Slice 1 Todo\n',
      'docs/specs/261201-slice-2-spec.md': '---\nkind: spec\ntitle: Slice 2\nstatus: draft\ntask_id: slice-2\nrelated_prd: ../prd/261201-prd-a-prd.md\ndepends_on:\n  - slice-1\n---\n# Slice 2\nC2\n',
      'docs/specs/261201-slice-other-spec.md': '---\nkind: spec\ntitle: Slice Other\nstatus: draft\ntask_id: slice-other\nrelated_prd: ../prd/261201-prd-b-prd.md\ndepends_on: []\n---\n# Slice Other\nC1\n',
    })
    try {
      gitInit(briefDir, { branch: 'main', name: 'Tester', email: 'tester@example.com', message: 'docs: add slices' })
      const proj = projectVisualBriefViewModel({
        mainRoot: briefDir,
        workRoot: briefDir,
        sidecar: {
          briefKey: 'master-prd-a',
          kind: 'master-prd',
          title: 'PRD A',
          masterPrdRel: 'docs/prd/261201-prd-a-prd.md',
        },
        analysis: { nodes: [], coupling: {}, churn: {}, cycles: [] },
      })
      const slices = proj.liveProjection.childSlices
      const byKey = Object.fromEntries(slices.map((s) => [s.key, s]))
      if (slices.length !== 2 || !byKey['slice-1'] || !byKey['slice-2'] || byKey['slice-other']) {
        return `SF-1 回归：childSlices 未按 masterPrdRel 精准过滤/去重：${JSON.stringify(slices)}`
      }
      if (byKey['slice-1'].wave !== 1 || byKey['slice-2'].wave !== 2) {
        return `SF-1 回归：childSlices 未按 depends_on 计算真实波次：${JSON.stringify(slices)}`
      }
    } finally {
      rmTree(briefDir)
    }
    return true
  }])

  cases.push(['[VisualDebloat-C2] 清退 5 类官僚正则、整删僵尸文件、迁保 doc-snapshot 导出与 dev-iterate 闭环', async () => {
    if (existsSync(join(SKILL_ROOT, 'kit/skills/lib/doc-substantive.mjs'))) {
      return 'kit/skills/lib/doc-substantive.mjs 尚未整文件删除'
    }
    if (existsSync(join(SKILL_ROOT, 'kit/skills/lib/issue-quality.mjs'))) {
      return 'kit/skills/lib/issue-quality.mjs 尚未整文件删除'
    }
    const snap = await import('../../kit/skills/lib/doc-snapshot.mjs')
    for (const sym of [
      'PLACEHOLDER_TEXT_RE', 'VAGUE_FLUFF_RE', 'isStubValue', 'extractDocSnapshot',
      'checkDocRegression', 'collectMasterPrdSpecTexts', 'evaluateMasterPrdClosureState',
      'extractPlanDocRefsFromText', 'extractPlanDocContext', 'validateIssueBodyQuality',
    ]) {
      if (!(sym in snap)) return `doc-snapshot.mjs 缺少迁移导出：${sym}`
    }

    // 自然语言 Issue 无需 5 段模板即可通过，空正文或假文档路径拦截
    const naturalIssue = snap.validateIssueBodyQuality('修复超时重试在断网场景下未释放锁的问题，复现步骤见单测。')
    if (!naturalIssue.ok) return `自然语言 Issue 仍被官僚 5 段正则拦截：${JSON.stringify(naturalIssue)}`
    const emptyIssue = snap.validateIssueBodyQuality('   ')
    if (emptyIssue.ok) return '空白 Issue 未被底线校验拦截'

    // checkCoreSubstantiveness 不再用反引号/驼峰计数卡死纯自然语言，但仍拦空壳占位
    const naturalSpec = '## 一、背景与边界声明\n\n本次修复连接池回收时机，避免超时后句柄泄漏。\n\n### 本期不做\n\n不改动数据库表结构与迁移脚本。\n'
    const natErrs = snap.checkCoreSubstantiveness(naturalSpec, 'spec')
    if (natErrs.length > 0) return `纯自然语言章节仍被反引号/驼峰计数误拦：${JSON.stringify(natErrs)}`
    const stubSpec = '## 一、背景与边界声明\n\n待补齐\n'
    const stubErrs = snap.checkCoreSubstantiveness(stubSpec, 'spec')
    if (stubErrs.length === 0) return '占位桩章节未被 checkCoreSubstantiveness 拦截'

    // flow-sandbox.mjs 移除工单合成器与 Case 3 事后补 Todo 提示
    const sandboxText = readFileSync(join(SKILL_ROOT, 'kit/skills/dev-flow/scripts/flow-sandbox.mjs'), 'utf8')
    if (sandboxText.includes('synthesizeIssueBodyFromDiff')) return 'flow-sandbox.mjs 仍残留 synthesizeIssueBodyFromDiff'
    if (sandboxText.includes('落盘 Case 3 Todo 复用单一工单')) return 'flow-sandbox.mjs 仍残留 Case 3 事后补 Todo 提示'

    // pending-decisions.mjs 仅查结构化决策节/表，不扫普通正文
    const { analyzePendingDecisions } = await import('../../kit/skills/lib/pending-decisions.mjs')
    const proseOnly = '# SPEC\n\n## 背景\n\n这里顺口提到后续演进路径（待定），不代表存在未决拍板。\n'
    const pdProse = analyzePendingDecisions(proseOnly)
    if (pdProse.unresolved.length > 0) return `pending-decisions 仍在扫普通正文：${JSON.stringify(pdProse)}`
    const tablePending = '# SPEC\n\n## 待拍板事项\n\n- 存储选型：待确认\n'
    const pdTable = analyzePendingDecisions(tablePending)
    if (pdTable.unresolved.length === 0) return 'pending-decisions 未能识别待拍板章节内的未决项'

    // doc-graph.mjs unaccounted-doc 仅限托管目录
    const { accountActiveDocs } = await import('../../kit/skills/lib/doc-graph.mjs')
    const dgDir = tmpProject({
      'README.md': '# Demo\n',
      'notes/random.md': '# User scratch\n',
      'docs/unlinked-guide.md': '# Unlinked guide\n',
    })
    try {
      const acc = accountActiveDocs(dgDir)
      const paths = acc.unaccounted.map((u) => u.path)
      if (paths.includes('notes/random.md')) return `doc-graph 将非托管目录笔记误报为 unaccounted-doc：${JSON.stringify(paths)}`
      if (!paths.includes('docs/unlinked-guide.md')) return `doc-graph 漏报托管目录 docs/ 未纳管文档：${JSON.stringify(paths)}`
    } finally {
      rmTree(dgDir)
    }

    // intake-triage.mjs 相似度自动 reject/merge-duplicate 降级为非阻断提示
    const { evaluateIntakeTriage } = await import('../../kit/skills/lib/intake-triage.mjs')
    const itDir = tmpProject({ 'README.md': '# Demo\n' })
    try {
      const tri = evaluateIntakeTriage(itDir, {
        targetType: 'issue',
        targetNumber: 99,
        title: 'fix: connection pool timeout leak',
        body: 'Fixes connection pool timeout leak in src/pool.mjs when socket hangs.',
        closedIssues: [{ number: 12, title: 'fix: connection pool timeout leak', body: 'Fixes connection pool timeout leak in src/pool.mjs', state: 'closed' }],
      })
      if (tri.shouldClose || tri.ruleDecision === 'merge-duplicate' || tri.ruleDecision === 'reject') {
        return `intake-triage 仍因相似度自动阻断关闭：${JSON.stringify({ ruleDecision: tri.ruleDecision, shouldClose: tri.shouldClose })}`
      }
    } finally {
      rmTree(itDir)
    }

    // dev-iterate 删空壳存在性测试生成，并打通 run -> cycle + defectKey 去重
    const { generateIterationTests } = await import('../../kit/skills/dev-iterate/scripts/iterate.mjs')
    const itRepo = tmpProject({
      'package.json': JSON.stringify({ name: 'iter-demo', type: 'module' }),
      'src/calc.mjs': 'export function add(a, b) { return a + b }\n',
    })
    try {
      const gen = await generateIterationTests(itRepo, { write: true })
      if ((gen.writtenPaths ?? []).length > 0) {
        return `dev-iterate generate 仍自动写入空壳存在性测试：${JSON.stringify(gen.writtenPaths)}`
      }
    } finally {
      rmTree(itRepo)
    }

    return true
  }])

  cases.push(['[VisualDebloat-C3] worktree-deps 入 lib、结构防腐门禁、双处 800L 豁免、git-fast===git-cli 与 PHP # 词法', async () => {
    if (!existsSync(join(SKILL_ROOT, 'kit/skills/lib/worktree-deps.mjs'))) {
      return 'kit/skills/lib/worktree-deps.mjs 不存在'
    }
    if (existsSync(join(SKILL_ROOT, 'kit/skills/dev-flow/scripts/worktree-deps.mjs'))) {
      return '旧路径 kit/skills/dev-flow/scripts/worktree-deps.mjs 尚未移除'
    }

    // 结构防腐门禁正反测试
    const p2pHit = scanPlumbingToPorcelain([
      { rel: 'kit/skills/lib/bad-plumbing.mjs', codeText: "import { x } from '../dev-flow/scripts/flow.mjs'\n" },
    ])
    if (p2pHit.length === 0) return 'scanPlumbingToPorcelain 未拦截 lib -> dev-flow 反向导入'
    const p2pOk = scanPlumbingToPorcelain([
      { rel: 'kit/skills/dev-flow/scripts/flow.mjs', codeText: "import { x } from '../../lib/git.mjs'\n" },
    ])
    if (p2pOk.length !== 0) return `scanPlumbingToPorcelain 误报合法 Porcelain -> Plumbing 导入：${JSON.stringify(p2pOk)}`

    const fanoutHit = scanImportFanout([
      {
        rel: 'kit/skills/lib/too-wide.mjs',
        codeText: Array.from({ length: 40 }, (_, i) => `import { a${i} } from './m${i}.mjs'`).join('\n'),
      },
    ])
    if (fanoutHit.length === 0) return 'scanImportFanout 未拦截超限扇出'

    const pseudoHit = scanPseudoSplitRatchet([
      { rel: 'kit/skills/lib/brand-new-helpers.mjs', codeText: 'export const x = 1\n' },
    ])
    if (pseudoHit.length === 0) return 'scanPseudoSplitRatchet 未拦截新增 -helpers 伪拆分文件'

    // 纯声明数据表 800L 豁免正反测试
    const pureData = `export const TABLE = Object.freeze([\n${Array.from({ length: 820 }, (_, i) => `  'CODE_${i}',`).join('\n')}\n])\n`
    if (!isDeclarativeDataTableExempt('kit/skills/lib/exit-codes.mjs', pureData)) {
      return '纯声明数据表未获得 800L 豁免'
    }
    const bigLogic = `${Array.from({ length: 820 }, (_, i) => `export function fn${i}(x) { return x + ${i} }`).join('\n')}\n`
    if (isDeclarativeDataTableExempt('kit/skills/lib/big-logic.mjs', bigLogic)) {
      return '普通业务逻辑文件误获纯声明数据表 800L 豁免'
    }

    // git-fast === git-cli 等价契约
    const gDir = tmpProject({
      'a.txt': 'hello\n',
      'src/b.mjs': 'export const b = 2\n',
    })
    try {
      gitInit(gDir, { branch: 'main', name: 'Tester', email: 'tester@example.com', message: 'feat: initial' })
      gitSync(gDir, ['config', 'user.name', 'Tester'])
      gitSync(gDir, ['config', 'user.email', 'tester@example.com'])
      gitSync(gDir, ['tag', 'v0.1.0'])
      gitCommitFast(gDir, 'fix: second', { 'a.txt': 'hello2\n' })

      const wtGitDir = resolveGitDirFast(gDir)
      const commonDir = resolveCommonGitDir(gDir)
      const headFast = readHeadFast(wtGitDir, commonDir)
      const cliHeadOid = gitSync(gDir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      const cliBranch = gitSync(gDir, ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      if (headFast?.oid !== cliHeadOid || headFast?.branch !== cliBranch) {
        return `git-fast readHeadFast 与 git CLI 不一致：fast=${JSON.stringify(headFast)} cli=${cliBranch}@${cliHeadOid}`
      }
      const refShaFast = resolveRefShaFast(commonDir, 'refs/heads/main')
      if (refShaFast !== cliHeadOid) return `resolveRefShaFast 不一致：${refShaFast} vs ${cliHeadOid}`
      const refsFast = listRefsFast(commonDir)
      const cliTags = gitSync(gDir, ['tag', '--list'], { encoding: 'utf8' }).stdout.trim().split(/\r?\n/).filter(Boolean).sort()
      if (JSON.stringify(refsFast?.tags) !== JSON.stringify(cliTags)) {
        return `listRefsFast tags 不一致：${JSON.stringify(refsFast?.tags)} vs ${JSON.stringify(cliTags)}`
      }
      const defFast = resolveDefaultBranchFast(gDir, commonDir)
      if (defFast !== 'main') return `resolveDefaultBranchFast 异常：${defFast}`
      const cfgFast = readGitConfigFast(commonDir)
      if (cfgFast && cfgFast.userName !== 'Tester') return `readGitConfigFast userName 不一致：${cfgFast.userName}`
      const idxPaths = readGitIndexPathsFast(gDir)
      const cliLs = gitSync(gDir, ['ls-files'], { encoding: 'utf8' }).stdout.trim().split(/\r?\n/).filter(Boolean).sort()
      if (JSON.stringify([...idxPaths].sort()) !== JSON.stringify(cliLs)) {
        return `readGitIndexPathsFast 与 git ls-files 不一致：${JSON.stringify(idxPaths)} vs ${JSON.stringify(cliLs)}`
      }
      const logFast = readLooseCommitLogFast(gDir, commonDir, cliHeadOid, 10)
      const cliSubjects = gitSync(gDir, ['log', '--format=%s'], { encoding: 'utf8' }).stdout.trim().split(/\r?\n/).filter(Boolean)
      if (logFast && JSON.stringify(logFast.entries.map((e) => e.subject)) !== JSON.stringify(cliSubjects)) {
        return `readLooseCommitLogFast 与 git log 不一致：${JSON.stringify(logFast.entries)} vs ${JSON.stringify(cliSubjects)}`
      }
    } finally {
      rmTree(gDir)
    }

    // survey-ecosystem.mjs 消费 toml-lite.mjs 并删除局部 tomlString
    const ecoTxt = readFileSync(join(SKILL_ROOT, 'scripts/lib/survey-ecosystem.mjs'), 'utf8')
    if (/\bfunction\s+tomlString\s*\(/.test(ecoTxt)) {
      return 'scripts/lib/survey-ecosystem.mjs 仍残留手写 tomlString 正则解析'
    }

    // PHP `#` 单行注释正常剥离，PHP 8 `#[Attribute]` 保留代码
    const phpComment = extractLineCommentInfo('$x = 1; # php hash comment', false, 'php')
    if (!phpComment.commentText.includes('php hash comment') || phpComment.codeText.includes('php hash comment')) {
      return `PHP # 注释未被剥离：${JSON.stringify(phpComment)}`
    }
    const phpAttr = extractLineCommentInfo('#[Route("/api")]', false, 'php')
    if (!phpAttr.codeText.includes('#[Route')) {
      return `PHP 8 #[Attribute] 被误剥离为注释：${JSON.stringify(phpAttr)}`
    }

    return true
  }])

  cases.push(['[VisualDebloat-C4] 全仓 12+1 套 CLI 全迁 CommandSpec 且存量未入册 BLOCKED_* 清零', async () => {
    const allEntries = [...ENTRY_SPECS.map((s) => s.file), ...HAND_ROLLED_SPECS.map((s) => s.file)]
    for (const rel of allEntries) {
      const txt = readFileSync(join(SKILL_ROOT, rel), 'utf8')
      if (!txt.includes('defineCommandSpec')) return `${rel} 尚未迁入 CommandSpec (defineCommandSpec)`
      if (!txt.includes('renderCommandHelp')) return `${rel} 尚未由 renderCommandHelp 派生帮助文本`
    }

    if (LEGACY_UNREGISTERED_BLOCKED_BASELINE.length !== 0) {
      return `LEGACY_UNREGISTERED_BLOCKED_BASELINE 尚未清零：仍有 ${LEGACY_UNREGISTERED_BLOCKED_BASELINE.length} 项`
    }

    const sources = [
      ...walkMjsFiles(join(SKILL_ROOT, 'scripts')),
      ...walkMjsFiles(join(SKILL_ROOT, 'kit', 'skills')),
    ].map((abs) => ({ file: abs.slice(SKILL_ROOT.length + 1).replace(/\\/g, '/'), text: readFileSync(abs, 'utf8') }))
    const parity = evaluateExitCodeParity(sources, blockedExitOf)
    if (!parity.ok) return `evaluateExitCodeParity 失败：${parity.failures.slice(0, 5).join('；')}`

    return true
  }])
}
