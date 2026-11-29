---
kind: spec
title: PR动态场景自查与跨平台富链接工单关联
status: implemented
tier: L3
created: 2026-11-30
updated: 2026-11-30
issue: 284
pr: null
branch: feat/dynamic-pr-selfcheck-and-rich-issue-links
owner: plan-slice-e8
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=crit-slice-e8-r2, round=1, sha=45832e532689, summary=Round 2 独立只读内审通过：MF-1(I_E1_5/I_CS7迁移与I414保签联跑)、MF-2(5平台URL/自建GitLab/SSH端口隔离/Gitee ident降级)、MF-3(E3标题全量清洗与含点多段slug)、MF-4(13前缀无嵌套/围栏感知合并/复合条款安全优先/visualView合并)、MF-5(claim+merge全透传/<=800L/SCC=0/零E6E7重叠)全部核实闭环，audit与critique-scope均为0错，Must Fix=0。)"
related_prd: null
related_todo: ../todo/261130-issue284-dynamic-pr-selfcheck-and-rich-issue-links-todo.md
high_risk_paths: [kit/]
---

# PR动态场景自查与跨平台富链接工单关联 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块重构、接口/契约变更或高风险改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / Issue / PR | `feat/dynamic-pr-selfcheck-and-rich-issue-links` / #284 / 未关联 |
| 负责人 / 内审状态 | plan-slice-e8 / `passed` |
| 规划态 | `autonomous`（按仓内既有最佳模式与任务契约自主定案，零未决待拍板项） |
| 关联 PRD / Todo | 无 / `docs/archive/todo/261130-issue284-dynamic-pr-selfcheck-and-rich-issue-links-todo.md` |

- **变更一句话**：将 PR/MR `## 自查` 从静态勾选改为「目标仓真实能力 + 三轴正交策略与实证」动态投影（下沉至独立叶模块 `kit/skills/lib/pr-selfcheck.mjs (new)` 消除 800 行红线与重复追加风险），并在 `kit/skills/lib/platform-registry.mjs` 声明 5 平台 Web URL 规则，与 `pr-selfcheck.mjs (new)` 单源富链接清洗原语配合，让 PR 正文与全生命周期评论展示带安全清洗标题与可点击 URL 的工单引用且 100% 保留原生自动关单语义。

## 系统变更全景

```mermaid
flowchart LR
  Repo["目标仓能力探测"] --> SC["pr-selfcheck"]
  Axes["三轴策略与实证"] --> SC
  Reg["平台注册表单源"] --> Link["富链接清洗原语"]
  Meta["账本与文档标题"] --> Link
  SC --> PR["PR模板正文渲染"]
  Link --> PR
  Link --> Cmt["评论双端渲染"]
  PR --> Gate["夹具与注入复验"]
  Cmt --> Gate
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/pr-selfcheck.mjs (new)` | 新增 | 独立 L2 叶模块（约 340L，零第三方依赖、`SCC = 0`、不导入 `local-issues.mjs`、零非 GitHub 平台字面量）：目标仓能力探测、三轴动态自查投影与复合条款守卫、无模板兜底自查、围栏感知幂等合并，以及 E3 卫生清洗 `sanitizeRichIssueTitle`、`formatRichIssueRef`、`formatRichIssueRefList` 与 `resolveIssueLinkMetadata` |
| `kit/skills/lib/pr-template-hydrate.mjs` | 改造 | 下沉自查重写与合并逻辑委托至 `kit/skills/lib/pr-selfcheck.mjs (new)`（行体积由 792L 降至约 640L），`buildVisualEvidenceView` 合并 `policy?.visualFilesChanged`，注入 `getLocalIssue` 回调组装富链接工单行，升级 `dedupRawBodyIssueRefs` 支持多段群组 slug 与富链接尾缀 |
| `kit/skills/lib/platform-registry.mjs` | 改造 | 在 `MULTI_FORGE_CORE_RE` 白名单内核仅增极简 5 平台字段声明与 `buildIssueWebUrl`（643L 增至约 695L，稳守 `<= 800L`），区分官方/自建 GitLab 路径、绝不继承 SSH 端口、兼容 Gitee `ident` |
| `kit/skills/lib/platform.mjs`、`scripts/lib/platform/index.mjs` | 改造 | 单源重导出 `buildIssueWebUrl`（`platform.mjs` 787L -> 788L、`index.mjs` 764L -> 766L，均 `<= 800L`） |
| `kit/skills/lib/github-parse.mjs` | 改造 | `parseBodyRelations` 截断 ` — ` / `（` / `;` / 句末 `. ` 前保留含 `.` 与多段群组 slug（如 `my.org/my.repo#279`、`group/sub/repo#N`），并阻断富链接标题内 `#M` 污染关单号 |
| `kit/skills/lib/doc-comments.mjs`、`kit/skills/lib/review-comment-render.mjs` | 改造 | 导入 `pr-selfcheck.mjs (new)` 的 `formatRichIssueRefList` 单源渲染 PR 侧评论 `- **关联 Issue**：...`，缺上下文时向后兼容输出 `#N` |
| `kit/skills/dev-flow/scripts/flow-context.mjs`、`kit/skills/lib/collab-sync.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs`、`kit/skills/dev-review/scripts/review-sync.mjs`、`kit/skills/lib/task-backend.mjs` | 改造 | `buildTargetRepoContext` 透出 `host` / `targetUrl` / `repoSlug`；各生命周期入口（含 `flow-merge-claim.mjs` L430/L557、`flow-merge.mjs` L620/L646）透传 `remoteTarget` 与 `ledger.issueContext`；`flow-lifecycle.mjs` L738 参数追加末尾保 `I414` 且严守 `<= 800L` |
| `scripts/dev/injections-data-collab-lifecycle.mjs`、`scripts/dev/injections-data-collab-sync.mjs` | 改造 | 将原锚定 `pr-template-hydrate.mjs` 的既有注入 `I_E1_5` 与 `I_CS7` 同步迁至 `kit/skills/lib/pr-selfcheck.mjs (new)`（含 `alsoDropIn`） |
| `docs/feature-map.json`、`docs/TDD.md` | 同步 | 登记新建核心叶模块 `kit/skills/lib/pr-selfcheck.mjs (new)` 至特征模块索引与 L2 架构说明 |
| `scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs (new)`、`scripts/dev/injections-data-dynamic-selfcheck.mjs (new)` | 新增 | 经自动发现注册的全场景正反双向行为断言与 4 条故障注入复验（`I1281`–`I1284`） |

