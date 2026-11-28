---
kind: todo
title: 跨会话并发锁终局与门禁、零增耗提速、宿主无关验证桥接与全仓减法降熵
status: done
created: 2026-11-29
updated: 2026-11-29
issue: 257
pr: 259
branch: feat/concurrency-perf-deentropy
owner: planner-s5-arch
plan_mode: interactive
approved: false
done_at: 2026-11-29
task_id: concurrency-perf-deentropy
planned_at: 81238c3046519043aac7d808a5240c937dd172fe
related_prd: null
related_spec: ../specs/261129-issue257-concurrency-perf-deentropy-spec.md
---

# 跨会话并发锁终局与门禁、零增耗提速、宿主无关验证桥接与全仓减法降熵

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / 基线 | `feat/concurrency-perf-deentropy` @ `81238c3` |
| 任务编号 | `concurrency-perf-deentropy` |
| 负责人 / 审批 | planner-s5-arch / `false` |
| 规划态 | `interactive`（Round 1 5 Major + 5 Minor 已修清，待 Round 2 复审与维护者批准，且等 Slice 3 与 Slice 4 合入 `main` 后 rebase 开工） |
| 关联 Issue / PR / SPEC | #257 / #259 / `docs/archive/specs/261129-issue257-concurrency-perf-deentropy-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与对应分支最新提交，并确认 Slice 3 与 Slice 4 已合入 `main` 且已执行 `git rebase main`。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/git-core.mjs`、`kit/skills/lib/git.mjs`、`kit/skills/lib/git-index-fast.mjs`、`kit/skills/lib/git-fast.mjs`、`kit/skills/lib/git-worktree-env.mjs`、`kit/skills/lib/worktree-dep-pool.mjs`、`kit/skills/lib/verify-state.mjs`、`kit/skills/lib/empirical-artifacts.mjs`、`kit/skills/lib/workflow-policy.mjs`、`kit/skills/lib/gate-receipt.mjs`、`kit/skills/lib/plan-sync.mjs`、`kit/skills/lib/visual-brief-store.mjs`、`kit/skills/lib/visual-brief.mjs`、`kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/local-issues.mjs`、`kit/skills/lib/task-backend-local.mjs`、`kit/skills/lib/ledger.mjs`、`kit/skills/lib/critique-store.mjs`、`kit/skills/lib/doc-approval.mjs`、`kit/skills/lib/signals.mjs`、`kit/skills/lib/profile.mjs`、`kit/skills/lib/pending-decisions.mjs`、`kit/skills/lib/doc-substantive.mjs`、`kit/skills/lib/feature-map.mjs`、`kit/skills/lib/feature-map-graph.mjs`、`kit/skills/lib/intake-triage.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs`、`kit/skills/dev-flow/scripts/flow-trial-merge.mjs`、`kit/skills/dev-flow/scripts/flow-batch.mjs`、`kit/skills/dev-flow/scripts/flow-inspect.mjs`、`kit/skills/dev-flow/scripts/flow-next.mjs`、`kit/skills/dev-flow/scripts/flow-sandbox.mjs`、`kit/skills/dev-flow/scripts/flow-sync.mjs`、`kit/skills/dev-flow/scripts/worktree-deps.mjs`、`kit/skills/dev-review/scripts/review-empirical-state.mjs`、`kit/skills/dev-review/scripts/review-empirical.mjs`、`kit/skills/dev-review/scripts/review-context.mjs`、`kit/skills/dev-review/scripts/review-ledger.mjs`、`kit/skills/dev-review/scripts/review-pr.mjs`、`kit/skills/dev-govern/scripts/govern-state.mjs`、`kit/skills/dev-govern/scripts/govern-tests.mjs`、`kit/skills/dev-iterate/scripts/iterate-cycle.mjs`、`kit/skills/dev-plan/scripts/doc-plan-ops.mjs`、`kit/skills/dev-edit/scripts/edit-gate.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools.mjs`、`scripts/backup.mjs`、`scripts/dev/preflight.mjs`、`scripts/dev/preflight-suite.mjs`、`scripts/dev/preflight-kernel-parity.mjs`、`scripts/dev/write-probe-audit.mjs`、`scripts/dev/verify-injections.mjs`、`scripts/dev/fixtures.mjs`、`scripts/dev/fixtures-helpers.mjs`、`scripts/dev/fixtures-onboarding.mjs`、`scripts/dev/fixtures-handoff-review.mjs`、`scripts/dev/fixtures-empirical-cycle.mjs`、`scripts/dev/merge-gate.mjs`、`scripts/dev/fixtures-concurrency-stress.mjs (new)`、`scripts/dev/injections-data-s5-concurrency.mjs (new)`
- **复用既有模块**：`kit/skills/lib/exec.mjs`（`withFileLock`/`withFileLockSync`）、`kit/skills/lib/git-core.mjs`（`writeAtomic`/`writeJsonAtomic`）、`kit/skills/lib/git-index-fast.mjs`（`resolveCommonGitDir`/`parseDircIndexBuffer`）、`kit/skills/lib/git-fast.mjs`、`kit/skills/lib/import-graph.mjs`、`kit/skills/lib/markdown-scan.mjs`、`kit/skills/lib/static-gates-comment-hygiene.mjs`（叶子 `TEST_FILE_RE`/`isTestOrFixtureFile`）、`kit/skills/lib/command-lex.mjs`、`kit/skills/lib/empirical-artifacts.mjs`（`validateE2eEvidenceText`/`stageTaskArtifact`）、`scripts/dev/write-probe-audit.mjs`（`stripCodeCommentsLines`/`maskJsLiterals`）
- **本期不做**：不做 `verify-injections.mjs` 单进程 ESM 热重载；不全仓批量重构剩余 25+ 处非核心低频围栏判断；不新增平行状态管理抽象层
- **门型与回滚路径**：one-way；合入前可直接丢弃隔离分支，合入后仅经 `git revert` 反向提交回滚，严禁强推或改写历史
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 必须对应一条可运行的命令或断言；完成并自测通过后勾选 `[x]`。

