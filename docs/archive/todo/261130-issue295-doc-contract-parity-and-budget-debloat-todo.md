---
kind: todo
title: 文档模板契约漂移清零、退出码单源与入口预算瘦身
status: done
created: 2026-11-30
updated: 2026-11-30
issue: 295
pr: null
branch: feat/doc-contract-parity-and-budget-debloat
owner: plan-slice-e12b
plan_mode: autonomous
approved: false
done_at: 2026-11-30
task_id: doc-contract-parity-and-budget-debloat
planned_at: 85e88da088028122ae678f3266319bdc7b03bd47
related_prd: null
related_spec: ../specs/261130-issue295-doc-contract-parity-and-budget-debloat-spec.md
---

# 文档模板契约漂移清零、退出码单源与入口预算瘦身

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / 基线 | `feat/doc-contract-parity-and-budget-debloat` @ `85e88da` |
| 任务编号 | `doc-contract-parity-and-budget-debloat` |
| 负责人 / 审批 | plan-slice-e12b / `false` |
| 规划态 | `autonomous`（已完成源码逐行核真与三权分立口径拍板同步） |
| 关联 Issue / PR / SPEC | #295 / 未关联 / `docs/archive/specs/261130-issue295-doc-contract-parity-and-budget-debloat-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与对应分支最新提交，并在实施前确认关联 SPEC 已过独立 Critique 并 `approved`。

## 任务范围与验证基准

- **影响路径**：`templates/releasing.md`、`templates/contributing.md`、`templates/pull-request-template.md`、`.github/pull_request_template.md`、`templates/agents-project.md`、`references/collaboration.md`、`references/handoff.md`、`references/survey.md`、`references/remote-github.md`、`README.md`、`README.en.md`、`CONTRIBUTING.md`、`RELEASING.md`、`AGENTS.md`、`SKILL.md`、`kit/skills/lib/exit-codes.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs`、`kit/skills/dev-{explore,plan,flow,review,verify-tools,govern}/SKILL.md`（经 `equip.mjs .` 同步 `.agents/skills/`）、`docs/feature-map.json`、`docs/architecture-map.html`、`docs/TDD.md`、`scripts/dev/subcommand-parity.mjs`、`scripts/dev/preflight-suite-checks.mjs`、`scripts/dev/cli-parity.mjs`、`scripts/dev/fixtures-repo-alignment.mjs`、`scripts/dev/injections-data-repo-alignment.mjs`、`scripts/dev/fixtures-r6d-contracts.mjs`、`scripts/dev/fixtures-doc-contract-parity.mjs` (new)
- **复用既有模块**：`kit/skills/lib/subcommand-meta.mjs`、`kit/skills/lib/exit-codes.mjs`、`scripts/dev/subcommand-parity.mjs`、`scripts/dev/exit-code-parity.mjs`、`scripts/dev/cli-parity.mjs`、`scripts/dev/preflight-suite-checks.mjs`、`scripts/equip.mjs`、`scripts/compose-agents.mjs`、`scripts/sync-toc.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools.mjs`
- **本期不做**：严禁触碰 `scripts/review.mjs` 及并发切片 `ux-collab-lifecycle-and-deentropy` 独占的运行态脚本（`flow-merge.mjs`、`review-ledger.mjs`、`workflow-policy.mjs`、`review-comment-render.mjs`、`fixtures-r6a-state.mjs` 等）；不修改 `scripts/lib/protocol.mjs` 硬预算常量与 `docs/archive/`、`docs/release-notes/` 禁改区。
- **门型与回滚路径**：`two-way`；独立特性分支改动完全可逆，合前可丢弃分支，合后直接 `git revert <merge-commit>` 并重跑 `node scripts/dev/merge-gate.mjs` 回退。
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 必须对应一条可运行的命令或断言；完成并自测通过后勾选 `[x]`。

