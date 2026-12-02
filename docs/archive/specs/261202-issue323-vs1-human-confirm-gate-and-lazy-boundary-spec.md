---
kind: spec
title: VS-1 强制人类确认防绕过硬门禁与 Visual 懒加载插件边界
status: implemented
tier: L3
created: 2026-12-03
updated: 2026-12-03
issue: 323
pr: null
branch: feat/vs1-human-confirm-gate-and-lazy-boundary
owner: planner-vs-e15
owner_account: null
planned_at: 48496022d85b068306d062e8f642f9f2c83e33b5
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-vs-e15-r4, round=1, sha=2e3a5012ef19, summary=R4复审通过：R3-MF-2已闭合，scope_files与正文47夹具+2E2E精确1:1对齐（含cross-layer-guards与gate-orchestration-closure），0 Must Fix)"
related_prd: ../../prd/261202-visual-studio-and-human-confirm-gate-prd.md
related_todo: ../todo/261202-issue323-vs1-human-confirm-gate-and-lazy-boundary-todo.md
high_risk_paths: [kit/, scripts/dev/preflight.mjs]
task_id: vs1-human-confirm-gate-and-lazy-boundary
scope_files: [kit/skills/lib/pending-decisions.mjs, kit/skills/lib/cli-envelope.mjs, kit/skills/lib/doc-frontmatter.mjs, kit/skills/lib/critique-rounds.mjs, kit/skills/lib/doc-approval.mjs, kit/skills/lib/doc-templates.mjs, kit/skills/lib/plan-exit-gate.mjs, kit/skills/lib/plan-next.mjs, kit/skills/lib/doc-plan-clarify.mjs, kit/skills/lib/docs.mjs, kit/skills/lib/collab-render.mjs, kit/skills/lib/exit-codes.mjs, kit/skills/lib/subcommand-meta.mjs, kit/skills/lib/guard-check.mjs, kit/skills/lib/workflow-policy-next.mjs, kit/skills/lib/visual-viewmodel.mjs, kit/skills/lib/visual-html.mjs, kit/skills/lib/visual-brief.mjs, kit/skills/lib/visual-brief-store.mjs, kit/skills/lib/visual/index.mjs, kit/skills/lib/visual/viewmodel.mjs, kit/skills/lib/visual/render.mjs, kit/skills/lib/visual/brief-controller.mjs, kit/skills/lib/visual/brief-store.mjs, kit/skills/dev-plan/scripts/doc-plan.mjs, kit/skills/dev-plan/scripts/doc-plan-ops.mjs, kit/skills/dev-plan/scripts/doc-plan-brief.mjs, kit/skills/dev-plan/SKILL.md, kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs, kit/skills/dev-flow/scripts/flow-cleanup.mjs, kit/skills/dev-flow/scripts/flow-merge.mjs, kit/skills/dev-flow/scripts/flow-sandbox.mjs, kit/skills/dev-flow/scripts/flow-inspect.mjs, kit/skills/dev-flow/scripts/flow-start-helpers.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs, kit/skills/dev-review/scripts/review-ledger.mjs, docs/feature-map.json, scripts/dev/preflight-command-spec.mjs, scripts/dev/e2e-zip-harness.mjs, scripts/dev/e2e-scenarios-lifecycle.mjs, scripts/dev/fixtures-human-confirm-gate.mjs, scripts/dev/fixtures.mjs, scripts/dev/fixtures-visual-debloat-contracts.mjs, scripts/dev/fixtures-cross-layer-guards.mjs, scripts/dev/fixtures-adapter-aci-core.mjs, scripts/dev/fixtures-brownfield-coexistence.mjs, scripts/dev/fixtures-collab-invariants.mjs, scripts/dev/fixtures-concurrency-stress.mjs, scripts/dev/fixtures-conv-s1-merge.mjs, scripts/dev/fixtures-conv-s1.mjs, scripts/dev/fixtures-conv-s2.mjs, scripts/dev/fixtures-doc-contract-parity.mjs, scripts/dev/fixtures-doc-depth.mjs, scripts/dev/fixtures-doc-graph.mjs, scripts/dev/fixtures-doc-rules.mjs, scripts/dev/fixtures-docs.mjs, scripts/dev/fixtures-ergonomics-guard-hardening.mjs, scripts/dev/fixtures-escalation-stoploss.mjs, scripts/dev/fixtures-flow-cleanup.mjs, scripts/dev/fixtures-flow-docs.mjs, scripts/dev/fixtures-flow-state.mjs, scripts/dev/fixtures-flow.mjs, scripts/dev/fixtures-gate-orchestration-closure.mjs, scripts/dev/fixtures-gates-retro-routing.mjs, scripts/dev/fixtures-guard-ergonomics-handoff.mjs, scripts/dev/fixtures-health-sweep.mjs, scripts/dev/fixtures-heterogeneous-dual-loop.mjs, scripts/dev/fixtures-issue-binding.mjs, scripts/dev/fixtures-issue-checklist-sync.mjs, scripts/dev/fixtures-kernel-dedup.mjs, scripts/dev/fixtures-lifecycle.mjs, scripts/dev/fixtures-living-brief.mjs, scripts/dev/fixtures-local-backend.mjs, scripts/dev/fixtures-onboarding.mjs, scripts/dev/fixtures-parallel-dispatch.mjs, scripts/dev/fixtures-plan-wave.mjs, scripts/dev/fixtures-r5-plan-flow.mjs, scripts/dev/fixtures-r6a-state.mjs, scripts/dev/fixtures-r6b-plan.mjs, scripts/dev/fixtures-r6c-gates.mjs, scripts/dev/fixtures-r7-rootfix.mjs, scripts/dev/fixtures-r8-bugfixes.mjs, scripts/dev/fixtures-runtime-contracts.mjs, scripts/dev/fixtures-trace-sync.mjs, scripts/dev/fixtures-ux-collab-deentropy.mjs, scripts/dev/fixtures-visual-brief-truth.mjs, scripts/dev/fixtures-w4-harness.mjs, scripts/dev/fixtures-w5-blind-fixes.mjs, scripts/dev/fixtures-w6c-harness-gates.mjs]
depends_on: []
---

