---
kind: spec
title: PR/MR/Issue 单源协同投影、无损验收条款与 Frontmatter 结构化审计
status: implemented
tier: L3
created: 2026-11-29
updated: 2026-11-29
issue: 256
pr: 258
branch: feat/pr-issue-single-source-sync
owner: planner-s4-collab
plan_mode: interactive
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-s4-r2, round=2, sha=07ed7f6c718b, summary=Round 2 独立源码盲审通过：已对照底层源码与既有夹具核实 Round 1 全部 6 项 Major（M1-M6）彻底闭合。全部 3 处旧 PR 断言夹具与 C2 两态表头契约精确对齐；claimTask 全链路 prUrl 透传与 review-comment-render 及 doc-comments 硬编码位点全覆盖；hasLocalOnlyMarker（platform.mjs:264）与 resolveCommonGitDir（git-fast.mjs:50）归属、三态 role 推导、worktree 共享 plan-sync-keys 与陈旧 local-only 自愈一致；全部 99 处既有受触及故障注入锚点 1 比 1 核准无漏项；mergeRefreshedPrBody 围栏感知与纯手写保底及 isOneWayBoundaryFile 向后兼容策略完备；empirical-artifacts 前缀正则防 Windows 盘符误拆且保住 5 列表头与 I_MP7；collab-render 零内部导入且全部贴线文件可稳控在 800 行以内。实施提示（Minor）：SPEC 第 116 行 evaluateWorktreePolicy 实为 workflow-policy.mjs:155 的 determineWorkflowPolicy，实现时按真实符号透传 repoRoot 并注意控制 workflow-policy.mjs 行数不超过上限。)"
related_prd: null
related_todo: ../todo/261129-issue256-pr-issue-single-source-sync-todo.md
high_risk_paths: [kit/skills/lib/, kit/skills/dev-flow/, kit/skills/dev-review/, kit/skills/dev-plan/]
---

# PR/MR/Issue 单源协同投影、无损验收条款与 Frontmatter 结构化审计 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块契约收敛与高风险 `kit/` 改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / Issue / PR | `feat/pr-issue-single-source-sync` / #256 / #258 |
| 负责人 / 内审状态 | planner-s4-collab / `passed`（已按 Round 1 M1-M6 修订待复审） |
| 规划态 | `interactive`（经独立 Critique 内审并 `approve` 后交由实施者 rebase 最新 `main` 开工） |
| 关联 PRD / Todo | 无 / `docs/archive/todo/261129-issue256-pr-issue-single-source-sync-todo.md` |

- **变更一句话**：收口 PR/MR/Issue 变更引用、无损验收条款表格、规划同步、PR/MR 正文生命周期幂等刷新、实证附件阶段标注与大图/并排对比展示，以及 `doc-audit` Frontmatter 结构化剥离，消除跨平台错链、反引号硬截断、`Round 0`、规划评论丢失、PR 正文与实证陈旧及占位符误报。

## 系统变更全景

```mermaid
flowchart LR
  Leaf["单源渲染叶"] --> Comm["评论与审校"]
  Leaf --> Crit["无损条款表"]
  Leaf --> Hyd["PR正文水合"]
  Art["实证图排版"] --> Hyd
  Ops["规划建账"] --> Sync["规划同步"]
  Crit --> Sync
  Hyd --> Sub["提交刷新"]
  Sub --> Back["五远端更新"]
  Audit["审计分流"] --> FM["前置头校验"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/collab-render.mjs` (new) | 新增 | 零内部依赖叶模块（`0 import`，绝不反向导入 `critique-diff.mjs`）：`formatChangeRef`、`sanitizeLosslessCell`、`renderLosslessCriteriaTable`、`formatStructuredCritique`、`truncateAtSemanticBoundary` |
| `kit/skills/lib/doc-comments.mjs`、`kit/skills/lib/review-comment-render.mjs`、`kit/skills/dev-review/scripts/review-sync.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs`、`kit/skills/lib/task-backend.mjs`、`kit/skills/lib/task-backend-local.mjs` | 改造 | 统一复用 `formatChangeRef` 并补齐 `claimTask` 全链路 `prUrl` 透传，彻底消除全部 `PR #N` 与 Issue 自引用 `Fixes #self` |
| `kit/skills/lib/master-criteria-sync.mjs`、`kit/skills/lib/plan-sync.mjs`、`kit/skills/dev-plan/scripts/doc-plan-ops.mjs` | 改造 | 三端统一无损条款表格、去 `Round 0`、结构化 `plan_critique`、三态 `role` 推导与 linked worktree 归一根治规划同步落入 `local-only` |
| `kit/skills/lib/empirical-artifacts.mjs` | 改造 | `--artifact` 支持可选 `before:`/`after:` 阶段前缀（默认 `after`，前后端/CLI/UI/数据通用）；保留 5 列元数据表并在下方渲染改后大图或改前/改后双列并排对比 |
| `kit/skills/lib/github-client.mjs`、`kit/skills/lib/platform-providers.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/lib/platform-registry.mjs`、`kit/skills/lib/workflow-policy.mjs` | 改造 | 五远端 `updatePrBody`（不支持安全降级）、`flow submit` 幂等刷新托管节与最新改后实证且保留手写段、多模板目录、语义截断、补全 `等 N 项` 与带 `repoRoot` 校验排除 `.agents/skills/` 派生镜像误报 `one-way` |
| `kit/skills/dev-plan/scripts/doc-audit-helpers.mjs`、`kit/skills/dev-plan/scripts/doc-audit.mjs` | 改造 | 结构化分离 YAML Frontmatter 与 Body 占位检查，跳过机器字段并放行数学比较表达 |

## 一、背景与边界声明

