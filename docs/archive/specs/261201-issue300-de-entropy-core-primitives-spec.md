---
kind: spec
title: 单一真相源核心原语与生态路径内核
status: implemented
tier: L3
created: 2026-12-01
updated: 2026-12-01
issue: 300
pr: null
branch: feat/de-entropy-core-primitives
owner: planner-de-entropy-e13
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-de-entropy-r3, round=3, sha=d30501d5791d, summary=Verified single-line section-number pointer fix to heading name; zero scope regression)"
related_prd: ../../prd/261201-architectural-de-entropy-prd.md
related_todo: ../todo/261201-issue300-de-entropy-core-primitives-todo.md
high_risk_paths: [kit/, scripts/lib/]
task_id: de-entropy-core-primitives
depends_on: []
scope_files: [kit/skills/lib/ecosystem-registry.mjs, kit/skills/lib/path-intent.mjs, kit/skills/lib/tool-owned.mjs, kit/skills/lib/git-core.mjs, kit/skills/lib/cli.mjs, kit/skills/lib/markdown-scan.mjs, kit/skills/lib/doc-frontmatter.mjs, kit/skills/lib/feature-map-graph.mjs, kit/skills/lib/platform-http.mjs, kit/skills/lib/command-lex.mjs, kit/skills/lib/profile.mjs, kit/skills/lib/doc-graph.mjs, kit/skills/lib/suite-inventory.mjs, kit/skills/dev-plan/scripts/triage-rules.mjs, kit/skills/dev-plan/scripts/doc-audit.mjs, kit/skills/dev-plan/scripts/doc-audit-repo.mjs, kit/skills/dev-plan/scripts/doc-audit-helpers.mjs, kit/skills/dev-govern/scripts/govern-docs.mjs, scripts/lib/protocol.mjs, scripts/lib/survey-ecosystem.mjs, scripts/lib/merge3.mjs, scripts/lib/survey-reentry.mjs]
---

# 单一真相源核心原语与生态路径内核 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块重构、底层共享内核抽离与高风险路径改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / Issue / PR | `feat/de-entropy-core-primitives` / #300 / 未关联 |
| 负责人 / 内审状态 | planner-de-entropy-e13 / `passed` |
| 规划态 | `autonomous`（前置依赖为空，本切片为后续全部切片的唯一底座） |
| 关联 PRD / Todo | `docs/prd/261201-architectural-de-entropy-prd.md` / `docs/archive/todo/261201-issue300-de-entropy-core-primitives-todo.md` |

- **变更一句话**：建立全仓唯一的生态注册表 `kit/skills/lib/ecosystem-registry.mjs (new)` 与有界路径意图内核 `kit/skills/lib/path-intent.mjs (new)`，将标记词法与单调 `AGENTS.md` 三分分级下沉至 `kit/skills/lib/tool-owned.mjs`（保 E11 brownfield 无损契约），清净 `kit/skills/lib/doc-graph.mjs` 宿主目录名并把 15 组具名非导出重复原语并入既有底层库。

## 系统变更全景

```mermaid
flowchart LR
  Eco["生态注册表"] --> Survey["勘察与探测"]
  Eco --> Gates["门禁与测试"]
  Path["路径意图核"] --> Plan["分流与审计"]
  Lex["命令词法核"] --> Suite["测试入口识"]
  Owned["标记与三分"] --> Proto["协议与体检"]
  Owned --> Graph["文档图谱"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/ecosystem-registry.mjs (new)` | 新增 | 生态清单、扩展名正则、测试文件判定与语言能力基础表唯一声明源 |
