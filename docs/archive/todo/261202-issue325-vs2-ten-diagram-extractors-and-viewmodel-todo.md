---
kind: todo
title: VS-2 十镜头跨语言证据提取器与 VisualViewModel v2 机器真相层
status: done
created: 2026-12-03
updated: 2026-12-03
issue: 325
pr: null
branch: feat/vs2-ten-diagram-extractors-and-viewmodel
owner: planner-vs-e15
owner_account: null
approved: false
done_at: 2026-12-03
task_id: vs2-ten-diagram-extractors-and-viewmodel
planned_at: 48496022d85b068306d062e8f642f9f2c83e33b5
related_prd: ../../prd/261202-visual-studio-and-human-confirm-gate-prd.md
related_spec: ../specs/261202-issue325-vs2-ten-diagram-extractors-and-viewmodel-spec.md
---

# VS-2 十镜头跨语言证据提取器与 VisualViewModel v2 机器真相层

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-03` / `2026-12-03` |
| 分支 / 基线 | `feat/vs2-ten-diagram-extractors-and-viewmodel` @ `4849602` |
| 任务编号 | `vs2-ten-diagram-extractors-and-viewmodel` |
| 负责人 / 审批 | planner-vs-e15 / `false` |
| 规划态 | `plan_mode: autonomous`（前置依赖：`vs1-human-confirm-gate-and-lazy-boundary` 合入后启动，认领总控 PRD `C4`、`C5`） |
| 关联 PRD / SPEC | `docs/prd/261202-visual-studio-and-human-confirm-gate-prd.md` / `docs/archive/specs/261202-issue325-vs2-ten-diagram-extractors-and-viewmodel-spec.md` |

- **断点恢复**：接手人先确认 VS-1 已合入主干，再核对 Frontmatter `status`/`branch`/`planned_at`。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/ci-manifest-parser.mjs`、`kit/skills/lib/state-paths.mjs`、`kit/skills/lib/visual/index.mjs (new)`、`kit/skills/lib/visual/evidence-code.mjs (new)`、`kit/skills/lib/visual/evidence-erd.mjs (new)`、`kit/skills/lib/visual/evidence.mjs (new)`、`kit/skills/lib/visual/semantics.mjs (new)`、`kit/skills/lib/visual/brief-store.mjs (new)`、`kit/skills/lib/visual/brief-extract.mjs (new)`、`kit/skills/lib/visual/viewmodel.mjs (new)`、`kit/skills/lib/visual/brief-controller.mjs (new)`、`kit/skills/lib/plan-next.mjs`、`kit/skills/dev-plan/scripts/{doc-plan,doc-plan-brief}.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`scripts/dev/fixtures-visual-ten-diagrams.mjs (new)`、`scripts/dev/fixtures-visual-debloat-contracts.mjs`、`scripts/dev/fixtures-living-brief.mjs`、`scripts/dev/fixtures-visual-brief-truth.mjs`、`scripts/dev/fixtures.mjs`
- **复用既有模块**：`kit/skills/lib/doc-frontmatter.mjs`（`critiqueTextFingerprint`）、`kit/skills/lib/markdown-scan.mjs`（`scanLines`）、`kit/skills/lib/ci-manifest-parser.mjs`、`kit/skills/lib/state-paths.mjs`、`kit/skills/lib/ecosystem-registry.mjs`、`kit/skills/lib/symbol-index.mjs`、`kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/import-graph.mjs`
- **本期不做**：不实现 Spatial Studio 正交布局、SVG 与交互前端（VS-3）；不新增纯 Node 几何校验器（VS-4）
- **门型与回滚路径**：`two-way`；出问题时 `git revert <merge-sha>` 并重跑 `node scripts/equip.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [x] C1: Layer 1 十镜头跨语言三层证据门控提取器完整落地（对应总控 PRD `C4`）：`ci-manifest-parser.mjs` 导出平台中性 `extractCiPipelineDags(repoRoot)`，`state-paths.mjs` 导出单源 `resolveVisualCacheDir`（含非 Git `.worktrees/.state/` 降级）；`evidence-code.mjs (new)`、`evidence-erd.mjs (new)`、`evidence.mjs (new)` 均 `< 650L`、`SCC = 0` 且零 `FORBIDDEN_PLATFORM_RE` 命中，10 种镜头均按证据准确显隐并修复旧版全部缺陷（含 `workflow` 多根真实 DAG 不造假、`tree` 单层 BFS 权重裁剪、`erd` Go GORM/Rust Diesel 与块扫描、`class` 11 语言+多行 Rust `impl`+`kind`、`sequence` 多入口+`symbol-index` 符号标注、`lifecycle` 两遍跨文件分组、`dataflow` 消费 `extractCiPipelineDags`+Dockerfile 分泳道、`timeline` 有界主线+单源仓外缓存、`waterfall` 实测 span），`fixtures-visual-ten-diagrams.mjs (new)` 全量通过。
- [x] C2: Layer 2 机器真相 Diff、`VisualViewModel v2`、主干 12 项缺陷根治与 Brief 防死锁联动落地（对应总控 PRD `C5`）：文件增删改仅由 Git 机器真相确定、`scanLines` 跳过围栏并过滤 `"无"`、`computeBriefFingerprint` 纳入 `critiqueTextFingerprint`（改元数据不假 `stale`、改正文必 `stale`）、无 `feature-map.json` 自动合成模块图且保留 Churn 热点、`H0->H1->H2` 传播链与中文 `domain.name` 完备、`approveSpec` 保持纯同步且由 `doc-plan.mjs` `async` 入口编排自动刷新与确认闭环、5 处 Brief 联动全通，`fixtures-visual-debloat-contracts.mjs:210` 同步 `schemaVersion: 2` 断言。
- [x] C3: 严守全部结构隔离与平台锁定不变量：全仓保持 `checkPlatformLock` 0 违例、`core -> visual = 0`、`static-entry-import = 0`、`tracked HTML = 0`、`SCC = 0`、`Plumbing -> Porcelain = 0`、`<= 800L/file`、零伪拆分命名、零多生态硬编码大正则违例；运行 `node scripts/equip.mjs .` 后，`preflight.mjs`、`fixtures.mjs`、`bench.mjs`（0ms 冷启动回归）全绿。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新增 `scripts/dev/fixtures-visual-ten-diagrams.mjs (new)` 编写 10 镜头提取、机器真相 Diff、围栏免疫、无 `feature-map` 降级与 Brief 防死锁 Red 用例 | `node scripts/dev/fixtures.mjs --fixture-files fixtures-visual-ten-diagrams.mjs` 先红 | VS-1 已合入 |
| 2 | 在 `ci-manifest-parser.mjs` 新增平台中性 `extractCiPipelineDags(repoRoot)`、在 `state-paths.mjs` 新增 `resolveVisualCacheDir`，并实现 Layer 1 `evidence-code.mjs (new)`、`evidence-erd.mjs (new)`、`evidence.mjs (new)` | 10 镜头跨语言提取与 `checkPlatformLock` 转绿 | 步骤 1 |
| 3 | 实现 Layer 2 `semantics.mjs (new)`、`brief-extract.mjs (new)`、`brief-store.mjs (new)`、`viewmodel.mjs (new)`、`brief-controller.mjs (new)` 与 `index.mjs (new)` | 机器真相 Diff、Churn 保留与主干 12 项缺陷断言转绿 | 步骤 2 |
| 4 | 在 `doc-plan.mjs` `async` 入口接通异步 Brief 编排（保持 `approveSpec` 纯同步）、在 `plan-next.mjs`/`flow-lifecycle-hooks.mjs` 接纯 JSON 轻读，并同步 `fixtures-visual-debloat-contracts.mjs:210`、`fixtures-living-brief.mjs` 与 `fixtures-visual-brief-truth.mjs` | `fixtures-visual-debloat-contracts.mjs` 与 Brief 联动用例全绿 | 步骤 3 |
| 5 | 执行 `node scripts/equip.mjs .` 并跑通 `preflight.mjs`、`fixtures.mjs`、`bench.mjs` 与 `govern-audit.mjs audit .` | 全部门禁退出码均为 `0` | 步骤 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 提取器或注释出现非允许托管平台字面量触发 `checkPlatformLock` | 视觉层直接解析或提及非白名单平台名 | 全部多平台 CI 解析统一沉入 `ci-manifest-parser.mjs:extractCiPipelineDags`，视觉层严守中性表达 |
| 提取器内手写多语言扩展名正则触犯 `scanMultiEcoRegexViolations` | 跨 `>= 3` 生态且 `>= 6` 扩展名大正则 | 全部扩展名集合统一从 `kit/skills/lib/ecosystem-registry.mjs` 消费 |
| 5 处 Brief 自动联动误引入静态导入破坏 `core -> visual = 0` | `plan-next` 或 `flow-lifecycle-hooks` 直接 import `visual/` | `plan-next`/`flow-lifecycle-hooks` 仅轻读仓外 JSON sidecar，动态加载仅保留在 `doc-plan-brief.mjs` 与 `verify-tools-render.mjs` |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`
- **待拍板事项**：无
- **下一步第一件事**：完成 `flow.mjs finalize`、最终全量门禁实跑并经 `flow.mjs submit` 提审。

## 澄清与补充记录

- 已确认（Critic R1/R2 修订闭环）：补入 `ci-manifest-parser.mjs`、`state-paths.mjs` 与 `fixtures-visual-debloat-contracts.mjs`，移除 `doc-plan-ops.mjs` 并对齐 `doc-plan.mjs` 跨切片 800L 预算（VS-1 后 `<= 775L` 叠加 `<= 6L` 至 `<= 781L`），全面平台中性守 `checkPlatformLock`。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：
  - `node scripts/equip.mjs .` 与 `node scripts/equip.mjs . --check`：202 脚本字节级一致，0 语法/ABI 错误；
  - `node scripts/dev/preflight.mjs`：46 项读数 0 失败（含 `checkPlatformLock` 298 文件 0 违例、`preflight-kernel-parity` 244 脚本 53 单源/SCC=0/`<=800L`、EOF 尾空行 214 文件 0 违例）；
  - `node scripts/dev/fixtures.mjs`：891 项通过 / 0 失败（含新增 `fixtures-visual-ten-diagrams.mjs` 与既有视觉/确认门禁套件）；
  - `node scripts/dev/bench.mjs`：6/6 项在预算内（`flow inspect(self)` 中位数 254ms，余量 +42.9%，0ms 冷启动回归）；
  - `node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .`：0 critical / 0 high。
- **文档同步检查**：已补全 VS-2 SPEC `## 实现说明` 与 `C1`–`C3` 验收勾选，已执行 `equip.mjs .` 同步 `.agents/skills/`；不涉及外部 README 命令行变更。
- **遗留问题**：无（Spatial Studio 布局/SVG 与纯 Node 几何校验器按规划由后续切片 VS-3 / VS-4 承接）。
