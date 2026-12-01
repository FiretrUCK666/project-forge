---
kind: prd
title: 下一代确定性工程控制面与企业零迁移架构演进
status: draft
created: 2026-12-01
updated: 2026-12-01
issue: null
pr: null
owner: planner-nextgen-e14
plan_mode: autonomous
plan_critique: "rejected (reviewer=critic-nextgen-e14-r1, round=1, sha=82934748232b, summary=R1 退回（2 blocker + 2 major）：存在 Wave C/D 关于 pf-run.mjs 的跨波次前置倒置、6 套 CommandSpec 迁移不足以安全删除覆盖 12 入口+SKILL.md 的 cli-parity/subcommand-parity、逐字注入基线错写为 602（实盘 671），以及 plan_mode 退场漏声明 doc-templates.mjs 与 fixtures-repo-alignment.mjs:99。)"
related_spec: null
related_todo: null
multi_spec: true
archive_policy: manual
---

# 下一代确定性工程控制面与企业零迁移架构演进 — 产品需求说明（PRD）

## 文档信息

| 项目 | 内容 |
| --- | --- |
| 当前状态 | `draft`（枚举：`draft \| active \| in_review \| done \| superseded \| dropped`） |
| 创建 / 更新 | `2026-12-01` / `2026-12-01` |
| 关联 Issue / PR | 未关联 / 未关联 |
| 提出方 / 负责人 | planner-nextgen-e14 |
| 规划态 | `autonomous`（用户已全量批准 v2 蓝图 5 项取舍 `1A`–`5A`、长期零漂移范式与异步交接红队定稿，以及本次 Wave A–D 走前置授权 `autonomous` 通道，无待决歧义） |
| 关联切片 SPEC | 5 份严格线性无环切片（`Wave A -> Wave B -> Wave C1 -> Wave C2 -> Wave D`，见「二、范围与非目标」） |

- **目标读者**：实现者、独立规划评审者（Critic）、代码审查者与后续接手人

## 一、要解决的问题

### 现状与痛点

基于全仓 236 个生产 `.mjs`（114,331 行，其中 `kit/skills/` 实盘 195 文件 / 96,515 行、`kit/skills/lib/` 134 文件 / 64,200 行）、213 个 `scripts/dev/` 文件（82,171 行，含 64 份 `injections-data-*.mjs` / 实盘 **671** 条逐字源码替换注入，`INJECTIONS.length === 671`）的逐行测绘，以及 Round 4 三仓盲测取证（`main @ 040e4f8c`），当前 `project-forge` 存在六类结构性瓶颈：

1. **残余硬缺陷与后台挂起隐患**：Round 4 暴露出 2 项 P0（零依赖 Node 项目被 `node_modules` 门禁硬拦；删除纯测试数据夹具被误判为门禁弱化）、11 项 P1（`govern-evergreen.mjs` 漏接 `path-intent.mjs`、`scripts/lib/claims.mjs:43` 误扫 `## 取舍`、`Cargo.toml` 跨段解析版本与漏读 `rust-toolchain.toml`、`isTestCommandIntent` 默认放行副作用脚本、`visual-brief.mjs` 状态机双向失真、`orient` 与 `review-pack` 高风险零运行时判据打架、`orient` 对审查者输出裸相对归档路径、`doc-audit.mjs` 否定剥离漏传 `classifyDoorType`、`doc-plan.mjs:412` `applicable: false` 返回退出码 1、`explorationStrategy` 受 `AGENTS.md` `fill` 影响震荡、薄指针 TDD 在 `review.mjs` 与 `govern-audit` 间红绿打架）以及 4 处源码实证 Bug（`kit/skills/lib/session-orient.mjs:47` 引用未定义 `EXIT.PRECONDITION`、`kit/skills/dev-review/scripts/review-pack.mjs:510` 调用 `assessStructuralGate` 漏传 `task`/`headSha`/`baseSha`、`kit/skills/lib/profile.mjs:666` 正则沿用旧 `行事总纲` 标题、`kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs:643-661` 非严格态吞掉 `govern` 输出）；同时后台子代理因读取 `.env*` 或仓外 `os.tmpdir()` 文件触发 60–65 分钟挂起，且 S1–S2 探索分片缺乏完成度回执。
2. **业务仓重侵入与异构企业仓接入摩擦**：默认 `equip.mjs` 将 195 文件 / 96,515 行源码全量 vendor 进目标仓；机读配置寄生于 `AGENTS.md` 正则解析且 `scripts/lib/protocol.mjs:111` 的 `LEGACY_PATH_SPECS` 将整个 `.project-forge` 目录判为旧版残留（落盘新配置前必须立刻排雷）；既有 `CODEOWNERS`、外部工单（如 `external:JIRA-`）、非标文档路径、Monorepo 缓存与原生 linter 缺乏统一声明式接入清单。
3. **重仪式税、官僚正则与输出非防呆**：低风险 Case 1–2 仍强制开新 Worktree（大仓触发 5–20 分钟冷编译）与 10–15 步显式命令往返；`kit/skills/lib/issue-quality.mjs` 5 段模板正则逼出 `kit/skills/dev-flow/scripts/flow-sandbox.mjs:376-420` 工单合成器；`kit/skills/lib/doc-substantive.mjs` 用反引号/驼峰数充当实质校验；`flow-sandbox.mjs:748-755` 要求沙箱转正 Case 3 后补写事后 Todo；缺乏统一 ACI 输出信封、PowerShell 脱引号零回显诊断与 `--input-file`/stdin JSON 支持。
4. **Visual Studio 双向侵入热路径与入库 HTML 漂移**：`visual-*.mjs`（12 文件）+ `static-evidence*.mjs`（3 文件）+ `architecture-map*.mjs`（2 文件）合计 17 文件 / 8,601 行，被 10+ 核心流转文件反向导入，且 `docs/architecture-map.html` 随提交触发 `BLOCKED_ARCHITECTURE_MAP_DRIFT`。
5. **跨年漂移源与 671 条逐字注入反重构税**：`cli-parity.mjs`（661L）与 `subcommand-parity.mjs`（244L）覆盖 12 套 `ENTRY_SPECS` + `HAND_ROLLED_SPECS`（`scripts/handoff.mjs`）+ 6 套 `SUBCOMMAND_META`（含 `iterate.mjs`）+ `auditSkillDocsAndNextSteps`（`SKILL.md`/`printNextStep` 幽灵参数）；靠事后警察脚本补同步而非 `CommandSpec` 单源派生，且 `ledger.mjs` 缺 `schemaVersion`、4 处分散判别 `manifest.schemaVersion`，671 条逐字 `from -> to` 注入对重构构成高昂耦合税。
6. **三生命周期混写与跨时区异步认领断层**：`plan-next.mjs:135-165` `--plan-only` 瞬态参数在 `flow-next.mjs:395` 一步失忆、单 Issue 纯文档 PR 存在误关单隐患、`doc-slice-graph.mjs:107-114` `sliceKeyOf` 优先级错乱、`flow-merge-claim.mjs:468` 硬编码 `local-ledger-only`，且跨人认领缺少远端 Git Tree 直读、未合规划 PR 探测与先抢 CAS 再建工作树的补偿闭环。

### 定位、三大根本架构范式裁决与无 Host Hook 的诚实物理边界

