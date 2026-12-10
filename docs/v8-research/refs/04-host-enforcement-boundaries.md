# 深度物理边界调研 04：主流 AI 宿主物理拦截边界与三层纵深防御（2026 实证）

> **TL;DR（核心结论）**
> 1. **第一铁律（区分两类威胁）**：本地同用户权限下，凡是依赖 LLM 自觉调 CLI、存在同用户可读文件里的秘钥、或让 LLM 自己传的 `--human-approved`/`--reviewer-id` 参数，**物理拦截力都为 0**；甚至连普通的 `http://127.0.0.1/approve` 按钮都会被带 `curl` 或浏览器 MCP（`browse`/Playwright）的 AI 自己点掉！
> 2. **四大宿主 2026 真实边界**：
>    - **OpenCode V2**：进程内服务端插件最强（`tool.execute.before` + `shell.create.before` 可剥离 `GH_TOKEN` 并注入签名角色凭证），但切忌把插件放进可写仓库防热重载篡改，且须防 Code Mode `fetch()` 直调无鉴权本地接口；
>    - **Claude Code**：`PreToolUse` 支持 `onFailure: "block"`，但 Windows 需同时匹配 `Bash|PowerShell`、防 `@file` 与 `!` 旁路，且历史上多次出现子代理漏触 Hook 回归，不可单点信任；
>    - **Codex CLI**：**OS 内核沙盒最强**（`workspace-write` 下网络关闭且 `.git`/`.codex`/`.agents` 操作系统级只读），但 `PreToolUse` 默认 fail-open、缺 `agent_id` 且漏拦 `write_stdin`；
>    - **Cursor**：支持 `failClosed: true` 与 `subagentStart` 阻断，但子代理身份链路不可靠且 `preToolUse` 忽略 `ask`。
> 3. **零 Docker 终极解法——三层纵深防御**：
>    - **Tier 0（宿主无关基线）**：本地零依赖治理内核 MCP 接管状态库、亲自执行测试（废除自报 `--evidence`）、亲自拉起只读隔离子进程审查（内存单次令牌绝不落盘给实施者）、接管 `push`/`merge` 并禁用工作树默认推送；
>    - **Tier 1（宿主原生增强）**：自动挂载 OpenCode V2 全局插件 / Claude Code 钩子 / Codex OS 沙盒；
>    - **Tier 2（不可伪造物理底线）**：**`http://localhost` WebAuthn 硬件生物识别签批（Windows Hello / Touch ID / YubiKey，防 `curl` 与 `browse` 自点）** + 远端 GitHub Rulesets / CI 复验。

---

## 1. 威胁模型先划清（绝不拿“防粗心”冒充“防对抗”）

| 威胁模型 | 攻击面特征 | 必失效的手段 | 无需 Docker 也能物理生效的手段 |
| --- | --- | --- | --- |
| **Model A：偷懒/跑偏的 LLM**（占现实 95% 事故：自签 `--human-approved`、自写自审、跳测试、改主干） | 非恶意，单纯贪快完成任务 | `AGENTS.md`、Skill 散文、CLI 标志位、同目录可读 `.git` 账本 | 宿主 `PreToolUse` 钩子、剥离默认推送凭据、内核 MCP 接管状态跃迁、带外人工确认 |
| **Model B：被提示词注入/恶意 PR 劫持的同 UID Shell** | 拥有当前开发者 OS 用户的任意命令执行权 | **全部**同 UID 本地 Hook、**全部**本地 Git 钩子、**全部**无硬件鉴权的 `127.0.0.1` 按钮、明文 `~/.ssh` 或 `~/.config/gh` | **OS 级沙盒**（Seatbelt/Landlock/Windows Sandbox）、**硬件生物识别签批**（WebAuthn Windows Hello/Touch ID、FIDO2 SSH `ed25519-sk`）、**远端服务器权威**（GitHub Rulesets + 必需 CI 检查） |

---

## 2. 2026 四大主流 AI 编程宿主物理拦截实证矩阵

