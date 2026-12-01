---
kind: spec
title: Wave B 单源企业适配层、ACI/CommandSpec 底座与三生命周期异步认领
status: draft
tier: L3
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
branch: feat/nextgen-wave-b-adapter-aci-core
owner: planner-nextgen-e14
plan_mode: autonomous
approved: false
implemented: false
plan_critique: pending
related_prd: ../prd/261201-nextgen-control-plane-prd.md
related_todo: ../todo/261201-nextgen-wave-b-adapter-aci-core-todo.md
task_id: nextgen-wave-b-adapter-aci-core
depends_on: [nextgen-wave-a-stability-fixes]
high_risk_paths: [kit/, scripts/lib/, templates/, AGENTS.md, scripts/dev/preflight.mjs]
scope_files: [kit/skills/lib/repo-adapter.mjs, kit/skills/lib/cli-envelope.mjs, kit/skills/lib/command-spec.mjs, kit/skills/lib/ci-manifest-parser.mjs, kit/skills/lib/state-paths.mjs, kit/skills/lib/profile.mjs, kit/skills/lib/overlay.mjs, kit/skills/lib/session-orient.mjs, kit/skills/lib/handoff-package.mjs, kit/skills/lib/plan-next.mjs, kit/skills/lib/context-brief.mjs, kit/skills/lib/workflow-policy.mjs, kit/skills/lib/exit-codes.mjs, kit/skills/lib/cli.mjs, kit/skills/lib/doc-facts.mjs, kit/skills/lib/doc-approval.mjs, kit/skills/lib/doc-slice-graph.mjs, kit/skills/lib/doc-verify.mjs, kit/skills/lib/doc-frontmatter.mjs, kit/skills/lib/plan-index.mjs, kit/skills/lib/pr-template-hydrate.mjs, kit/skills/lib/ledger.mjs, kit/skills/lib/session-topics.mjs, kit/skills/lib/signals.mjs, kit/skills/lib/entropy-signals.mjs, kit/skills/lib/escalation.mjs, kit/skills/lib/platform.mjs, kit/skills/lib/task-backend.mjs, kit/skills/lib/task-backend-local.mjs, kit/skills/lib/critique-rounds.mjs, kit/skills/lib/critique-store.mjs, kit/skills/lib/plan-sync.mjs, kit/skills/lib/gate-truth.mjs, kit/skills/lib/profile-sniffer-ci.mjs, kit/skills/lib/static-gates.mjs, kit/skills/dev-plan/scripts/triage-rules.mjs, kit/skills/dev-plan/scripts/doc-audit.mjs, kit/skills/dev-plan/scripts/doc-plan.mjs, kit/skills/dev-plan/scripts/doc-plan-ops.mjs, kit/skills/dev-flow/scripts/flow.mjs, kit/skills/dev-flow/scripts/flow-next.mjs, kit/skills/dev-flow/scripts/flow-inspect.mjs, kit/skills/dev-flow/scripts/flow-batch.mjs, kit/skills/dev-flow/scripts/flow-start-helpers.mjs, kit/skills/dev-flow/scripts/flow-lifecycle.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs, kit/skills/dev-flow/scripts/flow-merge.mjs, kit/skills/dev-flow/scripts/flow-merge-claim.mjs, kit/skills/dev-flow/scripts/flow-issues.mjs, kit/skills/dev-review/scripts/review-pack.mjs, kit/skills/dev-review/scripts/review-empirical.mjs, kit/skills/dev-review/scripts/review-locks.mjs, kit/skills/dev-govern/scripts/govern-docs.mjs, kit/skills/dev-govern/scripts/govern-state.mjs, kit/skills/dev-govern/scripts/govern-tests.mjs, kit/skills/templates/docs-prd.md, kit/skills/templates/docs-spec.md, kit/skills/templates/docs-todo.md, scripts/lib/protocol.mjs, scripts/lib/agents-sections.mjs, scripts/lib/equip-bootstrap.mjs, scripts/lib/survey-reentry.mjs, scripts/lib/claims.mjs, scripts/lib/survey-docs.mjs, scripts/lib/review-helpers.mjs, scripts/review.mjs, scripts/survey.mjs, scripts/compose-agents.mjs, scripts/handoff.mjs, scripts/dev/preflight.mjs, scripts/dev/exit-code-parity.mjs, scripts/dev/fixtures-plan-wave.mjs]
---

