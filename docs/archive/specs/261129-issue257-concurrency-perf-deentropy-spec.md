---
kind: spec
title: 跨会话并发锁终局与门禁、零增耗提速、宿主无关验证桥接与全仓减法降熵
status: implemented
tier: L3
created: 2026-11-29
updated: 2026-11-29
issue: 257
pr: 259
branch: feat/concurrency-perf-deentropy
owner: planner-s5-arch
plan_mode: interactive
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-s5-r2, round=2, sha=71ac5d588d50, summary=Round 2 独立盲审通过：已对照真实源码与 532 条注入数据逐项复核，Round 1 全部 5 项 Major（M1 全仓 14 文件账本写收口、M2 empirical-artifacts 单源判定与 review-empirical L428/L433-448/L522 自死锁闭合且不弱化 requiredGates 与 check-fault、M3 feature-map-graph 仅导叶子 static-gates-comment-hygiene 与 command-lex 保持 SCC 为 0 并迁 I439、M4 C3 Rule 1 写入目标归属判定零误杀与去幽灵符号、M5 ledger 新增 updateTaskLedgerSync 契约与 C6 includeGitChurn 为 false 零进程口径）及 m1-m4（163 条既有注入锚点、gitInit 与 gitInitBare 区分、cpSync 真拷贝、双层槽位还原、非 Git 锁目录兼容及全仓 800 行预算）均已彻底闭合无阻塞漏洞；仅留 3 条非阻塞实施提醒（10 异步文件合计 30 处加 4 同步文件共 34 处、实现 C2/C3 时对齐实际符号名 verificationEvidencePath/baselinePath/loopStatePath/governStatePath/withFileLock、迁 I439 时同步 alsoDropIn）。)"
related_prd: null
related_todo: ../todo/261129-issue257-concurrency-perf-deentropy-todo.md
high_risk_paths: [kit/, scripts/dev/preflight.mjs]
task_id: concurrency-perf-deentropy
scope_files: [kit/skills/lib/git-core.mjs, kit/skills/lib/git.mjs, kit/skills/lib/git-index-fast.mjs, kit/skills/lib/git-fast.mjs, kit/skills/lib/git-worktree-env.mjs, kit/skills/lib/worktree-dep-pool.mjs, kit/skills/lib/verify-state.mjs, kit/skills/lib/empirical-artifacts.mjs, kit/skills/lib/workflow-policy.mjs, kit/skills/lib/gate-receipt.mjs, kit/skills/lib/plan-sync.mjs, kit/skills/lib/visual-brief-store.mjs, kit/skills/lib/visual-brief.mjs, kit/skills/lib/static-analyzer.mjs, kit/skills/lib/local-issues.mjs, kit/skills/lib/task-backend-local.mjs, kit/skills/lib/ledger.mjs, kit/skills/lib/critique-store.mjs, kit/skills/lib/doc-approval.mjs, kit/skills/lib/signals.mjs, kit/skills/lib/profile.mjs, kit/skills/lib/pending-decisions.mjs, kit/skills/lib/doc-substantive.mjs, kit/skills/lib/feature-map.mjs, kit/skills/lib/feature-map-graph.mjs, kit/skills/lib/intake-triage.mjs, kit/skills/dev-flow/scripts/flow-lifecycle.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs, kit/skills/dev-flow/scripts/flow-merge.mjs, kit/skills/dev-flow/scripts/flow-merge-claim.mjs, kit/skills/dev-flow/scripts/flow-trial-merge.mjs, kit/skills/dev-flow/scripts/flow-batch.mjs, kit/skills/dev-flow/scripts/flow-inspect.mjs, kit/skills/dev-flow/scripts/flow-next.mjs, kit/skills/dev-flow/scripts/flow-sandbox.mjs, kit/skills/dev-flow/scripts/flow-sync.mjs, kit/skills/dev-flow/scripts/worktree-deps.mjs, kit/skills/dev-review/scripts/review-empirical-state.mjs, kit/skills/dev-review/scripts/review-empirical.mjs, kit/skills/dev-review/scripts/review-context.mjs, kit/skills/dev-review/scripts/review-ledger.mjs, kit/skills/dev-review/scripts/review-pr.mjs, kit/skills/dev-govern/scripts/govern-state.mjs, kit/skills/dev-govern/scripts/govern-tests.mjs, kit/skills/dev-iterate/scripts/iterate-cycle.mjs, kit/skills/dev-plan/scripts/doc-plan-ops.mjs, kit/skills/dev-edit/scripts/edit-gate.mjs, kit/skills/dev-verify-tools/scripts/verify-tools.mjs, scripts/backup.mjs, scripts/dev/preflight.mjs, scripts/dev/preflight-suite.mjs, scripts/dev/preflight-kernel-parity.mjs, scripts/dev/write-probe-audit.mjs, scripts/dev/verify-injections.mjs, scripts/dev/fixtures.mjs, scripts/dev/fixtures-helpers.mjs, scripts/dev/fixtures-onboarding.mjs, scripts/dev/fixtures-handoff-review.mjs, scripts/dev/fixtures-empirical-cycle.mjs, scripts/dev/merge-gate.mjs]
depends_on: []
---

# 跨会话并发锁终局与门禁、零增耗提速、宿主无关验证桥接与全仓减法降熵 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块并发原语、门禁增强、宿主无关验证契约与全仓减法重构；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / Issue / PR | `feat/concurrency-perf-deentropy` / #257 / #259 |
| 负责人 / 内审状态 | planner-s5-arch / `passed`（Round 1 5 项 Major 与 5 项 Minor 已全量修订，待 Round 2 复审） |
| 规划态 | `interactive`（本切片基于 `main @ 81238c3` 全量法医审计与 Round 1 Critique 盲审意见定案，待 Round 2 复审与维护者批准） |
| 关联 PRD / Todo | 无（单切片独立闭环） / `docs/archive/todo/261129-issue257-concurrency-perf-deentropy-todo.md` |

- **变更一句话**：在 `kit/skills/lib/git-core.mjs` 单源收口并发锁原语并补充 `ledger.mjs` 同步锁写 `updateTaskLedgerSync`，全仓闭合 11 处无锁共享写与 14 个文件全部 33 处账本 TOCTOU，沉淀 4 条写入目标感知的零误杀静态并发门禁与真实多进程压测夹具；在不增加 CPU/内存前提下通过预计算注入索引、`preflight --only-phase`、只读装配模板与 DIRC 20B SHA1 快读实现 2.5x-4x 提速；打通无 shell 命令时的宿主无关真实附件实证桥接（修清 `review-empirical.mjs` `executed` 自死锁）与 `PF_ARTIFACT=` 透传；通过 Deletion Test 净删约 150 行重复样板并为 799L/798L/793L 贴线危楼释放安全缓冲。

## 系统变更全景

```mermaid
flowchart LR
  Lock["L1并发原语"] --> State["共享写与账本锁"]
  Lock --> Gate["4条静态门禁"]
  Fast["零进程与缓存"] --> Speed["提速2.5x至4x"]
  Bridge["宿主附件桥接"] --> Verify["无命令实证"]
  Dedup["减法与危楼减压"] --> Clean["全仓800行内"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/git-core.mjs`、`kit/skills/lib/git.mjs`、`kit/skills/lib/ledger.mjs` | 改造 | 新增 `updateJsonLockedSync`/`updateJsonLocked`、`appendUniqueLinesLockedSync`、`ensureGitInfoExcludeLines`、`withMergeLock`、下沉 `resolveFlowStateRoot`，并在 `ledger.mjs` 新增导出 `updateTaskLedgerSync`，`SCC = 0` |
| `kit/skills/lib/` 与 `kit/skills/dev-*/scripts/` 共享写及账本写点（23 文件）+ `scripts/backup.mjs` | 改造 | 收口 11 处无锁共享写、仓外 `merge.lock` 互斥与全仓 14 文件 33 处账本锁外覆写 TOCTOU，修复 `--separate-git-dir` 锁目录分叉 |
| `scripts/dev/write-probe-audit.mjs`、`scripts/dev/preflight-suite.mjs`、`scripts/dev/preflight-kernel-parity.mjs` | 改造 | 沉淀目标路径归属感知的 `scanConcurrencyViolations` 4 条零误杀并发门禁与单源定义锁 |
| `scripts/dev/fixtures-concurrency-stress.mjs (new)`、`scripts/dev/injections-data-s5-concurrency.mjs (new)` | 新增 | 6+ 个真实独立 OS 子进程并发压测夹具与本切片防退化故障注入锚点 |
| `scripts/dev/verify-injections.mjs`、`scripts/dev/preflight.mjs`、`scripts/dev/fixtures.mjs`、`scripts/dev/fixtures-helpers.mjs`、`scripts/dev/fixtures-onboarding.mjs`、`scripts/dev/merge-gate.mjs` | 改造 | 预计算 `--fixture-files`、宽扇出 `domain`、`--only-phase`、槽位双层还原、`getSeedEquippedDir()`/`seedEquippedSkills()`、`runAbsAsync` 与 `gitInit`/`gitInitBare` 迁移、非 `bench` 隔离步并行 |
| `kit/skills/lib/git-index-fast.mjs`、`kit/skills/lib/git-fast.mjs`、`kit/skills/lib/static-analyzer.mjs` 等 7 文件 | 改造 | DIRC 20B blob SHA1 零进程直读与产品层 `git-fast.mjs` 零进程快路径 |
| `kit/skills/lib/empirical-artifacts.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-review/scripts/review-empirical.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools.mjs` | 改造 | 在 `empirical-artifacts.mjs` 落单源 `isHostArtifactSmokeVerified`，打通宿主无关无 shell 命令实证（含 `review-empirical` `artifactVerifiedNoCmd` 闭环）与 `PF_ARTIFACT=` 透传 |
| `kit/skills/lib/profile.mjs`、`review-context.mjs`、`feature-map.mjs`/`feature-map-graph.mjs`、`review-ledger.mjs`/`review-empirical-state.mjs`、`intake-triage.mjs`、`plan-sync.mjs`、`pending-decisions.mjs`、`doc-substantive.mjs` | 改造 | 删除 8 处 `commondir`/`.git` 拼接、1 处重复导入解析器、3 处 `{target}` 替换与 `TARGET_FILTER_RE` 对齐、手写围栏切换与 `writeAtomicBinary`，为 Top 3 危楼释放至少 60 行余量 |