- **实测根因（Issue #252 / PR #253 / Issue #254 / Issue #256）**：
  1. `review-comment-render.mjs:46,80,148`、`flow-merge.mjs:202` 与 `doc-comments.mjs:322-323` 等多处仍拼接 `PR #N`（在 GitLab/GitCode 会把 MR `!N` 错链到无关 Issue `#N`），`task-backend.mjs:74-86` 与 `task-backend-local.mjs:185-207` `claimTask` 未透传 `prUrl`，且 `doc-comments.mjs:204,227` 在 Issue 自身评论写入 `Fixes #self`。
  2. `master-criteria-sync.mjs:233` 固定 120 字符硬截断把 `C1..C12` 砍断在反引号中间；`plan-sync.mjs:381` 在无轮次事件打印 `- 轮次：Round 0`，`:300,353` 将 500 字 `plan_critique` 机器串直接糊进单行；`doc-plan-ops.mjs:539-572` 建账本未写入真实远端 `role`/`providerId` 落默认 `local-only`/`none`，随后 `plan-sync.mjs:528,538` 盲信陈旧账本且未用 `resolveCommonGitDir` 归一 linked worktree，导致评论吞入本地 `.jsonl`（Issue #254 与本次 Issue #256 均现场复现）。
  3. 已有 PR/MR 返工重跑 `flow submit` 仅发评论不更新 PR 正文与最新实证；`pr-template-hydrate.mjs:431-432` `.slice(0, 6)` 静默裁切路径、`:422` 与 `:464` 重复输出两遍「关联文档」、`:68` 180 字硬切残句，`workflow-policy.mjs:140` 把 `.agents/skills/` 派生镜像误判为 `one-way`；`empirical-artifacts.mjs:501-507` 把已上传实证图挤进 5 列元数据表最末窄格且未区分 `before`/`after` 阶段。
  4. `doc-audit.mjs:320-323` 将已解析 YAML Frontmatter 字符串（如 `plan_critique` 内 `<= 788L ... >18`）直接喂入正文占位符正则，引发 `UNRESOLVED_ANGLE_PLACEHOLDER` 误报。
- **要改什么**：上述四大支柱与实证附件展示收口在 `kit/skills/` 的实现，及对应测试夹具与故障注入。
- **不改什么**：不触碰 `CAPABILITY_KEYS`（锁死 10 键）、不改变 `TASK_BACKEND_METHODS`（锁死 17 项，`updatePrBody` 作为扩展方法与 `updateIssueBody`/`uploadAttachment` 对齐）、不破坏 `scripts/dev/injections-data.mjs` 既有 **99 处**受触及锚点。
- **本期不做**：不触碰并行返工中的 Slice 3 视觉与 Brief 同步 worktree（`.worktrees/impl-visual-brief-sync-and-diagram-craft`）、不改视觉截图采集引擎、不引入第三方 npm 依赖。
- **复用既有模块**：`kit/skills/lib/markdown-scan.mjs`（围栏状态机与 `stripMarkdownCodeSpans`）、`kit/skills/lib/pr-template-hydrate.mjs`（`formatFileSample`）、`kit/skills/lib/platform-registry.mjs`（`resolveRemoteTarget`、`readGitConfigFast`）、`kit/skills/lib/platform.mjs:264`（`hasLocalOnlyMarker`）、`kit/skills/lib/git-fast.mjs:50`（`resolveCommonGitDir`）、`kit/skills/lib/ledger.mjs`（`readTaskLedger`、`updateTaskLedger`）、`kit/skills/lib/github-client.mjs`（`withUtf8TempFile`、`assertWellFormedMarkdownBody`）、`kit/skills/lib/platform-providers.mjs`（`sanitizePayloadFourByteChars`）与 `kit/skills/lib/empirical-artifacts.mjs`（`stageAndSyncTaskArtifacts`、`formatArtifactEvidenceLines`）。
- **架构基线关系**：严格遵循 `docs/TDD.md` 与 `AGENTS.md` `arch-rules`（`kit/**` 不反向依赖 `scripts/dev/**` 或 `scripts/lib/**`），`collab-render.mjs` 零内部导入确保 `SCC = 0`，全部文件硬控 `<= 800L`，仅用 Node 18+ `node:*` 内置模块。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **支柱一：唯一变更引用原语 `kit/skills/lib/collab-render.mjs` (new) 与全链路 `prUrl` 透传**
   - `collab-render.mjs` 零内部导入，导出 `formatChangeRef({ prNumber, prUrl, prRefPrefix = '#', branch = null })`：优先级 `cleanPrUrl`（单次裸 URL，支持五远端与移动端原生富展开） -> `${prefix}${validPrNum}`（GitLab `!N`，GitHub/GitCode/Gitee/Gitea `#N`） -> `branch ? '分支 `' + cleanBranch + '`' : ''`；绝不输出 `PR #N` 或 `PR #null`。
   - 经 `doc-comments.mjs`、`doc-templates.mjs`、`docs.mjs` 重导出，统一收口全部硬编码位点：
     - `doc-comments.mjs`：`buildClaimComments`（`:116-119`）、`buildSubmitComments`（`:159-163`）、`buildMergeComments`（`:246-250`）与 `buildIntakeDecisionComments`（`:322-323` 接受可选 `prUrl`/`prRefPrefix`，`targetType === 'pr'` 时用 `formatChangeRef` 替换 `PR #${targetNumber}`）；删除 `issueCommentBodyFor`（`:204,227`）在 Issue 自身评论里自引用 `Fixes #${iss}`。
     - `review-comment-render.mjs`：`:46`（`合并 PR #${prNum}`）、`:80`（标题移除 `（PR #N）` 改为单行 `- **关联变更**：${changeRef}`，页脚不重复输出 URL）与 `:148`（`详见 PR #${prNum}`）全部改调 `formatChangeRef`；`review-sync.mjs:308,410` 透传 `prUrl` 与 `prRefPrefix`。
     - `flow-merge.mjs:202`（升级关单评论改调 `formatChangeRef`）。
     - `claimTask` 全链路透传：`flow-merge-claim.mjs:540` -> `task-backend.mjs:74-86`（`RemoteApiBackend.claimTask` 新增接收 `prUrl = null` 并转发 `buildClaimComments`）与 `task-backend-local.mjs:185-207`（`localClaimTask` 新增接收 `prUrl = null` 并透传本地认领记录）。
   - 同步更新全部 3 处硬断言 `PR #N` 的既有夹具：`scripts/dev/fixtures-review-contracts.mjs:491-493,561`、`scripts/dev/fixtures-flow.mjs:217`（`PR #88`）与 `scripts/dev/fixtures-conv-s1-merge.mjs:248`（`PR #20`）。

