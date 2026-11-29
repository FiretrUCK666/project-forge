---
kind: spec
title: 协作面统一状态投影与全生命周期实时同步闭环
status: implemented
tier: L3
created: 2026-11-30
updated: 2026-11-30
issue: 279
pr: null
branch: feat/criteria-state-single-projection
owner: plan-slice-e5
plan_mode: interactive
approved: true
implemented: true
plan_critique: "passed (reviewer=crit-slice-e5-r2, round=1, sha=381bb05789ab, summary=Round 2 独立复核通过（Must Fix=0，因 R1 未落账 critique-reject 按账本序号以 round=1 落盘）：MF-1 零环依赖(SCC=0)与 I_E1_4 保活成立；MF-2 静态派生脚本验真与脚本哈希/evidenceEnv 防绕过闭环；MF-3 行预算对拍 E3 实测全 <=800L；MF-4 纯全局/混合/越界/空条款语义无自相矛盾；MF-5 C7 精确注入 ID、merged 兼容断言、E3 夹具/锚点及 E6 零触碰全部完备。)"
related_prd: null
related_todo: ../todo/261130-issue279-criteria-state-single-projection-todo.md
high_risk_paths: [kit/skills/lib/collab-render.mjs, kit/skills/lib/collab-sync.mjs, kit/skills/lib/gate-receipt.mjs, kit/skills/lib/plan-sync.mjs, kit/skills/lib/pr-template-hydrate.mjs, kit/skills/lib/review-comment-render.mjs, kit/skills/dev-flow/scripts/flow-lifecycle.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs, kit/skills/dev-flow/scripts/flow-context.mjs, kit/skills/dev-flow/scripts/flow-merge.mjs, kit/skills/dev-review/scripts/review-locks.mjs, kit/skills/dev-review/scripts/review-sync.mjs]
---

# 协作面统一状态投影与全生命周期实时同步闭环 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented` |
| 规划级别 | `L3`（跨 `dev-flow` / `dev-review` / `kit/skills/lib` 协作契约重构与高风险路径改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / Issue / PR | `feat/criteria-state-single-projection` / #279 / 未关联 |
| 负责人 / 内审状态 | plan-slice-e5 / `passed` |
| 规划态 | `interactive`（无未决待拍板问题，已完整吸收 Round 1 独立 Critique 全部 5 项 Must Fix 并基于前置切片 E3 定案） |
| 关联 PRD / Todo | 无 / `docs/archive/todo/261130-issue279-criteria-state-single-projection-todo.md` |

- **变更一句话**：收口验收标准状态投影为 `kit/skills/lib/collab-render.mjs` 的零正则纯函数，收口多端协作面刷新为 `kit/skills/lib/collab-sync.mjs` 单一 L3 编排入口（并下沉共用工具消除跨层环依赖），根治审查评论自相矛盾、PR/MR 未审先全勾与上下分裂、Issue 正文漏刷，并基于受检门禁脚本与配置哈希安全收口 `flow.mjs verify --mode gate` 同干净 HEAD 重复执行问题。

## 系统变更全景

```mermaid
flowchart LR
  Submit["提审或返工"] --> Proj["单源状态投影"]
  Review["独立审查记录"] --> Proj
  Merge["合并终态收尾"] --> Proj
  Proj -- "同源行" --> Comment["审查评论"]
  Proj --> Sync["统一刷新入口"]
  Sync -- "增量写" --> Issue["Issue正文"]
  Sync -- "增量写" --> PrBody["PR上下两节"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/collab-render.mjs` | 改造 | 承载唯一状态投影纯函数 `projectCriteriaLifecycleState` 与结构化条款解析 `normalizeMustFixCriteria`（保持 0 import、`SCC = 0`） |
| `kit/skills/lib/collab-sync.mjs` (new) | 新增 | 唯一协作面刷新单入口（`syncCollaborationSurfaces` / `refreshIssueSurface` / `refreshPrSurface` / `patchPrSummaryCriteriaBlock`），并承接下沉的 `collectMergedArchivedRenames` 与 `resolveMasterPrdForSubmit`（零 L3->L4 导入） |
| `kit/skills/lib/review-comment-render.mjs` | 改造 | 删除 `blockerMatchesCriterion` 渲染期正则，直接消费投影 `criteriaRows` 与 `criteriaStatusText` |
| `kit/skills/lib/plan-sync.mjs` | 改造 | 支持消费统一投影与最新审查状态行，严格保持 `I_E1_1` 锚点并控行 `<= 795L` |
| `kit/skills/lib/pr-template-hydrate.mjs` | 改造 | 仅接入阶段投影与 `buildLatestReviewStatusSection` 的 `merged` 态分支（净增 `<= 10L`，稳守 `<= 796L`；`patchPrSummaryCriteriaBlock` 归属 `collab-sync.mjs`） |
| `kit/skills/lib/gate-receipt.mjs` | 改造 | 承接下沉的 `cmdContainsSubcommand`，并承载 `verifyMergeGateRunsDerivedPipeline`、`computeMergeGateConfigHash`、`resolveMergeGateDeduction`（单向导入 `gate-truth.mjs`，`SCC = 0`） |
| `kit/skills/dev-review/scripts/review-locks.mjs` | 改造 | `normalizeMustFixObj` / `parseMustFixItem` 一次解析入账 `criteria: string[]`（支持逗号/数组/行首结构化前缀），不扫自由正文 |
| `kit/skills/dev-review/scripts/review-sync.mjs` | 改造 | 删除 `buildCriteriaStatusSummary` 正则分支与私有 `refreshPrLatestReviewStatusBody`，经 `syncCollaborationSurfaces` 同步刷新 Issue 与 PR 正文并保留 `prBodyRefresh` 返回字段 |
| `kit/skills/dev-flow/scripts/flow-context.mjs` | 改造 | 删除 `collectMergedArchivedRenames` / `resolveMasterPrdForSubmit` / `syncIssuePlanSummaryOnSubmit` 重复实现，改为从 `collab-sync.mjs` 薄 re-export 与转发 |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 改造 | 收敛 `refreshExistingPrBodyForSubmit` 为委托 `collab-sync.mjs` 的薄兼容转发，删除重复 PR 刷新实现 |
| `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` | 改造 | 接入 `syncCollaborationSurfaces`（`submitted` / `reworked`）与 `resolveMergeGateDeduction`（合并原 `reusedSmokeGate` 特判，控行 `<= 785L`） |
| `kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs` | 改造 | `cmdContainsSubcommand` 改为从 `gate-receipt.mjs` 薄 re-export；`recordVerifyEvidenceForFlow` 落账 `gateConfigHash` 与 `deductedFromGate`（净行持平或微降，稳守 `<= 785L`） |
| `kit/skills/dev-flow/scripts/flow-merge.mjs` | 改造 | 合并确认后统一调用 `syncCollaborationSurfaces`（`merged` 态，显式透传 `renamedPaths` 保 `I_E1_4`）刷新 PR/MR 正文与关联 Issue 正文 |
| `scripts/dev/fixtures-criteria-projection.mjs` (new) | 新增 | 全生命周期逐阶回读 E2E 门禁（`submit -> review(changes) -> rework -> submit -> review(pass) -> merge`）及正反双向行为断言 |
| `scripts/dev/injections-data-criteria-projection.mjs` (new) | 新增 | 核心判据故障注入验证集（`I_CP_1`..`I_CP_6`，自动被 `scripts/dev/injections-data.mjs` 发现，不改动注入引擎） |

## 一、背景与边界声明