## 一、背景与边界声明

- **要改什么**：收口全仓跨会话并发锁原语与 4 条零误杀静态并发门禁、实现开发脚本与产品层零增耗 2.5x-4x 提速、打通宿主无关附件实证桥接并通过 Deletion Test 减重危楼文件：
  1. **多 Session + 单 Session 内并行并发安全终局**：在 `kit/skills/lib/git-core.mjs` 聚合最小并发原语并在 `ledger.mjs` 补齐 `updateTaskLedgerSync`，闭合全仓 11 处无锁共享写竞态、4 处合并路径锁分叉、全仓 14 个文件 33 处账本锁外覆写 TOCTOU 与 2 处 `--separate-git-dir` 锁目录分叉，并沉入 4 条零误杀静态并发门禁与真实 OS 子进程压测夹具。
  2. **全脚本零增耗提速 2.5x-4x**：降低无效文件 I/O 与进程冷启而非堆砌并发线程——覆盖 `verify-injections.mjs`、`preflight.mjs`、`fixtures.mjs`、`fixtures-helpers.mjs`、`fixtures-onboarding.mjs`、`fixtures-handoff-review.mjs`、`fixtures-empirical-cycle.mjs`、`merge-gate.mjs` 及产品层 `git-index-fast.mjs`/`static-analyzer.mjs` 等 7 处零进程快读。
  3. **宿主无关验证能力桥接**：在 `empirical-artifacts.mjs` 收口单源判定，消除无 shell `smoke-verify` 命令时已具备真实非空 `--artifact` 与实质 `--e2e-evidence` 却被卡死的痛点（同步打通 `review-empirical.mjs` `executed` 回执与 `--include-diff` 放行），并让 `verify-tools run` 支持工具无关标准输出协议行 `PF_ARTIFACT=path` 透传产物路径。
  4. **Deletion Test 架构降熵与危楼减压**：删除 8 处手写 `commondir`/`.git` 路径拼接、1 处重复导入解析器、3 处 `{target}` 替换副本与 `TARGET_FILTER_RE` 重复正则、`backup.mjs:writeAtomicBinary` 及 3 处手写 Markdown 围栏切换，并为 `feature-map.mjs`（799L）、`review-ledger.mjs`（798L）、`intake-triage.mjs`（793L）释放至少 60 行安全缓冲。
- **不改什么**：不改变 `preflight.mjs` 默认全量行为、`TASK_BACKEND_METHODS` 契约、现有退出码档位、`requiredGates`/`check-fault` 防绕过底线与 `fixtures` 既有覆盖语义，亦不触碰 Slice 3 与 Slice 4 工作区：
  - 不改变 `preflight.mjs` 默认无参行为（仍全跑 contracts + suite + e2e 三阶段），不放宽任何现有门禁阈值或退出码档位；
  - 不改变 `TASK_BACKEND_METHODS` 契约、不新增任何第三方依赖、不引入任何宿主名称或特定浏览器/GUI 工具硬编码；
  - 不改变非 Git 仓 `.worktrees` 下 `.state` 的账本与锁落盘兼容路径，不改变 `fixtures` 既有断言覆盖范围；
  - 不触碰 Slice 3 与 Slice 4 隔离工作树，本阶段仅完成规划文档，待 Slice 3 与 Slice 4 串行合入 `main` 后再由实施者 rebase 最新 `main` 按功能契约落地。
- **本期不做**：不做单进程 ESM 热重载注入、不批量改写其余非核心低频围栏判断、不新增平行状态管理抽象层：
  - 不做 `verify-injections.mjs` 的跨注入单进程 ESM 模块热重载（Node ESM 静态模块缓存无法安全卸载，保留独立短生命周期子进程确保证伪真实性）；
  - 不将全仓其余 25+ 处低频非核心脚本中的简单围栏判断一次性全改，优先收口 3 处易受嵌套代码块影响的规划/审计模块（`plan-sync.mjs`、`pending-decisions.mjs`、`doc-substantive.mjs`）；
  - 不新增独立抽象目录或新产品库文件（全部收口进既有 L1-L3 单源模块）。
- **复用既有模块**：直接复用 `kit/skills/lib/exec.mjs`、`git-core.mjs`、`git-index-fast.mjs`、`git-fast.mjs`、`import-graph.mjs`、`markdown-scan.mjs`、`static-gates-comment-hygiene.mjs`、`command-lex.mjs`、`empirical-artifacts.mjs` 与 `scripts/dev/write-probe-audit.mjs`：
  - `kit/skills/lib/exec.mjs`：`withFileLock`、`withFileLockSync`（基于 `O_EXCL` 与过期/死进程回收）；
  - `kit/skills/lib/git-core.mjs`：`writeAtomic`（已支持 `Buffer`、自增计数器与 Win32 `EPERM`/`EBUSY` 退避重试）、`writeJsonAtomic`、`readJsonSafe`、`readTextSafe`、`canonicalPath`、`sha256Text`；
  - `kit/skills/lib/git-index-fast.mjs`：`resolveCommonGitDir`、`resolveGitDirFast`、`parseDircIndexBuffer`；
  - `kit/skills/lib/git-fast.mjs`：`readGitConfigFast`、`resolveRefShaFast`、`isAncestorLinearFast`、`readHeadFast`、`readGitBlobTextFast`；
  - `kit/skills/lib/import-graph.mjs`：`extractImportsForArch`、`resolveLocalImportTarget`；
  - `kit/skills/lib/markdown-scan.mjs`：`fencedSpans`、`scanLines`、`indexMarkdownSections`；
  - `kit/skills/lib/static-gates-comment-hygiene.mjs`（L17-23 叶子定义：`TEST_FILE_RE`、`isTestOrFixtureFile`）与零本地依赖的 `kit/skills/lib/command-lex.mjs`（供 `feature-map-graph.mjs` 单向导入，零成环）；
  - `kit/skills/lib/empirical-artifacts.mjs`：`validateE2eEvidenceText`、`stageTaskArtifact`；
  - `scripts/dev/write-probe-audit.mjs`：`stripCodeCommentsLines`、`maskJsLiterals`（复用其词法剥离底座承载并发静态扫描）。
- **架构基线关系**：严格遵循 `docs/TDD.md` 四层单向依赖（L1 `exec.mjs` -> L1 `git-core.mjs` -> L1 `git-index-fast.mjs` -> L1 `git-fast.mjs` -> L1 `git.mjs`；`feature-map-graph.mjs` 仅导入叶子 `git-core.mjs`、`static-gates-comment-hygiene.mjs` 与 `command-lex.mjs`，严禁导入 `static-gates.mjs`），严守 `AGENTS.md` `arch-rules`、`SCC = 0`、零第三方依赖、零 emoji 与产品脚本单文件不超过 800 行硬红线（依据：`docs/TDD.md`）。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

#### 1. L1 单源并发原语（`kit/skills/lib/git-core.mjs` + `kit/skills/lib/ledger.mjs`，`SCC = 0`）

- **`resolveFlowStateRoot(gitCommonDir, mainRoot = process.cwd())`**（`git-core.mjs` 新增，`git.mjs` 与 `verify-state.mjs` 重导出）：从 `kit/skills/lib/verify-state.mjs` 下沉至 `git-core.mjs`（`git-core.mjs` 已有 `canonicalPath`、`sha256Text`、`node:os`、`node:path`，零新增依赖、零环）。
- **`updateJsonLockedSync(filePath, mutator, { lockPath, defaultValue, maxBytes, timeoutMs, staleMs } = {})` 与 `updateJsonLocked(...)`**（`git-core.mjs` 新增，`git.mjs` 重导出）：
  - 默认 `lockPath = `${filePath}.lock``（调用方可显式传入仓外共享锁目录路径）；
  - 在 `withFileLockSync` / `withFileLock` 内执行 `readJsonSafe(filePath, maxBytes) ?? cloneDefault(defaultValue)` -> `mutator(cur)` -> 若返回 `undefined` 则只读短路不写盘并返回 `cur`，否则调用 `writeJsonAtomic(filePath, next)` 并返回 `next`。
- **`appendUniqueLinesLockedSync(filePath, lines, { lockPath, matchExisting, timeoutMs, staleMs } = {})`**（`git-core.mjs` 新增，`git.mjs` 重导出）：
  - 在 `withFileLockSync` 内确保父目录存在、读取现有文本、用 `matchExisting(existingLines, candidate)`（默认 `trim()` 精确去重）过滤待追加行、仅当存在新增行时经 `writeAtomic` 原子落盘，返回 `{ added, total }`。
- **`ensureGitInfoExcludeLines(commonGitDir, lines, { mainRoot, matchExisting } = {})`**（`git-core.mjs` 新增，`git.mjs` 重导出）：
  - 唯一 `.git/info/exclude` 写入入口，固定持锁 `join(resolveFlowStateRoot(commonGitDir, mainRoot), 'locks', 'info-exclude.lock')` 并调用 `appendUniqueLinesLockedSync`，由 `git-worktree-env.mjs`（`ensureWorktreesIgnored`）与 `worktree-dep-pool.mjs`（`ensureMountedDepsExcluded`）共同调用；同步登记至 `preflight-kernel-parity.mjs` `SINGLE_SOURCE_DEFS`。