- **产品定位**：**仓内（或仓指针）零依赖确定性工程控制面（Repo-Native Deterministic Control Plane）**——坚定走「融入项目内部（Repo-Native）」路线，不竞争 105K–171K LOC 的外层 Daemon/DB/GUI 编排壳，不做瀑布式 Spec 模板套壳，不绑定单一 AI 宿主私有 Hook，专注让任意存量异构企业仓首日零冲突接入、跨宿主与 CI 100% 同构执行。
- **四条硬约束**：Node 18+ `node:*` 零第三方依赖；零宿主私有 Hook/方言表、零特定厂商 AI 宿主名称硬绑定与零易过期硬编码模型名册；无常驻 Daemon/SQLite/MCP 重壳；禁 emoji、禁自然语言安全正则补丁。
- **三大根本范式裁决（经红队核验）**：
  1. **零宿主方言表 -> 单一纯仓态检查原语 `pf-run.mjs guard`**：主流多宿主 Hook Schema 互不兼容且均有破坏性变更史，产品层绝不内建多宿主方言表；在 **Wave C2** 先落盘薄路由 `templates/pf-run.mjs (new)`（含 `guard` 与 vendored 转发），统一暴露 `node .agents/skills/pf-run.mjs guard --stage pre-write|pre-commit|pre-push|stop-check [--file <p>] [--once-per-head] [--json]`（POSIX `exit 0/2` + 通用 JSON `{allowed, code, reason, next}`），单源驱动 `.githooks/pre-commit` + `.githooks/pre-push` + CI，并在 **Wave D** 叠加 3 级外部锁版本运行时定位。
  2. **Repo-Native 五件套逼近外层稳定性**：以「~150–300L 极薄仓内侵入 + ACI 表面防呆 + `pf-run.mjs guard`（`pre-commit` + `pre-push`）+ `--adopt-dirty` 无损救回 + 仓侧 CI 同源铁门」取代外层 PTY 包裹，保留企业内网空气隔离、与 IDE/原生多代理共生及本地-CI 同源三大核心优势。
  3. **顺势借力原生多代理（Swarm / Agent Teams）而非托管宿主协调者角色文件**：规避权限单调天花板悖论（`child <= parent`）与 Bash 逃生口悖论；提供 `<= 5L` 无状态 Git 锚点 `briefSnippet` + 3 行 P2P `Handoff Card` + 双态 Host-Workspace Adoption（`flow start --use-current-workspace`，区分共享 `gitCommonDir` 的 `host-worktree` 与独立 `.git` 的 `isolated-clone` 影子账本）。
- **无 Host Hook 条件下的诚实物理边界**：
  1. 无法在推理引擎层做 logit 掩码，也无法拦截宿主内部 KV-Cache 失效与自动压缩时机；
  2. 无 OS/容器沙盒时，无法在进程层物理阻止模型绕过协议直接运行破坏性 Shell；
  3. 因此长对话遗忘与绕过本地脚本必须靠 **短命会话换班交接（Shift-Change Protocol） + Git 本地/分支保护（`pre-commit`/`pre-push`）+ 仓侧轻量 CI 同源门禁** 三道确定性防线兜底，而非强行拉长或硬压 `AGENTS.md` 正文。

### 目标用户与使用场景

- **异构存量企业仓接入者**：通过 `.project-forge/adapter.json (new)`（零文档搬家、`observe|ratchet|strict` 渐进接管、`external:<PREFIX>` 零 API 工单、`CODEOWNERS` 自动叠加、外部仓默认薄发现桩）首日低侵入落地工程门禁。
- **跨时区多人协作与多能力梯度 AI 代理**：规划者通过 `flow start --delivery plan-only` 交付纯文档 PR 不误关 Issue；同事通过统一前门 `flow start --issue N [--slice <key>] --with-orient` 零冲突异步认领；弱模型靠 L1 ACI 防呆、`--adopt-dirty` 与精细停滞熔断保持零跑偏；强模型与原生多代理通过低风险分支直通、幂等 `flow ship` 与 `--use-current-workspace` 以 2–3 步高效交付。
- **`project-forge` 核心维护者**：通过单源 `CommandSpec`（覆盖全仓 12 `ENTRY_SPECS` + `scripts/handoff.mjs` + 6 `SUBCOMMAND_META` + `SKILL.md` 自检）、闭集 `emitBlock()`、`Plumbing -> Porcelain = 0` 结构门禁、跨层一致性矩阵、语义故障测试与离线 Eval 实现跨年零漂移演进。

### 产品目标与五层「弱稳强松」架构机理

1. **L1 ACI / CLI 表面防呆与单源命令层（零依赖 Poka-Yoke）**：`kit/skills/lib/cli-envelope.mjs (new)` 统一人类文本与 `--json` 双胞胎输出（头置 `<key>_count`/`<key>_ids`、尾置按 OS/Shell 转义的唯一 `Next:`、等待/终态/`unverifiable` 禁发 `Next:`）；PowerShell 5.1 脱引号零回显自愈诊断；载荷命令一等支持 `--input-file` 与 `--input -`（stdin JSON）；结构化拒收 `nextSteps` 禁列 5 示例名；规则以 `# 注释` 贴预填命令旁；终态采用 `O_CREAT|O_EXCL` + `fsync` 排他原子写；单源 `kit/skills/lib/command-spec.mjs (new)` + 闭集 `emitBlock()` 终结全仓 12+1 套入口与错误码分裂。
2. **L2 非对称 / 自适应脚手架层**：单人无并发冲突低风险 Case 1–2 免强制新 Worktree 与 `flow explore`，上线幂等可重入 `flow ship` 将低风险往返从 10–15 步压至 2–3 步；彻底删除 5 类官僚正则与自骗合成器；同一次独立盲审内按条件展开双镜头（镜头 A / 镜头 B Deletion Test）；精细指纹 2 轮停滞熔断 + 3 轮耗尽转 `waiting_human`（exit 4）；明确权威层级（`用户本轮显式指令 > Harness 指引 > 历史文档`，安全/不可逆/门禁红线除外）。
3. **L3 物理环境、防漂移与三生命周期分离层**：Worktree + 只读 `dep-pool` + `scopes[].worktreeEnv` + `--adopt-dirty`（复用自包含 `kit/skills/lib/snapshot-zip.mjs (new)`）+ `--use-current-workspace` + 单一 `pf-run.mjs guard`（`.githooks/pre-commit` + `pre-push`）；显式 `surfaces` 配对（`unit` 一级表面 + `--surface-blocked-reason`）；彻底分离文档客观成熟态（Git Frontmatter，永不写 `plan-only`/授权）、单次 PR 交付意图（任务账本 `deliveryKind`）与人工执行授权（仓外 `authGrant` + `adapter.json: authority`，严禁引入伪安全 `tty`）；远端 CAS `refs/pf/claims/<sliceKey>`（含 `afterOid` 判据与 Step 5 精准回滚）与本地 `claimEpoch`（`orient` 永不拦截旧 epoch）双层正交；`planned_at = merge-base` 三档漂移与 `behind > 0` `BASE DRIFT`。
4. **L4 注意力、上下文卫生与原生 Swarm 协同层**：机读配置迁 `.project-forge/adapter.json (new)`（`repo-adapter.mjs (new)` 复用 `profile.mjs` 实现入口层双读归一化，下游零 `if (legacy)` 分支），**绝不强行压缩 `AGENTS.md` 篇幅**（决策 `5A`）；三套交接器归一 `session-orient.mjs`，输出 `<= 5L` 无状态 `briefSnippet`、3 行 P2P `Handoff Card` 与独立 clone `git-reconstructed` 水合；`session-topics.mjs` 绑定分支并预留 1/8 `omittedItemIds` 无损指针（永不丢 `decisions`/`deadEnds`）。
5. **L5 确定性遥测、受限自进化与结构防腐层**：仓外状态收口为 `state/` + `telemetry/` 两域与单一 `defectKey`；`govern-retro.mjs` 确定性压缩 `Churn`/`PingPong`/`ToolRepeats` 仅产出建议入 Git 的 `adapter.json`/测试/重构手术级 Diff 提案与 `rejected-findings.json`；`preflight-kernel-parity.mjs` 开闸 `Plumbing -> Porcelain = 0`、扇出与反伪拆分棘轮，并淘汰事后警察与 671 条逐字注入。

## 二、范围与非目标

### 全量 7 大平面既有机制全景处置矩阵

