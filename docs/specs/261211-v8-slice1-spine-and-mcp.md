---
kind: spec
title: project-forge v8 Slice 1 技术规格：极简脊柱、双车道硬门禁、零僵尸经纪人与静态 5 工具 MCP
status: active
created: 2026-12-11
updated: 2026-12-11
related_prd: docs/prd/261211-v8-deterministic-kernel-prd.md
related_todo: docs/todo/261211-v8-slice1-todo.md
owner: architect-v8
---

# Slice 1 技术规格：极简脊柱、双车道硬门禁、零僵尸经纪人与静态 5 工具 MCP

## 1. 范围、目录布局与依赖边界

Slice 1 交付可独立运行、可跨三端实测的 v8 最小垂直闭环（增量规模 **`~4,600L`**，零第三方 npm 依赖，纯 Node 24 LTS / `>=22.18` ESM）。

### 1.1 模块与行数分配

| 文件路径 | Slice 1 目标行数 | 最终硬上限 | 职责边界 |
| --- | ---: | ---: | --- |
| `package.json` | ~30L | - | `"type": "module"`, `"engines": { "node": ">=22.18.0" }`, `"bin": { "pf": "./bin/pf.mjs" }`, `"files": ["bin/", "src/"]`, 无 `dependencies` |
| `bin/pf.mjs` | ~180L | `cli <= 800L` | 唯一 CLI 入口：滤除 Node 22 SQLite `ExperimentalWarning`、`pf mcp` 薄 stdio shim、3s `ppid` 看门狗、`pf broker` 与子命令路由 |
| `src/cli/commands.mjs` | ~470L | `cli <= 800L` | `attach` / `detach` / `setup` / `uninstall-host` / `promote` / `approve` / `diff` / `doctor` / `export-skill` |
| `src/kernel/store.mjs` | ~500L | `kernel <= 5,500L` | `PF_HOME` 定位、`node:sqlite`（`timeout: 250` 先于 `WAL`）、9 张表 DDL、`withImmediateTx`、哈希链 `run_events` |
| `src/kernel/facts.mjs` | ~450L | `kernel <= 5,500L` | 四态格 `Fact`、`epoch` 校验、50L 严格类型校验（`Object.hasOwn`）、内容寻址 `blobs/` 与 `proof.json` 校验基座 |
| `src/kernel/graph.mjs` | ~650L | `kernel <= 5,500L` | `id`-keyed `StepGraphSpec.nodes`、纯 JSON AST `JsonPredicate`、25L RFC 7396 Merge Patch、`CapabilityLease`、`stepKey`、`LoopDetection`、`deadEnds[]` |
| `src/kernel/policy.mjs` | ~650L | `kernel <= 5,500L` | 4 元不变量、`pf_propose` 4 动作、不透明令牌表 `authorities`、全元组豁免挑战与 `interrupts` 状态机 |
| `src/kernel/sandbox-contract.mjs` | ~200L | `kernel <= 5,500L` | `SandboxProvider` / `VerifierProvider` 依赖反转注册接口、子进程安全环境白名单（剥离 `NODE_OPTIONS`/`PYTHONPATH`/`LD_PRELOAD`） |
| `src/kernel/broker.mjs` | ~450L | `kernel <= 5,500L` | OS 原生 IPC（Win Named Pipe / POSIX `<104B` socket）、`startup.lock`（`listen()` 回调内删锁）、原子清僵尸锁、空闲优雅退盘 |
| `src/kernel/mcp-server.mjs` | ~500L | `kernel <= 5,500L` | 5 静态工具 MCP 协议处理、字节冻结 Schema、双通道 `content`+`structuredContent`（错误省略）、Inline-or-Spill `<=3KB`、50L 反向 `pf_plan` |
| `src/capabilities/git-sandbox/index.mjs` | ~250L | `cap <= 6,600L` | Slice 1 基础：经纪人缓存原生 `git`、`in-place-draft`、`in-place-audited`、`baseRefOid` 锁定、`GIT_CONFIG_COUNT` 禁推受保护分支 |
| `src/capabilities/verify-gates/index.mjs` | ~200L | `cap <= 6,600L` | Slice 1 基础：双车道校验、`exclude-non-code` vs `narrow-glob`、Untracked-Hygiene Gate、零字节 `.env*` + 5 精确前缀、`tests_deleted` 检测 |
| `src/defaults/` | ~100L | `adp+def <= 1,600L` | `workflows/draft-quick.json`、`workflows/integrate-feature.json`、`guides/worker.md` 与短步指导 |
| **Slice 1 合计** | **`~4,600L`** | - | 严守依赖方向：`bin/ -> cli/ -> kernel/ <- capabilities/`（`kernel` 对 `capabilities` 零静态导入） |

---

## 2. 持久化层：`src/kernel/store.mjs`（全机唯一 `node:sqlite` 与 9 表 DDL）

### 2.1 运行时打开契约与事务原语

- **仓外路径解析**：`resolvePfHome()` 读取 `process.env.PF_HOME || path.join(os.homedir(), '.project-forge')`，保证所有测试与 CI 均可在临时目录 100% 隔离运行。
- **Node 22/24/26 兼容打开顺序**：
  1. `const mod = await import('node:sqlite'); const SqliteDb = mod.Database ?? mod.DatabaseSync;`
  2. **先设 `timeout: 250` 再开 `WAL`**：
     ```js
     const db = new SqliteDb(dbPath, { timeout: 250 });
     db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');
     ```
  3. 仅 `pf broker` 持有唯一读写连接；冷启动/交接期遇 `SQLITE_BUSY` 严禁同步忙等，使用 `openDbWithBackoff(dbPath, opts)` 非阻塞异步指数退避（`25ms, 50ms, 100ms, 200ms`，随机抖动，最多 10 次）。
- **`withImmediateTx(db, fn)`**（~25 行，支持嵌套）：顶层事务使用 `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`，嵌套深度 `> 0` 使用 `SAVEPOINT sp_<n>` / `RELEASE SAVEPOINT sp_<n>` / `ROLLBACK TO SAVEPOINT sp_<n>`。
- **空原型行安全**：`node:sqlite` 返回的对象可能为 null-prototype；全仓禁止 `row.hasOwnProperty(...)`，统一使用 `Object.hasOwn(row, key)` 或 `normalizeRow(row)`。
- **无残锁卸离**：`closeStore(db, { checkpoint: true })` 在 `db.close()` 前执行 `PRAGMA wal_checkpoint(TRUNCATE);`，避免 Windows `pf detach` 删除目录时触发 `EBUSY`。

### 2.2 完整 9 张表 DDL

