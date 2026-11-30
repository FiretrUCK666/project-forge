---
kind: spec
title: 单一真相源核心原语与生态路径内核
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
related_todo: ../todo/261201-de-entropy-core-primitives-todo.md
task_id: de-entropy-core-primitives
depends_on: []
high_risk_paths: [kit/, scripts/lib/]
scope_files: [kit/skills/lib/ecosystem-registry.mjs, kit/skills/lib/path-intent.mjs, kit/skills/lib/tool-owned.mjs, kit/skills/lib/doc-graph.mjs, kit/skills/lib/suite-inventory.mjs, kit/skills/dev-plan/scripts/triage-rules.mjs, kit/skills/dev-plan/scripts/doc-audit.mjs, kit/skills/dev-plan/scripts/doc-audit-repo.mjs, kit/skills/dev-govern/scripts/govern-docs.mjs, scripts/lib/protocol.mjs, scripts/lib/survey-ecosystem.mjs]
---

# 单一真相源核心原语与生态路径内核 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块重构、底层共享内核抽离与高风险路径改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / Issue / PR | `feat/architectural-de-entropy` / 未关联 / 未关联 |
| 负责人 / 内审状态 | planner-de-entropy-e13 / `pending` |
| 规划态 | `autonomous`（基于总控 PRD 拍板基线拆解） |
| 关联 PRD / Todo | `docs/prd/261201-architectural-de-entropy-prd.md` / `docs/todo/261201-de-entropy-core-primitives-todo.md` |

- **变更一句话**：建立全仓唯一的生态注册表 `ecosystem-registry.mjs` 与路径意图解析内核 `path-intent.mjs`，下沉标记解析与 `AGENTS.md` 三分度量单源，清除宿主名硬编码并收口 15 组高频非导出重复原语。

## 系统变更全景

```mermaid
flowchart LR
  Eco["生态注册表"] --> Survey["勘察与探测"]
  Eco --> Gates["门禁与测试"]
  Path["路径意图核"] --> Plan["分流与审计"]
  Path --> Suite["套件与文档"]
  Owned["标记与度量"] --> Proto["协议与契约"]
  Owned --> Graph["文档图谱"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/ecosystem-registry.mjs (new)` | 新增 | 生态清单、扩展名正则、测试文件判定、语言作用域基础元数据唯一声明表 |
| `kit/skills/lib/path-intent.mjs (new)` | 新增 | 中英文否定语境、RFC 3986 URI 过滤、monorepo 路径解析、`(new)` 父目录闭包、纯文档分类与 CI 测试步骤意图识别 |
| `kit/skills/lib/tool-owned.mjs` | 改造 | 下沉标记词法解析与统一 `AGENTS.md` 三分字节严重度分级，消除魔数与反转 |
| `kit/skills/lib/doc-graph.mjs` | 改造 | 清除硬编码宿主目录名正则，改复用 `tool-owned.mjs:isNonRuntimeArtifactPath` |
| `kit/skills/lib/suite-inventory.mjs` | 改造 | `collectConfiguredTestEntries` 改用 `path-intent.mjs` + `command-lex.mjs` 过滤打包/安装脚本 |
| `kit/skills/dev-plan/scripts/triage-rules.mjs` | 改造 | 接入否定语境预处理，消除否定声明误升 Case 4 |
| `kit/skills/dev-plan/scripts/doc-audit.mjs` & `doc-audit-repo.mjs` | 改造 | 接入 URI 过滤、monorepo 回退解析与 `(new)` 隐式父目录闭包 |
| `kit/skills/dev-govern/scripts/govern-docs.mjs` | 改造 | 改用统一 `AGENTS.md` 三分分级，消除 29.7KB 报 `medium` / `> 30KB` 反降 `info` 反转 |
| `scripts/lib/protocol.mjs` | 改造 | 复用 `tool-owned.mjs` 标记解析与 `measureAgentsBytes`，删除魔数 `22528` |
| `scripts/lib/survey-ecosystem.mjs` | 改造 | 删除本地重复生态扩展名表，转消费 `ecosystem-registry.mjs` |