- **要改什么**：
  1. **消灭同一审查评论内部自相矛盾**：真实线上案例暴露 `kit/skills/dev-review/scripts/review-sync.mjs` 的 `buildCriteriaStatusSummary` 在存在 `m.criterion` 时走 `if` 不扫正文，而 `kit/skills/lib/review-comment-render.mjs` 的 `blockerMatchesCriterion` 无 `else` 强扫 `m.summary` 正则 `/\b(C\d+)\b/gi`，导致同条评论上行 `逐条标准状态` 写 `C1=PASS (4/7)`、下表 `#### 验收标准逐条核对` 写 `C1=FAIL (3/7)`。本次将 Must-Fix 条款绑定收敛为入账期一次性结构化数组 `criteria: string[]`，彻底删除渲染期正则猜测，并严密定义全局/混合/越界阻塞语义，让评论上行与下表消费同一份 `criteriaRows`。
  2. **根治 PR/MR 正文未审先全勾、上下分裂与合并漏刷**：当前 `kit/skills/lib/pr-template-hydrate.mjs` 在 `submit` 时把实施者 Todo `[x]` 盲目渲染为 `7/7 已完成`；退回修改（`CHANGES_REQUESTED`）后仅刷新了底部 `## 最新审查与实证状态`，顶部 `## 变更摘要` 仍挂 `7/7 已完成 [x]`；`rework -> submit` 重提后顶部/底部状态缺乏单源重置；`kit/skills/dev-flow/scripts/flow-merge.mjs` 合并后只发了评论，未将 PR 正文刷新为 `已合并（MERGED @ <sha>）` 与终态全勾。
  3. **根治 Issue 正文在审查阶段完全漏刷与四处分散拼装**：当前 `review-pack record` 完全不刷新 Issue 正文（阶段、审查轮次/结论、逐条勾选停滞），且 `plan-sync.mjs`、`pr-template-hydrate.mjs`、`flow-context.mjs`、`flow-lifecycle-hooks.mjs`、`review-sync.mjs`、`flow-merge.mjs` 多点各自拼装状态，极易漂移。本次以 Deletion-First 合并为唯一投影纯函数 + 唯一刷新入口，覆盖远端多方言平台与本地降级，严格守住 `1:N` 总控 PRD 隔离。
  4. **安全收口 `flow.mjs verify --mode gate` 重复执行**：当前 `flow-lifecycle.mjs` 跑 `mode === 'gate'` 时仅做命令字符串匹配 `cmdContainsSubcommand(cmd, profile.smokeVerify)`，未能识别受检 `merge-gate` 派生编排脚本已执行 `smoke-verify`/`full-test`，导致同干净 HEAD 重复跑两遍重型验证套件。本次在 `kit/skills/lib/gate-receipt.mjs` 落地受静态脚本校验与多维配置哈希保护的同 HEAD 抵扣，严防门禁绕过。
- **不改什么**：
  - **严格不触碰并行切片 E6 禁止文件**：`scripts/dev/merge-gate.mjs`、`scripts/dev/fixtures.mjs`、`scripts/dev/fixtures-helpers.mjs`、`scripts/dev/verify-injections.mjs`、`.github/workflows/check.yml`。
  - 不修改 `kit/skills/lib/markdown-scan.mjs`、`kit/skills/lib/platform-providers.mjs`、`kit/skills/lib/task-backend.mjs`、`kit/skills/lib/local-issues.mjs`、`kit/skills/lib/empirical-artifacts.mjs` 的既有 E3 单出口四不变量与平台传输契约（直接复用其 `baselineBody` 增量写回校验）。
  - 不弱化任何既有验证门禁（`edit-gate`、`e2eObservation`、视觉附件、`enforce-gates`、六锁防死循环、`canRefreshPrBodyByOwnership` 外部 PR 只读守卫）。
- **本期不做**：
  - 不引入远端 Webhook 双向监听或跨仓库 Issue 状态同步；
  - 不新增 CLI 子命令或破坏性重命名既有 `review-pack` / `flow` 子命令参数；
  - 不改写历史已归档的 `docs/archive/` 文档或既有用户自定义 PR/Issue 手写章节。
- **复用既有模块**：
  - `kit/skills/lib/collab-render.mjs`（`renderCriteriaProgressChecklist`、`renderLosslessCriteriaTable`、`sanitizeLosslessCell`、`truncateAtSemanticBoundary`，0 import 叶模块）；
  - `kit/skills/lib/plan-sync.mjs`（`collectPlanSummaryMeta`、`syncIssueSummaryBody`、`syncIssueCriteriaCheckboxes`、`mergeManagedPlanSummary`、`hasNativeCriteriaInBody`）；
  - `kit/skills/lib/pr-template-hydrate.mjs`（`hydratePrTemplateBody`、`buildLatestReviewStatusSection`、`mergeRefreshedPrBody`、`canRefreshPrBodyByOwnership`、`PR_SECTION_TITLES`、`LATEST_REVIEW_STATUS_HEADING`）；
  - `kit/skills/lib/master-criteria-sync.mjs`（`collectMasterIssueCriteriaState`，1:N 总控 PRD 隔离聚合单源）；
  - `kit/skills/lib/markdown-scan.mjs`（`splitSections`、`scanLines`、`assertWellFormedMarkdownBody`）；
  - `kit/skills/lib/gate-truth.mjs`（`deriveMergeGate`）与 `kit/skills/lib/gate-receipt.mjs`（`computeProfileReceiptHash`）；
  - `kit/skills/lib/static-gates-lexer.mjs`（`buildLexedViews`，用于无注释误判地静态校验本地 `merge-gate` 脚本是否真实调用 `deriveMergeGate`）。
- **架构基线关系**：严格遵循 `docs/TDD.md` 四层单向依赖与 `arch-rules`（`kit/**` 仅导入 `node:*` 与 `kit/skills/lib/`，绝不引用 `scripts/dev/` 或 `scripts/lib/`；`collab-render.mjs` 保持 0 import 叶模块；`collab-sync.mjs` 与 `gate-receipt.mjs` 位于 L3 仅向下依赖 L1/L2，绝不导入任何 `dev-*/scripts/` L4 模块；原位于 L4 的 `collectMergedArchivedRenames`、`resolveMasterPrdForSubmit` 下沉至 `collab-sync.mjs`，`cmdContainsSubcommand` 下沉至 `gate-receipt.mjs`，全仓严格 `SCC = 0`）；本切片建在合入前置切片 E3 后的 `main` 之上实施，非平台内核文件严守 `MULTI_FORGE_CORE_RE` 平台锁定，全部源码按功能域命名并通过 `scripts/equip.mjs .` 与 `.agents/skills/` 字节级同步（依据：`docs/TDD.md`）。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **Must-Fix 结构化条款入账（`kit/skills/lib/collab-render.mjs` + `kit/skills/dev-review/scripts/review-locks.mjs`）**：
   - 在 `kit/skills/lib/collab-render.mjs` 新增零自由正文正则的纯函数：
     - `parseStructuredCriterionIds(raw)`：接受 `string[]` 或仅由 `C<N>` 编号与分隔符（`,` / `，` / `;` / `；` / `、` / 空白）组成的结构化字符串，返回去重、大写、按编号数字升序的 `string[]`；若字符串含非编号自由自然语言则返回 `[]`（绝不对自然语言做 `\b(C\d+)\b` 扫描）。
     - `normalizeMustFixCriteria(item)`：按优先级合并 `item?.criteria` 与 `item?.criterion`（若两者皆空且 `item?.id` 严格匹配 `/^C\d+$/i` 则收为 `[item.id.toUpperCase()]`），返回 `string[]`。
   - 在 `kit/skills/dev-review/scripts/review-locks.mjs` 更新入账解析：
     - `normalizeMustFixObj(obj, idx)`：调用 `normalizeMustFixCriteria(obj)` 一次生成结构化字段 `criteria: string[]`，并保留 `criterion: criteria[0]`（无则 `undefined`）以向后兼容 `computeFingerprint`、`sameBlockerItem` 与治理信号记账。
     - `parseMustFixItem(raw, idx)`：纯文本仅解析行首结构化前缀 `/^(C\d+(?:\s*[,，;；、]\s*C\d+)*)\s*[:：-]\s*(.+)$/i`，将解析出的 `criteria: string[]` 与 `criterion: criteria[0]` 一次入账；无行首前缀时 `criteria: []`、`criterion: undefined`，绝不扫 `summary` 正文。