| 平面 | 既有机制与模块 | 处置定性 | 下一代目标形态 |
| --- | --- | --- | --- |
| 1. 治理接入与升级 | `scripts/equip.mjs` / `equip-bootstrap.mjs` / `merge3.mjs` / 96.5K vendor | 重构降熵 | Wave C2 先落盘薄路由 `templates/pf-run.mjs (new)` 与 `.githooks/pre-commit`（经 `equip-bootstrap.mjs:578` `installGitHooks` 安装）；Wave D 叠加三级外部锁版本运行时（外部目标仓默认 `thin-runtime` ~150–300L，本仓自举锁定 `vendored` 镜像，保留 `--vendor` 兜底） |
| 1. 治理接入与升级 | `scripts/survey.mjs` / `compose-agents.mjs` / `equip-ci.mjs` / `review.mjs` / `handoff.mjs` / `update.mjs` / `protocol.mjs` | 重构强化 | 收窄 `protocol.mjs:111` `LEGACY_PATH_SPECS`、在 `protocol.mjs` 单源归一化 4 处 manifest 版本、Wave A 抽 `toml-lite.mjs` 修 `P1-3`/修 `P1-10`、支持 `locale`、补 GitLab/通用 CI、统一消费 `resolveRepoAdapter()` 根治 `P1-2`/`P1-11` |
| 2. 探索、图谱与 Visual | `visual-*.mjs`（12 文件）/ `static-evidence*.mjs`（3 文件）/ `architecture-map*.mjs`（2 文件） | 翻转瘦身与废弃 | Wave C1 压至 `<= 5` 文件 / `<= 1,800L`，翻转消费单向只读 `VisualViewModel v1`（2+1 真实数据图，根治 `P1-5`）；取消 `docs/architecture-map.html` 入库与 `BLOCKED_ARCHITECTURE_MAP_DRIFT`；全部核心流转与管理调用方清零耦合 |
| 2. 探索、图谱与 Visual | `feature-map*.mjs` / `doc-locate.mjs` / `import-graph.mjs` / `doc-graph.mjs` / `tdd-*` | 保留强化与软化 | `feature-map` 诚实标环不砍环；`import-graph` 反哺多语 `SCC=0` 守卫；探索出口滤 `.env*`/凭据；`unaccounted-doc` 限托管目录，`tdd-*` 走 `docs.architecture` |
| 3. 规划、分流与内审 | `triage-rules.mjs` / `doc-audit.mjs` / `doc-slice-graph.mjs` / `doc-approval.mjs` / `doc-templates.mjs` / `critique-*` / `plan-index.mjs` / `pending-decisions.mjs` / `doc-substantive.mjs` | 重构降熵与废弃 | 路径/契约优先分流（根治 `P1-8`）、修 `P1-9`；修 `sliceKeyOf` 与 `readPlanDocsFromGitRef`；`owner_account` 入 `computeOwnerHeaderHash`、停写 `plan_mode:`（同步 `doc-templates.mjs`/`docs.mjs`/`doc-plan-clarify.mjs`/`pending-decisions.mjs`）；决策表增 `kind: business\|technical` 列 + Critic 反核；Wave C1 删 `doc-substantive.mjs` 反引号计数并妥善迁移非正则导出 |
| 4. 执行、沙箱与并发 | `flow*.mjs` / `flow-sandbox.mjs` / `flow-batch.mjs` / `flow-merge-claim.mjs` / `session-topics.mjs` / `intake-triage.mjs` / `issue-quality.mjs` / `worktree-dep-pool.mjs` | 重构强化与废弃 | Wave C2 落幂等 `flow ship`、`--with-orient`、`--adopt-dirty`（复用自包含 `snapshot-zip.mjs (new)`）、`--use-current-workspace`、低风险分支直通、`worktreeEnv`、`flow start --delivery plan-only` 与 `flow start --issue N --with-orient` 统一前门；Wave B 落 `afterOid` + Step 5 CAS 补偿 + `readAllLocalGitClaimLeasesFast` + 修 `flow-merge-claim.mjs:468`；Wave C1 砍工单合成器/Case 3 事后 Todo/相似度自动 `reject` |
| 5. 门禁、盲审与验证工具 | `edit-gate*.mjs` / `static-gates*.mjs` / `review-*.mjs` / `gate-truth.mjs` / `verify-tools*.mjs` / `cli.mjs` / `exit-codes.mjs` / `pr-template-hydrate.mjs` | 重构强化 | `CommandSpec`（全覆 12 `ENTRY_SPECS` + `scripts/handoff.mjs` + 6 `SUBCOMMAND_META`）+ 闭集 `emitBlock()` + `cli-envelope.mjs` + `ci-manifest-parser.mjs` + `toml-lite.mjs`；`evaluateIssueCloseGuard` 首行短路 + PR 不可抑制授权审计块；原生委托 + 统一 `max-file-lines` + 显式 `surfaces` + 条件双镜头 + 精细 2 轮停滞熔断；`.project-forge/**` 锁 `baseRefOid` |
| 6. 治理、自进化与测试迭代 | `govern-*.mjs` / `signals.mjs` / `entropy-signals.mjs` / `iterate*.mjs` / `release-prep-*.mjs` / `scripts/dev/*` | 重构强化与裁撤 | 修 `flow-lifecycle-hooks` 吞输出、`P1-1`、`profile.mjs:666`；2 域存储 + 单一 `defectKey`；`retro` 输出 `adapter.json` Diff 提案 + `rejected-findings.json`；Wave D 迁 `auditSkillDocsAndNextSteps` 后整文件删 `cli-parity.mjs`(661L)/`subcommand-parity.mjs`(244L)，671 条逐字注入收敛为 ~25–40 条语义级故障测试 + 跨层契约矩阵 + 离线 Eval |
| 7. 企业异构适配层 | `kit/skills/lib/repo-adapter.mjs (new)` / `kit/skills/lib/user-preferences.mjs (new)` / `overlay.mjs` | 新建单源 | 单源解析 `.project-forge/adapter.json (new)`（复用 `profile.mjs` 入口双读、含 `authority`、子目录单向收紧）；白名单隔离 `~/.project-forge/preferences.md`；`overlay.mjs` 接入 `session-orient.mjs` |

### 诚实的净减熵账本

| 维度 | 现状基线（`main @ 040e4f8c`） | 目标态 | 真实变化 |
| --- | --- | --- | --- |
| 外部业务仓默认侵入工具源码量 | 195 文件 / 96,515 行（强制 vendor） | `~150–300` 行（薄发现桩 + ~30L `pf-run.mjs` + 初始配置）；本仓自举保持 `vendored` 镜像 | 外部业务仓默认侵入 `-99.7%` |
| `kit/skills/` 内核总行数（`--vendor` 兜底） | 195 文件 / 96,515 行 | `~87,000–88,000` 行 | 内核物理净减 `~8,000–9,000` 行（`-9%`~`-10%`） |
| Visual 层（`visual-*` + `static-evidence*` + `architecture-map*`） | 17 文件 / 8,601 行 + 入库 HTML 阻断 | `<= 5` 文件 / `<= 1,800` 行，零入库 HTML，零热路径导入 | Visual 层 `-79%`，反转 10+ 文件耦合 |
| `scripts/dev/` 事后警察与逐字注入税 | 213 文件 / 82,171 行（含 905L 警察 + **671** 条逐字注入） | 删 `cli-parity.mjs`/`subcommand-parity.mjs` + 收敛为 ~25–40 条语义故障测试 + 契约矩阵 | `scripts/dev/` 维护税削减 `>= 60%` |
| 状态域 / 缺陷指纹 / YAML / CLI 规格 / 交接器 | 3 域 / 3 指纹 / 3 YAML / 12+1 入口分裂 / 3 交接器 | 2 域 / 1 `defectKey` / 1 `ci-manifest-parser` / 1 `CommandSpec`+`emitBlock` / 1 `session-orient` | 全面单源派生 |
| 低风险 Case 1–2 显式 CLI 往返 | 10–15 步（含强制 Worktree 与 `explore`） | 2–3 步（分支直通 / `start --with-orient` -> 改码 -> 幂等 `ship`） | 强模型仪式往返 `-75%` |
| 机读配置与 `AGENTS.md` 边界 | Markdown 正则抠取 `Dev Profile`/`## 取舍` | 机读全归 `.project-forge/adapter.json (new)`，`AGENTS.md` 纯人/模型读 | 消除正则漂移，**不强行压缩 `AGENTS.md` 正文** |

### 线性五切片拓扑（`Wave A -> Wave B -> Wave C1 -> Wave C2 -> Wave D`）

```mermaid
flowchart LR
  WA["A 独立止血"] --> WB["B 适配与ACI"]
  WB --> WC1["C1 视觉与契约"]
  WC1 --> WC2["C2 护栏与体验"]
  WC2 --> WD["D 薄桩与收口"]
```

