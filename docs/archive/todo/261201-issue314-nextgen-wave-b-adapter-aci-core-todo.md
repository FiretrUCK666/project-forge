---
kind: todo
title: Wave B 单源企业适配层、ACI/CommandSpec 底座与三生命周期异步认领
status: done
created: 2026-12-01
updated: 2026-12-02
issue: 314
pr: null
branch: feat/nextgen-wave-b-adapter-aci-core
owner: planner-nextgen-e14
approved: false
done_at: 2026-12-02
task_id: nextgen-wave-b-adapter-aci-core
planned_at: 040e4f8c0d34f6402e67ac709def42c773de1d91
related_prd: ../../prd/261201-nextgen-control-plane-prd.md
related_spec: ../specs/261201-issue314-nextgen-wave-b-adapter-aci-core-spec.md
plan_mode: autonomous
---

# Wave B 单源企业适配层、ACI/CommandSpec 底座与三生命周期异步认领

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-01` / `2026-12-02` |
| 分支 / 基线 | `feat/nextgen-wave-b-adapter-aci-core` @ `040e4f8` |
| 任务编号 | `nextgen-wave-b-adapter-aci-core` |
| 负责人 / 审批 | planner-nextgen-e14 / `false` |
| 规划态 | `autonomous`（前置依赖：`nextgen-wave-a-stability-fixes` 合入后启动） |
| 关联 PRD / SPEC | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/archive/specs/261201-issue314-nextgen-wave-b-adapter-aci-core-spec.md` |

- **断点恢复**：接手人先确认 Wave A 已合入主干，再核对 Frontmatter `status`/`branch`/`planned_at`。

## 任务范围与验证基准

