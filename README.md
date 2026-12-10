# project-forge

[English](README.en.md) | 简体中文

`project-forge`（`v8.0.0-alpha.1`）是一个**零第三方 npm 依赖**的独立本地工程内核、零僵尸进程经纪人（Broker）、静态 5 工具 MCP 服务与冷静 Web/PWA 工作台。

它通过唯一入口 `pf` 运行在目标仓库之外（`~/.project-forge/`），为 AI 辅助软件研发提供确定性门控、真实命令实证、双车道工作流与可选硬件签批，且对业务仓库保持**零文件侵入**与**零 `.git/config` 污染**。

## 核心特性

- **零第三方依赖，体积小于 1 MB**：仅使用 Node.js 内置 `node:*` 模块与 `node:sqlite`，发行包白名单仅含 `bin/` 与 `src/`。
- **仓外单实例经纪人**：全部状态、证据封包（`blobs/`）、用户覆写（`overrides/`）与 SQLite WAL 单库均落在 `~/.project-forge/`（支持 `PF_HOME` 重定向），绝不向目标仓库写入引擎文件。
- **5 个字节冻结的静态 MCP 工具**：会话全程零 `tools/list_changed`，保护大模型 KV 前缀缓存；成功返回双通道镜像（`content` + `structuredContent`），失败返回省略 `structuredContent`。
- **双车道协作（`draft` / `integrate`）**：日常小改动走轻量 `draft` 车道原地审计，正式合入走隔离 worktree、实证封包与独立盲审的 `integrate` 车道；支持 `pf promote --adopt-dirty` 一键将脏工作区无损升级进隔离分支。
- **冷静 Web/PWA 工作台与三阶人类签批**：本地双栈 `pf ui`（`127.0.0.1` + `::1`），支持可选 WebAuthn Level 2 / OpenSSH FIDO2（`ssh-keygen -Y`）硬件认证、独立终端 `pf approve <短码>` 与远端 PR 审批。
- **统一 6 方法 `ForgeDriver`**：通过原生 CLI（`gh` / `glab` / `tea`）、零依赖 REST 回退与离线 SQLite `local-driver` 统一支持托管平台与纯本地仓库。

## 环境要求与安装

- **Node.js**：推荐 Node 24 LTS（兼容 `>= 22.18.0`）
- **Git**：原生 `git` 可执行文件

```sh
npm install -g project-forge
pf --version
pf doctor
```

为已安装的 AI 宿主（`opencode`、`claude`、`codex`、`cursor`）配置本地 MCP 与钩子：

```sh
pf setup
```

将目标业务仓库软挂载到控制平面（零仓内文件写入）：

```sh
pf attach /path/to/your-repo
```

## 常用 CLI 命令

| 命令 | 用途 |
| --- | --- |
| `pf setup [host...]` | 为指定或全部宿主配置 `pf mcp` 与适配器钩子（支持 `--all`） |
| `pf uninstall-host [host...]` | 移除宿主配置文件中的 `project-forge` 接入项 |
| `pf attach [path]` | 只读扫描清单并将仓库映射至 `~/.project-forge/`（零仓内污染） |
| `pf detach [path]` | 解除仓库挂载映射 |
| `pf orient [path]` | 查询当前运行票据、活动步骤指南与 `CapabilityLease` |
| `pf promote [--adopt-dirty]` | 将 `draft` 变更迁移至隔离 `integrate` 工作树 |
| `pf approve <shortCode>` | 核对内核真值与 AI 声明，在独立终端确认或拒绝挂起审批 |
| `pf ui` | 启动本地双栈 Web/PWA 工作台（固定每用户端口与 `#token=` 引导） |
| `pf diff [workflowId]` | 查看出厂工作流与用户 RFC 7396 Patch 覆写的差异 |
| `pf export-skill <id> --out <dir>` | 导出合成后的工作流与 `SKILL.md` |
| `pf doctor` | 检查 Node 版本、`node:sqlite`、IPC 端点、经纪人状态与挂载列表 |
| `pf mcp` / `pf broker` | 宿主拉起的薄 stdio MCP 代理与单实例本地经纪人 |

## 静态 5 工具 MCP 接口

`pf mcp` 向宿主暴露 5 个字节冻结工具，所有工具均在经纪人侧执行调用期 `CapabilityLease` 约束：

