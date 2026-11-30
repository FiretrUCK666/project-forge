---
kind: prd
title: 全生命周期降熵归一化与无Hook拉取式协作架构重构
status: draft
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
owner: planner-de-entropy-e13
plan_mode: autonomous
multi_spec: true
plan_critique: pending
related_spec: null
related_todo: null
---

# 全生命周期降熵归一化与无Hook拉取式协作架构重构 — 产品需求说明（PRD）

## 文档信息

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（枚举：`draft \| active \| in_review \| done \| superseded \| dropped`） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 关联 Issue / PR | 未关联 / 未关联 |
| 提出方 / 负责人 | planner-de-entropy-e13 |
| 规划态 | `autonomous`（用户已明确拍板核心架构方向与 4 切片边界，无待决歧义） |
| 关联切片 SPEC | 4 份正交切片（见「二、范围与切片拓扑」） |

- **目标读者**：实现者、独立规划评审者（Critic）、代码审查者与后续接手人

## 一、要解决的问题

### 现状与痛点

基于全仓代码盘点与三仓端到端盲测取证，当前 `project-forge` 存在四类结构性熵增，已从单点缺陷演变为跨层维护成本与运行期误报源：

1. **多源复制与正则漂移**：生态清单、源码扩展名正则（12 套以上）、测试文件判定（18 处）、路径/意图解析、`AGENTS.md` 体积三分评估及非导出高频工具函数（15 组以上）分散在 `scripts/lib/` 与 `kit/skills/lib/` 多个文件中。局部修补导致口径互相打架：例如 `scripts/lib/protocol.mjs:297` 仍保留硬编码魔数 `22528`；`kit/skills/dev-govern/scripts/govern-docs.mjs:388-403` 在 `AGENTS.md` 29.7KB 时报 `medium`，超 30KB 反而降至 `info`；`kit/skills/lib/doc-graph.mjs:29` 硬编码特定宿主目录名；中文/英文否定语境触发 `triage-rules.mjs` 误升 Case 4；RFC 3986 URI 与新路径隐式父目录在 `doc-audit.mjs` 反复误报。
2. **文件扫描硬截断盲区与跨语言规则误杀**：`kit/skills/dev-govern/scripts/govern-checks.mjs:37` 与 `kit/skills/lib/static-analyzer.mjs:38` 以 `512 * 1024` 字节硬跳过整文件读取，导致超 512KB 的超大源码/测试文件在行计数、体量告警与测试审查中静默消失（盲测中漏报 26,644 行核心文件与 52,145 行测试文件）。同时，面向单一语言的静态启发式（如 C/C++ GoogleTest 的 `DISABLED_` 前缀、JS 风格断言正则、注释代码块识别）无作用域地套用到 Rust、Shell 等语言，造成大量误报；`edit-gate.mjs` 存在基线误选过期远端分支与 `oversized-allow: AGENTS.md` 绕过净增棘轮漏洞。
3. **重文本拷贝式交接与源码反查税**：现有 `kit/skills/lib/handoff-package.mjs`（791 行）、`plan-next.mjs`（644 行）、`session-orient.mjs`（478 行）、`context-brief.mjs`（483 行）四套模块合计 2,396 行，通过拼接长篇散文简报要求主 Agent 照贴给子代理。主 Agent 在真实业务交互中必然自由增删 Prompt，粘贴式简报极易过期（贴旧 `HEAD` SHA）、丢链（父子 `taskId`/角色/回执断链）并迫使子代理反复翻源码猜参数（盲测记录达 84 次）；`flow-merge-claim.mjs` 在 `local-ledger-only` 模式下仍尝试远端 `git fetch/push`，阻塞离线协作闭环。
4. **跨层双写、贴顶大文件与输出失控**：当前 236 个生产 `.mjs` 文件中，有 50 个贴近 800 行红线（`>= 750` 行）；`scripts/lib/platform/index.mjs`（767 行）与 `kit/skills/lib/github-client.mjs`/`platform.mjs` 并存双份 REST/身份逻辑；`scripts/lib/survey-git-fast.mjs`（270 行）与 `kit/skills/lib/git-fast.mjs` 重复解析 `.gitconfig`；`visual-*.mjs` 分裂为 17 个文件共 7,173 行且形成高共变热点；`docs/TDD.md` 膨胀至 75,913 字节（含大量手工文件清单镜像）；`scripts/lib/render.mjs` 未对 `secretContent`/`trackedWhere` 列表做体积截断，单次输出可达 30KB 挤出 `NEEDS_HUMAN` 关键决策；`preflight-kernel-parity.mjs` 仅拦截导出函数重名，未能防住非导出原语复制、散落多语言大正则和文档单行压长绕过。

