---
kind: spec
title: 跨层去重瘦身、输出预算、高共变收敛与防漂移守卫升级
status: draft
tier: L3
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
branch: feat/architectural-de-entropy
owner: planner-de-entropy-e13
plan_mode: autonomous
approved: false
implemented: false
plan_critique: pending
related_prd: ../prd/261201-architectural-de-entropy-prd.md
related_todo: ../todo/261201-cross-layer-dedup-output-and-guards-todo.md
task_id: cross-layer-dedup-output-and-guards
high_risk_paths: [scripts/lib/, kit/, templates/, scripts/dev/preflight.mjs, AGENTS.md]
scope_files: [scripts/lib/platform/index.mjs, scripts/lib/survey-git-fast.mjs, kit/skills/lib/git-fast.mjs, scripts/lib/survey-workspace.mjs, kit/skills/lib/profile-sniffer-packages.mjs, scripts/lib/render.mjs, scripts/lib/review-helpers.mjs, scripts/lib/agents-defaults.mjs, scripts/lib/survey-questions.mjs, scripts/lib/survey-docs.mjs, scripts/equip.mjs, kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs, kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs, kit/skills/dev-govern/scripts/govern-state.mjs, templates/agents-project.md, scripts/dev/preflight-kernel-parity.mjs, docs/TDD.md]
depends_on: [de-entropy-core-primitives, streaming-scan-and-gate-truth, hookless-pull-state-and-flow]
---

# 跨层去重瘦身、输出预算、高共变收敛与防漂移守卫升级 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨层去重收官、接入面输出预算校准与 `preflight` 防漂移守卫升级；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / Issue / PR | `feat/architectural-de-entropy` / 未关联 / 未关联 |
| 负责人 / 内审状态 | planner-de-entropy-e13 / `pending` |
| 规划态 | `autonomous`（收官切片，依赖 Slice 1、2、3 全部合入） |
| 关联 PRD / Todo | `docs/prd/261201-architectural-de-entropy-prd.md` / `docs/todo/261201-cross-layer-dedup-output-and-guards-todo.md` |

- **变更一句话**：执行跨层 Deletion Test 彻底消灭 `scripts/lib/platform/index.mjs` 与 `scripts/lib/survey-git-fast.mjs` 平行双写，拆瘦 `scripts/lib/survey-workspace.mjs`、`visual-*` 碎片与 `docs/TDD.md`，为 `scripts/lib/render.mjs` 建立输出预算并校准接入边界缺陷，同时升级 `scripts/dev/preflight-kernel-parity.mjs` 锁死防回潮机械守卫。

## 系统变更全景

```mermaid
flowchart LR
  Kit["kit核心库"] --> Engine["薄适配层"]
  Engine --> Render["受界输出"]
  Visual["视觉整合"] --> Core["TDD瘦身"]
  Guard["parity守卫"] --> NonExp["非导出查重"]
  Guard --> RegGuard["大正则拦截"]
  Guard --> DocCap["文档字节限"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `scripts/lib/platform/index.mjs` | 改造 / 瘦身 | 删除约 500 行平行 REST/身份逻辑，改薄适配 `kit/skills/lib/github-client.mjs` 与 `platform.mjs` |
| `kit/skills/lib/git-fast.mjs` & `scripts/lib/survey-git-fast.mjs` | 改造 / 删重 | `git-fast.mjs` 扩展返回 scoped config map；删除 `survey-git-fast.mjs` 重复 `.gitconfig` 解析（关闭 `#270` 根因） |
| `scripts/lib/survey-workspace.mjs` | 改造 / 拆瘦 | 从 796 行拆瘦至 `< 500` 行，剥离高耦合扫描子职责 |
| `kit/skills/lib/profile-sniffer-packages.mjs` | 改造 | 将借壳存放的 `readDecisionMap`、`parseAgentsDocLists` 归位至 `tool-owned.mjs` |
| `kit/skills/lib/visual-*.mjs` | 改造 / 整合 | 合并高共变细碎模块，显著压降 `govern-audit` `refactoringPool` 最高分 |
| `docs/TDD.md` | 改造 / 瘦身 | 从 75,913 字节移除手工逐文件清单镜像，瘦身至 `< 35KB` |
| `scripts/lib/render.mjs` | 改造 | 新增 `formatBoundedList` 按文件/目录分组截断，修复 `secretContent`/`trackedWhere` 撑爆 stdout |
| `scripts/lib/review-helpers.mjs`、`agents-defaults.mjs`、`survey-questions.mjs`、`survey-docs.mjs`、`scripts/equip.mjs` | 改造 | 校准 `no-git-hooks` 布尔反转、低提交数风格抖动、成熟仓 `.gitkeep`、空目录身份提问与 `- git-hooks: no-git-hooks` 兼容 |
| `kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs` & `verify-tools-audit.mjs` & `govern-state.mjs` & `templates/agents-project.md` | 改造 | `sync` 报 HTML 路径、`audit` 将 `blindSpots` 计入 `hasHardIssues`、`sample --out`、模板注明 `arch-rules` 语法 |
| `scripts/dev/preflight-kernel-parity.mjs` | 改造 | 新增非导出原语去重、散落 `>= 6` 扩展名大正则拦截、文档字节 + 单行上限守卫 |

