---
kind: prd
title: 全生命周期降熵归一化与无Hook拉取式协作架构重构
status: done
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
owner: planner-de-entropy-e13
plan_mode: autonomous
plan_critique: "passed (reviewer=critic-de-entropy-r2, round=2, sha=c14569bedf55, summary=R2 核验通过：S1->S2->S3->S4 线性拓扑与 S2/S3 零文件交集已落地；贴顶>=750L目标校准为<=40并附14份逐文件物理压降账本与5份贴顶防爆约束；C6量化阈值与两处有意识契约迁移声明清晰；无残余 blocker/major。)"
related_spec: null
related_todo: null
multi_spec: true
archive_policy: manual
---

# 全生命周期降熵归一化与无Hook拉取式协作架构重构 — 产品需求说明（PRD）

## 文档信息

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `done`（枚举：`draft \| active \| in_review \| done \| superseded \| dropped`） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 关联 Issue / PR | 未关联 / 未关联 |
| 提出方 / 负责人 | planner-de-entropy-e13 |
| 规划态 | `autonomous`（用户已明确拍板核心架构方向与 4 切片边界，无待决歧义） |
| 关联切片 SPEC | 4 份严格顺序/无冲突切片（见「二、范围与切片拓扑」） |

- **目标读者**：实现者、独立规划评审者（Critic）、代码审查者与后续接手人

## 一、要解决的问题

### 现状与痛点

基于全仓代码盘点与三仓端到端盲测（Round 3）取证，当前 `project-forge` 存在四类结构性熵增，已从单点缺陷演变为跨层维护成本与运行期误报源：

1. **多源复制与正则漂移**：生态清单、多语言扩展名大正则（27 处生产文件命中）、测试文件判定（18 处）、路径/意图解析、`AGENTS.md` 体积三分评估及 15 组高频非导出工具函数分散在 `scripts/lib/` 与 `kit/skills/lib/`。局部修补导致口径冲突：例如 `scripts/lib/protocol.mjs:297` 仍保留硬编码魔数 `22528`；`kit/skills/dev-govern/scripts/govern-docs.mjs:388-405` 在 `AGENTS.md` 29.7KB 时报 `medium`，超 30KB 反而降至 `info` 产生非单调严重度反转；`kit/skills/lib/doc-graph.mjs:29` 硬编码特定宿主目录名；中英文否定语境触发 `doc-audit.mjs:156-170` 与 `triage-rules.mjs` 误升 Case 4；RFC 3986 URI 与 `(new)` 嵌套新路径在 `doc-audit.mjs` 反复误报。
2. **文件扫描 512KB 硬截断盲区与跨语言规则误杀**：`kit/skills/dev-govern/scripts/govern-checks.mjs:37`、`kit/skills/lib/static-analyzer.mjs:38`、`kit/skills/dev-edit/scripts/edit-gate.mjs:410,481,504` 与 `kit/skills/lib/entropy-signals.mjs:56` 均在 `512 * 1024` 字节处硬跳过整文件读取，导致超大源码/测试文件静默漏报（盲测漏报 26,644 行核心文件与 52,145 行测试文件）。同时，C/C++ GoogleTest `DISABLED_*`、JS 断言正则与 `kit/skills/lib/static-gates-lexer.mjs:321-361` 的 `looksLikeCommentedCode` 无语言作用域地套用到 Rust、Shell，产生大量误报；`edit-gate.mjs` 存在基线误选过期远端分支与 `oversized-allow: AGENTS.md` 绕过净增棘轮漏洞。
3. **重文本拷贝式交接与源码反查税**：现有 `kit/skills/lib/handoff-package.mjs`（791 行）、`plan-next.mjs`（644 行）、`session-orient.mjs`（478 行）、`context-brief.mjs`（483 行）四套模块合计 2,396 行，依赖主 Agent 照贴大段简报给子代理。主 Agent 按真实业务自由增删 Prompt 后，拷贝包极易过期（贴旧 `HEAD` SHA）、丢链（盲测父子断链 11/11）并迫使子代理翻源码猜参数（盲测达 84 次）；`flow-merge-claim.mjs` 与 `flow-inspect.mjs:405` 在离线/本地模式仍尝试远端 `git fetch/push`。
4. **跨层双写、贴顶大文件与输出失控**：当前 236 个生产 `.mjs` 文件中，有 50 个贴近 800 行红线（`>= 750` 行）；`scripts/lib/platform/index.mjs`（767 行）与 `kit/skills/lib/github-client.mjs`/`platform.mjs` 双写 REST/身份代码；`scripts/lib/survey-git-fast.mjs`（270 行）与 `kit/skills/lib/git-fast.mjs` 重复解析 `.gitconfig`；`visual-*.mjs` 分裂为 17 文件共 7,173 行且 `govern-audit` `refactoringPool` 最高共变分达 `44.69`；`docs/TDD.md` 膨胀至 75,913 字节；`scripts/lib/render.mjs` 未对 `secretContent`/`trackedWhere` 截断导致 30KB 撑爆 stdout；`references/` 与 `kit/skills/dev-plan/SKILL.md` 存在 10 处超 600 字符压单行绕过行数预算现象。

