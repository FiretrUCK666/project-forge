---
kind: spec
title: VS-1 强制人类确认防绕过硬门禁与 Visual 懒加载插件边界
status: draft
tier: L3
created: 2026-12-03
updated: 2026-12-03
issue: null
pr: null
branch: feat/vs1-human-confirm-gate-and-lazy-boundary
owner: planner-vs-e15
owner_account: null
planned_at: 48496022d85b068306d062e8f642f9f2c83e33b5
approved: false
implemented: false
plan_critique: pending
related_prd: ../prd/261202-visual-studio-and-human-confirm-gate-prd.md
related_todo: ../todo/261202-vs1-human-confirm-gate-and-lazy-boundary-todo.md
task_id: vs1-human-confirm-gate-and-lazy-boundary
scope_files: [kit/skills/lib/pending-decisions.mjs, kit/skills/lib/cli-envelope.mjs, kit/skills/lib/doc-frontmatter.mjs, kit/skills/lib/critique-rounds.mjs, kit/skills/lib/doc-approval.mjs, kit/skills/lib/plan-exit-gate.mjs, kit/skills/lib/plan-next.mjs, kit/skills/lib/doc-plan-clarify.mjs, kit/skills/lib/docs.mjs, kit/skills/lib/collab-render.mjs, kit/skills/lib/exit-codes.mjs, kit/skills/lib/subcommand-meta.mjs, kit/skills/lib/guard-check.mjs, kit/skills/lib/workflow-policy-next.mjs, kit/skills/lib/visual-viewmodel.mjs, kit/skills/lib/visual-html.mjs, kit/skills/lib/visual-brief.mjs, kit/skills/lib/visual-brief-store.mjs, kit/skills/lib/visual/index.mjs, kit/skills/lib/visual/viewmodel.mjs, kit/skills/lib/visual/render.mjs, kit/skills/lib/visual/brief-controller.mjs, kit/skills/lib/visual/brief-store.mjs, kit/skills/dev-plan/scripts/doc-plan.mjs, kit/skills/dev-plan/scripts/doc-plan-ops.mjs, kit/skills/dev-plan/scripts/doc-plan-brief.mjs, kit/skills/dev-plan/SKILL.md, kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs, kit/skills/dev-flow/scripts/flow-cleanup.mjs, kit/skills/dev-flow/scripts/flow-merge.mjs, kit/skills/dev-flow/scripts/flow-sandbox.mjs, kit/skills/dev-flow/scripts/flow-inspect.mjs, kit/skills/dev-flow/scripts/flow-start-helpers.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs, kit/skills/dev-review/scripts/review-ledger.mjs, docs/feature-map.json, scripts/dev/fixtures-visual-debloat-contracts.mjs, scripts/dev/fixtures-human-confirm-gate.mjs, scripts/dev/fixtures.mjs, scripts/dev/fixtures-adapter-aci-core.mjs, scripts/dev/fixtures-brownfield-coexistence.mjs, scripts/dev/fixtures-collab-invariants.mjs, scripts/dev/fixtures-concurrency-stress.mjs, scripts/dev/fixtures-conv-s1.mjs, scripts/dev/fixtures-conv-s2.mjs, scripts/dev/fixtures-doc-contract-parity.mjs, scripts/dev/fixtures-doc-depth.mjs, scripts/dev/fixtures-doc-graph.mjs, scripts/dev/fixtures-doc-rules.mjs, scripts/dev/fixtures-docs.mjs, scripts/dev/fixtures-escalation-stoploss.mjs, scripts/dev/fixtures-flow-docs.mjs, scripts/dev/fixtures-flow.mjs, scripts/dev/fixtures-gates-retro-routing.mjs, scripts/dev/fixtures-health-sweep.mjs, scripts/dev/fixtures-heterogeneous-dual-loop.mjs, scripts/dev/fixtures-kernel-dedup.mjs, scripts/dev/fixtures-living-brief.mjs, scripts/dev/fixtures-parallel-dispatch.mjs, scripts/dev/fixtures-r6b-plan.mjs, scripts/dev/fixtures-r7-rootfix.mjs, scripts/dev/fixtures-r8-bugfixes.mjs, scripts/dev/fixtures-runtime-contracts.mjs, scripts/dev/fixtures-trace-sync.mjs, scripts/dev/fixtures-visual-brief-truth.mjs, scripts/dev/fixtures-w4-harness.mjs, scripts/dev/fixtures-w5-blind-fixes.mjs]
depends_on: []
high_risk_paths: [kit/, scripts/dev/preflight.mjs]
---

