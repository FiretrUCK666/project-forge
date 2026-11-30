---
kind: spec
title: 全生命周期协作面一致性、UX 断裂点根治与核心降熵单源化
status: implemented
tier: L3
created: 2026-11-30
updated: 2026-11-30
issue: 296
pr: null
branch: feat/ux-collab-lifecycle-and-deentropy
owner: plan-slice-e12a
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=crit-slice-e12a-r2, round=1, sha=29cd0852cdb4, summary=Round 2 独立复核通过（账本首条正式记录记为 Round 1，因 R1 仅在看板反馈未落盘 critique-reject）：B1-B6 全部闭环（validatePreMergeShaAndWorktree 单会话透传、evaluateReleaseReason 符号与退出码对齐、flow-merge 五段确定性顺序锁定、doc-plan-ops 隐式 slug 复用严格限定沙箱与规划态、既有夹具及 I134/I315/I604/I606 锚点精准补齐）；SPEC 与 Todo audit 均 0 error / 0 warning、C1-C7 逐字一致、零源码改动且严守 E12B 文件互斥。)"
related_prd: null
related_todo: ../todo/261130-issue296-ux-collab-lifecycle-and-deentropy-todo.md
high_risk_paths: [scripts/lib/, kit/]
---

# 全生命周期协作面一致性、UX 断裂点根治与核心降熵单源化 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块重构、协作面与门禁契约变更、高风险路径改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / 基线 | `feat/ux-collab-lifecycle-and-deentropy` @ `85e88da0` |
| 负责人 / 内审状态 | plan-slice-e12a / `passed` |
| 规划态 | `autonomous`（基于仓内基线实证与已拍板三权分立原则定案，无未决待拍板项） |
| 关联 PRD / Todo | 无 / `docs/archive/todo/261130-issue296-ux-collab-lifecycle-and-deentropy-todo.md` |

- **变更一句话**：一次性根治 PR/Issue 全生命周期协作面 4 项表达与同步矛盾、S1–S4 及日常双环流转 13 项 UX 硬断裂、三权分立 `merge` 角色硬门禁，并将 6 组高漂移平行实现（文档静态门禁/死链/凭据/宿主路径、终态状态集、多生态命令探针、CRLF/锁文件/清单常量、Markdown 围栏状态机）收敛至单一真相源且全量严守 `<= 800L` 与 `SCC = 0`。

## 系统变更全景

```mermaid
flowchart LR
  S14["S1-S4 引擎"] --> C2["C2 路径与首提"]
  Plan["规划与沙箱"] --> C3["C3 穿透与分权"]
  Collab["PR/Issue 协作"] --> C1["C1 进度与回勾"]
  Core["核心库去熵"] --> C46["C4-C6 单源收敛"]
  C1 --> Gate["C7 夹具与注入"]
  C2 --> Gate
  C3 --> Gate
  C46 --> Gate
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/collab-render.mjs`、`platform-registry.mjs`、`pr-template-hydrate.mjs`、`collab-sync.mjs`、`plan-sync.mjs`、`pr-selfcheck.mjs`、`kit/skills/dev-flow/scripts/flow-start-helpers.mjs`、`flow-inspect.mjs`、`flow-issue-core.mjs` | 改造 | C1：待审进度与 `<summary>` 一致化、`## 关联 Issue 与文档` 列表化与 `blob/<ref>/<path>` 链接、故障注入审查权责与自动回勾、`--create-issue --spec` 标题同源 |
| `scripts/lib/render.mjs`、`scripts/equip.mjs`、`scripts/lib/equip-bootstrap.mjs`、`scripts/lib/text.mjs`、`scripts/lib/survey-questions.mjs`、`scripts/survey.mjs`、`scripts/compose-agents.mjs`、`scripts/review.mjs`、`scripts/equip-ci.mjs`、`scripts/handoff.mjs` | 改造 | C2：修复 `needsHuman` 恒假、`--bootstrap-empty` 后移首次提交、单源 `formatEngineCommand` 消除 15+ 相对路径、移除 `commandChain` 过早分支保护 |
| `kit/skills/lib/plan-index.mjs`、`plan-next.mjs`、`doc-plan.mjs`、`doc-plan-ops.mjs`、`doc-plan-clarify.mjs`、`flow-sandbox.mjs`、`workflow-policy-next.mjs`、`session-orient.mjs`、`workflow-helpers.mjs`、`flow-next.mjs`、`handoff-package.mjs`、`flow-lifecycle-finalize.mjs`、`flow-lifecycle-helpers.mjs`、`flow-lifecycle.mjs`、`govern-state.mjs`、`flow-merge.mjs`、`review-empirical-state.mjs`、`review-ledger.mjs`、`flow-cleanup.mjs`、`verify-tools.mjs` | 改造 | C3：规划 worktree 透明穿透与主文档排序、沙箱晋升 `--task` 与防孤立 PoC、`submit -> next --handoff -> review-pack -> record -> merge -> cleanup` 角色与令牌闭环、三权分立 `merge` 硬门禁与单会话人工终审放行 |
| `kit/skills/lib/profile.mjs`、`workflow-policy.mjs`、`doc-graph.mjs`、`markdown-scan.mjs`、`empirical-artifacts.mjs`、`govern-docs.mjs`、`govern-evergreen.mjs`、`scripts/lib/survey-scan.mjs` | 改造 | C4：消除 3 个现网文档/凭据/死链 Bug，收敛 4 套宿主路径正则至 `redactHostAbsolutePaths`，解除三文件 799L 贴墙并保持 `SCC = 0` |
| `kit/skills/lib/ledger.mjs`、`plan-exit-gate.mjs`、`visual-brief-store.mjs`、`visual-brief.mjs`、`flow-merge-claim.mjs`、`master-criteria-sync.mjs`、`doc-audit-helpers.mjs`、`scripts/lib/survey-ecosystem.mjs`、`profile-sniffer.mjs`、`profile-sniffer-packages.mjs`、`tdd-facts.mjs`、`static-gates.mjs`、`tool-owned.mjs`、`scripts/lib/protocol.mjs`、`edit-gate.mjs` | 改造 | C5：终态状态集单源修 `archived` 遗漏、多生态命令探针双平面统一、CRLF/锁文件/清单路径单源、`pre-edit` 行数对齐 `countEffectiveSourceLines` |
| `kit/skills/lib/markdown-scan.mjs` 及 19 个调用方（`doc-frontmatter.mjs`、`criteria-lock.mjs`、`doc-slice-graph.mjs`、`doc-templates.mjs`、`profile.mjs`、`doc-audit.mjs`、`flow-context.mjs`、`flow-lifecycle-helpers.mjs`、`pr-template-hydrate.mjs`、`issue-quality.mjs`、`doc-shape.mjs`、`doc-plan-clarify.mjs`、`critique-diff.mjs`、`github-parse.mjs`、`handoff-package.mjs`、`module-doc-extract.mjs`、`visual-brief-doc-extract.mjs`、`static-gates-comment-hygiene.mjs`、`survey-reentry.mjs`） | 改造 | C6：23 处手写 `inFence = !inFence` 副本收敛至 `markdown-scan.mjs` `scanLines()` |
| `scripts/dev/fixtures-ux-collab-deentropy.mjs` (new)、`scripts/dev/injections-data-ux-collab-deentropy.mjs` (new) 及受影响既有夹具/注入锚点 | 新增 / 改造 | C7：覆盖 C1–C6 正反双向行为断言与 `I1341..I1350` 故障注入（全配 `alsoDropIn`）并同步更新受迁移影响的既有测试与注入锚点 |

## 一、背景与边界声明

- **要改什么**：
  1. **协作面一致性（C1）**：消除 PR/Issue 待审态「进度行写 9/9、下方 9 个未勾框」的视觉矛盾与重复 `<summary>` 文案；将 `## 关联 Issue 与文档` 统一为列表项并附真实标题与可点击 `blob/<ref>/<path>` 链接；将高风险故障注入自查从“要求实施者自查”纠偏为“待独立审查执行并自动回勾”；打通 `flow start --create-issue --spec` 与 PR 标题同源。
  2. **S1–S4 与日常流转 UX 闭环（C2–C3）**：根治调研实证的 13 处断裂点（`needsHuman` 误报、空目录首提脏仓、15+ 相对路径命令、规划 worktree 失联、沙箱晋升孤立 PoC、令牌与审查工作位交接断层、verify 误导 `submit`、7 处 `flow start` 缺 `--agent`、单会话宿主 `merge` 死胡同、`cleanup` 丢保留标志致 `previewHash` 不匹配、`verify-tools` 吞 `unblockHints`），并落盘全生命周期**三权分立硬门禁**（主调度永不改源码、不代提、不代合，审查通过后由审查者本人直合）。
  3. **核心降熵与现网 Bug 根治（C4–C6）**：修复 3 个现网真实缺陷（`profile.mjs` 过期正则覆写 `doc-graph.mjs`、`workflow-policy.mjs` PEM 跨行正则永不命中与死链缺 VitePress 支持）、消除 4 套宿主路径正则/10 份终态状态副本/双平面生态命令漂移/`tdd-facts.mjs` CRLF 失效/7 种缺失锁文件/23 处脆弱 `inFence = !inFence` 状态机，同步把 3 个 799L/792L 贴墙文件压回 730–765L。
