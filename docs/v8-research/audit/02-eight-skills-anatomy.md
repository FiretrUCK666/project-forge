# 本仓全景体检 02：8 个内置技能（`kit/skills/dev-*`）逐一拆解

> **TL;DR（核心结论）**
> 1. **本质不是 8 个独立工具，而是 1 台被切碎的巨型状态机**：`kit/skills/` 共 224 文件 / 99,871 行（其中 8 个技能 67 文件 / 32,005 行，`dev-flow` 一家就占 38%），共享 148 个 `lib/` 模块与 270+ 条 `BLOCKED_*` 阻断码。
> 2. **最致命的硬伤（硬约束 vs 软约束分裂）**：真正机械卡死的只有 Git 钩子、词法静态门禁、HEAD/指纹绑定回执、双阶段故障注入和预览哈希确认；**而多角色隔离（`--agent`/`--reviewer-id`）、人工批准（`--human-approved`）、前置探索与顺序遵守、不裸跑 `git diff/commit` 全靠 CLI 字符串和提示词自觉，单会话 LLM 均可伪造或绕过！**
> 3. **四大重复造轮子**：静态卫生检查在 `dev-edit`/`dev-review`/`dev-govern` 跑三遍；多轮对抗收敛状态机在 `dev-plan`（Critique）和 `dev-review`（6 锁）写了完全平行的两套；`feature-map` 同步拆在 4 个技能里；Case 1–5 路由在 `triage` 和 `promote` 各写一套。
> 4. **严重错位挂载**：超过 1 万行的 `visual/` 视觉引擎被生硬塞在 `dev-plan brief` 和 `dev-verify-tools render`；`release-prep` 被挂在 `dev-govern`；Issue/PR/Milestone CRUD 全塞进 `dev-flow`。
> 5. **可抽离的黄金原子积木**：拆散这 8 个技能后，正好提炼出约 **24 个干净、可独立组合的底层能力原语**，成为 v8 开放能力总线的第一批标准积木。

---

## 1. 规模总览（`kit/skills/`）

| 组件 | 文件数 | 总行数 | 总字节 | `SKILL.md` 大小 | 脚本数 / 行数 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `pf-run.mjs`（三级锁路由） | 1 | 175 | 10,981 | — | 1 / 175 |
| `templates/`（4 文档模板） | 4 | 553 | 26,166 | — | — |
| `dev-explore/` | 4 | 1,169 | 61,341 | 8.4 KB / 62 L | 3 / 1,107 |
| `dev-plan/` | 8 | 3,255 | 200,669 | 10.1 KB / 66 L | 7 / 3,189 |
| `dev-edit/` | 3 | 995 | 63,525 | 8.3 KB / 56 L | 2 / 939 |
| `dev-flow/` | 26 | 12,239 | 684,342 | 11.3 KB / 77 L | 25 / 12,162 |
| `dev-verify-tools/` | 4 | 1,183 | 62,980 | 6.5 KB / 49 L | 3 / 1,134 |
| `dev-review/` | 11 | 6,172 | 336,042 | 10.9 KB / 77 L | 10 / 6,095 |
| `dev-govern/` | 11 | 5,557 | 284,776 | 9.4 KB / 73 L | 10 / 5,484 |
| `dev-iterate/` | 4 | 1,435 | 68,702 | 6.7 KB / 50 L | 3 / 1,385 |
| `lib/`（共享内核 + `visual/`） | 148 | 67,138 | 3,352,407 | — | 148 / 67,138 |
| **总计** | **224** | **99,871** | **5,151,931** | **71.6 KB / 510 L** | **212 / 98,808** |

**统一 5 档退出码契约（`lib/exit-codes.mjs`）**：`0` 通过、`1` 检查/执行失败、`2` 参数错或 Guard 拦截、`3` 前提事实阻断（~175 条 `BLOCKED_*`）、`4` 必须人工裁决（停损/人审/门禁弱化/危险确认）。

---

## 2. 八大技能逐一深拆（硬约束 vs 软漏洞 vs 可抽离积木）

