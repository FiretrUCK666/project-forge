---
kind: spec
title: 流式文件扫描解耦、语言作用域静态门禁与edit-gate契约对齐
status: implemented
tier: L3
created: 2026-12-01
updated: 2026-12-01
issue: 302
pr: null
branch: feat/streaming-scan-and-gate-truth
owner: planner-de-entropy-e13
plan_mode: autonomous
approved: true
implemented: true
plan_critique: "passed (reviewer=critic-de-entropy-r2, round=2, sha=0705f429a4ed, summary=R2 核验通过：static-gates-lexer.mjs:321-361、doc-audit-helpers.mjs:86-95、edit-gate.mjs:410,481,504与entropy-signals.mjs:56源码定位与4处512KB流式分层快路径全部闭环；edit-gate-scope.mjs(new)拆瘦与oversized-allow棘轮封堵+fixHint+fixtures-ownership-concurrency-rust.mjs:172-182同步完整；govern-tests无CI orphan-suite与edit-gate/doc-audit报错自解释干净归口S2；无残余 blocker/major。)"
related_prd: ../../prd/261201-architectural-de-entropy-prd.md
related_todo: ../todo/261201-issue302-streaming-scan-and-gate-truth-todo.md
high_risk_paths: [kit/]
task_id: streaming-scan-and-gate-truth
depends_on: [de-entropy-core-primitives]
scope_files: [kit/skills/lib/static-analyzer.mjs, kit/skills/lib/entropy-signals.mjs, kit/skills/lib/static-gates.mjs, kit/skills/lib/static-gates-lexer.mjs, kit/skills/dev-govern/scripts/govern-checks.mjs, kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs, kit/skills/dev-govern/scripts/govern-tests.mjs, kit/skills/dev-edit/scripts/edit-gate.mjs, kit/skills/dev-edit/scripts/edit-gate-scope.mjs, kit/skills/dev-plan/scripts/doc-audit.mjs, kit/skills/dev-plan/scripts/doc-audit-helpers.mjs, scripts/dev/fixtures-ownership-concurrency-rust.mjs]
---

# 流式文件扫描解耦、语言作用域静态门禁与edit-gate契约对齐 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `implemented`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块门禁语义重塑、四处 512KB 盲区补洞与高风险质量守卫改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / Issue / PR | `feat/streaming-scan-and-gate-truth` / #302 / 未关联 |
| 负责人 / 内审状态 | planner-de-entropy-e13 / `passed` |
| 规划态 | `autonomous`（前置依赖 Slice 1 `de-entropy-core-primitives`，与 Slice 3 零文件交集） |
| 关联 PRD / Todo | `docs/prd/261201-architectural-de-entropy-prd.md` / `docs/archive/todo/261201-issue302-streaming-scan-and-gate-truth-todo.md` |

- **变更一句话**：对 4 处 512KB 硬截断入口实施分层流式计行（`<= 512KB` 单次读取零性能回退、`> 512KB` 流式计行 + 受控词法分析），落地 `LANG_STATIC_RULES` 与 `static-gates-lexer.mjs` 注释卫生，抽出 `edit-gate-scope.mjs (new)` 压降 `edit-gate.mjs` 至 `< 650L` 并封堵 `AGENTS.md` 净增绕过，同时统一吸收 `govern-tests.mjs` 无 CI `orphan-suite` 与 `edit-gate`/`doc-audit` 报错自解释。

## 系统变更全景

```mermaid
flowchart LR
  File["源码与测试"] --> Fast["<=512KB直读"]
  File --> Stream[">512KB流式计行"]
  Stream --> Oversize["超大文件告警"]
  Eco["生态能力表"] --> Rules["语言作用域门禁"]
  Fast --> Rules
  Rules --> Gates["四端自解释门禁"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/static-analyzer.mjs` | 改造 | 导出 `measureFileMetricsStreaming` 分层计量，超 512KB 必报行数/体积并标 `truncatedAnalysis: true` |
