---
kind: spec
title: Wave D 外部运行时解耦、遥测提案、删警察与语义故障矩阵收口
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
plan_critique: "rejected (reviewer=critic-nextgen-e14-r1, round=1, sha=20e02671990e, summary=R1 退回（3 blocker + 1 major）：删除 cli-parity/subcommand-parity 漏改直接导入方 preflight-suite.mjs 与 9 份 fixtures 且造成其余 6 套 CLI 与 SKILL.md 幽灵参数失守；淘汰残余 injections-data 漏同步 check.yml/preflight-suite/AGENTS.md/CONTRIBUTING.md 且基线错写为 602；pf-run.mjs 与 Wave C 倒置且 eval-routing-refusal.mjs 必触孤儿脚本阻断；equip.mjs 默认薄桩与本仓 equip . --check 自举门禁冲突未定义。)"
related_prd: ../prd/261201-nextgen-control-plane-prd.md
related_todo: ../todo/261201-nextgen-wave-d-thin-runtime-telemetry-ci-todo.md
task_id: nextgen-wave-d-thin-runtime-telemetry-ci
depends_on: [nextgen-wave-a-stability-fixes, nextgen-wave-b-adapter-aci-core, nextgen-wave-c1-visual-debloat-contracts, nextgen-wave-c2-ergonomics-guard-handoff]
high_risk_paths: [kit/, scripts/lib/, templates/, SKILL.md, AGENTS.md, .gitattributes, .github/workflows/, scripts/dev/preflight.mjs]
scope_files: [scripts/lib/equip-runtime.mjs, templates/pf-run.mjs, templates/ci-gitlab.yml, templates/ci-generic.sh, kit/skills/lib/import-graph-scc.mjs, kit/skills/lib/user-preferences.mjs, scripts/dev/preflight-command-spec.mjs, scripts/dev/eval-routing-refusal.mjs, scripts/dev/fixtures-schema-compat.mjs, scripts/dev/fixtures-cross-layer-contract.mjs, scripts/dev/fixtures-semantic-faults.mjs, scripts/dev/fixtures-wave-d-runtime-telemetry.mjs, scripts/dev/cli-parity.mjs, scripts/dev/subcommand-parity.mjs, scripts/dev/verify-injections.mjs, scripts/dev/injections-data.mjs, scripts/dev/preflight-suite.mjs, scripts/dev/preflight.mjs, scripts/dev/preflight-kernel-parity.mjs, scripts/dev/merge-gate.mjs, scripts/dev/e2e-zip-harness.mjs, scripts/dev/fixtures.mjs, scripts/dev/fixtures-conv-s3.mjs, scripts/dev/fixtures-doc-contract-parity.mjs, scripts/dev/fixtures-flow-truth.mjs, scripts/dev/fixtures-r6d-contracts.mjs, scripts/dev/fixtures-repo-alignment.mjs, scripts/dev/fixtures-sandbox-dual-loop.mjs, scripts/dev/fixtures-w6b-kit-hygiene.mjs, scripts/dev/fixtures-w6c-harness-gates.mjs, scripts/dev/fixtures-worktree-policy-v2.mjs, scripts/equip.mjs, scripts/equip-ci.mjs, scripts/lib/equip-bootstrap.mjs, scripts/lib/equip-upgrade.mjs, scripts/lib/equip-integrity.mjs, scripts/lib/protocol.mjs, scripts/review.mjs, scripts/lib/review-helpers.mjs, scripts/handoff.mjs, scripts/update.mjs, templates/githooks-pre-push.sh, .gitattributes, .github/workflows/check.yml, kit/skills/lib/import-graph.mjs, kit/skills/dev-edit/scripts/edit-gate.mjs, kit/skills/dev-govern/scripts/govern-checks.mjs, kit/skills/dev-govern/scripts/govern-retro.mjs, kit/skills/dev-govern/scripts/govern-state.mjs, kit/skills/dev-govern/scripts/release-prep-collect.mjs, kit/skills/dev-govern/scripts/release-prep-lib.mjs, references/collaboration.md, CONTRIBUTING.md, docs/TDD.md, AGENTS.md, README.md, README.en.md, docs/feature-map.json, SKILL.md]
---