### 目标用户与使用场景

- **目标项目接入与升级用户（S1–S4）**：在任意语言仓库或空目录执行 `survey.mjs` / `equip.mjs` / `compose-agents.mjs` / `review.mjs` / `handoff.mjs` 的开发者与 AI 代理。
- **日常研发闭环协作者（多 Agent / 单会话）**：在隔离工作树中使用 `dev-explore`、`dev-plan`、`dev-edit`、`dev-flow`、`dev-verify-tools`、`dev-review`、`dev-govern` 的主调度 Agent、实现子代理、评审子代理与人类维护者。
- **`project-forge` 维护者**：运行 `preflight.mjs`、`fixtures.mjs`、`cli-parity.mjs`、`subcommand-parity.mjs`、`govern-audit.mjs` 守住单源不变量的核心维护者。

### 产品目标

1. **单一真相源归一化**：生态与多语言扩展名规则、路径与意图解析、`AGENTS.md` 标记与三分字节评估、15 组高频非导出原语、Git `.gitconfig` 解析与平台客户端各自收敛至唯一权威模块，消除跨层双写。
2. **大文件零盲区与语言作用域门禁**：流式计行/体积统计（仅对 `> 512KB` 文件启用，常规 `<= 512KB` 保持单次读取零性能回退）与受控词法分析解耦；按语言作用域执行静态规则与测试断言检查；补齐 `edit-gate.mjs` 基线与净增棘轮契约。
3. **无 Hook 状态驱动渐进拉取（Pull-Based Orient）+ 逻辑名 Skill 激活 + 主 Agent 长上下文重锚 + 确定性跑偏回弹**：主 Agent 跨阶段或长对话后以 `flow.mjs next` / `doc-plan.mjs next` 极简实时重锚（输出当下边界与极短派发锚点：逻辑 Skill 名 + `taskId` + `role` + 拉取命令），防跳步与残缺派发；子代理首步执行 `flow.mjs orient` 按实时 Git/存单/工作树形态/`receipts`/风险轴作为**纯函数渐进披露**当前步 `requiredSkills`（仅输出逻辑 Skill 名如 `["dev-edit", "dev-flow"]`，优先走宿主原生 skill 加载，仅在无原生工具时按 `AGENTS.md` 约定回退 `.agents/skills/<name>/SKILL.md`）与合法下一步动作；支持任意非线性折返永不靠线性步数锁死；消除 8 份 `kit/skills/*/SKILL.md` 与 `AGENTS.md` 间的规则冲突；四套简报模块从 2,396 行净减 `>= 35%` 至 `<= 1,550` 行；任何主/子代理跑偏均触发「确定性非零码 + 1 行根因 + 1 行恢复命令 + 逻辑 Skill 名」统一回弹。
4. **物理可达的降熵基线与防复发守卫**：全仓贴顶生产 `.mjs`（`>= 750` 行）由 50 个压降至 `<= 40` 个（见下方逐文件物理账本），所有涉及的贴顶文件严禁原地膨胀爆 800 行；`docs/TDD.md` 瘦身至 `< 35KB` 且完整保留全部既有门禁硬锚点；`scripts/dev/preflight-kernel-parity.mjs` 先清净存量后开闸三项防回潮机械守卫。

## 二、范围与非目标

### 本次要做（In Scope）与切片拓扑

为彻底消除伪并行写冲突，4 份切片按严格无文件交集的线性拓扑推进（`S1 -> S2 -> S3 -> S4`），确保 `govern-tests.mjs`、`edit-gate.mjs`、`doc-audit.mjs`、`doc-audit-helpers.mjs` 全部归口 Slice 2，与 Slice 3 零文件交集：

