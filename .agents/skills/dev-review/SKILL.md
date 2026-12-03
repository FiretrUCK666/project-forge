---
name: dev-review
description: |
  独立代码审查、本地严苛预审、不可信外部 PR 供应链拦截、行为/结构双门与门型评估，以及六锁防死循环收敛。
  触发词：代码审查、审一下改动、审查 PR、本地预审、提交前审查、检查 diff、审外部 PR、
  供应链扫描、故障注入审查、复审、打回返工、review、pre-review、untrusted scan。
metadata:
  intent: 本地预审 / 审 PR / 独立双门审查 / 审外部 PR
  intent_local: 本地预审 / 隔离工作树独立双门审查
  script: node .agents/skills/dev-review/scripts/review-pack.mjs
  order: 40
  fallback: 由独立上下文审查者核对 git diff 与本地测试实证，确认无误后再推进合入（未装配 dev-review 技能）
---

# dev-review：评审 → 实证测试-形式验证 → 验收 双门六锁把关器

> 薄运行时目标仓（存在 `.agents/skills/pf-run.mjs` 且无子脚本目录）统一改用 `node ".agents/skills/pf-run.mjs" review ...`。

承接 `dev-flow submit` 提审或本地预审，把「独立审查子代理调用」与「开发者本地日常预审」统一到只读打包与记账入口：
`node .agents/skills/dev-review/scripts/review-pack.mjs`，并在记账时向 `signals.jsonl` 沉淀处置信号供 `dev-govern retro` 复盘进化。审查子代理首步拉取 `flow.mjs orient --task <id> --role reviewer --json` 按逻辑名加载 `requiredSkills`（`dev-review`），仅命中 `faultInjectionRequired`/`visualCheckRequired` 时按需执行对应核验；未过 `check-empirical`/`check-fault` 即 `--include-diff` 返回确定性回弹（`requiredSkill: dev-review`）。

## 双重模式与入口命令

先运行打包脚本生成上下文隔离的审查包，再开始判读与测试：

```sh
# 模式 A：flow 独立审查子代理 / 外部 PR（pack 为默认子命令，自动同步 review-<id> 并挂载依赖）
node .agents/skills/dev-review/scripts/review-pack.mjs [pack] --task <id|auto> [--round <1|2|3>] [--reset-review-slot]
node .agents/skills/dev-review/scripts/review-pack.mjs [pack] --pr <M> [--untrusted-scan] [--worktree <path>]

# 模式 B：开发者本地日常预审（支持位置目录 / --dir；--local 与 --task/--pr/--base 互斥）
node .agents/skills/dev-review/scripts/review-pack.mjs [pack] --local
node .agents/skills/dev-review/scripts/review-pack.mjs [pack] --staged
node .agents/skills/dev-review/scripts/review-pack.mjs [pack] --base <ref>

# 先跑实证、E2E 观察与故障注入闭环（写入 {gitCommonDir}/project-forge-flow/ 指纹回执），通过后再取全文 diff：
node .agents/skills/dev-review/scripts/review-pack.mjs check-empirical (--task <id> | --pr <M> | --local | --staged | --base <ref>) [--cmd "<验证命令>"] [--e2e-evidence "<运行观察结论>"] [--artifact <path>]... [--visual-checked] [--visual-evidence "<视觉观察>"] [--visual-blocked-reason "<原因>"] [--json]
node .agents/skills/dev-review/scripts/review-pack.mjs check-fault --phase fail|restore (--task <id> | --pr <M> | --local | --staged | --base <ref>) --cmd "<验证命令>"
node .agents/skills/dev-review/scripts/review-pack.mjs (--task <id> | --pr <M> | --local | --staged | --base <ref>) --include-diff [--e2e-evidence "<观察结论>"|--visual-checked]
```

注：未传 `--include-diff` 时仅输出 `diff.hunkIndex` 与摘要；解锁前须完成当前 `round`/`headSha`/`workspaceFingerprint` 实证闭环，否则退出码 `3` 报 `BLOCKED_EMPIRICAL_FIRST` 或 `BLOCKED_DIRTY_FAULT_RESIDUE`：
- 跑通 `check-empirical`；故障注入（`check-fault` `fail` + `restore`）**仅在 `high` / `one-way` / `Case >= 4`（`smoke-verify: none` 仅在全仓无真实测试命令时豁免）时强制**，普通 `medium` 与 `low` 纯文档免故障注入；
- 附真实 `--e2e-evidence`（拒水话，违者 `BLOCKED_SHALLOW_E2E_EVIDENCE`）；`--local`/探索期失败默认仅写本地诊断不刷远端工单（外环阻断或显式 `--escalate` 才升级建单）；
- `check-empirical`/`check-fault` 跳过槽同步保护在测故障；干净 HEAD 复用 `gate-receipt.json`；冲突态直阻断。

