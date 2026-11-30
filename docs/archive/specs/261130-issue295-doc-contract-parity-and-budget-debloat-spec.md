---
kind: spec
title: 文档模板契约漂移清零、退出码单源与入口预算瘦身
status: implemented
tier: L3
created: 2026-11-30
updated: 2026-11-30
issue: 295
pr: null
branch: feat/doc-contract-parity-and-budget-debloat
owner: plan-slice-e12b
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=crit-slice-e12b-r2, round=1, sha=28e03f214c2d, summary=Round 2 re-review (ledger round 1, R1 findings not ledger-recorded): B1-B4 closed, verify-facts 98/100 grounded (only 2 planned new symbols), audit 0 error/0 warning, C1-C5 verbatim match, zero source changes.)"
related_prd: null
related_todo: ../todo/261130-issue295-doc-contract-parity-and-budget-debloat-todo.md
high_risk_paths: [templates/, kit/, SKILL.md, AGENTS.md]
---

# 文档模板契约漂移清零、退出码单源与入口预算瘦身 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块文档/模板/退出码/入口契约治理，涉及高风险路径；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / Issue / PR | `feat/doc-contract-parity-and-budget-debloat` / #295 / 未关联 |
| 负责人 / 内审状态 | plan-slice-e12b / `passed` |
| 规划态 | `autonomous`（已基于 `main @ 85e88da0` 全量逐行验真并吸收用户拍板的三权分立原则） |
| 关联 PRD / Todo | 无 / `docs/archive/todo/261130-issue295-doc-contract-parity-and-budget-debloat-todo.md` |

- **变更一句话**：清零全仓文档/模板/双语 README/参考手册与源码间的事实反转和三权分立口径冲突，补全 `exit-codes.mjs` 与 6 份 `dev-*/SKILL.md` 契约，通过跨文档单一真相源去重将 `SKILL.md` 压回 `<= 13.5KB`、全部 `dev-*/SKILL.md` 压回 `< 12.5KB`，刷新 `docs/feature-map.json`、`docs/architecture-map.html` 与 `docs/TDD.md`，并把子命令覆盖与零内部编号泄漏下沉为静态门禁与双向夹具。

## 系统变更全景

```mermaid
flowchart LR
  Src["源码真相源"] --> Doc["模板与参考对齐"]
  Src --> Skill["入口与技能瘦身"]
  Src --> Map["地图与TDD刷新"]
  Doc --> Gate["门禁与双向夹具"]
  Skill --> Gate
  Map --> Gate
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `templates/releasing.md`、`templates/contributing.md`、`templates/pull-request-template.md`、`.github/pull_request_template.md`、`templates/agents-project.md` | 修改 | 修正发版排障与产物入库事实反转、统一三权分立合入与 `smoke-verify: none` 故障注入豁免口径、清除内部编号 `A3` |
| `references/collaboration.md`、`references/handoff.md`、`references/survey.md`、`references/remote-github.md` | 修改 | 对齐全量对等审查评论、v3 三方合并与 `pendingConflicts` 硬阻断、真 4 步交棒清单、`15` 项产物与 `2–5` 分片、去重 5 选 1 菜单与清除 `A4` |
| `README.md`、`README.en.md`、`CONTRIBUTING.md`、`RELEASING.md`、`AGENTS.md` | 修改 | 消除合并权限句内/跨文档矛盾、补齐双语 3 处细节差异与 TOC、收敛 `CONTRIBUTING.md` 门禁清单至 `merge-gate.mjs`、清理 `AGENTS.md` `A3` 与旧建单口径 |
| `kit/skills/lib/exit-codes.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs` | 修改 | 补录缺失阻断码对齐 `exit-code-parity.mjs`；修正 `review-pack --help` `2=usage` 并在 `printHelp()` 补列 `--escalate` |
| `SKILL.md`、`kit/skills/dev-{explore,plan,flow,review,verify-tools,govern}/SKILL.md` | 修改 | 按 `subcommand-meta.mjs` + `parseStandardCli` 补齐遗漏子命令/参数，消除跨文档重复复述并压降字节预算（同步 `.agents/skills/`） |
| `docs/feature-map.json`、`docs/architecture-map.html`、`docs/TDD.md` | 修改 | 补录 2 个产品库模块与 24 个 E1–E11 缺失 `testRefs`、删除硬编码 `136`、重渲染架构图、拆解 `docs/TDD.md` 超长单行并补齐仓外目录 |
| `scripts/dev/subcommand-parity.mjs`、`scripts/dev/preflight-suite-checks.mjs`、`scripts/dev/cli-parity.mjs`、`scripts/dev/fixtures-repo-alignment.mjs`、`scripts/dev/injections-data-repo-alignment.mjs`、`scripts/dev/fixtures-r6d-contracts.mjs`、`scripts/dev/fixtures-doc-contract-parity.mjs` (new) | 修改 / 新增 | 将子命令 SKILL 覆盖与零 `A3`/`A4` 泄漏下沉进静态门禁，清零 `--escalate` 暗参数基线，同步既有对齐夹具，新增正反双向回归夹具 |

## 一、背景与边界声明

- **要改什么**：
  1. **C1 事实反转与三权分立口径统一**：修正 `templates/releasing.md:71,80` 两条事实反转；对齐 `references/collaboration.md:44,64,94,104-105`、`references/handoff.md:36-37,43-49`、`references/survey.md:37,38,45`；全仓统一用户拍板的三权分立零例外口径——**主调度只调度不改源码不代提不代合、实施者隔离改码验真提审且禁自审自合、独立审查者在 PASS 且 CI 绿灯后本人直合 `flow.mjs merge --agent <reviewerId>`**（同步 `SKILL.md`、`AGENTS.md`、`templates/agents-project.md`、`references/collaboration.md`、`README.md`、`README.en.md`、`CONTRIBUTING.md`、`templates/contributing.md`、`RELEASING.md`、`templates/pull-request-template.md`、`.github/pull_request_template.md`、`kit/skills/dev-flow/SKILL.md`、`kit/skills/dev-review/SKILL.md` 与 `docs/TDD.md`）；拉齐双语 README 细节差异（L108/L145/L192）并同步 TOC；修正 `CONTRIBUTING.md:53,99-124` 的「核心五条」与重复 `verify-injections` 并指向 `merge-gate.mjs`。
  2. **C2 退出码单源、`review-pack --help` 与内部编号清零**：在 `kit/skills/lib/exit-codes.mjs` 的 `FACT_CODES` 补录 `SELF_REVIEW_REJECTED`（`review-ledger.mjs:151-158` 实返 `EXIT.FACT`）与 `BLOCKED_VISUAL_EVIDENCE_PLACEHOLDER`（`empirical-artifacts.mjs:275`）；并发切片 E12A 的 `flow-merge.mjs` 三权分立硬门禁已确认完全复用既有已登记码（`BLOCKED_MISSING_ACTOR` / `BLOCKED_SELF_MERGE` / `BLOCKED_ROLE_CANNOT_MERGE` / `BLOCKED_REQUIRES_INDEPENDENT_REVIEW`），无需新增冗余合并码；修正 `kit/skills/dev-review/scripts/review-pack.mjs:89` 的 `2=usage/self-review` 为 `2=usage`，并在 `printHelp()` 补列 `--escalate`（同步移出 `scripts/dev/cli-parity.mjs:76` 暗参数基线）；清零对外文档/模板中泄漏的 `A3`/`A4` 并同步 `AGENTS.md:135` 定制段旧口径「异常自动脱敏建单」。
  3. **C3 技能命令补全与预算瘦身**：以 `kit/skills/lib/subcommand-meta.mjs` + 各 CLI `parseStandardCli` 为单源补齐 6 份 `kit/skills/dev-*/SKILL.md` 遗漏子命令与参数；消除多文档重复复述，`SKILL.md` 从 `15,068 B` 压回 `<= 13,824 B`（`13.5KB`），全部 `kit/skills/dev-*/SKILL.md` 压回 `< 12,800 B`（`12.5KB`），同时 100% 保留既有 `preflight`/`fixtures`/`verify-injections` 全部锚点。
  4. **C4 机读功能地图、架构图与 TDD 刷新**：`docs/feature-map.json` 补录 `kit/skills/lib/architecture-map-verify.mjs`、`kit/skills/lib/static-analyzer-git.mjs` 及 24 个 E1–E11 缺失 `testRefs`（另纳新夹具），删除 L1312 硬编码数字 `136`，执行 `verify-tools.mjs render .` 刷新 `docs/architecture-map.html`；梳理 `docs/TDD.md` 超长单行文字墙（拆分 L94/L247/L352 等 `> 2,500 B` 超长行、删 L121 70+ 手抄夹具表改指 `docs/feature-map.json` 并保留 `fixtures-conv-s3.mjs` 既有锚点、补记 `<gitCommonDir>/project-forge-{cache,conflicts,backups}/`）。
  5. **C5 防回归门禁与双向夹具**：扩展 `scripts/dev/subcommand-parity.mjs` 增加 `SKILL.md` 子命令覆盖校验；扩展 `scripts/dev/preflight-suite-checks.mjs` 的 `evergreenFreshnessErrors` 拦截 `A3`/`A4` 泄漏；新增 `scripts/dev/fixtures-doc-contract-parity.mjs` 固化正反双向断言并跑通全量门禁。
- **不改什么（严格文件互斥边界）**：
  - 严禁修改 `scripts/review.mjs`（`references/handoff.md:43` 保持二级标题 `## 四、交棒前四步清单` 与 `scripts/review.mjs:74` 精确兼容，不触发指路断裂）；
  - 严禁修改并发切片 `ux-collab-lifecycle-and-deentropy` 独占的任何运行态脚本与夹具，包括但不限于 `kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-review/scripts/review-ledger.mjs`、`kit/skills/lib/workflow-policy.mjs`、`kit/skills/lib/review-comment-render.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle*.mjs` 与 `scripts/dev/fixtures-r6a-state.mjs`；
  - 不修改 `scripts/lib/protocol.mjs` 中的硬预算常量，不放宽任何现有门禁阈值。
