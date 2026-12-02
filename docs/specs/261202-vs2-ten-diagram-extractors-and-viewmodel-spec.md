---
kind: spec
title: VS-2 十镜头跨语言证据提取器与 VisualViewModel v2 机器真相层
status: draft
tier: L3
created: 2026-12-03
updated: 2026-12-03
issue: null
pr: null
branch: feat/vs2-ten-diagram-extractors-and-viewmodel
owner: planner-vs-e15
owner_account: null
planned_at: 48496022d85b068306d062e8f642f9f2c83e33b5
approved: false
implemented: false
plan_critique: pending
related_prd: ../prd/261202-visual-studio-and-human-confirm-gate-prd.md
related_todo: ../todo/261202-vs2-ten-diagram-extractors-and-viewmodel-todo.md
task_id: vs2-ten-diagram-extractors-and-viewmodel
scope_files: [kit/skills/lib/visual/index.mjs, kit/skills/lib/visual/evidence-code.mjs, kit/skills/lib/visual/evidence-erd.mjs, kit/skills/lib/visual/evidence.mjs, kit/skills/lib/visual/semantics.mjs, kit/skills/lib/visual/brief-store.mjs, kit/skills/lib/visual/brief-extract.mjs, kit/skills/lib/visual/viewmodel.mjs, kit/skills/lib/visual/brief-controller.mjs, kit/skills/lib/plan-next.mjs, kit/skills/dev-plan/scripts/doc-plan.mjs, kit/skills/dev-plan/scripts/doc-plan-ops.mjs, kit/skills/dev-plan/scripts/doc-plan-brief.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs, scripts/dev/fixtures-visual-ten-diagrams.mjs, scripts/dev/fixtures-living-brief.mjs, scripts/dev/fixtures-visual-brief-truth.mjs, scripts/dev/fixtures.mjs]
depends_on: [vs1-human-confirm-gate-and-lazy-boundary]
high_risk_paths: [kit/]
---

# VS-2 十镜头跨语言证据提取器与 VisualViewModel v2 机器真相层 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（Layer 1 十镜头三层证据门控提取器 + Layer 2 机器真相 Diff、`VisualViewModel v2` 与 Brief 联动防死锁；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-03` / `2026-12-03` |
| 分支 / Issue / PR | `feat/vs2-ten-diagram-extractors-and-viewmodel` / 未关联 / 未关联 |
| 负责人 / 内审状态 | planner-vs-e15 / `pending` |
| 规划态 | `plan_mode: autonomous`（前置依赖 `vs1-human-confirm-gate-and-lazy-boundary`，认领总控 PRD `C4`、`C5`） |
| 关联 PRD / Todo | `docs/prd/261202-visual-studio-and-human-confirm-gate-prd.md` / `docs/todo/261202-vs2-ten-diagram-extractors-and-viewmodel-todo.md` |