```mermaid
flowchart LR
  S1["S1 核心原语"] --> S2["S2 扫描与门禁"]
  S2 --> S3["S3 拉取状态机"]
  S3 --> S4["S4 瘦身与守卫"]
```

| 切片 | Slug | 前置依赖（`depends_on`） | 核心交付范围 |
| --- | --- | --- | --- |
| Slice 1 | `de-entropy-core-primitives` | `[]`（无） | `kit/skills/lib/ecosystem-registry.mjs (new)`、`kit/skills/lib/path-intent.mjs (new)`、`tool-owned.mjs` 单源标记与三分分级（保 E11 brownfield 无损契约）、`doc-graph.mjs` 去宿主名、15 组非导出原语并入既有底层库 |
| Slice 2 | `streaming-scan-and-gate-truth` | `[de-entropy-core-primitives]` | 四处 512KB 流式解耦（`static-analyzer`/`govern-checks`/`edit-gate`/`entropy-signals`）、`LANG_STATIC_RULES` 与 `static-gates-lexer.mjs` 注释卫生、`doc-audit-helpers.mjs` 占位统计语境、`govern-tests.mjs` 无 CI `orphan-suite`、`edit-gate-scope.mjs (new)` 拆瘦与棘轮封堵、`edit-gate`/`doc-audit` 报错自解释 |
| Slice 3 | `hookless-pull-state-and-flow` | `[de-entropy-core-primitives, streaming-scan-and-gate-truth]` | `flow.mjs orient` 无 Hook 拉取内核与 `subcommand-meta.mjs`/`cli-parity` 对拍、四套 2,396L 简报瘦身至 `<= 1,550L`、离线 claim 与 `opts.offline` 拦截、`caseType: 4`、外环纯文档快路径接线、`bypassAudit` 与 `flow`/`review-pack` 报错自解释 |
| Slice 4 | `cross-layer-dedup-output-and-guards` | `[de-entropy-core-primitives, streaming-scan-and-gate-truth, hookless-pull-state-and-flow]` | `scripts/lib/platform/index.mjs` 与 `survey-git-fast.mjs` 跨层删重、`survey-workspace.mjs` 拆瘦、`visual-*.mjs` 17->12 整合、`docs/TDD.md` 保锚瘦身 `< 35KB`、`render.mjs` 受界输出、接入边界校准、先清存量长行/大正则后开闸 `preflight-kernel-parity.mjs` 三项守卫 |

### 贴顶生产文件（`>= 750` 行）物理压降账本

现状 236 个生产 `.mjs` 文件中 50 个 `>= 750` 行。4 切片实际物理压降至 `< 750` 行的 14 个目标文件如下（目标总量 `<= 40` 个，净降 `>= 10` 个，留 4 个安全冗余）：

| 切片 | 目标压降文件 | 现状行数 | 目标行数 | 物理压降手段 |
| --- | --- | --- | --- | --- |
| Slice 1 | `kit/skills/lib/doc-graph.mjs` | 769 | `< 740` | 删宿主名正则与本地原语拷贝，复用 `tool-owned.mjs` / `git-core.mjs` |
| Slice 1 | `kit/skills/dev-govern/scripts/govern-docs.mjs` | 753 | `< 730` | 删本地多语言扩展名正则与三分判断重复逻辑，消费单源函数 |
| Slice 1 | `kit/skills/dev-plan/scripts/doc-audit.mjs` | 782 | `< 745` | 否定语境、URI/monorepo、`(new)` 父目录闭包迁入 `path-intent.mjs (new)` |
| Slice 2 | `kit/skills/dev-edit/scripts/edit-gate.mjs` | 752 | `< 650` | 抽出 `kit/skills/dev-edit/scripts/edit-gate-scope.mjs (new)` |
| Slice 2 | `kit/skills/dev-govern/scripts/govern-checks.mjs` | 775 | `< 740` | 删本地大扩展名正则与重复读取逻辑，消费 `ecosystem-registry.mjs` 与流式计量 |
| Slice 3 | `kit/skills/lib/handoff-package.mjs` | 791 | `<= 300` | 散文组装收口至 `session-orient.mjs`，仅留薄兼容层 |
| Slice 3 | `kit/skills/dev-flow/scripts/flow-inspect.mjs` | 761 | `< 745` | 公共上下文投影与报错模板收归 `session-orient.mjs` |
| Slice 3 | `kit/skills/dev-review/scripts/review-gates.mjs` | 759 | `< 745` | 报错修复模板收归共享自解释辅助函数 |
| Slice 4 | `scripts/lib/platform/index.mjs` | 767 | `<= 280` | 删约 500 行平行 REST/身份代码，薄适配 `kit/skills/lib/github-client.mjs` |
| Slice 4 | `scripts/lib/survey-workspace.mjs` | 796 | `< 500` | 拆分工作区锁文件与多包拓扑扫描子职责 |
| Slice 4 | `scripts/lib/survey-docs.mjs` | 770 | `< 745` | 决策解析复用 `tool-owned.mjs:readDecisionMap` |
| Slice 4 | `kit/skills/lib/visual-layout.mjs` | 780 | `< 740` | 去重共享图元度量下沉至布局子模块 |
| Slice 4 | `kit/skills/lib/visual-brief.mjs` | 756 | `< 720` | 清理与 `visual-brief-sync.mjs` 重复序列化逻辑 |
| Slice 4 | `kit/skills/lib/visual-router.mjs` | 755 | `< 710` | 压缩重复路由表映射 |

