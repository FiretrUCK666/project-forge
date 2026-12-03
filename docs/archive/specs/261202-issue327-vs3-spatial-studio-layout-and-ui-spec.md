---
kind: spec
title: VS-3 正交路由、十图纯布局与完整双语 Spatial Studio 渲染器
status: implemented
tier: L3
created: 2026-12-03
updated: 2026-12-03
issue: 327
pr: 328
branch: feat/vs3-spatial-studio-layout-and-ui
owner: planner-vs-e15
owner_account: null
planned_at: 48496022d85b068306d062e8f642f9f2c83e33b5
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-vs-e15-r4, round=1, sha=9eb2ae97a86d, summary=R4复审通过：Layer3正交路由与模块化双语Spatial Studio边界、安全与分层体积预算完整自洽，0 Must Fix)"
related_prd: ../../prd/261202-visual-studio-and-human-confirm-gate-prd.md
related_todo: ../todo/261202-issue327-vs3-spatial-studio-layout-and-ui-todo.md
high_risk_paths: [kit/]
task_id: vs3-spatial-studio-layout-and-ui
scope_files: [kit/skills/lib/visual/index.mjs, kit/skills/lib/visual/router.mjs, kit/skills/lib/visual/layout-diagrams.mjs, kit/skills/lib/visual/layout-charts.mjs, kit/skills/lib/visual/layout.mjs, kit/skills/lib/visual/render-svg.mjs, kit/skills/lib/visual/render-styles.mjs, kit/skills/lib/visual/render-client-canvas.mjs, kit/skills/lib/visual/render-client-studio.mjs, kit/skills/lib/visual/render.mjs, scripts/dev/fixtures-visual-studio-ui.mjs, scripts/dev/fixtures-visual-debloat-contracts.mjs, scripts/dev/fixtures-living-brief.mjs, scripts/dev/fixtures.mjs]
depends_on: [vs1-human-confirm-gate-and-lazy-boundary, vs2-ten-diagram-extractors-and-viewmodel]
---

# VS-3 正交路由、十图纯布局与完整双语 Spatial Studio 渲染器 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（Layer 3 正交路由器、10 图纯函数布局与 100% 还原 `f183941d` Spatial Studio 模块化双语前端；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-03` / `2026-12-03` |
| 分支 / Issue / PR | `feat/vs3-spatial-studio-layout-and-ui` / #327 / #328 |
| 负责人 / 内审状态 | planner-vs-e15 / `passed` |
| 规划态 | `plan_mode: autonomous`（前置依赖 VS-1、VS-2，认领总控 PRD `C6`） |
| 关联 PRD / Todo | `docs/prd/261202-visual-studio-and-human-confirm-gate-prd.md` / `docs/archive/todo/261202-issue327-vs3-spatial-studio-layout-and-ui-todo.md` |

- **变更一句话**：在 `kit/skills/lib/visual/ (new)` 内落地 Layer 3 正交避障路由器、10 种镜头 + Churn 热点纯函数布局引擎与模块化双语离线 Spatial Studio 渲染器，100% 还原旧版 `f183941d` 全部界面与交互且严守零宿主路径、零 XSS 与分层体积预算。

## 系统变更全景

```mermaid
flowchart LR
  VM["VisualVM2数据"] --> Router["正交路由器"]
  Router --> Lay["十图纯函数布局"]
  Lay --> Svg["SVG与双语样式"]
  Svg --> Studio["离线Studio交互"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/visual/router.mjs (new)`、`layout-diagrams.mjs (new)`、`layout-charts.mjs (new)`、`layout.mjs (new)` | 新增 | 单源 `displayWidth` 文本测量、Kahn 显式回边分层、带预算正交避障路由与 `placeEdgeLabels`、10 镜头 + Churn 热点纯函数确定性布局（不跑同步几何门禁） |
| `kit/skills/lib/visual/render-svg.mjs (new)`、`render-styles.mjs (new)`、`render-client-canvas.mjs (new)`、`render-client-studio.mjs (new)`、`render.mjs (new)`、`index.mjs (new)` | 新增 / 演进 | 语义 SVG 输出、浅深色主题与完整 `zh-CN`/`en` 双语 i18n、60fps GPU 空间画布与节点拖拽重路由、完整 Spatial Studio 交互与分层体积预算 |
| `scripts/dev/fixtures-visual-studio-ui.mjs (new)`、`fixtures-visual-debloat-contracts.mjs`、`fixtures-living-brief.mjs`、`scripts/dev/fixtures.mjs` | 新增 / 修改 | 全量 Studio DOM/SVG/JS 语法、双语 i18n、XSS/URI 白名单、零宿主路径与分层体积预算回归断言 |

