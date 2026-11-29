---
kind: spec
title: 跨多栈导入图、76k 规模流式备份、Feature Map 聚类与无截断定位根治
status: implemented
tier: L3
created: 2026-11-29
updated: 2026-11-29
issue: 266
pr: null
branch: feat/multistack-scale-analyzer-engine
owner: plan-slice-c-engine
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=crit-slice-c-r2, round=2, sha=edda292f08f9, summary=Round 2 独立复核通过：MF-1..MF-5 全部在 SPEC/Todo 闭环且零矛盾，audit 2/2 零告警，24 项 scope_files 与 Slice D 零重叠，arch-rules/SCC=0/800L 及 25 处既有故障注入锚点全部兼容。)"
related_prd: null
related_todo: ../todo/261129-issue266-multistack-scale-analyzer-engine-todo.md
high_risk_paths: [scripts/lib/, kit/]
scope_files: [scripts/backup.mjs, scripts/lib/tar.mjs, scripts/zip.mjs, kit/skills/lib/tool-owned.mjs, kit/skills/lib/git.mjs, kit/skills/lib/import-graph.mjs, kit/skills/lib/import-graph-workspace.mjs, kit/skills/lib/static-analyzer.mjs, kit/skills/lib/static-evidence-extractors.mjs, kit/skills/lib/static-evidence.mjs, kit/skills/lib/static-evidence-erd.mjs, kit/skills/lib/visual-layout-diagrams.mjs, kit/skills/lib/visual-render-svg.mjs, kit/skills/lib/profile-sniffer.mjs, kit/skills/lib/profile-sniffer-packages.mjs, kit/skills/lib/profile-sniffer-ci.mjs, kit/skills/dev-explore/scripts/repo-map.mjs, kit/skills/dev-explore/scripts/repo-map-helpers.mjs, kit/skills/lib/feature-map.mjs, kit/skills/lib/feature-map-graph.mjs, kit/skills/lib/feature-map-cluster.mjs, kit/skills/lib/doc-locator.mjs, kit/skills/lib/static-gates.mjs, scripts/dev/fixtures-multistack-scale.mjs]
---

# 跨多栈导入图、76k 规模流式备份、Feature Map 聚类与无截断定位根治 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块引擎重构与契约扩展，触及 `scripts/lib/` 与 `kit/` 高风险路径） |
| 创建 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / Issue / PR | `feat/multistack-scale-analyzer-engine` / #266 / 未关联 |
| 负责人 / 内审状态 | plan-slice-c-engine / `passed` |
| 规划态 | `autonomous`（需求边界与七项根因已由四仓盲测事实冻结，无未决业务歧义） |
| 关联 PRD / Todo | 无（独立 L3 切片 C） / `docs/archive/todo/261129-issue266-multistack-scale-analyzer-engine-todo.md` |

- **变更一句话**：治愈四仓超大型企业盲测暴露的 ZIP32 65535 崩盘、跨多栈导入图 0 边、50k/6k 截断、热渲染 3 遍读盘、ERD 假表与 SQL 串表、CI 误判、CJK Feature ID 碰撞及定位截断七类根因，全程零第三方依赖、所有 `.mjs <= 800L` 且 `SCC = 0`。

## 系统变更全景