# VS-1 强制人类确认防绕过硬门禁与 Visual 懒加载插件边界 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（审批状态机契约升级、12 处绕过后门封堵、跨平台可点击 URI 单源收敛与 `kit/skills/lib/visual/ (new)` 动态懒加载隔离建立；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-03` / `2026-12-03` |
| 分支 / Issue / PR | `feat/vs1-human-confirm-gate-and-lazy-boundary` / #323 / 未关联 |
| 负责人 / 内审状态 | planner-vs-e15 / `passed` |
| 规划态 | `plan_mode: autonomous`（认领总控 PRD `C1`、`C2`、`C3`，前置依赖：无） |
| 关联 PRD / Todo | `docs/prd/261202-visual-studio-and-human-confirm-gate-prd.md` / `docs/archive/todo/261202-issue323-vs1-human-confirm-gate-and-lazy-boundary-todo.md` |

- **变更一句话**：建立单源规划态推导、`authGrant` v2 与两段式 `pendingReviews` 唯一真理审批机（保持 `approveSpec` 纯同步）、跨平台可点击 `file:///` 人工呈递包并封堵全部 12 处实盘绕过后门与 5 处路径坑；同时将现有 4 份视觉模块迁入独立单向动态懒加载插件目录 `kit/skills/lib/visual/ (new)` 并升级结构隔离门禁与 `--telemetry-spans` 透传。

## 系统变更全景

```mermaid
flowchart LR
  Mode["单源规划态推导"] --> Gate["唯一真理审批机"]
  Uri["可点击URI呈递包"] --> Gate
  Gate -- "缺人审退4" --> Human["人类确认回执"]
  Entry["Brief与Render"] -. "按需动态加载" .-> Vis["visual插件目录"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/pending-decisions.mjs`、`kit/skills/lib/cli-envelope.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/lib/critique-rounds.mjs`、`kit/skills/lib/doc-approval.mjs`、`kit/skills/lib/doc-templates.mjs` | 修改 | 落地 `resolveEffectivePlanMode`、`formatClickableFileUri`、`buildHumanReviewPacket`/`formatHumanReviewChecklist`、下沉 `critiqueTextFingerprint` 至 `doc-frontmatter.mjs`（`SCC = 0`）、升级 `authGrant` v2 + 两段式 `pendingReviews` + `verifyPlanApprovalState`、清理 `doc-templates.mjs:313` 死 `planMode` 参数 |
| `kit/skills/dev-plan/scripts/{doc-plan,doc-plan-ops,doc-plan-brief}.mjs`、`kit/skills/dev-plan/SKILL.md`、`kit/skills/lib/{subcommand-meta,exit-codes,plan-exit-gate,plan-next,doc-plan-clarify,docs,collab-render,guard-check,workflow-policy-next}.mjs`、`kit/skills/dev-flow/scripts/flow-{cleanup,merge,sandbox,inspect,start-helpers,lifecycle-finalize,lifecycle-helpers}.mjs`、`kit/skills/dev-review/scripts/review-ledger.mjs`、`scripts/dev/preflight-command-spec.mjs` | 修改 | 新增 `doc-plan authorize --auth-scope <...>` 并入 `CommandSpec`/`REQUIRED_SUBCOMMAND_FLAGS`；全链路接入 `verifyPlanApprovalState` 与 `buildHumanReviewPacket`；封堵 12 处后门与 5 处路径/退出码坑（含 `handleCleanup`+`handleAbort` 统切 `EXIT.HUMAN = 4` 并保留 `previewHash`/`checklist`、`flow-merge.mjs:414-424` 删绕过 `Next:`、`collab-render.mjs:742` 删遗留 `ledger?.planMode === 'autonomous'`、`doc-plan-brief.mjs:247` 修分隔符） |
| `kit/skills/lib/visual/ (new)`（`index.mjs (new)`、`viewmodel.mjs (new)`、`render.mjs (new)`、`brief-controller.mjs (new)`、`brief-store.mjs (new)`）、原平铺 4 文件（迁移删除）、`kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs`、`docs/feature-map.json` | 新增 / 迁移 / 删除 | 建立动态 `await import('../../lib/visual/index.mjs')` 懒加载边界、删除 `brief-store.mjs` 本地重复 `formatClickableFileUri` 改从 `cli-envelope.mjs` 导入、透传 `--telemetry-spans`、升级结构隔离门禁 |
| `scripts/dev/fixtures-human-confirm-gate.mjs (new)`、`scripts/dev/fixtures.mjs`、2 份 E2E 脚本（`e2e-zip-harness.mjs`、`e2e-scenarios-lifecycle.mjs`）及 47 份受影响存量夹具（含 `fixtures-visual-debloat-contracts.mjs`、`fixtures-cross-layer-guards.mjs`、`fixtures-gate-orchestration-closure.mjs`、`fixtures-doc-contract-parity.mjs:208` `fakeRoot`、`fixtures-flow-cleanup.mjs` 与 `fixtures-{local-backend,conv-s1-merge,w6c-harness-gates,onboarding,issue-binding,r5-plan-flow}.mjs`） | 新增 / 修改 | 补齐 12 项对抗绕过与 Windows/中文/空格/括号/Worktree URI 双向夹具，同步演进 `fixtures-cross-layer-guards.mjs:38-47` 并迁移全部 47 份受影响存量夹具与 2 份 E2E 脚本 |

