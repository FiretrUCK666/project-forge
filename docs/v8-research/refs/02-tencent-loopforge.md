# 外部参考拆解 02：`Tencent/LoopForge`

> **TL;DR（核心结论）**
> 1. **体量与栈**：Go 1.26 后端 + MySQL 8.4 + Docker 沙盒 + 双前端（vanilla JS 设计器 + React 聊天台），共 **~4,841 个文件**；另含一套早期本地模式 `local/`（511 文件，Python 状态机 + 7 宿主适配）。
> 2. **行业铁证（极其关键）**：腾讯已**官方宣布弃用（Sunset）本地多 Skill 模式 `local/`**——原因和 `project-forge v7` 完全一致：维护多宿主本地文件组合爆炸，且靠本地 `SKILL.md` 提醒 AI 调脚本无法从物理上拦截跳步。
> 3. **五大硬核设计值得吸收**：强制一次性交卷 MCP（`submit_gate_result` + 漏交自动续接会话）、三层防死循环刹车（内层自修 → 节点重试 → 严格祖先返工 + 超限退化人审）、对话工作区直接挂载到失败 LOOP 排错、原生编译各 CLI 子代理格式 + 私有 `HOME` 隔离、以及基于历史回放和 50% 灰度的 RSI 资产自进化飞轮。
> 4. **四大短板必须超越**：基础设施极重（硬依赖 MySQL + Docker + 宿主机 `docker.sock` root 权限）、静态冻结 DAG 无法应对老仓运行期动态变化且返工不回滚脏文件、对代码库本身完全是“瞎的”（无符号图/架构边界/功能地图）、外部 MCP/Skill 组合受限于硬编码白名单与聊天禁 stdio MCP。
> 5. **对照补充**：`rexleimo/LoopForge`（Rust 单二进制）与 `nano-harness/nano-symphony`（TS/SQLite/MCP）展示了无 Docker/MySQL 轻量化路径的巨大空间。

---

## 1. 仓库地图、技术栈与部署形态

基于 `Tencent/LoopForge` `main`（v0.4.5，`146f241af1de`，MIT 协议；Go 模块保留原内部名 `agentflow`）。

### 核心目录分布

| 路径 | 文件数 | 核心职责 |
| --- | ---: | --- |
| `cmd/agentflow/` | 6 | 控制面与执行器主程序（支持 `api` / `worker` 分离部署与优雅排空） |
| `cmd/agentflow-runner/` | 2 | 远程/个人执行机守护进程（主动出站 HTTPS 长轮询，保留本机 CLI 登录态） |
| `cmd/agentflow-mcp/` | 1 | 公开平台 MCP 服务（暴露 `internal/application/operations.go` 中 117 个平台操作） |
| `cmd/agentflow-gate-mcp/` | 1 | 注入每个 agent 节点的极简 stdio MCP（仅暴露 `submit_gate_result`） |
| `internal/domain/` | 138 | 纯领域结构体与校验器（`workflow.go`, `agent.go`, `run.go`, `workflow_graph.go`, `workflow_reject.go`, `approvers.go`, `evolution.go`） |
| `internal/engine/` | 185 | DAG 调度器、租约/代际写栅栏、并行分支、条件路由、返工重试、子 LOOP 嵌套、工作区快照、RSI 回放与灰度 |
| `internal/runtime/` | 270 | 10 家编码 CLI 执行器适配、Docker/Native 沙盒、Hook 编译器、浏览器 CDP 代理、Git 凭据/SSH 中继、工作区乐观锁编辑 |
| `internal/runner/` | 76 | `agentflow-runner` 守护端：任务租约、签出缓存、沙盒复用、产物传输、预览隧道 |
| `internal/httpapi/` | 609 | Gin 接口层 + Main Bot 聊天控制面（`assistant*.go`, `assistant_subagents.go`, `assistant_proposals.go`, `assistant_approval.go`） |
| `internal/repo/` | 281 | GORM 仓储层（生产 MySQL 8.4 / 单测 SQLite），含分桶准入锁（`run_admission.go`） |
| `internal/evolution/` | 18 | **RSI（递归自进化）**引擎：轨迹诊断、按优先级优化提示词/规则、隔离回放、50% 灰度评分 |
| `web/` | 1,144 | 嵌入式（`go:embed`）vanilla-JS 管理台、LOOP 拖拽设计器（`flows.js` 145KB）、审批箱、Monaco 与内嵌 VS Code Web |
| `chatbot/` | 228 | React + Vite 对话工作台（`SopRunPanel.jsx`, `AgentBrowser.jsx`, `SubagentSession.jsx`） |
| `migrations/` | 73 | 56 份手工编号 SQL 迁移 + 内置公共 LOOP/角色种子 |
| `local/` | 511 | **LoopForge Local（`loopforge-cli`）**——Classic 与 Portable 本地工作流（**已官方弃用/计划日落**） |