2. **唯一状态投影纯函数与严密边界语义（`kit/skills/lib/collab-render.mjs`）**：
   - 导出阶段常量 `CRITERIA_LIFECYCLE_STAGES`：
     `['planning', 'implementing', 'submitted', 'reworked', 'changes_requested', 'review_passed', 'merged']`。
   - 导出纯函数 `projectCriteriaLifecycleState(input)`：
     - 输入：`{ stage, criteria = [], mustFixList = [], round = 1, headSha = '', mergeCommit = null, isMasterPrd = false, explicitCriteriaStatus = '', foldRowThreshold = 5, foldCharThreshold = 1200, forceFold = false }`。
     - 输出统一投影对象（Issue 正文、PR 顶部 `## 变更摘要`、PR 底部 `## 最新审查与实证状态`、审查评论上行与下表全部只读此对象）：
       - `stage`、`total`、`selfCheckedCount`、`passCount`、`failCount`、`pendingCount`；
       - `rows`：`Array<{ id, text, checkboxChecked, reviewStatus: 'PASS'|'FAIL'|'PENDING', blockers, note }>`（按 `C1..Cn` 数字升序去重）；
       - `failIds`、`passIds`、`pendingIds`、`unmappedBlockers`、`unmappedIds`；
       - `criteriaStatusText`、`summaryLine`、`foldSummaryTitle`、`checklistLines`、`checklistBlock`、`folded`、`reviewTableBlock`、`latestStatusText`。
   - **单切片确定性投影矩阵（`isMasterPrd === false` 且 `criteria.length > 0`）**：

| `stage` | 条款勾选 `checkboxChecked` | `reviewStatus` | `summaryLine` / 进度口径 | `latestStatusText` |
| --- | --- | --- | --- | --- |
| `planning` | 全部 `false`（`[ ]`） | `PENDING` | `规划中（0/N）` | `规划中` |
| `implementing` | 全部 `false`（`[ ]`） | `PENDING` | `实施中（0/N）` | `实施中` |
| `submitted` | 全部 `false`（`[ ]`） | `PENDING` | `实施自检 S/N · 待独立审查` | `Round R 待审` |
| `reworked` | 全部 `false`（`[ ]`） | `PENDING` | `实施自检 S/N · 待独立复审（Round R）` | `Round R 返工待审` |
| `changes_requested`（含命中条款） | 命中 `failIds` 为 `false`（`[ ]`）；其余已核验项 `true`（`[x]`），显式 `pending/unverified` 为 `false` | `FAIL` / `PASS` / `PENDING` | 仅条款阻塞：`独立审查退回（Round R：P/N 通过，F 项待修：<failIds>）`；并存全局阻塞：`独立审查退回（Round R：P/N 通过，F 项条款待修 + U 项全局阻塞：<failIds, unmappedIds>）` | `Round R 退回修改（CHANGES_REQUESTED）` |
| `changes_requested`（纯全局阻塞） | **全部 `false`（`[ ]`）**，绝不误判为 `PASS` | 全部 `PENDING` | `独立审查退回（Round R：待全局阻塞修复，U 项阻塞：<unmappedIds>）` | `Round R 退回修改（CHANGES_REQUESTED）` |
| `review_passed` | 全部 `true`（`[x]`） | `PASS` | `独立审查通过 N/N · 待合入` | `Round R 审核通过（PASS）` |
| `merged` | 全部 `true`（`[x]`） | `PASS` | `已验收合入 N/N（N/N 已完成：[x] C1、...）`（同时满足终态语义与既有 `N/N 已完成` 合并断言） | `已合并（MERGED @ \`<shortSha>\`）` |

   - **`changes_requested` 四项边界铁律（彻底消除全局/混合/越界/空条款分裂）**：
     1. **越界 `C*` 与无条款归并**：令 `definedIdSet` 为输入 `criteria` 规范化后的 ID 集合；每条 `m` 经 `normalizeMustFixCriteria(m)` 解析出的 ID 拆分为 `matched = ids.filter(id => definedIdSet.has(id))` 与 `outOfBounds = ids.filter(id => !definedIdSet.has(id))`。若 `matched.length === 0` 或 `outOfBounds.length > 0`，将 `m` 记入 `unmappedBlockers`，其标识按 `outOfBounds` 优先、否则 `m.id` 收入 `unmappedIds`（去重）。
     2. **纯全局阻塞（`failIds.length === 0 && unmappedBlockers.length > 0`）**：`rows` 全部置为 `reviewStatus = 'PENDING'`、`checkboxChecked = false`（`[ ]`），绝不将未命中条款的 `C1..Cn` 错判为 `PASS` 或 `[x]`；`criteriaStatusText` 确定性输出 `fail: ${unmappedIds.join(', ')} / pending: ${allIds.join(', ')}`（严禁出现 `0 项待修：` 或误报 `pass: C1..Cn`）。
     3. **条款阻塞与全局阻塞并存（`failIds.length > 0 && unmappedBlockers.length > 0`）**：`criteriaStatusText` 必须**合并输出全部阻塞**，绝不因「或」分支丢弃 `unmappedIds`：`fail: ${[...failIds, ...unmappedIds].join(', ')}${passIds.length > 0 ? ` / pass: ${passIds.join(', ')}` : ''}`。
     4. **`criteria.length === 0` 与 `explicitCriteriaStatus` 兜底边界**：仅当 `criteria.length === 0` 时允许 `explicitCriteriaStatus` 覆盖 `criteriaStatusText`；当 `criteria.length > 0` 时**严禁 `explicitCriteriaStatus` 覆盖投影结果**，保证评论上行与 `rows` 表格在构造上永不分裂。`criteria.length === 0` 且无 `explicitCriteriaStatus` 时：`review_passed` 输出 `fail: 无 / pass: 全部已核验项 (HEAD ${shortHead})`；`changes_requested` 输出 `fail: ${unmappedIds.length > 0 ? unmappedIds.join(', ') : '未满足全部验收条件'}`；`summaryLine` 为 `未定义 C1..Cn`。
   - **`1:N` 总控 PRD 模式（`isMasterPrd === true`）**：严格依据 `collectMasterIssueCriteriaState` 返回的已合入兄弟切片聚合状态决定 `checkboxChecked`（非终态 `includeSelf: false`，终态 `merge` `includeSelf: true`），`summaryLine` 保持 `${doneCount}/${total} 已完成（...）`，绝不受单切片未合入态污染。

3. **审查评论渲染与 PR/Issue 模板适配**：
   - `kit/skills/lib/review-comment-render.mjs`：
     - **彻底删除** `blockerMatchesCriterion` 及其 `/\b(C\d+)\b/gi` 正则；
     - `renderReviewSection` 直接接收 `projection`（若外部单测未传 `projection`，内部直接调用 `projectCriteriaLifecycleState({ stage: verdict === 'pass' ? 'review_passed' : 'changes_requested', criteria, mustFixList, round, headSha, explicitCriteriaStatus: criteria.length === 0 ? criteriaStatusText : '' })` 计算同一份投影）；
     - 上行 `- **逐条标准状态**：` 与下表 `#### 验收标准逐条核对` 100% 消费同一份 `projection.criteriaStatusText` 与 `projection.reviewTableBlock`；
     - Must-Fix 详情展示若 `m.criteria?.length > 0` 显示 `标准: ${m.criteria.join(', ')}`（兼容单值与多值）。
   - `kit/skills/lib/pr-template-hydrate.mjs`（E3 基线 786L，**严格控净增 `<= 10L`，总行数 `<= 796L`**）：
     - `buildLatestReviewStatusSection` 新增 1 条 `phase === 'merged'` 分支（接收可选 `mergeCommit`，优先 `mergeCommit` 回退 `headSha`，输出 `- **当前状态**：已合并（MERGED @ \`<shortSha>\`）`）；
     - `hydratePrTemplateBody` 新增可选 `criteriaStage` / `criteriaProjection` 参数，直接复用 `projectCriteriaLifecycleState` 替换原 L468 `renderCriteriaProgressChecklist(primaryCriteria)`：未显式传入且 `ledger.status === 'merged'` 走 `merged`、`ledger.reviewPassed === true` 走 `review_passed`，其余提审场景走 `submitted` / `reworked`，确保首次 `submit` 与 `rework -> submit` 水合的 PR 顶部绝不出现「已完成」或打满 `[x]`；
     - **不在本文件内增加 `patchPrSummaryCriteriaBlock`**（该函数直接落位于 `kit/skills/lib/collab-sync.mjs`）。
   - `kit/skills/lib/plan-sync.mjs`（E3 基线 786L，**严格控行 `<= 795L`**）：
     - `collectPlanSummaryMeta` 新增可选 `projection` 与 `reviewStatusLine` 参数；当 `projection` 存在时直接使用 `projection.summaryLine` 作为 `criteriaText` 与 `projection.rows` 映射后的 `critList`；当 `reviewStatusLine` 非空时在 `- **Critique 轮次**：...` 之后、`- **验收进度**：${criteriaText}` 之前插入 `- **最新审查**：${reviewStatusLine}`（**严格保留既有故障注入锚点 `I_E1_1` 所需的末尾两行原样**）。
     - `syncIssueSummaryBody` 新增可选 `projection` 参数，在无原生 `## 验收标准` 章节时使用 `projection.checklistBlock` 渲染托管摘要底部折叠复选框，并透传 `preserveChecked`（单切片 `submit`/`review`/`merge` 传 `preserveChecked: false` 精确落盘，总控 PRD 传 `preserveChecked: true` 永不回退已合入项）。