## 一、背景与边界声明

- **要改什么**：抽离并统一 `kit/skills/lib/` 底层原语（生态注册表、路径意图内核、`AGENTS.md` 标记与体积评估、非导出通用辅助函数），并迁移 `scripts/lib/`、`dev-plan`、`dev-govern`、`dev-edit`、`suite-inventory` 的重复实现。
- **不改什么**：不改动本切片之外的流式扫描（归 Slice 2）、协作拉取状态机（归 Slice 3）、`scripts/lib/platform/index.mjs` 与 `visual-*` 重构（归 Slice 4）；不修改任何公开 CLI 参数签名。
- **本期不做**：不引入外部依赖；不修改 `docs/archive/` 与 `docs/release-notes/`；不改变 `AGENTS.md` 硬上限（30KB）与软提醒线（24KB）的产品数值定义。
- **复用既有模块**：`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/command-lex.mjs`、`kit/skills/lib/git-core.mjs`、`kit/skills/lib/cli.mjs`、`kit/skills/lib/markdown-scan.mjs`。
- **架构基线关系**：严格遵循 `docs/TDD.md` 单向分层与 `AGENTS.md` `arch-rules`：`kit/skills/lib/` 严禁反向导入 `scripts/lib/` 或 `scripts/dev/`，`scripts/lib/` 单向消费 `kit/skills/lib/` 权威原语。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **`kit/skills/lib/ecosystem-registry.mjs (new)`**：
   - 导出 `ECOSYSTEM_DEFS`（声明式生态注册表，覆盖 Node、Python、Rust、Go、Java、Ruby、PHP、.NET、C/C++、Dart、Swift、Elixir、Shell 等，含清单文件名、源码扩展名、测试路径模式、默认忽略目录、语言作用域标识与断言族元数据，供 Slice 2 直接消费）。
   - 导出单一派生常量与判定函数：`ECO_BY_EXT`、`SOURCE_EXT_RE`、`PURE_DOC_EXT_RE`、`IMAGE_EXT_RE`、`MEDIA_ASSET_EXT_RE`、`classifyEcosystemByExt(relPath)`、`classifyEcosystemByManifest(fileName)`、`isTestFilePath(relPath, opts)`、`getLangProfile(extOrLang)`。
   - 未知生态原则：对未注册扩展名或清单文件返回 `null`（不猜测生态），由调用方自然回退到 CI 步骤、Makefile/justfile/Taskfile 与文件系统实证。
   - 全仓收编 16 个文件的分散生态清单、12 套以上源码扩展名正则与 18 处测试文件判定，零漂移。

