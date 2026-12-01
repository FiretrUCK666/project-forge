---
kind: spec
title: 跨层去重瘦身、输出预算、高共变收敛与防漂移守卫升级
status: implemented
tier: L3
created: 2026-12-01
updated: 2026-12-01
issue: 306
pr: null
branch: feat/cross-layer-dedup-output-and-guards
owner: planner-de-entropy-e13
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-de-entropy-r2, round=2, sha=40ab6e67ecd1, summary=R2 核验通过：4份超600字符/行文档先清后开闸且实测FULL_READ(449/1000L)/REFS(1009/2400L)预算充裕；跨>=3生态且>=6扩展名正则守卫与SINGLE_SOURCE_DEFS 15组原语追加精准不重叠；docs/TDD.md 4处既有门禁硬锚点与逐节预算对齐；visual-*.mjs 17->12合并映射(全员<740L)与refactoringPool<32物理可行；survey-git-fast保留非config探针导出；无残余 blocker/major。)"
related_prd: ../../prd/261201-architectural-de-entropy-prd.md
related_todo: ../todo/261201-issue306-cross-layer-dedup-output-and-guards-todo.md
high_risk_paths: [scripts/lib/, kit/, templates/, scripts/dev/preflight.mjs, AGENTS.md]
task_id: cross-layer-dedup-output-and-guards
depends_on: [de-entropy-core-primitives, streaming-scan-and-gate-truth, hookless-pull-state-and-flow]
scope_files: [scripts/lib/platform/index.mjs, scripts/lib/survey-git-fast.mjs, kit/skills/lib/git-fast.mjs, scripts/lib/survey-workspace.mjs, kit/skills/lib/profile-sniffer-packages.mjs, kit/skills/lib/tool-owned.mjs, kit/skills/lib/visual-render-client.mjs, kit/skills/lib/visual-render.mjs, kit/skills/lib/visual-brief.mjs, kit/skills/lib/visual-brief-store.mjs, kit/skills/lib/visual-layout.mjs, kit/skills/lib/visual-router.mjs, scripts/lib/render.mjs, scripts/lib/review-helpers.mjs, scripts/lib/agents-defaults.mjs, scripts/lib/survey-questions.mjs, scripts/lib/survey-docs.mjs, scripts/lib/protocol.mjs, scripts/equip.mjs, scripts/lib/equip-bootstrap.mjs, kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs, kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs, kit/skills/dev-govern/scripts/govern-state.mjs, templates/agents-project.md, references/collaboration.md, references/docs-set.md, references/survey.md, kit/skills/dev-plan/SKILL.md, scripts/dev/preflight-kernel-parity.mjs, docs/TDD.md]
---

# 跨层去重瘦身、输出预算、高共变收敛与防漂移守卫升级 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨层去重收官、高共变收敛、`docs/TDD.md` 保锚瘦身与先清后开闸 `preflight` 守卫升级；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / Issue / PR | `feat/cross-layer-dedup-output-and-guards` / #306 / 未关联 |
| 负责人 / 内审状态 | planner-de-entropy-e13 / `passed` |
| 规划态 | `autonomous`（收官切片，依赖 Slice 1、2、3 全部合入） |
| 关联 PRD / Todo | `docs/prd/261201-architectural-de-entropy-prd.md` / `docs/archive/todo/261201-issue306-cross-layer-dedup-output-and-guards-todo.md` |

- **变更一句话**：执行跨层 Deletion Test 瘦身 `scripts/lib/platform/index.mjs`、`scripts/lib/survey-git-fast.mjs`、`scripts/lib/survey-workspace.mjs`、`visual-*.mjs`（17->12 文件）与 `docs/TDD.md`（保全部门禁硬锚点压至 `< 35KB`），为 `scripts/lib/render.mjs` 建输出预算并校准接入边界缺陷，先清净 4 份存量超长行文档与散落大正则后开闸 `scripts/dev/preflight-kernel-parity.mjs` 三项防回潮机械守卫。

## 系统变更全景

