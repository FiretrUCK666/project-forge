# 协作流程、权限防线与审查收敛

## 何时读本文件

日常改代码、接 Issue 或处理 PR、识别贡献者与只读克隆身份、组织独立审查或执行合并与清理收尾前，读完本文件（日常运行自动化动作交由 `.agents/skills/` 中对应脚本落地）。

## 一、先判角色（双轴五态，不靠猜）

先核对本地远端、声明源仓库与写权限（`survey.mjs` 与 `flow.mjs inspect` 自动判定），不得靠直觉默认按维护者推代码：

| 身份状态 | 判定事实 | 推送目标与 PR 规则 | 禁止与降级行为 |
| --- | --- | --- | --- |
| `local-only` / `generic-git` | 无远端、`.git/pf-local-mode` 或未匹配注册表远端 | `local-only` 本地提交并经隔离试合合并；`generic-git` 推远端自建 MR，**合并在 merge 现场取回远端后按四态合流判定核验**，核不到就阻断、只在人类签字后放行（禁止本地越权强合主干） | 跳过 GitHub PR 接口调用，账本记本地 |
| `maintainer` | `origin` 与声明源一致且拥有写权限（含单人所有者与同源团队/组织多位写权限协作者） | 公开/私有仓均直接同源独立特性分支 -> 门禁 -> 推自己分支 -> 开 PR（非 Fork） -> 独立审查 -> 合并 | **严禁直推受保护主干、严禁私自打标签或发版** |
| `contributor-fork` | 存在不同 `upstream` 或 `origin` 为自身 Fork | **只推自己 `origin`**，向 `upstream` 开跨仓 PR；合并前不删 Fork 分支 | **严禁推 `upstream`、严禁自合/打标签/发版**；写标签遇 403 自动降级为评论/本地账本 |
| `clone-readonly` | 克隆他人正本且无写权限（防误判维护者） | **未选定去向前先停下**：提示人三选一（建 Fork 贡献 / 独立新建项目 / 写 `.git/pf-local-mode` 转纯本地） | **严禁尝试推送或伪装成维护者** |
| `undetermined` | 缺权限/API 探测依据 | 保守按 `contributor-fork` 安全边界处置 | 不直推主干、不自动发版或改写远端 |
| `inbound-external-pr` | 在维护者仓中审查外部贡献者提进来的 PR | 建只读安全审查位，先过供应链静态扫描再人工确认跑门禁 | 未经人工确认禁用生命周期脚本并阻断自动执行 |

- **多维护者团队协同（`team-collaborator`）四条规则**：
  1. **零历史新成员验权**：刚加入组织/团队、本地尚无提交历史的成员先跑 `survey.mjs --probe-auth` 或 `flow.mjs inspect --probe-auth` 验证写权限并确认 `maintainer`（`collaborationScope: team-collaborator`），避免离线回退保守状态。
  2. **认领防撞车与接管/释放双写**：开工跑 `flow.mjs claim`（自动调用 `listComments` 核对无他人有效 `pf-state` `claim`）写清认领人与分支；接手同事未合分支必须带 `--takeover --reason` 在 Issue 与 PR 双写「接管」评论；放弃认领用 `flow.mjs release --reason` 写释放评论并卸除 `in-progress` 标签。`flow.mjs start --create-issue --title "..."` 可由维护者建单并联动重命名关联文档。
  3. **独立分支与合前同步**：每人保持独立分支，开 PR 前同步默认分支最新提交，遵守 `CODEOWNERS` 与 Merge Queue（若启用），严禁直推主干；本地可配 `templates/githooks-pre-commit.sh` 与 `.agents/skills/pf-run.mjs`（`guard`）拦受保护分支误提交。
  4. **团队互审**：坚持 `reviewerId !== implementerId` 由同事或独立上下文执行双门与故障注入审查；保守仓可在 `AGENTS.md`「## 取舍」设 `merge-authority: human`。

## 二、五档开工分流与三问定档

