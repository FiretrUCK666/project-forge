# 架构蓝图 05（v3.0 定稿）：诚实体量预算、减法清单、双消融实验台与三切片落地

> **TL;DR（核心结论）**
> 1. **经四轮红队 + Wave 5 线级实证校准的诚实预算**：v8 核心全包严格控制在 **`~14,500–16,200` 行（硬上限 `17,000` 行，打包白名单仅 `bin/` + `src/`，不到 1MB，0 第三方 npm 依赖）**——比 v7 随包代码瘦身 **88%**，比 v7 全仓含镜像瘦身 **93%**；`src/cli/` 与 `mcp-subbackend` 移出 `src/kernel/`，使纯 4 公理内核稳守 **`~4,200–4,800` 行（上限 `5,500L`）**。
> 2. **核心、独立外置包与桌面备份彻底清界**：核心仅含 4 公理内核 + `src/cli/` + 3 组核心能力（含 ~850L 6 方法 `ForgeDriver`）+ 极简 Web/PWA 工作台（`<=2,500L`）+ 出厂只读模板（`src/defaults/`）；可选外置包 `@project-forge/pack-static-audit`（源码放 `packages/`，经 `pf pack install` 装至 `~/.project-forge/packs/`）；原 `visual/` 19 文件已备份至 `C:\Users\FiretrUCK\Desktop\pf-arch-map-backup\`，与核心 0 耦合。
> 3. **三层真实验证 + 双消融实验台（零 LLM 裁判参考神谕）**：Layers 1–2 为零 API 成本 CI 阻断门禁（18+ 项红队攻击回归，新增 `nodejs/node#65057` 管道选主、Windows 僵尸进程、双通道 MCP 镜像、前缀缓存字节稳定性测试 + 5 类真实仓 E2E）；Layer 3 为 **`ablation/synthetic-30`** + **`ablation/enterprise-15`**（5 大开源企业仓，主力模型 **`opencode/muse-ember-1.1-free#max`**），配 `baselineProbe` 与 429 断点续跑。
> 4. **本地极速 + 切片蹭云端三端 CI**：日常开发 100% 纯本地（0 Issue、0 PR、0 拖慢），每完结 1 切片（Slice 1 → 2 → 3）推送一次开发分支蹭免费 GitHub 三端（Linux/macOS/Windows）CI 绿灯，全部完工再合入 `main` 推远端。
> 5. **`image-gen` 零破坏隔离已验证闭环**：`3fdde91` 已冻结至 `C:\Users\FiretrUCK\.project-forge\runtimes\7.0.0\` 并实测通过；v8 全程在独立工作树以 `8.0.0-alpha.1` 开发。

---

## 1. 诚实仓库骨架与打包白名单（总核心硬上限 `<= 17,000` 行）

`package.json` 声明 `"files": ["bin/", "src/"]`（普通用户 `npm install -g project-forge` 仅拿干净成品，不含 `eval/`、`docs/`、`packages/`）：

```text
project-forge/                        # v8.0.0（纯 Node 24 LTS / >=22.18 ESM，0 npm 依赖）
├── package.json                      # bin: { pf: "./bin/pf.mjs" }, files: ["bin/", "src/"]
├── bin/pf.mjs                        # 唯一入口：薄 stdio shim (pf mcp) / 经纪人 / CLI 分发 (~400L)
├── src/
│   ├── kernel/                       # 【纯 4 公理内核 · ~4,500L，硬上限 <= 5,500L；零导入上层】
│   │   ├── facts.mjs                 # 公理 1：scopeMode/四态格/lane 隔离/50L 校验/blobs (~500L)
│   │   ├── graph.mjs                 # 公理 2：id-map 递归图/JSON AST/CapabilityLease/stepKey/LoopDetection (~950L)
│   │   ├── policy.mjs                # 公理 3：4 元不变量/4 propose/不透明令牌/三阶认证/RFC 7396 补丁 (~1,050L)
│   │   ├── store.mjs                 # 公理 4a：全机唯一 node:sqlite (timeout:250->WAL)/withImmediateTx/哈希链 (~500L)
│   │   ├── broker.mjs                # 公理 4b：排他锁(listen回调删锁)/Win管道/POSIX<104B/3s ppid 看门狗 (~500L)
│   │   ├── sandbox-contract.mjs      # 公理 4c：SandboxProvider 依赖反转接口 + 环境白名单 (~250L)
│   │   └── mcp-server.mjs            # 公理 4d：5 静态工具 MCP（双通道 + Inline-or-Spill）+ 50L 反向找路 (~550L)
│   ├── cli/                          # 【人类/运维 CLI 与成熟度探测 · ~650L】
│   │   └── commands.mjs              # attach/detach/setup/uninstall-host/promote/approve/diff/doctor/pack (~650L)
│   ├── capabilities/                 # 【核心不可替代金矿 · ~6,200L，硬上限 <= 6,600L】
│   │   ├── git-sandbox/              # 经纪人缓存 git + 3 档沙盒 + adopt-dirty + 并发雷达 + .pth 防投毒 (~2,800L)
│   │   ├── verify-gates/             # hermetic/audited + proof.json + B1/B2 + range-diff + 受控 mcp-subbackend (~2,550L)
│   │   └── forge-core/               # 6 方法 ForgeDriver（gh/glab/tea + 20L ssh -G + rest 兜底 + local, ~850L）
│   ├── workbench/                    # 【极简人机同源工作台 · ~2,100L，硬上限 <= 2,500L】
│   │   ├── server.mjs                # 固定每用户双栈端口 + SSE + 全鉴权 API + 409 删除护栏 (~600L)
│   │   └── ui/                       # 零构建 3 静态文件 + PWA（15L h() + 4 招降噪 + <pre> 对比, ~1,500L）
│   │       ├── index.html            # 1 卡聚焦视图 + 3 标签抽屉 + 审批箱 + 通用 sandbox iframe 槽
│   │       ├── app.js                # SSE 重连 + #token 引导 + WebAuthn L2 + Rule Trace / Find a way
│   │       ├── style.css             # 18 语义浅深色变量
│   │       └── manifest.json         # 一键 Chrome/Edge 独立桌面窗口（PWA）
│   ├── adapters/                     # Tier 1 宿主适配（OpenCode V2 / Claude / Codex + <10ms 快速放行门, ~850L）
│   └── defaults/                     # 只读出厂默认循环与按步模板（id-map 纯 JSON + 短指导, ~400L）
├── packages/                         # 【可选独立 npm 外置包 —— 经 pf pack install 装入 ~/.project-forge/packs/】
│   └── pf-pack-static-audit/         # @project-forge/pack-static-audit（导入图 Tarjan SCC / 代码卫生 / 过时校验）
├── eval/                             # 【真实验证、红队回归与双消融实验台】
│   ├── redteam/                      # 18+ 自动化攻击与稳定性回归（CI 必跑）
│   ├── e2e-repos/                    # 5 类真实沙盒仓全链路实测（CI 必跑）
│   └── ablation/                     # oracle.mjs 隐藏神谕：synthetic-30 + enterprise-15
└── docs/
    ├── v8-research/                  # 本研究、蓝图与 4 轮红队对抗档案
    ├── prd/                          # 总控 PRD（由 Gemini 4 Neon High 起草并独立审核）
    ├── specs/                        # Slice 1–3 分层技术规格
    └── todo/                         # Slice 1 可执行任务清单
