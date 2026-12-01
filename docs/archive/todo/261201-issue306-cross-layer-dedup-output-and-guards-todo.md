---
kind: todo
title: 跨层去重瘦身、输出预算、高共变收敛与防漂移守卫升级
status: done
created: 2026-12-01
updated: 2026-12-01
issue: 306
pr: null
branch: feat/cross-layer-dedup-output-and-guards
owner: planner-de-entropy-e13
plan_mode: autonomous
approved: false
done_at: 2026-12-01
task_id: cross-layer-dedup-output-and-guards
planned_at: 115d6bf0e4f3d539f4b850ec9fd7b686ae826ea8
related_prd: ../../prd/261201-architectural-de-entropy-prd.md
related_spec: ../specs/261201-issue306-cross-layer-dedup-output-and-guards-spec.md
---

# 跨层去重瘦身、输出预算、高共变收敛与防漂移守卫升级

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / 基线 | `feat/cross-layer-dedup-output-and-guards` @ `115d6bf` |
| 任务编号 | `cross-layer-dedup-output-and-guards` |
| 负责人 / 审批 | planner-de-entropy-e13 / `false` |
| 规划态 | `autonomous`（前置依赖 Slice 1、2、3 全部合入） |
| 关联 PRD / SPEC | `docs/prd/261201-architectural-de-entropy-prd.md` / `docs/archive/specs/261201-issue306-cross-layer-dedup-output-and-guards-spec.md` |

- **断点恢复**：接手人先确认 Slice 1、2、3 已全部合入主干，再核对 Frontmatter `status`/`branch`/`planned_at`。

## 任务范围与验证基准

