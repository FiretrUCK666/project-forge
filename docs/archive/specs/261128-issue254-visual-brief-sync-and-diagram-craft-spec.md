---
kind: spec
title: Living Visual Brief 单源全链路同步与多尺度 10 类图双通道视觉体系
status: implemented
tier: L3
created: 2026-11-28
updated: 2026-11-29
issue: 254
pr: 255
branch: feat/visual-brief-sync-and-diagram-craft
owner: planner-s3-visual
plan_mode: interactive
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-s3-r2, round=2, sha=eed463d3d576, summary=Round 2 独立只读复核通过（0 Major）：对照 #1196 Round 1 全部 5 项 Major（M1-M5）与 4 项 Should-Fix（S1-S4）及底层源码逐条验真，确认 90KB/180KB 单源体积去重与按需 symbol/懒生成帮助、TEXT_OVERFLOW_BOX 按图分治（waterfall 校 labelW）与 tree 裁剪前移及 Hero briefTitle 解耦、静态边方向归一（importer dependsOn imported）与 computeDiffOverlay 第 3 参数 {analysis}、Figma 相机 4 项边界（deltaMode/letterbox 逆投影/Space 与中键复位/rAF 抢占与停帧）、kit/ 54 条既有注入与 fixtures-studio-ux/fixtures-visual-engine 硬约束及整卡点击排除交互子元素、8 类通用角色表与反例、flow-lifecycle-hooks 单源封装（保 flow-lifecycle 不超过 788L）、--remove-prototype 三处同步及超过 18 边短路退让全部闭环；全量依赖 DAG 严格单向（SCC=0）、全部触及文件不超过 800L、audit 0 错误。)"
related_prd: null
related_todo: ../todo/261128-issue254-visual-brief-sync-and-diagram-craft-todo.md
high_risk_paths: [kit/]
scope_files: [kit/skills/lib/visual-brief-sync.mjs, kit/skills/lib/visual-semantics.mjs, kit/skills/lib/visual-render-client-camera.mjs, kit/skills/lib/visual-brief.mjs, kit/skills/lib/visual-brief-store.mjs, kit/skills/lib/visual-brief-doc-extract.mjs, kit/skills/lib/visual-router.mjs, kit/skills/lib/visual-layout.mjs, kit/skills/lib/visual-layout-diagrams.mjs, kit/skills/lib/visual-layout-charts.mjs, kit/skills/lib/visual-geometry-check.mjs, kit/skills/lib/visual-render.mjs, kit/skills/lib/visual-render-svg.mjs, kit/skills/lib/visual-render-panels.mjs, kit/skills/lib/visual-render-assets.mjs, kit/skills/lib/visual-render-client.mjs, kit/skills/lib/visual-render-client-diagrams.mjs, kit/skills/lib/doc-plan-clarify.mjs, kit/skills/dev-plan/scripts/doc-plan.mjs, kit/skills/dev-plan/scripts/doc-plan-ops.mjs, kit/skills/dev-plan/scripts/doc-plan-brief.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs, kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs, kit/skills/dev-flow/scripts/flow-lifecycle.mjs, kit/skills/dev-flow/scripts/flow-inspect.mjs, kit/skills/dev-flow/scripts/flow-merge.mjs, kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs, kit/skills/dev-plan/SKILL.md, kit/skills/dev-flow/SKILL.md, scripts/dev/fixtures-s3-visual.mjs, scripts/dev/injections-data-s3-visual.mjs, scripts/dev/fixtures.mjs, scripts/dev/injections-data.mjs]
depends_on: []
---

# Living Visual Brief 单源全链路同步与多尺度 10 类图双通道视觉体系 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块视觉内核、跨平台画布交互引擎、多技能生命周期联动与高风险路径 `kit/`；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-28` / `2026-11-29` |
| 分支 / Issue / PR | `feat/visual-brief-sync-and-diagram-craft` / #254 / #255 |
| 负责人 / 内审状态 | planner-s3-visual / `rejected`（Round 1 全部 5 项 Major M1–M5 与 4 项 Should-Fix S1–S4 已逐条闭环修订，待 Round 2 新独立复核人审验） |
| 规划态 | `interactive`（基于 `main @ 81238c3` 全量源码勘察、用户真实截屏反馈与 Round 1 Critique 修订定案，无待拍板事项） |
| 关联 PRD / Todo | 独立 Slice 3 SPEC / `docs/archive/todo/261128-issue254-visual-brief-sync-and-diagram-craft-todo.md` |

- **变更一句话**：新增 `visual-brief-sync.mjs`、`visual-semantics.mjs` 与 `visual-render-client-camera.mjs` 三个单源内核模块，收口 `doc-plan`/`dev-flow`/`verify-tools` 全链路 Living Visual Brief 同步、根治 4 类投影与链接断裂点、固化 5 里程碑 `[SHOW USER]` 提醒与 `--remove-prototype` 闭环，并将面向任意项目的 10 类图升级为「按需矢量角色微图标 + 非空交互图例 + 正交 4 态 + 证据链路语义胶囊（`> 18` 边短路退让）+ 全图 CJK 防溢出与目录树根名隔离 + Figma 级跨平台 `rAF` 阻尼相机手势 + 去文字墙蓝图与全 10 类图双向 Inspector 联动」体系，严守 90 KB / 180 KB HTML 体积预算、`<= 800L`、`SCC = 0` 与全部 54 条既有注入锚点。

## 系统变更全景

```mermaid
flowchart LR
  Plan["规划与流转入口"] --> Sync["Brief同步内核"]
  Sync --> Ext["文档与Diff投影"]
  Ext --> Sem["通用语义分类器"]
  Sem --> Lay["布局与双重几何门"]
  Lay --> Ren["双通道SVG与蓝图"]
  Ren --> Cam["Figma丝滑相机"]
  Cam --> Show["SHOW USER提醒"]
```

