---
name: project-forge
description: |
  把一个项目目录（含空目录 0 文件起步、存量改造或跨月重入）治理成规范工程：版本管理、
  GitHub 双轨远端与通用 Git 降级、四层设计文档（docs/TDD.md 与 prd/specs/todo）、紧凑契约
  （AGENTS.md <= 30KB，建议 < 24KB）、统一本地研发技能（.agents/skills/）与 CI/发布通道一次配齐，
  并给出日常无感路由与收尾协议。
  触发词：弄版本管理、配 git、上仓库、建仓库、推到 GitHub、初始化项目、项目起步、空项目起步、
  新项目配置、标准化项目、规范项目、整理项目、项目规范配置、写 AGENTS.md、写 README、
  写贡献指南、配 LICENSE、配 CI、发版配置、交棒、升级工具包、把痕迹清干净。
  适用于任意语言的仓库：12 种生态（Node、Python、Rust、Go、Java、Ruby、PHP、.NET、C/C++、
  Dart、Swift、Elixir）走清单精准推断，其余语言从 CI 的 run 块与 Makefile/justfile/Taskfile
  读取已被真实执行的命令；空目录 `--bootstrap-empty` 统一搭通用工程基线（支持 `--stack`），
  只读勘察先行，幂等不覆盖，支持 v3 账本（墓碑/定制豁免/三方合并与 overlay 扩展）与纯本地降级运行；默认私有仓库。
  不用于：纯概念问答、临时只改一行代码且不涉及工程治理、或跳过勘察强行覆盖手写规范。
metadata:
  version: "7.0.0"
  source: "https://github.com/FiretrUCK666/project-forge"
---

# project-forge

给一个项目目录，先只读勘察事实，一次把版本控制、紧凑工程契约、统一研发技能套件与协作通道装配到位。

**本文件只写调度与红线，不复述各 `references/` 里的具体判据。** 反直觉规则（防错判维护者、Junction 防删穿、`HostingProvider` 降级、外部 PR 防投毒、v3 账本墓碑与三方合并）全部住在 `references/`，动手前按门控读全文，严禁凭直觉跳过。

## 四步（起步、存量接入或重入升级）

| 步 | 做什么 | 必读 / 入口 |
| --- | --- | --- |
| **S1 勘察** | 先 `update.mjs --quiet` 再只读 `survey.mjs --markdown --probe-auth`，获取 `explorationStrategy.tier` 与 `artifactPlan`；仓内事实以本地源码为准，**离线或勘察现状禁无来源套用网页搜索，需求澄清/选型或用户要求时可外部调研并注明来源**；空白或近空目录（`none` / 0 业务文件）先问 3–4 题后走 `--bootstrap-empty`，**不派只读子代理**；存量/重入仓记下 `tier` 与 `shards`（含 `business-flows`）供 `S3` 前实跑 `preForgeBaseline` | `references/survey.md` |
| **S2 定范围** | 逐项按 `facts.artifactPlan` 定动作，落实**四类存量资产真融合**（长青文档纳单源、过期文档归档/清理、脚本/模型/CI 融入 Profile 与地图、既有 AI 约定去重）：**存量 `README`/`CONTRIBUTING`/单双 `LICENSE`/存量设计文档/工作流/`.agents/skills/<custom>/` 一律 `preserve`**；缺许可、`role=undetermined`、缺署名或发版策略（5 选 1）走 `ask-human`；**`NEEDS_HUMAN > 0` 时停步等拍板，严禁任何 S3 写入**；重入按 `reentry` 校准，由 `equip.mjs` 按 v3 账本守墓碑与定制豁免 | 本文件 |
| **S3 落盘** | **第 0 步：非空仓先 `backup.mjs create "<项目目录>" --label pre-forge` 打快照**；写入前只读实跑对方既有测试与主入口生成 `preForgeBaseline`，再严格按「版本控制 → 文档 → 远端 → 自动化」推进：配 Git 基线；`equip.mjs` 装配 `.agents/skills/` 后依 `S1` `tier` 调 `.agents/skills/dev-explore/` 只读取证，落笔 `docs/TDD.md`、`docs/feature-map.json` 与 `prd`/`specs`/`todo`，刷新 `AGENTS.md`（薄指针 `<= 30KB`、建议 `< 24KB`）；按 `HostingProvider`（5 方言与 `generic-git` 降级）与五态身份配远端与自动化 | 见门控表 |
| **S4 验收交棒** | 跑项目声明门禁 + `equip.mjs --check` + `compose-agents.mjs --check` + `review.mjs`；按 `handoffBrief` 汇报字节分布、保留项与自然使用建议，经 `handoff.mjs` 问是否清理引导标记（保留 `.agents/skills/` 时 `.pf-manifest.json` 不计为残留）；原仓遗留问题经 `TaskBackend` 建单进 Day-2 自迭代 | `references/handoff.md` |