## 一、背景与边界声明

- **要改什么**：在 VS-2 产出的 `VisualViewModel v2` 之上，完成 Layer 3 全部 9 个单职责渲染与布局模块，彻底取代旧版 `113KB` 单文件手工压缩客户端，100% 还原 Spatial Studio 全部界面与交互体验（`C6`）。
- **不改什么**：不触碰任何核心流转模块（零修改 `dev-flow`/`dev-plan`/`dev-review`/`dev-edit`/`dev-govern` 代码）；不在生产渲染热路径同步跑几何验证。
- **本期不做**：不实现纯 Node 7 项几何校验器 `geometry.mjs (new)` 与 `--verify-geometry` CLI 参数（VS-4）；不更新 `README`/`AGENTS.md` 最终说明（VS-4）。
- **复用既有模块**：`kit/skills/lib/markdown-scan.mjs`（`displayWidth` 单源复用，严禁重复实现）、`kit/skills/lib/git-core.mjs`（`stripHomedirLeaks` 用于校验落盘 HTML 零宿主路径泄露）、VS-2 `kit/skills/lib/visual/viewmodel.mjs (new)`。
- **架构基线关系**：严格遵循 `docs/TDD.md`、每模块 `< 650L`（远低于 800L 红线）、`SCC = 0`、零第三方依赖、零 `*-helpers/-ops/-state` 命名。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **正交路由与 10 图纯函数布局（4 模块，均 `< 600L`）**：
   - `kit/skills/lib/visual/router.mjs (new)`（~580L）：单源复用 `displayWidth` 计算节点与边标签真实宽/高；Kahn 拓扑分层对环边显式标注 `isBackEdge: true`（渲染为虚线回边）；实现带步数预算的正交避障折线路由与统一 `placeEdgeLabels`（覆盖 `architecture`、`workflow`、`erd`、`class`、`lifecycle`、`dataflow`，根治 ERD 标签压盖）。
   - `kit/skills/lib/visual/layout-diagrams.mjs (new)`（~560L）：纯函数布局 `architecture`（域容器 + 角色条带）、`workflow`（多根 DAG + 显式回边）、`erd`（实体表框 + 关系基数 + 避让标签）、`class`（`extends` 实线 / `implements` 虚线按 `kind` 区分）、`lifecycle`（按状态机分组布局 + 切换元数据）、`dataflow`（按 workflow / Dockerfile 分泳道）。
   - `kit/skills/lib/visual/layout-charts.mjs (new)`（~500L）：纯函数布局 `tree`（等高线紧排树）、`sequence`（生命线 + 真实导入符号消息箭头 + 入口切换数据）、`timeline`（演进主线 + 标签 + 静默期压缩）、`waterfall`（实测耗时条）以及保留的 `churnHotspots` 热点树视图。
   - `kit/skills/lib/visual/layout.mjs (new)`（~540L）：统一编排全 10 图与 Churn 热点布局，产出确定性 `{ width, height, boxes, edges, labels, meta }` 结构供 `render-svg.mjs (new)` 与 VS-4 `geometry.mjs (new)` 直接消费。
