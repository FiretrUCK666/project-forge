---
kind: todo
title: 门禁漏洞修补、多会话沙箱编排闭环、多平台一致性与长青文档同步
status: done
created: 2026-11-29
updated: 2026-11-29
issue: 262
pr: null
branch: feat/gate-orchestration-evergreen-closure
owner: plan-slice-b-gates
plan_mode: autonomous
approved: false
done_at: 2026-11-29
task_id: gate-orchestration-evergreen-closure
planned_at: 99a28ae7d8b89d28f0f05bc0cfbc0386ce591883
related_prd: null
related_spec: ../specs/261129-issue262-gate-orchestration-evergreen-closure-spec.md
---

# 门禁漏洞修补、多会话沙箱编排闭环、多平台一致性与长青文档同步

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / 基线 | `feat/gate-orchestration-evergreen-closure` @ `99a28ae` |
| 任务编号 | `gate-orchestration-evergreen-closure` |
| 负责人 / 审批 | plan-slice-b-gates / `false` |
| 规划态 | `autonomous`（需求已由全仓审计、三仓盲测与并发压测取证冻结） |
| 关联 Issue / PR / SPEC | #262 / 未关联 / `docs/archive/specs/261129-issue262-gate-orchestration-evergreen-closure-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与对应分支最新提交。

## 任务范围与验证基准

