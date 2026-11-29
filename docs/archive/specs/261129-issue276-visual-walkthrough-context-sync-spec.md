---
kind: spec
title: Living Visual Brief 与全 10 类架构图上下文感知导览闭环
status: implemented
tier: L3
created: 2026-11-29
updated: 2026-11-29
issue: 276
pr: null
branch: feat/visual-walkthrough-context-sync
owner: plan-slice-e4
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=crit-slice-e4-r2, round=1, sha=96a25fc0577b, summary=Round 2 独立复审通过（Must Fix = 0）：doc-plan audit SPEC/Todo 均 0 错；已对照真实源码核实 MF1（applyBpFilters 改走 syncWk({ silent: 1 }) 禁 scrollIntoView 劫持与不打断 [data-jump-blueprint]）、MF2（sUi() 末尾配 inWk 防重入锁与 (S.v, S.d, S.od) 键统一收口 toggle-only-diff 与全部跨页跳转，cWk()/syncChromeH() 清高亮并刷新 invRc()/apPv(S.d)）、MF3（visual-brief.mjs buildPerStepWalkthrough 对 brief/prototypes 源头置 targetId:'' 且保 I1023/I1132 锚点）及 3 项非阻塞项（.is-walk-focus 零 border-left、panels 保留字面量类名、fCm minW 兼防纵裁与 sMt 偏移）均完整闭环；全文件 <=800L、SCC=0、I1241..I1246 无编号冲突、10 项既有注入锚点与 Slice E3 边界零冲突。)"
related_prd: null
related_todo: ../todo/261129-issue276-visual-walkthrough-context-sync-todo.md
high_risk_paths: [kit/]
scope_files: [kit/skills/lib/visual-layout.mjs, kit/skills/lib/visual-brief.mjs, kit/skills/lib/visual-render.mjs, kit/skills/lib/visual-render-svg.mjs, kit/skills/lib/visual-render-panels.mjs, kit/skills/lib/visual-render-assets.mjs, kit/skills/lib/visual-render-client.mjs, kit/skills/lib/visual-render-client-camera.mjs, scripts/dev/fixtures-visual-walkthrough-sync.mjs (new), scripts/dev/injections-data-visual-walkthrough-sync.mjs (new)]
---

# Living Visual Brief 与全 10 类架构图上下文感知导览闭环 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨视觉模型、服务端渲染、客户端状态机与相机聚焦多模块改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / Issue / PR | `feat/visual-walkthrough-context-sync` / #276 / 待提审 |
| 负责人 / 内审状态 | plan-slice-e4 / `passed` |
| 规划态 | `autonomous`（需求边界与 4 项结构缺陷已在任务书冻结，无未决歧义；合并前仍经独立 Critique + 维护者 `approve`） |
| 关联 PRD / Todo | 无（单切片完整闭环）/ `docs/archive/todo/261129-issue276-visual-walkthrough-context-sync-todo.md` / `docs/archive/todo/261129-issue276-visual-walkthrough-context-sync-todo.md` |

- **变更一句话**：保留 `visual-layout.mjs` 导览步骤结构化元信息，将 `#walk-bar` 改造为覆盖变更蓝图、方案原型与全 10 类架构图的上下文感知导览闭环，消除跨页签劫持、切页残留、吸顶遮挡与多图相机聚焦 NaN/错位隐患。

## 系统变更全景

```mermaid
flowchart LR
  Brief["简报模型层"] -->|保留tab| Layout["布局渲染层"]
  Layout -->|零JSON膨胀| Client["导览状态机"]
  Client -->|单源摘要| Spec["Inspector规格"]
  Client -->|10图包围盒| Cam["相机聚焦"]
  Client -->|真浏览器| Cdp["Chrome CDP断言"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/visual-layout.mjs` | 修改 | 保留 `briefSpec.walkthrough` 的 `tab`/`kind` 元信息，禁止为 `brief`/`prototypes` 空目标强塞 `tree.nodes[idx]` |