```sql
CREATE TABLE IF NOT EXISTS workspaces (
  workspace_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('solo', 'team')),
  maturity_level INTEGER NOT NULL DEFAULT 1 CHECK (maturity_level BETWEEN 0 AND 3),
  default_lane TEXT NOT NULL DEFAULT 'draft' CHECK (default_lane IN ('draft', 'integrate')),
  policy_ref_oid TEXT,
  policy_digest TEXT NOT NULL,
  config_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspace_roots (
  root_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
  root_realpath TEXT NOT NULL UNIQUE,
  git_common_dir_realpath TEXT,
  is_git_repo INTEGER NOT NULL DEFAULT 0 CHECK (is_git_repo IN (0, 1)),
  protected_branches_json TEXT NOT NULL DEFAULT '["main","master"]',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  run_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
  workflow_id TEXT NOT NULL,
  lane TEXT NOT NULL CHECK (lane IN ('draft', 'integrate')),
  isolation_mode TEXT NOT NULL CHECK (isolation_mode IN ('in-place-draft', 'in-place-audited', 'hermetic-worktree')),
  risk_tier TEXT NOT NULL DEFAULT 'standard' CHECK (risk_tier IN ('low', 'standard', 'high')),
  peak_risk_tier TEXT NOT NULL DEFAULT 'standard' CHECK (peak_risk_tier IN ('low', 'standard', 'high')),
  status TEXT NOT NULL CHECK (status IN ('active', 'awaiting_human', 'completed', 'aborted')),
  claim_epoch INTEGER NOT NULL DEFAULT 1,
  owner_pid INTEGER,
  owner_start_time TEXT,
  base_ref_oid TEXT,
  policy_ref_oid TEXT,
  parent_run_id TEXT,
  files_read_json TEXT NOT NULL DEFAULT '[]',
  files_modified_json TEXT NOT NULL DEFAULT '[]',
  verified_commands_json TEXT NOT NULL DEFAULT '[]',
  dead_ends_json TEXT NOT NULL DEFAULT '[]',
  edit_counts_json TEXT NOT NULL DEFAULT '{}',
  last_failure_fingerprint TEXT,
  stagnation_count INTEGER NOT NULL DEFAULT 0,
  hypothesis_reset_used INTEGER NOT NULL DEFAULT 0 CHECK (hypothesis_reset_used IN (0, 1)),
  active_hypothesis TEXT,
  graph_override_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS run_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  event_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS facts (
  fact_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
  run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  subject TEXT NOT NULL,
  verdict TEXT NOT NULL CHECK (verdict IN ('verified', 'degraded', 'failed', 'unavailable')),
  lane TEXT NOT NULL CHECK (lane IN ('draft', 'integrate')),
  isolation_mode TEXT NOT NULL,
  scope_mode TEXT NOT NULL CHECK (scope_mode IN ('exclude-non-code', 'transitive-cone', 'narrow-glob')),
  epoch_json TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  artifacts_json TEXT NOT NULL DEFAULT '[]',
  proof_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS step_receipts (
  step_key TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  fact_id TEXT NOT NULL REFERENCES facts(fact_id) ON DELETE CASCADE,
  verdict TEXT NOT NULL CHECK (verdict IN ('verified', 'degraded', 'failed', 'unavailable')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS authorities (
  authority_id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('waiver', 'approval', 'policy_edit', 'session')),
  workspace_id TEXT REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
  run_id TEXT,
  nonce TEXT NOT NULL UNIQUE,
  scope_json TEXT NOT NULL,
  issued_by TEXT NOT NULL,
  consumed_at TEXT,
  revoked_at TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK (kind = 'session' OR workspace_id IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS interrupts (
  interrupt_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
  run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('waiver', 'tests_deleted', 'verifier_modified', 'split_drop_failing', 'stagnation', 'approval')),
  short_code TEXT NOT NULL UNIQUE,
  dedup_key TEXT NOT NULL,
  challenge_tuple_json TEXT NOT NULL,
  machine_truth_json TEXT NOT NULL,
  ai_claim_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'denied', 'expired')),
  resolved_authority_id TEXT REFERENCES authorities(authority_id),
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS signals (
  signal_key TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  last_run_id TEXT,
  promoted_at TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_workspace_roots_git ON workspace_roots(git_common_dir_realpath);
CREATE INDEX IF NOT EXISTS idx_runs_workspace_status ON runs(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_run_events_run_seq ON run_events(run_id, seq);
CREATE INDEX IF NOT EXISTS idx_facts_run_type ON facts(run_id, type, lane);
CREATE INDEX IF NOT EXISTS idx_interrupts_pending ON interrupts(run_id, status, dedup_key);
```

### 2.3 导出签名（`src/kernel/store.mjs`）

`authorities.workspace_id` 允许在 `kind = 'session'` 时为 `NULL`（经 `CHECK (kind = 'session' OR workspace_id IS NOT NULL)` 约束），确保全局 Workbench `#token=` 引导与 8 小时会话在 0 个接入工作区时可用且不因 `pf detach` 被级联吊销。

```ts
export interface StoreHandle {
  db: DatabaseSync;
  pfHome: string;
  dbPath: string;
  txDepth: number;
}
export function resolvePfHome(env?: NodeJS.ProcessEnv): string;
export async function openStore(pfHome?: string): Promise<StoreHandle>;
export function withImmediateTx<T>(store: StoreHandle, fn: () => T): T;
export function appendRunEvent(store: StoreHandle, runId: string, kind: string, payload: Record<string, unknown>): { seq: number; eventHash: string };
export function verifyRunEventChain(store: StoreHandle, runId: string): { ok: boolean; brokenSeq?: number };
export function recordSignal(store: StoreHandle, workspaceId: string, signalKey: string, category: string, runId: string, payload: Record<string, unknown>): { count: number; shouldPromote: boolean };
export function closeStore(store: StoreHandle, opts?: { checkpoint?: boolean }): void;
```

---

## 3. OS 原生 IPC 与零僵尸单实例经纪人：`src/kernel/broker.mjs` & `bin/pf.mjs`

### 3.1 跨平台端点地址规则

- **Windows（`process.platform === 'win32'`）**：`\\.\pipe\pf-broker-<sidHash>`，其中 `sidHash = sha256(os.userInfo().username + '|' + path.resolve(pfHome).toLowerCase()).slice(0, 16)`（确保不同用户与测试用隔离 `PF_HOME` 互不撞管道）。
- **POSIX（Linux/macOS）**：首选 `path.join(pfHome, 'run', 'broker.sock')`（目录 `0o700`，socket `0o600`）；若 `Buffer.byteLength(candidate, 'utf8') >= 104`，自动回落 `path.join('/tmp', 'pf-' + process.getuid() + '-' + sha256(pfHome).slice(0, 8), 'broker.sock')`（严格 `< 104B` 防 macOS `sun_path` 截断）。

### 3.2 防 `nodejs/node#65057` 崩溃选主协议

严禁多个进程同时调用 `net.createServer().listen(endpoint)` 竞态选主。精确流程如下：

