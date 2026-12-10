# 本仓全景体检 01：`project-forge v7` 熵增诊断与黄金内核清单

> **TL;DR（核心结论）**
> 1. **真实体量**：不含 `.agents/` 自托管镜像（107,805 行），本仓已有 **769 个文件 / 251,235 行**（其中随包发布的产品代码 **130,697 行**，自用测试与门禁 `scripts/dev/` 占 **78,461 行**）。
> 2. **四大结构税**：双控制面重叠（S1–S4 安装面 vs Day-2 运行面）、**11,641 行纯打包/注入外壳税**（`8,598 行` 双模式安装与 `stdout` 劫持重写 + `3,043 行` `AGENTS.md` 注释区与字节预算管理）、**800 行硬限催生的伪拆分**（254 个产品 `.mjs` 中 41 个挤在 750–799 行）、以及 **1.5 万～2 万行把 Markdown 当数据库用的正则军备竞赛**。
> 3. **性能反讽**：`thin-runtime` 模式下，`pf-run.mjs` 每次命令调用都会把 `~/.project-forge/runtimes/<ver>/` 下全部 224 个文件（5MB）重算一遍 SHA-256；`runtime-cmd.mjs` 为兼容旧路径甚至劫持了 `process.stdout.write` 做全局正则替换。
> 4. **真正的黄金内核仅约 2.5 万～3 万行**：零子进程 Git 读写、Class R/S/I Worktree 依赖池、5 平台方言与双轴身份、仓外 `authGrant` v2 + `EXIT.HUMAN (4)` 单向门、外部 PR `baseRefOid` 锁、实证回执与防作弊门禁、多语言导入图与 Tarjan 判环、纯 Node 几何排版校验引擎。
> 5. **状态目录泛滥**：仓外状态仍散落在 **8 个不同命名空间**，且两份总控 PRD 的 100% 切片虽已合入，净代码量反比目标膨胀了 1 万行。

---

## 1. 全仓定量盘点

### 1.1 按目录与平面拆分

| 目录 / 平面 | 文件数 | 总行数 | 体积 (KB) | 职责 |
| --- | ---: | ---: | ---: | --- |
| `scripts/`（顶层） | 10 | 6,064 | 276 | S1–S4 治理与安装 CLI 入口 |
| `scripts/lib/` | 32 | 11,920 | 501 | 勘察、装配、三方合并、`AGENTS.md`、tar、自更新库 |
| `kit/skills/lib/`（核心，不含 `visual/`） | 129 | 61,389 | 2,688 | Day-2 共享运行内核 |
| `kit/skills/lib/visual/` | 19 | 10,579 | 586 | 懒加载 10 图 Spatial Studio + 纯 Node 几何门禁 |
| `kit/` 其他（`pf-run.mjs` + 4 文档模板） | 5 | 983 | 36 | 运行时路由与四层文档模板 |
| `kit/skills/dev-*`（全部 8 个内置技能） | 71 | 34,122 | 1,721 | 8 套技能 CLI 封装与 `SKILL.md`（其中 `dev-flow` 占 12,927L） |
| `references/` + `templates/` + `assets/` + 根文件 | 48 | 5,640 | 418 | 入口、决策参考、母版模板、SVG 与双语文档 |
| **随包发出的产品层小计** | **314** | **130,697** | **6,226** | `git archive` 导出给用户的全部内容 |
| `scripts/dev/` | 160 | 78,461 | 4,327 | 135 支夹具（68,935L）、8 支 preflight（3,891L）、E2E 与故障矩阵 |
| `docs/`（`TDD.md` + `feature-map.json` + 活跃 PRD + 归档 271 篇 + 发布说明） | 289 | 41,484 | 5,586 | 仅 `docs/archive/` 就占 37,746L / 5.3MB |
| `.github/` | 6 | 593 | 27 | CI/发布工作流与 PR/Issue 模板 |
| **全仓唯一代码总计（不含 `.agents/`）** | **769** | **251,235** | **16,166** | 仓库真实维护负担 |
| `.agents/`（自托管镜像） | 225 | 107,805 | 5,061 | `kit/skills/` 的字节级重复副本（加倍 grep 与 diff 噪音） |

### 1.2 800 行硬限的古德哈特效应与核心耦合重力井

