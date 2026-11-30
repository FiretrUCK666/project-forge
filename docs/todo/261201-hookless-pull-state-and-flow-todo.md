---
kind: todo
title: 无Hook拉取式协作内核与状态机闭环对齐
status: draft
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
branch: feat/architectural-de-entropy
owner: planner-de-entropy-e13
plan_mode: autonomous
approved: false
done_at: null
task_id: hookless-pull-state-and-flow
planned_at: 115d6bf0e4f3d539f4b850ec9fd7b686ae826ea8
related_prd: ../prd/261201-architectural-de-entropy-prd.md
related_spec: ../specs/261201-hookless-pull-state-and-flow-spec.md
---

# 无Hook拉取式协作内核与状态机闭环对齐

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / 基线 | `feat/architectural-de-entropy` @ `115d6bf` |
| 任务编号 | `hookless-pull-state-and-flow` |
| 负责人 / 审批 | planner-de-entropy-e13 / `false` |
| 规划态 | `autonomous`（前置依赖 Slice 1 `de-entropy-core-primitives`） |
| 关联 PRD / SPEC | `docs/prd/261201-architectural-de-entropy-prd.md` / `docs/specs/261201-hookless-pull-state-and-flow-spec.md` |

- **断点恢复**：接手人先确认 Slice 1 已合入主干，再核对 Frontmatter `status`/`branch`/`planned_at`。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/session-orient.mjs`、`kit/skills/lib/handoff-package.mjs`、`kit/skills/lib/plan-next.mjs`、`kit/skills/lib/context-brief.mjs`、`kit/skills/dev-flow/scripts/flow.mjs`、`kit/skills/dev-flow/scripts/flow-context.mjs`、`kit/skills/dev-flow/scripts/flow-next.mjs`、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-verify-fastpath.mjs`、`kit/skills/dev-plan/scripts/doc-plan-ops.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs`、`kit/skills/dev-govern/scripts/govern-tests.mjs`、`scripts/review.mjs`
- **复用既有模块**：`kit/skills/lib/path-intent.mjs (new)`（Slice 1）、`kit/skills/lib/ledger.mjs`、`kit/skills/lib/workflow-policy-next.mjs`、`kit/skills/lib/critique-rounds.mjs`、`kit/skills/lib/gate-receipt.mjs`
- **本期不做**：不引入宿主私有 Hook；不删 `--handoff` 旧别名；不改跨层平台/visual 瘦身（Slice 4）
- **门型与回滚路径**：`two-way`；出问题时反向提交并重跑 `node scripts/equip.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [ ] C1: `node .agents/skills/dev-flow/scripts/flow.mjs orient --task <id> --role <impl|review|explore|plan> --json` 实时返回当前 `HEAD` SHA、变更范围、冻结 `C1..Cn`、角色边界红线、本仓真实 Dev Profile 命令与唯一闭环回执命令；主 Agent 仅传 1–3 行锚点即可无损续接，零陈旧 SHA 拷贝。
- [ ] C2: Deletion Test 达标：`kit/skills/lib/handoff-package.mjs`、`plan-next.mjs`、`session-orient.mjs`、`context-brief.mjs` 四文件总行数由 2,396 行净减 `>= 35%`（降至 `<= 1,550` 行），且 `--handoff` 旧别名及全量既有 fixture 全部兼容通过。
- [ ] C3: 自解释报错与旁路检测达标：`doc-plan audit`、`flow start`、`flow verify`、`edit-gate`、`review-pack` 高频阻断输出全部包含稳定错误码与最小可执行修复命令；sandbox 上下文下不再产出失配 `flow start --case 3` 建议；`flow status` 与 `scripts/review.mjs` 对未批准 SPEC、未勾选 Todo 或缺失审查回执的外环旁路合入痕迹给出显性告警。
- [ ] C4: 状态机与流转根治经正反用例验证：（a）`flow-merge-claim.mjs` 在 `local-ledger-only`/离线模式零远端 `git fetch/push` 调用，新 lease commit 具备人类可读首行 + 空行 + JSON 正文且无损解析旧单行 JSON；（b）`doc-plan.mjs init --kind all/pair/spec` 显式写入 `caseType: 4` 进账本；（c）外环纯文档改动可走 `outer-low-risk-doc` quick-verify 快路径（碰高风险文档或代码时严格回退全量验证）；（d）无 CI 仓 `govern-tests.mjs` 不把 `package.json test` 误标 `orphan-suite`。
- [ ] C5: 4 份受改 `kit/skills/*/SKILL.md` 均满足 `<= 180` 行且清晰写明锚点拉取、异步子代理等待与无 shell 只读边界；执行 `node scripts/equip.mjs .` 后，`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/subcommand-parity.mjs`、`node scripts/equip.mjs . --check` 与 `node scripts/review.mjs .` 全绿通过。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 在 `scripts/dev/fixtures.mjs` 补齐离线 claim、`caseType: 4`、外环纯文档快路径、无 CI `orphan-suite`、`flow.mjs orient` 与旁路检出 Red 用例 | `node scripts/dev/fixtures.mjs` 新用例先红 | Slice 1 合入 |
| 2 | 根治 `flow-merge-claim.mjs`、`doc-plan-ops.mjs`、`flow-lifecycle.mjs`、`flow-verify-fastpath.mjs`、`govern-tests.mjs` | 状态机与流转用例全绿 | 步骤 1 |
| 3 | 实现 `flow.mjs orient` 与 `session-orient.mjs` 统一投影器，完成四套简报模块瘦身（总计 `<= 1,550` 行）并保留 `--handoff` 兼容 | 行数统计达标且 `fixtures.mjs` 与 `subcommand-parity.mjs` 全绿 | 步骤 2 |
| 4 | 补齐 5 类高频门禁自解释修复提示、sandbox 上下文 `[NEXT STEP]` 去噪、`flow status`/`review.mjs` 旁路检测与 4 份 `SKILL.md` 精简更新 | `preflight.mjs` 与 `review.mjs .` 全绿 | 步骤 3 |
| 5 | 同步 `.agents/skills/` 并跑通全量门禁与故障注入 | `node scripts/equip.mjs .` 后跑 `preflight.mjs`、`fixtures.mjs`、`verify-injections.mjs --jobs 4` | 步骤 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 四套简报瘦身漏掉旧调用方消费的 JSON 字段 | 下游测试或工具读取旧字段名 | 瘦身前先逐一导出字段清单，保留薄兼容投影，跑全量 `fixtures.mjs` 与 `subcommand-parity.mjs` 兜底 |
| 外环纯文档快路径被滥用跳过高风险文档门禁 | 改动含 `AGENTS.md` 或 `SKILL.md` 却误走快路径 | 快路径硬校验 `every(isPureDocPath)` 且与 `high-risk` 路径交集为空，并写反面用例锁定 |

## 断点与遗留决策

- **当前状态**：`draft`（等待独立 Critic 内审、批准及前置切片 Slice 1 合入）
- **待拍板事项**：无
- **下一步第一件事**：Slice 1 合入且本 SPEC 获批后，先落地步骤 1 的 Red 复现用例

## 澄清与补充记录

- （本轮无额外澄清补充）

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：待实现阶段补齐
- **文档同步检查**：待实现阶段补齐
- **遗留问题**：待实现阶段补齐
