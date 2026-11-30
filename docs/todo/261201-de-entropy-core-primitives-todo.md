---
kind: todo
title: 单一真相源核心原语与生态路径内核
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
task_id: de-entropy-core-primitives
planned_at: 115d6bf0e4f3d539f4b850ec9fd7b686ae826ea8
related_prd: ../prd/261201-architectural-de-entropy-prd.md
related_spec: ../specs/261201-de-entropy-core-primitives-spec.md
---

# 单一真相源核心原语与生态路径内核

## 文档信息与范围概览

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（枚举：`draft \| active \| pending \| in_review \| done \| archived \| dropped`） |
| 建单 / 更新 | `2026-12-01` / `2026-12-01` |
| 分支 / 基线 | `feat/architectural-de-entropy` @ `115d6bf` |
| 任务编号 | `de-entropy-core-primitives` |
| 负责人 / 审批 | planner-de-entropy-e13 / `false` |
| 规划态 | `autonomous`（跟随总控 PRD 拆解） |
| 关联 PRD / SPEC | `docs/prd/261201-architectural-de-entropy-prd.md` / `docs/specs/261201-de-entropy-core-primitives-spec.md` |

- **断点恢复**：接手人先核对 Frontmatter `status`/`branch`/`planned_at` 与对应分支最新提交。

## 任务范围与验证基准

- **影响路径**：`kit/skills/lib/ecosystem-registry.mjs (new)`、`kit/skills/lib/path-intent.mjs (new)`、`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/doc-graph.mjs`、`kit/skills/lib/suite-inventory.mjs`、`kit/skills/dev-plan/scripts/triage-rules.mjs`、`kit/skills/dev-plan/scripts/doc-audit.mjs`、`kit/skills/dev-plan/scripts/doc-audit-repo.mjs`、`kit/skills/dev-govern/scripts/govern-docs.mjs`、`scripts/lib/protocol.mjs`、`scripts/lib/survey-ecosystem.mjs`
- **复用既有模块**：`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/command-lex.mjs`、`kit/skills/lib/git-core.mjs`、`kit/skills/lib/cli.mjs`、`kit/skills/lib/markdown-scan.mjs`
- **本期不做**：不改流式大文件扫描与语言门禁（Slice 2）、不改协作拉取与状态机（Slice 3）、不改跨层平台/visual 瘦身（Slice 4）、不引入第三方依赖
- **门型与回滚路径**：`two-way`；出问题时反向提交并重跑 `node scripts/equip.mjs .`
- **快测命令**：`node scripts/dev/preflight.mjs`

## 验收标准与执行清单

> 每条 `C*` 与关联 SPEC 严格对齐；完成并自测通过后勾选 `[x]`。

<!-- criteria:start -->
- [ ] C1: `kit/skills/lib/ecosystem-registry.mjs (new)` 成为全仓唯一生态清单、扩展名正则与测试文件判定源；至少 12 处分散的多语言扩展名正则与 15 处以上重复测试文件判定被删除并迁移至单源调用；未知语言不猜测生态并回退 CI/文件系统实证，由 `node scripts/dev/fixtures.mjs` 正反用例验证通过。
- [ ] C2: `kit/skills/lib/path-intent.mjs (new)` 经正反双向 fixture 验证通过全部 5 项能力：（a）中英文否定句（如「仅改文档，不改外部契约」）不误判 Case 4，而转折后正向改契约（「不改旧接口，但新增公开 API」）仍判 Case 4；（b）`classpath:app.yml`、`jar:file:///a.jar!/b`、`urn:isbn:123` 不报死路径，真实坏路径仍报错；（c）monorepo 子包相对路径解析成功；（d）空仓中带 `(new)` 的嵌套新路径（如新建子目录源码）不再触发 `NEW_PATH_MISSING_PARENT`，而含 `..` 越界路径仍阻断；（e）`isPureDocPath("docs/todo")` 返回 `true`，`collectConfiguredTestEntries` 不把打包/安装/引导脚本误算为测试入口。
- [ ] C3: `scripts/lib/protocol.mjs` 彻底移除硬编码魔数 `22528`，与 `kit/skills/lib/tool-owned.mjs`、`govern-docs.mjs`、`review.mjs`、`edit-gate.mjs`、`profile.mjs` 共享同一标记词法与 `AGENTS.md` 三分度量；实测 23KB 为 `ok`、29.7KB 为 `warn`/`medium`、31KB 为 `high`（严禁低于 `warn` 的严重度反转），且正确兼容 `customized` 标记。
- [ ] C4: `kit/skills/lib/doc-graph.mjs` 零宿主名称硬编码（复用 `isNonRuntimeArtifactPath`）；`kit/skills/lib/` 中至少 15 组高频非导出重复原语完成 Deletion Test 收口，净删重复实现代码 `>= 250` 行。
- [ ] C5: 执行 `node scripts/equip.mjs .` 后，`node scripts/dev/preflight.mjs`、`node scripts/dev/fixtures.mjs`、`node scripts/equip.mjs . --check`、`node scripts/compose-agents.mjs . --check`、`node scripts/review.mjs .` 与 `node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` 全部绿灯通过。
<!-- criteria:end -->