# VS-1 强制人类确认防绕过硬门禁与 Visual 懒加载插件边界 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（审批状态机契约升级、12 处绕过后门封堵、跨平台可点击 URI 单源收敛与 `kit/skills/lib/visual/ (new)` 动态懒加载隔离建立；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-03` / `2026-12-03` |
| 分支 / Issue / PR | `feat/vs1-human-confirm-gate-and-lazy-boundary` / 未关联 / 未关联 |
| 负责人 / 内审状态 | planner-vs-e15 / `pending` |
| 规划态 | `plan_mode: autonomous`（认领总控 PRD `C1`、`C2`、`C3`，前置依赖：无） |
| 关联 PRD / Todo | `docs/prd/261202-visual-studio-and-human-confirm-gate-prd.md` / `docs/todo/261202-vs1-human-confirm-gate-and-lazy-boundary-todo.md` |

- **变更一句话**：建立单源规划态推导、`authGrant` v2 与两段式 `pendingReviews` 唯一真理审批机、跨平台可点击 `file:///` 人工呈递包并封堵全部 12 处实盘绕过后门与 5 处路径坑；同时将现有 4 份视觉模块迁入独立单向动态懒加载插件目录 `kit/skills/lib/visual/ (new)` 并升级结构隔离门禁与 `--telemetry-spans` 透传。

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
| `kit/skills/lib/pending-decisions.mjs`、`kit/skills/lib/cli-envelope.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/lib/critique-rounds.mjs`、`kit/skills/lib/doc-approval.mjs` | 修改 | 落地 `resolveEffectivePlanMode`、`formatClickableFileUri`、`buildHumanReviewPacket`/`formatHumanReviewChecklist`、下沉 `critiqueTextFingerprint` 至 `doc-frontmatter.mjs`（`SCC = 0`）、升级 `authGrant` v2 + 两段式 `pendingReviews` + `verifyPlanApprovalState` |
| `kit/skills/dev-plan/scripts/doc-plan.mjs`、`doc-plan-ops.mjs`、`doc-plan-brief.mjs`、`kit/skills/dev-plan/SKILL.md`、`kit/skills/lib/subcommand-meta.mjs`、`exit-codes.mjs`、`plan-exit-gate.mjs`、`plan-next.mjs`、`doc-plan-clarify.mjs`、`docs.mjs`、`collab-render.mjs`、`guard-check.mjs`、`workflow-policy-next.mjs`、`kit/skills/dev-flow/scripts/flow-{cleanup,merge,sandbox,inspect,start-helpers,lifecycle-finalize,lifecycle-helpers}.mjs`、`kit/skills/dev-review/scripts/review-ledger.mjs` | 修改 | 新增 `doc-plan authorize`；全链路接入 `verifyPlanApprovalState` 与 `buildHumanReviewPacket`；封堵 12 处绕过后门与 5 处路径/退出码坑（含 `BLOCKED_CONFIRMATION_REQUIRED` 切 `EXIT.HUMAN = 4`、`flow-merge.mjs:414-424` 删绕过 `Next:`、`doc-plan-brief.mjs:247` 修分隔符） |
| `kit/skills/lib/visual/ (new)`（`index.mjs (new)`、`viewmodel.mjs (new)`、`render.mjs (new)`、`brief-controller.mjs (new)`、`brief-store.mjs (new)`）、原平铺 4 文件（迁移删除）、`kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs`、`docs/feature-map.json`、`scripts/dev/fixtures-visual-debloat-contracts.mjs` | 新增 / 迁移 / 修改 | 建立动态 `await import('../../lib/visual/index.mjs')` 懒加载边界、透传 `--telemetry-spans`、升级结构隔离门禁（`core->visual=0`、`static-entry-import=0`、`tracked HTML=0`、`0ms` 冷启动回归） |
| `scripts/dev/fixtures-human-confirm-gate.mjs (new)`、`scripts/dev/fixtures.mjs` 及 29 份受影响存量夹具 | 新增 / 修改 | 补齐 12 项对抗绕过与 Windows/中文/空格/括号/Worktree URI 双向夹具，同步迁移全部 19 份 `approve`/`approveSpec`、2 份 `BLOCKED_CONFIRMATION_REQUIRED` 与 8 份视觉导入夹具 |