| `kit/skills/lib/visual-brief.mjs` | 修改 | 为 `buildPerStepWalkthrough` 输出补充 `kind`，且对 `brief`/`prototypes` 步骤直接置 `targetId: ''`（不再退化填充架构 `candidateIds`），原样保留 `resolveWalkthroughTarget` 与 `resolveBriefVerdictMeta` 注入锚点 |
| `kit/skills/lib/visual-render.mjs` | 修改 | 放宽 `hasWalkthrough` 覆盖仅含多图/蓝图/原型的页面，将 `.pf-topbar` 与 `#walk-bar` 收入统一吸顶容器 `.pf-chrome-top` |
| `kit/skills/lib/visual-render-svg.mjs` | 修改 | 在 `visual-brief` JSON 载荷保留 `walkthrough[].tab`/`kind`，维持 `architecture-map` 零 `walkthrough` 膨胀 |
| `kit/skills/lib/visual-render-panels.mjs` | 修改 | 为 `panel-brief` 真实区块与直接变更切片卡提供稳定的语义发现结构，供客户端按 DOM 顺序零正则遍历 |
| `kit/skills/lib/visual-render-assets.mjs` | 修改 | 新增 `.pf-chrome-top` 吸顶层、通用 `.is-walk-focus`/`.is-flash-focus` 焦点高亮与 `--pf-chrome-h` 吸顶偏移防遮挡规则 |
| `kit/skills/lib/visual-render-client.mjs` | 修改 | 实现全上下文动态导览 `gWk()`、`syncWk()` 切页重算与空态收起、10 图 `idxTab`/`nRc` 兜底（含 `waterfall` 整行）与全页键盘控制 |
| `kit/skills/lib/visual-render-client-camera.mjs` | 修改 | 加固 `fCm(t, nid)` 空 `rc` 守卫、有限数与宽高比夹紧、宽节点不裁切与基于 `sMt` 的精确 Inspector 偏移计算 |
| `scripts/dev/fixtures-visual-walkthrough-sync.mjs (new)` | 新增 | 正反契约断言 + 复用 `scripts/dev/cdp-helper.mjs` 的双产物（`architecture-map` 与 `Living Visual Brief`）真浏览器 Chrome CDP E2E 实证 |
| `scripts/dev/injections-data-visual-walkthrough-sync.mjs (new)` | 新增 | 6 条专属故障注入复验条目（`I1241..I1246`），覆盖 4 类结构缺陷回归拦截 |

## 一、背景与边界声明

- **要改什么**：
  1. **消除 `visual-layout.mjs:759` 静默丢弃 `step.tab`**：`visual-brief.mjs:180-213` 为每步设置了 `tab`（`workflow` / `brief` / `architecture`），但 `visual-layout.mjs:759` 重映射时仅保留 `{ index, targetId, title, detail }`，丢弃 `tab` 且对空 `targetId` 强行填充 `tree.nodes[idx]?.id`，导致全部步骤被塞进 `architecture`。
  2. **重构客户端导览为上下文感知单源闭环**：当前 `visual-render-client.mjs:13,92,120,146` 依赖全局静态数组 `wk`，在 `panel-brief`、`panel-prototypes` 或其余 9 类图点击 `导览` 会立刻把用户劫持回 `architecture` 画布；改由客户端按当前视图（`S.v`）与当前图类（`S.d`）实时派生步骤，标题与详情单源复用 `getInspectorSpec(S.d, id, DM, hp())`，零额外 JSON 膨胀。
  3. **补齐切页联动同步、空态优雅收起与零遮挡吸顶布局**：当前 `#walk-bar` 展开时切换顶栏页签或画布图类页签会残留旧页签步骤；在 `panel-brief`/`panel-prototypes` 滚动模式下 `#walk-bar` 非吸顶会滚出视口，在画布模式展开 `#walk-bar` 未调用 `invRc()` 导致相机缓存 `rcC` 偏移；且 `.is-flash-focus` 仅作用于 `.pf-slice`，无法高亮蓝图其他区块与原型卡。
  4. **加固全 10 类图 `nRc`/`fCm` 聚焦并补齐真浏览器 Chrome CDP 实证**：当前 `waterfall` 节点仅以耗时条 `<rect>` 建索引（不含左侧标签且窄条可能退化），`fCm` 未校验 `rc` 非空、有限值及宽节点裁切；新增双产物 Chrome CDP 端到端断言。
- **不改什么**：
  - 严禁触碰并行 Slice E3（`collab-output-invariants-and-submit-sync`）所涉任何文件：`empirical-artifacts`、`review-ledger`、`markdown-scan`、`issue-quality`、`issue-template-hydrate`、`pr-template-hydrate`、`collab-render`、`flow-*`、`master-criteria-sync`、`platform-providers`、`github-client`、`local-issues`。
  - 不修改 `kit/skills/lib/visual-render-client-diagrams.mjs` 的 `getInspectorSpec` 签名与 10 类图 SVG 构建器结构（直接单源复用）。
  - 不破坏任何既有 `verify-injections` 锚点（`I964`、`I1021..I1024`、`I1132`、`I1140`、`I1205`、`I1207`、`I1208`）。
  - 不引入任何第三方依赖、不破坏 `<= 90 KB`（4 功能 10 图）/ `<= 180 KB`（富多图）单文件 HTML 体积红线、不违反所有 `.mjs <= 800` 行上限与 `SCC = 0`。
