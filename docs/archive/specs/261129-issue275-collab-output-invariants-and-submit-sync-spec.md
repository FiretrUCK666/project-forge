---
kind: spec
title: 对外协作产物单出口结构不变量、路径隐私脱敏与提审态同步闭环
status: implemented
tier: L3
created: 2026-11-29
updated: 2026-11-29
issue: 275
pr: null
branch: feat/collab-output-invariants-and-submit-sync
owner: plan-slice-e3
plan_mode: interactive
approved: true
implemented: true
plan_critique: "passed (reviewer=crit-slice-e3-r2, round=1, sha=c1c1d86e53bf, summary=Round 2 independent read-only critique passed (Must Fix=0): verified SPEC/Todo audit=0 errors, MF-1 placeholder-safe findHostAbsolutePathLeaks + homedir zero-exemption + stripHtmlCommentsOutsideFences (0 self-lock on E3 Todo/C1-C7), MF-2 slice vs 1:N master PRD isolation + master-criteria-sync L192-201 guard, MF-3 resolveSilentIssueBackend DAG (simulated SCC=0 across all 9 new edges) + I416/I904/I_E1_4 anchor preservation, and SF1-SF3 (flow-lifecycle <=779L, normalizeBulletLines HR exclusion, 0 unclosed backticks).)"
related_prd: null
related_todo: ../todo/261129-issue275-collab-output-invariants-and-submit-sync-todo.md
high_risk_paths: [kit/]
---

# 对外协作产物单出口结构不变量、路径隐私脱敏与提审态同步闭环 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块契约加固与 `kit/` 高风险路径改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / Issue / PR | `feat/collab-output-invariants-and-submit-sync` / #275 / 未关联 |
| 负责人 / 内审状态 | plan-slice-e3 / `passed` |
| 规划态 | `interactive`（全部设计项与 R1 复审意见已按源码核实收敛，独立 Critique 后交维护者批准） |
| 关联 PRD / Todo | 无 / `docs/archive/todo/261129-issue275-collab-output-invariants-and-submit-sync-todo.md` |

- **变更一句话**：建立全生命周期对外协作产物的「源头隐私脱敏 + 单出口四不变量硬拦 + 渲染畸形根治 + 提审态静默同步与新建单去噪 + 逐阶回读 E2E 门禁」闭环，彻底终结局部单测绿但线上 Issue/PR 正文与评论格式或隐私翻车的问题。

## 系统变更全景

```mermaid
flowchart LR
  Art["实证附件脱敏"] -->|安全名| Render["正文与评论渲染"]
  Sync["提审与开单同步"] -->|齐状态| Render
  Render -->|无畸形| Gate["单出口结构门禁"]
  Gate -->|四不变量| Out["五端与本地写回"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/empirical-artifacts.mjs` | 改造 | 新增单源 `formatPublicArtifactPath` 脱敏仓外路径，`formatArtifactEvidenceLines` 对外仅暴露安全 basename |
| `kit/skills/dev-review/scripts/review-ledger.mjs` | 改造 | L406 `artifactText` 改调 `formatPublicArtifactPath`，消除审查评论仓外绝对路径泄漏 |
| `kit/skills/lib/markdown-scan.mjs` | 改造 | 新增 `findHostAbsolutePathLeaks` 并扩展 `assertWellFormedMarkdownBody` 强校验 4 条结构不变量 |
| `kit/skills/lib/local-issues.mjs` | 改造 | 全量本地工单与评论写入口接入 `normalizeEscapedNewlinesSafe` + `assertWellFormedMarkdownBody` |
| `kit/skills/lib/issue-quality.mjs` | 改造 | `extractPlanDocContext`（L268-285）剥离已有列表前缀再归一化，阻断 `- - ` 源头产生 |
| `kit/skills/lib/issue-template-hydrate.mjs` | 改造 | `normalizeBulletLines` 清洗 `outOfScope` 等列表节冗余前缀（排除 `- - -` 分隔线），消除双横杠渲染 |
| `kit/skills/lib/pr-template-hydrate.mjs` | 改造 | `extractMeaningfulBullets`（L70-87）过滤以冒号结尾无正文的空父标题 bullet |
| `kit/skills/lib/collab-render.mjs` | 改造 | `truncateAtSemanticBoundary`（L284-350）补齐多反引号保护与全路径反引号配平校验 |
| `kit/skills/lib/master-criteria-sync.mjs` | 改造 | L192-201 加固 `isSelf && includeSelf !== true` 隔离，禁止在提审未合入前采信 `implOverlay`/`implGraph` 归档终态 |
| `kit/skills/dev-flow/scripts/flow-context.mjs` | 改造 | 导出共享 `collectMergedArchivedRenames` 与 `syncIssuePlanSummaryOnSubmit`；`syncTaskDocsSafe` 抑制新建单 `plan-backfill` 评论并经显式后端静默刷新正文 |
| `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` | 改造 | `handleSubmit` 仅在 `postLocalLifecycleComments` 与远端公共收口点两处调用 `syncIssuePlanSummaryOnSubmit`（净增 <= 4L） |
| `kit/skills/dev-flow/scripts/flow-merge.mjs` | 改造 | 复用 `flow-context.mjs` 导出的 `collectMergedArchivedRenames`（保留 `I_E1_4` 锚点并回收 20L 余量） |
| `scripts/dev/fixtures-collab-invariants.mjs (new)` | 新增 | 覆盖 C1–C6 的正反双向单测与全生命周期逐阶回读端到端集成测试 |
| `scripts/dev/fixtures-collab-lifecycle.mjs` | 改造 | 注册/联动 E3 逐阶回读回归断言入口，保持单文件 `<= 800` 行 |
| `scripts/dev/injections-data-collab-lifecycle.mjs` | 改造 | 追加 E3 核心判据故障注入验证集（`I_E3_1`–`I_E3_6`） |
| `scripts/dev/e2e-scenarios-lifecycle.mjs` | 改造 | 真包解压场景 `runScenarioJ` 结尾补齐本地工单正文与全部评论的 `assertWellFormedMarkdownBody` 回读校验 |

