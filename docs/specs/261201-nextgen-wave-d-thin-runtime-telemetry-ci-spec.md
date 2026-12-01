---
kind: spec
title: Wave D 薄发现桩运行时解耦、遥测提案、删警察与语义故障矩阵收口
status: draft
tier: L3
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
branch: feat/nextgen-wave-d-thin-runtime-telemetry-ci
owner: planner-nextgen-e14
plan_mode: autonomous
approved: false
implemented: false
plan_critique: pending
related_prd: ../prd/261201-nextgen-control-plane-prd.md
related_todo: ../todo/261201-nextgen-wave-d-thin-runtime-telemetry-ci-todo.md
task_id: nextgen-wave-d-thin-runtime-telemetry-ci
depends_on: [nextgen-wave-a-stability-fixes, nextgen-wave-b-adapter-aci-core, nextgen-wave-c-visual-ergonomics-gates]
high_risk_paths: [kit/, scripts/lib/, templates/, SKILL.md, AGENTS.md, .gitattributes, .github/workflows/, scripts/dev/preflight.mjs]
scope_files: [scripts/lib/equip-runtime.mjs, templates/pf-run.mjs, templates/ci-gitlab.yml, templates/ci-generic.sh, kit/skills/lib/import-graph-scc.mjs, kit/skills/lib/user-preferences.mjs, scripts/dev/eval-routing-refusal.mjs, scripts/dev/fixtures-schema-compat.mjs, scripts/dev/fixtures-cross-layer-contract.mjs, scripts/dev/fixtures-semantic-faults.mjs, scripts/dev/cli-parity.mjs, scripts/dev/subcommand-parity.mjs, scripts/dev/verify-injections.mjs, scripts/dev/merge-gate.mjs, scripts/equip.mjs, scripts/equip-ci.mjs, scripts/lib/equip-bootstrap.mjs, scripts/lib/equip-upgrade.mjs, scripts/lib/equip-integrity.mjs, scripts/lib/protocol.mjs, scripts/review.mjs, scripts/lib/review-helpers.mjs, scripts/handoff.mjs, scripts/update.mjs, templates/githooks-pre-push.sh, .gitattributes, .github/workflows/check.yml, kit/skills/lib/import-graph.mjs, kit/skills/dev-edit/scripts/edit-gate.mjs, kit/skills/dev-govern/scripts/govern-checks.mjs, kit/skills/dev-govern/scripts/govern-retro.mjs, kit/skills/dev-govern/scripts/govern-state.mjs, kit/skills/dev-govern/scripts/release-prep-collect.mjs, kit/skills/dev-govern/scripts/release-prep-lib.mjs, scripts/dev/preflight.mjs, scripts/dev/preflight-kernel-parity.mjs, scripts/dev/e2e-zip-harness.mjs, references/collaboration.md, docs/TDD.md, AGENTS.md, README.md, README.en.md, docs/feature-map.json, SKILL.md]
---

