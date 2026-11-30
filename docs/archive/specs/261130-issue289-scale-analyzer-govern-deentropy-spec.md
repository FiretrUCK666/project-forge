---
kind: spec
title: 大仓静态图谱提速、单源断言门禁去误报与功能地图实证化
status: implemented
tier: L3
created: 2026-11-30
updated: 2026-11-30
issue: 289
pr: null
branch: feat/scale-analyzer-govern-deentropy
owner: plan-slice-e10a
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=crit-slice-e10a-r2, round=2, sha=38b038aae929, summary=Round 2 独立架构复审通过（0 Must Fix）：已逐源码实证 Round 1 全部 5 项 Must Fix 闭环（MF-1 sanitizeFeatureEntry 保留显式 ASCII entry.id 保护 v2/doc-graph/kernel-dedup 夹具；MF-2 doc-facts.mjs 单源 findCommandMissingNodeScripts 同步收敛 verify-tools-audit 与 govern-checks-hygiene；MF-3 govern-checks.mjs 下沉热点/mock 辅助至 govern-checks-hygiene.mjs 保 <=800L 且 readAnalysisCacheOnlySync 支持 includeGraph:false 零建图直读；MF-4 ASSERTION_RE 收紧为 require.[A-Z] 拒判 require.resolve/require.context；MF-5 preflight CRLF/二进制跳过、TEST_FILE_RE Node18 大小写兼容、selectTimelineWindow 透传 sourceMode 对齐 visual-render-svg d.md、PKG_ROOT_MANIFESTS 补 setup.py/setup.cfg）。核实全部 24 个改动文件 <=800L、SCC=0、与 E10B 源码文件零重叠、kit/ 精确 7 个尾空行文件、既有夹具与注入锚点无漏迁，SPEC/Todo 均通过 doc-plan audit（0 error/0 warning）与 assertWellFormedMarkdownBody 校验。)"
related_prd: null
related_todo: ../todo/261130-issue289-scale-analyzer-govern-deentropy-todo.md
high_risk_paths: [kit/, scripts/dev/preflight.mjs]
---

# 大仓静态图谱提速、单源断言门禁去误报与功能地图实证化 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented` |
| 规划级别 | `L3`（跨模块性能架构重构、静态门禁单源收敛与高风险路径 `kit/`、`scripts/dev/preflight.mjs` 改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / Issue / PR | `feat/scale-analyzer-govern-deentropy` / #289 / 未关联 |
| 负责人 / 内审状态 | plan-slice-e10a / `passed` |
| 规划态 | `autonomous`（本方案均基于仓内源码实读、Round 1 独立架构内审实证与既定不变量拍板，无业务语义歧义，且未触及 `docs/TDD.md` 冲突） |
| 关联 PRD / Todo | 无 / `docs/archive/todo/261130-issue289-scale-analyzer-govern-deentropy-todo.md` |

- **变更一句话**：将多栈大仓静态导入图谱从跨生态根笛卡尔积 `O(P^2)` 收敛为按语言反向索引 `O(1)` 查表（并支持子目录 Cargo workspace），消除局部体检回退全仓扫描超时与热缓存无谓建图，合并单源断言、单源 CWD 感知脚本校验与大小写敏感测试分类门禁，令 `feature-map` / `verify-tools` / `architecture-map`（ERD 与浅克隆时间线）输出实证真值，同时清零 `kit/` EOF 尾空行并用 `preflight.mjs` 永久门禁锁死。

## 系统变更全景

```mermaid
flowchart LR
  Scan["工作区清单分栈"] --> Idx["反向O1导入索引"]
  Idx --> Graph["增量图谱与缓存"]
  Gate["单源断言分类"] --> Gov["局部体检门禁"]
  FM["特征图与实证降级"] --> Arch["架构图与审核"]
  EOF["kit零尾空行门禁"] --> Pre["preflight自检"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/import-graph-workspace.mjs` | 改造 | `PKG_ROOT_MANIFESTS` 补齐 `setup.py`/`setup.cfg`，拆分分生态根表（`pyRoots`/`jvmRoots`/`nodeRoots`）并展开子目录 Cargo workspace `members` |
| `kit/skills/lib/import-graph.mjs` | 改造 | 删 `addUniq` 与热路径预展开，提供 `extractImportSpecifiers`、二分行号表与 O(1) 反向索引 `buildModuleResolutionIndex`/`resolveImportWithIndex` |
| `kit/skills/lib/static-analyzer.mjs` | 改造 | 扫描期改调 `extractImportSpecifiers`，构图期改用 `buildModuleResolutionIndex` + `resolveImportWithIndex`；`readAnalysisCacheOnlySync` 增加 `{ includeGraph = true }` 零建图直读选项 |
| `kit/skills/dev-govern/scripts/govern-checks.mjs` | 改造 | 删全仓 `analyzeRepoStatic` 回退，改调下沉至 `govern-checks-hygiene.mjs` 的零建图热度查询与 `mock_*` 过滤，并接入 `isDoNotEditPath`（严守 `<= 780L`） |
| `kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs` | 改造 | 承载定点有界热度查询（`readAnalysisCacheOnlySync({ includeGraph: false })` + 定点 `git log`）与 `mock_*` 过滤辅助；删除 `nodeScriptM` 重复校验改复单源 `findCommandMissingNodeScripts` |
| `kit/skills/lib/static-gates-comment-hygiene.mjs` | 改造 | 移除 `TEST_FILE_RE` 全局 `/i` 标志，保留 `docs/specs`/`.MD`/大小写目录准确匹配，并令 `(?:Tests?\|IT)\.(?:java\|kt\|cs\|swift)$` 严格大小写敏感（Node 18+ 兼容） |
| `kit/skills/lib/static-gates-lexer.mjs` | 改造 | 收敛唯一单源 `ASSERTION_RE`（支持 Go `require.[A-Z]\w*`/`assert.\w+` 与 `expect[A-Z]\w*`/`assert[A-Z_]\w*`，拒判 JS `require.resolve`/`require.context`）与单源 `isExplicitTestFileName`（排除 `.setup.`/`.helper.`/`.fixture.`） |
| `kit/skills/lib/static-gates.mjs` | 改造 | 删重复 `ASSERTION_RE` 改由 `static-gates-lexer.mjs` 重导出；导出单源 `isDoNotEditPath`；增强 `evaluateArchRules` 解析 `go.work`/祖先 `go.mod` 自动豁免 Go 子模块自导入 |
| `kit/skills/dev-govern/scripts/govern-tests.mjs` | 改造 | 删除内联重复 `isExplicitTestFile` 正则，统一复用单源 `isExplicitTestFileName` |
| `kit/skills/lib/profile-sniffer.mjs` | 改造 | `detectTestTierMetadata` 发现子目录 `Cargo.toml`/`go.mod`；`classifyTestFileTier` 将 Rust `*/tests/*.rs` 归入 `integration` |
| `kit/skills/dev-govern/scripts/govern-docs.mjs` | 改造 | 复用 `isDoNotEditPath` 在死链、Mermaid、文档过期与 TDD 模块漂移中统一排除 `do-not-edit` |
| `kit/skills/lib/doc-facts.mjs` | 改造 | 基于既有 `parseCommandCwdAndTargets` 导出单源 `findCommandMissingNodeScripts`，统一服务 `verify-tools-audit.mjs` 与 `govern-checks-hygiene.mjs` |
| `kit/skills/lib/module-doc-extract.mjs` | 改造 | 跳过 Markdown 表格行与围栏代码块，剥离 Javadoc `{@code ...}`/`{@link ...}`/`{@literal ...}`，按词/标点边界截断绝不半词截断 |
| `kit/skills/lib/feature-map.mjs` | 改造 | `sanitizeFeatureEntry` 对已显式存在的合法 ASCII `entry.id` 仅做 `slugifyFeatureId` 保留（不经 `GENERIC_BARE_ID_SET` 改名）；写盘前清理悬空/自环 `dependsOn`；无文档注释时停止生成触发自审失败的机械占位描述 |
| `kit/skills/lib/feature-map-cluster.mjs` | 改造 | `GENERIC_BARE_ID_SET` 补齐 `__init__`、`src`、`app`、`run`、`api`（仅作用于自动推导新 ID 路径） |
| `kit/skills/lib/static-evidence-erd.mjs` | 改造 | ERD 激活要求 `finalRelations.length >= 1`；按目录角色优先级使 `migrations`/`schema`/ORM 胜过旧 `deploy/` 副本 |
| `kit/skills/lib/static-evidence.mjs` | 改造 | `extractTimelineEvidence` 在浅克隆事件不足时降级解析 `CHANGELOG.md` 顶层版本节并标注 `sourceMode: 'changelog-fallback'` |
| `kit/skills/lib/visual-layout-charts.mjs` | 改造 | `selectTimelineWindow` 接收并透传 `sourceMode` 给 `buildTimelineWindowSummary`，针对 `changelog-fallback` 如实输出 `CHANGELOG.md` 来源摘要 |
| `kit/skills/lib/visual-render-client-diagrams.mjs` | 改造 | 时间线 Inspector 针对 `changelog-fallback` 展示真实来源标记，零主线误导 |
| `kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs` | 改造 | `handleSync` 确保经 `prefillFeatureMapFromRepoMap` 净化悬空 `dependsOn` 后落盘与渲染 |
| `kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs` | 改造 | 删除重复 `nodeScriptM` 检查，复用 `doc-facts.mjs` 单源 `findCommandMissingNodeScripts` 识别 `cd <subdir> &&` 前缀再校验脚本存在性 |
| `scripts/dev/preflight.mjs` | 改造 | 导出并执行 `checkKitTrailingBlankLines`，按 `/\r?\n[ \t]*\r?\n+$/`（兼容 Windows CRLF）并跳过二进制文件拦截 `kit/` 文本文件 EOF 尾空行 |
| `kit/skills/` 7 个尾空行文件 + `.agents/skills/` 同步 | 改造 | 清除 `critique-diff.mjs`、`doc-template-render.mjs`、`git-core.mjs`、`git-fast.mjs`、`suite-inventory.mjs`、`docs-tdd.md` 与 `flow-merge.mjs` 的 EOF 尾空行并执行 `equip.mjs .` |
| `scripts/dev/fixtures-scale-analyzer-govern.mjs`(new) | 新增 | 覆盖 C1–C7 全部正反双向断言与 10k+ 文件 / 275 根大仓模拟性能回归测试 |
| `scripts/dev/injections-data-scale-analyzer-govern.mjs`(new) | 新增 | 覆盖本切片全部核心防线的定向故障注入点 |
| `scripts/dev/fixtures-multistack-scale.mjs` | 改造 | 更新 `multistack-scale-c3` Prisma 示例补足 1 条 `@relation` 并补充 0 关系静默反面断言 |
| `scripts/dev/injections-data-workflow.mjs` | 改造 | 对齐 `I70` 锚点至唯一单源 `kit/skills/lib/static-gates-lexer.mjs` |