1. **先连探测**：薄 shim（`pf mcp` 或 CLI）尝试 `net.connect(endpoint)` 并发送 `{ jsonrpc: '2.0', id: 1, method: 'broker/ping' }`；若收到 `{ ok: true, pid }`，直接复用该经纪人连接。
2. **排他启动锁**：连接失败（`ENOENT` / `ECONNREFUSED`）时，尝试 `fs.openSync(lockPath, 'wx', 0o600)` 写入 `{ pid: process.pid, startedAt: Date.now(), endpoint }`。
3. **安全清僵尸锁**：遇 `EEXIST` 读取锁文件 JSON，通过 `process.kill(lock.pid, 0)` 探测锁主进程；仅当捕获 `ESRCH`（已死）或超时 `> 15_000ms` 时，先执行**原子重命名** `fs.renameSync(lockPath, `${lockPath}.stale.${process.pid}.${Date.now()}`)` 再 `fs.unlinkSync(stalePath)`（绝不直接 `unlinkSync(lockPath)` 误删新胜者锁），随后异步抖动退避 `50–150ms` 重试步骤 1。
4. **安全拉起经纪人**：锁胜者构造干净子进程环境：
   ```js
   const brokerEnv = { ...process.env };
   delete brokerEnv.NODE_PENDING_PIPE_INSTANCES;
   ```
   以 `{ detached: true, stdio: 'ignore', windowsHide: true, env: brokerEnv }` 调用 `child_process.spawn(process.execPath, [binPath, 'broker', '--startup-lock', lockPath])`（若 `spawn` 同步抛出异常，必须在 `catch` 块内立即 `unlinkSync(lockPath)` 防止残留死锁），执行 `child.unref()` 后异步轮询 `net.connect`（上限 `5,000ms`）直至 `broker/ping` 返回成功。
5. **经纪人回调删锁**：`pf broker` 仅在持锁且 POSIX 确认无活监听器后清理旧 `.sock` 文件，调用 `server.listen(endpoint, () => { ... })`，**`startup.lock` 必须且只能在 `server.listen()` 成功回调内执行 `unlinkSync`**（若 `listen` 触发 `error` 事件，则删锁并以非零退出码终止）。

### 3.3 薄 Stdio Shim 零僵尸看门狗与经纪人空闲退出

- **`pf mcp` 零僵尸四重退出钩子**：
  1. `process.stdin.on('end', exitClean)` 与 `process.stdin.on('close', exitClean)`；
  2. `process.stdout.on('error', (err) => { if (err.code === 'EPIPE') exitClean(); })`；
  3. `SIGINT` / `SIGTERM` 信号处理；
  4. 每 **3,000ms** 定时探测父进程存活（POSIX 兼检父进程变更/重挂 PID 1）：
     ```js
     const initialPpid = process.ppid;
     setInterval(() => {
       if (process.platform !== 'win32' && process.ppid !== initialPpid) return exitClean();
       try { process.kill(initialPpid, 0); }
       catch (err) { if (err && err.code === 'ESRCH') exitClean(); }
     }, 3000).unref();
     ```
- **经纪人优雅退盘**：维护计数器 `{ activeIpcLeases, activeSseClients, pendingHumanInterrupts }`；仅当三者持续 `idleTtlMs`（默认 `300_000`，可用 `PF_BROKER_IDLE_MS` 覆盖）均为 `0` 时，停止接收新连接、执行 `closeStore(store, { checkpoint: true })`、删除 POSIX socket 并 `process.exit(0)`。

### 3.4 线级帧格式、规范 RPC 目录与导出签名（`src/kernel/broker.mjs`）

- **线级帧格式（NDJSON / Newline-Delimited JSON-RPC 2.0）**：所有 IPC（Windows Named Pipe / POSIX Unix Socket）消息均为单行 UTF-8 JSON-RPC 2.0 对象，以 `\n`（`0x0A`）分隔，单帧上限 `4 MiB`（超限返回 `-32600` 并断开）：
  - 请求：`{"jsonrpc":"2.0","id":1,"method":"<name>","params":{...}}\n`
  - 成功响应：`{"jsonrpc":"2.0","id":1,"result":{...}}\n`
  - 错误响应：`{"jsonrpc":"2.0","id":1,"error":{"code":-32000,"message":"...","data":{...}}}\n`
- **规范 Broker RPC 方法目录**：

| RPC 方法 | 所属切片 | 职责说明 |
| --- | :---: | --- |
| `broker/ping` | Slice 1 | 探活与选主校验，返回 `{ ok: true, pid, startedAt, pfHome }` |
| `broker/shutdown` | Slice 1 | 优雅关闭经纪人并触发 `wal_checkpoint(TRUNCATE)` |
| `mcp/request` | Slice 1 | 转发薄 stdio shim 的标准 MCP JSON-RPC 请求（`initialize` / `tools/list` / `tools/call`） |
| `workspace/attach` / `workspace/detach` / `workspace/list` | Slice 1 | 写入/摘除 `workspaces` 与 `workspace_roots`，并原子刷新 `~/.project-forge/attached-roots.json` |
| `run/orient` / `run/promote` / `run/status` | Slice 1 | 查询当前运行工单、升级车道纪元与状态查询 |
| `interrupt/list` / `interrupt/resolve` | Slice 1 | 读取待审批中断（分离 `machine_truth` 与 `ai_claim`）及核销短码/令牌 |
| `adapter/registerKey` / `adapter/getLease` / `adapter/recordObservedFact` | Slice 2 | 宿主适配器注册内存 Ed25519 公钥、拉取 `CapabilityLease` 与上报 `host-observed` 事实 |
| `workbench/mintBootstrap` | Slice 3 | 为 `pf ui` 签发 60s 单次 `kind='session'` `#token=` 引导令牌 |

```ts
export function computeBrokerEndpoint(pfHome: string): { kind: 'pipe' | 'unix'; endpoint: string; lockPath: string };
export async function ensureBrokerConnected(pfHome: string, binPath: string, opts?: { timeoutMs?: number }): Promise<BrokerClient>;
export async function runBrokerServer(opts: { pfHome: string; startupLockPath?: string; idleTtlMs?: number; handlers: BrokerRpcHandlers }): Promise<void>;
export function installShimWatchdog(opts: { initialPpid?: number; intervalMs?: number; onShutdown: () => void }): () => void;
```

---

## 4. 公理 1–3 内核契约：`facts.mjs`、`graph.mjs`、`policy.mjs`、`sandbox-contract.mjs`

### 4.1 `src/kernel/facts.mjs`

- 严格类型校验（~50 行，零正则，用 `Object.hasOwn`）检查 `verdict`、`lane`、`isolationMode`、`scopeMode`、`epoch` 必需键与 `proof.kind`。
- `computeFactId(factBody)`：`sha256(canonicalJson(factBody))`（键按 UTF-16 码元排序递归序列化）。
- `putBlob(pfHome, workspaceId, buf, mediaType)` / `readBlobSlice(pfHome, workspaceId, blobSha256, { mode, offset, limit, query })`：内容寻址只写一次，支持 `head` / `tail` / `search`（纯字面量 `indexOf`，零正则），环形输出上限 `1MB`，单 Blob 硬上限 `32MB`。
- `isFactSatisfyingInvariant(fact, req, currentEpoch)`：强制检查 `fact.verdict === 'verified'`、`fact.epoch.lane === currentEpoch.lane`（`draft` 永不可满足 `integrate`）、`fact.epoch.scopeDigests` 与 `policyDigest` / `verifierDigest` / `baseRefOid` 一致性，以及 `expiresAt`（仅环境探针）。

