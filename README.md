<p align="center">
  <img src="assets/readme/hero.svg" alt="project-forge：仓库外置的确定性 AI 研发内核，提供 MCP 工具控制面、本地工作台与可插拔门禁，零第三方依赖，支持任意 AI 宿主与仓库" width="100%">
</p>

<p align="center">
  <strong>简体中文</strong> | <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="RELEASING.md"><img src="https://img.shields.io/badge/version-v8.0.0--alpha.1-4E7496?style=flat-square" alt="版本 v8.0.0-alpha.1"></a>
  <a href="#安装与快速上手"><img src="https://img.shields.io/badge/node-%3E%3D22.18-1F6F5B?style=flat-square" alt="Node.js 22.18 及以上"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/dependencies-0-1F6F5B?style=flat-square" alt="零第三方依赖"></a>
  <a href="#支持的语言与-ai-宿主"><img src="https://img.shields.io/badge/languages-any-D96B27?style=flat-square" alt="适用于任何语言的仓库"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-526075?style=flat-square" alt="MIT 许可协议"></a>
</p>

仅靠提示词提醒 AI「先读文档再改码」「跑完测试再交差」「别碰敏感文件」并不稳定——对话一长，模型很容易跳过检查直接修改主干、反复原地试错。

**project-forge**（`pf`）把状态账本和门禁规则放到业务仓库之外，通过静态 5 工具 MCP 控制面、物理钩子护栏与本地流程工作台，让每次改码、验证、打回重跑和人工拍板都落在可核验的约束上。它对目标仓库零写入、零第三方依赖，只要安装 Node.js 22.18+ 就能直接使用。

## 目录

<!-- toc:start -->

