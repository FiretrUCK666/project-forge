---
kind: spec
title: 协作文案人话化、自由工程表达与 GitHub 原生工单卡片
status: implemented
tier: L3
created: 2026-11-30
updated: 2026-11-30
issue: 287
pr: null
branch: feat/human-readable-collab-prose-and-github-unfurl
owner: plan-slice-e9
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=crit-slice-e9-r3, round=3, sha=371c5fcd2071, summary=Round 3 增量核验通过：仅对 SPEC L96/L255 与 Todo L47 的合成路径示例字面量脱敏及 L89/L113/L115 嵌套反引号清理以满足 E3 卫生门禁（整篇 SPEC/Todo 均通过 assertWellFormedMarkdownBody 与 doc-plan audit 0 错 0 警），C1-C7 语义与设计契约零漂移。)"
related_prd: null
related_todo: ../todo/261130-issue287-human-readable-collab-prose-and-github-unfurl-todo.md
high_risk_paths: [kit/]
---

# 协作文案人话化、自由工程表达与 GitHub 原生工单卡片 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块契约与协作渲染架构演进；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / Issue / PR | `feat/human-readable-collab-prose-and-github-unfurl` / #287 / 未关联 |
| 负责人 / 内审状态 | plan-slice-e9 / `passed` |
| 规划态 | `autonomous`（本仓内部架构演进，无不可逆单向门或 TDD 冲突，按最优架构直接定案） |
| 关联 PRD / Todo | 无 / `docs/archive/todo/261130-issue287-human-readable-collab-prose-and-github-unfurl-todo.md` |

- **变更一句话**：将协作正文与评论中的机器状态与人类工程表达彻底解耦，引入对称的 `--note-file` 自由表达通道与通用写作指引、清除机械遥测拼接与 180 字粗暴截断，并在平台注册表以单源 `unfurlsBareIssueUrl` 能力驱动 GitHub 原生工单动态状态卡片（同时修复 `pr-selfcheck.mjs` 路径脱敏顺序瑕疵）。

## 系统变更全景

```mermaid
flowchart LR
  Author["作者人话输入"] --> Cli["统一读取原语"]
  Cli --> Render["双层解耦渲染"]
  Reg["平台能力表"] -- "裸URL展开" --> Ref["工单引用单源"]
  Reg -- "富链接降级" --> Ref
  Ref --> Render
  Render -- "结构校验" --> Gate["单出口四门禁"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/platform-registry.mjs` | 改造 | 在 5 方言与 `GENERIC_GIT_PROVIDER` 顶层声明 `unfurlsBareIssueUrl` 布尔能力（仅 `github` 为 `true`），严守 10 键 `CAPABILITY_KEYS` 与多平台隔离边界 |
| `kit/skills/lib/pr-selfcheck.mjs` | 改造 | `formatRichIssueRef` 按 `unfurlsBareIssueUrl` 单源切换裸 URL 卡片或富链接；`sanitizeRichIssueTitle` 调整字面量换行折叠至宿主机路径脱敏之后 |
| `kit/skills/lib/github-parse.mjs` | 改造 | `parseBodyRelations` 同步识别 `Fixes/Part of/refs https://.../issues/N` 裸 URL 与 `#N` 两种形态并继续隔离展示标题内 `#M` |
| `kit/skills/lib/cli.mjs` | 改造 | 提供单源 `resolveTextOrFileOption` 读取 `--note`/`--note-file` 自由文本（互斥退出码 `2`、UTF-8 控字校验、静态可读键适配 `cli-parity.mjs`） |
| `kit/skills/lib/exit-codes.mjs` | 改造 | 在 `USAGE_CODES` 登记 `BLOCKED_CONFLICTING_TEXT_FLAGS`，满足 `exit-code-parity.mjs` 一致性门禁 |
| `kit/skills/lib/collab-render.mjs` | 改造 | 在 0-import 叶模块新增单源 `renderNarrativeField(label, heading, text, headingPrefix)`，供评论与 PR 最新状态节共享 |
| `kit/skills/lib/pr-template-hydrate.mjs` | 改造 | 接通 `authorNote` 与围栏感知 `pf:author-prose`（非空才写、降级 `#`/`## ` 并剥离内嵌标记）；删除遥测头/180 字截断/套话并补简洁标题兜底；`buildLatestReviewStatusSection` 复用 `renderNarrativeField`；`dedupRawBodyIssueRefs` 兼容裸 URL |
| `kit/skills/lib/collab-sync.mjs` | 改造 | `refreshPrSurface` 返工与同轮头更新（已有 `pf:author-prose` 时）默认继承首提人话，仅尚无时由新 `authorNote` 补填 |
| `kit/skills/lib/issue-template-hydrate.mjs` | 改造 | 移除人类正文首行 `Case N \| source=... \| task=...` 机械键值串，让 Issue 正文直入问题现象与代码定位 |
| `kit/skills/lib/issue-quality.mjs` | 改造 | `extractPlanDocContext` 无损提取 SPEC 背景/要改什么、方案概述与非目标，供自动建单产出可读正文 |
| `kit/skills/dev-flow/scripts/flow-issue-core.mjs` | 改造 | 自动建单消费无损背景与方案概述，消除 `范围与边界以关联设计文档为准` 套话并维持 5 项质量底线 |
| `kit/skills/lib/doc-comments.mjs` | 改造 | 复用 `collab-render.mjs` `renderNarrativeField` 实现首提/返工/头更新/合并/升级关单评论单行紧凑与多行小节双形态渲染 |
| `kit/skills/lib/review-comment-render.mjs` | 改造 | Must Fix 明细支持可选 `repro`（复现与漏测原因）与 `impact`（影响），多行 `reviewNotes` 完整无损呈现 |
| `kit/skills/dev-review/scripts/review-locks.mjs` | 改造 | `normalizeMustFixObj` 保留可选 `repro` 与 `impact` 结构化字段 |
| `kit/skills/dev-review/scripts/review-ledger.mjs` | 改造 | `handleRecord` 写账本前（Pre-Mutation）通过 `resolveTextOrFileOption` 校验并读取 `--note`/`--note-file` 传给 `review-sync.mjs` |
| `kit/skills/dev-review/scripts/review-pack.mjs` | 改造 | `record` 注册并声明 `--note-file`；顶层 `catch` 尊重 `err.code`/`err.exitCode` 经 `emitBlockedOutput` 返回退出码 `2` |
| `kit/skills/dev-review/scripts/review-sync.mjs` | 改造 | 消费 `handleRecord` 预校验透传的 `reviewNotes` 并优化免故障注入场景的默认自然表述 |
| `kit/skills/dev-flow/scripts/flow.mjs` | 改造 | 注册与声明 `--note-file`，`rework` 同步禁用 `--note-file`（维持防伪造守卫）；顶层 `catch` 尊重 `err.code`/`err.exitCode` 经 `emitBlockedOutput` 返回退出码 `2` |
| `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` | 改造 | `handleSubmit` 写前通过 `resolveTextOrFileOption` 统一读取自由工程说明并透传至 PR 与评论，保护 `I414`/`I_E3_5` 锚点 |
| `kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs` | 改造 | `handleFinalize` 在 `ensureSpecImplNoteReady` 与归档写盘前通过 `resolveTextOrFileOption` 接通 `--note-file` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 改造 | `refreshExistingPrBodyForSubmit` 透传 `authorNote` 与 `isRework` 边界至 `refreshPrSurface` |
| `kit/skills/dev-flow/scripts/flow-merge.mjs` | 改造 | `handleMerge` 在不可逆 `backend.mergePr()` 前（Pre-Mutation）通过 `resolveTextOrFileOption` 校验并读取 `--note`/`--note-file` |
| `kit/skills/dev-plan/SKILL.md` | 改造 | 补充紧凑通用的 Issue 与规划工程人话写作准则（保持 `<= 14 KB`） |
| `kit/skills/dev-flow/SKILL.md` | 改造 | 补充紧凑通用的 PR 首提/返工/合并写作准则并标注 `[--note-file <path>]`（保持 `<= 14 KB`） |
| `kit/skills/dev-review/SKILL.md` | 改造 | 补充紧凑通用的审查通过/打回与故障注入人话写作准则并标注 `[--note-file <path>]`（保持 `<= 14 KB`） |
| `docs/TDD.md` | 改造 | 同步双层解耦渲染、`unfurlsBareIssueUrl` 能力声明与 `--note-file` 通道说明 |
| `scripts/dev/fixtures-collab-prose-unfurl.mjs (new)` | 新增 | 覆盖本切片 `C1..C6` 全量正反双向行为断言 |
| `scripts/dev/injections-data-collab-prose-unfurl.mjs (new)` | 新增 | 覆盖核心单源能力、路径脱敏顺序、防伪造守卫、去截断与多行打回渲染的故障注入用例 |
| `scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs` | 改造 | 将 GitHub 场景断言对齐裸 URL 卡片形态，保留非 unfurl 远端富链接与本地离线降级断言 |
| `scripts/dev/fixtures-conv-s1.mjs` | 改造 | 将 GitHub `origin` 的 `planBootstrap` PR 断言对齐 `Part of https://github.com/.../issues/169` |
| `scripts/dev/fixtures-conv-s1-merge.mjs` | 改造 | 将 GitHub `origin` 的 PR 去重断言对齐裸 Issue URL 形态 |
| `scripts/dev/injections-data-collab-sync.mjs` | 改造 | 同步 `I_CS12`（`doc-comments.mjs` 返工说明走 `renderNarrativeField`）与 `I_CS14`（`flow.mjs` 同步守卫 `rework` 禁 `--note-file`）注入锚点 |

