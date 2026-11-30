---
kind: todo
title: 存量仓接入瘦身路由门禁、无死锁流转与单源 TDD 路径收敛
status: done
created: 2026-11-30
updated: 2026-11-30
issue: 290
pr: 292
branch: feat/onboarding-routing-workflow-friction-rootfix
owner: plan-slice-e10b
plan_mode: autonomous
approved: false
done_at: 2026-11-30
task_id: onboarding-routing-workflow-friction-rootfix
planned_at: 762d12ca0dff81546f828dcb68b2dc38a6b8a588
related_prd: null
related_spec: ../specs/261130-issue290-onboarding-routing-workflow-friction-rootfix-spec.md
---

# 存量仓接入瘦身路由门禁、无死锁流转与单源 TDD 路径收敛

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / 基线 | `feat/onboarding-routing-workflow-friction-rootfix` @ `762d12c` |
| 任务编号 | `onboarding-routing-workflow-friction-rootfix` |
| 负责人 / 审批 | plan-slice-e10b / `false` |
| 规划态 | `autonomous`（按仓内既有最佳模式与不变量自主定案；全部待决项已消解） |
| 关联 Issue / PR / SPEC | #290 / #292 / `docs/archive/specs/261130-issue290-onboarding-routing-workflow-friction-rootfix-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与对应分支最新提交。

## 任务范围与验证基准