## 执行步骤

| 步骤 | 做什么 | 怎么验 | 前置依赖 |
| --- | --- | --- | --- |
| 1 | 在 `scripts/dev/fixtures.mjs` 补齐否定语境、URI、`NEW_PATH_MISSING_PARENT`、`AGENTS.md` 严重度反转与非测试脚本 Red 用例 | `node scripts/dev/fixtures.mjs` 对应新用例先红 | 无 |
| 2 | 实现 `kit/skills/lib/ecosystem-registry.mjs (new)` 并迁移全仓生态/扩展名/测试判定消费方 | `node scripts/dev/preflight.mjs` | 步骤 1 |
| 3 | 实现 `kit/skills/lib/path-intent.mjs (new)` 并接入 `triage-rules.mjs`、`doc-audit.mjs`、`doc-audit-repo.mjs`、`suite-inventory.mjs` | `node scripts/dev/fixtures.mjs` 对应用例转绿 | 步骤 2 |
| 4 | 下沉标记解析与 `evaluateAgentsSizeStatus` 至 `kit/skills/lib/tool-owned.mjs`，移除 `protocol.mjs:297` 魔数 `22528` 并改造 `govern-docs.mjs`/`edit-gate.mjs`/`review.mjs` | `node scripts/dev/fixtures.mjs` 严重度与标记测试全绿 | 步骤 2 |
| 5 | 清理 `doc-graph.mjs:29` 宿主目录名并收口 15 组非导出公共原语，同步 `.agents/skills/` | `node scripts/equip.mjs .` 后跑 `preflight.mjs`、`fixtures.mjs`、`verify-injections.mjs --jobs 4` | 步骤 3, 4 |

## 风险与应对

| 风险 | 触发条件 | 应对方式 |
| --- | --- | --- |
| Windows 盘符路径被误判为 RFC 3986 URI | `isUriWithScheme` 正则未排除 `^[a-zA-Z]:[\\/]` | 在 `fixtures.mjs` 中加入 Windows 盘符与 POSIX 路径正反用例强制断言 |
| 收口非导出工具时破坏循环依赖约束 | 基础模块互相导入 | 运行 `node scripts/dev/preflight.mjs`（含 `scanCircularImports`）即时拦截 |

## 断点与遗留决策

- **当前状态**：`draft`（等待独立 Critic 内审与 `approve` 后启动实现）
- **待拍板事项**：无
- **下一步第一件事**：完成独立 Critique 并批准后，在隔离工作树先执行步骤 1 编写 Red 复现用例

## 澄清与补充记录

- （本轮无额外澄清补充）

## 完成后的记录

**在合并之前写完，随这次改动一起提交。**

- **实际验证命令与结果**：待实现阶段补齐
- **文档同步检查**：待实现阶段补齐
- **遗留问题**：待实现阶段补齐
