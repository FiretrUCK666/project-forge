# project-forge v8 架构大改调研与设计总索引（v3.1 冻结定稿）

> **TL;DR（核心结论）**
> 1. **五波 17 路源码与前沿调研（含 AnySearch + EXA 2026 一手实证）+ 四轮 7 路独立红队对抗已全部闭环**：全部 **29 份模块化文档** 已收口为 **v3.1 冻结定稿（`0` 矛盾、`0 CRITICAL`、`0 HIGH`、`GO`）**。
> 2. **v3.1 终极定型（独立开源 MCP 工具 + 网页工作台）**：
>    - **产品形态**：标准独立开源包（`npm install -g project-forge` -> 打包白名单仅 `bin/`+`src/`，0 第三方依赖，不再寄生 `Skills` 目录；`pf setup`/`pf uninstall-host` 零摩擦接管与安全卸载，全局钩子内置 `<10ms` 未接入仓快速放行门）；出厂模板（`nodes` 为 `id` 键映射对象）只读随包，用户数据与工作台魔改存 `~/.project-forge/`（25 行 RFC 7396 差量补丁 + CoW `baseSha256`，彻底消灭 `merge3`），用户自有独立 Skill（`~/.dsh/Skills/`）留在原位只读接入并遵循 `<=3KB` Inline-or-Spill 投喂契约。
>    - **核心体量与架构**：**纯 4 公理内核（`~4,200–4,800L`，上限 `5,500L`）+ 核心全包 `~14,500–16,200` 行（硬上限 `17,000L`，瘦身 93%）**；全机唯一 `kernel.sqlite`（Node 24 `timeout:250 -> WAL` 单经纪人，`listen()` 回调删锁防 `nodejs/node#65057`，3s `ppid` 防 Windows 僵尸）；**5 个字节不变静态 MCP 工具**（禁 `tools/list_changed` 保 90–99% 前缀缓存，双通道镜像 `content`+`structuredContent`）+ 分层可观测 `CapabilityLease`（主调度物理禁写 `writableGlobs=[]`）+ ~850L 6 方法 `ForgeDriver` + 30 行 `proof.json` 与 B1/B2 盲 Diff + 冷静 Web/PWA 工作台（`<=2.5K`，原 `visual/` 19 文件已备份至桌面 `C:\Users\FiretrUCK\Desktop\pf-arch-map-backup\`）。
> 3. **安全隔离与流程规矩已全部锁定**：`image-gen` 已实测独立运行在冻结缓存 `~/.project-forge/runtimes/7.0.0/`；探索/反思用 `google-ai-plan/gemini-4-hydrogen#high`，规划/审核/编码用 `google-ai-plan/gemini-4-neon#high`，5 大开源企业仓端到端与消融压测用 `opencode/muse-ember-1.1-free#max`；平时纯本地推进，每完结 1 切片推开发分支蹭云端三端 CI。

---

## 一、核心设计公理（不可妥协的底线）

1. **绝不写死业务与结构**：不硬编码目录、语言或固定流程；两平面分离 + Level 0→3 成熟度谱兼得“0 侵入老企业仓”与“独立园艺 Skill 帮仓变强”。
2. **规则移出提示词（外部确定性）**：状态、权限、验收、工具门控全由外部本地经纪人执行，不靠模型自觉或假 CLI 参数。
3. **分形确定性 + 前缀缓存安全**：外层串联与内层机制走同一递归步骤图；5 个静态 MCP 工具永不变动保 90–99% 缓存，靠调用期 `CapabilityLease` + 自动观测回执无感锁死「先看 A 再看 B、先做 A 再做 B、必须用工具 T」。
4. **开放积木与独立生态**：自带出厂模板可随便魔改，电脑已有独立 Skill 与 MCP 只读接入自由串联，高级证明（PBT/DST/Trace-TLA/Lean/Bombadil）全做独立可插拔 Skill。
5. **丝滑与防钻空逃生舱并存**：`draft`/`integrate` 双车道 + 5 类防钻空逃生舱 + 抢救保留 v7/`image-gen` 实战验证的 8 颗明珠（`deadEnds[]`、`range-diff`、`--adopt-dirty` 等）。
6. **零正则、零补丁、真消融**：纯 JSON + `node:sqlite` + 原生工具委托；所有组件接受双消融套件（`synthetic-30` + `enterprise-15`）硬数据裁决。