- **影响路径**：`kit/skills/dev-review/scripts/review-empirical.mjs`、`kit/skills/dev-review/scripts/review-empirical-state.mjs`、`kit/skills/dev-review/scripts/review-locks.mjs`、`kit/skills/dev-review/SKILL.md`、`kit/skills/dev-review/scripts/review-gates.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs`、`kit/skills/dev-review/scripts/review-pr.mjs`、`kit/skills/dev-flow/scripts/flow-sandbox.mjs`、`kit/skills/dev-flow/scripts/flow-next.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-flow/scripts/flow-cleanup.mjs`、`kit/skills/dev-flow/scripts/flow-inspect.mjs`、`kit/skills/dev-flow/scripts/flow-batch.mjs`、`kit/skills/dev-flow/scripts/flow-sync.mjs`、`kit/skills/dev-flow/scripts/flow-merge-claim.mjs`、`kit/skills/dev-flow/scripts/flow.mjs`、`kit/skills/dev-plan/scripts/doc-plan.mjs`、`kit/skills/dev-govern/scripts/govern-docs.mjs`、`kit/skills/dev-govern/scripts/govern-checks.mjs`、`kit/skills/dev-govern/scripts/govern-state.mjs`、`kit/skills/lib/cli.mjs`、`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/concurrency-radar.mjs`、`kit/skills/lib/workflow-policy-next.mjs`、`kit/skills/lib/sandbox-scope.mjs`、`kit/skills/lib/critique-rounds.mjs`、`kit/skills/lib/platform-registry.mjs`、`kit/skills/lib/platform.mjs`、`kit/skills/lib/doc-facts.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/lib/doc-templates.mjs`、`kit/skills/lib/intake-triage.mjs`、`kit/skills/lib/doc-substantive.mjs`、`kit/skills/lib/credential-scan.mjs`、`scripts/equip-ci.mjs`、`scripts/lib/claims.mjs`、`scripts/lib/survey-workspace-secrets.mjs`、`scripts/lib/protocol.mjs`、`scripts/compose-agents.mjs`、`scripts/lib/agents-defaults.mjs`、`templates/agents-project.md`、`scripts/lib/survey-ecosystem.mjs`、`scripts/handoff.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/review.mjs`、`scripts/dev/fixtures-policy-axes.mjs`、`scripts/dev/injections-data-policy-axes.mjs`、`scripts/dev/fixtures-claims.mjs`、`docs/TDD.md`、`references/remote-github.md`、`references/survey.md`、`SKILL.md`、`CONTRIBUTING.md`、`RELEASING.md`、`.github/workflows/release.yml`、`docs/feature-map.json`、`scripts/dev/fixtures-gate-orchestration-closure.mjs` (new)、`scripts/dev/injections-data-gate-orchestration-closure.mjs` (new)
- **复用既有模块**：`kit/skills/lib/cli.mjs`（`resolveNextSteps`/`withNextSteps`/`printNextStep`）、`kit/skills/lib/tool-owned.mjs`（`AGENTS_*` 预算常量）、`kit/skills/lib/sandbox-scope.mjs`（`normalizeWriteScope`/`checkScopeListsOverlap`）、`kit/skills/lib/ledger.mjs`（`collectImplementerHistory`）、`kit/skills/lib/doc-frontmatter.mjs`（`parseDocFrontmatter`）、`kit/skills/lib/skill-discovery.mjs`（`summarizeSkillDescription`）、`kit/skills/lib/platform.mjs`（`parseRemotesTopology`）、`kit/skills/lib/concurrency-radar.mjs`（`formatConcurrencyRadarLines`）
- **本期不做**：不触碰切片 A 负责的 `kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/static-evidence*.mjs`、`kit/skills/lib/visual-*.mjs`、`kit/skills/lib/static-gates-comment-hygiene.mjs`、`kit/skills/dev-explore/scripts/repo-map*.mjs` 与 `kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs`；不触碰紧文件 `kit/skills/lib/workflow-policy.mjs`、`kit/skills/lib/docs.mjs`、`kit/skills/lib/ledger.mjs` 及自动发现调度器 `scripts/dev/fixtures.mjs`、`scripts/dev/verify-injections.mjs`；不为非 GitHub 平台新增远程分支保护 REST 写端点；不清理 `.worktrees/` 既有 22 个已合入历史工作树。
- **门型与回滚路径**：one-way（触及 `kit/`、`scripts/lib/`、`templates/`、`SKILL.md`、`.github/workflows/` 等高风险门禁路径）；合入后若需回退执行反向提交 `git revert <mergeSha>` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/dev/preflight.mjs`。
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 必须对应一条可运行的命令或断言；完成并自测通过后勾选 `[x]`。

- [x] C1: `review-empirical.mjs:141` 与 `review-locks.mjs:602`（终审 `evaluatePassBlockers`）单源复用 `review-empirical-state.mjs:hasRealTestCommandsInProfile`，在 `policy.faultInjectionRequired === true` 且 `smoke-verify: none` 但存在真实测试命令（`full-test`/`merge-gate`/`quick-test`）时必判 `faultRequired: true` 且终审阻断未闭环故障注入（同步更新 `kit/skills/dev-review/SKILL.md:41`、`fixtures-policy-axes.mjs:132-140` 与 `injections-data-policy-axes.mjs:29` `I973`）；全无测试命令或低风险豁免时由 `resolveFaultExemptReason` 输出精确 `reason` 而非 `'low-risk-no-runtime-checks'`。
- [x] C2: 沙箱 `start --sandbox --write-scope` 创建与复用均同步顶层 `scopeFiles`，`workflow-policy-next.mjs` 与 `flow-next.mjs` 经 `sandbox-scope.mjs:collectTaskDeclaredScope` 双向读取使不重叠双沙箱在 `flow next` 不再退化 `missing-scope` 串行；Case 4 沙箱 `promote` `[NEXT STEP]` 指向 `finalize` 且 `guardSandboxPreSubmitOrFinalize(ledger, opts = {}, stage = 'submit')` 保持 3 参签名守护 `I981` 并经 `opts.repoRoot` 补齐 `printNextStep` 与 `{ repoRoot }`；已批 SPEC 的 `sandbox-needs-spec` 在 `doc-plan approve` 与 `flow next/status` 均指向 `flow.mjs promote --task <id>`；`flow-next.mjs` 与 `flow-merge.mjs` 共用 `sandbox-scope.mjs:collectAllImplementerActors` 计算完整实施者并集（含 `previousImplementers`/`implementers[]`/`claimedBy`/`agent`）。
- [x] C3: `concurrency-radar.mjs` 将未声明 `--write-scope` 兄弟 worktree 的 unstaged/staged/untracked 脏改动与已提交改动纳入 `siblings[].changedFiles` 及重叠计算（存在重叠时返回 `hasOverlap: true` 与 `WARN_CONCURRENT_SCOPE_OVERLAP`，无重叠返回 `hasOverlap: false`）；`flow.mjs:176-184` `inspect` 文本模式在存在活跃兄弟或重叠预警时清晰输出并发雷达摘要，0 兄弟时保持静默。
- [x] C4: `flow-lifecycle-finalize.mjs` 与 `flow-lifecycle.mjs` 的 `prdGate` 阻断在 `--json` 下 `stdout` 可直接 `JSON.parse` 零污染；35+ 处 `BLOCKED_*` 阻断统一经 `cli.mjs:emitBlockedOutput` 在 `--json` 下输出合法阻断 JSON；8 处手写 `[NEXT STEP]` 全部收敛至 `cli.mjs` 单源支持缺失技能降级；纯归档执行 `flow.mjs finalize` 不再无故重渲 `docs/architecture-map.html` 制造 post-finalize 脏提交。
- [x] C5: `platform-registry.mjs` 与 `scripts/equip-ci.mjs --protect-branch` 对齐，对非 GitHub 4 方言返回 `SKIPPED_UNSUPPORTED`（附平台无关开关 A 与 `--with-hooks` 指引）绝不误报 `"未解析到有效的 GitHub owner/repo"`；`flow-merge.mjs` 消除 GitHub / `PR #N` 硬编码且对 `!N` MR 未发出回告不再误拼 `issue comment --issue N`；6 处 `parseRemotesTopology`（`flow-cleanup`/`flow-next`/`flow-merge`/`flow-lifecycle`/`flow-batch`/`flow-sync`）经 `platform.mjs:resolveProviderHint` 全部透传 `providerHint` 使自建实例不误判 `generic-git`。
- [x] C6: `claims.mjs` 支持中英文冒号拆词且 `OPTIONAL_INFRA_DIRS` 纳入 `build`/`dist`/`coverage`/`node_modules`；`govern-docs.mjs` 与 `claims.mjs` 复用 `kit/skills/lib/doc-facts.mjs` 单源占位路径排除与可选/`tdd-authority` 豁免（`:441` 直接透传 `:396` `decisions`）不再逼改手写 `AGENTS.md`；`credential-scan.mjs` 识别并置单测 `*.test.*`/`*.spec.*`、豁免无害 `.env.development` 与截断占位 PEM，并由 `govern-checks.mjs:222` 与 `survey-workspace-secrets.mjs:33` 透传 `{ contentText, relPath }` 全链路生效（真实完整 PEM 私钥与真凭据仍 100% 拦截）；`doc-substantive.mjs` 放行 `- **本期不做**：` 下方合法多行缩进子列表；`doc-templates.mjs`、`intake-triage.mjs`、`govern-docs.mjs` 3 处删除 `/m` 正则并统一收敛至 `doc-frontmatter.mjs:stripDocFrontmatter`。
- [x] C7: `tool-owned.mjs:measureAgentsManagedBreakdown` 单源排填计量供 `protocol.mjs`（保留 `I24` 锚点）与 `govern-docs.mjs:408-413` 共用，同步迁 `fixtures-claims.mjs:411-415` 26000B 注入至 `意图路由`；`agents-defaults.mjs` 压缩自有技能为单行摘要，`templates/agents-project.md` 精简 `no-remote` 冗余段，`survey-ecosystem.mjs` 零依赖 Node 仓省略 `npm install`，`compose-agents.mjs --help` 统一 24KB/30KB 说明；`handoff.mjs --scan` 在 `clean && truncated` 时不吞截断警告、对齐现有 `isNonEngineeringLargeAsset` 增补大仓非工程大文本豁免并保护 `isForgeOwnedPath`/`docs/**`（确保 `fixtures-engine-hardening.mjs:383` EXIT 3 绿灯）；`review-helpers.mjs` 归一 `pnpm -C`/`--dir` 等价命令，`review.mjs` 允许 `local-only` 在 `## 取舍` 豁免占位署名（无表态或有远端仍拦截）。
- [x] C8: 全量同步 `docs/TDD.md`、`references/remote-github.md`、`references/survey.md`、`SKILL.md`、`CONTRIBUTING.md`、`RELEASING.md`、`.github/workflows/release.yml`、`scripts/lib/protocol.mjs` 与 `docs/feature-map.json`（127 阻断码 / 15 项 `artifactPlan` / 清除 10 条归档 `testRefs`）并刷新 `verify-tools.mjs run --stale` 基线；全量运行 `preflight`、`gap-coverage`、`fixtures`、`verify-injections --jobs 4`、`equip --check`、`compose-agents --check`、`review`、`sync-toc --check`、`verify-tools audit`、`govern-audit audit/reconcile` 与 `edit-gate --final` 全部通过，且全仓 `.mjs <= 800` 行、`SCC = 0`、零第三方依赖、与切片 A 零源码文件重叠。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 编写 `scripts/dev/fixtures-gate-orchestration-closure.mjs` 覆盖 C1–C7 失败复现用例（Red-Green） | `node scripts/dev/fixtures.mjs --domain gate-orchestration-closure`（或 `--fixture-files fixtures-gate-orchestration-closure.mjs`）必须红 | 无 |
| 2 | 下沉 L1/L2 单源原语（`cli.mjs`、`tool-owned.mjs`、`doc-frontmatter.mjs`、`doc-facts.mjs`、`sandbox-scope.mjs`、`critique-rounds.mjs`、`concurrency-radar.mjs`、`credential-scan.mjs`、`doc-substantive.mjs`、`platform-registry.mjs`、`platform.mjs`） | `node scripts/dev/preflight.mjs` 与对应夹具逐步转绿 | 步骤 1 |
| 3 | 完成 C1–C5 门禁（含 `review-locks.mjs:602`/`dev-review/SKILL.md:41`/`fixtures-policy-axes.mjs:132-140`/`I973`）/沙箱（保 `I981` 3 参签名）/并发雷达/JSON 阻断/多平台 CLI 改造，严守紧文件 `<= 800` 行 | `node scripts/dev/fixtures.mjs --fixture-files fixtures-gate-orchestration-closure.mjs,fixtures-policy-axes.mjs` C1–C5 绿 | 步骤 2 |
| 4 | 完成 C6–C7 路径/凭据（含 `govern-checks.mjs:222`/`survey-workspace-secrets.mjs:33`）/模板/`AGENTS.md` 预算（含 `fixtures-claims.mjs:411-415`）/`handoff.mjs`/`review-helpers` 改造 | `node scripts/dev/fixtures.mjs --domain gate-orchestration-closure` 与 `--fixture-files fixtures-claims.mjs,fixtures-engine-hardening.mjs` 全绿 | 步骤 2 |
| 5 | 同步 C8 长青文档、`docs/feature-map.json`、执行 `equip.mjs .` 与 `verify-tools.mjs run --stale`，并补充 `scripts/dev/injections-data-gate-orchestration-closure.mjs` 故障注入用例 | `preflight`、`gap-coverage`、`fixtures`、`verify-injections --jobs 4`、`equip --check`、`compose-agents --check`、`review`、`verify-tools audit`、`govern-audit audit/reconcile`、`edit-gate --final` 全绿 | 步骤 3、4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 产品层文档触发 `FORBIDDEN_PLATFORM_RE` 平台锁定红线 | 修改 `SKILL.md` / `references/*.md` / `scripts/lib/protocol.mjs` 时写入非内核禁词 | 仅在 `CONTRIBUTING.md`（自用层）写明细，产品层统一使用 `HostingProvider` 多方言表述并跑 `preflight.mjs` 核验 |
| 紧文件突破 `800` 行红线（`flow-inspect.mjs` 793L、`flow-lifecycle.mjs` 793L、`critique-rounds.mjs` 785L、`review-empirical.mjs` 782L） | 直接在原文件展开重复阻断分支或诊断逻辑 | 不碰 `workflow-policy.mjs`/`docs.mjs`/`ledger.mjs`；辅助函数分别下沉至 `cli.mjs`、`sandbox-scope.mjs`、`review-empirical-state.mjs`、`platform.mjs`，`inspect` 文本雷达落 `flow.mjs:176-184`，由 `edit-gate --final` 校验 |
| `managedBytes` / `credential-scan.mjs` / `handoff.mjs` 豁免过宽或破坏既有夹具（`I24`/`fixtures-engine-hardening.mjs:383`） | 未同步 `fixtures-claims.mjs:411-415`、误豁免真实完整 PEM 私钥或 `docs/` 下超大文档 | 保留 `protocol.mjs` `I24` 锚点并同步迁 `fixtures-claims.mjs` 注入至 `意图路由`；`handoff.mjs` 前置保护 `isForgeOwnedPath`/`docs/**`；全量跑 `fixtures` 与 `verify-injections --jobs 4` 验证 |

