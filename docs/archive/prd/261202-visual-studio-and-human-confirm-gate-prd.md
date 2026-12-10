---
kind: prd
title: Visual Studio 十镜头还原与强制人类确认防绕过硬门禁
status: active
created: 2026-12-03
updated: 2026-12-03
issue: null
pr: null
owner: planner-vs-e15
owner_account: null
plan_critique: "passed (reviewer=critic-vs-e15-r4, round=1, sha=37786c5ea6d6, summary=R4复审通过：R3-MF-1与R3-MF-2已闭合，47份存量夹具+2份E2E口径与切片图全一致，0 Must Fix)"
related_spec: null
related_todo: null
multi_spec: true
archive_policy: manual
---

# Visual Studio 十镜头还原与强制人类确认防绕过硬门禁 — 产品需求说明（PRD）

## 文档信息

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `active`（枚举：`draft \| active \| in_review \| done \| superseded \| dropped`） |
| 创建 / 更新 | `2026-12-03` / `2026-12-03` |
| 关联 Issue / PR | 未关联 / 未关联 |
| 提出方 / 负责人 | planner-vs-e15 |
| 规划态 | `plan_mode: autonomous`（用户已显式授意按两份只读取证蓝图全量规划并顺序落地 VS-1..VS-4 与 Case 5 基线更新，零未决歧义） |
| 关联切片 SPEC | 4 份严格线性无环切片（`VS-1 -> VS-2 -> VS-3 -> VS-4`，见「二、范围与非目标」） |

- **目标读者**：实现者、独立规划评审者（Critic）、独立代码审查者与后续维护者

## 一、要解决的问题

### 现状与痛点

基于 `main @ 4849602`（Wave A–D 已全量合入）的全链路源码测绘与两份只读 `dev-explore` 取证蓝图（会话产物 `visual-studio-10-diagram-forensic-blueprint.md` 与 `human-confirm-and-brief-gate-forensic-blueprint.md`），当前系统存在两大根源性缺口：

1. **可视化能力退化与 12 项实证缺陷**：Wave C1 为治理旧版 `f183941d` 的 7 项耦合漂移（入库派生 HTML 死循环、21 个热路径静态导入、正则硬拆 SPEC 表格猜文件 Diff、状态优先级反转、宿主机 Chrome CDP 抖动、113KB 单文件手压客户端、生产路径同步跑几何校验）将视觉层一刀切压缩为 `4 文件 / < 1,800L / 2+1 视图`。当前主干仍残留 12 项实证缺陷：无 `docs/feature-map.json` 时画布空白、`verify-tools-render.mjs:70-99` 解析校验 `--telemetry-spans` 后静默丢弃、代码块误抓入决策、中英文徽章混杂、`domain.name` 英文直出、缺 `H0->H1->H2` 传播链、兄弟切片栏瘫痪、5 个 Brief 自动里程碑钩子空转（`flow-lifecycle-hooks.mjs:697-699`、`plan-next.mjs:190`）等，且丢失了旧版按代码真实证据自动生长的 10 种自适应架构图与完整 Spatial Studio 交互能力。
2. **强制人类确认与 Brief 联动存在 3 类分裂、5 处路径实盘坑与 12 处防绕过后门**：
   - `plan_mode` 经 `doc-plan init` 传给 `doc-templates.mjs:313` 后被丢弃且未入账本；下游 `plan-next.mjs:200`、`doc-plan-clarify.mjs:339-341`、`doc-plan-ops.mjs:202` 缺省静默放行，普通 `two-way` Case 4 SPEC 与总控 PRD 零人类确认直通 `approve`；
   - `computeBriefFingerprint` 未纳入绑定文档正文哈希，修改方案正文后 Brief 不变 `stale`；
   - `stripHomedirLeaks` 破坏本地 `[SHOW USER]` 与 `file:///` 链接、路径含括号 `(` `)` 截断 Markdown 链接、Worktree 路径错位、`doc-plan-brief.mjs:247` 混拼 Windows 分隔符、`flow-cleanup.mjs:309,520` 错用 `EXIT.FACT (3)`、`flow-merge.mjs:414-424` 在 `EXIT.HUMAN (4)` 下泄漏 `--human-approved` 绕过 `Next:`；
   - 存在 12 处可绕过人类确认的实盘后门（裸改 YAML `plan_mode: autonomous` 或 `status: approved`、无 `sha=` 旧戳放行、`--allow-plan-bootstrap` 在 `flow-lifecycle-finalize.mjs:302-306` 静默转正 `impl`、`--pr-ref` 非外部 PR 全局跳过规划门禁、`flow promote` 仅查裸 Frontmatter、换 slug 走 `--case 2` 降档、复用旧账本篡改 `specFile`/`planBootstrap` 不重跑门禁、`authGrant` 未绑 `docSha` 且首调可自填短理由、`docs.mjs:542-545` 允许外部直写审批态、`WARN_PLAN_NOT_BOUND` 允许 Case 4 无 SPEC 改码逃逸）。

### 目标用户与使用场景

