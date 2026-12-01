---
kind: todo
title: Wave C Visual 翻转、零宿主 Guard、双态领养、Plan-Only 入口与结构防腐
status: draft
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
branch: feat/nextgen-wave-c-visual-ergonomics-gates
owner: planner-nextgen-e14
plan_mode: autonomous
approved: false
done_at: null
task_id: nextgen-wave-c-visual-ergonomics-gates
planned_at: 040e4f8c0d34f6402e67ac709def42c773de1d91
related_prd: ../prd/261201-nextgen-control-plane-prd.md
related_spec: ../specs/261201-nextgen-wave-c-visual-ergonomics-gates-spec.md
---

# Wave C Visual 翻转、零宿主 Guard、双态领养、Plan-Only 入口与结构防腐

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / 基线 | `feat/nextgen-wave-c-visual-ergonomics-gates` @ `040e4f8` |
| 任务编号 | `nextgen-wave-c-visual-ergonomics-gates` |
| 负责人 / 审批 | planner-nextgen-e14 / `false` |
| 规划态 | `autonomous`（前置依赖：Wave A、Wave B 合入后启动） |
| 关联 PRD / SPEC | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/specs/261201-nextgen-wave-c-visual-ergonomics-gates-spec.md` |

- **断点恢复**：接手人先确认 Wave A 与 Wave B 均已合入主干，再核对 Frontmatter `status`/`branch`/`planned_at`。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/visual-viewmodel.mjs (new)`、`kit/skills/lib/visual-html.mjs (new)`、17 份既有 Visual/静态副图/入库 HTML 文件、`kit/skills/dev-flow/scripts/flow-ship.mjs (new)`、`kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs (new)`、`kit/skills/lib/guard-check.mjs (new)`、`templates/githooks-pre-commit.sh (new)`、`kit/skills/lib/toml-lite.mjs (new)`、`kit/skills/lib/review-stagnation.mjs (new)`、`kit/skills/lib/worktree-deps.mjs (new)`、`kit/skills/dev-flow/scripts/worktree-deps.mjs`、`kit/skills/dev-flow/scripts/flow*.mjs`、`kit/skills/dev-explore/scripts/doc-locate.mjs`、`kit/skills/dev-explore/scripts/repo-map.mjs`、`kit/skills/dev-plan/scripts/doc-plan*.mjs`、`kit/skills/dev-edit/scripts/edit-gate*.mjs`、`kit/skills/dev-govern/scripts/govern-audit.mjs`、`kit/skills/dev-govern/scripts/govern-checks*.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools*.mjs`、`kit/skills/dev-review/scripts/review-*.mjs`、`kit/skills/dev-iterate/scripts/iterate*.mjs`、`kit/skills/lib/git-fast.mjs`、`kit/skills/lib/static-gates-lexer.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/lib/pending-decisions.mjs`、`kit/skills/lib/issue-quality.mjs`、`kit/skills/lib/doc-substantive.mjs`、`kit/skills/lib/intake-triage.mjs`、`kit/skills/lib/worktree-dep-pool.mjs`、`kit/skills/lib/feature-map.mjs`、`scripts/equip-ci.mjs`、`scripts/dev/preflight-kernel-parity.mjs`、`SKILL.md`、`templates/agents-project.md`、`scripts/dev/fixtures-wave-c-visual-ergonomics.mjs (new)`、`scripts/dev/fixtures.mjs`
- **复用既有模块**：`kit/skills/lib/repo-adapter.mjs (new)`（Wave B 新增）、`kit/skills/lib/cli-envelope.mjs (new)`（Wave B 新增）、`kit/skills/lib/command-spec.mjs (new)`（Wave B 新增）、`kit/skills/lib/signals.mjs`、`scripts/backup.mjs`、`kit/skills/lib/concurrency-radar.mjs`、`kit/skills/lib/worktree-dep-pool.mjs`
- **本期不做**：不切换 `equip.mjs` 默认薄发现桩/外部运行时、不删 `cli-parity.mjs`/`subcommand-parity.mjs`（Wave D）
- **门型与回滚路径**：`two-way`；出问题时 `git revert` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [ ] C1: Visual 层翻转单向只读 `VisualViewModel v1` 达标（对应总控 PRD `C4`）：Visual 相关生产代码压降至 `<= 5` 文件 / `<= 1,800` 行，离线 `file://` 可读并保留 2+1 真实数据视图；严格单调状态优先级根治 `P1-5`；彻底移除 `docs/architecture-map.html` 入库写盘与 `BLOCKED_ARCHITECTURE_MAP_DRIFT`；10+ 核心流转文件零导入 `visual-*` 与 `architecture-map*`。
- [ ] C2: 结构防腐门禁、单源工具与剩余 4 套 CLI 收口落地（对应总控 PRD `C4`）：`preflight-kernel-parity.mjs` 开闸 `Plumbing -> Porcelain = 0`、扇出上限与反 `-helpers/-ops/-state` 伪拆分棘轮（纯数据声明表豁免 800L 切分）；`git-fast === git-cli` 等价契约通过；单一 `[section]` 感知 `toml-lite.mjs (new)` 替代分散 TOML 解析；`static-gates-lexer.mjs` 收口为行级 AI 越权薄兜底；`doc-plan.mjs`/`edit-gate.mjs`/`govern-audit.mjs`/`verify-tools.mjs` 全迁 `CommandSpec`，全仓 75 个存量未入册 `BLOCKED_*` 100% 收口至 `exit-codes.mjs` 与闭集 `emitBlock()`。
- [ ] C3: 零宿主 `guard`、双态领养、直通自救与 Plan-Only/认领统一前门落地（对应总控 PRD `C5`）：`pf-run.mjs guard --stage pre-write|pre-commit|pre-push|stop-check` 统一返 POSIX `0/2` + 通用 JSON（零宿主方言表）并驱动精确 `.githooks/pre-commit`（明文放行 unborn HEAD/merge/rebase/Case 1 纯文档/`docs.releaseNotes`/`PF_ALLOW_DIRECT_COMMIT=1`/`pre-commit.local`，遇 `.husky` 严格 `preserve`）；`flow start --use-current-workspace` 精准区分 `host-worktree` 与 `isolated-clone`；`flow ship` 幂等重入、`--with-orient`、`--adopt-dirty`（快照+SHA-256）、低风险 Case 1–2 分支直通（往返 `<= 3` 步）与 `worktreeEnv` 全通过；`flow start --delivery plan-only` 对 `git diff base..HEAD` 100% 变更文件强检净度与逐份审核、`flow start --issue N --with-orient` 为统一前门（`flow claim --issue` 为极薄别名）、PR 顶部注入不可抑制授权审计块、决策表含 `kind: business | technical` 列且 Critic 反核原 Issue。
- [ ] C4: 原生委托、显式 `surfaces`、条件双镜头、精细停滞熔断与清退 5 类官僚正则落地（对应总控 PRD `C5`）：`edit-gate`/`govern-checks` 优先委托 `nativeCheckers` 并统一 `max-file-lines`（含 Rust 扣除与 `none`）；显式 `surfaces`（`unit` 一级 + `--surface-blocked-reason`）；同一次盲审条件双镜头、同 `HEAD` 免多余 `mechanicalPackSeen`、`one-way` 单源、迁 `worktree-deps.mjs` 入 `kit/skills/lib/`；精细指纹 2 轮停滞熔断（`--reset-stagnation --hypothesis` 限 1 次）与 3 轮 exit 4；彻底删 `issue-quality` 5 段正则与合成器、`doc-substantive` 反引号计数、Case 3 事后补 Todo、`intake-triage` 相似度自动 `reject` 及 `dev-iterate` 空壳测试生成并打通 `run -> cycle`；写明权威层级。
- [ ] C5: 全部触达生产文件严格 `<= 800` 行（豁免纯数据声明表除外）且 `SCC = 0`，运行 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .` 后，全套仓库门禁（`preflight`/`gap-coverage`/`fixtures`/`cli-parity`/`subcommand-parity`/`exit-code-parity`/`bench`/`equip --check`/`compose-agents --check`/`review`/`govern-audit`/`verify-injections --jobs 4`）全绿。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新增 `scripts/dev/fixtures-wave-c-visual-ergonomics.mjs (new)` 覆盖 Visual 翻转、零宿主 `guard`+`pre-commit`、`--use-current-workspace`、`--delivery plan-only`、统一前门 `flow start --issue N --with-orient`、PR 授权审计块、决策表 `kind` 列、`flow ship`、`--adopt-dirty`、原生委托、双镜头、停滞熔断、去官僚正则与 `git-fast === git-cli` Red 用例 | `node scripts/dev/fixtures.mjs --fixture-files fixtures-wave-c-visual-ergonomics.mjs` 先红 | Wave A, Wave B 已合入 |
| 2 | 落盘 `visual-viewmodel.mjs (new)` 与 `visual-html.mjs (new)`，裁撤旧 Visual/静态副图/入库 HTML 至 `<= 5` 文件 / `<= 1,800L`，清零 10+ 核心流转文件导入与 `BLOCKED_ARCHITECTURE_MAP_DRIFT` | `P1-5` 与零 import 守卫转绿 | 步骤 1 |
| 3 | 落盘 `guard-check.mjs (new)`、`templates/githooks-pre-commit.sh (new)`、`flow-ship.mjs (new)`、`flow-adopt-dirty.mjs (new)`、`--use-current-workspace`、`--delivery plan-only`、统一认领前门、`worktreeEnv` 与迁 `worktree-deps.mjs` 入 `kit/skills/lib/worktree-deps.mjs (new)` | `guard`、`pre-commit`、双态领养与 Plan-Only 正反用例转绿 | 步骤 2 |
| 4 | 实现 `toml-lite.mjs (new)`、`review-stagnation.mjs (new)`、原生委托、显式 `surfaces`、条件双镜头、PR 授权审计块、决策表 `kind` 列 + Critic 反核、清退 5 类官僚正则与 `dev-iterate` 空壳测试生成 | 对应正反用例转绿 | 步骤 2 |
| 5 | 迁完其余 4 套 CLI 至 `CommandSpec`、收口 75 个存量未入册 `BLOCKED_*`，在 `preflight-kernel-parity.mjs` 开闸 `Plumbing -> Porcelain = 0`/扇出/反伪拆分棘轮并补 `git-fast === git-cli` 断言，按 Wave A 规则注销已替代的旧逐字注入条目 | 结构防腐门禁与 `exit-code-parity.mjs` 全绿 | 步骤 3, 4 |
| 6 | 执行 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`，跑通全套仓库门禁（`preflight`/`gap-coverage`/`fixtures`/`cli-parity`/`subcommand-parity`/`exit-code-parity`/`bench`/`equip --check`/`compose-agents --check`/`review`/`govern-audit`/`verify-injections --jobs 4`） | 全套门禁退出码均为 `0` | 步骤 5 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| `.githooks/pre-commit` 覆盖既有 `.husky`/`lefthook` 或误拦正常合并/发版提交 | 钩子安装未探测现有钩子框架或放行分支不全 | 探测到 `.husky`/非 `.githooks` 时严格 `preserve`，对 unborn HEAD/merge/rebase/Case 1 纯文档/`docs.releaseNotes` 补齐正反夹具 |
| 移除入库 HTML 与 75 存量码收口引起既有注入/夹具联动失效 | 旧测试依赖未登记码或入库 HTML | 同 PR 按换轨规则注销旧逐字注入并替换为等价契约测试 |

## 断点与遗留决策

- **当前状态**：`草稿 (draft)`（等待独立 Critic 评审与 `approve`，并等待 Wave A、Wave B 合入后开工）
- **待拍板事项**：无
- **下一步第一件事**：Wave B 合入主干后基于最新 `main` 启动 Wave C 实施工作树

## 澄清与补充记录

- （已整合红队定稿增补 ⑦–⑩：双态工作区领养、零宿主 `pf-run.mjs guard` + `.githooks/pre-commit`、结构防腐门禁与 4 套 CLI 收口、`flow start --delivery plan-only` 与统一认领前门。）

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：待实现与验证阶段补齐
- **文档同步检查**：待归档前核对 `node scripts/equip.mjs . --check`、`compose-agents.mjs . --check` 与 `docs/TDD.md`
- **遗留问题**：无