## 一、背景与边界声明

- **要改什么**：
  1. **静态导入图谱性能与多栈准确性**：根治 50k+ 文件、275 包根的多语言仓库中 `import-graph` 跨生态根笛卡尔积 + `addUniq` `O(K^2)` + `static-analyzer` 丢弃后重算导致 >900s 超时的问题，同时修复子目录 Cargo workspace（如 `<subdir>/Cargo.toml`）成员漏发现与 `setup.py`/`setup.cfg` Python 根对齐。
  2. **局部体检零全仓阻塞**：根治 `govern-checks.mjs` 在 `--scope`/`--quiet` 下命中单个超限文件即触发全仓 `analyzeRepoStatic` 导致 600s 超时的问题，并为 `readAnalysisCacheOnlySync` 增加 `{ includeGraph: false }` 零建图直读路径，同时通过将新辅助下沉至 `govern-checks-hygiene.mjs`（506L）保证 `govern-checks.mjs`（767L）严守 `<= 800L`。
  3. **静态门禁去误报与单源化**：消除 `TEST_FILE_RE` `/i` 误杀生产类（如 `*Limit.java`/`*Audit.java`/`*Exit.java`）、合并两份 `ASSERTION_RE` 并补齐 Go `require.[A-Z]\w*`/`assert.\w+`（拒放行 JS `require.resolve`/`require.context`）与泛化 `expect[A-Z]\w*`/`assert[A-Z_]\w*`、排除 `.setup.`/`.helper.`/`.fixture.` 与 `mock_*` 辅助函数误报、修正 Rust `*/tests/*.rs` 分层、为 Go 多模块仓自动豁免子模块自导入、在 `govern-checks` 与 `govern-docs` 统一消费 `do-not-edit`。
  4. **功能地图与架构图实证真值化**：保证 `verify-tools sync` 首次落盘即通过 schema 与零自产占位符、保留已有手写合法 ASCII `feature.id`（如 `api`/`app`）、单源复用 `doc-facts.mjs` `parseCommandCwdAndTargets` 同步根治 `verify-tools-audit.mjs` 与 `govern-checks-hygiene.mjs` 两处 `cd <subdir> && node <script>` 校验、模块摘要洁净断词、ERD 零空壳且权威 schema 优先、浅克隆仓时间线诚实降级解析 `CHANGELOG.md` 并透传来源。
  5. **套件文本洁净度门禁**：清除 `kit/skills/` 7 个内置文件 EOF 尾空行，并在 `scripts/dev/preflight.mjs` 建立兼容 LF/CRLF 且跳过二进制的永久门禁防止 `git diff --check` 退出 2。
- **不改什么**：
  - 严禁触碰并行切片独占文件：`templates/agents-project.md`、`scripts/compose-agents*`、`scripts/review.mjs`、`scripts/handoff.mjs`、`scripts/lib/render.mjs`、`scripts/survey.mjs`、`kit/skills/lib/workflow-policy.mjs`、`kit/skills/dev-flow/scripts/flow.mjs`、`kit/skills/dev-flow/scripts/flow-sandbox.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs`、`kit/skills/dev-review/scripts/review-*.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/dev-plan/scripts/doc-audit*.mjs`、`kit/skills/lib/plan-index.mjs`、`kit/skills/lib/doc-locator.mjs`、`kit/skills/dev-explore/scripts/repo-map-helpers.mjs`、`kit/skills/dev-govern/scripts/govern-audit.mjs`（注：已核对并行切片未修改 `kit/skills/dev-flow/scripts/flow-merge.mjs`，实现期若其仍未变动则同步清理其 EOF 尾空行以令 `preflight.mjs` 全绿）。
  - 不变更 `ANALYSIS_CACHE_SCHEMA_VERSION = 4`、`extractImportsForArch` 对外返回兼容形态（对未改动的 `repo-map-helpers.mjs`、`review-context.mjs` 与既有夹具保持懒加载 `candidates` 兼容）、以及 `extractErdEvidence` / `extractTimelineEvidence` / `readAnalysisCacheOnlySync` / `selectTimelineWindow` 旧参数签名兼容。
  - 不修改 `kit/skills/lib/static-gates-comment-hygiene.mjs` 的 `FIXTURE_FILE_RE` 与 `govern-checks.mjs` / `govern-docs.mjs` 既有注入锚点 `I157`、`I158`、`I159`、`I187`、`I441`、`I442`。
- **本期不做**：
  - 不引入任何第三方 AST 解析器或外部依赖（严守 Node 18+ `node:*` 零依赖）。
  - 不在产品层硬编码任何特定开源仓库或企业目录词，全部判定基于语言标准清单与目录结构角色。
  - 不重构 `visual-router.mjs` / `visual-layout-diagrams.mjs` 的既有几何布局算法。
