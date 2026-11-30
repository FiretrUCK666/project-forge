---
kind: spec
title: 无Hook拉取式协作内核与状态机闭环对齐
status: draft
tier: L3
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
branch: feat/architectural-de-entropy
owner: planner-de-entropy-e13
plan_mode: autonomous
approved: false
implemented: false
plan_critique: pending
related_prd: ../prd/261201-architectural-de-entropy-prd.md
related_todo: ../todo/261201-hookless-pull-state-and-flow-todo.md
task_id: hookless-pull-state-and-flow
high_risk_paths: [kit/, scripts/]
scope_files: [kit/skills/dev-flow/scripts/flow.mjs, kit/skills/dev-flow/scripts/flow-merge-claim.mjs, kit/skills/dev-flow/scripts/flow-lifecycle.mjs, kit/skills/dev-flow/scripts/flow-verify-fastpath.mjs, kit/skills/lib/handoff-package.mjs, kit/skills/lib/plan-next.mjs, kit/skills/lib/session-orient.mjs, kit/skills/lib/context-brief.mjs, kit/skills/dev-plan/scripts/doc-plan-ops.mjs, kit/skills/dev-govern/scripts/govern-tests.mjs, scripts/review.mjs]
depends_on: [de-entropy-core-primitives]
---

# 无Hook拉取式协作内核与状态机闭环对齐 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨技能协作协议重塑、4 套简报模块瘦身合并与流转状态机根治；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / Issue / PR | `feat/architectural-de-entropy` / 未关联 / 未关联 |
| 负责人 / 内审状态 | planner-de-entropy-e13 / `pending` |
| 规划态 | `autonomous`（落实用户拍板的第一性原理「极短锚点 + 按需实时拉取」） |
| 关联 PRD / Todo | `docs/prd/261201-architectural-de-entropy-prd.md` / `docs/todo/261201-hookless-pull-state-and-flow-todo.md` |

- **变更一句话**：以 `flow.mjs orient` 无 Hook 实时拉取内核取代冗长拷贝式简报，收口瘦身 4 套 2,396 行简报模块，为高频门禁注入自解释修复命令，并根治离线 claim 联网、`caseType: 4` 缺失、外环纯文档快路径与无 CI `orphan-suite` 误报。

## 系统变更全景

```mermaid
flowchart LR
  Coord["主Agent锚点"] --> Pull["实时拉取"]
  Ledger["账本与HEAD"] --> Pull
  Pull --> Sub["子代理执行"]
  Sub --> Receipt["唯一回执"]
  Receipt --> Final["旁路终检"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/session-orient.mjs` | 改造 | 升级为唯一单源实时拉取投影内核，承接 `flow.mjs orient` 与精简 `next` 投影 |
| `kit/skills/lib/handoff-package.mjs`、`plan-next.mjs`、`context-brief.mjs` | 改造 / 瘦身 | 删除与 `session-orient.mjs` 重复的散文拼接逻辑，保留旧 `--handoff` 薄兼容层 |
| `kit/skills/dev-flow/scripts/flow.mjs` & `flow-context.mjs` & `flow-next.mjs` | 改造 | 新增 `orient --task <id> --role <role>` 子命令；`flow status` 暴露外环旁路合入痕迹 |
| `kit/skills/dev-flow/scripts/flow-merge-claim.mjs` | 改造 | `local-ledger-only`/离线零 `git fetch/push`；lease commit 改为可读首行 + 空行 + JSON 正文 |
| `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` & `flow-verify-fastpath.mjs` | 改造 | 外环纯文档 quick-verify 快路径支持与统一前置校验收口；门禁报错输出最小可执行修复命令 |
| `kit/skills/dev-plan/scripts/doc-plan-ops.mjs` & `doc-plan.mjs` | 改造 | `init --kind all/pair/spec` 显式写入 `caseType: 4`；上下文感知削减失配 `[NEXT STEP]` |
| `kit/skills/dev-review/scripts/review-pack.mjs` & `scripts/review.mjs` | 改造 | 门禁报错自解释化；`review.mjs` 显性暴露未批准 SPEC、未勾选 Todo 与缺失审查回执 |
| `kit/skills/dev-govern/scripts/govern-tests.mjs` | 改造 | 无 CI 仓不把 `package.json` `scripts.test` 误标 `orphan-suite` |
| `kit/skills/dev-flow/SKILL.md` 等入口文档 | 改造 | 明确无 Hook 1–3 行锚点拉取法、异步子代理等待原则与无 shell `explore` 工具边界 |

