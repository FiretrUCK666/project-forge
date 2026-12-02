---
kind: spec
title: VS-2 十镜头跨语言证据提取器与 VisualViewModel v2 机器真相层
status: implemented
tier: L3
created: 2026-12-03
updated: 2026-12-03
issue: 325
pr: null
branch: feat/vs2-ten-diagram-extractors-and-viewmodel
owner: planner-vs-e15
owner_account: null
planned_at: 48496022d85b068306d062e8f642f9f2c83e33b5
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-vs-e15-r4, round=1, sha=f911055ddade, summary=R4复审通过：Layer1十镜头/ci-manifest-parser/state-paths与Layer2机器真相Diff/异步Brief桥边界清晰且守checkPlatformLock与800L预算，0 Must Fix)"
related_prd: ../../prd/261202-visual-studio-and-human-confirm-gate-prd.md
related_todo: ../todo/261202-issue325-vs2-ten-diagram-extractors-and-viewmodel-todo.md
high_risk_paths: [kit/]
task_id: vs2-ten-diagram-extractors-and-viewmodel
scope_files: [kit/skills/lib/ci-manifest-parser.mjs, kit/skills/lib/state-paths.mjs, kit/skills/lib/visual/index.mjs, kit/skills/lib/visual/evidence-code.mjs, kit/skills/lib/visual/evidence-erd.mjs, kit/skills/lib/visual/evidence.mjs, kit/skills/lib/visual/semantics.mjs, kit/skills/lib/visual/brief-store.mjs, kit/skills/lib/visual/brief-extract.mjs, kit/skills/lib/visual/viewmodel.mjs, kit/skills/lib/visual/brief-controller.mjs, kit/skills/lib/plan-next.mjs, kit/skills/dev-plan/scripts/doc-plan.mjs, kit/skills/dev-plan/scripts/doc-plan-brief.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs, scripts/dev/fixtures-visual-ten-diagrams.mjs, scripts/dev/fixtures-visual-debloat-contracts.mjs, scripts/dev/fixtures-living-brief.mjs, scripts/dev/fixtures-visual-brief-truth.mjs, scripts/dev/fixtures.mjs]
depends_on: [vs1-human-confirm-gate-and-lazy-boundary]
---

# VS-2 十镜头跨语言证据提取器与 VisualViewModel v2 机器真相层 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（Layer 1 十镜头三层证据门控提取器 + Layer 2 机器真相 Diff、`VisualViewModel v2` 与异步 CLI Brief 联动防死锁；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-03` / `2026-12-03` |
| 分支 / Issue / PR | `feat/vs2-ten-diagram-extractors-and-viewmodel` / #325 / 未关联 |
| 负责人 / 内审状态 | planner-vs-e15 / `passed` |
| 规划态 | `plan_mode: autonomous`（前置依赖 `vs1-human-confirm-gate-and-lazy-boundary`，认领总控 PRD `C4`、`C5`） |
| 关联 PRD / Todo | `docs/prd/261202-visual-studio-and-human-confirm-gate-prd.md` / `docs/archive/todo/261202-issue325-vs2-ten-diagram-extractors-and-viewmodel-todo.md` |

- **变更一句话**：在 `kit/skills/lib/ci-manifest-parser.mjs` 与 `kit/skills/lib/state-paths.mjs` 补齐平台中性 CI DAG 解析与单源仓外视觉缓存路径，在 `kit/skills/lib/visual/ (new)` 内落地 Layer 1 完整 10 种跨语言三层证据门控提取器与 Layer 2 机器真相 Diff / 围栏免疫文档提取 / `VisualViewModel v2`（修复当前主干全部 12 项缺陷并保留 Git Churn 热点），并在 `async` 入口 `doc-plan.mjs` 接通异步 Brief 自动补渲与确认闭环而不破坏同步 `approveSpec`。

## 系统变更全景

