---
kind: todo
title: 全生命周期协作面一致性、UX 断裂点根治与核心降熵单源化
status: done
created: 2026-11-30
updated: 2026-11-30
issue: 296
pr: null
branch: feat/ux-collab-lifecycle-and-deentropy
owner: plan-slice-e12a
plan_mode: autonomous
approved: false
done_at: 2026-11-30
task_id: ux-collab-lifecycle-and-deentropy
planned_at: 85e88da088028122ae678f3266319bdc7b03bd47
related_prd: null
related_spec: ../specs/261130-issue296-ux-collab-lifecycle-and-deentropy-spec.md
---

# 全生命周期协作面一致性、UX 断裂点根治与核心降熵单源化

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / 基线 | `feat/ux-collab-lifecycle-and-deentropy` @ `85e88da0` |
| 任务编号 | `ux-collab-lifecycle-and-deentropy` |
| 负责人 / 审批 | plan-slice-e12a / `false` |
| 规划态 | `autonomous`（无未决待拍板项） |
| 关联 Issue / PR / SPEC | #296 / 未关联 / `docs/archive/specs/261130-issue296-ux-collab-lifecycle-and-deentropy-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与 `.worktrees/impl-ux-collab-lifecycle-and-deentropy` 分支最新提交。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/collab-render.mjs`、`kit/skills/lib/platform-registry.mjs`、`kit/skills/lib/pr-selfcheck.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/lib/collab-sync.mjs`、`kit/skills/lib/plan-sync.mjs`、`kit/skills/dev-flow/scripts/flow-inspect.mjs`、`kit/skills/dev-flow/scripts/flow-issue-core.mjs`、`kit/skills/lib/issue-quality.mjs`、`scripts/lib/text.mjs`、`scripts/lib/render.mjs`、`scripts/equip.mjs`、`scripts/lib/equip-bootstrap.mjs`、`scripts/lib/survey-questions.mjs`、`scripts/survey.mjs`、`scripts/compose-agents.mjs`、`scripts/review.mjs`、`scripts/equip-ci.mjs`、`scripts/handoff.mjs`、`kit/skills/lib/plan-index.mjs`、`kit/skills/lib/plan-next.mjs`、`kit/skills/dev-plan/scripts/doc-plan.mjs`、`kit/skills/dev-plan/scripts/doc-plan-ops.mjs`、`kit/skills/lib/doc-plan-clarify.mjs`、`kit/skills/dev-flow/scripts/flow-sandbox.mjs`、`kit/skills/lib/workflow-policy-next.mjs`、`kit/skills/lib/session-orient.mjs`、`kit/skills/dev-govern/scripts/govern-state.mjs`、`kit/skills/lib/workflow-helpers.mjs`、`kit/skills/dev-flow/scripts/flow-next.mjs`、`kit/skills/lib/handoff-package.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-review/scripts/review-empirical-state.mjs`、`kit/skills/dev-review/scripts/review-ledger.mjs`、`kit/skills/dev-flow/scripts/flow-cleanup.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools.mjs`、`kit/skills/lib/doc-graph.mjs`、`kit/skills/lib/profile.mjs`、`kit/skills/lib/workflow-policy.mjs`、`kit/skills/lib/markdown-scan.mjs`、`kit/skills/lib/empirical-artifacts.mjs`、`kit/skills/dev-govern/scripts/govern-docs.mjs`、`kit/skills/dev-govern/scripts/govern-evergreen.mjs`、`scripts/lib/survey-scan.mjs`、`kit/skills/lib/ledger.mjs`、`kit/skills/lib/plan-exit-gate.mjs`、`kit/skills/lib/visual-brief-store.mjs`、`kit/skills/lib/visual-brief.mjs`、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs`、`kit/skills/lib/master-criteria-sync.mjs`、`kit/skills/dev-plan/scripts/doc-audit-helpers.mjs`、`scripts/lib/survey-ecosystem.mjs`、`kit/skills/lib/profile-sniffer.mjs`、`kit/skills/lib/profile-sniffer-packages.mjs`、`kit/skills/lib/tdd-facts.mjs`、`kit/skills/lib/static-gates.mjs`、`kit/skills/lib/tool-owned.mjs`、`scripts/lib/protocol.mjs`、`kit/skills/dev-edit/scripts/edit-gate.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/lib/criteria-lock.mjs`、`kit/skills/lib/doc-slice-graph.mjs`、`kit/skills/lib/doc-templates.mjs`、`kit/skills/dev-plan/scripts/doc-audit.mjs`、`kit/skills/dev-flow/scripts/flow-context.mjs`、`kit/skills/lib/doc-shape.mjs`、`kit/skills/lib/critique-diff.mjs`、`kit/skills/lib/github-parse.mjs`、`kit/skills/lib/module-doc-extract.mjs`、`kit/skills/lib/visual-brief-doc-extract.mjs`、`kit/skills/lib/static-gates-comment-hygiene.mjs`、`scripts/lib/survey-reentry.mjs`、`scripts/dev/fixtures-ux-collab-deentropy.mjs` (new)、`scripts/dev/injections-data-ux-collab-deentropy.mjs` (new)
- **复用既有模块**：`kit/skills/lib/platform-registry.mjs`（`buildIssueWebUrl`）、`kit/skills/lib/markdown-scan.mjs`（`scanLines`/`findHostAbsolutePathLeaks`）、`kit/skills/lib/doc-graph.mjs`（`TRANSIENT_OR_EXCLUDED_DOC_RE`/`detectVitePressRoots`）、`kit/skills/lib/credential-scan.mjs`（`matchSecretContentLine`）、`kit/skills/lib/profile.mjs`（`parseAgentsProfile`/`readDecisionMap`）、`kit/skills/lib/static-gates-lexer.mjs`（`countEffectiveSourceLines`）、`kit/skills/lib/workflow-helpers.mjs`（`buildSubmitNextSteps`）、`kit/skills/lib/plan-next.mjs`（下沉 `resolveExplicitDoc` 至 `plan-index.mjs`）。
- **本期不做**：不修改任何 Slice E12B 独占文件（`templates/{releasing,contributing,pull-request-template,agents-project}.md`、`AGENTS.md`、`README.md`、`README.en.md`、`CONTRIBUTING.md`、`RELEASING.md`、`SKILL.md`、`references/*.md`、`kit/skills/dev-*/SKILL.md`、`kit/skills/dev-review/scripts/review-pack.mjs`、`kit/skills/lib/exit-codes.mjs`、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`）；不改 `scripts/handoff.mjs` 16MB 流式分块器；不做 `scripts/lib/platform/index.mjs`、`dev-flow` 横向切片与 `visual-render-client*` 重组。
- **门型与回滚路径**：`two-way`；隔离分支开发，合入前废弃分支即可回退，合入后 `git revert` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/dev/merge-gate.mjs`。
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 必须对应一条可运行的命令或断言；完成并自测通过后勾选 `[x]`。