| 波次 | 切片 Slug | 前置依赖（`depends_on`） | 认领总控条款 | 核心交付范围 |
| --- | --- | --- | --- | --- |
| Wave A | `nextgen-wave-a-stability-fixes` | `[]` | `C1` | 零返工独立止血：R4 `P0-1`/`P0-2`/`P1-1`/`P1-3`（直抽 `toml-lite.mjs (new)`）/`P1-4`/`P1-9`/`P1-10` + 4 处实证 Bug + Tier 1 防 60 分钟挂起物理防线（`.env*` 过滤、4 处实盘无条件 `os.tmpdir()` 治理、S1–S2 分片追踪）+ 增补 ① `verify-injections.mjs` 671 条逐字注入棘轮与同 PR 注销规则 |
| Wave B | `nextgen-wave-b-adapter-aci-core` | `[nextgen-wave-a-stability-fixes]` | `C2`, `C3` | 单源 `resolveRepoAdapter()`（含收窄 `protocol.mjs:111`、复用 `profile.mjs` 入口双读、`5A` 不压 `AGENTS.md`、子目录单向收紧、`baseRefOid` 锁、`authority`、`external:<PREFIX>`、`CODEOWNERS`、`scopes[]`、i18n、`overlay.mjs` 接线、根治 `P1-2`/`P1-11`）+ `ledger` `schemaVersion: 1` 与 `protocol.mjs` 单源归一化 4 处 manifest + `CommandSpec`+`emitBlock()` 底座（迁 `flow.mjs`+`review-pack.mjs` 并同步适配 `cli-parity`/`subcommand-parity`）+ `cli-envelope.mjs` + `briefSnippet`/3 行 `Handoff Card`/`git-reconstructed` + 3->1 `session-orient.mjs`（根治 `P1-6`/`P1-7`）+ 路径驱动 `triage`（根治 `P1-8`）+ `ci-manifest-parser.mjs` + 2 域状态/`defectKey`/`claimEpoch`/`BASE DRIFT`/`session-topics` + 三生命周期分离（含 `doc-templates.mjs`/`docs.mjs`/`doc-plan-clarify.mjs`/`pending-decisions.mjs` 停写 `plan_mode:`）与多人异步认领内核 |
| Wave C1 | `nextgen-wave-c1-visual-debloat-contracts` | `[nextgen-wave-a-stability-fixes, nextgen-wave-b-adapter-aci-core]` | `C4` | Visual 翻转 `VisualViewModel v1`（`<=5` 文件/`<=1,800L`，根治 `P1-5`，取消 HTML 入库与 `BLOCKED_ARCHITECTURE_MAP_DRIFT`，清零全仓调用方）+ 砍 5 类官僚正则与空壳测试生成（迁保 `PLACEHOLDER_TEXT_RE` 等非正则导出与 `preflight-kernel-parity.mjs:58`）+ 迁 `worktree-deps.mjs` 至 `kit/skills/lib/`（对齐全量直接调用方与 `cli-parity.mjs:47`）+ `preflight-kernel-parity.mjs` 结构防腐门禁（`Plumbing->Porcelain=0`/扇出/反伪拆分）、`git-fast===git-cli`、复用 `toml-lite.mjs`、行级薄兜底 `static-gates-lexer.mjs` + 迁完剩余全部 CLI（全覆 12 `ENTRY_SPECS` + `scripts/handoff.mjs` + 6 `SUBCOMMAND_META` 含 `iterate.mjs`）并收口 75 存量码 |
| Wave C2 | `nextgen-wave-c2-ergonomics-guard-handoff` | `[nextgen-wave-a-stability-fixes, nextgen-wave-b-adapter-aci-core, nextgen-wave-c1-visual-debloat-contracts]` | `C5` | 前移落盘薄路由 `templates/pf-run.mjs (new)`（含零宿主 `guard` 与 vendored 转发）+ 精确 `.githooks/pre-commit`（经 `scripts/lib/equip-bootstrap.mjs:578` `installGitHooks` + `scripts/equip.mjs` 装配，遇 `.husky` 严格 `preserve`）+ 自包含 `kit/skills/lib/snapshot-zip.mjs (new)` 供 `flow-adopt-dirty.mjs (new)` 与 `scripts/backup.mjs` 单向共用 + 幂等 `flow ship`/`--with-orient`/`--adopt-dirty`/`--use-current-workspace` 双态领养/低风险分支直通/`worktreeEnv` + 原生委托/显式 `surfaces`/条件双镜头/精细停滞熔断 + `flow start --delivery plan-only`/`flow start --issue N --with-orient`/PR 授权审计块/决策表 `kind` 列 |
| Wave D | `nextgen-wave-d-thin-runtime-telemetry-ci` | `[nextgen-wave-a-stability-fixes, nextgen-wave-b-adapter-aci-core, nextgen-wave-c1-visual-debloat-contracts, nextgen-wave-c2-ergonomics-guard-handoff]` | `C6`, `C7`, `C8` | 升级 Wave C2 `pf-run.mjs` 支持 3 级外部锁版本运行时（外部目标仓默认 `thin-runtime` ~150–300L，本仓自举锁定 `vendored` 镜像，保留 `--vendor` 兜底）+ 多语 `import-graph` `SCC=0` 守卫 + `govern-retro` 提案与 `rejected-findings.json` + GitLab/通用 CI + 白名单 `preferences.md` + `release-prep` 适配 + 离线 Eval（入入口可达链防孤儿）+ 迁 `auditSkillDocsAndNextSteps` 入 `preflight-command-spec.mjs (new)` 后整文件删 `cli-parity.mjs`/`subcommand-parity.mjs`（同步 9 份 `fixtures-*.mjs` 与 `preflight-suite.mjs`）+ v0/v1/v2 兼容金丝雀/跨层契约矩阵/~25–40 条语义级故障测试淘汰 671 逐字注入（同步 `check.yml:125-175`/`preflight-suite.mjs:301-303`/`CONTRIBUTING.md:127`）+ 面向人文档零宿主名协同配方 + 文档全对齐；全部合入后由总控 PRD 开展 Round 5 三仓盲测验收 `C8` |

### 明确有意识的契约迁移声明（零隐藏变更）

本演进包含 11 项明确、受控的既有行为契约迁移，须在对应切片同步更新文档、参考判据与回归夹具：

