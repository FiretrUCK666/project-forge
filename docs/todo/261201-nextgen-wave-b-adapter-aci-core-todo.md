---
kind: todo
title: Wave B 单源企业适配层、ACI/CommandSpec 底座与三生命周期异步认领
status: draft
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
branch: feat/nextgen-wave-b-adapter-aci-core
owner: planner-nextgen-e14
plan_mode: autonomous
approved: false
done_at: null
task_id: nextgen-wave-b-adapter-aci-core
planned_at: 040e4f8c0d34f6402e67ac709def42c773de1d91
related_prd: ../prd/261201-nextgen-control-plane-prd.md
related_spec: ../specs/261201-nextgen-wave-b-adapter-aci-core-spec.md
---

# Wave B 单源企业适配层、ACI/CommandSpec 底座与三生命周期异步认领

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / 基线 | `feat/nextgen-wave-b-adapter-aci-core` @ `040e4f8` |
| 任务编号 | `nextgen-wave-b-adapter-aci-core` |
| 负责人 / 审批 | planner-nextgen-e14 / `false` |
| 规划态 | `autonomous`（前置依赖：`nextgen-wave-a-stability-fixes` 合入后启动） |
| 关联 PRD / SPEC | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/specs/261201-nextgen-wave-b-adapter-aci-core-spec.md` |

- **断点恢复**：接手人先确认 Wave A 已合入主干，再核对 Frontmatter `status`/`branch`/`planned_at`。

## 任务范围与验证基准

- **影响路径**：`scripts/lib/protocol.mjs`、`kit/skills/lib/repo-adapter.mjs (new)`、`kit/skills/lib/cli-envelope.mjs (new)`、`kit/skills/lib/command-spec.mjs (new)`、`kit/skills/lib/ci-manifest-parser.mjs (new)`、`kit/skills/lib/state-paths.mjs (new)`、`kit/skills/lib/profile.mjs`、`kit/skills/lib/overlay.mjs`、`kit/skills/lib/session-orient.mjs`、`kit/skills/lib/handoff-package.mjs`、`kit/skills/lib/plan-next.mjs`、`kit/skills/lib/context-brief.mjs`、`kit/skills/lib/workflow-policy.mjs`、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/cli.mjs`、`kit/skills/lib/doc-facts.mjs`、`kit/skills/lib/doc-approval.mjs`、`kit/skills/lib/doc-slice-graph.mjs`、`kit/skills/lib/doc-verify.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/lib/plan-index.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/lib/ledger.mjs`、`kit/skills/lib/session-topics.mjs`、`kit/skills/lib/signals.mjs`、`kit/skills/lib/entropy-signals.mjs`、`kit/skills/lib/escalation.mjs`、`kit/skills/lib/platform.mjs`、`kit/skills/lib/task-backend.mjs`、`kit/skills/lib/task-backend-local.mjs`、`kit/skills/lib/critique-rounds.mjs`、`kit/skills/lib/critique-store.mjs`、`kit/skills/lib/plan-sync.mjs`、`kit/skills/lib/gate-truth.mjs`、`kit/skills/lib/profile-sniffer-ci.mjs`、`kit/skills/lib/static-gates.mjs`、`kit/skills/dev-plan/scripts/triage-rules.mjs`、`kit/skills/dev-plan/scripts/doc-audit.mjs`、`kit/skills/dev-plan/scripts/doc-plan.mjs`、`kit/skills/dev-plan/scripts/doc-plan-ops.mjs`、`kit/skills/dev-flow/scripts/flow.mjs`、`kit/skills/dev-flow/scripts/flow-next.mjs`、`kit/skills/dev-flow/scripts/flow-inspect.mjs`、`kit/skills/dev-flow/scripts/flow-batch.mjs`、`kit/skills/dev-flow/scripts/flow-start-helpers.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs`、`kit/skills/dev-flow/scripts/flow-issues.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs`、`kit/skills/dev-review/scripts/review-empirical.mjs`、`kit/skills/dev-review/scripts/review-locks.mjs`、`kit/skills/dev-govern/scripts/govern-docs.mjs`、`kit/skills/dev-govern/scripts/govern-state.mjs`、`kit/skills/dev-govern/scripts/govern-tests.mjs`、`kit/skills/templates/docs-prd.md`、`kit/skills/templates/docs-spec.md`、`kit/skills/templates/docs-todo.md`、`scripts/lib/agents-sections.mjs`、`scripts/lib/equip-bootstrap.mjs`、`scripts/lib/survey-reentry.mjs`、`scripts/lib/claims.mjs`、`scripts/lib/survey-docs.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/review.mjs`、`scripts/survey.mjs`、`scripts/compose-agents.mjs`、`scripts/handoff.mjs`、`scripts/dev/preflight.mjs`、`scripts/dev/exit-code-parity.mjs`、`scripts/dev/fixtures-plan-wave.mjs`、`scripts/dev/fixtures-wave-b-adapter-aci.mjs (new)`、`scripts/dev/fixtures.mjs`
- **复用既有模块**：`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/overlay.mjs`、`kit/skills/lib/path-intent.mjs`、`kit/skills/lib/doc-verify.mjs`、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/workflow-policy.mjs`
- **本期不做**：不压缩 `AGENTS.md` 正文篇幅（`5A`）；不改 Visual Studio/`flow ship`/`--use-current-workspace`/`pf-run.mjs guard`（Wave C）；不改默认 vendor 分发与删 `cli-parity.mjs`（Wave D）
- **门型与回滚路径**：`two-way`；出问题时 `git revert` 并重跑 `node scripts/equip.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [ ] C1: 排雷 `protocol.mjs:111`、单源企业适配层与 Schema 归一化达标（对应总控 PRD `C2`）：`scripts/lib/protocol.mjs:111` 仅匹配旧版清单文件绝不误杀 `.project-forge/adapter.json (new)`；`resolveRepoAdapter()` 支持全量字段（含 `authority.allowSingleSession: false` 锁 `baseRefOid`、`external:<PREFIX>` 零 API、`CODEOWNERS`、`scopes[]`、`observe|ratchet|strict`、`locale`）、入口双读旧 `AGENTS.md`（下游零 `if (legacy)` 且不压缩正文）、子目录单向收紧（越权报 `BLOCKED_ADAPTER_PRIVILEGE_RELAXATION`）、`overlay.mjs` 接入 `session-orient.mjs`、根治 `P1-2`/`P1-11`；`ledger.mjs` 补 `schemaVersion: 1` 且 4 处 `manifest.schemaVersion` 归一至唯一入口。
- [ ] C2: ACI 表面与 `CommandSpec` + 闭集 `emitBlock()` 底座落地（对应总控 PRD `C3`）：`cli-envelope.mjs (new)` 统一双胞胎输出、头置计数/ID、尾置 OS 转义唯一 `Next:`（等待/终态/`unverifiable` 禁发）、PowerShell 脱引号零回显诊断、`--input-file`/`--input -`、拒收无 5 示例名与排他原子写；`command-spec.mjs (new)` + `emitBlock()` 完成 `flow.mjs` 与 `review-pack.mjs` 迁移，全仓门禁硬禁新增未入册 `BLOCKED_*` 与新暗参数。
- [ ] C3: 交接器归一、Swarm 锚点、路径分流与 YAML/状态/围栏归一化落地（对应总控 PRD `C3`）：3->1 `session-orient.mjs` 输出 `<=5L` 无状态 `briefSnippet`、3 行 P2P `Handoff Card`、多切片 `flow next` 只吐锚点不灌源码、独立 clone 支持 `git-reconstructed` 水合，根治 `P1-6`/`P1-7`；路径驱动 `triage` 根治 `P1-8`；单源 `ci-manifest-parser.mjs (new)` 支持 reusable workflow 与 GitLab `include`/`extends`；`state-paths.mjs (new)` 2 域状态、单一 `defectKey`、零摩擦 `claimEpoch`（`orient` 永不拦旧 epoch）、`behind > 0` `BASE DRIFT` 与分支绑定 `session-topics.mjs` 1/8 `omittedItemIds`。
- [ ] C4: 三生命周期分离与多人跨时区异步认领闭环落地（对应总控 PRD `C3`）：Frontmatter 永不写 `plan-only` 或授权、`owner_account` 禁 CLI 传入并入 `doc-approval.mjs:87` `computeOwnerHeaderHash`、新模板停写 `plan_mode:`；账本 `deliveryKind` 与 `evaluateIssueCloseGuard` 首行短路确保单/多切片 Plan-Only 一律 `Part of #N` 绝不误关单；删伪 `tty`，`doc-plan approve` 缺凭证报 `BLOCKED_HUMAN_APPROVAL_REQUIRED`（exit 4 且禁发绕过 `Next:`）；`doc-slice-graph.mjs:107-114` `sliceKeyOf` 修正为 `task_id -> slug -> issue-N`、`readPlanDocsFromGitRef` 直读远端树、`refs/pf/claims/plan-*` 报 `BLOCKED_OPEN_PLAN_PR`、`afterOid` 精准分流竞态与 `WARN_GIT_CLAIM_REF_UNSUPPORTED`、Step 5 失败 CAS 精准回滚、`readAllLocalGitClaimLeasesFast` 保持 `flow next <= 300ms`、`planned_at = merge-base` 三档漂移（浅克隆降级 `WARN_PLAN_DRIFT_UNREACHABLE` 并复用 `doc-verify.mjs:89-93`）、修 `flow-merge-claim.mjs:468` 支持 `generic-git`/`contributor-fork`/`external:<PREFIX>`，同步更新 `fixtures-plan-wave.mjs` 两处夹具。
- [ ] C5: 全部触达生产文件严格 `<= 800` 行且 `SCC = 0`，运行 `node scripts/equip.mjs .` 后，`preflight.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`cli-parity.mjs`、`subcommand-parity.mjs`、`exit-code-parity.mjs`、`bench.mjs`、`equip.mjs . --check`、`compose-agents.mjs . --check`、`review.mjs .`、`govern-audit.mjs audit .` 与 `verify-injections.mjs --jobs 4` 全绿。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新增 `scripts/dev/fixtures-wave-b-adapter-aci.mjs (new)` 覆盖增补 ②–⑥ 与 Wave B 全量正反 Red 用例，并同步更新 `scripts/dev/fixtures-plan-wave.mjs:30,46,127-144,290-297` | `node scripts/dev/fixtures.mjs --fixture-files fixtures-wave-b-adapter-aci.mjs` 先红 | Wave A 已合入 |
| 2 | 收窄 `scripts/lib/protocol.mjs:111` `LEGACY_PATH_SPECS`，实现 `state-paths.mjs (new)`、`ci-manifest-parser.mjs (new)`、`repo-adapter.mjs (new)`、`command-spec.mjs (new)`、`cli-envelope.mjs (new)`，补 `ledger.mjs` `schemaVersion: 1` 与 4 处 manifest 单口归一化 | 适配层/Schema/排雷用例与 `exit-code-parity.mjs` 通过 | 步骤 1 |
| 3 | 迁移 `flow.mjs` + `review-pack.mjs` 至 `CommandSpec` + 闭集 `emitBlock()` 并在 `preflight.mjs`/`exit-code-parity.mjs` 立禁新增未入册码与暗参数门禁；接入适配层根治 `P1-2`/`P1-11`（绝不压缩 `AGENTS.md`） | `CommandSpec`、`P1-2`/`P1-11` 与双读用例转绿 | 步骤 2 |
| 4 | 收口 3->1 `session-orient.mjs`（含 `briefSnippet`/3 行 `Handoff Card`/独立 clone `git-reconstructed`/`overlay.mjs`/`P1-6`/`P1-7`）并升级路径优先 `triage`（`P1-8`） | `P1-6`/`P1-7`/`P1-8` 与 Swarm 锚点用例转绿 | 步骤 2 |
| 5 | 落地三生命周期分离与多人异步认领内核（`owner_account` 哈希、停写 `plan_mode:`、`evaluateIssueCloseGuard` 首行短路、删伪 `tty`、`sliceKeyOf`、`readPlanDocsFromGitRef`、`BLOCKED_OPEN_PLAN_PR`、`afterOid`、Step 5 CAS 回滚、`readAllLocalGitClaimLeasesFast <= 300ms`、`planned_at` 3 档漂移、`flow-merge-claim.mjs:468`）及 `defectKey`/`claimEpoch`/`BASE DRIFT`/`session-topics` 1/8 指针 | Wave B 全部正反用例转绿且全部贴顶文件 `< 795L` | 步骤 3, 4 |
| 6 | 执行 `node scripts/equip.mjs .` 同步 `.agents/skills/`，跑通全套仓库门禁（含按 Wave A 规则同 PR 注销被合源替代的旧逐字注入条目） | 全套门禁退出码均为 `0` | 步骤 5 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| `pr-template-hydrate.mjs`（780L）、`review.mjs`（790L）等贴顶文件突破 800 行 | 原地堆叠新函数 | 将 `evaluateIssueCloseGuard`、配置解析与信封排版分别抽入 `collab-render.mjs`/`repo-adapter.mjs (new)`/`cli-envelope.mjs (new)` |
| 历史单测未建 `.project-forge/adapter.json (new)` 或仍断言旧 `plan_mode:` | 双读漏键或漏更新既有夹具 | 全跑 `fixtures.mjs` 并按声明精确更新 `fixtures-plan-wave.mjs:30,46,127-144,290-297` |

## 断点与遗留决策

- **当前状态**：`草稿 (draft)`（等待独立 Critic 评审与 `approve`，并等待 Wave A 合入后开工）
- **待拍板事项**：无
- **下一步第一件事**：Wave A 合入主干后基于最新 `main` 启动 Wave B 实施工作树

## 澄清与补充记录

- （已整合红队定稿增补 ②–⑥ 与 `fixtures-plan-wave.mjs` 两处有意识夹具修订声明。）

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：待实现与验证阶段补齐
- **文档同步检查**：待归档前核对 `node scripts/equip.mjs . --check` 与 `docs/TDD.md`
- **遗留问题**：无