## 一、背景与边界声明

- **要改什么**：根治强制人类确认与 Brief 联动审批防绕过全链路（`C1`、`C2`），并在不破坏既有视觉行为的前提下先切出独立单向动态懒加载插件目录 `kit/skills/lib/visual/ (new)` 与结构隔离门禁（`C3`），为 VS-2..VS-4 铺平清洁边界。
- **不改什么**：不改变既有 2+1 视觉渲染内容与算法（10 种镜头提取器与 Spatial Studio 分别归 VS-2 与 VS-3）；保持 `approveSpec` 纯同步不改异步签名（零破坏 7 份直接同步调用 `approveSpec` 的夹具）；不改动 `docs/prd/261201-nextgen-control-plane-prd.md`。
- **本期不做**：不在 `doc-plan.mjs` 接通异步自动补渲/刷新 Brief 编排（留 VS-2 在 `doc-plan.mjs` `async` 入口接通，VS-1 仅在 `approveSpec` 预留 `briefState = null` 同步槽位）；不落地 10 种提取器（VS-2）、Spatial Studio（VS-3）与几何门禁（VS-4）。
- **复用既有模块**：`kit/skills/lib/doc-frontmatter.mjs`（`stripCritiqueMeta`）、`kit/skills/lib/git-core.mjs`（`canonicalPath`、`stripHomedirLeaks`）、`kit/skills/lib/cli-envelope.mjs`（`emitBlock`）、`kit/skills/lib/exit-codes.mjs`（`EXIT`、`HUMAN_CODES`）、`kit/skills/lib/subcommand-meta.mjs`（`SUBCOMMAND_META`）、`kit/skills/lib/state-paths.mjs`（`resolveAuthGrantStorePath`）。
- **架构基线关系**：严格遵循 `docs/TDD.md` 已演进的 Case 5 架构基线、`arch-rules`、`SCC = 0`、`Plumbing -> Porcelain = 0`、`DUPLICATE_EXPORT_ALLOWLIST = {}` 与单文件 `<= 800L`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **单源规划态推导与清理死参数（`kit/skills/lib/pending-decisions.mjs`、`doc-templates.mjs`、`collab-render.mjs`）**：
   - 新增导出 `resolveEffectivePlanMode({ kind, tier, caseType, doorType, multiSpec, adapter, explicit })`：Case 1/2 返回 `not-applicable`；独立 `two-way` L2 Todo 返回 `autonomous`（除非 `platform-oob`、`one-way` 或显式 `--plan-mode interactive`）；Case 4 / L3 SPEC / PRD（含 `multi_spec`）/ `one-way` / Case 5 (`docs/TDD.md`) 默认 `interactive`。
   - **永不信任 Frontmatter `plan_mode: autonomous`**：下游 `plan-next.mjs:200`、`doc-plan-clarify.mjs:339-341`、`doc-plan-ops.mjs:202` 全部改调 `resolveEffectivePlanMode`；清理 `kit/skills/lib/doc-templates.mjs:313` 未使用的死 `planMode` 形参，并删除 `kit/skills/lib/collab-render.mjs:742` 未绑授权的 `ledger?.planMode === 'autonomous'` 遗留分支（PR 授权审计块仅由仓外 `authGrant` 或 `ledger.preAuthorized` 驱动）。
2. **单源可点击 `file:///` URI 与人工呈递包（`kit/skills/lib/cli-envelope.mjs`）**：
   - 新增唯一导出 `formatClickableFileUri(absPath)`：执行 `pathToFileURL(canonicalPath(absPath)).href.replace(/\(/g, '%28').replace(/\)/g, '%29')`；**本地 `[SHOW USER]` 与 `--json` `reviewArtifacts[].fileUri` 严禁经 `stripHomedirLeaks`**（落盘 HTML 与入库文件仍仅用相对路径）；删除 `kit/skills/lib/visual/brief-store.mjs` 本地 `formatClickableFileUri` 重复定义，改从 `../cli-envelope.mjs` 导入并薄重导出（100% 满足 `DUPLICATE_EXPORT_ALLOWLIST = {}`）。
   - 新增导出 `buildHumanReviewPacket({ title, reason, artifacts, workRoot, mainRoot, promptLines })`（自动按 `doc.abs` -> `workRoot` -> `mainRoot` 解析并标注 `location: 'worktree' | 'main' | 'state-out-of-repo'`）与 `formatHumanReviewChecklist(packet)`，接入 `emitBlock(code, { waiting: true, reviewPacket })`：强制 `EXIT.HUMAN (4)`、强制清空任何可自绕过的 `Next:` 命令、同时输出可读 `[SHOW USER]` 列表与 `--json` `reviewArtifacts[]` + `humanReview`。
