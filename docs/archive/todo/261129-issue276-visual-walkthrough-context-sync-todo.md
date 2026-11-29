---
kind: todo
title: Living Visual Brief 与全 10 类架构图上下文感知导览闭环
status: done
created: 2026-11-29
updated: 2026-11-29
issue: 276
pr: null
branch: feat/visual-walkthrough-context-sync
owner: plan-slice-e4
plan_mode: autonomous
approved: false
done_at: 2026-11-29
task_id: visual-walkthrough-context-sync
planned_at: 8ba19be06c7dc3cf6ed63cb26d7a5f5b52ffeee4
related_prd: null
related_spec: ../specs/261129-issue276-visual-walkthrough-context-sync-spec.md
---

# Living Visual Brief 与全 10 类架构图上下文感知导览闭环

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / 基线 | `feat/visual-walkthrough-context-sync` @ `8ba19be` |
| 任务编号 | `visual-walkthrough-context-sync` |
| 负责人 / 审批 | plan-slice-e4 / `false` |
| 规划态 | `autonomous`（需求边界与 4 项结构缺陷已冻结，独立 Critique 通过后交维护者 `approve`） |
| 关联 Issue / PR / SPEC | #276 / 待提审 / `docs/archive/specs/261129-issue276-visual-walkthrough-context-sync-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与 `.worktrees/impl-visual-walkthrough-context-sync` 分支最新提交。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/visual-layout.mjs`、`kit/skills/lib/visual-brief.mjs`、`kit/skills/lib/visual-render.mjs`、`kit/skills/lib/visual-render-svg.mjs`、`kit/skills/lib/visual-render-panels.mjs`、`kit/skills/lib/visual-render-assets.mjs`、`kit/skills/lib/visual-render-client.mjs`、`kit/skills/lib/visual-render-client-camera.mjs`、`.agents/skills/`（`equip.mjs` 同步）、`docs/architecture-map.html`（`verify-tools.mjs render` 同步）、`scripts/dev/fixtures-visual-walkthrough-sync.mjs (new)`、`scripts/dev/injections-data-visual-walkthrough-sync.mjs (new)`。
- **复用既有模块**：`kit/skills/lib/visual-render-client-diagrams.mjs`（`getInspectorSpec`）、`kit/skills/lib/visual-render-client-camera.mjs`（`fCm`/`invRc`/`sMt`/`redM`）、`scripts/dev/cdp-helper.mjs`（`withHeadlessChromeCdp`）、`scripts/dev/fixtures.mjs` 与 `scripts/dev/injections-data.mjs`（自动发现机制）。
- **本期不做**：不新增自动播放/录制故事板，不改动 `feature-map.json` 或 Brief sidecar schema，不为非架构 9 类图膨胀重复 JSON 导览数组，严禁触碰并行 Slice E3 任何文件（`empirical-artifacts`、`review-ledger`、`markdown-scan`、`issue-quality`、`issue-template-hydrate`、`pr-template-hydrate`、`collab-render`、`flow-*`、`master-criteria-sync`、`platform-providers`、`github-client`、`local-issues`）。
- **门型与回滚路径**：`two-way`；局部视觉层可逆改动，直接 `git revert` 并重跑 `node scripts/equip.mjs .` 与 `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs render .` 即可恢复。
- **快测命令**：`node scripts/dev/fixtures.mjs --domain visual-walkthrough-sync` 与 `node scripts/dev/preflight.mjs`

## 验收标准与执行清单

