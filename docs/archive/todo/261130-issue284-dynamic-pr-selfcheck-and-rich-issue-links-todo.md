---
kind: todo
title: PR动态场景自查与跨平台富链接工单关联
status: done
created: 2026-11-30
updated: 2026-11-30
issue: 284
pr: null
branch: feat/dynamic-pr-selfcheck-and-rich-issue-links
owner: plan-slice-e8
plan_mode: autonomous
approved: false
done_at: 2026-11-30
task_id: dynamic-pr-selfcheck-and-rich-issue-links
planned_at: 9e25f0541887c67a53c4fe698209ecabe79f7371
related_prd: null
related_spec: ../specs/261130-issue284-dynamic-pr-selfcheck-and-rich-issue-links-spec.md
---

# PR动态场景自查与跨平台富链接工单关联

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / 基线 | `feat/dynamic-pr-selfcheck-and-rich-issue-links` @ `9e25f05` |
| 任务编号 | `dynamic-pr-selfcheck-and-rich-issue-links` |
| 负责人 / 审批 | plan-slice-e8 / `false` |
| 规划态 | `autonomous`（按仓内既有最佳模式与任务契约自主定案，零未决待拍板项） |
| 关联 Issue / PR / SPEC | #284 / 未关联 / `docs/archive/specs/261130-issue284-dynamic-pr-selfcheck-and-rich-issue-links-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue`、`docs/archive/specs/261130-issue284-dynamic-pr-selfcheck-and-rich-issue-links-spec.md` 及本分支最新提交。

## 任务范围与验证基准

- **影响路径**：
  - `kit/skills/lib/pr-selfcheck.mjs (new)`
  - `kit/skills/lib/pr-template-hydrate.mjs`
  - `kit/skills/lib/platform-registry.mjs`、`kit/skills/lib/platform.mjs`、`scripts/lib/platform/index.mjs`
  - `kit/skills/lib/github-parse.mjs`
  - `kit/skills/lib/doc-comments.mjs`、`kit/skills/lib/review-comment-render.mjs`
  - `kit/skills/dev-flow/scripts/flow-context.mjs`、`kit/skills/lib/collab-sync.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs`、`kit/skills/dev-review/scripts/review-sync.mjs`、`kit/skills/lib/task-backend.mjs`
  - `scripts/dev/injections-data-collab-lifecycle.mjs`、`scripts/dev/injections-data-collab-sync.mjs`
  - `docs/feature-map.json`、`docs/TDD.md`、`.agents/skills/`（经 `node scripts/equip.mjs .` 同步）
  - `scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs (new)`、`scripts/dev/injections-data-dynamic-selfcheck.mjs (new)`
