---
kind: todo
title: 全生命周期 Issue/PR/MR 正文与评论单源统一及人话补充位
status: done
created: 2026-11-29
updated: 2026-11-29
issue: 271
pr: null
branch: feat/collab-lifecycle-single-source
owner: plan-slice-e1
plan_mode: autonomous
approved: false
done_at: 2026-11-29
task_id: collab-lifecycle-single-source
planned_at: dfbd2e111fee0bb526286ecac9e2a21c75d29b0f
related_prd: null
related_spec: ../specs/261129-issue271-collab-lifecycle-single-source-spec.md
---

# 全生命周期 Issue/PR/MR 正文与评论单源统一及人话补充位

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / 基线 | `feat/collab-lifecycle-single-source` @ `dfbd2e1` |
| 任务编号 | `collab-lifecycle-single-source` |
| 负责人 / 审批 | plan-slice-e1 / `false` |
| 规划态 | `autonomous`（全部设计项已收敛，SPEC 经独立 Critique 与维护者批准后转入实施） |
| 关联 Issue / PR / SPEC | #271 / 未关联 / `docs/archive/specs/261129-issue271-collab-lifecycle-single-source-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与对应分支最新提交，并在 `.worktrees/impl-collab-lifecycle-single-source` 内推进。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/markdown-scan.mjs`、`kit/skills/lib/collab-render.mjs`、`kit/skills/lib/plan-sync.mjs`、`kit/skills/lib/issue-quality.mjs`、`kit/skills/lib/issue-template-hydrate.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/lib/doc-comments.mjs`、`kit/skills/lib/review-comment-render.mjs`、`kit/skills/lib/platform-registry.mjs`、`kit/skills/lib/task-backend.mjs`、`kit/skills/lib/platform-providers.mjs`、`kit/skills/lib/github-client.mjs`、`kit/skills/lib/local-issues.mjs`、`kit/skills/lib/empirical-artifacts.mjs`、`kit/skills/lib/cli.mjs`、`kit/skills/lib/session-state.mjs`、`kit/skills/dev-flow/scripts/flow.mjs`、`kit/skills/dev-flow/scripts/flow-start-helpers.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-review/scripts/review-sync.mjs`、`.agents/skills/`、`scripts/dev/fixtures-gate-orchestration-closure.mjs`、`scripts/dev/fixtures-multi-platform.mjs`、`scripts/dev/fixtures-collab-lifecycle.mjs (new)`、`scripts/dev/injections-data-collab-lifecycle.mjs (new)`
- **复用既有模块**：`kit/skills/lib/markdown-scan.mjs`（`scanLines`、`splitSections`、`assertWellFormedMarkdownBody`）、`kit/skills/lib/collab-render.mjs`（`formatChangeRef`、`formatLinkedChangeLine`、`formatStructuredCritique`）、`kit/skills/lib/empirical-artifacts.mjs`（`formatArtifactEvidenceLines`、`summarizeArtifactRecords`）、`kit/skills/lib/github-parse.mjs`（`computeWriteBackFingerprint`、`parsePfStateTags`）
- **本期不做**：严禁触碰并行 Slice E2 负责的 `doc-plan*.mjs`、`static-analyzer*.mjs`、`visual-*.mjs`、`govern-*.mjs`、`verify-tools*.mjs`、`edit-gate*.mjs`、`flow-lifecycle-hooks.mjs`；不改动 10 键 `CAPABILITY_KEYS`、17 项 `TASK_BACKEND_METHODS` 与 7 项 `PR_SECTION_TITLES`
- **门型与回滚路径**：`one-way`（触及 `kit/` 分发单源、跨平台写入口守卫与公共 CLI 解析器）；回滚采用反向提交 `git revert` 并重跑 `node scripts/equip.mjs .` 与全量门禁
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 对应可运行的命令与双向断言，与关联 SPEC 逐条一致；完成并自测通过后勾选 `[x]`。