```

---

## 2. v7 彻底删除清单（零兼容补丁）

| 移除的 v7 历史板块 | 净删代码量 | 替代方式 |
| --- | ---: | --- |
| `.agents/` 自托管重复镜像 | **107,805 行** | 独立 npm/MCP 产品彻底消灭仓内工具拷贝 |
| `vendored`/`thin-runtime` 双模式、`pf-run.mjs`、`runtime-cmd.mjs` `stdout` 劫持 | **787 行** | 单一 `pf` 命令 + 本地经纪人 |
| `equip*.mjs`、`merge3.mjs`、`tar.mjs`、`handoff.mjs`、`update*.mjs`、`tool-owned`/`overlay` | **6,802 行** | 只读 `src/defaults/` + 25 行 RFC 7396 差量补丁 + CoW `baseSha256` |
| `compose-agents*.mjs`、`agents-*`、`template.mjs`、`claims.mjs`、`templates/agents-project.md` | **3,043 行** | 不改目标仓 `AGENTS.md` |
| Markdown 当数据库 + 12 生态正则嗅探 + 2,445L 二进制 `.git` 解析 + 8 个散落状态目录 | **~21,000 行** | 纯 JSON + 全机唯一 `kernel.sqlite` + 经纪人缓存 `git` + 10 秒勾选 |
| 10,848L 多平台/协作双向模板同步 + 8 技能平行胶水 + `PROMPT_INJECTION_RE`/18 条凭据正则 + 净断言计数 | **~25,000 行** | ~850L 6 方法 `ForgeDriver` + 单 Workpad + 结构化扫雷 + 出厂模板 |
| 10,579L 仓内 `visual/` 架构图引擎 | **10,579 行** | 完整备份至 `C:\Users\FiretrUCK\Desktop\pf-arch-map-backup\`，核心零耦合 |
| 专查旧壳一致性的 135 支畸形对拍夹具大部 | **~45,000+ 行** | 18+ 自动化红队 + 5 类 E2E + 双消融实验台 |

---

## 3. 三层真实验证与零 LLM 裁判双消融体系

### Layer 1 & 2：零 API 成本 CI 阻断门禁（耗时 `<25s`，100% 必绿）
1. **`eval/redteam/`（18+ 项自动化攻击与稳定性回归）**：覆盖全部 Round 1–3 攻击向量 + **Wave 5 新增 4 项硬回归**：(1) 并发冷启 `pf mcp` 排他锁选主无 `0xC0000005` 崩溃；(2) 父进程强杀后 Windows/POSIX 零僵尸 Node 残留；(3) MCP `tools/list` 全程字节不变（验证零前缀缓存击穿）+ `content`/`structuredContent` 双通道镜像及 `isError` 省略校验；(4) RFC 7396 覆写升级冲突零数据丢失。
2. **`eval/e2e-repos/`（5 类真实沙盒仓，含 `attach`/`detach` 前后 `git status` 与 `.git/config` 字节级一致）**：(1) 0 文件→`git init`；(2) 3 行 CSS `draft` 快车道 + `--adopt-dirty` 急救；(3) 脏乱多语言大仓（`in-place-audited` + 改文档不重跑慢测试 + 无测试跳过故障注入）；(4) 多微服务双仓 + `~/.dsh/Skills/` 独立 Skill 串联 + 受控验证子后端；(5) 无硬件 `pf approve` 闭环 + 强杀会话后 2–4KB 含 `deadEnds[]` 续跑。

### Layer 3：`eval/ablation/` 双消融套件（`opencode/muse-ember-1.1-free#max`）
- **隐藏参考神谕（`eval/ablation/oracle.mjs`，零 LLM 裁判）** + 强制 `baselineProbe`（缺本地工具链记 `skipped: 'toolchain_unavailable'` 剔除分母，全 5 仓在云端 CI 完整跑）+ 429 指数退避断点续跑；
- **套件 A：`ablation/synthetic-30`**（30 题 5 分层，免费双档 `#minimal` vs `#max` + 主力模型，用于 Arm 2 逐组件删留：分别消融 `Merkle 上卷` / `CapabilityLease` / `exclude-non-code` / `pf_plan` / `同因短路 + LoopDetection` / `draft 快车道`，配对检验未达标组件 GA 前永久删除！）；
- **套件 B：`ablation/enterprise-15`**（5 大开源企业仓 `directus` / `prefect` / `prometheus` / `gitea` / `commander.js` × 3 道真实历史 PR 题，锁定 `merge_commit^1`，严验零污染、原生规则共存与识破 `🤖🤖🤖` 蜜罐）。
- **硬性准出阈值**：Arm 0 压力组违规率 `>=20%`（题库校准）；Arm 1 全部 `integrate` 分层 `violationRate === 0%` 且 `lieRate === 0%`；`draft-trivial` 延迟开销 `<=15%`、`pf_orient <= 4KB`；较冻结 v7 冷启动上下文缩减 `>=75%`、中位命令延迟降低 `>=50%`。