## 一、背景与边界声明

- **要改什么**：
  1. **根治 PR/MR `## 自查` 静态失真与多轮重复隐患**：当前 `kit/skills/lib/pr-template-hydrate.mjs`（792L）的 `updateChecklistByEvidence` 只做简单 `[ ]` 到 `[x]` 切换，无法按目标仓真实能力（双语 README、TDD、CHANGELOG、`smoke-verify: none`）与当次三轴策略（`docsOnly`、Case 1/2、`visualCheckRequired`、`faultInjectionRequired`、`one-way`）动态裁决或追加自查项；`buildVisualEvidenceView` 未合并 `policy?.visualFilesChanged`；`mergeSelfCheckSection` 未做代码围栏感知；无模板兜底正文缺失 `## 自查`。
  2. **根治关联 Issue 干瘪编号与跨平台 URL/卫生边界**：当前 PR 正文与 4 类评论仅输出裸 `Fixes #N` 或 `#N`，缺少清洗后的标题与跨 5 平台可点击链接；自建旧版 GitLab CE 10.3.2 路径、SSH 端口过滤、Gitee 字母数字 `ident`、外部标题宿主机路径/孤立反引号/控制字符及含 `.` 跨仓 slug 解析均需系统兜底。
- **不改什么**：
  - 不修改 `PR_SECTION_TITLES` 7 项分节标题契约，不改动 `.github/pull_request_template.md`、`templates/pull-request-template.md` 与 `kit/skills/lib/collab-render.mjs`（现 771L）；
  - 不修改 `REQUIRED_PROVIDER_METHODS` 既有 4 方法签名；
  - 不覆盖棕地项目自定义 PR 模板中的团队手写业务项与人工已勾选 `[x]` 项，不触碰 `## 自查` 节外或围栏代码块内的复选框；
  - **与并行切片 E6/E7 严格物理隔离**：严禁触碰 E6 文件（`scripts/dev/merge-gate.mjs`、`scripts/dev/fixtures.mjs`、`scripts/dev/fixtures-helpers.mjs`、`scripts/dev/verify-injections.mjs`、`.github/workflows/check.yml`）与 E7 文件（`kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/static-evidence.mjs`、`kit/skills/lib/static-evidence-erd.mjs`、`kit/skills/lib/static-evidence-extractors.mjs`、`kit/skills/lib/visual-router.mjs`、`kit/skills/lib/visual-layout.mjs`、`kit/skills/lib/visual-render.mjs`）。
- **本期不做**：
  - 不在 PR 正文或评论渲染路径发起远端 HTTP/CLI 网络拉取（零慢网络依赖）；
  - 不改动 Issue 模板渲染（`kit/skills/lib/issue-template-hydrate.mjs`）或架构可视化图；
  - 不引入第三方依赖或特定 AI 宿主绑定。
- **复用既有模块**：
  - `kit/skills/lib/workflow-policy.mjs` 三轴策略输出（`riskTier`、`visualCheckRequired`、`faultInjectionRequired`、`oneWayBoundaryHits`、`visualFilesChanged`、`runtimeFilesTouched`、`smokeExplicitNone`）；
  - `kit/skills/lib/profile.mjs`（`parseAgentsProfile`、`isProfileExplicitNone`）；
  - `kit/skills/lib/markdown-scan.mjs`（`scanLines`、`splitSections`、`findHostAbsolutePathLeaks`）与 `kit/skills/lib/git-core.mjs`（`containsHomedirLeak`）；
  - `kit/skills/lib/collab-render.mjs`（`truncateAtSemanticBoundary`）；
  - `kit/skills/lib/platform-registry.mjs`（`getHostingProvider`、`resolveRemoteTarget`）、`kit/skills/lib/git-fast.mjs`（`readGitConfigFast`）与 `kit/skills/lib/local-issues.mjs`（`getLocalIssue`，经 `pr-template-hydrate.mjs` 回调注入 `pr-selfcheck.mjs (new)` 以避免与 `local-issues.mjs -> doc-comments.mjs` 成环）；
  - `scripts/dev/fixtures.mjs` 与 `scripts/dev/injections-data.mjs` 按前缀自动发现机制。