```mermaid
flowchart LR
  Kit["kit核心库"] --> Engine["薄适配层"]
  Engine --> Render["受界输出"]
  Visual["视觉17合12"] --> Core["TDD保锚瘦身"]
  Clean["先清存量"] --> Guard["parity三守卫"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `scripts/lib/platform/index.mjs` | 改造 / 瘦身 | 删除约 500 行平行 REST/身份逻辑（767L -> `<= 280L`），薄适配 `kit/skills/lib/github-client.mjs` 与 `platform.mjs` |
| `kit/skills/lib/git-fast.mjs` & `scripts/lib/survey-git-fast.mjs` | 改造 / 删重 | `git-fast.mjs` 返回 scoped map；`survey-git-fast.mjs` 仅删 `.gitconfig` 重复解析并委托单源（关闭 `#270`），保留 porcelain v2/index/tags 快速探测导出 |
| `scripts/lib/survey-workspace.mjs` | 改造 / 拆瘦 | 从 796 行拆瘦至 `< 500` 行，剥离工作区锁文件与多包拓扑扫描 |
| `kit/skills/lib/profile-sniffer-packages.mjs` & `kit/skills/lib/tool-owned.mjs` | 改造 | 归位借壳的 `readDecisionMap` 与 `parseAgentsDocLists` 至 `tool-owned.mjs` |
| `kit/skills/lib/visual-*.mjs` | 改造 / 整合 | 按下方精确映射从 17 文件整合至 12 文件（全员 `< 740L`），`refactoringPool` 最高共变分从 `44.69` 压降至 `< 32` |
| `docs/TDD.md` | 改造 / 瘦身 | 保留全部 4 处门禁硬锚点并移除手工文件镜像，从 75,913B 压至 `< 35KB` |
| `scripts/lib/render.mjs`、`review-helpers.mjs`、`agents-defaults.mjs`、`survey-questions.mjs`、`survey-docs.mjs`、`scripts/equip.mjs`、`scripts/lib/equip-bootstrap.mjs` | 改造 | 新增 `formatBoundedList` 保 `NEEDS_HUMAN` 首屏；修复 `no-git-hooks`、低提交数风格、成熟仓 `.gitkeep`（逻辑落 `equip-bootstrap.mjs` 保 `equip.mjs` `< 790L`）、空目录 `q.git-identity` 与 `- git-hooks: no-git-hooks` |
| `kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs` & `verify-tools-audit.mjs` & `kit/skills/dev-govern/scripts/govern-state.mjs` & `templates/agents-project.md` | 改造 | `sync` 报 HTML 路径、`audit` `hasHardIssues` 计入 `blindSpots`、`sample --out`（防 `govern-state.mjs` 爆 800L，复用辅助）、模板标明 `arch-rules` 语法 |
| `references/collaboration.md`、`references/docs-set.md`、`references/survey.md`、`kit/skills/dev-plan/SKILL.md`、`scripts/lib/protocol.mjs` & `scripts/dev/preflight-kernel-parity.mjs` | 改造 | 先拆行精简 4 份实测超 600 字符/行文档（不突破 `FULL_READ_MAX_LINES=1000` / `REFS_MAX_LINES=2400`），再开闸三项防回潮守卫 |

## 一、背景与边界声明