# Wave D 薄发现桩运行时解耦、遥测提案、删警察与语义故障矩阵收口 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（默认分发形态切换、多语 `SCC=0`、遥测提案、删除事后警察与 602 条逐字注入收敛、协同文档配方与全仓文档对齐；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / Issue / PR | `feat/nextgen-wave-d-thin-runtime-telemetry-ci` / 未关联 / 未关联 |
| 负责人 / 内审状态 | planner-nextgen-e14 / `pending` |
| 规划态 | `autonomous`（前置依赖 Wave A、Wave B、Wave C 全部合入，认领总控 PRD `C6`、`C7`、`C8`） |
| 关联 PRD / Todo | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/todo/261201-nextgen-wave-d-thin-runtime-telemetry-ci-todo.md` |

- **变更一句话**：将默认装配解耦为「薄发现桩 + ~30L `pf-run.mjs` 定位器 + 锁版本外部运行时（保留 `--vendor` 兜底）」，反哺多语 `import-graph` `SCC=0` 守卫，落地 `govern-retro` 手术级 `adapter.json` Diff 提案与 `rejected-findings.json`、GitLab/通用 CI、白名单 `preferences.md`、`release-prep` 适配、维护者离线 Eval，整文件删除 `cli-parity.mjs`/`subcommand-parity.mjs` 并将 602 条逐字注入收敛为历史兼容金丝雀、跨层契约矩阵与 ~25–40 条语义级故障测试，补齐面向人的 Swarm 与 `pf-run.mjs guard` 协同配方并完成 Round 5 三仓盲测收口。

## 系统变更全景

```mermaid
flowchart LR
  Stub["薄发现桩与定位器"] --> Run["锁版本外部运行时"]
  Graph["多语SCC零守卫"] --> Gate["编辑与治理门禁"]
  Tel["遥测压缩提案"] --> Diff["入库配置Diff"]
  Mat["契约与语义故障阵"] --> Close["Round5盲测收口"]
  Eval["离线回归Eval"] --> Close
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `scripts/lib/equip-runtime.mjs (new)`、`templates/pf-run.mjs (new)`、`scripts/equip.mjs`、`equip-ci.mjs`、`templates/githooks-pre-push.sh`、`.gitattributes`、`scripts/lib/protocol.mjs` | 新增 / 修改 | 默认薄发现桩（~150–300L 侵入）+ 三级外部运行时（`vendored -> PF_RUNTIME_DIR -> 全局锁版本缓存` + SHA-256，缺省不联网返 `EXIT.FACT`）+ `--vendor` 兜底 |
| `kit/skills/lib/import-graph-scc.mjs (new)`、`kit/skills/lib/import-graph.mjs`、`edit-gate.mjs`、`govern-checks.mjs` | 新增 / 修改 | 多语 `import-graph` `SCC = 0` 环依赖守卫反哺（服从 `observe\|ratchet\|strict`） |
| `kit/skills/dev-govern/scripts/govern-retro.mjs`、`govern-state.mjs` | 修改 | 确定性压缩 `Churn`/`PingPong`/`ToolRepeats` 产出建议入库的 `adapter.json`/测试/重构 Diff 提案 + `rejected-findings.json` |
| `templates/ci-gitlab.yml (new)`、`templates/ci-generic.sh (new)`、`kit/skills/lib/user-preferences.mjs (new)`、`release-prep-collect.mjs`、`release-prep-lib.mjs` | 新增 / 修改 | GitLab/通用 CI 同源模板、白名单硬隔离 `~/.project-forge/preferences.md`、`release-prep` 适配 `docs.releaseNotes` |
| `scripts/dev/cli-parity.mjs`（删 661L）、`scripts/dev/subcommand-parity.mjs`（删 244L）、`scripts/dev/fixtures-schema-compat.mjs (new)`、`fixtures-cross-layer-contract.mjs (new)`、`fixtures-semantic-faults.mjs (new)`、`eval-routing-refusal.mjs (new)`、`verify-injections.mjs`、`merge-gate.mjs`、`.github/workflows/check.yml` | 新增 / 修改 / 删除 | 增补 ⑪：整文件删除 2 份事后警察脚本，落 v0/v1/v2 兼容金丝雀、跨层一致性契约矩阵（`orient === reviewPack`、`survey === review === govern`）、~25–40 条核心语义级故障测试并归档淘汰残余 `injections-data-*`，补 `bad/guard/control` 离线 Eval |
| `references/collaboration.md`、`docs/TDD.md`、`AGENTS.md`、`README.md`、`README.en.md`、`docs/feature-map.json`、`SKILL.md` | 修改 | 增补 ⑫：面向人协作文档补充「原生 Swarm / Agent Teams 与个人 `pf-run.mjs guard` 协同配方」（严守内核零宿主硬绑定）+ 全仓文档对齐 + Round 5 三仓盲测收口 |

## 一、背景与边界声明