日常研发遵循 **8 阶段标准闭环（需求 → 澄清 → 设计 → 实现 → 评审 → 实证测试-形式验证 → 验收 → 合入）**：动手前先由 `dev-explore`（按需走 `quick` / `medium` / `thorough`）产出 `reusableModules` 与 `featureMap` 核实复用基建（收到多个 Issue/PR URL 先由 `flow.mjs inspect` 联查互指与依赖拓扑），再由 `dev-plan` 跑 `doc-plan.mjs triage` 判定档位与**门型（`two-way` 可局部回退 vs `one-way` 不可逆契约/数据/发布）**及分级内审级别：

- **需求澄清、弹性探索与隔离初始化**：
  - **弹性探索启发式与串行降级**：检索目标收敛且不污染主上下文时，主 Agent 可直接运行 `doc-locate.mjs`/`repo-map.mjs`；广度高、跨多模块或不确定性强时派发并行只读 `explore` 子代理并以简洁结构化回执收口（无子代理宿主显式按 `hostCapability: serial-fallback` 按分片顺序串行执行，不设固定文件数或简报行数死线）。动手前先做业务目标锚定、前提质疑与 Deletion Test（能删减或合并单源绝不叠加平行抽象）。
  - **外部调研与仓内路径硬回落（Repo-Path Grounding）**：允许需求澄清、技术选型或用户明确要求时调用外部网络检索与网页读取工具调研（注明外部来源），但落入方案与任务单的所有仓内文件路径、符号与命令**必须经 `doc-locate`/`repo-map`/`verifyDocClaims` 在本仓验真**。
  - **PRD 双触发与确定性三出口**：`doc-plan.mjs triage` 确定性输出 `recommendedEntry: 'direct' | 'sandbox' | 'plan-first'` 与单一 `[NEXT STEP]`（`Case 1` 走 `direct`；可逆 `Case 2/3` 走 `sandbox` 且不因裸文件数 `>= 6` 钝化升 `Case 4`，保留 `fileCount >= 12` 作为 `1:N` 总控 PRD 容器判据；`Case 4/5` 与 `one-way` 走 `plan-first`，且 `Case 5` 与 `PRD` 严格正交）。用户主动要求或跨多模块复杂改动时先建总控 PRD（1:N 多切片），多轮澄清直至消解全部待拍板事项。
  - **按需 Living Visual Brief 与隔离初始化**：仓外 `<gitCommonDir>/project-forge-flow/briefs/` 由 `triage`/`note` 按需触发（`Case >= 4`/`one-way`/原型对比或多轮 `note` 自动投影，局部可逆单轮 `Case 2/3` 零 Brief 开销；`doc-plan.mjs brief` 支持 `--prototype` 挂载 `<= 512 KB` 静态原型或白名单 URL 及 `--confirm`，确认后改动置 `confirmedState: stale`；`init` 迁移 `topic -> task` / `master-prd` 且子切片派生 `parentBriefKey` 不覆写总控）。`doc-plan.mjs init` 尊重仓内模板；`commits > 0` 默认分支自动建 `.worktrees/impl-<taskId>/`（若先跑 `flow.mjs start --planning` 则自动复用，审批后原地转实施）。
  - **账本态 Critique 与单会话前提**：多轮 Critique 轮次与裁定写入 `ledger.planCritique`（Frontmatter 仅留精简单行 `plan_critique`）；先 `critique-scope`，`critique-pass`/`critique-reject` 共用不可自审（`SELF_CRITIQUE_REJECTED`）+ 全历史换人（`BLOCKED_CRITIQUE_SAME_REVIEWER`）+ 未改稿拦截（`BLOCKED_CRITIQUE_SAME_SHA`）+ 3 轮硬停损（`STOP_LOSS_ESCALATE`），停损后支持 `critique-continue`，仅人类 `critique-override` 解锁 `approve`；**`--host-mode single-session --human-approved`（或 `--single-session --human-approved`）仅限无子代理能力单会话宿主且经人授权时豁免独立子代理/Critique/`--agent` 门禁，多代理宿主严禁借此绕过**。

