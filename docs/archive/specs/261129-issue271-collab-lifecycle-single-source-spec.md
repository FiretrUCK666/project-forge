---
kind: spec
title: 全生命周期 Issue/PR/MR 正文与评论单源统一及人话补充位
status: implemented
tier: L3
created: 2026-11-29
updated: 2026-11-29
issue: 271
pr: null
branch: feat/collab-lifecycle-single-source
owner: plan-slice-e1
plan_mode: interactive
approved: true
implemented: true
plan_critique: "passed (reviewer=crit-slice-e1-r2, round=1, sha=49eb34c2c7b3, summary=Round 2 独立复审全绿：audit 0 错，MF1(fixtures-multi-platform:256 切原生复选框且保 L586)、MF2(issue-template-hydrate:388 无关联设计产物节时于 NEXT STEP 前补节及 bug_report.md 回归)、SF1(772L/768L 行预算预警与下沉策略)均核实落地，零 Slice E2 文件越界，既有 fixtures 与注入锚点全兼容。)"
related_prd: null
related_todo: ../todo/261129-issue271-collab-lifecycle-single-source-todo.md
high_risk_paths: [kit/]
---

# 全生命周期 Issue/PR/MR 正文与评论单源统一及人话补充位 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块重构、接口/契约变更与 `kit/` 高风险路径改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / Issue / PR | `feat/collab-lifecycle-single-source` / #271 / 未关联 |
| 负责人 / 内审状态 | plan-slice-e1 / `passed` |
| 规划态 | `interactive`（全部设计项已收敛，独立 Critique 后交维护者批准） |
| 关联 PRD / Todo | 无 / `docs/archive/todo/261129-issue271-collab-lifecycle-single-source-todo.md` |

- **变更一句话**：收口全生命周期 Issue/PR/MR 正文为原生复选框单一真相源、消除路径与表格重复并修复归档路径刷新、去自指 URL 且补齐全阶段可选人话补充位、修复双编号空间平台同号审查漏写与全 5 平台写入口换行守卫，并实现 CLI 可重复文本参数确定性收集。

## 系统变更全景

```mermaid
flowchart LR
  Cli["CLI 多值收集"] -->|透传 note| Comment["评论与人话位"]
  Plan["规划与建单"] -->|全量C项| Render["正文单源渲染"]
  Render -->|归档刷新| Gate["围栏与格式门禁"]
  Comment -->|去自指| Gate
  Gate -->|安全写回| Sync["五端与本地双写"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/markdown-scan.mjs` | 改造 | 新增围栏与行内反引号安全的 `normalizeEscapedNewlinesSafe` 单源原语 |
| `kit/skills/lib/collab-render.mjs` | 改造 | 新增 `renderCriteriaProgressChecklist` 输出原生 `- [ ]`/`- [x] C1:` 清单（保留 `renderLosslessCriteriaTable`） |
| `kit/skills/lib/plan-sync.mjs` | 改造 | `pf:plan-summary` 瘦身为 4 行状态栏、外部 Issue 缺节兜底折叠、围栏感知路径刷新与 `.trimEnd()` 判等 |
| `kit/skills/lib/issue-quality.mjs` | 改造 | 移除 `extractPlanDocContext` 中 `criteria.slice(0, 8)` 静默截断 |
| `kit/skills/lib/issue-template-hydrate.mjs` | 改造 | 收口 `docRefs` 仅在 `## 关联的设计产物` 出现一次，切换至 `normalizeEscapedNewlinesSafe` |
| `kit/skills/lib/pr-template-hydrate.mjs` | 改造 | PR 变更摘要切至原生复选框、`updateChecklistByEvidence` 限定在 `## 自查`、精简 `## 最新审查与实证状态` |
| `kit/skills/lib/doc-comments.mjs` | 改造 | PR 评论移除自指自身 URL、补齐提审与合并人话补充位并新增结构化升级关单评论 `buildEscalatedResolvedComment` |
| `kit/skills/lib/review-comment-render.mjs` | 改造 | PR 审查评论移除自指 URL 并支持 `- **关联 Issue**：`；补齐仅视觉无附件时的标题后空行 |
| `kit/skills/lib/platform-registry.mjs` | 改造 | 为 5 平台注册表声明 `sharedIssuePrNumberSpace` 元数据（保持 10 键 `CAPABILITY_KEYS` 不变） |
| `kit/skills/lib/task-backend.mjs` | 改造 | `RemoteApiBackend` 透传 `sharedIssuePrNumberSpace` |
| `kit/skills/lib/platform-providers.mjs` | 改造 | 全 5 平台写入口统一经 `normalizeEscapedNewlinesSafe` + `assertWellFormedMarkdownBody` |
| `kit/skills/lib/github-client.mjs` | 改造 | GitHub 写入口对齐接入 `normalizeEscapedNewlinesSafe` + `assertWellFormedMarkdownBody` |
| `kit/skills/lib/local-issues.mjs` | 改造 | `claimLocalIssue` 与 `releaseLocalIssue` 补齐 `commentMatchesFp` 幂等去重 |
| `kit/skills/lib/empirical-artifacts.mjs` | 改造 | `formatArtifactEvidenceLines` 在附件表格/大图与视觉核验列表之间补齐空行 |
| `kit/skills/lib/cli.mjs` | 改造 | `parseStandardCli` 记录全量 `multiValues`、导出 `getRepeatedFlagValues` 并无损合并可重复文本参数 |
| `kit/skills/lib/session-state.mjs` | 改造 | `appendPreInitNote` 将多行 `decision` 拆分为独立条目落盘 |
| `kit/skills/dev-flow/scripts/flow.mjs` | 改造 | `merge` 帮助声明补齐 `[--note <text>]` |
| `kit/skills/dev-flow/scripts/flow-start-helpers.mjs` | 改造 | `ackInboundExternalPr` 补齐 `statePayload` 使去重真正生效 |
| `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` | 改造 | 本地/通用模式透传 `isHeadUpdate`/`reworkSummary`/`note`，远端首提同步透传 `note` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs` | 改造 | 归档后持久化 `ledger.archivedDocRenames`（覆盖 `spec`/`todo`/`prd`） |
| `kit/skills/dev-flow/scripts/flow-merge.mjs` | 改造 | 三源合并构造非空 `renamedPaths`、透传 `--note`、结构化升级关单评论 |
| `kit/skills/dev-review/scripts/review-sync.mjs` | 改造 | 按 `sharedIssuePrNumberSpace` 判定是否过滤 `n !== prNum`，修复双编号空间同号 Issue 丢评论 |
| `scripts/dev/fixtures-gate-orchestration-closure.mjs` | 改造 | 同步更新 PR 评论去自指 URL 后的正反断言 |
| `scripts/dev/fixtures-multi-platform.mjs` | 改造 | L256 对 `hydratePrTemplateBody` 断言切为原生复选框 `- [ ]`/`- [x] C1:`（保留 L586 `renderCriteriaProgressTable` 兼容断言） |
| `scripts/dev/fixtures-collab-lifecycle.mjs (new)` | 新增 | 覆盖 C1..C9 的全量正反双向行为断言（含 `bug_report.md` + `docRefs` 回归） |
| `scripts/dev/injections-data-collab-lifecycle.mjs (new)` | 新增 | 覆盖本切片核心判据的故障注入验证集 |

## 一、背景与边界声明

- **要改什么**：
  1. Issue 正文去重与归档刷新：`plan-sync.mjs`（L348-358、L437-460）、`issue-quality.mjs`（L316）、`issue-template-hydrate.mjs`（L16-19、L275-338）、`flow-lifecycle-finalize.mjs`（L210-223、L276-291）、`flow-merge.mjs`（L78-83）。当前存在五类真实缺陷：`pf:plan-summary` 渲染了与 `## 验收标准` 重复的 `progressView.block` 假表；`extractPlanDocContext` 在 L316 用 `criteria.slice(0, 8)` 静默截断第 9 条起验收标准；`hydrateIssueBody` 把 `docRefs` 重复拼进 `scopeLines`/`combinedImpact`/`## 范围与依据`/`## 关联的设计产物` 且 `normalizeEscapedNewlines` 破坏代码围栏与行内 `` `\n` ``；`finalize` 覆写 `ledger.specFile`/`todoFile`/`prdFile` 导致 `flow-merge.mjs` 构造的 `renamedPaths` 恒为空数组，`## 关联的设计产物` 无法刷新为归档路径；`syncIssueSummaryBody` 使用非围栏感知 `split().join()` 且严格字符串判等导致 `local-only` 无尾换行误判变更。
  2. PR/MR 正文单源化：`collab-render.mjs` 与 `pr-template-hydrate.mjs`（L144-147、L307-358、L450-458）。当前变更摘要使用表格假复选框、`updateChecklistByEvidence` 全局扫描正则 `^- \[ \] (.+)$` 存在误勾非 `## 自查` 节原生复选框的风险、`buildLatestReviewStatusSection` 重复渲染 `## 验证证据` 已有的 5 列产物表。
  3. 全生命周期评论、人话补充位与跨平台一致性：`doc-comments.mjs`、`review-comment-render.mjs`、`review-sync.mjs`（L505-508）、`platform-providers.mjs`（L302/L319/L403/L437/L482）、`github-client.mjs`、`local-issues.mjs`（L445-456/L511-521）、`flow-start-helpers.mjs`（L499）、`flow-lifecycle.mjs`（L555-566/L737）、`flow-merge.mjs`（L209/L262）、`empirical-artifacts.mjs`（L576-586）。当前存在 PR 评论自指自身 URL、首次提审/同轮更新/正常合并缺少可选人话补充位、`review-sync.mjs` L507 无条件 `issueNums.filter((n) => n !== prNum)` 导致双编号空间平台（Issue `#1` 与 MR `!1`/`#1` 同号）静默丢弃 Issue 审查评论、`platform-providers.mjs` 写入口未统一接入围栏安全换行归一化与 Markdown 完整性校验、`local-issues.mjs` 的 claim/release 未查重、`ackInboundExternalPr` 缺 `statePayload` 导致去重空转、以及附件大图后缺空行粘连列表。
  4. CLI 多值参数确定性：`cli.mjs`（L92-199）与 `session-state.mjs`（L406），解决重复传 `--decision A --decision B` 或 `--note A --note B` 时后者覆盖前者的数据丢失问题。