# Wave B 单源企业适配层、ACI/CommandSpec 底座与三生命周期异步认领 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（企业配置单源、Schema 归一化、单源 `CommandSpec`+`emitBlock()`、Swarm 锚点与三生命周期异步认领核心；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / Issue / PR | `feat/nextgen-wave-b-adapter-aci-core` / 未关联 / 未关联 |
| 负责人 / 内审状态 | planner-nextgen-e14 / `pending` |
| 规划态 | `autonomous`（前置依赖 `nextgen-wave-a-stability-fixes`，认领总控 PRD `C2`、`C3`） |
| 关联 PRD / Todo | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/todo/261201-nextgen-wave-b-adapter-aci-core-todo.md` |

- **变更一句话**：收窄 `scripts/lib/protocol.mjs:111` 排雷 `.project-forge`、落地单源 `resolveRepoAdapter()`（绝不强压 `AGENTS.md`）与 Schema 单口归一化、建成 `cli-envelope.mjs (new)` + `command-spec.mjs (new)` + 闭集 `emitBlock()` 底座（先迁 `flow.mjs` + `review-pack.mjs`）、收口交接器/YAML/状态域/指纹并新增 Swarm 锚点与独立 clone 水合，同时彻底落地三生命周期分离与多人跨时区异步认领闭环（根治 R4 `P1-2`/`P1-6`/`P1-7`/`P1-8`/`P1-11`）。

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
| `scripts/lib/protocol.mjs` | 修改 | 增补 ②：收窄 `LEGACY_PATH_SPECS`（L111）仅匹配旧版 `.project-forge` 下的 `manifest.json`，严防误杀 `.project-forge/adapter.json (new)` |
| `kit/skills/lib/repo-adapter.mjs (new)` | 新增 | 唯一 `resolveRepoAdapter()`：解析 `.project-forge/adapter.json (new)`（含 `authority` 与 `allowSingleSession: false`）、子目录单向收紧、入口双读旧 `AGENTS.md`、外部 PR `baseRefOid` 锁、`CODEOWNERS`、`external:<PREFIX>`、`scopes[]`、`locale` |
| `kit/skills/lib/ledger.mjs`、`scripts/handoff.mjs`、`scripts/lib/agents-sections.mjs`、`scripts/lib/equip-bootstrap.mjs`、`scripts/lib/survey-reentry.mjs` | 修改 | 增补 ③：`ledger.mjs` 补 `schemaVersion: 1`，将 4 处 `manifest.schemaVersion === 1\|2\|3` 收口进唯一入口归一化链 |
| `kit/skills/lib/command-spec.mjs (new)`、`kit/skills/lib/cli-envelope.mjs (new)`、`kit/skills/lib/exit-codes.mjs`、`flow.mjs`、`review-pack.mjs` | 新增 / 修改 | 增补 ④ + ACI：`CommandSpec` + 闭集 `emitBlock()` + 双胞胎输出/头尾格式/PowerShell 零回显/`--input-file`/排他原子写；先迁 `flow.mjs` + `review-pack.mjs`，全仓禁新增未入册 `BLOCKED_*` 与新暗参数 |
| `kit/skills/lib/session-orient.mjs`、`handoff-package.mjs`、`plan-next.mjs`、`context-brief.mjs`、`overlay.mjs`、`flow-next.mjs` | 修改 | 增补 ⑤ + 3->1 交接器：`<=5L` 无状态 `briefSnippet`、3 行 P2P `Handoff Card`、多切片只吐锚点不灌源码、独立 clone `git-reconstructed` 水合、`overlay.mjs` 切片注入，根治 `P1-6`/`P1-7` |
| `kit/skills/lib/doc-approval.mjs`、`doc-slice-graph.mjs`、`doc-verify.mjs`、`plan-index.mjs`、`pr-template-hydrate.mjs`、`flow-merge-claim.mjs`、`kit/skills/templates/docs-*.md` | 修改 | 增补 ⑥：三生命周期分离（`owner_account` 入 `computeOwnerHeaderHash`、停写 `plan_mode:`、`deliveryKind`、`evaluateIssueCloseGuard` 首行短路、`authGrant` + 删伪 `tty`）与跨时区异步认领（`sliceKeyOf` 修正、`readPlanDocsFromGitRef`、`BLOCKED_OPEN_PLAN_PR`、`afterOid`、Step 5 CAS 回滚、`readAllLocalGitClaimLeasesFast <= 300ms`、`planned_at` 3 档漂移、修 `flow-merge-claim.mjs:468`） |
| `kit/skills/lib/ci-manifest-parser.mjs (new)`、`kit/skills/lib/state-paths.mjs (new)`、`triage-rules.mjs`、`doc-audit.mjs`、`claims.mjs`、`doc-facts.mjs`、`govern-docs.mjs`、`session-topics.mjs` | 新增 / 修改 | 单源 YAML 解析、2 域状态、单一 `defectKey`、零摩擦 `claimEpoch`、`BASE DRIFT`、分支绑定 `session-topics` 与 1/8 `omittedItemIds`、路径驱动 `triage`（根治 `P1-8`）及根治 `P1-2`/`P1-11` |

## 一、背景与边界声明

- **要改什么**：完成单源企业适配层与 Schema 归一化、ACI 与 `CommandSpec`+`emitBlock()` 底座（先迁 2 高频入口）、Swarm 锚点与三套交接器归一、以及三生命周期分离与多人异步认领的底层原语与协议收口，同时根治 R4 `P1-2`/`P1-6`/`P1-7`/`P1-8`/`P1-11`。
- **不改什么**：不强行压缩 `AGENTS.md` 正文篇幅（`5A`）；不修改 Visual Studio 与入库 HTML（Wave C）；不改剩余 4 套 CLI 至 `CommandSpec` 与 75 个存量未入册码（Wave C）；不改 `equip.mjs` 默认分发模式（Wave D）。
- **本期不做**：不上线 `flow ship`、`--adopt-dirty`、`--use-current-workspace`、`pf-run.mjs guard`、`.githooks/pre-commit`、`flow start --delivery plan-only` 或删 `cli-parity.mjs`（分属 Wave C/D）。
- **复用既有模块**：`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/overlay.mjs`、`kit/skills/lib/path-intent.mjs`、`kit/skills/lib/doc-verify.mjs`、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/workflow-policy.mjs`。
- **架构基线关系**：严格遵守 `arch-rules` 与 `SCC = 0`；`scripts/lib/` 单向消费 `kit/skills/lib/repo-adapter.mjs (new)`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **增补 ② 立即排雷 `scripts/lib/protocol.mjs:111` + 单源企业适配层 `kit/skills/lib/repo-adapter.mjs (new)`**：
   - **排雷 `LEGACY_PATH_SPECS`**：将 `scripts/lib/protocol.mjs:111` 从 `{ path: '.project-forge', kind: 'dir', ... }` 收窄为仅匹配旧版清单文件（`kind: 'file'`，路径 `.project-forge` 下的旧 `manifest.json`），彻底杜绝 `survey`/`handoff`/`review` 误杀新 `.project-forge/adapter.json (new)`。
   - **声明式清单 Schema**：`resolveRepoAdapter(repoRoot, opts)` 解析 `.project-forge/adapter.json (new)` 与 `<subdir>/.project-forge/adapter.json`，支持 `docs`（`architecture`/`planning`/`releaseNotes`/`frontmatter`）、`tickets`（`github`/`gitlab`/`local`/`external:<PREFIX>`）、`governanceTier`（`observe|ratchet|strict`）、`authority`（`mode: 'agent-attested' | 'platform-oob'`、`allowSingleSession: false` 默认禁用且锁 `baseRefOid`）、`codeowners`、`surfaces`、`scopes[]`（静态目录命令仅支持 `{scopeDir}`/`{changedFiles}`、`nativeCheckers`、`maxFileLines`、`archRules`、`worktreeEnv`）、`locale`（`en|zh|auto`）、`overlays`/`hooks`。
   - **入口层旧 `AGENTS.md` 双读归一化（`5A` 不压正文）**：无配置文件或部分键缺省时仅在入口层兼容读取旧 `AGENTS.md` `Dev Profile` 与 `## 取舍` 并内存归一化，下游零 `if (legacy)` 分支；**绝不强行压缩 `AGENTS.md` 正文篇幅**。
   - **子目录单向收紧与 `baseRefOid` 基线锁**：`<subdir>/.project-forge/adapter.json > root scopes[] > root adapter.json > sniffed`，放宽根级红线或 `authority` 报 `BLOCKED_ADAPTER_PRIVILEGE_RELAXATION`（`EXIT.FACT`）；`.project-forge/**` 强制 `high-risk`，外部 PR 以 `baseRefOid` 读取 `adapter.json`（含 `authority.allowSingleSession`）与 `overlays/`。
   - **`external:<PREFIX>` + `overlay.mjs` + 根治 `P1-2`/`P1-11`**：`external:<PREFIX>` 禁调平台 Issues CRUD API，改为工单前缀校验 + `externalRef` 锚定 + `escalation` 摘要；`overlay.mjs` 接入 `session-orient.mjs` 路径切片注入；`scripts/lib/claims.mjs:43` 传 `{ ignoreAfterDecisionsHeading: true }` + `kit/skills/lib/doc-facts.mjs:72,147-168,513` 补中文标点分词边界（根治 `P1-2`）；统一权威 TDD 解析根治 `P1-11`。