2. **支柱二：三端唯一无损条款渲染 + 去 `Round 0` + 结构化 `plan_critique` + 规划同步根治**
   - `kit/skills/lib/collab-render.mjs` (new) 导出纯函数（零内部导入，不导入 `critique-diff.mjs`）：
     - `sanitizeLosslessCell(raw)`：折叠 `\r?\n` 为空格并将未转义 `|` 转为 `\|`，**零字符硬截断**。
     - `renderLosslessCriteriaTable({ criteria, mode, foldRowThreshold = 5, foldCharThreshold = 1200 })`：冻结两态精确表头与首列格式——
       - `mode: 'progress'`（Issue `pf:plan-summary` 与 PR/MR 正文）：表头 `| 条款 | 状态 | 说明 |`，首列带反引号 `` `C1` ``（对齐 `scripts/dev/fixtures-multi-platform.mjs:256,586`）。
       - `mode: 'review'`（PR/Issue 审查评论）：表头 `| 标准 | 状态 | 核对内容与阻塞定位 |`，首列无反引号 `| C1 | FAIL |` / `| C2 | PASS |`（对齐 `scripts/dev/fixtures-flow.mjs:210,217` 与 `review-sync.mjs:49`）。
       - 折叠策略：`FAIL` / `Must Fix` 行**永远顶置展开不折叠**；短清单（`<= 5` 行且 `<= 1200` 字符）直接完整展开；仅在长清单（`> 5` 行或 `> 1200` 字符）将全量或已通过 `PASS` 折入 `<details>\n<summary>验收标准逐条核对（X/Y PASS，点击展开）</summary>\n\n| ... |\n\n</details>`（表前后必留空行兼容五远端，零截断零丢信息）。`master-criteria-sync.mjs` 与 `review-comment-render.mjs` 统一消费该原语，同时保留 `review-sync.mjs` 的 `sanitizeReviewTableCell`（锚点 `I193`）。
     - `formatStructuredCritique(raw)`：纯正则/字符解析 `plan_critique`（结论、`round`、`reviewer`、`sha`、`summary`），输出独立状态行与摘要（`summary.length > 160` 自动入 `<details>`）。
     - `truncateAtSemanticBoundary(text, maxLen = 180)`：优先在句末/分句标点（`。`、`；`、`;`、`. `、`！`、`？`、`）`、`)`）截断，且绝不截断行内代码反引号与 Markdown 链接。
   - `plan-sync.mjs:381`：仅当 `Number.isInteger(Number(round)) && Number(round) > 0` 时渲染 `- 轮次：Round ${round}`；`:300,353` 改调 `formatStructuredCritique`。
   - **三态 `role` 推导、linked worktree 归一与陈旧 `local-only` 自愈**：
     - 确定性三态推导（供 `doc-plan-ops.mjs:539-572` 与 `plan-sync.mjs:522-560` 共用）：先经 `resolveCommonGitDir`（`git-fast.mjs:50`）解析共享 `commonGitDir` 与主仓 `mainRoot`；若 `!hasRemote` 或 `hasLocalOnlyMarker(commonGitDir, { hasRemote })`（`platform.mjs:264`）或显式 `opts.role === 'local-only'` -> `'local-only'`（`providerId = 'none'`）；否则跑 `resolveRemoteTarget(remotes)`：① `providerId === 'generic-git'` 或 `capabilities.api === false` -> `'generic-git'`；② 存在与 `origin` 不同仓库的 `upstream` -> `'contributor-fork'`；③ 其余有效 API 远端 -> `'maintainer'`。
     - `doc-plan-ops.mjs:539-572` 建账本直接写入推导出的 `role`/`providerId`；`plan-sync.mjs:471-476` 入口先用 `resolveCommonGitDir` 归一 linked worktree 的 `commonGitDir`/`mainRoot`（确保 `plan-sync-keys.json` 始终落在主仓共享目录且剥离 worktree 路径前缀）；`:522-560` 当账本为陈旧默认 `local-only`/`none` 且推导为有效远端角色（非显式 `opts.role === 'local-only'`）时，自动按真实远端同步并经 `updateTaskLedger` 自愈写回 `role`/`providerId`（绝不覆盖用户显式设置的 `contributor-fork`/`clone-readonly`），且仅在真实完成远端写入（或确实为纯本地/`generic-git`）时记录 `planSyncKeys`。