### 目标用户与使用场景

- **目标项目接入与升级用户（S1–S4）**：在任意语言仓库或空目录执行 `survey.mjs` / `equip.mjs` / `compose-agents.mjs` / `review.mjs` / `handoff.mjs` 的开发者与 AI 代理。
- **日常研发闭环协作者（多 Agent / 单会话）**：在隔离工作树中使用 `dev-explore`、`dev-plan`、`dev-edit`、`dev-flow`、`dev-verify-tools`、`dev-review`、`dev-govern` 的主调度 Agent、实现子代理、评审子代理与人类维护者。
- **`project-forge` 维护者**：运行 `preflight.mjs`、`fixtures.mjs`、`govern-audit.mjs` 守住单源不变量与零漂移架构底线的核心维护者。

### 产品目标

1. **单一真相源归一化**：生态元数据与扩展名规则、路径与意图解析、`AGENTS.md` 标记与三分字节度量、Git 配置与平台客户端各自收敛至唯一权威模块，消灭跨层平行实现。
2. **检测精度与大文件零盲区**：流式行数/体积统计与受控内存词法分析解耦，超大源码不再静默漏报；静态门禁与测试规则按语言作用域执行，`edit-gate.mjs` 棘轮与基线解析零漏洞。
3. **无 Hook 拉取式协作（Pull-Based Orient）**：以「主 Agent 自由业务 Prompt + 1–3 行不可变锚点 + 子代理启动实时拉取 `flow.mjs orient`」取代冗长粘贴式简报，四套简报模块收口瘦身，报错自带最小可执行修复命令，大幅削减源码反查税与失配 `[NEXT STEP]` 噪音。
4. **结构性降熵与防复发机械守卫**：全仓贴顶生产文件（`>= 750` 行）由 50 个压降至 `<= 35` 个；`docs/TDD.md` 从 75,913 字节瘦身至 `< 35KB`；`scripts/dev/preflight-kernel-parity.mjs` 新增非导出原语去重、散落多语言正则禁令与文档字节/单行上限守卫，防止熵增回潮。

## 二、范围与非目标

### 本次要做（In Scope）与切片拓扑

本总控 PRD 拆分为 4 份正交切片（均采用 `SPEC + Todo` 成对交付），按 DAG 拓扑推进：

```mermaid
flowchart LR
  S1["S1 核心原语"] --> S2["S2 扫描与门禁"]
  S1 --> S3["S3 拉取状态机"]
  S1 --> S4["S4 瘦身与守卫"]
  S2 --> S4
  S3 --> S4
```

| 切片 | Slug | 前置依赖 | 核心交付范围 |
| --- | --- | --- | --- |
| Slice 1 | `de-entropy-core-primitives` | 无 | `kit/skills/lib/ecosystem-registry.mjs (new)`、`kit/skills/lib/path-intent.mjs (new)`、标记与 `AGENTS.md` 三分度量下沉、`kit/skills/lib/doc-graph.mjs` 去宿主名、非导出公共原语收口 |
| Slice 2 | `streaming-scan-and-gate-truth` | Slice 1 | 流式行数/体积统计解耦、`LANG_STATIC_RULES` 语言作用域门禁与断言族、`edit-gate.mjs` 基线与棘轮漏洞修补、占位计数误杀修复 |
| Slice 3 | `hookless-pull-state-and-flow` | Slice 1 | `flow.mjs orient` 无 Hook 实时拉取内核、四套 2,396L 简报模块瘦身整合、门禁自解释修复提示、离线 claim/caseType/纯文档快路径闭环 |
| Slice 4 | `cross-layer-dedup-output-and-guards` | Slice 1, 2, 3 | `scripts/lib/platform/index.mjs` 与 `scripts/lib/survey-git-fast.mjs` 跨层删重、`scripts/lib/survey-workspace.mjs` 拆瘦、`visual-*` 共变整合、`docs/TDD.md` 瘦身、输出预算与 `preflight` 三项新守卫 |