| 档位 | 适用场景 | 强制产物、分级内审与测试控频 |
| --- | --- | --- |
| **Case 1** | 纯问答 / 错别字 / 单行格式 | **0 文档**，允许原地微调，跑相关校验（前缀 `docs:`） |
| **Case 2** | 明确局部缺陷，不改外部契约 | **0 文档**，先写稳定复现失败回归测试再修复（Red-Green，前缀 `fix:`）；触及高风险/单向门仍须独立审查 |
| **Case 3** | `L2` 局部功能，不改外部契约 | 按 `kit/skills/templates/docs-todo.md` 建单（主干含影响路径、`C1..Cn`、复用模块、本期不做、门型回滚与完成记录），跑 `doc-plan.mjs audit` **自净化直通（Critique 仅建议不强制**，前缀 `feat:`） |
| **Case 4** | `L3` 跨模块、接口/契约变更或高风险 | 按 `kit/skills/templates/docs-spec.md`（按需 `docs-prd.md`）+ Todo 建单；经 `audit`（含 Mermaid `16/12`）+ 独立只读 Critique（全历史换人 + 3 轮硬停损/人类 `critique-override`）-> `critique-pass` -> 交人 `approve`（SPEC `status: approved`） |
| **Case 5** | 改动与 `docs/TDD.md` 或生效 `SPEC` 冲突 | **阻断编码，先退回更新 `docs/TDD.md`**，同级内审获批后重启 |

- **验证优先级与主调度纯调度**：形式验证与实证验证**优先于静态读代码挑刺**。主会话一律保持薄上下文纯调度底线——**只调度与验收，不亲自改业务源码、不代提不代合 PR**，仅运行 `flow.mjs next --handoff`（或 `status --all`、`batch plan --handoff`）按 `ownerRole` 派发。公共 CLI 标志统一用 `--agent` / `--mode` / `--host-mode`（`--json` 输出单源 `nextSteps`）；`idle`/`ambiguous` 态扫描就绪 `docs/specs/*.md`（写域重叠按 `serial-by-overlap` 串行排波，排除 `LOCKED`），`Wave 1 >= 2` 时返 `parallelDispatch: true`；冻结任务须经 `flow.mjs rework --reopen --reason "..."` 撤销未消费 `reviewToken` 恢复 `OPEN`。
- **单源三轴正交策略**：由 `workflow-policy.mjs` 计算：`riskTier`（`low` 纯非可执行文本白名单，排除视觉文件 / `medium` 常规代码与局部 UI / `high` 仅限高风险路径、`one-way`、门禁弱化或 `Case >= 4`）、`visualCheckRequired`（UI 视觉实证独立于 `high`）与 `faultInjectionRequired`（精确绑定 `high`/`one-way`/`Case >= 4`，`smoke-verify: none` 仅在全仓无真实测试命令时豁免）；干净 HEAD 复用 `gate-receipt.json` 免重复静态重扫。
- **隔离沙箱双环与实证约束**：可逆探索经 `flow.mjs start --sandbox` 进入隔离沙箱 `.worktrees/sandbox-<taskId>/`（隔离沙箱不污染主仓、登记 `implementers[]` 与互不重叠 `writeScope`，内环打标 `inner: true` 并由外环硬拒 `BLOCKED_INNER_EVIDENCE_FORBIDDEN_IN_OUTER`，探索失败仅写本地诊断不刷 Issue）；拍板后 `flow.mjs promote --task <id>` 按真实 `git diff <base>...HEAD` 路由（`Case 2/3` 原地晋升，`Case 4` 标 `SANDBOX_PROMOTE_NEEDS_SPEC` 零预建单，`Case 5` 阻断 `BLOCKED_CASE_5_TDD_CONFLICT`）；未晋升硬禁 `finalize`/`submit`（`BLOCKED_SANDBOX_PROMOTE_REQUIRED`）。`evidence.json` 拦截 `quick --target` 顶替全量门禁；全量 `merge-gate` 仅提审与合前各跑 1 次；账本存于 `.worktrees/.state/tasks/<taskId>.json`。