- [x] C1: 模板、参考手册与仓内文档 P0 事实反转及三权分立口径全部收敛：修正 `templates/releasing.md:71,80`（对齐 `RELEASING.md:112` 与 `references/skill-project.md:113-120`）、`references/collaboration.md:44,64,94,104-105`（全量对等审查单、`smoke-verify: none` 仅全仓无真实测试命令豁免、删 `A4`）、`references/handoff.md:36-37,43-49`（v3 三方合并与 `pendingConflicts` 硬阻断、`--preview-hash`、保持 `## 四、交棒前四步清单` 兼容 `scripts/review.mjs:74` 且整理为真 4 步）、`references/survey.md:37,38,45`（`15` 项与 `2–5` 分片）、`CONTRIBUTING.md:53,99-124`（修「核心五条」与重复 `verify-injections` 并指向 `merge-gate.mjs`），并在 `SKILL.md`、`AGENTS.md`、`templates/agents-project.md`、`references/collaboration.md`、`README.md`、`README.en.md`（同步 L108/L145/L192 细节差与 TOC）、`CONTRIBUTING.md`、`templates/contributing.md`、`RELEASING.md`、`templates/pull-request-template.md`、`.github/pull_request_template.md`、`kit/skills/dev-flow/SKILL.md`、`kit/skills/dev-review/SKILL.md` 全部删除「允许调度者执行 `flow.mjs merge` / 审查者或调度者」旧口径，统一为独立审查通过且 CI 绿灯后由独立审查者直接合入（严禁实施者自合，主调度不代提不代合），由 `scripts/dev/fixtures-doc-contract-parity.mjs` 与 `node scripts/sync-toc.mjs README.md README.en.md --check` 验证全绿。
- [x] C2: 退出码单源、`review-pack --help` 与内部编号清零完成：`kit/skills/lib/exit-codes.mjs` 的 `FACT_CODES` 登记 `SELF_REVIEW_REJECTED` 与 `BLOCKED_VISUAL_EVIDENCE_PLACEHOLDER`（均映射 `EXIT.FACT`）；`kit/skills/dev-review/scripts/review-pack.mjs:89` 修正为 `2=usage` 并在 `printHelp()` 补列 `--escalate`（同步从 `scripts/dev/cli-parity.mjs` `DARK_BASELINE['审查入口']` 移除 `'escalate'`）；`templates/agents-project.md`、`AGENTS.md`（同步移除 L135 旧口径「异常自动脱敏建单」且总字节 `<= 19,500 B`）、`references/collaboration.md`、`kit/skills/dev-review/SKILL.md` 零 `A3`/`A4` 泄漏，经 `node scripts/compose-agents.mjs . --check`、`node scripts/dev/cli-parity.mjs` 与 `node scripts/dev/preflight.mjs` 验证全绿。
- [x] C3: 6 份 `kit/skills/dev-*/SKILL.md` 遗漏子命令/参数全部补齐且跨文档去重恢复预算余量：`kit/skills/dev-plan/SKILL.md` 补 `slice` 及 `brief` 的 `--pr-diff-base`/`--parent-brief`，`kit/skills/dev-flow/SKILL.md` 补 `rework --reopen --reason`、`claim --agent`、`start --worktree`、`merge --agent`/`--reviewer-id`，`kit/skills/dev-review/SKILL.md` 补 `pack` 与 `record` 缺漏参数，`kit/skills/dev-explore/SKILL.md` 补 `--topic`，`kit/skills/dev-verify-tools/SKILL.md` 补 `--telemetry-spans`，`kit/skills/dev-govern/SKILL.md` 补 `audit --strict` 并清理 L109 旧标志；`references/remote-github.md:60-65` 删重复 5 选 1 菜单改指 H2 标题 `` `references/publish.md`「一、该不该发」 ``；`SKILL.md` 压回 `<= 13,824 B`（`13.5KB`）且全部 8 份 `kit/skills/dev-*/SKILL.md` 压回 `< 12,800 B`（`12.5KB`），经 `node scripts/equip.mjs . --check`、`node scripts/dev/subcommand-parity.mjs` 与 `node scripts/dev/preflight.mjs` 验证全绿。
- [x] C4: `docs/feature-map.json`、`docs/architecture-map.html` 与 `docs/TDD.md` 全量刷新与瘦身：`docs/feature-map.json` 补录 `kit/skills/lib/architecture-map-verify.mjs`、`kit/skills/lib/static-analyzer-git.mjs` 及全部 24 个 E1–E11 缺失 `testRefs`（含新增夹具），删除 L1312 硬编码数字 `136`，由 `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs render .` 刷新 `docs/architecture-map.html` 且 `--check` 通过；`docs/TDD.md` 拆分超长单行至全文件无 `> 2,500 B` 单行、精简 L121 70+ 夹具手抄清单改指 `docs/feature-map.json`（保留 `fixtures-conv-s3.mjs`）、L122 补记 `<gitCommonDir>/project-forge-{cache,conflicts,backups}/` 且对齐三权分立口径，经 `node .agents/skills/dev-govern/scripts/govern-audit.mjs reconcile .` 与 `node scripts/dev/preflight.mjs` 验证全绿。
- [x] C5: 防回归静态门禁、双向夹具与全量验证全绿：`scripts/dev/subcommand-parity.mjs` 按非连字符词边界强制校验 `SUBCOMMAND_META` 全部子命令必现于对应 `kit/skills/dev-*/SKILL.md`（且新增汇总 note 不含 `full:` 以守住既有 6 项断言），`scripts/dev/preflight-suite-checks.mjs` 拦截常青文档与模板中 `A3`/`A4` 泄漏，`scripts/dev/fixtures-r6d-contracts.mjs` 保留 L238 标题兼容 `scripts/dev/injections-data-r6d.mjs:53` 并更新内部三权分立断言，`scripts/dev/fixtures-doc-contract-parity.mjs` 提供 C1–C5 正反双向断言，且 `equip.mjs . --check`、`compose-agents.mjs . --check`、`sync-toc.mjs README.md README.en.md --check`、`verify-tools.mjs render . --check`、`preflight.mjs`、`subcommand-parity.mjs`、`cli-parity.mjs`、`fixtures.mjs`、`review.mjs .`、`govern-audit.mjs audit .` 与 `verify-injections.mjs --jobs 4` 全部退出码 `0`。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 扩展 `scripts/dev/subcommand-parity.mjs`（非连字符词边界 + note 不含 `full:`）、`scripts/dev/preflight-suite-checks.mjs` 并先写失败的 `scripts/dev/fixtures-doc-contract-parity.mjs`（Red 基线） | `node scripts/dev/subcommand-parity.mjs` 与 `node scripts/dev/fixtures.mjs --only doc-contract-parity` 必须红 | SPEC 获批 |
| 2 | 更新 `kit/skills/lib/exit-codes.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs` 与 `scripts/dev/cli-parity.mjs` | `node scripts/dev/cli-parity.mjs` 与 `node scripts/dev/preflight.mjs` 退出码/帮助段绿 | 步骤 1 |
| 3 | 校准模板、参考手册（含 `references/remote-github.md` 指向 H2 `` `references/publish.md`「一、该不该发」 ``）、双语 README、`CONTRIBUTING.md`、`RELEASING.md` 与 `AGENTS.md`，运行 `compose-agents.mjs .` 与 `sync-toc.mjs` | `node scripts/compose-agents.mjs . --check`、`node scripts/sync-toc.mjs README.md README.en.md --check` 绿，且 `templates/agents-project.md <= 14,500 B`、渲染 `managedBytes <= 14,500 B`、`AGENTS.md <= 19,500 B` | 步骤 2 |
| 4 | 补齐 6 份 `kit/skills/dev-*/SKILL.md` 缺漏命令/参数并按锚点保护清单完成 `SKILL.md` 及技能文档去重瘦身，运行 `equip.mjs .` | `node scripts/equip.mjs . --check`、`node scripts/dev/subcommand-parity.mjs` 绿，`SKILL.md <= 13,824 B`、8 份技能 `< 12,800 B` | 步骤 3 |
| 5 | 补录 `docs/feature-map.json` 缺失模块与 24 个 E1–E11 `testRefs`、删 `136`，重渲染 `docs/architecture-map.html`，拆分瘦身 `docs/TDD.md` | `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs render . --check` 与 `node .agents/skills/dev-govern/scripts/govern-audit.mjs reconcile .` 绿 | 步骤 4 |
| 6 | 同步 `fixtures-repo-alignment.mjs`、`injections-data-repo-alignment.mjs`、`fixtures-r6d-contracts.mjs`（保留 L238 用例标题 `R6D-C15: A1/A2/A3`），执行全量门禁与故障注入 | `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/review.mjs .`、`node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 与 `node scripts/dev/verify-injections.mjs --jobs 4` 全绿 | 步骤 5 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 瘦身误删既有静态/夹具锚点 | 精简 `SKILL.md`、`dev-*/SKILL.md`、`AGENTS.md` 或 `docs/TDD.md` 时删掉 `preflight` / `fixtures` / `verify-injections` 精确匹配短语 | 严格对照 SPEC 二节「既有必检锚点与体积红线保护清单」逐项核对，每完成一类文档即跑 `preflight.mjs` 与对应 `fixtures.mjs --only` |
| 与并发切片 `ux-collab-lifecycle-and-deentropy` 发生文件冲突 | 误改 `flow-merge.mjs`、`review-ledger.mjs`、`workflow-policy.mjs`、`scripts/review.mjs` 或 `fixtures-r6a-state.mjs` | 严守文件互斥清单；已与 E12A 确认其三权分立门禁完全复用既有退出码，零重叠修改 `exit-codes.mjs` |
| `templates/agents-project.md` 或 `AGENTS.md` 触及体积硬红线 | 改写三权分立文案后致源模板或有远端渲染 `managedBytes > 14,500 B`，或本仓 `AGENTS.md > 19,500 B` | 同步精简 `AGENTS.md:135` 定制段与 `templates/agents-project.md` 冗余措辞，合并前实测三项字节数与 `fixtures-onboarding-routing-rootfix` |

## 协作与依赖

| 对象 | 需要什么 | 什么时候需要 | 找谁 |
| --- | --- | --- | --- |
| Slice E12A (`ux-collab-lifecycle-and-deentropy`) | 保持与本切片文件互斥（已确认 E12A `flow-merge.mjs` 复用 `BLOCKED_MISSING_ACTOR` / `BLOCKED_SELF_MERGE` / `BLOCKED_ROLE_CANNOT_MERGE` / `BLOCKED_REQUIRES_INDEPENDENT_REVIEW`，不碰 `exit-codes.mjs`） | 并行实施与合入阶段 | `plan-slice-e12a` / 协调者 |
| 独立规划评审与实施审查 | 对本 SPEC 执行独立 Critique 与高风险路径两阶段故障注入审查 | 规划定稿后、PR 合入前 | 独立 `critic` / `review` 子代理 |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`
- **待拍板事项**：无
- **下一步第一件事**：经独立审查与两阶段故障注入闭环后由独立审查者本人合入默认分支。

