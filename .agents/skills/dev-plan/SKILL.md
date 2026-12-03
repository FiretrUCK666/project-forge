---
name: dev-plan
description: |
  需求分流、编写与审核四层工程文档（TDD、PRD、SPEC、Todo）、门型评估与规划内审自净化。
  触发词：做功能、需求规划、写方案、写设计文档、写 PRD、写 SPEC、写 Todo、拆任务、
  需求分流、立项、先出方案、文档自检、implement feature、plan feature、write spec、triage task。
metadata:
  intent: 新需求 / 加功能 / 跨模块改造 / 澄清拍板 / 写方案与拆任务
  script: "`node .agents/skills/dev-plan/scripts/doc-plan.mjs triage` / `init` / `audit`"
  order: 20
  fallback: 按改动影响面人工分级（L3 改契约先写 docs/specs/ 与 docs/todo/，完成后用 git mv 归档；未装配 dev-plan 技能）
---

# dev-plan：需求 → 澄清 → 设计 与独立 Critique 网关

> 薄运行时目标仓（存在 `.agents/skills/pf-run.mjs` 且无子脚本目录）统一改用 `node ".agents/skills/pf-run.mjs" plan ...`。

负责 8 阶段研发闭环中的**需求整合、多轮互动澄清、分层设计定案与独立 Critique**。只写经过勘察核实的真相，用恰如其分、不臃肿的文档冻结 `C1..Cn` 验收标准。

## 前置侦察、多链接协同与多轮互动澄清

1. **先 `dev-explore` 后动笔**：起草前必先跑 `repo-map.mjs` 与 `doc-locate.mjs` 查清真实文件、调用链、CI 命令与 `reusableModules`，禁编造路径或造轮子；多链接先跑 `flow.mjs inspect [URL...]` 联查依赖拓扑。
2. **PRD 双触发入口**：用户明确提出写 PRD，或勘察发现跨多模块、痛点复杂时，主动建议先建总控 PRD（1 份总控 PRD 拆 N 份切片 `SPEC + Todo`）。
3. **规划态（`plan_mode: interactive | autonomous`）与澄清下限**：未传 `--plan-mode` 时由 `triage` 推导（单向门/Case 4/L3/总控 PRD 默认 `interactive`，其余 `autonomous`）。
   - **`interactive`（逐题问到零）**：逐项与用户确认待拍板问题并落盘至「无待拍板问题」。
   - **`autonomous`（默认推进）**：按仓内既有模式自行拍板，遇 `one-way`、Case 5（冲突 `docs/TDD.md`）或真业务语义歧义时停问。
   - **共同下限**：待决项清零且路径/命令核实后方可进入 `audit` 与独立 Critique。
4. **模板与写作底线**：`init` 自动识别仓库自有 `docs/templates/*.md` 并注入 YAML Frontmatter 与短名 Mermaid（矩形/分组 `<= 16`、菱形/边 `<= 12`，禁 HTML）；必答痛点目标、本期不做与可断言 `C1..Cn`，其余按形态取舍；不写空话、假路径或大段代码；多行建单正文写临时 UTF-8 文件经 `--body-file` 传入后删除。

## 全场景五档分流与确定性三出口

| 场景 / 档位 | 确定性出口 & 产物 | 规划内审与执行硬门禁 |
| --- | --- | --- |
| **外部 PR 审查** | 0 文档 | 直接移交 `dev-flow` + `dev-review` 只读隔离扫描 |
| **Case 1**（问答 / 错别字 / 单行） | `direct`（0 文档） | 原地微调并跑对应校验 |
| **Case 2**（明确局部 Bugfix） | `sandbox` / 外环（0 文档） | 探索期进 `.worktrees/sandbox-*` Red-Green 修复后 `promote`，已定案也可直走 `flow start` 隔离外环 |
| **Case 3**（L2 局部功能，不改契约） | `sandbox` / 外环（`docs/todo/`） | 不因裸 `fileCount >= 6` 误升 Case 4；沙箱内 `audit` 引导 `promote`，外环 `audit` 自净化直通（Critique 仅建议） |
| **Case 4**（L3 跨模块 / 契约 / `one-way`） | `plan-first`（`docs/specs/` + `docs/todo/`，装不下加 `docs/prd/`） | 允许 `--sandbox` 先探路 PoC；须过 `audit` -> **独立 Critique**（`SELF_CRITIQUE_REJECTED` + 全历史换人 + 3 轮停损 `STOP_LOSS_ESCALATE`）-> 交人 `approve` |
| **Case 5**（与 `docs/TDD.md` 或生效 SPEC 冲突） | `plan-first`（阻断拆解，`prdRequired: false`） | 与 PRD 严格正交；先修订 `docs/TDD.md` 获认后再续 |

说明：`triage` 确定性输出 `recommendedEntry`、`sandboxPocAllowed`、`briefRecommended` 与单一 `[NEXT STEP]`；`prdRequired: true` 由「碰四面以上 / 声明分批 / 动 `>= 12` 文件」三条信号触发，事后由 `ORPHAN_SLICES_NO_MASTER_PRD` 兜底；`contributor-fork` 私有草案不混入上游 PR。

## 独立 Critique、`impl` 工作树协同与移交 `dev-flow`