| `kit/skills/lib/path-intent.mjs (new)` | 新增（`<= 350L`） | 中英文否定语境、RFC 3986 URI 过滤、monorepo 回退、`(new)` 父目录闭包、纯文档分类 |
| `kit/skills/lib/command-lex.mjs` & `kit/skills/lib/suite-inventory.mjs` | 改造 | 将单处消费的 `isTestCommandIntent` 归入 `command-lex.mjs`，由 `collectConfiguredTestEntries` 调用过滤打包/安装脚本 |
| `kit/skills/lib/tool-owned.mjs` | 改造 | 下沉标记解析与单调 `assessAgentsBudget`（含 `AGENTS_MANAGED_WARN_BYTES = 22 * 1024`），消灭魔数与严重度反转 |
| `kit/skills/lib/git-core.mjs`、`cli.mjs`、`markdown-scan.mjs`、`doc-frontmatter.mjs`、`feature-map-graph.mjs`、`platform-http.mjs` | 改造 | 承接 15 组具名非导出重复原语单源收口（不新建 `fs-utils.mjs`），对齐 `preflight-kernel-parity.mjs:30-69` |
| `kit/skills/lib/doc-graph.mjs` | 改造 | 清除第 29 行硬编码宿主目录正则，复用 `tool-owned.mjs:isNonRuntimeArtifactPath`，压至 `< 740L` |
| `kit/skills/dev-plan/scripts/triage-rules.mjs`、`doc-audit.mjs`、`doc-audit-repo.mjs`、`doc-audit-helpers.mjs` | 改造 | 接入 `stripNegatedClauses`（覆盖 `doc-audit.mjs:156-170`）、URI/monorepo/`(new)` 闭包；`triage-rules.mjs:47` 保留 `isPureDocPath` 重导出；`doc-audit.mjs` 压至 `< 745L` |
| `kit/skills/dev-govern/scripts/govern-docs.mjs`、`kit/skills/lib/profile.mjs`、`scripts/lib/protocol.mjs` | 改造 | 统一消费 `assessAgentsBudget` 与单源标记解析；删除 `protocol.mjs:297` 魔数 `22528`；`govern-docs.mjs` 压至 `< 730L` |
| `scripts/lib/survey-ecosystem.mjs`、`scripts/lib/merge3.mjs`、`scripts/lib/survey-reentry.mjs` 及多扩展名消费方 | 改造 | 删除本地重复多语言扩展名正则与测试文件判定，统一消费 `ecosystem-registry.mjs (new)` |

## 一、背景与边界声明