- **复用既有模块**：
  - `kit/skills/lib/doc-facts.mjs`（`parseCommandCwdAndTargets`）单源支撑 `verify-tools-audit.mjs` 与 `govern-checks-hygiene.mjs` 识别 `cd <subdir> &&` 前缀；
  - `kit/skills/lib/static-analyzer.mjs`（`readAnalysisCacheOnlySync` 新增 `{ includeGraph: false }`）供 `govern-checks-hygiene.mjs` 零建图、零阻塞读取热度缓存；
  - `kit/skills/lib/static-gates-lexer.mjs`（`stripCodeCommentsLines`、`buildLexedViews`、`hasBehavioralAssertion`）作为词法剥离与单源断言内核；
  - `kit/skills/lib/git-core.mjs`（`matchGlob`）与 `kit/skills/lib/git.mjs`（`gitRun`、`posixPath`、`readTextSafe`）作为路径匹配与 Git 查询底层原语。
- **架构基线关系**：完全对齐 `docs/TDD.md` 四层单向依赖（L1 -> L2 -> L3 -> L4）、`arch-rules`、`SCC = 0`、单文件 `<= 800` 行与零第三方依赖不变量，无 Case 5 冲突。

## 二、设计方案与契约变更

### Deletion Test 清单（先删后合，越改越简）

| 删除 / 合并对象 | 原位置 | 根治动作与替代单源 |
| --- | --- | --- |
| 线性查重 `addUniq(arr, val)` | `kit/skills/lib/import-graph.mjs:68-70` | 整段删除，消除 `O(K^2)` 候选数组线性查重；`expandImportCandidates` 内改为局部 `Set` O(1) 去重 |
| 跨生态根全量广播 `orderedPkgRoots` | `kit/skills/lib/import-graph.mjs:57-66` | 整段删除；Python/JVM/TS 各自只消费同生态根表，图谱构建改用 `fileSet` 反向 O(1) Map 索引 |
| `extractImportsForArch` 扫描期热展开 `candidates` | `kit/skills/lib/import-graph.mjs:378-453` 与 `kit/skills/lib/static-analyzer.mjs:421` | 拆出零候选分配的 `extractImportSpecifiers` 供 `static-analyzer.mjs` 直调；`extractImportsForArch` 保留懒求值 `candidates` getter 兼容既有外部调用方，零无用分配 |
| JS/TS 逐匹配切片求行号 | `kit/skills/lib/import-graph.mjs:377` | 整段删除；改用单趟 `buildLineOffsets` + 二分查找 `offsetToLine` |
| `finalizeHygieneRepoLevel` 全仓 `analyzeRepoStatic` 回退 | `kit/skills/dev-govern/scripts/govern-checks.mjs:23,633` | 删除 `analyzeRepoStatic` 导入与回退调用，下沉为 `govern-checks-hygiene.mjs` 的零建图缓存直读（`readAnalysisCacheOnlySync({ includeGraph: false })`）+ 有界定点 `git log -n 200 --name-only -- <files>` |
| 重复定义的 `ASSERTION_RE` 副本 | `kit/skills/lib/static-gates.mjs:135` 与 `kit/skills/lib/static-gates-lexer.mjs:525` | 删除 `static-gates.mjs` 副本及 `DEFAULT_CORE_ASSERTION_RE` 别名，在 `static-gates-lexer.mjs` 维护唯一单源 `export const ASSERTION_RE` 并由 `static-gates.mjs` 重导出 |
| 两处重复的内联 `isExplicitTestFile` 正则 | `kit/skills/lib/static-gates-lexer.mjs:416` 与 `kit/skills/dev-govern/scripts/govern-tests.mjs:251` | 删除两处内联拷贝，收敛为 `static-gates-lexer.mjs` 唯一导出 `isExplicitTestFileName(baseName, testDeclCount)` |
| 两处重复的 `nodeScriptM` 脚本路径正则校验 | `kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs:103-111` 与 `kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs:426-434` | 删除两处不支持 `cd <subdir> &&` 的重复正则，统一复用 `kit/skills/lib/doc-facts.mjs` 单源 `findCommandMissingNodeScripts`（基于 `parseCommandCwdAndTargets`） |
| `prefillFeatureMapFromRepoMap` 自产机械占位字符串 | `kit/skills/lib/feature-map.mjs:464,470-471,491` | 删除在无注释时拼接 `[surface] name (path)` / `主入口 (path)` 的占位生成逻辑，无真实注释或符号时输出 `[]` |

### 接口 / 数据结构变更

1. **多栈工作区与 O(1) 反向导入索引（`import-graph-workspace.mjs`、`import-graph.mjs`、`static-analyzer.mjs`）**
   - `import-graph-workspace.mjs`：`PKG_ROOT_MANIFESTS` 同步补齐 `'setup.py'` 与 `'setup.cfg'`（同步纳入根文件探测循环），与 `pyRoots` 发现保持一致；`resolveWorkspaceImportContext(repoRoot, fileRelList)` 除保留 `pkgRoots` 向后兼容外，按生态拆分输出 `pyRoots`（`pyproject.toml`/`setup.py`/`setup.cfg`）、`jvmRoots`（`pom.xml`/`build.gradle`/`build.gradle.kts`）、`nodeRoots`（`package.json`）。
   - `resolveRustCrates(repoRoot, cargoDirs)` 遍历 `cargoDirs` 中**每一个** `Cargo.toml`（含任意 `<subdir>/Cargo.toml` 子目录 workspace），以所在目录 `dirRel` 为基准展开 `[workspace].members`（`joinRel(dirRel, pat)`）并跳过 `[workspace].exclude`；保留 `byName` / `byDir` 结构不变。
   - `import-graph.mjs` 新增导出：
     - `extractImportSpecifiers(relFile, text)`: 纯语法剥离注释抽取 `{ line, specifier, kind? }`，JS/TS 使用 `buildLineOffsets` + 二分查找求行号，不分配任何 `candidates`。
     - `extractImportsForArch(relFile, text, workspaceCtxOrGoModules)`: 内部复用 `extractImportSpecifiers`，为每条记录挂载可枚举懒求值 `candidates` getter（首次读取时才按同生态根 + `Set` 去重展开并缓存），100% 兼容 `repo-map-helpers.mjs`、`review-context.mjs`、`static-gates.mjs` 及全部既有测试。
     - `buildModuleResolutionIndex(fileSet, workspaceCtx)`: 单趟扫描 `fileSet` 构建 O(1) 查表结构：
       - `fileSet`、`dirIndex`、`goDirEntry: Map<dirRel, firstGoFile>`；
       - `pyModuleMap: Map<moduleSlash, string[]>`（针对 `.py` 剥除 `pyRoots` 与源码子目录 `src` 前缀及 `.py`/`__init__.py`）；
       - `jvmClassMap: Map<classSlash, string[]>`（针对 `.java`/`.kt`/`.kts` 剥除 `src/main/{java,kotlin}/` 及扩展名）；
       - TS/JS 路径查表：`tsWorkspace.packages` 子路径导入按首段/前两段（`@scope/pkg` 或 `pkg`）O(1) 查 `Map`，消除遍历全部 `tsPackages.entries()`；`tsconfigByDir` 与 `crateByDir` 按目录缓存归属。
     - `resolveImportWithIndex(relFile, imp, moduleIndex, workspaceCtx)`: 统一按语言 O(1) 解析目标文件（找不到返回 `null`）。
   - `static-analyzer.mjs`：
     - `finalizeAnalysisGraph` 扫描源码改调 `extractImportSpecifiers(f.rel, text)`；`buildGraphFromAnalyzedMap` 改用 `buildModuleResolutionIndex(fileSet, workspaceCtx)` + `resolveImportWithIndex(...)`。
     - `readAnalysisCacheOnlySync(repoRoot, { cacheRoot = null, includeGraph = true } = {})`：新增向后兼容布尔选项 `includeGraph`（默认 `true` 保持既有调用方全兼容）；传入 `includeGraph: false` 时跳过 `resolveWorkspaceImportContext` 与 `buildGraphFromAnalyzedMap`/`findSccs`，`< 2ms` 零建图直出 `cacheHit`、`churn`、`coChanges`、`headSha`、`tags`、`merges`、`mainline`。

