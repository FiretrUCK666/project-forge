---
kind: todo
title: 跨多栈导入图、76k 规模流式备份、Feature Map 聚类与无截断定位根治
status: done
created: 2026-11-29
updated: 2026-11-29
issue: 266
pr: null
branch: feat/multistack-scale-analyzer-engine
owner: plan-slice-c-engine
plan_mode: autonomous
approved: false
done_at: 2026-11-29
task_id: multistack-scale-analyzer-engine
planned_at: 46547202b42cfc14cad20b6a802b35755966127c
related_prd: null
related_spec: ../specs/261129-issue266-multistack-scale-analyzer-engine-spec.md
scope_files: [scripts/backup.mjs, scripts/lib/tar.mjs, scripts/zip.mjs, kit/skills/lib/tool-owned.mjs, kit/skills/lib/git.mjs, kit/skills/lib/import-graph.mjs, kit/skills/lib/import-graph-workspace.mjs, kit/skills/lib/static-analyzer.mjs, kit/skills/lib/static-evidence-extractors.mjs, kit/skills/lib/static-evidence.mjs, kit/skills/lib/static-evidence-erd.mjs, kit/skills/lib/visual-layout-diagrams.mjs, kit/skills/lib/visual-render-svg.mjs, kit/skills/lib/profile-sniffer.mjs, kit/skills/lib/profile-sniffer-packages.mjs, kit/skills/lib/profile-sniffer-ci.mjs, kit/skills/dev-explore/scripts/repo-map.mjs, kit/skills/dev-explore/scripts/repo-map-helpers.mjs, kit/skills/lib/feature-map.mjs, kit/skills/lib/feature-map-graph.mjs, kit/skills/lib/feature-map-cluster.mjs, kit/skills/lib/doc-locator.mjs, kit/skills/lib/static-gates.mjs, scripts/dev/fixtures-multistack-scale.mjs]
---

# 跨多栈导入图、76k 规模流式备份、Feature Map 聚类与无截断定位根治

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / 基线 | `feat/multistack-scale-analyzer-engine` @ `4654720` |
| 任务编号 | `multistack-scale-analyzer-engine` |
| 负责人 / 审批 | plan-slice-c-engine / `false` |
| 规划态 | `autonomous`（边界与验收条款已冻结，待独立 Critique 与批准后交实施者） |
| 关联 Issue / PR / SPEC | #266 / 未关联 / `docs/archive/specs/261129-issue266-multistack-scale-analyzer-engine-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与关联 SPEC 审批状态（未 `approved` 前禁改业务代码）。

## 任务范围与验证基准

- **影响路径**：`scripts/backup.mjs`、`scripts/lib/tar.mjs`、`scripts/zip.mjs`、`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/git.mjs`、`kit/skills/lib/import-graph.mjs`、`kit/skills/lib/import-graph-workspace.mjs` (new)、`kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/static-evidence-extractors.mjs` (new)、`kit/skills/lib/static-evidence.mjs`、`kit/skills/lib/static-evidence-erd.mjs`、`kit/skills/lib/visual-layout-diagrams.mjs`、`kit/skills/lib/visual-render-svg.mjs`、`kit/skills/lib/profile-sniffer.mjs`、`kit/skills/lib/profile-sniffer-packages.mjs`、`kit/skills/lib/profile-sniffer-ci.mjs` (new)、`kit/skills/dev-explore/scripts/repo-map.mjs`、`kit/skills/dev-explore/scripts/repo-map-helpers.mjs`、`kit/skills/lib/feature-map.mjs`、`kit/skills/lib/feature-map-graph.mjs`、`kit/skills/lib/feature-map-cluster.mjs` (new)、`kit/skills/lib/doc-locator.mjs`、`kit/skills/lib/static-gates.mjs`、`scripts/dev/fixtures-multistack-scale.mjs` (new)
- **复用既有模块**：`kit/skills/lib/git-index-fast.mjs`（`readGitIndexPathsFast`）、`kit/skills/lib/profile-sniffer-packages.mjs`（`readJsoncSafe`）、`kit/skills/lib/static-gates-lexer.mjs`（`stripCodeCommentsLines`）、`kit/skills/lib/static-gates-comment-hygiene.mjs`（`isTestOrFixtureFile`）、`kit/skills/lib/tool-owned.mjs`（`isToolOwnedPath`、`isUserExtensionSlot`）、`kit/skills/lib/git-core.mjs`（`sha256Text`）。
- **本期不做**：不实现 ZIP64、不引入任何第三方依赖、不改 `scripts/dev/fixtures.mjs` 本体、严禁触碰 Slice D 独占模块（流程编排、治理巡检、契约回查、接入勘察、配置合成与装备脚本）。
- **门型与回滚路径**：`one-way`（触及 `scripts/lib/` 与 `kit/` 高风险路径并升级分析缓存至 v3）；回退方式为 `git revert <merge-sha>` 并执行 `node scripts/equip.mjs .` 同步 `.agents/skills/`。
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 对应明确可执行命令与正反断言；实现阶段逐项验绿后勾选 `[x]`。