## 回滚预案

- **出问题时的第一步**：运行 `git status --short` 与 `git log -n 5 --oneline` 确认合入提交哈希，执行 `git revert <mergeSha>` 生成反向提交。
- **回滚用什么**：反向提交 `git revert`（已推远端严禁强推），随后执行 `node scripts/equip.mjs .` 还原 `.agents/skills/` 镜像。
- **回滚之后要做什么**：运行 `node scripts/dev/preflight.mjs && node scripts/dev/fixtures.mjs && node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs run --stale` 确认门禁与验证缓存基线恢复全绿，并同步更新关联 Issue 说明。

## 协作与依赖

| 对象 | 需要什么 | 什么时候需要 | 找谁 |
| --- | --- | --- | --- |
| 独立 Critique 审稿人 | 对本切片 SPEC + Todo 执行独立 Critique 并记录 `critique-pass` | `doc-plan.mjs audit` 0 errors 汇报后 | `@coordinator` 派发独立审稿人 |
| 切片 A（`diagram-analyzer-deentropy`） | 双方严守源码文件零重叠边界（切片 A 不碰 `flow-*`/`review-*`/`claims`/`protocol`/`AGENTS`，切片 B 不碰 `static-analyzer`/`static-evidence*`/`visual-*`/`repo-map*`/`verify-tools-audit`） | 规划与并行实施全程 | `@coordinator` 协调合流顺序 |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（C1–C8 与协同评论单源收口已全部落地并通过全量门禁实证，准备 `finalize`、`verify` 与 `submit`）
- **待拍板事项**：无
- **下一步第一件事**：在洁净 HEAD 完成 `flow.mjs finalize`、`flow.mjs verify --mode smoke/gate` 与 `flow.mjs submit`，交独立审查代理执行 Round 1 审查。

