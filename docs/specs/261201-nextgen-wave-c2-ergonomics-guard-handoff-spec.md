---
kind: spec
title: Wave C2 薄路由 Guard、自包含快照、强模型直通与 Plan-Only 统一前门
status: draft
tier: L3
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
branch: feat/nextgen-wave-c2-ergonomics-guard-handoff
owner: planner-nextgen-e14
plan_mode: autonomous
approved: false
implemented: false
plan_critique: pending
related_prd: ../prd/261201-nextgen-control-plane-prd.md
related_todo: ../todo/261201-nextgen-wave-c2-ergonomics-guard-handoff-todo.md
task_id: nextgen-wave-c2-ergonomics-guard-handoff
depends_on: [nextgen-wave-a-stability-fixes, nextgen-wave-b-adapter-aci-core, nextgen-wave-c1-visual-debloat-contracts]
high_risk_paths: [kit/, scripts/lib/, templates/, SKILL.md, AGENTS.md]
scope_files: [templates/pf-run.mjs, templates/githooks-pre-commit.sh, kit/skills/lib/guard-check.mjs, kit/skills/lib/snapshot-zip.mjs, kit/skills/dev-flow/scripts/flow-ship.mjs, kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs, kit/skills/lib/review-stagnation.mjs, scripts/lib/equip-bootstrap.mjs, scripts/equip.mjs, scripts/lib/survey-docs.mjs, scripts/lib/review-helpers.mjs, scripts/lib/artifact-executors.mjs, scripts/backup.mjs, scripts/zip.mjs, kit/skills/dev-flow/scripts/flow.mjs, kit/skills/dev-flow/scripts/flow-start-helpers.mjs, kit/skills/dev-flow/scripts/flow-lifecycle.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs, kit/skills/dev-flow/scripts/flow-merge-claim.mjs, kit/skills/lib/worktree-dep-pool.mjs, kit/skills/lib/concurrency-radar.mjs, kit/skills/lib/pr-template-hydrate.mjs, kit/skills/lib/pending-decisions.mjs, kit/skills/lib/critique-rounds.mjs, kit/skills/lib/workflow-policy.mjs, kit/skills/dev-edit/scripts/edit-gate.mjs, kit/skills/dev-edit/scripts/edit-gate-scope.mjs, kit/skills/dev-govern/scripts/govern-checks.mjs, kit/skills/dev-review/scripts/review-pack.mjs, kit/skills/dev-review/scripts/review-gates.mjs, kit/skills/dev-review/scripts/review-empirical.mjs, kit/skills/dev-review/scripts/review-empirical-state.mjs, kit/skills/dev-review/scripts/review-locks.mjs, SKILL.md, templates/agents-project.md, scripts/dev/fixtures-wave-c2-ergonomics.mjs, scripts/dev/fixtures.mjs]
---

