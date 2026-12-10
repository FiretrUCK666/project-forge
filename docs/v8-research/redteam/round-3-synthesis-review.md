# 第三轮对抗反思战报（Round 3 Synthesis Review — `Gemini 4 Hydrogen High`）

> **TL;DR（核心结论）**
> 1. **执行模型**：`google-ai-plan/gemini-4-hydrogen#high`（按模型分工规矩执行）。
> 2. **复核结果**：Wave 3（`refs/06..09` + `design/00`）未破坏 4 公理内核，但抓出了 **7 处跨文档口径不一致与潜在膨胀风险**，已全部一次性同步收口进 **`design/00..05`（v2.2 终稿）**，现已达成 **全部 22 份文档 0 矛盾、0 CRITICAL、0 HIGH、`GO`**。
> 3. **本机实测工具链（Windows `win32`）**：已装 `Node v24.22.3`、`git 2.53.0`、`gh 2.103.3`、`pnpm 11.21.0`、`Python 3.12.9`、`uv 0.13.9`、`OpenSSH 9.5p2`、`opencode v2.0.15`；未装 `go` / `glab` / `tea` / `playwright-cli`——因此在 `eval/ablation/` 中强制加入 `baselineProbe` 探针，缺工具链记 `skipped: 'toolchain_unavailable'` 不污染分母（同时把全 5 仓放 CI 矩阵实跑）。
> 4. **净降熵战果**：吸收 6 方法 `ForgeDriver`（`~850L`）+ 剥离 `pf-pack-forges-extra`/`pf-pack-visual-map`/`pf-pack-workflows-default` 后，v8 核心总预算进一步压降至 **`~13,800–15,000` 行**（硬上限 17K，工作台锁死 `<= 2,500L`）。

---

## 本轮揪出并已同步闭环的 7 项核心缝隙

| # | 缝隙类型 | 原先冲突点 | v2.2 单一真相收口方案 | 状态 |
| --- | --- | --- | --- | :---: |
| **1** | **SQLite 单库位置（`CRITICAL`）** | `design/01` L36 & `04` L70 写 `workspaces/<uuid>/kernel.sqlite`，`04` L61 & `00` L25 写全局 `~/.project-forge/kernel.sqlite` | 统一为**全机唯一 `~/.project-forge/kernel.sqlite`**（含 `workspace_roots` 与全部 8 张表）；`workspaces/<uuid>/` 只存 `overlay.json` + `blobs/`；同时删掉 `registry.json` 防双真源漂移，统一补齐 `workflows/`、`sidecars/`、`packs/`、`hosts.json` | **已闭环** |
| **2** | **`pf-arch-map` 彻底封存（`HIGH`）** | `design/03`/`05` Slice 3 仍残留 `packages/pf-pack-visual-map/` | 从 `design/01, 03, 05` 及 Slice 3 彻底移除 `pf-pack-visual-map/`（原 `visual/` 封存至 `~/.dsh/Skills/pf-arch-map/`）；`design/04` 锁死通用零耦合插件槽 `slots.workbenchTab` + 沙盒 `<iframe sandbox="allow-scripts" src="/api/blobs/:sha256">` | **已闭环** |
| **3** | **`ForgeDriver` 与包结构归一（`HIGH`）** | `design/03`/`05` 为 `forge-core` 留 1,700L 且外置 `pf-pack-forges-extra/` + `pf-pack-workflows-default/` | `forge-core/` 正式收口为 **`~850L` 6 方法 `ForgeDriver`**（覆盖 5 平台+内网+本地，`local-driver` 走内核注入的 `LocalTaskStore` 不直连 SQLite）；移除 `pf-pack-forges-extra` 与 `pf-pack-workflows-default`（默认模板留在 `src/packs-default/` `~300L`） | **已闭环** |
| **4** | **Wave 3 验证原语落地（`HIGH`）** | `design/01`/`02` 缺 30 行 `proof.json` 与阶段 B1/B2 拆分 | 将 `proof.json`（`secondViewConfirmed` / `artifactsSurvived` / `canFailProof`）正式合入 `design/01`/`03`（作为 `Fact.artifacts` 落 `blobs/`）；`design/02` 阶段 B 拆为 `review_behavior`（B1 锁 Diff）→ `review_structure`（B2 解锁 Diff）；`FeatureMap` 定位为 `overlay.json` 极薄 `features[]` 数组（~50L 查找，不建新库）；`InvariantLadder` 走原生 `exec://` | **已闭环** |
| **5** | **敌对 `AGENTS.md` 与蜜罐防护（`HIGH`）** | `untrusted_scan` 的 `protectedPaths` 漏了 `AGENTS.md`/`CLAUDE.md`/`.agents/**`；未禁自动加 `Signed-off-by` | 把 `AGENTS.md`/`CLAUDE.md`/`.agents/**`/`.cursor/**` 加入 `protectedPaths`；强制在 `pf orient` 与阶段 B 把仓内 `AGENTS.md`/PR 正文标为不可信数据围栏（免疫 Directus `🤖🤖🤖` 蜜罐）；禁止 `git-sandbox`/`ForgeDriver` 自动追加 `Signed-off-by`/`Co-Authored-By`；`postWorkpad` 永不改写 PR 正文 | **已闭环** |
| **6** | **工作台防膨胀裁减（`HIGH`）** | 照单全收 Wave 3 全部 UI 设想会把工作台吹爆至 4,000–5,500L | 保留高 ROI 核心（3 标签抽屉 `[Skills]`/`[Tools & MCP]`/`[Loops]`、`15L h()`、`LoopForge` 降噪 4 规则、`409` 防断链删除、`Rule Trace` + `Find a way`）；**砍掉**浏览器内分屏 Markdown 编辑器、`Acting as` UI 切换器、4 列 SVG 因果画布（用垂直步骤卡代替），工作台稳守 `<= 2,500L`；`SEP-2640` 延后至 GA 后；区分 5 工具 AI 桥与人类管理 CLI（`attach`/`detach`/`promote`/`approve`/`ui`/`doctor`/`export-skill`） | **已闭环** |
| **7** | **双消融套件与工具链探测（`MED`）** | `design/05` 写 30 合成题 vs `refs/09` 写 15 企业真 PR 题，且本机缺 `go` | 明确分为两套互补套件：`ablation/synthetic-30`（Arm 2 组件删留）+ `ablation/enterprise-15`（5 大开源仓棕地实测）；强制先跑 `baselineProbe`（缺工具链记 `skipped: 'toolchain_unavailable'` 不入分母）+ 为 `opencode/muse-ember-1.1-free#max` 配断点续跑与 429 退避剔除限流耗时 | **已闭环** |

---

## 最终准入裁定

- **跨 22 份文档矛盾数**：`0`
- **残留 `CRITICAL` / `HIGH`**：`0 / 0`
- **最终状态**：**`GO` — 可直接进入 Step 4，由 `google-ai-plan/gemini-4-neon#high` 起草正式总控 PRD、Slice 1–3 技术 SPEC 与 Slice 1 可执行 Todo，并交独立 `gemini-4-neon#high` 审核！**
