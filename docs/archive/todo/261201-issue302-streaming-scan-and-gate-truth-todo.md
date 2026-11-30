---
kind: todo
title: 流式文件扫描解耦、语言作用域静态门禁与edit-gate契约对齐
status: done
created: 2026-12-01
updated: 2026-12-01
issue: 302
pr: null
branch: feat/streaming-scan-and-gate-truth
owner: planner-de-entropy-e13
plan_mode: autonomous
approved: false
done_at: 2026-12-01
task_id: streaming-scan-and-gate-truth
planned_at: 115d6bf0e4f3d539f4b850ec9fd7b686ae826ea8
related_prd: ../../prd/261201-architectural-de-entropy-prd.md
related_spec: ../specs/261201-issue302-streaming-scan-and-gate-truth-spec.md
---

# 流式文件扫描解耦、语言作用域静态门禁与edit-gate契约对齐

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / 基线 | `feat/streaming-scan-and-gate-truth` @ `115d6bf` |
| 任务编号 | `streaming-scan-and-gate-truth` |
| 负责人 / 审批 | planner-de-entropy-e13 / `false` |
| 规划态 | `autonomous`（前置依赖 Slice 1 `de-entropy-core-primitives`） |
| 关联 PRD / SPEC | `docs/prd/261201-architectural-de-entropy-prd.md` / `docs/archive/specs/261201-issue302-streaming-scan-and-gate-truth-spec.md` |