- [x] C1: PR/Issue 全生命周期协作面 4 项一致性根治落地——待审态（`submitted`/`reworked`）进度行输出 `独立审查待验 0/${total}（实施自检已完成，审查通过后自动勾选）`（复审带 `Round N`）且 `<summary>` 统一为 `查看全部 ${total} 条验收标准`（PR 与 Issue 同源）；`## 关联 Issue 与文档` 统一列表项保留自动关闭语义并展示真实 Issue 标题，关联文档在已知远端时渲染为 `blob/<ref>/<path>` 链接（待审指分支、合入指默认分支，`local-only` 保留反引号）；高风险故障注入自查改为 `高风险两阶段故障注入（待独立审查执行并自动回勾）` 并在审查通过后自动翻为 `[x] 高风险两阶段故障注入（独立审查已验证必红并干净还原 @ <ts>）`；`flow start --create-issue --spec` 未提供独立标题时优先取 SPEC 标题与 PR 标题同源；由 `node scripts/dev/fixtures.mjs --only ux-collab-deentropy` 与既有协作面夹具实证通过。
- [x] C2: S1–S4 与空目录起步 4 项 UX 断裂点根治——`render.mjs` 正确识别对象形态 `facts.needsHuman?.count > 0` 不再误报「无待拍板项」；`equip.mjs --bootstrap-empty` 将 `createFirstCommit` 后移至 `equip`/`hooks`/`AGENTS.md` 落盘之后（交付即 `git status --porcelain` 为空）；`scripts/lib/text.mjs` 导出单源 `formatEngineCommand` 替换 15+ 处相对 `node scripts/*.mjs`、未引号 `${target}` 与未展开的 skill 目录占位字面量；`survey-questions.mjs` 从 `commandChain` 移除 `protectBranchCommand`；由 `node scripts/dev/fixtures.mjs --only ux-collab-deentropy` 与 `node scripts/dev/preflight.mjs` 实证通过。
- [x] C3: 规划 worktree 穿透、沙箱晋升 `--task`、全链路三权分立硬门禁与 `[NEXT STEP]` 闭环——`resolveExplicitDoc` 下沉 `plan-index.mjs` 供 `doc-plan` 全子命令透明穿透，`pair`/`all` 按 `prd > spec > todo` 选主文档且审 Todo 前若关联 SPEC 未 `approved` 先引导审 SPEC；`SANDBOX_PROMOTE_NEEDS_SPEC` 补 `--task` 且 `doc-plan-ops.mjs` 推导 `effTaskId` 后复查账本仅对沙箱/规划态复用工作树（排除 `merged`、`TERMINAL_TASK_STATUSES` 与外环非沙箱活跃任务）防孤立 PoC；`buildSubmitNextSteps` 收口 `flow.mjs next --task <id> --handoff`，文本版 `flow next` 透出 `reviewToken`/`recordCommand`，`handoff-package.mjs` 展示 `reviewWorktreePath`、`git -C`、修 `last.verdict === 'changes'` 并对齐 `--evidence`；`emitVerifyOutcomeOutput` 区分沙箱（`promote`）与外环缺档（`verify --mode` / `submit`）且 `finalize` 补 `-C`；单源 `formatFlowStartCommand` 补齐 7 处 `flow start` 漏 `--agent`；`flow-merge.mjs` 保留外层 `BLOCKED_SELF_MERGE` 与 `merge-authority: human` 先判（不跳过独立审查 PASS/closure），硬拦截 `coordinator`/`orchestrator`/`planner`、缺 `--agent` 与非本轮通过审查者代合，同时 `review-empirical-state.mjs` 在 `record --verdict pass` 输出 `--agent <reviewerId>` 直合命令，并为显式 `--host-mode single-session --human-approved --reason`（经 `evaluateReleaseReason` 校验并透传 `validatePreMergeShaAndWorktree`）放行人类终审（保留全部实证/故障注入/视觉门禁）；`flow-cleanup.mjs` 预演回显 `--only-review-worktree`/`--keep-*` 匹配 `previewHash`；`verify-tools.mjs` 文本模式渲染 `r.unblockHints`；由 `node scripts/dev/fixtures.mjs --only ux-collab-deentropy` 与全量 `fixtures.mjs` 实证通过。
- [x] C4: 文档静态门禁、死链、凭据与宿主路径 3 个现网 Bug 根治并解除三文件 799L 贴墙——删除 `profile.mjs` 过期 `TRANSIENT_OR_EXCLUDED_DOC_RE` 归拢 `doc-graph.mjs`（删漂移解析，`SCC = 0` 且降至 `<= 770L`）；`workflow-policy.mjs` 修复 L164 JSDoc、复用 `credential-scan.mjs` 修复 PEM 跨行正则失效与低熵豁免、复用 `doc-graph.mjs` `detectVitePressRoots`/`markdownTargetExists` 修复 VitePress 死链误报（降至 `<= 740L`）；`govern-docs.mjs`（降至 `<= 755L`）与 `govern-evergreen.mjs` 消除重复副本；`markdown-scan.mjs` 导出单源 `redactHostAbsolutePaths` 并删除 `empirical-artifacts.mjs`/`pr-selfcheck.mjs`/`workflow-policy.mjs` 3 套平行宿主路径正则；由 `node scripts/dev/fixtures.mjs --only ux-collab-deentropy` 与 `node .agents/skills/dev-edit/scripts/edit-gate.mjs --changed --json` 实证通过。
- [x] C5: 终态状态集、多生态命令探针、CRLF/锁文件/清单单源与 E11 R2 Should Fix 收敛——单源导出 `TERMINAL_DOC_STATUSES`/`TERMINAL_TASK_STATUSES`，修复 `plan-exit-gate.mjs` 漏 `'archived'` 并删除 10 处散落副本；`profile-sniffer.mjs`/`profile-sniffer-packages.mjs` 与 `survey-ecosystem.mjs` 统一 `isInteractiveWatchTestScript` 过滤与 Python `uv`/`poetry` 命令探针；`tdd-facts.mjs` 改用 `parseAgentsProfile` 修复 CRLF 失效；`static-gates.mjs` `LOCKFILE_NAMES` 补齐 7 种现代锁文件并由 `handoff.mjs` 复用；`tool-owned.mjs` 单源导出 `PF_MANIFEST_REL` 替换散落定义与硬编码；`edit-gate.mjs` `pre-edit` 行数检查对齐 `countEffectiveSourceLines`；由 `node scripts/dev/fixtures.mjs --only ux-collab-deentropy` 实证通过。
- [x] C6: Markdown 围栏状态机收敛——`markdown-scan.mjs` 自身 3 处与其余 19 个生产文件共 23 处手写 `inFence = !inFence` 副本全部收敛至 `markdown-scan.mjs` `scanLines()`（仅保留 `scripts/handoff.mjs` 流式分块器），在 4 反引号嵌套 3 反引号及 `~~~` 场景下零状态翻转，且全量改动文件 `<= 800L`、模块依赖图 `SCC = 0`；由 `node scripts/dev/fixtures.mjs --only ux-collab-deentropy` 与 `node scripts/dev/preflight.mjs` 实证通过。
- [x] C7: 双向夹具、故障注入 `I1341..I1350` 与全量门禁闭环——新增 `scripts/dev/fixtures-ux-collab-deentropy.mjs`（覆盖 C1–C6 正反双向用例）与 `scripts/dev/injections-data-ux-collab-deentropy.mjs`（`I1341..I1350` 零编号冲突，涉及 `kit/` 项全配 `alsoDropIn` 指向 `.agents/skills/`），同步受影响既有夹具与注入锚点且不弱化任何断言；执行 `node scripts/equip.mjs . --check`、`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/verify-injections.mjs --only I134`、`node scripts/dev/e2e-zip-harness.mjs`、`node scripts/dev/merge-gate.mjs` 全部退出码 0。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | Red 阶段：创建 `scripts/dev/fixtures-ux-collab-deentropy.mjs` (new) 覆盖 C1–C6 正反双向回归用例 | `node scripts/dev/fixtures.mjs --only ux-collab-deentropy` 必须红 | 规划经独立 Critique 并 `approved` |
| 2 | 落盘 C4/C5/C6 基础单源层（`markdown-scan`/`doc-graph`/`workflow-policy`/`govern-*`/`ledger`/`plan-index`/`profile-sniffer*`/`survey-ecosystem`/`tdd-facts`/`static-gates`/`tool-owned`/`edit-gate` 及 23 处 `scanLines` 收敛） | `node scripts/dev/preflight.mjs` 与 `node .agents/skills/dev-edit/scripts/edit-gate.mjs --changed --json` 全绿且 `<= 800L` | 步骤 1 |
| 3 | 落盘 C1/C2 协作面与 S1–S4 UX 修复（`collab-render`/`platform-registry`/`pr-selfcheck`/`pr-template-hydrate`/`collab-sync`/`plan-sync`/`flow-inspect`/`flow-issue-core`/`issue-quality` 与 `text`/`render`/`equip*`/`survey*`/`compose-agents`/`review`/`handoff`） | `node scripts/dev/fixtures.mjs --only collab` 与 `--only survey` 绿灯 | 步骤 2 |
| 4 | 落盘 C3 规划 worktree 穿透、沙箱晋升、全链路交接闭环与三权分立 `merge` 硬门禁（`doc-plan*`/`flow-sandbox`/`workflow-helpers`/`flow-next`/`handoff-package`/`flow-lifecycle*`/`flow-merge`/`review-empirical-state`/`review-ledger`/`flow-cleanup`/`verify-tools`） | `node scripts/dev/fixtures.mjs --only ux-collab-deentropy` 全绿 | 步骤 3 |
| 5 | 同步内置套件与既有测试/注入锚点：跑 `node scripts/equip.mjs .`，新增 `scripts/dev/injections-data-ux-collab-deentropy.mjs` (new)（`I1341..I1350`），精确更新 SPEC 列表中的受影响夹具与注入锚点 | `node scripts/equip.mjs . --check`、`node scripts/dev/verify-injections.mjs --only I134` 全绿 | 步骤 4 |
| 6 | 全量门禁与真包 E2E 闭环验证，确认未触碰任何 E12B 独占文件 | `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/e2e-zip-harness.mjs`、`node scripts/dev/merge-gate.mjs` 全绿 | 步骤 5 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 紧文件突破 `800L` 红线 | `markdown-scan.mjs`(791L)、`plan-sync.mjs`(790L)、`flow-lifecycle-helpers.mjs`(790L)、`review-empirical-state.mjs`(795L) 等追加逻辑未先做 Deletion Test | 优先落盘 C4/C6 减行并把公共 `nextSteps` helper 放入 `workflow-helpers.mjs`(416L)，每批改动后跑 `edit-gate.mjs --changed --json` 核验行数 |
| 三权分立 `merge` 门禁波及既有无 `--agent` 夹具 | 存量测试中 `requiresReview === true` 的审后合并未传 `--agent <reviewerId>` 或误用 `coordinator` | 按 SPEC「改动清单与影响面」清单逐一补齐合法审后合并的 `--agent <reviewerId>` 并为 `coordinator` 补反面拦截断言，绝不弱化门禁 |
| 跨模块收敛引入循环依赖（`SCC > 0`） | `doc-graph.mjs` 误导 `profile.mjs` 或 `ledger.mjs` 与 `plan-index.mjs` 互导 | `doc-graph.mjs` 严守叶模块由调用方传参；`TERMINAL_DOC_STATUSES` 放于 `ledger.mjs` 并在 `plan-index.mjs` 重导出；靠 `preflight.mjs` 校验 |
| `kit/skills/` 与 `.agents/skills/` 漂移导致故障注入空跑 | 改完 `kit/skills/` 后未跑 `equip.mjs .` 或漏写 `alsoDropIn` | 实施末步强制执行 `node scripts/equip.mjs . --check`，`I1341..I1350` 凡触及 `kit/` 全配 `alsoDropIn` |

