---
kind: spec
title: 流式文件扫描解耦、语言作用域静态门禁与edit-gate契约对齐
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
related_todo: ../todo/261201-streaming-scan-and-gate-truth-todo.md
task_id: streaming-scan-and-gate-truth
high_risk_paths: [kit/]
scope_files: [kit/skills/dev-govern/scripts/govern-checks.mjs, kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs, kit/skills/dev-govern/scripts/govern-tests.mjs, kit/skills/lib/static-analyzer.mjs, kit/skills/lib/static-gates.mjs, kit/skills/lib/static-gates-comment-hygiene.mjs, kit/skills/dev-edit/scripts/edit-gate.mjs, kit/skills/dev-plan/scripts/doc-audit.mjs]
depends_on: [de-entropy-core-primitives]
---

# 流式文件扫描解耦、语言作用域静态门禁与edit-gate契约对齐 — 功能设计规范（SPEC）

## 文档信息与变更概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（`draft \| approved \| implementing \| in_review \| implemented \| superseded`） |
| 规划级别 | `L3`（跨模块门禁语义重塑与高风险质量守卫改造；未 `approved` 前不编码） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / Issue / PR | `feat/architectural-de-entropy` / 未关联 / 未关联 |
| 负责人 / 内审状态 | planner-de-entropy-e13 / `pending` |
| 规划态 | `autonomous`（依赖 Slice 1 `ecosystem-registry.mjs` 语言能力表） |
| 关联 PRD / Todo | `docs/prd/261201-architectural-de-entropy-prd.md` / `docs/todo/261201-streaming-scan-and-gate-truth-todo.md` |

- **变更一句话**：将流式行数/体积计量与受控内存词法分析彻底解耦以消灭 512KB 以上超大源码漏报盲区，消费 Slice 1 语言能力表实施语言作用域静态门禁与断言族，并修补 `edit-gate.mjs` 基线误选与 `AGENTS.md` 棘轮绕过漏洞。

## 系统变更全景

```mermaid
flowchart LR
  File["源码与测试"] --> Stream["流式计行"]
  Stream --> Oversize["超大文件告警"]
  File --> Lex["受控词法"]
  Eco["生态能力表"] --> Rules["语言门禁"]
  Lex --> Rules
  Rules --> Gates["三端门禁"]
```

| 模块 / 文件 | 变更性质 | 核心职责 |
| --- | --- | --- |
| `kit/skills/lib/static-analyzer.mjs` | 改造 | 拆离流式字节计行/大小统计与 `MAX_ANALYZE_FILE_BYTES` 词法分析，超限标 `truncatedAnalysis: true` |
| `kit/skills/dev-govern/scripts/govern-checks.mjs` | 改造 | 永不跳过超 512KB 代码文件的行数/体积告警，统一消费流式计数结果 |
| `kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs` | 改造 | `hygiene.large-file` 区分媒体/示例资产与 `ignore-tracked-legacy` |
| `kit/skills/dev-govern/scripts/govern-tests.mjs` | 改造 | 超大测试文件零漏报；按语言作用域执行 `tests.zero-assertion` 与断言族 |
| `kit/skills/lib/static-gates.mjs` | 改造 | 落地 `LANG_STATIC_RULES`，将 `DISABLED_*` 严格限定于 C/C++ GoogleTest |
| `kit/skills/lib/static-gates-comment-hygiene.mjs` | 改造 | `looksLikeCommentedCode` 跳过 `// SAFETY:`/`Example:`/`Note:` 与注释内围栏代码块 |
| `kit/skills/dev-edit/scripts/edit-gate.mjs` | 改造 | `resolveCompareBaseSha` 严格优先 `taskLedger.baseSha`，封堵 `AGENTS.md` 棘轮绕过并补 `(24KB, 30KB]` 提醒 |
| `kit/skills/dev-plan/scripts/doc-audit.mjs` | 改造 | `UNRESOLVED_PLACEHOLDER` 排除计数/统计语境，消除合法零计数说明误杀 |

## 一、背景与边界声明

