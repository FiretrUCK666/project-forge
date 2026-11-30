---
kind: todo
title: 存量无损归属边界、自然节点衔接、并发锁与 Rust 体检硬化
status: done
created: 2026-11-30
updated: 2026-11-30
issue: 293
pr: null
branch: feat/ownership-continuity-concurrency-rust-hardening
owner: plan-slice-e11
plan_mode: autonomous
approved: false
done_at: 2026-11-30
task_id: ownership-continuity-concurrency-rust-hardening
planned_at: 92a5bc1aba4bd4ee1d6a4e6a5ce4f6338cb25ef6
related_prd: null
related_spec: ../specs/261130-issue293-ownership-continuity-concurrency-rust-hardening-spec.md
---

# 存量无损归属边界、自然节点衔接、并发锁与 Rust 体检硬化

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / 基线 | `feat/ownership-continuity-concurrency-rust-hardening` @ `92a5bc1` |
| 任务编号 | `ownership-continuity-concurrency-rust-hardening` |
| 负责人 / 审批 | plan-slice-e11 / `false` |
| 规划态 | `autonomous`（无单向门架构冲突或真业务歧义，推进至待内审） |
| 关联 Issue / PR / SPEC | #293 / 未关联 / `docs/archive/specs/261130-issue293-ownership-continuity-concurrency-rust-hardening-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与对应分支最新提交。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/tool-owned.mjs`、`scripts/lib/protocol.mjs`、`scripts/lib/compose-agents-helpers.mjs`、`scripts/compose-agents.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/review.mjs`、`kit/skills/dev-edit/scripts/edit-gate.mjs`、`references/docs-set.md`、`SKILL.md`、`kit/skills/dev-govern/SKILL.md`、`kit/skills/dev-govern/scripts/govern-docs.mjs`、`kit/skills/lib/workflow-helpers.mjs`、`kit/skills/dev-flow/scripts/flow-next.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-flow/scripts/flow-start-helpers.mjs`、`kit/skills/dev-flow/scripts/flow-inspect.mjs`、`kit/skills/dev-flow/scripts/flow-sandbox.mjs`、`kit/skills/lib/ledger.mjs`、`kit/skills/lib/exit-codes.mjs`、`kit/skills/dev-review/scripts/review-locks.mjs`、`kit/skills/dev-review/scripts/review-ledger.mjs`、`scripts/lib/survey-ecosystem.mjs`、`scripts/lib/render.mjs`、`kit/skills/lib/static-gates-lexer.mjs`、`kit/skills/lib/static-gates-comment-hygiene.mjs`、`kit/skills/lib/static-gates.mjs`、`kit/skills/dev-govern/scripts/govern-checks.mjs`、`kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs`、`kit/skills/dev-govern/scripts/govern-tests.mjs`、`kit/skills/lib/static-evidence-extractors.mjs`、`kit/skills/dev-flow/scripts/flow-verify-fastpath.mjs` (new)、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/lib/plan-sync.mjs`、`scripts/dev/fixtures-deentropy-visual-freshness.mjs`、`scripts/dev/fixtures-collab-invariants.mjs`、`scripts/dev/injections-data-w6b.mjs`、`scripts/dev/injections-data-flow-explore.mjs`、`scripts/dev/fixtures-ownership-concurrency-rust.mjs` (new)、`scripts/dev/injections-data-ownership-concurrency-rust.mjs` (new)、`.agents/skills/`（同步镜像）
- **复用既有模块**：`measureAgentsManagedBreakdown`、`readBlobBatch`、`resolveOversizedExemption`、`withFileLockSync`、`resolveFlowStateRoot`、`listTaskLedgers`、`updateTaskLedgerSync`、`projectConcurrencyRadar`、`readSignalsJsonl`、`indexPlanDocs`、`determineWorkflowPolicy`、`runLowRiskDocStaticCheck`、`buildLexedViews`、`summarizeReviewResults`
- **本期不做**：不新增独立治理状态机或持久化文件；不修改 `AGENTS_MAX_BYTES`/`AGENTS_MANAGED_MAX_BYTES` 阈值常量；不弱化 `SliceE2-C7` 任何 GPU 缩放断言；不按仓库名硬编码正则特判。
- **门型与回滚路径**：`one-way`（触及 `scripts/lib/`、`kit/`、`SKILL.md` 高风险路径）；合入前直接关闭 PR 删分支，合入后用 `git revert -m 1 <merge-commit>` 反向提交并重跑 `equip.mjs .` 与 `preflight.mjs`。
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

