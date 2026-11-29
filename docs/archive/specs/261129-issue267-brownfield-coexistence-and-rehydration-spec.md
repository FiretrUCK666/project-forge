---
kind: spec
title: 存量企业仓无损共存去噪、多平台模板水合与协调者全量机械重注入
status: implemented
tier: L3
created: 2026-11-29
updated: 2026-11-29
issue: 267
pr: null
branch: feat/brownfield-coexistence-and-rehydration
owner: plan-slice-d-coexistence
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=crit-slice-d-r2, round=2, sha=1c299b020c54, summary=Round 1 全部5项Must-Fix已逐项实查闭合，arch-rules/SCC=0/800L/Slice C零重叠均验真通过，准予进入approve与实施)"
related_prd: null
related_todo: ../todo/261129-issue267-brownfield-coexistence-and-rehydration-todo.md
high_risk_paths: [scripts/lib/, templates/, kit/, .github/workflows/]
task_id: brownfield-coexistence-and-rehydration
depends_on: []
scope_files: [kit/skills/lib/session-orient.mjs, kit/skills/dev-flow/scripts/flow.mjs, kit/skills/dev-flow/scripts/flow-next.mjs, kit/skills/dev-flow/scripts/flow-inspect.mjs, kit/skills/dev-flow/scripts/flow-start-helpers.mjs, kit/skills/lib/workflow-policy-next.mjs, kit/skills/lib/doc-slice-graph.mjs, kit/skills/lib/plan-index.mjs, kit/skills/dev-plan/scripts/doc-plan.mjs, kit/skills/dev-plan/scripts/doc-plan-brief.mjs, kit/skills/dev-plan/scripts/doc-plan-ops.mjs, kit/skills/dev-plan/scripts/doc-audit.mjs, kit/skills/dev-plan/scripts/doc-audit-helpers.mjs, kit/skills/dev-plan/scripts/triage-rules.mjs, kit/skills/lib/visual-brief-store.mjs, kit/skills/lib/cli.mjs, scripts/dev/cli-parity.mjs, scripts/lib/survey-workspace.mjs, scripts/equip.mjs, scripts/lib/agents-defaults.mjs, scripts/compose-agents.mjs, scripts/lib/protocol.mjs, scripts/lib/agents-sections.mjs, scripts/handoff.mjs, scripts/review.mjs, scripts/lib/review-helpers.mjs, scripts/survey.mjs, scripts/lib/render.mjs, scripts/lib/survey-ecosystem.mjs, templates/githooks-pre-push.sh, kit/skills/lib/doc-facts.mjs, scripts/lib/claims.mjs, kit/skills/dev-govern/scripts/govern-docs.mjs, kit/skills/dev-govern/scripts/govern-evergreen.mjs, kit/skills/lib/markdown-scan.mjs, kit/skills/lib/doc-graph.mjs, kit/skills/dev-govern/scripts/govern-checks.mjs, kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs, kit/skills/dev-govern/scripts/govern-audit.mjs, kit/skills/dev-govern/scripts/govern-state.mjs, kit/skills/dev-govern/scripts/govern-retro.mjs, kit/skills/lib/credential-scan.mjs, kit/skills/lib/profile.mjs, kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs, kit/skills/lib/platform-registry.mjs, kit/skills/lib/issue-template-hydrate.mjs, kit/skills/lib/pr-template-hydrate.mjs, kit/skills/lib/escalation.mjs, .github/workflows/check.yml, scripts/dev/fixtures-brownfield-coexistence.mjs, scripts/dev/fixtures.mjs]
---

# 存量企业仓无损共存去噪、多平台模板水合与协调者全量机械重注入 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented` |
| 规划级别 | `L3`（跨模块治理引擎、协作流与多平台模板契约改造；经独立 Critique 与 `approve` 后实施） |
| 创建 / 更新 | `2026-11-29` / `2026-11-29` |
| 分支 / Issue / PR | `feat/brownfield-coexistence-and-rehydration` / #267 / 未关联 |
| 负责人 / 内审状态 | plan-slice-d-coexistence / `passed` |
| 规划态 | `autonomous`（需求边界、根因行号与 C1–C8 判据已全部冻结，无待拍板问题） |
| 关联 PRD / Todo | 无（独立 L3 切片 D） / `docs/archive/todo/261129-issue267-brownfield-coexistence-and-rehydration-todo.md` |

- **变更一句话**：系统性消除存量企业仓（多栈 Monorepo、76k 文件超大型仓、百级自有技能仓、GitLab/GitHub/Gitea/Forgejo 混合托管仓）在勘察、装配、治理审计、多平台模板水合与多任务协调重注入上的高误报、性能瓶颈与上下文断层，并坚持减法单源、零精简阉割、零第三方依赖、所有 `.mjs <= 800` 行与 `SCC = 0`。

## 系统变更全景

```mermaid
flowchart LR
  S["勘察与装配"] --> C["单源契约与去噪"]
  C --> G["流式审计与水合"]
  G --> O["协调全量重注入"]
  O --> F["双向回归夹具"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/session-orient.mjs`、`kit/skills/dev-flow/scripts/flow-next.mjs`、`flow-inspect.mjs`、`flow-start-helpers.mjs`、`flow.mjs`、`kit/skills/lib/workflow-policy-next.mjs`、`kit/skills/lib/doc-slice-graph.mjs`、`kit/skills/lib/plan-index.mjs` | 改造 | 协调者全态单源全量 Re-Hydration、`!opts.handoff` 派发 `[NEXT STEP]` 指向 `--handoff`、`plan-index` worktree 优先去重与 `filesByTask`/`scope_files` 合并、`.agents/` 镜像排重 |
| `kit/skills/dev-plan/scripts/doc-plan-brief.mjs`、`triage-rules.mjs`、`doc-audit.mjs`、`doc-audit-helpers.mjs`、`doc-plan.mjs`、`doc-plan-ops.mjs`、`kit/skills/lib/visual-brief-store.mjs`、`kit/skills/lib/cli.mjs`、`scripts/dev/cli-parity.mjs` | 改造 | Living Visual Brief 防空壳与短可读 ASCII+hash 键（兼读旧中文名）、`--files 0` 跳过脏工作区采集与只读调研直通 Case 1、安全兄弟套件自感知（不击穿 C10 且重写可执行路径）、`GLOBAL_FLAGS` 注册 `out` 与 `--out <file>` UTF-8 原子写盘 |
| `scripts/lib/survey-workspace.mjs`、`scripts/equip.mjs`、`scripts/lib/agents-defaults.mjs`、`scripts/compose-agents.mjs`、`scripts/lib/protocol.mjs`、`scripts/lib/agents-sections.mjs`、`scripts/handoff.mjs`、`scripts/review.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/survey.mjs`、`scripts/lib/render.mjs`、`scripts/lib/survey-ecosystem.mjs`、`templates/githooks-pre-push.sh` | 改造 | `gitignore(5)` 父目录 4 行解锁、遮蔽告警折叠、百级技能摘要化、受管 24KB 精准预警、收紧 `Build` 关键字、Git Index 统计去 20k 截断、`--markdown` 4KB 摘要头、子包命令隔离与可配置受保护分支 |
| `kit/skills/lib/doc-facts.mjs`、`scripts/lib/claims.mjs`、`kit/skills/dev-govern/scripts/govern-docs.mjs` | 减法重构 | 删除 `govern-docs.mjs:75-171` 重复路径校验器，抽 CWD 感知单源解析入 `kit/skills/lib/doc-facts.mjs` 供 `claims.mjs` 与 `govern-docs.mjs` 共用 |
| `kit/skills/dev-govern/scripts/govern-evergreen.mjs`、`kit/skills/lib/markdown-scan.mjs`、`kit/skills/lib/doc-graph.mjs`、`kit/skills/dev-govern/scripts/govern-checks.mjs`、`govern-checks-hygiene.mjs`、`govern-audit.mjs`、`govern-state.mjs` | 改造 | 存量文档去噪（`related_*` 双基解析、PF frontmatter 作用域、非长青目录与容器路径豁免、GFM 锚点兼容、目录级 basename 豁免）、删除 `createFileContentCache` 改流式单遍管线、YAML 步级 `pull_request_target` 核验与 `byRule` 聚合输出 |
| `kit/skills/lib/credential-scan.mjs`、`kit/skills/lib/profile.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs` | 改造 | PEM 公钥/证书首行与 `*.pub.pem` 豁免、低熵占位过滤、扫描报告与 benchmark 语料降级 `info`、`arch-rules` 分号兼容与解析诊断告警、`blindSpots` 按 cluster 聚合 |
| `kit/skills/lib/platform-registry.mjs`、`kit/skills/lib/issue-template-hydrate.mjs`、`kit/skills/lib/pr-template-hydrate.mjs`、`kit/skills/lib/escalation.mjs`、`kit/skills/dev-govern/scripts/govern-retro.mjs`、`.github/workflows/check.yml` | 改造 | 多平台 Issue/MR 模板发现与 YAML Issue Forms 解析、缺标签自动降级重试、修复 `retro` 模板 `defectClass`/`module` 槽位错填并排除 `.pf-manifest.json` 热点、CI `pull_request` 去重触发 |
| `scripts/dev/fixtures-brownfield-coexistence.mjs`(new)、`scripts/dev/fixtures.mjs` | 新增 / 挂载 | 覆盖 C1–C7 全部正反双向断言的独立回归夹具套件 |

## 一、背景与边界声明

### 真实痛点与目标

在多栈存量企业仓（如 Java/Maven + Vue/Vite 混合仓、25k 文件 Go/TS Monorepo、76k 文件超大仓、4k+ 文件 Rust Cargo Workspace 与多平台 GitLab/GitHub 协作仓）的端到端盲测中，暴露出七类结构性痛点：