## 一、背景与边界声明

### 真实业务痛点

1. **协作正文与评论像机械遥测日志**：
   - `kit/skills/lib/pr-template-hydrate.mjs` 在 `## 变更摘要` 顶部硬拼 `- **标题**（任务 slug，实施人：...，涉及 N 个文件）`，在 `extractMeaningfulBullets` 中对提取要点做 180 字符 `truncateAtSemanticBoundary` 粗暴斩断（留下大量 `...` 残句），在 `## 改动理由` 中重复粘贴同一批残句或输出「完成任务 taskId 并对齐工程契约与文档」兜底套话，且首提 `flow.mjs submit` 未将 `--note` 透传进 PR 正文，作者无法自然交代问题定位、根因、机制改动与边界；
   - `kit/skills/lib/issue-template-hydrate.mjs` 与 `kit/skills/dev-flow/scripts/flow-issue-core.mjs` 在自动建单正文首行输出 `Case N | task=...`，且仅抠单句摘要配 `范围与边界以关联设计文档为准` 套话，省略 SPEC 方案概述；
   - `kit/skills/lib/doc-comments.mjs` 将所有 `--note` / `reworkSummary` / `mergeNotes` 压进单行 `- **说明**：...` 列表项，多行工程解释与代码定位阅读困难；`kit/skills/lib/review-comment-render.mjs` 审核打回时缺少结构化复现/漏测原因与影响面明细槽位，缺乏引导 AI 写清晰评语的通用准则；
   - 在 Windows PowerShell 中，多行或含反引号的 `--note` 内联参数易触发转义损坏，缺少对称的 `--note-file` UTF-8 通道。
2. **GitHub 工单引用未触发原生动态状态卡片**：
   - `kit/skills/lib/pr-selfcheck.mjs` 对 GitHub 输出 `Fixes #N — [标题](https://github.com/owner/repo/issues/N)`，Markdown 链接语法会抑制 GitHub 原生工单卡片展开；实际在 GitHub 写入裸 URL（关单行 `Fixes https://github.com/owner/repo/issues/N`、评论 `https://github.com/owner/repo/issues/N`）可同时建立 Development 自动关单绑定并动态渲染开/关状态卡片。
3. **脏标题清洗存在顺序瑕疵**：
   - `kit/skills/lib/pr-selfcheck.mjs` 的 `sanitizeRichIssueTitle` 先执行 `.replace(/\\r\\n|\\r|\\n/g, ' ')` 再执行宿主机路径脱敏，导致 Windows 盘符路径中以 `\r`/`\n` 开头的目录段（例如盘符根下 `\new\readme.txt`）先被拆碎而逃逸路径脱敏。

### 边界与 Deletion Test 清单

- **要改什么**：上述模块表中的平台能力字段、工单引用渲染与解析、统一文本/文件参数读取原语、PR/Issue/评论的双层解耦渲染、三份内置 `SKILL.md` 通用写作指引、同步 `.agents/skills/` 镜像、`docs/TDD.md` 与双向夹具/注入验证集。
- **不改什么**：
  - 不改变 `CAPABILITY_KEYS`（保持 10 键）与 `TASK_BACKEND_METHODS`（保持 17 项）；
  - 不削弱 `BLOCKED_GENERATED_BODY_HAS_SINGLE_PRODUCER`（`submit`/`rework` 仍硬拒 `--body`/`--body-file`/`--comment`，严禁外部篡改机器实证节）；
  - 不破坏 `assertWellFormedMarkdownBody`（E3 四不变量）、`projectCriteriaLifecycleState`（E5 七态唯一投影）、`probeRepoSelfCheckCapabilities` / `projectDynamicSelfCheckSection` / `mergeSelfCheckSection`（E8 动态自查）；
  - 不改变 `collab-render.mjs` 的 `truncateAtSemanticBoundary` 导出签名（供 `pr-selfcheck.mjs` 单行标题与紧凑自查附注复用）。
- **本期不做**：
  - 不新增 `--must-fix-file`、`--summary-file`、`--pr-why` 等碎片化 CLI 参数，避免参数膨胀与 `cli-parity.mjs` 负担；
  - 不修改历史已发送的远端评论，不重写 `docs/archive/` 归档文件；
  - 不在 `kit/skills/` 中引入任何语言/框架/特定仓库专有词汇或第三方依赖；
  - 不改造 `plan-sync.mjs` 的 4 态标签机与幂等同步键机制。
- **显式 Deletion Test 清单（删减与合并，拒绝叠平行抽象）**：
  1. **不新增平行工单格式化函数**：不另建 `formatIssueReference` / `formatClosingIssueLine`，直接复用并扩展唯一单源 `formatRichIssueRef` / `formatRichIssueRefList`；
  2. **删除 PR 正文机械遥测拼接头**：移除 `pr-template-hydrate.mjs` 中以任务 slug、实施人与变更文件数硬拼的遥测首行；
  3. **删除 PR 要点 180 字强截断**：移除 `pr-template-hydrate.mjs` `extractMeaningfulBullets` 对 `truncateAtSemanticBoundary(cleaned, 180)` 的调用（该文件停止导入 `truncateAtSemanticBoundary`）；
  4. **删除 PR 机械兜底套话**：移除 `pr-template-hydrate.mjs` 中「完成任务 taskId 并对齐工程契约与文档」机械兜底套话；
  5. **删除 Issue 首行遥测键值串与建单套话**：移除 `issue-template-hydrate.mjs` 顶部 `Case N | source=... | task=...` 拼接行（纯机器元数据不占人类正文首行）以及 `flow-issue-core.mjs` 中的 `范围与边界以关联设计文档为准` 套话；
  6. **合并分散的 note/file 读取与双形态叙事渲染样板**：`flow-lifecycle.mjs`（3 处重复 `opts.note ?? opts.comment`）、`flow-lifecycle-finalize.mjs`、`flow-merge.mjs`、`review-ledger.mjs` 统一复用 `cli.mjs` 单源 `resolveTextOrFileOption`（使 `flow-lifecycle.mjs` 行数净减，安全低于 800 行红线）；`doc-comments.mjs` 与 `pr-template-hydrate.mjs`（`buildLatestReviewStatusSection`）统一复用 0-import 叶模块 `collab-render.mjs` 单源 `renderNarrativeField`。
