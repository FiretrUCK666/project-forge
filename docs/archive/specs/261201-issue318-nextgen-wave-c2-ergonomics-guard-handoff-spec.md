---
kind: spec
title: Wave C2 薄路由 Guard、自包含快照、强模型直通与 Plan-Only 统一前门
status: implemented
tier: L3
created: 2026-12-01
updated: 2026-12-02
issue: 318
pr: 319
branch: feat/nextgen-wave-c2-ergonomics-guard-handoff
owner: planner-nextgen-e14
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-nextgen-e14-r3, round=2, sha=d47444c85fc9, summary=R2 复核通过：F1（fixtures-guard-ergonomics-handoff.mjs 0 命中 PROCESS_ARTIFACT_FILENAME_RE）、F2（pf-run.mjs 迁入 kit/skills/pf-run.mjs 并核验 equip.mjs:243 与 collectManagedDirExtras 兼容，与 flow guard 共消费 guard-check.mjs 保 inDegree >= 2，templates/githooks-pre-commit.sh 于两篇参考文档字面引用过 checkLinks）、F3（subcommand-meta/dev-flow SKILL/AGENTS/profile/collab-render 5 个硬联动文件齐全）与 F4（scripts/zip.mjs 保留薄重导出保 release.yml:206 等调用方零破坏）均已实盘闭合。)"
related_prd: ../../prd/261201-nextgen-control-plane-prd.md
related_todo: ../todo/261201-issue318-nextgen-wave-c2-ergonomics-guard-handoff-todo.md
high_risk_paths: [kit/, scripts/lib/, templates/, SKILL.md, AGENTS.md]
plan_mode: autonomous
task_id: nextgen-wave-c2-ergonomics-guard-handoff
depends_on: [nextgen-wave-a-stability-fixes, nextgen-wave-b-adapter-aci-core, nextgen-wave-c1-visual-debloat-contracts]
scope_files: [kit/skills/pf-run.mjs, templates/githooks-pre-commit.sh, kit/skills/lib/guard-check.mjs, kit/skills/lib/snapshot-zip.mjs, kit/skills/dev-flow/scripts/flow-ship.mjs, kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs, kit/skills/lib/review-stagnation.mjs, scripts/lib/equip-bootstrap.mjs, scripts/lib/equip-upgrade.mjs, scripts/equip.mjs, scripts/lib/survey-docs.mjs, scripts/lib/review-helpers.mjs, scripts/lib/artifact-executors.mjs, scripts/backup.mjs, scripts/zip.mjs, kit/skills/lib/subcommand-meta.mjs, kit/skills/lib/profile.mjs, kit/skills/lib/collab-render.mjs, kit/skills/dev-flow/SKILL.md, kit/skills/dev-flow/scripts/flow.mjs, kit/skills/dev-flow/scripts/flow-start-helpers.mjs, kit/skills/dev-flow/scripts/flow-lifecycle.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs, kit/skills/dev-flow/scripts/flow-merge-claim.mjs, kit/skills/lib/worktree-dep-pool.mjs, kit/skills/lib/concurrency-radar.mjs, kit/skills/lib/pr-template-hydrate.mjs, kit/skills/lib/pending-decisions.mjs, kit/skills/lib/critique-rounds.mjs, kit/skills/lib/workflow-policy.mjs, kit/skills/dev-edit/scripts/edit-gate.mjs, kit/skills/dev-edit/scripts/edit-gate-scope.mjs, kit/skills/dev-govern/scripts/govern-checks.mjs, kit/skills/dev-review/scripts/review-pack.mjs, kit/skills/dev-review/scripts/review-gates.mjs, kit/skills/dev-review/scripts/review-empirical.mjs, kit/skills/dev-review/scripts/review-empirical-state.mjs, kit/skills/dev-review/scripts/review-locks.mjs, references/version-control.md, references/collaboration.md, SKILL.md, templates/agents-project.md, AGENTS.md, scripts/dev/fixtures-guard-ergonomics-handoff.mjs, scripts/dev/fixtures.mjs]
---

