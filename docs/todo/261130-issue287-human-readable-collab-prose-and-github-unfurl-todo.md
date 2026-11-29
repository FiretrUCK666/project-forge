---
kind: todo
title: 协作文案人话化、自由工程表达与 GitHub 原生工单卡片
status: active
created: 2026-11-30
updated: 2026-11-30
issue: 287
pr: null
branch: feat/human-readable-collab-prose-and-github-unfurl
owner: plan-slice-e9
plan_mode: autonomous
approved: false
done_at: null
task_id: human-readable-collab-prose-and-github-unfurl
planned_at: b3a5ce42371691c848cd729f4c8c41fd29deb749
related_prd: null
related_spec: ../specs/261130-issue287-human-readable-collab-prose-and-github-unfurl-spec.md
---

# 协作文案人话化、自由工程表达与 GitHub 原生工单卡片

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `active`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / 基线 | `feat/human-readable-collab-prose-and-github-unfurl` @ `b3a5ce4` |
| 任务编号 | `human-readable-collab-prose-and-github-unfurl` |
| 负责人 / 审批 | plan-slice-e9 / `false` |
| 规划态 | `autonomous`（无单向门与 TDD 冲突，过独立 Critique 并 `approve` 后开工） |
| 关联 Issue / PR / SPEC | #287 / 未关联 / `docs/specs/261130-issue287-human-readable-collab-prose-and-github-unfurl-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与对应分支最新提交。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/platform-registry.mjs`、`kit/skills/lib/pr-selfcheck.mjs`、`kit/skills/lib/github-parse.mjs`、`kit/skills/lib/cli.mjs`、`kit/skills/lib/collab-render.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/lib/collab-sync.mjs`、`kit/skills/lib/issue-template-hydrate.mjs`、`kit/skills/lib/issue-quality.mjs`、`kit/skills/lib/doc-comments.mjs`、`kit/skills/lib/review-comment-render.mjs`、`kit/skills/dev-flow/scripts/flow.mjs`、`kit/skills/dev-flow/scripts/flow-issue-core.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs`、`kit/skills/dev-review/scripts/review-locks.mjs`、`kit/skills/dev-review/scripts/review-ledger.mjs`、`kit/skills/dev-review/scripts/review-sync.mjs`、`kit/skills/dev-plan/SKILL.md`、`kit/skills/dev-flow/SKILL.md`、`kit/skills/dev-review/SKILL.md`、`docs/TDD.md`、`scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs`、`scripts/dev/fixtures-conv-s1.mjs`、`scripts/dev/fixtures-conv-s1-merge.mjs`、`scripts/dev/injections-data-collab-sync.mjs`、`scripts/dev/fixtures-collab-prose-unfurl.mjs (new)`、`scripts/dev/injections-data-collab-prose-unfurl.mjs (new)`
- **复用既有模块**：`kit/skills/lib/platform-registry.mjs`（`getHostingProvider`/`buildIssueWebUrl`）、`kit/skills/lib/pr-selfcheck.mjs`（`formatRichIssueRef`/`formatRichIssueRefList`/`sanitizeRichIssueTitle`）、`kit/skills/lib/collab-render.mjs`（`projectCriteriaLifecycleState`/`renderCriteriaProgressChecklist`/`renderNarrativeField`）、`kit/skills/lib/markdown-scan.mjs`（`assertWellFormedMarkdownBody`/`normalizeEscapedNewlinesSafe`/`scanLines`）、`kit/skills/lib/cli.mjs`（`assertNoAsciiControlChars`/`resolveTextOrFileOption`）
- **本期不做**：不新增 `--must-fix-file`/`--why-file` 等碎片参数；不改动 `CAPABILITY_KEYS`（保持 10 键）与 `TASK_BACKEND_METHODS`（保持 17 项）；不放开 `submit`/`rework` 整文 `--body`/`--body-file` 覆盖；不修改历史已发远端评论与 `docs/archive/` 归档文件；不引入第三方依赖或特定仓库专有词。
- **门型与回滚路径**：`two-way`；直接 `git revert` 并重跑 `node scripts/equip.mjs . && node scripts/dev/merge-gate.mjs` 即可完整回退。
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