2. **完整双语 Spatial Studio 渲染器（5 模块，均 `< 650L`）**：
   - `kit/skills/lib/visual/render-svg.mjs (new)`（~460L）：将 10 图布局确定性渲染为带 `data-node-id`/`data-edge-id`/`data-role`/`data-state` 属性的内联 SVG，全部文本经严格 HTML/XML 转义。
   - `kit/skills/lib/visual/render-styles.mjs (new)`（~550L）：浅/深色双主题 CSS 变量（`localStorage` 持久化）、响应式 Spatial Studio 样式及完整 `zh-CN` / `en` 双语字典（全量覆盖顶栏、10 镜头名称、`· 证`/`· E` 角标、蓝图徽章、Inspector 6 段、快捷键帮助与空态提示，彻底消灭中英混杂）。
   - `kit/skills/lib/visual/render-client-canvas.mjs (new)`（~620L）：客户端空间画布模块——60fps GPU `transform` 缩放与平移、触控板与鼠标滚轮自适应、节点拖拽与正交连线实时重路由、10 镜头切换器 HUD（Tier 2/3 带证据角标）+ Churn 热点切页、角色图例筛选（快捷键 `L`）、底部控制坞（追踪波及、路径探测 `R`、连线模式、只看改动、重置布局、适配全图、离线 SVG 与 2x PNG 导出）、URL Hash 历史深链。
   - `kit/skills/lib/visual/render-client-studio.mjs (new)`（~620L）：顶栏与导航（标题 + 双语单调状态胶囊 + 模式切换 `变更蓝图`/`架构画布`/`方案原型对比` + `搜索 Cmd/Ctrl+K` + `导览` Walkthrough + `?` 快捷键帮助 + 浅/深色切换 + `向 AI 提问` + 父子/兄弟切片栏 `<- 返回总控 PRD` / `.pf-sibling-rail`）；变更蓝图 Direction B（Hero + 内审轮次徽章 + 4 统计卡含 `证据激活图表 N/10` + `1:N` 子切片波次卡 + `D1..Dn` 决策卡 + `H0->H1->H2` 传播链 + 分域工作区实时搜索/域 Tab/4 态筛选/直接变更与下游波及分组/一键复制 chip/`3-dot Diff` 折叠预览/`画布定位 ->` + 目标/非目标/待确认/冻结验收进度条）；右侧 6 段式 Inspector 抽屉（支持全 10 图节点与边、按图定制 AI 提问意图胶囊）；划词浮窗提问（含 `file://` 剪贴板回退）；方案原型对比（`iframe[sandbox]` 严禁 `allow-same-origin`、512KB 体积上限与安全 URI 白名单，支持单选与并排对比）。
   - `kit/skills/lib/visual/render.mjs (new)`（~540L）：拼装单文件零外链离线 HTML，强制通过三道安全与体积断言：① 零宿主 `homedir()` 绝对路径泄露；② 零未转义 `<script>` 或 `javascript:`/`data:`/`vbscript:` 协议注入；③ 分层体积预算（无图简报 `< 180 KB`，全 10 镜头 Studio `< 320 KB`）。

### 贴顶生产文件（`>= 750L`）防爆 800 行预算表（`main @ 4849602` 实测）

本切片修改的全部生产模块均位于 `kit/skills/lib/visual/` 内且规划在 `460L–620L` 区间，**不触碰仓库中任何 `>= 750L` 的既有贴顶生产文件**。

### 关键技术决策表（零未决）

| 决策 | kind | 结论 | 依据 |
| --- | --- | --- | --- |
| 拆分 113KB 单文件客户端为 2 个模块化运行时 | technical | 拆为 `render-client-canvas.mjs (new)` 与 `render-client-studio.mjs (new)`（各 `<= 620L`），纯 ESM 拼接并过 `new Function` 语法验真 | 彻底消除旧版手工压缩单文件不可维护与硬编码中文问题；见 `visual-studio-10-diagram-forensic-blueprint.md` |
| 分层离线 HTML 体积预算 | technical | 无图简报保持 `< 180 KB`，全 10 镜头 Spatial Studio 设为 `< 320 KB` | 落实总控 PRD `D1` 与离线秒开工程约束，绝不依赖外网 CDN |

### 数据与状态变更

- 仅扩展离线 HTML 内嵌 `<script id="pf-viewmodel" type="application/json">` 结构至 `VisualViewModel v2` + `layout` 元数据，无 Git 跟踪区或持久化 Schema 破坏。

### 异常、回退与安全边界

- 全部动态内容经 HTML 转义与 `sanitizeRenderUri` 协议白名单过滤；`iframe[sandbox]` 绝不附带 `allow-same-origin`；内嵌 JSON 转义 `</script>`（`\u003c`）杜绝闭合注入。
- 客户端脚本全部经 `new Function` 在单测中解析验证，确保零语法错、零外网资源请求。

### 实现顺序