**触达但贴顶（779–798 行）文件防爆红线**：`kit/skills/dev-plan/scripts/doc-plan-ops.mjs`（798L）、`kit/skills/dev-govern/scripts/govern-state.mjs`（785L）、`kit/skills/dev-plan/scripts/doc-plan.mjs`（784L）、`scripts/equip.mjs`（783L）、`scripts/review.mjs`（779L）严禁原地堆增逻辑触碰 800 行红线——新增逻辑必须落入对应子模块（`session-orient.mjs`、`scripts/lib/review-helpers.mjs`、`scripts/lib/equip-bootstrap.mjs`、`kit/skills/lib/plan-next.mjs` 或独立辅助模块），改后严格保持 `< 795L`。

### 明确有意识的契约迁移声明

本改造有两处明确、受控的既有行为契约调整，须同步更新对应回归夹具而非隐瞒变更：

1. **`govern-docs.mjs` `AGENTS.md` 体积分级单调化（Slice 1）**：当 `managedBytes <= 24576` 且 `bytes` 位于 `(24576, 30720]` 时，严重度由 `medium` 校准为 `info`（仅当 `managedBytes >= 22528` 临近受管上限时报 `medium` `docs.agents-managed-near-24kb`），而 `bytes > 30720` 维持 `info`（完全遵守 E11 brownfield 无损保留契约与 `scripts/dev/fixtures-ownership-concurrency-rust.mjs:133`），消除「29.7KB 报 `medium`、>30KB 反降 `info`」的非单调反转。
2. **`edit-gate.mjs` `oversized-allow: AGENTS.md` 收紧为仅豁免静态超限、不绕过净增棘轮（Slice 2）**：登记 `oversized-allow: AGENTS.md` 仅豁免存量超 30KB 但本次净增 `<= 0` 的修改；若本次净增项目正文（`growth.grew === true`），强制触发 `edit.agents-oversized-growth` 硬阻断，同步更新 `kit/skills/dev-edit/scripts/edit-gate.mjs:496` `fixHint` 文案与 `scripts/dev/fixtures-ownership-concurrency-rust.mjs:172-182` 断言。

### 明确不做（Non-Goals）

- **不引入任何第三方依赖**：`scripts/` 与 `kit/` 严格保持 Node 18+ `node:*` 零外部依赖红线。
- **不构建重型 Host Hook 或宿主专属插件**：协作闭环不依赖特定 AI 宿主的私有 Hook、环境变量或专有路径。
- **不破坏既有公开 CLI 契约**：保留全部既有子命令、`--json` 核心字段与 `--handoff` 旧别名向后兼容。
- **不改动归档禁改区**：严禁修改 `docs/archive/` 与 `docs/release-notes/`。

## 三、用户身份与权限