1. **协调者活跃态上下文失焦**：`kit/skills/dev-flow/scripts/flow-next.mjs` 第 429 行仅在 `phase === 'idle'` 时构造 `buildSessionOrientation`，多任务 `ambiguous` 与单活跃任务态及 `flow inspect` 缺失完整的 `AGENTS.md` 高维原则、预初始化讨论（`decisions`/`nonGoals`/`deadEnds`/`facts`）、`contextBrief` 与待消化 `retro` 提醒；派发子代理时 `[NEXT STEP]` 未默认带 `--handoff`；`kit/skills/lib/doc-slice-graph.mjs` `collectPlanDocs` 默认 `includeWorktrees: false` 且 `DERIVED_MANIFEST_PATHS` 未排除 `.agents/` 生成镜像，导致隔离规划切片无法自动并入 `Wave 1 (parallel)`。
2. **Living Visual Brief 空壳与 Windows 乱码**：`doc-plan-brief.mjs` 在 `triage` 阶段未填 `goals`/`affectedDomains` 却强推 `[SHOW USER]` 空壳简报；`visual-brief-store.mjs:50` `sanitizeBriefKey` 允许长中文字符导致 `file://` URL 经百分号编码长达 310–340 字符；`triage-rules.mjs` 未放行 `--files 0` 与只读调研直通 `Case 1`；`cli.mjs:355` `resolveAvailableSkills` 在未装配 `.agents/skills/` 时不识别自身兄弟套件，导致运行 `doc-plan` 却自称「未装配 dev-plan」；Windows PowerShell 管道重定向受 CP936 影响产生乱码。
3. **存量仓共存与超大规模截断**：`survey-workspace.mjs:691` 对 `.agents/` 父目录级忽略规则只建议追加 2 行子目录放行（违反 `gitignore(5)` 父目录未解锁规则）；`equip.mjs:584` 展开多条重复遮蔽告警；`agents-defaults.mjs:242` `customSkillsBlock` 在百级技能仓下撑爆 24KB 受管预算；`compose-agents.mjs` 对总字节接近 30KB 发出误导告警；`agents-sections.mjs:192` 的单词 `'Build'` 易被 1 行 `Build guidelines` 吞掉整节；`survey-workspace.mjs:348,418` 与 `handoff.mjs:48` 存在 20,000 文件硬截断；`survey-ecosystem.mjs:436-438,629` 子包命令污染根 `s.commands` 且截断 `workspace.packages` 丢 `totalCount`；`templates/githooks-pre-push.sh` 只保护单一默认分支，无法兼容 `main`/`dev` 双保护分支。
4. **重复路径解析器与多包 `cd <subdir>` 误报**：`govern-docs.mjs:75-171` 与 `scripts/lib/claims.mjs` 存在两套平行路径提取逻辑，且均未跟踪 `cd <dir>`、`(cd <dir> && ...)`、`--prefix`、`-C`、`mvn -f` 等有效工作目录，导致多子包 `AGENTS.md` 与 `Dev Profile`（`smoke-verify`）大面积误报不存在路径与缺失脚本。
5. **存量企业仓 `dev-govern` 高误报与 76k 仓 GC 抖动**：`govern-docs.mjs:657` 仅按相对当前文档目录校验 `related_*`；对非 PF 托管文档误施 PF frontmatter/归档门禁且全仓扫 Mermaid/死链；`doc-graph.mjs:705` 对目录作用域文件名（`README`/`SKILL`/`index`/`AGENTS`/`CHANGELOG`）误报重复权威；`govern-checks.mjs:42` 常驻 `createFileContentCache` 在 76k 仓引发 GB 级内存与 GC 抖动；`govern-checks.mjs:266` 的裸正则对注释与非 checkout step 误报 `pull_request_target` 假 `critical`；`govern-checks-hygiene.mjs:143` 在仅有自有技能目录时误报 `hygiene.manifest.missing`；`govern-audit.mjs` 无聚合上限导致 8.4MB 扁平输出。
6. **凭据误报、`arch-rules` 分号吞错与 `blindSpots` 刷屏**：`credential-scan.mjs:140` 未区分 `.pem`/`.crt`/`.pub` 公私钥头与低熵重复占位符；`profile.mjs:66` 仅按 `,， ` 拆 `arch-rules` 且静默丢弃无法解析规则；`verify-tools-audit.mjs:134` 逐条平铺未映射入口导致 190 条刷屏。
7. **多平台模板缺失与 `escalation`/`retro`/CI 缺陷**：`issue-template-hydrate.mjs` 仅读 `.github/ISSUE_TEMPLATE/*.md`，不支持 GitHub YAML Issue Forms（`*.yml`/`*.yaml`）、GitLab `.gitlab/issue_templates/*.md` 与 Gitea/Forgejo；`escalation.mjs:603` 遇远端仓库缺自定义标签直接失败；`govern-retro.mjs:147` 存在 `defectClass` 混入 `module` 槽位且热点未排除 `.pf-manifest.json`；`.github/workflows/check.yml:17` 含 `edited` 导致改标签/正文重复触发 6 矩阵 CI。

### 要改什么 / 不改什么 / 本期不做

- **要改什么**：完整交付 C1–C8 涉及的共存去噪、单源路径解析、流式单遍审计、多平台模板水合、协调者全量机械重注入、CI 去重触发与正反双向回归夹具。
- **不改什么**：严禁触碰并行切片 C 独占文件（`scripts/backup.mjs`、`scripts/lib/tar.mjs`、`scripts/zip.mjs`、`kit/skills/lib/import-graph.mjs`、`kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/static-evidence*.mjs`、`kit/skills/lib/profile-sniffer*.mjs`、`kit/skills/dev-explore/scripts/repo-map*.mjs`、`kit/skills/lib/feature-map*.mjs`、`kit/skills/lib/doc-locator.mjs`）；不改变 `.pf-manifest.json` v3 账本 schema 版本号、不弱化任何现有安全门禁或自检断言。
- **本期不做**：不引入任何第三方 npm 依赖（不引入外部 YAML 解析库，YAML Issue Forms 仅用零依赖受限解析器覆盖标准 GitHub Form schema）；不重做静态导入图或架构图布局引擎（归切片 C）；不更改 `SKILL.md` 的四步编排协议或对特定 AI 宿主名称做硬编码适配。
- **复用既有模块**：复用 `kit/skills/lib/session-orient.mjs`（`buildSessionOrientation`）、`kit/skills/lib/doc-facts.mjs`（跨层纯函数原语）、`kit/skills/lib/markdown-scan.mjs`（`scanLines`/`slugifyHeading`/`extractHeadingSlugs`）、`kit/skills/lib/doc-frontmatter.mjs`（`parseDocFrontmatter`/`isManagedPlanDoc`/`readYamlBlockScalar`）、`kit/skills/lib/platform-registry.mjs`（`PR_TEMPLATE_PATHS`/`PR_TEMPLATE_DIRS`）、`kit/skills/lib/git-fast.mjs`（`readGitIndexPathsFast`）、`kit/skills/lib/git.mjs`（`writeAtomic`/`posixPath`）与 `scripts/lib/protocol.mjs`（`measureAgentsBytes`/`AGENTS_MANAGED_MAX_BYTES`）。
- **架构基线关系**：严格遵循 `docs/TDD.md` 单向分层与 `AGENTS.md` `arch-rules`（`kit/**` 绝不导入 `scripts/lib/**` 或 `scripts/dev/**`，反方向由 `scripts/lib/claims.mjs` 导入 `kit/skills/lib/doc-facts.mjs`）；全仓零循环依赖（`SCC = 0`）、所有 `.mjs <= 800` 行、零第三方依赖、零 emoji。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **C1 协调者全量机械重注入与波次排重**
   - 在 `kit/skills/lib/session-orient.mjs` 新增并导出单源函数 `buildCoordinatorRehydration(mainRoot, { activeTask, selectedPaths, selectedKeywords, retroHint, concurrencyRadar } = {})` 与 `formatCoordinatorRehydrationBlock(rehydration, mainRoot)`，由 `buildSessionOrientation` 与 `flow-next.mjs`、`flow-inspect.mjs` / `flow.mjs` 共用同一份完整组装逻辑，**禁止任何精简或二次拷贝**：
     - 完整 `principleLines`（`readAgentsPrincipleLines(mainRoot)` 全量输出）；
     - 完整 `activeTopics` / `preInit`（全部 `facts`、`decisions[]`、`nonGoals[]`、`deadEnds[]`、`anchors[]`、`open`）；
     - 完整 `contextBrief`（全部 `evergreenToc`、`doc-locate --section` 跳读命令与 `matchedFlows`）；
     - 完整 `concurrencyRadar`（`formatConcurrencyRadarLines`）；
     - 完整 `stuck` 卡点列表与 `retroHint` / `remediationTodos` 待消化提醒。
   - `flow-next.mjs` 在 `idle`、`ambiguous` 与单活跃任务态均注入该完整 Re-Hydration 块（文本直出，JSON 附带完整 `rehydration` 字段）；`flow-inspect.mjs` `inspectWorkspace` 在非 `lightStart` 模式下附带同一份 `rehydration` 并在 `flow.mjs` `inspect` 文本输出中完整渲染（`flow-inspect.mjs` 现有 795 行，须将 `resolveLocalBranchRef` 等辅助抽至 `kit/skills/dev-flow/scripts/flow-start-helpers.mjs` 以确保 `flow-inspect.mjs <= 785` 行）。
   - `workflow-policy-next.mjs` 与 `flow-next.mjs`（含 `flow-next.mjs:397` 处 `plan-next.mjs` 对 `planning` 阶段的 `command` 覆写）：严格遵守 `scripts/dev/cli-parity.mjs` 的参数注册边界，绝不向未注册 `--handoff` 的命令（如 `flow explore`、`flow rework`、`review-pack`、`git status`）强拼 `--handoff`；当 `!opts.handoff` 且下一步指向派发独立子代理阶段（`planning`、`needs-explore`、`implementing`、`needs-rework`、`needs-review` 或 `ambiguous` 下的单任务续推）时，`[NEXT STEP]` 直接输出 `node ".agents/skills/dev-flow/scripts/flow.mjs" next --task <id> --handoff`（无活跃任务的 `planning`/`inFlightPlan` 输出 `node ".agents/skills/dev-plan/scripts/doc-plan.mjs" next --file "<rel>" --handoff`；`ambiguous` 并行波次输出 `node ".agents/skills/dev-flow/scripts/flow.mjs" batch plan --tasks <ids> --handoff`）；当调用方已带 `--handoff` 时才输出该子代理对应的实际执行命令。
   - `kit/skills/lib/plan-index.mjs` 与 `kit/skills/lib/doc-slice-graph.mjs`：
     - `plan-index.mjs` 在 `buildIndexedDocEntry` 补齐 `updated: data.updated ?? null`，在 `resolvePlanDocRoots` / `indexPlanDocs` 支持 `preferWorktrees`（当 `includeWorktrees: true` 且从主仓调用时使 `.worktrees/impl-*` 优先于主仓旧副本，并配合 `dedupeByFreshness: true`）；
     - `doc-slice-graph.mjs` `collectPlanDocs(repoRoot, { includeWorktrees = true } = {})` 开启 `{ includeArchive: true, includeWorktrees, dedupeByFreshness: true, preferWorktrees: true }` 读取各隔离 worktree 的最新 SPEC `scope_files` 与 `depends_on`；
     - `buildMultiTaskWavePlan(activeTasks, filesByTask)` 将 `filesByTask?.[t.taskId]` 与 `t.files`/`t.scopeFiles` **取并集合并**（禁止 `filesByTask?.[t.taskId] ?? ...` 用空数组抹杀 SPEC `scope_files`）；新增单源 `isGeneratedMirrorScopePath(p)` 排除 `.agents/`（含 `.agents/skills/**` 与 `.agents/skills/.pf-manifest.json`），在 `checkWaveScopeOverlap`、`filesOverlapMatchers` 与 `flow-next.mjs` `multiTaskFiles` 中统一过滤，确保互不重叠切片自动归为 `Wave 1 (parallel)`。