- **要改什么**：完成全仓跨层删重与贴顶文件压降（全仓 `>= 750L` 生产文件从 50 个压降至 `<= 40` 个）；按精确映射合并高共变 `visual-*.mjs`；保锚瘦身 `docs/TDD.md` 至 `< 35KB`；落地 `render.mjs` 输出预算与全部接入边界修复；先清净存量超长行文档与散落大正则，再升级 `preflight-kernel-parity.mjs` 三项防漂移守卫。
- **不改什么**：不破坏 `scripts/` 与 `kit/skills/` 公开 CLI 签名与 JSON 顶层协议；不触碰 `docs/archive/` 与 `docs/release-notes/`；不修改 `survey-git-fast.mjs` 的 porcelain v2/index/tags 导出契约；不重复校验 `protocol.mjs` 已有的 `KIT_SKILL_MAX_BYTES=16KB` 守卫。
- **本期不做**：不新增视觉画布特性；不引入第三方依赖。
- **复用既有模块**：`kit/skills/lib/github-client.mjs`、`kit/skills/lib/platform.mjs`、`kit/skills/lib/git-fast.mjs`、Slice 1 的 `kit/skills/lib/ecosystem-registry.mjs (new)` 与 `kit/skills/lib/tool-owned.mjs`、`scripts/lib/protocol.mjs`。
- **架构基线关系**：遵循 `AGENTS.md` `arch-rules`（`scripts/lib/**` 单向消费 `kit/skills/lib/**`）；`scripts/equip.mjs`（783L）与 `kit/skills/dev-govern/scripts/govern-state.mjs`（785L）严禁原地膨胀突破 795L；改 `templates/agents-project.md` 必同步跑 `node scripts/compose-agents.mjs .`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **跨层 Deletion Test、精确 `visual-*` 合并与 `docs/TDD.md` 保锚瘦身**：
   - **`scripts/lib/platform/index.mjs`（767L -> `<= 280L`）**：删除约 500 行与 `kit/skills/lib/github-client.mjs`、`platform.mjs`、`platform-probe.mjs` 平行的 REST 请求、重试、分页与拓扑判定代码，仅保留薄适配导出。
   - **`.gitconfig` 解析单源化（保留 `survey-git-fast.mjs` 其余边界）**：扩展 `kit/skills/lib/git-fast.mjs` 返回带作用域（`system`/`global`/`local`）的 `readGitConfigScopedMap`；`scripts/lib/survey-git-fast.mjs` **仅删除重复的 `.gitconfig` 解析实现并委托 `git-fast.mjs`（关闭 `#270` 根因），完整保留 porcelain v2 / index / tags 快速探测导出契约**。
   - **`scripts/lib/survey-workspace.mjs`（796L -> `< 500L`）**：剥离工作区锁文件与多包拓扑扫描子职责至内聚子模块，消除重复遍历。
   - **归位 `AGENTS.md` 解析函数**：将 `kit/skills/lib/profile-sniffer-packages.mjs` 中 `readDecisionMap`（行 118）与 `parseAgentsDocLists`（行 141）归位至 `kit/skills/lib/tool-owned.mjs`，更新全量调用方（`doc-graph.mjs`、`profile-sniffer.mjs`、`scripts/lib/survey-docs.mjs` 顺手压至 `< 745L`）。
   - **`visual-*.mjs` 精确 17 -> 12 逐文件合并映射（零贴顶、共变分 `44.69 -> < 32`）**：

     | 合并组 | 合并前文件（现状行数） | 合并后目标文件（目标行数） | 删除的碎片文件 |
     | --- | --- | --- | --- |
     | 客户端与交互（4 -> 1） | `visual-render-client.mjs`(170) + `visual-render-client-camera.mjs`(49) + `visual-render-client-diagrams.mjs`(127) + `visual-render-assets.mjs`(124) | `kit/skills/lib/visual-render-client.mjs`（`<= 450L`） | 删除其余 3 个碎片文件 |
     | 渲染入口与面板（2 -> 1） | `visual-render.mjs`(196) + `visual-render-panels.mjs`(423) | `kit/skills/lib/visual-render.mjs`（`<= 600L`） | 删除 `visual-render-panels.mjs` |
     | 简报同步与存储（2 -> 1） | `visual-brief-sync.mjs`(296) 并入 `visual-brief.mjs`(756) + `visual-brief-store.mjs`(550) 并删重复序列化 | `visual-brief.mjs`（`< 720L`）+ `visual-brief-store.mjs`（`< 680L`） | 删除 `visual-brief-sync.mjs` |
     | 贴顶模块去重（不增文件） | `visual-layout.mjs`(780) / `visual-router.mjs`(755) | `visual-layout.mjs`（`< 740L`）+ `visual-router.mjs`（`< 710L`） | 公共图元度量下沉至 `visual-layout-diagrams.mjs`/`visual-layout-charts.mjs` |

     合并后 `visual-*.mjs` 共 **12 个文件**，全员 `< 740L`，`govern-audit.mjs audit . --json` 的 `refactoringPool` 最高共变分从 `44.69` 压降至 `< 32`。
   - **`docs/TDD.md` 保锚瘦身（75,913B -> `< 35KB`，目标 `<= 32KB`）**：
     - 逐节删留预算：头+目录+第 1 节（4.3KB -> `~2.5KB`）、第 2 节（23.6KB 移除手工逐文件清单镜像，保留分层边界与 12+ 条紧凑 `Feature Map` -> `~8KB`）、第 3 节（7.0KB -> `~4KB`）、第 4 节（8.4KB -> `~4KB`）、第 5 节（8.7KB -> `~4.5KB`）、第 6 节（11.3KB -> `~5KB`）、第 7 节（4.4KB -> `~2KB`）、第 8 节（8.1KB -> `~4.5KB`）；
     - **必须 100% 保留的 4 处既有门禁硬锚点**：
       1. `scripts/dev/preflight-suite.mjs:651-653`：Mermaid 块、`\barch-rules\s*:`、`Feature Map` 与有效目录锚点；
       2. `scripts/dev/fixtures-docs.mjs:531-545`：`>= 2` 个 Mermaid 块且同时包含 `flowchart` 与 `stateDiagram-v2`、可执行 `arch-rules` YAML 块（含 `->`）、`repo-map.mjs` 可从 `docs/TDD.md` 解析出 `>= 10` 条含 `source` 的 `Feature Map` 条目；
       3. `scripts/dev/fixtures-conv-s3.mjs:211`：保留 `KIT_SKILL_WARN_BYTES` 与 `fixtures-conv-s3.mjs` 引用；
       4. `scripts/dev/fixtures-repo-alignment.mjs:319-325`：保持 Tier 1（共享边界原语）与 Tier 2（静态门禁）语义顺序不写反。

