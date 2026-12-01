---
kind: todo
title: Wave A 零返工独立止血、TOML 单源与长时挂起物理防线
status: done
created: 2026-12-01
updated: 2026-12-02
issue: 311
pr: null
branch: feat/nextgen-wave-a-stability-fixes
owner: planner-nextgen-e14
plan_mode: autonomous
approved: false
done_at: 2026-12-02
task_id: nextgen-wave-a-stability-fixes
planned_at: 040e4f8c0d34f6402e67ac709def42c773de1d91
related_prd: ../../prd/261201-nextgen-control-plane-prd.md
related_spec: ../specs/261201-issue311-nextgen-wave-a-stability-fixes-spec.md
---

# Wave A 零返工独立止血、TOML 单源与长时挂起物理防线

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-01` / `2026-12-02` |
| 分支 / 基线 | `feat/nextgen-wave-a-stability-fixes` @ `040e4f8` |
| 任务编号 | `nextgen-wave-a-stability-fixes` |
| 负责人 / 审批 | planner-nextgen-e14 / `false` |
| 规划态 | `autonomous`（前置依赖为空，首批启动） |
| 关联 PRD / SPEC | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/archive/specs/261201-issue311-nextgen-wave-a-stability-fixes-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`planned_at` 与对应分支最新提交。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/toml-lite.mjs (new)`、`kit/skills/lib/evidence-substance.mjs`、`kit/skills/dev-review/scripts/review-empirical-state.mjs`、`kit/skills/dev-flow/scripts/worktree-deps.mjs`、`kit/skills/lib/ecosystem-registry.mjs`、`kit/skills/lib/static-gates.mjs`、`kit/skills/dev-review/scripts/review-locks.mjs`、`kit/skills/dev-govern/scripts/govern-evergreen.mjs`、`scripts/lib/survey-ecosystem.mjs`、`scripts/lib/review-helpers.mjs`、`kit/skills/lib/command-lex.mjs`、`kit/skills/lib/suite-inventory.mjs`、`kit/skills/lib/profile-sniffer-ci.mjs`、`kit/skills/dev-plan/scripts/doc-plan.mjs`、`scripts/lib/survey-scan.mjs`、`scripts/lib/survey-plan.mjs`、`kit/skills/lib/session-orient.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs`、`kit/skills/lib/profile.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs`、`kit/skills/lib/cli.mjs`、`kit/skills/lib/path-intent.mjs`、`kit/skills/lib/session-state.mjs`、`kit/skills/dev-explore/scripts/repo-map.mjs`、`kit/skills/dev-explore/scripts/doc-locate.mjs`、`kit/skills/lib/doc-locator.mjs`、`kit/skills/dev-iterate/scripts/iterate.mjs`、`kit/skills/lib/github-client.mjs`、`kit/skills/lib/platform-http.mjs`、`scripts/lib/equip-bootstrap.mjs`、`kit/skills/dev-explore/SKILL.md`、`kit/skills/dev-review/SKILL.md`、`scripts/dev/verify-injections.mjs`、`scripts/dev/preflight.mjs`、`scripts/dev/fixtures-wave-a-stability.mjs (new)`、`scripts/dev/fixtures.mjs`
- **复用既有模块**：`kit/skills/lib/path-intent.mjs`、`kit/skills/lib/ecosystem-registry.mjs`、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/session-state.mjs`
- **本期不做**：不提前修改将被 Wave B/C1 替换的 `claims.mjs`/`visual-brief.mjs`/`triage-rules.mjs`；不建 `.project-forge/adapter.json (new)` 或 `cli-envelope.mjs`
- **门型与回滚路径**：`two-way`；出问题时 `git revert` 并重跑 `node scripts/equip.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [x] C1: 零依赖 Node 项目与测试夹具误杀根治（对应总控 PRD `C1`）：无依赖 `package.json`（含 `node:test`）不触发 `BLOCKED_ENV_UNAVAILABLE` 且 `worktree-deps` 不创建空依赖挂载，声明任意依赖或损坏 `package.json` 时仍拦截；`static-gates.mjs:detectGateWeakening` 接入 `isExecutableTestSourcePath` 并经 `review-locks.mjs:649-656` 联动校验，删除纯数据夹具（如示例路径 `test/fixtures/bom.json`）不触发 `deleted-test-file` 门禁弱化，删除真实可执行测试源码（如示例路径 `test/foo.test.mjs`）仍硬阻断。
- [x] C2: 勘察、TOML 单源、审计与策略幂等根治（对应总控 PRD `C1`）：`govern-evergreen.mjs` 对 `jar:`/`classpath:` URI 零 stale 误报；`kit/skills/lib/toml-lite.mjs (new)` 成为 `[section]` 感知 TOML 单源，Rust 虚拟 workspace `Cargo.toml` 不再穿透至 `[workspace.dependencies.*]` 误取依赖版本并正确解析 `rust-toolchain.toml`；`isTestCommandIntent` 与 `profile-sniffer-ci.mjs` 拦截 `--publish`/`--fix`/`--allow-dirty`/`clear-target-dir`/`pip install` 且不以未知脚本覆盖主生态测试命令；`doc-plan.mjs audit` 在 `ok: true && !applicable` 时返回退出码 `0`；`explorationStrategy` 在 `fills=0` 与 `fills=7` 下输出完全一致。
- [x] C3: 4 处实证真 Bug 全部闭合（对应总控 PRD `C1`）：`session-orient.mjs:47` 默认 `exitCode === EXIT.FACT`（`3`，非 `undefined`）；`review-pack.mjs:510` 传入 `task`/`headSha`/`baseSha` 后干净收据 `reusedGateReceipt === true` 生效；`profile.mjs:666` 从现行 `AGENTS.md` `行事总纲` 真实提取原则行而非总是落回默认常量；`flow-lifecycle-hooks.mjs:643-661` 非严格态暴露 `govern` 摘要计数与告警而非静默吞错。
- [x] C4: Tier 1 防 60 分钟挂起物理防线与 671 逐字注入棘轮落地（对应总控 PRD `C1`）：探索索引与定位器经 `path-intent.mjs:isSensitiveCredentialPath` 默认过滤 `.env`/`.env.toml`/`.env.local` 等凭据文件（保留 `.env.example`）；实盘 4 处无条件 `os.tmpdir()`（`iterate.mjs:272`、`github-client.mjs:57`、`platform-http.mjs:467`、`equip-bootstrap.mjs:294`）完成仓外迁治与 `finally` 清理，Git 仓库运行期不再向下游暴露 `os.tmpdir()` 中间文件；`session-state.mjs` 持久化记录并查询 S1–S2 探索分片完成度；`kit/skills/dev-explore/SKILL.md` 与 `kit/skills/dev-review/SKILL.md` 写入对应红线且满足 `KIT_SKILL_WARN_BYTES` 预算；`scripts/dev/verify-injections.mjs` 与 `scripts/dev/preflight.mjs` 落地实盘 `671` 条（`INJECTIONS.length === 671`）`from -> to` 逐字替换注入数量只降不增棘轮并确立同 PR 换轨注销规则。
- [x] C5: 全部触达生产文件严格 `<= 800` 行，运行 `node scripts/equip.mjs .` 后，`node scripts/dev/preflight.mjs`、`node scripts/dev/gap-coverage.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/cli-parity.mjs`、`node scripts/dev/subcommand-parity.mjs`、`node scripts/dev/exit-code-parity.mjs`、`node scripts/dev/bench.mjs`、`node scripts/equip.mjs . --check`、`node scripts/compose-agents.mjs . --check`、`node scripts/review.mjs .`、`node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 与 `node scripts/dev/verify-injections.mjs --jobs 4` 全绿。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新增 `scripts/dev/fixtures-wave-a-stability.mjs (new)` 覆盖 7 项 R4 缺陷、`toml-lite.mjs (new)`、4 处实证 Bug、Tier 1 防挂起与 `671` 棘轮的正反 Red 用例并挂入 `scripts/dev/fixtures.mjs` | `node scripts/dev/fixtures.mjs --fixture-files fixtures-wave-a-stability.mjs` 先红 | 无 |
| 2 | 落盘 `kit/skills/lib/toml-lite.mjs (new)`，修复 `P0-1`（`evidence-substance.mjs`/`review-empirical-state.mjs`/`worktree-deps.mjs`）与 `P0-2`（`ecosystem-registry.mjs`/`static-gates.mjs`/`review-locks.mjs:649-656` 联动），严守 `review-empirical-state.mjs <= 797L` | 对应正反用例转绿 | 步骤 1 |
| 3 | 修复 4 处源码实证 Bug（`session-orient.mjs:47`、`review-pack.mjs:510`、`profile.mjs:666`、`flow-lifecycle-hooks.mjs:643-661`），格式化辅助落入 `cli.mjs` 严守 `flow-lifecycle-hooks.mjs <= 795L` | 对应正反用例转绿 | 步骤 1 |
| 4 | 修复 `P1-1`/`P1-3`（复用 `toml-lite.mjs (new)`）/`P1-4`/`P1-9`/`P1-10` | 对应正反用例转绿 | 步骤 2 |
| 5 | 落地 Tier 1 `.env*` 出口过滤（`path-intent.mjs`）、实盘 4 处无条件 `os.tmpdir()` 治理（`iterate.mjs:272`、`github-client.mjs:57`、`platform-http.mjs:467`、`equip-bootstrap.mjs:294`）、`session-state.mjs` S1–S2 分片追踪，以及 `scripts/dev/verify-injections.mjs` + `preflight.mjs` 实盘 `671` 条逐字注入棘轮与同 PR 注销规则，同步 `kit/skills/dev-explore/SKILL.md` 与 `kit/skills/dev-review/SKILL.md` | 对应正反用例转绿且 `preflight.mjs` 预算与 `671` 棘轮通过 | 步骤 2, 3, 4 |
| 6 | 执行 `node scripts/equip.mjs .` 同步 `.agents/skills/`，跑通全套仓库门禁（`preflight`/`gap-coverage`/`fixtures`/`cli-parity`/`subcommand-parity`/`exit-code-parity`/`bench`/`equip --check`/`compose-agents --check`/`review`/`govern-audit`/`verify-injections --jobs 4`） | 全套门禁退出码均为 `0` | 步骤 5 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| `review-empirical-state.mjs`（797L）、`flow-lifecycle-hooks.mjs`（794L）或 `github-client.mjs`（749L）突破 800 行 | 直接在原文件堆叠新函数 | 将辅助逻辑放入 `evidence-substance.mjs`（295L）、`cli.mjs`（739L）与 `git-core.mjs`（570L），原文件仅 1–2 行委托 |
| `isTestCommandIntent` 收紧白名单误杀合法自定义测试命令 | 既有仓库自定义测试脚本名不在白名单 | 在 `fixtures.mjs` 全量复跑多生态夹具，并保留显式测试路径/框架词白名单 |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`
- **待拍板事项**：无
- **下一步第一件事**：在隔离工作树执行 `flow.mjs finalize`、提交成对归档文档与代码，并在最终干净 `HEAD` 上执行 `flow.mjs verify --mode gate` 与 `flow.mjs submit`