2. **C2 Living Visual Brief 防空壳、`triage` 只读直通、套件自感知与 `--out`**
   - `kit/skills/lib/visual-brief-store.mjs`：`sanitizeBriefKey(raw)` 对包含非 ASCII（如中文）或超长字符串提取可读 ASCII slug（最长 36 字符，无 ASCII 时用 `topic` 前缀）并拼接 6 位 `sha256Text(raw).slice(0, 6)`（如 `tenant-log-mask-a1b2c3` 或 `topic-9f3c2e`），保证生成文件路径纯 ASCII 短名；同时在 `readBriefSidecar(mainRoot, briefKey)`（第 307 行）显式增加旧未哈希中文文件名回退查盘（`legacySanitizeBriefKey(briefKey).json`），保证历史简报 100% 兼容可读；新增导出 `hasSubstantiveBriefContent(sidecar)` 判断 `goals`/`affectedFeatures`/`affectedDomains`/`decisions`/`openQuestions`/`prototypes` 是否非空。
   - `kit/skills/dev-plan/scripts/doc-plan-brief.mjs`：第 169 行在 `filesNum === 0`（显式 `--files 0`）时跳过 `gitStatusPorcelainZ(repoRoot)` 自动采集，避免工作区既有脏文件污染只读分流；`handleTriageSubcommand` 调用 `upsertVisualBrief` 时自动写入 `goals: [summary.slice(0, 240)]` 并基于 `triagePaths` 提取顶层域/子包名填入 `affectedDomains`；若 `goals`/`affectedFeatures`/`decisions`/`openQuestions` 仍全空，**不设置 `result.showUserNotice` 且不输出 `[SHOW USER]`**。
   - `kit/skills/dev-plan/scripts/triage-rules.mjs` 与 `doc-audit.mjs`：新增 `READONLY_RESEARCH_RE = /(?:只读调研|仅调研|判断是否需要|评估是否需要|仅评估|只看代码|read-?only(?:\s+(?:research|audit|check|analysis))?)/i`；将只读调研判定逻辑下沉至 `triage-rules.mjs`（`doc-audit.mjs` 仅 2–3 行消费 `signals.readOnlyResearch`，必要时将 `assessPrdNeed`/`scanActiveContracts` 移入 `doc-audit-helpers.mjs` 控行），当 `fileCount === 0` 或命中 `READONLY_RESEARCH_RE` 且无写改诉求（`editVerbs.length === 0 && !touchesContract && !conflictsTdd && !bugfix && !hasExplicitFeature`）时，通过 `evaluatePureDocCheck`（`kind: 'read-only-research'`）直通 `Case 1` 与 `recommendedEntry: 'direct'`。
   - `kit/skills/lib/cli.mjs` 与 `scripts/dev/cli-parity.mjs`：
     - `resolveAvailableSkills(repoRoot, { kitDir, scriptPath = process.argv[1] } = {})`：**严禁无条件回退 `import.meta.url`**（避免击穿 `scripts/dev/fixtures-flow-defects.mjs:527` 的 C10 断言：当 `fixtures.mjs` 进程内调用 `buildSessionOrientation(bare)` 时 `process.argv[1]` 并非技能入口脚本，必须保持 `hasSkillsDir: false`）；仅当 `scriptPath` 明确命中真实技能脚本入口模式（`.../(?:\.agents\/skills|kit\/skills|skills)\/<skillName>\/scripts\/[^/]+\.mjs$`）且仓内 `.agents/skills/` 缺失或缺少对应技能时，才向上探测该脚本所属兄弟套件目录并标记 `resolvedFrom: 'sibling-kit'`、`siblingSkillsDir`；同时在 `resolveNextSteps`/`formatStepItem`/`scriptPath()` 处于 `resolvedFrom === 'sibling-kit'` 时，将输出命令中的 `.agents/skills/<skill>/...` 重写为 `<siblingSkillsDir>/<skill>/...` 可执行真实路径；
     - 在 `parseStandardCli` 默认注册 `out` 为 `valueFlags`，同步在 `scripts/dev/cli-parity.mjs:27` `GLOBAL_FLAGS` 加入 `'out'`；新增并导出 `writeCliOutput(text, outPath)`（调用 `writeAtomic` 原子写入 UTF-8 无 BOM 文件并在 `stderr` 打印短确认，未传 `outPath` 时写 `process.stdout`），在 `scripts/survey.mjs`、`scripts/lib/review-helpers.mjs`、`kit/skills/dev-plan/scripts/doc-plan.mjs`（写盘转发下沉至 `doc-plan-ops.mjs`/`doc-plan-brief.mjs` 控行）、`kit/skills/dev-govern/scripts/govern-audit.mjs` 透传 `--out <file>` 并同步更新四处 `printHelp()`（含 `govern-audit.mjs` 的 `--max-findings` 与 `--all-docs`），确保 `cli-parity.mjs` 0 暗参数通过。

3. **C3 `gitignore(5)` 解锁、百级技能摘要化与企业仓共存**
   - `scripts/lib/survey-workspace.mjs`：`buildGitignoreAnchorAdvice(pattern, path, source)` 检测父目录级模式（如 `.agents`、`.agents/`、`/.agents`、`/.agents/` 或 `**/.agents` 等匹配 `.agents` 自身而不仅是 `.agents/skills` 的规则），命中时输出完整 4 行 `gitignore(5)` 父目录解锁序列：
     ```text
     !.agents/
     .agents/*
     !.agents/skills/
     !.agents/skills/**
     ```
   - `scripts/equip.mjs`：对 `ignoredGovernancePaths` 按 `(source, pattern)` 折叠去重，同规则遮蔽多条路径时输出 1 条带计数的汇总告警（例如 `关键治理路径被 .gitignore (.agents/) 遮蔽（共 4 项，如 .agents/skills/.pf-manifest.json 等）——...`）。
   - `scripts/lib/agents-defaults.mjs`：`customSkillsBlock(facts)` 在 `custom.length > 12` 时切换为紧凑索引摘要（总技能数、按容器目录分组统计如 `.agents/skills/` / `.claude/skills/` 与按需读 `SKILL.md` 发现方式），确保百级技能仓下受管区稳定 `< 24KB`。
   - `scripts/lib/protocol.mjs`、`scripts/compose-agents.mjs` 与 `scripts/review.mjs`：`measureAgentsBytes` 将 `warn` 收敛为仅按受管区体积判断（`!managedOversize && managedBytes >= 22528`，即逼近 `AGENTS_MANAGED_MAX_BYTES = 24576`），移除对 `bytes >= AGENTS_WARN_BYTES`（总长含自定义正文）的混合触发；`compose-agents.mjs` 第 271、381、416 行与 `scripts/review.mjs:273`（将 `agentsBytes > AGENTS_WARN_BYTES` 改为复用 `sizeInfo.warn`）同步更新告警文案为受管区逼近 24KB，不再对大仓自定义正文误报「接近 30KB 硬上限」。
   - `scripts/lib/agents-sections.mjs`：从 `SECTION_KEYWORDS['构建与验证'].words` 中移除过宽单词 `'Build'`（改为更精确短语 `'Build & Test'`、`'Build and Test'`、`'Build Commands'`、`'Building'`），并在同义标题跳过判定中要求既有节非单行短注（避免 1 行 `## Build guidelines` 吞掉整节）。
   - `scripts/lib/survey-workspace.mjs`、`scripts/handoff.mjs`、`scripts/review.mjs`：
     - Git 仓库文件清单与规模统计优先走 `readGitIndexFast` / `git ls-files -z` 全量索引（消除 `trackedPaths.slice(0, 20000)` 与 `maxFiles = 20000` 硬截断，76k 文件仓不再恒标 `truncated: true` 或令 `handoff --verify` 恒退 exit 3）；
     - `survey-workspace.mjs:465` 将 `.pem`/`.crt`/`.cer`/`.pub` 证书/密钥文件纳入 `readQueue` 首部读取（`needText` 保留头段），避免第 554/643 行 `file.text === null` 导致公钥识别死路径；
     - 统一在非运行时/大体积跳过判断中增加 `benches`、`benchmarks` 与 `vendored` 目录排除；
     - `review.mjs` 对 `secrets.scan-truncated` 仅在真实未扫全时提示并展示实际覆盖文件数而非硬编码「前 20000 个文件」。
   - `scripts/lib/render.mjs`（`scripts/survey.mjs --markdown` 渲染出口）：将紧凑的顶部执行摘要置于前 4KB 内，按序置顶：`explorationStrategy`（含策略级别、分片列表与无子代理宿主的 `serial-fallback` 逐片串行清单指引）、核心缺口摘要（`gaps` 分类计数与前 5 项）以及 `NEEDS_HUMAN` 待拍板清单。
   - `scripts/lib/survey-ecosystem.mjs` 与 `scripts/survey.mjs`：`detectWorkspace` 返回 `{ declared, globs, totalCount, packages }`（`totalCount` 保留截断前的真实子包总数）；`scanSubdirectories` 同步按目录记录 `s.packageScriptsByDir`（并在 `survey.mjs` 透传至 `facts.ecosystem.packageScriptsByDir`，保留原 `packageScripts` 兼容），且当根目录已存在清单或命令时不再把子包命令写入根 `s.commands`（仅保留在 `s.subdirs` 与 `s.commandsByEcosystem[dir]`；仅当根目录完全无清单且无根命令时才做无根项目兼容回退）。
   - `templates/githooks-pre-push.sh`：支持通过环境变量 `PF_PROTECTED_BRANCHES`（逗号或空格分隔）或 `git config --get project-forge.protectedBranches` 显式配置多个受保护分支（如 `main,dev`），未配置时保持回退默认分支的单分支保护行为。

