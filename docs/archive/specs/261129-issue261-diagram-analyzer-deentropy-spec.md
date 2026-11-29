---
kind: spec
title: 静态分析、10类图质量与verify-tools盲区口径单源根治
status: implemented
tier: L3
created: 2026-11-29
updated: 2026-11-29
issue: 261
pr: null
branch: feat/diagram-analyzer-deentropy
owner: plan-slice-a-diagrams
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-slice-a-r2, round=1, sha=fffaff1b87d3)"
related_prd: null
related_todo: ../todo/261129-issue261-diagram-analyzer-deentropy-todo.md
high_risk_paths: [kit/skills/lib/static-analyzer.mjs, kit/skills/lib/static-evidence.mjs, kit/skills/lib/static-evidence-erd.mjs, kit/skills/lib/visual-router.mjs, kit/skills/lib/visual-layout-diagrams.mjs, kit/skills/lib/visual-layout-charts.mjs, kit/skills/lib/visual-layout.mjs, kit/skills/lib/static-gates-comment-hygiene.mjs, kit/skills/lib/static-gates.mjs, kit/skills/lib/feature-map-graph.mjs, kit/skills/dev-explore/scripts/repo-map.mjs, kit/skills/dev-explore/scripts/repo-map-helpers.mjs, kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs]
---

# 静态分析、10类图质量与verify-tools盲区口径单源根治 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块高风险底层静态分析与视觉布局引擎改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / Issue / PR | `feat/diagram-analyzer-deentropy` / #261 / 未关联 |
| 负责人 / 内审状态 | plan-slice-a-diagrams / `passed` |
| 规划态 | `autonomous`（本切片 8 项范围与 R1 复审修正边界均已拍板定案，待拍板事项：无） |
| 关联 PRD / Todo | 无（独立正交切片 A） / `docs/archive/todo/261129-issue261-diagram-analyzer-deentropy-todo.md` |

- **变更一句话**：单源消除静态分析、10 类图证据/布局与 `verify-tools` 盲区核查中的 7 类结构性失真（`.agents/` 与 `__mocks__/` 污染、测试文件作时序根、ERD 表名与类名断裂、长路径 mid-word 断行与单字符孤行、`dataflow` 穿盒、`workflow` 丢弃 `featureMap.flows` 真实链路、`TEST_FILE_RE` 误收规格文档、`sync` 与 `audit` 上限口径分裂），严守 L3 共享单源、500 节点 `< 1000ms` 预算、`<= 800L` 与零第三方依赖。

## 系统变更全景

```mermaid
flowchart LR
  Scan["静态扫描过滤"] --> Ev["多图证据抽取"]
  Ev --> Lay["布局与正交路由"]
  Lay --> Geo["几何零违例门禁"]
  Scan --> Map["L3单源聚类"]
  Map --> Aud["盲区同构核查"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/static-analyzer.mjs` | 改造 | 同步与异步扫描及缓存合并口单源排除 `isToolOwnedPath` 与 `__mocks__/` |
| `kit/skills/lib/static-evidence.mjs` | 改造 | `extractSequenceEvidence` 与 `buildWorkflowDiagram` 接入 `isTestFixturePath` |
| `kit/skills/lib/static-evidence-erd.mjs` | 改造 | 抽取多装饰器表名与双候选单复数归并，统一 `tableName -> entityName` |
| `kit/skills/lib/visual-router.mjs` | 改造 | 路径自然断词、防孤行护栏、无环边合并、`maxGridCells<=8192` 与 O(1) 预索引通道 |
| `kit/skills/lib/visual-layout-diagrams.mjs` | 改造 | `erd`/`class`/`sequence` 盒宽取整改 `Math.ceil` 消除亚像素孤行折断 |
| `kit/skills/lib/visual-layout-charts.mjs` | 改造 | `lifecycle`/`dataflow`/`waterfall` 盒宽改 `Math.ceil` 并透传 `dataflow` 通道参数 |
| `kit/skills/lib/visual-layout.mjs` | 改造 | `layoutFlowDag` 尊重 `featureMap.flows[].steps` 无环合边与泳道归属 |
| `kit/skills/lib/static-gates-comment-hygiene.mjs` | 改造 | 拆分导出 `TEST_PATH_CORE_SOURCE`，重构 `TEST_FILE_RE` 完整分组排除规划文档 |
| `kit/skills/lib/static-gates.mjs` | 改造 | `UI_VISUAL_EXT_RE` 改用 `TEST_PATH_CORE_SOURCE` 消除嵌套 `.*` 负向前瞻回溯 |
| `kit/skills/lib/feature-map-graph.mjs` | 改造 | 下沉 `MAX_FEATURE_CLUSTERS`/`MAX_FEATURE_ENTRIES`/`resolveClusterForSource` 与同构集群选路单源 |
| `kit/skills/dev-explore/scripts/repo-map.mjs` | 改造 | `testFiles` 过滤叠加 `!DOC_OR_DATA_EXT_RE.test(f.name)` 并挂出不可枚举 `allCodeFiles` 与集群配额 |
| `kit/skills/dev-explore/scripts/repo-map-helpers.mjs` | 改造 | 复用 `feature-map-graph.mjs` 单源聚类原语并排除 `__init__.py` 伪业务流 |
| `kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs` | 改造 | 仅经 L3 `feature-map-graph.mjs` 复用同构集群配额与归属核查 `unmapped-entrypoint` |
| `scripts/dev/fixtures-diagram-deentropy.mjs (new)` | 新增 | 覆盖 C1–C7 正反双向断言、500 节点 `< 1000ms` 性能预算与多尺度图几何验证 |

## 一、背景与边界声明