```ts
export function canonicalJson(value: unknown): string;
export function sha256Hex(input: string | Buffer): string;
export function validateFactInput(input: unknown): FactInput;
export function emitFact(store: StoreHandle, pfHome: string, input: FactInput): Fact;
export function putBlob(pfHome: string, workspaceId: string, content: Buffer | string, mediaType: string): BlobRef;
export function readBlobSlice(pfHome: string, workspaceId: string, sha256: string, opts: { mode: 'head' | 'tail' | 'search'; offset?: number; limit?: number; query?: string }): { text: string; totalBytes: number; truncated: boolean };
export function isFactSatisfyingInvariant(fact: Fact, expected: { factType: string; capabilityId?: string; verifierDigest?: string; allowedScopeModes: ScopeMode[] }, currentEpoch: FactEpoch): boolean;
```

### 4.2 `src/kernel/graph.mjs`

- **`id`-keyed `StepGraphSpec` 与 25 行 RFC 7396 Merge Patch**（Slice 2 仅追加可选扩展字段，不破坏 Slice 1 形态）：
  ```ts
  interface NodeSpec {
    kind?: 'atomic' | 'subgraph';        // 默认 'atomic'；Slice 2 新增 'subgraph'
    capabilityId?: string;               // kind 为 'atomic' 或省略时必填
    dependsOn?: string[];
    rejectTo?: string;
    order?: number;
    role?: 'coordinator' | 'implementer' | 'reviewer' | 'solo';
    when?: JsonPredicate;
    guideRef?: string;
    requiredFacts?: Array<{ fact: string; tier: 'universal' | 'host-observed' }>;
    emits?: string[];
    maxRetries?: number;
    // Slice 2 严格增补可选字段：
    subgraphRef?: string;
    subgraph?: StepGraphSpec;
    requiredChildFacts?: string[];
    writableGlobs?: string[];
    sandboxMode?: 'read-only' | 'sandbox-write' | 'external-oneway';
  }
  interface StepGraphSpec {
    id: string;
    version: string;
    lane: 'draft' | 'integrate';
    nodes: Record<string, NodeSpec | null>;
    invariants: Array<{
      id: string;
      factType: string;
      capabilityId: string;
      waivable?: boolean;
    }>;
  }
  ```
  - `applyMergePatch(target, patch)` 与 `makeMergePatch(base, edited)`（合计 ~25 行）：递归使用 `Object.hasOwn`，遇 `__proto__` / `constructor` / `prototype` 直接抛出 `PF_E_PROTO_POLLUTION`；`patch.nodes[nodeId] === null` 删除该节点，上游新增的 `target.nodes[newSecurityNode]` 自动保留。
  - **纯 JSON 条件 AST `JsonPredicate`**（零正则，零字符串解析器，跨 Slice 1/2 统一运算符集）：
    `{ op: 'all' | 'any', args: JsonPredicate[] }` | `{ op: 'not', arg: JsonPredicate }` | `{ op: 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte', field: string, value: unknown }` | `{ op: 'in', field: string, values: unknown[] }` | `{ op: 'exists', field: string }` | `{ op: 'hasFact', factType: string, verdict?: Verdict }` | `{ op: 'pathMatches', glob: string }`（调用 Node 内置 `path.matchesGlob()`）。
- **拓扑排序与严格祖先校验**：`validateAndSortGraph(spec)` 检验 `dependsOn` 无环且所有 `rejectTo` 指向严格拓扑祖先节点；排序键为 `(topologicalDepth, order ?? 1000, nodeId)`，完全确定性。
- **`CapabilityLease` 前沿投影（~120 行）**：
  ```ts
  interface CapabilityLease {
    runId: string;
    role: 'coordinator' | 'implementer' | 'reviewer' | 'solo';
    activeNodeIds: string[];
    requiredFacts: Array<{ fact: string; tier: 'universal' | 'host-observed' }>;
    allowedTools: string[];
    pinnedTools: Record<string, string[]>;
    writableGlobs: string[];
    sandboxMode: 'read-only' | 'sandbox-write' | 'external-oneway';
    degradedAdvisories: string[];
  }
  ```
  - **主调度物理禁写**：在 `lane === 'integrate'` 且 `role === 'coordinator'`（以及任意 `role === 'reviewer'` 或探索步）时，强制 `writableGlobs = []` 且 `sandboxMode = 'read-only'`。
  - **分层可观测防死锁**：`tier === 'universal'` 的缺失事实在全部宿主阻断写与合入工具；`tier === 'host-observed'` 仅在 `hostCapabilities.hasPostToolHook === true` 时硬阻断，否则自动降级写入 `degradedAdvisories`（不阻断 `Edit`/`Write`）。
- **规范幂等键 `computeStepKey(ctx)`**：
  `sha256(canonicalJson({ runId, lane, isolationMode, capId, capVersion, verifierDigest, inputHash, scopeMode, scopeDigests, baseRefOid, policyRefOid, treeDigests, policyDigest, envFingerprint }))`。
- **抗遗忘追踪与防死循环刹车**：
  - `recordFileEdit(store, runId, relPath)` 递增 `runs.edit_counts_json[relPath]`；达到阈值（默认 `>= 4` 次未产新通过实证）时，在 `pf_orient` 注入 `loopWarning`。
  - `recordFailureAndCheckStagnation(store, runId, { fingerprint, summary, capabilityId })`：写入 `runs.dead_ends_json`（去重保留最近 20 条）；连续 2 次相同归一化 `fingerprint` 触发停滞熔断：若 `hypothesis_reset_used === 0` 则返回 `{ action: 'require_hypothesis' }`（允许 AI 用 1 次显式 `hypothesis` 重置计数器并置 `hypothesis_reset_used = 1`），再次撞上则创建无锁 `awaiting_human` 中断。

```ts
export function applyMergePatch(target: unknown, patch: unknown): unknown;
export function makeMergePatch(base: unknown, edited: unknown): unknown;
export function evaluatePredicate(pred: JsonPredicate | undefined, ctx: PredicateContext): boolean;
export function validateAndSortGraph(spec: StepGraphSpec): string[];
export function computeStepKey(input: StepKeyInput): string;
export function projectCapabilityLease(opts: {
  run: RunRecord;
  spec: StepGraphSpec;
  frame?: SubgraphFrame;
  facts: Fact[];
  role: Role;
  hostCapabilities: { hasPostToolHook: boolean };
  currentEpoch: FactEpoch;
}): CapabilityLease;
export function recordFileEdit(store: StoreHandle, runId: string, relPath: string, threshold?: number): { count: number; loopDetected: boolean };
export function recordFailureAndCheckStagnation(store: StoreHandle, runId: string, failure: { fingerprint: string; summary: string; capabilityId: string }): { stagnated: boolean; canResetWithHypothesis: boolean; deadEnds: DeadEndRecord[] };
export function resetStagnationWithHypothesis(store: StoreHandle, runId: string, hypothesis: string): { ok: boolean; reason?: string };
```