4. **C4 删除重复路径解析器 + `cd <subdir>` CWD 感知单源化**
   - **减法删除** `kit/skills/dev-govern/scripts/govern-docs.mjs:75-171` 中重复实现的 `checkAgentsPathsAndRefs` 路径/分支/Dev Profile 提取逻辑。
   - 在 `kit/skills/lib/doc-facts.mjs` 新增并导出单源纯函数：
     - `parseCommandCwdAndTargets(cmdLine)`：按 shell 分隔符（`&&`、`||`、`;`、子 shell `(...)`）分段跟踪有效相对工作目录 `cwd`，完整识别 `cd <dir>`、`(cd <dir> && ...)`、`npm --prefix <dir>`、`pnpm --dir <dir>`、`pnpm -C <dir>`、`yarn --cwd <dir>`、`git -C <dir>`、`make -C <dir>` 与 `mvn -f <dir>/pom.xml`，返回每段解析后的相对文件路径（自动拼接 `posixPath(join(cwd, p))`）以及带 `cwd` 归属的包管理器脚本调用 `{ cwd, script }`；
     - `extractContractClaims(text, { ignoreAfterDecisionsHeading = false } = {})`：统一提取 `paths`、`optionalPaths`、`dirs`、`branches`、`scriptRefs`（含 `{ cwd, script }`），同时保留 `scripts` 字符串数组兼容。
   - `scripts/lib/claims.mjs` 与 `kit/skills/dev-govern/scripts/govern-docs.mjs` 均改为直接调用 `kit/skills/lib/doc-facts.mjs` 单源解析结果：`exists` / `existsSync` 按拼接 `cwd` 后的仓内相对路径校验；`claims.mjs:286` `verifyClaims(text, facts, exists, { readJson } = {})` 校验 `scriptRefs` 时优先按 `facts?.ecosystem?.packageScriptsByDir?.[cwd]`（其次调用可选 `readJson(join(cwd, 'package.json'))` 回调，最后 `cwd === ''` 时查 `facts.ecosystem.packageScripts`），`govern-docs.mjs` 直接按 `join(repoRoot, cwd, 'package.json')` 校验，彻底消除子目录 `AGENTS.md` 路径误报与 `docs.devprofile-missing-script`（`smoke-verify`）误报。

5. **C5 存量企业仓 `dev-govern` 误报根治 + 流式单遍加速**
   - `kit/skills/dev-govern/scripts/govern-docs.mjs`：
     - 第 657 行 `related_*` 校验同时接受 `resolve(dirname(fullDoc), rv)` 与 `resolve(repoRoot, rv)`，任一存在即视为有效；
     - 仅当文档带有 PF Frontmatter 托管标识（`isPfFrontmatterManagedDoc`：存在 `kind: prd|spec|todo` 或 `plan_critique`/`planned_at`/`task_id`+`status`）时强制校验 `kind/issue`/`-issueN-`/`docs/archive/` 门禁；对 `docs/{prd,specs,todo}/` 下无 PF 标识的存量企业仓自有文档按目录汇总输出最多 1 条 `info` 级别提示（`docs.brownfield-unmanaged-docs`），不再逐篇报 `medium`/`low`；
     - Mermaid 宽度检查与 Markdown 死链检查默认仅审常青权威文档与 PF 受管规划文档（由 `discoverEvergreenDocs` + PF 托管目录确定），仅在显式传入 `--all-docs` 时扫描全仓 `.md`/`.mdx`。
   - `kit/skills/dev-govern/scripts/govern-evergreen.mjs`、`kit/skills/lib/markdown-scan.mjs`、`kit/skills/lib/doc-graph.mjs`、`kit/skills/lib/platform-registry.mjs`：
     - **严守平台锁定门禁（`scripts/dev/preflight-suite.mjs:415-432` `checkPlatformLock`）**：`MULTI_FORGE_CORE_RE` 仅豁免平台内核文件，非内核文件（`doc-graph.mjs`/`issue-template-hydrate.mjs`/`pr-template-hydrate.mjs`/`govern-docs.mjs` 等）代码与注释均**严禁出现非 GitHub 托管平台名称或点目录字面量**；在 `kit/skills/lib/platform-registry.mjs` 单源导出 `PLATFORM_TEMPLATE_DOC_RE`（覆盖全部多平台 Issue/PR/MR 模板目录），由 `doc-graph.mjs` 直接导入复用（经核实 `platform-registry.mjs` 零依赖 `doc-graph.mjs`/`profile.mjs`，严格保持 `SCC = 0`），同时在 `doc-graph.mjs` 排除 `docs/bugs/**`、`docs/test-cases/**`、`test-case/**`、`test-cases/**` 等非长青目录；
     - 在 `govern-evergreen.mjs` `extractDocBacktickPaths` 与 `markdownTargetExists` 跳过容器绝对路径（`/app/`、`/etc/`、`/var/`、`/usr/`、`/opt/`、`/tmp/`、`/proc/`）与 `classpath:` URI；
     - 在 `markdown-scan.mjs` `extractHeadingSlugs` 同时产出 GFM 保留 `_` 的 slug 与 `_` 转 `-` 的归一化变体，在 `doc-graph.mjs` 锚点比对时兼容两种写法；
     - 在 `doc-graph.mjs:705` 定义 `DIRECTORY_SCOPED_STEMS = new Set(['skill', 'readme', 'index', 'agents', 'changelog'])`，跳过目录作用域文件名，不再误报 `docs.duplicate-authority`。
   - `kit/skills/dev-govern/scripts/govern-checks.mjs`、`govern-checks-hygiene.mjs`、`govern-audit.mjs`、`govern-state.mjs`：
     - **删除** `govern-checks.mjs` 中的 `createFileContentCache` 与模块级 `activeReadCache`，改为单文件流式单遍管线 `auditFilesStreaming({ repoRoot, files, categories, trackedSet, devProfile, findings, opts })`：每次仅读入 1 个文件、复用单次切分好的 `lines` 与 `parsedComments` 顺序跑完已启用的 `security`/`deadcode`/`perf`/`hygiene` 逐文件检查后立刻释放引用，内存保持 O(单文件大小)；
     - 重写 `.github/workflows/*.yml` `pull_request_target` 检测函数 `hasUnsafePullRequestTargetCheckout(yamlText)`：先逐行剥离 `#` 注释（保留引号内 `#`），确认 `on:` 触发块真正包含 `pull_request_target` 键，再解析 `steps:` 块，仅当同一 step 同时出现 `uses: actions/checkout` 与指向 `github.event.pull_request.head` 的 `ref:` 时才报 `critical`；
     - `govern-checks-hygiene.mjs:143` `inspectManifest`：当 `.agents/skills/` 存在但缺少 `.pf-manifest.json` 时，检查目录内是否存在任何 PF 托管技能目录（如 `dev-flow`/`dev-plan`/`lib`），若全为仓库自有技能（无 PF 托管资产）则返回 `{ present: false, status: 'custom-skills-only', issues: [] }`，不报 `hygiene.manifest.missing`；
     - `govern-audit.mjs` 与 `govern-state.mjs`：新增 `--max-findings <N>`（默认 `200`）与 `--all-docs` 标志；`--all` 时输出全量 findings，默认截断为按严重度排序的前 `maxFindings` 条并在 JSON 与文本报告顶部始终输出 `byRule`（按规则前缀聚合的 `ruleId`/`count`/`severity`/`sampleFiles`）与 `truncatedFindingsCount`。

