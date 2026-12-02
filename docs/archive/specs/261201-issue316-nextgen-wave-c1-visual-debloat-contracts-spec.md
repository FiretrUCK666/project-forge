---
kind: spec
title: Wave C1 Visual 翻转、官僚正则清退、结构防腐与全仓 CLI 收口
status: implemented
tier: L3
created: 2026-12-01
updated: 2026-12-02
issue: 316
pr: 317
branch: feat/nextgen-wave-c1-visual-debloat-contracts
owner: planner-nextgen-e14
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-nextgen-e14-r3, round=2, sha=b3f187fbdd2a, summary=R2 复核通过：F1（fixtures-visual-debloat-contracts.mjs 0 命中 PROCESS_ARTIFACT_FILENAME_RE）、F2（取消入库 docs/architecture-map.html 全仓 41/41 含 5 处关键真源齐全）、F3（74 份 scripts/dev 夹具/注入全量覆盖，迁保非正则导出入 doc-snapshot.mjs 后整删 doc-substantive 与 issue-quality 防 0 入度僵尸）与 F4（preflight-suite.mjs:570 与 preflight-kernel-parity.mjs:307 双处同步 800L 豁免）均已实盘闭合。)"
related_prd: ../../prd/261201-nextgen-control-plane-prd.md
related_todo: ../todo/261201-issue316-nextgen-wave-c1-visual-debloat-contracts-todo.md
high_risk_paths: [kit/, scripts/lib/, AGENTS.md, .gitattributes, scripts/dev/preflight.mjs]
plan_mode: autonomous
task_id: nextgen-wave-c1-visual-debloat-contracts
depends_on: [nextgen-wave-a-stability-fixes, nextgen-wave-b-adapter-aci-core]
scope_files: [kit/skills/lib/visual-viewmodel.mjs, kit/skills/lib/visual-html.mjs, kit/skills/lib/doc-snapshot.mjs, kit/skills/lib/worktree-deps.mjs, kit/skills/lib/visual-brief.mjs, kit/skills/lib/visual-brief-store.mjs, kit/skills/lib/visual-brief-doc-extract.mjs, kit/skills/lib/visual-geometry-check.mjs, kit/skills/lib/visual-layout.mjs, kit/skills/lib/visual-layout-charts.mjs, kit/skills/lib/visual-layout-diagrams.mjs, kit/skills/lib/visual-render.mjs, kit/skills/lib/visual-render-client.mjs, kit/skills/lib/visual-render-svg.mjs, kit/skills/lib/visual-router.mjs, kit/skills/lib/visual-semantics.mjs, kit/skills/lib/static-evidence.mjs, kit/skills/lib/static-evidence-erd.mjs, kit/skills/lib/static-evidence-extractors.mjs, kit/skills/lib/architecture-map.mjs, kit/skills/lib/architecture-map-verify.mjs, kit/skills/lib/handoff-package.mjs, kit/skills/lib/plan-next.mjs, kit/skills/lib/doc-plan-clarify.mjs, kit/skills/lib/gate-receipt.mjs, kit/skills/lib/workflow-helpers.mjs, kit/skills/lib/static-analyzer.mjs, kit/skills/lib/static-gates.mjs, kit/skills/lib/static-gates-lexer.mjs, kit/skills/lib/feature-map.mjs, kit/skills/lib/feature-map-graph.mjs, kit/skills/lib/git-fast.mjs, kit/skills/lib/exit-codes.mjs, kit/skills/lib/issue-quality.mjs, kit/skills/lib/doc-substantive.mjs, kit/skills/lib/intake-triage.mjs, kit/skills/lib/pending-decisions.mjs, kit/skills/lib/doc-shape.mjs, kit/skills/lib/doc-graph.mjs, kit/skills/lib/docs.mjs, kit/skills/lib/doc-requirements.mjs, kit/skills/lib/critique-rounds.mjs, kit/skills/lib/escalation.mjs, kit/skills/lib/issue-template-hydrate.mjs, kit/skills/lib/pr-template-hydrate.mjs, kit/skills/lib/plan-index.mjs, kit/skills/dev-flow/scripts/worktree-deps.mjs, kit/skills/dev-flow/scripts/flow-cleanup.mjs, kit/skills/dev-flow/scripts/flow-inspect.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs, kit/skills/dev-flow/scripts/flow-next.mjs, kit/skills/dev-flow/scripts/flow-sandbox.mjs, kit/skills/dev-flow/scripts/flow-start-helpers.mjs, kit/skills/dev-flow/scripts/flow-sync.mjs, kit/skills/dev-flow/scripts/flow-trial-merge.mjs, kit/skills/dev-flow/scripts/flow-intake.mjs, kit/skills/dev-flow/scripts/flow-issue-core.mjs, kit/skills/dev-explore/scripts/doc-locate.mjs, kit/skills/dev-explore/scripts/repo-map.mjs, kit/skills/dev-explore/SKILL.md, kit/skills/dev-plan/scripts/doc-plan.mjs, kit/skills/dev-plan/scripts/doc-plan-ops.mjs, kit/skills/dev-plan/scripts/doc-plan-brief.mjs, kit/skills/dev-plan/scripts/doc-audit.mjs, kit/skills/dev-plan/scripts/doc-audit-helpers.mjs, kit/skills/dev-edit/scripts/edit-gate.mjs, kit/skills/dev-govern/scripts/govern-audit.mjs, kit/skills/dev-govern/scripts/govern-retro.mjs, kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs, kit/skills/dev-govern/SKILL.md, kit/skills/dev-verify-tools/scripts/verify-tools.mjs, kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs, kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs, kit/skills/dev-verify-tools/SKILL.md, kit/skills/dev-review/scripts/review-diff.mjs, kit/skills/dev-review/scripts/review-empirical-state.mjs, kit/skills/dev-review/scripts/review-pr.mjs, kit/skills/dev-iterate/scripts/iterate.mjs, kit/skills/dev-iterate/scripts/iterate-cycle.mjs, kit/skills/dev-iterate/scripts/iterate-plan.mjs, scripts/review.mjs, scripts/survey.mjs, scripts/handoff.mjs, scripts/lib/survey-docs.mjs, scripts/lib/survey-gap-rules.mjs, scripts/lib/review-helpers.mjs, scripts/lib/artifact-executors.mjs, scripts/lib/equip-bootstrap.mjs, templates/agents-project.md, docs/architecture-map.html, docs/feature-map.json, docs/TDD.md, references/survey.md, references/collaboration.md, README.md, README.en.md, .gitattributes, AGENTS.md, scripts/dev/preflight-suite.mjs, scripts/dev/preflight-kernel-parity.mjs, scripts/dev/cli-parity.mjs, scripts/dev/subcommand-parity.mjs, scripts/dev/test-shared.mjs, scripts/dev/fixtures-helpers.mjs, scripts/dev/fixtures-brownfield-coexistence.mjs, scripts/dev/fixtures-collab-invariants.mjs, scripts/dev/fixtures-collab-lifecycle.mjs, scripts/dev/fixtures-collab-prose-unfurl.mjs, scripts/dev/fixtures-concurrency-stress.mjs, scripts/dev/fixtures-conv-s1.mjs, scripts/dev/fixtures-conv-s2.mjs, scripts/dev/fixtures-cross-layer-guards.mjs, scripts/dev/fixtures-deentropy-visual-freshness.mjs, scripts/dev/fixtures-diagram-deentropy.mjs, scripts/dev/fixtures-doc-closure.mjs, scripts/dev/fixtures-doc-contract-parity.mjs, scripts/dev/fixtures-doc-depth.mjs, scripts/dev/fixtures-doc-graph.mjs, scripts/dev/fixtures-equip.mjs, scripts/dev/fixtures-escalation-stoploss.mjs, scripts/dev/fixtures-feature-map-v2.mjs, scripts/dev/fixtures-flow-cleanup.mjs, scripts/dev/fixtures-flow-docs.mjs, scripts/dev/fixtures-flow-parallel.mjs, scripts/dev/fixtures-flow.mjs, scripts/dev/fixtures-gate-orchestration-closure.mjs, scripts/dev/fixtures-heterogeneous-dual-loop.mjs, scripts/dev/fixtures-issue-quality.mjs, scripts/dev/fixtures-iterate-hotspots.mjs, scripts/dev/fixtures-living-brief.mjs, scripts/dev/fixtures-locate-intake.mjs, scripts/dev/fixtures-multistack-scale.mjs, scripts/dev/fixtures-onboarding-routing-rootfix.mjs, scripts/dev/fixtures-ownership-concurrency-rust.mjs, scripts/dev/fixtures-parallel-dispatch.mjs, scripts/dev/fixtures-policy-axes.mjs, scripts/dev/fixtures-r6b-plan.mjs, scripts/dev/fixtures-r7-rootfix.mjs, scripts/dev/fixtures-r8-bugfixes.mjs, scripts/dev/fixtures-runtime-contracts.mjs, scripts/dev/fixtures-s3-visual.mjs, scripts/dev/fixtures-sandbox-dual-loop.mjs, scripts/dev/fixtures-scale-analyzer-govern.mjs, scripts/dev/fixtures-static-analyzer.mjs, scripts/dev/fixtures-studio-ux.mjs, scripts/dev/fixtures-timeline-mainline.mjs, scripts/dev/fixtures-ux-collab-deentropy.mjs, scripts/dev/fixtures-visual-brief-truth.mjs, scripts/dev/fixtures-visual-engine.mjs, scripts/dev/fixtures-visual-layout-v2.mjs, scripts/dev/fixtures-visual-walkthrough-sync.mjs, scripts/dev/fixtures-w4-harness.mjs, scripts/dev/fixtures-w6c-harness-gates.mjs, scripts/dev/fixtures-worktree-policy-v2.mjs, scripts/dev/injections-data-adaptive.mjs, scripts/dev/injections-data-collab-lifecycle.mjs, scripts/dev/injections-data-conv-s1.mjs, scripts/dev/injections-data-conv-s2.mjs, scripts/dev/injections-data-core.mjs, scripts/dev/injections-data-deentropy-visual-freshness.mjs, scripts/dev/injections-data-gates.mjs, scripts/dev/injections-data-issue-quality.mjs, scripts/dev/injections-data-parallel-dispatch.mjs, scripts/dev/injections-data-r6b.mjs, scripts/dev/injections-data-repo-alignment.mjs, scripts/dev/injections-data-s3-visual.mjs, scripts/dev/injections-data-sandbox-flow.mjs, scripts/dev/injections-data-scale-analyzer-govern.mjs, scripts/dev/injections-data-static-analyzer.mjs, scripts/dev/injections-data-studio-ux.mjs, scripts/dev/injections-data-timeline-mainline.mjs, scripts/dev/injections-data-visual-engine.mjs, scripts/dev/injections-data-visual-layout-v2.mjs, scripts/dev/injections-data-visual-walkthrough-sync.mjs, scripts/dev/injections-data-w4-harness.mjs, scripts/dev/injections-data-workflow.mjs, scripts/dev/fixtures-visual-debloat-contracts.mjs, scripts/dev/fixtures.mjs]
---

