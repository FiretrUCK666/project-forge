---
kind: spec
title: 无Hook拉取式协作内核与状态机闭环对齐
status: implemented
tier: L3
created: 2026-12-01
updated: 2026-12-01
issue: 304
pr: null
branch: feat/hookless-pull-state-and-flow
owner: planner-de-entropy-e13
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-de-entropy-r2, round=2, sha=40f6cc471f63, summary=R2 核验通过：subcommand-meta/flow.mjs role valueFlag/cli-parity与subcommand-parity双对拍、ROLE_BOUNDARY单源复用、无shell explore模式、4简报逐文件预算(<=1550L)、opts.offline与outer-low-risk-doc全链路接线均闭环；新增三大核心机制(逻辑Skill名激活零路径硬编码、纯函数状态驱动渐进披露+非线性折返零锁死、主Agent长上下文实时重锚+统一确定性跑偏回弹)高内聚零冲突且与8份SKILL.md及AGENTS.md预算兼容；无残余 blocker/major。)"
related_prd: ../../prd/261201-architectural-de-entropy-prd.md
related_todo: ../todo/261201-issue304-hookless-pull-state-and-flow-todo.md
high_risk_paths: [kit/, scripts/, templates/, AGENTS.md]
task_id: hookless-pull-state-and-flow
depends_on: [de-entropy-core-primitives, streaming-scan-and-gate-truth]
scope_files: [kit/skills/dev-flow/scripts/flow.mjs, kit/skills/dev-flow/scripts/flow-context.mjs, kit/skills/dev-flow/scripts/flow-next.mjs, kit/skills/dev-flow/scripts/flow-inspect.mjs, kit/skills/dev-flow/scripts/flow-merge-claim.mjs, kit/skills/dev-flow/scripts/flow-lifecycle.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs, kit/skills/dev-flow/scripts/flow-verify-fastpath.mjs, kit/skills/lib/subcommand-meta.mjs, kit/skills/lib/workflow-policy.mjs, kit/skills/lib/handoff-package.mjs, kit/skills/lib/plan-next.mjs, kit/skills/lib/session-orient.mjs, kit/skills/lib/context-brief.mjs, kit/skills/dev-plan/scripts/doc-plan-ops.mjs, kit/skills/dev-plan/scripts/doc-plan.mjs, kit/skills/dev-review/scripts/review-pack.mjs, kit/skills/dev-review/scripts/review-gates.mjs, scripts/lib/review-helpers.mjs, scripts/review.mjs, templates/agents-project.md, kit/skills/dev-explore/SKILL.md, kit/skills/dev-plan/SKILL.md, kit/skills/dev-edit/SKILL.md, kit/skills/dev-flow/SKILL.md, kit/skills/dev-verify-tools/SKILL.md, kit/skills/dev-review/SKILL.md, kit/skills/dev-govern/SKILL.md, kit/skills/dev-iterate/SKILL.md]
---

# 无Hook拉取式协作内核与状态机闭环对齐 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨技能状态驱动渐进拉取协议、双向 Skill 激活、确定性跑偏回弹与流转状态机根治；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / Issue / PR | `feat/hookless-pull-state-and-flow` / #304 / 未关联 |
| 负责人 / 内审状态 | planner-de-entropy-e13 / `passed` |
| 规划态 | `autonomous`（前置依赖 Slice 1 与 Slice 2，与 Slice 2 零文件交集） |
| 关联 PRD / Todo | `docs/prd/261201-architectural-de-entropy-prd.md` / `docs/archive/todo/261201-issue304-hookless-pull-state-and-flow-todo.md` |

- **变更一句话**：落地「状态驱动渐进拉取（纯函数 + 非线性折返零锁死）+ 双向 Skill 激活（`requiredSkills`）+ 统一确定性跑偏回弹」的 `flow.mjs orient` 内核，消除 8 份 `SKILL.md` 与 `AGENTS.md` 跨技能规则冲突，瘦身 4 套 2,396L 简报模块至 `<= 1,550L`，并根治离线/`--offline` claim、`caseType: 4` 与外环纯文档快路径闭环。

## 系统变更全景

```mermaid
flowchart LR
  Coord["主Agent锚点"] --> Pull["纯函数orient"]
  Truth["Git与存单实态"] --> Pull
  Pull --> Skill["首步加载Skill"]
  Skill --> Act["执行与实证"]
  Act --> Bounce["跑偏确定回弹"]
  Act --> Final["回执与旁路检"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/session-orient.mjs` | 改造（`<= 520L`） | 状态驱动渐进拉取纯函数投影器（含 `requiredSkills` 与按风险轴条件披露）、统一跑偏回弹格式化与 `bypassAudit` |