- **不改什么（与并行切片 E12B 严格文件互斥）**：
  - 严禁触碰 E12B 独占文件：`templates/releasing.md`、`templates/contributing.md`、`templates/pull-request-template.md`、`templates/agents-project.md`、`AGENTS.md`、`README.md`、`README.en.md`、`CONTRIBUTING.md`、`RELEASING.md`、`SKILL.md`、`references/*.md`、`kit/skills/dev-*/SKILL.md`、`kit/skills/dev-review/scripts/review-pack.mjs`、`kit/skills/lib/exit-codes.mjs`、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`。
  - 严禁修改 `scripts/handoff.mjs` 的 16MB 流式分块扫描器（`scripts/handoff.mjs:149` 需保留流式内存界限，不在 C6 强切全量 `scanLines()`）。
  - 严禁破坏既有 `formatRichIssueRef` 默认行为（`GITHUB_PROVIDER.unfurlsBareIssueUrl === true` 的独立裸 URL 语义与 `E9-C1` 断言继续保持）。
- **本期不做**：
  - 不做 `scripts/lib/platform/index.mjs`（767L）双平面平台引擎合并、不做 `dev-flow` 生命周期横向切片重构、不做 `visual-render-client*` 三合一及 `.git/commondir` 17 处全仓大搬迁（留待后续独立切片，避免跨度过大影响稳定收敛）。
  - 不新增 `kit/skills/lib/exit-codes.mjs` 错误码（C3 三权分立硬门禁 100% 复用已登记的 `BLOCKED_MISSING_ACTOR`/`BLOCKED_SELF_MERGE`/`BLOCKED_ROLE_CANNOT_MERGE`/`BLOCKED_REQUIRES_INDEPENDENT_REVIEW`，确保与 E12B 在任意合入顺序下 `exit-code-parity.mjs` 零冲突）。
- **复用既有模块**：
  - `kit/skills/lib/platform-registry.mjs:702` `buildIssueWebUrl` 的主机/端口/协议解析原语抽为内部 `resolveProviderWebBase` 复用于 `buildRepoFileWebUrl`；
  - `kit/skills/lib/plan-next.mjs:34` `resolveExplicitDoc` 下沉至 `kit/skills/lib/plan-index.mjs`；
  - `kit/skills/lib/credential-scan.mjs` `matchSecretContentLine`、`kit/skills/lib/markdown-scan.mjs` `scanLines`/`findHostAbsolutePathLeaks`、`kit/skills/lib/doc-graph.mjs` `TRANSIENT_OR_EXCLUDED_DOC_RE`/`detectVitePressRoots`、`kit/skills/lib/profile.mjs` `parseAgentsProfile`/`readDecisionMap`、`kit/skills/lib/static-gates-lexer.mjs` `countEffectiveSourceLines`、`kit/skills/lib/workflow-helpers.mjs` 作为 `buildSubmitNextSteps`/`buildPostVerifyNextSteps`/`formatFlowStartCommand` 单源承载点。
- **架构基线关系**：严格遵守 `docs/TDD.md` 零第三方依赖（仅 Node 18+ `node:*`）、单向依赖 `arch-rules`（`kit/**` 绝不反向导入 `scripts/**`，`scripts/lib/**` 允许单向导入 `kit/skills/lib/**`）、`SCC = 0`（`doc-graph.mjs` 绝不导入 `profile.mjs`；`markdown-scan.mjs` 仅导入 `exit-codes.mjs` 与 `git-core.mjs`；`collab-render.mjs` 保持 0-import 纯叶模块），全量生产文件 `<= 800L`，`kit/skills/` 改动随 `node scripts/equip.mjs .` 字节级同步至 `.agents/skills/`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

#### C1：PR/Issue 全生命周期协作面 4 项一致性根治
1. **待审进度行与简洁 `<summary>`（`collab-render.mjs` 781L -> ~778L；`pr-template-hydrate.mjs` 776L -> ~782L；`collab-sync.mjs` 518L -> ~548L）**：
   - `kit/skills/lib/collab-render.mjs:690-731` (`projectCriteriaLifecycleState`)：
     - `submitted` 态：`summaryLine = \`独立审查待验 0/${total}（实施自检已完成，审查通过后自动勾选）\``；
     - `reworked` 态：`summaryLine = \`独立审查待验 0/${total}（Round ${r}，实施自检已完成，审查通过后自动勾选）\``；
     - 所有阶段及 `renderCriteriaProgressChecklist`（L117-119）的折叠标题统一收敛为简洁无冗余的 `查看全部 ${total} 条验收标准`（减少 7 行重复模板字符串，且继续命中 `collab-sync.mjs:141` `/<summary>[^<]*验收标准/i`，原地无损升级存量 PR）。
   - PR 正文顶部 `## 变更摘要`（`pr-template-hydrate.mjs:456-469`）与 Issue `pf:plan-summary`（`plan-sync.mjs:334` + `collab-sync.mjs:257`）均唯一消费 `projectCriteriaLifecycleState`，两表面 100% 同源生效。
2. **`## 关联 Issue 与文档` 列表化、自动关闭 + 真实标题与 `blob/<ref>/<path>` 链接（`platform-registry.mjs` 760L -> ~788L；`collab-render.mjs`；`pr-selfcheck.mjs` 758L -> ~738L；`pr-template-hydrate.mjs`；`plan-sync.mjs` 790L -> ~794L；`collab-sync.mjs`）**：
   - `kit/skills/lib/platform-registry.mjs`：为内置 5 平台补充 `blobWebPathSegment`（`github`/`gitcode`/`gitee` 为 `'/blob/'`，`gitlab` 为 `'/-/blob/'`，`gitea` 为 `'/src/branch/'`，`generic-git` 为 `null`）；提取私有 `resolveProviderWebBase` 供 `buildIssueWebUrl` 与新增导出 `buildRepoFileWebUrl({ providerId, repoSlug, targetRepo, host, port, targetUrl, apiBaseUrl, ref, filePath })` 共用（仅当存在合法托管平台 + `repoSlug` + 非空 `ref` + 非空 `filePath` 时返回安全编码的 `http(s)://...` URL，否则返回 `null`）。
   - `kit/skills/lib/collab-render.mjs`：新增纯函数 `formatDocPathList(paths, { buildUrl, emptyText })`——`buildUrl(p)` 返回合法 `http(s)://` 时输出 `` [`${p}`](${url}) ``，否则保留 `` `${p}` ``（`local-only`/`generic-git`/无 `ref` 安全降级）。
   - `kit/skills/lib/pr-selfcheck.mjs:143-266`：`formatRichIssueRef` / `formatRichIssueRefList` 新增可选布尔参数 `preferExplicitTitle = false`：默认保持原有行为（`GITHUB_PROVIDER.unfurlsBareIssueUrl === true` 独立行继续输出裸 URL，100% 兼容 `E9-C1`）；当 `preferExplicitTitle: true`（用于 `- 关联工单：...` 列表项，因 GitHub 仅对独立裸 URL 展开卡片、带中文前缀列表项会退化为裸 `#N` 无标题）时，有标题+URL 输出 `${prefix} — [${safeTitle}](${webUrl})`，无标题+URL 输出 `${prefix} — ${webUrl}`，有标题无 URL 输出 `${prefix}（${safeTitle}）`，始终保留裸写 `Fixes #N` / `Part of #N` 自动关闭语义。
   - `kit/skills/lib/pr-template-hydrate.mjs:419-428, 537, 552, 553, 572`：
     - `issueLines` 按列表项输出：有工单时每条渲染为 `- 关联工单：${ref}`（调用 `formatRichIssueRefList(..., { preferExplicitTitle: true, separator: '\n' })` 后逐行加 `- 关联工单：`），无工单时渲染为 `- 关联工单：无（独立变更任务）`；
     - `docRef` 按阶段选定：`resolvedStage === 'merged'` 取 `ledger?.baseBranch || 'main'`，其余在审/待审态取 `ledger?.branch || ledger?.baseBranch || ''`；
     - `docSummary` 经 `formatDocPathList(docLinks, ...)` 渲染，模板与兜底路径的 `## 关联 Issue 与文档` 统一输出 `${issueLines}\n- 关联文档：${docSummary}`；`dedupRawBodyIssueRefs`（L348）同步兼容去除带 `- 关联工单：` 前缀的重复关单行。
   - `kit/skills/lib/plan-sync.mjs:243-386`：`collectPlanSummaryMeta` 与 `buildPlanSyncBody` 接收可选 `remoteTarget` 与 `docRef`（`merge` 阶段取 `ledger?.baseBranch || 'main'`，其余取 `ledger?.branch || ledger?.baseBranch || ''`），复用 `formatDocPathList` + `buildRepoFileWebUrl` 渲染文档路径（`plan-sync.mjs` 净增 `<= 5L`，保持 `<= 795L`）。
   - `kit/skills/lib/collab-sync.mjs:462-484`：`refreshPrSurface`（`fullPrHydrate === false`）在 `stage === 'merged'` 时同步刷新 `## 关联 Issue 与文档` 中的文档 `blob/<branch>/` 链接指向默认分支 `blob/<baseBranch>/`（保留人工手写内容与已有工单行）。
3. **高风险故障注入自查权责与审查后自动回勾（`pr-selfcheck.mjs`；`collab-sync.mjs`）**：
   - `kit/skills/lib/pr-selfcheck.mjs:31, 536-546`：
     - 标题改定为 `const label = '高风险两阶段故障注入'`；
     - 待审态：`[ ] 高风险两阶段故障注入（待独立审查执行并自动回勾）`；
     - 审查通过态（`ledger?.faultRecord?.restoredAt` 存在）：`[x] 高风险两阶段故障注入（独立审查已验证必红并干净还原 @ ${restoredAt}）`；
     - 豁免态（纯文档或无测试套件）：`[x] 高风险两阶段故障注入（故障注入不适用：${reason}）`；
     - `SELFCHECK_NOTE_PREFIX_RE`（L31）补充 `待独立审查执行并自动回勾|独立审查已验证必红并干净还原`，并在 `checklistItemKey` 对历史旧标签 `高风险两阶段故障注入自查` 归一为同键，防止旧 PR 刷新产生重复行。
   - `kit/skills/lib/collab-sync.mjs:462-484`：`refreshPrSurface` 非全量刷新（`review_passed`/`merged`）时，若 `ledger?.faultRecord?.restoredAt` 已落盘且既有 PR 正文含 `## 自查` 节，调用 `pr-selfcheck.mjs` 导出的轻量单源函数 `syncFaultInjectionSelfCheckLine(existingBody, restoredAt)` 将未勾选的故障注入项原地翻为 `[x] 高风险两阶段故障注入（独立审查已验证必红并干净还原 @ ${restoredAt}）`（严格跳过代码围栏，不触碰其他自查项）。
4. **`flow start --create-issue` 带 `--spec` 与 PR 标题同源（`flow-inspect.mjs` 760L -> ~766L；`flow-issue-core.mjs` 218L -> ~226L；`issue-quality.mjs` 573L -> ~576L）**：
   - `kit/skills/dev-flow/scripts/flow-inspect.mjs:281-287`：放行 `--create-issue` 携带 `--spec`/`--todo`/`--prd` 时的入口校验（若未提供 `--task`/`--slug`/`--title` 但提供 `--spec`/`--todo`/`--prd`，从规划文档路径解析 `prelimTaskId` 与 `slug` 而非提前报错）；
   - `kit/skills/lib/issue-quality.mjs:244-246`：`extractPlanDocContext` 提取标题时支持 `fm.data?.title` 回退至正文首个 `# ` H1 标题（剥离 `— 功能设计规范（SPEC）` 等后缀，与 `pr-template-hydrate.mjs` `extractReadableHeading` 口径一致）；
   - `kit/skills/dev-flow/scripts/flow-issue-core.mjs:174-180`：当 `opts.title` 未显式提供（或为空串/仅等于回退的 `opts.slug`/`prelimTaskId`）且存在 `--spec` 时，优先取 `planCtx.title`（按 `spec > todo > prd`），使建单标题与 PR 标题 100% 同源。

#### C2：S1–S4 与空目录起步 4 项 UX 断裂点根治
1. **`render.mjs` 修复 `needsHuman` 恒假 Bug（`scripts/lib/render.mjs` 524L -> ~530L）**：
   - `scripts/lib/render.mjs:131-140`：删除错误的 `Array.isArray(facts.needsHuman)` 判断，按单源对象结构 `{ required, count, kinds }` 读取 `facts.needsHuman?.count > 0`（兼容传入数组）；有待拍板项时列示 `facts.questions` 条目（若 `questions` 为空则回退列示 `facts.artifactPlan` 中 `action === 'ask-human'` 项，再回退 `kinds`），彻底消除顶部执行摘要与文末 S2 停步门禁的自相矛盾。
2. **空目录 `--bootstrap-empty` 后移首次提交（`scripts/equip.mjs` 771L -> ~776L；`scripts/lib/equip-bootstrap.mjs` 666L -> ~670L）**：
   - `scripts/lib/equip-bootstrap.mjs:312-367`：导出 `createFirstCommit`，`bootstrapEmpty` 新增选项 `deferCommit = false`（默认 `false` 保持单测直调向后兼容；为 `true` 时仅 `git init` 并返回 `{ gitInitialized, created, names }` 暂缓提交）。
   - `scripts/equip.mjs:717-743`：CLI 执行 `--bootstrap-empty` 时传 `{ ..., deferCommit: true }`；在 `equip()`、`installGitHooks()`、`generateInitialBootstrappedAgents()` 全部落盘完成后（或 `!existsSync(kitDir)` 提前返回前），若 `!dryRun && bootstrapResult.gitInitialized` 则执行 `bootstrapResult.firstCommit = createFirstCommit(target, bootstrapResult.created, { kebab: bootstrapResult.name })`（`git add -A` 将骨架 + `.agents/skills/` + `.githooks/` + `AGENTS.md` 一次纳入首提），确保交付即 0 未跟踪文件的干净仓库且 Day-1 worktree 完整自洽。
3. **单源 `formatEngineCommand` 消除 15+ 处相对路径/未引号路径/未展开占位符（`scripts/lib/text.mjs` 182L -> ~202L；`scripts/lib/survey-questions.mjs` 302L -> ~290L；`scripts/survey.mjs`；`scripts/lib/render.mjs`；`scripts/compose-agents.mjs`；`scripts/review.mjs`；`scripts/equip-ci.mjs`；`scripts/handoff.mjs`）**：
   - `scripts/lib/text.mjs`：提升导出 `quoteCliArg(value)`、`resolveEngineScript(fileName)` 与 `formatEngineCommand(fileName, args = [])`（基于 `import.meta.url` 解析本 skill 绝对 `scripts/<fileName>` 路径并对含空格路径自动加双引号）；
   - `scripts/lib/survey-questions.mjs` 删除本地重复 `quoteCliArg`/`resolveEngineScript`（L13-23），改用 `text.mjs` 并修复 L130、L135；
   - 统一替换全部面向目标仓的可执行指引：`scripts/survey.mjs:83,188`、`scripts/lib/render.mjs:314,490,492`、`scripts/compose-agents.mjs:525`、`scripts/review.mjs:334-335,377-378,497,502,505,511`、`scripts/equip-ci.mjs:158,211,241`（自动对 `${target}` 执行 `quoteCliArg`）、`scripts/handoff.mjs:614,665`（展开真实 `SKILL_ROOT` 与 `quoteCliArg(target)`，彻底消除未展开的 skill 目录与项目占位字面量）。
4. **移除 `commandChain` 过早串入的 `protectBranchCommand`（`scripts/lib/survey-questions.mjs:286`）**：
   - 保留返回的 `protectBranchCommand` 字段（仍由 `render.mjs:517` 独立列示供 `check.yml` 落盘并推送后手工运行），从 L286 `commandChain` 中移除 `protectBranchCommand`，仅串联 `[backupCommand, equipCommand]`。

#### C3：规划 worktree 穿透、沙箱晋升 `--task`、全链路三权分立硬门禁与 `[NEXT STEP]` 闭环
1. **规划 worktree 透明穿透与主文档排序（`plan-index.mjs` 578L -> ~615L；`plan-next.mjs` 679L -> ~645L；`doc-plan-ops.mjs` 758L -> ~772L；`doc-plan.mjs` 747L -> ~762L；`doc-plan-clarify.mjs` 391L -> ~395L）**：
   - 将 `kit/skills/lib/plan-next.mjs:34-70` `resolveExplicitDoc(repoRoot, mainRoot, file, preIndexedDocs)` 下沉导出至 `kit/skills/lib/plan-index.mjs`（Deletion Test：删除 `plan-next.mjs` 副本）；
   - `doc-plan.mjs`（`audit`/`approve`/`link`/`critique-pass`/`critique-reject`/`critique-continue`/`critique-override`/`archive`）、`doc-plan-ops.mjs`（`approveDoc`/`supersedeSpec`/`runCritiqueScopeSubcommand`）与 `doc-plan-clarify.mjs`（`clarifyDoc`）统一在直接路径未命中时调用 `resolveExplicitDoc(repoRoot, mainRoot, file)` 透明穿透活跃规划 worktree 解析真实 `abs` 与 `effectiveRoot`；
   - `doc-plan-ops.mjs:526` 将 `const primary = planned[planned.length - 1]` 改为按优先级 `prd > spec > todo` 选择（`const KIND_PRIO = { prd: 0, spec: 1, todo: 2 }`，`pair` 选 `spec`、`all` 选 `prd`）；
   - `doc-plan.mjs:438-441`：审计 `todo` 且存在 `related_spec` 时，读取对应 SPEC（穿透 worktree）核查其 `status`/`approved`；若 SPEC 尚未 `approved`，先引导运行 `doc-plan.mjs audit --file "<spec>"` 或 `critique-scope`/`approve`，仅当 SPEC 已 `approved` 时再输出 `flow.mjs start --case 4`。
2. **沙箱 `SANDBOX_PROMOTE_NEEDS_SPEC` 补 `--task` 与防孤立 PoC（`flow-sandbox.mjs` 785L -> ~787L；`workflow-policy-next.mjs` 666L -> ~668L；`doc-plan-ops.mjs`）**：
   - `kit/skills/dev-flow/scripts/flow-sandbox.mjs:558` 与 `kit/skills/lib/workflow-policy-next.mjs:444` 的 `doc-plan.mjs init` 指引均补全 `--task ${taskId}`；
   - `kit/skills/dev-plan/scripts/doc-plan-ops.mjs:380-393`：未显式传 `--task` 而按 `safeSlug` 推导 `effTaskId = sanitizeTaskId(safeSlug)` 后，若此前 `existingLedger` 为空，复查 `readTaskLedger(mainRoot, effTaskId)`；仅当命中沙箱或规划态账本（`existingLedger.sandboxMode === true || existingLedger.planning === true || ['planning', 'sandbox-iterating', 'sandbox-needs-spec'].includes(existingLedger.status)`）且 `existingLedger.worktreePath` 真实存在时才复用其 `writeRoot` / `planningWorktreeRel` / `planningBranch` 并跳过新建 `.worktrees/impl-*`，明确排除 `merged`、`TERMINAL_TASK_STATUSES` 及外环非沙箱活跃任务，既杜绝覆写沙箱账本/孤立 PoC，又避免错改无关外环或已合入待清理工作树。
3. **`submit -> next --handoff -> review-pack -> record` 令牌与审查位闭环（`workflow-helpers.mjs` 416L -> ~475L；`flow-next.mjs` 544L -> ~552L；`handoff-package.mjs` 785L -> ~792L）**：
   - `kit/skills/lib/workflow-helpers.mjs:266-272`：`buildSubmitNextSteps` 在需要独立审查时保持独立子代理硬提示前缀，命令统一收口为 `node ".agents/skills/dev-flow/scripts/flow.mjs" next --task ${taskId} --handoff`（签发一次性 `reviewToken` 并产出完整审查交接包）；
   - `kit/skills/dev-flow/scripts/flow-next.mjs:511-514`：文本输出模式在 `payload.phase === 'needs-review'` 且存在 `payload.reviewToken` 时，显式打印 `- 审查令牌: ${payload.reviewToken}` 与 `- 记结论命令: ${payload.recordCommand}`；
   - `kit/skills/lib/handoff-package.mjs:444, 624, 701, 704`：
     - L444：当 `role === 'reviewer' || role === 'human'` 时输出 `- 审查位：\`${ledger?.reviewWorktreePath ?? ...}\``（缺省提示由 `review-pack` 自动创建 `.worktrees/review-<taskId>`，实施位仅作参考标注只读）；
     - L624：将错误的 `last.verdict === 'fail' || last.verdict === 'changes_requested'` 修正为 `last.verdict === 'changes'`（与 `review-ledger.mjs:83` 枚举对齐）；
     - L701：`git checkout -- .` 补全 `-C "${ledger?.reviewWorktreePath || ...}"`（默认指向对应 `.worktrees/review-<taskId>` 审查位）；
     - L704：与 `review-gates.mjs:582` 统一口径，说明 `--evidence` 省略时自动复用同 HEAD 有效 `check-empirical` 回执，否则传实际运行命令与输出摘要。
4. **`verify` / `finalize` / `rework` 下一步分层与 `-C` 护栏（`workflow-helpers.mjs`；`flow-lifecycle-finalize.mjs` 362L -> ~368L；`flow-lifecycle-helpers.mjs` 790L -> ~784L；`flow-lifecycle.mjs` 736L -> ~738L）**：
   - 在 `kit/skills/lib/workflow-helpers.mjs` 新增单源 `buildPostVerifyNextSteps({ taskId, ledger, policy, evidence, currentHead, visualFilesChanged, empiricalVisualCheckRequired })`：
     - 沙箱态（`ledger.sandboxMode === true`）：引导 `node ".agents/skills/dev-flow/scripts/flow.mjs" promote --task ${taskId}`（绝不误导 `submit` 撞 `BLOCKED_SANDBOX_PROMOTE_REQUIRED`）；
     - 外环态：依据 `policy.requiredGates` 与 `evidence.gates`（及 `policy.smokeRequired`/`e2eObservation`/`empiricalVisualCheckRequired`）判定下一档缺失验证，若有缺失则输出 `flow.mjs verify --task ${taskId} --mode <missingTier>`，仅全部实证档位齐备后输出 `flow.mjs submit --task ${taskId} --agent <implId>`；
   - `flow-lifecycle-helpers.mjs:593-602` (`emitVerifyOutcomeOutput`) 与 `flow-lifecycle.mjs` 显式 `none` 路径统一调用 `buildPostVerifyNextSteps`（同时配合 C6 删除 L68 手写围栏，使 `flow-lifecycle-helpers.mjs` 净减至 `<= 784L`）；
   - `flow-lifecycle-finalize.mjs:340-341`：给 `git add -A && git commit` 补 `-C "${ledger.worktreePath}"`（工作树存在时），且 `verify` 指引带上首档必需 `--mode`（`rework` 在 `flow-lifecycle-helpers.mjs:152` 同理）。
5. **单源 `formatFlowStartCommand` 补全 7 处漏 `--agent`（`workflow-helpers.mjs` + 7 处调用点）**：
   - 在 `kit/skills/lib/workflow-helpers.mjs` 导出 `formatFlowStartCommand({ taskId, caseType, slug, spec, todo, prd, agent = '<implId>', extraFlags = '' })`，统一附带 `--agent ${agent}`；
   - 替换全部 7 处漏 `--agent` 的 `[NEXT STEP]`：`plan-next.mjs:343,416`、`workflow-policy-next.mjs:284,414`、`flow-lifecycle.mjs:534`（核对实态行号并覆盖所有 `flow.mjs start` 模板）、`session-orient.mjs:326`、`govern-state.mjs:545`。
6. **全生命周期三权分立 `merge` 硬门禁与单会话人类终审放行（`flow-merge.mjs` 734L -> ~764L；`review-empirical-state.mjs` 795L -> ~796L；`review-ledger.mjs` 730L -> ~731L）**：
   - **主调度不代合、实施者不自合、独立审查者直合**（对齐 `#1594`，零新增退出码，全部复用 `exit-codes.mjs` 已登记码）：
     - 在 `kit/skills/dev-flow/scripts/flow-merge.mjs:457-493` 定义角色正则 `NON_MERGE_COORDINATOR_RE = /(?:^|[-_.])(?:coordinator|orchestrator|dispatcher|planner)(?:$|[-_.])/i`；
     - `allowSingleSessionHuman` 严格限定为：`resolveHostMode(opts) === 'single-session' && Boolean(opts['human-approved'])` 且通过已导入的 `evaluateReleaseReason(opts.reason, { subject: '单会话人工终审理由' })`（`kit/skills/lib/evidence-substance.mjs:121`）实质理由校验；缺失或空洞理由立即返回 `BLOCKED_SHALLOW_OVERRIDE_REASON`（`EXIT.USAGE = 2`，已登记）；校验通过后仅豁免角色分离与独立审查记录校验并写入 `ledger.singleSessionHumanMerge` 审计记录，**全部实证/CI/故障注入/视觉/门禁弱化硬检 100% 保留**；
     - 严格按以下 5 段确定性顺序求值（守住 `Case >= 2` 自合底线与 `merge-authority: human` 契约，不造成任何门禁倒退）：
       1. **外层 `BLOCKED_SELF_MERGE` 守卫（保留在 `if (requiresReview)` 之外）**：`if (callerActor && !allowSingleSessionHuman && (requiresReview || (hasDevReview && Number(ledger.caseType ?? 3) >= 2) || Boolean(opts['reviewer-id'])) && implementerSet.has(callerActor))` -> `BLOCKED_SELF_MERGE`（`EXIT.FACT = 3`），继续覆盖 `requiresReview === false` 的 `Case >= 2` 与显式 `--reviewer-id` 自合拦截；
       2. **独立审查 PASS 与 closure 校验（`if (requiresReview && !allowSingleSessionHuman)`，绝不因 `merge-authority: human` 跳过）**：无合法 `revNorm` 或 `implementerSet.has(revNorm)` -> `BLOCKED_REQUIRES_INDEPENDENT_REVIEW`（`EXIT.FACT = 3`）；非 `stopLossActive` 时强制校验 `ledger.reviewPassed === true`（`BLOCKED_REVIEW_NOT_PASSED`）与 `validateReviewRecordClosure`；
       3. **保守仓人类合并授权守卫（位于审查者身份匹配之前，守住 `fixtures-e2e-gate.mjs:426` 退出码 4）**：`if (profile.mergeAuthority === 'human' && !opts['human-approved'])` -> `BLOCKED_HUMAN_MERGE_AUTHORITY`（`EXIT.HUMAN = 4`）；
       4. **三权分立审查者身份匹配守卫（`if (requiresReview && !allowSingleSessionHuman && !(profile.mergeAuthority === 'human' && opts['human-approved']) && !(stopLossActive && humanApprovedUnlock))`）**：未传显式调用者身份（`!callerActor`，未传 `--agent`/`--reviewer-id`）-> `BLOCKED_MISSING_ACTOR`（`EXIT.USAGE = 2`）；`NON_MERGE_COORDINATOR_RE.test(callerActor)` 或 `callerActor !== revNorm` -> `BLOCKED_ROLE_CANNOT_MERGE`（`EXIT.FACT = 3`），提示须由本次通过独立审查的审查人（`--agent ${effectiveReviewer}`）直接执行 `flow.mjs merge`；
       5. **合并前 SHA 与工作树门禁（`flow-merge.mjs:485-493`）**：调用 `validatePreMergeShaAndWorktree` 时显式传入 `requiresReview: requiresReview && !allowSingleSessionHuman`（继续严守 `evidence.headSha === currentHead` 与 `dirtyCount === 0`，避免单会话人类终审被 `BLOCKED_PRE_MERGE_SHA_MISMATCH` 死锁）；
     - 独立审查人 `review-pack.mjs record --verdict pass` 输出的 `nextSteps`：在 `kit/skills/dev-review/scripts/review-ledger.mjs:561` 将 `reviewerId` 透传给 `kit/skills/dev-review/scripts/review-empirical-state.mjs:327` `resolveRecordNextSteps`，在 `verdict === 'pass'` 时直接输出 `node ".agents/skills/dev-flow/scripts/flow.mjs" merge --task ${taskId} --agent ${reviewerId}`（`generic-git` 同步补 `--agent ${reviewerId}`）。
   - **全生命周期交接链角色自洽**：核对并确保 `triage -> init -> audit -> critique -> approve -> start -> claim -> edit -> finalize -> verify -> submit -> next --handoff -> review-pack -> record -> rework -> merge -> cleanup` 各节点 `nextSteps` 均指向正确角色命令。
7. **`flow-cleanup.mjs` 预演命令回显保留标志（`flow-cleanup.mjs` 604L -> ~612L）**：
   - `kit/skills/dev-flow/scripts/flow-cleanup.mjs:293-295`：按本次预演实际生效标志收集 `preservedFlags`（`--only-review-worktree`、`--keep-worktree`、`--keep-branch` / `--keep-local-branch` / `--keep-remote-branch`），拼接进 `confirmNext` 的确认命令，确保用户直接复制执行时 `previewHash` 100% 匹配。
8. **`verify-tools.mjs` 文本模式渲染 `unblockHints`（`verify-tools.mjs` 759L -> ~764L）**：
   - `kit/skills/dev-verify-tools/scripts/verify-tools.mjs:691-698`：在文本报告循环中对每条含非空 `r.unblockHints` 的结果逐行打印 `    提示: ${hint}`，并移除 L697 空洞的「请按提示处置」改由具体动作承接。

#### C4：文档静态门禁 / 死链 / 凭据 / 宿主路径 3 个现网 Bug 根治与三文件 799L 贴墙解除
1. **文档静态门禁与图谱单源化（`doc-graph.mjs` 799L -> ~765L；`profile.mjs` 719L -> ~716L；`workflow-policy.mjs` 799L -> ~730L；`govern-docs.mjs` 792L -> ~745L；`govern-evergreen.mjs` 327L -> ~285L；`scripts/lib/survey-scan.mjs`）**：
   - `kit/skills/lib/doc-graph.mjs`（严格保持 `SCC = 0`，绝不导入 `profile.mjs`）：
     - 导出单源 `TRANSLATED_DOCS_DIR_RE`、`decodeUriSafe`、`detectVitePressRoots` 及迁入的 `markdownTargetExists`（~25L）；
     - 删除 L56-115 漂移副本 `parseLocalDecisionMap` 与 `parseAgentsProfileDocLists`（-60L），由调用方通过 `options.decisionMap` / `options.profile` 传入（`profile.mjs:702` 已传入，`scripts/lib/survey-scan.mjs:60` 同步补传 `decisionMap`/`profile`）；`doc-graph.mjs` 净降至 **~765L**。
   - `kit/skills/lib/profile.mjs:674, 708`：删除过期 `TRANSIENT_OR_EXCLUDED_DOC_RE`（缺 `bugs|test-cases`）及向 `buildDocGraph` 传 `transientDocRe` 的覆写（修复 Bug1）。
   - `kit/skills/lib/workflow-policy.mjs`：
     - 删除 L82-90 拷贝 `SECRET_LITERALS`（修复 Bug2：PEM 跨行正则按行永不命中且绕过低熵占位豁免），改用 `credential-scan.mjs` 的 `matchSecretContentLine`（并对 PEM 起始行复用 `credential-scan.mjs` 完整正文判定）；
     - 删除 L249 `decodeUriSafe`、L348-353/L422-424 手写 `homedir()` 扫描及 L368-402 缺 VitePress 的手写死链循环（修复 Bug3），改用 `doc-graph.mjs` 的 `detectVitePressRoots` + `markdownTargetExists` + `decodeUriSafe`、`markdown-scan.mjs` 的 `scanLines` + `findHostAbsolutePathLeaks`；
     - 同步修正 L164 过期 JSDoc（区分 `highRisk`/门禁弱化/one-way 与 `Case >= 4` / 视觉策略三正交口径）；`workflow-policy.mjs` 净降至 **~730L**。
   - `kit/skills/dev-govern/scripts/govern-docs.mjs`（删除 L31-32, L38-54, L160 副本，改从 `doc-graph.mjs` 导入，降至 **~745L**）与 `kit/skills/dev-govern/scripts/govern-evergreen.mjs`（删除 L17, L21-39, L286 副本并重导出 `markdownTargetExists` 保持调用兼容，降至 **~285L**）。
2. **宿主机绝对路径脱敏单源化（`markdown-scan.mjs` 791L -> ~790L；`empirical-artifacts.mjs` 666L -> ~635L；`pr-selfcheck.mjs` 758L -> ~738L）**：
   - `kit/skills/lib/markdown-scan.mjs`：导入 `stripHomedirLeaks`（同源 `kit/skills/lib/git-core.mjs`，零新边），在 `findHostAbsolutePathLeaks` 同源位置导出 `redactHostAbsolutePaths(text, { replacer } = {})`，复用 `WIN_HOST_ABS_PATH_RE`/`POSIX_HOME_ABS_PATH_RE`/`POSIX_TMP_ABS_PATH_RE` 与 `isPlaceholderPathTail`/`isPlaceholderPathSeg`；
   - 删除 `empirical-artifacts.mjs:534-548, 592-594` 与 `pr-selfcheck.mjs:27-28, 81-85, 111-113` 两套平行正则及 `workflow-policy.mjs:348-353, 422-424`，统一委托 `markdown-scan.mjs`（并保持 `I_E9_2` 先脱敏后折叠字面量 `\n` 的顺序不变）。

#### C5：终态状态集 + 多生态命令探针 + CRLF/锁文件/清单单源 + E11 R2 Should Fix
1. **终态状态集单源（`plan-index.mjs`、`ledger.mjs` + 删除 10 处副本）**：
   - `kit/skills/lib/plan-index.mjs` 导出 `TERMINAL_DOC_STATUSES = Object.freeze(new Set(['implemented', 'done', 'archived', 'superseded', 'dropped']))`（与已有 `INERT_PLAN_STATUSES` 同源）；`kit/skills/lib/ledger.mjs` 导出 `TERMINAL_TASK_STATUSES = Object.freeze(new Set(['cleaned', 'aborted']))` 并复用 `TERMINAL_DOC_STATUSES`（注意核查 `plan-index.mjs` 已导入 `ledger.mjs` 的 `sanitizeTaskId`，为保持 `SCC = 0`，将 `TERMINAL_DOC_STATUSES` 导出放于 `ledger.mjs` 并在 `plan-index.mjs` 重导出！）；
   - `kit/skills/lib/plan-exit-gate.mjs:72` 删除漏掉 `'archived'` 的本地 `INERT_STATUS` 改用 `INERT_PLAN_STATUSES`；
   - 删除其余 7 文件副本：`visual-brief-store.mjs:29-30`、`visual-brief.mjs:83`、`flow-merge-claim.mjs:30`、`master-criteria-sync.mjs:17`、`plan-next.mjs:32`、`workflow-policy-next.mjs:17`、`doc-audit-helpers.mjs:141`。
2. **多生态命令探针双平面统一（`profile-sniffer-packages.mjs` 446L -> ~485L；`profile-sniffer.mjs` 500L -> ~495L；`scripts/lib/survey-ecosystem.mjs` 709L -> ~670L）**：
   - 将 `isInteractiveWatchTestScript`、`resolveNodeTestCommand` 与 Python `uv`/`poetry`/venv pytest 解析原语收敛至 `kit/skills/lib/profile-sniffer-packages.mjs`（依 `arch-rules`，`scripts/lib/**` 允许单向导入 `kit/skills/lib/**`）；
   - `kit/skills/lib/profile-sniffer.mjs:128-152` 改为调用已导入的 `resolveNodePackageManager(absDir, pkg)` 与 `resolveNodeTestCommand`（跳过 `vitest`/`--watch` 交互监听脚本，避免 `flow verify` 挂起；同时保留 L139 `wrapDir` 原型与定义行以维持既有故障注入 `I134` 锚点不断）；
   - `scripts/lib/survey-ecosystem.mjs` 重导出 `isInteractiveWatchTestScript`/`resolveNodeTestCommand` 保持外部测试兼容，Python 生态委托 `profile-sniffer-packages.mjs` 补齐 `uv run pytest`/`poetry run pytest` 探测，并保留 `I1326` 的根 workspace 覆盖 member crate 逻辑不变。
3. **CRLF / 锁文件 / `PF_MANIFEST_REL` / `pre-edit` 有效行数单源**：
   - `kit/skills/lib/tdd-facts.mjs:94-111`：删除脆弱 `/```yaml\n([\s\S]*?)```/` 正则，改用 `parseAgentsProfile(root)`（彻底修复 Windows CRLF 失效与误抓非 Dev Profile 块）；
   - `kit/skills/lib/static-gates.mjs:47-53`：`PACKAGE_LOCKFILES` 补全 7 种现代锁文件（`deno.lock`、`mix.lock`、`Podfile.lock`、`pubspec.lock`、`pdm.lock`、`rye.lock`、`pixi.lock`），`scripts/handoff.mjs:97-105` 删除重复定义改从 `static-gates.mjs` 导入 `LOCKFILE_NAMES`；
   - `kit/skills/lib/tool-owned.mjs` 导出单源 `PF_MANIFEST_REL = '.agents/skills/.pf-manifest.json'`，`scripts/lib/protocol.mjs:347` 重导出，`scripts/compose-agents.mjs:51`、`scripts/lib/agents-defaults.mjs:18`、`scripts/lib/compose-agents-helpers.mjs:22`、`scripts/lib/survey-reentry.mjs:30` 及 `kit/skills/` 内 5 处硬编码路径统一引用 `PF_MANIFEST_REL`；
   - `kit/skills/dev-edit/scripts/edit-gate.mjs:412`：`pre-edit` 行数检查将 `countTextLines(txt)` 替换为 `countEffectiveSourceLines(rel, txt)`（与 `post-edit`/`review-gates`/`govern-checks` 100% 对齐，修复 `.rs` 末尾 `#[cfg(test)]` 误告警）。

#### C6：Markdown 围栏状态机收敛（`SCC = 0` 且全量 `<= 800L`）
- `kit/skills/lib/markdown-scan.mjs` 仅导入 `exit-codes.mjs` 与 `git-core.mjs`（验证无环）；先将自身 3 处手写 `inFence = !inFence`（`stripHtmlCommentsOutsideFences` L594、`replaceSectionIfPresent` L680、`removeSectionIfPresent` L701）改为复用 `scanLines()`（净减约 14 行，为 C4 `redactHostAbsolutePaths` 腾出余量，文件总行稳定在 `~790L <= 800L`）；
- 将其余 19 个文件的 20 处手写 `inFence = !inFence` 全部收敛至 `scanLines()`：`doc-frontmatter.mjs:332`、`criteria-lock.mjs:50`、`doc-slice-graph.mjs:434`、`doc-templates.mjs:539`、`profile.mjs:341`、`doc-audit.mjs:400`、`flow-context.mjs:98`、`flow-lifecycle-helpers.mjs:68`、`pr-template-hydrate.mjs:63,85`、`issue-quality.mjs:61`、`doc-shape.mjs:299`、`doc-plan-clarify.mjs:142`、`critique-diff.mjs:113`、`github-parse.mjs:53`、`handoff-package.mjs:224`、`module-doc-extract.mjs:82,187`、`visual-brief-doc-extract.mjs:58,135`、`static-gates-comment-hygiene.mjs:71`、`survey-reentry.mjs:451`（仅保留 `scripts/handoff.mjs:149` 16MB 流式分块器）；
- 紧文件行数守卫：`doc-audit.mjs`(783L)、`handoff-package.mjs`(785L)、`static-gates-comment-hygiene.mjs`(786L)、`flow-lifecycle-helpers.mjs`(790L) 替换 `let inFence` 循环后均持平或净减 2–5 行，全量严格 `<= 800L`。

### 数据与状态变更

- **向后兼容的状态字段**：`ledger` 仅在单会话人类终审合并路径下新增可选审计字段 `singleSessionHumanMerge: { by, reason, at, headSha }`；其余任务账本、规划 Frontmatter 与 `.pf-manifest.json` Schema 均无破坏性变更。
- **既有 PR 正文平滑升级**：`collab-sync.mjs:141` 与 `pr-selfcheck.mjs` `checklistItemKey` 兼容旧版 `<summary>验收标准（...）</summary>` 及旧标签 `高风险两阶段故障注入自查`，下次刷新原地收敛为新文案且 0 重复行。

### 异常、回退与安全边界

- **URL 与路径安全**：`buildRepoFileWebUrl` 仅允许 `http(s)://` 且经 `encodeWebUrlChars` 编码（禁止 `javascript:`/`file:`/控制字符），`local-only`、`generic-git` 或缺 `ref` 时安全回退反引号路径；`redactHostAbsolutePaths` 全文零豁免剥离 `os.homedir()` 且先脱敏再折叠字面量 `\n`。
- **三权分立边界不松动**：单会话放行必须同时满足 `--host-mode single-session` + `--human-approved` + 实质 `--reason`；多代理宿主下严禁 `coordinator`/`orchestrator`/`planner`、实施者本人或非本次通过审查的第三者代合；视觉/故障注入/实证/门禁弱化硬门禁在单会话路径下依然全量生效。
- **循环依赖与单文件上限守卫**：`doc-graph.mjs` 不反向导入 `profile.mjs`；`ledger.mjs` 导出 `TERMINAL_DOC_STATUSES`、`plan-index.mjs` 重导出，避免 `plan-index <-> ledger` 成环；实施完成前须过 `preflight.mjs`、`edit-gate.mjs` 800L 与 `arch-rules` 全检。

### 实现顺序

1. **基础单源层（C4 + C5 + C6）**：先落盘 `markdown-scan.mjs`（`scanLines` 自身收口 + `redactHostAbsolutePaths`）、`doc-graph.mjs`（去重降行 + `markdownTargetExists`）、`ledger.mjs`/`plan-index.mjs`（终态状态集 + `resolveExplicitDoc`）、`tool-owned.mjs`/`static-gates.mjs`/`profile-sniffer-packages.mjs`，先消除紧文件 799L 贴墙并建立单源依赖基础；
2. **S1–S4 与协作渲染层（C1 + C2）**：落盘 `scripts/lib/text.mjs` `formatEngineCommand`、`render.mjs`、`equip.mjs`/`equip-bootstrap.mjs`、`survey-questions.mjs` 与 `platform-registry.mjs`/`collab-render.mjs`/`pr-selfcheck.mjs`/`pr-template-hydrate.mjs`/`plan-sync.mjs`/`collab-sync.mjs`/`flow-issue-core.mjs`；
3. **流转闭环与三权分立层（C3）**：落盘 `workflow-helpers.mjs` 单源 helper（`buildSubmitNextSteps`/`buildPostVerifyNextSteps`/`formatFlowStartCommand`）、`doc-plan*` 穿透、`flow-sandbox`/`flow-next`/`handoff-package`/`flow-lifecycle*`/`flow-merge`/`review-empirical-state`/`flow-cleanup`/`verify-tools`；
4. **同步内置套件与双向实证（C7）**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`，新增 `fixtures-ux-collab-deentropy.mjs` 与 `injections-data-ux-collab-deentropy.mjs`（`I1341..I1350`），精确同步既有受影响夹具与注入锚点，最后跑通全量门禁与故障注入复验。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 在 `flow-merge.mjs` 复用已有 `BLOCKED_MISSING_ACTOR` / `BLOCKED_ROLE_CANNOT_MERGE` / `BLOCKED_SELF_MERGE`（已选） | 零改动 `kit/skills/lib/exit-codes.mjs`，四类拦截精确映射到已登记四档退出码 | 100% 避免与并行切片 E12B 争抢 `exit-codes.mjs`，且任意合入顺序下 `exit-code-parity.mjs` 全绿 | 仅当外部监控系统需要把“协调者代合”与“非本轮审查者代合”拆成独立告警指标时，再在后续切片扩展新码 |
| 在 `exit-codes.mjs` 新增 `BLOCKED_COORDINATOR_MERGE_FORBIDDEN`（备选） | 在 E12A/E12B 之间跨切片同步修改 `exit-codes.mjs` | 破坏两切片严格文件互斥契约，且先合入任一分支会触发 `exit-code-parity.mjs` 报未引用/未登记码 | 单切片独占 `exit-codes.mjs` 且已有独立统计诉求时 |
| 在 `pr-template-hydrate.mjs` 把 GitHub `unfurlsBareIssueUrl` 改为 `false`（备选） | 全局禁用 GitHub 裸 URL 自动卡片 | 破坏独立评论与无前缀场景下的 GitHub 原生卡片能力及 `E9-C1` / `I_E9_1` 契约 | GitHub 平台完全移除裸 Issue URL 展开卡片特性时 |
| 为 `formatRichIssueRef` 保留默认行为并增加 `preferExplicitTitle` 选项（已选） | 默认行为零变更；仅 `- 关联工单：` 带前缀列表项显式渲染 `Fixes #N — [标题](url)` | 同时保住 GitHub 自动关闭语义、列表项标题可见性及 `E9-C1` 全部断言 | 无需改回 |
| `doc-graph.mjs` 直接导入 `profile.mjs` 消除重复解析（备选） | 让 `doc-graph.mjs` 调 `profile.mjs` 的 `readDecisionMap` | `profile.mjs` 已导入 `doc-graph.mjs`，会导致循环依赖（违反 `SCC = 0`） | 仅当把 `readDecisionMap` 下沉到更底层无依赖文件时才可直调 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/collab-render.mjs` | 修改 | C1.1 待审 `summaryLine` 与统一 `<summary>查看全部 ${total} 条验收标准</summary>`；C1.2 新增 `formatDocPathList` | PR/Issue 正文与摘要渲染 |
| `kit/skills/lib/platform-registry.mjs` | 修改 | C1.2 为 5 平台增 `blobWebPathSegment`，抽 `resolveProviderWebBase` 并导出 `buildRepoFileWebUrl` | PR/Issue 关联文档可点击链接 |
| `kit/skills/lib/pr-selfcheck.mjs` | 修改 | C1.2 `preferExplicitTitle`；C1.3 高风险故障注入标签与三态文案 + `SELFCHECK_NOTE_PREFIX_RE`；导出 `syncFaultInjectionSelfCheckLine`；C4 删 2 套宿主路径正则改调 `redactHostAbsolutePaths` | PR 自查与工单富引用 |
| `kit/skills/lib/pr-template-hydrate.mjs` | 修改 | C1.2 `## 关联 Issue 与文档` 列表化与 `blob/<ref>/<path>` 链接、`dedupRawBodyIssueRefs` 兼容列表前缀；C6 2 处 `inFence` 换 `scanLines()` | PR 首次与全量刷新正文 |
| `kit/skills/lib/collab-sync.mjs` | 修改 | C1.2 合入态刷新文档链接至默认分支；C1.3 `review_passed`/`merged` 同步回勾故障注入自查行 | `review-sync` 与 `flow-merge` |
| `kit/skills/lib/plan-sync.mjs` | 修改 | C1.2 透传 `remoteTarget`/`docRef` 将摘要与同步评论文档路径渲染为 `blob/<ref>/<path>` 链接（`<= 795L`） | Issue 托管规划摘要与同步评论 |
| `kit/skills/dev-flow/scripts/flow-inspect.mjs`、`flow-issue-core.mjs`、`kit/skills/lib/issue-quality.mjs` | 修改 | C1.4 `--create-issue` 支持仅带 `--spec`、`extractPlanDocContext` H1 回退、优先取 SPEC 标题；C6 `issue-quality.mjs:61` 换 `scanLines()` | `flow start --create-issue` |
| `scripts/lib/text.mjs`、`scripts/lib/render.mjs`、`scripts/equip.mjs`、`scripts/lib/equip-bootstrap.mjs`、`scripts/lib/survey-questions.mjs`、`scripts/survey.mjs`、`scripts/compose-agents.mjs`、`scripts/review.mjs`、`scripts/equip-ci.mjs`、`scripts/handoff.mjs` | 修改 | C2：`formatEngineCommand` 替换 15+ 相对/未引号/占位命令、`render.mjs` 修 `needsHuman`、`equip` 后移首提、`survey-questions` 移出 `protectBranchCommand`；C5 `handoff.mjs` 复用 `LOCKFILE_NAMES` | S1–S4 引擎与空目录起步 |
| `kit/skills/lib/plan-index.mjs`、`plan-next.mjs`、`kit/skills/dev-plan/scripts/doc-plan.mjs`、`doc-plan-ops.mjs`、`kit/skills/lib/doc-plan-clarify.mjs` | 修改 | C3：`resolveExplicitDoc` 下沉 `plan-index.mjs` 透明穿透规划 worktree、`prd > spec > todo` 选主文档、审 Todo 前核 SPEC、推导 `effTaskId` 后复查账本防孤立 PoC；C5/C6 删终态副本与 `inFence` | `doc-plan` 全子命令 |
| `kit/skills/dev-flow/scripts/flow-sandbox.mjs`、`kit/skills/lib/workflow-policy-next.mjs`、`kit/skills/lib/session-orient.mjs`、`kit/skills/dev-govern/scripts/govern-state.mjs` | 修改 | C3：`SANDBOX_PROMOTE_NEEDS_SPEC` 补 `--task`、统一调用 `formatFlowStartCommand` 补 `--agent`；C5 删终态状态副本 | 沙箱晋升与冷启动引导 |
| `kit/skills/lib/workflow-helpers.mjs`、`kit/skills/dev-flow/scripts/flow-next.mjs`、`kit/skills/lib/handoff-package.mjs`、`flow-lifecycle-finalize.mjs`、`flow-lifecycle-helpers.mjs`、`flow-lifecycle.mjs` | 修改 | C3：`buildSubmitNextSteps` 收口 `flow next --handoff`、新增单源 `buildPostVerifyNextSteps`/`formatFlowStartCommand`、`flow-next` 文本透出令牌与命令、`handoff-package` 印审查位/`-C`/修 `changes`/对齐 `--evidence`、`finalize` 补 `-C`；C6 删 `inFence` | 实施->实证->提审->盲审交接链 |
| `kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-review/scripts/review-empirical-state.mjs`、`kit/skills/dev-review/scripts/review-ledger.mjs`、`kit/skills/dev-flow/scripts/flow-cleanup.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools.mjs` | 修改 | C3：三权分立 `merge` 硬门禁 + 单会话人类终审放行、`resolveRecordNextSteps` 带 `--agent <reviewerId>`、`cleanup` 回显保留标志、`verify-tools` 文本输出 `unblockHints` | 审查直合、清理与验证工具 |
| `kit/skills/lib/doc-graph.mjs`、`profile.mjs`、`workflow-policy.mjs`、`markdown-scan.mjs`、`empirical-artifacts.mjs`、`kit/skills/dev-govern/scripts/govern-docs.mjs`、`govern-evergreen.mjs`、`scripts/lib/survey-scan.mjs` | 修改 | C4：3 个现网 Bug 根治、单源 `redactHostAbsolutePaths`、解除三文件 799L 贴墙；C6 `markdown-scan` 3 处与 `profile` 1 处 `inFence` 收敛 | 低风险文档门禁、常青体检与脱敏 |
| `kit/skills/lib/ledger.mjs`、`plan-exit-gate.mjs`、`visual-brief-store.mjs`、`visual-brief.mjs`、`flow-merge-claim.mjs`、`master-criteria-sync.mjs`、`doc-audit-helpers.mjs`、`scripts/lib/survey-ecosystem.mjs`、`profile-sniffer.mjs`、`profile-sniffer-packages.mjs`、`tdd-facts.mjs`、`static-gates.mjs`、`tool-owned.mjs`、`scripts/lib/protocol.mjs`、`edit-gate.mjs`、`scripts/lib/agents-defaults.mjs`、`scripts/lib/compose-agents-helpers.mjs`、`scripts/lib/survey-reentry.mjs`、`scripts/lib/survey-workspace.mjs`、`kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs`、`govern-retro.mjs`、`doc-slice-graph.mjs` | 修改 | C5：终态状态集/生态探针/CRLF/锁文件/`PF_MANIFEST_REL`/`pre-edit` 行数收敛；C6 其余 14 个文件手写 `inFence` 收敛至 `scanLines()` | 规划、嗅探、编辑门禁与套件管理 |
| `.agents/skills/**` | 同步生成 | 运行 `node scripts/equip.mjs .` 使 `.agents/skills/` 与 `kit/skills/` 字节级一致 | 本仓本地技能镜像 |
| `scripts/dev/fixtures-ux-collab-deentropy.mjs` (new)、`scripts/dev/injections-data-ux-collab-deentropy.mjs` (new) | 新增 | C7：覆盖 C1–C6 正反双向行为断言与 `I1341..I1350` 故障注入（全配 `alsoDropIn`） | 行为断言与故障注入复验 |
| 既有夹具与注入锚点精确同步集（不弱化任何断言） | 修改 | 详见下方「需要同步改的地方」精确清单 | 全量 `fixtures` 与 `verify-injections` |

- **对外可见的变化**：
  - PR/Issue 待审态验收进度改为 `独立审查待验 0/${total}（实施自检已完成，审查通过后自动勾选）`（复审带 `Round N`），折叠头统一 `查看全部 ${total} 条验收标准`；`## 关联 Issue 与文档` 全量列表项并附可点击 `blob/<ref>/<path>` 链接；高风险故障注入项明确审查权责并随审查通过自动回勾；
  - `flow.mjs merge` 在 `requiresReview` 场景下要求显式 `--agent <reviewerId>` / `--reviewer-id <reviewerId>` 且强制等于通过审查的审查人（拦截 `coordinator`/`orchestrator`/`planner` 代合），同时开放 `--host-mode single-session --human-approved --reason "<实质理由>"` 合法人类终审通道；
  - `doc-plan` 全子命令透明穿透活跃规划 worktree；`flow.mjs cleanup` 预演回显保留标志；`verify-tools.mjs run` 文本模式输出 `unblockHints`；S1–S4 输出绝对且带引号的引擎命令。
- **需要同步改的地方（精确既有夹具与注入锚点，严禁弱化任何断言）**：
  1. **C1 文案与结构同步**：`scripts/dev/fixtures-collab-invariants.mjs`（L451/497/710 待审进度行）、`scripts/dev/fixtures-criteria-projection.mjs`（L173-174/231/378/381/426/428 待审进度行）、`scripts/dev/fixtures-collab-lifecycle.mjs`（L101/301 `<summary>` 折叠标题）、`scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs`（L172/217/252/260 故障注入自查标签与已完成附注；L403 `preferExplicitTitle: true` 跨仓列表富链接断言）、`scripts/dev/fixtures-conv-s1.mjs`（L322 `planBootstrap` PR 正文 `Part of #169 — ...` 列表富链接断言）。
  2. **C2/C3/C4 既有注入锚点与引导夹具同步**：`scripts/dev/injections-data-flow-defects.mjs`（`I315` L55-61 改锚至 `scripts/equip.mjs` 后移的 `createFirstCommit` 调用点或 `equip-bootstrap.mjs` `createFirstCommit` 函数体，确保注入后 `fixtures-flow-defects.mjs:608` 真正变红不假绿）、`scripts/dev/injections-data-iterate-evolution.mjs`（`I217` L65-67 迁指单源 `kit/skills/lib/doc-graph.mjs` + `alsoDropIn`）、`scripts/dev/injections-data-w5-blind-fixes.mjs`（`I423` L64-65 同步 `flow.mjs next --task ${taskId} --handoff` 及对应夹具 `scripts/dev/fixtures-w5-blind-fixes.mjs`、`scripts/dev/fixtures-r5-plan-flow.mjs:152`）、`scripts/dev/injections-data-r6a.mjs`（`I604` L38 对齐升级后的 `allowSingleSessionHuman` 自合守卫行；`I606` L52-59 对齐 `workflow-policy-next.mjs:284` 的 `formatFlowStartCommand(...)` 调用）。
  3. **C3 三权分立 `merge` 既有夹具同步（仅将合法审后直合场景从 `coordinator`/缺省改为已通过审查的 `--agent <reviewerId>`，同时保留并增强 `coordinator` 被拦截的反面断言）**：`scripts/dev/fixtures-r6a-state.mjs`（L283/304 改用 `agent: 'reviewer-b'` 并新增 `agent: 'coordinator'` 报 `BLOCKED_ROLE_CANNOT_MERGE` 断言）、`scripts/dev/fixtures-r7-rootfix.mjs`（L462 改 `--agent reviewer-b`）、`scripts/dev/fixtures-flow.mjs`、`scripts/dev/fixtures-e2e-gate.mjs`、`scripts/dev/fixtures-local-backend.mjs`、`scripts/dev/fixtures-onboarding.mjs`、`scripts/dev/fixtures-parallel-dispatch.mjs`、`scripts/dev/fixtures-conv-s1-merge.mjs`、`scripts/dev/e2e-scenarios-lifecycle.mjs`、`scripts/dev/e2e-zip-harness.mjs`、`scripts/dev/blind-run-harness.mjs`（仅针对 `requiresReview === true` 且未带 `--human-approved` 的合法审后合并补全 `--agent <reviewerId>`；`fixtures-review-contracts.mjs:475,541` 同步验证 `record --verdict pass` 的 `nextSteps` 含 `--agent <reviewerId>`）。

## 五、冻结的验收标准

> 动手改代码前冻结；实现期间不顺手删减或放宽标准。每条必须能由一条命令或断言实证。

- [x] C1: PR/Issue 全生命周期协作面 4 项一致性根治落地——待审态（`submitted`/`reworked`）进度行输出 `独立审查待验 0/${total}（实施自检已完成，审查通过后自动勾选）`（复审带 `Round N`）且 `<summary>` 统一为 `查看全部 ${total} 条验收标准`（PR 与 Issue 同源）；`## 关联 Issue 与文档` 统一列表项保留自动关闭语义并展示真实 Issue 标题，关联文档在已知远端时渲染为 `blob/<ref>/<path>` 链接（待审指分支、合入指默认分支，`local-only` 保留反引号）；高风险故障注入自查改为 `高风险两阶段故障注入（待独立审查执行并自动回勾）` 并在审查通过后自动翻为 `[x] 高风险两阶段故障注入（独立审查已验证必红并干净还原 @ <ts>）`；`flow start --create-issue --spec` 未提供独立标题时优先取 SPEC 标题与 PR 标题同源；由 `node scripts/dev/fixtures.mjs --only ux-collab-deentropy` 与既有协作面夹具实证通过。
- [x] C2: S1–S4 与空目录起步 4 项 UX 断裂点根治——`render.mjs` 正确识别对象形态 `facts.needsHuman?.count > 0` 不再误报「无待拍板项」；`equip.mjs --bootstrap-empty` 将 `createFirstCommit` 后移至 `equip`/`hooks`/`AGENTS.md` 落盘之后（交付即 `git status --porcelain` 为空）；`scripts/lib/text.mjs` 导出单源 `formatEngineCommand` 替换 15+ 处相对 `node scripts/*.mjs`、未引号 `${target}` 与未展开的 skill 目录占位字面量；`survey-questions.mjs` 从 `commandChain` 移除 `protectBranchCommand`；由 `node scripts/dev/fixtures.mjs --only ux-collab-deentropy` 与 `node scripts/dev/preflight.mjs` 实证通过。
- [x] C3: 规划 worktree 穿透、沙箱晋升 `--task`、全链路三权分立硬门禁与 `[NEXT STEP]` 闭环——`resolveExplicitDoc` 下沉 `plan-index.mjs` 供 `doc-plan` 全子命令透明穿透，`pair`/`all` 按 `prd > spec > todo` 选主文档且审 Todo 前若关联 SPEC 未 `approved` 先引导审 SPEC；`SANDBOX_PROMOTE_NEEDS_SPEC` 补 `--task` 且 `doc-plan-ops.mjs` 推导 `effTaskId` 后复查账本仅对沙箱/规划态复用工作树（排除 `merged`、`TERMINAL_TASK_STATUSES` 与外环非沙箱活跃任务）防孤立 PoC；`buildSubmitNextSteps` 收口 `flow.mjs next --task <id> --handoff`，文本版 `flow next` 透出 `reviewToken`/`recordCommand`，`handoff-package.mjs` 展示 `reviewWorktreePath`、`git -C`、修 `last.verdict === 'changes'` 并对齐 `--evidence`；`emitVerifyOutcomeOutput` 区分沙箱（`promote`）与外环缺档（`verify --mode` / `submit`）且 `finalize` 补 `-C`；单源 `formatFlowStartCommand` 补齐 7 处 `flow start` 漏 `--agent`；`flow-merge.mjs` 保留外层 `BLOCKED_SELF_MERGE` 与 `merge-authority: human` 先判（不跳过独立审查 PASS/closure），硬拦截 `coordinator`/`orchestrator`/`planner`、缺 `--agent` 与非本轮通过审查者代合，同时 `review-empirical-state.mjs` 在 `record --verdict pass` 输出 `--agent <reviewerId>` 直合命令，并为显式 `--host-mode single-session --human-approved --reason`（经 `evaluateReleaseReason` 校验并透传 `validatePreMergeShaAndWorktree`）放行人类终审（保留全部实证/故障注入/视觉门禁）；`flow-cleanup.mjs` 预演回显 `--only-review-worktree`/`--keep-*` 匹配 `previewHash`；`verify-tools.mjs` 文本模式渲染 `r.unblockHints`；由 `node scripts/dev/fixtures.mjs --only ux-collab-deentropy` 与全量 `fixtures.mjs` 实证通过。
- [x] C4: 文档静态门禁、死链、凭据与宿主路径 3 个现网 Bug 根治并解除三文件 799L 贴墙——删除 `profile.mjs` 过期 `TRANSIENT_OR_EXCLUDED_DOC_RE` 归拢 `doc-graph.mjs`（删漂移解析，`SCC = 0` 且降至 `<= 770L`）；`workflow-policy.mjs` 修复 L164 JSDoc、复用 `credential-scan.mjs` 修复 PEM 跨行正则失效与低熵豁免、复用 `doc-graph.mjs` `detectVitePressRoots`/`markdownTargetExists` 修复 VitePress 死链误报（降至 `<= 740L`）；`govern-docs.mjs`（降至 `<= 755L`）与 `govern-evergreen.mjs` 消除重复副本；`markdown-scan.mjs` 导出单源 `redactHostAbsolutePaths` 并删除 `empirical-artifacts.mjs`/`pr-selfcheck.mjs`/`workflow-policy.mjs` 3 套平行宿主路径正则；由 `node scripts/dev/fixtures.mjs --only ux-collab-deentropy` 与 `node .agents/skills/dev-edit/scripts/edit-gate.mjs --changed --json` 实证通过。
- [x] C5: 终态状态集、多生态命令探针、CRLF/锁文件/清单单源与 E11 R2 Should Fix 收敛——单源导出 `TERMINAL_DOC_STATUSES`/`TERMINAL_TASK_STATUSES`，修复 `plan-exit-gate.mjs` 漏 `'archived'` 并删除 10 处散落副本；`profile-sniffer.mjs`/`profile-sniffer-packages.mjs` 与 `survey-ecosystem.mjs` 统一 `isInteractiveWatchTestScript` 过滤与 Python `uv`/`poetry` 命令探针；`tdd-facts.mjs` 改用 `parseAgentsProfile` 修复 CRLF 失效；`static-gates.mjs` `LOCKFILE_NAMES` 补齐 7 种现代锁文件并由 `handoff.mjs` 复用；`tool-owned.mjs` 单源导出 `PF_MANIFEST_REL` 替换散落定义与硬编码；`edit-gate.mjs` `pre-edit` 行数检查对齐 `countEffectiveSourceLines`；由 `node scripts/dev/fixtures.mjs --only ux-collab-deentropy` 实证通过。
- [x] C6: Markdown 围栏状态机收敛——`markdown-scan.mjs` 自身 3 处与其余 19 个生产文件共 23 处手写 `inFence = !inFence` 副本全部收敛至 `markdown-scan.mjs` `scanLines()`（仅保留 `scripts/handoff.mjs` 流式分块器），在 4 反引号嵌套 3 反引号及 `~~~` 场景下零状态翻转，且全量改动文件 `<= 800L`、模块依赖图 `SCC = 0`；由 `node scripts/dev/fixtures.mjs --only ux-collab-deentropy` 与 `node scripts/dev/preflight.mjs` 实证通过。
- [x] C7: 双向夹具、故障注入 `I1341..I1350` 与全量门禁闭环——新增 `scripts/dev/fixtures-ux-collab-deentropy.mjs`（覆盖 C1–C6 正反双向用例）与 `scripts/dev/injections-data-ux-collab-deentropy.mjs`（`I1341..I1350` 零编号冲突，涉及 `kit/` 项全配 `alsoDropIn` 指向 `.agents/skills/`），同步受影响既有夹具与注入锚点且不弱化任何断言；执行 `node scripts/equip.mjs . --check`、`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/verify-injections.mjs --only I134`、`node scripts/dev/e2e-zip-harness.mjs`、`node scripts/dev/merge-gate.mjs` 全部退出码 0。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`（全量改动位于隔离分支 `feat/ux-collab-lifecycle-and-deentropy`，无不可逆外部 Schema 破坏或发布动作）；回滚做法：合入前直接废弃分支或 `git reset --hard <baseSha>`，合入后在主干执行反向提交 `git revert <mergeCommit>` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/dev/merge-gate.mjs`。
- **高风险路径**：触及 `scripts/lib/` 与 `kit/`（均在 `AGENTS.md` 高风险路径清单内），须经独立审查者双门核验与两阶段故障注入验证（`I1341..I1350`）。
- **故障注入预演（`scripts/dev/injections-data-ux-collab-deentropy.mjs` (new)，`I1341..I1350`）**：
  - `I1341`（C1）：破坏 `kit/skills/lib/collab-render.mjs` 待审态 `summaryLine` 回退旧「实施自检」字样或破坏 `查看全部 ${total} 条验收标准`（`alsoDropIn: ['.agents/skills/lib/collab-render.mjs']`）-> `fixtures-ux-collab-deentropy` 必红；
  - `I1342`（C1）：关闭 `kit/skills/lib/collab-sync.mjs` 非全量刷新中审查通过后故障注入自查自动回勾或文档链接默认分支改写（`alsoDropIn: ['.agents/skills/lib/collab-sync.mjs']`）-> 必红；
  - `I1343`（C2）：还原 `scripts/lib/render.mjs` `Array.isArray(facts.needsHuman)` 恒假误判 -> 必红；
  - `I1344`（C2）：关闭 `scripts/equip.mjs` 后移的 `createFirstCommit` 导致空目录起步残留未跟踪文件 -> 必红；
  - `I1345`（C3）：关闭 `kit/skills/dev-plan/scripts/doc-plan-ops.mjs` 推导 `effTaskId` 后复查沙箱账本的复用守卫（`alsoDropIn: ['.agents/skills/dev-plan/scripts/doc-plan-ops.mjs']`）-> 必红；
  - `I1346`（C3）：绕过 `kit/skills/dev-flow/scripts/flow-merge.mjs` 拦截 `coordinator` / 非本轮通过审查者代合的 `BLOCKED_ROLE_CANNOT_MERGE` 守卫（`alsoDropIn: ['.agents/skills/dev-flow/scripts/flow-merge.mjs']`）-> 必红；
  - `I1347`（C3）：关闭 `kit/skills/dev-flow/scripts/flow-cleanup.mjs` 预演命令对 `--only-review-worktree`/`--keep-*` 标志的回显（`alsoDropIn: ['.agents/skills/dev-flow/scripts/flow-cleanup.mjs']`）-> 必红；
  - `I1348`（C4）：关闭 `kit/skills/lib/workflow-policy.mjs` 对 `credential-scan.mjs` / `markdownTargetExists` 的单源委托（`alsoDropIn: ['.agents/skills/lib/workflow-policy.mjs']`）-> 必红；
  - `I1349`（C5）：在 `kit/skills/lib/profile-sniffer.mjs` 跳过 `resolveNodeTestCommand` 监听脚本过滤（`alsoDropIn: ['.agents/skills/lib/profile-sniffer.mjs']`）-> 必红；
  - `I1350`（C6）：在 `kit/skills/lib/markdown-scan.mjs` 将 `stripHtmlCommentsOutsideFences` 退回脆弱 `inFence = !inFence`（`alsoDropIn: ['.agents/skills/lib/markdown-scan.mjs']`）-> 必红。

## 澄清与补充记录

- 已确认（`#1594`）：全生命周期三权分立硬门禁——主调度（`coordinator`/`orchestrator`/`planner`）永不改源码、永不代提 PR/MR、永不代合 PR/MR；`flow-merge.mjs` 在 `requiresReview` 场景下要求显式调用者身份等于本次通过独立审查的审查人（复用已登记码 `BLOCKED_MISSING_ACTOR`/`BLOCKED_SELF_MERGE`/`BLOCKED_ROLE_CANNOT_MERGE`/`BLOCKED_REQUIRES_INDEPENDENT_REVIEW`，零改动 `exit-codes.mjs`），审查通过后由审查者本人直接合入，人类维护者在停损解锁/`merge-authority: human`/单会话显式 `--host-mode single-session --human-approved --reason` 路径下放行。
- 已确认（`#1596`/`#1597`）：与并行切片 E12B 确认严格文件互斥，E12A 不碰 `exit-codes.mjs`、`templates/*.md`、`AGENTS.md`、`README*.md`、`SKILL.md`、`references/*.md`、`kit/skills/dev-*/SKILL.md`、`review-pack.mjs`、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`。
- 已确认（Round 1 独立架构内审 `crit-slice-e12a-r1` `#1604` 全部 6 项 BLOCKER 吸收）：B1 补齐 `validatePreMergeShaAndWorktree` 的 `requiresReview: requiresReview && !allowSingleSessionHuman`；B2 改用已导入的 `evaluateReleaseReason(opts.reason, { subject: '单会话人工终审理由' })`；B3 保留 `BLOCKED_SELF_MERGE` 外层守卫、保证 `merge-authority: human` 不跳过独立审查 PASS/closure 且先于审查者身份匹配求值；B4 将 `doc-plan-ops.mjs` 隐式 slug 复用严格收紧为沙箱/规划态账本；B5 补齐 `fixtures-conv-s1.mjs:322`、`fixtures-dynamic-selfcheck-issue-links.mjs:403`、`fixtures-r5-plan-flow.mjs:152` 及 `profile-sniffer.mjs:139` `wrapDir` 保护；B6 将 `I315` 改锚至 `scripts/equip.mjs` 后移调用点并补录 `I606` 锚点同步。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `PRD`/`Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：按 C1–C7 全量落盘并跑通全量门禁：C1 根治 PR/Issue 待审态口径、折叠标题、列表富链接与 5 平台 `blob/<ref>/<path>` 链接、高风险故障注入自动回勾及 `--create-issue --spec` H1 标题同源；C2 根治 `render.mjs` 对象形态 `needsHuman` 误报、后移 `equip --bootstrap-empty` 首提至全量落盘后、单源 `formatEngineCommand` 替换 15+ 处命令指引并移出过早串入的 `protectBranchCommand`；C3 落地 `resolveExplicitDoc` 规划 worktree 穿透、沙箱防孤立 PoC 守卫、`submit -> next --handoff -> review-pack -> record` 闭环、单源 `buildPostVerifyNextSteps` / `formatFlowStartCommand`、三权分立 `merge` 硬门禁与单会话人类终审通道、`cleanup` 标志回显与 `verify-tools` `unblockHints` 文本输出；C4/C5/C6 根治 3 项文档静态门禁现网 Bug、收口 23 处 Markdown 围栏状态机、统一终态状态集/生态命令探针/CRLF/锁文件/`PF_MANIFEST_REL`/`pre-edit` 有效行数，关键文件均降至目标上限内（`doc-graph.mjs` 768L、`workflow-policy.mjs` 735L、`govern-docs.mjs` 752L、`plan-sync.mjs` 780L，全量 `<= 800L`、`SCC = 0`）；C7 新增 `fixtures-ux-collab-deentropy.mjs` 与 `I1341..I1350`，全量 `fixtures.mjs` 834/834、16 条定向故障注入与 `e2e-zip-harness.mjs` 全部绿灯。
- **与草案的差异**：两处安全与兼容性加固——(1) `platform-registry.mjs` `resolveProviderWebBase` 增补合法主机名/IPv6 正则拦截非法协议主机（如 `javascript:`）；(2) `markdown-scan.mjs` `redactHostAbsolutePaths` 增补可选 `includeAnyWinDrive` 选项，保持 `sanitizeRichIssueTitle` 对非系统目录 Windows 盘符路径（`D:\work\...`）的完整脱敏并保住 `I_E9_2` 顺序；`doc-graph.mjs` 经无环叶模块 `profile-sniffer-packages.mjs` 共用 `readDecisionMap`/`parseAgentsDocLists`，在保持 `SCC = 0` 的同时兼容无参 `buildDocGraph(dir)` 调用。
- **关联同步文件**：经 `node scripts/equip.mjs .` 同步 `.agents/skills/`（含 `.pf-manifest.json`）与 `kit/skills/` 字节级一致，并快进合并 `origin/main`（`8f76993`）确保零冲突。