1. **取消入库 `docs/architecture-map.html` 与 `BLOCKED_ARCHITECTURE_MAP_DRIFT`（Wave C1 · 决策 `2A`）**：不再向目标仓提交派生 HTML，同步清理 `.gitattributes`、`AGENTS.md`、`survey`/`review`/`equip-bootstrap` 与 3 份 `SKILL.md` 及核心流转调用方，统一按需仓外渲染 `VisualViewModel v1`。
2. **机读配置迁入 `.project-forge/adapter.json (new)` 且不强压 `AGENTS.md`（Wave B · 决策 `5A`）**：`repo-adapter.mjs (new)` 复用 `profile.mjs` 在入口层保持旧 `AGENTS.md` 双读兼容，下游零遗留分支；同步收窄 `scripts/lib/protocol.mjs:111` `LEGACY_PATH_SPECS` 仅匹配旧版清单文件而不误杀 `.project-forge` 目录；`AGENTS.md` 正文不强行硬压。
3. **外部目标仓默认切为薄发现桩 + 外部锁版本运行时，本仓自举锁定 `vendored`（Wave D · 决策 `1A`）**：外部仓默认落盘薄 `SKILL.md` 桩与 Wave C2 已创建的 `pf-run.mjs`（保留 `--vendor`）；当目标仓包含 `kit/skills/`（本仓自举）时锁定 `vendored` 镜像，保 `equip.mjs . --check` 与 `preflight-suite.mjs:582` 绿灯。
4. **单人无并发冲突低风险 Case 1–2 免强制新 Worktree 与仅镜头 A（Wave C2 · 决策 `3A`）**：无兄弟 worktree 冲突且未碰 `high-risk`/`CODEOWNERS`/公开契约的 Case 1–2 允许隔离特性分支直通并走镜头 A；Case >= 3 或高风险维持全量 Worktree 与独立双镜头盲审。
5. **原生工具优先委托与统一 `max-file-lines`（Wave C2）**：存在原生 linter/typecheck/arch-test 时由 `edit-gate`/`govern-audit` 优先委托，自研词法退为行级 AI 高发面薄兜底；三处 `max-file-lines` 统一口径（含 Rust 扣除与 `none`）。
6. **移除官僚正则与空壳生成（Wave C1）**：移除 `issue-quality.mjs` 5 段正则与 `flow-sandbox.mjs:376-420` 工单合成器、移除 `doc-substantive.mjs` 反引号/驼峰计数（妥善保留/迁移 `PLACEHOLDER_TEXT_RE` 等非正则导出并同步 `preflight-kernel-parity.mjs:58`）、移除 `flow-sandbox.mjs:748-755` Case 3 事后补 Todo、`intake-triage.mjs` 相似度降级为提示、移除 `dev-iterate` 空壳存在性测试生成。
7. **`doc-plan.mjs audit` 在 `applicable: false` 时返回退出码 `0`（Wave A）**：无受管规划文档的非规划路径不再返回退出码 `1`，明示 `applicable: false`。
8. **`triage-rules` 路径/契约优先取代散文关键词升档（Wave B）**：显式文件路径、契约标志与 `adapter.json` 优先判定档位与门型，消除纯文档描述触发 Case 4 误升。
9. **三生命周期分离、停写 `plan_mode:` 与受影响生产/夹具清单（Wave B / Wave C2）**：新模板停写无运行效力的 `plan_mode:`（绝不把 `plan-only` 或授权写入 Frontmatter），同步改造 `kit/skills/lib/doc-templates.mjs:344,382,433`、`kit/skills/lib/docs.mjs:29-31`、`kit/skills/lib/doc-plan-clarify.mjs:346`、`kit/skills/lib/pending-decisions.mjs:44,91`、`scripts/dev/fixtures-plan-wave.mjs:30,46,127-144,290-297`、`scripts/dev/fixtures-repo-alignment.mjs:99-100` 与 `scripts/dev/injections-data-plan-wave.mjs:16-25`；`doc-plan approve` 只管单文档，`flow start --delivery plan-only` 为唯一交付声明入口；单 Issue 与多切片 `plan-only` PR 一律 `Part of #N` 绝不关单；严禁引入伪安全 `tty`/`isTTY` 豁免。
10. **单一零宿主 `pf-run.mjs guard` + 精确 `.githooks/pre-commit`（Wave C2）**：绝不内建多宿主 Hook 方言表，由单一零宿主原语经 `scripts/lib/equip-bootstrap.mjs:578` `installGitHooks` 驱动本地 `pre-commit`/`pre-push` 与 CI。
11. **671 条逐字注入棘轮换轨与删除事后警察脚本（Wave A / Wave C1 / Wave D）**：Wave A 对 `verify-injections.mjs` 施加实盘 `671` 条逐字替换数量棘轮并允许重构同 PR 注销旧条目；Wave C1 完成全部 12 `ENTRY_SPECS` + `scripts/handoff.mjs` + 6 `SUBCOMMAND_META` 向 `CommandSpec` 迁移；Wave D 将 `auditSkillDocsAndNextSteps` 迁入基于 `CommandSpec` 的 `preflight-command-spec.mjs (new)` 后整文件删除 `scripts/dev/cli-parity.mjs`（661L）与 `scripts/dev/subcommand-parity.mjs`（244L），并将 671 条逐字注入收敛为 ~25–40 条语义级故障测试（同步 `.github/workflows/check.yml:125-175`、`preflight-suite.mjs:301-303`、`AGENTS.md`、`CONTRIBUTING.md:127`）。

### 明确不做（Non-Goals）

- **不引入任何第三方依赖**：`scripts/` 与 `kit/` 严格限定 Node 18+ `node:*` 内置模块。
- **不构建常驻 Daemon、SQLite、MCP 重壳、多宿主 Hook 方言表或硬编码模型名册**：产品层及面向人协作文档严格保持零特定厂商 AI 宿主名硬绑定（决策 `4A`）。
- **不强行压缩 `AGENTS.md` 正文篇幅**：人机解耦与 `AGENTS.md` 文本长度治理严格解耦（决策 `5A`）。
- **不把 `plan-only` 交付意图或执行授权写进 Git 文档 Frontmatter**：防止多人认领自锁与历史污染。
- **不改动历史归档禁改区**：不修改 `docs/archive/` 内任何既有文件及 `docs/release-notes/`。

## 三、用户身份与权限

| 身份 | 能做什么 | 不能做什么 | 代码或配置中的载体 |
| --- | --- | --- | --- |
| 主调度 Agent（Coordinator） | 经 `flow next` / `doc-plan next` 拿到 `<=5L` `briefSnippet` 派发子代理（多切片时不灌源码）、等待唤醒 | 直接改业务源码、代提 PR、代合 PR、篡改审查回执、伪造 `owner_account` | `flow.mjs` / `ledger.mjs` / `session-orient.mjs` |
| 实现子代理（Implementer） | `flow orient` 拉单（旧 epoch 永不拦）、在隔离槽/低风险分支/`--use-current-workspace` 改码、经幂等 `flow ship` 验真提审 | 自审自批设计、自合 PR、绕过 `edit-gate` 或 `pf-run.mjs guard`、放宽根级 `adapter.json` | `session-orient.mjs` / `flow-ship.mjs (new)` / `repo-adapter.mjs (new)` |
| 独立评审者（Critic / Reviewer） | 独立 Critique（反核 `kind: business` 决策与原 Issue）或盲审（条件展开镜头 B）、故障注入、绿灯后本人直合 | 审自己起草的文档或代码、绕过 `baseRefOid` 基线策略 | `critique-rounds.mjs` / `review-pack.mjs` / `flow-merge.mjs` |
| 外部贡献者 PR（Untrusted PR） | 提交业务变更供只读隔离扫描 | 通过改动 `.project-forge/**` 放宽门禁或 `authority.allowSingleSession` 或注入恶意 hooks/overlays | `review-pack.mjs` / `repo-adapter.mjs (new)` `baseRefOid` 策略锁 |
| 人类维护者（Human） | 审批单向门/停损/弱化门禁（exit 4）、通过 `agent-attested` 或 `platform-oob` 签发 `authGrant`、审核 `retro` 产出的 `adapter.json` PR、确认 `cleanup` 与发版 | 不允许引入伪安全 `tty` 豁免，不允许未入库本机 `signals.jsonl` 私改团队门禁 | `doc-approval.mjs` / `authGrant` / `cleanup --confirm` / `govern-retro.mjs` |

## 四、关键业务流程

### 弱稳强松控制面与跨时区异步认领主闭环

1. **首日企业零迁移接入**：`scripts/survey.mjs` 探测生态与原生工具并生成 `.project-forge/adapter.json (new)` 草案 -> `scripts/equip.mjs` 对外部目标仓默认落盘薄发现桩 + `pf-run.mjs`（空气隔离仓传 `--vendor`，本仓自举保持 `vendored`）+ 经 `equip-bootstrap.mjs:578` 安装 `.githooks/pre-commit`（遇 `.husky` 严格 `preserve`）+ `.githooks/pre-push` -> 按 `governanceTier: observe -> ratchet -> strict` 渐进接管，本地与 GitHub/GitLab/通用 CI 共享同一 `adapter.json`。
2. **三生命周期分离的规划与 Plan-Only / 前置授权双通道**：
   - `doc-plan approve` 只管单文档审批（交互态缺人工凭证直接报 `BLOCKED_HUMAN_APPROVAL_REQUIRED` exit 4 且禁发绕过 `Next:`）；`owner_account` 不可由 CLI 传入并纳入 `computeOwnerHeaderHash` 防篡改。
   - **Plan-Only 停靠交付**：通过唯一声明入口 `flow start --delivery plan-only` 在任务账本记 `deliveryKind: 'plan-only'`，对 `git diff base..HEAD` 100% 变更文件核验受管目录净度与逐份 `audit + approved + Critique SHA`；`evaluateIssueCloseGuard` 首行短路保证单 Issue 与多切片一律输出 `Part of #N` 绝不误关单，PR 合入后账本终结、文档不提前归档。
   - **前置授权 `autonomous` 直通**：凭仓外 `authGrant`（受 `adapter.json: authority` 天花板与 `baseRefOid` 约束，PR 顶部附不可抑制授权审计块）直通实施与盲审合入，仍硬守 3 轮停损、门禁弱化、删分支/工作树与 `kind: business` 决策四条物理红线。
