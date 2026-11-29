---
kind: spec
title: 演进时间线主线拓扑采集与无损窗口展示
status: implemented
tier: L3
created: 2026-11-30
updated: 2026-11-30
issue: 282
pr: 285
branch: feat/timeline-mainline-history-truth
owner: plan-slice-e7
plan_mode: interactive
approved: true
implemented: true
plan_critique: "passed (reviewer=crit-slice-e7-r2, round=1, sha=0c897d40982a, summary=Round 2 独立复审通过（SHA 0c897d40982a）：MF-1/MF-2/MF-3 及全部边界加固均已闭环，19 项既有注入锚点与 E5/E6 边界核验无冲突，Must Fix = 0)"
related_prd: null
related_todo: ../todo/261130-issue282-timeline-mainline-history-truth-todo.md
high_risk_paths: [kit/skills/lib/static-analyzer-git.mjs, kit/skills/lib/static-analyzer.mjs, kit/skills/lib/static-evidence.mjs, kit/skills/lib/visual-layout.mjs, kit/skills/lib/visual-layout-charts.mjs, kit/skills/lib/visual-render-svg.mjs, kit/skills/lib/visual-render-client-camera.mjs, kit/skills/lib/visual-render-client-diagrams.mjs, kit/skills/lib/visual-render-client.mjs, kit/skills/lib/visual-render-assets.mjs]
---

# 演进时间线主线拓扑采集与无损窗口展示 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块采集、布局与渲染契约升级，涉及高风险路径 `kit/`；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / Issue / PR | `feat/timeline-mainline-history-truth` / #282 / #285 |
| 负责人 / 内审状态 | plan-slice-e7 / `passed` |
| 规划态 | `interactive`（已完成三项真图根因定案并吸收 Round 1 Critique 全部修订项，待复审与审批） |
| 关联 PRD / Todo | 无 / `docs/archive/todo/261130-issue282-timeline-mainline-history-truth-todo.md` |

- **变更一句话**：以零正则 Git `--first-parent` 主线拓扑采集替换普通提交扫描，消除侧枝回合并噪声并兼容 squash/rebase 与 5 万提交大仓；废除静默 `slice(-24)` 截断改为同 SHA 去重 + 全量保标签有界窗口与诚实总数提示；重构 `timeline` 初始相机聚焦保证首屏 6-8 张卡片清晰可读且窄画布防过度放大。

## 系统变更全景

```mermaid
flowchart LR
  Git["主线拓扑采集"] --> Cache["v4 增量缓存"]
  Cache --> Ev["同SHA去重证据"]
  Ev --> Win["保标签有界窗口"]
  Win --> Lay["紧凑时间线布局"]
  Lay --> Cam["首屏可读相机"]
  Lay --> Hud["HUD诚实范围提示"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/static-analyzer-git.mjs (new)` | 新增 | 抽离 Git 历史采集叶模块（`SCC = 0`、严禁回引 `static-analyzer.mjs`）：定义导出 `MAX_COCHANGE_COMMIT_FILES`、`--first-parent` 主线拓扑采集（`%cI`）、`< 2` merge 自动切换主线提交模式、截断哨兵行与大仓 `rev-list` 精确计数、附注标签 `%(*objectname)` 剥离 |
| `kit/skills/lib/static-analyzer.mjs` | 修改 | 委托 `static-analyzer-git.mjs` 并转发导出 `MAX_COCHANGE_COMMIT_FILES`（压减至 `<= 680L`）；升级 `ANALYSIS_CACHE_SCHEMA_VERSION = 4`、`gitMeta` 持久化有界 `mainline`/`tags`/`merges` 与同 `headSha` + `scanLimit` 热复用；`buildEmptyAnalysis` 补齐空 `mainline`；原样保留 `I1202` `needGitMetaWrite` 锚点 |
| `kit/skills/lib/static-evidence.mjs` | 修改 | `extractTimelineEvidence` 消费 `analysis.mainline`（兼容旧 `{ tags, merges }`），同 SHA 标签与里程碑去重合并并透出真实统计 `stats` |
| `kit/skills/lib/visual-layout.mjs` | 修改 | Deletion-First：删除静默 `events.slice(-24)` 截断，完整证据直传 `layoutTimelineDiagram` |
| `kit/skills/lib/visual-layout-charts.mjs` | 修改 | 实现 `selectTimelineWindow`（`TIMELINE_MAX_EVENTS = 32`、`maxEvents >= 2` 防除零、全量保标签 + 最新里程碑 + 诚实 `windowSummary`）与紧凑纵向高度，保留 `QUIET_GAP_RATIO = 4` |
| `kit/skills/lib/visual-render-svg.mjs` | 修改 | `compactDiagramData('timeline')` 透传精简字段 `sum`/`tot`/`om`/`md` 与节点 `sub`（合并标签附带提交说明） |
| `kit/skills/lib/visual-render-client-camera.mjs` | 修改 | 重构 `cOf('timeline')` 增加未测尺寸兜底 `rw`、窄画布 `sc <= 1.25` 居中防过度放大与宽画布聚焦最新约 6-8 张卡片，保留 `ftC` 全览与 Slice E4 `fCm` 导览聚焦 |
| `kit/skills/lib/visual-render-client-diagrams.mjs` | 修改 | `bTl` 顶部元数据清晰区分 `标签`/`里程碑`；`getInspectorSpec('timeline')` 升级指标与详情段展示主线总数、`sub` 及 `sum` |
| `kit/skills/lib/visual-render-client.mjs` | 修改 | `syncHl` 在时间线无选中/悬停时于 `#route-status-text` 诚实展示 `d.sum` 与 `title`，其余全部视图与状态分支同步清零 `title` 杜绝跨页残留 |
| `kit/skills/lib/visual-render-assets.mjs` | 修改 | `.pf-hud-status` 桌面 `max-width` 放宽至 `min(560px, 100%)` 以完整呈现窗口摘要，移动端受父容器约束零溢出 |
| `scripts/dev/fixtures-timeline-mainline.mjs (new)` | 新增 | 自动发现行为断言套件（`--domain timeline-mainline`）：覆盖 merge/squash/rebase/大仓计数/附注标签同 SHA 去重/保标签窗口/跨页 `title` 零残留/窄画布与未测尺寸相机边界/Chrome CDP 首屏可读与导览联动 |
| `scripts/dev/injections-data-timeline-mainline.mjs (new)` | 新增 | 自动发现故障注入表（`I1271..I1273`）：验证 `--first-parent` 过滤、保标签防静默截断与首屏可读相机的逆向拦截 |
| `scripts/dev/injections-data-deentropy-visual-freshness.mjs` | 修改 | 将 `I1201` 的 `file`/`alsoDropIn` 同步指向 `kit/skills/lib/static-analyzer-git.mjs (new)` 与 `.agents/skills/lib/static-analyzer-git.mjs (new)`，确保 `I1201`/`I1202` 锚点持续有效 |
| `scripts/dev/fixtures-multistack-scale.mjs` | 修改 | 对齐 `ANALYSIS_CACHE_SCHEMA_VERSION === 4` 与 v3->v4 缓存自动恢复断言 |