## 三、三档隔离与 Worktree 共享依赖

| 隔离档位 | 适用条件 | 工作位与规则 |
| --- | --- | --- |
| **第 1 档** | `commits === 0` 且非 `--parallel`；或 `Case 1` 原地微调 | 本地特性分支或 `Case 1` 原地微调；`commits > 0` 仓从只读探索转入**任何非 `Case 1` 文件写改**（含仅补测试、治理修复、常青文档/功能地图/归档校准等 `Case >= 2`）必先 `flow.mjs start` 建隔离 worktree，严禁在脏主仓直接开工（`BLOCKED_MAIN_SLOT_VIOLATION`） |
| **第 2 档** | **有提交历史仓（`commits > 0`）的 `Case >= 2`**、并行或 `L2`/`L3` | 建 `.worktrees/impl-<taskId>/`（新分支，迁入规划文档）；跨轮复用同一 `impl` / `review` 槽；`submit` / `review-pack` 先解绑旧 Junction 再同步 `review-<taskId>/` 至最新 `HEAD` 并重挂载依赖（支持 `--reset-review-slot` 清理审查位，**故障注入只在审查位做**）；本地合入须先在临时 `.worktrees/.tmp-merge-*` `--detach` 试合复测后推进干净主干 |
| **第 3 档** | `inbound-external-pr` 外来提案 | 建 `.worktrees/review-pr-<M>/`（detached `FETCH_HEAD`），先过安全扫描 |

**共享依赖、四态判定与防删穿红线**：锁文件按子包独立比对 SHA256 一致时，通过 `.agents/skills/lib/` 内的 `worktree-deps.mjs` 以 Windows Junction / POSIX Symlink 挂载依赖；**若检测到 Workspace 本地包软链或 Python 可编辑 `.venv` 指回主仓，自动拒绝共享并切换为局部隔离**；锁文件变更亦降级独立安装。清理前用 `git cherry` / `git patch-id` 辨识 `merged`、`squash_or_rebase_merged`、`no_own_commits`（先问再清防误删）与 `unmerged` 四态；挂载/卸载均校验 `samePath(main, wt)`，**拆卸 worktree 前必须先仅对链接执行 `unlinkSync` 解绑并问人点头，再 `git worktree remove`**。`.worktrees/` 须已忽略。

## 四、认领、PR 前文档同步与双写节点

