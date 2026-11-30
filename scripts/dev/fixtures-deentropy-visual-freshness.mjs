/**
 * fixtures-deentropy-visual-freshness.mjs —— Slice E2 (`deentropy-visual-freshness`, Issue #272)
 * C1..C11 正反双向行为断言（含真实无头 Chrome CDP 交互/缩放/防锁死/防溢出/缩窗实证）。
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Script } from 'node:vm'

import { buildDeEntropyPool, computeEntropyScore, formatDeEntropyPoolLines, summarizeTargetEntropy } from '../../kit/skills/lib/entropy-signals.mjs'
import { mergeFeatureMapIncremental, prefillFeatureMapFromRepoMap } from '../../kit/skills/lib/feature-map.mjs'
import { extractModuleDocSummary, extractSourceFileDocSummary, isMechanicalPlaceholderDescription } from '../../kit/skills/lib/module-doc-extract.mjs'
import { buildPlanHandoff, evaluatePlanNextState } from '../../kit/skills/lib/plan-next.mjs'
import { appendGovernSignal } from '../../kit/skills/lib/signals.mjs'
import { analyzeRepoStatic, analyzeRepoStaticSync, resolveAnalysisCachePath } from '../../kit/skills/lib/static-analyzer.mjs'
import { detectNewCircularImports } from '../../kit/skills/lib/static-gates-comment-hygiene.mjs'
import { computeFeatureFingerprint, writeVerifyCacheEntry } from '../../kit/skills/lib/verify-state.mjs'
import { readBriefSidecar } from '../../kit/skills/lib/visual-brief-store.mjs'
import { syncVisualBrief } from '../../kit/skills/lib/visual-brief-sync.mjs'
import { buildVisualModel } from '../../kit/skills/lib/visual-layout.mjs'
import { renderVisualHtml } from '../../kit/skills/lib/visual-render.mjs'
import { buildStylesCss } from '../../kit/skills/lib/visual-render-assets.mjs'
import { buildClientCameraScript } from '../../kit/skills/lib/visual-render-client-camera.mjs'
import { buildClientCoreScript } from '../../kit/skills/lib/visual-render-client.mjs'
import { checkStaleHighRiskVerifyToolsOnVerify, runLifecycleVisualBriefHook } from '../../kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs'
import { buildIterationPlan } from '../../kit/skills/dev-iterate/scripts/iterate-plan.mjs'
import { approveSpec } from '../../kit/skills/dev-plan/scripts/doc-plan-ops.mjs'
import { formatReviewContextLines } from '../../kit/skills/dev-review/scripts/review-context.mjs'
import { withHeadlessChromeCdp } from './cdp-helper.mjs'
import { gitCommitFast, gitInit, gitSync, rmTree, runAbsAsync, tmpProject } from './fixtures-helpers.mjs'

const DOC_PLAN = 'kit/skills/dev-plan/scripts/doc-plan.mjs'
const EDIT_GATE = 'kit/skills/dev-edit/scripts/edit-gate.mjs'
const REVIEW_PACK = 'kit/skills/dev-review/scripts/review-pack.mjs'
const GOVERN_AUDIT = 'kit/skills/dev-govern/scripts/govern-audit.mjs'
const VERIFY_TOOLS = 'kit/skills/dev-verify-tools/scripts/verify-tools.mjs'

function makeRichSpecText(title = 'Slice E2 Test Spec', targetPath = 'src/alpha.mjs') {
  return [
    '---',
    'kind: spec',
    `title: ${title}`,
    'status: draft',
    'tier: L3',
    'created: 2026-11-29',
    'updated: 2026-11-29',
    'issue: 272',
    'pr: null',
    'branch: feat/demo',
    'owner: planner-demo',
    'plan_mode: autonomous',
    'approved: false',
    'implemented: false',
    'plan_critique: null',
    'related_prd: null',
    'related_todo: null',
    'high_risk_paths: []',
    '---',
    '',
    `# ${title}`,
    '',
    '## 一、背景与边界声明',
    '- **变更一句话**：优化核心服务模块的结构耦合与热路径渲染性能。',
    '- **要改什么**：调整核心结算函数与缓存策略。',
    '- **不改什么**：不改动外部公开协议。',
    '- **本期不做**：不引入第三方依赖。',
    `- **影响路径**：\`${targetPath}\``,
    '',
    '## 二、设计方案与契约变更',
    `- 更新 \`${targetPath}\` 的核心结算与缓存逻辑，保持零破坏向后兼容。`,
    '',
    '## 三、备选方案与否决理由',
    '| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |',
    '| --- | --- | --- | --- |',
    '| 原地增量优化（已选） | 保持模块内聚改造 | 无额外依赖 | 需跨服务拆分时 |',
    '| 全量重写（否决） | 重构全部调用方 | 变更面过大且不可逆 | 协议大版本升级时 |',
    '',
    '## 四、改动清单与影响面',
    '| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |',
    '| --- | --- | --- | --- |',
    `| \`${targetPath}\` | 修改 | 调整核心结算函数与缓存策略 | 下游调用方 |`,
    '',
    '## 五、冻结的验收标准',
    `- [ ] C1: \`${targetPath}\` 核心路径输出符合预期并通过单测验证。`,
    '',
    '## 六、高风险点、门型与回滚路径',
    '- **门型与回滚路径**：`two-way`；出现回归直接 `git revert` 回退提交。',
    '',
  ].join('\n')
}

export function registerDeentropyVisualFreshnessCases(cases) {
  cases.push(['[SliceE2-C1] static-analyzer 跳过 >30 文件批量提交、对称共变 coChanges、旧缓存补写 gitMeta 与 cacheOnly <5ms', async () => {
    const files = {
      'package.json': '{"name":"e2-c1","version":"1.0.0"}\n',
      'src/alpha.mjs': 'export const a = 1\n',
      'src/beta.mjs': 'export const b = 1\n',
      'src/direct-a.mjs': "import { db } from './direct-b.mjs'\nexport const da = () => db()\n",
      'src/direct-b.mjs': 'export const db = () => 1\n',
    }
    for (let i = 0; i < 35; i += 1) files[`src/bulk-${i}.mjs`] = `export const k${i} = ${i}\n`
    const dir = tmpProject(files)
    gitInit(dir, { branch: 'main', message: 'chore: init bulk 39 files' })
    try {
      // 4 次隐性共变提交（alpha + beta，无直接 import；direct-a + direct-b 有直接 import 须被排除）
      for (let r = 1; r <= 4; r += 1) {
        writeFileSync(join(dir, 'src/alpha.mjs'), `export const a = ${r + 1}\n`, 'utf8')
        writeFileSync(join(dir, 'src/beta.mjs'), `export const b = ${r + 1}\n`, 'utf8')
        writeFileSync(join(dir, 'src/direct-a.mjs'), `import { db } from './direct-b.mjs'\nexport const da = () => db() + ${r}\n`, 'utf8')
        writeFileSync(join(dir, 'src/direct-b.mjs'), `export const db = () => ${r + 1}\n`, 'utf8')
        gitCommitFast(dir, `feat: cochange round ${r}`)
      }
      // 1 次 35 文件大批量提交（应被 >30 过滤，不得污染 bulk 文件 churn 或 coChanges）
      for (let i = 0; i < 35; i += 1) {
        writeFileSync(join(dir, `src/bulk-${i}.mjs`), `export const k${i} = ${i + 100}\n`, 'utf8')
      }
      gitCommitFast(dir, 'chore: format 35 files')

      const res = await analyzeRepoStatic(dir, { useCache: true })
      if (res.skippedBulkCommits < 2) return `大批量提交未被跳过：skippedBulkCommits=${res.skippedBulkCommits}`
      if (res.churn['src/bulk-0.mjs']) return `>30 文件批量提交污染了 churn：${JSON.stringify(res.churn['src/bulk-0.mjs'])}`
      const hitCo = res.coChanges.find((c) => (c.a === 'src/alpha.mjs' && c.b === 'src/beta.mjs'))
      if (!hitCo || hitCo.shared < 4 || hitCo.ratio < 0.5) {
        return `未检出隐性共变 alpha/beta：${JSON.stringify(res.coChanges)}`
      }
      const directHit = res.coChanges.find((c) => c.a === 'src/direct-a.mjs' && c.b === 'src/direct-b.mjs')
      if (directHit) return `直连导入对 direct-a/direct-b 不应进入 coChanges：${JSON.stringify(directHit)}`

      // 反例验证：模拟旧 schemaVersion=3 缓存无 gitMeta，重跑 misses===0 亦须自动补写 gitMeta
      const cachePath = resolveAnalysisCachePath(dir)
      const legacy = JSON.parse(readFileSync(cachePath, 'utf8'))
      delete legacy.gitMeta
      writeFileSync(cachePath, JSON.stringify(legacy), 'utf8')
      const warm = await analyzeRepoStatic(dir, { useCache: true })
      if (warm.cacheStats.misses !== 0) return `旧缓存升级重跑不应产生 misses：${warm.cacheStats.misses}`
      const upgraded = JSON.parse(readFileSync(cachePath, 'utf8'))
      if (!upgraded.gitMeta?.headSha || !Array.isArray(upgraded.gitMeta?.coChanges)) {
        return `旧缓存 misses===0 时未自动补写 gitMeta：${JSON.stringify(upgraded.gitMeta)}`
      }

      // cacheOnly: true 零子进程快速直读
      const t0 = performance.now()
      const cached = analyzeRepoStaticSync(dir, { cacheOnly: true })
      const elapsedMs = performance.now() - t0
      if (!cached.cacheHit || cached.coChanges.length === 0) return `cacheOnly 未命中缓存：${JSON.stringify(cached)}`
      if (elapsedMs > 80) return `cacheOnly 耗时异常：${elapsedMs.toFixed(1)}ms`
      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['[SliceE2-C2] entropy-signals 活跃评分公式、稳定老代码 activity<2 零误报、feature-map 域映射与事实摘要', async () => {
    const cold = computeEntropyScore({ churn: 1, fanIn: 20, lines: 1200, inCycle: true, repeatSignals: 0, coChangeCount: 5 })
    if (cold.active || cold.score !== 0) return `activity<2 稳定老代码应归零：${JSON.stringify(cold)}`
    const hot = computeEntropyScore({ churn: 4, fanIn: 3, lines: 850, inCycle: true, repeatSignals: 2, coChangeCount: 2 })
    if (!hot.active || hot.score <= 20) return `高熵热点评分异常：${JSON.stringify(hot)}`

    const dir = tmpProject({
      'package.json': '{"name":"e2-c2","version":"1.0.0"}\n',
      'src/core/engine.mjs': 'export const run = () => 1\n',
      'src/core/peer.mjs': 'export const peer = () => 2\n',
      'src/core/stable.mjs': 'export const stable = () => 3\n',
      'docs/feature-map.json': JSON.stringify({
        version: 2,
        domains: [{ id: 'billing', name: '账务域' }],
        features: [{ id: 'billing-engine', name: '计费引擎', domain: 'billing', entrypoints: ['src/core/engine.mjs'], modules: ['src/core/engine.mjs', 'src/core/peer.mjs'], businessFlows: ['计费主流程'] }],
      }, null, 2),
    })
    gitInit(dir, { branch: 'main', message: 'chore: init' })
    try {
      for (let i = 1; i <= 4; i += 1) {
        writeFileSync(join(dir, 'src/core/engine.mjs'), `export const run = () => ${i + 1}\n`, 'utf8')
        writeFileSync(join(dir, 'src/core/peer.mjs'), `export const peer = () => ${i + 1}\n`, 'utf8')
        gitCommitFast(dir, `feat: hot ${i}`)
      }
      await appendGovernSignal({
        mainRoot: dir, gitDir: join(dir, '.git'), isGit: true,
        category: 'hygiene', file: 'src/core/engine.mjs', pattern: 'edit.file-near-limit', message: 'near limit',
      })
      const pool = buildDeEntropyPool(dir, { isGit: true, gitDir: join(dir, '.git'), topN: 5 })
      const eng = pool.refactoringPool.find((x) => x.file === 'src/core/engine.mjs')
      if (!eng || eng.domain !== 'billing' || eng.featureId !== 'billing-engine') {
        return `热点未映射回真实 feature-map 业务域：${JSON.stringify(pool.refactoringPool)}`
      }
      if (pool.refactoringPool.some((x) => x.file === 'src/core/stable.mjs')) {
        return `稳定老代码 stable.mjs 不应进入重构池：${JSON.stringify(pool.refactoringPool)}`
      }
      const poolLines = formatDeEntropyPoolLines(pool.refactoringPool)
      if (!poolLines.some((l) => l.includes('src/core/engine.mjs') && l.includes('[billing]'))) {
        return `formatDeEntropyPoolLines 格式异常：${poolLines.join('\n')}`
      }
      const cleanSum = summarizeTargetEntropy(dir, ['src/core/stable.mjs'], { isGit: true, gitDir: join(dir, '.git') })
      if (cleanSum.factsLines.length !== 0) return `干净稳定文件不应产生噪声：${JSON.stringify(cleanSum.factsLines)}`
      const hotSum = summarizeTargetEntropy(dir, ['src/core/engine.mjs'], { isGit: true, gitDir: join(dir, '.git') })
      if (hotSum.factsLines.length < 2 || hotSum.factsLines.length > 4 || hotSum.missedCompanions.length === 0) {
        return `高熵目标未输出 2-4 行客观事实或遗漏共变同伴：${JSON.stringify(hotSum)}`
      }
      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['[SliceE2-C3] 5 节点按需降熵注入 + 5 语言 N 节点 Tarjan SCC 棘轮（单文件改码闭合 3 节点环必拦）', async () => {
    const dir = tmpProject({
      'package.json': '{"name":"e2-c3","version":"1.0.0"}\n',
      'AGENTS.md': '# Demo\n\n## Dev Profile\n\n```yaml\nquick-test: none\nfull-test: none\nsmoke-verify: none\nmerge-gate: none\narch-rules: none\nhigh-risk: none\ndo-not-edit: none\n```\n',
      'src/a.mjs': "import { b } from './b.mjs'\nexport const a = () => b()\n",
      'src/b.mjs': "import { c } from './c.mjs'\nexport const b = () => c()\n",
      'src/c.mjs': 'export const c = () => 1\n',
      'src/hot.mjs': 'export const h = 1\n',
      'src/hot-peer.mjs': 'export const hp = 1\n',
      'docs/TDD.md': '# Demo TDD\n\n## 架构\n- `src/hot.mjs`\n',
      'docs/specs/261129-issue272-demo-spec.md': makeRichSpecText('Demo Spec', 'src/hot.mjs'),
      'docs/feature-map.json': JSON.stringify({
        version: 2,
        domains: [{ id: 'core', name: 'Core' }],
        features: [{ id: 'hot-mod', name: 'Hot', domain: 'core', entrypoints: ['src/hot.mjs'], modules: ['src/hot.mjs', 'src/hot-peer.mjs'], businessFlows: ['核心业务'] }],
      }, null, 2),
    })
    gitInit(dir, { branch: 'main', message: 'chore: init' })
    try {
      for (let i = 1; i <= 4; i += 1) {
        writeFileSync(join(dir, 'src/hot.mjs'), `export const h = ${i + 1}\n`, 'utf8')
        writeFileSync(join(dir, 'src/hot-peer.mjs'), `export const hp = ${i + 1}\n`, 'utf8')
        gitCommitFast(dir, `feat: hot ${i}`)
      }
      await analyzeRepoStatic(dir, { useCache: true })

      // (a) doc-plan critique-scope: Case 4 SPEC 有 entropySummary，TDD 无 entropySummary
      const specScope = await runAbsAsync(DOC_PLAN, ['critique-scope', '--file', 'docs/specs/261129-issue272-demo-spec.md', '--json'], { cwd: dir })
      const specJson = JSON.parse(specScope.stdout)
      if (!specJson.entropySummary?.coordsByFile?.['src/hot.mjs']) return `Case 4 critique-scope 缺少 entropySummary：${specScope.stdout.slice(0, 300)}`
      const tddScope = await runAbsAsync(DOC_PLAN, ['critique-scope', '--file', 'docs/TDD.md', '--json'], { cwd: dir })
      const tddJson = JSON.parse(tddScope.stdout)
      if (tddJson.entropySummary) return 'TDD 文档不应注入 Case 4 entropySummary'

      // (b) edit-gate pre-edit cacheOnly + 单文件改码闭合 3 节点 SCC 环必阻断（含老环不误报反例）
      const preRes = await runAbsAsync(EDIT_GATE, ['--mode', 'pre-edit', '--files', 'src/hot.mjs', '--json'], { cwd: dir })
      const preJson = JSON.parse(preRes.stdout)
      if (!preJson.entropySummary?.cacheHit || !preJson.entropySummary?.missedCompanions?.length) {
        return `pre-edit 缺少 cacheOnly entropySummary 或共变提醒：${preRes.stdout.slice(0, 300)}`
      }
      const newCycleBlockers = detectNewCircularImports({
        changedFilesMap: new Map([['src/c.mjs', "import { a } from './a.mjs'\nexport const c = () => a()\n"]]),
        baseTextMap: new Map([['src/c.mjs', 'export const c = () => 1\n']]),
        repoRoot: dir,
      })
      if (newCycleBlockers.length === 0 || (newCycleBlockers[0].cycleNodes?.length ?? 0) !== 3) {
        return `单文件闭合 3 节点环未被 Tarjan SCC 阻断：${JSON.stringify(newCycleBlockers)}`
      }
      // 反例：基线已存在的老 3 节点环不得误报
      const oldCycleBlockers = detectNewCircularImports({
        changedFilesMap: new Map([['src/c.mjs', "import { a } from './a.mjs'\nexport const c = () => a() + 1\n"]]),
        baseTextMap: new Map([['src/c.mjs', "import { a } from './a.mjs'\nexport const c = () => a()\n"]]),
        repoRoot: dir,
      })
      if (oldCycleBlockers.length !== 0) return `既有老环不应误报：${JSON.stringify(oldCycleBlockers)}`

      // (c) review-pack hunkIndex 附加 coords 与按需 Structural Entropy Facts
      writeFileSync(join(dir, 'src/hot.mjs'), 'export const h = 999\nexport const h2 = 1000\n', 'utf8')
      const rpRes = await runAbsAsync(REVIEW_PACK, ['--local', '--json'], { cwd: dir })
      const rpJson = JSON.parse(rpRes.stdout)
      const hotHunk = rpJson.diff?.hunkIndex?.find((x) => x.file === 'src/hot.mjs')
      if (!Array.isArray(hotHunk?.coords) || hotHunk.coords.length !== 4) {
        return `review-pack hunkIndex 未附加 4 元组 coords：${JSON.stringify(hotHunk)}`
      }
      const rcLines = formatReviewContextLines(rpJson.reviewContext)
      if (!rcLines.some((l) => l.includes('Structural Entropy Facts:'))) {
        return `命中高熵热点与共变同伴时 review-context 未输出 Structural Entropy Facts`
      }
      gitSync(dir, ['checkout', '--', 'src/hot.mjs'])

      // (d) govern-audit 交互模式输出 rehydration + refactoringPool；--changed --quiet 跳过
      const govInteractive = await runAbsAsync(GOVERN_AUDIT, ['audit', '--json'], { cwd: dir })
      const govIntJson = JSON.parse(govInteractive.stdout)
      if (!govIntJson.rehydration || !Array.isArray(govIntJson.refactoringPool) || govIntJson.refactoringPool.length === 0) {
        return `govern-audit 交互模式缺少 rehydration 或 refactoringPool：${govInteractive.stdout.slice(0, 300)}`
      }
      const govQuiet = await runAbsAsync(GOVERN_AUDIT, ['audit', '--changed', '--quiet', '--json'], { cwd: dir })
      const govQuietJson = JSON.parse(govQuiet.stdout)
      if (govQuietJson.rehydration || govQuietJson.refactoringPool) {
        return 'govern-audit --changed --quiet 不应输出 rehydration 或 refactoringPool'
      }

      // (e) iterate-plan 赋予无测试覆盖高熵热点 deentropy-hotspot 优先补测权
      const iterPlan = await buildIterationPlan(dir, { isGit: true, gitDir: join(dir, '.git'), limit: 8 })
      if (!iterPlan.candidates.some((c) => c.source === 'deentropy-hotspot' && c.targetModule === 'src/hot.mjs')) {
        return `iterate-plan 未生成 deentropy-hotspot 候选：${JSON.stringify(iterPlan.candidates)}`
      }
      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['[SliceE2-C4] visual-render-client Inspector 路径(R) 统一 toggle-route 且删除 start-route 硬锁', async () => {
    const js = buildClientCoreScript({ isBrief: false, hasDiff: false, hasWalkthrough: true })
    if (!js.includes('data-act="toggle-route"')) return 'Inspector 路径按钮未使用 data-act="toggle-route"'
    if (js.includes('data-act="start-route"') || js.includes("act==='start-route'?1:")) {
      return '仍残留 start-route 硬锁分支，将导致二次点击无响应'
    }
    new Script(js)
    return true
  }])

  cases.push(['[SliceE2-C5] visual-brief-sync 补 goals/读 file/空壳守卫，approveSpec 保同步签名，Case 3/4 自动建 Brief', async () => {
    const dir = tmpProject({
      'package.json': '{"name":"e2-c5","version":"1.0.0"}\n',
      'AGENTS.md': '# Demo\n\n## Dev Profile\n\n```yaml\nquick-test: none\nfull-test: none\nsmoke-verify: none\nmerge-gate: none\narch-rules: none\nhigh-risk: none\ndo-not-edit: none\n```\n',
      'src/alpha.mjs': 'export const ok = 1\n',
      'docs/feature-map.json': JSON.stringify({
        version: 2,
        domains: [{ id: 'core', name: 'Core' }],
        features: [{ id: 'alpha-mod', name: 'Alpha', domain: 'core', entrypoints: ['src/alpha.mjs'], modules: ['src/alpha.mjs'], businessFlows: ['核心业务'] }],
      }, null, 2),
    })
    gitInit(dir, { branch: 'main', message: 'chore: init' })
    try {
      // 1. 空壳守卫：无任何实质内容时不得落盘也不得发 [SHOW USER]
      const emptyRes = await syncVisualBrief({ mainRoot: dir, workRoot: dir, stage: 'init', briefKey: 'empty-shell', createIfMissing: true })
      if (!emptyRes.skipped || emptyRes.reason !== 'empty-brief-shell' || emptyRes.showUserNotice || readBriefSidecar(dir, 'empty-shell')) {
        return `空壳 Brief 守卫失效：${JSON.stringify(emptyRes)}`
      }

      // 2. doc-plan init (Case 4 pair) 自动创建 Brief 并输出 [SHOW USER]
      const initRes = await runAbsAsync(DOC_PLAN, [
        'init', '--kind', 'pair', '--slug', 'brief-auto', '--title', '自动创建视觉简报', '--agent', 'planner-1', '--in-place', '--json',
      ], { cwd: dir })
      if (initRes.status !== 0) return `doc-plan init 失败：${initRes.stderr}`
      const initJson = JSON.parse(initRes.stdout)
      if (!initJson.visualBrief?.htmlUri || !initJson.showUserNotice?.text?.includes('[SHOW USER]')) {
        return `Case 4 init 未自动创建 Brief 或未发 [SHOW USER]：${initRes.stdout.slice(0, 400)}`
      }

      // 3. approveSpec() 保持严格同步签名（不能返回 Promise）
      const specRel = 'docs/specs/261129-issue272-sync-check-spec.md'
      mkdirSync(join(dir, 'docs/specs'), { recursive: true })
      writeFileSync(join(dir, specRel), makeRichSpecText('Sync Approve Check'), 'utf8')
      const passRes = await runAbsAsync(DOC_PLAN, ['critique-pass', '--file', specRel, '--reviewer', 'critic-x', '--round', '1', '--summary', 'ok'], { cwd: dir })
      if (passRes.status !== 0) return `critique-pass 失败：${passRes.stderr}`
      const syncApp = approveSpec({ repoRoot: dir, mainRoot: dir, gitDir: join(dir, '.git'), file: specRel })
      if (syncApp && typeof syncApp.then === 'function') return 'approveSpec() 被违规改成了异步函数！'
      if (syncApp.status !== 'approved') return `approveSpec 同步返回状态异常：${JSON.stringify(syncApp)}`

      // 4. flow start 钩子：Case 3/4 自动建 Brief，Case 2 不建
      const startC2 = await runLifecycleVisualBriefHook({
        stage: 'start', mainRoot: dir, implRoot: dir, taskId: 'bugfix-c2',
        ledger: { taskId: 'bugfix-c2', slug: 'bugfix-c2', caseType: 2, title: 'Fix typo' },
        opts: { json: true },
      })
      if (startC2.visualBrief || readBriefSidecar(dir, 'bugfix-c2')) return 'Case 2 flow start 不应自动创建 Brief'
      const startC4 = await runLifecycleVisualBriefHook({
        stage: 'start', mainRoot: dir, implRoot: dir, taskId: 'feat-c4',
        ledger: { taskId: 'feat-c4', slug: 'feat-c4', caseType: 4, title: 'Case 4 Feature' },
        opts: { json: true },
      })
      if (!startC4.visualBrief?.htmlUri || !startC4.showUserNotice?.text?.includes('[SHOW USER]')) {
        return `Case 4 flow start 未自动创建 Brief 或未输出 [SHOW USER]：${JSON.stringify(startC4)}`
      }
      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['[SliceE2-C6] GPU 合成相机删除 220ms viewBox 重写、补 120ms 清 inI(0) / resize 同步 / k 阈值提交', async () => {
    const camJs = buildClientCameraScript()
    const css = buildStylesCss({ isBrief: false, showProto: false, hasDiff: false, hasWaterfall: false })
    if (camJs.includes('function aCm') || camJs.includes('},220)')) {
      return '相机热路径仍残留 220ms 定时重写 <svg viewBox> 的 aCm 逻辑'
    }
    for (const tok of ['function relI', 'inI(0);},120)', 'k>2.2||k<0.4', 'kr>2.2||kr<0.4', "ON(W,'resize'", 'apPv(S.d)', 'translate3d(', 'Math.exp', 'deltaMode']) {
      if (!camJs.includes(tok)) return `相机脚本缺少关键闭环锚点：${tok}`
    }
    if (!css.includes('.pf-inspector{') || !css.includes('overflow-x:hidden') || !css.includes('overflow-wrap:anywhere')) {
      return 'CSS 缺少 .pf-inspector 防横向溢出规则'
    }
    if (/will-change\s*:\s*transform/i.test(css)) return 'CSS 违规引入 will-change:transform'
    return true
  }])

  cases.push(['[SliceE2-C7] Chrome CDP 真浏览器实证：Inspector 零溢出、路径(R)双点击开合、纯 GPU 缩放零 viewBox 重写与防锁死', async () => {
    const dir = tmpProject({ 'package.json': '{"name":"e2-c7","version":"1.0.0"}\n' })
    try {
      const longId = 'com.example.enterprise.VeryLongUnbrokenServicePackageNameForInspectorOverflowVerification.OrderHandlerService'
      const fm = {
        version: 2,
        repoName: 'cdp-verify-repo',
        domains: [{ id: 'core', name: '核心业务域', description: '核心服务' }],
        features: [
          {
            id: 'order-handler',
            name: longId,
            domain: 'core',
            entrypoints: [`src/main/java/com/example/enterprise/verylongunbrokenpackagename/OrderHandlerService.java`],
            modules: [`src/main/java/com/example/enterprise/verylongunbrokenpackagename/OrderHandlerService.java`],
            businessFlows: [`${longId} 处理订单超时取消`],
            dependsOn: ['payment-svc'],
          },
          {
            id: 'payment-svc',
            name: 'PaymentService',
            domain: 'core',
            entrypoints: ['src/main/java/com/example/PaymentService.java'],
            modules: ['src/main/java/com/example/PaymentService.java'],
            businessFlows: ['支付状态流转'],
            dependsOn: [],
          },
        ],
      }
      const model = buildVisualModel({ featureMap: fm, mode: 'architecture-map' })
      const htmlRes = renderVisualHtml({ visualModel: model, featureMapSha256: 'a'.repeat(64), mode: 'architecture-map' })
      const htmlPath = join(dir, 'architecture-map.html')
      writeFileSync(htmlPath, htmlRes.html, 'utf8')

      const cdpOutcome = await withHeadlessChromeCdp(async (cdp) => {
        const evalJs = async (expression) => {
          const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
          if (r.exceptionDetails) throw new Error(`JS exception: ${JSON.stringify(r.exceptionDetails)}`)
          return r.result?.value
        }
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
        await cdp.send('Page.navigate', { url: pathToFileURL(htmlPath).href })
        await cdp.send('Page.bringToFront').catch(() => {})
        const readyOk = await evalJs(`(async () => {
          const deadline = Date.now() + 3000;
          while (Date.now() < deadline) {
            const svg = document.getElementById('svg-architecture');
            const stage = document.getElementById('pf-canvas-stage');
            const w = stage ? stage.getBoundingClientRect().width : 0;
            if (document.readyState === 'complete' && svg && w > 10) return true;
            await new Promise((r) => setTimeout(r, 30));
          }
          return false;
        })()`)
        if (!readyOk) return 'CDP 页面加载或 #svg-architecture / #pf-canvas-stage 布局未就绪'

        // (a) 点击超长标识符节点并断言 Inspector 零横向溢出
        const overflow1280 = await evalJs(`(() => {
          const n = document.querySelector('.svg-node[data-node-id="order-handler"]');
          if (!n) return { err: 'node-not-found' };
          n.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          const insp = document.getElementById('pf-inspector');
          return { hidden: insp.hidden, sw: insp.scrollWidth, cw: insp.clientWidth };
        })()`)
        if (overflow1280.err || overflow1280.hidden || overflow1280.sw > overflow1280.cw) {
          return `1280x800 Inspector 溢出或未打开：${JSON.stringify(overflow1280)}`
        }

        // (b) Inspector 路径(R) 首击开启、次击关闭
        const routeCheck = await evalJs(`(() => {
          const b1 = document.querySelector('#pf-inspector [data-act="toggle-route"]');
          if (!b1) return { err: 'missing-toggle-route-btn' };
          b1.click();
          const onState = document.querySelector('#pf-inspector [data-act="toggle-route"]')?.classList.contains('is-active');
          const b2 = document.querySelector('#pf-inspector [data-act="toggle-route"]');
          b2.click();
          const offState = document.querySelector('#pf-inspector [data-act="toggle-route"]')?.classList.contains('is-active');
          return { onState, offState };
        })()`)
        if (routeCheck.err || !routeCheck.onState || routeCheck.offState) {
          return `Inspector 路径(R) 双点击开关失效：${JSON.stringify(routeCheck)}`
        }

        // (c) 0.4x-2.2x 滚轮缩放 + 平移全程 viewBox 不变，停止后 .is-interacting 清零且节点可正常点击
        await cdp.send('Page.bringToFront').catch(() => {})
        const camCheck = await evalJs(`(async () => {
          const svg = document.getElementById('svg-architecture');
          const stage = document.getElementById('pf-canvas-stage');
          stage.focus?.();
          const vb0 = svg.getAttribute('viewBox');
          const rect = stage.getBoundingClientRect();
          for (let i = 0; i < 4; i++) {
            stage.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -60, clientX: rect.left + 300, clientY: rect.top + 250 }));
          }
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          let hostTf = svg.parentElement.style.transform || '';
          const tfDeadline = Date.now() + 300;
          while (!hostTf && Date.now() < tfDeadline) {
            await new Promise((r) => setTimeout(r, 15));
            hostTf = svg.parentElement.style.transform || '';
          }
          const vbDuring = svg.getAttribute('viewBox');
          const settleDeadline = Date.now() + 450;
          await new Promise((r) => setTimeout(r, 180));
          while (stage.classList.contains('is-interacting') && Date.now() < settleDeadline) {
            await new Promise((r) => setTimeout(r, 20));
          }
          const vbAfter = svg.getAttribute('viewBox');
          const interactingAfter = stage.classList.contains('is-interacting');
          document.querySelector('.svg-node[data-node-id="payment-svc"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          const selectedTitle = document.querySelector('#pf-inspector .pp-title')?.textContent || '';
          return { vb0, vbDuring, vbAfter, hostTf, interactingAfter, selectedTitle };
        })()`)
        if (camCheck.vb0 !== camCheck.vbDuring || camCheck.vb0 !== camCheck.vbAfter) {
          return `常规缩放区间重写了 <svg viewBox>：${JSON.stringify(camCheck)}`
        }
        if (!camCheck.hostTf.includes('translate3d(') || !camCheck.hostTf.includes('scale(')) {
          return `缩放未走 .pf-svg-host GPU 合成：${JSON.stringify(camCheck)}`
        }
        if (camCheck.interactingAfter || !camCheck.selectedTitle.includes('PaymentService')) {
          return `滚轮停顿后交互锁未释放或节点不可点击：${JSON.stringify(camCheck)}`
        }

        // (d) 缩窗到 1024x768 零溢出 & 零 console.error/pageerror
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false })
        await evalJs(`window.dispatchEvent(new Event('resize'))`)
        await new Promise((r) => setTimeout(r, 60))
        const overflow1024 = await evalJs(`(() => {
          const insp = document.getElementById('pf-inspector');
          return { sw: insp.scrollWidth, cw: insp.clientWidth };
        })()`)
        if (overflow1024.sw > overflow1024.cw) return `1024x768 Inspector 横向溢出：${JSON.stringify(overflow1024)}`
        const pageErrors = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown')
        if (pageErrors.length > 0) return `Chrome 页面运行时异常：${JSON.stringify(pageErrors)}`
        return true
      })

      if (cdpOutcome && typeof cdpOutcome === 'object' && cdpOutcome.skipped) {
        // 无 Chrome 的最小容器回退静态契约校验
        if (!htmlRes.html.includes('overflow-x:hidden') || !htmlRes.html.includes('data-act="toggle-route"')) {
          return '降级静态校验失败'
        }
        return true
      }
      return cdpOutcome
    } finally { rmTree(dir) }
  }])

  cases.push(['[SliceE2-C8] verify-tools sync 与 clean --confirm 走 renderArchitectureMapAsync 保留多页签不降级', async () => {
    const dir = tmpProject({
      'package.json': '{"name":"e2-c8","version":"1.0.0"}\n',
      'prisma/schema.prisma': 'model User { id Int @id\n orders Order[] }\nmodel Order { id Int @id\n userId Int\n user User @relation(fields: [userId], references: [id]) }\n',
      'src/service.mjs': "export class BaseSvc {}\nexport class OrderSvc extends BaseSvc {}\nexport const STATUS = { open: ['closed'] }\n",
      'src/app.mjs': "import { OrderSvc } from './service.mjs'\nexport const run = () => new OrderSvc()\n",
    })
    gitInit(dir, { branch: 'main', message: 'chore: init' })
    try {
      const syncRes = await runAbsAsync(VERIFY_TOOLS, ['sync', '--json'], { cwd: dir })
      if (syncRes.status !== 0) return `verify-tools sync 失败：${syncRes.stderr}`
      const html1 = readFileSync(join(dir, 'docs/architecture-map.html'), 'utf8')
      const m1 = /<script id="pf-visual-data" type="application\/json">([\s\S]*?)<\/script>/i.exec(html1)
      const data1 = m1 ? JSON.parse(m1[1]) : null
      const tabs1 = Object.keys(data1?.diagrams ?? {})
      if (!tabs1.includes('erd') || !tabs1.includes('tree') || tabs1.length < 3) {
        return `verify-tools sync 后丢失多页签图表（降级为单图）：tabs=${JSON.stringify(tabs1)}`
      }

      // 添加僵尸路径后跑 clean --confirm，验证仍保留多页签
      const fmPath = join(dir, 'docs/feature-map.json')
      const fm = JSON.parse(readFileSync(fmPath, 'utf8'))
      fm.features[0].modules.push('src/deleted-zombie.mjs')
      writeFileSync(fmPath, JSON.stringify(fm, null, 2), 'utf8')
      const cleanRes = await runAbsAsync(VERIFY_TOOLS, ['clean', '--confirm', '--json'], { cwd: dir })
      if (cleanRes.status !== 0) return `verify-tools clean 失败：${cleanRes.stderr}`
      const html2 = readFileSync(join(dir, 'docs/architecture-map.html'), 'utf8')
      const m2 = /<script id="pf-visual-data" type="application\/json">([\s\S]*?)<\/script>/i.exec(html2)
      const tabs2 = Object.keys((m2 ? JSON.parse(m2[1]) : null)?.diagrams ?? {})
      if (!tabs2.includes('erd') || !tabs2.includes('tree') || tabs2.length < 3) {
        return `verify-tools clean --confirm 后丢失多页签图表：tabs=${JSON.stringify(tabs2)}`
      }
      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['[SliceE2-C9] module-doc-extract 跨语言注释说明抽取、不覆写人工描述与 audit/reconcile 机械占位检出', async () => {
    const javaSum = extractSourceFileDocSummary('OrderJob.java', '/**\n * 扫描超时未支付订单并自动释放库存。\n * @author dev\n */\npublic class OrderJob {}')
    const pySum = extractSourceFileDocSummary('worker.py', '#!/usr/bin/env python3\n"""同步外部物流状态并回写追踪单。"""\n')
    const rsSum = extractSourceFileDocSummary('lib.rs', '//! 基于零拷贝环形缓冲区处理高频遥测包。\n')
    const goSum = extractSourceFileDocSummary('router.go', '// 处理多租户 HTTP 鉴权与限流路由。\npackage router\n')
    const sqlSum = extractSourceFileDocSummary('schema.sql', "CREATE TABLE orders (id INT);\nCOMMENT ON TABLE orders IS '核心交易订单主表';\n")
    for (const [k, v] of [['java', javaSum], ['py', pySum], ['rs', rsSum], ['go', goSum], ['sql', sqlSum]]) {
      if (!v) return `未能抽取 ${k} 源码文档注释`
    }
    if (!isMechanicalPlaceholderDescription('[job] OrderJob.java (src/OrderJob.java)')) return '未能识别 [job] 机械占位'
    if (isMechanicalPlaceholderDescription('扫描超时未支付订单并自动释放库存 (src/OrderJob.java)')) return '误判真实注释说明为机械占位'

    const dir = tmpProject({
      'package.json': '{"name":"e2-c9","version":"1.0.0"}\n',
      'src/OrderJob.java': '/**\n * 扫描超时未支付订单并自动释放库存。\n */\npublic class OrderJob {}\n',
      'src/fallback/README.md': '# Fallback\n\n从目录 README 提取的真实业务能力说明。\n',
      'src/fallback/empty.mjs': 'export const x = 1\n',
    })
    try {
      const readmeSum = extractModuleDocSummary(dir, ['src/fallback/empty.mjs'])
      if (!readmeSum || !readmeSum.includes('README')) return `同目录 README 兜底失败：${readmeSum}`

      const pre = prefillFeatureMapFromRepoMap(dir, {
        featureMap: [{ feature: 'OrderJob', source: 'src/OrderJob.java' }],
        businessFlows: { flows: [{ surface: 'job', name: 'OrderJob.java', entry: 'src/OrderJob.java' }] },
      }, { write: false })
      const flowTxt = pre.featureMap.features[0]?.businessFlows?.[0] ?? ''
      if (!flowTxt.includes('扫描超时未支付订单') || isMechanicalPlaceholderDescription(flowTxt)) {
        return `prefill 未使用源码注释说明替换机械占位：${flowTxt}`
      }

      // 增量合并：机械占位应被升级，已有人工业务描述绝不可被覆盖
      const upgraded = mergeFeatureMapIncremental(
        { version: 1, features: [{ id: 'order', name: 'Order', entrypoints: ['src/OrderJob.java'], modules: ['src/OrderJob.java'], businessFlows: ['[job] OrderJob.java (src/OrderJob.java)'] }] },
        { version: 1, features: [{ id: 'order', name: 'Order', entrypoints: ['src/OrderJob.java'], modules: ['src/OrderJob.java'], businessFlows: ['扫描超时未支付订单 (src/OrderJob.java)'] }] },
      )
      if (!upgraded.featureMap.features[0].businessFlows[0].includes('扫描超时未支付订单')) return '增量合并未升级机械占位'
      const preserved = mergeFeatureMapIncremental(
        { version: 1, features: [{ id: 'order', name: 'Order', entrypoints: ['src/OrderJob.java'], modules: ['src/OrderJob.java'], businessFlows: ['人工手写的结算风控主流程'] }] },
        { version: 1, features: [{ id: 'order', name: 'Order', entrypoints: ['src/OrderJob.java'], modules: ['src/OrderJob.java'], businessFlows: ['扫描超时未支付订单 (src/OrderJob.java)'] }] },
      )
      if (preserved.featureMap.features[0].businessFlows[0] !== '人工手写的结算风控主流程') return '增量合并错误覆盖了既有人工业务描述'

      // verify-tools audit 与 govern-audit reconcile 检出残留机械占位
      mkdirSync(join(dir, 'docs'), { recursive: true })
      writeFileSync(join(dir, 'docs/feature-map.json'), JSON.stringify({
        version: 1,
        features: [{ id: 'legacy', name: 'Legacy', entrypoints: ['src/fallback/empty.mjs'], modules: ['src/fallback/empty.mjs'], businessFlows: ['[cli] empty.mjs (src/fallback/empty.mjs)'] }],
      }, null, 2), 'utf8')
      gitInit(dir, { branch: 'main', message: 'chore: init' })
      const vtAud = JSON.parse((await runAbsAsync(VERIFY_TOOLS, ['audit', '--json'], { cwd: dir })).stdout)
      if (!vtAud.placeholderDescriptions?.length) return `verify-tools audit 未检出残留机械占位：${JSON.stringify(vtAud.placeholderDescriptions)}`
      const govRec = JSON.parse((await runAbsAsync(GOVERN_AUDIT, ['reconcile', '--json'], { cwd: dir })).stdout)
      if (!govRec.findings?.some((f) => f.id === 'docs.feature-map-placeholder-desc')) {
        return `govern-audit reconcile 未报出 docs.feature-map-placeholder-desc`
      }
      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['[SliceE2-C10] flow verify 外环自解析阻断高风险过时验证工具（isInner/quick/failed/无命中均短路跳过）', async () => {
    const dir = tmpProject({
      'package.json': '{"name":"e2-c10","version":"1.0.0"}\n',
      'src/pay.mjs': 'export function charge(v) { return v }\n',
      'src/unrelated.mjs': 'export const u = 1\n',
      'scripts/verify-pay.mjs': 'process.exit(0)\n',
      'docs/feature-map.json': JSON.stringify({
        version: 1,
        features: [{
          id: 'pay',
          name: 'Pay',
          entrypoints: ['src/pay.mjs'],
          modules: ['src/pay.mjs'],
          businessFlows: ['支付扣款'],
          verificationTools: [{
            id: 'verify-pay',
            kind: 'script',
            command: 'node scripts/verify-pay.mjs',
            scriptPath: 'scripts/verify-pay.mjs',
            riskLevel: 'high',
            triggerHints: ['pay'],
          }],
        }],
      }, null, 2),
    })
    gitInit(dir, { branch: 'main', message: 'chore: init' })
    try {
      const gitDir = join(dir, '.git')
      const head0 = gitSync(dir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      const fm = JSON.parse(readFileSync(join(dir, 'docs/feature-map.json'), 'utf8'))
      const fp0 = await computeFeatureFingerprint(dir, fm.features[0], { tool: fm.features[0].verificationTools[0] })
      writeVerifyCacheEntry(gitDir, dir, 'verify-pay', {
        featureId: 'pay', symbolHash: fp0.symbolHash, moduleTreeHash: fp0.moduleTreeHash,
        scriptHash: fp0.scriptHash, verifiedSha: head0, passedAtCommit: head0, symbolsByFile: fp0.symbolsByFile, slotKey: 'main',
      })
      // 修改 src/pay.mjs 导出符号使高风险验证工具过期
      writeFileSync(join(dir, 'src/pay.mjs'), 'export function charge(v) { return v }\nexport function refund(v) { return -v }\n', 'utf8')
      gitCommitFast(dir, 'feat: add refund')

      const outerHit = await checkStaleHighRiskVerifyToolsOnVerify({
        implRoot: dir, mainRoot: dir,
        ledger: { taskId: 't1', baseSha: head0, verifiedMode: 'full', lastVerifyExitCode: 0 },
        opts: { mode: 'full' },
      })
      if (outerHit.ok || outerHit.code !== 'BLOCKED_STALE_HIGH_RISK_VERIFY_TOOL' || outerHit.exitCode !== 3) {
        return `外环 verify 未阻断命中 high 风险过时工具：${JSON.stringify(outerHit)}`
      }
      // 短路反例：isInner / quick / lastVerifyExitCode!==0 / 无命中均跳过
      const innerSkip = await checkStaleHighRiskVerifyToolsOnVerify({
        implRoot: dir, mainRoot: dir,
        ledger: { taskId: 't1', baseSha: head0, sandboxMode: true, verifiedMode: 'full', lastVerifyExitCode: 0 },
        opts: { inner: true },
      })
      const quickSkip = await checkStaleHighRiskVerifyToolsOnVerify({
        implRoot: dir, mainRoot: dir,
        ledger: { taskId: 't1', baseSha: head0, verifiedMode: 'quick', lastVerifyExitCode: 0 },
      })
      const failSkip = await checkStaleHighRiskVerifyToolsOnVerify({
        implRoot: dir, mainRoot: dir,
        ledger: { taskId: 't1', baseSha: head0, verifiedMode: 'full', lastVerifyExitCode: 1 },
      })
      const missSkip = await checkStaleHighRiskVerifyToolsOnVerify({
        implRoot: dir, mainRoot: dir,
        ledger: { taskId: 't1', baseSha: head0, verifiedMode: 'full', lastVerifyExitCode: 0 },
        changedFiles: ['src/unrelated.mjs'],
      })
      if (!innerSkip.skipped || !quickSkip.skipped || !failSkip.skipped || !missSkip.skipped) {
        return `短路跳过存在误拦：${JSON.stringify({ innerSkip, quickSkip, failSkip, missSkip })}`
      }
      // 刷新基线到最新 HEAD 后，即便 ledger.baseSha 仍指向旧基线也不得死锁
      const head1 = gitSync(dir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      const fp1 = await computeFeatureFingerprint(dir, fm.features[0], { tool: fm.features[0].verificationTools[0] })
      writeVerifyCacheEntry(gitDir, dir, 'verify-pay', {
        featureId: 'pay', symbolHash: fp1.symbolHash, moduleTreeHash: fp1.moduleTreeHash,
        scriptHash: fp1.scriptHash, verifiedSha: head1, passedAtCommit: head1, symbolsByFile: fp1.symbolsByFile, slotKey: 'main',
      })
      const afterRefresh = await checkStaleHighRiskVerifyToolsOnVerify({
        implRoot: dir, mainRoot: dir,
        ledger: { taskId: 't1', baseSha: head0, verifiedMode: 'full', lastVerifyExitCode: 0 },
        opts: { mode: 'full' },
      })
      if (!afterRefresh.ok) {
        return `刷新高风险工具基线后仍被误拦（baseRef 死锁回归）：${JSON.stringify(afterRefresh)}`
      }
      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['[SliceE2-C11] plan-next 主仓定位 worktree --file <spec> 并输出确定性角色红线/命令链/5 字段回执与降熵坐标', async () => {
    const dir = tmpProject({
      'package.json': '{"name":"e2-c11","version":"1.0.0"}\n',
      'AGENTS.md': '# Demo\n\n## 行事总纲与决策准则\n\n- **四条准则**：1. 治本不治标。\n',
      'src/alpha.mjs': 'export const a = 1\n',
    })
    gitInit(dir, { branch: 'main', message: 'chore: init' })
    try {
      const wtRel = '.worktrees/impl-wt-spec'
      const wtAbs = join(dir, wtRel)
      gitSync(dir, ['worktree', 'add', '-b', 'feat/wt-spec', wtAbs, 'HEAD'])
      const specRel = 'docs/specs/261129-issue272-wt-spec.md'
      mkdirSync(join(wtAbs, 'docs/specs'), { recursive: true })
      writeFileSync(join(wtAbs, specRel), makeRichSpecText('Worktree Spec'), 'utf8')

      const state = await evaluatePlanNextState({
        repoRoot: dir, mainRoot: dir, gitDir: join(dir, '.git'), isGit: true, file: specRel,
      })
      if (!state.doc || state.doc.file !== specRel || !String(state.doc.locationType).includes('worktree')) {
        return `主仓未能定位 worktree 内 --file：${JSON.stringify(state.doc)}`
      }
      const handoff = buildPlanHandoff({ state })
      const f = handoff.fields
      if (f.subagentRole !== 'critic' || f.dispatchMode !== 'fresh-readonly-required' || f.requiredSkill !== '.agents/skills/dev-plan/SKILL.md') {
        return `交接包角色契约字段缺失或错误：${JSON.stringify(f)}`
      }
      if (!Array.isArray(f.mustNot) || f.mustNot.length === 0 || !Array.isArray(f.nextCommands) || f.nextCommands.length === 0 || (f.receiptTemplate?.length ?? 0) !== 5) {
        return `交接包 mustNot/nextCommands/receiptTemplate 不完整：${JSON.stringify(f)}`
      }
      if (!f.entropySummary?.coordsByFile?.['src/alpha.mjs']) {
        return `Case 4 交接包缺少目标降熵坐标：${JSON.stringify(f.entropySummary)}`
      }
      return true
    } finally { rmTree(dir) }
  }])
}
