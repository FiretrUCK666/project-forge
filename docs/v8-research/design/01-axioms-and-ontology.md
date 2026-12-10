# 架构蓝图 01（v3.0 定稿）：独立开源 MCP 工具形态与四公理极简内核

> **TL;DR（核心结论）**
> 1. **产品形态定型**：`project-forge v8` 是**标准独立开源工具**（`npm install -g project-forge` -> 唯一 `pf` 命令，打包白名单仅含 `bin/` + `src/`，0 第三方 npm 依赖），以 **本地 MCP 服务（`pf mcp`）+ 本机 Web/PWA 工作台（`pf ui`）+ 只读出厂默认模板（`src/defaults/`）** 运行，不再寄生在宿主 `Skills` 目录。
> 2. **诚实体量与零环分层**：4 条不可再减公理内核（`~4,200–4,800` 行，硬上限 `5,500` 行，严格依赖反转 `kernel -> capabilities = 0`），核心全包 **`~14,500–16,200` 行（硬上限 `17,000` 行，比 v7 全仓瘦身 93%）**；原 `visual/` 架构图已备份至桌面并彻底脱钩。
> 3. **Node 24 零僵尸单经纪人 + 唯一 `node:sqlite`**：多个 `pf mcp` 薄 stdio shim 经 **先连后排他锁（`fs.openSync('wx')`，由 `pf broker` 在 `server.listen()` 成功回调内删锁，严禁竞态 `listen()` 避开 `nodejs/node#65057` 崩溃）** 选出唯一后台 `pf broker`（`windowsHide: true`、显式 `delete brokerEnv.NODE_PENDING_PIPE_INSTANCES`），由经纪人独占 `new DatabaseSync(dbPath, { timeout: 250 })`（先设 `<=250ms` 超时防卡事件循环，冷启/交接走非阻塞异步退避，再开 `WAL`）；每个 shim 挂 `stdin end/close` + `EPIPE` + 3 秒 `process.kill(initialPpid, 0)` 彻底消灭 Windows 僵尸进程。
> 4. **前缀缓存安全的 `CapabilityLease`（动态租约 + 静态 Schema + 主调度禁写）**：5 个 MCP 工具 Schema 全程字节级冻结不变（**严禁中途发 `tools/list_changed`**，稳保 **90–99% 前缀缓存命中率**）；`CapabilityLease` 在调用期与宿主钩子硬执行（`integrate` 主调度角色 `writableGlobs = []` 物理禁写业务代码），并按可观测档区分全宿主硬门控与 Tier-1 钩子自动观测。
> 5. **绝对仓外状态 + 无损 RFC 7396 覆写**：全机唯一 `~/.project-forge/kernel.sqlite`（`workspace_roots` 只读映射 `realpath(gitCommonDir)`，**0 碰 `.git/` 与 `.git/config`**）；`StepGraphSpec.nodes` 采用 **`id` 键对象映射 `Record<string, NodeSpec | null>`** 配合 25 行 RFC 7396 补丁（绝不因数组整块替换抹掉上游新增节点），Markdown 模板用整文件 Copy-on-Write + `baseSha256`。

---

## 1. 总体分层与两平面架构