2. **局部体检零全仓阻塞与 800L 职责下沉（`govern-checks.mjs`、`govern-checks-hygiene.mjs`）**
   - `govern-checks-hygiene.mjs`（506L -> ~555L，单向被 `govern-checks.mjs` 导入、`SCC = 0`）新增并导出：
     - `resolveOversizedChurnMap(workRoot, oversizedFiles, existingAnalysis)`: 三档热度查询——(1) 复用 `existingAnalysis?.churn`；(2) 调零建图 `readAnalysisCacheOnlySync(workRoot, { includeGraph: false })`；(3) 缓存未命中且 `oversizedFiles.length <= 50` 时执行单次定点 `gitRun(workRoot, ['--no-optional-locks', 'log', '-n', '200', '--name-only', '--format=', '--', ...paths], { timeoutMs: 4000 })`，超限或失败返回 `{}` 跳过升级，绝不触发全仓 `analyzeRepoStatic`。
     - `isMockHelperFile(rel)`（匹配 `/(?:^|\/)(?:mock_[^/]+|[^/]+_mock)\.[^/]+$/i`）与 `buildMockHelperLineMask(lines, ext)`（词法去注释并标记 `mock_*` 辅助函数声明体行区间，供安全/性能扫描跳过误报）。
   - `govern-checks.mjs`（767L -> ~772L，严守 `<= 800L`）：删除 `analyzeRepoStatic` 导入与回退调用，直接调用 `resolveOversizedChurnMap`、`isDoNotEditPath`、`isMockHelperFile` 与 `buildMockHelperLineMask`。

3. **单源断言、大小写敏感测试分类、`do-not-edit` 与 Go 自模块豁免（`static-gates-*`、`govern-tests.mjs`、`profile-sniffer.mjs`、`govern-docs.mjs`）**
   - `static-gates-comment-hygiene.mjs`：`TEST_FILE_RE` 移除 `/i` 标志并严格保持 Node 18+ 兼容（无 `(?i:...)`）：
     - 负向先行断言保留对任意大小写 `docs/{spec,specs,prd,todo,archive}/` 与 `.md`/`.mdx`/`.rst`/`.txt`/`.adoc`（如 `.MD`、`Docs/Specs/`）的准确排除；
     - 目录段（`[Tt][Ee][Ss][Tt][Ss]?`、`__[Tt][Ee][Ss][Tt][Ss]__`、`[Ss][Pp][Ee][Cc][Ss]?`、`[Ee]2[Ee]`、`[Ss][Rr][Cc]\/[Tt][Ee][Ss][Tt]`、`[Ss][Rr][Cc]\/[Ii][Tt]`、`\.[Tt][Ee][Ss][Tt][Ss]\/`）与通用后缀（`\.(?:[Tt][Ee][Ss][Tt]|[Ss][Pp][Ee][Cc])\.[^/]+$`、`_[Tt][Ee][Ss][Tt]\.[^/]+$`、`(?:^|\/)[Tt][Ee][Ss][Tt]_[^/]+\.[Pp][Yy]$`、`_[Uu][Nn][Ii][Tt][Tt][Ee][Ss][Tt]\.(?:[Cc][Cc]|[Cc][Pp][Pp])$`）兼容大小写；
     - `(?:Tests?|IT)\.(?:java|kt|cs|swift)$` 严格大小写敏感（`RateLimit.java`/`Audit.java`/`Exit.java` 判 `false`，`RateLimitTest.java`/`OrderIT.java` 判 `true`）。
   - `static-gates-lexer.mjs`：
     - 唯一单源 `export const ASSERTION_RE`：在保留既有断言家族与严禁匹配裸 `require(` / `test(` 的前提下，增加 Go `testify` 大写导出断言方法 `\brequire\.[A-Z]\w*\s*\(`（绝不误将 JS CommonJS `require.resolve(...)` / `require.context(...)` 判为断言！）与泛化断言函数 `\b(?:expect[A-Z]\w*|assert[A-Z_]\w*|Assert[A-Z_]\w*)\s*\(`（覆盖 `expectLogic(`、`assertOutput(`、`assert.Equal(` 等）。
     - 唯一单源 `export function isExplicitTestFileName(baseName, testDeclCount = 0)`：先以 `TEST_SUPPORT_BASENAME_RE = /\.(?:setup|helpers?|fixtures?)\./i` 排除测试支撑文件；再用大小写敏感 `(?:Tests?|IT)\.(?:java|kt|cs|swift)$` 与通用测试后缀判定，或 `testDeclCount > 0`。
   - `static-gates.mjs`：
     - 删除重复 `ASSERTION_RE`，从 `static-gates-lexer.mjs` 重导出 `ASSERTION_RE`、`isExplicitTestFileName`（保持 `GATE_ASSERTION_RE = ASSERTION_RE`）。
     - 新增导出 `isDoNotEditPath(rel, devProfile)`：统一按 `devProfile['do-not-edit']` glob 匹配（兼容目录尾斜杠如 `docs/archive/`、`vendor/`，通过 `matchGlob(p, pat)` 或 `p.startsWith(pat)`）。
     - `evaluateArchRules`：针对 `.go` 文件，除 `resolveWorkspaceImportContext` 外沿祖先目录直查最近 `go.mod` 并结合 `go.work` 确定 `selfMod`；当 `imp.specifier` 命中本地 Go 模块时仅生成规范本地路径候选（移除原始模块域名串避免误撞 `**/pkg/**`）；若 `selfMod.dirRel` 为子模块且 `imp.specifier` 为该子模块自导入且 `rule.to` 未显式指向 `${selfMod.dirRel}/` 内部，则自动豁免（单根 `go.mod` 仓内跨包禁引规则仍严格拦截）。
   - `profile-sniffer.mjs`：
     - `detectTestTierMetadata(repoRoot, fileRelList)` 补充扫描 `fileRelList` 中的子目录 `Cargo.toml` 与 `go.mod`；
     - `classifyTestFileTier` 对 `ext === 'rs'` 且 `(rel.startsWith('tests/') || rel.includes('/tests/'))` 始终返回 `{ tier: 'integration', reason: 'cargo-tests-dir' }`。
   - `govern-docs.mjs`（790L -> ~794L，严守 `<= 800L`）：在死链扫描、Mermaid 校验、文档过期 `checkDocChurnStaleness`（保留 `shouldSkipChurnFile` 原文以兼容 `I157`）与 `docs.tdd-module-drift` 中统一排除 `isDoNotEditPath(rel, devProfile)`。

