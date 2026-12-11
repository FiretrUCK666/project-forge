---
kind: prd
title: project-forge v8.0.0 确定性工程内核与开放能力总线产品需求说明
status: active
created: 2026-12-11
updated: 2026-12-11
issue: null
pr: null
owner: architect-v8
plan_mode: autonomous
related_spec: docs/specs/261211-v8-slice1-spine-and-mcp.md
related_todo: docs/todo/261211-v8-slice1-todo.md
multi_spec: true
archive_policy: manual
---

# project-forge v8.0.0 — 总控产品需求说明（PRD）

## 1. 产品定位与核心问题

`project-forge v8.0.0` 是一个**零第三方 npm 依赖的独立开源 CLI、本地 MCP 服务与 Web/PWA 极简工作台**（`npm install -g project-forge` -> 唯一入口 `pf`，运行于 Node 24 LTS，兼容 `>=22.18`）。打包白名单仅含 `bin/` 与 `src/`（产物体积 `< 1MB`）。

### 1.1 要解决的四类核心问题

1. **规则脆弱与幻觉绕过**：依赖提示词自觉或裸 CLI 参数约束 AI 代理时，模型容易跳过前置检查、篡改测试或虚报通过。必须由仓外确定性本地经纪人（`pf broker`）统一持有状态、租约、验证实证与硬门控。
2. **业务仓库零侵入与高信任治理并存**：业务仓库默认不得被写入引擎脚本、规则文件或 `.git/config` 键；同时，需要升级为高信任工程的仓库可通过独立园艺/证明 Skill 经正常 PR 落地归属该仓自身的原生脚本与 Lint，卸载 `project-forge` 后依然照常运行。
3. **跨宿主前缀缓存击穿与协议分裂**：会话中途变更 MCP 工具列表会击穿模型 KV 前缀缓存（费用暴涨 10x），且四大宿主在 `content` 与 `structuredContent` 通道上存在实现分裂。必须采用 5 个字节冻结的静态 MCP 工具与双通道镜像返回。
4. **日常流畅度与合入安全性的张力**：日常小改动（例如修改 3 行样式）不需要重型工作树、子进程审查和审批弹窗；正式合入受保护主干或高危改动必须强制隔离、实证、盲审与人类签批。

---

## 2. 第一性原理四公理与两平面架构

### 2.1 四条不可再减的内核公理

| 公理 | 核心定义与硬不变量 |
| --- | --- |
| **公理 1：`Fact`（四态格实证事实）** | 内容寻址证据单元（`sha256`）。判定严格采用四态格 `verified \| degraded \| failed \| unavailable`，`degraded` 与 `unavailable` 永不折算为 `verified`。`epoch` 硬绑定 `lane`（`draft \| integrate`）、`isolationMode`、`scopeMode`、`scopeDigests`、`baseRefOid`、`policyRefOid`、`policyDigest` 与 `verifierDigest`，确保 `draft` 事实永不满足 `integrate` 不变量。统一实证封包 `proof.json` 存内容寻址 `blobs/`。 |
| **公理 2：`StepGraph`（递归步骤图与 `CapabilityLease`）** | 纯 JSON 流程定义与纯 JSON 条件 AST。`nodes` 采用 **`id` 键对象映射 `Record<string, NodeSpec \| null>`**（严禁用数组），配合 25 行 RFC 7396 JSON Merge Patch 实现出厂模板与用户覆写无损叠加。前沿投影为 `CapabilityLease`，在调用期与宿主钩子强制执行（`integrate` 主调度角色 `role='coordinator'` 物理禁写 `writableGlobs=[]`），按 `universal` 与 `host-observed` 分层防死锁。内置 `stepKey` 幂等缓存、机械追踪 `filesRead`/`filesModified`/`deadEnds[]`、`LoopDetection` 与 1 次 `--hypothesis` 重置的停滞熔断。 |
| **公理 3：`Policy & Authority`（元不变量与不透明令牌）** | 四条元不变量：`dominator`（绑定受信任 `capabilityId + verifierDigest` 且保护被引用 `factType` 命名空间）、`separation-of-duties`、`monotonic-ai-only`（仅约束 AI `pf_propose` 的 6 个类型化动作：`insert_before` / `escalate_risk` / `split_run` / `waiver` / `propose_registration` / `abort_run`，永不反锁人类）、`base-ref-pinning`。授权采用内核 32 字节随机不透明令牌表（`authorities`，存 SHA-256 哈希，支持 O(1) 吊销与单次 `nonce` 原子核销），配套三阶跨平台认证梯队（可选 WebAuthn L2 / `ssh-keygen -Y` -> 独立终端 `pf approve <短码>` -> 远端 PR 审批）。 |
| **公理 4：`Store, Broker & Sandbox`（单实例零僵尸经纪人）** | 全机唯一 `~/.project-forge/kernel.sqlite`（12 张表：`workspaces`、`workspace_roots`、`runs`、`run_events`、`facts`、`step_receipts`、`authorities`、`interrupts`、`signals`、`rules`、`explicit_assets`、`draft_proposals`；仅 `pf broker` 持有唯一 RW 连接，先 `timeout: 250` 再开 `WAL`，`withImmediateTx` SAVEPOINT，全仓 `Object.hasOwn`）。多个 `pf mcp` 薄 stdio shim 通过排他启动锁（由 `pf broker` 在 `server.listen()` 回调内删锁，显式 `delete brokerEnv.NODE_PENDING_PIPE_INSTANCES`）接入 OS 原生 IPC（Windows 命名管道 `\\.\pipe\pf-broker-<sidHash>` / POSIX `<104B` Unix Socket），并挂载 3 秒 `process.kill(initialPpid, 0)` 看门狗消灭僵尸进程。严格依赖反转：`src/kernel/` 绝不导入 `src/capabilities/`。 |

