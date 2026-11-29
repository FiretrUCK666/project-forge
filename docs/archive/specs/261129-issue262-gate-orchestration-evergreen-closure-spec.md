---
kind: spec
title: 门禁漏洞修补、多会话沙箱编排闭环、多平台一致性与长青文档同步
status: implemented
tier: L3
created: 2026-11-29
updated: 2026-11-29
issue: 262
pr: 264
branch: feat/gate-orchestration-evergreen-closure
owner: plan-slice-b-gates
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-slice-b-r3, round=1, sha=83e01a85b79a)"
related_prd: null
related_todo: ../todo/261129-issue262-gate-orchestration-evergreen-closure-todo.md
high_risk_paths: [scripts/lib/, templates/, kit/, SKILL.md, .github/workflows/]
---

# 门禁漏洞修补、多会话沙箱编排闭环、多平台一致性与长青文档同步 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块重构、接口/契约变更或高风险改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / Issue / PR | `feat/gate-orchestration-evergreen-closure` / #262 / #264 |
| 负责人 / 内审状态 | plan-slice-b-gates / `passed` |
| 规划态 | `autonomous`（需求已由全仓与三仓盲测一手取证冻结） |
| 关联 PRD / Todo | 无总控 PRD（独立切片 B） / `docs/archive/todo/261129-issue262-gate-orchestration-evergreen-closure-todo.md` |

- **变更一句话**：修补高风险故障注入静默豁免、沙箱写域与并发雷达盲区、JSON 阻断输出断链、多平台分支保护/合并回告硬编码、路径/凭据/模板正则分裂、`AGENTS.md` 预算与 `handoff.mjs` 截断矛盾，并全量同步本仓长青文档、`docs/feature-map.json` 与验证基线。

## 系统变更全景

