# 外部参考拆解 03：`nano-symphony`、`openai/symphony` 与极简本地持久化执行

> **TL;DR（核心结论）**
> 1. **`nano-symphony` 站在最佳中间带**：单进程 Bun + TypeScript + 单文件 SQLite（11 张表，后端仅 63 文件 / ~9,500 行，零 Docker / 零 MySQL）+ 嵌入式 Web 看板，证明无需重型集群也能做到多任务并发、隔离工作区、崩溃恢复和人类审批门。
> 2. **六大高价值模式直接吸收**：3 档退出契约与反幻觉交叉校验（自报成功但退出码非零硬拒）、报错指纹归一化与同因短路熔断（`normalizeBlockerString`）、32MB 头 + 1MB 尾环形日志缓冲与切片读产物（`head`/`tail`/`search`）、审批前符号预演（Dry-Run）、`openai/symphony` 的“先对账后派发”机制与单工作板（Workpad）更新、以及 4KB 跨轮草稿本。
> 3. **源码级抓出的 5 个必须避开的坑**：
>    - 绝不用 `node:vm` 执行 AI 生成的 JS 编排脚本（`constructor.constructor('return process')()` 可秒级逃逸）——必须用**声明式 JSON/YAML 图数据**；
>    - 绝不在活协程里每 2 秒轮询等人工审批（占内存且狂刷日志）——必须用**无锁 `awaiting_human` 中断**，释放槽位和进程，支持跨重启恢复；
>    - 每次写状态必须带**单调递增 `claim_epoch` 栅栏令牌**（`nano-symphony` ADR 003 承认漏做，导致僵尸旧 Worker 晚到覆盖新任务）；
>    - 工作区互斥必须先 `realpathSync` 归一防符号链接绕过；
>    - 绝不硬编码 `sh -c`/`pkill`（会直接破坏 Windows 原生运行）。
> 4. **零依赖本地持久化的最佳存储形态**：抽象极薄 `RunStore` 接口——Node 18+ 默认走**只追加 `events.jsonl` WAL + 原子 `state.json` 投影**，Node 22.13+/24+ 可无缝启用内置 **`node:sqlite`（WAL 模式，依然零第三方 npm 依赖）**。

---

## 1. `nano-harness/nano-symphony`（v0.9.6）源码级拆解

### 1.1 架构体量与技术栈
- **定位**：位于 `nano-ontology`（极小策略核，不懂代码库）与 `Tencent/LoopForge`（重型 Docker+MySQL 4,841 文件）之间的单机轻量化控制面。
- **代码体量**：后端 `src/` 仅 **63 个 TS/SQL 文件（~312 KB / ~9,500 行）**；前端 `frontend/src/`（SolidJS + Vite）21 个文件（~223 KB）；仅 8 个轻量运行依赖（`hono`, `zod`, `gray-matter`, `liquidjs`, `chokidar`, `nanoid`, `pino` 等），**零 Docker、零外部数据库服务**。
- **核心模块分布**：
  - `src/db/`（15 文件）：`schema.sql` 11 张规范化表 + 预编译语句追踪器；
  - `src/orchestrator/`（9 文件）：自适应 Tick 循环、并发信号量、工作区互斥、`worker.ts`（退出契约、重试、熔断、硬预算）；
  - `src/plan-runtime/`（5 文件）：`node:vm` 计划执行器、符号 Dry-Run、JSONL 重放日志；
  - `src/mcp/`（4 文件）：Streamable HTTP `/mcp`（12 个 Zod 工具 + 每次尝试独立 UUID 令牌）；
  - `src/spawner/`（8 文件）：进程树查杀、心跳超时、32MB 头 + 1MB 尾 stdout 环形缓冲、`nano-agent` / `claude-code` 适配器；
  - `src/http/`（16 文件）：Hono REST + SSE 实时事件/日志流 + 常量时间 `API_TOKEN` 校验。

### 1.2 单文件 SQLite 核心设计（11 张表）
- 核心表：`issues`、`issue_labels`、`issue_blockers`（冗余存 `blocker_state` 方便纯 SQL 过滤被阻塞任务）、**`symphony_runs`（每任务单写者互斥行，存 `next_attempt`/`last_state`/`agent_pid`/`heartbeat_at`/Token 计量）**、`symphony_events`（只追加审计流，MCP 载荷限 64KB）、`symphony_artifacts`（`mcp` 与 `git_diff` 产物）、`plan_runs` & `plan_run_nodes`、`llm_calls`、`issue_results`（按 `expected_schema` 严格校验的输出）、`issue_metrics`。
- **原子单写者认领（`tracker-runs.ts:13-20`）**：`INSERT ... ON CONFLICT(issue_uuid) DO UPDATE ... WHERE last_state IN ('released', 'retry_queued')`，二次触发或竞争进程拿到的 `changes === 0`。
- **状态漂移防重复派发**：`WAIT_STATES`（`done`, `cancelled`, `backlog`, `plan_review`, `awaiting_plan`, `blocked`）自动排除出调度队列；已释放任务只有当 `issues.state !== last_issue_state` 才会重新入队。