- **`withMergeLock(gitCommonDir, mainRoot, fn, { alreadyHeld = false, timeoutMs = 60000, staleMs = 120000 } = {})`**（`git-core.mjs` 新增，`git.mjs` 重导出）：
  - 统一合并互斥锁路径固定为 `join(resolveFlowStateRoot(gitCommonDir, mainRoot), 'locks', 'merge.lock')`；
  - **防同进程嵌套自死锁协议**：外层（如 `flow-batch.mjs` 调用 `handleMerge`，或 `handleMerge` 调用 `backend.mergePr`/`runTrialMerge`）已持锁时显式透传 `mergeLockHeld: true` 给 `alreadyHeld`；任意独立并发进程或未持锁的并行调用严格抢占同一把仓外 `merge.lock`。`flow-batch.mjs` 移除旧 `merge-queue.lock` 统一对齐 `merge.lock`。
- **`updateTaskLedgerSync(mainRoot, taskId, updater, { createIfMissing = false, defaults = {} } = {})`**（`kit/skills/lib/ledger.mjs` 新增导出）：
  - 与异步 `updateTaskLedger` 契约完全对称的同步版本：经 `withFileLockSync(join(resolveLedgerLockDir(mainRoot), 'ledger-' + id + '.lock'), ...)` 读取最新账本 -> 应用 `updater(structuredClone(base))` 局部 patch -> 保留 `merged` 终态单调性护栏与 `createDefaultLedger` 归一化 -> 调用内部 `writeTaskLedgerUnlocked` 原子落盘并返回 `{ ledger, path }`；供 `ensureReviewToken`、`persistPlanCritiqueEntrySync`、`worktree-deps.mjs`、`review-pr.mjs` 等同步调用链使用。

#### 2. 11 处无锁共享写与全仓 14 文件 33 处账本 TOCTOU 闭合契约

所有涉及 Slice 3 / Slice 4 重叠文件（`flow-lifecycle.mjs`、`flow-lifecycle-helpers.mjs`、`flow-lifecycle-finalize.mjs`、`flow-merge.mjs`、`flow-merge-claim.mjs`、`flow-inspect.mjs`、`visual-brief-store.mjs`、`visual-brief.mjs`、`plan-sync.mjs`、`workflow-policy.mjs`、`doc-plan-ops.mjs`、`task-backend-local.mjs`）均按**函数名与职责边界**定位，不强绑旧行号：

| 类别 | 目标文件与函数边界 | 收口方式 |
| --- | --- | --- |
| 合并互斥 | `flow-merge.mjs` (`handleMerge`)、`flow-trial-merge.mjs` (`runTrialMerge`)、`task-backend-local.mjs` (`mergePr` / `tryLocalBareFastForwardMerge`)、`flow-batch.mjs` (`handleMergeQueue`) | 统一经 `withMergeLock` 持仓外 `merge.lock`，外层向下透传 `mergeLockHeld: true` 防嵌套死锁 |
| `info/exclude` | `git-worktree-env.mjs` (`ensureWorktreesIgnored`)、`worktree-dep-pool.mjs` (`ensureMountedDepsExcluded`) | 统一改调 `ensureGitInfoExcludeLines`（共持仓外 `info-exclude.lock`） |
| 验证缓存 | `verify-state.mjs` (`.scratch-meta.json`、`writeVerifyCacheEntry`、`reclaimVerifySlotCache`、`syncVerifyCacheOnMerge`) | 全部改走 `updateJsonLockedSync`，锁偏序固定为先 `merge.lock` 后 `verify-cache.lock` |
| 实证与回执 | `empirical-artifacts.mjs` + `workflow-policy.mjs` (`writeVerificationEvidence`)、`gate-receipt.mjs` (`mergeWriteAtPath`)、`review-empirical-state.mjs` (`writeReceipt` / `recordMechanicalPack`) | 全部改走 `updateJsonLockedSync`，保留现有 JSON 字段结构与幂等合并语义 |
| 规划同步与 Brief | `plan-sync.mjs`（仓外 `plan-sync-keys.json` fallback）、`visual-brief-store.mjs` + `visual-brief.mjs` (`upsertVisualBrief` / `renderVisualBrief` / `moveBriefFiles` / `pruneStaleBriefs`) | `plan-sync-keys.json` 走 `updateJsonLockedSync`；Brief 目录读写 `.json`/`.html` 与迁移/清理统一在仓外 `brief-{key}.lock` / `briefs.lock` 内原子完成 |
| 分析与治理缓存 | `static-analyzer.mjs` (`analysis-cache.json`)、`govern-state.mjs` (`govern-baseline.json` / `govern-loop.json` / `govern-state.json`)、`iterate-cycle.mjs` (`iterate-cycle.json`) | 全部改走 `updateJsonLockedSync`（`static-analyzer.mjs` 在锁内按键合并后按 `MAX_ANALYSIS_CACHE_BYTES` 裁剪，避免跨 worktree 互删键） |
| 备份与本地里程碑 | `scripts/backup.mjs` (`index.json` 读改写与过期快照 `unlinkSync`，删除 `writeAtomicBinary`)、`local-issues.mjs` (`assignLocalMilestone`) | `backup.mjs` 用 `withFileLockSync` 包裹 `index.json` RMW 与旧包删除并直调 `writeAtomic`；`assignLocalMilestone` 将读 `milestones.json` 移入 `withLocalIssuesLock` 锁内 |
| 异步账本整覆写 TOCTOU（10 文件 29 处） | `flow-lifecycle.mjs`（8 处）、`flow-merge.mjs`（1 处）、`flow-inspect.mjs`（4 处）、`flow-lifecycle-finalize.mjs`（1 处）、`flow-lifecycle-helpers.mjs`（3 处）、`flow-merge-claim.mjs`（3 处）、`flow-next.mjs`（1 处）、`flow-sandbox.mjs`（5 处）、`flow-sync.mjs`（2 处）、`review-ledger.mjs`（2 处，`() => updated` 整覆写） | 全部改写为 `updateTaskLedger(mainRoot, taskId, (cur) => ({ ...cur, <仅本步变更字段> }))`（或基于 `cur` 增量派生字段），严禁将锁外旧 `ledger`/`existing`/`updated` 整包盖回 `cur`，确保启用 `stale-ledger-spread` 全仓 0 红灯 |
| 同步账本裸写 TOCTOU（4 文件 4 处）与 `--separate-git-dir` | `ledger.mjs` (`ensureReviewToken` + `resolveLedgerLockDir`)、`critique-store.mjs` (`persistPlanCritiqueEntrySync`)、`worktree-deps.mjs`（挂载落账本）、`review-pr.mjs`（PR 上下文写回）、`doc-approval.mjs` (`resolveProvenanceLockDir`) | 4 处锁外读加 `writeTaskLedger` 全部迁为 `updateTaskLedgerSync` 锁内局部 patch；`resolveLedgerLockDir` 与 `resolveProvenanceLockDir` 对 Git 仓统一经 `resolveCommonGitDir(mainRoot)` 落至 `join(resolveFlowStateRoot(commonDir, mainRoot), 'locks')`（修复 `--separate-git-dir` 分叉），对非 Git 仓保留 `join(mainRoot, '.worktrees', '.state', 'locks')` 回退以 100% 兼容既有非 Git 行为与 8 处 `.state` 夹具 |

#### 3. 4 条目标感知、零误杀静态并发门禁（`scripts/dev/write-probe-audit.mjs` + `preflight-suite.mjs` + `preflight-kernel-parity.mjs`）

在 `scripts/dev/write-probe-audit.mjs`（当前 320L，增约 130L 至约 450L）新增 `scanConcurrencyViolations(rootDir)`，在 `scripts/dev/preflight-suite.mjs`（当前 790L）仅增 4 行接入（上限不超过 796L），先经 `stripCodeCommentsLines` + `maskJsLiterals` 剥离注释与字面量后执行 4 条确定性检查：

1. **`unlocked-shared-state-write`（写入目标路径归属精确判定，零误杀）**：
   - 扫描 `kit/skills/` 与非 `scripts/dev/` 的 `scripts/*.mjs` 中每一处 `writeJsonAtomic(target, ...)`、`writeAtomic(target, ...)`、`writeFileSync(target, ...)`、`appendFileSync(target, ...)`；
   - **目标归属判定（非粗糙文件级交集）**：仅当 `target` 表达式本身或其同函数内单跳 `const`/`let` 定义式命中共享可变状态路径构造特征（`project-forge-flow` 除单任务只写附件外、`project-forge-verify`、`project-forge-govern`、`project-forge-backups` 索引、`info/exclude`、`.worktrees` 下 `.state` 的账本/溯源索引，或调用 `resolveVerifyCachePath`/`resolveScratchMetaPath`/`resolveEvidencePath`/`resolveBrief*`/`resolveGovern*`/`resolveAnalysisCachePath`/`taskLedgerPath`/`resolveProvenanceStorePath` 等状态路径解析器）时，才要求该写入调用处于同函数或包围块内的锁原语作用域（`withFileLock`、`withFileLockSync`、`updateJsonLocked`、`updateJsonLockedSync`、`appendUniqueLinesLockedSync`、`ensureGitInfoExcludeLines`、`withMergeLock`、`updateTaskLedger`、`updateTaskLedgerSync`、`mutateLocalIssue`、`withLocalIssuesLock`）；
   - **对 `*Unlocked` 内部辅助函数的精准检查**：函数名以 `Unlocked` 结尾（如 `ledger.mjs` `writeTaskLedgerUnlocked`）不作为外层裸写误报，改为校验其同文件所有调用点均位于上述锁作用域内；
   - **零误杀验证基线**：明确排除单任务私有草稿/工作区文档/安装升级写入（实证覆盖 `verify-tools.mjs` scratch 草稿、`flow-cleanup.mjs` 文档、`flow-lifecycle-helpers.mjs` SPEC、`govern-audit.mjs` Todo、`scripts/lib/equip-upgrade.mjs`、`ledger.mjs` `writeTaskLedgerUnlocked`、`flow-inspect.mjs` 单次写标记，以及原语定义文件 `git-core.mjs`/`exec.mjs`/`fs-atomic.mjs`），全仓基线 0 误杀。