## 一、背景与边界声明

- **要改什么**：解决当前演进时间线（`timeline`）在真实仓库中暴露的 3 项结构性缺陷：
  1. **采集源失真（`kit/skills/lib/static-analyzer.mjs`）**：原实现复用 `git log -n 200 --name-only`（无 `--first-parent`）再筛 `parents.length >= 2` 且取作者时间 `%aI`，导致：(a) 仅覆盖最近 200 个普通提交，活跃仓库历史里程碑丢失；(b) 侧枝回合并（`Merge branch 'main' into ...` / `Merge remote-tracking branch 'origin/main' into ...`）混入主线；(c) squash-merge / rebase-merge 仓库 `parents.length >= 2` 恒为 0，时间线丢光全部 PR 里程碑；(d) `%aI` 与主线实际合入顺序不一致；(e) `for-each-ref` 仅取 7 位 `%(objectname:short)` 未取附注标签剥离提交哈希 `%(*objectname)`，导致标签与合入提交无法按 SHA 去重。
  2. **静默截断丢版本标签（`kit/skills/lib/visual-layout.mjs`、`kit/skills/lib/static-evidence.mjs`）**：原 `events.slice(-24)` 在最新发版后合入超过 24 个 PR 时直接将全部 `refs/tags` 静默砍没（本仓 `docs/architecture-map.html` 实查 24 个节点全为 `merge`、0 个 `tag`），且无总数与省略提示。
  3. **首屏可读视口失衡（`kit/skills/lib/visual-render-client-camera.mjs`、`kit/skills/lib/visual-layout-charts.mjs`）**：`timeline` 卡片实际高约 252px，但叠加 `pad=44` 与 `wrapSvg` `+160` 留白膨胀至 532px，配合 `b.w / b.h > 2.2` 粗略分支，导致超长时间线在宽屏下文字微缩难辨，同时缺乏窄画布缩放上限与未测舞台尺寸兜底。
- **不改什么**：
  - 严禁触碰并行 Slice E5 归属文件（`collab-*`、`plan-sync`、`pr-template-hydrate`、`review-*`、`flow-*`、`gate-receipt`、`criteria-lock`）与并行 Slice E6 归属文件（`scripts/dev/merge-gate.mjs`、`scripts/dev/fixtures.mjs`、`scripts/dev/fixtures-helpers.mjs`、`scripts/dev/verify-injections.mjs`、`.github/workflows/check.yml`）。
  - 保持文件热度 `churn` 与共变 `coChanges` 既有的 `-n <maxChurnCommits> --name-only` 语义、其它 9 类图表布局与 `QUIET_GAP_RATIO = 4` 长静默断口压缩机制不变。
  - 保持 `extractTimelineEvidence` 在旧测试直接传入 `{ tags, merges }`（无 `analysis.mainline`）时的向后兼容。
- **本期不做**：
  - 不在时间线画布引入分页请求、动态加载或前端框架，保持纯离线单文件 HTML。
  - 不对提交信息做任何正则表达式猜测（例如不写正则匹配 `Merge branch ...` 或 `(#123)` 判定是否主线 PR），完全依赖 Git 原生 `--first-parent` 拓扑。
  - 不修改 `architecture-map` 其它 9 类图表的初始相机与布局算法。
- **复用既有模块**：
  - 复用 `kit/skills/lib/git.mjs` 的 `gitRun`、`posixPath`、`readJsonSafe`、`withFileLockSync`、`writeAtomic`；
  - 复用 `kit/skills/lib/visual-router.mjs` 的 `wrapTextToLines`、`expandLayoutBounds`、`normalizeOrthogonalPoints`、`roundedOrthogonalPath`、`roundCoord`；
  - 复用 `kit/skills/lib/visual-geometry-check.mjs` 的 `verifyDiagramGeometry` 零重叠/零溢出/零 `...` 截断校验；
  - 复用 `scripts/dev/cdp-helper.mjs` 的 `withHeadlessChromeCdp` 真实 Chrome CDP 端到端实证；
  - 利用 `scripts/dev/fixtures.mjs` 与 `scripts/dev/injections-data.mjs` 的目录自动发现机制，零侵入注册新测试域与新故障注入表。
