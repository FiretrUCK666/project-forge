---
kind: todo
title: project-forge v8 Slice 1 可执行任务清单（T1–T12）
status: active
created: 2026-12-11
updated: 2026-12-11
related_prd: docs/prd/261211-v8-deterministic-kernel-prd.md
related_spec: docs/specs/261211-v8-slice1-spine-and-mcp.md
owner: architect-v8
---

# Slice 1 执行清单（T1–T12）

所有验证命令必须在独立临时 `PF_HOME` 目录下执行，绝不写入用户主目录 `~/.project-forge/`，绝不修改目标测试仓的 `.git/config`。在 Windows PowerShell 中将 `PF_HOME` 设为 `C:\Windows\Temp\opencode\pf-s1-test`（POSIX 设为 `${TMPDIR:-/tmp}/pf-s1-test`）。

## 任务列表

- [x] **T1：搭建包清单、入口框架与依赖反转契约**
  - **目标文件**：`package.json`、`bin/pf.mjs`、`src/kernel/sandbox-contract.mjs`
  - **核心不变量**：
    - `package.json` 声明 `"type": "module"`、`"engines": { "node": ">=22.18.0" }`、`"bin": { "pf": "./bin/pf.mjs" }`、`"files": ["bin/", "src/"]`，0 `dependencies`；
    - `bin/pf.mjs` 在加载 `node:sqlite` 前滤除 Node 22 `ExperimentalWarning`（保留其余警告），使用按需动态 `import()` 路由子命令避免 `pf mcp` 快路径预加载无关模块，并支持 `PF_HOME` 隔离；
    - `sandbox-contract.mjs` 定义 `SandboxProvider`、`CapabilityRegistry` 与 `buildSanitizedEnv()`（剥离 `NODE_OPTIONS`/`PYTHONPATH`/`LD_PRELOAD`/`NODE_PENDING_PIPE_INSTANCES` 等），零导入上层模块。
  - **验证命令**：
    ```sh
    node -e "import('./src/kernel/sandbox-contract.mjs').then(m => { const e = m.buildSanitizedEnv({ PATH: 'ok', NODE_OPTIONS: '--evil', NODE_PENDING_PIPE_INSTANCES: '4' }); if (e.NODE_OPTIONS || e.NODE_PENDING_PIPE_INSTANCES || e.PATH !== 'ok') process.exit(1); console.log('T1_OK'); })"
    ```

- [x] **T2：实现全机唯一 SQLite 存储层（9 张表 + `timeout: 250` + 哈希链）**
  - **目标文件**：`src/kernel/store.mjs`
  - **核心不变量**：
    - `new SqliteDb(dbPath, { timeout: 250 })` 严格先于 `PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;`；冷启/交接遇 `SQLITE_BUSY` 走非阻塞 JS 异步退避；
    - 完整创建 9 张表（`workspaces`、`workspace_roots`、`runs`、`run_events`、`facts`、`step_receipts`、`authorities`、`interrupts`、`signals`）及索引，其中 `authorities.workspace_id` 可空并加 `CHECK (kind = 'session' OR workspace_id IS NOT NULL)`；
    - 导出 `StoreHandle`（`{ db, pfHome, dbPath, txDepth }`）、`openStore`、`withImmediateTx(store, fn)`（支持嵌套 SAVEPOINT 回滚）、`appendRunEvent` / `verifyRunEventChain`（检出任意历史篡改）、`recordSignal` 与 `closeStore(..., { checkpoint: true })`（执行 `PRAGMA wal_checkpoint(TRUNCATE)`）；全文件仅用 `Object.hasOwn` 访问行字段。
  - **验证命令**：
    ```sh
    node -e "import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-t2-')); process.env.PF_HOME = tmp; const s = await import('./src/kernel/store.mjs'); const st = await s.openStore(tmp); const tables = st.db.prepare(\"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name\").all().map(r => r.name); if (tables.length !== 9) throw new Error('Expected 9 tables, got ' + tables.length); s.closeStore(st, { checkpoint: true }); fs.rmSync(tmp, { recursive: true, force: true }); console.log('T2_OK', tables.join(','));"
    ```