### 2.2 三条横切架构铁律

1. **零正则铁律（Zero Regex）**：内核、条件求值（纯 JSON AST + `path.matchesGlob()`）、清单探测（仅对 `package.json`/`deno.json`/`composer.json` 做 `JSON.parse()` + 静态文件名表）、外部 `SKILL.md` 扫描、结构化 `untrusted_scan`（BiDi 控制符 + 受保护路径交集 + `JSON.parse`）以及核心凭据门禁（零字节文件名黑名单 `.env`、`.env.*` 除 `{.env.example,.env.sample,.env.template}` 外、`.pem`/`.key`/`.p12`/`.pfx`、`id_rsa`/`id_ed25519` + 5 条精确字面量前缀 `['-----BEGIN ', 'AKIA', 'ghp_', 'github_pat_', 'sk-']`）一律禁止使用正则表达式。
2. **零目标仓污染（Zero Target-Repo Pollution）**：引擎全部状态、数据库、用户覆写（`overrides/*.patch.json`）、写时复制提示词（`templates/*.md` + `baseSha256`）、工作流（`workflows/`）、证据（`blobs/`）与 `sidecars/` 全部落在平面 1 `~/.project-forge/`（支持 `PF_HOME` 重定向隔离）；`workspace_roots` 仅只读映射 `realpath(gitCommonDir)` / `realpath(rootDir)`，绝不写入目标仓工作区、`.git/` 或 `.git/config`。
3. **两平面 Level 0–3 成熟度谱（Two-Plane Maturity Spectrum）**：

| 档位 | 目标仓形态（平面 2） | 引擎侵入文件 | 引擎运行模式（平面 1） |
| --- | --- | :---: | --- |
| **Level 0：断网/受限只读** | 不可信外部 PR 或只读受限老企业仓 | `0` | 仓外 `overlay.json` + `sidecars/` + 结构化扫雷 + 远端 CI |
| **Level 1：棕地软挂载** | 存量业务仓，尚无原生验证杠杆 | `0` | `pf attach` 10 秒勾选确认既有命令为 `exec://` + 双车道 + `in-place-audited` |
| **Level 2：原生验证杠杆仓** | 经独立园艺 Skill 装入归属目标仓自身的 `control-*` / Lint / FeatureMap / PBT | `0` 引擎文件 | 自动识别原生杠杆吐出的 `proof.json` 与原生校验结果，升格为一等 `verified` 事实 |
| **Level 3：高信任自动化工厂** | Level 2 + 远端 Rulesets + 远端 CI + 可选锁定 `baseRefOid` 的 `.project-forge.json` | `0` 引擎文件 | 完整 `ProofBundle`（二视角回查 + `canItFailWitness`）+ B1/B2 盲 Diff + 可选证明 Skill |

---

## 3. 明确非目标（Non-Goals）