| 身份 | 能做什么 | 不能做什么 | 代码或配置中的载体 |
| --- | --- | --- | --- |
| 主调度 Agent（Coordinator） | 自由编写业务 Prompt 并附 1–3 行不可变锚点派发子代理（无 shell `explore` 时可预跑 `orient --role explore`） | 直接改生产源码、代提 PR、代合 PR、伪造审查回执 | `flow.mjs` / `ledger.mjs` 角色与 `submit --agent` 校验 |
| 实现子代理（Implementer） | 启动后跑 `flow.mjs orient --task <id> --role implementer` 拉取最新上下文，在隔离工作树修改并提交实证 | 自审自批规划文档、自合 PR、绕过 `edit-gate` | `flow.mjs orient`、`edit-gate.mjs`、`flow-lifecycle.mjs` |
| 独立评审者（Critic / Reviewer） | 运行 `doc-plan.mjs critique-scope` 或 `flow.mjs orient --role reviewer` 独立审阅、故障注入并在绿灯后合并 | 审阅自己起草的文档或修改自己审查的业务代码 | `critique-rounds.mjs`、`review-pack.mjs`、`flow-merge.mjs` |
| 人类维护者（Human） | 审批单向门/停损裁决、弱化门禁授权、确认删除工作树与触发发版 | 由脚本越权替代执行不可逆破坏动作 | `approve`、`critique-override`、`cleanup --confirm` |

## 四、关键业务流程

### 无 Hook 拉取式协作主流程（Pull-Based Orient）

1. **主 Agent 实时重锚与派发**：主 Agent 每次跨阶段推进或经历长对话后先跑 `flow.mjs next` / `doc-plan.mjs next` 从实时 Git + 账本重算当前边界与派发锚点（不靠模型记忆，防跳步与残缺 Prompt），再按真实业务自由编写 Prompt 并附 1–3 行不可变锚点（逻辑 Skill 名 + `taskId` + `role` + 拉取命令）；派发无 shell 只读 `explore` 子代理时，主 Agent 预跑 `flow.mjs orient --role explore` 或直接附逻辑 Skill 名 `dev-explore` 与 1–3 行目录/文档锚点。
2. **子代理首步渐进拉取与按逻辑名加载 `requiredSkills`**：有 shell 子代理启动后首步执行 `flow.mjs orient`（独立规划评审执行 `doc-plan.mjs critique-scope`），引擎作为实时 Git + 账本 + `receipts` + 风险轴的**纯函数**，仅渐进披露**当前这一步**所需的 `requiredSkills`（逻辑 Skill 名列表，如 `["dev-edit", "dev-flow"]`；宿主原生加载优先，无原生工具时按 `AGENTS.md` 约定回退相对路径 `.agents/skills/<name>/SKILL.md`）、冻结 `C1..Cn`、本步合法下一步动作与条件触发指引（仅命中 `faultInjectionRequired` / `visualCheckRequired` 时披露对应指引，不提前倾倒后续 10 步），彻底终结子代理游离于技能体系（Round 3 实测 `0/11`）与非线性折返锁死。
3. **真实实证与确定性跑偏回弹**：子代理执行改动与真实端到端/形式验证；任何主或子代理一旦跑偏（漏 `edit-gate`、未跑真实 E2E/形式验证就 `submit`、未过 `check-empirical`/`check-fault` 直接看 diff、跨角色 `merge`、`HEAD` 漂移），状态机命令立即返回「确定性非零码 + 1 行根因 + 1 行精确恢复命令 + 对应逻辑 Skill 名」，强制拉回正轨。
4. **回执与闭环终检**：子代理通过唯一闭环命令落盘实证/审查令牌；`flow status` 与 `scripts/review.mjs` 显性校验无外环旁路合入痕迹。

## 五、状态与业务规则

| 对象 | 状态 | 允许的迁移 | 迁移的触发条件 |
| --- | --- | --- | --- |
| 总控 PRD（`multi_spec: true`） | `draft -> active -> done` | 规划者起草 -> Critic 审过批准 -> 4 切片全合入归档 | `doc-plan.mjs audit` 零阻断 + 独立 Critique 通过 + 全部子切片 `implemented` |
| 切片 SPEC + Todo | `draft -> approved -> implementing -> in_review -> implemented` | 按 `S1 -> S2 -> S3 -> S4` 推进 | 前置切片已合入，当前切片通过 `audit`、Critique、`approve`、实证与独立审查 |
| 任务认领租约（Claim Lease） | `unclaimed -> claimed -> released` | `local-only`/`local-ledger-only`/`--offline` 严禁远端 `git fetch/push` | `flow-merge-claim.mjs` 与 `flow-inspect.mjs` 统一拦截离线/本地模式 |
| 大文件分析结果 | `full -> truncatedAnalysis` | `<= 512KB` 单次读取；`> 512KB` 流式计行 + 受控前 512KB 词法扫描并显性告警 | 扫描引擎按大小分层，永不静默跳过任何源码或测试文件 |