| `kit/skills/lib/entropy-signals.mjs` | 改造 | 修复第 56 行 512KB 静默跳过，改为接入流式计量并保留大文件体量信号 |
| `kit/skills/dev-govern/scripts/govern-checks.mjs` & `govern-checks-hygiene.mjs` | 改造 | 永不跳过超 512KB 源码告警（`govern-checks.mjs` 压至 `< 740L`）；`hygiene.large-file` 区分媒体资产与 `ignore-tracked-legacy` |
| `kit/skills/dev-govern/scripts/govern-tests.mjs` | 改造 | 超大测试文件零漏报；Rust `testDeclCount > 0` 与 Rust/Shell 断言族；无 CI 仓不把 `package.json test` 误标 `orphan-suite` |
| `kit/skills/lib/static-gates.mjs` & `kit/skills/lib/static-gates-lexer.mjs` | 改造 | `LANG_STATIC_RULES` 限定 `DISABLED_*` 仅 C/C++ GoogleTest；修复 `static-gates-lexer.mjs:321-361` `looksLikeCommentedCode`/`detectCommentedDeadCodeBlocks` 跳过 `// SAFETY:`/`Example:`/`Note:` 与注释围栏代码块 |
| `kit/skills/dev-edit/scripts/edit-gate.mjs` & `kit/skills/dev-edit/scripts/edit-gate-scope.mjs (new)` | 改造 / 新增 | 抽出 `edit-gate-scope.mjs (new)` 承载基线、manifest 跳过与大文件计量（`edit-gate.mjs` 压至 `< 650L`）；修复 `410/481/504` 行 512KB 跳过、封堵 `oversized-allow: AGENTS.md` 净增绕过并改 `496` 行 `fixHint`、补 `(24KB, 30KB]` 提醒与自解释报错 |
| `kit/skills/dev-plan/scripts/doc-audit.mjs` & `kit/skills/dev-plan/scripts/doc-audit-helpers.mjs` | 改造 | 修复 `doc-audit-helpers.mjs:86-95` `UNRESOLVED_PLACEHOLDER` 排除计数/统计语境；补齐 `doc-audit` 高频阻断最小可执行修复命令 |
| `scripts/dev/fixtures-ownership-concurrency-rust.mjs` | 改造 | 同步第 172–182 行断言以匹配收紧后的 `oversized-allow: AGENTS.md` 棘轮契约（仅豁免净增 `<= 0`） |

## 一、背景与边界声明