2. **`kit/skills/lib/path-intent.mjs (new)`**：
   - `stripNegatedClauses(text)`：预处理中英文否定语境（如「不改代码」「不涉及外部契约」「without changing API」「no contract change」「仅改文档不改接口」），在 `triage-rules.mjs` 命中高风险/契约关键词前剥离否定子句，防止否定表述误触发 Case 4。
   - `isUriWithScheme(token)`：按 RFC 3986（`/^[a-zA-Z][a-zA-Z0-9+.-]*:/`）过滤 `classpath:`、`jar:`、`urn:`、`http:`、`mailto:`、`data:`、`file:`、`vscode:` 等 URI（同时精准排除 Windows 盘符 `C:\` / `C:/`），杜绝文档审计将其判为死路径。
   - `resolveRepoPathWithMonorepoFallback(repoRoot, rawPath, { packageRoots })`：在根路径未命中时，按仓库真实工作区子包根列表回退解析相对路径，消除 monorepo 内部引用误报。
   - `buildImplicitNewDirClosure(declaredNewPaths)`：收集同一文档中所有带 `(new)` 标记的声明路径，自动派生全部祖先目录集合；`doc-audit.mjs` 检查新路径父目录时，若父目录在磁盘已存在或落入该隐式闭包（或属于已有仓根下合法新建目录层级）则放行，不再报 `NEW_PATH_MISSING_PARENT` 逼出假 `.gitkeep`。
   - `isPureDocPath(relPath)`：统一判定纯文档文件与纯文档目录（如 `docs/todo`、`docs/prd`、`docs/specs`、`README.md`、`CHANGELOG.md` 均返回 `true`），取代分散正则。
   - `isTestCommandIntent(cmdStr, { fileRef })`：基于 `kit/skills/lib/command-lex.mjs` 对 CI 命令进行词法切分，区分真实测试执行器（`test`/`pytest`/`cargo test`/`go test`/`vitest`/`jest`/`fixtures.mjs` 等）与打包/安装/引导脚本（如 `bundle-windows.ps1`、`install.sh`、`welcome-first-contribution.py`），供 `kit/skills/lib/suite-inventory.mjs:collectConfiguredTestEntries` 消费。

3. **标记词法与 `AGENTS.md` 三分体积评估单源下沉（`kit/skills/lib/tool-owned.mjs`）**：
   - 将受管标记语法解析（`parseMarkerLine`、`parseBeginMark` 兼容 `customized` 后缀、`scanManagedMarkers`）与统一三分体积评估函数 `evaluateAgentsSizeStatus(text)` 下沉至 `kit/skills/lib/tool-owned.mjs`。
   - 统一分级语义（严禁严重度反转）：
     - `managedBytes > AGENTS_MANAGED_MAX_BYTES`（24KB）：`level: 'error'`（受管区本身超标，属工具侧缺陷）。
     - `bytes > AGENTS_MAX_BYTES`（30KB）且 `managedBytes <= 24KB`：`level: 'high'`（总字节超 30KB 截断风险线，严禁低于 warn 级的严重度）。
     - `bytes > AGENTS_WARN_BYTES`（24KB）且 `bytes <= AGENTS_MAX_BYTES`（30KB）：`level: 'warn'`（接近上限提醒）。
     - `bytes <= AGENTS_WARN_BYTES`：`level: 'ok'`。
   - `scripts/lib/protocol.mjs` 删除硬编码 `22528`（原第 297 行），复用 `tool-owned.mjs` 的 `AGENTS_WARN_BYTES`、`parseBeginMark` 与 `evaluateAgentsSizeStatus`；`govern-docs.mjs`、`review.mjs`、`edit-gate.mjs`、`profile.mjs` 全部改调同一函数。

4. **宿主名清除与 15+ 组非导出高频原语收口**：
   - `kit/skills/lib/doc-graph.mjs:29` 删除含具体 AI 宿主目录名的 `IGNORED_LINK_DIR_RE`，改为调用 `tool-owned.mjs:isNonRuntimeArtifactPath` 与公共构建产物目录集合（`COMMON_OUTPUT_DIRS`）。
   - 在既有基础模块（`kit/skills/lib/git-core.mjs`、`kit/skills/lib/cli.mjs`、`kit/skills/lib/markdown-scan.mjs`、`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/fs-utils.mjs (new)` 或合并入既有底层模块，保持模块精简）中收口 15 组高频非导出重复原语：`normRelPath`、`uniqStrings`、`quoteCliArg`、`writeAtomic`、`walkDirSafe`、`readTextSafe`、`readJsonSafe`、`splitCsv`、`clampText` 等，逐一替换各脚本中的私有拷贝。

### 数据与状态变更

- 本次不涉及持久化账本 Schema 或外部文件格式变更；`AGENTS.md` 标记格式与 `.pf-manifest.json` v3 结构完全保持向后兼容。

### 异常、回退与安全边界

- `isUriWithScheme` 必须严格区分单字母 Windows 盘符（`^[a-zA-Z]:[\\/]`）与 RFC 3986 scheme（至少 2 字符或 `://`），避免把 Windows 本地路径误判为 URI。
- `buildImplicitNewDirClosure` 仅放行仓库边界内的合法相对路径，对含 `..` 路径穿越或绝对路径继续硬阻断。
- `stripNegatedClauses` 仅剥离受限否定子句（到标点/转折词「但/然而/however/but」为止），避免否定句后的真实正向契约变更被误吞。

### 实现顺序