6. **C6 凭据扫描精度、Profile 分号兼容与 Verify-Tools 聚类**
   - `kit/skills/lib/credential-scan.mjs`：
     - `isSensitiveSecretFile(fileName, contentText, relPath)`：对 `*.pub.pem` / `*.pub` 直接豁免；对 `.pem`/`.crt`/`.cer` 若提供 `contentText`（或调用方读取首行 `<= 512B`），检测到 `-----BEGIN (?:PUBLIC KEY|RSA PUBLIC KEY|EC PUBLIC KEY|CERTIFICATE|X509 CERTIFICATE|TRUSTED CERTIFICATE)-----` 且不含 `PRIVATE KEY` 时直接返回 `false`；同步更新 `govern-checks.mjs:192` 与 `survey-workspace.mjs:643` 为 `.pem`/`.crt` 传入首部文本；
     - 在 `matchSecretContentLine` 中为非 PEM token（`sk-*`/`ghp_*`/`npm_*`/`pypi-*`/`AKIA*`）新增低熵/重复字符占位过滤 `isLowEntropyPlaceholderToken(matched)`（例如去前缀后唯一字符数 `<= 3`、连续同字符 `>= 8` 如 `sk-00000000...` 或纯顺序/重复片段）；
     - 新增 `isNonSecretReportOrCorpusPath(relPath)`（匹配 `trivy`/`sarif`/`sbom` 扫描报告及 `bench`/`benches`/`benchmarks`/`conformance`/`validation` 语料目录），在 `govern-checks.mjs` 将其命中凭据告警降级为 `info`。
   - `kit/skills/lib/profile.mjs`：第 66 行 `parseListValue` 改为 `inner.split(/[,，;；]/)`；在 `parseAgentsProfile` 解析 `arch-rules` 时收集无法通过 `parseArchRuleItem` 的非占位原始条目存入 `profile.archRuleDiagnostics`（并在 `govern-docs.mjs` 产出 `docs.devprofile-invalid-arch-rule` 诊断告警，不再静默吞掉）。
   - `kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs`：将 `unmapped-entrypoint` 类 `blindSpots` 按 `resolveClusterForSource(normEp, packages).key` 聚合为每 cluster 1 条（含 `cluster`、`count`、`samplePaths`、`reason`），同时保留未验证功能条目，消除 190 条刷屏。

7. **C7 多平台 Issue / PR 模板水合 + `escalation.mjs` / `retro` 闭合 + CI 去重**
   - `kit/skills/lib/platform-registry.mjs`（唯一豁免于 `checkPlatformLock` 的平台模板路径单源）：新增并导出 `ISSUE_TEMPLATE_DIRS`（覆盖 GitHub/GitLab/Gitea/Forgejo 四个托管平台的 Issue 模板目录）、`PLATFORM_TEMPLATE_DOC_RE`（供 `doc-graph.mjs` 排除多平台模板目录）并扩充 `PR_TEMPLATE_PATHS` / `PR_TEMPLATE_DIRS` 覆盖 Gitea（`.gitea/pull_request_template*.md`、`.gitea/PULL_REQUEST_TEMPLATE/**`）、Forgejo（`.forgejo/pull_request_template*.md`、`.forgejo/PULL_REQUEST_TEMPLATE/**`）与 GitLab（`.gitlab/merge_request_templates/**`）。
   - `kit/skills/lib/issue-template-hydrate.mjs`（严禁在代码或注释中硬编码非 GitHub 平台名称）：
     - `resolveIssueTemplate` 仅从 `platform-registry.mjs` 导入 `ISSUE_TEMPLATE_DIRS` 统一发现多平台模板（支持 `.md`、`.yml`、`.yaml`，跳过 `config.yml`/`config.yaml`）；
     - 新增零依赖 `parseYamlIssueFormToMarkdown(rawYaml)`：解析标准 Issue Forms 的 `body:` 数组（`type: textarea | input | dropdown | checkboxes` 的 `attributes.label`/`description`/`placeholder`/`options`），转换为结构化 `## <label>` Markdown 节，再复用现有 `replaceSectionIfPresent` 管线水合，使各托管平台模板均原生贴合宿主仓库模板。
   - `kit/skills/lib/pr-template-hydrate.mjs`（现 769L，严禁在代码或注释中硬编码非 GitHub 平台名称）：`resolvePrTemplatePath` 直接复用从 `platform-registry.mjs` 导入的 `PR_TEMPLATE_PATHS` / `PR_TEMPLATE_DIRS` 并支持大小写不敏感匹配 `default.md`（净增 `<= 4` 行，保 `<= 775L`）。
   - `kit/skills/lib/escalation.mjs`：在 `escalateToBackend` 调用 `activeBackend.createIssue` 失败且报错命中缺失标签模式（如 `label .* not found` / `could not resolve to a label` / `'...' not found` / HTTP 422 `labels`）时，先尝试解析报错中的缺失标签名剔除重试，若仍因标签报错则剥离全部 `labels: []` 再重试 1 次并在返回对象记录 `droppedLabels` 与 `labelDegraded: true`，不再硬失败。
   - `kit/skills/dev-govern/scripts/govern-retro.mjs`：
     - 在 `buildRetroReport` 热点统计 `fileHotspotCounts` 排除自动生成清单 `.agents/skills/.pf-manifest.json`（及 `.agents/skills/` 受管镜像文件）；
     - 修复 `buildTier1Escalation` / `buildTier2Proposal`：当 `rf.module` 为空、为 `'repo'` 或与 `rf.defectClass` 同名时，优先从 `rf.files[0]` 推导真实模块根（`dirname`/顶层目录），并在标题/摘要中避免 `module` 与 `defectClass` 重复拼接（如防止出现 `refactor(race-condition): ... race-condition`）。
   - `.github/workflows/check.yml`：将第 17 行 `types: [opened, synchronize, reopened, edited]` 改为 `types: [opened, synchronize, reopened]`，避免改标签或同步 PR 正文状态节重复触发整套 6 矩阵 CI。

### 数据与状态变更

- `visual-brief-store.mjs`：新增简报文件命名转为 ASCII slug + 6 位哈希，保持 `BRIEF_SCHEMA_VERSION = 1` 不变；读取端兼容旧含中文 `briefKey` 文件，零迁移破坏。
- `govern-audit.mjs`：JSON 载荷新增 `byRule`、`maxFindings`、`totalMatchedFindings`、`truncatedFindingsCount`，原 `findings` 与 `counts` 字段语义兼容保留（`--all` 输出全量）。
- `survey-ecosystem.mjs`：`workspace` 对象新增 `totalCount` 数值字段，`packages` 保持最多 80 项数组不变。
- `profile.mjs`：`parseAgentsProfile` 返回对象新增 `archRuleDiagnostics: Array<{ raw, reason }>`。

### 异常、回退与安全边界

- **Fail-Closed 保留**：凭据扫描仅对显式公钥/证书头（且不含 `PRIVATE KEY`）和低熵重复占位符放行；任何含 `PRIVATE KEY` 或真实高熵 token 的文件仍按 `critical`/`high` 阻断；`pull_request_target` 在真实 `on:` + 同 step `checkout` `head` 场景下仍严格报 `critical`。
- **单向依赖守卫**：共享路径解析落盘于 `kit/skills/lib/doc-facts.mjs`，`scripts/lib/claims.mjs` 向下复用，`kit/**` 零向上引用 `scripts/lib/**`，保证随包分发至目标仓的 `.agents/skills/` 完全自包含。
- **文件行数红线（全量近阈值 `.mjs` 控行下沉方案）**：所有改动与新建 `.mjs` 严守 `<= 800` 行红线：
  - `kit/skills/dev-flow/scripts/flow-inspect.mjs`（现 795L）：将 `resolveLocalBranchRef` 等分支解析辅助抽至 `kit/skills/dev-flow/scripts/flow-start-helpers.mjs`，重注入构造单源放在 `session-orient.mjs`，确保 `flow-inspect.mjs <= 775L`；
  - `kit/skills/dev-plan/scripts/doc-plan.mjs`（现 784L）：`--out` 输出落盘委托给 `kit/skills/dev-plan/scripts/doc-plan-ops.mjs` 与 `doc-plan-brief.mjs`，`doc-plan.mjs` 仅补 `printHelp()` 与转发 `cli.opts.out`（净增 `<= 6L`，保 `<= 790L`）；
  - `kit/skills/dev-plan/scripts/doc-audit.mjs`（现 780L）：只读调研分类逻辑（`READONLY_RESEARCH_RE` 等）全部下沉至 `kit/skills/dev-plan/scripts/triage-rules.mjs`（现 316L），必要时将 `assessPrdNeed`/`scanActiveContracts` 移入 `kit/skills/dev-plan/scripts/doc-audit-helpers.mjs`（现 191L），确保 `doc-audit.mjs <= 775L`；
  - `kit/skills/lib/doc-graph.mjs`（现 773L）：平台模板排除正则直接导入 `platform-registry.mjs` 的 `PLATFORM_TEMPLATE_DOC_RE`，仅增 `DIRECTORY_SCOPED_STEMS`（净增 `<= 10L`，保 `<= 785L`）；
  - `kit/skills/lib/pr-template-hydrate.mjs`（现 769L）：多平台模板路径/目录清单全部下沉至 `platform-registry.mjs`（现 609L），本文件仅增 `<= 4L` 大小写无关 `default.md` 匹配，保 `<= 775L`。
- **平台锁定门禁守卫**：`scripts/dev/preflight-suite.mjs:415-432` `checkPlatformLock` 扫描全部非 `MULTI_FORGE_CORE_RE` 产物层文件，所有新增多平台模板路径常量与排除正则一律单源收口于 `kit/skills/lib/platform-registry.mjs`，严禁在 `doc-graph.mjs`/`issue-template-hydrate.mjs`/`pr-template-hydrate.mjs` 的代码或注释中出现非 GitHub 平台名称。
- **标签降级边界**：`escalation.mjs` 仅针对标签不存在错误做最多 2 次降级重试（剔除报错标签 -> 空标签），对鉴权失败、网络错误或正文质量阻断绝不降级吞错。

### 实现顺序