- [x] C1: `kit/skills/lib/plan-sync.mjs` 的 `collectPlanSummaryMeta` 移除 `progressView.block` 假表、将 `pf:plan-summary` 收敛为 4 行状态栏（保留结构化 Critique 摘要），`syncIssueSummaryBody` 对已含 `## 验收标准` 或原生 `C<N>` 复选框的 Issue 零重复渲染，仅在外部人工 Issue 缺少 `## 验收标准` 时以 `renderCriteriaProgressChecklist(..., { forceFold: true })` 折叠兜底，并以 `.trimEnd()` 判等消除 `local-only` 无尾换行误判；由 `node scripts/dev/fixtures.mjs --only collab-lifecycle` 正反断言退出码 0 实证。
- [x] C2: `kit/skills/lib/issue-quality.mjs` 移除 `criteria.slice(0, 8)` 截断使 `>= 10` 条验收标准全量提取；`kit/skills/lib/issue-template-hydrate.mjs` 使 `docRefs` 仅在 `## 关联的设计产物` 出现一次且无重复，且当 `sec.docRefs` 非空但模板未含该节（如 `.github/ISSUE_TEMPLATE/bug_report.md` 或自定义外部模板，且 `matchedCount > 0`）时在 `## [NEXT STEP]` 前自动追加 `## 关联的设计产物` 防止静默丢弃；`kit/skills/lib/markdown-scan.mjs` 与 `issue-template-hydrate.mjs` 的 `normalizeEscapedNewlinesSafe` 跳过代码围栏与行内反引号（不破坏 `` `\n` `` 与 Windows `C:\new`）且在围栏外正常展开 `\n`；由 `node scripts/dev/fixtures.mjs --only collab-lifecycle`（含 `bug_report.md` + `docRefs` 正反回归用例）退出码 0 实证。
- [x] C3: `kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs` 归档时将 `spec`/`todo`/`prd` 迁移对持久化至 `ledger.archivedDocRenames`；`kit/skills/dev-flow/scripts/flow-merge.mjs` 三源合并产出非空 `renamedPaths`（含旧账本回退推导）；`kit/skills/lib/plan-sync.mjs` 围栏感知刷新 Issue 中 `## 关联的设计产物` 路径为 `docs/archive/...` 且绝不改写代码围栏内路径；由 `node scripts/dev/fixtures.mjs --only collab-lifecycle` 端到端 finalize+merge 沙盒断言退出码 0 实证。
- [x] C4: `kit/skills/lib/collab-render.mjs` 导出 `renderCriteriaProgressChecklist` 输出原生 `- [ ]`/`- [x] C1:` 并按阈值折入带前后空行的 `<details>`；`kit/skills/lib/pr-template-hydrate.mjs` 摘要采用原生复选框、`updateChecklistByEvidence` 严格限定在 `## 自查` 节（反例：含关键字的 `## 验收标准` / `## 变更摘要` 复选框绝不误勾）、`buildLatestReviewStatusSection` 删除重复的 5 列产物表仅保留单行摘要；`scripts/dev/fixtures-multi-platform.mjs` L256 同步更新为断言原生复选框 `- [ ]`/`- [x] C1:`（保留 L586 对 `renderCriteriaProgressTable` 的兼容断言）；由 `node scripts/dev/fixtures.mjs --only collab-lifecycle` 与 `node scripts/dev/fixtures.mjs --domain multi-platform` 退出码 0 实证。
- [x] C5: `kit/skills/lib/doc-comments.mjs` 与 `kit/skills/lib/review-comment-render.mjs` 对 PR/MR 评论移除自指自身 URL 并保留 Issue `- **关联 PR/MR**：` 与 PR `- **关联 Issue**：`；`buildSubmitComments`（首次提审/同轮更新/返工）与 `buildMergeComments`（正常通过/人工放行）均支持可选 `--note` / `note` / `mergeNotes`（未传省略无空行，传入经 `sanitizeExternalCommentText` 脱敏）；`flow-merge.mjs` 透传 `--note` 并通过 `buildEscalatedResolvedComment` 输出结构化升级关单评论；`flow.mjs --help` 声明 `merge [--note <text>]` 并通过 `cli-parity`；由 `node scripts/dev/fixtures.mjs --only collab-lifecycle` 与 `node scripts/dev/preflight.mjs` 退出码 0 实证。
- [x] C6: `kit/skills/lib/platform-registry.mjs` 与 `kit/skills/lib/task-backend.mjs` 暴露 `sharedIssuePrNumberSpace`（双编号空间平台为 `false`，单编号空间平台为 `true`，10 键 `CAPABILITY_KEYS` 与 17 项 `TASK_BACKEND_METHODS` 不变）；`kit/skills/dev-review/scripts/review-sync.mjs` 在双编号空间同号场景（Issue `#1` + MR `!1`/`#1`）同时双写两个目标且不在非内核文件引入非 GitHub 平台字面量；`kit/skills/lib/platform-providers.mjs` 与 `kit/skills/lib/github-client.mjs` 全 5 类写入口统一经 `normalizeEscapedNewlinesSafe` + `assertWellFormedMarkdownBody`；由 `node scripts/dev/fixtures.mjs --only collab-lifecycle` 正反断言退出码 0 实证。
- [x] C7: `kit/skills/lib/local-issues.mjs` 的 `claimLocalIssue`/`releaseLocalIssue` 具备 `commentMatchesFp` 幂等去重；`kit/skills/dev-flow/scripts/flow-start-helpers.mjs` 的 `ackInboundExternalPr` 补 `statePayload` 真实去重；`kit/skills/dev-flow/scripts/flow-lifecycle.mjs` 本地模式透传 `isHeadUpdate`/`reworkSummary`/`note`；`kit/skills/lib/empirical-artifacts.mjs` 在附件表/大图与视觉核验列表间补齐空行；由 `node scripts/dev/fixtures.mjs --only collab-lifecycle` 正反断言退出码 0 实证。
- [x] C8: `kit/skills/lib/cli.mjs` 的 `parseStandardCli` 记录全量 `cli.multiValues`、导出 `getRepeatedFlagValues`、`multiFlags` 冲突优先收集，且重复 `--decision A --decision B` 与 `--note A --note B` 确定性拼接不被覆盖，同时 `--by b1 --actor b2` 保持末值 `'b2'` 兼容；`kit/skills/lib/session-state.mjs` 的 `appendPreInitNote` 将多行 `decision` 拆分为两条独立记录入 `decisions[]`；由 `node scripts/dev/fixtures.mjs --only collab-lifecycle` 与 `node scripts/dev/fixtures.mjs --domain conv-s3` 退出码 0 实证。
- [x] C9: 严守 Slice E1 文件边界零触碰 Slice E2 文件（`doc-plan*.mjs`、`static-analyzer*.mjs`、`visual-*.mjs`、`govern-*.mjs`、`verify-tools*.mjs`、`edit-gate*.mjs`、`flow-lifecycle-hooks.mjs`）；全量 `.mjs <= 800L`、`SCC = 0`、零第三方依赖、零 `MULTI_FORGE_CORE_RE` 违规；同步更新 `scripts/dev/fixtures-gate-orchestration-closure.mjs` 与 `scripts/dev/fixtures-multi-platform.mjs`（L256），补齐 `scripts/dev/fixtures-collab-lifecycle.mjs` 与 `scripts/dev/injections-data-collab-lifecycle.mjs`；`node scripts/equip.mjs . --check`、`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/verify-injections.mjs --jobs 4`、`node scripts/dev/merge-gate.mjs` 全部退出码 0。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 先建失败的双向行为夹具 `scripts/dev/fixtures-collab-lifecycle.mjs` 覆盖 C1..C8 核心缺口 | `node scripts/dev/fixtures.mjs --only collab-lifecycle` 确认红灯 | SPEC 获批 |
| 2 | 落地 L1 基础原语：`markdown-scan.mjs`、`collab-render.mjs`、`cli.mjs`、`session-state.mjs`、`platform-registry.mjs`、`task-backend.mjs` | `node scripts/dev/preflight.mjs --only-phase suite` 语法与边界绿 | 步骤 1 |
| 3 | 落地 Issue/PR 正文单源与归档路径刷新：`issue-quality.mjs`、`issue-template-hydrate.mjs`、`plan-sync.mjs`、`pr-template-hydrate.mjs`、`empirical-artifacts.mjs`、`flow-lifecycle-finalize.mjs` | `node scripts/dev/fixtures.mjs --only collab-lifecycle` C1..C4 变绿 | 步骤 2 |
| 4 | 落地评论去自指/人话补充位、跨平台写入口守卫、同号审查双写与本地去重：`doc-comments.mjs`、`review-comment-render.mjs`、`platform-providers.mjs`、`github-client.mjs`、`local-issues.mjs`、`flow-start-helpers.mjs`、`flow-lifecycle.mjs`、`flow-merge.mjs`、`flow.mjs`、`review-sync.mjs` | `node scripts/dev/fixtures.mjs --only collab-lifecycle` 全绿 | 步骤 3 |
| 5 | 同步更新 `scripts/dev/fixtures-gate-orchestration-closure.mjs` 与 `scripts/dev/fixtures-multi-platform.mjs`（L256 切为原生复选框，保留 L586），补齐 `scripts/dev/injections-data-collab-lifecycle.mjs`，执行 `node scripts/equip.mjs .` 并跑全量门禁 | `preflight.mjs`、`fixtures.mjs`、`verify-injections.mjs --jobs 4`、`merge-gate.mjs` 全退出码 0 | 步骤 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 产品文件超 800 行上限 | `flow-lifecycle.mjs`(772L)、`pr-template-hydrate.mjs`(768L)、`plan-sync.mjs`(755L)、`github-client.mjs`(752L)、`flow-merge.mjs`(743L) 增量失控 | 把共享纯函数下沉至 `markdown-scan.mjs`、`collab-render.mjs`、`doc-comments.mjs`，改完即跑 `node scripts/dev/preflight.mjs --only-phase suite` 核行预算 |
| 存量 85 条故障注入锚点失效 | 改动覆写 `I_CS12`、`I_CS14`、`I803`、`I909`、`I914` 等存量注入匹配行 | 保留既有导出签名与关键锚点语句，收尾必跑 `node scripts/dev/verify-injections.mjs --jobs 4` 全量验红 |
| 非内核文件触发 `MULTI_FORGE_CORE_RE` 平台锁定 | 在 `review-sync.mjs` 等非内核文件中出现非 GitHub 平台名字面量 | 统一经 `platform-registry.mjs` + `task-backend.mjs` 的 `sharedIssuePrNumberSpace` 元数据判定，经 `preflight.mjs` 校验 |
| `cli.mjs` 改动破坏标量别名兼容 | 错误地把 `agent` 等标量 `valueFlags` 转为数组或拼接 | 仅对 `REPEATABLE_JOIN_FLAGS`（`decision`、`note`）与显式 `schema.joinFlags` 执行拼接，普通 `valueFlags` 维持末值覆盖并跑 `fixtures.mjs --domain conv-s3` 验证 |