- **要改什么**：根治静态分析、10 类图证据/布局与 `verify-tools` 盲区核查中的 7 类结构性失真（涉及 `kit/skills/lib/`、`kit/skills/dev-explore/` 与 `kit/skills/dev-verify-tools/` 共 13 个核心文件）：
  1. **静态分析排除单源化（`kit/skills/lib/static-analyzer.mjs:154-164,321-325,392-395`）**：当前仅滤 `COMMON_SKIP_DIRS`，未滤 `isToolOwnedPath(rel)` 与 `__mocks__/`，导致已装配 `.agents/skills/`（~198 文件）劫持目标仓 `tree`、`workflow`、`sequence`，且合并旧缓存时未清除历史残留键。
  2. **时序图与工作流回退测试过滤（`kit/skills/lib/static-evidence.mjs:101,250-262`）**：`extractSequenceEvidence` 漏调 `isTestFixturePath(n.id)`，导致低 `fanIn` 的 `*.test.ts` 胜出作时序链起点。
  3. **ERD 实体与外键表名统一映射（`kit/skills/lib/static-evidence-erd.mjs:27-217`）**：SQLAlchemy 以类名注册实体却以表名写外键（`ForeignKey("table.col")`）导致 `visual-layout-diagrams.mjs:231` 丢弃 0/9 外键；SQL 表与 `@Entity`/`@Table` 多装饰器模型未归并导致 `User`/`users` 等重复实体。
  4. **长路径自然折行、防单字符孤行与 `dataflow` 避障（`kit/skills/lib/visual-router.mjs:39-82,290-313,444-627`、`kit/skills/lib/visual-layout-diagrams.mjs:209,327,395`、`kit/skills/lib/visual-layout-charts.mjs:59,179,205,306`）**：`wrapTextToLines` 正则字符类未排除 `/_-.:` 导致长路径整串按字硬切；6 处 `Math.round` 宽度丢失 0.08–0.49px 触发 `TooltipContext.ts`+`x` / `git-worktree-env.mj`+`s` 孤行；`buildFallbackEnvelopeRoute` 漏传脱出上下文且 `maxGridAxis=64` 压缩掉多列 `dataflow` 行间走廊导致 `EDGE_CROSSES_BOX`。
  5. **`workflow` 尊重 `featureMap.flows` 真实链路（`kit/skills/lib/visual-layout.mjs:465-574,635-669`）**：`layoutFlowDag` 仅以 `f.dependsOn` 构边而忽略 `featureMap.flows[].steps` 相邻转移；未归属 `actor` 节点堆入首泳道；已有 `featureMap.features` 时仍注入文件级 `static-entry-chains` 覆盖真实域泳道。
  6. **`TEST_FILE_RE` 与 `UI_VISUAL_EXT_RE` 排除规划文档并防回溯（`kit/skills/lib/static-gates-comment-hygiene.mjs:17`、`kit/skills/lib/static-gates.mjs:55-58`、`kit/skills/dev-explore/scripts/repo-map.mjs:285`）**：`(?:^|\/)specs\/` 无文档扩展名与目录排斥导致 `docs/specs/*.md`、`docs/archive/specs/*.md` 被误判为测试文件写入 `testRefs`，且 `UI_VISUAL_EXT_RE` 拼接 `TEST_FILE_RE.source` 需避免嵌套 `.*` 负向前瞻。
  7. **`verify-tools sync` 与 `audit` 盲区口径下沉 L3 同构对齐（`kit/skills/lib/feature-map-graph.mjs`、`kit/skills/dev-explore/scripts/repo-map.mjs`、`kit/skills/dev-explore/scripts/repo-map-helpers.mjs:104-216,247-287`、`kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs:113-124`）**：`sync` 按聚类、TDD 表占位与 `'root'` 上限截断，`audit` 却无上限全量比对文件路径，导致刚跑完 `sync` 即误报 42–72 个 `unmapped-entrypoint`。
- **不改什么**：严守与切片 B（`gate-orchestration-evergreen-closure`）零源码文件冲突，不改 `kit/skills/dev-flow/`、`kit/skills/dev-review/`、`kit/skills/dev-govern/`、`kit/skills/dev-plan/`、`scripts/lib/claims.mjs`、`scripts/lib/protocol.mjs`、`AGENTS.md`、`docs/TDD.md`、`docs/feature-map.json`、`README.md`、`README.en.md`、`RELEASING.md`、`CONTRIBUTING.md`、`SKILL.md` 与 `scripts/dev/fixtures.mjs` 本体；不改变 `docs/feature-map.json` 与 `analysis-cache.json` Schema 版本。
- **本期不做**：不引入浏览器渲染依赖或第三方依赖；不改动 `kit/skills/lib/visual-render.mjs` 交互相机与主题样式；不清扫本仓既有的历史 `docs/feature-map.json` 归档 `testRefs`（归属切片 B 长青文档同步）。
- **复用既有模块**：直接复用 `kit/skills/lib/tool-owned.mjs`（`isToolOwnedPath`）、`kit/skills/lib/static-evidence.mjs`（`isTestFixturePath`）、`kit/skills/lib/feature-map-graph.mjs`（下沉并统一 `resolveClusterForSource` 与聚类配额单源）、`kit/skills/lib/visual-geometry-check.mjs`（`verifyDiagramGeometry`、`verifyMultiDiagramGeometry`）与 `kit/skills/lib/visual-router.mjs`（`measureTextPx`、`displayWidth`、`buildObstacleIndex`）。
- **架构基线关系**：严格遵循 `docs/TDD.md` L1–L4 单向依赖与 `arch-rules`（`kit/** -> scripts/dev/**`, `kit/** -> scripts/lib/**` 严禁越界）；`dev-verify-tools` 与 `dev-explore` 均仅向 L3 `kit/skills/lib/feature-map-graph.mjs` 单向导入，杜绝新增 L4 跨技能依赖；全部改动保持 `SCC = 0`、全仓 `.mjs <= 800` 行与零第三方依赖（依据：`docs/TDD.md`）。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **`kit/skills/lib/static-analyzer.mjs`**（现状 566 行）：
   - 从 `kit/skills/lib/tool-owned.mjs` 导入 `isToolOwnedPath`。
   - 新增单源导出辅助 `isStaticAnalysisExcludedPath(rel)`：归一路径后，若命中 `isToolOwnedPath(p)` 或 `/(?:^|\/)__mocks__(?:\/|$)/i.test(p)` 则返回 `true`（严格放行用户自定义扩展 `.agents/skills/<custom>/` 与 `.agents/forge-overlays/`）。
   - 在 `listFilesSync`（`:154-164`）与 `finalizeAnalysisGraph`（`:321-325`）统一接入 `!isStaticAnalysisExcludedPath(rel)`，同时过滤 `history.churn` 排除键；在 `:392-395` 合并旧缓存 `merged` 时同样按 `!isStaticAnalysisExcludedPath(k)` 过滤，确保旧 `analysis-cache.json` 中的 `.agents/` 与 `__mocks__/` 残留键随写入主动清除。