- **项目维护者与技术负责人**：在普通交互态下审阅 Case 4/5/总控 PRD/`one-way` 方案时，必在 `EXIT.HUMAN (4)` 停步并收到一键可点击的 Windows/macOS/Linux `file:///` 文档与 Living Visual Brief 链接；确认总控 PRD 后可按 5 项防漂移规则无缝放行全部合法子切片，也可显式运行 `doc-plan.mjs authorize` 授予仓库级全自动权限并在 PR 顶部留痕审计。
- **架构探索与代码评审者**：在任意语言仓（含无 `docs/feature-map.json` 小仓与 500 节点大仓）执行 `verify-tools.mjs render` 或 `doc-plan.mjs brief`，按代码静态与实测证据自动激活 10 种自适应架构图 + Git Churn 热点与完整双语 Spatial Studio 交互，且零文件侵入目标业务仓、零核心 CLI 冷启动延迟。

### 产品目标

1. **强制人工确认与防绕过单源收敛**：12/12 实盘绕过后门 100% 确定性拦截；交互态缺确认一律 `EXIT.HUMAN (4)` 且零绕过 `Next:`；全平台（含 Windows 中文/空格/括号/Worktree）动态 `file:///` 链接 100% 可点击；`authGrant` v2 同时满足单文档确认、总控 PRD 1:N 防漂移继承与 `repo-autonomous` 全自动授权。
2. **十镜头自适应架构图与 Spatial Studio 100% 还原且零漂移**：在单向只读动态懒加载插件目录 `kit/skills/lib/visual/ (new)` 内还原全部 10 种证据门控架构图（同步修复旧版跨语言/降级/裁剪缺陷与当前主干 12 项缺陷并保留 Churn 热点）及完整双语 Spatial Studio 交互，保持 `core -> visual = 0`、`static-entry-import = 0`、`tracked HTML = 0`、`SCC = 0`、`<= 800L/file`、`0ms` 核心 CLI 冷启动回归与纯 Node 7 项几何门禁全过。

## 二、范围与非目标

### 核心架构与业务决策表（已全部拍板，零未决）

| 决策 | kind | 结论 | 依据 |
| --- | --- | --- | --- |
| D1: 可视化隔离契约升级（Case 5） | business | 解除 `4 文件 / 1,800L / 2+1 视图` 硬上限，演进为 `kit/skills/lib/visual/ (new)` 五项结构不变量（`core->visual=0`、`static-entry-import=0`、`tracked HTML=0`、`<=800L/file`、`0ms` 冷启动回归） | 用户本轮显式授意按 Case 5 100% 还原 10 种图与 Spatial Studio；详见 `visual-studio-10-diagram-forensic-blueprint.md` |
| D2: 十镜头保留 Churn 热点与纯 Node 几何校验 | technical | 保留 Wave C1 Git Churn 热点与环成员视图；用纯 Node 7 项几何不变量 `geometry.mjs (new)` 替代已移除的 Chrome CDP | 消除 CI 抖动与宿主机浏览器依赖，同时保留已有数据收益；详见 `visual-studio-10-diagram-forensic-blueprint.md` |
| D3: 默认交互审批边界与 `authGrant` v2 三域 | business | Case 4/5/总控 PRD/`one-way` 默认 `interactive` 必停 `EXIT.HUMAN (4)`；永不信 YAML `plan_mode: autonomous`；经 `doc`/`master-prd`（5 项防漂移继承）/`repo-autonomous` 三域解耦交互与全自动 | 用户本轮显式授意根治强制人工确认与全自动双轨防绕过；详见 `human-confirm-and-brief-gate-forensic-blueprint.md` |
| D4: 两段式 `pendingReviews` 与 Brief 联动 | technical | `approve` 先写 `pendingReviews`（含 `presentationSha` 与最新 Brief）并退 `4`，人工确认后原子写 `authGrant` 与 `brief.confirmedFingerprint`；`computeBriefFingerprint` 纳入 `critiqueTextFingerprint` | 抗长对话压缩与跨代理换班绕过，且消除改元数据触发假 `stale` 死锁；详见 `human-confirm-and-brief-gate-forensic-blueprint.md` |
| D5: 可点击 `file:///` URI 脱离脱敏器 | technical | 落盘 HTML/入库文件继续仅用相对路径；本地终端 `[SHOW USER]` 与 `--json` `reviewArtifacts[].fileUri` 经 `formatClickableFileUri` 产出且严禁经 `stripHomedirLeaks` | 修复 Windows 盘符变 `file:///~/` 死链与括号截断 Markdown 链接；详见 `human-confirm-and-brief-gate-forensic-blueprint.md` |
| D6: 不触碰既有控制面总控 PRD | business | 保持 `docs/prd/261201-nextgen-control-plane-prd.md` `active` 不改，本 PRD 独立管理 VS-1..VS-4 并在 `C8` 汇合 Round 5 三仓盲测 | 协调者与用户本轮显式指令，保证总控账目与归档边界清晰 |

### 线性四切片拓扑（`VS-1 -> VS-2 -> VS-3 -> VS-4`）