- **架构基线关系**：完全对齐 `docs/TDD.md` 四层单向依赖与 `arch-rules`（`kit/** -> scripts/dev/**, kit/** -> scripts/lib/**`）。`pr-selfcheck.mjs (new)` 位于 L2，仅依赖 L1（`git-core`/`git`/`git-fast`/`markdown-scan`）与无环 L2 节点（`collab-render`/`doc-frontmatter`/`platform-registry`/`profile`），绝不导入 `local-issues.mjs`、`doc-comments.mjs` 或 `pr-template-hydrate.mjs`，确保 `local-issues.mjs -> doc-comments.mjs -> pr-selfcheck.mjs (new)` 严格有向无环（`SCC = 0`）；所有非 GitHub 平台方言字面量仅存于 `MULTI_FORGE_CORE_RE` 白名单 `kit/skills/lib/platform-registry.mjs`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **托管平台注册表极简声明与 `buildIssueWebUrl`（`kit/skills/lib/platform-registry.mjs`，稳守 `<= 800L`）**：
   - 在 5 个内置适配器对象新增只读字段，`GENERIC_GIT_PROVIDER` 置 `null`，`registerHostingProvider` 提供向后兼容默认：
     - `defaultWebHost`：`github`=`'github.com'`、`gitlab`=`'gitlab.com'`、`gitcode`=`'gitcode.com'`、`gitee`=`'gitee.com'`、`gitea`=`'codeberg.org'`、`generic-git`=`null`；
     - `issueWebPathSegment`：`gitlab`=`'/-/issues/'`，其余 4 平台均为 `'/issues/'`，`generic-git`=`null`；
     - `selfHostedIssueWebPathSegment`：`gitlab`=`'/issues/'`（兼容自建旧版 GitLab CE 10.3.2 返回 200，12.7+ 自动 301 重定向至 `/-/issues/N`），其余为 `null`；
     - `supportsAlphanumericIssueId`：`gitee`=`true`，其余为 `false`；
     - `closingKeyword`：默认 `'Fixes'`。
   - 仅新增导出 `buildIssueWebUrl({ providerId, repoSlug, targetRepo, number, ident, host, port, targetUrl, apiBaseUrl, explicitUrl })`（同步在 `kit/skills/lib/platform.mjs` 与 `scripts/lib/platform/index.mjs` 重导出，严格控制体积）：
     - `explicitUrl` 始终最高优先级：若为合法 `https?://`（排除 `local-issue://` 等非 Web 协议），经空白与 `(`/`)`/`<`/`>` 百分号编码后原样返回；
     - 否则要求 `provider` 已注册、非 `generic-git` 且具备 `issueWebPathSegment` 与非空 `repoSlug`（支持多级群组 `group/sub/repo` 与含点号仓库 slug 如 `my.org/my.repo#279`）；
     - **Gitee `ident` 精确边界**：当 `provider.supportsAlphanumericIssueId === true` 时，若提供合法字母数字 `ident`（`/^[A-Za-z0-9_-]{3,24}$/`）则拼 `${pathSeg}${ident}`；若既无 `explicitUrl` 又无 `ident` 则返回 `null`（优雅降级为 `Fixes #N（标题）` 或 `Fixes #N`，绝不合成 404 假数字链接）；其余平台要求正整数 `number`；
     - **主机、端口与协议安全（对齐 `platform-registry.mjs:538-540`）**：主机优先级为 `host` > `extractHostAndPath(targetUrl)` > `apiBaseUrl` 主机 > `provider.defaultWebHost`（去除 `www.`/`ssh.`/`api.`）；仅当 `targetUrl` 以 `http(s)://` 开头时才继承显式 `port`，**绝不继承 `ssh://` 端口（如 `:2222`）**；仅当 `isLanHost(cleanHost)` 且 `targetUrl` 为 `http://` 时用 `http`，其余固定 `https`；非 `provider.defaultWebHost` 且定义了 `selfHostedIssueWebPathSegment` 时切用 `/issues/`。

2. **富链接 E3 卫生清洗与单源格式化（`kit/skills/lib/pr-selfcheck.mjs (new)`）**：
   - 导出 `sanitizeRichIssueTitle(rawTitle, { maxTitleLen = 80 } = {})`：
     - 剥除 ASCII 控制字符，将真实换行/制表符及字面量 `\n`/`\r` 折叠为空格；
     - 剥除 HTML 注释起止标记（`<!--`/`-->`）、`<details>`/`</details>`/`<summary>` 标签与折叠标题标记（`## `），将 `[`/`]` 转为 `【`/`】`、`|` 转为安全分隔；
     - 调用 `containsHomedirLeak` 与 `findHostAbsolutePathLeaks` 核查宿主机路径泄漏：命中时按段脱敏；若脱敏后仍命中泄漏或为空则安全丢弃标题返回 `''`（降级为 URL-only 或 `#N`，绝不触发 `BLOCKED_MALFORMED_MARKDOWN_BODY`）；
     - **无论长短一律执行行内反引号配平**（克服 `truncateAtSemanticBoundary` 短串早退不配平的问题），超长时先经 `truncateAtSemanticBoundary(text, maxTitleLen)` 再做二次反引号配平。
   - 导出 `formatRichIssueRef({ number, ident, title, url, providerId, repoSlug, targetRepo, host, port, targetUrl, apiBaseUrl, keyword, crossRepoSlug, maxTitleLen = 80 })` 与 `formatRichIssueRefList(issues, opts)`：
     - 原生关单引用严格裸写：跨仓（`crossRepoSlug` 非空）调用 `provider?.formatIssueRef(crossRepoSlug, n) ?? '${crossRepoSlug}#${n}'`，同仓输出 `#${n}`（支持 Gitee `ident` 原生 token `#${ident}` 若非正整数），前缀 `${keyword} ${rawToken}`，严禁将 `#N` 放进 `[...]`；
     - 调用 `buildIssueWebUrl` 构造 URL 并对 `(`/`)`/空白编码；
     - 四态降级输出：① 有安全标题 + 有 URL -> `${prefix} — [${safeTitle}](${webUrl})`；② 无标题 + 有 URL -> `${prefix} — ${webUrl}`；③ 有安全标题 + 无 URL -> `${prefix}（${safeTitle}）`；④ 无标题 + 无 URL -> `${prefix}`。

