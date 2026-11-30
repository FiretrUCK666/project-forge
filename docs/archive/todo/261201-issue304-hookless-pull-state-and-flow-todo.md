---
kind: todo
title: 无Hook拉取式协作内核与状态机闭环对齐
status: done
created: 2026-12-01
updated: 2026-12-01
issue: 304
pr: null
branch: feat/hookless-pull-state-and-flow
owner: planner-de-entropy-e13
plan_mode: autonomous
approved: false
done_at: 2026-12-01
task_id: hookless-pull-state-and-flow
planned_at: 115d6bf0e4f3d539f4b850ec9fd7b686ae826ea8
related_prd: ../../prd/261201-architectural-de-entropy-prd.md
related_spec: ../specs/261201-issue304-hookless-pull-state-and-flow-spec.md
---

# 无Hook拉取式协作内核与状态机闭环对齐

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / 基线 | `feat/hookless-pull-state-and-flow` @ `115d6bf` |
| 任务编号 | `hookless-pull-state-and-flow` |
| 负责人 / 审批 | planner-de-entropy-e13 / `false` |
| 规划态 | `autonomous`（前置依赖 Slice 1 与 Slice 2，零文件交集） |
| 关联 PRD / SPEC | `docs/prd/261201-architectural-de-entropy-prd.md` / `docs/archive/specs/261201-issue304-hookless-pull-state-and-flow-spec.md` |