```mermaid
flowchart LR
  VS1["VS1 人审懒加载"] --> VS2["VS2 十图与VM2"]
  VS2 --> VS3["VS3 Studio布局"]
  VS3 --> VS4["VS4 几何与收口"]
```

| 切片 | 切片 Slug（`task_id`） | 前置依赖（`depends_on`） | 认领总控条款 | 核心交付范围 |
| --- | --- | --- | --- | --- |
| VS-1 | `vs1-human-confirm-gate-and-lazy-boundary` | `[]` | `C1`, `C2`, `C3` | 单源 `resolveEffectivePlanMode`、`formatClickableFileUri`、`buildHumanReviewPacket`、`authGrant` v2 + 两段式 `pendingReviews` + 唯一真理 `verifyPlanApprovalState`、`doc-plan authorize`、全链路封堵 12 处后门与 5 处路径坑、`kit/skills/lib/visual/ (new)` 动态懒加载边界 + `--telemetry-spans` 透传 + 升级结构隔离门禁 + 迁移受影响夹具与补全防绕过/跨平台 URI 双向夹具 |
| VS-2 | `vs2-ten-diagram-extractors-and-viewmodel` | `[vs1-human-confirm-gate-and-lazy-boundary]` | `C4`, `C5` | Layer 1 十镜头跨语言三层证据提取器（`evidence-code.mjs (new)`、`evidence-erd.mjs (new)`、`evidence.mjs (new)`）+ 大仓预算与仓外增量缓存；Layer 2（`semantics.mjs (new)`、`brief-store.mjs (new)`、`brief-extract.mjs (new)`、`viewmodel.mjs (new)`、`brief-controller.mjs (new)`）Git 机器真相 Diff、`scanLines` 围栏免疫、`computeBriefFingerprint` 绑定 `critiqueTextFingerprint`、修复主干 12 项缺陷并保留 Churn 热点 |
| VS-3 | `vs3-spatial-studio-layout-and-ui` | `[vs1-human-confirm-gate-and-lazy-boundary, vs2-ten-diagram-extractors-and-viewmodel]` | `C6` | Layer 3 正交路由器（`router.mjs (new)` 单源 `displayWidth` + Kahn 显式回边 + 预算避障）、10 图纯函数布局（`layout-diagrams.mjs (new)`、`layout-charts.mjs (new)`、`layout.mjs (new)`）与模块化双语完整 Spatial Studio（`render-svg.mjs (new)`、`render-styles.mjs (new)`、`render-client-canvas.mjs (new)`、`render-client-studio.mjs (new)`、`render.mjs (new)`），100% 还原 `f183941d` 全部界面与交互、零宿主路径、零 XSS、分层体积预算 |
| VS-4 | `vs4-pure-node-geometry-and-docs-closure` | `[vs1-human-confirm-gate-and-lazy-boundary, vs2-ten-diagram-extractors-and-viewmodel, vs3-spatial-studio-layout-and-ui]` | `C7`, `C8` | 纯 Node 7 项确定性几何校验器 `kit/skills/lib/visual/geometry.mjs (new)`（零 Chrome CDP、`verify-tools render --verify-geometry`）、跨语言/零 `feature-map`/500 节点大仓双向压测夹具、全量文档/索引/套件/门禁/0ms 基准与分支真包 E2E 收口；全部合入后汇合 Round 5 三仓端到端盲测验收 `C8` |

### 明确不做（Non-Goals）

- **绝不恢复入库派生 HTML**：旧路径 `docs/architecture-map.html` 与旧阻断码 `BLOCKED_ARCHITECTURE_MAP_DRIFT` 保持永久移除，所有可视化 HTML 仅落盘仓外。
- **绝不引入第三方依赖或宿主机浏览器**：产品层仅使用 Node 18+ `node:*` 内置模块；几何门禁全在纯 Node 完成，不恢复已删除的 `scripts/dev/cdp-helper.mjs`。
- **绝不引入伪拆分命名或绑定特定 AI 宿主**：新增模块严禁使用 `*-helpers.mjs`/`*-ops.mjs`/`*-state.mjs` 后缀；代码、注释与文档严禁出现特定厂商 AI 宿主名称或 emoji。
- **不改动既有总控 PRD 与禁改区**：不编辑 `docs/prd/261201-nextgen-control-plane-prd.md`、`docs/archive/` 及 `docs/release-notes/`。

## 三、用户身份与权限

