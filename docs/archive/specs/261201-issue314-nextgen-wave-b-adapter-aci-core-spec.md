---
kind: spec
title: Wave B 单源企业适配层、ACI/CommandSpec 底座与三生命周期异步认领
status: implemented
tier: L3
created: 2026-12-01
updated: 2026-12-02
issue: 314
pr: 315
branch: feat/nextgen-wave-b-adapter-aci-core
owner: planner-nextgen-e14
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-nextgen-e14-r3, round=3, sha=810c7e042414, summary=R3 复核通过：F5（preflight-suite.mjs 入 scope_files 且 795L 单行扩展第 415 行 MULTI_FORGE_CORE_RE 精准放行 ci-manifest-parser.mjs 过 checkPlatformLock）与 F6（handoff-package/plan-next/context-brief 保留生产入口薄转发保 inDegree >= 1 且 DAG 无环过 scanDeadProdLibModules）均已在源码实盘层面彻底闭合，doc-plan audit 与文件名门禁全绿。)"
related_prd: ../../prd/261201-nextgen-control-plane-prd.md
related_todo: ../todo/261201-issue314-nextgen-wave-b-adapter-aci-core-todo.md
high_risk_paths: [kit/, scripts/lib/, templates/, AGENTS.md, scripts/dev/preflight.mjs]
plan_mode: autonomous
task_id: nextgen-wave-b-adapter-aci-core
depends_on: [nextgen-wave-a-stability-fixes]
scope_files: [kit/skills/lib/repo-adapter.mjs, kit/skills/lib/cli-envelope.mjs, kit/skills/lib/command-spec.mjs, kit/skills/lib/ci-manifest-parser.mjs, kit/skills/lib/state-paths.mjs, kit/skills/lib/profile.mjs, kit/skills/lib/overlay.mjs, kit/skills/lib/session-orient.mjs, kit/skills/lib/handoff-package.mjs, kit/skills/lib/plan-next.mjs, kit/skills/lib/context-brief.mjs, kit/skills/lib/workflow-policy.mjs, kit/skills/lib/exit-codes.mjs, kit/skills/lib/cli.mjs, kit/skills/lib/doc-facts.mjs, kit/skills/lib/doc-approval.mjs, kit/skills/lib/doc-slice-graph.mjs, kit/skills/lib/doc-verify.mjs, kit/skills/lib/doc-frontmatter.mjs, kit/skills/lib/doc-templates.mjs, kit/skills/lib/docs.mjs, kit/skills/lib/doc-plan-clarify.mjs, kit/skills/lib/pending-decisions.mjs, kit/skills/lib/plan-index.mjs, kit/skills/lib/pr-template-hydrate.mjs, kit/skills/lib/ledger.mjs, kit/skills/lib/session-topics.mjs, kit/skills/lib/signals.mjs, kit/skills/lib/entropy-signals.mjs, kit/skills/lib/escalation.mjs, kit/skills/lib/platform.mjs, kit/skills/lib/task-backend.mjs, kit/skills/lib/task-backend-local.mjs, kit/skills/lib/critique-rounds.mjs, kit/skills/lib/critique-store.mjs, kit/skills/lib/plan-sync.mjs, kit/skills/lib/gate-truth.mjs, kit/skills/lib/profile-sniffer-ci.mjs, kit/skills/lib/static-gates.mjs, kit/skills/dev-plan/scripts/triage-rules.mjs, kit/skills/dev-plan/scripts/doc-audit.mjs, kit/skills/dev-plan/scripts/doc-plan.mjs, kit/skills/dev-plan/scripts/doc-plan-ops.mjs, kit/skills/dev-flow/scripts/flow.mjs, kit/skills/dev-flow/scripts/flow-next.mjs, kit/skills/dev-flow/scripts/flow-inspect.mjs, kit/skills/dev-flow/scripts/flow-batch.mjs, kit/skills/dev-flow/scripts/flow-start-helpers.mjs, kit/skills/dev-flow/scripts/flow-lifecycle.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs, kit/skills/dev-flow/scripts/flow-merge.mjs, kit/skills/dev-flow/scripts/flow-merge-claim.mjs, kit/skills/dev-flow/scripts/flow-issues.mjs, kit/skills/dev-review/scripts/review-pack.mjs, kit/skills/dev-review/scripts/review-empirical.mjs, kit/skills/dev-review/scripts/review-locks.mjs, kit/skills/dev-govern/scripts/govern-docs.mjs, kit/skills/dev-govern/scripts/govern-state.mjs, kit/skills/dev-govern/scripts/govern-tests.mjs, kit/skills/templates/docs-prd.md, kit/skills/templates/docs-spec.md, kit/skills/templates/docs-todo.md, scripts/lib/protocol.mjs, scripts/lib/agents-sections.mjs, scripts/lib/equip-bootstrap.mjs, scripts/lib/survey-reentry.mjs, scripts/lib/claims.mjs, scripts/lib/survey-docs.mjs, scripts/lib/review-helpers.mjs, scripts/review.mjs, scripts/survey.mjs, scripts/compose-agents.mjs, scripts/handoff.mjs, scripts/dev/preflight.mjs, scripts/dev/preflight-suite.mjs, scripts/dev/cli-parity.mjs, scripts/dev/subcommand-parity.mjs, scripts/dev/exit-code-parity.mjs, scripts/dev/fixtures-plan-wave.mjs, scripts/dev/fixtures-repo-alignment.mjs, scripts/dev/injections-data-plan-wave.mjs, scripts/dev/fixtures-wave-b-adapter-aci.mjs, scripts/dev/fixtures.mjs]
---