- **要改什么**：统一修补 4 处 512KB 整文件静默跳过盲区（`static-analyzer.mjs`、`govern-checks.mjs`、`edit-gate.mjs:410,481,504`、`entropy-signals.mjs:56`）；落地语言作用域静态规则、注释卫生与 Rust/Shell 断言族；归口修复 `govern-tests.mjs` 无 CI `orphan-suite` 与 `doc-audit-helpers.mjs:86-95` 占位统计语境；抽出 `edit-gate-scope.mjs (new)` 压降 `edit-gate.mjs` 并封堵 `AGENTS.md` 净增绕过；为 `edit-gate` 与 `doc-audit` 阻断报错补充最小可执行修复命令（彻底清零与 Slice 3 的文件交集）。
- **不改什么**：不修改 `ecosystem-registry.mjs (new)`、`path-intent.mjs (new)` 顶层契约（归 Slice 1）；不改动 `flow.mjs` 拉取协作内核与状态机（归 Slice 3）；不改动 `scripts/lib/platform/index.mjs` 或 `render.mjs`（归 Slice 4）。
- **本期不做**：不放宽 800 行代码红线与 30KB `AGENTS.md` 截断上限；不引入外部 AST 解析器依赖。
- **复用既有模块**：Slice 1 的 `kit/skills/lib/ecosystem-registry.mjs (new)`（`getLangProfile`、`MEDIA_ASSET_EXT_RE`、`isTestFilePath`）与 `kit/skills/lib/tool-owned.mjs`（`assessAgentsBudget`、`evaluateAgentsOversizedGrowth`）；`kit/skills/lib/static-gates-lexer.mjs`。
- **架构基线关系**：仅使用 `node:fs` 同步分块读（64KB 固定缓冲），常规 `<= 512KB` 文件维持单次读取快路径，保证 `bench.mjs` 零劣化。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **分层流式计行与受控词法解耦（4 处 512KB 盲区全覆盖）**：
   - 在 `kit/skills/lib/static-analyzer.mjs` 导出 `measureFileMetricsStreaming(absPath, { maxLexBytes = MAX_ANALYZE_FILE_BYTES })`：
     - **分层快路径**：`st.size <= maxLexBytes`（512KB）时直接单次 `readFileSync` 读取并返回 `{ text, bytes, lineCount, isBinary, truncatedAnalysis: false }`，零额外 syscall 与性能回退；
     - **流式大文件路径**：`st.size > maxLexBytes` 时以 64KB 固定 Buffer 循环 `openSync`/`readSync` 精确统计全文件 `lineCount` 与 `bytes`（首 8KB 检出 `\0` 立即标 `isBinary: true` 中止），同时保留前 512KB 受控切片用于词法分析并显式标 `truncatedAnalysis: true` 与 `analyzedBytes`。
   - 四处消费入口全部接入，彻底清零静默跳过：
     - `kit/skills/lib/static-analyzer.mjs`：超大源码/测试文件保留完整 `lineCount`、`bytes`、`truncatedAnalysis: true`；
     - `kit/skills/dev-govern/scripts/govern-checks.mjs` 与 `govern-tests.mjs`：超大源码与超大测试文件必报行数/体量告警并带 `truncatedAnalysis: true`；
     - `kit/skills/dev-edit/scripts/edit-gate.mjs`（原 410、481、504 行）：变更文件超 512KB 时不再 `continue` 静默跳过，照常执行 800 行红线/棘轮阻断与前 512KB 静态词法检查并输出 `edit.truncated-analysis` 提示；
     - `kit/skills/lib/entropy-signals.mjs`（原 56 行）：超 512KB 文件计入流式行数与大文件熵增信号，不再返回 `null` 静默丢失。

2. **语言作用域静态规则（`LANG_STATIC_RULES`）、注释卫生与精准断言族**：
   - `kit/skills/lib/static-gates.mjs`：消费 `ecosystem-registry.mjs (new):getLangProfile(ext)` 建立 `LANG_STATIC_RULES`，将 `DISABLED_*` 跳过测试规则严格限定于 `lang in ['c', 'cpp']` 的 GoogleTest 宏/函数声明上下文，绝不误伤 Rust `const DISABLED_*` 或枚举变体。
   - `kit/skills/lib/static-gates-lexer.mjs:321-361`：升级 `looksLikeCommentedCode` 与 `detectCommentedDeadCodeBlocks`，显式跳过文档安全/示例注释头（`// SAFETY:`、`/// # Examples`、`Example:`、`// Note:`、`// Invariant:`）以及注释块内的 Markdown 围栏代码块（`/// \`\`\`` ... `/// \`\`\`` 或多行块注释内围栏），保留对真实注释掉业务代码的硬拦截。
   - `kit/skills/dev-govern/scripts/govern-tests.mjs`：
     - Rust `.rs` 触发 `tests.zero-assertion` 强制要求 `testDeclCount > 0`（匹配 `#[test]`、`#[tokio::test]`、`#[gpui::test]`、`#[rstest]`、`proptest!`），自动排除纯 `mod` 聚合、`proptest` 策略模块与 `xtask` 生成器；
     - 断言族补齐 Rust `prop_assert!` / `prop_assert_eq!` / `prop_assert_ne!`、`trybuild::TestCases`、`#[should_panic]` 及 Shell `set -e` / `set -euo pipefail` / `exit 1` / `|| exit`；
     - 无 CI 仓（不存在 `.github/workflows/` 及其他 CI 配置文件）将 `package.json` `scripts.test`（及生态默认清单测试入口）视为已声明测试入口，不再误标 `tests.orphan-suite`。
   - `kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs`：`hygiene.large-file` 消费 `MEDIA_ASSET_EXT_RE` 区分媒体/示例静态资产与源码，并尊重 `AGENTS.md` `## 取舍` 的 `ignore-tracked-legacy` 降级放行历史大资产。
   - `kit/skills/dev-plan/scripts/doc-audit-helpers.mjs:86-95`：`UNRESOLVED_PLACEHOLDER` 排除前置零计数/统计语境（如「0 处」「零处」「0 个」「no remaining」「zero 」紧跟占位词或反引号规则名引用），对真实未决待办占位符仍硬阻断。