3. **支柱三：五远端 `updatePrBody` + `flow submit` 幂等正文刷新 + `pr-template-hydrate.mjs` 修复 + 实证附件展区收口**
   - 五远端扩展方法 `updatePrBody({ repo, number, body })`（不改 17 项 `TASK_BACKEND_METHODS`）：
     - `github-client.mjs`：`gh-cli`（`withUtf8TempFile` + `gh api repos/${repo}/pulls/${num} -X PATCH --input <file>`）、`node-https-token`（`PATCH /repos/${repo}/pulls/${num}`）、`mcp-delegate`（`update_pr_body`）；写前跑 `assertWellFormedMarkdownBody`。
     - `platform-providers.mjs`：GitLab/GitCode 走 `PUT /projects/:id/merge_requests/:iid`（`{ description: normBody }`，兼容自建 GitLab 10.x，GitCode 走 `sanitizePayloadFourByteChars`）；Gitee/Gitea/Forgejo 走 `PATCH /repos/:owner/:repo/pulls/:number`（`{ body: normBody }`）。
     - `task-backend.mjs`：`RemoteApiBackend.updatePrBody` 委托 `this._call('updatePrBody', ..., { ok: false, skipped: true, reason: 'client-unsupported' })`（Bitbucket 等安全降级）；`task-backend-local.mjs` 返回 `{ ok: false, skipped: true, reason }`；`scripts/dev/mock-remote-server.mjs:210-214` 补 `if (body.body !== undefined) pr.body = String(body.body)`。
   - **通用实证附件「改后直显 + 可选改前/改后对比」收口（`kit/skills/lib/empirical-artifacts.mjs`，100% 向下兼容）**：
     - `parseArtifactStageInput(raw)` 严格用 `/^(before|after):(.+)$/i` 提取阶段前缀（默认 `after`，绝不误拆 Windows `C:\...` 盘符路径），前后端/CLI/UI/数据产物共用同一通道；`resolveArtifactRecord`/`normalizeArtifactRecords`/`mergeArtifactRecords` 记录并按 `${stage}:${relPath}` 归并（旧记录缺 `stage` 视为 `'after'`）。
     - `formatArtifactEvidenceLines` 完整保留 5 列元数据表头（保住锚点 `I_MP7` 及 `fixtures-multi-platform.mjs:259,369`、`fixtures-empirical-cycle.mjs:107,167,189`），表内对图片与非图产物（基准/JSON/日志）均清晰标明 `改前`/`改后`（非上传平台如 GitHub/Gitee/Gitea/`local-only` 保持 `仅本地元数据` + 阶段 + 路径/摘要）；对已上传图片末列写精炼状态（不挤进最末窄格），并在元数据表下方渲染独立实证大图展区：同时有 `before`+`after` 已上传图时输出 2 列并排大图对比表（`| 改前实证 | 改后实证 |`）；仅有 `after`（或 `before`）已上传图时整宽直显 `![...](url)`（兼容 `fixtures-multi-platform.mjs:262`）。
   - **`mergeRefreshedPrBody(existingBody, freshBody)` 与 `pr-template-hydrate.mjs` 边界契约**：
     - 复用 `kit/skills/lib/markdown-scan.mjs` 围栏状态机切分顶级 `## ` 章节（绝不误切围栏代码块内 `##`）。
     - 托管节白名单：`变更摘要`、`关联 Issue 与文档`、`改动理由`、`影响面、风险与回滚方式`、`验证证据`、`自查` 及 `<!-- pf-state:... -->`；白名单外自定义 `##` 段落与区块外导语/备注原位完整保留。
     - `## 自查` 人工勾选保护：保留既有已勾 `- [x]`/`- [X]` 条目与人工新增勾选行，绝不重置为 `[ ]`。
     - 纯手写无受管标题 PR 保底策略：当 `existingBody` 非空且既无白名单托管标题又无 `<!-- pf-state:` 标记时，保守返回 `{ body: existingBody, changed: false, skippedReason: 'unmanaged-custom-body' }` 绝不覆盖人工正文；合并后字节一致返回 `changed: false` 跳过远端写调用。
     - 修复 `:431-432` 用 `formatFileSample(list, 6, '项')` 替代 `.slice(0, 6)`；消除 `:422` 与 `:464` 重复「关联文档」；用 `truncateAtSemanticBoundary` 替换 180 字硬切；新增 `resolvePrTemplatePath(repoRoot)` 配合 `platform-registry.mjs` 的 `PR_TEMPLATE_DIRS`（`.github/PULL_REQUEST_TEMPLATE/*.md` 与 `.gitlab/merge_request_templates/*.md`，优先 `default.md` 否则字典序首个 `.md`）。
   - **`isOneWayBoundaryFile(rel, { repoRoot = null } = {})` 边界契约（`workflow-policy.mjs:140`）**：
     - 向后兼容单参调用：无 `repoRoot` 时默认保守拦截（不放行 `.agents/skills/`）；仅当传入有效 `repoRoot` 且 `.agents/skills/.pf-manifest.json` 存在并校验目标路径属于托管派生镜像时，才排除出 `oneWayBoundaryHits`（外部仓自建非托管脚本与 `.husky/*`/锁文件/迁移脚本保持严格 `one-way`，保护 `I1124`）。`evaluateWorktreePolicy` 与 `pr-template-hydrate.mjs` 透传 `{ repoRoot }` 共用该唯一判定源。
   - `flow-lifecycle-hooks.mjs` 新增 `refreshExistingPrBodyForSubmit`（先同步最新实证附件 -> `getPr` -> 水合最新正文含最新改后实证 -> `mergeRefreshedPrBody` -> 变化时 `updatePrBody`，异常/降级/委托均 fail-soft 不阻断 `submit`）；`flow-lifecycle.mjs` 仅在 `if (hasExistingPr)` 处追加 `<= 4` 行委托调用。

4. **支柱四：`doc-audit.mjs` 结构化剥离 YAML Frontmatter 与数学比较防误报**
   - `doc-audit-helpers.mjs` 新增 `collectFrontmatterPlaceholderErrors(fmData, lines, fmEndIdx, errors)`：跳过机器/审计字段集合（`plan_critique`、`critique_anchors`、`critique_rounds`、`critique_override`、`critique_findings`、`owner_changed_reason`、`dropped_reason`、`superseded_by`、`supersedes`），仅校验手写标量字段真实占位；在 `collectPlaceholderErrors` 增加数学比较守卫（跳过 `<=`/`>=` 及数字比较片段如 `<= 788L ... > 18`、`< 10`），仅在正文行运行（已跳过围栏代码与行内代码反引号），同时对真实未填尖括号占位保持严格阻断。
   - `doc-audit.mjs:320-323` 改为调用 `collectFrontmatterPlaceholderErrors`，保持总行数 `<= 785L`。

