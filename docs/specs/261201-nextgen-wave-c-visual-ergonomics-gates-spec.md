---
kind: spec
title: Wave C Visual 翻转、零宿主 Guard、双态领养、Plan-Only 入口与结构防腐
status: draft
tier: L3
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
branch: feat/nextgen-wave-c-visual-ergonomics-gates
owner: planner-nextgen-e14
plan_mode: autonomous
approved: false
implemented: false
plan_critique: pending
related_prd: ../prd/261201-nextgen-control-plane-prd.md
related_todo: ../todo/261201-nextgen-wave-c-visual-ergonomics-gates-todo.md
task_id: nextgen-wave-c-visual-ergonomics-gates
depends_on: [nextgen-wave-a-stability-fixes, nextgen-wave-b-adapter-aci-core]
high_risk_paths: [kit/, scripts/lib/, templates/, SKILL.md, AGENTS.md, scripts/dev/preflight.mjs]
scope_files: [kit/skills/lib/visual-viewmodel.mjs, kit/skills/lib/visual-html.mjs, kit/skills/lib/visual-brief.mjs, kit/skills/lib/visual-brief-store.mjs, kit/skills/lib/visual-brief-doc-extract.mjs, kit/skills/lib/visual-geometry-check.mjs, kit/skills/lib/visual-layout.mjs, kit/skills/lib/visual-layout-charts.mjs, kit/skills/lib/visual-layout-diagrams.mjs, kit/skills/lib/visual-render.mjs, kit/skills/lib/visual-render-client.mjs, kit/skills/lib/visual-render-svg.mjs, kit/skills/lib/visual-router.mjs, kit/skills/lib/visual-semantics.mjs, kit/skills/lib/static-evidence.mjs, kit/skills/lib/static-evidence-erd.mjs, kit/skills/lib/static-evidence-extractors.mjs, kit/skills/lib/architecture-map.mjs, kit/skills/lib/architecture-map-verify.mjs, kit/skills/dev-flow/scripts/flow-ship.mjs, kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs, kit/skills/lib/guard-check.mjs, kit/skills/lib/toml-lite.mjs, kit/skills/lib/review-stagnation.mjs, kit/skills/lib/worktree-deps.mjs, templates/githooks-pre-commit.sh, kit/skills/dev-flow/scripts/worktree-deps.mjs, kit/skills/dev-flow/scripts/flow.mjs, kit/skills/dev-flow/scripts/flow-start-helpers.mjs, kit/skills/dev-flow/scripts/flow-lifecycle.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs, kit/skills/dev-flow/scripts/flow-cleanup.mjs, kit/skills/dev-flow/scripts/flow-next.mjs, kit/skills/dev-flow/scripts/flow-merge-claim.mjs, kit/skills/dev-flow/scripts/flow-sandbox.mjs, kit/skills/dev-flow/scripts/flow-intake.mjs, kit/skills/dev-explore/scripts/doc-locate.mjs, kit/skills/dev-explore/scripts/repo-map.mjs, kit/skills/dev-plan/scripts/doc-plan.mjs, kit/skills/dev-plan/scripts/doc-plan-ops.mjs, kit/skills/dev-plan/scripts/doc-plan-brief.mjs, kit/skills/lib/doc-plan-clarify.mjs, kit/skills/lib/plan-next.mjs, kit/skills/lib/gate-receipt.mjs, kit/skills/lib/workflow-helpers.mjs, kit/skills/lib/static-analyzer.mjs, kit/skills/lib/feature-map.mjs, kit/skills/lib/worktree-dep-pool.mjs, kit/skills/lib/concurrency-radar.mjs, kit/skills/lib/git-fast.mjs, kit/skills/lib/static-gates-lexer.mjs, kit/skills/lib/pr-template-hydrate.mjs, kit/skills/dev-edit/scripts/edit-gate.mjs, kit/skills/dev-edit/scripts/edit-gate-scope.mjs, kit/skills/dev-govern/scripts/govern-audit.mjs, kit/skills/dev-govern/scripts/govern-checks.mjs, kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs, kit/skills/dev-verify-tools/scripts/verify-tools.mjs, kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs, kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs, kit/skills/dev-review/scripts/review-pack.mjs, kit/skills/dev-review/scripts/review-gates.mjs, kit/skills/dev-review/scripts/review-empirical.mjs, kit/skills/dev-review/scripts/review-empirical-state.mjs, kit/skills/dev-review/scripts/review-locks.mjs, kit/skills/lib/exit-codes.mjs, kit/skills/lib/issue-quality.mjs, kit/skills/lib/doc-substantive.mjs, kit/skills/lib/intake-triage.mjs, kit/skills/lib/pending-decisions.mjs, kit/skills/lib/doc-shape.mjs, kit/skills/lib/doc-graph.mjs, kit/skills/lib/docs.mjs, kit/skills/lib/critique-rounds.mjs, kit/skills/dev-iterate/scripts/iterate.mjs, kit/skills/dev-iterate/scripts/iterate-cycle.mjs, kit/skills/dev-iterate/scripts/iterate-plan.mjs, scripts/equip-ci.mjs, scripts/lib/survey-docs.mjs, scripts/dev/preflight-kernel-parity.mjs, SKILL.md, templates/agents-project.md]
---

