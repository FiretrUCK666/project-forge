---
kind: spec
title: 结构降熵热点信号、高维治理重注入与视觉交互/功能地图保鲜闭环
status: implemented
tier: L3
created: 2026-11-29
updated: 2026-11-29
issue: 272
pr: null
branch: feat/deentropy-visual-freshness
owner: plan-slice-e2
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=crit-slice-e2-r2, round=1, sha=8749b6b6cdd7, summary=Round 2 independent critique passed: SPEC+Todo audit 0 errors; all 5 R1 Must Fixes (MF1 flow-lifecycle-hooks self-resolve/short-circuit/run--stale, MF2 camera ~120ms inI(0)/resize/k>2.2||k<0.4, MF3 sync approveSpec + CLI await syncVisualBrief + hasSubstantiveBriefContent, MF4 hooks --quiet + govern-audit quiet||changed skip + formatDeEntropyPoolLines in entropy-signals, MF5 handleSync single render + shouldWriteCache gitMeta/HEAD + detectNewCircularImports repoRoot single-file cycle) verified against source; 0 overlap with Slice E1 15 files; all tight files <=800L.)"
related_prd: null
related_todo: ../todo/261129-issue272-deentropy-visual-freshness-todo.md
high_risk_paths: [kit/skills/lib/static-analyzer.mjs, kit/skills/lib/static-gates-comment-hygiene.mjs, kit/skills/lib/visual-render-client.mjs, kit/skills/lib/visual-render-client-camera.mjs, kit/skills/lib/visual-render-assets.mjs, kit/skills/lib/visual-brief-sync.mjs, kit/skills/lib/feature-map.mjs, kit/skills/lib/plan-next.mjs, kit/skills/dev-plan/scripts/doc-plan.mjs, kit/skills/dev-plan/scripts/doc-plan-ops.mjs, kit/skills/dev-edit/scripts/edit-gate.mjs, kit/skills/dev-review/scripts/review-pack.mjs, kit/skills/dev-govern/scripts/govern-audit.mjs, kit/skills/dev-govern/scripts/govern-checks.mjs, kit/skills/dev-iterate/scripts/iterate-plan.mjs, kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs, kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs]
---

# 结构降熵热点信号、高维治理重注入与视觉交互/功能地图保鲜闭环 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented` |
| 规划级别 | `L3`（跨模块能力增强与门禁/视觉/保鲜闭环；未 `approved` 前不改业务代码） |
| 创建 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / Issue / PR | `feat/deentropy-visual-freshness` / #272 / 未关联 |
| 负责人 / 内审状态 | plan-slice-e2 / `passed` |
| 规划态 | `autonomous`（需求边界、公式、文件边界与 R1 内审修订均已明确，无未决歧义） |
| 关联 PRD / Todo | 无 / `docs/archive/todo/261129-issue272-deentropy-visual-freshness-todo.md` |

- **变更一句话**：建立单源纯计算的结构降熵热点与 5 语言 N 节点 Tarjan SCC 信号底座并按需注入 5 个既有研发节点，同步修复 Studio 视觉交互（Inspector 路径按钮切换、纯 GPU 缩放与交互防锁死、零横向溢出、Case 3/4 Brief 自动创建）、多页签架构图与跨语言源码注释保鲜闭环，以及 `doc-plan next --handoff` 规划/内审交接确定性。

## 系统变更全景

```mermaid
flowchart LR
  Git["Git历史与导入"] --> SA["static-analyzer"]
  SA --> ES["entropy-signals"]
  Sig["信号与功能地图"] --> ES
  ES --> N5["五节点按需注入"]
  DocEx["跨语言注释抽取"] --> FM["feature-map保鲜"]
  FM --> VTR["多页签架构图"]
  FM --> FV["flow verify联动"]
  Cam["GPU相机与样式"] --> UI["Studio交互闭环"]
  PN["plan-next交接"] --> Coord["协调者确定派单"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/static-analyzer.mjs` | 改造 | 单次 `git log` 过滤 `>30` 文件批量提交、计算跨模块隐性共变 `coChanges`、升级 `shouldWriteCache` 落盘 `gitMeta` 并提供 `<5ms` `cacheOnly: true` 零子进程读取 |
| `kit/skills/lib/entropy-signals.mjs` (new) | 新增 | 单源结构降熵纯计算与渲染库：`buildDeEntropyPool`（含 `feature-map` 业务域映射与 Top-5 `refactoringPool`）、`summarizeTargetEntropy` 与 `formatDeEntropyPoolLines` |
| `kit/skills/lib/static-gates-comment-hygiene.mjs` | 改造 | 将 `detectNewCircularImports` 升级为复用 `import-graph.mjs` + `doc-graph.mjs:findSccs` 的 5 语言 N 节点 Tarjan SCC 棘轮（含单文件修改闭合 3+ 节点环检测） |
| `kit/skills/dev-plan/scripts/doc-plan.mjs` | 改造 | 抽离 `critique-scope` 保持 `<= 800` 行；在 `approve` 出口后接 `await syncVisualBrief`（保 `approveSpec` 同步）并复用其 `showUserNotice`；完善 `next --file --handoff` |
| `kit/skills/dev-plan/scripts/doc-plan-ops.mjs` | 改造 | 承接 `runCritiqueScopeSubcommand`（Case 4 注入降熵）；`initDoc` 接入 Case 3/4 `createIfMissing: true` 自动创建 Living Visual Brief；保持 `approveSpec()` 同步签名不变 |
| `kit/skills/dev-edit/scripts/edit-gate.mjs` | 改造 | `pre-edit` 走 `cacheOnly: true`（`<5ms`）注入目标结构坐标与共变同伴提醒；验证阶段传 `repoRoot` 驱动 5 语言 N 节点 SCC 棘轮（覆盖单文件改码闭合多节点环） |
| `kit/skills/dev-review/scripts/review-pack.mjs` | 改造 | 为 `diff.hunkIndex` 附加紧凑坐标 `[lines, churn, fanIn, scc]` |
| `kit/skills/dev-review/scripts/review-context.mjs` | 改造 | 装配 `entropySummary`，仅在命中热点膨胀/新环/遗漏共变同伴时输出 2–4 行客观 `Structural Entropy Facts` |
| `kit/skills/dev-govern/scripts/govern-audit.mjs` | 改造 | 非 `--quiet` 且非 `--changed` 交互模式单源复用 `session-orient.mjs` 高维重注入并共享单次 `analysis` 输出 Top-5 `refactoringPool`；`--quiet` / `--changed` 保持高速跳过 |
| `kit/skills/dev-govern/scripts/govern-checks.mjs` | 改造 | 删除 L631-662 重复 `git log`，消费上层共享 `analysis` 或 `static-analyzer` 单源热点数据 |
| `kit/skills/dev-govern/scripts/govern-state.mjs` | 改造 | 薄调用 `formatCoordinatorRehydrationBlock` 与 `entropy-signals.mjs:formatDeEntropyPoolLines`（净增 `<= 6` 行，严守 `<= 780L`） |
| `kit/skills/dev-iterate/scripts/iterate-plan.mjs` | 改造 | 为无测试覆盖的高熵热点赋予 `source: 'deentropy-hotspot'` 优先补测权 |
| `kit/skills/lib/visual-render-client.mjs` | 改造 | 统一 Inspector `路径(R)` 按钮为 `data-act="toggle-route"`，删除 `act === 'start-route' ? 1 :` 硬锁分支 |
| `kit/skills/lib/visual-render-client-camera.mjs` | 改造 | 删除 `220ms` `aCm -> cVb` 同步重写 `<svg viewBox>`；平移与 `0.4x-2.2x` 缩放全程走 `.pf-svg-host` GPU 合成，补齐 `~120ms` 仅清 `inI(0)` 防锁死、`resize` 同步与 `stC` 阈值提交 |
| `kit/skills/lib/visual-render-assets.mjs` | 改造 | `.pf-inspector` 与内部标题/描述/头部加 `overflow-x: hidden` 与断词换行；排查并剥离画布热路径高开销滤镜/阴影 |
| `kit/skills/lib/visual-brief-sync.mjs` | 改造 | 补齐 `goals` 参数与从 `file` 抽取内容，仅在 `hasSubstantiveBriefContent` 为真时才落盘并发 `[SHOW USER]`（杜绝空壳写盘与误发） |
| `kit/skills/lib/module-doc-extract.mjs` (new) | 新增 | 跨语言源码注释（JavaDoc/JSDoc/Python/Rust/Go/SQL/README）首句抽取与机械路径占位描述检测单源 |
| `kit/skills/lib/feature-map.mjs` | 改造 | 预填/增量合并优先用源码注释说明替代机械路径占位，绝不覆盖既有人工/AI 业务描述 |
| `kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs` | 改造 | L53-55 `handleSync` 避免双跑 2x 渲染（透传 `renderArchitectureMap: false` 至 `generateRepoMap` 后单次调用 `await renderArchitectureMapAsync(workRoot)`） |
| `kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs` | 改造 | L268 `clean --confirm` 改走 `await renderArchitectureMapAsync(workRoot)`；`audit` 检出残留机械路径占位描述 |
| `kit/skills/dev-verify-tools/scripts/verify-tools.mjs` | 改造 | L370 `create --promote` 改走 `await renderArchitectureMapAsync(workRoot)` |
| `kit/skills/dev-explore/scripts/repo-map.mjs` | 改造 | L416 `--write-feature-map` 改走 `await renderArchitectureMapAsync(root)` 并支持可选 `renderArchitectureMap` 开关防 `handleSync` 双跑 |
| `kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs` | 改造 | `reconcile` 联动检出 `docs/feature-map.json` 残留机械路径占位描述 |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 改造 | `start` Case 3/4 传 `createIfMissing: true`；L550 调 `govern-audit.mjs` 补 `--quiet`；外环 `verify` 自解析 `gitDir`/`isInner`/`mode`/`lastVerifyExitCode`/`diff` 精准阻断命中 `high` 风险过时工具 |
| `kit/skills/lib/plan-next.mjs` | 改造 | 支持主仓解析 worktree 内 `--file <spec>`，机械补齐规划/内审子代理交接包角色边界、命令链、回执模板与降熵坐标 |
| `scripts/dev/fixtures-deentropy-visual-freshness.mjs` (new) | 新增 | Slice E2 正反双向行为断言（含 Chrome CDP 真浏览器实证断言） |
| `scripts/dev/injections-data-deentropy-visual-freshness.mjs` (new) | 新增 | Slice E2 核心门禁与交互修复的故障注入复验条目 |