- **本期不做**：
  - 不顺手改造 `kit/skills/lib/workflow-policy.mjs:164` 源码 JSDoc（留给并发运行态切片或后续维护，避免跨切片文件碰撞）；
  - 不调整 `scripts/dev/preflight-contracts.mjs` 既有 `GATE_COMMANDS` 列表（`CONTRIBUTING.md` 与 `AGENTS.md` 保留 7 条必检命令，同时新增单源推荐入口 `node scripts/dev/merge-gate.mjs`）；
  - 不对 `docs/archive/`、`docs/release-notes/` 禁改区做任何改动。
- **复用既有模块**：
  - `kit/skills/lib/subcommand-meta.mjs`（`SUBCOMMAND_META` / `subcommandNamesFor`）；
  - `kit/skills/lib/exit-codes.mjs`（`EXIT` / `BLOCK_CODE_TIERS` / `blockedExitOf`）；
  - `scripts/dev/subcommand-parity.mjs`（`evaluateSubcommandParity`）、`scripts/dev/exit-code-parity.mjs`（`evaluateExitCodeParity`）、`scripts/dev/cli-parity.mjs`（`DARK_BASELINE` / `evaluateParity`）、`scripts/dev/preflight-suite-checks.mjs`（`evergreenFreshnessErrors`）；
  - `scripts/equip.mjs`、`scripts/compose-agents.mjs`、`scripts/sync-toc.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools.mjs`。
- **架构基线关系**：严格遵循 `docs/TDD.md` 的产品层/自用层边界、`arch-rules`、零第三方依赖、单一真相源与双向证伪夹具铁律；不与 `docs/TDD.md` 既有架构冲突。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **退出码登记表（`kit/skills/lib/exit-codes.mjs`）**：
   - 在 `FACT_CODES`（`EXIT.FACT = 3`）中按字母序新增：
     - `'BLOCKED_VISUAL_EVIDENCE_PLACEHOLDER'`（对齐 `kit/skills/lib/empirical-artifacts.mjs:275`）；
     - `'SELF_REVIEW_REJECTED'`（对齐 `kit/skills/dev-review/scripts/review-ledger.mjs:151-158` 实际返回的 `EXIT.FACT`）。
   - 已与并发切片 E12A 确认：`flow-merge.mjs` 三权分立硬门禁完全复用既有已登记码（`BLOCKED_MISSING_ACTOR` / `BLOCKED_SELF_MERGE` / `BLOCKED_ROLE_CANNOT_MERGE` / `BLOCKED_REQUIRES_INDEPENDENT_REVIEW`），不在 `exit-codes.mjs` 堆叠未消费的冗余新码。
   - `review-pack.mjs:89` 帮助行从 `2=usage/self-review` 修正为 `2=usage`，并在 `printHelp()` Options/Record 区域补列 `--escalate`（显式将本地/探索失败升级建单）；同步从 `scripts/dev/cli-parity.mjs:76` 的 `DARK_BASELINE['审查入口']` 移除 `'escalate'`。

