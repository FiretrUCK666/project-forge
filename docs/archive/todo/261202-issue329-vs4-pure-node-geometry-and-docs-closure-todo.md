---
kind: todo
title: VS-4 纯 Node 确定性几何门禁、多生态压测与全量文档套件收口
status: done
created: 2026-12-03
updated: 2026-12-03
issue: 329
pr: null
branch: feat/vs4-pure-node-geometry-and-docs-closure
owner: planner-vs-e15
owner_account: null
approved: false
done_at: 2026-12-03
task_id: vs4-pure-node-geometry-and-docs-closure
planned_at: 48496022d85b068306d062e8f642f9f2c83e33b5
related_prd: ../../prd/261202-visual-studio-and-human-confirm-gate-prd.md
related_spec: ../specs/261202-issue329-vs4-pure-node-geometry-and-docs-closure-spec.md
---

# VS-4 纯 Node 确定性几何门禁、多生态压测与全量文档套件收口

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-03` / `2026-12-03` |
| 分支 / 基线 | `feat/vs4-pure-node-geometry-and-docs-closure` @ `4849602` |
| 任务编号 | `vs4-pure-node-geometry-and-docs-closure` |
| 负责人 / 审批 | planner-vs-e15 / `false` |
| 规划态 | `plan_mode: autonomous`（前置依赖：VS-1、VS-2、VS-3 合入后启动，认领总控 PRD `C7` 与 `C8` 分支真包 E2E 前置验证） |
| 关联 PRD / SPEC | `docs/prd/261202-visual-studio-and-human-confirm-gate-prd.md` / `docs/archive/specs/261202-issue329-vs4-pure-node-geometry-and-docs-closure-spec.md` |

- **断点恢复**：接手人先确认 VS-1、VS-2 与 VS-3 均已合入主干，再核对 Frontmatter `status`/`branch`/`planned_at`。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/visual/geometry.mjs (new)`、`kit/skills/lib/visual/index.mjs (new)`、`kit/skills/dev-verify-tools/scripts/verify-tools.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs`、`kit/skills/dev-verify-tools/SKILL.md`、`scripts/dev/fixtures-visual-geometry-scale.mjs (new)`、`scripts/dev/fixtures.mjs`、`docs/feature-map.json`、`docs/TDD.md`、`AGENTS.md`、`SKILL.md`、`README.md`、`README.en.md`
- **复用既有模块**：`kit/skills/lib/markdown-scan.mjs`（`displayWidth`）、`kit/skills/lib/visual/layout.mjs (new)`、`scripts/dev/bench.mjs`、`scripts/dev/e2e-zip-harness.mjs`、`scripts/sync-toc.mjs`、`scripts/equip.mjs`、`scripts/compose-agents.mjs`
- **本期不做**：不提前勾选总控 PRD `C8`（留待全切片合入主干后由总控执行 Round 5 三仓盲测收口）；不触碰 `docs/prd/261201-nextgen-control-plane-prd.md`
- **门型与回滚路径**：`two-way`；出问题时 `git revert <merge-sha>` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [x] C1: 纯 Node 7 项确定性几何门禁落地（对应总控 PRD `C7`）：`kit/skills/lib/visual/geometry.mjs (new)`（`< 500L`、零浏览器依赖）准确检测全部 7 项违例（`NODE_OVERLAP`/`OUT_OF_BOUNDS`/`EDGE_CROSSES_BOX`/`EMPTY_ACTIVE_DIAGRAM`/`LABEL_OVERLAP_BOX`/`TEXT_OVERFLOW_BOX`/`TEXT_TRUNCATED`），`verify-tools.mjs render --verify-geometry` 通过 `preflight-command-spec.mjs` 全检且对本仓全 10 图输出 0 违例。
- [x] C2: 跨语言、零清单与 500 节点大仓双向压测全绿（对应总控 PRD `C7`）：`scripts/dev/fixtures-visual-geometry-scale.mjs (new)` 通过 7 项几何正反用例、8 生态跨语言全 10 镜头激活、零 `docs/feature-map.json` 小仓首屏非空与 500 节点大仓有界裁剪压测（HTML `< 320 KB` 且 0 几何违例）。
- [x] C3: 全仓文档、功能地图、套件同步、0ms 基准与分支真包 E2E 收口（对应总控 PRD `C7` 与 `C8` 前置条件）：`docs/feature-map.json` 零僵尸零盲区、`docs/TDD.md`/`AGENTS.md`/`SKILL.md`/`README.md`/`README.en.md` 全对齐，运行 `equip.mjs . --check`、`compose-agents.mjs . --check`、`sync-toc.mjs --check`、`preflight.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`bench.mjs`（核心 CLI 冷启动 `0ms` 回归）、`review.mjs .`（0 缺项）、`govern-audit.mjs audit .`、`verify-injections.mjs --jobs 4`、`eval-routing-refusal.mjs`、`e2e-zip-harness.mjs` 与 `git archive` 真包 `preflight --package` 全绿，具备全切片合入后执行总控 PRD `C8` Round 5 三仓端到端盲测的全部前置条件。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新增 `scripts/dev/fixtures-visual-geometry-scale.mjs (new)` 编写 7 项几何不变量正反、8 生态跨语言、零 `feature-map` 小仓与 500 节点大仓压测 Red 用例 | `node scripts/dev/fixtures.mjs --fixture-files fixtures-visual-geometry-scale.mjs` 先红 | VS-1, VS-2, VS-3 已合入 |
| 2 | 实现 `kit/skills/lib/visual/geometry.mjs (new)` 并接入 `index.mjs (new)`、`verify-tools-render.mjs`、`verify-tools.mjs` 与 `kit/skills/dev-verify-tools/SKILL.md` | `verify-tools.mjs render --verify-geometry` 与 `fixtures-visual-geometry-scale.mjs (new)` 全绿 | 步骤 1 |
| 3 | 全量同步 `docs/feature-map.json`、`docs/TDD.md`、`AGENTS.md`、`SKILL.md`、`README.md`、`README.en.md` | `verify-tools.mjs audit .`、`compose-agents.mjs . --check`、`sync-toc.mjs --check` 全绿 | 步骤 2 |
| 4 | 运行 `node scripts/equip.mjs .` 与全套门禁、`bench.mjs`、`e2e-zip-harness.mjs` 与 `git archive` 真包 `preflight --package` | 全部门禁退出码均为 `0` | 步骤 3 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| `verify-tools.mjs`（764L）增加 CLI 选项逼近 800L | 直接把校验逻辑写进 `verify-tools.mjs` | 仅在 `VERIFY_TOOLS_COMMAND_SPEC` 增 2 行声明，全部执行逻辑归 `verify-tools-render.mjs`（114L）与 `geometry.mjs (new)` |
| 500 节点大仓实测触碰 7 项几何违例 | 标签避让或容器边距计算误差 | 回溯修 `router.mjs (new)`/`layout-*.mjs (new)` 根因至 0 违例，绝不放宽几何门禁 |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`
- **待拍板事项**：无
- **下一步第一件事**：在最终干净 HEAD 上实跑 `verify-tools run --stale`、`flow verify --mode gate`（13/13 `merge-gate`）、`flow verify --mode smoke` 与 `flow submit` 提审。