- **卡线堆积**：254 个产品 `.mjs` 中，**63 个 >= 700 行**，**41 个挤在 750–800 行**（如 `flow-lifecycle.mjs` 799L、`doc-locator.mjs` 799L、`review-empirical-state.mjs` 797L、`git-status-fast.mjs` 796L、`worktree-dep-pool.mjs` 796L、`import-graph.mjs` 795L），催生大量 `*-helpers.mjs` / `*-ops.mjs` 人为切缝。
- **最高扇入（被最多文件依赖）**：`git.mjs`（132）、`git-fast.mjs`（72）、`exit-codes.mjs`（68）、`ledger.mjs`（60）、`git-core.mjs`（58）、`cli.mjs`（55）、**`profile.mjs`（54，仍远超取代它的 `repo-adapter.mjs` 21！）**、`markdown-scan.mjs`（46）、`ecosystem-registry.mjs`（38）、`doc-frontmatter.mjs`（35）、`static-gates.mjs`（34）、`platform.mjs`（33）。
- **最高扇出（编排蜘蛛网热点）**：`flow-merge.mjs`（32 导入）、`flow-lifecycle.mjs`（28）、`doc-plan-ops.mjs`（25）、`edit-gate.mjs`（24）、`flow-lifecycle-helpers.mjs`（24）、`review-pack.mjs`（24）、`flow-next/sandbox/flow/doc-audit`（各 23）。

---

## 2. 四大结构性摩擦剖析

### 2.1 双控制面分裂（S1–S4 安装面 vs Day-2 运行面）
- 两套并行探测栈：`scripts/lib/survey-{ecosystem,docs,git-fast,workspace*}.mjs` 与 `kit/skills/lib/profile-sniffer*.mjs` + `ecosystem-registry.mjs` + `git-fast*.mjs` 高度重复。
- 两套平台薄壳：`scripts/lib/platform/index.mjs`（259L）在 `kit/skills/lib/platform*.mjs`（3,533L）之上又包一层。
- 三处模板与三处散文重复：`templates/`（19 文件）vs `kit/skills/templates/`（4 文件）vs `doc-templates.mjs` 内联字符串；协作规则同时在 `references/collaboration.md`（26.9KB）、`templates/agents-project.md`（13.8KB）、`SKILL.md` 与 8 份 `dev-*/SKILL.md` 重复声明。

### 2.2 `vendored` vs `thin-runtime` 双模式税（8,598 行）
为把工具代码塞进别人仓库并在升级时三方合并保护用户手改，堆出了 19 个纯打包/安装/合并/快照/更新/重写模块（`equip*.mjs`, `merge3.mjs`, `backup.mjs`, `tar.mjs`, `update*.mjs`, `handoff.mjs`, `pf-run.mjs`, `runtime-cmd.mjs`, `tool-owned.mjs`, `skill-discovery.mjs`, `overlay.mjs`）：
- `pf-run.mjs`（lines 50–71, 123）在 `thin-runtime` 模式下**每次 CLI 调用都要全量扫描并计算 224 个缓存文件的 SHA-256**，再 `spawnSync` 拉起子进程。
- `runtime-cmd.mjs`（245L）不得不在运行时**猴子补丁劫持 `process.stdout.write` / `process.stderr.write`** 并深度遍历 JSON，用 `VENDORED_CMD_RE` 正则把残留的 `.agents/skills/dev-*/scripts/*.mjs` 改写成 `pf-run.mjs`。

### 2.3 `AGENTS.md` 受管区块、字节预算与声明回查税（3,043 行）
`compose-agents.mjs` + `agents-defaults.mjs` + `agents-sections.mjs` + `compose-agents-helpers.mjs` + `template.mjs` + `claims.mjs` + `protocol.mjs` + `templates/agents-project.md` 专门用于在人类手写的 Markdown 里外科手术式维护 `<!-- project-forge: begin/end/fill -->` 标记、迁移改名标题、死守 24KB/30KB 字节预算、以及反查散文路径。因为兼容旧版导致 `adapter.json` 与 `AGENTS.md` 中的 `Dev Profile` 长期双轨并存。

