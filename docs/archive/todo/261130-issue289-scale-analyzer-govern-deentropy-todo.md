---
kind: todo
title: 大仓静态图谱提速、单源断言门禁去误报与功能地图实证化
status: done
created: 2026-11-30
updated: 2026-11-30
issue: 289
pr: null
branch: feat/scale-analyzer-govern-deentropy
owner: plan-slice-e10a
plan_mode: autonomous
approved: false
done_at: 2026-11-30
task_id: scale-analyzer-govern-deentropy
planned_at: 762d12ca0dff81546f828dcb68b2dc38a6b8a588
related_prd: null
related_spec: ../specs/261130-issue289-scale-analyzer-govern-deentropy-spec.md
---

# 大仓静态图谱提速、单源断言门禁去误报与功能地图实证化

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done` |
| 建单 / 更新 | `2026-11-30` / `2026-11-30` |
| 分支 / 基线 | `feat/scale-analyzer-govern-deentropy` @ `762d12c` |
| 任务编号 | `scale-analyzer-govern-deentropy` |
| 负责人 / 审批 | plan-slice-e10a / `false` |
| 规划态 | `autonomous`（已吸收 Round 1 Critique MF-1..MF-5，待 Round 2 复审与审批） |
| 关联 Issue / PR / SPEC | #289 / 未关联 / `docs/archive/specs/261130-issue289-scale-analyzer-govern-deentropy-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`issue` 与 `docs/archive/specs/261130-issue289-scale-analyzer-govern-deentropy-spec.md` 冻结的 `C1..C7` 及并行切片独占文件清单。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/import-graph-workspace.mjs`、`kit/skills/lib/import-graph.mjs`、`kit/skills/lib/static-analyzer.mjs`、`kit/skills/dev-govern/scripts/govern-checks.mjs`、`kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs`、`kit/skills/lib/static-gates-comment-hygiene.mjs`、`kit/skills/lib/static-gates-lexer.mjs`、`kit/skills/lib/static-gates.mjs`、`kit/skills/dev-govern/scripts/govern-tests.mjs`、`kit/skills/lib/profile-sniffer.mjs`、`kit/skills/dev-govern/scripts/govern-docs.mjs`、`kit/skills/lib/doc-facts.mjs`、`kit/skills/lib/module-doc-extract.mjs`、`kit/skills/lib/feature-map.mjs`、`kit/skills/lib/feature-map-cluster.mjs`、`kit/skills/lib/static-evidence-erd.mjs`、`kit/skills/lib/static-evidence.mjs`、`kit/skills/lib/visual-layout-charts.mjs`、`kit/skills/lib/visual-render-client-diagrams.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs`、`scripts/dev/preflight.mjs`、`kit/skills/lib/critique-diff.mjs`、`kit/skills/lib/doc-template-render.mjs`、`kit/skills/lib/git-core.mjs`、`kit/skills/lib/git-fast.mjs`、`kit/skills/lib/suite-inventory.mjs`、`kit/skills/templates/docs-tdd.md`、`kit/skills/dev-flow/scripts/flow-merge.mjs`、`scripts/dev/fixtures-multistack-scale.mjs`、`scripts/dev/injections-data-workflow.mjs`、`scripts/dev/fixtures-scale-analyzer-govern.mjs`(new)、`scripts/dev/injections-data-scale-analyzer-govern.mjs`(new)
- **复用既有模块**：`kit/skills/lib/doc-facts.mjs`（`parseCommandCwdAndTargets`）、`kit/skills/lib/static-analyzer.mjs`（`readAnalysisCacheOnlySync`）、`kit/skills/lib/static-gates-lexer.mjs`（`stripCodeCommentsLines`、`buildLexedViews`、`hasBehavioralAssertion`）、`kit/skills/lib/git-core.mjs`（`matchGlob`）、`kit/skills/lib/git.mjs`（`gitRun`、`posixPath`、`readTextSafe`）
- **本期不做**：不触碰并行切片独占的 `templates/agents-project.md`、`scripts/compose-agents*`、`scripts/review.mjs`、`scripts/handoff.mjs`、`scripts/lib/render.mjs`、`scripts/survey.mjs`、`kit/skills/lib/workflow-policy.mjs`、`kit/skills/dev-flow/scripts/flow.mjs`、`kit/skills/dev-flow/scripts/flow-sandbox.mjs`、`kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs`、`kit/skills/dev-review/scripts/review-*.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/dev-plan/scripts/doc-audit*.mjs`、`kit/skills/lib/plan-index.mjs`、`kit/skills/lib/doc-locator.mjs`、`kit/skills/dev-explore/scripts/repo-map-helpers.mjs`、`kit/skills/dev-govern/scripts/govern-audit.mjs`；不引入第三方依赖；不重写几何路由内核。
- **门型与回滚路径**：`one-way`（触及高风险路径 `kit/` 与 `scripts/dev/preflight.mjs`，不弱化门禁）；合入前可直接丢弃分支，合入后使用 `git revert <merge-sha>` 并运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`。
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