4. **功能地图、单源 CWD 脚本校验、ERD 与浅克隆时间线实证化（`doc-facts.mjs`、`module-doc-extract.mjs`、`feature-map.mjs`、`feature-map-cluster.mjs`、`verify-tools-render.mjs`、`verify-tools-audit.mjs`、`govern-checks-hygiene.mjs`、`static-evidence-erd.mjs`、`static-evidence.mjs`、`visual-layout-charts.mjs`、`visual-render-client-diagrams.mjs`）**
   - `doc-facts.mjs`（593L -> ~628L）：基于既有 `parseCommandCwdAndTargets(command)` 导出单源 `findCommandMissingNodeScripts(workRoot, command)`：逐段识别 `node` 命令（跳过环境变量赋值及 `-e`/`--eval`/`-p`/`--print`/`-r`/`--require` 选项值）中的首个 `*.mjs`/`*.cjs`/`*.js` 脚本参数，结合当前段 `cwd` 与 `outside` 越界标志在 `workRoot` 内核验脚本存在性与仓内安全边界（禁止 `cd ..` 逃逸）。`verify-tools-audit.mjs` 与 `govern-checks-hygiene.mjs` 均删除各自重复的 `nodeScriptM` 正则并调用此单源函数。
   - `module-doc-extract.mjs`：
     - `pickParagraphFromLines` 与 `extractReadmeSummary` 跳过围栏代码块与 Markdown 表格行（`/^\s*\|/` 与分隔行 `/^\s*:?-{2,}:?\s*\|/`）；
     - `cleanAndTruncateSentence` 剥离 Javadoc `{@code ...}`、`{@literal ...}`、`{@link ...}`、`{@linkplain ...}`、`{@value ...}` 标签保留可读内容；超长截断时优先回退至词边界/标点边界（`>= 50%` 预算位置），绝不产生英文半词 `…`。
   - `feature-map-cluster.mjs` & `feature-map.mjs` & `verify-tools-render.mjs`：
     - `GENERIC_BARE_ID_SET` 扩展为 `new Set(['feature', 'index', 'main', 'mod', 'lib', '__init__', 'src', 'app', 'run', 'api'])`；
     - `feature-map.mjs` `sanitizeFeatureEntry(entry)` 对已显式传入的合法纯 ASCII `entry.id`（不含非 ASCII/CJK 字符且 `slugifyFeatureId(entry.id)` 非空）直接经 `slugifyFeatureId(entry.id)` 保留，不经 `GENERIC_BARE_ID_SET` 篡改既有手写 ID（保护 `fixtures-feature-map-v2.mjs:282` 的 `id: 'api'`、`fixtures-doc-graph.mjs:328` 与 `fixtures-kernel-dedup.mjs:302`），仅在 `entry.id` 缺失、含非 ASCII 或由 `prefillFeatureMapFromRepoMap` 自动推导新 ID 时调用 `deriveFeatureId`；
     - 新增 `pruneDanglingFeatureDependsOn(featureMap)` 过滤悬空与自环 `dependsOn`，由 `prefillFeatureMapFromRepoMap`、`mergeFeatureMapIncremental` 及 `handleSync` 写盘前调用，保证首次 `verify-tools sync` 产物 100% 通过 schema 与拓扑校验；
     - `prefillFeatureMapFromRepoMap` 仅在提取到真实 `extractModuleDocSummary` 或非空符号摘要（格式 `${name}: ${symbols.join(', ')} (${src})`，不命中机械占位正则）时写入 `businessFlows`，无注释无符号时置 `[]`，零自产自审失败占位符。
   - `static-evidence-erd.mjs`：
     - 激活门控收紧为 `const active = list.length >= 1 && finalRelations.length >= 1`（`threshold: '>=1 entity and >=1 relation edge'`），杜绝 0 连线空壳 ERD；
     - 扫描前按目录角色排序：Tier 0（`schema.prisma`/`schema.rb`、`migrations/`/`schema/`/`models/`/`entities/`/`db/`，且 `migrations/` 内按文件名逆序使最新迁移优先） > Tier 1（常规源码） > Tier 2（`deploy/`/`docker/`/`infra/`/`helm/`/`k8s/`/`charts/`/`initdb/`）。已由 Tier 0/1 定义的实体不受 Tier 2 副本覆写或混入过时字段。
   - `static-evidence.mjs`、`visual-layout-charts.mjs`、`visual-render-client-diagrams.mjs`：
     - `extractTimelineEvidence(analysis, { repoRoot } = {})` 当 Git 里程碑与标签去重后 `< 2` 且仓根文件集存在 `CHANGELOG.md`（或 `CHANGES.md`/`HISTORY.md`/`RELEASES.md`，优先按 `analysis.repoFiles` 定位避免测试夹具串读宿主仓）时，解析顶层 `#{1,2}` 版本节（跳过 `Unreleased`，提取版本号、可选日期与首条摘要），达到 `>= 2` 条即激活并返回 `sourceMode: 'changelog-fallback'`、`stats.sourceFile` 与诚实 `reason`。
     - `visual-layout-charts.mjs`：`selectTimelineWindow(events, stats = null, maxEvents = TIMELINE_MAX_EVENTS, { sourceMode = 'merge' } = {})` 将 `sourceMode` 透传给 `buildTimelineWindowSummary(...)`（由 `layoutTimelineDiagram` 传入 `{ sourceMode }`），当 `sourceMode === 'changelog-fallback'` 时输出「`CHANGELOG.md` 共 N 个版本 · …」来源摘要；`visual-render-client-diagrams.mjs` Inspector 同步展示「来源: CHANGELOG.md (浅克隆降级)」。

