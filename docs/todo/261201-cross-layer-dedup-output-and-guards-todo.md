---
kind: todo
title: 跨层去重瘦身、输出预算、高共变收敛与防漂移守卫升级
status: draft
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
branch: feat/architectural-de-entropy
owner: planner-de-entropy-e13
plan_mode: autonomous
approved: false
done_at: null
task_id: cross-layer-dedup-output-and-guards
planned_at: 115d6bf0e4f3d539f4b850ec9fd7b686ae826ea8
related_prd: ../prd/261201-architectural-de-entropy-prd.md
related_spec: ../specs/261201-cross-layer-dedup-output-and-guards-spec.md
---

# 跨层去重瘦身、输出预算、高共变收敛与防漂移守卫升级

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / 基线 | `feat/architectural-de-entropy` @ `115d6bf` |
| 任务编号 | `cross-layer-dedup-output-and-guards` |
| 负责人 / 审批 | planner-de-entropy-e13 / `false` |
| 规划态 | `autonomous`（前置依赖 Slice 1、2、3 全部合入） |
| 关联 PRD / SPEC | `docs/prd/261201-architectural-de-entropy-prd.md` / `docs/specs/261201-cross-layer-dedup-output-and-guards-spec.md` |

- **断点恢复**：接手人先确认 Slice 1、2、3 已全部合入主干，再核对 Frontmatter `status`/`branch`/`planned_at`。

## 任务范围与验证基准