# Wave D 外部运行时解耦、遥测提案、删警察与语义故障矩阵收口 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（升级外部锁版本运行时与自举分轨、多语 `SCC=0`、遥测提案、迁自检后删除警察与 671 条逐字注入收敛、零宿主名文档配方与全仓文档对齐；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / Issue / PR | `feat/nextgen-wave-d-thin-runtime-telemetry-ci` / 未关联 / 未关联 |
| 负责人 / 内审状态 | planner-nextgen-e14 / `rejected (R1 -> 修订待 R2 复审)` |
| 规划态 | `autonomous`（前置依赖 Wave A、Wave B、Wave C1、Wave C2 全部合入，认领总控 PRD `C6`、`C7` 并为合入后 `C8` 做好分支真包验真） |
| 关联 PRD / Todo | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/todo/261201-nextgen-wave-d-thin-runtime-telemetry-ci-todo.md` |

- **变更一句话**：升级 Wave C2 已落盘的 `pf-run.mjs` 叠加 3 级外部锁版本运行时定位（外部目标仓默认 `thin-runtime` ~150–300L 侵入、本仓自举锁定 `vendored` 镜像保 `equip.mjs . --check` 全绿、保留 `--vendor` 兜底）；反哺多语 `import-graph` `SCC=0` 守卫；落地 `govern-retro` 手术级 `adapter.json` Diff 提案与 `rejected-findings.json`、GitLab/通用 CI、白名单 `preferences.md`、`release-prep` 适配、入可达链的维护者离线 Eval；先将 `auditSkillDocsAndNextSteps` 迁入基于 `CommandSpec` 的 `preflight-command-spec.mjs (new)` 再整文件删除 `cli-parity.mjs`/`subcommand-parity.mjs`（同步 `preflight-suite.mjs` 与全部 9 份导入夹具）；将实盘 **671** 条逐字注入收敛为历史兼容/跨层契约/~25–40 条语义级故障测试（同步 `check.yml:125-175`/`preflight-suite.mjs:301-303`/`AGENTS.md`/`CONTRIBUTING.md:127`）；并在面向人协作文档零厂商宿主名补充原生多代理与个人 `pf-run.mjs guard` 协同配方。

## 系统变更全景

```mermaid
flowchart LR
  Stub["薄桩与自举分轨"] --> Run["3级外部运行时"]
  Graph["多语SCC零守卫"] --> Gate["编辑与治理门禁"]
  Tel["遥测压缩提案"] --> Diff["入库配置Diff"]
  Mat["契约与语义故障阵"] --> Pkg["分支真包E2E"]
  Eval["入链离线Eval"] --> Pkg
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `scripts/lib/equip-runtime.mjs (new)`、`templates/pf-run.mjs (new)`（Wave C2 新增，本波次升级）、`scripts/equip.mjs`、`equip-ci.mjs`、`templates/githooks-pre-push.sh`、`.gitattributes`、`scripts/lib/protocol.mjs` | 新增 / 修改 | 叠加 3 级外部运行时定位（`vendored -> PF_RUNTIME_DIR -> 全局锁版本缓存` + SHA-256，离线 `EXIT.FACT`）；分轨「外部目标仓默认 `thin-runtime` (~150–300L，保留 `--vendor`)」vs「本仓自举（含 `kit/skills/`）锁定 `vendored` 镜像」 |
| `kit/skills/lib/import-graph-scc.mjs (new)`、`kit/skills/lib/import-graph.mjs`、`edit-gate.mjs`、`govern-checks.mjs` | 新增 / 修改 | 多语 `import-graph` `SCC = 0` 环依赖守卫反哺（服从 `observe\|ratchet\|strict`） |
| `kit/skills/dev-govern/scripts/govern-retro.mjs`、`govern-state.mjs`、`templates/ci-gitlab.yml (new)`、`templates/ci-generic.sh (new)`、`kit/skills/lib/user-preferences.mjs (new)`、`release-prep-*.mjs` | 新增 / 修改 | 遥测压缩 Diff 提案 + `rejected-findings.json`、GitLab/通用 CI、白名单 `~/.project-forge/preferences.md`、`release-prep` 适配 `docs.releaseNotes` |
| `scripts/dev/preflight-command-spec.mjs (new)`、`scripts/dev/preflight-suite.mjs`、`scripts/dev/cli-parity.mjs`（删 661L）、`scripts/dev/subcommand-parity.mjs`（删 244L）、9 份直接导入 `fixtures-*.mjs` | 新增 / 修改 / 删除 | 先将 `auditSkillDocsAndNextSteps`（`SKILL.md` 与 `printNextStep` 幽灵参数自检）迁入基于 `CommandSpec` 的 `preflight-command-spec.mjs (new)`，再整文件删除两份事后警察并同步 `preflight-suite.mjs` 与全部 9 份直接导入夹具 |
| `scripts/dev/fixtures-schema-compat.mjs (new)`、`fixtures-cross-layer-contract.mjs (new)`、`fixtures-semantic-faults.mjs (new)`、`eval-routing-refusal.mjs (new)`、`verify-injections.mjs`、`injections-data.mjs`、`merge-gate.mjs`、`.github/workflows/check.yml`、`CONTRIBUTING.md` | 新增 / 修改 / 归档 | 671 条逐字注入收敛为 v0/v1/v2 兼容金丝雀、跨层契约矩阵与 ~25–40 条核心语义级故障测试（同步 `check.yml:125-175`/`preflight-suite.mjs:301-303`/`AGENTS.md`/`CONTRIBUTING.md:127`）；`eval-routing-refusal.mjs (new)` 入入口可达链（0 孤儿） |
| `references/collaboration.md`、`docs/TDD.md`、`AGENTS.md`、`README.md`、`README.en.md`、`docs/feature-map.json`、`SKILL.md` | 修改 | 面向人协作文档零厂商宿主名补充「原生多代理编排（Swarm / Agent Teams）与个人 `pf-run.mjs guard` 协同配方」+ 全仓常青文档对齐 |

