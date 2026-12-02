---
kind: todo
title: Wave C1 Visual 翻转、官僚正则清退、结构防腐与全仓 CLI 收口
status: done
created: 2026-12-01
updated: 2026-12-02
issue: 316
pr: 317
branch: feat/nextgen-wave-c1-visual-debloat-contracts
owner: planner-nextgen-e14
approved: false
done_at: 2026-12-02
task_id: nextgen-wave-c1-visual-debloat-contracts
planned_at: 040e4f8c0d34f6402e67ac709def42c773de1d91
related_prd: ../../prd/261201-nextgen-control-plane-prd.md
related_spec: ../specs/261201-issue316-nextgen-wave-c1-visual-debloat-contracts-spec.md
plan_mode: autonomous
---

# Wave C1 Visual 翻转、官僚正则清退、结构防腐与全仓 CLI 收口

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-01` / `2026-12-02` |
| 分支 / 基线 | `feat/nextgen-wave-c1-visual-debloat-contracts` @ `040e4f8` |
| 任务编号 | `nextgen-wave-c1-visual-debloat-contracts` |
| 负责人 / 审批 | planner-nextgen-e14 / `false` |
| 规划态 | `autonomous`（前置依赖：Wave A、Wave B 合入后启动） |
| 关联 PRD / SPEC | `docs/prd/261201-nextgen-control-plane-prd.md` / `docs/archive/specs/261201-issue316-nextgen-wave-c1-visual-debloat-contracts-spec.md` |

- **断点恢复**：接手人先确认 Wave A 与 Wave B 均已合入主干，再核对 Frontmatter `status`/`branch`/`planned_at`。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/visual-viewmodel.mjs (new)`、`kit/skills/lib/visual-html.mjs (new)`、`kit/skills/lib/doc-snapshot.mjs (new)`、`kit/skills/lib/worktree-deps.mjs (new)`、17 份既有 Visual/静态副图/入库 HTML 文件、`kit/skills/lib/handoff-package.mjs`、`kit/skills/lib/plan-next.mjs`、`kit/skills/lib/doc-plan-clarify.mjs`、`kit/skills/lib/gate-receipt.mjs`、`kit/skills/lib/workflow-helpers.mjs`、`kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/static-gates.mjs`、`kit/skills/lib/static-gates-lexer.mjs`、`kit/skills/lib/feature-map.mjs`、`kit/skills/lib/feature-map-graph.mjs`、`kit/skills/lib/git-fast.mjs`、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/issue-quality.mjs`（整删）、`kit/skills/lib/doc-substantive.mjs`（整删）、`kit/skills/lib/intake-triage.mjs`、`kit/skills/lib/pending-decisions.mjs`、`kit/skills/lib/doc-shape.mjs`、`kit/skills/lib/doc-graph.mjs`、`kit/skills/lib/docs.mjs`、`kit/skills/lib/doc-requirements.mjs`、`kit/skills/lib/critique-rounds.mjs`、`kit/skills/lib/escalation.mjs`、`kit/skills/lib/issue-template-hydrate.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/lib/plan-index.mjs`、`kit/skills/dev-flow/scripts/worktree-deps.mjs`、`flow-cleanup.mjs`、`flow-inspect.mjs`、`flow-lifecycle-finalize.mjs`、`flow-lifecycle-helpers.mjs`、`flow-lifecycle-hooks.mjs`、`flow-next.mjs`、`flow-sandbox.mjs`、`flow-start-helpers.mjs`、`flow-sync.mjs`、`flow-trial-merge.mjs`、`flow-intake.mjs`、`flow-issue-core.mjs`、`kit/skills/dev-explore/scripts/doc-locate.mjs`、`repo-map.mjs`、`kit/skills/dev-explore/SKILL.md`、`kit/skills/dev-plan/scripts/doc-plan*.mjs`、`doc-audit*.mjs`、`kit/skills/dev-edit/scripts/edit-gate.mjs`、`kit/skills/dev-govern/scripts/govern-audit.mjs`、`govern-retro.mjs`、`govern-checks-hygiene.mjs`、`kit/skills/dev-govern/SKILL.md`、`kit/skills/dev-verify-tools/scripts/verify-tools*.mjs`、`kit/skills/dev-verify-tools/SKILL.md`、`kit/skills/dev-review/scripts/review-diff.mjs`、`review-empirical-state.mjs`、`review-pr.mjs`、`kit/skills/dev-iterate/scripts/iterate*.mjs`、`scripts/review.mjs`、`scripts/survey.mjs`、`scripts/handoff.mjs`、`scripts/lib/survey-docs.mjs`、`survey-gap-rules.mjs`、`review-helpers.mjs`、`artifact-executors.mjs`、`equip-bootstrap.mjs`、`templates/agents-project.md`、`docs/architecture-map.html`（`git rm`）、`docs/feature-map.json`、`docs/TDD.md`、`references/survey.md`、`references/collaboration.md`、`README.md`、`README.en.md`、`.gitattributes`、`AGENTS.md`、`scripts/dev/preflight-suite.mjs`、`scripts/dev/preflight-kernel-parity.mjs`、`scripts/dev/cli-parity.mjs`、`scripts/dev/subcommand-parity.mjs`、`scripts/dev/test-shared.mjs`、`scripts/dev/fixtures-helpers.mjs`、`scripts/dev/fixtures-doc-contract-parity.mjs`、`scripts/dev/fixtures-equip.mjs` 及全部 50 份静态/字符串引用 `fixtures-*.mjs` 与 22 份 `injections-data-*.mjs`（精确清单见 SPEC `scope_files`）、`scripts/dev/fixtures-visual-debloat-contracts.mjs (new)`、`scripts/dev/fixtures.mjs`
- **复用既有模块**：`kit/skills/lib/toml-lite.mjs (new)`（Wave A 新增）、`kit/skills/lib/repo-adapter.mjs (new)`（Wave B 新增）、`kit/skills/lib/cli-envelope.mjs (new)`（Wave B 新增）、`kit/skills/lib/command-spec.mjs (new)`（Wave B 新增）、`kit/skills/lib/signals.mjs`
- **本期不做**：不新增 `pf-run.mjs`/`guard`/`flow ship`/`--adopt-dirty`/`--use-current-workspace`/`flow start --delivery plan-only`（Wave C2）；不删 `cli-parity.mjs`/`subcommand-parity.mjs`（Wave D）
- **门型与回滚路径**：`two-way`；出问题时 `git revert` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [x] C1: Visual 层翻转单向只读 `VisualViewModel v1` 并彻底清净入库 HTML 真源（对应总控 PRD `C4`）：Visual 相关生产代码压降至 `<= 5` 文件 / `<= 1,800` 行，离线 `file://` 可读并保留 2+1 真实数据视图；严格单调状态优先级根治 `P1-5`；`git rm docs/architecture-map.html` 并彻底移除 `BLOCKED_ARCHITECTURE_MAP_DRIFT`，全部核心流转文件（含 `handoff-package.mjs`）及 `templates/agents-project.md`（L59）、`docs/feature-map.json`、`docs/TDD.md`、`references/survey.md`（L39,77）、`references/collaboration.md`、`README*.md`、`.gitattributes`、`AGENTS.md`、`scripts/review.mjs`/`survey.mjs`/`survey-gap-rules.mjs`/`review-helpers.mjs`/`artifact-executors.mjs`/`equip-bootstrap.mjs`/3 份 `SKILL.md` 及强断言夹具（`fixtures-doc-contract-parity.mjs:76-79,176-180`、`fixtures-equip.mjs:238,272` 与全部 52 份 `fixtures-*.mjs` + `test-shared.mjs`）清零旧耦合。
- [x] C2: 5 类官僚正则与空壳测试生成彻底清退且整删僵尸文件（对应总控 PRD `C4`）：删除 `issue-quality.mjs` 5 段正则与 `flow-sandbox.mjs:376-420` 工单合成器；删除 `doc-substantive.mjs` 反引号/驼峰计数并将 `PLACEHOLDER_TEXT_RE`、`extractPlanDocRefsFromText` 等非正则结构工具无损迁至 `doc-snapshot.mjs (new)`（同步 `preflight-kernel-parity.mjs:58`、`docs/feature-map.json` 及全部生产/测试导入方）后整文件删除 `doc-substantive.mjs` 与 `issue-quality.mjs`（确保 0 个 0 入度库文件触发 `scanDeadProdLibModules`）；删除 `flow-sandbox.mjs:748-755` Case 3 事后补 Todo；`intake-triage.mjs` 相似度降级为提示；`dev-iterate` 删除空壳存在性测试生成并打通 `run -> cycle` 自动触发与 `defectKey` 去重。
- [x] C3: `worktree-deps.mjs` 迁移与结构防腐门禁落地（对应总控 PRD `C4`）：`kit/skills/lib/worktree-deps.mjs (new)` 完成迁移且全部 9 处生产调用方（含 `flow-inspect`/`flow-sync`/`flow-trial-merge`/`review-diff`）、`docs/feature-map.json`、`cli-parity.mjs:47` 及受影响夹具同步更新；`preflight-kernel-parity.mjs` 开闸 `Plumbing -> Porcelain = 0`、扇出上限与反 `-helpers/-ops/-state` 伪拆分棘轮，且在 `preflight-suite.mjs:570` 与 `preflight-kernel-parity.mjs` 双处同步纯声明数据表（`CommandSpec` / `ERROR_CATALOG`）800L 豁免；`git-fast === git-cli` 等价契约通过；复用 Wave A `kit/skills/lib/toml-lite.mjs (new)`；`static-gates-lexer.mjs` 收口为行级 AI 越权薄兜底。
- [x] C4: 全仓剩余全部 CLI 完成 `CommandSpec` 迁移与 75 存量码收口（对应总控 PRD `C4`）：剩余 10 套 `ENTRY_SPECS`（含 `iterate.mjs`、`doc-plan.mjs`、`govern-audit.mjs`、`edit-gate.mjs`、`doc-locate.mjs`、`repo-map.mjs`、`flow-intake.mjs`、`worktree-deps.mjs`、`govern-retro.mjs`、`verify-tools.mjs`）+ `HAND_ROLLED_SPECS`（`scripts/handoff.mjs`）全部迁入 `CommandSpec`（与 Wave B 合计达成 12+1 套与 6 套 `SUBCOMMAND_META` 100% 覆盖），全仓 75 个存量未入册 `BLOCKED_*` 100% 登记入 `exit-codes.mjs` 与闭集 `emitBlock()`，且 `cli-parity.mjs`/`subcommand-parity.mjs` 适配器全绿。
- [x] C5: 新夹具以功能域命名 `scripts/dev/fixtures-visual-debloat-contracts.mjs (new)` 零触发 `PROCESS_ARTIFACT_FILENAME_RE`，全部触达生产文件严格 `<= 800` 行（双处同步豁免的纯数据声明表除外）且 `SCC = 0`，运行 `node scripts/equip.mjs .`、`node scripts/compose-agents.mjs .` 与 `node scripts/sync-toc.mjs README.md README.en.md --check` 后，全套仓库门禁（`preflight`/`gap-coverage`/`fixtures`/`cli-parity`/`subcommand-parity`/`exit-code-parity`/`bench`/`equip --check`/`compose-agents --check`/`review`/`govern-audit`/`verify-injections --jobs 4`）全绿。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新增 `scripts/dev/fixtures-visual-debloat-contracts.mjs (new)` 覆盖 Visual 翻转（`P1-5`）、零入库 HTML、官僚正则清退与零僵尸文件、`PLACEHOLDER_TEXT_RE` 迁移、`worktree-deps` 迁移、`Plumbing -> Porcelain = 0`、双处纯数据表 800L 豁免、`git-fast === git-cli` 与全仓 12+1 CLI `CommandSpec` + 75 存量码 Red 用例 | `node scripts/dev/fixtures.mjs --fixture-files fixtures-visual-debloat-contracts.mjs` 先红 | Wave A, Wave B 已合入 |
| 2 | 落盘 `visual-viewmodel.mjs (new)` 与 `visual-html.mjs (new)`，裁撤 17 份旧 Visual/入库 HTML 模块，`git rm docs/architecture-map.html` 并清理全部生产/模板/技能/参考/双语文档（含 `templates/agents-project.md`、`docs/feature-map.json`、`references/survey.md`、`references/collaboration.md`、`docs/TDD.md`、`README*.md`、`.gitattributes`、`AGENTS.md`）与受影响夹具（含 `fixtures-doc-contract-parity.mjs`、`fixtures-equip.mjs`、`test-shared.mjs`、`fixtures-helpers.mjs`） | `P1-5` 与零 import 守卫转绿 | 步骤 1 |
| 3 | 落盘 `doc-snapshot.mjs (new)`（同步 `preflight-kernel-parity.mjs:58`、`docs/feature-map.json` 及全部生产/测试导入方）后整文件删除 `doc-substantive.mjs` 与 `issue-quality.mjs`，清退其余官僚正则与 `dev-iterate` 空壳测试生成、打通 `run -> cycle` | 去正则、`scanDeadProdLibModules` 与 `dev-iterate` 用例转绿 | 步骤 1 |
| 4 | 迁移 `worktree-deps.mjs` 至 `kit/skills/lib/worktree-deps.mjs (new)` 并同步 9 处生产调用方、`docs/feature-map.json`、`cli-parity.mjs:47` 及全部静态导入夹具 | `worktree-deps` 迁移与跨技能零反向导入通过 | 步骤 2 |
| 5 | 完成剩余 10 套 `ENTRY_SPECS`（含 `iterate.mjs`）+ `scripts/handoff.mjs` 迁 `CommandSpec` 与 75 存量码收口，在 `preflight-kernel-parity.mjs` 与 `preflight-suite.mjs:570` 双处同步纯声明数据表 800L 豁免并开闸结构防腐门禁，补 `git-fast === git-cli` 与薄兜底 `static-gates-lexer.mjs`，同 PR 注销 22 份 `injections-data-*.mjs` 被删实现对应旧条目 | 结构防腐、`cli-parity`/`subcommand-parity`/`exit-code-parity` 全绿 | 步骤 3, 4 |
| 6 | 执行 `node scripts/equip.mjs .`、`node scripts/compose-agents.mjs .` 与 `node scripts/sync-toc.mjs README.md README.en.md --check`，跑通全套仓库门禁（`preflight`/`gap-coverage`/`fixtures`/`cli-parity`/`subcommand-parity`/`exit-code-parity`/`bench`/`equip --check`/`compose-agents --check`/`review`/`govern-audit`/`verify-injections --jobs 4`） | 全套门禁退出码均为 `0` | 步骤 5 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 清理 `architecture-map.html` 或整删 `doc-substantive.mjs`/`issue-quality.mjs` 漏掉模板、功能地图或静态导入夹具 | 未同步 `templates/agents-project.md`/`docs/feature-map.json`/`references/survey.md` 或 74 份 `scripts/dev/` 文件 | 严格按 SPEC 全量 `scope_files` 清单逐文件核验并全跑 `fixtures.mjs`、`govern-audit.mjs` 与 `preflight.mjs` |
| 75 存量码收口与 10+1 CLI 迁 `CommandSpec` 触发旧逐字注入失效或两处 800L 门禁打架 | 旧 `injections-data-*` 依赖被删旧实现文本，或漏改 `preflight-suite.mjs:570` | 同 PR 按换轨规则注销旧注入并在 `preflight-suite.mjs:570` 与 `preflight-kernel-parity.mjs` 双处同步纯数据表豁免 |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`
- **待拍板事项**：无
- **下一步第一件事**：运行 `flow.mjs finalize`、`flow.mjs verify --mode gate` 与 `flow.mjs submit` 提审

## 澄清与补充记录

- （按 Critic R1 拆分自原合并版 Wave C；按 Critic R2 退回更名夹具为 `fixtures-visual-debloat-contracts.mjs (new)`、补齐全部 5 处漏列入库 HTML 真源及 74 份 `scripts/dev/` 夹具/注入清单、明示整文件删除 `doc-substantive.mjs`/`issue-quality.mjs` 防 `scanDeadProdLibModules`、双处同步 `preflight-suite.mjs:570` 与 `preflight-kernel-parity.mjs` 纯数据表 800L 豁免。）

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **Round 1 盲审返工闭合（PR #317，4 Must Fix + 2 Should Fix）**：
  - `MF-1`：`kit/skills/lib/visual-viewmodel.mjs` (`buildChurnHotspotsView`) 改为消费真实 `analyzeRepoStaticSync()` 产物（`nodes`/`churn`/`coupling`/`cycles`，保留 `files` 兜底）；`scripts/dev/fixtures-visual-debloat-contracts.mjs` 去除伪造 `analysis.files` mock，改用真实提交历史 + `analyzeRepoStaticSync()` 与 `verify-tools render` E2E 强断言 `churnHotspots.totalFiles >= 2`、`maxChurn >= 2` 且 `activeTabs` 含 `churn-hotspots`。
  - `MF-2`：`kit/skills/lib/visual-html.mjs` 补齐 `I18N['zh-CN'].blueprint`（`变更模块`）与 `I18N.en.blueprint`（`Changed Modules`），回归夹具断言中英文渲染零空 `<h3></h3>`。
  - `MF-3`：`kit/skills/lib/visual-html.mjs` 落地 `sanitizeRenderUri` 协议白名单（仅放行 `http:`/`https:`/`file:` 与安全相对 `./`，显式拦 `javascript:`/`data:`/`vbscript:`/`//`），覆盖 `renderPrototypesPanel` 与导航链接并补正反安全夹具。
  - `MF-4`：保持 `scripts/dev/bench.mjs` 全部阈值不变，从冷启动公共热路径减负（`platform-http.mjs` 懒加载 `node:http`/`node:https`、拆断 `survey`/`review`/`flow` 11–26 个非必要静态模块、复用 `doc-graph`/`doc-locator`/`context-brief` 缓存与 `review.mjs` 并行导入），同基线 `unitMs=91ms` 下全项提速 28–39ms（`flow inspect` `286->251ms`、`survey(self)` `316->282ms`、`review(self)` `383->355ms`、`survey(300)` `184->147ms`）。
  - `SF-1`：`kit/skills/lib/visual-brief.mjs` 按 `masterPrdRel` 过滤并去重 `childSlices`，按 `depends_on` 计算真实拓扑波次并补回归夹具。
  - `SF-2`：如实区分 `verify-tools audit` 本地刷新态与 `--base main` 变更面状态（见下）。