## 零预设工具分级实证策略与上下文装配

`review-context.mjs` 按变更文件反查 `docs/feature-map.json` 与逆邻域，注入 `businessFlows`、`concurrencyRadar` 与跨 `>= 2` PR `verify.scratch-used` 提示；**严禁跳过业务流实证直看 `--include-diff`**：
1. **已登记健康工具优先**：优先跑 `verify-tools.mjs run`；高风险过期（`BLOCKED_STALE_HIGH_RISK_TOOL`）硬阻断；
2. **复用可用运行能力**：无工具或中风险过期时复用本机运行时、无头浏览器或模拟器真测；
3. **仓外 `scratch/{taskId}/` 现写探针**：缺入口时在 `{gitCommonDir}/project-forge-verify/scratch/{taskId}/` 写一次性探针（随 `cleanup`/`abort` 销毁），绝不向 `os.tmpdir()` 暴露跨仓中间文件，严禁读取或回显 `.env`/`.env.*`（除 `.env.example`/`.env.sample`/`.env.template`）、`*.pem`、`*.key` 等凭据正文；
4. **缺环境如实阻断**：缺外部服务/硬件/凭据时如实阻断，绝不假绿。

## 不可信外部 PR 供应链门禁

在 `.worktrees/review-pr-<M>` 挂依赖或跑测试前先跑 `node .agents/skills/dev-review/scripts/review-pack.mjs --pr <M> --untrusted-scan`：扫描工作流、生命周期钩子、构建脚本、`.agents/skills/`、`.gitattributes`、锁文件与弱化断言；命中高危无 `--human-approved-exec` 时报 `BLOCKED_UNTRUSTED_HAZARD`（`3`），获准后带 `--human-approved-exec --reason "<原因>"` 配 `--ignore-scripts` 复跑。

## 行为/结构双门与门型评估

1. **Behavioral Gate（行为与实证门）**：形式与实证验证优先于纯读代码挑刺；核对 `verifiedHead === HEAD` 与 `Dev Profile`，运行态跑通 `smoke-verify` 并附 `--e2e-evidence`；`visualCheckRequired`（独立于 `riskTier='high'`）须实开渲染界面走通交互核浅深色截图。
2. **Structural Gate（结构与边界门）**：拦履历墓碑注释、借口/压制标记、`arch-rules:` 越界与 `>800` 行超大源码。
3. **Door Assessment（门型评估）**：判 `two-way` 或 `one-way`；`gateWeakened: true` 或不可逆边界锁定 `mergeAuthority = human-required`。

## 代码与文档对齐核验（Doc-Code Parity）

检测导出 API、`cli-surface`、模块增删或 `high-risk:` 变动未同步 `docs/TDD.md`/`README*.md`/`AGENTS.md`，核 Mermaid `16/12`、`docs/todo/` 勾选归档与「改哪看哪」`coupledSyncWarnings`。

## 六锁防死循环收敛协议