- **不改什么**：
  - 严守并行切片边界，**绝不触碰**归属并行 Slice E2 的任何文件：`doc-plan*.mjs`、`static-analyzer*.mjs`、`visual-*.mjs`、`govern-*.mjs`、`verify-tools*.mjs`、`edit-gate*.mjs`、`flow-lifecycle-hooks.mjs`。
  - 保持 17 项 `TASK_BACKEND_METHODS` 与 10 键 `CAPABILITY_KEYS` 契约零变更；保留 `renderLosslessCriteriaTable`（`mode: 'review'` 与既有 `renderCriteriaProgressTable` 导出兼容）；保留 `normalizeEscapedNewlines` 导出签名；保留 `flow.mjs` L129 既有 `GENERATED_BODY_SUBCOMMANDS` 拦截守卫与 `doc-comments.mjs` L176 返工说明锚点以维持全部存量 `verify-injections` 绿灯。
- **本期不做**：
  - 不调整 `verify-tools` / `architecture-map` / `govern-audit` 的架构图渲染与过时验证工具联动（归 Slice E2）。
  - 不修改 `templates/pull-request-template.md` 或 `.github/pull_request_template.md` 7 项固定章节标题（`PR_SECTION_TITLES` 保持与 `preflight` 对拍一致）。
  - 不引入任何第三方依赖。
- **复用既有模块**：
  - `kit/skills/lib/markdown-scan.mjs` 的 `scanLines`、`splitSections`、`assertWellFormedMarkdownBody`（围栏状态机与 Markdown 结构守卫唯一真相源）。
  - `kit/skills/lib/collab-render.mjs` 的 `formatChangeRef`、`formatLinkedChangeLine`、`formatStructuredCritique`、`renderLosslessCriteriaTable`。
  - `kit/skills/lib/empirical-artifacts.mjs` 的 `formatArtifactEvidenceLines`、`summarizeArtifactRecords`。
  - `kit/skills/lib/github-parse.mjs` 的 `computeWriteBackFingerprint`、`parsePfStateTags` 与 `local-issues.mjs` 既有的 `commentMatchesFp`。