- **本期不做**：
  - 不新增自动播放计时器、语音播报、视频录制或复杂故事板编辑器。
  - 不更改 `feature-map.json` schema 或 `brief` sidecar schemaVersion。
  - 不在 JSON 载荷中为其余 9 类图预存重复的 `walkthrough` 数组（全部由客户端按 `DM.diagrams[S.d].nodes` 实时派生）。
- **复用既有模块**：
  - 单源节点详情规格：`kit/skills/lib/visual-render-client-diagrams.mjs` 的 `getInspectorSpec(t, id, DM, hp)`。
  - 单源画布选中与缩放聚焦：`kit/skills/lib/visual-render-client.mjs` 的 `slN(tab, id, { focus: 1 })`、`idxTab`、`nRc` 与 `kit/skills/lib/visual-render-client-camera.mjs` 的 `fCm`、`invRc`、`sMt`、`redM`。
  - 纯 Node 零依赖 Chrome CDP 驱动：`scripts/dev/cdp-helper.mjs` 的 `withHeadlessChromeCdp`。
  - 测试与注入自动发现：`scripts/dev/fixtures.mjs` 与 `scripts/dev/injections-data.mjs`（新增 `fixtures-*.mjs` / `injections-data-*.mjs` 自动发现，零改动调度器）。
- **架构基线关系**：严格遵循 `docs/TDD.md` 中的产品层零依赖、`kit/skills/` 单源装配至 `.agents/skills/`、`arch-rules`（`kit/**` 禁反向导入 `scripts/`）及单文件 HTML 离线自包含不变量，无任何冲突。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **模型层 `visualModel.walkthrough` 与 `pf-visual-data.walkthrough` 字段补全（向后兼容扩展）**：
   - `kit/skills/lib/visual-layout.mjs` `buildVisualModel()`：
     - `briefSpec.walkthrough` 重映射输出 `{ index, targetId, tab, ...(kind ? { kind } : {}), title, detail }`；
     - `tab` 规范为合法字符串（默认 `'architecture'`）；
     - 仅当 `tab === 'architecture'` 且 `step.targetId` 为空时才回退 `tree.nodes[idx]?.id || ''`，当 `tab` 为 `'brief'` / `'prototypes'` / 其他图类时严禁伪造无关 `tree.nodes[idx].id`；
     - 默认由 `tree.nodes` 生成的导览步显式携带 `tab: 'architecture'`。
   - `kit/skills/lib/visual-brief.mjs` `buildPerStepWalkthrough()`：
     - 为每类步骤附加 `kind`（`goal` / `flow-delta` / `module` / `decision` / `slice` / `open` / `pending`）；
     - 当 `step.tab === 'brief' || step.tab === 'prototypes'`（如 `mergedOpen` 待确认问题）时直接置 `targetId: ''`，严禁继续调用 `resolveWalkthroughTarget` 退化塞入 `candidateIds[stepIdx % len]`；
     - 保持 `resolveWalkthroughTarget`（`I1023`）与 `resolveBriefVerdictMeta`（`I1132`）函数签名和首行逻辑一字不改。
   - `kit/skills/lib/visual-render-svg.mjs` `buildIndexedVisualPayload()`：
     - `mode !== 'architecture-map'` 时保留 `tab`（及可选 `kind`）；`mode === 'architecture-map'` 继续省略 `walkthrough` 键，确保常青全景图 JSON 体积零增长。