### 数据与状态变更

- 不改变持久化 Schema 破坏性结构；`evidence.json` 的 `artifacts[]` 项新增可选字段 `stage`（`'before' | 'after'`，缺省视为 `'after'` 100% 向下兼容）；`ledger.role`/`ledger.providerId` 沿用既有字段。

### 异常、回退与安全边界

- 远端不支持 `updatePrBody`（Bitbucket、`generic-git`、`local-only`）、离线或 403/5xx 时，PR 正文刷新安全降级为 `skipped`/`warning` 不阻断 `flow submit`；纯手写无受管标题 PR 零覆盖；不支持附件上传平台保持本地元数据摘要不询问图床；`plan-sync` 真实纯本地（无远端或显式 `hasLocalOnlyMarker`）保持写本地事件日志（守住 `I351`/`I352`）。

### 实现顺序

1. 新建零依赖叶模块 `kit/skills/lib/collab-render.mjs` (new) 与 `scripts/dev/fixtures-collab-sync.mjs` (new) 失败用例（Red-Green）。
2. 落地支柱一（`doc-comments` / `review-comment-render` / `review-sync` / `flow-merge` / `flow-merge-claim` / `task-backend` / `task-backend-local` / `docs` / `doc-templates` + 同步 3 处既有夹具）。
3. 落地支柱二（`master-criteria-sync` / `plan-sync` / `doc-plan-ops`）。
4. 落地支柱三（`empirical-artifacts` / `github-client` / `platform-providers` / `task-backend` / `task-backend-local` / `mock-remote-server` / `platform-registry` / `workflow-policy` / `pr-template-hydrate` / `flow-lifecycle-hooks` / `flow-lifecycle`）。
5. 落地支柱四（`doc-audit-helpers` / `doc-audit`）并补齐 `scripts/dev/injections-data-collab-sync.mjs` (new)。
6. 运行 `node scripts/equip.mjs .`、同步 `docs/TDD.md` / `docs/feature-map.json` / `docs/architecture-map.html`，执行全量门禁与故障注入验证。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 独立零依赖叶模块 `collab-render.mjs`（已选） | 将变更引用、无损条款表、结构化 Critique 与语义截断收口到 `0 import` 叶模块 | 天然保证 `SCC = 0`，避免经 `docs`/`doc-templates`/`doc-comments`/`critique-diff` 成环并控紧迫文件 `<= 800L` | 仅当未来拆分独立渲染子包时迁出 |
| 删 5 列元数据表改为纯图展区（否决） | 移除 `empirical-artifacts.mjs` 的 5 列元数据表 | 会破坏 `I_MP7`、`fixtures-multi-platform` 与非上传平台客观摘要；保留 5 列摘要 + 下方独立大图展区兼顾双赢 | 仅当大版本重构实证契约时统一升版 |
| 扩展 `TASK_BACKEND_METHODS` 加入 `updatePrBody`（否决） | 将 `updatePrBody` 加入强制 17 项接口清单 | 会破坏 `fixtures-local-backend.mjs:42` 契约，扩展方法模式与 `updateIssueBody`/`uploadAttachment` 一致 | 仅当大版本统一升级后端契约时 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 现状 / 目标上限 | 改什么与影响面 |
| --- | --- | --- | --- |
| `kit/skills/lib/collab-render.mjs` (new) | 新增 | `0L / <= 240L` | 单源渲染叶模块（`0 import`，`SCC = 0`） |
| `kit/skills/lib/doc-comments.mjs` | 修改 | `449L / <= 475L` | 复用 `formatChangeRef`（含 `buildIntakeDecisionComments:322-323`）、删 `Fixes #self`、重导出 |
| `kit/skills/lib/review-comment-render.mjs` | 修改 | `163L / <= 205L` | 消除 `:46/:80/:148` `PR #N`，复用 `formatChangeRef` 与 `renderLosslessCriteriaTable` |
| `kit/skills/dev-review/scripts/review-sync.mjs` | 修改 | `515L / <= 530L` | 透传 `prUrl`/`prRefPrefix` 给 `buildReviewComments` |
| `kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs` | 修改 | `731L / <= 740L`、`571L / <= 580L` | 升级关单评论改用 `formatChangeRef`；`claim` 透传 `prUrl` |
| `kit/skills/lib/docs.mjs`、`kit/skills/lib/doc-templates.mjs` | 修改 | `789L / <= 792L`、`650L / <= 655L` | 重导出 `formatChangeRef` |
| `kit/skills/lib/master-criteria-sync.mjs` | 修改 | `260L / <= 265L` | `renderCriteriaProgressTable` 委托 `renderLosslessCriteriaTable`（`mode: 'progress'`） |
| `kit/skills/lib/plan-sync.mjs`、`kit/skills/dev-plan/scripts/doc-plan-ops.mjs` | 修改 | `689L / <= 745L`、`614L / <= 640L` | 去 `Round 0`、结构化 `plan_critique`、三态 `role` 推导、worktree `resolveCommonGitDir` 归一与陈旧 `local-only` 自愈 |
| `kit/skills/lib/empirical-artifacts.mjs` | 修改 | `530L / <= 630L` | `before:`/`after:` 前缀解析、5 列摘要标阶段 + 下方独立大图直显与双列并排对比 |
| `kit/skills/lib/github-client.mjs`、`kit/skills/lib/platform-providers.mjs` | 修改 | `729L / <= 755L`、`699L / <= 725L` | 五远端 `updatePrBody`（GitHub / GitLab / GitCode / Gitee / Gitea / Forgejo） |
| `kit/skills/lib/task-backend.mjs`、`kit/skills/lib/task-backend-local.mjs` | 修改 | `297L / <= 315L`、`715L / <= 730L` | `claimTask` 透传 `prUrl` + 扩展方法 `updatePrBody` 与不支持/`generic-git`/`local-only` 降级 |
| `kit/skills/lib/platform-registry.mjs`、`kit/skills/lib/workflow-policy.mjs` | 修改 | `602L / <= 615L`、`782L / <= 788L` | `PR_TEMPLATE_DIRS` 多模板目录；`isOneWayBoundaryFile(rel, { repoRoot })` 仅凭 `.pf-manifest.json` 排除 `.agents/skills/` 派生镜像 |
| `kit/skills/lib/pr-template-hydrate.mjs` | 修改 | `506L / <= 635L` | `mergeRefreshedPrBody`（`markdown-scan` 围栏感知/自查勾选保留/纯手写保底）、`resolvePrTemplatePath`、`formatFileSample`、去重关联文档、语义截断 |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs` | 修改 | `613L / <= 680L`、`782L / <= 788L` | 新增 `refreshExistingPrBodyForSubmit`（同步最新实证与正文）；`flow-lifecycle.mjs` 仅增 `<= 4` 行委托 |
| `kit/skills/dev-plan/scripts/doc-audit-helpers.mjs`、`kit/skills/dev-plan/scripts/doc-audit.mjs` | 修改 | `157L / <= 235L`、`782L / <= 785L` | 结构化 Frontmatter/Body 占位分流与数学比较防误报 |
| `scripts/dev/mock-remote-server.mjs`、`scripts/dev/fixtures-review-contracts.mjs`、`scripts/dev/fixtures-flow.mjs`、`scripts/dev/fixtures-conv-s1-merge.mjs` | 修改 | `<= 800L` | Mock PR PATCH 更新 body + 同步全部 3 处旧 `PR #N` 夹具断言 |
| `scripts/dev/fixtures-collab-sync.mjs` (new)、`scripts/dev/injections-data-collab-sync.mjs` (new) | 新增 | `<= 680L`、`<= 240L` | 全链路正反双向测试夹具与新增故障注入数据 |