<!-- criteria:start -->
- [x] C1: `kit/skills/lib/visual-brief.mjs` 的 `buildPerStepWalkthrough()` 对 `tab === 'brief' || tab === 'prototypes'` 直接输出 `targetId: ''` 并附 `kind`（不改动 `resolveWalkthroughTarget`/`resolveBriefVerdictMeta` 锚点）；`kit/skills/lib/visual-layout.mjs` 的 `buildVisualModel()` 完整保留每步 `tab` 与 `kind`（非 `architecture` 空目标不伪造 `tree.nodes[idx].id`，默认架构步带 `tab: 'architecture'`）；`kit/skills/lib/visual-render-svg.mjs` 在 `visual-brief` 载荷保留 `tab`/`kind` 且在 `architecture-map` 维持零 `walkthrough` JSON 膨胀；`fixtures-visual-walkthrough-sync.mjs` 正反断言通过且 `StudioUX-C11`、`S3Visual-C10` 无回退。
- [x] C2: `kit/skills/lib/visual-render-client.mjs` 实现上下文感知导览 `gWk()`：在 `architecture` 页签，Brief 模式按变更/波及优先（受 `S.od` 联动过滤）并融合 `DM.walkthrough`（`tab === 'architecture'`），全景图模式按域拓扑顺序遍历；在其余 9 类图（`workflow`/`tree`/`erd`/`class`/`sequence`/`lifecycle`/`dataflow`/`timeline`/`waterfall`）直接按 `DM.diagrams[S.d].nodes` 动态派生步骤并单源复用 `getInspectorSpec(S.d, id, DM, hp())` 标题与摘要，`上一步`/`下一步` 严格停留在当前页签 `S.d` 并聚焦节点。
- [x] C3: `kit/skills/lib/visual-render-client.mjs`（`idxTab`/`nRc`）与 `kit/skills/lib/visual-render-client-camera.mjs`（`fCm`）覆盖全 10 类图有效包围盒与相机聚焦：`waterfall` 覆盖「标签 + 耗时条」完整行包围盒，缺 `<rect>` 或宽为 0 时回退 `DM.diagrams[tid].nodes`；`fCm` 校验 `rc` 非空、坐标有限、`asp(s)` 夹紧且 `minW = MX(r.w * 1.25, r.h * 1.25 * a, 320)` 兼防宽/长节点裁切，并按精确 `sMt` 计算右侧 Inspector 偏移；10 类图聚焦零 `NaN`、零越界、零未捕获异常。
- [x] C4: 在 `panel-brief` 点击 `导览` 按 DOM 顺序遍历当前页内真实渲染区块与直接变更切片卡（Hero 变更总览 -> 波次导航 -> 核心决策 -> 下游波及链 -> 直接变更卡 `S1..Sn` -> 受波及分节 -> PR 差分/目标/待确认问题/验收标准），通过 `scrollIntoView` + 仅 `box-shadow` 的 `.is-walk-focus`/`.is-flash-focus` 高亮且绝不切走；在 `panel-prototypes` 点击 `导览` 遍历真实 `.pf-proto-card[data-proto-index]`（`P1..Pn`），单页模式联动切换 `[data-proto-tab]`，并排对比模式保持并排并高亮当前卡，绝不切走。
- [x] C5: `#walk-bar` 展开期间在 `sUi()` 末尾（配 `inWk` 防重入锁与 `(S.v, S.d, S.od)` 上下文键）统一联动 `[data-tab-target]`、`[data-diagram-tab]`、`toggle-only-diff`（`S.od`）与全部跨页快捷跳转（`lHs`/`[data-jump-tab]`/`[data-jump-node]`/`[data-jump-blueprint]`/`#btn-jump-diff-tree`/`.pf-slice`），0 步骤视图干净 `cWk()` 收起；同页 `applyBpFilters()`（含 `#pf-bp-search` `input`）仅执行 `syncWk({ silent: 1 })` 静默更新步数/文案且严禁 `scrollIntoView` 劫持滚动；`.pf-chrome-top` 统一吸顶 `.pf-topbar` + `#walk-bar` 并同步 `--pf-chrome-h`、`invRc()` 与画布 `apPv(S.d)` 预览刷新，在 `1280x800`、`1024x768`、`390x844` 浅/深色下 `#walk-bar` 与 `.pf-topbar`、`.pf-hud-top-left`、`.pf-inspector`、`.pf-bp-toolbar` 零重叠、零横向溢出；`ArrowLeft`/`ArrowRight`/`Escape` 全页一致可用。
- [x] C6: 新增 `scripts/dev/fixtures-visual-walkthrough-sync.mjs (new)`，复用 `scripts/dev/cdp-helper.mjs` 的 `withHeadlessChromeCdp` 同时对 `docs/architecture-map.html`（全 10 图含 `waterfall`）与 `Living Visual Brief`（`panel-brief` + `panel-prototypes` `P1..P2` + 多图画布）执行真浏览器 Chrome CDP E2E 断言：验证各实际激活页签 `导览` -> `下一步` -> `上一步` -> 键盘导航 -> 切页联动 -> 空态收起 -> `退出`，断言零页签劫持、`walk-step-badge` 与真实节点/区块同步、多视口浅/深色零重叠零溢出、聚焦零 `NaN`/零越界、零 `console.error`/`Runtime.exceptionThrown`。
- [x] C7: 新增 `scripts/dev/injections-data-visual-walkthrough-sync.mjs (new)`（编号 `I1241..I1246`）覆盖 6 类结构回归拦截，保留既有全部视觉注入锚点（`I964`、`I1021..I1024`、`I1132`、`I1140`、`I1205`、`I1207`、`I1208`），执行 `node scripts/dev/verify-injections.mjs --jobs 4` 退出码 0。
- [x] C8: 严格零触碰并行 Slice E3 任何文件（`empirical-artifacts`、`review-ledger`、`markdown-scan`、`issue-quality`、`issue-template-hydrate`、`pr-template-hydrate`、`collab-render`、`flow-*`、`master-criteria-sync`、`platform-providers`、`github-client`、`local-issues`）；全改动 `.mjs <= 800` 行、`SCC = 0`、零第三方依赖、4 功能全 10 图 HTML `<= 90 KB` 且富多图 HTML `<= 180 KB`；执行 `node scripts/equip.mjs . --check`、`node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs render . --check`、`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/merge-gate.mjs` 全部退出码 0。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 编写失败回归测试 `scripts/dev/fixtures-visual-walkthrough-sync.mjs (new)`（覆盖 C1..C6 正反与 Chrome CDP） | `node scripts/dev/fixtures.mjs --domain visual-walkthrough-sync` 必须红 | 独立 Critique + `approve` |
| 2 | 修改 `kit/skills/lib/visual-layout.mjs`、`kit/skills/lib/visual-brief.mjs`、`kit/skills/lib/visual-render-svg.mjs` 保留 `tab`/`kind` 元信息 | C1 断言转绿，且 `StudioUX-C11`/`S3Visual-C10` 保持全绿 | 步骤 1 |
| 3 | 修改 `kit/skills/lib/visual-render.mjs`、`kit/skills/lib/visual-render-panels.mjs`、`kit/skills/lib/visual-render-assets.mjs` 落地 `.pf-chrome-top` 统一吸顶与通用高亮样式 | `node scripts/dev/fixtures.mjs --domain studio-ux` 与 `--domain s3-visual` 全绿，90 KB/180 KB 预算不超 | 步骤 2 |
| 4 | 修改 `kit/skills/lib/visual-render-client-camera.mjs` 与 `kit/skills/lib/visual-render-client.mjs` 实现全上下文导览 `gWk()`、`syncWk()`、10 图 `nRc`/`fCm` 加固与键盘一致性 | `node scripts/dev/fixtures.mjs --domain visual-walkthrough-sync`（含 Chrome CDP 双产物多视口浅深色实证）全绿 | 步骤 3 |
| 5 | 新增 `scripts/dev/injections-data-visual-walkthrough-sync.mjs (new)`（`I1241..I1246`），同步 `.agents/skills/` 与 `docs/architecture-map.html` 并跑全量门禁 | `node scripts/equip.mjs . --check`、`verify-tools.mjs render . --check`、`verify-injections.mjs --jobs 4`、`preflight.mjs`、`fixtures.mjs`、`merge-gate.mjs` 全绿 | 步骤 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| `visual-layout.mjs`（775L）或 `visual-brief.mjs`（762L）逼近 800 行硬上限 | 修改时新增过多辅助代码 | 严格控制两文件各仅增量 <= 8 行，动态派生与 DOM 遍逻辑全部放在 `visual-render-client.mjs`（150L），提交前经 `edit-gate.mjs` 复检行数 |
| 单文件 HTML 体积突破 `S3Visual-C9` 的 90 KB 红线 | 客户端导览与 CSS 代码过于冗长 | 零 JSON 膨胀（不序列化 9 类图步骤），复用 `getInspectorSpec` 与简短紧凑客户端辅助函数，预计增量 < 2.5 KB，由 `fixtures-s3-visual.mjs` 实时守护 |
| 误破坏既有视觉 `verify-injections` 文本锚点 | 编辑时改动 `I964`/`I1021..I1024`/`I1132`/`I1140`/`I1205`/`I1207`/`I1208` 匹配行 | 修改前逐条核对原锚点字符串，完成后运行 `node scripts/dev/verify-injections.mjs --jobs 4` 全量验真 |