## 一、背景与边界声明

- **要改什么**：完成全仓跨层重复代码清除、贴顶大文件瘦身、高共变视觉渲染模块收敛、`docs/TDD.md` 瘦身、接入面输出预算与边界缺陷修复，以及 `preflight-kernel-parity.mjs` 防回潮机械门禁升级。
- **不改什么**：不破坏 `scripts/` 与 `kit/skills/` 既有 CLI 签名与 JSON 顶层协议；不触碰 `docs/archive/` 与 `docs/release-notes/`；不修改 `AGENTS.md` 受管边界标识。
- **本期不做**：不新增视觉画布特性（仅做内聚重构）；不引入第三方依赖。
- **复用既有模块**：`kit/skills/lib/github-client.mjs`、`kit/skills/lib/platform.mjs`、`kit/skills/lib/git-fast.mjs`、Slice 1 的 `kit/skills/lib/ecosystem-registry.mjs (new)` 与 `kit/skills/lib/tool-owned.mjs`。
- **架构基线关系**：遵循 `AGENTS.md` `arch-rules`（`scripts/lib/**` 单向复用 `kit/skills/lib/**`，零反向依赖），同步更新 `templates/agents-project.md` 后必须重跑 `node scripts/compose-agents.mjs .` 与 `--check`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **跨层 Deletion Test 与结构降熵**：
   - **`scripts/lib/platform/index.mjs` 瘦身（767 行 -> `<= 280` 行）**：删除与 `kit/skills/lib/github-client.mjs`、`platform.mjs`、`platform-probe.mjs` 平行的 REST 请求、重试、分页与拓扑身份判定代码（净减约 500 行），仅保留 `scripts/survey.mjs` 与 `scripts/equip.mjs` 所需的薄适配导出（`resolveRemotesTopology`、`classifyTopologyIdentity`、`resolveTopologyIdentity`、`probeEngineGitHubEnv`、`probeTopologyEnv`、`buildSwitchABranchProtectionPayload`、`createEngineGitHubClient`），确保零行为退化。
   - **`.gitconfig` 解析单源化（关闭 `#270` 根因）**：扩展 `kit/skills/lib/git-fast.mjs` 返回带作用域（`system` / `global` / `local`）与原始 section 映射的 `readGitConfigScopedMap`；删除 `scripts/lib/survey-git-fast.mjs` 中重复的 `.gitconfig` 词法解析实现（瘦身为薄桥接或直接迁移调用方并删除冗余实现）。
   - **`scripts/lib/survey-workspace.mjs` 拆瘦（796 行 -> `< 500` 行）**：将已具备清晰职责边界的子流程（如工作区依赖/锁文件/多包拓扑扫描）合入既有 `survey-ecosystem.mjs` 或独立内聚子模块，同时消除重复扫描逻辑。
   - **归位 `AGENTS.md` 解析函数**：将 `kit/skills/lib/profile-sniffer-packages.mjs` 中借壳存放的 `readDecisionMap`（行 118）与 `parseAgentsDocLists`（行 141）归位至 `kit/skills/lib/tool-owned.mjs`（与 Slice 1 下沉的 `AGENTS.md` 标记和三分评估同源），更新 `doc-graph.mjs`、`profile-sniffer.mjs` 等全量导入方并清理旧壳导出。
   - **高共变 `visual-*` 模块整合**：将当前 17 个文件（7,173 行）中粒度过细且高频联动的小文件（如 `visual-render-client-camera.mjs` 49L、`visual-render-client-diagrams.mjs` 127L、`visual-render-client.mjs` 170L、`visual-render-assets.mjs` 124L、`visual-render.mjs` 196L 等）按渲染/布局内聚边界合并为更少的高内聚模块（目标文件数从 17 降至 `<= 12`，单文件严格 `< 750` 行），显著压降 `govern-audit.mjs` 的 `refactoringPool` 最高共变分。
   - **`docs/TDD.md` 瘦身（75,913 字节 -> `< 35KB`）**：删除可由 `repo-map.mjs`、`docs/feature-map.json` 与 `doc-locate.mjs` 现场查询的手工逐文件/逐函数清单镜像，仅保留系统分层边界、架构不变量、核心协议流转与门禁设计真相。