2. **`stale-ledger-spread`**：拦截 `updateTaskLedger` / `updateTaskLedgerSync` 回调中把锁外整包账本变量写回的两种反模式：① `(cur) => ({ ...(cur ?? ledger), ...ledger })`（含 `existing`/`task` 同类整展开）；② 无参/忽略 `cur` 直接返回锁外整对象 `() => updated` / `() => ({ ...ledger })`。
3. **`naked-pid-temp`**：禁止产品代码出现 `.tmp-${process.pid}` 且无计数器/时间戳后缀的裸 PID 临时文件拼接（仅豁免 `scripts/lib/fs-atomic.mjs` 历史兼容清理正则）。
4. **`dual-exclude-writer`**：在 `scripts/dev/preflight-kernel-parity.mjs` 的 `SINGLE_SOURCE_DEFS` 登记 `ensureGitInfoExcludeLines`（唯一真源 `kit/skills/lib/git-core.mjs`）、`resolveFlowStateRoot`（唯一真源 `kit/skills/lib/git-core.mjs`）与 `applyTargetPlaceholder`（唯一真源 `kit/skills/lib/profile.mjs`），并在 `scanConcurrencyViolations` 额外断言产品代码中仅 `kit/skills/lib/git-core.mjs` 允许对 `info/exclude` 执行写入。

#### 4. 全脚本零增耗提速（2.5x-4x，不增 CPU/内存）

- **`scripts/dev/fixtures.mjs` + `scripts/dev/verify-injections.mjs`**：
  - `fixtures.mjs` 新增 `--fixture-files a.mjs,b.mjs` 参数（跳过 `resolveOnlyCandidateFiles` 同步读取全部 95 个夹具文件）；
  - `verify-injections.mjs` 启动时在父进程一次性导入 `resolveOnlyCandidateFiles` 预计算 `expect -> files[]` 缓存，透传 `--fixture-files`；为 17 条宽扇出注入（`I3`、`I5`、`I24`、`I64`、`I26`、`I27`、`I39`、`I41`、`I46`、`I47`、`I48`、`I50`、`I65`、`I66`、`I67`、`I68`、`I78`）在对应 `injections-data-*.mjs` 标注可选 `domain` 字段直定单域（若指定 `domain` 未命中则自动回退预计算全候选集保底）；
  - `verify-injections.mjs` 槽位 `finally` 执行**双层清理**：既按 `modifiedRels` 从 `STAGING` 精确覆盖还原被改动文件，又对照启动时内存相对路径集合 `baseFileSet` 删除任意新增残留文件（单次耗时低于 2ms）。
- **`scripts/dev/preflight.mjs`**：
  - 新增 `--only-phase contracts|suite|e2e`（支持逗号分隔；缺省时三阶段 100% 全跑不变，非法相位返回退出码 2）；
  - `verify-injections.mjs` 对 `runner === 'preflight'` 且声明 `phase` 的注入透传 `--only-phase {phase}`（若未命中再自动回退全量 preflight 保底），使 32 条纯静态 preflight 注入跳过 4.6s E2E 冷启。
- **`scripts/dev/fixtures-helpers.mjs` + 重型夹具提速**：
  - `fixtures-helpers.mjs` 新增单进程只读模板 `getSeedEquippedDir()` 与 `seedEquippedSkills(targetDir, { excludeSkills = [] } = {})`：**严格使用 `cpSync` 真拷贝**（严禁 symlink/junction 防止跨用例污染与 Windows 权限问题），单进程仅执行一次真实 `equip(seedDir, { noBackup: true })`；带 `excludeSkills` 拷贝时明确不用于 `checkEquip` 完整性校验（`C9` 等校验 `equip` CLI 与 `equip --check` 的用例保持真实 `runNode('equip.mjs', ...)`）；
  - `fixtures-onboarding.mjs` `C5/C6a/b/c` 与 `runRoleMatrixForMode` 改用 `seedEquippedSkills` 与 `runAbsAsync` 进程内直调，单域耗时从超 45s 压至 10s 以内（目标低于 5s）；
  - 迁移 `fixtures-handoff-review.mjs`（14 处）与 `fixtures-empirical-cycle.mjs`（5 处）全部 19 处同步 `runAbs(...)` 至 `await runAbsAsync(...)`；
  - 迁移夹具内 7 处裸 `gitSync(..., ['init'])`：4 处普通仓（`fixtures-flow-explore-gate.mjs`、`fixtures-plan-wave.mjs`、`fixtures-r6c-gates.mjs`、`fixtures-s2-harness-multisession.mjs`）迁至 `gitInit()`，3 处 `--bare` 仓（`fixtures-escalation-stoploss.mjs`、`fixtures-heterogeneous-dual-loop.mjs`、`fixtures-platform.mjs`）迁至 `gitInitBare()`；为未标 `costMs` 的重型用例补齐成本估算。
- **`scripts/dev/merge-gate.mjs`**：
  - 将步骤分为三档：只读/隔离步（含 `e2e-zip-harness.mjs` 与写入唯一临时清单路径的 `git archive` 包检查）、重型并发套件（`fixtures.mjs`、`verify-injections.mjs`、`blind-run-harness.mjs`）与独占基准步（`bench.mjs`）；`e2e-zip-harness.mjs` 与包清单步在非 `bench.mjs` 窗口与只读步安全并行，严格保留输出顺序、退出码语义与 `bench.mjs` 独占防抖。
- **产品层 `kit/skills/` 零进程快路径**：
  - 扩展 `kit/skills/lib/git-index-fast.mjs` `parseDircIndexBuffer`（支持 `{ includeBlobShas: true }` 读取每条目 `off + 40` 至 `off + 60` 的 20 字节十六进制 SHA1），导出 `readGitIndexEntriesFast(repoRootOrGitDir, opts)` 并经 `git-fast.mjs` 重导出；`kit/skills/lib/static-analyzer.mjs` 在 `isCleanWorktreeFast(repoRoot)?.clean` 命中且 `readGitIndexEntriesFast` 返回非空 `Map` 时，于 `readGitIndexBlobShas` / `readGitIndexBlobShasSync` 快路径（及 `includeGitChurn: false` 全分析路径）实现 0 次 `git` 子进程调用并保持与 CLI 回退字节等价（默认 `includeGitChurn: true` 仍按需跑 `git log`/`git for-each-ref`；非干净态/sha256/reftable/v4 自动回退原双 `git` 命令）；
  - `task-backend-local.mjs`（`tryLocalBareFastForwardMerge`）、`doc-plan-ops.mjs`（已有 `curHead.oid` 跳过 `rev-list --count -n 1 HEAD` 并用 `resolveRefShaFast` 替代 `show-ref`）、`edit-gate.mjs`、`review-context.mjs`、`verify-state.mjs`、`doc-approval.mjs`（`readGitHeadFrontmatterSync` 优先走 `readGitBlobTextFast`）均优先走 `git-fast.mjs` 零进程快读并保留原有 CLI 回退。

#### 5. 宿主无关验证能力桥接（零工具名硬编码，单源落 `empirical-artifacts.mjs`）

- **单源桥接判定（`kit/skills/lib/empirical-artifacts.mjs`，当前 531L -> 不超过 555L，避免挤压 781L `flow-lifecycle-helpers.mjs`）**：
  - 新增导出 `isHostArtifactSmokeVerified({ artifactRecords = [], e2eEvidence = '' } = {})`：仅当 `artifactRecords.length > 0`（均已过 `stageTaskArtifact` 真实非空常规文件校验）且 `validateE2eEvidenceText(e2eEvidence).ok === true` 时返回 `true`。
- **`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`（`handleVerify`，行数控制在 786L 内）**：
  - 在 `!cmd && !reusedSmokeGate` 分支中，若 `mode === 'smoke'` 且未显式配置 `smoke-verify: none`，先对 `--artifact` 执行既有 `stageTaskArtifact` 校验，再调用 `isHostArtifactSmokeVerified`：通过则走宿主附件实证路径（不执行空 shell 命令，记 `cmdStr = 'host-artifact-verified'`、`smokeVerifiedOnHead = true`，正常绑定 `HEAD`、写 `evidence.json`、走 `govern` 钩子与局部 patch 账本）；空文件、缺附件或空洞观察仍原样阻断；
  - **与 `workflow-policy.mjs` `requiredGates` 协同边界**：本桥接仅满足 `smoke` 门禁层级；若仓库在 `AGENTS.md` Dev Profile 显式配置了 `full-test`/`merge-gate`，中高风险任务仍须照常通过 `full`/`gate`（绝不弱化 `requiredGates`）；若纯前端/GUI 仓未配置 shell `full-test`/`merge-gate`，`requiredGates` 为空，此时 `smoke` 宿主附件实证即可完整闭环。
- **`kit/skills/dev-review/scripts/review-empirical.mjs`（修清 L428/L433-448/L522 自死锁）**：
  - 计算 `const artifactVerifiedNoCmd = commandsToRun.length === 0 && !requirements.isEmptyDiff && !requirements.isLowRiskPureDoc && !requirements.isPureDocsNoneRepo && isHostArtifactSmokeVerified({ artifactRecords: artifactVisual.records, e2eEvidence: e2eEvidenceInput })`；
  - L412 `BLOCKED_EMPIRICAL_CMD_REQUIRED` 仅在 `!artifactVerifiedNoCmd` 时阻断；
  - L428 `smokeExecuted = artifactVerifiedNoCmd || (commandsToRun.length > 0 && (...))`；
  - L433-448 拆分 `if (artifactVerifiedNoCmd)` 分支：置 `statusLabel = 'artifact-verified'`、`lowRiskNoRuntimeChecks = false`（不进入后续 `lowRiskNoRuntimeChecks = true` 覆写分支）；
  - L484 `buildE2eObservation` 的 `cmd` 记为 `commandsToRun.join(' && ') || (artifactVerifiedNoCmd ? 'host-artifact-verified' : null)`；
  - L522 写回执严格置 `executed: commandsToRun.length > 0 || lowRiskNoRuntimeChecks || artifactVerifiedNoCmd`，确保后续 `evaluateIncludeDiffGate` 核验 `executed && smokeExecuted` 顺畅放行而不卡死在 `missingSteps: ['e2e-observation']`；
  - **与 `check-fault`（L634）协同边界**：`check-fault` 专用于高风险/单向门/Case 4 代码级故障注入，仍严格要求可执行验证命令（`--cmd` 或 Dev Profile 测试命令），宿主附件桥接绝不绕过故障注入门禁。