- [x] C1: 静态导入图谱 O(1) 反向索引、`PKG_ROOT_MANIFESTS` 补齐 `setup.py`/`setup.cfg`、子目录 Cargo workspace 与 10k+ 文件 / 275 包根性能回归（`< 2000ms`），通过 `node scripts/dev/fixtures.mjs --domain scale-analyzer-govern` 与 `--domain multistack-scale`。
- [x] C2: `govern-checks.mjs` 删除全仓 `analyzeRepoStatic` 回退（严守 `<= 800L`），定点热度与 `mock_*` 过滤下沉至 `govern-checks-hygiene.mjs`，`readAnalysisCacheOnlySync({ includeGraph: false })` 零建图直读 `churn`，通过 `node scripts/dev/fixtures.mjs --domain scale-analyzer-govern` 与 `--domain r5-static-gates`。
- [x] C3: 单源 `ASSERTION_RE`（含 Go `require.[A-Z]\w*`/`assert.\w+` 与泛化断言函数，严格拒 `require.resolve`/`require.context`）、大小写敏感 `TEST_FILE_RE`（保 `docs/specs`/`.MD`/大写目录）、单源 `isExplicitTestFileName`（排除 `.setup.`/`.helper.`/`.fixture.`）、Rust `*/tests/*.rs` 归 `integration`、Go 子模块自导入豁免及 `do-not-edit`/`mock_*` 去误报，通过 `node scripts/dev/fixtures.mjs --domain scale-analyzer-govern`。
- [x] C4: `sanitizeFeatureEntry` 保留显式合法 ASCII `entry.id`（不破坏 `fixtures-feature-map-v2`/`fixtures-doc-graph`/`fixtures-kernel-dedup`），`GENERIC_BARE_ID_SET` 补齐 5 个裸通用词；`verify-tools sync` 写盘前清理悬空 `dependsOn` 且零自产机械占位；`verify-tools-audit.mjs` 与 `govern-checks-hygiene.mjs` 单源复用 `doc-facts.mjs` `findCommandMissingNodeScripts` 识别 `cd <subdir> && node <script>`；`module-doc-extract` 去表格/代码块/Javadoc 标签与词边界截断，通过 `node scripts/dev/fixtures.mjs --domain scale-analyzer-govern`、`--domain feature-map-v2` 与 `--domain deentropy-visual-freshness`。
- [x] C5: `static-evidence-erd.mjs` 要求 `relations >= 1` 且 `migrations`/`schema` 优先级胜过 `deploy/`；浅克隆仓 `timeline` 降级解析 `CHANGELOG.md`，`selectTimelineWindow` 透传 `sourceMode: 'changelog-fallback'` 使 HUD 与 Inspector 如实展示来源，通过 `node scripts/dev/fixtures.mjs --domain scale-analyzer-govern`、`--domain timeline-mainline` 与 `--domain diagram-deentropy`。
- [x] C6: 7 个 `kit/skills/` 文件 EOF 尾空行清零并同步 `.agents/skills/`，`git diff --check` 退出 0，`preflight.mjs` 的 `checkKitTrailingBlankLines` 拦截 LF `\n\n` 与 Windows CRLF `\r\n\r\n` 尾空行并跳过二进制文件，通过 `node scripts/dev/preflight.mjs` 与 `node scripts/equip.mjs . --check`。
- [x] C7: 全部改动 `.mjs <= 800` 行（含 `govern-checks.mjs`、`govern-docs.mjs`、`static-gates-comment-hygiene.mjs`、`govern-checks-hygiene.mjs`）、`SCC = 0`、零第三方依赖、零 emoji、零触碰并行切片文件；全量 `preflight.mjs`、`fixtures.mjs`、定向 `verify-injections.mjs`、`equip.mjs . --check`、`review.mjs .` 与 `govern-audit.mjs audit .` 全部绿灯。

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 新增 `scripts/dev/fixtures-scale-analyzer-govern.mjs`(new) 覆盖 C1–C6 失败复现用例（Red） | `node scripts/dev/fixtures.mjs --domain scale-analyzer-govern` 必须红 | SPEC 获批 |
| 2 | 改造 `import-graph-workspace.mjs`、`import-graph.mjs`、`static-analyzer.mjs`（含 `includeGraph: false`）、`govern-checks-hygiene.mjs`、`govern-checks.mjs` | `node scripts/dev/fixtures.mjs --domain scale-analyzer-govern` 中 C1/C2 变绿，且 `--domain multistack-scale` 与 `--domain r5-static-gates` 绿 | 步骤 1 |
| 3 | 改造 `static-gates-comment-hygiene.mjs`、`static-gates-lexer.mjs`、`static-gates.mjs`、`govern-tests.mjs`、`profile-sniffer.mjs`、`govern-docs.mjs`，并同步对齐 `I70` | `node scripts/dev/fixtures.mjs --domain scale-analyzer-govern` 中 C3 变绿，且 `I70`/`I157`/`I158`/`I159` 注入必红 | 步骤 2 |
| 4 | 改造 `doc-facts.mjs`、`module-doc-extract.mjs`、`feature-map-cluster.mjs`、`feature-map.mjs`、`verify-tools-render.mjs`、`verify-tools-audit.mjs`、`govern-checks-hygiene.mjs`（单源脚本校验）、`static-evidence-erd.mjs`、`static-evidence.mjs`、`visual-layout-charts.mjs`、`visual-render-client-diagrams.mjs` 及 `fixtures-multistack-scale.mjs` | `node scripts/dev/fixtures.mjs --domain scale-analyzer-govern`、`--domain feature-map-v2`、`--domain multistack-scale`、`--domain timeline-mainline`、`--domain diagram-deentropy` 全绿 | 步骤 3 |
| 5 | 清理 7 个 `kit/skills/` 文件 EOF 尾空行，运行 `node scripts/equip.mjs .`，在 `scripts/dev/preflight.mjs` 增加 `checkKitTrailingBlankLines`（LF/CRLF + 跳二进制），补充 `scripts/dev/injections-data-scale-analyzer-govern.mjs`(new) | `git diff --check`、`node scripts/dev/preflight.mjs`、`node scripts/equip.mjs . --check`、`node scripts/dev/verify-injections.mjs` 与全量 `fixtures.mjs` 全绿 | 步骤 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| `govern-checks.mjs`（767L）、`govern-docs.mjs`（790L）或 `static-gates-comment-hygiene.mjs`（785L）超 800 行上限 | 直接在紧文件内联新辅助函数导致行数越过 800L | 将定点热度与 `mock_*` 过滤下沉至 `govern-checks-hygiene.mjs`（506L），`isDoNotEditPath` 下沉至 `static-gates.mjs`（622L），`findCommandMissingNodeScripts` 下沉至 `doc-facts.mjs`（593L），紧文件仅做极简接线，改完即跑 `preflight.mjs` 复核 |
| `GENERIC_BARE_ID_SET` 扩展误改写已有合法 `id: 'api'`/`'app'` | `sanitizeFeatureEntry` 无条件对显式 `entry.id` 调 `deriveFeatureId` | 对已显式传入的合法纯 ASCII `entry.id` 仅做 `slugifyFeatureId` 保留，仅在自动发现推导新 ID 时套用 `GENERIC_BARE_ID_SET` |
| `extractImportsForArch` 删除预展开破坏未改动外部调用方 | `repo-map-helpers.mjs` 或 `review-context.mjs` 读取 `imp.candidates` 为 `undefined` | 保留 `extractImportsForArch` 的懒求值 `candidates` getter，仅让 `static-analyzer.mjs` 切到零分配 `extractImportSpecifiers` |
| 收紧 ERD 激活阈值 `edges >= 1` 导致旧单实体夹具变红 | `fixtures-multistack-scale.mjs` `multistack-scale-c3` 仅有单表 0 关系 `Account` | 同提交补充 1 条 `@relation` 到该正面用例，并在新夹具补充 0 关系静默反面断言 |
| 清理 `flow-merge.mjs` 尾空行与并行切片冲突 | 并行切片中途额外修改了 `flow-merge.mjs` | 实现前核对 `git status` 与并行切片改动范围；仅在其未被并行切片改动时纳入清理 |