### 技能 1：`dev-explore`（1,169 行 | 2 入口：`doc-locate.mjs`, `repo-map.mjs`）
- **职责与副作用**：只读按行预算切片定位（`doc-locate`）+ 多生态资产盘点（`repo-map`）；仅传 `--write-feature-map`、`--task`、`--topic` 时才写回。
- **JS 硬约束**：自动跳过敏感凭据路径（`.env*`, `*.pem`, `*.key`）；严格按 `--budget-lines` 截断；保留手写 `feature-map` 条目。
- **可绕过的软约束**：LLM 可直接调原生 `read/grep/glob` 绕过 `doc-locate`；分片层级与子代理不重叠无程序强制；只读纪律全靠提示词（除非宿主接了 `pre-write` 钩子）。
- **跨技能耦合**：直接写 `dev-flow` 任务账本（`ledger.explored`）；`--write-feature-map` 与 `dev-verify-tools sync` 重复。
- **可抽离原子积木**：`RepoInventory`、`SymbolIndex`、`DocSliceLocator`、`TopologyInferrer`。

### 技能 2：`dev-plan`（3,255 行 | 19 个子命令集中在 `doc-plan.mjs`）
- **职责与副作用**：`triage`/`next`/`audit`/`critique-scope`/`list`（只读）+ `note`/`brief`/`init`/`slice`/`clarify`/`link`/`critique-{pass,reject,continue,override}`/`authorize`/`approve`/`archive`/`supersede`（写入 `docs/{prd,specs,todo}/`、`auth-grants.json`、`plan-critique-state.json`、`briefs/`、`topics/` 并同步 Issue）。
- **JS 硬约束**：禁 `link --approve` 走单入口；Critique 防自审/同人连审/未改稿拒审/仅 minor 拒审/R2+ 越界/3 轮停损（exit 4）；`auditDoc` 核查 schema、占位符、断链、Mermaid 宽度、孤儿切片；防静默降档（`BLOCKED_TRIAGE_DOWNGRADE`）。
- **可绕过的软约束**：
  - **身份伪造**：`--agent` 与 `--reviewer` 都是普通字符串，单会话 AI 可编造两个名字完成自审；
  - **自签人审**：`--human-approved --reason` 或 `authorize --reason` 无密码学人类签名，AI 可编造实质性理由自批；
  - “先 `dev-explore` 再起草”“逐题问清到零”均无硬校验。
- **跨技能耦合**：直接建 worktree、读写 `dev-flow` 账本；`critique-*` 与 `dev-review` 6 锁实现两套平行多轮对抗机；`archive` 与 `flow finalize` 重复。
- **可抽离原子积木**：`IntentClassifier`、`DocContractValidator`、`MultiRoundAdversarialGate`、`WorkingBriefStore`、`CriteriaLock`。

### 技能 3：`dev-edit`（995 行 | `edit-gate.mjs` 三模式：`pre-edit`/`verify`/`standalone`）
- **职责与副作用**：改前禁改区/复用/并发雷达核对 + 改后词法去噪静态门禁；干净 HEAD 通过时写 `gate-receipt.json`，在 worktree 中还会自动 `reconcileWorktreeDeps`。
- **JS 硬约束（全套件最扎实的一层）**：
  - 词法剥离注释与字面量后精准拦截：`do-not-edit`、过程编号文件名（`issue12`/`wave2`）、无锚点压制注释、无 Issue 的 `HACK`/`TEMP`、履历墓碑与死代码块、注释断链、`>800L` 膨胀与删空行/挤分号作弊（`line-squash-cheat`）、`AGENTS.md` 超 30KB 膨胀、跨语言循环导入（Tarjan SCC）、`arch-rules` 越界、单测反作弊（零断言/纯 Mock 堆砌/`>=1s` 硬睡/非无头 UI）；`--final` 禁跳过。
- **可绕过的软约束**：`--pre-edit` 从未被门禁强制先跑；Deletion Test 与复用检查仅输出提示；`// pf-allow: legacy` 可被敷衍绕过。
- **跨技能耦合**：被 `dev-flow` 与 `dev-verify-tools` 直接导入；规则逻辑与 `dev-review`、`dev-govern` 三处重复。
- **可抽离原子积木**：`CodeLexer`、`HygieneScanner`、`ArchBoundaryChecker`、`TestQualityGate`、`PreEditContextEnricher`、`CleanHeadGateReceipt`。