```mermaid
flowchart LR
  Scan["无截断索引扫描"] --> Cache["单遍分析缓存"]
  Scan --> Loc["路径粗筛定位"]
  Cache --> Ev["保真证据抽取"]
  Cache --> Map["聚类与入口图"]
  Bk["流式备份降级"] --> Gate["正反回归夹具"]
  Ev --> Gate
  Map --> Gate
  Loc --> Gate
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `scripts/backup.mjs`, `scripts/lib/tar.mjs`, `scripts/zip.mjs` | 改造 | ZIP32 超限自动降级 `tar.gz` + 流式分块打包解包，去 512MB 总量死上限 |
| `kit/skills/lib/import-graph.mjs`, `kit/skills/lib/import-graph-workspace.mjs` (new), `kit/skills/lib/static-gates.mjs` | 改造 / 新增 | 单源多栈 `pkgRoots`/Cargo/TS/Java/Python 导入图解析 |
| `kit/skills/lib/tool-owned.mjs`, `kit/skills/lib/git.mjs`, `kit/skills/lib/static-analyzer.mjs` | 改造 | 单源 `isNonRuntimeArtifactPath`、去 50k 截断、v3 缓存单遍摘要 |
| `kit/skills/lib/static-evidence-extractors.mjs` (new), `kit/skills/lib/static-evidence.mjs`, `kit/skills/lib/static-evidence-erd.mjs`, `kit/skills/lib/visual-layout-diagrams.mjs`, `kit/skills/lib/visual-render-svg.mjs` | 新增 / 改造 | 复用缓存免 3 遍读盘；时序入口优先、Rust 噪音过滤、括号配对 SQL、透传 `totalFieldCount` 与 `aflds<=48` |
| `kit/skills/lib/profile-sniffer.mjs`, `kit/skills/lib/profile-sniffer-packages.mjs`, `kit/skills/lib/profile-sniffer-ci.mjs` (new) | 改造 / 新增 | `vendored` 排除、`workingDirectory` 隔离、POSIX 内置拦截与根清单优先 |
| `kit/skills/dev-explore/scripts/repo-map.mjs`, `kit/skills/dev-explore/scripts/repo-map-helpers.mjs`, `kit/skills/lib/feature-map.mjs`, `kit/skills/lib/feature-map-graph.mjs`, `kit/skills/lib/feature-map-cluster.mjs` (new) | 改造 / 新增 | Cargo 入口、去误提级、CJK 唯一 ID、生态亲和、测试邻近与双向目录前缀匹配 |
| `kit/skills/lib/doc-locator.mjs` | 改造 | Git 索引路径词干粗筛去 6k 截断、测试夹具 `0.45x` 降权、必出 `truncated`/`totalRepoFiles` |
| `scripts/dev/fixtures-multistack-scale.mjs` (new) | 新增 | 覆盖 C1–C7 全量正反双向断言（自动注册，不改调度主文件） |

## 一、背景与边界声明

- **要改什么**：根治超大型异构仓库在写前快照、多语言导入图、全仓静态分析缓存、多图证据保真、CI 命令嗅探、Feature Map 聚类匹配与文档代码按需定位七个引擎模块的规模上限与语义失真。
- **不改什么**：保持 `createBackup`/`ensurePreWriteBackup`/`restoreBackup` 同步调用签名与 `index.json` 既有字段向后兼容；保持 `extractImportsForArch`/`expandImportCandidates` 对旧 `goModules[]` 入参及 `extractErdEvidence(repoRoot, repoFiles)` 2 参调用兼容；保持 `zip.mjs` 远程更新包 `MAX_UNCOMPRESSED_TOTAL = 20MB` 防炸弹默认上限；保持 `isStaticAnalysisExcludedPath` 放行用户自定义 `.agents/skills/<custom>/` 与 `USER_EXTENSION_SLOTS` 及 `.github/workflows/`；保留 `kit/skills/lib/feature-map-graph.mjs` 的 `matchTestsForSourceFile` 原位实现（含跨生态拦截行以守护 `scripts/dev/injections-data-w6b.mjs` I439）及 `kit/skills/dev-explore/scripts/repo-map.mjs` 的 `isHiddenAgentOrArtifactFile` 委托壳（守护 `scripts/dev/injections-data-gates.mjs` I123）；严禁改动 `scripts/dev/fixtures.mjs` 本体与 Slice D 独占模块（流程调度、治理审计、契约回查、接入勘察与配置合成脚本）。
- **本期不做**：不实现 ZIP64 编码器；不引入 AST 解析器或任何第三方 npm 依赖；不改动 HTML 布局几何算法（仅透传 ERD `totalFieldCount` 计算真实 `extraFieldCount`）与 UI 主题皮肤；不触碰流程编排、Issue 模板填充或 `AGENTS.md` 区域合成逻辑。
- **复用既有模块**：复用 `kit/skills/lib/git-index-fast.mjs` 的 `readGitIndexPathsFast`、`kit/skills/lib/profile-sniffer-packages.mjs` 的 `readJsoncSafe`/`VENDOR_OR_EXAMPLE_SKIP_DIRS`、`kit/skills/lib/static-gates-lexer.mjs` 的 `stripCodeCommentsLines`、`kit/skills/lib/static-gates-comment-hygiene.mjs` 的 `isTestOrFixtureFile`、`kit/skills/lib/tool-owned.mjs` 的 `isToolOwnedPath`/`isUserExtensionSlot` 与 `kit/skills/lib/git-core.mjs` 的 `sha256Text`。
- **架构基线关系**：严格遵循 `docs/TDD.md` 的零第三方依赖、单一真相源、仓外缓存零工作区污染与 `arch-rules`（`kit/**` 绝不依赖 `scripts/lib/**` 或 `scripts/dev/**`），所有新增子模块均置于同层下沉方向以保证 `SCC = 0` 且所有 `.mjs <= 800L`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **C1 备份自动降级与流式编解码**：
   - `scripts/zip.mjs` 导出常量 `ZIP32_MAX_ENTRIES = 0xffff`、`ZIP32_MAX_BYTES = 0x7fffffff` 供 `writeZip` 与 `scripts/backup.mjs` 单源共用。
   - `scripts/backup.mjs` 导出纯判定函数 `resolveBackupFormatDecision({ format, entryCount, totalBytes, maxZipEntries = ZIP32_MAX_ENTRIES, maxZipBytes = ZIP32_MAX_BYTES })`；`createBackup`、`ensurePreWriteBackup` 与 CLI `main` 将未显式指定格式标为 `format = undefined`（同时允许 `createBackup` 接收可选测试阈值覆盖 `maxZipEntries`/`maxZipBytes` 以支持毫秒级双向证伪）；未显式指定格式且触及阈值时自动切换 `tar.gz` 并在返回值与 `index.json` 写入 `autoFallbackReason`（`'entries-exceed-zip32'` 或 `'bytes-exceed-zip32'`）；显式传 `format: 'zip'` 超限时仍由 `writeZip` 显式抛错。
   - `scripts/lib/tar.mjs` 抽取单源 `encodeTarEntryChunks` 与增量 512B 状态机 `createTarStreamParser({ onEntry, maxEntryBytes })`，导出同步流式 `packTarGzipToFileSync(entries, destPath, { level, chunkTargetBytes })`（RFC 1952 标准 multi-member gzip，按 4MB 分块压缩落临时文件并原子 rename，member `FEXTRA` 写入 `PF` 4 字节长度标签供 O(1) 内存逐段同步跳转）与 `unpackTarGzipFileSync(archivePath, onEntry, { maxEntryBytes })`（兼容无 `PF` 标签的历史单-member `.tar.gz`），并导出基于 `createGzip`/`createGunzip` 的异步流接口 `packTarGzipStream`/`unpackTarGzipStream`。
   - `restoreBackup` 恢复 `.tar.gz` 执行**两遍 O(1) 内存流式管线**：第 1 遍只校验全部条目的 `assertSafeRelPath`、单文件 `MAX_BACKUP_FILE_BYTES`（20MB）与 tar/gzip 校验和并收集 `existingPaths`（零落盘、不保 `data` 引用）；全部通过后非 `dryRun` 才执行第 2 遍逐条目 `writeAtomic` 写盘并即刻释放 Buffer，彻底杜绝后段坏条目导致工作区半覆盖。恢复 `.zip` 传 `maxTotalBytes: Infinity` 移除 512MB 总量死上限（保留 `MAX_RESTORE_TOTAL_BYTES` 导出向下兼容），全路径强制保留 20MB 单文件上限与 `assertSafeRelPath` 路径穿越拦截。
2. **C2 跨多栈导入图单源化**：
   - 新增 `kit/skills/lib/import-graph-workspace.mjs` (new)，导出 `resolveWorkspaceImportContext(repoRoot, fileRelList)`：一次发现并缓存 `goModules`、`pkgRoots`（含 `pom.xml`/`build.gradle`/`build.gradle.kts`/`package.json`/`pyproject.toml`/`go.mod`/`Cargo.toml` 的目录列表，按深度降序）、`rustCrates`（解析根 `Cargo.toml` `[workspace].members` 与各 crate `[package].name`/`[lib].path`/`srcDir`）及 `tsWorkspace`（子包 `package.json#name` 源码入口 + `tsconfig.json` `baseUrl`/`paths`，经 `readJsoncSafe` 解析）。
   - `kit/skills/lib/import-graph.mjs` 的 `extractImportsForArch` 与 `expandImportCandidates` 第 3 参兼容旧 `goModules[]` 数组与新 `workspaceCtx` 对象：Java/Kotlin 扩展 `<pkgRoot>/src/main/java` 与 `<pkgRoot>/src/main/kotlin`；Python 扩展 `<pkgRoot>/<mod>.py`、`<pkgRoot>/src/<mod>.py` 及 `__init__.py`；Rust 保留 `crate::`/`self::`/`super::` 与分组 `use` 展开，锚定当前 crate `srcDir`、支持 Rust 2018+ `<stem>/<submod>.rs` 与 workspace 跨 crate 映射；TS/JS 解析 workspace 包名、`tsconfig` `baseUrl`/`paths` 与子包 `@/` -> `<pkgRoot>/src/`。`static-analyzer.mjs`、`repo-map-helpers.mjs`、`static-gates.mjs` 统一复用 `resolveWorkspaceImportContext`。
3. **C3 单源非运行时过滤、无截断与 v3 增量缓存**：
   - `kit/skills/lib/tool-owned.mjs` 导出单源 `NON_RUNTIME_HIDDEN_DIRS`、`NON_RUNTIME_SEGMENT_NAMES` 与 `isNonRuntimeArtifactPath(rel, { preserveUserExtensions = false } = {})`，覆盖隐藏工具/IDE 目录（`.agents`/`.claude`/`.codex`/`.cursor`/`.semgrep`/`.depot`/`.flox`/`<repo>/.github/actions`/`.vscode`/`.vim`/`.zed`；`preserveUserExtensions: true` 时仅排除 `isToolOwnedPath` 并放行自定义扩展，且所有模式均放行 `.github/workflows/`）及非运行时目录（`devenv`/`e2e-playwright`/`testdata`/`fixtures`/`__mocks__`/`vendored`/`docs`/`test-case`/`test-cases`/`qa-repro`）。
   - `kit/skills/lib/static-analyzer.mjs` re-export `isNonRuntimeArtifactPath`，令 `isStaticAnalysisExcludedPath(rel)` 委托 `isNonRuntimeArtifactPath(rel, { preserveUserExtensions: true })`；移除 `static-analyzer.mjs` 与 `kit/skills/lib/git.mjs` 中 `maxFiles = 50000` 默认硬截断（改默认 `Infinity`，先执行 `excludeFn` 过滤再做 `probeBinary`）。
   - 升级 `ANALYSIS_CACHE_SCHEMA_VERSION = 3`，新增叶子模块 `kit/skills/lib/static-evidence-extractors.mjs` (new) 提供单文件纯提取器 `extractFileClassEvidence`、`extractFileLifecycleEvidence`、`extractFileErdEvidence`；`static-analyzer.mjs` 在单遍读盘时顺带产出紧凑摘要存入 `analysis-cache.json` 并附 `evidenceCache` 返回（注：`.prisma` 不在 `BROAD_CODE_EXT_RE` 中，仅作为非代码 Schema 文件写入 `analysis-cache.json` 与 `evidenceCache` 供 ERD 增量复用，绝不污染 `analysis.nodes`/`fileSet`/`coupling`/`cycles`）。`static-evidence.mjs` 与 `static-evidence-erd.mjs`（保留 2 参 `extractErdEvidence(repoRoot, repoFiles)` 兼容，第 3 参为可选 `{ evidenceCache = null }`）优先零读盘消费 `analysis.evidenceCache`。
4. **C4 证据图保真度**：
   - `static-evidence.mjs` 导出 `isTestFixturePath(rel)`（合并 `isTestOrFixtureFile`、`*.stories.*`/`*.story.*`、`fixtures[^/]*` 与 `isNonRuntimeArtifactPath`）；`extractSequenceEvidence(analysis, featureMap)` 排除 `.github/` 与非运行时路径，优先从 `featureMap.features[].entrypoints` 启动 DFS。
   - `extractFileClassEvidence` 过滤 Rust stdlib/serde 通用 trait 噪音（`Debug`/`Clone`/`Copy`/`Default`/`Drop`/`Eq`/`PartialEq`/`Ord`/`PartialOrd`/`Hash`/`Display`/`From`/`Into`/`TryFrom`/`TryInto`/`AsRef`/`AsMut`/`Deref`/`DerefMut`/`Serialize`/`Deserialize`/`Send`/`Sync`/`Sized`）。
   - `static-evidence-erd.mjs` + `static-evidence-extractors.mjs` 过滤 `isNonRuntimeArtifactPath` 与 `isTestOrFixtureFile`；SQL DDL 改用跳过引号的括号深度配对切分器 `extractSqlCreateTableBlocks`（彻底消除嵌套类型括号跨表吞并），列名按 `lowerCase` 去重，单实体设 `MAX_ERD_ENTITY_FIELDS = 48` 截断并附 `totalFieldCount`；`kit/skills/lib/visual-layout-diagrams.mjs` 透传 `totalFieldCount` 并按 `Math.max(0, totalFieldCount - visibleFields.length)` 计算真实 `extraFieldCount`（不再被 `fields.length - 12` 截顶 36）；`kit/skills/lib/visual-render-svg.mjs` 序列化 `aflds` 时同步截断 `<= 48` 并保留真实 `ex`。
5. **C5 CI 嗅探精确性**：
   - `kit/skills/lib/profile-sniffer-packages.mjs` 将 `'vendored'` 加入 `VENDOR_OR_EXAMPLE_SKIP_DIRS`（单源导出）；拆出 `kit/skills/lib/profile-sniffer-ci.mjs` (new) 承接 YAML 块提取与 CI 分类以保持 `profile-sniffer.mjs <= 650L`。
   - `extractYamlRunBlocks` 在 `inJobs && lineIndent === 2` 命中 job 键后立即 `continue`，防止 `jobs.run:` 误作 shell 步；`classifyCiCommand` 拦截 POSIX 内置命令头（`test`/`[`/`[[`/`echo`/`mkdir`/`cd` 等）及无参数裸单词（如裸 `build`/`test`/`lint`）；`extractStructuredCiSteps` 严禁将带 `workingDirectory` 的 step 提升为根级 `commands`/`verifyCommands`；`sniffLayeredCommands` 对根级默认命令优先采用根包清单生态匹配的命令，不再盲取异生态字母序首个 workflow。
6. **C6 `repo-map` 与 `feature-map` 聚类与匹配**：
   - `repo-map.mjs` 新增 `parseCargoTomlEntrypoints` 解析根与子包 `Cargo.toml` 的 `[lib].path` 与 `[[bin]].path`（含默认 `<crate>/src/lib.rs` 与 `<crate>/src/main.rs`），并保留 `isHiddenAgentOrArtifactFile` 委托壳（内部调用 `isNonRuntimeArtifactPath` + `STORYBOOK_OR_SNAPSHOT_RE`）以守护 `scripts/dev/injections-data-gates.mjs` I123。
   - `repo-map-helpers.mjs` 的 `buildBusinessFlows` 删除 `pipelines?/` -> `job` 与字母序 `slice(0, 6)` 零散 UI 组件提级（仅保留明确页面/路由入口文件）。
   - `kit/skills/lib/feature-map-graph.mjs` 原位保留 `matchTestsForSourceFile`（保持跨生态拦截行不变以守护 `scripts/dev/injections-data-w6b.mjs` I439）并增加分层目录邻近约束：高频通用 stem（`index`/`main`/`mod`/`lib`/`util`/`utils`/`types`/`config`/`helpers`）强制同目录或同包对称测试目录；常规 stem 允许同根包（如 `src` 与 `tests` 对应，守护 `scripts/dev/fixtures-w6b-kit-hygiene.mjs`）或同子包，但跨不同子包/不相关顶层目录一律拦截。
   - 新增 `kit/skills/lib/feature-map-cluster.mjs` (new)（由 `feature-map-graph.mjs` 与 `feature-map.mjs` 单源复用，确保 `feature-map-graph.mjs <= 650L` 且 `feature-map.mjs <= 720L`）：导出 `deriveFeatureId(name, primaryPath)`（CJK 安全、父目录+文件名回退、确定性哈希兜底、禁裸 `feature`/`index`/`main`/`mod`/`lib` 碰撞）、聚类选路（`resolveClusterForSource`/`selectFeatureClusters`）、命令生态与模块后缀亲和拦截辅助及双向目录/包前缀匹配辅助（按最深专属前缀匹配，消除 20 文件截断漏配），由 `feature-map.mjs` 的 `isCommandScopedToFeature`/`pathMatchesFeatureEntry`/`findAffectedFeatures` 轻量委托调用。
7. **C7 无截断定位与正反夹具**：
   - `kit/skills/lib/doc-locator.mjs` 对 Git 仓结合 `isCleanWorktreeFast` 与 `readGitIndexPathsFast` 毫秒枚举全仓已跟踪路径，脏工作区增量合并未跟踪新建文件（不派生子进程，守护 `scripts/dev/fixtures-locate-intake.mjs`），彻底移除 6,000 BFS 枚举硬截断并统计完整 `totalRepoFiles`；采用两阶段扫描策略——阶段 1 对所有路径词干命中文件全量读盘评分，阶段 2 对非路径命中全文回退（如 `--symbol` 查找）实施有界读盘预算（默认 `MAX_CONTENT_FALLBACK_FILES = 1500`，支持可选参数覆盖，预算耗尽时准确输出 `truncated: true`）；对 `isTestOrFixtureFile`/非运行时夹具应用 `0.45x` 降权（保留正式 `docs/` 文档权重），返回值始终包含 `truncated` 与 `totalRepoFiles`。
   - 新增 `scripts/dev/fixtures-multistack-scale.mjs` (new) 导出 `registerMultistackScaleCases(cases)`，全量覆盖 C1–C7 正反双向断言。

### 数据与状态变更

- `<gitCommonDir>/project-forge-flow/analysis-cache.json` 的 `ANALYSIS_CACHE_SCHEMA_VERSION` 从 `2` 升级为 `3`，条目新增可选紧凑字段 `classEdges`/`lifecycle`/`erd`；旧版 v2 缓存由 `loadAnalysisCache` 自动识别为 `recovered: true` 并安全重建，零手工迁移、零工作区污染。
- 仓外快照 `index.json` 条目在发生自动降级时新增可选只读元数据字段 `autoFallbackReason`；历史条目无该字段完全向下兼容。

### 异常、回退与安全边界

- **备份安全红线**：`tar.mjs` 与 `backup.mjs` 在流式打包与解包全路径严格校验 `assertSafeRelPath`（拒绝绝对路径、盘符、NUL、`..`、命中跳过目录）与单文件 `MAX_BACKUP_FILE_BYTES`（20MB）；流式打包先写临时文件并原子 rename，异常时自动清理半成品临时文件；`zip.mjs` 远程更新包保留 20MB 默认上限不放松。
- **只读定位红线**：`doc-locator.mjs` 严格只读（零写入、零外部子进程），当非 Git 仓或损坏 `.git/index` 导致 `readGitIndexPathsFast` 返回 `null` 时自动无缝回退到 `fs` 遍历并诚实上报 `truncated`。
- **缓存容错**：`analysis-cache.json` 损坏或超 `MAX_ANALYSIS_CACHE_BYTES` 时忽略重建且绝不中断静态分析与图表渲染。

### 实现顺序

1. **基础单源层**：先落地 `tool-owned.mjs`（`isNonRuntimeArtifactPath`）、`git.mjs`（去 50k 截断 + `excludeFn`）与 `zip.mjs`（ZIP32 常量）。
2. **备份流式层（C1）**：落地 `scripts/lib/tar.mjs` 流式编解码与 `scripts/backup.mjs` 自动降级及流式恢复。
3. **多栈导入与单遍缓存层（C2 + C3 + C4）**：依次落地 `import-graph-workspace.mjs` (new) -> `import-graph.mjs` -> `static-gates.mjs` -> `static-evidence-extractors.mjs` (new) -> `static-analyzer.mjs` -> `static-evidence.mjs` / `static-evidence-erd.mjs` / `visual-layout-diagrams.mjs` / `visual-render-svg.mjs`。
4. **嗅探、聚类与定位层（C5 + C6 + C7）**：落地 `profile-sniffer-packages.mjs` / `profile-sniffer-ci.mjs` (new) / `profile-sniffer.mjs` -> `feature-map-cluster.mjs` (new) / `feature-map-graph.mjs` / `feature-map.mjs` / `repo-map.mjs` / `repo-map-helpers.mjs` -> `doc-locator.mjs`。
5. **正反回归与同步验证**：编写 `scripts/dev/fixtures-multistack-scale.mjs` (new)，运行 `node scripts/equip.mjs .` 同步 `.agents/skills/` 并执行全套自举门禁与环/行数检查。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| Multi-member 同步流式 `tar.gz` + 可选异步流（已选） | 保持 `createBackup`/`restoreBackup` 同步签名，按 4MB 分块写入 RFC 1952 multi-member gzip（带 `PF` FEXTRA 长度）与状态机逐文件解包 | 零破坏所有同步调用方，峰值内存恒定 `< 32MB` 且 100% 兼容系统 `tar -xzf` | 若未来全链路调用方统一改为 `async/await` 可完全切换至 `pipeline(createGzip)` |
| 实现纯 JS ZIP64（备选） | 扩展 `scripts/zip.mjs` 支持 64-bit EOCD 与扩展头 | 复杂度高、高维护风险，且标准 `tar.gz` 在 `backup.mjs` 已有原生恢复通道与更好跨平台压缩率 | 当外部强制要求单文件大仓快照必须产出 `.zip` 扩展名时 |
| 在 `static-analyzer` 之外为 `evidence` 建第二份缓存（备选） | 分别落盘 `analysis-cache.json` 与 `evidence-cache.json` | 违背单源原则，需双倍文件扫描与两套失效一致性维护 | 当证据摘要体积超出单缓存 128MB 预算且需独立淘汰策略时 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `scripts/zip.mjs` | 修改 | 导出 `ZIP32_MAX_ENTRIES`/`ZIP32_MAX_BYTES` 并复用 | `scripts/backup.mjs` |
| `scripts/lib/tar.mjs` | 修改 | 新增流式状态机与同步/异步分块 `tar.gz` 编解码 | `scripts/backup.mjs` |
| `scripts/backup.mjs` | 修改 | 默认自动降级 `tar.gz` + `autoFallbackReason`、流式写读、去 512MB 死上限 | `equip`、`compose-agents`、CLI 用户 |
| `kit/skills/lib/tool-owned.mjs` | 修改 | 导出单源 `isNonRuntimeArtifactPath` | 静态分析、证据、Feature Map、探索 |
| `kit/skills/lib/git.mjs` | 修改 | `gitLsFilesTextAndCode` 去默认 50k 截断并支持 `excludeFn` | `static-analyzer`、`repo-map` |
| `kit/skills/lib/import-graph-workspace.mjs` (new) | 新增 | 统一解析多栈 `pkgRoots`、Cargo workspace、TS workspace/`tsconfig` | `import-graph.mjs`、`static-analyzer.mjs`、`repo-map-helpers.mjs`、`static-gates.mjs` |
| `kit/skills/lib/import-graph.mjs` | 修改 | 四栈多包候选展开与 Rust `use`/`mod` 作用域解析 | 全仓依赖图与 `arch-rules` |
| `kit/skills/lib/static-gates.mjs` | 修改 | `evaluateArchRules` 传入 `resolveWorkspaceImportContext` | `dev-edit` 架构门禁 |
| `kit/skills/lib/static-evidence-extractors.mjs` (new) | 新增 | 单文件 class/lifecycle/erd 抽取纯函数、Rust 噪音过滤、括号配对 SQL 切分 | `static-analyzer.mjs`、`static-evidence.mjs`、`static-evidence-erd.mjs` |
| `kit/skills/lib/static-analyzer.mjs` | 修改 | 复用 `isNonRuntimeArtifactPath`、去 50k 截断、v3 单遍证据缓存 | `architecture-map`、`static-evidence` |
| `kit/skills/lib/static-evidence.mjs` | 修改 | 复用缓存免重读盘、`isTestFixturePath` 含 `*.stories.*`、时序优先 entrypoints 排 `.github/` | `architecture-map`、`visual-brief` |
| `kit/skills/lib/static-evidence-erd.mjs` | 修改 | 复用单源抽取与可选第 3 参缓存、排非运行时路径、列名小写去重、`<= 48` 上限+`totalFieldCount` | `static-evidence`、`visual-layout-diagrams` |
| `kit/skills/lib/visual-layout-diagrams.mjs` | 修改 | 透传 ERD `totalFieldCount` 并据此计算真实 `extraFieldCount`（不再截顶 36） | `visual-render-svg.mjs`、`architecture-map.html` |
| `kit/skills/lib/visual-render-svg.mjs` | 修改 | ERD `aflds` 序列化上限 `<= 48` 并对齐真实总字段计数 `ex` | `architecture-map.html` 渲染体积 |
| `kit/skills/lib/profile-sniffer-packages.mjs` | 修改 | `VENDOR_OR_EXAMPLE_SKIP_DIRS` 增 `vendored` | 多包嗅探与目录跳过 |
| `kit/skills/lib/profile-sniffer-ci.mjs` (new) | 新增 | 承接 YAML 块解析（修 `jobs.run:`）与 `classifyCiCommand`（排 POSIX 内置与裸单词） | `profile-sniffer.mjs` |
| `kit/skills/lib/profile-sniffer.mjs` | 修改 | 禁 `workingDirectory` 步升根 `ciCommands`、根清单生态优先 | `dev-explore`、`dev-flow`、`survey` |
| `kit/skills/lib/feature-map-cluster.mjs` (new) | 新增 | `deriveFeatureId` CJK 安全单源、聚类选路、命令生态亲和与双向目录/包前缀匹配辅助 | `feature-map-graph.mjs`、`feature-map.mjs`、`repo-map-helpers.mjs` |
| `kit/skills/lib/feature-map-graph.mjs` | 修改 | 原位保留 `matchTestsForSourceFile`（守护 I439）增分层邻近约束，re-export 聚类内核控行 `<= 650L` | `feature-map.mjs`、`repo-map-helpers.mjs` |
| `kit/skills/lib/feature-map.mjs` | 修改 | 复用 `isNonRuntimeArtifactPath` 并轻量委托 `feature-map-cluster.mjs`（控行 `<= 720L`） | `dev-verify-tools`、`dev-plan`、`dev-review` |
| `kit/skills/dev-explore/scripts/repo-map.mjs` | 修改 | 解析 `Cargo.toml` `[lib].path`/`[[bin]].path`、保留 `isHiddenAgentOrArtifactFile` 委托壳（守护 I123） | `dev-explore` 仓库地图 |
| `kit/skills/dev-explore/scripts/repo-map-helpers.mjs` | 修改 | 去 `pipelines?/` 误归 `job` 与零散 UI 提级、复用 `deriveFeatureId` 与多栈导入上下文 | `repo-map.mjs` |
| `kit/skills/lib/doc-locator.mjs` | 修改 | Git 索引+未跟踪合并去 6k 截断、两阶段有界预算、测试/夹具 `0.45x` 降权、必出 `truncated`/`totalRepoFiles` | `doc-locate`、上下文简报与交棒包 |
| `scripts/dev/fixtures-multistack-scale.mjs` (new) | 新增 | C1–C7 全量正反双向行为断言 | `node scripts/dev/fixtures.mjs` |

- **对外可见的变化**：`createBackup` 自动降级时新增 `autoFallbackReason`；`locateDocuments` JSON 始终返回 `truncated` 与 `totalRepoFiles`；`static-evidence-erd` 实体超过 48 列时截断并附 `totalFieldCount`。所有既有 CLI 参数与导出签名保持向后兼容。
- **需要同步改的地方**：实现阶段改完 `kit/skills/` 后必须运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`（本仓强制字节级一致），并按需核对 `docs/TDD.md` 模块清单。

## 五、冻结的验收标准

- [x] C1: `scripts/backup.mjs` 导出纯判定 `resolveBackupFormatDecision` 并支持可选阈值参数（默认 `0xffff`/`0x7fffffff`），未显式指定格式超限时自动降级 `tar.gz` 并写入 `autoFallbackReason`（显式 `format: 'zip'` 超限报错）；`scripts/lib/tar.mjs` 流式打包与两遍 O(1) 内存流式恢复（先全量校验再写盘，遇后段 `../<escape>.txt` 或超 20MB 单文件零半覆盖工作区）往返字节一致且不触发 512MB 总量死上限，由 `node scripts/dev/fixtures.mjs --only multistack-scale-c1` 断言全绿。
- [x] C2: `kit/skills/lib/import-graph.mjs` + `kit/skills/lib/import-graph-workspace.mjs` (new) 统一接入 `pkgRoots`，实测 Java/Kotlin 子包、Python 子包、Rust Cargo Workspace（含 `crate::`/`self::`/`super::`/2018+ `<stem>/<submod>.rs`/跨 crate）与 TS/JS Monorepo（workspace 包名 + `tsconfig` `baseUrl`/`paths` + 子包 `@/`）全部正确成边，且注释伪导入与外部包返回 `null`，由 `node scripts/dev/fixtures.mjs --only multistack-scale-c2` 断言全绿。
- [x] C3: `kit/skills/lib/tool-owned.mjs` 导出单源 `isNonRuntimeArtifactPath`（覆盖全部约定隐藏工具/IDE 目录与非运行时目录，同时放行 `.github/workflows/` 及在 `isStaticAnalysisExcludedPath` 放行自定义扩展槽），`isTestFixturePath` 覆盖 `*.stories.*`；`kit/skills/lib/git.mjs` 与 `kit/skills/lib/static-analyzer.mjs` 消除默认 `maxFiles = 50000` 截断；v3 `analysis-cache.json` 单遍缓存 class/lifecycle/erd 摘要（`.prisma` 仅入缓存与 `evidenceCache` 不污染 `analysis.nodes`），`extractErdEvidence` 保留 2 参兼容并支持第 3 参 `{ evidenceCache }`，二次热渲染 `misses === 0` 且零业务源码重读，由 `node scripts/dev/fixtures.mjs --only multistack-scale-c3` 断言全绿。
- [x] C4: `kit/skills/lib/static-evidence.mjs` 的 `extractSequenceEvidence` 优先从 `feature-map` `entrypoints` 起步并排除 `.github/`；`extractClassEvidence` 过滤 20+ Rust stdlib/serde 噪音 trait 而保留领域 trait；`kit/skills/lib/static-evidence-erd.mjs` 排除非运行时夹具目录、括号深度配对切分嵌套 `CREATE TABLE` 零串表、列名按 `lowerCase` 去重、单实体字段 `<= 48` 且输出 `totalFieldCount`；`kit/skills/lib/visual-layout-diagrams.mjs` 透传 `totalFieldCount` 算准 `extraFieldCount` 并与 `kit/skills/lib/visual-render-svg.mjs` `aflds`/`ex` 全链路对齐，由 `node scripts/dev/fixtures.mjs --only multistack-scale-c4` 断言全绿。
- [x] C5: `kit/skills/lib/profile-sniffer-packages.mjs` 导出含 `vendored` 的单源 `VENDOR_OR_EXAMPLE_SKIP_DIRS`；`kit/skills/lib/profile-sniffer.mjs` 与 `kit/skills/lib/profile-sniffer-ci.mjs` (new) 禁带 `workingDirectory` 的 step 升根 `ciCommands`、拦截 `test`/`[`/`echo`/`mkdir`/`cd` 与裸单词、跳过 `jobs.run:`、根级默认命令优先根清单真生态而非异生态字母序首个 workflow，由 `node scripts/dev/fixtures.mjs --only multistack-scale-c5` 断言全绿。
- [x] C6: `kit/skills/dev-explore/scripts/repo-map.mjs` 解析 `Cargo.toml` `[lib].path`/`[[bin]].path` 并保留 `isHiddenAgentOrArtifactFile` 委托壳（I123）；`repo-map-helpers.mjs` 移除 `pipelines?/` 误归 `job` 与零散 UI 字母序提级；`feature-map-graph.mjs` 原位保留 `matchTestsForSourceFile`（I439）增分层目录邻近约束（泛化 stem 强制同目录、常规 stem 允许同根包拦截跨子包）；`feature-map-cluster.mjs` (new) + `feature-map.mjs` 落地 CJK 唯一 `deriveFeatureId`、命令生态亲和与双向目录/包前缀匹配且控行 `<= 720L`，由 `node scripts/dev/fixtures.mjs --only multistack-scale-c6` 断言全绿。
- [x] C7: `kit/skills/lib/doc-locator.mjs` 对 Git 仓经 `isCleanWorktreeFast`/`readGitIndexPathsFast` 合并未跟踪文件去 6,000 截断、两阶段扫描（全量路径命中全扫 + 非路径全文回退有界预算并诚实报 `truncated`）、测试/夹具降权 `0.45x`、始终输出 `truncated` 与 `totalRepoFiles`；`scripts/dev/fixtures-multistack-scale.mjs` (new) 全绿，且 `node scripts/dev/preflight.mjs`、`node scripts/equip.mjs . --check`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/verify-injections.mjs --jobs 4` 全绿，所有改动 `.mjs <= 800L` 且 `SCC = 0`。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`one-way`（触及 `scripts/lib/` 与 `kit/` 高风险路径并升级 `analysis-cache.json` 至 v3，需独立 Critique 批准与独立审查故障注入）；回滚做法：在合并前直接丢弃或重置分支，合并后执行 `git revert <merge-sha>` 并在目标仓重跑 `node scripts/equip.mjs .` 恢复 `.agents/skills/`（仓外 v3 缓存遇到回退后的 v2 代码时会自动触发 `recovered: true` 无损重建）。
- **高风险路径**：`scripts/lib/tar.mjs`（归档安全与路径穿越红线）、`kit/skills/lib/static-analyzer.mjs`（缓存失效与依赖图单源）、`kit/skills/lib/import-graph.mjs`（`arch-rules` 越界导入检测依赖它）、`kit/skills/lib/profile-sniffer.mjs`（Dev Profile 命令推断核心）。
- **故障注入预演**：1) 向 `unpackTarGzipFileSync` 注入 `../<escape>.txt` 与 21MB 超限单文件验证必报阻断；2) 向 `analysis-cache.json` 写入截断 JSON 与旧 v2 结构验证自愈重建且工作区 `git status` 为空；3) 构造含 `jobs:\n  run:` 与 `test -f actionlint` 的 YAML 验证零误升根命令；4) 跑 `node scripts/dev/preflight.mjs` 与 `scanCircularImports` 验证 `SCC = 0` 且无 `.mjs > 800L`。

## 七、上线与兼容策略

- **灰度与开关**：无需特性开关；`createBackup` 自动降级仅在未显式指定格式且触及 ZIP32 物理上限时触发，小仓行为 100% 不变。
- **数据迁移**：`analysis-cache.json` 为仓外派生缓存，v2 -> v3 在首次分析时自动原子覆写重建，零用户感知。
- **向后兼容**：保留 `MAX_RESTORE_TOTAL_BYTES`、`packTar`/`unpackTar`、`resolveGoModules`、`slugifyFeatureId`、`isStaticAnalysisExcludedPath` 全部既有导出与参数兼容；历史 `.zip` 与单-member `.tar.gz` 快照均可被新版 `restoreBackup` 无损恢复。

## 澄清与补充记录

- **Round 1 Critique（`crit-slice-c-r1`）MF-1..MF-5 逐项闭环**：
  - MF-1：新增 `kit/skills/lib/visual-layout-diagrams.mjs` 至 `scope_files`，透传 ERD `totalFieldCount` 并据此计算真实 `extraFieldCount`。
  - MF-2：`matchTestsForSourceFile` 原位保留在 `kit/skills/lib/feature-map-graph.mjs`（守护 `I439`），`repo-map.mjs` 保留 `isHiddenAgentOrArtifactFile` 委托壳（守护 `I123`），细化泛化 stem 强制同目录、常规 stem 允许同根包而拦截跨子包（守护 `fixtures-w6b-kit-hygiene.mjs`）。
  - MF-3：`restoreBackup` 明确为两遍 O(1) 内存流式（先全量校验再写盘杜绝半覆盖），`createBackup` 导出 `resolveBackupFormatDecision` 与可选阈值覆盖参数以供毫秒级双向证伪。
  - MF-4：`doc-locator.mjs` 结合 `isCleanWorktreeFast` 合并未跟踪文件（守护 `fixtures-locate-intake.mjs`），明确两阶段扫描与非路径回退有界预算（提前止步报 `truncated: true`）。
  - MF-5：明确 `.prisma` 仅入缓存与 `evidenceCache` 不污染 `analysis.nodes`、`extractErdEvidence` 保留 2 参兼容并增第 3 参 `{ evidenceCache }`、`feature-map.mjs` 将前缀与生态亲和辅助下沉至 `feature-map-cluster.mjs` 保 `<= 720L`。

## 实现说明

- **实际落地摘要**：完整落地 C1–C7 全部引擎改造、4 个新建单源子模块（`import-graph-workspace.mjs`、`static-evidence-extractors.mjs`、`profile-sniffer-ci.mjs`、`feature-map-cluster.mjs`）及 `scripts/dev/fixtures-multistack-scale.mjs`（7/7 正反双向用例全绿），同步装配 `.agents/skills/`（字节一致）并通过全部 12/12 `merge-gate.mjs` 门禁与 573/573 故障注入复验。
- **与草案的差异**：1) 为严格遵守 `FMv2 C1` 叶子边界（`feature-map-graph.mjs` 仅允许导入 `node:*` 与 `./git-core.mjs`），保持 `feature-map-graph.mjs` 为纯叶子并由 `feature-map-cluster.mjs` 单向依赖它（`SCC = 0`，`feature-map-graph.mjs` 747L、`feature-map.mjs` 718L）；2) 为满足 `preflight-kernel-parity` 跨模块不重复导出规则，`static-evidence.mjs` 定义 `isEvidenceTestFixturePath` 并以 `export { isEvidenceTestFixturePath as isTestFixturePath }` 兼容别名导出（不与 `credential-scan.mjs` 冲突）；3) 同步放宽 `scripts/dev/fixtures-r8-bugfixes.mjs:522` 的旧 v2 硬断言为 `ANALYSIS_CACHE_SCHEMA_VERSION < 2`（由新夹具严格锁定 `=== 3`）。
- **关联同步文件**：`.agents/skills/` 全量镜像与 `.agents/skills/.pf-manifest.json`（由 `node scripts/equip.mjs .` 同步）、`scripts/dev/fixtures-r8-bugfixes.mjs`。