## 一、背景与边界声明

- **要改什么**：根治强制人类确认与 Brief 联动审批防绕过全链路（`C1`、`C2`），并在不破坏既有视觉行为的前提下先切出独立单向动态懒加载插件目录 `kit/skills/lib/visual/ (new)` 与结构隔离门禁（`C3`），为 VS-2..VS-4 铺平清洁边界。
- **不改什么**：不改变既有 2+1 视觉渲染内容与算法（10 种镜头提取器与 Spatial Studio 分别归 VS-2 与 VS-3）；不改动 `docs/prd/261201-nextgen-control-plane-prd.md`。
- **本期不做**：不落地 10 种跨语言提取器（VS-2）、不落地 Spatial Studio 布局与前端（VS-3）、不落地纯 Node 几何校验器（VS-4）。
- **复用既有模块**：`kit/skills/lib/doc-frontmatter.mjs`（`stripCritiqueMeta`）、`kit/skills/lib/git-core.mjs`（`canonicalPath`、`stripHomedirLeaks`）、`kit/skills/lib/cli-envelope.mjs`（`emitBlock`）、`kit/skills/lib/exit-codes.mjs`（`EXIT`、`HUMAN_CODES`）、`kit/skills/lib/subcommand-meta.mjs`（`SUBCOMMAND_META`）、`kit/skills/lib/state-paths.mjs`（`resolveAuthGrantStorePath`）。
- **架构基线关系**：严格遵循 `docs/TDD.md` 已演进的 Case 5 架构基线、`arch-rules`、`SCC = 0`、`Plumbing -> Porcelain = 0` 与单文件 `<= 800L`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **单源规划态推导（`kit/skills/lib/pending-decisions.mjs`）**：
   - 新增导出 `resolveEffectivePlanMode({ kind, tier, caseType, doorType, multiSpec, adapter, explicit })`：Case 1/2 返回 `not-applicable`；独立 `two-way` L2 Todo 返回 `autonomous`（除非 `platform-oob`、`one-way` 或显式 `--plan-mode interactive`）；Case 4 / L3 SPEC / PRD（含 `multi_spec`）/ `one-way` / Case 5 (`docs/TDD.md`) 默认 `interactive`。
   - **永不信任 Frontmatter `plan_mode: autonomous`**：下游 `plan-next.mjs:200`、`doc-plan-clarify.mjs:339-341`、`doc-plan-ops.mjs:202` 全部改调 `resolveEffectivePlanMode`。
2. **单源可点击 `file:///` URI 与人工呈递包（`kit/skills/lib/cli-envelope.mjs`）**：
   - 新增导出 `formatClickableFileUri(absPath)`：执行 `pathToFileURL(canonicalPath(absPath)).href.replace(/\(/g, '%28').replace(/\)/g, '%29')`，正确处理 Windows 盘符、空格 `%20`、中文 UTF-8、括号与 UNC 路径；**本地 `[SHOW USER]` 与 `--json` `reviewArtifacts[].fileUri` 严禁经 `stripHomedirLeaks`**（落盘 HTML 与入库文件仍仅用相对路径）。
   - 新增导出 `buildHumanReviewPacket({ title, reason, artifacts, workRoot, mainRoot, promptLines })`（自动按 `doc.abs` -> `workRoot` -> `mainRoot` 解析并标注 `location: 'worktree' | 'main' | 'state-out-of-repo'`）与 `formatHumanReviewChecklist(packet)`，接入 `emitBlock(code, { waiting: true, reviewPacket })`：强制 `EXIT.HUMAN (4)`、强制清空任何可自绕过的 `Next:` 命令、同时输出可读 `[SHOW USER]` 列表与 `--json` `reviewArtifacts[]` + `humanReview`。