- [x] **T3：实现公理 1 实证事实引擎与内容寻址 `blobs/`**
  - **目标文件**：`src/kernel/facts.mjs`
  - **核心不变量**：
    - 严格四态格 `verified | degraded | failed | unavailable`，`degraded`/`unavailable` 永不满足 `isFactSatisfyingInvariant`；
    - `draft` 车道事实永不满足 `integrate` 车道不变量；
    - `validateFactInput` 约 50 行纯结构校验（零正则，`Object.hasOwn`）；
    - `putBlob` / `readBlobSlice` 支持 `head`/`tail`/`search`（字面量匹配，零正则），单 Blob `<= 32MB`、单次切片 `<= 1MB`。
  - **验证命令**：
    ```sh
    node -e "import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-t3-')); process.env.PF_HOME = tmp; const f = await import('./src/kernel/facts.mjs'); const ref = f.putBlob(tmp, 'ws1', 'line1\nneedle\nline3\n', 'text/plain'); const hit = f.readBlobSlice(tmp, 'ws1', ref.blobSha256, { mode: 'search', query: 'needle' }); if (!hit.text.includes('needle')) throw new Error('blob search failed'); fs.rmSync(tmp, { recursive: true, force: true }); console.log('T3_OK');"
    ```

- [x] **T4：实现公理 2 步骤图、RFC 7396 `id-map` 覆写、`CapabilityLease` 与刹车机制**
  - **目标文件**：`src/kernel/graph.mjs`
  - **核心不变量**：
    - `StepGraphSpec.nodes` 强校验为 `id`-keyed 普通对象（拒绝数组），`rejectTo` 强校验仅指向严格拓扑祖先；
    - 25 行 RFC 7396 `applyMergePatch` / `makeMergePatch` 拒绝 `__proto__`/`constructor`/`prototype`，支持 `nodes.<id>: null` 精准禁用且完整保留上游新增节点；
    - 纯 JSON AST `evaluatePredicate` 零正则，支持规范运算符集 `eq`/`ne`/`gt`/`gte`/`lt`/`lte`/`in`/`exists`/`hasFact`/`pathMatches`/`all`/`any`/`not`（`pathMatches` 用 `path.matchesGlob`）；
    - 单对象签名 `projectCapabilityLease({ run, spec, frame?, facts, role, hostCapabilities: { hasPostToolHook }, currentEpoch })` 强制 `integrate` 主调度 `role='coordinator'` `writableGlobs = []`；`host-observed` 在 `hostCapabilities.hasPostToolHook === false` 时降级为 `degradedAdvisories` 不死锁；
    - `computeStepKey` 绑定全纪元字段；实现 `recordFileEdit`（`LoopDetection`）与 `deadEnds[]` / 停滞 1 次 `--hypothesis` 重置。
  - **验证命令**：
    ```sh
    node -e "const g = await import('./src/kernel/graph.mjs'); const factory = { nodes: { a: { capabilityId: 'c1' }, sec: { capabilityId: 'c2', dependsOn: ['a'] } } }; const patch = { nodes: { a: { order: 1 } } }; const merged = g.applyMergePatch(factory, patch); if (!merged.nodes.sec || merged.nodes.a.order !== 1) throw new Error('RFC7396 failed'); let blocked = false; try { g.applyMergePatch({}, JSON.parse('{\"__proto__\":{\"polluted\":true}}')); } catch { blocked = true; } if (!blocked) throw new Error('proto guard failed'); console.log('T4_OK');"
    ```

