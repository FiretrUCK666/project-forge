# 架构蓝图 03（v3.0 定稿）：开放能力总线、四宿主 MCP 线级规范与独立可插拔生态

> **TL;DR（核心结论）**
> 1. **四宿主实测级 MCP 协议契约（绝不踩坑）**：固定 **5 个静态 MCP 工具**（`pf_orient` / `pf_run` / `pf_plan` / `pf_propose` / `pf_artifact`，命名 `^[a-z][a-z0-9_]{0,29}$`，禁用 `$ref`/`anyOf`/`oneOf`）；`server.instructions < 1,500` 字符；**绝不用 MCP `Prompts`**；每次成功返回**双通道镜像写入 `content` 和 `structuredContent`**（同时满足 Claude/Codex 与 OpenCode/Cursor），`isError: true` 时仅返 `content` 文本并省略 `structuredContent`；单次工单 `<= 8KB` 并内置 `worker.md` 防加戏约束。
> 2. **出厂默认模板 + 零 `merge3` 分层覆写**：老 8 套 Skill 精华作为只读出厂模板随 npm 包发行（`src/defaults/`），**绝不拷进用户的 `~/.dsh/Skills/` 或目标业务仓**；用户在工作台魔改后以 **25 行 RFC 7396 JSON Merge Patch**（结构化配置）或 **Copy-on-Write + `baseSha256`**（Markdown 提示词）存进 `~/.project-forge/`，升级新版只弹非破坏性对比徽章。
> 3. **克制 MCP 代理边界 + 外部 Skill 无感串联**：让宿主 IDE 直连 `github`/`figma`/`context7` 等通用 MCP，**不做万能 OAuth 代理网关**；`pf` 仅在需要截获确定性验证证据时受控拉起验证子后端（带排干 `stderr` 环形缓冲、最长前缀匹配与 `<5s` 崩溃熔断）；Web 优先 `playwright-cli`（省 76% Token），浏览器预设硬禁访问本机工作台端口；用户 `~/.dsh/Skills/` 中的独立 Skill 由引擎只读扫描并在执行对应步骤时通过 `pf_orient` 精准投喂给 Agent。
> 4. **平面 2 独立园艺与证明 Skill 生态（零核心膨胀）**：`repo-verify-lever`（5 动词 UVP）、`repo-arch-lint`、`repo-feature-map`、`repo-correct`（`/correct`+`/no-prose`）以及 6 类证明 Skill（`verify-pbt` / `verify-diff` / `verify-dst` / `verify-trace-tla` / `verify-lean` / `verify-ui-fuzz`）全部保持在核心外独立演进，统一吐 30 行 `proof.json` 与核心对接。
> 5. **核心能力精炼至 `~5,850` 行**：含 `git-sandbox`（~2.8K）、`verify-gates`（~2.2K）、以及 **~850 行 6 方法 `ForgeDriver`**（覆写 5 平台+内网+本地）。

---

## 1. 五个永不变动的静态 MCP 工具（跨四宿主线级安全）

| 工具名 | 职责与 JIT 投喂机制 | 线级硬规范 |
| --- | --- | --- |
| **`pf_orient`** | 领当前工位工单：返回本步短指导、当前 `CapabilityLease`、`deadEnds[]`、有效/失效 `Fact` 与 `next_steps`（内置 `worker.md` 防加戏约束）。**外部 `SKILL.md` 遵循 Inline-or-Spill 契约**：预留 `skillInlineBudget <= 3KB`，超限则按换行截断 `<=2KB` 预览 + `truncated: true` + 挂 `artifactRef` 供 `pf_artifact`/`Read` 分页读（零正则） | 成功时**同时镜像写 `content` + `structuredContent`**；总载荷严格 `<= 8KB`；子代理带 `{ runId, role }` 秒接 |
| **`pf_run`** | 执行任意已登记能力（内置/外置包/Skill/受控验证工具/仓库脚本），做调用期 `CapabilityLease` 鉴权、沙盒隔离、退出码+`proof.json` 校验并签发 `Fact` | 工具名 `^[a-z][a-z0-9_]{0,29}$`；Schema `<4KB`；`isError: true` 时**省略 `structuredContent`** |
| **`pf_plan`** | 50 行反向查找缺失事实的最短合规步（含 `Find a way`） | 纯只读指引 |
| **`pf_propose`** | 4 个类型化动作：`insert_before` / `escalate_risk` / `split_run` / `waiver` | 纯 JSON 字段，零自由 DSL |
| **`pf_artifact`** | `--mode head\|tail\|search` 分段读大日志/diff/超长 `SKILL.md`，32MB/1MB 环形缓冲 | 永不灌爆上下文 |