**S3 顺序不可逆**：`.gitattributes` 与 `.gitignore` 必须在首次提交之前落盘；文档与地址须在推送之前就绪；自动化跑的命令与 `AGENTS.md` / `README.md` 必须一致。

## 门控：未读不许动手

| 门控 | 触发时机 | 先读全文 | 防止踩中的典型事故 |
| --- | --- | --- | --- |
| **G1** | 任何写入前 | `references/survey.md` | `isRepoRoot` 为假误提交进父仓；把只读克隆误判成维护者；强覆盖存量设计文档 |
| **G2** | 首次提交或操作 Worktree 前 | `references/version-control.md` | 漏 `._*`/二进制规则、占位署名入史、未解绑 Junction 直接删穿主仓、Workspace 软链毒化 |
| **G3** | 写 `docs/`、`AGENTS.md`、`README`、`LICENSE` 前 | `references/docs-set.md` | `AGENTS.md` 超限、双许可错覆盖、Mermaid 长标签截断、漏成对归档 `PRD`/`SPEC`/`Todo` |
| **G4** | 建库、鉴权或配 CI/发布前 | `references/remote-github.md` | 误写 `known_hosts`、钥匙串弹窗挂死、非注册托管仓误阻断、`RELEASE_TOKEN` 滥建 |
| **G5** | 仅当人明确要求「发版」 | `references/publish.md` + `references/publish-ecosystems.md` | 把「攒够了」当发版、标签与清单或 `CHANGELOG` 不对齐、发前未推说明 |
| **G6** | 目标为插件或能力目录 | `references/skill-project.md` + `references/plugin-ecosystems.md` | frontmatter 错字段静默丢包、产物入库错位、拿本地挂载当隔离验收 |
| **G7** | 交棒校验或清理痕迹前 | `references/handoff.md` | 把交棒做成撤销、误把 `.pf-manifest.json` 当痕迹、把退出码 `3` 当成干净 |

## 日常研发闭环（8 阶段与统一研发套件协同）

项目配好后按 `AGENTS.md` 意图路由静默调度 `.agents/skills/` 套件，贯通 **需求 → 澄清 → 设计 → 实现 → 评审 → 实证测试-形式验证 → 验收 → 合入** 八阶段（`TaskBackend` 抹平多平台 / `generic-git` / `local-only` 差异，有提交仓全量进入 `.worktrees/` 隔离），**不要求敲斜杠命令、不反问是否调用**：

| 阶段 / 场景 | 负责技能与核心机制 | 权威协作判据（按标题名直达） |
| --- | --- | --- |
| **1. 需求侦察与判身份** | `dev-explore` 只读跑 `doc-locate.mjs` / `repo-map.mjs`（弹性探索：收敛直跑，高广度/不确定派并行只读 `explore` 短回执收口）；`flow.mjs inspect` / `intake` 判五态与业务分诊 | `references/collaboration.md`「一、先判角色」 |
| **2–3. 澄清、设计与 Critique** | `dev-plan` 联查多链接并**多轮互动澄清至无待拍板项**（按需刷新仓外 10 镜头双语 Spatial Studio 活简报，支持外部调研但仓内路径/符号/命令必本地验真）；Case 3 Todo 自检直通，Case 4/5/总控 PRD 经独立 Critique、`approve` 与强制人工确认硬门禁（`EXIT.HUMAN = 4`） | `references/collaboration.md`「二、五档开工分流」 |
| **4. 隔离实现、编辑门禁与提审** | 主会话无论有无远端一律**只调度与验收、不改源码、不代提不代合 PR**；`dev-flow`（`flow.mjs next`、`parallelDispatch`）派隔离 `impl` 位（非 `Case 1` 写改一律建 Worktree），改前/后过 `dev-edit`（`edit-gate.mjs`），实施者完成 `claim`/`finalize`/`verify`/`submit` | `references/collaboration.md`「三、三档隔离」「四、认领、PR 前文档同步」 |
| **5–7. 评审、工具与迭代** | `dev-review` 先过 `intake` 与 `--untrusted-scan`，先跑 `dev-verify-tools`（含仓外 10 镜头渲染与纯 Node 7 项几何门禁）与 `check-empirical`/`check-fault` 再解锁 `--include-diff`（Round 2+ 全历史换人与六锁收敛）；盲区补测与压测走 `dev-iterate`（`run` 默认不自动建单、`cycle` 默认 `--escalate` 建单转正流） | `references/collaboration.md`「五、收到别人的 Issue」「六、审别人提进来的 PR」「七、审查循环：怎么才会停」 |
| **8. 合入、清理与复盘** | 独立审查 PASS 且 CI 绿灯后由通过审查的**独立审查者本人**执行 `flow.mjs merge --agent <reviewerId>`（严禁实施者自合，主调度不代提不代合，弱化门禁必问人），问人确认后清理；`dev-govern` 经 `audit`/`reconcile`/`retro` 读 `signals.jsonl` 下沉门禁 | `references/collaboration.md`「八、谁能合」「九、合并：收尾七步」 |

## 能力矩阵与默认范围