2. **三权分立零例外文档契约（跨 13 份文档单源对齐）**：
   - 统一表述：**推自己的分支与开 PR/MR 随时可撤；独立审查通过（`reviewPassedHead === HEAD`）且 CI 绿灯后由通过审查的独立审查者本人直接执行 `flow.mjs merge --agent <reviewerId>` 合入默认分支（严禁实施者自合，主调度只调度验收、不改源码、不代提不代合）；发版、改历史与弱化门禁（含停损解锁与 `merge-authority: human`）必须人点头（退出码 `4`）**。
   - 涉及精确改点：
     - `SKILL.md:60`、`AGENTS.md:192`、`templates/agents-project.md:196,213`；
     - `references/collaboration.md:44,104-105`；
     - `README.md:81`、`README.en.md:81`（同时补齐中文 L108「里程碑链接」、L145「宿主中立」、L192「由 `backup.mjs` 与 `update.mjs` 共用」三处双语细节差并跑 `sync-toc.mjs`）；
     - `CONTRIBUTING.md:53`、`templates/contributing.md:71`、`RELEASING.md:14,19`；
     - `templates/pull-request-template.md:30`、`.github/pull_request_template.md:30`；
     - `kit/skills/dev-flow/SKILL.md:50`、`kit/skills/dev-review/SKILL.md:103`、`docs/TDD.md:310`。
   - 同步清理 `CONTRIBUTING.md:99-125`：修正「核心五条」与 11 条命令的数量自相矛盾，明确首推一键汇聚入口 `node scripts/dev/merge-gate.mjs`，保留 `preflight-contracts.mjs` 必检 `GATE_COMMANDS` 7 条命令，删除 L107 与 L124 重复列出的 `verify-injections.mjs`。

3. **P0 模板与参考手册事实校准**：
   - `templates/releasing.md:71`：对照 `RELEASING.md:112` 与 `templates/ci-release.yml:18-19,108`，明确门禁读的是标签树 `git show "$TAG:$VERSION_MANIFEST"`，已推送标签不可挪动、改默认分支重跑仍会报错，正确处理为发一个新的补丁版对齐；
   - `templates/releasing.md:80`：对照 `references/skill-project.md:117-119`，改为「安装方**不**会自己构建、宿主直接从仓库或制品库加载产物的：产物**进版本库**，与源码改动同一次提交更新；纯源码交付由安装方自行构建，或宿主从发布页附件下载产物的：编译产物绝不进版本库」；
   - `references/collaboration.md:44` 与 `templates/pull-request-template.md:25`：对齐 `kit/skills/dev-review/scripts/review-empirical.mjs:143`，将 `且非 smoke-verify: none` 校准为 `smoke-verify: none 仅在全仓无真实测试命令时豁免`；
   - `references/collaboration.md:64`：对齐 `kit/skills/lib/review-comment-render.mjs:61,188-193`，删除过时的「关联 Issue 紧凑摘要单 / `PR #N` 指向」描述，明确 PR 与 Issue 双方统一经 `renderReviewSection({ isFull: true })` 全量对等输出并通过 `collab-render.mjs` 跨平台渲染变更引用；
   - `references/collaboration.md:94` 与 `kit/skills/dev-review/SKILL.md:77`：删除内部编号 `A4`，改为「代码改动指纹防空转」；
   - `references/handoff.md:36-37`：对齐 `scripts/equip.mjs:160,387-397,412-416` 与 `scripts/lib/merge3.mjs`，明确非脚本改动触发三方合并（无冲突自动融合，冲突写入 `pendingConflicts` 与仓外冲突目录并**硬阻断 `--check`**），`--adopt-custom` 仅对显式豁免定制文件放行基线检查，且上游变动同样走三方融合/冲突显式裁决；
   - `references/handoff.md:43-49`：保留二级标题 `## 四、交棒前四步清单` 精确不动（保护 `scripts/review.mjs:74`），L48 补齐 `flow.mjs cleanup --confirm --preview-hash <hash>`，并将原第 5 项转为 4 步清单下方的非编号补充说明（保留 `Day-2` 锚点供 `fixtures-iterate-evolution.mjs:585`），使编号清单严格为 4 步；
   - `references/survey.md:37,38,45`：L38 由 `13 项` 校准为 `15 项`（与 `scripts/survey.mjs:66-365` 及同文 L60-76 15 行对照表一致），L45 由 `2–4 个` 校准为 `2–5 个`（与同文 L37 及 `scripts/lib/survey-plan.mjs:125-201` 一致）；
   - `AGENTS.md:135`：将定制段末尾「异常自动脱敏建单」对齐 `templates/agents-project.md:120` 与外环静默探索策略，移除误导性自动刷单表述。

