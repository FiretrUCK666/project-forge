# 第二轮独立红队复测战报（Round 2 Adversarial Verification）

> **TL;DR（核心结论）**
> 1. **实测本机环境**：本机已安装 **`Node.js v24.22.3`（内置 SQLite `3.54.1`）**，`import('node:sqlite')` 零参数、零警告即开即用，且原生内置 `path.matchesGlob()`（零自写 glob 正则）。
> 2. **复测裁定**：v2 的 4 公理架构大方向完全正确（无需推倒重来），但两路独立红队在 v2 上精准揪出了 **5 个新 `CRITICAL` + 4 个 `HIGH` + 6 个实现级硬缺陷**，已全部根治并合入 **`design/01..05` v2.1 定稿**，达成 **`CRITICAL = 0`、`HIGH = 0`、`GO`（可正式升格 `docs/prd/`）**。
> 3. **红队 1（安全与逻辑）打掉的 5 个新 `CRITICAL`**：
>    - 未鉴权 `localhost:4810` + Playwright 预设可被 AI 自点删门禁，且固定端口在共享 VDI 撞车 → 改按 OS 用户哈希分配固定端口 + 削弱门禁/放行 MCP 强制过人审 + Playwright 预设硬禁访问工作台端口；
>    - `scopeDigest` 间接依赖盲区（改共享工具漏失效）→ `integrate` 默认 fail-closed `exclude-non-code`（全仓扣除纯文档）；
>    - `in-place-guarded` 与 `git worktree add --detach` 打架（且 NTFS 无 CoW）→ 诚实拆为 `hermetic-worktree` 与 `in-place-audited`（零复制 + 未跟踪白名单强扫）；
>    - `draft → integrate` `stepKey` 串味与草稿禁推底线缺失 → 把 `lane`/`isolationMode` 编进 `Fact.epoch` 与 `stepKey` + 显式 `pf promote` + `<50ms` 禁推主干与零字节防泄密底线；
>    - 残留 `git config --local pf.workspaceId` 再次撞死 Codex 只读 `.git/` → 彻底删除，改用 SQLite 只读映射 `realpath(gitCommonDir)`。
> 4. **红队 2（实测、预算、零正则与消融严谨度）打掉的 6 个硬缺陷**：
>    - 补齐 `node:sqlite` 2026 五大运行约束（`Database ?? DatabaseSync` 兼容 Node 24/26、`withImmediateTx` SAVEPOINT、`Object.hasOwn`、单连接防 5s 事件循环卡死、`pf detach` 前 `wal_checkpoint(TRUNCATE)` 防 Windows `EBUSY`）；
>    - 拆解 `store-sandbox.mjs` 上帝文件为 4 个单职责模块，用依赖反转消灭 `kernel -> capabilities` 隐藏环；
>    - 诚实校准核心体量为 **`~14.5K–16.0K` 行（硬上限 17K，仍比 v7 瘦身 93%）**，砍掉 1,617 行手写二进制 `.git` 解析，工作台拆成 3 个零构建静态文件（`index.html`/`app.js`/`style.css` + PWA，预留极轻 Tauri 壳接口）；
>    - 彻底堵死 4 处偷偷回流的正则门（`SimpleCondition` 改纯 JSON AST、`untrusted_scan` 删 `PROMPT_INJECTION_RE` 改 BiDi + 路径交集 + `JSON.parse`、凭据核心只留零字节文件名 + 5 精确前缀、严禁 `pf attach`/`SKILL.md` 正则解析）；
>    - 为 `eval/ablation/` 加上 **零 LLM 裁判的确定性参考神谕（Reference Oracle）** + 30 题 5 分层 + 双档模型 + 量化保留/删除阈值，并锁定 **3 切片垂直落地路线**。

---

## 一、Round 1 缺陷闭环复核 + Round 2 新问题根治总账