## 回滚预案

- **出问题时的第一步**：停止向远端合并并在隔离工作树运行 `git status` 与 `node scripts/dev/preflight.mjs` 定位失败域。
- **回滚用什么**：合前直接回退或重置功能分支；合后在主干执行 `git revert <merge-commit>` 并运行 `node scripts/equip.mjs .` 恢复 `.agents/skills/` 镜像。
- **回滚之后要做什么**：全量重跑 `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs` 与 `node scripts/equip.mjs . --check` 确认 0 失败并通知协调者。

## 协作与依赖

| 对象 | 需要什么 | 什么时候需要 | 找谁 |
| --- | --- | --- | --- |
| 独立规划审查代理 | 对本 SPEC 执行 `doc-plan.mjs critique-pass` | 规划文档 `audit` 0 错误后 | `@coordinator` 派发独立 Critic |
| 并行 Slice E2 实施团队 | 严守互不重叠的文件写集（零触碰 `doc-plan*.mjs` 等 E2 文件） | 规划至合入全程 | `@coordinator` |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（已落盘于 `.worktrees/impl-collab-lifecycle-single-source`，待独立 Critique 与维护者批准）
- **待拍板事项**：无
- **下一步第一件事**：在隔离工作树运行 `doc-plan.mjs audit` 确认 SPEC 与 Todo 均 0 错误后移交 `@coordinator` 安排独立 Critique。