## 一、背景与边界声明

- **要改什么**：在 Wave C1 完成全仓 12+1 套 CLI 迁 `CommandSpec` 且 Wave C2 落盘 `templates/pf-run.mjs (new)` 后，完成外部运行时 3 级解耦与自举分轨、多语 `SCC=0`、遥测提案、多 CI、先迁自检后删事后警察、671 条逐字注入收敛为语义故障矩阵（同步 CI 与文档）、零厂商宿主名协同配方及全仓文档对齐。
- **不改什么**：本仓自举（目标仓存在 `kit/skills/`）严守 `vendored` 镜像，保 `node scripts/equip.mjs . --check` 与 `preflight-suite.mjs:582` 绿灯；外部仓保留 `--vendor` 兜底；严禁外部运行时缺失时联网下载；严禁 `preferences.md` 覆写门禁（`4A`）；产品层及面向人协作文档严禁出现特定厂商 AI 宿主名称；Wave D 自身 Todo 不把合入后的 Round 5 盲测作为合入前勾选项（消除勾选死锁，合入前以分支导出真包 E2E 验证，总控 PRD `C8` 归口全切片合入后的 Round 5 复测）。
- **本期不做**：不引入外部 npm 依赖、常驻 Daemon/SQLite 或硬编码模型名册；不强行压缩 `AGENTS.md` 正文（`5A`）。
- **复用既有模块**：Wave B 的 `kit/skills/lib/repo-adapter.mjs (new)`、`cli-envelope.mjs (new)`、`command-spec.mjs (new)`、`state-paths.mjs (new)`、`signals.mjs`；Wave C2 的 `templates/pf-run.mjs (new)`、`kit/skills/lib/guard-check.mjs (new)`；既有 `import-graph.mjs`、`equip-bootstrap.mjs`、`equip-upgrade.mjs`、`equip-integrity.mjs`、`e2e-zip-harness.mjs`。
- **架构基线关系**：严格遵循 `arch-rules`、`Plumbing -> Porcelain = 0`、`SCC = 0`、零孤儿脚本（`preflight-suite.mjs:270-320`）与 `.gitattributes` / `REPO_ONLY_*` 一致。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **升级 Wave C2 `pf-run.mjs` 支持 3 级外部锁版本运行时 + 自举/外部仓分轨（决策 `1A`）**：
   - **明确分轨规则（解决自举冲突）**：
     - **本仓自举模式（目标目录存在 `kit/skills/`）**：`scripts/equip.mjs` 默认锁定 `vendored` 字节级镜像模式，保持 `node scripts/equip.mjs . --check` 与 `scripts/dev/preflight-suite.mjs:582` 100% 绿灯；
     - **外部目标仓模式（无 `kit/skills/`）**：`scripts/equip.mjs` 默认采用 `thin-runtime`（落盘 8 份薄 `.agents/skills/<name>/SKILL.md` 发现桩 + 升级后的 `.agents/skills/pf-run.mjs (new)` + `.pf-manifest.json` 含 `mode: "thin-runtime"`/`runtimeVersion`/`runtimeSha256` + 初始 `.project-forge/adapter.json (new)`，目标仓侵入 `~150–300` 行），同时保留 `--vendor` 兜底空气隔离仓（`kit/skills/` 内核总行数从 96,515L 净减至 `~87K–88K` 行）。
   - **3 级确定性解析 + SHA-256 校验（`scripts/lib/equip-runtime.mjs (new)` 升级 `templates/pf-run.mjs (new)`）**：顺序解析 `vendored -> PF_RUNTIME_DIR -> 全局锁版本缓存` 并强制校验 SHA-256；缺失或篡改**绝不联网**，返回 `EXIT.FACT`（`3`）与精确离线指引。
   - 同步对齐 `scripts/equip-ci.mjs`、`templates/githooks-pre-push.sh`、`scripts/review.mjs`、`handoff.mjs`、`update.mjs`、`.gitattributes` 与 `protocol.mjs`。