1. 新增 `scripts/dev/fixtures-visual-studio-ui.mjs (new)` 编写覆盖 10 图 SVG 渲染、全部 Spatial Studio 交互标记（顶栏、Direction B、10 镜头 HUD、Churn、Inspector、`Cmd/Ctrl+K`、Walkthrough、原型 `iframe[sandbox]`、兄弟切片栏、导出、划词提问）、`zh-CN`/`en` 双语、XSS/URI 白名单、零宿主路径与分层体积预算的 Red 用例。
2. 实现 `router.mjs (new)`、`layout-diagrams.mjs (new)`、`layout-charts.mjs (new)`、`layout.mjs (new)`。
3. 实现 `render-svg.mjs (new)`、`render-styles.mjs (new)`、`render-client-canvas.mjs (new)`、`render-client-studio.mjs (new)`、`render.mjs (new)` 并更新 `index.mjs (new)`。
4. 同步 `fixtures-visual-debloat-contracts.mjs`（分级预算校验）与 `fixtures-living-brief.mjs`，运行 `node scripts/equip.mjs .` 与全套门禁验绿。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 纯零依赖内联模块化 SVG/JS Studio（已选） | 5 个 `< 620L` 渲染模块生成离线单文件 HTML | 零第三方依赖、离线 `file://` 秒开、完全可单测验真 | 永不引入外部前端打包器或 CDN |
| 直接从 `f183941d` 原样拷贝 113KB `visual-render-client.mjs` | 恢复旧压缩单文件 | 触犯 800L 门禁、硬编码中文且难以演进 | 永不采纳 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/visual/{router,layout-diagrams,layout-charts,layout}.mjs (new)` | 新增 | 单源 `displayWidth` 正交路由、Kahn 回边与 10 镜头 + Churn 纯函数布局 | 离线渲染与 VS-4 几何门禁 |
| `kit/skills/lib/visual/{render-svg,render-styles,render-client-canvas,render-client-studio,render,index}.mjs (new)` | 新增 / 演进 | 完整双语 Spatial Studio 前端、安全沙箱原型对比与分层体积预算 | `verify-tools render` 与 `doc-plan brief` HTML 产物 |
| `scripts/dev/fixtures-visual-studio-ui.mjs (new)`、`fixtures-visual-debloat-contracts.mjs`、`fixtures-living-brief.mjs`、`scripts/dev/fixtures.mjs` | 新增 / 修改 | Studio 全交互、双语、安全与体积预算双向断言 | 全仓回归测试矩阵 |

- **对外可见的变化**：`verify-tools.mjs render` 与 `doc-plan.mjs brief` 产出的仓外离线 HTML 完整升级为双语 10 镜头 Spatial Studio（含 Churn 热点与全部交互）。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`。

## 五、冻结的验收标准