| `kit/skills/lib/handoff-package.mjs`、`plan-next.mjs`、`context-brief.mjs` | 改造 / 瘦身 | 分别压至 `<= 300L`、`<= 420L`、`<= 310L`（4 模块合计 `<= 1,550L`），保留 `ROLE_BOUNDARY` 单源与 `--handoff` 薄兼容 |
| `kit/skills/dev-flow/scripts/flow.mjs` & `kit/skills/lib/subcommand-meta.mjs` | 改造 | 注册 `orient` 与 `valueFlags` 中的 `role`、更新 `printHelp()` 并过 `cli-parity.mjs` + `subcommand-parity.mjs` |
| `kit/skills/dev-flow/scripts/flow-context.mjs`、`flow-next.mjs`、`flow-inspect.mjs` | 改造 | 接入 `orient`、`flow status` 旁路检测与 `flow-inspect.mjs:405` 拦截 `opts.offline`（`flow-inspect.mjs` `< 745L`） |
| `kit/skills/dev-flow/scripts/flow-merge-claim.mjs` | 改造 | `local-only`/`local-ledger-only`/`opts.offline` 零远端 `git fetch/push`；lease commit 改为可读首行 + 空行 + JSON 正文（兼容旧单行） |
| `kit/skills/lib/workflow-policy.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`flow-lifecycle-hooks.mjs`、`flow-verify-fastpath.mjs` | 改造 | 纯函数状态推导（非线性折返零锁死）、外环纯文档 `outer-low-risk-doc` 快路径完整接线（必跑 `edit-gate --final`、`inner: false`、`submit`/`review-pack` 验真）与跑偏确定性回弹 |
| `kit/skills/dev-plan/scripts/doc-plan-ops.mjs` & `doc-plan.mjs` | 改造（防爆 800L） | `init --kind all/pair/spec` 写 `caseType: 4`；sandbox 上下文去噪（逻辑复用 `plan-next.mjs`，保持 `< 795L`） |
| `kit/skills/dev-review/scripts/review-pack.mjs`、`review-gates.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/review.mjs` | 改造（防爆 800L） | 跑偏确定性回弹（`review-gates.mjs` `< 745L`）；`bypassAudit` 桥接写入 `scripts/lib/review-helpers.mjs`，`scripts/review.mjs` 仅薄调用（`< 785L`） |
| `templates/agents-project.md` 与 8 份 `kit/skills/*/SKILL.md` | 改造（`<= 180L`） | 对齐「主代理带锚点 + 子代理首步加载 `requiredSkills` 再干活」双向契约，消除 8 技能与 `AGENTS.md` 规则冲突（同步跑 `compose-agents.mjs .`） |

## 一、背景与边界声明

- **要改什么**：落地以真实世界状态为输入的无 Hook 纯函数渐进拉取内核（`flow.mjs orient`），将 `requiredSkills` 双向 Skill 激活、非线性折返零锁死、8 份 `SKILL.md` + `AGENTS.md` 零冲突对齐与统一确定性跑偏回弹闭环一体化实现；瘦身 4 套 2,396L 简报模块；修复离线/`--offline` claim、`caseType: 4` 与外环纯文档快路径接线。
- **不改什么**：不触碰 Slice 2 负责的 `govern-tests.mjs`、`edit-gate.mjs`、`doc-audit.mjs`、`doc-audit-helpers.mjs`（零文件交集）；不引入宿主私有 Hook；不删 `--handoff` 旧别名；不触碰 `templates/agents-project.md` 中的 `Dev Profile` `arch-rules` 注释（归 Slice 4）。
- **本期不做**：不放宽独立 Critique 不可自审/3 轮停损硬规则；不弱化任何合并门禁。
- **复用既有模块**：Slice 1 的 `kit/skills/lib/path-intent.mjs (new)`（`isPureDocPath`）；既有 `kit/skills/lib/handoff-package.mjs`（`ROLE_BOUNDARY`）、`kit/skills/lib/ledger.mjs`、`kit/skills/lib/workflow-policy-next.mjs`、`kit/skills/lib/critique-rounds.mjs`、`kit/skills/lib/gate-receipt.mjs`。
- **架构基线关系**：严守 `KIT_SKILL_MAX_LINES <= 180`、`AGENTS.md` 受管区 `< 24KB` 与贴顶文件零原地膨胀（`doc-plan-ops.mjs` 798L、`doc-plan.mjs` 784L、`scripts/review.mjs` 779L 均 `< 795L`）。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **状态驱动渐进拉取内核（`flow.mjs orient` 核心不变量）**：
   - **第一性原理 1 — 纯函数渐进披露（绝不一次性倾倒全流程）**：`orient` / `next` 是「当前真实世界状态」（实时 `git status`、当前 `HEAD`、工作树类型 `sandbox`/`impl`/`main`、已落盘且有效的 `receipts`、真实改动文件触发的风险轴 `riskTier` / `smoke` / `faultInjectionRequired` / `visualCheckRequired`）的**纯函数**：
     - 只披露**当前这一步**需要的 `requiredSkills`、冻结条款 `C1..Cn`、与**从当前态出发的所有合法下一步动作**（`legalNextActions`）；
     - 仅在真实改动命中 `faultInjectionRequired` 时才披露故障注入指引，仅在命中 `visualCheckRequired` 时才披露视觉核验指引，绝不提前剧透后续 10 步。
   - **第一性原理 2 — 允许非线性折返，永不靠线性步数锁死**：
     - 严禁依赖写死的线性步数计数器推进状态；无论子代理中间发生改后回退（`git reset`/`checkout`）、先补测试再 `amend`、或发现跨模块边界切档，只要重跑 `flow.mjs orient` / `next`，引擎即按最新 Git + 存单真相现算当下合法出口与失效回执（例如 `amend` 后 `HEAD` 变化自动判旧实证失效并给出重跑命令），既不被流程卡死，也不能跳步作弊。
   - **第一性原理 3 — 主 Agent 实时重锚防漂移 + 逻辑名双向 Skill 激活（消除 0/11 断链与路径硬编码）**：
     - **主 Agent 长上下文重锚**：主 Agent 每次跨阶段推进或经历长对话后，运行 `flow.mjs next` / `doc-plan.mjs next` 作为极简实时重锚入口（基于实时 Git + 账本纯函数现算，不靠模型记忆），直接输出「当前必须守住的边界（`guardrails`）+ 派发子代理的极短锚点（`dispatchAnchor`：逻辑 Skill 名 + `taskId` + `role` + 拉取命令）」，防止长对话后跳步或派出残缺 Prompt；主 Agent 仍按真实业务上下文自由编写 Prompt（最高优先级）。
     - **`requiredSkills` 只输出逻辑 Skill 名（零路径硬编码）**：`flow.mjs orient` 按 `role + taskState + riskTier/smoke/faultInjection` 确定性计算并返回纯逻辑 Skill 名数组 `requiredSkills`（绝不强制硬编码绝对路径或宿主机文件系统路径）：
       - `implementer` -> `["dev-edit", "dev-flow"]`（缺验真工具或命中 `verify-tools` 盲区时按需追加 `"dev-verify-tools"`）；
       - `reviewer` -> `["dev-review", "dev-flow"]`；
       - `critique` / `plan` -> `["dev-plan"]`；
       - `explore` -> `["dev-explore"]`；
       宿主具备原生 skill 加载能力时直接按逻辑名加载；仅在宿主无原生 skill 工具时由 `AGENTS.md` 约定回退读取仓库相对路径 `.agents/skills/<name>/SKILL.md`。
     - **双形态派发**：有 shell 子代理启动后首步执行 `flow.mjs orient`，按返回的逻辑名 `requiredSkills` 主动加载对应 Skill 再开工；无 shell 只读 `explore` 子代理由主 Agent 派发前预跑 `flow.mjs orient --role explore` 或直接在锚点中给出逻辑 Skill 名 `dev-explore` 与目标目录/文档，绝不要求无 shell 子代理跑终端命令。
   - **唯一角色枚举与 CLI 双对拍**：
     - `--role` 单源复用 `handoff-package.mjs:83-173` `ROLE_BOUNDARY`（规范值 `implementer`/`reviewer`/`critique`/`plan`/`explore`，兼容别名 `impl`/`review`/`planner`）；
     - 在 `kit/skills/lib/subcommand-meta.mjs` 登记 `orient`，在 `kit/skills/dev-flow/scripts/flow.mjs:82-92` `valueFlags` 注册 `role` 并更新 `printHelp()`，确保 `node scripts/dev/cli-parity.mjs` 与 `node scripts/dev/subcommand-parity.mjs` 全绿：
       ```sh
       node .agents/skills/dev-flow/scripts/flow.mjs orient --task de-entropy-core-primitives --role implementer --json
       ```

2. **跨技能 8 份 `SKILL.md` + `AGENTS.md` 零冲突对齐与统一确定性跑偏回弹契约**：
   - **8 技能与 `AGENTS.md` 一致性核查**：逐一审校全部 8 份 `kit/skills/*/SKILL.md` 与 `templates/agents-project.md`（经 `compose-agents.mjs .` 同步至 `AGENTS.md`），消除任何重复说教与规则冲突，统一以下四处边界表述：
     1. 双向 Skill 激活与主 Agent 重锚契约：主代理跨阶段/长对话用 `flow.mjs next` / `doc-plan.mjs next` 实时重锚并带 1–3 行锚点派发 + 子代理首步跑 `orient` 并按逻辑名 `requiredSkills` 加载对应 Skill（宿主原生加载优先，无原生工具时统一回退相对路径 `.agents/skills/<name>/SKILL.md`）再干活；
     2. sandbox 内环 vs 外环边界（sandbox 内 `audit`/校验绝不误导调用外环 `flow start --case 3`）；
     3. 有 shell 子代理 vs 无 shell 只读 `explore` 子代理分工；
     4. 异步子代理派发后静待回执通知、不空转轮询。
   - **统一确定性跑偏回弹契约（Deterministic Drift-Recovery）**：在 `kit/skills/lib/session-orient.mjs` 建立共享错误构造器 `formatDriftRecoveryError({ code, rootCause, recoveryCmd, requiredSkill })`，覆盖全部 5 类高频跑偏场景（由 `flow start`/`verify`/`submit`/`merge` 与 `review-pack` 统一调用）：
     1. 漏跑 `edit-gate` 就 `verify`/`submit`；
     2. 未跑真实 E2E/形式验证（缺 `evidence.json` 或缺 `--e2e-evidence`）就 `submit`；
     3. 审查者未做 `check-empirical` / `check-fault` 直接看 diff 或签 `pass`；
     4. 跨角色越权 `submit`/`merge`（如自审自合或调度代提代合）；
     5. 改码/amend 后 `HEAD` 漂移导致已落盘实证或审查令牌失效。
     每条阻断强制返回：**确定性非零退出码 + 1 行根因（`rootCause`）+ 1 行精确最小可执行恢复命令（`recoveryCmd`）+ 对应逻辑 Skill 名（`requiredSkill`，如 `"dev-review"`，零路径硬编码）**；同时将 `review-gates.mjs` 压至 `< 745L`、`flow-inspect.mjs` 压至 `< 745L`。

3. **四套简报模块逐文件瘦身预算与既有 Fixture 兼容策略**：
   - 现状 4 模块共 2,396 行，瘦身后每文件 `< 550L`、总计 `<= 1,550L`（净减 `>= 35%`）：

     | 模块文件 | 现状行数 | 瘦身后预算 | 职责边界 |
     | --- | --- | --- | --- |
     | `kit/skills/lib/session-orient.mjs` | 478 | `<= 520` | 状态驱动纯函数拉取器（含 `requiredSkills`）、`formatDriftRecoveryError` 与 `bypassAudit` |
     | `kit/skills/lib/handoff-package.mjs` | 791 | `<= 300` | 保留 `ROLE_BOUNDARY` 权威表与 `--handoff` 薄兼容（输出 1–3 行锚点 + 兼容字段） |
     | `kit/skills/lib/plan-next.mjs` | 644 | `<= 420` | 删重复散文拼接，专注规划主题状态与上下文感知 `[NEXT STEP]` |
     | `kit/skills/lib/context-brief.mjs` | 483 | `<= 310` | 删重复常青扫描与长文本排版，复用 `session-orient.mjs` 投影 |
     | **合计** | **2,396** | **`<= 1,550`** | 净减 `>= 846` 行（`>= 35%`） |

   - **受影响既有 Fixture 兼容**：`scripts/dev/fixtures-ux-collab-deentropy.mjs`、`scripts/dev/fixtures-collab-prose-unfurl.mjs`、`scripts/dev/fixtures-w6c-context-brief.mjs` 保持导出函数名与 `--handoff`/`--json` 必填顶层键兼容；仅同步更新绑定旧冗余散文段落的断言，不弱化语义校验。

4. **状态机根治与外环旁路检测（贴顶文件零原地膨胀）**：
   - **`flow-merge-claim.mjs`（226–272 行）与 `flow-inspect.mjs`（405 行）离线零网络（P0）**：`local-only`/`local-ledger-only`/无远端或 `opts.offline` 一律跳过远端 `git fetch`/`git push`；lease commit 升级为可读首行（`chore(claim): <action> <taskId> by <agentId>`）+ 空行 + JSON 正文，`readGitClaimLease` 双向兼容旧单行 JSON。
   - **`doc-plan-ops.mjs` 账本 `caseType: 4`**：`initDoc` 创建 `--kind all`/`pair`/`spec` 且未传 `--case` 时显式写 `caseType: 4`（严保 `doc-plan-ops.mjs` `< 795L`）。
   - **外环纯文档快路径完整接线（`workflow-policy.mjs`、`flow-lifecycle.mjs`、`flow-lifecycle-hooks.mjs`、`flow-verify-fastpath.mjs`）**：基于 `path-intent.mjs (new):isPureDocPath` 与非 `high-risk` 判定，命中 `outer-low-risk-doc` 时必先跑 `edit-gate --final` 与 `runLowRiskDocStaticCheck`，在 `evidence.json` 写 `fastPathKind: 'outer-low-risk-doc'` 与 `inner: false`，被 `submit` 与 `review-pack` 验真认可（同时继续硬拒 `inner: true`）；收口重复前置校验。
   - **外环旁路合入检测（`bypassAudit`）**：核心逻辑落 `session-orient.mjs`，由 `flow status` 直接消费，并经 `scripts/lib/review-helpers.mjs` 桥接至 `scripts/review.mjs`（保持 `< 785L`），显性报红未批准 SPEC、未勾选 Todo 与缺失审查回执。

### 数据与状态变更

- `flow.mjs orient --json` 标准化结构：`{ taskId, role, headSha, baseSha, worktreeKind, changedFiles, riskAxes, requiredSkills, criteria, roleConstraints, legalNextActions, devProfile, receiptCommand }`（`requiredSkills` 为纯逻辑 Skill 名数组，完全由实时 Git + 存单推导，无持久化步数计数器）。
- `flow.mjs next --json` 与 `doc-plan.mjs next --json` 增补主 Agent 重锚紧凑字段 `{ guardrails, dispatchAnchor }`（含逻辑 Skill 名 + `taskId` + `role` + 拉取命令）。
- 跑偏错误 JSON 新增统一字段 `{ code, rootCause, recoveryCmd, requiredSkill }`（`requiredSkill` 为逻辑 Skill 名）。
- Lease commit 升级两段式（兼容旧单行）；`doc-plan-ops.mjs` 写入 `caseType: 4`；`evidence.json` 增加 `fastPathKind: 'outer-low-risk-doc'`。

### 异常、回退与安全边界

- `flow.mjs orient` 纯只读零写入，非法 `--role` 或不存在的 `taskId` 返回非零码及 `formatDriftRecoveryError` 恢复指引。
- `outer-low-risk-doc` 严禁跳过 `edit-gate --final`，触碰任意高风险文档或代码立即回退全量验证。
- 8 份 `kit/skills/*/SKILL.md` 均严守 `<= 180` 行与 `<= 16KB` 预算；`templates/agents-project.md` 新增双向契约精炼控制在 2–3 行以内，确保 `AGENTS.md` 受管区严守 `< 24KB`。

### 实现顺序

1. 在 `scripts/dev/fixtures.mjs` 补齐 Red 用例：纯函数渐进披露（未命中风险轴不提前剧透）、非线性折返（`git reset`/amend 后 `orient` 重算合法出口）、`requiredSkills` 按角色/风险轴确定性返回、5 类跑偏统一回弹字段、离线/`--offline` claim、`caseType: 4`、外环纯文档快路径闭环与 `bypassAudit`。
2. 根治 `flow-merge-claim.mjs`、`flow-inspect.mjs:405`、`doc-plan-ops.mjs`、`workflow-policy.mjs`、`flow-lifecycle.mjs`、`flow-lifecycle-hooks.mjs`、`flow-verify-fastpath.mjs`。
3. 登记 `subcommand-meta.mjs` 与 `flow.mjs`（`orient` + `--role` + `printHelp`），实现 `session-orient.mjs` 纯函数渐进投影器 + `formatDriftRecoveryError` + `bypassAudit`，按预算瘦身 `handoff-package.mjs`、`plan-next.mjs`、`context-brief.mjs`（合计 `<= 1,550L`）。
4. 核查并统一 8 份 `kit/skills/*/SKILL.md` 与 `templates/agents-project.md` 双向 Skill 激活契约及零冲突边界，跑 `node scripts/compose-agents.mjs .` 与 `node scripts/equip.mjs .`。
5. 跑通 `cli-parity.mjs`、`subcommand-parity.mjs`、`preflight.mjs`、`fixtures.mjs`、`review.mjs .` 与 `verify-injections.mjs --jobs 4`。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 纯函数状态驱动渐进披露 + 双向 Skill 激活（已选） | `orient` 基于实时 Git/存单/风险轴现算当前步 `requiredSkills` 与合法动作，支持任意折返 | 消除长文本拷贝、0/11 Skill 断链与线性流程卡死，本质上更简单 | 永不改回线性步数机或拷贝包 |
| 在账本中维护刚性 `stepIndex: 1..10` 线性状态机 | 每执行一条命令加一步数，禁止回退 | 子代理回退、amend 或临时补测时会被步数锁死，迫使人工改账本 | 永不改回 |
| 一次性在 `orient` 输出全流程 10 步攻略与全部 8 个 Skill | 每次拉取倾倒数千字全生命周期说明 | 噪音淹没当前步关键动作，诱发模型跳步或忽视真实风险轴 | 永不改回 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/session-orient.mjs` | 修改（`<= 520L`） | 纯函数渐进拉取投影器（含 `requiredSkills`、按风险轴条件披露）、`formatDriftRecoveryError`、`bypassAudit` | 全部多代理协作会话 |
| `kit/skills/lib/handoff-package.mjs`、`plan-next.mjs`、`context-brief.mjs` | 修改 / 瘦身 | 压至 `<= 300L`、`<= 420L`、`<= 310L`（合计 `<= 1,550L`），保 `ROLE_BOUNDARY` 与 `--handoff` 兼容 | 旧调用方与 3 份 collab/brief 夹具 |
| `kit/skills/dev-flow/scripts/flow.mjs` & `kit/skills/lib/subcommand-meta.mjs` | 修改 | 注册 `orient` 与 `--role`、更新帮助与子命令元数据 | `cli-parity`、`subcommand-parity` |
| `kit/skills/dev-flow/scripts/flow-context.mjs`、`flow-next.mjs`、`flow-inspect.mjs` | 修改 | 接入 `orient`、`flow status` `bypassAudit`、`flow-inspect.mjs:405` `opts.offline` 拦截（`< 745L`） | 多代理流转与离线协作 |
| `kit/skills/dev-flow/scripts/flow-merge-claim.mjs` | 修改 | 离线/`--offline` 零远端 `git fetch/push`；两段式可读 lease commit 并兼容旧格式 | 离线/本地仓库与认领 |
| `kit/skills/lib/workflow-policy.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`flow-lifecycle-hooks.mjs`、`flow-verify-fastpath.mjs` | 修改 | 纯函数状态推导、`outer-low-risk-doc` 全链路接线与跑偏确定性回弹 | `flow verify` / `submit` / `review-pack` |
| `kit/skills/dev-plan/scripts/doc-plan-ops.mjs` & `doc-plan.mjs` | 修改（`< 795L`） | `init --kind all/pair/spec` 写 `caseType: 4`；sandbox 上下文去噪 | `doc-plan init` / `audit` |
| `kit/skills/dev-review/scripts/review-pack.mjs`、`review-gates.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/review.mjs` | 修改 | 跑偏确定性回弹（`review-gates.mjs` `< 745L`）；`review.mjs` 经 `review-helpers.mjs` 薄调用 `bypassAudit` | 审查与交付终检 |
| `templates/agents-project.md` 与 8 份 `kit/skills/*/SKILL.md` | 修改（`<= 180L`） | 双向 Skill 激活契约与 8 技能 + `AGENTS.md` 零冲突对齐 | 全部主/子代理会话与本仓 `AGENTS.md` |

- **对外可见的变化**：新增 `flow.mjs orient --task <id> --role <role> [--json]`（返回 `requiredSkills` 与 `legalNextActions`）；5 类跑偏统一返回确定性非零码 + 1 行根因 + 1 行恢复命令 + `SKILL.md` 入口；`--handoff` 保持向后兼容；外环纯文档变更支持 `outer-low-risk-doc` 快路径。
- **需要同步改的地方**：运行 `node scripts/compose-agents.mjs .` 与 `node scripts/equip.mjs .` 同步 `AGENTS.md` 与 `.agents/skills/`；核验 3 份既有 collab/brief 夹具。

## 五、冻结的验收标准

<!-- criteria:start -->
- [x] C1: `flow.mjs orient --task <id> --role <role> --json` 复用 `handoff-package.mjs:83-173` `ROLE_BOUNDARY`（规范值 `implementer`/`reviewer`/`critique`/`plan`/`explore` 及别名 `impl`/`review`/`planner`），在 `flow.mjs` 与 `subcommand-meta.mjs` 注册并通过 `cli-parity.mjs` 与 `subcommand-parity.mjs`；作为实时 Git + 存单 + `receipts` + 风险轴的**纯函数**，确定性返回当前步 `requiredSkills`（纯逻辑 Skill 名数组如 `["dev-edit", "dev-flow"]`，零绝对/宿主机路径硬编码）、`legalNextActions`、实时 `HEAD` 与唯一回执命令，未命中 `faultInjectionRequired`/`visualCheckRequired` 时不提前倾倒对应指引；`flow.mjs next` / `doc-plan.mjs next` 输出主 Agent 长上下文实时重锚（`guardrails` + 含逻辑 Skill 名的极短 `dispatchAnchor`）；在 `git reset`/amend/切档等非线性折返后重跑 `orient`/`next` 立即现算合法出口零锁死，且完整支持无 shell `explore` 模式。
- [x] C2: Deletion Test 达标：`handoff-package.mjs`（`<= 300L`）、`plan-next.mjs`（`<= 420L`）、`session-orient.mjs`（`<= 520L`）、`context-brief.mjs`（`<= 310L`）四文件总行数从 2,396 行净减 `>= 35%` 至 `<= 1,550` 行（每文件 `< 550L`），`flow-inspect.mjs` `< 745L`、`review-gates.mjs` `< 745L`、`doc-plan-ops.mjs`/`doc-plan.mjs`/`scripts/review.mjs` 均 `< 795L`，且 `--handoff` 与 `fixtures-ux-collab-deentropy.mjs`、`fixtures-collab-prose-unfurl.mjs`、`fixtures-w6c-context-brief.mjs` 全绿兼容。
- [x] C3: 统一确定性跑偏回弹契约覆盖 5 类典型跑偏（漏 `edit-gate`、缺真实 E2E/形式验证就 `submit`、未过 `check-empirical`/`check-fault` 看 diff、跨角色 `merge`、改码后 `HEAD` 漂移），每类阻断均返回非零退出码 + 1 行根因 + 1 行精确恢复命令 + 逻辑 Skill 名（`requiredSkill`，零硬编码路径）；sandbox 上下文抑制失配 `flow start --case 3`；`flow status` 与 `scripts/review.mjs`（经 `session-orient.mjs` + `scripts/lib/review-helpers.mjs`）对未批准 SPEC、未勾选 Todo 或缺失审查回执的外环旁路合入痕迹显性报红。
- [x] C4: 状态机与流转根治经正反用例验证：（a）`flow-merge-claim.mjs` 与 `flow-inspect.mjs:405` 在 `local-only`/`local-ledger-only`/`--offline` 零远端 `git fetch/push`，新 lease commit 为可读首行 + 空行 + JSON 正文且无损解析旧单行 JSON；（b）`doc-plan.mjs init --kind all/pair/spec` 显式写 `caseType: 4`；（c）外环纯文档改动经 `workflow-policy.mjs`/`flow-lifecycle-hooks.mjs`/`flow-verify-fastpath.mjs` 走 `outer-low-risk-doc` 快路径（必跑 `edit-gate --final`、落盘 `inner: false`，被 `submit`/`review-pack` 验真认可；碰高风险文档或代码立即回退全量验证）。
- [x] C5: 8 份 `kit/skills/*/SKILL.md`（全员 `<= 180L`）与 `templates/agents-project.md` 完成主 Agent 实时重锚、逻辑名双向 Skill 激活（原生优先 + 无原生工具回退 `.agents/skills/<name>/SKILL.md`）与零跨技能规则冲突对齐；执行 `node scripts/compose-agents.mjs .` 与 `node scripts/equip.mjs .` 后，`node scripts/dev/preflight.mjs`、`node scripts/dev/cli-parity.mjs`、`node scripts/dev/subcommand-parity.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/compose-agents.mjs . --check`、`node scripts/equip.mjs . --check`、`node scripts/review.mjs .` 与 `node scripts/dev/verify-injections.mjs --jobs 4` 全绿通过。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/compose-agents.mjs .` 与 `node scripts/equip.mjs .`。
- **高风险路径**：`kit/`、`scripts/review.mjs`、`scripts/lib/review-helpers.mjs`、`templates/`、`AGENTS.md`。
- **故障注入预演**：独立审查阶段执行故障注入：（1）在离线/`--offline` claim 注入伪 `git fetch` 验证拦截；（2）对外环纯文档快路径注入 `AGENTS.md` 或绕过 `edit-gate --final` 验证拒绝；（3）触发 5 类跑偏之一（如 `HEAD` 漂移或跳过 `check-empirical`）验证确定性回弹含恢复命令与 `SKILL.md` 入口；（4）抹除审查回执验证 `flow status` 与 `scripts/review.mjs` 报出旁路痕迹，并全量跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- 已确认（用户拍板）：无 Hook 协作采用「主 Agent 自由业务 Prompt + 1–3 行不可变锚点 + `flow.mjs orient` 纯函数状态驱动渐进披露 + 子代理首步主动加载 `requiredSkills` + 统一确定性跑偏回弹契约 + 非线性折返零锁死」。
- 已确认（Critic R1 闭环）：纳入 `subcommand-meta.mjs` 与 `cli-parity.mjs`；统一复用 `ROLE_BOUNDARY`；明确无 shell `explore` 模式；给出 4 简报逐文件预算与 3 份 fixture 兼容；移除 `govern-tests.mjs` 彻底清零与 Slice 2 文件交集；补齐 `opts.offline` 与外环纯文档快路径完整接线；守住贴顶文件零原地膨胀。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：
  - 新增纯函数拉取入口 `flow.mjs orient --task <id> --role <role> [--json]`（注册于 `subcommand-meta.mjs` 与 `flow.mjs`），复用 `handoff-package.mjs` `ROLE_BOUNDARY` 并支持 `impl`/`review`/`planner`/`critic` 别名、纯逻辑名 `requiredSkills`、按风险轴条件渐进披露、非线性 `reset`/`amend` 即时重算 `staleReceipts` 与无 shell 只读 `explore` 模式；`flow.mjs next` 与 `doc-plan.mjs next` 输出主 Agent 紧凑重锚 `{ guardrails, dispatchAnchor }`。
  - 完成 4 套简报 Deletion Test 瘦身至合计 1,393L（`handoff-package.mjs` 298L、`plan-next.mjs` 347L、`session-orient.mjs` 464L、`context-brief.mjs` 284L），贴顶文件均守预算（`flow-inspect.mjs` 741L、`review-gates.mjs` 739L、`doc-plan-ops.mjs` 784L、`doc-plan.mjs` 786L、`scripts/review.mjs` 785L）。
  - 在 `session-orient.mjs` 收口 `formatDriftRecoveryError`（覆盖 5 类跑偏，输出 1 行根因 + 1 行恢复命令 + 纯逻辑名 `requiredSkill`）与 `runBypassAudit`（接线 `flow status` 并经 `scripts/lib/review-helpers.mjs` 桥接至 `scripts/review.mjs` `docs.bypass-audit`）；sandbox 内 `doc-plan audit` 抑制误导性 `flow start --case 3`。
  - 状态机闭环：`flow-merge-claim.mjs` 与 `flow-inspect.mjs` 在 `local-only`/`local-ledger-only`/`--offline` 零远端 `git fetch/push`，两段式可读 lease commit 双向兼容旧单行 JSON；`doc-plan-ops.mjs` `init --kind pair/all/spec` 写入 `caseType: 4`；外环纯非高风险文档过 `edit-gate --final` 走 `outer-low-risk-doc` 快路径（`inner: false`）。
- **与草案的差异**：无核心契约偏差；`flow.mjs status` 单任务与 `--all` 均接入 `bypassAudit`；`buildPlanHandoff` 保留旧 `requiredSkill` 兼容字段并新增纯逻辑名 `requiredSkills`。
- **关联同步文件**：`templates/agents-project.md`、`AGENTS.md`、`docs/TDD.md`、8 份 `kit/skills/*/SKILL.md`、`.agents/skills/`（via `compose-agents.mjs .` & `equip.mjs .`）、`scripts/dev/fixtures-hookless-pull-flow.mjs`。