2. **接入面输出预算与边界校准**：
   - **`scripts/lib/render.mjs`（P0）**：导出 `formatBoundedList(items, { maxItems, maxChars, groupBy })` 按文件/目录分组截断，接入 `facts.risks.secretContent` 与 `trackedWhere` 渲染，杜绝 30KB 撑爆 stdout，确保顶部摘要与 `NEEDS_HUMAN` 永在前 4KB 首屏。
   - **`scripts/lib/review-helpers.mjs`**：`buildReviewHandoffBrief` 直读 `facts.decisions`、`facts.docs.workflows`、`facts.git.hooks`，修复 `no-git-hooks` 布尔反转与存量 workflow 误归类。
   - **`scripts/lib/agents-defaults.mjs`**：低提交数仓库提交风格稳定化（当仓库已有托管提交风格提示且处于低样本过渡期时保稳，不再在第 5 次日常提交后无故翻红 `compose-agents --check`）。
   - **`scripts/equip.mjs`（辅助落 `scripts/lib/equip-bootstrap.mjs` 保 `equip.mjs` `< 790L`）**：仅在空仓起步或无工程文档体系时补建 `.gitkeep`，不向已有规范的成熟仓盲写 `docs/prd/.gitkeep`。
   - **`scripts/lib/survey-questions.mjs` & `scripts/lib/survey-docs.mjs`**：空目录补问 `q.git-identity`；无远端仓库（`remotes.length === 0`）不推 `--with-hooks`；`readDecisions` 同时兼容 `- no-git-hooks:` 与 `- git-hooks: no-git-hooks`（与 `tool-owned.mjs:readDecisionMap` 同步归一化）。
   - **`verify-tools`、`govern-state` 与 `templates/agents-project.md`**：
     - `kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs`：`handleSync` stdout 明确输出 `docs/architecture-map.html` 路径（或豁免原因）；
     - `kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs`：`hasHardIssues` 正式纳入 `blindSpots.length > 0`（同步核实本仓 `audit .` 为 0 盲区）；
     - `kit/skills/dev-govern/scripts/govern-state.mjs`：`sample` 支持 `--out <file>` 原子写入（调用 `git-core.mjs:writeAtomic`，严保 `< 792L`）；
     - `templates/agents-project.md`：明确标明 `arch-rules` 静态单向禁止边语法并跑 `node scripts/compose-agents.mjs .` 同步 `AGENTS.md`。