| 身份 | 能做什么 | 不能做什么 | 代码或配置中的载体 |
| --- | --- | --- | --- |
| 人类维护者（Human） | 审阅 `EXIT.HUMAN (4)` 呈递的文档与 Living Visual Brief、单文档确认、批准总控 PRD（自动放行无漂移子切片）、运行 `doc-plan authorize` 授仓库级全自动权限、确认 `flow cleanup` 删除 | 不可借未入库 YAML `plan_mode: autonomous` 绕过仓外授权账本 | `kit/skills/lib/doc-approval.mjs` / `<state>/auth-grants.json` |
| 规划者与实现代理（Planner / Implementer） | 起草规划、触发自动 Brief 渲染、向人类呈递 `[SHOW USER]` 链接、在持有合法 `authGrant` 或继承授权后推进 `approve`/`start`/`finalize` | 不得自填短理由绕过两段式 `pendingReviews`、不得裸改 YAML 审批态、不得借 `--allow-plan-bootstrap` 转正 `impl` 或借 `--pr-ref` 逃避规划门禁 | `kit/skills/lib/doc-approval.mjs` / `kit/skills/lib/plan-exit-gate.mjs` |
| 独立评审者（Critic / Reviewer） | 独立 Critique 与盲审、核查 `kind: business` 决策依据、触发故障注入与 `--verify-geometry` 几何验证 | 不得自审自己起草的文档或代码、不得在 `EXIT.HUMAN (4)` 阻断下绕过人类确认 | `kit/skills/dev-review/scripts/review-ledger.mjs` / `kit/skills/dev-flow/scripts/flow-merge.mjs` |

## 四、关键业务流程

1. **强制人工确认与两段式 Brief 联动闭环**：
   - `doc-plan.mjs approve` 先由 `resolveEffectivePlanMode` 判定有效规划态；若为 `interactive` 且无匹配当前 `docSha` 的有效 `authGrant`（或 `master-prd` 继承触发 5 项漂移任一失败），按需动态懒加载 `kit/skills/lib/visual/index.mjs (new)` 自动补渲/刷新最新 Brief -> 写入 `pendingReviews[docRel]`（含 `presentationSha`、`docSha`、`briefFingerprint`、`briefHtmlPath`）-> 经 `emitBlock('BLOCKED_HUMAN_APPROVAL_REQUIRED', { waiting: true, reviewPacket })` 以 `EXIT.HUMAN (4)` 停步并向人类输出 `[SHOW USER]` 动态可点击 `file:///` 清单（零绕过 `Next:`）。
   - 人类审阅后显式确认 -> 携带 `--human-approved --reason "<原话>"`（或 `--oob-ref`）重入 -> 校验匹配 `presentationSha` 后一次性原子落盘 `authGrant` v2 与 `brief.confirmedFingerprint`，推进审批状态。
2. **十镜头自适应可视化与纯 Node 几何验证闭环**：
   - 仅在调用 `verify-tools.mjs render` 或 `doc-plan.mjs brief` 时动态 `await import('../../lib/visual/index.mjs')` -> Layer 1 按三层证据提取 10 种架构事实（带大仓预算与仓外缓存）-> Layer 2 基于 Git 机器真相 Diff 与 `scanLines` 围栏免疫组装 `VisualViewModel v2`（含 Churn 热点与单调 Verdict）-> Layer 3 执行正交路由、10 图布局与双语离线 Spatial Studio HTML 渲染并落盘仓外 -> `--verify-geometry` 或 `fixtures` 调用 `geometry.mjs (new)` 执行 7 项确定性几何门禁断言。

## 五、状态与业务规则

| 对象 | 状态 | 允许的迁移 | 迁移的触发条件 |
| --- | --- | --- | --- |
| `pendingReviews[docRel]` | `absent -> presented(presentationSha) -> granted -> invalidated` | 仅在呈递后允许转为 `granted`；正文或 Brief 漂移即失效重呈 | `approve` 首次停步写 `presented`；人类确认匹配 `presentationSha` 写 `authGrant`；改正文重算 `critiqueTextFingerprint` 触发失效 |
| `authGrant` v2 授权域 | `doc` / `master-prd` / `repo-autonomous \| topic-autonomous` | `master-prd` 向下继承受 5 项漂移校验约束；`repo-autonomous` 绑定 `baseRefOid` | `doc-plan approve --human-approved` 或 `doc-plan authorize` 写入仓外 `<state>/auth-grants.json` |
| `VisualViewModel v2` 节点与简报态 | `draft -> confirmed -> approved -> implementing -> in_review -> merged`（`stale` 仅限未批准规划态） | 严格单调优先级；文件增删改仅由 Git 机器真相确定 | `computeBriefFingerprint` 纳入 `critiqueTextFingerprint`；生命周期元数据改动不触发假 `stale` |
| 10 种镜头激活态 | Tier 1 常驻（3） / Tier 2 证据激活（6） / Tier 3 实测激活（1） | 按静态代码证据与 `--telemetry-spans` 确定性显隐，绝不伪造边或数据 | Layer 1 提取器返回真实节点/边/事件/span 计数达到阈值 |

## 六、复用既有模块