| 编号 | 来源 | 级别 | 问题描述 | v2.1 根因闭合方案（零补丁） | 状态 |
| --- | --- | :---: | --- | --- | :---: |
| **NEW-C1** | 红队 1 | `CRITICAL` | 未鉴权 `localhost:4810` 可被 `curl`/Playwright 预设自点删门禁；共享 VDI 撞端口 | 按 OS 用户 SID/UID 哈希分配确定性端口（`4810 + uidHash % 1000`）；所有删减门禁/放行 MCP 的操作强制过人类认证；浏览器类 MCP 预设硬禁访问本机工作台端口 | **已闭环（v2.1）** |
| **NEW-C2** | 红队 1 | `CRITICAL` | `scopeGlobs` 漏掉跨目录传递依赖（改 `shared/tax.ts` 未失效 `billing` 测试） | 改为 fail-closed 三档 `scopeMode`：`integrate` 默认 `exclude-non-code`（全仓扣除 `**/*.md`/`docs/**`/`LICENSE*`），或经依赖图验证的 `transitive-cone`；`narrow-glob` 仅限 `draft` 车道 | **已闭环（v2.1）** |
| **NEW-C3** | 红队 1 | `CRITICAL` | `in-place-guarded` 与 `git worktree add --detach` 冲突；NTFS 无 CoW reflink | 诚实拆分 `integrate` 验证双模：`hermetic-worktree`（分离工作树 + 锁文件/依赖库摘要核验）与 `in-place-audited`（零复制 + 未跟踪/exclude 个人白名单强扫，记录 `isolation` 进 `Fact.epoch`） | **已闭环（v2.1）** |
| **NEW-C4** | 红队 1 | `CRITICAL` | `stepKey` 漏 `lane`/`isolationMode` 致 `draft` 绿灯串进 `integrate`；`draft` 无禁推主干底线 | `Fact.epoch` 与 `stepKey` 硬绑定 `lane` 与 `isolationMode`；显式 `pf promote` 切道；`draft` 车道保留 `<50ms` 禁推受保护分支 + 零字节 `.env*`/5 前缀凭据底线 | **已闭环（v2.1）** |
| **NEW-C5** | 红队 1 | `CRITICAL` | `git config --local pf.workspaceId` 污染 `.git/config` 且撞死 Codex 只读 `.git/` | 彻底删除 `git config` 写入，仓外 `kernel.sqlite` `workspace_roots` 直接以只读 `realpath(gitCommonDir)` 或 `realpath(rootDir)` 映射 | **已闭环（v2.1）** |
| **NEW-H1** | 红队 1 | `HIGH` | `design/03` §2.3 `design-parity` 示例 `fix` 是 `diff` 后代却被 `rejectTo`（违规环）且含内联 `exec://` | 改写为严格祖先拓扑：`baseline -> fix (when attempt>0) -> capture -> diff (rejectTo: fix)`，全部节点引用已登记 `capabilityId` | **已闭环（v2.1）** |
| **NEW-H2** | 红队 1 | `HIGH` | `pf-kernel` 单实例 IPC 协议、启动竞态、空闲休眠断 SSE、Codex 沙盒不可达 CLI 未定义 | Windows 走当前用户 DACL 命名管道 `\\.\pipe\pf-kernel-<sidHash>`、POSIX 走 `0600` Unix socket（`listen()` 原子选主）；有活跃 SSE/MCP/`awaiting_human` 绝不休眠；Codex 等 OS 沙盒强制走宿主侧 5 工具 stdio MCP 桥 | **已闭环（v2.1）** |
| **NEW-H3** | 红队 1 | `HIGH` | 0-YAML 纯 Markdown `SKILL.md` 与 Axiom 1 `unverified-claim` 语义冲突 | 显式区分 `advisory`（0-YAML 建议步骤，不阻断）与 `verified`（带 `.pf.json` 校验或人工签批，可作合入硬卡点） | **已闭环（v2.1）** |
| **NEW-H4** | 红队 1 | `HIGH` | 人类自由编辑工作台 vs Layer 1 团队策略不可削弱矛盾 | 区分 **Solo 工作区**（全权编辑）与 **Team 托管工作区**（Layer 1 带锁标记，改团队红线走策略仓 PR 或限时豁免，Layer 2 个人步骤自由开关）；外部策略仓锚定独立 `policyRefOid` | **已闭环（v2.1）** |
| **R1–R5** | 红队 2 | `HIGH` | `node:sqlite` 无 `.transaction()`、null 原型行、Node 22 警告 / Node 26 改名、5s 同步锁卡事件循环、Windows `pf detach` `-wal` 占句柄 | `Database ?? DatabaseSync` 兼容垫片、Node 24 LTS 推荐底线（Node 22 禁警告）、`withImmediateTx` SAVEPOINT、`Object.hasOwn`、仅 broker 单连接 RW（`busy_timeout <= 250ms`）、`detach` 前 `wal_checkpoint(TRUNCATE) + close()` | **已闭环（v2.1）** |
| **LOC/DI** | 红队 2 | `HIGH` | `store-sandbox.mjs` 5 责上帝文件 + `kernel -> capabilities` 隐环 + `console.html`/预算低估 | 拆成 `store.mjs`/`broker.mjs`/`sandbox-contract.mjs`/`mcp-proxy.mjs` + 依赖反转；砍掉 1,617L 纯 Node 二进制 `.git` 解析；诚实预算 **`~14.5K–16.0K` 行（上限 17K）**；工作台拆成 3 个零构建静态文件（`index.html`/`app.js`/`style.css` + PWA） | **已闭环（v2.1）** |
| **REGEX** | 红队 2 | `HIGH` | `SimpleCondition` 字符串表达式、`PROMPT_INJECTION_RE`、18 条凭据正则、隐性 `verifier_modified` 正则回流 | `SimpleCondition` 锁死纯 JSON AST；`untrusted_scan` 仅做 BiDi + 路径交集 + `JSON.parse`；核心凭据扫仅零字节文件名 + 5 精确前缀（深度扫描委托 `gitleaks`/`trufflehog`）；`pf attach`/`SKILL.md` 明文禁正则解析 | **已闭环（v2.1）** |
| **ABL/SLICE** | 红队 2 | `HIGH` | 消融实验缺确定性神谕与量化删留阈值；缺垂直切片落地顺序 | 补齐零 LLM 裁判的 `eval/ablation/oracle.mjs`（30 题 5 分层 + 双档模型 + 硬阈值）；锁定 **Slice 1 → Slice 2 → Slice 3** 垂直闭环路线 | **已闭环（v2.1）** |
| **NEW-M1~M5** | 红队 1 | `MED` | `pf propose` 3 vs 4 动作计数、`hasAutomatedTests` 删测试绕过、零依赖 OS 沙盒说明 | 统一为 3 图操作 + 1 豁免；`hasAutomatedTests` 在 `baseRefOid` 评估（删测试触发 `tests_deleted` 人审）；外部 PR 本地运行仅限已验证的外部 OS 沙盒（`bwrap`/容器），否则标 `unavailable` 交远端 CI | **已闭环（v2.1）** |

---

## 二、准入裁定

- **Round 1 遗留 `CRITICAL`**：`0`
- **Round 2 新发现 `CRITICAL`**：`0`（5 项全部根治进 v2.1）
- **Round 2 新发现 `HIGH`**：`0`（全部根治进 v2.1）
- **最终状态**：**`GO` — `design/01..05`（v2.1）结构清朗、安全边界诚实、体量真实可控、实证与消融体系闭环，具备正式升格为 `docs/prd/` → `docs/specs/` → `docs/todo/` 的全部前提。**