- **实际验证命令与结果**：`preflight.mjs` 46/46 通过（0 失败，`SCC=0`，`Plumbing->Porcelain=0`，Visual 4 文件共 1,772 行 `<= 1,800`）；`gap-coverage.mjs` 21/21 通过；`fixtures.mjs` 819/819 通过（0 失败）；`cli-parity.mjs`、`subcommand-parity.mjs`、`exit-code-parity.mjs`（128 在册码 0 遗漏）全绿；`bench.mjs` 6/6 全绿（余量 +43.3% 至 +95.4%）；`e2e-zip-harness.mjs` 全通；`equip.mjs . --check`、`compose-agents.mjs . --check`、`sync-toc.mjs --check`、`review.mjs .`（0 缺项）、`govern-audit.mjs audit .`（0 critical/high）、`edit-gate.mjs --changed --final`（0 blocker）与 `verify-injections.mjs --jobs 4`（628/628 全部抓红）全绿。
- **`verify-tools` 真实状态**：执行 `verify-tools.mjs run --stale`（12/12 通过）刷新本机仓外基线后，默认 `verify-tools.mjs audit` 为 `0 stale` / `0 zombies` / `0 blindSpots`（23/23）；对比主干 `verify-tools.mjs audit --base main`（不消费本机仓外基线）实报 `15 stale`（对应相对 `main` 有模块改动的 15 个特性验证工具，独立新工作树未先跑 `run --stale` 时行为一致）。
- **文档同步检查**：已运行 `node scripts/equip.mjs .`、`node scripts/compose-agents.mjs .` 与 `node scripts/sync-toc.mjs README.md README.en.md --check`，同步 `docs/TDD.md`、`docs/feature-map.json`、`references/survey.md`、`references/collaboration.md`、`references/version-control.md` 与双语 `README*.md`。
- **遗留问题**：无