## 一、背景与边界声明

- **要改什么**：
  1. **P0 隐私源头脱敏与单出口硬拦**：基于真实线上 Issue `#271`/`#272` 与 PR `#273`/`#274` 逐行核查，发现 `empirical-artifacts.mjs`（L541-557）在 PR 实证表第一列直接输出 `rec.relPath`，`review-ledger.mjs`（L406）在 `artifactText` 直接拼接 `r.relPath`，导致仓外临时截图路径与宿主机用户名、会话 UUID 直接写入公开 PR 正文与审查评论。同时，全平台写出口的 `assertWellFormedMarkdownBody`（`markdown-scan.mjs` L404-432）目前只拦「多节标题折叠进单行」，未校验宿主机绝对路径泄漏、双列表前缀、未闭合行内反引号、围栏外字面量 `\n` 与 `<details>`/围栏闭合，且 `local-issues.mjs`（L136/243/289/454/526/671）尚未接入唯一出口校验。
  2. **2 处 Markdown 渲染畸形源头**：
     - `issue-quality.mjs`（L278）对匹配到的 `- **本期不做**：- 不改 A` 直接拼接 `` `- ${v}` `` 产出 `- - 不改 A`，且 `issue-template-hydrate.mjs`（L325/340/393）原样直出未清洗的双前缀列表；
     - `pr-template-hydrate.mjs`（L70-87 `extractMeaningfulBullets`）把 `**要改什么**：`、`**实际验证命令与结果**：` 这类以冒号结尾无正文的纯父标题行当作摘要 bullet 提取；`collab-render.mjs`（L284-350 `truncateAtSemanticBoundary`）在 `a === 0`（首字符反引号）、多反引号片段及 `bestCut` 标点返回路径均未校验反引号配平，截断后残留孤立反引号污染整段后续 Markdown。
  3. **2 处生命周期漏同步与噪音**：
     - `flow-lifecycle.mjs`（`handleSubmit` L575-752）仅在 `planBootstrap === true` 时刷新总控 Issue，常规切片在 `finalize -> submit` 后直到 `merge` 前从不刷新关联 Issue 的状态栏，导致整个提审与审查期 Issue 正文滞留在 `0/N` 与 `SPEC:approved` 且仍指向归档前路径；同时 `master-criteria-sync.mjs`（L192-201）在 `includeSelf === false` 时仍会采信 `implOverlay`/`implGraph` 中尚未合入的 `finalize` 归档态，需同步加固避免提审误勾 `1:N` 总控 PRD Issue；
     - `flow-context.mjs`（`syncTaskDocsSafe` L483-536）未区分「本次 `flow start` 自动新建且正文已完整水合规划的 Issue（`ledger.issueBinding.mode === 'created'`）」与「绑定既有旧 Issue」，导致刚建单即多发一条冗余 `[Plan Sync] 规划摘要补录` 评论。
  4. **全生命周期逐阶回读门禁缺失**：现有夹具多为单函数局部断言，缺少串联 `init -> approve -> start -> claim -> finalize -> verify -> submit -> review-pack record -> merge` 且每步回读全部 Issue/PR 正文与评论过统一不变量门禁的真实集成测试。
- **不改什么**：
  - 不改变 `evidence.json` 本地账本对仓外附件完整 `relPath`/`stagedPath` 的存储契约（本地存在性校验、SHA256 计算与 `stageTaskArtifact` 继续依赖真实绝对路径）。
  - 不改变 `platform-providers.mjs`、`github-client.mjs` 对外 API 签名、17 项 `TASK_BACKEND_METHODS` 与 10 键 `CAPABILITY_KEYS`。
  - 不改变 `doc-plan link --issue` 与 `flow start --issue <既有旧单>` 的 `plan-backfill` 回补行为，保持既有 `fixtures-trace-sync.mjs` 与 `injections-data-trace-sync.mjs`（`I416`）、`injections-data-conv-s1.mjs`（`I904`）、`injections-data-collab-lifecycle.mjs`（`I_E1_4`）全量兼容。
  - 不触碰 `kit/skills/dev-flow/scripts/flow-inspect.mjs`（当前 797L，余量仅 3L）与 `kit/skills/lib/plan-sync.mjs`（当前 786L，余量仅 14L），避免挤爆 800 行上限。
- **本期不做**：
  - 不增加网络图床自动上传或改动各平台 `uploadAttachment` 协议。
  - 不改动前端可视化架构图（`architecture-map` / `visual-brief`）或治理审计规则。
  - 不引入任何第三方依赖。
- **复用既有模块**：
  - `kit/skills/lib/git-core.mjs` 的 `containsHomedirLeak`（`preflight-kernel-parity.mjs` L39 登记的唯一真源，禁止重复定义）与 `posixPath`。
  - `kit/skills/lib/markdown-scan.mjs` 的 `scanLines`、`assertWellFormedMarkdownBody`、`normalizeEscapedNewlinesSafe`、`stripHtmlCommentsOutsideFences`。
  - `kit/skills/lib/plan-sync.mjs` 的 `collectPlanSummaryMeta`、`deriveEffectivePlanRemoteRole`、`syncIssueSummaryBody`。
  - `kit/skills/lib/master-criteria-sync.mjs` 的 `collectMasterIssueCriteriaState`。
  - `kit/skills/lib/task-backend.mjs` 的 `createTaskBackend` 与 `kit/skills/lib/platform.mjs` 的 `probeForWrite`。
  - `kit/skills/lib/empirical-artifacts.mjs` 的 `formatArtifactEvidenceLines`、`normalizeArtifactRecords`。