3. **零环正文指纹、`authGrant` v2、两段式 `pendingReviews` 与同步 `approveSpec` 边界**：
   - 将 `critiqueTextFingerprint(rawText)` 定义下沉至 `kit/skills/lib/doc-frontmatter.mjs`（紧邻 `stripCritiqueMeta`），`kit/skills/lib/critique-rounds.mjs` 改为 `export { critiqueTextFingerprint } from './doc-frontmatter.mjs'`（`SCC = 0`、零重复导出）。
   - `kit/skills/lib/doc-approval.mjs` 将 `<state>/auth-grants.json` 升级至 `schemaVersion: 2`（兼容读取 v1），支持三域 `grants[]`（`doc`、`master-prd` 5 项防漂移继承、`repo-autonomous | topic-autonomous` 绑定 `baseRefOid` 守四红线）、两段式 `pendingReviews[docRel] = { presentationSha, docSha, briefFingerprint, briefHtmlPath, presentedAt }`、以及唯一真理 `verifyPlanApprovalState({ ..., briefState = null })`（`approveSpec` 严格保持**纯同步**，VS-1 预留 `briefState = null` 槽位与核心校验；VS-2 在 `async` 入口 `doc-plan.mjs` 前置/后置异步 `ensureBriefForApprove`/`confirmBriefForApprove` 再同步传入 `approveSpec`）。对 `fixtures-docs.mjs:129` 与 `fixtures-w4-harness.mjs:371` 的 `--human-approved --skip-critique-reason`，允许经 `evaluateReleaseReason` 实质校验后的 `skipCritiqueReason` 兜底 `userQuote`。
4. **新增 `doc-plan.mjs authorize --auth-scope` 与全链路封堵 12 处后门 + 5 处路径/退出码坑**：
   - `doc-plan.mjs` 新增 `authorize` 子命令，采用专属参数 **`--auth-scope <doc|master-prd|repo-autonomous|topic-autonomous>`**（彻底避开 `multiFlags` 中的 `--scope` 文件路径数组冲突），同步登记 `kit/skills/lib/subcommand-meta.mjs`、`DOC_PLAN_COMMAND_SPEC`、`helpLines`、`kit/skills/dev-plan/SKILL.md`、`scripts/dev/preflight-command-spec.mjs`（`REQUIRED_SUBCOMMAND_FLAGS`）与 `scripts/dev/fixtures-doc-contract-parity.mjs:208` `fakeRoot`（补 `authorize` 防 `missing=[authorize,slice]`）。
   - 12 处后门逐一闭合：① 普通 `two-way` Case 4/总控 PRD 走 `resolveEffectivePlanMode` 必查 `authGrant`；② 忽略 YAML `plan_mode: autonomous`；③ 裸改 YAML `status: approved`/`approved: true` 被 `verifyPlanApprovalState` 凭 Critique SHA + `authGrant` 拦停；④ 无 `sha=` 旧戳仅豁免已存在于 `baseRef/HEAD` 历史中的旧文档；⑤ `flow-lifecycle-finalize.mjs:302-306` 删除 `planBootstrap` 静默转正 `impl`，`--allow-plan-bootstrap` 锁定 `plan-only`；⑥ `flow-start-helpers.mjs:471` 与 `plan-exit-gate.mjs:514` 限制 `--pr-ref` 仅对 `role === 'inbound-external-pr'` 豁免；⑦ `flow-sandbox.mjs:536-550` `promote` 改调 `verifyPlanApprovalState`；⑧ `flow-inspect.mjs` 交叉检查近期 triage：**仅拦截「未消费（`consumedByTaskId == null`）」的高档 triage 换 slug 走 `--case 2` 降档（或同任务降档），已被前任务消费的 triage 对全新无关任务继续放行**（保 `scripts/dev/fixtures-r5-plan-flow.mjs:173-175` 零回归冲突）；⑨ `flow-inspect.mjs:368-370` 复用旧账本改写 `specFile`/`planBootstrap` 后必重跑 `evaluatePlanExitGate`；⑩ `authGrant` 绑定 `docSha` + 两段式 `pendingReviews` + 实质性理由校验封堵首调自填短理由；⑪ `docs.mjs:542-545` `syncDocsLifecycle` 禁止外部未授权直写 `approved`/`planCritique`；⑫ `WARN_PLAN_NOT_BOUND` 于 `flow-lifecycle-finalize.mjs`、`flow-lifecycle-helpers.mjs` 与 `guard-check.mjs` 对 Case >= 4 无 SPEC 改码兜底阻断，`skipped` 必验 `skipApproved.sha === currentSha`。
   - 5 处路径/阻断坑逐一修复：`formatClickableFileUri` 脱离 `stripHomedirLeaks`、转义 `(` `)`、Worktree 优先定位、`doc-plan-brief.mjs:247` 改用 `resolve(mainRoot, ledger.worktreePath)`、`exit-codes.mjs:148` 将 `BLOCKED_CONFIRMATION_REQUIRED` 移入 `HUMAN_CODES`（`EXIT.HUMAN = 4`）且 **`flow-cleanup.mjs:303-309`（`handleCleanup`）与 `flow-cleanup.mjs:516-524`（`handleAbort`）同步切 `EXIT.HUMAN (4)`、清空 `--confirm` 绕过 `Next:` 并保留 `--json` `previewHash`/`checklist` 字段兼容 `fixtures-flow-cleanup.mjs`**（守住 `exit-code-parity.mjs:191-196` 同码单档约束）、删除 `flow-merge.mjs:414-424` 绕过 `Next:` 并为 `review-ledger.mjs`/`plan-exit-gate.mjs` 挂载 `reviewPacket`。