- **完整人类/运维 CLI 表面（绝不塞进 5 工具 AI MCP 列表）**：
  - 安装与宿主适配：`pf setup [opencode|claude|codex|cursor|--all]`（配置 MCP 与 Tier-1 钩子）、`pf uninstall-host`（干净卸载全部全局钩子）、`pf pack install <pkg>`（安装如 `@project-forge/pack-static-audit`）；
  - 进程与工作台：`pf mcp`（薄 stdio shim）、`pf broker`（单实例经纪人）、`pf ui`（唤醒本机工作台）；
  - 工作区与审批：`pf attach` / `pf detach` / `pf promote [--adopt-dirty]` / `pf approve <短码>` / `pf diff`（对比上游出厂模板差异）/ `pf doctor` / `pf export-skill`。
- **全局钩子防砖铁律（`<10ms` Workspace Gate）**：所有通过 `pf setup` 装入 `~/.config/opencode/` 或 `~/.claude/settings.json` 的 Tier-1 全局适配器，首行必检 **`pf` 可执行文件是否存在 且 当前目录是否登记在 `~/.project-forge/`**；任一不满足立即 `exit 0` 放行，永不卡死未接入仓库或 `npm uninstall` 后的宿主 IDE！
- **`server.instructions` 硬上限**：`< 1,500` 字符，只写总定位与“动工前先调 `pf_orient`”；**绝不用 MCP `Prompts`**。

---

## 2. 四类能力适配、零正则底线与两平面技能分工

### 2.1 四类能力统一接入规则
1. **Built-in 核心能力（`builtin://`）**：经依赖反转接口注册进内核，绝不让 `src/kernel/` 反向导入 `src/capabilities/`。
2. **独立 Skill（`skill://global/` & 只读 `skill://repo/`）**：
   - `pf` 自动只读扫描主机已有技能库（`~/.dsh/Skills/`、`~/.agents/skills/`、`~/.claude/skills/`、`~/.config/opencode/skills/`）及目标仓自有 `<repo>/.agents/skills/`（锚定 `baseRefOid`，**绝不写入目标仓**）；
   - 0 配置纯 Markdown `SKILL.md` 自动为 **`advisory`**（建议步骤）；通过旁挂 `.pf.json` 或仓外 `sidecars/<skillId>.pf.json` 绑定校验器即升格 **`verified`**；
   - **零正则硬规**：只读目录名、`SKILL.md` 存在性、可选首行 `# 标题` 及可选 JSON 旁挂文件，绝不正则解析 Markdown 正文。
3. **受控验证后端 & 外部 MCP（`mcp://`）**：
   - **克制代理原则**：`github`/`figma`/`context7` 等通用外部 MCP 让宿主 IDE 直连；`pf` 仅在需要截获确定性验证证据时按需拉起受控子后端（懒启动 + 持续排干 `stderr` 环形缓冲 + 最长前缀路由 + `<5s` 崩溃熔断 + 浏览器预设硬禁访问本机工作台端口）；Web 验证优先 `playwright-cli`（省 76% Token）。
4. **企业既有脚本（`exec://`）**：
   - `pf attach` **仅对标准 JSON 清单（`package.json`/`deno.json`/`composer.json`）做 `JSON.parse()` + 查静态文件名表**（严禁正则解析 YAML/TOML/XML/Makefile/Shell），弹出 **10 秒人类勾选清单**确认本机安全命令与快/慢标签；`exec://` 永不可自封 `read`；步骤图节点严禁内联 `exec://` 字符串，必须引用已登记 `capabilityId`。

