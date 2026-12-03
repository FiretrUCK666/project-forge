---
kind: todo
title: VS-3 正交路由、十图纯布局与完整双语 Spatial Studio 渲染器
status: done
created: 2026-12-03
updated: 2026-12-03
issue: 327
pr: null
branch: feat/vs3-spatial-studio-layout-and-ui
owner: planner-vs-e15
owner_account: null
approved: false
done_at: 2026-12-03
task_id: vs3-spatial-studio-layout-and-ui
planned_at: 48496022d85b068306d062e8f642f9f2c83e33b5
related_prd: ../../prd/261202-visual-studio-and-human-confirm-gate-prd.md
related_spec: ../specs/261202-issue327-vs3-spatial-studio-layout-and-ui-spec.md
---

# VS-3 正交路由、十图纯布局与完整双语 Spatial Studio 渲染器

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-03` / `2026-12-03` |
| 分支 / 基线 | `feat/vs3-spatial-studio-layout-and-ui` @ `4849602` |
| 任务编号 | `vs3-spatial-studio-layout-and-ui` |
| 负责人 / 审批 | planner-vs-e15 / `false` |
| 规划态 | `plan_mode: autonomous`（前置依赖：VS-1、VS-2 合入后启动，认领总控 PRD `C6`） |
| 关联 PRD / SPEC | `docs/prd/261202-visual-studio-and-human-confirm-gate-prd.md` / `docs/archive/specs/261202-issue327-vs3-spatial-studio-layout-and-ui-spec.md` |

- **断点恢复**：接手人先确认 VS-1 与 VS-2 均已合入主干，再核对 Frontmatter `status`/`branch`/`planned_at`。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/visual/index.mjs (new)`、`kit/skills/lib/visual/router.mjs (new)`、`kit/skills/lib/visual/layout-diagrams.mjs (new)`、`kit/skills/lib/visual/layout-charts.mjs (new)`、`kit/skills/lib/visual/layout.mjs (new)`、`kit/skills/lib/visual/render-svg.mjs (new)`、`kit/skills/lib/visual/render-styles.mjs (new)`、`kit/skills/lib/visual/render-client-canvas.mjs (new)`、`kit/skills/lib/visual/render-client-studio.mjs (new)`、`kit/skills/lib/visual/render.mjs (new)`、`scripts/dev/fixtures-visual-studio-ui.mjs (new)`、`scripts/dev/fixtures-visual-debloat-contracts.mjs`、`scripts/dev/fixtures-living-brief.mjs`、`scripts/dev/fixtures.mjs`
- **复用既有模块**：`kit/skills/lib/markdown-scan.mjs`（`displayWidth`）、`kit/skills/lib/git-core.mjs`（`stripHomedirLeaks`）、`kit/skills/lib/visual/viewmodel.mjs (new)`
- **本期不做**：不实现纯 Node 几何校验器与 `--verify-geometry`（VS-4）；不改动核心流转与门禁脚本
- **门型与回滚路径**：`two-way`；出问题时 `git revert <merge-sha>` 并重跑 `node scripts/equip.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [x] C1: 正交路由与 10 图纯函数布局落地（对应总控 PRD `C6`）：`router.mjs (new)` 单源复用 `displayWidth`（无重复定义违例）、Kahn 分层保留显式回边、带预算避障与 `placeEdgeLabels` 覆盖全部关系图；`layout-diagrams.mjs (new)`、`layout-charts.mjs (new)`、`layout.mjs (new)` 输出全部 10 镜头 + Churn 热点确定性几何坐标，单文件均 `< 650L` 且零同步几何校验耦合。
- [x] C2: 完整双语 Spatial Studio 100% 还原落地（对应总控 PRD `C6`）：`render-svg.mjs (new)`、`render-styles.mjs (new)`、`render-client-canvas.mjs (new)`、`render-client-studio.mjs (new)`、`render.mjs (new)` 完整覆盖顶栏、Direction B 蓝图、`1:N` 波次卡、`D1..Dn` 决策卡、`H0->H1->H2` 传播链、分域工作区、60fps GPU 缩放平移与拖拽重路由、10 镜头 HUD + Churn 热点、`R` 路径探测、`L` 图例、全 10 图+边 6 段 Inspector、`Cmd/Ctrl+K` 搜索、Walkthrough、划词提问与剪贴板回退、离线 SVG/2x PNG 导出、`iframe[sandbox]` 方案原型对比、父子/兄弟切片栏与 URL Hash 历史；客户端 JS 语法 100% 通过解析。
- [x] C3: 安全、双语、体积与隔离全绿（对应总控 PRD `C6`）：落盘 HTML 零宿主 `homedir()` 绝对路径、零未转义 XSS、零非法协议、零外部联网依赖、`zh-CN`/`en` 零混杂徽章、无图简报 `< 180 KB` 且全 10 镜头 Studio `< 320 KB`；运行 `node scripts/equip.mjs .` 后，`fixtures-visual-studio-ui.mjs (new)`、`preflight.mjs`、`fixtures.mjs`、`bench.mjs` 全绿。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新增 `scripts/dev/fixtures-visual-studio-ui.mjs (new)` 编写 10 图 SVG、全部 Spatial Studio 交互、双语、安全与体积预算 Red 用例 | `node scripts/dev/fixtures.mjs --fixture-files fixtures-visual-studio-ui.mjs` 先红 | VS-1, VS-2 已合入 |
| 2 | 实现 `router.mjs (new)`、`layout-diagrams.mjs (new)`、`layout-charts.mjs (new)`、`layout.mjs (new)` | 10 镜头布局坐标与 Kahn 回边单测转绿 | 步骤 1 |
| 3 | 实现 `render-svg.mjs (new)`、`render-styles.mjs (new)`、`render-client-canvas.mjs (new)`、`render-client-studio.mjs (new)`、`render.mjs (new)` 与 `index.mjs (new)` | `fixtures-visual-studio-ui.mjs (new)` 全量转绿 | 步骤 2 |
| 4 | 同步 `fixtures-visual-debloat-contracts.mjs` 与 `fixtures-living-brief.mjs`，执行 `node scripts/equip.mjs .` 与全套门禁 | `preflight`/`fixtures`/`bench`/`equip --check` 全绿 | 步骤 3 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 全 10 镜头内嵌 SVG + 双语客户端导致 HTML 突破 `320 KB` | 未压缩重复样式或大仓未裁剪 SVG | 复用 CSS 类与紧凑 SVG 属性，按重要度预算裁剪大仓节点，由 `fixtures-visual-studio-ui.mjs (new)` 硬拦超限 |
| 客户端交互字符串内出现模板转义错导致离线脚本报错 | 字符串拼接未闭合或含裸 `</script>` | 单测统一经 `new Function` 校验全量 `<script>` 块并强制转义 `\u003c` |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`
- **待拍板事项**：无
- **下一步第一件事**：归档单据并运行全量 `merge-gate` 13/13 与 `flow.mjs submit` 提审。

