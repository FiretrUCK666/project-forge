---
kind: spec
title: Wave A 零返工独立止血与长时挂起物理防线
status: draft
tier: L3
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
branch: feat/nextgen-wave-a-stability-fixes
owner: planner-nextgen-e14
plan_mode: autonomous
approved: false
implemented: false
plan_critique: pending
related_prd: ../prd/261201-nextgen-control-plane-prd.md
related_todo: ../todo/261201-nextgen-wave-a-stability-fixes-todo.md
task_id: nextgen-wave-a-stability-fixes
depends_on: []
high_risk_paths: [kit/, scripts/lib/, scripts/dev/preflight.mjs]
scope_files: [kit/skills/lib/evidence-substance.mjs, kit/skills/dev-review/scripts/review-empirical-state.mjs, kit/skills/dev-flow/scripts/worktree-deps.mjs, kit/skills/lib/ecosystem-registry.mjs, kit/skills/lib/static-gates.mjs, kit/skills/dev-review/scripts/review-locks.mjs, kit/skills/dev-govern/scripts/govern-evergreen.mjs, scripts/lib/survey-ecosystem.mjs, scripts/lib/review-helpers.mjs, kit/skills/lib/command-lex.mjs, kit/skills/lib/suite-inventory.mjs, kit/skills/lib/profile-sniffer-ci.mjs, kit/skills/dev-plan/scripts/doc-plan.mjs, scripts/lib/survey-scan.mjs, scripts/lib/survey-plan.mjs, kit/skills/lib/session-orient.mjs, kit/skills/dev-review/scripts/review-pack.mjs, kit/skills/lib/profile.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs, kit/skills/lib/session-state.mjs, kit/skills/dev-explore/scripts/repo-map.mjs, kit/skills/dev-explore/scripts/doc-locate.mjs, kit/skills/lib/doc-locator.mjs, kit/skills/lib/git-core.mjs, kit/skills/lib/signals.mjs, kit/skills/lib/verify-state.mjs, kit/skills/lib/critique-store.mjs, kit/skills/dev-iterate/scripts/iterate.mjs, kit/skills/dev-explore/SKILL.md, kit/skills/dev-review/SKILL.md, scripts/dev/verify-injections.mjs, scripts/dev/preflight.mjs]
---