2. **`kit/skills/lib/static-evidence.mjs`**（现状 619 行）：
   - `extractSequenceEvidence`（`:250-262`）：构图 `adj` 时过滤 `isTestFixturePath(e.from) || isTestFixturePath(e.to)`，选起点 `starts` 时过滤 `!isTestFixturePath(n.id)`，禁止测试/夹具文件成为时序链起点或中间跳。
   - `buildWorkflowDiagram`（`:101`）：静态回退入口筛选叠加 `!isTestFixturePath(n.id)`。
3. **`kit/skills/lib/static-evidence-erd.mjs`**（现状 218 行）：
   - 显式表名登记 `registerTableAlias(tableName, entityName)`：`tableToEntity` 键统一 `.toLowerCase()`，屏蔽跨文件/SQL 大小写差异：
     - Python SQLAlchemy（`:153-163`）：抽取 `__tablename__\s*=\s*['"]([A-Za-z0-9_]+)['"]` 登记 `tableName.toLowerCase() -> ClassName`；
     - TS/JS TypeORM & Sequelize（`:118-126`）与 Java/Kotlin JPA（`:127-143`）：先捕获 `class <Name>` 之前的**完整连续装饰器/注解头块**（兼容 `@Entity\n@Table(name = "users")\npublic class User` 等多装饰器堆叠），在整块装饰器头中扫描全部 `@(?:Table|Entity)\s*\(([^)]*)\)` 提取 `name`/`tableName` 或首字符串参数登记映射；
     - Prisma（`:53-74`）：抽取 `@@map\s*\(\s*['"]([A-Za-z0-9_]+)['"]\s*\)` 登记映射。
   - 实体来源分层与升格：`addEntity(name, source, fields, { originKind = 'table' | 'model' })` 记录 `originKind`（ORM/Prisma 为 `'model'`，SQL DDL/Drizzle/ActiveRecord/Diesel 为 `'table'`）；若实体先前已按 `'table'` 注册而后续按 `'model'` 再次注册，自动将 `ent.originKind` 升格为 `'model'` 并合并去重字段。
   - 无损多候选词干函数 `singularizeCandidates(name)`：
     - 先将 `PascalCase`/`camelCase` 转小写 `snake_case`；
     - 查常见闭集不规则复数表（`people->person`, `children->child`, `indices->index`, `matrices->matrix`, `vertices->vertex`, `addresses->address`, `analyses->analysis`, `criteria->criterion`, `entries->entry`, `queries->query`, `taxonomies->taxonomy`）；
     - 常规规则：`(len > 3 && ies$)` 产 `[s.slice(0, -3) + 'y']`；`(?:ss|x|z|ch|sh)es$` 产 `[s.slice(0, -2)]`；单 `s` 结尾 `ses$`（如 `releases`/`responses`/`databases`/`cases`/`licenses`/`statuses`/`aliases`）**同时产出双候选** `[s.slice(0, -1), s.slice(0, -2)]` 防止切残 `-se` 名词；其余非 `ss`/`us`/`is` 结尾 `s$` 产 `[s.slice(0, -1)]`。
   - 返回前执行 `reconcileErdEntitiesAndRelations`：
     1. 实体归并：若某 `'table'` 实体命中显式 `tableToEntity.get(name.toLowerCase())`，或其 `singularizeCandidates(name)` 在全部 `'model'` 实体规范词干中**严格唯一命中单一** `'model'` 实体，则将其字段去重并入该 `'model'` 实体并移除重复 `'table'` 实体；命中 0 个或 `> 1` 个 `'model'` 时保持独立绝不误合并；
     2. 外键重映射：每条 `relations` 的 `from`/`to` 按「精确实体名 > 显式 `tableToEntity`（小写键） > 唯一 `singularizeCandidates` 命中规范实体」解析，去重并剔除自环（`from === to`）。