## 澄清与补充记录

- 已确认：全量 Spatial Studio 交互、双语字典与分层体积预算均已定案。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：视觉回归 5 组 16/16 通过（`fixtures-visual-studio-ui.mjs`、`fixtures-visual-debloat-contracts.mjs`、`fixtures-living-brief.mjs`、`fixtures-visual-ten-diagrams.mjs`、`fixtures-visual-brief-truth.mjs`）；`preflight-kernel-parity.mjs` PASS（`SCC = 0`、单源 `displayWidth`、全部 10 个视觉模块 `<= 621L`）；实测体积：纯简报 `131.3 KB`（`< 180 KB`）、全 10 镜头合成 Studio `136.5 KB`（`< 320 KB`）、真实本仓 `verify-tools render` 7 视图 `282.9 KB`（`< 320 KB`）；最终干净 HEAD 上执行 `verify-tools run --stale`、`flow.mjs verify --mode gate`（13/13 `merge-gate`）、`flow.mjs verify --mode smoke` 与 `edit-gate --changed --final --json`。
- **文档同步检查**：已运行 `node scripts/equip.mjs .` 并通过 `equip.mjs . --check`；已补齐 SPEC「实现说明」并随 `flow.mjs finalize` 归档本 Todo（`README`/`AGENTS.md` 最终说明按切片边界留待 VS-4）。
- **遗留问题**：无；VS-4 将在当前确定性布局坐标之上接入纯 Node 7 项几何校验器与 `--verify-geometry`。