```text
  ┌──────────────────────────┐        ┌──────────────────────────────────────┐
  │ AI 宿主（OpenCode/Claude  │        │ 人类开发者（浏览器 PWA / 独立终端）   │
  │ /Codex/Cursor）          │        │ http://localhost:<perUserPort> 双栈  │
  │ 5 个字节不变的静态 MCP    │        │ (鉴权会话令牌，禁 Cookie，严验 Host) │
  └────────────┬─────────────┘        └──────────────────┬───────────────────┘
               │ 薄 stdio shim (3s ppid 看门狗)           │ HTTP JSON + SSE
               │ -> Win Named Pipe / POSIX 0600 socket   │
               ▼                                         ▼
  ┌──────────────────────────────────────────────────────────────────────────┐
  │       pf broker（单实例按需本地经纪人 · 4 公理内核 · <= 5,500 行）         │
  │  ┌──────────────┐ ┌──────────────┐ ┌───────────────┐ ┌────────────────┐ │
  │  │ 1. Fact      │ │ 2. StepGraph │ │ 3. Policy &   │ │ 4. Store &     │ │
  │  │ 四态/作用域   │ │ 递归图/租约  │ │ Authority     │ │ Broker/Sandbox │ │
  │  │ proof.json   │ │ 幂等/防循环  │ │ 支配树/令牌表 │ │ sqlite/受控代理│ │
  │  └──────────────┘ └──────────────┘ └───────────────┘ └────────────────┘ │
  └────────────────────────────────────┬─────────────────────────────────────┘
                                       ▼ 唯一 RW 连接 (timeout:250 -> WAL)
  ┌──────────────────────────────────────────────────────────────────────────┐
  │  平面 1 仓外用户区：~/.project-forge/（程序包 src/defaults/ 只读不动）     │
  │  kernel.sqlite | overrides/*.patch.json | templates/*.md | workflows/    │
  │  sidecars/ | packs/ | hosts.json | run/broker.sock (<104B, /tmp 兜底)    │
  │  workspaces/<uuid>/{overlay.json, blobs/}                                │
  └──────────────────────────────────────────────────────────────────────────┘
  ┌──────────────────────────────────────────────────────────────────────────┐
  │  平面 2 目标仓（默认 0 引擎文件；Level 0→3 成熟度谱；原生资产由独立 Skill 产）│
  └──────────────────────────────────────────────────────────────────────────┘
```

---

## 2. 四条不可再减的内核公理（v3.0 精确数据契约）

### 公理 1：`Fact`（路径防传递盲区摘要、自动观测回执、四态格证据）

```ts
type Verdict = 'verified' | 'degraded' | 'failed' | 'unavailable';
type Lane = 'draft' | 'integrate';
type IsolationMode = 'in-place-draft' | 'in-place-audited' | 'hermetic-worktree';
type ScopeMode = 'exclude-non-code' | 'transitive-cone' | 'narrow-glob';

interface Fact {
  factId: string;                       // sha256 内容寻址 ID
  workspaceId: string;                  // 支持 0 文件 / 单仓 / 多微服务仓
  runId: string;
  type: string;                         // 'pf.*' | 'observed:*' | 'team.*' | 'custom.*'
  subject: string;
  verdict: Verdict;                     // 严格四态格：degraded/unavailable 永不折为 verified
  epoch: {
    lane: Lane;                         // 硬隔离：draft 事实永不可满足 integrate 不变量
    isolationMode: IsolationMode;
    scopeMode: ScopeMode;               // integrate 仅接受 exclude-non-code 或经验证 transitive-cone
    scopeDigests: Record<string, string>;
    baseRefOid?: string;
    policyRefOid?: string;
    headShas?: Record<string, string>;
    treeDigests?: Record<string, string>;
    trackedDirty: boolean;
    policyDigest: string;
    verifierDigest: string;
    expiresAt?: string;                 // 仅外部环境探针/外部系统事实使用墙钟 TTL
  };
  payload: Record<string, unknown>;     // ~50 行严格类型字段校验（用 Object.hasOwn）
  artifacts: Array<{ blobSha256: string; mediaType: string; bytes: number; label: string }>;
  proof: {
    kind: 'kernel-exec' | 'kernel-static' | 'mcp-proxy' | 'host-observed' | 'merkle-rollup' | 'human-signed' | 'unverified-claim';
    capabilityId: string;
    verifierId: string;
    childFacts?: string[];
    exitCode?: number;
  };
  createdAt: string;
}
```