### 技能 4：`dev-flow`（12,239 行 | 24 个子命令，全套件“上帝技能”）
- **职责与副作用**：集合了身份探测（`inspect`）、状态重锚（`next`/`orient`）、Hook 守卫（`guard`）、沙盒与 Worktree 全周期（`start`/`promote`/`sync`/`batch`/`cleanup`/`abort`）、Issue/PR/Milestone CRUD（`intake`/`issue`/`close`/`milestone`）、交付状态机（`claim`/`finalize`/`verify`/`submit`/`ship`/`rework`/`merge`）。
- **JS 硬约束**：`.githooks/pre-commit` 与 `pre-push` 拦受保护主干和禁改区；防跨仓误操作；禁内环证据偷渡外环；要求 `verifiedHead === finalizedHead === reviewPassedHead === HEAD`；`quick --target` 不可顶替全量；`cleanup` 强制二阶段 `--confirm --preview-hash`；`status` 带事后 `bypassAudit`。
- **可绕过的软约束**：
  - **裸 Git 绕过**：拥有 shell 的 AI 可用 `git commit --no-verify`、`PF_ALLOW_DIRECT_COMMIT=1` 或裸 `git merge` 绕过全部流程；
  - **身份冒充**：`--agent impl-1` 与 `--agent reviewer-1` 仅字符串比对；
  - `guard --stage pre-write` / `stop-check` 仅在宿主主动挂钩时才生效；主控不改代码全靠提示词。
- **跨技能耦合**：几乎导入了其余全部 7 个技能的脚本或状态库，读写 6 个仓外目录。
- **可抽离原子积木**：`WorkspaceGuard`、`WorktreePool`、`TaskLedger & ClaimLease`、`PolicyEngine`、`EvidenceRecorder`、`ForgeBackend`、`StateOrientor`。

### 技能 5：`dev-verify-tools`（1,183 行 | 6 子命令：`sync`/`create`/`run`/`audit`/`clean`/`render`）
- **职责与副作用**：维护 `docs/feature-map.json`、仓外 `scratch/<taskId>/` 临时试制与晋升回滚、免日期过时校验（符号哈希 + 模块树哈希）、以及承载 10 镜头全景图 `render`。
- **JS 硬约束**：损坏 map 或零匹配硬阻断（exit 3）；scratch 路径沙盒防逃逸；晋升失败自动回滚；按 `low/medium/high` 风险执行过时警告/降级/硬阻断。
- **可绕过的软约束**：`create --promote --skip-run` 允许不跑直接登记；`run --refresh-baseline` 可把旧工具盲目洗白；AI 仍可用原生写工具把临时脚本写进业务目录。
- **跨技能耦合**：与 `dev-explore` 重复 `sync`，被 `dev-govern` 调用 `audit`，且错误背负了 1 万行 `lib/visual/` 渲染入口。
- **可抽离原子积木**：`FeatureMapStore`、`DateFreeStalenessDetector`、`ScratchSandboxManager`、`ArchitectureVisualizer`（应独立）。

### 技能 6：`dev-review`（6,172 行 | 5 子命令：`pack`/`check-empirical`/`check-fault`/`record`/`override`）
- **职责与副作用**：管理 `.worktrees/review-<id>`、外部 PR 供应链扫雷、先实证后看 diff、双阶段故障注入、六锁防死循环收敛并双写 PR/Issue 评论。
- **JS 硬约束（全套件最精细的博弈机制）**：
  - 未过实证与故障注入前 `--include-diff` 物理扣留 diff；
  - 真实双阶段故障注入：验证确实改了可执行代码且测试变红，再验证字节级还原干净且测试变绿；
  - 6 锁防死循环：一次性 `--review-token` 绑定 `(round, headSha)`、禁自审、全历史换人、同 HEAD/零返工禁复审、`git range-diff` R2+ 增量范围锁、冻结条款漂移校验、3 轮停损与精细指纹停滞熔断；
  - 外部 PR 命中工作流/钩子/锁文件/门禁弱化硬阻断（`BLOCKED_UNTRUSTED_HAZARD`）。