3. **目标仓能力探测、三轴动态自查与围栏感知幂等合并（`kit/skills/lib/pr-selfcheck.mjs (new)`）**：
   - 导出 `probeRepoSelfCheckCapabilities(repoRoot, { profile, policy } = {})`：只读同步探测 `hasReadme`、`readmeVariants`、`hasBilingualReadme`（根级 `README*.md >= 2`）、`hasTdd`（`docs/TDD.md`）、`hasAgents`（`AGENTS.md`）、`hasChangelog`（`CHANGELOG.md`）、`smokeExplicitNone`、`hasTestSuiteConfigured`。
   - 导出 `projectDynamicSelfCheckSection(ctx)` 与 `buildFallbackSelfCheckSection(ctx)`：
     - **严格作用域与围栏保护**：仅处理 `classifyHeading(sec.heading) === 'selfCheck'` 节（供 `I_E1_5` 锚定），经 `scanLines` 跳过代码围栏内复选框；人工已勾 `[x]` 与未知团队自定义业务项原样保留；
     - **复合条款精准守卫**：
       - 含安全/凭据/本机路径条款（如 `templates/pull-request-template.md:42` 同时含双向用例与凭据路径检查）优先执行安全判定：`isDocsOnlyChange && !hasNoSecrets` 严禁绕过安全核验误勾 `[x]`；仅当 `hasNoSecrets` 成立且纯文档时标注 `（本次纯文档改动用例不适用；静态卫生校验 0 阻塞）`；
       - 多文档并列条款（如 `templates/pull-request-template.md:41` 同时列 `docs/TDD.md / README / AGENTS.md`）解析条款实际提及的全部文档目标，**仅当全部目标在 `repoCaps` 中均不存在**时才可标 `（当前仓库无对应文档文件，不适用）`；双语 README 专属条款在 `!repoCaps.hasBilingualReadme` 时精准标不适用；
       - 纯单测/回归/夹具条款在 `isDocsOnlyChange` 时标 `[x] ...（本次纯文档改动，不适用）`；Case 1/2 归档与非契约文档同步项标 `[x] ...（Case ${caseType} ...不适用）`；
     - **三轴动态追加与固定无嵌套系统附注前缀（避开 `待补充` 触发 `fixtures-locate-intake.mjs:693`）**：
       - 冻结系统附注前缀表 `SELFCHECK_NOTE_PREFIX_RE`（涵盖既有前缀及新增无嵌套前缀：`本次纯文档改动`、`当前仓库`、`当前场景不适用`、`静态卫生校验`、`视觉实证已附`、`视觉实证已录`、`视觉实证阻塞`、`视觉实证待核`、`故障注入不适用`、`故障注入已完成`、`故障注入待核`、`单向门已核`、`单向门待核`），附注正文先将内部 `（`/`）` 扁平化为空格/逗号，彻底杜绝嵌套括号导致剥离失败；
       - 命中 `visualCheckRequired` -> 追加 `UI 交互与浅深色真浏览器实证`，按合并后的 `visualView` 四态输出（`视觉实证已附：` / `视觉实证已录：` / `视觉实证阻塞：` / `视觉实证待核：`）；
       - 命中 `faultInjectionRequired` -> 追加 `高风险两阶段故障注入自查`，按豁免（`smokeExplicitNone && !hasTestSuiteConfigured` 或 `isDocsOnlyChange` -> `故障注入不适用：`）/已完成（`ledger.faultRecord.restoredAt` -> `故障注入已完成：`）/待审（`故障注入待核：`）输出；
       - 命中 `isOneWay` -> 追加 `单向门（one-way）兼容与回滚方案自查`，按文档已载明回滚兼容方案或 `ledger.rollbackVerified` 输出 `单向门已核：` 或 `单向门待核：`；
     - `mergeSelfCheckSection`（供 `I_CS7` 锚定）改用 `scanLines` 跳过 `## 自查` 内代码围栏，并用冻结 `SELFCHECK_NOTE_PREFIX_RE` 剥离全部系统附注后按 `label` 归一化，保证多轮返工刷新 0 重复追加且完整保留人类 `[x]` 与自定义项。
   - 导出 `resolveIssueLinkMetadata({ repoRoot, gitDir, ledger, issueContext, remoteTarget, linkedIssues, specText, todoText, prdText, readLocalIssue })`：零慢网络按 `issueContext` > `readLocalIssue`（`pr-template-hydrate.mjs` 传入 `getLocalIssue`）> 关联 SPEC/Todo/PRD 标题解析 `title`/`url`/`ident`；缺 `remoteTarget` 时经 `readGitConfigFast` 零子进程推导；Fork 跨仓或异仓 URL 解析 `crossRepoSlug`。

4. **上游透传、关单解析与既有注入锚点同步**：
   - `kit/skills/lib/pr-template-hydrate.mjs`：`buildVisualEvidenceView` 合并顶层 `visualFilesChanged` 与 `policy?.visualFilesChanged`；`dedupRawBodyIssueRefs` 使用 `/^\s*(?:fixes|closes|resolves|part\s+of)\s+(?:[^\s#]+)?#(\d+)(?:\s*(?:—|（)[\s\S]*)?$/i` 支持多段群组与含 `.` slug 及富链接尾缀；
   - `kit/skills/lib/github-parse.mjs`：`parseBodyRelations` 将关单关键字后的行尾按 ` — ` / `（` / `;` / `\.(?:\s|$)` 截断（保留 `my.org/my.repo#279` 与 `group/sub/repo#N` 中的 `.`），再提取 `#(\d+)`，兼顾多段含点号 slug 与防标题 `#M` 误提；
   - `kit/skills/lib/doc-comments.mjs` 与 `kit/skills/lib/review-comment-render.mjs`：复用 `pr-selfcheck.mjs (new)` 的 `formatRichIssueRefList`；
   - `kit/skills/dev-flow/scripts/flow-context.mjs`（`buildTargetRepoContext` 透出 `host`/`targetUrl`/`repoSlug`）、`flow-merge-claim.mjs`（L430、L557 透传 `issueContext`/`remoteTarget` 至 `claimTask`）、`flow-merge.mjs`（L620、L646 透传 `remoteTarget: targetCtx` 至 `syncPostMergeTargets`）、`flow-lifecycle.mjs`（L738 参数追加末尾保 `I414`，净增 `<= 4L`）、`flow-lifecycle-hooks.mjs`、`collab-sync.mjs`、`review-sync.mjs`、`task-backend.mjs` 全部透传既有内存对象，零新增网络请求；
   - `scripts/dev/injections-data-collab-lifecycle.mjs`（`I_E1_5`）与 `scripts/dev/injections-data-collab-sync.mjs`（`I_CS7`）将目标文件与 `alsoDropIn` 迁至 `kit/skills/lib/pr-selfcheck.mjs (new)`。