4. **`kit/skills/lib/visual-router.mjs`**（现状 648 行，严控修改后 `<= 760` 行）、**`kit/skills/lib/visual-layout-diagrams.mjs`**（现状 434 行）、**`kit/skills/lib/visual-layout-charts.mjs`**（现状 335 行）：
   - `wrapTextToLines`（`visual-router.mjs:39-82`）：
     - 修正 `:48` 分词正则，把 `/`, `-`, `_`, `.`, `:`, `·`, `：`, `、`, `，`, `。`, `；` 从非空白词体排除，使长路径在 `/`、`-`、`_` 后自然断词；
     - 防单字符孤行后处理（带短前驱保护与无空格拼接规则）：仅当 `lines.length >= 2` 且末行 `displayWidth(lastLine) <= 1` 时触发——先判断与前一行**无空格直接拼接**（当原文在该断点处无空白符，如 `TooltipContext.ts`+`x` -> `TooltipContext.tsx`、`git-worktree-env.mj`+`s` -> `git-worktree-env.mjs`；原文有空白边界才加 `' '`）后宽度是否 `<= maxPx + 1`，满足则回并消除亚像素误折；否则仅在 `displayWidth(prevLine) > 3` 时从 `prevLine` 末尾均衡移入 1–2 字符（或整段短扩展名）至 `lastLine`，确保两行均 `<= maxPx` 且绝不产生 1 字符孤行或空行。
   - 新增轻量无环合边辅助 `mergeAcyclicEdgePairs(primaryPairs, secondaryPairs)`（供 `visual-layout.mjs` 复用，避免推高 761 行的 `visual-layout.mjs`）：先保留全部去重非自环 `primaryPairs`，再逐条合入 `secondaryPairs`，合入 `[u, v]` 前以邻接表 BFS/DFS 检查 `v` 是否已可达 `u`（覆盖 1-hop、2-hop 及任意多跳环），可达即跳过。
   - 盒宽取整统一改 `Math.ceil`：`visual-layout-diagrams.mjs:209,327,395`（`erd`/`class`/`sequence`）与 `visual-layout-charts.mjs:59,179,306`（`lifecycle`/`dataflow`/`waterfall`）全部由 `Math.round` 改为 `Math.ceil`。
   - 避障正交路由性能与防穿盒双守卫（`visual-router.mjs:290-313,444-627`、`visual-layout-charts.mjs:205`）：
     - **`buildObstacleIndex` 一次性预索引通道**：构索引时以 $O(N \log N)$ 一次提取并排序无遮挡列间隙 `channelXs` 与行间隙 `channelYs`（及外包络边界），供 `escapeToPerimeter` 与 `buildFallbackEnvelopeRoute` 通过二分查找在 $O(\log N)$ / 常数次候选探查内定位紧邻脱出通道，彻底禁止每条边做 $O(N)$ 线性扫盒，确保 500 节点 / ~1000 边全链路 `< 1000ms`；
     - **`routeOrthogonalObstacleGrid` 2D 单元预算上限 `maxGridCells = 8192`**：在 `:530,537` 回退补传 `{ sEsc, dEsc, srcBox, dstBox }`；压缩网格坐标时先按单轴上限 `effAxis = Math.min(160, Math.max(maxGridAxis, boxes.length * 2 + 16))` 采样，若 `xs.length * ys.length > maxGridCells` 则按比例收紧较大轴（保留 `mandX`/`mandY`），使窄列 `dataflow` 获得 `ny = 128..160` 走廊精度（`nx * ny <= 4096`），同时方阵散点图自动收紧至 `~90x90` 杜绝 6.25 倍状态爆炸；`layoutDataflowDiagram`（`visual-layout-charts.mjs:205`）透传 `maxGridAxis: 128`；
     - **`buildFallbackEnvelopeRoute` 零盲穿兜底**：当垂直直连 `railY` 被障碍阻挡时，先经预索引紧邻列通道脱出至 `bounds.minX`/`bounds.maxX` 或无遮挡间隙再汇入 `railY`，消除 `EDGE_CROSSES_BOX`。
5. **`kit/skills/lib/visual-layout.mjs`**（现状 761 行，严守改动净增 `<= 25` 行保持 `<= 786` 行）：
   - `layoutFlowDag`（`:491-503`）：调用 `visual-router.mjs` 的 `mergeAcyclicEdgePairs(flowEdgePairs, depEdgePairs)`，以 `flowSummaries[].steps` 相邻步骤转移作主边、以 `features[].dependsOn` 作次边无环合入（消除 1-hop 与 2-hop/N-hop 传递反向环，确保 `kahnTopoSort` 严格按业务流分期）；当 `rawFlows.length > 0` 且存在未匹配任何 `actor` 或 `domain` 泳道的功能模块时，按需追加独立兜底泳道 `other`（`其他模块`）。
   - `synthesizeFeatureMapFromEvidence`（`:635-669`）：仅在 `!hasFeatures` 或 `evWf.source === 'feature-map'` 时合成 `flows`，当 `hasFeatures === true` 且 `evWf.source === 'entry-chains'` 时不覆写 `flows`。
6. **`kit/skills/lib/static-gates-comment-hygiene.mjs`**（现状 663 行）、**`kit/skills/lib/static-gates.mjs`**（现状 623 行）与 **`kit/skills/dev-explore/scripts/repo-map.mjs`**（现状 481 行）：
   - `static-gates-comment-hygiene.mjs:17`：拆分导出无锚定 7 分支核心模式串 `TEST_PATH_CORE_SOURCE`，并用完整括号分组与前导匹配重构 `TEST_FILE_RE`：
     `new RegExp('^(?!(?:\\.\\/)?(?:.*\\/)?docs\\/(?:specs?|prd|todo|archive)\\/|.*\\.(?:md|mdx|rst|txt|adoc)$)(?:.*(?:' + TEST_PATH_CORE_SOURCE + '))', 'i')`
     确保 `docs/specs/*.spec.md`、`docs/todo/*_test.txt`、`docs/archive/specs/*.md`、`tests/*.md` 全部返回 `false`，而 `packages/*/tests/*.ts`、`src/*.test.ts`、`test_*.py`、`spec/*_spec.rb`、`e2e/*.feature` 返回 `true`，`scripts/dev/fixtures-*.mjs` 与 `Contest.tsx` 返回 `false`。
   - `static-gates.mjs:55-58`：`UI_VISUAL_EXT_RE` 从 `static-gates-comment-hygiene.mjs` 导入 `TEST_PATH_CORE_SOURCE` 替代 `TEST_FILE_RE.source`，消除嵌套 `.*` 负向前瞻与 `^` 锚定冲突。
   - `repo-map.mjs:285`：`testFiles` 过滤增加 `!DOC_OR_DATA_EXT_RE.test(f.name)`，防止测试目录下 `.json`/`.md`/`.yml` 混入 `testRefs`。