## 协作与依赖

| 对象 | 需要什么 | 什么时候需要 | 找谁 |
| --- | --- | --- | --- |
| 独立 Critique 审稿代理 | 对本 SPEC + Todo 执行独立规划内审（`critique-pass`） | 本规划审计通过后、开工前 | `@coordinator` 派发独立审稿代理 |
| 并行切片 Slice E3 | 严守文件零重叠边界，不碰 `flow-*` / `collab-*` / `issue-*` / `pr-*` / `platform-*` / `empirical-*` | 全程并行 | `@coordinator` |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（规划初稿已落盘 `.worktrees/impl-visual-walkthrough-context-sync`，待 `doc-plan.mjs audit` 通过后提交独立 Critique）
- **待拍板事项**：无
- **下一步第一件事**：在 `.worktrees/impl-visual-walkthrough-context-sync` 对 `docs/archive/specs/261129-issue276-visual-walkthrough-context-sync-spec.md` 执行独立 Critique，获批后由实施代理按步骤 1..5 落地。

## 澄清与补充记录

- Round 1 Critique 修订闭环（`crit-slice-e4-r1`）：已同步吸收 MF1（同页筛选 `syncWk({ silent: 1 })` 禁滚动劫持）、MF2（`sUi()` 末尾配 `inWk` 锁与 `(S.v, S.d, S.od)` 键统一收口跨页与 `S.od` 联动，并在 `cWk()`/`syncChromeH()` 刷新 `apPv(S.d)`）、MF3（`visual-brief.mjs` 源头对 `brief`/`prototypes` 步置 `targetId: ''`）及 3 项非阻塞提醒。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `PRD`/`SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：`node scripts/dev/merge-gate.mjs` 12/12 全绿（含 `preflight`、`gap-coverage`、`fixtures`、`bench`、`e2e-zip-harness`、`verify-injections --jobs 4` 含 `I1241..I1246` 及既有全部视觉锚点、`compose-agents --check`、`equip --check`、`sync-toc --check`、`git archive` 包检、`review.mjs`、`govern-audit`）；`verify-tools.mjs render . --check` 通过；真浏览器 Chrome CDP 实测本仓 `docs/architecture-map.html`（6 图）、全 10 图产物（90,163 B <= 90 KB，含 `waterfall`）与 `Living Visual Brief`（139,972 B <= 180 KB，`brief` + `prototypes` P1..P2 + 多图画布）在 `1440x900` & `390x844` 浅/深色下 0 跨页劫持、0 搜索滚动劫持、0 重叠、0 溢出、0 console/pageerror 并留存 6 张截图实证。
- **文档同步检查**：已同步 `.agents/skills/`（`node scripts/equip.mjs . --check` 192 文件 0 错）与 `docs/architecture-map.html`（`verify-tools.mjs render . --check` 通过）；未变更 CLI/契约，无需改动 `README.md`、`SKILL.md` 或 `AGENTS.md`；零触碰并行 Slice E3 任何文件。
- **遗留问题**：无。