## 一、背景与边界声明

- **要改什么**：
  1. 补齐跨语言零误报的结构降熵热点、隐性共变与 5 语言 N 节点 Tarjan SCC 单源计算引擎，并按需接入 `doc-plan` / `edit-gate` / `review-pack` / `govern-audit` / `iterate-plan` 五个既有节点；
  2. 修复 Studio 视觉交互 4 处可复现缺陷（Inspector `路径(R)` 二次点击无响应、`220ms` 同步重写 `<svg viewBox>` 缩放掉帧、Inspector 横向溢出、直接走 `doc-plan init`/`approve`/`flow start` 漏建 Living Visual Brief）；
  3. 根治 `verify-tools sync`/`clean` 洗掉多页签架构图的降级漂移、用跨语言源码注释说明替代机械路径占位，并闭合外环 `flow verify` 对命中 `high` 风险过时验证工具的阻断链路；
  4. 完善 `doc-plan.mjs next --file <spec> --handoff` 跨 worktree 定位与规划/内审子代理交接包确定性。
- **不改什么（严守并行 Slice E1 文件边界）**：
  - 严禁触碰并行切片 Slice E1 归属的 15 个文件：`kit/skills/lib/plan-sync.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/lib/issue-template-hydrate.mjs`、`kit/skills/lib/issue-quality.mjs`、`kit/skills/lib/doc-comments.mjs`、`kit/skills/lib/review-comment-render.mjs`、`kit/skills/dev-review/scripts/review-sync.mjs`、`kit/skills/lib/platform-providers.mjs`、`kit/skills/lib/local-issues.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-flow/scripts/flow-start-helpers.mjs`、`kit/skills/lib/empirical-artifacts.mjs`、`kit/skills/lib/cli.mjs`。
  - 不修改 `AGENTS.md` 受管内容（零契约字节膨胀），不修改 `kit/skills/lib/handoff-package.mjs`（零交接包膨胀），不新增任何第 9 个 skill 目录。
  - 严禁将 `doc-plan-ops.mjs:approveSpec()` 改为异步函数（`scripts/dev/fixtures-conv-s1.mjs` 等 10+ 处夹具同步调用 `approveSpec()`）。
  - 保持既有故障注入补丁锚点原样兼容：`I1001`（`static-analyzer.mjs` `isCacheEntryFresh`）、`I1021`（`visual-render-assets.mjs` `.pf-canvas-stage` 行）、`I1135`（`visual-brief-sync.mjs` `[SHOW USER]` 架构图行）、`I1140`（`visual-render-client-camera.mjs` 指数缩放行）。
- **本期不做**：
  - 不引入任何第三方 AST/解析器/浏览器依赖（全链仅 Node 18+ `node:*` 内置模块，Chrome CDP 仅在自用层 `scripts/dev/` 探测本机浏览器或通过环境变量配置执行真机实证）；
  - 不做语义正则猜测业务含义或 LLM 摘要改写（模块说明仅取真实源码注释/README 首句）；
  - 不改 `kit/skills/lib/visual-render-svg.mjs` 首屏布局几何算法与 `schemaVersion = 3` JSON 协议破坏性字段。
- **复用既有模块**：
  - `kit/skills/lib/doc-graph.mjs` 的 `findSccs`（Tarjan 强连通分量单源）；
  - `kit/skills/lib/import-graph.mjs` 的 `extractImportsForArch`、`expandImportCandidates`、`resolveLocalImportTarget`、`buildDirFileIndex`、`resolveWorkspaceImportContext`（5 语言静态导入单源）；
  - `kit/skills/lib/signals.mjs` 的 `readSignalsJsonl`、`resolveGovernStateDir`、`isActionableSignalCodeTarget`；
  - `kit/skills/lib/session-orient.mjs` 的 `buildCoordinatorRehydration`、`formatCoordinatorRehydrationBlock`；
  - `kit/skills/lib/architecture-map.mjs` 的 `renderArchitectureMapAsync`；
  - `kit/skills/lib/visual-brief-store.mjs` 的 `hasSubstantiveBriefContent`、`resolveBriefTargetKey`、`sanitizeBriefKey`；
  - `kit/skills/lib/visual-brief-doc-extract.mjs` 的 `extractPlanDocProjection`；
  - `kit/skills/lib/feature-map.mjs` 的 `findAffectedFeatures`、`evaluateToolStaleness`、`readFeatureMapSafe`；
  - `kit/skills/lib/git-fast.mjs` 的 `resolveCommonGitDir`、`readHeadFast`、`resolveGitDirFast`；
  - `kit/skills/lib/profile.mjs` 的 `readAgentsPrincipleLines`。
- **架构基线关系**：严格遵循 `docs/TDD.md` 四层单向 DAG 与 `AGENTS.md` `arch-rules`（`kit/**` 仅引用 `kit/skills/lib/` 与 `node:*`）；已验证 `import-graph.mjs` 与 `doc-graph.mjs` 均不传递依赖 `static-gates-comment-hygiene.mjs`，且新建 `entropy-signals.mjs` 与 `module-doc-extract.mjs` 均为严格无环分层节点（`SCC = 0`）。所有改动 `.mjs` 单文件严格保持 `<= 800` 行。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **`kit/skills/lib/static-analyzer.mjs`（现 647L，预计 ~720L）**
   - 常量：`export const MAX_COCHANGE_COMMIT_FILES = 30`、`export const COCHANGE_MIN_SHARED = 4`、`export const COCHANGE_MIN_RATIO = 0.5`。
   - `parseGitHistoryOutputs(logRes, tagRes)`：在单次 `git log` 解析流中按 `__PF_C__` 分组收集单提交改动文件集合 `curFiles`；当 `curFiles.size > MAX_COCHANGE_COMMIT_FILES` 时跳过该大批量提交的 `churn` 累加与共变对统计，并记录 `skippedBulkCommits`；`merges` 仍按提交头正常记录。对 `curFiles.size <= 30` 的提交，统计每文件有效提交数 `commitCounts` 及无序文件对 `(a, b)`（`a < b`）的共现次数 `pairCounts`。
   - `finalizeAnalysisGraph` 新增产出 `coChanges` 数组：仅保留双方均在 `fileSet` 内、均非测试/夹具/排除路径、且在静态导入图 `edges` 中无任一方向直连边（`!directImport`）的跨文件对，满足 `shared >= 4 && ratio >= 0.5`（确定性对称比率 `ratio = Number((shared / Math.max(commitsA, commitsB)).toFixed(3))`，消除高频入口文件偶然共现误报），按 `shared` 降序、`ratio` 降序排列，单仓有界保留前 100 对：`{ a, b, shared, ratio, commitsA, commitsB }`。
   - **缓存升级与落盘守卫（修复旧缓存永不落盘 `gitMeta`）**：`loadAnalysisCache` 同时返回 `gitMeta`；`shouldWriteCache`（现 L463）除既有 `misses > 0 || recovered || !existed || prevKeysCount !== nextKeysCount || hasExcludedPrevKeys` 外，额外纳入 `needGitMetaWrite = Boolean(isGit && includeGitChurn && (!cacheState.gitMeta || cacheState.gitMeta.headSha !== currentHeadSha))`，并在 `serializeBoundedCache` 保留可选顶层字段 `gitMeta: { headSha, churn, coChanges, skippedBulkCommits, cachedAt }`（`ANALYSIS_CACHE_SCHEMA_VERSION = 3` 向后兼容），确保已有热缓存仓（即便 `misses === 0`）也能立即落盘并在 HEAD 变化时刷新 `gitMeta`。
   - 缓存直读模式：`analyzeRepoStaticSync(repoRoot, { cacheOnly = false, ... })` 与导出 `readAnalysisCacheOnlySync(repoRoot, { cacheRoot = null })`：当 `cacheOnly: true` 时仅读取 `<gitCommonDir>/project-forge-flow/analysis-cache.json`（零 `git` 子进程、零目录遍历、零写盘），用缓存内 `files` + 可选 `gitMeta` 内存重建 `{ nodes, edges, coupling, cycles, churn, coChanges, cacheHit: true }`，耗时 `< 5 ms`；缓存缺失时安全返回 `{ cacheHit: false, nodes: [], edges: [], coupling: {}, cycles: [], churn: {}, coChanges: [] }`。

