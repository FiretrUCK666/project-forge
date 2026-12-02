---
kind: todo
title: VS-1 强制人类确认防绕过硬门禁与 Visual 懒加载插件边界
status: draft
created: 2026-12-03
updated: 2026-12-03
issue: null
pr: null
branch: feat/vs1-human-confirm-gate-and-lazy-boundary
owner: planner-vs-e15
owner_account: null
approved: false
done_at: null
task_id: vs1-human-confirm-gate-and-lazy-boundary
planned_at: 48496022d85b068306d062e8f642f9f2c83e33b5
related_prd: ../prd/261202-visual-studio-and-human-confirm-gate-prd.md
related_spec: ../specs/261202-vs1-human-confirm-gate-and-lazy-boundary-spec.md
---

# VS-1 强制人类确认防绕过硬门禁与 Visual 懒加载插件边界

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-03` / `2026-12-03` |
| 分支 / 基线 | `feat/vs1-human-confirm-gate-and-lazy-boundary` @ `4849602` |
| 任务编号 | `vs1-human-confirm-gate-and-lazy-boundary` |
| 负责人 / 审批 | planner-vs-e15 / `false` |
| 规划态 | `plan_mode: autonomous`（前置依赖：无，认领总控 PRD `C1`、`C2`、`C3`） |
| 关联 PRD / SPEC | `docs/prd/261202-visual-studio-and-human-confirm-gate-prd.md` / `docs/specs/261202-vs1-human-confirm-gate-and-lazy-boundary-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`planned_at` 与关联 SPEC 审批态。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/pending-decisions.mjs`、`kit/skills/lib/cli-envelope.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/lib/critique-rounds.mjs`、`kit/skills/lib/doc-approval.mjs`、`kit/skills/lib/plan-exit-gate.mjs`、`kit/skills/lib/plan-next.mjs`、`kit/skills/lib/doc-plan-clarify.mjs`、`kit/skills/lib/docs.mjs`、`kit/skills/lib/collab-render.mjs`、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/subcommand-meta.mjs`、`kit/skills/lib/guard-check.mjs`、`kit/skills/lib/workflow-policy-next.mjs`、`kit/skills/lib/visual/ (new)`（`index.mjs (new)`、`viewmodel.mjs (new)`、`render.mjs (new)`、`brief-controller.mjs (new)`、`brief-store.mjs (new)`）、原 4 平铺 `visual-*.mjs`（迁移删除）、`kit/skills/dev-plan/scripts/{doc-plan,doc-plan-ops,doc-plan-brief}.mjs`、`kit/skills/dev-plan/SKILL.md`、`kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs`、`kit/skills/dev-flow/scripts/flow-{cleanup,merge,sandbox,inspect,start-helpers,lifecycle-finalize,lifecycle-helpers}.mjs`、`kit/skills/dev-review/scripts/review-ledger.mjs`、`docs/feature-map.json`、`scripts/dev/fixtures-human-confirm-gate.mjs (new)`、`scripts/dev/fixtures-visual-debloat-contracts.mjs`、`scripts/dev/fixtures.mjs` 及 29 份受影响存量夹具（全表见 SPEC `scope_files`）
- **复用既有模块**：`kit/skills/lib/doc-frontmatter.mjs`（`stripCritiqueMeta`）、`kit/skills/lib/git-core.mjs`（`canonicalPath`、`stripHomedirLeaks`）、`kit/skills/lib/cli-envelope.mjs`（`emitBlock`）、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/subcommand-meta.mjs`、`kit/skills/lib/state-paths.mjs`
- **本期不做**：不实现 10 种镜头提取器（VS-2）、不重构 Spatial Studio 前端布局（VS-3）、不新增纯 Node 几何校验器（VS-4）
- **门型与回滚路径**：`two-way`；出问题时 `git revert <merge-sha>` 并重跑 `node scripts/equip.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [ ] C1: 单源规划态、`authGrant` v2、两段式 `pendingReviews`、`verifyPlanApprovalState` 与 `doc-plan authorize` 闭环落地（对应总控 PRD `C1`）：`resolveEffectivePlanMode` 准确覆盖四档且忽略 YAML `plan_mode: autonomous`；`critiqueTextFingerprint` 归位 `doc-frontmatter.mjs` 且 `SCC = 0`；`authGrant` v2 支持 `doc`/`master-prd`（5 项防漂移校验任一漂移立即退 `4`）/`repo-autonomous`（挂不可抑制 PR 审计块且硬守 4 红线）；`doc-plan.mjs authorize` 通过 `preflight-command-spec.mjs` 全检。
- [ ] C2: 跨平台可点击 `file:///` 定位包落地且 12 处绕过后门与 5 处路径坑 100% 封堵（对应总控 PRD `C2`）：`formatClickableFileUri` 正确编码 Windows 盘符、中文、空格、括号（`%28`/`%29`）与 Worktree 路径且不被 `stripHomedirLeaks` 破坏；全部 `EXIT.HUMAN (4)` 阻断点（含 `flow cleanup`、`flow merge`、`review-ledger`、`plan-exit-gate`、`doc-plan approve`）统一经 `buildHumanReviewPacket` 输出 `[SHOW USER]` 与 `reviewArtifacts[]` 且零绕过 `Next:`；`scripts/dev/fixtures-human-confirm-gate.mjs (new)` 逐一证伪全部 12 处绕过攻击，全部 29 份受影响存量夹具迁移绿灯。
- [ ] C3: 独立单向动态懒加载插件目录 `kit/skills/lib/visual/ (new)` 建立且零回归（对应总控 PRD `C3`）：原平铺 4 文件整迁并删除（0 死库），`doc-plan-brief.mjs` 与 `verify-tools-render.mjs` 改为按需动态 `await import('../../lib/visual/index.mjs')` 且透传 `--telemetry-spans`；`fixtures-visual-debloat-contracts.mjs` 校验 `core -> visual = 0`、`static-entry-import = 0`、`tracked HTML = 0`、`<= 800L/file`、`SCC = 0`、`Plumbing -> Porcelain = 0`；运行 `node scripts/equip.mjs .` 后，`preflight.mjs`、`fixtures.mjs`、`bench.mjs`（核心 CLI 冷启动 `0ms` 回归）与 `verify-injections.mjs --jobs 4` 全绿。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新增 `scripts/dev/fixtures-human-confirm-gate.mjs (new)` 覆盖 12 处绕过攻击、5 处跨平台路径坑、`authGrant` v2 三域与两段式 `pendingReviews` 的 Red 用例 | `node scripts/dev/fixtures.mjs --fixture-files fixtures-human-confirm-gate.mjs` 先红 | Case 5 `docs/TDD.md` 与 SPEC 已批 |
| 2 | 落地 `doc-frontmatter.mjs`（`critiqueTextFingerprint`）、`pending-decisions.mjs`、`cli-envelope.mjs`、`doc-approval.mjs`、`exit-codes.mjs`、`subcommand-meta.mjs` | `preflight-kernel-parity.mjs` 验证 `SCC = 0` 与单文件 `<= 800L` | 步骤 1 |
| 3 | 全链路接入 `doc-plan`（含 `authorize` 与 `SKILL.md`）、`plan-exit-gate`、`plan-next`、`doc-plan-clarify`、`docs`、`collab-render`、`guard-check`、`workflow-policy-next`、`flow-*` 与 `review-ledger` | `fixtures-human-confirm-gate.mjs (new)` 全量转绿 | 步骤 2 |
| 4 | 建立 `kit/skills/lib/visual/ (new)` 动态懒加载目录、迁移并删旧平铺 4 文件、透传 `--telemetry-spans`、升级 `fixtures-visual-debloat-contracts.mjs` 与 `docs/feature-map.json` | `fixtures-visual-debloat-contracts.mjs` 与 `bench.mjs` 全绿 | 步骤 3 |
| 5 | 迁移全部 29 份受影响存量夹具，运行 `node scripts/equip.mjs .` 与全套门禁（`preflight`/`fixtures`/`bench`/`equip --check`/`review`/`govern-audit`/`verify-injections --jobs 4`） | 全部门禁退出码均为 `0` | 步骤 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 贴顶文件（如 `critique-rounds.mjs` 795L、`docs.mjs` 791L、`review-ledger.mjs` 789L）越过 800 行上限 | 原地堆增逻辑 | 严格执行 SPEC 防爆预算表，逻辑收敛到 `doc-approval.mjs` 与 `cli-envelope.mjs` |
| 19 份存量 `approve`/`approveSpec` 夹具因新交互门禁失败 | 未预置 `authGrant` 或未走两段式确认 | 逐份迁移并保留单会话 `--skip-critique-reason` 兜底断言 |

## 断点与遗留决策

- **当前状态**：`规划草案 (draft)`
- **待拍板事项**：无
- **下一步第一件事**：等待独立 Plan Critic 评审通过并批准后，由实现子代理按步骤 1–5 执行。

## 澄清与补充记录

- 已确认：按两份只读取证蓝图收口全部 12 处后门、5 处路径坑与懒加载插件边界。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：待完成后填写。
- **文档同步检查**：待完成后填写。
- **遗留问题**：待完成后填写。