- **架构基线关系**：严格对齐 `docs/TDD.md` 中的单向依赖与 `arch-rules`（`kit/**` 自包含且零反向引用 `scripts/`），所有修改后的产品 `.mjs` 均控制在 `<= 800` 行、`SCC = 0`、非 `MULTI_FORGE_CORE_RE` 文件零非 GitHub 平台字面量泄漏。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **围栏与行内反引号安全换行归一化（`kit/skills/lib/markdown-scan.mjs` + `kit/skills/lib/issue-template-hydrate.mjs`）**：
   - 在 `kit/skills/lib/markdown-scan.mjs` 新增并导出 `normalizeEscapedNewlinesSafe(text)`：
     - 先将 `\r\n` 统一为 `\n`，经 `scanLines` 逐行遍历；
     - 当 `info.inFence === true` 时整行原样保留；
     - 对围栏外行，扫描 CommonMark 行内反引号片段（匹配任意长度 `` `+...`+ `` 并配对同长度闭反引号），仅在反引号片段之外将 `/(?<![A-Za-z]:)\\n/g` 替换为真实换行 `\n`（保留 Windows 盘符路径如 `C:\new` 与 `` `\n` `` 字面量）。
   - `kit/skills/lib/issue-template-hydrate.mjs` 从 `kit/skills/lib/markdown-scan.mjs` 导入并重导出 `normalizeEscapedNewlinesSafe`，原 `normalizeEscapedNewlines(text)` 直接委托给 `normalizeEscapedNewlinesSafe(text)`，保持既有导出名与注入点 `I803` 完全兼容。
   - `kit/skills/lib/issue-template-hydrate.mjs` 的 `buildSectionValues` 移除 `scopeLines` 内重复拼装的 `- 关联文档：...`，且当 `impactLines` 非空或 `files` 已被 `impact` 覆盖时不生成多余 `## 范围与依据`；`docRefs` 仅唯一输出在 `## 关联的设计产物` 节。在 `hydrateIssueBody`（L388）中，当 `sec.docRefs` 非空且模板未命中 `关联的设计产物`/`Related Docs`/`Related Issues` 节（如 `.github/ISSUE_TEMPLATE/bug_report.md` 或不含该节的外部模板，且 `matchedCount > 0`）时，自动在 `## [NEXT STEP]` 之前追加 `## 关联的设计产物\n\n${sec.docRefs}`，防止缺节模板静默丢弃关联设计产物与归档刷新锚点。
2. **原生验收复选框单源渲染与 Issue 摘要瘦身（`collab-render.mjs`、`plan-sync.mjs`、`issue-quality.mjs`、`pr-template-hydrate.mjs`）**：
   - `kit/skills/lib/collab-render.mjs` 新增导出 `renderCriteriaProgressChecklist(input = [], opts = {})`（同时兼容位置参数 `(critList, opts)` 与对象参数 `{ criteria, foldRowThreshold = 5, foldCharThreshold = 1200, forceFold = false }`）：
     - 输出 `{ doneCount, total, folded, summaryLine, lines, block }`；
     - `lines` 为原生 `- [ ] C1: ...` / `- [x] C1: ...`（零字符截断，折叠多行文本为空格）；
     - 超过阈值或 `forceFold === true` 时包裹为 `<details>\n<summary>验收标准（done/total 已完成，点击展开）</summary>\n\n...\n\n</details>`（前后留空行兼容五远端）。
   - `kit/skills/lib/issue-quality.mjs` L316：`criteria: criteria.slice(0, 8)` 改为 `criteria: [...criteria]`，全量无损透传。
   - `kit/skills/lib/plan-sync.mjs`：
     - `collectPlanSummaryMeta` 移除 `progressView.block` 假表，仅保留 4 行纯状态栏（`当前状态`、`文档路径`、`Critique 轮次` [含 `critiqueExtraLines` 条件结构化摘要]、`验收进度` 单行汇总）；
     - 新增围栏感知辅助 `hasNativeCriteriaInBody(body)`（跳过代码围栏与 `PLAN_SUMMARY_START..PLAN_SUMMARY_END`，检测是否存在 `CRITERIA_SECTION_HEADING_RE` 标题或 `NUMBERED_CRITERIA_LINE_RE` 复选框）；
     - `syncIssueSummaryBody` 接受 `renamedPaths` 时：① 放宽入口判空条件，使仅含 `renamedPaths` 时也能执行同步；② 逐行经 `scanLines` 对围栏外行执行路径替换（代码围栏内路径原样不动）；③ 当 `summaryBlock` 非空且 `!hasNativeCriteriaInBody(baseBody)` 且 `criteria.length > 0` 时，在 `summaryBlock` 末尾追加 `renderCriteriaProgressChecklist(criteria, { forceFold: true }).block` 作为外部无验收节 Issue 的唯一折叠原生清单兜底；④ 变更判定采用 `nextBody.trimEnd() === curNorm.trimEnd()`，消除 `local-only` 尾部换行差异引发的冗余写入。
   - `kit/skills/lib/pr-template-hydrate.mjs`：
     - `hydratePrTemplateBody` 改用 `renderCriteriaProgressChecklist(primaryCriteria)` 渲染变更摘要中的验收进度清单；
     - `updateChecklistByEvidence` 改用 `splitSections(md)` 定位 `classifyManagedHeading(sec.heading) === 'selfCheck'` 章节，仅在该章节围栏外执行 `- [ ]` 实证勾选，绝不触碰 `## 变更摘要`、`## 验收标准` 或代码围栏；
     - `buildLatestReviewStatusSection` 移除重复调用 `formatArtifactEvidenceLines` 输出 5 列产物表的逻辑，改为仅在 `artList.length > 0 || visual?.required` 时输出单行精炼摘要（`- **实证附件**：N 个（详见「验证证据」节）` 及视觉核验单行状态），将 5 列产物表与对比图单一收敛在 `## 验证证据` 节。
3. **归档路径持久化与刷新（`flow-lifecycle-finalize.mjs` + `flow-merge.mjs`）**：
   - `flow-lifecycle-finalize.mjs`：将 `archivedGroup.moved` 中有效迁移对 `{ from, to }` 写入 `ledger.archivedDocRenames`（经 `updateTaskLedger` 合并去重持久化，同时覆盖 `spec`/`todo`/`prd`），保持 `ledger.specFile`/`todoFile`/`prdFile` 在盘指向与既有下游兼容。
   - `flow-merge.mjs`（`syncMergedIssuesAndEscalations`）：合并三源构造去重后的 `renamedPaths`：① `ledger.archivedDocRenames`；② `specFile`/`todoFile`/`prdFile` 与对应 `archived*File` 不等时的显式对；③ 对既有已归档账本的兜底推导（凡 `docs/archive/(prd|specs|todo)/<file>` 自动补 `{ from: 'docs/$1/<file>', to }`）。
