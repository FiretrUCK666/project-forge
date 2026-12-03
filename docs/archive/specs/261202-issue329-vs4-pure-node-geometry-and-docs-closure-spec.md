---
kind: spec
title: VS-4 纯 Node 确定性几何门禁、多生态压测与全量文档套件收口
status: implemented
tier: L3
created: 2026-12-03
updated: 2026-12-03
issue: 329
pr: null
branch: feat/vs4-pure-node-geometry-and-docs-closure
owner: planner-vs-e15
owner_account: null
planned_at: 48496022d85b068306d062e8f642f9f2c83e33b5
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-vs-e15-r4, round=1, sha=50b389a08f4f, summary=R4复审通过：纯Node7项几何门禁、多生态/500节点压测、文档套件收口与C8盲测解耦边界完整，0 Must Fix)"
related_prd: ../../prd/261202-visual-studio-and-human-confirm-gate-prd.md
related_todo: ../todo/261202-issue329-vs4-pure-node-geometry-and-docs-closure-todo.md
high_risk_paths: [kit/, AGENTS.md, SKILL.md, scripts/dev/preflight.mjs]
task_id: vs4-pure-node-geometry-and-docs-closure
scope_files: [kit/skills/lib/visual/geometry.mjs, kit/skills/lib/visual/index.mjs, kit/skills/dev-verify-tools/scripts/verify-tools.mjs, kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs, kit/skills/dev-verify-tools/SKILL.md, scripts/dev/fixtures-visual-geometry-scale.mjs, scripts/dev/fixtures.mjs, docs/feature-map.json, docs/TDD.md, AGENTS.md, SKILL.md, README.md, README.en.md]
depends_on: [vs1-human-confirm-gate-and-lazy-boundary, vs2-ten-diagram-extractors-and-viewmodel, vs3-spatial-studio-layout-and-ui]
---

# VS-4 纯 Node 确定性几何门禁、多生态压测与全量文档套件收口 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（纯 Node 7 项几何门禁、`--verify-geometry` CLI 契约、多语言/零清单/500 节点大仓压测与全仓文档/套件/真包 E2E 收口；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-03` / `2026-12-03` |
| 分支 / Issue / PR | `feat/vs4-pure-node-geometry-and-docs-closure` / #329 / 未关联 |
| 负责人 / 内审状态 | planner-vs-e15 / `passed` |
| 规划态 | `plan_mode: autonomous`（前置依赖 VS-1、VS-2、VS-3，认领总控 PRD `C7` 与 `C8` 支线 E2E 前置验真） |
| 关联 PRD / Todo | `docs/prd/261202-visual-studio-and-human-confirm-gate-prd.md` / `docs/archive/todo/261202-issue329-vs4-pure-node-geometry-and-docs-closure-todo.md` |

- **变更一句话**：落地零 Chrome CDP 的纯 Node 7 项确定性几何门禁 `kit/skills/lib/visual/geometry.mjs (new)` 并暴露 `verify-tools.mjs render --verify-geometry`，补齐跨语言、无 `feature-map` 小仓与 500 节点大仓双向压测，全量对齐 `docs/feature-map.json`、`AGENTS.md`、双语 `README`、`SKILL.md`、套件镜像、`0ms` 冷启动基准与分支 `git archive` 真包 E2E。

## 系统变更全景

```mermaid
flowchart LR
  Lay["十图纯函数布局"] --> Geo["纯Node七项几何"]
  Geo --> Cli["render校验开关"]
  Scale["多语与500点压测"] --> Geo
  Docs["全仓文档套件对齐"] --> E2E["真包E2E收口"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/visual/geometry.mjs (new)`、`kit/skills/lib/visual/index.mjs (new)` | 新增 / 修改 | 纯 Node 7 项确定性几何不变量校验器（`NODE_OVERLAP`、`OUT_OF_BOUNDS`、`EDGE_CROSSES_BOX`、`EMPTY_ACTIVE_DIAGRAM`、`LABEL_OVERLAP_BOX`、`TEXT_OVERFLOW_BOX`、`TEXT_TRUNCATED`），零浏览器依赖，覆盖全部 10 种镜头 |