4. **唯一协作面刷新单入口与 L4 工具下沉（`kit/skills/lib/collab-sync.mjs` (new)）**：
   - **下沉共用原语（消除 L3->L4 倒挂与环依赖）**：
     - 将原 `kit/skills/dev-flow/scripts/flow-context.mjs` 中的 `collectMergedArchivedRenames` 与 `resolveMasterPrdForSubmit` 直接下沉定义于 `kit/skills/lib/collab-sync.mjs` 并导出；`flow-context.mjs` 改为 `export { collectMergedArchivedRenames } from '../../lib/collab-sync.mjs'`。
     - 将围栏感知 `patchPrSummaryCriteriaBlock(existingPrBody, projection)` 直接定义于 `kit/skills/lib/collab-sync.mjs`（复用 `markdown-scan.mjs` 的 `splitSections` 与 `scanLines`）：仅在 `## 变更摘要`（`summary` 托管节）内原地替换 `- **验收进度**：...` 行与随后的 `<details>` 验收折叠块或原生 `C*` 复选框块（若 `## 变更摘要` 尚无验收块且 `projection.rows.length > 0` 则在其末尾追加），完整保留 `## 变更摘要` 标题/改动要点及全部其他手写与托管节。
   - **唯一编排入口**：
     - `syncCollaborationSurfaces({ stage, backend, targetRepo, mainRoot, implRoot, workTreeRoot, ledger, linkedIssues, prNumber, round, verdict, headSha, mergeCommit, currentLogin, reviewerDisplay, submitDisplay, summary, reworkSummary, verifiedCmd, criteria, mustFixList, projection, renamedPaths, policy, evidence, changedFiles, visualFilesChanged, visualVerifiedOnHead, artifacts, visual, closeGuardByIssue, fullPrHydrate })`：
       - `renamedPaths` 契约：当调用方显式传入 `Array.isArray(renamedPaths)`（包含 `[]`）时**严格尊重传入值不做自动重算**；仅当 `renamedPaths === undefined` 时由 `collectMergedArchivedRenames(ledger, sliceFiles)` 自动推导（确保 `flow-merge.mjs:80` 对应的既有注入 `I_E1_4` 精准抓红）。
       - 返回 `{ ok, issueBodyRefresh, prBodyRefresh }`，其中 `prBodyRefresh` 保持 `{ ok, updated?, skipped?, reason?, warning? }` 形态兼容既有调用方。
     - `refreshIssueSurface(...)`：按 `1:N` 总控 PRD 与常规切片分治刷新；非 `planBootstrap` 场景在 `submitted` / `reworked` / `changes_requested` / `review_passed` / `merged` 五阶段均幂等刷新（`baselineBody` 增量校验，无变更跳过写回，零冗余评论）。
     - `refreshPrSurface(...)`：统一前置 `canRefreshPrBodyByOwnership` 归属守卫（外部/他人 PR 零改写）；`submit` 已有 PR 走 `fullPrHydrate: true`（`hydratePrTemplateBody` + `mergeRefreshedPrBody`）；`review-pack record` 与 `flow merge` 走 `patchPrSummaryCriteriaBlock` + `buildLatestReviewStatusSection` + `mergeRefreshedPrBody` 同次原子刷新 PR 顶部验收状态与底部最新审查/合并状态，100% 保留手写段与 `## 自查` 人工勾选。
   - **Deletion-First 去重收敛**：
     - `kit/skills/dev-flow/scripts/flow-context.mjs`：删除 `syncIssuePlanSummaryOnSubmit`、`collectMergedArchivedRenames`、`resolveMasterPrdForSubmit` 原实现主体，改为从 `collab-sync.mjs` 薄 re-export 与转发（净减约 95 行）；
     - `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`：删除 `refreshExistingPrBodyForSubmit` 独立刷新主体，改为薄委托 `refreshPrSurface`（净减约 30 行）；
     - `kit/skills/dev-review/scripts/review-sync.mjs`：删除私有 `refreshPrLatestReviewStatusBody` 及 `buildCriteriaStatusSummary` 正则分支（`buildCriteriaStatusSummary` 改为薄委托 `projectCriteriaLifecycleState`）；本地与远端分支均经 `syncCollaborationSurfaces` 同步刷新 Issue 与 PR 正文，**保留返回字段 `prBodyRefresh`**（兼容 `scripts/dev/fixtures-collab-sync.mjs` L765）并附 `issueBodyRefresh`；
     - `kit/skills/dev-flow/scripts/flow-merge.mjs`：保留 L80 `const renamedPaths = collectMergedArchivedRenames(ledger, terminalFiles)` 锚点并显式透传给 `syncCollaborationSurfaces({ stage: 'merged', renamedPaths, ... })`，合并确认后同步刷新 PR/MR 正文为 `已合并（MERGED @ <sha>）` + 终态全勾与关联 Issue 正文（`1:N` 总控按 `evaluateMasterIssueCloseGuard` 聚合，Fail-Soft 失败记入 `syncFailures` 不阻断已完成的合入收尾）。

