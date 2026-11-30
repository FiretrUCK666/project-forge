---
kind: spec
title: 存量仓接入瘦身路由门禁、无死锁流转与单源 TDD 路径收敛
status: implemented
tier: L3
created: 2026-11-30
updated: 2026-11-30
issue: 290
pr: null
branch: feat/onboarding-routing-workflow-friction-rootfix
owner: plan-slice-e10b
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=crit-slice-e10b-r2, round=2, sha=5940f372a8d9, summary=Round 2 独立架构内审通过：已逐项核验 Round 1 全部 4 项修复闭环（F1 determineWorkflowPolicy 无 diffText fail-closed 与 6 处运行时调用方全量透传及下沉 evidence-substance.mjs；F2 flow-merge-claim/flow-lifecycle-hooks/flow-lifecycle/flow-sandbox pendingClaim 与防自审自合闭环；F3 templates/agents-project.md 补齐 fixtures-flow-parallel.mjs:351,439 与 fixtures-skills-hooks.mjs:120 必保锚点；F4 StringDecoder UTF-8 跨块缓冲、facts.git.upstream 真实字段核实与 <=800L 余量），同时确认全量 .mjs <=800L、SCC=0、零 E10A 重叠、doc-plan audit 0 error/0 warning 及 assertWellFormedMarkdownBody 卫生通过。非阻断实施提示：flow-lifecycle.mjs handleSubmit 实际含 3 处 updateTaskLedger 出口（L606 local-only / L662 isGenericGit / L775 远端 API），实施时由 assertSubmitOwnership 返回 ledgerPatch 并在三处同行展开可兼顾全角色持久化与 <=798L。)"
related_prd: null
related_todo: ../todo/261130-issue290-onboarding-routing-workflow-friction-rootfix-todo.md
high_risk_paths: [templates/agents-project.md, AGENTS.md, scripts/lib/, kit/skills/]
---

# 存量仓接入瘦身路由门禁、无死锁流转与单源 TDD 路径收敛 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块重构、接口/契约变更或高风险改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / Issue / PR | `feat/onboarding-routing-workflow-friction-rootfix` / #290 / 未关联 |
| 负责人 / 内审状态 | plan-slice-e10b / `passed` |
| 规划态 | `autonomous`（按仓内既有最佳模式与不变量自主定案；全部待决项已消解） |
| 关联 PRD / Todo | 无（单切片独立闭环） / `docs/archive/todo/261130-issue290-onboarding-routing-workflow-friction-rootfix-todo.md` |

- **变更一句话**：大幅瘦身 `AGENTS.md` 受管模板体量并补齐路由完整性硬门禁，改写 `handoff` 为大文本分块流式扫描，修复 `survey` 缺口摘要、自有技能折叠与 `--watch` 测试脚本误选，打通纯文档无死锁通路与环境缺失阻断分类，消除多代理沙箱认领断层与存量文档误判，并将 5 处硬编码 `docs/TDD.md` 收敛至单源 `resolveAuthoritativeTddPath`。

## 系统变更全景

