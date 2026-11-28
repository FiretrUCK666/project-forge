---
kind: todo
title: Living Visual Brief 单源全链路同步与多尺度 10 类图双通道视觉体系
status: done
created: 2026-11-28
updated: 2026-11-29
issue: 254
pr: null
branch: feat/visual-brief-sync-and-diagram-craft
owner: planner-s3-visual
plan_mode: interactive
approved: false
done_at: 2026-11-29
task_id: visual-brief-sync-and-diagram-craft
planned_at: 81238c3046519043aac7d808a5240c937dd172fe
related_prd: null
related_spec: ../specs/261128-issue254-visual-brief-sync-and-diagram-craft-spec.md
---

# Living Visual Brief 单源全链路同步与多尺度 10 类图双通道视觉体系

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-28` / `2026-11-29` |
| 分支 / 基线 | `feat/visual-brief-sync-and-diagram-craft` @ `81238c3` |
| 任务编号 | `visual-brief-sync-and-diagram-craft` |
| 负责人 / 审批 | planner-s3-visual / `false` |
| 规划态 | `interactive`（本切片已完成 Round 1 Critique 全部 M1–M5 与 S1–S4 闭环修订，待 Round 2 新独立复核与 `approve` 后移交独立实施代理） |
| 关联 Issue / PR / SPEC | #254 / 未关联 / `docs/archive/specs/261128-issue254-visual-brief-sync-and-diagram-craft-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与 `feat/visual-brief-sync-and-diagram-craft` 最新提交，并通读关联 SPEC 第二、四、六节（三单源拆分边界、90 KB / 180 KB 体积契约、`flow-lifecycle.mjs` 净增 `<= 6L` 约束、全部 54 条既有注入锚点与 `fixtures-studio-ux.mjs` 硬约束锁定）。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/visual-brief-sync.mjs` (new)、`kit/skills/lib/visual-semantics.mjs` (new)、`kit/skills/lib/visual-render-client-camera.mjs` (new)、`kit/skills/lib/visual-brief-store.mjs`、`kit/skills/lib/visual-brief-doc-extract.mjs`、`kit/skills/lib/visual-brief.mjs`、`kit/skills/lib/visual-router.mjs`、`kit/skills/lib/visual-layout.mjs`、`kit/skills/lib/visual-layout-diagrams.mjs`、`kit/skills/lib/visual-layout-charts.mjs`、`kit/skills/lib/visual-geometry-check.mjs`、`kit/skills/lib/visual-render-svg.mjs`、`kit/skills/lib/visual-render.mjs`、`kit/skills/lib/visual-render-panels.mjs`、`kit/skills/lib/visual-render-assets.mjs`、`kit/skills/lib/visual-render-client.mjs`、`kit/skills/lib/visual-render-client-diagrams.mjs`、`kit/skills/lib/doc-plan-clarify.mjs`、`kit/skills/dev-plan/scripts/doc-plan.mjs`、`kit/skills/dev-plan/scripts/doc-plan-ops.mjs`、`kit/skills/dev-plan/scripts/doc-plan-brief.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle.mjs`、`kit/skills/dev-flow/scripts/flow-inspect.mjs`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs`、`kit/skills/dev-plan/SKILL.md`、`kit/skills/dev-flow/SKILL.md`、`scripts/dev/fixtures-s3-visual.mjs` (new)、`scripts/dev/injections-data-s3-visual.mjs` (new)、`scripts/dev/fixtures.mjs`、`scripts/dev/injections-data.mjs`、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`、`README.md`、`README.en.md`。
- **复用既有模块**：`kit/skills/lib/diff-materiality.mjs`（`computePrDiffContext`）、`kit/skills/lib/visual-brief-store.mjs`（`resolveBriefPaths`、`listBriefSidecars`、`computeBriefFingerprint`、`resolveConfirmedState`、`formatClickableFileUri`、`stripHomedirLeaks`）、`kit/skills/lib/visual-layout.mjs`（`DOMAIN_PALETTES`、`clipAtSemanticBoundary`、`escapeHtml`、`escapeXml`、`sanitizeSafeHref`）、`kit/skills/lib/visual-router.mjs`（`displayWidth`、`truncateLabel`、`routeEdgesOrthogonal`）、`kit/skills/lib/visual-geometry-check.mjs`（`verifyDiagramGeometry` 扫描线索引）、`kit/skills/lib/architecture-map.mjs`（`collectRepoVisualEvidenceSync`、`detectDirtyDiffOverlay`、`verifyArchitectureMapSync`）、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/lib/plan-index.mjs`、`kit/skills/lib/ledger.mjs`。
- **本期不做**：不修改 `doc-slice-graph.mjs` `sliceKeyOf` 依赖图键语义；不引入第三方运行时依赖；不做特定 Web/业务框架名称硬编码分类；不在每节点 JSON 重复写入角色元数据；不触碰历史 `docs/archive/` 与 `docs/release-notes/`；不向 782L `flow-lifecycle.mjs` 堆砌同步逻辑（净增 `<= 6L`）；不使用 CSS `scale()` 造成文字模糊；不执行发版或打标签。
- **门型与回滚路径**：`two-way`；若合入后发现回归，执行 `git revert -m 1 <mergeCommitSha>` 并重跑 `node scripts/equip.mjs .` 与 `verify-tools.mjs render` 即可无损恢复，仓外 sidecar 保持 `BRIEF_SCHEMA_VERSION = 1` 兼容。
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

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

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 编写 Red 失败回归夹具 `scripts/dev/fixtures-s3-visual.mjs` (new) 并注册到 `scripts/dev/fixtures.mjs`，覆盖 `C1..C11` 正反双向用例（含纯 CLI/纯库/空仓角色反例与 500 节点 `< 1000 ms` 压测） | 运行 `node scripts/dev/fixtures.mjs --only S3Visual` 确认按预期报红（Red） | SPEC 经独立 Critique 并 `approve` |
| 2 | 新建 `kit/skills/lib/visual-semantics.mjs` (new)，升级 `visual-router.mjs`（`fitTextToBoxWidth`）、`visual-layout.mjs`（`computeDiffOverlay` `{ analysis }` 方向归一、`tree` 裁剪与 `treeRepoName` 归一前移）、`visual-layout-diagrams.mjs`、`visual-layout-charts.mjs` 与 `visual-geometry-check.mjs`（`LABEL_OVERLAP_BOX` + 按图分治 `TEXT_OVERFLOW_BOX`） | `node scripts/dev/preflight.mjs` 与 `[S3Visual-C5]/[S3Visual-C7]/[S3Visual-C8]` 通过，全文件 `<= 800L`、`SCC = 0` 且 500 节点 `< 1000 ms` | 步骤 1 |
| 3 | 升级 `visual-brief-store.mjs`、`visual-brief-doc-extract.mjs`、`visual-brief.mjs`，新建 `kit/skills/lib/visual-brief-sync.mjs` (new)，在 `flow-lifecycle-hooks.mjs` 封装 `runLifecycleVisualBriefHook` 接入 `dev-flow`（保 `flow-lifecycle.mjs` 净增 `<= 6L`），接入 `doc-plan*`/`doc-plan-clarify.mjs`/`verify-tools-render.mjs` 并三处同步 `--remove-prototype` | `[S3Visual-C1..C4]` 与既有 `fixtures-visual-engine`/`fixtures-studio-ux` 通过，`cli-parity.mjs` 全绿 | 步骤 2 |
| 4 | 新建 `kit/skills/lib/visual-render-client-camera.mjs` (new) 替换旧相机代码，升级 `visual-render-svg.mjs`（按需 `<symbol>`、`compactDiagramData` 零重排零覆写）、`visual-render.mjs`、`visual-render-panels.mjs`（Hero 读 `briefTitle`、去文字墙且严守既有顺序/类名、整卡点击排除交互子元素）、`visual-render-assets.mjs`（零未定义变量、零左侧彩条）、`visual-render-client.mjs`（懒生成 `?` 帮助）、`visual-render-client-diagrams.mjs` | `[S3Visual-C5..C10]` 全绿，4 功能全 10 图 `<= 90 KB`，本仓 `docs/architecture-map.html <= 180 KB`，常青 `detectDirtyDiffOverlay` 0 脏态 | 步骤 3 |
| 5 | 更新 `kit/skills/dev-plan/SKILL.md`、`kit/skills/dev-flow/SKILL.md` 并运行 `node scripts/equip.mjs .`；新增 `scripts/dev/injections-data-s3-visual.mjs` (new)（`I1131..I1140`）并注册到 `injections-data.mjs`；同步 `docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`、`README.md`、`README.en.md` | `node scripts/dev/verify-injections.mjs --jobs 4` 全部 54+10 条 100% 检出，`equip.mjs . --check` 与 `sync-toc.mjs --check` 通过 | 步骤 4 |
| 6 | 在本地无头浏览器执行常青 `docs/architecture-map.html` 与 Slice 3 `visual-brief.html` 的浅/深色 x 桌面/窄屏真实截图与交互验真（含目录树 0 溢出、触控板双指平移与 `Ctrl+Wheel` 连续缩放 `viewBox` 数值与锚点零漂移、蓝图 <-> 画布双向联动），经 `flow verify --artifact` 落盘并跑通全套合入门禁 | `node scripts/dev/merge-gate.mjs` 全绿，真实截图与数值断言全部达标 | 步骤 5 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 4 功能全 10 图 HTML 体积突破 90 KB（`92,160 B`）或本仓突破 180 KB | 现行 4 功能全 10 图已达 88,131 B（仅剩 4,029 B 裕量） | 角色元数据单源存 `tree.roleLegend`（节点仅存短键 `role`）、SVG `<defs>` 按本图活跃角色按需输出 `<symbol>`、`?` 帮助弹层客户端懒生成 DOM、`visual-render-client-camera.mjs` 替换旧相机代码而非叠加，每步实测 `fixtures-visual-layout-v2.mjs:526` |
| 贴线脚本冲破 800 行红线或产生循环依赖 | 修改 `flow-lifecycle.mjs`（782L）、`flow-inspect.mjs`（772L）、`doc-plan.mjs`（752L）、`flow-merge.mjs`（731L）、`visual-brief.mjs`（662L）、`visual-layout.mjs`（608L） | 新增同步、语义与相机逻辑分别归入 3 个单向新模块，`[SHOW USER]` 与 JSON 封装进 `flow-lifecycle-hooks.mjs` 的 `runLifecycleVisualBriefHook`，保 `flow-lifecycle.mjs` 净增 `<= 6L`；每步跑 `preflight.mjs` 严检行数与 `SCC=0` |
| 跨平台手势在 Firefox/Win/Mac 间异常或 `rAF` 空转 | `deltaMode=1` 行滚轮、非等比 letterbox 容器、`Space` 粘连或与节点拖拽冲突 | 显式归一化 `deltaMode`（18px 行/视口页）、按 `xMidYMid meet` 逆投影光标、`Space`/中键跳过节点拖拽并在 `keyup`/`blur` 强制复位、用户手势立即抢占中断 `rAF` 且 `< 0.05` 停帧 |
| 意外破坏 54 条既有注入锚点或 `fixtures-studio-ux.mjs` 硬约束 | 编辑 `kit/skills/lib/visual-*.mjs`、`doc-plan*`、`flow-*` 或 `SKILL.md` | 逐条按 SPEC「改动清单与影响面」54 条既有注入清单与蓝图 DOM/CSS 硬约束表核对，合前全跑 `verify-injections.mjs --jobs 4` 与全量 `fixtures.mjs` |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（`C1..C12` 全部实施并通过全量门禁、542 条故障注入、无头浏览器浅/深色 x 桌面/窄屏实测与多尺度 OSS 只读抽检，进入提审）
- **待拍板事项**：无
- **下一步第一件事**：完成 `flow.mjs finalize` 成对归档、绑定 `flow.mjs verify`（含实测截图证据）并通过 `flow.mjs submit` 提交 PR 移交独立审查。