### 两种部署模式
1. **自托管平台（当前唯一主推）**：`mysql:8.4` + 主容器（挂载宿主机 `/var/run/docker.sock` 与共享宿主机路径 `LOOPFORGE_DATA_DIR`）+ 可选开发者本机 `agentflow-runner` 守护进程。
2. **本地工作流模式（`local/`，已宣布日落）**：无需 Docker/服务器，通过 npm 包装零依赖 Python 3.8+ 状态机安装到目标仓库；新用户被明确引导改为通过 MCP（`/mcp`）连接自托管平台。

---

## 2. 核心 LOOP 抽象与 DSL（`internal/domain/workflow.go`）

每个 **LOOP**（内部名 `WorkflowDefinition`）是一个版本化、项目级（或只读通用模板）的有向无环图，运行启动时冻结为 `Run.WorkflowSnapshot`，确保后续编辑不影响在途任务。

### 5 类节点（`WorkflowNode.Type`）

| 节点类型 | 关键配置字段 | 执行行为 |
| --- | --- | --- |
| **`agent`** | `AgentID`（绑定角色）、`ExecutorID`、`NodePrompt`、`KnowledgeRefs`、`ArtifactOutputs`、`MaxAttempts`、`MaxReworks`、`RejectTo`、`OnFailure`、`RetryStrategy` | 调起编码 CLI；必须调用 `submit_gate_result` 交卷，验产物契约，再跑角色 `VerificationGate` 及可选的 `AgentLoopPolicy` 内层自修循环 |
| **`script`** | `ScriptLanguage`（`shell`/`python`）、`Script`、`CredentialEnv`、`ExecutionScope`、`RunOnWorkspaceRebuild`、`ArtifactOutputs`、`RejectTo` | 无模型直接运行确定性脚本；若下游有 `route` 条件边则注入 `LOOPFORGE_ROUTE_FILE` 写路由决策；`RunOnWorkspaceRebuild` 在快照恢复时重放环境准备脚本 |
| **`approval`** | `TaskPrompt`、`Approvers{UserIDs, Roles}`、`RejectTo`、`MaxReworks` | 停在 `waiting_approval`；人类可批准（附 `humanContext` 生成 `decision.md`）、重跑或打回上游祖先节点 |
| **`sop`**（子 LOOP） | `SOPWorkflowID`、`ArtifactOutputs`、`RejectTo` | 派生共享同一 `WorkspaceRunID` 的子 Run（防环 + 最大嵌套深度 6），回收非过期产物回传父流程 |
| **Preview Build** | `WorkflowDefinition.Preview` | 静态前端构建预览节点；无前端仓库自动跳过 |

### 拓扑、分支路由、并发与回环
- **前向严格 DAG + 显式祖先回环**：`Edges` 严禁成环（Kahn 拓扑排序拦截）；所有打回循环通过节点属性 `RejectTo` 声明，且强制校验 `RejectTo` 必须是**严格祖先节点**（`ValidateWorkflowRejectTargets`）。
- **声明式条件路由（刻意不做表达式语言）**：
  1. `type: "route"`：匹配 `submit_gate_result(route=...)` 或脚本写入的路由标签；支持多边同时命中扇出；
  2. `type: "artifact"`：按 RFC-6901 JSON Pointer（如 `/size`）提取当前尝试产出的 JSON 产物字段并做标量等值匹配；
  3. 必配 `DefaultTarget` 兜底，无匹配且无默认边直接判定节点失败；且对依赖 JSON 产物的 agent 节点冻结角色定义指纹（`routingRoleFingerprint`），防止运行中改角色漂移。
- **并发与汇合（`JoinRule`）**：`readyNodes()` 将所有前置就绪节点并发拉起为独立 goroutine，共享工作区并仅用细粒度键锁隔离 `(run, node)` 与 `(workspaceOwner, agentID)`；汇合支持 `all_success`（任一上游跳过则级联跳过）与 `none_failed_min_one_success`（条件分支汇合）。
- **角色（`AgentDefinition`）**：一等可复用实体，绑定 `Prompt`、`ExecutorID/Model/Effort`、`Rules`、`Skills`、`MCPServers`、原生编译的 `Hooks`（`SessionStart`/`PreToolUse`/`PostToolUse`/`Stop`）、`AgentLoopPolicy`（内层自修）、`VerificationGate`（`command`/`manual`/`mr`）和 `ArtifactOutputs`（尝试级不可变产物，返工/重试后旧版本标 `Stale: true` 隔离）。

---

## 3. 确定性控制流与外部门禁（如何管住 AI）