# Wave B 单源企业适配层、ACI/CommandSpec 底座与三生命周期异步认领 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（企业配置单源、Schema 归一化、单源 `CommandSpec`+`emitBlock()`、Swarm 锚点与三生命周期异步认领核心；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-02` |
| 分支 / Issue / PR | `feat/nextgen-wave-b-adapter-aci-core` / #314 / #315 |
| 负责人 / 内审状态 | planner-nextgen-e14 / `rejected (R2 -> 修订待 R3 复审)` |
| 规划态 | `autonomous`（前置依赖 `nextgen-wave-a-stability-fixes`，认领总控 PRD `C2`、`C3`） |
| 关联 PRD / Todo | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/archive/todo/261201-issue314-nextgen-wave-b-adapter-aci-core-todo.md` |

- **变更一句话**：收窄 `scripts/lib/protocol.mjs:111` 排雷 `.project-forge`、落地复用 `profile.mjs` 的单源 `resolveRepoAdapter()`（绝不强压 `AGENTS.md`）与 `protocol.mjs` 单口 manifest 归一化、建成 `cli-envelope.mjs (new)` + `command-spec.mjs (new)` + 闭集 `emitBlock()` 底座（先迁 `flow.mjs` + `review-pack.mjs` 并同步适配 `cli-parity.mjs`/`subcommand-parity.mjs`）、收口交接器/YAML/状态域/指纹并新增 Swarm 锚点与独立 clone 水合，同时彻底落地三生命周期分离（同步全部 4 生产文件与 3 夹具/注入文件）与多人跨时区异步认领闭环（根治 R4 `P1-2`/`P1-6`/`P1-7`/`P1-8`/`P1-11`）。

## 系统变更全景

```mermaid
flowchart LR
  Adp["企业适配单源"] --> Core["流转与门禁"]
  Spec["CommandSpec闭集"] --> Env["ACI回执信封"]
  Env --> Core
  Ori["定向与Swarm锚"] --> Core
  Life["三态与异步认领"] --> Core
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `scripts/lib/protocol.mjs`、`scripts/handoff.mjs`、`agents-sections.mjs`、`equip-bootstrap.mjs`、`survey-reentry.mjs`、`kit/skills/lib/ledger.mjs` | 修改 | 增补 ②③：收窄 `protocol.mjs:111` `LEGACY_PATH_SPECS`；定死 `protocol.mjs` 为 4 处 `manifest.schemaVersion === 1\|2\|3` 唯一入口归一化落点（零环依赖）；`ledger.mjs` 补 `schemaVersion: 1` |
| `kit/skills/lib/repo-adapter.mjs (new)`、`kit/skills/lib/profile.mjs` | 新增 / 修改 | 唯一 `resolveRepoAdapter()`：解析 `.project-forge/adapter.json (new)`（含 `authority` 与 `allowSingleSession: false`）、**导入并复用 `profile.mjs`** 实现旧 `AGENTS.md` 入口双读（守 `checkDevProfileParity`）、子目录单向收紧、`baseRefOid` 锁、`CODEOWNERS`、`external:<PREFIX>`、`scopes[]`、`locale` |
| `kit/skills/lib/command-spec.mjs (new)`、`kit/skills/lib/cli-envelope.mjs (new)`、`exit-codes.mjs`、`flow.mjs`、`review-pack.mjs`、`scripts/dev/cli-parity.mjs`、`subcommand-parity.mjs` | 新增 / 修改 | 增补 ④ + ACI：`CommandSpec` + 闭集 `emitBlock()` + 双胞胎输出/头尾格式/PowerShell 零回显/`--input-file`/排他原子写；先迁 `flow.mjs` + `review-pack.mjs` 并同步适配 `cli-parity.mjs`/`subcommand-parity.mjs` 识别 `CommandSpec`（保 `preflight-suite.mjs:777-778` 绿灯），全仓禁新增未入册 `BLOCKED_*` 与新暗参数 |
| `kit/skills/lib/session-orient.mjs`、`handoff-package.mjs`、`plan-next.mjs`、`context-brief.mjs`、`overlay.mjs`、`flow-next.mjs` | 修改 | 增补 ⑤ + 3->1 交接器：`handoff-package`/`plan-next`/`context-brief` 收口为薄转发兼容层（其中 `handoff-package.mjs` 对 `visual-brief.mjs` 的导入在 Wave C1 清零）；增 `<=5L` 无状态 `briefSnippet`、3 行 P2P `Handoff Card`、多切片只吐锚点、独立 clone `git-reconstructed` 水合、`overlay.mjs` 切片注入，根治 `P1-6`/`P1-7` |
| `doc-approval.mjs`、`doc-templates.mjs`、`docs.mjs`、`doc-plan-clarify.mjs`、`pending-decisions.mjs`、`doc-slice-graph.mjs`、`doc-verify.mjs`、`plan-index.mjs`、`pr-template-hydrate.mjs`、`flow-merge-claim.mjs`、`kit/skills/templates/docs-*.md`、`fixtures-plan-wave.mjs`、`fixtures-repo-alignment.mjs`、`injections-data-plan-wave.mjs` | 修改 | 增补 ⑥：三生命周期分离（`owner_account` 入 `computeOwnerHeaderHash`、停写 `plan_mode:` 全链路同步、`deliveryKind`、`evaluateIssueCloseGuard` 首行短路、诚实 `agent-attested`+`platform-oob` 严禁引入伪 `tty`）与跨时区异步认领（`sliceKeyOf` 修正、`readPlanDocsFromGitRef`、`BLOCKED_OPEN_PLAN_PR`、`afterOid`、Step 5 CAS 回滚、`readAllLocalGitClaimLeasesFast <= 300ms`、`planned_at` 3 档漂移、修 `flow-merge-claim.mjs:468`） |
| `kit/skills/lib/ci-manifest-parser.mjs (new)`、`state-paths.mjs (new)`、`triage-rules.mjs`、`doc-audit.mjs`、`claims.mjs`、`doc-facts.mjs`、`govern-docs.mjs`、`session-topics.mjs` | 新增 / 修改 | 单源 YAML 解析、2 域状态、单一 `defectKey`、零摩擦 `claimEpoch`、`BASE DRIFT`、分支绑定 `session-topics` 与 1/8 `omittedItemIds`、路径驱动 `triage`（根治 `P1-8`）及根治 `P1-2`/`P1-11` |