- **复用既有模块**：复用 `kit/skills/lib/platform-registry.mjs`（`getHostingProvider`、`buildIssueWebUrl`）、`kit/skills/lib/pr-selfcheck.mjs`（`formatRichIssueRef`、`formatRichIssueRefList`、`sanitizeRichIssueTitle`）、`kit/skills/lib/collab-render.mjs`（`projectCriteriaLifecycleState`、`renderCriteriaProgressChecklist`、`formatChangeRef`、`formatLinkedChangeLine`）、`kit/skills/lib/markdown-scan.mjs`（`assertWellFormedMarkdownBody`、`normalizeEscapedNewlinesSafe`、`scanLines`、`splitSections`）、`kit/skills/lib/cli.mjs`（`assertNoAsciiControlChars`）。
- **架构基线关系**：严格遵循 `docs/TDD.md` 四层单向依赖（`L1 cli/markdown-scan -> L2 platform-registry/pr-selfcheck/pr-template-hydrate/issue-template-hydrate/doc-comments -> L3 collab-sync/issue-quality/review-comment-render -> L4 flow/review-pack`），`SCC = 0`，满足 `arch-rules` 隔离、`MULTI_FORGE_CORE_RE` 平台锁定、`kit/skills/*/SKILL.md <= 14 KB` 及全部 `.mjs <= 800` 行红线。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **平台方言单源能力字段（`kit/skills/lib/platform-registry.mjs`）**：
   - 在 `GITHUB_PROVIDER` 声明 `unfurlsBareIssueUrl: true`；
   - 在 `GITLAB_PROVIDER`、`GITCODE_PROVIDER`、`GITEE_PROVIDER`、`GITEA_PROVIDER`、`GENERIC_GIT_PROVIDER` 声明 `unfurlsBareIssueUrl: false`；
   - `registerHostingProvider(provider)` 统一归一化 `unfurlsBareIssueUrl: Boolean(provider.unfurlsBareIssueUrl)`。
2. **工单引用单源渲染与解析（`kit/skills/lib/pr-selfcheck.mjs` & `kit/skills/lib/github-parse.mjs`）**：
   - `formatRichIssueRef` 读取 `provider?.unfurlsBareIssueUrl === true`：
     - `unfurlsBareIssueUrl === true && webUrl`：有 `cleanKw` 返回 `${cleanKw} ${webUrl}`（如 `Fixes https://github.com/owner/repo/issues/284`、`Part of https://github.com/owner/repo/issues/10`），无 `cleanKw` 返回 `${webUrl}`；
     - `unfurlsBareIssueUrl === true && !webUrl`：按 `safeTitle ? ${prefix}（${safeTitle}） : prefix` 优雅降级；
     - `unfurlsBareIssueUrl !== true`：保持四态降级（`${prefix} — [${safeTitle}](${webUrl})` > `${prefix} — ${webUrl}` > `${prefix}（${safeTitle}）` > `${prefix}`）。
   - `parseBodyRelations`（`github-parse.mjs`）在隔离展示标题段后的 `refSeg` 中用单一组合正则同时提取裸 Issue URL（`https?:\/\/[^/\s]+\/[^\s]+\/(?:-\/)?issues\/(\d+)(?:[/?#][^\s]*)?`）与 `#(\d+)`，防止带 `#anchor` 的 URL 重复提取；
   - `dedupRawBodyIssueRefs`（`pr-template-hydrate.mjs`）同步匹配 `Fixes/Closes/Resolves/Part of` 后跟裸 Issue URL 或 `#N` 的行进行去重。
3. **脏标题脱敏顺序修正（`kit/skills/lib/pr-selfcheck.mjs`）**：
   - `sanitizeRichIssueTitle` 先执行控制字符与 HTML/Markdown 破坏符清理、宿主机绝对路径检测与脱敏（`containsHomedirLeak` / `stripHomedirLeaks` / `WIN_ABS_PATH_INLINE_RE` / `POSIX_HOME_TMP_INLINE_RE`），**完成路径脱敏后再执行** `.replace(/\\r\\n|\\r|\\n/g, ' ')` 折叠残余字面量换行转义。
4. **统一文本/文件输入原语、退出码登记与全入口写前校验（`kit/skills/lib/cli.mjs`、`exit-codes.mjs`、`flow.mjs`、`flow-lifecycle*.mjs`、`flow-merge.mjs`、`review-pack.mjs`、`review-ledger.mjs`、`review-sync.mjs`）**：
   - 在 `kit/skills/lib/exit-codes.mjs` 的 `USAGE_CODES` 中登记 `'BLOCKED_CONFLICTING_TEXT_FLAGS'`，满足 `scripts/dev/exit-code-parity.mjs` 一致性门禁；
   - 在 `kit/skills/lib/cli.mjs` 新增单源 `resolveTextOrFileOption(baseRoot, opts, { textKey = 'note', fileKey = 'note-file', fallbackKeys = [], label = '--note' } = {})`：
     - **静态读取点兼容**：对默认键采用 `textKey === 'note' ? opts?.note : opts?.[textKey]` 与 `fileKey === 'note-file' ? opts?.['note-file'] : opts?.[fileKey]` 的静态可识别读取形态，确保 `scripts/dev/cli-parity.mjs`（`collectReadFlags`）为 `flow.mjs` 与 `review-pack.mjs` 均正确识别 `note`/`note-file` 读取点，零死参数误报；
     - 若文本与文件参数同时为非空值，抛出带 `code: 'BLOCKED_CONFLICTING_TEXT_FLAGS'` 与 `exitCode: EXIT.USAGE`（`2`）的结构化错误（拒绝静默忽略任一方）；
     - 若传入文件参数，按绝对路径或相对 `baseRoot` 读取 UTF-8 文件（缺失抛 `code: 'FILE_NOT_FOUND'`、不可读抛 `code: 'FILE_UNREADABLE'`，`exitCode: EXIT.ACTION`），统一 `\r\n -> \n`；
     - 否则依次取文本及 `fallbackKeys`，统一执行 `assertNoAsciiControlChars` 并返回裁剪后的字符串。
   - **顶层 `catch` 透传退出码 `2`**：`flow.mjs` 与 `review-pack.mjs` 顶层 `catch (err)` 检查 `err?.code` 与 `err?.exitCode ?? exitCodeForCode(err.code)`，命中结构化阻断码时走 `emitBlockedOutput` 输出合规 `--json`/文本负载并返回精确退出码（严禁将退出码 `2` 吞成 `1`）；
   - **全入口写前校验（Pre-Mutation）**：
     - `flow.mjs` 在 `valueFlags` 注册 `note-file`，并在 `printHelp()` 的 `finalize`、`submit`、`merge` 行声明 `[--note <text> | --note-file <path>]`；`GENERATED_BODY_SUBCOMMANDS` 守卫在 `sub !== 'submit'`（即 `rework`）时同步拦截 `opts['note-file'] !== undefined`（`submit` 仅放行 `--note`/`--note-file`，仍硬拦 `--body`/`--body-file`/`--comment`）；
     - `flow-lifecycle.mjs`（`handleSubmit`）在任何 git push / 建 PR / 写账本之前调用 `resolveTextOrFileOption`（合并原 3 处重复读取，保护 `I414`/`I_E3_5` 锚点）；
     - `flow-lifecycle-finalize.mjs`（`handleFinalize`）在 `ensureSpecImplNoteReady` 与文档归档之前调用 `resolveTextOrFileOption`，使 `finalize --note-file` 生效且写前失败不留半状态；
     - `flow-merge.mjs`（`handleMerge`）在不可逆远端 `backend.mergePr()` 之前调用 `resolveTextOrFileOption` 预校验并透传 `mergeNotes`；
     - `review-pack.mjs` 在 `valueFlags` 注册 `note-file`，并在 `printHelp()` 的 `record` 选项行声明 `[--note <text> | --note-file <path>]`；`review-ledger.mjs`（`handleRecord`）在 `updateTaskLedger` 写账本之前调用 `resolveTextOrFileOption`（`fallbackKeys: ['comment']`）完成预校验，并将预解析的 `reviewNotes` 透传给 `review-sync.mjs` `syncReviewToRemote`（杜绝无关联 PR/Issue 跳过校验或 `try/catch` 吞错返回 `0`）。