2. **增补 ③ 全量 Schema 版本化与 4 处 manifest 单口归一化**：
   - `kit/skills/lib/ledger.mjs` 写入与读取补齐 `schemaVersion: 1`（旧无版本号账本在入口归一化为 v1）。
   - 将分散在 `scripts/handoff.mjs:496`、`scripts/lib/agents-sections.mjs:511`、`scripts/lib/equip-bootstrap.mjs:537`、`scripts/lib/survey-reentry.mjs:166` 的 4 处 `manifest.schemaVersion === 1 || 2 || 3` 判别收口为唯一入口归一化函数（落于 `kit/skills/lib/repo-adapter.mjs (new)` 或 `scripts/lib/equip-bootstrap.mjs` 导出并共用），下游零 `if (legacy)` 分支。

3. **增补 ④ 单源 `CommandSpec` + 闭集 `emitBlock()` + `cli-envelope.mjs (new)` ACI 防呆表面**：
   - 新增 `kit/skills/lib/command-spec.mjs (new)` 声明式定义子命令、参数类型、必填校验与自动派生 `--help`（淘汰手写 `printHelp` 与扁平参数复制）；在 `kit/skills/lib/exit-codes.mjs` 与 `kit/skills/lib/cli-envelope.mjs (new)` 落地闭集 `emitBlock(code, details)`（未在 `BLOCK_CODE_TIERS` 登记直接抛错）。
   - Wave B 先迁移最高频 2 套入口：`kit/skills/dev-flow/scripts/flow.mjs` 与 `kit/skills/dev-review/scripts/review-pack.mjs`，并在 `scripts/dev/preflight.mjs` 与 `scripts/dev/exit-code-parity.mjs` 立门禁硬禁全仓新增未入册 `BLOCKED_*` 与新暗参数。
   - `cli-envelope.mjs (new)` 实现：双胞胎同源输出（文本 + `--json`）、头置 `<key>_count`/`<key>_ids`、尾置按 OS/Shell 转义唯一 `Next:`（等待/终态/`unverifiable` 禁发）、PowerShell 5.1 脱引号零回显诊断、载荷命令一等 `--input-file <utf8-path>` / `--input -`（stdin JSON）、拒收含结构化 `nextSteps` 且禁列 5 示例名、终态 `O_CREAT|O_EXCL` + `fsync` 排他原子写。