### 1.3 工作区隔离、CLI 优先传输与反幻觉退出契约
- **双模工作区**：受管模式（`${WORKSPACE_ROOT}/${id}` 自动 `git init --allow-empty` 以支持统一 diff，结束后清理）与外部自带模式（BYO，绝不 `git init` 也绝不误删）；同一调度事务内检查活跃工作区路径互斥；生命周期钩子（`after_create`/`before_run`/`after_run`/`before_remove`）走严格 `HOOK_ENV_ALLOWLIST` 剥离控制面秘钥；拉起 `nano-agent` 时启用 Linux `bwrap` / macOS `sandbox-exec` 原生 OS 沙盒。
- **反常识细节——默认 `transport: "cli"` 而非 MCP**：v0.9.6 刻意将默认模式设为 `cli`（删除 `.mcp.json`、清空 MCP 环境变量，仅写 `0o600` `.symphony/env` 让全局 CLI 向上查找），**避免把 12 个 MCP 工具 Schema 塞爆每个 Agent 的上下文窗口**；同时按需支持 Streamable HTTP MCP。
- **省上下文三件套**：4KB `scratchpad` 跨轮备忘、`get_artifact(mode: full | head | tail | search)` 切片读产物、压缩版 `AgentResultSummary`（完整轨迹留盘不进上下文）。
- **三档退出契约与四重自保护栏（`worker.ts`）**：
  1. **反幻觉交叉校验**：无论 AI 通过 stdout 还是 MCP `session_completed` 宣称 `status: "success"`，只要进程 `exitCode !== 0`，立刻拒收（`semantics_override_rejected`）并降级重试；
  2. **同因短路熔断**：`normalizeBlockerString()` 剥离时间戳/PID/端口/`/tmp/*` 噪音，连续两轮命中相同报错指纹立刻跳 `blocked` 停烧 Token；
  3. **连续重试熔断器 + 硬 Token/美元预算**：预算超限在提交 `done` 前强制中止；
  4. **强制计划守卫**：`require_plan === true` 却未触发过 `plan_run_spawned` 时强制拦截 `success`。

### 1.4 计划运行（Plan Run）与崩溃恢复亮点及隐患
- **亮点**：提交多步编排后先跑**符号 Dry-Run**（按 JSON Schema 合成桩数据，提前算出阶段、子任务数与人工卡点供人类预览审批）；每个已完成子任务记入 `journal.jsonl`，服务崩溃重启后按 key 命中缓存跳过已完成步骤；`spawn_plan_run_and_handoff` 挂起父任务进 `awaiting_plan` 并立刻释放并发槽位，子图跑完再唤醒父任务并注入历史摘要；启动恢复时读取持久化的 `agent_pid` 清理崩溃遗留孤儿进程。
- **源码实测的 5 个真实漏洞（v8 必须避开）**：
  1. **缺 `claim_epoch` 栅栏令牌**（`docs/adr/003` 自认漏洞）：超时释放后的旧 Worker 若晚到完成，会覆盖已被新尝试认领的任务状态；
  2. **`node:vm` 安全逃逸 + 审批轮询刷屏 Bug**：`node:vm` 非安全沙盒可被恶意脚本逃逸；`runner.ts:201-207` 在等人工审批时每 2 秒往日志追加一行等待记录导致日志膨胀；
  3. **`/pause` 不杀在途进程**，`/resume` 仅改状态未触发重派；
  4. **无原生 `git worktree` / 依赖池 / 平台 PR 抽象**，且硬编码 `sh -c` 与 `pkill`/`pgrep` 不兼容原生 Windows；
  5. 路径互斥未做 `realpathSync` 归一，且 `AGENT_TOOL_SCOPE` 漏配了 `list_related_artifacts`。

---

## 2. `openai/symphony` 与 `rexleimo/LoopForge` 精选机制