- **影响路径**：`scripts/lib/protocol.mjs`、`kit/skills/lib/repo-adapter.mjs (new)`、`kit/skills/lib/cli-envelope.mjs (new)`、`kit/skills/lib/command-spec.mjs (new)`、`kit/skills/lib/ci-manifest-parser.mjs (new)`、`kit/skills/lib/state-paths.mjs (new)`、`kit/skills/lib/profile.mjs`、`kit/skills/lib/overlay.mjs`、`kit/skills/lib/session-orient.mjs`、`kit/skills/lib/handoff-package.mjs`、`kit/skills/lib/plan-next.mjs`、`kit/skills/lib/context-brief.mjs`、`kit/skills/lib/workflow-policy.mjs`、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/cli.mjs`、`kit/skills/lib/doc-facts.mjs`、`kit/skills/lib/doc-approval.mjs`、`kit/skills/lib/doc-slice-graph.mjs`、`kit/skills/lib/doc-verify.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/lib/doc-templates.mjs`、`kit/skills/lib/docs.mjs`、`kit/skills/lib/doc-plan-clarify.mjs`、`kit/skills/lib/pending-decisions.mjs`、`kit/skills/lib/plan-index.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/lib/ledger.mjs`、`kit/skills/lib/session-topics.mjs`、`kit/skills/lib/signals.mjs`、`kit/skills/lib/entropy-signals.mjs`、`kit/skills/lib/escalation.mjs`、`kit/skills/lib/platform.mjs`、`kit/skills/lib/task-backend.mjs`、`kit/skills/lib/task-backend-local.mjs`、`kit/skills/lib/critique-rounds.mjs`、`kit/skills/lib/critique-store.mjs`、`kit/skills/lib/plan-sync.mjs`、`kit/skills/lib/gate-truth.mjs`、`kit/skills/lib/profile-sniffer-ci.mjs`、`kit/skills/lib/static-gates.mjs`、`kit/skills/dev-plan/scripts/triage-rules.mjs`、`kit/skills/dev-plan/scripts/doc-audit.mjs`、`kit/skills/dev-plan/scripts/doc-plan.mjs`、`kit/skills/dev-plan/scripts/doc-plan-ops.mjs`、`kit/skills/dev-flow/scripts/flow.mjs`、`kit/skills/dev-flow/scripts/flow-next.mjs`、`kit/skills/dev-flow/scripts/flow-inspect.mjs`、`kit/skills/dev-flow/scripts/flow-batch.mjs`、`kit/skills/dev-flow/scripts/flow-start-helpers.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs`、`kit/skills/dev-flow/scripts/flow-issues.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs`、`kit/skills/dev-review/scripts/review-empirical.mjs`、`kit/skills/dev-review/scripts/review-locks.mjs`、`kit/skills/dev-govern/scripts/govern-docs.mjs`、`kit/skills/dev-govern/scripts/govern-state.mjs`、`kit/skills/dev-govern/scripts/govern-tests.mjs`、`kit/skills/templates/docs-prd.md`、`kit/skills/templates/docs-spec.md`、`kit/skills/templates/docs-todo.md`、`scripts/lib/agents-sections.mjs`、`scripts/lib/equip-bootstrap.mjs`、`scripts/lib/survey-reentry.mjs`、`scripts/lib/claims.mjs`、`scripts/lib/survey-docs.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/review.mjs`、`scripts/survey.mjs`、`scripts/compose-agents.mjs`、`scripts/handoff.mjs`、`scripts/dev/preflight.mjs`、`scripts/dev/preflight-suite.mjs`、`scripts/dev/cli-parity.mjs`、`scripts/dev/subcommand-parity.mjs`、`scripts/dev/exit-code-parity.mjs`、`scripts/dev/fixtures-plan-wave.mjs`、`scripts/dev/fixtures-repo-alignment.mjs`、`scripts/dev/injections-data-plan-wave.mjs`、`scripts/dev/fixtures-wave-b-adapter-aci.mjs (new)`、`scripts/dev/fixtures.mjs`
- **复用既有模块**：`kit/skills/lib/profile.mjs`、`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/overlay.mjs`、`kit/skills/lib/path-intent.mjs`、`kit/skills/lib/doc-verify.mjs`、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/workflow-policy.mjs`
- **本期不做**：不压缩 `AGENTS.md` 正文篇幅（`5A`）；不改 Visual Studio（Wave C1）、不上线 `flow ship`/`--use-current-workspace`/`pf-run.mjs guard`（Wave C2）、不删 `cli-parity.mjs`（Wave D）
- **门型与回滚路径**：`two-way`；出问题时 `git revert` 并重跑 `node scripts/equip.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [x] C1: 排雷 `protocol.mjs:111`、单源企业适配层与 Schema 归一化达标（对应总控 PRD `C2`）：`scripts/lib/protocol.mjs:111` 仅匹配旧版清单文件绝不误杀 `.project-forge/adapter.json (new)`；`repo-adapter.mjs (new)` 导入复用 `profile.mjs`（通过 `checkDevProfileParity`）支持全量字段（含 `authority.allowSingleSession: false` 锁 `baseRefOid`、`external:<PREFIX>` 零 API、`CODEOWNERS`、`scopes[]`、`observe|ratchet|strict`、`locale`）、入口双读旧 `AGENTS.md`（下游零 `if (legacy)` 且不压缩正文）、子目录单向收紧（`BLOCKED_ADAPTER_PRIVILEGE_RELAXATION`）、`overlay.mjs` 接入 `session-orient.mjs`、根治 `P1-2`/`P1-11`；`ledger.mjs` 补 `schemaVersion: 1` 且 4 处 `manifest.schemaVersion` 在 `scripts/lib/protocol.mjs` 单口归一化（`SCC = 0`）。
- [x] C2: ACI 表面与 `CommandSpec` + 闭集 `emitBlock()` 底座落地（对应总控 PRD `C3`）：`cli-envelope.mjs (new)` 统一双胞胎输出、头置计数/ID、尾置 OS 转义唯一 `Next:`（等待/终态/`unverifiable` 禁发）、PowerShell 脱引号零回显诊断、`--input-file`/`--input -`、拒收无 5 示例名与排他原子写；`command-spec.mjs (new)` + `emitBlock()` 完成 `flow.mjs` 与 `review-pack.mjs` 迁移并同步适配 `cli-parity.mjs`/`subcommand-parity.mjs` 保持 `preflight-suite.mjs:777-778` 绿灯，全仓硬禁新增未入册 `BLOCKED_*` 与新暗参数。
- [x] C3: 交接器归一、Swarm 锚点、路径分流与 YAML/状态/围栏归一化落地（对应总控 PRD `C3`）：3->1 `session-orient.mjs` 收口核心投影且明确保留生产入口经 `handoff-package`/`plan-next`/`context-brief` 薄转发（确保三者生产 `inDegree >= 1`，通过 `preflight-kernel-parity.mjs:110-133,338-341` `scanDeadProdLibModules`），输出 `<=5L` 无状态 `briefSnippet`、3 行 P2P `Handoff Card`、多切片 `flow next` 只吐锚点不灌源码、独立 clone 支持 `git-reconstructed` 水合，根治 `P1-6`/`P1-7`；路径驱动 `triage` 根治 `P1-8`；单源 `ci-manifest-parser.mjs (new)` 支持 reusable workflow 与 GitLab `include`/`extends` 并在 `scripts/dev/preflight-suite.mjs:415-433` 精准加入 `MULTI_FORGE_CORE_RE` 通过 `checkPlatformLock`；`state-paths.mjs (new)` 2 域状态、单一 `defectKey`、零摩擦 `claimEpoch`（`orient` 永不拦旧 epoch）、`behind > 0` `BASE DRIFT` 与分支绑定 `session-topics.mjs` 1/8 `omittedItemIds`。
- [x] C4: 三生命周期分离与多人跨时区异步认领闭环落地（对应总控 PRD `C3`）：Frontmatter 永不写 `plan-only` 或授权、`owner_account` 禁 CLI 传入并入 `doc-approval.mjs:87` `computeOwnerHeaderHash`、停写 `plan_mode:` 全链路同步（`docs-{prd,spec,todo}.md`、`doc-templates.mjs:344,382,433`、`docs.mjs:29-31`、`doc-plan-clarify.mjs:346`、`pending-decisions.mjs:44,91`、`fixtures-plan-wave.mjs:30,46,127-144,290-297`、`fixtures-repo-alignment.mjs:99-100`、`injections-data-plan-wave.mjs:16-25`）；账本 `deliveryKind` 与 `evaluateIssueCloseGuard` 首行短路确保单/多切片 Plan-Only 一律 `Part of #N`；严禁引入伪 `tty`，诚实 `agent-attested`/`platform-oob` 且 `doc-plan approve` 缺凭证报 `BLOCKED_HUMAN_APPROVAL_REQUIRED`（exit 4 且禁发绕过 `Next:`）；`doc-slice-graph.mjs:107-114` `sliceKeyOf` 修正为 `task_id -> slug -> issue-N`、`readPlanDocsFromGitRef` 直读远端树、`refs/pf/claims/plan-*` 报 `BLOCKED_OPEN_PLAN_PR`、`afterOid` 精准分流竞态与 `WARN_GIT_CLAIM_REF_UNSUPPORTED`、Step 5 失败 CAS 精准回滚、`readAllLocalGitClaimLeasesFast` 保持 `flow next <= 300ms`、`planned_at = merge-base` 三档漂移（浅克隆降级 `WARN_PLAN_DRIFT_UNREACHABLE` 并复用 `doc-verify.mjs:89-93`）、修 `flow-merge-claim.mjs:468` 支持 `generic-git`/`contributor-fork`/`external:<PREFIX>`。
- [x] C5: 全部触达生产文件严格 `<= 800` 行且 `SCC = 0`，运行 `node scripts/equip.mjs .` 后，`preflight.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`cli-parity.mjs`、`subcommand-parity.mjs`、`exit-code-parity.mjs`、`bench.mjs`、`equip.mjs . --check`、`compose-agents.mjs . --check`、`review.mjs .`、`govern-audit.mjs audit .` 与 `verify-injections.mjs --jobs 4` 全绿。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新增 `scripts/dev/fixtures-wave-b-adapter-aci.mjs (new)` 覆盖增补 ②–⑥ 与 Wave B 全量正反 Red 用例，同步更新 `scripts/dev/fixtures-plan-wave.mjs:30,46,127-144,290-297`、`scripts/dev/fixtures-repo-alignment.mjs:99-100` 与 `scripts/dev/injections-data-plan-wave.mjs:16-25` | `node scripts/dev/fixtures.mjs --fixture-files fixtures-wave-b-adapter-aci.mjs` 先红 | Wave A 已合入 |
| 2 | 收窄 `scripts/lib/protocol.mjs:111` `LEGACY_PATH_SPECS` 并在 `protocol.mjs` 落盘 `normalizePfManifest` 收口 4 处 manifest 版本判别；落盘 `state-paths.mjs (new)`、`ci-manifest-parser.mjs (new)`（同步在 `preflight-suite.mjs:415` 扩展 `MULTI_FORGE_CORE_RE` 放行 `checkPlatformLock`）、`repo-adapter.mjs (new)`（复用 `profile.mjs`）、`command-spec.mjs (new)`、`cli-envelope.mjs (new)`，补 `ledger.mjs` `schemaVersion: 1` | 适配层/Schema/排雷、`checkPlatformLock` 与 `checkDevProfileParity` 通过 | 步骤 1 |
| 3 | 迁移 `flow.mjs` + `review-pack.mjs` 至 `CommandSpec` + 闭集 `emitBlock()`，同步改造 `scripts/dev/cli-parity.mjs` 与 `scripts/dev/subcommand-parity.mjs` 识别 `CommandSpec`，在 `preflight.mjs`/`exit-code-parity.mjs` 立禁新增未入册码与暗参数门禁；接入适配层根治 `P1-2`/`P1-11`（绝不压缩 `AGENTS.md`） | `cli-parity`/`subcommand-parity`、`P1-2`/`P1-11` 与双读用例转绿 | 步骤 2 |
| 4 | 收口 3->1 `session-orient.mjs`（薄转发留兼容导出，含 `briefSnippet`/3 行 `Handoff Card`/`git-reconstructed`/`overlay.mjs`/`P1-6`/`P1-7`）并升级路径优先 `triage`（`P1-8`） | `P1-6`/`P1-7`/`P1-8` 与 Swarm 锚点用例转绿 | 步骤 2 |
| 5 | 落地三生命周期分离（含 `doc-templates.mjs`/`docs.mjs`/`doc-plan-clarify.mjs`/`pending-decisions.mjs` 与 3 份模板停写 `plan_mode:`、`owner_account` 哈希、`evaluateIssueCloseGuard` 首行短路、诚实 `agent-attested`+`platform-oob`）与多人异步认领内核，及 `defectKey`/`claimEpoch`/`BASE DRIFT`/`session-topics` 1/8 指针 | Wave B 全部正反用例转绿且全部贴顶文件 `< 795L` | 步骤 3, 4 |
| 6 | 执行 `node scripts/equip.mjs .` 同步 `.agents/skills/`，跑通全套仓库门禁（含按 Wave A 规则同 PR 注销被替代的旧逐字注入条目） | 全套门禁退出码均为 `0` | 步骤 5 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| `repo-adapter.mjs (new)` 触发 `preflight-suite.mjs:235-237` `checkDevProfileParity` 或 manifest 归一引入环 | 重复定义 `parseDevProfile` 或跨层反向导入 | 复用 `kit/skills/lib/profile.mjs`，manifest 归一唯一落点 `scripts/lib/protocol.mjs` |
| `flow.mjs`/`review-pack.mjs` 迁 `CommandSpec` 后 `cli-parity`/`subcommand-parity` 误报 | parity 脚本未识别 `CommandSpec` 导出 | 同 PR 改造 `cli-parity.mjs`/`subcommand-parity.mjs` 支持读取 `CommandSpec` 元数据 |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`
- **待拍板事项**：无
- **下一步第一件事**：运行 `flow.mjs finalize`、`flow.mjs verify --mode gate` 与 `flow.mjs submit` 提审

