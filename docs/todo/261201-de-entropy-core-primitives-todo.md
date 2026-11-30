---
kind: todo
title: 单一真相源核心原语与生态路径内核
status: active
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
branch: feat/architectural-de-entropy
owner: planner-de-entropy-e13
plan_mode: autonomous
approved: false
done_at: null
task_id: de-entropy-core-primitives
planned_at: 115d6bf0e4f3d539f4b850ec9fd7b686ae826ea8
related_prd: ../prd/261201-architectural-de-entropy-prd.md
related_spec: ../specs/261201-de-entropy-core-primitives-spec.md
---

# 单一真相源核心原语与生态路径内核

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `active`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / 基线 | `feat/architectural-de-entropy` @ `115d6bf` |
| 任务编号 | `de-entropy-core-primitives` |
| 负责人 / 审批 | planner-de-entropy-e13 / `false` |
| 规划态 | `autonomous`（前置依赖为空，首批启动） |
| 关联 PRD / SPEC | `docs/prd/261201-architectural-de-entropy-prd.md` / `docs/specs/261201-de-entropy-core-primitives-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`planned_at` 与对应分支最新提交。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/ecosystem-registry.mjs (new)`、`kit/skills/lib/path-intent.mjs (new)`、`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/git-core.mjs`、`kit/skills/lib/cli.mjs`、`kit/skills/lib/markdown-scan.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/lib/feature-map-graph.mjs`、`kit/skills/lib/platform-http.mjs`、`kit/skills/lib/command-lex.mjs`、`kit/skills/lib/profile.mjs`、`kit/skills/lib/doc-graph.mjs`、`kit/skills/lib/suite-inventory.mjs`、`kit/skills/dev-plan/scripts/triage-rules.mjs`、`kit/skills/dev-plan/scripts/doc-audit.mjs`、`kit/skills/dev-plan/scripts/doc-audit-repo.mjs`、`kit/skills/dev-plan/scripts/doc-audit-helpers.mjs`、`kit/skills/dev-govern/scripts/govern-docs.mjs`、`scripts/lib/protocol.mjs`、`scripts/lib/survey-ecosystem.mjs`、`scripts/lib/merge3.mjs`、`scripts/lib/survey-reentry.mjs`
- **复用既有模块**：`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/command-lex.mjs`、`kit/skills/lib/git-core.mjs`、`kit/skills/lib/cli.mjs`、`kit/skills/lib/markdown-scan.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/lib/feature-map-graph.mjs`、`kit/skills/lib/platform-http.mjs`
- **本期不做**：不新建 `fs-utils.mjs`；不改流式大文件扫描与语言门禁（Slice 2）；不改拉取协作与状态机（Slice 3）；不改跨层平台/visual 瘦身（Slice 4）
- **门型与回滚路径**：`two-way`；出问题时反向提交并重跑 `node scripts/equip.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [ ] C1: `kit/skills/lib/ecosystem-registry.mjs (new)` 成为全仓唯一生态清单、扩展名正则与测试文件判定源；27 处生产文件中的跨 `>= 3` 生态且 `>= 6` 扩展名硬编码多语言大正则与 18 处测试文件重复判定全部迁空；未知语言返回 `null` 并回退 CI/文件系统实证，经 `node scripts/dev/fixtures.mjs` 正反用例验证通过。
- [ ] C2: `kit/skills/lib/path-intent.mjs (new)`（`<= 350` 行）与 `kit/skills/lib/command-lex.mjs:isTestCommandIntent` 经正反双向 fixture 验证通过全部 5 项能力：（a）中英文否定句覆盖 `doc-audit.mjs:156-170` 与 `triage-rules.mjs`（「仅改文档，不改外部契约」不误升 Case 4，「不改旧接口，但新增公开 API」仍判 Case 4）；（b）`classpath:app.yml`、`jar:file:///a.jar!/b`、`urn:isbn:123` 不报死路径，Windows 盘符与真实坏路径仍按路径校验；（c）monorepo 子包相对路径解析成功；（d）空仓带 `(new)` 嵌套路径不再报 `NEW_PATH_MISSING_PARENT`，含 `..` 路径仍阻断；（e）`isPureDocPath("docs/todo")` 返回 `true`（`triage-rules.mjs:47` 重导出兼容），`collectConfiguredTestEntries` 排除打包/安装/引导脚本。
- [ ] C3: `scripts/lib/protocol.mjs` 删除魔数 `22528`，与 `kit/skills/lib/tool-owned.mjs`、`govern-docs.mjs`、`scripts/review.mjs`、`profile.mjs` 共用标记词法与单调 `assessAgentsBudget`：`managedBytes > 24576B` 报 `critical`、`managedBytes` 处于 `[22528B, 24576B]` 报 `medium`（`docs.agents-managed-near-24kb`）、`managedBytes < 22528B` 且总字节 `> 24576B`（含 29.7KB 与 31KB）统一报 `info` 消除严重度反转且 `scripts/dev/fixtures-ownership-concurrency-rust.mjs:133` 原样通过，正确兼容 `customized` 标记。
- [ ] C4: `kit/skills/lib/doc-graph.mjs` 零宿主目录名硬编码且压至 `< 740L`；`govern-docs.mjs` 压至 `< 730L`、`doc-audit.mjs` 压至 `< 745L`；「接口 / 数据结构变更」节列出的全部 15 组具名非导出重复原语（`normRel`/`normRelPath`、`uniqStrings`、`quoteCliArg`、`parsePositiveInt`、`splitCsv`、`emitOut`、`readUtf8FileSafe`、`writeAtomic`、`countLinesFast`、`balanceInlineBackticks`、`blockOf`、`normalizeStatus`、`collectFlowFeatureIds`、`defaultSleep`、`isTextBuffer`）均并入既有底层库且不新建 `fs-utils.mjs`，净删重复代码 `>= 250` 行。
- [ ] C5: 执行 `node scripts/equip.mjs .` 后，`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/equip.mjs . --check`、`node scripts/compose-agents.mjs . --check`、`node scripts/review.mjs .` 与 `node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 全部绿灯通过。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 在 `scripts/dev/fixtures.mjs` 补齐否定语境、URI/Windows 盘符、`NEW_PATH_MISSING_PARENT`、单调 `AGENTS.md` 分级与 `isTestCommandIntent` Red 用例 | `node scripts/dev/fixtures.mjs` 新用例先红 | 无 |
| 2 | 实现 `kit/skills/lib/ecosystem-registry.mjs (new)` 并迁空全仓 27 处跨生态大正则与 18 处测试文件判定 | `node scripts/dev/preflight.mjs` | 步骤 1 |
| 3 | 实现 `kit/skills/lib/path-intent.mjs (new)`（`<= 350L`）与 `command-lex.mjs:isTestCommandIntent`，接入 `triage-rules.mjs`、`doc-audit.mjs`、`doc-audit-repo.mjs`、`doc-audit-helpers.mjs`、`suite-inventory.mjs` | `node scripts/dev/fixtures.mjs` 路径意图用例转绿 | 步骤 2 |
| 4 | 下沉标记解析与单调 `assessAgentsBudget` 至 `tool-owned.mjs`，删 `protocol.mjs:297` 魔数 `22528` 并改造 `govern-docs.mjs`/`scripts/review.mjs`/`profile.mjs` | `fixtures-ownership-concurrency-rust.mjs` 与严重度用例全绿 | 步骤 2 |
| 5 | 清理 `doc-graph.mjs:29` 宿主目录名并收口 15 组具名非导出原语至既有底层库，同步 `.agents/skills/` 并全量验真 | `node scripts/equip.mjs .` 后跑 `preflight.mjs`、`fixtures.mjs`、`verify-injections.mjs --jobs 4` | 步骤 3, 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| Windows 盘符路径被误判为 RFC 3986 URI | `isUriWithScheme` 未排除单字母盘符 | 在 `fixtures.mjs` 强制覆盖 Windows 盘符与 POSIX 路径正反断言 |
| 收口 15 组非导出原语时引入循环导入 | 底层模块间反向引用 | 跑 `node scripts/dev/preflight.mjs`（含 `scanCircularImports`）即时拦截 |

## 断点与遗留决策

- **当前状态**：`进行中`（等待独立 Critic Round 2 复审与 `approve`）
- **待拍板事项**：无
- **下一步第一件事**：完成独立 Critique 并批准后，在隔离工作树执行步骤 1 编写 Red 复现用例

## 澄清与补充记录

- （本轮已同步 Critic R1 全部闭环修订，与关联 SPEC 严格对齐）

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：待实现阶段补齐
- **文档同步检查**：待实现阶段补齐
- **遗留问题**：待实现阶段补齐