- **`kit/skills/dev-verify-tools/scripts/verify-tools.mjs`**：
  - `verify-tools run` 解析子进程 `stdout` 中的工具无关标准协议行 `PF_ARTIFACT=path`（逐行匹配 `/^\s*PF_ARTIFACT=(.+?)\s*$/`，支持相对 `workRoot` 或绝对路径，仅收录存在且为非空常规文件的规范化 POSIX 路径，自动去重），在 `results[].artifacts` 返回数组并在摘要行提示产物数量；无协议行时返回 `[]`。

#### 6. Deletion Test 全仓架构降熵与 Top 3 危楼减压

- **删除 8 处手写 `commondir`/`.git` 路径拼接**：`scripts/backup.mjs`（`findGitCommonDir` 复用 `resolveCommonGitDir` 向上探测）、`kit/skills/lib/local-issues.mjs`、`kit/skills/lib/gate-receipt.mjs`、`kit/skills/lib/doc-approval.mjs`、`kit/skills/dev-iterate/scripts/iterate-cycle.mjs`、`kit/skills/lib/signals.mjs`（手写 `.git` 文件与路径拼接）、`kit/skills/lib/ledger.mjs`、`kit/skills/dev-govern/scripts/govern-tests.mjs` 统一改调 `resolveCommonGitDir` + `resolveFlowStateRoot`。
- **删除 `review-context.mjs` 重复导入解析器**：删除 `IMPORT_SPEC_RE`、`PY_FROM_RE`、`resolveRelativeImport`、`extractImportsForFile`，统一复用 `kit/skills/lib/import-graph.mjs` 的 `extractImportsForArch` + `resolveLocalImportTarget`（顺带修复注释内 `import` 误判）。
- **收口 `{target}` 单源**：在 `kit/skills/lib/profile.mjs`（677L）新增 `applyTargetPlaceholder(cmd, target, { stripIfMissing = false } = {})` 与常量 `TARGET_PLACEHOLDER_RE` 并登记至 `SINGLE_SOURCE_DEFS`，删去 `flow-lifecycle.mjs`、`flow-trial-merge.mjs`、`review-empirical-state.mjs` 3 处重复替换逻辑，并将 `govern-tests.mjs` 的 `TARGET_FILTER_RE` 检测复用同一单源常量。
- **删除 `scripts/backup.mjs:writeAtomicBinary`**：改用 `writeAtomic`（已支持 `Buffer`、计数器与 Win32 退避）。
- **迁移 3 处手写 Markdown 围栏切换**：`plan-sync.mjs`、`pending-decisions.mjs`、`doc-substantive.mjs` 统一复用 `kit/skills/lib/markdown-scan.mjs` 的 `fencedSpans` / `scanLines`，根治嵌套 4 反引号代码块错翻状态。
- **Top 3 800 行贴线危楼减压（均释放至少 60 行余量且严格 `SCC = 0`）**：
  - `kit/skills/lib/feature-map.mjs`（当前 799L -> 不超过 735L）：将纯路径/测试匹配辅助函数（`ecosystemOfPath`、`testBaseStemOf`、`isNonFeatureArtifactPath`、`matchTestsForSourceFile`、`isRunnableVerifyCommand`、`isCommandScopedToFeature`，约 100L）下沉至 `kit/skills/lib/feature-map-graph.mjs`（当前 620L -> 不超过 730L）。**无环约束**：`feature-map-graph.mjs` 严禁导入 `static-gates.mjs`（因 `static-gates.mjs` 已导入 `feature-map-graph.mjs`），显式仅从叶子模块 `kit/skills/lib/static-gates-comment-hygiene.mjs` 导入 `TEST_FILE_RE`/`isTestOrFixtureFile`、从零本地依赖的 `kit/skills/lib/command-lex.mjs` 导入命令分词辅助，同步更新 `feature-map-graph.mjs` 头部注释，并将故障注入锚点 `I439` 同步迁移至 `feature-map-graph.mjs` 并经 `verify-injections.mjs --only I439` 复验变红；
  - `kit/skills/dev-review/scripts/review-ledger.mjs`（当前 798L -> 不超过 735L）：将纯实证回执匹配与格式化辅助（`matchesItemIdSet`、`isMatchingHeadEmpiricalReceipt`、`formatEmpiricalReceiptEvidence`、`resolveRecordNextSteps` 等约 75L）下沉至已被 `review-ledger.mjs` 单向导入的 `kit/skills/dev-review/scripts/review-empirical-state.mjs`（当前 669L -> 不超过 755L，且不触碰 Slice 4 的 `review-sync.mjs`）；
  - `kit/skills/lib/intake-triage.mjs`（当前 793L -> 不超过 730L）：删除手写 `resolveIntakeDir`（改用 `resolveFlowStateRoot`）与手写 `extractMarkdownSectionWithHeading`/`collectSectionBullets`（复用 `markdown-scan.mjs`），并收敛冗余段落构造样板。

### 数据与状态变更

- **锁文件收敛**：仓外旧 `merge-queue.lock` 统一更名为仓外 `merge.lock`（锁文件属短暂运行时互斥标记，进程退出自动释放，无需数据迁移）；非 Git 仓账本与溯源锁目录保持 `.worktrees` 下 `.state` 内 `locks` 路径不变，100% 兼容既有非 Git 夹具；
- **状态文件格式零破坏**：`evidence.json`、`gate-receipt.json`、`cache.json`、`analysis-cache.json`、`plan-sync-keys.json`、`govern-*.json`、`iterate-cycle.json`、`index.json`、`brief.json` 均保持既有 JSON Schema 与路径完全向后兼容，仅将写入路径收口进文件锁；
- **`verify-tools run` 扩展字段**：`results[]` 每项新增可选兼容数组字段 `artifacts: string[]`（默认 `[]`）；
- **实证通道标识**：宿主附件无 shell 命令实证在既有 `evidence.json` 与 `review-empirical` 回执中仅写入 `'host-artifact-verified'` / `'artifact-verified'`，并置 `executed: true`、`smokeExecuted: true`，不增删顶层 Schema 必填键。

### 异常、回退与安全边界

- **防锁顺序死锁**：全仓明确两级锁偏序——顶层合并锁（仓外 `merge.lock`）永远在细粒度数据锁（`ledger`、`verify-cache`、`local-issues`、`evidence`、`brief`）之前获取；任何底层状态读写原语禁止反向请求 `merge.lock`；同进程内嵌套调用 `withMergeLock` 通过 `alreadyHeld` 显式放行，跨进程与同进程并发调用严格串行。
- **Windows / macOS / Linux 跨平台锁与原子改名**：统一复用 `exec.mjs` 的 `O_EXCL` (`wx`) 锁（含死进程 PID 回收与超时 `LOCK_TIMEOUT`）与 `git-core.mjs` 的 `writeAtomic`（含自增计数器与 Win32 `EPERM`/`EBUSY`/`EACCES` 退避重试）。
- **零进程快读回退安全**：`readGitIndexEntriesFast` 对非 DIRC v2/v3、unmerged stage、sha256、reftable、split-index/扩展异常或 I/O 错误一律返回 `null` 自动无缝回退 `git` CLI，绝不返回残缺 SHA 映射。
- **宿主附件实证防作弊底线**：绝不允许空文件、不存在路径、目录或空洞观察词通过无命令实证通道；所有附件必须经 `stageTaskArtifact` 验真并暂存至仓外 `artifacts/{taskId}/`，且 `--e2e-evidence` 必须通过 `validateE2eEvidenceText`；不弱化 `requiredGates` 与 `check-fault`。
- **并行切片合并防冲突策略**：涉及 Slice 3/4 重叠文件（`flow-lifecycle.mjs`、`flow-lifecycle-helpers.mjs`、`flow-lifecycle-finalize.mjs`、`flow-merge.mjs`、`flow-merge-claim.mjs`、`flow-inspect.mjs`、`visual-brief-store.mjs`、`visual-brief.mjs`、`plan-sync.mjs`、`workflow-policy.mjs`、`doc-plan-ops.mjs`、`task-backend-local.mjs`）时，实施者须在 Slice 3 & Slice 4 合入 `main` 后 `git rebase main`，按本 SPEC 函数级契约落盘，并在每次修改贴线文件后核对 `countTextLines` 不超过 800 行。

### 实现顺序