- **统一实证封包 `proof.json`**（落 `blobs/` 挂入 `Fact.artifacts`）：标准字段含 `headSha`、`doctor.exitCode`、`checks[]`、`secondViewConfirmed`、`artifactsSurvived`；证明类 Skill（PBT/DST/Trace-TLA/Lean/Bombadil）扩展 `soundness`（`axiomsAllowedOnly`、`specSignatureSha256`、`canItFailWitness`）与大白话 `humanComprehension`（`propertyPlain`、`harmIfBroken`、`scopeAndBounds`、`counterexampleSteps`）。

### 公理 2：`StepGraph`（递归步骤图 + 前沿 `CapabilityLease` + 抗遗忘状态）

- **纯 JSON 契约 + 纯 JSON 条件 AST（零字符串表达式解析器）**：
  - **`nodes: Record<string, NodeSpec | null>`（`id` 键对象映射，严禁用数组！）**：每个 `NodeSpec` 含 `{ capabilityId, dependsOn?, rejectTo?, order?, when?: JsonPredicate }`；拓扑顺序由 `dependsOn` + 可选 `order` 决定，RFC 7396 补丁用 `nodes.<id>: null` 精准禁用单步，绝不因整数组覆盖抹掉上游升级新增的安全节点。
- **状态门控 `CapabilityLease`（~120 行前沿投影，按可观测档分层防死锁）**：
  ```ts
  interface CapabilityLease {
    runId: string;
    role: 'coordinator' | 'implementer' | 'reviewer' | 'solo';
    activeNodeIds: string[];
    requiredFacts: Array<{ fact: string; tier: 'universal' | 'host-observed' }>;
    allowedTools: string[];                  // 当前合法可调工具（执行期校验，绝不修改 MCP tools/list！）
    pinnedTools: Record<string, string[]>;   // factType -> 唯一有权签发 verified 的精确工具 ID
    writableGlobs: string[];                 // coordinator / explore / review 恒为空 []（物理禁写业务代码）
    sandboxMode: 'read-only' | 'sandbox-write' | 'external-oneway';
  }
  ```
- **规范幂等键**：`stepKey = sha256(canonicalJson({ runId, lane, isolationMode, capId, capVersion, verifierDigest, inputHash, scopeMode, scopeDigests, baseRefOid, policyRefOid, treeDigests, policyDigest, envFingerprint }))`。
- **机械抗遗忘记忆与防死循环（吸收 v7 寻宝 + DeepAgents）**：
  - SQLite 自动机械追踪 `filesRead`、`filesModified`、`verifiedCommands`、`deadEnds[]`（防换会话重踩死胡同）与单文件编辑计数（`LoopDetection`：同文件连改超阈值自动在 `pf_orient` 注入退后审视提醒）；
  - 停滞熔断允许 **1 次显式 `--hypothesis "<新假设>"` 重置**，再撞才升 `awaiting_human`。

### 公理 3：`Policy & Authority`（不变量支配树 + 不透明令牌表 + 探测认证梯队）

- **四条元不变量**：`dominator`（绑定受信任 `capabilityId + verifierDigest`，所有被引用 `factType` 命名空间受保护）、`separation-of-duties`、`monotonic-ai-only`（仅限 AI `pf_propose` 的 3 图操作 + 1 豁免，绝不锁人类）、`base-ref-pinning`；
- **收敛反噪音规则**：`[minor]`/`[nit]` 禁止拒审；无结构化阻塞项（`mustFixCount === 0`）禁止签发 `changes`；
- **内核不透明随机令牌表（~120 行）**：`crypto.randomBytes(32)` 存 SHA-256 哈希于 `authorities` 表，支持 O(1) 即时吊销与单次 `nonce` 原子核销。

### 公理 4：`Store, Broker & Sandbox`（唯一 `node:sqlite` + 无竞态 IPC + 依赖反转）