## 六、复用既有模块

- `kit/skills/lib/tool-owned.mjs`：扩展为全仓统一标记词法、`AGENTS.md` 三分分级与决策列表解析单源。
- `kit/skills/lib/git-core.mjs`、`kit/skills/lib/cli.mjs`、`kit/skills/lib/markdown-scan.mjs`、`kit/skills/lib/doc-frontmatter.mjs`、`kit/skills/lib/feature-map-graph.mjs`、`kit/skills/lib/platform-http.mjs`：按 `scripts/dev/preflight-kernel-parity.mjs:30-69` 单源表承接 15 组非导出重复原语收口，不新造冗余工具文件。
- `kit/skills/lib/command-lex.mjs`：复用词法切分并承接 `isTestCommandIntent`。
- `kit/skills/lib/github-client.mjs`、`kit/skills/lib/platform.mjs`、`kit/skills/lib/git-fast.mjs`：承接 `scripts/lib/platform/index.mjs` 与 `scripts/lib/survey-git-fast.mjs` 跨层删重。
- `kit/skills/lib/handoff-package.mjs` `ROLE_BOUNDARY`：作为 `flow.mjs orient --role` 的角色边界唯一真相源。

## 七、非功能要求

| 维度 | 要求 | 怎么验 |
| --- | --- | --- |
| 性能与容量 | 常规 `<= 512KB` 文件保持单次读取零性能回退；`> 512KB` 文件以 64KB 固定缓冲流式计行（支持 `>= 10MB`）；`bench.mjs` 核心命令不劣化 | `node scripts/dev/bench.mjs` 与超大文件合成 fixture |
| 零依赖与可移植 | `scripts/` 与 `kit/` 零第三方 npm 依赖，不硬编码任何 AI 宿主名称或私有目录 | `node scripts/dev/preflight.mjs` |
| 向后兼容 | 既有 CLI 参数、`--handoff`、旧单行 JSON lease commit、旧 `AGENTS.md` `customized` 标记与 E11 brownfield 均兼容 | `node scripts/dev/fixtures.mjs`、`cli-parity.mjs`、`subcommand-parity.mjs` |
| 防漂移守卫 | 15 组单源原语、跨生态多语言大正则、文档压单行超 600 字符/超字节在 CI 100% 机测拦截 | `node scripts/dev/preflight.mjs` 与 `node scripts/dev/verify-injections.mjs --jobs 4` |

## 八、验收标准