- **要改什么**：完成业务仓低侵入分发解耦（-99.7% 侵入量）、多语 `SCC=0` 守卫、L5 确定性遥测提案、多 CI 同源覆盖、增补 ⑪（删除事后警察与 602 条逐字注入收敛至语义故障/契约矩阵）、增补 ⑫（面向人协作文档补充原生 Swarm 与个人 `pf-run.mjs guard` 协同配方）、常青文档全对齐与 Round 5 盲测收口。
- **不改什么**：保留 `--vendor` 完整离线自包含模式；严禁未入库本机 `signals.jsonl` 私改门禁；严禁外部运行时缺失时联网下载；严禁 `preferences.md` 覆写门禁（`4A`）；产品层内核与模板代码严格保持零宿主名称/方言硬绑定。
- **本期不做**：不引入外部 npm 依赖、常驻 Daemon/SQLite 或硬编码模型名册；不强行压缩 `AGENTS.md` 正文（`5A`）。
- **复用既有模块**：Wave B 的 `kit/skills/lib/repo-adapter.mjs (new)`、`kit/skills/lib/cli-envelope.mjs (new)`、`kit/skills/lib/command-spec.mjs (new)`、`kit/skills/lib/state-paths.mjs (new)`、`kit/skills/lib/signals.mjs`；Wave C 的 `kit/skills/lib/guard-check.mjs (new)`；既有 `kit/skills/lib/import-graph.mjs`、`scripts/lib/equip-bootstrap.mjs`、`equip-upgrade.mjs`、`equip-integrity.mjs`、`scripts/dev/e2e-zip-harness.mjs`。
- **架构基线关系**：严格遵循 `arch-rules`、`Plumbing -> Porcelain = 0`、`SCC = 0` 与 `.gitattributes` / `REPO_ONLY_*` 一致性。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **去 96.5K Vendor 分发解耦（决策 `1A`：`scripts/lib/equip-runtime.mjs (new)`、`templates/pf-run.mjs (new)`、`scripts/equip.mjs`）**：
   - **默认薄发现桩模式**：`node scripts/equip.mjs <targetDir>` 默认仅向目标仓落盘 8 份薄 `.agents/skills/<name>/SKILL.md` 发现桩、约 30 行的 `.agents/skills/pf-run.mjs (new)` 定位器（含 `guard` 透传）、锁版本清单 `.agents/skills/.pf-manifest.json`（`mode: "thin-runtime"`、`runtimeVersion`、`runtimeSha256`）及初始 `.project-forge/adapter.json (new)`，目标业务仓侵入控制在 `~150–300` 行。
   - **三级确定性运行时解析 + SHA-256 校验**：按 `vendored -> PF_RUNTIME_DIR -> 全局锁版本缓存` 解析并强制校验 SHA-256；缺失或校验失败绝不联网，确定性返回 `EXIT.FACT`（`3`）与精确离线部署指引。
   - **保留 `--vendor` 兜底与全链路对齐**：`--vendor` 保留完整 v3 账本离线自包含装配（此时内核 `kit/skills/` 总行数从 96,515L 净减至 `~87K–88K` 行）；对齐 `scripts/equip-ci.mjs`、`templates/githooks-pre-commit.sh (new)`、`templates/githooks-pre-push.sh`、`scripts/review.mjs`、`handoff.mjs`、`update.mjs`、`.gitattributes` 与 `protocol.mjs`。

2. **反哺多语 `import-graph` 新增 `SCC = 0` 守卫（`kit/skills/lib/import-graph-scc.mjs (new)`、`kit/skills/lib/import-graph.mjs`）**：
   - 在 `import-graph-scc.mjs (new)` 实现基于 Tarjan 算法的语言无关/多语 `detectImportCycles(graph)` 并由 `import-graph.mjs`（793L）重导出（确保 `<= 795L`），接入 `edit-gate.mjs` 与 `govern-checks.mjs` 服从 `observe|ratchet|strict`。

3. **确定性遥测提案与 `rejected-findings.json`（`kit/skills/dev-govern/scripts/govern-retro.mjs`、`govern-state.mjs`）**：
   - `govern-retro.mjs` 确定性压缩 `Git Churn` + `PingPong` + `ToolRepeats`，仅产出建议入 Git 的手术级 Diff 提案（`.project-forge/adapter.json (new)` / 测试 / 重构），经 PR 审合后全员与 CI 同步生效，严禁本机 `signals.jsonl` 私改门禁；维护 `rejected-findings.json` 抑制人类否决的重复误报。

4. **多 CI 同源模板、白名单个人偏好与 `release-prep` 适配**：
   - `scripts/equip-ci.mjs` 生成 `templates/ci-gitlab.yml (new)` 与 `templates/ci-generic.sh (new)` 同源调用 `pf-run.mjs` 与 `.project-forge/adapter.json (new)`。
   - `kit/skills/lib/user-preferences.mjs (new)` 白名单读取 `~/.project-forge/preferences.md`：仅允许非门禁体验参数（`locale`/`maxConcurrency`/`color`），硬拒任何策略/门禁字段（决策 `4A`）。
   - `release-prep-collect.mjs` 与 `release-prep-lib.mjs` 消费 `docs.releaseNotes`，无缝适配企业既有 `CHANGELOG.md`。