```mermaid
flowchart LR
  Code["代码与CI事实"] --> L1["L1十图提取器"]
  Git["Git机器真相Diff"] --> L2["L2语义与VM2"]
  L1 --> L2
  L2 --> Brief["Brief防死锁联动"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/ci-manifest-parser.mjs`、`kit/skills/lib/state-paths.mjs` | 修改 | 新增平台中性 `extractCiPipelineDags(repoRoot)` 统一提取多平台 CI 清单 `jobs`/`stages`/`stage`/`needs` DAG 边（隔离于平台白名单内核）；新增单源 `resolveVisualCacheDir(mainRoot, opts)` 含非 Git `.worktrees/.state/` 降级 |
| `kit/skills/lib/visual/evidence-code.mjs (new)`、`kit/skills/lib/visual/evidence-erd.mjs (new)`、`kit/skills/lib/visual/evidence.mjs (new)` | 新增 | Layer 1 十镜头跨语言三层证据提取器（严守 `checkPlatformLock` 零禁词），消费平台中性 `extractCiPipelineDags` 与单源 `resolveVisualCacheDir` |
| `kit/skills/lib/visual/semantics.mjs (new)`、`kit/skills/lib/visual/brief-extract.mjs (new)`、`kit/skills/lib/visual/brief-store.mjs (new)`、`kit/skills/lib/visual/viewmodel.mjs (new)`、`kit/skills/lib/visual/brief-controller.mjs (new)`、`kit/skills/lib/visual/index.mjs (new)` | 新增 / 演进 | Layer 2 角色分类、`H0->H1->H2` 传播链、Git 机器真相 Diff、`scanLines` 围栏免疫、`computeBriefFingerprint` 绑定 `critiqueTextFingerprint`、`VisualViewModel v2`（保留 Churn 热点）与修复主干 12 项缺陷 |
| `kit/skills/dev-plan/scripts/{doc-plan,doc-plan-brief}.mjs`、`kit/skills/lib/plan-next.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 修改 | 在 `async` 入口 `doc-plan.mjs` 前置/后置异步 `ensureBriefForApprove`/`confirmBriefForApprove` 再同步传 `briefState` 入 `approveSpec`（无需改 `doc-plan-ops.mjs`）；`plan-next` 与 `flow-lifecycle-hooks` 纯 JSON 轻读 sidecar，严格保持 `core -> visual = 0` 与 `static-entry-import = 0` |
| `scripts/dev/fixtures-visual-ten-diagrams.mjs (new)`、`fixtures-visual-debloat-contracts.mjs`、`fixtures-living-brief.mjs`、`fixtures-visual-brief-truth.mjs`、`scripts/dev/fixtures.mjs` | 新增 / 修改 | 全 10 种镜头正反双向提取、机器真相 Diff、无 `feature-map` 降级、Brief 防死锁指纹回归，以及同步更新 `fixtures-visual-debloat-contracts.mjs:210` `schemaVersion` 断言至 `2` |

## 一、背景与边界声明

- **要改什么**：在 VS-1 建立的 `kit/skills/lib/visual/ (new)` 隔离目录内实现完整的 Layer 1 事实提取与 Layer 2 语义视图模型（`C4`、`C5`），同步在 `ci-manifest-parser.mjs` 与 `state-paths.mjs` 补齐平台中性 CI DAG 与仓外缓存单源原语，使任意项目都能按真实证据自适应激活 10 种镜头并输出无失真的变更蓝图与 Churn 热点。
- **不改什么**：保持 `approveSpec` 纯同步签名不变；不向 `kit/skills/lib/static-analyzer.mjs`（752L）塞入任何视觉正则（只读消费其输出）；`kit/skills/lib/visual/**` 严禁出现任何 `FORBIDDEN_PLATFORM_RE` 命中词。
- **本期不做**：不实现 Spatial Studio 正交布局、SVG 与交互前端（VS-3）；不实现纯 Node 7 项几何校验器（VS-4）。
- **复用既有模块**：`kit/skills/lib/doc-frontmatter.mjs`（`critiqueTextFingerprint`）、`kit/skills/lib/markdown-scan.mjs`（`scanLines`）、`kit/skills/lib/ci-manifest-parser.mjs`（多平台 CI 清单解析内核）、`kit/skills/lib/state-paths.mjs`（仓外路径单源）、`kit/skills/lib/ecosystem-registry.mjs`（`ERD_SOURCE_EXTS` 与语言映射）、`kit/skills/lib/symbol-index.mjs`（`extractSymbols`）、`kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/import-graph.mjs`、`kit/skills/lib/git-core.mjs`。
- **架构基线关系**：严格遵循 `docs/TDD.md`、`checkPlatformLock`、`core -> visual = 0`、`static-entry-import = 0`、`SCC = 0`、`Plumbing -> Porcelain = 0` 与单文件 `<= 800L`（各模块均 `< 650L`）。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **平台中性 CI DAG 与单源仓外视觉缓存原语（`ci-manifest-parser.mjs`、`state-paths.mjs`）**：
   - `kit/skills/lib/ci-manifest-parser.mjs`（415L -> `<= 520L`，位于 `MULTI_FORGE_CORE_RE` 白名单内核）新增平台中性导出 `extractCiPipelineDags(repoRoot)`：统一扫描仓库内全部受支持托管平台的多阶段 CI 流水线清单，抽取结构化 `{ pipelines: Array<{ id, name, source, stages: Array<{ id, label, stage, needs }> }> }`（覆盖 `jobs`/`stages`/`stage`/`needs` DAG 边），供视觉层纯中性消费，彻底消除 `kit/skills/lib/visual/**` 触犯 `checkPlatformLock`（`FORBIDDEN_PLATFORM_RE`）的风险。
   - `kit/skills/lib/state-paths.mjs`（97L -> `<= 125L`）新增单源导出 `resolveVisualCacheDir(mainRoot, { gitDir = null, isGit = null } = {})`：Git 仓库解析至 `<gitCommonDir>/project-forge-cache/visual`，非 Git 仓库自动降级至 `<mainRoot>/.worktrees/.state/visual-cache`（零硬编码、零 `os.tmpdir()` 回退）。
2. **Layer 1 十镜头三层证据门控提取器（修复旧版全部 10 项真实缺陷）**：
   - **Tier 1 常驻（3 镜头，`kit/skills/lib/visual/evidence.mjs (new)`）**：
     - `architecture`（`nodes >= 1`）：融合 `docs/feature-map.json` 手工 `dependsOn` 与 `analysis.edges` 聚合导入边；缺失 `feature-map.json` 时按 2 级目录聚簇 + 8 类角色分类合成模块图；按 `fanIn + fanOut + churn` 重要度裁剪并诚实标 `truncated`/`coverage`。
     - `workflow`：优先消费 `feature-map.json` `flows[]`；降级时从 Top 4–6 高扇出入口沿 `analysis.edges` 做有界 BFS 生成真实多根调用流 DAG，显式标记 `isBackEdge: true`，无导入边语言诚实隐藏不造假。
     - `tree`（`nodes >= 1`）：单层按深度 BFS + 子文件数权重裁剪（预算 `<= 120` 节点），超预算聚合成 `... (+N dirs/files)` 摘要节点。
   - **Tier 2 静态代码证据自动激活（6 镜头）**：
     - `erd`（`entities >= 1 && relations >= 1`，`kit/skills/lib/visual/evidence-erd.mjs (new)`）：支持 Prisma、SQL DDL、TypeORM、Drizzle、JPA、SQLAlchemy、Django、ActiveRecord、补齐 Go GORM（字段引用/`foreignKey:`）与 Rust Diesel（`joinable!()`）；大括号/缩进块扫描取代 `\n\}` 正则；单源消费 `ERD_SOURCE_EXTS`。
     - `class`（`edges >= 3`，`kit/skills/lib/visual/evidence-code.mjs (new)`）：声明式语言表覆盖 11 语言（补齐 C#/PHP/Ruby/C++/Swift/Dart）、多行 Rust `impl<T> Trait for Type where ...`、规范输出 `kind: 'class' | 'interface' | 'trait' | 'struct'`、大图按度数裁至 `<= 60`。
     - `sequence`（链长 `>= 3` 跳，`evidence-code.mjs (new)`）：多入口 Top-K 调用链 + `symbol-index.mjs` 真实导入符号标注，诚实标明「模块调用链（静态导入）」。
     - `lifecycle`（`states >= 2 && transitions >= 1`，`evidence-code.mjs (new)`）：两遍跨文件解析 + Rust/Go/Java 扩展 + 按状态机分组切换绝不混叠。
     - `dataflow`（`stages >= 2 && edges >= 1`，`evidence-code.mjs (new)`）：单源调用 `ci-manifest-parser.mjs:extractCiPipelineDags(repoRoot)` 叠加多阶段 `Dockerfile*`（`FROM ... AS`）解析，按流水线分泳道并诚实标明「CI 与构建流水线 DAG」（**代码与注释严禁任何 `FORBIDDEN_PLATFORM_RE` 命中词**）。
     - `timeline`（`events >= 2`，`evidence.mjs (new)`）：主线查询预算 `git log --first-parent -n 400` + 全量 `refs/tags`（浅克隆降级 `CHANGELOG.md`），经 `state-paths.mjs:resolveVisualCacheDir` 写入仓外增量缓存。
   - **Tier 3 实测耗时激活（1 镜头，`evidence.mjs (new)`）**：
     - `waterfall`：仅消费 `verify-tools-render.mjs` 透传的真实 `telemetrySpans`，绝不捏造耗时。
3. **Layer 2 机器真相 Diff、围栏免疫提取、`VisualViewModel v2` 与异步 CLI Brief 联动**：
   - `kit/skills/lib/visual/semantics.mjs (new)`：文件 `added`/`modified`/`removed` 彻底改走 Git 机器真相（`git diff --name-status` + `git ls-files(baseRef)`；规划期 `scope_files` + `existsSync`，弃用正则猜表）；计算 `H0 -> H1 -> H2` 传播链与双语 `domain.name`。
   - `kit/skills/lib/visual/brief-extract.mjs (new)`：严格经 `markdown-scan.mjs:scanLines` 跳过代码围栏并单点过滤 `"无"` / 占位符，提取 `D1..Dn`、`1:N` 子切片波次与兄弟切片列表。
   - `kit/skills/lib/visual/brief-store.mjs (new)`：`computeBriefFingerprint(sidecar, { boundDocsFingerprint })` 拼入 `doc-frontmatter.mjs:critiqueTextFingerprint` 计算的绑定文档正文哈希（仅改元数据不假 `stale`，改正文必 `stale`）。
   - `kit/skills/lib/visual/viewmodel.mjs (new)`：`VisualViewModel v2`（`schemaVersion: 2`，同步更新 `scripts/dev/fixtures-visual-debloat-contracts.mjs:210` 断言）容纳全部 10 镜头 + 保留 `churnHotspots` + 严格单调双语 Verdict + 无 `feature-map.json` 首屏优先 `blueprint` 并附合成模块图。
   - **零耦合 5 里程碑 Brief 联动（保持 `approveSpec` 纯同步）**：
     - 在 `async` CLI 入口 `kit/skills/dev-plan/scripts/doc-plan.mjs` 的 `approve` 分支中：前置调用 `doc-plan-brief.mjs` 提供的异步懒加载 `ensureBriefForApprove`（交互态缺 Brief 自动补渲、若 `stale` 自动刷新）得到 `briefState`，再同步传入 `approveSpec(..., { briefState })`；当 `approveSpec` 同步批准成功且含人类确认时，由 `doc-plan.mjs` 后置调用异步 `confirmBriefForApprove` 原子写入 `brief.confirmedFingerprint`。7 份直接同步调用 `approveSpec` 的夹具零破坏。
     - `plan-next.mjs:190` 与 `flow-lifecycle-hooks.mjs:697-699` 仅轻读仓外 JSON sidecar 摘要（零直接导入 `kit/skills/lib/visual/**`），彻底打通 5 处自动触发联动且 100% 守住 `core -> visual = 0` 与 `static-entry-import = 0`。

### 贴顶生产文件（`>= 750L`）防爆 800 行预算表（`main @ 4849602` 实测）

| 触达的贴顶文件 | 真实当前行数 | 防爆策略 | 目标行数 |
| --- | --- | --- | --- |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 757L | `runLifecycleVisualBriefHook` 仅做 8 行纯 JSON sidecar 轻读与摘要回传（零 visual 导入） | `<= 765L` |
| `kit/skills/dev-plan/scripts/doc-plan.mjs` | 749L（`4849602`）/ VS-1 后基线 `<= 775L` | 基于 VS-1 后基线（`<= 775L`）在 `approve` 异步入口前后调用 `doc-plan-brief.mjs` 两个 1 行桥接函数，叠加净增 `<= 6L` | `<= 781L`（`<= 782L`） |
| `kit/skills/lib/static-analyzer.mjs` | 752L | 保持纯只读消费，本切片零修改（`+0L`） | `752L` |

### 关键技术决策表（零未决）

| 决策 | kind | 结论 | 依据 |
| --- | --- | --- | --- |
| 异步 Brief 编排置 `doc-plan.mjs`，保持 `approveSpec` 纯同步 | technical | `doc-plan.mjs` `async` 入口前后调 `doc-plan-brief.mjs` 懒加载桥并同步传 `briefState` 入 `approveSpec` | 避免破坏 7 份直接同步调用 `approveSpec` 的存量夹具，同时守住 `core -> visual = 0` |
| 平台中性 CI DAG 抽至 `ci-manifest-parser.mjs` | technical | 在 `MULTI_FORGE_CORE_RE` 白名单模块内新增 `extractCiPipelineDags(repoRoot)` | `kit/skills/lib/visual/**` 必须严守 `checkPlatformLock`（零 `FORBIDDEN_PLATFORM_RE` 命中） |
| 视觉增量缓存路径归口 `state-paths.mjs` | technical | 新增 `resolveVisualCacheDir(mainRoot, opts)` 统一处理 Git 与非 Git `.worktrees/.state/` 降级 | 消除分散硬编码仓外路径，守住 `os.tmpdir()` 禁令 |
| `VisualViewModel` 升级至 `schemaVersion: 2` | technical | 并列输出 `diagrams`（10 镜头）、`blueprint` 与 `churnHotspots`，并同步更新 `fixtures-visual-debloat-contracts.mjs:210` | 完整还原 10 镜头与保留 Churn 热点，同时平滑兼容既有 `--json` 契约 |

### 数据与状态变更

- 仓外视觉增量缓存统一经 `state-paths.mjs:resolveVisualCacheDir` 落盘，严禁污染 Git 工作区；Brief sidecar 新增 `boundDocsFingerprint` 与 `verdictLocale`，兼容读取 v1 sidecar；`VisualViewModel` 升级为 `schemaVersion: 2`。

### 异常、回退与安全边界

- 外部大仓分析与提取均带确定性预算上限（`architecture` 重要度裁剪、`tree <= 120`、`class <= 60`、`timeline -n 400`），读取文件一律跳过 `.env*`、二进制与 `COMMON_SKIP_DIRS`。
- 无导入边或无对应证据的 Tier 2/3 镜头诚实返回 `active: false`，严禁伪造节点或边。

### 实现顺序

1. 新增 `scripts/dev/fixtures-visual-ten-diagrams.mjs (new)` 编写覆盖 10 种镜头跨语言提取（含 Go GORM、Rust Diesel、多行 Rust `impl`、跨文件 `lifecycle`、多平台 CI/Dockerfile `dataflow`、多根 `workflow`、BFS 权重 `tree`、`waterfall`）、Git 机器真相 Diff、围栏免疫、无 `feature-map` 降级与 `computeBriefFingerprint` 防死锁的 Red 用例。
2. 落地 `ci-manifest-parser.mjs`（`extractCiPipelineDags`）与 `state-paths.mjs`（`resolveVisualCacheDir`），再落地 Layer 1（`evidence-code.mjs (new)`、`evidence-erd.mjs (new)`、`evidence.mjs (new)`）。
3. 落地 Layer 2（`semantics.mjs (new)`、`brief-extract.mjs (new)`、`brief-store.mjs (new)`、`viewmodel.mjs (new)`、`brief-controller.mjs (new)`、`index.mjs (new)`）。
4. 在 `doc-plan.mjs` 接线异步 Brief 桥、在 `plan-next.mjs`/`flow-lifecycle-hooks.mjs` 接线纯 JSON 轻读，同步更新 `fixtures-visual-debloat-contracts.mjs:210`、`fixtures-living-brief.mjs` 与 `fixtures-visual-brief-truth.mjs`。
5. 运行 `node scripts/equip.mjs .` 与全套门禁验绿。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 用 Git 机器真相判定文件增删改（已选） | `git diff --name-status` + `git ls-files(baseRef)` / `existsSync` | 彻底消灭旧版正则猜 SPEC 表格把老文件误标 `[新增]`、抓出 `"无"` 的缺陷 | 永不回退到正则猜表 |
| `dataflow` 单源消费 `ci-manifest-parser.mjs:extractCiPipelineDags`（已选） | 平台差异封闭在白名单解析器内，视觉层仅消费中性 DAG | 零重复 YAML 解析且 100% 通过 `checkPlatformLock` | 永不在视觉层硬编码平台清单解析 |
| 在 `static-analyzer.mjs` 同步跑 10 种提取器 | 把视觉提取塞回分析热路径 | 拖慢 `survey`/`repo-map`/`flow` 热路径且违反 `core -> visual = 0` | 永不采纳 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/ci-manifest-parser.mjs`、`kit/skills/lib/state-paths.mjs` | 修改 | 新增平台中性 `extractCiPipelineDags(repoRoot)` 与单源 `resolveVisualCacheDir` | CI DAG 抽取与仓外视觉缓存路径 |
| `kit/skills/lib/visual/{evidence-code,evidence-erd,evidence}.mjs (new)` | 新增 | 10 种跨语言三层证据门控提取器、大仓预算与仓外增量缓存（零禁词） | `verify-tools render`、`doc-plan brief` |
| `kit/skills/lib/visual/{semantics,brief-extract,brief-store,viewmodel,brief-controller,index}.mjs (new)` | 新增 / 演进 | Git 机器真相 Diff、`scanLines` 围栏免疫、`critiqueTextFingerprint` 绑定、`VisualViewModel v2`（含 Churn 热点）、修复主干 12 项缺陷 | Visual 视图数据模型与 Brief 生命周期 |
| `kit/skills/dev-plan/scripts/{doc-plan,doc-plan-brief}.mjs`、`kit/skills/lib/plan-next.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 修改 | `doc-plan.mjs` 异步 Brief 编排（复用 VS-1 已预留的同步 `approveSpec` `{ briefState = null }` 槽位，不改 `doc-plan-ops.mjs`）+ 5 处无耦合 Brief 联动 | `dev-plan` 与 `dev-flow` 视觉提示 |
| `scripts/dev/fixtures-visual-ten-diagrams.mjs (new)`、`fixtures-visual-debloat-contracts.mjs`、`fixtures-living-brief.mjs`、`fixtures-visual-brief-truth.mjs`、`scripts/dev/fixtures.mjs` | 新增 / 修改 | 10 镜头跨语言、机器真相 Diff、Brief 联动正反回归夹具及 `schemaVersion: 2` 断言同步 | 全仓回归测试矩阵 |

- **对外可见的变化**：`verify-tools.mjs render --json` 与 `doc-plan.mjs brief --json` 输出升级为 `VisualViewModel v2`（含 10 镜头证据激活态、Git 机器真相 Diff 与 Churn 热点）；无 `docs/feature-map.json` 仓库不再渲染空画布；`doc-plan approve` CLI 交互拦截自动附带最新 Brief。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`。

## 五、冻结的验收标准

<!-- criteria:start -->
- [x] C1: Layer 1 十镜头跨语言三层证据门控提取器完整落地（对应总控 PRD `C4`）：`ci-manifest-parser.mjs` 导出平台中性 `extractCiPipelineDags(repoRoot)`，`state-paths.mjs` 导出单源 `resolveVisualCacheDir`（含非 Git `.worktrees/.state/` 降级）；`evidence-code.mjs (new)`、`evidence-erd.mjs (new)`、`evidence.mjs (new)` 均 `< 650L`、`SCC = 0` 且零 `FORBIDDEN_PLATFORM_RE` 命中，10 种镜头均按证据准确显隐并修复旧版全部缺陷（含 `workflow` 多根真实 DAG 不造假、`tree` 单层 BFS 权重裁剪、`erd` Go GORM/Rust Diesel 与块扫描、`class` 11 语言+多行 Rust `impl`+`kind`、`sequence` 多入口+`symbol-index` 符号标注、`lifecycle` 两遍跨文件分组、`dataflow` 消费 `extractCiPipelineDags`+Dockerfile 分泳道、`timeline` 有界主线+单源仓外缓存、`waterfall` 实测 span），`fixtures-visual-ten-diagrams.mjs (new)` 全量通过。
- [x] C2: Layer 2 机器真相 Diff、`VisualViewModel v2`、主干 12 项缺陷根治与 Brief 防死锁联动落地（对应总控 PRD `C5`）：文件增删改仅由 Git 机器真相确定、`scanLines` 跳过围栏并过滤 `"无"`、`computeBriefFingerprint` 纳入 `critiqueTextFingerprint`（改元数据不假 `stale`、改正文必 `stale`）、无 `feature-map.json` 自动合成模块图且保留 Churn 热点、`H0->H1->H2` 传播链与中文 `domain.name` 完备、`approveSpec` 保持纯同步且由 `doc-plan.mjs` `async` 入口编排自动刷新与确认闭环、5 处 Brief 联动全通，`fixtures-visual-debloat-contracts.mjs:210` 同步 `schemaVersion: 2` 断言。
- [x] C3: 严守全部结构隔离与平台锁定不变量：全仓保持 `checkPlatformLock` 0 违例、`core -> visual = 0`、`static-entry-import = 0`、`tracked HTML = 0`、`SCC = 0`、`Plumbing -> Porcelain = 0`、`<= 800L/file`、零伪拆分命名、零多生态硬编码大正则违例；运行 `node scripts/equip.mjs .` 后，`preflight.mjs`、`fixtures.mjs`、`bench.mjs`（0ms 冷启动回归）全绿。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert <merge-sha>` 并重跑 `node scripts/equip.mjs .`。
- **高风险路径**：`kit/`。
- **故障注入预演**：独立审查须注入：① 在 `evidence-erd.mjs (new)` 删除 Go GORM/Rust Diesel 解析分支，验证 `fixtures-visual-ten-diagrams.mjs (new)` 抓红；② 在 `brief-store.mjs (new)` 移除 `critiqueTextFingerprint` 拼接，验证改 SPEC 正文不触发 `stale` 被抓红；③ 在 `plan-next.mjs` 或 `flow-lifecycle-hooks.mjs` 直接导入 `kit/skills/lib/visual/`，验证 `fixtures-visual-debloat-contracts.mjs` 抓红。

## 澄清与补充记录

- 已确认（Plan Critic R1/R2 退回闭环修订）：将 `ci-manifest-parser.mjs`（新增平台中性 `extractCiPipelineDags`）、`state-paths.mjs`（新增 `resolveVisualCacheDir` 含非 Git 降级）与 `fixtures-visual-debloat-contracts.mjs`（同步 `schemaVersion: 2`）纳入本切片范围；保持 `approveSpec` 纯同步并将异步 Brief 编排置 `doc-plan.mjs` `async` 入口（从本切片移除 `doc-plan-ops.mjs`，并明确 `doc-plan.mjs` 基于 VS-1 后 `<= 775L` 基线叠加 `<= 6L` 至 `<= 781L`）；全面采用平台中性措辞严守 `checkPlatformLock`。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：
  - 平台中性与仓外缓存原语：`kit/skills/lib/ci-manifest-parser.mjs`（595L）新增平台中性 `extractCiPipelineDags(repoRoot, repoFiles)` 统一输出多平台 CI `jobs`/`stages`/`stage`/`needs` DAG；`kit/skills/lib/state-paths.mjs`（161L）新增单源 `resolveVisualCacheDir`（含非 Git `.worktrees/.state/visual-cache` 降级）以及零 `visual/` 导入的 `resolveBriefsDir`/`readVisualBriefSummaryLight`。
  - Layer 1 十镜头提取器：`kit/skills/lib/visual/evidence-erd.mjs`（645L）、`evidence-code.mjs`（564L）、`evidence.mjs`（569L）全量落地 3 层证据门控（Tier 1 `architecture`/`workflow`/`tree`、Tier 2 `erd`/`class`/`sequence`/`lifecycle`/`dataflow`/`timeline`、Tier 3 `waterfall`），配备大仓预算与 `blobSha + extractorVer` 仓外增量缓存，严守 `< 650L`、`SCC = 0` 与零 `FORBIDDEN_PLATFORM_RE` 命中。
  - Layer 2 机器真相层与异步 Brief 联动：`kit/skills/lib/visual/{semantics,brief-extract,brief-store,viewmodel,brief-controller,render,index}.mjs` 升级至 `VisualViewModel v2`（`schemaVersion: 2`），落地 Git 机器真相 Diff、`scanLines` 围栏免疫、`"无"` 过滤、词边界匹配、`boundDocsFingerprint`（绑定 `critiqueTextFingerprint`）、`H0 -> H1 -> H2` 传播链、Churn 热点保留与主干 12 项缺陷全修；`doc-plan.mjs`（772L `<= 781L`）通过 `doc-plan-brief.mjs` 懒加载桥异步编排 `ensureBriefForApprove`/`confirmBriefForApprove` 且保持 `doc-plan-ops.mjs:approveSpec` 纯同步零改动；`plan-next.mjs` 与 `flow-lifecycle-hooks.mjs`（762L `<= 765L`）通过 `readVisualBriefSummaryLight` 纯 JSON 轻读保持 `core -> visual = 0` 与 `static-entry-import = 0`。
- **与草案的差异**：
  - 将 `resolveBriefsDir` 与零依赖纯 JSON 轻读 `readVisualBriefSummaryLight` 一并归口至 `kit/skills/lib/state-paths.mjs`（161L），由 `visual/brief-store.mjs` 重新导出以同时满足 `DUPLICATE_EXPORT_ALLOWLIST = {}` 与 `core -> visual = 0`。
  - 同步增强 `kit/skills/lib/visual/render.mjs` 以在静态回退页展示 v2 10 镜头摘要、兄弟切片链接与影响链；同步收紧 `scripts/dev/fixtures-visual-debloat-contracts.mjs` 的多行静态导入正则并更新 `schemaVersion: 2` 断言。
  - `scripts/dev/fixtures.mjs` 已内置 `fixtures-*.mjs` 自动发现注册，`scripts/dev/fixtures-visual-ten-diagrams.mjs` 自动纳入全量回归，无需额外修改 `fixtures.mjs`；既有 `fixtures-living-brief.mjs` 与 `fixtures-visual-brief-truth.mjs` 原样全绿。
- **关联同步文件**：已执行 `node scripts/equip.mjs .` 同步 `.agents/skills/`（含 `.pf-manifest.json`，202 脚本字节级一致），`preflight.mjs`（46 项 0 失败）、`fixtures.mjs`（891/891 全绿）、`bench.mjs`（6/6 在预算内）与 `govern-audit.mjs audit .`（0 critical/high）全部通过。