- **复用既有模块**：`kit/skills/lib/workflow-policy.mjs`（三轴策略字段）、`kit/skills/lib/profile.mjs`（`parseAgentsProfile`、`isProfileExplicitNone`）、`kit/skills/lib/markdown-scan.mjs`（`scanLines`、`splitSections`、`findHostAbsolutePathLeaks`）、`kit/skills/lib/git-core.mjs`（`containsHomedirLeak`）、`kit/skills/lib/collab-render.mjs`（`truncateAtSemanticBoundary`）、`kit/skills/lib/platform-registry.mjs`（`getHostingProvider`、`resolveRemoteTarget`）、`kit/skills/lib/git-fast.mjs`（`readGitConfigFast`）、`kit/skills/lib/local-issues.mjs`（`getLocalIssue` 经回调注入）、`scripts/dev/fixtures.mjs` 与 `scripts/dev/injections-data.mjs` 自动发现机制。
- **本期不做**：不触碰并行切片 E6（`scripts/dev/merge-gate.mjs`、`scripts/dev/fixtures.mjs`、`scripts/dev/fixtures-helpers.mjs`、`scripts/dev/verify-injections.mjs`、`.github/workflows/check.yml`）与 E7（`kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/static-evidence.mjs`、`kit/skills/lib/static-evidence-erd.mjs`、`kit/skills/lib/static-evidence-extractors.mjs`、`kit/skills/lib/visual-router.mjs`、`kit/skills/lib/visual-layout.mjs`、`kit/skills/lib/visual-render.mjs`）文件；不改动 `kit/skills/lib/collab-render.mjs`、`PR_SECTION_TITLES` 常量与 `REQUIRED_PROVIDER_METHODS` 必填契约；不引入渲染期同步网络请求与第三方依赖。
- **门型与回滚路径**：`two-way`；局部可逆改动，出问题直接 `git revert` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/dev/merge-gate.mjs` 即可回退。
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 必须对应一条可运行的命令或断言；完成并自测通过后勾选 `[x]`。

- [x] C1: 新增零第三方依赖叶模块 `kit/skills/lib/pr-selfcheck.mjs (new)`（不导入 `local-issues.mjs`，零非 GitHub 平台字面量），下沉并升级自查投影与富链接清洗逻辑；`platform-registry.mjs` 仅保留极简 5 平台声明与 `buildIssueWebUrl`；保证 `platform-registry.mjs`、`platform.mjs`、`pr-template-hydrate.mjs`、`pr-selfcheck.mjs (new)`、`flow-lifecycle.mjs` 及全仓产品 `.mjs` 均 `<= 800` 行、`SCC = 0`，不含任何 `project-forge` 专有硬编码，且 `node scripts/equip.mjs . --check` 退出码 0。
- [x] C2: `probeRepoSelfCheckCapabilities` 现场只读探测目标仓双语 README（根级 `README*.md >= 2`）、`docs/TDD.md`、`CHANGELOG.md` 与 `Dev Profile`（含 `smoke-verify: none` 及测试命令）；纯文档 PR 单测/夹具项标 `[x]` 并注明「本次纯文档改动，不适用」；复合条款严格守卫（多文档并列条款仅在全部提及文档均缺失时才标无文件不适用；含安全/凭据检查的复合条款在 `isDocsOnlyChange && !hasNoSecrets` 时严禁绕过安全核验误勾 `[x]`）；Case 1/2 归档与非契约文档同步项标注不适用；无自定义 PR 模板时的兜底正文按本次场景裁剪输出 `## 自查` 节。
- [x] C3: 复用既有 `policy`（`riskTier`、`visualCheckRequired`、`faultInjectionRequired`、`oneWayBoundaryHits`、`visualFilesChanged`、`doorType`）与 `evidence`/`ledger`（`buildVisualEvidenceView` 合并顶层与 `policy?.visualFilesChanged`），按冻结无嵌套系统附注前缀（避开 `待补充`）动态追加三轴必查项：UI 交互与浅深色实证（附件/观察/阻塞/待核四态）、高风险两阶段故障注入（`smoke-verify: none` 无测试或纯文档标不适用/`faultRecord.restoredAt` 标已完成/待核）与单向门兼容回滚自查；完整保留棕地模板人工 `[x]` 与自定义业务项；`mergeSelfCheckSection` 经 `scanLines` 跳过 `## 自查` 内代码围栏，连续多次刷新 0 重复追加且绝不误勾节外复选框。
- [x] C4: `kit/skills/lib/platform-registry.mjs` 单源声明 `github`/`gitlab`/`gitcode`/`gitee`/`gitea` 与 `generic-git` 的 Web URL 规则并导出 `buildIssueWebUrl`：优先 `explicitUrl`，官方 `gitlab.com` 用 `/-/issues/` 而自建非 `gitlab.com` 用 `/issues/`（兼容 GitLab CE 10.3.2），仅继承 `http(s)://` 端口绝不继承 `ssh://` 端口，支持 Gitee 字母数字 `ident` 且无 `explicitUrl`/`ident` 时优雅降级不造 404 链；`pr-selfcheck.mjs (new)` 导出 `sanitizeRichIssueTitle` / `formatRichIssueRef` / `formatRichIssueRefList`，同仓裸写 `Fixes #N`（`Part of #N` 保护总控单）、Fork 跨仓裸写 `Fixes owner/repo#N` 后跟 ` — [清洗标题](URL)`（含短串孤立反引号配平、宿主机路径脱敏/舍弃、控制字符与 `[]` 清洗、URL 括号编码），且 `github-parse.mjs` `parseBodyRelations` 正确提取含 `.`/多段群组 slug（如 `my.org/my.repo#279`、`group/sub/repo#N`）且绝不从展示标题内 `#M` 误提伪关单号。
- [x] C5: `pr-template-hydrate.mjs`（注入 `getLocalIssue` 回调且 `dedupRawBodyIssueRefs` 支持多段群组与富链接尾缀）、`doc-comments.mjs` 与 `review-comment-render.mjs` 全部单源复用 `formatRichIssueRefList`；`flow-context.mjs` 透出 `host`/`targetUrl`/`repoSlug`，`collab-sync.mjs`、`flow-lifecycle-hooks.mjs`、`flow-lifecycle.mjs`（L738 末尾追加不破 `I414`、净增 `<= 4` 行）、`flow-merge.mjs`（L620/L646）、`flow-merge-claim.mjs`（L430/L557）、`review-sync.mjs` 与 `task-backend.mjs` 零额外网络请求透传 `remoteTarget` 与 `ledger.issueContext`。
- [x] C6: 同步将既有注入锚点 `I_E1_5`（`scripts/dev/injections-data-collab-lifecycle.mjs`）与 `I_CS7`（`scripts/dev/injections-data-collab-sync.mjs`）迁至 `kit/skills/lib/pr-selfcheck.mjs (new)`；利用自动发现新增 `scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs (new)` 与 `scripts/dev/injections-data-dynamic-selfcheck.mjs (new)`（精确编号 `I1281`–`I1284`），覆盖纯文档、Case 2、UI 视觉、高风险单向门、棕地自定义、复合条款、多轮幂等、脏标题 E3 防护，以及 GitHub / 官方与自建 GitLab / Gitee（含 `ident` 与缺 `ident` 降级）/ GitCode / Gitea / SSH 端口隔离 / Fork 跨仓含 `.` 多段 slug / `local-only` 正反断言；`node scripts/dev/fixtures.mjs --domain dynamic-selfcheck-issue-links` 与 `node scripts/dev/verify-injections.mjs --only I_E1_5,I_CS7,I414,I1281,I1282,I1283,I1284` 均退出码 0。
- [x] C7: 同步更新 `docs/feature-map.json` 与 `docs/TDD.md` 登记 `kit/skills/lib/pr-selfcheck.mjs (new)`，严禁触碰并行切片 E6 与 E7 隔离文件，且 `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 与 `node scripts/dev/merge-gate.mjs` 全部退出码 0。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 扩展 `kit/skills/lib/platform-registry.mjs` 极简 5 平台声明与 `buildIssueWebUrl`（区分官方/自建 GitLab、SSH 端口隔离、Gitee `ident`），重导出至 `platform.mjs` 与 `scripts/lib/platform/index.mjs`，并加固 `github-parse.mjs` `parseBodyRelations` | `node scripts/dev/preflight.mjs` 通过平台语义对齐、平台锁定与 800 行预算检查 | 无 |
| 2 | 新增叶模块 `kit/skills/lib/pr-selfcheck.mjs (new)`（不导入 `local-issues.mjs`）实现 E3 标题清洗与富链接原语、能力探测、三轴动态自查、复合条款守卫、无模板兜底自查与围栏感知 `mergeSelfCheckSection` | `node scripts/dev/preflight.mjs --only-phase=suite` 验证 `<= 800` 行、`SCC = 0`、零第三方依赖、零 `MULTI_FORGE_CORE_RE` 越界 | 步骤 1 |
| 3 | 改造 `pr-template-hydrate.mjs`（合并 `policy?.visualFilesChanged`、多段 slug 去重、注入 `getLocalIssue`）、`doc-comments.mjs`、`review-comment-render.mjs` 及 `flow-context.mjs`/`collab-sync.mjs`/`flow-lifecycle-hooks.mjs`/`flow-lifecycle.mjs`（末尾追加保 `I414`）/`flow-merge.mjs`（L620/L646）/`flow-merge-claim.mjs`（L430/L557）/`review-sync.mjs`/`task-backend.mjs` | `node scripts/equip.mjs .` 后跑通 `node scripts/dev/fixtures.mjs --domain collab-sync`、`--domain collab-lifecycle` 与 `--domain locate-intake` 零回归 | 步骤 2 |
| 4 | 迁移 `I_E1_5` 与 `I_CS7` 锚点至 `pr-selfcheck.mjs (new)`，新增 `scripts/dev/fixtures-dynamic-selfcheck-issue-links.mjs (new)` 与 `scripts/dev/injections-data-dynamic-selfcheck.mjs (new)`（`I1281`–`I1284`），登记 `pr-selfcheck.mjs (new)` 至 `docs/feature-map.json` 与 `docs/TDD.md` | `node scripts/dev/fixtures.mjs --domain dynamic-selfcheck-issue-links` 与 `node scripts/dev/verify-injections.mjs --only I_E1_5,I_CS7,I414,I1281,I1282,I1283,I1284` 全绿 | 步骤 3 |
| 5 | 跑通 `edit-gate`、`preflight`、`fixtures`、`govern-audit` 与 `merge-gate` 全量闭环验证，确认未触碰 E6/E7 文件 | `node scripts/dev/merge-gate.mjs` 退出码 0 | 步骤 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 既有注入锚点 `I_E1_5`/`I_CS7`/`I414` 失配 | 下沉自查逻辑或改动 `flow-lifecycle.mjs:738` 头部签名 | 同步将 `I_E1_5`/`I_CS7` 迁至 `pr-selfcheck.mjs (new)`、`flow-lifecycle.mjs:738` 仅末尾追加参数，并在 C6 联跑 `--only I_E1_5,I_CS7,I414,I1281,I1282,I1283,I1284` |
| 外部脏标题触发 `BLOCKED_MALFORMED_MARKDOWN_BODY` | Issue 标题含宿主机绝对路径、短串孤立反引号、控制字符或未闭合标签 | `sanitizeRichIssueTitle` 无论长短均配平反引号、调用 `containsHomedirLeak`/`findHostAbsolutePathLeaks` 脱敏或丢弃标题，并对 URL 括号编码 |
| 自建旧版 GitLab 404 / SSH 端口污染 / Gitee 假数字链 | 硬拼 `/-/issues/`、复用 `ssh://` 端口或对无 `ident` Gitee 单拼数字 URL | 官方 `gitlab.com` 用 `/-/issues/`、自建用 `/issues/`；仅继承 `http(s)://` 端口；Gitee 缺 `explicitUrl`/`ident` 优雅降级 |
| 多轮刷新重复追加或复合条款绕过安全核验 | 系统附注含嵌套括号、围栏未跳过或纯文档先于凭据判定 | 冻结无嵌套附注前缀表（避开 `待补充`）、`mergeSelfCheckSection` 用 `scanLines` 跳过围栏、安全凭据判定先于纯文档不适用 |
| `platform-registry.mjs`/`platform.mjs`/`flow-lifecycle.mjs` 超 800L 或循环依赖 | 富链接清洗堆入 `platform-registry.mjs` 或 `pr-selfcheck.mjs (new)` 直引 `local-issues.mjs` | `platform-registry.mjs` 仅留极简声明与 `buildIssueWebUrl`，清洗下沉 `pr-selfcheck.mjs (new)` 并通过回调注入 `getLocalIssue` 保 `SCC = 0` |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（接手人先核对 `docs/archive/specs/261130-issue284-dynamic-pr-selfcheck-and-rich-issue-links-spec.md` 与 `plan_critique` 状态）
- **待拍板事项**：无
- **下一步第一件事**：完成 Round 2 独立 Critique 并批准规划后，由实施者在隔离工作树按步骤 1–5 落地并跑通 `node scripts/dev/merge-gate.mjs`。

## 澄清与补充记录

- 已吸收 Round 1 独立只读内审（`crit-slice-e8-r1`）全部 5 项 Must Fix 并同步更新 SPEC 与 Todo（C1–C7 逐字一致）。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `PRD`/`SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：`node scripts/dev/fixtures.mjs --domain dynamic-selfcheck-issue-links`（5/5 通过）、`node scripts/dev/fixtures.mjs --domain locate-intake`（5/5 通过）、`node scripts/dev/verify-injections.mjs --only I_E1_5,I_CS7,I414,I1281,I1282,I1283,I1284 --jobs 4`（7/7 必红）、`node .agents/skills/dev-edit/scripts/edit-gate.mjs --changed --json`（0 阻断）、`node scripts/dev/merge-gate.mjs`（12/12 全绿，随 `flow.mjs verify --tier gate` 绑定干净 HEAD）。
- **文档同步检查**：已同步 `.agents/skills/`（`equip.mjs . --check` 退出码 0）、`docs/feature-map.json`、`docs/TDD.md`、`docs/architecture-map.html`，并成对归档本切片 SPEC 与 Todo 至 `docs/archive/`。
- **遗留问题**：无。