1. 先落盘 `kit/skills/lib/ecosystem-registry.mjs (new)` 与 `kit/skills/lib/path-intent.mjs (new)`，并同步收口 15 组非导出公共原语到既有 `kit/skills/lib/` 基础模块。
2. 将标记词法解析与 `evaluateAgentsSizeStatus` 下沉至 `kit/skills/lib/tool-owned.mjs`，改造 `scripts/lib/protocol.mjs`、`kit/skills/dev-govern/scripts/govern-docs.mjs`、`scripts/review.mjs`、`kit/skills/dev-edit/scripts/edit-gate.mjs`、`kit/skills/lib/profile.mjs`。
3. 迁移 `doc-graph.mjs`、`triage-rules.mjs`、`doc-audit.mjs`、`doc-audit-repo.mjs`、`suite-inventory.mjs`、`scripts/lib/survey-ecosystem.mjs` 与各重复正则消费方。
4. 运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`，在 `scripts/dev/fixtures.mjs` 补全正反双向断言并跑通全套门禁。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 唯一声明式内核（已选） | 在 `kit/skills/lib/` 建 `ecosystem-registry.mjs` 与 `path-intent.mjs`，上层 `scripts/lib/` 单向消费 | 符合 `arch-rules` 依赖方向，零拷贝即可覆盖工具包分发与仓内引擎两层 | 仅当未来拆分独立 npm 包导致目录隔离时才需重新打包导出 |
| 放在 `scripts/lib/` 再复制到 `kit/` | 在 `scripts/lib/` 维护原语并通过脚本同步进 `kit/skills/lib/` | 违反单一真相源，会产生双份源码漂移与额外构建同步负担 | 不会改回，双向镜像已被历史实践证伪 |
| 保留各文件本地正则仅修单点 bug | 分别给 `doc-audit`、`triage-rules`、`govern-docs` 打补丁 | 16 处生态表与 18 处测试判定继续漂移，下次新增语言仍需改十几处 | 永不改回 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/ecosystem-registry.mjs (new)` | 新增 | 建立唯一声明式生态、扩展名、测试判定与语言能力注册表 | `survey-ecosystem`、`profile-sniffer*`、`govern-*`、`suite-inventory`、`edit-gate` |
| `kit/skills/lib/path-intent.mjs (new)` | 新增 | 否定语境、URI 过滤、monorepo 回退、`(new)` 父目录闭包、纯文档判定、CI 测试命令意图 | `triage-rules`、`doc-audit*`、`govern-docs`、`suite-inventory`、`flow-verify-fastpath` |
| `kit/skills/lib/tool-owned.mjs` | 修改 | 下沉标记解析与 `evaluateAgentsSizeStatus` 统一三分分级 | `protocol.mjs`、`govern-docs.mjs`、`review.mjs`、`edit-gate.mjs`、`profile.mjs` |
| `kit/skills/lib/doc-graph.mjs` | 修改 | 删除第 29 行硬编码宿主目录正则，复用 `isNonRuntimeArtifactPath` | 文档断链与图谱检查 |
| `kit/skills/lib/suite-inventory.mjs` | 修改 | `collectConfiguredTestEntries` 改用 `isTestCommandIntent` 过滤非测试脚本 | `govern-tests`、`iterate-plan` |
| `kit/skills/dev-plan/scripts/triage-rules.mjs` | 修改 | 接入 `stripNegatedClauses` 消除否定语境误升 Case 4 | `doc-plan triage` |
| `kit/skills/dev-plan/scripts/doc-audit.mjs` & `doc-audit-repo.mjs` | 修改 | 接入 `isUriWithScheme`、monorepo 回退与 `buildImplicitNewDirClosure` | `doc-plan audit` |
| `kit/skills/dev-govern/scripts/govern-docs.mjs` | 修改 | 消费 `evaluateAgentsSizeStatus` 消除 24KB/30KB 严重度反转 | `govern-audit` |
| `scripts/lib/protocol.mjs` | 修改 | 删除魔数 `22528`，复用 `tool-owned.mjs` 标记与三分评估 | `survey`、`compose-agents`、`review`、`handoff` |
| `scripts/lib/survey-ecosystem.mjs` 及 `kit/skills/lib/profile-sniffer*.mjs` | 修改 | 删本地生态扩展名表与重复非导出工具函数，改调单源原语 | 全部生态探测与资产扫描链路 |
| `scripts/dev/fixtures.mjs`（及对应子 fixture） | 修改 | 新增本切片正反双向用例 | CI 与本地回归门禁 |