<!-- criteria:start -->
- [x] C1: `kit/skills/lib/ecosystem-registry.mjs (new)` 与 `kit/skills/lib/path-intent.mjs (new)` 成为全仓唯一生态/扩展名与路径/意图单源；`tool-owned.mjs` 统一标记解析与单调 `AGENTS.md` 三分分级（保住 E11 brownfield `info` 契约并删净 `protocol.mjs:297` 魔数 `22528`）；15 组具名非导出重复原语全部并入既有底层库，经 `node scripts/dev/preflight.mjs` 与 `node scripts/dev/fixtures.mjs` 全绿验证。
- [x] C2: `static-analyzer.mjs`、`govern-checks.mjs`、`govern-tests.mjs`、`edit-gate.mjs`、`entropy-signals.mjs` 完成分层流式计行与词法解耦（`> 512KB` 源码/测试零漏报并标 `truncatedAnalysis`）；`LANG_STATIC_RULES`、`static-gates-lexer.mjs` 注释卫生、`doc-audit-helpers.mjs` 占位计数语境与 `govern-tests.mjs` 无 CI `orphan-suite` 全部正反通过；`edit-gate.mjs` 抽出 `edit-gate-scope.mjs (new)` 压至 `< 650L`、优先 `taskLedger.baseSha` 且封堵 `oversized-allow: AGENTS.md` 净增绕过（同步更新 `fixtures-ownership-concurrency-rust.mjs:172-182`）。
- [x] C3: `flow.mjs orient` 落地极短锚点 + 实时渐进拉取协议（复用 `ROLE_BOUNDARY`、按 `role + taskState + riskTier/smoke/faultInjection` 确定性返回逻辑 Skill 名数组 `requiredSkills`、注册 `--role` 并通过 `cli-parity.mjs` 与 `subcommand-parity.mjs`）；`flow.mjs next` / `doc-plan.mjs next` 提供主 Agent 长上下文实时重锚（输出当下边界与极短派发锚点）；在 `templates/agents-project.md` 与 8 份 `kit/skills/*/SKILL.md` 对齐「主代理重锚带锚点 + 子代理首步按逻辑名加载 `requiredSkills`（无原生工具时回退 `.agents/skills/<name>/SKILL.md`）」双向契约且零跨技能规则冲突；统一跑偏回弹契约覆盖 5 类典型跑偏（确定性非零码 + 1 行根因 + 1 行恢复命令 + 逻辑 Skill 名）；四套简报模块总行数从 2,396 行净减 `>= 35%` 至 `<= 1,550` 行（每文件 `< 550L`，保留 `--handoff` 兼容）；`flow-merge-claim.mjs` 与 `flow-inspect.mjs` 离线/`--offline` 零远端网络调用、`doc-plan-ops.mjs` 为 `all/pair/spec` 写 `caseType: 4`、外环纯文档快路径打通并由 `flow status`/`scripts/review.mjs` 检出旁路合入痕迹。
- [x] C4: 完成跨层 Deletion Test（`scripts/lib/platform/index.mjs` `<= 280L`、`scripts/lib/survey-git-fast.mjs` 删重复 `.gitconfig` 解析、`scripts/lib/survey-workspace.mjs` `< 500L`、`visual-*.mjs` 17 文件整合至 `<= 12` 文件且 `refactoringPool` 最高分 `< 32`、`docs/TDD.md` 保全部既有门禁锚点并瘦身至 `< 35KB`），全仓贴顶生产 `.mjs`（`>= 750L`）由 50 个压降至 `<= 40` 个，`scripts/lib/render.mjs` 输出受界确保 `NEEDS_HUMAN` 位于前 4KB。
- [x] C5: 先清净存量 4 份超长行文档与 27 处散落多语言大正则后，`scripts/dev/preflight-kernel-parity.mjs` 上线三项防回潮守卫，且全套仓库门禁（`preflight.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`cli-parity.mjs`、`subcommand-parity.mjs`、`bench.mjs`、`e2e-zip-harness.mjs`、`compose-agents.mjs . --check`、`equip.mjs . --check`、`review.mjs .`、`sync-toc.mjs --check`、`govern-audit.mjs audit .`、`verify-injections.mjs --jobs 4`）全部绿灯。
- [x] C6: 4 个切片全部合入后，基于与 Round 3 同构的三仓 OpenCode 端到端盲测会话转录统计复测（Round 4，基线 `main @ 040e4f8c`，统一 `commandcode/deepseek-v4.1-flash#max` 导出全部 17 会话实测）：`greenfield-r4` 主->子任务链路断链率由 `11/11` 降至 `0`（`7/7` 零错命令/旧 SHA/错令牌），子代理首步主动加载 `requiredSkills` 比率由 `0/11` 提升至 `7/7 (100%)`；`zed-dual-a` 源码反查由 `31/83` 降至 `0/50 (-100%)`、`zed 5 子代理` `0/411`、`gf Day-2 主 Agent` 与 `reviewer-3` 均 `0` 次；Round 3 确认的全部 4 项 P0（离线 `claim`、`oversized-allow` 棘轮、`survey` 30KB 截断、`>512KB` 14/14 巨文件流式检出）及核心 P1 复测清零（0 项复现），且 `scripts/review.mjs` 与 `flow status` 对外环旁路样本 100% 检出；如实记录 Round 4 新暴露与部分残留项（2 P0 + 11 P1）已收口转入下一代控制面总控 PRD `docs/prd/261201-nextgen-control-plane-prd.md` 根治。
<!-- criteria:end -->

## 九、待拍板问题

- 已定：核心无 Hook 拉取式协作协议、`S1 -> S2 -> S3 -> S4` 零文件交集拓扑、两处有意识契约迁移与全部量化基线均已定案，无遗留待拍板项。

## 十、成功度量