4. **增补 ⑤ 交接器归一 `session-orient.mjs` + Swarm 锚点 + 独立 Clone 水合（根治 `P1-6`/`P1-7`）**：
   - 三套交接器（`handoff-package.mjs`、`plan-next.mjs`、`context-brief.mjs`）收口至唯一 `session-orient.mjs`（规则以 `# 注释` 贴预填命令旁，剔除不可用句柄）；单源 `workflow-policy.mjs:resolveFaultInjectionRequirement` 根治 `P1-6`；审查者归档路径锚定 `worktreePath` 且 `review-pack pack` 置前根治 `P1-7`。
   - 新增 `<= 5` 行无状态 Git 锚点 `briefSnippet`（支持 `orient --task <id> --role <r> --base <sha> [--spec ...] --json`）与 3 行 P2P `Handoff Card`；多切片就绪时 `flow next` 只吐锚点绝不向主会话灌入业务源码。
   - 新增 `git-reconstructed` 零本地账本只读水合模式：当代理处于无主仓本地状态目录的独立 clone 时，`orient` 直接从 Git 托管真源（`.project-forge/adapter.json (new)` + `docs/specs/` 与 `docs/todo/` + `baseSha` + `refs/pf/claims/`）重建只读上下文。

5. **增补 ⑥ 三生命周期彻底分离与跨时区多人异步认领闭环**：
   - **文档客观成熟态（Git Frontmatter）**：仅存客观成熟字段——`planned_at = merge-base`、`owner`、`owner_account`（严禁 CLI 参数传入，仅从 Git/平台身份派生并纳入 `kit/skills/lib/doc-approval.mjs:87` `computeOwnerHeaderHash` 防同机伪造跨机豁免）；新模板 `kit/skills/templates/docs-{prd,spec,todo}.md` 停写无运行效力的 `plan_mode:`；**绝不把 `plan-only` 或执行授权写入 Frontmatter**。
   - **单次 PR 交付意图（任务账本 `deliveryKind: 'impl' | 'plan-only'`）**：在 `kit/skills/lib/pr-template-hydrate.mjs:393,417` 用单源 `evaluateIssueCloseGuard` 替代 `keepOpenMasterIssue` 并首行短路——凡 `deliveryKind === 'plan-only'` 或 `planBootstrap === true`（无论单 Issue 还是 1:N 多切片）一律输出 `Part of #N`，硬禁 `Fixes #N`/`Closes #N`；`flow-lifecycle-finalize.mjs` 锁死不归档 `plan-only` 未实施文档；PR 合并后账本终结，`deliveryKind` 自动消亡。
   - **人工执行授权（仓外 `state/` `authGrant` + `adapter.json: authority`）**：彻底删除 AI PTY 下恒真的伪安全 `tty` 通道，诚实区分 `agent-attested`（强记 `userQuote`）与高安仓 `platform-oob`（维护者平台外带强验）；`doc-plan approve` 在交互态缺人工凭证时直接 `emitBlock('BLOCKED_HUMAN_APPROVAL_REQUIRED')`（`EXIT.HUMAN = 4`，且严禁输出绕过 `Next:`）；`authority.allowSingleSession` 默认 `false` 锁 `baseRefOid`。
   - **多人异步认领内核**：
     - 修正 `kit/skills/lib/doc-slice-graph.mjs:107-114` `sliceKeyOf()` 优先级为 `task_id -> slug -> issue-N`（消除多切片共用 Master Issue 时碰撞为同一 `issue-N`）。
     - `kit/skills/lib/plan-index.mjs` 新增 `readPlanDocsFromGitRef(repoRoot, gitRef)` 直读远端基线 Git Tree（消灭本地滞后 `main` 磁盘缺文件）。
     - 跨平台 Open 规划 PR 探测：扫描 `refs/pf/claims/plan-*` 与平台 Open PR 拦截未合入规划 PR（`BLOCKED_OPEN_PLAN_PR`）。
     - 远端 CAS 精确分流与防僵尸锁补偿：push 失败后经 `git ls-remote` 比对 `afterOid`，`afterOid !== expectedOid` 判真竞态 `BLOCKED_ISSUE_ALREADY_CLAIMED`，`afterOid === expectedOid` 判服务端拒收降级 `WARN_GIT_CLAIM_REF_UNSUPPORTED`；Step 5 建 worktree 失败触发精确 CAS 回滚（新建租约删 `:<ref>`，`--takeover` 恢复原 `expectedOid`）。
     - 性能与全平台覆盖：新增零 spawn `readAllLocalGitClaimLeasesFast` 维持 `flow next <= 300ms`；实现 `planned_at = merge-base` 三档漂移（浅克隆降级 `WARN_PLAN_DRIFT_UNREACHABLE`，符号校验复用 `kit/skills/lib/doc-verify.mjs:89-93` `checkNameExists`）；修复 `kit/skills/dev-flow/scripts/flow-merge-claim.mjs:468` 硬编码 `role: 'local-ledger-only'`，按真实身份支持 `generic-git`、`contributor-fork` 与 `external:<PREFIX>`（0 Issue API）。
   - **同步两处有意识夹具修订**：更新 `scripts/dev/fixtures-plan-wave.mjs:30,46,290-297`（新模板停写 `plan_mode:`）与 `:127-144`（对齐 `deliveryKind` 退场语义）。