1. **实证优先与故障注入**：审查 worktree 按序跑 `check-empirical`、`check-fault --phase fail`（拦空突变 `BLOCKED_FAULT_INJECTION_NOOP`/`BLOCKED_FAULT_NO_MUTATION` 与假绿 `BLOCKED_FAULT_NOT_CAUGHT`）、还原跑 `check-fault --phase restore`（写 `ledger.faultRecord` 并拦 `BLOCKED_DIRTY_FAULT_RESIDUE`），再按需 `--include-diff`。
2. **上下文与切片 `C*` 隔离**：只读当前 SPEC/Todo 冻结 `C1..Cn`、diff 与门禁证据；`low` 风险 PR 可无 `--review-token` 写状态单。
3. **噪音过滤与三级分类**：分 `Must Fix`（阻塞：`C*` 违反/门禁失败/可复现失败）、`Should Fix` 与 `Pre-existing`；风格偏好禁阻塞；Round 1 一次列全同类位置。
4. **R2+ 换人、增量视野与代码改动指纹防空转**：Round 1 审 `base...head`；Round 2+ 必新建独立 `review` 子代理——复用历史审稿人报 `BLOCKED_SAME_REVIEWER_REREVIEW`（`3`，`next` 输出 `excludedReviewers`），同 `HEAD` 报 `BLOCKED_SAME_HEAD_REREVIEW`，代码指纹未变报 `BLOCKED_NO_REWORK_CHANGES`（`3`）；变基后以 `git range-diff` 限定视野，只核未关 `Must Fix`、`prevHead..HEAD` 增量 hunk（±3 行）及 `rebuts`（越界报 `BLOCKED_OUT_OF_SCOPE_MUST_FIX`），`pass` 前拦 `BLOCKED_PASS_WITH_OPEN_BLOCKERS`。
5. **独立性与指纹硬锁**：`--reviewer-id ∈ implementers[]` 或等于 `implementerId` 报 `SELF_REVIEW_REJECTED`（`3`）；未决比对按 `(file, summary)` 完整 `fingerprint`。
6. **停损熔断与记账双写**：已停损未解锁禁 Round 4+ 绕过（退出码 `4` `STOP_LOSS_ESCALATE`），仅人类 `override` 解锁；支持 `--disposition` 四类处置统计。
7. **审查评语写作**：`record` 支持 `--note` 或 `--note-file`（互斥，`2`）、结构化 `--must-fix`（JSON 支持 `file`/`line`/`summary`/`repro`/`rootCause`/`impact`/`fixHint`）与 `--fault-injection`（写清「破坏点 -> 变红用例 -> 还原变绿」）。

```sh
node .agents/skills/dev-review/scripts/review-pack.mjs record \
  [--task <id>] [--round <N>] --verdict pass|changes --reviewer-id <id> \
  --review-token <由 flow next 现场签发、绑定 round+reviewerId+headSha 的令牌> \
  [--summary "<摘要>"] [--evidence "<命令与输出摘要>"] [--artifact <path>]... \
  [--e2e-evidence "<运行观察>"] [--visual-checked] [--visual-evidence "<视觉观察>"] [--visual-blocked-reason "<原因>"] \
  [--fault-injection "<破坏点->变红用例->还原变绿>"] [--note <text> | --note-file <path>] \
  [--must-fix <textOrJson>...] [--should-fix <text>...] [--pre-existing <text>...] \
  [--disposition "<idOrFp>:fixed|rebutted-wrong|intentional|deferred"...] \
  [--rebut-accepted <idOrFp>...] [--resolved <idOrFp>...] [--no-enforce-gates] [--no-escalate --reason "<原因>"]

node .agents/skills/dev-review/scripts/review-pack.mjs override \
  [--task <id>] --human-approved --reason "<裁决理由>"
```

说明：`record` 经 `TaskBackend` 与单源 `renderReviewSection({ isFull: true })` 向 PR 与关联 Issue 全量对等双写审查单（含三固定字段、条件 `止损记录`、`验收标准逐条核对`、`Must Fix`/`Should Fix`/`Pre-existing` 与 `pf-state`），并写入 `signals.jsonl` 供 `dev-govern`（`retro`）进化；403 自动降级，离线/`mcp-delegate` 输出 `githubSync.delegatedPayloads`。

## 输出与下一跳（合入或返工闭环）

每条命令均附 `[NEXT STEP]`（`--json` 输出 `nextSteps`）：
- `REVIEW_PASSED`：非弱化门禁且无 `merge-authority: human` 时，确认 `reviewPassedHead === HEAD` 且 CI 绿灯后由通过审查的**独立审查者本人**运行 `flow.mjs merge --agent <reviewerId>` 合入 PR 并双写关闭评论（严禁实施者自合，主调度不改源码、不代提不代合，禁自动删分支/worktree），再请用户确认 `flow.mjs cleanup --confirm --preview-hash <hash>`；
- `CHANGES_REQUESTED`：实施者在原 `impl` 分支按 `rework` -> `verify` -> `submit` 更新同一 PR，再交**新的独立 `review` 子代理**复核；
- `STOP_LOSS_ESCALATE`（`4`）或 `BLOCKED_EMPIRICAL_FIRST` / `BLOCKED_DIRTY_FAULT_RESIDUE` / `BLOCKED_UNTRUSTED_HAZARD`（`3`）：按 `nextSteps` 补齐闭环或交人类 `override` / `--human-approved-exec`。