- **要改什么**：抽离唯一生态注册表与有界路径意图内核；将标记解析与单调 `AGENTS.md` 三分分级下沉至 `tool-owned.mjs`；清除 `doc-graph.mjs:29` 宿主目录名；把 15 组具名非导出重复原语收口至既有底层库，并迁净存量跨生态大正则（含 `repo-map.mjs`、`repo-map-helpers.mjs`、`govern-audit.mjs`、`govern-checks.mjs`、`govern-docs.mjs`、`govern-evergreen.mjs`、`release-prep-lib.mjs`、`triage-rules.mjs`、`review-diff.mjs`、`review-empirical.mjs`、`doc-facts.mjs`、`doc-shape.mjs`、`doc-substantive.mjs`、`git-core.mjs`、`issue-quality.mjs`、`no-changelog-voice.mjs`、`static-evidence-erd.mjs`、`static-evidence-extractors.mjs`、`static-gates-comment-hygiene.mjs`、`suite-inventory.mjs`、`suite-runner.mjs`、`tdd-facts.mjs`、`tdd-shape.mjs`、`workflow-policy.mjs`、`merge3.mjs`、`survey-ecosystem.mjs`、`survey-reentry.mjs` 中的跨生态多语言大正则）。
- **不改什么**：不改动流式 512KB 大文件扫描与语言门禁（归 Slice 2）、不改动协作拉取内核与状态机（归 Slice 3）、不改动 `scripts/lib/platform/index.mjs` 与 `visual-*`（归 Slice 4）；不修改任何公开 CLI 参数签名。
- **本期不做**：不新建 `fs-utils.mjs`；不引入外部依赖；不改变 `AGENTS.md` 30KB 截断线与 24KB 受管上限数值定义；不破坏 E11 brownfield 存量长文档无损保留契约。
- **复用既有模块**：`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/command-lex.mjs`、`kit/skills/lib/git-core.mjs`、`kit/skills/lib/cli.mjs`、`kit/skills/lib/markdown-scan.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/lib/feature-map-graph.mjs`、`kit/skills/lib/platform-http.mjs`。
- **架构基线关系**：严格遵循 `docs/TDD.md` 与 `AGENTS.md` `arch-rules`：`kit/skills/lib/` 零反向导入 `scripts/lib/` 或 `scripts/dev/`，`scripts/lib/` 单向消费 `kit/skills/lib/`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **`kit/skills/lib/ecosystem-registry.mjs (new)`**：
   - 导出 `ECOSYSTEM_DEFS`（覆盖 Node、Python、Rust、Go、Java、Ruby、PHP、.NET、C/C++、Dart、Swift、Elixir、Shell 等，声明清单文件、源码扩展名、测试路径模式、默认忽略目录、语言作用域标识与断言族元数据，供 Slice 2 直接复用）。
   - 导出 `ECO_BY_EXT`、`SOURCE_EXT_RE`、`PURE_DOC_EXT_RE`、`IMAGE_EXT_RE`、`MEDIA_ASSET_EXT_RE`、`classifyEcosystemByExt(relPath)`、`classifyEcosystemByManifest(fileName)`、`isTestFilePath(relPath, opts)`、`getLangProfile(extOrLang)`。
   - 未知生态原则：未注册扩展名/清单返回 `null`，不猜测生态，调用方自然回退 CI/Taskfile/文件系统实证。
   - 迁净上述 27 处生产文件中的跨 `>= 3` 生态且 `>= 6` 扩展名的硬编码多语言大正则与 18 处测试文件重复判定，确保 Slice 4 开闸正则守卫时零存量残留。

2. **`kit/skills/lib/path-intent.mjs (new)`（严格控制 `<= 350` 行）**：
   - `stripNegatedClauses(text)`：预处理中英文否定语境（如「不改代码」「不改外部契约」「without changing API」「no contract change」），截断至标点或转折词（「但/然而/however/but」）；同时接入 `kit/skills/dev-plan/scripts/doc-audit.mjs:156-170`（`conflictRe`/`contractRe` 匹配前）与 `kit/skills/dev-plan/scripts/triage-rules.mjs`，根治否定表述误升 Case 4。
   - `isUriWithScheme(token)`：按 RFC 3986（`/^[a-zA-Z][a-zA-Z0-9+.-]+:/`）过滤 `classpath:`、`jar:`、`urn:`、`http:`、`mailto:`、`data:`、`file:`、`vscode:` 等 URI，严格排除单字母 Windows 盘符（`^[a-zA-Z]:[\\/]`）。
   - `resolveRepoPathWithMonorepoFallback(repoRoot, rawPath, { packageRoots })`：根路径未命中时按工作区子包根列表回退解析相对路径，消除 monorepo 死路径误报。
   - `buildImplicitNewDirClosure(declaredNewPaths)`：从文档内所有 `(new)` 声明路径推导全部合法相对祖先目录集合，`doc-audit.mjs` 与 `doc-audit-repo.mjs` 检查新路径父目录时若父目录存在于磁盘或命中该闭包则放行，不再报 `NEW_PATH_MISSING_PARENT` 逼出假 `.gitkeep`。
   - `isPureDocPath(relPath)`：统一判定纯文档文件与纯文档目录（`isPureDocPath("docs/todo") === true`）；`kit/skills/dev-plan/scripts/triage-rules.mjs:47` 改为 `export { isPureDocPath } from '../../lib/path-intent.mjs'` 保持全部历史导入零破坏。
   - **内聚归位 `isTestCommandIntent`**：因仅 `suite-inventory.mjs` 单处使用，将其写入 `kit/skills/lib/command-lex.mjs`（与词法切分内聚），`kit/skills/lib/suite-inventory.mjs:collectConfiguredTestEntries` 调用 `isTestCommandIntent` 排除打包/安装/引导脚本（如 `bundle-windows.ps1`、`install.sh`、`welcome-first-contribution.py`）。