---

## 二、完整知识树导航（29 份模块化档案）

### 1. 外部一手源码与前沿调研（`refs/` — 14 份）

| 文档 | 波次 | 核心内容 |
| --- | :---: | --- |
| [01-nano-ontology.md](refs/01-nano-ontology.md) | Wave 1 | `JayLZhou/nano-ontology` 3.2K 核心源码、Qwen3-8B 100%→0% 违规铁证、影子世界与 8 盲区 |
| [02-tencent-loopforge.md](refs/02-tencent-loopforge.md) | Wave 1 | `Tencent/LoopForge` 源码拆解、Local 多技能模式弃用复盘、三层刹车与重架构短板 |
| [03-nano-symphony-and-peers.md](refs/03-nano-symphony-and-peers.md) | Wave 2 | `nano-symphony`、`openai/symphony`、`rexleimo/LoopForge` 与轻量本地持久化（禁 `node:vm`、补 `claimEpoch`） |
| [04-host-enforcement-boundaries.md](refs/04-host-enforcement-boundaries.md) | Wave 2 | OpenCode V2 / Claude Code / Codex / Cursor 2026 物理拦截实证与三层纵深防御 |
| [05-fractal-stigmergy-and-escapes.md](refs/05-fractal-stigmergy-and-escapes.md) | Wave 2 | 分形状态图、Merkle 上卷、痕迹协作与 5 类聪明逃生舱理论基座 |
| [06-skill-topology-and-workbench-management.md](refs/06-skill-topology-and-workbench-management.md) | Wave 3 | Skill 物理边界、餐厅后厨四层心智模型与旧 8 技能去向拆解 |
| [07-business-logic-runtime-and-formal-verification.md](refs/07-business-logic-runtime-and-formal-verification.md) | Wave 3 | 业务逻辑五步法、5 动词运行实证（UVP + `proof.json`）、Rung 0–4 阶梯与先实证后看 Diff |
| [08-loopforge-and-nano-ontology-workbench-ux.md](refs/08-loopforge-and-nano-ontology-workbench-ux.md) | Wave 3 | `nano-ontology` 636 行 `h()` 工作台与 `LoopForge` 6 招抗过载轨迹降噪源码拆解 |
| [09-forge-unification-and-enterprise-benchmarks.md](refs/09-forge-unification-and-enterprise-benchmarks.md) | Wave 3 | ~850L 6 方法 `ForgeDriver`（`ssh -G`+单 Workpad）与 5 大公开大型开源企业压测仓（15 真 PR 题） |
| [10-global-maturity-and-capability-lease.md](refs/10-global-maturity-and-capability-lease.md) | Wave 4 | 两平面分离、Level 0→3 成熟度谱与状态门控 `CapabilityLease` + 自动观测回执 |
| [11-lean4-tla-trace-validation-and-dst.md](refs/11-lean4-tla-trace-validation-and-dst.md) | Wave 4 | Lean 4 反作弊（`axiom-audit`/`lake check --paranoid`）、TLA+/Quint 轨迹校验、轻量 DST 与 Bombadil |
| [12-pstack-complete-source-study.md](refs/12-pstack-complete-source-study.md) | Wave 4 | Lauren Tan `pstack` 全 60 技能/22 剧本源码拆解（`/interrogate`/`statechart`/`correct`/`no-prose`/`worker.md`） |
| [13-mcp-broker-jit-and-layered-overrides.md](refs/13-mcp-broker-jit-and-layered-overrides.md) | Wave 5 | AnySearch+EXA：Node 24 零僵尸选主防 `0xC0000005`、四宿主 MCP 双通道实证、克制代理与 RFC 7396 覆写 |
| [14-prompt-cache-and-enterprise-harness-postmortems.md](refs/14-prompt-cache-and-enterprise-harness-postmortems.md) | Wave 5 | AnySearch+EXA：前缀缓存 10× 陷阱（禁 `tools/list_changed`）、企业护栏生死复盘与 Stripe/DeepAgents 原语 |