- **架构基线关系**：严格遵守 `docs/TDD.md` 单向分层与 `arch-rules`：`markdown-scan.mjs -> git-core.mjs -> exec.mjs -> exit-codes.mjs` 为严格 DAG（`SCC = 0`）；`flow-context.mjs -> plan-sync.mjs / master-criteria-sync.mjs / task-backend.mjs / platform.mjs` 均单向依赖 `kit/skills/lib/**`，`flow-lifecycle.mjs` 与 `flow-merge.mjs` 单向导入 `flow-context.mjs` 均零环；所有产品脚本 `<= 800` 行，非 `MULTI_FORGE_CORE_RE` 文件零非 GitHub 平台字面量。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **仓外附件公开显示名源头脱敏（`empirical-artifacts.mjs` + `review-ledger.mjs`）**：
   - 在 `kit/skills/lib/empirical-artifacts.mjs` 新增并导出单源纯函数 `formatPublicArtifactPath(recOrPath)`：
     - 接收附件记录 `{ relPath, external }` 或路径字符串，先做 `posixPath` 归一化；
     - 当 `rec?.external === true`、或 `isAbsolute(norm)`、或命中 Windows 盘符路径 `/^[A-Za-z]:\//`、或命中宿主机绝对路径特征（含 `containsHomedirLeak(norm)` 或 `/(?:^|\/)(?:Users|home|WINDOWS|Windows|Temp|tmp|ProgramData|AppData|private\/tmp|var\/folders)\//i`）时，仅返回安全的 `basename(norm)`（若 basename 为空或含非法路径段则回退 `artifact`）；
     - 仓库内相对路径原样返回，保持可读目录上下文；
     - `evidence.json` 中 `relPath` 与 `stagedPath` 仍保留原始完整路径供存在性检查、哈希计算与 `stageTaskArtifact` 使用，绝不破坏本地校验链。
   - `formatArtifactEvidenceLines`（L541-557）表格第一列改为使用 `const publicName = formatPublicArtifactPath(rec)`，并将 `obsCell` 经轻量宿主机路径剥离保护（若观察摘要误夹带本机路径亦不在表中直出）。
   - `kit/skills/dev-review/scripts/review-ledger.mjs`（L406）从 `kit/skills/lib/empirical-artifacts.mjs` 导入 `formatPublicArtifactPath`，将 `artifactText` 改为 `` artifactRecords.map((r) => `${formatPublicArtifactPath(r)}(${r.bytes}B,${r.sha256Prefix})`).join('、') ``。