- [安装与快速上手](#安装与快速上手)
- [核心机制](#核心机制)
- [流程与日常使用](#流程与日常使用)
- [支持的语言与 AI 宿主](#支持的语言与-ai-宿主)
- [CLI 命令速查](#cli-命令速查)
- [许可协议](#许可协议)

<!-- toc:end -->

## 安装与快速上手

支持 Windows、macOS 与 Linux，需安装 **`Node.js >= 22.18`**（使用内置 `node:sqlite`）和原生 **`git`**。全部脚本仅依赖 Node 内置模块，无任何第三方 `npm` 依赖。

| 安装方式 | 命令 | 适合场景 |
| --- | --- | --- |
| **全局安装** | `npm install -g project-forge` | 日常在任意本地仓库直接使用 `pf` |
| **源码克隆** | `git clone https://github.com/FiretrUCK666/project-forge.git` 后在仓库内执行 `npm link` | 参与修改工具本身或源码调试 |
| **直接运行** | `node bin/pf.mjs --help` | 不作全局安装，直接通过 Node 运行 |

安装后可通过 `pf doctor` 确认运行环境，再按以下 3 步开始使用：

1. **打开工作台并绑定任意项目目录**：运行 `pf ui` 打开本地控制台，点击左上角 **`+ 绑定目录`** 填入或探测任意本地文件夹（或在命令行执行 `pf attach <目录>`），全程零修改写入原仓库。
2. **接入 AI 宿主的 MCP（与可选钩子）**：运行 `pf init-mcp --print` 复制标准 `mcpServers` 配置，接入 Claude Code、OpenCode、Codex、Cursor、Antigravity 等支持 MCP 的客户端（同时提供可选 `pf guard` 命令钩子配置增强拦截）。
3. **在对话里直接让 AI 配好 PF 流程**：在任意绑定目录或新对话里直接对 AI 说「帮我用 project-forge 配置这个项目的研发流程、测试检查和规则」，AI 会通过 MCP 自动绑定目录、探测仓库并提交配置提案，你在工作台一键确认即可生效。

```sh
pf doctor
pf init-mcp --print
pf ui
```

## 核心机制

- **仓外双平面零侵入（Control Plane vs Repo Plane）**：所有运行纪元、校验事实、不可篡改 SHA-256 事件哈希链、自定义流程与规则都存放在 `~/.project-forge/`（支持 `PF_HOME` 环境变量重定向），由单写者 `pf broker` 守护进程统一维护；目标仓库只通过真实路径只读绑定，不向项目内注入引擎脚本或篡改 `.git/config`，执行 `pf detach` 后零残留。
- **静态 5 工具 MCP 与按需技能/文档投递**：只暴露 `pf_orient`、`pf_run`、`pf_plan`、`pf_propose` 与 `pf_artifact` 五个固定工具，工具定义启动即冻结，对话中途不增删工具以保护客户端提示词缓存。`pf_orient` 按当前流程和目标路径统一投递关联技能与必读文档：轻量内容随 `pf_orient` 内联送达并记下已读凭证，超大内容自动溢写并通过 `pf_artifact` 分页检索后补签凭证。
- **确定性检查槽位、`rejectTo` 自动打回与停滞刹车**：工作流节点将具体验证命令解耦为 `slot:test`、`slot:lint` 等抽象检查槽位。执行编辑能力后会实时更新范围摘要并失效下游旧验证凭证；验证失败时由 `rejectTo` 自动退回修改节点并递增回卷纪元，连续同错触发停滞刹车，要求说明根因假设后才允许继续下一轮。
- **`pf guard` 命令行钩子与敏感文件护栏**：宿主在 `pre-tool`、`post-tool` 与 `stop` 阶段调用 `pf guard` 时，直接拦下受保护路径（如 `.git/config`、`.git/hooks/`、`PF_HOME`）、Git 绕过标记（如 `--no-verify`、`HUSKY=0`、`LEFTHOOK=0`）、多文件补丁越界写入以及尚未满足前置条件的编辑操作，并在读取文档后自动记录心跳凭证。
- **人类逃生舱与待确认提案**：不会绕过关键审批；遇到阻塞、高风险操作或需要变更规则与资产时，AI 通过 `pf_propose` 提交结构化提案（插入步骤、提升风控、拆分任务、申请单次豁免、注册草稿资产或中止异常运行）。人类在工作台或独立终端运行 `pf approve <短码>` 核对机器真实证据后批准或拒绝，豁免凭证单次核销、不可重放。

## 流程与日常使用

### 绑定项目与对话式配置

<p align="center">
  <img src="assets/readme/workflow.svg" alt="四步闭环：绑定目录（pf attach / 工作台）、AI 定向（pf_orient）、执行与回卷（pf_run · rejectTo）、逃生与模板（pf_propose · 复用）" width="100%">
</p>

从空手接入到多项目复用，核心链路分为 4 步：

1. **绑定目录（`pf attach` / 工作台 / `autoAttach`）**：在工作台点击左上角 **`+ 绑定目录`**、运行 `pf attach <目录> --verify "<命令>"`，或由 `pf_orient` 在对话中自动绑定项目目录，只读识别语言清单与候选脚本。
2. **AI 定向（`pf_orient`）**：会话首步领取当前活跃步骤、可写范围租约 `CapabilityLease`、必读文档与绑定技能；初次接入时 AI 也可探测项目后直接通过 `pf_propose` 提交工作流、槽位和规则提案。
3. **执行与回卷（`pf_run` · `rejectTo`）**：每步操作按当前活跃节点租约执行并签发事实凭证；测试或安全门禁未通过时自动 `rejectTo` 打回编辑节点并要求修复重验，阻塞时可通过 `pf_plan` 反向计算最短合规路径。
4. **逃生与模板（`pf_propose` · 复用）**：真实异常或超限动作交由人类拍板；通过 `pf export-config` 导出脱敏后的工作流、槽位与规则包，在新仓库运行 `pf import-config --file <路径> --apply` 一键复现。

### 双平面隔离与四视图流程工作台

<p align="center">
  <img src="assets/readme/architecture.svg" alt="双平面与隔离拓扑：Plane 1 控制面与 Plane 2 业务仓库零侵入，左侧 5 工具 MCP 与 pf guard，右侧 .worktrees 隔离与独立门禁，底部由四视图流程工作台驱动" width="100%">
</p>

草稿车道（`draft`）可轻量审计原地试改，正式合入车道（`integrate`）或通过 `pf promote --adopt-dirty` 将未提交改动无损迁移至独立 `.worktrees` 隔离工作树，过独立门禁后再合入主干。运行 `pf ui` 打开本地流程工作台，四个视图各司其职（由 `/api/manifest` 动态驱动）：

| 视图 | 核心功能 | 关键保护 |
| --- | --- | --- |
| **`#run`（运行台）** | 三步接入引导、实时执行步骤轨、车道升格（`Promote`）、停滞诊断与机器事实账本 | 隔离展示 `machineTruth` 与 AI 申诉，支持人工审批放行、打回及中止失控任务 |
| **`#rules`（规则与试跑）** | `Skill -> Doc -> Check` 一键联动向导、按作用域分组且支持 `phase` 时机约束的规则编辑器与试跑模拟器 | 编辑前与合入前分阶段拦截，改码后自动令旧校验凭证失效并防空检刷证 |
| **`#flows`（流程编排）** | 按清单渲染的能力预设、拖拽排序步骤轨、全量节点参数面板与毫秒级兼容性预检条 | 一键**设为项目默认**、**仅用于当前会话**或**保存为模板**，支持上游漂移核对与恢复 |
| **`#workspace`（项目与凭证）** | 工作区绑定/解绑与导入导出、**`skill \| doc \| script \| mcp`** 四类资产库、钩子探针自检与活跃授权凭证吊销 | 人类确认、硬件密钥绑定、活跃审批/豁免凭证即时吊销与敏感注册门卫 |

### 能力闭环与日常对话

<p align="center">
  <img src="assets/readme/skills-cycle.svg" alt="执行与资产循环：上层串联 pf_orient、pf_run、pf guard、pf_plan 与 pf_propose，下层由技能库与文档、检查槽位、规则试跑与预检热更新回流流程" width="100%">
</p>

日常使用不需要背命令，直接用自然语言和 AI 对话即可自动驱动：

| 你在对话里怎么说 | 背后发生什么 |
| --- | --- |
| 「帮我用 project-forge 配置这个项目的研发流程、测试检查和规则」 | `pf_orient` 自动挂载并探测清单，AI 通过 `pf_propose` 提交流程、检查槽位和规则提案，你在 `#run` 确认启用 |
| 「先按 TDD 流程修好这个空参数报错，跑通测试再收尾」 | `pf_orient` 领取租约与步骤指引 → `pf_run` 改码并执行 `slot:test` → 失败自动 `rejectTo` 打回重改，全绿后通过门禁 |
| 「把这个草稿改动迁到隔离工作树再走独立审查」 | 运行 `pf promote --adopt-dirty` 把未提交改动迁入隔离 `.worktrees`，进入 `integrate` 车道执行扫描、实证与独立审查 |
| 「改代码前必须先读设计文档，严禁触碰 .env」 | AI 提出规则提案或在 `#rules` 启用 `require_read` 与 `forbid_target`，试跑确认后由 `pf guard` 物理拦截 |

### 可自定义规则与资产分层

<p align="center">
  <img src="assets/readme/docs-layers.svg" alt="四层可定制规则与资产分层：工作流编排（#flows）、门禁规则（#rules）、检查槽位与技能（slots · skills）、人类确认与模板（proposals · #workspace）" width="100%">
</p>

1. **工作流编排（`#flows`）**：纯 JSON 有向无环图，支持从预设起步或空白搭建，自定义节点能力、角色、`rejectTo` 回卷目标、条件谓词与 `docRefs`；通过 `pf diff` 随时核对自定义覆写与出厂基线的差异。
2. **门禁规则与阶段链（`#rules`）**：支持 `先读文档`（`require_read`）、`必过检查`（`require_check`）、`必用技能`（`require_skill`）、`严禁触碰`（`forbid_target`）、`暂停问人`（`require_approval`）、`温和提醒`（`warn_only`）与 `有界重试`（`bounded_loop`），并可按阶段与 `Skill -> Doc -> Check` 联动向导配置。
3. **检查槽位与技能（`slots` · `skills` · `docs`）**：用 `slot:test` 等抽象槽位解耦具体仓库命令，统一管理跨宿主技能（支持 `pf export-skill` 导出可移植 `SKILL.md` 包）与参考文档，由内核按需内联或分页投递。
4. **人类确认与模板（`proposals` · `templates`）**：所有规则新增、外部资产注册与导入团队配置都经过提案队列或人类审批把关，确认后可沉淀为跨项目通用模板。

## 支持的语言与 AI 宿主

**支持任何语言和仓库形态。** 清单探测只用于帮你在绑定目录时预填候选脚本，不会限制适用范围。

| 仓库或宿主情况 | 支持方式 |
| --- | --- |
| **常见清单自动识别** | 只读探测 `Node.js`、`Deno`、`Python`、`Rust`、`Go`、`Java`、`Ruby`、`PHP`、`Swift`、`Elixir`、`Dart`、`C/C++` 与 `Makefile` 等清单中的候选脚本 |
| **任意其他语言与纯文档仓** | 可在 `pf attach --verify "<命令>"` 或工作台 **`#workspace` → 命令槽位** 直接绑定任何构建、测试、Lint 或自定义脚本命令 |
| **任意支持 MCP 的 AI 宿主** | 提供标准 stdio MCP 接入（`pf init-mcp --print`）与主机中立命令钩子（`pf guard`），兼容 Claude Code、OpenCode、Codex、Cursor、Antigravity 等客户端 |

## CLI 命令速查

日常交互可通过工作台与对话自动驱动；在脚本、终端或接入宿主配置时可展开查看完整子命令：

<details>
<summary>展开查看全部 15 个 CLI 子命令</summary>

| 命令 | 用途 |
| --- | --- |
| `pf ui` | 启动本地 `#run` / `#rules` / `#flows` / `#workspace` 四视图工作台 |
| `pf attach [dir] [--workflow <id>] [--verify <cmd>] [--non-interactive]` | 将本地目录只读绑定到控制平面，并可选指定默认流程与检查槽位 |
| `pf detach [dir]` | 解除目录与控制平面的绑定（原仓库零残留） |
| `pf init-mcp [--print]` | 输出主机中立的 `mcpServers` 与可选 `pf guard` 钩子配置片段 |
| `pf orient [dir] [--workflow <id>] [--lane draft\|integrate] [--session <key>] [--new-run]` | 在命令行定向会话、切换工作流/车道或查看能力租约 |
| `pf promote [dir] [--adopt-dirty] [--isolation <mode>]` | 将 `draft` 改动无损迁移至隔离 `integrate` 工作树 |
| `pf approve <shortCode> [--deny] [--reason <text>]` | 在独立终端核对机器证据并批准或拒绝挂起中断 |
| `pf guard --event pre-tool\|post-tool\|stop` | 供宿主钩子调用的确定性前置拦截、已读心跳与停机校验 |
| `pf export-config [dir] [--out <path>] [--dry-run]` | 导出脱敏后的项目工作流、槽位、规则与资产配置 |
| `pf import-config [dir] --file <path> [--apply \| --yes]` | 生成导入提案（默认）或直接应用跨项目导出的配置包 |
| `pf diff [workflowId]` | 查看当前工作流自定义覆写与出厂默认基线的差异 |
| `pf export-skill <id> --out <dir>` | 导出兼容 `SKILL.md` 与 `workflow.json` 的可移植技能包 |
| `pf doctor` | 检查 Node 版本、`node:sqlite`、IPC 端点、守护进程与已绑定目录状态 |
| `pf mcp` | 供 AI 宿主直接拉起的标准 stdio MCP 代理入口 |
| `pf broker` | 后台单写者本地 IPC 守护进程入口（由 `pf` 按需自动拉起） |

</details>

## 许可协议

本项目采用 [MIT](LICENSE) 许可协议。欢迎阅读 [贡献指南](CONTRIBUTING.md) 与 [发版说明](RELEASING.md)。