2. **客户端上下文感知导览协议（`kit/skills/lib/visual-render-client.mjs`）**：
   - 新增统一上下文步骤生成器 `gWk()`，根据当前视图状态 `(S.v, S.d)` 返回当前页签的真实步骤数组，单步结构 `{ mode: 'node' | 'dom' | 'proto', tab, targetId?, el?, protoIdx?, title, detail }`：
     - **`S.v === 'canvas' && S.d === 'architecture'`**：
       - 建立 `DM.walkthrough` 中 `(w.tab || 'architecture') === 'architecture'` 按 `targetId` 的语义说明索引；
       - `DM.hasActiveDiff` 为真时，按四态优先级（`added: 0` -> `modified: 1` -> `removed: 2` -> `impacted: 3` -> `context: 4`，同级严格维持 `DM.tree.nodes` 原有域拓扑顺序）排序；若 `S.od`（只看改动）已开启，则过滤仅保留 `diffState !== 'context'` 节点；
       - `DM.hasActiveDiff` 为假时，直接按 `DM.tree.nodes` 域拓扑顺序遍历；
       - 每步标题与详情优先采用匹配的 `DM.walkthrough` 语义文案，缺省单源调用 `getInspectorSpec('architecture', n.id, DM, hp())` 补齐 `title` 与 `desc`。
     - **`S.v === 'canvas' && S.d !== 'architecture'`（其余 9 类图：`workflow` / `tree` / `erd` / `class` / `sequence` / `lifecycle` / `dataflow` / `timeline` / `waterfall`）**：
       - 直接读取 `(DM.diagrams && DM.diagrams[S.d] && DM.diagrams[S.d].nodes) || []`；
       - 每步调用 `getInspectorSpec(S.d, n.id, DM, hp())` 单源获取 `title` 与 `desc`（若 `sp.desc` 为空如 `lifecycle`，由 `sp.pill` 与 `sp.metrics` 前两项合成可读摘要；若为 `workflow` 且 `DM.walkthrough` 中存在同 `targetId` 且 `tab === 'workflow'` 的步骤，附带其流程变化说明）；
       - 执行导览聚焦仅调用 `slN(S.d, st.targetId, { focus: 1 })`，绝不切换 `S.d` 或 `S.v`。
     - **`S.v === 'brief'`（变更蓝图页 `#panel-brief`）**：
       - 按 DOM 实际渲染顺序收集真实可见目标（零正则解析）：
         1. `.pf-hero-strip`（Hero 变更总览，标题取 `.pf-h1`，详情取 `.pf-subtitle`）；
         2. `.pf-wave-panel`（1:N 子切片与波次导航，仅存在时纳入）；
         3. `.pf-decision-panel`（核心已拍板决策，仅存在时纳入）；
         4. `.pf-chain-panel`（下游波及与依赖传播链，仅存在时纳入）；
         5. `#pf-group-direct .pf-slice[data-slice-id]` 中未 `[hidden]` 的直接变更模块卡片（`S1..Sn`，标题取 `.pf-slice-title`，详情取状态与首条要点/文件路径）；
         6. `#pf-group-impacted`（若存在且未 `[hidden]`：当无直接变更卡时遍历其可见 `.pf-slice[data-slice-id]`，否则作为下游波及汇总区块纳入 1 步，避免几十张波及卡拖长导览）；
         7. `#panel-brief .pf-brief-sec`（按实际渲染顺序自动纳入 PR 差分、核心目标与不做边界、待确认问题、流程变化、冻结验收标准清单，标题取 `h3` 或 `.pf-criteria-sum`）。
       - 步进时严格保持 `S.v === 'brief'`，清理旧目标 `.is-walk-focus`/`.is-flash-focus`，为当前目标加 `.is-walk-focus` 并触发 `.is-flash-focus` 动画，执行 `el.scrollIntoView({ behavior: redM() ? 'auto' : 'smooth', block: 'center' })`。
     - **`S.v === 'prototypes'`（方案原型页 `#panel-prototypes`）**：
       - 按 DOM 顺序收集 `#pf-proto-grid .pf-proto-card[data-proto-index]`（`P1..Pn`），标题取 `P${idx+1} · h4`，详情取 `.pf-proto-cap` 或选中标记；
       - 步进时严格保持 `S.v === 'prototypes'`：非并排对比模式下自动同步激活对应 `[data-proto-tab="${idx}"]` 并仅显示当前卡片；并排对比模式（`.is-compare`）下保持并排并高亮当前卡片；施加 `.is-walk-focus`/`.is-flash-focus` 并平滑滚动至视口内。

3. **全 10 类图包围盒 `nRc` 与相机聚焦 `fCm` 契约加固**：
   - `kit/skills/lib/visual-render-client.mjs`：
     - `idxTab(tid)` 对 `waterfall` 结合 `DM.diagrams.waterfall.nodes` 计算含左侧标签与耗时条的完整行包围盒 `{ x: MN(n.lx, n.bx), y: n.y, w: MX(n.bx + MX(n.bw, 24) - MN(n.lx, n.bx), 120), h: MX(n.h, 24) }`；
     - `nRc(tid, nid)` 若 `bRects` 未命中或宽/高无效，回退读取 `DM.diagrams[tid].nodes` 中对应节点的有效坐标，并校验 `x/y/w/h/cx/cy` 全为 `Number.isFinite` 才返回。
   - `kit/skills/lib/visual-render-client-camera.mjs`：
     - `fCm(t, nid)` 校验 `r` 与 `c.base` 各项坐标为有限数，将 `a = clp(asp(s), 0.35, 4)` 夹紧至 `[0.35, 4.0]`；
     - 目标视口宽 `tw` 兼防横向超宽节点与纵向超长卡片（如多字段 ERD 实体）：`minW = MX(r.w * 1.25, r.h * 1.25 * a, 320)`，且 `tw = MN(MX(minW, c.base.w), MX(minW, MN(c.base.w * 0.72, MX((r.w || 220) * 3.2, 680))))`、`th = tw / a`；
     - 判空 `rc && rc.width > iw` 后按 `sMt(rc, { x: 0, y: 0, w: tw, h: th }).sc` 计算精确右侧抽屉避让偏移 `iw / (2 * MX(1e-6, sc))`，最终校验 `{ x, y, w, h }` 全有限后再调用 `aTo`。

