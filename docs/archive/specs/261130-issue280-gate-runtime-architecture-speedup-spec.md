---
kind: spec
title: 门禁引擎架构提速与防耗时膨胀防线
status: implemented
tier: L3
created: 2026-11-30
updated: 2026-11-30
issue: 280
pr: null
branch: feat/gate-runtime-architecture-speedup
owner: plan-slice-e6
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=crit-slice-e6-r2, round=1, sha=2749cecb1fa0, summary=Round 2 independent read-only critique PASS (Must Fix = 0): verified MF-1 (Deletion Test removed hot worker/preflight.mjs edits), MF-2 (deterministic Map<dirRel,Set> cleanup, explicit deletion of PF_SHARED_EQUIP_SEED/PF_SHARED_EQUIP_GIT_SEED, cloneSeededEquippedRepo non-main ref rename & clean commit), MF-3 (merge-gate maxConcurrentHeavy budget formula & Stage 2 failure short-circuit), MF-4 (zero wall-clock assertions in CI/default gates/tests), zero overlap with kit/skills & .agents/skills, and audit/verify-facts clean.)"
related_prd: null
related_todo: ../todo/261130-issue280-gate-runtime-architecture-speedup-todo.md
high_risk_paths: [.github/workflows/check.yml]
scope_files: [scripts/dev/verify-injections.mjs, scripts/dev/fixtures.mjs, scripts/dev/fixtures-helpers.mjs, scripts/dev/fixtures-runtime-budget.mjs, scripts/dev/fixtures-onboarding.mjs, scripts/dev/fixtures-handoff-review.mjs, scripts/dev/fixtures-write-probe-runtime.mjs, scripts/dev/fixtures-review-empirical.mjs, scripts/dev/fixtures-escalation-stoploss.mjs, scripts/dev/merge-gate.mjs, scripts/dev/e2e-zip-harness.mjs, scripts/dev/preflight-contracts.mjs, .github/workflows/check.yml, scripts/dev/injections-data-core.mjs, scripts/dev/injections-data-workflow.mjs, scripts/dev/injections-data-adaptive.mjs, scripts/dev/fixtures-gate-runtime.mjs, scripts/dev/injections-data-gate-runtime.mjs]
---

# 门禁引擎架构提速与防耗时膨胀防线 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块门禁执行引擎重构与高风险 CI 流水线改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / Issue / PR | `feat/gate-runtime-architecture-speedup` / #280 / 未关联 |
| 负责人 / 内审状态 | plan-slice-e6 / `passed` |
| 规划态 | `autonomous`（基于实测剖析与 Round 1 内审 Deletion Test 定案） |
| 关联 PRD / Todo | 无 / `docs/archive/todo/261130-issue280-gate-runtime-architecture-speedup-todo.md` |

- **变更一句话**：在零弱化任何断言、零跳过任何实跑、零触碰 `kit/skills/**` 与 `.agents/skills/**` 的前提下，保持注入复验 100% 干净子进程隔离，通过确定性基线目录子项集清理与共享 Git 种子、预提交装备模板仓复刻与巨型长尾用例拆解、CPU 预算三阶段 DAG 编排、`.github/workflows/check.yml` 三 Job 并行拆分及零墙钟抖红的防耗时膨胀机械门禁，系统压缩本地与三平台 CI 墙钟时间。

## 系统变更全景