## 一、背景与边界声明

- **要改什么**：完成单源企业适配层与 Schema 归一化、ACI 与 `CommandSpec`+`emitBlock()` 底座（先迁 2 高频入口并同步适配 `cli-parity.mjs`/`subcommand-parity.mjs`）、Swarm 锚点与三套交接器归一、以及三生命周期分离与多人异步认领内核，同时根治 R4 `P1-2`/`P1-6`/`P1-7`/`P1-8`/`P1-11`。
- **不改什么**：不强行压缩 `AGENTS.md` 正文篇幅（`5A`）；不修改 Visual Studio 与入库 HTML（Wave C1）；不迁移剩余 10+1 套 CLI 与 75 个存量未入册码（Wave C1）；不改 `equip.mjs` 默认分发模式（Wave D）。
- **本期不做**：不上线 `flow ship`、`--adopt-dirty`、`--use-current-workspace`、`pf-run.mjs guard`、`.githooks/pre-commit`、`flow start --delivery plan-only` 或删 `cli-parity.mjs`（分属 Wave C1/C2/D）。
- **复用既有模块**：`kit/skills/lib/profile.mjs`（遵守 `preflight-suite.mjs:235-237` `checkDevProfileParity`）、`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/overlay.mjs`、`kit/skills/lib/path-intent.mjs`、`kit/skills/lib/doc-verify.mjs`、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/workflow-policy.mjs`。
- **架构基线关系**：严格遵守 `arch-rules` 与 `SCC = 0`；`scripts/lib/` 单向消费 `kit/skills/lib/`；4 处 manifest 归一化定死于 `scripts/lib/protocol.mjs`（纯上游基座，零循环导入风险）。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **增补 ② 立即排雷 `scripts/lib/protocol.mjs:111` + 单源企业适配层 `kit/skills/lib/repo-adapter.mjs (new)`**：
   - **排雷 `LEGACY_PATH_SPECS`**：将 `scripts/lib/protocol.mjs:111` 从 `{ path: '.project-forge', kind: 'dir', ... }` 收窄为仅匹配旧版清单文件（`kind: 'file'`，匹配 `.project-forge` 下的旧版 `manifest.json`），彻底杜绝误杀新 `.project-forge/adapter.json (new)`。
   - **严格遵守 `checkDevProfileParity`（`preflight-suite.mjs:235-237`）**：`kit/skills/lib/repo-adapter.mjs (new)` **严禁私自复写 `parseDevProfile`/`parseAgentsProfile`/`DEV_PROFILE_KEYS`**，必须导入并复用 `kit/skills/lib/profile.mjs` 实现旧 `AGENTS.md` 入口双读归一化，下游零 `if (legacy)` 分支；遵守决策 `5A` 绝不强压 `AGENTS.md` 正文篇幅。
   - **完整 Schema、子目录单向收紧与 `baseRefOid` 基线锁**：解析 `.project-forge/adapter.json (new)` 与 `<subdir>/.project-forge/adapter.json`，支持 `docs`、`tickets`（含 `external:<PREFIX>` 零 API）、`governanceTier`（`observe|ratchet|strict`）、`authority`（`mode: 'agent-attested' | 'platform-oob'`、`allowSingleSession: false` 默认禁用且锁 `baseRefOid`）、`codeowners`、`surfaces`、`scopes[]`（`{scopeDir}`/`{changedFiles}`/`nativeCheckers`/`maxFileLines`/`archRules`/`worktreeEnv`）、`locale`（`en|zh|auto`）、`overlays`/`hooks`；越权放宽报 `BLOCKED_ADAPTER_PRIVILEGE_RELAXATION`（`EXIT.FACT`）；`.project-forge/**` 强制 `high-risk`，外部 PR 以 `baseRefOid` 读取策略与 `overlays/`。
   - **`overlay.mjs` + 根治 `P1-2`/`P1-11`**：`overlay.mjs` 接入 `session-orient.mjs` 路径切片注入；`scripts/lib/claims.mjs:43` 传 `{ ignoreAfterDecisionsHeading: true }` + `kit/skills/lib/doc-facts.mjs:72,147-168,513` 补中文标点分词边界（根治 `P1-2`）；统一权威 TDD 解析根治 `P1-11`。

2. **增补 ③ 全量 Schema 版本化与 `scripts/lib/protocol.mjs` 单口 manifest 归一化（零环依赖）**：
   - `kit/skills/lib/ledger.mjs` 读写补 `schemaVersion: 1`（旧无版本号账本入口归一化为 v1）。
   - 在 **`scripts/lib/protocol.mjs`** 导出唯一 `normalizePfManifest(raw)` 函数，收口 `scripts/handoff.mjs:496`、`scripts/lib/agents-sections.mjs:511`、`scripts/lib/equip-bootstrap.mjs:537`、`scripts/lib/survey-reentry.mjs:166` 4 处分散的 `manifest.schemaVersion === 1 || 2 || 3` 判别（因上述 4 文件均已单向依赖 `protocol.mjs`，天然 `SCC = 0`），下游零 `if (legacy)` 分支。

3. **增补 ④ 单源 `CommandSpec` + 闭集 `emitBlock()` + 同步适配 `cli-parity`/`subcommand-parity` + `cli-envelope.mjs (new)`**：
   - 新增 `kit/skills/lib/command-spec.mjs (new)` 声明式定义子命令、参数类型与自动派生 `--help`，在 `exit-codes.mjs` 与 `cli-envelope.mjs (new)` 落地闭集 `emitBlock(code, details)`。
   - Wave B 先迁移最高频 2 套入口（`kit/skills/dev-flow/scripts/flow.mjs` + `kit/skills/dev-review/scripts/review-pack.mjs`），**同步改造 `scripts/dev/cli-parity.mjs` 与 `scripts/dev/subcommand-parity.mjs` 识别 `CommandSpec` 导出元数据**，确保迁移后 `preflight-suite.mjs:777-778` 零误报全绿；并在 `preflight.mjs`/`exit-code-parity.mjs` 立门禁硬禁全仓新增未入册 `BLOCKED_*` 与新暗参数。
   - `cli-envelope.mjs (new)` 实现：双胞胎同源输出（文本 + `--json`）、头置 `<key>_count`/`<key>_ids`、尾置按 OS/Shell 转义唯一 `Next:`（等待/终态/`unverifiable` 禁发）、PowerShell 5.1 脱引号零回显诊断、载荷命令一等 `--input-file <utf8-path>` / `--input -`（stdin JSON）、拒收含结构化 `nextSteps` 且禁列 5 示例名、终态 `O_CREAT|O_EXCL` + `fsync` 排他原子写。

4. **增补 ⑤ 交接器归一 `session-orient.mjs`（明确薄转发保活边界）+ Swarm 锚点 + 独立 Clone 水合（根治 `P1-6`/`P1-7`）**：
   - **明确退场与保活边界（过 `scanDeadProdLibModules` 门禁）**：核心投影全部收口至唯一 `kit/skills/lib/session-orient.mjs`；Wave B 期间明确保留生产入口经 `handoff-package.mjs`（`ROLE_BOUNDARY` 及兼容包装）、`plan-next.mjs`（`doc-plan next` 兼容转发）、`context-brief.mjs`（薄转发）的真实导入调用（确保三者生产 `inDegree >= 1`，100% 通过 `scripts/dev/preflight-kernel-parity.mjs:110-133,338-341` `scanDeadProdLibModules` 门禁；且 `handoff-package.mjs` 与 `plan-next.mjs` 对 `visual-brief.mjs` 的导入统一归 Wave C1 随 Visual 翻转一并清零）。
   - 单源 `workflow-policy.mjs:resolveFaultInjectionRequirement` 根治 `P1-6`；审查者归档路径锚定 `worktreePath` 且 `review-pack pack` 置前根治 `P1-7`；新增 `<= 5L` 无状态 Git 锚点 `briefSnippet`（`orient --task <id> --role <r> --base <sha> [--spec ...] --json`）、3 行 P2P `Handoff Card`、多切片 `flow next` 只吐锚点不灌源码、独立 clone `git-reconstructed` 零本地账本水合。

5. **增补 ⑥ 三生命周期分离与跨时区多人异步认领闭环（全量文件对齐）**：
   - **文档客观成熟态（Git Frontmatter）**：仅存客观成熟字段——`planned_at = merge-base`、`owner`、`owner_account`（严禁 CLI 传入，纳入 `kit/skills/lib/doc-approval.mjs:87` `computeOwnerHeaderHash` 防同机伪造）；**停写无运行效力的 `plan_mode:` 全链路同步**：
     - 模板：`kit/skills/templates/docs-prd.md`、`docs-spec.md`、`docs-todo.md`；
     - 4 个生产文件：`kit/skills/lib/doc-templates.mjs:344,382,433`（停写新文档 `plan_mode:`）、`kit/skills/lib/docs.mjs:29-31`（`DOC_FRONTMATTER_KEY_ORDER` 标旧字段兼容读不新写）、`kit/skills/lib/doc-plan-clarify.mjs:346`（改为基于 `adapter.json: authority` + 门型/决策表判定交互要求，兼容旧文档 `plan_mode` 读）、`kit/skills/lib/pending-decisions.mjs:44,91`（历史兼容读，新文档不强制写 `plan_mode:`）；
     - 3 个测试/注入文件：`scripts/dev/fixtures-plan-wave.mjs:30,46,127-144,290-297`、`scripts/dev/fixtures-repo-alignment.mjs:99-100`、`scripts/dev/injections-data-plan-wave.mjs:16-25`（按 Wave A 规则同步修订或注销换轨等价契约测试）。
     - 严守底线：**绝不把 `plan-only` 或执行授权写入 Frontmatter**。
   - **单次 PR 交付意图（任务账本 `deliveryKind: 'impl' | 'plan-only'`）**：`pr-template-hydrate.mjs:393,417` 用单源 `evaluateIssueCloseGuard` 首行短路替代 `keepOpenMasterIssue`，单 Issue 与多切片 Plan-Only PR 一律 `Part of #N` 绝不误关单；`flow-lifecycle-finalize.mjs` 锁死不归档未实施文档；PR 合入后账本终结、`deliveryKind` 消亡。
   - **人工执行授权（仓外 `state/` `authGrant` + `adapter.json: authority`）**：**严禁引入伪安全 `tty`/`isTTY` 豁免**，直接落地诚实 `agent-attested`（强记 `userQuote`）与 `platform-oob`（维护者平台外带强验）双态；`doc-plan approve` 交互态缺凭证报 `BLOCKED_HUMAN_APPROVAL_REQUIRED`（exit 4 且禁发绕过 `Next:`）；`authority.allowSingleSession` 默认 `false` 锁 `baseRefOid`。
   - **多人异步认领内核**：修正 `kit/skills/lib/doc-slice-graph.mjs:107-114` `sliceKeyOf()` 为 `task_id -> slug -> issue-N`；`plan-index.mjs` 新增 `readPlanDocsFromGitRef` 直读远端基线 Git Tree；跨平台 `refs/pf/claims/plan-*` 探测拦截未合规划 PR（`BLOCKED_OPEN_PLAN_PR`）；`afterOid` 比对精准分流真竞态 `BLOCKED_ISSUE_ALREADY_CLAIMED` 与服务端拒收 `WARN_GIT_CLAIM_REF_UNSUPPORTED`；Step 5 失败精准 CAS 回滚防僵尸锁（新建删 `:<ref>`，`--takeover` 恢复原 `expectedOid`）；零 spawn `readAllLocalGitClaimLeasesFast` 保持 `flow next <= 300ms`；`planned_at = merge-base` 三档漂移（浅克隆降级 `WARN_PLAN_DRIFT_UNREACHABLE`，符号复用 `kit/skills/lib/doc-verify.mjs:89-93` `checkNameExists`）；修复 `kit/skills/dev-flow/scripts/flow-merge-claim.mjs:468` 硬编码支持 `generic-git`/`contributor-fork`/`external:<PREFIX>`。

6. **路径驱动 `triage`、单源 YAML（含 `checkPlatformLock` 白名单）、2 域状态、单一 `defectKey`、零摩擦 `claimEpoch` 与分支绑定 `session-topics`**：
   - `triage-rules.mjs` 与 `doc-audit.mjs:156-186` 路径/契约优先且 `classifyDoorType` 消费 `stripNegatedClauses`（根治 `P1-8`）；
   - `kit/skills/lib/ci-manifest-parser.mjs (new)` 合并 3 份 YAML 解析器（支持 reusable workflow 与 `.gitlab-ci.yml` `include`/`extends`），并**同步在 `scripts/dev/preflight-suite.mjs:415-433` 将 `kit/skills/lib/ci-manifest-parser.mjs` 精准加入 `MULTI_FORGE_CORE_RE` 豁免白名单**（绝不放宽其余文件的 `FORBIDDEN_PLATFORM_RE` 平台锁定），确保通过 `preflight.mjs` `checkPlatformLock`；
   - `state-paths.mjs (new)` 2 域状态；`signals.mjs` 单一 `defectKey`；零摩擦 `claimEpoch`（`orient` 永不拦旧 epoch）；`behind > 0` `BASE DRIFT`；分支绑定 `session-topics.mjs` + 1/8 `omittedItemIds`。

### 贴顶生产文件（`>= 750L`）防爆 800 行预算表

| 触达的贴顶文件 | 当前行数 | 防爆策略 | 目标行数 |
| --- | --- | --- | --- |
| `scripts/dev/preflight-suite.mjs` | 795L | 仅在第 415 行 `MULTI_FORGE_CORE_RE` 正则单行精准追加 `ci-manifest-parser` 分支（净增 `0` 行） | `<= 795L` |
| `kit/skills/lib/docs.mjs` | 791L | 仅调整 `DOC_FRONTMATTER_KEY_ORDER` 与兼容标记（零膨胀） | `<= 791L` |
| `scripts/review.mjs` | 790L | 配置与 TDD 解析迁入 `repo-adapter.mjs (new)` 与 `review-helpers.mjs`（582L） | `< 780L` |
| `kit/skills/dev-review/scripts/review-empirical.mjs` | 789L | 删本地故障注入重复判断，复用 `workflow-policy.mjs:resolveFaultInjectionRequirement` | `< 775L` |
| `kit/skills/dev-govern/scripts/govern-state.mjs` | 789L | 路径解析委派 `state-paths.mjs (new)` | `< 780L` |
| `kit/skills/lib/critique-rounds.mjs` | 789L | 存储读写与信封委派 `critique-store.mjs`（186L）与 `cli-envelope.mjs (new)` | `< 775L` |
| `kit/skills/lib/platform.mjs` | 788L | `external:<PREFIX>` 与适配委派 `repo-adapter.mjs (new)` 与 `task-backend.mjs`（304L） | `< 785L` |
| `kit/skills/dev-plan/scripts/doc-plan.mjs` / `doc-plan-ops.mjs` | 787L / 785L | 排版与 `--input-file` 委派 `cli-envelope.mjs (new)` | `< 775L` / `< 775L` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs` / `flow-lifecycle.mjs` | 787L / 778L | 委派 `cli-envelope.mjs (new)` 与 `state-paths.mjs (new)` | `< 775L` / `< 770L` |
| `kit/skills/lib/ledger.mjs` | 784L | 路径收口 `state-paths.mjs (new)`，`schemaVersion: 1` 与 `deliveryKind`/`claimEpoch` 紧凑封装 | `< 785L` |
| `kit/skills/lib/escalation.mjs` / `plan-sync.mjs` / `flow-start-helpers.mjs` | 781L / 781L / 781L | `defectKey` 归 `signals.mjs`（303L），CAS/Tree 探测归 `flow-merge-claim.mjs`（637L）与 `plan-index.mjs`（618L） | 均 `< 780L` |
| `kit/skills/lib/pr-template-hydrate.mjs` | 780L | `evaluateIssueCloseGuard` 抽入 `kit/skills/lib/collab-render.mjs`（726L）或 `doc-approval.mjs`（354L），本文件净减 | `< 775L` |
| `scripts/handoff.mjs` / `scripts/survey.mjs` | 775L / 772L | 删局部 manifest/配置解析，委派 `protocol.mjs:normalizePfManifest` 与 `repo-adapter.mjs (new)` | `< 765L` / `< 770L` |
| `kit/skills/dev-flow/scripts/flow-merge.mjs` / `kit/skills/lib/workflow-policy.mjs` | 771L / 760L | 输出委派 `cli-envelope.mjs (new)`，配置归 `repo-adapter.mjs (new)` | `< 765L` / `< 760L` |

### 数据与状态变更

- 新增目标仓可选配置 `.project-forge/adapter.json (new)`（含 `authority` 段）；无文件时复用 `profile.mjs` 入口双读旧 `AGENTS.md`。
- 仓外目录收敛至 `<gitCommonDir>/project-forge/{state,telemetry}/`；`state/` 持久化 `authGrant`；任务账本新增 `schemaVersion: 1`、`deliveryKind`、`claimEpoch`、`externalRef`、`plannedAt`。
- 新规划模板与 `doc-templates.mjs` 停写 `plan_mode:`，Frontmatter 新增防篡改 `owner_account` 与 `planned_at = merge-base`。

### 异常、回退与安全边界

- 外部 PR 修改 `.project-forge/**`（含 `authority.allowSingleSession`）或 `.agents/forge-overlays/*` 必须锁定 `baseRefOid` 基线版本。
- `owner_account` 严禁由任何 CLI 标志覆写，纳入 `computeOwnerHeaderHash` 防同机伪造；严禁引入伪安全 `tty`/`isTTY` 豁免。
- PowerShell 脱引号诊断路径绝不回显原始参数；Step 5 建 worktree 失败必精准 CAS 回滚防僵尸锁。

### 实现顺序

1. 在 `scripts/dev/fixtures-wave-b-adapter-aci.mjs (new)` 编写覆盖增补 ②–⑥ 与全部 Wave B 能力的正反 Red 用例，同步更新 `scripts/dev/fixtures-plan-wave.mjs:30,46,127-144,290-297`、`scripts/dev/fixtures-repo-alignment.mjs:99-100` 与 `scripts/dev/injections-data-plan-wave.mjs:16-25`。
2. 收窄 `scripts/lib/protocol.mjs:111` `LEGACY_PATH_SPECS` 并在 `protocol.mjs` 落地 `normalizePfManifest` 收口 4 处 manifest 版本判断；落盘 `state-paths.mjs (new)`、`ci-manifest-parser.mjs (new)`、`repo-adapter.mjs (new)`（复用 `profile.mjs`）、`command-spec.mjs (new)`、`cli-envelope.mjs (new)`，补 `ledger.mjs` `schemaVersion: 1`。
3. 迁移 `flow.mjs` + `review-pack.mjs` 至 `CommandSpec` + 闭集 `emitBlock()`，**同步改造 `scripts/dev/cli-parity.mjs` 与 `scripts/dev/subcommand-parity.mjs` 识别 `CommandSpec`** 并在 `preflight.mjs`/`exit-code-parity.mjs` 立禁新增未入册码与暗参数门禁；接入适配层根治 `P1-2`/`P1-11`。
4. 收口 3->1 `session-orient.mjs`（薄转发保留旧导出，含 `briefSnippet`/3 行 `Handoff Card`/`git-reconstructed`/`overlay.mjs`/`P1-6`/`P1-7`）、升级路径优先 `triage`（`P1-8`）、落地三生命周期分离（全量同步 4 个生产文件与 3 份模板）与多人异步认领内核。
5. 落地单一 `defectKey`、零摩擦 `claimEpoch`、`BASE DRIFT` 与分支绑定 `session-topics.mjs`，运行 `node scripts/equip.mjs .` 并全跑仓库门禁与故障注入。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| `repo-adapter.mjs (new)` 复用 `profile.mjs` + `protocol.mjs` 单口 manifest 归一化（已选） | 遵守 `checkDevProfileParity` 不复制 `parseDevProfile`，将 4 处 manifest 归一落于上游 `protocol.mjs` | 零触发 `preflight-suite.mjs:235-237` 且天然 `SCC = 0` | 无 |
| Wave B 同步适配 `cli-parity.mjs`/`subcommand-parity.mjs` 识别 `CommandSpec`（已选） | 过渡期保持 `preflight-suite.mjs:777-778` 绿灯，待 Wave C1 迁完全部 12+1 套后再由 Wave D 整文件删除 | 避免 Wave B 迁完 2 套入口即撞毁现有 CI 门禁 | 无 |
| 三生命周期分离 + 严禁引入伪安全 `tty`（已选） | Frontmatter 仅存成熟态、`deliveryKind` 落账本、`authGrant` 落仓外 `state/` + `adapter.json: authority`（`agent-attested`/`platform-oob`） | 防止 Frontmatter 自锁、单 Issue 误关单与 AI PTY 伪造审批 | 永不把单次 PR 交付意图或授权写入 Frontmatter |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `scripts/lib/protocol.mjs`、`scripts/handoff.mjs`、`agents-sections.mjs`、`equip-bootstrap.mjs`、`survey-reentry.mjs`、`ledger.mjs` | 修改 | 收窄 L111 `LEGACY_PATH_SPECS`、`protocol.mjs` 单源 `normalizePfManifest`、`ledger` 补 `schemaVersion: 1` | `survey`、`handoff`、`review`、套件升级与账本 |
| `kit/skills/lib/repo-adapter.mjs (new)`、`profile.mjs`、`state-paths.mjs (new)`、`ci-manifest-parser.mjs (new)`、`scripts/dev/preflight-suite.mjs` | 新增 / 修改 | 单源企业适配层（复用 `profile.mjs`、含 `authority`）、2 域状态、单源 YAML 解析器及 `preflight-suite.mjs:415-433` `MULTI_FORGE_CORE_RE` 精准放行 | 全仓配置、状态、CI 探测与平台锁门禁 |
| `kit/skills/lib/command-spec.mjs (new)`、`cli-envelope.mjs (new)`、`exit-codes.mjs`、`flow.mjs`、`review-pack.mjs`、`scripts/dev/cli-parity.mjs`、`subcommand-parity.mjs`、`preflight.mjs`、`exit-code-parity.mjs` | 新增 / 修改 | `CommandSpec` + 闭集 `emitBlock()` + ACI 信封，先迁 2 入口并同步适配两套 parity 检查，硬禁新增未登记码与暗参数 | `flow`、`review-pack` 与全仓门禁 |
| `kit/skills/lib/session-orient.mjs`、`handoff-package.mjs`、`plan-next.mjs`、`context-brief.mjs`、`overlay.mjs`、`workflow-policy.mjs`、`flow-next.mjs` | 修改 | 3->1 交接器（生产入口保留经旧三模块薄转发保 `inDegree >= 1` 过 `scanDeadProdLibModules`）、`briefSnippet`/3 行 `Handoff Card`/`git-reconstructed`、`overlay.mjs` 接线、根治 `P1-6`/`P1-7` | 主/子代理定向与原生 Swarm 协同 |
| `doc-approval.mjs`、`doc-templates.mjs`、`docs.mjs`、`doc-plan-clarify.mjs`、`pending-decisions.mjs`、`doc-slice-graph.mjs`、`doc-verify.mjs`、`plan-index.mjs`、`pr-template-hydrate.mjs`、`flow-merge-claim.mjs`、`flow-inspect.mjs`、`flow-lifecycle-finalize.mjs`、`kit/skills/templates/docs-*.md`、`fixtures-plan-wave.mjs`、`fixtures-repo-alignment.mjs`、`injections-data-plan-wave.mjs` | 修改 | 三生命周期分离、停写 `plan_mode:` 全链路同步、多人跨时区异步认领原语全闭环 | 规划审批、PR 生成与跨人异步认领 |
| `triage-rules.mjs`、`doc-audit.mjs`、`claims.mjs`、`doc-facts.mjs`、`govern-docs.mjs`、`signals.mjs`、`entropy-signals.mjs`、`escalation.mjs`、`session-topics.mjs`、`flow-batch.mjs`、`scripts/dev/fixtures-wave-b-adapter-aci.mjs (new)`、`scripts/dev/fixtures.mjs` | 新增 / 修改 | 路径驱动 `triage`（`P1-8`）、根治 `P1-2`/`P1-11`、单一 `defectKey`、`claimEpoch`、`BASE DRIFT`、分支绑定 `session-topics` + 1/8 指针与 Wave B 双向夹具 | 分流、体检、并发与回归测试 |

- **对外可见的变化**：支持 `.project-forge/adapter.json (new)`（含 `authority`）与 `external:<PREFIX>`；`orient` 新增 `--base`/`--spec` 无状态 `briefSnippet`、`Handoff Card` 与 `git-reconstructed`；载荷 CLI 新增 `--input-file`/`--input -`；新模板与 `doc-templates.mjs` 停写 `plan_mode:`；交互态缺凭证报 `BLOCKED_HUMAN_APPROVAL_REQUIRED`（exit 4）；单/多切片 Plan-Only PR 统一 `Part of #N`；新增 `BLOCKED_ADAPTER_PRIVILEGE_RELAXATION`、`BLOCKED_HUMAN_APPROVAL_REQUIRED`、`BLOCKED_OPEN_PLAN_PR`、`WARN_GIT_CLAIM_REF_UNSUPPORTED`、`WARN_PLAN_DRIFT_UNREACHABLE`。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；同步 `cli-parity.mjs`/`subcommand-parity.mjs`/`exit-code-parity.mjs` 与 3 份 `plan_mode` 夹具/注入文件。

## 五、冻结的验收标准

<!-- criteria:start -->
- [x] C1: 排雷 `protocol.mjs:111`、单源企业适配层与 Schema 归一化达标（对应总控 PRD `C2`）：`scripts/lib/protocol.mjs:111` 仅匹配旧版清单文件绝不误杀 `.project-forge/adapter.json (new)`；`repo-adapter.mjs (new)` 导入复用 `profile.mjs`（通过 `checkDevProfileParity`）支持全量字段（含 `authority.allowSingleSession: false` 锁 `baseRefOid`、`external:<PREFIX>` 零 API、`CODEOWNERS`、`scopes[]`、`observe|ratchet|strict`、`locale`）、入口双读旧 `AGENTS.md`（下游零 `if (legacy)` 且不压缩正文）、子目录单向收紧（`BLOCKED_ADAPTER_PRIVILEGE_RELAXATION`）、`overlay.mjs` 接入 `session-orient.mjs`、根治 `P1-2`/`P1-11`；`ledger.mjs` 补 `schemaVersion: 1` 且 4 处 `manifest.schemaVersion` 在 `scripts/lib/protocol.mjs` 单口归一化（`SCC = 0`）。
- [x] C2: ACI 表面与 `CommandSpec` + 闭集 `emitBlock()` 底座落地（对应总控 PRD `C3`）：`cli-envelope.mjs (new)` 统一双胞胎输出、头置计数/ID、尾置 OS 转义唯一 `Next:`（等待/终态/`unverifiable` 禁发）、PowerShell 脱引号零回显诊断、`--input-file`/`--input -`、拒收无 5 示例名与排他原子写；`command-spec.mjs (new)` + `emitBlock()` 完成 `flow.mjs` 与 `review-pack.mjs` 迁移并同步适配 `cli-parity.mjs`/`subcommand-parity.mjs` 保持 `preflight-suite.mjs:777-778` 绿灯，全仓硬禁新增未入册 `BLOCKED_*` 与新暗参数。
- [x] C3: 交接器归一、Swarm 锚点、路径分流与 YAML/状态/围栏归一化落地（对应总控 PRD `C3`）：3->1 `session-orient.mjs` 收口核心投影且明确保留生产入口经 `handoff-package`/`plan-next`/`context-brief` 薄转发（确保三者生产 `inDegree >= 1`，通过 `preflight-kernel-parity.mjs:110-133,338-341` `scanDeadProdLibModules`），输出 `<=5L` 无状态 `briefSnippet`、3 行 P2P `Handoff Card`、多切片 `flow next` 只吐锚点不灌源码、独立 clone 支持 `git-reconstructed` 水合，根治 `P1-6`/`P1-7`；路径驱动 `triage` 根治 `P1-8`；单源 `ci-manifest-parser.mjs (new)` 支持 reusable workflow 与 GitLab `include`/`extends` 并在 `scripts/dev/preflight-suite.mjs:415-433` 精准加入 `MULTI_FORGE_CORE_RE` 通过 `checkPlatformLock`；`state-paths.mjs (new)` 2 域状态、单一 `defectKey`、零摩擦 `claimEpoch`（`orient` 永不拦旧 epoch）、`behind > 0` `BASE DRIFT` 与分支绑定 `session-topics.mjs` 1/8 `omittedItemIds`。
- [x] C4: 三生命周期分离与多人跨时区异步认领闭环落地（对应总控 PRD `C3`）：Frontmatter 永不写 `plan-only` 或授权、`owner_account` 禁 CLI 传入并入 `doc-approval.mjs:87` `computeOwnerHeaderHash`、停写 `plan_mode:` 全链路同步（`docs-{prd,spec,todo}.md`、`doc-templates.mjs:344,382,433`、`docs.mjs:29-31`、`doc-plan-clarify.mjs:346`、`pending-decisions.mjs:44,91`、`fixtures-plan-wave.mjs:30,46,127-144,290-297`、`fixtures-repo-alignment.mjs:99-100`、`injections-data-plan-wave.mjs:16-25`）；账本 `deliveryKind` 与 `evaluateIssueCloseGuard` 首行短路确保单/多切片 Plan-Only 一律 `Part of #N`；严禁引入伪 `tty`，诚实 `agent-attested`/`platform-oob` 且 `doc-plan approve` 缺凭证报 `BLOCKED_HUMAN_APPROVAL_REQUIRED`（exit 4 且禁发绕过 `Next:`）；`doc-slice-graph.mjs:107-114` `sliceKeyOf` 修正为 `task_id -> slug -> issue-N`、`readPlanDocsFromGitRef` 直读远端树、`refs/pf/claims/plan-*` 报 `BLOCKED_OPEN_PLAN_PR`、`afterOid` 精准分流竞态与 `WARN_GIT_CLAIM_REF_UNSUPPORTED`、Step 5 失败 CAS 精准回滚、`readAllLocalGitClaimLeasesFast` 保持 `flow next <= 300ms`、`planned_at = merge-base` 三档漂移（浅克隆降级 `WARN_PLAN_DRIFT_UNREACHABLE` 并复用 `doc-verify.mjs:89-93`）、修 `flow-merge-claim.mjs:468` 支持 `generic-git`/`contributor-fork`/`external:<PREFIX>`。
- [x] C5: 全部触达生产文件严格 `<= 800` 行且 `SCC = 0`，运行 `node scripts/equip.mjs .` 后，`preflight.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`cli-parity.mjs`、`subcommand-parity.mjs`、`exit-code-parity.mjs`、`bench.mjs`、`equip.mjs . --check`、`compose-agents.mjs . --check`、`review.mjs .`、`govern-audit.mjs audit .` 与 `verify-injections.mjs --jobs 4` 全绿。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/equip.mjs .`。
- **高风险路径**：`kit/`、`scripts/lib/`、`templates/`、`AGENTS.md`、`scripts/dev/preflight.mjs`。
- **故障注入预演**：独立审查对 `repo-adapter.mjs (new)`（子目录放宽、外部 PR 改 `authority.allowSingleSession: true`）、`protocol.mjs:111`（`.project-forge/adapter.json (new)` 误报）、`doc-approval.mjs:87`（篡改 `owner_account` 与缺凭证放行）、`evaluateIssueCloseGuard`（单 Issue Plan-Only 误出 `Fixes #N`）与 Step 5 CAS 回滚留僵尸锁执行故障注入，并跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- 已确认（Critic R2 闭环修订）：纳入 `scripts/dev/preflight-suite.mjs`（795L，单行扩展第 415 行 `MULTI_FORGE_CORE_RE` 精准放行 `kit/skills/lib/ci-manifest-parser.mjs` 通过 `checkPlatformLock`）；明确保留生产入口经 `handoff-package`/`plan-next`/`context-brief` 薄转发使 `inDegree >= 1`，通过 `scanDeadProdLibModules` 门禁。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：完成 C1–C5 全量交付：落盘 `kit/skills/lib/repo-adapter.mjs`（复用 `profile.mjs`）、`state-paths.mjs`、`command-spec.mjs`、`cli-envelope.mjs`、`ci-manifest-parser.mjs` 5 个零依赖核心原语；收窄 `scripts/lib/protocol.mjs` `LEGACY_PATH_SPECS` 并以单源 `normalizePfManifest` 收口 4 处 manifest 版本判断；迁移 `flow.mjs` 与 `review-pack.mjs` 至 `CommandSpec` + 闭集 `emitBlock()` 并同步适配 `cli-parity.mjs`/`subcommand-parity.mjs`/`exit-code-parity.mjs`；统一 `session-orient.mjs` 投影（保留三薄转发过 `scanDeadProdLibModules`）与路径驱动 `triage`；落地三生命周期分离（停写 `plan_mode:`、`owner_account` 哈希、仓外诚实 `authGrant`、`evaluateIssueCloseGuard` 首行短路）与跨时区异步认领闭环（`sliceKeyOf`、`readPlanDocsFromGitRef`、`refs/pf/claims/plan-*`、`afterOid`、Step 5 CAS 回滚、`readAllLocalGitClaimLeasesFast <= 300ms`、`planned_at` 三档漂移），根治 P1-2/P1-6/P1-7/P1-8/P1-11。
- **与草案的差异**：新建双向正反夹具按全仓功能域命名规范命名为 `scripts/dev/fixtures-adapter-aci-core.mjs`（避开过程编号文件名拦截），其余模块路径、数据结构与阻断码与草案一致；`AGENTS.md` 保持原篇幅不压缩。
- **关联同步文件**：已运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`（201 个脚本字节级一致），同步更新 `docs/feature-map.json`、`docs/TDD.md`、`docs/architecture-map.html` 以及 6 条受重构影响的故障注入定位（`671/671` 逐字注入棘轮零新增）。