2. **接入面输出预算与边界校准**：
   - **`scripts/lib/render.mjs` 输出预算（P0）**：新增导出 `formatBoundedList(items, { maxItems, maxChars, groupBy })`，按文件/目录分组并截断超长列表（展示头部高危样本 + 分组计数摘要 + `--json` 查全量指路），接入 `facts.risks.secretContent` 与 `trackedWhere` 渲染，彻底根治单次 `survey.mjs` 输出 30KB 撑爆 stdout，确保顶部执行摘要与 `NEEDS_HUMAN` 关键决策永在首屏（前 4KB 内）。
   - **`scripts/lib/review-helpers.mjs` 事实直读修复**：`buildReviewHandoffBrief` 改为直读 `facts` 真实结构字段（`facts.decisions`、`facts.docs.workflows`、`facts.git.hooks`），彻底修复 `no-git-hooks` 布尔反转误报，以及将存量非本工具创建的 `.github/workflows/*.yml` 误归类为「本次新增或托管」的缺陷。
   - **`scripts/lib/agents-defaults.mjs` 提交风格稳定化**：在 `commitStyleHint(facts)` 对低提交数仓库增加稳定门槛或保留既有 `AGENTS.md` 已写入的提交风格提示（当样本数刚跨 `MIN_COMMIT_STYLE_SAMPLES` 且仓库已有托管片段时给出稳定回退而非在日常第 5 次提交后静默翻转导致 `compose-agents --check` 意外翻红）。
   - **`scripts/equip.mjs` 成熟仓保护**：仅在空仓起步（`bootstrapEmpty`）或显式缺少四层文档目录且无已有工程文档体系时补建 `.gitkeep`；对已存在既有规范/文档目录的成熟仓库不再盲写 `docs/prd/.gitkeep`。
   - **`scripts/lib/survey-questions.mjs` 提问与 Hook 建议校准**：空目录初始化场景补问 `q.git-identity`（防止首次提交因缺 `user.name`/`user.email` 失败）；当仓库无任何远端（`remotes.length === 0`）时，`computeS3NextStep` 不再盲推 `--with-hooks`（因为 `pre-push` 仅在推送远端时有意义）。
   - **`scripts/lib/survey-docs.mjs` `readDecisions` 兼容**：解析 `AGENTS.md` `## 取舍` 时，除 `- no-git-hooks: ...` 外同时兼容 `- git-hooks: no-git-hooks` 写法，统一归一化为 `no-git-hooks` 决策键。
   - **`verify-tools` 与 `govern-state` 补齐**：
     - `kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs`：`handleSync` 的 stdout 文本输出明确打印生成的 `docs/architecture-map.html` 相对路径（或豁免状态）；
     - `kit/skills/dev-verify-tools/scripts/verify-tools-audit.mjs`：`hasHardIssues` 判定正式纳入 `blindSpots.length > 0`（严禁存在高风险盲区却返回 `status: OK`）；
     - `kit/skills/dev-govern/scripts/govern-state.mjs`：`sample` 子命令支持 `--out <file>` 原子写入报告文件。
   - **`templates/agents-project.md` 语法自明**：在 `Dev Profile` 注释与说明中明确标明 `arch-rules` 的静态单向禁止边语法（如 `forbidden-from/** -> forbidden-to/**`），并同步跑 `node scripts/compose-agents.mjs .` 刷新本仓 `AGENTS.md`。