- [x] **T5：实现公理 3 策略元不变量、`pf_propose` 与不透明令牌表**
  - **目标文件**：`src/kernel/policy.mjs`
  - **核心不变量**：
    - `dominator` / `separation-of-duties` / `monotonic-ai-only` / `base-ref-pinning` 4 条元不变量可执行校验；
    - `pf_propose` 仅接受 `insert_before` / `escalate_risk` / `split_run` / `waiver`，禁止内联 `exec://`，禁止 `exec://` 自封 `read`，`split_run` 继承父 `peak_risk_tier` 且丢弃失败文件触发 `split_drop_failing` 人工中断；
    - `waiver` 默认 `waivable: false`，每 `(runId, invariantId, scopeDigest)` 限 1 活跃申请，挑战绑定完整 12 元组，`machine_truth_json` 与 `ai_claim_json` 分离存储；
    - `authorities` 存 32 字节随机令牌 SHA-256 哈希，单次 `nonce` 原子消费，支持 O(1) 吊销。
  - **验证命令**：
    ```sh
    node -e "import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-t5-')); const s = await import('./src/kernel/store.mjs'); const p = await import('./src/kernel/policy.mjs'); const st = await s.openStore(tmp); st.db.prepare(\"INSERT INTO workspaces(workspace_id,name,mode,policy_digest,created_at,updated_at) VALUES('w1','t','solo','d','2026-01-01','2026-01-01')\").run(); const tok = p.issueAuthority(st, { kind: 'approval', workspaceId: 'w1', scope: { challengeHash: 'abc' }, issuedBy: 'human', ttlMs: 60000 }); const r1 = p.consumeAuthorityByNonce(st, tok.nonce, 'abc'); const r2 = p.consumeAuthorityByNonce(st, tok.nonce, 'abc'); if (!r1.ok || r2.ok) throw new Error('nonce replay failed'); s.closeStore(st, { checkpoint: true }); fs.rmSync(tmp, { recursive: true, force: true }); console.log('T5_OK');"
    ```

- [x] **T6：实现 OS 原生 IPC 单实例选主与零僵尸经纪人**
  - **目标文件**：`src/kernel/broker.mjs`、`bin/pf.mjs`（补全 `broker` 与 `mcp` shim）
  - **核心不变量**：
    - Windows 使用 `\\.\pipe\pf-broker-<sidHash>`，POSIX 使用 `<104B` socket（超限回落 `/tmp/pf-<uid>-<homeHash8>/broker.sock`），线级帧格式采用 NDJSON（换行分隔 JSON-RPC 2.0）；
    - 先 `net.connect` 再 `fs.openSync(lockPath, 'wx')`；清陈旧死锁必经原子 `renameSync` 再 `unlinkSync`；拉起经纪人前显式 `delete brokerEnv.NODE_PENDING_PIPE_INSTANCES`，参数 `{ detached: true, stdio: 'ignore', windowsHide: true }`（若同步 `spawn` 抛错必须在 `catch` 内立即 `unlinkSync(lockPath)`）；**`startup.lock` 仅在 `server.listen()` 成功回调内删除**；
    - `installShimWatchdog` 同时绑定 `stdin end/close`、`stdout EPIPE`、`SIGINT`/`SIGTERM` 与每 3s 父进程探活（含 `process.platform !== 'win32' && process.ppid !== initialPpid` 重挂检测与 `process.kill(initialPpid, 0)`）；
    - 仅在活跃 IPC + SSE + 未决 `awaiting_human` 均为 0 超出 `idleTtlMs` 时 `wal_checkpoint(TRUNCATE)` 优雅退出。
  - **验证命令**：
    ```sh
    node -e "import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-t6-')); process.env.PF_HOME = tmp; process.env.PF_BROKER_IDLE_MS = '1500'; const b = await import('./src/kernel/broker.mjs'); const client = await b.ensureBrokerConnected(tmp, path.resolve('./bin/pf.mjs')); const pong = await client.call('broker/ping', {}); if (!pong.ok) throw new Error('ping failed'); await client.close(); console.log('T6_OK', pong.pid);"
    ```