### 2. 本仓与现有生态实证体检（`audit/` — 4 份）

| 文档 | 核心内容 |
| --- | --- |
| [01-v7-entropy-and-gold.md](audit/01-v7-entropy-and-gold.md) | `project-forge v7` 25.1 万行全景 X 光体检、外壳税统计与减法矩阵 |
| [02-eight-skills-anatomy.md](audit/02-eight-skills-anatomy.md) | 旧 8 个 `dev-*` 技能逐一拆解：硬约束 vs 软漏洞与可抽离原子积木 |
| [03-image-gen-safety-boundary.md](audit/03-image-gen-safety-boundary.md) | `image-gen` 耦合实证与 `~/.project-forge/runtimes/7.0.0/` 冻结实测闭环记录 |
| [04-v7-treasures-and-image-gen-telemetry.md](audit/04-v7-treasures-and-image-gen-telemetry.md) | `image-gen` 112 任务 / 568 信号实战寻宝：精准抢救 8 颗明珠 + 根治 5 项旧摩擦 |

### 3. 新架构蓝图定稿（`design/` — v3.1 冻结终稿，6 份）

| 文档 | 状态 | 聚焦命题 |
| --- | :---: | --- |
| [00-clarity-map.md](design/00-clarity-map.md) | **v3.1 必先读** | 大白话全景总图解：独立开源 MCP 工具分工、用户 vs 开发者、核心机制与桌面备份 |
| [01-axioms-and-ontology.md](design/01-axioms-and-ontology.md) | **v3.1 冻结（GO）** | 4 公理内核、`id-map` 图、Node 24 零僵尸经纪人、唯一 `kernel.sqlite`（`timeout:250`）、`CapabilityLease` 与三威胁模型 |
| [02-fractal-engine-and-escapes.md](design/02-fractal-engine-and-escapes.md) | **v3.1 冻结（GO）** | 双车道、主调度禁写、分层可观测回执、B1/B2 盲 Diff + `range-diff` + `/interrogate`、5 逃生舱与三阶认证 |
| [03-open-capability-bus.md](design/03-open-capability-bus.md) | **v3.1 冻结（GO）** | 5 静态工具双通道 + Inline-or-Spill、完整 CLI（`setup`/`uninstall-host`）、RFC 7396 覆写、~850L `ForgeDriver` 与独立生态 |
| [04-workbench-and-stigmergy.md](design/04-workbench-and-stigmergy.md) | **v3.1 冻结（GO）** | 极简 Web/PWA 工作台（`<=2.5K` + `#token` 引导）、4 招降噪、Level 0→3 成熟度谱与 3 层策略栈 |
| [05-migration-and-deletion.md](design/05-migration-and-deletion.md) | **v3.1 冻结（GO）** | ~14.5K–16.2K 诚实预算（`src/cli/` 分离）、18+ 红队回归、双消融套件（`Muse Ember 1.1 Free#max`）与 3 切片路线 |

### 4. 多轮对抗反思记录（`redteam/` — 四轮 7 路全部闭环）

| 文档 | 状态 | 对抗重点 |
| --- | :---: | --- |
| [round-1-adversarial-review.md](redteam/round-1-adversarial-review.md) | 已闭环 | 3 路红队清除 12+ 项 `CRITICAL`，从 7 公理 6 万行坍缩为 4 公理 |
| [round-2-verification.md](redteam/round-2-verification.md) | 已闭环 | 2 路红队清除 5 新 `CRITICAL`、校准 `node:sqlite` 契约与零正则铁墙 |
| [round-3-synthesis-review.md](redteam/round-3-synthesis-review.md) | 已闭环 | `Gemini 4 Hydrogen High` 合龙 Wave 3，收口全机单库、`ForgeDriver` 与封存边界 |
| [round-4-v3-adversarial-review.md](redteam/round-4-v3-adversarial-review.md) | **已闭环（`GO` 冻结）** | `Gemini 4 Hydrogen High` 终审 v3.0：清零 3 CRITICAL + 4 HIGH + 6 MED（`id-map` RFC 7396 / Inline-or-Spill / 分层观测 / `timeout:250` / `listen` 回调删锁 / `pf setup` 防砖门 / `src/cli` 预算重切） |