4. **吸顶布局、切页联动同步与空态处理**：
   - `kit/skills/lib/visual-render.mjs`、`kit/skills/lib/visual-render-panels.mjs` 与 `kit/skills/lib/visual-render-assets.mjs`：
     - 将 `<header class="pf-topbar">` 与 `<div id="walk-bar">` 纳入统一吸顶容器 `<div class="pf-chrome-top">`，使其在 `body[data-mode-canvas="0"]`（蓝图/原型滚动模式）整体随视口吸顶且永不重叠，在 `body[data-mode-canvas="1"]`（画布模式）作为 flex 首项将 `<main class="pf-workspace">` 自然推至下方，彻底隔离 `.pf-hud-top-left` 与 `.pf-inspector`；
     - `.is-walk-focus` 仅使用 `box-shadow` 聚焦环（严禁出现 `border-left >= 2px solid`，守住 `StudioUX-C9`）；`visual-render-panels.mjs` 完整保留 `class="pf-hero-strip"` 等既有字面量类名并在其后追加可选 `data-walk-sec` 属性；
     - 新增 `syncChromeH()` 在 `#walk-bar` 展开/收起及 `resize` 时将 `.pf-chrome-top` 实际像素高度写入 `--pf-chrome-h` 并调用 `invRc()`，若当前处于画布模式且存在 GPU 预览偏移（`c.vb` 与 `c.cvb` 任一分量不同），立即重跑 `apPv(S.d)` 保持坐标对齐；使 `.pf-bp-toolbar`（`top: calc(var(--pf-chrome-h, 54px) + 4px)`）与 `scroll-margin-top`（`calc(var(--pf-chrome-h, 54px) + 16px)`）永不与 `#walk-bar` 重叠；
     - 放宽 `hasWalkthrough` 判定：`model.walkthrough.length > 0 || isBrief || showProtoTab || Object.values(model.diagrams || {}).some((d) => Array.isArray(d?.nodes) && d.nodes.length > 0)`。
   - 统一切页/过滤联动状态机（防重入 + 零滚动劫持）：
     - 引入 `S.wo`（导览栏展开标记 `0 | 1`）、当前上下文步骤快照 `S.wk`、上下文键 `S.wkKey`（`${S.v}|${S.v === 'canvas' ? S.d : ''}|${S.od ? 1 : 0}`）与防重入锁 `inWk`（`rWk()` 全程置 `inWk = 1` 并在 `finally` 复位）；
     - **所有视图/图类/`S.od` 切换统一在 `sUi()` 末尾收口**：无论经由 `[data-tab-target]`、`[data-diagram-tab]`、`toggle-only-diff`（`S.od`）、`lHs`（hash/popstate）、`[data-jump-tab]`、`[data-jump-node]`、`[data-jump-blueprint]`、`#btn-jump-diff-tree` 还是 `.pf-slice` 触发，只要 `S.wo === 1 && !inWk` 且新上下文键 `!== S.wkKey`，自动调用 `syncWk()`：重算 `S.wk = gWk()`，若 0 步骤则干净 `cWk()` 收起 `#walk-bar`；若跳转本身已选中 `cS()` 且命中 `S.wk` 则将 `S.wi` 对齐至该节点并静默同步 `#walk-bar` 文案，否则重置 `S.wi = 0` 并执行 `rWk()`；
     - **同页蓝图筛选严禁劫持滚动**：`applyBpFilters()` 内（含 `#pf-bp-search` `input` 与域/状态筛选按钮）当 `S.wo === 1` 时仅调用 `syncWk({ silent: 1 })`——只重算 `S.wk`、优先保留原高亮目标索引或夹紧 `S.wi` 并刷新 `#walk-bar` 徽标与文案（0 步则 `cWk()`），**严禁执行 `scrollIntoView` 或打断 `[data-jump-blueprint]` 回跳定位**；
     - `cWk()` 统一清理全部 `.is-walk-focus`/`.is-flash-focus`、复位 `S.wo = 0; S.wi = -1; S.wk = []; S.wkKey = ''`、隐藏 `#walk-bar` 并调用 `syncChromeH()`（含 `invRc()` 与画布 `apPv(S.d)` 刷新）；
     - 点击 `#btn-walk-start` 若当前视图 0 步骤则调用 `cWk()` 并弹 toast `当前视图暂无可导览项`；
     - 键盘 `ArrowRight` / `ArrowLeft` / `Escape` 在 `#walk-bar` 展开且焦点不在输入框时全页一致响应（蓝图、原型与全 10 图通用）。