- **不可自审与 R2+ 收敛**：禁 `owner: null`（`INVALID_OWNER`）与跨轮降档（`BLOCKED_TRIAGE_DOWNGRADE`）；`interactive` `clarify` 须 `--by user`。`critique-pass`/`critique-reject` 写入 `ledger.planCritique`，拒 `SELF_CRITIQUE_REJECTED`、`BLOCKED_CRITIQUE_SAME_REVIEWER`、`BLOCKED_CRITIQUE_ROUND_GAP`、`BLOCKED_CRITIQUE_SAME_SHA` 与仅 `[minor]` 拒审（`BLOCKED_NON_BLOCKING_REJECT`）；R2+ 越界报 `BLOCKED_OUT_OF_SCOPE_CRITIQUE`。
- **停损与唯一审批入口**：连轮同阻或第 3 轮退回触发 `STOP_LOSS_ESCALATE`（`4`），仅人类 `critique-override` 解锁；Critique 通过后唯一由 `approve` 批准（`link --approve` 报 `BLOCKED_APPROVAL_HAS_SINGLE_ENTRY`；`--host-mode single-session --human-approved` 配 `--skip-critique-reason` 仅限无子代理宿主且经人授权）。
- **抗压缩恢复、隔离与路径验真**：随时跑 `doc-plan.mjs next --handoff` 无损恢复多主题/切片与半成品工作树；`note --dead-end` 按主题独立锁记录已证伪死路。`commits > 0` 默认分支 `init` 自动建 `.worktrees/impl-<taskId>/`（复用 `--planning` 同树）；允许外部调研（注明来源），落盘路径/符号/命令必经本地验真。
- **按需 Living Visual Brief 与移交 `dev-flow`**：仅 `Case >= 4` / `one-way` / `prdRequired` / 原型对比或多轮 `note` 自动投影仓外简报；**命令输出含 `[SHOW USER]`（或 `showUserNotice`）的 5 个里程碑必向用户呈递可点击 `htmlUri`**。`brief` 支持 `--affected-feature` / `--add-feature` / `--remove-feature` / `--prototype`（`<= 512 KB` 及白名单 URL）/ `--remove-prototype` / `--select-prototype` / `--confirm`（确认后变更置 `confirmedState: stale`）及 `--pr-diff-base` / `--parent-brief`；按 `[NEXT STEP]`（`--json` `nextSteps`）移交 `dev-flow`（`flow.mjs start` / `batch plan`）。

## 标准命令流

```sh
# 0. 抗压缩恢复、讨论缓冲（note）与活需求视觉简报（brief）
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" next [--file "<docPath>"] [--task "<taskId>"] [--plan-only] [--handoff] [--json]
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" note [--topic "<主题>"] [--decision "<结论>"] [--dead-end "<已证伪死路>..."] [--exclude "<不做项>..."] [--anchor "<锚点>..."] [--open "<问题>..."] [--json]
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" brief [--topic "<主题>"] [--task "<taskId>"] [--title "<标题>"] [--verdict "<结论>"] [--affected-feature "<id=before::after>..."] [--add-feature "<id|domain|title|summary>..."] [--remove-feature "<id|reason>..."] [--flow-delta "<变化>..."] [--prototype "<标题>=<路径或URL>..."] [--remove-prototype "<id>..."] [--select-prototype "<id>"] [--pr-diff-base "<ref>"] [--parent-brief "<key>"] [--source-skill "<名称>"] [--confirm] [--open-browser] [--json]

# 1. 五档分流 + 门型判断 + 改哪看哪联动预警
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" triage --summary "<需求描述>" [--files <n>] [--paths a,b] [--touches-contract] [--conflicts-tdd] [--plan-mode interactive | autonomous]

# 2. 按模板初始化文档与从总控 PRD 派生切片（slice）
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" init --kind <prd|spec|todo|tdd|pair|all> --slug "<slug>" --title "<标题>" --agent <id> [--issue <N>] [--milestone <N|标题>] [--task "<taskId>"] [--prd "<prdPath>"] [--spec "<specPath>"] [--plan-mode interactive | autonomous] [--worktree | --in-place] [--no-prune]
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" slice --prd "<prdPath>" --spec-slug "<slug>" --title "<标题>" [--kind <spec|pair>] [--scope "<路径>..."] [--criteria "<条款>..."] [--depends-on "<切片>..."] [--agent <id>] [--worktree | --in-place] [--json]

# 3. 多轮澄清落盘与规划内审自净化
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" clarify --file "docs/specs/<file>" --question "<问题>" --decision "<结论>" [--by user] [--criterion "<追加 C 项>"]
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" audit --file "docs/specs/<YYMMDD-slug-spec>.md"
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" audit .

# 4. 关联、评审边界、独立 Critique、批准、归档（--include-master-prd）与取代
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" link "<slug-or-path>" [--issue <N>] [--pr <M>] [--milestone <N|标题>] [--branch <B>] [--status <S>]
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" critique-scope --file "docs/specs/<file>" [--reviewer "<criticId>"] [--round <N>] [--json]
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" critique-pass --file "docs/specs/<file>" --reviewer "<criticId>" --round 1 [--should-fix "<建议>..."] [--resolved "<F1>..."] [--rebut-accepted "<F2>..."] --summary "<结论>"
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" critique-reject --file "docs/specs/<file>" --reviewer "<criticId>" --round 1 --findings "<[major] 意见>" [--resolved "<F1>..."] [--rebut-accepted "<F2>..."] --summary "<退回原因>"
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" critique-continue --file "docs/specs/<file>" --reason "<改进方向>"
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" critique-override --file "docs/specs/<file>" --human-approved --reason "<裁决理由>"
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" approve --file "docs/specs/<file>"
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" authorize --auth-scope <doc|master-prd|repo-autonomous|topic-autonomous> [--file "docs/specs/<file>"] --reason "<人类授权原话>"
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" archive [<slug-or-path>] [--task <id>] [--include-master-prd]
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" supersede "<oldSpec>" --by "<newSpec>"
node ".agents/skills/dev-plan/scripts/doc-plan.mjs" list
```