5. **`flow.mjs verify --mode gate` 干净 HEAD 受检同源抵扣（`gate-receipt.mjs` + `flow-lifecycle.mjs` + `flow-lifecycle-helpers.mjs`）**：
   - **下沉共用原语（消除环依赖）**：将 `cmdContainsSubcommand` 从 `kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs` 下沉至 `kit/skills/lib/gate-receipt.mjs` 并导出，`flow-lifecycle-helpers.mjs` 改为薄 re-export `cmdContainsSubcommand`。
   - **静态门禁脚本验真与防绕过守卫（`kit/skills/lib/gate-receipt.mjs`，单向导入 `gate-truth.mjs`、`static-gates-lexer.mjs`，`SCC = 0`）**：
     - `verifyMergeGateRunsDerivedPipeline(implRoot, mergeGateCmd)`：
       1. 仅接受单条 `node <localScriptPath>` 命令，**硬拒**包含 `--only`、`--dry-run`、`--skip`、`--help`、`--version`、`--list` 等过滤/跳跑参数或含 `&&`/`||`/`;`/`|` 等复合并串的命令；
       2. 校验 `<localScriptPath>` 解析在 `implRoot` 内且存在，经 `buildLexedViews` 剥离注释与字符串后，静态确认该脚本同时导入 `gate-truth.mjs` 的 `deriveMergeGate` 且在代码体中真实调用 `deriveMergeGate(`；
       3. 通过时返回 `{ ok: true, scriptRel, scriptSha256 }`；否则返回 `{ ok: false, reason }`。
     - `gateCoversCommand({ implRoot, mergeGateCmd, derivedGate, targetCmd, verifiedGateScript })`：
       - **仅以下两条路径返回 `true`，杜绝非派生脚本借 CI 流水线白嫖抵扣**：
         1. `cmdContainsSubcommand(mergeGateCmd, targetCmd)`（`mergeGateCmd` 自身通过 `&&`/`;`/`\n` 直接链式包含精确的 `targetCmd`）；
         2. `verifiedGateScript?.ok === true` 且 `derivedGate` 满足 `verdict !== 'failed' && verdict !== 'not-applicable'` 且 `derivedGate.steps.length > 0` 且存在 `step` 满足 `cmdContainsSubcommand(step.cmd, targetCmd)`。
       - 当目标仓含可识别 CI 检查流水线但 `AGENTS.md` 配置 `merge-gate: npm run lint`（或 `exit 0` / `node scripts/dev/merge-gate.mjs --only preflight` / `--dry-run`）时，`verifiedGateScript.ok === false`，`gateCoversCommand` 严格返回 `false`，绝不抵扣 `smoke-verify` 或 `full-test`。
     - `computeMergeGateConfigHash({ implRoot, profile, verifiedGateScript, derivedGate })`：
       - 复用 `computeProfileReceiptHash`，并将 `mergeGate`、`fullTest`、`smokeVerify`、`verifiedGateScript?.scriptSha256 ?? null`、`derivedGate?.steps?.map(s => s.cmd) ?? []` 与 `derivedGate?.evidenceEnv ?? null` 全部纳入 `extraHashes`；任一变化立即令旧抵扣失效。
     - `resolveMergeGateDeduction({ implRoot, profile, mode, cmd, prevEvidence, currentHead, dirty, isInner, hasExplicitCmd, hasTarget })`：
       - 硬性前提（任一不满足返回 `{ deduct: false }` 强制实跑）：`!dirty`、`Boolean(currentHead && currentHead !== 'UNBORN')`、`!isInner`、`!hasExplicitCmd`、`!hasTarget`、`Boolean(profile?.mergeGate)`；
       - **路径 1（`mode === 'gate'` 刚实跑通过 `cmd` 后）**：记录 `gates.gate.gateConfigHash = gateConfigHash`；若 `gateCoversCommand` 精确覆盖 `profile.smokeVerify`（或 `profile.fullTest`），直接将 `gates.smoke`（及 `gates.full`）记为同 HEAD 通过（`deductedFromGate: true`），免于重复实跑刚跑过的命令；
       - **路径 2（干净 HEAD 已有匹配的 `prevEvidence.gates.gate`）**：严格校验 `headSha === currentHead && !dirty && !prevEvidence.dirty && !prevEvidence.inner && exitCode === 0 && succeeded === true && !customCmd && cmd === profile.mergeGate && gateConfigHash === currentHash`，满足时 `mode === 'gate'` 直接复用、`mode === 'full'` 在精确覆盖 `profile.fullTest` 时抵扣、`mode === 'smoke'` 在精确覆盖 `profile.smokeVerify` 时抵扣（合并取代原 `flow-lifecycle.mjs` 局部 `reusedSmokeGate` 特判）；
       - **零弱化底线**：`edit-gate`、`runFlowVerifyPrecheck`、`e2eObservation` 实质校验、视觉实证校验、`runLifecycleGovernHook` 全部照常执行绝不跳过。

### 数据与状态变更

- **账本 `rounds[i].mustFix[j]`**：新增可选结构化数组字段 `criteria: string[]`（与既有 `criterion?: string` 并存，旧账本无 `criteria` 时由 `normalizeMustFixCriteria` 自动兼容读取 `criterion`）。
- **仓外 `evidence.json`**：`gates.gate` 新增 `gateConfigHash` 字符串字段；抵扣产生的 `gates.smoke` / `gates.full` 新增布尔标记 `deductedFromGate: true`。旧版 `evidence.json` 无 `gateConfigHash` 时自动按不命中处理并正常实跑，向后兼容、无需迁移脚本。

### 异常、回退与安全边界

- **归属与只读边界**：所有 PR/MR 正文写回在读取前与读取后均执行 `canRefreshPrBodyByOwnership({ ledger, pr, currentLogin, targetRepo })`；外部贡献者 PR、跨仓 fork 非己方 PR 或 `pr.author !== currentLogin` 严格只发评论不改正文。
- **手写内容与增量不变量保护**：所有 PR 正文写回经 `mergeRefreshedPrBody` + `baselineBody` 透传 `assertWellFormedMarkdownBody`，保留白名单外手写章节与 `## 自查` 人工勾选；所有 Issue 正文写回经 `syncIssueSummaryBody` + `baselineBody` 保留 `pf:plan-summary` 外手写正文，跳过代码围栏。
- **Fail-Soft 与离线降级**：远端 API 离线、`delegated`、403/503 或无权写正文时，记入 `syncFailures` / 返回 `warning` 并附结构化状态，绝不阻塞 `submit`、`review-pack record` 或 `flow merge` 的本地账本闭环。
- **多方言与编号空间安全**：`collab-sync.mjs` 仅依赖 `TaskBackend` 抽象方法（`getIssue`/`updateIssueBody`/`getPr`/`updatePrBody`），不写死平台品牌名（通过 `MULTI_FORGE_CORE_RE` 静态门禁），在 `sharedIssuePrNumberSpace === false` 平台严格分离 Issue 与 PR/MR 更新调用。
- **1:N 总控 PRD 隔离**：`submit` 与 `review-pack record` 刷新总控 PRD Issue 时恒传 `includeSelf: false`、`repoRoot: mainRoot` 与 `preserveChecked: true`，绝不误勾当前未合入切片条款；仅 `flow merge` 终态传 `includeSelf: true`。

### 实现顺序