- **要改什么**：重构文件扫描的计量与词法分层，按语言作用域约束静态规则与测试断言检查，校准 `edit-gate.mjs` 变更基线与 `AGENTS.md` 体积棘轮，修复 `doc-audit.mjs` 占位词统计语境误报。
- **不改什么**：不修改 `ecosystem-registry.mjs` 与 `path-intent.mjs` 的顶层契约（归 Slice 1）；不改动 `flow.mjs` 拉取协作内核（归 Slice 3）；不改动 `scripts/lib/platform/index.mjs` 或 `render.mjs`（归 Slice 4）。
- **本期不做**：不放宽任何现有硬阻断阈值（800 行代码红线、30KB `AGENTS.md` 上限均保持不变）；不引入任何外部 AST 解析器依赖。
- **复用既有模块**：Slice 1 提供的 `kit/skills/lib/ecosystem-registry.mjs (new)`（`getLangProfile`、`MEDIA_ASSET_EXT_RE`、`isTestFilePath`）与 `kit/skills/lib/tool-owned.mjs`（`evaluateAgentsSizeStatus`、`evaluateAgentsOversizedGrowth`）；`kit/skills/lib/static-gates-lexer.mjs`。
- **架构基线关系**：遵循 `docs/TDD.md` 零外部依赖与单向依赖边界，所有新增扫描逻辑仅使用 `node:fs` 分块流式 `openSync`/`readSync`（64KB 固定缓冲）或 `createReadStream`。

## 二、设计方案与契约变更

### 接口 / 数据结构变更

1. **流式计行与受控内存词法分析解耦（`static-analyzer.mjs`、`govern-checks.mjs`、`govern-tests.mjs`）**：
   - 在 `kit/skills/lib/static-analyzer.mjs` 导出 `measureFileMetricsStreaming(absPath)`：以 64KB 固定 Buffer 循环读取文件字节，精确统计 `bytes`、`lineCount`、`isBinary`（前 8KB NUL 探测），不将整文件载入堆内存，永不因 `st.size > 512 * 1024` 跳过任何源码或测试文件。
   - 当源码/测试文件 `bytes > MAX_ANALYZE_FILE_BYTES`（512KB）时：
     - 计量阶段照常输出准确 `lineCount` 与 `bytes`，强制触发超大源码/超大测试文件独立告警（彻底消除盲测中漏报 26,644 行神文件与 52,145 行测试文件的 P0 盲区）；
     - 词法深扫阶段仅分析前 `MAX_ANALYZE_FILE_BYTES` 受控切片并在结果对象显式标记 `truncatedAnalysis: true` 与 `analyzedBytes`，绝不静默丢弃整文件记录。
   - `govern-checks.mjs` 的 `readTextStrictInfo` 拆分为计量（`measureFileMetricsStreaming`）与受控文本读取（返回 `{ text, bytes, lineCount, truncatedAnalysis }`），消费方显式处理超大文件告警。

