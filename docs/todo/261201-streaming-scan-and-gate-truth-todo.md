---
kind: todo
title: 流式文件扫描解耦、语言作用域静态门禁与edit-gate契约对齐
status: draft
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
branch: feat/architectural-de-entropy
owner: planner-de-entropy-e13
plan_mode: autonomous
approved: false
done_at: null
task_id: streaming-scan-and-gate-truth
planned_at: 115d6bf0e4f3d539f4b850ec9fd7b686ae826ea8
related_prd: ../prd/261201-architectural-de-entropy-prd.md
related_spec: ../specs/261201-streaming-scan-and-gate-truth-spec.md
---

# 流式文件扫描解耦、语言作用域静态门禁与edit-gate契约对齐

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / 基线 | `feat/architectural-de-entropy` @ `115d6bf` |
| 任务编号 | `streaming-scan-and-gate-truth` |
| 负责人 / 审批 | planner-de-entropy-e13 / `false` |
| 规划态 | `autonomous`（前置依赖 Slice 1 `de-entropy-core-primitives`） |
| 关联 PRD / SPEC | `docs/prd/261201-architectural-de-entropy-prd.md` / `docs/specs/261201-streaming-scan-and-gate-truth-spec.md` |

- **断点恢复**：接手人先确认 Slice 1 已合入主干，再核对 Frontmatter `status`/`branch`/`planned_at`。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/static-analyzer.mjs`、`kit/skills/dev-govern/scripts/govern-checks.mjs`、`kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs`、`kit/skills/dev-govern/scripts/govern-tests.mjs`、`kit/skills/lib/static-gates.mjs`、`kit/skills/lib/static-gates-comment-hygiene.mjs`、`kit/skills/dev-edit/scripts/edit-gate.mjs`、`kit/skills/dev-plan/scripts/doc-audit.mjs`
- **复用既有模块**：`kit/skills/lib/ecosystem-registry.mjs (new)`（Slice 1）、`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/static-gates-lexer.mjs`
- **本期不做**：不修改生态注册表顶层契约（Slice 1）、不改拉取协作与状态机（Slice 3）、不改跨层瘦身与输出预算（Slice 4）
- **门型与回滚路径**：`two-way`；出问题时反向提交并重跑 `node scripts/equip.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [ ] C1: 合成 `> 512KB`（如 600KB、20,000+ 行）源码文件与测试文件运行 `govern-checks.mjs`、`govern-tests.mjs`、`static-analyzer.mjs`，均准确报告真实行数与超大文件告警并标 `truncatedAnalysis: true`，零静默跳过；二进制大文件正确探测 `isBinary: true` 不误报源码告警。
- [ ] C2: `LANG_STATIC_RULES` 与语言断言族经正反用例验证：（a）Rust 源码含 `const DISABLED_MODE` 不误报，C++ GoogleTest `TEST(Suite, DISABLED_Foo)` 仍精准拦截；（b）Rust 纯 `mod` 聚合、proptest 策略模块与 `xtask` 生成器不误报 `tests.zero-assertion`，含 `prop_assert_eq!` / `#[should_panic]` / `trybuild` 及 Shell `set -e` / `exit 1` 的测试文件不误报，真正无断言的测试仍拦截；（c）`// SAFETY:`、`Example:`、`Note:` 及注释围栏代码块不误报注释死代码，真实注释掉的业务代码仍拦截；（d）`hygiene.large-file` 区分媒体/示例资产与 `ignore-tracked-legacy`；（e）`doc-audit.mjs` 不对计数统计语境下的占位词描述误杀，对真实未决占位符仍硬阻断。
- [ ] C3: `edit-gate.mjs` 四项契约经正反用例验证：（a）存在 `taskLedger.baseSha` 且 `origin/<branch>` 过期落后 200+ 提交时，仅扫描 `taskLedger.baseSha..HEAD` 实际改动文件；（b）目标仓内与 `.pf-manifest.json` 哈希一致的未改动 `.agents/skills/**` 文件跳过重复检查，被手工篡改的仍触发检查；（c）超 30KB 的 `AGENTS.md` 即使在 `## 取舍` 登记了 `oversized-allow: AGENTS.md`，只要净增项目正文仍强制触发 `edit.agents-oversized-growth` 阻断，净增 `<= 0` 则放行；（d）处于 `(24KB, 30KB]` 的 `AGENTS.md` 净增时产出 `edit.agents-approaching-cap` 告警。
- [ ] C4: 完成 Deletion Test：清理 `govern-checks.mjs`、`govern-tests.mjs`、`static-gates.mjs` 中被 `LANG_STATIC_RULES` 与流式计量取代的重复分支逻辑，零残留 `512 * 1024` 静默丢弃分支。
- [ ] C5: 执行 `node scripts/equip.mjs .` 后，`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/equip.mjs . --check`、`node scripts/dev/verify-injections.mjs --jobs 4` 与 `node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 全部绿灯通过。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 在 `scripts/dev/fixtures.mjs` 补齐 >512KB 大文件漏报、Rust 静态误报、`edit-gate` 基线与棘轮绕过、占位统计语境 Red 用例 | `node scripts/dev/fixtures.mjs` 新用例先红 | Slice 1 合入 |
| 2 | 在 `static-analyzer.mjs` 实现 `measureFileMetricsStreaming` 并贯通 `govern-checks.mjs`、`govern-checks-hygiene.mjs`、`govern-tests.mjs` | 超大合成文件测试转绿 | 步骤 1 |
| 3 | 在 `static-gates.mjs`、`static-gates-comment-hygiene.mjs`、`govern-tests.mjs`、`doc-audit.mjs` 落地 `LANG_STATIC_RULES` 与精准规则 | 跨语言静态与文档审计测试转绿 | 步骤 2 |
| 4 | 校准 `edit-gate.mjs` 基线优先级、托管文件跳过、棘轮封堵与 `(24KB, 30KB]` 提醒 | `edit-gate` 正反用例全绿 | 步骤 2 |
| 5 | 同步 `.agents/skills/` 并执行全套门禁与故障注入 | `node scripts/equip.mjs .` 后跑 `preflight.mjs`、`fixtures.mjs`、`verify-injections.mjs --jobs 4` | 步骤 3, 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 流式读取拖慢常规小仓体检耗时 | 对每个文件重复 `openSync` 叠加大量 syscall | 仅在 `st.size > MAX_ANALYZE_FILE_BYTES` 时走流式 64KB 分块计行，常规 `<= 512KB` 文件保持单次读取并跑 `bench.mjs` 复核 |
| 放宽 `looksLikeCommentedCode` 导致真实注释死代码逃逸 | 跳过规则过宽 | 在 `fixtures.mjs` 与故障注入用例中强制覆盖「注释围栏示例放行 + 真实注释业务函数拦截」双侧断言 |

## 断点与遗留决策

- **当前状态**：`draft`（等待独立 Critic 内审、批准及前置切片 Slice 1 合入）
- **待拍板事项**：无
- **下一步第一件事**：Slice 1 合入且本 SPEC 获批后，先落地步骤 1 的 Red 复现用例

## 澄清与补充记录

- （本轮无额外澄清补充）

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：待实现阶段补齐
- **文档同步检查**：待实现阶段补齐
- **遗留问题**：待实现阶段补齐