```mermaid
flowchart LR
  subgraph S1["门禁与编排"]
    G1["故障注入门禁"]
    G2["沙箱写域同步"]
    G3["并发雷达补盲"]
    G4["单源阻断输出"]
  end
  subgraph S2["平台与校验"]
    P1["多平台一致性"]
    P2["路径凭据单源"]
    P3["预算截断校准"]
  end
  subgraph S3["文档与自证"]
    D1["长青文档同步"]
    D2["正反回归夹具"]
  end
  G1 --> D2
  G2 --> G3
  G3 --> G4
  G4 --> D2
  P1 --> D2
  P2 --> P3
  P3 --> D1
  D1 --> D2
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/dev-review/scripts/review-empirical.mjs`、`kit/skills/dev-review/scripts/review-empirical-state.mjs`、`kit/skills/dev-review/scripts/review-locks.mjs`、`kit/skills/dev-review/SKILL.md`、`scripts/dev/fixtures-policy-axes.mjs`、`scripts/dev/injections-data-policy-axes.mjs` | 改造 | 单源收紧高风险故障注入豁免条件（同步 `review-empirical.mjs:141`、`review-locks.mjs:602` 与 `dev-review/SKILL.md:41`），将 `resolveFaultExemptReason` 与测试命令判定辅助下沉至 `review-empirical-state.mjs`，并同步 `fixtures-policy-axes.mjs:132-140` 与 `I973` |
| `kit/skills/lib/sandbox-scope.mjs`、`kit/skills/dev-flow/scripts/flow-sandbox.mjs`、`kit/skills/lib/workflow-policy-next.mjs`、`kit/skills/dev-flow/scripts/flow-next.mjs`、`kit/skills/dev-plan/scripts/doc-plan.mjs`、`kit/skills/lib/critique-rounds.mjs` | 改造 | 下沉 `collectTaskDeclaredScope` 与 `collectAllImplementerActors` 至 `sandbox-scope.mjs`；同步沙箱 `writeScope` 至 `scopeFiles` 双向读取、修正 Case 4 promote 与 `sandbox-needs-spec` 下一步、补齐完整实施者并集 `excludedReviewers` |
| `kit/skills/lib/concurrency-radar.mjs`、`kit/skills/dev-flow/scripts/flow.mjs` | 改造 | 兄弟 worktree 未提交/暂存/新增脏文件纳入并发雷达重叠检测；`flow.mjs:176-184` 在 `inspect` 文本模式透出并发雷达摘要 |
| `kit/skills/lib/cli.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-flow/scripts/flow-cleanup.mjs`、`kit/skills/dev-flow/scripts/flow-inspect.mjs`、`kit/skills/dev-flow/scripts/flow-sync.mjs`、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs`、`kit/skills/dev-govern/scripts/govern-state.mjs`、`kit/skills/dev-review/scripts/review-gates.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs`、`kit/skills/dev-review/scripts/review-pr.mjs` | 改造 | 新增单源 `emitBlockedOutput` 与 `formatNextStepLines` 修复 35+ 处 `--json` 空 stdout 与 8 处手写 `[NEXT STEP]`；修复 2 处 `prdGate` `--json` 污染与 `finalize` 归档误重渲 `architecture-map.html` |
| `kit/skills/lib/platform-registry.mjs`、`kit/skills/lib/platform.mjs`、`scripts/equip-ci.mjs`、`kit/skills/dev-flow/scripts/flow-batch.mjs` | 改造 | 对齐 `branchProtection` 能力声明与 `equip-ci.mjs --protect-branch` 降级行为；下沉 `resolveProviderHint` 至 `platform.mjs` 并为 6 处 `parseRemotesTopology` 透传 `providerHint`；消除 `flow-merge.mjs` 平台硬编码与 MR `!N` 误拼 `issue comment` |
| `kit/skills/lib/doc-facts.mjs`、`scripts/lib/claims.mjs`、`kit/skills/dev-govern/scripts/govern-docs.mjs`、`kit/skills/lib/credential-scan.mjs`、`kit/skills/dev-govern/scripts/govern-checks.mjs`、`scripts/lib/survey-workspace-secrets.mjs`、`kit/skills/lib/doc-substantive.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/lib/doc-templates.mjs`、`kit/skills/lib/intake-triage.mjs` | 改造 | 下沉单源路径/占位校验与 `stripDocFrontmatter` 消除双轨分裂与 `/m` 危险正则；扩展 `matchSecretContentLine(line, { contentText, relPath })` 并接入 `govern-checks.mjs:222` 与 `survey-workspace-secrets.mjs:33`；放行多行缩进 `本期不做` 列表 |
| `kit/skills/lib/tool-owned.mjs`、`scripts/lib/protocol.mjs`、`scripts/compose-agents.mjs`、`scripts/lib/agents-defaults.mjs`、`templates/agents-project.md`、`scripts/lib/survey-ecosystem.mjs`、`scripts/handoff.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/review.mjs`、`scripts/dev/fixtures-claims.mjs` | 改造 | 下沉受管区计量/排填原语至 `tool-owned.mjs` 供 `protocol.mjs` 与 `govern-docs.mjs:408-413` 单源共用，同步迁移 `fixtures-claims.mjs:411-415` 26000B 注入至 `意图路由`；压缩自有技能摘要、精简 `no-remote` 模板、零依赖 Node 省略 `npm install`、对齐 `--help`；修复 `handoff.mjs` 截断吞警与大仓非工程大文本豁免；归一等价包管命令并允许 `local-only` 取舍豁免占位署名 |
| `docs/TDD.md`、`references/remote-github.md`、`references/survey.md`、`SKILL.md`、`CONTRIBUTING.md`、`RELEASING.md`、`.github/workflows/release.yml`、`docs/feature-map.json` | 改造 | 全量同步真实状态路径、拆分模块清单、多平台表述、示例版本 `v7.0.0`、`feature-map.json` 计数与清除 10 条归档 `testRefs`、刷新 `verify-tools` 基线 |
| `scripts/dev/fixtures-gate-orchestration-closure.mjs` (new)、`scripts/dev/injections-data-gate-orchestration-closure.mjs` (new) | 新增 | 新增覆盖全部 8 项改造的正反双向行为夹具与故障注入用例（由 `scripts/dev/fixtures.mjs` 与 `scripts/dev/injections-data.mjs` 自动发现，不修改调度器） |

## 一、背景与边界声明

- **要改什么**：集中根治 `main @ 99a28ae` 全仓审计、三仓盲测（`dify`/`outline`/`frontend-app`）与真实双 Session 并发压测暴露出的 8 类高优先级工程缺陷，覆盖 `kit/skills/dev-review/`、`kit/skills/dev-flow/`、`kit/skills/dev-plan/`、`kit/skills/dev-govern/`、`kit/skills/lib/`、`scripts/`、`templates/`、长青文档与 `docs/feature-map.json`。
- **不改什么**：保持 `HostingProvider` 10 键 Schema、`TaskBackend` 17 项标准接口、四档退出码（`0/1/2/3/4`）语义、`v3` 技能清单 Schema、以及现有已通过的 `fixtures.mjs` 正反断言契约向后兼容；显式不触碰 `kit/skills/lib/workflow-policy.mjs`（795L）、`kit/skills/lib/docs.mjs`（791L）、`kit/skills/lib/ledger.mjs`（779L）、`scripts/dev/fixtures.mjs` 与 `scripts/dev/verify-injections.mjs`。
- **本期不做**：严禁触碰切片 A 负责的 `kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/static-evidence.mjs`、`kit/skills/lib/static-evidence-erd.mjs`、`kit/skills/lib/visual-router.mjs`、`kit/skills/lib/visual-layout-diagrams.mjs`、`kit/skills/lib/visual-layout-charts.mjs`、`kit/skills/lib/visual-layout.mjs`、`kit/skills/lib/static-gates-comment-hygiene.mjs`、`kit/skills/dev-explore/scripts/repo-map.mjs`、`kit/skills/dev-explore/scripts/repo-map-helpers.mjs` 与 `kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs`；不为非 GitHub 平台新增远程分支保护 REST 写端点；不清理 `.worktrees/` 下既有 22 个已合入历史 worktree（另行确认清理）。
- **复用既有模块**：复用 `kit/skills/lib/cli.mjs` 的 `resolveNextSteps`/`withNextSteps`/`printNextStep`、`kit/skills/lib/tool-owned.mjs` 的 `AGENTS_*` 预算常量、`kit/skills/lib/sandbox-scope.mjs` 的 `normalizeWriteScope`/`checkScopeListsOverlap`、`kit/skills/lib/ledger.mjs` 的 `collectImplementerHistory`、`kit/skills/lib/doc-frontmatter.mjs` 的 `parseDocFrontmatter`、`kit/skills/lib/skill-discovery.mjs` 的 `summarizeSkillDescription`、`kit/skills/lib/platform.mjs` 的 `parseRemotesTopology(raw, { providerHint })`、`kit/skills/lib/collab-render.mjs` 的变更引用格式与 `kit/skills/lib/concurrency-radar.mjs` 的 `formatConcurrencyRadarLines`。
- **架构基线关系**：严格遵循 `docs/TDD.md` 的四层单向依赖与 `arch-rules`（`kit/**` 绝不导入 `scripts/lib/**` 或 `scripts/dev/**`，跨 `kit/` 与 `scripts/lib/` 共享的路径占位/拆词原语下沉至 `kit/skills/lib/doc-facts.mjs`，受管区字节排填计量下沉至 `kit/skills/lib/tool-owned.mjs`，均由 `scripts/lib/` 单向导入）；遵守零第三方依赖、单文件 `<= 800` 行、`SCC = 0` 与 `scripts/dev/preflight-suite.mjs` 的 `MULTI_FORGE_CORE_RE` 平台锁定隔离规则（依据：`docs/TDD.md`）。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **高风险故障注入门禁校准与终审单源对齐（`kit/skills/dev-review/scripts/review-empirical.mjs:137-145,598-611` + `kit/skills/dev-review/scripts/review-empirical-state.mjs` + `kit/skills/dev-review/scripts/review-locks.mjs:602` + `kit/skills/dev-review/SKILL.md:41` + `scripts/dev/fixtures-policy-axes.mjs:132-140` + `scripts/dev/injections-data-policy-axes.mjs:29`）**
   - 在 `review-empirical-state.mjs`（723L）下沉两项单源辅助：① `hasRealTestCommandsInProfile(profile, autoCommands = [])`（检测 `full-test`/`merge-gate`/`quick-test` 非 `none` 命令或非空 `autoCommands`）；② `resolveFaultExemptReason({ isEmptyDiff, isLowRiskPureDoc, policyFaultRequired, smokeExplicitNone, hasTestableRuntimeChecks, runtimeTouched, smokeRequired })`（精确区分 `'empty-diff'`、`'low-risk-pure-doc'`、`'policy-fault-not-required'`、`'smoke-explicit-none-no-test-commands'`、`'no-runtime-files-touched'`）。
   - `review-empirical.mjs`（782L）在 `computeEmpiricalRequirements` 中计算 `hasTestableRuntimeChecks = Boolean(hasDevProfileTestCmds || autoCommands.length > 0)`，将 L141 `faultRequired` 改为：`!isEmptyDiff && !isLowRiskPureDoc && Boolean(policy.faultInjectionRequired) && (runtimeTouched || smokeRequired) && (!policy.smokeExplicitNone || hasTestableRuntimeChecks)`；L143 `businessFlowEmpiricalRequired` 保持 `!isEmptyDiff && !isLowRiskPureDoc && runtimeTouched && !policy.smokeExplicitNone`（避免无 `smoke-verify` 的仓库被强索 E2E 冒烟观察）；L606 直接消费 `requirements.faultExemptReason`，净增严格控制在 `<= 8` 行（保持 `<= 790L`），彻底消除对高风险变更误报 `'low-risk-no-runtime-checks'`。
   - **终审 `pass` 门禁同源对齐**：`kit/skills/dev-review/scripts/review-locks.mjs:602`（726L）在 `evaluatePassBlockers` 中将 `&& !isProfileExplicitNone(profile, 'smoke-verify')` 替换为 `&& (!isProfileExplicitNone(profile, 'smoke-verify') || hasRealTestCommandsInProfile(profile))`，消除 `check-empirical`/`--include-diff` 与 `record --verdict pass` 之间的双轨分裂；同步更新 `kit/skills/dev-review/SKILL.md:41` 措辞为“仅在 `high` / `one-way` / `Case >= 4`（`smoke-verify: none` 仅在全仓无真实测试命令时豁免）时强制”。
   - **既有夹具与故障注入锚点同步**：更新 `scripts/dev/fixtures-policy-axes.mjs:132-140` 将 `{ 'quick-test': ['node --test'], explicitNone: new Set(['smoke-verify']), caseType: 4 }` 改为断言 `faultRequired === true`，并补充「全无测试命令 + `smoke-verify: none`」场景断言 `faultRequired === false`；同步更新 `scripts/dev/injections-data-policy-axes.mjs:29`（`I973`）的 `from:` 以匹配新的 L141 行。

2. **沙箱写域、并发雷达与编排断裂闭环**
   - **沙箱写域同步与实施者并集单源下沉（`kit/skills/lib/sandbox-scope.mjs` 188L）**：
     - 在 `sandbox-scope.mjs` 新增两项单源导出：① `collectTaskDeclaredScope(task)`（聚合去重 `task.files`、`task.scopeFiles`、`task.writeScope`、`task.implementers[].writeScope`）；② `collectAllImplementerActors(ledger)`（聚合 `previousImplementers`、`implementers[].actor`、`claimedBy`、`agent`、`implementerId`，与 `flow-merge.mjs:481-486` 保持完全同源且不增加 `ledger.mjs` 779L 体积）。
     - `flow-sandbox.mjs:122,142-152,238-273` 在创建账本及复用沙箱登记实施者后，均将 `collectTaskDeclaredScope(ledger)` 回写至顶层 `ledger.scopeFiles`；`workflow-policy-next.mjs:141-145` 与 `flow-next.mjs:302` 均调用 `collectTaskDeclaredScope(t)` 并合并 `specSlice?.scopeFiles`，根治历史/新建沙箱 `missing-scope` 恒退化串行。
   - **Case 4 promote 与沙箱阻断守卫（`flow-sandbox.mjs:62-74,685-687`）**：
     - L685 将 `resolvedCase === 3` 修正为 `resolvedCase >= 3`，使 Case 4 晋升后的 `[NEXT STEP]` 指向 `flow.mjs finalize --task <id>` 而非跳过 `finalize` 直指 `verify`。
     - **保持 3 参签名守护 `I981`**：`guardSandboxPreSubmitOrFinalize(ledger, opts = {}, stage = 'submit')` 严格保持原有 3 参函数签名与首行守卫不变（零破坏 `scripts/dev/injections-data-sandbox-flow.mjs:11` `I981` 锚点），内部从 `opts.repoRoot` 读取仓库根并统一调用 `cli.mjs:emitBlockedOutput`（JSON 态传 `{ repoRoot: opts.repoRoot }`，文本态打印 `printNextStep`）；由 `flow-lifecycle-finalize.mjs:81`、`flow-lifecycle.mjs`、`flow-merge.mjs:347` 经 `opts` 透传 `{ ...opts, repoRoot: roots.mainRoot }`。
   - **`sandbox-needs-spec` 双向衔接（`doc-plan.mjs:661-668`、`workflow-policy-next.mjs:390-401`）**：
     - `doc-plan.mjs` `approve` 读取 `taskKey` 账本；若 `ledger?.sandboxMode === true || ledger?.status === 'sandbox-needs-spec'`，输出 `nextStep` 为 `node ".agents/skills/dev-flow/scripts/flow.mjs" promote --task <taskId> --spec "<res.file>"`。
     - `workflow-policy-next.mjs:390-401` 在 `t.status === 'sandbox-needs-spec'` 且 `t.pocStatus !== 'needs-tdd'` 时，检视 `t.specFile` 或工作区/主仓中关联 SPEC（经 `indexPlanDocs`）是否已 `approved === true || status === 'approved'`：已批则 `command` 输出 `node ".agents/skills/dev-flow/scripts/flow.mjs" promote --task ${t.taskId}`，未批则保留原规划/审计命令。
   - **完整实施者并集 `excludedReviewers`（`critique-rounds.mjs:44-59`、`flow-next.mjs:362,372`、`flow-merge.mjs:481-486`）**：
     - `critique-rounds.mjs`（785L）的 `collectExcludedReviewers(rounds, primaryActors)` 仅改 3 行支持数组或单值入参（保持 `<= 788L`）；`flow-next.mjs:362,372` 与 `flow-merge.mjs:481-486` 统一调用 `sandbox-scope.mjs:collectAllImplementerActors(selectedTask)`。
   - **并发雷达未提交脏文件补盲与 `flow inspect` 文本透出（`concurrency-radar.mjs`、`flow.mjs:176-184`）**：
     - `concurrency-radar.mjs` 新增只读同步探测 `collectWorktreeChangedFilesSync(worktreeAbs, baseSha)`：在兄弟 worktree 目录存在时，以短超时（`<= 1500ms`、带 `--no-optional-locks`、Fail-Soft）同步读取 `git status --porcelain -z`（覆盖 unstaged/staged/untracked）与可选 `git diff --name-only <baseSha>..HEAD`（忽略 `.worktrees/` 与 macOS 杂项），写入 `siblings[].changedFiles`。
     - 若当前调用方未显式传 `currentFiles`/`currentWriteScope` 且传入了 `currentWorkRoot`，亦以同源探测补充当前工作区实际脏/改文件；重叠判定以 `effectiveSibScope = union(sibScope, sibChangedFiles)` 与 `effectiveCurrentScope = union(currentScope, currentChangedFiles)` 求交集（复用 `checkScopeListsOverlap`），彻底消除未声明 `--write-scope` 并行改动时的 `hasOverlap: false` 假阴性。
     - `formatConcurrencyRadarLines(radar)` 在每个活跃兄弟任务摘要中透出 `writeScope` 或实际 `changedFiles` 数量/样例；`flow.mjs:176-184`（261L，`inspect` 文本输出）在 `data.concurrencyRadar` 含活跃兄弟或预警时直接输出雷达行（0 兄弟且无预警时静默），不增加 `flow-inspect.mjs`（793L）任何代码。

3. **JSON 输出纯净、单源 `emitBlockedOutput`、8 处 `[NEXT STEP]` 收敛与 `finalize` 防脏提交**
   - 在 `kit/skills/lib/cli.mjs`（502L）新增两项单源导出：
     - `formatNextStepLines(lines, opts)`：复用 `resolveNextSteps` 生成 `['', '[NEXT STEP]', ...rendered.map((l) => '  - ' + l)]`，替换 `govern-state.mjs:644`、`review-empirical-state.mjs:583,611`、`review-gates.mjs:755`、`review-pack.mjs:183,467,591`、`review-pr.mjs:136` 全部 8 处手写 `[NEXT STEP]`，统一获得缺失技能自动降级能力。
     - `emitBlockedOutput({ opts, code, reason, message, exitCode = EXIT.FACT, extra = {}, nextSteps = [], repoRoot = null })`：`opts?.json` 为真时只向 `stdout` 写合法单 JSON（含 `ok: false, blocked: true, code, reason, exitCode, ...extra`，有 `nextSteps` 时经 `withNextSteps` 注入），向 `stderr` 写单行可读原因，且**仅在 `!opts?.json && nextSteps.length > 0`** 时向 `stdout` 打印 `printNextStep`。
   - 修复 `flow-lifecycle-finalize.mjs:115-120` 与 `flow-lifecycle.mjs:119-124` 的 `prdGate` 阻断分支改用 `emitBlockedOutput`（彻底加 `else` 守卫杜绝 `--json` 污染）。
   - 将全部 35+ 处裸 `process.stderr.write('BLOCKED_...')` 阻断出口（`flow-merge.mjs`、`flow-lifecycle.mjs`、`flow-cleanup.mjs`、`flow-lifecycle-finalize.mjs`、`flow-inspect.mjs:272`、`flow-sync.mjs`、`flow-merge-claim.mjs`、`flow.mjs`、`flow-sandbox.mjs`）统一迁至 `emitBlockedOutput`，消除 `--json` 下 `stdout` 为空，并使 `flow-lifecycle.mjs`（793L）实现净减行、`flow-inspect.mjs`（793L）行数持平不增长。
   - **消除 `finalize` 归档误重渲（`flow-lifecycle-finalize.mjs:225-251`）**：将 `fmChanged` 判定从无条件 `existsSync(join(implRoot, ARCHITECTURE_MAP_REL)) || ...` 修正为仅当 `statusEntries` 或 `diffEntries` 触及 `FEATURE_MAP_REL` 或非归档代码/配置变更（排除纯 `docs/{prd,specs,todo,archive}/` 移动）且 `ARCHITECTURE_MAP_REL` 存在或 `FEATURE_MAP_REL` 变更时才调用 `renderArchitectureMapAsync(implRoot)`，消除归档后必多一次 post-finalize 脏提交。

4. **多平台与自建实例一致性**
   - **`branchProtection` 能力声明与 `equip-ci.mjs` 对齐**：
     - `kit/skills/lib/platform-registry.mjs:190,219,248,277` 将尚未提供自动化分支保护写 API 的非 GitHub 4 方言 `capabilities.branchProtection` 诚实设为 `false`（全仓 fixtures 仅断言 GitHub `true` 与 `generic-git` `false`，零回归），使 `survey.mjs:302-314` 与 `survey-questions.mjs:277-284` 不再对非 GitHub 平台放出必败的 `--protect-branch`。
     - `scripts/equip-ci.mjs:153-181` 增加 `providerId !== 'github'` 显式兜底：无论是否手工调用 `--protect-branch`，对非 GitHub 方言直接返回 `{ ok: true, status: 'SKIPPED_UNSUPPORTED', providerId, fallbackToHooks: true }` 与平台无关手工开关 A 清单 + `--with-hooks` 命令，绝不落入 `normalizeGitHubRepo` 误报 `"未解析到有效的 GitHub owner/repo"`。
   - **`flow-merge.mjs` 多平台回告修复（L289,294,641,649,744-746）**：
     - 按 `backend?.prRefPrefix ?? '#'` 动态派生前缀与标签（`!` -> `MR !N`，`#` -> `PR #N`），替换硬编码 `PR #${ledger.prNumber}`，并在 `mergeComments` 条目记录 `targetKind: 'pr' | 'issue'` 与 `number`。
     - L641 将 `"无直连 GitHub 凭据"` 改为平台无关 `"无直连远端托管平台 API 凭据（provider=${effectiveProviderId}）"`。
     - L744-746 区分 `targetKind`：仅 `issue` 输出 `flow.mjs issue comment --issue ${num}`；`pr` / `MR !N` 输出托管平台 PR/MR 补发提示，彻底避免对 `!N` MR 误拼 `issue comment --issue N`。
   - **6 处 `parseRemotesTopology` 补传 `providerHint`**：
     - 在 `kit/skills/lib/platform.mjs` 下沉单行辅助 `resolveProviderHint({ ledger, selectedTask, env })`（优先读取非 `'none'`/`'generic-git'` 的 `ledger?.providerId` / `selectedTask?.providerId` / `env.PF_PLATFORM_PROVIDER`），在 `flow-cleanup.mjs:403`、`flow-next.mjs:324`、`flow-merge.mjs:576`、`flow-lifecycle.mjs:622`、`flow-batch.mjs:337`、`flow-sync.mjs:48` 统一以 `{ providerHint }` 传入 `parseRemotesTopology`（不增加紧文件样板行数）。

5. **路径/凭据/文档校验单源收敛**
   - 在 `kit/skills/lib/doc-facts.mjs`（115L，仅依赖 `node:fs`/`node:path`/`kit/skills/lib/doc-facts-commands.mjs`，`SCC = 0`）下沉单源导出：`PLACEHOLDER_PATH_RE`（覆盖 `path/to/*`、`foo/bar/*`、`example/*`、`your-*`）、`OPTIONAL_PATH_PREFIX_RE`、`OPTIONAL_PATH_SUFFIX_RE`、`splitClaimWords(text)`（按 `/[\s,]+/` 拆分后对非 URL/非盘符 token 兼容中英文冒号 `[:：]` 拆词）与 `isPlaceholderRepoPath(raw)`。
   - `scripts/lib/claims.mjs`：单向导入上述原语替代 L243/L259 的 `split(/[\s,]+/)`，并在 L108 将 `'build'`, `'dist'`, `'coverage'`, `'node_modules'` 加入 `OPTIONAL_INFRA_DIRS`。
   - `kit/skills/dev-govern/scripts/govern-docs.mjs:74-128,441`：复用同源 `splitClaimWords`、`isPlaceholderRepoPath` 与可选语境正则；由 L441 直接将 L396 已解析的 `decisions` 透传给 `checkAgentsPathsAndRefs(repoRoot, agentsInfo.text, devProfile, defaultBranch, findings, decisions)`（不重复解析 `readDecisions`），当声明 `tdd-authority` 或 `no-tdd` 时豁免 `docs/TDD.md` 路径告警；识别 `## 取舍` / 非受管手写区占位示例不强迫修改用户手写 `AGENTS.md`。
   - `kit/skills/lib/credential-scan.mjs:15,44-83,104-115` + `kit/skills/dev-govern/scripts/govern-checks.mjs:222` + `scripts/lib/survey-workspace-secrets.mjs:33`：
     - 新增 `COLOCATED_TEST_FILE_RE = /\.(?:test|spec)\.[A-Za-z0-9]+$/i` 并合入 `isTestFixturePath(relPath)`；
     - `classifyEnvFixture` 放行无害 `.env.development`（当所有非注释行均为占位值或本地 `localhost`/`127.0.0.1` 且无真实秘钥时）；
     - 扩展 `matchSecretContentLine(line, { contentText, relPath } = {})` 可选上下文参数并内置 `isTruncatedPlaceholderPem(contentText, line, relPath)`（严格保留 L49 `if (pat.label === 'PEM private key block' && dynPem) continue` 独立行以守护 `I431` 故障注入锚点，且 `classifyEnvFixture` L70 同步透传 `{ contentText, relPath: norm }`）：当测试/并置单测文件或 `.env.test`/`.env.development` 中仅含 `-----BEGIN ... PRIVATE KEY-----` 头行、无 `-----END ... PRIVATE KEY-----` 且后续 base64 体不足 64 字节（如 16B `MIIEpAIBAAKCAQEA` mock 截断串）时豁免不标 `critical`，而真实多行完整私钥块或长密钥体继续 100% 强拦截；同步在 `govern-checks.mjs:222`（传 `{ contentText: info.text, relPath: f.rel }`）与 `survey-workspace-secrets.mjs:33`（传 `{ contentText: text, relPath: rec.rel }`）全链路透传上下文。
   - `kit/skills/lib/doc-substantive.mjs:253-280`：命中 `INLINE_CHECK_LABELS` 且同行尾部为空时，向前扫描下方连续缩进子项（缩进深于父行、非围栏内），将非空子项内容并入实质性检查；空缩进或占位桩子项仍报 `DOC_STUB_PLACEHOLDER`。
   - `kit/skills/lib/doc-frontmatter.mjs`：新增单源 `stripDocFrontmatter(text)`（调用首行锚定的 `parseDocFrontmatter`，仅剥除文件开头 `^---\n...\n---` 且先归一 `\r\n`）；替换 `doc-templates.mjs:236`、`intake-triage.mjs:415`、`govern-docs.mjs:368` 的 3 处手写正则，彻底移除危险 `/m`。

6. **`AGENTS.md` 预算、`handoff.mjs` 截断一致性与 `review-helpers` 校准**
   - **受管区计量单源下沉与 `I24` 守卫（`kit/skills/lib/tool-owned.mjs`、`scripts/lib/protocol.mjs:277-301`、`kit/skills/dev-govern/scripts/govern-docs.mjs:408-413`、`scripts/dev/fixtures-claims.mjs:411-415`）**：
     - 在 `kit/skills/lib/tool-owned.mjs`（81L，已持有 `AGENTS_*` 常量）下沉单源 `USER_FILL_REGION_IDS = Object.freeze(new Set(['项目定位', 'Dev Profile', '架构与关键不变量', '修改守则补充', '高风险路径', '改哪看哪', '取舍']))` 与 `measureAgentsManagedBreakdown(text)`（解析成对 `begin`/`end` 区间，排除 `customized` 与 `USER_FILL_REGION_IDS`，返回 `{ bytes, managedBytes, customBytes }`）。
     - `scripts/lib/protocol.mjs:277-301` 的 `measureAgentsBytes` 调用 `measureAgentsManagedBreakdown(raw)` 并**原样保留 `I24` 故障注入锚点语句 `const managedOversize = managedBytes > _AGENTS_MANAGED_MAX_BYTES`**；`warn` 仅在 `managedBytes >= 22528` 或（无自定义超长且 `bytes >= 24576 && managedBytes >= 20480`）触发，避免合理手写业务内容逼迫核心受管区标 `customized` 脱管。
     - `kit/skills/dev-govern/scripts/govern-docs.mjs:408-413` 删除第二套手写正则 `/<!--\s*project-forge:\s*begin...-->/g`，直接复用 `tool-owned.mjs:measureAgentsManagedBreakdown`，根治 `compose-agents`/`review` 与 `govern-audit` 预算判定分裂。
     - 同步更新 `scripts/dev/fixtures-claims.mjs:411-415`：将 26000B 受管区超限注入目标由用户填充节 `项目定位` 迁至纯工具受管节 `意图路由`（对齐 `scripts/dev/fixtures-flow-parallel.mjs:457`），确保 `fixtures-claims.mjs` 与 `injections-data-core.mjs:303-310`（`I24`）全绿。
   - `scripts/compose-agents.mjs:126`：修正 `--allow-custom-oversize` 帮助说明为 `"当受管区本身 <= 24KB（总长参考线 30KB）且超限源自项目自定义长文时放行刷新与校验"`。
   - `scripts/lib/agents-defaults.mjs:241-253`：`customSkillsBlock` 调用 `summarizeSkillDescription(detail, 120)` 将每个项目自有技能压缩为 1 行紧凑摘要。
   - `templates/agents-project.md:168-222`：精简 `no-remote` 条件块中重复的本地协作表述，降低无远端仓库的基准模板字节数。
   - `scripts/lib/survey-ecosystem.mjs:108-109`：Node 生态仅在 `package.json` 存在非空依赖字段（`dependencies`/`devDependencies`/`optionalDependencies`/`peerDependencies`/`workspaces`）或存在锁文件时生成 `s.commands.install`，零依赖 Node 仓省略 `npm install`。
   - `scripts/handoff.mjs:104-112,228-235,494-508`：
     - `toText(result)` 移除 `if (result.clean)` 提前 `return` 绕过截断提醒的漏洞：当 `result.clean && result.truncated` 时明确警告“未扫全（`truncated=true`），`--verify` 返回 3”，并输出跳过计数明细；
     - 对齐 `isNonEngineeringLargeAsset(rel)`（`:104-112` 现已豁免非 `.pf-manifest.json` 的 `.json` 与常见资源目录 `.json`/`.txt`/`.ya?ml`）的现状：首先显式前置保护 `isForgeOwnedPath(rel)`、`AGENTS.md`、`docs/**`、`references/**`、`.github/**`、`templates/**` 绝不豁免（确保 `scripts/dev/fixtures-engine-hardening.mjs:383` 的 `docs/` 超大文档夹具必报 `truncated=true` / EXIT 3 持续绿灯）；在此防线之下，将大仓既有非工程大文本（`openapi*.ya?ml`/`swagger*.ya?ml`、`*.generated.*` 以及静态/资源目录下其余非契约大文本）纳入 `skippedLargeAssets` 透明记录，消除大仓因无关巨文件导致 `--verify` 必败 EXIT 3。
   - `scripts/lib/review-helpers.mjs:235-246`：`collectStaleCommandsInfo` 新增等价目录标志归一（`pnpm -C <dir>` <-> `pnpm --dir <dir>` <-> `pnpm --dir=<dir>`、`npm --prefix <dir>` <-> `npm --prefix=<dir>`、`yarn --cwd <dir>`），消除等价写法误报 `agents.commands-stale`。
   - `scripts/review.mjs:110-123`：仅当 `facts.git.role === 'local-only'` 时为 `git.identity.placeholder` 附加 `decision: 'git-identity'`（无 `## 取舍` 表态时保持 `level === 'missing'` 不破坏 `fixtures-review.mjs:119-136`，有表态时允许纯本地豁免）；有远端角色保持原 `missing` 无豁免。

7. **本仓长青文档、功能地图与验证基线全量同步**
   - `docs/TDD.md`：更新 L122/L400 真实状态目录（`.worktrees/.state/tasks/`、`.worktrees/.state/govern-{baseline,loop}.json`、`<gitCommonDir>/project-forge-govern/signals.jsonl`）、L90/L109 补列 `kit/skills/lib/profile-sniffer-packages.mjs` 与 `scripts/lib/compose-agents-helpers.mjs`、L312 更新故障注入豁免语义。
   - `references/remote-github.md:5,43`、`references/survey.md:32`、`SKILL.md:33,52`：用平台锁定合规表述（不触犯 `FORBIDDEN_PLATFORM_RE`）替换过期“仅注册 github / github 与 generic-git 二元”说法，明确产品层注册表内置 5 方言适配器及 `generic-git` 降级边界；`CONTRIBUTING.md:163` 更新为反映 `MULTI_FORGE_CORE_RE` 隔离规则；`scripts/lib/protocol.mjs:351` 注释补充说明 `MULTI_FORGE_CORE_RE` 豁免。
   - `RELEASING.md:26,60` 与 `.github/workflows/release.yml:24,45`：示例标签由 `v6.0.0` / `6.0.0` 更新为 `v7.0.0` / `7.0.0`。
   - `docs/feature-map.json`：更新阻断码计数 `109 -> 127`、`artifactPlan` 计数 `13/十三 -> 15/十五`，移除全部 10 条 `docs/archive/specs/*.md` 残留 `testRefs`；执行 `verify-tools.mjs run --stale` 刷新 `equip/verify-equip-check` 基线，并执行 `equip.mjs .` 同步 `.agents/skills/`。

### 数据与状态变更

- 任务账本新增/回写兼容字段：`ledger.scopeFiles`（由沙箱 `implementers[].writeScope` 同步，旧账本缺省时由 `sandbox-scope.mjs:collectTaskDeclaredScope` 实时回退读取 `implementers[].writeScope`，零迁移脚本、100% 向后兼容）。
- 并发雷达输出 `siblings[]` 增补可选 `changedFiles: string[]` 字段，向后兼容现有 JSON 消费者。
- 仓外验证缓存 `<gitCommonDir>/project-forge-verify/cache.json` 中 `slots.main["verify-equip-check"]` 经 `verify-tools.mjs run --stale` 刷新为当前 HEAD 符号/树哈希基线。

### 异常、回退与安全边界

- **平台锁定红线（`MULTI_FORGE_CORE_RE`）**：`SKILL.md`、`references/*.md`、`templates/**` 及非平台内核 `.mjs` 严禁出现 `FORBIDDEN_PLATFORM_RE` 匹配词；多平台表述在产品层文档统一使用“多托管平台方言 / `HostingProvider` 注册表（详见 `kit/skills/lib/platform-registry.mjs`）”。
- **单文件 `<= 800` 行与紧文件精确防破线落点**：
  - 显式不触碰：`workflow-policy.mjs`（795L）、`docs.mjs`（791L）、`ledger.mjs`（779L）；
  - `review-empirical.mjs`（782L）：`resolveFaultExemptReason` 下沉至 `review-empirical-state.mjs`（723L），主文件净增 `<= 8L`；
  - `flow-lifecycle.mjs`（793L）：9 处裸阻断 + `prdGate` 迁移至 `cli.mjs:emitBlockedOutput` 实现净减行，`resolveProviderHint` 下沉至 `platform.mjs` 单行调用；
  - `flow-inspect.mjs`（793L）：仅 L272 1 处迁移 `emitBlockedOutput`（行数持平），`inspect` 并发雷达文本输出明确落在 `flow.mjs:176-184`（261L）；
  - `critique-rounds.mjs`（785L）：仅改 3 行支持数组入参（`<= 788L`）；`collectAllImplementerActors` 与 `collectTaskDeclaredScope` 均落 `sandbox-scope.mjs`（188L）；
  - `doc-plan.mjs`（775L）、`govern-docs.mjs`（758L）、`flow-merge.mjs`（754L）均经单源原语复用控制增量，确保改后全仓 `.mjs <= 800` 行、`SCC = 0`。
- **凭据扫描与截断检查不弱化（Fail-Closed）**：`credential-scan.mjs` 仅豁免满足严格前置条件的并置单测 mock 截断 PEM 与无害本地 `.env.development`，真实完整 PEM 私钥、真实 Token 与非测试路径 `.env` 在 `survey`/`review`/`govern-audit` 全链路保持 100% 拦截；`handoff.mjs` 对 `isForgeOwnedPath`/`AGENTS.md`/`docs/**`/`references/**`/`.github/**`/`templates/**` 超大文件严格触发 `truncated=true`（EXIT 3）。
- **并发雷达同步探测 Fail-Soft**：`collectWorktreeChangedFilesSync` 严格加 `--no-optional-locks` 与短超时（`<= 1500ms`），遇 unborn HEAD、detached HEAD、非 Git 目录、Windows 大小写路径或不存在的 worktree 静默降级返回 `[]`，永不抛错或锁 `.git/index.lock`。

### 实现顺序

1. **L1/L2 单源原语先行**：先在 `kit/skills/lib/` 落盘 `cli.mjs`（`emitBlockedOutput`、`formatNextStepLines`）、`tool-owned.mjs`（`USER_FILL_REGION_IDS`、`measureAgentsManagedBreakdown`）、`doc-frontmatter.mjs`（`stripDocFrontmatter`）、`doc-facts.mjs`（单源路径/冒号拆词/占位排除）、`sandbox-scope.mjs`（`collectTaskDeclaredScope`、`collectAllImplementerActors`）、`critique-rounds.mjs`、`concurrency-radar.mjs`、`credential-scan.mjs`、`doc-substantive.mjs`、`platform-registry.mjs`、`platform.mjs`（`resolveProviderHint`）。
2. **L4 技能脚本与 `scripts/` 接入**：改造 `review-empirical.mjs`、`review-empirical-state.mjs`、`review-locks.mjs`、`kit/skills/dev-review/SKILL.md`、`flow-sandbox.mjs`、`workflow-policy-next.mjs`、`flow-next.mjs`、`doc-plan.mjs`、`flow-lifecycle-finalize.mjs`、`flow-lifecycle.mjs`、`flow-merge.mjs`、`flow-cleanup.mjs`、`flow-inspect.mjs`、`flow-batch.mjs`、`flow-sync.mjs`、`flow-merge-claim.mjs`、`flow.mjs`、8 处 `[NEXT STEP]`、3 处 frontmatter 剥除、`govern-checks.mjs:222`、`survey-workspace-secrets.mjs:33`、`scripts/equip-ci.mjs`、`scripts/lib/claims.mjs`、`scripts/lib/protocol.mjs`、`scripts/compose-agents.mjs`、`scripts/lib/agents-defaults.mjs`、`templates/agents-project.md`、`scripts/lib/survey-ecosystem.mjs`、`scripts/handoff.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/review.mjs`。
3. **长青文档同步与套件装配**：更新 `docs/TDD.md`、`references/`、`SKILL.md`、`CONTRIBUTING.md`、`RELEASING.md`、`.github/workflows/release.yml`、`docs/feature-map.json`，运行 `node scripts/equip.mjs .` 与 `verify-tools.mjs run --stale`。
4. **正反回归测试与故障注入全量实证**：同步更新 `scripts/dev/fixtures-policy-axes.mjs:132-140`、`scripts/dev/injections-data-policy-axes.mjs:29`（`I973`）与 `scripts/dev/fixtures-claims.mjs:411-415`，新增 `scripts/dev/fixtures-gate-orchestration-closure.mjs` 与 `scripts/dev/injections-data-gate-orchestration-closure.mjs`，运行全套门禁验证全部绿灯。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 在 `platform-registry.mjs` 诚实声明非 GitHub `branchProtection: false` 并加固 `equip-ci.mjs`（已选） | 能力矩阵与实际实现的自动写 API 对齐，`equip-ci.mjs` 对非 GitHub 优雅降级为手工清单 + `--with-hooks` | 符合“没实现不宣称有能力”不变量，零假动作、不误导 S3 发出必败命令 | 当后续切片为 GitLab/Gitea 等真正实现并通过 E2E 实证各自的分支保护写 API 时，再逐个翻回 `true` |
| 为 4 个非 GitHub 平台临时补写未经真机实证的分支保护 REST API（备选） | 在 `platform-providers.mjs` 一次性盲写 4 套分支保护 API | 不同平台权限模型与版本差异大，无真机 E2E 易引入隐蔽 API 400/403 缺陷，且超出本切片聚焦范围 | 有对应平台真实测试账号与自动化 Live E2E 环境支撑时再按独立切片演进 |
| 在 `govern-docs.mjs` 直接 `import` `scripts/lib/claims.mjs` 或保留第二套 `managedBytes` 正则（备选） | 跨层反向导入或在 `govern-docs.mjs` 重复维护第二套正则 | 前者违反 `arch-rules`（`kit/** -> scripts/lib/**`），后者造成 `compose-agents` 绿而 `govern-audit` 报 `critical` 分裂 | 永不采用；共享原语必须下沉至 `kit/skills/lib/`（`doc-facts.mjs` 与 `tool-owned.mjs`） |
| 在 `review-empirical.mjs` 直接删除 `!policy.smokeExplicitNone` 而不区分是否有测试命令（备选） | 一刀切对所有高风险仓强制 `faultRequired: true` | 若目标仓 `Dev Profile` 4 项全为 `none`（纯文档/配置无测试命令），会令 `check-fault` 无可执行命令陷入死锁 | 仅在所有仓库都强制存在可执行测试命令时才可能成立 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/dev-review/scripts/review-empirical.mjs`、`kit/skills/dev-review/scripts/review-empirical-state.mjs`、`kit/skills/dev-review/scripts/review-locks.mjs`、`kit/skills/dev-review/SKILL.md`、`scripts/dev/fixtures-policy-axes.mjs`、`scripts/dev/injections-data-policy-axes.mjs` | 修改 | 单源修复 `faultRequired` 与 `evaluatePassBlockers`（`:602`）静默豁免，下沉 `hasRealTestCommandsInProfile`/`resolveFaultExemptReason` 至 `review-empirical-state.mjs`，收敛 `:583,611` `[NEXT STEP]`，同步 `dev-review/SKILL.md:41`、`fixtures-policy-axes.mjs:132-140` 与 `I973` | 高风险/Case 4 且 `smoke-verify: none` 仓库的独立审查与终审门禁 |
| `kit/skills/lib/sandbox-scope.mjs`、`kit/skills/dev-flow/scripts/flow-sandbox.mjs`、`kit/skills/lib/workflow-policy-next.mjs`、`kit/skills/dev-flow/scripts/flow-next.mjs`、`kit/skills/dev-plan/scripts/doc-plan.mjs`、`kit/skills/lib/critique-rounds.mjs` | 修改 | 下沉 `collectTaskDeclaredScope`/`collectAllImplementerActors` 至 `sandbox-scope.mjs`；沙箱写域同步与双向读取、Case 4 promote 指向 `finalize`、`sandbox-needs-spec` 衔接、`excludedReviewers` 完整实施者并集 | 沙箱双环调度、并行波次与换人审查 |
| `kit/skills/lib/concurrency-radar.mjs`、`kit/skills/dev-flow/scripts/flow.mjs` | 修改 | 兄弟 worktree 未提交/暂存/新增脏文件探测与重叠检测；`flow.mjs:176-184` `inspect` 文本输出雷达摘要 | 多会话并行开发与 `flow inspect` 调用方 |
| `kit/skills/lib/cli.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-flow/scripts/flow-cleanup.mjs`、`kit/skills/dev-flow/scripts/flow-inspect.mjs`、`kit/skills/dev-flow/scripts/flow-batch.mjs`、`kit/skills/dev-flow/scripts/flow-sync.mjs`、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs` | 修改 | 单源 `emitBlockedOutput`、`formatNextStepLines`、2 处 `prdGate` `--json` 守卫、`finalize` 归档防误重渲、6 处 `providerHint` 与 `flow-merge` 平台去硬编码 | 所有 `--json` 编排器、多平台合并与归档流 |
| `kit/skills/dev-govern/scripts/govern-state.mjs`、`kit/skills/dev-review/scripts/review-gates.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs`、`kit/skills/dev-review/scripts/review-pr.mjs` | 修改 | 收敛其余 6 处手写 `[NEXT STEP]`（加 `review-empirical-state.mjs` 共 8 处）至 `cli.mjs` 单源 | 未装全套技能仓库的降级提示一致性 |
| `kit/skills/lib/platform-registry.mjs`、`kit/skills/lib/platform.mjs`、`scripts/equip-ci.mjs` | 修改 | 对齐 `branchProtection` 能力声明与非 GitHub 优雅降级；下沉 `resolveProviderHint` | 非 GitHub/自建实例仓库 S1/S3 与 `--protect-branch` |
| `kit/skills/lib/doc-facts.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/lib/doc-templates.mjs`、`kit/skills/lib/intake-triage.mjs`、`kit/skills/lib/doc-substantive.mjs`、`kit/skills/lib/credential-scan.mjs`、`kit/skills/dev-govern/scripts/govern-docs.mjs`、`kit/skills/dev-govern/scripts/govern-checks.mjs`、`scripts/lib/survey-workspace-secrets.mjs`、`scripts/lib/claims.mjs` | 修改 | 路径/冒号拆词/占位单源、`govern-docs.mjs:441` 透传 `decisions`、3 处 `/m` 正则收敛 `stripDocFrontmatter`、凭据扫描 `matchSecretContentLine(line, { contentText, relPath })` 全链路透传与多行 `本期不做` 放行 | `survey.mjs`、`review.mjs`、`govern-audit.mjs`、`doc-plan.mjs` 与存量项目接入 |
| `kit/skills/lib/tool-owned.mjs`、`scripts/lib/protocol.mjs`、`scripts/compose-agents.mjs`、`scripts/lib/agents-defaults.mjs`、`templates/agents-project.md`、`scripts/lib/survey-ecosystem.mjs`、`scripts/handoff.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/review.mjs`、`scripts/dev/fixtures-claims.mjs` | 修改 | 受管区排填计量下沉 `tool-owned.mjs`（保 `protocol.mjs` `I24` 锚点并删 `govern-docs.mjs` 重复正则）、`fixtures-claims.mjs:411-415` 迁注入至 `意图路由`、模板瘦身、零依赖省略 `npm install`、`handoff` 截断一致性与非工程大文本豁免、`pnpm -C`/`--dir` 归一与 `local-only` 占位署名取舍豁免 | 存量/大仓/纯本地项目的接入、体检与交棒 |
| `docs/TDD.md`、`references/remote-github.md`、`references/survey.md`、`SKILL.md`、`CONTRIBUTING.md`、`RELEASING.md`、`.github/workflows/release.yml`、`docs/feature-map.json`、`.agents/skills/**` | 修改 | 长青文档与计数同步、清除 10 条归档 `testRefs`、`equip.mjs .` 镜像同步与 `verify-tools` 基线刷新 | 本仓维护者、AI 会话与自举门禁 |
| `scripts/dev/fixtures-gate-orchestration-closure.mjs` (new)、`scripts/dev/injections-data-gate-orchestration-closure.mjs` (new) | 新增 | 全量正反回归行为断言与高风险故障注入验证（自动发现加载） | 本仓 CI 与门禁回归保护 |

- **对外可见的变化**：`flow.mjs` 系列 35+ 处阻断在 `--json` 下均向 `stdout` 输出标准 `{ ok: false, blocked: true, code, reason, exitCode }` JSON；`flow.mjs inspect` 文本输出在多任务并行时追加并发雷达摘要；`compose-agents.mjs` 与 `govern-audit.mjs` 的 `managedBytes` 统一仅统计纯工具托管区间；`handoff.mjs --scan` 在 `clean && truncated` 时显式打印未扫全提醒；`review.mjs` 支持 `local-only` 通过 `## 取舍` 的 `git-identity` 豁免占位署名。
- **需要同步改的地方**：修改 `kit/skills/**` 后必须执行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；修改 `templates/agents-project.md` 后必须核验 `node scripts/compose-agents.mjs . --check`；修改 `docs/feature-map.json` 后须核验 `verify-tools.mjs render . --check` 与 `verify-tools.mjs audit .`。

## 五、冻结的验收标准

- [x] C1: `review-empirical.mjs:141` 与 `review-locks.mjs:602`（终审 `evaluatePassBlockers`）单源复用 `review-empirical-state.mjs:hasRealTestCommandsInProfile`，在 `policy.faultInjectionRequired === true` 且 `smoke-verify: none` 但存在真实测试命令（`full-test`/`merge-gate`/`quick-test`）时必判 `faultRequired: true` 且终审阻断未闭环故障注入（同步更新 `kit/skills/dev-review/SKILL.md:41`、`fixtures-policy-axes.mjs:132-140` 与 `injections-data-policy-axes.mjs:29` `I973`）；全无测试命令或低风险豁免时由 `resolveFaultExemptReason` 输出精确 `reason` 而非 `'low-risk-no-runtime-checks'`。
- [x] C2: 沙箱 `start --sandbox --write-scope` 创建与复用均同步顶层 `scopeFiles`，`workflow-policy-next.mjs` 与 `flow-next.mjs` 经 `sandbox-scope.mjs:collectTaskDeclaredScope` 双向读取使不重叠双沙箱在 `flow next` 不再退化 `missing-scope` 串行；Case 4 沙箱 `promote` `[NEXT STEP]` 指向 `finalize` 且 `guardSandboxPreSubmitOrFinalize(ledger, opts = {}, stage = 'submit')` 保持 3 参签名守护 `I981` 并经 `opts.repoRoot` 补齐 `printNextStep` 与 `{ repoRoot }`；已批 SPEC 的 `sandbox-needs-spec` 在 `doc-plan approve` 与 `flow next/status` 均指向 `flow.mjs promote --task <id>`；`flow-next.mjs` 与 `flow-merge.mjs` 共用 `sandbox-scope.mjs:collectAllImplementerActors` 计算完整实施者并集（含 `previousImplementers`/`implementers[]`/`claimedBy`/`agent`）。
- [x] C3: `concurrency-radar.mjs` 将未声明 `--write-scope` 兄弟 worktree 的 unstaged/staged/untracked 脏改动与已提交改动纳入 `siblings[].changedFiles` 及重叠计算（存在重叠时返回 `hasOverlap: true` 与 `WARN_CONCURRENT_SCOPE_OVERLAP`，无重叠返回 `hasOverlap: false`）；`flow.mjs:176-184` `inspect` 文本模式在存在活跃兄弟或重叠预警时清晰输出并发雷达摘要，0 兄弟时保持静默。
- [x] C4: `flow-lifecycle-finalize.mjs` 与 `flow-lifecycle.mjs` 的 `prdGate` 阻断在 `--json` 下 `stdout` 可直接 `JSON.parse` 零污染；35+ 处 `BLOCKED_*` 阻断统一经 `cli.mjs:emitBlockedOutput` 在 `--json` 下输出合法阻断 JSON；8 处手写 `[NEXT STEP]` 全部收敛至 `cli.mjs` 单源支持缺失技能降级；纯归档执行 `flow.mjs finalize` 不再无故重渲 `docs/architecture-map.html` 制造 post-finalize 脏提交。
- [x] C5: `platform-registry.mjs` 与 `scripts/equip-ci.mjs --protect-branch` 对齐，对非 GitHub 4 方言返回 `SKIPPED_UNSUPPORTED`（附平台无关开关 A 与 `--with-hooks` 指引）绝不误报 `"未解析到有效的 GitHub owner/repo"`；`flow-merge.mjs` 消除 GitHub / `PR #N` 硬编码且对 `!N` MR 未发出回告不再误拼 `issue comment --issue N`；6 处 `parseRemotesTopology`（`flow-cleanup`/`flow-next`/`flow-merge`/`flow-lifecycle`/`flow-batch`/`flow-sync`）经 `platform.mjs:resolveProviderHint` 全部透传 `providerHint` 使自建实例不误判 `generic-git`。
- [x] C6: `claims.mjs` 支持中英文冒号拆词且 `OPTIONAL_INFRA_DIRS` 纳入 `build`/`dist`/`coverage`/`node_modules`；`govern-docs.mjs` 与 `claims.mjs` 复用 `kit/skills/lib/doc-facts.mjs` 单源占位路径排除与可选/`tdd-authority` 豁免（`:441` 直接透传 `:396` `decisions`）不再逼改手写 `AGENTS.md`；`credential-scan.mjs` 识别并置单测 `*.test.*`/`*.spec.*`、豁免无害 `.env.development` 与截断占位 PEM，并由 `govern-checks.mjs:222` 与 `survey-workspace-secrets.mjs:33` 透传 `{ contentText, relPath }` 全链路生效（真实完整 PEM 私钥与真凭据仍 100% 拦截）；`doc-substantive.mjs` 放行 `- **本期不做**：` 下方合法多行缩进子列表；`doc-templates.mjs`、`intake-triage.mjs`、`govern-docs.mjs` 3 处删除 `/m` 正则并统一收敛至 `doc-frontmatter.mjs:stripDocFrontmatter`。
- [x] C7: `tool-owned.mjs:measureAgentsManagedBreakdown` 单源排填计量供 `protocol.mjs`（保留 `I24` 锚点）与 `govern-docs.mjs:408-413` 共用，同步迁 `fixtures-claims.mjs:411-415` 26000B 注入至 `意图路由`；`agents-defaults.mjs` 压缩自有技能为单行摘要，`templates/agents-project.md` 精简 `no-remote` 冗余段，`survey-ecosystem.mjs` 零依赖 Node 仓省略 `npm install`，`compose-agents.mjs --help` 统一 24KB/30KB 说明；`handoff.mjs --scan` 在 `clean && truncated` 时不吞截断警告、对齐现有 `isNonEngineeringLargeAsset` 增补大仓非工程大文本豁免并保护 `isForgeOwnedPath`/`docs/**`（确保 `fixtures-engine-hardening.mjs:383` EXIT 3 绿灯）；`review-helpers.mjs` 归一 `pnpm -C`/`--dir` 等价命令，`review.mjs` 允许 `local-only` 在 `## 取舍` 豁免占位署名（无表态或有远端仍拦截）。
- [x] C8: 全量同步 `docs/TDD.md`、`references/remote-github.md`、`references/survey.md`、`SKILL.md`、`CONTRIBUTING.md`、`RELEASING.md`、`.github/workflows/release.yml`、`scripts/lib/protocol.mjs` 与 `docs/feature-map.json`（127 阻断码 / 15 项 `artifactPlan` / 清除 10 条归档 `testRefs`）并刷新 `verify-tools.mjs run --stale` 基线；全量运行 `preflight`、`gap-coverage`、`fixtures`、`verify-injections --jobs 4`、`equip --check`、`compose-agents --check`、`review`、`sync-toc --check`、`verify-tools audit`、`govern-audit audit/reconcile` 与 `edit-gate --final` 全部通过，且全仓 `.mjs <= 800` 行、`SCC = 0`、零第三方依赖、与切片 A 零源码文件重叠。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`one-way`（涉及 `kit/`、`scripts/lib/`、`templates/`、`SKILL.md`、`.github/workflows/` 等高风险门禁与分发契约）；未合入前可直接丢弃 `.worktrees/impl-gate-orchestration-evergreen-closure` 分支，已合入后通过单一 `git revert` 反向提交恢复，并重跑 `node scripts/equip.mjs .` 与 `node scripts/dev/preflight.mjs` 核验复原。
- **高风险路径**：`kit/`、`scripts/lib/`、`templates/`、`SKILL.md`、`.github/workflows/`（全部位于 `AGENTS.md` 声明的 `high-risk` 列表，实施完成与合入前均须经过独立审查与故障注入验证）。
- **故障注入预演**：新增 `scripts/dev/injections-data-gate-orchestration-closure.mjs`（由 `scripts/dev/injections-data.mjs` 自动发现供 `scripts/dev/verify-injections.mjs` 执行），至少注入 4 类退化故障验证门禁必红：① 在 `review-empirical.mjs` 恢复 `&& !policy.smokeExplicitNone` 验证高风险故障注入夹具必红；② 在 `cli.mjs:emitBlockedOutput` 跳过 `--json` 输出验证编排 JSON 夹具必红；③ 在 `concurrency-radar.mjs` 移除未提交脏文件探测验证并发雷达重叠夹具必红；④ 在 `doc-templates.mjs` 恢复 `/m` 正则或 `credential-scan.mjs` 放行真实完整 PEM 私钥验证正反安全夹具必红（并保留 `I24` 在 `protocol.mjs` 的原有锚点持续必红）。

## 澄清与补充记录

- 已确认（来自 `#1296`/`#1298`/`#1301`/`#1302`/`#1304`/`#1305` 一手取证）：将双 Session 并发压测暴露的 `concurrency-radar.mjs` 未提交脏文件假阴性与 `flow inspect` 文本透出并发雷达摘要一并纳入本切片（C3），并与切片 A 保持严格零源码文件重叠。
- 已确认（Round 1 独立 Critique `#1310`/`#1311` 闭环）：完成 5 项 Must-Fix 全量收敛——下沉受管区计量至 `tool-owned.mjs` 供 `protocol.mjs` 与 `govern-docs.mjs` 单源共用并同步迁移 `fixtures-claims.mjs:411-415` 守护 `I24`；将 `govern-checks.mjs:222` 与 `survey-workspace-secrets.mjs:33` 纳入 `matchSecretContentLine` 上下文透传并由 `govern-docs.mjs:441` 透传 `decisions`；明确紧文件 800L 精确落点（`collectAllImplementerActors` 落 `sandbox-scope.mjs`、`resolveFaultExemptReason` 落 `review-empirical-state.mjs`、不碰 `workflow-policy.mjs`/`docs.mjs`/`ledger.mjs`）；修正 Todo 验证命令并移除自动发现调度器；对齐 `handoff.mjs:104-112` 现状并守护 `fixtures-engine-hardening.mjs:383`。
- 已确认（Round 2 独立 Critique `#1318`/`#1319` 闭环）：将 `kit/skills/dev-review/scripts/review-locks.mjs:602`、`kit/skills/dev-review/SKILL.md:41`、`scripts/dev/fixtures-policy-axes.mjs:132-140` 与 `scripts/dev/injections-data-policy-axes.mjs:29`（`I973`）纳入改动清单与 C1 单源对齐；保持 `guardSandboxPreSubmitOrFinalize(ledger, opts = {}, stage = 'submit')` 3 参签名经 `opts.repoRoot` 透传以守护 `I981`；明示 `credential-scan.mjs` `classifyEnvFixture` L70 透传上下文并保留 L49 独立行守护 `I431`。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `PRD`/`Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：完整落地 C1–C8 全部工程修补与多平台协同评论收口（① 高风险故障注入门禁与终审单源对齐；② 沙箱写域同步、`sandbox-needs-spec` 双向衔接与全量实施者并集；③ 并发雷达脏文件探测 + 纯 Node `diffCommitTreesFast` 零子进程提交树差分保证 `flow inspect` +27% 延迟余量与文本透出；④ 单源 `emitBlockedOutput` / `formatNextStepLines` 与 `finalize` 防误重渲；⑤ 多平台 `branchProtection`/`flow-merge`/`providerHint` 一致性，及协同评论单源 `formatLinkedChangeLine` 统一 `关联 PR` / `关联 MR` 独立行与 `buildSubmitComments` 三分支 `artBlock` 实证对等；⑥ 路径/凭据/模板/Frontmatter 单源化；⑦ `AGENTS.md` 受管区排填计量、`skill-discovery.mjs` `summarizeSkillDescription(desc, maxLen)` 单行压缩、`handoff` 截断一致性与 `review` 校准；⑧ 全量长青文档、`docs/feature-map.json`、`docs/architecture-map.html` 与 `.agents/skills/` 同步）。
- **与草案的差异**：1) 将 35+ 处裸 `BLOCKED_*` 迁移至 `emitBlockedOutput` 时，一并在 `kit/skills/lib/exit-codes.mjs` 登记 5 个历史阻断码（`BLOCKED_CRITERIA_DRIFT`、`BLOCKED_GENERATED_BODY_HAS_SINGLE_PRODUCER`、`BLOCKED_CLONE_READONLY`、`BLOCKED_FORK_REMOTE_LOCK`、`BLOCKED_SMOKE_VERIFY_UNCONFIGURED`），阻断码总数相应由 127 更新为 132 并同步至 `docs/feature-map.json`；2) 按协作者实测反馈（board #1326），同期在 `collab-render.mjs`、`doc-comments.mjs`、`review-comment-render.mjs`、`flow-lifecycle.mjs` 完成 `关联 PR` / `关联 MR` 独立行统一与首提/同轮 HEAD 更新 `artBlock` 补齐；3) `concurrency-radar.mjs` 新增纯 Node `diffCommitTreesFast` 与 `flow-inspect.mjs` 复用已采状态列表，确保高并发多工作树下 `bench.mjs` 延迟预算稳定绿灯；4) `fixtures-conv-s1-merge.mjs` 补齐真实两阶段故障注入突变以匹配 C1 收紧后的门禁契约。
- **关联同步文件**：`.agents/skills/**`（`equip.mjs .` 185 文件一致）、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`（170,005 B）、`references/remote-github.md`、`references/survey.md`、`SKILL.md`、`CONTRIBUTING.md`、`RELEASING.md`、`.github/workflows/release.yml`、`scripts/dev/fixtures-gate-orchestration-closure.mjs`、`scripts/dev/injections-data-gate-orchestration-closure.mjs`。