5. **套件 EOF 尾空行清零与 `preflight.mjs` 永久门禁（兼容 LF/CRLF 并跳过二进制）**
   - 清理 `kit/skills/lib/critique-diff.mjs`、`kit/skills/lib/doc-template-render.mjs`、`kit/skills/lib/git-core.mjs`、`kit/skills/lib/git-fast.mjs`、`kit/skills/lib/suite-inventory.mjs`、`kit/skills/templates/docs-tdd.md` 与 `kit/skills/dev-flow/scripts/flow-merge.mjs` 末尾多余空行，并运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`。
   - `scripts/dev/preflight.mjs` 新增导出 `checkKitTrailingBlankLines(ctx)` 并在 `runSuite` 阶段执行：遍历 `kit/` 下全部文件，以 `Buffer` 探测前 4096 字节跳过含 NUL (`0x00`) 的二进制文件，对文本文件内容用 `/\r?\n[ \t]*\r?\n+$/` 检测 LF 与 Windows CRLF 尾空行并报错阻断。

### 数据与状态变更

- 本次不改变 `analysis-cache.json` 的 `schemaVersion = 4` 与文件结构，不改变 `docs/feature-map.json` v1/v2 既有字段定义，不改变任务账本格式；`timeline` 图表数据新增可选 `sourceMode: 'changelog-fallback'`（向后兼容既有 `'merge' | 'first-parent'` 枚举）。

### 异常、回退与安全边界

- **大仓内存与时间上限**：`buildModuleResolutionIndex` 单趟扫描只存字符串键映射，不读取任何文件内容；`readAnalysisCacheOnlySync({ includeGraph: false })` 零建图、零 SCC、`<= 2ms` 直读 `churn`；定点 `git log` 严格设置 50 文件上限与 4000ms 超时，失败即降级跳过热度升级，永不阻塞体检。
- **Node 18+ 兼容**：禁用 ES2025 正则内联修饰符 `(?i:...)`，`TEST_FILE_RE` 与 `ASSERTION_RE` 仅使用标准 ES2018+ 语法。
- **路径穿越与目录逃逸**：`findCommandMissingNodeScripts` 基于 `parseCommandCwdAndTargets` 校验 `outside` 与 `workRoot` 边界，`cd /abs` 或 `cd ..` 逃逸出仓根直接报 `missing-script` / 阻断。
- **单文件行数与无环硬护栏**：`govern-checks.mjs`（767L）通过将定点热度与 `mock_*` 过滤下沉至 `govern-checks-hygiene.mjs`（506L -> ~555L）严守 `<= 780L`；`govern-docs.mjs`（790L）与 `static-gates-comment-hygiene.mjs`（785L）仅作单源接线严守 `<= 796L`；全部模块保持 `SCC = 0`。
- **并行切片文件隔离**：严守 E10B 独占文件零触碰，且对未改动的 `repo-map-helpers.mjs` 与 `review-context.mjs` 维持 `extractImportsForArch` 懒 `candidates` 接口 100% 兼容。

### 实现顺序

1. **Wave 1（图谱引擎、零建图缓存与局部体检止血）**：改造 `import-graph-workspace.mjs`、`import-graph.mjs`、`static-analyzer.mjs`、`govern-checks-hygiene.mjs`、`govern-checks.mjs`，消除性能核爆与全仓回退。
2. **Wave 2（单源断言与测试/架构门禁）**：改造 `static-gates-comment-hygiene.mjs`、`static-gates-lexer.mjs`、`static-gates.mjs`、`govern-tests.mjs`、`profile-sniffer.mjs`、`govern-docs.mjs`，并同步更新 `I70`。
3. **Wave 3（单源 CWD 校验、功能地图、ERD 与时间线）**：改造 `doc-facts.mjs`、`module-doc-extract.mjs`、`feature-map-cluster.mjs`、`feature-map.mjs`、`verify-tools-render.mjs`、`verify-tools-audit.mjs`、`govern-checks-hygiene.mjs`（接单源脚本校验）、`static-evidence-erd.mjs`、`static-evidence.mjs`、`visual-layout-charts.mjs`、`visual-render-client-diagrams.mjs`。
4. **Wave 4（EOF 尾空行门禁与双向回归/故障注入）**：清理 7 个 `kit/skills/` 文件尾空行，运行 `equip.mjs .`，在 `preflight.mjs` 增加 `checkKitTrailingBlankLines`，更新 `fixtures-multistack-scale.mjs` 并新增 `fixtures-scale-analyzer-govern.mjs` 与 `injections-data-scale-analyzer-govern.mjs`，跑通全量验证门禁。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 按语言反向 `Map` 索引 + `extractImportSpecifiers`（已选） | 单趟遍历 `fileSet` 建 `pyModuleMap`/`jvmClassMap`/`goDirEntry` 并对 TS 包名做 O(1) 前缀查表，`extractImportsForArch` 保留懒 `candidates` getter | 将 50k+ 文件 275 根构图复杂度从 `O(I * P^2)` 降至 `O(F + I)`，同时零改动兼容并行切片独占的 `repo-map-helpers.mjs` 与 `review-context.mjs` | 若未来所有调用方统一迁出 `extractImportsForArch` 可彻底移除懒 `candidates` 兼容层 |
| 在 `verify-tools-audit.mjs` 单独手写 `cd` 解析（否决） | 仅在 `verify-tools-audit.mjs` 内用 `command-lex.mjs` 解析 `cd`，保留 `govern-checks-hygiene.mjs:426-434` 原样 | 造成同一套 `nodeScriptM` 逻辑两处分叉，`govern-audit reconcile` 仍会对 `cd frontend && node ...` 误报 `docs.verify-tools-zombie`；复用既有 `doc-facts.mjs` `parseCommandCwdAndTargets` 更简洁且零重复 | 永不改回；单源 `findCommandMissingNodeScripts` 覆盖两处入口 |
| 在 `sanitizeFeatureEntry` 无条件对 `entry.id` 跑 `deriveFeatureId`（否决） | 每次读取/净化都对显式 `id: 'api'`/`'app'` 应用 `GENERIC_BARE_ID_SET` 改名 | 静默篡改用户或夹具中既有合法 `id: 'api'`，直接打断 `dependsOn: ['api']` 与 `flows` 引用链（破坏 `fixtures-feature-map-v2.mjs:282`） | 永不改回；仅在自动发现推导新 ID 时套用 `GENERIC_BARE_ID_SET` |
| 在 `govern-checks.mjs` 原地内联热度与 `mock_*` 过滤（否决） | 直接向 767L 的 `govern-checks.mjs` 增加 ~50 行新逻辑 | 必然突破单文件 800 行红线触发 `preflight` 阻断；下沉至其下游叶模块 `govern-checks-hygiene.mjs`（506L）既保 `SCC = 0` 又留足行数余量 | 永不改回 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/import-graph-workspace.mjs` | 修改 | `PKG_ROOT_MANIFESTS` 补 `setup.py`/`setup.cfg`；拆分 `pyRoots`/`jvmRoots`/`nodeRoots`；全量展开子目录 Cargo workspace `members` | `import-graph.mjs`、`static-analyzer.mjs`、`static-gates.mjs` |
| `kit/skills/lib/import-graph.mjs` | 修改 | 删 `addUniq`/`orderedPkgRoots`/切片行号；增 `extractImportSpecifiers`、二分行号、O(1) `buildModuleResolutionIndex`/`resolveImportWithIndex`、懒 `candidates` getter | `static-analyzer.mjs`、`static-gates.mjs`、`repo-map-helpers.mjs`、`review-context.mjs` |
| `kit/skills/lib/static-analyzer.mjs` | 修改 | 扫描期用 `extractImportSpecifiers`，构图期用 `buildModuleResolutionIndex` + `resolveImportWithIndex`；`readAnalysisCacheOnlySync` 增 `{ includeGraph = true }` | 全仓静态分析、局部体检缓存读取、架构图 |
| `kit/skills/dev-govern/scripts/govern-checks.mjs` | 修改 | 删 `analyzeRepoStatic` 回退，接入 `govern-checks-hygiene.mjs` 定点热度与 `mock_*` 过滤及 `isDoNotEditPath`（`<= 780L`） | `govern-audit` 局部与全仓体检 |
| `kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs` | 修改 | 新增 `resolveOversizedChurnMap`（`includeGraph: false` + 定点 `git log`）、`isMockHelperFile`、`buildMockHelperLineMask`；删 `nodeScriptM` 改调 `findCommandMissingNodeScripts` | `govern-checks.mjs`、`govern-audit reconcile` |
| `kit/skills/lib/static-gates-comment-hygiene.mjs` | 修改 | `TEST_FILE_RE` 移除 `/i`，保留 `docs/specs`/`.MD`/大写目录准确匹配，使 `(?:Tests?\|IT)\.(?:java\|kt\|cs\|swift)$` 大小写敏感 | `edit-gate`、`govern-*`、`feature-map`、`static-evidence` |
| `kit/skills/lib/static-gates-lexer.mjs` | 修改 | 单源 `ASSERTION_RE`（含 Go `require.[A-Z]\w*`/`assert.\w+` 与泛化断言函数，拒 `require.resolve`/`require.context`）与单源 `isExplicitTestFileName` | `static-gates.mjs`、`edit-gate.mjs`、`govern-tests.mjs` |
| `kit/skills/lib/static-gates.mjs` | 修改 | 重导出单源 `ASSERTION_RE`/`isExplicitTestFileName`；新增 `isDoNotEditPath`；`evaluateArchRules` 增强 Go 子模块自导入豁免 | `edit-gate.mjs`、`govern-checks.mjs`、`govern-docs.mjs`、`govern-tests.mjs` |
| `kit/skills/dev-govern/scripts/govern-tests.mjs` | 修改 | 复用单源 `isExplicitTestFileName` | `govern-audit` 测试体检 |
| `kit/skills/lib/profile-sniffer.mjs` | 修改 | `detectTestTierMetadata` 发现子目录 `Cargo.toml`/`go.mod`；Rust `*/tests/*.rs` 归 `integration` | `edit-gate.mjs`、`govern-tests.mjs` |
| `kit/skills/dev-govern/scripts/govern-docs.mjs` | 修改 | 死链/Mermaid/过期/TDD 漂移统一消费 `isDoNotEditPath` | `govern-audit` 文档体检 |
| `kit/skills/lib/doc-facts.mjs` | 修改 | 基于 `parseCommandCwdAndTargets` 导出单源 `findCommandMissingNodeScripts` | `verify-tools-audit.mjs`、`govern-checks-hygiene.mjs` |
| `kit/skills/lib/module-doc-extract.mjs` | 修改 | 跳过表格与代码块、剥离 Javadoc `{@code}`/`{@link}`/`{@literal}`、词边界截断 | `feature-map.mjs`、`verify-tools` |
| `kit/skills/lib/feature-map-cluster.mjs` | 修改 | `GENERIC_BARE_ID_SET` 补 `__init__`/`src`/`app`/`run`/`api` | `feature-map.mjs`、`repo-map` |
| `kit/skills/lib/feature-map.mjs` | 修改 | `sanitizeFeatureEntry` 保留已显式存在的合法 ASCII `entry.id`；写盘前清理悬空/自环 `dependsOn`；无真实注释时停产机械占位 `businessFlows` | `verify-tools sync/audit`、`repo-map`、所有既有 v2 feature-map |
| `kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs` | 修改 | `handleSync` 确保悬空依赖清理后写盘与渲染 | `verify-tools sync` |
| `kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs` | 修改 | 删重复 `nodeScriptM`，改调 `doc-facts.mjs` 单源 `findCommandMissingNodeScripts` | `verify-tools audit` |
| `kit/skills/lib/static-evidence-erd.mjs` | 修改 | 激活要求 `relations >= 1`；目录角色优先级（`migrations`/`schema` > 常规 > `deploy/`） | `architecture-map.html` ERD 页签 |
| `kit/skills/lib/static-evidence.mjs` | 修改 | 浅克隆 `timeline` 降级解析 `CHANGELOG.md`（`sourceMode: 'changelog-fallback'`） | `architecture-map.html`、`visual-brief` |
| `kit/skills/lib/visual-layout-charts.mjs` | 修改 | `selectTimelineWindow` 透传 `sourceMode` 至 `buildTimelineWindowSummary`，诚实展示 `changelog-fallback` 来源 | 时间线 HUD 摘要 |
| `kit/skills/lib/visual-render-client-diagrams.mjs` | 修改 | 时间线 Inspector 展示 `changelog-fallback` 来源说明 | 离线交互架构图 Inspector |
| `scripts/dev/preflight.mjs` | 修改 | 新增并执行 `checkKitTrailingBlankLines`（支持 `/\r?\n[ \t]*\r?\n+$/` 兼顾 CRLF/LF 并跳过二进制） | `preflight.mjs` 自检与 CI |
| `kit/skills/` 7 个尾空行文件 + `.agents/skills/` | 修改 | 清理 EOF 尾空行并同步 `.agents/skills/` 镜像 | `git diff --check`、`equip.mjs --check` |
| `scripts/dev/fixtures-scale-analyzer-govern.mjs`(new) | 新增 | C1–C7 正反双向行为与大仓性能回归测试 | `scripts/dev/fixtures.mjs` |
| `scripts/dev/injections-data-scale-analyzer-govern.mjs`(new) | 新增 | 本切片核心防线定向故障注入数据 | `scripts/dev/verify-injections.mjs` |
| `scripts/dev/fixtures-multistack-scale.mjs` | 修改 | 更新 `multistack-scale-c3` ERD 测试数据以匹配 `edges >= 1` 门控 | `scripts/dev/fixtures.mjs` |
| `scripts/dev/injections-data-workflow.mjs` | 修改 | 对齐 `I70` 至单源 `static-gates-lexer.mjs` | `scripts/dev/verify-injections.mjs` |