- **架构基线关系**：严格遵循 `AGENTS.md` 与 `docs/TDD.md` 中的四层单向依赖与 `arch-rules`（`kit/**` 仅导入 `kit/skills/lib/` 与 `node:*`）、零第三方依赖、零 emoji、全 `.mjs <= 800L` 与 `SCC = 0`（`static-analyzer-git.mjs` 作为纯叶模块严禁反向导入 `static-analyzer.mjs`）。经核查，本方案与 `docs/TDD.md` 无架构冲突，落盘后同步更新 `docs/TDD.md` 对 `static-analyzer-git.mjs` 与 `schemaVersion = 4` 的现状描述。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **新增单职责叶模块 `kit/skills/lib/static-analyzer-git.mjs`（严禁回引 `static-analyzer.mjs`）**：
   - 导出常量：`MAX_COCHANGE_COMMIT_FILES = 30`（由 `static-analyzer.mjs` 重导出，保持 `SCC = 0` 且对齐 `I1201` 锚点 `      if (curFiles.size > MAX_COCHANGE_COMMIT_FILES) {`）、`MAINLINE_SCAN_LIMIT = 2000`、`MAINLINE_MILESTONE_CACHE_LIMIT = 200`、`TAG_CACHE_LIMIT = 500`。
   - 导出函数：`buildGitHistoryArgs(maxChurnCommits, maxMainlineCommits)`、`parseGitHistoryOutputs(logRes, tagRes, mainlineRes, countMeta)`、`collectGitHistory(repoRoot, opts)`、`collectGitHistorySync(repoRoot, opts)`、`buildDegradedHistory(isGit, isUnborn)`、`buildEmptyMainline()`。
   - **主线拓扑零正则采集算法**：
     - 独立执行轻量无 `--name-only` 查询：`git --no-optional-locks log --first-parent -n <scanLimit + 1> --format=%H%x1f%cI%x1f%P%x1f%s`（默认 `scanLimit = 2000`，仅扫提交头，2000 条约 200 KB、耗时 `< 10ms`）。
     - 若返回行数 `> scanLimit`，标记 `truncated = true`，先显式截掉哨兵行 `scanned = rawScanned.slice(0, scanLimit)`，再追加执行纯计数命令 `git --no-optional-locks rev-list --first-parent --count HEAD`（以及在 merge 模式下 `git --no-optional-locks rev-list --first-parent --merges --count HEAD`）获取全仓精确主线总数，避免无界输出撑爆 `maxBuffer` 或拖慢小仓。
     - 按拓扑确定性判定模式（零正则）：从 `scanned` 筛 `mainlineMerges = scanned.filter(c => c.parents.length >= 2)`。若 `mainlineMerges.length >= 2`，取 `mode = 'merge'`、`milestones = mainlineMerges.slice(0, 200)`、`totalMilestones = totalMainlineMerges`；否则（squash-merge / rebase-merge / 线性仓）自动切换 `mode = 'first-parent'`、`milestones = scanned.slice(0, 200)`、`totalMilestones = totalMainlineCommits`。
     - `analysis.merges` 仅保留主线真实 merge 提交（彻底剔除侧枝回合并噪声）；新增 `analysis.mainline = { mode, scanLimit, totalCommits, totalMerges, totalMilestones, scannedCount, truncated, milestones }`；`buildEmptyAnalysis` 与 `buildDegradedHistory` 均返回合法空 `mainline` 对象（`buildEmptyMainline()`）。
   - **标签剥离提交哈希**：
     - `for-each-ref` 格式升级为 `%(refname:short)%09%(creatordate:iso-strict)%09%(objectname)%09%(*objectname)%09%(subject)`，优先取非空 `%(*objectname)`（附注标签剥离后的真实提交 SHA），为空时回退 `%(objectname)`（轻量标签提交 SHA），再统一归一为 12 位小写 hex：`commitSha = ((peeledSha || objSha).trim()).slice(0, 12).toLowerCase() || null`。
2. **证据抽取与同 SHA 去重（`kit/skills/lib/static-evidence.mjs`）**：
   - `extractTimelineEvidence(analysis)` 优先读取 `analysis.mainline`（无则回退 `analysis.merges` 保合成单测兼容）。
   - 同 SHA 判定支持 12 位精确匹配与 `>= 7` 位 hex 前缀匹配；当 tag 与主线里程碑指向同一提交时合并为单条 `kind: 'tag'` 事件，避免重复卡片：
     - 保留标签身份 `id: tag.name`、`kind: 'tag'`、`sha: milestone.sha || tag.sha`、`date: tag.date || milestone.date`；
     - 标题显式包含版本标签名（若 `subject` 已以 `tag.name` 开头则保留原文，否则拼装 `${tag.name} · ${subject}`），同时将合并来的主线 PR/提交说明保留在 `commitSubject` 字段供 Inspector 展示；多标签指向同一提交时保留各标签且只吸收一次底层里程碑。
   - 激活门控保持去重后 `events.length >= 2`（例如单提交 + 同提交单标签合并为 1 条事件，仍保持 `active: false`）。
   - 产出结构增加 `sourceMode` 与 `stats: { totalMainlineMilestones, totalMainlineCommits, totalMainlineMerges, totalTags, mergedSameShaCount, totalEvents }`。