- [x] C1: `kit/skills/lib/git-core.mjs` 导出并由 `git.mjs` 重导出 `updateJsonLockedSync`、`updateJsonLocked`、`appendUniqueLinesLockedSync`、`ensureGitInfoExcludeLines`、`withMergeLock` 与 `resolveFlowStateRoot`（`verify-state.mjs` 保留重导出）；`kit/skills/lib/ledger.mjs` 新增导出 `updateTaskLedgerSync`（锁内同步局部 patch 并保留 `merged` 终态单调性）；`flow-merge.mjs`、`flow-trial-merge.mjs`、`task-backend-local.mjs`、`flow-batch.mjs` 统一经 `withMergeLock` 持仓外 `merge.lock`（取代旧 `merge-queue.lock`）且嵌套调用透传 `mergeLockHeld` 零自死锁；`node scripts/dev/preflight-kernel-parity.mjs` 实证 `SCC = 0` 且零重复导出。
- [x] C2: 全部 11 处无锁共享写（`worktree-dep-pool.mjs` 与 `git-worktree-env.mjs` `info/exclude`、`verify-state.mjs`、`empirical-artifacts.mjs` 与 `workflow-policy.mjs`、`gate-receipt.mjs`、`review-empirical-state.mjs`、`plan-sync.mjs`、`visual-brief-store.mjs` 与 `visual-brief.mjs`、`static-analyzer.mjs`、`govern-state.mjs`、`iterate-cycle.mjs`、`scripts/backup.mjs` 及 `local-issues.mjs` `assignLocalMilestone`）与全仓 14 个文件 33 处账本锁外整覆写 TOCTOU（异步 10 文件 29 处：`flow-lifecycle.mjs`、`flow-merge.mjs`、`flow-inspect.mjs`、`flow-lifecycle-finalize.mjs`、`flow-lifecycle-helpers.mjs`、`flow-merge-claim.mjs`、`flow-next.mjs`、`flow-sandbox.mjs`、`flow-sync.mjs`、`review-ledger.mjs`；同步 4 文件 4 处：`ledger.mjs`、`critique-store.mjs`、`worktree-deps.mjs`、`review-pr.mjs`）全部收口至锁内局部 patch 更新；`ledger.mjs` 与 `doc-approval.mjs` 在 `--separate-git-dir` 下锁目录与数据目录统一且非 Git 仓保留 `.state` 锁目录兼容。
- [x] C3: `scripts/dev/write-probe-audit.mjs` 新增目标路径归属感知的 `scanConcurrencyViolations` 并接入 `preflight-suite.mjs` 与 `preflight-kernel-parity.mjs`，4 条规则（`unlocked-shared-state-write`、`stale-ledger-spread`、`naked-pid-temp`、`dual-exclude-writer`）全仓 0 误杀（实证覆盖 `verify-tools`/`flow-cleanup`/`flow-lifecycle-helpers`/`govern-audit`/`equip-upgrade`/`ledger` 合法写入）且正反双向夹具精准拦截 4 类违例；新增 `scripts/dev/fixtures-concurrency-stress.mjs` 包含至少 6 个真实独立 OS 子进程并发压测用例（并发写 `info/exclude`、并发 `verify` 写缓存与回执、并发 `doc-plan brief`、并发纯本地 `flow merge`、并发 `backup create`、并发账本 token 与 critique 写入），实测 0 丢写、0 JSON 损坏、0 锁损坏、0 串台。
- [x] C4: `scripts/dev/fixtures.mjs` 支持 `--fixture-files`，`scripts/dev/verify-injections.mjs` 父进程预计算映射透传 `--fixture-files` 并在 `finally` 同时执行 `modifiedRels` 从 `STAGING` 还原与内存 `baseFileSet` 差集清残留；17 条宽扇出注入（含 `I3`、`I5`、`I24`、`I64`）标注 `domain`；`scripts/dev/preflight.mjs` 支持 `--only-phase contracts|suite|e2e`（无参默认全跑三阶段不变）并对 32 条 `runner: 'preflight'` 静态注入跳过冗余 E2E；实测单条 `I24` 耗时低于 3s、纯静态 preflight 注入低于 2s，且全量 `verify-injections.mjs --jobs 4` 100% 命中退出码 0。
- [x] C5: `scripts/dev/fixtures-helpers.mjs` 新增单进程只读模板 `getSeedEquippedDir()` 与真拷贝 `seedEquippedSkills()`（严禁 symlink，且带 `excludeSkills` 不用于 `checkEquip`），`fixtures-onboarding.mjs` 单域实测耗时由基线超 45s 降至 10s 以内（断言覆盖零削减）；`fixtures-handoff-review.mjs`（14 处）与 `fixtures-empirical-cycle.mjs`（5 处）全部 19 处 `runAbs` 迁为 `runAbsAsync`，夹具 4 处普通裸 `git init` 迁为 `gitInit()`、3 处 `--bare` 迁为 `gitInitBare()`，重型用例补齐 `costMs`；`scripts/dev/merge-gate.mjs` 在非 `bench` 窗口并行无冲突隔离步且保持四档结论与输出顺序一致。
- [x] C6: `kit/skills/lib/git-index-fast.mjs` `parseDircIndexBuffer` 扩展读取 20B blob SHA1 并导出 `readGitIndexEntriesFast`（由 `git-fast.mjs` 重导出），`static-analyzer.mjs` 在干净工作区的 `readGitIndexBlobShas*` 快路径及 `includeGitChurn: false` 全分析路径实测 0 次 `git` 子进程调用且输出与 CLI 回退字节等价；`task-backend-local.mjs`、`doc-plan-ops.mjs`、`edit-gate.mjs`、`review-context.mjs`、`verify-state.mjs`、`doc-approval.mjs` 优先走 `git-fast.mjs` 零进程快读且在非干净/异常格式下无缝回退。
- [x] C7: `kit/skills/lib/empirical-artifacts.mjs` 导出单源 `isHostArtifactSmokeVerified`，`flow-lifecycle.mjs`（`flow verify --mode smoke`）与 `review-empirical.mjs`（`review-pack check-empirical`，含 `artifactVerifiedNoCmd` 置 `executed: true` 与 `smokeExecuted: true` 确保 `--include-diff` 不卡死）在无 shell 命令时凭真实非空 `--artifact` 与实质 `--e2e-evidence` 合法通过（零硬编码工具名、零新 CLI 参数，不弱化 `requiredGates` 与 `check-fault`，缺附件/0 字节文件/空洞观察继续原样阻断）；`verify-tools.mjs` 解析 `PF_ARTIFACT=path` 并将真实非空产物路径回传 `results[].artifacts[]`（非法/不存在/空文件自动忽略），均配正反双向夹具。
- [x] C8: 删除 8 处手写 `commondir`/`.git` 拼接、`review-context.mjs` 重复正则导入解析器（改用 `import-graph.mjs` 且正反用例验证注释内 `import` 不误判）、3 处 `{target}` 替换副本与对齐 `govern-tests.mjs` 检测正则（收口至 `profile.mjs` `applyTargetPlaceholder` + `TARGET_PLACEHOLDER_RE`）、`backup.mjs:writeAtomicBinary` 及 `plan-sync.mjs`/`pending-decisions.mjs`/`doc-substantive.mjs` 手写围栏切换（迁至 `markdown-scan.mjs` 并验证嵌套 4 反引号不错翻）；Top 3 危楼降至安全余量：`feature-map.mjs` 不超过 735L（下沉 `feature-map-graph.mjs` 仅导叶子 `static-gates-comment-hygiene.mjs` 与 `command-lex.mjs` 并迁 `I439`，严禁导 `static-gates.mjs`）、`review-ledger.mjs` 不超过 735L、`intake-triage.mjs` 不超过 730L，且全仓所有产品文件不超过 800L、`SCC = 0`。
- [x] C9: 触及 61 个文件的既有 163 条（全仓 532 条）故障注入锚点零回归（含迁移后的 `I439`）并新增 `scripts/dev/injections-data-s5-concurrency.mjs`；`node scripts/equip.mjs .` 后 `equip.mjs . --check` 退出码 0；同步 `docs/TDD.md` 与 `docs/feature-map.json`；全仓零第三方依赖、零 emoji，且 `preflight.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`bench.mjs`、`e2e-zip-harness.mjs`、`compose-agents.mjs . --check`、`review.mjs .`、`sync-toc.mjs README.md README.en.md --check`、`govern-audit.mjs audit .`、`merge-gate.mjs`、`verify-injections.mjs --jobs 4` 退出码全为 0。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 待 Slice 3 与 Slice 4 串行合入 `main` 且本 SPEC 经 Critique 批准后，在本 worktree 执行 `git rebase main` 并核对 61 个文件最新行数与 163 条锚点 | `git status` 干净且 `node scripts/dev/preflight-kernel-parity.mjs` 通过 | Slice 3 & Slice 4 合入、SPEC `approved` |
| 2 | 在 `git-core.mjs`/`git.mjs`/`ledger.mjs`/`profile.mjs` 落地单源原语、`updateTaskLedgerSync`、`resolveFlowStateRoot` 与 `applyTargetPlaceholder` | `node scripts/dev/preflight-kernel-parity.mjs` 实证 `SCC = 0` | 步骤 1 |
| 3 | 收口全部 11 处无锁共享写、仓外 `merge.lock`、14 文件 33 处账本 TOCTOU、8 处 `commondir`/`.git` 拼接、`review-context` 重复导入解析器、3 处围栏切换与 Top 3 危楼减压（同步迁 `I439` 至 `feature-map-graph.mjs`） | `node scripts/dev/preflight.mjs` 与 `node scripts/dev/fixtures.mjs --domain flow` | 步骤 2 |
| 4 | 在 `write-probe-audit.mjs`/`preflight-suite.mjs`/`preflight-kernel-parity.mjs` 落地 4 条目标感知并发门禁并补 `fixtures-concurrency-stress.mjs` 6+ 个真实 OS 子进程压测 | `node scripts/dev/preflight.mjs` 与 `node scripts/dev/fixtures.mjs --domain concurrency-stress` | 步骤 3 |
| 5 | 在 `empirical-artifacts.mjs` 落地 `isHostArtifactSmokeVerified`，改造 `flow-lifecycle.mjs`、`review-empirical.mjs`（含 `artifactVerifiedNoCmd` 与 L522 修复）与 `verify-tools.mjs` `PF_ARTIFACT=` 透传及正反双向夹具 | `node scripts/dev/fixtures.mjs --domain empirical-cycle` 与 `--domain verify-tools` | 步骤 3 |
| 6 | 落地 `git-index-fast.mjs` DIRC blob SHA1、7 处 `git-fast` 快读、`preflight --only-phase`、`verify-injections` 预计算与双层清理、`getSeedEquippedDir()`/`seedEquippedSkills()`、`fixtures-onboarding`/`runAbsAsync`/`gitInit`+`gitInitBare` 与 `merge-gate` 隔离步并行 | 实测 `fixtures-onboarding.mjs` 耗时低于 10s、`verify-injections.mjs --only I24` 低于 3s | 步骤 4、步骤 5 |
| 7 | 补 `injections-data-s5-concurrency.mjs`、运行 `node scripts/equip.mjs .`、同步 `docs/TDD.md` 与 `docs/feature-map.json` 并跑通全量门禁与 `verify-injections.mjs --jobs 4` | `node scripts/dev/merge-gate.mjs` 与 `node scripts/dev/verify-injections.mjs --jobs 4` 全绿退出码 0 | 步骤 6 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 贴线文件爆 800 行硬门禁 | Slice 3/4 合入后 `flow-lifecycle.mjs`、`flow-lifecycle-helpers.mjs`、`workflow-policy.mjs`、`preflight-suite.mjs` 余量不足 | 并发扫描落入 `write-probe-audit.mjs`（320L），C7 桥接辅助落入 `empirical-artifacts.mjs`（531L），`flow-lifecycle.mjs` 同步删 `{target}` 副本抵消行数 |
| 同进程嵌套获取 `merge.lock` 自死锁 | `flow-batch.mjs` 持锁调用 `handleMerge`，或 `handleMerge` 持锁调用 `backend.mergePr`/`runTrialMerge` | 严格经 `withMergeLock(..., { alreadyHeld })` 由外层向下透传 `mergeLockHeld: true`，并在并发压测夹具覆盖 batch + 独立 merge 并发场景 |
| `feature-map-graph.mjs` 循环导入或 `I439` 失配 | 下沉 `isNonFeatureArtifactPath`/`isCommandScopedToFeature` 时误导 `static-gates.mjs` 或未迁 `I439` | 仅从叶子 `static-gates-comment-hygiene.mjs` 与 `command-lex.mjs` 导入，`preflight-kernel-parity.mjs` 验证 `SCC = 0` 并用 `verify-injections.mjs --only I439` 复验变红 |
| `verify-injections` 跳过 E2E 或 `--fixture-files` 漏检 | 宽扇出 `domain` 标注不准或某条 preflight 注入实际只在 E2E 阶段触发 | `verify-injections.mjs` 在指定 `phase`/`domain` 未命中时自动回退全量阶段/全量夹具核验，并以全量 532+ 条 100% 命中为硬验收 |
| DIRC 20B blob SHA1 零进程快读兼容异常 | 仓库使用 `sha256`、`reftable`、index v4、split-index 或存在未提交脏文件 | `parseDircIndexBuffer` 遇任何非 v2/v3/unmerged/扩展异常一律返回 `null` 回退 `git` CLI，并在干净工作区之外走原双 `git` 命令 |

## 回滚预案

- **出问题时的第一步**：运行 `node scripts/dev/preflight.mjs` 与 `node scripts/dev/fixtures.mjs --domain concurrency-stress` 定位故障域；若为合入后线上异常，立即在隔离分支准备反向提交。
- **回滚用什么**：未合入前直接重置本分支或删除隔离 worktree；已合入 `main` 后仅使用 `git revert -m 1`（或单提交 `git revert`）反向提交回滚，随后重跑 `node scripts/equip.mjs .` 与全量门禁。
- **回滚之后要做什么**：在 Issue #257 记录失败实证与触发条件，确认 `.agents/skills/`、`docs/TDD.md`、`docs/feature-map.json` 与 `main` 恢复全绿。

## 协作与依赖

| 对象 | 需要什么 | 什么时候需要 | 找谁 |
| --- | --- | --- | --- |
| Slice 3（Issue #254 / PR #255） | 先合入 `main`（涉及 `flow-lifecycle*.mjs`、`flow-merge.mjs`、`flow-inspect.mjs`、`visual-brief*.mjs`、`docs/TDD.md`） | Slice 5 实施开工 rebase 前 | `@coordinator` |
| Slice 4（Issue #256） | 紧随 Slice 3 合入 `main`（涉及 `flow-lifecycle*.mjs`、`flow-merge*.mjs`、`plan-sync.mjs`、`workflow-policy.mjs`、`doc-plan-ops.mjs`、`task-backend-local.mjs`） | Slice 5 实施开工 rebase 前 | `@coordinator` |
| 独立 Critique 审稿人 | 对本修订版 SPEC 执行全新独立只读 Round 2 Critique 复审并给出 `critique-pass` | Round 1 修订落盘后、维护者 `approve` 前 | `@coordinator` 派发 `critic-s5-r2` |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（C1..C9 及单源高维原则收口已全量实现并通过本地门禁与 557 条故障注入验证）
- **待拍板事项**：无
- **下一步第一件事**：完成归档提交、洁净 HEAD 全量门禁实证并执行 `flow.mjs submit` 提审 PR。

## 澄清与补充记录

- Round 1 Critique（`critic-s5-r1`）全部 5 项 Major 与 5 项 Minor 已同步修订进关联 SPEC 与本 Todo（含 14 文件 33 处账本 TOCTOU 全量收口、`review-empirical.mjs` `artifactVerifiedNoCmd` 与 `executed` 闭环、`feature-map-graph.mjs` 无环叶子导入与 `I439` 迁移、Rule 1 写入目标归属判定、`updateTaskLedgerSync` 契约、`gitInitBare()` 区分与 163 条精准注入锚点基线）。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `PRD`/`SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：`preflight.mjs` 43/43 通过（含 4 条静态并发门禁 0 违例与 38 项内核单源 SCC=0）；`fixtures.mjs` 688/688 通过（含 `concurrency-stress` 10/10 多进程压测）；`verify-injections.mjs --jobs 4` 557/557 全部变红拦截（149.92s）；`equip.mjs . --check`、`compose-agents.mjs . --check`、`verify-tools.mjs render --check` 与 `merge-gate.mjs` 均退出码 0。
- **文档同步检查**：已同步 `templates/agents-project.md`、`AGENTS.md`（23556B <= 24576B）、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html` 与 `.agents/skills/`（182 文件字节一致）。
- **遗留问题**：无