3. **标记词法与单调 `AGENTS.md` 三分分级单源下沉（`kit/skills/lib/tool-owned.mjs`）**：
   - 下沉 `parseMarkerLine`、`parseBeginMark`（兼容 `customized` 后缀）、`scanManagedMarkers`、命名常量 `AGENTS_MANAGED_WARN_BYTES = 22 * 1024`（22528B，取代 `protocol.mjs:297` 魔数）与 `assessAgentsBudget(text)`。
   - **严格单调且 100% 兼容 E11 brownfield 无损契约的分级映射表**：

     | 条件区间 | `assessAgentsBudget` 等级与代码 | `govern-docs.mjs` 严重度与 ID | `scripts/review.mjs` 输出 | `scripts/lib/protocol.mjs` 字段 |
     | --- | --- | --- | --- | --- |
     | `managedBytes > AGENTS_MANAGED_MAX_BYTES` (24576B) | `level: 'critical'`, `code: 'managed-over-24kb'` | `critical` / `docs.agents-over-30kb` | `missing`（工具受管区超标） | `managedOversize: true, oversize: true, warn: false` |
     | `managedBytes >= AGENTS_MANAGED_WARN_BYTES` (22528B) 且 `<= 24576B` | `level: 'medium'`, `code: 'managed-near-24kb'` | `medium` / `docs.agents-managed-near-24kb` | `notice`（受管区逼近 24KB） | `managedOversize: false, oversize: false, warn: true` |
     | `managedBytes < 22528B` 且 `bytes > AGENTS_MAX_BYTES` (30720B) | `level: 'info'`, `code: 'total-over-30kb-brownfield'` | `info` / `docs.agents-over-30kb`（保 E11 `fixtures-ownership-concurrency-rust.mjs:133`） | `notice` / `agents.custom-oversize`（32KB 风险提示） | `totalOversize: true, customOversize: true, oversize: false, warn: false` |
     | `managedBytes < 22528B` 且 `bytes > 24576B` 且 `<= 30720B` | `level: 'info'`, `code: 'total-near-30kb'` | `info` / `docs.agents-near-24kb`（与 `>30KB` 同为 `info`，彻底消除反转） | 无阻断，保留常规信息 | `totalOversize: false, oversize: false, warn: false` |
     | 其余（`bytes <= 24576B` 且 `managedBytes < 22528B`） | `level: 'ok'`, `code: 'ok'` | 无 finding | 通过 | 全 `false` |

   - `scripts/lib/protocol.mjs` 删除 `22528` 魔数，改由 `assessAgentsBudget` 生成 `measureAgentsBytes` 返回对象；`kit/skills/dev-govern/scripts/govern-docs.mjs`、`scripts/review.mjs`、`kit/skills/dev-edit/scripts/edit-gate.mjs`、`kit/skills/lib/profile.mjs` 全部共享同一真相源。