- **变更一句话**：在 `kit/skills/lib/visual/ (new)` 内落地 Layer 1 完整 10 种跨语言三层证据门控提取器（修复旧版全部跨语言、伪造边、硬截断与重复解析缺陷）与 Layer 2 机器真相 Diff / 围栏免疫文档提取 / `VisualViewModel v2`（修复当前主干全部 12 项缺陷并保留 Git Churn 热点）。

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
| `kit/skills/lib/visual/evidence-code.mjs (new)`、`kit/skills/lib/visual/evidence-erd.mjs (new)`、`kit/skills/lib/visual/evidence.mjs (new)` | 新增 | Layer 1 十镜头跨语言三层证据提取器（`architecture`/`workflow`/`tree`/`erd`/`class`/`sequence`/`lifecycle`/`dataflow`/`timeline`/`waterfall`）与大仓裁剪预算、仓外增量缓存 |
| `kit/skills/lib/visual/semantics.mjs (new)`、`kit/skills/lib/visual/brief-extract.mjs (new)`、`kit/skills/lib/visual/brief-store.mjs (new)`、`kit/skills/lib/visual/viewmodel.mjs (new)`、`kit/skills/lib/visual/brief-controller.mjs (new)`、`kit/skills/lib/visual/index.mjs (new)` | 新增 / 演进 | Layer 2 角色分类、`H0->H1->H2` 传播链、Git 机器真相 Diff、`scanLines` 围栏免疫、`computeBriefFingerprint` 绑定 `critiqueTextFingerprint`、`VisualViewModel v2`（保留 Churn 热点）与修复主干 12 项缺陷 |
| `kit/skills/dev-plan/scripts/doc-plan-brief.mjs`、`doc-plan.mjs`、`doc-plan-ops.mjs`、`kit/skills/lib/plan-next.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 修改 | 通过回调注入与纯 JSON sidecar 轻读打通 5 处 Brief 自动联动里程碑，严格保持 `core -> visual = 0` 与 `static-entry-import = 0` |
| `scripts/dev/fixtures-visual-ten-diagrams.mjs (new)`、`fixtures-living-brief.mjs`、`fixtures-visual-brief-truth.mjs`、`scripts/dev/fixtures.mjs` | 新增 / 修改 | 全 10 种镜头正反双向提取、机器真相 Diff、无 `feature-map` 降级与 Brief 防死锁指纹回归断言 |

## 一、背景与边界声明

- **要改什么**：在 VS-1 建立的 `kit/skills/lib/visual/ (new)` 隔离目录内实现完整的 Layer 1 事实提取与 Layer 2 语义视图模型（`C4`、`C5`），使每个项目都能基于自身真实代码与运行数据自适应激活 10 种镜头并输出无失真的变更蓝图与 Churn 热点。
- **不改什么**：不修改 VS-1 的 `authGrant` v2 与 `verifyPlanApprovalState` 核心审批契约；不向 `kit/skills/lib/static-analyzer.mjs`（752L）塞入任何视觉正则（只读消费其输出）。
- **本期不做**：不实现 Spatial Studio 正交布局、SVG 与交互前端（VS-3）；不实现纯 Node 7 项几何校验器（VS-4）。
- **复用既有模块**：`kit/skills/lib/doc-frontmatter.mjs`（`critiqueTextFingerprint`）、`kit/skills/lib/markdown-scan.mjs`（`scanLines`）、`kit/skills/lib/ci-manifest-parser.mjs`（GitHub/GitLab CI 解析）、`kit/skills/lib/ecosystem-registry.mjs`（`ERD_SOURCE_EXTS` 与语言映射）、`kit/skills/lib/symbol-index.mjs`（`extractSymbols`）、`kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/import-graph.mjs`、`kit/skills/lib/git-core.mjs`。
- **架构基线关系**：严格遵循 `docs/TDD.md`、`core -> visual = 0`、`static-entry-import = 0`、`SCC = 0`、`Plumbing -> Porcelain = 0` 与单文件 `<= 800L`（各模块均控制在 `< 650L`）。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **Layer 1 十镜头三层证据门控提取器（严格修复旧版全部 10 项真实缺陷）**：
   - **Tier 1 常驻（3 镜头，`kit/skills/lib/visual/evidence.mjs (new)`）**：
     - `architecture`（`nodes >= 1`）：同时融合 `docs/feature-map.json` 手工 `dependsOn` 与 `analysis.edges` 文件导入聚合边；缺失 `feature-map.json` 时基于 `static-analyzer` 按 2 级目录聚簇 + 8 类角色分类自动合成模块依赖图（消灭空画布）；按 `fanIn + fanOut + churn` 重要度裁剪（告别字母序硬截）并诚实标注 `truncated` 与 `coverage`。
     - `workflow`：优先消费 `feature-map.json` `flows[]`；降级时从 Top 4–6 高扇出真实入口沿 `analysis.edges` 做有界 BFS 生成**真实多根调用流 DAG**，显式标记回边（`isBackEdge: true`），绝不伪造串行链；无导入边语言诚实隐藏不造假。
     - `tree`（`nodes >= 1`）：合并旧版双重硬截断为单层按深度 BFS + 子文件数权重裁剪（预算 `<= 120` 节点），超预算目录聚合成 `... (+N dirs/files)` 摘要节点。
   - **Tier 2 静态代码证据自动激活（6 镜头）**：
     - `erd`（`entities >= 1 && relations >= 1`，`kit/skills/lib/visual/evidence-erd.mjs (new)`）：支持 Prisma、SQL DDL、TypeORM、Drizzle、JPA、SQLAlchemy、Django、ActiveRecord、**补齐 Go GORM（字段引用/`foreignKey:`）与 Rust Diesel（`joinable!()`）**；以大括号/缩进块扫描取代脆弱 `\n\}` 正则；单源消费 `ecosystem-registry.mjs` 的 `ERD_SOURCE_EXTS`（守住 `scanMultiEcoRegexViolations`）。
     - `class`（`edges >= 3`，`kit/skills/lib/visual/evidence-code.mjs (new)`）：声明式语言表覆盖 11 语言（原有 JS/TS、Py、Go、Rust、Java/Kotlin + **补齐 C#/PHP/Ruby/C++/Swift/Dart**）；修复多行 Rust `impl<T> Trait for Type where ...`；严格输出 `kind: 'class' | 'interface' | 'trait' | 'struct'` 驱动实线/虚线区分；大图按节点度数裁至 `<= 60`。
     - `sequence`（链长 `>= 3` 跳，`evidence-code.mjs (new)`）：升级为**多入口调用链**（Top-K 核心入口可切换）+ 结合 `symbol-index.mjs` 在箭头上标注真实导入符号，诚实标明「模块调用链（静态导入）」。
     - `lifecycle`（`states >= 2 && transitions >= 1`，`evidence-code.mjs (new)`）：**两遍跨文件解析**（Pass 1 收集带归属名状态集，Pass 2 沿导入邻域解析跨文件状态转移），扩展 Rust/Go/Java，并按状态机独立分组/下拉切换绝不混叠。
     - `dataflow`（`stages >= 2 && edges >= 1`，`evidence-code.mjs (new)`）：单源复用 `kit/skills/lib/ci-manifest-parser.mjs` 统一支持 GitHub Actions + `.gitlab-ci.yml` + 多阶段 `Dockerfile*`（`FROM ... AS`），按流水线分泳道并诚实标明「CI 与构建流水线 DAG」。
     - `timeline`（`events >= 2`，`evidence.mjs (new)`）：限定主线查询预算（`git log --first-parent -n 400` + 全量 `refs/tags`，超阈值跳过全量 `rev-list --count`，浅克隆降级 `CHANGELOG.md`）并写入仓外增量视觉缓存（`<gitCommonDir>/project-forge-cache/`），永久零入库。
   - **Tier 3 实测耗时激活（1 镜头，`evidence.mjs (new)`）**：
     - `waterfall`：仅消费 VS-1 `verify-tools-render.mjs` 透传的真实 `telemetrySpans`，绝不捏造耗时。
2. **Layer 2 机器真相 Diff、围栏免疫提取、`VisualViewModel v2` 与主干 12 项缺陷根治**：
   - `kit/skills/lib/visual/semantics.mjs (new)`：文件 `added`/`modified`/`removed` 彻底改走 Git 机器真相（`git diff --name-status` + `git ls-files(baseRef)`；规划期 `scope_files` 结合 `existsSync` 判定新建/改造，永不复用 SPEC 表格正则猜增删）；计算 `H0 -> H1 -> H2` 下游波及传播链与双语 `domain.name`（中文域名称映射）。
   - `kit/skills/lib/visual/brief-extract.mjs (new)`：严格走 `markdown-scan.mjs:scanLines` 跳过全部代码围栏，单点过滤字面量 `"无"` / 占位符，精确提取 `D1..Dn` 决策卡、目标/非目标/待确认/冻结验收条目与 `1:N` 子切片波次及兄弟切片列表。
   - `kit/skills/lib/visual/brief-store.mjs (new)`：`computeBriefFingerprint(sidecar, { boundDocsFingerprint })` 拼入经 `doc-frontmatter.mjs:critiqueTextFingerprint` 计算的绑定文档正文哈希——仅改 `updated`/`status`/`approved`/`plan_critique`/`issue`/`pr`/`owner`/勾选态不触发假 `stale`，改方案正文必触 `stale`。
   - `kit/skills/lib/visual/viewmodel.mjs (new)`：`VisualViewModel v2`（`schemaVersion: 2`）容纳全部 10 镜头证据投影 + 保留 Wave C1 `churnHotspots`（Git 热点与环成员）+ 严格单调双语 Verdict（`zh-CN`/`en` 零混杂）+ 无 `feature-map.json` 时 `visual-brief` 首屏优先 `blueprint` 决策卡并附合成模块图。
   - `kit/skills/lib/visual/brief-controller.mjs (new)` 与 **零耦合 5 里程碑 Brief 联动**：
     - `doc-plan.mjs` 与 `doc-plan-brief.mjs`（允许动态导入边界）通过回调把 `ensureBriefForApprove` 注入 `doc-plan-ops.mjs:approveSpec`：`interactive` 审批若缺 Brief 自动渲染、若 `stale` 自动刷新并附于 `EXIT.HUMAN (4)` `reviewPacket`；人类确认后原子同步落盘 `authGrant` 与 `brief.confirmedFingerprint`；
     - `plan-next.mjs:190` 改由纯 JSON 轻读仓外 sidecar 摘要（零导入 `kit/skills/lib/visual/`），消除硬编码 `visualBrief: null`；
     - `flow-lifecycle-hooks.mjs:697-699` 仅在任务已存在仓外 Brief sidecar 时返回轻摘要与 `[SHOW USER]` 提示（零直接导入 `kit/skills/lib/visual/`），既修复 5 处自动触发空转，又 100% 守住 `core -> visual = 0` 与 `static-entry-import = 0`。

### 贴顶生产文件（`>= 750L`）防爆 800 行预算表（`main @ 4849602` 实测）

| 触达的贴顶文件 | 真实当前行数 | 防爆策略 | 目标行数 |
| --- | --- | --- | --- |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 757L | `runLifecycleVisualBriefHook` 仅做 8 行纯 JSON sidecar 轻读与摘要回传（零 visual 导入） | `<= 765L` |
| `kit/skills/dev-plan/scripts/doc-plan.mjs` | 749L | 仅向 `approveSpec` 传入来自 `doc-plan-brief.mjs` 的 1 行回调参数（净增 `<= 3L`） | `<= 778L` |
| `kit/skills/lib/static-analyzer.mjs` | 752L | 保持纯只读消费，本切片零修改（`+0L`） | `752L` |

### 关键技术决策表（零未决）

| 决策 | kind | 结论 | 依据 |
| --- | --- | --- | --- |
| 回调注入保 `core -> visual = 0` | technical | `approve` 自动 Brief 与 `plan-next` 摘要通过 `doc-plan-brief.mjs` 动态桥与纯 JSON 轻读实现，禁止 `doc-plan-ops`/`plan-next`/`flow-lifecycle-hooks` 导入 `visual/` | 同时满足 5 里程碑 Brief 联动与五项结构隔离不变量；见两份蓝图交叉约束 |
| `VisualViewModel` 升级至 `schemaVersion: 2` | technical | 在 `views` 中并列输出 `diagrams`（10 镜头）、`blueprint`（Direction B）与 `churnHotspots`，并保留 `activeTabs` 兼容字段 | 既完整还原 10 镜头与保留 Churn 热点，又保持现有 CLI `--json` 消费平滑过渡 |

### 数据与状态变更

- 新增仓外增量视觉缓存目录 `<gitCommonDir>/project-forge-cache/visual/`（按 HEAD + 关键清单哈希失效，严禁落盘 Git 工作区）。
- Brief sidecar 增加 `boundDocsFingerprint` 与 `verdictLocale` 字段，向下兼容读取 v1 sidecar。

### 异常、回退与安全边界

- 外部大仓分析与提取均带确定性预算上限（`architecture` 按重要度裁剪、`tree <= 120`、`class <= 60`、`timeline -n 400`），且读取文件一律跳过 `.env*`、二进制与 `COMMON_SKIP_DIRS`。
- 无导入边或无对应证据的 Tier 2/3 镜头诚实返回 `active: false`，严禁伪造节点或边。

### 实现顺序

1. 新增 `scripts/dev/fixtures-visual-ten-diagrams.mjs (new)` 编写覆盖 10 种镜头跨语言提取（含 Go GORM、Rust Diesel、多行 Rust `impl`、跨文件 `lifecycle`、GitLab/GitHub/Dockerfile `dataflow`、多根 `workflow`、BFS 权重 `tree`、`waterfall`）、Git 机器真相 Diff、围栏免疫、无 `feature-map` 降级与 `computeBriefFingerprint` 防死锁的 Red 用例。
2. 落地 Layer 1（`evidence-code.mjs (new)`、`evidence-erd.mjs (new)`、`evidence.mjs (new)`）。
3. 落地 Layer 2（`semantics.mjs (new)`、`brief-extract.mjs (new)`、`brief-store.mjs (new)`、`viewmodel.mjs (new)`、`brief-controller.mjs (new)`、`index.mjs (new)`）。
4. 接线 `doc-plan-brief.mjs`/`doc-plan.mjs`/`doc-plan-ops.mjs`/`plan-next.mjs`/`flow-lifecycle-hooks.mjs` 的无耦合 Brief 联动，更新 `fixtures-living-brief.mjs` 与 `fixtures-visual-brief-truth.mjs`。
5. 运行 `node scripts/equip.mjs .` 与全套门禁验绿。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 用 Git 机器真相判定文件增删改（已选） | `git diff --name-status` + `git ls-files(baseRef)` / `existsSync` | 彻底消灭旧版正则猜 SPEC 表格把老文件误标 `[新增]`、抓出 `"无"` 的缺陷 | 永不回退到正则猜表 |
| `dataflow` 单源复用 `ci-manifest-parser.mjs`（已选） | 直接消费已有 GitHub/GitLab CI 解析器并叠加多阶段 Dockerfile 解析 | 零重复 YAML 解析、天然支持 `.gitlab-ci.yml` 与 reusable workflow | 永不手写第二套 YAML 解析器 |
| 在 `static-analyzer.mjs` 同步跑 10 种提取器 | 把视觉提取塞回分析热路径 | 拖慢 `survey`/`repo-map`/`flow` 热路径且违反 `core -> visual = 0` | 永不采纳 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/visual/{evidence-code,evidence-erd,evidence}.mjs (new)` | 新增 | 10 种跨语言三层证据门控提取器、大仓预算与仓外增量缓存 | `verify-tools render`、`doc-plan brief` |
| `kit/skills/lib/visual/{semantics,brief-extract,brief-store,viewmodel,brief-controller,index}.mjs (new)` | 新增 / 演进 | Git 机器真相 Diff、`scanLines` 围栏免疫、`critiqueTextFingerprint` 绑定、`VisualViewModel v2`（含 Churn 热点）、修复主干 12 项缺陷 | Visual 视图数据模型与 Brief 生命周期 |
| `kit/skills/dev-plan/scripts/{doc-plan,doc-plan-ops,doc-plan-brief}.mjs`、`kit/skills/lib/plan-next.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 修改 | 无耦合注入 5 处 Brief 联动与 `approve` 自动刷新确认闭环 | `dev-plan` 与 `dev-flow` 视觉提示 |
| `scripts/dev/fixtures-visual-ten-diagrams.mjs (new)`、`fixtures-living-brief.mjs`、`fixtures-visual-brief-truth.mjs`、`scripts/dev/fixtures.mjs` | 新增 / 修改 | 10 镜头跨语言、机器真相 Diff 与 Brief 联动正反回归夹具 | 全仓回归测试矩阵 |

- **对外可见的变化**：`verify-tools.mjs render --json` 与 `doc-plan.mjs brief --json` 输出升级为 `VisualViewModel v2`（含 10 镜头证据激活态、Git 机器真相 Diff 与 Churn 热点）；无 `docs/feature-map.json` 仓库不再渲染空画布；`doc-plan approve` 交互拦截自动附带最新 Brief。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`。