- **对外可见的变化**：无破坏性 CLI 变化；`doc-plan triage`、`doc-plan audit`、`govern-audit`、`suite-inventory` 误报率下降，`govern-docs` 超 30KB 严重度由 `info` 修正为 `high`。
- **需要同步改的地方**：执行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；如 `preflight` 契约清单涉及新增核心模块，同步登记进 `scripts/dev/preflight-kernel-parity.mjs`。

## 五、冻结的验收标准

<!-- criteria:start -->
- [ ] C1: `kit/skills/lib/ecosystem-registry.mjs (new)` 成为全仓唯一生态清单、扩展名正则与测试文件判定源；至少 12 处分散的多语言扩展名正则与 15 处以上重复测试文件判定被删除并迁移至单源调用；未知语言不猜测生态并回退 CI/文件系统实证，由 `node scripts/dev/fixtures.mjs` 正反用例验证通过。
- [ ] C2: `kit/skills/lib/path-intent.mjs (new)` 经正反双向 fixture 验证通过全部 5 项能力：（a）中英文否定句（如「仅改文档，不改外部契约」）不误判 Case 4，而转折后正向改契约（「不改旧接口，但新增公开 API」）仍判 Case 4；（b）`classpath:app.yml`、`jar:file:///a.jar!/b`、`urn:isbn:123` 不报死路径，真实坏路径仍报错；（c）monorepo 子包相对路径解析成功；（d）空仓中带 `(new)` 的嵌套新路径（如新建子目录源码）不再触发 `NEW_PATH_MISSING_PARENT`，而含 `..` 越界路径仍阻断；（e）`isPureDocPath("docs/todo")` 返回 `true`，`collectConfiguredTestEntries` 不把打包/安装/引导脚本误算为测试入口。
- [ ] C3: `scripts/lib/protocol.mjs` 彻底移除硬编码魔数 `22528`，与 `kit/skills/lib/tool-owned.mjs`、`govern-docs.mjs`、`review.mjs`、`edit-gate.mjs`、`profile.mjs` 共享同一标记词法与 `AGENTS.md` 三分度量；实测 23KB 为 `ok`、29.7KB 为 `warn`/`medium`、31KB 为 `high`（严禁低于 `warn` 的严重度反转），且正确兼容 `customized` 标记。
- [ ] C4: `kit/skills/lib/doc-graph.mjs` 零宿主名称硬编码（复用 `isNonRuntimeArtifactPath`）；`kit/skills/lib/` 中至少 15 组高频非导出重复原语完成 Deletion Test 收口，净删重复实现代码 `>= 250` 行。
- [ ] C5: 执行 `node scripts/equip.mjs .` 后，`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/equip.mjs . --check`、`node scripts/compose-agents.mjs . --check`、`node scripts/review.mjs .` 与 `node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 全部绿灯通过。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：反向提交（`git revert`）并重跑 `node scripts/equip.mjs .` 恢复 `.agents/skills/`。
- **高风险路径**：`kit/`、`scripts/lib/`。
- **故障注入预演**：独立审查阶段必须对 `path-intent.mjs`（注入否定句反转与 URI 泄露）、`ecosystem-registry.mjs`（注入缺失扩展名回退）与 `tool-owned.mjs`（注入 24KB/30KB 边界反转）执行故障注入验证，并跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- （本轮无额外澄清补充；所有边界已对齐总控 PRD `docs/prd/261201-architectural-de-entropy-prd.md`）

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：待实现阶段补齐
- **与草案的差异**：待实现阶段补齐
- **关联同步文件**：待实现阶段补齐