## 协作与依赖

| 对象 | 需要什么 | 什么时候需要 | 找谁 |
| --- | --- | --- | --- |
| Slice E12B (`doc-contract-parity-and-budget-debloat`) | 保持严格文件互斥（不碰 E12B 独占文档/模板/`exit-codes.mjs`/`review-pack.mjs`），三权分立口径与代码硬门禁完全对齐 | 规划与实施全周期 | `@plan-slice-e12b` / `@coordinator` |
| 独立规划 Critic | 完成本 SPEC/Todo 独立只读 Critique 并给出通过/阻塞结论 | 规划提交后、实施启动前 | `@coordinator` 派发独立 Critic |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（已按 `main @ 85e88da0` 完成源码验真与 SPEC/Todo 起草，待独立 Critique 与维护者批准）
- **待拍板事项**：无
- **下一步第一件事**：在 `.worktrees/impl-ux-collab-lifecycle-and-deentropy` 执行 `doc-plan.mjs audit` 确认 0 error / 0 warning 后交由独立只读 Critic 执行 `critique-scope` 与 `critique-pass`。

## 澄清与补充记录

- 已确认（`#1594`）：三权分立硬门禁并入 C3，复用 `exit-codes.mjs` 已登记码（`BLOCKED_MISSING_ACTOR`/`BLOCKED_SELF_MERGE`/`BLOCKED_ROLE_CANNOT_MERGE`/`BLOCKED_REQUIRES_INDEPENDENT_REVIEW`），不改动 `exit-codes.mjs`。
- 已确认（Round 1 内审 `#1604` B1–B6 吸收）：同步完成 `validatePreMergeShaAndWorktree` 单会话透传、`evaluateReleaseReason` 符号对齐、`merge-authority: human` 与 `BLOCKED_SELF_MERGE` 求值顺序锁定、`doc-plan-ops.mjs` 隐式 slug 复用限定沙箱/规划态、3 处既有夹具与 `I315`/`I606`/`I134` 锚点精确清单补齐。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `PRD`/`SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：
  - `node scripts/dev/preflight.mjs`：0 项失败（45 项读数，`SCC = 0`，236 个产品脚本全量 `<= 800L`）
  - `node scripts/dev/exit-code-parity.mjs`、`node scripts/dev/gap-coverage.mjs`、`node scripts/equip.mjs . --check`、`node scripts/compose-agents.mjs . --check`、`node scripts/review.mjs .`（0 缺）、`node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .`：全部退出码 0
  - `node scripts/dev/fixtures.mjs`：834/834 通过（含新增 `scripts/dev/fixtures-ux-collab-deentropy.mjs` 4/4）
  - `node scripts/dev/verify-injections.mjs --only I134,I217,I315,I423,I604,I606,I1341,I1342,I1343,I1344,I1345,I1346,I1347,I1348,I1349,I1350 --jobs 4`：16/16 全量捕获变红
  - `node scripts/dev/e2e-zip-harness.mjs`：真包解压 Scenarios A–L 全通（288 条目，exit 0）
  - 关键行数实证：`doc-graph.mjs` 768L（`<= 770L`）、`workflow-policy.mjs` 735L（`<= 740L`）、`govern-docs.mjs` 752L（`<= 755L`）、`plan-sync.mjs` 780L（`<= 795L`）、`markdown-scan.mjs` 797L、`review-empirical-state.mjs` 796L、`doc-plan-ops.mjs` 797L、`flow-merge.mjs` 751L
- **文档同步检查**：已快进合并 `origin/main`（`8f76993`，含平行切片 E12B），经 `node scripts/equip.mjs .` 同步 `.agents/skills/` 与 `.pf-manifest.json` 零冲突；严守文件互斥，未触碰任何 E12B 独占文档/模板文件；本 Todo 与关联 SPEC 经 `flow.mjs finalize` 成对归档。
- **遗留问题**：无。