3. **无损保标签有界窗口与紧凑布局（`kit/skills/lib/visual-layout.mjs` + `kit/skills/lib/visual-layout-charts.mjs`）**：
   - 删除 `kit/skills/lib/visual-layout.mjs` 第 727-728 行 `events.slice(-24)`。
   - `kit/skills/lib/visual-layout-charts.mjs` 导出 `TIMELINE_MAX_EVENTS = 32` 与 `selectTimelineWindow(events, stats, maxEvents = TIMELINE_MAX_EVENTS)`：
     - 入口守卫 `effMax = Math.max(2, Math.floor(Number(maxEvents) || TIMELINE_MAX_EVENTS))` 防止 `effMax - 1 === 0` 除零；
     - 若总事件 `<= effMax`：全量保留；若 `stats.totalEvents > events.length`（例如大仓仅缓存最近 200 条里程碑），仍如实计算 `omittedCount = stats.totalEvents - kept.length`。
     - 若总事件 `> effMax` 且 `tagEvents.length <= effMax`：100% 保留全部 `tagEvents`，剩余 `effMax - tagEvents.length` 槽位配给最新 `milestoneEvents.slice(-remaining)`，再按时间升序重排。
     - 若 `tagEvents.length > effMax`：按 `Math.round(i * (n - 1) / (effMax - 1))`（`i = 0..effMax-1`）首尾 + 等距抽样 `effMax` 个标签（严格包含最早与最新标签），`keptMilestones = []` 并记录 `omittedTags > 0`。
   - 生成诚实 `windowSummary`（零 emoji，自动省略为 0 的子项）：
     - 全量无省略：`主线共 N 条 · 已全量展示（T 个版本标签 + M 条里程碑）`（`T === 0` 或 `M === 0` 时仅列非零项）；
     - 保全标签有省略：`主线共 N 条 · 展示 T 个版本标签 + 最近 M 条，已省略早期 K 条`（`M === 0` 时写 `主线共 N 条 · 展示 T 个版本标签，已省略早期 K 条`）；
     - 标签超上限抽样：`主线共 N 条 · 抽样展示 Td/Tt 个版本标签，已省略 K 条`（仅当 `M > 0` 时追加 `+ 最近 M 条`）。
   - 紧凑布局参数：`pad = 28`、`stemH = 20`、`cardH = 62`、`cardW = 248`、`minStepX = 148`、`maxStepX = 236`，`axisY = roundCoord(pad + maxTopH + stemH + 8)`，保持 `QUIET_GAP_RATIO = 4` 与长静默断口压缩逻辑不变。
4. **首屏可读相机与 HUD/Inspector 诚实呈现（`visual-render-svg.mjs` / `visual-render-client-camera.mjs` / `visual-render-client-diagrams.mjs` / `visual-render-client.mjs` / `visual-render-assets.mjs`）**：
   - `compactDiagramData('timeline')` 透传 `sum`、`tot`、`om`、`md` 与节点可选 `sub`。
   - `cOf('timeline')` 严格守卫未测舞台尺寸与窄/宽画布双态：
     - 仿照 `asp(s)` 护栏取安全舞台宽度：`r = getRc(s)`，`rw = r && r.width > 40 ? r.width : 1120`，`a = clp(asp(s), 0.45, 2.6)`，彻底杜绝隐藏或未测舞台（`r.width === 0`）误判为移动端并永久锁死 `340px` 视口；
     - 目标可读视口宽度：桌面（`rw >= 640`）`targetW = clp(rw * 0.92, 520, 1240)`；窄屏/移动（`rw < 640`）`targetW = clp(rw * 1.05, 340, 620)`；
     - **窄画布防过度放大（`b.w <= targetW`，如 2–3 张卡片 `b.w = 528..720`）**：按最大初始缩放比 `1.25` 夹紧 `w = MX(b.w, rw / 1.25)`、`h = MX(b.h, w / a)`（若受 `b.h` 约束则 `w = MX(w, h * a)`），水平居中 `x = b.x + (b.w - w) / 2`、纵向居中 `y = b.y + (b.h - h) / 2`，杜绝在 `1280x800` / `1920x1080` 下被过度放大或推偏出屏；
     - **宽画布（`b.w > targetW`）**：`h = MX(b.h, targetW / a)`、`w = MN(b.w, h * a)`，右对齐最新窗口 `x = b.x + b.w - w`、纵向居中 `y = b.y + (b.h - h) / 2`（`1280px` 舞台聚焦最新约 6-8 张卡片、渲染字号 `>= 12px`；`390px` 移动舞台聚焦最新约 2 张卡片、渲染字号 `>= 11px`）；
     - 点击「适配全图」（`0`）执行既有 `ftC('timeline')` 平滑过渡到 `c.base` 全览；Slice E4 导览仍经 `gWk()` + `fCm()` 逐卡居中聚焦。
   - `syncHl()` 在全部视图（`S.d === AR` 与 `S.d !== AR`）与全部状态分支统一维护 `#route-status-text` 的 `title`：当 `S.d !== AR` 且无悬停/选中且当前图存在 `d.sum` 时，写入 `st.textContent = d.sum` 与 `st.title = d.sum`；其余所有分支（悬停、选中、切回 `architecture`/其它图、`路径(R)` 模式）一律执行 `st.removeAttribute('title')`，彻底杜绝 `timeline` 的 `windowSummary` 跨页签或跨状态残留；`.pf-hud-status` `max-width` 调为 `min(560px, 100%)`；Inspector 展示窗口序、展示数、主线总数、省略数以及 `sub`/`sum` 明细。

### 数据与状态变更

- 仓外缓存 `<gitCommonDir>/project-forge-flow/analysis-cache.json` 升级 `ANALYSIS_CACHE_SCHEMA_VERSION` 从 `3` 至 `4`：
  - `gitMeta` 新增有界字段：`mainline`（含 `scanLimit` 与 `milestones <= 200`）、`tags`（`<= 500`）、`merges`（`<= 200`）。
  - 热路径优化：`analyzeRepoStatic` / `analyzeRepoStaticSync` 在 `useCache === true` 且 `cacheState.gitMeta?.headSha === currentHeadSha` 且 `gitMeta.mainline?.scanLimit === scanLimit` 且 `Array.isArray(gitMeta.mainline.milestones)` 时，跳过 `git log --first-parent` 子进程直接复用缓存主线拓扑，仅刷新易变的 `refs/tags`。
  - 锚点保护：保持 `static-analyzer.mjs` 中 `I1202` 的精确行 `  const needGitMetaWrite = Boolean(nextGitMeta && (!cacheState.gitMeta || cacheState.gitMeta.headSha !== currentHeadSha))` 原样不变。
  - 向后兼容与自愈：读到旧 `schemaVersion = 3` 缓存时，`loadAnalysisCache` 自动返回 `recovered: true` 并按 v4 无损重写，不报错、不污染工作区；`readAnalysisCacheOnlySync` 同步透出 `mainline`/`tags`/`merges`（缺失时返回 `buildEmptyMainline()` 与空数组）。