## 澄清与补充记录

- 已确认（2026-11-28 · planner-s3-visual）：已核实 `main @ 81238c3` 全部目标文件真实行数、导出、90 KB/180 KB HTML 体积预算与全部 54 条受触及既有故障注入锚点，锁定三单源模块拆分方案。
- 已确认（2026-11-28 · planner-s3-visual）：已完整闭环 Round 1 Critique（`critic-s3-r1`）全部 5 项 Major（M1–M5）与 4 项 Should-Fix（S1–S4），冻结验收标准 `C1..C12`。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：
  - `node scripts/dev/preflight.mjs`：42/42 通过（0 失败；224 产品脚本 `SCC=0`、`<=800L`、`node:*` 零第三方依赖、0 emoji、`cli-parity` 305 条命令 0 漂移）
  - `node scripts/dev/gap-coverage.mjs`：22/22 通过；`node scripts/dev/fixtures.mjs`：全量 677/677 通过（含 `S3Visual` 8/8、`VisualLayoutV2` 4/4、`VisualEngine` 6/6、`StudioUX` 5/5、`DocGraph` 5/5）；`node scripts/dev/bench.mjs`、`node scripts/dev/e2e-zip-harness.mjs`、`node scripts/review.mjs .`（0 缺）、`govern-audit audit .`（0 critical / 0 high）全部通过
  - `node scripts/dev/verify-injections.mjs --jobs 4`：542/542 条故障注入 100% 检出（含全部 54 条受触及既有锚点与 10 条新增 `I1131..I1140`）
  - 体积与多尺度性能：本仓 `docs/architecture-map.html` 实测 `177,027 B`（`<= 180 KB`）且 `detectDirtyDiffOverlay` 0 脏态；4 功能全 10 图 HTML 严守 `<= 90 KB`；真实多尺度只读抽检 `frontend-app`（3 ms / 0 违例）、`outline`（305 ms / 0 违例）、`dify`（205 ms / 0 违例）；500 节点 / 997 边压测 `353 ms`（`< 1000 ms`）且 `geometryOk=true`（0 穿盒、0 重叠、0 溢出）
  - 无头 Chrome UI/UX 实测（浅/深色 x `1440x900` 桌面 / `390x844` 窄屏）：0 控制台/页面报错、0 水平溢出、目录树根 `project-forge` 21 节点 0 文本溢出、触控板双指平移（`dx=84.7, dy=56.4`）、`Ctrl+Wheel` 连续指数缩放锚点漂移 `0.41` SVG 单位、图例过滤/移动端默认折叠、懒生成 `?` 帮助与 4 态蓝图 <-> 画布 <-> Inspector 双向联动全部通过
- **文档同步检查**：已同步 `scripts/equip.mjs .`（`.agents/skills/` 字节一致）、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`、`README.md`、`README.en.md`（`sync-toc --check` 与 `compose-agents --check` 通过）。
- **遗留问题**：无。