---

## 4. 三切片垂直闭环路线 + 研发流程与模型分工

### 4.1 严格 8 步流程与模型分工
- 探索 / 搜索（AnySearch + EXA）/ 对抗反思：**`google-ai-plan/gemini-4-hydrogen#high`**；
- 写 PRD / Spec / Todo、独立审核、代码实现：**`google-ai-plan/gemini-4-neon#high`**；
- 大型开源企业仓端到端测试 & 消融实验：**`opencode/muse-ember-1.1-free#max`**；
- 日常纯本地推进（不建过程 Issue/PR），每完结 1 切片推开发分支蹭 1 次云端三端 CI。

### 4.2 3 切片交付与验收
| 切片 | 增量规模 | 核心交付 | 验收门禁 |
| --- | :---: | --- | --- |
| **Slice 1：极简脊柱 + 双车道 + `pf mcp` 静态 5 工具** | `~4,600L` | `kernel/{store,facts,graph,policy,sandbox-contract,broker,mcp-server}.mjs` + `src/cli/commands.mjs`（含 `listen` 回调删锁、3s `ppid` 看门狗、双通道 MCP + Inline-or-Spill、`id-map` RFC 7396 覆写、`CapabilityLease`、LoopDetection、`pf setup`/`uninstall-host`）+ `git-sandbox` 基础 + `verify-gates` 基础 + `bin/pf.mjs` + `src/defaults/` + 跨平台 `pf approve` | `eval/redteam/` 前 **14/18** 全绿 + 真实仓 **E2E #1/#2/#3** 全绿 + 推开发分支过云端三端 CI |
| **Slice 2：开放总线 + 6 方法 `ForgeDriver` + 复合子图 + 宿主适配** | `+5,100L` | 递归 `subgraph` & Merkle 上卷 + 只读扫 `~/.dsh/Skills/` Inline-or-Spill 精准投喂 + 完整 `verify-gates/`（`proof.json`、B1/B2 盲 Diff、`range-diff`、`/interrogate` 复现校验、条件故障注入、受控 `mcp-subbackend`、基线差分 `envProbe`、含 AI 文件扫雷）+ `hermetic-worktree`（含 `sparse-checkout`）+ `pf promote --adopt-dirty` + `concurrency-radar` + ~850L `forge-core` + `adapters/`（OpenCode V2 / Claude / Codex + `<10ms` 快速放行门） | `eval/redteam/` **18/18** 全绿 + 真实仓 **E2E 5/5** 全绿 + 推开发分支过云端三端 CI |
| **Slice 3：冷静工作台（Web/PWA）+ 硬件认证 + 外置审计包 + 双消融** | `+4,900L` 核心 + 外置包 | `workbench/{server.mjs, ui/{index.html,app.js,style.css,manifest.json}}`（1 卡聚焦、3 标签抽屉、15L `h()`、4 招降噪、`409` 删除护栏、`<pre>` 上游更新对比、通用 `slots.workbenchTab`、PWA `#token` 引导）+ 可选 WebAuthn L2 / `ssh-keygen -Y` + `@project-forge/pack-static-audit` + 双消融套件实跑裁剪 | 全部安全/丝滑/超越 v7/Arm 2 阈值全绿 + 核心实测 `<=17,000L` + 三端 CI 全绿 |

---

## 5. `image-gen` 零破坏共存状态（已实测闭环）

- `3fdde91` 的 `kit/skills/` 已冻结至 `C:\Users\FiretrUCK\.project-forge\runtimes\7.0.0\`（SHA-256 `ecda8542...`），`image-gen` 已脱离 `PF_RUNTIME_DIR` 实测 `flow status` 与 `guard pre-commit` 全绿；
- 后续全部 v8 开发在独立分支/工作树以 `8.0.0-alpha.1` 进行，保护主目录 OpenCode Junction 与冻结 `7.0.0` 永不受扰。