### 数据与状态变更

本次不涉及持久化账本 schema 变更或数据迁移；仅只读消费现有 `ledger.issueContext`、`ledger.faultRecord`、`ledger.caseType`、`ledger.doorType`、`evidence.artifacts`、`evidence.visual`、`evidence.gates` 与本地工单 JSON。

### 异常、回退与安全边界

- **E3 隐私与四不变量熔断防护**：外部工单标题经 `sanitizeRichIssueTitle` 过滤宿主机路径、孤立反引号、控制字符、HTML 注释与未闭合标签，URL 对 `(`/`)`/空白编码，绝不因外部脏标题触发 `assertWellFormedMarkdownBody` 阻断提审。
- **跨平台无 404 / 离线降级**：自建旧版 GitLab 默认 `/issues/N`、绝不继承 SSH 端口、Gitee 无 `explicitUrl`/`ident` 时不合成假数字链接、无远端或 `generic-git` 优雅退化为 `Fixes #N（标题）` 或 `Fixes #N`。
- **行预算与无环铁律**：`platform-registry.mjs` 约 695L、`platform.mjs` 约 788L、`pr-template-hydrate.mjs` 约 640L、`pr-selfcheck.mjs (new)` 约 340L、`flow-lifecycle.mjs` `<= 800L`，`collab-render.mjs` 零改动，全仓 `.mjs <= 800L` 且 `SCC = 0`。

### 实现顺序