3. **零环正文指纹、`authGrant` v2、两段式 `pendingReviews` 与唯一真理 `verifyPlanApprovalState`**：
   - 将 `critiqueTextFingerprint(rawText)` 定义下沉至 `kit/skills/lib/doc-frontmatter.mjs`（紧邻 `stripCritiqueMeta`），`kit/skills/lib/critique-rounds.mjs` 改为 `export { critiqueTextFingerprint } from './doc-frontmatter.mjs'`（`SCC = 0`、零重复导出、全仓调用方零破坏）。
   - `kit/skills/lib/doc-approval.mjs` 将 `<state>/auth-grants.json` 升级至 `schemaVersion: 2`（向下兼容读取 v1）：
     - `grants[]` 支持三域：`scope: 'doc'`（`{ docRel, docSha, briefKey, briefFingerprint }`）、`scope: 'master-prd'`（`{ masterPrdRel, masterPrdSha, briefKey, briefFingerprint, slicePolicy: 'inherit-children' }`，子切片继承时强制 5 项防漂移核验：父正文未改、父 Brief 保持 `confirmed` 且非 `stale`、子切片未升 `one-way`、零未决 `kind: business` 决策、认领 `C*` 与 `high_risk_paths` 未越界）、`scope: 'repo-autonomous' | 'topic-autonomous'`（绑定 `baseRefOid`，仅由 `doc-plan.mjs authorize --scope repo-autonomous --human-approved --reason "<原话>"` 或 `--oob-ref` 落盘，并驱动 `collab-render.mjs:738-750` 挂不可抑制 PR 授权审计块，硬守 3 轮停损、门禁弱化、删分支/工作树与 `kind: business` 四红线）；
     - `pendingReviews[docRel] = { presentationSha, docSha, briefFingerprint, briefHtmlPath, presentedAt }`：两段式呈递回执，未匹配当前 `presentationSha` 的确认一律拦回 `EXIT.HUMAN (4)`；对历史 `fixtures-docs.mjs:129` 与 `fixtures-w4-harness.mjs:371` 的 `--human-approved --skip-critique-reason`，允许经 `evaluateReleaseReason` 实质校验后的 `skipCritiqueReason` 兜底 `userQuote`；
     - 唯一真理函数 `verifyPlanApprovalState({ repoRoot, mainRoot, docRel, docText, fmData, taskId, adapter, ledgerEntry, briefState = null, requireHumanApproval })`（由调用方按需注入 `briefState`，保证零 Visual 导入与 `SCC = 0`）。