### 明确不做（Non-Goals）

- **不引入任何第三方依赖**：`scripts/` 与 `kit/` 严格保持 Node 18+ `node:*` 零外部依赖红线。
- **不构建重型 Host Hook 或宿主专属插件**：协作闭环不依赖特定 AI 宿主的私有 Hook、环境变量或专有路径，保持纯 CLI + 账本的跨宿主可移植性。
- **不破坏既有公开 CLI 契约**：保留 `flow.mjs`、`doc-plan.mjs`、`edit-gate.mjs`、`govern-audit.mjs`、`verify-tools.mjs`、`survey.mjs`、`equip.mjs`、`review.mjs` 的既有子命令、`--json` 核心字段与 `--handoff` 等旧别名向后兼容。
- **不改动业务无关的归档历史文档**：严禁修改 `docs/archive/` 与 `docs/release-notes/` 禁改区。

## 三、用户身份与权限

| 身份 | 能做什么 | 不能做什么 | 代码或配置中的载体 |
| --- | --- | --- | --- |
| 主调度 Agent（Coordinator） | 自由编写业务 Prompt 并附带 1–3 行不可变锚点派发子代理；维护任务拓扑与验收 | 直接改生产源码、代提 PR、代合 PR、绕过外环门禁或伪造审查回执 | `flow.mjs` / `ledger.mjs` 角色字段与 `submit --agent` 校验 |
| 实现子代理（Implementer） | 启动后运行 `flow.mjs orient --task <id> --role impl` 拉取最新上下文，在隔离工作树修改并提交实证 | 自审自批规划文档、自合 PR、绕过 `edit-gate` | `flow.mjs orient`、`edit-gate.mjs`、`flow-lifecycle.mjs` |
| 独立评审者（Critic / Reviewer） | 运行 `doc-plan.mjs critique-scope` 或 `flow.mjs orient --role review` 独立审阅、执行故障注入并在绿灯后合并 | 审阅自己起草的文档或修改自己审查的业务代码 | `critique-rounds.mjs`、`review-pack.mjs`、`flow-merge.mjs` |
| 人类维护者（Human） | 审批单向门/停损裁决、弱化门禁授权、确认删除工作树与触发发版 | 由脚本越权替代执行不可逆破坏动作 | `approve`、`critique-override`、`cleanup --confirm` |

## 四、关键业务流程

### 无 Hook 拉取式协作主流程（Pull-Based Orient）

1. **主 Agent 派发**：主 Agent 基于真实业务交互编写自由 Prompt，仅附加 1–3 行不可变锚点（`taskId`、`role`、`workRoot` 或唯一拉取命令 `node .agents/skills/dev-flow/scripts/flow.mjs orient --task <id> --role <role>`）。
2. **子代理实时拉取**：子代理启动后先执行 `flow.mjs orient`（规划评审执行 `doc-plan.mjs critique-scope`），引擎现场读取账本、当前 `HEAD`、真实 `git diff` 范围、冻结的 `C1..Cn`、Dev Profile 校验命令及角色红线，输出紧凑且实时准确的任务上下文与唯一闭环回执命令。
3. **执行与自解释纠偏**：子代理执行改动或校验；若触发门禁阻断，报错直接给出修复语法与最小可执行命令，无需翻查脚本源码。
4. **回执与闭环终检**：子代理通过唯一闭环命令落盘实证/审查令牌；`flow status` 与 `review.mjs` 显性校验无外环旁路合入痕迹（未批准 SPEC、未勾 Todo、缺失审查回执）。

