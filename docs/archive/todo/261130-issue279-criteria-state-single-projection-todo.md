---
kind: todo
title: 协作面统一状态投影与全生命周期实时同步闭环
status: done
created: 2026-11-30
updated: 2026-11-30
issue: 279
pr: null
branch: feat/criteria-state-single-projection
owner: plan-slice-e5
plan_mode: autonomous
approved: false
done_at: 2026-11-30
task_id: criteria-state-single-projection
planned_at: 59a2f81ee17cf64def08a42219abda8bd1b10592
related_prd: null
related_spec: ../specs/261130-issue279-criteria-state-single-projection-spec.md
---

# 协作面统一状态投影与全生命周期实时同步闭环

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / 基线 | `feat/criteria-state-single-projection` @ `59a2f81` |
| 任务编号 | `criteria-state-single-projection` |
| 负责人 / 审批 | plan-slice-e5 / `false` |
| 规划态 | `autonomous`（跟随已修订 L3 SPEC） |
| 关联 Issue / PR / SPEC | #279 / 未关联 / `docs/archive/specs/261130-issue279-criteria-state-single-projection-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与对应分支最新提交；实施前须确认前置切片 E3 已合入 `main` 并基于最新 `main` 同步工作树。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/collab-render.mjs`、`kit/skills/lib/collab-sync.mjs` (new)、`kit/skills/lib/gate-receipt.mjs`、`kit/skills/lib/review-comment-render.mjs`、`kit/skills/lib/plan-sync.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/dev-review/scripts/review-locks.mjs`、`kit/skills/dev-review/scripts/review-sync.mjs`、`kit/skills/dev-flow/scripts/flow-context.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`scripts/dev/fixtures-criteria-projection.mjs` (new)、`scripts/dev/injections-data-criteria-projection.mjs` (new)、`scripts/dev/injections-data-collab-lifecycle.mjs`、`scripts/dev/fixtures-collab-invariants.mjs` (new)、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`、`.agents/skills/**`
- **复用既有模块**：`kit/skills/lib/collab-render.mjs`、`kit/skills/lib/plan-sync.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/lib/master-criteria-sync.mjs`、`kit/skills/lib/markdown-scan.mjs`、`kit/skills/lib/gate-truth.mjs`、`kit/skills/lib/gate-receipt.mjs`、`kit/skills/lib/static-gates-lexer.mjs`
- **本期不做**：严禁触碰并行切片 E6 的 `scripts/dev/merge-gate.mjs`、`scripts/dev/fixtures.mjs`、`scripts/dev/fixtures-helpers.mjs`、`scripts/dev/verify-injections.mjs`、`.github/workflows/check.yml`；不修改平台 HTTP/本地工单传输层；不新增 CLI 子命令。
- **门型与回滚路径**：`two-way`；全部改动对历史账本与 `evidence.json` 向后兼容，可直接在主干 `git revert` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/dev/preflight.mjs` 回退。
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 必须对应一条可运行的命令或断言；完成并自测通过后勾选 `[x]`。

- [x] C1: 在 `kit/skills/lib/collab-render.mjs` 实现零外部依赖的 `parseStructuredCriterionIds`、`normalizeMustFixCriteria` 与 `projectCriteriaLifecycleState`，在 `kit/skills/dev-review/scripts/review-locks.mjs` 一次性结构化入账 `criteria: string[]`（支持数组、逗号分隔与行首前缀 `C1,C3:`），彻底删除 `kit/skills/lib/review-comment-render.mjs` 中的 `blockerMatchesCriterion` 及 `kit/skills/dev-review/scripts/review-sync.mjs` 中对 `m.summary` 的 `/\b(C\d+)\b/gi` 正则扫描；构造 `{ criterion: "C2", summary: "C1 关联逻辑触发 C2 失败" }`、纯全局无条款阻塞、条款与全局混合阻塞、越界 `C99` 及 `criteria.length === 0` 五类正反用例，断言同一审查评论的 `逐条标准状态` 与 `#### 验收标准逐条核对` 表格由同源 `rows` 产出（`criteria.length > 0` 时拒收 `explicitCriteriaStatus` 覆盖）、100% 一致且不误伤 `C1` 或将纯全局阻塞误判为 `PASS`，经 `node scripts/dev/fixtures.mjs --domain criteria-projection` 验证通过。
- [x] C2: `projectCriteriaLifecycleState` 对单切片确定性覆盖 `planning`、`implementing`、`submitted`、`reworked`、`changes_requested`、`review_passed`、`merged` 七态：未审过前（`planning`/`implementing`/`submitted`/`reworked`）复选框全 `[ ]` 且 `submitted`/`reworked` 显式标为 `实施自检 N/N · 待独立审查` 或 `待独立复审`（绝不标「已完成」）；`changes_requested` 含命中条款时仅本轮 `PASS` 项 `[x]`、`FAIL` 项 `[ ]`，纯全局阻塞时全置 `PENDING`（`[ ]`）且摘要为 `待全局阻塞修复（U 项阻塞：...）`；`review_passed` 全 `[x]`（`独立审查通过 N/N · 待合入`）；`merged` 全 `[x]`（`已验收合入 N/N（N/N 已完成：[x] C1、...）`）；`1:N` 总控 PRD 模式维持非终态 `includeSelf: false` 隔离不误勾、终态 `merge` `includeSelf: true` 聚合，经 `node scripts/dev/fixtures.mjs --domain criteria-projection` 全态正反断言通过。
- [x] C3: 新增单一 L3 编排模块 `kit/skills/lib/collab-sync.mjs` 收口 Issue 与 PR/MR 协作面刷新（同时承接下沉的 `collectMergedArchivedRenames`、`resolveMasterPrdForSubmit` 与 `patchPrSummaryCriteriaBlock`），删除并收敛 `flow-context.mjs`、`flow-lifecycle-hooks.mjs`、`review-sync.mjs`、`flow-merge.mjs` 中四处分散刷新逻辑（`syncCollaborationSurfaces` 按 `Array.isArray(renamedPaths)` 尊重显式 `[]` 保 `I_E1_4`）；所有写回复用 `baselineBody` 增量不变量校验、`canRefreshPrBodyByOwnership` 外部/他人 PR 只读守卫与手写段/`## 自查` 人工勾选保护，兼容多方言远端（含双编号空间）与本地降级且遵守 `MULTI_FORGE_CORE_RE` 零违规与全仓 `SCC = 0`，经 `node scripts/dev/preflight.mjs` 与 `node scripts/dev/fixtures.mjs --domain criteria-projection` 验证通过。
- [x] C4: `review-pack record`（远端与本地通道）同步刷新关联切片 Issue 正文（`pf:plan-summary` 阶段/归档路径/最新审查轮次与结论/进度 + `## 关联的设计产物` + `## 验收标准` 逐条勾选）及己方 PR/MR 正文（同次更新顶部 `## 变更摘要` 验收状态与 `<details>` 勾选框及底部 `## 最新审查与实证状态`，并保留返回字段 `prBodyRefresh`）；`rework -> submit` 重提时同步重置 PR 上下两节与 Issue 正文为 `reworked` 待复审态；`flow merge` 合并确认后将 PR/MR 正文刷新为 `已合并（MERGED @ <sha>）` 与终态全 `[x]` 并刷新切片 Issue 终态后关单（兼容既有合并断言，无权或离线时 Fail-Soft 不阻断收尾），经 `node scripts/dev/fixtures.mjs --domain criteria-projection` 验证通过。
- [x] C5: 将 `cmdContainsSubcommand` 下沉至 `kit/skills/lib/gate-receipt.mjs` 并在同模块实现 `verifyMergeGateRunsDerivedPipeline`、`computeMergeGateConfigHash` 与 `resolveMergeGateDeduction`，接入 `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` 与 `kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs`：仅当 `profile.mergeGate` 直接链式包含目标命令，或经静态验真确认调用本地 `deriveMergeGate` 编排脚本且无 `--only`/`--dry-run`/`--skip` 过滤参数（并将脚本哈希与 `evidenceEnv` 纳入 `gateConfigHash`）且派生步骤精确覆盖目标命令时，同干净 HEAD 的 `verify --mode gate` 免重跑已覆盖的 `smoke-verify` 且后续 `verify --mode full|smoke|gate` 自动抵扣免重复跑 `fixtures.mjs`；反面用例证实「仓库含 CI 流水线但 `merge-gate: npm run lint` 或带 `--only`/`--dry-run`」、脏工作区、HEAD 变化、配置/脚本/流水线哈希漂移、未覆盖命令、自定义 `--cmd` 或内环 `inner: true` 一律失效并强制实跑，且 `edit-gate` 与 `e2eObservation` 门禁零弱化，经 `node scripts/dev/fixtures.mjs --domain criteria-projection` 验证通过。
- [x] C6: 在 `scripts/dev/fixtures-criteria-projection.mjs` 落地全生命周期逐阶回读 E2E 门禁（`submit -> review(changes) -> rework -> submit -> review(pass) -> merge`，覆盖模拟远端与 `local-only` 降级），在每个阶段回读 Issue 正文、PR/MR 正文顶部 `## 变更摘要`、PR/MR 正文底部 `## 最新审查与实证状态` 与审查评论，断言四处状态文案、勾选框集合、归档路径与 `assertWellFormedMarkdownBody` 100% 一致，并覆盖 `1:N` 总控隔离与外部 PR 只读守卫反面用例，经 `node scripts/dev/fixtures.mjs --domain criteria-projection` 退出码 0。
- [x] C7: 全部新增与修改 `.mjs` 单文件严格 `<= 800` 行（其中 `pr-template-hydrate.mjs` 净增 `<= 10L`）、`SCC = 0`、零第三方依赖、零改动并行切片 E6 禁止文件（`scripts/dev/merge-gate.mjs`、`scripts/dev/fixtures.mjs`、`scripts/dev/fixtures-helpers.mjs`、`scripts/dev/verify-injections.mjs`、`.github/workflows/check.yml`）；在 `scripts/dev/injections-data-criteria-projection.mjs` 补齐 `I_CP_1`..`I_CP_6` 故障注入并同步校准 `scripts/dev/injections-data-collab-lifecycle.mjs`（`I_E3_5`）、E3 合入后的 `fixtures-collab-invariants.mjs` 及 `scripts/equip.mjs .`、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`，最终 `node scripts/dev/preflight.mjs`、`node scripts/equip.mjs . --check`、`node scripts/dev/fixtures.mjs --domain criteria-projection` 与 `node scripts/dev/verify-injections.mjs --only I_CP_1,I_CP_2,I_CP_3,I_CP_4,I_CP_5,I_CP_6 --jobs 4` 全部退出码 0。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 基于合入 E3 后的 `main` 同步工作树，先补写 `scripts/dev/fixtures-criteria-projection.mjs` 失败回归测试（覆盖评论自相矛盾、纯全局/混合阻塞、未审先全勾、审后漏刷与 `merge-gate` 重复跑/绕过） | `node scripts/dev/fixtures.mjs --domain criteria-projection` 必须红 | SPEC 获批且 E3 已合入 `main` |
| 2 | 在 `kit/skills/lib/collab-render.mjs` 落地 `parseStructuredCriterionIds`、`normalizeMustFixCriteria`、`projectCriteriaLifecycleState`（含全局/混合/越界/空条款与 `merged` 兼容格式）；在 `kit/skills/dev-review/scripts/review-locks.mjs` 一次入账 `criteria: string[]` | 单元测试 C1/C2 变绿 | 步骤 1 |
| 3 | 改造 `review-comment-render.mjs`（删正则消费同源投影）、`pr-template-hydrate.mjs`（仅加 `merged` 态与阶段投影接线，净增 `<= 10L`）、`plan-sync.mjs`（投影与最新审查行，保 `I_E1_1`） | 核对三文件行数均 `<= 796L` | 步骤 2 |
| 4 | 新建 `kit/skills/lib/collab-sync.mjs`（下沉 `collectMergedArchivedRenames`/`resolveMasterPrdForSubmit` 与落位 `patchPrSummaryCriteriaBlock`），将 `review-sync.mjs`（保 `prBodyRefresh`）、`flow-context.mjs`、`flow-lifecycle-hooks.mjs`、`flow-lifecycle.mjs`、`flow-merge.mjs`（保 `I_E1_4`）收敛至唯一入口 | C3/C4/C6 断言全绿且 `SCC = 0` | 步骤 3 |
| 5 | 在 `kit/skills/lib/gate-receipt.mjs` 下沉 `cmdContainsSubcommand` 并落地 `verifyMergeGateRunsDerivedPipeline`、`computeMergeGateConfigHash`、`resolveMergeGateDeduction`，在 `flow-lifecycle.mjs` / `flow-lifecycle-helpers.mjs` 接入与落账 | C5 正反双向断言全绿（含 `merge-gate: npm run lint` 防绕过） | 步骤 4 |
| 6 | 补齐 `scripts/dev/injections-data-criteria-projection.mjs`（`I_CP_1`..`I_CP_6`），同步校准 `injections-data-collab-lifecycle.mjs`（`I_E3_5`）与 `fixtures-collab-invariants.mjs`（L449-451/L495-498/L707-710），运行 `node scripts/equip.mjs .` 并同步 `docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html` | `preflight`、`equip --check`、`fixtures`、`verify-injections --only I_CP_1..I_CP_6` 全绿 | 步骤 5 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 单文件超 800 行红线 | `plan-sync.mjs`（786L）、`pr-template-hydrate.mjs`（786L）、`flow-lifecycle.mjs`（780L）、`flow-lifecycle-helpers.mjs`（781L）紧贴上限 | `patchPrSummaryCriteriaBlock` 直接落位 `collab-sync.mjs`（`pr-template-hydrate.mjs` 净增 `<= 10L`）；抵扣纯逻辑与 `cmdContainsSubcommand` 下沉 `gate-receipt.mjs`；删除四处重复刷新实现确保全部 `<= 800L` |
| 跨层环依赖（`SCC > 0`） | L3 `collab-sync.mjs` / `gate-receipt.mjs` 反向导入 L4 `flow-context.mjs` / `flow-lifecycle-helpers.mjs` | 将共用原语全部下沉至 L3（`collab-sync.mjs` / `gate-receipt.mjs`），L4 仅薄 re-export，严守四层单向 DAG |
| 既有故障注入锚点或合并断言失效 | 改动 `plan-sync.mjs` / `flow-lifecycle.mjs` / `flow-merge.mjs` / `pr-template-hydrate.mjs` / `review-sync.mjs` 或 `merged` 文案 | `merged` 态保持 `已验收合入 N/N（N/N 已完成：...）` 兼容 4 处既有断言；`syncCollaborationSurfaces` 尊重显式 `renamedPaths: []` 保 `I_E1_4`；保留 `I_E1_1`/`I_E1_5`/`I_E1_6` 原样并同步校准 `I_E3_5` 与 E3 夹具 `submit` 断言 |

## 协作与依赖

| 对象 | 需要什么 | 什么时候需要 | 找谁 |
| --- | --- | --- | --- |
| 前置切片 E3 | 合入 `main` 后作为本切片实施基线（提供 `baselineBody` 增量写回与 `fixtures-collab-invariants.mjs` 基线） | 实施启动前 | 调度者 |
| 并行切片 E6 | 文件边界零重叠，本切片严禁改动 `merge-gate.mjs` / `fixtures.mjs` / `fixtures-helpers.mjs` / `verify-injections.mjs` / `check.yml` | 全程 | 调度者 |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（已完成 Round 1 独立 Critique 全部 5 项 Must Fix 修订，待 Round 2 复核）
- **待拍板事项**：无
- **下一步第一件事**：完成 `doc-plan.mjs audit` 与 `critique-scope` 复核后移交 Round 2 独立 Critique。

## 澄清与补充记录

- 已确认（Round 1 独立内审修订）：已逐项吸收 MF-1（消除 2 处环依赖并保 `I_E1_4`）、MF-2（静态校验派生脚本与脚本哈希/`evidenceEnv` 堵死 `merge-gate` 绕过）、MF-3（`patchPrSummaryCriteriaBlock` 下沉 `collab-sync.mjs` 控 `pr-template-hydrate.mjs` 净增 `<= 10L`）、MF-4（纯全局/混合/越界/空条款与 `explicitCriteriaStatus` 边界严密化）、MF-5（C7 精确注入 ID、`merged` 兼容格式、E3 夹具/`I_E3_5` 同步清单与 `prBodyRefresh` 返回兼容）。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `PRD`/`SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：`node scripts/dev/merge-gate.mjs` 12/12 步全绿（含 `preflight.mjs` 43 项读数 0 失败、全量 `fixtures.mjs`含 `criteria-projection` 5/5 与 `collab-invariants` 6/6 与 `review-contracts` 9/9、`bench.mjs`、`e2e-zip-harness.mjs`、全量 `verify-injections.mjs --jobs 4` 含 `I_CP_1..I_CP_6` 与 `I_E1_1/4/5/6` 与 `I_E3_5`、`compose-agents --check`、`equip --check`、`sync-toc --check`、导出包校验、`review.mjs`、`govern-audit`）；`edit-gate.mjs --changed --json` 0 阻断；全 `.mjs <= 800L`、`SCC = 0`、零改动 E6 禁止文件。
- **文档同步检查**：已同步 `docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`（`verify-tools.mjs render`）与 `.agents/skills/**`（`equip.mjs .`）。
- **遗留问题**：无。