4. **全链路封堵 12 处实盘后门与 5 处路径/退出码坑**：
   - 12 处后门逐一闭合：① 普通 `two-way` Case 4/总控 PRD 走 `resolveEffectivePlanMode` 必查 `authGrant`；② 忽略 YAML `plan_mode: autonomous`；③ 裸改 YAML `status: approved`/`approved: true` 被 `verifyPlanApprovalState` 凭 Critique SHA + `authGrant` 拦停；④ 无 `sha=` 旧戳仅豁免已存在于 `baseRef/HEAD` 历史中的旧文档；⑤ `flow-lifecycle-finalize.mjs:302-306` 删除 `planBootstrap` 静默转正 `impl`，`--allow-plan-bootstrap` 锁定 `plan-only`；⑥ `flow-start-helpers.mjs:471` 与 `plan-exit-gate.mjs:514` 限制 `--pr-ref` 仅对 `role === 'inbound-external-pr'` 豁免；⑦ `flow-sandbox.mjs:536-550` `promote` 改调 `verifyPlanApprovalState`；⑧ `flow-inspect.mjs` 交叉检查 `session-state.json` 近期 triage 阻止换 slug 走 `--case 2` 降档；⑨ `flow-inspect.mjs:368-370` 复用旧账本改写 `specFile`/`planBootstrap` 后必重跑 `evaluatePlanExitGate`；⑩ `authGrant` 绑定 `docSha` + 两段式 `pendingReviews` + 实质性理由校验封堵首调自填短理由；⑪ `docs.mjs:542-545` `syncDocsLifecycle` 禁止外部未授权直写 `approved`/`planCritique`；⑫ `WARN_PLAN_NOT_BOUND` 于 `flow-lifecycle-finalize.mjs`、`flow-lifecycle-helpers.mjs` 与 `guard-check.mjs` 对 Case >= 4 无 SPEC 改码兜底阻断，`skipped` 必验证对应 `skipApproved.sha === currentSha`。
   - 5 处路径/阻断坑逐一修复：`formatClickableFileUri` 脱离 `stripHomedirLeaks`、转义 `(` `)`、Worktree 优先定位、`doc-plan-brief.mjs:247` 改用 `resolve(mainRoot, ledger.worktreePath)`、`exit-codes.mjs:148` 与 `flow-cleanup.mjs:303-309,518-522` 将 `BLOCKED_CONFIRMATION_REQUIRED` 移入 `HUMAN_CODES`（`EXIT.HUMAN = 4`）、删除 `flow-merge.mjs:414-424` 绕过 `Next:` 并为 `review-ledger.mjs`/`plan-exit-gate.mjs` 统一挂载 `reviewPacket`。
   - `doc-plan.mjs` 新增 `authorize` 子命令，同步登记 `kit/skills/lib/subcommand-meta.mjs`、`DOC_PLAN_COMMAND_SPEC` 与 `kit/skills/dev-plan/SKILL.md`。
5. **独立懒加载插件目录 `kit/skills/lib/visual/ (new)` 与结构隔离门禁升级**：
   - 将原平铺 4 文件迁入 `kit/skills/lib/visual/`：`index.mjs (new)`（唯一懒加载门面）、`viewmodel.mjs (new)`（迁自 `visual-viewmodel.mjs`）、`render.mjs (new)`（迁自 `visual-html.mjs`）、`brief-controller.mjs (new)`（迁自 `visual-brief.mjs`）、`brief-store.mjs (new)`（迁自 `visual-brief-store.mjs`，复用 `cli-envelope.mjs:formatClickableFileUri`），随后删除原 4 个平铺文件避免 0 入度死库；
   - `doc-plan-brief.mjs` 与 `verify-tools-render.mjs` 移除顶层静态视觉导入，改为仅在命令真正执行时 `await import('../../lib/visual/index.mjs')`；`verify-tools-render.mjs:70-99` 将解析校验后的 `telemetrySpans` 透传给渲染入口；
   - `scripts/dev/fixtures-visual-debloat-contracts.mjs` 将旧 `<= 5 文件 / <= 1,800L` 断言升级为五项结构隔离不变量断言（全仓除两入口外零 `kit/skills/lib/visual/` 导入、`doc-plan-brief.mjs`/`verify-tools-render.mjs` 零顶层静态导入 `visual/`、`tracked HTML = 0`、`kit/skills/lib/visual/**/*.mjs` 单文件 `<= 800L` 且零伪拆分命名、`bench.mjs` 冷启动无退化），并同步更新 `docs/feature-map.json` 与 `fixtures-doc-contract-parity.mjs:176`。

### 贴顶生产文件（`>= 750L`）防爆 800 行预算表（`main @ 4849602` 实测）