4. **全生命周期评论去自指 URL、人话补充位与跨平台同号修复**：
   - `doc-comments.mjs`：
     - `buildClaimComments`、`buildSubmitComments`、`buildMergeComments` 发往 PR/MR 的 `prCommentBody` 移除 `linkedChangeLine`（避免在 PR 自身评论里自指自身 URL），保留 `- **关联 Issue**：#...`；发往 Issue 的 `issueCommentBody` / `issueCommentBodyFor` 保留单次 `linkedChangeLine`（`- **关联 PR**：` / `- **关联 MR**：`）。
     - `buildSubmitComments` 签名新增可选 `note = ''`：返工分支保持 `- **返工说明**：${cleanReworkSummary}`（兼容 `reworkSummary || note`），若同时提供独立 `note` 则追加 `- **补充说明**：`；同轮 HEAD 更新与首次提审分支当 `cleanNote = sanitizeExternalCommentText(note || reworkSummary)` 非空时在 PR 与 Issue 评论同步输出 `- **补充说明**：${cleanNote}`，为空时省略且零多余空行。
     - `buildMergeComments` 签名新增可选 `mergeNotes = ''`、`note = ''`：当 `cleanMergeNote = sanitizeExternalCommentText(mergeNotes || note)` 非空时，在正常审查通过与人工放行两条分支的 PR 与 Issue 评论均输出 `- **合并说明**：${cleanMergeNote}`，为空时省略。
     - 新增并导出 `buildEscalatedResolvedComment({ taskId, baseBranch, prNumber, prUrl, prRefPrefix, branch, mergeNotes, note })` 供 `flow-merge.mjs` L209 替换单行拼接串，输出结构化多行 Markdown 关单评论。
   - `review-comment-render.mjs`：
     - `renderReviewSection` 仅在 `isIssue === true` 时输出 `linkedChangeLine`；当 `isIssue === false` 且传入非空 `linkedIssues` 时输出 `- **关联 Issue**：#...`，消除 PR 审查评论自指自身 URL。
     - 渲染 `#### 实证附件与对比` 时，若 `artLines[0] !== ''` 自动补前导空行，确保无附件仅视觉核验行时标题与列表间有空行。
   - `platform-registry.mjs` & `task-backend.mjs` & `review-sync.mjs`：
     - `platform-registry.mjs` 为每个 `HostingProvider` 增加声明式字段 `sharedIssuePrNumberSpace`：`gitlab` 与 `gitcode` 为 `false`，`github`/`gitee`/`gitea` 及 `GENERIC_GIT_PROVIDER` / `registerHostingProvider` 默认为 `true`（严格不增改 10 键 `CAPABILITY_KEYS`）。
     - `task-backend.mjs` 在 `RemoteApiBackend` 构造函数透传 `this.sharedIssuePrNumberSpace = provider?.sharedIssuePrNumberSpace ?? true`。
     - `review-sync.mjs` 读取 `const sharedNumberSpace = backend?.sharedIssuePrNumberSpace ?? true`，仅在 `sharedNumberSpace` 为真时执行 `n !== prNum` 过滤；同时把 `linkedIssues: issueNums` 传给 `buildReviewComments`。严禁在 `review-sync.mjs` 写入任何非 GitHub 平台名字面量。
   - `platform-providers.mjs` & `github-client.mjs`：
     - 统一经 `normalizeEscapedNewlinesSafe` + `assertWellFormedMarkdownBody` 处理 5 类写入口（`createIssue`、`updateIssueBody`、`createPr`、`updatePrBody`、`postComment`），保持 `postComment` 与 `createIssue`/`createPr` 的 `.trim()` 语义与 `updateIssueBody`/`updatePrBody` 的原文保留语义一致。
   - `local-issues.mjs`、`flow-start-helpers.mjs`、`flow-lifecycle.mjs`、`flow-merge.mjs`、`flow.mjs`、`empirical-artifacts.mjs`：
     - `local-issues.mjs` 在 `claimLocalIssue` 与 `releaseLocalIssue` 写入前调用 `commentMatchesFp(c, fp)`，命中时幂等返回 `{ ok: true, local: true, deduplicated: true, skipped: true, ... }` 不重复追加。
     - `flow-start-helpers.mjs` 的 `ackInboundExternalPr` 补 `statePayload: { kind: 'inbound-external-pr', action: 'ack', prNumber: Number(prNumber) }`。
     - `flow-lifecycle.mjs` 的 `postLocalLifecycleComments` 透传 `isHeadUpdate: !isReworkLocal && Boolean(ledger.lastSubmittedHead)`、`reworkSummary: submitNote`、`note: submitNote`；远端首提 L737 同步透传 `note`。
     - `flow-merge.mjs` 的 `syncPostMergeTargets` 接收 `mergeNotes`（由 `handleMerge` 透传 `opts.note ?? ''`）并传给 `buildMergeComments` 与 `buildEscalatedResolvedComment`；`flow.mjs` L58 帮助行补充 `[--note <text>]`。
     - `empirical-artifacts.mjs` 的 `formatArtifactEvidenceLines` 在输出 `- **视觉与交互核验**：` 前检查 `lines.length > 0 && lines[lines.length - 1] !== '' && !lines[lines.length - 1].startsWith('- ')`，满足时先推入空行 `''`。
5. **CLI 多值参数确定性收集（`kit/skills/lib/cli.mjs` + `kit/skills/lib/session-state.mjs`）**：
   - `kit/skills/lib/cli.mjs`：
     - 定义 `REPEATABLE_JOIN_FLAGS = Object.freeze(new Set(['decision', 'note']))`，并支持 `schema.joinFlags`（键到分隔符映射，默认 `'\n'`）；
     - 内部以 `multiValues`（`Record<string, string[]>`）记录所有 `valueFlags`、`multiFlags` 及非严格模式选项的按序出现值，随 `parseStandardCli` 返回对象暴露 `multiValues`，同时通过 `WeakMap` 绑定至 `opts` 并导出 `getRepeatedFlagValues(opts, key)`；
     - 若某参数同时出现在 `valueFlags` 与 `multiFlags`（或通过别名指向 `multiFlags`），严格归入 `multiFlags` 数组收集不覆盖；
     - 对 `REPEATABLE_JOIN_FLAGS` 或 `schema.joinFlags` 中的 `valueFlags`，单次传参仍返回原始字符串（零破坏现有调用方），多次传参时以分隔符（默认 `'\n'`）确定性拼接保留全部取值；
     - 对普通标量身份/开关参数（如 `--by b1 --actor b2` 映射至 `agent`），`opts.agent` 保持末值 `'b2'` 兼容，全量历史仍可在 `cli.multiValues.agent` 查得；
     - `TEXT_CONTENT_FLAGS` 控制字符扫描同步覆盖多值数组与拼接串。
   - `kit/skills/lib/session-state.mjs`：`appendPreInitNote` 对传入的字符串型 `decision` 按 `\n` 拆分、裁剪并去空后入 `normalizeList`，使 `doc-plan note --decision A --decision B` 无需修改 `doc-plan*.mjs` 即可在 `decisions[]` 中落盘两条独立结论。