3. **跨时区多人异步认领与原生 Swarm 协同**：同事执行统一前门 `flow start --issue N [--slice <key>] --with-orient`（`flow claim --issue` 为极薄别名）：`readPlanDocsFromGitRef` 直读远端基线 Git Tree -> 探测未合规划 PR（`BLOCKED_OPEN_PLAN_PR`）-> 按 `sliceKeyOf`（`task_id -> slug -> issue-N`）验 `depends_on` 与 `planned_at = merge-base` 三档漂移 -> **先抢远端 CAS**（`afterOid` 精准分流真竞态与服务端拒收；Step 5 失败精准 CAS 补偿防僵尸锁）-> 建槽或以 `--use-current-workspace` 领养宿主工作区并输出 `orient` 信封。
4. **低风险直通 vs 高风险升阶 + 遥测闭环**：单人无冲突低风险 Case 1–2 分支直通 + 改码 + 幂等 `flow ship`（2–3 步）+ 镜头 A（误改脏主仓用 `--adopt-dirty` + 自包含 `snapshot-zip.mjs (new)` 原子自救）；高风险/Case >= 3 展开全量 Worktree（`worktreeEnv`）与同一次盲审内镜头 B；连续 2 轮同指纹无收敛触发精细停滞熔断；`telemetry/` 经 `govern-retro.mjs` 压缩为建议入库的 `adapter.json` Diff 提案；Visual 按需仓外渲染只读 `VisualViewModel v1`。

## 五、状态与业务规则

| 对象 | 状态 | 允许的迁移 | 迁移的触发条件 |
| --- | --- | --- | --- |
| 三生命周期边界 | 文档 Frontmatter（客观成熟态） / 账本 `deliveryKind`（单次 PR 意图） / 仓外 `authGrant`+`adapter.json: authority`（执行授权） | 三者严格隔离：Frontmatter 永不写 `plan-only` 或授权；PR 合并后 `deliveryKind` 随账本终结 | `doc-plan approve` 仅推进文档成熟态；`flow start --delivery plan-only` 写入账本交付意图；授权经 `agent-attested` 或 `platform-oob` 落仓外 `state/` |
| `VisualViewModel v1` 节点态 | `draft -> confirmed -> approved -> implementing -> in_review -> merged`（`stale` 仅限未批准规划态） | 严格单调优先级，绝不被 `finalize` 写入的 Todo `done` 提前标 `merged` | 实时聚合 Git 合入态 + 账本 + 文档 Frontmatter |
| 企业适配优先级与安全锁 | `<subdir>/.project-forge/adapter.json > root scopes[] > root adapter.json > sniffed` | 仅允许单向收紧；外部 PR 锁 `baseRefOid` 基线（含 `authority.allowSingleSession` 默认 `false`） | 越权放宽即报 `BLOCKED_ADAPTER_PRIVILEGE_RELAXATION`（exit 3） |
| 跨时区认领与双层并发围栏 | 远端 CAS `refs/pf/claims/<sliceKey>` + 本地 `claimEpoch` | `flow start` 先抢远端 CAS 再建槽（Step 5 失败精准回滚）；`orient` 永不拦截旧 `claimEpoch` | `afterOid` 区分 `BLOCKED_ISSUE_ALREADY_CLAIMED` 与 `WARN_GIT_CLAIM_REF_UNSUPPORTED`；`flow next` 零 spawn `<= 300ms` |
| 停滞熔断器 | `active -> stagnated (2 rounds) -> reset (max 1) / waiting_human (3 rounds)` | 同 `(gateId \| primaryFile \| normalizedErrorSig)` 且错误数未降/`diffSha` 无推进满 2 轮熔断 | `--reset-stagnation --hypothesis` 限解封 1 次；3 轮耗尽退 `4` 转人类 |

## 六、复用既有模块

- `kit/skills/lib/path-intent.mjs`、`kit/skills/lib/ecosystem-registry.mjs`、`kit/skills/lib/tool-owned.mjs`、`kit/skills/lib/doc-verify.mjs`、`kit/skills/lib/profile.mjs`：复用为路径否定剥离、生态/夹具判定、受管标记单源、`planned_at` 符号存在性校验（`doc-verify.mjs:89-93`）与旧 `AGENTS.md` 入口双读（遵守 `checkDevProfileParity`）。
- `kit/skills/lib/overlay.mjs`、`kit/skills/lib/workflow-policy.mjs`、`kit/skills/lib/session-orient.mjs`、`kit/skills/lib/doc-approval.mjs`：复用并收敛为路径切片 overlay 注入、单一 `resolveFaultInjectionRequirement`、唯一拉取式投影引擎与 `computeOwnerHeaderHash`（`doc-approval.mjs:87`）防篡改。
- `scripts/lib/equip-bootstrap.mjs`（`installGitHooks`）、`kit/skills/lib/worktree-dep-pool.mjs`、`kit/skills/lib/concurrency-radar.mjs`、`kit/skills/lib/plan-index.mjs`、`kit/skills/lib/doc-slice-graph.mjs`：复用于 Git 钩子安全装配、缓存透传、无冲突直通、Git Tree 直读与切片依赖图。
- `kit/skills/lib/import-graph.mjs`、`kit/skills/lib/feature-map.mjs`、`kit/skills/lib/exit-codes.mjs`、`kit/skills/lib/signals.mjs`、`kit/skills/lib/git-fast.mjs`：复用于多语 `SCC=0`、诚实标环地图、闭集退出码、单一 `defectKey` 与 `git-fast === git-cli` 契约。

## 七、非功能要求

| 维度 | 要求 | 怎么验 |
| --- | --- | --- |
| 零依赖与套件自包含 | 产品层零第三方依赖、零特定厂商 AI 宿主名/方言表；`kit/skills/` 严禁导入外部 `scripts/`（遵守 `preflight-suite.mjs:575-576`） | `node scripts/dev/preflight.mjs` 与 `node scripts/dev/fixtures.mjs` |
| 性能与冷启动 | `flow next <= 300ms`（零外网零 spawn 读本地租约）；`bench.mjs --strict-budget` 零退化；Visual 离线单文件 `< 180KB` | `node scripts/dev/bench.mjs` 与 `readAllLocalGitClaimLeasesFast` 基准 |
| 安全与离线确定性 | 外部运行时缺省绝不联网（返回 `EXIT.FACT`）+ SHA-256；PowerShell 报错零原值回显；`.project-forge/**` 与 `authority` 锁 `baseRefOid`；严禁伪安全 `tty`；`preferences.md` 白名单硬隔离 | 正反安全 fixture 与语义级故障测试 |
| 单文件体积与结构防腐 | 生产 `.mjs` `<= 800L`（纯数据声明表除外）、`SCC = 0`、`Plumbing -> Porcelain = 0`、扇出上限与反伪拆分棘轮 | `node scripts/dev/preflight.mjs` 与 `govern-audit.mjs audit .` |

## 八、验收标准