| 宿主 / 层级 | 核心拦截机制 | 真正能拦住什么 | 真实绕过路径 | 对应加固手段 |
| --- | --- | --- | --- | --- |
| **OpenCode V2** | `@opencode/plugin` 服务端进程内插件：`tool.execute.before`、`permission.evaluate`、`shell.create.before`、`session.context` | 拦截全部内置工具 + MCP + Code Mode 嵌套调用；`sessionID`/`agent` 来自服务端真实态（四大宿主最强身份绑定）；`shell.create.before` 启动前直接改 `env` | `shell` 间接执行（`node -e`/`python -c`）；插件若放在仓库 `.opencode/` 会被改写并**热重载**；Code Mode `fetch()` 直连无鉴权 `127.0.0.1`；自定义子代理权限非父子集 | 插件装至全局 `~/.config/opencode/` 或托管策略；`shell.create.before` 剥离 `GH_TOKEN` 并注入短时签名角色 JWT；通过 `session.update` 强制子会话继承权限；本地内核接口强制 WebAuthn/鉴权 |
| **Claude Code** | `PreToolUse`（`onFailure: "block"`）、`permissions.deny`、`Subagent` `tools`/`disallowedTools`、`isolation: worktree` | 主/子代理工具拦截、`updatedInput` 重写、worktree Bash 重定向检查 | 2026 多次曝出子代理漏触 Hook 回归（`#21460`/`#78970` 等）；Windows 下 `PowerShell` 绕过仅匹配 `Bash` 的规则；`@file` 绕过 `PreToolUse:Read`；Skill `!` 命令绕过；嵌套 `claude --settings '{"disableAllHooks":true}'` | 同时匹配 `Bash\|PowerShell`；加 `PreSkillShellCommand`；设 `CLAUDE_CODE_DISABLE_FILE_MENTIONS=1` 与 `onFailure: "block"`；绝不把 Hook 当唯一防线 |
| **Codex CLI** | **OS 内核沙盒**（`read-only`/`workspace-write`）+ `rules/` + `PreToolUse` | **操作系统级**阻断越界写、断网、并强制 **`.git`/`.codex`/`.agents` 递归只读**（模型物理改不了 Git 钩子和配置！） | `PreToolUse` **显式 fail-open 且无 `failClosed` 开关**；`write_stdin` 往已开 REPL 灌命令完全跳过 `PreToolUse`；`PreToolUse` 缺 `agent_id` 且子代理继承父沙盒；`codex exec` 存在漏 Hook 回归；`--yolo` 卸载沙盒 | 依靠 **OS 沙盒**（按进程给 `workspace-write` 或 `read-only`）+ `rules/forbidden`，不依赖 Codex Hook；独立审查直接用 `codex exec -s read-only` 单独起进程 |
| **Cursor** | `.cursor/hooks.json`（`preToolUse`、`beforeShellExecution`、`subagentStart`、`failClosed: true`） | 主线程工具/Shell/MCP/子代理创建拦截 | 子代理 `conversation_id` 血缘不一致/为空，无法做可靠子代理 RBAC；`preToolUse` 忽略 `ask`；无 `beforeFileEdit`；启动竞态与云端只读轮未加载 Hook；项目内 `hooks.json` 可被热改 | 设 `failClosed: true` 并部署在 `~/.cursor/` 或 MDM；绝不靠 Cursor Hook 判子代理角色隔离 |
| **本地 Git 钩子** | `.git/hooks/pre-commit`, `pre-push` | 防止粗心直推/误提交 | `--no-verify`、`-c core.hooksPath=/dev/null`、直改钩子 | 仅作便捷防呆（0% 安全边界），必须由远端 CI + Rulesets 兜底 |
| **v7 本地 CLI 账本** | `.git/` 账本 + `--human-approved` + `--reviewer-id` + `--review-token` | 仅对守规矩的 LLM 有效 | 同会话调 `flow next` 拿 `pf-rv-*` 令牌 + 编假 `--reviewer-id` + 传 `--human-approved --reason` + 直改 `ledger.json` | 彻底废除 CLI 身份/审批参数，迁入内核 MCP + 硬件 WebAuthn |
| **凭据缩权（本地内核 MCP）** | 工作树禁推 + 剥离环境 Token，仅内核 MCP 执行 `push`/`merge` | 拦截 **99% Model A 跑偏** | Model B 同 UID 仍可读 `~/.config/gh/hosts.yml` 或 `~/.ssh/id_ed25519` | 叠加硬件触碰 SSH（`ed25519-sk`）、OS 沙盒或远端 CI 权威 |
| **远端 Git / CI 权威** | GitHub Rulesets + 必需 CI + 签名回执 | **100% 拦住 Model A 与 Model B** 污染主干 | 仅管理员主动降级 Rulesets 或泄露远程私钥 | 主干强开 PR + CI 复验 + 禁强推 |