4. **清除宿主目录名与 15 组具名非导出重复原语收口（无 `fs-utils.mjs`）**：
   - `kit/skills/lib/doc-graph.mjs:29` 删除含具体 AI 宿主目录名的 `IGNORED_LINK_DIR_RE`，改为调用 `tool-owned.mjs:isNonRuntimeArtifactPath` 与 `git-core.mjs:COMMON_OUTPUT_DIRS`。
   - 依据全仓扫描实证与 `scripts/dev/preflight-kernel-parity.mjs:30-69` 单源表，将以下 **15 组具名非导出重复原语** 全部并入既有底层库并删除分散拷贝：
     1. `normRel` / `normRelPath` -> `kit/skills/lib/git-core.mjs`（收编 `review-locks.mjs`、`doc-graph.mjs`、`empirical-artifacts.mjs`、`entropy-signals.mjs`、`context-brief.mjs`、`verify-state.mjs`）
     2. `uniqStrings` -> `kit/skills/lib/git-core.mjs`（与 `feature-map-graph.mjs` 统一单源）
     3. `quoteCliArg` -> `kit/skills/lib/cli.mjs`（收编 `context-brief.mjs`、`doc-locator.mjs`）
     4. `parsePositiveInt` -> `kit/skills/lib/cli.mjs`（收编 `plan-index.mjs`、`proc-budget.mjs`）
     5. `splitCsv` -> `kit/skills/lib/cli.mjs`（收编 `verify-tools-render.mjs` 等多处 CSV 切分）
     6. `emitOut` -> `kit/skills/lib/cli.mjs`（收编 `verify-tools-audit.mjs`、`verify-tools.mjs`）
     7. `readUtf8FileSafe` -> 统一改调 `kit/skills/lib/git-core.mjs:readTextSafe`（删除 `suite-inventory.mjs`、`suite-runner.mjs` 拷贝）
     8. `writeAtomic` -> `kit/skills/lib/git-core.mjs`（清空非单源私有包装）
     9. `countLinesFast` -> `kit/skills/lib/static-gates.mjs`（收编 `static-analyzer.mjs`、`scripts/lib/survey-workspace.mjs`）
     10. `balanceInlineBackticks` -> `kit/skills/lib/markdown-scan.mjs`（收编 `collab-render.mjs`、`pr-selfcheck.mjs`）
     11. `blockOf` -> `kit/skills/lib/markdown-scan.mjs`（收编 `gate-truth.mjs`、`session-orient.mjs`）
     12. `normalizeStatus` -> `kit/skills/lib/doc-frontmatter.mjs`（收编 `doc-slice-graph.mjs`、`plan-exit-gate.mjs`）
     13. `collectFlowFeatureIds` -> `kit/skills/lib/feature-map-graph.mjs`（收编 `iterate-plan.mjs` 拷贝）
     14. `defaultSleep` -> `kit/skills/lib/platform-http.mjs`（收编 `github-client.mjs`、`scripts/lib/platform/index.mjs`）
     15. `isTextBuffer` -> `kit/skills/lib/git-core.mjs`（收编 `scripts/lib/equip-bootstrap.mjs`、`scripts/lib/equip-upgrade.mjs`）

### 数据与状态变更

- 不涉及持久化账本 Schema 或外部文件格式变更；`AGENTS.md` 受管标记与 `.pf-manifest.json` v3 完全兼容。

### 异常、回退与安全边界

- `isUriWithScheme` 必须严格区分单字母 Windows 盘符（`^[a-zA-Z]:[\\/]`）与 2+ 字符 RFC 3986 scheme，绝不把 Windows 绝对路径当成 URI 跳过校验。
- `buildImplicitNewDirClosure` 仅放行仓库边界内的合法相对路径，含 `..` 路径穿越或绝对路径继续硬阻断。
- `stripNegatedClauses` 遇转折词（「但/然而/however/but」）立即终止剥离，确保「不改旧接口，但新增公开契约」仍正确判 Case 4。

### 实现顺序