| `kit/skills/dev-verify-tools/scripts/verify-tools.mjs`、`verify-tools-render.mjs`、`kit/skills/dev-verify-tools/SKILL.md` | 修改 | 新增 `--verify-geometry` 开关并同步 `VERIFY_TOOLS_COMMAND_SPEC` 与技能文档，通过 `preflight-command-spec.mjs` 全检 |
| `scripts/dev/fixtures-visual-geometry-scale.mjs (new)`、`scripts/dev/fixtures.mjs` | 新增 / 修改 | 7 项几何违例正反断言、8 生态跨语言证据、无 `feature-map` 小仓与 500 节点大仓压测夹具 |
| `docs/feature-map.json`、`docs/TDD.md`、`AGENTS.md`、`SKILL.md`、`README.md`、`README.en.md` | 修改 | 全量登记 19 个 `kit/skills/lib/visual/*.mjs` 模块（0 僵尸 0 盲区），同步双语 README、契约与套件镜像 |

## 一、背景与边界声明

- **要改什么**：完成 10 镜头可视化与强制人工确认演进的最后收口切片（`C7` 及 `C8` 的分支真包 E2E 前置验证）：用纯 Node 确定性几何校验彻底取代宿主机 Chrome CDP，以跨语言与 500 节点大仓压测锁死工程品质，并完成全仓文档、功能地图、契约与分发包对齐。
- **不改什么**：不在生产渲染默认路径中自动跑 `geometry.mjs (new)`（仅 `--verify-geometry` 与 `fixtures` 调用）；不触碰 `docs/prd/261201-nextgen-control-plane-prd.md`、`docs/archive/` 与 `docs/release-notes/`。
- **本期不做**：不提前勾选总控 PRD `C8`（总控 `C8` 须待 VS-1..VS-4 全合入主干后，基于清洁 `git archive` 导出包执行 Round 5 三仓端到端盲测后由总控收口勾选）。
- **复用既有模块**：`kit/skills/lib/markdown-scan.mjs`（`displayWidth`）、VS-3 `kit/skills/lib/visual/layout.mjs (new)`、`scripts/dev/bench.mjs`、`scripts/dev/e2e-zip-harness.mjs`、`scripts/sync-toc.mjs`、`scripts/equip.mjs`、`scripts/compose-agents.mjs`。
- **架构基线关系**：严格遵循 `docs/TDD.md`、`core -> visual = 0`、`static-entry-import = 0`、`tracked HTML = 0`、`SCC = 0`、`Plumbing -> Porcelain = 0`、`<= 800L/file`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **纯 Node 7 项确定性几何门禁（`kit/skills/lib/visual/geometry.mjs (new)`，~400L）**：
   - 导出 `verifyVisualLayoutGeometry(layoutResult)`，基于 `layout.mjs (new)` 产出的确定性边界框、折线段与经 `displayWidth` 计算的文本宽度执行 7 项断言，返回 `{ ok, checkedDiagrams, violations: Array<{ diagramId, code, elementId, message }> }`：
     1. `NODE_OVERLAP`：同图内任意两个非容器节点边界框相交面积 `> 0`；
     2. `OUT_OF_BOUNDS`：任意节点、标签或边锚点越出画布 `[0, width] x [0, height]`；
     3. `EDGE_CROSSES_BOX`：正交折线段穿过非起止节点边界框内部；
     4. `EMPTY_ACTIVE_DIAGRAM`：已声明 `active: true` 的镜头不含任何可渲染节点或事件；
     5. `LABEL_OVERLAP_BOX`：边标签矩形压盖节点框或其他边标签框；
     6. `TEXT_OVERFLOW_BOX`：单行文本经 `displayWidth` 换算像素宽超出所属节点/表头内边距可用宽；
     7. `TEXT_TRUNCATED`：关键标题/状态字段发生异常截断丢失语义且未附完整 `tooltip`/`title`。
2. **`verify-tools.mjs render --verify-geometry` 契约接入**：
   - `kit/skills/dev-verify-tools/scripts/verify-tools.mjs` 在 `VERIFY_TOOLS_COMMAND_SPEC` 的 `booleanFlags` 与帮助文本中登记 `verify-geometry`；同步更新 `kit/skills/dev-verify-tools/SKILL.md`；
   - `kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs` 仅在传入 `--verify-geometry` 时调用懒加载门面 `verifyVisualLayoutGeometry`，发现违例时返回结构化 JSON 与非零退出码（`EXIT.FACT`）。