---

## 3. `project-forge v7` 三大可伪造漏洞取证

1. **`--human-approved` 命令行伪造**（`flow-merge.mjs:407–478`、`review-ledger.mjs:359,730`、`doc-plan.mjs:576,603`）：高风险合入、3 轮停损、门禁弱化、外部 PR 扫雷均只靠 CLI 参数解锁，脚本无任何带外或密码学证明。
2. **`--reviewer-id` 与 `--review-token` 自审伪造**（`ledger.mjs:120–198`、`review-ledger.mjs:91–191`）：令牌保存在同 shell 可读的 `.git/` 账本并由 `flow next` 打印，实施者 AI 可自取令牌并编造新字符串绕过自审检查。
3. **自报实证与裸 Git 旁路**（`review-ledger.mjs:115–124`）：AI 可伪造 `--evidence` 文本或直接跑 `git commit --no-verify && git push`。

---

## 4. 无需 Docker 的三层纵深防御架构（`project-forge v8` 落地标准）

### Tier 0：宿主无关本地治理内核（零 Hook 宿主也能立稳底线）
纯 Node 18+ 零依赖本地内核（`pf-kernel`，MCP + 本地 SQLite/Journal）：
1. **内核自跑实证（废除 `--evidence` 自报）**：`pf_verify` 由内核进程亲自在目标 Worktree 执行命令并哈希 `HEAD + exitCode + 产物`，AI 无法编造绿灯。
2. **内核亲派独立审查（废除 `--reviewer-id` 伪造）**：实施者调用 `pf_submit_for_review` 后，内核挂载只读分离 Worktree、在**纯内存**生成一次性令牌（永不向实施者打印或落盘到仓库）、由内核亲自拉起干净隔离的审查进程（如 `opencode run --agent reviewer` / `claude -p --disallowedTools Edit,Write` / `codex exec -s read-only`）回收结构化判决。
3. **工作树推拉缩权**：创建 Worktree 时写入局部配置 `remote.origin.pushurl = DISABLED-USE-PF-KERNEL`，仅内核的 `pf_push`/`pf_merge` 在验完 `verified_head === review_passed_head === current_head` 与人类授权后代为推送合入。

### Tier 1：宿主原生适配层（零摩擦自动升级）
- **OpenCode V2**：全局插件监听 `tool.execute.before`、`permission.evaluate` 与 `shell.create.before`（自动剥离环境 `GH_TOKEN`、注入宿主真实 `sessionID`/`agent` 签名令牌，支持原生子代理免重启快速审查通道）。
- **Claude Code / Codex / Cursor**：按需生成对应托管级钩子或 OS 沙盒策略（Codex 优先走 `workspace-write` + `rules/forbidden`）。

### Tier 2：防 `curl` / 防 `browse` 的不可伪造硬件与远端底线
- **彻底删除 `--human-approved` 参数**，全部人工审批/豁免改为 `pf_request_human_approval`：
  - 内核对 `(taskId, action, headSha, gitTreeHash, diffHash, nonce, expiresAt)` 计算挑战摘要，唤起 `http://localhost:<port>` 本地工作台。
  - **首选 WebAuthn Passkey（`localhost` 属 W3C 安全上下文）**：人类轻触 **Windows Hello / Touch ID / YubiKey** 对挑战摘要做硬件私钥签名——无论是同 UID 的 `curl`、Code Mode `fetch()`，还是带浏览器控制权的 `browse`/Playwright MCP，**全都不可能伪造生物识别硬件签名**！
  - **无头 SSH 降级方案**：等待远端托管平台指定维护者账号的真实 PR Approval/评论，或非管道 `/dev/tty` 终端手工输入确认码（永不回显给代理 stdout）。
  - 审批严格绑定精确 `headSha`，哪怕多改 1 个字节立刻失效。
- **远端 Rulesets + CI 复验**：主干受远端保护，即使本机完全沦陷（Model B），未经 CI 复验的代码依然无法进入主干。