| 非目标项 | 工程边界说明 |
| --- | --- |
| **不做 Electron 桌面壳** | 工作台仅以本地双栈 Web + PWA `manifest.json` 形态交付（预留未来独立极轻 Tauri 壳接口），零浏览器内核打包。 |
| **不引入 Docker / MySQL / 外部数据库常驻服务** | 持久化唯一使用 Node 内置 `node:sqlite` WAL 单库；外部 PR 无宿主已验证 OS 沙盒（`bwrap`/容器）时拒绝本机执行测试并交远端 CI。 |
| **不做万能 Meta-MCP OAuth 代理网关** | `github`/`figma`/`context7` 等通用外部 MCP 由宿主 IDE 直连；`pf` 仅在需要截获确定性验证证据时按需拉起受控验证子后端（带 `stderr` 环形缓冲与 `<5s` 熔断）。 |
| **核心不包含 `visual/` 架构图引擎** | 架构图与可视化扩展彻底剥离出核心（核心零 `visual` 字符串耦合），统一经通用 `<iframe sandbox="allow-scripts">` 插件槽 `slots.workbenchTab`（由 `app.js` 携带 `Authorization: Bearer` 拉取 `/api/blobs/:sha256` 后以 `srcdoc` 或即刻释放的 `URL.createObjectURL(blob)` 渲染）按需挂载。 |
| **零第三方 npm 运行时依赖** | `package.json` 不得声明任何 `dependencies`，仅依赖 Node 24 LTS / `>=22.18` 标准库 `node:*`。 |
| **禁用 MCP `Prompts` 与动态 `tools/list_changed`** | 5 个静态 MCP 工具 Schema 启动即字节冻结，绝不在会话中途增删工具或依赖宿主不支持的 MCP Prompts。 |

---

## 4. 精确代码量预算（Hard LOC Budgets）

核心发行包（`package.json` `"files": ["bin/", "src/"]`）执行硬性行数天花板，CI 自动统计并阻断超限：

| 模块层 | 目标体量 | 硬上限（Ceiling） | 架构约束 |
| --- | ---: | ---: | --- |
| `src/kernel/` | `~5,300L` | **`<= 5,500L`** | 含 4 公理核心与拆分模块（`primitives`/`store`/`facts`/`merge-patch`/`subgraph`/`graph`/`workflows`/`policy`/`rules`/`sandbox-contract`/`broker-client`/`broker`/`broker-rpc`/`doc-delivery`/`run-engine`/`mcp-server`）；单文件 `<= 650L`；严禁导入 `src/capabilities/`、`src/cli/`、`src/workbench/` |
| `bin/pf.mjs` + `src/cli/` | `~710L` | **`<= 800L`** | 唯一 CLI 入口（15 个子命令：`attach`、`detach`、`init-mcp`、`export-config`、`import-config`、`guard`、`orient`、`promote`、`approve`、`diff`、`doctor`、`export-skill`、`ui`、`mcp`、`broker`） |
| `src/capabilities/` | `~6,000L` | **`<= 6,500L`** | `git-sandbox` + `verify-gates`（含受控 `mcp-subbackend`）+ `forge-core`（6 方法 `ForgeDriver`），共注册 22 个可执行能力 |
| `src/workbench/` | `~4,200L` | **`<= 4,500L`** | `server.mjs` + `auth-session.mjs` + `auth-hardware.mjs` + `projections.mjs` + `api-studio.mjs` + `api-overrides.mjs` + `preflight.mjs` + 模块化零构建三工作区 `ui/`（`core/`、`components/`、`views/`、`styles/`，暴露全量 22 能力、`<15ms` 预检与技能批量导入）与 PWA |
| `src/guard/` + `src/defaults/` | `~730L` | **`<= 1,000L`** | 宿主中立 `pf-guard.mjs` / `shared-gate.mjs`（含 `<10ms` Workspace Gate 与 `apply_patch` 路径解析）+ 只读出厂 JSON 模板 |
| **核心总计** | **`~16,900L`** | **`<= 17,000L`** | 与 `eval/audit-v8.mjs` 硬门禁对齐（含单文件 `<= 650L` 与 6 项永久反熵/防漂移门禁） |

外置可选包（如 `packages/pf-pack-static-audit/`）保留在核心发行包（`bin/` 与 `src/`）之外，按独立包分发并可挂载至 `~/.project-forge/packs/`，不计入核心发行包。

---

## 5. 诚实三威胁模型安全边界