- `kit/skills/lib/doc-frontmatter.mjs`（`stripCritiqueMeta`，承载单源 `critiqueTextFingerprint` 供 `doc-approval.mjs` 与 `brief-store.mjs` 复用保 `SCC = 0`）
- `kit/skills/lib/markdown-scan.mjs`（`scanLines`、`displayWidth`，供 `brief-extract.mjs (new)` 与 `router.mjs (new)` 单源复用）
- `kit/skills/lib/ci-manifest-parser.mjs`（新增平台中性 `extractCiPipelineDags(repoRoot)` 统一解析多平台 CI 流水线清单的 `jobs`/`stages`/`stage`/`needs` DAG 边，供 `dataflow` 镜头单源复用且严守 `checkPlatformLock` 平台锁定）
- `kit/skills/lib/state-paths.mjs`（新增单源仓外视觉缓存路径解析 `resolveVisualCacheDir`，覆盖 Git 仓外目录与非 Git `.worktrees/.state/` 降级）
- `kit/skills/lib/ecosystem-registry.mjs`（`ERD_SOURCE_EXTS` 与统一语言扩展名表，供 `evidence-erd.mjs (new)` / `evidence-code.mjs (new)` 复用，守住 `scanMultiEcoRegexViolations`）
- `kit/skills/lib/symbol-index.mjs`（`extractSymbols`、`languageOf`，供 `sequence` 镜头标注真实导入符号）
- `kit/skills/lib/static-analyzer.mjs`、`kit/skills/lib/import-graph.mjs`、`kit/skills/lib/git-core.mjs`、`kit/skills/lib/cli-envelope.mjs`、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/subcommand-meta.mjs`、`kit/skills/lib/state-paths.mjs`。

## 七、非功能要求

| 维度 | 要求 | 怎么验 |
| --- | --- | --- |
| 零依赖与隔离不变量 | 仅 `node:*`；`core -> visual = 0`、`static-entry-import = 0`、`tracked HTML = 0`、`Plumbing -> Porcelain = 0`、`SCC = 0`、单文件 `<= 800L`、零 `*-helpers/-ops/-state` 新文件 | `node scripts/dev/preflight.mjs` 与 `node scripts/dev/fixtures.mjs --fixture-files fixtures-visual-debloat-contracts.mjs` |
| 性能与体积预算 | 核心 CLI（`flow inspect`/`survey`/`review`）冷启动 `0ms` 回归；无图简报 HTML `< 180 KB`，全 10 镜头 Studio HTML `< 320 KB`；500 节点大仓有界裁剪不超时 | `node scripts/dev/bench.mjs` 与 `fixtures-visual-geometry-scale.mjs (new)` |
| 安全与跨平台 | 落盘 HTML 零宿主 `homedir()` 绝对路径、零 XSS、安全 URI 白名单；本地 `[SHOW USER]` `file:///` URI 原生支持 Windows 盘符/空格/中文/括号/Worktree | `fixtures-human-confirm-gate.mjs (new)` 与 `fixtures-visual-studio-ui.mjs (new)` |
| 几何正确性 | 纯 Node 7 项确定性几何不变量 0 违例覆盖全部 10 种镜头，零宿主机浏览器依赖 | `verify-tools.mjs render --verify-geometry` 与 `fixtures-visual-geometry-scale.mjs (new)` |

## 八、验收标准