3. **跨语言、零清单与 500 节点大仓双向压测（`scripts/dev/fixtures-visual-geometry-scale.mjs (new)`）**：
   - 7 项几何不变量正反断言（正常 10 图全过；逐项构造重叠节点、越界框、穿模边、空活跃图、标签压盖、文本溢出、异常截断 7 类负样本必抓红）；
   - 跨 8 种生态真实语法样本夹具（Node ESM、Python、Rust、Go GORM/struct、Java、SQL DDL、Prisma、Monorepo + 多平台 CI 流水线清单 + 多阶段 `Dockerfile` + 实测 `telemetrySpans`），验证 10 镜头按证据全激活且 7 项几何 0 违例；
   - 无 `docs/feature-map.json` 小仓（验证首屏非空、自动合成模块图与 `blueprint` 优先）；
   - 500 节点合成大仓压测（验证有界裁剪生效、渲染耗时稳定、HTML 体积 `< 320 KB` 且 7 项几何 0 违例）。
4. **全仓文档、功能地图与分发一致性收口**：
   - 更新 `docs/feature-map.json` 完整映射全部 19 个 `kit/skills/lib/visual/*.mjs` 模块与验证工具（`verify-tools.mjs audit .` 0 zombies / 0 blindSpots / 0 stale）；
   - 同步 `docs/TDD.md`（去除过渡态 `(new)` 标记与旧平铺模块过渡说明，使 TDD 100% 反映现行已落地基线）、`AGENTS.md`（`compose-agents.mjs . --check`）、`SKILL.md`、双语 `README.md` / `README.en.md`（`sync-toc.mjs README.md README.en.md --check`，**全部产物层文档严格采用平台中性措辞，严禁出现任何 `FORBIDDEN_PLATFORM_RE` 命中词以 100% 通过 `checkPlatformLock`**）、`.agents/skills/`（`equip.mjs . --check`）；
   - 实跑 `bench.mjs` 验证核心 CLI 冷启动 `0ms` 回归，实跑 `e2e-zip-harness.mjs` 与 `git archive` 导出包 `preflight --package` 完成 `C8` 分支前置真包实证。

### 贴顶生产文件（`>= 750L`）防爆 800 行预算表（`main @ 4849602` 实测）

| 触达的贴顶文件 | 真实当前行数 | 防爆策略 | 目标行数 |
| --- | --- | --- | --- |
| `kit/skills/dev-verify-tools/scripts/verify-tools.mjs` | 764L | 仅在 `VERIFY_TOOLS_COMMAND_SPEC` 追加 1 个 booleanFlag `'verify-geometry'` 与 1 行帮助项，逻辑全在 `verify-tools-render.mjs`（114L） | `<= 772L` |

### 关键技术决策表（零未决）

| 决策 | kind | 结论 | 依据 |
| --- | --- | --- | --- |
| 纯 Node 7 项确定性几何门禁零 Chrome 依赖 | technical | 仅基于 `layout.mjs (new)` 确定性几何数据与 `displayWidth` 校验，不启动任何浏览器进程 | 彻底根治旧版宿主机 Chrome CDP 抖动与环境不可用问题；见 `visual-studio-10-diagram-forensic-blueprint.md` |
| 分支真包 E2E 前置与合入后总控 `C8` 解耦 | technical | VS-4 合入前验真分支 `git archive` 真包 E2E；Round 5 三仓盲测待 VS-1..VS-4 全合入主干后在总控层执行并勾选 `C8` | 落实总控 PRD 已决 `C8` 验收流，消除合入前勾选死锁，沿用 Wave D 经 Critic 验证的成熟模式 |

### 数据与状态变更

- `docs/feature-map.json` 补全 19 个 `kit/skills/lib/visual/*.mjs` 模块登记；无持久化仓外状态 Schema 变更。

### 异常、回退与安全边界

- `--verify-geometry` 为纯只读校验开关，不修改任何仓库文件或仓外状态；未传该参数时生产渲染零额外计算开销。

### 实现顺序