## 五、状态与业务规则

| 对象 | 状态 | 允许的迁移 | 迁移的触发条件 |
| --- | --- | --- | --- |
| 总控 PRD（`multi_spec: true`） | `draft -> active -> done` | 规划者起草 -> Critic 审过批准 -> 4 切片全合入归档 | `doc-plan.mjs audit` 零阻断 + 独立 Critique 通过 + 全部子切片 `implemented` |
| 切片 SPEC + Todo | `draft -> approved -> implementing -> in_review -> implemented` | 逐切片独立推进，受 `depends_on` 拓扑约束 | 前置切片已合入，当前切片通过 `audit`、Critique、`approve`、实证与独立审查 |
| 任务认领租约（Claim Lease） | `unclaimed -> claimed -> released` | `local-ledger-only` 仅写本地账本/本地 ref；联网模式同步远端 | `flow-merge-claim.mjs` 按远端模式隔离网络调用，离线零 `git fetch/push` |
| 大文件分析结果 | `full -> truncatedAnalysis` | 文件体量 `> 512KB` 时仍执行流式计行，词法深扫降级并显性告警 | 扫描引擎按字节流统计行数与大小，独立产出超大文件告警 |

## 六、复用既有模块

- `kit/skills/lib/tool-owned.mjs`：复用 `isNonRuntimeArtifactPath`、`measureAgentsManagedBreakdown`、`evaluateAgentsOversizedGrowth` 扩展为全仓统一标记与 `AGENTS.md` 三分度量单源。
- `kit/skills/lib/command-lex.mjs`：复用词法切分能力支撑 `path-intent.mjs` 与 `suite-inventory.mjs` 的 CI 测试步骤识别。
- `kit/skills/lib/github-client.mjs` 与 `kit/skills/lib/platform.mjs`：作为平台 REST 与身份判断权威层，承接 `scripts/lib/platform/index.mjs` 删除平行实现后的调用。
- `kit/skills/lib/git-fast.mjs`：扩展 scoped config map 输出，直接取代 `scripts/lib/survey-git-fast.mjs` 重复 `.gitconfig` 解析。
- `kit/skills/lib/markdown-scan.mjs`、`kit/skills/lib/git-core.mjs`、`kit/skills/lib/cli.mjs`：承接高频通用原语收口，避免新建冗余工具层。

## 七、非功能要求

| 维度 | 要求 | 怎么验 |
| --- | --- | --- |
| 性能与容量 | 全仓流式大文件计行支持单文件 `>= 10MB` 且内存占用恒定（流式/分块读取）；`bench.mjs` 核心命令不劣化 | `node scripts/dev/bench.mjs` 与超大文件合成 fixture |
| 零依赖与可移植 | `scripts/` 与 `kit/` 零第三方 npm 依赖，不硬编码任何 AI 宿主名称或私有目录 | `node scripts/dev/preflight.mjs` |
| 向后兼容 | 既有 CLI 参数、`--handoff`、旧单行 JSON lease commit、旧 `AGENTS.md` `customized` 标记均无损兼容 | `node scripts/dev/fixtures.mjs` 全量正反断言 |
| 防漂移守卫 | 非导出原语重复、散落多语言大正则、文档压单行超字节在 CI 阶段 100% 机测拦截 | `node scripts/dev/preflight.mjs` 与故障注入 `node scripts/dev/verify-injections.mjs --jobs 4` |

## 八、验收标准