<!-- criteria:start -->
- [ ] C1: 单源规划态与授权状态机落地（VS-1 认领）：`pending-decisions.mjs` 导出 `resolveEffectivePlanMode` 四档推导且永不信任 YAML `plan_mode: autonomous`；`doc-frontmatter.mjs` 承载单源 `critiqueTextFingerprint`（`critique-rounds.mjs` 薄重导出保 `SCC = 0`）；`doc-approval.mjs` 实现 `authGrant` v2（`doc`/`master-prd` 5 项防漂移继承/`repo-autonomous`|`topic-autonomous`）、两段式 `pendingReviews` 呈递回执与唯一真理 `verifyPlanApprovalState`（`approveSpec` 保持纯同步，预留 `briefState = null` 槽位）；`doc-plan.mjs` 新增 `authorize` 子命令并采用专属 `--auth-scope <doc|master-prd|repo-autonomous|topic-autonomous>`（规避 `multiFlags` `--scope` 冲突），同步登记 `subcommand-meta.mjs`、`DOC_PLAN_COMMAND_SPEC`、`kit/skills/dev-plan/SKILL.md`、`scripts/dev/preflight-command-spec.mjs`（`REQUIRED_SUBCOMMAND_FLAGS`）与 `fixtures-doc-contract-parity.mjs:208` `fakeRoot`；清理 `collab-render.mjs:742` 遗留 `ledger?.planMode === 'autonomous'` 与 `doc-templates.mjs:313` 死 `planMode` 参数，PR 顶部仅凭仓外授权渲染不可抑制审计块。
- [ ] C2: 单源人工呈递包、跨平台 `file:///` 定位与 12 处绕过后门封堵落地（VS-1 认领）：`cli-envelope.mjs` 导出 `formatClickableFileUri`（`canonicalPath` + `pathToFileURL` + `%28`/`%29` 转义，本地 `[SHOW USER]` 与 `reviewArtifacts[].fileUri` 严禁经 `stripHomedirLeaks`，删除 `visual/brief-store.mjs` 重复定义改从 `cli-envelope.mjs` 导入保 `DUPLICATE_EXPORT_ALLOWLIST = {}`）与 `buildHumanReviewPacket`/`formatHumanReviewChecklist` 接入 `emitBlock`；修复全部 5 处路径/阻断坑（含 `doc-plan-brief.mjs:247` `resolve()`、`flow-cleanup.mjs` `handleCleanup` 与 `handleAbort` 及 `exit-codes.mjs:148` 统切 `EXIT.HUMAN = 4` 并保留 `--json` `previewHash`/`checklist` 字段、`flow-merge.mjs:414-424` 删绕过 `Next:`）；全链路接入 `verifyPlanApprovalState` 封堵全部 12 处绕过后门（含 `--allow-plan-bootstrap` 锁 `plan-only`、`--pr-ref` 限 `inbound-external-pr`、`syncDocsLifecycle` 禁外写审批态、无 `sha=` 限历史文档、`WARN_PLAN_NOT_BOUND` 于 `finalize`/`verify`/`guard` 兜底阻断）；47 份受影响存量夹具（含 `fixtures-cross-layer-guards.mjs` 与 `fixtures-gate-orchestration-closure.mjs`）与 2 份 E2E 脚本（`e2e-zip-harness.mjs`、`e2e-scenarios-lifecycle.mjs`）同步迁绿且 `fixtures-human-confirm-gate.mjs (new)` 全量正反断言通过。
- [ ] C3: 独立单向懒加载可视化插件边界建立（VS-1 认领）：创建 `kit/skills/lib/visual/ (new)` 并迁入既有 4 个视觉模块（清理原平铺 4 文件实现 0 死库）；`doc-plan-brief.mjs` 与 `verify-tools-render.mjs` 改为按需动态 `await import('../../lib/visual/index.mjs')` 且 `verify-tools-render.mjs` 透传实测 `telemetrySpans`；`fixtures-visual-debloat-contracts.mjs` 与 `fixtures-cross-layer-guards.mjs:38-47` 同步演进为五项结构隔离门禁（`core -> visual = 0`、`static-entry-import = 0`、`tracked HTML = 0`、`<= 800L/file`、`0ms` 冷启动回归，保留 `docs/TDD.md < 35KB` 等其余跨层守卫），全仓 `preflight.mjs` 与 `bench.mjs` 全绿。
- [ ] C4: Layer 1 十镜头跨语言证据提取器落地（VS-2 认领）：`kit/skills/lib/ci-manifest-parser.mjs` 新增平台中性 `extractCiPipelineDags(repoRoot)`，`kit/skills/lib/state-paths.mjs` 新增单源仓外视觉缓存路径解析 `resolveVisualCacheDir`；`kit/skills/lib/visual/evidence-code.mjs (new)`、`evidence-erd.mjs (new)`、`evidence.mjs (new)` 完整实现 10 种三层证据门控提取器（`architecture` 融合导入边+重要度裁剪、`workflow` 多根真实调用流 DAG+显式回边、`tree` 单层 BFS 权重裁剪、`erd` 补齐 Go GORM/Rust Diesel 与块扫描、`class` 覆盖 11 语言与多行 Rust `impl`+`kind`、`sequence` 多入口+`symbol-index` 符号标注、`lifecycle` 两遍跨文件状态机分组、`dataflow` 消费平台中性 `extractCiPipelineDags`+多阶段 Dockerfile 分泳道并严守 `checkPlatformLock` 零禁词、`timeline` 有界主线+经 `state-paths.mjs` 解析的仓外缓存、`waterfall` 实测 `telemetrySpans`）与大仓预算，`fixtures-visual-ten-diagrams.mjs (new)` 全绿。
- [ ] C5: Layer 2 机器真相 Diff、Brief 防死锁指纹与主干 12 项缺陷根治落地（VS-2 认领）：`kit/skills/lib/visual/semantics.mjs (new)`、`brief-store.mjs (new)`、`brief-extract.mjs (new)`、`viewmodel.mjs (new)`、`brief-controller.mjs (new)` 落地 Git 机器真相 Diff（`git diff --name-status` + `git ls-files(baseRef)`/`existsSync`，彻底弃用正则猜表）、`scanLines` 围栏免疫与 `"无"` 过滤、`computeBriefFingerprint` 纳入 `critiqueTextFingerprint`、修复当前主干全部 12 项缺陷（含无 `feature-map.json` 降级合成模块图、`domain.name` 中文名、`H0->H1->H2` 传播链、兄弟切片栏、双语 Verdict、在 `doc-plan.mjs` `async` 入口前置/后置异步 Brief 自动补渲与确认而不破坏同步 `approveSpec`、打通 5 里程碑 Brief 联动）、同步 `fixtures-visual-debloat-contracts.mjs:210` `schemaVersion: 2` 断言并保留 Git Churn 热点与环成员视图。
- [ ] C6: Layer 3 正交路由与完整双语 Spatial Studio 100% 还原落地（VS-3 认领）：`kit/skills/lib/visual/router.mjs (new)`（单源 `displayWidth` + Kahn 显式回边 + 预算正交避障）、`layout-diagrams.mjs (new)`、`layout-charts.mjs (new)`、`layout.mjs (new)`、`render-svg.mjs (new)`、`render-styles.mjs (new)`、`render-client-canvas.mjs (new)`、`render-client-studio.mjs (new)`、`render.mjs (new)` 100% 还原 `f183941d` Spatial Studio 全部双语界面与交互（顶栏、Direction B 蓝图、`1:N` 波次卡、`D1..Dn` 决策卡、`H0->H1->H2` 传播链、分域工作区、60fps GPU 缩放平移与拖拽重路由、10 镜头 HUD+Churn 热点、`R` 路径探测、`L` 图例、全 10 图+边 6 段 Inspector、`Cmd/Ctrl+K` 搜索、Walkthrough、向 AI 提问+划词浮窗+剪贴板回退、离线 SVG/2x PNG 导出、`iframe[sandbox]` 方案原型对比、父子/兄弟切片栏、URL Hash 历史），满足零宿主绝对路径、零 XSS 与分层体积预算（无图简报 `< 180KB`、全 10 镜头 Studio `< 320KB`），`fixtures-visual-studio-ui.mjs (new)` 全绿。
- [ ] C7: 纯 Node 7 项确定性几何门禁、多生态/大仓压测与全量文档套件收口落地（VS-4 认领）：`kit/skills/lib/visual/geometry.mjs (new)` 落地 7 项确定性几何不变量校验器（零 Chrome CDP）并接入 `verify-tools.mjs render --verify-geometry`（同步 `VERIFY_TOOLS_COMMAND_SPEC` 与 `kit/skills/dev-verify-tools/SKILL.md`）；`fixtures-visual-geometry-scale.mjs (new)` 通过跨语言（Node/Python/Rust/Go/Java/SQL/Prisma/Monorepo）、零 `feature-map` 小仓与 500 节点大仓压测；同步 `docs/feature-map.json`、`AGENTS.md`、`README.md`、`README.en.md`（`sync-toc --check`）、`SKILL.md`、`equip.mjs . --check`、`preflight.mjs`、`bench.mjs` 0ms 回归实证与分支 `git archive` 真包 E2E 全绿。
- [ ] C8: 全切片（`VS-1 -> VS-2 -> VS-3 -> VS-4`）合入主干后，与 `docs/prd/261201-nextgen-control-plane-prd.md` `C8` 汇合触发基于清洁 `git archive` 导出包的 Round 5 三仓端到端盲测并审计会话转录（不阻塞 VS-4 自身合入前 Todo 勾选，VS-4 合入前先以分支真包 E2E 验真前置条件）：实证 Windows 中文/空格/括号路径下普通 `interactive` 必停 `EXIT.HUMAN (4)` 且输出可点击 `file:///` 清单与非空 Brief、1:N 总控 PRD 精准定位与合法继承 vs 漂移重拦、`repo-autonomous` + PR 审计块 + `platform-oob` + 12/12 对抗绕过全拦截、以及 10 种自适应架构图 + Churn 热点 + Spatial Studio 零漂移零退化。
<!-- criteria:end -->