6. **路径驱动 `triage`、单源 YAML、2 域状态、单一 `defectKey`、零摩擦 `claimEpoch` 与分支绑定 `session-topics`**：
   - `triage-rules.mjs` 与 `doc-audit.mjs:156-186` 显式路径/契约/`adapter.json` 优先且 `classifyDoorType` 消费 `stripNegatedClauses`（根治 `P1-8`）。
   - `kit/skills/lib/ci-manifest-parser.mjs (new)` 合并 3 份 YAML 解析器（支持 reusable workflow / GitLab `include`/`extends`）。
   - `kit/skills/lib/state-paths.mjs (new)` 收口为仓外 `state/` + `telemetry/` 两域；`signals.mjs` 导出单一 `defectKey`；零摩擦 `claimEpoch` 替代 `flow-batch.mjs:547,564` `handoffToken`（`orient` 永不拦旧 epoch、单人自动读租约、并发/接管写强校）；仅 `behind > 0` 注入 `BASE DRIFT`；`session-topics.mjs` 绑定分支 + 1/8 `omittedItemIds` 无损指针。

### 贴顶生产文件（`>= 750L`）防爆 800 行预算表

| 触达的贴顶文件 | 当前行数 | 防爆策略 | 目标行数 |
| --- | --- | --- | --- |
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
| `scripts/handoff.mjs` / `scripts/survey.mjs` | 775L / 772L | 删局部 manifest/配置解析，委派单源归一化与 `repo-adapter.mjs (new)` | `< 765L` / `< 770L` |
| `kit/skills/dev-flow/scripts/flow-merge.mjs` / `kit/skills/lib/workflow-policy.mjs` | 771L / 760L | 输出委派 `cli-envelope.mjs (new)`，配置归 `repo-adapter.mjs (new)` | `< 765L` / `< 760L` |

### 数据与状态变更

- 新增目标仓可选配置 `.project-forge/adapter.json (new)`（含 `authority` 段）；无文件时入口层双读旧 `AGENTS.md`。
- 仓外目录收敛至 `<gitCommonDir>/project-forge/{state,telemetry}/`（兼容读旧目录）；`state/` 持久化 `authGrant`；任务账本新增 `schemaVersion: 1`、`deliveryKind`、`claimEpoch`、`externalRef`、`plannedAt`。
- 新规划模板停写 `plan_mode:`，Frontmatter 新增防篡改 `owner_account` 与 `planned_at = merge-base`。