# Wave C1 Visual 翻转、官僚正则清退、结构防腐与全仓 CLI 收口 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（Visual 架构翻转、取消入库 HTML、官僚正则清退、`worktree-deps` 迁移、结构防腐与全仓 12+1 CLI 迁移；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-02` |
| 分支 / Issue / PR | `feat/nextgen-wave-c1-visual-debloat-contracts` / #316 / #317 |
| 负责人 / 内审状态 | planner-nextgen-e14 / `rejected (R1 -> 修订待 R2 复审)` |
| 规划态 | `autonomous`（前置依赖 Wave A、Wave B，认领总控 PRD `C4`） |
| 关联 PRD / Todo | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/archive/todo/261201-issue316-nextgen-wave-c1-visual-debloat-contracts-todo.md` |

- **变更一句话**：将 17 文件 / 8,601L Visual 层翻转为 `<= 5` 文件 / `<= 1,800L` 单向只读 `VisualViewModel v1` 并彻底清净全仓对入库 `docs/architecture-map.html` 的耦合；清退 5 类官僚正则与空壳测试生成（妥善迁移 `PLACEHOLDER_TEXT_RE` 等非正则导出）；将 `worktree-deps.mjs` 迁入 `kit/skills/lib/` 并对齐全部调用方；开闸 `Plumbing -> Porcelain = 0` 等结构防腐门禁并完成剩余全部 10 `ENTRY_SPECS` + `scripts/handoff.mjs` 向 `CommandSpec` 迁移及 75 存量码收口。

## 系统变更全景

```mermaid
flowchart LR
  VM["Visual只读模型"] --> Html["按需仓外渲染"]
  Reg["清退5类官僚正则"] --> Core["干净控制面内核"]
  Deps["依赖模块入lib库"] --> Core
  Parity["结构防腐与12CLI"] --> Gate["全量单源契约"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/visual-viewmodel.mjs (new)`、`kit/skills/lib/visual-html.mjs (new)`、17 份旧 Visual/入库 HTML 文件及全仓调用方（含 `templates/agents-project.md`、`docs/architecture-map.html`、`docs/feature-map.json`、`docs/TDD.md`、`references/survey.md`、`references/collaboration.md`、`README.md`/`README.en.md`、`.gitattributes`、`AGENTS.md`、`scripts/review.mjs`、`survey.mjs`、`survey-gap-rules.mjs`、`review-helpers.mjs`、`artifact-executors.mjs`、`equip-bootstrap.mjs`、`static-gates.mjs`、`feature-map-graph.mjs`、`handoff-package.mjs`、3 份 `SKILL.md` 及全量测试夹具与注入数据） | 新增 / 重构 / 删除 | 单向只读 `VisualViewModel v1`（2+1 真实数据图 + 严格单调状态根治 `P1-5`），总量压至 `<= 5` 文件 / `<= 1,800L`，彻底取消 `docs/architecture-map.html` 入库（含 `git rm` 在库文件与同步 `templates/agents-project.md`/`docs/feature-map.json`/`references/survey.md`）与 `BLOCKED_ARCHITECTURE_MAP_DRIFT`，清零全仓调用方与测试夹具耦合 |
| `kit/skills/lib/doc-snapshot.mjs (new)`、`issue-quality.mjs`（整删）、`doc-substantive.mjs`（整删）、`intake-triage.mjs`、`flow-sandbox.mjs`、`iterate*.mjs` 及全量生产/测试导入方 | 新增 / 修改 / 删除 | 砍 5 类官僚正则与空壳测试生成，打通 `run -> cycle`；将 `PLACEHOLDER_TEXT_RE`、`extractPlanDocRefsFromText` 等非正则结构导出无损迁入 `doc-snapshot.mjs (new)` 后整文件删除 `doc-substantive.mjs` 与 `issue-quality.mjs`（同步 `preflight-kernel-parity.mjs:58`、`docs/feature-map.json` 与全部导入方，零 0 入度僵尸文件） |
| `kit/skills/lib/worktree-deps.mjs (new)`（迁自 `kit/skills/dev-flow/scripts/worktree-deps.mjs`）及 9 处直接调用方 + `cli-parity.mjs:47` + `docs/feature-map.json` + 全量受影响夹具 | 迁移 / 修改 | 归入共享底层 `kit/skills/lib/`，零越界导入，同步更新 4 处原漏列调用方（`flow-inspect`/`flow-sync`/`flow-trial-merge`/`review-diff`）、其余全部生产调用方、`docs/feature-map.json` 与受影响测试夹具 |
| `scripts/dev/preflight-suite.mjs`、`scripts/dev/preflight-kernel-parity.mjs`、`git-fast.mjs`、`static-gates-lexer.mjs`、剩余 10 `ENTRY_SPECS` + `scripts/handoff.mjs`、`exit-codes.mjs`、`cli-parity.mjs`、`subcommand-parity.mjs` | 修改 | 开闸 `Plumbing -> Porcelain = 0`/扇出/反伪拆分棘轮并在 `preflight-suite.mjs:570` 与 `preflight-kernel-parity.mjs` 双处同步纯声明数据表 800L 豁免、`git-fast === git-cli`、复用 Wave A `toml-lite.mjs (new)`、薄兜底 `static-gates-lexer.mjs`；剩余全部 CLI 迁 `CommandSpec` 并收口 75 存量未入册 `BLOCKED_*` |

## 一、背景与边界声明

- **要改什么**：完成架构大瘦身与契约清债（Visual 翻转、入库 HTML 彻底退场、5 类官僚正则清退、`worktree-deps` 迁移、结构防腐开闸与全仓 12+1 套 CLI 迁 `CommandSpec`），为 Wave C2 新体验特性提供极简无债的内核底座。
- **不改什么**：保留 `kit/skills/lib/feature-map*.mjs` 机读功能地图（诚实标环不砍环）；保留 `cli-parity.mjs`/`subcommand-parity.mjs` 兼容适配绿灯（整文件删除归 Wave D）；不新增 `pf-run.mjs`/`guard`/`flow ship`/`--adopt-dirty`/`--use-current-workspace`/`flow start --delivery plan-only`（全部归 Wave C2）。
- **本期不做**：不新增执行期体验命令与 Git 钩子（Wave C2）；不切换外部目标仓默认薄桩分发与删 `cli-parity.mjs`（Wave D）。
- **复用既有模块**：Wave A 的 `kit/skills/lib/toml-lite.mjs (new)`、Wave B 的 `kit/skills/lib/repo-adapter.mjs (new)`、`kit/skills/lib/cli-envelope.mjs (new)`、`kit/skills/lib/command-spec.mjs (new)`、`kit/skills/lib/signals.mjs`（`defectKey`）。
- **架构基线关系**：严格遵循 `arch-rules`、`SCC = 0` 与本波次开闸的 `Plumbing -> Porcelain = 0`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **Visual Studio 翻转单向只读 `VisualViewModel v1` 并彻底取消入库 `docs/architecture-map.html`（决策 `2A`，根治 `P1-5`）**：
   - 将现有 17 文件 / 8,601L（`visual-*.mjs` 12 文件 + `static-evidence*.mjs` 3 文件 + `architecture-map*.mjs` 2 文件）裁撤重构至 `<= 5` 文件 / `<= 1,800L`（`kit/skills/lib/visual-viewmodel.mjs (new)`、`kit/skills/lib/visual-html.mjs (new)` 及精简后的 `visual-brief.mjs`/`visual-brief-store.mjs`），仅保留 **2+1 真实数据视图**（域-模块 4 态依赖图、变更蓝图决策卡、Git Churn 热点树），离线 `file://` 可读与 `locale` i18n。
   - **根治 `P1-5` 严格单调状态优先级**：`merged/cleaned > in_review/submitted/local-ready > implementing/started/verified/finalized > approved > stale（仅未批准规划态）> confirmed > draft`，彻底忽略 `finalize` 写入的 Todo `done` 对未审状态的污染。
   - **全仓清零 `docs/architecture-map.html` 与 `BLOCKED_ARCHITECTURE_MAP_DRIFT` 耦合**（无遗漏清单）：
     - 清除核心流转与分析调用方导入：`edit-gate.mjs`、`doc-locate.mjs`、`repo-map.mjs`、`flow-cleanup.mjs`、`flow-lifecycle-finalize.mjs`、`flow-lifecycle-hooks.mjs`、`flow-next.mjs`、`govern-checks-hygiene.mjs`、`doc-plan-ops.mjs`、`doc-plan.mjs`、`doc-plan-clarify.mjs`、`plan-next.mjs`、`handoff-package.mjs`、`gate-receipt.mjs`、`workflow-helpers.mjs`、`static-analyzer.mjs`、`static-gates.mjs`、`feature-map-graph.mjs`、`verify-tools.mjs`、`verify-tools-audit.mjs`、`verify-tools-render.mjs`（显式 `doc-plan brief` / `verify-tools render` 改走按需仓外渲染只读 `VisualViewModel v1`）；
     - 同步清理全部真源文档与元数据引用：`git rm docs/architecture-map.html` 移除在库派生 HTML；同步更新 `templates/agents-project.md`（移除第 59 行入库 `docs/architecture-map.html` 声明使 `compose-agents.mjs .` 与 `AGENTS.md` 一致）、`docs/feature-map.json`（移除已删 Visual/`doc-substantive`/`issue-quality` 并更新 `worktree-deps.mjs` 路径，保 `govern-audit.mjs audit .` 与 `govern-checks-hygiene.mjs:628,662` 零僵尸路径）、`references/survey.md`（移除第 39、77 行入库 HTML 要求）、`references/collaboration.md`、`docs/TDD.md`、`README.md`、`README.en.md`、`.gitattributes`、`AGENTS.md`、`scripts/review.mjs`、`scripts/survey.mjs`、`scripts/lib/survey-docs.mjs`、`scripts/lib/survey-gap-rules.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/lib/artifact-executors.mjs`、`scripts/lib/equip-bootstrap.mjs`、`kit/skills/dev-explore/SKILL.md`、`kit/skills/dev-govern/SKILL.md`、`kit/skills/dev-verify-tools/SKILL.md` 及 `exit-codes.mjs:113`；
     - 同步更新全仓受影响的测试夹具与基座（已实盘 `git grep` 清点并全量入 `scope_files`）：含强断言夹具 `scripts/dev/fixtures-doc-contract-parity.mjs:76-79,176-180` 与 `scripts/dev/fixtures-equip.mjs:238,272`、`scripts/dev/test-shared.mjs`、`scripts/dev/fixtures-helpers.mjs`、全部 50 份静态/字符串引用 `scripts/dev/fixtures-*.mjs` 及 22 份 `scripts/dev/injections-data-*.mjs`（按 Wave A 换轨规则在同 PR 同步改接或注销被删旧实现的逐字注入条目）。

2. **清退 5 类官僚正则与空壳测试生成（显式保护非正则导出后整文件删除僵尸库）**：
   - **`doc-substantive.mjs` 与 `issue-quality.mjs` 解耦迁移后整文件删除（杜绝 0 入度僵尸文件）**：
     - 删除反引号/驼峰数量计数（`extractTechAnchors` / `checkCoreSubstantiveness` 改为客观结构检查）、5 段中英模板正则与 `flow-sandbox.mjs:376-420` `synthesizeIssueBodyFromDiff` 自骗工单合成器；
     - 将全仓真实复用的非正则结构工具（原 `doc-substantive.mjs` 的 `PLACEHOLDER_TEXT_RE`、`VAGUE_FLUFF_RE`、`isStubValue`、`extractDocSnapshot`、`checkDocRegression`、`collectMasterPrdSpecTexts`、`evaluateMasterPrdClosureState`，以及原 `issue-quality.mjs` 的 `extractPlanDocRefsFromText`、`extractPlanDocContext` 与极简标题/正文非空底线校验）统一无损迁入 `kit/skills/lib/doc-snapshot.mjs (new)`；
     - 同步更新 `scripts/dev/preflight-kernel-parity.mjs:58` 的 `PLACEHOLDER_TEXT_RE` 权威路径、全部生产导入方（`doc-audit-helpers.mjs`、`doc-audit.mjs`、`doc-requirements.mjs`、`flow-lifecycle-helpers.mjs`、`critique-rounds.mjs`、`docs.mjs`、`pr-template-hydrate.mjs`、`flow-issue-core.mjs`、`escalation.mjs`、`issue-template-hydrate.mjs`）、`docs/feature-map.json` 及全部受影响夹具（含 `fixtures-issue-quality.mjs`/`fixtures-doc-depth.mjs`/`fixtures-locate-intake.mjs` 等），随后**整文件删除 `kit/skills/lib/doc-substantive.mjs` 与 `kit/skills/lib/issue-quality.mjs`**，确保 0 个 0 入度库文件触发 `scanDeadProdLibModules`；
     - 同步删除 `flow-sandbox.mjs:748-755` 沙箱转正 Case 3 事后补 Todo 提示。
   - **软化其余僵化正则与打通 `dev-iterate`**：`pending-decisions.mjs`/`doc-shape.mjs` 仅查结构化决策表不扫正文；`doc-graph.mjs` `unaccounted-doc` 仅限托管目录；`intake-triage.mjs` 相似度自动 `reject` 降级为非阻断提示（同步 `flow-intake.mjs`/`review-pr.mjs`/`plan-index.mjs`）；`kit/skills/dev-iterate/scripts/iterate.mjs` 删除空壳存在性测试生成，打通 `run -> cycle` 自动触发与 `escalation.mjs` + `defectKey` 去重。

3. **迁移 `worktree-deps.mjs` 至 `kit/skills/lib/worktree-deps.mjs (new)`（全量直接调用方与夹具对齐）**：
   - 将 `kit/skills/dev-flow/scripts/worktree-deps.mjs`（529L）迁入 `kit/skills/lib/worktree-deps.mjs (new)`（消除跨技能 `dev-review -> dev-flow` 反向依赖），同步更新全部 9 处生产调用方（`flow-cleanup.mjs`、`flow-inspect.mjs`、`flow-lifecycle-helpers.mjs`、`flow-sandbox.mjs`、`flow-start-helpers.mjs`、`flow-sync.mjs`、`flow-trial-merge.mjs`、`review-diff.mjs`、`review-empirical-state.mjs`）、`docs/feature-map.json`、`scripts/dev/cli-parity.mjs:47` 的 `ENTRY_SPECS` 路径及全部静态导入夹具（含 `fixtures-worktree-policy-v2.mjs`、`fixtures-flow-cleanup.mjs`、`fixtures-flow-parallel.mjs` 等）。

4. **结构防腐门禁开闸（双处同步纯数据表 800L 豁免）+ 复用 `toml-lite.mjs` + 剩余全部 10+1 套 CLI 迁 `CommandSpec` 与 75 存量码收口**：
   - `scripts/dev/preflight-kernel-parity.mjs` 复用已有 import 扫描开闸三项结构门禁：（1）`Plumbing -> Porcelain = 0`（`kit/skills/lib/` 禁反向导入 `dev-*/scripts/`）、（2）模块扇出上限、（3）反 `-helpers`/`-ops`/`-state` 伪拆分棘轮；**同时在 `scripts/dev/preflight-suite.mjs:570` 与 `scripts/dev/preflight-kernel-parity.mjs` 两处同步放行纯声明数据表（`CommandSpec` / `ERROR_CATALOG`）的 800L 豁免**，避免两处检查口径打架。
   - 补 `kit/skills/lib/git-fast.mjs` 与 `git` CLI 的 `git-fast === git-cli` 等价契约回归断言；全仓 TOML 解析统一复用 Wave A 已落盘的 `kit/skills/lib/toml-lite.mjs (new)`（零返工）；将 `kit/skills/lib/static-gates-lexer.mjs` 收口为行级 AI 越权薄兜底。
   - **100% 补齐剩余 CLI `CommandSpec` 迁移（为 Wave D 删警察铺平前提）**：迁移剩余全部 10 套 `ENTRY_SPECS`（`doc-plan.mjs`、`govern-audit.mjs`、`edit-gate.mjs`、`doc-locate.mjs`、`repo-map.mjs`、`flow-intake.mjs`、`worktree-deps.mjs`、`govern-retro.mjs`、`iterate.mjs`、`verify-tools.mjs`）+ `HAND_ROLLED_SPECS`（`scripts/handoff.mjs`）至 `CommandSpec` + 闭集 `emitBlock()`，并将全仓存量 75 个未入册 `BLOCKED_*` 100% 登记入 `exit-codes.mjs`，同时保持 `cli-parity.mjs` 与 `subcommand-parity.mjs` 适配器绿灯。

### 贴顶生产文件（`>= 750L`）防爆 800 行预算表

| 触达的贴顶文件 | 当前行数 | 防爆策略 | 目标行数 |
| --- | --- | --- | --- |
| `kit/skills/dev-review/scripts/review-empirical-state.mjs` | 797L | 仅改 1 行 `worktree-deps.mjs` 导入路径（净增 0 行） | `<= 797L` |
| `scripts/dev/preflight-suite.mjs` | 795L | 第 570 行纯声明数据表豁免判断复用单行白名单集合（净增 0 行） | `<= 795L` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` | 794L | 删除 `architecture-map` 与 `visual-brief` 耦合调用（大幅净删） | `< 740L` |
| `kit/skills/lib/docs.mjs` / `kit/skills/lib/critique-rounds.mjs` | 791L / 789L | 删 `doc-substantive` 计数逻辑改调 `doc-snapshot.mjs (new)`（净删） | `< 775L` / `< 775L` |
| `scripts/review.mjs` / `scripts/handoff.mjs` / `scripts/survey.mjs` | 790L / 775L / 772L | 删 `architecture-map.html` 残留校验 + `handoff.mjs` 迁 `CommandSpec`（净删） | `< 775L` / `< 755L` / `< 765L` |
| `kit/skills/dev-plan/scripts/doc-plan.mjs` / `doc-plan-ops.mjs` | 787L / 785L | 迁 `CommandSpec` + 删 `visual-brief` 自动耦合（净删） | `< 745L` / `< 755L` |
| `kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs` / `flow-sandbox.mjs` / `flow-start-helpers.mjs` | 787L / 785L / 781L | 删工单合成器（L376–420）与 Case 3 补 Todo（L748–755），仅改导入路径（净删） | `< 780L` / `< 725L` / `< 780L` |
| `kit/skills/lib/escalation.mjs` / `pr-template-hydrate.mjs` | 781L / 780L | 删冗余 `issue-quality`/`doc-substantive` 校验，改轻导入 `doc-snapshot.mjs (new)` | `< 775L` / `< 775L` |
| `kit/skills/lib/static-analyzer.mjs` / `verify-tools.mjs` / `feature-map.mjs` | 764L / 763L / 750L | 解除旧 `static-evidence`/入库 HTML 耦合 + `verify-tools` 迁 `CommandSpec`（净删） | `< 735L` / `< 730L` / `< 755L` |

### 数据与状态变更

- 新增仓外 `VisualViewModel v1` JSON（`git rm docs/architecture-map.html`，不再向 Git 跟踪区写入）。
- `docs/feature-map.json` 同步清除已删 Visual/`doc-substantive`/`issue-quality` 模块条目并更新 `worktree-deps.mjs` 新路径。
- 全部 75 个存量未入册 `BLOCKED_*` 写入 `exit-codes.mjs` `BLOCK_CODE_TIERS`。

### 异常、回退与安全边界

- 清理 `docs/architecture-map.html` 与官僚正则时，同步按 Wave A 换轨规则在同 PR 注销 22 份 `injections-data-*.mjs` 对应旧条目、改造全部 52 份 `fixtures-*.mjs` + `test-shared.mjs`，并补齐等价契约测试，保持 `fixtures.mjs` 与 `verify-injections.mjs --jobs 4` 全绿。
- 迁移 `PLACEHOLDER_TEXT_RE` 后整文件删除 `doc-substantive.mjs` 与 `issue-quality.mjs`，同步更新 `scripts/dev/preflight-kernel-parity.mjs:58` 与 `docs/feature-map.json`，避免内核对等门禁、僵尸模块扫描与特征图巡检爆红。

### 实现顺序

1. 在 `scripts/dev/fixtures-visual-debloat-contracts.mjs (new)` 编写覆盖 `VisualViewModel v1` 单调状态（`P1-5`）、核心与管理文件零 `architecture-map`/Visual 导入、官僚正则清退与 `PLACEHOLDER_TEXT_RE` 迁移后零僵尸文件、`worktree-deps` 迁移、`Plumbing -> Porcelain = 0`、纯声明数据表双处 800L 豁免、`git-fast === git-cli` 与全仓 12+1 CLI `CommandSpec` + 75 存量码收口的正反 Red 用例。
2. 落盘 `visual-viewmodel.mjs (new)` 与 `visual-html.mjs (new)`，裁撤 17 份旧 Visual/静态副图/入库 HTML 模块，`git rm docs/architecture-map.html` 并清理全部生产/模板/技能/参考/双语文档（含 `templates/agents-project.md`、`docs/feature-map.json`、`references/survey.md`、`references/collaboration.md`、`docs/TDD.md`、`README*.md`、`.gitattributes`、`AGENTS.md`）与受影响夹具引用（含 `fixtures-doc-contract-parity.mjs:76-79,176-180`、`fixtures-equip.mjs:238,272`、`test-shared.mjs`、`fixtures-helpers.mjs`）。
3. 落盘 `doc-snapshot.mjs (new)`（迁保 `PLACEHOLDER_TEXT_RE`/`extractPlanDocRefsFromText` 等非正则结构导出），同步 `preflight-kernel-parity.mjs:58`、全部生产/测试导入方与 `docs/feature-map.json` 后整文件删除 `doc-substantive.mjs` 与 `issue-quality.mjs`；清退其余官僚正则与 `dev-iterate` 空壳测试生成、打通 `run -> cycle`。
4. 迁移 `worktree-deps.mjs` 至 `kit/skills/lib/worktree-deps.mjs (new)` 并同步 9 处生产调用方、`docs/feature-map.json`、`cli-parity.mjs:47` 及全部静态导入夹具。
5. 完成剩余全部 10 `ENTRY_SPECS`（含 `iterate.mjs`）+ `scripts/handoff.mjs` 向 `CommandSpec` 迁移与 75 存量码收口，在 `preflight-kernel-parity.mjs` 与 `preflight-suite.mjs:570` 双处同步纯声明数据表 800L 豁免并开闸结构防腐门禁，补 `git-fast === git-cli` 断言与薄兜底 `static-gates-lexer.mjs`，同 PR 同步注销 22 份 `injections-data-*.mjs` 对应旧条目。
6. 运行 `node scripts/equip.mjs .`、`node scripts/compose-agents.mjs .` 与 `node scripts/sync-toc.mjs README.md README.en.md --check`，跑通全套仓库门禁与故障注入。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 将原 Wave C 拆分为 `Wave C1`（视觉清债+正则清退+结构契约）-> `Wave C2`（新护栏+新体验） | 先减熵清债并完成 12+1 套 CLI 契约收口，再在干净底座上叠加 `pf-run.mjs`/`flow ship`/Plan-Only 入口 | 单切片变更面可控、回归归因清晰、无跨波次倒置（Critic R1 强推） | 永不合并回巨无霸单 PR |
| 迁出非正则导出后整文件删除 `doc-substantive.mjs` 与 `issue-quality.mjs`（已选） | 全部有效结构导出迁至 `doc-snapshot.mjs (new)` 并同步全部导入方与 `docs/feature-map.json` 后彻底移除原文件 | 避免原文件留成 0 入度僵尸库撞毁 `scanDeadProdLibModules` | 永不保留无生产消费者的空壳库文件 |
| 仅迁 4 套 CLI 漏掉 `iterate.mjs` 与其余 6 套 `ENTRY_SPECS` | 只迁部分核心入口 | 导致 Wave D 删除 `cli-parity.mjs`/`subcommand-parity.mjs` 时一半入口失去参数守卫 | 必须 100% 覆盖 12 `ENTRY_SPECS` + `scripts/handoff.mjs` + 6 `SUBCOMMAND_META` |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/visual-viewmodel.mjs (new)`、`visual-html.mjs (new)`、17 份旧 Visual 文件、`docs/architecture-map.html`（`git rm`）、`templates/agents-project.md`、`docs/feature-map.json`、`docs/TDD.md`、`references/survey.md`、`references/collaboration.md`、`README*.md`、`.gitattributes`、`AGENTS.md`、3 份 `SKILL.md`、`scripts/{review,survey}.mjs`、`scripts/lib/{survey-docs,survey-gap-rules,review-helpers,artifact-executors,equip-bootstrap}.mjs` | 新增 / 重构 / 删除 | 压至 `<= 5` 文件 / `<= 1,800L`，根治 `P1-5`，清零入库 HTML（含 5 处关键真源）与 `BLOCKED_ARCHITECTURE_MAP_DRIFT` | 全仓流转、体检、勘察、文档模板与门禁 |
| `kit/skills/lib/doc-snapshot.mjs (new)`、`issue-quality.mjs`（整删）、`doc-substantive.mjs`（整删）、`intake-triage.mjs`、`flow-sandbox.mjs`、`iterate*.mjs` 及全量生产导入方 | 新增 / 修改 / 删除 | 砍 5 类官僚正则与空壳测试生成、迁保 `PLACEHOLDER_TEXT_RE`/`extractPlanDocRefsFromText` 等导出并同步 `preflight-kernel-parity.mjs:58` 后整删原两文件 | 工单、审计、沙箱、分诊与测试迭代 |
| `kit/skills/lib/worktree-deps.mjs (new)`、9 处生产调用方、`docs/feature-map.json`、`scripts/dev/cli-parity.mjs:47` | 迁移 / 修改 | 迁入 `kit/skills/lib/` 消除跨技能反向依赖并同步功能地图 | `dev-flow` 与 `dev-review` 工作树依赖管理 |
| `scripts/dev/preflight-suite.mjs`、`scripts/dev/preflight-kernel-parity.mjs`、`git-fast.mjs`、`static-gates-lexer.mjs`、剩余 10 `ENTRY_SPECS` + `scripts/handoff.mjs`、`exit-codes.mjs`、`cli-parity.mjs`、`subcommand-parity.mjs` | 修改 | 双处同步纯数据表 800L 豁免（`preflight-suite.mjs:570` + `preflight-kernel-parity.mjs`）、开闸 `Plumbing -> Porcelain = 0`/扇出/反伪拆分、`git-fast === git-cli`、全量 12+1 CLI 迁 `CommandSpec` 与 75 存量码收口 | 全仓长期防腐与参数/错误码单源 |
| `scripts/dev/fixtures-visual-debloat-contracts.mjs (new)`、`scripts/dev/test-shared.mjs`、`scripts/dev/fixtures-helpers.mjs`、`scripts/dev/fixtures-doc-contract-parity.mjs`、`scripts/dev/fixtures-equip.mjs`、其余 48 份静态/字符串引用 `fixtures-*.mjs`、22 份 `injections-data-*.mjs`、`scripts/dev/fixtures.mjs` | 新增 / 修改 | 全量改接/清理被删与被迁模块导入及强断言（功能域命名避开过程名门禁 `c1`），按换轨规则同步注销旧逐字注入条目 | 全仓回归夹具与故障注入矩阵 |

- **对外可见的变化**：取消入库 `docs/architecture-map.html` 与 `BLOCKED_ARCHITECTURE_MAP_DRIFT`；移除 5 类官僚正则拦截；全仓 12+1 套 CLI 均由 `CommandSpec` 与闭集 `emitBlock()` 驱动。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .`、`node scripts/compose-agents.mjs .` 与 `node scripts/sync-toc.mjs README.md README.en.md --check`；同步 `docs/feature-map.json` 与全部 74 份 `scripts/dev/` 夹具/注入文件，按 Wave A 换轨规则注销被删/合源实现对应的旧逐字注入条目并补等价契约测试。

## 五、冻结的验收标准

<!-- criteria:start -->
- [x] C1: Visual 层翻转单向只读 `VisualViewModel v1` 并彻底清净入库 HTML 真源（对应总控 PRD `C4`）：Visual 相关生产代码压降至 `<= 5` 文件 / `<= 1,800` 行，离线 `file://` 可读并保留 2+1 真实数据视图；严格单调状态优先级根治 `P1-5`；`git rm docs/architecture-map.html` 并彻底移除 `BLOCKED_ARCHITECTURE_MAP_DRIFT`，全部核心流转文件（含 `handoff-package.mjs`）及 `templates/agents-project.md`（L59）、`docs/feature-map.json`、`docs/TDD.md`、`references/survey.md`（L39,77）、`references/collaboration.md`、`README*.md`、`.gitattributes`、`AGENTS.md`、`scripts/review.mjs`/`survey.mjs`/`survey-gap-rules.mjs`/`review-helpers.mjs`/`artifact-executors.mjs`/`equip-bootstrap.mjs`/3 份 `SKILL.md` 及强断言夹具（`fixtures-doc-contract-parity.mjs:76-79,176-180`、`fixtures-equip.mjs:238,272` 与全部 52 份 `fixtures-*.mjs` + `test-shared.mjs`）清零旧耦合。
- [x] C2: 5 类官僚正则与空壳测试生成彻底清退且整删僵尸文件（对应总控 PRD `C4`）：删除 `issue-quality.mjs` 5 段正则与 `flow-sandbox.mjs:376-420` 工单合成器；删除 `doc-substantive.mjs` 反引号/驼峰计数并将 `PLACEHOLDER_TEXT_RE`、`extractPlanDocRefsFromText` 等非正则结构工具无损迁至 `doc-snapshot.mjs (new)`（同步 `preflight-kernel-parity.mjs:58`、`docs/feature-map.json` 及全部生产/测试导入方）后整文件删除 `doc-substantive.mjs` 与 `issue-quality.mjs`（确保 0 个 0 入度库文件触发 `scanDeadProdLibModules`）；删除 `flow-sandbox.mjs:748-755` Case 3 事后补 Todo；`intake-triage.mjs` 相似度降级为提示；`dev-iterate` 删除空壳存在性测试生成并打通 `run -> cycle` 自动触发与 `defectKey` 去重。
- [x] C3: `worktree-deps.mjs` 迁移与结构防腐门禁落地（对应总控 PRD `C4`）：`kit/skills/lib/worktree-deps.mjs (new)` 完成迁移且全部 9 处生产调用方（含 `flow-inspect`/`flow-sync`/`flow-trial-merge`/`review-diff`）、`docs/feature-map.json`、`cli-parity.mjs:47` 及受影响夹具同步更新；`preflight-kernel-parity.mjs` 开闸 `Plumbing -> Porcelain = 0`、扇出上限与反 `-helpers/-ops/-state` 伪拆分棘轮，且在 `preflight-suite.mjs:570` 与 `preflight-kernel-parity.mjs` 双处同步纯声明数据表（`CommandSpec` / `ERROR_CATALOG`）800L 豁免；`git-fast === git-cli` 等价契约通过；复用 Wave A `kit/skills/lib/toml-lite.mjs (new)`；`static-gates-lexer.mjs` 收口为行级 AI 越权薄兜底。
- [x] C4: 全仓剩余全部 CLI 完成 `CommandSpec` 迁移与 75 存量码收口（对应总控 PRD `C4`）：剩余 10 套 `ENTRY_SPECS`（含 `iterate.mjs`、`doc-plan.mjs`、`govern-audit.mjs`、`edit-gate.mjs`、`doc-locate.mjs`、`repo-map.mjs`、`flow-intake.mjs`、`worktree-deps.mjs`、`govern-retro.mjs`、`verify-tools.mjs`）+ `HAND_ROLLED_SPECS`（`scripts/handoff.mjs`）全部迁入 `CommandSpec`（与 Wave B 合计达成 12+1 套与 6 套 `SUBCOMMAND_META` 100% 覆盖），全仓 75 个存量未入册 `BLOCKED_*` 100% 登记入 `exit-codes.mjs` 与闭集 `emitBlock()`，且 `cli-parity.mjs`/`subcommand-parity.mjs` 适配器全绿。
- [x] C5: 新夹具以功能域命名 `scripts/dev/fixtures-visual-debloat-contracts.mjs (new)` 零触发 `PROCESS_ARTIFACT_FILENAME_RE`，全部触达生产文件严格 `<= 800` 行（双处同步豁免的纯数据声明表除外）且 `SCC = 0`，运行 `node scripts/equip.mjs .`、`node scripts/compose-agents.mjs .` 与 `node scripts/sync-toc.mjs README.md README.en.md --check` 后，全套仓库门禁（`preflight`/`gap-coverage`/`fixtures`/`cli-parity`/`subcommand-parity`/`exit-code-parity`/`bench`/`equip --check`/`compose-agents --check`/`review`/`govern-audit`/`verify-injections --jobs 4`）全绿。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`。
- **高风险路径**：`kit/`、`scripts/lib/`、`AGENTS.md`、`.gitattributes`、`scripts/dev/preflight.mjs`。
- **故障注入预演**：独立审查对 `VisualViewModel v1`（注入已合并仍标 `待重审`）、`Plumbing -> Porcelain = 0` 守卫（注入 `lib/` 反向导入 `dev-flow/scripts/`）与 `git-fast === git-cli` 契约执行故障注入，并跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- 已确认（Critic R1 拆分与补全）：由原合并版 Wave C 拆分独立形成本切片（`Wave C1`），补全全部入库 HTML 调用方、`PLACEHOLDER_TEXT_RE` 迁移与 `preflight-kernel-parity.mjs:58`、`worktree-deps.mjs` 全部 9 处直接调用方及全仓 12 `ENTRY_SPECS` + `scripts/handoff.mjs` `CommandSpec` 100% 覆盖。
- 已确认（Critic R2 退回闭环修订）：新夹具更名为 `scripts/dev/fixtures-visual-debloat-contracts.mjs (new)` 避开 `PROCESS_ARTIFACT_FILENAME_RE`（`c1`）；补全 5 处漏列入库 HTML 真源（`templates/agents-project.md`、`docs/architecture-map.html`、`docs/feature-map.json`、`references/survey.md`、`fixtures-doc-contract-parity.mjs`/`fixtures-equip.mjs`）及 `docs/TDD.md`/`references/collaboration.md`/`README*.md`；实盘清点并全量列入全部 74 份 `scripts/dev/` 导入/引用/注入文件（含 `test-shared.mjs`/`fixtures-helpers.mjs`）；明示迁出非正则导出后整文件删除 `doc-substantive.mjs` 与 `issue-quality.mjs`（零 0 入度僵尸文件）；纳入 `scripts/dev/preflight-suite.mjs` 双处同步纯声明数据表 800L 豁免。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：Visual 层压缩为 4 文件 / 1,674 行（`visual-viewmodel.mjs` 519L、`visual-html.mjs` 317L、`visual-brief.mjs` 330L、`visual-brief-store.mjs` 508L），删除 `docs/architecture-map.html` 与 `BLOCKED_ARCHITECTURE_MAP_DRIFT`；`doc-snapshot.mjs` 与 `master-criteria-sync.mjs` 承接非正则结构导出并整删 `doc-substantive.mjs` 与 `issue-quality.mjs`；`worktree-deps.mjs` 迁入 `kit/skills/lib/`；`preflight-kernel-parity.mjs` 开启 `Plumbing -> Porcelain = 0`、相对导入扇出上限与反伪拆分棘轮，并与 `preflight-suite.mjs` 双处同步纯数据表 800L 豁免；完成剩余 10 套 `ENTRY_SPECS` + `scripts/handoff.mjs` 向 `CommandSpec` 迁移与 66 项未入册 `BLOCKED_*` 收口（总计 128 项全在册）；同步注销被删旧实现的 43 条逐字注入条目，将 `VERBATIM_INJECTION_RATCHET_MAX` 下调至 `628` 并全部抓红。
- **与草案的差异**：`collectMasterPrdSpecTexts` 与 `evaluateMasterPrdClosureState` 同步收敛进 `kit/skills/lib/master-criteria-sync.mjs` 并从 `doc-snapshot.mjs` 重导出，以保持 `doc-snapshot.mjs <= 800L`；同步清理已无调用方的 `scripts/dev/cdp-helper.mjs` 与 5 份纯旧 Visual 夹具及对应 5 份旧注入数据文件；`doc-graph.mjs` `unaccounted-doc` 保留顶层根文档与 `docs/`、`references/` 托管范围，避免误伤根级常青文档校验。
- **关联同步文件**：`.agents/skills/`（`equip.mjs .`）、`AGENTS.md`（`compose-agents.mjs .`）、`README.md` / `README.en.md`（`sync-toc.mjs`）、`docs/TDD.md`、`docs/feature-map.json`、`references/survey.md`、`references/collaboration.md`、`references/version-control.md`、`.gitattributes`、`templates/agents-project.md`、`scripts/dev/fixtures-visual-debloat-contracts.mjs` 及全部受影响夹具与注入数据表。