<!-- criteria:start -->
- [ ] C1: `kit/skills/lib/ecosystem-registry.mjs (new)` 与 `kit/skills/lib/path-intent.mjs (new)` 成为全仓唯一生态/扩展名与路径/意图单源，`scripts/lib/protocol.mjs` 删除魔数 `22528` 并与 `govern-docs.mjs`、`edit-gate.mjs` 共用统一 `AGENTS.md` 三分度量，经 `node scripts/dev/preflight.mjs` 与 `node scripts/dev/fixtures.mjs` 全绿验证。
- [ ] C2: `govern-checks.mjs`、`govern-tests.mjs` 与 `static-analyzer.mjs` 完成流式计行/体积与词法分析解耦，对 `> 512KB` 合成大源码与大测试文件零漏报并标 `truncatedAnalysis`；语言作用域静态门禁消除 Rust `DISABLED_*` 与零断言误报；`edit-gate.mjs` 优先 `taskLedger.baseSha` 且阻断 `oversized-allow: AGENTS.md` 净增绕过，经 `node scripts/dev/fixtures.mjs` 正反用例全绿验证。
- [ ] C3: `flow.mjs orient` 落地极短锚点 + 实时拉取协议，四套简报模块（`handoff-package.mjs`、`plan-next.mjs`、`session-orient.mjs`、`context-brief.mjs`）总行数较基线 2,396 行净减 `>= 35%`（保留 `--handoff` 兼容）；`flow-merge-claim.mjs` 离线零远端网络调用、`doc-plan-ops.mjs` 为 `all/pair/spec` 显式写入 `caseType: 4`，高频门禁报错输出最小可执行修复命令，经 `node scripts/dev/fixtures.mjs` 验证全绿。
- [ ] C4: 完成跨层 Deletion Test（`scripts/lib/platform/index.mjs` 删除约 500 行平行 REST/身份逻辑、`scripts/lib/survey-git-fast.mjs` 删除重复 `.gitconfig` 解析、`scripts/lib/survey-workspace.mjs` 拆瘦至 `< 500` 行、`docs/TDD.md` 从 75,913 字节瘦身至 `< 35KB`），全仓贴顶生产 `.mjs` 文件（`>= 750` 行）由 50 个压降至 `<= 35` 个，且 `scripts/lib/render.mjs` 输出受界确保 `NEEDS_HUMAN` 位于首屏。
- [ ] C5: `scripts/dev/preflight-kernel-parity.mjs` 上线非导出核心原语去重、散落 `>= 6` 扩展名多语言正则禁令及 `references/` + `kit/skills/*/SKILL.md` 字节/单行上限守卫，且全套仓库门禁（`preflight.mjs`、`gap-coverage.mjs`、`fixtures.mjs`、`bench.mjs`、`e2e-zip-harness.mjs`、`compose-agents.mjs . --check`、`equip.mjs . --check`、`review.mjs .`、`sync-toc.mjs --check`、`govern-audit.mjs audit .`、`verify-injections.mjs --jobs 4`）全部通过。
- [ ] C6: 4 个切片全部交付后，在三仓端到端盲测验收中确认源码反查次数与跨语言静态门禁误报率较 Round 3 基线显著下降，且 `review.mjs` 与 `flow status` 可显性检出外环旁路合入痕迹。
<!-- criteria:end -->

## 九、待拍板问题

- 已定：核心第一性原理无 Hook 拉取式协作方向、四切片正交边界与明确不做项均已拍板定案，当前无待拍板项。

## 十、成功度量

| 度量 | 现状基线 | 目标 | 怎么采集 | 什么时候看 |
| --- | --- | --- | --- | --- |
| 贴顶生产 `.mjs` 文件数（`>= 750` 行） | 50 / 236 | `<= 35` | 仓内行数统计脚本与 `govern-audit.mjs` | Slice 4 交付后 |
| 四套简报模块合计行数 | 2,396 行 | `<= 1,550` 行（净减 `>= 35%`） | `wc` / Node 行数统计 | Slice 3 交付后 |
| `docs/TDD.md` 文件字节数 | 75,913 B | `< 35,840` B（`< 35KB`） | `statSync('docs/TDD.md').size` | Slice 4 交付后 |
| 跨层重复实现（平台 REST / `.gitconfig`） | 2 处平行双写 | 0 处 | `preflight-kernel-parity.mjs` | Slice 4 交付后 |
| 超 512KB 大文件体检盲区 | 整文件跳过漏报 | 100% 检出并标 `truncatedAnalysis` | `fixtures.mjs` 合成大文件断言 | Slice 2 交付后 |
| 三仓盲测源码反查税 | 84 次 | 下降 `>= 60%` | Round 4 三仓盲测转录统计 | 全部 4 切片合入后 |