### 异常、回退与安全边界

- 外部 PR 修改 `.project-forge/**`（含 `authority.allowSingleSession`）或 `.agents/forge-overlays/*` 必须锁定 `baseRefOid` 基线版本。
- `owner_account` 严禁通过任何 CLI 标志覆写，纳入 `computeOwnerHeaderHash` 防同机伪造。
- 删净伪安全 `tty` 通道；`doc-plan approve` 缺人工凭证报 `BLOCKED_HUMAN_APPROVAL_REQUIRED`（exit 4）且严禁在 stderr/stdout 输出绕过 `Next:`。
- PowerShell 脱引号诊断路径绝不回显原始参数文本防泄密；Step 5 建 worktree 失败必精准 CAS 回滚防僵尸锁。

### 实现顺序

1. 在 `scripts/dev/fixtures-wave-b-adapter-aci.mjs (new)` 编写覆盖增补 ②–⑥ 与全部 Wave B 能力的正反 Red 用例，并同步更新 `scripts/dev/fixtures-plan-wave.mjs:30,46,127-144,290-297`。
2. 收窄 `scripts/lib/protocol.mjs:111` `LEGACY_PATH_SPECS`，落盘 `state-paths.mjs (new)`、`ci-manifest-parser.mjs (new)`、`repo-adapter.mjs (new)`、`command-spec.mjs (new)`、`cli-envelope.mjs (new)`，补 `ledger.mjs` `schemaVersion: 1` 与 4 处 manifest 归一化。
3. 迁移 `flow.mjs` + `review-pack.mjs` 至 `CommandSpec` + `emitBlock()`，并在 `preflight.mjs`/`exit-code-parity.mjs` 立禁新增未入册 `BLOCKED_*` 与暗参数门禁；接入适配层根治 `P1-2`/`P1-11`。
4. 收口 3->1 `session-orient.mjs`（含 `briefSnippet`、`Handoff Card`、`git-reconstructed`、`overlay.mjs`、`P1-6`/`P1-7`）、升级路径优先 `triage`（`P1-8`）、落地三生命周期分离与多人异步认领内核（`owner_account` 哈希、`evaluateIssueCloseGuard`、删 `tty`、`sliceKeyOf`、`readPlanDocsFromGitRef`、`afterOid`、Step 5 回滚、`readAllLocalGitClaimLeasesFast`、`planned_at` 3 档漂移、`flow-merge-claim.mjs:468`）。
5. 落地单一 `defectKey`、零摩擦 `claimEpoch`、`BASE DRIFT` 与分支绑定 `session-topics.mjs`，运行 `node scripts/equip.mjs .` 并全跑仓库门禁与故障注入。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 三生命周期分离（已选） | Frontmatter 仅存成熟态、`deliveryKind` 落账本、`authGrant` 落仓外 `state/` + `adapter.json: authority` | 避免把 `plan-only` 写进主干文档导致后续同事认领自锁，且消除伪安全 `tty` 与单 Issue 误关单 | 永不把单次 PR 交付意图或执行授权混写进 Git 文档 Frontmatter |
| 入口层双读归一化 + 不压 `AGENTS.md`（已选 · `5A`） | 旧 `AGENTS.md` 兼容封死在入口层，下游零 `if (legacy)` 分支，保留 `AGENTS.md` 正常可读篇幅 | 既消除 Markdown 正则脆性，又避免存量仓阵痛与信息丢失 | 2 个大版本后再评估是否移除入口层旧 `Dev Profile` 兼容 |
| 一次性迁移 6 套 CLI 至 `CommandSpec` | 在 Wave B 一口气改完 6 套入口与 75 存量码 | 单 PR 变更面过大难以精准归因；分两步（Wave B 建底座迁 2 高频入口+禁新增，Wave C 迁其余 4 套+清 75 存量）零返工且可控 | 无 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `scripts/lib/protocol.mjs` | 修改 | 收窄 L111 `LEGACY_PATH_SPECS` 仅匹配旧版清单文件，不误杀 `.project-forge` 目录 | `survey`、`handoff`、`review` |
| `kit/skills/lib/repo-adapter.mjs (new)`、`state-paths.mjs (new)`、`ci-manifest-parser.mjs (new)` | 新增 | 单源企业适配层（含 `authority`）、2 域状态、单源 YAML 解析器 | 全仓配置、状态与 CI 探测 |
| `kit/skills/lib/command-spec.mjs (new)`、`cli-envelope.mjs (new)`、`exit-codes.mjs`、`flow.mjs`、`review-pack.mjs`、`scripts/dev/preflight.mjs`、`exit-code-parity.mjs` | 新增 / 修改 | 单源 `CommandSpec` + 闭集 `emitBlock()` + ACI 信封，先迁 2 高频入口并硬禁新增未登记码与暗参数 | `flow`、`review-pack` 与全仓门禁 |
| `kit/skills/lib/ledger.mjs`、`scripts/handoff.mjs`、`agents-sections.mjs`、`equip-bootstrap.mjs`、`survey-reentry.mjs` | 修改 | `ledger` 补 `schemaVersion: 1`，4 处 manifest 版本判别收口唯一入口归一化 | 账本与套件升级/交棒 |
| `kit/skills/lib/session-orient.mjs`、`handoff-package.mjs`、`plan-next.mjs`、`context-brief.mjs`、`overlay.mjs`、`workflow-policy.mjs`、`flow-next.mjs` | 修改 | 3->1 交接器、`briefSnippet`/3 行 `Handoff Card`/独立 clone `git-reconstructed`、`overlay.mjs` 接线、根治 `P1-6`/`P1-7` | 主/子代理定向与原生 Swarm 协同 |
| `kit/skills/lib/doc-approval.mjs`、`doc-slice-graph.mjs`、`doc-verify.mjs`、`plan-index.mjs`、`pr-template-hydrate.mjs`、`flow-merge-claim.mjs`、`flow-inspect.mjs`、`flow-lifecycle-finalize.mjs`、`kit/skills/templates/docs-*.md`、`scripts/dev/fixtures-plan-wave.mjs` | 修改 | 三生命周期分离、跨时区多人异步认领原语（`owner_account` 哈希、`evaluateIssueCloseGuard`、删 `tty`、`sliceKeyOf`、`readPlanDocsFromGitRef`、`afterOid`、Step 5 回滚、`readAllLocalGitClaimLeasesFast`、`planned_at` 3 档漂移、修 `flow-merge-claim.mjs:468`） | 规划审批、PR 生成与跨人异步认领 |
| `kit/skills/dev-plan/scripts/triage-rules.mjs`、`doc-audit.mjs`、`scripts/lib/claims.mjs`、`kit/skills/lib/doc-facts.mjs`、`govern-docs.mjs`、`signals.mjs`、`entropy-signals.mjs`、`escalation.mjs`、`session-topics.mjs`、`flow-batch.mjs` | 修改 | 路径驱动 `triage`（`P1-8`）、根治 `P1-2`/`P1-11`、单一 `defectKey`、`claimEpoch`、`BASE DRIFT`、分支绑定 `session-topics` + 1/8 指针 | 分流、体检、并发与话题管理 |
| `scripts/dev/fixtures-wave-b-adapter-aci.mjs (new)`、`scripts/dev/fixtures.mjs` | 新增 / 修改 | Wave B 全部正反双向回归夹具 | `node scripts/dev/fixtures.mjs` |