### 异常、回退与安全边界

- **非 Git 仓 / 未诞生 HEAD / 浅克隆 / `git log` 失败**：`buildDegradedHistory` 与 `buildEmptyAnalysis` 均返回合法空 `mainline`（`mode: 'merge'`、`totalMilestones: 0`、`milestones: []`）与显式 `degradedReason`；`extractTimelineEvidence` 返回 `active: false`，严守零空 Tab 门控。
- **超大规模仓库防 OOM / 超时**：`--first-parent` 扫描硬顶 `scanLimit + 1`（默认 `2001` 行，不带 `--name-only`），单次输出受控在 `~200 KB`；超限先截掉哨兵行再按需调用 `rev-list --first-parent --count`（8 秒超时 fail-soft 退回 `scannedCount`），杜绝 5 万+ 提交仓内存或 `maxBuffer` 溢出。
- **XSS 与路径安全**：客户端 `bTl`、`syncHl` 与 `getInspectorSpec` 对所有 `sum`/`sub`/`label` 均经 `E(...)` 或 `textContent` 安全渲染，无 `innerHTML` 未转义拼接；无新增网络请求或第三方依赖。

### 实现顺序

1. **测试先行（Red）**：新建 `scripts/dev/fixtures-timeline-mainline.mjs` 与 `scripts/dev/injections-data-timeline-mainline.mjs`（`I1271..I1273`），覆盖 merge/squash/rebase/附注标签同 SHA 去重/保标签窗口/跨页 `title` 清零/窄画布与未测尺寸相机边界/Chrome CDP 首屏可读字号与导览联动，先跑确认基线复现红灯。
2. **采集与缓存层**：新建 `kit/skills/lib/static-analyzer-git.mjs`（导出 `MAX_COCHANGE_COMMIT_FILES`、零回引 `static-analyzer.mjs`）并改造 `kit/skills/lib/static-analyzer.mjs`（v4 缓存、同 `headSha` + `scanLimit` 热复用、`buildEmptyAnalysis` 补空 `mainline`、保 `I1202` 锚点、`<= 680L`），同步更新 `scripts/dev/injections-data-deentropy-visual-freshness.mjs`（`I1201` 路径指向 `static-analyzer-git.mjs`）与 `scripts/dev/fixtures-multistack-scale.mjs` 断言。
3. **证据与布局层**：改造 `kit/skills/lib/static-evidence.mjs`（同 SHA 去重 + 真实 `stats`）、删 `kit/skills/lib/visual-layout.mjs` 静默截断、升级 `kit/skills/lib/visual-layout-charts.mjs`（`selectTimelineWindow` + 紧凑高度）。
4. **渲染与相机层**：改造 `kit/skills/lib/visual-render-svg.mjs`、`visual-render-client-camera.mjs`（`rw` 护栏 + 窄画布 `sc <= 1.25` 居中 + 宽画布右对齐）、`visual-render-client-diagrams.mjs`、`visual-render-client.mjs`（`syncHl` 全分支清零 `title`）、`visual-render-assets.mjs`。
5. **同步与全量验证（Green）**：运行 `equip.mjs .` 同步 `.agents/skills/`、刷新 `docs/architecture-map.html`、更新 `docs/TDD.md`，实跑全部定向测试、CDP 实证、精确编号与全量故障注入、`bench.mjs` 与全仓门禁。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 已选方案：`--first-parent` 主线拓扑 + 有界探测按需 `rev-list --count` | 利用 Git 原生 `--first-parent` 过滤侧枝回合并，主线 merge `< 2` 自动退回主线提交；扫描上限 2000 条截断哨兵行，超限才调 `rev-list --count` | 零正则、100% 适配 merge/squash/rebase 三类工作流；小仓零额外子进程，5 万提交大仓低内存且计数精确 | 若未来需要展示分支拓扑分叉图（多父 DAG），需单独新增独立分支图视图而非混入线性时间线 |
| 备选方案 1：正则过滤提交信息（过滤 `Merge branch 'main' into` + 匹配 `(#\d+)`） | 继续用普通 `git log` 再写正则剔除侧枝合并与识别 squash PR | 严重脆弱：不同托管平台/团队模板/非英语合入文案各异，必然误杀或漏网，且普通 `git log -n 200` 仍看不到历史主线 | 仅当数据源不是 Git 仓库（如外部 API JSON 导入）且缺失父提交拓扑时才退化使用标题启发式 |
| 备选方案 2：无界全量执行 `git log --first-parent` 并将全部历史塞入 SVG | 不设扫描与展示窗口上限，把 5 万条提交全部传入布局与 HTML | 会导致超大仓 `maxBuffer` 溢出、HTML 突破 `90KB/180KB` 红线以及浏览器渲染卡顿 | 绝不适用于离线单文件 HTML，仅在服务端分页 API 场景可行 |
| 备选方案 3：增大 `events.slice(-24)` 常数到 `-60` | 仅把截断阈值改大，不做标签优先与诚实计数 | 治标不治本：发版后只要合入超过 60 个 PR，版本标签依然静默消失，且 60 张卡会进一步劣化体积与导航体验 | 无场景应采用静默截断 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/static-analyzer-git.mjs (new)` | 新增 | 独立 Git 历史与 `--first-parent` 主线拓扑采集、定义导出 `MAX_COCHANGE_COMMIT_FILES`（保 `I1201` 锚点）、截断哨兵行、大仓按需计数与附注标签 `%(*objectname)` 剥离 | `kit/skills/lib/static-analyzer.mjs`、`I1201` |
| `kit/skills/lib/static-analyzer.mjs` | 修改 | 委托 `static-analyzer-git.mjs` 并转发导出 `MAX_COCHANGE_COMMIT_FILES`；升级 `ANALYSIS_CACHE_SCHEMA_VERSION = 4`、`gitMeta` 主线缓存（校验 `headSha` + `scanLimit`）、`buildEmptyAnalysis` 补空 `mainline` 与 `readAnalysisCacheOnlySync` 透传；保留 `I1202` 锚点 | `static-evidence.mjs`、`architecture-map.mjs`、`visual-brief.mjs`、`I1202` |
| `kit/skills/lib/static-evidence.mjs` | 修改 | `extractTimelineEvidence` 消费 `analysis.mainline`、同 SHA 标签/里程碑去重合并、输出 `sourceMode` 与真实 `stats` | `visual-layout.mjs`、`architecture-map.mjs` |
| `kit/skills/lib/visual-layout.mjs` | 修改 | 删除第 727-728 行静默 `events.slice(-24)` 截断 | `visual-layout-charts.mjs`、`visual-render.mjs` |
| `kit/skills/lib/visual-layout-charts.mjs` | 修改 | 实现 `TIMELINE_MAX_EVENTS = 32` 保标签窗口 `selectTimelineWindow`（含 `maxEvents >= 2` 守卫与零项省略）、诚实 `windowSummary` 与紧凑纵向高度 | `visual-layout.mjs`、`visual-render-svg.mjs`、`visual-geometry-check.mjs` |
| `kit/skills/lib/visual-render-svg.mjs` | 修改 | `compactDiagramData('timeline')` 透传 `sum`/`tot`/`om`/`md` 与节点 `sub` | `visual-render.mjs`、客户端时间线渲染与 Inspector |
| `kit/skills/lib/visual-render-client-camera.mjs` | 修改 | 重构 `cOf('timeline')`：`rw` 未测尺寸兜底、窄画布 `sc <= 1.25` 居中防过度放大、宽画布聚焦最新约 6-8 张可读卡片（移动约 2 张） | `visual-render-client.mjs`、时间线与导览交互 |
| `kit/skills/lib/visual-render-client-diagrams.mjs` | 修改 | `bTl` 顶部元数据区分标签/里程碑；`getInspectorSpec('timeline')` 展示主线总数、省略数与合并提交说明 | 离线 HTML 时间线视图与右侧抽屉 |
| `kit/skills/lib/visual-render-client.mjs` | 修改 | `syncHl` 在时间线默认态于 `#route-status-text` 诚实展示 `d.sum` 与 `title`，其余全部视图/状态分支清空 `title` 杜绝残留 | 离线 HTML 顶部 HUD 状态栏 |
| `kit/skills/lib/visual-render-assets.mjs` | 修改 | 放宽 `.pf-hud-status` 桌面 `max-width` 至 `min(560px, 100%)` | 离线 HTML 浅/深色与响应式布局 |
| `scripts/dev/fixtures-timeline-mainline.mjs (new)` | 新增 | 正反双向行为断言（含跨页 `title` 零残留、窄画布与 `r.width===0` 边界）+ 真 Chrome CDP 多视口可读性与导览联动验证 | `scripts/dev/fixtures.mjs`（自动发现） |
| `scripts/dev/injections-data-timeline-mainline.mjs (new)` | 新增 | 3 项故障注入用例（`I1271..I1273`）校验核心防线不可被静默绕过 | `scripts/dev/verify-injections.mjs`（自动发现） |
| `scripts/dev/injections-data-deentropy-visual-freshness.mjs` | 修改 | 同步 `I1201` 的 `file`/`alsoDropIn` 指向 `static-analyzer-git.mjs` | `scripts/dev/verify-injections.mjs` |
| `scripts/dev/fixtures-multistack-scale.mjs` | 修改 | 更新 `ANALYSIS_CACHE_SCHEMA_VERSION` 断言为 `4` 并核验 v3->v4 自动恢复 | `--domain multistack-scale` |
| `.agents/skills/` | 同步 | 经 `node scripts/equip.mjs .` 自动同步 `kit/skills/` 变更并更新 `.pf-manifest.json` | 本地自举技能校验 |
| `docs/architecture-map.html` | 同步 | 经 `verify-tools.mjs render .` 刷新本仓常青架构图，验证本仓 18 个版本标签真实呈现且无侧枝噪声 | 本仓常青可视化产物 |
| `docs/TDD.md` | 同步 | 同步 `static-analyzer-git.mjs`、`schemaVersion = 4` 与时间线主线拓扑采集说明 | 长青架构文档一致性 |