### 数据与状态变更

- 任务账本新增可选向后兼容字段 `ledger.archivedDocRenames?: Array<{ from: string, to: string }>`，由 `flow-lifecycle-finalize.mjs` 写入、`flow-merge.mjs` 读取；旧账本缺失该字段时自动回退至 `docs/archive/(prd|specs|todo)/*` 路径推导，无需离线迁移脚本。
- `ackInboundExternalPr` 新增隐藏评论状态锚点 `<!-- pf-state:{"kind":"inbound-external-pr","action":"ack","prNumber":N,"writeBackFingerprint":"..."} -->`，由 `TaskBackend.postComment` 统一去重，向后兼容旧评论。

### 异常、回退与安全边界

- **Markdown 格式熔断**：全 5 平台写入口统一经 `assertWellFormedMarkdownBody`，若检测到多节标题被折叠进单行立即抛出 `BLOCKED_MALFORMED_MARKDOWN_BODY`（`EXIT.FACT`），拒绝将损坏正文发往远端平台。
- **反引号与围栏保护**：`normalizeEscapedNewlinesSafe`、`syncIssueCriteriaCheckboxes`、`syncIssueSummaryBody` 路径替换与 `updateChecklistByEvidence` 全部走围栏感知扫描，绝不改写 ```` ``` ````/`~~~` 代码块或行内反引号字面量。
- **平台隔离红线**：非 GitHub 平台标识（如双编号空间判定）严格收口在 `MULTI_FORGE_CORE_RE` 允许的内核文件（`platform-registry.mjs`、`task-backend.mjs`、`platform-providers.mjs`），业务脚本仅消费能力/元数据属性 `sharedIssuePrNumberSpace`。
- **行预算与无环守卫**：改动前余量极紧的文件——特别是 `kit/skills/dev-flow/scripts/flow-lifecycle.mjs`（当前 772L，余 28L）与 `kit/skills/lib/pr-template-hydrate.mjs`（当前 768L，余 32L），以及 `plan-sync.mjs`（755L）、`github-client.mjs`（752L）、`flow-merge.mjs`（743L）、`local-issues.mjs`（738L）——实施时必须保持改动极简紧凑，或将通用纯函数下沉至 `kit/skills/lib/collab-render.mjs`（314L）、`kit/skills/lib/markdown-scan.mjs`（557L）与 `kit/skills/lib/doc-comments.mjs`（469L），严格确保每个产品 `.mjs <= 800L` 且 `SCC = 0`。

### 实现顺序

1. **基础 L1 纯函数层**：先落地 `markdown-scan.mjs`（`normalizeEscapedNewlinesSafe`）、`collab-render.mjs`（`renderCriteriaProgressChecklist`）、`cli.mjs`（`multiValues` + 可重复文本参数拼接）、`session-state.mjs`（多行 `decision` 拆分）与 `platform-registry.mjs` / `task-backend.mjs`（`sharedIssuePrNumberSpace`）。
2. **Issue / PR 正文渲染与归档同步层**：依次改造 `issue-quality.mjs`、`issue-template-hydrate.mjs`、`plan-sync.mjs`、`pr-template-hydrate.mjs`、`empirical-artifacts.mjs` 与 `flow-lifecycle-finalize.mjs`。
3. **评论渲染与五端/本地写回层**：改造 `doc-comments.mjs`、`review-comment-render.mjs`、`platform-providers.mjs`、`github-client.mjs`、`local-issues.mjs`、`flow-start-helpers.mjs`、`flow-lifecycle.mjs`、`flow-merge.mjs`、`flow.mjs` 与 `review-sync.mjs`。
4. **套件同步、夹具与故障注入验收**：执行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；同步更新 `scripts/dev/fixtures-gate-orchestration-closure.mjs` 与 `scripts/dev/fixtures-multi-platform.mjs`（L256 切为原生复选框断言，保留 L586 `renderCriteriaProgressTable` 兼容断言），补齐 `scripts/dev/fixtures-collab-lifecycle.mjs` 与 `scripts/dev/injections-data-collab-lifecycle.mjs`；全量运行 `preflight`、`fixtures`、`verify-injections`、`merge-gate`。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 在 `platform-registry.mjs` 声明 `sharedIssuePrNumberSpace` 并由 `RemoteApiBackend` 透传（已选） | 在平台内核注册表标明单/双编号空间，业务脚本 `review-sync.mjs` 按元数据布尔值过滤 | 零平台名泄漏过 `MULTI_FORGE_CORE_RE`，同时正确覆盖 `prRefPrefix` 为 `#` 但仍属双编号空间的平台，且不破坏 10 键 `CAPABILITY_KEYS` 门禁 | 若未来扩展能力矩阵升级为 11 键并同步放宽 `preflight-suite.mjs` 断言时可迁入 `capabilities` |
| 在 `review-sync.mjs` 按 `prRefPrefix === '!'` 或判断平台名字符串（备选） | 直接用 `prRefPrefix !== '!'` 或硬编码平台名分支跳过同号过滤 | `gitcode` 的 `prRefPrefix` 为 `#` 但采用独立 MR 编号空间，仅看 `!` 仍会误丢同号 Issue；硬编码平台名会触发 `preflight` 平台锁定门禁失败 | 绝不采纳硬编码平台名 |
| 在 `cli.mjs` 对可重复自由文本参数采用标量拼接 + 全量 `multiValues` 旁路（已选） | 单次传参保持标量字符串，重复传 `--decision`/`--note` 按 `\n` 拼接并在 `session-state.mjs` 拆行，同时记录 `cli.multiValues` | 100% 兼容既有所有调用方与 `fixtures-conv-s3.mjs` 别名覆盖用例，且在不触碰并行 Slice E2 的 `doc-plan*.mjs` 前提下端到端打通 `--decision A --decision B` | 当所有 CLI 入口统一迁移为显式数组消费后可将 `decision` 直接并入各入口 `multiFlags` |
| 在 `cli.mjs` 把所有重复 `valueFlags` 转为数组返回 `opts[k]`（备选） | 第二次遇到任意 `valueFlag` 自动把 `opts[k]` 变成 `string[]` | 会直接破坏 `fixtures-conv-s3.mjs` 的 `--by b1 --actor b2 => agent='b2'` 断言，并导致下游 `String(opts.xxx)` 或 `.trim()` 调用抛出 `TypeError` | 仅在主版本破坏性升级并同步改写全部 12 个 CLI 入口时考虑 |
| 在 `plan-sync.mjs` 保留 `progressView.block` 表格并同步维护两套验收状态（备选） | Issue 正文既有 `## 验收标准` 复选框，又在 `pf:plan-summary` 贴完整条款表 | 同一份验收清单在 Issue 中展示两遍，表格假复选框在平台无法交互点击且拉长页面噪声 | 仅当外部人工 Issue 缺少 `## 验收标准` 时才用折叠原生清单兜底，不再输出假表 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/markdown-scan.mjs` | 修改 | 新增 `normalizeEscapedNewlinesSafe`（跳过代码围栏与行内反引号） | `issue-template-hydrate.mjs`、`platform-providers.mjs`、`github-client.mjs` |
| `kit/skills/lib/collab-render.mjs` | 修改 | 新增 `renderCriteriaProgressChecklist` 输出原生复选框与按需折叠 | `pr-template-hydrate.mjs`、`plan-sync.mjs` |
| `kit/skills/lib/plan-sync.mjs` | 修改 | 瘦身 `pf:plan-summary` 为 4 行状态栏、外部 Issue 兜底折叠、围栏感知路径替换、`.trimEnd()` 判等 | `doc-plan` 规划同步与 `flow merge` 归档刷新 |
| `kit/skills/lib/issue-quality.mjs` | 修改 | 移除 L316 `criteria.slice(0, 8)` 截断 | `flow-issue-core.mjs` 自动建单与多条款 SPEC/Todo |
| `kit/skills/lib/issue-template-hydrate.mjs` | 修改 | 消除 `docRefs` 多处重复，改走 `normalizeEscapedNewlinesSafe` | `flow issue create`、`flow start --create-issue`、`escalation.mjs` |
| `kit/skills/lib/pr-template-hydrate.mjs` | 修改 | 摘要切原生复选框、`updateChecklistByEvidence` 限定 `## 自查`、精简 `## 最新审查与实证状态` | `flow submit` 与 `review-sync` PR 正文刷新 |
| `kit/skills/lib/doc-comments.mjs` | 修改 | PR 评论移除自指 URL、提审与合并全分支补可选人话补充位、新增 `buildEscalatedResolvedComment` | `flow claim/submit/merge` 全生命周期评论 |
| `kit/skills/lib/review-comment-render.mjs` | 修改 | PR 审查评论移除自指 URL 并支持关联 Issue 行、补齐无附件视觉提示空行 | `review-sync.mjs` 与审查双写 |
| `kit/skills/lib/platform-registry.mjs` | 修改 | 5 平台与通用兜底新增 `sharedIssuePrNumberSpace` 元数据 | `task-backend.mjs`、`review-sync.mjs` |
| `kit/skills/lib/task-backend.mjs` | 修改 | `RemoteApiBackend` 暴露 `sharedIssuePrNumberSpace` | `review-sync.mjs` |
| `kit/skills/lib/platform-providers.mjs` | 修改 | 5 类写入口统一接入 `normalizeEscapedNewlinesSafe` + `assertWellFormedMarkdownBody` | 全 5 托管平台 REST 写路径 |
| `kit/skills/lib/github-client.mjs` | 修改 | 5 类写入口补齐 `normalizeEscapedNewlinesSafe`（与 `assertWellFormedMarkdownBody` 串联） | GitHub CLI/HTTPS/Delegate 写路径 |
| `kit/skills/lib/local-issues.mjs` | 修改 | `claimLocalIssue` / `releaseLocalIssue` 补 `commentMatchesFp` 去重 | `local-only` / `generic-git` 本地工单认领与释放 |
| `kit/skills/lib/empirical-artifacts.mjs` | 修改 | 附件表/大图与 `- **视觉与交互核验**：` 间补空行 | PR 验证证据与审查评论实证段 |
| `kit/skills/lib/cli.mjs` | 修改 | 补 `multiValues`、`getRepeatedFlagValues`、`REPEATABLE_JOIN_FLAGS` / `schema.joinFlags` 与 `multiFlags` 冲突优先 | 全部 12 个内置技能 CLI 入口 |
| `kit/skills/lib/session-state.mjs` | 修改 | `appendPreInitNote` 拆行吸收多值 `decision` | `doc-plan note` / `triage` |
| `kit/skills/dev-flow/scripts/flow.mjs` | 修改 | `merge` 帮助行补充 `[--note <text>]` | `flow.mjs --help` 与 `cli-parity.mjs` |
| `kit/skills/dev-flow/scripts/flow-start-helpers.mjs` | 修改 | `ackInboundExternalPr` 补 `statePayload` | 外部 PR 受理评论去重 |
| `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` | 修改 | 本地提审透传 `isHeadUpdate`/`reworkSummary`/`note`，远端首提透传 `note` | `flow submit` 本地与远端路径 |
| `kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs` | 修改 | 归档时记录 `ledger.archivedDocRenames` | `flow finalize` 与 `flow merge` |
| `kit/skills/dev-flow/scripts/flow-merge.mjs` | 修改 | 三源生成非空 `renamedPaths`、透传 `--note`、升级单改用结构化评论 | `flow merge` 与 `flow batch merge-queue` |
| `kit/skills/dev-review/scripts/review-sync.mjs` | 修改 | 按 `sharedIssuePrNumberSpace` 决定是否过滤同号 Issue，透传 `linkedIssues` | 多平台审查双写 |
| `.agents/skills/` | 修改 | 运行 `node scripts/equip.mjs .` 保持字节级一致 | 本仓运行时镜像与 `preflight` 套件检查 |
| `scripts/dev/fixtures-gate-orchestration-closure.mjs` | 修改 | 对齐更新 PR 评论去自指 URL 后的断言 | `fixtures.mjs` 回归集 |
| `scripts/dev/fixtures-multi-platform.mjs` | 修改 | L256 对 `hydratePrTemplateBody` 断言更新为原生复选框 `- [ ]`/`- [x] C1:`（保留 L586 `renderCriteriaProgressTable` 断言不变） | `fixtures.mjs` 多平台回归集 |
| `scripts/dev/fixtures-collab-lifecycle.mjs (new)` | 新增 | 覆盖 C1..C9 的正反双向单元测试与端到端沙盒断言（含 `bug_report.md` + `docRefs` 回归） | `fixtures.mjs` 自动发现加载 |
| `scripts/dev/injections-data-collab-lifecycle.mjs (new)` | 新增 | 覆盖本切片关键判据的故障注入验证用例 | `verify-injections.mjs` 自动发现加载 |