- **对外可见的变化**：支持 `.project-forge/adapter.json (new)`（含 `authority`）与 `external:<PREFIX>`；`orient` 新增 `--base`/`--spec` 无状态 `briefSnippet`、`Handoff Card` 与 `git-reconstructed`；载荷 CLI 新增 `--input-file`/`--input -`；新规划模板停写 `plan_mode:`；删除伪 `tty` 通道，交互态缺凭证报 `BLOCKED_HUMAN_APPROVAL_REQUIRED`（exit 4）；单/多切片 Plan-Only PR 统一 `Part of #N`；新增阻断/告警码 `BLOCKED_ADAPTER_PRIVILEGE_RELAXATION`、`BLOCKED_HUMAN_APPROVAL_REQUIRED`、`BLOCKED_OPEN_PLAN_PR`、`WARN_GIT_CLAIM_REF_UNSUPPORTED`、`WARN_PLAN_DRIFT_UNREACHABLE`。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；同步 `fixtures-plan-wave.mjs` 与 `exit-code-parity.mjs`。

## 五、冻结的验收标准

<!-- criteria:start -->
- [ ] C1: 排雷 `protocol.mjs:111`、单源企业适配层与 Schema 归一化达标（对应总控 PRD `C2`）：`scripts/lib/protocol.mjs:111` 仅匹配旧版清单文件绝不误杀 `.project-forge/adapter.json (new)`；`resolveRepoAdapter()` 支持全量字段（含 `authority.allowSingleSession: false` 锁 `baseRefOid`、`external:<PREFIX>` 零 API、`CODEOWNERS`、`scopes[]`、`observe|ratchet|strict`、`locale`）、入口双读旧 `AGENTS.md`（下游零 `if (legacy)` 且不压缩正文）、子目录单向收紧（越权报 `BLOCKED_ADAPTER_PRIVILEGE_RELAXATION`）、`overlay.mjs` 接入 `session-orient.mjs`、根治 `P1-2`/`P1-11`；`ledger.mjs` 补 `schemaVersion: 1` 且 4 处 `manifest.schemaVersion` 归一至唯一入口。
- [ ] C2: ACI 表面与 `CommandSpec` + 闭集 `emitBlock()` 底座落地（对应总控 PRD `C3`）：`cli-envelope.mjs (new)` 统一双胞胎输出、头置计数/ID、尾置 OS 转义唯一 `Next:`（等待/终态/`unverifiable` 禁发）、PowerShell 脱引号零回显诊断、`--input-file`/`--input -`、拒收无 5 示例名与排他原子写；`command-spec.mjs (new)` + `emitBlock()` 完成 `flow.mjs` 与 `review-pack.mjs` 迁移，全仓门禁硬禁新增未入册 `BLOCKED_*` 与新暗参数。
- [ ] C3: 交接器归一、Swarm 锚点、路径分流与 YAML/状态/围栏归一化落地（对应总控 PRD `C3`）：3->1 `session-orient.mjs` 输出 `<=5L` 无状态 `briefSnippet`、3 行 P2P `Handoff Card`、多切片 `flow next` 只吐锚点不灌源码、独立 clone 支持 `git-reconstructed` 水合，根治 `P1-6`/`P1-7`；路径驱动 `triage` 根治 `P1-8`；单源 `ci-manifest-parser.mjs (new)` 支持 reusable workflow 与 GitLab `include`/`extends`；`state-paths.mjs (new)` 2 域状态、单一 `defectKey`、零摩擦 `claimEpoch`（`orient` 永不拦旧 epoch）、`behind > 0` `BASE DRIFT` 与分支绑定 `session-topics.mjs` 1/8 `omittedItemIds`。
- [ ] C4: 三生命周期分离与多人跨时区异步认领闭环落地（对应总控 PRD `C3`）：Frontmatter 永不写 `plan-only` 或授权、`owner_account` 禁 CLI 传入并入 `doc-approval.mjs:87` `computeOwnerHeaderHash`、新模板停写 `plan_mode:`；账本 `deliveryKind` 与 `evaluateIssueCloseGuard` 首行短路确保单/多切片 Plan-Only 一律 `Part of #N` 绝不误关单；删伪 `tty`，`doc-plan approve` 缺凭证报 `BLOCKED_HUMAN_APPROVAL_REQUIRED`（exit 4 且禁发绕过 `Next:`）；`doc-slice-graph.mjs:107-114` `sliceKeyOf` 修正为 `task_id -> slug -> issue-N`、`readPlanDocsFromGitRef` 直读远端树、`refs/pf/claims/plan-*` 报 `BLOCKED_OPEN_PLAN_PR`、`afterOid` 精准分流竞态与 `WARN_GIT_CLAIM_REF_UNSUPPORTED`、Step 5 失败 CAS 精准回滚、`readAllLocalGitClaimLeasesFast` 保持 `flow next <= 300ms`、`planned_at = merge-base` 三档漂移（浅克隆降级 `WARN_PLAN_DRIFT_UNREACHABLE` 并复用 `doc-verify.mjs:89-93`）、修 `flow-merge-claim.mjs:468` 支持 `generic-git`/`contributor-fork`/`external:<PREFIX>`，同步更新 `fixtures-plan-wave.mjs` 两处夹具。
- [ ] C5: 全部触达生产文件严格 `<= 800` 行且 `SCC = 0`，运行 `node scripts/equip.mjs .` 后，`preflight.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`cli-parity.mjs`、`subcommand-parity.mjs`、`exit-code-parity.mjs`、`bench.mjs`、`equip.mjs . --check`、`compose-agents.mjs . --check`、`review.mjs .`、`govern-audit.mjs audit .` 与 `verify-injections.mjs --jobs 4` 全绿。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/equip.mjs .`。
- **高风险路径**：`kit/`、`scripts/lib/`、`templates/`、`AGENTS.md`、`scripts/dev/preflight.mjs`。
- **故障注入预演**：独立审查对 `repo-adapter.mjs (new)`（子目录放宽绕过、外部 PR 改 `authority.allowSingleSession: true` 绕过）、`protocol.mjs:111`（`.project-forge/adapter.json (new)` 误报旧残留）、`doc-approval.mjs:87`（篡改 `owner_account` 绕过与缺凭证未阻断）、`evaluateIssueCloseGuard`（单 Issue Plan-Only 误出 `Fixes #N`）与 Step 5 CAS 回滚失败留僵尸锁执行故障注入，并跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- 已确认（用户拍板 `5A` 与红队定稿）：机读配置迁入 `.project-forge/adapter.json (new)` 且绝不强压 `AGENTS.md` 正文；三生命周期彻底分离，绝不把 `plan-only` 或执行授权写入 Git Frontmatter；同步修订 `fixtures-plan-wave.mjs:30,46,290-297` 与 `:127-144`。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：待实现阶段补齐
- **与草案的差异**：待实现阶段补齐
- **关联同步文件**：待实现阶段补齐