### 2.2 出厂默认模板 vs 用户魔改（零 `merge3`）
- **出厂只读模板（`src/defaults/`）**：把老 8 套 Skill 提纯的默认研发循环（`draft-quick`、`integrate-feature`、`external-pr-review`）和按步指导打包在程序本体内，用户升级时自动获得最新版；
- **用户覆写（`~/.project-forge/overrides/` & `templates/`）**：工作台改结构化配置只落 **~25 行 RFC 7396 JSON Merge Patch**；改 Markdown 指导走整文件 CoW + `baseSha256`；升级若与用户改动冲突，工作台弹非破坏性「上游有更新」徽章（保留我的 / 重置新版 / 对比差异）。

---

## 3. 核心能力（`~5,850` 行）vs 外置独立 Skill 生态

### A. 核心内置能力（`src/capabilities/`）
1. **`git-sandbox/`（`~2,800` 行）**：经纪人缓存原生 `git status --porcelain=v2 -z` / `git rev-parse` / `git write-tree`（彻底删除 2,445 行易碎二进制 `.git` 解析）；3 档沙盒 + `--adopt-dirty` SHA-256 急救 + `concurrency-radar` + `serial-by-overlap` + Monorepo/Python `.pth` 防回指主仓检查 + Junction 先解绑再删 + 跨平台进程树超杀 + ZIP 快照 + 禁自动加 `Signed-off-by`/`Co-Authored-By`。
2. **`verify-gates/`（`~2,200` 行）**：`hermetic-worktree` / `in-place-audited` 验证、30 行 `proof.json` 校验器（`secondViewConfirmed` / `artifactsSurvived` / `soundness` / `canItFailWitness`）、B1/B2 盲 Diff 与 R2+ `range-diff` 增量锁、`/interrogate` 复现即正义校验、`<=6` 条噪声剥离同因短路、结构化 `untrusted_scan`（含 AI 文件路径）、极简核心凭据扫（零字节 `.env*`/私钥文件名 + 5 精确前缀）。
3. **`forge-core/`（`~850` 行，6 方法 `ForgeDriver`）**：`identity` / `getItem` / `postWorkpad`（单评论原地更新，绝不改 PR 正文）/ `openPR` / `getPRStatus` / `mergePR`；委托 `git`/`gh`/`glab`/`tea`（`stdin:ignore` + 超时）与 20 行 `ssh -G` + 单一 `forgeFetch` 方言表 + `hosts.json` 内网显式映射 + 走内核注入的 `local-driver`（合入原子闭单）。

### B. 平面 2 独立可插拔 Skill 生态（全部留在核心外，按需安装组合）
- **仓内原生园艺 Skill**（仅主人显式调用，经正常 PR 落盘且零锁定）：`repo-verify-lever`（生成 `control-<app>` 5 动词 UVP CLI）、`repo-arch-lint`（原生边界 Lint）、`repo-feature-map`（用户视角 Top 3–5 流）、`repo-correct`（`/correct` 规则↔执行器表 + `/no-prose` 消融瘦身）；
- **可插拔证明 Skill**（全部产出标准 `proof.json`，核心零依赖）：`verify-pbt`、`verify-diff`、`verify-dst`（双跑确定性哈希硬锁）、`verify-trace-tla`（TLA+/Quint 真实日志轨迹校验 + Alloy 规约变异）、`verify-lean`（`axiom-audit` + `lake check --paranoid` + 定理签名锁）、`verify-ui-fuzz`（Bombadil）；
- **外置静态审计包**：`packages/pf-pack-static-audit/`（Tarjan SCC 导入环、代码卫生、过时校验，优先委托原生 Linter）；
- **桌面封存归档**：原 v7 `visual/` 19 文件已备份至 `C:\Users\FiretrUCK\Desktop\pf-arch-map-backup\`，核心零耦合。