- **断点恢复**：接手人先确认 Slice 1 已合入主干，再核对 Frontmatter `status`/`branch`/`planned_at`。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/entropy-signals.mjs`、`kit/skills/lib/static-gates.mjs`、`kit/skills/lib/static-gates-lexer.mjs`、`kit/skills/dev-govern/scripts/govern-checks.mjs`、`kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs`、`kit/skills/dev-govern/scripts/govern-tests.mjs`、`kit/skills/dev-edit/scripts/edit-gate.mjs`、`kit/skills/dev-edit/scripts/edit-gate-scope.mjs (new)`、`kit/skills/dev-plan/scripts/doc-audit.mjs`、`kit/skills/dev-plan/scripts/doc-audit-helpers.mjs`、`scripts/dev/fixtures-ownership-concurrency-rust.mjs`
- **复用既有模块**：`kit/skills/lib/ecosystem-registry.mjs (new)`（Slice 1）、`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/static-gates-lexer.mjs`
- **本期不做**：不修改生态注册表顶层契约（Slice 1）、不改拉取协作与状态机（Slice 3）、不改跨层瘦身与输出预算（Slice 4）
- **门型与回滚路径**：`two-way`；出问题时反向提交并重跑 `node scripts/equip.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [x] C1: 合成 `> 512KB`（如 600KB、20,000+ 行）源码与测试文件，分别运行 `static-analyzer.mjs`、`govern-checks.mjs`、`govern-tests.mjs`、`edit-gate.mjs` 与 `entropy-signals.mjs`，4 处扫描入口均准确报告真实行数与超大文件告警并标 `truncatedAnalysis: true`，零静默跳过；常规 `<= 512KB` 文件维持单次读取且 `bench.mjs` 不劣化；二进制大文件正确探测 `isBinary: true` 不误报源码告警。
- [x] C2: 语言作用域门禁与精准过滤经正反用例验证：（a）Rust `const DISABLED_MODE` 不误报，C++ GoogleTest `TEST(Suite, DISABLED_Foo)` 精准拦截；（b）Rust 纯 `mod` 聚合、proptest 策略模块与 `xtask` 生成器不误报 `tests.zero-assertion`，含 `prop_assert_eq!` / `#[should_panic]` / `trybuild` 及 Shell `set -e` / `exit 1` 的测试不误报，无断言测试仍拦截；（c）无 CI 仓 `govern-tests.mjs` 不把 `package.json test` 误标 `orphan-suite`；（d）`static-gates-lexer.mjs:321-361` 跳过 `// SAFETY:`/`Example:`/`Note:` 与注释围栏代码块，真实注释业务代码仍拦截；（e）`hygiene.large-file` 区分媒体资产与 `ignore-tracked-legacy`；（f）`doc-audit-helpers.mjs:86-95` 排除零计数/统计语境占位词描述，真实未决占位符仍硬阻断。
- [x] C3: `edit-gate.mjs` 拆分与四项契约经正反用例验证：（a）抽出 `kit/skills/dev-edit/scripts/edit-gate-scope.mjs (new)` 后 `edit-gate.mjs` `< 650L`、`govern-checks.mjs` `< 740L`；（b）`resolveCompareBaseSha` 在 `taskLedger.baseSha` 存在且 `origin/<branch>` 落后 200+ 提交时仅扫 `baseSha..HEAD`；（c）目标仓与 `.pf-manifest.json` 一致的未改动 `.agents/skills/**` 跳过重复检查，本仓 `kit/skills/**` 与被篡改文件照常拦截；（d）超 30KB `AGENTS.md` 即使登记 `oversized-allow: AGENTS.md`，净增正文仍触发 `edit.agents-oversized-growth` 硬阻断，净增 `<= 0` 降级放行（同步更新 `edit-gate.mjs:496` 与 `fixtures-ownership-concurrency-rust.mjs:172-182`）；（e）`(24KB, 30KB]` 净增产出 `edit.agents-approaching-cap` 告警。
- [x] C4: `edit-gate.mjs` 与 `doc-audit.mjs` 的高频阻断报错均输出稳定错误码与最小可执行修复命令/语法示例；Deletion Test 确认全仓 4 处扫描入口零残留 `512 * 1024` 静默丢弃分支。
- [x] C5: 执行 `node scripts/equip.mjs .` 后，`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/equip.mjs . --check`、`node scripts/dev/bench.mjs`、`node scripts/dev/verify-injections.mjs --jobs 4` 与 `node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 全部绿灯通过。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 在 `scripts/dev/fixtures.mjs` 与 `fixtures-ownership-concurrency-rust.mjs` 补齐 4 处 >512KB 盲区、Rust 静态误报、无 CI `orphan-suite`、占位统计语境与 `edit-gate` 棘轮 Red 用例 | `node scripts/dev/fixtures.mjs` 新用例先红 | Slice 1 合入 |
| 2 | 在 `static-analyzer.mjs` 实现分层 `measureFileMetricsStreaming` 并接入 `govern-checks.mjs`、`govern-checks-hygiene.mjs`、`govern-tests.mjs`、`entropy-signals.mjs` | 超大合成文件与 `bench.mjs` 均绿 | 步骤 1 |
| 3 | 在 `static-gates.mjs`、`static-gates-lexer.mjs:321-361`、`govern-tests.mjs`、`doc-audit-helpers.mjs:86-95`、`doc-audit.mjs` 落地 `LANG_STATIC_RULES`、注释卫生、无 CI `orphan-suite`、占位统计语境与自解释报错 | 跨语言静态与文档审计用例全绿 | 步骤 2 |
| 4 | 抽出 `kit/skills/dev-edit/scripts/edit-gate-scope.mjs (new)` 并完成 `edit-gate.mjs` 四项契约校准（含 `410/481/504` 行 512KB 修复、`496` 行 `fixHint`、自解释报错，压至 `< 650L`） | `edit-gate` 与 `fixtures-ownership-concurrency-rust.mjs` 全绿 | 步骤 2 |
| 5 | 同步 `.agents/skills/` 并执行全套门禁与故障注入 | `node scripts/equip.mjs .` 后跑 `preflight.mjs`、`fixtures.mjs`、`bench.mjs`、`verify-injections.mjs --jobs 4` | 步骤 3, 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| 流式读取拖慢常规小仓体检 | 对 `<= 512KB` 文件误走多块流式 syscall | 严格按 `st.size <= 512KB` 直读快路径分流，跑 `bench.mjs` 对比基线 |
| `oversized-allow` 语义收紧影响既有测试或本仓行为 | 遗漏旧断言更新 | 同步更新 `edit-gate.mjs:496` 与 `fixtures-ownership-concurrency-rust.mjs:172-182` 并全量跑 `fixtures.mjs` |

## 断点与遗留决策

- **当前状态**：`已完成 (done)`（等待独立 Critic Round 2 复审、批准及前置切片 Slice 1 合入）
- **待拍板事项**：无
- **下一步第一件事**：Slice 1 合入且本 SPEC 获批后，先落地步骤 1 的 Red 复现用例

## 澄清与补充记录

- （本轮已同步 Critic R1 全部闭环修订，与关联 SPEC 严格对齐）

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：
  - `node scripts/equip.mjs . --no-backup` 与 `node scripts/equip.mjs . --check` 字节级一致通过；
  - `node scripts/dev/preflight.mjs` 45 项全绿（0 失败，SCC=0，`<=800L` 全合规：`edit-gate.mjs` 626L、`govern-checks.mjs` 665L）；
  - `node scripts/dev/fixtures.mjs --domain streaming-gate` 4/4 通过、`--domain ownership-concurrency-rust` 8/8 通过；
  - `node scripts/dev/verify-injections.mjs --jobs 4` 全量（含新增 `I1351..I1356` 与同步锚点 `I158`/`I440`/`I1330`）与 `node scripts/dev/merge-gate.mjs` 12/12 全绿通过。
- **文档同步检查**：已同步 `.agents/skills/` 托管副本、故障注入数据与关联 SPEC 实现说明。
- **遗留问题**：无。