2. **语言作用域静态规则（`LANG_STATIC_RULES`）与语言断言族**：
   - 消费 Slice 1 `ecosystem-registry.mjs:getLangProfile(ext)` 返回的语言标识与断言族定义，在 `kit/skills/lib/static-gates.mjs` 建立 `LANG_STATIC_RULES` 路由表：
     - `DISABLED_*` 跳过测试规则仅在 `lang in ['c', 'cpp']` 且处于 GoogleTest 宏/函数声明上下文时触发，严禁误伤 Rust `const DISABLED_FLAG`、枚举变体或结构体字段。
   - 在 `kit/skills/dev-govern/scripts/govern-tests.mjs` 精准化 `tests.zero-assertion`：
     - 对 Rust（`.rs`）文件强制要求 `testDeclCount > 0`（统计 `#[test]`、`#[tokio::test]`、`#[gpui::test]`、`#[rstest]`、`proptest!` 等真实测试声明），自动排除纯 `mod` 聚合文件、proptest 策略模块与 `xtask` 代码生成器；
     - 语言断言族补齐 Rust `prop_assert!` / `prop_assert_eq!` / `prop_assert_ne!`、`trybuild::TestCases`、`#[should_panic]` 及 Shell `set -e` / `set -euo pipefail` / `exit 1` / `[ ... ] || exit` 失败断言模式。
   - 在 `kit/skills/lib/static-gates-comment-hygiene.mjs` 精准化 `looksLikeCommentedCode`：
     - 显式跳过 Rust/通用文档注释规范段落：`// SAFETY:`、`/// # Examples` / `Example:`、`// Note:`、`// Invariant:`；
     - 识别并跳过注释块内的 Markdown 围栏代码块（`/// \`\`\`` ... `/// \`\`\`` 或 `/* ... \`\`\` ... \`\`\` ... */`），不把文档示例代码误报为注释死代码。
   - 在 `kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs` 精准化 `hygiene.large-file`：
     - 消费 `MEDIA_ASSET_EXT_RE` 区分图片/音视频/字体/示例静态资产与真实代码文件；
     - 读取 `AGENTS.md` `## 取舍` 的 `ignore-tracked-legacy`（或匹配路径声明）对历史遗留大资产降级放行，而对新增无豁免超大源码保持告警。
   - 在 `kit/skills/dev-plan/scripts/doc-audit.mjs` 精准化 `UNRESOLVED_PLACEHOLDER`：
     - 排除前置零计数/统计语境（如「0 处」「零处」「0 个」「no remaining」「zero 」紧跟占位词或处于反引号内作为规则名称引用时），保留对真实未填待办占位符的硬拦截。

3. **`edit-gate.mjs` 契约校准（P0 漏洞封堵与基线修正）**：
   - `resolveCompareBaseSha` 严格按优先级解析比较基线：
     1. 显式传入 `--base <ref>`；
     2. `taskLedger?.baseSha`（验真为有效 commit SHA 且为 `HEAD` 祖先或可做 `merge-base`）；
     3. 本地默认分支 `merge-base`（`main`/`master`）；
     4. 仅在本地默认分支缺失时才回退 `origin/<defaultBranch>`；
     彻底根治离线/过期 `origin/<branch>` 导致单文件改动吞入 220 个无关文件的误判。
   - 托管套件跳过机制：读取 `.agents/skills/.pf-manifest.json` 校验哈希，凡未偏离 manifest 校验和的托管 `.agents/skills/**` 文件在目标仓改码门禁中跳过重复扫描，仅对用户手工改动或校验和漂移的文件执行检查。
   - 封堵 `oversized-allow: AGENTS.md` 绕过棘轮漏洞（P0）：修改 `kit/skills/dev-edit/scripts/edit-gate.mjs:487-500`，当 `growth.oversize` 为真时：
     - 若 `growth.grew`（项目正文字节较基线净增）为真，**无论是否登记 `oversized-allow: AGENTS.md`，均强制触发 `edit.agents-oversized-growth` 硬阻断**；`oversized-allow` 仅豁免「存量已超限但本次净增 `<= 0`」的常规修改，绝不放行净增膨胀。
   - 补齐 `(24KB, 30KB]` 区间净增提醒：当 `AGENTS.md` 处于 `(AGENTS_WARN_BYTES, AGENTS_MAX_BYTES]` 且较基线净增时，输出明确的 `edit.agents-approaching-cap` warning 及拆分指路（`<subdir>/AGENTS.md` 或 `docs/TDD.md`）。

### 数据与状态变更

- `static-analyzer.mjs` 缓存记录对象新增可选布尔字段 `truncatedAnalysis`（默认 `false`）与数值字段 `lineCount`（来自流式统计）；老缓存读取时向后兼容缺省 `false`。

### 异常、回退与安全边界

- 二进制文件探测：流式读取首块（8KB）发现 `\0` 字节时立即标记 `isBinary: true` 并中止计行，避免在大型二进制资产上消耗无效 CPU。
- 棘轮基线兜底：若处于浅克隆或 `taskLedger.baseSha` 在当前对象库不可达，输出显性 `baseFallbackReason` 告警并降级至 `HEAD~1`，绝不静默跳过棘轮。

### 实现顺序