- **`node:sqlite` 硬运行契约**：推荐 Node 24 LTS（兼容 `>=22.18` 并在入口滤除 `ExperimentalWarning`，用 `sqlite.Database ?? sqlite.DatabaseSync` 兼容 Node 26+）；**先 `new SqliteDb(dbPath, { timeout: 250 })` 再 `PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;`**（`busy_timeout <= 250ms` 绝不冻结经纪人事件循环 5 秒；冷启/交接遇 `SQLITE_BUSY` 走非阻塞 JS 异步退避）；仅 `pf broker` 持唯一 RW 连接；统一 ~25 行 `withImmediateTx(db, fn)`（SAVEPOINT）；全仓用 `Object.hasOwn` 适配 null 原型行；`pf detach` 前 `wal_checkpoint(TRUNCATE)`。
- **单实例选主与零僵尸（彻底修复 `nodejs/node#65057` 与 Windows 孤儿泄漏）**：
  1. 端点路径：Windows 为 `\\.\pipe\pf-broker-<sidHash>`；POSIX 为 `~/.project-forge/run/broker.sock`（校验长度 `< 104` 字节，超限自动回落 `/tmp/pf-<uid>/broker.sock` 防 macOS `sun_path` 截断）；
  2. `pf mcp` 薄 shim 先 `net.connect` 试连，连不上用 `fs.openSync(lockPath, 'wx')` 抢排他启动锁（清僵尸锁须先原子 `renameSync(lockPath, stalePath)` 再 `unlinkSync` 防误删胜者新锁）；胜者显式构造 `const brokerEnv = { ...process.env }; delete brokerEnv.NODE_PENDING_PIPE_INSTANCES;` 后以 `{ detached: true, stdio: 'ignore', windowsHide: true, env: brokerEnv }` 拉起 `pf broker --startup-lock <path>`，**由 `pf broker` 在 `server.listen()` 绑定成功回调内删除 `startup.lock`**；
  3. 所有 `pf mcp` shim 挂 `stdin end/close` + `stdout EPIPE` + 每 3 秒 `process.kill(initialPpid, 0)`；
  4. 仅当活跃 IPC 租约 + SSE + `awaiting_human` 均为 0 超出 `idleTtlMs` 时，经纪人才优雅落盘退出。
- **9 张精简表**（全机唯一 `~/.project-forge/kernel.sqlite`）：`workspaces`、`workspace_roots`（只读 `realpath(gitCommonDir)`/`realpath(rootDir)`）、`runs`（含 `claim_epoch` / `{owner_pid, start_time}` / `dead_ends_json` / `edit_counts_json`）、`run_events`（哈希链）、`facts`、`step_receipts`、`authorities`、`interrupts`、`signals`（聚合缓冲，`>=2` 次复发才升格门禁）。

---

## 3. 诚实安全边界矩阵（严禁安全剧场）

| 威胁模型 | 实际物理防护能力（零 Docker） | 明确不吹牛（本地挡不住的事） |
| --- | --- | --- |
| **Model A：偷懒/跑偏的非恶意 LLM** | 5 静态工具 + 调用期 `CapabilityLease` + 宿主 Hook（拦 `--no-verify`/`HUSKY=0`）；内核亲跑验证；阶段 A 完结再拉 B1/B2 审查；工作台鉴权 + 浏览器 MCP 禁访问本机端口；OpenCode 内存私钥 JWT | 裸 CLI 参数或散文提示词 |
| **Model B-Sandboxed：困在 OS 沙盒内的注入代理**（如 Codex `workspace-write`） | `~/.project-forge/` 与 `.git/` 均在沙盒可写区外；代理走宿主侧 5 工具 stdio MCP 桥 + 分阶段切换 OS 沙盒（探索/审查 `read-only`，实施 `workspace-write`）；沙盒外硬件签批公钥不可篡改 | 把状态放 `.git/` 内或共享可写依赖池 |
| **Model B-Unsandboxed：无限制同 UID Shell 沦陷** | **仅外部远端权威可物理兜底**：远端 Rulesets + 远端 CI 复验 + 远端维护者硬件签名/PR 审批；外部不可信 PR 无已验证外部 OS 沙盒（`bwrap`/容器）时**拒绝本机执行** | 任何同 UID 本地 SQLite、本地公钥、本地 Hook 或 ConPTY 可模拟终端输入 |