- [x] C1: `scripts/backup.mjs` 导出 `resolveBackupFormatDecision` 与可选阈值参数（默认 `0xffff`/`0x7fffffff`），未显式指定格式超限时自动降级 `tar.gz` 并写入 `autoFallbackReason`（显式 `format: 'zip'` 超限报错）；`scripts/lib/tar.mjs` 流式打包与两遍 O(1) 内存流式恢复（先校验后落盘杜绝半覆盖工作区）往返一致，去 512MB 总量死上限且守住 20MB 单文件上限与路径穿越拦截（`node scripts/dev/fixtures.mjs --only multistack-scale-c1` 全绿）。
- [x] C2: `kit/skills/lib/import-graph.mjs` + `kit/skills/lib/import-graph-workspace.mjs` (new) 统一解析多栈 `pkgRoots`，Java/Kotlin 子包、Python 子包、Rust Cargo Workspace（含 `crate::`/`self::`/`super::`/2018+ `<stem>/<submod>.rs`/跨 crate）与 TS/JS Monorepo（workspace 包 + `tsconfig` + 子包 `@/`）正反断言全绿（`node scripts/dev/fixtures.mjs --only multistack-scale-c2` 全绿）。
- [x] C3: `kit/skills/lib/tool-owned.mjs` 单源导出 `isNonRuntimeArtifactPath`，`isTestFixturePath` 含 `*.stories.*`，保留 `.github/workflows/` 与用户扩展槽；`kit/skills/lib/git.mjs` 与 `kit/skills/lib/static-analyzer.mjs` 去 50k 截断；v3 `analysis-cache.json` 单遍缓存 class/lifecycle/erd 摘要（`.prisma` 仅入缓存不污染 `analysis.nodes`），`extractErdEvidence` 保留 2 参兼容增第 3 参 `{ evidenceCache }`，二次热渲染 `misses === 0` 免 3 遍读盘（`node scripts/dev/fixtures.mjs --only multistack-scale-c3` 全绿）。
- [x] C4: `kit/skills/lib/static-evidence.mjs` 时序优先 `feature-map` entrypoints 并排除 `.github/`，Rust class 过滤 20+ stdlib/serde 噪音 trait；`kit/skills/lib/static-evidence-erd.mjs` 排非运行时夹具、括号深度配对切分嵌套 `CREATE TABLE` 零串表、列名 `lowerCase` 去重、单实体 `<= 48` + `totalFieldCount`；`kit/skills/lib/visual-layout-diagrams.mjs` 透传 `totalFieldCount` 算准 `extraFieldCount` 并与 `kit/skills/lib/visual-render-svg.mjs` `aflds`/`ex` 对齐（`node scripts/dev/fixtures.mjs --only multistack-scale-c4` 全绿）。
- [x] C5: `kit/skills/lib/profile-sniffer-packages.mjs` `VENDOR_OR_EXAMPLE_SKIP_DIRS` 含 `vendored`；`kit/skills/lib/profile-sniffer.mjs` + `kit/skills/lib/profile-sniffer-ci.mjs` (new) 禁 `workingDirectory` 步升根 `ciCommands`、剔除 `test`/`[`/`echo`/`mkdir`/`cd` 与裸单词、跳过 `jobs.run:`、根级默认命令优先根清单真生态（`node scripts/dev/fixtures.mjs --only multistack-scale-c5` 全绿）。
- [x] C6: `kit/skills/dev-explore/scripts/repo-map.mjs` 解析 `Cargo.toml` `[lib].path`/`[[bin]].path` 并保留 `isHiddenAgentOrArtifactFile` 委托壳（I123）；`repo-map-helpers.mjs` 去 `pipelines?/` 误归 `job` 与零散 UI 提级；`kit/skills/lib/feature-map-graph.mjs` 原位保留 `matchTestsForSourceFile`（I439）增分层邻近约束；`kit/skills/lib/feature-map-cluster.mjs` (new) + `kit/skills/lib/feature-map.mjs` 落地 CJK 唯一 `deriveFeatureId`、命令生态亲和与双向目录/包前缀匹配且控行 `<= 720L`（`node scripts/dev/fixtures.mjs --only multistack-scale-c6` 全绿）。
- [x] C7: `kit/skills/lib/doc-locator.mjs` 对 Git 仓经 `isCleanWorktreeFast`/`readGitIndexPathsFast` 合并未跟踪文件去 6,000 截断、两阶段扫描（全量路径命中全扫 + 非路径全文回退有界预算并报 `truncated`）、测试/夹具 `0.45x` 降权、始终输出 `truncated` 与 `totalRepoFiles`；`scripts/dev/fixtures-multistack-scale.mjs` (new) 全绿，且 `node scripts/dev/preflight.mjs`、`node scripts/equip.mjs . --check`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/verify-injections.mjs --jobs 4` 全绿，所有 `.mjs <= 800L` 且 `SCC = 0`。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新建 `scripts/dev/fixtures-multistack-scale.mjs` (new) 编写 C1–C7 失败复现用例（Red） | `node scripts/dev/fixtures.mjs --only multistack-scale` 必须红 | SPEC 获批 |
| 2 | 落地 C1：`zip.mjs` ZIP32 常量、`tar.mjs` 两遍流式编解码、`backup.mjs` 自动降级与原子恢复 | `node scripts/dev/fixtures.mjs --only multistack-scale-c1` 必须绿 | 步骤 1 |
| 3 | 落地 C2：`import-graph-workspace.mjs` (new)、`import-graph.mjs` 四栈解析与 `static-gates.mjs` 复用 | `node scripts/dev/fixtures.mjs --only multistack-scale-c2` 必须绿 | 步骤 1 |
| 4 | 落地 C3 + C4：`tool-owned.mjs`、`git.mjs`、`static-evidence-extractors.mjs` (new)、`static-analyzer.mjs`、`static-evidence.mjs`、`static-evidence-erd.mjs`、`visual-layout-diagrams.mjs`、`visual-render-svg.mjs` | `node scripts/dev/fixtures.mjs --only multistack-scale-c3` 与 `--only multistack-scale-c4` 必须绿 | 步骤 3 |
| 5 | 落地 C5 + C6：`profile-sniffer-packages.mjs`、`profile-sniffer-ci.mjs` (new)、`profile-sniffer.mjs`、`feature-map-cluster.mjs` (new)、`feature-map-graph.mjs`、`feature-map.mjs`、`repo-map.mjs`、`repo-map-helpers.mjs` | `node scripts/dev/fixtures.mjs --only multistack-scale-c5` 与 `--only multistack-scale-c6` 必须绿 | 步骤 4 |
| 6 | 落地 C7：`doc-locator.mjs` 无截断索引粗筛与未跟踪合并，运行 `node scripts/equip.mjs .` 同步 `.agents/skills/` | `node scripts/dev/fixtures.mjs --only multistack-scale-c7` 与 `node scripts/equip.mjs . --check` 必须绿 | 步骤 5 |
| 7 | 跑全套门禁、故障注入、行数（`<= 800L`）、无环（`SCC = 0`）与 `edit-gate --final` 验证 | `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/dev/verify-injections.mjs --jobs 4`、`node .agents/skills/dev-edit/scripts/edit-gate.mjs --changed --json` 全绿 | 步骤 6 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 既有自定义技能放行回归 | `isNonRuntimeArtifactPath` 误将 `.agents/skills/<custom>/` 在 `isStaticAnalysisExcludedPath` 中排除 | 显式参数 `preserveUserExtensions: true` 仅放行自定义扩展槽，由既有 `fixtures-diagram-deentropy.mjs` 守卫 |
| 单文件超过 800 行或产生循环依赖 | 直接在 `profile-sniffer.mjs`/`feature-map-graph.mjs`/`static-analyzer.mjs` 堆代码 | 按 SPEC 拆出 `import-graph-workspace.mjs`、`static-evidence-extractors.mjs`、`profile-sniffer-ci.mjs`、`feature-map-cluster.mjs` 四只读子模块并由 `preflight` + `edit-gate` 校验 |
| `tar.gz` 流式 FEXTRA 破坏第三方解压工具 | 非标准 gzip 头标志或校验字段错位 | 严格遵循 RFC 1952 `FLG.FEXTRA`（`0x04`）+ `XLEN` + `SI1/SI2/SLEN` 格式，并用 Node `gunzipSync` + `createGunzip` 双向实测 |

## 回滚预案

- **出问题时的第一步**：运行 `git revert <merge-sha>` 回退代码提交，切勿强推改写远端历史。
- **回滚用什么**：反向提交恢复 `scripts/` 与 `kit/skills/`，随后执行 `node scripts/equip.mjs .` 重新同步 `.agents/skills/`。
- **回滚之后要做什么**：运行 `node scripts/dev/preflight.mjs` 与 `node scripts/dev/fixtures.mjs` 确认基线全绿；旧版代码加载仓外 v3 `analysis-cache.json` 时会自动触发损坏自愈重建，无需手工删缓存。

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（已按 Round 1 Critique MF-1..MF-5 修订落盘，待 Round 2 独立复审与批准）
- **待拍板事项**：无
- **下一步第一件事**：交全新 Round 2 独立 Critique 代理（排除 `plan-slice-c-engine` 与 `crit-slice-c-r1`）对 `docs/archive/specs/261129-issue266-multistack-scale-analyzer-engine-spec.md` 执行 `doc-plan.mjs critique-scope --round 2` 与复审。

## 澄清与补充记录

- 已同步吸收 Round 1 Critique（`crit-slice-c-r1`）全部 5 项 Must-Fix（MF-1..MF-5），详见关联 SPEC 对应记录。

## 完成后的记录

- **实际验证命令与结果**：
  - `node scripts/dev/preflight.mjs`: PASS（0 项失败，43 项读数，SCC=0，全部脚本 <= 800L）
  - `node scripts/dev/fixtures.mjs --only multistack-scale`: PASS（7/7 项通过）
  - `node scripts/dev/fixtures.mjs`: PASS（719/719 项通过，0 失败）
  - `node scripts/dev/bench.mjs`: PASS（6/6 项预算内通过）
  - `node scripts/dev/verify-injections.mjs --jobs 4`: PASS（573/573 条故障注入全部捕获）
  - `node scripts/dev/merge-gate.mjs`: PASS（12/12 步全绿）
  - `node scripts/equip.mjs . --check`: PASS（`.agents/skills/` 与 `kit/skills/` 字节一致）
  - `node .agents/skills/dev-edit/scripts/edit-gate.mjs --mode verify --changed --json`: PASS（0 blockers）
- **文档同步检查**：已运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；已执行 `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs run --stale`（22/22 绿）；`govern-audit.mjs audit .` 与 `review.mjs .` 全绿；`docs/specs/` 与 `docs/todo/` 将随 `flow.mjs finalize` 成对归档同步提交。
- **遗留问题**：无。