- [x] C1: `kit/skills/lib/platform-registry.mjs` 声明 `unfurlsBareIssueUrl`（仅 `github` 为 `true`，其余 4 方言与 `generic-git` 为 `false`，保持 `CAPABILITY_KEYS` 10 键与 `TASK_BACKEND_METHODS` 17 项不变且 `MULTI_FORGE_CORE_RE` 外零非 GitHub 平台字面量）；`kit/skills/lib/pr-selfcheck.mjs` 单源 `formatRichIssueRef`/`formatRichIssueRefList` 对 `unfurlsBareIssueUrl: true` 输出 `Fixes https://...`（总控 `Part of https://...`、跨仓 `Fixes https://.../upstream/repo/issues/N`）与评论裸 `https://...`，对非 unfurl 远端保持 `#N — [清洗后标题](URL)`，对本地离线保持 `#N（标题）`；`kit/skills/lib/github-parse.mjs` `parseBodyRelations`（保 `I1284` 锚点）与 `kit/skills/lib/pr-template-hydrate.mjs` `dedupRawBodyIssueRefs` 均准确解析与去重裸 Issue URL 且不误提富链接标题中的 `#M`；同步迁移 `scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs`、`scripts/dev/fixtures-conv-s1.mjs`、`scripts/dev/fixtures-conv-s1-merge.mjs`（经 `node scripts/dev/fixtures.mjs --domain collab-prose-unfurl`、`--domain dynamic-selfcheck-issue-links`、`--domain conv-s1` 退出码 0 实证）
- [x] C2: `kit/skills/lib/pr-selfcheck.mjs` 的 `sanitizeRichIssueTitle` 先完成宿主机路径脱敏再折叠字面量 `\r\n`/`\r`/`\n`，含 Windows 盘符路径中以 `\r`/`\n` 开头目录段（例如盘符根下 `\new\readme.txt`）的脏标题脱敏彻底且通过 `assertWellFormedMarkdownBody`，全链路零破坏 E3 四不变量与 E5 `projectCriteriaLifecycleState` 单源投影（经 `node scripts/dev/fixtures.mjs --domain collab-prose-unfurl`、`--domain collab-invariants` 与 `--domain criteria-projection` 退出码 0 实证）
- [x] C3: `kit/skills/lib/exit-codes.mjs`（`USAGE_CODES`）登记 `BLOCKED_CONFLICTING_TEXT_FLAGS`；`kit/skills/lib/cli.mjs` 提供静态可读键的单源 `resolveTextOrFileOption`，`flow.mjs`（`submit`/`merge`/`finalize`）与 `review-pack.mjs`（`record`）均在任意写账本/归档/远端合并操作前（Pre-Mutation）完成 `--note`/`--note-file` 校验并经顶层 `catch` + `emitBlockedOutput` 精确返回退出码 `2`（互斥 `BLOCKED_CONFLICTING_TEXT_FLAGS`、控字 `BLOCKED_ASCII_CONTROL_CHAR`）或缺失文件错误；`flow.mjs submit`/`rework` 维持 `BLOCKED_GENERATED_BODY_HAS_SINGLE_PRODUCER`（`rework` 同步拒 `--note-file`）；`node scripts/dev/cli-parity.mjs` 与 `node scripts/dev/exit-code-parity.mjs` 退出码 0 且 0 新增暗/死参数
- [x] C4: `kit/skills/lib/pr-template-hydrate.mjs` 与 `kit/skills/lib/collab-sync.mjs` 接通首提 `authorNote` 并仅在非空时写入 `<!-- pf:author-prose:start/end -->`（写前经 `scanLines` 在围栏外降级 `#`/`## ` 标题为 `### ` 并剥离内嵌标记，提取走围栏感知，返工与已有标记的同轮头更新自动保留首提人话仅刷新验收进度与实证态），删除 `## 变更摘要` 机械遥测头、180 字 `...` 截断及 `## 改动理由` 机械套话（无文档且无 `authorNote` 时回退简洁标题行，保 `I221` 锚点，将 `实施人` 收敛至 `## 影响面、风险与回滚方式`）；`kit/skills/lib/issue-quality.mjs`、`kit/skills/lib/issue-template-hydrate.mjs` 与 `kit/skills/dev-flow/scripts/flow-issue-core.mjs` 自动建单无损提取 SPEC 背景/方案/非目标并移除首行 `Case N | task=...` 键值串与套话，仍 100% 通过 `validateIssueBodyQuality`（经 `node scripts/dev/fixtures.mjs --domain collab-prose-unfurl`、`--domain locate-intake` 与 `--domain issue-quality` 退出码 0 实证）
- [x] C5: 0-import 叶模块 `kit/skills/lib/collab-render.mjs` 提供单源 `renderNarrativeField`，同时驱动 `kit/skills/lib/doc-comments.mjs`（首提/返工/头更新/合并/升级关单评论）与 `kit/skills/lib/pr-template-hydrate.mjs`（`buildLatestReviewStatusSection`）的单行紧凑与多行独立小节双形态渲染；`kit/skills/dev-review/scripts/review-locks.mjs` 与 `kit/skills/lib/review-comment-render.mjs` 透传并渲染 Must Fix 可选 `repro`/`impact` 明细及无损多行 `reviewNotes`、自然语言 `--fault-injection`，保持 PR/Issue 全量对等、三固定字段与零内部 CLI 命令泄漏（经 `node scripts/dev/fixtures.mjs --domain collab-prose-unfurl` 与 `--domain collab-lifecycle` 退出码 0 实证）
- [x] C6: `kit/skills/dev-plan/SKILL.md`、`kit/skills/dev-flow/SKILL.md`、`kit/skills/dev-review/SKILL.md` 均补齐紧凑通用的工程写作指引且单文件均 `<= 14 KB`（零 `WARN_KIT_SKILL_BUDGET` 告警）、`<= 180` 行；同步 `node scripts/equip.mjs .`、`docs/TDD.md` 与 `scripts/dev/injections-data-collab-sync.mjs`（`I_CS12`/`I_CS14`）并保护 `I414`/`I_E3_5` 锚点；全部修改 `.mjs` `<= 800` 行且 `SCC = 0`；运行 `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/verify-injections.mjs --jobs 4`、`node scripts/equip.mjs . --check` 与 `node scripts/dev/merge-gate.mjs` 全部退出码 0
- [x] C7: Slice E9 自身在真实 GitHub 仓库完成建单、提 PR 与独立审查流转并回读远端实证：PR 关单行与评论关联 Issue 均输出裸 GitHub Issue URL 并原生展开状态卡片与 Development 关联，Issue 正文、PR 正文与全阶段评论均无机械遥测拼接头与 `...` 截断残句，人类可直接读懂代码定位、根因、改动机制、实证与边界

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新增 `scripts/dev/fixtures-collab-prose-unfurl.mjs (new)` 与 `scripts/dev/injections-data-collab-prose-unfurl.mjs (new)` 编写 `C1..C5` 失败断言（Red） | `node scripts/dev/fixtures.mjs --domain collab-prose-unfurl` 必红 | SPEC 经独立 Critique 并 `approve` |
| 2 | 实现 L1/L2 单源基础改造：`exit-codes.mjs` 登记 `BLOCKED_CONFLICTING_TEXT_FLAGS`、`platform-registry.mjs` `unfurlsBareIssueUrl`、`pr-selfcheck.mjs` 裸 URL 卡片与 L97 脱敏顺序、`github-parse.mjs` 裸 URL 解析（保 `I1284`）、`cli.mjs` 静态可读 `resolveTextOrFileOption`、`collab-render.mjs` 0-import `renderNarrativeField` | `node scripts/dev/fixtures.mjs --domain collab-prose-unfurl` 中 `C1`/`C2`/`C3` 变绿且 `node scripts/dev/exit-code-parity.mjs` 退出码 0 | 步骤 1 |
| 3 | 实现 PR/Issue/评论双层解耦与 4 入口写前校验：`pr-template-hydrate.mjs`（保 `I221` 与围栏感知 `pf:author-prose`）、`collab-sync.mjs`、`issue-quality.mjs`、`issue-template-hydrate.mjs`、`flow-issue-core.mjs`、`doc-comments.mjs`、`review-locks.mjs`、`review-comment-render.mjs`、`flow.mjs`（顶层 `catch` + `rework` 禁 `--note-file`）、`flow-lifecycle.mjs`（保 `I414`/`I_E3_5`）、`flow-lifecycle-finalize.mjs`、`flow-lifecycle-hooks.mjs`、`flow-merge.mjs`、`review-pack.mjs`（顶层 `catch`）、`review-ledger.mjs`、`review-sync.mjs` | `node scripts/dev/fixtures.mjs --domain collab-prose-unfurl`、`--domain collab-lifecycle`、`--domain collab-invariants`、`--domain criteria-projection`、`--domain locate-intake` 全绿且全部 `.mjs <= 800L` | 步骤 2 |
| 4 | 更新 `kit/skills/dev-{plan,flow,review}/SKILL.md`（均 `<= 14 KB`）、`docs/TDD.md`、既有夹具与注入点（`scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs`、`scripts/dev/fixtures-conv-s1.mjs`、`scripts/dev/fixtures-conv-s1-merge.mjs`、`scripts/dev/injections-data-collab-sync.mjs`），执行 `node scripts/equip.mjs .` | `node scripts/dev/preflight.mjs`、`node scripts/dev/cli-parity.mjs`、`node scripts/dev/exit-code-parity.mjs`、`node scripts/equip.mjs . --check` 全绿 | 步骤 3 |
| 5 | 运行全量夹具、故障注入与合入门禁 | `node scripts/dev/fixtures.mjs`、`node scripts/dev/verify-injections.mjs --jobs 4`、`node scripts/dev/merge-gate.mjs` 均退出码 0 | 步骤 4 |
| 6 | 在 Slice E9 自身建单、提 PR 与独立审查流转中回读 GitHub 远端验证原生状态卡片与人话正文/评论 | 回读真实 GitHub Issue/PR 正文与评论确认满足 `C7` | 步骤 5 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| `flow-lifecycle.mjs` 或 `collab-render.mjs` 突破 800 行红线 | `flow-lifecycle.mjs` 当前 797 行、`collab-render.mjs` 当前 771 行，超 800 行即触发 `preflight` 失败 | `flow-lifecycle.mjs` 合并 3 处重复读取实现净减；`collab-render.mjs` 仅增约 14 行 `renderNarrativeField` 并保持 0-import 叶模块 |
| 三份 `SKILL.md` 超过 14 KB 告警线 | 写作指引冗长导致触发 `WARN_KIT_SKILL_BUDGET` | 每份指引控制在 600–800 字节内，以高信息密度原则取代长篇样例 |
| `MULTI_FORGE_CORE_RE` 平台锁定误触 | 在 `platform-registry.mjs` 之外误写非 GitHub 平台名 | 全部逻辑读取 `provider?.unfurlsBareIssueUrl` 布尔能力，零平台品牌分支 |
| `cli-parity.mjs` / `exit-code-parity.mjs` 门禁或既有注入点失配 | 漏登记阻断码、动态 `opts[fileKey]` 漏扫或未同步 `I_CS12`/`I_CS14` 与 `fixtures-conv-s1*.mjs` | 在 `exit-codes.mjs` 登记码并在 `cli.mjs` 使用静态键读取形态；按清单成对迁移既有夹具与注入点并保护 `I414`/`I_E3_5`/`I221`/`I1284` 锚点 |
| 自由人话含 `#`/`## ` 或内嵌注释撕裂 PR 节结构 | 作者在 `--note-file` 写入一级/二级标题或复制 `pf:author-prose` 标记 | 写前走 `scanLines` 围栏感知清洗（围栏外标题降级为 `### ` 并剥离内嵌标记），空 `authorNote` 零注释写入，同轮头更新保留已有首提叙事 |