## 澄清与补充记录

- （已按 Critic R1 退回全量闭环：纳入 `cli-parity`/`subcommand-parity` 适配、`plan_mode:` 停写全部 4 生产+3 夹具/注入文件、`checkDevProfileParity`、`protocol.mjs` 单源 manifest 归一化、交接器退场边界与诚实授权表述。）

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：
  - `node scripts/dev/preflight.mjs`：0 项失败（46 项读数，242 产品脚本 SCC=0、<= 800L、671/671 棘轮零新增）
  - `node scripts/dev/fixtures.mjs`：874 项通过，0 项失败（含新增 `scripts/dev/fixtures-adapter-aci-core.mjs` 4/4 正反双向断言）
  - `node scripts/dev/bench.mjs`：6/6 项全通（`flow inspect(self)` 281ms/+41.3%，`review(self)` 363ms/+45.9%，`preflight(self)` 2855ms/+45.8%）
  - `node scripts/dev/e2e-zip-harness.mjs`：真 .zip 包 Fake-Agent E2E A–L 全通（289 包条目，48495ms）
  - `node scripts/dev/verify-injections.mjs --jobs 4`：671/671 全量注入均被精准捕获
  - `node scripts/equip.mjs . --check`、`compose-agents.mjs . --check`、`review.mjs .`、`gap-coverage.mjs`、`cli-parity.mjs`、`subcommand-parity.mjs`、`exit-code-parity.mjs`、`sync-toc.mjs --check`、`govern-audit.mjs audit .`、`edit-gate.mjs --changed --final`：全部退出码 0
- **文档同步检查**：已同步 `.agents/skills/`、`docs/feature-map.json`、`docs/TDD.md` 与 `docs/architecture-map.html`，并经 `flow.mjs finalize` 成对归档 SPEC 与 Todo。
- **遗留问题**：无