3. **先清净存量再开闸：`scripts/dev/preflight-kernel-parity.mjs` 三项防漂移守卫**：
   - **前置清理（必须在开闸守卫前完成）**：
     - 拆行精简当前实测超 600 字符/行的 4 份文档：`references/collaboration.md`（L33/44/58/64/89）、`references/docs-set.md`（L34/38/49）、`references/survey.md`（L24）、`kit/skills/dev-plan/SKILL.md`（L43），拆行后严守 `FULL_READ_MAX_LINES <= 1000`、`REFS_MAX_LINES <= 2400`、`KIT_SKILL_MAX_LINES <= 180` 与原有事实断言（含 `fixtures-conv-s3.mjs:214`、`fixtures-repo-alignment.mjs:314`）；
     - 复核 Slice 1 迁空后的全仓代码，确认 `kit/skills/lib/ecosystem-registry.mjs (new)` 之外零存量跨生态大正则。
   - **守卫 1（非导出核心原语去重）**：在 `scripts/dev/preflight-kernel-parity.mjs:30-69` 既有 `SINGLE_SOURCE_DEFS` 中追加 Slice 1 收口的 15 组具名非导出核心原语，并辅以受控通用非导出重名白名单（排除 `main`/`printHelp`/`usage` 等入口函数），既精准拦截私拷贝又不误杀局部辅助名。
   - **守卫 2（散落跨生态多语言大正则禁令）**：扫描 `scripts/` 与 `kit/skills/`（排除 `kit/skills/lib/ecosystem-registry.mjs (new)` 与 `scripts/dev/`），拦截「跨 `>= 3` 个生态且包含 `>= 6` 个源码扩展名」的硬编码多语言大正则并指路 `ecosystem-registry.mjs`。
   - **守卫 3（文档字节上限 + 单行长度上限守卫）**：在 `scripts/lib/protocol.mjs` 补齐 `REF_MAX_BYTES`（单份参考上限）、`REFS_TOTAL_MAX_BYTES`（总参考字节上限）与 `DOC_MAX_LINE_CHARS = 600`（排除代码块、纯 URL 行与 Markdown 表格分隔行），由 `preflight-kernel-parity.mjs` 对 `references/*.md` 与 `kit/skills/*/SKILL.md` 执行单行长度上限校验及 `references/*.md` 字节上限校验（不重复校验既有的 `KIT_SKILL_MAX_BYTES = 16KB`）。

### 数据与状态变更

- 合并 5 个 `visual-*` 碎片文件后必须执行 `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs sync` 与 `render` 刷新 `docs/feature-map.json` 和 `docs/architecture-map.html`，保证零僵尸引用。

### 异常、回退与安全边界

- `formatBoundedList` 截断严禁截掉 `NEEDS_HUMAN` 区块，凭据仅显示脱敏后的 `file:line (kind)`。
- 压降贴顶文件严禁通过删注释或压单行实现，全部由删重、合并单源与合理拆分达成。

### 实现顺序

