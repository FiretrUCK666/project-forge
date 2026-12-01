---
kind: spec
title: Wave A 零返工独立止血、TOML 单源与长时挂起物理防线
status: implemented
tier: L3
created: 2026-12-01
updated: 2026-12-02
issue: 311
pr: null
branch: feat/nextgen-wave-a-stability-fixes
owner: planner-nextgen-e14
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-nextgen-e14-r2, round=2, sha=7bccf6755797, summary=R2 通过：R1 全部 1 blocker + 2 major（F1-F3）实证闭合——逐字注入棘轮校准为实盘 671、实盘 4 处无条件 os.tmpdir() 路径精确无遗漏、直抽 toml-lite.mjs 零返工、scope_files 与 P0-2 经 static-gates 联动机理准确且全部行号与 >=740L 预算核验通过。)"
related_prd: ../../prd/261201-nextgen-control-plane-prd.md
related_todo: ../todo/261201-issue311-nextgen-wave-a-stability-fixes-todo.md
high_risk_paths: [kit/, scripts/lib/, scripts/dev/preflight.mjs]
task_id: nextgen-wave-a-stability-fixes
depends_on: []
scope_files: [kit/skills/lib/toml-lite.mjs, kit/skills/lib/evidence-substance.mjs, kit/skills/dev-review/scripts/review-empirical-state.mjs, kit/skills/dev-flow/scripts/worktree-deps.mjs, kit/skills/lib/ecosystem-registry.mjs, kit/skills/lib/static-gates.mjs, kit/skills/dev-review/scripts/review-locks.mjs, kit/skills/dev-govern/scripts/govern-evergreen.mjs, scripts/lib/survey-ecosystem.mjs, scripts/lib/review-helpers.mjs, kit/skills/lib/command-lex.mjs, kit/skills/lib/suite-inventory.mjs, kit/skills/lib/profile-sniffer-ci.mjs, kit/skills/dev-plan/scripts/doc-plan.mjs, scripts/lib/survey-scan.mjs, scripts/lib/survey-plan.mjs, kit/skills/lib/session-orient.mjs, kit/skills/dev-review/scripts/review-pack.mjs, kit/skills/lib/profile.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs, kit/skills/lib/cli.mjs, kit/skills/lib/path-intent.mjs, kit/skills/lib/session-state.mjs, kit/skills/dev-explore/scripts/repo-map.mjs, kit/skills/dev-explore/scripts/doc-locate.mjs, kit/skills/lib/doc-locator.mjs, kit/skills/dev-iterate/scripts/iterate.mjs, kit/skills/lib/github-client.mjs, kit/skills/lib/platform-http.mjs, scripts/lib/equip-bootstrap.mjs, kit/skills/dev-explore/SKILL.md, kit/skills/dev-review/SKILL.md, scripts/dev/verify-injections.mjs, scripts/dev/preflight.mjs, scripts/dev/fixtures-wave-a-stability.mjs, scripts/dev/fixtures.mjs]
---