5. **增补 ⑪ 删除事后警察脚本 + 历史兼容/跨层契约/语义故障矩阵 + 离线 Eval**：
   - 确认全仓 6 套 CLI 已全部由 `CommandSpec` + 闭集 `emitBlock()` 驱动后，**整文件删除** `scripts/dev/cli-parity.mjs`（661L）与 `scripts/dev/subcommand-parity.mjs`（244L），并同步更新 `scripts/dev/preflight.mjs`、`scripts/dev/merge-gate.mjs` 与 `.github/workflows/check.yml`。
   - 新增 `scripts/dev/fixtures-schema-compat.mjs (new)`：覆盖 `v0/v1/v2` 历史 Schema（旧 `AGENTS.md`、v1/v2/v3 `.pf-manifest.json`、无版本号旧账本、旧状态目录）兼容金丝雀矩阵。
   - 新增 `scripts/dev/fixtures-cross-layer-contract.mjs (new)`：覆盖跨层一致性契约矩阵（`orient === reviewPack` 故障注入与风险判据一致、`survey === review === govern` 权威 TDD 与预算分级一致）。
   - 新增 `scripts/dev/fixtures-semantic-faults.mjs (new)`：将全部核心安全红线收敛为 ~25–40 条行为/语义级故障测试（覆盖外环旁路、外部 PR 策略篡改、门禁弱化、CAS 竞态回滚、SHA-256 运行时篡改、伪安全绕过等），并在确保覆盖不降后归档/淘汰残余 `injections-data-*.mjs` 逐字替换文件（使 `scripts/dev/` 维护税削减 `>= 60%`）。
   - 新增 `scripts/dev/eval-routing-refusal.mjs (new)`（划入 `.gitattributes` `export-ignore` 与 `REPO_ONLY_*`）：维护者自用 `bad/guard/control` 离线回归 Eval，校验路由、拒收话术（无 5 示例名、PowerShell 零回显、终态禁 `Next:`）与适配安全锁。

6. **增补 ⑫ 面向人的 Swarm / `pf-run.mjs guard` 协同配方 + 全文档对齐 + Round 5 盲测收口**：
   - 在面向人的协作文档（`references/collaboration.md`、`README.md`、`README.en.md`——严禁写入内核代码或模板私有配置）补充「原生多代理（Swarm / Agent Teams）与个人 `pf-run.mjs guard` 协同配方」（展示 `briefSnippet`、`--use-current-workspace` 与个人 1–3 行挂载 `pf-run.mjs guard --stage pre-write` 的方式），严格守住产品层零宿主硬绑定。
   - 同步更新 `docs/TDD.md`、`AGENTS.md`、`README.md`、`README.en.md`（`sync-toc.mjs --check` 绿）、`docs/feature-map.json`、`SKILL.md`；合入后用清洁导出包执行 Round 5 三仓 OpenCode 端到端盲测验收 `C8`。

### 贴顶生产文件（`>= 750L`）防爆 800 行预算表

| 触达的贴顶文件 | 当前行数 | 防爆策略 | 目标行数 |
| --- | --- | --- | --- |
| `kit/skills/lib/import-graph.mjs` | 793L | Tarjan 多语 `SCC=0` 落入 `kit/skills/lib/import-graph-scc.mjs (new)`，本文件仅 2 行重导出 | `<= 795L` |
| `scripts/review.mjs` | 790L | 薄发现桩校验落入 `scripts/lib/equip-runtime.mjs (new)` 与 `review-helpers.mjs`（582L） | `< 785L` |
| `kit/skills/dev-govern/scripts/govern-state.mjs` | 789L | `rejected-findings.json` 复用 `state-paths.mjs` 精简封装 | `< 785L` |
| `scripts/equip.mjs` | 784L | 薄发现桩与三级外部运行时逻辑全落入 `scripts/lib/equip-runtime.mjs (new)` | `< 775L` |
| `scripts/handoff.mjs` | 775L | 复用 `equip-runtime.mjs (new)` 识别薄桩态 | `< 775L` |

### 数据与状态变更