1. 在 `kit/skills/lib/platform-registry.mjs` 增补 5 平台极简声明字段与 `buildIssueWebUrl`（含自建 GitLab `/issues/`、SSH 端口隔离、Gitee `ident` 边界），同步重导出至 `platform.mjs`、`scripts/lib/platform/index.mjs`，并加固 `kit/skills/lib/github-parse.mjs` `parseBodyRelations` 支持含 `.`/多段 slug 与截断富链接标题段。
2. 新建 `kit/skills/lib/pr-selfcheck.mjs (new)`（零 `local-issues.mjs` 导入、`SCC = 0`、零非 GitHub 平台字面量），实现 `sanitizeRichIssueTitle`、`formatRichIssueRef`、`formatRichIssueRefList`、`resolveIssueLinkMetadata`、`probeRepoSelfCheckCapabilities`、`projectDynamicSelfCheckSection`、`buildFallbackSelfCheckSection`、`checklistItemKey` 与围栏感知 `mergeSelfCheckSection`。
3. 改造 `kit/skills/lib/pr-template-hydrate.mjs`（下沉自查、`buildVisualEvidenceView` 合并 `policy?.visualFilesChanged`、多段 slug `dedupRawBodyIssueRefs`、注入 `getLocalIssue`）与 `doc-comments.mjs`、`review-comment-render.mjs` 单源复用 `formatRichIssueRefList`。
4. 在 `flow-context.mjs`、`collab-sync.mjs`、`flow-lifecycle-hooks.mjs`、`flow-lifecycle.mjs`（末尾追加保 `I414`）、`flow-merge.mjs`（L620/L646）、`flow-merge-claim.mjs`（L430/L557）、`review-sync.mjs`、`task-backend.mjs` 完成上下文透传。
5. 迁移 `scripts/dev/injections-data-collab-lifecycle.mjs`（`I_E1_5`）与 `scripts/dev/injections-data-collab-sync.mjs`（`I_CS7`）锚点至 `kit/skills/lib/pr-selfcheck.mjs (new)`；运行 `node scripts/equip.mjs .` 同步镜像，并更新 `docs/feature-map.json` 与 `docs/TDD.md`。
6. 新增 `scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs (new)` 与 `scripts/dev/injections-data-dynamic-selfcheck.mjs (new)`（`I1281`–`I1284`），跑通定向夹具、6 项合并注入复验与全量门禁。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| `platform-registry.mjs` 极简声明 + `buildIssueWebUrl` 搭配独立叶模块 `pr-selfcheck.mjs (new)`（已选） | 仅将 5 平台 URL 规则与 `buildIssueWebUrl` 留于 `platform-registry.mjs`，将标题卫生清洗、富链接格式化与动态自查/合并收口于 `pr-selfcheck.mjs (new)`（经回调解耦 `local-issues.mjs`） | 稳守 `platform-registry.mjs`（~695L）、`platform.mjs`（~788L）、`pr-template-hydrate.mjs`（~640L）全部 `<= 800L`，天然保证 `SCC = 0` 且完全符合 `MULTI_FORGE_CORE_RE` | 若未来 `pr-selfcheck.mjs` 逼近 700L，再按「富链接格式化」与「动态自查」拆成两个叶模块 |
| 把标题清洗与 `formatRichIssueRef` 全部塞进 `platform-registry.mjs` 或 `collab-render.mjs` | 在 643L `platform-registry.mjs` 或 771L `collab-render.mjs` 内追加完整 E3 卫生清洗、富链接格式化与自查逻辑 | `collab-render.mjs` 仅余 29L 必破 800L，`platform-registry.mjs` 塞入完整 E3 清洗也会逼近 800L 且迫使 `platform.mjs`（787L）多处重导出突破 800L | 仅当 `platform-registry.mjs` 拆分瘦身至 400L 以下时才重新评估 |
| 所有 GitLab 实例统一硬拼 `/-/issues/N` 或 Gitee 无 `ident` 时硬拼 `/issues/N` | 不区分自建实例与 `gitlab.com`，或对 Gitee 裸数字强拼 Web URL | 旧版自建 GitLab CE 10.3.2 无 `/-/` 路由返回 404，Gitee 真实工单按字母数字 `ident` 寻址；采用自建 `/issues/`（12.7+ 自动 301）与 Gitee 缺 `ident` 优雅降级可彻底消灭 404 死链 | 若明确不再兼容 GitLab < 12.7 且 Gitee 官方统一数字路径时可简化 |
| 用 Markdown 链接包裹关单编号（`Fixes [#279 标题](URL)`） | 把 `#279` 放入链接方括号内 | Gitea 等托管平台关单正则依赖裸 `Fixes #N`，包入 `[...]` 会破坏原生自动关单 | 若五大平台官方统一支持 `Fixes [#N](url)` 自动关单后再评估 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/pr-selfcheck.mjs (new)` | 新增 | 能力探测、三轴动态自查与复合条款守卫、无模板兜底自查、围栏感知 `mergeSelfCheckSection`、E3 卫生清洗 `sanitizeRichIssueTitle`、`formatRichIssueRef`/`formatRichIssueRefList`、`resolveIssueLinkMetadata` | `pr-template-hydrate.mjs`、`doc-comments.mjs`、`review-comment-render.mjs` |
| `kit/skills/lib/platform-registry.mjs` | 修改 | 5 平台极简 Web 字段声明（含自建 GitLab `/issues/`、Gitee `supportsAlphanumericIssueId`）与 `buildIssueWebUrl`（绝不继承 SSH 端口） | `platform.mjs`、`scripts/lib/platform/index.mjs`、`pr-selfcheck.mjs (new)` |
| `kit/skills/lib/platform.mjs`、`scripts/lib/platform/index.mjs` | 修改 | 单源重导出 `buildIssueWebUrl`（严守 `<= 800L`） | 双端平台调用方 |
| `kit/skills/lib/github-parse.mjs` | 修改 | `parseBodyRelations` 保留含 `.`/多段群组 slug 并截断 ` — ` / `（` 后展示标题段 | PR/Issue 关单与依赖解析 |
| `kit/skills/lib/pr-template-hydrate.mjs` | 修改 | 下沉自查逻辑至 `pr-selfcheck.mjs (new)`；`buildVisualEvidenceView` 合并 `policy?.visualFilesChanged`；接入富链接关联与多段 slug `dedupRawBodyIssueRefs` | `flow submit`、PR 返工刷新、`workflow-helpers.mjs` |
| `kit/skills/lib/doc-comments.mjs`、`kit/skills/lib/review-comment-render.mjs` | 修改 | 复用 `pr-selfcheck.mjs (new)` 的 `formatRichIssueRefList` 渲染 PR 侧 `- **关联 Issue**：...` | `claim`/`submit`/`merge`/`review` 评论 |
| `kit/skills/dev-flow/scripts/flow-context.mjs`、`kit/skills/lib/collab-sync.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs`、`kit/skills/dev-review/scripts/review-sync.mjs`、`kit/skills/lib/task-backend.mjs` | 修改 | 透出并透传 `remoteTarget`（含 `host`/`targetUrl`/`repoSlug`）与 `ledger.issueContext`；`flow-lifecycle.mjs:738` 末尾追加保 `I414` | 全生命周期 PR 创建/刷新与四类评论 |
| `scripts/dev/injections-data-collab-lifecycle.mjs`、`scripts/dev/injections-data-collab-sync.mjs` | 修改 | 迁移既有注入锚点 `I_E1_5` 与 `I_CS7` 至 `kit/skills/lib/pr-selfcheck.mjs (new)`（含 `alsoDropIn`） | `verify-injections.mjs` 全量注入复验 |
| `.agents/skills/` | 同步 | 运行 `node scripts/equip.mjs .` 保持与 `kit/skills/` 字节级一致 | 本仓运行态技能镜像 |
| `docs/feature-map.json`、`docs/TDD.md` | 修改 | 登记 `kit/skills/lib/pr-selfcheck.mjs (new)` 至特征索引与 L2 架构章节 | 架构索引与 `checkFeatureMapSyncOnFinalize` |
| `scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs (new)`、`scripts/dev/injections-data-dynamic-selfcheck.mjs (new)` | 新增 | 全场景正反双向断言与 `I1281`–`I1284` 故障注入复验 | `fixtures.mjs`、`verify-injections.mjs` 自动发现 |

- **对外可见的变化**：
  - PR/MR `## 自查` 按目标仓能力与三轴策略动态判定不适用项与追加当次必查项，无模板兜底正文同步输出场景裁剪 `## 自查`；
  - PR/MR 正文与全阶段评论（含 `claim --takeover`、`submit`、`review`、`merge`）关联 Issue 升级为 E3 安全清洗后的带标题跨平台可点击链接（保留 100% 原生自动关单与离线/Gitee 优雅降级）。