2. **`kit/skills/lib/entropy-signals.mjs` (new，预计 ~310L)**
   - `computeEntropyScore({ churn = 0, fanIn = 0, lines = 0, inCycle = false, repeatSignals = 0, coChangeCount = 0 })`：
     - `activity = churn + repeatSignals`；当 `activity < 2` 时直接返回 `{ score: 0, active: false, activity }`，保证稳定老代码（哪怕大文件高入度但长期未改）零误报。
     - 活跃文件评分：`base = churn * (1 + Math.log2(1 + fanIn))`；结构加权：`score = Number((base + repeatSignals * 2.5 + (inCycle ? 6 : 0) + Math.min(coChangeCount, 5) * 1.5 + (lines > 800 ? 4 : 0)).toFixed(2))`。
   - `buildDeEntropyPool(repoRoot, { analysis = null, cacheOnly = false, featureMap = null, signals = null, mainRoot = repoRoot, gitDir = null, isGit = true, topN = 5 } = {})`：
     - 统一消费传入的 `analysis`（或按需 `analyzeRepoStaticSync(repoRoot, { cacheOnly })`）、`readSignalsJsonl(..., { codeOnly: true, repoRoot })` 与 `readFeatureMapSafe(repoRoot)`；
     - 排除测试/夹具/工具文件与 `activity < 2` 稳定文件，映射每条热点回真实 `feature-map` 域（`domain`、`featureId`、`featureName`），按 `score` 降序输出 `refactoringPool`（前 `topN` 条，默认 5）及 `byFile` 索引表。
   - `summarizeTargetEntropy(repoRoot, targetFiles = [], { analysis = null, cacheOnly = false, diffAddedByFile = null, baseCycles = null, mainRoot = repoRoot, gitDir = null, isGit = true } = {})`：
     - 为每个目标代码文件计算紧凑四元组坐标 `coords: [lines, churn, fanIn, scc]`（`scc` 为所属 SCC 节点数，不在环内为 `0`）；
     - 识别 3 类纯客观事实信号：
       1. `HOTSPOT_EXPANSION`：目标文件 `active === true` 且（`score >= 8` 或 `lines >= 730`）且处于修改/净增行状态；
       2. `NEW_SCC_CYCLE`：目标文件落入新增 SCC 环（`scc >= 2` 且未在 `baseCycles` 中以同/超集存在）；
       3. `MISSED_COCHANGE_COMPANION`：目标文件存在 `coChanges` 隐性共变同伴 `peer` 且 `peer` 未出现在本次 `targetFiles` 中。
     - 生成 `factsLines`（仅在命中上述任一信号时产出 2–4 行客观事实文本；全无命中时返回空数组 `[]`，不制造任何噪声）。
   - `formatDeEntropyPoolLines(refactoringPool = [])`：将 Top-5 `refactoringPool` 格式化为紧凑可读文本行供 `govern-state.mjs` 薄调用，避免膨胀紧文件 `govern-state.mjs`（771L）。

3. **5 个既有节点按需注入契约**
   - **(a) `doc-plan.mjs` + `doc-plan-ops.mjs`（Case 4 `critique-scope`）**：将 `critique-scope` 子命令逻辑抽入 `doc-plan-ops.mjs:runCritiqueScopeSubcommand`（使 `doc-plan.mjs` 从 789 行降至 ~745 行）；仅当目标文档为 Case 4（`kind === 'spec'` 或 `tier === 'L3'` 或 `case >= 4`，排除 Case 1–3 与 `tdd`）时，用 `extractDocPaths(scopeText)` 调用 `summarizeTargetEntropy`，在 JSON 附加 `entropySummary`、文本模式附加目标坐标与遗漏共变同伴提醒。
   - **(b) `edit-gate.mjs` + `static-gates-comment-hygiene.mjs`**：
     - `edit-gate.mjs` `--mode pre-edit` 调用 `summarizeTargetEntropy(workTreeRoot, checkedFiles, { cacheOnly: true, ... })`（严格 `< 5 ms`，零 `git log`），在 JSON 暴露 `entropySummary`、文本模式仅在命中信号时附加 1–3 行提醒。
     - `static-gates-comment-hygiene.mjs:detectNewCircularImports({ changedFilesMap, baseTextMap, repoRoot = null, workspaceCtx = null })` 升级为 5 语言（JS/TS、Python、Go、Java/Kotlin、Rust）N 节点 Tarjan SCC 棘轮：
       - **消除单文件漏检**：仅当 `!repoRoot && changedFilesMap.size < 2` 时才早退；当传入 `repoRoot` 时（`edit-gate.mjs` 验证态始终传 `repoRoot: workTreeRoot`），即使用户本次只修改了 **1 个文件**（例如既有 `A -> B -> C`，本次单改 `C` 增加 `C -> A` 闭合 3 节点环），也通过复用 `import-graph.mjs` 按需遍历从变更文件出发的可达静态导入闭环（优先读盘/同仓邻接文件，零全仓阻塞）构建局部有向图，并以 `changedFilesMap` 覆盖当前态、`baseTextMap` 覆盖基线态；
       - 复用 `doc-graph.mjs:findSccs` 计算当前图与基线图的全部强连通分量；对任一当前 SCC（`|comp| >= 2`，含 3+ 节点环 `A -> B -> C -> A`），若基线图中不存在包含其全部节点（或完全相同节点集）的 SCC，则输出 `ruleId: 'edit.circular-import'` 阻断项（保留 `file`、`line`、`peerFile`、`peerLine` 兼容字段，新增 `cycleNodes: string[]`）。
   - **(c) `review-pack.mjs` + `review-context.mjs` + `review-gates.mjs`**：
     - `assembleReviewContext` 调用 `summarizeTargetEntropy` 生成 `entropySummary`；
     - `review-pack.mjs` 将 `coords: [lines, churn, fanIn, scc]` 附加到 `diff.hunkIndex` 对应代码条目；
     - `formatReviewContextLines` 仅当 `entropySummary.factsLines.length > 0` 时输出 `  Structural Entropy Facts:` 2–4 行客观事实，干净 diff 零输出。
   - **(d) `govern-audit.mjs` + `govern-checks.mjs` + `govern-state.mjs` + `flow-lifecycle-hooks.mjs:550`**：
     - `flow-lifecycle-hooks.mjs:550` 调用 `govern-audit.mjs` 的参数从 `['audit', '--changed', '--json']` 补齐为 `['audit', '--changed', '--quiet', '--json']`，保证 `finalize`/`verify` 自动化钩子始终走高速静音通道；
     - `govern-audit.mjs` 仅在 `!opts.quiet && !opts.changed` 且处于交互治理模式（`audit` / `reconcile` / `plan`）时，执行**单次** `analyzeRepoStatic(workTreeRoot, { useCache: true })`（同时透传给 `auditFilesStreaming` 供 `govern-checks.mjs` 复用，以及透传给 `buildDeEntropyPool` 零重复扫仓），并调用 `buildCoordinatorRehydration(mainRoot, { profile: devProfile })` 输出 `rehydration` 与映射回真实 `feature-map` 业务域的 Top-5 `refactoringPool`；当 `opts.quiet || opts.changed` 时直接跳过全仓 `analysis`、`refactoringPool` 与 `rehydration`；
     - 删除 `govern-checks.mjs` L631-662 重复 `git log -n 60 --name-only` 块，改为优先消费 `opts.analysis?.churn`（单独直调 `auditHygiene` 未传 `analysis` 时兜底调 `analyzeRepoStatic(workRoot, { useCache: true })` 单源）触发 `hygiene.god-file-churn-escalation`；
     - `govern-state.mjs:formatTextReport` 仅追加 `<= 6` 行薄调用 `formatCoordinatorRehydrationBlock` 与 `formatDeEntropyPoolLines`（保 `govern-state.mjs <= 780L`）。
   - **(e) `iterate-plan.mjs`**：在 `!focus` 自动补测规划中调用 `buildDeEntropyPool(repoRoot, { isGit, gitDir, topN: 8 })`；对未在 `feature-map.testRefs` 与 `testFiles` 命中测试覆盖的高熵热点注入 `source: 'deentropy-hotspot'` 候选（优先级 `88 + Math.min(10, Math.round(score / 5))`，位于 `cross-feature-flow`/`feature-map-gap` 同梯队、高于通用 `recent-change`）。