1. 在 `scripts/dev/fixtures.mjs` 补齐否定语境、URI/Windows 盘符、`(new)` 父目录闭包、单调 `AGENTS.md` 分级（含 E11 brownfield 兼容性验证）与 `isTestCommandIntent` Red 用例。
2. 落盘 `kit/skills/lib/ecosystem-registry.mjs (new)`、`kit/skills/lib/path-intent.mjs (new)`（`<= 350L`）与 `command-lex.mjs:isTestCommandIntent`，并收口 15 组具名非导出原语到既有底层库。
3. 下沉标记解析与 `assessAgentsBudget` 至 `kit/skills/lib/tool-owned.mjs`，改造 `protocol.mjs`、`govern-docs.mjs`、`review.mjs`、`profile.mjs` 与 `doc-graph.mjs`。
4. 迁净 27 处生产文件中的跨生态多语言大正则，接入 `triage-rules.mjs`、`doc-audit.mjs`、`doc-audit-repo.mjs`、`doc-audit-helpers.mjs`、`suite-inventory.mjs`。
5. 运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`，跑通全量门禁与故障注入。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 原语并入既有底层库 + 两个精炼新内核（已选） | 新增 `ecosystem-registry.mjs (new)` 与 `path-intent.mjs (new)`（`<= 350L`），15 组通用原语并入既有 `git-core`/`cli`/`markdown-scan` | 遵守 `preflight-kernel-parity.mjs` 单源表，避免新造碎片文件 `fs-utils.mjs` | 仅当 `git-core.mjs` 接近 750 行红线时再按 IO/路径拆出独立模块 |
| 将存量超 30KB `AGENTS.md` 升格为 `high` | 在 `govern-docs.mjs` 把超 30KB 改成 `high` | 会破坏 E11 brownfield 无损保留契约并导致 `fixtures-ownership-concurrency-rust.mjs:133` 与 `--strict` 误杀成熟仓 | 永不改回；净增防护应由 `edit-gate.mjs` 棘轮承担 |
| 把 `isTestCommandIntent` 放进 `path-intent.mjs` | 将仅 `suite-inventory` 使用的命令解析混入路径模块 | 降低模块内聚度；放入 `command-lex.mjs` 与词法切分天然同源 | 若未来有 3+ 路径消费者调用再考虑提升 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/ecosystem-registry.mjs (new)` | 新增 | 生态清单、扩展名正则、测试文件判定与语言能力基础表唯一单源 | 全部 27 处原大正则消费方与 Slice 2 门禁 |
| `kit/skills/lib/path-intent.mjs (new)` | 新增（`<= 350L`） | 否定语境、URI 过滤、monorepo 回退、`(new)` 父目录闭包、纯文档分类 | `doc-audit*`、`triage-rules`、`govern-docs`、Slice 3 |
| `kit/skills/lib/command-lex.mjs` & `kit/skills/lib/suite-inventory.mjs` | 修改 | 新增 `isTestCommandIntent` 供 `collectConfiguredTestEntries` 过滤非测试脚本 | `govern-tests`、`iterate-plan` |
| `kit/skills/lib/tool-owned.mjs` | 修改 | 下沉标记解析、`AGENTS_MANAGED_WARN_BYTES` 与单调 `assessAgentsBudget` | `protocol.mjs`、`govern-docs.mjs`、`review.mjs`、`profile.mjs` |
| `kit/skills/lib/git-core.mjs`、`cli.mjs`、`markdown-scan.mjs`、`doc-frontmatter.mjs`、`feature-map-graph.mjs`、`platform-http.mjs` | 修改 | 承接 15 组具名非导出重复原语单源收口 | 全仓脚本 |
| `kit/skills/lib/doc-graph.mjs` | 修改 | 删第 29 行宿主目录名正则，复用 `isNonRuntimeArtifactPath`，压至 `< 740L` | 文档断链与图谱校验 |
| `kit/skills/dev-plan/scripts/triage-rules.mjs`、`doc-audit.mjs`、`doc-audit-repo.mjs`、`doc-audit-helpers.mjs` | 修改 | 接入 `path-intent.mjs (new)`（含 `doc-audit.mjs:156-170`）；`triage-rules.mjs:47` 重导出 `isPureDocPath`；`doc-audit.mjs` 压至 `< 745L` | `doc-plan triage` / `audit` |
| `kit/skills/dev-govern/scripts/govern-docs.mjs`、`kit/skills/lib/profile.mjs`、`scripts/lib/protocol.mjs` | 修改 | 删魔数 `22528`，消费单源 `assessAgentsBudget`；`govern-docs.mjs` 压至 `< 730L` | `survey`、`compose-agents`、`review`、`govern-audit` |
| `scripts/lib/survey-ecosystem.mjs`、`scripts/lib/merge3.mjs`、`scripts/lib/survey-reentry.mjs` 及其余 24 处多扩展名文件 | 修改 | 删本地跨生态大正则，改消费 `ecosystem-registry.mjs (new)` | 全仓生态与文件类型分类 |

