---
kind: todo
title: 静态分析、10类图质量与verify-tools盲区口径单源根治
status: done
created: 2026-11-29
updated: 2026-11-29
issue: 261
pr: null
branch: feat/diagram-analyzer-deentropy
owner: plan-slice-a-diagrams
plan_mode: autonomous
approved: false
done_at: 2026-11-29
task_id: diagram-analyzer-deentropy
planned_at: 99a28ae7d8b89d28f0f05bc0cfbc0386ce591883
related_prd: null
related_spec: ../specs/261129-issue261-diagram-analyzer-deentropy-spec.md
---

# 静态分析、10类图质量与verify-tools盲区口径单源根治

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / 基线 | `feat/diagram-analyzer-deentropy` @ `99a28ae` |
| 任务编号 | `diagram-analyzer-deentropy` |
| 负责人 / 审批 | plan-slice-a-diagrams / `false` |
| 规划态 | `autonomous`（与关联 SPEC 统一，8 项范围及 R1 复审修正已冻结，待拍板事项：无） |
| 关联 Issue / PR / SPEC | #261 / 未关联 / `docs/archive/specs/261129-issue261-diagram-analyzer-deentropy-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与 `.worktrees/impl-diagram-analyzer-deentropy` 最新提交。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/static-evidence.mjs`、`kit/skills/lib/static-evidence-erd.mjs`、`kit/skills/lib/visual-router.mjs`、`kit/skills/lib/visual-layout-diagrams.mjs`、`kit/skills/lib/visual-layout-charts.mjs`、`kit/skills/lib/visual-layout.mjs`、`kit/skills/lib/static-gates-comment-hygiene.mjs`、`kit/skills/lib/static-gates.mjs`、`kit/skills/lib/feature-map-graph.mjs`、`kit/skills/dev-explore/scripts/repo-map.mjs`、`kit/skills/dev-explore/scripts/repo-map-helpers.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs`、`scripts/dev/fixtures-diagram-deentropy.mjs (new)`、`.agents/skills/`（由 `equip.mjs .` 自动同步）
- **复用既有模块**：`kit/skills/lib/tool-owned.mjs`（`isToolOwnedPath`）、`kit/skills/lib/static-evidence.mjs`（`isTestFixturePath`）、`kit/skills/lib/feature-map-graph.mjs`（下沉单源 `resolveClusterForSource` 与 `selectFeatureClusters`）、`kit/skills/lib/visual-geometry-check.mjs`（`verifyDiagramGeometry`、`verifyMultiDiagramGeometry`）、`kit/skills/lib/visual-router.mjs`（`measureTextPx`、`displayWidth`、`buildObstacleIndex`、`mergeAcyclicEdgePairs`）
- **本期不做**：不触碰切片 B 专属路径（`flow-*`、`review-*`、`govern-*`、`doc-plan*`、`workflow-policy*`、`platform-*`、`claims.mjs`、`protocol.mjs`、`AGENTS.md`、`docs/TDD.md`、`docs/feature-map.json`、`README*.md`）；不引入第三方依赖或浏览器渲染依赖；不改动 `scripts/dev/fixtures.mjs` 本体
- **门型与回滚路径**：`two-way`；局部可逆改动，合并前可删分支与隔离工作树，合入后通过 `git revert` 并重跑 `node scripts/equip.mjs .` 完整回退
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