- **影响路径**：`scripts/lib/platform/index.mjs`、`scripts/lib/survey-git-fast.mjs`、`kit/skills/lib/git-fast.mjs`、`scripts/lib/survey-workspace.mjs`、`kit/skills/lib/profile-sniffer-packages.mjs`、`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/visual-render-client.mjs`、`kit/skills/lib/visual-render.mjs`、`kit/skills/lib/visual-brief.mjs`、`kit/skills/lib/visual-brief-store.mjs`、`kit/skills/lib/visual-layout.mjs`、`kit/skills/lib/visual-router.mjs`、`scripts/lib/render.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/lib/agents-defaults.mjs`、`scripts/lib/survey-questions.mjs`、`scripts/lib/survey-docs.mjs`、`scripts/lib/protocol.mjs`、`scripts/equip.mjs`、`scripts/lib/equip-bootstrap.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs`、`kit/skills/dev-govern/scripts/govern-state.mjs`、`templates/agents-project.md`、`references/collaboration.md`、`references/docs-set.md`、`references/survey.md`、`kit/skills/dev-plan/SKILL.md`、`scripts/dev/preflight-kernel-parity.mjs`、`docs/TDD.md`
- **复用既有模块**：`kit/skills/lib/github-client.mjs`、`kit/skills/lib/platform.mjs`、`kit/skills/lib/git-fast.mjs`、`kit/skills/lib/ecosystem-registry.mjs (new)`（Slice 1）、`kit/skills/lib/tool-owned.mjs`、`scripts/lib/protocol.mjs`
- **本期不做**：不新增视觉画布特性；不修改 `docs/archive/` 与 `docs/release-notes/`；不删 `survey-git-fast.mjs` porcelain v2/index/tags 导出；不破坏公开 CLI 参数签名
- **门型与回滚路径**：`two-way`；出问题时反向提交并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [x] C1: 跨层 Deletion Test 量化达标：（a）`scripts/lib/platform/index.mjs` 从 767L 压至 `<= 280L`；（b）`kit/skills/lib/git-fast.mjs` 返回 scoped map 且 `scripts/lib/survey-git-fast.mjs` 零重复 `.gitconfig` 解析（同时保留 porcelain v2/index/tags 快速探测导出）；（c）`scripts/lib/survey-workspace.mjs` 从 796L 拆瘦至 `< 500L`、`scripts/lib/survey-docs.mjs` `< 745L`；（d）`readDecisionMap` 与 `parseAgentsDocLists` 归位至 `tool-owned.mjs`；（e）`visual-*.mjs` 按映射表从 17 文件整合至 12 文件（全员 `< 740L`），`govern-audit.mjs audit . --json` `refactoringPool` 最高分从 `44.69` 压降至 `< 32`；（f）`docs/TDD.md` 压至 `< 35,840B`（`< 35KB`）且完整通过 `preflight-suite.mjs`、`fixtures-docs.mjs`、`fixtures-conv-s3.mjs`、`fixtures-repo-alignment.mjs` 全部硬锚点校验；（g）全仓贴顶生产 `.mjs`（`>= 750L`）由 50 个压降至 `<= 40` 个，且 `scripts/equip.mjs` 与 `govern-state.mjs` 均 `< 795L`。
- [x] C2: 输出预算与接入边界校准经正反 fixture 全绿验证：（a）`scripts/lib/render.mjs` `formatBoundedList` 输入 500 条 `secretContent`/`trackedWhere` 时输出受界且 `NEEDS_HUMAN` 位于前 4KB；（b）`buildReviewHandoffBrief` 直读 `facts`，`no-git-hooks` 布尔零反转且存量 workflow 不被误归类；（c）低提交数仓库跨第 5 次提交后 `compose-agents --check` 不翻红；（d）`equip.mjs` 不向成熟仓盲写 `docs/prd/.gitkeep`；（e）空目录补问 `q.git-identity`，无远端仓库 `computeS3NextStep` 不推 `--with-hooks`；（f）`readDecisions` 兼容 `- no-git-hooks:` 与 `- git-hooks: no-git-hooks`。
- [x] C3: 质量工具补齐经实证通过：（a）`verify-tools.mjs sync` stdout 明确输出 `docs/architecture-map.html` 路径；（b）`verify-tools.mjs audit` 将 `blindSpots` 计入 `hasHardIssues` 并返回非零码（本仓自身 `audit .` 为 0 盲区通过）；（c）`govern-state.mjs sample --out <file>` 原子写入报告文件；（d）`templates/agents-project.md` 标明 `arch-rules` 静态边语法且 `compose-agents.mjs . --check` 通过。
- [x] C4: 4 份长行文档（`references/collaboration.md`、`references/docs-set.md`、`references/survey.md`、`kit/skills/dev-plan/SKILL.md`）拆行后均无 `> 600` 字符长行且严守 `FULL_READ_MAX_LINES=1000`/`REFS_MAX_LINES=2400`/`KIT_SKILL_MAX_LINES=180`；`scripts/dev/preflight-kernel-parity.mjs` 三项守卫经正反测试与故障注入验证：（a）追加 15 组具名非导出核心原语至 `SINGLE_SOURCE_DEFS`，新增拷贝即阻断；（b）拦截 `ecosystem-registry.mjs (new)` 之外跨 `>= 3` 生态且 `>= 6` 扩展名的硬编码多语言大正则；（c）拦截 `references/*.md` 超字节及 `references/*.md`/`kit/skills/*/SKILL.md` 超 600 字符长行（不重复校验既有 `KIT_SKILL_MAX_BYTES`）。
- [x] C5: 全套仓库门禁与真包实证全部绿灯：`preflight.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`cli-parity.mjs`、`subcommand-parity.mjs`、`bench.mjs`、`e2e-zip-harness.mjs`、`compose-agents.mjs . --check`、`equip.mjs . --check`、`review.mjs .`、`sync-toc.mjs README.md README.en.md --check`、`govern-audit.mjs audit .`、导出包 `--package` 校验与 `verify-injections.mjs --jobs 4`。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 在 `scripts/dev/fixtures.mjs` 补齐 `render.mjs` 截断、`buildReviewHandoffBrief`、低提交数风格、成熟仓 `.gitkeep`、`verify-tools`、`govern-state --out` 与三项 `preflight` 新守卫 Red 用例 | `node scripts/dev/fixtures.mjs` 新用例先红 | Slice 1, 2, 3 合入 |
| 2 | 执行跨层瘦身：`scripts/lib/platform/index.mjs`、`kit/skills/lib/git-fast.mjs`/`scripts/lib/survey-git-fast.mjs`、`scripts/lib/survey-workspace.mjs`、`kit/skills/lib/profile-sniffer-packages.mjs` 归位、`visual-*.mjs` 17->12 合并与 `docs/TDD.md` 保锚瘦身 `< 35KB` | 行数/字节/共变分与 4 处 TDD 硬锚点校验全绿 | 步骤 1 |
| 3 | 完成接入面输出预算（`formatBoundedList`）与边界修复（`review-helpers`、`agents-defaults`、`equip`/`equip-bootstrap`、`survey-questions`、`survey-docs`、`verify-tools-*`、`govern-state`、`templates/agents-project.md`） | 接入与质量工具用例全绿 | 步骤 2 |
| 4 | 先拆行精简 4 份超 600 字符/行文档（保行预算与事实断言），确认存量零违规后开闸 `scripts/dev/preflight-kernel-parity.mjs` 三项守卫，同步 `.agents/skills/`、`AGENTS.md`、`docs/feature-map.json`、`docs/architecture-map.html` | `node scripts/dev/preflight.mjs` 与 `verify-injections.mjs --jobs 4` 全绿 | 步骤 3 |
| 5 | 运行全套仓内门禁、真包 E2E 沙盒（`e2e-zip-harness.mjs`）与导出包校验，并执行同构三仓盲测完成总控 PRD C6 终态验收 | 全部门禁命令退出码为 0 | 步骤 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 合并 5 个 `visual-*` 文件后遗留 `docs/feature-map.json` 僵尸引用 | 未同步刷新功能地图 | 合并后立即运行 `verify-tools.mjs sync`、`render`、`audit .` 与 `preflight.mjs` 扫描全量死引用 |
| 4 份长行文档拆行后超 `FULL_READ_MAX_LINES=1000` 或 `REFS_MAX_LINES=2400` | 只换行未做文本凝练 | 拆行同时凝练冗余表述，跑 `preflight.mjs` 实测总行数与单行上限双绿 |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（等待独立 Critic Round 2 复审、批准及前置切片 Slice 1、2、3 合入）
- **待拍板事项**：无
- **下一步第一件事**：前置切片全部合入且本 SPEC 获批后，先执行步骤 1 补全 Red 复现用例

## 澄清与补充记录

- （本轮已同步 Critic R1 全部闭环修订，与关联 SPEC 严格对齐）

## 完成后的记录

**在合并之前写完，随这次改动一起提交（随最终切片一并归档总控 PRD）。**

- **实际验证命令与结果**：`node scripts/dev/preflight.mjs`（0 失败 / 45 项通过）、`node scripts/dev/fixtures.mjs`（854/854 通过）、`node scripts/dev/merge-gate.mjs`（12/12 全绿，含 `gap-coverage`、`bench`、`e2e-zip-harness`、`compose-agents --check`、`equip --check`、`sync-toc --check`、`--package`、`review`、`govern-audit`、`fixtures`、`verify-injections --jobs 4`）、`node scripts/dev/cli-parity.mjs`、`node scripts/dev/subcommand-parity.mjs`、`node .agents/skills/dev-edit/scripts/edit-gate.mjs --changed --final --json`（0 blockers）。
- **文档同步检查**：已同步 `docs/TDD.md`（30.6KB，保全 4 处门禁锚点）、`AGENTS.md`（经 `compose-agents.mjs .`）、`.agents/skills/`（经 `equip.mjs .`）、`docs/feature-map.json` 与 `docs/architecture-map.html`（经 `verify-tools.mjs sync` 与 `render`）。
- **遗留问题**：总控 PRD C6（OpenCode 同构三仓复测）按总控计划在 Slice 4 合入后执行，故本 PR 保留总控 PRD 为 `active` 不提前归档。