1. **基线对齐**：确认 Slice 3 与 Slice 4 合入 `main` 后，在本分支执行 `git rebase main`，核对全量 61 个受触及文件最新行数与 163 条既有注入锚点。
2. **L1 并发原语与单源下沉（C1 + C8 前置）**：改造 `git-core.mjs`、`git.mjs`、`ledger.mjs`（`updateTaskLedgerSync`）、`profile.mjs`（`applyTargetPlaceholder`），跑 `preflight-kernel-parity.mjs` 确认 `SCC = 0`。
3. **11 处共享写 + 14 文件 33 处账本 TOCTOU + 8 处 `commondir` 收口与危楼减压（C2 + C8）**：逐域迁入锁原语与单源解析，完成 `review-context.mjs`、`markdown-scan.mjs` 迁移与 Top 3 危楼减压（同步迁 `I439` 至 `feature-map-graph.mjs`）。
4. **静态并发门禁与真实多进程压测（C3）**：在 `write-probe-audit.mjs` + `preflight-suite.mjs` + `preflight-kernel-parity.mjs` 落地 4 条目标感知并发门禁，并在 `fixtures-concurrency-stress.mjs` 落地 6+ 个 OS 子进程并发压测用例。
5. **宿主无关验证桥接（C7）**：在 `empirical-artifacts.mjs` 落地 `isHostArtifactSmokeVerified`，改造 `flow-lifecycle.mjs`、`review-empirical.mjs`（含 `artifactVerifiedNoCmd` 与 `executed` 修复）及 `verify-tools.mjs` 并补正反双向夹具。
6. **产品层零进程快路径与开发脚本零增耗提速（C4 + C5 + C6）**：落地 `git-index-fast.mjs` DIRC SHA1、7 处 `git-fast` 快读、`preflight --only-phase`、`fixtures --fixture-files`、`verify-injections` 预计算与双层清理、`getSeedEquippedDir()`/`seedEquippedSkills()`、`fixtures-onboarding`/`runAbsAsync`/`gitInit`+`gitInitBare` 迁移、`merge-gate` 隔离步并行。
7. **新增注入、套件同步与全量验收（C9）**：补齐 `injections-data-s5-concurrency.mjs`，跑 `equip.mjs .`、更新 `docs/TDD.md` 与 `docs/feature-map.json`，跑通全套门禁与 `verify-injections.mjs --jobs 4`。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 在 `git-core.mjs` 收口基础原语 + `ledger.mjs` 补 `updateTaskLedgerSync` + `mergeLockHeld` 显式防重入（已选） | 复用 `exec.mjs` 既有 `withFileLock*` 与 `writeJsonAtomic`，零新增抽象层、零隐式上下文魔法 | 决定性理由：`SCC = 0`、同步/异步路径对称、跨进程与同进程并发均确定性互斥且净行数为负 | 若未来出现超过 4 层深且无法透传选项的合并锁回调链，可考虑引入 `node:async_hooks` 的 `AsyncLocalStorage` |
| 新建独立并发状态管理模块（备选） | 单独封装锁注册表、状态仓储类与读写代理 | 否决理由：违反 Deletion Test，凭空叠一层平行抽象并增加模块间导入边与维护成本 | 仅当并发原语本身膨胀超过 350 行导致 `git-core.mjs` 逼近 800 行上限时拆出 |
| `feature-map-graph.mjs` 直接导入 `static-gates.mjs`（备选） | 直接复用 `static-gates.mjs` 转发出的 `isTestOrFixtureFile` | 否决理由：`static-gates.mjs` 已静态导入 `feature-map-graph.mjs`，直接导入将构成 2 节点环破坏 `SCC = 0`；改为导入叶子 `static-gates-comment-hygiene.mjs` 零成环 | 永不改回循环导入 |
| `verify-injections.mjs` 单进程内热重载被测 ESM 模块（备选） | 用带 query 参数的动态 `import()` 消除 500 次 Node 子进程冷启 | 否决理由：Node ESM 静态二级导入树缓存无法安全卸载且内存随注入数线性泄露，存在假绿/假红风险；预计算 `--fixture-files` + `domain` + `--only-phase` 即可无风险提速 2.5x-4x | 若未来 Node 原生提供可隔离销毁的模块装载域且实测零泄露 |
| 新增独立 CLI 参数 `--host-artifact-only` 绕过无命令校验（备选） | 给 `flow verify` 与 `review-pack` 增加新布尔开关放行无 shell 命令 | 否决理由：违背零新参数原则且易被误用作免检开关；直接经 `isHostArtifactSmokeVerified` 核验真实非空 `--artifact` + 实质 `--e2e-evidence` 更安全 | 永不改回裸布尔开关 |

## 四、改动清单与影响面

### 核心文件基线行数与目标预算（核自 `main @ 81238c3`）

| 文件 / 目录 | 当前行数 | 目标上限 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- | --- | --- |
| `kit/skills/lib/git-core.mjs` + `kit/skills/lib/git.mjs` | 449L / 437L | 560L / 455L | 修改 | 新增 `updateJsonLocked*`、`appendUniqueLinesLockedSync`、`ensureGitInfoExcludeLines`、`withMergeLock`、`resolveFlowStateRoot` 并重导出 | 全仓 L2-L4 状态写与锁调用方 |
| `kit/skills/lib/git-index-fast.mjs` + `kit/skills/lib/git-fast.mjs` | 165L / 584L | 185L / 595L | 修改 | `parseDircIndexBuffer` 读 20B blob SHA1，导出 `readGitIndexEntriesFast` 并重导出 | `static-analyzer.mjs` 等零进程快读 |
| `kit/skills/lib/git-worktree-env.mjs` + `kit/skills/lib/worktree-dep-pool.mjs` | 229L / 785L | 225L / 775L | 修改 | 统一改调 `ensureGitInfoExcludeLines`（`worktree-dep-pool` 减重约 10L） | worktree 忽略与依赖挂载 |
| `kit/skills/lib/verify-state.mjs` + `kit/skills/lib/gate-receipt.mjs` | 631L / 372L | 645L / 380L | 修改 | 缓存/`.scratch-meta.json`/`mergeWriteAtPath` 迁 `updateJsonLockedSync`，删 `commondir` 副本，补 `git-fast` | `verify-tools`、`flow`、`review-pack` |
| `kit/skills/lib/empirical-artifacts.mjs` + `kit/skills/lib/workflow-policy.mjs` | 531L / 783L | 555L / 787L | 修改 | `evidence.json` 迁 `updateJsonLockedSync`；`empirical-artifacts.mjs` 新增单源 `isHostArtifactSmokeVerified`（`workflow-policy` 与 Slice 4 重叠，严格不超过 787L） | `flow verify`、`review-pack` |
| `kit/skills/lib/plan-sync.mjs` + `kit/skills/lib/visual-brief-store.mjs` + `kit/skills/lib/visual-brief.mjs` | 690L / 383L / 663L | 685L / 410L / 680L | 修改 | `plan-sync-keys.json` 与 Brief 读写迁移清理加锁、`plan-sync` 围栏迁 `markdown-scan.mjs`（Slice 3/4 重叠） | `doc-plan` 远端同步与视觉简报 |
| `kit/skills/lib/static-analyzer.mjs` + `kit/skills/lib/local-issues.mjs` + `kit/skills/lib/task-backend-local.mjs` | 554L / 741L / 716L | 575L / 730L / 730L | 修改 | `analysis-cache.json` 加锁合并 + DIRC 快读；`local-issues` 删 `commondir` 与锁内读里程碑；`task-backend-local` 加 `withMergeLock` 与 `git-fast`（Slice 4 重叠） | `repo-map`、纯本地 Issue/合并 |
| `kit/skills/lib/ledger.mjs` + `kit/skills/lib/critique-store.mjs` + `kit/skills/lib/doc-approval.mjs` + `kit/skills/lib/signals.mjs` | 764L / 187L / 354L / 312L | 768L / 195L / 345L / 300L | 修改 | `ledger.mjs` 新增 `updateTaskLedgerSync` 与锁内 `ensureReviewToken`、修复 `--separate-git-dir` 锁目录（非 Git 保持 `.state` 兼容）；`critique-store` 改锁内写；`doc-approval` 删手写 `commondir` 并走 `readGitBlobTextFast`；`signals` 删 `.git` 手写拼接 | 全账本、审批溯源与信号记录 |
| `kit/skills/lib/profile.mjs` + `kit/skills/lib/pending-decisions.mjs` + `kit/skills/lib/doc-substantive.mjs` | 677L / 255L / 710L | 695L / 245L / 695L | 修改 | `profile.mjs` 新增单源 `applyTargetPlaceholder` + `TARGET_PLACEHOLDER_RE`；后两者围栏切换迁 `markdown-scan.mjs` | 命令解析与规划文档审计 |
| `kit/skills/lib/feature-map.mjs` + `kit/skills/lib/feature-map-graph.mjs` + `kit/skills/lib/intake-triage.mjs` | 799L / 620L / 793L | 735L / 730L / 730L | 修改 | `feature-map` 纯匹配辅助下沉 `feature-map-graph`（仅导叶子 `static-gates-comment-hygiene.mjs` 与 `command-lex.mjs`，迁 `I439`）；`intake-triage` 复用 `markdown-scan.mjs` + `resolveFlowStateRoot` 减压 | 危楼减压、`verify-tools`、`flow intake` |
| `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` + `flow-lifecycle-helpers.mjs` + `flow-lifecycle-finalize.mjs` | 783L / 781L / 290L | 786L / 785L / 295L | 修改 | `flow-lifecycle` 删 `{target}` 副本、调 `isHostArtifactSmokeVerified` 宿主附件桥接；三文件共 12 处 `updateTaskLedger` 改为局部 patch（Slice 3/4 重叠，严控行数） | `flow verify`/`submit`/`finalize` |
| `kit/skills/dev-flow/scripts/flow-merge.mjs` + `flow-merge-claim.mjs` + `flow-trial-merge.mjs` + `flow-batch.mjs` + `worktree-deps.mjs` | 732L / 571L / 292L / 579L / 527L | 750L / 578L / 305L / 585L / 535L | 修改 | 统一 `withMergeLock`、删 `flow-trial-merge` `{target}` 副本、`flow-merge`/`flow-merge-claim`/`worktree-deps` 消账本 TOCTOU（Slice 3/4 重叠） | 合并、认领、试合、队列与依赖 |
| `kit/skills/dev-flow/scripts/flow-inspect.mjs` + `flow-next.mjs` + `flow-sandbox.mjs` + `flow-sync.mjs` | 772L / 492L / 679L / 222L | 780L / 498L / 688L / 228L | 修改 | 全部 12 处 `updateTaskLedger` 锁外整覆写改为锁内局部 patch（`flow-inspect` 与 Slice 3 重叠） | 状态巡检、路由、沙箱与同步 |
| `kit/skills/dev-review/scripts/review-empirical-state.mjs` + `review-empirical.mjs` + `review-ledger.mjs` + `review-context.mjs` + `review-pr.mjs` | 669L / 770L / 798L / 444L / 306L | 755L / 782L / 735L / 405L / 312L | 修改 | 回执加锁、`review-empirical` 宿主附件 `artifactVerifiedNoCmd` 闭环与 L522 修复、`review-ledger` 下沉辅助减压并改 2 处 `() => updated` 局部 patch、`review-context` 删重复导入解析器并走 `git-fast`、`review-pr` 改 `updateTaskLedgerSync` | `review-pack` 全流程 |
| `kit/skills/dev-govern/scripts/govern-state.mjs` + `kit/skills/dev-govern/scripts/govern-tests.mjs` + `kit/skills/dev-iterate/scripts/iterate-cycle.mjs` | 721L / 411L / 413L | 730L / 395L / 410L | 修改 | `govern-*`/`iterate-cycle.json` 加锁、删 `commondir` 副本、对齐 `TARGET_PLACEHOLDER_RE` | `dev-govern`、`dev-iterate` |
| `kit/skills/dev-plan/scripts/doc-plan-ops.mjs` + `kit/skills/dev-edit/scripts/edit-gate.mjs` + `kit/skills/dev-verify-tools/scripts/verify-tools.mjs` | 615L / 747L / 734L | 620L / 755L / 750L | 修改 | `doc-plan-ops`/`edit-gate` 零进程快读（`doc-plan-ops` 与 Slice 4 重叠）；`verify-tools run` 解析 `PF_ARTIFACT=` 透传 `results[].artifacts[]` | `doc-plan`、`edit-gate`、`verify-tools` |
| `scripts/backup.mjs` | 619L | 595L | 修改 | 删 `writeAtomicBinary` 与手写 `findGitCommonDir` 重复主体，`index.json` 与旧包清理加锁 | `backup`/`equip`/`compose-agents` |
| `scripts/dev/preflight.mjs` + `preflight-suite.mjs` + `preflight-kernel-parity.mjs` + `write-probe-audit.mjs` | 238L / 790L / 242L / 320L | 265L / 796L / 258L / 460L | 修改 | `--only-phase`、4 条目标感知并发门禁 `scanConcurrencyViolations` 与 3 项单源登记 | 全仓静态门禁 |
| `scripts/dev/verify-injections.mjs` + `fixtures.mjs` + `fixtures-helpers.mjs` + `fixtures-onboarding.mjs` + `fixtures-handoff-review.mjs` + `fixtures-empirical-cycle.mjs` + 7 处裸 init 夹具 + `merge-gate.mjs` + `injections-data-*.mjs` | 280L / 656L / 426L / 800L / 795L / 649L / 252L | 各稳守预算内（`fixtures-onboarding` 降至 760L 内） | 修改 | `--fixture-files` 预计算、17 条宽扇出 `domain`、`preflight` `phase`、槽位双层清理、`getSeedEquippedDir()`/`seedEquippedSkills()`、19 处 `runAbsAsync`、4 处 `gitInit()` + 3 处 `gitInitBare()`、`costMs`、`merge-gate` 隔离步并行 | 全部开发验证脚本与 CI |
| `scripts/dev/fixtures-concurrency-stress.mjs (new)` + `scripts/dev/injections-data-s5-concurrency.mjs (new)` | 0L | 440L / 190L | 新增 | 6+ 个真实 OS 子进程并发压测夹具与本切片新判据故障注入 | `fixtures.mjs`、`verify-injections.mjs` |