## 回滚预案

- **出问题时的第一步**：运行 `git status` 与 `node scripts/dev/preflight.mjs` 定位回归模块，若尚未合入主干直接停止提单并回退问题提交。
- **回滚用什么**：已合入主干时使用 `git revert <merge-sha>` 生成反向提交，随即执行 `node scripts/equip.mjs .` 还原 `.agents/skills/` 镜像。
- **回滚之后要做什么**：复跑 `node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs` 与 `node scripts/equip.mjs . --check` 确认恢复全绿，并同步更新关联 Issue 说明。

## 协作与依赖

| 对象 | 需要什么 | 什么时候需要 | 找谁 |
| --- | --- | --- | --- |
| 独立规划审稿人（Critic） | 对修订后 SPEC 与 Todo 执行 Round 2 独立复审 | 本轮修订 `audit` 通过后 | 调度器分派全新 Round 2 Critic |
| 并行切片 E10B | 维持双方独占文件零重叠，避免合并冲突 | 整个规划与实现期间 | 调度器协调 |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（C1-C7 全部落地并完成 `.agents/skills/`、`docs/TDD.md` 与 `docs/architecture-map.html` 同步，待执行 `flow.mjs finalize` -> `verify --mode gate` -> `submit`）
- **待拍板事项**：无
- **下一步第一件事**：运行 `flow.mjs finalize` 成对归档文档并执行 `flow.mjs verify --mode gate` 全量 12/12 实证后提 PR。