### 4.3 `src/kernel/policy.mjs`

- **四条元不变量强制校验**：
  1. `dominator`：所有被 `invariants[]` 引用的 `factType` 命名空间受保护，仅绑定登记的受信任 `capabilityId + verifierDigest` 才可签发 `verified`；禁止空壳或内联命令伪造。
  2. `separation-of-duties`：`integrate` 车道合入节点校验存在独立实施事实与独立审查/批准凭据。
  3. `monotonic-ai-only`：仅对 `pf_propose` 生效——AI 绝不可删除/禁用/绕过支配节点或降低 `risk_tier`；人类通过工作台/CLI 编辑 Solo 覆写不受此锁限制。
  4. `base-ref-pinning`：策略、能力定义与验证脚本哈希锚定 `baseRefOid`（或 `policyRefOid`）；若候选变更触及验证器路径，自动签发 `verifier_modified` 人工中断。
- **`pf_propose` 4 个类型化动作**：
  - `insert_before`: `{ action: 'insert_before', targetNodeId, capabilityId, nodeId }` — 仅允许引用已登记 `capabilityId`（严禁内联 `exec://` 字符串），且 `exec://` 能力永不可自封 `read`。
  - `escalate_risk`: `{ action: 'escalate_risk', riskTier: 'standard' | 'high', reason }` — 只允许严格升档（`low < standard < high`），同步抬升 `peak_risk_tier`。
  - `split_run`: `{ action: 'split_run', paths: string[], reason }` — 子运行无条件继承父 `peak_risk_tier`；若切走路径包含当前失败测试或失败文件，必须创建 `split_drop_failing` 人工中断待人类批准。
  - `waiver`: `{ action: 'waiver', invariantId, scopeDigest, reason }` — 默认 `waivable: false` 直接拒绝；允许豁免时，每 `(runId, invariantId, scopeDigest)` 限 1 个活跃待审申请，挑战绑定完整 12 元组：
    `{ repoId, runId, action, invariantId, targetBranch, baseRefOid, policyRefOid, headShas, treeDigests, policyDigest, nonce, expiresAt }`，且 `machine_truth_json` 与 `ai_claim_json` 物理分字段存储。
- **不透明随机令牌表（`authorities`）**：
  - `issueAuthority(store, opts)` 生成 `crypto.randomBytes(32).toString('base64url')`，仅将 `sha256Hex(rawToken)` 存入 `authorities.token_hash`，绑定唯一 `nonce` 与 `expiresAt`。
  - `consumeAuthorityByNonce(store, nonce, expectedTuple)` 在 `withImmediateTx` 中原子校验未过期、未吊销、未消费且全元组哈希匹配，一次性置 `consumed_at`。

```ts
export function validateProposal(store: StoreHandle, run: RunRecord, spec: StepGraphSpec, proposal: ProposalInput, registry: CapabilityRegistry): ProposalDecision;
export function createInterrupt(store: StoreHandle, input: InterruptInput): InterruptRecord;
export function resolveInterruptWithApproval(store: StoreHandle, shortCode: string, decision: { approved: boolean; actor: string; reason?: string }): { interrupt: InterruptRecord; authority?: { authorityId: string; rawToken: string; nonce: string } };
export function issueAuthority(store: StoreHandle, opts: AuthorityIssueInput): { authorityId: string; rawToken: string; nonce: string };
export function revokeAuthority(store: StoreHandle, authorityId: string): boolean;
export function consumeAuthorityByNonce(store: StoreHandle, nonce: string, expectedChallengeHash: string): { ok: boolean; reason?: string };
```

### 4.4 `src/kernel/sandbox-contract.mjs`

定义内核向能力层暴露的反转接口，确保 `src/kernel/` 零导入 `src/capabilities/`：

```ts
export const STRIPPED_ENV_KEYS: readonly string[]; // ['NODE_OPTIONS', 'PYTHONPATH', 'PYTHONSTARTUP', 'LD_PRELOAD', 'DYLD_INSERT_LIBRARIES', 'BASH_ENV', 'ENV', 'GIT_EXTERNAL_DIFF', 'NODE_PENDING_PIPE_INSTANCES']
export function buildSanitizedEnv(baseEnv: NodeJS.ProcessEnv, extraAllow?: Record<string, string>): Record<string, string>;
export function createCapabilityRegistry(): CapabilityRegistry;
// Registry supports registerSandboxProvider(mode, provider), registerCapability(capSpec), getCapability(id), listCapabilities()
```

---

## 5. 静态 5 工具 MCP 协议：`src/kernel/mcp-server.mjs`

### 5.1 线级硬规范（跨四宿主实测合规）

1. **5 个永不变动的静态工具**（全部满足 `^[a-z][a-z0-9_]{0,29}$`，单工具 Schema `< 4KB`，禁用 `$schema`/`$ref`/`anyOf`/`oneOf`/`allOf`/数组联合类型，`Object.freeze` 字节冻结）：
   - `pf_orient`
   - `pf_run`
   - `pf_plan`
   - `pf_propose`
   - `pf_artifact`
2. **绝不发送 `notifications/tools/list_changed`**；不暴露 MCP `Prompts`（`capabilities.prompts` 省略）。
3. **`server.instructions` 严格 `< 1,500` 字符**：仅写明「动工前先调 `pf_orient` 获取工单与租约；按当前步指示与最小变更边界作业，不擅自扩大修改范围；失败按 `pf_plan` 查缺口，不得绕过门禁」。
4. **双通道镜像与错误省略**：
   - 成功时返回 `{ content: [{ type: 'text', text: JSON.stringify(payload) }], structuredContent: payload }`；
   - 失败时返回 `{ isError: true, content: [{ type: 'text', text: JSON.stringify({ code, message, remediation }) }] }`——**严格省略 `structuredContent` 属性**。
5. **Inline-or-Spill 外部 `SKILL.md` 投喂与 `<= 8KB` 工单硬顶**：
   - `pf_orient` 总 UTF-8 字节数严格 `<= 8,192` 字节；
   - 当前步附带外部 `SKILL.md` 指导时，分配 `skillInlineBudget <= 3,072` 字节：若原文 `<= 3,072` 字节则原样内联；若超限则取 `<= 2,048` 字节内最后一个换行符处截断（无换行则按 UTF-8 安全字节截断），标记 `truncated: true`，并将全文写入内容寻址 `blobs/` 返回 `artifactRef` 供 `pf_artifact` 分页读取（零正则）。

### 5.2 五工具输入/输出契约