### 2.4 正则军备竞赛（前 15 个高熵模块携带 >1,400 条正则）
1. **Markdown 当数据库**：`doc-frontmatter.mjs`（115 正则）、`doc-facts.mjs`（112）、`plan-index.mjs`（95）、`markdown-scan.mjs`（94）、`doc-snapshot.mjs`（91）、`doc-requirements.mjs`（82）、`docs.mjs`（78）、`doc-locator.mjs`（77）——手写 YAML frontmatter 解析器，从中文+英文散文里扒拉反引号路径、命令和验收表。
2. **占位符打地鼠**：`doc-audit-helpers.mjs` + `doc-audit.mjs`（78 正则）——靠巨型正则区分 `"0 处 TBD"` 和真未决 `"TBD"`，靠启发式排除 `<T>` 泛型与 `< 10` 数学符号。
3. **CI/配置文本嗅探**：`ci-manifest-parser.mjs`（118 正则）、`survey-docs.mjs`（105）、`profile*.mjs`、`toml-lite.mjs`——零依赖手写 YAML/TOML/Makefile 解析器，刚在 PR #340 又给引号打过补丁。
4. **多语言正则词法与注释卫生**：`static-gates-lexer.mjs`（103 正则）、`static-gates.mjs`（98）、`static-gates-comment-hygiene.mjs`（97）。
5. **可视化正则提取与字符串拼前端**：`visual/render.mjs`（128 正则）、`evidence-erd.mjs`（112，用正则扒 8 种 ORM/DDL）、`evidence-code.mjs`（90），加上 2,876 行手拼 HTML/CSS/SVG/JS 模板字符串。
6. **平台 URL 与 PR 模板水合**：`platform-registry.mjs`（105 正则）、`platform-probe.mjs`（87）、`pr-selfcheck.mjs`（82）。

---

## 3. `kit/skills/lib/` 9 大子系统与 8 个仓外状态目录

全部 148 个模块（71,968 行）归为 9 类：
1. **Git / Worktree / 进程底层**（13 模块, 6,477L）：纯 Node 读 `.git/index` 与对象、跨平台无弹窗进程树超杀、Class R/S/I 依赖池（含 Windows Junction 安全解绑）、纯 `node:zlib` ZIP 快照。
2. **托管平台 / TaskBackend / 协作同步**（21 模块, 12,864L）：5 方言（GitHub/GitLab/GitCode/Gitee/Gitea + `generic-git`）10 键能力矩阵、双轴五态身份、本地/远端统一任务后端、入站 5 维分诊。
3. **规划 / 四层文档 / 内审 / 人审授权**（33 模块, 14,954L）：PRD/SPEC/Todo/TDD 全套解析、切片 DAG、独立内审轮次、**`doc-approval.mjs`（仓外 `authGrant` v2 + 两阶段 `pendingReviews` + 关闭 12 道绕过门）**。
4. **流转策略 / 账本 / 会话 / 守卫**（16 模块, 6,744L）：单任务账本、路由状态机、`session-orient`、`session-topics`、`guard-check.mjs`（`pre-write|pre-commit|pre-push|stop-check`）、遥测信号总线。
5. **实证 / 门禁 / 防作弊**（13 模块, 5,833L）：词法去噪扫描、`arch-rules`、单测反作弊、6 维干净 HEAD 回执缓存、CI 派生合入门禁、结构化实证附件、2 轮停滞熔断、凭据扫描。
6. **企业适配器 / Profile / CI 发现**（12 模块, 5,152L）：`repo-adapter.mjs`（子目录单向收紧 + 外部 PR `baseRefOid` 锁）、12 生态注册表、测试套件盘点。
7. **静态分析 / 导入图 / Feature Map**（11 模块, 5,333L）：`feature-map.json` v2、多语言导入图 + Tarjan SCC 判环、Git `--first-parent` 热点、符号提取。
8. **CLI 封包 / CommandSpec / 归属**（10 模块, 3,846L）：统一 CLI、ACI 封包、4 档退出码、可点击 `file:///`、覆盖层钩子安全扫描。
9. **Visual Studio 懒加载插件**（19 模块, 10,579L）：严格零反向依赖（`core -> visual = 0`），含 10 镜头抽取、Git 机器真相 Diff、正交布线、离线双语 Spatial Studio 与纯 Node 7 项几何门禁。