- [x] C1: 统一归属权边界与 `edit-gate` 只减不增棘轮：`measureAgentsManagedBreakdown` / `measureAgentsBytes` 准确拆分 `managedBytes`、`userFillBytes`、`unmanagedBytes`，且硬红线 `oversize` 唯一绑定 `managedOversize`（`managedBytes > 24576B`），绝不对任何用户/项目内容（`unmanagedBytes` 或 `userFillBytes`）在 `compose-agents.mjs` / `review.mjs` / `govern-docs.mjs` 硬阻断（`!managedOversize && totalOversize` 统一输出非阻断 `notice`/`info` 与受管/项目字节分布及宿主 32KB 截断风险，兼容 `--allow-custom-oversize`，`contractHealth` 同步更新新字段）；`kit/skills/dev-edit/scripts/edit-gate.mjs`（`<= 780L`）新增根 `AGENTS.md` 超 30KB 只减不增棘轮 `edit.agents-oversized-growth`（复用 `baseBlobMap`、`measureAgentsManagedBreakdown`、`resolveOversizedExemption`：已超 30KB 且接入后 `cur.customBytes > base.customBytes` 拦截，首次接入加受管块/`Dev Profile` 放行、首次接入净增 `unmanagedBytes` 拦截、不净增或登记 `oversized-allow: AGENTS.md` 放行）；`references/docs-set.md`、`SKILL.md`、`kit/skills/dev-govern/SKILL.md` 明确写入 `dev-govern` 严禁删减或概括有效业务条款（仅允许经人确认的无损外置指针）；由 `fixtures-ownership-concurrency-rust.mjs` 正反用例与 `I1321`、`I1330` 实证。
- [x] C2: S4 交棒清单：`review.mjs`（文本与 `--json`）输出具体且说人话的 `handoffBrief`（含 `agentsBudget`、`addedOrManaged`、`preservedOrDeferred`、`existingConflicts`、`howToStart`），精确区分 `AGENTS.md` 受管字节与原手写字节及无损保留状态、具名列出仓库中具体既有文档/规范的现状或冲突（并存 AI 约定、契约命令脱节、取舍矛盾、文档漂移、待定项）以及下一步自然使用建议；`scripts/review.mjs <= 800L` 且 `SKILL.md <= 200L` & `<= 16KB`；由 `fixtures-ownership-concurrency-rust.mjs` 正反实测（含超长手写 `AGENTS.md` + 并存 `CLAUDE.md` + 干净仓反例）与 `I1322` 实证。
- [x] C3: 自然里程碑无感衔接 `dev-govern`：`detectMilestoneGovernOpportunity` 复用既有 `warnings` 通道，仅在 `flow next` 的 `phase === 'idle'` 与 `flow merge` 刚合完单且命中客观信号（`signals.jsonl` 同指纹复发 `>= 2`、活跃文档图谱断链/漂移、存量超 30KB `AGENTS.md` 或并存 AI 约定文件）时输出 `WARN_GOVERN_OPPORTUNITY`；反例：活跃开发态（`implementing`/`needs-verify` 等）绝不输出，零信号干净仓在 `idle` 与 `merge` 均不输出；由 `fixtures-ownership-concurrency-rust.mjs` 正反实测与 `I1323` 实证。
- [x] C4: 并发开工仓级原子锁：`admitStartTaskLocked` 复用 `withFileLockSync` 使用运行态仓级锁 `start-admission.lock`（位于 `{flowStateRoot}/locks/` 下）接入 `flow-inspect.mjs`（迁出输出收口至 `flow-start-helpers.mjs` 后 `<= 765L`，并同步迁移 `scripts/dev/injections-data-flow-explore.mjs` `I240`/`I241` 且保持 `flow-inspect.mjs` 的 `I242`/`I243` 字面量不变）与 `flow-sandbox.mjs`；`ledger.mjs` `classifyTaskLiveness` 将短时 `starting` 占位态（`< 60s`）判为 `active` 防穿透并发锁，锁内保留 `stateWorktrees` 检查（覆盖 `--branch main`），`exit-codes.mjs` `FACT_CODES` 登记 `BLOCKED_BRANCH_IN_USE`；双独立子进程并发执行 `flow start --sandbox`（或 `flow start`）时，同写域双任务后进者 100% 看到 `concurrencyRadar` 重叠告警，同分支双任务恰好 1 成功 1 阻断 `BLOCKED_BRANCH_IN_USE` 且无残留脏账本；由 `fixtures-ownership-concurrency-rust.mjs`、`exit-code-parity.mjs` 与 `I1324`、`I240..I243` 实证。
- [x] C5: 审查 Round 1 同 HEAD 防重：删除 `review-locks.mjs` 的 `round >= 2` 特判后，`review-ledger.mjs` 保持纯内存 `consumeReviewToken` 在前（100% 守住 `fixtures-review-token.mjs:146-159`）、`checkSameHeadRereview`（传入 `prevRounds`）在 `updateTaskLedger` 落盘与发远端评论之前硬拦任意轮次（含 Round 1）相同 `(round, headSha)` 重复 `record`，返回 `BLOCKED_SAME_HEAD_REREVIEW`（退出码 `3`），不持久化消耗新令牌、不覆写 `rounds` 且不发第二条评论；反例：新 commit 推进 Round 2 正常通过；由 `fixtures-ownership-concurrency-rust.mjs`、`fixtures-review-token.mjs`、`exit-code-parity.mjs` 与 `I1325` 实证。
- [x] C6: Cargo/Monorepo 勘察收敛：60 个 member crates 的 Cargo workspace 夹具运行 `survey.mjs --markdown` 报告体积严格 `< 12KB` 且 `facts.workspace.packages` 完整保留；反例：异构无根清单双目录仓（`frontend/` + `backend/`）与 Rust workspace 下异构 `web/` 子包命令仍完整保留；`render.mjs` 超 8 桶生态命令自动折叠；由 `fixtures-ownership-concurrency-rust.mjs` 与 `I1326` 实证。
- [x] C7: Rust 体检 4 类误报 + std `RUST_NOISE_TRAITS` + `buildMockHelperLineMask` 根治：`_tests.rs` 免 `god-file` 与生产卫生误报；`static-gates-lexer.mjs` `countEffectiveSourceLines` 被 `static-gates-comment-hygiene.mjs`（`scanStructuralHygiene` 基于 `effectiveFullText`）与 `govern-checks.mjs` 单源复用，`.rs` 文件总行 > 800 但剥离末尾 `#[cfg(test)]` 块后 `<= 800` 不报 `god-file`（生产代码本身 > 800 仍报）；`evaluateArchRules` 默认跳过 `examples/`（显式规则仍拦）；`TEST_CASE_RE` 识别 `#[tokio::test]`/`#[gpui::test]` 不误匹配 `#[cfg(test)]`；`detectCommentedDeadCodeBlocks` 跳过 `//!`/`///` 文档注释（普通 `//` 死代码块仍拦）；`govern-tests` 放行 `cargo test -p <crate>`/`--package`；`RUST_NOISE_TRAITS` 过滤 20 个新增 std trait（领域 trait 仍保留）；`buildMockHelperLineMask` 对单行无花括号箭头函数绝不多标紧随的下一行生产代码；由 `fixtures-ownership-concurrency-rust.mjs` 与 `I1327`、`I1328` 实证。
- [x] C8: 纯文档沙箱 `verify --inner` 分流 + `[Plan Sync]` 清理：`flow-lifecycle.mjs` 提取 `flow-verify-fastpath.mjs` 后严格 `<= 740L`；纯文档沙箱 `flow verify --inner` 命中 `policy.riskTier === 'low'` 时无论仓库是否存在 CI workflow 均无条件执行 `runLowRiskDocStaticCheck`（不硬跑 `quick-test`），且沙箱态 `nextSteps` 指向 `flow.mjs promote` 而非 `flow.mjs submit`，含代码改动时仍执行 `quick-test`；`plan-sync.mjs` 生成评论标题不含 `[Plan Sync]` 且保留 `<!-- pf:plan-sync` 锚点；由 `fixtures-ownership-concurrency-rust.mjs` 与 `I1329` 实证。
- [x] C9: `SliceE2-C7` macOS CDP 确定性修复与全仓门禁闭环：`SliceE2-C7` 经确定性加载等待 + `Page.bringToFront` + 聚焦 + 双 rAF 帧确认稳定通过全部 GPU 缩放断言（零弱化）；`equip.mjs . --check`、`compose-agents.mjs . --check`、`preflight.mjs`、`exit-code-parity.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`review.mjs .`、`govern-audit.mjs audit .` 与 `verify-injections.mjs --only I1321..I1330,I240,I241,I242,I243,I440,I1301` 全部全绿（含 `edit.agents-oversized-growth` 正反实测与故障注入 `I1330`），全部改动 `.mjs <= 800L` 且 `SCC = 0`。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 实现 C1 统一归属权口径（`tool-owned.mjs`、`protocol.mjs`、`compose-agents-helpers.mjs`、`compose-agents.mjs`、`review.mjs`、`govern-docs.mjs`）、`edit-gate.mjs` `edit.agents-oversized-growth` 棘轮（`<= 780L`）及文档同步（`references/docs-set.md`、`SKILL.md`、`kit/skills/dev-govern/SKILL.md` 明确 `dev-govern` 无损外置红线） | `node scripts/dev/fixtures.mjs --domain brownfield-onboarding --domain brownfield-coexistence --domain flow-parallel --domain edit-pyramid` 绿 | 无 |
| 2 | 实现 C2 S4 `handoffBrief`（`review-helpers.mjs`、`review.mjs`）与 C3 自然节点 `detectMilestoneGovernOpportunity`（`workflow-helpers.mjs`、`flow-next.mjs`、`flow-merge.mjs`） | `node scripts/review.mjs . --json` 含 `handoffBrief`，`flow next`/`flow merge` 单测绿 | 步骤 1 |
| 3 | 实现 C4 仓级准入锁 `admitStartTaskLocked` + 迁出 `flow-inspect.mjs` 输出收口（`flow-start-helpers.mjs`、`flow-inspect.mjs`、`flow-sandbox.mjs`、`ledger.mjs` 短时 `starting` 活性、`exit-codes.mjs` 登记 `BLOCKED_BRANCH_IN_USE`，同步迁移 `injections-data-flow-explore.mjs` `I240`/`I241` 并守住 `I242`/`I243`）与 C5 任意轮次同 HEAD 防重（`review-locks.mjs`、`review-ledger.mjs` 保持 `consumeReviewToken` 在前） | 双进程并发开工与 Round 1 同 HEAD 重入测试绿、`fixtures-review-token` 绿、`node scripts/dev/exit-code-parity.mjs` 绿 | 步骤 2 |
| 4 | 实现 C6 Cargo/Monorepo 报告收敛（`survey-ecosystem.mjs`、`render.mjs`）与 C7 Rust 4 类误报 + `RUST_NOISE_TRAITS`（精确 20 个含 `SubAssign`）+ `buildMockHelperLineMask` 修复（同步 `injections-data-w6b.mjs`） | 60 crate workspace 报告 `< 12KB` 且 Rust 体检正反断言全绿 | 步骤 3 |
| 5 | 实现 C8 `flow-verify-fastpath.mjs` 提取 + 纯文档沙箱 `verify --inner` 分流（`flow-lifecycle.mjs <= 740L`）+ 清理 `plan-sync.mjs` `[Plan Sync]`（同步 `fixtures-collab-invariants.mjs`）与 C9 `SliceE2-C7` CDP 确定性修复 | `fixtures-deentropy-visual-freshness`、`fixtures-collab-invariants` 与 `flow-lifecycle.mjs` 行数检查全绿 | 步骤 4 |
| 6 | 补齐 `fixtures-ownership-concurrency-rust.mjs`、`injections-data-ownership-concurrency-rust.mjs`（`I1321..I1330`），运行 `node scripts/equip.mjs .` 同步 `.agents/skills/` 并跑全量门禁与故障注入复验 | `preflight.mjs`、`fixtures.mjs`、`verify-injections.mjs --only I1321..I1330,I240,I241,I242,I243,I440,I1301`、`equip.mjs . --check`、`compose-agents.mjs . --check`、`review.mjs .`、`govern-audit.mjs audit .` 全绿 | 步骤 5 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 紧文件超 800 行红线 | `flow-inspect.mjs`（798L）、`flow-lifecycle.mjs`（796L）、`static-gates-comment-hygiene.mjs`（785L）、`govern-checks.mjs`（775L）、`scripts/review.mjs`（774L）、`edit-gate.mjs`（746L）直接堆代码 | 新逻辑落入充裕模块（`flow-start-helpers.mjs`、`flow-verify-fastpath.mjs`、`review-helpers.mjs`、`workflow-helpers.mjs`、`static-gates-lexer.mjs`），`edit-gate.mjs` 仅增约 22L 复用 `baseBlobMap` 与 `resolveOversizedExemption`，改完核查全部改动 `.mjs <= 800L` |
| 既有故障注入 `from` 匹配串漂移 | 修改 `TEST_CASE_RE` 或 `measureAgentsBytes` 行字面量 | 保持 `const managedOversize = managedBytes > _AGENTS_MANAGED_MAX_BYTES` 不变，同步更新 `injections-data-w6b.mjs` `I440` 与 `injections-data-flow-explore.mjs` `I240`/`I241`，并跑 `verify-injections.mjs` 验证 |
| `admitStartTaskLocked` 占位后 `git worktree add` 失败残留脏账本 | 磁盘空间不足或非法分支名导致 `worktree add` 抛错 | 在 `catch` 路径原子清理刚写入的占位账本并释放锁，确保零孤儿任务 |
| 首次接入误触 `edit.agents-oversized-growth` | 存量仓首次运行 `compose-agents --upgrade` 写入受管区与 `Dev Profile` 使总长超 30KB | 基线无受管标记（`base.managedBytes === 0`）时仅在 `cur.unmanagedBytes > base.unmanagedBytes` 拦截，绝不拦初次写入的受管块或 `userFillBytes` 填充区，并写正反双测验证 |

## 回滚预案

- **出问题时的第一步**：运行 `node scripts/dev/preflight.mjs` 与 `node scripts/dev/fixtures.mjs --domain ownership-concurrency-rust` 定位回归范围。
- **回滚用什么**：未合入前直接关闭 PR 并删除分支 `feat/ownership-continuity-concurrency-rust-hardening`；已合入主干后执行 `git revert -m 1 <merge-commit>` 并运行 `node scripts/equip.mjs .` 恢复 `.agents/skills/` 镜像。
- **回滚之后要做什么**：运行 `node scripts/dev/preflight.mjs`、`node scripts/equip.mjs . --check`、`node scripts/compose-agents.mjs . --check` 与 `node scripts/review.mjs .` 确认全绿恢复。

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（SPEC 与 Todo 起草完成，待 `doc-plan.mjs audit` 自检与独立 Critic 内审）
- **待拍板事项**：无
- **下一步第一件事**：完成 `doc-plan.mjs audit` 校验与 Living Visual Brief 刷新后，交由独立 Critic 执行 Plan Critique 并 `approve` 转入实施。

## 澄清与补充记录

- 已同步吸收 Round 1 Critique（`crit-slice-e11-r1`）4 项 BLOCKER（B1–B4）与 Round 2 Critique（`crit-slice-e11-r2`）`C4-BLOCKER-R2`（`injections-data-flow-explore.mjs` `I240..I243` 迁移与保护）及 C7 `SubAssign` 数量对齐，SPEC 与 Todo 冻结标准 `C1..C9` 逐字对齐。
- 已确认：按用户拍板对 C1 与 C9 做统一归属权口径微调——去掉 `newRepoOversize` 硬阻断，在 `edit-gate.mjs` 新增只减不增棘轮 `edit.agents-oversized-growth`（含注入 `I1330`），并明确 `dev-govern` 严禁删减/概括有效业务条款（仅允许经人确认的无损外置指针）；C2..C8 原样保留。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `PRD`/`SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：
  - `node scripts/dev/preflight.mjs`：通过（236 个产品脚本 SCC=0、`<= 800L`、`SKILL.md` 102L / 15068B、121 个阻断码退出码对拍一致）；
  - `node scripts/dev/exit-code-parity.mjs`、`node scripts/dev/gap-coverage.mjs`、`node scripts/equip.mjs . --check`、`node scripts/compose-agents.mjs . --check`、`node scripts/review.mjs .`、`node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .`：全部通过；
  - `node scripts/dev/fixtures.mjs`：827 项通过 / 0 项失败（含 `ownership-concurrency-rust` 8/8 与 `SliceE2-C7` CDP 真浏览器实证）；
  - `node scripts/dev/verify-injections.mjs --only I24,I240,I241,I242,I243,I440,I1321..I1330 --jobs 4`：16/16 全数捕获（含 `I1301` 共 17/17）；
  - `node .agents/skills/dev-edit/scripts/edit-gate.mjs --changed --final --json`：0 blockers（`edit-gate.mjs` 751L、`flow-inspect.mjs` 759L、`flow-lifecycle.mjs` 735L）。
- **文档同步检查**：已同步 `references/docs-set.md`、`SKILL.md`、`kit/skills/dev-govern/SKILL.md` 与 `.agents/skills/` 镜像。
- **遗留问题**：无。