## 一、背景与边界声明

- **要改什么**：重构无 Hook 多代理交接架构为「极短锚点 + 按需实时拉取（Pull-Based Orient）」；合并瘦身四套重复简报构造器；升级高频门禁报错为自解释修复语法并消减失配 `[NEXT STEP]`；修复离线 claim、账本 `caseType`、外环纯文档快路径与无 CI 孤儿测试误报；增加外环旁路合入检测。
- **不改什么**：不引入宿主私有 Hook 或后台守护进程；不删除既有 `--handoff` CLI 参数或破坏现有 `--json` 核心字段；不修改 Slice 1 底层原语契约与 Slice 4 跨层平台/渲染模块。
- **本期不做**：不改变独立 Critique 不可自审/3 轮停损硬规则；不弱化任何合并门禁。
- **复用既有模块**：Slice 1 的 `kit/skills/lib/path-intent.mjs (new)`（`isPureDocPath`）；既有 `kit/skills/lib/ledger.mjs`、`kit/skills/lib/workflow-policy-next.mjs`、`kit/skills/lib/critique-rounds.mjs`、`kit/skills/lib/gate-receipt.mjs`。
- **架构基线关系**：遵循 `docs/TDD.md` 跨宿主零绑定原则与 `SKILL_MAX_LINES` / `KIT_SKILL_MAX_LINES`（180 行）预算红线。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **无 Hook 极短锚点 + 按需实时拉取内核（`flow.mjs orient` + 四套简报收口）**：
   - **第一性原理协议**：主 Agent 根据真实业务与交互上下文自由编写子代理 Prompt，仅需附带 1–3 行不可变锚点（`taskId`、`role`、`workRoot` 或唯一拉取命令，其中 `--role` 支持 `impl`、`review`、`explore`、`plan` 四种角色枚举）：
     ```sh
     node .agents/skills/dev-flow/scripts/flow.mjs orient --task de-entropy-core-primitives --role impl --json
     ```
     （独立规划评审角色对应既有的 `node .agents/skills/dev-plan/scripts/doc-plan.mjs critique-scope --file <specPath> --reviewer <id>`。）
   - **`flow.mjs orient` 实时投影字段（零陈旧拷贝）**：
     - 现场读取任务账本、当前真实 `HEAD` SHA 与相对 `baseSha` 的变更文件摘要（彻底消灭主 Agent 贴过期 SHA）；
     - 现场提取冻结的 `C1..Cn` 验收条款、关联 PRD/SPEC/Todo 路径与审批状态；
     - 按 `--role` 精准投影角色红线（如 `impl` 禁自审自合、`review` 禁改源码、`explore` 严禁写操作且无 shell 时说明只读边界）；
     - 现场输出本仓真实 Dev Profile 验证命令（`quick-test`、`full-test`、`smoke-verify`、`merge-gate`）与高风险路径提示；
     - 给出完成后**唯一闭环回执命令**（如 `impl` 的 `flow.mjs verify` -> `submit --agent <id>`，`review` 的 `review-pack.mjs` -> `flow.mjs merge --agent <id>`），彻底打通主->子 `taskId`/角色/实证/回执链路。
   - **Deletion Test 收口四套简报构造器**：
     - 现状 4 个模块共 2,396 行：`handoff-package.mjs`（791 行）、`plan-next.mjs`（644 行）、`session-orient.mjs`（478 行）、`context-brief.mjs`（483 行）。
     - 将公共数据组装（任务切片、账本状态、常青目录、角色红线、闭环命令）收敛至 `session-orient.mjs` 唯一结构化投影器；
     - `handoff-package.mjs` 瘦身为薄适配层（仅保留面向旧 `--handoff` 参数的 1–3 行锚点提示与兼容字段投影），`plan-next.mjs` 与 `context-brief.mjs` 删除重复散文段落与二次扫描逻辑，四文件总行数净减 `>= 35%`（降至 `<= 1,550` 行），且不破坏既有导出符号签名。