- `.agents/skills/.pf-manifest.json` 兼容扩展 `mode: "thin-runtime" | "vendored"`、`runtimeVersion` 与 `runtimeSha256`。
- 仓外 `state/` 新增 `rejected-findings.json`；用户级可选 `~/.project-forge/preferences.md`（严格白名单解析，不入仓库）。

### 异常、回退与安全边界

- 外部运行时 SHA-256 不匹配或缺失时绝不联网、绝不回退未校验代码，返回 `EXIT.FACT`（`3`）；`preferences.md` 命中策略字段硬拒；`scripts/dev/eval-routing-refusal.mjs (new)` 与新增 `scripts/dev/fixtures-*.mjs` 全部经 `.gitattributes` 与 `preflight.mjs --package` 验证不进入用户导出包。
- 删除 `cli-parity.mjs`、`subcommand-parity.mjs` 与残余 `injections-data-*.mjs` 前，必须先验明 `CommandSpec` 全覆盖与 ~25–40 条语义级故障测试全绿，严禁裸降门禁覆盖度。

### 实现顺序

1. 在 `scripts/dev/fixtures-wave-d-runtime-telemetry.mjs (new)`、`fixtures-schema-compat.mjs (new)`、`fixtures-cross-layer-contract.mjs (new)`、`fixtures-semantic-faults.mjs (new)` 编写覆盖薄桩/三级运行时/SHA-256、多语 `SCC=0`、`govern-retro` 提案、`rejected-findings.json`、GitLab/通用 CI、`preferences.md`、`release-prep`、`v0/v1/v2` 兼容、跨层一致与 ~25–40 条核心语义故障的 Red 用例。
2. 落盘 `scripts/lib/equip-runtime.mjs (new)` 与 `templates/pf-run.mjs (new)`，改造 `equip.mjs`/`equip-ci.mjs`/`templates/githooks-pre-push.sh`/`review.mjs`/`handoff.mjs`/`update.mjs`/`.gitattributes`/`protocol.mjs` 与 `e2e-zip-harness.mjs` 双模式验真。
3. 落盘 `kit/skills/lib/import-graph-scc.mjs (new)` 并接入 `import-graph.mjs`/`edit-gate.mjs`/`govern-checks.mjs`。
4. 升级 `govern-retro.mjs`/`govern-state.mjs`、新增 `templates/ci-gitlab.yml (new)`、`templates/ci-generic.sh (new)`、`kit/skills/lib/user-preferences.mjs (new)`、`release-prep` 适配与 `scripts/dev/eval-routing-refusal.mjs (new)`。
5. 整文件删除 `scripts/dev/cli-parity.mjs` 与 `scripts/dev/subcommand-parity.mjs`，在语义故障矩阵全绿后归档/淘汰残余 `injections-data-*.mjs`，同步更新 `preflight.mjs`/`merge-gate.mjs`/`.github/workflows/check.yml`。
6. 在 `references/collaboration.md`/`README.md`/`README.en.md` 补充原生 Swarm 与个人 `pf-run.mjs guard` 协同配方，全对齐 `docs/TDD.md`/`AGENTS.md`/`docs/feature-map.json`/`SKILL.md`，跑通全套仓库门禁与真包 E2E；合入后执行 Round 5 三仓 OpenCode 盲测验收 `C8`。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 默认薄发现桩 + 外部锁版本运行时 + `--vendor` 兜底（已选 · `1A`） | 业务仓仅落 ~150–300L 薄桩与 ~30L `pf-run.mjs`，三级路径 + SHA-256 定位外部运行时 | 业务仓侵入直降 99.7%，同时保留 `--vendor` 兜底空气隔离仓 | 无挂载容器仓显式传 `--vendor` 即可 |
| 删事后警察 + 收敛语义级故障测试（已选 · 增补 ⑪） | `CommandSpec` 全覆盖后整文件删 `cli-parity.mjs`/`subcommand-parity.mjs`，用 ~25–40 条语义故障测试替换 602 条脆弱逐字注入 | 彻底消除跨年维护税（`-60%+`）且安全红线不依赖具体行文本 | 永不恢复 `from -> to` 逐字源码替换注入 |
| 将原生 Swarm / 个人 `guard` 协同配方写进内核代码 | 在 `scripts/` 托管特定宿主配置生成 | 违背零宿主名红线且陷多宿主破坏性变更黑洞 | 仅写在面向人的协作文档中（增补 ⑫） |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `scripts/lib/equip-runtime.mjs (new)`、`templates/pf-run.mjs (new)`、`scripts/equip.mjs`、`equip-ci.mjs`、`templates/githooks-pre-push.sh`、`review.mjs`、`handoff.mjs`、`update.mjs`、`.gitattributes`、`protocol.mjs` | 新增 / 修改 | 薄发现桩 + 三级外部运行时 + SHA-256 + `--vendor` 兜底 | 所有新接入与升级目标仓 |
| `kit/skills/lib/import-graph-scc.mjs (new)`、`import-graph.mjs`、`edit-gate.mjs`、`govern-checks.mjs` | 新增 / 修改 | 多语 `SCC = 0` 环依赖守卫（服从 `observe\|ratchet\|strict`） | 多语言目标仓与本仓体检 |
| `kit/skills/dev-govern/scripts/govern-retro.mjs`、`govern-state.mjs`、`templates/ci-gitlab.yml (new)`、`templates/ci-generic.sh (new)`、`kit/skills/lib/user-preferences.mjs (new)`、`release-prep-collect.mjs`、`release-prep-lib.mjs` | 新增 / 修改 | 手术级 `adapter.json` Diff 提案 + `rejected-findings.json`、GitLab/通用 CI、白名单个人偏好、`docs.releaseNotes` 适配 | 复盘、多 CI 与企业发版 |
| `scripts/dev/cli-parity.mjs`、`scripts/dev/subcommand-parity.mjs`、`verify-injections.mjs`、`fixtures-schema-compat.mjs (new)`、`fixtures-cross-layer-contract.mjs (new)`、`fixtures-semantic-faults.mjs (new)`、`eval-routing-refusal.mjs (new)`、`preflight.mjs`、`merge-gate.mjs`、`.github/workflows/check.yml`、`e2e-zip-harness.mjs` | 新增 / 修改 / 删除 | 删 2 份事后警察、落 3 套高价值契约/兼容/语义故障矩阵与离线 Eval、淘汰残余 `injections-data-*` | 本仓 CI、回归测试与发布验证 |
| `references/collaboration.md`、`docs/TDD.md`、`AGENTS.md`、`README.md`、`README.en.md`、`docs/feature-map.json`、`SKILL.md` | 修改 | 补充面向人 Swarm 与个人 `pf-run.mjs guard` 协同配方 + 全仓文档对齐 | 维护者、人类用户与 AI 会话 |