- **对外可见的变化**：
  1. `flow verify --mode smoke` 与 `review-pack check-empirical` 在无 shell 测试命令时，凭真实非空 `--artifact` 与实质 `--e2e-evidence` 可合法通过（含 `review-pack --include-diff` 顺畅放行，不再要求构造假 `--cmd`）；
  2. `verify-tools run` 输出 JSON `results[]` 新增兼容字段 `artifacts: string[]`（来自 stdout `PF_ARTIFACT=path`）；
  3. 仓内自用脚本 `scripts/dev/preflight.mjs` 新增 `--only-phase contracts|suite|e2e`（默认全跑不变），`scripts/dev/fixtures.mjs` 新增 `--fixture-files`。
- **需要同步改的地方**：
  - `node scripts/equip.mjs .` 同步 `.agents/skills/` 与 `.pf-manifest.json`；
  - `docs/TDD.md`（同步 L1 并发原语、`updateTaskLedgerSync`、统一仓外 `merge.lock`、4 条静态并发门禁、宿主附件桥接与 `PF_ARTIFACT=`）；
  - `docs/feature-map.json`（同步新增压测夹具与特征映射）。

## 五、冻结的验收标准

> 动手改代码前冻结；实现期间不顺手删减或放宽标准。每条必须能由一条命令或断言实证。