- **确定性 Issue 绑定（`flow.mjs start`）**：对 `Case >= 2` 按「`--issue` -> `ledger` -> 关联 `SPEC`/`Todo`/`PRD`」复用不重复，命中 8 类豁免（`Case 1`、`--planning`、`--allow-plan-bootstrap` 无 `--create-issue`、`--external-pr`、`contributor-fork`、`clone-readonly`、`AGENTS.md` `no-auto-issue`、`--no-issue --reason`）记入 `ledger.issueBinding` 放行；否则 `Case 3/4` 从在盘 `SPEC`/`Todo` 经 `createIssueForStart -> validateIssueBodyQuality` 自动建单并回链重命名，缺文档与合规 `--body`/`--body-file` 的 `Case 2` 以 `BLOCKED_MISSING_ISSUE_BINDING`（退出码 `3`）阻断。
- **谁改谁认领、谁推送提 PR 与四态标签（一任务一 PR）**：实施者在隔离 `impl` 位跑完 `claim`（`Case >= 2` 强校 `claimedAt`）-> `finalize` -> `verify`（前置 `edit-gate --final` 禁 `--skip-edit-gate`）-> `submit --agent <id>`（禁协调/审查者代提，仅 `--host-mode single-session --human-approved` 豁免）；接管须 `--takeover --reason` 双写 Issue+PR，弃领用 `flow.mjs release`。
- **前缀、标签与非交互保护**：建单与 PR 默认套用 `Case 1 -> docs:`、`Case 2 -> fix:`、`Case >= 3 -> feat:` 并在 `TaskBackend` 同步四态标签（`in-progress`/`in-review`/`changes-requested`/`reviewed`，支持 `no-labels` 豁免与 403 降级），新 PR 自动继承 Issue Milestone；已有 OPEN PR 直接复用，返工在原分支追加提交。`git rebase`/`merge` 带 `GIT_EDITOR=true` / `--no-edit`，冲突前输出每文件 `<= 4`、总计 `<= 8` 块有界冲突与恢复包。
- **PR 提交前文档同步锁（`flow.mjs finalize` 四态闭环）与零脏文件提审**：
  1. 核对关联 Todo 所有 `[ ]` 已完成勾选 `[x]`、填写「完成后的记录」，将关联 `PRD`、`SPEC` 与 `Todo` 一并 `git mv` **成对归档**进 `docs/archive/{prd,specs,todo}/` 并重算互链；若总控 PRD 为 `1:N` 共享，由 `evaluateMasterPrdClosureState` 执行确定性四态闭环：① 手动策略或仍有活跃兄弟切片维持 `active`；② 尚留未覆盖后续 `C*` 维持 `active`；③ 无其余活跃切片、100% 覆盖且全勾 `[x]` 时无需额外 `--include-master-prd` 即自动同分支归档（含并行后 `sync`/rebase 幂等重跑 `finalize`）；④ 100% 覆盖却仍留 `[ ] C*` 时 `finalize` 与 `verify` 均返回 `BLOCKED_LAST_SLICE_MASTER_PRD_UNCLOSED` 与单一 `[NEXT STEP]`；
  2. 检查源码模块边界、对外 CLI 或契约变更是否同步更新 `docs/TDD.md` 与 `README*.md` / `AGENTS.md`；
  3. **推送防脏与模板套用**：`submit` 推后**零跟踪文件写回**（仅写账本与评论）；建 PR 前先查 OPEN PR 防重，新建 PR 默认读取 `.github/pull_request_template.md` 注入实证上下文；
  4. **外部 Fork 防污染**：若 `contributor-fork` 且上游未接入 `docs/`，私有规划存于 `.worktrees/.state/private-docs/<taskId>/` 绝不混入 PR diff。
- **六个双写节点与统一中文标签**：认领/释放（Issue：`认领人`/`原认领人`）、已提 PR（PR 正文与 Issue：`实施人` + `Fixes #N`/`refs #N`，新建 PR 仅向 Issue 写摘要不再刷冗余首条评论）、审查退回/通过（PR 与 Issue 全量对等输出 `审查人`/`实施人`/`逐条标准状态`/`故障注入记录`/`实证核验`、条件 `止损记录` 与 `Must Fix`/`Should Fix`/`Pre-existing`/`本轮消解`）、返工已提交（`实施人` + 新 HEAD）、已合并（`审查人`/`实施人`）及 `flow.mjs intake`（`分诊人`）；无远端/通用远端同步双写本地工单。
- **双层正交身份渲染**：经 `resolveIdentityLayers` + `formatAttribution` 统一渲染：仅托管后端声明 `capabilities.mention === true` 且实测验证 `verifiedPlatformLogin === true` 时输出 `@handle`，其余平台、未验证/`git config user.name` 与代理代号一律反引号包裹，缺真实账号时省略绝不捏造 `@maintainer`。
- **审查评论实时双写与 UTF-8 安全提交**：`review-pack.mjs record` 经 `renderReviewSection({ isFull: true })` 与 `collab-render.mjs` 向 PR 与 Issue 全量对等输出完整审查单（`审核不通过（退回）/审核通过 · Round N` + 固定字段 + `验收标准逐条核对` 表 + `Must Fix`/`Should Fix`/`Pre-existing` + `pf-state`）并贴 `changes-requested`/`reviewed` 标签；`contributor-fork` 403 降级仅评论，离线/`mcp-delegate` 在 `githubSync.delegatedPayloads` 原样吐出完整正文与 `statePayload`。非 ASCII 正文一律写临时 UTF-8 文件经 `--body-file`/JSON 体提交后删除。

## 五、收到别人的 Issue 与建单质量底线