5. **独立懒加载插件目录 `kit/skills/lib/visual/ (new)` 与结构隔离门禁升级**：
   - 将原平铺 4 文件迁入 `kit/skills/lib/visual/`：`index.mjs (new)`、`viewmodel.mjs (new)`、`render.mjs (new)`、`brief-controller.mjs (new)`、`brief-store.mjs (new)`，随后删除原 4 个平铺文件避免 0 入度死库；
   - `doc-plan-brief.mjs` 与 `verify-tools-render.mjs` 改为按需动态 `await import('../../lib/visual/index.mjs')`；`verify-tools-render.mjs:70-99` 将解析校验后的 `telemetrySpans` 透传给渲染入口；
   - `scripts/dev/fixtures-visual-debloat-contracts.mjs` 与 `scripts/dev/fixtures-cross-layer-guards.mjs:38-47` 同步将旧平铺 `visual-*.mjs <= 5 / <= 1800L` 断言演进为 `kit/skills/lib/visual/` 五项结构隔离不变量（或单源委派至 `fixtures-visual-debloat-contracts.mjs`，严格保留 `docs/TDD.md < 35KB` 等其余跨层守卫），同步更新 `docs/feature-map.json`、`fixtures-doc-contract-parity.mjs:176` 及 `fixtures-gate-orchestration-closure.mjs:141`（裸 YAML `approved: true` 对齐 `verifyPlanApprovalState`）。

### 贴顶与高增长生产文件防爆 800 行预算表（`main @ 4849602` 实测）