4. **6 份 `kit/skills/dev-*/SKILL.md` 命令补全与跨文档预算瘦身**：
   - 命令流按 `SUBCOMMAND_META` + `parseStandardCli` 补齐：
     - `kit/skills/dev-plan/SKILL.md`：补 `slice` 子命令示例（`--prd <prdPath> --spec-slug <slug> --title <标题> [--kind <spec|pair>] [--scope <路径>...] [--criteria <条款>...] [--depends-on <切片>...] [--agent <id>] [--worktree | --in-place] [--json]`）与 `brief` 的 `[--pr-diff-base <ref>] [--parent-brief <key>]`；
     - `kit/skills/dev-flow/SKILL.md`：`rework` 补 `[--reopen --reason "<原因>"]`，`claim` 补 `[--agent <id>]`，`start` 补 `[--worktree]`，`merge` 补 `[--agent <reviewerId> | --reviewer-id <id>]`；
     - `kit/skills/dev-review/SKILL.md`：模式 A 命令显式标出 `[pack]` 默认子命令以匹配 `SUBCOMMAND_META['review-pack']`，`record` 命令块补齐 `[--summary "<摘要>"] [--artifact <path>]... [--e2e-evidence "<运行观察>"] [--visual-evidence "<视觉观察>"] [--visual-blocked-reason "<原因>"] [--no-escalate --reason "<原因>"]`；
     - `kit/skills/dev-explore/SKILL.md`：`doc-locate.mjs` 命令块补 `[--topic <id>]`；
     - `kit/skills/dev-verify-tools/SKILL.md`：`render` 命令块补 `[--telemetry-spans <path>]`；
     - `kit/skills/dev-govern/SKILL.md`：`audit` 命令块补 `[--strict]`，L109 清理已淘汰旧标志写法（改为引用真实子命令 `audit`/`plan`/`reconcile`/`cluster`/`sample`/`release-prep`/`issues`）。
   - 单一真相源去重与预算硬目标：
     - `SKILL.md`（当前 `15,068 B` -> 目标 `<= 13,824 B` / `13.5KB`）：将 S1–S4 表单元格与底部红线中重复复述 `references/` 的参数细节/长清单回撤为简洁指针，保留全部必检锚点；
     - `references/remote-github.md:60-65`：删除与 `references/publish.md:60-70` 逐字重复的 5 选 1 菜单，改为单行指针显式指向 H2 标题 `` `references/publish.md`「一、该不该发」 ``（`scripts/dev/preflight-contracts.mjs:224` 仅匹配 `^##\s+` H2 标题，严禁指向 H3 标题）；
     - `kit/skills/dev-{plan,flow,review,govern}/SKILL.md`（当前 `13,271 B` / `13,411 B` / `12,975 B` / `13,137 B` -> 目标全部 `< 12,800 B` / `12.5KB`）：删去已在 `AGENTS.md` 与 `references/collaboration.md` 单源声明的通用总则复述（如重复展开的 UTF-8 临时文件说明、Deletion Test / Repo-Path Grounding 重复长句与跨技能重复描述），只保留本技能独有状态机、必检锚点与完整命令流；随后运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`。

5. **既有必检锚点与体积红线保护清单（实现前逐项核对，零破坏）**：
   - `SKILL.md`：`references/collaboration.md`「八、谁能合」「九、合并：收尾七步」、`需求 → 澄清 → 设计 → 实现 → 评审 → 实证测试-形式验证 → 验收 → 合入`、`版本控制 → 文档 → 远端 → 自动化`、`--verify` 退出码 `0/1/3/4`、`--allow-custom-oversize`、`--bootstrap-empty`、`/(?:不派[^\n]*子代理|禁止派发子代理)/`、`Critique`/`Worktree`/`retro`、`NEEDS_HUMAN > 0`、`网页搜索`、`explorationStrategy.tier`、`preForgeBaseline`、`business-flows`、`hostCapability: serial-fallback`、`` `run` 默认不自动建单、`cycle` 默认 `--escalate` ``、`v3`、全部 8 个 `dev-*` 技能名，以及 `SKILL.md` + `references/*.md` 合集继续完整覆盖 `templates/*` 全部模板路径；
   - `kit/skills/dev-explore/SKILL.md`：`只读`/`Feature Map`/`reusableModules`/`dev-plan`/`dev-flow`、`--bootstrap-empty`/`explorationStrategy.tier`/`/(?:不派[^\n]*子代理|禁止派发子代理)/`，且严禁引入 `/只查\s*1[–-]3\s*处/`；
   - `kit/skills/dev-plan/SKILL.md`：`做功能`/`implement feature`、`澄清`/`PRD`/`Critique`/`SELF_CRITIQUE_REJECTED`/`dev-explore`/`dev-flow`、`init` 含 `--agent`、`--body-file`；
   - `kit/skills/dev-flow/SKILL.md`：`order: 30`、`order: 46` (`intake`)、禁引入 `做功能`/`implement feature`/`审外部 PR`、`Worktree`/`next`/`BLOCKED_SUBMIT_OWNERSHIP_MISMATCH`/`--include-master-prd`/`dev-plan`/`dev-review`、`submit --agent`、完整原句 `node ".agents/skills/dev-flow/scripts/flow.mjs" cleanup --confirm --preview-hash <hash>`、`--note-file`、`accept|reject|merge-duplicate|needs-info|defer`；
   - `kit/skills/dev-review/SKILL.md`：`--untrusted-scan`/`Behavioral`/`Structural`/`六锁`/`flow.mjs merge`/`dev-flow`/`dev-govern`、完整原句 `check-empirical (--task <id> | --pr <M> | --local | --staged | --base <ref>)`（不含 `--target`）、`--note-file`、`repro`；
   - `kit/skills/dev-govern/SKILL.md`：`audit`/`reconcile`/`retro`/`signals.jsonl`/`dev-explore`/`dev-plan`/`dev-flow`/`dev-review`/`dev-verify-tools`/`dev-iterate`/`常青文档与功能地图深度核对`、Tier 1/2 原句 `能靠共享边界原语或架构解耦一次性收口的做 **Tier 1**；能靠类型、确定性静态门禁或原生校验配置下沉拦截的做 **Tier 2**。`；
   - `references/collaboration.md`：L64 必须在同一连续段落内保留 `REVIEW_FIELDS`（`逐条标准状态`、`故障注入记录`、`实证核验`）与 `mcp-delegate`；L44 保留 `DUAL_LOOP_RULES` 4 项（隔离沙箱不污染主仓、外环硬拒内环 `inner: true`、三轴正交、`promote` 真实差分路由）与 `nextSteps`/`--reopen`；全文件保留 `PUSH_TIER_RULE` 4 条、团队协同 5 词（`团队`、`协作者`、`--probe-auth`、`接管`、`CODEOWNERS`）、`认领人`/`分诊人`/`只调度` 及 `scripts/dev/injections-data-core.mjs:110,120` 收尾第 7 步的 `git ls-remote --heads origin` 探测与「`、有没有下游堆叠 PR 以该分支为 base`」精确原串；
   - `templates/agents-project.md` & `AGENTS.md`：严守三条体积红线——`templates/agents-project.md <= 14,500 B`、有远端仓渲染 `managedBytes <= 14,500 B`、本仓 `AGENTS.md <= 19,500 B`；保留 `{{KIT_ROUTING_ROWS}}`、团队协同 5 词、`DUAL_LOOP_RULES` 全部 4 项（含精确原串 `并由外环硬拒内环 \`inner: true\`；`）、`Case 2-4 在隔离 \`impl\` 位派 \`impl\` 代理（Case 1 允许原地微调）`、`本项目尚未在清单里声明标准命令。读源码后替换为真实命令（纯文档项目说明无构建步骤并删除代码块）：`、`scripts/dev/injections-data-core.mjs:79-95,130-136` 收尾步骤精确原句、`smoke-verify`、`演进跳读`、`docs/feature-map.json`、`弱化门禁`、`日常到此为止`；
   - `references/survey.md`、`references/handoff.md`：`references/survey.md` 保留 `v3`、`四类`、`preForgeBaseline`、`business-flows`、`explorationStrategy.tier`、`NEEDS_HUMAN > 0`、`网页搜索`、`docs/feature-map.json`；`references/handoff.md` 保留 `## 四、交棒前四步清单` 精确标题、`Day-2` 锚点，且「四档退出码」后 400 字符窗口内仅含 `0/1/3/4`（不引入多余数字）；
   - `templates/pull-request-template.md`、`.github/pull_request_template.md`、`templates/contributing.md`、`CONTRIBUTING.md`、`RELEASING.md`、`README.md`、`README.en.md`：两份 PR 模板保留 `scripts/dev/injections-data-core.mjs:70` 整句、`PR_SECTION_TITLES` 全部 H2 标题、`审查者(?:直接)?(?:合|合并)` 与 `弱化门禁`；`templates/contributing.md` 与 `CONTRIBUTING.md` 保留团队协同 5 词且与 `RELEASING.md` 保持 `OWN_INSTANCE_CHECKS` H2 标题同构；`CONTRIBUTING.md` 与 `AGENTS.md` 保留 `GATE_COMMANDS` 7 条必检命令；`README.md`/`README.en.md` 保留 S3 顺序原串、`nextSteps`、`PF_NO_UPDATE=1` 与最新版 zip 下载链接；
   - `docs/TDD.md`：`## 目录` 全部有效锚点、`flowchart` + `stateDiagram-v2`、`arch-rules:` yaml 块、`Feature Map` 且 `repo-map.mjs` 解析 `>= 10` 条并含 `source`、`staleTddPaths === 0`、`KIT_SKILL_WARN_BYTES`、`fixtures-conv-s3.mjs`、`本文档说明 \`project-forge\` 仓库当前的技术设计`。

6. **机读功能地图、架构图与 `docs/TDD.md` 刷新（C4）**：
   - `docs/feature-map.json`：
     - `dev-verify-tools.modules` 补录 `kit/skills/lib/architecture-map-verify.mjs`、`kit/skills/lib/static-analyzer-git.mjs`；
     - `flow-truth-exit.description`（L1312）删去硬编码数字 `136`，改为「单源统一 0/1/2/3/4 四档退出码语义及全量阻断码映射，禁止脚本硬编码。」；
     - 按所属功能域补录全部 24 个 E1–E11 缺失 `testRefs`（`dev-verify-tools` 5 个、`dev-flow` 9 个、`dev-plan` 2 个、`dev-govern` 2 个、`survey` 3 个、`preflight-gate` 3 个 + 新增 `scripts/dev/fixtures-doc-contract-parity.mjs`）；
     - 执行 `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs render .` 刷新 `docs/architecture-map.html` 并用 `--check` 校验 SHA256 指纹一致。
   - `docs/TDD.md`：
     - 拆分超长单行文字墙（重点拆分 L94 `4,903 B`、L247 `4,694 B`、L352 `3,225 B`、L90 `2,503 B` 及 L310 等超长单元格/条目），确保全文件无 `> 2,500 B` 的单行文字墙；
     - 精简 L121 `scripts/dev/` 单元格：删去 70+ 手抄夹具文件名罗列，改为指向单源索引 `docs/feature-map.json`（仅保留核心入口代表及既有锚点 `fixtures-conv-s3.mjs`）；
     - L122 仓外运行时目录补记 `<gitCommonDir>/project-forge-{cache,conflicts,backups}/`（对齐 `scripts/lib/equip-upgrade.mjs:76,86` 与 `scripts/backup.mjs`）。

7. **防回归静态门禁与双向夹具（C5）**：
   - `scripts/dev/subcommand-parity.mjs`：新增导出纯函数 `evaluateSkillSubcommandCoverage(ROOT)` 并在 `evaluateSubcommandParity(ROOT)` 中强制调用——扫描 `SUBCOMMAND_META` 全部 6 套工具（`flow`、`doc-plan`、`govern-audit`、`review-pack`、`verify-tools`、`iterate`），验证每个已注册子命令必现于对应 `kit/skills/dev-*/SKILL.md` 正文/命令块（自动被 `preflight.mjs` 执行），且强制遵守两条实现约束：
     - **词边界精确匹配**：必须使用非连字符词边界 `(?<![a-z0-9-])${cmd}(?![a-z0-9-])` 匹配，杜绝 `review-pack.mjs` 误放过 `pack` 或 `doc-slice-graph.mjs` 误放过 `slice`；
     - **保持 `notes` 格式契约**：`evaluateSkillSubcommandCoverage` 附加到 `notes` 的汇总条目严禁包含 `full:` 子串（改用 `skill-md(covered/total)` 格式），确保 `scripts/dev/fixtures-w6c-harness-gates.mjs:53` 的 `parity.notes.filter(n => n.includes('full:')).length === 6` 断言稳定通过。
   - `scripts/dev/preflight-suite-checks.mjs`：在 `evergreenFreshnessErrors` 扩展内部编号正则，同步拦截 `\b(?:M[0-9]+|A[34])\b`（仅扫活跃常青文档与产品模板，不扫 `docs/archive/`）；
   - `scripts/dev/fixtures-r6d-contracts.mjs`：**必须保留 L238 用例标题 `R6D-C15: A1/A2/A3` 原串不变**以保护 `scripts/dev/injections-data-r6d.mjs:53` 的 `expect: 'R6D-C15: A1/A2/A3'` 匹配，仅更新 L256-259 内部断言为三权分立新口径（`references/collaboration.md` 与 `kit/skills/dev-review/SKILL.md` 均声明独立审查者直接合入且零 `审查者或调度者`/`允许调度者` 残留）；同步更新 `scripts/dev/fixtures-repo-alignment.mjs:313-316` 与 `scripts/dev/injections-data-repo-alignment.mjs:96-99` 对 `references/survey.md` `15 项` 的匹配；
   - `scripts/dev/fixtures-doc-contract-parity.mjs` (new)：按功能域命名（零过程编号），提供正反双向用例验证 C1–C5：
     - 正面：真实仓库通过 `evaluateSkillSubcommandCoverage`、`evergreenFreshnessErrors`、三权分立全量 13 文档一致（零 `审查者或调度者`/`允许调度者`/`A3`/`A4`）、`templates/releasing.md` 与 `references/{handoff,survey,collaboration}.md` 校准、`blockedExitOf` 覆盖 `SELF_REVIEW_REJECTED` 与 `BLOCKED_VISUAL_EVIDENCE_PLACEHOLDER`、`review-pack --help` 不含 `2=usage/self-review` 且含 `--escalate`、`SKILL.md <= 13,824 B`、全部 `dev-*/SKILL.md < 12,800 B`、`docs/feature-map.json` 覆盖缺失模块与 E1–E11 `testRefs` 且无 `136`、`docs/TDD.md` 无 `> 2,500 B` 单行且含 `project-forge-{cache,conflicts,backups}`；
     - 反面：合成仅含 `review-pack.mjs`（缺独立 `pack` 词边界）或仅含 `doc-slice-graph.mjs`（缺独立 `slice` 词边界）的 `SKILL.md` 被 `evaluateSkillSubcommandCoverage` 拦截；合成注入 `A3`/`A4` 的 `templates/agents-project.md` 被 `evergreenFreshnessErrors` 拦截；合成 `2=usage/self-review` 声明与未登记退出码被对拍拦截。

### 数据与状态变更

本次不涉及账本 schema 升级或持久化状态格式变更；仅更新受跟踪机读索引 `docs/feature-map.json` 及其确定性派生文件 `docs/architecture-map.html`，并通过 `equip.mjs .` 与 `compose-agents.mjs .` 刷新受管产物与 `.agents/skills/.pf-manifest.json`。

### 异常、回退与安全边界

- **锚点保护**：改动入口与参考文档后若触发 `preflight.mjs`、`cli-parity.mjs`、`fixtures.mjs` 或 `verify-injections.mjs` 红灯，必须核对锚点保护清单恢复对应必检结构或同步联动夹具，严禁弱化或删除既有门禁断言。
- **文件互斥保护**：若实施中发现某项校验需要改动 `flow-merge.mjs`、`review-ledger.mjs`、`workflow-policy.mjs` 或 `scripts/review.mjs`，立即停止越界修改并交由并发切片处理。
- **跨平台编码与换行**：`equip.mjs .` 与 `compose-agents.mjs .` 统一输出 LF 且不得引入 emoji 或本机盘符路径。

### 实现顺序

1. **退出码与 Help 源头校准（C2 代码侧）**：先更新 `kit/skills/lib/exit-codes.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs` 与 `scripts/dev/cli-parity.mjs`，跑 `exit-code-parity` 与 `cli-parity` 变绿。
2. **模板、参考手册与仓内文档校准（C1 + C2 文档侧）**：依次修正 `templates/{releasing,contributing,pull-request-template,agents-project}.md`、`.github/pull_request_template.md`、`references/{collaboration,handoff,survey,remote-github}.md`、`README.md`、`README.en.md`、`CONTRIBUTING.md`、`RELEASING.md`，执行 `node scripts/compose-agents.mjs .` 并同步修正 `AGENTS.md:135` 定制段与运行 `node scripts/sync-toc.mjs README.md README.en.md`。
3. **入口与 6 份技能文档补全瘦身（C3）**：精简 `SKILL.md` 至 `<= 13.5KB`，补全并去重 `kit/skills/dev-{explore,plan,flow,review,verify-tools,govern}/SKILL.md` 至全部 `< 12.5KB`，运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`。
4. **地图与架构文档刷新（C4）**：更新 `docs/feature-map.json`、`docs/TDD.md`，运行 `verify-tools.mjs render .` 刷新 `docs/architecture-map.html`。
5. **门禁下沉、既有夹具同步与全量验证（C5）**：更新 `subcommand-parity.mjs`、`preflight-suite-checks.mjs`、`fixtures-repo-alignment.mjs`、`injections-data-repo-alignment.mjs`、`fixtures-r6d-contracts.mjs`，新增 `fixtures-doc-contract-parity.mjs`，执行全套门禁与 `verify-injections.mjs`。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 保留 `references/handoff.md:43` 标题并整理为真 4 步（已选） | 保持二级标题 `## 四、交棒前四步清单` 不变，把原第 5 步可选衔接改为清单下方的补充注记 | 与 `scripts/review.mjs:74` 精确兼容，零改动 `scripts/review.mjs`，严守跨切片文件互斥且消除「标题写四步实列五步」矛盾 | 若未来整体重构交棒章节且允许同步改 `scripts/review.mjs` |
| 直接重命名 `references/handoff.md:43` 为「五步清单」并改 `scripts/review.mjs` | 同步修改 `references/handoff.md` 标题与 `scripts/review.mjs:74` | 违反与并发切片的文件互斥约束，且原第 5 项本身是交棒后可选的 Day-2 衔接并非交棒前必做步骤 | 当第 5 项升级为交棒前强阻断必做项且单切片独占修改时 |
| 在 `preflight-contracts.mjs` 新增独立内部编号扫描函数 | 另写一套扫描 `A3`/`A4` 的遍历函数 | 违背 Deletion Test：`preflight-suite-checks.mjs` 的 `evergreenFreshnessErrors` 已扫齐全部常青与模板文档并拦截 `M*` 阶段代号，复用同一函数零冗余 | 若未来需要按目录区分阻断/告警不同严重度 |
| 拆出独立 `references/` 子文件来压 `SKILL.md` 预算 | 新建多份参考文件搬运段落 | 会增加入口指针与文件维护面；实测 `SKILL.md` 与 `dev-*/SKILL.md` 膨胀源主要是对已有 `references/` 与 `AGENTS.md` 的重复复述，直接删复述即可释放 1.5–2 KB | 若去重后某份 `SKILL.md` 仍逼近 `14KB` 告警线 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `templates/releasing.md`、`templates/contributing.md`、`templates/pull-request-template.md`、`.github/pull_request_template.md`、`templates/agents-project.md` | 修改 | 修正发版排障与产物入库事实反转、统一三权分立合入与 `smoke-verify: none` 豁免、删除 `A3` | 所有接入与升级的目标项目 |
| `references/collaboration.md`、`references/handoff.md`、`references/survey.md`、`references/remote-github.md` | 修改 | 对齐全量对等审查单、v3 三方合并与 `pendingConflicts`、真 4 步交棒清单与 `--preview-hash`、`15` 项产物与 `2–5` 分片、删重复 5 选 1 菜单与 `A4` | 治理引擎参考文档消费方与 AI 会话 |
| `README.md`、`README.en.md`、`CONTRIBUTING.md`、`RELEASING.md`、`AGENTS.md` | 修改 | 统一三权分立口径、补齐双语 3 处细节差与 TOC、收敛 `CONTRIBUTING.md` 门禁至 `merge-gate.mjs`、清除 `AGENTS.md` `A3` 与 L135 旧口径 | 仓库维护者、外部贡献者与本仓 AI 会话 |
| `kit/skills/lib/exit-codes.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs` | 修改 | `FACT_CODES` 补录 2 个缺失阻断码；`review-pack.mjs` 修正 `2=usage` 并在 `printHelp()` 补列 `--escalate` | 所有消费退出码与 `review-pack` CLI 的脚本及代理 |
| `SKILL.md`、`kit/skills/dev-{explore,plan,flow,review,verify-tools,govern}/SKILL.md`（同步 `.agents/skills/`） | 修改 | 补齐 6 份技能遗漏子命令/参数、统一三权分立并去重压缩至预算目标内 | 宿主加载入口与本地研发技能调度 |
| `docs/feature-map.json`、`docs/architecture-map.html`、`docs/TDD.md` | 修改 | 补录 2 个核心模块与 E1–E11 `testRefs`、删除硬编码 `136`、重渲染架构图、拆解 `docs/TDD.md` 超长单行并补齐仓外目录 | `dev-verify-tools`、`dev-explore`、`dev-govern` 与人类阅读者 |
| `scripts/dev/subcommand-parity.mjs`、`scripts/dev/preflight-suite-checks.mjs`、`scripts/dev/cli-parity.mjs`、`scripts/dev/fixtures-repo-alignment.mjs`、`scripts/dev/injections-data-repo-alignment.mjs`、`scripts/dev/fixtures-r6d-contracts.mjs`、`scripts/dev/fixtures-doc-contract-parity.mjs` (new) | 修改 / 新增 | 固化 SKILL 子命令覆盖与零 `A3`/`A4` 门禁、移除 `--escalate` 暗参数基线、同步 15 项与三权分立夹具、补双向回归断言 | CI 与本地门禁校验链路 |