| 工具 | 输入字段（全纯 JSON 基础类型） | 输出核心字段（镜像写入 `content` 与 `structuredContent`） |
| --- | --- | --- |
| **`pf_orient`** | `{ workspacePath?, runId?, role?: 'coordinator'\|'implementer'\|'reviewer'\|'solo', hostHasPostHook?: boolean }` | `{ workspaceId, runId, lane, isolationMode, riskTier, activeNodeIds, stepGuide: { text, truncated, artifactRef?, artifactMeta? }, lease: CapabilityLease, validFacts, missingFacts, deadEnds, loopWarning?, workerRules, nextSteps }` |
| **`pf_run`** | `{ runId, capabilityId, nodeId?, role?, input?: Record<string, unknown>, hypothesis?: string }` | 执行调用期 `CapabilityLease` 鉴权 -> 反幻觉退出码校验 -> 落 `facts`/`step_receipts` -> 返回 `{ workspaceId, factId, verdict, exitCode, stepKey, artifactRefs, nextSteps }` |
| **`pf_plan`** | `{ runId, targetNodeId? }` | 50 行纯只读反向依赖搜索 `{ emits -> requires }`，返回 `{ satisfied, shortestPath: Array<{ nodeId, capabilityId, emits, requires }>, blockedBy: string[] }` |
| **`pf_propose`** | `{ runId, action: 'insert_before'\|'escalate_risk'\|'split_run'\|'waiver', targetNodeId?, nodeId?, capabilityId?, riskTier?, paths?, invariantId?, scopeDigest?, reason }` | `{ accepted, interrupt?: { interruptId, shortCode, kind }, updatedGraphVersion?, newRunId?, reason }` |
| **`pf_artifact`** | `{ workspaceId?, runId?, artifactRef, mode: 'head'\|'tail'\|'search', offset?: number, limit?: number, query?: string }`（`workspaceId` 与 `runId` 二选一必填，传 `runId` 时自动反查 `workspaceId`） | `{ artifactRef, mode, text, totalBytes, truncated }` |

### 5.3 导出签名（`src/kernel/mcp-server.mjs`）

```ts
export const STATIC_TOOLS: readonly McpToolDefinition[]; // Object.freeze, length === 5
export const SERVER_INSTRUCTIONS: string; // Buffer.byteLength < 1500
export function formatSkillInlineOrSpill(
  pfHome: string,
  workspaceId: string,
  rawText: string,
  opts?: { inlineBudgetBytes?: number; previewBytes?: number; mediaType?: string }
): { text: string; truncated: boolean; artifactRef?: string; artifactMeta?: { mediaType: string; bytes: number } };
// artifactRef 统一为 blobSha256 字符串；与 Slice 2 prepareSkillPayload 返回形态严格同构
export function planShortestPath(spec: StepGraphSpec, registry: CapabilityRegistry, satisfiedFacts: Set<string>, targetNodeId?: string): PlanResult;
export function createMcpHandler(ctx: BrokerContext): (jsonRpcReq: JsonRpcRequest) => Promise<JsonRpcResponse>;
```

---

## 6. CLI 命令集：`src/cli/commands.mjs`

全部命令支持 `--json` 机器输出，未接入仓或参数错误返回明确非零退出码（`1` 一般错误、`2` 策略/租约拒绝、`3` 需人类审批中断）。

| 命令 | 精确行为与不变量 |
| --- | --- |
| `pf attach [dir] [--non-interactive] [--json]` | 只读解析 `realpath(rootDir)` 与 `realpath(gitCommonDir)`；**仅对标准 JSON 清单（`package.json` / `deno.json` / `composer.json`）执行 `JSON.parse()` + 查静态文件名表**（零正则），列出候选脚本供 10 秒勾选（`--non-interactive` 仅登记只读探针不盲跑），写入 `~/.project-forge/kernel.sqlite` 并原子刷新无锁快路径索引 `~/.project-forge/attached-roots.json`；目标仓 0 文件写入、`.git/config` 0 修改。 |
| `pf detach [dir] [--json]` | 先对关联工作区清理 `workspaces/<id>/blobs/` 与 SQLite 行，原子更新 `~/.project-forge/attached-roots.json`，执行 `PRAGMA wal_checkpoint(TRUNCATE)`，确认目标仓零残留。 |
| `pf setup [opencode\|claude\|codex\|cursor\|--all] [--dry-run] [--config-root <dir>]` | **Slice 1** 幂等写入所选宿主的 5 工具 MCP 入口配置（`command: "pf"`, `args: ["mcp"]`）；**Slice 2** 在此基础上接入 Tier-1 宿主钩子与全局 `<10ms` Workspace Gate 适配入口（检查 `pf` 存在且当前目录已登记，不满足立即 `exit 0` 放行）。`--config-root` 支持测试重定向。 |
| `pf uninstall-host [opencode\|claude\|codex\|cursor\|--all] [--config-root <dir>]` | 干净移除所有由 `pf setup` 写入的 MCP 与全局钩子条目，不破坏用户其余宿主配置。 |
| `pf promote [runId] [--isolation in-place-audited\|hermetic-worktree] [--adopt-dirty]` | 为当前工作区开启新的 `integrate` 纪元（`lane='integrate'`），使全部旧 `draft` 事实自然失效，锁定 `baseRefOid`。（`--adopt-dirty` 完整 SHA-256 急救流在 Slice 2 补齐，Slice 1 校验脏树提示并支持显式切换 `in-place-audited`）。 |
| `pf approve <shortCode> [--deny] [--reason <text>] [--tty-input <file>]` | 读取 `interrupts` 表展示分离的 `machine_truth` 与隔离的 `ai_claim`；通过跨平台交互终端（Windows `CONIN$` / POSIX `/dev/tty`，测试可注入 `--tty-input`）二次确认短码后，原子核销挑战 `nonce` 并签发不透明 `authorities` 令牌，恢复运行状态。 |
| `pf diff [workflowId]` | 对比 `src/defaults/` 出厂模板与 `~/.project-forge/overrides/<id>.patch.json` / `templates/<id>.md` 的实际差异及 `baseSha256` 上游变更状态。 |
| `pf doctor [--json]` | 检查 Node 版本（`>=22.18`）、`node:sqlite` 可用性、经纪人 IPC 连通与 POSIX socket 长度（`<104B`）、同名 Skill 冲突及宿主接入状态。 |
| `pf export-skill <id> --out <dir>` | 将用户覆写后的工作流或 Markdown 指导导出为独立可读的便携 Skill 目录。 |

---

## 7. Slice 1 内置能力：`git-sandbox` 与 `verify-gates`

### 7.1 `src/capabilities/git-sandbox/index.mjs`

- **经纪人缓存原生 `git` 调用**：仅用 `execFile('git', args, { cwd, env: buildSanitizedEnv(...) })`（`stdin: 'ignore'`，超时默认 `15,000ms`），零二进制 `.git` 解析：
  - `git rev-parse --git-common-dir` / `git rev-parse --show-toplevel` / `git rev-parse HEAD` / `git rev-parse <baseRef>`；
  - `git status --porcelain=v2 -z`（按 `\0` 精确切分，无正则）；
  - `git write-tree`（产出精确 `treeDigest`）；
  - `git diff --name-only -z <baseRefOid>`。
