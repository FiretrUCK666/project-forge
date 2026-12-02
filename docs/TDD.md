# project-forge 技术设计与架构说明

本文档说明 `project-forge` 仓库当前的技术设计、模块边界、核心流程与约束规则，供维护者和 AI 会话阅读。全文只陈述当前真实结构，不记录版本流水；逐文件映射与验证工具清单以机读单源 `docs/feature-map.json` 为准。

## 文档信息

| 项目 | 内容 |
| --- | --- |
| 适用基线 | 以仓库当前源码与 `SKILL.md` 当前 `metadata.version`（`7.0.0`）为准 |
| 最近更新日期 | `2026-12-03` |
| 运行环境与生态栈 | `Node.js 18+`（纯 ESM `.mjs`，仅使用 `node:*` 内置模块，零第三方依赖） |
| 跨平台基线 | `Windows`（PowerShell）、`macOS`（APFS / BSD 工具链）、`Linux` |
| 托管平台适配范围 | 5 方言（`github`、`gitlab`、`gitcode`、`gitee`、`gitea`，含 10 键能力矩阵与 LAN/自建实例）；未匹配降级 `generic-git`，无远端按 `local-only` 运行 |
| 关联工程契约 | `AGENTS.md`、`SKILL.md`、`docs/feature-map.json` |

## 目录