- **对外可见的变化**：`equip.mjs` 默认切换薄发现桩（保留 `--vendor`）；新增 `PF_RUNTIME_DIR`；支持 GitLab/通用 CI 与白名单 `~/.project-forge/preferences.md`；`govern-retro` 产出 `adapter.json` Diff 提案；面向人文档新增 Swarm 与 `pf-run.mjs guard` 协同配方。
- **需要同步改的地方**：更新 `docs/TDD.md`、`AGENTS.md`、`README.md`、`README.en.md`、`docs/feature-map.json`、`SKILL.md`、`.github/workflows/check.yml` 与 `git archive` 包清单校验。

## 五、冻结的验收标准

<!-- criteria:start -->
- [ ] C1: 薄发现桩与外部锁版本运行时分发解耦落地（对应总控 PRD `C6`）：默认 `equip.mjs` 仅写入薄 `SKILL.md` 桩 + ~30L `pf-run.mjs` + 初始配置（目标仓侵入 `~150–300L`），按 `vendored -> PF_RUNTIME_DIR -> 全局锁版本缓存` + SHA-256 校验解析运行时，缺省或校验失败绝不联网且返回 `EXIT.FACT (3)`；`--vendor` 兜底全量可用且 `kit/skills/` 内核从 96,515L 净减至 `~87K–88K` 行；`equip-ci`、`.githooks/pre-commit`、`.githooks/pre-push`、`.gitattributes` 对齐并通过 `e2e-zip-harness.mjs` 真包双模式验真。
- [ ] C2: 多语 `SCC=0` 守卫、确定性遥测提案、多 CI、白名单个人偏好与 `release-prep` 落地（对应总控 PRD `C7`）：`import-graph-scc.mjs (new)` 检出多语言循环导入且 `import-graph.mjs <= 795L`；`govern-retro.mjs` 确定性压缩 `Churn`/`PingPong`/`ToolRepeats` 仅产出建议入库的 `adapter.json`/测试 Diff 提案与 `rejected-findings.json`；`equip-ci.mjs` 生成 GitLab/通用 CI 同源模板；`user-preferences.mjs (new)` 白名单隔离硬拒策略覆写字段；`release-prep` 适配 `docs.releaseNotes`（含 `CHANGELOG.md`）。
- [ ] C3: 删事后警察、三大契约/语义故障矩阵与离线 Eval 落地（对应总控 PRD `C7`）：整文件删除 `scripts/dev/cli-parity.mjs`（661L）与 `scripts/dev/subcommand-parity.mjs`（244L）；`fixtures-schema-compat.mjs (new)`（v0/v1/v2 金丝雀）、`fixtures-cross-layer-contract.mjs (new)`（`orient === reviewPack`、`survey === review === govern`）、`fixtures-semantic-faults.mjs (new)`（~25–40 条核心安全红线语义级故障测试）与 `eval-routing-refusal.mjs (new)`（`bad/guard/control` 离线 Eval）全部通过，残余 `injections-data-*.mjs` 归档淘汰且 `scripts/dev/` 维护税降 `>= 60%`，`preflight.mjs --package` 确认无自用脚本泄入用户包。
- [ ] C4: 面向人协同配方与全仓常青文档/门禁对齐（对应总控 PRD `C7`）：`references/collaboration.md`、`README.md`、`README.en.md` 补充「原生 Swarm / Agent Teams 与个人 `pf-run.mjs guard` 协同配方」且内核代码零宿主硬绑定；`docs/TDD.md`、`AGENTS.md`、`README.md`、`README.en.md`（`sync-toc.mjs --check` 绿）、`docs/feature-map.json`、`SKILL.md` 全对齐；全套仓库门禁（`preflight.mjs`、`preflight.mjs --package`、`gap-coverage.mjs`、`fixtures.mjs`、`exit-code-parity.mjs`、`bench.mjs`、`e2e-zip-harness.mjs`、`compose-agents.mjs . --check`、`equip.mjs . --check`、`review.mjs .`、`govern-audit.mjs audit .`、`merge-gate.mjs`）全绿。
- [ ] C5: Round 5 三仓 OpenCode 端到端盲测收口通过（对应总控 PRD `C8`）：Wave A–D 全合入后基于清洁导出包复测三类目标仓，Round 4 2 P0 + 11 P1 与 4 处源码 Bug 0 项复现，0 次因 `.env*`/`os.tmpdir()` 挂起，默认接入侵入 `~150–300L`，低风险 Case 1–2 往返 `<= 3` 步，`flow next <= 300ms`，Visual 零状态失真与零 HTML 漂移阻断，外部 PR 篡改 `.project-forge/adapter.json (new)` 100% 由 `baseRefOid` 锁拦截，单/多切片 Plan-Only PR 零误关单。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/equip.mjs . --vendor` 与 `node scripts/compose-agents.mjs .`。
- **高风险路径**：`kit/`、`scripts/lib/`、`templates/`、`SKILL.md`、`AGENTS.md`、`.gitattributes`、`.github/workflows/`、`scripts/dev/preflight.mjs`。
- **故障注入预演**：独立审查对 `equip-runtime.mjs (new)`（SHA-256 篡改放行、缺省尝试联网）、`user-preferences.mjs (new)`（策略字段覆写放行）、`import-graph-scc.mjs (new)`（环漏报）与 `fixtures-semantic-faults.mjs (new)` 全部语义故障测试执行验证，并跑通 `preflight.mjs --package` 与 `merge-gate.mjs`。

## 澄清与补充记录

- 已确认（用户拍板 `1A`/`4A`/`5A` 与红队定稿增补 ⑪–⑫）：默认薄发现桩 + 外部锁版本运行时并保留 `--vendor`；6 套 CLI 全迁后整文件删除 `cli-parity.mjs`/`subcommand-parity.mjs` 并收敛 602 条逐字注入为 ~25–40 条语义级故障测试；原生 Swarm 与个人 `pf-run.mjs guard` 协同配方仅写面向人文档，严守内核零宿主硬绑定。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：待实现阶段补齐
- **与草案的差异**：待实现阶段补齐
- **关联同步文件**：待实现阶段补齐