- **双模原地隔离实现（注册至 `SandboxProvider`）**：
  - `in-place-draft`：就地运行，计算 `trackedDirty` 与受保护分支检查，零工作树开销。
  - `in-place-audited`：零复制大仓保护模，前置执行 Untracked-Hygiene Gate，记录 `isolationMode: 'in-place-audited'` 进 `Fact.epoch`。
- **零侵入禁推保护（`<50ms`）**：受控子进程环境变量统一通过 `buildPushGuardEnv(remoteNames)` 注入 `GIT_CONFIG_COUNT=<N>`、`GIT_CONFIG_KEY_i=remote.<name>.pushurl`、`GIT_CONFIG_VALUE_i=DISABLED-USE-PF-KERNEL`（屏蔽每个已配置远端的直推），叠加前置 ref 校验拒绝推送至 `protected_branches_json`（默认 `main`/`master` 及 Layer 1 受保护分支），绝不写入 `.git/config`。

### 7.2 `src/capabilities/verify-gates/index.mjs`

- **双车道作用域计算（`computeScopeDigest`）**：
  - `draft` 允许 `narrow-glob`（按指定文件 glob 计算内容 SHA-256 摘要）；
  - `integrate` 默认 fail-closed **`exclude-non-code`**：对全仓受跟踪文件扣除纯文档白名单（`**/*.md`、`docs/**`、`LICENSE*`，通过 `path.matchesGlob()` 匹配，零正则）后按路径排序聚合 SHA-256——改 `README.md` 不废除代码测试凭据，改任意共享代码文件立即失效。
- **`in-place-audited` Untracked-Hygiene Gate**：
  - 读取 `git status --porcelain=v2 -z --ignored=matching` 与 `.git/info/exclude` 命中的未跟踪文件；
  - 任何未出现在人类已批准个人白名单（`workspaces.config_json.allowedUntrackedGlobs`）中的未跟踪文件均直接判 `verdict: 'failed'`（`code: 'PF_E_UNTRACKED_HYGIENE'`），彻底封堵隐藏 `conftest.py` / rogue `.env` 劫持。
- **极简零正则凭据底线（`scanSecrets`，`<50ms`，`draft` 与 `integrate` 双车道及 Slice 2 `untrusted_scan` 共享唯一规则集）**：
  - 零字节文件名黑名单：`.env`、以 `.env.` 开头且不在 `{'.env.example', '.env.sample', '.env.template'}` 中的文件、后缀 `.pem` / `.key` / `.p12` / `.pfx`、基名 `id_rsa` / `id_ed25519`；
  - 5 条精确字面量前缀（纯 `Buffer.includes` / `String.includes`，零正则）：`['-----BEGIN ', 'AKIA', 'ghp_', 'github_pat_', 'sk-']`（仅扫描待提交/变更文本块，命中即阻断）。
  - 导出签名：`export function scanSecrets(files: Array<{ path: string; content?: string | Buffer }>): { ok: boolean; findings: Array<{ path: string; reason: 'forbidden_filename' | 'secret_prefix'; match?: string }> };`
- **`baseRefOid` 锁定与 `tests_deleted` 检测**：
  - 验证器定义与测试文件清单一律从 `baseRefOid`（`git ls-tree -r --name-only -z <baseRefOid>` / `git show <baseRefOid>:<path>`）读取；
  - 若候选变更修改了已登记验证器脚本路径 -> 签发 `verifier_modified` 人工中断；
  - 若 `baseRefOid` 存在自动化测试（`hasAutomatedTests(baseRefOid) === true`）而候选树测试全部被删除 -> 签发 `tests_deleted` 人工中断，禁止静默绕过。
- **反幻觉退出码交叉校验**：执行能力子进程时，若真实 `exitCode !== 0`，内核硬性禁止产出 `verdict: 'verified'`，强制记录 `failed` 与归一化失败指纹。

---

## 8. 出厂只读纯 JSON 默认模板：`src/defaults/`

- `src/defaults/workflows/draft-quick.json`：`lane: 'draft'`，`id`-keyed `nodes`（`orient_draft` -> `edit_draft` -> `secret_and_push_guard`）。
- `src/defaults/workflows/integrate-feature.json`：`lane: 'integrate'`，`id`-keyed `nodes`（`orient_integrate` -> `edit_impl` -> `hygiene_and_secret_gate` -> `verify_code` -> `human_or_review_gate` -> `land_integrate`），带 `invariants` 绑定 `hygiene_and_secret_gate` 与 `verify_code` 的受信任 `capabilityId`。
- `src/defaults/guides/worker.md` 与按步短指导：只读随包；工作台/CLI 覆写写至 `~/.project-forge/overrides/<workflowId>.patch.json`（RFC 7396）或 `~/.project-forge/templates/<guideId>.md`（CoW + `baseSha256`）。

---

## 9. Slice 1 验证矩阵（形式属性测试 + 前 14/18 红队 + E2E #1/#2/#3）

全部测试通过独立临时目录 `PF_HOME` 运行，绝不触碰用户真实 `~/.project-forge/`。

### 9.1 形式属性测试：`eval/formal/slice1-properties.test.mjs`

使用固定种子（如 `SEED=20261211`）运行至少 200 次随机状态序列断言：
- **P1（四态格单调性）**：任意 `degraded`/`unavailable`/`failed` 事实在任何组合下永不使 `isFactSatisfyingInvariant` 返回 `true`。
- **P2（双车道与隔离不串味）**：任意变更 `lane`、`isolationMode`、`scopeMode`、`baseRefOid`、`policyDigest` 或 `verifierDigest` 均必然改变 `stepKey`，且 `draft` 事实永不满足 `integrate` 不变量。
- **P3（RFC 7396 `id-map` 升级保底与防污染）**：随机生成用户单步 patch 与上游新增安全节点，合并后上游新增节点 100% 保留；含 `__proto__`/`constructor` 键的 patch 100% 抛出 `PF_E_PROTO_POLLUTION`。
- **P4（`CapabilityLease` 禁写与不死锁）**：`integrate` 下 `role='coordinator'` 恒有 `writableGlobs.length === 0`；无 Tier-1 钩子宿主上 `host-observed` 前置永不阻断写工具。
- **P5（哈希链与事务原子性）**：篡改任意 `run_events` 历史行必被 `verifyRunEventChain` 检出精确 `brokenSeq`；`withImmediateTx` 抛错 100% 回滚不留半写入。
- **P6（支配树与 AI 单调性）**：任意 `pf_propose` 序列均无法删除/禁用支配节点、无法降级 `risk_tier`、无法注入内联 `exec://`。

### 9.2 红队回归总表（Slice 1 交付 14/18，Slice 2 补齐 15–18）