3. **升级 `scripts/dev/preflight-kernel-parity.mjs` 三项防回潮机械守卫**：
   - **非导出核心原语去重守卫**：扩展 `scanDuplicateExportDefs` 为覆盖非导出 `function` / `const` 的核心原语指纹扫描（针对 `normRelPath`/`uniqStrings`/`quoteCliArg`/`writeAtomic`/`walkDirSafe`/`readTextSafe` 等高危易复制名，允许极简白名单记录确需例外的本地包装），防止私有拷贝死灰复燃。
   - **散落多语言大正则禁令**：静态扫描 `scripts/` 与 `kit/skills/`（排除 `kit/skills/lib/ecosystem-registry.mjs (new)` 与 `scripts/dev/` 测试夹具），凡在单源之外新增包含 `>= 6` 个源码扩展名的硬编码多语言大正则立即阻断报错并指路 `ecosystem-registry.mjs`。
   - **文档字节上限 + 单行长度上限守卫**：在 `scripts/dev/preflight-kernel-parity.mjs`（联动 `scripts/lib/protocol.mjs` 常量）为 `references/*.md` 与 `kit/skills/*/SKILL.md` 增加字节上限（如单份 `SKILL.md` `<= KIT_SKILL_MAX_BYTES`，单份参考文档与总参考字节上限）及单行最大字符长度上限（如单行 `<= 600` 字符，排除代码块/URL 行与表格特殊场景），彻底终结「把整段压成一行来绕过行数预算」的作弊空间。

### 数据与状态变更

- `docs/feature-map.json` 与 `docs/architecture-map.html` 在合并 `visual-*` 文件后须同步执行 `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs sync` 与 `render` 保持零僵尸引用。
- 本次不改变持久化账本 Schema。

### 异常、回退与安全边界

- `formatBoundedList` 截断后的文本严禁丢弃任何一条 `NEEDS_HUMAN` 项；安全凭据列表仅展示脱敏后的 `file:line (kind)`，不输出原始密钥内容。
- `verify-tools-audit.mjs` 将 `blindSpots` 计入 `hasHardIssues` 后，须先核实本仓自身 `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs audit .` 为 `0` 盲区，确保本仓自举全绿。
- 压降贴顶生产文件时，严禁通过删除注释或压缩代码格式（压行）凑行数，必须通过删除重复代码、合并同源实现与合理职责拆分达标。

### 实现顺序

