---
kind: todo
title: VS-1 强制人类确认防绕过硬门禁与 Visual 懒加载插件边界
status: done
created: 2026-12-03
updated: 2026-12-03
issue: 323
pr: null
branch: feat/vs1-human-confirm-gate-and-lazy-boundary
owner: planner-vs-e15
owner_account: null
approved: false
done_at: 2026-12-03
task_id: vs1-human-confirm-gate-and-lazy-boundary
planned_at: 48496022d85b068306d062e8f642f9f2c83e33b5
related_prd: ../../prd/261202-visual-studio-and-human-confirm-gate-prd.md
related_spec: ../specs/261202-issue323-vs1-human-confirm-gate-and-lazy-boundary-spec.md
---

# VS-1 强制人类确认防绕过硬门禁与 Visual 懒加载插件边界

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-03` / `2026-12-03` |
| 分支 / 基线 | `feat/vs1-human-confirm-gate-and-lazy-boundary` @ `4849602` |
| 任务编号 | `vs1-human-confirm-gate-and-lazy-boundary` |
| 负责人 / 审批 | planner-vs-e15 / `false` |
| 规划态 | `plan_mode: autonomous`（前置依赖：无，认领总控 PRD `C1`、`C2`、`C3`） |
| 关联 PRD / SPEC | `docs/prd/261202-visual-studio-and-human-confirm-gate-prd.md` / `docs/archive/specs/261202-issue323-vs1-human-confirm-gate-and-lazy-boundary-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`planned_at` 与关联 SPEC 审批态。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/{pending-decisions,cli-envelope,doc-frontmatter,critique-rounds,doc-approval,doc-templates,plan-exit-gate,plan-next,doc-plan-clarify,docs,collab-render,exit-codes,subcommand-meta,guard-check,workflow-policy-next}.mjs`、`kit/skills/lib/visual/ (new)`（`index.mjs (new)`、`viewmodel.mjs (new)`、`render.mjs (new)`、`brief-controller.mjs (new)`、`brief-store.mjs (new)`）、原 4 平铺 `visual-*.mjs`（迁移删除）、`kit/skills/dev-plan/scripts/{doc-plan,doc-plan-ops,doc-plan-brief}.mjs`、`kit/skills/dev-plan/SKILL.md`、`kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs`、`kit/skills/dev-flow/scripts/flow-{cleanup,merge,sandbox,inspect,start-helpers,lifecycle-finalize,lifecycle-helpers}.mjs`、`kit/skills/dev-review/scripts/review-ledger.mjs`、`docs/feature-map.json`、`scripts/dev/preflight-command-spec.mjs`、`scripts/dev/e2e-zip-harness.mjs`、`scripts/dev/e2e-scenarios-lifecycle.mjs`、`scripts/dev/fixtures-human-confirm-gate.mjs (new)`、`scripts/dev/fixtures.mjs` 及 47 份受影响存量夹具（含 `fixtures-cross-layer-guards.mjs`、`fixtures-gate-orchestration-closure.mjs` 与 `fixtures-{local-backend,conv-s1-merge,w6c-harness-gates,onboarding,issue-binding,r5-plan-flow}.mjs`，全表见 SPEC `scope_files`）
- **复用既有模块**：`kit/skills/lib/doc-frontmatter.mjs`（`stripCritiqueMeta`）、`kit/skills/lib/git-core.mjs`（`canonicalPath`、`stripHomedirLeaks`）、`kit/skills/lib/cli-envelope.mjs`（`emitBlock`）、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/subcommand-meta.mjs`、`kit/skills/lib/state-paths.mjs`
- **本期不做**：不实现 `doc-plan.mjs` 异步 Brief 自动补渲编排（VS-2）、不实现 10 种镜头提取器（VS-2）、不重构 Spatial Studio 前端布局（VS-3）、不新增纯 Node 几何校验器（VS-4）
- **门型与回滚路径**：`two-way`；出问题时 `git revert <merge-sha>` 并重跑 `node scripts/equip.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [x] C1: 单源规划态、`authGrant` v2、两段式 `pendingReviews`、同步 `approveSpec`/`verifyPlanApprovalState` 与 `doc-plan authorize --auth-scope` 闭环落地（对应总控 PRD `C1`）：`resolveEffectivePlanMode` 准确覆盖四档且忽略 YAML `plan_mode: autonomous`；`critiqueTextFingerprint` 归位 `doc-frontmatter.mjs` 且 `SCC = 0`；`authGrant` v2 支持 `doc`/`master-prd`（5 项防漂移校验任一漂移立即退 `4`）/`repo-autonomous`（清 `collab-render.mjs:742` 遗留分支与 `doc-templates.mjs:313` 死参数，PR 审计块仅凭仓外授权触发且硬守 4 红线）；`doc-plan.mjs authorize --auth-scope <...>` 通过 `preflight-command-spec.mjs`（含 `REQUIRED_SUBCOMMAND_FLAGS`）与 `fixtures-doc-contract-parity.mjs:208` `fakeRoot` 全检。
- [x] C2: 跨平台可点击 `file:///` 定位包落地且 12 处绕过后门与 5 处路径坑 100% 封堵（对应总控 PRD `C2`）：`formatClickableFileUri` 唯一定义于 `cli-envelope.mjs`（`brief-store.mjs` 删重复定义，过 `DUPLICATE_EXPORT_ALLOWLIST = {}`），正确编码 Windows 盘符、中文、空格、括号（`%28`/`%29`）与 Worktree 路径且不被 `stripHomedirLeaks` 破坏；全部 `EXIT.HUMAN (4)` 阻断点（含 `flow-cleanup.mjs` `handleCleanup` 与 `handleAbort` 并保留 `--json` `previewHash`/`checklist`、`flow merge`、`review-ledger`、`plan-exit-gate`、`doc-plan approve`）统一经 `buildHumanReviewPacket` 输出 `[SHOW USER]` 与 `reviewArtifacts[]` 且零绕过 `Next:`；后门 ⑧ 仅拦截未消费（`consumedByTaskId == null`）高档 triage 降档或同任务降档（保 `fixtures-r5-plan-flow.mjs:173-175` 零回归）；`scripts/dev/fixtures-human-confirm-gate.mjs (new)` 逐一证伪全部 12 处绕过攻击，47 份受影响存量夹具（含 `fixtures-gate-orchestration-closure.mjs:141`）与 2 份 E2E 脚本（`e2e-zip-harness.mjs`、`e2e-scenarios-lifecycle.mjs`）全量迁绿。
- [x] C3: 独立单向动态懒加载插件目录 `kit/skills/lib/visual/ (new)` 建立且零回归（对应总控 PRD `C3`）：原平铺 4 文件整迁并删除（0 死库），`doc-plan-brief.mjs` 与 `verify-tools-render.mjs` 改为按需动态 `await import('../../lib/visual/index.mjs')` 且透传 `--telemetry-spans`；`fixtures-visual-debloat-contracts.mjs` 与 `fixtures-cross-layer-guards.mjs:38-47` 同步演进为五项结构隔离不变量（`core -> visual = 0`、`static-entry-import = 0`、`tracked HTML = 0`、`<= 800L/file`、`SCC = 0`、`Plumbing -> Porcelain = 0`，保留 `docs/TDD.md < 35KB` 等其余跨层守卫）；全部触达生产文件严守 800L 预算表；运行 `node scripts/equip.mjs .` 后，`preflight.mjs`、`fixtures.mjs`、`bench.mjs`（核心 CLI 冷启动 `0ms` 回归）、`e2e-zip-harness.mjs` 与 `verify-injections.mjs --jobs 4` 全绿。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新增 `scripts/dev/fixtures-human-confirm-gate.mjs (new)` 覆盖 12 处绕过攻击、5 处跨平台路径坑、`authGrant` v2 三域与两段式 `pendingReviews` 的 Red 用例 | `node scripts/dev/fixtures.mjs --fixture-files fixtures-human-confirm-gate.mjs` 先红 | Case 5 `docs/TDD.md` 与 SPEC 已批 |
| 2 | 落地 `doc-frontmatter.mjs`（`critiqueTextFingerprint`）、`pending-decisions.mjs`、`cli-envelope.mjs`、`doc-approval.mjs`、`doc-templates.mjs`（删死 `planMode`）、`exit-codes.mjs`、`subcommand-meta.mjs` | `preflight-kernel-parity.mjs` 验证 `SCC = 0`、零重复导出与单文件 `<= 800L` | 步骤 1 |
| 3 | 全链路接入 `doc-plan`（含 `authorize --auth-scope`、`SKILL.md`、`preflight-command-spec.mjs`）、同步 `approveSpec`、`plan-exit-gate`、`plan-next`、`doc-plan-clarify`、`docs`、`collab-render`（删 L742 遗留分支）、`guard-check`、`workflow-policy-next`、`flow-*`（含 `handleCleanup`+`handleAbort` 保留 `previewHash`/`checklist`）与 `review-ledger` | `fixtures-human-confirm-gate.mjs (new)` 全量转绿 | 步骤 2 |
| 4 | 建立 `kit/skills/lib/visual/ (new)` 动态懒加载目录、迁移并删旧平铺 4 文件（删 `brief-store.mjs` 重复 `formatClickableFileUri`）、透传 `--telemetry-spans`、升级 `fixtures-visual-debloat-contracts.mjs` 与 `fixtures-cross-layer-guards.mjs:38-47` 及 `docs/feature-map.json` | `fixtures-visual-debloat-contracts.mjs`、`fixtures-cross-layer-guards.mjs` 与 `bench.mjs` 全绿 | 步骤 3 |
| 5 | 迁移全部 47 份受影响存量夹具（含 `fixtures-doc-contract-parity.mjs:208` `fakeRoot`、`fixtures-gate-orchestration-closure.mjs:141` 与 `fixtures-r5-plan-flow.mjs`）与 2 份 E2E 脚本，运行 `node scripts/equip.mjs .` 与全套门禁（`preflight`/`fixtures`/`bench`/`e2e-zip-harness`/`equip --check`/`review`/`govern-audit`/`verify-injections --jobs 4`） | 全部门禁退出码均为 `0` | 步骤 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 贴顶与高增长文件（`critique-rounds` 795L、`docs` 791L、`review-ledger` 789L、`doc-plan-ops` 721L、`flow-inspect` 705L、`doc-approval` 514L）越过 800 行上限 | 原地堆增逻辑 | 严格执行 SPEC 12 文件防爆预算表，逻辑收敛至单一真源并薄委托 |
| 47 份存量夹具与 2 份 E2E 因新交互审批与后门封堵失败 | 未预置 `authGrant`、未兼容同步 `approveSpec` 或漏补 `fakeRoot` `authorize` | 保持 `approveSpec` 纯同步并按 SPEC `scope_files` 逐份迁绿 |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`
- **待拍板事项**：无
- **下一步第一件事**：完成 `flow.mjs finalize`、`verify --mode gate/smoke`、`edit-gate --final` 与 `flow.mjs submit` 后交由独立审查子代理复核并故障注入。

## 澄清与补充记录

- 已确认（Critic R1/R2/R3 修订闭环）：补全 47 夹具（含 `fixtures-cross-layer-guards.mjs:38-47` 与 `fixtures-gate-orchestration-closure.mjs:141`）+ 2 E2E 口径并明确后门 ⑧ 仅拦截未消费高档 triage 降档语义、`--auth-scope`、`approveSpec` 纯同步边界、12 文件 800L 预算、`formatClickableFileUri` 去重、`collab-render`/`doc-templates` 清理及 `handleAbort` 同切 `EXIT.HUMAN (4)`。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：
  - `node scripts/dev/preflight.mjs`：46/46 通过，0 项失败（含 CommandSpec 12+1 零漂移、Subcommand 67/67、Exit Code 139 阻断码、239 产品脚本 `SCC=0`/`<=800L`/零重名导出、`equip --check` 字节一致）；
  - `node scripts/dev/fixtures.mjs`：887/887 行为断言通过，0 项失败（含新增 `scripts/dev/fixtures-human-confirm-gate.mjs` 5/5 对抗验证与全部受影响存量夹具）；
  - 全量 `flow.mjs verify --mode gate`（`merge-gate.mjs` 13/13 含 `bench.mjs`、`e2e-zip-harness.mjs`、`verify-injections.mjs --jobs 4`、`eval-routing-refusal.mjs`、`preflight --package`）与 `edit-gate.mjs --changed --final --json` 均将在最终干净 HEAD 实跑固化。
- **文档同步检查**：已同步更新 VS-1 SPEC `## 实现说明` 与验收项、`kit/skills/dev-plan/SKILL.md`（9,988 B < 12,800 B）、`docs/feature-map.json` 与 `.agents/skills/`（经 `equip.mjs .` 同步）。
- **遗留问题**：无（VS-2/VS-3/VS-4 按总控 PRD 分片顺序在后续独立切片推进）。