| 模块 / 文件 | 现有/预估行数 | 变更性质 | 核心职责 |
| --- | --- | --- | --- |
| `kit/skills/lib/visual-brief-sync.mjs` (new) | new / ~240L | 新增 | 单源 `syncVisualBrief` 生命周期同步内核（自动穿透 `workRoot`、在 `verify`/`submit` 注入 3-dot `prDiff`、联动刷新父 `master-prd`）与 5 里程碑 `[SHOW USER]` 格式化器 |
| `kit/skills/lib/visual-semantics.mjs` (new) | new / ~285L | 新增 | 两级数据驱动通用角色分类器、8 类按需纯矢量 SVG symbol 微图标库、方向归一的依赖边聚合与反向 BFS `impacted` 推导、证据驱动链路语义与 `> 18` 边短路退让胶囊定位 |
| `kit/skills/lib/visual-render-client-camera.mjs` (new) | new / ~165L | 新增 | 替换旧版相机与滚轮代码的 Figma 级跨平台画布手势与 60fps `rAF` 阻尼相机（`deltaMode` 归一、letterbox 逆投影锚点、触控板双指平移、`Ctrl/Cmd+Wheel` 连续指数缩放、`Space+拖拽`/中键抢占与停帧阈值） |
| `kit/skills/lib/visual-brief-store.mjs` | 382L / ~470L | 修改 | 5 级 `resolveBriefTargetKey`、`resolveEffectiveWorkRoot`、`resolveSliceBriefKey`（消除裸 `issue-N.html` 404）与 `removePrototypeAttachment` |
| `kit/skills/lib/visual-brief-doc-extract.mjs` | 394L / ~480L | 修改 | 表头驱动任意列数变更表解析（兼容 3 列与 4+ 列表）、无 frontmatter `scope_files` 时自动抽路径并与 `prDiff.materialFiles` 融合 |
| `kit/skills/lib/visual-brief.mjs` | 662L / ~695L | 修改 | `resolveBriefVerdictMeta` 融合文档生命周期与 `confirmedState`、`computeSliceWave` 融合 `depends_on` 与显式波次、分离 `treeRepoName` 与 `briefTitle`、透传 `prDiff` 与反向 BFS `impacted` 回填（原位保留 `resolveWalkthroughTarget` 护 `I1023`） |
| `kit/skills/lib/visual-router.mjs`、`visual-layout.mjs`、`visual-layout-diagrams.mjs`、`visual-layout-charts.mjs` | 413L / 608L / 371L / 292L（改后均不超过 685L） | 修改 | 新增单源 `fitTextToBoxWidth`（CJK 双宽 + 徽章净空）；将 `tree` 超 48 节点裁剪与 `treeRepoName` 归一前移至 `buildVisualModel`（校验前完成）；`computeDiffOverlay` 向后兼容新增 `{ analysis }` 参数；透传 `role` 与 `tree.roleLegend`（原位保留 `I964`/`I1011`/`I1012`/`I1013`） |
| `kit/skills/lib/visual-geometry-check.mjs` | 300L / ~395L | 修改 | 新增 `LABEL_OVERLAP_BOX`（扫描线校验常驻边胶囊与节点零重叠）与按图分治的 `TEXT_OVERFLOW_BOX`（`waterfall` 校验左侧 `node.labelW` 而非甘特条 `node.w`，原位保留 `I1014`/`I1015`） |
| `kit/skills/lib/visual-render-svg.mjs`、`visual-render.mjs`、`visual-render-panels.mjs`、`visual-render-assets.mjs`、`visual-render-client.mjs`、`visual-render-client-diagrams.mjs` | 438L / 171L / 429L / 107L / 386L / 178L（改后均不超过 540L） | 修改 | 按活跃角色输出 SVG defs symbol、单源 `tree.roleLegend`（节点仅存短键 `role`）、`compactDiagramData` 零重排零覆写根名、Hero `<h2>` 改读 `model.briefTitle \|\| model.title`、懒生成 `?` 帮助弹层、双通道正交 CSS（零未定义变量、禁左侧 `>= 2px solid` 彩条）、整卡点击排除交互子元素、全 10 类图双向 Inspector（原位保留 `I1021`/`I1022`/`I1024`） |
| `kit/skills/dev-plan/scripts/doc-plan.mjs`、`doc-plan-ops.mjs`、`doc-plan-brief.mjs`、`kit/skills/lib/doc-plan-clarify.mjs` | 752L / 614L / 444L / 390L（改后均不超过 765L） | 修改 | 统一经 `syncVisualBrief` 收口全量刷新与 `[SHOW USER]` 输出；三处同步 `--remove-prototype` 过 `cli-parity.mjs`（原位保留全部既有注入锚点） |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`flow-lifecycle-finalize.mjs`、`flow-lifecycle.mjs`、`flow-inspect.mjs`、`flow-merge.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs` | 613L / 290L / 782L / 772L / 731L / 137L（`flow-lifecycle.mjs` 净增不超过 6L，全部不超过 790L） | 修改 | 在 `flow-lifecycle-hooks.mjs` 封装 `runLifecycleVisualBriefHook`（含 `[SHOW USER]` 与 JSON `showUserNotice`），各入口仅 1–3 行调用；`verify-tools render` 输出 `[SHOW USER]`（原位保留 `I962`/`I986` 及全部既有注入锚点） |
| `kit/skills/dev-plan/SKILL.md`、`kit/skills/dev-flow/SKILL.md` | 12794B / 12750B（改后均低于 13400B） | 修改 | 写入 `[SHOW USER]` 必须呈递用户硬约定与 `--remove-prototype` 命令流，严守 `KIT_SKILL_WARN_BYTES = 14336 B` |
| `scripts/dev/fixtures-s3-visual.mjs` (new)、`scripts/dev/injections-data-s3-visual.mjs` (new)、`scripts/dev/fixtures.mjs`、`scripts/dev/injections-data.mjs`、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`、`README.md`、`README.en.md` | 门禁内 | 新增 / 同步 | 正反双向夹具（含纯 CLI/纯库/空仓反例与 500 节点 / 1000 边 `< 1000 ms` 压测）、`I1131..I1140` 故障注入与常青文档/双语 README 同步 |

## 一、背景与边界声明

- **要改什么**：从架构上一次性根治 Living Visual Brief 全链路同步断裂、多图双通道视觉表达、目录树与全 10 类图文本溢出、跨平台画布生硬跳格、变更蓝图文字墙压迫感及全图双向 Inspector 联动等核心缺陷，同时严守 90 KB / 180 KB HTML 体积预算、全部 54 条既有注入锚点与既有蓝图 DOM/CSS 契约：
  1. **单源 Living Visual Brief 同步内核与 4 类断裂点根治**：以 `kit/skills/lib/visual-brief-sync.mjs` (new) 收口分散在 `doc-plan` 与 `dev-flow` 的 Brief 刷新逻辑，根治 5 级 `targetKey` 失联与 `workRoot` 漏穿透、已批准/实施中 SPEC 错标「草稿」、兄弟切片裸 `issue-248.html` 404 与波次误判、无 frontmatter `scope_files` 或 4+ 列表格漏抽改动文件、以及 `impacted` 依赖波及不自动推导的问题；补齐 5 里程碑确定性 `[SHOW USER]` 输出与 `doc-plan brief --remove-prototype <id>`。
  2. **面向任意项目的 10 类图双通道视觉体系与体量预算守护**：以 `kit/skills/lib/visual-semantics.mjs` (new) 提供数据驱动的两级角色分类、按活跃角色按需输出的纯矢量 SVG defs 微图标、左下角真实非空交互计数图例、角色色 vs Brief 4 态正交双通道、证据驱动链路语义胶囊（`> 18` 边提前短路退让 + `LABEL_OVERLAP_BOX` 零遮挡门禁）；节点仅存短键 `role`、角色元数据单源存 `tree.roleLegend`、`?` 帮助弹层客户端懒生成，确保 4 功能全 10 图 `<= 90 KB`（`92,160 B`）且本仓 `docs/architecture-map.html <= 180 KB`（`184,320 B`）。
  3. **目录树根名隔离、全 10 类图 CJK 文本零溢出与零绕过几何门禁**：彻底解耦 `treeRepoName`（真实仓库目录名）与 `briefTitle`（长中文简报标题，由 `visual-render-panels.mjs:252` Hero `<h2>` 读取），并将 `tree` 超 48 节点裁剪与根名归一前移至 `buildVisualModel`（在 `verifyMultiDiagramGeometry` 之前完成，`compactDiagramData` 零重排零覆写）；在 `visual-geometry-check.mjs` 落地按图分治的 `TEXT_OVERFLOW_BOX`（`waterfall` 校验左侧 `node.labelW` 而非甘特条 `node.w`）。
  4. **Figma 级跨平台画布手势与 60fps `rAF` 阻尼相机**：以 `kit/skills/lib/visual-render-client-camera.mjs` (new) 替换 `visual-render-client.mjs` 旧相机/滚轮代码，落地 `deltaMode` 归一化、SVG `xMidYMid meet` letterbox 精确逆投影锚点、触控板双指平移、`Ctrl/Cmd+Wheel` 与捏合连续指数缩放、`Space+拖拽`/中键平移优先级与 `blur`/`keyup` 复位、以及 `rAF` 抢占中断与收敛停帧阈值。
  5. **变更蓝图去文字墙重构与全 10 类图双向 Inspector 深度优化**：在严格遵守 `fixtures-studio-ux.mjs` 全部 DOM 顺序/类名/文案/零左侧彩条约束的前提下重整蓝图主次层次（零信息丢失），卡片整卡点击跳画布严格排除内部交互子元素（`button, a, summary, details, input, [data-copy-path]`），全 10 类图节点/连线在 Inspector 呈现统一 6 段清晰层次并 100% 双向回跳。
- **不改什么**：锁定依赖图语义、sidecar v1 兼容、常青 0 脏态、贴线文件 800 行预算、蓝图既有契约与 54 条既有故障注入锚点：
  - 不改动 `kit/skills/lib/doc-slice-graph.mjs` 的 `sliceKeyOf` 依赖图键语义，改在视觉投影层 `resolveSliceBriefKey` 映射可读简报文件名；
  - 不破坏 `BRIEF_SCHEMA_VERSION = 1` 与既有仓外 `<gitCommonDir>/project-forge-flow/briefs/*.json` sidecar 向后兼容；
  - 不破坏常青 `docs/architecture-map.html` 0 脏态不变量（`detectDirtyDiffOverlay(html).dirty === false`、`I986` 禁传 `changedFiles` 污染常青图、`fixtures-studio-ux.mjs:581` 零 Brief 私有类泄露）；
  - 不突破 4 功能全 10 图 `<= 90 KB`（`92,160 B`）与本仓 `docs/architecture-map.html <= 180 KB`（`184,320 B`）体量硬门槛；
  - 不向贴线文件 `flow-lifecycle.mjs`（现 782L，本次净增 `<= 6L`）、`flow-inspect.mjs`（现 772L）、`doc-plan.mjs`（现 752L）堆砌业务逻辑；
  - 不破坏命中 `scope_files` 的全部 54 条既有故障注入锚点与 `fixtures-studio-ux.mjs` / `fixtures-visual-engine.mjs` 既有硬约束；
  - 不在 `GENERIC_E2E_CONTRACT_PATHS`（如 `kit/skills/dev-plan/scripts/doc-plan-brief.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/SKILL.md`）中引入特定浏览器测试框架名（遵守 `preflight-contract-rules.mjs` `FORBIDDEN_E2E_TOOLS_RE`）。
- **本期不做**：不引入任何第三方运行时依赖（仅 Node 18+ `node:*`）；不新增第 9 个内置技能；不做特定业务/Web 框架名称硬编码分类；不执行发版、打标签或修改历史 `docs/archive/` 与 `docs/release-notes/`。
- **复用既有模块**：复用全部既有差分、视觉存储、布局路由、CJK 宽度度量、几何校验与规划文档索引原语，绝不另起炉灶：
  - `kit/skills/lib/diff-materiality.mjs`（`computePrDiffContext`、`classifyDiffMateriality`）：复用既有 3-dot `merge-base...HEAD` 差分、1-hop 邻域与有界 hunk 提取；
  - `kit/skills/lib/visual-brief-store.mjs`（`resolveBriefPaths`、`listBriefSidecars`、`computeBriefFingerprint`、`resolveConfirmedState`、`formatClickableFileUri`、`stripHomedirLeaks`、`stagePrototypeAttachment`）；
  - `kit/skills/lib/visual-layout.mjs`（`DOMAIN_PALETTES`、`clipAtSemanticBoundary`、`escapeHtml`、`escapeXml`、`sanitizeSafeHref`、`toRelPath`）；
  - `kit/skills/lib/visual-router.mjs`（`displayWidth`、`truncateLabel`、`routeEdgesOrthogonal`、`roundedOrthogonalPath`）；
  - `kit/skills/lib/visual-geometry-check.mjs`（`verifyDiagramGeometry` 现有 X 轴扫描线二分索引与 `computeOverlapArea`）；
  - `kit/skills/lib/architecture-map.mjs`（`collectRepoVisualEvidenceSync`、`detectDirtyDiffOverlay`、`verifyArchitectureMapSync`）；
  - `kit/skills/lib/doc-frontmatter.mjs`（`parseDocFilename`、`parseDocFrontmatter`）、`kit/skills/lib/plan-index.mjs`（`indexPlanDocs`、`isPlanDocApproved`）、`kit/skills/lib/ledger.mjs`（`readTaskLedger`、`listTaskLedgers`、`updateTaskLedger`）。
- **架构基线关系**：严格对齐 `docs/TDD.md` 双层平面与 `AGENTS.md` `arch-rules`（`kit/**` 零反向导入 `scripts/lib/**` 或 `scripts/dev/**`）。依赖 DAG 保持严格单向且 `SCC = 0`：`visual-router.mjs` <- `visual-semantics.mjs` <- `visual-layout.mjs` / `visual-render-svg.mjs` / `visual-render.mjs`；`visual-render-client-camera.mjs` <- `visual-render.mjs`；`visual-brief-store.mjs` <- `visual-brief-doc-extract.mjs` <- `visual-brief.mjs` <- `visual-brief-sync.mjs` <- `doc-plan*.mjs` / `flow-*.mjs` / `verify-tools-render.mjs`。实现完成后同步更新 `docs/TDD.md` 与 `docs/feature-map.json`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **单源 Brief 同步内核、`flow-lifecycle-hooks.mjs` 封装与 `[SHOW USER]` 契约（`kit/skills/lib/visual-brief-sync.mjs` (new) + `visual-brief-store.mjs`）**：
   - `resolveBriefTargetKey({ mainRoot, workRoot, briefKey, taskId, file, ledger, masterPrdRel })`（导出于 `visual-brief-store.mjs`）：按 5 级确定性优先级解析目标 key：
     1. 显式 `briefKey` 或 `ledger?.briefKey`（命中已有 sidecar）；
     2. `taskId` / 文档 frontmatter `task_id` / `ledger?.taskId`（`sanitizeBriefKey` 命中 sidecar）；
     3. `file` 经 `parseDocFilename(file)?.slug` 剥离日期、`issue<N>-` 与 `-(prd|spec|todo)` 后缀后的可读 slug（命中 sidecar）；
     4. `fmData.kind === 'prd'` 或 `masterPrdRel` 经 `deriveMasterPrdBriefKey(...)`（命中 sidecar）；
     5. 扫描 `listBriefSidecars(mainRoot)` 精确匹配 `sc.taskId === candTask` 或 `sc.masterPrdRel === normRel`。
   - `resolveEffectiveWorkRoot({ mainRoot, workRoot, ledger })`（导出于 `visual-brief-store.mjs`）：显式非 `mainRoot` 的 `workRoot` 优先；其次若 `ledger?.worktreePath` 存在磁盘目录则穿透至 `resolve(mainRoot, ledger.worktreePath)`；最后回退 `mainRoot`。
   - `syncVisualBrief({ mainRoot, workRoot, stage, file, taskId, briefKey, ledger, addedDecision, createIfMissing, includePrDiff, prDiffBase, showUser })`（导出于 `visual-brief-sync.mjs`）：
     - 统一承接 `doc-plan`（`triage`/`note`/`init`/`slice`/`clarify`/`audit`/`critique-pass`/`critique-reject`/`critique-continue`/`critique-override`/`approve`）与 `dev-flow`（`start`/`verify`/`submit`/`finalize`/`merge`）；
     - `verify`/`submit` 阶段自动调用 `computePrDiffContext(effWork, { baseRef: prDiffBase || sidecar?.prDiffBase || ledger?.baseBranch || 'main' })` 注入真实 3-dot `prDiff`（非 Git 或无 merge-base 静默降级 `null`）；
     - 子切片刷新时非致命联动重渲父 `master-prd` Brief；升级 `visual-brief.mjs` 原有 `refreshVisualBriefForDoc` 复用 `resolveBriefTargetKey` + `resolveEffectiveWorkRoot` + 可选 `prDiff`。
   - **`flow-lifecycle-hooks.mjs` 单源封装（护 782L `flow-lifecycle.mjs` 净增 `<= 6L`）**：在 `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`（现 613L）新增 `runLifecycleVisualBriefHook({ stage, mainRoot, implRoot, taskId, ledger, opts })`，内部统一调用 `syncVisualBrief` 并在非 `--json` 时直接输出 `[SHOW USER]` 文本块、在 `--json` 时返回 `{ visualBrief, showUserNotice }` 供负载展开；`flow-lifecycle.mjs`（`verify`/`submit`）、`flow-lifecycle-finalize.mjs`、`flow-inspect.mjs`（`start`）、`flow-merge.mjs` 各仅 1–2 行调用。
   - `formatShowUserNotice` / `emitShowUserNotice`（导出于 `visual-brief-sync.mjs`）：在 5 个里程碑（① `doc-plan triage`/`init`/`slice`；② `clarify`/`critique-*`；③ `approve`；④ `flow verify`/`submit`；⑤ `verify-tools render`）统一输出 `[SHOW USER]` 文本块与 `--json` `showUserNotice`（含可点击 `file://` URI、状态与变更/图表计数）。

2. **4 类投影与链接断裂点根治 & 原型生命周期三处同步（`visual-brief.mjs` + `visual-brief-doc-extract.mjs` + `visual-brief-store.mjs`）**：
   - **生命周期 `verdictStatus` 融合（`resolveBriefVerdictMeta`）**：融合主文档（优先 `spec` > `prd` > `todo`）`status`、`isPlanDocApproved`、关联 `ledger.status` 与 `confirmedState`：`stale` -> `待重审` (`warn`)；`implemented`/`done`/`merged` -> `已完成` (`pass`)；`in_review`/`submitted`/`local-ready` -> `审查中` (`pass`)；`implementing`/`started`/`verified`/`finalized` -> `实施中` (`pass`)；`approved` 或 `isPlanDocApproved` -> `已批准` (`pass`)；其余 `confirmed` -> `已确认` (`pass`)，否则 `草稿` (`warn`)。
   - **兄弟切片可读 key 零 404 与准确 `wave` 推导**：`resolveSliceBriefKey(mainRoot, slice, sidecars)` 优先返回已有 sidecar 的 `briefKey`，其次非 `issue-\d+` 的 `task_id` 或 `parseDocFilename(slice.rel)?.slug`，消除裸 `issue-248.html` 404（绝不改动 `doc-slice-graph.mjs` `sliceKeyOf` 依赖键）；`computeSliceWave` 优先 `depends_on` 拓扑深度并兼容读取切片 `frontmatter.wave`/标题或父 PRD 波次表声明。
   - **任意列数变更表 + `prDiff` 融合抽取**：`extractFileNotesFromTables` 改为表头驱动状态机动态识别 `fileColIdx`/`kindColIdx`/`summaryColIdx`（兼容 3 列、4+ 列含行数/摘要表）；`extractPlanDocProjection` 合并 frontmatter `scope_files`、正文变更表路径、`影响路径` 行路径与 `prDiff.materialFiles`，统一送入 `mapScopeFilesToFeatures`。
   - **原型槽位移除（`--remove-prototype <id>`，严格三处同步过 `cli-parity.mjs`）**：① `kit/skills/dev-plan/scripts/doc-plan.mjs` 在 `multiFlags` 注册 `'remove-prototype'` 并在 `printHelp()` 同步；② `kit/skills/dev-plan/scripts/doc-plan-brief.mjs` 读取 `opts['remove-prototype']` 计入 `hasMutation` 并透传给 `upsertVisualBrief`；③ `kit/skills/dev-plan/SKILL.md` 命令流同步 `--remove-prototype "<id>"`；`removePrototypeAttachment` 安全删除 `<briefKey>-prototypes/<basename(stagedFile)>`（防路径穿越）与 sidecar 条目（未命中抛 `PROTOTYPE_ID_NOT_FOUND`），推进指纹（`confirmed -> stale`）并重绘 HTML。

3. **数据驱动 8 类通用角色分类、方向归一静态边与高密度短路退让（`kit/skills/lib/visual-semantics.mjs` (new)）**：
   - **两级角色分类 `classifyFeatureRole(feature, domain, analysis)`**：
     - 优先级 1：读取 `feature.role` 或所属 `domain.role`（命中内置角色直接映射；若为仓库自定义角色名如 `compiler`/`physics`，保留原显示名并按确定性哈希分配色板与默认图标）；
     - 优先级 2（缺失显式 `role` 时按跨语言结构信号表自动归纳，零特定 Web/框架名硬编码，空分类绝不进入 `roleLegend`）：

     | 角色 ID | 中文标签 | 调色盘 | 跨语言结构证据信号（路径段 / 扩展名 / 拓扑度） |
     | --- | --- | --- | --- |
     | `ui` | 视图 / UI | `sky` | 路径段含 `ui\|view\|views\|page\|pages\|component\|components\|screen\|widget\|frontend\|render\|canvas\|layout\|theme` 或样式/模板后缀（`css`、`scss`、`less`、`html`、`svg`、`qml`、`xaml`） |
     | `entry` | 入口 / 接口 | `indigo` | 路径段含 `api\|route\|router\|routes\|controller\|handler\|server\|http\|grpc\|rpc\|gateway\|endpoint\|main\|app\|index` 或 `fanIn === 0 && fanOut > 0` 且位于顶层入口 |
     | `service` | 服务 / 编排 | `teal` | 路径段含 `service\|services\|domain\|usecase\|workflow\|flow\|orchestrat\|engine\|pipeline\|planner\|scheduler\|worker\|job\|lifecycle` |
     | `data` | 数据 / 存储 | `amber` | 路径段含 `db\|data\|store\|storage\|repo\|repository\|model\|schema\|migration\|cache\|sql\|ledger\|state\|persist\|index` |
     | `cli` | CLI / 工具 | `violet` | 路径段含 `cli\|cmd\|bin\|script\|scripts\|tool\|tools\|skill\|skills\|command\|survey\|equip\|handoff` 或含 `#!/usr/bin/env` 入口特征 |
     | `gate` | 门禁 / 验证 | `emerald` | 路径段含 `test\|tests\|spec\|verify\|gate\|audit\|check\|lint\|review\|govern\|preflight\|fixture\|bench\|guard\|policy` |
     | `external` | 外部 / 集成 | `rose` | 路径段含 `external\|adapter\|adapters\|client\|provider\|platform\|remote\|plugin\|webhook\|sdk\|cloud\|infra\|deploy\|ci\|.github` |
     | `core` | 核心库 | `slate` | 其余纯计算、公共库、类型定义、算法与未命中上述信号的通用模块（兜底） |

     - 输出 `roleLegend = [{ id, label, icon, palette, count }]` **严格过滤仅保留 `count >= 1` 的真实分类**；每节点仅存短键 `role`（零每节点重复 `roleLabel`/`roleIcon`/`rolePalette`）；SVG `<defs>` 仅按 `roleLegend` 中的活跃角色按需输出对应 `<symbol>`（M1 体积契约）。
   - **静态导入边方向归一与 `computeDiffOverlay` 兼容透传（M3）**：
     - 严格锁定方向归一：`static-analyzer.mjs:423` 输出 `{ from: importer, to: imported }`（`importer` 依赖 `imported`）；`buildFeatureDependencyEdges(features, analysis)` 聚合为模块级 `importerFeature dependsOn importedFeature`，在拓扑与反向 BFS 中映射为有向依赖传播边 `{ fromId: importedFeature, toId: importerFeature }`（与 `visual-layout.mjs:382` `{ fromId: dep, toId: feat }` 完全同向，绝不上下游反转）；
     - `visual-layout.mjs:210` `computeDiffOverlay(featureMap, diffOverlay = {}, { analysis = null } = {})` 向后兼容新增可选第 3 参数 `{ analysis }`；静态聚合边**仅用于**补齐缺失 `dependsOn` 时的反向 BFS `impacted` 推导与 Inspector 边 `callDetails[]`，**绝不污染**已有显式 `feature-map` 拓扑图的渲染边集合。
   - **证据驱动链路语义与 `> 18` 边提前短路退让（S4）**：
     - `EDGE_LABEL_DENSE_THRESHOLD = 18`（导出常量）；
     - `extractEdgeSemantics` 仅从真实证据（`flows[].steps` 动作、静态导入聚合明细、ERD/Lifecycle/Dataflow/Sequence 证据）提取 `<= 12` 字符短关系词与真实文件级 `callDetails[]`（最多 8 条，绝不编造）；
     - `placeEdgeLabels(edges, obstacles, { denseThreshold = EDGE_LABEL_DENSE_THRESHOLD })`：**在执行任何避障偏移搜索之前，若 `edges.length > denseThreshold` 立即短路返回 `{ edgeLabelsDeferred: true }`（跳过全部候选框与重叠计算）**，确保 500 节点 / 1000 边大仓下 `buildVisualModel + verifyMultiDiagramGeometry < 1000 ms`；稀疏图（`<= 18` 边）沿最长正交中段计算胶囊框并做最多 5 次避障偏移搜索，仍遮挡置 `labelDeferred: true`。

4. **目录树根名隔离、裁剪前移零绕过与按图分治双重几何门禁（M2）**：
   - **根名严格隔离 + Hero 标题解耦**：`visual-brief.mjs` 独立传递 `treeRepoName`（真实仓库目录名：`featureMap.repoName || featureMap.project || basename(effWork)`）与 `briefTitle`（`norm.title`）；`visual-render-panels.mjs:252` Hero `<h2>` 改读 `model.briefTitle || model.title`，而目录树根与导出文件名始终使用 `treeRepoName`，两者彻底解耦。
   - **裁剪前移零绕过**：将 `visual-render-svg.mjs:238-245` 的 `tree` 超 48 节点裁剪（及 `timeline` 超 24 事件裁剪）与 `treeRepoName` 根名归一化前移至 `buildVisualModel`（在 `verifyMultiDiagramGeometry` 之前完成）；`compactDiagramData` 仅做序列化字段压缩，严禁二次重排或覆写根节点 `t`！
   - **全 10 类图 CJK 双宽精准适配（`fitTextToBoxWidth` in `visual-router.mjs`）**：基于 `displayWidth`（CJK 双宽 = 2、ASCII = 1）按字号折算像素宽，留足左右内边距与徽章净空（`tree` 有 `fileCount > 1` 时扣除 `Math.max(28, String(fileCount).length * 7 + 16)`；`architecture` 扣除左侧图标 `22px` 与右侧 Brief 4 态胶囊 `64px`；`waterfall` 扣除左侧标签列宽 `node.labelW` 内边距）。
   - **按图分治的双重几何门禁（`visual-geometry-check.mjs`）**：
     - `GEOMETRY_VIOLATION_CODES.LABEL_OVERLAP_BOX = 'LABEL_OVERLAP_BOX'`：复用 X 轴扫描线二分索引校验所有常驻边胶囊（`edge.labelBox && !edge.labelDeferred && !diagramLayout.edgeLabelsDeferred`）与非容器节点零重叠；
     - `GEOMETRY_VIOLATION_CODES.TEXT_OVERFLOW_BOX = 'TEXT_OVERFLOW_BOX'`：按图类型选用真实文本容器宽——**`waterfall` 校验左侧 `node.labelW`（绝不拿最小 4px 的甘特条 `node.w` 误判）**、`tree` 扣右侧 `fileCount` 净空、`architecture` 扣左侧图标与右侧 4 态胶囊净空、其余 7 类图按各自 `node.w - padX` 校验 CJK 双宽估算像素不溢出，保证 0 溢出、0 压徽章、0 误报。

5. **Figma 级跨平台画布手势与 60fps `rAF` 阻尼相机（`kit/skills/lib/visual-render-client-camera.mjs` (new)，M4）**：
   - **替换而非叠加（守 90 KB 预算）**：完整替换 `visual-render-client.mjs` 原有离散 `wheel`、`camOf`/`setVb`/`fitCam`/`zoomBy`/`focusCam` 与画布平移逻辑，统一驱动全部 10 类画布。
   - **4 项确定性边界全部锁死**：
     1. **`e.deltaMode` 显式归一化**：`const dyPx = e.deltaMode === 1 ? e.deltaY * 18 : (e.deltaMode === 2 ? e.deltaY * (rc.height || 600) : e.deltaY)`（`dxPx` 同理），确保 Firefox/Windows 物理滚轮（`deltaMode === 1`, `±3` 行）与 macOS 像素流均缩放平滑自然；
     2. **SVG `preserveAspectRatio="xMidYMid meet"` 非等比 letterbox 精确逆投影**：`scale = Math.min(rc.width / curVb.w, rc.height / curVb.h)`，`offX = (rc.width - curVb.w * scale) / 2`，`offY = (rc.height - curVb.h * scale) / 2`，光标锚点 `svgX = curVb.x + (e.clientX - rc.left - offX) / scale`、`svgY = curVb.y + (e.clientY - rc.top - offY) / scale`，确保任意窗口宽高比下光标缩放锚点零漂移；
     3. **跨平台手势、`Space+拖拽` 与中键（`button === 1`）优先级与防粘连**：
        - `e.ctrlKey || e.metaKey`（Win/Mac 触控板双指捏合 & `Ctrl/Cmd+滚轮`）：光标锚点连续指数缩放 `factor = Math.exp(clamp(dyPx, -120, 120) * 0.0028)`（限幅 `12%..240%`）；
        - 非 `ctrl/meta` 滚轮：默认 `wheelMode = 'auto'`（`e.deltaX !== 0` 或 `e.deltaMode === 0 && (Math.abs(e.deltaY) < 48 || !Number.isInteger(e.deltaY) || recentTrackpad)` 触发双指平移，物理大步垂直滚轮触发连续指数缩放）；底栏支持一键切换「滚轮：自动 / 缩放 / 平移」；
        - `pointerdown` 中当 `e.button === 1`（中键）或 `spaceDown === true` 时，调用 `e.preventDefault()` 并**跳过节点拖拽直接平移画布**；canvas 态非输入焦点按 `Space` 调用 `e.preventDefault()` 置 `spaceDown = true`（仅 `Enter` 在 `.svg-node` 聚焦时激活选中，消除 `Space` 冲突），并在 `keyup` 与 `window.blur` 强制复位 `spaceDown = false` 与 `is-space-pan` 类；
     4. **`rAF` 抢占中断与收敛停帧阈值**：用户主动 `pointerdown` 平移/拖节点或触发 `wheel` 时立即取消正在进行的平滑聚焦/复位 `rAF` 动画并同步 `tgt = { ...cur }`；阻尼插值当 `Math.max(|dx|, |dy|, |dw|, |dh|) < 0.05`（或命中 `prefers-reduced-motion: reduce`）时直接对齐 `cur = { ...tgt }` 并停止 `rAF`（零无限空转帧）。

6. **双通道正交视觉、去文字墙蓝图硬约束守护与全 10 类图双向 Inspector（`visual-render*.mjs`，M1 + M5）**：
   - **双通道正交编码（浅/深色双主题、零未定义 CSS 变量、禁左侧 `>= 2px solid` 彩条）**：
     - 通道 1（常青与 Brief 通用）：所有 8 角色微底色/边框/图标色变量均在 `:root` 与 `:root[data-theme="dark"]` 显式定义（满足 `fixtures-visual-engine.mjs:153-164` 零未定义变量），节点卡片左上角 `<use href="#pf-ico-<icon>"/>`，左下角非空交互计数图例（点击隔离/复原，快捷键 `L`，窄屏折叠）；
     - 通道 2（仅 Brief `hasActiveDiff` 模式叠加，**绝不覆盖角色微底色**）：`context` 降至 ~45% 透明度；`added` 翡翠绿虚线外框 + `+ 新增` 胶囊；`modified` 琥珀橙 2px 高亮外框 + `~ 修改` 胶囊；`removed` 灰淡底色 + 玫红虚线框 + 删除线 + `- 移除` 胶囊；`impacted` 青色传播边框/高亮边 + `-> 波及` 胶囊；入库常青 `docs/architecture-map.html` 严守 `detectDirtyDiffOverlay` 0 脏态与 `fixtures-studio-ux.mjs:581` 零 Brief 私有类泄露。
   - **变更蓝图（Blueprint）去文字墙主次重构与既有 DOM/CSS 硬约束锁定**：
     - 严格保留 `fixtures-studio-ux.mjs:560-569` 垂直顺序（`pf-hero-strip` -> `pf-wave-panel` -> `pf-decision-panel` -> `pf-chain-panel` -> `pf-bp-workspace` -> `pf-criteria-sec`）、`:261/:548` 核心类名、`:124/:543` 零 `border-left >= 2px solid`、`:177-182` 底栏/Inspector 必填中文文案；
     - Hero 精炼聚焦（Hero `<h2>` 读 `model.briefTitle || model.title`、4 指标卡、主行动按钮），4 态切片卡片默认清爽摘要 + 渐进折叠长明细/3-dot hunk，验收清单带可视化完成进度条；
     - **整卡点击跳画布精确排除交互子元素**：监听 `.pf-slice[data-slice-id]` 点击时，若 `CL(ev.target, 'button, a, summary, details, input, [data-copy-path]')` 命中则不触发整卡跳转，仅点击卡片非交互区才平滑切入架构画布聚焦该节点并打开右侧 Inspector！
   - **全 10 类图节点/连线深度 Inspector、语义副标题与懒生成 `?` 帮助**：
     - 服务端 `renderArchitectureSvg` 与客户端 `bArch` 100% 同构，副标题优先展示语义职责，文件数/入出度放次级行或 Inspector 指标栅格；
     - 全部 10 类图任意节点或连线（悬停边/胶囊高亮起止节点，点击边展示 `callDetails[]` 调用明细）点击后，Inspector 呈现统一 6 段清晰层次并 100% 支持「蓝图 <-> 架构画布 <-> Inspector」双向平滑跳转与高亮回跳；
     - 顶栏 `?` 快捷键帮助按钮点击或按 `?` 键时由客户端按需懒生成 `#pf-help-dialog` DOM（零常驻 HTML 字节）。

### 数据与状态变更

- 仓外 sidecar（`<gitCommonDir>/project-forge-flow/briefs/<briefKey>.json`）保持 `BRIEF_SCHEMA_VERSION = 1` 向后兼容；`--remove-prototype` 删除暂存文件与数组元素并推进指纹。
- `docs/feature-map.json` 可选透传 `features[].role` 与 `domains[].role`（零破坏 v1/v2 兼容）。
- `pf-visual-data`（`schemaVersion: 3`）单源紧凑扩展：`treeRepoName`、`briefTitle`（仅 Brief）、`tree.roleLegend`（单源角色元数据表）、`tree.edgeLabelsDeferred`、`tree.nodes[].role`（仅短键，零每节点重复元数据）、`tree.edges[].label` / `labelBox` / `labelDeferred` / `callDetails`。

### 异常、回退与安全边界

- **非致命同步边界**：`syncVisualBrief` 在任何生命周期钩子中异常均捕获降级不中断主流程；`prDiff` 在非 Git 或无 merge-base 时静默回退 `null`。
- **路径穿越与 XSS 防护**：`removePrototypeAttachment` 强制用 `basename(stagedFile)` 并限定在 `prototypesDir` 内删除；所有角色名、边语义胶囊、调用明细与帮助文案均经 `escapeXml`/`escapeHtml` 转义；所有 HTML 经 `stripHomedirLeaks` 清除本机路径。
- **硬体积与性能门槛**：4 功能全 10 图 HTML 严守 `<= 90 KB`（`92,160 B`，当前基准 88,131 B，须通过单源 `roleLegend` + 按需 `<symbol>` + 懒生成 `?` 帮助 + 替换旧相机代码确保净增可控）；本仓 `docs/architecture-map.html` 严守 `<= 180 KB`（`184,320 B`）；500 节点 / 1000 边大仓下 `buildVisualModel + verifyMultiDiagramGeometry < 1000 ms`（通过 `edges.length > 18` 短路退让保障）。

### 实现顺序

1. **红灯夹具先行（Red）**：新增 `scripts/dev/fixtures-s3-visual.mjs` (new) 覆盖 `C1..C11` 正反双向断言（含纯 CLI/纯库/空仓角色反例与 500 节点 / 1000 边 `< 1000 ms` 压测），注册到 `scripts/dev/fixtures.mjs` 并确认按预期报红。
2. **语义内核、CJK 文本适配、裁剪前移与双重几何门禁（`C5`、`C7`、`C8`）**：新建 `kit/skills/lib/visual-semantics.mjs` (new)，升级 `visual-router.mjs`（`fitTextToBoxWidth`）、`visual-layout.mjs`（`computeDiffOverlay` 第 3 参数 `{ analysis }` 与方向归一、裁剪与根名归一前移）、`visual-layout-diagrams.mjs`、`visual-layout-charts.mjs` 与 `visual-geometry-check.mjs`（`LABEL_OVERLAP_BOX` + 按图分治 `TEXT_OVERFLOW_BOX`）。
3. **单源 Brief 同步与 4 类断裂点根治（`C1`、`C2`、`C3`、`C4`）**：升级 `visual-brief-store.mjs`、`visual-brief-doc-extract.mjs`、`visual-brief.mjs`，新建 `kit/skills/lib/visual-brief-sync.mjs` (new)，在 `flow-lifecycle-hooks.mjs` 封装 `runLifecycleVisualBriefHook` 接入全生命周期（保 `flow-lifecycle.mjs` 净增 `<= 6L`），同步接入 `doc-plan*`、`doc-plan-clarify.mjs`、`verify-tools-render.mjs` 并三处同步 `--remove-prototype`。
4. **Figma 阻尼相机替换、双通道按需渲染、去文字墙蓝图与全图双向 Inspector（`C5..C10`）**：新建 `kit/skills/lib/visual-render-client-camera.mjs` (new) 替换旧相机代码，升级 `visual-render-svg.mjs`、`visual-render.mjs`、`visual-render-panels.mjs`（Hero 读 `briefTitle`、整卡点击排除交互子元素）、`visual-render-assets.mjs`、`visual-render-client.mjs`、`visual-render-client-diagrams.mjs`，即刻验明 4 功能全 10 图 `<= 90 KB` 与本仓 `< 180 KB`。
5. **契约同步、故障注入与真实无头浏览器实证（`C4`、`C11`、`C12`）**：更新 `kit/skills/dev-plan/SKILL.md`、`kit/skills/dev-flow/SKILL.md`、跑 `scripts/equip.mjs .`、新增 `scripts/dev/injections-data-s3-visual.mjs` (new)（`I1131..I1140`）、同步 `docs/TDD.md`/`docs/feature-map.json`/`docs/architecture-map.html`/`README.md`/`README.en.md`，执行真实无头浏览器浅/深色 x 桌面/窄屏截图与手势/数值实测，跑通全套门禁与全部 54+10 条故障注入。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 新建 `visual-brief-sync.mjs` + `visual-semantics.mjs` + `visual-render-client-camera.mjs` 三单源内核（已选） | 生命周期同步/`[SHOW USER]`、通用语义/按需图标/反向 BFS 与替换式 Figma 阻尼相机分别内聚成 3 个单向模块，各入口 1–3 行调用 | 严格保持全仓 `.mjs <= 800` 行（`flow-lifecycle.mjs` 净增 `<= 6L`）、`SCC = 0` 与 90 KB / 180 KB HTML 体积预算 | 仅当未来拆分独立前端渲染子包时才重构目录结构 |
| 每节点重复写入完整角色元数据 + 全量输出 8 个 `<symbol>` + 常驻 `?` 帮助 HTML（否决） | 在每个节点 JSON 放 `roleLabel`/`roleIcon`/`rolePalette`，页面常驻 8 图标与帮助弹窗 DOM | 实测 `fixtures-visual-layout-v2.mjs:526` 4 功能全 10 图已达 88,131 B（仅剩 4,029 B 裕量），重复字段必然撞破 90 KB 红线；单源 `tree.roleLegend` + 按需 `<symbol>` + 懒生成帮助 DOM 可稳守预算 | 仅当全仓显式提高 HTML 体积预算门槛时才可放宽 |
| 用 CSS `transform: scale()` 实现画布缩放动画（否决） | 在外层 DOM 用 CSS `scale()` + `transition` 做缩放 | 放大后 SVG 文字光栅化模糊且触发既有注入 `I1021`；改用 `rAF` 驱动原生 SVG `viewBox` 阻尼插值 + letterbox 逆投影既 60fps 丝滑又全程矢量锐利 | 永不回退 CSS `scale()` |
| 直接修改 `doc-slice-graph.mjs` `sliceKeyOf` 去掉 `issue-N` 回退（否决） | 改 `sliceKeyOf` 优先返回文件名 slug | 既有切片 `depends_on: [issue-N]` 与夹具依赖 `sliceKeyOf` 语义；改在 `resolveSliceBriefKey` 映射可读简报文件既零破坏又根治 404 | 当全仓废弃 `issue-N` 依赖键格式时再收口 |
| 直接用 Brief 4 态强底色覆盖节点背景色（否决） | Brief 模式下将 4 态整卡底色替换为红/绿/橙色 | 会抹掉架构角色分层语义且深色下刺眼；采用「角色微底色 + 4 态边框/胶囊 + `context` 45% 降透明」正交双通道可同时传达两层信息 | 仅当单独新增黑白打印样式表时再提供单通道适配 |

## 四、改动清单与影响面

### 源码与文档文件清单（全量确保改后 `<= 800L`、`SCC = 0`、零违反 `arch-rules`）

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/visual-brief-sync.mjs` (new) | 新增 | 单源 `syncVisualBrief`、`formatShowUserNotice`、`emitShowUserNotice` | `doc-plan*`、`flow-*`、`verify-tools-render` |
| `kit/skills/lib/visual-semantics.mjs` (new) | 新增 | 两级角色分类、按需纯矢量 SVG symbol、方向归一静态边聚合 + 反向 BFS、证据边语义与 `> 18` 边短路退让 | `visual-layout`、`visual-render*`、`visual-brief` |
| `kit/skills/lib/visual-render-client-camera.mjs` (new) | 新增 | 替换旧相机代码的 Figma 跨平台手势与 60fps `rAF` 阻尼相机（`deltaMode` 归一、letterbox 逆投影、`Space`/中键抢占与停帧阈值） | 全部 10 类图交互画布 |
| `kit/skills/lib/visual-brief-store.mjs` | 修改 | `resolveBriefTargetKey`、`resolveEffectiveWorkRoot`、`resolveSliceBriefKey`、`removePrototypeAttachment` | `visual-brief`、`visual-brief-sync`、`doc-plan-brief` |
| `kit/skills/lib/visual-brief-doc-extract.mjs` | 修改 | 表头驱动任意列数变更表解析、自动补抽范围文件与 `prDiff.materialFiles` 融合 | `visual-brief` |
| `kit/skills/lib/visual-brief.mjs` | 修改 | `resolveBriefVerdictMeta`、`computeSliceWave`、分离 `treeRepoName` 与 `briefTitle`、透传 `prDiff`/BFS `impacted`、`removePrototypeIds`；原位保留 `resolveWalkthroughTarget`（`I1023`） | `doc-plan-brief`、`visual-brief-sync`、`flow-next` |
| `kit/skills/lib/visual-router.mjs`、`visual-layout.mjs`、`visual-layout-diagrams.mjs`、`visual-layout-charts.mjs` | 修改 | `fitTextToBoxWidth` CJK 双宽截断；`tree` 超 48 节点裁剪与 `treeRepoName` 归一前移至 `buildVisualModel`；`computeDiffOverlay` 可选 `{ analysis }` 参数；单源 `tree.roleLegend` 与节点短键 `role`；原位保留 `I964`/`I1011`/`I1012`/`I1013` | 全部 10 类图布局与体积 |
| `kit/skills/lib/visual-geometry-check.mjs` | 修改 | 新增 `LABEL_OVERLAP_BOX` 与按图分治的 `TEXT_OVERFLOW_BOX`（`waterfall` 校验左侧 `node.labelW`）；原位保留 `I1014`/`I1015` | `visual-layout`、视觉夹具 |
| `kit/skills/lib/visual-render-svg.mjs`、`visual-render.mjs`、`visual-render-panels.mjs`、`visual-render-assets.mjs`、`visual-render-client.mjs`、`visual-render-client-diagrams.mjs` | 修改 | 按活跃角色输出 `<symbol>`、`compactDiagramData` 零重排零覆写根名、Hero `<h2>` 读 `briefTitle`、左下角非空图例、双通道浅/深色 CSS（零未定义变量、零左侧 `>= 2px solid` 彩条）、去文字墙蓝图（严守既有垂直顺序/类名/文案、整卡点击排除交互子元素）、懒生成 `?` 帮助与全 10 类图双向 Inspector；原位保留 `I1021`/`I1022`/`I1024` | `docs/architecture-map.html`、仓外 Brief HTML |
| `kit/skills/dev-plan/scripts/doc-plan.mjs`、`doc-plan-ops.mjs`、`doc-plan-brief.mjs`、`kit/skills/lib/doc-plan-clarify.mjs` | 修改 | 统一调用 `syncVisualBrief` + `emitShowUserNotice`，三处同步 `--remove-prototype` 过 `cli-parity.mjs` | `dev-plan` 全子命令 |
| `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`flow-lifecycle-finalize.mjs`、`flow-lifecycle.mjs`、`flow-inspect.mjs`、`flow-merge.mjs` | 修改 | 在 `flow-lifecycle-hooks.mjs` 封装 `runLifecycleVisualBriefHook`（含 `[SHOW USER]` 与 JSON 输出），保 `flow-lifecycle.mjs` 净增 `<= 6L`；严守 `I986` 常青零脏态 | `dev-flow` 生命周期 |
| `kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs` | 修改 | 渲染 `docs/architecture-map.html` 后输出 `[SHOW USER]` 块与 JSON `showUserNotice` | `verify-tools render` |
| `kit/skills/dev-plan/SKILL.md`、`kit/skills/dev-flow/SKILL.md` | 修改 | 增补 `[SHOW USER]` 必呈递用户硬约定与 `--remove-prototype` 用法（同步 `equip.mjs .` 至 `.agents/skills/`） | 宿主技能指令与契约对拍 |
| `scripts/dev/fixtures-s3-visual.mjs` (new)、`scripts/dev/injections-data-s3-visual.mjs` (new)、`scripts/dev/fixtures.mjs`、`scripts/dev/injections-data.mjs` | 新增 / 修改 | Slice 3 正反双向夹具（含纯 CLI/纯库/空仓反例与 500 节点 `< 1000 ms` 压测）与 `I1131..I1140` 故障注入 | 自举测试与注入门禁 |
| `docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`、`README.md`、`README.en.md` | 修改 | 同步新模块边界、刷新功能地图与常青架构图、成对更新双语 README 与目录 | 维护者与新会话 |

### 既有 54 条受触及故障注入锚点与新增 10 条故障注入核对表（零遗漏、零弱化）

- **命中本切片 `scope_files` 的全部 54 条既有注入锚点（逐文件原位保留，100% 检出）**：
  - `kit/skills/lib/visual-*.mjs`（10 条）：`I964`（`visual-layout.mjs`）、`I1011`（`visual-layout-diagrams.mjs`）、`I1012`（`visual-layout-charts.mjs`）、`I1013`（`visual-router.mjs`）、`I1014`/`I1015`（`visual-geometry-check.mjs`）、`I1021`（`visual-render-assets.mjs`）、`I1022`（`visual-render-svg.mjs`）、`I1023`（`visual-brief.mjs`）、`I1024`（`visual-render-client.mjs`）；
  - `kit/skills/dev-plan/**` 与 `doc-plan-clarify.mjs`（15 条）：`I934`（`doc-plan-brief.mjs`）、`I376`/`I412`/`I424`（`doc-plan.mjs`）、`I26`/`I139`/`I170`/`I389`/`I452`/`I453`/`I633`/`I704`/`I922`（`doc-plan-ops.mjs`）、`I901`/`I924`（`doc-plan-clarify.mjs`）；
  - `kit/skills/dev-flow/**`（29 条）：`I986`（`flow-lifecycle-finalize.mjs` 常青零脏态保护）、`I63`/`I185`/`I213`/`I222`/`I283`/`I905`/`I962`/`I984`（`flow-lifecycle-hooks.mjs`）、`I115`/`I244`/`I414`/`I908`（`flow-lifecycle.mjs`）、`I240`/`I241`/`I242`/`I243`/`I811`（`flow-inspect.mjs`）、`I27`/`I135`/`I149`/`I316`/`I359`/`I604`/`I903`/`I911`（`flow-merge.mjs`）、`I20`/`I249`/`I631`（`kit/skills/dev-flow/SKILL.md`）。
- **既有视觉夹具硬约束锁定（不可破坏）**：`fixtures-visual-layout-v2.mjs:526`（4 功能全 10 图 `<= 90 KB`）、`fixtures-visual-engine.mjs:142,153-164`（15–90 KB 与零未定义 CSS 变量）、`fixtures-studio-ux.mjs:124,177-182,206,260-261,543,548,560-569,581`（`< 180 KB`、蓝图垂直顺序、核心类名、零左侧 `>= 2px solid` 彩条、底栏/Inspector 必填文案与常青零泄露）。
- **新增 Slice 3 专属故障注入（`scripts/dev/injections-data-s3-visual.mjs` (new)，`I1131..I1140`）**：
  - `I1131`：破坏 `visual-brief-store.mjs` `resolveBriefTargetKey` 去掉 `issueN-` slug 匹配，验证 `[S3Visual-C2]` 立即变红；
  - `I1132`：退化 `visual-brief.mjs` `resolveBriefVerdictMeta` 将已批准 SPEC 错标「草稿」，验证 `[S3Visual-C2]` 立即变红；
  - `I1133`：退化 `visual-brief-store.mjs` `resolveSliceBriefKey` 回到裸 `issue-N.html` 链接，验证 `[S3Visual-C3]` 立即变红；
  - `I1134`：退化 `visual-brief-doc-extract.mjs` 变更表解析回退硬编码 3 列，验证 `[S3Visual-C3]` 4 列表抽取立即变红；
  - `I1135`：关闭 `visual-brief-sync.mjs` `[SHOW USER]` 里程碑输出或跳过 `verify`/`submit` 3-dot `prDiff` 注入，验证 `[S3Visual-C1]`/`[S3Visual-C4]` 变红；
  - `I1136`：破坏 `visual-semantics.mjs` 角色图例空分类过滤（放出 `count === 0` 分类），验证 `[S3Visual-C5]` 立即变红；
  - `I1137`：放宽 `visual-semantics.mjs` `EDGE_LABEL_DENSE_THRESHOLD` 导致高密度图关闭短路退让，验证 `[S3Visual-C7]` 立即变红；
  - `I1138`：关闭 `visual-geometry-check.mjs` `LABEL_OVERLAP_BOX` 违例检出，验证 `[S3Visual-C7]` 立即变红；
  - `I1139`：关闭 `visual-geometry-check.mjs` `TEXT_OVERFLOW_BOX` 检出或回流 `visual-render-svg.mjs` 覆写目录树根名，验证 `[S3Visual-C8]` 立即变红；
  - `I1140`：退化 `visual-render-client-camera.mjs` 滚轮连续指数缩放回退离散固定步长 `0.88 / 1.14` 或删去 `deltaMode` 归一，验证 `[S3Visual-C9]` 立即变红。

- **对外可见的变化**：新增 CLI 选项 `doc-plan brief --remove-prototype <id>`；5 个里程碑命令新增 `[SHOW USER]` 块与 JSON `showUserNotice`；常青与 Brief HTML 全面升级双通道视觉、目录树防溢出、Figma 级跨平台画布手势与 `rAF` 阻尼相机、清爽分层蓝图与全 10 类图双向 Inspector。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；同步 `docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`、`README.md`、`README.en.md` 并跑 `node scripts/sync-toc.mjs README.md README.en.md --check`。

## 五、冻结的验收标准

- [x] C1: 新建 `kit/skills/lib/visual-brief-sync.mjs` (new) 收口单一 `syncVisualBrief` 与 `formatShowUserNotice`/`emitShowUserNotice`，在 `kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs` 封装 `runLifecycleVisualBriefHook` 统一输出 `[SHOW USER]` 与 JSON `showUserNotice`，接入 `doc-plan`（`triage`/`note`/`init`/`slice`/`clarify`/`audit`/`critique-pass`/`critique-reject`/`critique-continue`/`critique-override`/`approve`）与 `dev-flow`（`start`/`verify`/`submit`/`finalize`/`merge`，`verify`/`submit` 自动注入真实 3-dot `prDiff`），删除分散手抄逻辑；`flow-lifecycle.mjs` 净增 `<= 6L`，全仓 `SCC = 0` 且所有触及 `.mjs` 文件均 `<= 800` 行。
- [x] C2: `kit/skills/lib/visual-brief-store.mjs` 实现 5 级 `resolveBriefTargetKey`（显式/账本 `briefKey` -> `taskId`/`fm.task_id` -> 去 `issueN-` 可读 slug -> `masterPrdRel` -> sidecar 反查）与 `resolveEffectiveWorkRoot`（worktree 优先穿透 `mainRoot`）；`visual-brief.mjs` `resolveBriefVerdictMeta` 正确结合文档生命周期（`approved`/`implementing`/`in_review`/`implemented`）与 `confirmedState`（`stale` 优先保留「待重审」，已批准/实施中/审查中/已完成不再错标「草稿」），并联动刷新父 `master-prd` Brief。
- [x] C3: `resolveSliceBriefKey` 优先解析与实际简报文件一致的可读 key（消除裸 `issue-248.html` 404 且不破坏 `doc-slice-graph.mjs` `sliceKeyOf` 依赖语义）；`computeSliceWave` 优先 `depends_on` 拓扑深度并兼容读取切片/父 PRD 显式波次声明；`visual-brief-doc-extract.mjs` 升级表头驱动任意列数变更表解析（兼容 3 列与 4+ 列表）并在缺失 frontmatter `scope_files` 时自动抽路径且与 `prDiff.materialFiles` 融合；`visual-semantics.mjs` (new) 按严格方向归一（`importerFeature dependsOn importedFeature` -> 传播边 `{ fromId: importedFeature, toId: importerFeature }`）聚合缺失 `dependsOn` 静态边并由 `computeDiffOverlay(featureMap, diffOverlay, { analysis })` 反向 BFS 自动推导 `impacted` 与多跳 `impactReasons`（绝不污染已有显式 `feature-map` 拓扑边）。
- [x] C4: 5 个关键里程碑（`doc-plan triage/init/slice`、`clarify/critique-*`、`approve`、`flow verify/submit`、`verify-tools render`）确定性输出统一 `[SHOW USER]` 提醒块（含可点击 `file://` URI、状态与变更/图表计数）及 JSON `showUserNotice`；`kit/skills/dev-plan/SKILL.md` 与 `kit/skills/dev-flow/SKILL.md` 固化呈递用户硬约定并严守 `<= 14,336 B` 预警线；`doc-plan brief --remove-prototype <id>` 完成三处同步（`doc-plan.mjs` `multiFlags` + `printHelp`、`doc-plan-brief.mjs`、`kit/skills/dev-plan/SKILL.md`）通过 `cli-parity.mjs`，完整闭环暂存文件删除、sidecar 移除、指纹推进（`confirmed -> stale`）、HTML 重绘与非法 ID 拦截（`PROTOTYPE_ID_NOT_FOUND`）。
- [x] C5: 新建 `kit/skills/lib/visual-semantics.mjs` (new) 实现两级数据驱动角色/分层分类（优先 `feature-map.json` 显式 `domains[]`/`features[].role`，缺失时按 8 类通用跨语言结构信号表自动归纳，零 Web/业务框架硬编码）；角色元数据单源存放在 `tree.roleLegend`（仅保留 `count >= 1` 真实分类），节点仅存短键 `role`；SVG defs 仅按本图活跃角色按需输出对应纯矢量 symbol 微图标并渲染于每张节点卡片左上角与画布左下角交互式计数图例（点击隔离/高亮该层，再点复原，移动端折叠不遮挡画布；纯 CLI / 纯库 / 空仓反例零空分类）。
- [x] C6: 实现角色色（通道 1）vs Brief 4 态（通道 2）正交双通道且适配浅/深色主题（零未定义 CSS 变量、零左侧 `>= 2px solid` 彩条）：未改动 `context` 降至 ~45% 透明度，`added` 保留角色底色 + 翡翠绿虚线框 + `+ 新增` 胶囊，`modified` 保留角色底色 + 琥珀橙 2px 高亮外框 + `~ 修改` 胶囊，`removed` 灰淡角色底色 + 玫红虚线框 + 标题删除线 + `- 移除` 胶囊，`impacted` 保留角色底色 + 青色传播边框与高亮边 + `-> 波及` 胶囊（绝不覆盖角色底色）；入库常青 `docs/architecture-map.html` 严守 `detectDirtyDiffOverlay(html).dirty === false`、`I986` 与 `fixtures-studio-ux.mjs:581` 零脏态零泄露。
- [x] C7: `visual-semantics.mjs` 仅从真实静态证据提取简短关系词与真实文件级 `callDetails[]`（零编造），沿正交圆角折线中段放置圆角边框胶囊并避障定位；`placeEdgeLabels` 在避障搜索前以 `edges.length > EDGE_LABEL_DENSE_THRESHOLD`（18）提前短路退让为悬停/选中路径展开；`visual-geometry-check.mjs` 新增 `LABEL_OVERLAP_BOX` 校验常驻胶囊与节点卡片零遮挡，且 500 节点 / 1000 边大仓下 `buildVisualModel + verifyMultiDiagramGeometry < 1000 ms`。
- [x] C8: 彻底解耦目录树真实仓库目录名 `treeRepoName` 与蓝图长标题 `briefTitle`（`visual-render-panels.mjs:252` Hero `<h2>` 改读 `model.briefTitle || model.title`，严禁拿简报长标题覆盖目录树根节点）；将 `tree` 超 48 节点裁剪与根名归一前移至 `buildVisualModel`（在 `verifyMultiDiagramGeometry` 之前完成，`compactDiagramData` 零重排零覆写）；`visual-router.mjs` 提供单源 `fitTextToBoxWidth` 按 CJK 双宽 `displayWidth` 与右侧徽章净空截断全 10 类图节点标签；`visual-geometry-check.mjs` 新增按图分治的 `TEXT_OVERFLOW_BOX`（`waterfall` 校验左侧 `node.labelW` 而非甘特条 `node.w`），确保全部 10 类图 0 文本溢出、0 压徽章、0 误报。
- [x] C9: 新建 `kit/skills/lib/visual-render-client-camera.mjs` (new) 替换旧相机与滚轮代码，落地 Figma 级跨平台画布手势与 60fps `rAF` 阻尼相机并统一驱动全部 10 类画布：显式归一化 `e.deltaMode`（行/页/像素）、精确计算 SVG `xMidYMid meet` 非等比容器 letterbox 逆投影锚点、`Ctrl/Cmd+Wheel` 与双指捏合光标锚点连续指数平滑缩放（清除 `0.88 / 1.14` 离散跳格）、触控板双指丝滑平移、鼠标滚轮自动/缩放/平移切换、`Space+拖拽` 与中键（`button === 1`）平移优先跳过节点拖拽并在 `keyup`/`window.blur` 强制复位、用户拖拽/滚轮抢占中断 `rAF` 动画同步 `tgt = cur`、收敛停帧阈值与 `prefers-reduced-motion` 适配。
- [x] C10: 在严守 `fixtures-studio-ux.mjs` 垂直顺序（`:560-569`）、核心类名（`:261/:548`）与底栏/Inspector 必填文案（`:177-182`）前提下，重整变更蓝图（Blueprint）排版去文字墙（精炼 Hero、4 态分层摘要卡片、渐进折叠长明细与带进度条验收清单，零信息丢失）；蓝图整卡点击跳画布严格排除内部交互子元素（`button, a, summary, details, input, [data-copy-path]`）；服务端 `visual-render-svg.mjs` 与客户端 `visual-render-client-diagrams.mjs` 100% 同构且节点副标题优先展示语义职责；全 10 类图任意节点/连线点击后右侧 Inspector 展示统一 6 段清晰层次（含边调用明细与一键复制/上下游平滑跳转），实现「蓝图 <-> 架构画布 <-> Inspector」100% 双向同步与高亮回跳，并补齐 HUD（`路径`、`透镜`、`图例筛选`、`搜索 ⌘K`、`滚轮模式`、客户端懒生成 `?` 快捷键帮助弹层与 `缩放复位 0`）。
- [x] C11: 新增 `scripts/dev/fixtures-s3-visual.mjs` (new) 与 `scripts/dev/injections-data-s3-visual.mjs` (new)（`I1131..I1140`）并接入 `fixtures.mjs` 与 `injections-data.mjs`，覆盖纯 CLI/纯库/空仓角色反例、微仓（~5 文件）/中仓（本仓）/大仓（500 节点 / 1000 边 `< 1000 ms`）多尺度零几何违例、硬体积红线（4 功能全 10 图 `<= 90 KB = 92,160 B`、本仓 `docs/architecture-map.html <= 180 KB` 与多图 Brief `< 180 KB`），以及全部 54 条受触及既有注入锚点与 10 条新注入点 100% 检出。
- [x] C12: 在本地无头浏览器实测常青 `docs/architecture-map.html` 与 Slice 3 `visual-brief.html` 的浅/深色 x 桌面（`1440x900`）/窄屏（`390x844`）真实渲染截图与交互（核验 0 控制台报错、目录树中英文根标题 0 溢出 0 压计数、触控板双指平移与 `Ctrl+Wheel` 连续指数缩放 `viewBox` 数值平滑变化与锚点零漂移、图例筛选、边悬停明细、`?` 懒生成帮助、蓝图 <-> 画布双向联动，经 `flow verify --artifact` 落盘实证）；同步 `scripts/equip.mjs .`、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`、`README.md`、`README.en.md`、`sync-toc --check`，且 `preflight`、`gap-coverage`、`fixtures`、`bench`、`e2e-zip-harness`、`verify-injections --jobs 4`、`review .`、`govern-audit audit .` 与 `merge-gate.mjs` 全部退出码 `0`。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；所有改动均在隔离分支 `feat/visual-brief-sync-and-diagram-craft` 上交付且仓外 sidecar 保持 `BRIEF_SCHEMA_VERSION = 1` 兼容，合入后若发现回归，对合并提交执行 `git revert -m 1 <mergeCommitSha>` 并重跑 `node scripts/equip.mjs .` 与 `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs render` 即可无损回滚。
- **高风险路径**：触碰 `kit/`（`kit/skills/lib/visual-*.mjs`、`kit/skills/dev-plan/`、`kit/skills/dev-flow/`、`kit/skills/dev-verify-tools/`），属 `AGENTS.md` 高风险路径，实施完成后须独立审查 + 故障注入复验并重跑 `node scripts/equip.mjs .`。
- **故障注入预演**：除核对命中 `scope_files` 的全部 54 条既有注入锚点（含 `I986`、`I934`、`I962`、`I964`、`I1011..I1015`、`I1021..I1024`）100% 检出外，新增 `scripts/dev/injections-data-s3-visual.mjs` (new) `I1131..I1140` 覆盖 5 级 key 解析、生命周期状态、可读兄弟链接、任意列变更表、`[SHOW USER]`/3-dot diff 注入、非空图例、高密度边标签短路退让、`LABEL_OVERLAP_BOX`、`TEXT_OVERFLOW_BOX`/目录树根名隔离与连续指数缩放/`deltaMode` 归一，通过 `node scripts/dev/verify-injections.mjs --jobs 4` 逐条证伪。

## 七、上线与兼容策略

- **灰度与开关**：所有新能力默认开启且零破坏既有调用；`docs/architecture-map.html` 继续尊重 `AGENTS.md` 「取舍」中的 `no-architecture-html` 豁免；画布滚轮模式默认 `auto`（智能区分触控板平移与鼠标滚轮缩放）并支持一键手动切换。
- **数据迁移**：仓外 Brief sidecar 保持 `BRIEF_SCHEMA_VERSION = 1`，旧 sidecar 由 `normalizeSidecar` 自动平滑读取，无需手工迁移。
- **向后兼容**：保留 `visual-brief.mjs` 既有导出（含 `refreshVisualBriefForDoc`、`resolveWalkthroughTarget`）与 `visual-layout.mjs` 既有 `buildVisualModel`/`computeDiffOverlay` 签名（新增第 3 可选对象参数 `{ analysis }`），增量字段均为可选。

## 澄清与补充记录

- 已确认（2026-11-28 · planner-s3-visual）：已全量勘察 `main @ 81238c3` 真实源码行数、导出、体积预算与全部 54 条受触及既有故障注入锚点，确立 `visual-brief-sync.mjs` (new)、`visual-semantics.mjs` (new) 与 `visual-render-client-camera.mjs` (new) 三单源拆分边界以保障全文件 `<= 800L` 与 `SCC = 0`。
- 已确认（2026-11-28 · planner-s3-visual）：已完整吸收用户补充的 5 项强约束与 Round 1 Plan Critique（`critic-s3-r1`）全部 5 项 Major（M1 90KB/180KB 体积去重与按需 `<symbol>`/懒生成帮助、M2 `waterfall` `labelW` 分治/`tree` 裁剪前移零绕过/Hero `briefTitle` 解耦、M3 静态导入边方向归一与 `computeDiffOverlay` `{ analysis }` 兼容透传、M4 相机 `deltaMode`/letterbox 逆投影/`Space` 中键复位/`rAF` 抢占与停帧阈值、M5 54 条既有注入完整对齐/蓝图既有 DOM&CSS 硬约束锁定/整卡点击排除交互子元素）与 4 项 Should-Fix（S1 8 类角色信号表与 CLI/库/空仓反例、S2 `flow-lifecycle-hooks.mjs` 单源封装保 `flow-lifecycle.mjs` 净增 `<= 6L`、S3 `--remove-prototype` 三处同步过 `cli-parity.mjs`、S4 `edges.length > 18` 短路退让与 500 节点 `< 1000 ms` 性能门槛）。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：按 `C1..C12` 完整落地 `kit/skills/lib/visual-brief-sync.mjs`、`kit/skills/lib/visual-semantics.mjs`、`kit/skills/lib/visual-render-client-camera.mjs` 三个单源内核模块（严格 `SCC = 0`、全仓 `.mjs <= 800L`、`node:*` 零第三方依赖），收口 `doc-plan`/`dev-flow`/`verify-tools` 全生命周期 Brief 同步与 5 里程碑 `[SHOW USER]` 提醒（`flow-lifecycle.mjs` 净增 `+2L` 维持 784L），落地 `--remove-prototype` 三处同步与 4 类投影断裂点根治；在 10 类图视觉内核实现两级角色分类、按活跃角色按需输出 `<symbol>`、非空交互图例（移动端默认折叠不遮挡底栏）、正交 4 态双通道、证据边胶囊与 `> 18` 边提前短路退让、超大拓扑（`> 100` 节点）无穿盒包络逃逸路由、目录树 `treeRepoName` 隔离与裁剪前移、按图分治 `TEXT_OVERFLOW_BOX`/`LABEL_OVERLAP_BOX` 门禁、Figma 级跨平台 `rAF` 阻尼相机及全 10 类图双向 Inspector。
- **与草案的差异**：① `scripts/dev/fixtures-s3-visual.mjs` 与 `scripts/dev/injections-data-s3-visual.mjs` 由仓库已有动态发现机制自动注册，未修改 `fixtures.mjs` 与 `injections-data.mjs`；② 为满足 500 节点 / 1000 边超大规模压测严格 0 穿盒（`geometryOk=true`, `353 ms`），在 `visual-router.mjs` 为 `> 100` 节点包络路由补强了 1/2 段安全逃逸至外围通道；③ 在移动端（`<= 768px`）默认折叠左下角 `.pf-role-legend` 并在 `<= 520px` 上移至 `bottom: 86px`，消除窄屏图例与两行底栏重叠；④ 4 功能全 10 图 HTML 实测严守 `<= 90 KB`，本仓 `docs/architecture-map.html` 实测 `177,027 B`（`<= 180 KB`）且 `detectDirtyDiffOverlay` 0 脏态。
- **关联同步文件**：`scripts/equip.mjs .` 同步全部 `.agents/skills/`（184 脚本 + 8 Skill 字节一致）；已同步更新 `docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`、`README.md`、`README.en.md` 并通过 `sync-toc.mjs --check` 与 `compose-agents.mjs . --check`。