2. **单出口 Markdown 四不变量硬拦（`markdown-scan.mjs` + 三大写出口）**：
   - 在 `kit/skills/lib/markdown-scan.mjs` 从 `kit/skills/lib/git-core.mjs` 导入单源 `containsHomedirLeak`，新增并导出 `findHostAbsolutePathLeaks(text)`（返回命中的脱敏摘要列表）并升级 `assertWellFormedMarkdownBody(body, label = 'markdown正文')`（**严格保留开头两行与单行折叠多节标题校验以兼容 `I904`**）：
     - **(a) 零宿主机绝对路径泄漏（防自锁与零豁免兼顾）**：
       - 对全文（含围栏内外、HTML 注释内外）检查 `containsHomedirLeak(text)`：只要包含当前宿主机真实 `os.homedir()` 路径即**零豁免一律拦截**；
       - 对围栏外整行（**包含行内反引号内部**，防止带反引号的真实绝对路径逃逸）检查跨平台宿主机绝对路径正则，且**强制要求存在非占位的具体后续路径段**（排除纯占位尾段如 `...`、`…`、`<...>`、`*`，确保规范与验收标准里的示例占位写法 `C:/Users/...`、`C:/WINDOWS/TEMP/...`、`/tmp/...` 合法放行不自锁，同时对真实路径 `C:/Users/alice/a.png`、`C:/WINDOWS/TEMP/shot.png`、`/tmp/e2e-1/shot.png`、`/Users/secretdev/proj` 一律硬拦）：
         - Windows：`` /(?<![A-Za-z0-9_])[A-Za-z]:[/\\](?:Users|WINDOWS|Windows|Temp|tmp|ProgramData|AppData)[/\\]([^\s`'")\]<>]+)/gi ``（后段必填，且首段与尾段均排除纯占位符 `^(?:\.{2,}|…|\*|<[^>\s]+>)$`）；
         - POSIX 用户主目录：`` /(?<![A-Za-z0-9_.:/-])\/(?:Users|home)\/([A-Za-z0-9._-]+)\/([^\s`'")\]<>]+)/g ``（用户段与后续段均排除纯占位符）；
         - POSIX 临时目录：`` /(?<![A-Za-z0-9_.:/-])\/(?:private\/tmp|tmp|var\/folders)\/([^\s`'")\]<>]+)/g ``（后续段排除纯占位符）；
       - 代码围栏内的跨平台通用示例路径（不命中当前宿主机真实 `homedir()`）合法放行，避免误伤文档与 CLI 示例。
     - **HTML 注释预处理**：不变量 (a) 扫描原文全文（禁止注释夹带宿主机路径）；不变量 (b)/(c)/(d) 先经同模块 `stripHtmlCommentsOutsideFences(text)`（L434）剥离围栏外 HTML 注释（如 `<!-- pf-state:{...} -->` 中的 JSON 转义 `\n` 或反引号），防止 `updatePrBody` 与全生命周期回读校验误报。
     - **(b) 零围栏外双列表前缀**：围栏外任意行匹配 `/^\s*-\s+-\s+(?!-\s*$)\S/` 即拦截（精准拦截 `- - foo`，绝不误伤 `- - -` 水平分隔线）。
     - **(c) 零围栏外未闭合行内反引号**：围栏外逐行运行 CommonMark 行内反引号配对状态机——跳过反斜杠转义的 `` \` ``，遇连续 `k` 个反引号即向后寻找精确长度 `k` 的闭合反引号串，找到则整体跳过其内部（合法放行 `` ``a`\n`b`` ``），行尾未闭合即拦截。
     - **(d) 零围栏外字面量 `\n` 泄漏且 `<details>` / 代码围栏成对闭合**：
       - 使用 `scanLines` 核验文末 `inFence === false`（未闭合围栏必拦）；
       - 围栏外且剥离合法行内反引号片段后，检测残余 `/(?<![A-Za-z]:)\\n/`（保留 Windows 路径字面与反引号内 `` `\n` ``）；
       - 围栏外且行内反引号外，维护 `<details(?:\s[^>]*)?>` 与 `</details>` 栈深度，遇深度 `< 0` 或文末深度 `> 0` 即拦截。
     - 任一不变量违背均抛出带清晰诊断原因的 `Error`（`code = 'BLOCKED_MALFORMED_MARKDOWN_BODY'`, `exitCode = EXIT.FACT`）。
   - **唯一外发写出口全覆盖**：
     - `kit/skills/lib/platform-providers.mjs`（已有 `prepareWriteBody` 覆盖 5 写入口）与 `kit/skills/lib/github-client.mjs`（5 写入口均已调用 `normalizeEscapedNewlinesSafe` + `assertWellFormedMarkdownBody`）自动获得 4 条不变量强化；
     - `kit/skills/lib/local-issues.mjs` 新增紧凑 `prepareLocalWriteBody(raw, label)`（调用 `normalizeEscapedNewlinesSafe` + `assertWellFormedMarkdownBody`），统一接入 `createLocalIssue`、`updateLocalIssue`、`addLocalIssueComment`、`claimLocalIssue`、`releaseLocalIssue`、`closeLocalPr` 六处写入口（净增约 6L，保持 `<= 760L`）。

3. **2 处 Markdown 渲染畸形源头修复（`issue-quality.mjs`、`issue-template-hydrate.mjs`、`pr-template-hydrate.mjs`、`collab-render.mjs`）**：
   - `kit/skills/lib/issue-quality.mjs`（L268-286 `extractPlanDocContext`）：`pushOutOfScope` 先递归剥离条目前导列表符 `replace(/^(?:[-*+]\s+)+/, '').trim()`，再统一按 `- ${stripped}` 输出；无论是内联 `- **不在本次范围**：- 不改 A` 还是章节行 `- - 不改 A`，均输出单一 `- 不改 A`。
   - `kit/skills/lib/issue-template-hydrate.mjs`：新增纯函数 `normalizeBulletLines(raw)`，对围栏外以多段列表符开头的行（`/^\s*(?:[-*+]\s+){2,}(?!-\s*$)/`，与 C2 同口径排除 `- - -` 水平分隔线）折叠为单个 `- `，在 `buildSectionValues` 对 `outOfScope`、`scope`、`impact`、`extra`、`repro` 与 `actual` 统一清洗（跳过代码围栏与复选框）。
   - `kit/skills/lib/pr-template-hydrate.mjs`（L70-87 `extractMeaningfulBullets`）：在 `cleaned` 过滤链增加空父标题判定——跳过匹配 `` /^(?:\*\*[^*\n]+\*\*|__[^_\n]+__|[^:`\n]{2,40})\s*[:：]\s*$/ `` 的纯冒号结尾无正文小标题（如 `**要改什么**：`、`**实际验证命令与结果**：`、`变更范围：`），仅保留有实质正文的条目；改动仅 +2~3L（当前 784L -> ~787L，若超 792L 则将 `extractMeaningfulBullets` 整体下沉至 `collab-render.mjs` 释放 ~20L）。
   - `kit/skills/lib/collab-render.mjs`（L284-350 `truncateAtSemanticBoundary`）：
     - 升级 `collectProtectedInlineSpans(text)` 支持 CommonMark 多反引号 code span 与 Markdown 链接；
     - 新增 `balanceInlineBackticks(piece)`：利用与 `markdown-scan.mjs` 同构的 CommonMark 反引号扫描器定位最后一个未闭合反引号起点 `unclosedIdx`——若 `unclosedIdx > 0` 则回退截取至 `unclosedIdx` 之前并清理尾部悬空标点；若 `unclosedIdx === 0` 则剥除孤立开头反引号；
     - 对 `bestCut` 标点返回路径与硬切返回路径**统一在返回前调用 `balanceInlineBackticks`**，保证任何输入与任意 `maxLen` 均绝不产出未闭合反引号。

4. **生命周期提审同步与新建 Issue 去噪（`master-criteria-sync.mjs` + `flow-context.mjs` + `flow-lifecycle.mjs` + `flow-merge.mjs`）**：
   - `kit/skills/lib/master-criteria-sync.mjs`（L192-201，当前 241L）：加固 `collectMasterIssueCriteriaState` 的 `isSelf` 边界——当 `isSelf && includeSelf !== true` 时，不采信 `implOverlay` 与 `implGraph` 中尚未合入主干的 `finalize` 归档终态（仅按 `mainRoot` 既已合入态判定），根治未合并切片在 `submit` 阶段提前勾上 `1:N` 总控 PRD Issue 条款的问题。
   - 在 `kit/skills/dev-flow/scripts/flow-context.mjs`（当前 541L，余 259L）：
     - 导出单源 `collectMergedArchivedRenames(ledger, terminalFiles = [])`（迁自 `flow-merge.mjs` L65-84，`flow-merge.mjs` 改为导入复用并保留 `const renamedPaths = collectMergedArchivedRenames(ledger, terminalFiles)` 语句以维持 `I_E1_4`）；
     - 新增紧凑辅助 `resolveSilentIssueBackend({ workRoot, mainRoot, gitDir, ledger, overrides })`：优先复用 `overrides._backend`；否则复用 `deriveEffectivePlanRemoteRole`（`plan-sync.mjs`）推导远端角色与目标仓，在 API 远端优先使用 `overrides._ghClient` / `overrides._ghProbe?.client` 否则经 `probeForWrite` 探测（`offline`/`delegated`/无可用 API 客户端时静默返回 `null` 不伪同步），再经 `createTaskBackend` 构造 `{ backend, targetRepo }`；
     - 新增并导出 `syncIssuePlanSummaryOnSubmit({ backend, targetRepo = null, mainRoot, implRoot, ledger, linkedIssues = [], round = 1 })`：
       - 当 `ledger?.planBootstrap === true`、`!backend` 或 `linkedIssues.length === 0` 时直接返回 `{ ok: true, skipped: true }`；
       - 识别 `1:N` 总控 PRD（读取 `ledger.archivedPrdFile ?? ledger.prdFile` 的 Frontmatter，检查 `multi_spec === true` 与 `prdIssueNum`），并与当前切片文档 `sliceFiles = [ledger.archivedSpecFile ?? ledger.specFile, ledger.archivedTodoFile ?? ledger.todoFile, nonMasterPrd].filter(Boolean)` 严格分治：
         - **若目标 `iss` 是 `1:N` 总控 PRD Issue**（对齐 `flow-merge.mjs:164-192`）：调用 `collectMasterIssueCriteriaState({ mainRoot, implRoot: null, masterPrdRel, ledger, taskId: ledger?.taskId ?? null, includeSelf: false })`，以 `files: [masterPrdRel], onlyFiles: true, criteriaOverride, phase: 'submit', round, metaLabel: 'planning', targetIssueNumber: iss` 渲染摘要，绝不覆写总控文档路径与状态，也绝不误勾未合并切片条款；
         - **若目标 `iss` 是切片 Issue**：以 `files: sliceFiles, onlyFiles: true, phase: 'submit', round, metaLabel: 'in-review', targetIssueNumber: iss` 渲染摘要（`onlyFiles: true` 防止 `plan-sync.mjs:250` 回拼旧 `ledger.specFile`/`todoFile`），并传 `renamedPaths = collectMergedArchivedRenames(ledger, sliceFiles)` 调用 `syncIssueSummaryBody(..., { markAllCriteriaDone: false, preserveChecked: true })`；
       - 全程静默更新正文、**不发任何 `[Plan Sync]` 评论**、单点 `try/catch` Fail-Soft 幂等，返回 `{ ok, results }`；
     - 改造 `syncTaskDocsSafe`（L483-536）：
       - 计算 `createdIssueSet`：当 `ledger?.issueBinding?.mode === 'created'` 时收集 `ledger.issueBinding.issues` 中的正整数编号集合；
       - 将 `targetSyncIssues` 拆分为 `createdOnlyIssues`（命中 `createdIssueSet`）与 `backfillIssues`（既有旧单）；
       - 将 `targetSyncIssues` 重赋值为 `backfillIssues`，**保留 L512 精确锚点 `if (targetSyncIssues.length > 0 && postFiles.length > 0 && !overrides.skipPlanBackfill) {`**（维持 `I416` 零漂移），确保仅既有旧 Issue 发送 `[Plan Sync] 规划摘要补录` 评论；
       - 对 `createdOnlyIssues`（且 `!overrides.skipPlanBackfill && postFiles.length > 0`），经 `resolveSilentIssueBackend` 构造后端（不可用时 Fail-Soft 跳过），逐单调用 `collectPlanSummaryMeta({ repoRoot: workRoot, mainRoot, ledger, files: postFiles, onlyFiles: true, phase: 'init', round: 0, metaLabel: 'planning', targetIssueNumber: iss })` + `syncIssueSummaryBody` 静默刷新 `renamedPaths` 与 4 行 `pf:plan-summary` 状态栏（**0 条多余补录评论**）。
   - 在 `kit/skills/dev-flow/scripts/flow-lifecycle.mjs`（当前 774L，余 26L）：
     - 在 `handleSubmit` 仅增两处调用：① `postLocalLifecycleComments`（L546-573，天然复用 `localBackend` 覆盖 `local-only` 与 `isGenericGit`）；② 远端首次提审与返工更新公共后置点（L746，复用 `backend`），总共净增 <= 4L（`774L -> 778L`，稳守 `<= 780L`）。

### 数据与状态变更

- 本次不涉及任务账本 Schema 或持久化文件格式变更（直接复用既有 `ledger.issueBinding` 与 `ledger.archivedDocRenames` 字段，`evidence.json` 本地附件路径字段结构保持不变）。

### 异常、回退与安全边界

- **外发硬熔断 vs 同步 Fail-Soft 分层**：
  - 隐私与结构不变量校验（`assertWellFormedMarkdownBody`）在三大写出口属于**硬阻断**（抛出 `BLOCKED_MALFORMED_MARKDOWN_BODY`，退出码 `EXIT.FACT`），绝不静默放行宿主机绝对路径或畸形 Markdown；
  - `submit` 阶段刷新 Issue 状态栏（`syncIssuePlanSummaryOnSubmit`）与新建单静默更新正文属于**Fail-Soft 幂等增强**，`offline`/`delegated`/网络抖动或权限受限时静默降级、绝不阻塞 `submit` 或 `start` 主流程。
- **防误伤边界核验**：
  - `findHostAbsolutePathLeaks` 零豁免拦截当前宿主机 `os.homedir()`，跨平台正则通过负向回顾排除 URL 路径（如 `https://example.com/home/a/b`）与无前导斜杠的相对路径段，同时要求具体非占位路径段（放行 `C:/Users/...`、`/tmp/...` 等文档占位写法），并在代码围栏内放行不命中当前 `homedir()` 的跨平台占位示例；
  - 结构不变量 (b)/(c)/(d) 先经 `stripHtmlCommentsOutsideFences` 隔离 `<!-- pf-state:... -->` JSON，CommonMark 任意长度配对与 `\` 转义规则放行 `` ``a`\n`b`` ``，双列表规则排除 `- - -` 分隔线；
  - 全部改动实施后须跑通存量 `fixtures.mjs`、`verify-injections.mjs` 与 `e2e-zip-harness.mjs` 实证零误报。
- **800L 与 SCC 护栏**：关键紧余量文件（`flow-inspect.mjs` 797L 不改、`plan-sync.mjs` 786L 不改、`pr-template-hydrate.mjs` 784L <= +4L、`flow-lifecycle.mjs` 774L <= +4L、`local-issues.mjs` 752L <= +8L）均有严格预算上限与下沉预案（`pr-template-hydrate.mjs` 超 792L 即下沉 `extractMeaningfulBullets` 至 `collab-render.mjs`）。

### 实现顺序

1. **L1 纯函数与脱敏/不变量内核**：先落地 `empirical-artifacts.mjs`（`formatPublicArtifactPath` + `formatArtifactEvidenceLines`）、`markdown-scan.mjs`（`findHostAbsolutePathLeaks` + HTML 注释预处理 + 4 条不变量升级）、`collab-render.mjs`（`truncateAtSemanticBoundary` 反引号配平）与 `master-criteria-sync.mjs`（`isSelf && !includeSelf` 终态隔离）。
2. **渲染畸形根治与本地写出口对齐**：改造 `issue-quality.mjs`、`issue-template-hydrate.mjs`、`pr-template-hydrate.mjs`、`review-ledger.mjs`、`local-issues.mjs`。
3. **生命周期同步与新建单去噪**：改造 `flow-context.mjs`（`collectMergedArchivedRenames`、`resolveSilentIssueBackend`、`syncIssuePlanSummaryOnSubmit`、`syncTaskDocsSafe` 区分新建/旧单）、`flow-lifecycle.mjs`、`flow-merge.mjs`。
4. **套件同步、全链路逐阶回读门禁与全量验收**：执行 `node scripts/equip.mjs .`；新增 `scripts/dev/fixtures-collab-invariants.mjs`，更新 `scripts/dev/fixtures-collab-lifecycle.mjs`、`scripts/dev/injections-data-collab-lifecycle.mjs` 与 `scripts/dev/e2e-scenarios-lifecycle.mjs`；全量运行 `preflight`、`fixtures`、`verify-injections`、`e2e-zip-harness` 与 `merge-gate`。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 源头脱敏 + 单出口四不变量硬拦 + 静默 `syncIssueSummaryBody`（已选） | 在 `empirical-artifacts` 源头收敛公开名，在 `markdown-scan` 单出口强拦四不变量，在 `submit` 静默分治刷新切片与总控 Issue 正文且在 `syncTaskDocsSafe` 抑制新建单补录评论 | 治本不贴局部正则补丁；不增噪音评论；不自锁规范占位写法；零修改紧余量 `flow-inspect.mjs`/`plan-sync.mjs`；单源复用 `containsHomedirLeak` 与 `syncIssueSummaryBody` | 若未来需要把脱敏策略按租户配置为可开关白名单，可在 `assertWellFormedMarkdownBody` 增加显式 `options` 扩展 |
| 在外发写出口用正则自动替换宿主机路径与自动补全反引号（备选） | 写出口拦截前直接做字符串修补并静默放行 | 掩盖上游渲染源头缺陷，可能误篡改用户合法正文语义，且无法倒逼上游与单测暴露真实漏洞 | 仅当接入不可控外部第三方文本直传且无法改造上游源头时才考虑前置显式 sanitizer |
| `submit` 阶段直接调用 `syncPlanPhaseToBackend({ phase: 'submit' })`（备选） | 在 `plan-sync.mjs` 新增 `submit` phase 并走全量评论+标签+正文同步 | 会与 `flow submit` 自有的 `### 提交待审` 评论重复刷屏，且撑爆当前 786L 的 `plan-sync.mjs` | 若未来取消 `flow submit` 独立 Issue 评论、将所有状态评论收敛到单一 `plan-sync` 引擎时可合并 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/empirical-artifacts.mjs` | 修改 | 新增导出 `formatPublicArtifactPath`；`formatArtifactEvidenceLines` 对外仅暴露安全 basename（仓外路径脱敏） | PR 实证表、提审/审查评论附件渲染 |
| `kit/skills/dev-review/scripts/review-ledger.mjs` | 修改 | L406 `artifactText` 改调 `formatPublicArtifactPath` | `review-pack record` 实证摘要与评论 |
| `kit/skills/lib/markdown-scan.mjs` | 修改 | 导入 `containsHomedirLeak`；新增 `findHostAbsolutePathLeaks`（非占位具体段匹配）；`assertWellFormedMarkdownBody` 剥离围栏外 HTML 注释后强校 4 条不变量 | 全 5 平台、GitHub 与本地工单写出口 |
| `kit/skills/lib/local-issues.mjs` | 修改 | 6 处写入口接入 `normalizeEscapedNewlinesSafe` + `assertWellFormedMarkdownBody` | `local-only` 与 `generic-git` 本地工单及评论 |
| `kit/skills/lib/issue-quality.mjs` | 修改 | `extractPlanDocContext` 剥离已有列表前缀再归一化输出 `outOfScope` | `flow start` / `flow issue create` 自动建单 |
| `kit/skills/lib/issue-template-hydrate.mjs` | 修改 | 新增 `normalizeBulletLines` 清洗列表节双横杠前缀（排除 `- - -` 分隔线） | 所有模板与兜底 Issue 正文水合 |
| `kit/skills/lib/pr-template-hydrate.mjs` | 修改 | `extractMeaningfulBullets` 跳过以冒号结尾无正文的空父标题行 | PR 变更摘要与改动理由提取 |
| `kit/skills/lib/collab-render.mjs` | 修改 | `truncateAtSemanticBoundary` 多反引号保护与全返回路径反引号配平 | PR 摘要、评论与各截断调用方 |
| `kit/skills/lib/master-criteria-sync.mjs` | 修改 | L192-201 在 `isSelf && includeSelf !== true` 时不采信 `implOverlay`/`implGraph` 归档终态 | `1:N` 总控 PRD Issue 进度聚合 |
| `kit/skills/dev-flow/scripts/flow-context.mjs` | 修改 | 导出 `collectMergedArchivedRenames`、`syncIssuePlanSummaryOnSubmit`；新增 `resolveSilentIssueBackend`；`syncTaskDocsSafe` 抑制新建单补录评论并静默刷新正文 | `flow start`、`flow submit`、`flow merge` |
| `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` | 修改 | `handleSubmit` 在 `postLocalLifecycleComments` 与远端公共点调用 `syncIssuePlanSummaryOnSubmit`（净增 <= 4L） | `flow submit` 提审与返工更新 |
| `kit/skills/dev-flow/scripts/flow-merge.mjs` | 修改 | 改为从 `flow-context.mjs` 导入 `collectMergedArchivedRenames`（保留 `I_E1_4`） | `flow merge` 归档路径刷新 |
| `.agents/skills/**` | 修改 | 运行 `node scripts/equip.mjs .` 同步内置套件副本 | 本仓本地研发技能运行态 |
| `scripts/dev/fixtures-collab-invariants.mjs (new)` | 新增 | E3 全部正反双向单测（C1–C5）与全生命周期逐阶回读 E2E 集成测试（C6） | `node scripts/dev/fixtures.mjs` |
| `scripts/dev/fixtures-collab-lifecycle.mjs` | 修改 | 联动注册 E3 回归用例并保持 `<= 800` 行 | `node scripts/dev/fixtures.mjs` |
| `scripts/dev/injections-data-collab-lifecycle.mjs` | 修改 | 追加 `I_E3_1`–`I_E3_6` 故障注入集 | `node scripts/dev/verify-injections.mjs` |
| `scripts/dev/e2e-scenarios-lifecycle.mjs` | 修改 | `runScenarioJ` 补齐真包本地工单与评论 `assertWellFormedMarkdownBody` 回读校验 | `node scripts/dev/e2e-zip-harness.mjs` |

- **对外可见的变化**：
  - PR 实证表与审查评论中仓外附件路径收敛为纯安全 basename（不再出现宿主机盘符、用户名或临时目录绝对路径）；
  - 全 5 平台、GitHub 与本地工单写出口在正文/评论违反 4 条结构与隐私不变量时确定性抛出 `BLOCKED_MALFORMED_MARKDOWN_BODY`（`exitCode=3`）；
  - `flow start` 自动新建 Issue 不再产生多余 `[Plan Sync] 规划摘要补录` 评论；`flow submit` 后关联切片 Issue 正文立即刷新最新验收勾选与归档路径。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；若 `preflight` 核对 `docs/TDD.md` 或 `docs/feature-map.json` 提示同步则同提交补齐。

## 五、冻结的验收标准

> 动手改代码前冻结；实现期间不顺手删减或放宽标准。每条必须能由一条命令或断言实证。

- [x] C1: `kit/skills/lib/empirical-artifacts.mjs` 导出 `formatPublicArtifactPath` 并在 `formatArtifactEvidenceLines` 与 `kit/skills/dev-review/scripts/review-ledger.mjs`（L406 `artifactText`）统一复用：仓外 Windows/POSIX 路径（含 `C:/Users/...`、`C:/WINDOWS/TEMP/...`、`/Users/...`、`/home/...`、`/tmp/...` 等真实宿主机绝对路径）在公开实证表与审查评论中一律收敛为安全 basename，仓内相对路径保持原样，`evidence.json` 仍保留完整本地路径用于文件校验；由 `node scripts/dev/fixtures.mjs --only "[E3-C1]"` 验证通过。
- [x] C2: `kit/skills/lib/markdown-scan.mjs` 导出 `findHostAbsolutePathLeaks` 并升级 `assertWellFormedMarkdownBody` 强校 4 条不变量（复用 `git-core.mjs:containsHomedirLeak` 全文零豁免 + 围栏外具体非占位段跨平台宿主机路径硬拦、剥离围栏外 HTML 注释后校零双列表前缀 `- - `、零未闭合行内反引号、零围栏外字面量 `\n` 泄漏且 `<details>` 与代码围栏成对闭合），全量覆盖 `platform-providers.mjs`、`github-client.mjs` 与 `local-issues.mjs` 全部写入口，违背抛出 `BLOCKED_MALFORMED_MARKDOWN_BODY`（`EXIT.FACT`），且对纯占位写法（`C:/Users/...`、`/tmp/...`）、`<!-- pf-state:... -->` 注释 JSON、`` ``a`\n`b`` ``、转义 `` \` ``、`- - -` 分隔线、围栏内跨平台占位示例路径与 URL 路径零误报；由 `node scripts/dev/fixtures.mjs --only "[E3-C2]"` 验证通过。
- [x] C3: `issue-quality.mjs` 与 `issue-template-hydrate.mjs` 彻底消除 `## 不在本次范围` 等列表节 `- - ` 双横杠（且放行 `- - -` 分隔线）；`pr-template-hydrate.mjs`（`extractMeaningfulBullets`）跳过以冒号结尾无正文的空父标题 bullet（如 `**要改什么**：`、`**实际验证命令与结果**：`）；`collab-render.mjs`（`truncateAtSemanticBoundary`）在多反引号、首字符反引号、标点截断与硬切全部路径保证绝不遗留未闭合反引号；由 `node scripts/dev/fixtures.mjs --only "[E3-C3]"` 验证通过。
- [x] C4: `flow-context.mjs` 导出共享 `collectMergedArchivedRenames` 与 Fail-Soft 幂等 `syncIssuePlanSummaryOnSubmit`（切片单显式 `onlyFiles: true`，`1:N` 总控 PRD 单对齐 `flow-merge.mjs` 仅聚合 `mainRoot` 已合入态且配合 `master-criteria-sync.mjs:192-201` 加固 `isSelf && !includeSelf`），`flow-lifecycle.mjs` 的 `handleSubmit` 经 `postLocalLifecycleComments` 与远端公共点统一调用，提审后关联切片 Issue 正文立即刷新 `SPEC`/`Todo` 状态、验收进度勾选与 `docs/archive/...` 归档路径且不发多余 `[Plan Sync]` 评论，重复提审无变更零冗余写回，`1:N` 总控 PRD Issue 不被单切片覆写摘要且不误勾未合并切片条款；由 `node scripts/dev/fixtures.mjs --only "[E3-C4]"` 验证通过。
- [x] C5: `flow-context.mjs` 的 `syncTaskDocsSafe` 区分新建与既有旧单：`flow start` 自动新建且正文已完整水合规划的 Issue（`issueBinding.mode === 'created'`）0 条 `[Plan Sync] 规划摘要补录` 评论，并经 `resolveSilentIssueBackend`（复用 `deriveEffectivePlanRemoteRole` + `probeForWrite` + `createTaskBackend`，`offline`/`delegated` 静默跳过）静默调用 `syncIssueSummaryBody` 刷新重命名路径与 4 行 `pf:plan-summary` 状态栏；绑定既有旧单（`flow start --issue <N>` / `doc-plan link --issue <N>`）仍正常发送 1 条补录评论并保留 `I416` 锚点；由 `node scripts/dev/fixtures.mjs --only "[E3-C5]"` 与 `node scripts/dev/fixtures.mjs --only "trace-sync-C1b"` 验证通过。
- [x] C6: `scripts/dev/fixtures-collab-invariants.mjs`（及 `fixtures-collab-lifecycle.mjs` 入口与 `e2e-scenarios-lifecycle.mjs` 真包回读校验）落地真实全生命周期逐阶回读集成测试，串联 `doc-plan init -> approve -> flow start (auto-create vs pre-existing) -> claim -> finalize -> verify (--artifact 仓外临时 PNG) -> submit -> review-pack record (--artifact 仓外临时 PNG) -> flow merge`，每步回读 Issue 正文、PR 正文与全部评论均通过 `assertWellFormedMarkdownBody`，并断言 0 宿主机绝对路径泄漏、0 `- - `、0 未闭合反引号、0 空父标题 bullet、0 自指 PR URL、0 重复附件表、新建单 0 条 `plan-backfill`、`submit` 后 Issue 立即同步勾选与归档路径；由 `node scripts/dev/fixtures.mjs --only "[E3-C6]"` 与 `node scripts/dev/e2e-zip-harness.mjs` 验证通过。
- [x] C7: `node scripts/equip.mjs . --check` 退出码 0；全仓产品 `.mjs` 与变更测试文件严格 `<= 800` 行、`SCC = 0`、零第三方依赖、零 `MULTI_FORGE_CORE_RE` 违规；全量门禁 `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/verify-injections.mjs --jobs 4`、`node scripts/dev/e2e-zip-harness.mjs`、`node scripts/dev/merge-gate.mjs` 全部退出码 0。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；全部改动位于 `kit/`、`scripts/dev/` 与 `.agents/skills/` 同步副本，无不可逆持久化数据迁移，出问题时可直接 `git revert <mergeCommit>` 并重跑 `node scripts/equip.mjs . && node scripts/dev/merge-gate.mjs` 完整回退。
- **高风险路径**：触碰 `kit/` 高风险路径（`markdown-scan.mjs`、`empirical-artifacts.mjs`、`local-issues.mjs`、`issue-template-hydrate.mjs`、`pr-template-hydrate.mjs`、`collab-render.mjs`、`master-criteria-sync.mjs`、`flow-context.mjs`、`flow-lifecycle.mjs`、`review-ledger.mjs`），任何过严正则可能导致合法 PR/Issue 写回被误拦，任何过松正则会导致隐私路径漏网；须经独立审查与两阶段故障注入闭环核验。
- **故障注入预演**：复用 `scripts/dev/verify-injections.mjs --jobs 4` 与 `scripts/dev/injections-data-collab-lifecycle.mjs`，新增 6 条确定性注入（`I_E3_1` 绕过 `formatPublicArtifactPath` 仓外脱敏、`I_E3_2` 绕过 `assertWellFormedMarkdownBody` 四不变量之一、`I_E3_3` 绕过 `local-issues.mjs` 写出口校验、`I_E3_4` 破坏 `issue-quality.mjs` / `truncateAtSemanticBoundary` 反引号配平、`I_E3_5` 绕过 `handleSubmit` 的 `syncIssuePlanSummaryOnSubmit`、`I_E3_6` 绕过 `syncTaskDocsSafe` 新建单 `plan-backfill` 过滤），确保每条注入均被对应 E3 夹具精准抓红且还原后全绿。

## 澄清与补充记录

- 已吸纳 Round 1 独立 Critique（`crit-slice-e3-r1`）全部 3 项 Must Fix 与 3 项 Should Fix：
  - MF-1：收紧 `findHostAbsolutePathLeaks` 跨平台正则为非占位具体段匹配（放行 `C:/Users/...`、`/tmp/...` 等文档占位写法防自锁，仍零豁免硬拦真实 `os.homedir()` 与真实路径），并对不变量 (b)/(c)/(d) 先经 `stripHtmlCommentsOutsideFences` 隔离 `<!-- pf-state:... -->` JSON；
  - MF-2：`syncIssuePlanSummaryOnSubmit` 分治切片 Issue（显式 `onlyFiles: true`）与 `1:N` 总控 PRD Issue（对齐 `flow-merge.mjs:164-192` 仅聚合 `mainRoot` 已合入态），并同步加固 `master-criteria-sync.mjs:192-201` 的 `isSelf && includeSelf !== true` 隔离；
  - MF-3：明确 `flow-context.mjs` `resolveSilentIssueBackend`（`deriveEffectivePlanRemoteRole` + `probeForWrite` + `createTaskBackend`）供 `syncTaskDocsSafe` 静默刷新新建单正文；
  - SF1–SF3：`flow-lifecycle.mjs` 仅 2 处挂载（`postLocalLifecycleComments` + L746，净增 <= 4L）；`normalizeBulletLines` 排除 `- - -` 分隔线；修正 SPEC 外层双反引号排版。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `PRD`/`Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：按 C1–C7 全量落盘 `formatPublicArtifactPath` 脱敏、`findHostAbsolutePathLeaks` 与 `assertWellFormedMarkdownBody` 四不变量硬拦（覆盖五平台/GitHub/本地工单三写出口）、`issue-quality`/`issue-template-hydrate`/`pr-template-hydrate`/`collab-render` 渲染畸形根治、`master-criteria-sync` 与 `flow-context`/`flow-lifecycle`/`flow-merge` 提审态分治静默同步及新建单 `plan-backfill` 去噪，并补齐 `fixtures-collab-invariants.mjs`、`I_E3_1`–`I_E3_6` 与真包 Scenario J 回读门禁。
- **与草案的差异**：`stripHtmlCommentsOutsideFences` 同步升级为行内反引号感知，防止行内代码字面量 `` `<!-- pf-state:... -->` `` 被剥离破坏反引号配平；`syncIssuePlanSummaryOnSubmit` 增加 `collectMergedSliceCriteria` 合并 SPEC 与 Todo 勾选态以正确反映 Todo 实勾进度。
- **关联同步文件**：`.agents/skills/**`（`equip.mjs .` 字节一致）、`docs/TDD.md`。