# Wave A 零返工独立止血、TOML 单源与长时挂起物理防线 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（涉及 `kit/`、`scripts/lib/` 与 `scripts/dev/preflight.mjs` 高风险路径、门禁边界与零返工止血；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-02` |
| 分支 / Issue / PR | `feat/nextgen-wave-a-stability-fixes` / #311 / 未关联 |
| 负责人 / 内审状态 | planner-nextgen-e14 / `rejected (R1 -> 修订待 R2 复审)` |
| 规划态 | `autonomous`（前置依赖为空，认领总控 PRD `C1`） |
| 关联 PRD / Todo | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/archive/todo/261201-issue311-nextgen-wave-a-stability-fixes-todo.md` |

- **变更一句话**：在零返工前提下一次性根治 Round 4 遗留的 7 项独立硬缺陷（`P0-1`、`P0-2`、`P1-1`、`P1-3` 直抽 `kit/skills/lib/toml-lite.mjs (new)`、`P1-4`、`P1-9`、`P1-10`）、4 处源码实证真 Bug、后台 60 分钟挂起物理隐患（含 4 处实盘无条件 `os.tmpdir()` 治理），并施加实盘 **671** 条逐字替换注入数量棘轮与同 PR 注销规则。

## 系统变更全景

```mermaid
flowchart LR
  P0["P0 零依赖与夹具"] --> Gate["门禁与审查"]
  Toml["toml-lite分段"] --> Survey["勘察与规划"]
  Bug["4处源码真Bug"] --> Flow["定向与钩子"]
  T1["防挂起与671棘轮"] --> Explore["探索与门禁"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/evidence-substance.mjs`、`kit/skills/dev-review/scripts/review-empirical-state.mjs`、`kit/skills/dev-flow/scripts/worktree-deps.mjs` | 修改 | 根治 `P0-1`：零依赖 Node 包免 `node_modules` 硬阻断与免空挂载 |
| `kit/skills/lib/ecosystem-registry.mjs`、`kit/skills/lib/static-gates.mjs`、`kit/skills/dev-review/scripts/review-locks.mjs` | 修改 | 根治 `P0-2`：`static-gates.mjs:detectGateWeakening` 仅拦截可执行测试源码删除，`review-locks.mjs:649-656` 经其联动核验不再误杀数据夹具 |
| `kit/skills/dev-govern/scripts/govern-evergreen.mjs` | 修改 | 根治 `P1-1`：删本地 `CLASSPATH_URI_RE`，复用 `kit/skills/lib/path-intent.mjs` |
| `kit/skills/lib/toml-lite.mjs (new)`、`scripts/lib/survey-ecosystem.mjs`、`scripts/lib/review-helpers.mjs` | 新增 / 修改 | 根治 `P1-3`（免 Wave C1 返工）：落地单一 `[section]` 感知 `toml-lite.mjs (new)` 解析 `Cargo.toml` 版本/`publish` 与 `rust-toolchain.toml` |
| `kit/skills/lib/command-lex.mjs`、`kit/skills/lib/suite-inventory.mjs`、`kit/skills/lib/profile-sniffer-ci.mjs` | 修改 | 根治 `P1-4`：`isTestCommandIntent` 改为显式测试白名单 + 过滤 CI 副作用运维脚本 |
| `kit/skills/dev-plan/scripts/doc-plan.mjs` | 修改 | 根治 `P1-9`：`audit` 在 `ok: true && !applicable` 时返回退出码 `0` |
| `scripts/lib/survey-scan.mjs`、`scripts/lib/survey-plan.mjs` | 修改 | 根治 `P1-10`：`explorationStrategy` 与 `AGENTS.md` `fill` 完全脱钩 |
| `kit/skills/lib/session-orient.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs`、`kit/skills/lib/profile.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`kit/skills/lib/cli.mjs` | 修改 | 根治 4 处源码实证 Bug：`EXIT.PRECONDITION -> EXIT.FACT`、补传 `assessStructuralGate` 参数、修复 `行事总纲` 正则、非严格态透出 `govern` 摘要 |
| `kit/skills/lib/path-intent.mjs`、`doc-locator.mjs`、`repo-map.mjs`、`doc-locate.mjs`、`session-state.mjs`、`iterate.mjs`、`github-client.mjs`、`platform-http.mjs`、`equip-bootstrap.mjs` | 修改 | Tier 1 防 60 分钟挂起：探索出口滤 `.env*`/凭据、治理实盘 4 处无条件 `os.tmpdir()`、`session-state.mjs` 补 S1–S2 分片追踪 |
| `scripts/dev/verify-injections.mjs`、`scripts/dev/preflight.mjs` | 修改 | 增补 ①：对 64 份 `injections-data-*.mjs`（实盘 **671** 条 `from -> to` 逐字替换注入）施加只降不增数量棘轮并确立同 PR 换轨注销规则 |

## 一、背景与边界声明

- **要改什么**：仅修补后续波次不会被整体替换覆盖的独立硬缺陷，并将 P1-3 的 `[section]` 感知 TOML 解析直接抽成单源 `kit/skills/lib/toml-lite.mjs (new)` 供 Wave C1 直接复用，确保零返工；同时按实盘代码审计治理 4 处无条件写 `os.tmpdir()` 的生产路径，并施加实盘 `671` 条逐字注入棘轮。
- **不改什么**：不提前修补将在 Wave B 被 `resolveRepoAdapter()`/`session-orient.mjs`/`triage-rules.mjs` 整体重构替代的 `P1-2`、`P1-6`、`P1-7`、`P1-8`、`P1-11`，也不改将在 Wave C1 被 `VisualViewModel v1` 翻转替代的 `P1-5`；不改动已优先使用 `<gitCommonDir>` 的 `git-core.mjs`/`signals.mjs`/`verify-state.mjs`/`critique-store.mjs`。
- **本期不做**：不新建 `.project-forge/adapter.json (new)` 或 `cli-envelope.mjs`（归 Wave B）；不改动 Visual 渲染架构（归 Wave C1）；不改分发方式（归 Wave D）。
- **复用既有模块**：`kit/skills/lib/path-intent.mjs`、`kit/skills/lib/ecosystem-registry.mjs`、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/credential-scan.mjs`、`kit/skills/lib/session-state.mjs`。
- **架构基线关系**：严格遵守 `docs/TDD.md` 与 `AGENTS.md` `arch-rules`：`kit/` 零反向导入 `scripts/lib/` 或 `scripts/dev/`，全仓生产文件 `<= 800` 行且 `SCC = 0`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **P0-1 零依赖 Node 项目豁免 `node_modules`（`kit/skills/lib/evidence-substance.mjs:192-193,248-263`、`kit/skills/dev-review/scripts/review-empirical-state.mjs:662-683`、`kit/skills/dev-flow/scripts/worktree-deps.mjs:60-65`）**：
   - 在 `evidence-substance.mjs`（295L）新增单源导出 `packageRequiresNodeModules(pkgDir)`：解析最近 `package.json`，若 `dependencies`、`devDependencies`、`optionalDependencies`、`peerDependencies` 均为空对象或未声明且无非空 `workspaces`（数组或 `.packages`），返回 `false`。
   - `hasMissingNodeModulesForCmd`、`review-empirical-state.mjs:662-683` 与 `worktree-deps.mjs:60-65` 统一消费该函数：`false` 时不报 `BLOCKED_ENV_UNAVAILABLE`，且 `worktree-deps.mjs` 跳过挂载该无依赖单元。
   - **反面边界**：`package.json` 损坏/不可读或声明任意依赖项时仍 Fail-Closed 要求 `node_modules`。

2. **P0-2 删除测试数据夹具不误判为门禁弱化（`kit/skills/lib/ecosystem-registry.mjs:336-341`、`kit/skills/lib/static-gates.mjs:531,536-538`、`kit/skills/dev-review/scripts/review-locks.mjs:649-656`）**：
   - 在 `ecosystem-registry.mjs`（396L）导出单源 `isExecutableTestSourcePath(relPath)`：要求 `isTestFilePath(relPath) && CODE_EXT_RE.test(relPath) && !FIXTURE_FILE_RE.test(relPath)`（排除 `fixtures/`、`__fixtures__/`、`testdata/` 及 `.json`/`.yaml`/`.yml`/`.toml`/`.csv`/`.sql`/`.xml`/`.snap` 等数据文件）。
   - `static-gates.mjs` 的 `detectGateWeakeningInEntry` 改调 `isExecutableTestSourcePath(rel)`，`review-locks.mjs:649-656` 经调用 `static-gates.mjs:detectGateWeakening` 联动获得一致判定（仅拦截可执行测试源码删除，如示例路径 `test/foo.test.mjs`，不误杀示例路径 `test/fixtures/bom.json` 等纯数据夹具清理）。

3. **P1-1 `govern-evergreen.mjs` 接入 `path-intent.mjs`（`kit/skills/dev-govern/scripts/govern-evergreen.mjs:22,26,33,46-73`）**：
   - 删除本地硬编码 `CLASSPATH_URI_RE`，直接导入并调用 `kit/skills/lib/path-intent.mjs` 的 `isUriWithScheme` 与 `resolveRepoPathWithMonorepoFallback`，消灭 `jar:`/`classpath:`/`file:` 等 URI 产生的 stale 误报。

4. **P1-3 直接抽离单源 `[section]` 感知 `kit/skills/lib/toml-lite.mjs (new)`（供 `scripts/lib/survey-ecosystem.mjs:165-174`、`scripts/lib/review-helpers.mjs:411-418` 与后续 Wave C1 共享）**：
   - 在 `kit/skills/lib/toml-lite.mjs (new)` 实现零依赖 `[section]` 作用域 TOML 解析原语（`parseTomlSections` / `getTomlSectionField`），严格限定仅在 `[package]` 或 `[workspace.package]` 段内读取 `version` 与 `publish`，绝不穿透至 `[workspace.dependencies.*]` 或 `[dependencies.*]`。
   - 区分虚拟 `[workspace]` 根（无 `[package]`）与私有应用包（`publish = false`）；同步复用 `toml-lite.mjs (new)` 探测并解析 `rust-toolchain.toml`（或 `rust-toolchain`）中的 `channel`。

5. **P1-4 `isTestCommandIntent` 白名单与 CI 副作用脚本过滤（`kit/skills/lib/command-lex.mjs:279-285`、`kit/skills/lib/suite-inventory.mjs:186-198`、`kit/skills/lib/profile-sniffer-ci.mjs:291-318,350-372`）**：
   - `command-lex.mjs:279-285` 将 `isTestCommandIntent` 从 default-allow 改为显式测试意图白名单，排除清理/发布/安装/运维脚本（如 `clear-target-dir`、`github-*.py`、`pip install`）。
   - `profile-sniffer-ci.mjs:291-318,350-372` 过滤含 `--publish`、`--fix`、`--allow-dirty`、文件重定向写入或运维脚本路径的命令，且未知生态脚本不得覆盖已探测主生态的验证命令。

6. **P1-9 `doc-plan.mjs audit` 空规划范围返回退出码 `0`（`kit/skills/dev-plan/scripts/doc-plan.mjs:412`）**：
   - 当 `batch.ok === true && !batch.applicable` 时退出码设为 `EXIT.OK`（`0`），在 `--json` 与文本输出清晰标明 `applicable: false`；仅真实审计失败返回非零。

7. **P1-10 `explorationStrategy` 与 `AGENTS.md` `fill` 脱钩（`scripts/lib/survey-scan.mjs:168-180`、`scripts/lib/survey-plan.mjs:76-90`）**：
   - `explorationStrategy` 仅依据仓库客观文件数、代码行数与生态数量计算，彻底移除对 `AGENTS.md` 当前是否含 `fill` 标记的自指依赖，确保 `--upgrade` 后幂等零震荡。

8. **4 处实证源码真 Bug 精确根治**：
   - `kit/skills/lib/session-orient.mjs:47`：`exitCode = EXIT.PRECONDITION`（`undefined`）修正为 `exitCode = EXIT.FACT`（`3`）。
   - `kit/skills/dev-review/scripts/review-pack.mjs:510`：`assessStructuralGate` 补传 `task`、`headSha`、`baseSha`（与 `kit/skills/dev-review/scripts/review-gates.mjs:387,408` 对齐），恢复干净收据复用。
   - `kit/skills/lib/profile.mjs:666`：`readAgentsPrincipleLines` 标题正则更新为同时匹配现行模板（`准则|信任倒金字塔|改前改后`）与旧版标题（`四条准则与高维认知|先例与反证研究`）。
   - `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs:643-661`：非严格态解析 `govern` JSON 摘要（格式化辅助落于 `kit/skills/lib/cli.mjs`）并在非 `--json` 模式下输出 1–2 行紧凑告警至 stderr，不再吞错。

9. **Tier 1 防 60 分钟挂起物理防线（实盘审计修正版）与 S1–S2 分片完成追踪**：
   - **探索出口过滤 `.env*`/凭据文件**：在 `kit/skills/lib/path-intent.mjs`（156L）导出敏感路径谓词 `isSensitiveCredentialPath(relPath)`，由 `repo-map.mjs`、`doc-locate.mjs`、`doc-locator.mjs` 默认跳过 `.env`、`.env.*`（仅放行 `.env.example`/`.env.sample`/`.env.template`）、`*.pem`、`*.key` 并返回 `skippedSensitiveCount`；同步在 `kit/skills/dev-explore/SKILL.md` 与 `kit/skills/dev-review/SKILL.md` 写明红线。
   - **实盘 4 处无条件 `os.tmpdir()` 治理**（经源码核实 `git-core.mjs`/`signals.mjs`/`verify-state.mjs`/`critique-store.mjs` 已优先 `<gitCommonDir>` 无需返工）：
     1. `kit/skills/dev-iterate/scripts/iterate.mjs:272`：将 `mkdtempSync(join(tmpdir(), 'pf-iter-run-'))` 改为优先落盘于 `<gitCommonDir>/project-forge-iterate/tmp/`（非 Git 仓才回退 `os.tmpdir()`），绝不向下游输出跨仓系统临时路径；
     2. `kit/skills/lib/github-client.mjs:57`：对 `gh` CLI 临时正文文件优先使用 `<gitCommonDir>/project-forge-flow/tmp/`（当调用方传入 `cwd`/`gitDir` 时）并强保 `finally` 立即 `unlinkSync`；
     3. `kit/skills/lib/platform-http.mjs:467`：同理优先使用仓库 `gitCommonDir` 仓外临时目录并 `finally` 清理，无仓库上下文时才回退 `os.tmpdir()`；
     4. `scripts/lib/equip-bootstrap.mjs:294`：`emptyBootstrapTplDir` 仅在空目录 `git init` 模板隔离期瞬时使用且全程不向外暴露路径，补充严格 `finally` 清理与权限收敛核验（若已有 `.git` 则跳过临时目录）。
   - **S1–S2 分片完成度追踪**：在 `kit/skills/lib/session-state.mjs`（528L）新增 `recordExploreShardStatus` 与 `getExploreShardProgress`，持久化记录 `exploreShards` 供 S3 装配前核验。

10. **增补 ① 逐字替换注入数量棘轮与同 PR 换轨注销规则（`scripts/dev/verify-injections.mjs` 410L、`scripts/dev/preflight.mjs`）**：
    - 在 `verify-injections.mjs` 与 `preflight.mjs` 落地逐字 `from -> to` 源码替换注入数量棘轮，锁定实盘基线 **`671`**（`INJECTIONS.length === 671`，只降不增），硬阻断任何新增 `from -> to` 逐字替换注入条目；
    - 确立换轨注销规则：当 Wave B/C1/C2 删除或合源旧实现并补齐等价契约测试时，允许且要求在同 PR 同步注销对应旧 `injections-data-*.mjs` 条目并同步下调棘轮上限。

### 贴顶生产文件（`>= 750L` 与临近线）防爆 800 行预算表

| 触达的贴顶文件 | 当前行数 | 防爆策略 | 目标行数 |
| --- | --- | --- | --- |
| `kit/skills/dev-review/scripts/review-empirical-state.mjs` | 797L | P0-1 判定逻辑落入 `kit/skills/lib/evidence-substance.mjs`（295L），本文件仅 1 行委托 | `<= 797L` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 794L | `govern` JSON 摘要格式化落入 `kit/skills/lib/cli.mjs`（739L），本文件不原地膨胀 | `<= 795L` |
| `kit/skills/dev-plan/scripts/doc-plan.mjs` | 787L | P1-9 仅改第 412 行退出码分支（净增 `<= 2` 行） | `<= 789L` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs` | 787L | 仅最小透传，不新增大段实现 | `<= 788L` |
| `kit/skills/lib/doc-locator.mjs` | 782L | `.env*`/敏感路径过滤谓词放入 `kit/skills/lib/path-intent.mjs`（156L），本文件仅 1 行调用 | `<= 784L` |
| `kit/skills/lib/github-client.mjs` | 749L | 仓外临时目录选择复用 `kit/skills/lib/git-core.mjs` 现有辅助，净增 `<= 4` 行 | `<= 755L` |

### 数据与状态变更

- `session-state.json` 新增可选字段 `exploreShards: { expected: string[], completed: Record<string, { at, summary }> }`，旧文件缺省自动归一化为空对象。

### 异常、回退与安全边界

- 零依赖 `package.json` 若存在任意依赖或 JSON 语法错误，必须 Fail-Closed 仍要求 `node_modules`。
- `isExecutableTestSourcePath` 对非夹具路径下的可执行测试源码删除必须继续硬阻断门禁弱化。
- `.env*` 过滤仅放行 `.env.example`/`.env.sample`/`.env.template` 样例模板；实盘 4 处 `os.tmpdir()` 治理必须保证无 Git 仓时优雅回退且 `finally` 无残留文件。

### 实现顺序

1. 在 `scripts/dev/fixtures-wave-a-stability.mjs (new)` 补齐覆盖 `P0-1`/`P0-2`/`P1-1`/`P1-3`（`toml-lite.mjs (new)`）/`P1-4`/`P1-9`/`P1-10`、4 处源码 Bug、Tier 1 `.env*`/4 处 `os.tmpdir()`/分片追踪与 `671` 棘轮的正反 Red 用例并挂入 `scripts/dev/fixtures.mjs`。
2. 落盘 `kit/skills/lib/toml-lite.mjs (new)`，修复 `P0-1`、`P0-2` 与 4 处源码实证 Bug。
3. 修复 `P1-1`、`P1-3`、`P1-4`、`P1-9`、`P1-10`。
4. 落地 Tier 1 `.env*` 过滤、4 处实盘无条件 `os.tmpdir()` 治理、`session-state.mjs` S1–S2 分片追踪与 `verify-injections.mjs`/`preflight.mjs` 的 `671` 棘轮，同步 `kit/skills/dev-explore/SKILL.md` 与 `kit/skills/dev-review/SKILL.md`。
5. 运行 `node scripts/equip.mjs .` 同步 `.agents/skills/` 并跑通全套仓库门禁与故障注入。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| Wave A 直接抽离 `toml-lite.mjs (new)`（已选） | 在修复 P1-3 时一步落盘 `[section]` 感知 `kit/skills/lib/toml-lite.mjs (new)` | 供 `survey-ecosystem.mjs`、`review-helpers.mjs` 与 Wave C1 直接复用，避免先写局部正则再在 Wave C1 返工 | 无 |
| 在 Wave A 顺手修 `P1-2`/`P1-5`/`P1-6`/`P1-7`/`P1-8`/`P1-11` | 在旧 `claims.mjs`/`visual-brief.mjs`/`session-orient.mjs` 上打补丁 | 这些模块在 Wave B/C1 会被整体替换，先打补丁必然返工 | 仅当 Wave B/C1 被无限期推迟时 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/toml-lite.mjs (new)`、`scripts/lib/survey-ecosystem.mjs`、`scripts/lib/review-helpers.mjs` | 新增 / 修改 | 单源 `[section]` 感知 TOML 解析 `Cargo.toml` 与 `rust-toolchain.toml`（`P1-3`） | Rust Workspace 勘察、体检与 Wave C1 复用 |
| `kit/skills/lib/evidence-substance.mjs`、`kit/skills/dev-review/scripts/review-empirical-state.mjs`、`kit/skills/dev-flow/scripts/worktree-deps.mjs` | 修改 | 零依赖 Node 豁免 `node_modules` 与空挂载（`P0-1`） | 零依赖 Node 仓审查与工作树启动 |
| `kit/skills/lib/ecosystem-registry.mjs`、`kit/skills/lib/static-gates.mjs`、`kit/skills/dev-review/scripts/review-locks.mjs` | 修改 | `isExecutableTestSourcePath` 接入 `detectGateWeakening` 并经 `review-locks.mjs:649-656` 联动（`P0-2`） | 删除测试数据夹具的审查与 `edit-gate` |
| `kit/skills/dev-govern/scripts/govern-evergreen.mjs`、`kit/skills/lib/command-lex.mjs`、`suite-inventory.mjs`、`profile-sniffer-ci.mjs`、`doc-plan.mjs`、`survey-scan.mjs`、`survey-plan.mjs` | 修改 | 根治 `P1-1`、`P1-4`、`P1-9`、`P1-10` | 勘察、体检、规划审计与升级幂等 |
| `kit/skills/lib/session-orient.mjs`、`review-pack.mjs`、`profile.mjs`、`flow-lifecycle-hooks.mjs`、`flow-lifecycle-helpers.mjs`、`cli.mjs` | 修改 | 修复 4 处源码实证真 Bug | 定向回弹、结构门收据复用、原则读取、生命周期钩子 |
| `kit/skills/lib/path-intent.mjs`、`doc-locator.mjs`、`repo-map.mjs`、`doc-locate.mjs`、`session-state.mjs`、`iterate.mjs`、`github-client.mjs`、`platform-http.mjs`、`equip-bootstrap.mjs`、`kit/skills/dev-explore/SKILL.md`、`kit/skills/dev-review/SKILL.md` | 修改 | Tier 1 防挂起（`.env*` 过滤、4 处实盘无条件 `os.tmpdir()` 治理、S1–S2 分片追踪） | 只读探索、审查子代理、迭代执行与 S1–S3 接入 |
| `scripts/dev/verify-injections.mjs`、`scripts/dev/preflight.mjs`、`scripts/dev/fixtures-wave-a-stability.mjs (new)`、`scripts/dev/fixtures.mjs` | 新增 / 修改 | 671 条逐字注入只降不增棘轮 + 同 PR 注销规则 + Wave A 正反双向夹具 | 全仓故障注入门禁与回归测试 |

- **对外可见的变化**：`doc-plan.mjs audit` 在无受管规划文档时退出码由 `1` 改为 `0`（明示 `applicable: false`）；非严格态 `flow finalize`/`verify` 透出 `govern` 摘要告警；`session-state.json` 增量记录 `exploreShards`。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；核对 `scripts/dev/exit-code-parity.mjs` 与既有夹具。

## 五、冻结的验收标准

<!-- criteria:start -->
- [x] C1: 零依赖 Node 项目与测试夹具误杀根治（对应总控 PRD `C1`）：无依赖 `package.json`（含 `node:test`）不触发 `BLOCKED_ENV_UNAVAILABLE` 且 `worktree-deps` 不创建空依赖挂载，声明任意依赖或损坏 `package.json` 时仍拦截；`static-gates.mjs:detectGateWeakening` 接入 `isExecutableTestSourcePath` 并经 `review-locks.mjs:649-656` 联动校验，删除纯数据夹具（如示例路径 `test/fixtures/bom.json`）不触发 `deleted-test-file` 门禁弱化，删除真实可执行测试源码（如示例路径 `test/foo.test.mjs`）仍硬阻断。
- [x] C2: 勘察、TOML 单源、审计与策略幂等根治（对应总控 PRD `C1`）：`govern-evergreen.mjs` 对 `jar:`/`classpath:` URI 零 stale 误报；`kit/skills/lib/toml-lite.mjs (new)` 成为 `[section]` 感知 TOML 单源，Rust 虚拟 workspace `Cargo.toml` 不再穿透至 `[workspace.dependencies.*]` 误取依赖版本并正确解析 `rust-toolchain.toml`；`isTestCommandIntent` 与 `profile-sniffer-ci.mjs` 拦截 `--publish`/`--fix`/`--allow-dirty`/`clear-target-dir`/`pip install` 且不以未知脚本覆盖主生态测试命令；`doc-plan.mjs audit` 在 `ok: true && !applicable` 时返回退出码 `0`；`explorationStrategy` 在 `fills=0` 与 `fills=7` 下输出完全一致。
- [x] C3: 4 处实证真 Bug 全部闭合（对应总控 PRD `C1`）：`session-orient.mjs:47` 默认 `exitCode === EXIT.FACT`（`3`，非 `undefined`）；`review-pack.mjs:510` 传入 `task`/`headSha`/`baseSha` 后干净收据 `reusedGateReceipt === true` 生效；`profile.mjs:666` 从现行 `AGENTS.md` `行事总纲` 真实提取原则行而非总是落回默认常量；`flow-lifecycle-hooks.mjs:643-661` 非严格态暴露 `govern` 摘要计数与告警而非静默吞错。
- [x] C4: Tier 1 防 60 分钟挂起物理防线与 671 逐字注入棘轮落地（对应总控 PRD `C1`）：探索索引与定位器经 `path-intent.mjs:isSensitiveCredentialPath` 默认过滤 `.env`/`.env.toml`/`.env.local` 等凭据文件（保留 `.env.example`）；实盘 4 处无条件 `os.tmpdir()`（`iterate.mjs:272`、`github-client.mjs:57`、`platform-http.mjs:467`、`equip-bootstrap.mjs:294`）完成仓外迁治与 `finally` 清理，Git 仓库运行期不再向下游暴露 `os.tmpdir()` 中间文件；`session-state.mjs` 持久化记录并查询 S1–S2 探索分片完成度；`kit/skills/dev-explore/SKILL.md` 与 `kit/skills/dev-review/SKILL.md` 写入对应红线且满足 `KIT_SKILL_WARN_BYTES` 预算；`scripts/dev/verify-injections.mjs` 与 `scripts/dev/preflight.mjs` 落地实盘 `671` 条（`INJECTIONS.length === 671`）`from -> to` 逐字替换注入数量只降不增棘轮并确立同 PR 换轨注销规则。
- [x] C5: 全部触达生产文件严格 `<= 800` 行，运行 `node scripts/equip.mjs .` 后，`node scripts/dev/preflight.mjs`、`node scripts/dev/gap-coverage.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/cli-parity.mjs`、`node scripts/dev/subcommand-parity.mjs`、`node scripts/dev/exit-code-parity.mjs`、`node scripts/dev/bench.mjs`、`node scripts/equip.mjs . --check`、`node scripts/compose-agents.mjs . --check`、`node scripts/review.mjs .`、`node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 与 `node scripts/dev/verify-injections.mjs --jobs 4` 全绿。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/equip.mjs .`。
- **高风险路径**：`kit/`、`scripts/lib/`、`scripts/dev/preflight.mjs`。
- **故障注入预演**：独立审查对 `packageRequiresNodeModules`（损坏 `package.json` 放行）、`isExecutableTestSourcePath`（真测试源码删除误放行）、`toml-lite.mjs (new)`（跨段取值）与 `isSensitiveCredentialPath`（`.env.toml` 泄露）执行故障注入，并跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- 已确认（Critic R1 退回全量闭环修订）：将逐字注入棘轮上限从 `602` 校准为实盘 `671`；按实盘代码重写 4 处无条件 `os.tmpdir()` 清单（`iterate.mjs:272`、`github-client.mjs:57`、`platform-http.mjs:467`、`equip-bootstrap.mjs:294`）；将 P1-3 分段 TOML 直接抽为 `kit/skills/lib/toml-lite.mjs (new)` 免 Wave C1 返工；补齐 `path-intent.mjs`/`cli.mjs` 等 `scope_files` 并精确写明 `review-locks.mjs:649-656` 经 `static-gates.mjs:detectGateWeakening` 联动机理。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：
  - `P0-1`：`kit/skills/lib/evidence-substance.mjs` 新增 `packageRequiresNodeModules(pkgDir)` 并在 `hasMissingNodeModulesForCmd`、`kit/skills/dev-review/scripts/review-empirical-state.mjs`（797L）与 `kit/skills/dev-flow/scripts/worktree-deps.mjs` 统一消费；零依赖且无非空 `node_modules` 的 Node 单元免阻断且免空挂载，主仓存在非空 `node_modules` 或声明依赖/损坏 `package.json` 仍 Fail-Closed。
  - `P0-2`：`kit/skills/lib/ecosystem-registry.mjs` 导出 `isExecutableTestSourcePath(relPath)`，接入 `kit/skills/lib/static-gates.mjs:detectGateWeakeningInEntry` 并经 `review-locks.mjs:649-656` 联动生效。
  - `P1-1`/`P1-3`/`P1-4`/`P1-9`/`P1-10`：`govern-evergreen.mjs` 改调 `path-intent.mjs` 的 `isUriWithScheme` 与 `resolveRepoPathWithMonorepoFallback`；新建 `[section]` 感知单源 `kit/skills/lib/toml-lite.mjs`（310L）接入 `scripts/lib/survey-ecosystem.mjs` 与 `scripts/lib/review-helpers.mjs`；`command-lex.mjs`/`suite-inventory.mjs`/`profile-sniffer-ci.mjs` 收紧白名单并过滤副作用与未知脚本；`doc-plan.mjs`（787L）空规划审计退 `0`；`survey-scan.mjs` 与 `survey-plan.mjs` 将 `explorationStrategy` 与 `AGENTS.md` `fill` 脱钩。
  - 4 处实证真 Bug：`session-orient.mjs` 默认 `EXIT.FACT`；`review-pack.mjs` 为 `collectGateWeakeningHits` 与 `assessStructuralGate` 补传 `task`/`headSha`/`baseSha`/`devProfile` 恢复 `reusedGateReceipt`；`profile.mjs` 更新 `行事总纲` 标题正则兼容新旧模板；`cli.mjs:summarizeGovernHookOutput` 配合 `flow-lifecycle-hooks.mjs`（795L）/`flow-lifecycle-helpers.mjs`（788L）/`flow-lifecycle-finalize.mjs`/`flow-lifecycle.mjs` 透出非严格态 `govern` 摘要与 stderr 告警。
  - Tier 1 防挂起与 671 棘轮：`path-intent.mjs:isSensitiveCredentialPath` 接入 `doc-locator.mjs`（784L）/`doc-locate.mjs`/`repo-map.mjs` 并更新 `dev-explore/SKILL.md` 与 `dev-review/SKILL.md`；在 `kit/skills/lib/git-index-fast.mjs`（经 `git-fast.mjs`/`git.mjs` 导出）落盘 `resolveScopedTempDir` 统一治理 `iterate.mjs`、`github-client.mjs`（750L）与 `platform-http.mjs`，并在 `equip-bootstrap.mjs` 收敛 `withEmptyGitTemplateDir` 权限与 `finally` 清理；`session-state.mjs` 补齐 `recordExploreShardStatus`/`getExploreShardProgress`；在 `scripts/dev/injections-data.mjs` 定义 `VERBATIM_INJECTION_RATCHET_MAX = 671` 与 `evaluateVerbatimInjectionRatchet` 并由 `scripts/dev/verify-injections.mjs` 与 `scripts/dev/preflight.mjs` 共同消费，确保全仓 `SCC = 0`。
- **与草案的差异**：
  - `resolveScopedTempDir` 放入低行数的 `kit/skills/lib/git-index-fast.mjs` 并经 `git-fast.mjs`/`git.mjs` 聚合导出，避免逼近 800 行的 `git-core.mjs` 膨胀；
  - `VERBATIM_INJECTION_RATCHET_MAX` 与 `evaluateVerbatimInjectionRatchet` 定义在叶子模块 `scripts/dev/injections-data.mjs` 并由 `verify-injections.mjs` 重导出、`preflight.mjs` 直接引用，消除 `preflight -> verify-injections -> fixtures-helpers -> preflight` 循环依赖（保持 `SCC = 0`）；
  - `review-pack.mjs` 同并在第 381 与 505 行的 `collectGateWeakeningHits` 补齐 `task`/`headSha`/`baseSha`/`devProfile`，防止其先一步覆盖 `gate-receipt` 缓存导致 `assessStructuralGate` 无法复用；
  - `worktree-deps.mjs` 保留主仓物理存在非空 `node_modules` 时的共享/毒化扫描，仅对零依赖且无非空 `node_modules` 的单元跳过挂载，兼顾 monorepo 子包及存量行为断言；
  - 同步更新 3 处与 Wave A 新契约直接冲突的旧夹具（`fixtures-onboarding-routing-rootfix.mjs`、`fixtures-docs.mjs`、`fixtures-flow-defects.mjs`），保持原有故障注入覆盖不降级。
- **关联同步文件**：
  - `node scripts/equip.mjs .` 同步 `.agents/skills/` 全部托管文件与 `.agents/skills/.pf-manifest.json`（含新增 `.agents/skills/lib/toml-lite.mjs`）；
  - `docs/feature-map.json` 登记 `kit/skills/lib/toml-lite.mjs` 与 `scripts/dev/fixtures-wave-a-stability.mjs`，并经 `verify-tools.mjs render` 同步 `docs/architecture-map.html`；
  - 新增 `scripts/dev/fixtures-wave-a-stability.mjs`（760L，11 组正反双向断言）并挂入 `scripts/dev/fixtures.mjs`。