1. 新增 `scripts/dev/fixtures-visual-geometry-scale.mjs (new)` 编写 7 项几何不变量正反用例、8 生态跨语言、零 `feature-map` 小仓与 500 节点大仓压测 Red 用例。
2. 实现 `kit/skills/lib/visual/geometry.mjs (new)` 并接入 `index.mjs (new)`、`verify-tools-render.mjs`、`verify-tools.mjs` 与 `kit/skills/dev-verify-tools/SKILL.md`。
3. 同步更新 `docs/feature-map.json`、`docs/TDD.md`、`AGENTS.md`、`SKILL.md`、`README.md`、`README.en.md`。
4. 执行 `equip.mjs .`、`compose-agents.mjs .`、`sync-toc.mjs --check`，跑通全套仓库门禁、`bench.mjs` 0ms 回归实证、`e2e-zip-harness.mjs` 与 `git archive` 真包 `preflight --package`。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 纯 Node 7 项确定性几何校验（已选） | 对布局纯输出执行精确几何与文本宽度断言 | 零环境依赖、毫秒级确定性、100% 可复现 | 永不回退到依赖宿主机浏览器 |
| 恢复 `cdp-helper.mjs` 驱动宿主机浏览器截屏测重叠 | 启动无头浏览器渲染再取 DOM rect | CI 跨平台极易因缺浏览器或字体差异抖动 | 永不采纳 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/visual/geometry.mjs (new)`、`kit/skills/lib/visual/index.mjs (new)` | 新增 / 修改 | 纯 Node 7 项确定性几何不变量校验器 | `verify-tools render --verify-geometry` 与测试矩阵 |
| `kit/skills/dev-verify-tools/scripts/{verify-tools,verify-tools-render}.mjs`、`kit/skills/dev-verify-tools/SKILL.md` | 修改 | 暴露并登记 `--verify-geometry` | `dev-verify-tools` CLI 与 `CommandSpec` |
| `scripts/dev/fixtures-visual-geometry-scale.mjs (new)`、`scripts/dev/fixtures.mjs` | 新增 / 修改 | 7 项几何正反断言、跨语言、零清单与 500 节点大仓压测 | 全仓回归测试矩阵 |
| `docs/feature-map.json`、`docs/TDD.md`、`AGENTS.md`、`SKILL.md`、`README.md`、`README.en.md` | 修改 | 全量同步 19 模块映射、架构现行文档与双语 README | 维护者、外部安装用户与全仓巡检 |

- **对外可见的变化**：`verify-tools.mjs render` 新增 `--verify-geometry` 确定性几何自检参数；双语 `README` 与 `docs/TDD.md` 反映 10 镜头 Spatial Studio 与强制人类确认门禁现行能力。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .`、`node scripts/compose-agents.mjs .`、`node scripts/sync-toc.mjs README.md README.en.md --check`。

## 五、冻结的验收标准