<!-- criteria:start -->
- [x] C1: 正交路由与 10 图纯函数布局落地（对应总控 PRD `C6`）：`router.mjs (new)` 单源复用 `displayWidth`（无重复定义违例）、Kahn 分层保留显式回边、带预算避障与 `placeEdgeLabels` 覆盖全部关系图；`layout-diagrams.mjs (new)`、`layout-charts.mjs (new)`、`layout.mjs (new)` 输出全部 10 镜头 + Churn 热点确定性几何坐标，单文件均 `< 650L` 且零同步几何校验耦合。
- [x] C2: 完整双语 Spatial Studio 100% 还原落地（对应总控 PRD `C6`）：`render-svg.mjs (new)`、`render-styles.mjs (new)`、`render-client-canvas.mjs (new)`、`render-client-studio.mjs (new)`、`render.mjs (new)` 完整覆盖顶栏、Direction B 蓝图、`1:N` 波次卡、`D1..Dn` 决策卡、`H0->H1->H2` 传播链、分域工作区、60fps GPU 缩放平移与拖拽重路由、10 镜头 HUD + Churn 热点、`R` 路径探测、`L` 图例、全 10 图+边 6 段 Inspector、`Cmd/Ctrl+K` 搜索、Walkthrough、划词提问与剪贴板回退、离线 SVG/2x PNG 导出、`iframe[sandbox]` 方案原型对比、父子/兄弟切片栏与 URL Hash 历史；客户端 JS 语法 100% 通过解析。
- [x] C3: 安全、双语、体积与隔离全绿（对应总控 PRD `C6`）：落盘 HTML 零宿主 `homedir()` 绝对路径、零未转义 XSS、零非法协议、零外部联网依赖、`zh-CN`/`en` 零混杂徽章、无图简报 `< 180 KB` 且全 10 镜头 Studio `< 320 KB`；运行 `node scripts/equip.mjs .` 后，`fixtures-visual-studio-ui.mjs (new)`、`preflight.mjs`、`fixtures.mjs`、`bench.mjs` 全绿。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert <merge-sha>` 并重跑 `node scripts/equip.mjs .`。
- **高风险路径**：`kit/`。
- **故障注入预演**：独立审查须注入：① 在 `render.mjs (new)` 放行 `javascript:` 原型链接或 `allow-same-origin`，验证 `fixtures-visual-studio-ui.mjs (new)` 抓红；② 注入未转义标题 `<script>alert(1)</script>` 或宿主机路径，验证安全断言抓红；③ 注入客户端 JS 语法错误，验证脚本解析断言抓红。

## 澄清与补充记录

- 已确认：Spatial Studio 全部交互项与双语分层预算已按 `visual-studio-10-diagram-forensic-blueprint.md` 定案，无遗留问题。

## 实现说明

> 已按冻结验收标准完成实现并同步 `.agents/skills/`，随功能 PR 一同提交。

- **实际落地摘要**：在 `kit/skills/lib/visual/` 新增 8 个模块并升级 `render.mjs` 与 `index.mjs`（全部 10 个视觉模块严格 `<= 621L`，`SCC = 0`、`Plumbing -> Porcelain = 0`、`DUPLICATE_EXPORT_ALLOWLIST = {}`、零第三方依赖）：① `router.mjs`（621L）、`layout-diagrams.mjs`（590L）、`layout-charts.mjs`（571L）、`layout.mjs`（619L）实现单源 `displayWidth` 宽度测量折行、Kahn 显式回边分层、带预算正交避障布线、全关系图 `placeEdgeLabels` 避让与 10 镜头 + Churn 热点确定性纯函数布局（修复 `architecture` 行高累加杜绝底部域裁断）；② `render-svg.mjs`（596L）、`render-styles.mjs`（593L）、`render-client-canvas.mjs`（556L）、`render-client-studio.mjs`（546L）、`render.mjs`（381L）实现首屏 SSR 架构矢量 SVG、其余 9 镜头 + Churn 紧凑按索引 JSON 按点击实时矢量构建、`zh-CN`/`en` 零混杂双语字典与完整 Spatial Studio 交互（Direction B 蓝图、60fps GPU 缩放平移、拖拽重路由、`R` 路径探测、`L` 图例、全 10 图+边 6 段 Inspector、`Cmd/Ctrl+K`、Walkthrough、划词提问、离线 SVG/2x PNG 导出、安全沙盒原型对比与 `?from=` 白名单）；③ 新增 `scripts/dev/fixtures-visual-studio-ui.mjs` 并在 `fixtures-visual-debloat-contracts.mjs` 与 `fixtures-living-brief.mjs` 同步分层体积断言（实测纯简报 131.3 KB `< 180 KB`、全 10 镜头 Studio 136.5 KB `< 320 KB`、真实本仓 7 视图 282.9 KB `< 320 KB`）。
- **与草案的差异**：① 布局层按职责把 `architecture` 与 `workflow` 放于总调度 `layout.mjs`（619L），结构类 4 图（`tree`/`erd`/`class`/`sequence`）归 `layout-diagrams.mjs`（590L），流程时序 4 图（`dataflow`/`lifecycle`/`timeline`/`waterfall`）与 `churnHotspots` 归 `layout-charts.mjs`（571L）；② 客户端 10 镜头 SVG 模板构建函数统一归口至 `render-svg.mjs`（596L）与 SSR 共源，使 `render-client-canvas.mjs`（556L）聚焦相机、拖拽重路由、图谱探索与导出，全员稳定低于 `650L`。
- **关联同步文件**：经 `node scripts/equip.mjs .` 同步 `.agents/skills/lib/visual/` 与 `.agents/skills/.pf-manifest.json`（`equip.mjs . --check` 通过）；同步更新 `docs/TDD.md` 模块清单与 `docs/feature-map.json` 映射；归档 Todo 至 `docs/archive/todo/`。