- [文档信息](#文档信息)
- [1. 背景、定位与非目标](#1-背景定位与非目标)
- [2. 系统架构全景与模块边界](#2-系统架构全景与模块边界)
- [3. 外部项目治理与跨代升级（S1-S4）](#3-外部项目治理与跨代升级s1-s4)
- [4. 身份判定、平台注册表与传输通道](#4-身份判定平台注册表与传输通道)
- [5. 八个内置技能与日常研发流转](#5-八个内置技能与日常研发流转)
- [6. 四大工程支柱与调度机制](#6-四大工程支柱与调度机制)
- [7. 三层常青文档与工作区安全](#7-三层常青文档与工作区安全)
- [8. 核心不变量、安全红线与门禁体系](#8-核心不变量安全红线与门禁体系)

## 1. 背景、定位与非目标

`project-forge` 面向两类场景：对外部项目目录做只读勘察、写前备份、工程契约装配与远端协同配置；以及为已装配项目提供覆盖需求到合入的 8 个自包含本地研发技能，并以本仓库自身作为第一用户验证全部规范。

### 核心目标与明确非目标

- **核心问题**：防止接管外部仓库时误判角色或覆盖既有规范/资产；用单任务账本、Worktree 隔离与确定性阻断码将 8 个技能串在统一状态机上，避免上下文膨胀与主观放行。
- **非目标**：不生成业务应用代码或玩具示例源码；不替项目选技术栈、版本号或开源许可证；不执行部署、云资源开通或依赖安装；产品层不绑定特定 AI 宿主名称、私有路径或第三方工具；不在 `docs/TDD.md` 手工维护第二份验证工具清单（唯一真源为 `docs/feature-map.json`）。

### 技术基线与运行约束

| 维度 | 真实约束与实现载体 | 变更前提 |
| --- | --- | --- |
| 运行时下限 | `Node.js 18+`（纯 ESM `.mjs`，零第三方依赖） | 下限只上移不动；上移须同步修改发布清单与 `README` |
| 路径与编码 | `canonicalPath` / `samePath` 处理大小写与 APFS NFC；无 BOM UTF-8 | 跨平台含非 ASCII 正文经临时文件与 `--body-file` 提交 |
| 系统杂项过滤 | `isMacOsJunkPath`（`kit/skills/lib/git-core.mjs`）与单源 `COMMON_SKIP_DIRS` | 扫描、备份、打包与交棒共用同一份跳过列表 |
| 宿主与平台中立 | 零宿主名硬绑定；`HostingProvider` 5 方言与 10 键能力矩阵，未匹配降级 `generic-git` | 新增平台适配器须通过注册表方法契约校验 |

## 2. 系统架构全景与模块边界

仓库严格划分为**产品层**（随用户包导出）与**仓内自用层**（仅服务本仓开发与门禁），边界由 `.gitattributes`（`export-ignore`）与 `scripts/lib/protocol.mjs`（`REPO_ONLY_*`）双源维持，由 `scripts/dev/preflight.mjs` 校验一致。

```mermaid
flowchart LR
  subgraph Product["产品层用户包"]
    Entry["SKILL与参考"] --> CLI["顶层安装脚本"]
    Tpl["templates模板"] --> CLI
    KitTpl["kit文档模板"] --> KitLib
    CLI --> ForgeLib["scripts安装库"]
    CLI --> KitLib["kit核心运行时"]
    Kit["kit八套技能"] --> KitLib
    Assets["README与SVG"]
  end

  subgraph SelfUse["仓内门禁与索引"]
    Equipped[".agents/skills"]
    HostCfg["AGENTS.md契约"]
    Docs["三层常青文档"]
    FMap["feature-map索引"]
    DevSuite["scripts/dev"]
    ExtState["仓外四域状态目录"]
  end

  Kit -- "equip装配" --> Equipped
  Tpl -- "compose渲染" --> HostCfg
  DevSuite -- "preflight" --> CLI
  DevSuite -- "自包含校验" --> Kit
  KitLib -. "写状态与缓存" .-> ExtState
  FMap -. "工具与流映射" .-> KitLib
```

### 四层单向依赖分层

共享底层原语统一收敛在 `kit/skills/lib/` 作为唯一真源，`scripts/lib/` 仅在安装期复用或做薄适配，严禁反向被 `kit/` 导入（全仓 `SCC = 0`）：

1. **L1 基础原语层**：生态注册表 `kit/skills/lib/ecosystem-registry.mjs`（全仓唯一生态清单、扩展名正则与测试文件判定）、路径意图内核 `kit/skills/lib/path-intent.mjs`、2 域仓外状态路径 `kit/skills/lib/state-paths.mjs`（`<gitCommonDir>/project-forge/{state,telemetry}/` 及单源仓外视觉缓存解析 `resolveVisualCacheDir` 含非 Git `.worktrees/.state/` 降级）、Git/并发/工作树与拓扑原语（`git-core.mjs`、`git-fast.mjs`、`git-status-fast.mjs`、`git-worktree-env.mjs` 含 `resolveWorkspaceTopology`、`exec.mjs`、`proc-budget.mjs`、`worktree-dep-pool.mjs` 含 `scopes[].worktreeEnv`）、词法与 CLI 原语（`markdown-scan.mjs`、`command-lex.mjs`、`kit/skills/lib/toml-lite.mjs`、`cli.mjs`、`kit/skills/lib/command-spec.mjs`、`kit/skills/lib/cli-envelope.mjs` 含单源 `formatClickableFileUri` 与 `buildHumanReviewPacket`/`formatHumanReviewChecklist`、`kit/skills/lib/user-preferences.mjs` 白名单个人偏好、`subcommand-meta.mjs`、`credential-scan.mjs`）、零宿主三级锁版本路由与守卫（`kit/skills/pf-run.mjs` 离线 SHA-256 校验、`kit/skills/lib/guard-check.mjs`）及自包含仓外快照原语（`kit/skills/lib/snapshot-zip.mjs`，`scripts/zip.mjs` 保持薄重导出代理供 `scripts/backup.mjs` 与发布链路复用）。
2. **L2 环境、文档与拓扑抽象层**：平台注册表与多方言客户端（`platform-registry.mjs`、`platform-providers.mjs`、`platform-http.mjs`、`github-client.mjs`、`task-backend.mjs`、`task-backend-local.mjs`）、企业适配与 CI 嗅探（`kit/skills/lib/repo-adapter.mjs` 统一归一化 `adapter.json` 的 `nativeCheckers`/`surfaces`/`docs.releaseNotes` 及 `resolveEffectiveDevProfile` 外部 PR `baseRefOid` 锁定、`profile.mjs` 统一 `resolveEffectiveMaxFileLines`、`kit/skills/lib/ci-manifest-parser.mjs` 单源解析多平台 CI 流水线清单含 reusable workflow、`include`/`extends` 与平台中性 `extractCiPipelineDags`、`profile-sniffer.mjs`、`tool-owned.mjs` 含 `AGENTS_MANAGED_WARN_BYTES` / `KIT_SKILL_WARN_BYTES` 与单调 `assessAgentsBudget`、`suite-inventory.mjs`、`suite-runner.mjs`）、文档与模板水合（`doc-frontmatter.mjs` 承载 `stripCritiqueMeta` 与单源正文指纹 `critiqueTextFingerprint` 保障零环依赖、`doc-facts.mjs`、`collab-render.mjs` 含 PR 顶部不可抑制授权审计块、`pr-selfcheck.mjs`、`pr-template-hydrate.mjs`、`issue-template-hydrate.mjs`、`tdd-facts.mjs`）。
3. **L3 策略、状态机、可视化与门禁层**：规划与审批流（`plan-index.mjs`、`plan-next.mjs`、`plan-exit-gate.mjs`、`pending-decisions.mjs` 含单源 `resolveEffectivePlanMode` 与决策表 `kind: business | technical` 反核、`doc-approval.mjs` 含 `authGrant` v2、两段式 `pendingReviews` 呈递回执与唯一真理 `verifyPlanApprovalState`、`doc-slice-graph.mjs`、`doc-snapshot.mjs`、`critique-rounds.mjs`、`collab-sync.mjs`）、研发流转与实证（`workflow-policy.mjs`、`ledger.mjs`、`gate-receipt.mjs`、`gate-truth.mjs`、`evidence-substance.mjs`、`empirical-artifacts.mjs`、`kit/skills/lib/review-stagnation.mjs` 精细指纹停滞熔断、条件双镜头与 `waiting_human`、`exit-codes.mjs`、`escalation.mjs`、`worktree-deps.mjs`）、静态分析与单向只读懒加载视图插件（`feature-map.mjs`、`import-graph.mjs`、`kit/skills/lib/import-graph-scc.mjs` 多语 `SCC=0` 环检测、`static-analyzer.mjs`、`entropy-signals.mjs` 及独立单向动态懒加载插件目录 `kit/skills/lib/visual/ (new)`，当前过渡模块 `visual-viewmodel.mjs`/`visual-html.mjs`/`visual-brief.mjs`/`visual-brief-store.mjs` 随切片整体迁入该目录）、词法静态门禁与会话护栏（`static-gates.mjs`、`static-gates-lexer.mjs`、`static-gates-comment-hygiene.mjs`、`session-state.mjs`、`concurrency-radar.mjs`、`gate-enforcement.mjs`）。
4. **L4 CLI 入口与安装器层**：顶层 `scripts/*.mjs`（配合 `scripts/lib/` 安装期库与 `scripts/lib/equip-runtime.mjs` 外部仓 `thin-runtime` / 自举 `vendored` 双轨装配）与 8 套内置技能 `kit/skills/dev-*/scripts/*.mjs`（含按需懒加载模块 `kit/skills/dev-flow/scripts/flow-adopt-dirty.mjs`、`kit/skills/dev-flow/scripts/flow-ship.mjs`、`kit/skills/dev-flow/scripts/flow-start-ergonomics.mjs`）；外部仓默认落盘薄发现桩与 `pf-run.mjs`（`--vendor` 支持整包随仓），本仓自举锁定 `vendored` 字节镜像。

### 模块与目录职责

| 模块或目录 | 所属平面 | 核心职责与主要入口 |
| --- | --- | --- |
| `SKILL.md`、`references/`、`templates/` | 产品层 | 调度与红线入口、分域权威判据、渲染母版与 `templates/githooks-pre-push.sh`、`templates/githooks-pre-commit.sh`、`templates/ci-gitlab.yml`、`templates/ci-generic.sh` |
| `scripts/` 与 `scripts/lib/` | 产品层 | `survey`、`equip`、`scripts/equip-ci.mjs`、`backup`、`compose-agents`、`review`、`handoff`、`update`、`sync-toc` 及安装期共享库（`protocol.mjs` 单口 `normalizePfManifest`、`scripts/lib/equip-runtime.mjs` 外部锁版本运行时、`template.mjs`、`render.mjs`、`claims.mjs`、`merge3.mjs`、`scripts/lib/survey-workspace-git.mjs`、`scripts/lib/platform/index.mjs`） |
| `kit/skills/lib/` 与 `kit/skills/templates/` | 产品层 | 八套技能共享的零依赖运行内核、顶层三级路由 `kit/skills/pf-run.mjs` 与四层规划文档模板单源 |
| `kit/skills/dev-*/` | 产品层 | 八个内置研发技能（`dev-explore`、`dev-plan`、`dev-edit`、`dev-flow`、`dev-verify-tools`、`dev-review`、`dev-govern`、`dev-iterate`） |
| `assets/readme/` | 产品层 | 双语 README 浅深色自适应 SVG 图解 |
| `scripts/dev/` | 自用层 | 全仓结构门禁（含 `Plumbing -> Porcelain = 0`、`scripts/dev/preflight-command-spec.mjs` 声明式契约全检、扇出与反伪拆分棘轮）、正反双向夹具（含 `scripts/dev/fixtures-wave-d-runtime-telemetry.mjs` 等全功能域夹具）、语义故障/兼容金丝雀/跨层契约三大矩阵（`scripts/dev/verify-injections.mjs`、`scripts/dev/fixtures-semantic-faults.mjs`、`scripts/dev/fixtures-schema-compat.mjs`、`scripts/dev/fixtures-cross-layer-contract.mjs`）、维护者离线路由 Eval（`scripts/dev/eval-routing-refusal.mjs`）、性能基准、真包 E2E 与盲测台 |
| `.worktrees/.state/` 与 `<gitCommonDir>/project-forge/{state,telemetry}/`、`<gitCommonDir>/project-forge-{cache,conflicts,backups}/` | 仓外运行时 | 任务账本、人工授权凭证 `authGrant`、治理基线、会话状态、遥测信号、视觉简报、分析缓存、三方合并基线与写前快照（兼容读取旧四域目录），严禁污染 Git 工作区 |

### 模块分层与禁引规则

```yaml
arch-rules: kit/** -> scripts/dev/**, kit/** -> scripts/lib/**, scripts/*.mjs -> scripts/dev/**, scripts/lib/** -> scripts/dev/**
```

- `kit/skills/` 仅允许导入 `kit/skills/lib/` 与 `node:*` 内置模块；产品层严禁引用 `scripts/dev/`。

### 功能与入口地图（Feature Map）

全部功能域、模块、业务流与验证工具统一登记在 `docs/feature-map.json`。核心能力入口摘要：

| 功能 / 能力域 | 入口文件 | 验证命令 |
| --- | --- | --- |
| 只读勘察与双轴鉴权 | `scripts/survey.mjs` | `node scripts/survey.mjs . --json` |
| 套件装配与空仓起步 | `scripts/equip.mjs` | `node scripts/equip.mjs . --check` |
| 写前增量快照与回滚 | `scripts/backup.mjs` | `node scripts/backup.mjs list .` |
| 契约生成与预算门禁 | `scripts/compose-agents.mjs` | `node scripts/compose-agents.mjs . --check` |
| 交付体检与声明回查 | `scripts/review.mjs` | `node scripts/review.mjs .` |
| 交棒扫描与净度验证 | `scripts/handoff.mjs` | `node scripts/handoff.mjs . --json` |
| 包副本原子更新 | `scripts/update.mjs` | `node scripts/update.mjs --help` |
| 只读资产探索与按需定位 | `kit/skills/dev-explore/scripts/repo-map.mjs` | `node .agents/skills/dev-explore/scripts/repo-map.mjs . --json` |
| 五档分流与规划内审 | `kit/skills/dev-plan/scripts/doc-plan.mjs` | `node .agents/skills/dev-plan/scripts/doc-plan.mjs audit .` |
| 改码边界与词法静态门禁 | `kit/skills/dev-edit/scripts/edit-gate.mjs` | `node .agents/skills/dev-edit/scripts/edit-gate.mjs --changed --json` |
| 隔离流转与 Worktree 调度 | `kit/skills/dev-flow/scripts/flow.mjs` | `node .agents/skills/dev-flow/scripts/flow.mjs inspect --json` |
| 验证工具生命期与过时校验 | `kit/skills/dev-verify-tools/scripts/verify-tools.mjs` | `node .agents/skills/dev-verify-tools/scripts/verify-tools.mjs audit .` |
| 先实证后 Diff 双门审查 | `kit/skills/dev-review/scripts/review-pack.mjs` | `node scripts/dev/fixtures.mjs --domain review-empirical` |
| 静态体检与倒金字塔复盘 | `kit/skills/dev-govern/scripts/govern-audit.mjs` | `node .agents/skills/dev-govern/scripts/govern-audit.mjs audit .` |
| 正向测试扩展与有界循环 | `kit/skills/dev-iterate/scripts/iterate.mjs` | `node .agents/skills/dev-iterate/scripts/iterate.mjs plan --json` |
| 全仓门禁与故障注入自证 | `scripts/dev/preflight.mjs` | `node scripts/dev/preflight.mjs` |

## 3. 外部项目治理与跨代升级（S1-S4）

外部项目治理统一执行 `S1-S4` 幂等流水线：只读勘察定界 -> 人工拍板停步门禁（`NEEDS_HUMAN` 永在首屏 4KB） -> 非空仓写前仓外 `.zip` 快照与改前基线 -> 无损融合装配与体检交棒。各步凭证经 `session-state.mjs` 持久化在仓外 `session-state.json`。

```mermaid
flowchart TD
  S1["S1 只读勘察"] --> DirState{"目录成熟度"}
  DirState -- "空白起步" --> Ask["问三四个问题"]
  Ask --> Boot["生成起步基线"]
  Boot --> EquipKit["按档装配套件"]

  DirState -- "存量或重入" --> Plan["S2 定范围融合"]
  Plan --> Snap["S3 写前zip快照"]
  Snap --> Baseline["只读跑改前基线"]
  Baseline --> Equip["v3账本无损升级"]
  Equip --> Tier{"探索分档"}
  Tier -- "并行分片" --> Shards["并行只读分片"]
  Tier -- "单路" --> Single["单路只读探索"]
  Shards --> TDD["写实docs/TDD"]
  Single --> TDD
  TDD --> Compose["compose生成"]
  Compose --> NonEmpty{"契约非空核验"}
  NonEmpty -- "通过" --> S4["S4 体检与交棒"]

  EquipKit --> S4
```

### 三场景调度与四类存量资产融合

- **空白目录起步（`maturity: 'empty'`）**：`explorationStrategy.tier = 'none'`，禁止派发探索子代理。确认定位/栈倾向、包名、许可证与远端意向后执行 `equip.mjs --bootstrap-empty`，生成通用工程基线，零玩具业务源码。
- **存量仓库接入**：先打 `pre-forge` 快照并只读记录改前基线；按 `shards` 分片探索后落实四类无损融合——保留存量长青文档（经 `evergreen-docs:` / `tdd-authority:` 纳管）、引导归档过期文档、融入既有脚本与 CI（自动跳过 `vendor/**` 与监听测试）、对既有 AI 约定与自有技能去重保真。
- **跨月重入校准**：仅识别 `.pf-manifest.json` 或受管标记目录，按 `reentry` 信号局部校准，保留手写 `取舍` 与定制规则。

### `v3` 账本三方融合、ABI 回滚与跨代自更新

`scripts/equip.mjs` 基于 `.agents/skills/.pf-manifest.json`（`schemaVersion: 3`）管理托管文件状态机：

```mermaid
stateDiagram-v2
  [*] --> Missing: "尚未装配"
  [*] --> Pristine: "哈希未改"
  [*] --> Customized: "本地已手改"
  [*] --> Merged: "三方变更"
  [*] --> Disabled: "目录已删除"
  [*] --> RemovedFile: "单文件已删"
  [*] --> Retired: "新版已退役"

  Missing --> Managed: "写入并记哈希"
  Pristine --> Managed: "同哈希或升级"
  Customized --> Protected: "豁免或保冲突"
  Merged --> AutoMerge: "无冲突自动合"
  Merged --> ConflictKeep: "冲突留本地版"
  Disabled --> Tombstone: "绝不擅自写回"
  RemovedFile --> Tombstone: "按参数恢复"
  Tombstone --> Managed: "显式恢复"
  Retired --> Removed: "未改则删除"
  Retired --> Orphaned: "曾改则保留"
```

- 磁盘未改直接无损升级；本地与上游同时改动经 `equip-upgrade.mjs` + `merge3.mjs` 三方合并，冲突留本地版并将冲突副本移至仓外目录；用户删除记墓碑不擅自回写；升级后经 `equip-integrity.mjs` 验 ESM 语法与导出，失败即整包回滚。
- `scripts/update.mjs` 采用同盘 staging 下载校验、15 分钟失败冷却与原子替换，缺失时原地回滚。快照优先写入 `PF_BACKUP_DIR` 或 `<gitCommonDir>/project-forge-backups/`，超 ZIP32 上限时自动降级流式 `.tar.gz`。

## 4. 身份判定、平台注册表与传输通道

### 双轴五态身份判定

`survey.mjs`、`flow.mjs inspect` 与 `kit/skills/lib/platform.mjs` 综合「远端拓扑」与「认证写权限」判定角色：

- **`maintainer`（`owner` / `team-collaborator`）**：独立特性分支开发并通过 PR 合入，禁直推受保护主干；支持 `claim` 认领、`--takeover --reason` 接管、`CODEOWNERS` 与 `merge-authority: human`。
- **`contributor-fork`**：仅推 `origin` 并向 `upstream` 开 PR；禁本地自合或删未合分支；403 标签自动降级评论；上游无 `docs/` 时私有规划草案隔离至 `.worktrees/.state/private-docs/`。
- **`clone-readonly` / `undetermined`**：绝不伪装维护者，引导转 Fork、独立建仓或纯本地。
- **`local-only` / `generic-git`**：本地流与门禁照常放行；`generic-git` 合入前经 `inspectBranchMergeState` 四态核验远端合流，核不到即阻断。
- **`inbound-external-pr`**：拉入 `.worktrees/review-pr-<M>` 先跑 `--untrusted-scan`，命中工作流/安装脚本/锁文件以 `BLOCKED_UNTRUSTED_HAZARD` 阻断，需 `--human-approved-exec` 放行。

### 平台注册表、`TaskBackend` 与协作双写

- `scripts/lib/platform/index.mjs` 薄适配 `kit/skills/lib/platform-registry.mjs` 与 `github-client.mjs`，统一 5 方言与 10 键能力矩阵；`createTaskBackend()` 按能力分发至 `RemoteApiBackend` 或 `GenericRemoteBackend` / `LocalOnlyBackend`（17 项标准接口不变）。
- 四条建单入口统一经 `issue-template-hydrate.mjs` 水合模板；`flow start` 按「先复用 -> 八类豁免 -> 上下文建单回链 / Case 2 缺上下文阻断 `BLOCKED_MISSING_ISSUE_BINDING`」闭环。
- 零依赖叶模块 `collab-render.mjs` 统一收口跨平台引用、无损验收条款表与语义截断；`pr-template-hydrate.mjs`、`pr-selfcheck.mjs`、`review-comment-render.mjs`、`plan-sync.mjs` 与 `collab-sync.mjs` 保障 PR/MR、Issue 与审查评论单源同态更新且严守他方正文只读。

### 双轨四级传输与写路径探测守卫

- **Track A（Git 传输）**：`exec.mjs` 统一注入非交互环境变量与 `5000ms` 超时；SSH 默认严格核验主机指纹且支持 443 回退与 `~/.ssh/config` 多账号别名；写路径强制经 `probeForWrite` 探测，由 `write-probe-audit.mjs` 静态拦裸探针。
- **Track B（API 四级降级）**：`gh-cli` -> `node-https-token`（令牌仅驻 `WeakMap` 内存、禁重定向、`429`/`5xx` 退避）-> `mcp-delegate` -> `half-duplex` / `offline` / `none`。

## 5. 八个内置技能与日常研发流转

日常研发固定维护 8 个自包含技能，围绕 `flow.mjs next` 贯通 **需求 → 澄清 → 设计 → 实现 → 评审 → 实证测试-形式验证 → 验收 → 合入** 八阶段，并由 `harness-context.mjs`、`session-state.mjs` 与 `gate-enforcement.mjs` 锁住身份、槽位与零降级门禁。

```mermaid
flowchart TB
  subgraph SExplore["1 探索定位"]
    Ex["dev-explore"]
  end

  subgraph SPlan["2 澄清规划"]
    Pl["dev-plan定档"] --> Cr["独立Critique"]
  end

  subgraph SImpl["3 隔离实施"]
    Entry["batch/sync入流"] --> Fl1["flow建impl槽"]
    Fl1 --> Ed["edit-gate门禁"]
    Ed --> Vt["verify与实证"]
    Vt --> Sub["finalize提审"]
  end

  subgraph SRev["4 双门审查"]
    Ext["--external-pr"] --> Rv["review-pack双门"]
    Rv --> Pass{"通过吗"}
  end

  subgraph SClose["5 合入清理"]
    Mg["flow试合或合并"] --> Cl["七步确认清理"]
  end

  subgraph SLoop["6 迭代治理"]
    It["dev-iterate"]
    Gv["dev-govern"]
  end

  Ex --> Pl
  Cr --> Entry
  Sub --> Rv
  Pass -- "退回原分支" --> Fl1
  Pass -- "三轮停损" --> Hm["人工裁决解锁"]
  Hm -. "须重验复核" .-> Vt
  Pass -- "通过" --> Mg
  Cl -. "写signals" .-> It
  It -- "升级建单回流" --> Pl
  It -. "复盘聚类" .-> Gv
  Gv -- "巡检回流" --> Ex
  Gv -. "复盘升格" .-> Ed
```

### 八个技能分工与确定性阻断点

| 技能 | 核心职责与关键命令 | 确定性阻断与交接边界 |
| --- | --- | --- |
| `dev-explore` | 只读侦察、多生态盘点与按需切片定位（`repo-map.mjs`、`doc-locate.mjs`） | 零写入；输出 `reusableModules`、`businessFlows` 与行号切片；`flow explore` 写实证回执 |
| `dev-plan` | 五档分流与三出口、多轮澄清、活需求简报、切片依赖审计与独立 Critique（`doc-plan.mjs`） | 防静默降档（`BLOCKED_TRIAGE_DOWNGRADE`）、禁自审与同人连审、仅 `[minor]` 禁拒审、未改稿禁拒审、主 PRD 未就绪拦子审批、3 轮停损与依赖环拦截 |
| `dev-edit` | 改前禁改区/复用核对与改后词法去噪静态门禁（`edit-gate.mjs`） | 拦截 `do-not-edit`、过程编号文件名、无锚点压制、履历墓碑、死代码块、`arch-rules` 越界、单测反作弊与 `>800` 行膨胀 |
| `dev-flow` | 身份探测、沙箱双环、三轴风险策略、Worktree 隔离、CAS 认领、实证绑定、`flow guard`、`flow ship` 与波次合入清理（`flow.mjs`） | 禁 `Case >= 2` 脏主仓与主槽直改（支持 `--adopt-dirty` 原子自救、`--use-current-workspace` 双态领养、单人低风险分支直通、`--delivery plan-only` 100% 净度快通与 `--issue N --slice` 统一认领前门）、未晋升沙箱提审、写域重叠、内环实证偷渡外环、实施者自合、协调者代提、未合删分支与预览漂移 |
| `dev-verify-tools` | 验证工具生命期、仓外 `scratch/` 试制、`docs/feature-map.json` 维护与架构图渲染（`verify-tools.mjs`） | Per-Slot 指纹缓存、免日期过时校验（高风险硬阻断 `BLOCKED_STALE_HIGH_RISK_TOOL`）与 `blindSpots` 阻断 |
| `dev-review` | 外部 PR 扫雷、先实证后 diff、条件双镜头双门六锁审查、精细指纹停滞熔断与实时双写（`review-pack.mjs`） | 强制先实证（`BLOCKED_EMPIRICAL_FIRST`，同 `HEAD` 干净实证免二次机械扫）、环境缺失归类 `BLOCKED_ENV_UNAVAILABLE`、连续 2 轮无收敛熔断与 3 轮转 `waiting_human`（exit 4）、禁水话观察与空注入、`reviewerId ∉ implementers[]` 与全历史换人六锁 |
| `dev-iterate` | 盲区与热点识别、原生测试扩展、压测与有界优化循环（`iterate.mjs`） | 生成测试必过 `edit-gate`；不直接改源码，真实缺陷经 `escalation.mjs` 建单回正流 |
| `dev-govern` | 只读静态体检、常青文档/工作树巡检、倒金字塔复盘与发版筹备（`govern-audit.mjs`） | 校验 `kit/` 全映射与文档漂移；同类问题复发 `>= 2` 次强制升格 Tier 1 重构或 Tier 2 静态门禁 |

## 6. 四大工程支柱与调度机制

### 支柱一：三生命周期分离、单源适配与波次并行调度

系统将文档客观成熟态（Git Frontmatter 仅存 `planned_at`、`owner`、`owner_account` 与审批状态，不写执行授权或 `plan-only`，**绝不信任 Frontmatter 中残留的 `plan_mode: autonomous` 作为免人审依据**）、单次 PR 交付意图（任务账本 `deliveryKind: impl | plan-only` 与 `evaluateIssueCloseGuard`）以及人类执行授权（仓外 `<state>/auth-grants.json` v2 与企业适配清单 `authority` 策略）严格解耦，并通过强制人工确认防绕过硬门禁兜底交互与全自动双轨执行；`hostMode: single-session` 须经显式人类确认且受企业适配层约束。

#### 单源规划态与强制人类确认状态机

- `pending-decisions.mjs` 提供唯一 `resolveEffectivePlanMode` 四档推导（Case 1–2 不入审批门禁；独立 `two-way` L2 Todo 默认 `autonomous`；Case 4 / L3 SPEC / PRD（含总控 `multi_spec`）/ `one-way` / Case 5 (`docs/TDD.md`) 默认 `interactive`）。
- `doc-approval.mjs` 实现 `authGrant` v2 三种授权域：`scope: 'doc'`（绑定 `{ docRel, docSha, briefKey, briefFingerprint }`）、`scope: 'master-prd'`（`slicePolicy: 'inherit-children'`，子切片继承时强制校验 5 项防漂移条件：父总控正文未变更、父 Brief 保持 `confirmed` 且非 `stale`、子切片未升为 `one-way`、零未决 `kind: business` 决策、认领 `C*` 与 `high_risk_paths` 未超出总控）、`scope: 'repo-autonomous' | 'topic-autonomous'`（仅由 `doc-plan.mjs authorize --auth-scope <...>` 落盘，受 `baseRefOid` 锁约束且 PR 顶部必挂不可抑制授权审计块，仍硬守 3 轮停损、门禁弱化、删分支/工作树与未消解 `kind: business` 四红线）。
- **两段式 `pendingReviews` 呈递回执与唯一真理 `verifyPlanApprovalState`**：`<state>/auth-grants.json` 记录 `pendingReviews[docRel] = { presentationSha, docSha, briefFingerprint, briefHtmlPath }`，未写入匹配当前 `presentationSha` 的有效 `authGrant` 前，任意会话重入或子代理换班均以 `EXIT.HUMAN (4)` 拦停；`verifyPlanApprovalState`（由调用方按需注入 `briefState`，保持 `approveSpec` 纯同步与热路径零 Visual 耦合，异步 Brief 自动补渲/刷新编排位于 `doc-plan.mjs` CLI 入口）统一服务 `doc-plan approve`、`plan-exit-gate.mjs`、`flow start/promote/finalize`、`pf-run.mjs guard` 与 `workflow-policy-next.mjs`。
- **单源人工呈递包与可点击 `file:///` 定位**：`cli-envelope.mjs` 的 `formatClickableFileUri`（经 `canonicalPath` + `pathToFileURL` 并将 `(` `)` 转义为 `%28`/`%29`，且本地 `[SHOW USER]` 与 `--json` `reviewArtifacts[].fileUri` **严禁经过 `stripHomedirLeaks`**）配合 `buildHumanReviewPacket` / `formatHumanReviewChecklist` 接入 `emitBlock(code, { waiting: true, reviewPacket })`，强制 `EXIT.HUMAN (4)` 且零绕过 `Next:`；`flow cleanup` 与 `flow abort` 缺 `--confirm` 均归入 `EXIT.HUMAN (4)`，`--allow-plan-bootstrap` 锁定 `plan-only` 禁止静默转正 `impl`，`--pr-ref` 仅限 `inbound-external-pr`，`docs.mjs` `syncDocsLifecycle` 禁止外部直写审批态。

```mermaid
flowchart LR
  Tri["triage定模式"] --> Mode{"plan_mode"}
  Mode -- "交互态" --> Inter["逐题澄清到零"]
  Mode -- "自治态" --> Auto["按既有模式拍板"]
  Inter --> Iso["--planning隔离"]
  Auto --> Iso
  Iso --> Crit["账本态Critique"]
  Crit --> Appr["approve唯一入口"]
  Appr --> ExitGate{"退场门禁"}
  ExitGate -- "未过审" --> Block["退出码3拦截"]
  ExitGate -- "已过审" --> Graph["单一三态切片图"]
  Graph -- "重叠串行" --> Batch["batch波次交接"]
  Batch --> FlowStart["flow start消费"]
  FlowStart --> WaveDone{"波次完成吗"}
  WaveDone -- "推进下波" --> Batch
```

- **规划隔离与账本态内审**：支持 `flow.mjs start --planning` 隔离起草并原地平滑转实施；多轮 Critique 记入账本，Frontmatter 仅留单行 `plan_critique`。`plan-exit-gate.mjs` 与 `doc-slice-graph.mjs` 负责退场放行与三态切片波次编排（文件重叠自动 `serial-by-overlap` 串行）。
- **无 Hook 拉取式协作**：`flow.mjs next` 向主调度输出紧凑重锚块，子代理首步拉取 `flow.mjs orient --role <role> --json` 渐进获取状态与风险指引；`session-orient.mjs` 统一 5 类跑偏回弹与外环旁路审计；纯非高风险文档过 `edit-gate --final` 支持 `outer-low-risk-doc` 快路径。

### 支柱二：工具无关结构化实证与界面防敷衍

- **通用附件与宿主实证桥接**：`empirical-artifacts.mjs` 校验 `--artifact`（真实常规非空文件 `<= 50 MB`）并暂存至仓外 `artifacts/<taskId>/`；支持 `PF_ARTIFACT=` 输出协议、无 shell `smoke-verify` 时的 `host-artifact-verified` 闭环及平台原生上传或 5 列实证表。UI 变更经 `isUiVisualFile` 精确识别，禁止裸 `--visual-checked` 自证。
- **单向只读、动态懒加载仓外可视化插件（`kit/skills/lib/visual/ (new)`）**：由 19 个单职责模块构成严格单向只读投影插件（单文件 `<= 800` 行、`SCC = 0`、零第三方依赖、零 `*-helpers`/`*-ops`/`*-state` 伪拆分命名），以五项结构不变量替代粗粒度行数上限：
  1. **单向懒加载隔离（`core -> visual = 0`、`static-entry-import = 0`）**：全仓核心模块零导入 `kit/skills/lib/visual/`；仅 `doc-plan-brief.mjs` 与 `verify-tools-render.mjs` 在触发视觉命令时动态 `await import('../../lib/visual/index.mjs')`，核心 CLI 冷启动 `0ms` 回归；
  2. **永久仓外零入库（`tracked HTML = 0`）**：旧路径 `docs/architecture-map.html` 保持永久移除，不向仓库跟踪区写入派生 HTML，永不恢复 `BLOCKED_ARCHITECTURE_MAP_DRIFT`，外部目标仓借 `thin-runtime` 做到零源码拷入；
  3. **10 种三层证据门控自适应镜头 + Git Churn 热点 + 完整 Spatial Studio**：Tier 1 常驻（`architecture` 融合 `dependsOn` 与聚合导入边并按重要度裁剪、`workflow` 多根真实调用流 DAG 含显式虚线回边、`tree` 单层 BFS 权重裁剪）、Tier 2 证据激活（`erd` 补齐 Go GORM/Rust Diesel 与块扫描、`class` 覆盖 11 语言与多行 Rust `impl`、`sequence` 多入口+`symbol-index` 符号标注、`lifecycle` 两遍跨文件状态机分组、`dataflow` 单源复用 `ci-manifest-parser.mjs:extractCiPipelineDags` 消费平台中性多平台 CI 流水线清单与多阶段 Dockerfile 分泳道、`timeline` 有界主线查询+经 `state-paths.mjs` 单源解析的仓外增量缓存含非 Git `.worktrees/.state/` 降级）、Tier 3 实测激活（`waterfall` 透传 `--telemetry-spans`），严格遵循平台锁定（视觉层零非允许平台字面量）并完整保留 **Git Churn 热点与环成员视图**；离线 `file://` 单文件双语（`zh-CN`/`en`）Spatial Studio 支持顶栏、变更蓝图（Git 机器真相 Diff + `scanLines` 围栏免疫 + `1:N` 波次卡 + `D1..Dn` 决策卡 + `H0->H1->H2` 传播链 + 分域工作区）、60fps GPU 缩放平移与节点拖拽正交重路由、10 镜头 HUD、`R` 路径探测、6 段 Inspector、`Cmd/Ctrl+K` 搜索、Walkthrough、划词提问（含剪贴板回退）、离线 SVG/2x PNG 导出与 `iframe[sandbox]` 方案原型对比（严守零宿主绝对路径、零 XSS 与分层体积预算：无图简报 `< 180 KB`、全 10 镜头 Studio `< 320 KB`）；
  4. **纯 Node 7 项确定性几何门禁（零 Chrome CDP）**：`geometry.mjs` 在纯 Node 校验 `NODE_OVERLAP`、`OUT_OF_BOUNDS`、`EDGE_CROSSES_BOX`、`EMPTY_ACTIVE_DIAGRAM`、`LABEL_OVERLAP_BOX`、`TEXT_OVERFLOW_BOX`、`TEXT_TRUNCATED`，覆盖全 10 镜头，仅在 `fixtures` 与 `verify-tools render --verify-geometry` 执行，不拖慢生产渲染；
  5. **Brief 确认联动防死锁**：`computeBriefFingerprint` 纳入经 `critiqueTextFingerprint` 计算的绑定文档正文哈希，仅改生命周期元数据不假 `stale`、改方案正文必触发 `stale`；`interactive` 审批时自动补渲/刷新 Brief 并经 `EXIT.HUMAN (4)` 一次呈递，人工确认后原子写入 `authGrant` 与 `brief.confirmedFingerprint`。

### 支柱三：先最小运行复现（`PoC-first`）与整类根治（Tier 1 / Tier 2）

1. 先跑最小可复现 PoC 消误报；复现不出不修补、不建单。
2. 修复后同命令复跑证伪，并补充正反双向回归断言。
3. 同类缺陷复发 `>= 2` 次禁止停留在 Tier 3 口头提醒，按倒金字塔正序收敛：**Tier 1** 将规则沉入共享边界原语（如 `kit/skills/lib/`）或架构重构消除分叉；**Tier 2** 将检测沉入确定性静态门禁或原生规则（如 `edit-gate.mjs` / `govern-audit.mjs`），且 `retro` 默认不自动改写 `AGENTS.md`。
4. `escalation.mjs` 支持有界 `reproEvidence` 与 `pocCommand` 直接入单。

### 支柱四：有界优化循环与只锁客观输出边界

`iterate-cycle.mjs` 编排只读四阶段优化环，绝不直接改源码：

```mermaid
flowchart TD
  Obs["Observe找盲区"] --> Poc["写最小运行复现"]
  Poc --> Repro{"能复现吗"}
  Repro -- "否" --> FalsePos["判误报不修补"]
  Repro -- "是" --> Esc["escalation建单"]
  Esc --> Fix["正流修复与复跑"]
  Fix --> Art["校验--artifact"]
  Art --> Ref["Reflect整类加固"]
  Ref --> Stop{"触及停损吗"}
  Stop -- "是" --> Human["停机等人类拍板"]
  Stop -- "否" --> NextRound["进入下一轮"]
```

- **三条硬停损**：达到轮次上限（默认 `3`、硬上限 `10`）、连续两轮零进展、或命中单向门/高风险待批项时以退出码 `4` 停机交人裁决。门禁只锁可观察产物、接口 Schema、退出码与正反断言，不锁脆弱内部过程。

## 7. 三层常青文档与工作区安全

### 三层常青文档与四层规划单据

| 层级 | 文件载体 | 核心定位与保鲜机制 |
| --- | --- | --- |
| 入口导航层 | `AGENTS.md`（母版 `templates/agents-project.md`） | 会话自动读取的薄契约（受管区上限 `24KB`、预警线 `22KB`，参考总长 `30KB`） |
| 系统架构层 | `docs/TDD.md`（母版 `kit/skills/templates/docs-tdd.md`） | 阐述架构边界、核心流程与不变量；`tdd-structure.mjs` 与 `tdd-parity.mjs` 校验结构与路径同步 |
| 机读索引层 | `docs/feature-map.json` | 唯一机读功能、模块、业务流与验证工具映射；由 `verify-tools.mjs` 凭符号与树哈希免日期判旧 |

具体需求落盘 `docs/{prd,specs,todo}/`，由 `kit/skills/lib/doc-snapshot.mjs` 提供无损文档快照与最小结构底线校验；完结后由 `flow.mjs finalize` 核对全勾 `[x]` 与 `docs/TDD.md` 同步并成对 `git mv` 归档至 `docs/archive/`；1:N 总控 PRD 经 `evaluateMasterPrdClosureState` 在全部子切片完成后收口。活跃文档 Mermaid 图受 `checkMermaidLabelWidth` 约束（矩形 `<= 16`、菱形/边 `<= 12` 宽度单位，禁 HTML 标签）。

### Worktree 隔离、Per-Slot 状态隔离与七步收尾

- **全量隔离与槽复用**：`commits > 0` 且 `Case >= 2` 强制隔离于 `.worktrees/impl-<taskId>/` 与 `.worktrees/review-<taskId>/`，拦截脏主仓与主槽直改；跨轮返工复用同槽位。
- **Per-Slot 缓存与仓外状态**：`verify-state.mjs` 按 `slots[slotKey]` 隔离验证基线，合入时晋升 `slots.main`，清理时回收；会话状态、账本、治理基线与信号流均独立于 Git 跟踪区。
- **防毒化共享与安全删分支**：`kit/skills/lib/worktree-deps.mjs` 按锁文件哈希共享依赖并拦截指回主仓的本地包/可编辑环境；合入后先解绑共享链接、列出清单并经 `--confirm --preview-hash` 确认，核实分支确已合流后按固定七步完成清理。

## 8. 核心不变量、安全红线与门禁体系

### 关键不变量

1. **零第三方依赖与目录自包含**：产品层全部 `.mjs` 仅用 `node:*` 内置模块，`kit/` 禁导入外部相对路径，单文件 `<= 800` 行，`SCC = 0`。
2. **只读先行与凭据零落盘**：勘察与检查零写入；令牌仅驻 `WeakMap` 内存；非 ASCII 正文一律走临时 UTF-8 文件与 `--body-file`。
3. **「没做 / 没查到 / 不认识」不折成通过**：不可判引用只报不折、零匹配或失败不返成功、未装套件保留动作提示、异常进 `warnings` 不吞错。
4. **退出码四档分层（`exit-codes.mjs`）**：`0` 通过、`1` 待办、`2` 参数错误、`3` 前提事实阻断、`4` 需人工裁决；由 `exit-code-parity.mjs` 全仓对拍。
5. **合入门禁四档互斥（`gate-truth.mjs`）**：由 CI 派生步骤严格输出 `passed`、`failed`、`unverified`、`not-applicable`，绝不把不适用折为通过。
6. **实证实质性与环境不可用单源判据（`evidence-substance.mjs`）**：拒收占位词与合成确认串，缺运行依赖归类 `BLOCKED_ENV_UNAVAILABLE` 且不写脏审查工作树。
7. **不可逆边界、强制人工确认与弱化门禁人审**：合入由独立审查者验三方 `headSha` 与绿灯后执行（`merge-authority: human` 除外）；任何交互审批（Case 4/5/总控 PRD/`one-way`）、弱化门禁、3 轮停损与工作树/分支清理确认均经单源 `buildHumanReviewPacket` 返回 `EXIT.HUMAN (4)`、附动态可点击 `file:///` 定位且零绕过 `Next:`；发版仅凭人明令按 `RELEASING.md` 执行。
8. **可视化插件结构隔离不变量**：`core -> visual = 0`、`static-entry-import = 0`、`tracked HTML = 0`、核心 CLI 冷启动 `0ms` 回归、单文件 `<= 800L` 与纯 Node 7 项几何门禁全过。

### 全链路自证与门禁矩阵

| 验证脚本 | 检查覆盖面 | 触发时机与标准 |
| --- | --- | --- |
| `scripts/dev/preflight.mjs` | 入口与文档字节/单行预算、引用可达性、模板零残留、单源原语与多生态正则守卫、`arch-rules`、`KIT_SKILL_WARN_BYTES`（`14KB`/`16KB`）、写路径探针与并发安全、`check.yml` 防假绿、Mermaid `16/12` 与端到端冒烟 | 每次提交前；退出码 `0` |
| `scripts/dev/gap-coverage.mjs` | `survey` 全部缺口规则与 `review.mjs` / 参考文档配对覆盖 | 改动勘察或体检规则后；`0` 遗漏 |
| `scripts/dev/fixtures.mjs` | 全功能域正反双向行为断言（共享只读种子复刻，覆盖多平台、协同双写、并发压测、门禁运行时、`fixtures-conv-s3.mjs` 等全量域；支持 `--fixture-files` 精准路由） | 每次改动判定或流转后；`0` 失败 |
| `scripts/dev/verify-injections.mjs` | 语义级安全/门禁不变量故障（`fixtures-semantic-faults.mjs`）、`v0/v1/v2` 兼容金丝雀（`fixtures-schema-compat.mjs`）与跨层契约（`fixtures-cross-layer-contract.mjs`）三大矩阵并发复验（逐字注入棘轮锁零 `0/0`） | 高风险改动与发版前；全量通过 |
| `scripts/dev/merge-gate.mjs` | 从 `.github/workflows/check.yml` 派生全链路 13 步并按三阶段 CPU 预算 DAG 实跑 | 合入前实跑；四档互斥全过 |
| `scripts/dev/bench.mjs` | 同轮校准单位负载与 `--strict-budget` `1x` 绝对上限 | 改动扫描/流转/备份后；零超时 |
| `scripts/dev/e2e-zip-harness.mjs` & `scripts/dev/blind-run-harness.mjs` | 真包 `git archive` 解压隔离 E2E（含 `thin-runtime`/`--vendor` 双模式、低风险往返、`baseRefOid` 锁与 Plan-Only 零误关单）与多生态零提示盲测 | CI 矩阵与发版前；退出码 `0` |
| `scripts/dev/preflight-command-spec.mjs`、`scripts/dev/eval-routing-refusal.mjs`、`exit-code-parity.mjs`、`scripts/dev/evidence.mjs` | `CommandSpec` 12+1 入口与 `SKILL.md`/`nextStep` 全检、离线路由/拒答 Eval、阻断码对拍与导出包清单哈希清点 | 参数/路由/发版前；零不一致 |
| `compose-agents.mjs . --check`、`equip.mjs . --check`、`review.mjs .`、`sync-toc.mjs --check` | 契约体积与模板一致、套件字节一致、交付零「缺」、双语 README 目录同步 | 每次提交前；全绿 |
| `doc-plan.mjs audit .`、`govern-audit.mjs audit . --strict`、`verify-tools.mjs audit .` | 活跃文档结构、静态安全与死代码、`docs/feature-map.json` 零僵尸与零盲区 | 收尾与巡检时；全绿 |
