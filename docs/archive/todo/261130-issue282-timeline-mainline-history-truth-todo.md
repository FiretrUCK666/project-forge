---
kind: todo
title: 演进时间线主线拓扑采集与无损窗口展示
status: done
created: 2026-11-30
updated: 2026-11-30
issue: 282
pr: null
branch: feat/timeline-mainline-history-truth
owner: plan-slice-e7
plan_mode: autonomous
approved: false
done_at: 2026-11-30
task_id: timeline-mainline-history-truth
planned_at: 66e55a9fad0da33cf99e0710af675e464db044be
related_prd: null
related_spec: ../specs/261130-issue282-timeline-mainline-history-truth-spec.md
---

# 演进时间线主线拓扑采集与无损窗口展示

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / 基线 | `feat/timeline-mainline-history-truth` @ `66e55a9` |
| 任务编号 | `timeline-mainline-history-truth` |
| 负责人 / 审批 | plan-slice-e7 / `false` |
| 规划态 | `autonomous`（随关联 L3 SPEC 走独立 Critique 与审批） |
| 关联 Issue / PR / SPEC | #282 / 未关联 / `docs/archive/specs/261130-issue282-timeline-mainline-history-truth-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与对应分支最新提交。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/static-analyzer-git.mjs (new)`、`kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/static-evidence.mjs`、`kit/skills/lib/visual-layout.mjs`、`kit/skills/lib/visual-layout-charts.mjs`、`kit/skills/lib/visual-render-svg.mjs`、`kit/skills/lib/visual-render-client-camera.mjs`、`kit/skills/lib/visual-render-client-diagrams.mjs`、`kit/skills/lib/visual-render-client.mjs`、`kit/skills/lib/visual-render-assets.mjs`、`scripts/dev/fixtures-timeline-mainline.mjs (new)`、`scripts/dev/injections-data-timeline-mainline.mjs (new)`、`scripts/dev/injections-data-deentropy-visual-freshness.mjs`、`scripts/dev/fixtures-multistack-scale.mjs`、`.agents/skills/`、`docs/architecture-map.html`、`docs/TDD.md`
- **复用既有模块**：`kit/skills/lib/git.mjs`（`gitRun`/`posixPath`/`readJsonSafe`/`withFileLockSync`/`writeAtomic`）、`kit/skills/lib/visual-router.mjs`（`wrapTextToLines`/`expandLayoutBounds`/`normalizeOrthogonalPoints`/`roundedOrthogonalPath`/`roundCoord`）、`kit/skills/lib/visual-geometry-check.mjs`（`verifyDiagramGeometry`）、`scripts/dev/cdp-helper.mjs`（`withHeadlessChromeCdp`）以及 `fixtures.mjs` / `injections-data.mjs` 自动发现机制
- **本期不做**：不触碰并行 Slice E5（`collab-*`/`plan-sync`/`pr-template-hydrate`/`review-*`/`flow-*`/`gate-receipt`/`criteria-lock`）与 Slice E6（`scripts/dev/merge-gate.mjs`/`fixtures.mjs`/`fixtures-helpers.mjs`/`verify-injections.mjs`/`.github/workflows/check.yml`）文件；不对提交信息写正则过滤；不修改其它 9 类图表布局算法；不引入任何第三方依赖
- **门型与回滚路径**：`two-way`；仓外缓存 v4 支持按 schemaVersion 自动重建，异常时单次 `git revert HEAD` 并重跑 `equip.mjs .` 与 `verify-tools.mjs render .` 即可完整回滚
- **快测命令**：`node scripts/dev/fixtures.mjs --domain timeline-mainline`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 逐字一致，必须对应可运行命令或断言；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [x] C1: `kit/skills/lib/static-analyzer-git.mjs` (new，严禁回引 `static-analyzer.mjs`，定义导出 `MAX_COCHANGE_COMMIT_FILES` 由 `static-analyzer.mjs` 转发) 与 `kit/skills/lib/static-analyzer.mjs` 通过 `--first-parent` 与 `%cI` 零正则采集主线拓扑：merge-commit 仓严格过滤侧枝回合并噪声（`Merge branch 'main' into ...` 不入主线里程碑）；主线 merge `< 2` 的 squash-merge / rebase-merge 仓自动切换 `sourceMode: 'first-parent'` 输出非空主线里程碑；附注标签优先取非空 `%(*objectname)` 否则回退 `%(objectname)` 统一归一 12 位剥离提交哈希；超扫描上限（默认 `2000`）先截掉哨兵行并经 `rev-list --first-parent --count` 保持真实总数；`buildEmptyAnalysis` 补齐空 `mainline`；`analysis-cache` 升级至 `schemaVersion = 4`（热命中校验 `headSha` 与 `scanLimit` 一致即零额外 `--first-parent` 子进程、旧 v3 缓存自动 `recovered: true` 无损重建、保留 `I1202` 锚点）。由 `node scripts/dev/fixtures.mjs --domain timeline-mainline` 与 `--domain multistack-scale` 正反验证通过。
- [x] C2: 删除 `kit/skills/lib/visual-layout.mjs` 中的静默 `events.slice(-24)` 截断；`kit/skills/lib/static-evidence.mjs` 与 `kit/skills/lib/visual-layout-charts.mjs` 完成同 SHA 标签与里程碑去重合并（保留 `kind: 'tag'` 身份、标题含版本标签名并保留 `commitSubject`），展示窗口上限 `TIMELINE_MAX_EVENTS = 32`（守卫 `maxEvents >= 2` 防除零）永远优先保留全部版本标签（标签自身超上限时首尾 + 等距抽样并在 `M === 0` 时省略 `+ 最近 0 条`）、剩余槽位配给最新主线里程碑，并生成真实 `windowSummary` 与 `meta`（`totalCount`/`displayedTags`/`displayedMilestones`/`omittedCount`），保留 `QUIET_GAP_RATIO = 4` 长静默断口压缩与去重后 `< 2` 零空 Tab 门控。由 `node scripts/dev/fixtures.mjs --domain timeline-mainline`、`--domain static-analyzer`、`--domain visual-layout-v2` 正反验证通过。
- [x] C3: `kit/skills/lib/visual-render-svg.mjs`、`visual-render-client-camera.mjs`、`visual-render-client-diagrams.mjs`、`visual-render-client.mjs` 与 `visual-render-assets.mjs` 实现首屏可读相机聚焦与诚实窗口范围提示：`cOf('timeline')` 具备未测尺寸兜底（`rw = r && r.width > 40 ? r.width : 1120`）、2-3 张卡窄画布 `sc <= 1.25` 水平居中防过度放大与宽画布右对齐聚焦最新约 6-8 张卡片（桌面 `1280x800` 实测渲染标题字号 `>= 12px`、移动端 `390x844` `>= 11px` 且零裁剪），点「适配全图」（`0`）可查看全局；`syncHl()` 在 `timeline` 无悬停/选中时于 `#route-status-text` 展示 `d.sum` 与 `title`，其余全部视图与状态分支清空 `title` 杜绝 `timeline <-> architecture <-> brief` 跨页残留；Inspector 诚实展示主线总数/省略数与合并提交说明；浅/深色与 `1280x800`/`390x844` 零重叠零横向溢出，与 Slice E4 上下文导览联动正常，且 4 功能全 10 图 `architecture-map <= 90 KB`、`Living Visual Brief <= 180 KB`。由 `node scripts/dev/fixtures.mjs --domain timeline-mainline`（含真 Chrome CDP 实测）、`--domain s3-visual`、`--domain studio-ux`、`--domain visual-walkthrough-sync` 验证通过。
- [x] C4: 在 `scripts/dev/injections-data-timeline-mainline.mjs` (new) 新增精确编号 `I1271..I1273` 故障注入用例（分别覆盖绕过 `--first-parent` 拓扑过滤、恢复静默截断丢版本标签、破坏首屏可读相机聚焦），并同步更新 `scripts/dev/injections-data-deentropy-visual-freshness.mjs` 中 `I1201` 路径指向 `static-analyzer-git.mjs`；执行 `node scripts/dev/verify-injections.mjs --only I1271,I1272,I1273,I1201,I1202` 与 `node scripts/dev/verify-injections.mjs --jobs 4` 全部被捕获拦截，且严禁修改并行 Slice E5 与 Slice E6 归属文件。
- [x] C5: 全部新增与修改的 `.mjs` 文件均满足 `<= 800` 行、`SCC = 0`、零第三方依赖、零 emoji 与 `arch-rules` 单向依赖边界；同步 `.agents/skills/`（`node scripts/equip.mjs . --check`）、`docs/architecture-map.html` 与 `docs/TDD.md`。
- [x] C6: 全仓质量与性能门禁全绿：`node scripts/dev/preflight.mjs`、`node scripts/dev/bench.mjs`（不突破任何性能预算）、`node scripts/review.mjs .`、`node scripts/compose-agents.mjs . --check` 与 `node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 均退出码 `0`。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新建 `scripts/dev/fixtures-timeline-mainline.mjs` 与 `scripts/dev/injections-data-timeline-mainline.mjs`（`I1271..I1273`）复现 3 项根因与跨页/窄画布边界（Red） | `node scripts/dev/fixtures.mjs --domain timeline-mainline` 必须红 | SPEC 获批 |
| 2 | 抽离 `kit/skills/lib/static-analyzer-git.mjs`（导出 `MAX_COCHANGE_COMMIT_FILES`、零回引）并改造 `kit/skills/lib/static-analyzer.mjs`（`--first-parent`、`%cI`、剥离标签 SHA、哨兵行截断、v4 缓存与 `headSha`+`scanLimit` 热复用、保 `I1202`），同步 `injections-data-deentropy-visual-freshness.mjs`（`I1201`）与 `fixtures-multistack-scale.mjs` | `node scripts/dev/fixtures.mjs --domain multistack-scale` 与 `--domain static-analyzer` 绿 | 步骤 1 |
| 3 | 改造 `kit/skills/lib/static-evidence.mjs`（同 SHA 去重 + 真实 `stats`）、删 `kit/skills/lib/visual-layout.mjs` 静默截断、升级 `kit/skills/lib/visual-layout-charts.mjs`（保标签有界窗口 + `maxEvents >= 2` 守卫 + 紧凑高度） | `node scripts/dev/fixtures.mjs --domain visual-layout-v2` 绿 | 步骤 2 |
| 4 | 改造 `visual-render-svg.mjs`、`visual-render-client-camera.mjs`（`rw` 护栏 + 窄画布 `sc <= 1.25` 居中 + 宽画布右对齐）、`visual-render-client-diagrams.mjs`、`visual-render-client.mjs`（`syncHl` 全分支清零 `title`）、`visual-render-assets.mjs` | `node scripts/dev/fixtures.mjs --domain timeline-mainline`（含 Chrome CDP 实测）、`--domain s3-visual`、`--domain studio-ux`、`--domain visual-walkthrough-sync` 全绿 | 步骤 3 |
| 5 | 同步 `.agents/skills/`、`docs/architecture-map.html`、`docs/TDD.md`，运行定向与全量故障注入、性能基准与门禁 | `node scripts/dev/verify-injections.mjs --only I1271,I1272,I1273,I1201,I1202`、`node scripts/dev/verify-injections.mjs --jobs 4`、`node scripts/dev/bench.mjs`、`node scripts/dev/preflight.mjs`、`node scripts/equip.mjs . --check`、`node scripts/review.mjs .` 与 `govern-audit.mjs audit .` 全绿 | 步骤 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| `static-analyzer.mjs` 或 `visual-layout.mjs` 超过 800 行红线或引入循环依赖 | 现存行数分别为 780L 与 781L，抽离若回引会形成环 | 抽离 Git 历史采集至零回引叶模块 `static-analyzer-git.mjs`（定义导出 `MAX_COCHANGE_COMMIT_FILES` 由 `static-analyzer.mjs` 转发），并删 `visual-layout.mjs` 静默截断，实跑 `edit-gate.mjs` 核验行限与 `SCC = 0` |
| 破坏历史故障注入锚点（`I1001` / `I1012` / `I1201` / `I1202`）或单提交负例断言 | 抽离 `parseGitHistoryOutputs` 未同步 `I1201` 目标路径，或改动 `needGitMetaWrite`/`QUIET_GAP_RATIO = 4` | 同步 `injections-data-deentropy-visual-freshness.mjs` `I1201` 路径、保留其余锚点原样，去重后按 `events.length >= 2` 门控并跑定向及全量 `verify-injections.mjs` |
| `#route-status-text` `title` 跨页残留或窄画布/未测舞台视口异常 | 仅在 `timeline` 设 `title` 未在其他分支清理，或 `r.width === 0` 触发窄屏分支 | `syncHl()` 非 `d.sum` 分支一律 `removeAttribute('title')`；`cOf('timeline')` 增加 `rw` 护栏与窄画布 `sc <= 1.25` 居中并纳入 CDP 回归 |
| 离线 HTML 体积突破 `90 KB` / `180 KB` 红线 | 客户端脚本或 JSON 字段冗余膨胀 | 沿用短键名（`sum`/`tot`/`om`/`md`/`sub`）复用既有 `#route-status-text` 与 Inspector 槽位，不新增冗余 DOM |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（全部 C1–C6 已落实并通过全量验证）
- **待拍板事项**：无
- **下一步第一件事**：完成 `flow.mjs finalize` 成对归档、提交后跑全量 `merge-gate.mjs` 与 `flow.mjs verify` / `submit` 提审。