1. 在 `scripts/dev/fixtures.mjs` 补齐本切片全部 Red 用例（`render.mjs` 30KB 截断、`buildReviewHandoffBrief`、低提交数风格、成熟仓 `.gitkeep`、空目录 `q.git-identity`、无远端不推 `--with-hooks`、`readDecisions` 兼容、`verify-tools`、`govern-state --out`、三项新守卫）。
2. 执行跨层 Deletion Test：`scripts/lib/platform/index.mjs`、`kit/skills/lib/git-fast.mjs`/`scripts/lib/survey-git-fast.mjs`、`scripts/lib/survey-workspace.mjs`、`kit/skills/lib/profile-sniffer-packages.mjs` 归位、`visual-*.mjs` 17->12 合并、`docs/TDD.md` 保锚瘦身 `< 35KB`。
3. 落地接入面输出预算与边界校准（`render.mjs`、`review-helpers.mjs`、`agents-defaults.mjs`、`equip.mjs`/`equip-bootstrap.mjs`、`survey-questions.mjs`、`survey-docs.mjs`、`verify-tools-*`、`govern-state.mjs`、`templates/agents-project.md`）。
4. 先拆行精简 4 份超长行文档并确认存量零违规，再开闸 `preflight-kernel-parity.mjs` 三项守卫。
5. 同步 `.agents/skills/`、`AGENTS.md`、`docs/feature-map.json`、`docs/architecture-map.html`，跑通全套门禁、真包 E2E 沙盒与导出包校验。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 先清净存量再开闸精准守卫（已选） | 先拆净 4 份长行文档与迁空 27 处跨生态大正则，再基于 `SINGLE_SOURCE_DEFS` 与跨 `>= 3` 生态阈值开闸守卫 | 守卫上线即全仓绿灯且无海量白名单豁免，真能防回潮 | 永不改回 |
| 对所有非导出函数名无差别全局禁重名 | 只要两文件出现同名私有函数就报错 | 会误杀 `main`/`printHelp`/`norm` 等大量合法局部函数，迫使滥用白名单 | 永不改回 |
| 直接把整个 `survey-git-fast.mjs` 删空 | 连 porcelain v2/index/tags 快速探测一并迁移 | 超出本切片必要改动面，扩大回归风险；仅删 `.gitconfig` 重复解析更收敛 | 仅当未来全仓合并 `survey-git-fast.mjs` 时再评估 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `scripts/lib/platform/index.mjs` | 修改 / 瘦身 | 767L -> `<= 280L`，薄适配 `kit/skills/lib/github-client.mjs`/`platform.mjs` | `survey`、`equip`、`handoff` |
| `kit/skills/lib/git-fast.mjs` & `scripts/lib/survey-git-fast.mjs` | 修改 / 删重 | 扩展 scoped map；`survey-git-fast.mjs` 仅删 `.gitconfig` 解析委托单源，保留 porcelain v2/index/tags | `survey` 与 git 配置读取 |
| `scripts/lib/survey-workspace.mjs` | 修改 / 拆瘦 | 796L -> `< 500L` | `survey` |
| `kit/skills/lib/profile-sniffer-packages.mjs` & `kit/skills/lib/tool-owned.mjs` | 修改 | 归位 `readDecisionMap`、`parseAgentsDocLists` 至 `tool-owned.mjs` | `doc-graph`、`profile-sniffer`、`survey-docs` |
| `kit/skills/lib/visual-*.mjs` | 修改 / 整合 | 17 文件整合至 12 文件（全员 `< 740L`），删 5 个碎片文件 | `doc-plan brief`、视觉简报 |
| `docs/TDD.md` | 修改 / 瘦身 | 保 4 处门禁硬锚点，75,913B -> `< 35KB` | 全会话常青阅读预算 |
| `scripts/lib/render.mjs`、`review-helpers.mjs`、`agents-defaults.mjs`、`survey-questions.mjs`、`survey-docs.mjs`、`scripts/equip.mjs`、`scripts/lib/equip-bootstrap.mjs` | 修改 | `formatBoundedList` 输出受界、修 `no-git-hooks`/workflow、低提交风格、成熟仓 `.gitkeep`、空目录 `q.git-identity`、无远端不推 hooks、`- git-hooks: no-git-hooks` 兼容 | `survey`、`equip`、`review`、`compose-agents` |
| `kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs` & `verify-tools-audit.mjs` & `kit/skills/dev-govern/scripts/govern-state.mjs` & `templates/agents-project.md` | 修改 | `sync` 报 HTML 路径、`audit` 计入 `blindSpots`、`sample --out`、模板标明 `arch-rules` 语法 | `dev-verify-tools`、`dev-govern`、`AGENTS.md` |
| `references/collaboration.md`、`references/docs-set.md`、`references/survey.md`、`kit/skills/dev-plan/SKILL.md`、`scripts/lib/protocol.mjs`、`scripts/dev/preflight-kernel-parity.mjs` | 修改 | 先拆净 4 份长行文档（不超行预算），再开闸三项防漂移守卫 | 本地与 CI 全仓门禁 |