<!-- criteria:start -->
- [x] C1: 纯 Node 7 项确定性几何门禁落地（对应总控 PRD `C7`）：`kit/skills/lib/visual/geometry.mjs (new)`（`< 500L`、零浏览器依赖）准确检测全部 7 项违例（`NODE_OVERLAP`/`OUT_OF_BOUNDS`/`EDGE_CROSSES_BOX`/`EMPTY_ACTIVE_DIAGRAM`/`LABEL_OVERLAP_BOX`/`TEXT_OVERFLOW_BOX`/`TEXT_TRUNCATED`），`verify-tools.mjs render --verify-geometry` 通过 `preflight-command-spec.mjs` 全检且对本仓全 10 图输出 0 违例。
- [x] C2: 跨语言、零清单与 500 节点大仓双向压测全绿（对应总控 PRD `C7`）：`scripts/dev/fixtures-visual-geometry-scale.mjs (new)` 通过 7 项几何正反用例、8 生态跨语言全 10 镜头激活、零 `docs/feature-map.json` 小仓首屏非空与 500 节点大仓有界裁剪压测（HTML `< 320 KB` 且 0 几何违例）。
- [x] C3: 全仓文档、功能地图、套件同步、0ms 基准与分支真包 E2E 收口（对应总控 PRD `C7` 与 `C8` 前置条件）：`docs/feature-map.json` 零僵尸零盲区、`docs/TDD.md`/`AGENTS.md`/`SKILL.md`/`README.md`/`README.en.md` 全对齐，运行 `equip.mjs . --check`、`compose-agents.mjs . --check`、`sync-toc.mjs --check`、`preflight.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`bench.mjs`（核心 CLI 冷启动 `0ms` 回归）、`review.mjs .`（0 缺项）、`govern-audit.mjs audit .`、`verify-injections.mjs --jobs 4`、`eval-routing-refusal.mjs`、`e2e-zip-harness.mjs` 与 `git archive` 真包 `preflight --package` 全绿，具备全切片合入后执行总控 PRD `C8` Round 5 三仓端到端盲测的全部前置条件。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert <merge-sha>` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`。
- **高风险路径**：`kit/`、`AGENTS.md`、`SKILL.md`、`scripts/dev/preflight.mjs`。
- **故障注入预演**：独立审查须逐项在布局输出中注入 7 类几何缺陷（节点重叠、越界、边穿框、空活跃图、标签压框、文本溢出、文本截断），验证 `geometry.mjs (new)` 7/7 准确抓红；并跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- 已确认（Plan Critic R1 闭环修订）：纯 Node 7 项几何不变量、`C8` 合入后三仓盲测解耦及产物层文档（`README*.md`/`SKILL.md`）严守 `checkPlatformLock` 平台中性均已拍板，无未决事项。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：
  1. 新增纯 Node 7 项确定性几何门禁 `kit/skills/lib/visual/geometry.mjs`（423L，零浏览器依赖，单源复用 `router.mjs:measureTextPx` 与 `markdown-scan.mjs:displayWidth`，覆盖全 10 镜头 + 多链 `sequence` + `churn-hotspots`），经 `visual/index.mjs` 重导出并在 `verify-tools.mjs`（765L）、`verify-tools-render.mjs`、`exit-codes.mjs`（登记 `BLOCKED_VISUAL_GEOMETRY` 归 `EXIT.FACT`）与 `kit/skills/dev-verify-tools/SKILL.md` 接入按需懒加载 `--verify-geometry`（默认生产渲染零额外开销）。
  2. 新增 `scripts/dev/fixtures-visual-geometry-scale.mjs`（5 组双向断言）：覆盖 7 类几何违例正反检测、8 生态跨语言全 10 镜头激活、零 `docs/feature-map.json` 小仓零配置与 `blueprint` 优先、500 节点合成大仓压测（HTML `< 320 KB`、0 几何违例、`truncated/coverage` 诚实标注）及本仓真实 CLI `--verify-geometry` 实证。
  3. 同步更新 `docs/feature-map.json`（全量补齐 19 个 `kit/skills/lib/visual/*.mjs` 模块，0 僵尸 / 0 盲区 / 0 断锚）、`docs/TDD.md`、`SKILL.md`（13,127 B `<= 13,824 B`）、`README.md` / `README.en.md`（`sync-toc --check` 与 `checkPlatformLock` 零禁词全过）、`AGENTS.md`（19,421 B `<= 19,500 B`）及 `.agents/skills/` 字节一致镜像。
- **与草案的差异**：
  1. **用户本轮显式拍板授权移除 `docs/TDD.md` 35KB 字节上限锁**：经用户明确指令「TDD不应该有门禁锁住它的字节数，因为大型项目远远超过 35 KB」，在 `scripts/dev/fixtures-cross-layer-guards.mjs` 精准移除旧 `tddBytes >= 35 * 1024` 字节硬锁，改为 `docs/TDD.md` 结构完整性断言（目录 / `arch-rules` / `Feature Map`），同时完整保留 `fixtures-doc-contract-parity.mjs` 的 `<= 2,500 B` 单行文字墙检查、`verify-tools audit` 零断锚与 `AGENTS.md <= 30KB` 预算门禁。
  2. **几何实测驱动的两处根因修复（未放宽门禁）**：① 本仓实跑 `--verify-geometry` 捕获 `churn-hotspots` 长文件路径超 360px 溢框，根治于 `kit/skills/lib/visual/layout-charts.mjs`（`wrapVisualText` 折行 + 动态行高）与 `kit/skills/lib/visual/render-svg.mjs`（`buildChurnSvg` 多行渲染）；② 500 节点大仓压测暴露 `kit/skills/lib/visual/viewmodel.mjs` 未透传 `archDiagram.truncated`，补齐 `buildDependencyGraphView` 有界截断消费与 `truncated`/`totalNodes`/`coverage` 诚实标注。
- **关联同步文件**：`.agents/skills/`（经 `node scripts/equip.mjs .` 全量同步）、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/visual/{geometry,index,layout-charts,render-svg,viewmodel}.mjs`、`kit/skills/dev-verify-tools/{SKILL.md,scripts/verify-tools.mjs,scripts/verify-tools-render.mjs}`、`scripts/dev/{fixtures-visual-geometry-scale,fixtures-cross-layer-guards}.mjs`、`docs/{feature-map.json,TDD.md}`、`SKILL.md`、`README.md`、`README.en.md`。