2. **反哺多语 `import-graph` 新增 `SCC = 0` 守卫（`kit/skills/lib/import-graph-scc.mjs (new)`、`kit/skills/lib/import-graph.mjs`）**：
   - Tarjan 算法实现放入 `import-graph-scc.mjs (new)`，由 `import-graph.mjs`（793L）2 行重导出（保 `<= 795L`），接入 `edit-gate.mjs` 与 `govern-checks.mjs` 服从 `observe|ratchet|strict`。

3. **确定性遥测提案、多 CI、白名单个人偏好与 `release-prep` 适配**：
   - `govern-retro.mjs` 压缩 `Churn`/`PingPong`/`ToolRepeats` 仅产出建议入 Git 的手术级 Diff 提案（严禁本机 `signals.jsonl` 私改门禁）并维护 `rejected-findings.json`；
   - `scripts/equip-ci.mjs` 生成 `templates/ci-gitlab.yml (new)` 与 `templates/ci-generic.sh (new)`；
   - `kit/skills/lib/user-preferences.mjs (new)` 白名单隔离 `~/.project-forge/preferences.md`（仅许 `locale`/`maxConcurrency`/`color`，硬拒任何策略/门禁字段）；
   - `release-prep-collect.mjs` 与 `release-prep-lib.mjs` 适配 `adapter.json` `docs.releaseNotes`（含 `CHANGELOG.md`）。

4. **增补 ⑪ 先迁 `auditSkillDocsAndNextSteps` 后整文件删 2 份警察 + 671 逐字注入收敛 + CI/文档同步 + Eval 入可达链**：
   - **零覆盖缺口删除 `cli-parity.mjs`（661L）与 `subcommand-parity.mjs`（244L）**：
     - 先新建 `scripts/dev/preflight-command-spec.mjs (new)` 承接基于 `CommandSpec` 的全仓 12+1 入口校验与 `auditSkillDocsAndNextSteps`（守死 `SKILL.md` 与 `printNextStep` 零幽灵参数），由 `scripts/dev/preflight-suite.mjs:777-780` 调用（保持 `preflight-suite.mjs <= 795L`）；
     - 同步改造全部 9 份直接导入或执行旧脚本的夹具：`scripts/dev/fixtures-conv-s3.mjs`、`fixtures-doc-contract-parity.mjs`、`fixtures-flow-truth.mjs`、`fixtures-r6d-contracts.mjs`、`fixtures-repo-alignment.mjs`、`fixtures-sandbox-dual-loop.mjs`、`fixtures-w6b-kit-hygiene.mjs`、`fixtures-w6c-harness-gates.mjs`、`fixtures-worktree-policy-v2.mjs`；
     - 确认 0 残余引用后整文件删除 `scripts/dev/cli-parity.mjs` 与 `scripts/dev/subcommand-parity.mjs`。
   - **671 条逐字注入收敛与 CI 切轨**：
     - 落盘 `scripts/dev/fixtures-schema-compat.mjs (new)`（`v0/v1/v2` 兼容金丝雀）、`scripts/dev/fixtures-cross-layer-contract.mjs (new)`（`orient === reviewPack`、`survey === review === govern`）与 `scripts/dev/fixtures-semantic-faults.mjs (new)`（~25–40 条核心安全红线语义级故障测试）；
     - 归档/淘汰残余 `injections-data-*.mjs` 逐字替换文件（基线从实盘 **671** 收敛，削减 `scripts/dev/` 维护税 `>= 60%`），同步更新 `.github/workflows/check.yml:125-175`（`gates-injections` 切换为运行语义级故障+兼容+跨层契约矩阵并维持 `check` 聚合门禁）、`scripts/dev/preflight-suite.mjs:301-303`、`scripts/dev/merge-gate.mjs`、`AGENTS.md` 与 `CONTRIBUTING.md:127`。
   - **维护者离线 Eval 零孤儿登记**：新增 `scripts/dev/eval-routing-refusal.mjs (new)`（`bad/guard/control` 离线回归 Eval），明确登记进 `AGENTS.md` 校验命令节、`scripts/dev/merge-gate.mjs` 并加入 `.gitattributes` `export-ignore` 与 `protocol.mjs` `REPO_ONLY_*`，确保 100% 通过 `preflight-suite.mjs:270-320` `checkOrphanScripts` 与 `preflight.mjs --package`。