# Wave C Visual 翻转、零宿主 Guard、双态领养、Plan-Only 入口与结构防腐 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（Visual 架构翻转、零宿主 `guard`+`pre-commit`、双态工作区领养、Plan-Only 入口、全量 `CommandSpec` 收口与结构防腐门禁；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / Issue / PR | `feat/nextgen-wave-c-visual-ergonomics-gates` / 未关联 / 未关联 |
| 负责人 / 内审状态 | planner-nextgen-e14 / `pending` |
| 规划态 | `autonomous`（前置依赖 Wave A、Wave B，认领总控 PRD `C4`、`C5`） |
| 关联 PRD / Todo | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/todo/261201-nextgen-wave-c-visual-ergonomics-gates-todo.md` |

- **变更一句话**：将 17 文件 / 8,601L Visual 层翻转为 `<= 5` 文件 / `<= 1,800L` 单向只读 `VisualViewModel v1` 并取消入库 HTML（根治 `P1-5`）；上线幂等 `flow ship`、`--adopt-dirty`、`--use-current-workspace` 双态领养、单一零宿主 `pf-run.mjs guard` + 精确 `.githooks/pre-commit`、`flow start --delivery plan-only` 与 `flow start --issue N --with-orient` 统一前门；开闸 `Plumbing -> Porcelain = 0` 等结构防腐门禁、迁完剩余 4 套 CLI 与 75 存量码，并清退 5 类官僚正则与空壳测试生成。

## 系统变更全景

```mermaid
flowchart LR
  VM["Visual只读模型"] --> Html["按需仓外渲染"]
  Guard["零宿主Guard钩子"] --> Flow["直通与双态领养"]
  Plan["PlanOnly与前门"] --> Flow
  Parity["结构防腐与4CLI"] --> Gate["原生委托与双镜头"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/visual-viewmodel.mjs (new)`、`kit/skills/lib/visual-html.mjs (new)`（替换/裁撤 17 份旧 Visual/静态副图/入库 HTML） | 新增 / 重构 / 删除 | 单向只读 `VisualViewModel v1`（2+1 真实数据图 + 严格单调状态根治 `P1-5`），压至 `<= 5` 文件 / `<= 1,800L`，核心流转文件零 import |
| `kit/skills/dev-flow/scripts/flow-ship.mjs (new)`、`flow-adopt-dirty.mjs (new)`、`flow-start-helpers.mjs`、`worktree-dep-pool.mjs` | 新增 / 修改 | 幂等 `flow ship`、`--with-orient`、`--adopt-dirty`、低风险分支直通、`worktreeEnv`、增补 ⑦ `--use-current-workspace` 双态领养（`host-worktree` vs `isolated-clone`） |
| `kit/skills/lib/guard-check.mjs (new)`、`templates/githooks-pre-commit.sh (new)`、`scripts/equip-ci.mjs` | 新增 / 修改 | 增补 ⑧：单一零宿主纯仓态原语 `pf-run.mjs guard --stage pre-write\|pre-commit\|pre-push\|stop-check`（POSIX `0/2` + JSON）与精确 `.githooks/pre-commit`（遇 `.husky` 严格 `preserve`） |
| `scripts/dev/preflight-kernel-parity.mjs`、`kit/skills/lib/toml-lite.mjs (new)`、`git-fast.mjs`、`static-gates-lexer.mjs`、`doc-plan.mjs`、`edit-gate.mjs`、`govern-audit.mjs`、`verify-tools.mjs`、`exit-codes.mjs` | 新增 / 修改 | 增补 ⑨：`Plumbing -> Porcelain = 0`/扇出/反伪拆分棘轮（纯数据表豁免 800L）、`git-fast === git-cli`、单一 `[section]` 感知 `toml-lite.mjs (new)`、行级薄兜底 `static-gates-lexer.mjs`、迁完其余 4 套 CLI 至 `CommandSpec` 并收口 75 存量未入册 `BLOCKED_*` |
| `flow-start-helpers.mjs`、`flow-merge-claim.mjs`、`pr-template-hydrate.mjs`、`pending-decisions.mjs`、`critique-rounds.mjs` | 修改 | 增补 ⑩：`flow start --delivery plan-only`（全 diff 100% 净度+审核快通）、`flow start --issue N --with-orient` 统一前门（`flow claim --issue` 极薄别名）、PR 顶部不可抑制授权审计块、决策表 `kind: business\|technical` 列与 Critic 反核 |
| `review-stagnation.mjs (new)`、`review-*.mjs`、`kit/skills/lib/worktree-deps.mjs (new)`、`issue-quality.mjs`、`doc-substantive.mjs`、`intake-triage.mjs`、`flow-sandbox.mjs`、`iterate*.mjs` | 新增 / 修改 / 迁移 | 原生委托 + 统一 `max-file-lines` + 显式 `surfaces` + 条件双镜头 + 精细 2 轮停滞熔断 + 迁 `worktree-deps.mjs` 入 `lib/` + 砍 5 类官僚正则与空壳测试生成 |

## 一、背景与边界声明

- **要改什么**：完成 Visual 层单向只读翻转、强弱模型分级主干（低风险直通 + 高风险条件双镜头 + 精细停滞熔断）、增补 ⑦–⑩（双态工作区领养、零宿主 `guard`+`pre-commit`、结构防腐门禁与 4 套 CLI 全迁、Plan-Only 声明入口与统一认领前门）以及官僚正则清退。
- **不改什么**：保留 `kit/skills/lib/feature-map*.mjs`（诚实标环不砍环）；保留 `flow` 全部原子子命令；保留供应链拦截、六锁与两阶段故障注入；绝不在产品层内建多宿主 Hook 方言表；不切换 `equip.mjs` 默认分发形态（归 Wave D）。
- **本期不做**：不实施默认薄发现桩与外部锁版本运行时（归 Wave D）；不删除 `cli-parity.mjs`/`subcommand-parity.mjs`（归 Wave D 在 6 套 CLI 全迁验收后整文件删除）。
- **复用既有模块**：Wave B 的 `kit/skills/lib/repo-adapter.mjs (new)`、`kit/skills/lib/cli-envelope.mjs (new)`、`kit/skills/lib/command-spec.mjs (new)`、`kit/skills/lib/signals.mjs`，以及 `scripts/backup.mjs`、`kit/skills/lib/concurrency-radar.mjs`、`kit/skills/lib/worktree-dep-pool.mjs`。
- **架构基线关系**：严格遵循 `arch-rules`、`SCC = 0` 与本波次开闸的 `Plumbing -> Porcelain = 0`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **Visual Studio 翻转单向只读 `VisualViewModel v1`（决策 `2A`，根治 `P1-5`）**：
   - 将 17 文件 / 8,601L 压降至 `<= 5` 文件 / `<= 1,800L`（`kit/skills/lib/visual-viewmodel.mjs (new)`、`kit/skills/lib/visual-html.mjs (new)` 及精简后的 `visual-brief.mjs`/`visual-brief-store.mjs`），仅保留 **2+1 真实数据视图**（域-模块 4 态依赖图、变更蓝图决策卡、Git Churn 热点树），离线 `file://` 可读与 `locale` i18n。
   - 严格单调状态优先级：`merged/cleaned > in_review/submitted/local-ready > implementing/started/verified/finalized > approved > stale（仅未批准规划态）> confirmed > draft`，彻底根治 `P1-5`。
   - 删除 `BLOCKED_ARCHITECTURE_MAP_DRIFT` 与入库 `docs/architecture-map.html` 写盘；10+ 核心流转文件（`doc-locate.mjs`、`repo-map.mjs`、`flow-cleanup.mjs`、`flow-lifecycle-finalize.mjs`、`flow-lifecycle-hooks.mjs`、`flow-next.mjs`、`doc-plan-ops.mjs`、`doc-plan.mjs`、`doc-plan-clarify.mjs`、`plan-next.mjs`、`gate-receipt.mjs`）零导入 `visual-*` 与 `architecture-map*`。

2. **增补 ⑦ 双态 Host-Workspace Adoption + 幂等 `flow ship` + `--adopt-dirty` + 低风险直通**：
   - **`flow start --use-current-workspace`**：新增 `resolveWorkspaceTopology(cwd)` 自动识别 **态 A（`host-worktree`：共享 `gitCommonDir` 的原生工作树）**——直绑共享账本零嵌套 worktree，与 **态 B（`isolated-clone`：独立 `.git` 克隆）**——基于 Wave B 的 `git-reconstructed` 凭 Git 托管真源在克隆内建影子账本，回流审查与 CI 一律只认 Git/PR 真源。
   - **幂等 `flow ship`（`kit/skills/dev-flow/scripts/flow-ship.mjs (new)`）**：先 `edit-gate --final` -> 先 `verify` -> 幂等归档/原子 commit -> 同树 6 维干净 `HEAD` 回执 -> 幂等 `submit`，中断重跑零重复 commit。
   - **`flow start --with-orient` 与 `flow start --adopt-dirty`（`kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs (new)`）**：`--adopt-dirty` 走 `backup.mjs` 快照 -> 迁入新槽 -> 逐文件 SHA-256 核验 -> 仅确认无损后复位主仓。
   - **低风险 Case 1–2 分支直通 + `worktreeEnv`**：单人无并发冲突低风险 Case 1–2 允许隔离特性分支直通（免新 Worktree 冷编译与 `flow explore`，往返 `<= 3` 步），`worktree-dep-pool.mjs` 透传 `scopes[].worktreeEnv`。

3. **增补 ⑧ 单一零宿主原语 `pf-run.mjs guard` + 精确 `.githooks/pre-commit`**：
   - 在 `kit/skills/lib/guard-check.mjs (new)` 实现 100% 宿主无关纯仓态检查原语（由 `pf-run.mjs guard` 与 vendor 入口共用，绝不内建多宿主 Hook 方言表）：
     - 支持 `--stage pre-write|pre-commit|pre-push|stop-check [--file <p>] [--once-per-head] [--json]`；
     - 统一返回 POSIX `exit 0`（放行）/ `2`（阻断 + stderr 唯一 `Next:`）与通用 JSON `{allowed, code, reason, next}`。
   - 新增 `templates/githooks-pre-commit.sh (new)` 并由 `scripts/equip-ci.mjs` 装配（遇 `.husky`/`lefthook`/非 `.githooks` 严格 `preserve`）：仅拦受保护分支非放行提交（提示 `flow start --adopt-dirty`）与任意分支对 `do-not-edit` 已有归档的修改/删除；**明文放行** unborn `HEAD`、merge/rebase/cherry-pick/revert 态、非高风险 Case 1 纯文档与 `docs.releaseNotes` 新增文件、`PF_ALLOW_DIRECT_COMMIT=1` 及链式 `pre-commit.local`。

4. **增补 ⑨ 零新解析器结构防腐门禁 + 剩余 4 套 CLI 迁移 + 75 存量码收口**：
   - 在 `scripts/dev/preflight-kernel-parity.mjs` 复用已有 import 扫描开闸三项结构门禁：（1）`Plumbing -> Porcelain = 0`（底层 `lib/` 绝不反向导入上层命令脚本）、（2）模块扇出上限、（3）反 `-helpers`/`-ops`/`-state` 伪拆分棘轮（同时明确纯数据声明表豁免 800L 硬切分）。
   - 补 `kit/skills/lib/git-fast.mjs` 与 `git` CLI 的 `git-fast === git-cli` 等价契约回归断言；抽出单一 `[section]` 感知 `kit/skills/lib/toml-lite.mjs (new)` 供 `survey-ecosystem.mjs`/Cargo/pyproject 共用；将 `kit/skills/lib/static-gates-lexer.mjs` 定位收口为行级 AI 越权薄兜底。
   - 完成剩余 4 套 CLI（`doc-plan.mjs`、`edit-gate.mjs`、`govern-audit.mjs`、`verify-tools.mjs`）向 `CommandSpec` + 闭集 `emitBlock()` 迁移，并把全仓存量 75 个未入册 `BLOCKED_*` 全部收口登记至 `exit-codes.mjs`（使 Wave D 可安全删除事后警察脚本）。

5. **增补 ⑩ `flow start --delivery plan-only`、统一认领前门、PR 授权审计块与决策表 `kind` 列**：
   - **`flow start --delivery plan-only` 唯一声明入口**：彻底解耦 `doc-plan approve`（只批单文档，消除 `planning: true` 死锁与 1:N 账本归属冲突）；`plan-only` PR 对 `git diff base..HEAD` **100% 变更文件**强检受管目录净度（禁 `docs/archive/**`/源码/CI/策略文件）与逐份 `audit + approved + Critique SHA`。
   - **统一认领前门 `flow start --issue N [--slice <key>] --with-orient`**：串联 Wave B 异步认领原语（`readPlanDocsFromGitRef` -> 探测 `BLOCKED_OPEN_PLAN_PR` -> `sliceKeyOf` & `planned_at` 三档漂移 -> 先抢远端 CAS + Step 5 补偿 -> 建槽/继承探索凭据 + 同步 `orient`），将 `flow claim --issue` 降为极薄别名。
   - **PR 顶部不可抑制授权审计块**：在 `pr-template-hydrate.mjs` 为前置授权直通 PR 强制注入不可抑制的授权审计摘要（通道类型、`authGrant` 摘要、`userQuote` 与受控范围）。
   - **决策表 `kind: business | technical` 列与 Critic 反核**：`pending-decisions.mjs` 与规划模板为结构化决策表新增 `kind` 列——`autonomous` 仅自动拍板 `technical`，`business` 必停问；Critic 自动反核原 Issue 与 `preInit.openQuestions` 防技术伪装业务。

6. **原生工具委托、显式 `surfaces`、条件双镜头、精细 2 轮停滞熔断与去 5 类官僚正则**：
   - `edit-gate`/`govern-checks` 优先委托 `nativeCheckers` + 统一三处 `max-file-lines`（含 Rust 扣除与 `none`）；显式 `surfaces`（`unit` 一级 + `--surface-blocked-reason`）；同一次盲审条件展开镜头 A / 镜头 B；同 `HEAD` 免多余 `mechanicalPackSeen` 往返；`one-way` 单源 + 迁 `worktree-deps.mjs` 入 `kit/skills/lib/worktree-deps.mjs (new)`；`kit/skills/lib/review-stagnation.mjs (new)` 精细指纹 2 轮停滞熔断（`--reset-stagnation --hypothesis` 限 1 次）与 3 轮转 `waiting_human`（exit 4）；在 `SKILL.md`/`templates/agents-project.md` 写明权威层级。
   - 砍 `issue-quality.mjs` 5 段正则与 `flow-sandbox.mjs:376-420` 工单合成器、砍 `doc-substantive.mjs` 反引号计数、砍 `flow-sandbox.mjs:748-755` Case 3 事后补 Todo、`intake-triage.mjs` 相似度降级为提示、砍 `dev-iterate` 空壳测试生成并打通 `run -> cycle`。

### 贴顶生产文件（`>= 750L`）防爆 800 行预算表

| 触达的贴顶文件 | 当前行数 | 防爆策略 | 目标行数 |
| --- | --- | --- | --- |
| `kit/skills/dev-review/scripts/review-empirical-state.mjs` / `review-empirical.mjs` | 797L / 789L | 删 `mechanicalPackSeen` 二次往返，停滞熔断落入 `review-stagnation.mjs (new)` | `< 770L` / `< 765L` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 794L | 删除 `architecture-map` 与 `visual-brief` 耦合（大幅净删） | `< 740L` |
| `kit/skills/lib/docs.mjs` / `kit/skills/lib/critique-rounds.mjs` | 791L / 789L | 删 `doc-substantive` 依赖，Critic 反核逻辑精简封装 | `< 775L` / `< 775L` |
| `kit/skills/dev-plan/scripts/doc-plan.mjs` / `doc-plan-ops.mjs` | 787L / 785L | 迁 `CommandSpec` + 删 `visual-brief` 自动耦合（净删） | `< 750L` / `< 755L` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs` / `flow-lifecycle.mjs` | 787L / 778L | `flow ship` 落入 `flow-ship.mjs (new)` | `< 775L` / `< 770L` |
| `kit/skills/dev-flow/scripts/flow-sandbox.mjs` | 785L | 删 `synthesizeIssueBodyFromDiff`（L376–420）与 Case 3 补 Todo（L748–755） | `< 725L` |
| `kit/skills/dev-flow/scripts/flow-start-helpers.mjs` | 781L | `--adopt-dirty` 落 `flow-adopt-dirty.mjs (new)`，`--use-current-workspace`/`--delivery plan-only` 复用独立子模块 | `< 775L` |
| `kit/skills/lib/pr-template-hydrate.mjs` / `worktree-dep-pool.mjs` | 780L / 780L | PR 授权审计块复用 `collab-render.mjs`，`worktreeEnv` 读 `repo-adapter` | `< 775L` / `< 785L` |
| `kit/skills/lib/static-analyzer.mjs` / `kit/skills/dev-verify-tools/scripts/verify-tools.mjs` | 764L / 763L | 解除旧 `static-evidence`/入库 HTML 耦合 + 迁 `CommandSpec`（净删） | `< 735L` / `< 730L` |
| `kit/skills/lib/feature-map.mjs` | 750L | 保持诚实标环不砍环，改动极小 | `< 755L` |

### 数据与状态变更

- 新增仓外 `VisualViewModel v1` JSON（不再向 Git 写 `docs/architecture-map.html`）；任务账本新增 `stagnation` 与 `workspaceTopology: 'managed-worktree' | 'host-worktree' | 'isolated-clone'`；决策表新增 `kind: business | technical` 列。

### 异常、回退与安全边界

- `--adopt-dirty` 任一文件 SHA-256 核验失败绝不清理主仓；`.githooks/pre-commit` 遇 `.husky`/`lefthook` 严格 `preserve` 不覆盖用户钩子；`plan-only` PR 哪怕夹带 1 个 `docs/archive/**` 或业务代码文件即 100% 阻断。
- 同步按 Wave A 换轨规则在同 PR 注销被删/合源旧 Visual 与正则模块对应的 `injections-data-*.mjs` 条目并补等价契约测试。

### 实现顺序

1. 在 `scripts/dev/fixtures-wave-c-visual-ergonomics.mjs (new)` 编写覆盖 Visual 翻转（`P1-5`）、零 import、`flow ship`、`--adopt-dirty`、`--use-current-workspace`、`pf-run.mjs guard` + `.githooks/pre-commit`、`flow start --delivery plan-only`、统一前门 `flow start --issue N --with-orient`、PR 授权审计块、决策表 `kind` 列、原生委托、双镜头、停滞熔断、去官僚正则与 `git-fast === git-cli` 的正反 Red 用例。
2. 落盘 `visual-viewmodel.mjs (new)` 与 `visual-html.mjs (new)`，裁撤旧 Visual/入库 HTML 并清零 10+ 核心流转文件导入。
3. 落盘 `guard-check.mjs (new)`、`templates/githooks-pre-commit.sh (new)`、`flow-ship.mjs (new)`、`flow-adopt-dirty.mjs (new)`、`--use-current-workspace`、`--delivery plan-only`、统一前门、低风险分支直通、`worktreeEnv` 与迁 `worktree-deps.mjs` 入 `lib/`。
4. 落盘 `toml-lite.mjs (new)`、`review-stagnation.mjs (new)`、原生委托、显式 `surfaces`、条件双镜头、PR 授权审计块、决策表 `kind` 列与清退 5 类官僚正则/空壳测试生成。
5. 完成剩余 4 套 CLI 迁 `CommandSpec`、收口 75 个存量未入册 `BLOCKED_*`，在 `preflight-kernel-parity.mjs` 开闸 `Plumbing -> Porcelain = 0`/扇出/反伪拆分棘轮并补 `git-fast === git-cli` 断言。
6. 运行 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`，跑通全套仓库门禁与故障注入。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 单一零宿主 `pf-run.mjs guard` + `.githooks/pre-commit`（已选） | 产品层零多宿主 Hook 方言表，暴露 POSIX `0/2`+JSON 单原语驱动 Git 钩子与 CI | 6 套宿主 Schema 互不兼容且频繁破坏性变更，内建方言表必成维护黑洞并违反零宿主名红线 | 永不在内核维护多宿主私有 Hook 方言表 |
| `flow start --delivery plan-only` 唯一声明入口（已选） | `doc-plan approve` 仅管单文档，交付意图由 `flow start` 写任务账本 | 根治 `planning: true` 死锁与 1:N 多切片账本归属冲突 | 无 |
| 取消 HTML 入库并翻转 `<= 1,800L` 只读 Visual（已选 · `2A`） | 核心流转零 import `visual-*`，按需仓外渲染 2+1 真实数据图 | 消除 8,601L 负担、`BLOCKED_ARCHITECTURE_MAP_DRIFT` 与 `P1-5` | 未来如需版本化架构图由 CI 制品发布 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/visual-viewmodel.mjs (new)`、`visual-html.mjs (new)` 及 17 份旧 Visual/入库 HTML 文件 | 新增 / 重构 / 删除 | 压至 `<= 5` 文件 / `<= 1,800L`，根治 `P1-5`，取消 HTML 入库与 `BLOCKED_ARCHITECTURE_MAP_DRIFT` | `doc-plan brief`、`verify-tools` 与 10+ 核心流转文件 |
| `kit/skills/lib/guard-check.mjs (new)`、`templates/githooks-pre-commit.sh (new)`、`scripts/equip-ci.mjs` | 新增 / 修改 | 零宿主 `pf-run.mjs guard` 原语与精确 `.githooks/pre-commit`（遇 `.husky` `preserve`） | 本地 commit/push 与个人钩子用户 |
| `kit/skills/dev-flow/scripts/flow-ship.mjs (new)`、`flow-adopt-dirty.mjs (new)`、`flow.mjs`、`flow-start-helpers.mjs`、`flow-merge-claim.mjs`、`worktree-dep-pool.mjs`、`kit/skills/lib/worktree-deps.mjs (new)` | 新增 / 修改 / 迁移 | `flow ship`、`--with-orient`、`--adopt-dirty`、`--use-current-workspace`、`--delivery plan-only`、`flow start --issue N --with-orient`、低风险分支直通、`worktreeEnv`、迁 `worktree-deps` 入 `lib/` | 全日常执行与 Swarm/跨人协同 |
| `scripts/dev/preflight-kernel-parity.mjs`、`kit/skills/lib/toml-lite.mjs (new)`、`git-fast.mjs`、`static-gates-lexer.mjs`、`doc-plan.mjs`、`edit-gate.mjs`、`govern-audit.mjs`、`verify-tools.mjs`、`exit-codes.mjs` | 新增 / 修改 | `Plumbing -> Porcelain = 0`/扇出/反伪拆分棘轮、`git-fast === git-cli`、`toml-lite.mjs (new)`、薄兜底词法、迁完 4 套 CLI 与 75 存量码 | 全仓长期防腐与参数统一 |
| `kit/skills/lib/review-stagnation.mjs (new)`、`review-*.mjs`、`pr-template-hydrate.mjs`、`pending-decisions.mjs`、`issue-quality.mjs`、`doc-substantive.mjs`、`intake-triage.mjs`、`flow-sandbox.mjs`、`iterate*.mjs`、`SKILL.md`、`templates/agents-project.md` | 新增 / 修改 | 原生委托、统一 `max-file-lines`、显式 `surfaces`、条件双镜头、精细停滞熔断、PR 授权审计块、决策表 `kind` 列、砍 5 类官僚正则与空壳测试生成 | 审查、门禁、规划决策与测试迭代 |

- **对外可见的变化**：新增 `pf-run.mjs guard`、`.githooks/pre-commit`、`flow ship`、`flow start --with-orient`、`--adopt-dirty`、`--use-current-workspace`、`--delivery plan-only`、`--reset-stagnation --hypothesis`、`--surface-blocked-reason`；取消入库 `docs/architecture-map.html` 与 `BLOCKED_ARCHITECTURE_MAP_DRIFT`；移除 5 类官僚正则拦截；全量 6 套 CLI 均收口至 `CommandSpec` 与闭集 `emitBlock()`。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`；同步历史视觉/沙箱夹具并注销已淘汰实现对应的旧逐字注入条目。

## 五、冻结的验收标准

<!-- criteria:start -->
- [ ] C1: Visual 层翻转单向只读 `VisualViewModel v1` 达标（对应总控 PRD `C4`）：Visual 相关生产代码压降至 `<= 5` 文件 / `<= 1,800` 行，离线 `file://` 可读并保留 2+1 真实数据视图；严格单调状态优先级根治 `P1-5`；彻底移除 `docs/architecture-map.html` 入库写盘与 `BLOCKED_ARCHITECTURE_MAP_DRIFT`；10+ 核心流转文件零导入 `visual-*` 与 `architecture-map*`。
- [ ] C2: 结构防腐门禁、单源工具与剩余 4 套 CLI 收口落地（对应总控 PRD `C4`）：`preflight-kernel-parity.mjs` 开闸 `Plumbing -> Porcelain = 0`、扇出上限与反 `-helpers/-ops/-state` 伪拆分棘轮（纯数据声明表豁免 800L 切分）；`git-fast === git-cli` 等价契约通过；单一 `[section]` 感知 `toml-lite.mjs (new)` 替代分散 TOML 解析；`static-gates-lexer.mjs` 收口为行级 AI 越权薄兜底；`doc-plan.mjs`/`edit-gate.mjs`/`govern-audit.mjs`/`verify-tools.mjs` 全迁 `CommandSpec`，全仓 75 个存量未入册 `BLOCKED_*` 100% 收口至 `exit-codes.mjs` 与闭集 `emitBlock()`。
- [ ] C3: 零宿主 `guard`、双态领养、直通自救与 Plan-Only/认领统一前门落地（对应总控 PRD `C5`）：`pf-run.mjs guard --stage pre-write|pre-commit|pre-push|stop-check` 统一返 POSIX `0/2` + 通用 JSON（零宿主方言表）并驱动精确 `.githooks/pre-commit`（明文放行 unborn HEAD/merge/rebase/Case 1 纯文档/`docs.releaseNotes`/`PF_ALLOW_DIRECT_COMMIT=1`/`pre-commit.local`，遇 `.husky` 严格 `preserve`）；`flow start --use-current-workspace` 精准区分 `host-worktree` 与 `isolated-clone`；`flow ship` 幂等重入、`--with-orient`、`--adopt-dirty`（快照+SHA-256）、低风险 Case 1–2 分支直通（往返 `<= 3` 步）与 `worktreeEnv` 全通过；`flow start --delivery plan-only` 对 `git diff base..HEAD` 100% 变更文件强检净度与逐份审核、`flow start --issue N --with-orient` 为统一前门（`flow claim --issue` 为极薄别名）、PR 顶部注入不可抑制授权审计块、决策表含 `kind: business | technical` 列且 Critic 反核原 Issue。
- [ ] C4: 原生委托、显式 `surfaces`、条件双镜头、精细停滞熔断与清退 5 类官僚正则落地（对应总控 PRD `C5`）：`edit-gate`/`govern-checks` 优先委托 `nativeCheckers` 并统一 `max-file-lines`（含 Rust 扣除与 `none`）；显式 `surfaces`（`unit` 一级 + `--surface-blocked-reason`）；同一次盲审条件双镜头、同 `HEAD` 免多余 `mechanicalPackSeen`、`one-way` 单源、迁 `worktree-deps.mjs` 入 `kit/skills/lib/`；精细指纹 2 轮停滞熔断（`--reset-stagnation --hypothesis` 限 1 次）与 3 轮 exit 4；彻底删 `issue-quality` 5 段正则与合成器、`doc-substantive` 反引号计数、Case 3 事后补 Todo、`intake-triage` 相似度自动 `reject` 及 `dev-iterate` 空壳测试生成并打通 `run -> cycle`；写明权威层级。
- [ ] C5: 全部触达生产文件严格 `<= 800` 行（豁免纯数据声明表除外）且 `SCC = 0`，运行 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .` 后，全套仓库门禁（`preflight`/`gap-coverage`/`fixtures`/`cli-parity`/`subcommand-parity`/`exit-code-parity`/`bench`/`equip --check`/`compose-agents --check`/`review`/`govern-audit`/`verify-injections --jobs 4`）全绿。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`。
- **高风险路径**：`kit/`、`scripts/lib/`、`templates/`、`SKILL.md`、`AGENTS.md`、`scripts/dev/preflight.mjs`。
- **故障注入预演**：独立审查对 `flow-adopt-dirty.mjs (new)`（哈希失败仍清主仓）、`guard-check.mjs (new)`（受保护分支误放行或误拦 merge/unborn HEAD）、`flow start --delivery plan-only`（夹带代码文件误放行）、`flow-ship.mjs (new)`（未验提前 commit）与 `review-stagnation.mjs (new)` 执行故障注入，并跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- 已确认（用户拍板 `2A`/`3A`/`4A` 与红队定稿增补 ⑦–⑩）：取消 HTML 入库并压至 `<= 1,800L` 只读 Visual；单一零宿主 `pf-run.mjs guard` + 精确 `.githooks/pre-commit`；`--use-current-workspace` 双态领养；`flow start --delivery plan-only` 唯一声明入口与 `flow start --issue N --with-orient` 统一前门；开闸 `Plumbing -> Porcelain = 0` 等结构防腐门禁并迁完 4 套 CLI 与 75 存量码。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：待实现阶段补齐
- **与草案的差异**：待实现阶段补齐
- **关联同步文件**：待实现阶段补齐