5. **PR/MR 正文双层解耦、围栏安全锚定与返工/更新保人话（`collab-render.mjs`、`pr-template-hydrate.mjs` & `collab-sync.mjs`）**：
   - 在 0-import 叶模块 `kit/skills/lib/collab-render.mjs` 新增单源 `renderNarrativeField(label, heading, text, headingPrefix = '####')`：单行文本（不含 `\n`）返回 `['- **${label}**：${text}']`（100% 兼容既有单行测试与紧凑展示）；多行文本（含 `\n`）返回 `['', '${headingPrefix} ${heading}', '', text]`，保留完整 Markdown 段落、列表与代码块；
   - `pr-template-hydrate.mjs` 导出常量 `AUTHOR_PROSE_START = '<!-- pf:author-prose:start -->'`、`AUTHOR_PROSE_END = '<!-- pf:author-prose:end -->'` 与围栏感知纯函数 `extractAuthorProseBlock(md)`（基于 `scanLines` 跳过代码围栏提取最外层成对注释块）；
   - `hydratePrTemplateBody` 接收可选 `authorNote = ''`：
     - **仅当 `authorNote` 清洗后非空时**才写入 `AUTHOR_PROSE_START` / `AUTHOR_PROSE_END`（空 `authorNote` 零注释写入，守住 `scripts/dev/fixtures-locate-intake.mjs` 无非 `pf-state` HTML 注释断言）；写入前走 `scanLines` 围栏感知清洗：在围栏外剥离任何内嵌 `pf:author-prose` 注释标签，并将围栏外 `# ` / `## ` 标题降级为 `### `（杜绝 `splitSections` 撕裂 `## 变更摘要` 导致返工重复与标记损坏）；
     - 当 `authorNote` 为空，优先从 SPEC/Todo 无损提取完整要点（不做 180 字截断、不加机械遥测前缀行，保持 `headlessFallback` 判定变量完整以保 `I221` 锚点）；当 `authorNote` 与规划文档要点均为空时，回退输出简洁可读标题行 `- ${readableTitle}`（绝不留空 `## 变更摘要`）；`## 改动理由` 优先从 SPEC 痛点/背景/设计动机节无损提取，无文档时简洁陈述关联变更范围（不再输出机械套话）；
     - `实施人` 与变更文件数收敛至 `## 影响面、风险与回滚方式` 紧凑元信息行（保留 `实施人：...` 归属语义，不污染 `## 变更摘要` 首行）；
     - `buildLatestReviewStatusSection` 复用 `collab-render.mjs` 的 `renderNarrativeField(..., '###')` 渲染 `审查结论` 与 `返工说明`，确保多行评语与返工说明在 PR 正文中以 `###` 子节结构化呈现而不破坏 `##` 节边界；
   - `refreshPrSurface`（`collab-sync.mjs`）在 `fullPrHydrate: true` 时：
     - 先提取 `existingProse = extractAuthorProseBlock(existingBody)`；
     - 返工（`isRework === true`）或同轮头更新（`hasExistingPr && !isRework` 且已有 `existingProse`）时，默认继承 `existingProse` 传入 `hydratePrTemplateBody`，防止简短更新 `--note` 洗掉首提长文；仅在同轮头更新尚无 `existingProse` 且本次传入 `authorNote` 时补填 `pf:author-prose`；
   - `flow-lifecycle.mjs` 首提（`!hasExistingPr`）将 `submitNote` 传入 `hydratePrTemplateBody(..., { authorNote: submitNote })` 及首提 Issue 评论；返工（`hasExistingPr && isRework`）将 `submitNote` 作为 `reworkSummary` 传入返工评论与 `## 最新审查与实证状态`；同轮头更新（`hasExistingPr && !isRework`）将 `submitNote` 传入头更新评论与 `refreshExistingPrBodyForSubmit`（已有 `pf:author-prose` 时默认保留首提正文，仅尚无时补填）。
6. **Issue 自动建单人话化（`issue-quality.mjs`、`issue-template-hydrate.mjs`、`flow-issue-core.mjs`）**：
   - `extractPlanDocContext`（`issue-quality.mjs`）增加 `background`（从 SPEC `背景与边界声明`/`真实业务痛点`/`要改什么` 提取的完整要点，上限 4 条无截断）与 `expected`（从 SPEC `设计方案与契约变更`/`变更一句话` 提取的方案概述）；
   - `flow-issue-core.mjs` 自动建单使用 `background || summary` 填背景现象、`expected` 填期望与方案，影响面行用自然工程表述载明影响模块、风险级别与边界说明（满足 `validateIssueBodyQuality` 的 `context`/`impact`/`evidence`/`criteria`/`outOfScope` 5 项底线，无套话）；
   - `issue-template-hydrate.mjs` 移除人类正文首行的 `metaParts.join(' | ')`（`Case N | source=... | task=...`），在存在 `severity` 且 `impact` 未显式写明严重度时由影响面段落承载严重度信息。
7. **全阶段评论双形态人话渲染与审核打回结构化深化（`doc-comments.mjs`、`review-locks.mjs`、`review-comment-render.mjs`、`review-sync.mjs`）**：
   - `doc-comments.mjs` 直接复用 `collab-render.mjs` 的 `renderNarrativeField(label, heading, text, '####')` 渲染首提说明、返工说明、头更新说明与合并说明（单行紧凑列表项、多行 `####` 独立小节）；
   - `review-locks.mjs` `normalizeMustFixObj` 保留可选 `repro` 与 `impact` 字符串字段；
   - `review-comment-render.mjs` 在 `#### Must Fix（阻塞合入）` 逐项明细下按序输出 `问题与实证`、`复现与漏测原因`（有 `m.repro` 时）、`根因`（有 `m.rootCause` 时）、`影响`（有 `m.impact` 时）、`建议修法`（有 `m.fixHint` 时），并在 `#### 审查补充说明` 无损呈现经 `sanitizeFreeformNote` 脱敏内部命令后的多行 `reviewNotes`；
   - `review-sync.mjs` 消费 `handleRecord` 预校验传入的 `reviewNotes`（保持兼容测试直调 `syncReviewToRemote` 时的安全兜底），`resolveFaultInjectionSummary` 对未传 `--fault-injection` 且无 `faultRecord` 的场景输出更自然的场景说明（`本次变更不触及高风险/单向门边界，免故障注入`），显式传入的自然语言故障注入叙述原样保留。