- **对外可见的变化**：Issue/PR/MR 评论消除全部 `PR #N` 与 `Fixes #self`；长验收条款表三端完整无损并以原生折叠呈现；规划同步去 `Round 0` 且结构化展示 `plan_critique`；`--artifact` 支持可选 `before:`/`after:` 前缀，已上传实证图改为独立大图直显或双列并排对比；已有 PR 重跑 `flow submit` 自动幂等刷新托管节与最新改后实证；`doc-audit` 不再误报 Frontmatter 机器字段与正文数学比较。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`，更新 `docs/TDD.md`、`docs/feature-map.json`（及 `docs/architecture-map.html`）。

## 五、冻结的验收标准

- [x] C1: `kit/skills/lib/collab-render.mjs` (new) 导出 `formatChangeRef` 并收口 `doc-comments.mjs`（含 `:322-323`）、`review-comment-render.mjs`（`:46/:80/:148`）、`review-sync.mjs`、`flow-merge.mjs`（`:202`）、`flow-merge-claim.mjs` 与 `task-backend.mjs:74-86`/`task-backend-local.mjs:185-207` 的 `claimTask` `prUrl` 透传；有 `prUrl` 单次输出裸 `prUrl`、无 `prUrl` 输出 `#N`/`!N`，消除 `PR #N`/`PR #null` 与 Issue 自引用 `Fixes #self`；同步 `scripts/dev/fixtures-review-contracts.mjs`、`scripts/dev/fixtures-flow.mjs:217`、`scripts/dev/fixtures-conv-s1-merge.mjs:248`，运行 `node scripts/dev/fixtures.mjs --domain collab-sync`、`--domain review-contracts`、`--domain flow`、`--domain conv-s1-merge` 均退出码 0。
- [x] C2: `kit/skills/lib/collab-render.mjs` (new) 导出 `sanitizeLosslessCell` 与 `renderLosslessCriteriaTable`：`mode: 'progress'` 冻结表头 `| 条款 | 状态 | 说明 |` + `` `C1` ``，`mode: 'review'` 冻结表头 `| 标准 | 状态 | 核对内容与阻塞定位 |` + 无反引号 `| C1 | FAIL |`；零字符硬截断，短清单（`<= 5` 行且 `<= 1200` 字）直接展开，长清单将 `PASS` 折入原生 `<details>`（表前后留空行），`FAIL`/`Must Fix` 永顶置展开；运行 `node scripts/dev/fixtures.mjs --domain collab-sync`、`--domain multi-platform`、`--domain flow` 均退出码 0。
- [x] C3: `plan-sync.mjs` 仅在 `round > 0` 输出 `- 轮次：Round N` 并经 `formatStructuredCritique` 结构化展示 `plan_critique`；`doc-plan-ops.mjs` 与 `plan-sync.mjs` 按三态规则推导 `generic-git`/`contributor-fork`/`maintainer`（复用 `platform.mjs:264` `hasLocalOnlyMarker` 与 `git-fast.mjs:50` `resolveCommonGitDir`），`plan-sync.mjs:471-476` 归一 linked worktree 共享目录并对陈旧 `local-only` 账本自愈写回（保留纯本地/`generic-git` 降级）；运行 `node scripts/dev/fixtures.mjs --domain collab-sync` 与 `--domain trace-sync` 均退出码 0。
- [x] C4: 不改 17 项 `TASK_BACKEND_METHODS`，在 `github-client.mjs`、`platform-providers.mjs`（GitLab/GitCode `PUT` 兼容自建 GitLab 10.x，Gitee/Gitea/Forgejo `PATCH`）、`task-backend.mjs`（Bitbucket 等未知客户端返回 `skipped: true`）、`task-backend-local.mjs`（`generic-git`/`local-only` 返回 `skipped: true`）补齐 `updatePrBody`，并更新 `scripts/dev/mock-remote-server.mjs` 支持 PATCH 更新正文；运行 `node scripts/dev/fixtures.mjs --domain collab-sync`、`--domain multi-platform`、`--domain local-backend` 均退出码 0。
- [x] C5: `pr-template-hydrate.mjs` 用 `markdown-scan.mjs` 实现 `mergeRefreshedPrBody`（白名单托管节刷新、`## 自查` 人工勾选保留、非白名单自定义段保留、纯手写无受管标题 PR 零覆盖保底、无变化跳过写调用），经 `flow-lifecycle-hooks.mjs`（`flow-lifecycle.mjs` 仅增 `<= 4` 行委托）在 `flow submit` 更新已有 PR/MR 时幂等刷新正文与最新改后实证且异常 fail-soft；运行 `node scripts/dev/fixtures.mjs --domain collab-sync` 与 `--domain lifecycle` 均退出码 0。
- [x] C6: `pr-template-hydrate.mjs` 用 `formatFileSample(..., 6, '项')` 替代 `.slice(0, 6)`、消除 `## 改动理由` 重复「关联文档」、用 `truncateAtSemanticBoundary` 替代 180 字硬切并经 `platform-registry.mjs` 兼容 `.gitlab/merge_request_templates/*.md` 与 `.github/PULL_REQUEST_TEMPLATE/*.md`；`workflow-policy.mjs:140` `isOneWayBoundaryFile(rel, { repoRoot })` 无 `repoRoot` 默认保守拦截，仅在 `repoRoot` 下 `.agents/skills/.pf-manifest.json` 证实派生镜像时排除（保留 `.husky/*`/锁文件/迁移脚本检出）；运行 `node scripts/dev/fixtures.mjs --domain collab-sync` 与 `--domain worktree-policy-v2` 均退出码 0。
- [x] C7: `kit/skills/lib/empirical-artifacts.mjs` 支持 `--artifact` 可选阶段前缀 `/^(before|after):(.+)$/i`（默认 `after`，绝不误拆 Windows `C:\...`，前后端/CLI/UI/数据通用）；`formatArtifactEvidenceLines` 保留 5 列元数据表（守住 `I_MP7`）与非上传平台 `仅本地元数据` + 阶段标注，对已上传图片在表下方独立展区直显改后大图或输出 `| 改前实证 | 改后实证 |` 双列并排对比表；运行 `node scripts/dev/fixtures.mjs --domain collab-sync`、`--domain empirical-cycle`、`--domain multi-platform` 均退出码 0。
- [x] C8: `doc-audit-helpers.mjs` 与 `doc-audit.mjs` 结构化拆分 YAML Frontmatter 与 Body 占位扫描，Frontmatter 跳过机器/审计字段仅校手写标量占位，Body 跳过代码块与行内代码并放行数学比较表达（如 `<= 788L ... > 18`），同时对真实未填尖括号占位严格阻断；运行 `node scripts/dev/fixtures.mjs --domain collab-sync` 与 `--domain doc-rules` 均退出码 0。
- [x] C9: 全量受改/新增文件满足 `<= 800L`、`SCC = 0`（`collab-render.mjs` 零内部导入）、零第三方依赖与零 emoji；全部 **99 处**既有受触及故障注入锚点无损，且 `scripts/dev/injections-data-collab-sync.mjs` (new) 覆盖全部新增不变式；同步 `node scripts/equip.mjs .`、`docs/TDD.md`、`docs/feature-map.json` 后，`preflight.mjs`、`fixtures.mjs`、`verify-injections.mjs --jobs 4`、`equip.mjs . --check`、`review.mjs .`、`govern-audit.mjs audit .` 全部退出码 0。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`one-way`（触及 `kit/` 高风险路径、五远端 PR 写入与规划同步核心契约）；回滚做法：合前丢弃或重置特性分支 `feat/pr-issue-single-source-sync`；合后执行 `git revert -m 1 <merge-sha>` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/dev/preflight.mjs` 核验恢复。
- **高风险路径**：`kit/skills/lib/`、`kit/skills/dev-flow/`、`kit/skills/dev-review/`、`kit/skills/dev-plan/`（均属 `AGENTS.md` 高风险 `kit/` 目录），且 `flow-lifecycle.mjs`（782L）、`doc-audit.mjs`（782L）、`workflow-policy.mjs`（782L）、`docs.mjs`（789L）贴近 `800L` 门禁线。
- **故障注入预演（既有 99 处锚点保护 + 新增注入）**：
  - 全部 99 处既有受触及锚点严禁破坏（来自 `scripts/dev/injections-data.mjs`）：`doc-plan-ops.mjs`（9：`I26`/`I139`/`I170`/`I389`/`I452`/`I453`/`I633`/`I704`/`I922`）、`flow-merge.mjs`（8：`I27`/`I135`/`I149`/`I316`/`I359`/`I604`/`I903`/`I911`）、`doc-templates.mjs`（3：`I41`/`I47`/`I71`）、`flow-merge-claim.mjs`（6：`I48`/`I448`/`I605`/`I607`/`I906`/`I951`）、`workflow-policy.mjs`（10：`I55`/`I56`/`I57`/`I171`/`I178`/`I264`/`I971`/`I972`/`I1124`/`I1125`）、`docs.mjs`（3：`I58`/`I141`/`I150`）、`task-backend-local.mjs`（1：`I59`）、`flow-lifecycle-hooks.mjs`（8：`I63`/`I185`/`I213`/`I222`/`I283`/`I905`/`I962`/`I984`）、`doc-audit.mjs`（9：`I81`/`I82`/`I96`/`I129`/`I130`/`I148`/`I703`/`I991`/`I993`）、`flow-lifecycle.mjs`（4：`I115`/`I244`/`I414`/`I908`）、`review-sync.mjs`（4：`I145`/`I191`/`I192`/`I193`）、`github-client.mjs`（2：`I175`/`I220`）、`doc-comments.mjs`（4：`I219`/`I246`/`I413`/`I415`）、`review-comment-render.mjs`（1：`I248`）、`plan-sync.mjs`（8：`I351`/`I352`/`I410`/`I411`/`I910`/`I912`/`I914`/`I_MP4`）、`empirical-artifacts.mjs`（7：`I260`/`I261`/`I262`/`I263`/`I265`/`I_MP6`/`I_MP7`）、`pr-template-hydrate.mjs`（2：`I184`/`I221`）、`platform-registry.mjs`（2：`I372`/`I393`）、`task-backend.mjs`（2：`I373`/`I1108`）、`master-criteria-sync.mjs`（3：`I_MP1`/`I_MP2`/`I_MP3`）、`platform-providers.mjs`（2：`I1106`/`I1107`）、`doc-audit-helpers.mjs`（1：`I709`）。
  - 新增注入文件 `scripts/dev/injections-data-collab-sync.mjs` (new)：覆盖 `formatChangeRef` 退化输出 `PR #N`、无损表格截断反引号、`plan-sync` 误发 `Round 0` 或被陈旧 `local-only` 拦截、`mergeRefreshedPrBody` 覆盖人类手写段或重置 `## 自查` 勾选、`empirical-artifacts` 丢失 `before`/`after` 双列并排对比、以及 `doc-audit` 误扫 Frontmatter `plan_critique`，经 `node scripts/dev/verify-injections.mjs --jobs 4` 实证全量变红拦截。