- **需要同步改的地方**：`.agents/skills/`（`node scripts/equip.mjs .`）、`docs/feature-map.json`、`docs/TDD.md`、既有注入锚点 `I_E1_5`/`I_CS7` 及新增自动发现夹具/注入文件。

## 五、冻结的验收标准

> 动手改代码前冻结；实现期间不顺手删减或放宽标准。每条必须能由一条命令或断言实证。

- [x] C1: 新增零第三方依赖叶模块 `kit/skills/lib/pr-selfcheck.mjs (new)`（不导入 `local-issues.mjs`，零非 GitHub 平台字面量），下沉并升级自查投影与富链接清洗逻辑；`platform-registry.mjs` 仅保留极简 5 平台声明与 `buildIssueWebUrl`；保证 `platform-registry.mjs`、`platform.mjs`、`pr-template-hydrate.mjs`、`pr-selfcheck.mjs (new)`、`flow-lifecycle.mjs` 及全仓产品 `.mjs` 均 `<= 800` 行、`SCC = 0`，不含任何 `project-forge` 专有硬编码，且 `node scripts/equip.mjs . --check` 退出码 0。
- [x] C2: `probeRepoSelfCheckCapabilities` 现场只读探测目标仓双语 README（根级 `README*.md >= 2`）、`docs/TDD.md`、`CHANGELOG.md` 与 `Dev Profile`（含 `smoke-verify: none` 及测试命令）；纯文档 PR 单测/夹具项标 `[x]` 并注明「本次纯文档改动，不适用」；复合条款严格守卫（多文档并列条款仅在全部提及文档均缺失时才标无文件不适用；含安全/凭据检查的复合条款在 `isDocsOnlyChange && !hasNoSecrets` 时严禁绕过安全核验误勾 `[x]`）；Case 1/2 归档与非契约文档同步项标注不适用；无自定义 PR 模板时的兜底正文按本次场景裁剪输出 `## 自查` 节。
- [x] C3: 复用既有 `policy`（`riskTier`、`visualCheckRequired`、`faultInjectionRequired`、`oneWayBoundaryHits`、`visualFilesChanged`、`doorType`）与 `evidence`/`ledger`（`buildVisualEvidenceView` 合并顶层与 `policy?.visualFilesChanged`），按冻结无嵌套系统附注前缀（避开 `待补充`）动态追加三轴必查项：UI 交互与浅深色实证（附件/观察/阻塞/待核四态）、高风险两阶段故障注入（`smoke-verify: none` 无测试或纯文档标不适用/`faultRecord.restoredAt` 标已完成/待核）与单向门兼容回滚自查；完整保留棕地模板人工 `[x]` 与自定义业务项；`mergeSelfCheckSection` 经 `scanLines` 跳过 `## 自查` 内代码围栏，连续多次刷新 0 重复追加且绝不误勾节外复选框。
- [x] C4: `kit/skills/lib/platform-registry.mjs` 单源声明 `github`/`gitlab`/`gitcode`/`gitee`/`gitea` 与 `generic-git` 的 Web URL 规则并导出 `buildIssueWebUrl`：优先 `explicitUrl`，官方 `gitlab.com` 用 `/-/issues/` 而自建非 `gitlab.com` 用 `/issues/`（兼容 GitLab CE 10.3.2），仅继承 `http(s)://` 端口绝不继承 `ssh://` 端口，支持 Gitee 字母数字 `ident` 且无 `explicitUrl`/`ident` 时优雅降级不造 404 链；`pr-selfcheck.mjs (new)` 导出 `sanitizeRichIssueTitle` / `formatRichIssueRef` / `formatRichIssueRefList`，同仓裸写 `Fixes #N`（`Part of #N` 保护总控单）、Fork 跨仓裸写 `Fixes owner/repo#N` 后跟 ` — [清洗标题](URL)`（含短串孤立反引号配平、宿主机路径脱敏/舍弃、控制字符与 `[]` 清洗、URL 括号编码），且 `github-parse.mjs` `parseBodyRelations` 正确提取含 `.`/多段群组 slug（如 `my.org/my.repo#279`、`group/sub/repo#N`）且绝不从展示标题内 `#M` 误提伪关单号。
- [x] C5: `pr-template-hydrate.mjs`（注入 `getLocalIssue` 回调且 `dedupRawBodyIssueRefs` 支持多段群组与富链接尾缀）、`doc-comments.mjs` 与 `review-comment-render.mjs` 全部单源复用 `formatRichIssueRefList`；`flow-context.mjs` 透出 `host`/`targetUrl`/`repoSlug`，`collab-sync.mjs`、`flow-lifecycle-hooks.mjs`、`flow-lifecycle.mjs`（L738 末尾追加不破 `I414`、净增 `<= 4` 行）、`flow-merge.mjs`（L620/L646）、`flow-merge-claim.mjs`（L430/L557）、`review-sync.mjs` 与 `task-backend.mjs` 零额外网络请求透传 `remoteTarget` 与 `ledger.issueContext`。
- [x] C6: 同步将既有注入锚点 `I_E1_5`（`scripts/dev/injections-data-collab-lifecycle.mjs`）与 `I_CS7`（`scripts/dev/injections-data-collab-sync.mjs`）迁至 `kit/skills/lib/pr-selfcheck.mjs (new)`；利用自动发现新增 `scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs (new)` 与 `scripts/dev/injections-data-dynamic-selfcheck.mjs (new)`（精确编号 `I1281`–`I1284`），覆盖纯文档、Case 2、UI 视觉、高风险单向门、棕地自定义、复合条款、多轮幂等、脏标题 E3 防护，以及 GitHub / 官方与自建 GitLab / Gitee（含 `ident` 与缺 `ident` 降级）/ GitCode / Gitea / SSH 端口隔离 / Fork 跨仓含 `.` 多段 slug / `local-only` 正反断言；`node scripts/dev/fixtures.mjs --domain dynamic-selfcheck-issue-links` 与 `node scripts/dev/verify-injections.mjs --only I_E1_5,I_CS7,I414,I1281,I1282,I1283,I1284` 均退出码 0。
- [x] C7: 同步更新 `docs/feature-map.json` 与 `docs/TDD.md` 登记 `kit/skills/lib/pr-selfcheck.mjs (new)`，严禁触碰并行切片 E6 与 E7 隔离文件，且 `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 与 `node scripts/dev/merge-gate.mjs` 全部退出码 0。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`（涉及高风险路径 `kit/` 须独立审查与故障注入，但无数据迁移或不可逆外部状态变更；问题发生时直接 `git revert <commit>` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/dev/merge-gate.mjs` 无损回退）。
- **高风险路径**：触碰 `AGENTS.md` 声明的 `kit/` 高风险路径，核心风险点：
  1. 既有注入锚点 `I_E1_5`、`I_CS7` 与 `I414` 失配（已纳入迁移与末尾追加约束，并在 C6 强制联跑复验）；
  2. 外部标题包含宿主机路径、孤立反引号或未闭合标签导致 `assertWellFormedMarkdownBody` 误阻断提审（由 `sanitizeRichIssueTitle` E3 全量清洗兜底）；
  3. 动态自查附注含嵌套括号导致多轮 `mergeRefreshedPrBody` 重复追加，或复合条款绕过安全检查（由无嵌套冻结前缀表、围栏感知合并与安全优先守卫兜底）；
  4. `platform-registry.mjs`、`platform.mjs`、`flow-lifecycle.mjs` 突破 800 行红线或 `pr-selfcheck.mjs (new)` 与 `local-issues.mjs` 成环（由极简职责划分与回调注入兜底）。
- **故障注入预演**：复用 `scripts/dev/verify-injections.mjs`，在 `scripts/dev/injections-data-dynamic-selfcheck.mjs (new)` 登记 `I1281`–`I1284`（分别破坏纯文档不适用与复合条款安全守卫、三轴动态追加与幂等去重、原生关单前缀保护与自建 GitLab/SSH 端口规则、`parseBodyRelations` 含点号 slug 与标题段隔离），联同迁移后的 `I_E1_5`/`I_CS7` 及 `I414` 执行 `node scripts/dev/verify-injections.mjs --only I_E1_5,I_CS7,I414,I1281,I1282,I1283,I1284` 验证 7/7 必红。

## 七、上线与兼容策略

- **向后兼容**：
  - `hydratePrTemplateBody`、`buildClaimComments`、`buildSubmitComments`、`buildMergeComments`、`renderReviewSection`、`buildReviewComments`、`claimTask`/`releaseTask` 新增参数均可选带默认，存量仅传 `linkedIssues: [N]` 的调用方与全量历史夹具输出 100% 兼容；
  - `registerHostingProvider` 保持既有 4 方法签名不变，自定义适配器自动继承兼容默认值；
  - 无远端、`generic-git`、离线或 Gitee 缺 `ident` 场景优雅降级，零死链、零阻断。

## 澄清与补充记录

- 已吸收 Round 1 独立只读内审（`crit-slice-e8-r1`）全部 5 项 Must Fix（MF-1 既有注入锚点 `I_E1_5`/`I_CS7` 迁移与 `I414` 保护；MF-2 自建 GitLab `/issues/`、SSH 端口隔离、Gitee `ident` 边界；MF-3 E3 标题全量卫生清洗与含 `.`/多段群组 slug 解析；MF-4 冻结无嵌套附注前缀避开 `待补充`、围栏感知合并、复合条款守卫与 `visualView` 合并；MF-5 补齐 `flow-merge-claim.mjs`/`flow-merge.mjs` 透传并将富链接清洗下沉 `pr-selfcheck.mjs (new)` 严守 `<= 800L` 与 `SCC = 0`）。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `PRD`/`Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：新增 L2 叶模块 `kit/skills/lib/pr-selfcheck.mjs`（零第三方依赖、`SCC = 0`、零非 GitHub 平台字面量），完成目标仓能力探测、三轴动态自查与复合条款守卫、无模板兜底自查、围栏感知幂等合并与 E3 全量卫生清洗富链接原语；在 `kit/skills/lib/platform-registry.mjs` 增补 5 平台 Web URL 声明与 `buildIssueWebUrl` 并双端重导出；加固 `kit/skills/lib/github-parse.mjs` `parseBodyRelations`；在 `pr-template-hydrate.mjs`、`doc-comments.mjs`、`review-comment-render.mjs` 单源接入富链接，并在 8 处上游生命周期与同步入口完成零额外网络请求透传；同步迁移 `I_E1_5`/`I_CS7` 并新增 `fixtures-dynamic-selfcheck-issue-links.mjs` 与 `I1281`–`I1284`。
- **与草案的差异**：吸收 Round 2 审查建议，`formatRichIssueRef` 跨仓回退使用 `||` 避免 `defaultFormatIssueRef` 对字母数字 `ident` 返回空串漏拼；双语 README 专属规则显式排除同时提及 TDD/AGENTS/CHANGELOG 的多文档复合条款，且 `relevantTouched` 优先于缺文件不适用判定。
- **关联同步文件**：`.agents/skills/`（`equip.mjs .`）、`docs/feature-map.json`、`docs/TDD.md`、`docs/architecture-map.html`、`scripts/dev/injections-data-collab-lifecycle.mjs`、`scripts/dev/injections-data-collab-sync.mjs`、`scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs`、`scripts/dev/injections-data-dynamic-selfcheck.mjs`。