- **对外可见的变化**：`review-pack.mjs --help` 输出更新（`2=usage`、补充 `--escalate`）；`kit/skills/lib/exit-codes.mjs` `BLOCK_CODE_TIERS` 新增 2 个 `EXIT.FACT` 登记项（`SELF_REVIEW_REJECTED` 与 `BLOCKED_VISUAL_EVIDENCE_PLACEHOLDER`）；模板、文档与技能指引统一收口为三权分立零例外口径并补齐缺失命令参数。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/` 与 `.pf-manifest.json`；运行 `node scripts/compose-agents.mjs .` 刷新 `AGENTS.md` 受管区；运行 `node scripts/sync-toc.mjs README.md README.en.md` 同步双语目录；运行 `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs render .` 刷新 `docs/architecture-map.html`。

## 五、冻结的验收标准

> 动手改代码前冻结；实现期间不顺手删减或放宽标准。每条必须能由一条命令或断言实证。

- [x] C1: 模板、参考手册与仓内文档 P0 事实反转及三权分立口径全部收敛：修正 `templates/releasing.md:71,80`（对齐 `RELEASING.md:112` 与 `references/skill-project.md:113-120`）、`references/collaboration.md:44,64,94,104-105`（全量对等审查单、`smoke-verify: none` 仅全仓无真实测试命令豁免、删 `A4`）、`references/handoff.md:36-37,43-49`（v3 三方合并与 `pendingConflicts` 硬阻断、`--preview-hash`、保持 `## 四、交棒前四步清单` 兼容 `scripts/review.mjs:74` 且整理为真 4 步）、`references/survey.md:37,38,45`（`15` 项与 `2–5` 分片）、`CONTRIBUTING.md:53,99-124`（修「核心五条」与重复 `verify-injections` 并指向 `merge-gate.mjs`），并在 `SKILL.md`、`AGENTS.md`、`templates/agents-project.md`、`references/collaboration.md`、`README.md`、`README.en.md`（同步 L108/L145/L192 细节差与 TOC）、`CONTRIBUTING.md`、`templates/contributing.md`、`RELEASING.md`、`templates/pull-request-template.md`、`.github/pull_request_template.md`、`kit/skills/dev-flow/SKILL.md`、`kit/skills/dev-review/SKILL.md` 全部删除「允许调度者执行 `flow.mjs merge` / 审查者或调度者」旧口径，统一为独立审查通过且 CI 绿灯后由独立审查者直接合入（严禁实施者自合，主调度不代提不代合），由 `scripts/dev/fixtures-doc-contract-parity.mjs` 与 `node scripts/sync-toc.mjs README.md README.en.md --check` 验证全绿。
- [x] C2: 退出码单源、`review-pack --help` 与内部编号清零完成：`kit/skills/lib/exit-codes.mjs` 的 `FACT_CODES` 登记 `SELF_REVIEW_REJECTED` 与 `BLOCKED_VISUAL_EVIDENCE_PLACEHOLDER`（均映射 `EXIT.FACT`）；`kit/skills/dev-review/scripts/review-pack.mjs:89` 修正为 `2=usage` 并在 `printHelp()` 补列 `--escalate`（同步从 `scripts/dev/cli-parity.mjs` `DARK_BASELINE['审查入口']` 移除 `'escalate'`）；`templates/agents-project.md`、`AGENTS.md`（同步移除 L135 旧口径「异常自动脱敏建单」且总字节 `<= 19,500 B`）、`references/collaboration.md`、`kit/skills/dev-review/SKILL.md` 零 `A3`/`A4` 泄漏，经 `node scripts/compose-agents.mjs . --check`、`node scripts/dev/cli-parity.mjs` 与 `node scripts/dev/preflight.mjs` 验证全绿。
- [x] C3: 6 份 `kit/skills/dev-*/SKILL.md` 遗漏子命令/参数全部补齐且跨文档去重恢复预算余量：`kit/skills/dev-plan/SKILL.md` 补 `slice` 及 `brief` 的 `--pr-diff-base`/`--parent-brief`，`kit/skills/dev-flow/SKILL.md` 补 `rework --reopen --reason`、`claim --agent`、`start --worktree`、`merge --agent`/`--reviewer-id`，`kit/skills/dev-review/SKILL.md` 补 `pack` 与 `record` 缺漏参数，`kit/skills/dev-explore/SKILL.md` 补 `--topic`，`kit/skills/dev-verify-tools/SKILL.md` 补 `--telemetry-spans`，`kit/skills/dev-govern/SKILL.md` 补 `audit --strict` 并清理 L109 旧标志；`references/remote-github.md:60-65` 删重复 5 选 1 菜单改指 H2 标题 `` `references/publish.md`「一、该不该发」 ``；`SKILL.md` 压回 `<= 13,824 B`（`13.5KB`）且全部 8 份 `kit/skills/dev-*/SKILL.md` 压回 `< 12,800 B`（`12.5KB`），经 `node scripts/equip.mjs . --check`、`node scripts/dev/subcommand-parity.mjs` 与 `node scripts/dev/preflight.mjs` 验证全绿。
- [x] C4: `docs/feature-map.json`、`docs/architecture-map.html` 与 `docs/TDD.md` 全量刷新与瘦身：`docs/feature-map.json` 补录 `kit/skills/lib/architecture-map-verify.mjs`、`kit/skills/lib/static-analyzer-git.mjs` 及全部 24 个 E1–E11 缺失 `testRefs`（含新增夹具），删除 L1312 硬编码数字 `136`，由 `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs render .` 刷新 `docs/architecture-map.html` 且 `--check` 通过；`docs/TDD.md` 拆分超长单行至全文件无 `> 2,500 B` 单行、精简 L121 70+ 夹具手抄清单改指 `docs/feature-map.json`（保留 `fixtures-conv-s3.mjs`）、L122 补记 `<gitCommonDir>/project-forge-{cache,conflicts,backups}/` 且对齐三权分立口径，经 `node .agents/skills/dev-govern/scripts/govern-audit.mjs reconcile .` 与 `node scripts/dev/preflight.mjs` 验证全绿。
- [x] C5: 防回归静态门禁、双向夹具与全量验证全绿：`scripts/dev/subcommand-parity.mjs` 按非连字符词边界强制校验 `SUBCOMMAND_META` 全部子命令必现于对应 `kit/skills/dev-*/SKILL.md`（且新增汇总 note 不含 `full:` 以守住既有 6 项断言），`scripts/dev/preflight-suite-checks.mjs` 拦截常青文档与模板中 `A3`/`A4` 泄漏，`scripts/dev/fixtures-r6d-contracts.mjs` 保留 L238 标题兼容 `scripts/dev/injections-data-r6d.mjs:53` 并更新内部三权分立断言，`scripts/dev/fixtures-doc-contract-parity.mjs` 提供 C1–C5 正反双向断言，且 `equip.mjs . --check`、`compose-agents.mjs . --check`、`sync-toc.mjs README.md README.en.md --check`、`verify-tools.mjs render . --check`、`preflight.mjs`、`subcommand-parity.mjs`、`cli-parity.mjs`、`fixtures.mjs`、`review.mjs .`、`govern-audit.mjs audit .` 与 `verify-injections.mjs --jobs 4` 全部退出码 `0`。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；所有改动均在独立特性分支 `feat/doc-contract-parity-and-budget-debloat` 交付，若合入后发现回归可直接 `git revert <merge-commit>` 并重跑 `node scripts/dev/merge-gate.mjs` 完整恢复，不涉及不可逆数据迁移。
- **高风险路径**：触碰 `templates/`、`kit/`、`SKILL.md`、`AGENTS.md` 四处 `AGENTS.md` 高风险路径，须按规范执行独立审查与两阶段故障注入闭环。
- **故障注入预演**：复用 `node scripts/dev/verify-injections.mjs --jobs 4` 与 `kit/skills/dev-review/scripts/review-pack.mjs check-fault`，在审查位分别对 `scripts/dev/subcommand-parity.mjs` 的 `evaluateSkillSubcommandCoverage`、`scripts/dev/preflight-suite-checks.mjs` 的 `A3`/`A4` 正则与 `kit/skills/lib/exit-codes.mjs` 退出码登记执行破坏-变红-还原-变绿验证。