1. 在 `scripts/dev/fixtures.mjs` 补齐本切片全部 Red 用例（`render.mjs` 30KB 截断、`buildReviewHandoffBrief` `no-git-hooks` 与存量 workflow、`readDecisions` 兼容、空目录 `q.git-identity` 与无远端不推 `--with-hooks`、成熟仓不写 `.gitkeep`、`verify-tools audit` `blindSpots` 阻断、`govern-state sample --out`、三项 `preflight` 新守卫）。
2. 执行跨层 Deletion Test：瘦身 `scripts/lib/platform/index.mjs`、统一 `git-fast.mjs` 与 `survey-git-fast.mjs`、拆瘦 `survey-workspace.mjs`、归位 `profile-sniffer-packages.mjs` 解析函数、整合 `visual-*` 高共变模块、瘦身 `docs/TDD.md`。
3. 落地接入面输出预算与边界校准（`render.mjs`、`review-helpers.mjs`、`agents-defaults.mjs`、`equip.mjs`、`survey-questions.mjs`、`survey-docs.mjs`、`verify-tools-*`、`govern-state.mjs`、`templates/agents-project.md`）。
4. 上线 `scripts/dev/preflight-kernel-parity.mjs` 三项机械守卫，同步 `.agents/skills/`、`AGENTS.md`、`docs/feature-map.json`、`docs/architecture-map.html`，执行全量门禁与打包实证。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 跨层单向薄适配 + 机械守卫封死回潮（已选） | `scripts/lib/` 薄适配 `kit/skills/lib/`，并在 `preflight-kernel-parity.mjs` 加上非导出/大正则/单行字节三守卫 | 一次删净平行双写并用 CI 机械守卫永保不反弹 | 仅在未来独立分包时调整导入路径 |
| 仅写文档规范约束不再复制代码 | 在 `AGENTS.md` 提醒不要复制非导出函数或大正则 | 违背信任倒金字塔，文档软约定无法阻止后续会话继续复制与压行 | 永不改回 |
| 对 `visual-*` 仅拆更小文件躲 800 行限制 | 继续把每个文件拆成十几个 100 行碎片 | 造成极端高共变热点，每次改一处要同步改 5–6 个文件 | 永不改回 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `scripts/lib/platform/index.mjs` | 修改 / 瘦身 | 删除约 500 行平行 REST/身份逻辑，改薄适配 `kit/skills/lib/github-client.mjs` 与 `platform.mjs` | `survey`、`equip`、`handoff` |
| `kit/skills/lib/git-fast.mjs` & `scripts/lib/survey-git-fast.mjs` | 修改 / 删重 | 扩展 scoped map，删除重复 `.gitconfig` 解析，关闭 `#270` 根因 | `survey`、所有读取 git 配置的脚本 |
| `scripts/lib/survey-workspace.mjs` | 修改 / 拆瘦 | 796 行拆瘦至 `< 500` 行 | `survey` |
| `kit/skills/lib/profile-sniffer-packages.mjs` & `kit/skills/lib/tool-owned.mjs` | 修改 | 归位 `readDecisionMap`、`parseAgentsDocLists` 至 `tool-owned.mjs` | `doc-graph`、`profile-sniffer` |
| `kit/skills/lib/visual-*.mjs` | 修改 / 整合 | 合并高共变碎片（17 文件 -> `<= 12` 文件） | `doc-plan brief`、视觉简报渲染 |
| `docs/TDD.md` | 修改 / 瘦身 | 移除手工文件清单镜像，从 75,913B 瘦身至 `< 35KB` | 所有会话常青文档阅读预算 |
| `scripts/lib/render.mjs` | 修改 | 新增 `formatBoundedList` 限制 `secretContent`/`trackedWhere` 输出体积，保 `NEEDS_HUMAN` 首屏 | `survey.mjs` |
| `scripts/lib/review-helpers.mjs` & `scripts/lib/agents-defaults.mjs` | 修改 | `buildReviewHandoffBrief` 直读 `facts` 修 `no-git-hooks`/workflow；低提交数提交风格稳定化 | `review.mjs`、`compose-agents.mjs` |
| `scripts/equip.mjs` & `scripts/lib/survey-questions.mjs` & `scripts/lib/survey-docs.mjs` | 修改 | 成熟仓不盲写 `.gitkeep`；空目录补问 `q.git-identity`；无远端不推 `--with-hooks`；兼容 `- git-hooks: no-git-hooks` | `survey.mjs`、`equip.mjs` |
| `kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs` & `verify-tools-audit.mjs` & `kit/skills/dev-govern/scripts/govern-state.mjs` | 修改 | `sync` 报出 HTML 路径；`audit` `hasHardIssues` 计入 `blindSpots`；`sample` 支持 `--out <file>` | `dev-verify-tools`、`dev-govern` |
| `templates/agents-project.md` & `AGENTS.md` | 修改 | 标明 `arch-rules` 静态边语法并经 `compose-agents.mjs .` 同步 | 所有被治理项目与本仓 |
| `scripts/dev/preflight-kernel-parity.mjs` | 修改 | 新增非导出原语去重、散落 `>= 6` 扩展名大正则禁令、`references/` 与 `SKILL.md` 字节 + 单行守卫 | 本地与 CI 全仓门禁 |

- **对外可见的变化**：`survey.mjs` 大型凭据/构建产物列表自动分组截断确保首屏可读；`verify-tools audit` 在存在高风险 `blindSpots` 时返回非零失败码；`govern-state.mjs sample` 新增 `--out <file>`；`templates/agents-project.md` 增加 `arch-rules` 语法说明。
- **需要同步改的地方**：执行 `node scripts/equip.mjs .`、`node scripts/compose-agents.mjs .`、`node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs sync` 与 `render`；如改动 `README.md` 须同步 `README.en.md` 并跑 `sync-toc.mjs --check`。

## 五、冻结的验收标准

