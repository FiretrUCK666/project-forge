---
kind: prd
title: project-forge v8.0.0 全量降熵治理、多子代理会话继承、链式规则与工作台清晰化产品需求说明
status: active
created: 2026-12-12
updated: 2026-12-12
issue: null
pr: null
owner: architect-v8
plan_mode: autonomous
related_spec: docs/specs/261212-v8-wave13-governance-deentropy.md
related_todo: docs/todo/261212-v8-wave13-governance-todo.md
multi_spec: false
archive_policy: manual
---

# project-forge v8.0.0 Wave 13 — 全量降熵治理与确定性闭环（PRD）

## 1. 产品定位与本轮解决的核心问题

Wave 13 在保持 `project-forge v8.0.0` 四公理架构、12 张 SQLite 表与 5 个静态 MCP 工具字节冻结的前提下，集中根治前期快速迭代积累的结构熵增与真实长链路缺口：

1. **代码熵增与机制同步漂移**：核心包已逼近 `16,818 / 17,000L`（工作台仅余 `88L`），存在死代码、`NON_EXECUTABLE_STUBS` 补丁、重复能力清单与 6 处既有前端/网关漂移缺陷；且静态门禁 Gate A–I 对「机制删除或重命名」缺乏双向集合相等校验。
2. **主代理与子代理会话/角色割裂**：同一工作区由主代理派发不同 `sessionID` 子代理执行时，当前单标量 `runs.session_key` 会误建空 `run_2`、触发 `PF_E_AMBIGUOUS_SESSION` 阻塞、丢弃 `guard/post-tool` 观测事实，且 `pf guard` 默认把 `coordinator`/`reviewer` 当 `implementer` 放行写盘。
3. **链式规则（`Skill -> Doc -> Check`）与状态过期缺失**：`require_check` 缺少生命周期阶段划分导致在编辑前死锁或在 `git commit`/`git push`/`stop` 逃逸；`evaluateRules` 未校准 epoch 导致旧检查凭证在后续 Host `Edit` 后依然永生；Skill 内部引用的文档（`skill://`）与前置检查（`requiresDocs`/`requiresChecks`）未自动展开和交付。
4. **极薄提示词冷启动绕过与压缩后Token/失忆张力**：已挂载仓库无 `run` 且无显式规则时可直接写盘收工；反复 `pf_orient` 内联文档造成 2x–3x token 膨胀，而简单跳过又会在上下文压缩后引发模型失忆；`pf_artifact` 允许 1 字节读取即签发完整阅读凭证。
5. **工作台信息架构混乱与交互断链**：`#builder` 单页堆砌 5 套重工具、`#templates` 混放项目配置与 WebAuthn、`#run` 无启动/晋升/探针入口且审批卡片丢失真实 `machineTruth` 字段。用户无法直觉完成「绑定目录 -> 配置链式规则 -> 实测钩子 -> 发起/晋升运行 -> 拍板审批」闭环。

---

## 2. 四公理延续与本轮架构原则

1. **零正则、零依赖、单库 12 表、5 工具静态冻结**：严禁新增第三方 npm 依赖、严禁在 `src/` 使用任何 `RegExp`、严禁增加第 13 张 SQLite 表、严禁改动 `STATIC_TOOLS` 数量与 `tools/list` 冻结契约。
2. **先删后建（Deletion-First）**：先清除死代码、失效 stub、重复元数据与冗余因果投影（释放 `~512L` 核心空间），再以最小增量落地新机制。
3. **结构真相自内核、视图语义留 UI**：`src/kernel/graph.mjs` 与 `src/kernel/rules.mjs` 及 `src/capabilities/*/index.mjs` 仅声明结构化 Schema 与能力元数据，`src/workbench/` 通过 `GET /api/manifest` 动态生成控件与双向审计校验，增删改任何机制即刻在工作台与门禁同步反映。
4. **严格隔离历史运行时**：绝对只读对待本地 `~/.project-forge/runtimes/7.0.0/` 与 Git Tag `v7.0.0`；禁止任何测试或脚本触碰既有 v7 技能与全局运行态。

---

## 3. 明确非目标（Non-Goals）

| 非目标项 | 工程边界说明 |
| --- | --- |
| **不修改 `runtimes/7.0.0/` 与 `v7.0.0`** | 既有 v7 运行时目录与标签保持原封不动，Wave 13 不迁移也不改写 v7 技能包。 |
| **不新增第 13 张 SQLite 表** | 多会话角色绑定复用 `runs.frozen_snapshot_json.sessionBindings`（与既有单写入者 SQLite 契约一致），保持 12 表门禁 Gate D 零漂移。 |
| **不引入宿主名称适配器列表** | 继续仅支持公开双 Hook 协议与通用负载归一化，不在内核硬编码宿主品牌名清单。 |
| **不做独立重量级前端框架或通用 `schema-form` 过度抽象** | UI 保持零构建原生 ESM；仅对高级节点字段和规则枚举使用轻量循环，核心主控件保持可读性与 `<4,350L` 上限。 |
| **不改变单人单会话测试流程的默认易用性** | 仅在工作流/节点声明角色分离或活跃多会话存在时锁定 `coordinator` 写权限，兼容已有单会话 `integrate` 工作流回归。 |

---

## 4. 精确代码量预算（Hard LOC Budgets）

