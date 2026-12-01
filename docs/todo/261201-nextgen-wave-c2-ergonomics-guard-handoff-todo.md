---
kind: todo
title: Wave C2 薄路由 Guard、自包含快照、强模型直通与 Plan-Only 统一前门
status: draft
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
branch: feat/nextgen-wave-c2-ergonomics-guard-handoff
owner: planner-nextgen-e14
plan_mode: autonomous
approved: false
done_at: null
task_id: nextgen-wave-c2-ergonomics-guard-handoff
planned_at: 040e4f8c0d34f6402e67ac709def42c773de1d91
related_prd: ../prd/261201-nextgen-control-plane-prd.md
related_spec: ../specs/261201-nextgen-wave-c2-ergonomics-guard-handoff-spec.md
---

# Wave C2 薄路由 Guard、自包含快照、强模型直通与 Plan-Only 统一前门

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / 基线 | `feat/nextgen-wave-c2-ergonomics-guard-handoff` @ `040e4f8` |
| 任务编号 | `nextgen-wave-c2-ergonomics-guard-handoff` |
| 负责人 / 审批 | planner-nextgen-e14 / `false` |
| 规划态 | `autonomous`（前置依赖：Wave A、Wave B、Wave C1 合入后启动） |
| 关联 PRD / SPEC | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/specs/261201-nextgen-wave-c2-ergonomics-guard-handoff-spec.md` |

- **断点恢复**：接手人先确认 Wave A、Wave B 与 Wave C1 均已合入主干，再核对 Frontmatter `status`/`branch`/`planned_at`。

## 任务范围与验证基准

- **影响路径**：`templates/pf-run.mjs (new)`、`templates/githooks-pre-commit.sh (new)`、`kit/skills/lib/guard-check.mjs (new)`、`kit/skills/lib/snapshot-zip.mjs (new)`、`kit/skills/dev-flow/scripts/flow-ship.mjs (new)`、`kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs (new)`、`kit/skills/lib/review-stagnation.mjs (new)`、`scripts/lib/equip-bootstrap.mjs`、`scripts/equip.mjs`、`scripts/lib/survey-docs.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/lib/artifact-executors.mjs`、`scripts/backup.mjs`、`scripts/zip.mjs`、`kit/skills/dev-flow/scripts/flow.mjs`、`flow-start-helpers.mjs`、`flow-lifecycle.mjs`、`flow-lifecycle-helpers.mjs`、`flow-merge-claim.mjs`、`kit/skills/lib/worktree-dep-pool.mjs`、`kit/skills/lib/concurrency-radar.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/lib/pending-decisions.mjs`、`kit/skills/lib/critique-rounds.mjs`、`kit/skills/lib/workflow-policy.mjs`、`kit/skills/dev-edit/scripts/edit-gate.mjs`、`edit-gate-scope.mjs`、`kit/skills/dev-govern/scripts/govern-checks.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs`、`review-gates.mjs`、`review-empirical.mjs`、`review-empirical-state.mjs`、`review-locks.mjs`、`SKILL.md`、`templates/agents-project.md`、`scripts/dev/fixtures-wave-c2-ergonomics.mjs (new)`、`scripts/dev/fixtures.mjs`
- **复用既有模块**：`kit/skills/lib/repo-adapter.mjs (new)`（Wave B 新增）、`kit/skills/lib/cli-envelope.mjs (new)`（Wave B 新增）、`kit/skills/lib/command-spec.mjs (new)`（Wave B 新增）、`kit/skills/lib/concurrency-radar.mjs`、`kit/skills/lib/worktree-dep-pool.mjs`
- **本期不做**：不切换外部目标仓默认 `thin-runtime` 与 3 级外部运行时（Wave D）；不删 `cli-parity.mjs`/`subcommand-parity.mjs`（Wave D）
- **门型与回滚路径**：`two-way`；出问题时 `git revert` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [ ] C1: 薄路由 `pf-run.mjs`、零宿主 `guard` 与精确 `.githooks/pre-commit` 落地（对应总控 PRD `C5`）：`templates/pf-run.mjs (new)` 支持 `guard` 与 `vendored` 转发；`guard-check.mjs (new)` 对 `pre-write|pre-commit|pre-push|stop-check` 统一返 POSIX `0/2` + 通用 JSON（零多宿主方言表）；`scripts/lib/equip-bootstrap.mjs:578` `installGitHooks` 与 `scripts/equip.mjs` 安全装配 `.githooks/pre-commit`（明文放行 unborn HEAD/merge/rebase/Case 1 纯文档/`docs.releaseNotes`/`PF_ALLOW_DIRECT_COMMIT=1`/`pre-commit.local`，遇 `.husky` 严格 `preserve`），同步 `survey-docs`/`review-helpers`/`artifact-executors`。
- [ ] C2: 自包含快照、强模型直通、弱模型自救与双态领养落地（对应总控 PRD `C5`）：`kit/skills/lib/snapshot-zip.mjs (new)` 由 `flow-adopt-dirty.mjs (new)` 与 `scripts/backup.mjs` 单向共用（100% 通过 `preflight-suite.mjs:575-576` 自包含校验）；`flow start --adopt-dirty` 经快照与逐文件 SHA-256 核验无损迁入后复位主仓（哈希不匹配绝不复位）；`flow ship` 先 `edit-gate --final` -> 先 `verify` -> 幂等归档/原子 commit -> 同树 6 维干净回执 -> 幂等 `submit`；`flow start --with-orient` 一次返回定向信封；`flow start --use-current-workspace` 精准区分 `host-worktree` 与 `isolated-clone`；单人无冲突低风险 Case 1–2 分支直通（往返 `<= 3` 步）且 `worktree-dep-pool.mjs` 透传 `scopes[].worktreeEnv`。
- [ ] C3: 原生委托、显式 `surfaces`、条件双镜头盲审与精细停滞熔断落地（对应总控 PRD `C5`）：`edit-gate`/`govern-checks` 优先委托 `nativeCheckers` 并统一三处 `max-file-lines`（含 Rust 扣除与 `none`）；`unit` 为一级表面，`ui`/`http`/`cli`/`data` 由 `adapter.json` 显式声明并支持附环境探针的 `--surface-blocked-reason`；同一次盲审条件展开镜头 A / 镜头 B，同 `HEAD` 免多余 `mechanicalPackSeen` 往返，`one-way` 收归单源；精细指纹 `(gateId | primaryFile | normalizedErrorSig)` 2 轮无收敛熔断（错误数下降不误熔断），`--reset-stagnation --hypothesis` 限 1 次，3 轮转 `waiting_human`（exit 4）；`SKILL.md` 与 `templates/agents-project.md` 写明权威层级。
- [ ] C4: `flow start --delivery plan-only`、统一认领前门、PR 授权审计块与决策表 `kind` 列落地（对应总控 PRD `C5`）：`flow start --delivery plan-only` 对 `git diff base..HEAD` 100% 变更文件强检受管目录净度与逐份 `audit + approved + Critique SHA`（消除 `planning: true` 死锁）；`flow start --issue N [--slice <key>] --with-orient` 成为跨人异步认领唯一前门（`flow claim --issue` 降为极薄别名）；前置授权直通 PR 顶部注入不可抑制授权审计块；结构化决策表含 `kind: business | technical` 列且 Critic 反核原 Issue 与 `preInit.openQuestions`。
- [ ] C5: 全部触达生产文件严格 `<= 800` 行且 `SCC = 0`，运行 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .` 后，全套仓库门禁（`preflight`/`gap-coverage`/`fixtures`/`cli-parity`/`subcommand-parity`/`exit-code-parity`/`bench`/`equip --check`/`compose-agents --check`/`review`/`govern-audit`/`verify-injections --jobs 4`）全绿。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新增 `scripts/dev/fixtures-wave-c2-ergonomics.mjs (new)` 覆盖薄路由 `pf-run.mjs`+`guard`+`.githooks/pre-commit`、`snapshot-zip`+`--adopt-dirty`、`flow ship`、`--use-current-workspace`、低风险直通、`--delivery plan-only`、统一前门、PR 授权审计块、决策表 `kind` 列、原生委托、双镜头与精细停滞熔断 Red 用例 | `node scripts/dev/fixtures.mjs --fixture-files fixtures-wave-c2-ergonomics.mjs` 先红 | Wave A, B, C1 已合入 |
| 2 | 下沉 `kit/skills/lib/snapshot-zip.mjs (new)` 并重构 `scripts/backup.mjs`/`scripts/zip.mjs` 单向复用；落盘 `guard-check.mjs (new)`、`templates/pf-run.mjs (new)`、`templates/githooks-pre-commit.sh (new)` 并接入 `scripts/lib/equip-bootstrap.mjs:578` `installGitHooks`、`scripts/equip.mjs`、`survey-docs`/`review-helpers`/`artifact-executors` | `guard`、`pre-commit` 与 `preflight-suite.mjs:575-576` 自包含校验全绿 | 步骤 1 |
| 3 | 实现 `flow-ship.mjs (new)`、`flow-adopt-dirty.mjs (new)`、`--with-orient`、`--use-current-workspace`、低风险分支直通、`worktreeEnv`、`--delivery plan-only` 与统一前门 `flow start --issue N --with-orient`（`flow claim --issue` 薄别名） | 直通、自救、双态领养与 Plan-Only 用例转绿 | 步骤 2 |
| 4 | 实现 `review-stagnation.mjs (new)`、原生委托、统一 `max-file-lines`、显式 `surfaces`、条件双镜头、去二次 `mechanicalPackSeen`、`one-way` 单源、PR 授权审计块、决策表 `kind` 列 + Critic 反核及权威层级 | 原生委托、双镜头、停滞熔断与决策表用例转绿 | 步骤 2 |
| 5 | 确保所有新增命令均注册入 `CommandSpec`，运行 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`，跑通全套仓库门禁（`preflight`/`gap-coverage`/`fixtures`/`cli-parity`/`subcommand-parity`/`exit-code-parity`/`bench`/`equip --check`/`compose-agents --check`/`review`/`govern-audit`/`verify-injections --jobs 4`） | 全套门禁退出码均为 `0` | 步骤 3, 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| `flow-adopt-dirty.mjs (new)` 违反 `kit/skills/` 自包含红线 | 误从 `scripts/backup.mjs` 反向导入 | 快照原语下沉 `kit/skills/lib/snapshot-zip.mjs (new)`，由 `preflight-suite.mjs:575-576` 机测守死 |
| `.githooks/pre-commit` 覆盖既有 `.husky`/`lefthook` 或误拦正常合并/发版提交 | `installGitHooks` 冲突探测漏判 | 复用 `equip-bootstrap.mjs:578` 既有 `detectGitHooksState`，遇冲突严格 `preserve` 并配齐正反放行夹具 |

## 断点与遗留决策

- **当前状态**：`草稿 (draft)`（由原 Wave C 拆分独立，待 Critic R2 评审与 `approve`）
- **待拍板事项**：无
- **下一步第一件事**：Wave C1 合入主干后基于最新 `main` 启动 Wave C2 实施工作树

## 澄清与补充记录

- （按 Critic R1 拆分自原合并版 Wave C，前移 `templates/pf-run.mjs (new)`、修正钩子安装器为 `equip-bootstrap.mjs:578`、下沉 `snapshot-zip.mjs (new)`。）

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：待实现与验证阶段补齐
- **文档同步检查**：待归档前核对 `node scripts/equip.mjs . --check`、`compose-agents.mjs . --check` 与 `docs/TDD.md`
- **遗留问题**：无