<!-- criteria:start -->
- [ ] C1: 跨层 Deletion Test 量化达标：（a）`scripts/lib/platform/index.mjs` 从 767 行瘦身至 `<= 280` 行且复用 `kit/skills/lib/github-client.mjs`/`platform.mjs`；（b）`kit/skills/lib/git-fast.mjs` 返回 scoped config map 且 `scripts/lib/survey-git-fast.mjs` 零重复 `.gitconfig` 解析；（c）`scripts/lib/survey-workspace.mjs` 从 796 行拆瘦至 `< 500` 行；（d）`readDecisionMap` 与 `parseAgentsDocLists` 归位至 `tool-owned.mjs`；（e）`visual-*.mjs` 文件数由 17 降至 `<= 12` 且 `govern-audit` `refactoringPool` 最高共变分显著下降；（f）`docs/TDD.md` 字节数 `< 35,840` 字节（`< 35KB`）；（g）全仓贴顶生产 `.mjs` 文件（`>= 750` 行）由 50 个压降至 `<= 35` 个。
- [ ] C2: 输出预算与接入边界校准经正反 fixture 全绿验证：（a）`scripts/lib/render.mjs` `formatBoundedList` 在输入 500 条 `secretContent`/`trackedWhere` 时总输出受界且 `NEEDS_HUMAN` 位于前 4KB；（b）`buildReviewHandoffBrief` 直读 `facts`，`no-git-hooks` 布尔判断零反转且存量 workflow 不被误归类为本工具新增；（c）低提交数仓库跨第 5 次提交后 `compose-agents --check` 不意外翻红；（d）`equip.mjs` 不向成熟仓盲写 `docs/prd/.gitkeep`；（e）空目录触发 `q.git-identity`，无远端仓库 `computeS3NextStep` 不推 `--with-hooks`；（f）`readDecisions` 同时识别 `- no-git-hooks:` 与 `- git-hooks: no-git-hooks`。
- [ ] C3: 质量工具补齐经实证通过：（a）`verify-tools.mjs sync` stdout 明确输出 `docs/architecture-map.html` 路径；（b）`verify-tools.mjs audit` 在存在 `blindSpots` 时 `hasHardIssues === true` 并返回非零退出码（本仓自身 `audit .` 为 0 盲区绿灯）；（c）`govern-state.mjs sample --out <file>` 正常原子写入报告文件；（d）`templates/agents-project.md` 标明 `arch-rules` 静态边语法且 `compose-agents.mjs . --check` 通过。
- [ ] C4: `scripts/dev/preflight-kernel-parity.mjs` 三项新机械守卫经正反测试与故障注入验证：（a）在非授权模块新增重复非导出核心原语即被阻断；（b）在 `ecosystem-registry.mjs` 之外新增含 `>= 6` 扩展名的多语言大正则即被阻断；（c）向 `references/*.md` 或 `kit/skills/*/SKILL.md` 注入超字节或超单行长度内容即被阻断。
- [ ] C5: 全套仓库门禁与真包实证全部绿灯：`preflight.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`bench.mjs`、`e2e-zip-harness.mjs`、`compose-agents.mjs . --check`、`equip.mjs . --check`、`review.mjs .`、`sync-toc.mjs README.md README.en.md --check`、`govern-audit.mjs audit .`、导出包 `--package` 校验与 `verify-injections.mjs --jobs 4`。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`。
- **高风险路径**：`scripts/lib/`、`kit/`、`templates/`、`scripts/dev/preflight.mjs`（含 `preflight-kernel-parity.mjs`）、`AGENTS.md`。
- **故障注入预演**：独立审查阶段必须对 `preflight-kernel-parity.mjs` 三项新守卫（注入重复非导出函数、注入散落 6 扩展名大正则、注入压单行超长文档）及 `render.mjs` 截断上限执行故障注入验证，确保每项门禁被破坏时立刻报错而非静默变绿，并全量跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- （本轮无额外澄清补充；所有边界已对齐总控 PRD `docs/prd/261201-architectural-de-entropy-prd.md`）

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`；全部 4 切片交付完毕后，将本切片与总控 PRD 一并归档。

- **实际落地摘要**：待实现阶段补齐
- **与草案的差异**：待实现阶段补齐
- **关联同步文件**：待实现阶段补齐