- 用 `templates/issue-bug-report.md` 与 `templates/issue-feature-request.md` 收齐最小复现条件、影响面与严重度、预期差异、可判伪 `C1..Cn` 与 `不在本次范围`；信息不足先温柔补问，不凭猜测定责，再决定是否按 Case 2..4 认领处理。
- **全部托管建单统一门禁**：`flow.mjs issue create`（支持 `--spec`/`--todo`/`--prd` 自动提取上下文）、`flow.mjs start --create-issue`、`escalation.mjs` 与 `govern-audit.mjs issues --apply-issues` 在写入任何 `TaskBackend` 前强制经过 `hydrateIssueBody -> validateIssueBodyQuality`（5 项结构底线 + `plan-index.mjs` 真实设计文档查盘判定），未达标或引用虚假设计文档统一以 `BLOCKED_ISSUE_QUALITY_INCOMPLETE`（退出码 `3`）阻断。

## 六、审别人提进来的 PR（含外部供应链门禁）

在向审查位挂载依赖或执行任何测试/构建脚本前，**先执行 `.agents/skills/dev-review/` 内的 `review-pack.mjs --untrusted-scan --pr <M>`**：

- 静态扫描 `base...head` 改动文件与 diff，一旦触碰 `.github/workflows/`、`package.json` 生命周期钩子（`preinstall`/`install`/`postinstall`/`prepare`）、`Makefile`/构建脚本、git hooks（`.husky/`）、`.agents/skills/`、`.gitattributes`、依赖锁文件或测试断言弱化，若未显式传入 `--human-approved-exec`，立即输出 **`BLOCKED_UNTRUSTED_HAZARD` 并以非零退出码硬阻断自动执行**；
- 仅当维护者确认风险并附 `--human-approved-exec`（推荐配合 `--ignore-scripts` 隔离安装）后，才放行进入测试与审查。

## 七、审查循环：怎么才会停

独立审查只依据冻结的验收标准 `C1`、`C2`…、可重放 diff 与实测门禁输出给结论（**禁止自我审查**，`reviewerId ∈ implementers[]` 或 `reviewerId === implementerId` 强制拦截），审查记录固定三字段必须在同一连续段内并排写清（仅触发停损时条件附 `止损记录`）：

```text
逐条标准状态: fail: C1, C4 / pass: C2, C3, C5, C6
故障注入记录: <删了什么 -> 哪条变红 -> 还原后是否绿>
实证核验: <真实执行的命令、入口与观察输出>
止损记录: <仅触发停损时输出，写明触发了哪条>
```