| 工具名 | 职责 |
| --- | --- |
| `pf_orient` | 获取运行票据、当前节点指南、能力租约、有效/缺失事实与循环告警（响应硬上限 `<= 8 KB`，外部 `SKILL.md > 3 KB` 自动 Inline-or-Spill） |
| `pf_run` | 在租约约束下执行已注册能力，产出绑定 `epoch` 的四态格事实（`verified \| degraded \| failed \| unavailable`） |
| `pf_plan` | 只读反向搜索到达目标节点的最短合规事实路径与当前阻塞项 |
| `pf_propose` | 提交 4 类强类型提案（`insert_before`、`escalate_risk`、`split_run`、`waiver`），受单调性约束保护 |
| `pf_artifact` | 分片无损读取内容寻址 `blobs/` 中的溢出文档、Diff 或验证日志 |

## 双车道工作流

| 车道 | 典型场景 | 隔离与门控策略 |
| --- | --- | --- |
| **`draft`** | 日常小修、样式微调、本地探索 | 轻量原地审计（`draft-quick.json`），低延迟开销，保留凭据防泄漏与变更追踪；`draft` 事实不可冒充 `integrate` 实证 |
| **`integrate`** | 正式功能交付、高危路径修改、主干合入 | 强制隔离 worktree（`integrate-feature.json`）、内核实证 `proof.json`、阶段 A 全绿后只读阶段 B 盲审、可选故障注入与三阶人类签批 |

## 冷静 Web/PWA 工作台与可选硬件认证

执行 `pf ui` 后，本地服务器在固定每用户双栈端口（`4810..5809`）启动：

- 零 Cookie，严格校验 `Host`/`Origin` 与 CSP，通过一次性 `#token=` 片段换取内存 Bearer 会话令牌并立即擦除地址栏片段。
- 支持工作流检查、审批队列处理、证据 Blob 沙盒预览（`<iframe sandbox="allow-scripts">` 插件槽）以及引用保护（存在关联运行或图节点时返回 `409 Conflict`）。
- **三阶认证梯队**：
  1. 可选硬件认证：零 CBOR WebAuthn Level 2（SPKI DER `ES256`/`RS256`）或 OpenSSH FIDO2（`ssh-keygen -Y verify`，无 Shell 拼接）。
  2. 独立终端签批：`pf approve <短码>`，将内核机读真值与不可信 AI 声明分栏展示。
  3. 远端平台门禁：受保护分支 Rulesets、远端 CI 同源复验与远端 PR 审批。

## 架构分层与硬性预算

| 模块层 | 路径 | 代码量硬上限 | 职责 |
| --- | --- | ---: | --- |
| CLI 与入口 | `bin/pf.mjs`、`src/cli/` | `<= 800L` | 唯一入口、子命令路由、薄 stdio MCP 代理 |
| 确定性内核 | `src/kernel/` | `<= 5,500L` | 4 公理核心（`store`、`facts`、`graph`、`policy`、`sandbox-contract`、`broker`、`mcp-server`），零向上依赖 |
| 能力总线 | `src/capabilities/` | `<= 6,600L` | `git-sandbox`、`verify-gates`（含受控子后端与零正则扫雷）、`forge-core`（6 方法 `ForgeDriver`） |
| 本地工作台 | `src/workbench/` | `<= 2,500L` | 双栈 HTTP/SSE 服务、可选硬件认证、零构建 Web/PWA 静态界面 |
| 宿主与出厂图 | `src/adapters/`、`src/defaults/` | `<= 1,600L` | 四宿主适配器（含 `< 10ms` Workspace Gate）与出厂 JSON 工作流 |
| **核心总计** | `bin/` + `src/` | **`<= 17,000L`** | 0 npm 依赖、0 `src/` 正则、`kernel -> upper = 0`、`SCC = 0`、0 emoji |

外置可选包位于 `packages/`（例如 `packages/pf-pack-static-audit/`），不计入核心发行包。更多设计细节与安全边界见 [`docs/TDD.md`](docs/TDD.md)。

## 本地开发与验证

```sh
# 1. 静态架构审计（零依赖、层边界、SCC=0、零正则、零 emoji、LOC 上限）
node eval/audit-v8.mjs

# 2. 形式属性、红队攻击、真实仓 E2E 与外置包/消融验证
node --test eval/formal/*.test.mjs eval/redteam/*.test.mjs eval/e2e-repos/*.test.mjs eval/ablation/slice3-pack-and-ablation.test.mjs

# 3. 校验发行包白名单与产物体积（< 1 MB）
npm pack --dry-run
```

## 许可协议

基于 [MIT License](LICENSE) 开源。贡献指南见 [CONTRIBUTING.md](CONTRIBUTING.md)。