- **对外可见的变化**：无破坏性 CLI 参数变化；`govern-docs.mjs` 在 `managedBytes < 22528B` 且总字节位于 `(24KB, 30KB]` 时由 `medium` 校准为 `info`（消除严重度反转，保 E11 brownfield 兼容）。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；同步 `scripts/dev/fixtures.mjs` 正反用例。

## 五、冻结的验收标准

<!-- criteria:start -->
- [x] C1: `kit/skills/lib/ecosystem-registry.mjs (new)` 成为全仓唯一生态清单、扩展名正则与测试文件判定源；27 处生产文件中的跨 `>= 3` 生态且 `>= 6` 扩展名硬编码多语言大正则与 18 处测试文件重复判定全部迁空；未知语言返回 `null` 并回退 CI/文件系统实证，经 `node scripts/dev/fixtures.mjs` 正反用例验证通过。
- [x] C2: `kit/skills/lib/path-intent.mjs (new)`（`<= 350` 行）与 `kit/skills/lib/command-lex.mjs:isTestCommandIntent` 经正反双向 fixture 验证通过全部 5 项能力：（a）中英文否定句覆盖 `doc-audit.mjs:156-170` 与 `triage-rules.mjs`（「仅改文档，不改外部契约」不误升 Case 4，「不改旧接口，但新增公开 API」仍判 Case 4）；（b）`classpath:app.yml`、`jar:file:///a.jar!/b`、`urn:isbn:123` 不报死路径，Windows 盘符与真实坏路径仍按路径校验；（c）monorepo 子包相对路径解析成功；（d）空仓带 `(new)` 嵌套路径不再报 `NEW_PATH_MISSING_PARENT`，含 `..` 路径仍阻断；（e）`isPureDocPath("docs/todo")` 返回 `true`（`triage-rules.mjs:47` 重导出兼容），`collectConfiguredTestEntries` 排除打包/安装/引导脚本。
- [x] C3: `scripts/lib/protocol.mjs` 删除魔数 `22528`，与 `kit/skills/lib/tool-owned.mjs`、`govern-docs.mjs`、`scripts/review.mjs`、`profile.mjs` 共用标记词法与单调 `assessAgentsBudget`：`managedBytes > 24576B` 报 `critical`、`managedBytes` 处于 `[22528B, 24576B]` 报 `medium`（`docs.agents-managed-near-24kb`）、`managedBytes < 22528B` 且总字节 `> 24576B`（含 29.7KB 与 31KB）统一报 `info` 消除严重度反转且 `scripts/dev/fixtures-ownership-concurrency-rust.mjs:133` 原样通过，正确兼容 `customized` 标记。
- [x] C4: `kit/skills/lib/doc-graph.mjs` 零宿主目录名硬编码且压至 `< 740L`；`govern-docs.mjs` 压至 `< 730L`、`doc-audit.mjs` 压至 `< 745L`；「接口 / 数据结构变更」节列出的全部 15 组具名非导出重复原语（`normRel`/`normRelPath`、`uniqStrings`、`quoteCliArg`、`parsePositiveInt`、`splitCsv`、`emitOut`、`readUtf8FileSafe`、`writeAtomic`、`countLinesFast`、`balanceInlineBackticks`、`blockOf`、`normalizeStatus`、`collectFlowFeatureIds`、`defaultSleep`、`isTextBuffer`）均并入既有底层库且不新建 `fs-utils.mjs`，净删重复代码 `>= 250` 行。
- [x] C5: 执行 `node scripts/equip.mjs .` 后，`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/equip.mjs . --check`、`node scripts/compose-agents.mjs . --check`、`node scripts/review.mjs .` 与 `node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 全部绿灯通过。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/equip.mjs .`。
- **高风险路径**：`kit/`、`scripts/lib/`。
- **故障注入预演**：独立审查阶段对 `path-intent.mjs (new)`（注入否定转折误吞与 Windows 盘符误跳）、`ecosystem-registry.mjs (new)`（注入缺失扩展名回退）与 `tool-owned.mjs`（注入 24KB/30KB 非单调反转）执行故障注入，并跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- 已确认（Critic R1 闭环）：`assessAgentsBudget` 严格对齐 `govern-docs.mjs` 严重度枚举并保 E11 brownfield 无损契约；砍掉 `fs-utils.mjs (new)` 并具名列出 15 组收口原语；`isTestCommandIntent` 归回 `command-lex.mjs`；补全 `doc-audit-helpers.mjs`、`profile.mjs`、`git-core.mjs` 与 27 处跨生态大正则迁移范围。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：
  - 新增 `kit/skills/lib/ecosystem-registry.mjs`（396L，零上游依赖），迁空全仓生产代码中全部跨 `>= 3` 生态且 `>= 6` 扩展名的硬编码多语言大正则（残留 0 处）与 18 处测试文件重复判定，未知生态返回 `null`；
  - 新增 `kit/skills/lib/path-intent.mjs`（156L `<= 350L`）并在 `kit/skills/lib/command-lex.mjs` 归位 `isTestCommandIntent`，接入 `triage-rules.mjs`、`doc-audit.mjs`（703L `< 745L`）、`doc-audit-helpers.mjs` 与 `suite-inventory.mjs`；
  - 下沉标记解析与单调 `assessAgentsBudget`（命名常量 `AGENTS_MANAGED_WARN_BYTES = 22 * 1024`，清除 `scripts/lib/protocol.mjs` 魔数 `22528`）至 `kit/skills/lib/tool-owned.mjs`，接入 `protocol.mjs`、`govern-docs.mjs`（721L `< 730L`）、`scripts/review.mjs`（780L `< 795L`）与 `profile.mjs`（兼容 `customized`）；
  - 清除 `kit/skills/lib/doc-graph.mjs`（724L `< 740L`）宿主目录名硬编码，收口全部 15 组具名非导出重复原语及 `scripts/lib/text.mjs:quoteCliArg` 至既有底层库（不新建 `fs-utils.mjs`），71 份既有生产文件合计删除 1,127 行、净删 262 行。
- **与草案的差异**：
  - `feature-map-graph.mjs` 为严格遵守 `FMv2 C1` 叶子导入边界（仅允许 `node:*` 与 `./git-core.mjs`），经 `git-core.mjs` 薄重导出 `ECO_BY_EXT` 消费唯一生态注册表；
  - `gate-truth.mjs` 与 `session-orient.mjs` 中同名的 `blockOf` 语义完全不同（执行块构造 vs 文档阻断摘要），采用语义重命名（`makeExecBlock` / `docBlockersOf`）替代强行合并；
  - 响应 Critic R2 建议，同步将 `scripts/lib/text.mjs:quoteCliArg` 委托至 `kit/skills/lib/cli.mjs` 单源。
- **关联同步文件**：
  - `node scripts/equip.mjs .` 已同步 `.agents/skills/`（198 个脚本与 `.pf-manifest.json`）；
  - 新增 `scripts/dev/fixtures-core-primitives.mjs` 并在 `scripts/dev/fixtures.mjs` 注册 `core-primitives` 测试域。