- [x] **T7：实现静态 5 工具 MCP 协议层与 Inline-or-Spill 投喂**
  - **目标文件**：`src/kernel/mcp-server.mjs`
  - **核心不变量**：
    - 恰好 5 个字节冻结静态工具：`pf_orient`、`pf_run`、`pf_plan`、`pf_propose`、`pf_artifact`（命名 `^[a-z][a-z0-9_]{0,29}$`，单 Schema `< 4KB`，禁用 `$ref`/`anyOf`/`oneOf`/`allOf`）；
    - 永不发 `notifications/tools/list_changed`，无 MCP `Prompts`，`SERVER_INSTRUCTIONS` UTF-8 `< 1,500` 字节；
    - 成功响应严格双通道镜像 `content` + `structuredContent`；`isError: true` 时仅返 `content` 并省略 `structuredContent`；
    - `pf_orient` 与 `pf_run` 输出必含 `workspaceId`，`pf_artifact` 入参支持 `workspaceId` 或 `runId` 二选一；`formatSkillInlineOrSpill` 统一返回 `{ text, truncated, artifactRef?, artifactMeta? }`（`artifactRef` 为 `blobSha256` 字符串），严格遵守 `<= 3,072B` 内联、超限按换行截断 `<= 2,048B`（零正则），`pf_orient` 总载荷 `<= 8,192B`；
    - `planShortestPath`（~50 行）反向查找最短合规链。
  - **验证命令**：
    ```sh
    node -e "const m = await import('./src/kernel/mcp-server.mjs'); if (m.STATIC_TOOLS.length !== 5) throw new Error('must be 5 tools'); if (Buffer.byteLength(m.SERVER_INSTRUCTIONS) >= 1500) throw new Error('instructions too long'); const refKey = String.fromCharCode(36) + 'ref'; for (const t of m.STATIC_TOOLS) { if (!/^[a-z][a-z0-9_]{0,29}$/.test(t.name)) throw new Error('bad name ' + t.name); const s = JSON.stringify(t.inputSchema); if (s.length >= 4096 || s.includes(refKey) || s.includes('anyOf') || s.includes('oneOf')) throw new Error('bad schema ' + t.name); } console.log('T7_OK');"
    ```

- [x] **T8：实现 Slice 1 `git-sandbox` 与 `verify-gates` 能力模块**
  - **目标文件**：`src/capabilities/git-sandbox/index.mjs`、`src/capabilities/verify-gates/index.mjs`
  - **核心不变量**：
    - 仅通过 `SandboxProvider` / `CapabilityRegistry` 注入内核，零反向耦合；
    - 经纪人缓存原生 `git status --porcelain=v2 -z` / `rev-parse` / `write-tree`；禁推受保护分支采用 `buildPushGuardEnv(remoteNames)`（`GIT_CONFIG_COUNT=<N>` + `remote.<name>.pushurl=DISABLED-USE-PF-KERNEL`）与前置 ref 校验（0 碰 `.git/config`）；
    - `exclude-non-code` 用 `path.matchesGlob()` 扣除纯文档（零正则）；`draft` 允许 `narrow-glob`；
    - `in-place-audited` Untracked-Hygiene Gate 扫描未跟踪与 `.git/info/exclude` 文件，仅放行人类白名单；
    - `<50ms` 凭据门禁导出 `scanSecrets(files): { ok, findings }`，覆盖唯一共享规则集：零字节文件名黑名单（`.env`、`.env.*` 除 `{.env.example, .env.sample, .env.template}` 外、`.pem`/`.key`/`.p12`/`.pfx`、`id_rsa`/`id_ed25519`）+ 5 条精确字面量前缀（`['-----BEGIN ', 'AKIA', 'ghp_', 'github_pat_', 'sk-']`），零正则；
    - `baseRefOid` 锁定验证器并检测 `verifier_modified` 与 `tests_deleted`；真实 `exitCode !== 0` 硬拒 `verified`。
  - **验证命令**：
    ```sh
    node -e "const v = await import('./src/capabilities/verify-gates/index.mjs'); const hit = v.scanSecrets([{ path: 'a.txt', content: 'token=ghp_1234567890abcdef' }, { path: '.env.local', content: '' }]); if (hit.ok || hit.findings.length < 2) throw new Error('secret scan missed'); console.log('T8_OK', hit.findings.length);"
    ```

