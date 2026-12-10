# 深度调研 06（Wave 3A）：Skill 物理落位、四层清晰边界与工作台资产管理

> **TL;DR（核心结论）**
> 1. **彻底终结“多份拷贝 + 8 个项目级 Skill”混沌**：对齐 2026 开放标准（`agentskills.io`、`npx skills` 符号链接、MCP `SEP-2640` Skills 扩展、Lauren Tan `pstack` 单入口路由、OpenCode 技能/插件分层），v8 只有 **1 个全局入口 Skill（`project-forge`）** + **1 个全局引擎目录（`~/.project-forge/`）**，**目标业务仓库零拷贝、零 `.agents/skills/dev-*`、零改写 `AGENTS.md`**。
> 2. **四层边界用“餐厅后厨”秒懂**：**Skill（`SKILL.md`）= 菜谱**（教 AI 怎么思考）；**Capability/Tool（`exec`/`mcp`/`builtin`）= 温度计**（机械执行、AI 无法胡编结果）；**Workflow/Loop（`*.loop.json`）= 出菜流水线**（串顺序、设返工上限和人工卡点）；**文档与状态 = 菜单与卫生记录**（Markdown 给人看，真状态进 SQLite）。
> 3. **物理磁盘四分区零冲突**：Zone A 全局引擎与仓外状态（`~/.project-forge/`，含旁挂 `sidecars/` 给第三方 Skill 绑门禁且不改脏上游目录）；Zone B 唯一规范技能库（`~/.dsh/Skills/`）；Zone C 宿主软链/Junction 桥；Zone D 目标项目仓（默认 0 污染）。
> 4. **工作台是“总控开关板”而非第二套文件库**：在 `[Skills]`、`[Tools & MCP]`、`[Loops]` 三个抽屉里统一发现、开关、新建标准 `SKILL.md`、一键给普通 Skill 升格绑定 `.pf.json` 硬验收，并通过 `pf orient` 与 `pf export-skill` 保证人机零漂移。
> 5. **旧 8 个 `dev-*` 彻底拆解 + `visual/` 干净封存**：8 个技能分别吸收进内核、拆成独立外置包或彻底删除；19 个文件的 `visual/` 架构图原样封存为独立未来技能 **`pf-arch-map/`**，与 v8 核心零耦合。

---

## 1. 四分区物理目录结构（零拷贝、零重名遮蔽、零污染）

基于 2026 行业实证（`agentskills.io` + `npx skills` 单源软链、Codex 同名全局/项目技能遮蔽陷阱、`pstack` 单入口 `/poteto-mode`、MCP `SEP-2640` 动态 `skills/list`）：

```text
ZONE A：全局引擎与仓外状态（由 pf 管理，永不进目标业务仓）
~/.project-forge/
├── kernel.json                      # 每用户固定工作台端口、IPC 管道/Socket 地址
├── registry.json                    # 统一资产索引（扫描到的 Skill 根目录、MCP、已装包）
├── workspaces/<workspace-uuid>/     # SQLite 只读 realpath(gitCommonDir) 映射
│   ├── kernel.sqlite                # 运行记录、Facts、哈希审计链、令牌、中断
│   ├── blobs/<sha256>               # 日志、diff、截图（自动回收）
│   └── overlay.json                 # 本仓库开关（启用哪些 Skill/MCP/Loop）
├── packs/                           # 官方可选能力包（forges-extra / static-audit / workflows-default）
├── workflows/                       # 人类沉淀或工作台保存的可复用循环（*.loop.json）
├── sidecars/                        # 给只读第三方 Skill 外挂的 <skill-id>.pf.json（上游更新零冲突）
└── runtimes/7.0.0/                  # 已冻结的旧版运行时（永久护航 image-gen，零破坏）

ZONE B：唯一规范用户与第三方技能库（标准 agentskills.io 目录）
~/.dsh/Skills/                       #（或标准机 ~/.agents/skills/，全机唯一真源）
├── project-forge/                   # <<< 唯一的全局 pf 总入口 Skill（薄路由 <150 行）>>>
├── pf-arch-map/                     # 独立封存的架构图技能（原 v7 visual/ 19 文件，核心零依赖）
├── image-gen/                       # 用户自有独立技能（不动）
├── oil-ui-pro/                      # 用户自有独立技能（不动）
└── <任意新写或第三方 Skill>/
    ├── SKILL.md                     # 纯 Markdown 即插即用（默认 advisory，0 配置）
    └── .pf.json                     # [可选] 仅当用户主动升格为合入硬卡点时由工作台生成

ZONE C：AI 宿主软链桥（只做 Junction / Symlink，绝不拷贝代码文件）
~/.config/opencode/skills/  ──Junction──▶  ~/.dsh/Skills/
~/.claude/skills/           ──Symlink───▶  ~/.dsh/Skills/
~/.agents/skills/           ──Symlink───▶  ~/.dsh/Skills/
~/.config/opencode/plugins/pf-bridge.ts    （可选 Tier 1 插件）
（Codex OS 沙盒走宿主侧 pf mcp-bridge 5 工具 stdio MCP）

ZONE D：目标业务仓库（默认 0 污染）
<target-repo>/
├── （无 .agents/skills/dev-*！无 AGENTS.md 注释手术！无 .git/config 写入！）
├── .agents/skills/<repo-only>/      # [可选] 仅存该仓库自己专属的业务技能（pf 只读发现）
└── .project-forge.json              # [可选] 仅团队主动共享 Layer 1 红线时才入库
```