```mermaid
flowchart LR
  Tpl["AGENTS模板瘦身"] --> Gate["路由与署名门禁"]
  Scan["流式交棒与勘察"] --> Flow["无死锁流转闭环"]
  Doc["文档与TDD单源"] --> Flow
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `templates/agents-project.md` | 瘦身改造 | 删除与 `kit/skills/dev-flow/SKILL.md` 重复的 6 步流转细则，受管体量净减 >= 25% |
| `AGENTS.md` | 同步重建 | 运行 `compose-agents.mjs .` 与精简后模板逐字对齐 |
| `scripts/lib/agents-sections.mjs` | 改造 | 新增 `hasIntentRoutingEntry` 判定契约是否含有效 `.agents/skills/` 路由入口 |
| `scripts/compose-agents.mjs` | 改造 | `--check` 在已装 `.pf-manifest.json` 但缺路由入口时阻断返回 1 |
| `scripts/review.mjs` | 改造 | 新增 `agents.missing-intent-routing` 硬门禁；解除 `git-identity` 仅限 `local-only` 限制 |
| `scripts/handoff.mjs` | 改造 | 删除脆弱目录白名单，改为 64KB 分块流式扫描 <= 16MB 大文本并输出精确未扫全清单 |
| `scripts/lib/render.mjs` | 改造 | 修复执行摘要 `g.text` 字段错位；自有技能 >10 复用单源折叠摘要 |
| `scripts/survey.mjs` | 改造 | `computeArtifactPlan` 自有技能明细复用单源折叠摘要防表格撑爆 |
| `kit/skills/lib/skill-discovery.mjs` | 改造 | 新增单源 `summarizeCustomSkills` 供 `agents-defaults` / `render` / `survey` 共用（`SCC=0`） |
| `scripts/lib/agents-defaults.mjs` | 改造 | `customSkillsBlock` 委托给单源 `summarizeCustomSkills` |
| `scripts/lib/survey-ecosystem.mjs` | 改造 | 过滤 `--watch` 交互测试脚本，优先回退 `test:ci` / `test:unit` / `test:run` / `test:once` |
| `kit/skills/dev-flow/scripts/flow.mjs` | 改造 | 注册 `--worktree` 布尔开关与帮助文本，激活 `flow-inspect.mjs` 既有逻辑 |
| `kit/skills/lib/workflow-policy.mjs` | 改造 | 区分纯 Markdown 文本澄清与结构契约变更（无 `diffText` 一律 fail-closed），解除纯文档改动强跑运行时全测死锁 |
| `kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs` | 改造 | `determineWorkflowPolicy` 调用（第 693 行）透传既有 `diffRawRes.diffText` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 改造 | `assertSubmitOwnership` 对 `pendingClaim` 低风险直提回写 `opts.agent` 进 `implementerId`/`implementers[]` 并清零 `pendingClaim` |
| `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` | 改造 | `handleSubmit` 透传 `submitDiffRes.diffText` 并持久化 `claimedOnSubmit` 实施者归属防绕过自审/自合 |
| `kit/skills/dev-flow/scripts/flow-merge-claim.mjs` | 改造 | `handleClaim` 本地/远端双路径清零 `pendingClaim: false`、登记 `implementers[]`，`sandboxMode === true` 时保持沙箱状态不被覆写 |
| `kit/skills/dev-flow/scripts/flow-sandbox.mjs` | 改造 | 沙箱无 `--agent` 进入待认领态；`promote` 按真实 diff 保留 `Case 1 / low` 出口且在 `pendingClaim` 未传 `--agent` 时不兜底写入伪实施者 |
| `kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs` | 改造 | 仅在 `feature-map.json` 或代码/UI/Schema/清单/CI 变更时重渲 `docs/architecture-map.html` |
| `kit/skills/lib/exit-codes.mjs` | 改造 | 在 `FACT_CODES` 注册 `BLOCKED_ENV_UNAVAILABLE`（退出码 3） |
| `kit/skills/lib/evidence-substance.mjs` | 改造 | 新增 `isPureTextStructuralDocChange`、`diffTouchesTddStructuralContract`、`classifyEmpiricalEnvFailure`、`hasMissingNodeModulesForCmd`、`buildSafeReviewExecEnv` |
| `kit/skills/dev-review/scripts/review-locks.mjs` | 改造 | 第 42 行与第 548 行 `determineWorkflowPolicy` 透传 `dRes.diffText` / `filesRes.diffText` |
| `kit/skills/dev-review/scripts/review-empirical-state.mjs` | 改造 | 审查命令执行注入 `PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false` 且缺 `node_modules` 不装包；环境缺失不建高优单 |
| `kit/skills/dev-review/scripts/review-empirical.mjs` | 改造 | 环境缺失归类返回 `BLOCKED_ENV_UNAVAILABLE` 而非 `BLOCKED_EMPIRICAL_FAILED` |
| `kit/skills/lib/doc-frontmatter.mjs` | 瘦身改造 | 删除 `STANDARD_FORGE_PLAN_NAME_RE` 纯文件名兜底，存量历史文档原样 `preserve` |
| `kit/skills/dev-plan/scripts/doc-audit-helpers.mjs` | 改造 | 排除反引号裸单段目录字面量误报 `HALLUCINATED_PATH` |
| `kit/skills/dev-review/scripts/review-gates.mjs` | 改造 | 收敛硬编码 `docs/TDD.md` 至 `resolveAuthoritativeTddPath` |
| `kit/skills/lib/plan-index.mjs` | 改造 | 收敛硬编码 `docs/TDD.md` 至 `resolveAuthoritativeTddPath` |
| `kit/skills/lib/doc-locator.mjs` | 改造 | 收敛硬编码 `docs/TDD.md` 至 `resolveAuthoritativeTddPath` |
| `kit/skills/dev-explore/scripts/repo-map-helpers.mjs` | 改造 | 收敛硬编码 `docs/TDD.md` 至 `resolveAuthoritativeTddPath` |
| `kit/skills/dev-govern/scripts/govern-audit.mjs` | 改造 | 收敛硬编码 `docs/TDD.md` 至 `resolveAuthoritativeTddPath` |

## 一、背景与边界声明

- **要改什么**：根治多语言大型存量仓真实接入盲测暴露的五大系统摩擦：
  1. `AGENTS.md` 受管区间体积过重（源模板 19.5KB，其中「日常协作与风险分流」占 8.2KB），在已有 25–29KB 手写契约的存量仓造成 30KB 预算挤压，且放弃 `--upgrade` 缺失意图路由后 `review.mjs` 与 `compose-agents --check` 双双假绿；同时 `review.mjs` 的 `git-identity` 豁免仅限 `local-only`，倒逼 AI 静默修改 `git config`。
  2. `handoff.mjs` 对 >256KB 文件依赖脆弱白名单 `isNonEngineeringLargeAsset`，导致正常大文档 0 残留却恒返 `exit 3`；`render.mjs` 执行摘要漏读 `g.text` 输出空行，且 `render.mjs` / `survey.mjs` 对海量自有技能全量拼接撑爆 stdout；`survey-ecosystem.mjs` 将含 `--watch` 的交互脚本误作 CI 测试命令。
  3. `flow.mjs` 漏注册 `--worktree` 标志；`workflow-policy.mjs` 将 `docs/TDD.md` 一刀切排除出低风险导致纯文本澄清强跑全量运行时测试死锁；`flow-sandbox.mjs` 的 `promote` 缺失 `Case 1 / low` 出口，且主调度未传 `--agent` 预建沙箱时把本机账号锁死进 `implementerId` 导致子代理 `submit` 撞 `BLOCKED_SUBMIT_OWNERSHIP_MISMATCH`；`flow-lifecycle-finalize.mjs` 在纯文档改动中误重渲并暂存 `docs/architecture-map.html`；`review-empirical-state.mjs` 把缺失二进制/依赖归为 E2E 故障自动建 `severity=high` 缺陷单且缺 `node_modules` 时可能触发 `pnpm` 隐式装包。
  4. `doc-frontmatter.mjs` 的 `isManagedPlanDoc` 靠文件名正则兜底导致存量历史 `YYMMDD-*-spec.md` 炸裂 `doc-plan audit .`；`doc-audit-helpers.mjs` 将表格中裸单段目录字面量误判为根路径 `HALLUCINATED_PATH`。
  5. 5 处源码仍硬编码 `'docs/TDD.md'`，与已建立的单源 `resolveAuthoritativeTddPath(repoRoot)` 分裂。
- **不改什么（含并行切片独占文件隔离红线）**：
  - **严禁触碰并行切片独占文件**：`kit/skills/lib/import-graph.mjs`、`kit/skills/lib/static-analyzer.mjs`、`kit/skills/dev-govern/scripts/govern-checks.mjs`、`kit/skills/dev-govern/scripts/govern-tests.mjs`、`kit/skills/dev-govern/scripts/govern-docs.mjs`、`kit/skills/lib/static-gates.mjs`（及 `static-gates-*.mjs`）、`kit/skills/lib/profile-sniffer.mjs`（及 `profile-sniffer-*.mjs`）、`kit/skills/lib/module-doc-extract.mjs`、`kit/skills/lib/feature-map.mjs`（及 `feature-map-*.mjs`）、`kit/skills/lib/static-evidence.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools.mjs`（及 `verify-tools-*.mjs`）、`scripts/dev/preflight.mjs`。
  - 保持零第三方依赖（仅 Node 18+ `node:*`）、零特定仓库/企业词汇、零正则语义猜测、全部 `.mjs <= 800` 行、`SCC = 0`（零循环依赖）。
  - 不放松既有安全门禁：协调者/审查者代提（`I185`）、未晋升沙箱禁 `finalize`/`submit`（`I981`）、`one-way` 边界禁直接 Case 3 晋升（`I985`）、常青 `architecture-map.html` 禁传局部 `changedFiles`（`I986`）、外环硬拒 `inner: true`（`I972`/`I995`）、合并收尾 7 步顺序与 `FINISH_*` 锚点（`I9`/`I9b`/`I9e`/`I9e2`）均完整保留。
- **本期不做**：
  - 不修改 `AGENTS_MANAGED_MAX_BYTES`（24KB）或 `AGENTS_MAX_BYTES`（30KB）预算常量，通过真正的模板瘦身解决问题而非放宽阈值。
  - 不更改 `kit/skills/lib/profile.mjs` 中 `resolveAuthoritativeTddPath` 的既有发现优先级。
  - 不改变 `handoff.mjs` 的四档退出码定义（`0 / 1 / 3 / 4`）。
- **复用既有模块**：
  - 复用 `kit/skills/lib/profile.mjs` 的 `resolveAuthoritativeTddPath`（收敛 5 处硬编码）；
  - 复用 `kit/skills/lib/markdown-scan.mjs` 的围栏状态规则（用于 `handoff.mjs` 流式扫描围栏同步）；
  - 复用 `kit/skills/lib/skill-discovery.mjs`（新增 `summarizeCustomSkills` 统一供给 `agents-defaults.mjs`、`render.mjs`、`survey.mjs`，避免 `render.mjs <-> agents-defaults.mjs` 环依赖）；
  - 复用 `kit/skills/lib/evidence-substance.mjs`（187 行无入边叶子模块，承载 `classifyEmpiricalEnvFailure`、`hasMissingNodeModulesForCmd`、`diffTouchesTddStructuralContract`，确保 `workflow-policy.mjs` 与 `review-empirical-state.mjs` 严守 `<= 800` 行与 `SCC = 0`）；
  - 复用 `kit/skills/dev-flow/scripts/flow-inspect.mjs` 第 658 行既有 `opts.worktree` 判断，仅在 `flow.mjs` 注册标志；
  - 复用 `kit/skills/dev-flow/scripts/flow-merge-claim.mjs` 既有无主任务认领流转。
- **架构基线关系**：严格对齐 `docs/TDD.md` 的零依赖单源原则、`arch-rules` 单向分层（`kit/**` 不反向导入 `scripts/lib/**` 或 `scripts/dev/**`，`scripts/lib/**` 不导入 `scripts/dev/**`），改完 `kit/skills/` 后必须执行 `node scripts/equip.mjs .` 保持 `.agents/skills/` 字节级同步。

## 二、设计方案与契约变更

### Deletion Test 清单（先删减与单源收敛，越改越轻）

| 序号 | 删除 / 收敛对象 | 所在文件 | 删除或收敛理由 | 替代单源 |
| --- | --- | --- | --- | --- |
| D1 | 「日常协作与风险分流」第 1–5 步长段参数与重复细则，以及「行事总纲」「修改守则」「版本与发布」冗余复述 | `templates/agents-project.md` | 完整 CLI 标志、账本字段与状态码已在 `kit/skills/dev-flow/SKILL.md`、`kit/skills/dev-plan/SKILL.md` 与 `references/collaboration.md` 单源维护；重复写进 `AGENTS.md` 造成 ~5–6KB 体积膨胀 | `kit/skills/dev-flow/SKILL.md` 与 `references/collaboration.md`（模板仅留薄指针 + 红线 + 必保锚点） |
| D2 | `isNonEngineeringLargeAsset(rel)` 脆弱目录/扩展名白名单（14 行） | `scripts/handoff.mjs` | 白名单既漏扫大资产里的真实残留，又对未列入白名单的 >256KB 正常文档恒返 `exit 3` | 64KB 分块流式扫描（<= 16MB 文本实扫，NUL 字节判二进制跳过，超限报精确文件名） |
| D3 | `agents-defaults.mjs` / `render.mjs` / `survey.mjs` 三处各自拼接自有技能清单的重复逻辑 | `scripts/lib/agents-defaults.mjs`、`scripts/lib/render.mjs`、`scripts/survey.mjs` | 两处未折叠导致 320 技能撑爆 45.8KB stdout | `kit/skills/lib/skill-discovery.mjs` 单源 `summarizeCustomSkills` |
| D4 | `flow-lifecycle-finalize.mjs` 两处重复的 `feature-map` 重渲判断块 | `kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs` | 既有两处复制块均用宽泛的非归档过滤误把纯 Markdown 文档算成代码变更 | 抽取单一局部辅助 `hasArchitectureImpactFile(changed)` 收窄至真实代码/UI/Schema/清单/CI |
| D5 | `STANDARD_FORGE_PLAN_NAME_RE` 纯文件名兜底正则与判定分支 | `kit/skills/lib/doc-frontmatter.mjs` | 存量仓历史 `YYMMDD-*-spec.md` 无受管 frontmatter 却被强判受管导致 `doc-plan audit .` 炸裂 | 仅凭真实受管内容信号（frontmatter `kind:` / 受管键 / 受管注释标记）判定 |
| D6 | 5 处硬编码 `'docs/TDD.md'` 路径 | `review-gates.mjs`、`plan-index.mjs`、`doc-locator.mjs`、`repo-map-helpers.mjs`、`govern-audit.mjs` | 忽略存量仓 `tdd-authority` 或 `ARCHITECTURE.md` / `no-tdd` 声明造成路径分裂 | 单源 `resolveAuthoritativeTddPath(repoRoot)`（`kit/skills/lib/profile.mjs`） |

### 接口 / 数据结构变更

1. **受管模板瘦身与路由完整性门禁**
   - `templates/agents-project.md`：
     - 源模板总字节压降至 `<= 14,500 B`（当前 `19,558 B`），典型有远端项目完整渲染受管字节压降至 `<= 14,500 B`（当前 `~19,500 B`，净减 `>= 25%`），本仓 `AGENTS.md` 同步重建后 `<= 19,500 B`（当前 `23,556 B`）。
     - 精确保留全部机械契约与故障注入锚点：`evaluatePushTierContract`（`弱化门禁`、`日常到此为止`）、`FINISH_STEPS`/`FINISH_REQUIRED` 及 `I9`/`I9b`/`I9e`/`I9e2`（第 6 步 7 步列表与删前确认段落原文不变）、`DUAL_LOOP_RULES` 及 `I995`（`隔离沙箱不污染主仓`、外环硬拒内环 `inner: true` 精确句、`三轴正交`、`promote` 真实差分路由）、`preflight-suite`（`团队`、`协作者`、`--probe-auth`、`接管`、`CODEOWNERS`）、`Conv-S3`（Case 2-4 在隔离 `impl` 位派 `impl` 代理且 Case 1 允许原地微调精确句）、`flow.mjs start` + `edit-gate`、`演进跳读` + `docs/feature-map.json`、`本项目尚未在清单里声明标准命令`、指向主 README 变量 `{{PRIMARY_README}}`、`smoke-verify`，以及 `fixtures-flow-parallel.mjs` 第 439 行（`**提交纪律**：`）、第 351 行（`no-remote` 渲染必含 `日常`、`不打标签`、`发版`、`明确说`、`不自己判断`、`日常到此为止` 6 词）与 `fixtures-skills-hooks.mjs` 第 120 行（`{{KIT_ROUTING_ROWS}}`）。
   - `scripts/lib/agents-sections.mjs` 新增导出 `hasIntentRoutingEntry(agentsText)`：
     - 若存在受管区间 `id === '意图路由'` 返回 `true`；
     - 否则扫描围栏外正文，仅当显式包含 `.agents/skills/` 技能入口（命中 `/\.agents\/skills\/[a-z0-9._-]+\/(?:SKILL\.md|scripts\/)/i`）时返回 `true`，否则 `false`。
   - `scripts/review.mjs`：
     - 当 `kitInstalled`（`.agents/skills/.pf-manifest.json` 存在或已装配受管技能）且 `!decisions.has('no-kit')` 且 `AGENTS.md` 存在但 `!hasIntentRoutingEntry(agentsText)` 时，无论手写或受管态均发出 `finding('missing', 'agents', 'agents.missing-intent-routing', ...)`，给出 `--upgrade` 或紧凑路由注入指引（保护 `I420` 精确行 `if (kitInstalled) {` 不改写）。
     - `git.identity.placeholder`：移除 `facts.git.role === 'local-only'` 限制，全角色支持 `decision: 'git-identity'`；且仅当 `facts.git.role === 'clone-readonly'` 或已有上游跟踪的存量远端仓零领先新提交（`Boolean(facts.git.remote) && Boolean(facts.git.upstream) && Number(facts.git.commits ?? 0) > 0 && Number(facts.git.ahead ?? 0) === 0`）时降级为 `level: 'notice'`（提示勿静默改写 `git config`，提交前确认真署名或在「取舍」登记 `git-identity`）；刚加远端未首推的新提交（无 `upstream`）、无远端仓或存在 `ahead > 0` 待推提交场景保持 `level: 'missing'`（完整兼容 `fixtures-review.mjs`）。
   - `scripts/compose-agents.mjs`：
     - `--check` 模式下若 `manifest && !manifest.invalid` 且 `!hasIntentRoutingEntry(existing)`，无论手写或受管文件均输出缺失意图路由报错并返回退出码 `1`。

2. **`handoff.mjs` 流式大文件扫描与 `survey` / `render` 修复**
   - `scripts/handoff.mjs`：
     - 保留 `MAX_BYTES = 256 * 1024`（快路径）与 `if (isVendoredRel(rel)) state.skippedVendoredLarge += 1`（保护 `I237`）；新增 `STREAM_SCAN_MAX_BYTES = 16 * 1024 * 1024`（16MB，可经导出或选项覆盖以便快速单测超限分支）与 `STREAM_CHUNK_BYTES = 64 * 1024`。
     - `MAX_BYTES < size <= STREAM_SCAN_MAX_BYTES` 的非 vendored 文本文件走 `scanLargeFileStreaming`：同步 `openSync`/`readSync` 按 64KB 块读取，使用 `node:string_decoder` 的 `StringDecoder('utf8')` 解码防多字节 UTF-8 跨块截断，并维护跨块残行缓冲与 EOF `decoder.end()` 尾行刷新；首块前 8KB 含 `0x00` 判二进制跳过；按行维护与 `markdown-scan.mjs` 同源的围栏开闭状态，对围栏外每行运行 `parseMarkers` 单行判定、`LEGACY_MARKERS` 与 `SKILL_INTERNAL_RE`（同样应用 `stripInlineCode`）。
     - `scanCoverage` 新增 `streamScannedLarge: number` 与 `unscannedFiles: Array<{ file: string, reason: string }>`（上限保留 20 条）；仅当文件超 `STREAM_SCAN_MAX_BYTES` 或不可读时设 `truncated = true` 并记录精确路径，在 `toText` 与 `--verify` 文本输出中列出未扫全文件名清单。
   - `kit/skills/lib/skill-discovery.mjs`：新增导出 `summarizeCustomSkills(customSkills, { threshold = 10, sampleCount = 5 } = {})`，按父目录聚合计数并取前 `sampleCount` 个示例名；`scripts/lib/agents-defaults.mjs`（阈值 12）、`scripts/lib/render.mjs`（阈值 10，覆盖 `customSkills` 与 `localSkills`）与 `scripts/survey.mjs`（阈值 10，覆盖 `computeArtifactPlan` 的 `customNote`）统一复用，零环依赖。
   - `scripts/lib/render.mjs` 第 130 行：字段取值改为 `g.text ?? g.title ?? g.detail ?? g.summary ?? ''`。
   - `scripts/lib/survey-ecosystem.mjs` 第 119–121 行：新增 `isInteractiveWatchTestScript(scriptBody)` 与 `resolveNodeTestCommand(scripts, packageManager, runPrefix)`；识别 `--watch` / `--watchAll` / `--watch-all` 及无 `run`/`--run`/`--ci` 的独立 `vitest` 监听命令，命中时按 `test:ci` -> `test:unit` -> `test:run` -> `test:once` 顺序回退首个非交互脚本，全缺时不设 `commands.test`（交由 CI/Taskfile 兜底）。

3. **无死锁流转、图谱零误污、环境缺失分类与沙箱待认领态**
   - `kit/skills/dev-flow/scripts/flow.mjs`：`booleanFlags` 新增 `'worktree'`，`printHelp()` 的 `start` 行补充 `[--worktree]`。
   - `kit/skills/lib/evidence-substance.mjs`（当前 186 行，下沉纯逻辑以守住 `workflow-policy.mjs` 794L 与 `flow-lifecycle.mjs` 795L 均 `<= 800L`）新增纯函数：
     - `diffTouchesTddStructuralContract(fileDiffText)` 与 `isPureTextStructuralDocChange(rel, diffText)`：从 `diffText` 切出目标文件 hunk，检测变更行（`+`/`-` 非头行）是否触及 `arch-rules:`、`Dev Profile`、`quick-test:`/`full-test:`/`smoke-verify:`/`merge-gate:`、`high-risk:`/`do-not-edit:` 或 `<!-- section:` 指令；当 `diffText` 缺失、为空或未包含该文件 diff 切片时一律 `fail-closed` 返回 `false`（绝不盲目放行低风险）；
     - `classifyEmpiricalEnvFailure(failedCmdRes, { cwd } = {})`：确定性识别 `env-missing-binary`（`exitCode === 127 || exitCode === 9009`，或 stderr/stdout 命中 `command not found` / `is not recognized as an internal or external command` / `The term '...' is not recognized` / `ENOENT` 启动失败）与 `env-missing-deps`（命中 `Cannot find module` / `ERR_MODULE_NOT_FOUND` / `ERR_PNPM_NO_IMPORTER_MANIFEST_FOUND` / `Modules directory ... is missing` / `ModuleNotFoundError` / `No module named` / `missing go.sum entry` / `cannot find package`）；真实断言失败返回 `null`；
     - `hasMissingNodeModulesForCmd(cmd, cwd)` 与 `buildSafeReviewExecEnv(baseEnv)`：检查是否由 `pnpm`/`yarn`/`npm` 驱动项目脚本且 `cwd` 向上至盘根未见 `node_modules`（或 worktree 内无 `node_modules`），并强制注入 `PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN: 'false'` 与 `npm_config_verify_deps_before_run: 'false'`。
   - `kit/skills/lib/workflow-policy.mjs`（严格 `<= 800L`）：
     - 将 `'docs/tdd.md'`、`'architecture.md'` 从 `LOW_RISK_EXCLUDED_EXACT` 移至 `STRUCTURAL_DOC_EXACT`；
     - `determineWorkflowPolicy` 接受可选参数 `diffText = null`：对命中 `STRUCTURAL_DOC_EXACT` 的文档，调用 `isPureTextStructuralDocChange(rel, diffText)`；仅在明确传入 `diffText` 且该文件变更未触结构契约（且未命中 `highRiskGlobs`/`doNotEditGlobs`、`Case < 4`、无视觉文件）时允许归入 `riskTier = 'low'`；**未传 `diffText` 时一律 `fail-closed` 保持非低风险**（完整守住 `fixtures-flow-state.mjs` 第 44–47 行既有断言）。
     - 全部 6 处真实运行时调用方统一透传既有 `diffText`：`flow-sandbox.mjs`（第 482 行）、`flow-lifecycle.mjs`（第 526 行）、`flow-lifecycle-helpers.mjs`（第 693 行）、`review-empirical.mjs`（第 102 行）、`review-locks.mjs`（第 42 行与第 548 行）。
   - `kit/skills/dev-flow/scripts/flow-sandbox.mjs`、`flow-merge-claim.mjs`、`flow-lifecycle-hooks.mjs` 与 `flow-lifecycle.mjs`（`pendingClaim` 多代理全闭环与防自审/自合守恒）：
     - `flow-sandbox.mjs` `handleSandboxStart`：当 `explicitActor === undefined`（未传 `--agent`/`--implementer`）时，创建待认领沙箱态（`pendingClaim: true`, `implementerId: null`, `agent: null`, `implementers: []`）；复用沙箱或后续首个实施子代理带 `--agent <impl>` 进入时无摩擦登记并置 `pendingClaim: false`；若显式传入协调者/审查者角色名仍由 `registerImplementer` 硬拒 `BLOCKED_MISSING_ACTOR`。
     - `flow-sandbox.mjs` `handlePromote`：向 `determineWorkflowPolicy` 传入 `diffText`；若 `!approvedSpecRel && !todoRel && policy.riskTier === 'low' && (policy.highRiskHits?.length ?? 0) === 0 && (policy.oneWayBoundaryHits?.length ?? 0) === 0 && !policy.visualCheckRequired`，则 `resolvedCase = 1`（保留 `Case 1 / low` 出口）；显式传入 `opts.agent`/`opts.implementer` 时必须先校验 `!isNonImplRoleActor` 再登记为 `primaryImplementer` 并清零 `pendingClaim: false`；若 `ledger.pendingClaim === true && !explicitPromoteActor`，第 645–654 行显式跳过回写 `claimedBy`/`implementerId`/`implementers`（防止 `pickPrimaryImplementer` 兜底写入 `'sandbox-implementer'`），保留待认领态交由实施子代理认领或低风险直提。
     - `flow-merge-claim.mjs` `handleClaim`（本地 `skipApi` 与远端双路径）：认领时统一清零 `pendingClaim: false`，调用 `registerImplementer` 写入 `implementers[]`；且当 `ledger.sandboxMode === true` 时保持既有沙箱 `status`（`sandbox-iterating` / `sandbox-ready-to-promote`）不被无条件覆写为 `'claimed'`。
     - `flow-lifecycle-hooks.mjs` `assertSubmitOwnership` 与 `flow-lifecycle.mjs` `handleSubmit`：当 `pendingClaim === true && !ledger.implementerId && !ledger.claimedBy`（低风险免认领直提）且传入合法非协调/非审查 `opts.agent` 时，`assertSubmitOwnership` 将 `opts.agent` 登记回写进 `ledger.agent`、`ledger.implementerId`、`ledger.implementers[]` 并清零 `ledger.pendingClaim = false`（返回 `claimedOnSubmit`），`flow-lifecycle.mjs` 两处 `updateTaskLedger` 同步持久化（仅 +2 行，严守 `<= 797L`），确保 `collectImplementerHistory` 永不为空、杜绝绕过 `SELF_REVIEW_REJECTED` / `BLOCKED_SELF_MERGE`。
   - `kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs`：
     - 新增局部函数 `hasArchitectureImpactFile(changed)`：仅当文件属于 `FEATURE_MAP_REL`，或命中 `CODE_EXT_RE` / `isUiVisualFile(f)` / `isOneWayBoundaryFile(f)` / 常见构建依赖清单（`package.json`/`go.mod`/`Cargo.toml`/`pyproject.toml`/`pom.xml`/`build.gradle*`/`tsconfig*.json`），且不命中纯文档扩展（`LOW_RISK_TEXT_EXT_RE`）与 `docs/(prd|specs|todo|archive)/` 时返回 `true`。
     - 精简两处重复块并严格保留 `I986` 注入锚点四行结构不变。
   - `kit/skills/lib/exit-codes.mjs`、`kit/skills/dev-review/scripts/review-empirical-state.mjs`、`kit/skills/dev-review/scripts/review-empirical.mjs`：
     - `FACT_CODES` 注册 `'BLOCKED_ENV_UNAVAILABLE'`；
     - `runCommandList` 在执行前检查 `hasMissingNodeModulesForCmd(cmd, cwd)`，缺失时直接短路返回 `{ ok: false, executed: false, envFailure: { kind: 'env-missing-deps', ... } }`，永不触发 `pnpm` 隐式装包污染只读审查 worktree；实际执行一律注入 `buildSafeReviewExecEnv(env)`；
     - `handleCheckEmpirical`（复用既有 `emitGateBlock` 仅切换 `failCode = isEnvUnavailable ? 'BLOCKED_ENV_UNAVAILABLE' : 'BLOCKED_EMPIRICAL_FAILED'`，严守 `review-empirical.mjs` 当前 784L `<= 800L`）与 `handleEmpiricalE2eFailure` 对命中 `envFailure`（`env-missing-binary` 或 `env-missing-deps`）的结果归类为 `BLOCKED_ENV_UNAVAILABLE`，**跳过 `escalateToBackend`** 绝不建 `severity=high` 缺陷单（同时保护 `I976` 精确锚点行）。

4. **存量文档零炸裂 & 裸子目录去误报**
   - `kit/skills/lib/doc-frontmatter.mjs`：删除 `STANDARD_FORGE_PLAN_NAME_RE` 与纯文件名兜底行，仅保留内容受管信号判定（保护 `I183` 锚点行）。
   - `kit/skills/dev-plan/scripts/doc-audit-helpers.mjs` 第 118 行：将反引号候选路径正则收紧为 `/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.*{}-][A-Za-z0-9_.*{}/-]*$/`，要求 `/` 后至少有一段非空路径段，排除裸单段目录字面量误报，保留多段路径校验。

5. **单源收敛 5 处硬编码 `docs/TDD.md`**
   - `kit/skills/dev-review/scripts/review-gates.mjs`、`kit/skills/lib/plan-index.mjs`、`kit/skills/lib/doc-locator.mjs`（第 739 行单行替换以严守 782L `<= 800L`）、`kit/skills/dev-explore/scripts/repo-map-helpers.mjs`、`kit/skills/dev-govern/scripts/govern-audit.mjs` 统一调用 `resolveAuthoritativeTddPath(repoRoot)`（`kit/skills/lib/profile.mjs`）。经核实 `profile.mjs` 仅依赖叶子模块 `doc-graph.mjs` / `git.mjs` / `profile-sniffer*.mjs`，接入后 5 处均保持 `SCC = 0`。

### 数据与状态变更

- 沙箱任务账本（`<gitCommonDir>/project-forge-flow/tasks/<taskId>.json`）新增可选布尔字段 `pendingClaim`（默认 `false`，仅主调度未传 `--agent` 建沙箱时置 `true`，子代理认领后置 `false`），完全向后兼容旧账本。
- `handoff.mjs --scan --json` 的 `scanCoverage` 新增向后兼容字段 `streamScannedLarge`（数字）与 `unscannedFiles`（数组，最多 20 条 `{ file, reason }`）。
- `review.mjs --json` 新增缺口 ID `agents.missing-intent-routing`（`level: 'missing'`, `scope: 'agents'`）。
- `kit/skills/lib/exit-codes.mjs` 新增阻断码 `BLOCKED_ENV_UNAVAILABLE`（`EXIT.FACT = 3`）。
- 均不涉及破坏性持久化迁移，无需迁移脚本。

### 异常、回退与安全边界

- **大文件二进制与内存保护**：`handoff.mjs` 流式扫描固定 64KB 缓冲，遇到前 8KB 含 NUL 字节立即关闭 fd 跳过（防二进制误扫），超 16MB 不盲扫也不假绿，明确返回 `exit 3` 与精确未扫全文件名。
- **权限与身份安全底线**：沙箱待认领态仅放行合法实施子代理首次认领，**严禁**放行 `coordinator-*`/`reviewer-*`/`critic-*` 角色（`registerImplementer` 与 `assertSubmitOwnership` 仍硬拒）；一旦被首位实施者认领，后续不同实施者仍受 `BLOCKED_SUBMIT_OWNERSHIP_MISMATCH` 与 `--takeover --reason` 约束。
- **只读审查 worktree 零污染**：`review-empirical-state.mjs` 在缺 `node_modules` 时前置短路并始终关闭 `pnpm` 的 `verifyDepsBeforeRun`，杜绝审查阶段修改只读工作树。
- **TDD 结构契约不松绑**：仅纯文本澄清允许走 `low` 风险；凡触及 `arch-rules:`、`Dev Profile` 或高风险 glob 的 `docs/TDD.md` 修改仍按非低风险拦截。

### 实现顺序

1. **底层共享叶子与单源函数**（零环依赖基座）：先改 `kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/skill-discovery.mjs`、`kit/skills/lib/evidence-substance.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/dev-plan/scripts/doc-audit-helpers.mjs`。
2. **TDD 单源收敛（5 处）**：改 `review-gates.mjs`、`plan-index.mjs`、`doc-locator.mjs`、`repo-map-helpers.mjs`、`govern-audit.mjs`。
3. **无死锁流转、图谱零误污、环境缺失阻断与多代理认领闭环**：改 `flow.mjs`、`workflow-policy.mjs`、`flow-lifecycle-helpers.mjs`、`flow-lifecycle-hooks.mjs`、`flow-lifecycle.mjs`、`flow-merge-claim.mjs`、`flow-sandbox.mjs`、`flow-lifecycle-finalize.mjs`、`review-locks.mjs`、`review-empirical-state.mjs`、`review-empirical.mjs`。
4. **同步套件并改造接入层与交棒/勘察**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；再改 `templates/agents-project.md`、`scripts/lib/agents-sections.mjs`、`scripts/lib/agents-defaults.mjs`、`scripts/compose-agents.mjs`、`scripts/review.mjs`、`scripts/handoff.mjs`、`scripts/lib/render.mjs`、`scripts/survey.mjs`、`scripts/lib/survey-ecosystem.mjs`，运行 `node scripts/compose-agents.mjs .` 同步本仓 `AGENTS.md`。
5. **正反双向夹具、故障注入与全量门禁**：更新 `scripts/dev/fixtures-engine-hardening.mjs` 大文件旧断言，新增 `scripts/dev/fixtures-onboarding-routing-rootfix.mjs` (new) 与 `scripts/dev/injections-data-onboarding-routing-rootfix.mjs` (new) 并注册进聚合入口，运行全量验证链路。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 已选：模板瘦身 + 单源流式扫描 + 内容信号判定 + 确定性环境分类 | 删除 `AGENTS.md` 与 `SKILL.md` 的重复细则、用 64KB 流式扫描替代白名单、用 frontmatter/diff 事实做确定性判断 | 从根因减少体量与分支数（Deletion Test），不放宽任何安全/预算阈值，且全文件保持 <= 800 行与 `SCC = 0` | 若未来模板需要脱离 `.agents/skills/` 离线独立承载全部 6 步参数说明，可考虑拆独立参考页 |
| 备选 A：直接把 `AGENTS_MAX_BYTES` 从 30KB 抬到 45KB | 调大 `tool-owned.mjs` 预算常量缓解存量仓挤压 | 治标不治本，反而让每个会话多付 15KB 无效上下文税，违背 Deletion Test | 永不建议通过抬预算替代去冗余 |
| 备选 B：把 `handoff.mjs` 的 `MAX_BYTES` 简单改成 4MB 全量 `readFileSync` | 调大单文件全量读入上限并保留 `isNonEngineeringLargeAsset` | 遇到 5MB 文件依然爆 `exit 3`，且大文本全量驻留内存+白名单仍存在漏扫盲区 | 若运行环境不支持同步 `readSync`（Node 18+ 均原生支持）才考虑退回 |
| 备选 C：在 `isLowRiskExcluded` 直接移除 `docs/tdd.md` 不看 diff | 任何对 `docs/TDD.md` 的修改一律判 `low` | 会导致篡改 `docs/TDD.md` 中的 `arch-rules:` 架构边界规则绕过审查，构成门禁弱化 | 不可选；必须通过 diff hunk 区分纯文本澄清与结构契约变更 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `templates/agents-project.md` | 修改 | 瘦身冗余流转细则，受管总字节压降 >= 25%，守住全部 preflight/injection 锚点 | 所有接入仓生成的 `AGENTS.md` |
| `AGENTS.md` | 修改 | 由 `compose-agents.mjs .` 按瘦身模板重新合成 | 本仓会话入口 |
| `scripts/lib/agents-sections.mjs` | 修改 | 新增导出 `hasIntentRoutingEntry` | `compose-agents.mjs`、`review.mjs` |
| `scripts/compose-agents.mjs` | 修改 | `--check` 校验已装 kit 时必须含意图路由入口 | 接入校验门禁 |
| `scripts/review.mjs` | 修改 | 新增 `agents.missing-intent-routing` 门禁；放开 `git-identity` 决策并降级零新提交只读场景 | 交付体检 `review.mjs` |
| `scripts/handoff.mjs` | 修改 | 删除 `isNonEngineeringLargeAsset`，实现 64KB 流式扫描 <= 16MB 文本并输出 `unscannedFiles` | `handoff.mjs --scan/--verify` |
| `kit/skills/lib/skill-discovery.mjs` | 修改 | 新增单源 `summarizeCustomSkills` | `agents-defaults.mjs`、`render.mjs`、`survey.mjs` |
| `scripts/lib/agents-defaults.mjs` | 修改 | `customSkillsBlock` 改为调用 `summarizeCustomSkills` | `compose-agents.mjs` |
| `scripts/lib/render.mjs` | 修改 | 修复摘要 `g.text` 错位；`customSkills`/`localSkills` >10 折叠摘要 | `survey.mjs` Markdown 报告 |
| `scripts/survey.mjs` | 修改 | `computeArtifactPlan` 自有技能明细改为复用 `summarizeCustomSkills` | `survey.mjs` 产物计划表 |
| `scripts/lib/survey-ecosystem.mjs` | 修改 | 过滤 `--watch` 交互测试脚本并优先选 `test:ci` / `test:unit` / `test:run` / `test:once` | Node 仓命令嗅探 |
| `kit/skills/dev-flow/scripts/flow.mjs` | 修改 | `booleanFlags` 与 `printHelp()` 注册 `worktree` | `flow.mjs start --case 1 --worktree` |
| `kit/skills/lib/evidence-substance.mjs` | 修改 | 新增 `isPureTextStructuralDocChange`、`diffTouchesTddStructuralContract`、`classifyEmpiricalEnvFailure`、`hasMissingNodeModulesForCmd`、`buildSafeReviewExecEnv` | `workflow-policy.mjs`、`review-empirical*.mjs` |
| `kit/skills/lib/workflow-policy.mjs` | 修改 | `determineWorkflowPolicy` 接入 `diffText` 放行纯文本 `docs/TDD.md` 澄清走 `low`（无 `diffText` 一律 fail-closed） | `flow-sandbox.mjs`、`flow-lifecycle*.mjs`、`review-empirical.mjs`、`review-locks.mjs` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs` | 修改 | 第 693 行 `determineWorkflowPolicy` 透传 `diffRawRes.diffText` | `flow.mjs next` / `verify` / `submit` 状态快照 |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 修改 | `assertSubmitOwnership` 对 `pendingClaim` 低风险直提回写 `opts.agent` 进 `implementerId`/`implementers[]` 并清零 `pendingClaim` | `flow.mjs submit` 防自审/自合闭环 |
| `kit/skills/dev-flow/scripts/flow-lifecycle.mjs` | 修改 | `handleSubmit` 透传 `submitDiffRes.diffText` 并在两处 `updateTaskLedger` 持久化 `claimedOnSubmit` | `flow.mjs submit` |
| `kit/skills/dev-flow/scripts/flow-merge-claim.mjs` | 修改 | `handleClaim` 本地/远端双路径清零 `pendingClaim: false`、登记 `implementers[]`，`sandboxMode === true` 时保持沙箱状态 | `flow.mjs claim` |
| `kit/skills/dev-flow/scripts/flow-sandbox.mjs` | 修改 | 无 `--agent` 建沙箱置 `pendingClaim: true`；`promote` 透传 `diffText`、保留 `Case 1 / low` 出口且未传 `--agent` 不回写伪实施者 | 沙箱双环与多代理认领 |
| `kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs` | 修改 | 收窄 `architecture-map.html` 重渲条件仅响应 `feature-map.json` 或代码/UI/Schema/清单/CI 变更 | `flow.mjs finalize` |
| `kit/skills/lib/exit-codes.mjs` | 修改 | `FACT_CODES` 注册 `BLOCKED_ENV_UNAVAILABLE` | `review-empirical.mjs` 与退出码表 |
| `kit/skills/dev-review/scripts/review-locks.mjs` | 修改 | 第 42 行与第 548 行 `determineWorkflowPolicy` 透传 `dRes.diffText` / `filesRes.diffText` | `review-pack.mjs record` 低风险免令牌与静态检查 |
| `kit/skills/dev-review/scripts/review-empirical-state.mjs` | 修改 | 缺 `node_modules` 前置短路不触发 `pnpm` 装包；环境缺失跳过 `escalateToBackend` | `review-pack.mjs check-empirical` |
| `kit/skills/dev-review/scripts/review-empirical.mjs` | 修改 | 透传 `diffText` 给 `determineWorkflowPolicy`；复用 `emitGateBlock` 切 `failCode` 返回 `BLOCKED_ENV_UNAVAILABLE` | `review-pack.mjs check-empirical` |
| `kit/skills/lib/doc-frontmatter.mjs` | 修改 | 删除 `STANDARD_FORGE_PLAN_NAME_RE` 纯文件名兜底 | `doc-plan.mjs audit`、`plan-index.mjs` |
| `kit/skills/dev-plan/scripts/doc-audit-helpers.mjs` | 修改 | 排除反引号裸单段目录字面量误判根路径 | `doc-plan.mjs audit` |
| `kit/skills/dev-review/scripts/review-gates.mjs` | 修改 | 收敛 `'docs/TDD.md'` 到 `resolveAuthoritativeTddPath` | `review-pack.mjs` 文档代码同步检查 |
| `kit/skills/lib/plan-index.mjs` | 修改 | 收敛 `'docs/TDD.md'` 到 `resolveAuthoritativeTddPath` | `indexPlanDocs` |
| `kit/skills/lib/doc-locator.mjs` | 修改 | 收敛 `'docs/TDD.md'` 到 `resolveAuthoritativeTddPath` | `doc-locate.mjs` 提示生成 |
| `kit/skills/dev-explore/scripts/repo-map-helpers.mjs` | 修改 | 收敛 `'docs/TDD.md'` 到 `resolveAuthoritativeTddPath` | `repo-map.mjs` 业务流文档扫描 |
| `kit/skills/dev-govern/scripts/govern-audit.mjs` | 修改 | 收敛 `'docs/TDD.md'` 到 `resolveAuthoritativeTddPath` | `govern-audit.mjs --changed --quiet` |
| `.agents/skills/**` | 同步 | 执行 `node scripts/equip.mjs .` 保持与 `kit/skills/` 字节一致 | 本仓本地技能套件 |
| `scripts/dev/fixtures-engine-hardening.mjs` | 修改 | 校准 270KB 大文件 `handoff` 夹具以验证流式实扫（0 残留 exit 0、内嵌标记 exit 1）与超限 exit 3 + 精确文件名 | `fixtures.mjs` |
| `scripts/dev/fixtures-onboarding-routing-rootfix.mjs` (new) | 新增 | 覆盖 C1–C11 全部正反双向行为断言 | `scripts/dev/fixtures.mjs` |
| `scripts/dev/injections-data-onboarding-routing-rootfix.mjs` (new) | 新增 | 覆盖五大核心门禁的故障注入复验用例 | `scripts/dev/verify-injections.mjs` |
| `scripts/dev/fixtures.mjs` | 修改 | 注册 `fixtures-onboarding-routing-rootfix.mjs` | 全量行为断言入口 |

- **对外可见的变化**：
  - `flow.mjs start` 新增布尔选项 `--worktree`；
  - `review.mjs` 新增缺失项 `agents.missing-intent-routing`，并对全角色开放 `git-identity` 取舍豁免；
  - `review-pack.mjs check-empirical` 新增阻断码 `BLOCKED_ENV_UNAVAILABLE`（退出码 3）；
  - `handoff.mjs --scan --json` 新增 `scanCoverage.streamScannedLarge` 与 `scanCoverage.unscannedFiles`。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`、运行 `node scripts/compose-agents.mjs .` 同步 `AGENTS.md`，并核对 `scripts/dev/gap-coverage.mjs`（若新增 gap/review ID）。

## 五、冻结的验收标准

- [x] C1: `templates/agents-project.md` 源模板总字节 `<= 14500 B`，常规有远端仓完整渲染后受管总字节 `<= 14500 B`（相比改造前 `~19500 B` 净降 `>= 25%`），本仓 `AGENTS.md` 经 `node scripts/compose-agents.mjs .` 同步后 `<= 19500 B` 且 `node scripts/compose-agents.mjs . --check` 退出码 `0`。
- [x] C2: 正反双向验证路由完整性与署名门禁：当 `.agents/skills/.pf-manifest.json` 存在而 `AGENTS.md`（手写或受管）既无 `<!-- project-forge: begin 意图路由 -->` 也无 `.agents/skills/` 路由入口时，`review.mjs` 必报 `agents.missing-intent-routing`（`level=missing`）且 `compose-agents.mjs --check` 返回 `1`；补入路由后双绿。有远端仓在 `AGENTS.md`「## 取舍」登记 `git-identity` 后 `git.identity.placeholder` 消解为 `ok`；已配置上游跟踪且零领先新提交的存量远端仓或 `clone-readonly` 降级为 `notice`，而刚加远端未首推（无 `upstream`）、无远端新建或存在待推提交的占位署名仍拦截 `missing`。
- [x] C3: 正反双向验证 `handoff.mjs` 流式大文件扫描：`isNonEngineeringLargeAsset` 已删除；包含 300KB 干净大 Markdown/YAML 的仓库执行 `handoff.mjs --verify` 返回 `0`（`truncated=false`, `streamScannedLarge >= 1`）；在 300KB 文本尾部 280KB 处埋入 `project-forge` 受管占位标记行时必被流式扫出并返回 `1`；超过 16MB 上限（或不可读）时返回 `3` 且 `scanCoverage.unscannedFiles` 与文本输出包含精确相对文件名。
- [x] C4: 正反双向验证 `survey` 渲染与脚本嗅探：`render.mjs` 执行摘要缺口行包含非空 `g.text` 正文（消除 `git.shallow` 缺口说明全空行）；含 320 个自有技能的仓运行 `survey` 渲染的 Markdown 总字节 `< 20 KB`（`render.mjs` 与 `survey.mjs` 均复用单源 `summarizeCustomSkills` 折叠）；`package.json` 的 `"test": "jest --watch"` 配合 `"test:ci": "jest --ci"` 时，`survey-ecosystem.mjs` 探测到 `test:ci` 而非交互式 `test`，无非交互备选时不误选 `--watch`。
- [x] C5: 验证 `flow.mjs start --case 1 --worktree` 被 `parseStandardCli` 与 `--help` 正确接受并创建隔离 worktree（不再报未知参数），且不传 `--worktree` 的 `Case 1` 仍保留原地微调行为。
- [x] C6: 正反双向验证纯 Markdown 澄清低风险通路与 `promote` 出口：提供 `diffText` 且仅修改 `docs/TDD.md` 纯文本段落（不触 `arch-rules:` / `Dev Profile` / `<!-- section:`）时，`determineWorkflowPolicy` 判定 `riskTier='low'`、`requiredGates=[]`；未传 `diffText`（一律 fail-closed）或修改 `docs/TDD.md` 中的 `arch-rules:` 行时均判定非低风险。沙箱内仅改纯文档后执行 `flow.mjs promote` 保留 `caseType=1` 且 `policy.riskTier='low'`；改源码时仍正常升 `Case 2/3/4`；6 处运行时调用方（`flow-sandbox.mjs`、`flow-lifecycle.mjs`、`flow-lifecycle-helpers.mjs`、`review-empirical.mjs`、`review-locks.mjs` 两处）均透传 `diffText`。
- [x] C7: 正反双向验证 `flow-lifecycle-finalize.mjs` 架构图零误污：在存在 `docs/feature-map.json` 与 `docs/architecture-map.html` 的仓中，仅修改 `README.md` 或 `docs/TDD.md` 后执行 `finalize` 绝不重渲或 `git add` `docs/architecture-map.html`；修改 `src/*.mjs` 或 `docs/feature-map.json` 时正常重渲更新。
- [x] C8: 正反双向验证环境缺失分类与 `pnpm` 零污染：当 `review-pack.mjs check-empirical` 遇命令缺失（`exit=127` / `not found` / `ENOENT`）或依赖缺失（`Cannot find module` / 缺 `node_modules`）时，返回 `BLOCKED_ENV_UNAVAILABLE`（`exit 3`）、`escalateToBackend` 调用次数为 `0` 且不写脏只读审查 worktree（始终注入 `PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false`）；当真实单测断言失败时仍按外环策略返回 `BLOCKED_EMPIRICAL_FAILED` 并正常触发分级升级。
- [x] C9: 正反双向验证多代理沙箱待认领态与防自审/自合闭环：主调度不传 `--agent` 执行 `flow.mjs start --sandbox` 时账本进入 `pendingClaim=true`（`implementerId=null, implementers=[]`）；在沙箱态执行 `flow.mjs claim --agent impl-worker` 清零 `pendingClaim`、登记 `implementers[]` 且不破坏 `sandbox-*` 状态；低风险免认领经 `promote`（不传 `--agent` 时不回写伪实施者）后 `submit --agent impl-worker` 同样回写 `implementerId`/`implementers[]` 并清零 `pendingClaim`，保证后续同人自审/自合被 `SELF_REVIEW_REJECTED`/`BLOCKED_SELF_MERGE` 拦截；`coordinator`/`reviewer` 代提仍被硬阻断，且已由 `impl-a` 认领后 `impl-b` 无 `--takeover` 提交仍被硬阻断。
- [x] C10: 正反双向验证存量文档零炸裂与裸目录去误报：`docs/specs/240101-legacy-api-spec.md` 无受管 frontmatter 时 `isManagedPlanDoc` 返回 `false` 且 `doc-plan.mjs audit .` 0 error；带受管 `kind: spec` 但内容残缺的文档仍返回 `true` 并被拦截。文档表格内含裸单段目录字面量如反引号 `internal/` 或 `pkg/` 时不报 `HALLUCINATED_PATH`，而不存在的两段路径如 `internal/nonexistent.go` 仍严格报 `HALLUCINATED_PATH`。
- [x] C11: 验证 5 处硬编码 `'docs/TDD.md'` 均已收敛至 `resolveAuthoritativeTddPath(repoRoot)`：在声明 `tdd-authority: ARCHITECTURE.md`（且无 `docs/TDD.md`）的仓中，`review-gates.mjs`、`plan-index.mjs`、`doc-locator.mjs`、`repo-map-helpers.mjs`、`govern-audit.mjs` 均正确解析并识别 `ARCHITECTURE.md`；在声明 `no-tdd` 的仓中不误检 `docs/TDD.md`。
- [x] C12: 全仓工程门禁全绿、零越界与架构红线守恒：未触碰任何并行 E10A 独占文件；全部改动 `.mjs` 文件严格 `<= 800` 行且 `SCC = 0`；以下全量验证命令退出码均为 `0`：
  - `node scripts/dev/preflight.mjs`
  - `node scripts/dev/gap-coverage.mjs`
  - `node scripts/dev/fixtures.mjs`
  - `node scripts/dev/verify-injections.mjs --jobs 4`
  - `node scripts/compose-agents.mjs . --check`
  - `node scripts/equip.mjs . --check`
  - `node scripts/review.mjs .`
  - `node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .`

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`（所有改造均在本地脚本、模板与受管套件层完成，无不可逆数据迁移或外部发布副作用）；回滚做法：在独立分支直接 `git revert <commit>`（合并前可丢弃分支或 `git reset`），并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .` 恢复本仓同步文件。
- **高风险路径**：`templates/agents-project.md`、`AGENTS.md`、`scripts/lib/`、`kit/skills/`（均在 `AGENTS.md` 高风险路径表中，改松会导致门禁静默失效，须独立审查 + 故障注入复验）。
- **故障注入预演**：复用 `scripts/dev/verify-injections.mjs` 与新增 `scripts/dev/injections-data-onboarding-routing-rootfix.mjs` (new)，注入以下 6 类破坏并验证夹具 100% 捕获：
  1. 关闭 `review.mjs` 的 `agents.missing-intent-routing` 检查，验证路由缺失不再被放行；
  2. 破坏 `handoff.mjs` 流式扫描大文件标记检测，验证 300KB 文件尾部残留被捕获；
  3. 放宽 `workflow-policy.mjs` 的 `diffTouchesTddStructuralContract` 使篡改 `arch-rules:` 落入 `low`，验证门禁拦截；
  4. 关闭 `review-empirical-state.mjs` 对 `env-missing-binary`/`env-missing-deps` 的 `escalateToBackend` 拦截，验证不误建高优单；
  5. 恢复 `doc-frontmatter.mjs` 纯文件名正则兜底，验证存量 `YYMMDD-*-spec.md` 不再误判受管；
  6. 在 5 处 TDD 收敛点中任选关键处退回硬编码 `'docs/TDD.md'`，验证 `tdd-authority` 断言失败。

## 澄清与补充记录

- Round 1 Critique 修订闭环（`crit-slice-e10b-r1`）：
  - 已吸收 F1：`determineWorkflowPolicy` 无 `diffText` 一律 fail-closed（守住 `fixtures-flow-state.mjs`），补全 `flow-lifecycle-helpers.mjs`、`review-locks.mjs`（2 处）共 6 处运行时调用方透传 `diffText`，并将 `isPureTextStructuralDocChange` 下沉 `evidence-substance.mjs`；
  - 已吸收 F2：补全 `flow-merge-claim.mjs`（本地/远端双路径清 `pendingClaim`、写 `implementers[]`、保活沙箱 `status`）、`flow-lifecycle-hooks.mjs` + `flow-lifecycle.mjs`（低风险直提回写 `implementerId`/`implementers[]` 防绕过自审/自合）与 `flow-sandbox.mjs`（`pendingClaim && !explicitPromoteActor` 不回写伪实施者、`promote --agent` 校验 `!isNonImplRoleActor`）；
  - 已吸收 F3：补录 `fixtures-flow-parallel.mjs` 第 439 行（`**提交纪律**：`）、第 351 行（`no-remote` 6 词）与 `fixtures-skills-hooks.mjs` 第 120 行（`{{KIT_ROUTING_ROWS}}`）锚点；
  - 已吸收 F4：`handoff.mjs` 明确使用 `node:string_decoder` `StringDecoder('utf8')` + 跨块残行缓冲 + EOF 尾行刷新；`review.mjs` 署名降级收紧结合 `Boolean(facts.git.upstream)`；`review-empirical.mjs` 复用 `emitGateBlock` 切 `failCode`、`doc-locator.mjs` 单行替换严守 `<= 800L`。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `PRD`/`Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：完成 C1–C12 全部落地：① `templates/agents-project.md` 瘦身至 14,078 B（本仓 `AGENTS.md` 同步至 19,492 B），补齐 `hasIntentRoutingEntry`、`compose-agents --check` 与 `review.mjs` `agents.missing-intent-routing` 硬门禁，全角色开放 `git-identity` 决策并按 `upstream`/`ahead=0`/`clone-readonly` 精准分级；② `handoff.mjs` 删除 `isNonEngineeringLargeAsset`，实现 64KB 分块 `StringDecoder` 流式扫描 <= 16MB 大文本并输出 `unscannedFiles`，`render.mjs` 补齐 `g.text`、`skill-discovery.mjs` 单源 `summarizeCustomSkills` 统一折叠海量自有技能、`survey-ecosystem.mjs` 过滤 `--watch` 交互测试脚本；③ 注册 `flow.mjs` `--worktree`，`evidence-substance.mjs` 下沉纯文本结构文档与环境缺失分类函数，`workflow-policy.mjs` 结合 `diffText` 放行纯文本 TDD 澄清（无 `diffText` fail-closed）并打通 6 处运行时透传，`flow-sandbox.mjs`/`flow-merge-claim.mjs`/`flow-lifecycle-hooks.mjs`/`flow-lifecycle.mjs` 完成 `pendingClaim` 与 3 出口 `ledgerPatch` 持久化闭环，`flow-lifecycle-finalize.mjs` 收窄架构图重渲边界，`review-empirical*.mjs` 注册 `BLOCKED_ENV_UNAVAILABLE` 并禁用 pnpm 隐式装包与误建高优单；④ `doc-frontmatter.mjs` 删除纯文件名兜底、`doc-audit-helpers.mjs` 排除裸单段目录字面量误报；⑤ 5 处硬编码 `docs/TDD.md` 全部收敛至 `resolveAuthoritativeTddPath`。
- **与草案的差异**：吸收 Round 2 审查提示，让 `assertSubmitOwnership` 返回 `ledgerPatch` 并在 `flow-lifecycle.mjs` `handleSubmit` 全部 3 处 `updateTaskLedger` 出口（`local-only` / `isGenericGit` / 远端 API）展开持久化；`handoff.mjs` 抽取共用 `inspectContentLine` 保持 779 行 <= 800 行；同步校准 4 处依赖旧 270KB 截断或无 frontmatter 文件名兜底的既有夹具。
- **关联同步文件**：`AGENTS.md`、`.agents/skills/**`、`docs/TDD.md`、`docs/architecture-map.html`、`scripts/dev/fixtures-onboarding-routing-rootfix.mjs`、`scripts/dev/injections-data-onboarding-routing-rootfix.mjs`。