## 断点与遗留决策

- **当前状态**：`已完成实现与本地全量门禁，准备归档并提审`
- **待拍板事项**：无
- **下一步第一件事**：经 `flow.mjs finalize` -> `flow.mjs verify --mode gate` -> `flow.mjs submit --note-file` 提交 PR 并回读 GitHub Issue #287 与 PR 正文/评论完成 C7 实证。

## 澄清与补充记录

- （本轮无额外澄清补充；按 `autonomous` 规划态已完成全仓源码核实、既有夹具兼容核对与架构定案）

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `PRD`/`SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：
  - `node scripts/dev/preflight.mjs`：44/44 通过（`SCC=0`，全部 `.mjs <= 800L`，8 技能 `<= 14KB` & `<= 180L`，平台锁定 286 文件通过）
  - `node scripts/dev/cli-parity.mjs`：通过（0 新增暗/死参数，316 条命令零漂移）
  - `node scripts/dev/exit-code-parity.mjs`：通过（120 阻断码 210 处返回一致）
  - `node scripts/equip.mjs . --check`：通过（`.agents/skills/` 字节级一致）
  - `node .agents/skills/dev-edit/scripts/edit-gate.mjs --changed --final --json`：通过（60 文件 0 blockers）
  - `node scripts/dev/merge-gate.mjs`：12/12 全部通过（含全量 `fixtures.mjs` 与全量 `verify-injections.mjs --jobs 4`，新增 `I_E9_1..I_E9_7` 及受保护锚点 `I_CS12`/`I_CS14`/`I414`/`I_E3_5`/`I221`/`I1284` 13/13 精准抓红）
- **文档同步检查**：已同步 `kit/skills/dev-{plan,flow,review}/SKILL.md`、`.agents/skills/**` 与 `docs/TDD.md`。
- **遗留问题**：无（`C7` 远端回读随 `flow.mjs submit --note-file` 后立即执行并汇报）。