- **对外可见的变化**：
  - `flow.mjs merge` 支持可选 `[--note <text>]` 人话补充位；`flow.mjs submit` 的 `--note` 覆盖首次提审、同轮更新、返工与本地模式全部场景，且重复传 `--note`/`--decision` 不再覆盖前值。
  - Issue 正文 `pf:plan-summary` 瘦身为 4 行状态栏，PR/MR 正文验收进度升级为原生复选框并移除 `## 最新审查与实证状态` 重复的 5 列产物表，PR/MR 评论移除自指自身 URL。
- **需要同步改的地方**：`.agents/skills/` 经 `equip.mjs .` 派生同步；`scripts/dev/fixtures-gate-orchestration-closure.mjs` 与 `scripts/dev/fixtures-multi-platform.mjs`（L256）断言更新；新增 `scripts/dev/fixtures-collab-lifecycle.mjs` 与 `scripts/dev/injections-data-collab-lifecycle.mjs`。

## 五、冻结的验收标准

> 动手改代码前冻结；实现期间不顺手删减或放宽标准。每条均由具体命令与正反双向断言实证。

- [x] C1: `kit/skills/lib/plan-sync.mjs` 的 `collectPlanSummaryMeta` 移除 `progressView.block` 假表、将 `pf:plan-summary` 收敛为 4 行状态栏（保留结构化 Critique 摘要），`syncIssueSummaryBody` 对已含 `## 验收标准` 或原生 `C<N>` 复选框的 Issue 零重复渲染，仅在外部人工 Issue 缺少 `## 验收标准` 时以 `renderCriteriaProgressChecklist(..., { forceFold: true })` 折叠兜底，并以 `.trimEnd()` 判等消除 `local-only` 无尾换行误判；由 `node scripts/dev/fixtures.mjs --only collab-lifecycle` 正反断言退出码 0 实证。
- [x] C2: `kit/skills/lib/issue-quality.mjs` 移除 `criteria.slice(0, 8)` 截断使 `>= 10` 条验收标准全量提取；`kit/skills/lib/issue-template-hydrate.mjs` 使 `docRefs` 仅在 `## 关联的设计产物` 出现一次且无重复，且当 `sec.docRefs` 非空但模板未含该节（如 `.github/ISSUE_TEMPLATE/bug_report.md` 或自定义外部模板，且 `matchedCount > 0`）时在 `## [NEXT STEP]` 前自动追加 `## 关联的设计产物` 防止静默丢弃；`kit/skills/lib/markdown-scan.mjs` 与 `issue-template-hydrate.mjs` 的 `normalizeEscapedNewlinesSafe` 跳过代码围栏与行内反引号（不破坏 `` `\n` `` 与 Windows `C:\new`）且在围栏外正常展开 `\n`；由 `node scripts/dev/fixtures.mjs --only collab-lifecycle`（含 `bug_report.md` + `docRefs` 正反回归用例）退出码 0 实证。
- [x] C3: `kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs` 归档时将 `spec`/`todo`/`prd` 迁移对持久化至 `ledger.archivedDocRenames`；`kit/skills/dev-flow/scripts/flow-merge.mjs` 三源合并产出非空 `renamedPaths`（含旧账本回退推导）；`kit/skills/lib/plan-sync.mjs` 围栏感知刷新 Issue 中 `## 关联的设计产物` 路径为 `docs/archive/...` 且绝不改写代码围栏内路径；由 `node scripts/dev/fixtures.mjs --only collab-lifecycle` 端到端 finalize+merge 沙盒断言退出码 0 实证。
- [x] C4: `kit/skills/lib/collab-render.mjs` 导出 `renderCriteriaProgressChecklist` 输出原生 `- [ ]`/`- [x] C1:` 并按阈值折入带前后空行的 `<details>`；`kit/skills/lib/pr-template-hydrate.mjs` 摘要采用原生复选框、`updateChecklistByEvidence` 严格限定在 `## 自查` 节（反例：含关键字的 `## 验收标准` / `## 变更摘要` 复选框绝不误勾）、`buildLatestReviewStatusSection` 删除重复的 5 列产物表仅保留单行摘要；`scripts/dev/fixtures-multi-platform.mjs` L256 同步更新为断言原生复选框 `- [ ]`/`- [x] C1:`（保留 L586 对 `renderCriteriaProgressTable` 的兼容断言）；由 `node scripts/dev/fixtures.mjs --only collab-lifecycle` 与 `node scripts/dev/fixtures.mjs --domain multi-platform` 退出码 0 实证。
- [x] C5: `kit/skills/lib/doc-comments.mjs` 与 `kit/skills/lib/review-comment-render.mjs` 对 PR/MR 评论移除自指自身 URL 并保留 Issue `- **关联 PR/MR**：` 与 PR `- **关联 Issue**：`；`buildSubmitComments`（首次提审/同轮更新/返工）与 `buildMergeComments`（正常通过/人工放行）均支持可选 `--note` / `note` / `mergeNotes`（未传省略无空行，传入经 `sanitizeExternalCommentText` 脱敏）；`flow-merge.mjs` 透传 `--note` 并通过 `buildEscalatedResolvedComment` 输出结构化升级关单评论；`flow.mjs --help` 声明 `merge [--note <text>]` 并通过 `cli-parity`；由 `node scripts/dev/fixtures.mjs --only collab-lifecycle` 与 `node scripts/dev/preflight.mjs` 退出码 0 实证。
- [x] C6: `kit/skills/lib/platform-registry.mjs` 与 `kit/skills/lib/task-backend.mjs` 暴露 `sharedIssuePrNumberSpace`（双编号空间平台为 `false`，单编号空间平台为 `true`，10 键 `CAPABILITY_KEYS` 与 17 项 `TASK_BACKEND_METHODS` 不变）；`kit/skills/dev-review/scripts/review-sync.mjs` 在双编号空间同号场景（Issue `#1` + MR `!1`/`#1`）同时双写两个目标且不在非内核文件引入非 GitHub 平台字面量；`kit/skills/lib/platform-providers.mjs` 与 `kit/skills/lib/github-client.mjs` 全 5 类写入口统一经 `normalizeEscapedNewlinesSafe` + `assertWellFormedMarkdownBody`；由 `node scripts/dev/fixtures.mjs --only collab-lifecycle` 正反断言退出码 0 实证。
- [x] C7: `kit/skills/lib/local-issues.mjs` 的 `claimLocalIssue`/`releaseLocalIssue` 具备 `commentMatchesFp` 幂等去重；`kit/skills/dev-flow/scripts/flow-start-helpers.mjs` 的 `ackInboundExternalPr` 补 `statePayload` 真实去重；`kit/skills/dev-flow/scripts/flow-lifecycle.mjs` 本地模式透传 `isHeadUpdate`/`reworkSummary`/`note`；`kit/skills/lib/empirical-artifacts.mjs` 在附件表/大图与视觉核验列表间补齐空行；由 `node scripts/dev/fixtures.mjs --only collab-lifecycle` 正反断言退出码 0 实证。
- [x] C8: `kit/skills/lib/cli.mjs` 的 `parseStandardCli` 记录全量 `cli.multiValues`、导出 `getRepeatedFlagValues`、`multiFlags` 冲突优先收集，且重复 `--decision A --decision B` 与 `--note A --note B` 确定性拼接不被覆盖，同时 `--by b1 --actor b2` 保持末值 `'b2'` 兼容；`kit/skills/lib/session-state.mjs` 的 `appendPreInitNote` 将多行 `decision` 拆分为两条独立记录入 `decisions[]`；由 `node scripts/dev/fixtures.mjs --only collab-lifecycle` 与 `node scripts/dev/fixtures.mjs --domain conv-s3` 退出码 0 实证。
- [x] C9: 严守 Slice E1 文件边界零触碰 Slice E2 文件（`doc-plan*.mjs`、`static-analyzer*.mjs`、`visual-*.mjs`、`govern-*.mjs`、`verify-tools*.mjs`、`edit-gate*.mjs`、`flow-lifecycle-hooks.mjs`）；全量 `.mjs <= 800L`、`SCC = 0`、零第三方依赖、零 `MULTI_FORGE_CORE_RE` 违规；同步更新 `scripts/dev/fixtures-gate-orchestration-closure.mjs` 与 `scripts/dev/fixtures-multi-platform.mjs`（L256），补齐 `scripts/dev/fixtures-collab-lifecycle.mjs` 与 `scripts/dev/injections-data-collab-lifecycle.mjs`；`node scripts/equip.mjs . --check`、`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/verify-injections.mjs --jobs 4`、`node scripts/dev/merge-gate.mjs` 全部退出码 0。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`one-way`（触及 `kit/` 内置技能分发单源、五平台写入口守卫、CLI 公共解析器与评论渲染契约）；回滚做法：合前直接丢弃或 `git revert` 功能分支提交并重跑 `node scripts/equip.mjs .` 与 `node scripts/dev/preflight.mjs`；合后采用反向提交回退并同步重建 `.agents/skills/` 镜像。
- **高风险路径**：`kit/`（特别是 `kit/skills/lib/cli.mjs`、`kit/skills/lib/plan-sync.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/lib/platform-providers.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-review/scripts/review-sync.mjs`）。
- **故障注入预演**：新增 `scripts/dev/injections-data-collab-lifecycle.mjs` 并经 `node scripts/dev/verify-injections.mjs --jobs 4` 逐条证伪以下关键判据：① `plan-sync.mjs` 恢复输出 `progressView.block` 假表或非围栏感知路径替换；② `issue-quality.mjs` 恢复 `criteria.slice(0, 8)` 静默截断；③ `markdown-scan.mjs` 的 `normalizeEscapedNewlinesSafe` 破坏行内 `` `\n` `` 或代码围栏；④ `flow-merge.mjs` 丢弃 `archivedDocRenames` 导致 `renamedPaths` 为空；⑤ `pr-template-hydrate.mjs` 的 `updateChecklistByEvidence` 误勾 `## 验收标准`；⑥ `review-sync.mjs` 在双编号空间平台误滤同号 Issue `#1`；⑦ `platform-providers.mjs` 写入口绕过 `assertWellFormedMarkdownBody`；⑧ `cli.mjs` 重复 `--decision`/`--note` 静默覆盖前值。同时校验既有 85 条涉及 E1 文件的存量故障注入 100% 继续变红捕获。

