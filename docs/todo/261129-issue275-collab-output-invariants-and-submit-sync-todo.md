---
kind: todo
title: 对外协作产物单出口结构不变量、路径隐私脱敏与提审态同步闭环
status: active
created: 2026-11-29
updated: 2026-11-29
issue: 275
pr: null
branch: feat/collab-output-invariants-and-submit-sync
owner: plan-slice-e3
plan_mode: autonomous
approved: false
done_at: null
task_id: collab-output-invariants-and-submit-sync
planned_at: 8ba19be06c7dc3cf6ed63cb26d7a5f5b52ffeee4
related_prd: null
related_spec: ../specs/261129-issue275-collab-output-invariants-and-submit-sync-spec.md
---

# 对外协作产物单出口结构不变量、路径隐私脱敏与提审态同步闭环

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `active`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / 基线 | `feat/collab-output-invariants-and-submit-sync` @ `8ba19be` |
| 任务编号 | `collab-output-invariants-and-submit-sync` |
| 负责人 / 审批 | plan-slice-e3 / `false` |
| 规划态 | `autonomous`（跟随主 SPEC 经独立 Critique 后由维护者审批） |
| 关联 Issue / PR / SPEC | #275 / 未关联 / `docs/specs/261129-issue275-collab-output-invariants-and-submit-sync-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与对应分支最新提交。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/empirical-artifacts.mjs`、`kit/skills/dev-review/scripts/review-ledger.mjs`、`kit/skills/lib/markdown-scan.mjs`、`kit/skills/lib/local-issues.mjs`、`kit/skills/lib/issue-quality.mjs`、`kit/skills/lib/issue-template-hydrate.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/lib/collab-render.mjs`、`kit/skills/lib/master-criteria-sync.mjs`、`kit/skills/dev-flow/scripts/flow-context.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`.agents/skills/`、`scripts/dev/fixtures-collab-invariants.mjs (new)`、`scripts/dev/fixtures-collab-lifecycle.mjs`、`scripts/dev/injections-data-collab-lifecycle.mjs`、`scripts/dev/e2e-scenarios-lifecycle.mjs`
- **复用既有模块**：`kit/skills/lib/git-core.mjs`（`containsHomedirLeak`、`posixPath`）、`kit/skills/lib/markdown-scan.mjs`（`scanLines`、`assertWellFormedMarkdownBody`、`normalizeEscapedNewlinesSafe`、`stripHtmlCommentsOutsideFences`）、`kit/skills/lib/plan-sync.mjs`（`collectPlanSummaryMeta`、`deriveEffectivePlanRemoteRole`、`syncIssueSummaryBody`）、`kit/skills/lib/master-criteria-sync.mjs`（`collectMasterIssueCriteriaState`）、`kit/skills/lib/task-backend.mjs`（`createTaskBackend`）、`kit/skills/lib/platform.mjs`（`probeForWrite`）、`kit/skills/lib/empirical-artifacts.mjs`（`formatArtifactEvidenceLines`）
- **本期不做**：不修改 `evidence.json` 本地完整路径存储契约；不改动 `flow-inspect.mjs`（797L）与 `plan-sync.mjs`（786L）；不改 `TASK_BACKEND_METHODS` / `CAPABILITY_KEYS`；不改 `architecture-map` / `visual-brief` 或平台上传协议；不引入第三方依赖。
- **门型与回滚路径**：two-way；可逆改动，直接 `git revert` 并重跑 `node scripts/equip.mjs .` 即可完整回退。
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 必须对应一条可运行的命令或断言；完成并自测通过后勾选 `[x]`。