- **断点恢复**：接手人先确认 Slice 1 与 Slice 2 均已合入主干，再核对 Frontmatter `status`/`branch`/`planned_at`。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/session-orient.mjs`、`kit/skills/lib/handoff-package.mjs`、`kit/skills/lib/plan-next.mjs`、`kit/skills/lib/context-brief.mjs`、`kit/skills/lib/subcommand-meta.mjs`、`kit/skills/lib/workflow-policy.mjs`、`kit/skills/dev-flow/scripts/flow.mjs`、`kit/skills/dev-flow/scripts/flow-context.mjs`、`kit/skills/dev-flow/scripts/flow-next.mjs`、`kit/skills/dev-flow/scripts/flow-inspect.mjs`、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`kit/skills/dev-flow/scripts/flow-verify-fastpath.mjs`、`kit/skills/dev-plan/scripts/doc-plan-ops.mjs`、`kit/skills/dev-plan/scripts/doc-plan.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs`、`kit/skills/dev-review/scripts/review-gates.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/review.mjs`、`templates/agents-project.md`、`kit/skills/dev-explore/SKILL.md`、`kit/skills/dev-plan/SKILL.md`、`kit/skills/dev-edit/SKILL.md`、`kit/skills/dev-flow/SKILL.md`、`kit/skills/dev-verify-tools/SKILL.md`、`kit/skills/dev-review/SKILL.md`、`kit/skills/dev-govern/SKILL.md`、`kit/skills/dev-iterate/SKILL.md`
- **复用既有模块**：`kit/skills/lib/path-intent.mjs (new)`（Slice 1）、`kit/skills/lib/handoff-package.mjs`（`ROLE_BOUNDARY`）、`kit/skills/lib/ledger.mjs`、`kit/skills/lib/workflow-policy-next.mjs`、`kit/skills/lib/critique-rounds.mjs`、`kit/skills/lib/gate-receipt.mjs`
- **本期不做**：不触碰 Slice 2 文件（`govern-tests.mjs`、`edit-gate.mjs`、`doc-audit.mjs`）；不引入宿主私有 Hook；不删 `--handoff` 旧别名；不改跨层平台/visual 瘦身（Slice 4）
- **门型与回滚路径**：`two-way`；出问题时反向提交并重跑 `node scripts/compose-agents.mjs .` 与 `node scripts/equip.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [x] C1: `flow.mjs orient --task <id> --role <role> --json` 复用 `handoff-package.mjs:83-173` `ROLE_BOUNDARY`（规范值 `implementer`/`reviewer`/`critique`/`plan`/`explore` 及别名 `impl`/`review`/`planner`），在 `flow.mjs` 与 `subcommand-meta.mjs` 注册并通过 `cli-parity.mjs` 与 `subcommand-parity.mjs`；作为实时 Git + 存单 + `receipts` + 风险轴的**纯函数**，确定性返回当前步 `requiredSkills`（纯逻辑 Skill 名数组如 `["dev-edit", "dev-flow"]`，零绝对/宿主机路径硬编码）、`legalNextActions`、实时 `HEAD` 与唯一回执命令，未命中 `faultInjectionRequired`/`visualCheckRequired` 时不提前倾倒对应指引；`flow.mjs next` / `doc-plan.mjs next` 输出主 Agent 长上下文实时重锚（`guardrails` + 含逻辑 Skill 名的极短 `dispatchAnchor`）；在 `git reset`/amend/切档等非线性折返后重跑 `orient`/`next` 立即现算合法出口零锁死，且完整支持无 shell `explore` 模式。
- [x] C2: Deletion Test 达标：`handoff-package.mjs`（`<= 300L`）、`plan-next.mjs`（`<= 420L`）、`session-orient.mjs`（`<= 520L`）、`context-brief.mjs`（`<= 310L`）四文件总行数从 2,396 行净减 `>= 35%` 至 `<= 1,550` 行（每文件 `< 550L`），`flow-inspect.mjs` `< 745L`、`review-gates.mjs` `< 745L`、`doc-plan-ops.mjs`/`doc-plan.mjs`/`scripts/review.mjs` 均 `< 795L`，且 `--handoff` 与 `fixtures-ux-collab-deentropy.mjs`、`fixtures-collab-prose-unfurl.mjs`、`fixtures-w6c-context-brief.mjs` 全绿兼容。
- [x] C3: 统一确定性跑偏回弹契约覆盖 5 类典型跑偏（漏 `edit-gate`、缺真实 E2E/形式验证就 `submit`、未过 `check-empirical`/`check-fault` 看 diff、跨角色 `merge`、改码后 `HEAD` 漂移），每类阻断均返回非零退出码 + 1 行根因 + 1 行精确恢复命令 + 逻辑 Skill 名（`requiredSkill`，零硬编码路径）；sandbox 上下文抑制失配 `flow start --case 3`；`flow status` 与 `scripts/review.mjs`（经 `session-orient.mjs` + `scripts/lib/review-helpers.mjs`）对未批准 SPEC、未勾选 Todo 或缺失审查回执的外环旁路合入痕迹显性报红。
- [x] C4: 状态机与流转根治经正反用例验证：（a）`flow-merge-claim.mjs` 与 `flow-inspect.mjs:405` 在 `local-only`/`local-ledger-only`/`--offline` 零远端 `git fetch/push`，新 lease commit 为可读首行 + 空行 + JSON 正文且无损解析旧单行 JSON；（b）`doc-plan.mjs init --kind all/pair/spec` 显式写 `caseType: 4`；（c）外环纯文档改动经 `workflow-policy.mjs`/`flow-lifecycle-hooks.mjs`/`flow-verify-fastpath.mjs` 走 `outer-low-risk-doc` 快路径（必跑 `edit-gate --final`、落盘 `inner: false`，被 `submit`/`review-pack` 验真认可；碰高风险文档或代码立即回退全量验证）。
- [x] C5: 8 份 `kit/skills/*/SKILL.md`（全员 `<= 180L`）与 `templates/agents-project.md` 完成主 Agent 实时重锚、逻辑名双向 Skill 激活（原生优先 + 无原生工具回退 `.agents/skills/<name>/SKILL.md`）与零跨技能规则冲突对齐；执行 `node scripts/compose-agents.mjs .` 与 `node scripts/equip.mjs .` 后，`node scripts/dev/preflight.mjs`、`node scripts/dev/cli-parity.mjs`、`node scripts/dev/subcommand-parity.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/compose-agents.mjs . --check`、`node scripts/equip.mjs . --check`、`node scripts/review.mjs .` 与 `node scripts/dev/verify-injections.mjs --jobs 4` 全绿通过。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 在 `scripts/dev/fixtures.mjs` 补齐纯函数渐进披露、非线性折返（reset/amend/切档）、`requiredSkills`、5 类跑偏统一回弹、离线/`--offline` claim、`caseType: 4`、外环纯文档快路径与 `bypassAudit` Red 用例 | `node scripts/dev/fixtures.mjs` 新用例先红 | Slice 1, 2 合入 |
| 2 | 根治 `flow-merge-claim.mjs`、`flow-inspect.mjs:405`、`doc-plan-ops.mjs`、`workflow-policy.mjs`、`flow-lifecycle.mjs`、`flow-lifecycle-hooks.mjs`、`flow-verify-fastpath.mjs` | 状态机与外环纯文档快路径用例全绿 | 步骤 1 |
| 3 | 在 `subcommand-meta.mjs` 与 `flow.mjs` 注册 `orient` + `--role`，实现 `session-orient.mjs` 纯函数渐进投影器 + `formatDriftRecoveryError` + `bypassAudit`，按预算瘦身四套简报（总计 `<= 1,550L`） | `cli-parity.mjs`、`subcommand-parity.mjs` 与 3 份 collab/brief 夹具全绿 | 步骤 2 |
| 4 | 审校对齐 8 份 `kit/skills/*/SKILL.md` 与 `templates/agents-project.md` 双向 Skill 激活契约与零跨技能冲突，跑 `compose-agents.mjs .` 与 `equip.mjs .` | `preflight.mjs`、`compose-agents.mjs . --check`、`review.mjs .` 全绿 | 步骤 3 |
| 5 | 跑通全量门禁与故障注入 | `node scripts/dev/preflight.mjs`、`cli-parity.mjs`、`subcommand-parity.mjs`、`fixtures.mjs`、`verify-injections.mjs --jobs 4` 全绿 | 步骤 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 四套简报瘦身破坏 3 份既有 collab/brief 夹具 | 误删下游消费的 JSON 字段 | 瘦身前核对三份夹具的消费键清单，保留薄兼容字段投影并全量回归 |
| 8 份 `SKILL.md` 同步双向契约导致超 180 行或压单行超 600 字符 | 叠加说教未做提炼 | 每处用 1–2 行紧凑声明表述，并跑 `preflight.mjs` 校验行数与字节上限 |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`
- **待拍板事项**：无
- **下一步第一件事**：完成 `flow.mjs finalize`、`verify --mode gate` 与 `submit --agent impl-slice3-e13`，交独立盲审审查者接手

## 澄清与补充记录

- （本轮已同步 Critic R1 全部闭环修订及用户新增「双向 Skill 激活 + 8 技能零冲突 + 确定性跑偏回弹 + 纯函数状态驱动渐进披露/非线性折返零锁死」第一性原理，与关联 SPEC 严格对齐）

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：`cli-parity.mjs`、`subcommand-parity.mjs`、`edit-gate.mjs --changed --final --json`（0 blockers）、`fixtures.mjs --domain hookless-pull-flow`（5/5 PASS）与 `merge-gate.mjs`（12/12 PASS，含 `preflight`、`fixtures`、`verify-injections --jobs 4`、`review.mjs .`、`compose-agents --check`、`equip --check`）全绿通过。
- **文档同步检查**：已同步 `templates/agents-project.md`、`AGENTS.md`、`docs/TDD.md`、8 份 `kit/skills/*/SKILL.md` 及 `.agents/skills/`（via `compose-agents.mjs .` & `equip.mjs .`）；4 套简报瘦身至 1,393L（`handoff-package.mjs` 298L、`plan-next.mjs` 347L、`session-orient.mjs` 464L、`context-brief.mjs` 284L）。
- **遗留问题**：无（Slice 4 跨层瘦身与平台拆分按总控 PRD 规划留待后续切片）。