## 九、待拍板问题

- 已定：上述 `D1`–`D6` 全部架构、隔离不变量、10 镜头还原范围、强制人工确认四档边界、`authGrant` v2 三域与两段式呈递契约均经用户本轮显式拍板，零未决待拍板事项。

## 十、成功度量

| 度量 | 现状基线（`4849602`） | 目标 | 怎么采集 | 什么时候看 |
| --- | --- | --- | --- | --- |
| 实盘绕过人类确认后门数 | 12 处可绕过 + 5 处路径坑 | `0` 绕过 / `0` 死链（12/12 拦截 + 5/5 跨平台全通） | `fixtures-human-confirm-gate.mjs (new)` | VS-1 交付后 |
| 自适应架构图覆盖与主干视觉缺陷 | 2+1 视图 / 12 项缺陷 | 10 种证据门控镜头 + Churn 热点 / `0` 缺陷 | `fixtures-visual-ten-diagrams.mjs (new)` & `fixtures-visual-studio-ui.mjs (new)` | VS-2 / VS-3 交付后 |
| 隔离与冷启动开销 | 4 文件静态导入入口 | `core->visual=0`、`static-entry-import=0`、`tracked HTML=0`、`0ms` 回归 | `preflight.mjs` & `bench.mjs` | VS-1..VS-4 每片交付后 |
| 几何确定性门禁与 HTML 体积 | 无几何校验 / 无全镜头预算 | 纯 Node 7 项几何门禁 0 违例；简报 `< 180KB`、全 10 镜头 `< 320KB` | `verify-tools render --verify-geometry` & `fixtures-visual-geometry-scale.mjs (new)` | VS-4 交付后 |

- **如果目标没达到**：对应切片阻断合入，根因修复至指标全绿，严禁放宽任何结构或性能门禁阈值。

## 十一、门型与回滚路径