## 七、上线与兼容策略

- **灰度与开关**：无需运行时开关；`updatePrBody` 按后端能力自动协商，不支持或离线默认降级跳过；`--artifact` 无前缀默认 `after` 100% 向下兼容。
- **数据迁移**：无破坏性 Schema 变更；历史误落 `local-only` 的规划账本在下次 `plan-sync` 读取有效远端时原地自愈写回；既有 `evidence.json` 缺 `stage` 的附件默认按 `after` 渲染。
- **向后兼容**：保留 `TASK_BACKEND_METHODS` 17 项、保留 5 列实证元数据表与 `PR_TEMPLATE_PATHS` 导出、保留 `isOneWayBoundaryFile(rel)` 单参保守默认行为及 `doc-comments`/`docs`/`doc-templates` 既有符号，仅同步 3 处旧 `PR #N` 断言夹具（`fixtures-review-contracts.mjs`、`fixtures-flow.mjs`、`fixtures-conv-s1-merge.mjs`）。

## 澄清与补充记录

- 已确认（2026-11-29，来源 `#1219` / `#1220` / `#1221`）：逐项闭合 Round 1 Critique 全部 6 项 Major（M1 补齐 3 处既有 `PR #N` 夹具与冻结 C2 两态表格格式、M2 补齐 `claimTask` `prUrl` 全链路透传与全部遗漏 `PR #` 位点、M3 修正 `platform.mjs:264`/`git-fast.mjs:50` 归属并冻结三态 `role` 推导及 linked worktree 归一与自愈、M4 补齐全部 99 处受触及锚点、M5 冻结 `mergeRefreshedPrBody` 与 `isOneWayBoundaryFile` 边界契约、M6 完整纳入 `#1219` 通用实证附件阶段语义与大图/双列对比展区）。
- 已补充（2026-11-29，来源 `#1242` / `#1243`）：审查评论单源接入 `formatArtifactEvidenceLines` 实证附件与对比、供应链安全扫描摘要与自由人话补充说明；返工提审支持返工说明与最新实证附件；PR/MR 正文受管刷新纳入 `## 最新审查与实证状态` 并在 `review-sync` 与 `flow submit` 统一经 `canRefreshPrBodyByOwnership` 严格守卫外部/他人 PR 正文零修改与历史评论零修改。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：新增零依赖叶模块 `kit/skills/lib/collab-render.mjs`（`SCC=0`），收口五远端变更引用 `formatChangeRef`（含 `claimTask` 全链路 `prUrl` 透传、消除全部 `PR #N` 与 `Fixes #self`）、两态无损条款表 `renderLosslessCriteriaTable`、结构化 `formatStructuredCritique` 与语义截断 `truncateAtSemanticBoundary`；修复 `plan-sync.mjs` 与 `doc-plan-ops.mjs` 的 `Round 0`、三态 `role` 推导、worktree 共享目录归一与陈旧 `local-only` 自愈；补齐五远端 `updatePrBody`（保留 17 项 `TASK_BACKEND_METHODS` / 10 项 `CAPABILITY_KEYS`）、`mergeRefreshedPrBody`、`## 最新审查与实证状态` 受管刷新与 `canRefreshPrBodyByOwnership` 外部/他人 PR 正文只读守卫；扩展 `empirical-artifacts.mjs` `before:`/`after:` 阶段语义与大图/双列并排对比并单源接入审查评论与返工提交；`workflow-policy.mjs` `isOneWayBoundaryFile` 凭 `.pf-manifest.json` 排除托管派生镜像；`doc-audit-helpers.mjs` 结构化拆分 Frontmatter 机器字段与数学比较防误报。
- **与草案的差异**：按 `#1242` / `#1243` 追加了审查评论实证/安全扫描/人话补充、返工实证提审、`## 最新审查与实证状态` 托管节刷新与外部/他人 PR 正文只读归属守卫；`workflow-policy.mjs` 按真实符号 `determineWorkflowPolicy` 透传 `{ repoRoot }`，并顺手收口 `flow-start-helpers.mjs:495` 与 `intake-triage.mjs:721`。
- **关联同步文件**：`.agents/skills/`（`node scripts/equip.mjs .`）、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`、`scripts/dev/fixtures-collab-sync.mjs`、`scripts/dev/injections-data-collab-sync.mjs`。