2. **消灭「84 次源码反查税」与上下文感知噪音削减**：
   - 高频门禁自解释报错规范：改造 `doc-plan.mjs audit`、`flow.mjs start`/`verify`、`edit-gate.mjs`、`review-pack.mjs` 的阻断输出，每条 blocker 必须包含：
     - `code`（稳定错误码）+ 触发字段与实际值；
     - `fixSyntax` / `fixCmd`（最小可执行修复命令或精确字段语法示例，例如缺少 `--agent`、缺少 `--e2e-evidence`、Todo 格式不符等，直接给出可运行修复命令，避免子代理翻脚本源码猜参数）。
   - 上下文感知 `[NEXT STEP]` 与告警去噪：
     - 在 sandbox 内执行 `doc-plan audit` 或 `flow verify --inner` 时，根据当前工作树类型（`sandbox-*` vs `impl-*`）抑制失配建议（如不再对 sandbox 提示 `flow start --case 3`，改为提示 `flow promote` 或继续内环迭代）；
     - 折叠低价值信息性 warning，在首屏突出硬阻断（`BLOCKER`）与高风险路径触发器（`high-risk` / 故障注入要求）。
   - 外环旁路合入痕迹检测：
     - 在 `flow status` 与 `scripts/review.mjs` 增加 `bypassAudit` 显性检查项：核查已关联或近期合入分支/当前仓是否存在未 `approved: true` 的活动 SPEC、已完成分支遗留未勾选的 Todo、或缺少有效审查回执（`reviewPassedHead` / `gate-receipt`），发现即显性标红告警，绝不静默放行。
   - 入口技能精简同步：在 `kit/skills/dev-flow/SKILL.md`、`kit/skills/dev-plan/SKILL.md`、`kit/skills/dev-review/SKILL.md`、`kit/skills/dev-explore/SKILL.md` 同步极短锚点拉取法、异步子代理等待原则（派发后等待回执而非空转轮询）与无 shell `explore` 只读工具边界，并严守 `KIT_SKILL_MAX_LINES <= 180` 预算。

3. **状态机与流转契约根治**：
   - **`flow-merge-claim.mjs`（P0 离线阻塞修复）**：
     - 当拓扑角色为 `local-only` / `local-ledger-only` 或传入离线/无远端模式时，`fetchGitClaimRefs`、`acquireGitClaimLease`、`releaseGitClaimLease` 严禁调用任何远端 `git fetch` 或 `git push`，完全在本地账本与本地 claim ref 闭环；
     - lease commit message 格式升级为：首行人类可读摘要（如 `chore(claim): acquire <taskId> by <agentId>`）+ 空行 + 规范 JSON 正文；解析函数 `readGitClaimLease` 双向兼容新版两段格式与历史单行 JSON 格式。
   - **`doc-plan-ops.mjs` 账本 `caseType` 修复**：
     - `initDoc` 在 `--kind all`、`--kind pair`、`--kind spec` 且未显式指定 `--case` 时，显式向账本写入 `caseType: 4`（而非遗留 `null`/未定义导致下游路由退化）。
   - **`flow-lifecycle.mjs` & `flow-verify-fastpath.mjs` 外环纯文档快路径与前置收口**：
     - 统一消费 Slice 1 `path-intent.mjs:isPureDocPath`，在外环 `flow verify` 面对 100% 纯文档改动（不触碰代码、脚本、模板或高风险路径）且显式请求或策略命中低风险文档路径时，允许走 `outer-low-risk-doc` quick-verify 快路径（必跑 `runLowRiskDocStaticCheck` + `edit-gate --final` 并落盘有效 `evidence.json`，绝不伪造 `inner: true`）；
     - 将分散在 `flow-lifecycle.mjs` 与 `flow-verify-fastpath.mjs` 的重复前置校验收口至唯一前置校验函数。
   - **`govern-tests.mjs` 无 CI 仓 `orphan-suite` 修复**：
     - 当仓库不存在 `.github/workflows/` 或其他 CI 配置时，将 `package.json` `scripts.test`（及其他生态清单默认测试入口）视作有效已声明测试入口，不再把该仓正常测试套件误标为 `tests.orphan-suite`。

### 数据与状态变更

- Lease commit message 从单行 JSON 升级为「人类可读首行 + 空行 + JSON 正文」，解析层向下兼容历史单行 JSON。
- `doc-plan-ops.mjs` 写入任务账本的 `caseType` 对 `all`/`pair`/`spec` 默认落盘为 `4`。
- `flow.mjs orient --json` 新增标准化拉取协议结构 `{ taskId, role, headSha, baseSha, changedFiles, criteria, roleConstraints, devProfile, receiptCommand }`。