### 数据与状态变更

本次不涉及任何持久化文件格式、账本或 schemaVersion 迁移；`pf-visual-data` 保持 `schemaVersion: 3` 且向后兼容。

### 异常、回退与安全边界

- 所有客户端文本仍经单源 `E()` 转义或 `.textContent` 写入，零 `innerHTML` 注入风险；`SAFE_FROM_BRIEF_RE_SRC`（`I1024`）原样保留。
- 无可导览项（空图、空蓝图筛选结果、无节点画布）时，禁止除以 0（`% 0 -> NaN`），直接 `cWk()` 收起 `#walk-bar` 并清理残留高亮类。
- Chrome CDP 不可用的最小容器环境下，`scripts/dev/fixtures-visual-walkthrough-sync.mjs` 遵循既有 `fixtures-deentropy-visual-freshness.mjs` 约定：非 CDP 契约断言始终强制执行，CDP 子段在检测到 `withHeadlessChromeCdp` 返回 `{ skipped: true }` 时降级为静态/VM 契约校验并在本机/有 Chrome 环境全量执行真浏览器断言。

### 实现顺序

1. **步骤 1（模型与载荷层）**：修改 `kit/skills/lib/visual-brief.mjs`、`kit/skills/lib/visual-layout.mjs`、`kit/skills/lib/visual-render-svg.mjs`，保留 `step.tab`/`kind` 且不伪造非架构目标 ID。
2. **步骤 2（渲染壳、区块标记与样式层）**：修改 `kit/skills/lib/visual-render.mjs`、`kit/skills/lib/visual-render-panels.mjs`、`kit/skills/lib/visual-render-assets.mjs`，落地 `.pf-chrome-top` 统一吸顶、`--pf-chrome-h` 变量避让、通用 `.is-walk-focus`/`.is-flash-focus` 高亮与宽化 `hasWalkthrough`。
3. **步骤 3（客户端导览状态机与 10 图相机加固）**：修改 `kit/skills/lib/visual-render-client-camera.mjs`、`kit/skills/lib/visual-render-client.mjs`，落地 `gWk()`、`syncWk()`、10 图 `idxTab`/`nRc`/`fCm` 加固、切页重算、空态收起与全页键盘控制。
4. **步骤 4（真浏览器 CDP 夹具、故障注入与双仓同步）**：新增 `scripts/dev/fixtures-visual-walkthrough-sync.mjs` 与 `scripts/dev/injections-data-visual-walkthrough-sync.mjs`，同步 `.agents/skills/` 与 `docs/architecture-map.html`，跑通全量门禁与故障注入。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 客户端按 `DM.diagrams[S.d]` 与真实 DOM 实时派生（已选） | 模型层仅保留 `walkthrough[].tab`/`kind`，其余 9 图由客户端直接遍历 `DM.diagrams[S.d].nodes` 并单源复用 `getInspectorSpec`，蓝图与原型直接遍历真实渲染 DOM | 零 JSON 体积膨胀（稳守 `<= 90 KB` / `<= 180 KB` 红线）、与当前筛选/折叠/展开态天然一致、零双源漂移 | 仅当未来需求要求为非架构 9 类图手工撰写脱离节点元数据的长篇定制解说稿时，才按需增补稀疏 override 映射 |
| 服务端为全部 10 类图与蓝图区块预生成静态 `walkthroughByTab` JSON | 在 `visual-layout.mjs` 中为 10 类图和蓝图各自序列化完整步骤数组进 `pf-visual-data` | 会造成大量与 `DM.diagrams`、`DOM` 重复的文本膨胀，触发 90 KB 体积红线且无法随蓝图实时筛选/折叠动态同步 | 若未来需要纯静态离线导出无 JS 的分步演示文稿时可作为独立导出器按需生成 |
| `#walk-bar` 用 JS 监听 `scroll` 动态 `position: fixed` + 手算 `top` | 保留平铺 DOM，靠 JS 定时量测 `.pf-topbar` 高度并设置 `#walk-bar` 固定偏移 | 在 `390x844` 窄屏多行折行与滚动瞬间易抖动、重叠 `.pf-topbar` 或漏算高度，远不如单容器 `.pf-chrome-top` 原生 CSS `position: sticky` 稳固 | 若未来顶栏需要滚动自动隐藏而导览栏常驻顶部时再改用独立吸顶槽 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/visual-layout.mjs` | 修改 | `buildVisualModel` 保留 `walkthrough[].tab`/`kind`，停止为非 `architecture` 步伪造 `tree.nodes[idx].id` | `visual-brief.mjs`、`visual-render-svg.mjs`、`architecture-map.mjs` |
| `kit/skills/lib/visual-brief.mjs` | 修改 | `buildPerStepWalkthrough` 附加 `kind`，对 `brief`/`prototypes` 步骤直接置 `targetId: ''`，保持 `resolveWalkthroughTarget`/`resolveBriefVerdictMeta` 锚点 | `doc-plan brief`、所有 Living Visual Brief 产物 |
| `kit/skills/lib/visual-render.mjs` | 修改 | 宽化 `hasWalkthrough`，用 `.pf-chrome-top` 包裹 `.pf-topbar` + `#walk-bar` | `docs/architecture-map.html` 与全部 Living Visual Brief HTML |
| `kit/skills/lib/visual-render-svg.mjs` | 修改 | `buildIndexedVisualPayload` 在 `visual-brief` 模式透出 `tab`/`kind`，`architecture-map` 维持零膨胀 | `visual-render.mjs` 与 `pf-visual-data` 消费者 |
| `kit/skills/lib/visual-render-panels.mjs` | 修改 | 保留既有字面量类名并补稳健语义属性（如 `data-walk-sec`）便于零正则遍历真实渲染区块 | `panel-brief` DOM 结构与客户端蓝图导览 |
| `kit/skills/lib/visual-render-assets.mjs` | 修改 | 增加 `.pf-chrome-top`、仅 `box-shadow` 的 `.is-walk-focus`、通用 `.is-flash-focus` 与 `--pf-chrome-h` 吸顶/滚动避让规则 | 浅/深色主题与 `1280x800`/`1024x768`/`390x844` 多视口布局 |
| `kit/skills/lib/visual-render-client.mjs` | 修改 | 上下文感知导览 `gWk()`、`sUi()` 末尾防重入 `syncWk()` 收口与 `applyBpFilters` 静默 `syncWk({ silent: 1 })`、10 图 `idxTab`/`nRc`（含 `waterfall`）、全页键盘响应、`syncChromeH()` + `invRc()` + `apPv(S.d)` | 所有渲染 HTML 的交互体验 |
| `kit/skills/lib/visual-render-client-camera.mjs` | 修改 | `fCm` 空 `rc`/有限数/宽高比/`minW` 兼防宽长节点裁切与精确 `sMt` 抽屉避让偏移加固 | 10 类图导览聚焦与双击聚焦 |
| `.agents/skills/lib/visual-*.mjs` | 同步 | 由 `node scripts/equip.mjs .` 自动同步，与 `kit/skills/lib/` 字节一致 | 仓内自用技能运行态 |
| `docs/architecture-map.html` | 同步 | 由 `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs render .` 重渲同步 | 本仓常青架构全景图 |
| `scripts/dev/fixtures-visual-walkthrough-sync.mjs (new)` | 新增 | 契约正反断言 + 双产物真浏览器 Chrome CDP E2E 实证 | `node scripts/dev/fixtures.mjs` 自动发现 |
| `scripts/dev/injections-data-visual-walkthrough-sync.mjs (new)` | 新增 | 6 条故障注入复验数据（`I1241..I1246`） | `node scripts/dev/verify-injections.mjs` 自动发现 |