7. **`kit/skills/lib/feature-map-graph.mjs`**（现状 655 行）、**`kit/skills/dev-explore/scripts/repo-map.mjs`**、**`kit/skills/dev-explore/scripts/repo-map-helpers.mjs`**（现状 497 行）与 **`kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs`**（现状 241 行）：
   - 下沉至 L3 `kit/skills/lib/feature-map-graph.mjs`（零 L4 跨技能耦合，`SCC = 0`）：
     - 导出单源配额常量 `MAX_FEATURE_CLUSTERS = 30`、`MAX_FEATURE_ENTRIES = 35`、`MAX_CLUSTER_ENTRYPOINTS = 10`；
     - 导出单源 `resolveClusterForSource(relPath, packages = [])`；
     - 导出单源 `selectFeatureClusters({ entrypoints, projectCodeFiles, packages, tddFeatureCount = 0, isExcludedFn })`：统一执行与 `buildFeatureMap` 100% 同构的聚类、排序（`entrypoints.length` 降序 -> `modules.length` 降序 -> `key` 升序）、TDD 占位扣减（`Math.max(0, Math.min(MAX_FEATURE_CLUSTERS, MAX_FEATURE_ENTRIES - tddFeatureCount))`）及 `'root'` 集群 `MAX_CLUSTER_ENTRYPOINTS` 截断，返回 `{ selectedClusters, selectedKeys, rootEntrypoints, omittedClusterCount }`。
   - `repo-map-helpers.mjs` 改为从 `kit/skills/lib/feature-map-graph.mjs` 导入 `resolveClusterForSource` 与 `selectFeatureClusters` 驱动 `buildFeatureMap`（删除重复私有助手）；`buildBusinessFlows`（`:250-260`）过滤 `/(?:^|\/)__init__\.py$/i`。
   - `repo-map.mjs:354-357` 在返回的 `map` 上挂出不可枚举只读属性 `allCodeFiles`（`projectCodeFiles.map((f) => f.rel)`）与 `featureClusterQuota`（由 `buildFeatureMap` 产出的同源 `selectedKeys`、`rootEntrypoints`、`omittedClusterCount`），既不破坏 `--json` 输出结构，又使下游零重复扫描。
   - `verify-tools-audit.mjs:113-124` 仅从 `kit/skills/lib/feature-map-graph.mjs` 导入 `resolveClusterForSource` 与 `selectFeatureClusters`：
     - 从已登记 `map.features` 的 `entrypoints` + `modules` 计算 `coveredPrefixes` 与非 `'root'` 的 `coveredClusters`；
     - 以 `repoMap.featureClusterQuota`（若缺失则经 `selectFeatureClusters` 以 `repoMap.allCodeFiles` 同源重算）限定目标核查入口集合（同源受控于 TDD 占位、`MAX_FEATURE_CLUSTERS` 及 `'root'` 10 入口上限）；
     - 若目标入口既未命中 `coveredPrefixes` 且其非 `'root'` 聚类键不在 `coveredClusters`（`'root'` 集群严格按精确路径比对），上报 `unmapped-entrypoint`；并在 JSON 输出附带 `omittedEntrypointClusters` 计数。

### 数据与状态变更

- 本次不涉及持久化 Schema 或状态文件迁移。
- `<gitCommonDir>/project-forge-flow/analysis-cache.json` 保持 `schemaVersion = 2` 不变；在 `static-analyzer.mjs:394` 合并旧缓存 `merged` 时过滤 `!isStaticAnalysisExcludedPath(k)`，主动清除旧缓存里残留的 `.agents/` 与 `__mocks__/` 键。
- `docs/feature-map.json` Schema 保持 v1/v2 向后兼容不变。

### 异常、回退与安全边界

- **无歧义 ERD 归并保护**：若同一仓库多个不同 `'model'` 实体命中同一 `singularizeCandidates` 词干，跳过隐式合并仅保留显式表名映射，绝不静默吞并独立实体。
- **路由时间复杂度与大仓性能护栏**：`buildObstacleIndex` 每图一次性 $O(N \log N)$ 预索引列/行通道；`routeOrthogonalObstacleGrid` 锁定 `maxGridCells <= 8192` 且 `boxes.length > 100` 走 O(log N) 预索引脱出包络路由，保证 500 节点 / ~1000 边 `buildVisualModel + verifyMultiDiagramGeometry < 1000ms` 硬预算不退化。
- **行上限守卫**：`visual-layout.mjs`（现状 761L -> 预期 `<= 786L`）、`feature-map-graph.mjs`（现状 655L -> 预期 `<= 740L`）、`visual-router.mjs`（现状 648L -> 预期 `<= 760L`）及全部其余 `.mjs` 均严格 `<= 800` 行，严禁机械 `-part2` 拆分或删空行压行。
- **零第三方依赖与 L3 单向无环**：全部修改仅用 `node:*` 与 `kit/skills/lib/` 单向导入，`preflight.mjs` 与 `edit-gate.mjs` 强制门禁校验 `SCC = 0`。

### 实现顺序