| 触达的生产文件 | 真实当前行数 | 防爆策略 | 目标行数 |
| --- | --- | --- | --- |
| `kit/skills/lib/critique-rounds.mjs` | 795L | 删 `critiqueTextFingerprint` 本地定义，改为 1 行重导出 `doc-frontmatter.mjs` | `<= 791L` |
| `kit/skills/lib/docs.mjs` | 791L | `syncDocsLifecycle` 仅加 3 行权限守卫并精简冗余注释，逻辑委托 `doc-approval.mjs` | `<= 794L` |
| `kit/skills/dev-review/scripts/review-ledger.mjs` | 789L | L369 与 L622–648 手工拼装 JSON/stderr 收口为单行调用 `emitBlock(..., { waiting: true, reviewPacket })` | `<= 774L` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs` | 788L | 内联审批检查收口为单次调用 `verifyPlanApprovalState` | `<= 778L` |
| `kit/skills/dev-flow/scripts/flow-start-helpers.mjs` | 780L | `--pr-ref` 与 `--allow-plan-bootstrap` 校验收口进 `plan-exit-gate.mjs` | `<= 784L` |
| `kit/skills/lib/collab-render.mjs` | 770L | L742 删遗留 `planMode` 判定并扩展 `grant.scope` 读取（`+2L`） | `<= 772L` |
| `kit/skills/dev-flow/scripts/flow-merge.mjs` | 770L | 删 L414–424 绕过 `Next:` 块，人工阻断改调 `emitBlock(..., { waiting: true, reviewPacket })` | `<= 758L` |
| `kit/skills/dev-flow/scripts/flow-sandbox.mjs` | 768L | 删 L536–550 手写 Frontmatter 扫描，改调 `verifyPlanApprovalState` | `<= 762L` |
| `kit/skills/dev-plan/scripts/doc-plan.mjs` | 749L | `authorize` 分发 4 行委托给 `doc-plan-ops.mjs`，仅在 `DOC_PLAN_COMMAND_SPEC` 补 `--auth-scope` | `<= 775L` |
| `kit/skills/dev-plan/scripts/doc-plan-ops.mjs` | 721L | `authorize` 持久化核心下沉至 `doc-approval.mjs`，`doc-plan-ops.mjs` 仅薄委托与 `approveSpec` 接入 | `<= 780L` |
| `kit/skills/dev-flow/scripts/flow-inspect.mjs` | 705L | 复用旧账本重检与降档校验委托至 `plan-exit-gate.mjs`，避免原地堆逻辑 | `<= 770L` |
| `kit/skills/lib/doc-approval.mjs` | 514L | 紧致复用单源工具实现 `authGrant` v2、`pendingReviews` 与 `verifyPlanApprovalState` | `<= 760L` |

### 关键技术决策表（零未决）

| 决策 | kind | 结论 | 依据 |
| --- | --- | --- | --- |
| `critiqueTextFingerprint` 下沉至 `doc-frontmatter.mjs` | technical | 在 `doc-frontmatter.mjs` 定义并由 `critique-rounds.mjs` 薄重导出 | 防止 `doc-approval.mjs -> critique-rounds.mjs -> docs.mjs -> doc-approval.mjs` 构成循环导入（`SCC = 0`） |
| `BLOCKED_CONFIRMATION_REQUIRED` 升档 `EXIT.HUMAN (4)` | technical | 在 `exit-codes.mjs` 由 `FACT_CODES` 迁至 `HUMAN_CODES` 并同步 `handleCleanup`/`handleAbort` 与夹具 | 落实总控 PRD `D3` 与 `exit-code-parity.mjs:191-196` 同码单档约束 |
| `approveSpec` 保持纯同步、异步 Brief 编排置 `doc-plan.mjs` | technical | VS-1 在同步 `approveSpec` 预留 `briefState = null` 槽位；VS-2 在 `async` 入口 `doc-plan.mjs` 前置/后置懒加载 Brief | 零破坏 7 份直接同步调用 `approveSpec` 的存量夹具，同时守住 `core -> visual = 0` |
| `doc-plan authorize` 采用专属 `--auth-scope` 参数 | technical | 使用 `--auth-scope <doc/master-prd/repo-autonomous/topic-autonomous>` 并入 `CommandSpec` 与 `REQUIRED_SUBCOMMAND_FLAGS` | 彻底避开 `doc-plan.mjs` `multiFlags` 中 `--scope` 文件路径数组冲突 |

### 数据与状态变更

- 仓外 `<state>/auth-grants.json` 升级至 `schemaVersion: 2`（兼容读取 v1）；`exit-codes.mjs` 将 `BLOCKED_CONFIRMATION_REQUIRED` 迁入 `HUMAN_CODES`；`docs/feature-map.json` 更新视觉模块映射至 `kit/skills/lib/visual/`。

### 异常、回退与安全边界

- 所有 `EXIT.HUMAN (4)` 阻断点均强制走 `emitBlock(..., { waiting: true, reviewPacket })`，绝不输出 `--human-approved`/`--confirm` 绕过指令；`flow-cleanup.mjs` 保留 `--json` `previewHash`/`checklist` 向后兼容。

### 实现顺序

1. 在 `scripts/dev/fixtures-human-confirm-gate.mjs (new)` 编写覆盖 12 处后门、5 处路径坑、`authGrant` v2 三域、两段式 `pendingReviews` 与动态懒加载边界的 Red 失败用例。
2. 落地 `doc-frontmatter.mjs`（`critiqueTextFingerprint`）、`pending-decisions.mjs`、`cli-envelope.mjs`、`doc-approval.mjs`、`doc-templates.mjs`、`exit-codes.mjs`、`subcommand-meta.mjs`。
3. 接入 `doc-plan`（含 `authorize --auth-scope`、`SKILL.md`、`preflight-command-spec.mjs`）、`plan-exit-gate`、`plan-next`、`doc-plan-clarify`、`docs`、`collab-render`、`guard-check`、`workflow-policy-next`、`flow-*`（含 `handleCleanup`+`handleAbort`）与 `review-ledger`。
4. 建立 `kit/skills/lib/visual/ (new)` 动态懒加载目录并迁入 4 模块（删 `brief-store.mjs` 重复 `formatClickableFileUri` 与原平铺 4 文件）、透传 `--telemetry-spans`、升级 `fixtures-visual-debloat-contracts.mjs` 与 `fixtures-cross-layer-guards.mjs:38-47` 及 `docs/feature-map.json`。
5. 迁移全部 47 份受影响存量夹具（含 `fixtures-doc-contract-parity.mjs:208` `fakeRoot`、`fixtures-gate-orchestration-closure.mjs:141` 与 `fixtures-r5-plan-flow.mjs`）与 2 份 E2E 脚本，运行 `equip.mjs .` 与全套门禁验绿。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 唯一真理 `verifyPlanApprovalState` + 同步 `approveSpec`（已选） | 同步核心状态机由调用方注入 `briefState`，异步 Brief 编排置 CLI 入口 | 零分支漂移、零破坏 7 份同步夹具、零循环依赖 | 永不把 `approveSpec` 改为 `async` 破坏同步契约 |
| 信任 YAML `plan_mode: autonomous` | 按文档头字段决定是否跳过人审 | AI 可直接改写 YAML 绕过人类审批，12 处后门根源之一 | 永不采纳 |
| `doc-plan authorize` 复用 `--scope` 参数 | 与 `slice --scope` 共用同名参数 | `doc-plan.mjs` `multiFlags` 将 `--scope` 解析为数组，会与单值授权域语义冲突 | 永不采纳 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/{pending-decisions,cli-envelope,doc-frontmatter,critique-rounds,doc-approval,doc-templates,exit-codes,subcommand-meta}.mjs` | 修改 | 单源规划态、可点击 URI、呈递包、`critiqueTextFingerprint` 下沉、`authGrant` v2、`pendingReviews`、`verifyPlanApprovalState`、删死 `planMode`、`BLOCKED_CONFIRMATION_REQUIRED` 升档、注册 `authorize` | `dev-plan`、`dev-flow`、`dev-review` 与全仓 CLI |
| `kit/skills/dev-plan/scripts/{doc-plan,doc-plan-ops,doc-plan-brief}.mjs`、`kit/skills/dev-plan/SKILL.md`、`kit/skills/lib/{plan-exit-gate,plan-next,doc-plan-clarify,docs,collab-render,guard-check,workflow-policy-next}.mjs`、`kit/skills/dev-flow/scripts/flow-{cleanup,merge,sandbox,inspect,start-helpers,lifecycle-finalize,lifecycle-helpers}.mjs`、`kit/skills/dev-review/scripts/review-ledger.mjs`、`scripts/dev/preflight-command-spec.mjs` | 修改 | 全链路接入 `verifyPlanApprovalState` 与 `reviewPacket`，封堵 12 处后门与 5 处路径/阻断坑（含 `handleAbort` 与 `collab-render.mjs:742`），新增 `doc-plan authorize --auth-scope` | 全部规划、流转、合并、清理、审查入口与 `CommandSpec` 门禁 |
| `kit/skills/lib/visual/ (new)`（`index.mjs (new)`、`viewmodel.mjs (new)`、`render.mjs (new)`、`brief-controller.mjs (new)`、`brief-store.mjs (new)`）、原 4 平铺 `visual-*.mjs`（迁移删除）、`verify-tools-render.mjs`、`docs/feature-map.json` | 新增 / 迁移 / 删除 | 建立单向动态懒加载插件目录、去重 `formatClickableFileUri` 并透传 `--telemetry-spans` | `doc-plan brief`、`verify-tools render` 与功能地图 |
| `scripts/dev/fixtures-human-confirm-gate.mjs (new)`、`scripts/dev/fixtures.mjs`、2 份 E2E 脚本（`e2e-zip-harness.mjs`、`e2e-scenarios-lifecycle.mjs`）及 47 份受影响存量夹具（完整清单见 Frontmatter `scope_files`） | 新增 / 修改 | 升级结构隔离门禁（含 `fixtures-cross-layer-guards.mjs:38-47`）、补全 12 处防绕过与跨平台 URI 夹具、更新 `fixtures-doc-contract-parity.mjs:208` `fakeRoot` 与 `fixtures-gate-orchestration-closure.mjs:141` 并迁移全部受影响存量夹具与 E2E | 全仓回归测试与真包 E2E 矩阵 |