- **对外可见的变化**：`Living Visual Brief` 与 `docs/architecture-map.html` 点击 `导览` 后按当前激活页面/图类上下文导览且永不劫持页签；`pf-visual-data.walkthrough[]` 在 Brief 模式下准确携带原始 `tab` 值（`architecture`/`workflow`/`brief`）而非全部退化为 `architecture`。
- **需要同步改的地方**：`.agents/skills/`（执行 `node scripts/equip.mjs .` 校验 `--check`）、`docs/architecture-map.html`（执行 `verify-tools.mjs render .` 校验 `--check`）；无需改动 `README.md`、`SKILL.md` 或 `AGENTS.md`（未变更 CLI 命令或协作协议）。

## 五、冻结的验收标准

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

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；全部改动集中于视觉布局、渲染与客户端交互脚本，不改变磁盘账本或外部数据格式，单次 `git revert` 并重跑 `node scripts/equip.mjs .` 与 `verify-tools.mjs render .` 即可完整无损回退。
- **高风险路径**：触碰 `kit/`（`AGENTS.md` 高风险路径），须经独立双门审查 + 故障注入复验，且严格守住 `visual-layout.mjs`（现 775 行）与 `visual-brief.mjs`（现 762 行）的 800 行红线（本次每文件仅增量 <= 8 行，不接近超限）。
- **故障注入预演**：复用 `scripts/dev/verify-injections.mjs` 与 `scripts/dev/injections-data.mjs` 自动发现机制，新增 `scripts/dev/injections-data-visual-walkthrough-sync.mjs (new)` 注入 `I1241..I1246`：
  - `I1241`：`kit/skills/lib/visual-layout.mjs` 丢弃 `step.tab` -> 触发 C1 红灯；
  - `I1242`：`kit/skills/lib/visual-render-client.mjs` 绕过当前视图上下文强行切回 `architecture` -> 触发 C2/C4/C6 红灯；
  - `I1243`：`kit/skills/lib/visual-render-client.mjs` 关闭切页/切图时 `syncWk()` 重算 -> 触发 C5/C6 红灯；
  - `I1244`：`kit/skills/lib/visual-render-client-camera.mjs` 去除 `fCm` 空 `rc`/有限数守卫 -> 触发 C3/C6 红灯；
  - `I1245`：`kit/skills/lib/visual-render-assets.mjs` 移除 `.pf-chrome-top` 吸顶或 `.is-walk-focus` 焦点规则 -> 触发 C4/C5/C6 红灯；
  - `I1246`：`kit/skills/lib/visual-render.mjs` 收窄 `hasWalkthrough` 仅看 `model.walkthrough` -> 触发 C5 红灯。