- **对外可见的变化**：
  - `analyzeRepoStatic` / `analyzeRepoStaticSync` 返回新增 `mainline` 对象，`merges` 语义收敛为主线真实合并提交，`tags[].sha` 归一为 12 位剥离提交哈希；
  - `analysis-cache.json` `schemaVersion` 升至 `4`（旧 v3 自动静默重建）；
  - 离线 HTML 时间线视图默认聚焦最新可读窗口并在 HUD 与 Inspector 诚实标出主线总数、展示构成与省略早期条数，跨页签切换零残留。
- **需要同步改的地方**：`.agents/skills/`（`equip.mjs .`）、`docs/architecture-map.html`、`docs/TDD.md`、`scripts/dev/fixtures-multistack-scale.mjs`、`scripts/dev/injections-data-deentropy-visual-freshness.mjs`。

## 五、冻结的验收标准

<!-- criteria:start -->
- [x] C1: `kit/skills/lib/static-analyzer-git.mjs` (new，严禁回引 `static-analyzer.mjs`，定义导出 `MAX_COCHANGE_COMMIT_FILES` 由 `static-analyzer.mjs` 转发) 与 `kit/skills/lib/static-analyzer.mjs` 通过 `--first-parent` 与 `%cI` 零正则采集主线拓扑：merge-commit 仓严格过滤侧枝回合并噪声（`Merge branch 'main' into ...` 不入主线里程碑）；主线 merge `< 2` 的 squash-merge / rebase-merge 仓自动切换 `sourceMode: 'first-parent'` 输出非空主线里程碑；附注标签优先取非空 `%(*objectname)` 否则回退 `%(objectname)` 统一归一 12 位剥离提交哈希；超扫描上限（默认 `2000`）先截掉哨兵行并经 `rev-list --first-parent --count` 保持真实总数；`buildEmptyAnalysis` 补齐空 `mainline`；`analysis-cache` 升级至 `schemaVersion = 4`（热命中校验 `headSha` 与 `scanLimit` 一致即零额外 `--first-parent` 子进程、旧 v3 缓存自动 `recovered: true` 无损重建、保留 `I1202` 锚点）。由 `node scripts/dev/fixtures.mjs --domain timeline-mainline` 与 `--domain multistack-scale` 正反验证通过。
- [x] C2: 删除 `kit/skills/lib/visual-layout.mjs` 中的静默 `events.slice(-24)` 截断；`kit/skills/lib/static-evidence.mjs` 与 `kit/skills/lib/visual-layout-charts.mjs` 完成同 SHA 标签与里程碑去重合并（保留 `kind: 'tag'` 身份、标题含版本标签名并保留 `commitSubject`），展示窗口上限 `TIMELINE_MAX_EVENTS = 32`（守卫 `maxEvents >= 2` 防除零）永远优先保留全部版本标签（标签自身超上限时首尾 + 等距抽样并在 `M === 0` 时省略 `+ 最近 0 条`）、剩余槽位配给最新主线里程碑，并生成真实 `windowSummary` 与 `meta`（`totalCount`/`displayedTags`/`displayedMilestones`/`omittedCount`），保留 `QUIET_GAP_RATIO = 4` 长静默断口压缩与去重后 `< 2` 零空 Tab 门控。由 `node scripts/dev/fixtures.mjs --domain timeline-mainline`、`--domain static-analyzer`、`--domain visual-layout-v2` 正反验证通过。
- [x] C3: `kit/skills/lib/visual-render-svg.mjs`、`visual-render-client-camera.mjs`、`visual-render-client-diagrams.mjs`、`visual-render-client.mjs` 与 `visual-render-assets.mjs` 实现首屏可读相机聚焦与诚实窗口范围提示：`cOf('timeline')` 具备未测尺寸兜底（`rw = r && r.width > 40 ? r.width : 1120`）、2-3 张卡窄画布 `sc <= 1.25` 水平居中防过度放大与宽画布右对齐聚焦最新约 6-8 张卡片（桌面 `1280x800` 实测渲染标题字号 `>= 12px`、移动端 `390x844` `>= 11px` 且零裁剪），点「适配全图」（`0`）可查看全局；`syncHl()` 在 `timeline` 无悬停/选中时于 `#route-status-text` 展示 `d.sum` 与 `title`，其余全部视图与状态分支清空 `title` 杜绝 `timeline <-> architecture <-> brief` 跨页残留；Inspector 诚实展示主线总数/省略数与合并提交说明；浅/深色与 `1280x800`/`390x844` 零重叠零横向溢出，与 Slice E4 上下文导览联动正常，且 4 功能全 10 图 `architecture-map <= 90 KB`、`Living Visual Brief <= 180 KB`。由 `node scripts/dev/fixtures.mjs --domain timeline-mainline`（含真 Chrome CDP 实测）、`--domain s3-visual`、`--domain studio-ux`、`--domain visual-walkthrough-sync` 验证通过。
- [x] C4: 在 `scripts/dev/injections-data-timeline-mainline.mjs` (new) 新增精确编号 `I1271..I1273` 故障注入用例（分别覆盖绕过 `--first-parent` 拓扑过滤、恢复静默截断丢版本标签、破坏首屏可读相机聚焦），并同步更新 `scripts/dev/injections-data-deentropy-visual-freshness.mjs` 中 `I1201` 路径指向 `static-analyzer-git.mjs`；执行 `node scripts/dev/verify-injections.mjs --only I1271,I1272,I1273,I1201,I1202` 与 `node scripts/dev/verify-injections.mjs --jobs 4` 全部被捕获拦截，且严禁修改并行 Slice E5 与 Slice E6 归属文件。
- [x] C5: 全部新增与修改的 `.mjs` 文件均满足 `<= 800` 行、`SCC = 0`、零第三方依赖、零 emoji 与 `arch-rules` 单向依赖边界；同步 `.agents/skills/`（`node scripts/equip.mjs . --check`）、`docs/architecture-map.html` 与 `docs/TDD.md`。
- [x] C6: 全仓质量与性能门禁全绿：`node scripts/dev/preflight.mjs`、`node scripts/dev/bench.mjs`（不突破任何性能预算）、`node scripts/review.mjs .`、`node scripts/compose-agents.mjs . --check` 与 `node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 均退出码 `0`。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`（仓外缓存 `analysis-cache.json` 具备 schemaVersion 自动恢复机制且所有代码/产物均属单 PR 可逆提交）；回滚做法：在未合入前直接丢弃特性分支/工作树，合入后执行 `git revert HEAD` 并重跑 `node scripts/equip.mjs .` 与 `verify-tools.mjs render .` 即可完整回退。
- **高风险路径**：涉及 `AGENTS.md` 声明的高风险目录 `kit/`（`kit/skills/lib/` 下 10 个核心分析、布局与渲染模块），须通过独立双门审查、真 Chrome CDP 视觉实证与故障注入复验。
- **故障注入预演**：依托仓内 `scripts/dev/verify-injections.mjs` 与新建 `scripts/dev/injections-data-timeline-mainline.mjs`（`I1271..I1273`），并连同 `I1201`/`I1202` 复验：(1) `I1271` 移除 `--first-parent` 标志验证侧枝噪声过滤用例必红；(2) `I1272` 将保标签窗口篡改为无脑 `events.slice(-24)` 验证版本标签留存断言必红；(3) `I1273` 禁用 `cOf('timeline')` 舞台宽度自适应聚焦逻辑验证首屏可读字号与视口断言必红。