- **diff 绑定与双门评估（`review-pack.mjs` 驱动）**：自动将干净 `.worktrees/review-<taskId>/` 推进至待审分支最新 `HEAD`，按 `git diff <基线>...<HEAD> > d.txt` 导出并核对 SHA256（`--json` 默认返摘要与 hunk 索引，`--include-diff` 可选全文）。材料包输出 **`behavioralGate`**（测试 + `smoke-verify` 实证，UI 文件经 `isUiVisualFile` 触发 `visualFilesChanged`/`empiricalVisualCheckRequired` 强核真实渲染交互与浅深色截图；**禁裸 `--visual-checked` 绕过真实核验**）、**`structuralGate`**（词法去噪后的履历注释、死代码块、压制标记、`arch-rules`、Mermaid `16/12` 与 `>800` 行超大文件）及 **`doorAssessment`**。
- **合并前终审绑定**：`flow.mjs merge` 强校验 `reviewPassed === true && reviewPassedHead === currentHead && lastReview?.headSha === currentHead && !lastReview?.stopLossTriggered` 且 `implRoot` 工作区干净（`verdict: 'changes'` 重置 `reviewPassedHead: null`）。
- **六锁防死循环与园艺规则下沉**：
  1. **实证优先**：形式静态门禁与运行/渲染/交互实证优先于纯静态读代码挑刺；附可执行命令与高风险故障注入清单；
  2. **上下文隔离与切片 `C*` 隔离**：审查上下文只收当前任务 SPEC/Todo 冻结 `C*`（不误拉 `1:N` 总控 PRD 全表）、diff、门禁证据（`check-fault --phase restore` 自动写 `ledger.faultRecord`）与文档对齐单，隔离实施过程闲聊；`low` 风险 PR 可选运行 `review-pack record` 写结构化评论；
  3. **三级分级与全量首轮**：问题分 `Must Fix` / `Should Fix` / `Pre-existing`；**`Must Fix` 仅限违反已冻结 `C*`、确定性形式门禁失败、或可复现的运行/渲染/交互实证失败，主观偏好或未实证的静态读代码挑刺不得阻塞合入**；第 1 轮必须一次指出全部同类问题；
  4. **轮次视野收窄、全历史换人与代码改动指纹防空转**：第 1 轮看全量 diff -> **第 2 轮起永远新建独立 `review` 子代理并在 `review-locks.mjs` 硬锁下复审**——复用任意历史轮次审稿人返回 `BLOCKED_SAME_REVIEWER_REREVIEW`（退出码 `3`，`flow.mjs next` 输出 `excludedReviewers`），代码差异指纹未变返回 `BLOCKED_NO_REWORK_CHANGES`（退出码 `3`）；只核前轮未决 `Must Fix`、`prevHead..HEAD` 增量 hunk（±3 行）及 `rebuts`（未改旧行或无文件主观新刺返回 `BLOCKED_OUT_OF_SCOPE_MUST_FIX` 退出码 `3`，非阻塞项改用 `--should-fix` / `--pre-existing`）；
  5. **防越界返工与虚假 `pass`**：同 `HEAD` 原地复审直接拒绝（`BLOCKED_SAME_HEAD_REREVIEW` 退出码 `3`）；同 `C*` 不同文件/摘要按完整指纹精确追踪不误停损；未清失败 `verify`/`--enforce-gates` 阻断虚假 `pass`（`BLOCKED_PASS_WITH_OPEN_BLOCKERS`）；返工支持 `--rebut` 与 `--disposition` 四类统计；
  6. **停损熔断、证据包与分级升级**：同一 `Must Fix` 连续两轮未收口或达 **3 轮**上限触发 `STOP_LOSS_ESCALATE`（落盘 `stopLossPacket` 并按 `escalation.mjs` 升级）；历史已停损未解锁时硬拒 Round 4+ `pass`/`changes` 绕过（退出码 `4`）；人类裁决（`override --human-approved --reason` 配 `merge --human-approved --reason`）方可解锁；`flow verify` / `review-pack record` / `flow rework` 自动写入 `<gitCommonDir>/project-forge-govern/signals.jsonl`，由 `govern-audit.mjs retro [--task] [--apply-patches]`（配合基线增量、`record`/`cluster` 满 `2` 次下沉静态门禁、`sample` 抽检）闭环压低熵增。

## 八、谁能合

按**能不能撤回（双向门 `two-way` vs 单向门 `one-way`）**分档，不按「是不是对外」一刀切：**推自己的分支与开 PR 都能撤回，属于日常**；合并默认分支、发版、改可见性、改写历史撤不回来，严格按以下规则执行：

| 改动类型 | 合并权限 | 前置条件 |
| --- | --- | --- |
| 普通改动 / 外部 PR | **独立审查者直接合**（通过审查本人执行 `flow.mjs merge --agent <reviewerId>`；严禁实施者自合，主调度不改源码、不代提不代合；`contributor-fork` 由上游维护者/独立审查合） | 独立审查 `verdict: pass`（`fail` 为空）+ `HEAD === evidence.headSha === reviewPassedHead` + 干净工作区 + 远端 CI checks 变绿（若有）+ 双门及 `--e2e-evidence` 实测证据；外部 PR 先过 `--untrusted-scan` |
| 触碰「高风险路径」任一处 | **独立审查者直接合**（通过审查本人执行 `flow.mjs merge --agent <reviewerId>`；严禁实施者自合，主调度不代合） | 独立上下文审查（`reviewerId !== implementerId`）+ 远端 CI checks 变绿（若有）+ 真实故障注入记录 |
| **弱化门禁**（删测试、放宽断言、加跳过、改松 CI）或解锁停损 | **必须人点头** | `flow.mjs merge` 检测到弱化门禁默认以退出码 `4` 阻断，必须明确传 `--human-approved` |