## 澄清与补充记录

- 已确认（用户拍板，经协作广播同步）：全生命周期三权分立零例外——主调度只调度验收、不改源码、不代提不代合；实施者隔离改码验真提审、严禁自审自合；独立审查者在独立审查 PASS 且 CI 绿灯后由本人直接执行 `flow.mjs merge --agent <reviewerId>` 合入。所有文档与模板统一删除「允许调度者执行 `flow.mjs merge`」与内部编号 `A3`/`A4`。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `PRD`/`Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：按 C1–C5 完成全部 14 份模板/参考/仓内文档事实反转修复与三权分立统一、`exit-codes.mjs` 补录 2 个 `EXIT.FACT` 阻断码与 `review-pack --help` 校准、6 份技能命令补全与入口/技能去重瘦身（`SKILL.md` 12,805 B、8 份 `dev-*/SKILL.md` 最大 11,451 B）、`docs/feature-map.json` 与 `docs/architecture-map.html` 刷新、`docs/TDD.md` 超长行拆分（最长 2,087 B）及 `subcommand-parity.mjs` / `preflight-suite-checks.mjs` 静态门禁与正反双向回归夹具下沉。
- **与草案的差异**：`docs/feature-map.json` 同步补齐了全仓全部 36 个未纳管 `scripts/dev/fixtures-*.mjs`（覆盖全部 24 个 E1–E11 缺失项及新增 `fixtures-doc-contract-parity.mjs`），使 `reconcile` 报告 `unmapped=0, missing=0`。
- **关联同步文件**：`.agents/skills/**`（含 `.pf-manifest.json`）、`AGENTS.md`、`README.md`、`README.en.md`、`docs/architecture-map.html`、`docs/TDD.md`、`docs/feature-map.json`。