8. **三技能通用写作指引（`kit/skills/dev-{plan,flow,review}/SKILL.md`）**：
   - 保持每份新增字节 `<= 800 B`（确保三份总字节均 `<= 14 KB`，零预算告警），全部措辞语言无关、栈无关、仓库无关：
     - `kit/skills/dev-plan/SKILL.md`：规划与建单用自然工程人话交代现象、代码定位（`file:line`/符号）、根因、方案与不做边界，多行正文走 `--body-file`；
     - `kit/skills/dev-flow/SKILL.md`：PR 首提与合并用 `--note-file`（或短句 `--note`）交代痛点/定位/根因/改动机制与取舍、验证覆盖与边界；返工逐条说明修了什么与复验结果；标准命令流同步 `--note-file`；
     - `kit/skills/dev-review/SKILL.md`：审查 `record` 用 `--note-file`（或 `--note`）+ 结构化 `--must-fix`（`file`/`line`/`summary`/`repro`/`rootCause`/`impact`/`fixHint`）与 `--fault-injection`（写清「破坏点 -> 变红用例 -> 还原变绿」）；打回时讲清错在哪、怎么复现/旧测试为何漏掉、影响谁、如何修；通过时简明交代核验的关键路径与边界；标准命令流同步 `--note-file`。

### 数据与状态变更

本次不涉及持久化 Schema 或账本结构变更（`ledger`、`evidence.json`、`.pf-manifest.json` 字段契约保持向后兼容；PR 作者人话通过正文内不可见 HTML 注释 `<!-- pf:author-prose:start/end -->` 原位锚定，零账本膨胀）。

### 异常、回退与安全边界

- **互斥与缺失参数写前 Fail-Closed**：`--note` 与 `--note-file` 同时传入经 `exit-codes.mjs`（`USAGE_CODES`）与顶层 `catch` 透传返回退出码 `2`（`BLOCKED_CONFLICTING_TEXT_FLAGS`）；`--note-file` 缺失/不可读返回结构化阻断错，且**全部 4 个入口（`submit`/`finalize`/`merge`/`record`）必须在任何账本写入、文档归档或不可逆远端合并之前完成校验**。
- **防伪造、围栏结构安全与四不变量单出口**：`flow.mjs submit` / `rework` 继续硬拦 `--body`/`--body-file`/`--comment`（`rework` 同步拦截 `--note-file`，`BLOCKED_GENERATED_BODY_HAS_SINGLE_PRODUCER`）；`pf:author-prose` 写前通过 `scanLines` 围栏外剥离内嵌标记并降级 `#`/`## ` 标题为 `### `，且空 `authorNote` 零注释写入；所有注入自由文本经 `assertNoAsciiControlChars`、`normalizeEscapedNewlinesSafe` 及单出口 `assertWellFormedMarkdownBody` 四不变量硬拦。
- **外部 PR 与手工 PR 保护**：`canRefreshPrBodyByOwnership` 与 `mergeRefreshedPrBody` 纯手写零覆盖守卫不变，严禁修改他人/外部 PR 正文。
- **跨平台隔离与退化**：非 GitHub 平台（`unfurlsBareIssueUrl: false`）与离线/本地模式保持原富链接/标题降级格式；`platform-registry.mjs` 之外严禁出现任何非 GitHub 平台品牌字面量。

### 实现顺序