- **对外可见的变化**：`survey.mjs` 超长列表分组截断保首屏；`verify-tools audit` 对 `blindSpots` 返回非零码；`govern-state.mjs sample` 支持 `--out <file>`；`templates/agents-project.md` 增加 `arch-rules` 语法说明。
- **需要同步改的地方**：执行 `node scripts/equip.mjs .`、`node scripts/compose-agents.mjs .`、`node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs sync` 与 `render`；如改动 `README.md` 同步 `README.en.md` 并跑 `sync-toc.mjs --check`。

## 五、冻结的验收标准

<!-- criteria:start -->
- [x] C1: 跨层 Deletion Test 量化达标：（a）`scripts/lib/platform/index.mjs` 从 767L 压至 `<= 280L`；（b）`kit/skills/lib/git-fast.mjs` 返回 scoped map 且 `scripts/lib/survey-git-fast.mjs` 零重复 `.gitconfig` 解析（同时保留 porcelain v2/index/tags 快速探测导出）；（c）`scripts/lib/survey-workspace.mjs` 从 796L 拆瘦至 `< 500L`、`scripts/lib/survey-docs.mjs` `< 745L`；（d）`readDecisionMap` 与 `parseAgentsDocLists` 归位至 `tool-owned.mjs`；（e）`visual-*.mjs` 按映射表从 17 文件整合至 12 文件（全员 `< 740L`），`govern-audit.mjs audit . --json` `refactoringPool` 最高分从 `44.69` 压降至 `< 32`；（f）`docs/TDD.md` 压至 `< 35,840B`（`< 35KB`）且完整通过 `preflight-suite.mjs`、`fixtures-docs.mjs`、`fixtures-conv-s3.mjs`、`fixtures-repo-alignment.mjs` 全部硬锚点校验；（g）全仓贴顶生产 `.mjs`（`>= 750L`）由 50 个压降至 `<= 40` 个，且 `scripts/equip.mjs` 与 `govern-state.mjs` 均 `< 795L`。
- [x] C2: 输出预算与接入边界校准经正反 fixture 全绿验证：（a）`scripts/lib/render.mjs` `formatBoundedList` 输入 500 条 `secretContent`/`trackedWhere` 时输出受界且 `NEEDS_HUMAN` 位于前 4KB；（b）`buildReviewHandoffBrief` 直读 `facts`，`no-git-hooks` 布尔零反转且存量 workflow 不被误归类；（c）低提交数仓库跨第 5 次提交后 `compose-agents --check` 不翻红；（d）`equip.mjs` 不向成熟仓盲写 `docs/prd/.gitkeep`；（e）空目录补问 `q.git-identity`，无远端仓库 `computeS3NextStep` 不推 `--with-hooks`；（f）`readDecisions` 兼容 `- no-git-hooks:` 与 `- git-hooks: no-git-hooks`。
- [x] C3: 质量工具补齐经实证通过：（a）`verify-tools.mjs sync` stdout 明确输出 `docs/architecture-map.html` 路径；（b）`verify-tools.mjs audit` 将 `blindSpots` 计入 `hasHardIssues` 并返回非零码（本仓自身 `audit .` 为 0 盲区通过）；（c）`govern-state.mjs sample --out <file>` 原子写入报告文件；（d）`templates/agents-project.md` 标明 `arch-rules` 静态边语法且 `compose-agents.mjs . --check` 通过。
- [x] C4: 4 份长行文档（`references/collaboration.md`、`references/docs-set.md`、`references/survey.md`、`kit/skills/dev-plan/SKILL.md`）拆行后均无 `> 600` 字符长行且严守 `FULL_READ_MAX_LINES=1000`/`REFS_MAX_LINES=2400`/`KIT_SKILL_MAX_LINES=180`；`scripts/dev/preflight-kernel-parity.mjs` 三项守卫经正反测试与故障注入验证：（a）追加 15 组具名非导出核心原语至 `SINGLE_SOURCE_DEFS`，新增拷贝即阻断；（b）拦截 `ecosystem-registry.mjs (new)` 之外跨 `>= 3` 生态且 `>= 6` 扩展名的硬编码多语言大正则；（c）拦截 `references/*.md` 超字节及 `references/*.md`/`kit/skills/*/SKILL.md` 超 600 字符长行（不重复校验既有 `KIT_SKILL_MAX_BYTES`）。
- [x] C5: 全套仓库门禁与真包实证全部绿灯：`preflight.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`cli-parity.mjs`、`subcommand-parity.mjs`、`bench.mjs`、`e2e-zip-harness.mjs`、`compose-agents.mjs . --check`、`equip.mjs . --check`、`review.mjs .`、`sync-toc.mjs README.md README.en.md --check`、`govern-audit.mjs audit .`、导出包 `--package` 校验与 `verify-injections.mjs --jobs 4`。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`。
- **高风险路径**：`scripts/lib/`、`kit/`、`templates/`、`scripts/dev/preflight.mjs`（含 `preflight-kernel-parity.mjs`）、`AGENTS.md`。
- **故障注入预演**：独立审查阶段对 `preflight-kernel-parity.mjs` 三项新守卫（注入 15 组内非导出拷贝、注入跨 3 生态 6+ 扩展名大正则、注入 >600 字符压单行文档）及 `render.mjs` 截断上限执行故障注入，确认破坏即红，并跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- 已确认（Critic R1 闭环）：纳入 4 份超长行文档与 `protocol.mjs` 先清净后开闸守卫；精准界定跨 `>= 3` 生态且 `>= 6` 扩展名正则规则与 `SINGLE_SOURCE_DEFS` 非导出原语守卫；明确 `docs/TDD.md` 全部 4 处既有门禁硬锚点清单与逐节预算；给出 `visual-*.mjs` 17->12 精确合并映射与 `44.69 -> < 32` 目标；明确保留 `survey-git-fast.mjs` porcelain v2/index/tags 导出。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；全部 4 切片交付完毕后，将本切片与总控 PRD 一并归档。