## 澄清与补充记录

- （已按 Critic R1 退回全量闭环：基线校准为 `671`、实盘 4 处 `os.tmpdir()`、直抽 `toml-lite.mjs (new)`、补齐 `scope_files` 与精确 P0-2 联动机理。）

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：
  - `node .agents/skills/dev-edit/scripts/edit-gate.mjs --changed --json`：退出码 0（`blockers: 0`, `SCC = 0`）
  - `node scripts/dev/preflight.mjs`：退出码 0（0 项失败，46 项读数，逐字注入棘轮 `671/671`、全仓 `<= 800` 行、`SCC = 0`）
  - `node scripts/dev/gap-coverage.mjs`、`node scripts/dev/cli-parity.mjs`、`node scripts/dev/subcommand-parity.mjs`、`node scripts/dev/exit-code-parity.mjs`：全部退出码 0
  - `node scripts/dev/fixtures.mjs`：退出码 0（869 项通过 / 0 失败，含 `fixtures-wave-a-stability.mjs` 11/11 正反双向用例）
  - `node scripts/dev/bench.mjs`：退出码 0（6/6 项在预算内）
  - `node scripts/dev/e2e-zip-harness.mjs`：退出码 0（Scenarios A–L 全通，包条目 288）
  - `node scripts/equip.mjs . --check`、`node scripts/compose-agents.mjs . --check`、`node scripts/sync-toc.mjs README.md README.en.md --check`、`node scripts/review.mjs .`、`node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .`：全部退出码 0
  - `node scripts/dev/verify-injections.mjs --jobs 4`：退出码 0（671/671 条判据全部被抓到）
- **文档同步检查**：
  - `node scripts/equip.mjs .` 已同步 `.agents/skills/` 与 `.pf-manifest.json`（含 `toml-lite.mjs`）且 `--check` 通过；
  - `docs/feature-map.json` 已登记新增模块与夹具，并经 `verify-tools.mjs render` 同步 `docs/architecture-map.html`；
  - `docs/TDD.md` 已同步登记 `kit/skills/lib/toml-lite.mjs` 与 `scripts/dev/fixtures-wave-a-stability.mjs` 并更新最近更新日期；`AGENTS.md`/`README.md`/`README.en.md` 经 `compose-agents --check`、`preflight`、`sync-toc --check` 与 `govern-audit` 校验一致。
- **遗留问题**：无