5. **增补 ⑫ 零厂商宿主名面向人协同配方 + 全仓文档对齐 + 分支真包 E2E（总控 `C8` 合入后闭环）**：
   - 在面向人协作文档（`references/collaboration.md`、`README.md`、`README.en.md`——严禁写入内核代码或出现任何特定厂商 AI 宿主名称）补充「原生多代理编排（Swarm / Agent Teams）与个人 `pf-run.mjs guard` 协同配方」；
   - 全量对齐 `docs/TDD.md`、`AGENTS.md`、`README.md`、`README.en.md`（`sync-toc.mjs --check`）、`docs/feature-map.json`、`SKILL.md`；
   - Wave D 合入前基于本分支清洁 `git archive` 导出真包完成 `e2e-zip-harness.mjs` 双模式与核心不变量实证；Wave D 合入后由总控 PRD `C8` 触发 Round 5 三仓端到端盲测收口，消除合入前勾选死锁。

### 贴顶生产文件（`>= 750L`）防爆 800 行预算表

| 触达的贴顶文件 | 当前行数 | 防爆策略 | 目标行数 |
| --- | --- | --- | --- |
| `scripts/dev/preflight-suite.mjs` | 795L | 新 `CommandSpec` + `auditSkillDocsAndNextSteps` 自检落入 `scripts/dev/preflight-command-spec.mjs (new)`，本文件仅 1 行调用（净删旧导入） | `<= 792L` |
| `kit/skills/lib/import-graph.mjs` | 793L | Tarjan 多语 `SCC=0` 落入 `kit/skills/lib/import-graph-scc.mjs (new)`，本文件仅 2 行重导出 | `<= 795L` |
| `scripts/review.mjs` | 790L | 薄发现桩校验落入 `scripts/lib/equip-runtime.mjs (new)` 与 `review-helpers.mjs`（582L） | `< 785L` |
| `kit/skills/dev-govern/scripts/govern-state.mjs` | 789L | `rejected-findings.json` 复用 `state-paths.mjs` 精简封装 | `< 785L` |
| `scripts/equip.mjs` | 784L | 薄发现桩与 3 级运行时定位、自举/外部仓分轨全落入 `scripts/lib/equip-runtime.mjs (new)` | `< 775L` |
| `scripts/handoff.mjs` | 775L | 复用 `equip-runtime.mjs (new)` 识别薄桩态 | `< 775L` |

### 数据与状态变更

- `.agents/skills/.pf-manifest.json` 兼容扩展 `mode: "thin-runtime" | "vendored"`、`runtimeVersion` 与 `runtimeSha256`。
- 仓外 `state/` 新增 `rejected-findings.json`；用户级可选 `~/.project-forge/preferences.md`（白名单解析，不入库）。

### 异常、回退与安全边界

- 外部运行时 SHA-256 校验失败或缺失时绝不联网、返回 `EXIT.FACT`（`3`）；`preferences.md` 命中策略字段硬拒；`eval-routing-refusal.mjs (new)` 与新增 `scripts/dev/fixtures-*.mjs` 均经 `preflight.mjs --package` 验证不进入用户导出包且零孤儿脚本。
- 面向人文档严格通过 `preflight.mjs` 零厂商 AI 宿主名扫描。