4. **视觉交互、纯 GPU 缩放相机、Inspector 零溢出与 Living Visual Brief 自动创建**
   - `kit/skills/lib/visual-render-client.mjs`：L66 改为 `data-act="toggle-route"`；L126 改为仅判断 `act === 'toggle-route'` 并执行 `S.rm=!S.rm;S.rs=S.rm?cS():'';S.rn='';S.rp=[];sUi();`（彻底移除 `act==='start-route'?1:`）。
   - `kit/skills/lib/visual-render-client-camera.mjs`（补齐去 `220ms viewBox` 后的 3 处防锁死/防漂移闭环）：
     - 移除滚轮/平移热路径中的 `220ms` `aCm -> cVb` 定时重写 `<svg viewBox>`；平移与常规缩放区间（`sMt` 比例 `k = m1.sc / m0.sc` 在 `[0.4, 2.2]` 内）全程保持 `<svg viewBox>` 锁定在 `c.cvb` 走 `.pf-svg-host` GPU `translate3d + scale` 合成（`apPv`）；
     - **(a) 滚轮释放交互锁防抖（`~120ms`，绝不改 `viewBox`）**：`schedVb` 设 `inI(1)` 屏蔽热路径 `pointer-events`；由于滚轮事件无 `pointerup`，新增轻量防抖定时器 `iTm`（`~120ms`）在滚轮停止后仅执行 `inI(0)` 恢复点击与悬停，**不触发 `cVb` 也不修改 `<svg viewBox>`**；仅当 `k > 2.2 || k < 0.4` 时额外挂 `>= 450ms` 真静止重提交定时器调用 `cVb(id)` 保持超放大清晰度；
     - **(b) `resize` 同步重算（防缩窗漂移与拖卡错位）**：`ON(W,'resize',...)` 在 `invRc()` 后对当前活跃 Tab 若存在非恒等 GPU `transform`（`c.vb` 与 `c.cvb` 不等）立即重算 `apPv(S.d)`（或安全同步 `cVb(S.d)`），确保窗口缩放后视口对齐且卡片拖拽坐标零偏移；
     - **(c) `stC` 收敛与 `endP` 清锁**：`stC` 动画收敛时一律清 `inI(0)`，并按 `sMt` 比值 `k = m1.sc / m0.sc` 判定：仅当 `k > 2.2 || k < 0.4`（兼容 `fCm` 变比聚焦与 `5x -> ftC` 适配全图）时调用 `cVb(id)`，否则保留 GPU `transform` 不重排 SVG；`endP` 结束平移同样仅清 `inI(0)` 保持 GPU 合成；`mkSvg()` 导出 `.svg`/`.png` 前继续调用 `cVb(S.d)` 确保导出矢量坐标精确；
     - 完整保留 `I1140` 补丁行与 `[S3Visual-C9]` 契约锚点（`deltaMode`、`Math.exp`、`prefers-reduced-motion`、`blur`、`wheelMode`、`schedVb`、`translate3d(`）。
   - `kit/skills/lib/visual-render-assets.mjs`：
     - L65 `.pf-inspector` 增加 `overflow-x:hidden`；为 `.pp-header`、`.pp-eyebrow`、`.pp-title`、`.pp-desc`、`.mono-id`、`.pp-section` 增加 `min-width:0;overflow-wrap:anywhere;word-break:break-word`（`.pp-eyebrow` 内 `.mono-id` 设 `min-width:0;flex:1 1 auto`，右侧 `.pf-controls` 维持 `flex-shrink:0`）；
     - 经 Chrome CDP 排查并剥离画布/SVG 热路径高开销 `<filter>` / `feDropShadow` / 重阴影，严守 `I1021` 补丁行且零静态 `will-change: transform`。
   - `kit/skills/lib/visual-brief-sync.mjs` + `doc-plan-ops.mjs` + `doc-plan.mjs` + `flow-lifecycle-hooks.mjs`（保持 `approveSpec()` 同步并严守空壳守卫）：
     - `visual-brief-sync.mjs` 补齐 `goals = undefined` 参数；当 `file` 传入且 `!existing && createIfMissing` 时，同步读取 `file` 并复用 `extractPlanDocProjection` 抽取文档标题、`goals`（变更一句话/标题）、`scopeFiles` 与 `affectedFeatures`；**落盘前先校验候选载荷 `hasSubstantiveBriefContent(candidateSidecar)`**，若为假（纯空壳）则**直接短路不写盘、不发 `[SHOW USER]`**（返回 `{ ok: true, skipped: true, reason: 'empty-brief-shell', summary: null, showUserNotice: null }`），若为真才调用 `upsertVisualBrief` 落盘并在命中里程碑（含新增 `'start'` 仅当 `case >= 3`）时产出 `showUserNotice`。
     - `doc-plan-ops.mjs:initDoc`：对 Case 3/4（非 `tdd`，且 `caseType >= 3` 或 `kind` 为 `pair`/`all`/`spec`/`prd` 或关联 `relatedSpec` 的 `todo`），若 `migrateVisualBriefOnInit` 返回 `null`，调用 `await syncVisualBrief({ mainRoot, workRoot: writeRoot, stage: 'init', file: primary.file, taskId: effTaskId, title, goals: title ? [title] : [], createIfMissing: true })` 并回传 `visualBrief` 与 `showUserNotice`；`doc-plan.mjs:267` 直接复用 `res.showUserNotice`（禁止绕过空壳守卫私自 `formatShowUserNotice`）。
     - `doc-plan-ops.mjs:approveSpec`：**严禁改为 `async`**，保持同步签名与全部 10+ 同步夹具 100% 兼容；`doc-plan.mjs:640-690` 的 `approve` CLI 出口在同步 `approveSpec()` 返回后，紧接调用 `await syncVisualBrief({ mainRoot, workRoot: repoRoot, stage: 'approve', file: res.file, taskId: taskKey ?? null, createIfMissing: isCase3Or4 })`，并将结果赋给 `res.visualBrief` 与 `res.showUserNotice`（彻底消除 `doc-plan.mjs:682` 绕过空壳守卫风险）。
     - `flow-lifecycle-hooks.mjs:runLifecycleVisualBriefHook`：`stage === 'start'` 且 `Number(ledger?.caseType ?? 0) >= 3` 时传入 `createIfMissing: true`、`title: ledger?.title || ledger?.slug || taskId`、`goals: ledger?.title ? [ledger.title] : undefined`；Case 1/2 保持 `createIfMissing: false`。