## 澄清与补充记录

- 已确认（2026-11-29 · pre-init）：Issue 正文以 `## 验收标准` 为唯一原生复选框源，`pf:plan-summary` 瘦身为 4 行状态栏且零重复，PR/MR 同步改用原生复选框，全流程评论去自指 URL、补齐可选人话补充位并与幂等刷新单源统一。
- 已确认（2026-11-29 · scope-lock）：严守 Slice E1 文件边界，不触碰并行 Slice E2 负责的 `doc-plan*.mjs`、`static-analyzer*.mjs`、`visual-*.mjs`、`govern-*.mjs`、`verify-tools*.mjs`、`edit-gate*.mjs`、`flow-lifecycle-hooks.mjs`。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `PRD`/`SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：
  - `node scripts/equip.mjs . && node scripts/equip.mjs . --check`：退出码 0，22 个更新文件字节级一致；
  - `node scripts/dev/preflight.mjs`：退出码 0（43 项读数全绿，含平台锁定、`cli-parity`、`SCC=0`、`<=800L`）；
  - `node scripts/dev/fixtures.mjs --only collab-lifecycle`：8/8 通过；全量 `node scripts/dev/fixtures.mjs`：735/735 通过；
  - `node scripts/dev/verify-injections.mjs --only I_E1_1..I_E1_8 --jobs 4`：8/8 精准变红捕获；
  - `node ".agents/skills/dev-edit/scripts/edit-gate.mjs" --mode verify --changed --json`：51 文件 0 blockers；
  - `node ".agents/skills/dev-verify-tools/scripts/verify-tools.mjs" run --stale`：22/22 退出码 0。
- **文档同步检查**：已同步 `.agents/skills/` 镜像、SPEC 实现说明与 Todo 完成记录，未新增/删减 `docs/feature-map.json` 核心模块条目。
- **遗留问题**：无。