### 3.1 强制一次性交卷 MCP（`agentflow-gate-mcp`）
- 每个 agent 节点独享一个 stdio MCP 进程，仅暴露一个严格 Schema（`additionalProperties: false`）工具 `submit_gate_result`：`decision ∈ {pass, rework, fail, human}`、必填 `reason`、`summary`、`findings[]`、可选 `route`。
- **原子单次写入**：以 `O_WRONLY | O_CREATE | O_EXCL` 打开结果文件，二次调用直接拒绝。
- **漏交恢复机制（`node_execute.go:1280-1325`）**：若 CLI 退出未调用交卷工具，引擎绝不采信聊天文本，而是**续接同一个 CLI session ID** 要求它只做交卷；仍缺失则退化为 `waiting_approval` 交人处理，绝不静默通过。

### 3.2 外层脚本门禁与 MR 独立核验
- 交卷 `pass` 后依次过：必填产物存在性校验 → `Mode: "command"` 沙盒命令退出码校验（`gate_bind.go` 自动加固 grep 锚点、排除声明产物防 `git diff --quiet` 误伤）→ `Mode: "mr"` 独立查 Git refs 与平台 API 核实分支确实已推、PR 确实已建。

### 3.3 三层防死循环刹车 + 租约写栅栏
1. **内层自修循环（`AgentLoopPolicy.MaxIterations`）**：同一次尝试、同一工作区内，门禁失败把报错注入 `loopFeedback` 让 AI 自修；耗尽后 `onExhausted: "human"` 停在人工门前。
2. **节点重试（`MaxAttempts`）**：仅重试基础设施/瞬时失败，明确**不自动重试** `ErrMaxTurns`、门禁失败、主动 `rework` 或产物提交失败（防止重复副作用）。
3. **上游返工（`RejectTo` + `MaxReworks`）**：`Engine.Reject` 计算需重置的子孙集合，取消并行兄弟 goroutine 与活跃子 LOOP，累加 `ReworkCount`；**一旦 `ReworkCount >= MaxReworks`，引擎主动刹车并停在 `waiting_approval`（“返工预算耗尽，等待人工决策”）**，防止烧光 Token 或死循环。
4. **多 Worker 租约与代际写栅栏（`Generation`）**：所有状态落库在 MySQL 事务内校验 `r.Generation == generation` 与节点态，防止过期并行分支或被抢占 Worker 写脏状态。

### 3.4 分桶准入限流与受控人工逃生舱
- **FIFO 队列刹车（`run_admission.go`）**：按 `platform` / `runner:<id>` 分桶限并发，排队中禁止后来者插队；运行/等待/未清理失败任务都占槽防磁盘打爆。
- **人工四项外科操作**：批准（Approve）、打回上游（Reject）、从节点重跑（Retry，可唤醒历史快照并保留上游产物）、以及**脚本节点人工放行逃生舱（Manual Pass）**——专门应对因外部环境抽风失败的硬脚本节点（但若该脚本承担未决条件路由则禁放行）。

---

## 4. Main Bot + 动态到可复用闭环 + 多 CLI 编排

1. **双阶段 Main Bot**：默认处于纯控制面聊天模式（禁用本地 shell/写文件，仅接会话 MCP 暴露 117 个平台读写操作）；需要动代码时按需调用 `workbench_workspace_open`，且支持传 `workspaceRunId` **直接挂载到某个正在跑或卡住的 LOOP 沙盒里原地排错**，改完再调用 `runs_retry`/`runs_resume` 继续跑。
2. **三档权限与交棒提案**：写操作支持 `confirm`（先出带依赖预检的草稿卡片让人点确认）、`assisted`（独立规则/AI 审核自动批干净操作）、`auto`（有警告仍降级卡片）；主控建议转交 LOOP 时必须提交带过期时间戳的 `assistantProposal`。
3. **原生子代理编译（`assistant_subagents.go`）**：聊天 `@` 角色时不手写套壳循环，而是把 Role 编译为目标 CLI 的**原生子代理文件**（Claude/OpenCode/CodeBuddy 的 frontmatter Markdown 或 Codex 的 TOML），同时显式禁用 Main Bot 专属控制工具防子代理越权。
4. **10 家编码 CLI 中立适配**：一等适配 `claude-code`/`codebuddy`/`codex`，统一 `agentCLIProvider` 适配 `opencode`/`cursor`/`agy`/`kimi`/`pi`/`dsh`/`zcode`；按 `(provider, agent)` 建独立私有 `HOME`、绕开 Linux 128KiB `E2BIG` 命令行长度限制（改走 stdin/文件）、按发言人逐轮注入最小范围 `GIT_ASKPASS` 或临时内存 `ssh-agent`。
5. **RSI 资产自进化（`internal/evolution/`）**：监控轨迹异常（重复步骤、工具死循环、失败）→ 批量攒够 N 次运行 → 按 `P1>P2>P3>P4` 目标优化瓶颈角色提示词/规则 → **隔离历史回放验收 → 50% 灰度 A/B 对比** → 达标才发布不可变 `asset_versions`。