| 触达的贴顶文件 | 真实当前行数 | 防爆策略 | 目标行数 |
| --- | --- | --- | --- |
| `kit/skills/lib/critique-rounds.mjs` | 795L | 删 `critiqueTextFingerprint` 本地定义，改为 1 行重导出 `doc-frontmatter.mjs` | `<= 791L` |
| `kit/skills/lib/docs.mjs` | 791L | `syncDocsLifecycle` 仅加 3 行权限守卫并精简冗余注释，逻辑委托 `doc-approval.mjs` | `<= 794L` |
| `kit/skills/dev-review/scripts/review-ledger.mjs` | 789L | L369 与 L622–648 手工拼装 JSON/stderr 收口为单行调用 `emitBlock(..., { waiting: true, reviewPacket })` | `<= 774L` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs` | 788L | 内联审批检查收口为单次调用 `verifyPlanApprovalState` | `<= 778L` |
| `kit/skills/dev-flow/scripts/flow-start-helpers.mjs` | 780L | `--pr-ref` 与 `--allow-plan-bootstrap` 校验收口进 `plan-exit-gate.mjs` | `<= 784L` |
| `kit/skills/lib/collab-render.mjs` | 770L | `renderAuthAuditHeaderBlock` 仅扩展 `grant.scope` 字段读取（`+4L`） | `<= 774L` |
| `kit/skills/dev-flow/scripts/flow-merge.mjs` | 770L | 删 L414–424 绕过 `Next:` 块，人工阻断改调 `emitBlock(..., { waiting: true, reviewPacket })` | `<= 758L` |
| `kit/skills/dev-flow/scripts/flow-sandbox.mjs` | 768L | 删 L536–550 手写 Frontmatter 扫描，改调 `verifyPlanApprovalState` | `<= 762L` |
| `kit/skills/dev-plan/scripts/doc-plan.mjs` | 749L | `authorize` 分发 4 行委托给 `doc-plan-ops.mjs`，仅在 `DOC_PLAN_COMMAND_SPEC` 补声明 | `<= 775L` |

### 关键技术决策表（零未决）

| 决策 | kind | 结论 | 依据 |
| --- | --- | --- | --- |
| `critiqueTextFingerprint` 下沉至 `doc-frontmatter.mjs` | technical | 在 `doc-frontmatter.mjs` 定义并由 `critique-rounds.mjs` 薄重导出 | 防止 `doc-approval.mjs -> critique-rounds.mjs -> docs.mjs -> doc-approval.mjs` 构成循环导入（`SCC = 0`） |
| `BLOCKED_CONFIRMATION_REQUIRED` 升档 `EXIT.HUMAN (4)` | business | 在 `exit-codes.mjs` 由 `FACT_CODES` 迁至 `HUMAN_CODES` 并同步 2 份夹具 | 删除分支与 Worktree 属不可逆人工拍板门禁，须与四档退出码语义一致；见 `human-confirm-and-brief-gate-forensic-blueprint.md` |
| `verifyPlanApprovalState` 注入可选 `briefState` | technical | 由调用方按需注入，不在 `doc-approval.mjs` 导入视觉模块 | 守住 `core -> visual = 0` 与热路径 `0ms` 冷启动回归 |

### 数据与状态变更

- 仓外 `<state>/auth-grants.json` 升级至 `schemaVersion: 2`（新增 `scope`、`docSha`、`masterPrdRel`、`masterPrdSha`、`briefKey`、`briefFingerprint`、`slicePolicy` 与 `pendingReviews` 映射；兼容读取 `schemaVersion: 1`）。
- `kit/skills/lib/exit-codes.mjs` 将 `BLOCKED_CONFIRMATION_REQUIRED` 迁入 `HUMAN_CODES`。
- `docs/feature-map.json` 更新视觉模块映射至 `kit/skills/lib/visual/`。

### 异常、回退与安全边界

- 所有 `EXIT.HUMAN (4)` 阻断点均强制走 `emitBlock(..., { waiting: true, reviewPacket })`；`validateCleanNextSteps` 额外断言 `waiting: true` 时绝不输出 `--human-approved`/`--confirm` 绕过指令。
- 读取旧 v1 `<state>/auth-grants.json` 时自动归一为 `scope: 'doc'`，无迁移中断风险。

### 实现顺序

1. 在 `scripts/dev/fixtures-human-confirm-gate.mjs (new)` 编写覆盖 12 处后门、5 处路径坑、`authGrant` v2 三域、两段式 `pendingReviews` 与动态懒加载边界的 Red 失败用例。
2. 落地 `doc-frontmatter.mjs`（`critiqueTextFingerprint`）、`pending-decisions.mjs`（`resolveEffectivePlanMode`）、`cli-envelope.mjs`（`formatClickableFileUri`、`buildHumanReviewPacket`）、`doc-approval.mjs`（`authGrant` v2、`pendingReviews`、`verifyPlanApprovalState`）与 `exit-codes.mjs`。
3. 接入 `doc-plan.mjs`（`authorize` + `subcommand-meta.mjs` + `SKILL.md`）、`doc-plan-ops.mjs`、`doc-plan-brief.mjs`、`plan-exit-gate.mjs`、`plan-next.mjs`、`doc-plan-clarify.mjs`、`docs.mjs`、`collab-render.mjs`、`guard-check.mjs`、`workflow-policy-next.mjs`、`flow-*` 与 `review-ledger.mjs`。
4. 建立 `kit/skills/lib/visual/ (new)` 动态懒加载目录并迁入 4 模块、删旧平铺文件、透传 `--telemetry-spans`、升级 `fixtures-visual-debloat-contracts.mjs` 与 `docs/feature-map.json`。
5. 迁移 29 份受影响存量夹具，运行 `equip.mjs .`、全量 `preflight`/`fixtures`/`bench`/`verify-injections` 验绿。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 唯一真理 `verifyPlanApprovalState` + 两段式 `pendingReviews`（已选） | 所有入口共享单一校验函数与仓外呈递回执 | 零分支漂移、抗长对话压缩、零循环依赖 | 永不回退到分散手写 Frontmatter 判断 |
| 信任 YAML `plan_mode: autonomous` | 按文档头字段决定是否跳过人审 | AI 可直接改写 YAML 绕过人类审批，12 处后门根源之一 | 永不采纳 |
| 在原平铺 `kit/skills/lib/visual-*.mjs` 上原地扩容 | 不建子目录直接继续堆文件 | 无法用清晰目录边界强制 `core -> visual = 0` 与懒加载门禁 | 永不采纳 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/pending-decisions.mjs`、`cli-envelope.mjs`、`doc-frontmatter.mjs`、`critique-rounds.mjs`、`doc-approval.mjs`、`exit-codes.mjs`、`subcommand-meta.mjs` | 修改 | 单源规划态、可点击 URI、呈递包、`critiqueTextFingerprint` 下沉、`authGrant` v2、`pendingReviews`、`verifyPlanApprovalState`、`BLOCKED_CONFIRMATION_REQUIRED` 升档、注册 `authorize` | `dev-plan`、`dev-flow`、`dev-review` 与全仓 CLI |
| `kit/skills/dev-plan/scripts/{doc-plan,doc-plan-ops,doc-plan-brief}.mjs`、`kit/skills/dev-plan/SKILL.md`、`kit/skills/lib/{plan-exit-gate,plan-next,doc-plan-clarify,docs,collab-render,guard-check,workflow-policy-next}.mjs`、`kit/skills/dev-flow/scripts/flow-{cleanup,merge,sandbox,inspect,start-helpers,lifecycle-finalize,lifecycle-helpers}.mjs`、`kit/skills/dev-review/scripts/review-ledger.mjs` | 修改 | 全链路接入 `verifyPlanApprovalState` 与 `reviewPacket`，封堵 12 处后门与 5 处路径/阻断坑，新增 `doc-plan authorize` | 全部规划、流转、合并、清理与审查入口 |
| `kit/skills/lib/visual/ (new)`（`index.mjs (new)`、`viewmodel.mjs (new)`、`render.mjs (new)`、`brief-controller.mjs (new)`、`brief-store.mjs (new)`）、原 4 平铺 `visual-*.mjs`（迁移删除）、`verify-tools-render.mjs`、`docs/feature-map.json` | 新增 / 迁移 / 删除 | 建立单向动态懒加载插件目录并透传 `--telemetry-spans` | `doc-plan brief`、`verify-tools render` 与功能地图 |
| `scripts/dev/fixtures-human-confirm-gate.mjs (new)`、`fixtures-visual-debloat-contracts.mjs`、`fixtures.mjs` 及 29 份受影响存量夹具（完整名单见 Frontmatter `scope_files`） | 新增 / 修改 | 升级结构隔离门禁、补全 12 处防绕过与跨平台 URI 夹具、迁移全部存量 `approve`/视觉/清理夹具 | 全仓回归测试矩阵 |