- **对外可见的变化**：
  - `import-graph.mjs` 新增导出 `extractImportSpecifiers`、`buildModuleResolutionIndex`、`resolveImportWithIndex`；`static-analyzer.mjs` `readAnalysisCacheOnlySync` 新增可选 `{ includeGraph = true }`；`doc-facts.mjs` 新增导出 `findCommandMissingNodeScripts`；`static-gates.mjs` 新增导出 `isDoNotEditPath`、`isExplicitTestFileName`；`preflight.mjs` 新增导出 `checkKitTrailingBlankLines`。
  - `extractErdEvidence` 激活条件收紧为 `entities >= 1 && relations >= 1`；`extractTimelineEvidence` 在浅克隆仓存在 `CHANGELOG.md` 时输出 `sourceMode: 'changelog-fallback'`。
- **需要同步改的地方**：
  - 运行 `node scripts/equip.mjs .` 保持 `.agents/skills/` 与 `kit/skills/` 字节级一致；
  - 若 `docs/TDD.md` 描述涉及单源导出变更则随同对齐，并确认 `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs` 与 `node scripts/dev/verify-injections.mjs` 全绿。

## 五、冻结的验收标准

- [x] C1: 静态导入图谱 O(1) 索引、子目录 Cargo workspace 与大仓性能回归：`import-graph.mjs` 不再存在线性 `addUniq` 与热路径预展开；`import-graph-workspace.mjs` 的 `PKG_ROOT_MANIFESTS` 包含 `setup.py`/`setup.cfg` 并支持子目录 `<subdir>/Cargo.toml` `[workspace] members` 跨 crate 解析；在模拟 10,000+ 文件 / 275 跨生态包根仓库下，构图与全量解析耗时 `< 2000ms` 且正确解析 Python/Java/Kotlin/Rust/Go/TS 本地边并忽略外部包（由 `node scripts/dev/fixtures.mjs --domain scale-analyzer-govern` 与 `node scripts/dev/fixtures.mjs --domain multistack-scale` 实证通过）。
- [x] C2: 局部体检零全仓扫描与零建图直读缓存：`kit/skills/dev-govern/scripts/govern-checks.mjs` 不再导入或调用 `analyzeRepoStatic` 且行数 `<= 800L`；`readAnalysisCacheOnlySync(root, { includeGraph: false })` 零建图返回 `churn`（`nodes.length === 0`）；在含超限文件的仓库上以 `--scope <subdir> --quiet` 运行体检时，不触发全仓静态分析且对命中子集在热缓存与冷仓定点 `git log` 下均正确完成热度升级判定（由 `node scripts/dev/fixtures.mjs --domain scale-analyzer-govern` 与 `--domain r5-static-gates` 实证通过）。
- [x] C3: 单源断言与大小写敏感测试分类去误报：`TEST_FILE_RE` 对 `RateLimit.java`/`Audit.java`/`Exit.java` 及大写文档路径（如 `<docs>/Specs/demo.MD`）判 `false`、对 `RateLimitTest.java`/`OrderIT.java` 及大写测试目录（如 `<pkg>/Tests/App.ts`）判 `true`；全仓仅在 `static-gates-lexer.mjs` 存在唯一 `ASSERTION_RE` 定义（`static-gates.mjs` 重导出），精准识别 Go `require.NoError`/`assert.Equal` 与 `expectLogic`/`assertOutput`，同时严格拒把裸 `require('fs')`、`require.resolve('fs')`、`require.context('./', false)` 判为断言；`isExplicitTestFileName` 排除 `.setup.`/`.helper.`/`.fixture.`；Rust 子目录集成测试 `<crate>/tests/*.rs` 归类为 `integration`；`evaluateArchRules` 自动豁免 Go 子模块自导入且仍拦截跨模块禁引；`govern-checks` 与 `govern-docs` 统一尊重 `do-not-edit` 并排除 `mock_*` 辅助误报（由 `node scripts/dev/fixtures.mjs --domain scale-analyzer-govern` 实证通过）。
- [x] C4: `feature-map` / 单源 CWD 脚本校验与洁净同步：`sanitizeFeatureEntry` 保留已显式存在的合法 ASCII `entry.id`（如 `api`/`app`，`fixtures-feature-map-v2`/`fixtures-doc-graph`/`fixtures-kernel-dedup` 零破坏），自动推导时 `GENERIC_BARE_ID_SET` 防止 `__init__`/`src`/`app`/`run`/`api` 碰撞；首次 `verify-tools sync` 清理悬空/自环 `dependsOn` 且不自产 `[surface] name (path)` / `主入口 (path)` 机械占位符，`verify-tools audit` 零 schema/topology/placeholder 报错；`verify-tools-audit.mjs` 与 `govern-checks-hygiene.mjs` 统一复用 `doc-facts.mjs` `findCommandMissingNodeScripts` 识别 `cd <subdir> && node scripts/check.mjs`（正例放行、缺失或越界逃逸拦截）；`module-doc-extract` 跳过 Markdown 表格与围栏代码、剥离 Javadoc `{@code ...}` 且按词边界截断零半词 `…`（由 `node scripts/dev/fixtures.mjs --domain scale-analyzer-govern`、`--domain feature-map-v2` 与 `--domain deentropy-visual-freshness` 实证通过）。
- [x] C5: ERD 零空壳激活与浅克隆时间线 `CHANGELOG.md` 诚实降级：0 关系孤立实体表集合不再激活 `erd`（`active: false`）；同时存在 `migrations/` 与旧 `deploy/` SQL 副本时 `migrations/` 胜出且不被 `deploy/` 覆写；浅克隆（1 提交 0 标签）但含 `CHANGELOG.md` 顶层版本节的仓库激活 `timeline` 且 `sourceMode === 'changelog-fallback'`，`selectTimelineWindow` 透传 `sourceMode` 使 HUD 摘要与 Inspector 如实标明 `CHANGELOG.md` 来源，且无 `CHANGELOG.md` 的单提交仓仍保持 `timeline` 不激活（由 `node scripts/dev/fixtures.mjs --domain scale-analyzer-govern`、`--domain timeline-mainline` 与 `--domain diagram-deentropy` 实证通过）。
- [x] C6: `kit/` 文本文件零 EOF 尾空行（LF 与 CRLF 双兼容）与 `preflight.mjs` 永久门禁：7 个既有 `kit/skills/` 文件尾空行清零并同步至 `.agents/skills/`，`git diff --check` 退出码 0；`preflight.mjs` 的 `checkKitTrailingBlankLines` 对含 `\n\n` 与 `\r\n\r\n` 尾空行的文本文件必报失败、对含 NUL 字节的二进制文件安全跳过，且在真实仓返回 0 失败（由 `node scripts/dev/preflight.mjs` 与 `node scripts/equip.mjs . --check` 实证通过）。
- [x] C7: 结构红线、并行切片零冲突与全量门禁全绿：所有改动及新增 `.mjs` 严格 `<= 800` 行（尤其 `govern-checks.mjs`、`govern-docs.mjs`、`static-gates-comment-hygiene.mjs`、`govern-checks-hygiene.mjs`）、`SCC = 0`、零第三方依赖、零 emoji、零触碰并行切片独占文件；`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/verify-injections.mjs --only I70,I157,I158,I159,I1001,I1002,I1202` 加上新增本切片注入点、`node scripts/equip.mjs . --check`、`node scripts/review.mjs .` 与 `node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 全部退出码 0。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`one-way`（触及 `AGENTS.md` Dev Profile 登记的 `high-risk` 路径 `kit/` 与 `scripts/dev/preflight.mjs`，不涉及弱化门禁或外部发版，须独立盲审 + 两阶段故障注入）；回滚做法：合入前直接关闭 PR 或重置分支，合入后通过 `git revert <merge-sha>` 并执行 `node scripts/equip.mjs .` 恢复 `.agents/skills/` 同步。
- **高风险路径**：`kit/skills/lib/`（多技能共享静态分析、门禁与证据内核）、`kit/skills/dev-govern/scripts/`、`kit/skills/dev-verify-tools/scripts/`、`scripts/dev/preflight.mjs`。
- **故障注入预演**：复用 `scripts/dev/verify-injections.mjs` 与 `scripts/dev/fixtures.mjs` 隔离注入框架，在 `scripts/dev/injections-data-scale-analyzer-govern.mjs`(new) 登记并演练以下注入点必红并还原变绿：
  1. 恢复 `TEST_FILE_RE` `/i` 标志 -> C3 `RateLimit.java` 反面用例必红；
  2. 在 `static-gates-lexer.mjs` 将 `require\.[A-Z]\w*` 放宽为 `require\.\w+` 或裸 `require(` -> C3 `require.resolve` 与 `I70` 必红；
  3. 破坏 `static-evidence-erd.mjs` `finalRelations.length >= 1` 门控 -> C5 0 关系空壳反面用例必红；
  4. 破坏 `doc-facts.mjs` `findCommandMissingNodeScripts` 的 `cd` 工作目录拼接 -> C4 `verify-tools-audit` 与 `govern-checks-hygiene` 双处用例必红；
  5. 破坏 `preflight.mjs` `checkKitTrailingBlankLines` 的 CRLF 检测 -> C6 Windows `\r\n\r\n` 尾空行反面用例必红。

## 七、上线与兼容策略

- **灰度与开关**：纯内部引擎与静态门禁增强，无需特性开关；所有新能力默认生效。
- **数据迁移**：零持久化结构迁移；既有 `analysis-cache.json`（v4）与 `docs/feature-map.json`（v1/v2）原样兼容读取。
- **向后兼容**：
  - `extractImportsForArch(rel, text, wsOrGoModules)` 通过懒 `candidates` getter 保持对 `repo-map-helpers.mjs`、`review-context.mjs` 与既有夹具 100% 兼容；
  - `readAnalysisCacheOnlySync` 默认 `includeGraph = true`，`selectTimelineWindow` 默认 `sourceMode = 'merge'`，`extractErdEvidence(repoRoot, repoFiles)` 与 `extractTimelineEvidence(analysis)` 保持旧参调用向后兼容；
  - `sanitizeFeatureEntry` 保留已显式存在的合法 ASCII `entry.id`，`ASSERTION_RE` 与 `GATE_ASSERTION_RE` 继续从 `kit/skills/lib/static-gates.mjs` 原名重导出，下游零破坏。

## 澄清与补充记录

- Round 1 独立架构内审（`crit-slice-e10a-r1`）全部 5 项 Must Fix（MF-1 `sanitizeFeatureEntry` 保留显式 ASCII `entry.id`；MF-2 单源 `doc-facts.mjs` `findCommandMissingNodeScripts` 同步替换 `verify-tools-audit.mjs` 与 `govern-checks-hygiene.mjs`；MF-3 辅助下沉 `govern-checks-hygiene.mjs` 保 `govern-checks.mjs <= 800L` 与 `readAnalysisCacheOnlySync({ includeGraph: false })`；MF-4 收紧 `\brequire\.[A-Z]\w*\s*\(` 拒判 `require.resolve`/`require.context`；MF-5 CRLF/二进制 `preflight.mjs` 尾空行检查、`TEST_FILE_RE` 大小写负向先行断言、`selectTimelineWindow` 透传 `sourceMode`、`PKG_ROOT_MANIFESTS` 补 `setup.py`/`setup.cfg`）已全量吸收落地。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：按 C1-C7 完整落地 4 个波次改造：
  1. `import-graph-workspace.mjs` / `import-graph.mjs`（792L）/ `static-analyzer.mjs`（707L）：拆分 `pyRoots`/`jvmRoots`/`nodeRoots` 并展开子目录 Cargo workspace，删除 `addUniq` 与热路径预展开，改用二分行号表、零分配 `extractImportSpecifiers`、O(1) `buildModuleResolutionIndex`/`resolveImportWithIndex` 与 `readAnalysisCacheOnlySync({ includeGraph: false })`；
  2. `govern-checks-hygiene.mjs`（577L）/ `govern-checks.mjs`（774L）：删全仓 `analyzeRepoStatic` 回退，下沉定点有界热度查询与 `mock_*` 过滤，统一接入 `isDoNotEditPath`；
  3. `static-gates-comment-hygiene.mjs`（784L）/ `static-gates-lexer.mjs`（581L）/ `static-gates.mjs`（692L）/ `govern-tests.mjs` / `profile-sniffer.mjs` / `govern-docs.mjs`（791L）：收敛唯一单源 `ASSERTION_RE` 与 `isExplicitTestFileName`，`TEST_FILE_RE` 去全局 `/i` 精确区分大小写，补齐 Rust `*/tests/*.rs` 归类、Go 子模块自导入豁免及 `do-not-edit` 统一过滤；
  4. `doc-facts.mjs`（647L）/ `module-doc-extract.mjs` / `feature-map-cluster.mjs` / `feature-map.mjs`（749L）/ `verify-tools-render.mjs` / `verify-tools-audit.mjs` / `static-evidence-erd.mjs` / `static-evidence.mjs`（711L）/ `visual-layout-charts.mjs` / `visual-render-client-diagrams.mjs`：单源 `findCommandMissingNodeScripts`、保留显式合法 ASCII `entry.id`、清理悬空 `dependsOn` 与停产机械占位、ERD `relations >= 1` 与目录角色优先级、浅克隆 `CHANGELOG.md` 降级透传；
  5. 清零 7 个 `kit/skills/` 文件 EOF 尾空行，`scripts/dev/preflight.mjs` 落盘 `checkKitTrailingBlankLines` 永久门禁，新增 `fixtures-scale-analyzer-govern.mjs` 与 `injections-data-scale-analyzer-govern.mjs`（`I1301..I1306`）并迁移 `multistack-scale-c3` 与 `I70`。
- **与草案的差异**：无设计偏离；在 `visual-render-client-diagrams.mjs` 中顺手复用了既有短别名（`ST0`/`IA0`/`B0`/`MK1`/`LN`）以保证 10 页签架构图 HTML 体积稳定满足 `[VisualLayoutV2-C8]` 的 90KB 红线，并在 `govern-docs.mjs` 的 `checkEvergreenAuthorityDocs` 调用前同样按 `isDoNotEditPath` 过滤 `do-not-edit` 目录以彻底闭环 C3。
- **关联同步文件**：已执行 `node scripts/equip.mjs .` 同步 `.agents/skills/`（195 文件字节一致），同步更新 `docs/TDD.md` 并重渲染 `docs/architecture-map.html`。