- **防重名遮蔽**：所有能力按来源加命名空间前缀（`builtin://`、`pack://`、`skill://global/`、`skill://repo/`、`skill://mcp/`、`mcp://`、`exec://`）；`pf doctor` 自动警告同名全局/项目技能冲突。

---

## 2. 四层清晰心智模型（永远不再把 Skill、工具、流程、文档混为一谈）

| 层级 | 餐厅后厨比喻 | 物理载体 | 核心问题 | 能否签发 `verified` 事实？ |
| --- | --- | --- | --- | :---: |
| **Layer 1：知识 Skill** | 厨师菜谱 | `SKILL.md`（纯 Markdown） | “AI 该怎么想、怎么写才专业？” | **否**（默认 `advisory`，除非配 Layer 2 验证器） |
| **Layer 2：确定性能力/工具** | 电子温度计/烤箱 | `builtin://`、`pack://`、`exec://`、`mcp://` | “哪段真实程序负责执行并测出客观结果？” | **是**（非 LLM 校验器签发） |
| **Layer 3：工作流 / Loop** | 出菜流水线 | `*.loop.json`（递归 `StepGraph`） | “按什么顺序串联、失败打回哪一步、最多试几次、哪步问人类？” | **是**（Merkle 子凭证上卷） |
| **Layer 4：项目文档与状态** | 菜单与卫生记录 | 仓内 `TDD.md`/`specs/`（给人看）+ 仓外 `kernel.sqlite`（真状态） | “这个项目目前是什么现状、做过哪些实证？” | 仅 SQLite 存机器真相，**绝不反向正则解析 Markdown** |

---

## 3. 工作台“总控开关板”交互设计（人机同源零漂移）

默认首屏仍保持冷静的 **1 张聚焦卡片（Focus View）**；展开 Studio 抽屉仅 3 个清晰管理页：
1. **`[Skills]` 技能库**：同屏列出全局自写、官方包、MCP `SEP-2640` 远端/本地技能、以及仓库自有只读技能；开关只写本工作区 `overlay.json`；点 **`+ New Skill`** 填 3 个白话字段即在 Zone B 生成标准 `SKILL.md`（全宿主 1 秒可见）；点「编辑」左侧改 Markdown、右侧勾选绑定任意脚本/MCP 即可把 `advisory` 一键升格为 `verified`（对第三方只读技能写进 `sidecars/` 绝不改脏上游目录）。
2. **`[Tools & MCP]` 工具与插件**：统一展示预设 MCP（Playwright/Figma/Context7 等，浏览器类自带禁止访问工作台端口护栏）与 `pf attach` 10 秒确认的仓库脚本；未知 MCP 工具需经人类认证点击「允许并记住」。
3. **`[Loops]` 流程编排（垂直卡片清单，非杂乱画布）**：点 `+ 添加步骤` 选「AI + Skill / 跑工具脚本 / 人工审批门 / 子循环」并配置返工回指与上限；支持把聊天里跑顺的一次探索一键 **「保存为可复用 Loop」**。
4. **人机零漂移**：吸收 `nano-ontology` 的 `export-skill` 思路——人类从不手改 `project-forge/SKILL.md`，每次会话由 `pf orient` 动态返回当前工作区启用的 2–4KB 活目录。