## 澄清与补充记录

- Round 1 Critique 修订闭环（`crit-slice-e4-r1`）：已吸收全部 3 项 Must Fix（MF1 同页蓝图筛选改走 `syncWk({ silent: 1 })` 禁 `scrollIntoView` 劫持滚动；MF2 在 `sUi()` 末尾配 `inWk` 锁与 `(S.v, S.d, S.od)` 键收口全部跨页跳转与 `S.od` 联动，并在 `cWk()`/`syncChromeH()` 刷新 `apPv(S.d)`；MF3 `visual-brief.mjs` 对 `brief`/`prototypes` 步骤源头置 `targetId: ''`）及 3 项非阻塞提醒（`.is-walk-focus` 零 `border-left`、`visual-render-panels.mjs` 保留字面量类名、`fCm` `minW` 兼顾 `r.h * 1.25 * a`）。

## 实现说明

- **实际落地摘要**：在 `visual-brief.mjs` / `visual-layout.mjs` / `visual-render-svg.mjs` 完整保留 `tab`/`kind` 且对非架构步置 `targetId: ''`（全景图零 JSON 膨胀）；在 `visual-render.mjs` / `visual-render-panels.mjs` / `visual-render-assets.mjs` 落地 `.pf-chrome-top` 统一吸顶、`data-walk-sec` 语义锚点与零 `border-left` `.is-walk-focus`/`.is-flash-focus` 高亮；在 `visual-render-client.mjs` / `visual-render-client-camera.mjs` 实现上下文感知 `gWk()`/`syncWk()`、`sUi()` 末尾 `inWk` 防重入统一同步、同页筛选静默 `syncWk({ silent: 1 })`、全 10 图 `idxTab`/`nRc`/`wfBox` 与 Inspector 宽节点防裁切 `fCm`；补齐 `fixtures-visual-walkthrough-sync.mjs`（含 Chrome CDP 双产物实测）与 `injections-data-visual-walkthrough-sync.mjs`（`I1241..I1246`）。
- **与草案的差异**：Chrome CDP 截图实测发现右侧 Inspector 展开时聚焦宽 `waterfall` 行会导致左侧标签边缘轻度裁切，在 `fCm` 中按可视剩余宽度系数 `wf = rc.width / Math.max(120, rc.width - iw)` 放大 `mw`（未展开 Inspector 时恒为 `1`，严格满足 C3 下限且消除宽行左裁切）。
- **关联同步文件**：`.agents/skills/lib/visual-*.mjs`、`.agents/skills/.pf-manifest.json`（`node scripts/equip.mjs .`）、`docs/architecture-map.html`（`verify-tools.mjs render .`）。