1. 在 `scripts/dev/fixtures.mjs` 新增本切片全部 Red 复现用例（>512KB 合成大源码/大测试、Rust `DISABLED_*` 与零断言、注释围栏示例、`edit-gate` `baseSha` 优先级与 `oversized-allow: AGENTS.md` 净增绕过、占位计数语境）。
2. 实现 `static-analyzer.mjs` 流式计行解耦并贯通 `govern-checks.mjs`、`govern-checks-hygiene.mjs`、`govern-tests.mjs`。
3. 落地 `LANG_STATIC_RULES`、语言断言族、`looksLikeCommentedCode` 跳过规则与 `doc-audit.mjs` 占位统计语境修复。
4. 校准 `edit-gate.mjs` 四项契约，运行 `node scripts/equip.mjs .` 同步 `.agents/skills/` 并全绿验收。

## 三、备选方案与否决理由

| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |
| --- | --- | --- | --- |
| 流式计量 + 受控切片词法分析（已选） | 64KB 分块计行统计永不跳过；词法深扫限 512KB 并标 `truncatedAnalysis` | 兼顾内存上限安全与大文件 100% 可见性，零依赖且延迟极低 | 仅当未来要求对 10MB 单文件做全量符号提取时再升级流式词法器 |
| 简单把 `MAX_READ_BYTES` 调大到 10MB | 仍用 `readFileSync` 整读大文件 | 会导致大仓 OOM 或 GC 抖动，且对 >10MB 文件仍存在同类硬截断盲区 | 不改回 |
| 用 `oversized-allow` 完全关闭 `AGENTS.md` 检查 | 保留现状放行带豁免的净增改动 | 允许存量超标 `AGENTS.md` 无限膨胀突破宿主 32KB 截断线，违背只减不增棘轮 | 永不改回 |

## 四、改动清单与影响面

| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |
| --- | --- | --- | --- |
| `kit/skills/lib/static-analyzer.mjs` | 修改 | 新增 `measureFileMetricsStreaming`，拆离流式计行与 512KB 词法截断并标记 `truncatedAnalysis` | `govern-checks`、`govern-tests`、静态分析缓存 |
| `kit/skills/dev-govern/scripts/govern-checks.mjs` | 修改 | 移除超 512KB 静默跳过，改为必报超大源码告警 + `truncatedAnalysis` | `govern-audit` |
| `kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs` | 修改 | `hygiene.large-file` 区分媒体/示例资产与 `ignore-tracked-legacy` | `govern-audit` |
| `kit/skills/dev-govern/scripts/govern-tests.mjs` | 修改 | 超大测试文件零漏报；Rust `testDeclCount > 0` 与 Rust/Shell 断言族补全 | `govern-audit`、`dev-iterate` |
| `kit/skills/lib/static-gates.mjs` | 修改 | 新增 `LANG_STATIC_RULES`，限定 `DISABLED_*` 仅作用 C/C++ GoogleTest | `edit-gate`、`govern-checks` |
| `kit/skills/lib/static-gates-comment-hygiene.mjs` | 修改 | `looksLikeCommentedCode` 跳过 `// SAFETY:`/`Example:`/`Note:` 与注释围栏代码块 | `edit-gate`、`govern-checks` |
| `kit/skills/dev-edit/scripts/edit-gate.mjs` | 修改 | `resolveCompareBaseSha` 优先 `taskLedger.baseSha`；跳过未改动托管文件；封堵 `oversized-allow: AGENTS.md` 绕过棘轮；补 `(24KB, 30KB]` 提醒 | `dev-edit`、`flow verify` |
| `kit/skills/dev-plan/scripts/doc-audit.mjs` | 修改 | `UNRESOLVED_PLACEHOLDER` 排除计数/统计语境 | `doc-plan audit` |
| `scripts/dev/fixtures.mjs`（及对应子 fixture） | 修改 | 补齐本切片全部正反双向用例与故障注入场景 | 本地与 CI 门禁 |

- **对外可见的变化**：`govern-audit` 与 `static-analyzer` JSON 产出新增 `truncatedAnalysis` 字段；`edit-gate` 对已超 30KB 且净增的 `AGENTS.md` 不再因 `oversized-allow` 放行，并在 `(24KB, 30KB]` 净增时给出明确告警。
- **需要同步改的地方**：执行 `node scripts/equip.mjs .` 同步 `.agents/skills/`；同步故障注入数据（`scripts/dev/injections-data-*.mjs`）。