1. **底座原语层（C4 + C2 `cli.mjs` + C6 `credential-scan`/`profile`）**：先在 `kit/skills/lib/doc-facts.mjs` 落地 CWD 感知路径/脚本解析单源，在 `cli.mjs` 落地兄弟套件感知与 `writeCliOutput`，在 `credential-scan.mjs`/`profile.mjs` 落地公钥豁免与分号兼容。
2. **存量治理与去噪层（C4 `govern-docs` + `claims` + C5 全部 + C6 `verify-tools-audit`）**：删除 `govern-docs.mjs` 重复路径解析器，完成 `govern-docs`/`govern-evergreen`/`markdown-scan`/`doc-graph` 去噪，删除 `createFileContentCache` 改为流式单遍管线并加 `byRule`/`--max-findings`/`--all-docs`。
3. **勘察与装配共存层（C3）**：落地 `gitignore(5)` 4 行解锁、遮蔽折叠、百级技能摘要、受管 24KB 预警、收紧 `Build` 关键字、Git Index 统计去 20k 截断、4KB `--markdown` 摘要头、子包命令隔离与 `githooks-pre-push.sh` 多保护分支。
4. **多平台模板与闭环层（C7 + C2 Brief/`triage`）**：落地多平台 Issue/MR 模板发现与 YAML Issue Forms 解析、`escalation.mjs` 缺标签降级、`govern-retro.mjs` 槽位与热点修复、`check.yml` 去重、Visual Brief 防空壳短键与只读直通。
5. **协调者全量重注入层（C1）**：统一 `session-orient.mjs` 全量 Re-Hydration 块并接入 `flow-next.mjs`/`flow-inspect.mjs`/`flow.mjs`，默认 `--handoff` 派发与 worktree SPEC `scope_files` / `.agents/` 镜像排重。
6. **套件同步与全量回归（C8）**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`，编写 `scripts/dev/fixtures-brownfield-coexistence.mjs`(new) 并挂载 `scripts/dev/fixtures.mjs`，跑通全量门禁。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 将 CWD 路径解析单源放 `kit/skills/lib/doc-facts.mjs`（已选） | 纯函数放在 `kit/skills/lib/doc-facts.mjs`，`govern-docs.mjs` 与 `scripts/lib/claims.mjs` 共用，删除 `govern-docs.mjs` 重复逻辑 | 严守 `arch-rules`（`kit/**` 禁引 `scripts/lib/**`），目标仓 `.agents/skills/` 独立可运行，零循环依赖 | 若 `doc-facts.mjs` 膨胀超 500 行，可拆同层 `kit/skills/lib/claims-parse.mjs` |
| 让 `govern-docs.mjs` 直接导入 `scripts/lib/claims.mjs`（备选） | 复用既有 `claims.mjs` 不搬代码 | 违反 `arch-rules: kit/** -> scripts/lib/**` 且目标仓分发后 `scripts/lib/claims.mjs` 不存在，运行时直接 `ERR_MODULE_NOT_FOUND` | 永不改回（违背自包含分发不变量） |
| 协调者活跃态只输出精简版摘要（备选） | 在 `flow-next.mjs` 仅摘录 2–3 条原则与部分 `decisions` | 长会话上下文压缩后协调者丢失 `deadEnds`/`nonGoals`/`doc-locate` 跳读命令，导致重复踩坑与整篇通读文档；且明确要求零精简全量单源重注入 | 仅当单源 Re-Hydration 本身出现重复冗余段落时在单源内去重，不阉割信息类别 |
| 在 `govern-audit.mjs` 保留 LRU 限制版 `createFileContentCache`（备选） | 给缓存 Map 加 500 条上限 | 审计每个文件本来就只做单次扫描，缓存毫无跨文件复用价值却增加状态复杂度与 GC 压力；单文件流式单遍管线更简洁、内存 O(1) | 若未来出现跨文件多遍随机回读且基准证明 I/O 成为瓶颈 |
| 引入第三方 `js-yaml` 解析 GitHub Issue Forms（备选） | 安装 `js-yaml` 解析 `.github/ISSUE_TEMPLATE/*.yml` | 破坏「零第三方依赖」核心不变量（`preflight` 阻断） | 永不改回（零依赖为仓库不可动摇红线） |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/session-orient.mjs` | 修改 | 导出单源全量 `buildCoordinatorRehydration` 与 `formatCoordinatorRehydrationBlock` | `flow-next.mjs`、`flow-inspect.mjs`、`flow.mjs` |
| `kit/skills/dev-flow/scripts/flow-next.mjs` | 修改 | 多任务 `ambiguous` 与单活跃任务态统一输出完整 Re-Hydration；`multiTaskFiles` 排除 `.agents/` 镜像；支持 `--handoff` 默认派发 | 协调者多轮会话与 `flow next` 调用方 |
| `kit/skills/dev-flow/scripts/flow-inspect.mjs`、`flow-start-helpers.mjs`、`flow.mjs` | 修改 | `inspectWorkspace` 接入全量 Re-Hydration，`flow.mjs` 完整渲染；抽辅助函数保持 `flow-inspect.mjs <= 800L` | `flow inspect` 调用方 |
| `kit/skills/lib/workflow-policy-next.mjs`、`kit/skills/lib/doc-slice-graph.mjs`、`kit/skills/lib/plan-index.mjs` | 修改 | `!opts.handoff` 派发 `[NEXT STEP]` 指 `flow.mjs next --task <id> --handoff`/`doc-plan.mjs next --file "<rel>" --handoff`（不往未注册命令拼 `--handoff`）；`plan-index` 补 `updated` 与 worktree 优先去重，`buildMultiTaskWavePlan` 合并 `filesByTask` 与 `scope_files` 且排除 `.agents/` 镜像 | 多切片并行波次调度 |
| `kit/skills/dev-plan/scripts/doc-plan-brief.mjs`、`kit/skills/lib/visual-brief-store.mjs` | 修改 | `filesNum === 0` 跳过 `gitStatusPorcelainZ`；`triage` 自动填 `goals`/`affectedDomains`，全空不推 `[SHOW USER]`；`sanitizeBriefKey` 生成短 ASCII slug + 6 位哈希且 `readBriefSidecar` 兼读旧未哈希中文名 | `doc-plan triage` / `brief` 用户 |
| `kit/skills/dev-plan/scripts/triage-rules.mjs`、`doc-audit.mjs`、`doc-audit-helpers.mjs`、`doc-plan.mjs`、`doc-plan-ops.mjs` | 修改 | `--files 0` 与显式只读调研下沉 `triage-rules.mjs` 直通 `Case 1 / direct`（`doc-audit.mjs <= 775L`）；`doc-plan.mjs`/`doc-plan-ops.mjs` 透传 `--out <file>` 并同步 `printHelp()`（`doc-plan.mjs <= 790L`） | `doc-plan triage` 及 CLI 输出 |
| `kit/skills/lib/cli.mjs`、`scripts/dev/cli-parity.mjs` | 修改 | `resolveAvailableSkills` 仅在真实技能脚本路径下识别兄弟套件（禁回退 `import.meta.url` 保 C10）并重写可执行路径；`GLOBAL_FLAGS` 注册 `out`，新增 `writeCliOutput` | 全部内置技能、`cli-parity` 与 `scripts/` 高频 CLI |
| `scripts/lib/survey-workspace.mjs`、`scripts/equip.mjs` | 修改 | 父目录 `.agents/` 4 行 `gitignore(5)` 解锁建议；`equip` 折叠重复遮蔽告警；Git Index 全量统计去 20k 截断并排除 `benches`/`benchmarks`/`vendored`；`survey-workspace.mjs:465` 读入 `.pem`/证书首行 | 存量企业仓接入（S1/S3） |
| `scripts/lib/agents-defaults.mjs`、`scripts/compose-agents.mjs`、`scripts/lib/protocol.mjs`、`scripts/lib/agents-sections.mjs` | 修改 | 百级技能紧凑索引摘要（`>12`）；仅受管区逼近 24KB 告警；收紧 `构建与验证` 单词 `'Build'` 关键字 | 百级技能仓与大仓 `AGENTS.md` 合成（S4） |
| `scripts/handoff.mjs`、`scripts/review.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/survey.mjs`、`scripts/lib/render.mjs`、`scripts/lib/survey-ecosystem.mjs` | 修改 | `handoff`/`review` 走 Git Index 消除 20k 截断；`review.mjs:273` 改复用 `sizeInfo.warn`；`survey --markdown` 前 4KB 置顶摘要头；`workspace.totalCount`、`packageScriptsByDir` 与子包命令隔离；`survey`/`review` 透传 `--out` | S1 勘察、S4 体检与交棒验收 |
| `templates/githooks-pre-push.sh` | 修改 | 支持 `PF_PROTECTED_BRANCHES` / `project-forge.protectedBranches` 多保护分支配置 | 安装 `.githooks/pre-push` 的企业仓 |
| `kit/skills/lib/doc-facts.mjs`、`scripts/lib/claims.mjs`、`kit/skills/dev-govern/scripts/govern-docs.mjs` | 修改 / 删减 | 删除 `govern-docs.mjs:75-171` 重复逻辑；单源 CWD 感知解析（`cd`/`--prefix`/`-C`/`mvn -f`）供两侧共用 | `review.mjs` 与 `govern-audit.mjs` 契约路径校验 |
| `kit/skills/dev-govern/scripts/govern-docs.mjs`、`govern-evergreen.mjs`、`kit/skills/lib/markdown-scan.mjs`、`kit/skills/lib/doc-graph.mjs` | 修改 | `related_*` 双基解析；PF frontmatter 托管边界；默认仅常青/托管扫 Mermaid 与死链（`--all-docs` 全量）；非长青目录、容器路径、`classpath:`、GFM `_`/`-` 锚点与目录级 basename 豁免 | 存量企业仓 `dev-govern` 文档审计 |
| `kit/skills/dev-govern/scripts/govern-checks.mjs`、`govern-checks-hygiene.mjs`、`govern-audit.mjs`、`govern-state.mjs` | 修改 / 删减 | 删除 `createFileContentCache` 改单文件流式单遍；YAML 步级 `pull_request_target` 核验；纯自有技能免报 `hygiene.manifest.missing`；`byRule` 聚合与 `--max-findings 200`/`--all`/`--out` | 76k 级大仓 `govern-audit` 性能与输出 |
| `kit/skills/lib/credential-scan.mjs`、`kit/skills/lib/profile.mjs`、`kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs` | 修改 | 公钥/证书头与 `*.pub.pem` 豁免、低熵占位过滤、扫描报告与 benchmark 降级 `info`；`arch-rules` 分号分隔与诊断告警；`blindSpots` 按 cluster 聚合 | `survey`/`review`/`govern`/`verify-tools` 精度 |
| `kit/skills/lib/platform-registry.mjs`、`issue-template-hydrate.mjs`、`pr-template-hydrate.mjs`、`escalation.mjs`、`kit/skills/dev-govern/scripts/govern-retro.mjs` | 修改 | 多平台 Issue/MR 模板发现与 YAML Issue Forms 转 Markdown；缺标签自动降级重试；`retro` 修复 `defectClass`/`module` 错填并排除 `.pf-manifest.json` 热点 | GitHub/GitLab/Gitea/Forgejo 建单、提 PR 与复盘 |
| `.github/workflows/check.yml` | 修改 | `pull_request.types` 改为 `[opened, synchronize, reopened]` | 仓库 CI 矩阵触发 |
| `scripts/dev/fixtures-brownfield-coexistence.mjs`(new)、`scripts/dev/fixtures.mjs` | 新增 / 修改 | C1–C7 全量正反双向回归断言并接入 `fixtures.mjs` 统一执行 | 本地与 CI 行为门禁 |

- **对外可见的变化**：
  - 高频 CLI（`survey.mjs`、`review.mjs`、`doc-plan.mjs`、`govern-audit.mjs`）新增 `--out <file>` 原子 UTF-8 写盘选项；
  - `govern-audit.mjs` 新增 `--max-findings <N>`（默认 `200`）与 `--all-docs` 选项，输出顶部新增 `byRule` 聚合摘要；
  - `flow next` / `flow inspect` 输出完整单源 Re-Hydration 块，子代理派发 `[NEXT STEP]` 默认携带 `--handoff`；
  - `templates/githooks-pre-push.sh` 新增 `PF_PROTECTED_BRANCHES` / `project-forge.protectedBranches` 配置项；
  - `.github/workflows/check.yml` 的 `pull_request.types` 移除 `edited`。
- **需要同步改的地方**：
  - 改动 `kit/skills/` 后必须运行 `node scripts/equip.mjs .` 保持 `.agents/skills/` 与 `.pf-manifest.json` 字节级同步；
  - 若 `scripts/lib/protocol.mjs` 变更影响 `AGENTS.md` 渲染或 `compose-agents.mjs --check`，需按「改哪看哪」核对 `AGENTS.md` 并同步验证 `node scripts/compose-agents.mjs . --check`；
  - 核对 `docs/TDD.md` 中对 `govern-audit`、`session-orient`、`issue-template-hydrate` 的描述是否需随 PR 同步。

## 五、冻结的验收标准

> 动手改代码前冻结；实现期间不顺手删减或放宽标准。每条必须能由一条命令或断言实证。

- [x] C1: 协调者全量机械重注入与默认 `--handoff` 派发：`kit/skills/dev-flow/scripts/flow-next.mjs`（`idle`/`ambiguous`/单活跃任务态）与 `flow-inspect.mjs`/`flow.mjs` 均复用 `kit/skills/lib/session-orient.mjs` 同一份完整 Re-Hydration 块（零精简包含完整 `AGENTS.md` 高维原则、完整 `decisions[]`/`nonGoals[]`/`deadEnds[]`/`facts`、完整 `contextBrief` 长青目录与 `doc-locate --section` 命令及命中流、完整 `concurrencyRadar` 与待消化 `retro`/卡点提醒）；`flow-next.mjs` 与 `workflow-policy-next.mjs` 在 `!opts.handoff` 且进入子代理派发阶段时 `[NEXT STEP]` 默认指向 `flow.mjs next --task <id> --handoff`（`planning` 指 `doc-plan.mjs next --file "<rel>" --handoff`），已带 `--handoff` 才输出实际执行命令且绝不往未注册 `--handoff` 的命令强拼该标志；`plan-index.mjs` + `doc-slice-graph.mjs` 采用 worktree 优先去重并合并 `filesByTask` 与 SPEC `scope_files`，同时排除 `.agents/` 镜像重叠使互不重叠切片归为 `Wave 1 (parallel)`；通过 `node scripts/dev/fixtures-brownfield-coexistence.mjs` 的 C1 正反断言（退出码 0）。
- [x] C2: Living Visual Brief 防空壳、`triage` 只读直通、套件自感知与 `--out`：`doc-plan-brief.mjs` + `visual-brief-store.mjs` 在 `triage` 自动写入 `goals: [summary]` 并按 `--paths` 反推 `affectedDomains`（`filesNum === 0` 跳过 `gitStatusPorcelainZ`），内容全空时不输出 `[SHOW USER]`，`sanitizeBriefKey` 生成短 ASCII slug + 6 位哈希且 `readBriefSidecar` 兼容回查旧未哈希中文文件名；`kit/skills/dev-plan/scripts/triage-rules.mjs` 对 `--files 0` 或显式只读调研且无写改诉求直通 `Case 1 / direct`；`kit/skills/lib/cli.mjs` `resolveAvailableSkills` 仅在真实技能脚本入口运行时识别兄弟套件（严禁无条件回退 `import.meta.url` 以保持 C10 断言通过）并重写输出为实际可执行兄弟套件路径；`cli.mjs` + `scripts/dev/cli-parity.mjs`（`GLOBAL_FLAGS` 注册 `out`）提供 `--out <file>` 原子 UTF-8 写盘透传至 `survey`/`review`/`doc-plan`/`govern-audit` 并同步 `printHelp()`；通过 `node scripts/dev/fixtures-brownfield-coexistence.mjs` 的 C2 正反断言与 `node scripts/dev/cli-parity.mjs`（退出码 0）。
- [x] C3: `gitignore(5)` 父目录解锁、百级技能摘要化与企业仓共存：`scripts/lib/survey-workspace.mjs`（`buildGitignoreAnchorAdvice`）对 `.agents`/`.agents/` 父目录级忽略规则输出完整 4 行解锁序列（`!.agents/`、`.agents/*`、`!.agents/skills/`、`!.agents/skills/**`）；`scripts/equip.mjs` 将重复遮蔽路径折叠为 1 条带计数汇总告警；`scripts/lib/agents-defaults.mjs` `customSkillsBlock` 在自有技能数 `> 12` 时输出紧凑索引摘要；`scripts/lib/protocol.mjs`、`scripts/compose-agents.mjs` 与 `scripts/review.mjs:273`（复用 `sizeInfo.warn`）仅在 `managedBytes` 逼近 24KB 时告警；`scripts/lib/agents-sections.mjs` 收紧单词 `'Build'` 避免 1 行 `Build guidelines` 吞掉整节；`survey-workspace.mjs`/`handoff.mjs`/`review.mjs` 统计与 `--verify` 走 Git Index 消除 20,000 文件硬截断并排除 `benches`/`benchmarks`/`vendored`（且 `survey-workspace.mjs:465` 读取 `.pem`/证书首行）；`scripts/lib/render.mjs` 使 `survey --markdown` 前 4KB 置顶 `explorationStrategy`（含 `serial-fallback` 清单指引）、核心缺口与 `NEEDS_HUMAN`；`scripts/lib/survey-ecosystem.mjs` 保留 `workspace.totalCount` 与 `packageScriptsByDir` 且子包命令不污染根 `s.commands`；`templates/githooks-pre-push.sh` 支持显式配置多个受保护分支；通过 `node scripts/dev/fixtures-brownfield-coexistence.mjs` 的 C3 正反断言（退出码 0）。
- [x] C4: 删除重复路径解析器 + `cd <subdir>` CWD 感知单源化：删除 `kit/skills/dev-govern/scripts/govern-docs.mjs` 重复路径校验代码，在 `kit/skills/lib/doc-facts.mjs` 提供单源 CWD 感知解析器供 `scripts/lib/claims.mjs` 与 `govern-docs.mjs` 共用（满足 `arch-rules` 且 `SCC = 0`），跟踪 `cd <dir>`、`(cd <dir> && ...)`、`--prefix <dir>`、`-C <dir>`、`mvn -f <dir>/pom.xml` 的有效 `cwd` 并按 `join(cwd, p)` 与 `packageScriptsByDir`/`cwd/package.json` 校验，清零子目录路径与 `smoke-verify` 缺失脚本误报；通过 `node scripts/dev/fixtures-brownfield-coexistence.mjs` 的 C4 正反断言（退出码 0）。
- [x] C5: 存量企业仓 `dev-govern` 误报根治 + 流式单遍加速：`govern-docs.mjs` 的 `related_*` 同时校验 `resolve(dirname(fullDoc), rv)` 与 `resolve(repoRoot, rv)`，仅对 PF Frontmatter 托管文档强制 `kind/issue`/`-issueN-`/`docs/archive/` 门禁，非托管存量文档降级为汇总 `info`，Mermaid 与死链默认仅审常青/受管文档（`--all-docs` 全量）；`govern-evergreen.mjs` + `markdown-scan.mjs` + `doc-graph.mjs` 通过 `platform-registry.mjs` 单源 `PLATFORM_TEMPLATE_DOC_RE` 排除多平台模板目录（非内核文件零平台字面量，通过 `checkPlatformLock`）并排除 `docs/bugs/`、`docs/test-cases/`、`test-case/`，跳过 `/app/`/`/etc/`/`/var/` 容器绝对路径与 `classpath:` URI，锚点兼容 GFM `_` 与 `-` 归一化，目录作用域文件名（`skill`/`readme`/`index`/`agents`/`changelog`）排除出重复权威告警；`govern-checks.mjs` + `govern-audit.mjs` 删除 `createFileContentCache` 改单文件流式单遍管线，`pull_request_target` 剥离 `#` 注释后校验 `on:` 键与同 step `actions/checkout` `ref:`，纯自有技能仓不报 `hygiene.manifest.missing`，`govern-audit.mjs` 顶部输出 `byRule` 聚合摘要并默认 `--max-findings 200`（`--all` 全量）且 `printHelp()` 同步声明新参数；通过 `node scripts/dev/fixtures-brownfield-coexistence.mjs` 的 C5 正反断言（退出码 0）。
- [x] C6: 凭据扫描精度、Profile 分号兼容与 Verify-Tools 聚类：`kit/skills/lib/credential-scan.mjs` 对 `*.pub.pem` 及首行为 `PUBLIC KEY`/`CERTIFICATE`/`RSA PUBLIC KEY` 且不含私钥块的 `.pem`/`.crt`/`.pub` 豁免（配合 `survey-workspace.mjs` 与 `govern-checks.mjs` 首行读入无死路径），对非 PEM token 过滤低熵重复占位（如 `sk-0000...`），将 `trivy`/`sarif`/`sbom` 报告与 `bench`/`conformance`/`validation` 语料降级 `info`；`kit/skills/lib/profile.mjs` 支持 `split(/[,，;；]/)` 并对无法解析的 `arch-rules` 输出诊断告警；`kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs` 将 `blindSpots` 按未映射 cluster 聚合汇报；通过 `node scripts/dev/fixtures-brownfield-coexistence.mjs` 的 C6 正反断言（退出码 0）。
- [x] C7: 多平台 Issue/PR 模板水合 + `escalation.mjs`/`retro` 闭合 + CI 去重：`kit/skills/lib/platform-registry.mjs` 单源定义 `ISSUE_TEMPLATE_DIRS`、`PR_TEMPLATE_PATHS`、`PR_TEMPLATE_DIRS` 与 `PLATFORM_TEMPLATE_DOC_RE`（严守 `preflight-suite.mjs:415` 平台锁定，非内核文件零平台字面量），`issue-template-hydrate.mjs` + `pr-template-hydrate.mjs` 导入复用并完整支持 `.github/ISSUE_TEMPLATE/*.md|*.yml|*.yaml`（YAML Issue Forms 转结构化 Markdown 节）及 GitLab/Gitea/Forgejo Issue/MR 模板；`kit/skills/lib/escalation.mjs` 遇仓库缺自定义标签自动降级/剔除重试；`kit/skills/dev-govern/scripts/govern-retro.mjs` 修复 `defectClass` 错填 `module` 槽位的重复文案且热点排除 `.agents/skills/.pf-manifest.json`；`.github/workflows/check.yml` 声明 `pull_request: types: [opened, synchronize, reopened]`；通过 `node scripts/dev/fixtures-brownfield-coexistence.mjs` 的 C7 正反断言（退出码 0）。
- [x] C8: 全量正反双向回归夹具与仓库全门禁绿灯：新增 `scripts/dev/fixtures-brownfield-coexistence.mjs`(new) 覆盖 C1–C7 全部正反双向断言并接入 `scripts/dev/fixtures.mjs`，运行 `node scripts/equip.mjs . --check`、`node scripts/dev/preflight.mjs`、`node scripts/dev/cli-parity.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/compose-agents.mjs . --check`、`node scripts/review.mjs .`、`node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 全部退出码 0，且所有改动 `.mjs` 文件均 `<= 800` 行、`SCC = 0`、零第三方依赖、零触碰切片 C 文件。

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`（无持久化存储不可逆迁移，无破坏性删除外部 API）；回滚做法：执行 `git revert <commit>` 反向提交并重跑 `node scripts/equip.mjs .` 与 `node scripts/dev/preflight.mjs` 即可完整还原。
- **高风险路径**：触及 `scripts/lib/`、`templates/`、`kit/` 与 `.github/workflows/` 四类高风险路径——错误修改可能造成凭据扫描漏报、`pull_request_target` 真实漏洞漏检、`arch-rules` 越界或分发包缺文件。
- **故障注入预演**：实施完成后必须复用仓内既有门禁与注入验证体系——运行 `node scripts/dev/verify-injections.mjs --jobs 4` 验证既有门禁防空转，并在 `scripts/dev/fixtures-brownfield-coexistence.mjs`(new) 中对每项豁免/降级同步构造反面恶意样本：
  - 公钥豁免反例：含真实 `-----BEGIN PRIVATE KEY-----` 的 `*.pub.pem` 或混合公私钥 `.pem` 必须仍触发 `critical`/`high`；
  - `pull_request_target` 反例：非注释 `on: pull_request_target` 且同一 `actions/checkout` step 含 `ref: ${{ github.event.pull_request.head.sha }}` 必须仍触发 `critical`；
  - `cd <subdir>` 反例：子目录内实际不存在的脚本或缺失 `package.json` script 必须仍报错；
  - 仅受管区 24KB 预警反例：当受管区超 24KB 时 `compose-agents.mjs` 必须仍阻断失败（退出码 1）；
  - 只读 `triage` 反例：带 `--files 0` 但含修改动词（如「修改业务逻辑模块」）或 `--touches-contract` 时必须拒绝 Case 1；
  - `escalation` 标签降级反例：遇 401/403 鉴权失败或正文质量不达标时绝不降级吞错。

## 七、上线与兼容策略

- **向后兼容**：
  - `visual-brief-store.mjs` 保留对既有中文 `briefKey` 文件的读取兼容，仅新创建的 key 走短 ASCII slug + 6 位哈希；
  - `govern-audit.mjs` 默认截断至 `--max-findings 200` 同时输出 `byRule` 全量计数，需要历史完整清单的自动化脚本传入 `--all` 即可恢复全量输出；
  - `templates/githooks-pre-push.sh` 未配置 `PF_PROTECTED_BRANCHES` / `project-forge.protectedBranches` 时 100% 沿用既有默认分支检测逻辑；
  - `survey-ecosystem.mjs` 的 `workspace.packages` 保持原有字符串数组形态，新增 `workspace.totalCount` 为纯增量字段。

## 澄清与补充记录

- 已吸收 Round 1 独立 Critique（`crit-slice-d-r1`）全部 5 项 Must-Fix 修订：
  1. 严守 `scripts/dev/preflight-suite.mjs:415-432` `checkPlatformLock`：所有多平台模板目录/路径/正则（`ISSUE_TEMPLATE_DIRS`/`PR_TEMPLATE_PATHS`/`PR_TEMPLATE_DIRS`/`PLATFORM_TEMPLATE_DOC_RE`）单源收口于 `kit/skills/lib/platform-registry.mjs`，非内核文件零平台字面量且零循环依赖；
  2. 对齐 `plan-index.mjs`（补 `updated` 与 worktree 优先去重）、`doc-slice-graph.mjs`（`filesByTask` 与 `scope_files` 并集合并）及 `--handoff` 契约（`!opts.handoff` 指向 `flow.mjs next --task <id> --handoff` / `doc-plan.mjs next --file "<rel>" --handoff`，不往未注册命令拼 `--handoff`）；
  3. 将 `scripts/dev/cli-parity.mjs`（`GLOBAL_FLAGS` 注册 `out`）纳入 `scope_files` 并同步各入口 `printHelp()`；约束 `resolveAvailableSkills` 禁无条件回退 `import.meta.url`（保 C10 断言）并重写兄弟套件可执行路径；`doc-plan-brief.mjs:169` 在 `filesNum === 0` 时跳过脏工作区采集；
  4. 补齐 `scripts/review.mjs:273` 改用 `sizeInfo.warn`、`survey-ecosystem.mjs`/`claims.mjs` 的 `packageScriptsByDir`、 `survey-workspace.mjs:465` 读取 `.pem`/证书首行与 `visual-brief-store.mjs:307` 兼容旧中文简报文件名；
  5. 补齐 `flow-inspect.mjs`（795L）、`doc-plan.mjs`（784L）、`doc-audit.mjs`（780L）、`doc-graph.mjs`（773L）、`pr-template-hydrate.mjs`（769L）全量近阈值 `<= 800L` 控行下沉方案。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；若常青架构已同步进 `docs/TDD.md`，随关联 `Todo` 成对归档至 `docs/archive/specs/`。

- **实际落地摘要**：完整落地 C1–C8 全部能力——单源协调者全量机械重注入（`buildCoordinatorRehydration`/`formatCoordinatorRehydrationBlock`）、`!opts.handoff` 派发路由、worktree 优先规划索引与 `.agents/` 镜像排重；Living Visual Brief 防空壳与短 ASCII+hash 键（兼读旧中文名）、`--files 0` 与只读调研直通 Case 1、兄弟套件安全自感知（保 C10）与 `--out` UTF-8 原子写盘；`gitignore(5)` 4 行解锁、遮蔽折叠、百级技能摘要化、受管 24KB 精准预警、Git Index 去 20k 截断、4KB 摘要头、子包隔离与可配置多保护分支；删除 `govern-docs.mjs` 重复路径校验并单源化 CWD 感知解析；存量文档去噪与流式单遍审计；PEM 公私钥精准识别、低熵占位过滤、扫描报告降级、`arch-rules` 分号与 `blindSpots` 聚类；多平台 Issue/MR 模板与 YAML Issue Forms 解析、缺标签降级、`retro` 槽位修复与 CI 去重；以及正反双向回归夹具 `scripts/dev/fixtures-brownfield-coexistence.mjs`。
- **与草案的差异**：为保证 `flow inspect(self)` 在全量 Re-Hydration 零精简前提下稳定通过 `bench.mjs` 性能预算，额外将 `flow-inspect.mjs` 仅 `handleStart` 使用的重型模块改为函数内按需并行动态导入，并在 `doc-graph.mjs` 中跳过非 `AGENTS.md` 常规代码反引号的冗余 `resolveFileCandidate` 调用、`plan-index.mjs` 中跳过已终结 worktree 与非必要归档读取，以及在 `triage-rules.mjs` 中排除只读调研假设问句（如「是否需要重构」）里的假设性动词误判。
- **关联同步文件**：经 `node scripts/equip.mjs .` 全量同步 `.agents/skills/` 与 `.agents/skills/.pf-manifest.json`；已同步 `docs/TDD.md` 模块清单补录 `scripts/dev/fixtures-brownfield-coexistence.mjs`。