- [x] C1: `kit/skills/lib/static-analyzer.mjs` 在 `listFilesSync`、`finalizeAnalysisGraph` 及缓存 `merged` 写入（`:394`）统一排除 `isToolOwnedPath(rel)` 与 `__mocks__/`；运行 `analyzeRepoStatic` / `analyzeRepoStaticSync` 及 `extractMultiDiagramEvidence` 后，`repoFiles`、`nodes`、`edges`、`tree`、`workflow`、`sequence` 及重写后的 `analysis-cache.json` 均不含 `.agents/skills/<builtin>/*` 或 `__mocks__/*`，且业务源码与 `.agents/skills/<custom>/` 正常保留（正反断言由 `node scripts/dev/fixtures.mjs --domain diagram-deentropy` 验证通过）。
- [x] C2: `kit/skills/lib/static-evidence.mjs` 的 `extractSequenceEvidence` 与 `buildWorkflowDiagram` 静态回退接入 `isTestFixturePath`，测试/夹具文件（`*.test.ts`、`*.spec.js`、`tests/*`、`fixtures*`）绝不出现在 `sequence.participants` 或 `workflow` 静态入口中；混合仓优先选中真实业务调用链，纯测试仓 `sequence` 保持未激活。
- [x] C3: `kit/skills/lib/static-evidence-erd.mjs` 支持多装饰器头（含 `@Entity` + `@Table(name="...")`）与 `__tablename__`/`@@map` 小写键表名映射、`addEntity` `'table' -> 'model'` 升格及 `singularizeCandidates` 双候选无歧义归并（正确归并 `users->User`、`releases->Release`、`responses->Response`、`databases->Database`、`statuses->Status`、`people->Person`）；SQLAlchemy `ForeignKey("table.col")` 在 `layoutErdDiagram` 中关系保留率 100%，不同模型同词干冲突时不误合并。
- [x] C4: `kit/skills/lib/visual-router.mjs` `wrapTextToLines` 支持 `/`、`-`、`_`、`.` 自然断词与防单字符孤行（含 `displayWidth(prevLine) > 3` 保护与无空格拼接规则）；`visual-layout-diagrams.mjs` 与 `visual-layout-charts.mjs` 盒宽改 `Math.ceil`，`TooltipContext.tsx` / `git-worktree-env.mjs` 零单字末行；`api/providers/trace/*` `TEXT_OVERFLOW_BOX = 0`；`buildObstacleIndex` 预索引通道 + `maxGridCells <= 8192` 下，多列 40–60 节点 `dataflow` `EDGE_CROSSES_BOX = 0`，且 500 节点 / ~1000 边 `buildVisualModel + verifyMultiDiagramGeometry < 1000ms` 预算保持全绿。
- [x] C5: `kit/skills/lib/visual-layout.mjs` 的 `layoutFlowDag` 通过 `visual-router.mjs` 的 `mergeAcyclicEdgePairs` 将 `featureMap.flows[].steps` 相邻转移纳入主流程连线并做多跳可达性判环（拦截 1-hop 与 2-hop/N-hop 反向 `dependsOn` 环，确保 `makeSampleFeatureMap` 与多流地图严格按业务流拓扑分期）；未匹配 `actor` 的模块落入按需独立兜底泳道；已有 `featureMap.features` 但无 `flows` 时 `synthesizeFeatureMapFromEvidence` 不注入文件级 `static-entry-chains` 覆盖真实域泳道。
- [x] C6: `kit/skills/lib/static-gates-comment-hygiene.mjs` 导出 `TEST_PATH_CORE_SOURCE` 并以完整分组重构 `TEST_FILE_RE`，`kit/skills/lib/static-gates.mjs` 的 `UI_VISUAL_EXT_RE` 改用 `TEST_PATH_CORE_SOURCE` 避免嵌套 `.*` 负向前瞻，`kit/skills/dev-explore/scripts/repo-map.mjs` 叠加 `!DOC_OR_DATA_EXT_RE.test(f.name)`；`docs/specs/*.md`、`docs/specs/*.spec.md`、`docs/archive/specs/*.md`、`docs/todo/*_test.txt`、`tests/*.md` 均返回 `false` 且绝不进入 `feature-map.json` `testRefs`，而 `packages/*/tests/*.ts`、`src/*.test.ts`、`spec/*_spec.rb`、`e2e/*.feature` 维持 `true`，`UI_VISUAL_EXT_RE` 排测试/夹具且放行 `Contest.tsx`/`SpecView.vue` 正反全绿。
- [x] C7: 将 `MAX_FEATURE_CLUSTERS`、`MAX_FEATURE_ENTRIES`、`MAX_CLUSTER_ENTRYPOINTS`、`resolveClusterForSource` 与 `selectFeatureClusters` 下沉至 L3 `kit/skills/lib/feature-map-graph.mjs`（零 L4 跨技能导入），`repo-map.mjs` 挂出不可枚举 `allCodeFiles` 与同构 `featureClusterQuota`（计入 TDD 表占位与 `'root'` 10 入口上限），`repo-map-helpers.mjs` 排除 `__init__.py` 伪流，`verify-tools-audit.mjs` 仅经 L3 复用同构配额；对含 TDD 表、超 30 集群、多 `'root'` 入口与大量 barrel `index.tsx` 的仓库执行 `verify-tools sync .` 后紧接 `verify-tools audit .` 报 `unmapped-entrypoint = 0`，对未登记的新增业务域入口（如新建 `src/<new-domain>/index.ts` 且未 `sync`）仍准确上报 `unmapped-entrypoint`。
- [x] C8: 新增 `scripts/dev/fixtures-diagram-deentropy.mjs` 覆盖 C1–C7 正反用例、500 节点 `< 1000ms` 性能预算与多尺度验证；执行 `node scripts/equip.mjs .` 后，全仓门禁 `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/gap-coverage.mjs`、`node scripts/equip.mjs . --check`、`node scripts/dev/verify-injections.mjs --jobs 4`、`node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 均退出码 `0`，且全部变更 `.mjs <= 800` 行、`SCC = 0`、零第三方依赖、与切片 B 文件零重叠。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新增 `scripts/dev/fixtures-diagram-deentropy.mjs` 编写 C1–C7 失败复现用例（Red） | `node scripts/dev/fixtures.mjs --domain diagram-deentropy` 精准复现全部 7 项缺陷 | SPEC `approved` |
| 2 | 改造 `static-analyzer.mjs`、`static-evidence.mjs`、`static-evidence-erd.mjs`（落实 C1–C3） | `node scripts/dev/fixtures.mjs --domain diagram-deentropy` C1–C3 转绿且 `fixtures-static-analyzer`、`fixtures-r8-bugfixes` 全绿 | 步骤 1 |
| 3 | 改造 `visual-router.mjs`、`visual-layout-diagrams.mjs`、`visual-layout-charts.mjs`、`visual-layout.mjs`（落实 C4–C5） | `node scripts/dev/fixtures.mjs --domain visual-layout-v2`、`s3-visual`（500 节点 `< 1000ms`）与 `diagram-deentropy` C4–C5 全绿且各文件 `<= 800L` | 步骤 2 |
| 4 | 改造 `static-gates-comment-hygiene.mjs`、`static-gates.mjs`、`feature-map-graph.mjs`、`repo-map.mjs`、`repo-map-helpers.mjs`、`verify-tools-audit.mjs`（落实 C6–C7） | `node scripts/dev/fixtures.mjs --domain diagram-deentropy` 全部转绿且 `fixtures-doc-graph`、`fixtures-govern`、`fixtures-r6c-gates`、`fixtures-w6b-kit-hygiene` 全绿 | 步骤 3 |
| 5 | 运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`，执行 `edit-gate` 与全量门禁及故障注入校验（落实 C8） | `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/gap-coverage.mjs`、`node scripts/equip.mjs . --check`、`node scripts/dev/verify-injections.mjs --jobs 4`、`node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 全 0 错 | 步骤 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| `visual-layout.mjs` / `visual-router.mjs` / `feature-map-graph.mjs` 触碰 800 行硬限 | 现状分别 761L / 648L / 655L，若单文件净增超限将触发 `edit-gate` 阻断 | 将无环合边放 `visual-router.mjs` 控 `visual-layout.mjs <= 786L`，其余控制在 `<= 760L`，严禁机械 `-part2` 拆分或删空行 |
| 大规模图避障网格状态或查表退化冲破 `< 1000ms` | 放宽 `maxGridAxis` 后在 500 节点或方阵散点图上出现状态/循环爆炸 | 强制 `maxGridCells <= 8192` 且 `buildObstacleIndex` 一次性预索引列/行通道，由 500 节点 `< 1000ms` 回归断言锁死 |
| ERD 单复数合并切残 `-se` 名词或误伤异义模型 | 简单去 `es` 切坏 `releases`/`databases` 或多个模型共享词干 | 采用 `singularizeCandidates` 双候选（`ses$` 同产去 `s` 与去 `es`），严格仅唯一命中单一 `'model'` 时合并 |
| `TEST_FILE_RE` 与 `UI_VISUAL_EXT_RE` 正则分组或回溯回归 | 改动 `TEST_FILE_RE` 影响 15+ 调用方或引入嵌套 `.*` 负向前瞻 | 拆分导出 `TEST_PATH_CORE_SOURCE` 供两处单源复用，补齐 `docs/specs/*.spec.md`、`packages/*/tests/*.ts` 与 `UI_VISUAL_EXT_RE` 正反断言 |

## 协作与依赖

| 对象 | 需要什么 | 什么时候需要 | 找谁 |
| --- | --- | --- | --- |
| 独立 Critique Round 2 审稿人 | 对吸收 R1 5 项 Must-Fix 后的 SPEC + Todo 复审（`critique-pass`） | `doc-plan.mjs audit` 0 errors / 0 warnings 后、开工编码前 | `@coordinator` 派发全新独立审稿人 |
| 切片 B（`gate-orchestration-evergreen-closure`） | 保持文件写域严格正交不冲突 | 并发规划与实施全周期 | `@coordinator` 统筹双切片边界 |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（已吸收 R1 5 项 Must-Fix 与 2 项清理，落盘于 `.worktrees/impl-diagram-analyzer-deentropy/`）
- **待拍板事项**：无
- **下一步第一件事**：完成 `doc-plan.mjs audit` 0 errors / 0 warnings 校验后回报 `@coordinator` 派发全新独立 `critic-slice-a-r2` 复审并在通过后走 `approve` 与 `flow.mjs start` 隔离实施。

## 澄清与补充记录

- 已完整吸收 Round 1 独立 Critique（`critic-slice-a-r1`）全部 5 项 Must-Fix 与 2 项顺手清理，SPEC 与 Todo 的 `C1..C8` 与 `plan_mode: autonomous` 严格一致，无未决问题。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**（有 PR 时随关联 `SPEC` 一并经 `flow.mjs finalize` 成对归档至 `docs/archive/todo/`，不另开只改记录的 PR）

- **实际验证命令与结果**：
  - `node scripts/dev/fixtures.mjs --domain diagram-deentropy`：7/7 通过（覆盖 C1–C7 正反断言与 500 节点 `< 1000ms` 预算）
  - `node scripts/dev/merge-gate.mjs`：12/12 通过（`preflight`、`gap-coverage`、全量 `fixtures`、`bench`、`e2e-zip-harness`、`verify-injections --jobs 4`、`compose-agents --check`、`equip --check`、`sync-toc --check`、`package-list`、`review`、`govern-audit`）
  - `node scripts/dev/verify-injections.mjs --jobs 4`：567/567（100%）检出
  - `node .agents/skills/dev-iterate/scripts/iterate.mjs run --concurrency 4 --no-signals`：12/12 通过（failed=0）
  - `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs render`：`docs/architecture-map.html` 170,669 B（`<= 180KB`），6 类图表零违例
  - `node .agents/skills/dev-edit/scripts/edit-gate.mjs --mode verify --changed --json`：`ok: true, blockers: 0`，全部变更 `.mjs <= 800` 行（最高 `visual-layout.mjs` 775L、`visual-router.mjs` 754L、`feature-map-graph.mjs` 730L）
- **文档同步检查**：已同步 `.agents/skills/`（`node scripts/equip.mjs .`）与 `docs/architecture-map.html`；未触碰切片 B 路径及 `AGENTS.md`/`docs/TDD.md`/`docs/feature-map.json`/`README*.md`。
- **遗留问题**：无。
