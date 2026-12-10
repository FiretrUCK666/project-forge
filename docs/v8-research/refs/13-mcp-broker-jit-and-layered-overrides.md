# 深度调研 13（Wave 5A，AnySearch + EXA）：独立 MCP 进程架构、四宿主线级实证与零 `merge3` 分层覆写

> **TL;DR（核心结论）**
> 1. **抓出 3 个极致命的 Windows/Node 24 真实生产崩盘 Bug**：
>    - **`nodejs/node#65057`**：在 Node 22/24/26 Windows 上，多进程竞态 `listen('\\\\.\\pipe\\...')` 选主会在 `NODE_PENDING_PIPE_INSTANCES` 存在时触发 **`0xC0000005` 原生崩溃** → **绝不竞态 `listen()`**，必须先 `net.connect` + `fs.openSync(lockPath, 'wx')` 排他锁文件选主 + 清空 `NODE_PENDING_PIPE_INSTANCES` + `windowsHide: true`；
>    - **Windows 僵尸进程泄漏（`azure-devops-mcp#1598` 24 小时漏 312 个 Node、`oh-my-codex#1435` 漏 266 个）**：Windows 不会把孤儿重挂到 PID 1，`process.ppid !== initialPpid` 永不触发 → 必须在每个薄 stdio shim 同时挂 `stdin end/close` + `stdout EPIPE` + 每 3 秒 `process.kill(initialPpid, 0)`（跨 Win/POSIX 捕 `ESRCH`）；
>    - **SQLite 顺序锁死**：必须先 `new DatabaseSync(dbPath, { timeout: 5000 })` 再执行 `PRAGMA journal_mode = WAL`，否则并发冷开直接 `SQLITE_BUSY`。
> 2. **2026 四大宿主 MCP 线级协议分裂（极其关键！）**：
>    - **MCP `Prompts` 0/5 宿主允许模型自主读取**（仅人类 `/` 命令）→ 绝不用 MCP Prompts 投喂工单；
>    - **`content` vs `structuredContent` 彻底分裂**：**Claude Code 和 Codex 只读 `structuredContent`**，而 **OpenCode 和 Cursor 只读 `content` 文本**（且 Cursor 在 `isError: true` 时若带 `structuredContent` 会触发校验报错）→ 每次成功返回必须把完整结果**同时镜像写入 `content` 和 `structuredContent`**，`isError: true` 时仅返 `content` 文本且省略 `structuredContent`！
>    - **JIT 工单最佳投喂法**：`server.instructions` 压在 `<1,500` 字符内作为总指引 + 工具调用（`pf_orient`/`pf_step_begin`，在 Claude/Codex 实测 **24/24 首步遵从**）返回 `<=8KB` 当步指导与 `next_steps`；工具名严守 `^[a-z][a-z0-9_]{0,29}$`（适应 Cursor 60 字符上限），Schema 禁用 `$ref`/`anyOf`/`oneOf`。
> 3. **克制 MCP 代理边界（避开万丈深渊）**：通用 Meta-MCP 代理存在冷启超时、10GB 内存泄漏、`stderr: 'pipe'` 64KB 死锁、OAuth CSRF 漏洞与 `list_changed` 风暴——**不要代理 `github`/`figma` 等通用外部 MCP**，让宿主 IDE 直连它们，`pf` 只在需要截获并记录确定性验证证据时才按需拉起受控后端（配懒启动、排干 `stderr` 环形缓冲、最长前缀匹配与 `<5s` 崩溃熔断）。
> 4. **零 `merge3` 解决“出厂默认模板 vs 用户工作台魔改”**：出厂模板只读留在 npm 包内；结构化配置用 **25 行 RFC 7396 JSON Merge Patch**（`null` 表示禁用/删除，编辑时只存差量补丁）放 `~/.project-forge/overrides/`；Markdown 提示词用**整文件写时复制 + `baseSha256`**；升级后 `factorySha256 !== baseSha256` 绝不强行合并，工作台弹非破坏性「上游有更新」徽章给 3 按钮（保留我的 / 重置新版 / 对比差异）。

---

## 1. 薄 Stdio Shim + 单实例本地经纪人（Node 24 零僵尸架构）