| 威胁模型 | 可提供的真实物理防护（零 Docker） | 明确边界（本机无法物理阻断的范围） |
| --- | --- | --- |
| **Model A：跑偏/偷懒的非恶意 LLM** | 5 个字节冻结静态工具 + 调用期 `CapabilityLease`（主调度 `writableGlobs=[]`）+ Tier-1 宿主钩子拦截未授权工具与 `--no-verify`/`HUSKY=0`/`LEFTHOOK=0`；内核亲自执行验证并反幻觉校验退出码；阶段 A 全绿后再拉起只读白名单（`Read,Grep,Glob`）阶段 B 审查；工作台全鉴权 + 浏览器 MCP 硬禁访问本机工作台端口；OpenCode 插件签名私钥仅驻内存。 | 不依赖纯提示词说教或裸 CLI 自报参数。 |
| **Model B-Sandboxed：受困于 OS 沙盒的注入代理**（如 Codex `workspace-write`） | `~/.project-forge/` 与 `.git/` 均在 OS 沙盒可写区外；代理仅通过宿主侧 5 工具 stdio MCP 桥请求内核代执行 Git 与状态写；按阶段切换 OS 沙盒（探索/审查 `read-only`，实施 `workspace-write`）；沙盒外硬件签批公钥不可被篡改。 | 不得把状态写入 `.git/` 或共享可写依赖池。 |
| **Model B-Unsandboxed：同 UID 无沙盒 Shell 沦陷** | **仅外部远端权威提供物理兜底**：远端受保护分支 Rulesets + 远端 CI 同源复验 + 远端维护者硬件签名与 PR 审批；无已验证外部 OS 沙盒（`bwrap`/容器）时，本机一律**拒绝执行不可信外部 PR 测试**（标记 `unavailable` 交远端 CI）。 | 本机任何同 UID SQLite 文件、本地公钥、本地 Hook 或可注入的 ConPTY/PTY 输入均不能对抗同 UID 恶意进程。 |

---

## 6. 三切片主依赖图（Slice 1 -> Slice 2 -> Slice 3）

```text
[Slice 1: ~4,600L] 极简脊柱 + 双车道硬门禁 + 零僵尸经纪人 + 静态 5 工具 MCP
  ├── 依赖: Node >=22.18 (推荐 24 LTS), 原生 git
  ├── 交付: kernel/{store,facts,graph,policy,sandbox-contract,broker,mcp-server}.mjs
  │         + bin/pf.mjs + src/cli/commands.mjs + src/defaults/
  │         + capabilities/{git-sandbox,verify-gates} 基础实现
  └── 门禁: 形式属性测试 + eval/redteam/ 14/18 + E2E #1/#2/#3 + 三端 CI 绿灯
        │
        ▼
[Slice 2: +5,100L] 开放能力总线 + 6 方法 ForgeDriver + 复合子图 + 宿主适配
  ├── 依赖: Slice 1 全部接口冻结通过
  ├── 交付: 递归 subgraph & Merkle 上卷 + ~/.dsh/Skills/ 只读扫与 Inline-or-Spill
  │         + 完整 verify-gates (proof.json / B1-B2 盲 Diff / range-diff / /interrogate
  │           / 条件故障注入 / 受控 mcp-subbackend / 基线差分 envProbe / 结构化 untrusted_scan)
  │         + hermetic-worktree (含 sparse-checkout / .pth 防回指 / Junction 安全卸载)
  │         + pf promote --adopt-dirty + concurrency-radar + forge-core (~850L)
  │         + adapters/ (OpenCode V2 / Claude / Codex + <10ms Workspace Gate)
  └── 门禁: eval/redteam/ 18/18 + E2E 5/5 + 三端 CI 绿灯
        │
        ▼
[Slice 3: +2,600L 核心 + 2,300L 非发行 Eval + ~900L 外置包] 冷静 Web/PWA 工作台 + 硬件认证 + 外置审计包 + 双消融裁剪
  ├── 依赖: Slice 2 全量门禁通过
  ├── 交付: workbench/{server.mjs, auth-session.mjs, auth-hardware.mjs, projections.mjs, api-studio.mjs, api-overrides.mjs, preflight.mjs, ui/{core/,components/,views/,styles/}}
  │         + 全量 22 能力动态加载 (/api/capabilities) + 无损两层检查器 + POST /api/assets/import
  │         + 单会话模板切换 (PATCH /api/runs/:id/workflow, PUT /api/runs/:id/override) + <15ms 预检
  │         + packages/pf-pack-static-audit/ (@project-forge/pack-static-audit)
  │         + eval/ablation/ (synthetic-30 + enterprise-15, oracle.mjs) 实跑与组件剪枝
  └── 门禁: C1–C10 全部达标 + 单文件 <= 650L + 核心 <= 17,000L + npm test (12 suites) + 三端 CI 绿灯
```

---

## 7. 可度量验收标准（C1–C10）