**仓外状态蔓延**：实际仍分散读写 **8 个目录**：`<gitCommonDir>/project-forge/{state,telemetry}/`、`project-forge-flow/`、`project-forge-govern/`、`project-forge-verify/`、`project-forge-backups/`、`project-forge-cache/baselines/`、`project-forge-conflicts/`、以及 `.worktrees/.state/` + `~/.project-forge/`。

### 两份活跃总控 PRD 现状
- `261201-nextgen-control-plane-prd.md` 与 `261202-visual-studio-and-human-confirm-gate-prd.md` 的全部实施切片均已合并归档，但 `C1–C8` 验收框均未勾完（停在 C8 盲测）。
- **核心教训**：PRD #1 原计划把 `kit/skills/` 从 96.5K 行瘦身至 ~87K 行，结果反而**涨到 107K 行**；视觉瘦身刚做完又被 PRD #2 扩回 10.6K 行；且合入后仍不断在 R5-1/R5-2 打热补丁——证明在旧架构壳上做局部优化已触及天花板。

---

## 4. 减法分类矩阵（Deletion Test）

### A. 保留并提纯（True Domain Gold，约 2.5 万～3 万行）
- **零子进程 Git 底层与 Worktree 依赖池**：`git-core`, `git-fast*`, `git-index-fast`, `git-status-fast`, `git-worktree-env`, `exec`, `worktree-dep-pool`, `worktree-deps`, `concurrency-radar`, `snapshot-zip`。
- **5 平台方言与双轴身份**：`platform-*`, `task-backend*`, `local-issues`。
- **单向门人工确认与防篡改安全内核**：`doc-approval`（`authGrant` v2）, `guard-check`, `gate-enforcement`, `exit-codes`, `repo-adapter`（`baseRefOid` 锁与单向收紧）, `credential-scan`。
- **实证回执与防作弊门禁**：`gate-receipt`, `gate-truth`, `empirical-artifacts`, `review-stagnation`, `verify-state`, `critique-rounds`。
- **多语言导入图与纯 Node 布局/几何引擎**：`import-graph*`, `ecosystem-registry`, `static-analyzer-git`, 以及 `visual/{router,layout*,geometry,viewmodel}`。

### B. 彻底重构（从 Markdown/正则补丁 → 结构化本体与状态内核）
- **10,500+ 行 Markdown 当数据库的规划系统** → 结构化 JSON/SQLite 实体为唯一真相源，人类可读 Markdown 仅做单向投影导出（永不反向正则解析）。
- **双轨配置（`AGENTS.md` Dev Profile + `adapter.json`）** → 唯一结构化适配契约，彻底停止在 `AGENTS.md` 存机器配置。
- **8 个仓外状态目录** → 收敛为单个版本化状态库（SQLite + 统一锁与审计链）。
- **手写多语言正则词法与字符串拼前端** → 语言语义尽量委托项目原生 Linter/AST，可视化工作台作为独立消费 `ViewModel` JSON 的前端壳。
- **19 份重复散文政策** → 由状态机接口动态下发合法动作，薄化全部提示词。

### C. 彻底删除（纯历史外壳税，可减负 >12,900 行产品代码 + 10.8 万行镜像 + 数万行对拍测试）
- `runtime-cmd.mjs`、`pf-run.mjs`、`equip-runtime.mjs`（787L：双模式重写与全树重哈希税）。
- `equip.mjs`、`equip-upgrade/integrity/bootstrap.mjs`、`merge3.mjs`、`tar.mjs`、`zip.mjs`（3,067L：把代码拷进用户仓引发的三方合并/墓碑/回滚税）。
- `.agents/` 自托管重复镜像（225 文件 / 107,805L）。
- `compose-agents*.mjs`、`agents-defaults/sections.mjs`、`template.mjs`、`claims.mjs`、`templates/agents-project.md`（3,043L：往 `AGENTS.md` 外科插注释区和算字节税）。
- `handoff.mjs`、`update*.mjs`、`tool-owned.mjs`、`skill-discovery.mjs`、`overlay.mjs`（3,735L：自造包管理器与目标仓归属仲裁税）。
- 重复封装层：`scripts/lib/platform/index.mjs`、`survey-git-fast.mjs`、`scripts/review*.mjs`（2,307L）。