## 五、冻结的验收标准

<!-- criteria:start -->
- [ ] C1: 合成 `> 512KB`（如 600KB、20,000+ 行）源码文件与测试文件运行 `govern-checks.mjs`、`govern-tests.mjs`、`static-analyzer.mjs`，均准确报告真实行数与超大文件告警并标 `truncatedAnalysis: true`，零静默跳过；二进制大文件正确探测 `isBinary: true` 不误报源码告警。
- [ ] C2: `LANG_STATIC_RULES` 与语言断言族经正反用例验证：（a）Rust 源码含 `const DISABLED_MODE` 不误报，C++ GoogleTest `TEST(Suite, DISABLED_Foo)` 仍精准拦截；（b）Rust 纯 `mod` 聚合、proptest 策略模块与 `xtask` 生成器不误报 `tests.zero-assertion`，含 `prop_assert_eq!` / `#[should_panic]` / `trybuild` 及 Shell `set -e` / `exit 1` 的测试文件不误报，真正无断言的测试仍拦截；（c）`// SAFETY:`、`Example:`、`Note:` 及注释围栏代码块不误报注释死代码，真实注释掉的业务代码仍拦截；（d）`hygiene.large-file` 区分媒体/示例资产与 `ignore-tracked-legacy`；（e）`doc-audit.mjs` 不对计数统计语境下的占位词描述误杀，对真实未决占位符仍硬阻断。
- [ ] C3: `edit-gate.mjs` 四项契约经正反用例验证：（a）存在 `taskLedger.baseSha` 且 `origin/<branch>` 过期落后 200+ 提交时，仅扫描 `taskLedger.baseSha..HEAD` 实际改动文件；（b）目标仓内与 `.pf-manifest.json` 哈希一致的未改动 `.agents/skills/**` 文件跳过重复检查，被手工篡改的仍触发检查；（c）超 30KB 的 `AGENTS.md` 即使在 `## 取舍` 登记了 `oversized-allow: AGENTS.md`，只要净增项目正文仍强制触发 `edit.agents-oversized-growth` 阻断，净增 `<= 0` 则放行；（d）处于 `(24KB, 30KB]` 的 `AGENTS.md` 净增时产出 `edit.agents-approaching-cap` 告警。
- [ ] C4: 完成 Deletion Test：清理 `govern-checks.mjs`、`govern-tests.mjs`、`static-gates.mjs` 中被 `LANG_STATIC_RULES` 与流式计量取代的重复分支逻辑，零残留 `512 * 1024` 静默丢弃分支。
- [ ] C5: 执行 `node scripts/equip.mjs .` 后，`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/equip.mjs . --check`、`node scripts/dev/verify-injections.mjs --jobs 4` 与 `node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 全部绿灯通过。
<!-- criteria:end -->

## 六、高风险点、门型与回滚路径

- **门型与回滚路径**：`two-way`；回滚做法：`git revert` 并重跑 `node scripts/equip.mjs .`。
- **高风险路径**：`kit/`（覆盖 `edit-gate.mjs`、`static-gates.mjs`、`govern-checks.mjs`、`govern-tests.mjs` 核心质量门禁）。
- **故障注入预演**：独立审查阶段必须执行故障注入验证：（1）破坏 `oversized-allow` 净增拦截逻辑验证测试立即转红；（2）破坏超 512KB 流式计数回调验证大文件告警用例立即转红；（3）放宽 C++ `DISABLED_*` 作用域验证正反用例立即抓出，并全量跑通 `node scripts/dev/verify-injections.mjs --jobs 4`。

## 澄清与补充记录

- （本轮无额外澄清补充；所有边界已对齐总控 PRD `docs/prd/261201-architectural-de-entropy-prd.md`）

## 实现说明

> 代码合入前补齐，随功能 PR 一同提交并标记 `implemented`。

- **实际落地摘要**：待实现阶段补齐
- **与草案的差异**：待实现阶段补齐
- **关联同步文件**：待实现阶段补齐