- **可绕过的软约束**：
  - AI 可以直接在终端敲 `git diff main...HEAD` 绕过 diff 扣留；
  - **`record` 命令自带 `--no-enforce-gates` 后门参数**；
  - `--reviewer-id` 可在同会话内伪造不同字符串。
- **跨技能耦合**：与 `dev-flow` 深度互锁；与 `dev-plan` 重复实现多轮对抗机；与 `dev-edit`/`dev-govern` 重复结构门。
- **可抽离原子积木**：`SupplyChainScanner`、`EmpiricalProofGate`、`TwoPhaseFaultInjector`、`IncrementalDiffScopeLock`、`StagnationAndStopLossBreaker`、`DocCodeParityChecker`。

### 技能 7：`dev-govern`（5,557 行 | 9 子命令：`audit`/`reconcile`/`plan`/`issues`/`record`/`cluster`/`sample`/`retro`/`release-prep`）
- **职责与副作用**：只读 6 类静态体检、文档图谱与 Worktree 垃圾盘点、遥测信号聚类、48h 返工抽样、倒金字塔 3 级复盘下沉（Tier 1 重构 > Tier 2 静态门禁 > Tier 3 带过期时间的 `AGENTS.md` 兜底）、以及多版本发版简报 `release-prep`。
- **JS 硬约束**：默认全只读；禁主干直写 Todo；建单过质量校验；`retro` 默认拒绝自动改写 `AGENTS.md` 并自动清理过期 Tier 3 条目；`.env*` 零字节读取。
- **可绕过的软约束**：“静态发现只是嫌疑人，必须先跑 PoC 复现”“顽固 bug 三次停损”“不改业务源码”全靠提示词。
- **跨技能耦合**：消费全部 7 个技能的 `signals.jsonl`；被 `dev-flow` 钩子调用；硬挂了不相关的 `release-prep`。
- **可抽离原子积木**：`EvergreenDocGraphAuditor`、`TelemetrySignalPipeline`、`TestSuiteInventoryAuditor`、`WorktreeGarbageClassifier`、`ReleaseNotesCollector`。

### 技能 8：`dev-iterate`（1,435 行 | 4 子命令：`plan`/`generate`/`run`/`cycle`）
- **职责与副作用**：交叉比对 `feature-map` + `signals` + git 变更识别测试盲区；输出真实测试蓝图（已硬禁用空壳生成 `hollowGenerationDisabled: true`）；CPU 预算池分片并发跑测试；持久化 4 阶段有界优化循环（`observe -> poc-escalate -> fix-verify -> reflect`）。
- **JS 硬约束**：禁空壳生成、禁主干写入、有界停损（硬上限 10 轮 / 连续 2 轮零进展 / 单向门命中即 exit 4）、按 `defectKey` 去重升级建单。
- **可绕过的软约束**：因 `generate` 只出蓝图，AI 手写测试时无物理阻断阻止它顺手改业务源码或污染 `quick-test`；`cycle` 的 `--progress-history` 由调用者自报，可传假进展或 `--reset`。
- **可抽离原子积木**：`BlindSpotRanker`、`PolyglotSuiteRunner`、`BoundedLoopGovernor`、`DefectEscalator`。

---

## 3. 解构结论：从“8 个紧耦合巨型技能”到“内核 + 24 个原子积木”

一旦废除“把 8 个项目级技能硬塞进目标仓”的旧范式，上述 99,871 行代码可清晰坍缩为两层：
1. **一个统一确定性内核**：身份门外绑定 + 统一状态与哈希审计库 + 通用多轮对抗收敛引擎（合并 `dev-plan` Critique 与 `dev-review` 6 锁）+ 通用有界循环与逃生舱控制器（合并 `iterate-cycle` 与返工刹车）。
2. **24 个无状态/受控有状态原子能力积木**：Git/Worktree、托管平台后端、词法与架构门禁、实证与双阶段故障注入、特征地图与过时校验、供应链扫描、文档图谱、信号聚类、可视化投影、发版简报等——按统一契约注册到能力总线，与用户未来新写的任意自定义 Skill 和本地 MCP 平等组合。