| 度量 | 现状基线 | 目标 | 怎么采集 | 什么时候看 |
| --- | --- | --- | --- | --- |
| 贴顶生产 `.mjs` 文件数（`>= 750` 行） | 50 / 236 | `<= 40`（物理压降 `>= 10` 个） | Node 全仓行数统计脚本 | Slice 4 交付后 |
| 四套简报模块合计行数 | 2,396 行 | `<= 1,550` 行（每文件 `< 550L`） | Node 行数统计 | Slice 3 交付后 |
| `docs/TDD.md` 文件字节数 | 75,913 B | `< 35,840` B（`< 35KB`） | `statSync('docs/TDD.md').size` | Slice 4 交付后 |
| `visual-*.mjs` 文件数与最高共变分 | 17 文件 / 44.69 | `<= 12` 文件 / `< 32` | `govern-audit.mjs audit . --json` | Slice 4 交付后 |
| 超 512KB 源码/测试静默漏报数 | 4 处扫描入口漏报 | 0 处漏报 | `fixtures.mjs` 合成大文件断言 | Slice 2 交付后 |
| 三仓盲测源码反查税 / 断链率 / 首步加载 Skill 率 | 84 次 / 11/11 / 0/11 | `<= 33` 次（降 `>= 60%`） / 0 / `>= 90%` | Round 4 同构三仓盲测转录统计 | 全部 4 切片合入后 |

- **如果目标没达到**：任一量化指标未达标则阻断对应切片合入，查明遗留重复源或缺失提示并修复，不放宽验收阈值。

## 十一、门型与回滚路径

- **门型判定**：`two-way`（全量改造均在仓库代码、内置技能脚本与静态守卫内演进，且严格保持公开 CLI 兼容；但触及 `scripts/lib/`、`kit/`、`templates/`、`scripts/dev/preflight.mjs`、`AGENTS.md` 高风险路径，每切片须独立审查 + 故障注入）。
- **回滚路径**：按 `S1 -> S2 -> S3 -> S4` 逐切片独立 PR 合并；若单个切片合入后引入回归，使用 `git revert <merge-sha>` 反向提交并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`。

## 十二、依赖与前置条件

| 依赖 | 类型 | 就绪状态 | 没有它会怎样 |
| --- | --- | --- | --- |
| 独立 Critic 规划内审通过 | 流程门禁 | 待复审（Round 2） | 按 Case 4 规范不得进入 `approve` 与源码实现 |
| 线性切片顺序 `S1 -> S2 -> S3 -> S4` | 技术依赖（内部） | 已排定零文件冲突 | 跨切片抢跑会导致依赖原语缺失或合并冲突 |
| 三仓 OpenCode 盲测复测环境 | 验收依赖 | 已就绪 | 未复测前不可勾选 C6，必须如实标明仅过单测与 E2E 沙盒 |

## 十三、风险与开放问题

| 风险 | 可能性 | 影响 | 缓解办法 |
| --- | --- | --- | --- |
| 贴顶文件（779–798L）在改动中突破 800 行门禁 | 中 | 阻断 `edit-gate` 与 `govern-audit` | 明确规定新增逻辑抽出至指定子模块，严禁原地堆增 |
| `docs/TDD.md` 瘦身误删既有测试依赖锚点 | 中 | `preflight-suite`/`fixtures-docs`/`fixtures-conv-s3`/`fixtures-repo-alignment` 失败 | 在 Slice 4 列出全部 4 处锚点清单并在改后全跑全套夹具 |
| `preflight-kernel-parity.mjs` 新守卫开闸前存量未清净 | 高 | 自举 CI 立刻翻红 | 严格遵守「先清净存量长行与散落大正则，再开闸守卫」的实现顺序 |
| 改 `kit/skills/` 忘同步 `.agents/skills/` | 中 | `equip.mjs . --check` 失败 | 每切片 Todo 硬绑定 `node scripts/equip.mjs .` 与 `--check` |

## 澄清与补充记录

- 已确认（用户拍板）：无 Hook 协作采用「主 Agent 自由业务 Prompt + 1–3 行不可变锚点 + `flow.mjs orient` 实时拉取 `requiredSkills` + 子代理首步主动加载对应 `SKILL.md` + 统一确定性跑偏回弹契约」。
- 已确认（Critic R1 闭环）：采纳 `S1 -> S2 -> S3 -> S4` 零文件冲突拓扑、校准贴顶文件目标至物理可达值 `<= 40`、显式声明两处有意识契约迁移并收紧 C6 盲测口径。

> 本总控 PRD 走 `1:N` 四态闭环：4 份切片按序经独立审查合入主干并追加进度，全部分支交付完成后随最终切片统一归档至 `docs/archive/prd/`。