## 澄清与补充记录

- 已确认（用户拍板，经协作广播同步）：全生命周期三权分立零例外（主调度不改源码、不代提、不代合；实施者禁自审自合；独立审查者 PASS 且 CI 绿灯后本人直合），并全面清零对外模板与契约中的内部编号 `A3`/`A4`。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `PRD`/`SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：`preflight.mjs`、`exit-code-parity.mjs`、`cli-parity.mjs`、`subcommand-parity.mjs`（`skill-md(63/63)`）、`gap-coverage.mjs`、`equip.mjs . --check`、`compose-agents.mjs . --check`、`sync-toc.mjs README.md README.en.md --check`、`verify-tools.mjs render . --check`、`review.mjs .`、`govern-audit.mjs audit .`、`govern-audit.mjs reconcile .`、`edit-gate.mjs --changed --final --json`（0 blockers）、`fixtures.mjs`（830/830 通过）与 `verify-injections.mjs --jobs 4`（655/655 捕获）全部退出码 0。
- **文档同步检查**：已完成 `equip.mjs .`（同步 `.agents/skills/` 与 `.pf-manifest.json`）、`compose-agents.mjs .`（`AGENTS.md` 19,450 B、`templates/agents-project.md` 14,112 B）、`sync-toc.mjs README.md README.en.md`、`verify-tools.mjs render .`（`docs/architecture-map.html` 173,563 B）、`SKILL.md`（12,805 B）与 8 份 `dev-*/SKILL.md`（最大 11,451 B < 12,800 B）、`docs/TDD.md`（最长单行 2,087 B <= 2,500 B）。
- **遗留问题**：无。
