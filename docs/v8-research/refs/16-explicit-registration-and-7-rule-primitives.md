# 深度调研 16（Wave 6B，AnySearch + EXA）：零暗箱显式注册、三层颗粒度与 7 大白话规则原语

> **TL;DR（核心结论）**
> 1. **三层颗粒度与并发对话隔离**：严格区分 **全局（Global）→ 项目/文件夹（Workspace）→ 单次对话/任务（Run）**；**绝不只按 `cwd` 识别 Run**，而是以 **`(host_session_id, workspace_or_worktree_root)`**（读取标准环境变量或工作台显式绑定）绑定单次对话，并在启动时**冻结规则与流程快照**，同仓库开 3 个并发对话互不串台、互不破坏。
> 2. **零暗箱扫描 + 零手填地狱 = 「对话草拟 + 显式导入 → 统一可视化确认卡」**：彻底禁止后台偷扫 `~/.dsh/Skills/` 或 `~/.claude/`；用户既可在工作台/聊天用大白话提要求（AI 调 `pf_propose_registration` 草拟结构化提案），也可点 **「+ 接入」** 显式选文件夹（`SKILL.md`）、`.mcp.json`/`server.json` 或 `package.json` 脚本——所有变更一律进入 **`draft` 确认卡**（选 `[仅本次对话 | 本项目 | 全局]`，点 `[批准启用 | 修改 | 丢弃]`），零手写 JSON。
> 3. **7 条零正则大白话确定性规则原语**：覆盖 95% 真实工程约束，仅用路径前缀/`*` 通配、精确工具 ID、整数阈值与 Run 账本状态，**0 正则、0 `eval`、加载期快速失败校验**：
>    1. `require_read`（改某区域前必先读某文档）
>    2. `require_check`（完成前必过某已登记脚本/测试）
>    3. `require_skill`（碰某区域必激活某 Skill/链路）
>    4. `forbid_target`（严禁修改/删除/运行某路径或工具）
>    5. `require_approval`（碰高危动作/超 N 文件暂停问人类）
>    6. `warn_only`（触发时注入大白话提醒并写审计）
>    7. `bounded_loop`（重试最多 N 次，耗尽交人类）

---

## 1. 三层颗粒度与并行对话绑定（Global → Workspace → Run）

- **全局级（Global，`~/.project-forge/`）**：用户显式登记的可复用 Skill、MCP、通用规则与通用流程模板（绝不自动偷扫宿主私有目录）。
- **项目/文件夹级（Workspace）**：按文件夹规范真实路径独立建档（默认仓外存储 0 侵入；仅团队自愿共享时导出 `.project-forge.json`），启用前经显式信任确认防恶意仓库投毒。
- **单次对话/任务级（Run）**：以 `(host_session_id, root)` 绑定（支持 `OPENCODE_SESSION_ID`、`CLAUDE_CODE_SESSION_ID`、`CODEX_SESSION_ID`、`CURSOR_CONVERSATION_ID` 及工作台显式选单切换），保存本次对话的冻结策略快照、临时追加规则、已读文件账本、已过检查回执与 `deadEnds[]`。优先级：`Run 临时覆盖 > 项目本地 > 项目共享 > 全局`（上级 `deny` 不可被下级削弱）。

---

## 2. 显式注册的两条丝滑入口（全部汇聚到 1 张确认卡）

1. **对话草拟（Dify Build Mode + n8n AI Builder 模式）**：人说“改账单模块前必须先读 `docs/TDD.md` 并跑完 `npm test`” → AI 校验路径与命令真实存在后提交 `draft` 提案（附原话 `source.quote`）→ 工作台弹大白话可视化确认卡，1 键选作用域并启用；
2. **显式导入（1 键选文件/目录/清单）**：点击工作台 **「+ 接入」** 手动选择技能文件夹（读 `SKILL.md`）、MCP 配置（`.mcp.json` / `server.json`）、仓库脚本清单（勾选 `package.json` 命令）或必读文档，零后台暗箱扫描。

---

## 3. 七条非技术用户秒懂的确定性规则原语（零正则）

每条规则落库均包含：`title`（中文名）、`description`（一句话大白话）、`kind`（7 原语之一）、`scope`（`global` / `workspace` / `run`）、`outcome`（`deny` / `warn` / `require_approval`）、`sourceQuote`（人类原话出处），加载期严格校验引用的文件/命令/技能存在性，彻底杜绝拼写错导致安全静默放空。