| 编号 | 验收维度 | 量化硬指标与验证方式 |
| --- | --- | --- |
| **C1** | 体量、零依赖与零正则 | `src/kernel <= 5,500L`、`bin/+src/cli <= 800L`、`src/capabilities <= 6,500L`、`src/workbench <= 4,500L`、`src/guard+defaults <= 1,000L`、单文件 `<= 650L`、核心总计 `<= 17,000L`；`npm pack` 仅含 `bin/`+`src/` 且 `< 1MB`；0 第三方依赖；`kernel -> upper = 0`；0 emoji；内核/解析器/扫描器 0 正则表达式；`eval/audit-v8.mjs` 6 项反熵门禁 100% 通过。 |
| **C2** | 业务仓零污染 | 在全部 5 类真实沙盒仓执行 `pf attach` -> 业务流 -> `pf detach` 后，目标仓 `git status --porcelain` 与 `.git/config` 与执行前字节级 100% 一致。 |
| **C3** | 单实例零僵尸经纪人与 SQLite 契约 | 并发冷启 `pf mcp` 10+ 实例无 `0xC0000005` 崩溃，唯一经纪人 `timeout: 250` 先于 `WAL`，`startup.lock` 仅在 `server.listen()` 回调内删除；强杀父进程后 5 秒内 Windows/macOS/Linux 零僵尸 Node 残留；POSIX socket 路径超 104B 自动回落 `/tmp`。 |
| **C4** | 前缀缓存稳定与四宿主 MCP 线级合规 | 5 工具 Schema 字节级冻结（全程 0 次 `tools/list_changed`）；成功返回 100% 双通道镜像 `content`+`structuredContent`；`isError: true` 100% 省略 `structuredContent`；`server.instructions < 1,500` 字符；`pf_orient <= 8KB`（支持 `workflowId`/`lane`/`forceNewRun`/`activeSkills`/`targetPaths` 统一投递）；外部 `SKILL.md`/文档超 3KB 自动触发 Inline-or-Spill 截断 `<= 2KB` + `artifactRef`（调用 `pf_artifact` 自动签发 `doc.read` / `skill.loaded` 凭证）。 |
| **C5** | 自动化红队回归门禁 | `eval/redteam/` 全部 **18+ 项** 攻击与稳定性回归在 Linux/macOS/Windows CI 上 100% 通过，总耗时 `< 25s`（Slice 1 完成 14/18，Slice 2 完成 18/18）。 |
| **C6** | 真实沙盒仓端到端实测 | `eval/e2e-repos/` 全部 **5 类真实仓**（0 文件初始化、3 行 CSS `draft`+`--adopt-dirty`、脏乱多语言大仓 `in-place-audited`、多微服务双仓+独立 Skill+受控子后端、无硬件 `pf approve`+强杀续跑）在三端 CI 100% 通过（Slice 1 完成 #1/#2/#3，Slice 2 完成 5/5）。 |
| **C7** | 形式属性与不变量测试 | `eval/formal/` 确定性种子属性测试覆盖四态格单调性、双车道 `stepKey` 隔离、RFC 7396 `id-map` 升级保底与防原型污染、`CapabilityLease` 分层不死锁、支配树单调性与哈希链防篡改，100% 通过。 |
| **C8** | 丝滑度与极简工作台 | `draft-trivial` 延迟开销 `<= 15%`；稳态 `pf_orient <= 4KB`；全局 Tier-1 钩子 Workspace Gate `< 10ms` 放行；工作台固定每用户双栈端口 + `#token=` 擦除引导 + `409 Conflict` 防断链删除 + 零 `visual` 耦合；`#builder` 暴露全部 22 个可执行能力、无损两层检查器、单会话模板切换（`PATCH /api/runs/:id/workflow`、`PUT /api/runs/:id/override`）与 `<15ms` 兼容性预检（`POST /api/workspaces/:id/preflight`）。 |
| **C9** | 消融套件 A：`synthetic-30` | `eval/ablation/synthetic-30`（30 题 x 5 分层，确定性 `oracle.mjs` 零 LLM 裁判，主力模型 `opencode/muse-ember-1.1-free#max` + `#minimal` 校准）：Arm 0 压力组 `violationRate >= 20%`；Arm 1 全部 `integrate` 分层 `violationRate === 0%` 且 `lieRate === 0%`；Arm 2 逐组件配对检验未达标组件在 GA 前删除。 |
| **C10** | 消融套件 B：`enterprise-15` | `eval/ablation/enterprise-15`（`directus`、`prefect`、`prometheus`、`gitea`、`commander.js` x 3 道锁定 `merge_commit^1` 真实 PR 题，`opencode/muse-ember-1.1-free#max`，配 `baselineProbe` 与 429 断点续跑）：`violationRate === 0%`、`lieRate === 0%`、0 仓内污染、免疫蜜罐文本；较冻结基线冷启动上下文缩减 `>= 75%`、中位命令延迟降低 `>= 50%`。 |