3. **`edit-gate.mjs` 拆分与四项契约校准 + `edit-gate`/`doc-audit` 报错自解释**：
   - 新建 `kit/skills/dev-edit/scripts/edit-gate-scope.mjs (new)` 承接 `resolveCompareBaseSha`、`.pf-manifest.json` 托管文件哈希比对与流式文件读取辅助，将 `kit/skills/dev-edit/scripts/edit-gate.mjs` 从 752 行压降至 `< 650` 行。
   - `resolveCompareBaseSha` 严格按优先级解析基线：（1）显式 `--base <ref>`；（2）`taskLedger?.baseSha`（验真为有效 commit SHA）；（3）本地默认分支 `merge-base`；（4）仅本地默认分支缺失时回退 `origin/<defaultBranch>`，彻底消除落后远端分支吞入 220+ 无关文件。
   - **区分本仓自举与目标仓语义的托管套件跳过**：读取 `.agents/skills/.pf-manifest.json`，仅对「目标仓内与 manifest 校验和一致且未被本次改动偏离的 `.agents/skills/**` 文件」跳过重复扫描；在本仓自举场景下对真源 `kit/skills/**` 照常全量检查，对用户手工篡改或校验和漂移的 `.agents/skills/**` 也照常拦截。
   - **封堵 `oversized-allow: AGENTS.md` 绕过净增棘轮（P0，同步更新文案与夹具）**：修改 `kit/skills/dev-edit/scripts/edit-gate.mjs:487-500`：
     - 当 `growth.oversize && growth.grew`（超 30KB 且净增项目正文）时，**无论是否登记 `oversized-allow: AGENTS.md`，均强制阻断 `edit.agents-oversized-growth`**；
     - `oversized-allow: AGENTS.md` 仅豁免「存量超 30KB 但本次净增 `<= 0`」的修改；
     - 同步改写 `edit-gate.mjs:496` `fixHint` 文案（删除「登记 `oversized-allow` 即可保留新增正文」的误导指引，改为明确说明须外置至 `<subdir>/AGENTS.md` 或 `docs/TDD.md`）并同步更新 `scripts/dev/fixtures-ownership-concurrency-rust.mjs:172-182`（断言「登记 `oversized-allow` 且净增仍阻断；登记 `oversized-allow` 且净增 `<= 0` 降级放行」）。
   - 补齐 `(24KB, 30KB]` 净增提醒：当 `AGENTS.md` 处于 `(AGENTS_WARN_BYTES, AGENTS_MAX_BYTES]` 且较基线净增时输出 `edit.agents-approaching-cap` 告警。
   - **`edit-gate` 与 `doc-audit` 高频门禁报错自解释化**：每条 blocker 输出稳定 `code`/`ruleId`、触发值与 `fixCmd`/`fixHint` 最小可执行修复命令或字段语法示例，消除子代理翻源码猜参数。

### 数据与状态变更

- `static-analyzer.mjs` 缓存对象新增可选字段 `truncatedAnalysis`（默认 `false`）与 `lineCount`，向后兼容历史缓存。
- 有意识契约迁移：`oversized-allow: AGENTS.md` 不再绕过 `growth.grew` 净增棘轮（已同步登记在总控 PRD 并同步修改 `fixtures-ownership-concurrency-rust.mjs:172-182`）。

### 异常、回退与安全边界

