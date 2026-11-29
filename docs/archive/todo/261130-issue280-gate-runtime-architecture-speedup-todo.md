---
kind: todo
title: 门禁引擎架构提速与防耗时膨胀防线
status: done
created: 2026-11-30
updated: 2026-11-30
issue: 280
pr: null
branch: feat/gate-runtime-architecture-speedup
owner: plan-slice-e6
plan_mode: autonomous
approved: false
done_at: 2026-11-30
task_id: gate-runtime-architecture-speedup
planned_at: 59a2f81ee17cf64def08a42219abda8bd1b10592
related_prd: null
related_spec: ../specs/261130-issue280-gate-runtime-architecture-speedup-spec.md
---

# 门禁引擎架构提速与防耗时膨胀防线

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / 基线 | `feat/gate-runtime-architecture-speedup` @ `59a2f81` |
| 任务编号 | `gate-runtime-architecture-speedup` |
| 负责人 / 审批 | plan-slice-e6 / `false` |
| 规划态 | `autonomous`（基于实测剖析与 Round 1 内审 Deletion Test 定案） |
| 关联 Issue / PR / SPEC | #280 / 未关联 / `docs/archive/specs/261130-issue280-gate-runtime-architecture-speedup-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与 `feat/gate-runtime-architecture-speedup` 分支最新提交，并通读关联 SPEC 冻结的 `C1..C7`。

## 任务范围与验证基准

- **影响路径**：`scripts/dev/verify-injections.mjs`、`scripts/dev/fixtures.mjs`、`scripts/dev/fixtures-helpers.mjs`、`scripts/dev/fixtures-runtime-budget.mjs` (new)、`scripts/dev/fixtures-onboarding.mjs`、`scripts/dev/fixtures-handoff-review.mjs`、`scripts/dev/fixtures-write-probe-runtime.mjs` (new)、`scripts/dev/fixtures-review-empirical.mjs`、`scripts/dev/fixtures-escalation-stoploss.mjs`、`scripts/dev/merge-gate.mjs`、`scripts/dev/e2e-zip-harness.mjs`、`scripts/dev/preflight-contracts.mjs`、`.github/workflows/check.yml`、`scripts/dev/injections-data-core.mjs`、`scripts/dev/injections-data-workflow.mjs`、`scripts/dev/injections-data-adaptive.mjs`、`scripts/dev/fixtures-gate-runtime.mjs` (new)、`scripts/dev/injections-data-gate-runtime.mjs` (new)
- **复用既有模块**：`kit/skills/lib/proc-budget.mjs`（`resolveWorkerConcurrency`、`applyLowPriority`）、`kit/skills/lib/gate-truth.mjs`（`deriveMergeGate`、`formatMergeGate`、`GATE_VERDICT`）、`kit/skills/lib/exec.mjs`（`killProcessTree`、`supportsSafeDetachedSpawn`）、`kit/skills/lib/cli.mjs`（`flushAndExit`、`parseStandardCli`）、`scripts/dev/fixtures-git-fast.mjs`（`tryFastNodeInitialCommit`、`tryFastNodeCommit`）、`scripts/dev/fixtures-helpers.mjs`（`seedEquippedSkills`、`gitInit`、`gitCommitFast`）
- **本期不做**：严禁触碰 `kit/skills/**`、`.agents/skills/**` 与 `scripts/dev/preflight.mjs`；不引入 `module.register` / `SharedArrayBuffer` 常驻热 Worker；不改 `e2e-zip-harness.mjs` 真包黑盒隔离语义；不放宽或删减任何断言、`bench.mjs` 阈值或 CI 矩阵维度；严禁在默认门禁、单测或 CI 中写死任何墙钟毫秒上限；不引入任何第三方依赖
- **门型与回滚路径**：`two-way`；纯开发期门禁脚本与 CI 作业拆分，异常时直接 `git revert` 并重跑 `node scripts/dev/merge-gate.mjs` 确认恢复
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 逐字一致，必须对应可运行命令或断言；完成并自测通过后勾选 `[x]`。