### 实现顺序

1. 编写 `scripts/dev/fixtures-wave-d-runtime-telemetry.mjs (new)`、`fixtures-schema-compat.mjs (new)`、`fixtures-cross-layer-contract.mjs (new)`、`fixtures-semantic-faults.mjs (new)` Red 用例。
2. 落盘 `scripts/lib/equip-runtime.mjs (new)` 并升级 Wave C2 的 `templates/pf-run.mjs (new)` 实现 3 级外部运行时定位与自举/外部仓分轨，更新 `equip.mjs`/`equip-ci.mjs`/`templates/githooks-pre-push.sh`/`review.mjs`/`handoff.mjs`/`update.mjs`/`.gitattributes`/`protocol.mjs` 与 `e2e-zip-harness.mjs` 双模式验真。
3. 落盘 `kit/skills/lib/import-graph-scc.mjs (new)`、`kit/skills/lib/user-preferences.mjs (new)`、`templates/ci-gitlab.yml (new)`、`templates/ci-generic.sh (new)`，升级 `govern-retro.mjs`/`govern-state.mjs`/`release-prep-*.mjs`。
4. 落盘 `scripts/dev/preflight-command-spec.mjs (new)`（迁 `auditSkillDocsAndNextSteps`）与入可达链的 `scripts/dev/eval-routing-refusal.mjs (new)`，同步 9 份导入夹具与 `preflight-suite.mjs` 后整文件删除 `cli-parity.mjs` 与 `subcommand-parity.mjs`；在语义级故障矩阵全绿后淘汰残余 671 条 `injections-data-*.mjs` 并同步 `.github/workflows/check.yml:125-175`/`preflight-suite.mjs:301-303`/`merge-gate.mjs`/`AGENTS.md`/`CONTRIBUTING.md:127`。
5. 在 `references/collaboration.md`/`README.md`/`README.en.md` 零厂商宿主名补充协同配方，全对齐 `docs/TDD.md`/`AGENTS.md`/`docs/feature-map.json`/`SKILL.md`，执行 `node scripts/equip.mjs .`（本仓自举 `vendored`）、`compose-agents.mjs .`、`git archive` 分支真包 E2E 与全套仓库门禁；合入后再由总控 PRD 开展 Round 5 盲测验收 `C8`。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 本仓自举锁 `vendored`、外部目标仓默认 `thin-runtime`（已选 · `1A`） | 检测 `kit/skills/` 存在则锁定字节镜像，外部仓默认薄桩 ~150–300L 并留 `--vendor` | 既让业务仓侵入降 99.7%，又让本仓 `equip.mjs . --check` 与 `preflight-suite.mjs:582` 零冲突 | 无 |
| 先迁 `auditSkillDocsAndNextSteps` 再删 `cli-parity.mjs`/`subcommand-parity.mjs`（已选） | 在 `preflight-command-spec.mjs (new)` 基于 `CommandSpec` 保留 `SKILL.md`/`printNextStep` 幽灵参数守卫 | 避免删除旧警察后失去 12+1 入口与 `SKILL.md` 文档漂移防线 | 永不裸删不迁移等价守卫 |
| `C8` Round 5 盲测归口总控合入后，Wave D 自身以分支真包 E2E 验真（已选） | Wave D 合入前先用 `git archive` 分支真包验真全部核心不变量，合入后再由总控闭环 `C8` | 彻底消除 `finalize` 要求合入前全勾 `[x]` 与「合入后才跑 Round 5」的逻辑死锁 | 无 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `scripts/lib/equip-runtime.mjs (new)`、`templates/pf-run.mjs (new)`（升级）、`scripts/equip.mjs`、`equip-ci.mjs`、`templates/githooks-pre-push.sh`、`review.mjs`、`handoff.mjs`、`update.mjs`、`.gitattributes`、`protocol.mjs` | 新增 / 修改 | 3 级外部锁版本运行时 + SHA-256 + 自举 `vendored` / 外部仓默认 `thin-runtime` 分轨 | 所有新接入、升级目标仓与本仓自举 |
| `kit/skills/lib/import-graph-scc.mjs (new)`、`import-graph.mjs`、`edit-gate.mjs`、`govern-checks.mjs`、`govern-retro.mjs`、`govern-state.mjs`、`templates/ci-gitlab.yml (new)`、`templates/ci-generic.sh (new)`、`user-preferences.mjs (new)`、`release-prep-*.mjs` | 新增 / 修改 | 多语 `SCC=0`、遥测 Diff 提案 + `rejected-findings.json`、GitLab/通用 CI、白名单个人偏好、`docs.releaseNotes` 适配 | 多语门禁、复盘治理、多 CI 与发版 |
| `scripts/dev/preflight-command-spec.mjs (new)`、`preflight-suite.mjs`、`cli-parity.mjs`、`subcommand-parity.mjs`、9 份导入 `fixtures-*.mjs`、`fixtures-schema-compat.mjs (new)`、`fixtures-cross-layer-contract.mjs (new)`、`fixtures-semantic-faults.mjs (new)`、`eval-routing-refusal.mjs (new)`、`verify-injections.mjs`、`injections-data.mjs`、`merge-gate.mjs`、`.github/workflows/check.yml`、`CONTRIBUTING.md` | 新增 / 修改 / 删除 | 迁 `auditSkillDocsAndNextSteps` 后删 2 份警察、671 逐字注入收敛为三大矩阵、CI/文档切轨、Eval 入可达链（0 孤儿） | 本仓 CI、回归测试与发布验证 |
| `references/collaboration.md`、`docs/TDD.md`、`AGENTS.md`、`README.md`、`README.en.md`、`docs/feature-map.json`、`SKILL.md` | 修改 | 零厂商宿主名补充面向人 Swarm 与个人 `pf-run.mjs guard` 协同配方 + 全仓文档对齐 | 维护者、人类用户与 AI 会话 |