## 五、冻结的验收标准

<!-- criteria:start -->
- [ ] C1: Layer 1 十镜头跨语言三层证据门控提取器完整落地（对应总控 PRD `C4`）：`evidence-code.mjs (new)`、`evidence-erd.mjs (new)`、`evidence.mjs (new)` 均 `< 650L` 且 `SCC = 0`，10 种镜头均按证据准确显隐并修复旧版全部缺陷（含 `workflow` 多根真实 DAG 不造假、`tree` 单层 BFS 权重裁剪、`erd` Go GORM/Rust Diesel 与块扫描、`class` 11 语言+多行 Rust `impl`+`kind`、`sequence` 多入口+`symbol-index` 符号标注、`lifecycle` 两遍跨文件分组、`dataflow` 复用 `ci-manifest-parser.mjs`+Dockerfile 分泳道、`timeline` 有界主线+仓外缓存、`waterfall` 实测 span），`fixtures-visual-ten-diagrams.mjs (new)` 全量通过。
- [ ] C2: Layer 2 机器真相 Diff、`VisualViewModel v2`、主干 12 项缺陷根治与 Brief 防死锁联动落地（对应总控 PRD `C5`）：文件增删改仅由 Git 机器真相确定、`scanLines` 跳过围栏并过滤 `"无"`、`computeBriefFingerprint` 纳入 `critiqueTextFingerprint`（改元数据不假 `stale`、改正文必 `stale`）、无 `feature-map.json` 自动合成模块图且保留 Churn 热点、`H0->H1->H2` 传播链与中文 `domain.name` 完备、5 处 Brief 联动与 `approve` 自动刷新原子确认闭环通过。
- [ ] C3: 严守全部结构隔离不变量：全仓保持 `core -> visual = 0`、`static-entry-import = 0`、`tracked HTML = 0`、`SCC = 0`、`Plumbing -> Porcelain = 0`、`<= 800L/file`、零伪拆分命名、零多生态硬编码大正则违例；运行 `node scripts/equip.mjs .` 后，`preflight.mjs`、`fixtures.mjs`、`bench.mjs`（0ms 冷启动回归）全绿。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert <merge-sha>` 并重跑 `node scripts/equip.mjs .`。
- **高风险路径**：`kit/`。
- **故障注入预演**：独立审查须注入：① 在 `evidence-erd.mjs (new)` 删除 Go GORM/Rust Diesel 解析分支，验证 `fixtures-visual-ten-diagrams.mjs (new)` 抓红；② 在 `brief-store.mjs (new)` 移除 `critiqueTextFingerprint` 拼接，验证改 SPEC 正文不触发 `stale` 被抓红；③ 在 `plan-next.mjs` 或 `flow-lifecycle-hooks.mjs` 直接导入 `kit/skills/lib/visual/`，验证 `fixtures-visual-debloat-contracts.mjs` 抓红。

## 澄清与补充记录

- 已确认：10 种镜头提取范围、旧版缺陷根治清单、主干 12 项缺陷修复与保留 Churn 热点均已在 `visual-studio-10-diagram-forensic-blueprint.md` 中核实并获用户本轮授意。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：待实现后填写。
- **与草案的差异**：待实现后填写。
- **关联同步文件**：待实现后填写。
