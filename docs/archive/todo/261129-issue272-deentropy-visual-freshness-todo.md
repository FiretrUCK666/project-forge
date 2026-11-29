---
kind: todo
title: 结构降熵热点信号、高维治理重注入与视觉交互/功能地图保鲜闭环
status: done
created: 2026-11-29
updated: 2026-11-29
issue: 272
pr: null
branch: feat/deentropy-visual-freshness
owner: plan-slice-e2
plan_mode: autonomous
approved: false
done_at: 2026-11-29
task_id: deentropy-visual-freshness
planned_at: dfbd2e111fee0bb526286ecac9e2a21c75d29b0f
related_prd: null
related_spec: ../specs/261129-issue272-deentropy-visual-freshness-spec.md
---

# 结构降熵热点信号、高维治理重注入与视觉交互/功能地图保鲜闭环

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done` |
| 建单 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / 基线 | `feat/deentropy-visual-freshness` @ `dfbd2e1` |
| 任务编号 | `deentropy-visual-freshness` |
| 负责人 / 审批 | plan-slice-e2 / `false` |
| 规划态 | `autonomous`（需求边界、文件边界与 R1 内审修订均已冻结） |
| 关联 Issue / PR / SPEC | #272 / 未关联 / `docs/archive/specs/261129-issue272-deentropy-visual-freshness-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与 `.worktrees/impl-deentropy-visual-freshness` 最新提交。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/entropy-signals.mjs` (new)、`kit/skills/lib/static-gates-comment-hygiene.mjs`、`kit/skills/lib/module-doc-extract.mjs` (new)、`kit/skills/lib/feature-map.mjs`、`kit/skills/lib/plan-next.mjs`、`kit/skills/lib/visual-render-client.mjs`、`kit/skills/lib/visual-render-client-camera.mjs`、`kit/skills/lib/visual-render-assets.mjs`、`kit/skills/lib/visual-brief-sync.mjs`、`kit/skills/dev-plan/scripts/doc-plan.mjs`、`kit/skills/dev-plan/scripts/doc-plan-ops.mjs`、`kit/skills/dev-edit/scripts/edit-gate.mjs`、`kit/skills/dev-review/scripts/review-pack.mjs`、`kit/skills/dev-review/scripts/review-context.mjs`、`kit/skills/dev-govern/scripts/govern-audit.mjs`、`kit/skills/dev-govern/scripts/govern-checks.mjs`、`kit/skills/dev-govern/scripts/govern-state.mjs`、`kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs`、`kit/skills/dev-iterate/scripts/iterate-plan.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools.mjs`、`kit/skills/dev-explore/scripts/repo-map.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`scripts/dev/fixtures-deentropy-visual-freshness.mjs` (new)、`scripts/dev/injections-data-deentropy-visual-freshness.mjs` (new)、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`。
- **复用既有模块**：`kit/skills/lib/doc-graph.mjs:findSccs`、`kit/skills/lib/import-graph.mjs`（5 语言导入解析单源）、`kit/skills/lib/signals.mjs:readSignalsJsonl`、`kit/skills/lib/session-orient.mjs:buildCoordinatorRehydration` / `formatCoordinatorRehydrationBlock`、`kit/skills/lib/architecture-map.mjs:renderArchitectureMapAsync`、`kit/skills/lib/visual-brief-store.mjs:hasSubstantiveBriefContent`、`kit/skills/lib/visual-brief-doc-extract.mjs:extractPlanDocProjection`、`kit/skills/lib/feature-map.mjs:findAffectedFeatures` / `evaluateToolStaleness`、`kit/skills/lib/git-fast.mjs:resolveCommonGitDir`、`kit/skills/lib/profile.mjs:readAgentsPrincipleLines`。
- **本期不做**：不触碰 Slice E1 归属的 15 个协作与模板文件（`plan-sync.mjs`、`pr-template-hydrate.mjs`、`issue-template-hydrate.mjs`、`issue-quality.mjs`、`doc-comments.mjs`、`review-comment-render.mjs`、`review-sync.mjs`、`platform-providers.mjs`、`local-issues.mjs`、`flow-lifecycle-finalize.mjs`、`flow-lifecycle.mjs`、`flow-merge.mjs`、`flow-start-helpers.mjs`、`empirical-artifacts.mjs`、`cli.mjs`）；不改 `approveSpec()` 为异步；不修改 `AGENTS.md` 与 `kit/skills/lib/handoff-package.mjs`；不新增第 9 个 skill；不引入第三方依赖。
- **门型与回滚路径**：`one-way`；涉及 `kit/` 核心静态门禁、视觉渲染相机与 `flow verify` 钩子，合前须过独立 Critique + 故障注入；合后出问题直接 `git revert <merge-commit>` 回退，无不可逆数据迁移。
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

- [x] C1: `kit/skills/lib/static-analyzer.mjs` 单次 `git log` 跳过 `>30` 文件的大批量提交，按 `shared >= 4 && ratio >= 0.5 && !directImport`（`ratio = shared / max(commitsA, commitsB)`）输出 `coChanges`，`shouldWriteCache` 覆盖 `gitMeta` 缺失或 `HEAD` 变更（旧 `schemaVersion = 3` 缓存即便 `misses === 0` 亦自动落盘 `gitMeta`），支持 `cacheOnly: true`（命中缓存 `< 5 ms`、零 `git` 子进程）；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C1]"` 双向断言验证（含 35 文件大提交过滤反例、旧缓存升级 `gitMeta` 与直连导入排除反例）。
- [x] C2: 新建 `kit/skills/lib/entropy-signals.mjs`（`<= 800` 行、`SCC = 0`、零第三方依赖），导出 `buildDeEntropyPool`、`summarizeTargetEntropy` 与 `formatDeEntropyPoolLines`，按 `churn * (1 + log2(1 + fanIn))` 融合 `coChanges`、`scc` 与 `signals.jsonl` 复发计数并跳过 `activity < 2` 的稳定老代码，映射回真实 `docs/feature-map.json` 业务域；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C2]"` 双向断言验证。
- [x] C3: 完成 5 个既有节点按需注入：(a) `doc-plan critique-scope` 仅 Case 4 输出结构坐标与遗漏共变同伴；(b) `edit-gate --mode pre-edit` `<5ms` 读缓存，且 `detectNewCircularImports` 升级为 5 语言 N 节点 Tarjan SCC 棘轮（有 `repoRoot` 时不限 `changedFilesMap.size < 2`，单文件改码闭合 3+ 节点环 `A->B->C->A` 必阻断，既有老环不误报）；(c) `review-pack` `hunkIndex` 附加 `[lines, churn, fanIn, scc]` 并按需输出 2–4 行 `Structural Entropy Facts`；(d) `govern-audit` 在 `!opts.quiet && !opts.changed` 单源复用 `session-orient.mjs` + 共享单次 `analysis` 输出 Top-5 `refactoringPool`（渲染下沉 `entropy-signals.mjs` 保 `govern-state.mjs <= 780L`），删除 `govern-checks.mjs:631-662` 重复 `git log`，且 `flow-lifecycle-hooks.mjs:550` 补传 `--quiet` 保证 `finalize`/`verify` 钩子高速；(e) `iterate-plan` 赋予无测试覆盖热点 `deentropy-hotspot` 优先补测权；全程不增 skill、不改 `AGENTS.md` 与 `handoff-package.mjs`；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C3]"` 验证。
- [x] C4: `kit/skills/lib/visual-render-client.mjs` 将 Inspector `路径(R)` 按钮统一为 `data-act="toggle-route"` 并删除 `act === 'start-route' ? 1 :`，首击开启路径探测、次击关闭路径探测；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C4]"` 与 Chrome CDP 真浏览器双点击断言验证。
- [x] C5: `kit/skills/lib/visual-brief-sync.mjs` 补齐 `goals` 参数与从 `file` 抽取内容，仅在 `hasSubstantiveBriefContent` 为真时才落盘并发 `[SHOW USER]`；`doc-plan-ops.mjs:approveSpec()` 严守同步签名不变，由 `doc-plan.mjs:approve` CLI 出口后接 `await syncVisualBrief` 并与 `init` 共用其 `showUserNotice`（禁止绕过空壳守卫）；Case 3/4 `init`/`approve`/`flow start` 传 `createIfMissing: true` 自动建 Brief 并输出 `[SHOW USER]`，Case 1/2 与空壳不写盘也不误发；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C5]"` 验证。
- [x] C6: `kit/skills/lib/visual-render-client-camera.mjs` 删除 `220ms` `aCm -> cVb` 同步重写 `<svg viewBox>` 逻辑，平移与 `[0.4, 2.2]` 缩放区间全程保持 `<svg viewBox>` 固定走 `.pf-svg-host` GPU 合成，同时补齐：(a) `~120ms` 仅清 `inI(0)`（绝不改 `viewBox`）滚轮防锁死；(b) `window.resize` 同步重算 `apPv`/`cVb` 防漂移与拖卡错位；(c) `stC` 收敛清 `inI(0)` 且仅在 `sMt` 比值 `k > 2.2 || k < 0.4`（兼容 `fCm`/`5x -> ftC`）或导出前按需重提交 `cVb`；`visual-render-assets.mjs` 剥离热路径高开销滤镜/阴影且 `I1021`/`I1140`/`[StudioUX-C9]`/`[S3Visual-C9]` 全绿；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C6]"` 验证。
- [x] C7: `kit/skills/lib/visual-render-assets.mjs` 为 `.pf-inspector` 与内部标题/描述/头部加 `overflow-x: hidden` + `overflow-wrap: anywhere; word-break: break-word; min-width: 0`，在真实 Chrome CDP 浏览器加载生成的 `architecture-map.html` 与 `visual-brief.html` 实证：(a) `inspector.scrollWidth <= inspector.clientWidth`（含超长无空格标识，覆盖 `1280x800` 与 `1024x768`）；(b) Inspector `路径(R)` 二次点击正确开合；(c) `0.4x-2.2x` 连续滚轮缩放与拖拽平移期间 `<svg id="svg-architecture">` `viewBox` 不变、停止滚轮 `>150ms` 后 `.is-interacting` 清零且节点可正常点击、`resize` 后无漂移、零 console/pageerror；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C7]"` 实证。
- [x] C8: `verify-tools-render.mjs:53-55`（`handleSync` 透传 `renderArchitectureMap: false` 至 `generateRepoMap` 后单次调用 `renderArchitectureMapAsync`，杜绝双跑 2x）、`verify-tools-audit.mjs:268`（`clean --confirm`）、`verify-tools.mjs:370`（`create --promote`）及 `repo-map.mjs:416` 统一改走 `await renderArchitectureMapAsync`，执行 `verify-tools sync` 与 `verify-tools clean --confirm` 后 `docs/architecture-map.html` 完整保留 ERD/类图/时序/时间线等多页签；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C8]"` 验证。
- [x] C9: 新建 `kit/skills/lib/module-doc-extract.mjs` 抽取 JavaDoc/JSDoc/Python docstring/Rust `///`/Go 注释/SQL `COMMENT`/`README.md` 首句作为 `feature-map.mjs` 模块兜底说明，自动替换 `[job] Foo.java (path...)` 类机械占位（保留真实代码标识符且绝不覆盖既有人工/AI 描述）；`verify-tools audit` 与 `govern-audit reconcile` 检出残留机械路径占位；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C9]"` 验证。
- [x] C10: `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`（零触碰 `flow-lifecycle.mjs`）在 `stage === 'verify'` 内自解析 `resolveCommonGitDir`、`isInnerVerifyMode`、`verifiedMode`、`lastVerifyExitCode` 与变更文件，在 `isInner || mode === 'quick' || lastVerifyExitCode !== 0` 时直接短路跳过；外环主校验通过后仅对变更文件精准命中的 `high` 风险验证工具执行过时检查，命中过期或脚本缺失时阻断返回 `BLOCKED_STALE_HIGH_RISK_VERIFY_TOOL`（退出码 `3`，多工具或含 `verify-tools-self-audit` 时输出 `verify-tools run --stale` 防自检死锁），无命中则短路跳过；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C10]"` 验证。
- [x] C11: `kit/skills/lib/plan-next.mjs` 与 `doc-plan.mjs next --file <spec> --handoff` 支持从主仓定位隔离 worktree 内的 `--file <spec>`，机械输出角色边界、`dispatchMode`、`requiredSkill`、`mustNot`、可执行命令链、5 字段回执模板与降熵坐标；通过 `node scripts/dev/fixtures.mjs --only "[SliceE2-C11]"` 验证。
- [x] C12: 全仓改动严格零触碰 Slice E1 归属的 15 个文件、全部 `.mjs <= 800` 行（含 `doc-plan.mjs`、`govern-checks.mjs`、`govern-state.mjs`、`flow-lifecycle-hooks.mjs`）、`SCC = 0`、零第三方依赖、零 emoji，完成 `node scripts/equip.mjs .` 与 `docs/TDD.md`/`docs/feature-map.json`/`docs/architecture-map.html` 同步，且 `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/verify-injections.mjs --jobs 4`、`node scripts/compose-agents.mjs . --check`、`node scripts/equip.mjs . --check`、`node scripts/review.mjs .`、`node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 全部退出码 `0`。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 先编写 `scripts/dev/fixtures-deentropy-visual-freshness.mjs` (new) 覆盖 `C1..C11` 失败测试（Red） | `node scripts/dev/fixtures.mjs --only "[SliceE2-"` 必须红 | 规划获批 |
| 2 | 升级 `static-analyzer.mjs`（`>30` 文件过滤、`coChanges`、`shouldWriteCache` 覆盖 `gitMeta`、`cacheOnly`），新建 `entropy-signals.mjs`（含 `formatDeEntropyPoolLines`）与 `module-doc-extract.mjs`，升级 `static-gates-comment-hygiene.mjs`（5 语言 N 节点 Tarjan SCC 棘轮，有 `repoRoot` 时拦截单文件闭合多节点环） | `node scripts/dev/fixtures.mjs --only "[SliceE2-C1]"` 与 `C2` 绿 | 步骤 1 |
| 3 | 完成 5 个既有节点按需降熵注入（`doc-plan`/`doc-plan-ops`、`edit-gate`、`review-context`/`review-pack`、`govern-audit`/`govern-checks`/`govern-state` 单次 `analysis` 共享 + `--quiet`/`--changed` 跳过、`iterate-plan`）与 `plan-next.mjs` 规划交接包增强 | `node scripts/dev/fixtures.mjs --only "[SliceE2-C3]"` 与 `C11` 绿 | 步骤 2 |
| 4 | 落地视觉 4 项修复（`visual-render-client.mjs`、`visual-render-client-camera.mjs` 补 `~120ms` 清 `inI(0)`/`resize` 同步/`stC` 阈值提交、`visual-render-assets.mjs`、`visual-brief-sync.mjs` 补 `goals`/读 `file`/落盘前空壳守卫 + `doc-plan` `init`/`approve` 保 `approveSpec` 同步 + `flow start`）并在真实 Chrome CDP 执行交互/缩放/溢出/缩窗断言 | `node scripts/dev/fixtures.mjs --only "[SliceE2-C4]"` 至 `C7` 与 `[StudioUX-C9]`/`[S3Visual-C9]` 全绿 | 步骤 3 |
| 5 | 落地 `verify-tools` 多页签渲染单源化（`handleSync` 杜绝双跑 2x）、源码注释描述保鲜与 `flow-lifecycle-hooks.mjs`（L550 补 `--quiet` + 外环 `verify` 自解析短路与 `BLOCKED_STALE_HIGH_RISK_VERIFY_TOOL`） | `node scripts/dev/fixtures.mjs --only "[SliceE2-C8]"` 至 `C10` 绿 | 步骤 2 |
| 6 | 补写 `scripts/dev/injections-data-deentropy-visual-freshness.mjs` (new)，运行 `node scripts/equip.mjs .`，同步 `docs/TDD.md` / `docs/feature-map.json` / `docs/architecture-map.html`，并跑全量门禁与故障注入复验 | `preflight.mjs`、`fixtures.mjs`、`verify-injections.mjs --jobs 4`、`equip.mjs . --check`、`review.mjs .` 全绿 | 步骤 4、5 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 紧文件触及 800 行上限 | `doc-plan.mjs`（789L）、`govern-checks.mjs`（781L）、`govern-state.mjs`（771L）、`edit-gate.mjs`（750L）、`flow-lifecycle-hooks.mjs`（724L）直接堆代码 | 抽离 `critique-scope` 至 `doc-plan-ops.mjs`；删除 `govern-checks.mjs:631-662` 重复 `git log`；将 `formatDeEntropyPoolLines` 下沉至 `entropy-signals.mjs` 保 `govern-state.mjs <= 780L` |
| 破坏既有夹具或故障注入锚点 | 将 `approveSpec()` 改异步或破坏 `I1001`/`I1021`/`I1135`/`I1140` 原文锚点 | 严守 `approveSpec()` 同步签名仅在 `doc-plan.mjs:approve` 出口 `await syncVisualBrief`；保留全部故障注入锚点原句并跑 `verify-injections.mjs --jobs 4` 验真 |
| 滚轮缩放后点击锁死或缩窗漂移 | 删 `220ms viewBox` 重写后未在滚轮停顿清 `inI(0)` 或未处理 `resize` | 补 `~120ms` 仅清 `inI(0)` 防抖、`resize` 同步重算与 `stC` 阈值提交，并用 Chrome CDP 断言实测 |
| 并行切片 Slice E1 合并冲突 | 误改 `plan-sync.mjs` / `flow-lifecycle.mjs` / `cli.mjs` 等 15 个 Slice E1 边界文件 | 提交前核对 `git diff --name-only` 严禁命中 15 个禁用文件 |

## 回滚预案

- **出问题时的第一步**：运行 `git status` 与 `git log -n 3 --oneline` 定位问题提交，并执行 `node scripts/dev/preflight.mjs` 确认失败域。
- **回滚用什么**：合前直接丢弃临时提交或重开 worktree；已合入默认分支后执行 `git revert <merge-commit>` 并重跑 `node scripts/equip.mjs .` 与全量门禁。
- **回滚之后要做什么**：清理或忽略 `<gitCommonDir>/project-forge-flow/analysis-cache.json` 中可选 `gitMeta`（`schemaVersion = 3` 自动向后兼容），在关联 Issue/PR 说明回滚原因。

## 协作与依赖

| 对象 | 需要什么 | 什么时候需要 | 找谁 |
| --- | --- | --- | --- |
| 并行切片 Slice E1 (`collab-lifecycle-single-source`) | 严守互不重叠文件边界，避免修改 Slice E1 的 15 个归属文件 | 全程编码与合入前 | `@coordinator` |
| 独立只读 Critic (Round 2) | 复审 MF1–MF5 全部修订并在核验通过后产出 `CRITIQUE_PASSED` | `doc-plan audit` 0 错误后 | 新建独立只读 Round 2 Critic 代理 |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（已按 Round 1 Critique 修订 MF1–MF5，落盘于 `.worktrees/impl-deentropy-visual-freshness`）
- **待拍板事项**：无
- **下一步第一件事**：在隔离 worktree 内重跑 `doc-plan.mjs audit --file` 确认 SPEC 与 Todo 均为 0 错误，移交独立只读 Round 2 Critic 复审。

## 澄清与补充记录

- 已逐项吸收 Round 1 Critique（`crit-slice-e2-r1`）MF1–MF5：外环 `verify` 自解析与三态短路防误拦/自检死锁；相机去 `220ms` 后补 `~120ms` 仅清 `inI(0)`/`resize` 同步/`stC` 阈值提交；`approveSpec` 保同步签名且 `syncVisualBrief` 补 `goals`/读 `file`/落盘前空壳守卫；`flow-lifecycle-hooks.mjs:550` 补 `--quiet` 且 `formatDeEntropyPoolLines` 下沉保 `govern-state.mjs <= 780L`；`handleSync` 杜绝 2x 渲染、`shouldWriteCache` 覆盖 `gitMeta` 升级、`detectNewCircularImports` 有 `repoRoot` 时拦截单文件闭合多节点环。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：
  - `node scripts/dev/merge-gate.mjs`：12/12 全绿（`preflight` 43 项、`gap-coverage`、`fixtures` 738/738 含 `[SliceE2-C1..C11]`、`bench` 6/6、`e2e-zip-harness`、`verify-injections --jobs 4` 含 `I1201..I1210` + `I1001`/`I1021`/`I1135`/`I1140`、`compose-agents --check`、`equip --check`、`sync-toc --check`、`git archive` 包清单、`review.mjs .`、`govern-audit audit .`）；
  - `node scripts/dev/bench.mjs` 连续 2 轮 6/6 全绿；
  - `node .agents/skills/dev-edit/scripts/edit-gate.mjs --mode verify --changed --json`：0 blockers；
  - `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs audit .`：Status OK（22 features / 22 tools / 0 stale / 0 placeholders）；
  - 无头 Chrome CDP 真浏览器实证（`docs/architecture-map.html` 与 Living Visual Brief 浅色 `1280x800`、深色 `1280x800`、移动端 `390x844`）：Inspector 零横向溢出（`331<=331`、`364<=364`）、`路径(R)` 首击开启次击关闭（`routeOn=true -> routeOff=false`）、`0.4x-2.2x` 滚轮缩放与拖拽平移 `0` 次 `<svg viewBox>` 重写且 `~120ms` 后 `.is-interacting` 释放并正常点击节点、零 `console.error`/`pageerror`。
- **文档同步检查**：已同步 `docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`（171229 B / 6 页签）及 `.agents/skills/`（`equip.mjs . --check` 字节一致）；未触碰 `AGENTS.md`、`kit/skills/lib/handoff-package.mjs` 及 Slice E1 归属的 15 个文件。
- **遗留问题**：无。