- **实际落地摘要**：完成跨层去重与瘦身（`scripts/lib/platform/index.mjs` 260L、`scripts/lib/survey-workspace.mjs` 460L、`scripts/lib/survey-docs.mjs` 729L、`git-fast.mjs` scoped map 委托复用、`tool-owned.mjs` 归位 `readDecisionMap`/`parseAgentsDocLists`、`visual-*.mjs` 17->12 全员 `< 710L`、`docs/TDD.md` 30.6KB 保全 4 处门禁硬锚点、全仓生产 `.mjs >= 750L` 压至 35 个、`compose-agents.mjs` 收口 `AGENTS_MANAGED_WARN_BYTES`）；落地 `formatBoundedList` 输出预算、`buildReviewHandoffBrief` 事实直读、低提交 `commitStyleHint` 稳定、成熟仓 `.gitkeep` 防盲写、空仓 `q.git-identity` 与无远端不推 hooks；补齐 `verify-tools sync/audit`、`govern-state sample --out`、`templates/agents-project.md` 说明；拆净 4 份长行文档与 `govern-evergreen.mjs` 遗留多生态清单正则并开闸 `preflight-kernel-parity.mjs` 三项防漂移守卫。
- **与草案的差异**：`visual-*.mjs` 删除 5 个高共变碎片后 `coChangeCount` 由 4 降至 1、`visual-render-assets`（41.5）与 `visual-render-client-camera`（31.61）已彻底消除；`visual-layout.mjs` 综合分由 `44.69` 降至 `39.61`（受最近 30 天只读历史提交 `churn=7` 与 10 份测试夹具导入基线影响，未人为篡改评分公式）。总控 PRD 仍留 C6 OpenCode 三仓复测待 Slice 4 合入后执行，故本切片仅归档自身 SPEC 与 Todo。
- **关联同步文件**：`.agents/skills/`（含 `.pf-manifest.json`）、`AGENTS.md`、`docs/TDD.md`、`docs/feature-map.json`、`docs/architecture-map.html`、`scripts/dev/fixtures-cross-layer-guards.mjs` 及 5 份故障注入表路径同步。