## 澄清与补充记录

- 已确认（Round 1 Critique 修订吸收）：同步 `I1201` 至 `static-analyzer-git.mjs`、保留 `I1202` 与零回引 `MAX_COCHANGE_COMMIT_FILES`；`syncHl()` 全分支清空 `#route-status-text` `title` 并补跨页零残留断言；`cOf('timeline')` 补 `rw` 未测尺寸护栏与窄画布 `sc <= 1.25` 居中防过度放大；补哨兵行截断、热缓存 `scanLimit` 校验、`buildEmptyAnalysis` 空 `mainline`、`maxEvents >= 2` 守卫、`M === 0` 文案去零与 `I1271..I1273` 精确编号。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `PRD`/`SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：
  - `node scripts/dev/fixtures.mjs --domain timeline-mainline --profile --check-budget`：3/3 PASS（含真 Chrome CDP 多视口浅/深色、窄画布居中、跨页 `st.title` 零残留、zoom-fit 与 E4 导览联动）。
  - `node scripts/dev/fixtures.mjs --domain static-analyzer / multistack-scale / visual-layout-v2 / s3-visual / studio-ux / deentropy-visual-freshness / visual-walkthrough-sync`：全部 PASS（4 功能全 10 图 `architecture-map <= 90 KB`、`Living Visual Brief <= 180 KB`）。
  - 本仓 `docs/architecture-map.html` 真 Chrome CDP 实测：32 节点含全部 18 个版本标签、0 条 `Merge branch 'main' into ...` 噪声、HUD 文案「主线共 170 条 · 展示 18 个版本标签 + 最近 14 条，已省略早期 138 条」、桌面 `1280x800` 渲染标题字号 `13.04px`（浅/深色）、移动 `390x844` `11.43px`、切回 `architecture` 后 `st.title` 为空、0 横向溢出、0 pageerror。
  - `node scripts/dev/verify-injections.mjs --only I1271,I1272,I1273,I1201,I1202 --jobs 4`：5/5 全部捕获；`node scripts/dev/verify-injections.mjs --jobs 4`：622/622 全部捕获。
  - `preflight.mjs`（44/44，0 失败）、`gap-coverage.mjs`（22/22）、`bench.mjs`（全项 PASS）、`compose-agents.mjs . --check`、`equip.mjs . --check`（194 文件一致）、`review.mjs .`（0 缺）、`sync-toc.mjs --check`、`govern-audit.mjs audit .` 与全量 `merge-gate.mjs` 均退出码 0。
- **文档同步检查**：已同步 `.agents/skills/`（`equip.mjs .`）、`docs/architecture-map.html`（`verify-tools.mjs render .`）、`docs/TDD.md`、SPEC `## 实现说明` 与 Todo 勾选记录。
- **遗留问题**：无。