- **如果目标没达到**：任一量化基线未达标则阻断对应切片合入，退回该切片查清遗留重复源或缺失提示项，不放宽验收阈值。

## 十一、门型与回滚路径

- **门型判定**：`two-way`（全量改造均在仓库代码、内置技能脚本与静态守卫内演进，且严格保持公开 CLI 向后兼容与零数据破坏；但触及 `scripts/lib/`、`kit/`、`templates/`、`scripts/dev/preflight.mjs` 高风险路径，须独立审查 + 故障注入）。
- **回滚路径**：按切片独立 PR 合并；若单个切片合入后引入回归，使用 `git revert <merge-sha>` 反向提交并重跑 `node scripts/equip.mjs .` 同步 `.agents/skills/`，无需强推或改历史。

## 十二、依赖与前置条件

| 依赖 | 类型 | 就绪状态 | 没有它会怎样 |
| --- | --- | --- | --- |
| Slice 1 核心原语合入 | 技术依赖（内部） | 待实现 | Slice 2、3、4 无法复用统一生态表与路径意图内核，会产生二次迁移 |
| 独立 Critic 规划内审通过 | 流程门禁 | 待执行 | 按 Case 4 规范不得进入 `approve` 与源码实现 |
| 三仓盲测验证环境 | 验收依赖 | 已就绪 | 仅过单测/E2E 沙盒时需注明范围，盲测作为终态验收补全 |

## 十三、风险与开放问题

| 风险 | 可能性 | 影响 | 缓解办法 |
| --- | --- | --- | --- |
| 抽取 `ecosystem-registry.mjs` 或 `path-intent.mjs` 导致既有 fixture 边缘语义微妙偏移 | 中 | 影响勘察、分流或审计判定 | 每个迁移点在 `scripts/dev/fixtures.mjs` 保留原有全量用例并同补正反双测；`preflight.mjs` 与 `verify-injections.mjs` 全量兜底 |
| 四套简报模块整合误删下游仍在消费的 `--json` 字段 | 中 | 破坏自动化调用方或现有测试 | 先列全量字段映射表，保留旧导出函数与 `--handoff` 薄兼容包装层，由 `subcommand-parity.mjs` 与全量 `fixtures.mjs` 验契约 |
| `scripts/` 依赖 `kit/skills/lib/` 时触犯 `AGENTS.md` `arch-rules` | 低 | 门禁阻断 | 核对 `arch-rules`（仅禁 `kit/** -> scripts/dev/**`、`kit/** -> scripts/lib/**`、`scripts/*.mjs -> scripts/dev/**`、`scripts/lib/** -> scripts/dev/**`），`scripts/lib/` 单向消费 `kit/skills/lib/` 完全合规 |
| 改 `kit/skills/` 忘同步 `.agents/skills/` 导致自举漂移 | 中 | `equip.mjs . --check` 失败 | 每个切片 Todo 均硬性绑定 `node scripts/equip.mjs .` 与 `--check` 校验 |

## 澄清与补充记录

- 已确认（用户拍板）：无 Hook 协作必须采用「主 Agent 自由业务 Prompt + 1–3 行不可变锚点 + 子代理启动按需实时拉取（Pull-Based Orient）」，不采用冗长粘贴式简报。
- 已确认（用户拍板）：按 1 份总控 PRD + 4 份正交切片（`de-entropy-core-primitives`、`streaming-scan-and-gate-truth`、`hookless-pull-state-and-flow`、`cross-layer-dedup-output-and-guards`）推进。

> 本总控 PRD 走 `1:N` 四态闭环：4 份切片逐一经独立审查合入主干并追加进度，全部分支交付完成后随最终切片统一归档至 `docs/archive/prd/`。