5. **跨语言源码注释模块说明抽取与 `verify-tools` / `flow verify` 保鲜闭环**
   - **杜绝 `verify-tools sync` 双跑 2x 渲染**：
     - `kit/skills/dev-explore/scripts/repo-map.mjs:416`：`generateRepoMap(root, { writeFeatureMap = false, renderArchitectureMap = true, ... })` 在 `writeFeatureMap && renderArchitectureMap` 时改用 `await renderArchitectureMapAsync(root)`；
     - `kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs:53-55`：`handleSync` 调用 `generateRepoMap(workRoot, { writeFeatureMap: !opts['dry-run'], renderArchitectureMap: false })`，随后仅在 L55 **单次**调用 `await renderArchitectureMapAsync(workRoot)`（消除 L53 与 L55 双跑 2x 渲染开销）；
     - `kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs:268`（`clean --confirm`）与 `kit/skills/dev-verify-tools/scripts/verify-tools.mjs:370`（`create --promote`）同步改用 `await renderArchitectureMapAsync(workRoot)`。
   - `kit/skills/lib/module-doc-extract.mjs` (new，预计 ~170L)：
     - `extractModuleDocSummary(repoRoot, filePaths = [])`：按优先级读取目标模块首文件注释（JavaDoc/JSDoc `/** ... */`、Python 首行 `"""..."""`/`'''...'''`、Rust `//!`/`///`、Go `package` 前导 `//`、SQL `COMMENT ON ... IS '...'` / 前导 `--`），无源码注释时兜底读同目录 `README.md` 首段实质句；剥离 `@generated`/SPDX/Copyright/装饰符，截取首句（`<= 120` 字符）并保留真实代码标识符。
     - `isMechanicalPlaceholderDescription(text)`：精准识别 `[job|route|ui|cli] <Name> (<path>)`、`<name> 主入口 (<path>...)`、`<name> 运行态入口/模块（<path>）` 等机械路径占位。
   - `kit/skills/lib/feature-map.mjs`：`prefillFeatureMapFromRepoMap` 生成默认流描述时优先用 `extractModuleDocSummary` 产出 `<摘要> (<path>)`；`mergeFeatureMapIncremental` 仅在现有条目全为机械占位且新提取出非占位源码说明时才升级，绝不覆盖人工/AI 已写业务描述。
   - `verify-tools-audit.mjs` 与 `govern-checks-hygiene.mjs`（`runReconcileVerifyToolsAudit`）：扫描 `docs/feature-map.json` 所有 feature 的 `businessFlows`/`description`，检出残留机械路径占位描述并产出 `placeholderDescriptions` 与 `docs.feature-map-placeholder-desc` 告警。
   - `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`（**零触碰 `flow-lifecycle.mjs` 自闭合防误拦与防死锁**）：
     - 新增 `checkStaleHighRiskVerifyToolsOnVerify({ implRoot, mainRoot, gitDir = null, ledger, opts = {}, changedFiles = null })` 并挂入 `runLifecycleGovernHook` `stage === 'verify'`；
     - **自解析与三态短路**：钩子内自行通过 `resolveCommonGitDir(mainRoot || root)` 解析 `effGitDir`（避免 `gitDir = null` 致 `verify-state.mjs:54` 错读 `tmpdir`）；通过 `isInnerVerifyMode(ledger, opts)`、`verifyMode = String(ledger?.verifiedMode || opts.tier || opts.mode || '').toLowerCase()` 与 `lastExit = Number(ledger?.lastVerifyExitCode ?? 0)` 判定——凡 `isInner || verifyMode === 'quick' || lastExit !== 0` 直接短路返回 `{ ok: true, skipped: true }`（不阻断内环沙箱、快测迭代或已失败的主校验）；
     - 复用同一次 `gitDiffNameStatusZ` + `gitStatusPorcelainZ` 收集 `changedFiles`（与 `checkArchitectureMapSyncOnVerify` 共享，零重复 git 子进程），通过 `findAffectedFeatures(fm.data, changedFiles)` 仅过滤出受命中的 `tool.riskLevel === 'high'` 工具；无命中时直接 O(1) 返回 `{ ok: true, skipped: true, reason: 'no-matched-high-risk-tools' }`；
     - 对命中的 `high` 风险工具调用 `evaluateToolStaleness({ repoRoot: root, gitCommonDir: effGitDir, mainRoot, feature, tool, baseRef, changedFilesSet, skipFingerprintOnUnbaselined: true })`，发现 `status === 'stale' || status === 'missing-script'` 即以 `BLOCKED_STALE_HIGH_RISK_VERIFY_TOOL`（退出码 `EXIT.FACT = 3`）阻断；当存在多个过期工具或包含 `verify-tools-self-audit` 时，修复指引输出 `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs run --stale`（避免自检死锁），单常规工具输出 `... run --tool <id>`。

6. **协调者规划交接确定性（`kit/skills/lib/plan-next.mjs` + `doc-plan.mjs`）**
   - 修复 `plan-next.mjs:resolveExplicitDoc`：在 `[repoRoot, mainRoot]` 找不到 `--file <spec>` 时，回查 `indexPlanDocs(..., { includeWorktrees: true })` 按规范相对路径精确命中位于 `.worktrees/impl-*` 内的规划文档，避免主仓并发多切片串台。
   - 升级 `plan-next.mjs:buildPlanHandoff`：机械注入 `subagentRole`、`dispatchMode`（`resume-or-spawn` / `fresh-readonly-required` / `human-decision` / `coordinator-only`）、`requiredSkill`（如 `.agents/skills/dev-plan/SKILL.md`）、`mustNot[]` 角色红线清单、面向子代理的精确命令链 `nextCommands[]`、标准 5 字段回执模板 `receiptTemplate`、`AGENTS.md` 高维原则锚点（复用 `readAgentsPrincipleLines`）以及 Case 4 目标降熵坐标（`cacheOnly: true`）。

### 数据与状态变更

- `<gitCommonDir>/project-forge-flow/analysis-cache.json`：保持 `ANALYSIS_CACHE_SCHEMA_VERSION = 3` 向后兼容，新增可选顶层字段 `gitMeta: { headSha, churn, coChanges, skippedBulkCommits, cachedAt }`，由 `shouldWriteCache` 检测缺失或 `headSha` 变化时自动落盘升级；旧缓存无此字段时 `cacheOnly: true` 优雅降级返回空 `coChanges`。
- 无仓库内新增持久化文件；Living Visual Brief 仍落在仓外 `<gitCommonDir>/project-forge-flow/briefs/`。

### 异常、回退与安全边界

- **非 Git / Unborn HEAD / 浅克隆 / 缓存缺失**：`static-analyzer.mjs` 与 `entropy-signals.mjs` 全链路 Fail-Soft，返回空 `coChanges: []` / `refactoringPool: []` 绝不中断 `doc-plan` / `edit-gate` / `review-pack` / `govern-audit` / `iterate-plan`。
- **缓存读写并发与损坏恢复**：沿用 `static-analyzer.mjs` 既有 `withFileLockSync` + `writeAtomic` + `MAX_ANALYSIS_CACHE_BYTES` 边界。
- **空壳保护与静默降级**：`syncVisualBrief` 落盘前先核验 `hasSubstantiveBriefContent`，杜绝空壳写盘及 `[SHOW USER]` 误发；`doc-plan.mjs` `init`/`approve` 统一复用 `syncVisualBrief` 结果。
- **单文件 800 行预算核账**：全部改动紧文件逐一预留余量——`doc-plan.mjs`（789L -> ~745L via 抽离 `critique-scope` 到 `doc-plan-ops.mjs`）、`govern-checks.mjs`（781L -> ~755L via 删除重复 `git log`）、`govern-state.mjs`（771L -> ~776L via 将 `formatDeEntropyPoolLines` 下沉至 `entropy-signals.mjs`）、`edit-gate.mjs`（750L -> ~772L）、`flow-lifecycle-hooks.mjs`（724L -> ~778L）、`feature-map.mjs`（719L -> ~745L）、`review-pack.mjs`（700L -> ~712L）、`govern-audit.mjs`（677L -> ~718L）。

### 实现顺序