- **对外可见的变化**：普通 Case 4 SPEC 与总控 PRD 缺有效授权时默认以 `EXIT.HUMAN (4)` 停步并输出可点击 `file:///` 清单；新增 `doc-plan.mjs authorize` 子命令；`flow.mjs cleanup` 缺 `--confirm` 返回 `EXIT.HUMAN (4)`；`verify-tools.mjs render` 开始透传 `--telemetry-spans`。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；同步 `docs/feature-map.json` 与 29 份受影响夹具。

## 五、冻结的验收标准

<!-- criteria:start -->
- [ ] C1: 单源规划态、`authGrant` v2、两段式 `pendingReviews`、`verifyPlanApprovalState` 与 `doc-plan authorize` 闭环落地（对应总控 PRD `C1`）：`resolveEffectivePlanMode` 准确覆盖四档且忽略 YAML `plan_mode: autonomous`；`critiqueTextFingerprint` 归位 `doc-frontmatter.mjs` 且 `SCC = 0`；`authGrant` v2 支持 `doc`/`master-prd`（5 项防漂移校验任一漂移立即退 `4`）/`repo-autonomous`（挂不可抑制 PR 审计块且硬守 4 红线）；`doc-plan.mjs authorize` 通过 `preflight-command-spec.mjs` 全检。
- [ ] C2: 跨平台可点击 `file:///` 定位包落地且 12 处绕过后门与 5 处路径坑 100% 封堵（对应总控 PRD `C2`）：`formatClickableFileUri` 正确编码 Windows 盘符、中文、空格、括号（`%28`/`%29`）与 Worktree 路径且不被 `stripHomedirLeaks` 破坏；全部 `EXIT.HUMAN (4)` 阻断点（含 `flow cleanup`、`flow merge`、`review-ledger`、`plan-exit-gate`、`doc-plan approve`）统一经 `buildHumanReviewPacket` 输出 `[SHOW USER]` 与 `reviewArtifacts[]` 且零绕过 `Next:`；`scripts/dev/fixtures-human-confirm-gate.mjs (new)` 逐一证伪全部 12 处绕过攻击，全部 29 份受影响存量夹具迁移绿灯。
- [ ] C3: 独立单向动态懒加载插件目录 `kit/skills/lib/visual/ (new)` 建立且零回归（对应总控 PRD `C3`）：原平铺 4 文件整迁并删除（0 死库），`doc-plan-brief.mjs` 与 `verify-tools-render.mjs` 改为按需动态 `await import('../../lib/visual/index.mjs')` 且透传 `--telemetry-spans`；`fixtures-visual-debloat-contracts.mjs` 校验 `core -> visual = 0`、`static-entry-import = 0`、`tracked HTML = 0`、`<= 800L/file`、`SCC = 0`、`Plumbing -> Porcelain = 0`；运行 `node scripts/equip.mjs .` 后，`preflight.mjs`、`fixtures.mjs`、`bench.mjs`（核心 CLI 冷启动 `0ms` 回归）与 `verify-injections.mjs --jobs 4` 全绿。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert <merge-sha>` 并重跑 `node scripts/equip.mjs .`。
- **高风险路径**：`kit/`、`scripts/dev/preflight.mjs`。
- **故障注入预演**：独立审查须注入：① 在 `doc-approval.mjs` 放行未匹配 `presentationSha` 的首调确认，验证 `fixtures-human-confirm-gate.mjs (new)` 抓红；② 在核心流转文件静态导入 `kit/skills/lib/visual/index.mjs (new)`，验证 `fixtures-visual-debloat-contracts.mjs` 抓红；③ 在 `flow-merge.mjs` 恢复 `EXIT.HUMAN` 下的 `--human-approved` `Next:`，验证防绕过断言抓红；并跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- 已确认：用户本轮显式授权全量封堵 12 处绕过后门与 5 处路径坑并建立 `kit/skills/lib/visual/ (new)` 懒加载边界，无遗留待拍板项。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：待实现后填写。
- **与草案的差异**：待实现后填写。
- **关联同步文件**：待实现后填写。