- **对外可见的变化**：普通 Case 4 SPEC 与总控 PRD 缺有效授权时默认以 `EXIT.HUMAN (4)` 停步并输出可点击 `file:///` 清单；新增 `doc-plan.mjs authorize --auth-scope <...>` 子命令；`flow.mjs cleanup` 与 `flow.mjs abort` 缺 `--confirm` 均返回 `EXIT.HUMAN (4)`；`verify-tools.mjs render` 开始透传 `--telemetry-spans`。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；同步 `docs/feature-map.json`、47 份存量夹具与 2 份 E2E 脚本。

## 五、冻结的验收标准

<!-- criteria:start -->
- [x] C1: 单源规划态、`authGrant` v2、两段式 `pendingReviews`、同步 `approveSpec`/`verifyPlanApprovalState` 与 `doc-plan authorize --auth-scope` 闭环落地（对应总控 PRD `C1`）：`resolveEffectivePlanMode` 准确覆盖四档且忽略 YAML `plan_mode: autonomous`；`critiqueTextFingerprint` 归位 `doc-frontmatter.mjs` 且 `SCC = 0`；`authGrant` v2 支持 `doc`/`master-prd`（5 项防漂移校验任一漂移立即退 `4`）/`repo-autonomous`（清 `collab-render.mjs:742` 遗留分支与 `doc-templates.mjs:313` 死参数，PR 审计块仅凭仓外授权触发且硬守 4 红线）；`doc-plan.mjs authorize --auth-scope <...>` 通过 `preflight-command-spec.mjs`（含 `REQUIRED_SUBCOMMAND_FLAGS`）与 `fixtures-doc-contract-parity.mjs:208` `fakeRoot` 全检。
- [x] C2: 跨平台可点击 `file:///` 定位包落地且 12 处绕过后门与 5 处路径坑 100% 封堵（对应总控 PRD `C2`）：`formatClickableFileUri` 唯一定义于 `cli-envelope.mjs`（`brief-store.mjs` 删重复定义，过 `DUPLICATE_EXPORT_ALLOWLIST = {}`），正确编码 Windows 盘符、中文、空格、括号（`%28`/`%29`）与 Worktree 路径且不被 `stripHomedirLeaks` 破坏；全部 `EXIT.HUMAN (4)` 阻断点（含 `flow-cleanup.mjs` `handleCleanup` 与 `handleAbort` 并保留 `--json` `previewHash`/`checklist`、`flow merge`、`review-ledger`、`plan-exit-gate`、`doc-plan approve`）统一经 `buildHumanReviewPacket` 输出 `[SHOW USER]` 与 `reviewArtifacts[]` 且零绕过 `Next:`；后门 ⑧ 仅拦截未消费（`consumedByTaskId == null`）高档 triage 降档或同任务降档（保 `fixtures-r5-plan-flow.mjs:173-175` 零回归）；`scripts/dev/fixtures-human-confirm-gate.mjs (new)` 逐一证伪全部 12 处绕过攻击，47 份受影响存量夹具（含 `fixtures-gate-orchestration-closure.mjs:141`）与 2 份 E2E 脚本（`e2e-zip-harness.mjs`、`e2e-scenarios-lifecycle.mjs`）全量迁绿。
- [x] C3: 独立单向动态懒加载插件目录 `kit/skills/lib/visual/ (new)` 建立且零回归（对应总控 PRD `C3`）：原平铺 4 文件整迁并删除（0 死库），`doc-plan-brief.mjs` 与 `verify-tools-render.mjs` 改为按需动态 `await import('../../lib/visual/index.mjs')` 且透传 `--telemetry-spans`；`fixtures-visual-debloat-contracts.mjs` 与 `fixtures-cross-layer-guards.mjs:38-47` 同步演进为五项结构隔离不变量（`core -> visual = 0`、`static-entry-import = 0`、`tracked HTML = 0`、`<= 800L/file`、`SCC = 0`、`Plumbing -> Porcelain = 0`，保留 `docs/TDD.md < 35KB` 等其余跨层守卫）；全部触达生产文件严守 800L 预算表；运行 `node scripts/equip.mjs .` 后，`preflight.mjs`、`fixtures.mjs`、`bench.mjs`（核心 CLI 冷启动 `0ms` 回归）、`e2e-zip-harness.mjs` 与 `verify-injections.mjs --jobs 4` 全绿。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert <merge-sha>` 并重跑 `node scripts/equip.mjs .`。
- **高风险路径**：`kit/`、`scripts/dev/preflight.mjs`。
- **故障注入预演**：独立审查须注入：① 在 `doc-approval.mjs` 放行未匹配 `presentationSha` 的首调确认，验证 `fixtures-human-confirm-gate.mjs (new)` 抓红；② 在核心流转文件静态导入 `kit/skills/lib/visual/index.mjs (new)`，验证 `fixtures-visual-debloat-contracts.mjs` 抓红；③ 在 `flow-merge.mjs` 或 `flow-cleanup.mjs` 恢复 `EXIT.HUMAN` 下的绕过 `Next:`，验证防绕过断言抓红；并跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- 已确认（Plan Critic R1/R2/R3 退回全量闭环修订）：保持 `approveSpec` 纯同步并预留 `briefState = null` 槽位（异步编排归 VS-2 `doc-plan.mjs`）；`doc-plan authorize` 改用 `--auth-scope` 并登记 `preflight-command-spec.mjs` 与 `fixtures-doc-contract-parity.mjs:208` `fakeRoot`；补齐全部 47 份受影响存量夹具 + 2 份 E2E 口径（含 `fixtures-cross-layer-guards.mjs:38-47` 演进隔离断言并保留 `docs/TDD.md < 35KB`、`fixtures-gate-orchestration-closure.mjs:141` 及 `fixtures-{local-backend,conv-s1-merge,w6c-harness-gates,onboarding,issue-binding,r5-plan-flow}.mjs`），并明确后门 ⑧ 仅拦截未消费（`consumedByTaskId == null`）高档 triage 降档或同任务降档（保 `fixtures-r5-plan-flow.mjs:173-175` 零回归）；补全 `doc-plan-ops`/`flow-inspect`/`doc-approval` 800L 预算；显式收口 `brief-store.mjs` 删重复 `formatClickableFileUri`、`collab-render.mjs:742`/`doc-templates.mjs:313` 与 `flow-cleanup.mjs` `handleAbort` 同步切 `EXIT.HUMAN (4)` 并保留 `previewHash`/`checklist`。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：
  - **C1**：将 `critiqueTextFingerprint` 下沉至 `kit/skills/lib/doc-frontmatter.mjs`（`critique-rounds.mjs` 786L 保留薄重导出，`SCC = 0`）；在 `kit/skills/lib/pending-decisions.mjs` 实现单源 `resolveEffectivePlanMode`（忽略 Frontmatter `plan_mode: autonomous`）；在 `kit/skills/lib/cli-envelope.mjs` 实现单源 `formatClickableFileUri`、`buildHumanReviewPacket`、`formatHumanReviewChecklist` 并接入 `emitBlock(..., { waiting: true, reviewPacket })`；在 `kit/skills/lib/doc-approval.mjs`（756L）落地 `authGrant` v2（`doc` / `master-prd` 5 项防漂移 / `repo-autonomous` / `topic-autonomous`）、两段式 `pendingReviews`（`presentationSha` 抗压缩重入）与纯同步 `verifyPlanApprovalState`（预留 `briefState` 注入槽位、零 Visual 导入）；在 `kit/skills/dev-plan/scripts/doc-plan.mjs`（771L）与 `doc-plan-ops.mjs`（740L）新增 `authorize --auth-scope` 并同步登记 `subcommand-meta.mjs`、`kit/skills/dev-plan/SKILL.md`（9,988 B < 12,800 B）、`scripts/dev/preflight-command-spec.mjs` 与 `scripts/dev/fixtures-doc-contract-parity.mjs`。
  - **C2**：封堵全部 12 处可绕过后门与 5 处路径/退出码坑（`plan-exit-gate.mjs`、`plan-next.mjs`、`doc-plan-clarify.mjs`、`docs.mjs` 793L、`session-state.mjs`、`guard-check.mjs`、`workflow-policy-next.mjs`、`collab-render.mjs` 772L、`doc-templates.mjs`、`flow-cleanup.mjs` `handleCleanup`/`handleAbort` 切 `EXIT.HUMAN (4)` 保留 `previewHash`/`checklist` 且零绕过 `Next:`、`flow-merge.mjs` 748L、`flow-sandbox.mjs` 739L、`flow-inspect.mjs` 718L <= 744L、`flow-start-helpers.mjs` 769L、`flow-lifecycle-finalize.mjs`、`flow-lifecycle-helpers.mjs` 765L、`review-ledger.mjs` 753L）；新增 `scripts/dev/fixtures-human-confirm-gate.mjs` 双向证伪全部 12 处绕过攻击、5 处路径/URI 坑、`authGrant` v2 与两段式重入，并迁绿全部受影响存量夹具（全量 887/887 通过）。
  - **C3**：建立独立动态懒加载目录 `kit/skills/lib/visual/{index,brief-store,brief-controller,viewmodel,render}.mjs`，删除旧平铺 `kit/skills/lib/visual-*.mjs`（`brief-store.mjs` 删重复 `formatClickableFileUri` 改为薄重导出），`doc-plan-brief.mjs` 与 `verify-tools-render.mjs` 改为按需动态 `await import('../../lib/visual/index.mjs')` 且透传 `--telemetry-spans`；将 `scripts/dev/fixtures-visual-debloat-contracts.mjs` 与 `scripts/dev/fixtures-cross-layer-guards.mjs` 演进为五项结构隔离不变量门禁并同步更新 `docs/feature-map.json`。
- **与草案的差异**：
  - `guard-check.mjs` 在扫描未授权任务时同时兼容读取 `<gitCommonDir>/project-forge-flow/tasks` 与 `.worktrees/.state/tasks` 两种任务账本目录，确保跨平台测试与真实工作树均无遗漏；
  - `doc-approval.mjs:verifyPlanApprovalState` 兼容解析 Frontmatter 中 JSON 序列化的 `critique_override` 字段，保持停损人工覆写签字回溯与 `fixtures-plan-wave.mjs` 完全兼容；
  - `flow-cleanup.mjs` 在 `EXIT.HUMAN (4)` 预演 JSON 中保留 `preservedFlags`、`previewHash`、`checklist` 与 `humanReview.promptLines` 回显，同时严格保证 `nextSteps: []` 零绕过命令。
- **关联同步文件**：经 `node scripts/equip.mjs .` 全量同步 `.agents/skills/` 与 `.agents/skills/.pf-manifest.json`（`equip.mjs . --check` 字节级一致），同步更新 `docs/feature-map.json` 与 `scripts/dev/fixtures*.mjs`。