# Wave C2 薄路由 Guard、自包含快照、强模型直通与 Plan-Only 统一前门 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（薄路由 `pf-run.mjs`+零宿主 `guard`、`.githooks/pre-commit`、自包含快照、`flow ship`/双态领养/Plan-Only 统一前门与自适应门禁；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-02` |
| 分支 / Issue / PR | `feat/nextgen-wave-c2-ergonomics-guard-handoff` / #318 / #319 |
| 负责人 / 内审状态 | planner-nextgen-e14 / `rejected (R1 -> 修订待 R2 复审)` |
| 规划态 | `autonomous`（前置依赖 Wave A、Wave B、Wave C1，认领总控 PRD `C5`） |
| 关联 PRD / Todo | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/archive/todo/261201-issue318-nextgen-wave-c2-ergonomics-guard-handoff-todo.md` |

- **变更一句话**：在套件内前移落盘薄路由 `kit/skills/pf-run.mjs (new)`（经标准 `kit/skills/**` 清单同步为 `.agents/skills/pf-run.mjs (new)`，含零宿主 `guard` 与 vendored 转发）+ 精确 `.githooks/pre-commit`（经真实安装器 `scripts/lib/equip-bootstrap.mjs:578` `installGitHooks` 装配并在 `references/version-control.md`/`references/collaboration.md` 字面引用过 `checkLinks`），下沉自包含 `kit/skills/lib/snapshot-zip.mjs (new)` 并保留 `scripts/zip.mjs` 为薄重导出代理保 `release.yml:206` 兼容，上线幂等 `flow ship`、`flow guard`（同步 `subcommand-meta.mjs`/`kit/skills/dev-flow/SKILL.md`）、双态 `--use-current-workspace`、低风险分支直通、原生委托与统一 `profile.mjs` `max-file-lines`、条件双镜头、精细停滞熔断、PR 授权审计块（`collab-render.mjs`）、`flow start --delivery plan-only` 与 `flow start --issue N --with-orient` 统一前门。

## 系统变更全景

```mermaid
flowchart LR
  Guard["薄路由Guard钩子"] --> Flow["直通与双态领养"]
  Snap["自包含快照原语"] --> Adopt["adopt-dirty自救"]
  Plan["PlanOnly与前门"] --> Flow
  Gate["原生委托与表面"] --> Rev["双镜头与停滞熔断"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/pf-run.mjs (new)`、`kit/skills/lib/guard-check.mjs (new)`、`templates/githooks-pre-commit.sh (new)`、`scripts/lib/equip-bootstrap.mjs`（`installGitHooks`）、`scripts/lib/equip-upgrade.mjs`、`scripts/equip.mjs`、`survey-docs.mjs`、`review-helpers.mjs`、`artifact-executors.mjs`、`references/version-control.md`、`references/collaboration.md` | 新增 / 修改 | 在套件内落盘薄路由 `kit/skills/pf-run.mjs (new)`（经标准 `kit/skills/**` 同步 `.agents/skills/pf-run.mjs (new)`，`guard-check.mjs (new)` 由 `pf-run.mjs` 与 `flow guard` 消费保 `inDegree >= 2` 过 `scanDeadProdLibModules`/`checkOrphanScripts`/`checkEquip`），装配 `.githooks/pre-commit`（遇 `.husky` 严格 `preserve`）并在参考文档字面引用 `templates/githooks-pre-commit.sh` 过 `checkLinks` |
| `kit/skills/lib/snapshot-zip.mjs (new)`、`scripts/backup.mjs`、`scripts/zip.mjs`（保留为薄重导出代理）、`kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs (new)` | 新增 / 修改 | 下沉零依赖快照原语至 `kit/skills/lib/`，实现 `flow-adopt-dirty.mjs (new)` 套件 100% 自包含（守 `preflight-suite.mjs:575-576`），`scripts/backup.mjs` 单向复用且 `scripts/zip.mjs` 保留薄重导出保 `.github/workflows/release.yml:206`/`equip-upgrade.mjs:27`/`update-net.mjs:12` 零破坏 |
| `kit/skills/dev-flow/scripts/flow-ship.mjs (new)`、`flow.mjs`、`flow-start-helpers.mjs`、`flow-merge-claim.mjs`、`worktree-dep-pool.mjs`、`kit/skills/lib/subcommand-meta.mjs`、`kit/skills/dev-flow/SKILL.md` | 新增 / 修改 | 幂等 `flow ship`、`flow guard`（同步登记 `subcommand-meta.mjs` 与 `kit/skills/dev-flow/SKILL.md` 过 `subcommand-parity` 与 `evaluateSkillSubcommandCoverage`）、`--with-orient`、双态 `--use-current-workspace`、低风险分支直通、`worktreeEnv`、`flow start --delivery plan-only` 与 `flow start --issue N --with-orient` 统一前门（`flow claim --issue` 极薄别名） |
| `kit/skills/dev-edit/scripts/edit-gate*.mjs`、`kit/skills/lib/profile.mjs`、`govern-checks.mjs`、`review-*.mjs`、`kit/skills/lib/review-stagnation.mjs (new)`、`pr-template-hydrate.mjs`、`kit/skills/lib/collab-render.mjs`、`pending-decisions.mjs`、`critique-rounds.mjs`、`SKILL.md`、`templates/agents-project.md`、`AGENTS.md` | 新增 / 修改 | 原生委托 + 统一 `profile.mjs` 三处 `max-file-lines` + 显式 `surfaces` + 条件双镜头 + 同 `HEAD` 免二次 `mechanicalPackSeen` + `one-way` 单源 + 精细 2 轮停滞熔断（3 轮 exit 4）+ PR 顶部授权审计块（`collab-render.mjs`）+ 决策表 `kind: business\|technical` 与 Critic 反核 + 权威层级（同步 `AGENTS.md`） |

## 一、背景与边界声明

- **要改什么**：在 Wave C1 清理干净的内核底座上，一次性交付全部执行期护栏、低仪式体验与跨人/Plan-Only 入口（将薄路由直落 `kit/skills/pf-run.mjs (new)` 同步 `.agents/skills/pf-run.mjs (new)`，闭合 `scanDeadProdLibModules`/`checkOrphanScripts`/`checkLinks`/`checkEquip`/`subcommand-parity` 全部实盘门禁）。
- **不改什么**：保留 `flow` 全部原子子命令与 `flow ship` 并存；绝不在内核内建多宿主 Hook 方言表；不切外部目标仓默认 `thin-runtime` 与 3 级外部运行时定位（归 Wave D 叠加于本波次落盘的 `kit/skills/pf-run.mjs (new)` 之上）；不删 `cli-parity.mjs`/`subcommand-parity.mjs`（归 Wave D）。
- **本期不做**：不实施外部运行时下载/缓存定位（Wave D）；不实施多语 `SCC=0`、遥测 Diff 提案与多 CI 模板（Wave D）。
- **复用既有模块**：Wave B 的 `kit/skills/lib/repo-adapter.mjs (new)`、`kit/skills/lib/cli-envelope.mjs (new)`、`kit/skills/lib/command-spec.mjs (new)`、`kit/skills/lib/concurrency-radar.mjs`、`kit/skills/lib/worktree-dep-pool.mjs`。
- **架构基线关系**：严格遵循 `preflight-suite.mjs:575-576` 自包含红线（`kit/skills/` 绝不导入 `scripts/`）、`Plumbing -> Porcelain = 0`、`arch-rules`、`scanDeadProdLibModules`、`checkOrphanScripts`、`checkLinks` 与 `SCC = 0`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **套件内前移薄路由 `kit/skills/pf-run.mjs (new)` + 单一零宿主 `guard` + 精确 `.githooks/pre-commit`（闭合 3 项实盘门禁）**：
   - **薄路由直落套件 `kit/skills/pf-run.mjs (new)`（过 `checkEquip`/`collectManagedDirExtras`/`checkOrphanScripts`）**：Wave C2 率先落盘约 30 行的 `kit/skills/pf-run.mjs (new)`（随标准 `kit/skills/**` 清单经 `scripts/equip.mjs` 同步至 `.agents/skills/pf-run.mjs (new)`；同步核验 `scripts/equip.mjs:243` 对顶层单文件归入 `removedFiles` 不误标 `disabledSkills` 及 `scripts/lib/equip-upgrade.mjs` `collectManagedDirExtras` 兼容性；并在 `AGENTS.md`/`kit/skills/dev-flow/SKILL.md`/`references/version-control.md` 声明 `.agents/skills/pf-run.mjs (new)` 入口以通过 `checkOrphanScripts`）。支持 `guard` 子命令转发至 `kit/skills/lib/guard-check.mjs (new)` 及 `vendored` 技能脚本透传，Wave D 在同文件叠加 3 级外部锁版本运行时定位。
   - **零宿主纯仓态检查原语 `kit/skills/lib/guard-check.mjs (new)`（`inDegree >= 2` 过 `scanDeadProdLibModules`）**：由 `kit/skills/pf-run.mjs (new)` 与 `kit/skills/dev-flow/scripts/flow.mjs`（新增 `flow guard` 子命令并登记 `subcommand-meta.mjs` + `kit/skills/dev-flow/SKILL.md`）共同直接消费，支持 `--stage pre-write|pre-commit|pre-push|stop-check [--file <p>] [--once-per-head] [--json]`，统一返回 POSIX `exit 0`（放行）/ `2`（阻断 + stderr 唯一 `Next:`）与通用 JSON `{allowed, code, reason, next}`，绝不内建多宿主 Hook 方言表。
   - **精确 `.githooks/pre-commit`（`templates/githooks-pre-commit.sh (new)`，过 `checkLinks`）**：由真实 Git 钩子安装器 **`scripts/lib/equip-bootstrap.mjs:578` `installGitHooks`** 与 **`scripts/equip.mjs`** 装配，同步 `scripts/lib/survey-docs.mjs`、`review-helpers.mjs`、`artifact-executors.mjs`，并在 **`references/version-control.md` 与 `references/collaboration.md` 中字面路径引用 `templates/githooks-pre-commit.sh`**（满足 `scripts/dev/preflight-contracts.mjs:147-152` `checkLinks`）。仅拦受保护分支非放行提交（提示 `flow start --adopt-dirty`）与任意分支对 `do-not-edit` 已有归档的修改/删除；**明文放行** unborn `HEAD`、merge/rebase/cherry-pick/revert 态、非高风险 Case 1 纯文档与 `docs.releaseNotes` 新增文件、`PF_ALLOW_DIRECT_COMMIT=1` 及链式 `pre-commit.local`；遇 `.husky`/`lefthook`/非 `.githooks` 严格 `preserve`。

2. **自包含快照原语 `kit/skills/lib/snapshot-zip.mjs (new)`（保留 `scripts/zip.mjs` 薄重导出）+ `--adopt-dirty` + `flow ship` + `--use-current-workspace` + 低风险分支直通**：
   - **严守套件自包含与既有发布/升级链兼容**：将无第三方依赖的仓外 ZIP 快照核心下沉至 `kit/skills/lib/snapshot-zip.mjs (new)`；`kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs (new)` 仅相对导入同套件 `kit/skills/lib/snapshot-zip.mjs (new)`（守 `preflight-suite.mjs:575-576`），`scripts/backup.mjs` 单向复用 `kit/skills/lib/snapshot-zip.mjs (new)`；**`scripts/zip.mjs` 保留为薄重导出代理（转发 `readZip`、`stripCommonPrefix` 等全部导出）**，确保 `.github/workflows/release.yml:206`、`scripts/lib/equip-upgrade.mjs:27` 与 `scripts/lib/update-net.mjs:12` 100% 零破坏。
   - **`flow start --adopt-dirty`（`kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs (new)`）**：调 `snapshot-zip.mjs (new)` 打仓外快照 -> 建新隔离 worktree/sandbox 并迁入全部改动/未跟踪文件 -> 逐文件 SHA-256 核验字节一致 -> 仅确认无损后复位主仓至干净 `HEAD`（任一校验失败绝不清理主仓）。
   - **幂等 `flow ship`（`kit/skills/dev-flow/scripts/flow-ship.mjs (new)`）**：在 `kit/skills/lib/subcommand-meta.mjs` 与 `kit/skills/dev-flow/SKILL.md` 同步登记 `flow ship` 与 `flow guard`；先 `edit-gate --final` -> 先 `verify` -> 幂等归档/原子 commit -> 同树 6 维干净 `HEAD` 回执 -> 幂等 `submit`，中断修复后重跑无痛续接。
   - **`flow start --with-orient` 与双态 `flow start --use-current-workspace`**：`--with-orient` 建槽后一次返回定向信封；`--use-current-workspace` 通过 `resolveWorkspaceTopology(cwd)` 区分 **态 A（`host-worktree`：共享 `gitCommonDir`）** 直绑共享账本零套娃，与 **态 B（`isolated-clone`：独立 `.git`）** 经 `git-reconstructed` 建影子账本且回流验收只认 Git/PR 真源。
   - **低风险单人 Case 1–2 分支直通 + `worktreeEnv`**：无兄弟 worktree 并发冲突且未碰 `high-risk`/`CODEOWNERS`/公开契约的 Case 1–2 允许隔离特性分支直通（免新 Worktree 冷编译与 `flow explore`，往返 `<= 3` 步）；`worktree-dep-pool.mjs` 透传 `scopes[].worktreeEnv`。

3. **原生工具委托、显式 `surfaces`、条件双镜头、精细 2 轮停滞熔断与权威层级**：
   - `edit-gate-scope.mjs` 与 `govern-checks.mjs` 优先委托 `adapter.json` `scopes[].nativeCheckers`，统一 `edit-gate.mjs:304`/`review-gates.mjs:415`/`kit/skills/lib/profile.mjs`（695L）三处 `max-file-lines` 单源口径（含 Rust 测试块扣除与 `none`）。
   - 显式 `surfaces` 配对：`unit`（退出码 + 非空摘要）为默认一级表面，`ui`/`http`/`cli`/`data` 仅按 `adapter.json` `surfaces` 路径显式声明，无头环境支持附探针实证的 `--surface-blocked-reason`。
   - 同一次盲审条件双镜头（Case 1 免审；低风险 Case 2 仅镜头 A；Case >= 3/高风险/高 Churn/新公共抽象/依赖图变化展开镜头 B Deletion Test）；同 `HEAD` 干净实证免二次 `mechanicalPackSeen` 往返；`one-way` 收归单源（`workflow-policy.mjs`）。
   - `kit/skills/lib/review-stagnation.mjs (new)` 实现精细指纹 `(gateId | primaryFile | normalizedErrorSig)` 2 轮停滞熔断（错误数下降或 `diffSha` 推进绝不误熔断），`--reset-stagnation --hypothesis` 每任务限 1 次，3 轮耗尽转 `waiting_human`（exit 4）；`SKILL.md`、`templates/agents-project.md` 与同步生成的 `AGENTS.md` 写明权威层级。

4. **`flow start --delivery plan-only`、统一认领前门、PR 授权审计块与决策表 `kind` 列**：
   - **`flow start --delivery plan-only`**：唯一交付声明入口（`doc-plan approve` 只管单文档，消除 `planning: true` 死锁）；对 `git diff base..HEAD` **100% 变更文件**强检受管目录净度（禁 `docs/archive/**`/源码/CI/策略文件）与逐份 `audit + approved + Critique SHA`。
   - **统一认领前门 `flow start --issue N [--slice <key>] --with-orient`**：串联 Wave B 异步认领原语（`readPlanDocsFromGitRef` -> `BLOCKED_OPEN_PLAN_PR` -> `sliceKeyOf` & `planned_at` 三档漂移 -> 先抢远端 CAS + Step 5 回滚 -> 建槽/继承探索凭据 + `orient`），`flow claim --issue` 降为极薄别名。
   - **PR 顶部不可抑制授权审计块**（`pr-template-hydrate.mjs` + `kit/skills/lib/collab-render.mjs` [726L]）与 **决策表 `kind: business | technical` 列 + Critic 反核**（`pending-decisions.mjs` + `critique-rounds.mjs`）。

### 贴顶生产文件（`>= 750L`）防爆 800 行预算表

| 触达的贴顶文件 | 当前行数 | 防爆策略 | 目标行数 |
| --- | --- | --- | --- |
| `kit/skills/dev-review/scripts/review-empirical-state.mjs` / `review-empirical.mjs` | 797L / 789L | 删 `mechanicalPackSeen` 二次往返，停滞熔断落入 `review-stagnation.mjs (new)` | `< 770L` / `< 765L` |
| `kit/skills/lib/critique-rounds.mjs` | 789L | 决策表 `kind` 反核逻辑封装于 `pending-decisions.mjs`（256L），本文件仅 1 处调用 | `< 780L` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs` / `flow-lifecycle.mjs` | 787L / 778L | `flow ship` 独立落入 `flow-ship.mjs (new)` | `< 775L` / `< 770L` |
| `scripts/equip.mjs` | 784L | 薄路由随 `kit/skills/**` 自动同步（仅第 243 行加顶层单文件判断 1 行），`.githooks/pre-commit` 安装逻辑落入 `scripts/lib/equip-bootstrap.mjs`（680L） | `< 785L` |
| `kit/skills/dev-flow/scripts/flow-start-helpers.mjs` | 781L | `--adopt-dirty` 落 `flow-adopt-dirty.mjs (new)`，`--use-current-workspace`/`--delivery plan-only` 与前门编排拆至独立轻量函数 | `< 775L` |
| `kit/skills/lib/pr-template-hydrate.mjs` / `worktree-dep-pool.mjs` | 780L / 780L | PR 授权审计块封装于 `collab-render.mjs`（726L），`worktreeEnv` 读 `repo-adapter` | `< 775L` / `< 785L` |
| `kit/skills/lib/workflow-policy.mjs` | 760L | 单源 `one-way` 合并替代局部重复判断，净增 `<= 5` 行 | `< 765L` |

### 数据与状态变更

- 任务账本新增 `stagnation` 与 `workspaceTopology: 'managed-worktree' | 'host-worktree' | 'isolated-clone'`；决策表新增 `kind: business | technical` 列；目标仓 `.githooks/` 新增受管 `pre-commit`（遇 `.husky` `preserve`）且套件同步新增 `.agents/skills/pf-run.mjs (new)`。

### 异常、回退与安全边界

- `kit/skills/lib/snapshot-zip.mjs (new)` 仅使用 `node:*` 且位于 `kit/skills/lib/` 内，确保 `preflight-suite.mjs:575-576` 100% 绿灯；`scripts/zip.mjs` 保持薄重导出不破坏 `.github/workflows/release.yml:206`；`--adopt-dirty` 任一 SHA-256 校验失败绝不复位主仓。
- `installGitHooks`（`scripts/lib/equip-bootstrap.mjs:578`）探测到 `.husky`/`lefthook`/非 `.githooks` 时严格 `preserve`；`plan-only` PR 混入任何非规划文件即 100% 阻断。

### 实现顺序

1. 在 `scripts/dev/fixtures-guard-ergonomics-handoff.mjs (new)` 编写覆盖 `kit/skills/pf-run.mjs (new)` + `flow guard` + `.githooks/pre-commit`、`snapshot-zip.mjs (new)` + `scripts/zip.mjs` 薄重导出兼容 + `--adopt-dirty`、`flow ship`、`--use-current-workspace`、低风险分支直通、`flow start --delivery plan-only`、统一前门 `flow start --issue N --with-orient`、PR 授权审计块、决策表 `kind` 列、原生委托、`surfaces`、条件双镜头与精细 2 轮停滞熔断的正反 Red 用例。
2. 落盘 `kit/skills/lib/snapshot-zip.mjs (new)` 并重构 `scripts/backup.mjs` 单向复用、`scripts/zip.mjs` 保留薄重导出；落盘 `kit/skills/lib/guard-check.mjs (new)`、`kit/skills/pf-run.mjs (new)`、`templates/githooks-pre-commit.sh (new)` 并接入 `scripts/lib/equip-bootstrap.mjs:578` `installGitHooks`、`scripts/lib/equip-upgrade.mjs`、`scripts/equip.mjs`、`survey-docs.mjs`、`review-helpers.mjs`、`artifact-executors.mjs`、`references/version-control.md` 与 `references/collaboration.md`。
3. 落盘 `flow-ship.mjs (new)`、`flow-adopt-dirty.mjs (new)`、`flow guard`（同步 `kit/skills/lib/subcommand-meta.mjs` 与 `kit/skills/dev-flow/SKILL.md`）、`--with-orient`、`--use-current-workspace`、低风险分支直通、`worktreeEnv`、`--delivery plan-only` 与统一认领前门（`flow claim --issue` 降为薄别名）。
4. 落盘 `review-stagnation.mjs (new)`、原生委托、统一 `profile.mjs` 三处 `max-file-lines`、显式 `surfaces`、条件双镜头、去二次 `mechanicalPackSeen`、`one-way` 单源、PR 授权审计块（`collab-render.mjs` + `pr-template-hydrate.mjs`）、决策表 `kind` 列 + Critic 反核及 `SKILL.md`/`templates/agents-project.md`/`AGENTS.md` 权威层级。
5. 运行 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`，跑通全套仓库门禁与故障注入。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 将薄路由 `kit/skills/pf-run.mjs (new)` 放入套件单源目录（已选） | 随 `kit/skills/**` 清单同步为 `.agents/skills/pf-run.mjs (new)` 并与 `flow guard` 共同消费 `guard-check.mjs (new)`，Wave D 原地升级 3 级外部运行时 | 同步闭合跨波次前置倒置、`scanDeadProdLibModules`、`checkOrphanScripts`、`checkEquip` 与 `checkLinks` 五重门禁 | 永不孤立放进 `templates/` 造成未登记/无入度冲突 |
| 下沉 `kit/skills/lib/snapshot-zip.mjs (new)` 且保留 `scripts/zip.mjs` 为薄重导出代理（已选） | 保持 `kit/skills/` 100% 自包含，`scripts/backup.mjs` 单向依赖 `snapshot-zip.mjs (new)`，`scripts/zip.mjs` 转发全量导出 | 避免 `kit/` 反向引用 `scripts/`，同时保 `.github/workflows/release.yml:206`、`equip-upgrade.mjs:27`、`update-net.mjs:12` 零破坏 | 永不破坏 `scripts/zip.mjs` 既有导出契约 |
| 在 `scripts/lib/equip-bootstrap.mjs:578` `installGitHooks` 装配 `.githooks/pre-commit`（已选） | 与既有 `.githooks/pre-push` 及 `.husky` 探测冲突逻辑同源复用，并在 `references/version-control.md` 字面引用模板 | 避免误改不负责本地钩子安装的 `equip-ci.mjs`，并满足 `checkLinks` | 无 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/pf-run.mjs (new)`、`templates/githooks-pre-commit.sh (new)`、`kit/skills/lib/guard-check.mjs (new)`、`scripts/lib/equip-bootstrap.mjs`、`scripts/lib/equip-upgrade.mjs`、`scripts/equip.mjs`、`survey-docs.mjs`、`review-helpers.mjs`、`artifact-executors.mjs`、`references/version-control.md`、`references/collaboration.md` | 新增 / 修改 | 套件内薄路由 `pf-run.mjs`、零宿主 `guard` 与精确 `.githooks/pre-commit` 装配，字面引用模板过 `checkLinks` 并保 `checkEquip`/`checkOrphanScripts` 绿灯 | 本地 commit/push 拦截、套件装配与个人钩子 |
| `kit/skills/lib/snapshot-zip.mjs (new)`、`scripts/backup.mjs`、`scripts/zip.mjs`（薄重导出）、`kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs (new)` | 新增 / 修改 | 自包含仓外快照原语、保留 `scripts/zip.mjs` 全量重导出与 `--adopt-dirty` 原子自救 | 误改脏主仓自救、写前备份与发布/升级链 |
| `kit/skills/dev-flow/scripts/flow-ship.mjs (new)`、`flow.mjs`、`flow-start-helpers.mjs`、`flow-lifecycle*.mjs`、`flow-merge-claim.mjs`、`worktree-dep-pool.mjs`、`kit/skills/lib/subcommand-meta.mjs`、`kit/skills/dev-flow/SKILL.md` | 新增 / 修改 | 幂等 `flow ship`、`flow guard`（同步子命令元信息与技能文档）、`--with-orient`、`--use-current-workspace`、低风险分支直通、`worktreeEnv`、`--delivery plan-only` 与统一认领前门 | 日常交付、Swarm 与跨人异步认领 |
| `kit/skills/dev-edit/scripts/edit-gate*.mjs`、`kit/skills/lib/profile.mjs`、`govern-checks.mjs`、`review-*.mjs`、`review-stagnation.mjs (new)`、`pr-template-hydrate.mjs`、`kit/skills/lib/collab-render.mjs`、`pending-decisions.mjs`、`critique-rounds.mjs`、`workflow-policy.mjs`、`SKILL.md`、`templates/agents-project.md`、`AGENTS.md`、`scripts/dev/fixtures-guard-ergonomics-handoff.mjs (new)`、`scripts/dev/fixtures.mjs` | 新增 / 修改 | 原生委托、统一 `profile.mjs` `max-file-lines`、显式 `surfaces`、条件双镜头、精细停滞熔断、PR 授权审计块（`collab-render.mjs`）、决策表 `kind` 列、权威层级（同步 `AGENTS.md`）与功能域命名双向夹具 | 门禁、盲审、规划评审与契约文档 |

- **对外可见的变化**：新增薄路由 `.agents/skills/pf-run.mjs (new)`（含 `guard`）、`flow guard`、`.githooks/pre-commit`、`flow ship`、`flow start --with-orient`、`--adopt-dirty`、`--use-current-workspace`、`--delivery plan-only`、`--reset-stagnation --hypothesis`、`--surface-blocked-reason`；PR 顶部注入授权审计块；决策表增 `kind: business | technical` 列。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`；同步 `subcommand-meta.mjs`、`kit/skills/dev-flow/SKILL.md`、`AGENTS.md`、`references/version-control.md` 与 `references/collaboration.md`，确保新增命令注册入 `CommandSpec` 且通过 `cli-parity`/`subcommand-parity`/`exit-code-parity`/`checkLinks`/`checkOrphanScripts`/`scanDeadProdLibModules`。

## 五、冻结的验收标准

<!-- criteria:start -->
- [x] C1: 套件内薄路由 `kit/skills/pf-run.mjs (new)`、零宿主 `guard` 与精确 `.githooks/pre-commit` 落地且全门禁绿灯（对应总控 PRD `C5`）：`kit/skills/pf-run.mjs (new)` 经标准 `kit/skills/**` 清单同步为 `.agents/skills/pf-run.mjs (new)`（核验 `equip.mjs:243` 与 `equip-upgrade.mjs` `collectManagedDirExtras` 兼容），与 `flow guard` 共同消费 `guard-check.mjs (new)`（`inDegree >= 2` 过 `scanDeadProdLibModules` 与 `checkOrphanScripts`）；`guard-check.mjs (new)` 对 `pre-write|pre-commit|pre-push|stop-check` 统一返 POSIX `0/2` + 通用 JSON（零多宿主方言表）；`scripts/lib/equip-bootstrap.mjs:578` `installGitHooks` 与 `scripts/equip.mjs` 安全装配 `.githooks/pre-commit`（明文放行 unborn HEAD/merge/rebase/Case 1 纯文档/`docs.releaseNotes`/`PF_ALLOW_DIRECT_COMMIT=1`/`pre-commit.local`，遇 `.husky` 严格 `preserve`），同步 `survey-docs`/`review-helpers`/`artifact-executors`，并在 `references/version-control.md` 与 `references/collaboration.md` 字面路径引用 `templates/githooks-pre-commit.sh` 通过 `preflight-contracts.mjs:147-152` `checkLinks`。
- [x] C2: 自包含快照、强模型直通、弱模型自救与双态领养落地（对应总控 PRD `C5`）：`kit/skills/lib/snapshot-zip.mjs (new)` 由 `flow-adopt-dirty.mjs (new)` 与 `scripts/backup.mjs` 单向共用（100% 通过 `preflight-suite.mjs:575-576` 自包含校验）且 `scripts/zip.mjs` 保留为薄重导出代理（转发 `readZip`/`stripCommonPrefix` 等全部导出，保 `.github/workflows/release.yml:206`/`scripts/lib/equip-upgrade.mjs:27`/`scripts/lib/update-net.mjs:12` 零破坏）；`flow start --adopt-dirty` 经快照与逐文件 SHA-256 核验无损迁入后复位主仓（哈希不匹配绝不复位）；`flow ship` 与 `flow guard` 同步登记 `kit/skills/lib/subcommand-meta.mjs` 与 `kit/skills/dev-flow/SKILL.md`，`flow ship` 先 `edit-gate --final` -> 先 `verify` -> 幂等归档/原子 commit -> 同树 6 维干净回执 -> 幂等 `submit`；`flow start --with-orient` 一次返回定向信封；`flow start --use-current-workspace` 精准区分 `host-worktree` 与 `isolated-clone`；单人无冲突低风险 Case 1–2 分支直通（往返 `<= 3` 步）且 `worktree-dep-pool.mjs` 透传 `scopes[].worktreeEnv`。
- [x] C3: 原生委托、显式 `surfaces`、条件双镜头盲审与精细停滞熔断落地（对应总控 PRD `C5`）：`edit-gate`/`govern-checks` 优先委托 `nativeCheckers` 并统一 `edit-gate.mjs:304`/`review-gates.mjs:415`/`kit/skills/lib/profile.mjs` 三处 `max-file-lines`（含 Rust 扣除与 `none`）；`unit` 为一级表面，`ui`/`http`/`cli`/`data` 由 `adapter.json` 显式声明并支持附环境探针的 `--surface-blocked-reason`；同一次盲审条件展开镜头 A / 镜头 B，同 `HEAD` 免多余 `mechanicalPackSeen` 往返，`one-way` 收归单源；精细指纹 `(gateId | primaryFile | normalizedErrorSig)` 2 轮无收敛熔断（错误数下降不误熔断），`--reset-stagnation --hypothesis` 限 1 次，3 轮转 `waiting_human`（exit 4）；`SKILL.md`、`templates/agents-project.md` 与同步生成的 `AGENTS.md` 写明权威层级。
- [x] C4: `flow start --delivery plan-only`、统一认领前门、PR 授权审计块与决策表 `kind` 列落地（对应总控 PRD `C5`）：`flow start --delivery plan-only` 对 `git diff base..HEAD` 100% 变更文件强检受管目录净度与逐份 `audit + approved + Critique SHA`（消除 `planning: true` 死锁）；`flow start --issue N [--slice <key>] --with-orient` 成为跨人异步认领唯一前门（`flow claim --issue` 降为极薄别名）；前置授权直通 PR 顶部由 `pr-template-hydrate.mjs` + `kit/skills/lib/collab-render.mjs` 注入不可抑制授权审计块；结构化决策表含 `kind: business | technical` 列且 Critic 反核原 Issue 与 `preInit.openQuestions`。
- [x] C5: 新夹具以功能域命名 `scripts/dev/fixtures-guard-ergonomics-handoff.mjs (new)` 零触发 `PROCESS_ARTIFACT_FILENAME_RE`，全部触达生产文件严格 `<= 800` 行且 `SCC = 0`，运行 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .` 后，全套仓库门禁（`preflight`/`gap-coverage`/`fixtures`/`cli-parity`/`subcommand-parity`/`exit-code-parity`/`bench`/`equip --check`/`compose-agents --check`/`review`/`govern-audit`/`verify-injections --jobs 4`）全绿。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`。
- **高风险路径**：`kit/`、`scripts/lib/`、`templates/`、`SKILL.md`、`AGENTS.md`。
- **故障注入预演**：独立审查对 `flow-adopt-dirty.mjs (new)`（哈希失败仍清主仓）、`guard-check.mjs (new)`（受保护分支误放行或误拦 merge/unborn HEAD）、`flow start --delivery plan-only`（夹带代码文件误放行）、`flow-ship.mjs (new)`（未验提前 commit）与 `review-stagnation.mjs (new)` 执行故障注入，并跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- 已确认（Critic R1 拆分与补全）：由原合并版 Wave C 拆分独立形成本切片（`Wave C2`），修正 `.githooks/pre-commit` 安装器为 `scripts/lib/equip-bootstrap.mjs:578` `installGitHooks` + `scripts/equip.mjs`；新增 `kit/skills/lib/snapshot-zip.mjs (new)` 守死 `kit/skills/` 自包含红线。
- 已确认（Critic R2 退回闭环修订）：新夹具更名为 `scripts/dev/fixtures-guard-ergonomics-handoff.mjs (new)` 避开 `PROCESS_ARTIFACT_FILENAME_RE`（`c2`）；薄路由改为直落 `kit/skills/pf-run.mjs (new)`（与 `flow guard` 共消费 `guard-check.mjs (new)` 保 `inDegree >= 2`，并核验 `equip.mjs:243` 与 `equip-upgrade.mjs` 兼容）；纳入 `references/version-control.md` 与 `references/collaboration.md` 字面引用 `templates/githooks-pre-commit.sh` 过 `checkLinks`；补齐 `subcommand-meta.mjs`、`kit/skills/dev-flow/SKILL.md`、`AGENTS.md`、`profile.mjs`、`collab-render.mjs` 5 个 C5 硬联动文件；明示 `scripts/zip.mjs` 保留薄重导出保 `release.yml:206`/`equip-upgrade.mjs:27`/`update-net.mjs:12` 零破坏。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：按 C1–C5 完整交付套件内薄路由 `kit/skills/pf-run.mjs`、零宿主纯仓态守卫 `kit/skills/lib/guard-check.mjs`（与 `flow guard` 共享消费，`inDegree >= 2`）、`.githooks/pre-commit`（`templates/githooks-pre-commit.sh` + `equip-bootstrap.mjs:installGitHooks`，遇 `.husky`/`lefthook` 严格 `preserve`）、自包含快照原语 `kit/skills/lib/snapshot-zip.mjs`（`scripts/zip.mjs` 保留薄重导出）、原子自救 `kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs`、幂等交付 `kit/skills/dev-flow/scripts/flow-ship.mjs`（先 `edit-gate` -> 先 `verify` + `smoke` -> 原子提交 -> 同树 6 维干净回执 -> 幂等 `submit`）、低仪式启动编排 `kit/skills/dev-flow/scripts/flow-start-ergonomics.mjs`（`--with-orient`、双态 `--use-current-workspace`、单人低风险 Case 1–2 分支直通、`--delivery plan-only` 100% 净度与 Critique SHA 校验、`--issue N --slice` 统一认领前门及 `flow claim --issue` 极薄别名）、`worktreeEnv` 透传、原生 `nativeCheckers` 委托、三处统一 `max-file-lines`（含 Rust 测试块扣除与 `none`）、显式 `surfaces` 与 `--surface-blocked-reason`、条件双镜头与精细停滞熔断 `kit/skills/lib/review-stagnation.mjs`（2 轮熔断、1 次 `--reset-stagnation --hypothesis`、3 轮 `waiting_human` exit 4）、PR 顶部不可抑制授权审计块（`collab-render.mjs` + `pr-template-hydrate.mjs`）、结构化决策表 `kind: business | technical` 与 Critic 反核，以及双向功能域夹具 `scripts/dev/fixtures-guard-ergonomics-handoff.mjs`。
- **与草案的差异**：为严守贴顶文件预算（`flow-inspect.mjs <= 744L`、`review-gates.mjs <= 744L`），将低仪式启动编排与外部 PR 审查槽启动收拢至 `kit/skills/dev-flow/scripts/flow-start-ergonomics.mjs`（`flow-inspect.mjs` 实测 735L），并将条件双镜头规划函数 `evaluateReviewLensPlan` 置于 `kit/skills/lib/review-stagnation.mjs` 并由 `review-gates.mjs` 透传导出（`review-gates.mjs` 实测 737L）；同步将 `.agents/skills/pf-run.mjs` 纳入 `kit/skills/lib/tool-owned.mjs` 的 `TOOL_OWNED_PREFIXES`（保装套件前后 `codeFiles` 零漂移），并在 `ledger` 用 `planOnlyDelivery: true` 显式区分 `--delivery plan-only` 与历史 `--allow-plan-bootstrap`。
- **关联同步文件**：已同步 `.agents/skills/`（`equip.mjs . --check` 0）、`AGENTS.md`（`compose-agents.mjs . --check` 0）、`docs/TDD.md`、`docs/feature-map.json`、`references/version-control.md`、`references/collaboration.md`、`SKILL.md`、`kit/skills/dev-flow/SKILL.md`、`kit/skills/lib/subcommand-meta.mjs`、`kit/skills/lib/exit-codes.mjs`、`scripts/dev/cli-parity.mjs` 及 3 条同步换轨的既有故障注入条目（`I53`/`I158`/`I500`，棘轮保持 `628/628` 零增长）。