注：发版、改仓库可见性与改写已推送历史永不自动；若项目 `AGENTS.md`「## 取舍」写明 `merge-authority: human`，则全部 PR 的最终合并均收回人手。

## 九、合并：收尾七步

### 合并收尾：固定七步，顺序不能调

1. **把要写的东西写完，并纳入这次 PR**：Todo 文档归档进 `docs/archive/todo/` 与「完成后的记录」、验收标准全部勾选、`docs/specs/` 标为 `implemented` 并与关联 `PRD` 成对归档进 `docs/archive/`、断点写成「已完成，无遗留」。**提交进同一个分支**——合并之后再改库内文件就得另开只改记录的 PR；
2. 合并 PR（**不勾选自动删分支**）；
3. 回读确认 `state=MERGED`；
4. `git switch <默认分支> && git pull`；
5. **先卸 worktree**：`git worktree remove <路径>`（先用共享依赖脚本解绑 junction/symlink 再删目录；分支仍被检出时下一步必败）；
6. **再删本地分支**：`git branch -d <分支>`（不是 `-D`）；
7. **删远端分支之前查两件事**：远端还在不在（`git ls-remote --heads origin <分支>`）、有没有下游堆叠 PR 以该分支为 base，以及 Fork 场景上游 PR 是否仍 `OPEN`；**两件都清了才** `git push origin --delete <分支>`。

**第 5 步之前先把要删的清单列出来问一次**：明确汇报哪个 worktree、哪条本地分支、哪条远端分支以及「干净的」是哪几项；**问到人点头才删**（对应带 `--confirm --preview-hash <hash>` 执行清理并校验安全删条件），绝不私自自动清理或绕过确认（`contributor-fork` 在上游 PR 仍 `OPEN` 时硬锁禁止删分支）。

## 十、原生多代理编排（Swarm / Agent Teams）与个人 `pf-run.mjs guard` 协同配方

在支持原生多代理编排（Swarm / Agent Teams）的宿主体中，无需额外封装私有桥接器，按三条边界即可与本套件无摩擦协同：

1. **宿主管并发调度，套件管确定性门禁**：由原生编排器按 `flow.mjs batch plan --json` 输出的波次派发隔离 worker，每个 worker 首步运行 `node ".agents/skills/pf-run.mjs" orient --task <id> --role <role> --json` 拉取单源上下文与锁定的 `.worktrees/impl-<id>/` 写域；写文件前或提交前调用 `node ".agents/skills/pf-run.mjs" guard --stage pre-write|pre-commit|pre-push|stop-check` 拦截禁改区、受保护主干直写与越界修改。
2. **薄运行时锁版本与跨仓离线校验**：外部目标仓默认落盘 `thin-runtime`（8 份薄 `SKILL.md` + `pf-run.mjs` + `.pf-manifest.json` 含 `runtimeVersion`/`runtimeSha256`），`pf-run.mjs` 按「仓内 `vendored` → `PF_RUNTIME_DIR` → `~/.project-forge/runtimes/<version>/`」三级离线解析并强校 SHA-256（缺失或篡改即退 `3`）；无共享环境或空气隔离仓使用 `equip.mjs --vendor` 整套随仓携带。
3. **个人偏好白名单与遥测提案分权**：本机 `~/.project-forge/preferences.md` 仅允许 `locale`、`maxConcurrency`、`color` 三个纯体验键（写入任何门禁或权限键以 `BLOCKED_PREFERENCES_POLICY_KEY` 退 `3`）；个人会话遥测由 `govern-audit.mjs retro` 压缩并产出待提交 PR 的手术级 Diff 提案，绝不从未提交 `signals.jsonl` 私改本机规则。