1. **L1/L2 基础能力与单源修复**：依次改造 `exit-codes.mjs`、`platform-registry.mjs`、`pr-selfcheck.mjs`（含 E8 L97 修复）、`github-parse.mjs`（保 `I1284` 锚点）、`cli.mjs`（静态可读 `resolveTextOrFileOption`）与 `collab-render.mjs`（0-import `renderNarrativeField`）。
2. **PR / Issue / 评论双层解耦渲染**：改造 `pr-template-hydrate.mjs`（含围栏安全 `pf:author-prose`、保 `I221` 锚点与 `buildLatestReviewStatusSection` 复用 `renderNarrativeField`）、`collab-sync.mjs`、`issue-quality.mjs`、`issue-template-hydrate.mjs`、`flow-issue-core.mjs`、`doc-comments.mjs`、`review-locks.mjs`、`review-comment-render.mjs`。
3. **CLI 入口写前校验与透传接入**：改造 `flow.mjs`（含 `rework` 禁 `--note-file` 与顶层 `catch` 透传退出码 `2`）、`flow-lifecycle.mjs`（合并 3 处重复读取保 `<= 800L` 与 `I414`/`I_E3_5` 锚点）、`flow-lifecycle-finalize.mjs`、`flow-lifecycle-hooks.mjs`、`flow-merge.mjs`、`review-pack.mjs`（含顶层 `catch` 透传退出码 `2`）、`review-ledger.mjs`、`review-sync.mjs`。
4. **通用写作指引、镜像装配与架构文档同步**：更新三份 `kit/skills/dev-*/SKILL.md`，运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`，更新 `docs/TDD.md`。
5. **正反双向夹具、既有锚点迁移与全量门禁**：新增 `scripts/dev/fixtures-collab-prose-unfurl.mjs (new)` 与 `scripts/dev/injections-data-collab-prose-unfurl.mjs (new)`，同步迁移 `scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs`、`scripts/dev/fixtures-conv-s1.mjs`、`scripts/dev/fixtures-conv-s1-merge.mjs` 与 `scripts/dev/injections-data-collab-sync.mjs`（`I_CS12`/`I_CS14`），跑通全套门禁（含 `exit-code-parity.mjs` 与 `cli-parity.mjs`）。
6. **真仓 GitHub 实证验收**：在 Slice E9 自身建单、提 PR 与审查流转中回读验证 GitHub 原生工单卡片与全生命周期人话表达。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 扩展现有 `formatRichIssueRef` + 顶层 `unfurlsBareIssueUrl` + 对称 `--note-file` + 正文 `pf:author-prose` 锚点（已选） | 复用现有单源渲染与 `cli-parity` 体系，仅加 1 个平台布尔字段与 1 个 `--note-file` 通道，在 PR 正文原位锚定作者人话，不膨胀账本也不增碎片参数 | 最小改动面、零平行抽象、严守 10 键 `CAPABILITY_KEYS` 与 `BLOCKED_GENERATED_BODY_HAS_SINGLE_PRODUCER` 防伪造底线 | 仅当未来某托管平台需要不同于裸 URL 与 Markdown 链接的第三种卡片协议时，再将布尔值升级为枚举 |
| 在 `CAPABILITY_KEYS` 中追加第 11 个键 `unfurlsBareIssueUrl`（备选） | 将 `unfurlsBareIssueUrl` 放进 `capabilities` 矩阵并同步改动 4 处 10 键断言 | 破坏 `preflight-suite.mjs` 与多套平台契约锁定的 10 键 API 能力矩阵；URL 展开是 Web 渲染方言属性（与 `prRefPrefix`/`sharedIssuePrNumberSpace` 同类），非 API 写能力 | 若未来外部插件协议统一只读 `capabilities` 对象而不读 `HostingProvider` 元数据时再评估 |
| 允许 `flow submit` 传入 `--body-file` 全文覆盖 PR 正文（备选） | 开放 `submit --body-file` 让调用方手写整份 PR | 破坏机器实证节单生产者不变量，调用方可能误删或伪造 `验证证据`/`自查`/`验收进度` | 永不放开整文覆盖；仅允许在受保护的作者叙事槽位自由表达 |
| 为 PR/审查新增 `--why-file` / `--summary-file` / `--must-fix-file` 等多组参数（备选） | 为每个章节单独开一套命令行参数 | 参数爆炸、增加 AI 认知与上下文负担，触发 `cli-parity.mjs` 维护成本与 `SKILL.md` 超预算 | 仅当单一 `--note-file` 无法清晰表达结构化阻塞项时再考虑 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/exit-codes.mjs` | 修改 | 在 `USAGE_CODES` 登记 `BLOCKED_CONFLICTING_TEXT_FLAGS`（当前 251L -> 约 252L） | `cli.mjs`、`exit-code-parity.mjs` |
| `kit/skills/lib/platform-registry.mjs` | 修改 | 5 方言与 `GENERIC_GIT_PROVIDER` 增加 `unfurlsBareIssueUrl` 布尔字段并在 `registerHostingProvider` 归一化（当前 754L -> 约 761L） | `pr-selfcheck.mjs`、双端平台注册表 |
| `kit/skills/lib/pr-selfcheck.mjs` | 修改 | `formatRichIssueRef` 按 `unfurlsBareIssueUrl` 输出裸 URL 卡片或富链接；`sanitizeRichIssueTitle` 将字面量换行折叠移至路径脱敏之后（当前 749L -> 约 753L） | PR 正文与全阶段评论关联 Issue 渲染 |
| `kit/skills/lib/github-parse.mjs` | 修改 | `parseBodyRelations` 同时解析裸 Issue URL 与 `#N` 关单/引用，保护 `I1284` 锚点（当前 478L -> 约 488L） | 关单与依赖关系解析、PR/Issue 入站检查 |
| `kit/skills/lib/cli.mjs` | 修改 | 新增单源 `resolveTextOrFileOption` 支持 `--note`/`--note-file` 互斥校验（退出码 `2`）与静态读取点兼容 `cli-parity.mjs`（当前 647L -> 约 674L） | `flow-lifecycle*.mjs`、`flow-merge.mjs`、`review-ledger.mjs` |
| `kit/skills/lib/collab-render.mjs` | 修改 | 在 0-import 叶模块新增单源 `renderNarrativeField(label, heading, text, headingPrefix)`（当前 771L -> 约 785L） | `doc-comments.mjs`、`pr-template-hydrate.mjs` |
| `kit/skills/lib/pr-template-hydrate.mjs` | 修改 | 接通 `authorNote` 与围栏感知 `pf:author-prose`（非空才写、降级 `#`/`## ` 并剥离内嵌标记）；移除遥测头/180 字截断/套话并补简洁标题兜底（保 `I221`）；`buildLatestReviewStatusSection` 复用 `renderNarrativeField`；`dedupRawBodyIssueRefs` 兼容裸 URL（当前 718L -> 约 756L） | `flow-lifecycle.mjs`、`collab-sync.mjs` |
| `kit/skills/lib/collab-sync.mjs` | 修改 | `refreshPrSurface` 返工与已有 `pf:author-prose` 的同轮头更新自动继承首提人话，仅尚无时由新 `authorNote` 补填（当前 511L -> 约 522L） | `flow-lifecycle-hooks.mjs`、`review-sync.mjs` |
| `kit/skills/lib/issue-template-hydrate.mjs` | 修改 | 移除正文首行 `Case N \| source=...` 机械键值行，保留自然影响面严重度表达（当前 444L -> 约 440L） | 所有建单入口 |
| `kit/skills/lib/issue-quality.mjs` | 修改 | `extractPlanDocContext` 增加无损 `background` 与 `expected` 提取（当前 528L -> 约 555L） | `flow-issue-core.mjs` |
| `kit/skills/dev-flow/scripts/flow-issue-core.mjs` | 修改 | 自动建单消费无损背景与方案概述并移除机械套话（当前 218L -> 约 225L） | `flow.mjs start` / `issue create` |
| `kit/skills/lib/doc-comments.mjs` | 修改 | 复用 `collab-render.mjs` `renderNarrativeField` 实现单行紧凑/多行 `####` 小节渲染（当前 506L -> 约 516L） | `flow-lifecycle.mjs`、`flow-merge.mjs` |
| `kit/skills/lib/review-comment-render.mjs` | 修改 | Must Fix 增加可选 `repro`/`impact` 展示，完整保留多行 `reviewNotes`（当前 193L -> 约 206L） | `review-sync.mjs` |
| `kit/skills/dev-review/scripts/review-locks.mjs` | 修改 | `normalizeMustFixObj` 透传可选 `repro`/`impact`（当前 734L -> 约 738L） | `review-ledger.mjs`、`review-sync.mjs` |
| `kit/skills/dev-flow/scripts/flow.mjs` | 修改 | 注册与声明 `--note-file`，`rework` 同步禁用 `--note-file`；顶层 `catch` 透传 `err.code`/`err.exitCode` 走 `emitBlockedOutput`（当前 273L -> 约 284L） | `flow.mjs` CLI 与 `cli-parity.mjs` |
| `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` | 修改 | `handleSubmit` 写前合并 3 处重复读取经 `resolveTextOrFileOption` 透传自由说明，保护 `I414`/`I_E3_5`（当前 797L -> 约 795L，严守 `<= 800L`） | `flow.mjs submit` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs` | 修改 | `handleFinalize` 在写盘前经 `resolveTextOrFileOption` 接通 `--note-file`（当前 351L -> 约 355L） | `flow.mjs finalize` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 修改 | `refreshExistingPrBodyForSubmit` 透传 `authorNote`（当前 747L -> 约 750L） | `flow-lifecycle.mjs` |
| `kit/skills/dev-flow/scripts/flow-merge.mjs` | 修改 | `handleMerge` 在不可逆 `backend.mergePr()` 前经 `resolveTextOrFileOption` 校验 `--note`/`--note-file`（当前 727L -> 约 734L） | `flow.mjs merge` |
| `kit/skills/dev-review/scripts/review-pack.mjs` | 修改 | `record` 注册并声明 `--note-file`；顶层 `catch` 透传 `err.code`/`err.exitCode` 走 `emitBlockedOutput`（当前 706L -> 约 716L） | `review-pack.mjs` CLI 与 `cli-parity.mjs` |
| `kit/skills/dev-review/scripts/review-ledger.mjs` | 修改 | `handleRecord` 在写账本前经 `resolveTextOrFileOption` 校验并读取 `--note`/`--note-file` 传给 `review-sync.mjs`（当前 728L -> 约 734L） | `review-pack.mjs record`、`review-sync.mjs` |
| `kit/skills/dev-review/scripts/review-sync.mjs` | 修改 | 消费 `handleRecord` 预校验透传的 `reviewNotes` 并优化免故障注入默认表述（当前 606L -> 约 610L） | `review-ledger.mjs` |
| `kit/skills/dev-plan/SKILL.md` | 修改 | 增加紧凑通用建单与规划写作指引（保持 `<= 14 KB`） | `dev-plan` 技能与 `.agents/skills/` 镜像 |
| `kit/skills/dev-flow/SKILL.md` | 修改 | 增加紧凑通用 PR/评论写作指引与 `--note-file` 用法（保持 `<= 14 KB`） | `dev-flow` 技能与 `.agents/skills/` 镜像 |
| `kit/skills/dev-review/SKILL.md` | 修改 | 增加紧凑通用审查打回/通过与故障注入写作指引及 `--note-file`（保持 `<= 14 KB`） | `dev-review` 技能与 `.agents/skills/` 镜像 |
| `.agents/skills/**` | 同步 | 执行 `node scripts/equip.mjs .` 自动同步镜像与 `.pf-manifest.json` | 本仓本地技能运行与 `equip --check` |
| `docs/TDD.md` | 修改 | 更新平台注册表 `unfurlsBareIssueUrl`、双层解耦渲染与 `--note-file` 说明 | 维护者与 AI 架构基线 |
| `scripts/dev/fixtures-collab-prose-unfurl.mjs (new)` | 新增 | 正反双向夹具验证 `C1..C6` 全部场景 | `scripts/dev/fixtures.mjs` |
| `scripts/dev/injections-data-collab-prose-unfurl.mjs (new)` | 新增 | 故障注入矩阵验证门禁与核心判定破坏必红 | `scripts/dev/verify-injections.mjs` |
| `scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs` | 修改 | 更新 E8-C5 中 GitHub 场景断言为裸 URL 卡片，新增非 unfurl 远端富链接回归断言 | `scripts/dev/fixtures.mjs` |
| `scripts/dev/fixtures-conv-s1.mjs` | 修改 | 更新 GitHub `origin` 的 `planBootstrap` PR 断言为裸 URL 卡片（`Part of https://github.com/acme/boot-demo/issues/169`） | `scripts/dev/fixtures.mjs` |
| `scripts/dev/fixtures-conv-s1-merge.mjs` | 修改 | 更新 GitHub `origin` 的 PR 去重断言为裸 URL 卡片（`Fixes/Part of https://github.com/acme/m827/issues/...`） | `scripts/dev/fixtures.mjs` |
| `scripts/dev/injections-data-collab-sync.mjs` | 修改 | 同步 `I_CS12`（返工说明走 `renderNarrativeField`）与 `I_CS14`（`flow.mjs` `rework` 禁 `--note-file`）注入锚点 | `scripts/dev/verify-injections.mjs` |

- **对外可见的变化**：
  1. GitHub 仓库的 PR 关单行输出 `Fixes https://github.com/<owner>/<repo>/issues/<N>`（总控为 `Part of https://...`），各类评论关联 Issue 输出裸 `https://github.com/<owner>/<repo>/issues/<N>` 以触发原生状态卡片；非 unfurl 远端平台与本地离线输出保持不变；
  2. `flow.mjs`（`submit`/`merge`/`finalize`）与 `review-pack.mjs`（`record`）新增可选 `--note-file <path>` 参数，与 `--note <text>` 互斥并在任意写操作前拦截返回退出码 `2`；
  3. PR/MR `## 变更摘要` 不再输出机械遥测头与 180 字 `...` 截断，首提支持围栏安全的作者人话叙事且返工与同轮头更新自动保留；多行评论说明与 PR 最新状态渲染为独立小节；审查 Must Fix 支持可选 `repro` 与 `impact` 明细。
- **需要同步改的地方**：`.agents/skills/`（`node scripts/equip.mjs .`）、`docs/TDD.md`、`scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs`、`scripts/dev/fixtures-conv-s1.mjs`、`scripts/dev/fixtures-conv-s1-merge.mjs`、`scripts/dev/injections-data-collab-sync.mjs` 及新增的 `fixtures-collab-prose-unfurl.mjs (new)` / `injections-data-collab-prose-unfurl.mjs (new)`。

## 五、冻结的验收标准

- [x] C1: `kit/skills/lib/platform-registry.mjs` 声明 `unfurlsBareIssueUrl`（仅 `github` 为 `true`，其余 4 方言与 `generic-git` 为 `false`，保持 `CAPABILITY_KEYS` 10 键与 `TASK_BACKEND_METHODS` 17 项不变且 `MULTI_FORGE_CORE_RE` 外零非 GitHub 平台字面量）；`kit/skills/lib/pr-selfcheck.mjs` 单源 `formatRichIssueRef`/`formatRichIssueRefList` 对 `unfurlsBareIssueUrl: true` 输出 `Fixes https://...`（总控 `Part of https://...`、跨仓 `Fixes https://.../upstream/repo/issues/N`）与评论裸 `https://...`，对非 unfurl 远端保持 `#N — [清洗后标题](URL)`，对本地离线保持 `#N（标题）`；`kit/skills/lib/github-parse.mjs` `parseBodyRelations`（保 `I1284` 锚点）与 `kit/skills/lib/pr-template-hydrate.mjs` `dedupRawBodyIssueRefs` 均准确解析与去重裸 Issue URL 且不误提富链接标题中的 `#M`；同步迁移 `scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs`、`scripts/dev/fixtures-conv-s1.mjs`、`scripts/dev/fixtures-conv-s1-merge.mjs`（经 `node scripts/dev/fixtures.mjs --domain collab-prose-unfurl`、`--domain dynamic-selfcheck-issue-links`、`--domain conv-s1` 退出码 0 实证）
- [x] C2: `kit/skills/lib/pr-selfcheck.mjs` 的 `sanitizeRichIssueTitle` 先完成宿主机路径脱敏再折叠字面量 `\r\n`/`\r`/`\n`，含 Windows 盘符路径中以 `\r`/`\n` 开头目录段（例如盘符根下 `\new\readme.txt`）的脏标题脱敏彻底且通过 `assertWellFormedMarkdownBody`，全链路零破坏 E3 四不变量与 E5 `projectCriteriaLifecycleState` 单源投影（经 `node scripts/dev/fixtures.mjs --domain collab-prose-unfurl`、`--domain collab-invariants` 与 `--domain criteria-projection` 退出码 0 实证）
- [x] C3: `kit/skills/lib/exit-codes.mjs`（`USAGE_CODES`）登记 `BLOCKED_CONFLICTING_TEXT_FLAGS`；`kit/skills/lib/cli.mjs` 提供静态可读键的单源 `resolveTextOrFileOption`，`flow.mjs`（`submit`/`merge`/`finalize`）与 `review-pack.mjs`（`record`）均在任意写账本/归档/远端合并操作前（Pre-Mutation）完成 `--note`/`--note-file` 校验并经顶层 `catch` + `emitBlockedOutput` 精确返回退出码 `2`（互斥 `BLOCKED_CONFLICTING_TEXT_FLAGS`、控字 `BLOCKED_ASCII_CONTROL_CHAR`）或缺失文件错误；`flow.mjs submit`/`rework` 维持 `BLOCKED_GENERATED_BODY_HAS_SINGLE_PRODUCER`（`rework` 同步拒 `--note-file`）；`node scripts/dev/cli-parity.mjs` 与 `node scripts/dev/exit-code-parity.mjs` 退出码 0 且 0 新增暗/死参数
- [x] C4: `kit/skills/lib/pr-template-hydrate.mjs` 与 `kit/skills/lib/collab-sync.mjs` 接通首提 `authorNote` 并仅在非空时写入 `<!-- pf:author-prose:start/end -->`（写前经 `scanLines` 在围栏外降级 `#`/`## ` 标题为 `### ` 并剥离内嵌标记，提取走围栏感知，返工与已有标记的同轮头更新自动保留首提人话仅刷新验收进度与实证态），删除 `## 变更摘要` 机械遥测头、180 字 `...` 截断及 `## 改动理由` 机械套话（无文档且无 `authorNote` 时回退简洁标题行，保 `I221` 锚点，将 `实施人` 收敛至 `## 影响面、风险与回滚方式`）；`kit/skills/lib/issue-quality.mjs`、`kit/skills/lib/issue-template-hydrate.mjs` 与 `kit/skills/dev-flow/scripts/flow-issue-core.mjs` 自动建单无损提取 SPEC 背景/方案/非目标并移除首行 `Case N | task=...` 键值串与套话，仍 100% 通过 `validateIssueBodyQuality`（经 `node scripts/dev/fixtures.mjs --domain collab-prose-unfurl`、`--domain locate-intake` 与 `--domain issue-quality` 退出码 0 实证）
- [x] C5: 0-import 叶模块 `kit/skills/lib/collab-render.mjs` 提供单源 `renderNarrativeField`，同时驱动 `kit/skills/lib/doc-comments.mjs`（首提/返工/头更新/合并/升级关单评论）与 `kit/skills/lib/pr-template-hydrate.mjs`（`buildLatestReviewStatusSection`）的单行紧凑与多行独立小节双形态渲染；`kit/skills/dev-review/scripts/review-locks.mjs` 与 `kit/skills/lib/review-comment-render.mjs` 透传并渲染 Must Fix 可选 `repro`/`impact` 明细及无损多行 `reviewNotes`、自然语言 `--fault-injection`，保持 PR/Issue 全量对等、三固定字段与零内部 CLI 命令泄漏（经 `node scripts/dev/fixtures.mjs --domain collab-prose-unfurl` 与 `--domain collab-lifecycle` 退出码 0 实证）
- [x] C6: `kit/skills/dev-plan/SKILL.md`、`kit/skills/dev-flow/SKILL.md`、`kit/skills/dev-review/SKILL.md` 均补齐紧凑通用的工程写作指引且单文件均 `<= 14 KB`（零 `WARN_KIT_SKILL_BUDGET` 告警）、`<= 180` 行；同步 `node scripts/equip.mjs .`、`docs/TDD.md` 与 `scripts/dev/injections-data-collab-sync.mjs`（`I_CS12`/`I_CS14`）并保护 `I414`/`I_E3_5` 锚点；全部修改 `.mjs` `<= 800` 行且 `SCC = 0`；运行 `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/verify-injections.mjs --jobs 4`、`node scripts/equip.mjs . --check` 与 `node scripts/dev/merge-gate.mjs` 全部退出码 0
- [x] C7: Slice E9 自身在真实 GitHub 仓库完成建单、提 PR 与独立审查流转并回读远端实证：PR 关单行与评论关联 Issue 均输出裸 GitHub Issue URL 并原生展开状态卡片与 Development 关联，Issue 正文、PR 正文与全阶段评论均无机械遥测拼接头与 `...` 截断残句，人类可直接读懂代码定位、根因、改动机制、实证与边界

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；本次改动均在产品层渲染、CLI 输入与文档范围，不改变持久化 Schema 或远端破坏性状态，出问题时可直接 `git revert <merge-commit>` 并重跑 `node scripts/equip.mjs . && node scripts/dev/merge-gate.mjs` 完整恢复。
- **高风险路径**：触及 `AGENTS.md` 登记的高风险路径 `kit/`（含 `kit/skills/lib/`、`kit/skills/dev-*/scripts/` 与 `kit/skills/dev-*/SKILL.md`），其中 `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` 当前 797 行临近 800 行红线（须合并重复读取确保净减）、`kit/skills/lib/collab-render.mjs` 约 785 行（须保持 0-import 叶模块与 `<= 800L`）、三份 `SKILL.md` 临近 14 KB 告警线（须严格精简控字）。
- **故障注入预演**：复用 `scripts/dev/verify-injections.mjs` 与新增 `scripts/dev/injections-data-collab-prose-unfurl.mjs (new)` 覆盖 5 类高危破坏点并验证必红再还原变绿：
  1. 破坏 `platform-registry.mjs` `GITHUB_PROVIDER.unfurlsBareIssueUrl` 为 `false` -> 命中 `[E9-C1]` 必红；
  2. 将 `pr-selfcheck.mjs` `sanitizeRichIssueTitle` 字面量换行折叠移回路径脱敏前 -> 命中 `[E9-C2]` 必红；
  3. 破坏 `cli.mjs` `resolveTextOrFileOption` 互斥检查或 `flow.mjs` `GENERATED_BODY_SUBCOMMANDS` 守卫 -> 命中 `[E9-C3]` 必红；
  4. 破坏 `collab-sync.mjs` 返工刷新对 `pf:author-prose` 的继承或 `pr-template-hydrate.mjs` 围栏外 `## ` 降级清洗 -> 命中 `[E9-C4]` 必红；
  5. 破坏 `review-comment-render.mjs` Must Fix `repro`/`impact` 渲染或 `collab-render.mjs` `renderNarrativeField` 多行独立小节输出 -> 命中 `[E9-C5]` 必红。