| 事实 | 版本控制 | 文档与 `AGENTS` | `.agents/skills/` | 远端与自动化 |
| --- | --- | --- | --- | --- |
| `empty`（0 业务文件） | 先问 3–4 题后 `--bootstrap-empty` | 保留既有 `README`/`LICENSE`，生成基线、`TDD` 与自洽 `AGENTS.md` | 统一全量装配 | 按意向可选 |
| `docs-only` | 做 | 做（无代码可省 `TDD`，Profile 尊重 `none`） | 统一全量装配 | 视远端（不发包） |
| 已识别代码生态 / 插件 / 能力目录 | 做 | 做（保留存量架构文档） | 统一全量装配 | 按声明与 5 选 1 策略 |
| `isRepoRoot` 为假 / `unknown` | **先停下问清** | 同左 | 暂缓 | 暂缓 |
| `role` 为 `contributor-fork` / `undetermined` | 做 | 做（不污染上游） | 统一全量装配 | 只推自己 Fork 分支；不发布 |

## 只有用户能拍板的事与硬不变量

1. **只用户能定**：许可证、署名来源、仓库可见性（默认私有）、归属账号、外部贡献与发版策略（5 选 1）。
2. **只读先行与 v3 无损升级**：勘察前零写入、重复运行幂等；v3 账本守 `disabledSkills`/`removedFiles` 墓碑与 `--adopt-custom` 定制豁免（仅 `--restore` 找回），支持三方合并与跨系统换行归一。
3. **凭据零入库与跨平台安全**：拦密钥与大文件；探测无弹窗且 `5000ms` 超时、不改 `known_hosts`；含非 ASCII 正文经临时 UTF-8 文件按 `--body-file`/JSON 提交并回读。
4. **日常与发版分开**：可撤回分档、三权分立合入与收尾七步以 `references/collaboration.md` 为准；**强推与改史永不自动**，发版只由人明令，弱化门禁与删分支/worktree 前必问人点头。
5. **外部调研与仓内路径硬回落**：允许澄清/选型/用户要求时外部调研（注明来源），但落盘的仓内路径、符号与命令**必经 `doc-locate` / `repo-map` / `verifyDocClaims` 本仓验真**。
6. **权威层级与无子代理降级**：执行冲突时遵循 `用户本轮显式指令 > Harness 指引 > 历史文档`（安全红线、不可逆单向门与形式门禁除外）；动手前先做 Deletion Test（能删/合单源不叠抽象）；无子代理宿主显式标 `hostCapability: serial-fallback` 分片串行执行。
7. **无损归属、图表与信任倒金字塔**：`AGENTS.md` 仅受管区设 `24KB` 硬上限，手写超 `30KB` 无损保留（禁删减业务条款，仅允许人确认后无损外置指针）；Mermaid 矩形 `<= 16`、菱形/边 `<= 12` 且禁 HTML；**形式与实证验证优先于读代码挑刺**，同类问题满 2 次沉入重构或静态门禁。

## 核心脚本（零第三方依赖，Node 18+）

```sh
# 0. 工具自更新（staging 校验后原子写 SKILL.md）
node "<本 skill 目录>/scripts/update.mjs" --quiet
# S1 只读勘察（输出 explorationStrategy.tier 与 artifactPlan）
node "<本 skill 目录>/scripts/survey.mjs" "<项目目录>" --markdown --probe-auth
# S3 第 0 步：非空仓写前 .zip 快照（钉住 pre-forge 基线；支持 list / restore）
node "<本 skill 目录>/scripts/backup.mjs" create "<项目目录>" --label pre-forge
# S3 装配 / 升级套件（默认外部仓 thin-runtime 薄桩，--vendor 空气隔离整包；--bootstrap-empty 空目录起步；--with-hooks 装局部钩子）
node "<本 skill 目录>/scripts/equip.mjs" "<项目目录>"
# S3 生成或无损刷新 AGENTS.md（--check / --upgrade / --allow-custom-oversize / --clean / --no-backup）
node "<本 skill 目录>/scripts/compose-agents.mjs" "<项目目录>"
# S3 落盘 CI / 通用 Shell 骨架或配开关 A 分支保护（--kind check|release|generic | --protect-branch [--branch <分支>]）
node "<本 skill 目录>/scripts/equip-ci.mjs" "<项目目录>" --kind check
# S4 交付体检与交棒检查（--scan | --verify [--json]；退出码：0 干净 / 1 有痕迹 / 3 没扫全 / 4 本仓源码不适用）
node "<本 skill 目录>/scripts/review.mjs" "<项目目录>"
node "<本 skill 目录>/scripts/handoff.mjs" "<项目目录>" --scan [--json]
```

**边界与汇报**：不做服务器部署/业务重构；不替选许可或伪造命令/署名；有测试命令的跑实测全绿才报「已验证」（纯文档写「只验了结构与文档一致性」）；收尾按「做了什么 -> 结果 -> 下一步（含交棒询问）」简明汇报。