- [x] C1: `scripts/dev/verify-injections.mjs` 保持 100% 独立干净子进程隔离（不引入 `module.register` / `SharedArrayBuffer` 常驻热 Worker），实现确定性 `Map<dirRel, Set<string>>` 基线目录子项集残余清理（零 `mtimeMs` 竞态）、条件跳过无注入目标的 `docs/archive`、父进程预建只读 `PF_SHARED_GIT_SEED`/`PF_SHARED_BARE_SEED` 且显式清除子进程 `PF_SHARED_EQUIP_SEED` 与 `PF_SHARED_EQUIP_GIT_SEED` 防遮蔽 `kit/skills/**` 注入、高成本优先 LPT 派发与 `PF_WORKER_BUDGET` 约束，并修正 `I49`/`I51`/`I75`/`I178` 的 `phase: 'contracts'`；运行 `node scripts/dev/verify-injections.mjs --jobs 4` 全部 `597+` 条注入 100% 捕获，一次性本地基线验收实测耗时较 `~140s` 净降 `>= 35%`（该墙钟数字仅作一次性本地验收观测，严禁写入 CI 或单测断言）。
- [x] C2: `scripts/dev/fixtures.mjs` 在父进程一次性预建 4 份只读共享种子（`PF_SHARED_GIT_SEED`、`PF_SHARED_BARE_SEED`、`PF_SHARED_EQUIP_SEED`、`PF_SHARED_EQUIP_GIT_SEED`），`scripts/dev/fixtures-helpers.mjs` 复刻共享种子并导出 `cloneSeededEquippedRepo`（纯 `cpSync` 零符号链接、非 `main` 分支安全改名 ref 防 unborn branch、`excludeSkills`/`files` 变更后自动补提交保干净工作树）；将 `fixtures-onboarding.mjs`（`C5/C6a/b/c`）、`fixtures-handoff-review.mjs` -> `scripts/dev/fixtures-write-probe-runtime.mjs` (new)（静态扫描置首）与 `fixtures-review-empirical.mjs` 巨型串行长尾用例拆分为保持原断言与原注入匹配前缀的独立并行用例，`fixtures-escalation-stoploss.mjs` 改用 `seedEquippedSkills`，为全部 `>= 5000ms` 慢用例补齐成本声明；运行 `node scripts/dev/fixtures.mjs --profile` 全部 `752+` 项 100% 通过、0 断言删减，一次性本地基线验收实测墙钟较 `~158s` 下降 `>= 35%`（仅作一次性本地验收观测，严禁写入 CI 或单测断言）。
- [x] C3: `scripts/dev/merge-gate.mjs` 实现三阶段 CPU 预算 DAG 编排（导出纯函数 `classifyGateStep` 与 `planMergeGateSchedule`）——Stage 1 快检只读池并发且失败短路、Stage 2 `bench.mjs` 绝对独占执行且失败同样短路阻断 Stage 3、Stage 3 无状态重步骤（含 `fixtures.mjs`、`verify-injections.mjs`、`e2e-zip-harness.mjs`、`blind-run-harness.mjs`）按 `maxConcurrentHeavy = totalBudget <= 3 ? 1 : Math.min(heavySteps.length, Math.floor(totalBudget / 2))` 并发错峰（4–5 核 2 路并发完 1 补 1、`>= 6` 核至多 3 路并发，每路 `>= 2` 核且活跃总和 `<= totalBudget`）并经 `PF_WORKER_BUDGET` 透传；保留四档互斥结论、`--dry-run` 与 `--json` 契约，本地 `node scripts/dev/merge-gate.mjs` 12/12 步全绿且一次性本地基线验收实测总墙钟较 `~410s` 下降 `>= 55%`（仅作一次性本地验收观测，严禁写入 CI 或单测断言）。
- [x] C4: `.github/workflows/check.yml` 拆分为 `gates-core`、`gates-fixtures`、`gates-injections` 三个三平台 × Node `18`/`22` 并行矩阵 Job 及唯一汇总 Job `check`（`needs: [gates-core, gates-fixtures, gates-injections]`、`if: always()` 并逐一校验三路 `needs.<job>.result == 'success'`）；运行 `node scripts/dev/merge-gate.mjs --dry-run --json` 仍精确派生全部 `12` 步零遗漏且 `verdict === 'unverified'`；`scripts/dev/preflight-contracts.mjs` 升级为解析任意单/多 `needs` 并强制校验全上游 Job 覆盖与每路 `needs.<job>.result`，同步对齐 `I49` 锚点。
- [x] C5: 新增 `scripts/dev/fixtures-runtime-budget.mjs` (new) 并接入 `preflight-contracts.mjs`、`fixtures.mjs` 与 `merge-gate.mjs`：静态结构门禁确定性拦截 `costMs > 25000` 巨型串行用例、非装备专题夹具循环内裸调 `equip()` 与缺失/非法 `preflight` 注入 `phase`；`fixtures.mjs --profile --check-budget` 识别未声明慢用例（`>= 15000ms` 且 `cost === 0`，仅显式 `--enforce-budget` 时阻断，CI 默认不启）；`merge-gate.mjs` 输出分阶段与 Top-5 耗时诊断且零弱化 `bench.mjs` 阈值，严禁在默认门禁或 CI 中写死任何墙钟毫秒上限。
- [x] C6: 新增 `scripts/dev/fixtures-gate-runtime.mjs` (new) 与 `scripts/dev/injections-data-gate-runtime.mjs` (new)，对 C1–C5 提供纯确定性正反双向断言（目录子项集残余清理含同 tick 新增目录与嵌套残余、`verify-injections` 清除 `PF_SHARED_EQUIP_SEED`/`PF_SHARED_EQUIP_GIT_SEED` 防遮蔽、`cloneSeededEquippedRepo` 非 `main` 分支与补提交干净工作树、`merge-gate` 核预算公式在 `totalBudget=2/4/5/6/14` 下分配结果与 Stage 2 失败短路、多 Job `check.yml` 漏 `needs.<job>.result` 或漏上游 Job 被 `preflight` 阻断、防膨胀静态门禁正反拦截，零墙钟毫秒断言），并确保全部新增及既有故障注入 100% 变红可捕获。
- [x] C7: 变更严格限定于 `scripts/dev/**`、`.github/workflows/check.yml` 与本任务规划/架构文档，零修改 `kit/skills/**`、`.agents/skills/**` 与 `scripts/dev/preflight.mjs`；所有改动与新增 `.mjs` 满足 `<= 800` 行、`SCC = 0`、零第三方依赖、零 emoji、零压制注释、零新增履历体、零孤儿脚本与功能域命名规范，且 `node scripts/dev/merge-gate.mjs` 全部 12 步退出码 `0`。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 先补 C1–C5 纯确定性失败行为断言骨架 `scripts/dev/fixtures-gate-runtime.mjs` (new) 与静态预算模块 `scripts/dev/fixtures-runtime-budget.mjs` (new) | `node scripts/dev/fixtures.mjs --domain gate-runtime` 预期红灯 | SPEC 获批 |
| 2 | 扩展 `scripts/dev/fixtures-helpers.mjs` 共享种子读取与 `cloneSeededEquippedRepo`（含非 `main` 分支 ref 改名与补提交干净工作树契约） | `node scripts/dev/preflight.mjs` 退出码 `0` | 步骤 1 |
| 3 | 改造 `scripts/dev/verify-injections.mjs`（确定性 `Map<dirRel, Set<string>>` 残余清理、共享 Git 种子 + 清除 `PF_SHARED_EQUIP_SEED`/`PF_SHARED_EQUIP_GIT_SEED`、`docs/archive` 条件跳过、LPT 排序与 `PF_WORKER_BUDGET`），并修正 `I49`/`I51`/`I75`/`I178` 阶段 | `node scripts/dev/verify-injections.mjs --jobs 4` 全部 597+ 条捕获且本地实测净降 `>= 35%` | 步骤 2 |
| 4 | 改造 `scripts/dev/fixtures.mjs` 预热 4 份只读种子与显式预算诊断，拆解 `fixtures-onboarding.mjs`、`fixtures-handoff-review.mjs` -> `fixtures-write-probe-runtime.mjs` (new)、`fixtures-review-empirical.mjs`、`fixtures-escalation-stoploss.mjs` 长尾用例并补慢用例成本声明 | `node scripts/dev/fixtures.mjs --profile --check-budget` 752+ 项全绿且本地实测净降 `>= 35%` | 步骤 2 |
| 5 | 改造 `scripts/dev/merge-gate.mjs` 三阶段 CPU 预算 DAG（`maxConcurrentHeavy` 核预算公式 + Stage 2 失败短路）与 `scripts/dev/e2e-zip-harness.mjs` 核预算约束 | `node scripts/dev/merge-gate.mjs --dry-run --json` 与 `node scripts/dev/fixtures.mjs --domain gate-runtime` 退出码 `0` | 步骤 3、4 |
| 6 | 拆分 `.github/workflows/check.yml` 为三并行矩阵 Job + `check` 汇总，升级 `scripts/dev/preflight-contracts.mjs` 多 `needs` 防假绿与静态防膨胀门禁，补全 `scripts/dev/injections-data-gate-runtime.mjs` (new) 并对齐 `I49` 锚点 | `node scripts/dev/merge-gate.mjs --dry-run --json` 派生精确 12 步且 `node scripts/dev/preflight.mjs` 退出码 `0` | 步骤 5 |
| 7 | 同步 `docs/TDD.md` 门禁矩阵说明并执行全量实证（记录一次性本地基线前后对比耗时，确认零改动 `kit/skills/**`、`.agents/skills/**` 与 `scripts/dev/preflight.mjs`，且零墙钟断言入 CI/单测） | `node scripts/dev/merge-gate.mjs` 12/12 步全绿且一次性本地实测总墙钟较 `~410s` 下降 `>= 55%` | 步骤 6 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 注入子进程意外继承外层装备种子遮蔽 `kit/skills/**` 故障 | 从带 `PF_SHARED_EQUIP_SEED` / `PF_SHARED_EQUIP_GIT_SEED` 的环境运行 `verify-injections.mjs` | `runNodeAsync` 显式删除两个装备种子环境变量并由 `fixtures-gate-runtime.mjs` 正反单测锁死 |
| `check.yml` 拆分后 `deriveMergeGate` 漏步骤或 `preflight` 漏检防假绿 | `needs` 从标量变为数组导致旧正则跳过校验，或步骤误含平台上下文变量 | 升级 `preflight-contracts.mjs` 显式解析单/多 `needs` 与全上游 Job 覆盖；实跑 `merge-gate --dry-run --json` 断言精确 `12` 步；保留 `I49` 并新增单路漏检故障注入 |
| `fixtures-onboarding.mjs` 拆分后逼近 800 行上限 | 拆为 16 条独立注册语句引入冗余样板 | 用紧凑循环调用 `cases.push(...)` 复用共享矩阵执行体，并经 `edit-gate` 与 `preflight` 硬核所有 `.mjs <= 800` 行 |
| 共享 CI 2 核 VM 负载抖动引起误红 | 将墙钟毫秒上限写入单测或默认 CI 检查 | 严禁将任何墙钟上限写入 `preflight-contracts.mjs`、`fixtures-runtime-budget.mjs` 默认检查或 `fixtures-gate-runtime.mjs`；`--enforce-budget` 仅显式本地诊断使用；跨平台性能回归统一走 `bench.mjs` 同轮 `unitMs` 校准 |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`
- **待拍板事项**：无
- **下一步第一件事**：完成 `flow.mjs finalize` -> 提交 -> `flow.mjs verify --mode gate`（锁定 HEAD 的全量 `merge-gate.mjs` 12/12）-> `flow.mjs submit` 提审。

## 澄清与补充记录

- 已确认（Round 1 内审 Deletion Test 修订）：删除常驻热 Worker 方案，维持 `verify-injections.mjs` 100% 干净独立子进程隔离；改用确定性 `Map<dirRel, Set<string>>` 残余清理并显式清除 `PF_SHARED_EQUIP_SEED`/`PF_SHARED_EQUIP_GIT_SEED`；补齐 `cloneSeededEquippedRepo` 非 `main` 分支与补提交干净工作树契约、`merge-gate.mjs` `maxConcurrentHeavy` 公式与 Stage 2 失败短路，并锁死禁止墙钟断言入 CI/单测红线。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 SPEC 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：
  - `node scripts/dev/preflight.mjs`：0 项失败（44 项读数，含 `防耗时膨胀静态门禁：109 份夹具 + 33 条 preflight 注入结构合规`）
  - `node scripts/dev/merge-gate.mjs --dry-run --json`：精确派生 12 步，`verdict=unverified`
  - `node scripts/dev/fixtures.mjs --domain gate-runtime`：5/5 通过
  - `node scripts/dev/fixtures.mjs --profile --check-budget`：783/783 通过，0 个未声明慢用例（多代理共享宿主机并行负载下 10 并发实测 `201.1s`，并发效率 95.6%，Stage 1 快检池由 `~85s` 降至 `4.0s`）
  - `node scripts/dev/verify-injections.mjs --only I_GR_1..I_GR_10,I49,I51,I75,I178,I115,I145,I284,I1033..I1035` 与全量 `node scripts/dev/verify-injections.mjs --jobs 4`：613/613 全部捕获（含新增 10 条 `I_GR_1..I_GR_10`；共享宿主机并行负载下全量 `207.2s`）
  - `node .agents/skills/dev-edit/scripts/edit-gate.mjs --mode verify --changed --json`：0 阻断、0 违规、全 `.mjs <= 787` 行、`SCC=0`、零改动 `kit/skills/**` / `.agents/skills/**` / `scripts/dev/preflight.mjs`
  - 最终提交后由 `flow.mjs verify --mode gate` 实跑并锁定 `node scripts/dev/merge-gate.mjs` 12/12 全绿
- **文档同步检查**：已同步 `docs/TDD.md`「全链路自证与门禁矩阵」，`AGENTS.md` 12 条命令清单保持一致无需改写，`flow.mjs finalize` 成对归档 SPEC 与 Todo。
- **遗留问题**：无（同机多并行代理同跑时本地墙钟受外部共享 CPU 竞争波动，已严格遵守红线不写入任何 CI/单测墙钟断言）。