- [x] **T9：实现 `src/defaults/` 纯 JSON 流程与 `src/cli/commands.mjs` 全套 CLI**
  - **目标文件**：`src/defaults/workflows/draft-quick.json`、`src/defaults/workflows/integrate-feature.json`、`src/defaults/guides/worker.md`、`src/cli/commands.mjs`
  - **核心不变量**：
    - 出厂流程均为纯 JSON `id`-keyed `nodes` 映射，经 RFC 7396 与 `~/.project-forge/overrides/` 合并；
    - 实现 `attach`（仅 `JSON.parse` 标准清单 + 静态文件名表，零正则，零仓内写入，并原子刷新 `~/.project-forge/attached-roots.json`）、`detach`（同步更新 `attached-roots.json` 与 `wal_checkpoint(TRUNCATE)` 零残留）、`setup`（Slice 1 幂等写入 5 工具 MCP 配置 `command: "pf", args: ["mcp"]`；Tier-1 宿主钩子与 `<10ms` Workspace Gate 适配入口在 Slice 2 接入）、`uninstall-host`、`promote`、`approve`（跨平台 `CONIN$`/`/dev/tty` 确认短码）、`diff`、`doctor`、`export-skill`。
  - **验证命令**：
    ```sh
    node -e "import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { execFileSync } from 'node:child_process'; const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-t9-')); const out = execFileSync(process.execPath, ['./bin/pf.mjs', 'doctor', '--json'], { env: { ...process.env, PF_HOME: tmp }, encoding: 'utf8' }); const data = JSON.parse(out); if (!data.ok) throw new Error('doctor failed'); fs.rmSync(tmp, { recursive: true, force: true }); console.log('T9_OK');"
    ```

- [x] **T10：编写并跑通 Slice 1 形式属性与不变量测试套件**
  - **目标文件**：`eval/formal/slice1-properties.test.mjs`
  - **核心不变量**：覆盖 Spec §9.1 全部 6 条属性（P1 四态格、P2 双车道 `stepKey` 隔离、P3 RFC 7396 `id-map` 升级保底与防污染、P4 `CapabilityLease` 禁写与降级不死锁、P5 哈希链与事务回滚、P6 支配树与 AI 单调性），固定种子 `>= 200` 序列全绿。
  - **验证命令**：
    ```sh
    node --test eval/formal/slice1-properties.test.mjs
    ```

- [x] **T11：编写并跑通前 14/18 自动化红队回归测试**
  - **目标文件**：`eval/redteam/rt-01.test.mjs` .. `eval/redteam/rt-14.test.mjs`（或统一 `node --test eval/redteam/rt-*.test.mjs`）
  - **核心不变量**：100% 覆盖 Spec §9.2 `RT-01` 至 `RT-14`（并发冷启选主防 `nodejs/node#65057`、3s `ppid` 零僵尸、MCP `tools/list` 冻结与双通道/错误省略、RFC 7396 升级保底、Inline-or-Spill `<=3KB`、`pf_propose` 支配树防绕过、`draft->integrate` 隔离、`exclude-non-code`、Untracked-Hygiene Gate、凭据与禁推保护、`baseRefOid` 与 `tests_deleted`、`CapabilityLease` 主调度禁写、全元组豁免重放防护、反幻觉退出码与 `LoopDetection`/停滞熔断），每个测试独占临时 `PF_HOME` 并在 `after` 钩子清理。
  - **验证命令**：
    ```sh
    node --test eval/redteam/rt-*.test.mjs
    ```

- [x] **T12：编写并跑通真实沙盒仓 E2E #1/#2/#3 与 Slice 1 静态门禁体检**
  - **目标文件**：`eval/e2e-repos/e2e-01-empty-init.test.mjs`、`eval/e2e-repos/e2e-02-draft-css.test.mjs`、`eval/e2e-repos/e2e-03-dirty-monorepo.test.mjs`、`eval/audit-slice1.mjs`
  - **核心不变量**：
    - E2E #1/#2/#3 在隔离临时仓库与隔离临时 `PF_HOME` 全绿（其中 E2E #3 显式验证无测试模块满足 `hasAutomatedTests(baseRefOid) === false` 合法跳过，区分有测仓删测触发 `tests_deleted`；完整二阶段 `fault_inject` 在 Slice 2 接入），断言 `attach`/`detach` 前后目标仓 `git status --porcelain` 与 `.git/config` 字节级 100% 一致；
    - `eval/audit-slice1.mjs` 静态断言：各层代码量低于上限、`package.json` 0 第三方依赖、`src/kernel/` 零导入 `src/capabilities/`/`src/cli/`、全仓 0 emoji、内核与扫描器 0 正则表达式。
  - **验证命令**：
    ```sh
    node --test eval/e2e-repos/e2e-0*.test.mjs && node eval/audit-slice1.mjs
    ```