---

## 5. 本地工作流模式（`local/`）拆解与弃用复盘

尽管官方已标明 `local/` 计划日落，其内部的 **Portable Edition（`local/skills/devflow/`）** 对我们极有参照价值：
- **单源便携技能 + 零依赖 Python 状态机（`workflow_state.py`, 57KB）**：不依赖 Docker/守护进程；按复杂度走 `small`（`SOLO->SUMMARY`，超 3 文件/单模块自动 `--result overflow` 升级 `medium`）或 `medium/large`（7 阶段）；用 `build_stage_prompt.py` + `rule_registry.py` 按技术栈动态拼装精简上下文；用基线 SHA 校验产物模板不能原样交差；把全部逻辑角色只映射到宿主的 **2 种通用子代理类型（`stage-executor`, `research-helper`）**，避免为每家宿主重复造角色目录。
- **Classic 版的巧妙 Hook（`devflow-auto-dispatch.py`）**：利用 `PreToolUse` Hook 拦截子代理回报消息，对确定性下一棒直接重写 `recipient` 转发给下个角色，省掉主控中转轮次，只在失败或人工门时回主控。
- **为什么最终仍被弃用**：
  1. 同时维持 Classic（4 宿主生成树）+ Portable（7 宿主适配）+ Go 平台三套体系，宿主一更新就维护崩盘；
  2. **软约束本质无解**：本地助手仍可忘记调用 `workflow_state.py` 或绕过 `SKILL.md`，无法达到平台侧外部进程+`submit_gate_result` 的刚性保障。

---

## 6. Web 工作台与人机共编能力

- **可视化 LOOP 设计器（`web/app/flows.js`）**：拖拽编排 5 类节点、自动排版、撤销/重做、分支汇合校验告警、审批人配置、不可变版本修订对比与一键回滚。
- **统一审批箱（`approvals.js`）**：跨项目汇聚所有 `waiting_approval` 任务，直连上游产物预览，区分 `turnsExhausted` 与普通审批，支持超时提醒。
- **人机无停机共编工作区（`workspace_edit.go` + 内嵌 VS Code Web / Monaco / PTY 终端）**：人类可在浏览器直接编辑 AI 正在跑的工作区，后端基于 Go 1.24+ `os.Root` + **`expectedSha256` 乐观锁** + 原子替换防并发覆盖、防符号链接逃逸与大文件/二进制误写；并配 CDP 侧车浏览器实现页面元素点选注入对话。

---

## 7. 总结：对我们的核心优势、短板与对照启示

### 必须吸收的 6 大亮点
1. `submit_gate_result` 一次性原子交卷 MCP + 漏交自动续接会话。
2. 三层有界防死循环刹车（内层自修 / 尝试重试 / 严格祖先返工 + 超限退化人工门）。
3. 聊天控制面按需挂载失败工作流沙盒排错 + 动态经验一键沉淀为可复用模板。
4. 脚本节点受控 `Manual Pass` 逃生舱 + 乐观锁人机实时共编。
5. 私有 `HOME` 与最小作用域凭据中继的多 CLI 隔离方案。
6. 轨迹诊断 → 历史回放 → 灰度对比的 RSI 规则进化闭环。

### 必须彻底规避与超越的 6 大短板
1. **重型基础设施悬崖**：硬依赖 MySQL 8.4 + Docker + `/var/run/docker.sock`（宿主机 root 风险），无法轻量融入普通团队与受限传统企业项目。
2. **静态冻结 DAG**：无法在运行期根据老代码库新发现的耦合自适应生长子流程；条件路由返工时不回滚先前分支写脏的文件。
3. **代码库本体盲区**：完全没有符号图、导入依赖图、架构红线（`arch-rules`）、功能地图或因果影响分析，只靠平铺 Markdown 传递上下文。
4. **棕地老仓与多仓摩擦**：默认假设标准单一容器镜像与 8 步绿地流程，多语言大仓需重度定制 Dockerfile；多仓脚本路由直接拒不支持。
5. **外部 MCP/Skill 生态受限**：聊天模式直接禁止角色级本地 stdio MCP，外部工具被硬编码白名单卡死，无法自由组合任意插件与自定义 Skill。
6. **历史包袱与重前端**：4,841 个文件、1,144 文件 vanilla-JS + 228 文件 React 双前端、73 份手工 SQL 迁移。

### 轻量对照备注
- **`rexleimo/LoopForge`（Rust 单二进制）**：用单文件二进制 + `features.json`/`init.sh` 进度契约服务个人长程任务。
- **`nano-harness/nano-symphony`（TS/Bun）**：将单代理执行壳与 SQLite + 隔离工作区 + MCP 回调 + Web 控制台的轻调度环清晰解耦，是 Wave 2 重点拆解目标。