1. **L2 投影纯函数与入账结构化**：改 `kit/skills/lib/collab-render.mjs`（`parseStructuredCriterionIds`、`normalizeMustFixCriteria`、`projectCriteriaLifecycleState` 含全局/混合/越界/空条款与 `merged` 兼容格式）与 `kit/skills/dev-review/scripts/review-locks.mjs`（一次解析入账 `criteria: string[]`）。
2. **渲染层去正则与轻量模板适配**：改 `kit/skills/lib/review-comment-render.mjs`（删 `blockerMatchesCriterion` 消费同源投影）、`kit/skills/lib/pr-template-hydrate.mjs`（仅加 `merged` 态与阶段投影接线，净增 `<= 10L`）、`kit/skills/lib/plan-sync.mjs`（支持投影与最新审查行，守住 `I_E1_1` 与 `<= 795L`）。
3. **L3 唯一协作面刷新入口与 L4 原语下沉**：新建 `kit/skills/lib/collab-sync.mjs`（含下沉的 `collectMergedArchivedRenames`/`resolveMasterPrdForSubmit` 及 `patchPrSummaryCriteriaBlock`、`syncCollaborationSurfaces`），并在 `kit/skills/lib/gate-receipt.mjs` 下沉 `cmdContainsSubcommand` 与实现 `verifyMergeGateRunsDerivedPipeline` / `computeMergeGateConfigHash` / `resolveMergeGateDeduction`。
4. **L4 生命周期接线与去重**：改造 `review-sync.mjs`（保留 `prBodyRefresh` 返回字段）、`flow-context.mjs`、`flow-lifecycle-hooks.mjs`、`flow-lifecycle.mjs`、`flow-lifecycle-helpers.mjs`、`flow-merge.mjs`（保留 `I_E1_4` 锚点并显式传 `renamedPaths`），删除旧分散实现并保持全仓 `SCC = 0` 与单文件 `<= 800L`。
5. **E2E 门禁、正反双向夹具与故障注入**：新增 `scripts/dev/fixtures-criteria-projection.mjs` 与 `scripts/dev/injections-data-criteria-projection.mjs`，同步校准既有 E3 夹具与 `I_E3_5` 锚点、运行 `node scripts/equip.mjs .`、更新 `docs/TDD.md` / `docs/feature-map.json` / `docs/architecture-map.html` 并跑通全部门禁。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 在 `collab-render.mjs` 落唯一状态投影 + 新建精简 `collab-sync.mjs`（承接 L4 工具下沉与 `patchPrSummaryCriteriaBlock`）+ `gate-receipt.mjs` 承接抵扣（已选） | 投影零依赖留叶模块，编排刷新与 PR 顶部局部替换收单一 L3 模块，下沉共用原语消除跨层环依赖，受检脚本校验堵死门禁绕过 | 已选方案：满足 Deletion-First、严格 `SCC = 0`、全 `.mjs <= 800L`、零门禁绕过、兼容既有终态断言 | 若未来两渲染文件体积大减，可再评估合并 |
| 在 `pr-template-hydrate.mjs` 中新增 `patchPrSummaryCriteriaBlock` 且在 `collab-sync.mjs` 反向导入 `flow-context.mjs` | 直接往 786L 的模板水合文件加 60L 并跨层复用 L4 工具函数 | 否决：必破 800L 单文件红线且引入 L3->L4 环依赖（`SCC > 0`），违反 `docs/TDD.md` 分层不变量 | 永远不应改回 |
| 对任意 `profile.mergeGate` 无条件采信 `deriveMergeGate(implRoot)` 派生步骤做抵扣 | 不校核 `merge-gate` 脚本是否真实执行派生流水线，只要 CI YAML 包含命令即抵扣 | 否决：存在严重门禁绕过漏洞——若 `AGENTS.md` 配 `merge-gate: npm run lint` 或 `--only`/`--dry-run`，会错误跳过 `smoke-verify`/`full-test` | 永远不应改回 |
| 修改 `scripts/dev/merge-gate.mjs` 做步骤缓存 | 在本仓自用门禁脚本里跳跑步骤 | 否决：严禁触碰并行切片 E6 拥有的 `scripts/dev/merge-gate.mjs`，且通用抵扣能力属于随 `kit/` 分发的 `dev-flow` 运行时 | 不适用 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/collab-render.mjs` | 修改 | 新增 `parseStructuredCriterionIds`、`normalizeMustFixCriteria`、`projectCriteriaLifecycleState`、`CRITERIA_LIFECYCLE_STAGES`，扩展 `renderCriteriaProgressChecklist` 消费投影（428L -> 约 580L） | 所有 PR/Issue/Review 渲染调用方 |
| `kit/skills/lib/collab-sync.mjs` (new) | 新增 | 唯一协作面刷新单入口（`syncCollaborationSurfaces` / `refreshIssueSurface` / `refreshPrSurface` / `patchPrSummaryCriteriaBlock`）及下沉的 `collectMergedArchivedRenames` / `resolveMasterPrdForSubmit`（约 340L） | `dev-flow`、`dev-review` |
| `kit/skills/lib/review-comment-render.mjs` | 修改 | 删除 `blockerMatchesCriterion` 与正文正则；`renderReviewSection` 直接消费同一投影的 `criteriaRows` 与 `criteriaStatusText`（197L -> 约 185L） | `review-sync.mjs`、`doc-comments.mjs` |
| `kit/skills/lib/plan-sync.mjs` | 修改 | `collectPlanSummaryMeta` 与 `syncIssueSummaryBody` 支持 `projection` 与 `reviewStatusLine`，保持 `I_E1_1` 锚点并严控行数（786L -> 控制 `<= 795L`） | `collab-sync.mjs`、`doc-plan` |
| `kit/skills/lib/pr-template-hydrate.mjs` | 修改 | 仅新增 `buildLatestReviewStatusSection` 的 `merged` 态分支与 `hydratePrTemplateBody` 阶段投影接入（786L -> 净增 `<= 10L`，控制 `<= 796L`） | `flow-lifecycle.mjs`、`collab-sync.mjs` |
| `kit/skills/lib/gate-receipt.mjs` | 修改 | 下沉 `cmdContainsSubcommand`，新增 `verifyMergeGateRunsDerivedPipeline`、`gateCoversCommand`、`computeMergeGateConfigHash`、`resolveMergeGateDeduction`（369L -> 约 465L） | `flow-lifecycle.mjs`、`flow-lifecycle-helpers.mjs` |
| `kit/skills/dev-review/scripts/review-locks.mjs` | 修改 | `normalizeMustFixObj` 与 `parseMustFixItem` 一次解析入账 `criteria: string[]`（727L -> 约 745L） | `review-ledger.mjs`、`review-sync.mjs` |
| `kit/skills/dev-review/scripts/review-sync.mjs` | 修改 | 删除正则分支与私有 `refreshPrLatestReviewStatusBody`；本地与远端分支均经 `syncCollaborationSurfaces` 同步刷新 Issue 与 PR 正文，保留返回字段 `prBodyRefresh` 并新增 `issueBodyRefresh`（612L -> 约 575L） | `review-pack record`、`fixtures-collab-sync.mjs` |
| `kit/skills/dev-flow/scripts/flow-context.mjs` | 修改 | 删除重复实现，薄 re-export `collectMergedArchivedRenames` 并薄转发 `syncIssuePlanSummaryOnSubmit` 至 `collab-sync.mjs`（E3 基线 739L -> 约 645L） | `flow-lifecycle.mjs`、`flow-merge.mjs`、相关夹具 |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 修改 | `refreshExistingPrBodyForSubmit` 收敛为薄委托 `collab-sync.mjs`（775L -> 约 745L） | `flow-lifecycle.mjs`、相关夹具 |
| `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` | 修改 | `submit`（`submitted`/`reworked`）接入 `syncCollaborationSurfaces`；`handleVerify` 接入 `resolveMergeGateDeduction` 并合并原 `reusedSmokeGate` 特判（780L -> 控制 `<= 785L`） | `flow verify`、`flow submit` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs` | 修改 | `cmdContainsSubcommand` 改为从 `gate-receipt.mjs` 薄 re-export；`recordVerifyEvidenceForFlow` 落账 `gateConfigHash` 与 `deductedFromGate`（781L -> 控制 `<= 785L`） | `flow-lifecycle.mjs` |
| `kit/skills/dev-flow/scripts/flow-merge.mjs` | 修改 | 保留 `const renamedPaths = collectMergedArchivedRenames(ledger, terminalFiles)` 锚点并透传至 `syncCollaborationSurfaces({ stage: 'merged', renamedPaths, ... })` 刷新 PR 正文（`MERGED @ <sha>`）与 Issue 正文（744L -> 约 725L） | `flow merge`、`flow batch` |
| `scripts/dev/fixtures-criteria-projection.mjs` (new) | 新增 | C1-C6 正反双向夹具与全生命周期逐阶回读 E2E 门禁（约 580L，功能域命名符合 `checkProcessArtifactFilenames`） | `scripts/dev/fixtures.mjs` 自动发现 |
| `scripts/dev/injections-data-criteria-projection.mjs` (new) | 新增 | E5 核心判据故障注入验证集（`I_CP_1`..`I_CP_6`，约 130L，自动被 `scripts/dev/injections-data.mjs` 发现） | `scripts/dev/verify-injections.mjs` 自动发现 |
| `scripts/dev/injections-data-collab-lifecycle.mjs` | 修改 | 同步校准 `I_E3_5`（L121）锚点与 `flow-lifecycle.mjs` 新统一入口对齐，并复验 `I_E1_1`、`I_E1_4`、`I_E1_5`、`I_E1_6` 全部保活抓红 | `scripts/dev/verify-injections.mjs` |
| `scripts/dev/fixtures-collab-invariants.mjs` (new) | 修改（E3 合入后同步） | 实施基于合入 E3 后的 `main` 时，同步演进 L449-451、L495-498、L707-710 的 `submit` 阶段断言（submit 刷归档路径且保持 `[ ]` / `实施自检 N/N · 待独立审查`，至 `review_passed` 与 `merged` 变 `[x]`） | `scripts/dev/fixtures.mjs` |
| `.agents/skills/**` | 同步 | 由 `node scripts/equip.mjs .` 自动从 `kit/skills/` 字节级同步 | 本地运行态技能 |
| `docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html` | 同步 | 登记新增模块 `kit/skills/lib/collab-sync.mjs` 与 `projectCriteriaLifecycleState` / 受检 `merge-gate` 抵扣机制并重渲染架构图 | 架构文档与门禁一致性 |

- **对外可见的变化**：
  1. PR/MR 顶部 `## 变更摘要` 与 Issue `pf:plan-summary` 在 `submit`/`reworked` 阶段不再未审先打满 `[x]` 或标「已完成」，改为显式 `实施自检 N/N · 待独立审查` / `实施自检 N/N · 待独立复审` 与 `[ ]`；
  2. `review-pack record` 实时同步刷新关联 Issue 正文与 PR/MR 顶部/底部状态（并兼容保留 `prBodyRefresh` 返回字段）；
  3. `flow merge` 合并确认后实时刷新 PR/MR 正文为 `已合并（MERGED @ <sha>）` 与 `已验收合入 N/N（N/N 已完成：...）` 全 `[x]`（兼容 `scripts/dev/fixtures-conv-s1-merge.mjs` L267 与 `scripts/dev/fixtures-issue-checklist-sync.mjs` L255/L290/L528）；
  4. `--must-fix` 支持结构化多条款（`C1,C3: ...` 或 JSON `criteria: ["C1","C3"]`），不再从自由正文猜条款，纯全局/混合/越界阻塞均有确定性同源输出；
  5. 干净 HEAD 刚跑通受检 `merge-gate` 后，同 HEAD 后续 `verify --mode full|smoke|gate` 自动抵扣免重跑重复验证命令。