# Wave A 零返工独立止血与长时挂起物理防线 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（涉及 `kit/` 与 `scripts/lib/` 高风险路径、门禁边界与零返工止血；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / Issue / PR | `feat/nextgen-wave-a-stability-fixes` / 未关联 / 未关联 |
| 负责人 / 内审状态 | planner-nextgen-e14 / `pending` |
| 规划态 | `autonomous`（前置依赖为空，认领总控 PRD `C1`） |
| 关联 PRD / Todo | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/todo/261201-nextgen-wave-a-stability-fixes-todo.md` |

- **变更一句话**：在零返工前提下一次性根治 Round 4 遗留的 7 项独立硬缺陷（`P0-1`、`P0-2`、`P1-1`、`P1-3`、`P1-4`、`P1-9`、`P1-10`）、4 处源码实证真 Bug 与后台 60 分钟挂起物理隐患，为 Wave B–D 清理干净基线。

## 系统变更全景

```mermaid
flowchart LR
  P0["P0 零依赖与夹具"] --> Gate["门禁与审查"]
  P1["P1 勘察与审计"] --> Survey["勘察与规划"]
  Bug["4处源码真Bug"] --> Flow["定向与钩子"]
  T1["防挂起与分片"] --> Explore["探索与状态"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/evidence-substance.mjs`、`kit/skills/dev-review/scripts/review-empirical-state.mjs`、`kit/skills/dev-flow/scripts/worktree-deps.mjs` | 修改 | 根治 `P0-1`：零依赖 Node 包免 `node_modules` 硬阻断与免空挂载 |
| `kit/skills/lib/ecosystem-registry.mjs`、`kit/skills/lib/static-gates.mjs`、`kit/skills/dev-review/scripts/review-locks.mjs` | 修改 | 根治 `P0-2`：`deleted-test-file` 仅拦截可执行测试源码，排除纯数据夹具 |
| `kit/skills/dev-govern/scripts/govern-evergreen.mjs` | 修改 | 根治 `P1-1`：删本地 `CLASSPATH_URI_RE`，复用 `kit/skills/lib/path-intent.mjs` |
| `scripts/lib/survey-ecosystem.mjs`、`scripts/lib/review-helpers.mjs` | 修改 | 根治 `P1-3`：`Cargo.toml` 按 `[section]` 解析版本与 `publish` + 读 `rust-toolchain.toml` |
| `kit/skills/lib/command-lex.mjs`、`kit/skills/lib/suite-inventory.mjs`、`kit/skills/lib/profile-sniffer-ci.mjs` | 修改 | 根治 `P1-4`：`isTestCommandIntent` 改为显式测试白名单 + 过滤 CI 副作用运维脚本 |
| `kit/skills/dev-plan/scripts/doc-plan.mjs` | 修改 | 根治 `P1-9`：`audit` 在 `ok: true && !applicable` 时返回退出码 `0` |
| `scripts/lib/survey-scan.mjs`、`scripts/lib/survey-plan.mjs` | 修改 | 根治 `P1-10`：`explorationStrategy` 与 `AGENTS.md` `fill` 完全脱钩 |
| `kit/skills/lib/session-orient.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs`、`kit/skills/lib/profile.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 修改 | 根治 4 处源码实证 Bug：`EXIT.PRECONDITION -> EXIT.FACT`、补传 `assessStructuralGate` 参数、修复 `行事总纲` 正则、非严格态透出 `govern` 摘要 |
| `kit/skills/dev-explore/scripts/repo-map.mjs`、`doc-locate.mjs`、`kit/skills/lib/doc-locator.mjs`、`kit/skills/lib/session-state.mjs`、`kit/skills/lib/git-core.mjs` 等 | 修改 | Tier 1 防 60 分钟挂起：探索出口滤 `.env*`/凭据、禁向下游写 `os.tmpdir()`、`session-state.mjs` 补 S1–S2 分片追踪 |
| `scripts/dev/verify-injections.mjs`、`scripts/dev/preflight.mjs` | 修改 | 增补 ①：对 64 份 `injections-data-*.mjs`（602 条 `from -> to` 逐字替换注入）施加只降不增数量棘轮，确立重构换轨同 PR 注销旧条目规则 |

## 一、背景与边界声明

- **要改什么**：仅修补 Wave B–D 不会被整体替换覆盖的独立硬缺陷，确保零返工——覆盖 R4 `P0-1`、`P0-2`、`P1-1`、`P1-3`、`P1-4`、`P1-9`、`P1-10`，4 处实证真 Bug，以及后台只读代理挂起防线与 S1–S2 分片追踪。
- **不改什么**：不提前修补将在 Wave B 被 `resolveRepoAdapter()`/`session-orient.mjs`/`triage-rules.mjs` 整体重构替代的 `P1-2`、`P1-6`、`P1-7`、`P1-8`、`P1-11`，也不改将在 Wave C 被 `VisualViewModel v1` 翻转替代的 `P1-5`；不改变任何既有公开 CLI 参数。
- **本期不做**：不新建 `.project-forge/adapter.json` 或 `cli-envelope.mjs`（归 Wave B）；不改动 Visual 渲染架构（归 Wave C）；不改分发方式（归 Wave D）。
- **复用既有模块**：`kit/skills/lib/path-intent.mjs`、`kit/skills/lib/ecosystem-registry.mjs`、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/credential-scan.mjs`、`kit/skills/lib/session-state.mjs`。
- **架构基线关系**：严格遵守 `docs/TDD.md` 与 `AGENTS.md` `arch-rules`：`kit/` 零反向导入 `scripts/lib/` 或 `scripts/dev/`，全仓生产文件 `<= 800` 行且 `SCC = 0`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **P0-1 零依赖 Node 项目豁免 `node_modules`（`kit/skills/lib/evidence-substance.mjs:192-193,248-263`、`kit/skills/dev-review/scripts/review-empirical-state.mjs:662-683`、`kit/skills/dev-flow/scripts/worktree-deps.mjs:60-65`）**：
   - 在 `evidence-substance.mjs`（当前 295L）新增单源导出 `packageRequiresNodeModules(pkgDir)`：解析最近 `package.json`，若 `dependencies`、`devDependencies`、`optionalDependencies`、`peerDependencies` 均为空对象或未声明且无非空 `workspaces`（数组或 `.packages`），返回 `false`。
   - `hasMissingNodeModulesForCmd` 与 `review-empirical-state.mjs:662-683`、`worktree-deps.mjs:60-65` 统一消费该函数：`false` 时不报 `BLOCKED_ENV_UNAVAILABLE`，且 `worktree-deps.mjs` 跳过挂载该无依赖单元。
   - **反面边界**：`package.json` 损坏/不可读或声明任意依赖项时仍按需检查 `node_modules`（Fail-Closed）。

2. **P0-2 删除测试数据夹具不误判为门禁弱化（`kit/skills/lib/ecosystem-registry.mjs:336-341`、`kit/skills/lib/static-gates.mjs:531,536-538`、`kit/skills/dev-review/scripts/review-locks.mjs:649-656`）**：
   - 在 `ecosystem-registry.mjs`（396L）导出单源 `isExecutableTestSourcePath(relPath)`：要求 `isTestFilePath(relPath) && CODE_EXT_RE.test(relPath) && !FIXTURE_FILE_RE.test(relPath)`（排除 `fixtures/`、`__fixtures__/`、`testdata/` 及 `.json`/`.yaml`/`.yml`/`.toml`/`.csv`/`.sql`/`.xml`/`.snap` 等数据文件）。
   - `static-gates.mjs` `detectGateWeakeningInEntry` 与 `review-locks.mjs:649-656` 统一改调 `isExecutableTestSourcePath(rel)`，仅拦截可执行测试源码删除，绝不误杀数据夹具清理。

3. **P1-1 `govern-evergreen.mjs` 接入 `path-intent.mjs`（`kit/skills/dev-govern/scripts/govern-evergreen.mjs:22,26,33,46-73`）**：
   - 删除本地硬编码 `CLASSPATH_URI_RE`，直接导入并调用 `kit/skills/lib/path-intent.mjs` 的 `isUriWithScheme` 与 `resolveRepoPathWithMonorepoFallback`，消灭 `jar:`/`classpath:`/`file:` 等 URI 产生的大量 stale 误报。

4. **P1-3 `Cargo.toml` 分段解析与 `rust-toolchain.toml` 读取（`scripts/lib/survey-ecosystem.mjs:165-174`、`scripts/lib/review-helpers.mjs:411-418`）**：
   - 新增按 `[section]` 作用域切分的轻量 TOML 段取值函数（零依赖）：仅在 `[package]` 或 `[workspace.package]` 段内读取 `version` 与 `publish`，严禁穿透至 `[workspace.dependencies.*]` 或 `[dependencies.*]`。
   - 区分虚拟 `[workspace]` 根（无 `[package]`）与私有应用包（`publish = false`）；同步探测并解析 `rust-toolchain.toml`（或 `rust-toolchain`）中的 `channel` 写入探测结果。

5. **P1-4 `isTestCommandIntent` 白名单与 CI 副作用脚本过滤（`kit/skills/lib/command-lex.mjs:279-285`、`kit/skills/lib/suite-inventory.mjs:186-198`、`kit/skills/lib/profile-sniffer-ci.mjs:291-318,350-372`）**：
   - `command-lex.mjs:279-285` 将 `isTestCommandIntent` 从 default-allow 改为显式测试意图白名单（匹配已知测试框架/命令、测试子命令或测试脚本路径），显式排除清理/发布/安装/GitHub 运维脚本（如 `clear-target-dir`、`github-*.py`、`pip install`）。
   - `profile-sniffer-ci.mjs:291-318,350-372` 对含 `--publish`、`--fix`、`--allow-dirty`、文件重定向写入或运维脚本路径的命令直接剔除；且未知生态脚本不得覆盖已探测主生态（如 Rust/Cargo、Node、Go）的 `quick-test`/`full-test`/`merge-gate`。

6. **P1-9 `doc-plan.mjs audit` 空规划范围返回退出码 `0`（`kit/skills/dev-plan/scripts/doc-plan.mjs:412`）**：
   - 当 `batch.ok === true && !batch.applicable` 时退出码设为 `EXIT.OK`（`0`），在 `--json` 与文本输出清晰标明 `applicable: false` 与提示文案；仅真实审计失败返回非零。

7. **P1-10 `explorationStrategy` 与 `AGENTS.md` `fill` 脱钩（`scripts/lib/survey-scan.mjs:168-180`、`scripts/lib/survey-plan.mjs:76-90`）**：
   - `explorationStrategy` 仅依据仓库客观文件数、代码行数与生态数量计算，彻底移除对 `AGENTS.md` 当前是否含 `fill` 标记或自指状态的依赖，确保 `--upgrade` 后幂等零震荡。

8. **4 处实证源码真 Bug 精确根治**：
   - `kit/skills/lib/session-orient.mjs:47`：`exitCode = EXIT.PRECONDITION`（`EXIT` 无此键导致 `undefined`）修正为 `exitCode = EXIT.FACT`（`3`）。
   - `kit/skills/dev-review/scripts/review-pack.mjs:510`：`assessStructuralGate` 补传 `task`、`headSha`、`baseSha`（与 `kit/skills/dev-review/scripts/review-gates.mjs:387,408` 签名及 `resolveCleanReceiptKeySync` 完全对齐），恢复干净收据复用。
   - `kit/skills/lib/profile.mjs:666`：`readAgentsPrincipleLines` 标题正则更新为同时匹配现行模板（`准则|信任倒金字塔|改前改后`）与旧版标题（`四条准则与高维认知|先例与反证研究`），恢复真实原则提取。
   - `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs:643-661`：非严格态执行 `govern-audit.mjs` / `govern-retro.mjs` 后解析 stdout JSON 摘要（`counts`/`summary`/`warnings`），通过独立小辅助函数写入返回结构并在非 `--json` 模式下输出 1–2 行紧凑告警至 stderr，不再静默吞掉输出。

9. **Tier 1 防 60 分钟挂起物理防线与 S1–S2 分片完成追踪**：
   - **探索出口过滤 `.env*`/凭据文件**：在 `kit/skills/dev-explore/scripts/repo-map.mjs`、`doc-locate.mjs` 与 `kit/skills/lib/doc-locator.mjs` 的目录索引、路径推荐与文本读取入口默认跳过 `.env`、`.env.*`（`.env.example`/`.env.sample`/`.env.template` 除外）、`*.pem`、`*.key` 与凭据敏感路径，并在返回中记录 `skippedSensitiveCount`；同步在 `kit/skills/dev-explore/SKILL.md` 与 `kit/skills/dev-review/SKILL.md` 明示禁读 `.env*` 与禁向系统临时目录写大文件再跨仓读取。
   - **禁向下游暴露 `os.tmpdir()` 写路径**：审计 `kit/skills/lib/git-core.mjs:266`、`signals.mjs:143`、`verify-state.mjs:42`、`critique-store.mjs:37`、`kit/skills/dev-iterate/scripts/iterate.mjs:272` 等运行期写路径，在存在 Git 仓库上下文时统一落盘至仓外 `<gitCommonDir>/project-forge-flow/tmp/`（或通过 stdout/`--out` 输出），仅在无 Git 仓库的纯降级路径保留 `os.tmpdir()`，杜绝只读子代理跨仓读取系统临时目录触发宿主权限挂起。
   - **S1–S2 分片完成度追踪**：在 `kit/skills/lib/session-state.mjs`（528L）新增 `recordExploreShardStatus(mainRoot, { shardId, status, summary })` 与 `getExploreShardProgress(mainRoot)`，记录 `survey` 规划出的 `shards[]` 完成状态并在 `session-state.json` 持久化，供 S3 装配前核验是否遗漏分片。

10. **逐字替换注入数量棘轮与同 PR 换轨注销规则（`scripts/dev/verify-injections.mjs` 410L、`scripts/dev/preflight.mjs`）**：
    - 在 `verify-injections.mjs` 与 `preflight.mjs` 落地逐字 `from -> to` 源码替换注入数量棘轮（锁定当前 602 条上限只降不增），硬阻断任何新增 `from -> to` 逐字源码替换注入条目（新增故障验证一律走契约/语义级行为断言）；
    - 明确并校验换轨注销规则：当 Wave B/C 删除或合源旧实现并补齐等价契约测试时，允许且要求在同 PR 同步注销对应旧 `injections-data-*.mjs` 条目并同步下调棘轮上限，为后续波次解铐反重构耦合税。

### 贴顶生产文件（`>= 750L`）防爆 800 行预算表

| 触达的贴顶文件 | 当前行数 | 防爆策略 | 目标行数 |
| --- | --- | --- | --- |
| `kit/skills/dev-review/scripts/review-empirical-state.mjs` | 797L | P0-1 判定逻辑落入 `kit/skills/lib/evidence-substance.mjs`（295L），本文件仅做 1 行委托调用 | `<= 797L` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 794L | `govern` JSON 摘要解析与格式化放入 `kit/skills/lib/cli.mjs` 或独立轻量辅助函数，不原地膨胀 | `<= 795L` |
| `kit/skills/dev-plan/scripts/doc-plan.mjs` | 787L | P1-9 仅改第 412 行退出码分支（净增 `<= 2` 行） | `<= 789L` |
| `kit/skills/lib/doc-locator.mjs` | 782L | `.env*`/敏感路径过滤谓词放入 `kit/skills/lib/path-intent.mjs`（156L）统一导出，本文件仅 1 行调用 | `<= 784L` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs` | 787L | 仅最小透传，不新增大段实现 | `<= 788L` |
| `scripts/survey.mjs` | 772L | P1-3/P1-10 全部落入 `survey-ecosystem.mjs`（684L）、`survey-scan.mjs`（200L）、`survey-plan.mjs`（220L） | `<= 772L` |

### 数据与状态变更

- `session-state.json` 新增可选字段 `exploreShards: { expected: string[], completed: Record<string, { at, summary }> }`，旧版文件缺省时自动归一化为空对象，100% 向后兼容。

### 异常、回退与安全边界

- 零依赖 `package.json` 若存在任意依赖或 JSON 语法错误，必须 Fail-Closed 仍要求 `node_modules`。
- `isExecutableTestSourcePath` 对非夹具路径下的可执行测试源码（如 `test/foo.test.mjs`、`tests/bar_test.rs`）删除必须继续硬阻断门禁弱化。
- `.env*` 过滤仅放行 `.env.example`/`.env.sample`/`.env.template` 样例模板，所有 `.env`、`.env.local`、`.env.toml`、`.env.production` 一律在探索出口剔除。

### 实现顺序

1. 在 `scripts/dev/fixtures-wave-a-stability.mjs (new)` 补齐覆盖 `P0-1`/`P0-2`/`P1-1`/`P1-3`/`P1-4`/`P1-9`/`P1-10`、4 处源码 Bug 与 Tier 1 防挂起的正反 Red 用例并注册至 `scripts/dev/fixtures.mjs`。
2. 修复 `P0-1`、`P0-2` 与 4 处源码实证 Bug。
3. 修复 `P1-1`、`P1-3`、`P1-4`、`P1-9`、`P1-10`。
4. 落地 Tier 1 `.env*` 过滤、`os.tmpdir()` 仓外迁移与 `session-state.mjs` S1–S2 分片追踪，同步更新 `kit/skills/dev-explore/SKILL.md` 与 `kit/skills/dev-review/SKILL.md`。
5. 运行 `node scripts/equip.mjs .` 同步 `.agents/skills/` 并跑通全套仓库门禁与故障注入。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 将独立 Bug 放进 Wave A 先行止血（已选） | 仅修不被 Wave B–D 覆盖的 7 项 R4 缺陷 + 4 处真 Bug + Tier 1 防挂起 | 零返工、立刻消除 P0/挂起阻塞、为 Wave B 清理干净回归基线 | 若全部缺陷合并进 Wave B 会导致单 PR 过大且难以定位故障注入 |
| 在 Wave A 顺手修 `P1-2`/`P1-5`/`P1-6`/`P1-7`/`P1-8`/`P1-11` | 在旧 `claims.mjs`/`visual-brief.mjs`/`session-orient.mjs` 上打补丁 | 这些模块在 Wave B/C 会被 `resolveRepoAdapter()` 与 `VisualViewModel v1` 整体替换，先打补丁必然返工 | 仅当 Wave B/C 被无限期推迟时才考虑在旧模块原地打补丁 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/evidence-substance.mjs`、`kit/skills/dev-review/scripts/review-empirical-state.mjs`、`kit/skills/dev-flow/scripts/worktree-deps.mjs` | 修改 | 零依赖 Node 豁免 `node_modules` 与空挂载（`P0-1`） | 零依赖 Node 仓审查与工作树启动 |
| `kit/skills/lib/ecosystem-registry.mjs`、`kit/skills/lib/static-gates.mjs`、`kit/skills/dev-review/scripts/review-locks.mjs` | 修改 | `isExecutableTestSourcePath` 排除纯数据夹具（`P0-2`） | 删除测试夹具文件的审查与 `edit-gate` |
| `kit/skills/dev-govern/scripts/govern-evergreen.mjs` | 修改 | 复用 `path-intent.mjs` 替换本地 `CLASSPATH_URI_RE`（`P1-1`） | `govern-audit reconcile` |
| `scripts/lib/survey-ecosystem.mjs`、`scripts/lib/review-helpers.mjs` | 修改 | `Cargo.toml` 分段取值 + `rust-toolchain.toml`（`P1-3`） | Rust Workspace 勘察与体检 |
| `kit/skills/lib/command-lex.mjs`、`kit/skills/lib/suite-inventory.mjs`、`kit/skills/lib/profile-sniffer-ci.mjs` | 修改 | `isTestCommandIntent` 白名单 + CI 副作用过滤（`P1-4`） | `survey`、`govern-tests`、`dev-iterate` |
| `kit/skills/dev-plan/scripts/doc-plan.mjs` | 修改 | `applicable: false` 返回退出码 `0`（`P1-9`） | 非规划目录执行 `doc-plan audit` |
| `scripts/lib/survey-scan.mjs`、`scripts/lib/survey-plan.mjs` | 修改 | `explorationStrategy` 脱钩 `AGENTS.md` `fill`（`P1-10`） | `--upgrade` 后 `compose-agents --check` |
| `kit/skills/lib/session-orient.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs`、`kit/skills/lib/profile.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 修改 | 修复 4 处源码实证真 Bug | 定向回弹、结构门收据复用、原则读取、生命周期钩子 |
| `kit/skills/lib/path-intent.mjs`、`kit/skills/lib/doc-locator.mjs`、`kit/skills/dev-explore/scripts/repo-map.mjs`、`doc-locate.mjs`、`kit/skills/lib/session-state.mjs`、`kit/skills/lib/git-core.mjs`、`signals.mjs`、`verify-state.mjs`、`critique-store.mjs`、`kit/skills/dev-iterate/scripts/iterate.mjs`、`kit/skills/dev-explore/SKILL.md`、`kit/skills/dev-review/SKILL.md` | 修改 | Tier 1 防挂起（`.env*` 过滤、禁下游 `os.tmpdir()`、S1–S2 分片追踪） | 只读探索子代理、审查子代理、S1–S3 接入 |
| `scripts/dev/fixtures-wave-a-stability.mjs (new)`、`scripts/dev/fixtures.mjs` | 新增 / 修改 | 全部 Wave A 正反双向回归用例 | `node scripts/dev/fixtures.mjs` |

- **对外可见的变化**：`doc-plan.mjs audit` 在无受管规划文档时退出码由 `1` 改为 `0`（并在输出中明示 `applicable: false`）；非严格态 `flow finalize`/`verify` 透出 `govern` 摘要告警；`session-state.json` 增量记录 `exploreShards`。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；核对 `scripts/dev/exit-code-parity.mjs` 与既有夹具。

## 五、冻结的验收标准

<!-- criteria:start -->
- [ ] C1: 零依赖 Node 项目与测试夹具误杀根治（对应总控 PRD `C1`）：无依赖 `package.json`（含 `node:test`）不触发 `BLOCKED_ENV_UNAVAILABLE` 且 `worktree-deps` 不创建空依赖挂载，声明任意依赖或损坏 `package.json` 时仍拦截；删除 `test/fixtures/bom.json` 等纯数据夹具不触发 `deleted-test-file` 门禁弱化，删除真实可执行测试源码（如 `test/foo.test.mjs`）仍硬阻断。
- [ ] C2: 勘察、审计与策略幂等根治（对应总控 PRD `C1`）：`govern-evergreen.mjs` 对 `jar:`/`classpath:` URI 零 stale 误报；Rust 虚拟 workspace `Cargo.toml` 不再穿透至 `[workspace.dependencies.*]` 误取依赖版本并正确解析 `rust-toolchain.toml`；`isTestCommandIntent` 与 `profile-sniffer-ci.mjs` 拦截 `--publish`/`--fix`/`--allow-dirty`/`clear-target-dir`/`pip install` 且不以未知脚本覆盖主生态测试命令；`doc-plan.mjs audit` 在 `ok: true && !applicable` 时返回退出码 `0`；`explorationStrategy` 在 `fills=0` 与 `fills=7` 下输出完全一致。
- [ ] C3: 4 处实证真 Bug 全部闭合（对应总控 PRD `C1`）：`session-orient.mjs:47` 默认 `exitCode === EXIT.FACT`（`3`，非 `undefined`）；`review-pack.mjs:510` 传入 `task`/`headSha`/`baseSha` 后干净收据 `reusedGateReceipt === true` 生效；`profile.mjs:666` 从现行 `AGENTS.md` `行事总纲` 真实提取原则行而非总是落回默认常量；`flow-lifecycle-hooks.mjs:643-661` 非严格态暴露 `govern` 摘要计数与告警而非静默吞错。
- [ ] C4: Tier 1 防 60 分钟挂起物理防线与逐字注入棘轮落地（对应总控 PRD `C1`）：探索索引与定位器默认过滤 `.env`/`.env.toml`/`.env.local` 等凭据文件（保留 `.env.example`）；Git 仓库运行期不再向下游输出或依赖 `os.tmpdir()` 中间文件；`session-state.mjs` 持久化记录并查询 S1–S2 探索分片完成度；`kit/skills/dev-explore/SKILL.md` 与 `kit/skills/dev-review/SKILL.md` 写入对应红线且满足 `KIT_SKILL_WARN_BYTES` 预算；`scripts/dev/verify-injections.mjs` 与 `scripts/dev/preflight.mjs` 落地 `from -> to` 逐字替换注入数量只降不增棘轮（新增即阻断，支持重构同 PR 注销降阈）。
- [ ] C5: 全部触达生产文件严格 `<= 800` 行，运行 `node scripts/equip.mjs .` 后，`node scripts/dev/preflight.mjs`、`node scripts/dev/gap-coverage.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/cli-parity.mjs`、`node scripts/dev/subcommand-parity.mjs`、`node scripts/dev/exit-code-parity.mjs`、`node scripts/dev/bench.mjs`、`node scripts/equip.mjs . --check`、`node scripts/compose-agents.mjs . --check`、`node scripts/review.mjs .`、`node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 与 `node scripts/dev/verify-injections.mjs --jobs 4` 全绿。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/equip.mjs .`。
- **高风险路径**：`kit/`、`scripts/lib/`。
- **故障注入预演**：独立审查对 `packageRequiresNodeModules`（注入损坏 `package.json` 放行）、`isExecutableTestSourcePath`（注入真测试源码删除误放行）、`Cargo.toml` 分段解析（注入跨段取值）与 `.env*` 过滤（注入 `.env.toml` 泄露）执行故障注入，并跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- （本轮无额外澄清补充；已按蓝图 v2 与 Round 4 法医报告全部核验精准文件路径与行号。）

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：待实现阶段补齐
- **与草案的差异**：待实现阶段补齐
- **关联同步文件**：待实现阶段补齐