1. **静态分析与证据底座（C1、C2、C3）**：改造 `static-analyzer.mjs`、`static-evidence.mjs`、`static-evidence-erd.mjs`。
2. **折行、盒宽、预索引正交路由、无环合边与工作流布局（C4、C5）**：改造 `visual-router.mjs`、`visual-layout-diagrams.mjs`、`visual-layout-charts.mjs`、`visual-layout.mjs`。
3. **测试正则、`UI_VISUAL_EXT_RE` 与 L3 同构盲区口径对齐（C6、C7）**：改造 `static-gates-comment-hygiene.mjs`、`static-gates.mjs`、`feature-map-graph.mjs`、`repo-map.mjs`、`repo-map-helpers.mjs`、`verify-tools-audit.mjs`。
4. **回归夹具、本地技能同步与全量门禁（C8）**：新增 `scripts/dev/fixtures-diagram-deentropy.mjs`，运行 `node scripts/equip.mjs .` 并跑通全仓门禁、故障注入与 500 节点性能预算验证。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 在 `static-analyzer.mjs` 扫描与缓存合并口过滤 `isToolOwnedPath` + `__mocks__/`（已选） | 复用 `tool-owned.mjs` 单源函数，扫描与缓存合并两处统一排除 | 决定性理由：一次根治 10 类图污染并主动清理旧缓存残键，且自动放行用户自有扩展 `.agents/skills/<custom>/` | 若未来需要诊断工具托管脚本，可增显式选项 `{ includeToolOwned: true }` |
| 在 `COMMON_SKIP_DIRS` 硬写 `'.agents'` 与 `'__mocks__'`（备选） | 往 `kit/skills/lib/git-core.mjs:47` 追加两目录名 | 否决理由：`COMMON_SKIP_DIRS` 被备份、交棒与安全扫描共用，一刀切跳过会误伤用户自定义 `.agents/skills/<custom>/` 并导致备份漏备 | 仅当产品决定彻底禁止 `.agents/` 内任何用户扩展时才考虑 |
| 将聚类归属与配额下沉至 L3 `feature-map-graph.mjs`（已选） | `repo-map-helpers.mjs` 与 `verify-tools-audit.mjs` 同向引用 L3 单源并复用 `repoMap` 同源配额 | 决定性理由：遵守 `docs/TDD.md` L1–L4 单向依赖、消除 L4 跨技能耦合，且计入 `projectCodeFiles`、TDD 表占位与 `'root'` 上限实现 `sync`/`audit` 100% 同构 | 若未来架构地图支持分页懒加载全量枚举 100+ 集群，可上调单源常量 `MAX_FEATURE_CLUSTERS` 同步生效两边 |
| 由 `verify-tools-audit.mjs` 跨技能直接导入 `repo-map-helpers.mjs`（备选） | 从 `dev-verify-tools` 跨技能导入 `kit/skills/dev-explore/scripts/repo-map-helpers.mjs` | 否决理由：扩大 L4 跨技能耦合，且 `repoMap` 缺少 `projectCodeFiles` 与 TDD 占位信息，在大仓上仍会与 `sync` 分叉误报 | 不可回退，L3 共享真源在结构与口径两方面均严格占优 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/static-analyzer.mjs` | 修改 | 新增 `isStaticAnalysisExcludedPath` 排除 `isToolOwnedPath` 与 `__mocks__/`，接入 `listFilesSync`、`finalizeAnalysisGraph` 及缓存 `merged` 清理 | `static-evidence.mjs`、`architecture-map.mjs`、`visual-brief.mjs` |
| `kit/skills/lib/static-evidence.mjs` | 修改 | `extractSequenceEvidence` 端点与起点过滤 `isTestFixturePath`；`buildWorkflowDiagram` 静态回退过滤 `isTestFixturePath` | `architecture-map.mjs`、`visual-layout.mjs`、`verify-tools render` |
| `kit/skills/lib/static-evidence-erd.mjs` | 修改 | 多装饰器头表名抽取、小写 `tableToEntity`、`'table'->'model'` 升格、`singularizeCandidates` 双候选无歧义归并及外键重映射 | `static-evidence.mjs`、`visual-layout-diagrams.mjs` (`layoutErdDiagram`) |
| `kit/skills/lib/visual-router.mjs` | 修改 | `wrapTextToLines` 自然断词与防孤行（短前驱保护+无空格拼接）；新增 `mergeAcyclicEdgePairs`；`buildObstacleIndex` O(1) 预索引通道与 `maxGridCells<=8192` | `visual-layout.mjs`、`visual-layout-diagrams.mjs`、`visual-layout-charts.mjs`、`visual-render-svg.mjs` |
| `kit/skills/lib/visual-layout-diagrams.mjs` | 修改 | `layoutErdDiagram`/`layoutClassDiagram`/`layoutSequenceDiagram` 盒宽取整改 `Math.ceil` | `visual-layout.mjs`、`visual-geometry-check.mjs` |
| `kit/skills/lib/visual-layout-charts.mjs` | 修改 | `layoutLifecycleDiagram`/`layoutDataflowDiagram`/`layoutWaterfallDiagram` 盒宽改 `Math.ceil`；`layoutDataflowDiagram` 传 `maxGridAxis: 128` | `visual-layout.mjs`、`visual-geometry-check.mjs` |
| `kit/skills/lib/visual-layout.mjs` | 修改 | `layoutFlowDag` 调 `mergeAcyclicEdgePairs` 无环合入 `flows[].steps` 并建按需 `other` 泳道；`synthesizeFeatureMapFromEvidence` 防 `entry-chains` 劫持已有 `features` | `architecture-map.mjs`、`visual-render.mjs`、`visual-brief.mjs` |
| `kit/skills/lib/static-gates-comment-hygiene.mjs` | 修改 | 导出 `TEST_PATH_CORE_SOURCE`，重构 `TEST_FILE_RE` 完整括号分组排除规划文档与 Markdown/文本扩展名 | `static-gates.mjs`、`edit-gate.mjs`、`repo-map.mjs`、`feature-map.mjs`、`govern-*.mjs` |
| `kit/skills/lib/static-gates.mjs` | 修改 | `UI_VISUAL_EXT_RE` 改用 `TEST_PATH_CORE_SOURCE` 避免嵌套 `.*` 负向前瞻与锚定冲突 | `review-empirical.mjs`、`flow-sandbox.mjs`、`workflow-policy.mjs` |
| `kit/skills/lib/feature-map-graph.mjs` | 修改 | 下沉并导出 `MAX_FEATURE_CLUSTERS`、`MAX_FEATURE_ENTRIES`、`MAX_CLUSTER_ENTRYPOINTS`、`resolveClusterForSource`、`selectFeatureClusters` | `repo-map-helpers.mjs`、`verify-tools-audit.mjs` |
| `kit/skills/dev-explore/scripts/repo-map.mjs` | 修改 | `:285` `testFiles` 过滤叠加 `!DOC_OR_DATA_EXT_RE.test(f.name)`；挂出不可枚举 `allCodeFiles` 与 `featureClusterQuota` | `prefillFeatureMapFromRepoMap`、`verify-tools sync`、`verify-tools audit` |
| `kit/skills/dev-explore/scripts/repo-map-helpers.mjs` | 修改 | 改用 `feature-map-graph.mjs` 单源聚类原语；`buildBusinessFlows` 过滤 `__init__.py` | `repo-map.mjs`、`verify-tools sync` |
| `kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs` | 修改 | 从 `feature-map-graph.mjs` 复用同构集群配额与归属核查 `unmapped-entrypoint` 并输出 `omittedEntrypointClusters` | `verify-tools audit`、`govern-audit reconcile` |
| `.agents/skills/` | 同步生成 | 通过 `node scripts/equip.mjs .` 自动与 `kit/skills/` 字节级对齐 | 本仓日常技能运行与 `equip.mjs . --check` |
| `scripts/dev/fixtures-diagram-deentropy.mjs (new)` | 新增 | C1–C7 正反双向行为断言、多尺度几何零违例与 500 节点 `< 1000ms` 回归套件 | `node scripts/dev/fixtures.mjs`、`scripts/dev/preflight.mjs` |

- **对外可见的变化**：
  - `verify-tools audit --json` 新增辅助计数 `omittedEntrypointClusters`（数字，默认 `0`），既有字段结构不变；
  - `docs/architecture-map.html` 消除 `.agents/` 污染、测试时序根、孤立单字符折行、失联 ERD 外键与 `dataflow` 穿盒；
  - `TEST_FILE_RE` 对 `docs/specs/*.md`、`docs/specs/*.spec.md`、`docs/todo/*_test.txt` 等规划文档返回 `false`，`UI_VISUAL_EXT_RE` 行为兼容既有全部界面/测试判定。
- **需要同步改的地方**：修改 `kit/skills/` 后必须运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`（见 `AGENTS.md`「改哪看哪」）。

## 五、冻结的验收标准

- [x] C1: `kit/skills/lib/static-analyzer.mjs` 在 `listFilesSync`、`finalizeAnalysisGraph` 及缓存 `merged` 写入（`:394`）统一排除 `isToolOwnedPath(rel)` 与 `__mocks__/`；运行 `analyzeRepoStatic` / `analyzeRepoStaticSync` 及 `extractMultiDiagramEvidence` 后，`repoFiles`、`nodes`、`edges`、`tree`、`workflow`、`sequence` 及重写后的 `analysis-cache.json` 均不含 `.agents/skills/<builtin>/*` 或 `__mocks__/*`，且业务源码与 `.agents/skills/<custom>/` 正常保留（正反断言由 `node scripts/dev/fixtures.mjs --domain diagram-deentropy` 验证通过）。
- [x] C2: `kit/skills/lib/static-evidence.mjs` 的 `extractSequenceEvidence` 与 `buildWorkflowDiagram` 静态回退接入 `isTestFixturePath`，测试/夹具文件（`*.test.ts`、`*.spec.js`、`tests/*`、`fixtures*`）绝不出现在 `sequence.participants` 或 `workflow` 静态入口中；混合仓优先选中真实业务调用链，纯测试仓 `sequence` 保持未激活。
- [x] C3: `kit/skills/lib/static-evidence-erd.mjs` 支持多装饰器头（含 `@Entity` + `@Table(name="...")`）与 `__tablename__`/`@@map` 小写键表名映射、`addEntity` `'table' -> 'model'` 升格及 `singularizeCandidates` 双候选无歧义归并（正确归并 `users->User`、`releases->Release`、`responses->Response`、`databases->Database`、`statuses->Status`、`people->Person`）；SQLAlchemy `ForeignKey("table.col")` 在 `layoutErdDiagram` 中关系保留率 100%，不同模型同词干冲突时不误合并。
- [x] C4: `kit/skills/lib/visual-router.mjs` `wrapTextToLines` 支持 `/`、`-`、`_`、`.` 自然断词与防单字符孤行（含 `displayWidth(prevLine) > 3` 保护与无空格拼接规则）；`visual-layout-diagrams.mjs` 与 `visual-layout-charts.mjs` 盒宽改 `Math.ceil`，`TooltipContext.tsx` / `git-worktree-env.mjs` 零单字末行；`api/providers/trace/*` `TEXT_OVERFLOW_BOX = 0`；`buildObstacleIndex` 预索引通道 + `maxGridCells <= 8192` 下，多列 40–60 节点 `dataflow` `EDGE_CROSSES_BOX = 0`，且 500 节点 / ~1000 边 `buildVisualModel + verifyMultiDiagramGeometry < 1000ms` 预算保持全绿。
- [x] C5: `kit/skills/lib/visual-layout.mjs` 的 `layoutFlowDag` 通过 `visual-router.mjs` 的 `mergeAcyclicEdgePairs` 将 `featureMap.flows[].steps` 相邻转移纳入主流程连线并做多跳可达性判环（拦截 1-hop 与 2-hop/N-hop 反向 `dependsOn` 环，确保 `makeSampleFeatureMap` 与多流地图严格按业务流拓扑分期）；未匹配 `actor` 的模块落入按需独立兜底泳道；已有 `featureMap.features` 但无 `flows` 时 `synthesizeFeatureMapFromEvidence` 不注入文件级 `static-entry-chains` 覆盖真实域泳道。
- [x] C6: `kit/skills/lib/static-gates-comment-hygiene.mjs` 导出 `TEST_PATH_CORE_SOURCE` 并以完整分组重构 `TEST_FILE_RE`，`kit/skills/lib/static-gates.mjs` 的 `UI_VISUAL_EXT_RE` 改用 `TEST_PATH_CORE_SOURCE` 避免嵌套 `.*` 负向前瞻，`kit/skills/dev-explore/scripts/repo-map.mjs` 叠加 `!DOC_OR_DATA_EXT_RE.test(f.name)`；`docs/specs/*.md`、`docs/specs/*.spec.md`、`docs/archive/specs/*.md`、`docs/todo/*_test.txt`、`tests/*.md` 均返回 `false` 且绝不进入 `feature-map.json` `testRefs`，而 `packages/*/tests/*.ts`、`src/*.test.ts`、`spec/*_spec.rb`、`e2e/*.feature` 维持 `true`，`UI_VISUAL_EXT_RE` 排测试/夹具且放行 `Contest.tsx`/`SpecView.vue` 正反全绿。
- [x] C7: 将 `MAX_FEATURE_CLUSTERS`、`MAX_FEATURE_ENTRIES`、`MAX_CLUSTER_ENTRYPOINTS`、`resolveClusterForSource` 与 `selectFeatureClusters` 下沉至 L3 `kit/skills/lib/feature-map-graph.mjs`（零 L4 跨技能导入），`repo-map.mjs` 挂出不可枚举 `allCodeFiles` 与同构 `featureClusterQuota`（计入 TDD 表占位与 `'root'` 10 入口上限），`repo-map-helpers.mjs` 排除 `__init__.py` 伪流，`verify-tools-audit.mjs` 仅经 L3 复用同构配额；对含 TDD 表、超 30 集群、多 `'root'` 入口与大量 barrel `index.tsx` 的仓库执行 `verify-tools sync .` 后紧接 `verify-tools audit .` 报 `unmapped-entrypoint = 0`，对未登记的新增业务域入口（如新建 `src/<new-domain>/index.ts` 且未 `sync`）仍准确上报 `unmapped-entrypoint`。
- [x] C8: 新增 `scripts/dev/fixtures-diagram-deentropy.mjs` 覆盖 C1–C7 正反用例、500 节点 `< 1000ms` 性能预算与多尺度验证；执行 `node scripts/equip.mjs .` 后，全仓门禁 `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/gap-coverage.mjs`、`node scripts/equip.mjs . --check`、`node scripts/dev/verify-injections.mjs --jobs 4`、`node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 均退出码 `0`，且全部变更 `.mjs <= 800` 行、`SCC = 0`、零第三方依赖、与切片 B 文件零重叠。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`（纯内部静态分析、布局引擎与只读审计逻辑改造，无持久化格式破坏或不可逆迁移）；回滚做法：在合并前删除特性分支与隔离 worktree，合入后使用 `git revert <merge-commit>` 反向提交并重跑 `node scripts/equip.mjs .` 即可完全恢复。
- **高风险路径**：触碰 `AGENTS.md` Dev Profile 所列高风险目录 `kit/` 下 13 个核心脚本与共享库文件；须经独立审查与故障注入验证。
- **故障注入预演**：
  1. 复用既有故障注入验证框架 `node scripts/dev/verify-injections.mjs --jobs 4`，确认 `TEST_FILE_RE`、`UI_VISUAL_EXT_RE` 与 `static-analyzer.mjs` 等既有注入项仍 100% 检出退化；
  2. 在 `scripts/dev/fixtures-diagram-deentropy.mjs` 内为 C1–C7 构造双向证伪反例（例如：保留旧缓存 `.agents/` 键验证主动清除；移除 `__tablename__`/`@Table` 多装饰器解析验证 0/9 外键丢弃；验证 `releases`/`databases` 不被切残；构造 2-hop 传递反向 `dependsOn` 验证无环分期；验证 `docs/specs/*.spec.md` 与 `UI_VISUAL_EXT_RE` 正反用例；构造 >30 集群 + TDD 表 + 12 个 root 入口仓库验证 `sync -> audit` 0 误报与未登记新域入口 100% 检出；运行 500 节点 / ~1000 边验证 `< 1000ms`）。

## 澄清与补充记录

- Round 1 独立 Critique（`critic-slice-a-r1`）5 项 Must-Fix 与 2 项顺手清理已全部吸收落盘：补齐 `TEST_FILE_RE` 完整分组与 `UI_VISUAL_EXT_RE` 无回溯解耦（MF-1）、L3 `feature-map-graph.mjs` 下沉与同构配额（MF-2）、`singularizeCandidates` 双候选与多装饰器/升格规则（MF-3）、多跳可达性判环（MF-4）、`maxGridCells <= 8192` 与 O(1) 预索引通道及防孤行护栏（MF-5）、统一 `plan_mode: autonomous` 与旧缓存残键主动清理。待拍板事项：无。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：全部 13 个 `kit/skills/` 目标模块与新建 `scripts/dev/fixtures-diagram-deentropy.mjs` 按 C1–C8 完整落地：单源排除工具托管路径与 `__mocks__/` 并清理旧缓存残键（C1）；时序图与工作流静态回退过滤测试夹具（C2）；ERD 支持多装饰器头、`__tablename__`/`@@map` 小写键表名映射、`'table'->'model'` 升格与双候选无歧义归并（C3）；折行自然断词与防单字符孤行、`Math.ceil` 盒宽、预索引列/行通道与 `maxGridCells <= 8192` 避障网格预算（C4）；`mergeAcyclicEdgePairs` 无环合入 `flows[].steps`、按需独立 `other` 泳道与防 `entry-chains` 覆盖已有业务域（C5）；`TEST_PATH_CORE_SOURCE` 单源重构 `TEST_FILE_RE` 与 `UI_VISUAL_EXT_RE` 并叠加 `!DOC_OR_DATA_EXT_RE`（C6）；L3 `feature-map-graph.mjs` 下沉同构集群选路原语并由 `repo-map.mjs` 挂出不可枚举 `allCodeFiles`/`featureClusterQuota` 对齐 `sync` 与 `audit`（C7）。
- **与草案的差异**：无核心架构差异；严格吸收 Critique Round 2 两条实现细节（`repo-map.mjs` 在 `result` 同步挂出不可枚举 `allCodeFiles` 与 `featureClusterQuota`；`visual-router.mjs:530` 仅传 `{ srcBox, dstBox }`，`:537` 补传 `{ sEsc, dEsc, srcBox, dstBox }`）。
- **关联同步文件**：已执行 `node scripts/equip.mjs .` 同步 `.agents/skills/`（13 个文件升级、185 个文件完整性通过）并运行 `verify-tools.mjs render` 刷新 `docs/architecture-map.html`（170,669 B，`<= 180KB`）。