### 异常、回退与安全边界

- `flow.mjs orient` 严禁执行任何写操作（纯只读查询），若 `taskId` 不存在则返回稳定非零退出码及「列出活跃任务 / 初始化任务」的最小可执行修复命令。
- 外环纯文档快路径（`outer-low-risk-doc`）必须严格检验全部变更文件均满足 `isPureDocPath` 且不命中 `high-risk` 路径（`AGENTS.md`、`SKILL.md`、`.github/workflows/` 等高风险文档绝不走快路径跳过全量验证）。

### 实现顺序

1. 在 `scripts/dev/fixtures.mjs` 补齐 Red 用例：离线 claim 零网络、新版/旧版 lease commit 双向解析、`init --kind pair` 写入 `caseType: 4`、无 CI 仓 `orphan-suite`、`flow.mjs orient` 拉取字段、外环纯文档快路径正反边界、外环旁路合入检出。
2. 根治 `flow-merge-claim.mjs`、`doc-plan-ops.mjs`、`flow-lifecycle.mjs`、`flow-verify-fastpath.mjs`、`govern-tests.mjs`。
3. 升级 `session-orient.mjs` 与 `flow.mjs orient`，对 `handoff-package.mjs`、`plan-next.mjs`、`context-brief.mjs` 执行 Deletion Test 瘦身并保持 `--handoff` 兼容。
4. 升级高频门禁报错自解释提示、上下文感知 `[NEXT STEP]`、`review.mjs`/`flow status` 旁路检测与 4 份 `SKILL.md` 说明。
5. 运行 `node scripts/equip.mjs .` 同步 `.agents/skills/` 并跑通全套门禁。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 极短锚点 + 按需实时拉取（已选） | 主 Agent 自由写 Prompt 附 1–3 行锚点，子代理启动跑 `flow.mjs orient` 现场拉最新状态 | 彻底适配主 Agent 真实自由交互，零过期 SHA、零粘贴断链、跨宿主无 Hook 依赖 | 永不改回粘贴式 |
| 继续扩写 `handoff-package` 大段拷贝包 | 脚本生成数百行交接文本要求主 Agent 原样粘贴给子代理 | 主 Agent 实际会自由改写/删减 Prompt，导致锚点丢失、SHA 过期与 2,396 行维护负担 | 永不改回 |
| 依赖特定宿主 PreToolUse / SubagentStart Hook 注入上下文 | 为特定 IDE/CLI 编写私有 Hook 脚本 | 违反本项目「不绑定具体 AI 宿主」红线，换宿主即失效 | 仅可作为外部宿主用户的可选扩展，不进核心产品层 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/session-orient.mjs` | 修改 | 升级为唯一结构化实时拉取内核，服务 `flow.mjs orient` 与精简投影 | `dev-flow`、`dev-plan`、`dev-review` |
| `kit/skills/lib/handoff-package.mjs`、`plan-next.mjs`、`context-brief.mjs` | 修改 / 瘦身 | 删除重复散文构造，收敛调用 `session-orient.mjs`，保留 `--handoff` 兼容 | 旧调用方与子代理启动流 |
| `kit/skills/dev-flow/scripts/flow.mjs`、`flow-context.mjs`、`flow-next.mjs` | 修改 | 新增 `orient` 子命令；`status` 增加旁路合入痕迹检测；消减失配 `[NEXT STEP]` | 多代理协作主流程 |
| `kit/skills/dev-flow/scripts/flow-merge-claim.mjs` | 修改 | `local-ledger-only`/离线零 `git fetch/push`；可读两段式 lease commit 并兼容旧格式 | 离线/本地仓库与多协作者认领 |
| `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` & `flow-verify-fastpath.mjs` | 修改 | 外环纯文档 quick-verify 快路径、统一前置校验、自解释门禁报错 | `flow verify` / `submit` |
| `kit/skills/dev-plan/scripts/doc-plan-ops.mjs` & `doc-plan.mjs` | 修改 | `init --kind all/pair/spec` 显式写 `caseType: 4`；自解释报错与上下文 `[NEXT STEP]` | `doc-plan init` / `audit` |
| `kit/skills/dev-review/scripts/review-pack.mjs` & `scripts/review.mjs` | 修改 | 自解释门禁报错；`review.mjs` 增加外环旁路合入检测 | 审查与交付终检 |
| `kit/skills/dev-govern/scripts/govern-tests.mjs` | 修改 | 无 CI 仓认可 `package.json` `scripts.test` 不误标 `orphan-suite` | 无 CI 目标仓体检 |
| `kit/skills/dev-flow/SKILL.md`、`kit/skills/dev-plan/SKILL.md`、`kit/skills/dev-review/SKILL.md`、`kit/skills/dev-explore/SKILL.md` | 修改 | 精简写入拉取法、异步子代理等待与无 shell 只读边界 | 全部子代理会话 |

- **对外可见的变化**：新增 `node .agents/skills/dev-flow/scripts/flow.mjs orient --task <id> --role <role> [--json]` 子命令；高频阻断报错增加最小可执行修复命令；`--handoff` 与既有子命令保持兼容。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；同步 `scripts/dev/subcommand-parity.mjs`（登记 `orient`）与 `scripts/dev/fixtures.mjs`。

## 五、冻结的验收标准

<!-- criteria:start -->
- [ ] C1: `node .agents/skills/dev-flow/scripts/flow.mjs orient --task <id> --role <impl|review|explore|plan> --json` 实时返回当前 `HEAD` SHA、变更范围、冻结 `C1..Cn`、角色边界红线、本仓真实 Dev Profile 命令与唯一闭环回执命令；主 Agent 仅传 1–3 行锚点即可无损续接，零陈旧 SHA 拷贝。
- [ ] C2: Deletion Test 达标：`kit/skills/lib/handoff-package.mjs`、`plan-next.mjs`、`session-orient.mjs`、`context-brief.mjs` 四文件总行数由 2,396 行净减 `>= 35%`（降至 `<= 1,550` 行），且 `--handoff` 旧别名及全量既有 fixture 全部兼容通过。
- [ ] C3: 自解释报错与旁路检测达标：`doc-plan audit`、`flow start`、`flow verify`、`edit-gate`、`review-pack` 高频阻断输出全部包含稳定错误码与最小可执行修复命令；sandbox 上下文下不再产出失配 `flow start --case 3` 建议；`flow status` 与 `scripts/review.mjs` 对未批准 SPEC、未勾选 Todo 或缺失审查回执的外环旁路合入痕迹给出显性告警。
- [ ] C4: 状态机与流转根治经正反用例验证：（a）`flow-merge-claim.mjs` 在 `local-ledger-only`/离线模式零远端 `git fetch/push` 调用，新 lease commit 具备人类可读首行 + 空行 + JSON 正文且无损解析旧单行 JSON；（b）`doc-plan.mjs init --kind all/pair/spec` 显式写入 `caseType: 4` 进账本；（c）外环纯文档改动可走 `outer-low-risk-doc` quick-verify 快路径（碰高风险文档或代码时严格回退全量验证）；（d）无 CI 仓 `govern-tests.mjs` 不把 `package.json test` 误标 `orphan-suite`。
- [ ] C5: 4 份受改 `kit/skills/*/SKILL.md` 均满足 `<= 180` 行且清晰写明锚点拉取、异步子代理等待与无 shell 只读边界；执行 `node scripts/equip.mjs .` 后，`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/subcommand-parity.mjs`、`node scripts/equip.mjs . --check` 与 `node scripts/review.mjs .` 全绿通过。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/equip.mjs .`。
- **高风险路径**：`kit/`（协作状态机、审批与验证流转核心）、`scripts/review.mjs`。
- **故障注入预演**：独立审查阶段必须执行故障注入验证：（1）在离线 claim 路径注入伪 `git fetch` 调用验证离线断言即刻阻断；（2）对外环纯文档快路径注入 `AGENTS.md` 高风险文件验证其拒绝走快路径；（3）抹除审查回执验证 `review.mjs`/`flow status` 显性报出旁路痕迹，并跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- 已确认（用户拍板）：放弃让主 Agent 照贴大段脚本生成文本的补丁式交接，采用「自由业务 Prompt + 1–3 行不可变锚点 + `flow.mjs orient` 实时拉取」。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：待实现阶段补齐
- **与草案的差异**：待实现阶段补齐
- **关联同步文件**：待实现阶段补齐