## 七、上线与兼容策略

- **向后兼容**：
  - 所有现有单行 `--note "<短句>"` 调用保持原行为与原单行渲染格式，不破坏任何既有自动化脚本与历史夹具；
  - `truncateAtSemanticBoundary` 导出签名保留供单行标题与紧凑自查附注继续使用；
  - 非 GitHub 托管平台（`unfurlsBareIssueUrl: false`）与本地离线模式保持原富链接/标题降级格式；
  - 历史既有 PR 无 `<!-- pf:author-prose:start/end -->` 标记时，`mergeRefreshedPrBody` 保持既有刷新行为与纯手写零覆盖守卫。

## 澄清与补充记录

- 本切片按 `autonomous` 规划态定案，所有退出码登记（`exit-codes.mjs`）、4 入口写前校验（`submit`/`finalize`/`merge`/`record`）、`cli-parity.mjs` 静态读取形态、围栏感知 `pf:author-prose` 清洗与同轮头更新保留语义、`collab-render.mjs` 0-import 单源 `renderNarrativeField`，以及既有夹具/注入点（`fixtures-conv-s1*.mjs`、`I_CS12`/`I_CS14`/`I414`/`I_E3_5`/`I221`/`I1284`）均已基于仓内源码逐项核实对齐。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `PRD`/`Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：已按设计完整落地 `unfurlsBareIssueUrl` 平台能力与裸 Issue URL 渲染/解析/去重、`sanitizeRichIssueTitle` 先脱敏后折行修复、`resolveTextOrFileOption` 单源 `--note`/`--note-file` 写前校验与退出码 `2` 透传、PR/Issue/评论双层解耦与围栏感知 `pf:author-prose` 人话块、0-import `renderNarrativeField` 双形态渲染、Must Fix 可选 `repro`/`impact` 明细及三份内置 `SKILL.md` 通用写作准则；全量 `merge-gate.mjs`（12/12 含 `fixtures.mjs` 与 `verify-injections.mjs --jobs 4`）通过。
- **与草案的差异**：沿用仓内真实导出名 `exitCodeForBlocked`（`kit/skills/lib/exit-codes.mjs`）与 `syncReviewToGitHub`（`kit/skills/dev-review/scripts/review-sync.mjs`），未改动既有调用方导出契约。
- **关联同步文件**：`.agents/skills/**`（经 `node scripts/equip.mjs .` 同步）、`docs/TDD.md`、`scripts/dev/fixtures-collab-prose-unfurl.mjs`、`scripts/dev/injections-data-collab-prose-unfurl.mjs`、`scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs`、`scripts/dev/fixtures-conv-s1.mjs`、`scripts/dev/fixtures-conv-s1-merge.mjs`、`scripts/dev/injections-data-collab-sync.mjs`。