### 2.1 `openai/symphony`（`SPEC.md` + Elixir 参考实现）
1. **先对账后派发（Active Reconciliation First）**：每个调度周期**先**做两件事再派新活——（A）停滞超时查杀；（B）批量拉取外部 Tracker 最新状态：若外部已完结则杀进程**并**清工作区，若移至 `Human Review` 则杀进程但**保留**工作区。开机时同步清理历史遗留终态工作区。
2. **热重载防炸 preflight**：`WORKFLOW.md` 热修改若校验失败，保留上一份已知完好配置并暂停新派发，绝不崩服务；且绝不盲目执行未知 PR 分支里的 `WORKFLOW.md`。
3. **碰撞免疫目录名 + 明确钩子失败语义**：标识符清洗若发生字符替换，强制追加 >=64 位原始哈希防撞名；`after_create` 失败回滚删新目录，`before_run` 失败仅中止本次尝试，`after_run`/`before_remove` 失败只记日志不坏状态。
4. **单工作板（Single Persistent Workpad）+ 三通道 PR 反馈扫瞄 + `Rework` 干净重建**：全程只维护一条带 `<host>:<workdir>@<sha>` 和验收清单的置顶评论不刷屏；进人审前扫齐顶层评论 + 行内评审 + 总结评论；打回返工鼓励基于最新 `origin/main` 干净重建而非屎山打补丁。

### 2.2 `rexleimo/LoopForge`（v1.3.0，Rust 单二进制）
- 极简本地四件套（`features.json` 禁止删改排序只许把 `passes: false -> true`、`loopforge-progress.md` 只追加会话尾巴、`init.sh`/`init.ps1` 确定性冒烟入口、`.loopforge/session_id` 映射到 WAL 模式 SQLite）：展示了一种**极低心智成本的无限跨会话冷启动接力法**，但缺 DAG 并行、缺退出契约交叉校验、依赖提示词自律。

---

## 3. 极简本地持久化执行架构（零 Docker / 零 MySQL，Node 原生）

将 Temporal（事件溯源回放）、XState（显式层次状态图）、LangGraph（超步检查点 + `interrupt()` 无锁挂起）三家精髓提纯进纯 Node 单机引擎：

### 3.1 `RunStore` 双后端零依赖策略
- **基础实现（Node 18+ 即开即用，0 npm 依赖）**：每个 Run 存只追加 `events.jsonl`（`O_APPEND + fsync`，哈希链关联）+ 原子 `state.json` 投影（临时文件 + `rename` + `withFileLockSync`），重型日志/diff/截图进内容寻址 `blobs/<sha256>`。
- **进阶实现（Node 22.13+ / 24+，依然 0 npm 依赖）**：同一 10 方法 `RunStore` 接口下无缝切换内置 `node:sqlite`（`WAL` 模式 + `busy_timeout`），获得真正多行 ACID 事务与纯 SQL 候选/互斥查询。

### 3.2 四大持久化核心不变量
1. **数据化状态图 + 步骤级幂等缓存（替代 `node:vm`）**：步骤键 `stepKey = sha256(runId, nodeId, inputHash, headSha)`；命中已完成 `STEP_COMPLETED` 回执直接复用产物，不重跑副作用。冷启动换新会话只需 `2–4KB` 投影 + `scratchpad` + 按需切片产物指针，彻底根治 100 消息上限。
2. **无锁人类中断（`awaiting_human` + `previewHash`）**：触发人审/豁免时写 `STEP_INTERRUPTED` 并**立刻释放进程、锁和并发槽位**（零内存、零轮询、跨关机重启），仅在收到带外 WebAuthn/CLI/PR 签名且 `previewHash` 未漂移时推进。
3. **单调 `claim_epoch` 栅栏 + `realpathSync` 工作区互斥 + 跨平台孤儿清理**：所有状态写入硬校 `WHERE run_id = ? AND claim_epoch = ?`；派发前记录 `{pid, pgid, startTime}` 防 PID 复用误杀，Windows 走 `taskkill /T /F`，POSIX 走 `-pgid`。
4. **单向归约器 + 确定性时间旅行重放**：`nextState = reduce(state, event)`，从 `seq=1..K` 可精确复原任意时刻快照，天然支撑事后复盘、`pass@1` 度量与新策略反事实回放。

---

## 4. 对 `project-forge v8` 的直接落地清单

- **直接吸收**：`claim_epoch` 硬栅栏写校验、`events.jsonl` + 原子投影（可插拔 `node:sqlite`）、3 档退出契约与反幻觉交叉校验、`normalizeBlockerString` 同因短路、声明式图 Dry-Run、无锁 `awaiting_human` 中断、先对账后派发、32MB/1MB 环形输出缓冲与切片读产物、以及**默认薄接口（CLI 或精简 4–6 工具 MCP 门面）不撑爆上下文**。
- **明确规避**：禁用 `node:vm` 执行 AI 编排脚本、禁重前端构建链（坚持单文件零依赖本地工作台 + Node `node:http` SSE）、禁协程内轮询刷日志、禁 POSIX 独占命令破坏 Windows、禁未归一路径互斥。