- [x] C1: `kit/skills/lib/git-core.mjs` 导出并由 `git.mjs` 重导出 `updateJsonLockedSync`、`updateJsonLocked`、`appendUniqueLinesLockedSync`、`ensureGitInfoExcludeLines`、`withMergeLock` 与 `resolveFlowStateRoot`（`verify-state.mjs` 保留重导出）；`kit/skills/lib/ledger.mjs` 新增导出 `updateTaskLedgerSync`（锁内同步局部 patch 并保留 `merged` 终态单调性）；`flow-merge.mjs`、`flow-trial-merge.mjs`、`task-backend-local.mjs`、`flow-batch.mjs` 统一经 `withMergeLock` 持仓外 `merge.lock`（取代旧 `merge-queue.lock`）且嵌套调用透传 `mergeLockHeld` 零自死锁；`node scripts/dev/preflight-kernel-parity.mjs` 实证 `SCC = 0` 且零重复导出。
- [x] C2: 全部 11 处无锁共享写（`worktree-dep-pool.mjs` 与 `git-worktree-env.mjs` `info/exclude`、`verify-state.mjs`、`empirical-artifacts.mjs` 与 `workflow-policy.mjs`、`gate-receipt.mjs`、`review-empirical-state.mjs`、`plan-sync.mjs`、`visual-brief-store.mjs` 与 `visual-brief.mjs`、`static-analyzer.mjs`、`govern-state.mjs`、`iterate-cycle.mjs`、`scripts/backup.mjs` 及 `local-issues.mjs` `assignLocalMilestone`）与全仓 14 个文件 33 处账本锁外整覆写 TOCTOU（异步 10 文件 29 处：`flow-lifecycle.mjs`、`flow-merge.mjs`、`flow-inspect.mjs`、`flow-lifecycle-finalize.mjs`、`flow-lifecycle-helpers.mjs`、`flow-merge-claim.mjs`、`flow-next.mjs`、`flow-sandbox.mjs`、`flow-sync.mjs`、`review-ledger.mjs`；同步 4 文件 4 处：`ledger.mjs`、`critique-store.mjs`、`worktree-deps.mjs`、`review-pr.mjs`）全部收口至锁内局部 patch 更新；`ledger.mjs` 与 `doc-approval.mjs` 在 `--separate-git-dir` 下锁目录与数据目录统一且非 Git 仓保留 `.state` 锁目录兼容。
- [x] C3: `scripts/dev/write-probe-audit.mjs` 新增目标路径归属感知的 `scanConcurrencyViolations` 并接入 `preflight-suite.mjs` 与 `preflight-kernel-parity.mjs`，4 条规则（`unlocked-shared-state-write`、`stale-ledger-spread`、`naked-pid-temp`、`dual-exclude-writer`）全仓 0 误杀（实证覆盖 `verify-tools`/`flow-cleanup`/`flow-lifecycle-helpers`/`govern-audit`/`equip-upgrade`/`ledger` 合法写入）且正反双向夹具精准拦截 4 类违例；新增 `scripts/dev/fixtures-concurrency-stress.mjs` 包含至少 6 个真实独立 OS 子进程并发压测用例（并发写 `info/exclude`、并发 `verify` 写缓存与回执、并发 `doc-plan brief`、并发纯本地 `flow merge`、并发 `backup create`、并发账本 token 与 critique 写入），实测 0 丢写、0 JSON 损坏、0 锁损坏、0 串台。
- [x] C4: `scripts/dev/fixtures.mjs` 支持 `--fixture-files`，`scripts/dev/verify-injections.mjs` 父进程预计算映射透传 `--fixture-files` 并在 `finally` 同时执行 `modifiedRels` 从 `STAGING` 还原与内存 `baseFileSet` 差集清残留；17 条宽扇出注入（含 `I3`、`I5`、`I24`、`I64`）标注 `domain`；`scripts/dev/preflight.mjs` 支持 `--only-phase contracts|suite|e2e`（无参默认全跑三阶段不变）并对 32 条 `runner: 'preflight'` 静态注入跳过冗余 E2E；实测单条 `I24` 耗时低于 3s、纯静态 preflight 注入低于 2s，且全量 `verify-injections.mjs --jobs 4` 100% 命中退出码 0。
- [x] C5: `scripts/dev/fixtures-helpers.mjs` 新增单进程只读模板 `getSeedEquippedDir()` 与真拷贝 `seedEquippedSkills()`（严禁 symlink，且带 `excludeSkills` 不用于 `checkEquip`），`fixtures-onboarding.mjs` 单域实测耗时由基线超 45s 降至 10s 以内（断言覆盖零削减）；`fixtures-handoff-review.mjs`（14 处）与 `fixtures-empirical-cycle.mjs`（5 处）全部 19 处 `runAbs` 迁为 `runAbsAsync`，夹具 4 处普通裸 `git init` 迁为 `gitInit()`、3 处 `--bare` 迁为 `gitInitBare()`，重型用例补齐 `costMs`；`scripts/dev/merge-gate.mjs` 在非 `bench` 窗口并行无冲突隔离步且保持四档结论与输出顺序一致。
- [x] C6: `kit/skills/lib/git-index-fast.mjs` `parseDircIndexBuffer` 扩展读取 20B blob SHA1 并导出 `readGitIndexEntriesFast`（由 `git-fast.mjs` 重导出），`static-analyzer.mjs` 在干净工作区的 `readGitIndexBlobShas*` 快路径及 `includeGitChurn: false` 全分析路径实测 0 次 `git` 子进程调用且输出与 CLI 回退字节等价；`task-backend-local.mjs`、`doc-plan-ops.mjs`、`edit-gate.mjs`、`review-context.mjs`、`verify-state.mjs`、`doc-approval.mjs` 优先走 `git-fast.mjs` 零进程快读且在非干净/异常格式下无缝回退。
- [x] C7: `kit/skills/lib/empirical-artifacts.mjs` 导出单源 `isHostArtifactSmokeVerified`，`flow-lifecycle.mjs`（`flow verify --mode smoke`）与 `review-empirical.mjs`（`review-pack check-empirical`，含 `artifactVerifiedNoCmd` 置 `executed: true` 与 `smokeExecuted: true` 确保 `--include-diff` 不卡死）在无 shell 命令时凭真实非空 `--artifact` 与实质 `--e2e-evidence` 合法通过（零硬编码工具名、零新 CLI 参数，不弱化 `requiredGates` 与 `check-fault`，缺附件/0 字节文件/空洞观察继续原样阻断）；`verify-tools.mjs` 解析 `PF_ARTIFACT=path` 并将真实非空产物路径回传 `results[].artifacts[]`（非法/不存在/空文件自动忽略），均配正反双向夹具。
- [x] C8: 删除 8 处手写 `commondir`/`.git` 拼接、`review-context.mjs` 重复正则导入解析器（改用 `import-graph.mjs` 且正反用例验证注释内 `import` 不误判）、3 处 `{target}` 替换副本与对齐 `govern-tests.mjs` 检测正则（收口至 `profile.mjs` `applyTargetPlaceholder` + `TARGET_PLACEHOLDER_RE`）、`backup.mjs:writeAtomicBinary` 及 `plan-sync.mjs`/`pending-decisions.mjs`/`doc-substantive.mjs` 手写围栏切换（迁至 `markdown-scan.mjs` 并验证嵌套 4 反引号不错翻）；Top 3 危楼降至安全余量：`feature-map.mjs` 不超过 735L（下沉 `feature-map-graph.mjs` 仅导叶子 `static-gates-comment-hygiene.mjs` 与 `command-lex.mjs` 并迁 `I439`，严禁导 `static-gates.mjs`）、`review-ledger.mjs` 不超过 735L、`intake-triage.mjs` 不超过 730L，且全仓所有产品文件不超过 800L、`SCC = 0`。
- [x] C9: 触及 61 个文件的既有 163 条（全仓 532 条）故障注入锚点零回归（含迁移后的 `I439`）并新增 `scripts/dev/injections-data-s5-concurrency.mjs`；`node scripts/equip.mjs .` 后 `equip.mjs . --check` 退出码 0；同步 `docs/TDD.md` 与 `docs/feature-map.json`；全仓零第三方依赖、零 emoji，且 `preflight.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`bench.mjs`、`e2e-zip-harness.mjs`、`compose-agents.mjs . --check`、`review.mjs .`、`sync-toc.mjs README.md README.en.md --check`、`govern-audit.mjs audit .`、`merge-gate.mjs`、`verify-injections.mjs --jobs 4` 退出码全为 0。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`one-way`（涉及 `kit/` 随包分发并发锁原语、宿主无关实证门禁判定与 `scripts/dev/preflight.mjs` 自身门禁逻辑；坏掉会导致门禁静默放行或并发死锁）；回滚做法：合入前直接丢弃隔离 worktree 或重置提交，已推送远端后仅通过 `git revert` 反向提交回滚，绝不强推或改写历史。
- **高风险路径**：`kit/`（全套内置研发技能运行内核）、`scripts/dev/preflight.mjs`、`scripts/dev/preflight-suite.mjs`、`scripts/dev/preflight-kernel-parity.mjs`。
- **故障注入预演**：
  - 全仓现有 532 条故障注入中，**163 条**（去重后，精确核自 `scripts/dev/injections-data.mjs`）锚点落在本切片 61 个受触及文件上（高频分布：`workflow-policy.mjs` 10、`verify-state.mjs` 10、`doc-plan-ops.mjs` 9、`flow-merge.mjs` 8、`plan-sync.mjs` 8、`review-empirical.mjs` 7、`doc-substantive.mjs` 7、`empirical-artifacts.mjs` 7、`flow-merge-claim.mjs` 6、`ledger.mjs` 6、`edit-gate.mjs` 5、`flow-inspect.mjs` 5、`verify-tools.mjs` 5、`worktree-deps.mjs` 4、`flow-lifecycle.mjs` 4、`review-ledger.mjs` 4、`flow-lifecycle-helpers.mjs` 4、`scripts/backup.mjs` 3、`flow-batch.mjs` 3、`pending-decisions.mjs` 3、`iterate-cycle.mjs` 3、`git-core.mjs` 3，其余 26 个文件各 1-2 条），含 `I178`、`I34`、`I932`、`I437`、`I186`、`I439` 等关键门禁锚点；
  - 实施期间须保持上述 163 条锚点 100% 匹配（其中 `I439` 随 `isCommandScopedToFeature` 下沉同步迁至 `feature-map-graph.mjs` 并经 `verify-injections.mjs --only I439` 复验变红；其余仅在必要时同步精确等价锚点，严禁删减任何已有注入）；
  - 新增 `scripts/dev/injections-data-s5-concurrency.mjs` 对 4 条静态并发门禁、合并锁互斥、宿主附件实证反作弊与 `executed` 闭环、`PF_ARTIFACT=` 空文件过滤与 DIRC blob SHA1 回退执行双向故障注入复验，并随全量 `node scripts/dev/verify-injections.mjs --jobs 4` 验收。

## 七、上线与兼容策略

- **灰度与开关**：无需开关；所有新锁原语、零进程快路径与宿主附件桥接默认生效，且 `preflight.mjs` 无参默认仍执行完整三阶段门禁。
- **数据迁移**：无需迁移。旧 `merge-queue.lock` 为短暂互斥锁文件，进程退出即自动清理；既有 JSON 状态文件、非 Git `.state` 路径与 `.git/info/exclude` 格式 100% 保持向后兼容。
- **向后兼容**：
  - `verify-state.mjs` 保留 `resolveFlowStateRoot` 重导出，`git.mjs` 重导出全部新 L1 原语，`feature-map.mjs` 保留原有公开导出签名（内部调用下沉至 `feature-map-graph.mjs`），确保任何外部或仓内调用方零破坏升级；
  - `fixtures.mjs --fixture-files` 与 `preflight.mjs --only-phase` 均为纯增量可选参数，旧调用方式 100% 兼容。

## 澄清与补充记录

- Round 1 Critique（`critic-s5-r1`）全部 5 项 Major（M1 补全 8 文件 21 处账本整覆写 TOCTOU、M2 修清 `review-empirical.mjs:522` `executed` 自死锁并把桥接辅助落入 `empirical-artifacts.mjs`、M3 `feature-map-graph.mjs` 改导叶子 `static-gates-comment-hygiene.mjs` 与 `command-lex.mjs` 杜绝循环导入并同步迁 `I439`、M4 收紧 Rule 1 为写入目标归属精准判定并删幽灵符号 `mutateLocalMilestone`、M5 显式声明 `updateTaskLedgerSync` 契约并校准 C6 `includeGitChurn: false` 口径）与 5 项 Minor（m1 精确锚点 163 条/`{target}`/`signals`/`gitInitBare`、m2 真拷贝 `cpSync` 与双层槽位还原、m3 非 Git `.state` 锁目录兼容、m4 贴线文件行数预算、m5 核真基线）已于本版全量落盘修订。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `PRD`/`Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：全量落地 C1..C9 及单源高维原则收口（`templates/agents-project.md` 唯一权威源 -> `AGENTS.md` -> `profile.mjs:readAgentsPrincipleLines` 动态透传至 `handoff-package.mjs` 与 `session-orient.mjs`）；6 进程真实 OS 并发压测在 Windows 实测捕获并修复 `exec.mjs:tryAcquireLockOnce` 遇 `EPERM`/`EACCES`/`EBUSY` 瞬态删除锁未重试的真实缺陷；实测性能：`fixtures-onboarding` 126.13s -> 70.25s（其中 C9 5 形态端到端 5.97s），`verify-injections --only I24` 4.99s -> 3.17s，`--only I1` 2.70s -> 1.86s，全量 557 条 `verify-injections --jobs 4` 149.92s 全部变红捕获；Top 3 危楼减压至 `feature-map.mjs` 721L、`review-ledger.mjs` 729L、`intake-triage.mjs` 696L（全仓 `<= 800L`、`SCC = 0`）。
- **与草案的差异**：为严守 `FMv2 C1` 对 `feature-map-graph.mjs` 的纯叶边界（仅允许导入 `node:*` 与 `./git-core.mjs`），仅将纯路径测试匹配 `matchTestsForSourceFile`（含 `I439`）下沉至 `feature-map-graph.mjs`，`isNonFeatureArtifactPath` 与 `isCommandScopedToFeature` 保留在 `feature-map.mjs`（721L <= 735L）；顺手收口 `review-sync.mjs:287` 读取 `visual` 兼容 `taskReceipt?.empiricalVerified?.visual ?? prReceipt?.empiricalVerified?.visual`。
- **关联同步文件**：`.agents/skills/` 与 `.agents/skills/.pf-manifest.json`、`AGENTS.md`、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`。