- [x] C1: `kit/skills/lib/empirical-artifacts.mjs` 导出 `formatPublicArtifactPath` 并在 `formatArtifactEvidenceLines` 与 `kit/skills/dev-review/scripts/review-ledger.mjs`（L406 `artifactText`）统一复用：仓外 Windows/POSIX 路径（含 `C:/Users/...`、`C:/WINDOWS/TEMP/...`、`/Users/...`、`/home/...`、`/tmp/...` 等真实宿主机绝对路径）在公开实证表与审查评论中一律收敛为安全 basename，仓内相对路径保持原样，`evidence.json` 仍保留完整本地路径用于文件校验；由 `node scripts/dev/fixtures.mjs --only "[E3-C1]"` 验证通过。
- [x] C2: `kit/skills/lib/markdown-scan.mjs` 导出 `findHostAbsolutePathLeaks` 并升级 `assertWellFormedMarkdownBody` 强校 4 条不变量（复用 `git-core.mjs:containsHomedirLeak` 全文零豁免 + 围栏外具体非占位段跨平台宿主机路径硬拦、剥离围栏外 HTML 注释后校零双列表前缀 `- - `、零未闭合行内反引号、零围栏外字面量 `\n` 泄漏且 `<details>` 与代码围栏成对闭合），全量覆盖 `platform-providers.mjs`、`github-client.mjs` 与 `local-issues.mjs` 全部写入口，违背抛出 `BLOCKED_MALFORMED_MARKDOWN_BODY`（`EXIT.FACT`），且对纯占位写法（`C:/Users/...`、`/tmp/...`）、`<!-- pf-state:... -->` 注释 JSON、`` ``a`\n`b`` ``、转义 `` \` ``、`- - -` 分隔线、围栏内跨平台占位示例路径与 URL 路径零误报；由 `node scripts/dev/fixtures.mjs --only "[E3-C2]"` 验证通过。
- [x] C3: `issue-quality.mjs` 与 `issue-template-hydrate.mjs` 彻底消除 `## 不在本次范围` 等列表节 `- - ` 双横杠（且放行 `- - -` 分隔线）；`pr-template-hydrate.mjs`（`extractMeaningfulBullets`）跳过以冒号结尾无正文的空父标题 bullet（如 `**要改什么**：`、`**实际验证命令与结果**：`）；`collab-render.mjs`（`truncateAtSemanticBoundary`）在多反引号、首字符反引号、标点截断与硬切全部路径保证绝不遗留未闭合反引号；由 `node scripts/dev/fixtures.mjs --only "[E3-C3]"` 验证通过。
- [x] C4: `flow-context.mjs` 导出共享 `collectMergedArchivedRenames` 与 Fail-Soft 幂等 `syncIssuePlanSummaryOnSubmit`（切片单显式 `onlyFiles: true`，`1:N` 总控 PRD 单对齐 `flow-merge.mjs` 仅聚合 `mainRoot` 已合入态且配合 `master-criteria-sync.mjs:192-201` 加固 `isSelf && !includeSelf`），`flow-lifecycle.mjs` 的 `handleSubmit` 经 `postLocalLifecycleComments` 与远端公共点统一调用，提审后关联切片 Issue 正文立即刷新 `SPEC`/`Todo` 状态、验收进度勾选与 `docs/archive/...` 归档路径且不发多余 `[Plan Sync]` 评论，重复提审无变更零冗余写回，`1:N` 总控 PRD Issue 不被单切片覆写摘要且不误勾未合并切片条款；由 `node scripts/dev/fixtures.mjs --only "[E3-C4]"` 验证通过。
- [x] C5: `flow-context.mjs` 的 `syncTaskDocsSafe` 区分新建与既有旧单：`flow start` 自动新建且正文已完整水合规划的 Issue（`issueBinding.mode === 'created'`）0 条 `[Plan Sync] 规划摘要补录` 评论，并经 `resolveSilentIssueBackend`（复用 `deriveEffectivePlanRemoteRole` + `probeForWrite` + `createTaskBackend`，`offline`/`delegated` 静默跳过）静默调用 `syncIssueSummaryBody` 刷新重命名路径与 4 行 `pf:plan-summary` 状态栏；绑定既有旧单（`flow start --issue <N>` / `doc-plan link --issue <N>`）仍正常发送 1 条补录评论并保留 `I416` 锚点；由 `node scripts/dev/fixtures.mjs --only "[E3-C5]"` 与 `node scripts/dev/fixtures.mjs --only "trace-sync-C1b"` 验证通过。
- [x] C6: `scripts/dev/fixtures-collab-invariants.mjs`（及 `fixtures-collab-lifecycle.mjs` 入口与 `e2e-scenarios-lifecycle.mjs` 真包回读校验）落地真实全生命周期逐阶回读集成测试，串联 `doc-plan init -> approve -> flow start (auto-create vs pre-existing) -> claim -> finalize -> verify (--artifact 仓外临时 PNG) -> submit -> review-pack record (--artifact 仓外临时 PNG) -> flow merge`，每步回读 Issue 正文、PR 正文与全部评论均通过 `assertWellFormedMarkdownBody`，并断言 0 宿主机绝对路径泄漏、0 `- - `、0 未闭合反引号、0 空父标题 bullet、0 自指 PR URL、0 重复附件表、新建单 0 条 `plan-backfill`、`submit` 后 Issue 立即同步勾选与归档路径；由 `node scripts/dev/fixtures.mjs --only "[E3-C6]"` 与 `node scripts/dev/e2e-zip-harness.mjs` 验证通过。
- [x] C7: `node scripts/equip.mjs . --check` 退出码 0；全仓产品 `.mjs` 与变更测试文件严格 `<= 800` 行、`SCC = 0`、零第三方依赖、零 `MULTI_FORGE_CORE_RE` 违规；全量门禁 `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/verify-injections.mjs --jobs 4`、`node scripts/dev/e2e-zip-harness.mjs`、`node scripts/dev/merge-gate.mjs` 全部退出码 0。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 先在 `scripts/dev/fixtures-collab-invariants.mjs` 补齐 `[E3-C1]`–`[E3-C6]` 失败复现断言 | `node scripts/dev/fixtures.mjs --only "[E3-"` 确认红灯 | 审批通过并 `flow start` |
| 2 | 改造 `empirical-artifacts.mjs`、`review-ledger.mjs`、`markdown-scan.mjs`、`local-issues.mjs` 实现路径脱敏与单出口四不变量 | `node scripts/dev/fixtures.mjs --only "[E3-C1]"` 与 `"[E3-C2]"` 变绿 | 步骤 1 |
| 3 | 改造 `issue-quality.mjs`、`issue-template-hydrate.mjs`、`pr-template-hydrate.mjs`、`collab-render.mjs` 消除双横杠、空父标题与断反引号 | `node scripts/dev/fixtures.mjs --only "[E3-C3]"` 变绿 | 步骤 2 |
| 4 | 改造 `master-criteria-sync.mjs`、`flow-context.mjs`、`flow-lifecycle.mjs`、`flow-merge.mjs` 落地提审态分治静默刷新与新建单 `plan-backfill` 去噪 | `node scripts/dev/fixtures.mjs --only "[E3-C4]"`、`"[E3-C5]"`、`"trace-sync-C1b"` 变绿 | 步骤 3 |
| 5 | 跑 `node scripts/equip.mjs .` 同步套件，补齐 `fixtures-collab-lifecycle.mjs`、`injections-data-collab-lifecycle.mjs`（`I_E3_1`–`I_E3_6`）与 `e2e-scenarios-lifecycle.mjs` 真包回读 | `node scripts/dev/fixtures.mjs --only "[E3-C6]"` 与 `node scripts/dev/e2e-zip-harness.mjs` 全绿 | 步骤 4 |
| 6 | 跑全量门禁与故障注入验证并核对所有改动文件 `<= 800` 行与 `SCC = 0` | `preflight` / `fixtures` / `verify-injections --jobs 4` / `e2e-zip-harness` / `merge-gate` 全退出码 0 | 步骤 5 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 单出口四不变量正则误伤存量合法测试、HTML 注释或占位写法 | `fixtures.mjs` / `verify-injections.mjs` / `e2e-zip-harness.mjs` 或 SPEC 验收标准中存在 `C:/Users/...`、`<!-- pf-state:... -->`、合法反引号示例、URL 或 `- - -` 分隔线 | 跨平台正则强制要求具体非占位段（仍零豁免拦真实 `os.homedir()`），(b)/(c)/(d) 先经 `stripHtmlCommentsOutsideFences` 剥离注释，CommonMark 反引号配对状态机，排除 `- - -` 分隔线，且跑全量三套测试套件零误报验收 |
| 紧余量文件超 800 行红线 | `pr-template-hydrate.mjs`（784L）、`flow-lifecycle.mjs`（774L）、`local-issues.mjs`（752L）新增逻辑超预期 | 逻辑下沉至 `collab-render.mjs`（350L）与 `flow-context.mjs`（541L）；`flow-lifecycle.mjs` 仅 2 处挂载（<= +4L）；`pr-template-hydrate.mjs` 若超 792L 立即下沉 `extractMeaningfulBullets` |
| 改动破坏既有故障注入锚点 | `I904`（`markdown-scan.mjs`）、`I416`（`flow-context.mjs`）、`I_E1_4`（`flow-merge.mjs`）匹配行被改写 | 规划期已锁定三条精确锚点原文，实施后通过 `verify-injections.mjs --jobs 4` 实证零回归 |