---

## 4. 旧 8 个 `dev-*` 技能精准拆解去向 + `visual/` 架构图封存方案

### 4.1 8 个旧技能去向总表

| 旧 v7 技能 | v8 去向归宿 | 进核心内核 (`src/`) | 进外置包 / 独立 Skill | 彻底删除 |
| --- | --- | --- | --- | --- |
| `dev-flow` (12,239L) | 拆进内核核心 + 默认循环 | 递归图/策略/SQLite/经纪人 + `git-sandbox` + `forge-core` | `pf-pack-forges-extra`、`pf-pack-workflows-default` | 1,617L 二进制 `.git` 解析、双模式 `pf-run`、CLI 假身份、6 处散落状态目录 |
| `dev-review` (6,172L) | 硬门禁进核心；检查风格进默认循环 | 两段物理审查隔离、条件故障注入、结构化扫雷、熔断器 | `external-pr-review.loop.json`、可选审查风格 Skill | 平行 6 锁状态机、`--no-enforce-gates` 后门、重复静态检查 |
| `dev-edit` (995L) | 底线进核心；重检查进外置包 | 零字节 `.env*` + 5 前缀、`exclude-non-code`、`baseRefOid` 锁 | `pf-pack-static-audit`（优先委托原生 Linter） | 18 条凭据正则、多语言正则词法、软 `--pre-edit` 说教 |
| `dev-plan` (3,255L) | 大部删除；采访拆成可选 Skill | `draft`/`integrate` 分流、统一多轮门禁、真认证令牌 | 可选独立 Layer 1 Skill `pf-spec-clarify/SKILL.md` | Case 1–5 官僚路由、Markdown 当数据库解析器、重复 Critique、伪 `--human-approved` |
| `dev-explore` (1,169L) | 轻量发现进 `attach`；深度拓扑进外置包 | 零正则 `pf attach` 10 秒清单 + `pf artifact --mode search` | `pf-pack-static-audit`（可选符号索引与资产盘点） | 12 生态正则嗅探、跨写 `dev-flow` 账本、重复 `feature-map` 写入 |
| `dev-verify-tools` (1,183L) | 注册进开放总线；`visual/` 独立封存 | 开放总线验证器注册与 `verifierDigest` 绑定 | `pf-pack-static-audit`（过时校验）+ **`pf-arch-map`（封存 `visual/`）** | `scratch/` 独立沙盒、`--skip-run` 后门、错挂 `visual/` |
| `dev-govern` (5,557L) | 审计进 SQLite；体检与发版拆独立包 | 哈希审计链、漂移检测、Worktree GC | `pf-pack-static-audit` + 独立 Skill `pf-release-notes` | `AGENTS.md` 自动回写、`compose-agents` 3,043L、Markdown 文档图谱警察 |
| `dev-iterate` (1,435L) | 融进内核有界循环原语 | `graph.mjs` 原生 `loopPolicy`（上限+同因短路） | `test-hardening.loop.json` | 独立 `iterate.mjs` 壳、可伪造 `--progress-history` |

### 4.2 `visual/` 架构图封存方案（现在先不管，以后进退自如）
- **完全移出 v8 核心**：`src/kernel/`、`src/capabilities/`、`src/workbench/` 对 `visual/` **0 导入、0 引用**（工作台仅留通用 `slots.workbenchTab` 插件槽）。
- **原样封存为独立未来技能 `pf-arch-map/`**：包含标准 `SKILL.md`（不接 `project-forge` 也能单独用）+ 可选 `.pf.json`（打开开关即在工作台进阶抽屉亮起「架构图」标签，输出全落仓外 `blobs/` 绝不污染目标仓）+ 原 19 个 `visual/*.mjs` 引擎文件。
- **Slice 1–2 期间零维护负担**：等 v8 核心跑稳并过消融实验后，再从容决定单独升级还是轻量化改造。