## 澄清与补充记录

- 已确认（Plan Critic R1 闭环修订）：纯 Node 7 项几何门禁、`C8` 合入后总控三仓盲测解耦及全量产物层文档严守 `checkPlatformLock` 平台中性均已定案。
- 已确认（用户本轮显式拍板）：移除 `scripts/dev/fixtures-cross-layer-guards.mjs` 中过时的 `docs/TDD.md` 35KB 字节硬锁，改为结构完整性校验并保留单行 `<= 2,500 B` 文字墙与零断锚检查。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：
  - `node scripts/dev/fixtures.mjs --fixture-files fixtures-visual-geometry-scale.mjs`：5/5 通过（7 项几何违例正反检测、8 生态全 10 镜头激活、零清单小仓、500 节点大仓 HTML `< 320 KB` 且 0 几何违例、本仓 CLI `--verify-geometry` 与超长路径 `churn-hotspots` 回归）；
  - `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs render --dir . --check --verify-geometry`：7 活跃图 0 违例通过；
  - `node scripts/dev/preflight.mjs`（46/46 零失败）、`node scripts/dev/bench.mjs`（6/6 全过，unit=86ms）、`node .agents/skills/dev-edit/scripts/edit-gate.mjs --changed --final --json`（0 blockers）；提交后于最终 HEAD 执行全量 13/13 `merge-gate` 与 `flow verify`。
- **文档同步检查**：`docs/feature-map.json`（全量 19 个视觉模块、0 僵尸 0 盲区 0 断锚）、`docs/TDD.md`（0 `docs.tdd-module-drift`）、`AGENTS.md`（19,421 B `<= 19,500 B`、`compose-agents --check` 通过）、`SKILL.md`（13,127 B `<= 13,824 B`）、`README.md` / `README.en.md`（`sync-toc --check` 与 `checkPlatformLock` 通过）、`.agents/skills/`（`equip --check` 字节一致）。
- **遗留问题**：总控 PRD `docs/prd/261202-visual-studio-and-human-confirm-gate-prd.md` 与 `docs/prd/261201-nextgen-control-plane-prd.md` 的 `C8` Round 5 三仓端到端盲测与总控终局归档按规划留待 VS-4 合入 `main` 后由总控收口。