## 七、上线与兼容策略

- **灰度与开关**：无需运行时特性开关；新渲染格式与人话补充位（`--note` / `mergeNotes`）均为向后兼容增量能力，未传补充位时自动省略。
- **数据迁移**：无需迁移脚本。`ledger.archivedDocRenames` 为可选增量字段，对既有已完成 `finalize` 的旧账本在 `flow-merge.mjs` 中自动按 `docs/archive/(prd|specs|todo)/*` 回退推导 `renamedPaths`。
- **向后兼容**：
  - 保留 `renderLosslessCriteriaTable`（`mode: 'review'` 与 `renderCriteriaProgressTable`）与 `normalizeEscapedNewlines` 导出签名；
  - 保留 `CAPABILITY_KEYS`（10 键）与 `TASK_BACKEND_METHODS`（17 项）不变；
  - `cli.mjs` 对单次传参的 `valueFlags` 与标量别名（如 `--by`/`--actor`）保持原有返回值类型与语义，零破坏 12 个 CLI 入口；
  - 归档同步后经 `node scripts/equip.mjs .` 保持 `kit/skills/` 与 `.agents/skills/` 字节级一致。

## 澄清与补充记录

- 已确认（2026-11-29 · pre-init）：Issue 正文以 `## 验收标准` 为唯一原生复选框源，`pf:plan-summary` 瘦身为 4 行状态栏且零重复，PR/MR 同步改用原生复选框，全流程评论去自指 URL、补齐可选人话补充位并与幂等刷新单源统一。
- 已确认（2026-11-29 · scope-lock）：并行切片职责清晰分离——Slice E1 仅负责本规范列明的协同正文/评论/跨平台写回与 CLI 多值收集文件，严禁触碰归属并行 Slice E2 的 `doc-plan*.mjs`、`static-analyzer*.mjs`、`visual-*.mjs`、`govern-*.mjs`、`verify-tools*.mjs`、`edit-gate*.mjs`、`flow-lifecycle-hooks.mjs`。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `PRD`/`Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：按 C1–C9 全量落地 22 个 `kit/skills/` 源文件（全部 <= 786L、`SCC=0`、零第三方依赖、零非 GitHub 平台字面量越界）、同步 `.agents/skills/` 派生镜像并补齐双向行为断言 `scripts/dev/fixtures-collab-lifecycle.mjs`（8 组正反用例）与故障注入集 `scripts/dev/injections-data-collab-lifecycle.mjs`（8 条核心注入）。
- **与草案的差异**：无偏离；按 SPEC 保持全部既有导出与 10 键 `CAPABILITY_KEYS` / 17 项 `TASK_BACKEND_METHODS` 契约零破坏。
- **关联同步文件**：`.agents/skills/`（经 `equip.mjs .` 同步）、`scripts/dev/fixtures-gate-orchestration-closure.mjs`、`scripts/dev/fixtures-multi-platform.mjs`、`scripts/dev/fixtures-collab-lifecycle.mjs`、`scripts/dev/injections-data-collab-lifecycle.mjs`。