1. **Wave A（L2/L3 纯计算底座）**：升级 `kit/skills/lib/static-analyzer.mjs`（bulk 过滤 + `coChanges` + `shouldWriteCache` `gitMeta` + `cacheOnly`），新建 `kit/skills/lib/entropy-signals.mjs`（含 `formatDeEntropyPoolLines`）与 `kit/skills/lib/module-doc-extract.mjs`，升级 `kit/skills/lib/static-gates-comment-hygiene.mjs`（5 语言 N 节点 Tarjan SCC 棘轮，含单文件改码闭合多节点环）。
2. **Wave B（5 节点降熵注入 + 协调者交接）**：按序接入 `doc-plan.mjs`/`doc-plan-ops.mjs`、`plan-next.mjs`、`edit-gate.mjs`、`review-context.mjs`/`review-pack.mjs`、`govern-checks.mjs`/`govern-audit.mjs`/`govern-state.mjs`（单次 `analysis` 共享、`--quiet`/`--changed` 跳过）、`iterate-plan.mjs`。
3. **Wave C（视觉交互、GPU 相机、Inspector 溢出与 Brief 自动创建）**：修改 `visual-render-client.mjs`、`visual-render-client-camera.mjs`（补 `~120ms` 清 `inI(0)`、`resize` 同步与 `stC` 阈值提交）、`visual-render-assets.mjs`、`visual-brief-sync.mjs`（补 `goals`/读 `file`/落盘前空壳守卫），同步接通 `doc-plan` `init`/`approve`（保 `approveSpec` 同步）与 `flow-lifecycle-hooks.mjs` `start`。
4. **Wave D（多页签保鲜、注释描述闭环与 `flow verify` 联动）**：升级 `repo-map.mjs`（加 `renderArchitectureMap` 开关）、`verify-tools-render.mjs`（单次 `renderArchitectureMapAsync`）、`verify-tools-audit.mjs`、`verify-tools.mjs`、`feature-map.mjs`、`govern-checks-hygiene.mjs`、`flow-lifecycle-hooks.mjs`（L550 补 `--quiet` + 外环 `verify` 自解析短路与 `BLOCKED_STALE_HIGH_RISK_VERIFY_TOOL`）。
5. **Wave E（装配、架构文档、双向夹具、故障注入与 Chrome CDP 真机实证）**：运行 `node scripts/equip.mjs .`、更新 `docs/TDD.md` / `docs/feature-map.json` / `docs/architecture-map.html`，补齐 `fixtures-deentropy-visual-freshness.mjs` 与 `injections-data-deentropy-visual-freshness.mjs`，跑通 Chrome CDP 实证与全量门禁。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 单源纯计算库 `entropy-signals.mjs` + 5 节点按需注入（已选） | 在 `static-analyzer.mjs` 单次 `git log` 产出 `coChanges` 与 `cacheOnly` 读口，由 `entropy-signals.mjs` 统一算分与渲染并按需注入既有 5 节点，不增新 skill 也不膨胀 `AGENTS.md` | 零冗余 `git log` 子进程、`pre-edit <5ms`、`govern-state.mjs <= 780L` 且 `SCC = 0` | 若未来需要跨仓库分布式图数据库分析，可在 L3 替换后端数据源 |
| 新建独立 `dev-deentropy` 第 9 个技能（否决） | 新增 `.agents/skills/dev-deentropy/` 与对应路由条目写入 `AGENTS.md` | 增加 `AGENTS.md` 字节占用与路由心智负担，且仍需被既有 5 个节点重复调用，违背「融入结构、不叠平行抽象」原则 | 仅当降熵需要独立长周期交互式重构工作流且无法归属 `dev-govern` 时再考虑 |
| 将 `approveSpec()` 改为 `async` 直接调用 `syncVisualBrief`（否决） | 在 `doc-plan-ops.mjs:approveSpec` 内部 `await syncVisualBrief` | 仓内 10+ 处夹具（如 `fixtures-conv-s1.mjs:105`）同步调用 `approveSpec()`，改异步会大面积破坏契约；改为仅在 `doc-plan.mjs:approve` CLI 出口后接 `await syncVisualBrief` 零破坏 | 仅当未来全仓测试框架统一迁移为异步 API 契约时再评估 |
| 缩放中保留 `220ms` 定时重写 `<svg viewBox>`（否决） | 保持 `aCm -> cVb` 在每次滚轮停顿 220ms 后同步重写 SVG `viewBox` | Chrome 实测每次改 `viewBox` 触发整图 SVG 重排与光栅化，连续滚轮缩放/平移出现明显掉帧抖动；改由 `~120ms` 仅清 `inI(0)` 防锁死 + 超 `2.2x`/`<0.4x` 真静止提交 | 仅在用户主动导出 `.svg`/`.png` 或超出 `[0.4, 2.2]` 倍率真静止（`>= 450ms`）时重提交 |
| `coChanges` 采用单侧 `shared / min(commitsA, commitsB)`（否决） | 只要小文件 4 次改动碰巧与高频文件同提交即判共变 | 仓库总入口文件改动频繁，易把无关冷文件误判为隐性共变伴侣，破坏零误报红线 | 若后续引入有向依赖权重可作为附加字段展示，但不用于主告警阈值 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/static-analyzer.mjs` | 修改 | 跳过 `>30` 文件批量提交、计算 `coChanges`、`shouldWriteCache` 覆盖 `gitMeta` 缺失/HEAD 变更、支持 `cacheOnly: true` | `entropy-signals`、`architecture-map`、`edit-gate`、`review-pack`、`govern-audit` |
| `kit/skills/lib/entropy-signals.mjs` (new) | 新增 | 实现 `computeEntropyScore`、`buildDeEntropyPool`、`summarizeTargetEntropy`、`formatDeEntropyPoolLines` | `doc-plan`、`edit-gate`、`review-pack`、`govern-audit`、`govern-state`、`iterate-plan`、`plan-next` |
| `kit/skills/lib/static-gates-comment-hygiene.mjs` | 修改 | 升级 `detectNewCircularImports` 为 5 语言 N 节点 Tarjan SCC 棘轮（有 `repoRoot` 时不限 `size < 2`） | `edit-gate.mjs` 与既有静态门禁测试 |
| `kit/skills/dev-plan/scripts/doc-plan.mjs` | 修改 | 抽离 `critique-scope` 委托 `doc-plan-ops.mjs` 控行；`approve` 后接 `await syncVisualBrief`；复用 `showUserNotice` 守空壳 | `dev-plan` CLI 调用方 |
| `kit/skills/dev-plan/scripts/doc-plan-ops.mjs` | 修改 | 新增 `runCritiqueScopeSubcommand`（Case 4 注入降熵）；`initDoc` 接入 Case 3/4 `createIfMissing: true`；保 `approveSpec` 同步 | `doc-plan.mjs` 与既有同步夹具 |
| `kit/skills/lib/plan-next.mjs` | 修改 | 支持主仓解析 worktree 内 `--file`；完善规划/内审子代理交接包结构与降熵坐标 | `doc-plan next --handoff`、`flow next --handoff` |
| `kit/skills/dev-edit/scripts/edit-gate.mjs` | 修改 | `pre-edit` 读 `cacheOnly: true` 输出结构坐标与共变同伴；传 `repoRoot` 驱动 5 语言 N 节点 SCC 棘轮 | `dev-edit` CLI 与 `flow verify` 钩子 |
| `kit/skills/dev-review/scripts/review-context.mjs` | 修改 | 计算 `entropySummary` 并按命中输出 2–4 行 `Structural Entropy Facts` | `review-pack.mjs`、`review-gates.mjs` |
| `kit/skills/dev-review/scripts/review-pack.mjs` | 修改 | 为 `diff.hunkIndex` 附加 `[lines, churn, fanIn, scc]` 坐标 | `dev-review` 独立审查代理 |
| `kit/skills/dev-govern/scripts/govern-audit.mjs` | 修改 | `!opts.quiet && !opts.changed` 复用 `session-orient.mjs` 高维重注入并共享单次 `analysis` 输出 Top-5 `refactoringPool` | `dev-govern` 交互体检/治理 |
| `kit/skills/dev-govern/scripts/govern-checks.mjs` | 修改 | 删除 L631-662 重复 `git log`，优先复用共享 `opts.analysis` 或 `static-analyzer` 单源 | `govern-audit.mjs` |
| `kit/skills/dev-govern/scripts/govern-state.mjs` | 修改 | 薄调用 `formatCoordinatorRehydrationBlock` 与 `formatDeEntropyPoolLines`（保 `<= 780L`） | `govern-audit.mjs` |
| `kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs` | 修改 | `reconcile` 检出 `feature-map.json` 残留机械路径占位描述 | `govern-audit reconcile` |
| `kit/skills/dev-iterate/scripts/iterate-plan.mjs` | 修改 | 为无测试覆盖的高熵热点赋予 `deentropy-hotspot` 优先补测权 | `dev-iterate plan` |
| `kit/skills/lib/visual-render-client.mjs` | 修改 | Inspector `路径(R)` 统一 `data-act="toggle-route"` 并删 `start-route` 硬锁 | `architecture-map.html`、`visual-brief.html` |
| `kit/skills/lib/visual-render-client-camera.mjs` | 修改 | 删除 `220ms` 同步重写 `viewBox`；补 `~120ms` 仅清 `inI(0)`、`resize` 同步重算与 `stC` `k>2.2||k<0.4` 提交 | Studio 画布缩放、平移、缩窗与点击交互 |
| `kit/skills/lib/visual-render-assets.mjs` | 修改 | Inspector 防横向溢出与断词；剥离热路径高开销滤镜/阴影 | Studio 与 Brief CSS 渲染 |
| `kit/skills/lib/visual-brief-sync.mjs` | 修改 | 补 `goals` 参数与读 `file` 抽取内容；落盘前与发 `[SHOW USER]` 前均严检 `hasSubstantiveBriefContent` | `doc-plan`、`flow-lifecycle-hooks` |
| `kit/skills/lib/module-doc-extract.mjs` (new) | 新增 | 跨语言源码注释模块说明抽取与机械占位检测 | `feature-map`、`verify-tools-audit`、`govern-checks-hygiene` |
| `kit/skills/lib/feature-map.mjs` | 修改 | 预填/增量合并接入源码注释说明，绝不覆盖人工/AI 已有描述 | `repo-map`、`verify-tools sync` |
| `kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs` | 修改 | L53 传 `renderArchitectureMap: false`，L55 单次调用 `await renderArchitectureMapAsync(workRoot)` 杜绝双跑 | `verify-tools sync` |
| `kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs` | 修改 | L268 `clean --confirm` 改用 `await renderArchitectureMapAsync`；`audit` 检出残留机械占位 | `verify-tools audit/clean` |
| `kit/skills/dev-verify-tools/scripts/verify-tools.mjs` | 修改 | L370 `create --promote` 改用 `await renderArchitectureMapAsync` | `verify-tools create` |
| `kit/skills/dev-explore/scripts/repo-map.mjs` | 修改 | L416 `--write-feature-map` 改用 `await renderArchitectureMapAsync` 并支持 `renderArchitectureMap` 开关 | `repo-map --write-feature-map`、`verify-tools sync` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 修改 | `start` Case 3/4 传 `createIfMissing: true`；L550 调 `govern-audit` 补 `--quiet`；外环 `verify` 自解析短路并阻断命中 `high` 风险过时工具 | `flow start`、`flow verify`、`flow finalize` |
| `scripts/dev/fixtures-deentropy-visual-freshness.mjs` (new) | 新增 | 全量正反双向断言与 Chrome CDP 真浏览器断言 | `scripts/dev/fixtures.mjs` |
| `scripts/dev/injections-data-deentropy-visual-freshness.mjs` (new) | 新增 | Slice E2 故障注入复验数据 | `scripts/dev/verify-injections.mjs` |

- **对外可见的变化**：
  - `static-analyzer.mjs` 返回结构新增 `coChanges` 数组、`gitMeta` 缓存升级与 `cacheOnly` 选项；
  - `edit-gate --mode pre-edit`、`doc-plan critique-scope`（Case 4）、`review-pack`、`govern-audit`（非 `--quiet` 且非 `--changed`）与 `iterate plan` JSON/文本输出新增结构降熵字段；
  - `doc-plan init`/`approve` 与 `flow start`（Case 3/4）在满足 `hasSubstantiveBriefContent` 时自动生成 Living Visual Brief 并输出 `[SHOW USER]`；
  - 外环 `flow verify` 新增阻断码 `BLOCKED_STALE_HIGH_RISK_VERIFY_TOOL`（退出码 `3`，`isInner`/`quick`/`lastVerifyExitCode!==0` 短路跳过）；
  - `doc-plan next --file <spec> --handoff` JSON `handoff` 对象新增 `subagentRole`/`dispatchMode`/`requiredSkill`/`mustNot`/`nextCommands`/`receiptTemplate`。
- **需要同步改的地方**：执行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；更新 `docs/TDD.md`（登记 `entropy-signals.mjs` 与 `module-doc-extract.mjs`）；更新 `docs/feature-map.json` 并运行 `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs render` 同步 `docs/architecture-map.html`。

## 五、冻结的验收标准

- [x] C1: `kit/skills/lib/static-analyzer.mjs` 单次 `git log` 跳过 `>30` 文件的大批量提交，按 `shared >= 4 && ratio >= 0.5 && !directImport`（`ratio = shared / max(commitsA, commitsB)`）输出 `coChanges`，`shouldWriteCache` 覆盖 `gitMeta` 缺失或 `HEAD` 变更（旧 `schemaVersion = 3` 缓存即便 `misses === 0` 亦自动落盘 `gitMeta`），支持 `cacheOnly: true`（命中缓存 `< 5 ms`、零 `git` 子进程）；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C1]"` 双向断言验证（含 35 文件大提交过滤反例、旧缓存升级 `gitMeta` 与直连导入排除反例）。
- [x] C2: 新建 `kit/skills/lib/entropy-signals.mjs`（`<= 800` 行、`SCC = 0`、零第三方依赖），导出 `buildDeEntropyPool`、`summarizeTargetEntropy` 与 `formatDeEntropyPoolLines`，按 `churn * (1 + log2(1 + fanIn))` 融合 `coChanges`、`scc` 与 `signals.jsonl` 复发计数并跳过 `activity < 2` 的稳定老代码，映射回真实 `docs/feature-map.json` 业务域；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C2]"` 双向断言验证。
- [x] C3: 完成 5 个既有节点按需注入：(a) `doc-plan critique-scope` 仅 Case 4 输出结构坐标与遗漏共变同伴；(b) `edit-gate --mode pre-edit` `<5ms` 读缓存，且 `detectNewCircularImports` 升级为 5 语言 N 节点 Tarjan SCC 棘轮（有 `repoRoot` 时不限 `changedFilesMap.size < 2`，**单文件改码闭合 3+ 节点环 `A->B->C->A` 必阻断**，既有老环不误报）；(c) `review-pack` `hunkIndex` 附加 `[lines, churn, fanIn, scc]` 并按需输出 2–4 行 `Structural Entropy Facts`；(d) `govern-audit` 在 `!opts.quiet && !opts.changed` 单源复用 `session-orient.mjs` + 共享单次 `analysis` 输出 Top-5 `refactoringPool`（渲染下沉 `entropy-signals.mjs` 保 `govern-state.mjs <= 780L`），删除 `govern-checks.mjs:631-662` 重复 `git log`，且 `flow-lifecycle-hooks.mjs:550` 补传 `--quiet` 保证 `finalize`/`verify` 钩子高速；(e) `iterate-plan` 赋予无测试覆盖热点 `deentropy-hotspot` 优先补测权；全程不增 skill、不改 `AGENTS.md` 与 `handoff-package.mjs`；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C3]"` 验证。
- [x] C4: `kit/skills/lib/visual-render-client.mjs` 将 Inspector `路径(R)` 按钮统一为 `data-act="toggle-route"` 并删除 `act === 'start-route' ? 1 :`，首击开启路径探测、次击关闭路径探测；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C4]"` 与 Chrome CDP 真浏览器双点击断言验证。
- [x] C5: `kit/skills/lib/visual-brief-sync.mjs` 补齐 `goals` 参数与从 `file` 抽取内容，仅在 `hasSubstantiveBriefContent` 为真时才落盘并发 `[SHOW USER]`；`doc-plan-ops.mjs:approveSpec()` 严守同步签名不变，由 `doc-plan.mjs:approve` CLI 出口后接 `await syncVisualBrief` 并与 `init` 共用其 `showUserNotice`（禁止绕过空壳守卫）；Case 3/4 `init`/`approve`/`flow start` 传 `createIfMissing: true` 自动建 Brief 并输出 `[SHOW USER]`，Case 1/2 与空壳不写盘也不误发；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C5]"` 验证。
- [x] C6: `kit/skills/lib/visual-render-client-camera.mjs` 删除 `220ms` `aCm -> cVb` 同步重写 `<svg viewBox>` 逻辑，平移与 `[0.4, 2.2]` 缩放区间全程保持 `<svg viewBox>` 固定走 `.pf-svg-host` GPU 合成，同时补齐：(a) `~120ms` 仅清 `inI(0)`（绝不改 `viewBox`）滚轮防锁死；(b) `window.resize` 同步重算 `apPv`/`cVb` 防漂移与拖卡错位；(c) `stC` 收敛清 `inI(0)` 且仅在 `sMt` 比值 `k > 2.2 || k < 0.4`（兼容 `fCm`/`5x -> ftC`）或导出前按需重提交 `cVb`；`visual-render-assets.mjs` 剥离热路径高开销滤镜/阴影且 `I1021`/`I1140`/`[StudioUX-C9]`/`[S3Visual-C9]` 全绿；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C6]"` 验证。
- [x] C7: `kit/skills/lib/visual-render-assets.mjs` 为 `.pf-inspector` 与内部标题/描述/头部加 `overflow-x: hidden` + `overflow-wrap: anywhere; word-break: break-word; min-width: 0`，在真实 Chrome CDP 浏览器加载生成的 `architecture-map.html` 与 `visual-brief.html` 实证：(a) `inspector.scrollWidth <= inspector.clientWidth`（含超长无空格标识，覆盖 `1280x800` 与 `1024x768`）；(b) Inspector `路径(R)` 二次点击正确开合；(c) `0.4x-2.2x` 连续滚轮缩放与拖拽平移期间 `<svg id="svg-architecture">` `viewBox` 不变、停止滚轮 `>150ms` 后 `.is-interacting` 清零且节点可正常点击、`resize` 后无漂移、零 console/pageerror；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C7]"` 实证。
- [x] C8: `verify-tools-render.mjs:53-55`（`handleSync` 透传 `renderArchitectureMap: false` 至 `generateRepoMap` 后单次调用 `renderArchitectureMapAsync`，杜绝双跑 2x）、`verify-tools-audit.mjs:268`（`clean --confirm`）、`verify-tools.mjs:370`（`create --promote`）及 `repo-map.mjs:416` 统一改走 `await renderArchitectureMapAsync`，执行 `verify-tools sync` 与 `verify-tools clean --confirm` 后 `docs/architecture-map.html` 完整保留 ERD/类图/时序/时间线等多页签；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C8]"` 验证。
- [x] C9: 新建 `kit/skills/lib/module-doc-extract.mjs` 抽取 JavaDoc/JSDoc/Python docstring/Rust `///`/Go 注释/SQL `COMMENT`/`README.md` 首句作为 `feature-map.mjs` 模块兜底说明，自动替换 `[job] Foo.java (path...)` 类机械占位（保留真实代码标识符且绝不覆盖既有人工/AI 描述）；`verify-tools audit` 与 `govern-audit reconcile` 检出残留机械路径占位；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C9]"` 验证。
- [x] C10: `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`（零触碰 `flow-lifecycle.mjs`）在 `stage === 'verify'` 内自解析 `resolveCommonGitDir`、`isInnerVerifyMode`、`verifiedMode`、`lastVerifyExitCode` 与变更文件，在 `isInner || mode === 'quick' || lastVerifyExitCode !== 0` 时直接短路跳过；外环主校验通过后仅对变更文件精准命中的 `high` 风险验证工具执行过时检查，命中过期或脚本缺失时阻断返回 `BLOCKED_STALE_HIGH_RISK_VERIFY_TOOL`（退出码 `3`，多工具或含 `verify-tools-self-audit` 时输出 `verify-tools run --stale` 防自检死锁），无命中则短路跳过；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C10]"` 验证。
- [x] C11: `kit/skills/lib/plan-next.mjs` 与 `doc-plan.mjs next --file <spec> --handoff` 支持从主仓定位隔离 worktree 内的 `--file <spec>`，机械输出角色边界、`dispatchMode`、`requiredSkill`、`mustNot`、可执行命令链、5 字段回执模板与降熵坐标；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C11]"` 验证。
- [x] C12: 全仓改动严格零触碰 Slice E1 归属的 15 个文件、全部 `.mjs <= 800` 行（含 `doc-plan.mjs`、`govern-checks.mjs`、`govern-state.mjs`、`flow-lifecycle-hooks.mjs`）、`SCC = 0`、零第三方依赖、零 emoji，完成 `node scripts/equip.mjs .` 与 `docs/TDD.md`/`docs/feature-map.json`/`docs/architecture-map.html` 同步，且 `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/verify-injections.mjs --jobs 4`、`node scripts/compose-agents.mjs . --check`、`node scripts/equip.mjs . --check`、`node scripts/review.mjs .`、`node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 全部退出码 `0`。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`one-way`（涉及 `kit/` 核心静态门禁、`static-analyzer.mjs` 缓存结构、`flow-lifecycle-hooks.mjs` verify 阻断、视觉客户端相机与渲染契约，需经独立 Critique + 故障注入复验）；合前可直接丢弃分支/worktree，合后若出现回归通过 `git revert <merge-commit>` 完整反向回退（`analysis-cache.json` `schemaVersion = 3` 保持向后兼容，无不可逆数据迁移）。
- **高风险路径**：触及 `AGENTS.md` 声明的 `kit/` 高风险路径（18 个核心脚本/库，详见 Frontmatter `high_risk_paths`）；严守 `I1001`/`I1021`/`I1135`/`I1140` 既有故障注入锚点不被破坏，并保持 `approveSpec()` 同步签名兼容既有 10+ 夹具。
- **故障注入预演**：新增 `scripts/dev/injections-data-deentropy-visual-freshness.mjs` (new) 覆盖不少于 8 条故障注入（破坏 `>30` 文件批量提交过滤、破坏 `activity < 2` 稳定老代码跳过、退化 5 语言 N 节点 SCC 回 2 节点或恢复 `size < 2` 早退、恢复 `act==='start-route'?1:` 硬锁、恢复 `220ms` `aCm -> cVb` 同步重写 `viewBox` 或去掉 `~120ms` `inI(0)` 释放、移除 `.pf-inspector` `overflow-x:hidden`、退化 `verify-tools sync` 回 `renderArchitectureMapFromRepo`、绕过 `flow verify` 高风险过时工具阻断），并通过 `node scripts/dev/verify-injections.mjs --jobs 4` 证明每条注入均使对应断言变红。

## 七、上线与兼容策略

- **灰度与开关**：所有新能力默认开启且 Fail-Soft 降级（非 Git 仓、无缓存、无 `feature-map.json`、无 Chrome 环境均不阻断正常命令）；`govern-audit --quiet`/`--changed` 保持零重注入低延迟；`flow verify` 高风险工具校验在 `isInner`/`quick`/`lastVerifyExitCode !== 0` 及无 `high` 工具命中时短路跳过。
- **数据迁移**：`analysis-cache.json` 保持 `schemaVersion = 3`，新增 `gitMeta` 为可选字段并由 `shouldWriteCache` 在缺失或 `HEAD` 变更时自动补写，旧缓存无缝读取。
- **向后兼容**：`approveSpec()` 保持同步；`detectNewCircularImports` 保留原有 `{ changedFilesMap, baseTextMap }` 调用签名与 blocker 基础字段（新增可选 `repoRoot` 与 `cycleNodes`）；`renderArchitectureMapFromRepo` 保留给同步单测与显式调用方，`verify-tools` 各写入口统一升级至 `renderArchitectureMapAsync`。

## 澄清与补充记录

- 已吸收 Round 1 独立 Critique（`crit-slice-e2-r1`）全部 5 项 Must Fix（MF1–MF5）：
  1. MF1：`flow-lifecycle-hooks.mjs` 自解析 `resolveCommonGitDir`/`isInnerVerifyMode`/`verifiedMode`/`lastVerifyExitCode`/`diff`，在 `isInner || mode === 'quick' || lastVerifyExitCode !== 0` 短路跳过，多工具/自检工具给 `run --stale` 防死锁；
  2. MF2：`visual-render-client-camera.mjs` 删 `220ms viewBox` 重写后补齐 `~120ms` 仅清 `inI(0)` 防锁死、`resize` 同步重算、`stC` 收敛清锁与 `k > 2.2 || k < 0.4` 提交；
  3. MF3：保持 `approveSpec()` 同步签名，改由 `doc-plan.mjs:approve` 后接 `await syncVisualBrief`；`syncVisualBrief` 补 `goals`/读 `file` 抽取与落盘前 `hasSubstantiveBriefContent` 空壳守卫，`doc-plan.mjs:267,682` 统一复用其结果；
  4. MF4：`flow-lifecycle-hooks.mjs:550` 调 `govern-audit.mjs` 补 `--quiet`，`govern-audit.mjs` 在 `opts.quiet || opts.changed` 跳过并共享单次 `analysis`，`refactoringPool` 渲染下沉至 `entropy-signals.mjs` 保 `govern-state.mjs <= 780L`；
  5. MF5：`handleSync` 透传 `renderArchitectureMap: false` 防双跑 2x 渲染；`shouldWriteCache` 纳入 `gitMeta` 缺失/`HEAD` 变更；`detectNewCircularImports` 有 `repoRoot` 时取消 `size < 2` 限制拦截单文件闭合多节点环。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：按 Wave A–E 完整落盘 C1–C12，涵盖单次 `git log` 共变与 `cacheOnly` 缓存升级、纯计算 `entropy-signals.mjs` 与 5 节点按需降熵注入、5 语言 N 节点 Tarjan SCC 棘轮、Inspector `路径(R)` 切换与防横向溢出、无 `220ms viewBox` 重写纯 GPU 相机（含 `~120ms` 防锁死、`resize` 同步与 `k>2.2||k<0.4` 提交）、Living Visual Brief 实质内容守卫与 Case 3/4 自动建页、`verify-tools` 多页签单源化、跨语言源码注释模块摘要（`module-doc-extract.mjs`）、外环 `flow verify` 高风险过时验证工具门禁（`BLOCKED_STALE_HIGH_RISK_VERIFY_TOOL`）及 `plan-next` 跨 worktree 机械交接包。
- **与草案的差异**：Wave D 按 Round 2 Critic 附注直接从 `kit/skills/lib/verify-state.mjs` 导入 `evaluateToolStaleness`；`scripts/dev/cdp-helper.mjs` 从测试夹具中独立抽离以严守单文件 `<= 800` 行；`module-doc-extract.mjs` 仅提取结构化文档注释（`/** */`、`///`、Python docstring、Rust `//!`/`///`、Go `package` 注释、SQL `COMMENT ON`、`README.md`）并忽略裸单行注释与单标识符，避免未实证盲审 `--local` 泄露单行补丁注释；`visual-brief-sync.mjs` 对含有效 `prDiff.materialFiles` 的 `verify`/`submit` 同步放行 `[SHOW USER]` 以保持 `[S3Visual-C1]` 兼容。
- **关联同步文件**：`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`、`.agents/skills/`（`equip.mjs .` 全量同步）、`scripts/dev/cdp-helper.mjs`、`scripts/dev/fixtures-deentropy-visual-freshness.mjs`、`scripts/dev/injections-data-deentropy-visual-freshness.mjs`。