```mermaid
flowchart LR
  CI["check.yml三Job"] -->|"派生12步"| MG["merge-gate编排"]
  MG --> S1["快检只读并发池"]
  S1 --> S2["bench独占校准"]
  S2 -->|"核数预算"| S3["重型核预算DAG"]
  S3 --> VI["隔离注入精简池"]
  S3 --> FX["种子复刻与拆长尾"]
  S3 --> EZ["e2e真包并发"]
  FX --> BG["防耗时膨胀门禁"]
  VI --> BG
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `scripts/dev/verify-injections.mjs` | 改造 | 保持 100% 独立子进程隔离，接入共享只读 Git 种子（显式清除装备种子防遮蔽）、确定性 `Map<dirRel, Set<string>>` 槽位残余清理、`docs/archive` 条件跳过、LPT 调度与 `PF_WORKER_BUDGET` |
| `scripts/dev/fixtures.mjs` | 改造 | 父进程预建 4 份只读共享种子、`PF_WORKER_BUDGET` 接入与显式诊断 `--profile --check-budget` / `--enforce-budget` |
| `scripts/dev/fixtures-helpers.mjs` | 改造 | 复用 `PF_SHARED_GIT_SEED` / `PF_SHARED_BARE_SEED` / `PF_SHARED_EQUIP_SEED` 与预提交装备模板仓 `cloneSeededEquippedRepo`（含非 `main` 分支 ref 改名与补提交干净工作树契约） |
| `scripts/dev/fixtures-runtime-budget.mjs` (new) | 新增 | 防耗时膨胀静态结构门禁与显式诊断预算工具（严禁写入任何 CI 墙钟毫秒上限断言） |
| `scripts/dev/fixtures-onboarding.mjs`、`scripts/dev/fixtures-handoff-review.mjs`、`scripts/dev/fixtures-write-probe-runtime.mjs` (new)、`scripts/dev/fixtures-review-empirical.mjs`、`scripts/dev/fixtures-escalation-stoploss.mjs` | 改造 / 新增 | 拆解实测 Top 长尾巨型串行用例为独立并行用例、复用 `seedEquippedSkills` / `cloneSeededEquippedRepo` 并补全慢用例成本声明 |
| `scripts/dev/merge-gate.mjs`、`scripts/dev/e2e-zip-harness.mjs` | 改造 | 三阶段 CPU 预算 DAG 调度（Stage 1 快检池 -> Stage 2 `bench.mjs` 独占且失败短路 -> Stage 3 `maxConcurrentHeavy` 核预算并行池）与耗时诊断汇总 |
| `.github/workflows/check.yml`、`scripts/dev/preflight-contracts.mjs` | 改造 | CI 拆为 3 并行矩阵 Job + 唯一 `check` 汇总防假绿多 `needs` 校验、接入防膨胀静态结构门禁与注入 `phase` 校验 |
| `scripts/dev/injections-data-core.mjs`、`scripts/dev/injections-data-workflow.mjs`、`scripts/dev/injections-data-adaptive.mjs` | 改造 | 修正 `I49`/`I51`/`I75`/`I178` 错配 `phase: 'contracts'` 并对齐 `I49` 多 Job `check.yml` 锚点 |
| `scripts/dev/fixtures-gate-runtime.mjs` (new)、`scripts/dev/injections-data-gate-runtime.mjs` (new) | 新增 | C1–C5 纯确定性正反双向行为断言与新增门禁故障注入复验数据表（零墙钟断言） |

## 一、背景与边界声明

### 实测瓶颈基线（2026-11-30 在 16 核 Windows 工作树实测）

| 观测维度 | 实测数据 | 根因定位 |
| --- | --- | --- |
| `merge-gate.mjs` 全量 | 本地基线 `~410s`；Windows CI 单 `gates` job 串行 12 步 `18m54s` | `e2e-zip-harness.mjs` 未归入重步骤导致拖住只读池 `~80s`，随后 `fixtures` (`~158s`) -> `bench` (`~18s`) -> `verify-injections` (`~140s`) 全程串行，16 核长期空转 6–12 核 |
| `verify-injections.mjs` | `597` 条注入（`565` 条 fixtures + `32` 条 preflight）；抽样 9 条耗 `31.8s`；仓库非跳过目录 `926` 文件 / `18.75 MB`（`docs/archive` 占 `222` 文件 / `4.20 MB`）；冷启 `node -e 0` 仅 ~80ms（597/4 ≈ 12s），而全树清理实测 `86ms × 597 = 51s` CPU（61 目录纯 `readdirSync` 仅 `5.3ms`） | 每次注入后全树遍历 926 文件 `pruneResidualSlotEntries`；每条子进程重建 `git init` 种子 (`114ms`)；`I49`/`I51`/`I75`/`I178` 错标 `phase: 'suite'` 导致失配后二次全量回退 `preflight`（含 `e2e`）；巨型串行夹具（如 `写操作必须联网探通道`、`多轮失效、Slot 保护`）拖慢命中注入 |
| `fixtures.mjs --profile` | `752` 项断言，`105` 域文件仅 `8` 条声明成本；Top 巨型串行用例独跑实测：`C5/C6c` `53.8s`、`C5/C6a` `37.5s`、`C5/C6b` `30.9s`、`写操作必须联网探通道` `>40s`（并发争抢下 `C5/C6a` 达 `124.2s`、Top 6 占总 CPU `23%`） | 8 个 worker 各自冷跑 `equip()` (`1,531ms × 8 = 12.2s`) 与 `git init`；`C5/C6a/b/c` 在单用例循环内串行复制+提交+worktree 检出 205 个 `.agents/skills/` 文件共 16 轮；`20+` 条 20–78s 慢用例未声明成本导致长尾调度失衡 |
| `e2e-zip-harness.mjs` | 13 场景 6 进程并发独跑 `~80s`（与 `fixtures` 无预算争抢时涨至 `131.9s`） | 未与 `fixtures`/`verify-injections` 共享总核数预算上限，并发运行时发生 CPU 过载争抢 |

### 范围边界

- **要改什么**：`scripts/dev/**` 下门禁执行引擎、测试夹具热点与防耗时膨胀静态门禁，以及 `.github/workflows/check.yml` 并行 Job 拓扑。
- **不改什么**：
  - 严禁修改 `kit/skills/**` 与 `.agents/skills/**`（与并行切片 `flow-lifecycle.mjs` 等完全解耦）；
  - 严禁修改 `kit/skills/lib/gate-truth.mjs`、`kit/skills/lib/proc-budget.mjs`、`scripts/dev/preflight.mjs` 与产品层 `scripts/*.mjs` / `scripts/lib/**`；
  - 严禁删减或放宽任何一条既有用例断言、故障注入或 `bench.mjs` 校准阈值；
  - 保持 `.github/workflows/check.yml` 必过汇总检查名 `check`、`permissions: contents: read`、`pull_request.types: [opened, synchronize, reopened]` 与三平台 × Node `18`/`22` 矩阵不变；
  - **严禁将任何墙钟毫秒上限写入 `preflight-contracts.mjs`、`fixtures-runtime-budget.mjs` 默认检查、`fixtures-gate-runtime.mjs` 断言或默认 CI 步骤**（防 2 核共享 CI VM 抖红）。
- **本期不做**：
  - 不引入常驻热注入 Worker（经 Deletion Test 实证：597 次冷启在 4 槽并行仅占 ~12s，不足以抵消 `module.register` + `SharedArrayBuffer` 带来的进程状态污染与 Node 18 风险）；
  - 不重写 `e2e-zip-harness.mjs` 黑盒解包流程为进程内直调（保留真 `.zip` 隔离黑盒实证语义）；
  - 不修改 `AGENTS.md` 门禁命令列表（`check.yml` 仍执行完全一致的 12 条命令，零漂移）；
  - 不引入任何第三方依赖或外部缓存服务。
- **复用既有模块**：
  - `kit/skills/lib/proc-budget.mjs`：`resolveWorkerConcurrency`、`applyLowPriority`、`DEFAULT_RESERVED_CORES`；
  - `kit/skills/lib/gate-truth.mjs`：`deriveMergeGate`、`formatMergeGate`、`GATE_VERDICT`；
  - `kit/skills/lib/exec.mjs`：`killProcessTree`、`supportsSafeDetachedSpawn`；
  - `kit/skills/lib/cli.mjs`：`flushAndExit`、`parseStandardCli`；
  - `scripts/dev/fixtures-git-fast.mjs`：`tryFastNodeInitialCommit`、`tryFastNodeCommit`；
  - `scripts/dev/fixtures-helpers.mjs`：`seedEquippedSkills`、`gitInit`、`gitCommitFast`。
- **架构基线关系**：完全对齐 `docs/TDD.md` 核心不变量（零第三方依赖、退出码四档、`deriveMergeGate` 四档互斥、单文件 `<= 800` 行、`arch-rules` 单向隔离与无环 `SCC = 0`），不构成 Case 5 冲突。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **改造 1：`scripts/dev/verify-injections.mjs` 隔离注入引擎确定性提速（Deletion Test 极简架构）**
   - **保持 100% 干净独立子进程隔离**：继续通过 `runNodeAsync` 启动干净 `node` 子进程执行每条故障注入，零跨注入 V8/ESM 模块缓存污染、零 `process.on('exit')` 监听泄漏、零 `process.stdout.write` 劫持冲突，100% 兼容 Node 18/22 全版本与 `I1033`/`I1034` 对 `fixtures.mjs` 本身的故障注入。
   - **确定性目录基线子项集残余清理（零 NTFS 时钟竞态）**：
     - 在 `STAGING` 构建完成后一次性收集 `BASE_DIR_CHILDREN: Map<dirRel, Set<string>>`（记录全部基线目录的直接子项名集合；不依赖 `mtimeMs` 杜绝 Windows NTFS 1–15.6ms 同 tick 漏检竞态）。
     - 导出纯函数 `collectBaseDirChildren(rootDir)` 与 `pruneResidualByDirChildren(slotRoot, baseDirChildren)`：每条注入在 `finally` 还原已改文件后，逐目录执行不带 `withFileTypes` 的 `readdirSync(dirAbs)`（全 61 目录实测 `~5.3ms`，较全树递归 `86ms` 提速 `~16×`），凡不在基线 `Set<string>` 中的新增文件或目录立即 `rmSync(..., { recursive: true, force: true })` 递归清除，100% 确定性零漏清。
   - **共享只读 Git 种子与装备种子强隔离**：
     - 父进程在 `SANDBOX` 下一次性预建只读 `PF_SHARED_GIT_SEED` 与 `PF_SHARED_BARE_SEED`（消除 `~565×` 重复 `git init` 开销），经 `runNodeAsync` 注入子进程环境。
     - **防环境遮蔽硬契约**：`runNodeAsync` 构造子进程 `env` 时必须**显式删除 `PF_SHARED_EQUIP_SEED` 与 `PF_SHARED_EQUIP_GIT_SEED`**（`delete childEnv.PF_SHARED_EQUIP_SEED; delete childEnv.PF_SHARED_EQUIP_GIT_SEED`），即使父壳层或外层编排环境已设置该变量，注入子进程内的 `equip()` / `seedEquippedSkills()` 也 100% 从被故障改写的 `slotRoot/kit/skills/**` 读取，绝不遮蔽任何 `kit/skills/**` 注入。
   - **条件跳过 `docs/archive`、阶段纠偏、LPT 调度与核预算接线**：
     - 仅当全部选中注入的 `file`/`alsoDropIn`/`alsoPatches` 均不涉及 `docs/archive/` 时，将 `docs/archive` 纳入 `COPY_SKIP`（省去 222 文件 / 4.20 MB × `(1 + jobs)` 次复制）；一旦存在目标触及 `docs/archive/` 则自动关闭跳过。
     - 修正 `I49`（`injections-data-core.mjs`）、`I51` / `I75`（`injections-data-workflow.mjs`）、`I178`（`injections-data-adaptive.mjs`）的 `phase: 'suite'` -> `phase: 'contracts'`，彻底消除 4 处二次全量 `preflight`（含 `e2e`）回退。
     - 按预计耗时降序 LPT 派发（`preflight:suite`、`domain`、多候选文件及高成本目标域优先派发），叠加改造 2 拆解巨型夹具后的毫秒级首命中（如 `I115`/`I145` 命中静态扫描首用例），消除尾部空转。
     - 接入 `PF_WORKER_BUDGET`：当存在合法正整数 `PF_WORKER_BUDGET` 时，与 `resolveWorkerConcurrency` 及 `--jobs` 取较小值 `Math.min(resolved, budgetCap)`，防止被 `merge-gate.mjs` 并发调度时超核过载。

2. **改造 2：`scripts/dev/fixtures.mjs` + `scripts/dev/fixtures-helpers.mjs` + 长尾巨型用例拆解**
   - **父进程 4 份只读共享种子预热**：
     - `fixtures.mjs` 启动动态 Worker 池前在 `workerBkRoot/seeds` 一次性初始化 4 份只读种子：`PF_SHARED_GIT_SEED`、`PF_SHARED_BARE_SEED`、`PF_SHARED_EQUIP_SEED` 与 `PF_SHARED_EQUIP_GIT_SEED`（默认分支 `main`、已由 `tryFastNodeInitialCommit` 提交 `.agents/skills/` 的只读 Git 模板仓；进程退出时随 `workerBkRoot` 自动销毁）。
     - `fixtures-helpers.mjs` 的 `getSeedGitDir()`、`gitInitBare()`、`getSeedEquippedDir()` 优先读取对应 `PF_SHARED_*` 环境变量（校验目录存在，独立单跑时懒初始化回退）。
   - **`cloneSeededEquippedRepo` 严格隔离与分支/干净工作树契约**：
     - 在 `scripts/dev/fixtures-helpers.mjs` 导出 `cloneSeededEquippedRepo(targetDir, { excludeSkills = [], files = {}, branch = 'main', name = 't', email = 't@t.t', origin = null, upstream = null, message = 'init' } = {})`：
       1. 以纯 `cpSync` 将只读 `PF_SHARED_EQUIP_GIT_SEED`（单跑无环境变量时进程内懒建一份）完整复刻至 `targetDir`（零符号链接、零跨用例共享写态）；
       2. **非 `main` 分支安全改名（防 unborn branch）**：当 `branch && branch !== 'main'` 时，将 `.git/refs/heads/main`（及 `.git/logs/refs/heads/main`）原子移至对应 `refs/heads/<branch>` 并更新 `.git/HEAD` 为 `ref: refs/heads/<branch>\n`，确保 `HEAD` 始终指向真实初始提交而非未诞生分支；
       3. 按需向 `.git/config` 追加 `[user]`、`[remote "origin"]`、`[remote "upstream"]`；
       4. 若 `excludeSkills.length > 0` 则删除对应 `.agents/skills/<skill>` 目录；将 `files` 写入 `targetDir`；只要 `excludeSkills.length > 0` 或 `Object.keys(files).length > 0`，立即调用 `gitCommitFast(targetDir, message, { name, email })` 完成补提交，确保返回的测试仓 100% 处于干净工作树状态（`git status --porcelain === ''`）。
   - **巨型串行长尾用例拆解（零删减断言、零破坏注入锚点）**：
     - `scripts/dev/fixtures-onboarding.mjs`：将 `C5/C6a`（6 触发源）、`C5/C6b`（5 角色）与 `C5/C6c`（5 角色）拆为独立并行用例，保留 `C5/C6a：` / `C5/C6b：` / `C5/C6c：` 标题前缀，改用 `cloneSeededEquippedRepo` 消除 16 轮 205 文件重复提交开销，并控制全文件 `<= 795` 行。
     - `scripts/dev/fixtures-handoff-review.mjs` + `scripts/dev/fixtures-write-probe-runtime.mjs` (new)：将 5 段串行的 `写操作必须联网探通道，不许静默降级成本地记账` 拆出至 `fixtures-write-probe-runtime.mjs`（静态全量扫描置首让 `I115`/`I145` 毫秒级触发，其余 5 组 fake-gh 运行态场景拆为独立并行用例且标题均保留 `写操作必须联网探通道` 前缀），使 `fixtures-handoff-review.mjs` 从 794 行瘦身至 `<= 520` 行。
     - `scripts/dev/fixtures-review-empirical.mjs`：将 `多轮失效、Slot 保护、纯文档免死锁与外部 PR 未扫阻断` 拆为 3 条独立并行用例，保留 `多轮失效、Slot 保护` 标题前缀（保 `I284` 命中）。
     - `scripts/dev/fixtures-escalation-stoploss.mjs`：将 `C13/C22` 内裸 `equip(dir, { tier: 'full', noBackup: true })` 替换为 `seedEquippedSkills(dir)`，消除每次 1.5s 重复装备开销。
   - **完整成本声明与核预算并发**：
     - 为 `--profile` 实测 `>= 5000ms` 的全部慢用例补齐第 3 段 `costMs` 声明，使 `buildDispatchOrder` 首波派发所有重用例；
     - `fixtures.mjs` 未传显式 `--jobs` 时遵循 `PF_WORKER_BUDGET` 上界，独跑 `defaultCap` 提升至 `10`（仍严守 `proc-budget.mjs` 预留 2 核不吃满前台）。

3. **改造 3：`scripts/dev/merge-gate.mjs` CPU 预算三阶段 DAG 编排**
   - 导出纯函数 `classifyGateStep(cmd)` 与 `planMergeGateSchedule(preparedSteps, totalBudget)` 供单测正反双向验证：
     - **Stage 1 (`fast-readonly`)**：所有非重型只读校验步，并发度 `Math.min(totalBudget, 4)`；任一步非零即快速阻断，不启动 Stage 2 与 Stage 3，输出 `verdict = 'failed'`。
     - **Stage 2 (`exclusive-bench`)**：匹配 `bench\.mjs` 的校准步骤**绝对独占执行**（并发度固定为 `1`，前后零并行步骤），保障 `unitMs` 校准与中位数成绩单零失真；**若 Stage 2 任一步退出码非零，立即短路阻断 Stage 3**，保持 `verdict = 'failed'`、`blocking = true` 语义不变。
     - **Stage 3 (`heavy-parallel`)**：匹配 `fixtures\.mjs|verify-injections\.mjs|e2e-zip-harness\.mjs|blind-run-harness\.mjs` 的无状态重步骤（将漏归类的 `e2e-zip-harness.mjs` 正式纳入重步骤）：
       - 并发槽数公式：`maxConcurrentHeavy = totalBudget <= 3 ? 1 : Math.min(heavySteps.length, Math.floor(totalBudget / 2))`；
       - 当 `totalBudget <= 3` 时严格串行（每步获得 `PF_WORKER_BUDGET = totalBudget`），杜绝小核机器过载互相拖死；
       - 当 `totalBudget` 为 `4` 或 `5`（如 6–7 核机）时 `maxConcurrentHeavy = 2`（先 2 路并发、每步 `>= 2` 核且总和 `<= totalBudget`，任一完成立即补派第 3 步）；
       - 当 `totalBudget >= 6`（如 8–16 核机）时 `maxConcurrentHeavy = Math.min(heavySteps.length, 3)`，按权重整数分配（`fixtures` 45%、`verify-injections` 30%、`e2e-zip-harness` 25%，每路下限 `2` 核且活跃步预算之和 `<= totalBudget`，如 16 核 `totalBudget=14` 时分得 `6 / 4 / 4`，8 核 `totalBudget=6` 时分得 `2 / 2 / 2`）；通过环境变量 `PF_WORKER_BUDGET` 下发，不改写派生命令文本。
   - `e2e-zip-harness.mjs`、`fixtures.mjs` 与 `verify-injections.mjs` 统一接入 `PF_WORKER_BUDGET` 上界约束，同时完整保留 `proc-budget.mjs`（`resolveWorkerConcurrency` + `applyLowPriority`）接线（保 `[PerfBudget-C1]` 断言）。
   - 保留 `resultsByIdx` 原始步骤顺序、`GATE_VERDICT` 四档互斥、`--dry-run` 与 `--json` 契约，并在文本与 JSON 输出中增加只读诊断字段 `scheduleSummary`（各阶段耗时、步骤耗时降序 Top-5 与总墙钟）。

4. **改造 4：`.github/workflows/check.yml` 三 Job 并行拆分 + 多 Job 防假绿门禁 + 零抖红防耗时膨胀防线**
   - **CI 拓扑拆分（零步骤增删、单必过检查名不变）**：
     - `gates-core`（矩阵 `ubuntu/windows/macos × node 18/22`，`timeout-minutes: 20`）：顺序执行 `preflight`、`gap-coverage`、`bench`（Job 内自然独占）、`e2e-zip-harness`、`compose-agents --check`、`equip --check`、`sync-toc --check`、`git archive + preflight --package`、`review.mjs`、`govern-audit`（共 10 步）。
     - `gates-fixtures`（同矩阵，`timeout-minutes: 20`）：执行 `node scripts/dev/fixtures.mjs`（1 步）。
     - `gates-injections`（同矩阵，`timeout-minutes: 20`）：执行 `node scripts/dev/verify-injections.mjs --jobs 4`（1 步）。
     - `check`（不带矩阵，`needs: [gates-core, gates-fixtures, gates-injections]`、`if: always()`、`runs-on: ubuntu-latest`）：显式逐一校验三路 `needs.<job>.result == 'success'`，任一非 `success` 即 `exit 1` 拒绝假绿放行。
     - 已实读 `kit/skills/lib/gate-truth.mjs` 核验：`extractExecutionBlocks` 按文件顺序扫取全部 Job 的 `run:` 块，`PLATFORM_ONLY_CONTEXT_RE` 仅跳过 `check` Job 含 `${{ needs.*.result }}` 的汇总块，因此 `deriveMergeGate` 精准派生 `10 + 1 + 1 = 12` 步。
   - **升级 `scripts/dev/preflight-contracts.mjs` 多 Job 防假绿校验**：
     - 导出纯解析/校验函数 `checkWorkflowAggregatorContract(wfText)`：解析 `.github/workflows/check.yml` 中 `jobs:` 下全部非 `check` 上游 Job 名集合 `upstreamJobs` 及 `check:` 下的 `needs` 列表（兼容标量 `needs: gates`、行内列表 `needs: [a, b, c]` 与多行 YAML 列表 `- a`）。
     - 强制断言：`check` 必须覆盖全部 `upstreamJobs`、必须声明 `if: always()`、且 `run:` 正文必须逐一校验每个上游 Job 的 `needs.<job>.result`；缺任一即 `fail(...)`。
     - 同步更新 `I49`（`injections-data-core.mjs`）锚点与 `phase: 'contracts'`，并在 `injections-data-gate-runtime.mjs` (new) 增补「删掉单路 `needs.gates-fixtures.result` 校验」反面注入。
   - **长期防耗时膨胀机械门禁（`scripts/dev/fixtures-runtime-budget.mjs` (new)，严格零墙钟抖红）**：
     - **静态结构门禁（由 `preflight-contracts.mjs` 调用，100% 确定性与机器快慢无关）**：
       1. 扫描全部 `scripts/dev/fixtures-*.mjs`，拦截单用例声明成本 `> MAX_DECLARED_CASE_COST_MS (25000)` 的巨型串行用例（强制拆分为并行用例而非堆叠长循环）；
       2. 扫描非装备专题夹具（排除 `fixtures-equip.mjs`、`fixtures-onboarding.mjs`、`fixtures-brownfield-onboarding.mjs`、`fixtures-w6a-survey-handoff.mjs`）在循环体中裸调 `equip(` 的写法，引导复用 `seedEquippedSkills` / `cloneSeededEquippedRepo`；
       3. 校验 `INJECTIONS` 中每条 `runner: 'preflight'` 均显式声明合法 `phase`（`contracts` | `suite` | `e2e`）。
     - **显式诊断预算工具（仅本地/治理手动触发，CI 默认不启）**：
       - `node scripts/dev/fixtures.mjs --profile --check-budget` 输出未声明成本但实测耗时 `>= UNDECLARED_SLOW_CASE_MS (15000)` 的慢用例清单；仅在显式传入 `--enforce-budget` 时以退出码 `1` 阻断。
       - **防 CI 抖红铁律**：C1–C3 的本地墙钟缩减数字仅为本切片一次性本地基线验收观测，**严禁**将任何墙钟毫秒上限写入 `preflight-contracts.mjs`、`fixtures-runtime-budget.mjs` 默认检查、`fixtures-gate-runtime.mjs` 单测断言或 `.github/workflows/check.yml` 默认命令（跨平台性能回归仍统一交由 `bench.mjs` 同轮 `unitMs` 校准机制把关）。

### 数据与状态变更

- 本次不涉及仓库持久化 Schema、任务账本或分发用户包格式变更。
- 全部临时种子目录（`PF_SHARED_*`）与注入沙盒均创建在系统临时目录 `tmpdir()` 下，进程退出时在 `finally` / `exit` 钩子中统一清理，仓库工作区零写入残留。

### 异常、回退与安全边界

- **隔离与环境安全边界**：
  - `verify-injections.mjs` 维持每条注入独立干净 `node` 子进程与 90s 看门狗 + `killProcessTree`；`finally` 还原已修改文件后以确定性 `Map<dirRel, Set<string>>` 清理全部新增残余；
  - `verify-injections.mjs` 显式清除 `PF_SHARED_EQUIP_SEED` 与 `PF_SHARED_EQUIP_GIT_SEED`，杜绝任何环境泄漏遮蔽 `kit/skills/**` 注入；
  - `docs/archive` 仅在全部选中注入均不触及 `docs/archive/` 时跳过复制。
- **共享种子隔离边界**：
  - `PF_SHARED_*` 目录均为只读输入模板，任何用例仅通过 `cpSync` 独立复刻至自身沙盒（零符号链接、零共享写态），`cloneSeededEquippedRepo` 保证非 `main` 分支无 unborn branch 且返回干净工作树。
- **`bench.mjs` 保真与 CPU 防过载**：
  - `merge-gate.mjs` 保证 Stage 2 `bench.mjs` 独占运行且失败即短路 Stage 3；
  - 全部并发入口保留 `proc-budget.mjs` 接线，低核环境（`totalBudget <= 3`）自动退化串行，杜绝核数过载。

### 实现顺序

1. **防膨胀静态模块与种子原语**：新建 `scripts/dev/fixtures-runtime-budget.mjs` (new)，扩展 `scripts/dev/fixtures-helpers.mjs` 共享种子读取与 `cloneSeededEquippedRepo`（含非 `main` 分支 ref 改名与补提交干净工作树契约）。
2. **改造 1（`verify-injections` 确定性提速）**：改造 `scripts/dev/verify-injections.mjs` 接入确定性 `Map<dirRel, Set<string>>` 残余清理、共享 Git 种子 + 显式清除装备种子、`docs/archive` 条件跳过、LPT 排序与 `PF_WORKER_BUDGET`；修正 `I49`/`I51`/`I75`/`I178` 错配 `phase`。
3. **改造 2（`fixtures` 共享种子与长尾拆解）**：改造 `scripts/dev/fixtures.mjs` 预热 4 份只读种子与显式预算诊断；拆解 `fixtures-onboarding.mjs`、`fixtures-handoff-review.mjs` -> `fixtures-write-probe-runtime.mjs` (new)、`fixtures-review-empirical.mjs` 与 `fixtures-escalation-stoploss.mjs` 并补全慢用例成本声明。
4. **改造 3（`merge-gate` CPU 预算 DAG）**：改造 `scripts/dev/merge-gate.mjs` 三阶段 DAG 调度（含 `maxConcurrentHeavy` 核预算公式与 Stage 2 失败短路）并让 `scripts/dev/e2e-zip-harness.mjs` 尊重 `PF_WORKER_BUDGET`。
5. **改造 4（`check.yml` 并行 Job + 防假绿与静态防膨胀门禁）**：升级 `scripts/dev/preflight-contracts.mjs` 多 `needs` 防假绿校验与静态防膨胀门禁，拆分 `.github/workflows/check.yml` 为 3 并行矩阵 Job + `check` 汇总，对齐 `I49` 锚点。
6. **纯确定性双向断言与全量实测验收**：新增 `scripts/dev/fixtures-gate-runtime.mjs` (new) 与 `scripts/dev/injections-data-gate-runtime.mjs` (new)（零墙钟断言），执行全量门禁并记录一次性本地基线前后对比数据。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 保持 `verify-injections.mjs` 独立子进程 + 确定性目录子项集清理 + 共享 Git 种子 + LPT + 长尾夹具拆解（已选） | 零进程复用风险，聚焦实测占比最大的全树扫描（86ms -> 5.3ms）、重复 `git init`、4 处错误 `phase` 与巨型长尾夹具 | 贯彻 Deletion Test：100% 干净隔离、零 ESM 缓存污染/监听泄漏/stdout 劫持、`I1033`/`I1034` 零风险、全版本 Node 18/22 零兼容隐患 | 若未来注入总数增长至数千条且单条执行降至 `<20ms` 导致进程冷启占比超 60% 时再重新评估 |
| 常驻热 Child Worker + `module.register` + `SharedArrayBuffer` `?pfv=<gen>`（否决） | 每槽位常驻 Node 子进程并挂 ESM Resolve Hook 反复重载模块 | 实测冷启 `node -e 0` 仅 ~80ms（597/4 ≈ 12s），收益远不足以抵消 5 类污染风险（绕过 `fixtures.mjs` 伤 `I1033`/`I1034`、`process.on('exit')` 监听泄漏、模块顶层态残留、孤儿脚本与 `stdout` 覆写冲突） | 仅在所有测试与门禁入口彻底无全局态且进程冷启成为主导瓶颈时重新评估 |
| `worker_threads.Worker` 跑注入（否决） | 主进程内用 `worker_threads` 跑每条 fixture 注入 | `fixtures-helpers.mjs` 的 `runCliInProcessUnlocked` 调用 `process.chdir(opts.cwd)`，在 `worker_threads` 中直接抛 `ERR_WORKER_UNSUPPORTED_OPERATION` | 仅当全部 CLI 入口完全消除 `process.chdir` 依赖并改为显式 `cwd` 传参时才具备可行性 |
| 用 `statSync.mtimeMs` 做槽位残余清理（否决） | 仅比对目录 `mtimeMs` 决定是否扫描残余 | Windows NTFS 时钟粒度 1–15.6ms 下同 tick 写新文件可能漏检；而 61 目录纯 `readdirSync` 子项集比对实测仅 `5.3ms` 且 100% 零竞态 | 永远不选（确定性子项集比对既更快又零竞态） |
| 跳过部分 CI 矩阵或把墙钟上限写死进 CI 断言（否决） | 抽样跑注入或在单测/CI 硬编码墙钟秒数阈值 | 前者违反零弱化门禁红线，后者会在 2 核共享 CI VM 负载波动时制造大量假红 | 永远不选 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `scripts/dev/verify-injections.mjs` | 修改 | 共享只读 Git 种子 + 显式清除 `PF_SHARED_EQUIP_SEED`/`PF_SHARED_EQUIP_GIT_SEED`、确定性 `Map<dirRel, Set<string>>` 残余清理、`docs/archive` 条件跳过、LPT 排序与 `PF_WORKER_BUDGET` | 本地与 CI 故障注入复验 |
| `scripts/dev/fixtures.mjs` | 修改 | 池启动前预建 4 份只读共享种子、接入 `PF_WORKER_BUDGET`、提升独跑默认上界至 10、支持显式诊断 `--check-budget` / `--enforce-budget` | 本地与 CI 行为断言 |
| `scripts/dev/fixtures-helpers.mjs` | 修改 | 支持 `PF_SHARED_*` 共享只读种子、导出 `cloneSeededEquippedRepo`（含非 `main` 分支 ref 改名与补提交干净工作树契约） | 全部 `fixtures-*.mjs` 与 `verify-injections` |
| `scripts/dev/fixtures-runtime-budget.mjs` (new) | 新增 | 防耗时膨胀静态结构门禁与显式诊断预算判据（零墙钟硬门禁） | `preflight-contracts.mjs`、`fixtures.mjs`、`merge-gate.mjs` |
| `scripts/dev/fixtures-onboarding.mjs` | 修改 | 拆分 `C5/C6a/b/c` 巨型循环为独立并行用例并复用 `cloneSeededEquippedRepo`（`<= 795` 行） | `fixtures.mjs` 并发长尾 |
| `scripts/dev/fixtures-handoff-review.mjs` | 修改 | 移出 `写操作必须联网探通道` 至独立域文件，行宽回落安全区 | `fixtures.mjs` |
| `scripts/dev/fixtures-write-probe-runtime.mjs` (new) | 新增 | 承接拆分后的静态置首 + 5 组 fake-gh 并行写探针用例（保持原标题前缀与全部断言） | `fixtures.mjs`、`I115`/`I145` |
| `scripts/dev/fixtures-review-empirical.mjs` | 修改 | 将 3 段串行长用例拆为独立并行用例并保留 `多轮失效、Slot 保护` 前缀 | `fixtures.mjs`、`I284` |
| `scripts/dev/fixtures-escalation-stoploss.mjs` | 修改 | `C13/C22` 改用 `seedEquippedSkills` 并补准确成本声明 | `fixtures.mjs` |
| `scripts/dev/merge-gate.mjs` | 修改 | 三阶段 CPU 预算 DAG 调度（`maxConcurrentHeavy` 公式 + Stage 2 失败短路）、纳入 `e2e-zip-harness` 与 `scheduleSummary` 耗时汇总 | 本地合入门禁编排 |
| `scripts/dev/e2e-zip-harness.mjs` | 修改 | 支持遵循 `PF_WORKER_BUDGET` 并发上界 | `merge-gate.mjs` 并发调度 |
| `scripts/dev/preflight-contracts.mjs` | 修改 | 升级 `check.yml` 多 `needs` 列表解析与全上游 `needs.<job>.result` 防假绿校验，接入静态防膨胀结构门禁 | `preflight.mjs`、CI 门禁 |
| `.github/workflows/check.yml` | 修改 | 拆为 `gates-core`、`gates-fixtures`、`gates-injections` 三并行矩阵 Job + 唯一 `check` 汇总 Job | 三平台 CI 与 `deriveMergeGate` |
| `scripts/dev/injections-data-core.mjs`、`scripts/dev/injections-data-workflow.mjs`、`scripts/dev/injections-data-adaptive.mjs` | 修改 | 修正 `I49`/`I51`/`I75`/`I178` 错配 `phase: 'contracts'` 并同步 `I49` 多 Job 锚点 | `verify-injections.mjs` |
| `scripts/dev/fixtures-gate-runtime.mjs` (new)、`scripts/dev/injections-data-gate-runtime.mjs` (new) | 新增 | C1–C5 纯确定性正反双向行为断言（零墙钟断言）与新增门禁故障注入 | `fixtures.mjs`、`verify-injections.mjs` |

- **对外可见的变化**：
  - `scripts/dev/fixtures.mjs` 新增可选显式诊断标志 `--check-budget` / `--enforce-budget`（CI 默认不启用 `--enforce-budget`）；
  - `scripts/dev/merge-gate.mjs` JSON 输出新增只读诊断字段 `scheduleSummary`（不改变既有 `verdict`/`blocking`/`steps`/`executed`/`reasons` 字段）；
  - `.github/workflows/check.yml` 在 GitHub Actions UI 中展示 `gates-core` / `gates-fixtures` / `gates-injections` 三个并行矩阵 Job，分支保护必过汇总检查仍为 `check`。
- **需要同步改的地方**：
  - `docs/TDD.md`（实现完成合入前同步「全链路自证与门禁矩阵」对 `merge-gate.mjs` / `verify-injections.mjs` / `fixtures-runtime-budget.mjs` 的现状描述）；
  - `scripts/dev/injections-data-core.mjs` 的 `I49` 锚点（随 `.github/workflows/check.yml` 同步更新）；
  - `AGENTS.md` 命令清单保持 12 条命令完全一致，无需改写受管模板。

## 五、冻结的验收标准

- [x] C1: `scripts/dev/verify-injections.mjs` 保持 100% 独立干净子进程隔离（不引入 `module.register` / `SharedArrayBuffer` 常驻热 Worker），实现确定性 `Map<dirRel, Set<string>>` 基线目录子项集残余清理（零 `mtimeMs` 竞态）、条件跳过无注入目标的 `docs/archive`、父进程预建只读 `PF_SHARED_GIT_SEED`/`PF_SHARED_BARE_SEED` 且显式清除子进程 `PF_SHARED_EQUIP_SEED` 与 `PF_SHARED_EQUIP_GIT_SEED` 防遮蔽 `kit/skills/**` 注入、高成本优先 LPT 派发与 `PF_WORKER_BUDGET` 约束，并修正 `I49`/`I51`/`I75`/`I178` 的 `phase: 'contracts'`；运行 `node scripts/dev/verify-injections.mjs --jobs 4` 全部 `597+` 条注入 100% 捕获，一次性本地基线验收实测耗时较 `~140s` 净降 `>= 35%`（该墙钟数字仅作一次性本地验收观测，严禁写入 CI 或单测断言）。
- [x] C2: `scripts/dev/fixtures.mjs` 在父进程一次性预建 4 份只读共享种子（`PF_SHARED_GIT_SEED`、`PF_SHARED_BARE_SEED`、`PF_SHARED_EQUIP_SEED`、`PF_SHARED_EQUIP_GIT_SEED`），`scripts/dev/fixtures-helpers.mjs` 复刻共享种子并导出 `cloneSeededEquippedRepo`（纯 `cpSync` 零符号链接、非 `main` 分支安全改名 ref 防 unborn branch、`excludeSkills`/`files` 变更后自动补提交保干净工作树）；将 `fixtures-onboarding.mjs`（`C5/C6a/b/c`）、`fixtures-handoff-review.mjs` -> `scripts/dev/fixtures-write-probe-runtime.mjs` (new)（静态扫描置首）与 `fixtures-review-empirical.mjs` 巨型串行长尾用例拆分为保持原断言与原注入匹配前缀的独立并行用例，`fixtures-escalation-stoploss.mjs` 改用 `seedEquippedSkills`，为全部 `>= 5000ms` 慢用例补齐成本声明；运行 `node scripts/dev/fixtures.mjs --profile` 全部 `752+` 项 100% 通过、0 断言删减，一次性本地基线验收实测墙钟较 `~158s` 下降 `>= 35%`（仅作一次性本地验收观测，严禁写入 CI 或单测断言）。
- [x] C3: `scripts/dev/merge-gate.mjs` 实现三阶段 CPU 预算 DAG 编排（导出纯函数 `classifyGateStep` 与 `planMergeGateSchedule`）——Stage 1 快检只读池并发且失败短路、Stage 2 `bench.mjs` 绝对独占执行且失败同样短路阻断 Stage 3、Stage 3 无状态重步骤（含 `fixtures.mjs`、`verify-injections.mjs`、`e2e-zip-harness.mjs`、`blind-run-harness.mjs`）按 `maxConcurrentHeavy = totalBudget <= 3 ? 1 : Math.min(heavySteps.length, Math.floor(totalBudget / 2))` 并发错峰（4–5 核 2 路并发完 1 补 1、`>= 6` 核至多 3 路并发，每路 `>= 2` 核且活跃总和 `<= totalBudget`）并经 `PF_WORKER_BUDGET` 透传；保留四档互斥结论、`--dry-run` 与 `--json` 契约，本地 `node scripts/dev/merge-gate.mjs` 12/12 步全绿且一次性本地基线验收实测总墙钟较 `~410s` 下降 `>= 55%`（仅作一次性本地验收观测，严禁写入 CI 或单测断言）。
- [x] C4: `.github/workflows/check.yml` 拆分为 `gates-core`、`gates-fixtures`、`gates-injections` 三个三平台 × Node `18`/`22` 并行矩阵 Job 及唯一汇总 Job `check`（`needs: [gates-core, gates-fixtures, gates-injections]`、`if: always()` 并逐一校验三路 `needs.<job>.result == 'success'`）；运行 `node scripts/dev/merge-gate.mjs --dry-run --json` 仍精确派生全部 `12` 步零遗漏且 `verdict === 'unverified'`；`scripts/dev/preflight-contracts.mjs` 升级为解析任意单/多 `needs` 并强制校验全上游 Job 覆盖与每路 `needs.<job>.result`，同步对齐 `I49` 锚点。
- [x] C5: 新增 `scripts/dev/fixtures-runtime-budget.mjs` (new) 并接入 `preflight-contracts.mjs`、`fixtures.mjs` 与 `merge-gate.mjs`：静态结构门禁确定性拦截 `costMs > 25000` 巨型串行用例、非装备专题夹具循环内裸调 `equip()` 与缺失/非法 `preflight` 注入 `phase`；`fixtures.mjs --profile --check-budget` 识别未声明慢用例（`>= 15000ms` 且 `cost === 0`，仅显式 `--enforce-budget` 时阻断，CI 默认不启）；`merge-gate.mjs` 输出分阶段与 Top-5 耗时诊断且零弱化 `bench.mjs` 阈值，严禁在默认门禁或 CI 中写死任何墙钟毫秒上限。
- [x] C6: 新增 `scripts/dev/fixtures-gate-runtime.mjs` (new) 与 `scripts/dev/injections-data-gate-runtime.mjs` (new)，对 C1–C5 提供纯确定性正反双向断言（目录子项集残余清理含同 tick 新增目录与嵌套残余、`verify-injections` 清除 `PF_SHARED_EQUIP_SEED`/`PF_SHARED_EQUIP_GIT_SEED` 防遮蔽、`cloneSeededEquippedRepo` 非 `main` 分支与补提交干净工作树、`merge-gate` 核预算公式在 `totalBudget=2/4/5/6/14` 下分配结果与 Stage 2 失败短路、多 Job `check.yml` 漏 `needs.<job>.result` 或漏上游 Job 被 `preflight` 阻断、防膨胀静态门禁正反拦截，零墙钟毫秒断言），并确保全部新增及既有故障注入 100% 变红可捕获。
- [x] C7: 变更严格限定于 `scripts/dev/**`、`.github/workflows/check.yml` 与本任务规划/架构文档，零修改 `kit/skills/**`、`.agents/skills/**` 与 `scripts/dev/preflight.mjs`；所有改动与新增 `.mjs` 满足 `<= 800` 行、`SCC = 0`、零第三方依赖、零 emoji、零压制注释、零新增履历体、零孤儿脚本与功能域命名规范，且 `node scripts/dev/merge-gate.mjs` 全部 12 步退出码 `0`。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；本切片仅改动开发期门禁执行脚本与 CI 作业拆分，不涉及用户包产物格式、任务账本 Schema 或对外发版制品。任一环节发现异常可直接 `git revert <commit>` 即刻恢复，并重跑 `node scripts/dev/merge-gate.mjs` 确认恢复。
- **高风险路径**：触及 `AGENTS.md` 高风险清单中的 `.github/workflows/check.yml`，须执行独立代码审查与故障注入实证。
- **故障注入预演**：复用仓内既有 `scripts/dev/verify-injections.mjs` 与 `scripts/dev/injections-data-*.mjs` 链路，新增 `scripts/dev/injections-data-gate-runtime.mjs` (new) 覆盖以下核心防线：
  1. 破坏 `verify-injections.mjs` 跳过残余目录清理或未清除 `PF_SHARED_EQUIP_GIT_SEED`（验证确定性清理与装备种子隔离单测立即变红）；
  2. 破坏 `merge-gate.mjs` 将 `bench.mjs` 混入并发池、漏将 `e2e-zip-harness.mjs` 归入重步骤、破坏 `maxConcurrentHeavy` 公式或取消 Stage 2 失败短路（验证 DAG 调度单测立即变红）；
  3. 删除 `.github/workflows/check.yml` 中 `check` Job 的 `if: always()`（`I49`）或删掉单路 `needs.gates-fixtures.result` 校验（验证 `preflight-contracts.mjs` 立即变红）；
  4. 破坏 `fixtures-runtime-budget.mjs` 放行 `costMs > 25000` 巨型用例或未声明 `phase` 的 `preflight` 注入（验证静态结构门禁立即变红）。

## 澄清与补充记录

- 已确认（Round 1 内审 Deletion Test 收口）：删除 `module.register + SharedArrayBuffer + verify-injections-worker.mjs` 与 `preflight.mjs` 改动，维持 `verify-injections.mjs` 100% 独立干净子进程隔离；槽位清理改用确定性 `Map<dirRel, Set<string>>` 基线子项集比对并显式清除 `PF_SHARED_EQUIP_SEED` / `PF_SHARED_EQUIP_GIT_SEED`；明确 `cloneSeededEquippedRepo` 非 `main` 分支 ref 改名与补提交干净工作树契约；锁定 `merge-gate.mjs` Stage 3 `maxConcurrentHeavy` 核预算公式与 Stage 2 失败短路；明确 C1–C3 墙钟指标仅为一次性本地基线观测，严禁写入 CI 或单测硬断言。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 Todo 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：完成 C1–C7 全部落地：
  1. `scripts/dev/verify-injections.mjs` 保持 100% 独立子进程隔离，将 `SANDBOX` 创建移入 `isMainModule` 消除导入泄漏，实现 `collectBaseDirChildren`/`pruneResidualByDirChildren` 确定性目录子项集清理、`buildInjectionChildEnv` 共享 Git/Bare 种子并显式删除 `PF_SHARED_EQUIP_SEED`/`PF_SHARED_EQUIP_GIT_SEED`、`shouldSkipDocsArchive`、`buildLptOrder` 及 `PF_WORKER_BUDGET` 约束；修正 `I49`/`I51`/`I75`/`I178` `phase: 'contracts'`。
  2. `scripts/dev/fixtures.mjs` 与 `scripts/dev/fixtures-helpers.mjs` 实现 4 份只读共享种子预热、`cloneSeededEquippedRepo`（纯 `cpSync`、非 `main` 分支 ref 改名防 unborn branch、按变更路径补提交干净工作树）、`--check-budget`/`--enforce-budget` 诊断与 `PF_WORKER_BUDGET` 接入；拆解 `fixtures-onboarding.mjs`（`C5/C6a/b/c` 16 条独立并行用例）、`fixtures-handoff-review.mjs` -> `scripts/dev/fixtures-write-probe-runtime.mjs`（静态扫描置首 + 5 组独立并行 fake-gh 用例）、`fixtures-review-empirical.mjs`（3 条独立并行用例，外部 PR 置首）及 `fixtures-escalation-stoploss.mjs`（改用 `cloneSeededEquippedRepo`），并为全部慢用例补齐 `costMs` 声明使 `--profile --check-budget` 零未声明慢用例。
  3. `scripts/dev/merge-gate.mjs` 实现 `classifyGateStep`/`planMergeGateSchedule`/`executeMergeGateSchedule` 三阶段 CPU 预算 DAG（Stage 1 快检池 4s 级 -> Stage 2 `bench.mjs` 独占且失败短路 -> Stage 3 重步骤核预算错峰并发与 `PF_WORKER_BUDGET` 透传），`scripts/dev/e2e-zip-harness.mjs` 接入 `PF_WORKER_BUDGET`。
  4. `.github/workflows/check.yml` 拆分为 `gates-core`/`gates-fixtures`/`gates-injections` 三并行矩阵 Job + `check` 汇总，`scripts/dev/preflight-contracts.mjs` 升级 `checkWorkflowAggregatorContract` 支持标量/行内/多行 `needs` 并强制校验全上游覆盖与逐路 `needs.<job>.result`，接入 `scripts/dev/fixtures-runtime-budget.mjs` 静态结构防膨胀门禁。
  5. 新增纯确定性零墙钟断言 `scripts/dev/fixtures-gate-runtime.mjs`（5/5）与故障注入 `scripts/dev/injections-data-gate-runtime.mjs`（`I_GR_1`–`I_GR_10`，10/10 捕获）。
- **与草案的差异**：吸收 Round 2 Critic 非阻塞提示将 `verify-injections.mjs` `SANDBOX` 初始化移入 `isMainModule` 并补齐导入零泄漏隔离探针断言；`fixtures-escalation-stoploss.mjs` `C13/C22` 进一步使用 `cloneSeededEquippedRepo` 省去 205 文件二次提交；为全仓 `>= 15000ms` 慢用例补齐 `costMs` 声明确保 `--profile --check-budget` 零告警；`merge-gate.mjs` 补充无 `stderrTail` 时回退打印 `stdoutTail`，`verify-injections.mjs` 汇总行列出失败 ID 提升排障可见性。
- **关联同步文件**：`docs/TDD.md`（同步「全链路自证与门禁矩阵」现状说明）、`scripts/dev/injections-data-core.mjs`（对齐 `I49` 多 Job `check.yml` 锚点）。