- **影响路径**：`scripts/lib/platform/index.mjs`、`scripts/lib/survey-git-fast.mjs`、`kit/skills/lib/git-fast.mjs`、`scripts/lib/survey-workspace.mjs`、`kit/skills/lib/profile-sniffer-packages.mjs`、`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/visual-*.mjs`、`docs/TDD.md`、`scripts/lib/render.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/lib/agents-defaults.mjs`、`scripts/lib/survey-questions.mjs`、`scripts/lib/survey-docs.mjs`、`scripts/equip.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs`、`kit/skills/dev-govern/scripts/govern-state.mjs`、`templates/agents-project.md`、`scripts/dev/preflight-kernel-parity.mjs`
- **复用既有模块**：`kit/skills/lib/github-client.mjs`、`kit/skills/lib/platform.mjs`、`kit/skills/lib/git-fast.mjs`、`kit/skills/lib/ecosystem-registry.mjs (new)`（Slice 1）、`kit/skills/lib/tool-owned.mjs`
- **本期不做**：不新增视觉画布特性；不修改 `docs/archive/` 与 `docs/release-notes/`；不破坏公开 CLI 参数签名
- **门型与回滚路径**：`two-way`；出问题时反向提交并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [ ] C1: 跨层 Deletion Test 量化达标：（a）`scripts/lib/platform/index.mjs` 从 767 行瘦身至 `<= 280` 行且复用 `kit/skills/lib/github-client.mjs`/`platform.mjs`；（b）`kit/skills/lib/git-fast.mjs` 返回 scoped config map 且 `scripts/lib/survey-git-fast.mjs` 零重复 `.gitconfig` 解析；（c）`scripts/lib/survey-workspace.mjs` 从 796 行拆瘦至 `< 500` 行；（d）`readDecisionMap` 与 `parseAgentsDocLists` 归位至 `tool-owned.mjs`；（e）`visual-*.mjs` 文件数由 17 降至 `<= 12` 且 `govern-audit` `refactoringPool` 最高共变分显著下降；（f）`docs/TDD.md` 字节数 `< 35,840` 字节（`< 35KB`）；（g）全仓贴顶生产 `.mjs` 文件（`>= 750` 行）由 50 个压降至 `<= 35` 个。
- [ ] C2: 输出预算与接入边界校准经正反 fixture 全绿验证：（a）`scripts/lib/render.mjs` `formatBoundedList` 在输入 500 条 `secretContent`/`trackedWhere` 时总输出受界且 `NEEDS_HUMAN` 位于前 4KB；（b）`buildReviewHandoffBrief` 直读 `facts`，`no-git-hooks` 布尔判断零反转且存量 workflow 不被误归类为本工具新增；（c）低提交数仓库跨第 5 次提交后 `compose-agents --check` 不意外翻红；（d）`equip.mjs` 不向成熟仓盲写 `docs/prd/.gitkeep`；（e）空目录触发 `q.git-identity`，无远端仓库 `computeS3NextStep` 不推 `--with-hooks`；（f）`readDecisions` 同时识别 `- no-git-hooks:` 与 `- git-hooks: no-git-hooks`。
- [ ] C3: 质量工具补齐经实证通过：（a）`verify-tools.mjs sync` stdout 明确输出 `docs/architecture-map.html` 路径；（b）`verify-tools.mjs audit` 在存在 `blindSpots` 时 `hasHardIssues === true` 并返回非零退出码（本仓自身 `audit .` 为 0 盲区绿灯）；（c）`govern-state.mjs sample --out <file>` 正常原子写入报告文件；（d）`templates/agents-project.md` 标明 `arch-rules` 静态边语法且 `compose-agents.mjs . --check` 通过。
- [ ] C4: `scripts/dev/preflight-kernel-parity.mjs` 三项新机械守卫经正反测试与故障注入验证：（a）在非授权模块新增重复非导出核心原语即被阻断；（b）在 `ecosystem-registry.mjs` 之外新增含 `>= 6` 扩展名的多语言大正则即被阻断；（c）向 `references/*.md` 或 `kit/skills/*/SKILL.md` 注入超字节或超单行长度内容即被阻断。
- [ ] C5: 全套仓库门禁与真包实证全部绿灯：`preflight.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`bench.mjs`、`e2e-zip-harness.mjs`、`compose-agents.mjs . --check`、`equip.mjs . --check`、`review.mjs .`、`sync-toc.mjs README.md README.en.md --check`、`govern-audit.mjs audit .`、导出包 `--package` 校验与 `verify-injections.mjs --jobs 4`。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 在 `scripts/dev/fixtures.mjs` 补齐 `render.mjs` 截断、`buildReviewHandoffBrief`、低提交数风格、成熟仓 `.gitkeep`、`verify-tools`、`govern-state --out` 与三项 `preflight` 新守卫 Red 用例 | `node scripts/dev/fixtures.mjs` 新用例先红 | Slice 1, 2, 3 合入 |
| 2 | 执行跨层瘦身：`scripts/lib/platform/index.mjs`、`kit/skills/lib/git-fast.mjs`/`scripts/lib/survey-git-fast.mjs`、`scripts/lib/survey-workspace.mjs`、`kit/skills/lib/profile-sniffer-packages.mjs` 归位、`visual-*` 合并与 `docs/TDD.md` 瘦身 | 行数与字节量化指标达标，`fixtures.mjs` 全绿 | 步骤 1 |
| 3 | 完成接入面输出预算（`formatBoundedList`）与边界修复（`review-helpers`、`agents-defaults`、`equip`、`survey-questions`、`survey-docs`、`verify-tools-*`、`govern-state`、`templates/agents-project.md`） | 接入与质量工具用例全绿 | 步骤 2 |
| 4 | 上线 `scripts/dev/preflight-kernel-parity.mjs` 三项防回潮守卫并同步 `.agents/skills/`、`AGENTS.md`、`docs/feature-map.json`、`docs/architecture-map.html` | `node scripts/dev/preflight.mjs` 与 `verify-injections.mjs --jobs 4` 全绿 | 步骤 3 |
| 5 | 运行全套仓内门禁、真包 E2E 沙盒（`e2e-zip-harness.mjs`）与导出包校验，触发全仓三仓盲测终态验收 | 全部门禁命令退出码为 0 | 步骤 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 合并 `visual-*` 文件后遗留 `docs/feature-map.json` 或测试导入断链 | 未同步更新导入与功能地图 | 合并后立即运行 `verify-tools.mjs sync`、`render`、`audit .` 与 `preflight.mjs` 扫描全量死引用 |
| 新增三项 `preflight-kernel-parity.mjs` 守卫误伤既有合法文件 | 阈值未先校准存量基线 | 守卫上线前先在当前仓库全量试跑，优先删净违规源头，仅对极少数合理例外设显式注释白名单 |

## 断点与遗留决策

- **当前状态**：`draft`（等待独立 Critic 内审、批准及前置切片 Slice 1、2、3 合入）
- **待拍板事项**：无
- **下一步第一件事**：前置切片全部合入且本 SPEC 获批后，先执行步骤 1 补全 Red 复现用例

## 澄清与补充记录

- （本轮无额外澄清补充）

## 完成后的记录

**在合并之前写完，随这次改动一起提交（随最终切片一并归档总控 PRD）。**

- **实际验证命令与结果**：待实现阶段补齐
- **文档同步检查**：待实现阶段补齐
- **遗留问题**：待实现阶段补齐