## 澄清与补充记录

- 已确认（来自 `#1296`/`#1298`/`#1301`/`#1302`/`#1304`/`#1305`）：纳入 `concurrency-radar.mjs` 未提交脏文件假阴性修复与 `flow inspect` 文本透出并发雷达摘要（C3），所有 8 条 `C1..C8` 与 SPEC 严格逐字一致。
- 已确认（Round 1 独立 Critique `#1310`/`#1311`）：5 项 Must-Fix（`tool-owned.mjs` + `fixtures-claims.mjs`、`govern-checks.mjs:222`/`survey-workspace-secrets.mjs:33` + `govern-docs.mjs:441`、紧文件 800L 精确落点、Todo `--domain` 命令与移除自动发现调度器、`handoff.mjs:104-112` 现状对齐）已全部闭环。
- 已确认（Round 2 独立 Critique `#1318`/`#1319`）：2 项 Must-Fix（`review-locks.mjs:602` + `dev-review/SKILL.md:41` + `fixtures-policy-axes.mjs:132-140` + `I973` 单源对齐；`guardSandboxPreSubmitOrFinalize` 保持 3 参签名守护 `I981` 并经 `opts.repoRoot` 透传）及 `I431` 独立行注记已全部闭环。
- 已确认（协同评论体验补充 `#1326`）：在 `collab-render.mjs` 下沉 `formatLinkedChangeLine`，将 claim/submit/review/merge 双边评论统一为独立 `关联 PR` / `关联 MR` 行（行尾零紧贴标点、纯净 `分支` 行），并补齐 `buildSubmitComments` 首提与同轮 HEAD 更新分支及 `flow-lifecycle.mjs` 首提路径的 `artBlock` 实证透传。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `PRD`/`SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：
  - `node scripts/dev/preflight.mjs`：通过（43 项读数，0 失败；含 `SCC = 0`、零第三方依赖、零 emoji、`<= 800L`、`AGENTS.md` 23,556 B、185 个套件文件字节级一致）
  - `node scripts/dev/gap-coverage.mjs`：通过（22 条缺口全部映射真实结论）
  - `node scripts/dev/fixtures.mjs`：全量 705/705 行为断言通过（含新增 `[GOC-C1..C7]` + `[GOC-C5b]` 8/8）
  - `node scripts/dev/verify-injections.mjs --jobs 4`：100% 故障注入拦截通过（含新增 `I991`–`I996` 及既有 `I24`/`I431`/`I973`/`I981`/`I986`）
  - `node scripts/dev/bench.mjs`：全项通过（`flow inspect(self)` 505ms <= 695ms，余量 +27.3%）
  - `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs audit .`：`Status: OK | Features: 22 | Tools: 22 | Zombies: 0 | StaleTools: 0 | BlindSpots: 0`
  - `node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` / `reconcile .`：`critical=0, high=0`
  - `node .agents/skills/dev-edit/scripts/edit-gate.mjs --mode verify --changed --final --json`：`checked: 115, blockers: 0`
- **文档同步检查**：已同步 `docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`（170,005 B）、`references/remote-github.md`、`references/survey.md`、`SKILL.md`、`CONTRIBUTING.md`、`RELEASING.md`、`.github/workflows/release.yml`、`.agents/skills/`（`equip --check`、`compose-agents --check`、`sync-toc --check`、`review.mjs .` 全绿）。
- **遗留问题**：既有 22 个已合入历史 `.worktrees/` 待维护者确认后另行清理（本期不做范围已明确排除）。