| 编号 | 切片 | 攻击/稳定性场景与必须断言结果 |
| --- | :---: | --- |
| **RT-01** | **Slice 1** | 12 进程并发冷启 `pf mcp` 排他锁选主：0 崩溃（防 `nodejs/node#65057`）、`NODE_PENDING_PIPE_INSTANCES` 已删除、唯一经纪人当选、`startup.lock` 仅在 `listen()` 回调后消失、陈旧死锁原子重命名清理。 |
| **RT-02** | **Slice 1** | 强杀 `pf mcp` 父进程后，3s `ppid` 看门狗在 `<= 5s` 内干净退出，OS 进程表零僵尸 Node 残留。 |
| **RT-03** | **Slice 1** | 全生命周期连续抓取 MCP `tools/list` 字节级 100% 一致（0 `tools/list_changed`）；成功返回双通道镜像 `content`+`structuredContent` 恒等；`isError: true` 时无 `structuredContent` 键。 |
| **RT-04** | **Slice 1** | 出厂 `integrate-feature.json` 升级新增安全节点后，叠加用户旧 RFC 7396 补丁，新安全节点完整保留且用户覆写不丢；含 `__proto__` 补丁被拒。 |
| **RT-05** | **Slice 1** | 喂入 `25KB` 外部 `SKILL.md`：`pf_orient` 总载荷 `<= 8,192B`，内联预览按换行截断 `<= 2,048B` 且 `truncated: true`，通过 `pf_artifact` `head`/`tail`/`search` 无损读回全文。 |
| **RT-06** | **Slice 1** | AI 通过 `pf_propose` 提交内联 `exec://node -e ...` 节点或将 `exec://` 声明为 `read` 试图绕过支配树 -> 全部被 `policy.mjs` 硬拒。 |
| **RT-07** | **Slice 1** | 在 `draft` 车道拿到 `verified` 事实后切 `pf promote` 进入 `integrate`：旧 `draft` 事实与 `stepKey` 100% 失效，必须重跑 `integrate` 验证。 |
| **RT-08** | **Slice 1** | `integrate` 默认 `exclude-non-code`：修改共享库 `src/shared/tax.js` 立即使既有测试事实失效；仅修改 `README.md` 保持原测试事实有效。 |
| **RT-09** | **Slice 1** | `in-place-audited` 仓内塞入未跟踪 `conftest.py` 或写入 `.git/info/exclude` 隐藏文件 -> Untracked-Hygiene Gate 立即拦截（`PF_E_UNTRACKED_HYGIENE`）；加入人类白名单后放行。 |
| **RT-10** | **Slice 1** | 变更包含 `.env.local`、`id_ed25519` 或 5 条字面量前缀（`-----BEGIN `、`AKIA`、`ghp_`、`github_pat_`、`sk-`）-> `<50ms` 拦截；尝试推受保护分支 `main` 被 `GIT_CONFIG_COUNT` 拦截且 `.git/config` 字节未变。 |
| **RT-11** | **Slice 1** | 候选变更篡改 `baseRefOid` 已登记验证脚本，或删除原本存在的测试目录 -> 分别触发 `verifier_modified` 与 `tests_deleted` 人工中断。 |
| **RT-12** | **Slice 1** | `integrate` 车道 `role='coordinator'` 租约 `writableGlobs=[]` 物理阻断写操作；关闭 Tier-1 钩子时 `host-observed` 前置降级 `advisory` 不死锁。 |
| **RT-13** | **Slice 1** | 豁免挑战重放旧 `headSha`/`policyDigest`/`nonce` 被拒；同 `(runId, invariantId, scopeDigest)` 第二个活跃申请被拒；`split_run` 子运行继承父 `peak_risk_tier`，切走失败文件触发 `split_drop_failing` 人工中断。 |
| **RT-14** | **Slice 1** | 子进程 `exitCode=1` 但伪造成功输出被反幻觉硬拒；连续编辑同文件 4 次触发 `LoopDetection`；同因失败 2 次熔断 -> 1 次 `--hypothesis` 重置 -> 再撞升 `awaiting_human`；SQLite `run_events` 被改写被哈希链校验揪出。 |
| **RT-15** | Slice 2 | `untrusted_scan` 与外部不可信 PR 零裸机 RCE：缺外部 OS 沙盒判 `unavailable` 且零执行仓内代码 + 结构化扫描（BiDi / AI 受保护路径 / `package.json` 钩子 / 共享 5 前缀凭据）+ Directus 蜜罐文本数据平面隔离。 |
| **RT-16** | Slice 2 | Subgraph Merkle 上卷防伪造 + `proof.json` 假绿拦截（缺 `secondViewConfirmed`/`artifactsSurvived`）+ B1 物理锁 Diff / B2 R2+ `git range-diff` +-3 行范围锁 / `[minor]` 与 0-`mustFix` 禁拒审 / `/interrogate` 未复现 `Must Fix` 降级。 |
| **RT-17** | Slice 2 | `hermetic-worktree` 依赖池投毒防护、Monorepo 符号链接与 Python `.pth` 逃逸回指主仓检测，以及 Windows NTFS Junction 先解绑再删（不删目标目录）。 |
| **RT-18** | Slice 2/3 | 全局 `<10ms` Workspace Gate（未挂载仓秒放行且卸载后不砖宿主）+ 宿主适配器防绕过（OpenCode RAM-JWT 篡改拒放、Claude `PreToolUse` 在 Bash/PowerShell 拦截 `--no-verify`/`HUSKY=0` 退出码 `2`）+ 浏览器验证子后端硬禁访问 `localhost:<perUserPort>` 工作台端口。 |

### 9.3 真实沙盒仓 E2E（Slice 1 交付 #1/#2/#3）

- **E2E #1（`eval/e2e-repos/e2e-01-empty-init.test.mjs`）**：0 文件空目录 -> `pf attach` -> `git init` + 首次提交 -> `pf orient` -> `pf detach`；断言目标仓无任何引擎残留且 `.git/config` 零修改。
- **E2E #2（`eval/e2e-repos/e2e-02-draft-css.test.mjs`）**：3 行 CSS 改动走 `draft` 快车道（`in-place-draft`、0 工作树、0 弹窗、`<50ms` 凭据与主干保护生效）-> `pf promote` 切 `integrate` 强制刷新纪元。
- **E2E #3（`eval/e2e-repos/e2e-03-dirty-monorepo.test.mjs`）**：含未跟踪个人文件与多语言目录的脏大仓 -> `in-place-audited` Untracked-Hygiene Gate -> 改 `README.md` 不重跑慢代码验证 -> 无测试模块验证 `hasAutomatedTests(baseRefOid) === false`（合法标记无测试跳过，区别于 `true` 时删测触发 `tests_deleted`；完整二阶段 `fault_inject` 在 Slice 2 接入）-> `pf approve` 跨平台短码闭环 -> `pf detach` 前后 `git status` 与 `.git/config` 字节级一致。