- **影响路径**：`templates/agents-project.md`、`AGENTS.md`、`scripts/lib/agents-sections.mjs`、`scripts/lib/agents-defaults.mjs`、`scripts/compose-agents.mjs`、`scripts/review.mjs`、`scripts/handoff.mjs`、`scripts/lib/render.mjs`、`scripts/survey.mjs`、`scripts/lib/survey-ecosystem.mjs`、`kit/skills/lib/skill-discovery.mjs`、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/evidence-substance.mjs`、`kit/skills/lib/workflow-policy.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/lib/plan-index.mjs`、`kit/skills/lib/doc-locator.mjs`、`kit/skills/dev-flow/scripts/flow.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs`、`kit/skills/dev-flow/scripts/flow-sandbox.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs`、`kit/skills/dev-review/scripts/review-locks.mjs`、`kit/skills/dev-review/scripts/review-empirical-state.mjs`、`kit/skills/dev-review/scripts/review-empirical.mjs`、`kit/skills/dev-review/scripts/review-gates.mjs`、`kit/skills/dev-plan/scripts/doc-audit-helpers.mjs`、`kit/skills/dev-explore/scripts/repo-map-helpers.mjs`、`kit/skills/dev-govern/scripts/govern-audit.mjs`、`.agents/skills/`、`scripts/dev/fixtures-engine-hardening.mjs`、`scripts/dev/fixtures.mjs`、`scripts/dev/fixtures-onboarding-routing-rootfix.mjs` (new)、`scripts/dev/injections-data-onboarding-routing-rootfix.mjs` (new)
- **复用既有模块**：`kit/skills/lib/profile.mjs`（`resolveAuthoritativeTddPath`）、`kit/skills/lib/markdown-scan.mjs`（围栏判定规则）、`kit/skills/lib/skill-discovery.mjs`（`summarizeCustomSkills` 单源）、`kit/skills/lib/evidence-substance.mjs`（叶子辅助单源）、`kit/skills/dev-flow/scripts/flow-inspect.mjs`（既有 `opts.worktree` 判断）、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs`（既有无主任务认领流转）
- **本期不做**：不触碰并行切片独占文件（`import-graph.mjs`、`static-analyzer.mjs`、`govern-checks.mjs`、`govern-tests.mjs`、`govern-docs.mjs`、`static-gates.mjs`、`profile-sniffer.mjs`、`module-doc-extract.mjs`、`feature-map.mjs`、`static-evidence.mjs`、`verify-tools.mjs`、`scripts/dev/preflight.mjs`）；不放宽 `AGENTS_MANAGED_MAX_BYTES`（24KB）或 `AGENTS_MAX_BYTES`（30KB）预算常量；不引入第三方依赖。
- **门型与回滚路径**：two-way；局部可逆改动，直接 `git revert` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .` 即可回退。
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 必须对应一条可运行的命令或断言；完成并自测通过后勾选 `[x]`。

- [x] C1: `templates/agents-project.md` 源模板总字节 `<= 14500 B`，常规有远端仓完整渲染后受管总字节 `<= 14500 B`（相比改造前 `~19500 B` 净降 `>= 25%`），本仓 `AGENTS.md` 经 `node scripts/compose-agents.mjs .` 同步后 `<= 19500 B` 且 `node scripts/compose-agents.mjs . --check` 退出码 `0`。
- [x] C2: 正反双向验证路由完整性与署名门禁：当 `.agents/skills/.pf-manifest.json` 存在而 `AGENTS.md`（手写或受管）既无 `<!-- project-forge: begin 意图路由 -->` 也无 `.agents/skills/` 路由入口时，`review.mjs` 必报 `agents.missing-intent-routing`（`level=missing`）且 `compose-agents.mjs --check` 返回 `1`；补入路由后双绿。有远端仓在 `AGENTS.md`「## 取舍」登记 `git-identity` 后 `git.identity.placeholder` 消解为 `ok`；已配置上游跟踪且零领先新提交的存量远端仓或 `clone-readonly` 降级为 `notice`，而刚加远端未首推（无 `upstream`）、无远端新建或存在待推提交的占位署名仍拦截 `missing`。
- [x] C3: 正反双向验证 `handoff.mjs` 流式大文件扫描：`isNonEngineeringLargeAsset` 已删除；包含 300KB 干净大 Markdown/YAML 的仓库执行 `handoff.mjs --verify` 返回 `0`（`truncated=false`, `streamScannedLarge >= 1`）；在 300KB 文本尾部 280KB 处埋入 `project-forge` 受管占位标记行时必被流式扫出并返回 `1`；超过 16MB 上限（或不可读）时返回 `3` 且 `scanCoverage.unscannedFiles` 与文本输出包含精确相对文件名。
- [x] C4: 正反双向验证 `survey` 渲染与脚本嗅探：`render.mjs` 执行摘要缺口行包含非空 `g.text` 正文（消除 `git.shallow` 缺口说明全空行）；含 320 个自有技能的仓运行 `survey` 渲染的 Markdown 总字节 `< 20 KB`（`render.mjs` 与 `survey.mjs` 均复用单源 `summarizeCustomSkills` 折叠）；`package.json` 的 `"test": "jest --watch"` 配合 `"test:ci": "jest --ci"` 时，`survey-ecosystem.mjs` 探测到 `test:ci` 而非交互式 `test`，无非交互备选时不误选 `--watch`。
- [x] C5: 验证 `flow.mjs start --case 1 --worktree` 被 `parseStandardCli` 与 `--help` 正确接受并创建隔离 worktree（不再报未知参数），且不传 `--worktree` 的 `Case 1` 仍保留原地微调行为。
- [x] C6: 正反双向验证纯 Markdown 澄清低风险通路与 `promote` 出口：提供 `diffText` 且仅修改 `docs/TDD.md` 纯文本段落（不触 `arch-rules:` / `Dev Profile` / `<!-- section:`）时，`determineWorkflowPolicy` 判定 `riskTier='low'`、`requiredGates=[]`；未传 `diffText`（一律 fail-closed）或修改 `docs/TDD.md` 中的 `arch-rules:` 行时均判定非低风险。沙箱内仅改纯文档后执行 `flow.mjs promote` 保留 `caseType=1` 且 `policy.riskTier='low'`；改源码时仍正常升 `Case 2/3/4`；6 处运行时调用方（`flow-sandbox.mjs`、`flow-lifecycle.mjs`、`flow-lifecycle-helpers.mjs`、`review-empirical.mjs`、`review-locks.mjs` 两处）均透传 `diffText`。
- [x] C7: 正反双向验证 `flow-lifecycle-finalize.mjs` 架构图零误污：在存在 `docs/feature-map.json` 与 `docs/architecture-map.html` 的仓中，仅修改 `README.md` 或 `docs/TDD.md` 后执行 `finalize` 绝不重渲或 `git add` `docs/architecture-map.html`；修改 `src/*.mjs` 或 `docs/feature-map.json` 时正常重渲更新。
- [x] C8: 正反双向验证环境缺失分类与 `pnpm` 零污染：当 `review-pack.mjs check-empirical` 遇命令缺失（`exit=127` / `not found` / `ENOENT`）或依赖缺失（`Cannot find module` / 缺 `node_modules`）时，返回 `BLOCKED_ENV_UNAVAILABLE`（`exit 3`）、`escalateToBackend` 调用次数为 `0` 且不写脏只读审查 worktree（始终注入 `PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false`）；当真实单测断言失败时仍按外环策略返回 `BLOCKED_EMPIRICAL_FAILED` 并正常触发分级升级。
- [x] C9: 正反双向验证多代理沙箱待认领态与防自审/自合闭环：主调度不传 `--agent` 执行 `flow.mjs start --sandbox` 时账本进入 `pendingClaim=true`（`implementerId=null, implementers=[]`）；在沙箱态执行 `flow.mjs claim --agent impl-worker` 清零 `pendingClaim`、登记 `implementers[]` 且不破坏 `sandbox-*` 状态；低风险免认领经 `promote`（不传 `--agent` 时不回写伪实施者）后 `submit --agent impl-worker` 同样回写 `implementerId`/`implementers[]` 并清零 `pendingClaim`，保证后续同人自审/自合被 `SELF_REVIEW_REJECTED`/`BLOCKED_SELF_MERGE` 拦截；`coordinator`/`reviewer` 代提仍被硬阻断，且已由 `impl-a` 认领后 `impl-b` 无 `--takeover` 提交仍被硬阻断。
- [x] C10: 正反双向验证存量文档零炸裂与裸目录去误报：`docs/specs/240101-legacy-api-spec.md` 无受管 frontmatter 时 `isManagedPlanDoc` 返回 `false` 且 `doc-plan.mjs audit .` 0 error；带受管 `kind: spec` 但内容残缺的文档仍返回 `true` 并被拦截。文档表格内含裸单段目录字面量如反引号 `internal/` 或 `pkg/` 时不报 `HALLUCINATED_PATH`，而不存在的两段路径如 `internal/nonexistent.go` 仍严格报 `HALLUCINATED_PATH`。
- [x] C11: 验证 5 处硬编码 `'docs/TDD.md'` 均已收敛至 `resolveAuthoritativeTddPath(repoRoot)`：在声明 `tdd-authority: ARCHITECTURE.md`（且无 `docs/TDD.md`）的仓中，`review-gates.mjs`、`plan-index.mjs`、`doc-locator.mjs`、`repo-map-helpers.mjs`、`govern-audit.mjs` 均正确解析并识别 `ARCHITECTURE.md`；在声明 `no-tdd` 的仓中不误检 `docs/TDD.md`。
- [x] C12: 全仓工程门禁全绿、零越界与架构红线守恒：未触碰任何并行 E10A 独占文件；全部改动 `.mjs` 文件严格 `<= 800` 行且 `SCC = 0`；`preflight` / `gap-coverage` / `fixtures` / `verify-injections` / `compose-agents --check` / `equip --check` / `review` / `govern-audit` 全部退出码 `0`。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 编写 `scripts/dev/fixtures-onboarding-routing-rootfix.mjs` (new) 覆盖 C1–C11 失败回归用例 | 运行目标夹具用例确认失败（Red） | SPEC 经独立 Critique 并获批 |
| 2 | 实现底层叶子与单源函数（`exit-codes.mjs`、`skill-discovery.mjs`、`evidence-substance.mjs`、`doc-frontmatter.mjs`、`doc-audit-helpers.mjs`）及 5 处 TDD 单源收敛 | `node scripts/dev/preflight.mjs` 与 C10/C11 夹具转绿 | 步骤 1 |
| 3 | 实现无死锁流转、图谱零误污、环境缺失阻断与多代理待认领闭环（`flow.mjs`、`workflow-policy.mjs`、`flow-lifecycle-helpers.mjs`、`flow-lifecycle-hooks.mjs`、`flow-lifecycle.mjs`、`flow-merge-claim.mjs`、`flow-sandbox.mjs`、`flow-lifecycle-finalize.mjs`、`review-locks.mjs`、`review-empirical-state.mjs`、`review-empirical.mjs`），运行 `node scripts/equip.mjs .` | C5–C9 夹具与 `node scripts/equip.mjs . --check` 全绿 | 步骤 2 |
| 4 | 瘦身 `templates/agents-project.md` 并实现路由完整性与署名门禁、`handoff.mjs` 流式大文件扫描、`render.mjs`/`survey.mjs`/`survey-ecosystem.mjs` 修复，运行 `node scripts/compose-agents.mjs .` | C1–C4 夹具、`node scripts/compose-agents.mjs . --check` 与 `node scripts/review.mjs .` 全绿 | 步骤 3 |
| 5 | 校准 `scripts/dev/fixtures-engine-hardening.mjs`，新增 `scripts/dev/injections-data-onboarding-routing-rootfix.mjs` (new)，跑通全量门禁与故障注入复验 | `preflight` / `gap-coverage` / `fixtures` / `verify-injections --jobs 4` / `govern-audit` 全绿且 `.mjs <= 800L` | 步骤 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 瘦身 `templates/agents-project.md` 误删机械契约锚点 | 改动了 `FINISH_STEPS`、`DUAL_LOOP_RULES`、`I9`/`I9b`/`I9e`/`I995` 等精确匹配句 | 第 6 步 7 步列表与关键锚点逐字原样保留，改后立即跑 `preflight.mjs` 与 `verify-injections.mjs --jobs 4` |
| 逼近 800 行上限（`workflow-policy.mjs` 794L、`doc-locator.mjs` 782L、`review-empirical.mjs` 784L） | 在大文件直接堆砌新辅助函数 | 纯辅助逻辑统一下沉至 `evidence-substance.mjs`（187L）与 `skill-discovery.mjs`（557L），确保全仓改动文件 `<= 800L` |
| 误触并行 E10A 独占文件导致合流冲突 | 修改了 `profile-sniffer.mjs`、`static-gates.mjs`、`preflight.mjs` 等独占路径 | 全部命令嗅探改在 `scripts/lib/survey-ecosystem.mjs`，合前跑 `git diff --name-only` 逐文件核查零重叠 |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（规划初稿完成，待通过 `doc-plan.mjs audit` 与 Living Visual Brief 生成后提交独立 Critique）
- **待拍板事项**：无
- **下一步第一件事**：在规划阶段完成 `doc-plan.mjs audit` 0 error / 0 warning 与 Living Visual Brief 投影，随后交独立 Critique 评审。

## 澄清与补充记录

- Round 1 Critique 修订闭环（`crit-slice-e10b-r1`）：已同步吸收 F1（无 `diffText` fail-closed + 6 处调用方透传 + 下沉 `evidence-substance.mjs`）、F2（`flow-merge-claim.mjs` + `flow-lifecycle-hooks.mjs` + `flow-lifecycle.mjs` + `flow-sandbox.mjs` 完整 `pendingClaim` 与防自审/自合闭环）、F3（补全 `templates/agents-project.md` 三组必保锚点）与 F4（`StringDecoder` 跨块安全、`upstream` 署名守卫与 `<= 800L` 余量策略）。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `PRD`/`SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：`edit-gate --changed --final`（0 blocker）、`cli-parity`、`exit-code-parity`、`fixtures --domain onboarding-routing-rootfix`（11/11）、`verify-injections --only I1301..I1306`（6/6）、`compose-agents --check`、`equip --check`、`review`、`govern-audit` 及 `flow.mjs verify --mode gate`（`merge-gate.mjs` 12/12 全绿）。
- **文档同步检查**：已同步 `AGENTS.md`、`docs/TDD.md`、`.agents/skills/**` 与 `docs/architecture-map.html`，未触碰并行 E10A 独占文件。
- **遗留问题**：无。