| 模块层 | 治理前基线 | Wave 13 目标体量 | 硬上限（Ceiling） |
| --- | ---: | ---: | ---: |
| `bin/pf.mjs` + `src/cli/` | `573` | `~580L` | **`<= 800L`** |
| `src/kernel/` | `5,265` | `~5,380L` | **`<= 5,500L`** |
| `src/capabilities/` | `5,765` | `~5,580L` | **`<= 6,500L`** |
| `src/workbench/` | `4,412` | `~4,180L` | **`<= 4,500L`** |
| `src/guard/` + `src/defaults/` | `803` | `~890L` | **`<= 1,000L`** |
| **核心总计（`bin + src`）** | **`16,818`** | **`~16,610L`** | **`<= 17,000L`** |

单文件红线：`<= 650L`（重点压缩 `src/kernel/store.mjs`、`src/kernel/rules.mjs`、`src/kernel/run-engine.mjs` 与 `src/workbench/ui/app.js` 留出安全余量）。

---

## 5. 诚实确定性边界

1. **Hooks 覆盖宿主（Tier-1 `hook_guard` / `sandbox_lock`）**：可在已挂载且存在执行器拦截的前提下，确定性阻断未 `pf_orient` 的冷启动写盘与危险 Git 操作、阻断多会话串台与角色越权写、阻断 `skill -> doc -> check` 未闭环前的编辑/提交/停止、阻断 1 字节敷衍读证与源码修改后的过期 `check` 复用。
2. **仅 MCP 无 Hooks 宿主（`mcp_advisory`）**：可通过 `pf_orient`、`pf_run`、`pf_artifact` 与多会话绑定实现内核态拦截，但无法拦截宿主绕开 `pf_run` 发起的原生文件写或无沙盒 arbitrary Shell 子进程。
3. **语义理解边界**：内核确定性保证「交付与字节覆盖实证、独立会话盲审、可执行检查退出码 0」，不宣称验证 LLM 对自然语言文档的主观理解深度。

---

## 6. 分阶段推进图（Phase A -> Phase E）

```text
Phase A (先删后建去熵 + 6 项漂移修复): 释放 ~450-510L 核心预算
  -> Phase B (子代理会话角色绑定 + 链式 Skill/Doc/Check + 冷启动与压缩韧性): 根治底层确定性闭环
  -> Phase C (4 视图工作台与 Manifest 双向驱动重构): #run / #rules / #flows / #workspace
  -> Phase D (Gate J-M 反漂移门禁 + Wave 13 形式/红队测试): 双向集合校验 + 76+10 绿灯
  -> Phase E (独立双门审查 + OpenCode 极限压测与盲测 M1-M5 + 清理合入): 实跑实证
```

---

## 7. 可度量验收标准（C1–C8）

| 编号 | 验收维度 | 量化硬指标 |
| --- | --- | --- |
| **C1** | 降熵与预算控制 | `node eval/audit-v8.mjs`（含新增 Gate J–M）`0` 违例；`TOTAL CORE <= 17,000L`、`workbench <= 4,500L`、`kernel <= 5,500L`、单文件 `<= 650L`、0 正则、0 npm 依赖、0 emoji。 |
| **C2** | 主代理 -> 子代理治理 | 单 Run 多会话角色绑定不派生幽灵 run、`0` 次 `PF_E_AMBIGUOUS_SESSION`、`guard/post-tool` 不丢事实、`reviewer` 全程只读、启用 `requireDistinctSession` / 角色隔离时 `coordinator` 禁写且空 `sessionKey` 无法绕过 SoD。 |
| **C3** | 链式规则与 `skill://` 交付 | `RULE_PHASES` 消除 `require_check` 编辑死锁并在 `git commit/push` 与 `stop` 强制校验；`evalRules` 在编辑后失效旧 `check` 凭证；`skill://` 路径经 `realpath` 严禁越界并自动展开 `requiresDocs`/`requiresChecks` 到 `derivedRules`。 |
| **C4** | 极薄提示词与压缩韧性 | 已挂接仓冷启动直写或 mutating git 必拦（`PF_E_RUN_NOT_ORIENTED`）而只读探查放行；高频同会话 `pf_orient` 返回紧凑召回存根，长间隔/压缩/回退/子代理自动恢复完整内联；`pf_artifact` 拒绝 1 字节和空搜索凭证，支持 `#full` 全读后缀。 |
| **C5** | 4 视图清晰工作台 | `#run` 支持直接启动/晋升与真实 6 类中断机器真相；`#rules` 含「技能->文档->检查」链式向导；`#flows` 无损编辑高级节点字段与实时预检；`#workspace` 支持配置导出、4 类资产导入、钩子探针与 `authorities` 吊销；真实浏览器无控制台报错。 |
| **C6** | 反漂移永久门禁与文档同步 | Gate J–M 机械校验 SQLite CHECK 枚举、出厂图引用完整性、MCP/Manifest/UI 双向集合增删一致性（增改删任一漏同步即失败）；`docs/TDD.md` 全文改为中文且沿用早期目录/图表/表格结构（不写死版本号或脆性计数），同步更新 `README.md`、`README.en.md`、`AGENTS.md`。 |
| **C7** | 本地全量验证 | `npm test`（含新增 Wave 13 套件）、`npm run test:ablation`、`npm pack --dry-run`（`< 1MB`）全部通过。 |
| **C8** | 极限真实压测与保护边界 | Live OpenCode `M1..M5`（极薄提示词多文件仓 + Token 开销统计、主子代理委派、4 环链式防分心、长上下文 `session.compact` 无提示恢复、复杂仓动态刷规则+回退+停滞熔断）全部通过且规则违规 `= 0`；`runtimes/7.0.0/` 与 `v7.0.0` 零改动；OpenCode DB 清理完好。 |
