# 第四轮最终对抗审查战报（Round 4 Final Red-Team — `Gemini 4 Hydrogen High`）

> **TL;DR（核心结论）**
> 1. **执行模型**：`google-ai-plan/gemini-4-hydrogen#high`（按模型分工规矩执行）。
> 2. **复核结果**：对 v3.0 全部 7 篇核心文档做极限对抗后，精准揪出 Wave 5 引入的 **3 项 `CRITICAL` + 4 项 `HIGH` + 6 项 `MEDIUM` 缝隙**，并已**100% 原地根治进 `design/00..05` 与 `INDEX.md`（v3.1 终极定稿）**。
> 3. **核心斩获**：
>    - **`[C1]` RFC 7396 数组全替换炸弹**：将 `StepGraphSpec.nodes` 从数组改为 **`id` 键映射对象 `Record<string, NodeSpec | null>`**，彻底杜绝上游升级新增安全节点被用户单步覆写抹掉；
>    - **`[C2]` `pf_orient <= 8KB` vs 25KB `SKILL.md`**：补齐 **Inline-or-Spill 契约**（`<=3KB` 直塞，超出则按换行截断 `<=2KB` 预览 + 挂 `artifactRef` 由 `pf_artifact` 分页读，零正则）；
>    - **`[C3]` 克制 MCP 代理 vs IDE 直连 MCP 的观测死锁**：按可观测档拆分 `CapabilityLease` 前置——`kernel-exec`/`mcp-proxy` 全宿主硬卡，`host-observed`（`Read` + IDE 直连 MCP）仅在活跃 Tier-1 `PostToolUse`/`tool.execute.after` 适配器下硬门控，在 Codex/Cursor/Tier-C 优雅降级为 `advisory` 绝不死锁；
>    - **`[H1–H4]`**：恢复 `DatabaseSync({ timeout: 250 })` + 启动异步退避防 5s 卡死事件循环；`delete brokerEnv.NODE_PENDING_PIPE_INSTANCES` + 由 `pf broker` 在 `server.listen()` 回调里删 `startup.lock`（彻底堵死 `nodejs/node#65057`）；补齐 `pf setup` / `pf uninstall-host` + `<10ms` 未挂载仓零阻断门禁；把 `src/cli/` 与 `mcp-subbackend` 移出 `src/kernel/` 守住 `<=5,500L` 与 `workbench <=2,500L`，校准诚实核心预算为 **`~14.5K–16.2K` 行（硬上限 `17,000L`）**。
> 4. **最终冻结裁定**：**`GO` — `docs/v8-research/`（共 29 份模块化文档，v3.1 终稿）0 矛盾、0 `CRITICAL`、0 `HIGH`，正式冻结并具备启动 Step 4（`Gemini 4 Neon High` 编写正式 PRD / Spec / Todo）的全部前提！**

---

## 本轮 13 项发现与 v3.1 闭环总账

| 编号 | 级别 | 发现问题 | v3.1 根因闭环方案 | 状态 |
| --- | :---: | --- | --- | :---: |
| **C1** | `CRITICAL` | RFC 7396 会整块替换 JSON 数组，导致用户改 1 步覆盖整个 `nodes[]` 并抹掉上游新增安全节点 | `StepGraphSpec.nodes` 改为 **`id` 键对象映射 `Record<string, NodeSpec \| null>`**（拓扑序由 `dependsOn` + 可选 `order` 决定，`null` 精准禁用单步） | **已闭环** |
| **C2** | `CRITICAL` | `pf_orient <= 8KB` 与内联 15–30KB 外部 `SKILL.md`（且禁正则）冲突 | 定义 **Inline-or-Spill 契约**：`skillInlineBudget <= 3KB` 原样内联；超限按换行截 `<=2KB` 头预览 + `truncated: true` + 注册 `artifactRef` 供 `pf_artifact` 分页读 | **已闭环** |
| **C3** | `CRITICAL` | 取消代理 `figma`/`github` 后，无 `PostToolUse` 的 Codex/Cursor/Tier-C 在 `CapabilityLease` 下会永久死锁 `Edit` | 拆分可观测档：`kernel-exec`/`pf` 受控验证后端全宿主硬卡；`host-observed`（`Read` + IDE 直连 MCP，带 `src/adapters/` 规范名映射）仅在 Tier-1 钩子活跃时硬卡，缺失钩子宿主降级 `advisory` 永不死锁 | **已闭环** |
| **H1** | `HIGH` | `DatabaseSync({ timeout: 5000 })` 回退了 Round 2 防事件循环卡死修复 | 恢复 **`{ timeout: 250 }`** + 冷启/交接期非阻塞 JS 异步退避重试 | **已闭环** |
| **H2** | `HIGH` | `env: { ...env, FOO: undefined }` 存在字符串 `"undefined"` 坑；shim 过早删锁会触发双经纪人竞态 `0xC0000005` | 显式 `delete brokerEnv.NODE_PENDING_PIPE_INSTANCES`；传 `--startup-lock <path>` 给 `pf broker`，**仅在 `server.listen()` 绑定成功回调内删锁**；清僵尸锁先原子 `renameSync` 再 `unlinkSync` | **已闭环** |
| **H3** | `HIGH` | 独立 npm 包缺少 `pf setup` / `pf uninstall-host` 及卸载后残余全局钩子防砖保护 | 补齐 `pf setup [opencode\|claude\|codex\|cursor\|--all]` 与 `pf uninstall-host`；全部全局 Tier-1 适配器首行内置 **`<10ms` 快速放行门**（缺 `pf` 或当前仓未登记直接 `exit 0`） | **已闭环** |
| **H4** | `HIGH` | `bus-cli` 与 `mcp-subbackend` 撑超 `src/kernel/ <= 5,500L`；工作台内置 diff/向导撑超 `2,500L` | `bus-cli` 迁 `src/cli/`、`mcp-subbackend` 迁 `src/capabilities/verify-gates/`，内核回落 **`~4.2K–4.8K`**；工作台删自研 diff 与 3 步 `SKILL.md` 向导（改原样并排 `<pre>` + CLI），核心诚实校准为 **`~14.5K–16.2K`（硬上限 `17,000L`）** | **已闭环** |
| **M1–M6** | `MED` | `pf-pack-static-audit` 分发形态、完整 CLI 清单（含 `--adopt-dirty`）、B1 `FeatureMap` 可选性、POSIX socket `<104B`、PWA 令牌引导、`hermetic-worktree` 命名统一，及主调度 `writableGlobs=[]` 物理锁 | 全部同步进 `design/01..05`（`@project-forge/pack-static-audit` 独立包 + `pf pack install`、`pf promote --adopt-dirty`、B1 可选 `FeatureMap`、`<104B` `/tmp/pf-<uid>/broker.sock` 兜底、PWA `#token=` + `history.replaceState` -> `sessionStorage`、主调度 `role='coordinator'` 物理禁写） | **已闭环** |