- **需要同步改的地方**：
  - 实施基于合入 E3 后的 `main` 执行时，同步演进 `scripts/dev/fixtures-collab-invariants.mjs`（L449-451、L495-498、L707-710）的 `submit` 阶段断言，并同步校准 `scripts/dev/injections-data-collab-lifecycle.mjs` L121 的 `I_E3_5` 锚点；核验 `I_E1_1`、`I_E1_4`、`I_E1_5`、`I_E1_6` 与 `fixtures-conv-s1-merge.mjs`、`fixtures-issue-checklist-sync.mjs`、`fixtures-collab-sync.mjs` 全绿；
  - 执行 `node scripts/equip.mjs .` 保持 `kit/skills/` 与 `.agents/skills/` 字节级一致；
  - 更新 `docs/TDD.md`、`docs/feature-map.json` 与 `docs/architecture-map.html`（`node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs render`）。

## 五、冻结的验收标准

> 动手改代码前冻结；实现期间不顺手删减或放宽标准。每条必须能由一条命令或断言实证。

- [x] C1: 在 `kit/skills/lib/collab-render.mjs` 实现零外部依赖的 `parseStructuredCriterionIds`、`normalizeMustFixCriteria` 与 `projectCriteriaLifecycleState`，在 `kit/skills/dev-review/scripts/review-locks.mjs` 一次性结构化入账 `criteria: string[]`（支持数组、逗号分隔与行首前缀 `C1,C3:`），彻底删除 `kit/skills/lib/review-comment-render.mjs` 中的 `blockerMatchesCriterion` 及 `kit/skills/dev-review/scripts/review-sync.mjs` 中对 `m.summary` 的 `/\b(C\d+)\b/gi` 正则扫描；构造 `{ criterion: "C2", summary: "C1 关联逻辑触发 C2 失败" }`、纯全局无条款阻塞、条款与全局混合阻塞、越界 `C99` 及 `criteria.length === 0` 五类正反用例，断言同一审查评论的 `逐条标准状态` 与 `#### 验收标准逐条核对` 表格由同源 `rows` 产出（`criteria.length > 0` 时拒收 `explicitCriteriaStatus` 覆盖）、100% 一致且不误伤 `C1` 或将纯全局阻塞误判为 `PASS`，经 `node scripts/dev/fixtures.mjs --domain criteria-projection` 验证通过。
- [x] C2: `projectCriteriaLifecycleState` 对单切片确定性覆盖 `planning`、`implementing`、`submitted`、`reworked`、`changes_requested`、`review_passed`、`merged` 七态：未审过前（`planning`/`implementing`/`submitted`/`reworked`）复选框全 `[ ]` 且 `submitted`/`reworked` 显式标为 `实施自检 N/N · 待独立审查` 或 `待独立复审`（绝不标「已完成」）；`changes_requested` 含命中条款时仅本轮 `PASS` 项 `[x]`、`FAIL` 项 `[ ]`，纯全局阻塞时全置 `PENDING`（`[ ]`）且摘要为 `待全局阻塞修复（U 项阻塞：...）`；`review_passed` 全 `[x]`（`独立审查通过 N/N · 待合入`）；`merged` 全 `[x]`（`已验收合入 N/N（N/N 已完成：[x] C1、...）`）；`1:N` 总控 PRD 模式维持非终态 `includeSelf: false` 隔离不误勾、终态 `merge` `includeSelf: true` 聚合，经 `node scripts/dev/fixtures.mjs --domain criteria-projection` 全态正反断言通过。
- [x] C3: 新增单一 L3 编排模块 `kit/skills/lib/collab-sync.mjs` 收口 Issue 与 PR/MR 协作面刷新（同时承接下沉的 `collectMergedArchivedRenames`、`resolveMasterPrdForSubmit` 与 `patchPrSummaryCriteriaBlock`），删除并收敛 `flow-context.mjs`、`flow-lifecycle-hooks.mjs`、`review-sync.mjs`、`flow-merge.mjs` 中四处分散刷新逻辑（`syncCollaborationSurfaces` 按 `Array.isArray(renamedPaths)` 尊重显式 `[]` 保 `I_E1_4`）；所有写回复用 `baselineBody` 增量不变量校验、`canRefreshPrBodyByOwnership` 外部/他人 PR 只读守卫与手写段/`## 自查` 人工勾选保护，兼容多方言远端（含双编号空间）与本地降级且遵守 `MULTI_FORGE_CORE_RE` 零违规与全仓 `SCC = 0`，经 `node scripts/dev/preflight.mjs` 与 `node scripts/dev/fixtures.mjs --domain criteria-projection` 验证通过。
- [x] C4: `review-pack record`（远端与本地通道）同步刷新关联切片 Issue 正文（`pf:plan-summary` 阶段/归档路径/最新审查轮次与结论/进度 + `## 关联的设计产物` + `## 验收标准` 逐条勾选）及己方 PR/MR 正文（同次更新顶部 `## 变更摘要` 验收状态与 `<details>` 勾选框及底部 `## 最新审查与实证状态`，并保留返回字段 `prBodyRefresh`）；`rework -> submit` 重提时同步重置 PR 上下两节与 Issue 正文为 `reworked` 待复审态；`flow merge` 合并确认后将 PR/MR 正文刷新为 `已合并（MERGED @ <sha>）` 与终态全 `[x]` 并刷新切片 Issue 终态后关单（兼容既有合并断言，无权或离线时 Fail-Soft 不阻断收尾），经 `node scripts/dev/fixtures.mjs --domain criteria-projection` 验证通过。
- [x] C5: 将 `cmdContainsSubcommand` 下沉至 `kit/skills/lib/gate-receipt.mjs` 并在同模块实现 `verifyMergeGateRunsDerivedPipeline`、`computeMergeGateConfigHash` 与 `resolveMergeGateDeduction`，接入 `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` 与 `kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs`：仅当 `profile.mergeGate` 直接链式包含目标命令，或经静态验真确认调用本地 `deriveMergeGate` 编排脚本且无 `--only`/`--dry-run`/`--skip` 过滤参数（并将脚本哈希与 `evidenceEnv` 纳入 `gateConfigHash`）且派生步骤精确覆盖目标命令时，同干净 HEAD 的 `verify --mode gate` 免重跑已覆盖的 `smoke-verify` 且后续 `verify --mode full|smoke|gate` 自动抵扣免重复跑 `fixtures.mjs`；反面用例证实「仓库含 CI 流水线但 `merge-gate: npm run lint` 或带 `--only`/`--dry-run`」、脏工作区、HEAD 变化、配置/脚本/流水线哈希漂移、未覆盖命令、自定义 `--cmd` 或内环 `inner: true` 一律失效并强制实跑，且 `edit-gate` 与 `e2eObservation` 门禁零弱化，经 `node scripts/dev/fixtures.mjs --domain criteria-projection` 验证通过。
- [x] C6: 在 `scripts/dev/fixtures-criteria-projection.mjs` 落地全生命周期逐阶回读 E2E 门禁（`submit -> review(changes) -> rework -> submit -> review(pass) -> merge`，覆盖模拟远端与 `local-only` 降级），在每个阶段回读 Issue 正文、PR/MR 正文顶部 `## 变更摘要`、PR/MR 正文底部 `## 最新审查与实证状态` 与审查评论，断言四处状态文案、勾选框集合、归档路径与 `assertWellFormedMarkdownBody` 100% 一致，并覆盖 `1:N` 总控隔离与外部 PR 只读守卫反面用例，经 `node scripts/dev/fixtures.mjs --domain criteria-projection` 退出码 0。
- [x] C7: 全部新增与修改 `.mjs` 单文件严格 `<= 800` 行（其中 `pr-template-hydrate.mjs` 净增 `<= 10L`）、`SCC = 0`、零第三方依赖、零改动并行切片 E6 禁止文件（`scripts/dev/merge-gate.mjs`、`scripts/dev/fixtures.mjs`、`scripts/dev/fixtures-helpers.mjs`、`scripts/dev/verify-injections.mjs`、`.github/workflows/check.yml`）；在 `scripts/dev/injections-data-criteria-projection.mjs` 补齐 `I_CP_1`..`I_CP_6` 故障注入并同步校准 `scripts/dev/injections-data-collab-lifecycle.mjs`（`I_E3_5`）、E3 合入后的 `fixtures-collab-invariants.mjs` 及 `scripts/equip.mjs .`、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`，最终 `node scripts/dev/preflight.mjs`、`node scripts/equip.mjs . --check`、`node scripts/dev/fixtures.mjs --domain criteria-projection` 与 `node scripts/dev/verify-injections.mjs --only I_CP_1,I_CP_2,I_CP_3,I_CP_4,I_CP_5,I_CP_6 --jobs 4` 全部退出码 0。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；全部改动均属协作面状态投影、文档刷新编排与同 HEAD 验证抵扣，不改持久化数据库或远端不可逆结构，且对旧账本/`evidence.json` 完全向后兼容。回滚做法：在主干通过 `git revert <merge-commit>` 反向提交并重跑 `node scripts/equip.mjs .` 与 `node scripts/dev/preflight.mjs` 即可恢复原行为。
- **高风险路径**：触碰 `AGENTS.md` 声明的 `kit/` 高风险路径（`kit/skills/lib/`、`kit/skills/dev-flow/scripts/`、`kit/skills/dev-review/scripts/`），且影响多方言写回与 `verify` 门禁执行判定；合入前须通过独立审查 + 两阶段故障注入验证。
- **故障注入预演**：复用 `scripts/dev/verify-injections.mjs` 与新建自动发现数据文件 `scripts/dev/injections-data-criteria-projection.mjs`，预设以下 6 组注入并断言对应夹具必红、还原必绿：
  1. `I_CP_1`：在 `kit/skills/lib/collab-render.mjs` 恢复对 `m.summary` 的正则匹配或错置 `submitted` / 纯全局阻塞态勾选为 `true` -> `fixtures-criteria-projection.mjs` C1/C2 断言变红；
  2. `I_CP_2`：在 `kit/skills/lib/collab-sync.mjs` 跳过 `refreshIssueSurface` 的 `changes_requested`/`review_passed` 刷新 -> C4/C6 断言变红；
  3. `I_CP_3`：在 `kit/skills/lib/collab-sync.mjs` 绕过 `canRefreshPrBodyByOwnership` 外部 PR 归属守卫 -> C3/C6 反面断言变红；
  4. `I_CP_4`：在 `kit/skills/dev-flow/scripts/flow-merge.mjs` 跳过合并后 PR 正文终态刷新（`MERGED`） -> C4/C6 断言变红；
  5. `I_CP_5`：在 `kit/skills/lib/gate-receipt.mjs` 放宽 `verifyMergeGateRunsDerivedPipeline` 或 `resolveMergeGateDeduction` 的 `dirty` / `headSha` 校验 -> C5 反面断言变红；
  6. `I_CP_6`：在 `kit/skills/lib/collab-sync.mjs` 将非终态 `1:N` 总控 PRD 聚合改为 `includeSelf: true` -> C2/C6 总控隔离断言变红；
  同时验证既有 `scripts/dev/injections-data-collab-lifecycle.mjs` 中 `I_E1_1`、`I_E1_4`、`I_E1_5`、`I_E1_6` 与校准后的 `I_E3_5` 全部保持精准抓红。

## 七、上线与兼容策略

- **灰度与开关**：无需特性开关，合并即对全部 `dev-flow` 与 `dev-review` 协作流生效；离线或无权写回环境保持 Fail-Soft 降级。
- **数据迁移**：无需迁移脚本。历史账本 `mustFix` 仅含单字段 `criterion` 时由 `normalizeMustFixCriteria` 自动兼容；历史 `evidence.json` 缺 `gateConfigHash` 时自动按不抵扣实跑。
- **向后兼容**：保留 `renderCriteriaProgressChecklist`、`buildCriteriaStatusSummary`、`syncIssuePlanSummaryOnSubmit`、`refreshExistingPrBodyForSubmit`、`collectMergedArchivedRenames`、`cmdContainsSubcommand` 的既有导出名与默认调用兼容，保留 `review-sync.mjs` 的 `prBodyRefresh` 返回字段，并使 `merged` 态 `summaryLine` 兼容既有 4 处 `N/N 已完成` 合并断言。

## 澄清与补充记录

- 已确认（Round 1 独立内审修订）：全盘吸收 `crit-slice-e5-r1` 全部 5 项 Must Fix——① 下沉 `collectMergedArchivedRenames`/`resolveMasterPrdForSubmit` 至 `collab-sync.mjs`、`cmdContainsSubcommand` 至 `gate-receipt.mjs` 根除环依赖并尊重显式 `renamedPaths: []` 保 `I_E1_4`；② 增加 `verifyMergeGateRunsDerivedPipeline` 静态脚本验真与脚本哈希/`evidenceEnv` 绑定堵死 `merge-gate` 抵扣绕过；③ `patchPrSummaryCriteriaBlock` 直接落位 `collab-sync.mjs`，确保 `pr-template-hydrate.mjs` 净增 `<= 10L`；④ 严密补全纯全局阻塞、混合阻塞、越界 `C*`、`criteria.length === 0` 与 `explicitCriteriaStatus` 边界；⑤ 修正 C7 `--only I_CP_1..I_CP_6` 精确 ID、`merged` 态兼容格式、既有 E3 夹具/`I_E3_5` 清单与 `prBodyRefresh` 返回兼容。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `PRD`/`Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：在 `kit/skills/lib/collab-render.mjs`（0-import 叶模块）落地 `parseStructuredCriterionIds`、`normalizeMustFixCriteria` 与七态唯一投影纯函数 `projectCriteriaLifecycleState`；在 `kit/skills/dev-review/scripts/review-locks.mjs` 一次入账 `criteria: string[]` 并彻底删除 `review-comment-render.mjs` / `review-sync.mjs` 渲染期正文猜条款正则；新建单一 L3 编排模块 `kit/skills/lib/collab-sync.mjs` 收口 Issue/PR 协作面全生命周期刷新与下沉原语（`collectMergedArchivedRenames` / `resolveMasterPrdForSubmit` / `patchPrSummaryCriteriaBlock`）；在 `kit/skills/lib/gate-receipt.mjs` 下沉 `cmdContainsSubcommand` 并落地参数白名单受检脚本验真 `verifyMergeGateRunsDerivedPipeline`、`computeMergeGateConfigHash` 与 `resolveMergeGateDeduction`（保留无 `mergeGate` 场景下 `mode=smoke && hasVisualCheckFlag` 同 HEAD 复用）；一并根治 `kit/skills/lib/criteria-lock.mjs` 复选框行首锚定漏洞（正文含 `[x]`/`arr[x]` 不再误判 `checked: true`）及 `flow-lifecycle.mjs` 浅薄 `e2e-evidence` 退出码归零漏洞；补齐 `fixtures-criteria-projection.mjs` 与 `injections-data-criteria-projection.mjs`（`I_CP_1..I_CP_6`），`merge-gate.mjs` 12/12 与全量 `verify-injections.mjs --jobs 4` 全绿。
- **与草案的差异**：吸收 Round 2 内审两条非阻塞强化建议（`verifyMergeGateRunsDerivedPipeline` 参数严格白名单同时硬拒 `-h`/`--dir`；`resolveMergeGateDeduction` 保留无 `mergeGate` 场景下 `mode=smoke && hasVisualCheckFlag` 复用），并顺带修复上游 `criteria-lock.mjs` 复选框行首未锚定与 `review-sync.mjs` 重复 `getIssue` 读取（通过 `prefetchedIssueBodies` 去重）。
- **关联同步文件**：`.agents/skills/**`（`equip.mjs .` 字节级同步）、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`、`scripts/dev/fixtures-collab-invariants.mjs`、`scripts/dev/injections-data-collab-lifecycle.mjs`（`I_E3_5`）。