## 断点与遗留决策

- **当前状态**：`已完成实现与自验，待 finalize 归档与提审`
- **待拍板事项**：无
- **下一步第一件事**：执行 `flow.mjs finalize`、`flow.mjs verify --mode gate/full/smoke` 与 `flow.mjs submit --agent impl-slice-e3`。

## 澄清与补充记录

- 已吸纳 Round 1 独立 Critique（`crit-slice-e3-r1`）全部 3 项 Must Fix 与 3 项 Should Fix（见关联 SPEC「澄清与补充记录」）。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `PRD`/`SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：`fixtures.mjs --only "[E3-"` 6/6、`fixtures.mjs --only "trace-sync-C1b"` 1/1、`fixtures.mjs --domain collab-lifecycle` 8/8、`verify-injections.mjs --only "I_E3_1..6,I416,I904,I_E1_4"` 9/9、`equip.mjs . --check` 0 错、`verify-tools run --stale` 22/22 全绿、`edit-gate --mode verify` 0 blockers、`preflight` 43/43；随后经 `flow verify --mode gate/full/smoke` 全量复核 `merge-gate` 12/12 与 `verify-injections --jobs 4`。
- **文档同步检查**：已同步 `.agents/skills/**` 与 `docs/TDD.md`，并通过 `flow.mjs finalize` 成对归档 SPEC 与 Todo。
- **遗留问题**：无。