<!-- criteria:start -->
- [ ] C1: Wave A 零返工止血与防漂移解铐闭环：Round 4 `P0-1`、`P0-2`（经 `static-gates.mjs:detectGateWeakening` 联动 `review-locks.mjs:649-656`）、`P1-1`、`P1-3`（直抽 `kit/skills/lib/toml-lite.mjs (new)`）、`P1-4`、`P1-9`、`P1-10` 与 4 处源码实证 Bug（`session-orient.mjs:47`、`review-pack.mjs:510`、`profile.mjs:666`、`flow-lifecycle-hooks.mjs:643-661`）全部根治；Tier 1 防 60 分钟挂起物理防线（探索过滤 `.env*`/凭据、实盘 4 处无条件 `os.tmpdir()` 治理、`session-state.mjs` S1–S2 分片追踪）落地；`scripts/dev/verify-injections.mjs` 施加实盘 `671` 条逐字替换注入数量棘轮并确立同 PR 换轨注销规则，全套仓库门禁绿灯。
- [ ] C2: Wave B 单源企业适配层 `kit/skills/lib/repo-adapter.mjs (new)` 与 Schema 归一化落地：收窄 `scripts/lib/protocol.mjs:111` `LEGACY_PATH_SPECS`（仅匹配旧版清单文件不误杀 `.project-forge` 目录）；`resolveRepoAdapter()` 复用 `profile.mjs`（守 `checkDevProfileParity`）支持 `.project-forge/adapter.json (new)`（含 `authority.allowSingleSession: false`）、子目录单向收紧（`BLOCKED_ADAPTER_PRIVILEGE_RELAXATION`）、入口双读旧 `AGENTS.md` 且下游零 `if (legacy)` 分支（不强压正文）、`.project-forge/**` 外部 PR `baseRefOid` 基线锁、`external:<PREFIX>` 零 API 工单、`CODEOWNERS`、`scopes[]`、`observe|ratchet|strict`、`locale`、`overlay.mjs` 接入 `session-orient.mjs`、根治 R4 `P1-2`/`P1-11`；`ledger.mjs` 补 `schemaVersion: 1` 且 4 处 `manifest.schemaVersion` 在 `scripts/lib/protocol.mjs` 单口归一化（零环依赖）。
- [ ] C3: Wave B ACI 防呆表面、单源 `CommandSpec`、Swarm 锚点与三生命周期异步认领闭环落地：`cli-envelope.mjs (new)`（双胞胎输出、头置计数/ID、尾置 OS 转义唯一 `Next:`、等待/终态禁发、PowerShell 零回显诊断、`--input-file`/`--input -`、排他原子写）与 `command-spec.mjs (new)` + 闭集 `emitBlock()` 底座落地（先迁 `flow.mjs` + `review-pack.mjs` 并同步适配 `cli-parity.mjs`/`subcommand-parity.mjs` 保 `preflight-suite.mjs:777-778` 绿灯，全仓禁新增未入册 `BLOCKED_*` 与新暗参数）；三套交接器归一 `session-orient.mjs`（薄转发留兼容导出，增 `<=5L` 无状态 `briefSnippet`、3 行 P2P `Handoff Card`、多切片只吐锚点、`git-reconstructed` 水合，根治 `P1-6`/`P1-7`）；路径驱动 `triage`（根治 `P1-8`）；单源 `ci-manifest-parser.mjs (new)`、2 域状态、单一 `defectKey`、零摩擦 `claimEpoch`、`behind > 0` `BASE DRIFT`、分支绑定 `session-topics.mjs` 与 1/8 `omittedItemIds`；三生命周期分离（Frontmatter 永不写 `plan-only`/授权、`owner_account` 禁 CLI 传入并入 `doc-approval.mjs:87` `computeOwnerHeaderHash`、停写 `plan_mode:` 并同步 `doc-templates.mjs`/`docs.mjs`/`doc-plan-clarify.mjs`/`pending-decisions.mjs`/`fixtures-plan-wave.mjs`/`fixtures-repo-alignment.mjs`/`injections-data-plan-wave.mjs`；账本 `deliveryKind` 与 `evaluateIssueCloseGuard` 首行短路确保单/多切片 Plan-Only 一律 `Part of #N`；严禁引入伪 `tty`，诚实 `agent-attested`/`platform-oob` 与 `BLOCKED_HUMAN_APPROVAL_REQUIRED` exit 4；修正 `sliceKeyOf`、`readPlanDocsFromGitRef`、`BLOCKED_OPEN_PLAN_PR`、`afterOid`、Step 5 CAS 回滚、`readAllLocalGitClaimLeasesFast <= 300ms`、`planned_at = merge-base` 3 档漂移与 `doc-verify.mjs:89-93` 符号复用、修 `flow-merge-claim.mjs:468`）。
- [ ] C4: Wave C1 Visual 翻转、官僚正则清退、`worktree-deps` 迁移、结构防腐与全仓 12+1 CLI 收口落地：Visual 层由 17 文件 / 8,601L 压降至 `<= 5` 文件 / `<= 1,800L`（`VisualViewModel v1` 2+1 视图、根治 `P1-5`），彻底取消 `docs/architecture-map.html` 入库与 `BLOCKED_ARCHITECTURE_MAP_DRIFT`（清净全仓生产/模板/文档/技能调用方）；砍 5 类官僚正则与 `dev-iterate` 空壳测试生成（迁保 `PLACEHOLDER_TEXT_RE` 等非正则导出与 `preflight-kernel-parity.mjs:58`）并打通 `run -> cycle`；迁 `worktree-deps.mjs` 入 `kit/skills/lib/`（对齐全部直接调用方与 `cli-parity.mjs:47`）；`preflight-kernel-parity.mjs` 开闸 `Plumbing -> Porcelain = 0`、扇出与反 `-helpers/-ops/-state` 伪拆分棘轮（纯数据表豁免 800L）、`git-fast === git-cli`、复用 Wave A `toml-lite.mjs` 与行级薄兜底 `static-gates-lexer.mjs`；剩余全部 10 套 `ENTRY_SPECS`（含 `iterate.mjs`）+ `scripts/handoff.mjs` 全迁 `CommandSpec` 且收口全部 75 个存量未入册 `BLOCKED_*`。
- [ ] C5: Wave C2 薄路由 `pf-run.mjs`+零宿主 `guard`、自包含快照、强模型直通、双态领养与 Plan-Only 统一前门落地：前移落盘 `templates/pf-run.mjs (new)`（含零宿主 `guard --stage pre-write|pre-commit|pre-push|stop-check` 与 vendored 转发）+ 精确 `.githooks/pre-commit`（经 `scripts/lib/equip-bootstrap.mjs:578` `installGitHooks` + `scripts/equip.mjs` 装配，明文放行合法场景且遇 `.husky` 严格 `preserve`）；下沉自包含 `kit/skills/lib/snapshot-zip.mjs (new)` 供 `flow-adopt-dirty.mjs (new)` 与 `scripts/backup.mjs` 单向共用（守 `preflight-suite.mjs:575-576`）；上线幂等 `flow ship`、`flow start --with-orient`、`flow start --adopt-dirty`（快照+SHA-256）、`flow start --use-current-workspace` 双态领养（`host-worktree` vs `isolated-clone`）、低风险 Case 1–2 分支直通（往返 `<= 3` 步）与 `worktreeEnv`；原生 checker 优先委托与统一 `max-file-lines`；显式 `surfaces`（`unit` + `--surface-blocked-reason`）；同一次盲审条件双镜头、同 `HEAD` 免多余 `mechanicalPackSeen`、`one-way` 单源、精细 2 轮停滞熔断与 3 轮 exit 4；上线 `flow start --delivery plan-only`（全 diff 100% 净度+逐份审核）、`flow start --issue N --with-orient` 统一前门（`flow claim --issue` 极薄别名）、PR 顶部不可抑制授权审计块、决策表 `kind: business | technical` 列与 Critic 反核。
- [ ] C6: Wave D 外部运行时解耦与自举分轨落地：升级 Wave C2 的 `pf-run.mjs` 支持 3 级锁版本外部运行时（`vendored -> PF_RUNTIME_DIR -> 全局锁版本缓存` + SHA-256，缺省不联网返 `EXIT.FACT (3)`）；外部目标仓默认 `thin-runtime`（~150–300L 侵入，保留 `--vendor` 兜底，内核 `kit/skills/` 压至 `~87K–88K` 行）；本仓自举（存在 `kit/skills/`）锁定 `vendored` 镜像保 `equip.mjs . --check` 与 `preflight-suite.mjs:582` 全绿；`equip-ci`、`.githooks/pre-commit`、`.githooks/pre-push`、`.gitattributes` 对齐并通过 `e2e-zip-harness.mjs` 双模式验真。
- [ ] C7: Wave D 多语 `SCC=0`、遥测提案、多 CI、删事后警察、语义故障矩阵与文档配方落地：`import-graph.mjs` 新增多语 `SCC=0` 守卫；`govern-retro.mjs` 压缩 `Churn`/`PingPong`/`ToolRepeats` 仅产出建议入库的 `adapter.json` 手术级 Diff 提案与 `rejected-findings.json`；补齐 GitLab/通用 CI 模板、白名单硬隔离 `~/.project-forge/preferences.md`、`release-prep` 适配 `docs.releaseNotes` 及入可达链（零孤儿）的 `scripts/dev/eval-routing-refusal.mjs (new)`；先将 `auditSkillDocsAndNextSteps` 迁入 `scripts/dev/preflight-command-spec.mjs (new)` 后整文件删除 `scripts/dev/cli-parity.mjs`（661L）与 `scripts/dev/subcommand-parity.mjs`（244L，同步 `preflight-suite.mjs` 与全部 9 份导入 `fixtures-*.mjs`），落 v0/v1/v2 历史 Schema 兼容金丝雀矩阵、跨层一致性契约矩阵（`orient === reviewPack`、`survey === review === govern`）及 ~25–40 条语义级故障测试淘汰 671 条逐字注入（同步 `.github/workflows/check.yml:125-175`、`preflight-suite.mjs:301-303`、`AGENTS.md`、`CONTRIBUTING.md:127`）；在面向人协作文档补充「原生 Swarm / Agent Teams 与个人 `pf-run.mjs guard` 协同配方」（严禁出现特定厂商 AI 宿主名）；全对齐 `docs/TDD.md`/`AGENTS.md`/`README.md`/`README.en.md` 且全套仓库门禁全绿。
- [ ] C8: 全切片（Wave A -> B -> C1 -> C2 -> D）合入主干后，由总控 PRD 收口触发基于清洁导出包的 Round 5 三仓端到端盲测并导出会话转录核验（不阻塞 Wave D 自身合入前 Todo 勾选，Wave D 合入前先以分支真包 E2E 验真前置条件）：Round 4 2 P0 + 11 P1 与 4 处源码 Bug 清零（0 项复现），零次因 `.env*`/`os.tmpdir()` 挂起，外部目标仓默认侵入 `~150–300L`，低风险 Case 1–2 往返 `<= 3` 步，`flow next <= 300ms`，Visual 零状态失真与零 HTML 漂移阻断，外部 PR 篡改 `.project-forge/adapter.json (new)` 100% 由 `baseRefOid` 锁拦截，单/多切片 Plan-Only PR 零误关单。
<!-- criteria:end -->