# Wave C2 薄路由 Guard、自包含快照、强模型直通与 Plan-Only 统一前门 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（薄路由 `pf-run.mjs`+零宿主 `guard`、`.githooks/pre-commit`、自包含快照、`flow ship`/双态领养/Plan-Only 统一前门与自适应门禁；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / Issue / PR | `feat/nextgen-wave-c2-ergonomics-guard-handoff` / 未关联 / 未关联 |
| 负责人 / 内审状态 | planner-nextgen-e14 / `pending` |
| 规划态 | `autonomous`（前置依赖 Wave A、Wave B、Wave C1，认领总控 PRD `C5`） |
| 关联 PRD / Todo | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/todo/261201-nextgen-wave-c2-ergonomics-guard-handoff-todo.md` |

- **变更一句话**：前移落盘薄路由 `templates/pf-run.mjs (new)`（含零宿主 `guard` 与 vendored 转发）+ 精确 `.githooks/pre-commit`（经真实安装器 `scripts/lib/equip-bootstrap.mjs:578` `installGitHooks` 装配），下沉自包含 `kit/skills/lib/snapshot-zip.mjs (new)` 供 `flow-adopt-dirty.mjs (new)` 与 `scripts/backup.mjs` 单向共用，并上线幂等 `flow ship`、双态 `--use-current-workspace`、低风险分支直通、原生委托、条件双镜头、精细停滞熔断、`flow start --delivery plan-only` 与 `flow start --issue N --with-orient` 统一前门。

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
| `templates/pf-run.mjs (new)`、`kit/skills/lib/guard-check.mjs (new)`、`templates/githooks-pre-commit.sh (new)`、`scripts/lib/equip-bootstrap.mjs`（`installGitHooks`）、`scripts/equip.mjs`、`survey-docs.mjs`、`review-helpers.mjs`、`artifact-executors.mjs` | 新增 / 修改 | 前移薄路由 `pf-run.mjs`（`guard` + `vendored` 转发，Wave D 叠加外部 3 级运行时）与精确 `.githooks/pre-commit`（经 `equip-bootstrap.mjs:578` 安装，遇 `.husky` 严格 `preserve`） |
| `kit/skills/lib/snapshot-zip.mjs (new)`、`scripts/backup.mjs`、`scripts/zip.mjs`、`kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs (new)` | 新增 / 修改 | 下沉零依赖快照原语至 `kit/skills/lib/`，实现 `flow-adopt-dirty.mjs (new)` 套件 100% 自包含（守 `preflight-suite.mjs:575-576`），`scripts/backup.mjs` 单向复用 |
| `kit/skills/dev-flow/scripts/flow-ship.mjs (new)`、`flow.mjs`、`flow-start-helpers.mjs`、`flow-merge-claim.mjs`、`worktree-dep-pool.mjs` | 新增 / 修改 | 幂等 `flow ship`、`--with-orient`、双态 `--use-current-workspace`、低风险分支直通、`worktreeEnv`、`flow start --delivery plan-only` 与 `flow start --issue N --with-orient` 统一前门（`flow claim --issue` 极薄别名） |
| `kit/skills/dev-edit/scripts/edit-gate*.mjs`、`govern-checks.mjs`、`review-*.mjs`、`kit/skills/lib/review-stagnation.mjs (new)`、`pr-template-hydrate.mjs`、`pending-decisions.mjs`、`critique-rounds.mjs`、`SKILL.md`、`templates/agents-project.md` | 新增 / 修改 | 原生委托 + 统一 `max-file-lines` + 显式 `surfaces` + 条件双镜头 + 同 `HEAD` 免二次 `mechanicalPackSeen` + `one-way` 单源 + 精细 2 轮停滞熔断（3 轮 exit 4）+ PR 顶部授权审计块 + 决策表 `kind: business\|technical` 与 Critic 反核 + 权威层级 |

## 一、背景与边界声明

- **要改什么**：在 Wave C1 清理干净的内核底座上，一次性交付全部执行期护栏、低仪式体验与跨人/Plan-Only 入口（解决 R1 指出的 `pf-run.mjs` 前置倒置、真实钩子安装器定位与 `kit/skills/` 自包含红线三大阻塞）。
- **不改什么**：保留 `flow` 全部原子子命令与 `flow ship` 并存；绝不在内核内建多宿主 Hook 方言表；不切外部目标仓默认 `thin-runtime` 与 3 级外部运行时定位（归 Wave D 叠加于本波次落盘的 `templates/pf-run.mjs (new)` 之上）；不删 `cli-parity.mjs`/`subcommand-parity.mjs`（归 Wave D）。
- **本期不做**：不实施外部运行时下载/缓存定位（Wave D）；不实施多语 `SCC=0`、遥测 Diff 提案与多 CI 模板（Wave D）。
- **复用既有模块**：Wave B 的 `kit/skills/lib/repo-adapter.mjs (new)`、`kit/skills/lib/cli-envelope.mjs (new)`、`kit/skills/lib/command-spec.mjs (new)`、`kit/skills/lib/concurrency-radar.mjs`、`kit/skills/lib/worktree-dep-pool.mjs`。
- **架构基线关系**：严格遵循 `preflight-suite.mjs:575-576` 自包含红线（`kit/skills/` 绝不导入 `scripts/`）、`Plumbing -> Porcelain = 0`、`arch-rules` 与 `SCC = 0`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **前移薄路由 `templates/pf-run.mjs (new)` + 单一零宿主 `guard` + 精确 `.githooks/pre-commit`**：
   - **薄路由 `templates/pf-run.mjs (new)`**：Wave C2 率先落盘约 30 行的 `.agents/skills/pf-run.mjs (new)` 统一入口（支持 `guard` 子命令转发至 `kit/skills/lib/guard-check.mjs (new)` 以及 `vendored` 技能脚本透传，消除与 Wave D 的跨波次前置倒置；Wave D 再叠加 3 级外部锁版本运行时定位）。
   - **零宿主纯仓态检查原语 `kit/skills/lib/guard-check.mjs (new)`**：支持 `--stage pre-write|pre-commit|pre-push|stop-check [--file <p>] [--once-per-head] [--json]`，统一返回 POSIX `exit 0`（放行）/ `2`（阻断 + stderr 唯一 `Next:`）与通用 JSON `{allowed, code, reason, next}`，绝不内建多宿主 Hook 方言表。
   - **精确 `.githooks/pre-commit`（`templates/githooks-pre-commit.sh (new)`）**：由真实 Git 钩子安装器 **`scripts/lib/equip-bootstrap.mjs:578` `installGitHooks`** 与 **`scripts/equip.mjs`** 装配，并同步 `scripts/lib/survey-docs.mjs`、`review-helpers.mjs`、`artifact-executors.mjs`（绝不误指 `equip-ci.mjs`）。仅拦受保护分支非放行提交（提示 `flow start --adopt-dirty`）与任意分支对 `do-not-edit` 已有归档的修改/删除；**明文放行** unborn `HEAD`、merge/rebase/cherry-pick/revert 态、非高风险 Case 1 纯文档与 `docs.releaseNotes` 新增文件、`PF_ALLOW_DIRECT_COMMIT=1` 及链式 `pre-commit.local`；遇 `.husky`/`lefthook`/非 `.githooks` 严格 `preserve`。

2. **自包含快照原语 `kit/skills/lib/snapshot-zip.mjs (new)` + `--adopt-dirty` + `flow ship` + `--use-current-workspace` + 低风险分支直通**：
   - **严守套件自包含红线（`preflight-suite.mjs:575-576`）**：将无第三方依赖的仓外 ZIP 快照核心下沉至 `kit/skills/lib/snapshot-zip.mjs (new)`；`kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs (new)` 仅相对导入同套件 `kit/skills/lib/snapshot-zip.mjs (new)`，而 `scripts/backup.mjs` 与 `scripts/zip.mjs` 单向复用 `kit/skills/lib/snapshot-zip.mjs (new)`，100% 杜绝 `kit/` 反向引用 `scripts/`。
   - **`flow start --adopt-dirty`（`kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs (new)`）**：调 `snapshot-zip.mjs (new)` 打仓外快照 -> 建新隔离 worktree/sandbox 并迁入全部改动/未跟踪文件 -> 逐文件 SHA-256 核验字节一致 -> 仅确认无损后复位主仓至干净 `HEAD`（任一校验失败绝不清理主仓）。
   - **幂等 `flow ship`（`kit/skills/dev-flow/scripts/flow-ship.mjs (new)`）**：先 `edit-gate --final` -> 先 `verify` -> 幂等归档/原子 commit -> 同树 6 维干净 `HEAD` 回执 -> 幂等 `submit`，中断修复后重跑无痛续接。
   - **`flow start --with-orient` 与双态 `flow start --use-current-workspace`**：`--with-orient` 建槽后一次返回定向信封；`--use-current-workspace` 通过 `resolveWorkspaceTopology(cwd)` 区分 **态 A（`host-worktree`：共享 `gitCommonDir`）** 直绑共享账本零套娃，与 **态 B（`isolated-clone`：独立 `.git`）** 经 `git-reconstructed` 建影子账本且回流验收只认 Git/PR 真源。
   - **低风险单人 Case 1–2 分支直通 + `worktreeEnv`**：无兄弟 worktree 并发冲突且未碰 `high-risk`/`CODEOWNERS`/公开契约的 Case 1–2 允许隔离特性分支直通（免新 Worktree 冷编译与 `flow explore`，往返 `<= 3` 步）；`worktree-dep-pool.mjs` 透传 `scopes[].worktreeEnv`。

3. **原生工具委托、显式 `surfaces`、条件双镜头、精细 2 轮停滞熔断与权威层级**：
   - `edit-gate-scope.mjs` 与 `govern-checks.mjs` 优先委托 `adapter.json` `scopes[].nativeCheckers`，统一 `edit-gate.mjs:304`/`review-gates.mjs:415`/`profile.mjs` 三处 `max-file-lines` 单源口径（含 Rust 测试块扣除与 `none`）。
   - 显式 `surfaces` 配对：`unit`（退出码 + 非空摘要）为默认一级表面，`ui`/`http`/`cli`/`data` 仅按 `adapter.json` `surfaces` 路径显式声明，无头环境支持附探针实证的 `--surface-blocked-reason`。
   - 同一次盲审条件双镜头（Case 1 免审；低风险 Case 2 仅镜头 A；Case >= 3/高风险/高 Churn/新公共抽象/依赖图变化展开镜头 B Deletion Test）；同 `HEAD` 干净实证免二次 `mechanicalPackSeen` 往返；`one-way` 收归单源（`workflow-policy.mjs`）。
   - `kit/skills/lib/review-stagnation.mjs (new)` 实现精细指纹 `(gateId | primaryFile | normalizedErrorSig)` 2 轮停滞熔断（错误数下降或 `diffSha` 推进绝不误熔断），`--reset-stagnation --hypothesis` 每任务限 1 次，3 轮耗尽转 `waiting_human`（exit 4）；`SKILL.md` 与 `templates/agents-project.md` 写明权威层级。

4. **`flow start --delivery plan-only`、统一认领前门、PR 授权审计块与决策表 `kind` 列**：
   - **`flow start --delivery plan-only`**：唯一交付声明入口（`doc-plan approve` 只管单文档，消除 `planning: true` 死锁）；对 `git diff base..HEAD` **100% 变更文件**强检受管目录净度（禁 `docs/archive/**`/源码/CI/策略文件）与逐份 `audit + approved + Critique SHA`。
   - **统一认领前门 `flow start --issue N [--slice <key>] --with-orient`**：串联 Wave B 异步认领原语（`readPlanDocsFromGitRef` -> `BLOCKED_OPEN_PLAN_PR` -> `sliceKeyOf` & `planned_at` 三档漂移 -> 先抢远端 CAS + Step 5 回滚 -> 建槽/继承探索凭据 + `orient`），`flow claim --issue` 降为极薄别名。
   - **PR 顶部不可抑制授权审计块**（`pr-template-hydrate.mjs`）与 **决策表 `kind: business | technical` 列 + Critic 反核**（`pending-decisions.mjs` + `critique-rounds.mjs`）。

### 贴顶生产文件（`>= 750L`）防爆 800 行预算表

| 触达的贴顶文件 | 当前行数 | 防爆策略 | 目标行数 |
| --- | --- | --- | --- |
| `kit/skills/dev-review/scripts/review-empirical-state.mjs` / `review-empirical.mjs` | 797L / 789L | 删 `mechanicalPackSeen` 二次往返，停滞熔断落入 `review-stagnation.mjs (new)` | `< 770L` / `< 765L` |
| `kit/skills/lib/critique-rounds.mjs` | 789L | 决策表 `kind` 反核逻辑封装于 `pending-decisions.mjs`（256L），本文件仅 1 处调用 | `< 780L` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs` / `flow-lifecycle.mjs` | 787L / 778L | `flow ship` 独立落入 `flow-ship.mjs (new)` | `< 775L` / `< 770L` |
| `scripts/equip.mjs` | 784L | 薄路由 `pf-run.mjs` 与 `.githooks/pre-commit` 安装逻辑全部落入 `scripts/lib/equip-bootstrap.mjs`（681L） | `< 785L` |
| `kit/skills/dev-flow/scripts/flow-start-helpers.mjs` | 781L | `--adopt-dirty` 落 `flow-adopt-dirty.mjs (new)`，`--use-current-workspace`/`--delivery plan-only` 与前门编排拆至独立轻量函数 | `< 775L` |
| `kit/skills/lib/pr-template-hydrate.mjs` / `worktree-dep-pool.mjs` | 780L / 780L | PR 授权审计块复用 `collab-render.mjs`，`worktreeEnv` 读 `repo-adapter` | `< 775L` / `< 785L` |
| `kit/skills/lib/workflow-policy.mjs` | 760L | 单源 `one-way` 合并替代局部重复判断，净增 `<= 5` 行 | `< 765L` |

### 数据与状态变更

- 任务账本新增 `stagnation` 与 `workspaceTopology: 'managed-worktree' | 'host-worktree' | 'isolated-clone'`；决策表新增 `kind: business | technical` 列；目标仓 `.githooks/` 新增受管 `pre-commit`（遇 `.husky` `preserve`）与 `.agents/skills/pf-run.mjs (new)`。

### 异常、回退与安全边界

- `kit/skills/lib/snapshot-zip.mjs (new)` 仅使用 `node:*` 且位于 `kit/skills/lib/` 内，确保 `preflight-suite.mjs:575-576` 100% 绿灯；`--adopt-dirty` 任一 SHA-256 校验失败绝不复位主仓。
- `installGitHooks`（`scripts/lib/equip-bootstrap.mjs:578`）探测到 `.husky`/`lefthook`/非 `.githooks` 时严格 `preserve`；`plan-only` PR 混入任何非规划文件即 100% 阻断。

### 实现顺序

1. 在 `scripts/dev/fixtures-wave-c2-ergonomics.mjs (new)` 编写覆盖 `pf-run.mjs guard` + `.githooks/pre-commit`、`snapshot-zip.mjs (new)` + `--adopt-dirty`、`flow ship`、`--use-current-workspace`、低风险分支直通、`flow start --delivery plan-only`、统一前门 `flow start --issue N --with-orient`、PR 授权审计块、决策表 `kind` 列、原生委托、`surfaces`、条件双镜头与精细 2 轮停滞熔断的正反 Red 用例。
2. 落盘 `kit/skills/lib/snapshot-zip.mjs (new)` 并重构 `scripts/backup.mjs`/`scripts/zip.mjs` 单向复用；落盘 `kit/skills/lib/guard-check.mjs (new)`、`templates/pf-run.mjs (new)`、`templates/githooks-pre-commit.sh (new)` 并接入 `scripts/lib/equip-bootstrap.mjs:578` `installGitHooks`、`scripts/equip.mjs`、`survey-docs.mjs`、`review-helpers.mjs`、`artifact-executors.mjs`。
3. 落盘 `flow-ship.mjs (new)`、`flow-adopt-dirty.mjs (new)`、`--with-orient`、`--use-current-workspace`、低风险分支直通、`worktreeEnv`、`--delivery plan-only` 与统一认领前门（`flow claim --issue` 降为薄别名）。
4. 落盘 `review-stagnation.mjs (new)`、原生委托、统一 `max-file-lines`、显式 `surfaces`、条件双镜头、去二次 `mechanicalPackSeen`、`one-way` 单源、PR 授权审计块、决策表 `kind` 列 + Critic 反核及 `SKILL.md`/`templates/agents-project.md` 权威层级。
5. 运行 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`，跑通全套仓库门禁与故障注入。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 将薄路由 `templates/pf-run.mjs (new)` 前移至 Wave C2（已选） | Wave C2 先支持 `guard` + `vendored` 转发，Wave D 再叠加 3 级外部运行时定位 | 彻底消除 Wave C 依赖 Wave D `pf-run.mjs` 的跨波次前置倒置 | 无 |
| 下沉 `kit/skills/lib/snapshot-zip.mjs (new)` 供 `flow-adopt-dirty` 与 `scripts/backup.mjs` 单向共用（已选） | 保持 `kit/skills/` 100% 自包含，`scripts/` 单向依赖 `kit/skills/lib/` | 避免 `flow-adopt-dirty` 直接导入 `scripts/backup.mjs` 触发 `preflight-suite.mjs:575-576` 硬阻断 | 永不让 `kit/` 反向导入 `scripts/` |
| 在 `scripts/lib/equip-bootstrap.mjs:578` `installGitHooks` 装配 `.githooks/pre-commit`（已选） | 与既有 `.githooks/pre-push` 及 `.husky` 探测冲突逻辑同源复用 | 避免误改不负责本地钩子安装的 `equip-ci.mjs` | 无 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `templates/pf-run.mjs (new)`、`templates/githooks-pre-commit.sh (new)`、`kit/skills/lib/guard-check.mjs (new)`、`scripts/lib/equip-bootstrap.mjs`、`scripts/equip.mjs`、`survey-docs.mjs`、`review-helpers.mjs`、`artifact-executors.mjs` | 新增 / 修改 | 薄路由 `pf-run.mjs`、零宿主 `guard` 与精确 `.githooks/pre-commit` 装配 | 本地 commit/push 拦截与个人钩子 |
| `kit/skills/lib/snapshot-zip.mjs (new)`、`scripts/backup.mjs`、`scripts/zip.mjs`、`kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs (new)` | 新增 / 修改 | 自包含仓外快照原语与 `--adopt-dirty` 原子自救 | 误改脏主仓自救与写前备份 |
| `kit/skills/dev-flow/scripts/flow-ship.mjs (new)`、`flow.mjs`、`flow-start-helpers.mjs`、`flow-lifecycle*.mjs`、`flow-merge-claim.mjs`、`worktree-dep-pool.mjs` | 新增 / 修改 | 幂等 `flow ship`、`--with-orient`、`--use-current-workspace`、低风险分支直通、`worktreeEnv`、`--delivery plan-only` 与统一认领前门 | 日常交付、Swarm 与跨人异步认领 |
| `kit/skills/dev-edit/scripts/edit-gate*.mjs`、`govern-checks.mjs`、`review-*.mjs`、`review-stagnation.mjs (new)`、`pr-template-hydrate.mjs`、`pending-decisions.mjs`、`critique-rounds.mjs`、`workflow-policy.mjs`、`SKILL.md`、`templates/agents-project.md` | 新增 / 修改 | 原生委托、统一 `max-file-lines`、显式 `surfaces`、条件双镜头、精细停滞熔断、PR 授权审计块、决策表 `kind` 列与权威层级 | 门禁、盲审、规划评审与契约文档 |

- **对外可见的变化**：新增薄路由 `pf-run.mjs`（含 `guard`）、`.githooks/pre-commit`、`flow ship`、`flow start --with-orient`、`--adopt-dirty`、`--use-current-workspace`、`--delivery plan-only`、`--reset-stagnation --hypothesis`、`--surface-blocked-reason`；PR 顶部注入授权审计块；决策表增 `kind: business | technical` 列。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`；确保新增命令注册入 `CommandSpec` 且通过 `cli-parity`/`subcommand-parity`/`exit-code-parity`。

## 五、冻结的验收标准

<!-- criteria:start -->
- [ ] C1: 薄路由 `pf-run.mjs`、零宿主 `guard` 与精确 `.githooks/pre-commit` 落地（对应总控 PRD `C5`）：`templates/pf-run.mjs (new)` 支持 `guard` 与 `vendored` 转发；`guard-check.mjs (new)` 对 `pre-write|pre-commit|pre-push|stop-check` 统一返 POSIX `0/2` + 通用 JSON（零多宿主方言表）；`scripts/lib/equip-bootstrap.mjs:578` `installGitHooks` 与 `scripts/equip.mjs` 安全装配 `.githooks/pre-commit`（明文放行 unborn HEAD/merge/rebase/Case 1 纯文档/`docs.releaseNotes`/`PF_ALLOW_DIRECT_COMMIT=1`/`pre-commit.local`，遇 `.husky` 严格 `preserve`），同步 `survey-docs`/`review-helpers`/`artifact-executors`。
- [ ] C2: 自包含快照、强模型直通、弱模型自救与双态领养落地（对应总控 PRD `C5`）：`kit/skills/lib/snapshot-zip.mjs (new)` 由 `flow-adopt-dirty.mjs (new)` 与 `scripts/backup.mjs` 单向共用（100% 通过 `preflight-suite.mjs:575-576` 自包含校验）；`flow start --adopt-dirty` 经快照与逐文件 SHA-256 核验无损迁入后复位主仓（哈希不匹配绝不复位）；`flow ship` 先 `edit-gate --final` -> 先 `verify` -> 幂等归档/原子 commit -> 同树 6 维干净回执 -> 幂等 `submit`；`flow start --with-orient` 一次返回定向信封；`flow start --use-current-workspace` 精准区分 `host-worktree` 与 `isolated-clone`；单人无冲突低风险 Case 1–2 分支直通（往返 `<= 3` 步）且 `worktree-dep-pool.mjs` 透传 `scopes[].worktreeEnv`。
- [ ] C3: 原生委托、显式 `surfaces`、条件双镜头盲审与精细停滞熔断落地（对应总控 PRD `C5`）：`edit-gate`/`govern-checks` 优先委托 `nativeCheckers` 并统一三处 `max-file-lines`（含 Rust 扣除与 `none`）；`unit` 为一级表面，`ui`/`http`/`cli`/`data` 由 `adapter.json` 显式声明并支持附环境探针的 `--surface-blocked-reason`；同一次盲审条件展开镜头 A / 镜头 B，同 `HEAD` 免多余 `mechanicalPackSeen` 往返，`one-way` 收归单源；精细指纹 `(gateId | primaryFile | normalizedErrorSig)` 2 轮无收敛熔断（错误数下降不误熔断），`--reset-stagnation --hypothesis` 限 1 次，3 轮转 `waiting_human`（exit 4）；`SKILL.md` 与 `templates/agents-project.md` 写明权威层级。
- [ ] C4: `flow start --delivery plan-only`、统一认领前门、PR 授权审计块与决策表 `kind` 列落地（对应总控 PRD `C5`）：`flow start --delivery plan-only` 对 `git diff base..HEAD` 100% 变更文件强检受管目录净度与逐份 `audit + approved + Critique SHA`（消除 `planning: true` 死锁）；`flow start --issue N [--slice <key>] --with-orient` 成为跨人异步认领唯一前门（`flow claim --issue` 降为极薄别名）；前置授权直通 PR 顶部注入不可抑制授权审计块；结构化决策表含 `kind: business | technical` 列且 Critic 反核原 Issue 与 `preInit.openQuestions`。
- [ ] C5: 全部触达生产文件严格 `<= 800` 行且 `SCC = 0`，运行 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .` 后，全套仓库门禁（`preflight`/`gap-coverage`/`fixtures`/`cli-parity`/`subcommand-parity`/`exit-code-parity`/`bench`/`equip --check`/`compose-agents --check`/`review`/`govern-audit`/`verify-injections --jobs 4`）全绿。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`。
- **高风险路径**：`kit/`、`scripts/lib/`、`templates/`、`SKILL.md`、`AGENTS.md`。
- **故障注入预演**：独立审查对 `flow-adopt-dirty.mjs (new)`（哈希失败仍清主仓）、`guard-check.mjs (new)`（受保护分支误放行或误拦 merge/unborn HEAD）、`flow start --delivery plan-only`（夹带代码文件误放行）、`flow-ship.mjs (new)`（未验提前 commit）与 `review-stagnation.mjs (new)` 执行故障注入，并跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- 已确认（Critic R1 拆分与补全）：由原合并版 Wave C 拆分独立形成本切片（`Wave C2`），前移落盘 `templates/pf-run.mjs (new)` 消除与 Wave D 前置倒置；修正 `.githooks/pre-commit` 安装器为 `scripts/lib/equip-bootstrap.mjs:578` `installGitHooks` + `scripts/equip.mjs`；新增 `kit/skills/lib/snapshot-zip.mjs (new)` 守死 `kit/skills/` 自包含红线。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：待实现阶段补齐
- **与草案的差异**：待实现阶段补齐
- **关联同步文件**：待实现阶段补齐