```text
OpenCode / Claude Code / Codex
   ├── [pf mcp] 薄 stdio shim 1 ──┐
   ├── [pf mcp] 薄 stdio shim 2 ──┼── IPC (Win: \\.\pipe\pf-broker-<hash> | POSIX: <runtime>/pf-broker.sock)
   └── [pf mcp] 薄 stdio shim N ──┘         │
                                            ▼
                                 [pf broker]（detached, windowsHide: true, 清 NODE_PENDING_PIPE_INSTANCES）
                                    ├── 唯一持有 node:sqlite DatabaseSync({ timeout: 5000 }) + WAL
                                    ├── 持有本地 HTTP/SSE 工作台
                                    └── activeLeases===0 超过 idleTtlMs -> wal_checkpoint(TRUNCATE) + 优雅退出
```

- **选主防撞铁律（避开 `nodejs/node#65057`）**：(1) 先 `net.connect` 试连并 `ping`；(2) 连不上再用 `fs.openSync(lockPath, 'wx')` 抢排他启动锁（存在则用 `process.kill(pid, 0)` 验活并清僵尸锁，退避 50–150ms 重试）；(3) 唯一胜者拉起 `pf broker` 后删锁；(4) POSIX 仅在持锁且确认无监听后才 unlink 旧 `.sock`（路径 `<104` 字节防 macOS 截断）。
- **零僵尸双保险**：每个 `pf mcp` shim 必挂 `stdin end/close`、`stdout EPIPE`、`SIGINT`/`SIGTERM`、以及每 3 秒 `process.kill(initialPpid, 0)` 检测 `ESRCH`（彻底修复 Windows 不重挂孤儿与继承管道句柄泄漏）。

---

## 2. 四大宿主 MCP 线级实证与 JIT 工单投喂铁律

基于 2026 下半年三大线级实测（Spirit Room 2026-10、Unfold 12 客户端审计 2026-09、HarnessNotes 2026-12）：
1. **绝不用 MCP `Prompts`**（Claude/OpenCode 仅给人敲 `/`、Codex 不支持），**不依赖模型主动调 `Resources`**；
2. **`server.instructions` 严格 `<1,500` 字符**，只声明唯一入口规则：动工前必调 `pf_orient`（含 `runId`/`role` 解决子代理无上文问题）；
3. **双通道镜像返回**：成功时 `content: [{ type: 'text', ... }]` 与 `structuredContent` 填**完全一致的完整内容**（兼顾 Claude/Codex 只读 `structuredContent` 与 OpenCode/Cursor 只读 `content`）；`isError: true` 时**只返 `content` 并省略 `structuredContent`**（防 Cursor `160503` 崩盘）；
4. **最小公分母契约**：单次工单载荷 `<=8KB`；工具名严格 `pf_<verb>_<noun>`（`^[a-z][a-z0-9_]{0,29}$`）；禁用 `$schema`/`$ref`/`anyOf`/`oneOf`/`allOf`/联合空类型，单工具 Schema `<4KB`；HTTP 端同时兼容 `2026-07-28` 与 `2025-11-25`/`2025-06-18` 并原样回显客户端协商版本。

---

## 3. 克制代理边界（绝不重造臃肿 Meta-MCP 网关）

- **定位纠偏**：`github`、`figma`、`context7` 等外部通用 MCP 让宿主 IDE 直连即可，`pf` **不做万能 OAuth 代理网关**（避开 `metamcp` OAuth CSRF 漏洞、`10GB` 内存泄漏、`envoyproxy#1924` `list_changed` 风暴和 60 字符工具名截断）；
- **仅在验证取证场景受控拉起子后端**（如浏览器/测试验证）：采用磁盘冷目录缓存 + 单例 `Promise` 合并首调 + 持续排干子进程 `stderr` 入有界环形缓冲（1MiB/后端）+ 最长前缀路由 + `<5s` 快退熔断 + 显式拒收不支持的 `elicitation`/`sampling`。

---

## 4. 零 `merge3` 的出厂模板 + 用户覆写方案

- **结构化流程/步骤配置（JSON）**：出厂只读放 npm 包 `src/defaults/`；用户工作台修改后计算 `makeMergePatch(factory, edited)`，仅将极简 **RFC 7396 JSON Merge Patch**（~25 行，含 `null`/显式 `disabled_ids`）写入 `~/.project-forge/overrides/`；
- **Markdown 步骤指导**：仅当用户点「自定义」时整文件 Copy-on-Write 到 `~/.project-forge/templates/<id>.md` 并记 `{ baseVersion, baseSha256 }`；
- **无痛升级**：升级新版 `project-forge` 后对比 `factorySha256 !== baseSha256`——绝不自动合并产生 `<<<<<<<` 残骸，工作台显示「上游有更新」徽章并给 3 个一键按钮：**保留我的 / 重置新版 / 对比差异**。