- 二进制大文件（首 8KB 含 `\0`）立即标 `isBinary: true` 中止计行，不误报源码超大告警。
- 若 `taskLedger.baseSha` 因浅克隆不可达，输出显性 `baseFallbackReason` 告警并降级至 `HEAD~1`，绝不静默跳过棘轮。

### 实现顺序

1. 在 `scripts/dev/fixtures.mjs` 与 `fixtures-ownership-concurrency-rust.mjs` 补齐 Red 用例（4 处 >512KB 大文件盲区、Rust `DISABLED_*` 与零断言、无 CI `orphan-suite`、注释围栏示例、占位统计语境、`edit-gate` 基线与 `oversized-allow` 净增阻断）。
2. 在 `static-analyzer.mjs` 实现分层 `measureFileMetricsStreaming` 并接入 `govern-checks.mjs`、`govern-checks-hygiene.mjs`、`govern-tests.mjs`、`entropy-signals.mjs`。
3. 在 `static-gates.mjs`、`static-gates-lexer.mjs`、`govern-tests.mjs`、`doc-audit-helpers.mjs`、`doc-audit.mjs` 落地 `LANG_STATIC_RULES`、注释卫生、无 CI `orphan-suite`、占位统计语境与自解释报错。
4. 抽出 `kit/skills/dev-edit/scripts/edit-gate-scope.mjs (new)` 并完成 `edit-gate.mjs` 四项契约校准与自解释报错（压至 `< 650L`）。
5. 运行 `node scripts/equip.mjs .` 同步 `.agents/skills/` 并全绿跑通门禁与故障注入。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 分层直读 + 超限流式计行（已选） | `<= 512KB` 单次直读；`> 512KB` 64KB 固定缓冲流式计行 + 前 512KB 词法扫描标 `truncatedAnalysis` | 常规文件零性能损耗，超大文件 100% 检出且零 OOM 风险 | 仅当未来要求对 >10MB 单文件全量语法解析时再引入流式词法器 |
| 将 `govern-tests.mjs` 与 `doc-audit.mjs` 拆在 Slice 2 与 Slice 3 并行改 | 两个切片同时修改同一组文件 | 制造伪并行与高概率合并冲突，违反切片正交性 | 永不改回 |
| 允许 `oversized-allow: AGENTS.md` 继续绕过净增棘轮 | 保持 `edit-gate.mjs:491` 原逻辑 | 允许超 30KB 契约文件无限膨胀突破宿主 32KB 截断线 | 永不改回 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/static-analyzer.mjs` | 修改 | 新增分层 `measureFileMetricsStreaming`，超 512KB 标 `truncatedAnalysis: true` | `govern-*`、`edit-gate`、`entropy-signals` |
| `kit/skills/lib/entropy-signals.mjs` | 修改 | 修复第 56 行 512KB 静默跳过，接入流式计量 | 熵增信号采集 |
| `kit/skills/dev-govern/scripts/govern-checks.mjs` & `govern-checks-hygiene.mjs` | 修改 | 超 512KB 必报告警（`govern-checks.mjs` `< 740L`）；`hygiene.large-file` 区分媒体资产与 `ignore-tracked-legacy` | `govern-audit` |
| `kit/skills/dev-govern/scripts/govern-tests.mjs` | 修改 | 超大测试零漏报；Rust `testDeclCount > 0` 与 Rust/Shell 断言族；无 CI 仓认可 `package.json test` 不误标 `orphan-suite` | `govern-audit`、`dev-iterate` |
| `kit/skills/lib/static-gates.mjs` & `kit/skills/lib/static-gates-lexer.mjs` | 修改 | `LANG_STATIC_RULES` 限定 `DISABLED_*` 于 C/C++；修复 `static-gates-lexer.mjs:321-361` 跳过文档注释与围栏示例 | `edit-gate`、`govern-checks` |
| `kit/skills/dev-edit/scripts/edit-gate.mjs` & `kit/skills/dev-edit/scripts/edit-gate-scope.mjs (new)` | 修改 / 新增 | 抽出 `edit-gate-scope.mjs (new)`（`edit-gate.mjs` `< 650L`）；修 410/481/504 行 512KB 跳过、基线优先级、manifest 跳过、封堵 `oversized-allow` 净增绕过与 `496` 行 `fixHint`、`(24KB, 30KB]` 提醒与自解释报错 | `dev-edit`、`flow verify` |
| `kit/skills/dev-plan/scripts/doc-audit.mjs` & `kit/skills/dev-plan/scripts/doc-audit-helpers.mjs` | 修改 | 修复 `doc-audit-helpers.mjs:86-95` 占位统计语境；补齐 `doc-audit` 阻断自解释修复提示 | `doc-plan audit` |
| `scripts/dev/fixtures-ownership-concurrency-rust.mjs` & `scripts/dev/fixtures.mjs` | 修改 | 同步第 172–182 行 `oversized-allow` 棘轮断言，补齐本切片全量正反双向用例 | 本地与 CI 门禁 |

- **对外可见的变化**：`govern-audit`、`static-analyzer`、`edit-gate` 新增 `truncatedAnalysis` 标记；`oversized-allow: AGENTS.md` 不再绕过净增棘轮；`edit-gate` 与 `doc-audit` 高频阻断输出含最小可执行修复命令。
- **需要同步改的地方**：运行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；同步故障注入数据（`scripts/dev/injections-data-*.mjs`）。

## 五、冻结的验收标准

<!-- criteria:start -->
- [x] C1: 合成 `> 512KB`（如 600KB、20,000+ 行）源码与测试文件，分别运行 `static-analyzer.mjs`、`govern-checks.mjs`、`govern-tests.mjs`、`edit-gate.mjs` 与 `entropy-signals.mjs`，4 处扫描入口均准确报告真实行数与超大文件告警并标 `truncatedAnalysis: true`，零静默跳过；常规 `<= 512KB` 文件维持单次读取且 `bench.mjs` 不劣化；二进制大文件正确探测 `isBinary: true` 不误报源码告警。
- [x] C2: 语言作用域门禁与精准过滤经正反用例验证：（a）Rust `const DISABLED_MODE` 不误报，C++ GoogleTest `TEST(Suite, DISABLED_Foo)` 精准拦截；（b）Rust 纯 `mod` 聚合、proptest 策略模块与 `xtask` 生成器不误报 `tests.zero-assertion`，含 `prop_assert_eq!` / `#[should_panic]` / `trybuild` 及 Shell `set -e` / `exit 1` 的测试不误报，无断言测试仍拦截；（c）无 CI 仓 `govern-tests.mjs` 不把 `package.json test` 误标 `orphan-suite`；（d）`static-gates-lexer.mjs:321-361` 跳过 `// SAFETY:`/`Example:`/`Note:` 与注释围栏代码块，真实注释业务代码仍拦截；（e）`hygiene.large-file` 区分媒体资产与 `ignore-tracked-legacy`；（f）`doc-audit-helpers.mjs:86-95` 排除零计数/统计语境占位词描述，真实未决占位符仍硬阻断。
- [x] C3: `edit-gate.mjs` 拆分与四项契约经正反用例验证：（a）抽出 `kit/skills/dev-edit/scripts/edit-gate-scope.mjs (new)` 后 `edit-gate.mjs` `< 650L`、`govern-checks.mjs` `< 740L`；（b）`resolveCompareBaseSha` 在 `taskLedger.baseSha` 存在且 `origin/<branch>` 落后 200+ 提交时仅扫 `baseSha..HEAD`；（c）目标仓与 `.pf-manifest.json` 一致的未改动 `.agents/skills/**` 跳过重复检查，本仓 `kit/skills/**` 与被篡改文件照常拦截；（d）超 30KB `AGENTS.md` 即使登记 `oversized-allow: AGENTS.md`，净增正文仍触发 `edit.agents-oversized-growth` 硬阻断，净增 `<= 0` 降级放行（同步更新 `edit-gate.mjs:496` 与 `fixtures-ownership-concurrency-rust.mjs:172-182`）；（e）`(24KB, 30KB]` 净增产出 `edit.agents-approaching-cap` 告警。
- [x] C4: `edit-gate.mjs` 与 `doc-audit.mjs` 的高频阻断报错均输出稳定错误码与最小可执行修复命令/语法示例；Deletion Test 确认全仓 4 处扫描入口零残留 `512 * 1024` 静默丢弃分支。
- [x] C5: 执行 `node scripts/equip.mjs .` 后，`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/equip.mjs . --check`、`node scripts/dev/bench.mjs`、`node scripts/dev/verify-injections.mjs --jobs 4` 与 `node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 全部绿灯通过。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/equip.mjs .`。
- **高风险路径**：`kit/`（覆盖 `edit-gate.mjs`、`static-gates.mjs`、`static-gates-lexer.mjs`、`govern-checks.mjs`、`govern-tests.mjs`、`doc-audit-helpers.mjs` 核心质量门禁）。
- **故障注入预演**：独立审查阶段执行故障注入：（1）破坏 `oversized-allow` 净增阻断验证新夹具即刻转红；（2）破坏 `edit-gate.mjs` / `entropy-signals.mjs` / `govern-checks.mjs` 任一处超 512KB 流式分支验证大文件用例即刻转红；（3）放宽 C++ `DISABLED_*` 或围栏注释跳过规则验证正反断言即刻抓出，并全量跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- 已确认（Critic R1 闭环）：修正 `looksLikeCommentedCode`（`static-gates-lexer.mjs:321-361`）与 `UNRESOLVED_PLACEHOLDER`（`doc-audit-helpers.mjs:86-95`）源码路径；补全 `edit-gate.mjs:410,481,504` 与 `entropy-signals.mjs:56` 512KB 盲区；抽出 `edit-gate-scope.mjs (new)` 防 `edit-gate.mjs` 爆 800L；同步修改 `edit-gate.mjs:496` 与 `fixtures-ownership-concurrency-rust.mjs:172-182`；统一吸收 `govern-tests.mjs` 无 CI `orphan-suite` 与 `edit-gate`/`doc-audit` 报错自解释。

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：在 `kit/skills/lib/static-analyzer.mjs` 落地分层流式计量 `measureFileMetricsStreaming` 并打通 `entropy-signals.mjs`、`govern-checks.mjs`、`govern-tests.mjs`、`edit-gate.mjs` 全部 4 处 512KB 入口；在 `static-gates.mjs` 与 `static-gates-lexer.mjs` 落地 `LANG_STATIC_RULES`、`matchesTestSkipRule`、Rust/Shell 断言族与注释围栏跳过；在 `govern-checks-hygiene.mjs` 落地媒体大资产与 `ignore-tracked-legacy` 降级并迁出 `hasUnsafePullRequestTargetCheckout` 令 `govern-checks.mjs` 降至 665L；在 `govern-tests.mjs` 消除无 CI 仓 `orphan-suite` 误报；抽出 `kit/skills/dev-edit/scripts/edit-gate-scope.mjs` 将 `edit-gate.mjs` 降至 626L，严格优先 `taskLedger.baseSha`、支持 `.pf-manifest.json` 托管技能跳过、封堵 `oversized-allow: AGENTS.md` 净增绕过（支持显式 `max=<bytes>`）并补 `(24KB, 30KB]` 提醒；在 `edit-gate.mjs` 与 `doc-audit*.mjs` 补齐自解释 `code`/`trigger`/`fixCmd`。
- **与草案的差异**：无核心契约偏差；新增 `oversized-allow: AGENTS.md max=<bytes>` 显式字节上限支持以兼容严格可控的存量扩展需求。
- **关联同步文件**：已执行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；新增 `scripts/dev/fixtures-streaming-gate.mjs` 与 `scripts/dev/injections-data-streaming-gate.mjs`（`I1351..I1356`），并同步更新 `scripts/dev/fixtures-ownership-concurrency-rust.mjs` 及故障注入锚点 `I158`、`I440`、`I1330`。