- **门型判定**：`two-way`（改造全在仓库脚本、内置技能与单向视觉插件目录内按 4 切片线性推进，且保留仓外状态向后兼容读取；因触及 `kit/`、`docs/TDD.md` 与门禁契约等 `high-risk` 路径，每切片均须独立盲审 + 故障注入 + 全套门禁）。
- **回滚路径**：按 `VS-1 -> VS-2 -> VS-3 -> VS-4` 独立 PR 逐片合入；任一切片引入回归时执行 `git revert <merge-sha>` 并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`。

## 十二、依赖与前置条件

| 依赖 | 依赖类别 | 就绪状态 | 没有它会怎样 |
| --- | --- | --- | --- |
| Case 5 `docs/TDD.md` 架构基线更新与独立 Plan Critic 评审通过 | 流程门禁 | 待独立 Critic 复审 | 未过审前不得 `approve` 或启动 VS-1 编码 |
| Wave A–D 已合入主干（`main @ 4849602`） | 内部基线 | 已就绪 | 缺少 `thin-runtime`、`cli-envelope.mjs`、`ci-manifest-parser.mjs`、`CommandSpec` |
| 线性四切片拓扑 `VS-1 -> VS-2 -> VS-3 -> VS-4` | 技术依赖 | 已排定 | 跨切片抢跑会导致 `kit/skills/lib/visual/ (new)` 懒加载边界与 `authGrant` v2 未就绪 |

## 十三、风险与开放问题

| 风险 | 可能性 | 影响 | 缓解办法 |
| --- | --- | --- | --- |
| 现有贴顶生产文件（`>= 750L` 及 700L+ 扩容点）修改中突破 800 行红线 | 中 | 阻断 `edit-gate` 与 `preflight` | 各切片 SPEC 逐份列出 `4849602` 真实行数与净减/委托策略（含 `doc-plan-ops`/`flow-inspect`/`doc-approval`），严禁原地堆增 |
| `doc-approval.mjs` 导入 `critiqueTextFingerprint` 误引 `critique-rounds.mjs` 引发循环依赖 | 高 | 触发 `scanCircularImports` `SCC > 0` | VS-1 先将 `critiqueTextFingerprint` 下沉至 `doc-frontmatter.mjs` 并由 `critique-rounds.mjs` 重导出 |
| 收紧普通 Case 4 `approve` 交互审批与 `flow cleanup`/`abort` 切 `EXIT.HUMAN (4)` 致存量夹具/E2E 失败 | 高 | `fixtures.mjs` 与 E2E 失败 | VS-1 实盘清点并同步迁移全部 47 份受影响存量夹具与 2 份 E2E 脚本，并保持 `approveSpec` 纯同步 |
| 10 种镜头渲染 HTML 体积膨胀突破 320KB 或大仓布局超时 | 中 | 离线加载慢或压测失败 | VS-2/VS-3 强制按重要度裁剪与分层体积预算，VS-4 以 500 节点大仓压测与 7 项几何门禁锁死上限 |

## 澄清与补充记录

- 已确认（用户本轮显式授权与两份只读取证蓝图定稿）：同意走 Case 5 先演进 `docs/TDD.md`，并以 `VS-1 -> VS-2 -> VS-3 -> VS-4` 四切片线性落地 100% 还原 10 种自适应架构图 + Spatial Studio（保留 Churn 热点）及强制人类确认防绕过硬门禁，全部 `D1`–`D6` 已拍板无遗留。
- 已确认（Plan Critic R1/R2/R3 闭环修订）：「依赖与前置条件」表头改为 `依赖类别` 并通过 `doc-plan note` 持久化用户本轮原话拍板语料通过 `verifyBusinessDecisionsAgainstContext`；恢复 `docs/TDD.md:280` 原标题零断锚、精简 `docs/TDD.md` 至 `< 34.8KB` 满足 `fixtures-cross-layer-guards.mjs` 35KB 门禁并同步 L83–84 描述；`ci-manifest-parser.mjs` 新增平台中性 `extractCiPipelineDags` 且全视觉/文档守 `checkPlatformLock`；明确 `approveSpec` 纯同步而异步 Brief 编排置 `doc-plan.mjs`（从 VS-2 移除 `doc-plan-ops.mjs` 并对齐 `doc-plan.mjs` 跨切片 800L 预算）；补全 VS-1 全部 47 份存量夹具（含 `fixtures-cross-layer-guards.mjs` 与 `fixtures-gate-orchestration-closure.mjs`）+ 2 份 E2E 及后门 ⑧ 仅拦未消费高档 triage 语义，补全 VS-2 `fixtures-visual-debloat-contracts.mjs`；`doc-plan authorize` 改 `--auth-scope` 并补齐 800L 预算表；收口 `formatClickableFileUri` 唯一定义、`collab-render.mjs:742`/`doc-templates.mjs:313`、`handleAbort` `EXIT.HUMAN (4)` 与 `state-paths.mjs` 视觉缓存单源路径。

> 本总控 PRD 走 `1:N` 四态闭环：4 份切片按 `VS-1 -> VS-2 -> VS-3 -> VS-4` 顺序经独立审查合入主干，全切片交付并与既有控制面总控 PRD 汇合完成 Round 5 三仓盲测验真后统一归档至 `docs/archive/prd/`。