## 七、上线与兼容策略

- **灰度与开关**：无需特性开关，作为演进时间线准确性的默认行为直接生效。
- **数据迁移**：`analysis-cache.json` 位于仓外 `<gitCommonDir>/project-forge-flow/`，版本从 `3` 升至 `4` 时由 `loadAnalysisCache` 自动识别不匹配版本并静默重建，无需人工迁移脚本，且回退旧代码时亦会自动安全重建。
- **向后兼容**：
  - `extractTimelineEvidence` 在输入缺少 `analysis.mainline` 时自动回退 `analysis.merges`，兼容全部历史合成单测；
  - `layoutTimelineDiagram` 在 `evidence.stats` 缺失时自动按 `evidence.events.length` 推导 `windowSummary`，兼容直接调用 `layoutTimelineDiagram({ events })` 的调用方；
  - 既有故障注入 `I1001`、`I1012`、`I1202`、`I1205`、`I1207`、`I1208` 保持源码锚点原样不变，`I1201` 随 `parseGitHistoryOutputs` 抽离同步更新目标文件路径至 `static-analyzer-git.mjs`。

## 澄清与补充记录

- 已确认（Round 1 Critique 修订吸收）：(1) 同步 `scripts/dev/injections-data-deentropy-visual-freshness.mjs` `I1201` 指向 `static-analyzer-git.mjs`、保留 `I1202` 锚点并由 `static-analyzer-git.mjs` 定义导出 `MAX_COCHANGE_COMMIT_FILES` 杜绝回引；(2) `syncHl()` 全分支清空 `#route-status-text` `title` 并补 `timeline <-> architecture <-> brief` 跨页零残留断言；(3) `cOf('timeline')` 补未测尺寸 `rw` 护栏与窄画布 `sc <= 1.25` 居中防过度放大；(4) 补哨兵行截断、热缓存 `scanLimit` 校验、`buildEmptyAnalysis` 空 `mainline`、`maxEvents >= 2` 守卫、`M === 0` 文案去零与 `I1271..I1273` 精确编号。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `PRD`/`Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：
  - C1：新建纯叶模块 `kit/skills/lib/static-analyzer-git.mjs`（零回引 `static-analyzer.mjs`，定义导出 `MAX_COCHANGE_COMMIT_FILES` 并由 `static-analyzer.mjs` 转发），以 `--first-parent` + `%cI` 零正则采集主线拓扑，自动区分 merge-commit 与 squash/rebase 仓（`< 2` 主线 merge 时切换 `first-parent`）、剥离附注标签 `%(*objectname)` 归一 12 位提交哈希、超 `2000` 扫描上限截去哨兵行并经 `rev-list --first-parent --count` 保持精确总数；`analysis-cache` 升至 `schemaVersion = 4`（热命中校验 `headSha` + `scanLimit` 零额外 `--first-parent` 子进程、v3 自动 `recovered: true` 无损重建、保留 `I1202` 锚点）。
  - C2：删除 `kit/skills/lib/visual-layout.mjs` 静默 `events.slice(-24)` 截断；在 `kit/skills/lib/static-evidence.mjs` 完成同 SHA 标签与里程碑去重合并并保留 `commitSubject` 与去重后 `< 2` 门控；在 `kit/skills/lib/visual-layout-charts.mjs` 实现 `TIMELINE_MAX_EVENTS = 32` 全量保标签有界窗口 `selectTimelineWindow`（`maxEvents >= 2` 守卫、`M === 0` 去零、`QUIET_GAP_RATIO = 4` 断口压缩）与紧凑垂直排版。
  - C3：在 `visual-render-svg.mjs`、`visual-render-client-camera.mjs`、`visual-render-client-diagrams.mjs`、`visual-render-client.mjs`、`visual-render-assets.mjs` 实现时间线紧凑序列化、`cOf('timeline')` 未测尺寸 `rw` 护栏 + 窄画布 `sc <= 1.25` 居中 + 宽画布右对齐聚焦最新窗口、`syncHl()` / `sUi()` 全非 `d.sum` 分支清零 `#route-status-text` `title`、Inspector 窗口指标展示与 `.pf-hud-status` 宽度收敛。
  - C4–C6：新增 `scripts/dev/fixtures-timeline-mainline.mjs`（含真实 Headless Chrome CDP 多视口浅/深色与跨页签实证）与 `scripts/dev/injections-data-timeline-mainline.mjs`（`I1271..I1273`），同步更新 `injections-data-deentropy-visual-freshness.mjs`（`I1201`）与 `fixtures-multistack-scale.mjs`（`schemaVersion === 4`）。
- **与草案的差异**：无功能偏差；按 90 KB 体积红线进一步收敛了 `timeline` 紧凑序列化缺省字段（省略默认 `cw`/`ch`/`k`/冗余 `sha` 与空 `breaks`）并在客户端合并了若干内部 DOM 复用小助手，全部既有测试与故障注入锚点保持原样；同时 `sUi()` 离开画布切至 `brief`/`prototypes` 时也额外清空 `#route-status-text` `title`，进一步杜绝跨面板残留。
- **关联同步文件**：`.agents/skills/`（`node scripts/equip.mjs .`）、`docs/architecture-map.html`（`verify-tools.mjs render .`）、`docs/TDD.md`、`scripts/dev/fixtures-multistack-scale.mjs`、`scripts/dev/injections-data-deentropy-visual-freshness.mjs`。