- **对外可见的变化**：外部目标仓 `equip.mjs` 默认切换 `thin-runtime`（保留 `--vendor`，本仓自举保 `vendored`）；新增 `PF_RUNTIME_DIR`；支持 GitLab/通用 CI 与白名单 `~/.project-forge/preferences.md`；`govern-retro` 产出 `adapter.json` Diff 提案；面向人文档新增零宿主名协同配方。
- **需要同步改的地方**：更新 `docs/TDD.md`、`AGENTS.md`、`README.md`、`README.en.md`、`docs/feature-map.json`、`SKILL.md`、`CONTRIBUTING.md`、`.github/workflows/check.yml` 与 `git archive` 包清单校验。

## 五、冻结的验收标准

<!-- criteria:start -->
- [ ] C1: 外部运行时解耦与自举分轨落地（对应总控 PRD `C6`）：升级 Wave C2 `templates/pf-run.mjs (new)` 支持 `vendored -> PF_RUNTIME_DIR -> 全局锁版本缓存` + SHA-256（缺省或校验失败绝不联网且返回 `EXIT.FACT (3)`）；外部目标仓默认 `thin-runtime`（目标仓侵入 `~150–300L`，保留 `--vendor` 兜底且 `kit/skills/` 内核净减至 `~87K–88K` 行）；本仓自举（含 `kit/skills/`）锁定 `vendored` 镜像，保 `node scripts/equip.mjs . --check` 与 `preflight-suite.mjs:582` 100% 绿灯；`equip-ci`、`.githooks/pre-commit`、`.githooks/pre-push`、`.gitattributes` 全对齐。
- [ ] C2: 多语 `SCC=0` 守卫、确定性遥测提案、多 CI、白名单个人偏好与 `release-prep` 落地（对应总控 PRD `C7`）：`import-graph-scc.mjs (new)` 检出多语言循环导入且 `import-graph.mjs <= 795L`；`govern-retro.mjs` 确定性压缩 `Churn`/`PingPong`/`ToolRepeats` 仅产出建议入库的 `adapter.json`/测试 Diff 提案与 `rejected-findings.json`；`equip-ci.mjs` 生成 GitLab/通用 CI 同源模板；`user-preferences.mjs (new)` 白名单隔离硬拒策略覆写字段；`release-prep` 适配 `docs.releaseNotes`（含 `CHANGELOG.md`）。
- [ ] C3: 先迁自检后删事后警察、671 逐字注入收敛与 Eval 入可达链落地（对应总控 PRD `C7`）：`preflight-command-spec.mjs (new)` 完整承接基于 `CommandSpec` 的 12+1 入口与 `auditSkillDocsAndNextSteps`（`SKILL.md`/`printNextStep` 零幽灵参数），同步 `preflight-suite.mjs`（`<= 792L`）与全部 9 份导入夹具后整文件删除 `scripts/dev/cli-parity.mjs`（661L）与 `scripts/dev/subcommand-parity.mjs`（244L）；`fixtures-schema-compat.mjs (new)`、`fixtures-cross-layer-contract.mjs (new)`、`fixtures-semantic-faults.mjs (new)`（~25–40 条核心语义级故障测试）全通过并归档淘汰 671 条逐字 `injections-data-*.mjs`（同步 `.github/workflows/check.yml:125-175`、`preflight-suite.mjs:301-303`、`merge-gate.mjs`、`AGENTS.md`、`CONTRIBUTING.md:127`，`scripts/dev/` 维护税降 `>= 60%`）；`scripts/dev/eval-routing-refusal.mjs (new)` 通过 `bad/guard/control` 回归、被 `git archive` 排除且通过 `preflight-suite.mjs:270-320` 零孤儿脚本校验。
- [ ] C4: 零厂商宿主名面向人协同配方与全仓文档/门禁对齐（对应总控 PRD `C7`）：`references/collaboration.md`、`README.md`、`README.en.md` 补充「原生多代理编排（Swarm / Agent Teams）与个人 `pf-run.mjs guard` 协同配方」且全仓文档与内核零特定厂商 AI 宿主名称硬绑定；`docs/TDD.md`、`AGENTS.md`、`README.md`、`README.en.md`（`sync-toc.mjs --check` 绿）、`docs/feature-map.json`、`SKILL.md` 全对齐；全套仓库门禁（`preflight.mjs`、`preflight.mjs --package`、`gap-coverage.mjs`、`fixtures.mjs`、`exit-code-parity.mjs`、`bench.mjs`、`e2e-zip-harness.mjs`、`compose-agents.mjs . --check`、`equip.mjs . --check`、`review.mjs .`、`govern-audit.mjs audit .`、`merge-gate.mjs`）全绿。
- [ ] C5: 分支真包 E2E 实证通过并为总控 PRD `C8` 合入后收口就绪：基于 Wave D 分支清洁 `git archive` 真包在隔离沙盒实测通过 `thin-runtime`（侵入 `~150–300L`）与 `--vendor` 双模式接入、低风险 Case 1–2 往返 `<= 3` 步、`flow next <= 300ms`、外部 PR 篡改 `.project-forge/adapter.json (new)` 100% 由 `baseRefOid` 锁拦截、单/多切片 Plan-Only PR 零误关单；总控 PRD `C8`（全切片合入后的 Round 5 三仓端到端盲测）留归全切片合入主干后在总控收口阶段执行验证。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`。
- **高风险路径**：`kit/`、`scripts/lib/`、`templates/`、`SKILL.md`、`AGENTS.md`、`.gitattributes`、`.github/workflows/`、`scripts/dev/preflight.mjs`。
- **故障注入预演**：独立审查对 `equip-runtime.mjs (new)`（SHA-256 篡改放行、缺省尝试联网）、`user-preferences.mjs (new)`（策略字段覆写放行）、`import-graph-scc.mjs (new)`（环漏报）与 `fixtures-semantic-faults.mjs (new)` 全部语义故障测试执行验证，并跑通 `preflight.mjs --package` 与 `merge-gate.mjs`。

## 澄清与补充记录

- 已确认（Critic R1 退回全量闭环修订）：升级 Wave C2 已创建的 `templates/pf-run.mjs (new)` 消除前置倒置；明示本仓自举 `vendored` vs 外部仓默认 `thin-runtime` 分轨；先迁 `auditSkillDocsAndNextSteps` 入 `preflight-command-spec.mjs (new)` 并同步 `preflight-suite.mjs` 与全部 9 份直接导入夹具后再删 `cli-parity.mjs`/`subcommand-parity.mjs`；逐字注入基线校准为 `671` 并同步 `.github/workflows/check.yml:125-175`/`preflight-suite.mjs:301-303`/`AGENTS.md`/`CONTRIBUTING.md:127`；登记 `eval-routing-refusal.mjs (new)` 过零孤儿校验；将 `C8` Round 5 盲测归口总控合入后收口消除 Wave D 勾选死锁；增补 ⑫ 严守零特定厂商 AI 宿主名称红线。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：待实现阶段补齐
- **与草案的差异**：待实现阶段补齐
- **关联同步文件**：待实现阶段补齐