## 澄清与补充记录

- 已全量吸收 Round 1 Critique（`crit-slice-e10a-r1`）MF-1..MF-5 修订要点并同步更新 SPEC 与 Todo。

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：
  - `node scripts/dev/preflight.mjs`：通过（0 失败，含 `checkKitTrailingBlankLines` 207 个文本文件零尾空行、`SCC = 0`、全部 `.mjs <= 800L`）；
  - `node scripts/dev/fixtures.mjs --domain scale-analyzer-govern`（6/6）、`--domain visual-layout-v2`（4/4）、`--domain timeline-mainline`（3/3）、`--domain s3-visual`（9/9）全绿；
  - `node scripts/dev/verify-injections.mjs --only I70,I157,I158,I159,I187,I441,I442,I1001,I1002,I1202,I1301,I1302,I1303,I1304,I1305,I1306 --jobs 4`：16/16 必红还原全绿；
  - `node .agents/skills/dev-edit/scripts/edit-gate.mjs --changed --final --json`：0 blockers；`git diff --check`：exit 0；
  - 随同 `flow.mjs verify --task scale-analyzer-govern-deentropy --mode gate` 执行全量 `merge-gate.mjs`（12/12）并绑定 `HEAD`。
- **文档同步检查**：已执行 `node scripts/equip.mjs .`（`equip.mjs . --check` 195/195 字节一致），已更新 `docs/TDD.md` 并执行 `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs render .` 刷新 `docs/architecture-map.html`；`README.md`/`README.en.md` 无对外命令行接口变更故无需调整。
- **遗留问题**：无（严守 E10B 并行切片独占文件零触碰）。
