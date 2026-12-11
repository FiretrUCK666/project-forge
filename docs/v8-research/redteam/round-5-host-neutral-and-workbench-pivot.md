# 第五轮对抗反思战报（Round 5 Red Team — Wave 6 宿主中立化与 6 视图丰富工作台裁决）

> **TL;DR（核心结论）**
> 1. **执行模型**：`google-ai-plan/gemini-4-hydrogen#high`（配合 Wave 6A/6B/6C `AnySearch + EXA` 一手实证）。
> 2. **总裁定：`CONDITIONAL GO`——架构转向完全正确，且顺手抓出了现存 `feat/v8-deterministic-kernel` 代码里的 4 处真实隐蔽 Bug 与 Wave 6 的 4 处矛盾**：
>    - 现存 `mcp-server.mjs:363` 同仓并发对话会互相劫持同一个 `runId`；
>    - 现存 `mcp-server.mjs:63` 允许 AI 自报 `hostHasPostHook: false` 降级门禁；
>    - 现存 `mcp-server.mjs:333` 在 `pf_orient` 超 8KB 时静默清空 `fencedDocs = []`；
>    - 现存 `ui/app.js:67,78` 默认英文且未渲染 `sseConnected` 状态。
> 3. **彻底宿主中立（0 私有宿主 SDK、0 宿主环境变量名、0 偷扫技能目录）**：
>    - 删除 `src/adapters/{opencode,claude,codex,index}.mjs`（`-583L`）与 `commands.mjs` 写死 4 家配置文件的逻辑（`-130L`），替换为单一 **`src/guard/pf-guard.mjs`（~150L，纯 stdin JSON -> exit 0/2）** + `pf init-mcp --print`（只打印标准 MCP 配置，不私改用户配置）；
>    - 并发对话靠通用 `PF_SESSION_ID` + 每 `pf mcp` shim 独立 `shimSessionId` 隔离；`postHookOnline` 由 `pf guard --event post-tool` 真实心跳推导（禁止 AI 自报）；
>    - 必读文档超 3KB 走 Inline-or-Spill，**由 `pf_artifact` 自身签发 `doc.read` 凭证**（零 `PostToolUse` 钩子也能跨全宿主闭环，绝不死锁）；
>    - 严禁在目标仓建 `.project-forge/` 目录（全部存 `~/.project-forge/kernel.sqlite`，仅团队自愿导出的单文件 `.project-forge.json` 经信任确认卡生效）。
> 4. **总核心预算依然严格压在 `<= 17,000` 行内（`~16,731L`）**：砍掉宿主私有适配与目录扫描腾出空间后，**全中文、模块化零构建 6 视图丰富工作台（`~4,120L`）** 完整装进 `<= 17,000L` 总上限（`pf run` 无人值守运行器放外置 `packages/pf-pack-runner/` 避免撑爆核心）。
> 5. **防“依然看不懂”的 3 条铁律**：默认中文 + 0 裸英文 ID + 首次 3 步体验卡；左侧 3 组清晰分区导航 + 全局置顶待拍板黄条；顶部与每条规则显式标明真实防护等级（`物理沙盒锁` / `钩子硬拦截` / `仅工具护栏`）+ 实时同步灯 + 平行对话提醒。

---

## 五大核心决议速查

| 维度 | 改造前（现有 v8 代码 / Wave 6 草稿） | Round 5 定型方案（零矛盾、零补丁） |
| --- | --- | --- |
| **宿主解耦与会话隔离** | 写死 OpenCode/Claude/Codex 适配（939L）+ 偷扫 `~/.dsh/Skills` + 同仓并发抢同一个 `runId` | 删除全部私有宿主代码 → 单一通用 **`src/guard/pf-guard.mjs`（150L）** + 通用 `PF_SESSION_ID`/`shimSessionId` 隔离并行对话 + 显式注册制（零暗箱扫描） |
| **规则引擎与零侵入** | Wave 6B 误提 `<repo>/.project-forge/`；缺非技术用户 7 句型规则原语 | 0 仓内引擎目录（全进 `~/.project-forge/kernel.sqlite`）；新增 `src/kernel/rules.mjs` 实现 **7 条零正则大白话规则原语**（安全约束单调并集，绝不可被下级削弱） |
| **必读文档防死锁** | `pf_orient` 超 8KB 静默清空 `fencedDocs` | 严禁清空；`<=3KB` 内联直推，超 3KB 走 `putBlob` + 摘要桩，**由 `pf_artifact` 读取时自动签发 `doc.read` 凭证**（跨全宿主零死锁） |
| **6 视图中文工作台** | 690 行英文小胶囊，默认英文，无因果图/试跑/规则生成器 | 13 个零构建原生 ES 模块（`~4,120L`，0 依赖/0 `innerHTML`/0 正则）：默认中文 + 3 组侧栏 + 4 列贝塞尔 SVG 因果图 + 试跑预演与找路 + 7 句型规则构建器 + 显式 `+ 接入` + 诚实防护等级与实时同步灯 |
| **预算与门禁** | `workbench` 上限卡死 `2,500L` | 调整 `eval/audit-v8.mjs` 分层上限（`workbench <= 4,500L`，`guard+defaults <= 1,000L`，**总核心红线保持 `<= 17,000L`**），并把前端 `ui/**/*.js` 纳入零正则与零 emoji 审计 |