## 九、待拍板问题

- 已定：v2 蓝图全部 5 项架构取舍（`1A`–`5A`）、三大零漂移范式裁决、10+2 项防漂移/三生命周期异步认领增补、Critic R1 全部 12 blocker + 8 major 治本修订（含 Wave C -> C1/C2 拆解）以及本次走前置授权 `autonomous` 通道均已定案，无遗留待拍板项。

## 十、成功度量

| 度量 | 现状基线（`040e4f8c`） | 目标 | 怎么采集 | 什么时候看 |
| --- | --- | --- | --- | --- |
| 外部目标仓默认侵入工具源码量 | 195 文件 / 96,515 行 | `~150–300` 行（`-99.7%`）；本仓自举保 `vendored` | `e2e-zip-harness.mjs` 双模式统计 | Wave D 交付后 |
| `kit/skills/` 内核总行数 | 96,515 行 | `~87,000–88,000` 行 | Node 生产文件行数统计 | Wave D 交付后 |
| Visual 层文件数与行数 | 17 文件 / 8,601 行 | `<= 5` 文件 / `<= 1,800` 行，核心 0 import | `preflight.mjs` 与行数统计 | Wave C1 交付后 |
| `scripts/dev/` 逐字注入与事后警察 | **671** 条逐字注入 + 905L 警察脚本 | `0` 警察脚本 + ~25–40 条语义故障测试（维护税 `-60%+`） | `scripts/dev/` 行数与测试矩阵 | Wave D 交付后 |
| 低风险 Case 1–2 往返 / `flow next` 耗时 | 10–15 步 / 含子进程开销 | `<= 3` 步 / `<= 300ms`（零 spawn） | `bench.mjs` 与 E2E 夹具 | Wave B/C2 交付后 |
| Round 4 缺陷复现率与挂起数 | 2 P0 + 11 P1 + 4 Bug / 2 次挂起 | `0` 复现 / `0` 挂起 / `0` Plan-Only 误关单 | 总控合入后 Round 5 三仓盲测转录 | 全切片合入后 |

- **如果目标没达到**：对应波次阻断合入，定位退化源头修至达标，不放宽验收阈值。

## 十一、门型与回滚路径

- **门型判定**：`two-way`（全量改造均在仓库脚本、模板与内置技能内按五波次线性推进，且保留 `--vendor` 与 `AGENTS.md` 入口双读兼容；因全波次触及 `high-risk` 路径，每波次须独立盲审 + 故障注入 + 全套门禁）。
- **回滚路径**：按 `Wave A -> Wave B -> Wave C1 -> Wave C2 -> Wave D` 独立 PR 逐波合并；任一波次引入回归时通过 `git revert <merge-sha>` 反向提交并重跑 `node scripts/equip.mjs .` 与 `node scripts/compose-agents.mjs .`。

## 十二、依赖与前置条件

| 依赖 | 类型 | 就绪状态 | 没有它会怎样 |
| --- | --- | --- | --- |
| 独立 Plan Critic 对本 PRD 及 5 切片复审通过 | 流程门禁 | 待复审（Round 2） | 按 Case 4 红线不得 `approve` 或编码 |
| 线性五切片拓扑 `Wave A -> Wave B -> Wave C1 -> Wave C2 -> Wave D` | 内部技术依赖 | 已排定 | 跨波次抢跑会导致 `toml-lite`/`resolveRepoAdapter`/`CommandSpec`/`pf-run.mjs` 未就绪 |
| 总控收口 Round 5 三仓端到端盲测环境 | 验收依赖 | 已就绪 | 未复测前总控 `C8` 不得勾选 `[x]`，仅能如实声明已过单测与分支真包 E2E |

## 十三、风险与开放问题

| 风险 | 可能性 | 影响 | 缓解办法 |
| --- | --- | --- | --- |
| 现有贴顶文件（`>= 750L`）在改动中突破 800 行红线 | 中 | 阻断 `edit-gate` 与 `preflight` | 每切片 SPEC 逐一列出触达的 `>= 750L` 文件与抽离策略，严禁原地堆增 |
| `protocol.mjs:111` 未先收窄导致 `.project-forge/adapter.json (new)` 被误判为旧版残留 | 高 | `survey`/`handoff`/`review` 全面误报 | Wave B 首步收窄 `LEGACY_PATH_SPECS` 并配正反回归断言 |
| 删除 `cli-parity.mjs`/`subcommand-parity.mjs` 或 671 条逐字注入时遗漏直接导入方与 `SKILL.md` 幽灵参数守卫 | 高 | CI / `preflight-suite.mjs` / 9 份夹具失败 | Wave C1 先完成全部 12+1 入口迁 `CommandSpec`，Wave D 先迁 `auditSkillDocsAndNextSteps` 入 `preflight-command-spec.mjs (new)` 并同步 9 份夹具与 `check.yml` |
| 远端 Git 服务器拒收自定义 `refs/pf/claims/*` 或浅克隆缺失 `planned_at` 历史 | 中 | 跨人认领阻塞或漂移误判 | `afterOid` 精准降级 `WARN_GIT_CLAIM_REF_UNSUPPORTED`、浅克隆降级 `WARN_PLAN_DRIFT_UNREACHABLE` |

## 澄清与补充记录

- 已确认（用户拍板 `1A`–`5A` 与零漂移范式定稿）：全面采纳 v2 蓝图 5 项取舍、`paradigm-and-zero-drift-verdict.md` 10+2 项零返工增补，以及本次走前置授权 `autonomous` 通道。
- 已确认（Critic R1 退回全量闭环修订）：校准逐字注入基线 `602 -> 671`；将原 Wave C 拆分为线性 `Wave C1 -> Wave C2`（共 5 切片）解决范围过载与 `pf-run.mjs` 前置倒置；补齐 12 `ENTRY_SPECS` + `scripts/handoff.mjs` + `iterate.mjs` + `auditSkillDocsAndNextSteps` 全量 `CommandSpec` 覆盖前提；补全 `plan_mode:` 停写全部 4 生产文件与 3 夹具/注入文件；将 `C8` 明确归口总控合入后盲测消除 Wave D 勾选死锁；明确本仓自举 `vendored` vs 外部目标仓默认 `thin-runtime` 分轨及零厂商宿主名红线。
- 已确认（历史收口）：E13 总控 PRD `261201-architectural-de-entropy-prd.md` 已基于 Round 4 实证勾选 `C6` 并通过 `git mv` 归档至 `docs/archive/prd/261201-architectural-de-entropy-prd.md`。

> 本总控 PRD 走 `1:N` 四态闭环：5 份切片按 `Wave A -> Wave B -> Wave C1 -> Wave C2 -> Wave D` 顺序经独立审查合入主干并追加进度，全部分支交付并完成 Round 5 盲测验真后统一归档至 `docs/archive/prd/`。
