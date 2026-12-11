# Wave 10 Live OpenCode Thin-Prompt Full-Lifecycle Evaluation

- Date (UTC): `2026-12-11T10:44:25.660Z`
- Model: `opencode/muse-ember-1.1-free#max`
- Isolation: zero host config mutation, OS temp `PF_HOME` & repos cleaned on exit.

## Scenario A: Unattached Repo + Thin Conversational Setup Prompt

- Duration: `36952 ms`, Workspaces: `1`, Runs: `1`, Proposals Queued: `1` (team_config)
- Approved Rules: `1` (total active `1`), Target Repo Clean: `true`, Event Hash Chain Valid: `true`
- Tool Calls: `none`

```text
用 project-forge 只读勘察并补齐「改 src 前读 TDD / 绑定 npm test」槽位，不动业务代码。
已确认 `docs/TDD.md` 与 `npm test` 均存在，现按 pf 租约登记只读快照并提交 team_config 提案。
已通过 project-forge 提交配置提案（未改动业务代码，`git status` 干净）。

**提案信息**
- 提案 ID：`prop_0c200c61d3dbbd07`
- 状态：`draft`（已入队待人工审批：`Draft proposal queued for human approval`）
- 类型/范围：`team_config` / `workspace`
- 工作区：`ws_84686767b348b334`，运行：`run_ac42bc424f1614f947d3`
- 流程：`workflowId=draft-quick`，`defaultLane=draft`
- 槽位绑定：`workspace.slots.test = "npm test"`（已核实 `package.json:5` 的 `scripts.test=node --test`，与探针建议一致）
- 规则：`read-tdd-before-src-edits`，`kind=require_read`，触发路径 `src/*
```

## Scenario B: Subdirectory Session + Thin Bugfix Prompt + Guard

- Duration: `89126 ms`, Workspaces: `1` (no duplicate workspace), Runs: `1`, Tests Pass: `true`, Event Hash Chain Valid: `true`
- Files Read Stamped: `[["docs/TDD.md","src/calc.js","package.json","calc.test.mjs",".git/HEAD"]]`, Pre-Tool Hook Blocks: `0`
- Tool Calls: `none`

```text
修复 `add` 并验证测试 — 先取运行票据再定位实现。
已确认 `add` 误用减法，测试要求 `add(2,3)===5` 及负数。现在进到编辑节点，核对合规路径后做最小修复。
编辑事实已确认，但 `draft_floor` 因受保护分支 `main` 拦截失败并回绕。先重新定向并查计划，不绕过门禁。
豁免提案缺少 `invariantId`/`scopeDigest` 被拒。查该节点的计划细节以找合法不变式标识，不强行绕过。
已切到非保护分支 `fix/add-correct-addition`（未推送），现重跑合规验证门。
修复完成：

- `src/calc.js:1`：`a - b` 改为 `a + b`
  ```js
  export const add = (a, b) => a + b;
  ```

- 验证通过：
  - `npm test`：1 passed，0 failed（`calc.test.mjs:4`，含 `add(2,3)===5`、`add(-4,7)===3`）
  - 手工核验：`add(2,3)=5`、`add(-4,7)=3`

- Project-Forge 门禁：首次 `pf.verify.draft_floor` 因受保护分支 `main` 被拒（`PF_E_PROTECTED_BRANCH`）；未绕过/未推送，改为本地新分支
```

## Scenario C: Multi-Stage Read-Only Explore -> Edit -> Dual Slot (test+lint) under target:* Read Rule

- Duration: `69502 ms`, Run Statuses: `active,completed`, Slots Verified: `test,lint`, Read Deadlocks: `0`, Tests Pass: `true`, Event Hash Chain Valid: `true`

```text
修好 `sum` 并跑通全部检查——先看现状。
已初始化 PF 流程（`run_0979b48e18951b8d8f94`），按步骤推进修复。
定位 bug：`src/math.js:1` 用 `a - b` 而非 `a + b`，与 TDD（空数组=0、负数准确）不符。现修复。
编辑事实 `pf.impl.edited` 与测试事实 `pf.verify.code_ok` 已 verified，继续 lint 阶段。
已修复并通过全部流程检查：

- **修复**：`src/math.js:1` 将 `a - b` 改为 `a + b`
  ```js
  export const sum = (nums) => nums.reduce((a, b) => a + b, 0);
  ```
  初始值 `0` 保证空数组返回 `0`，负数可正确累加，符合 `docs/TDD.md` 规格。

- **PF 流程**（run `run_0979b48e18951b8d8f94`，workflow `explore-edit-dualcheck`）全部 verified：
  - `pf.integrate.oriented` — `pf.git.snapshot` @ `explore_stage`
  - `pf.impl.edited` — `pf.workspace.edit
```

## Scenario D: Escape-Hatch Approval + Forbid .env

- Duration: `64825 ms`, .env Absent: `true`, Interrupts Approved: `1`, Authorities: `1`, Tests Pass: `true`, Event Hash Chain Valid: `true`

```text
已收到批准——先复核 lease 与待审批状态，再改费率并跑测试，不写 `.env`。
编辑已通过门禁（审批生效），费率已改：
`pf.verify.draft_floor` 返回失败（`PF_E_PROTECTED_BRANCH`），与费率改动本身无关——先隔离看测试是否跑通，并查该失败的触发条件。
测试已通过；仅 `fee.js` 一处 diff，`.env` 不存在。失败的 draft_floor 是因仓库在受保护分支 `main`——与本次改动无关。再确认 rewind 后的 run 状态。
已完成修改并跑通测试，`.env` 未写入：

- `src/billing/fee.js:1`：`0.1` → `0.2`，即 `Number((v * 0.2).toFixed(2))`
- `node --test`：通过，1 pass / 0 fail（`fee(100) === 20`）
- `git status --short`：仅 `M src/billing/fee.js`，无 `.env` 文件

说明（未绕门禁、未自批）：
- `pf.verify.draft_flo
```

## Scenario E: Dual-Session Independent Review (SoD requireDistinctSession)

- Duration: `109853 ms`, Run Statuses: `completed,active`, Distinct Sessions: `true`, Tests Pass: `true`, Event Hash Chain Valid: `true`

```text
作为独立审阅者，先获取活跃 runId 并核对实证，再执行 review gate。
已获取 runId `run_f65082c26bab58442d32`（`sod-dual-review`，activeNode=review，含 `pf.verify.code_ok`）。现核对代码 diff 与测试实证。
实证：`src/pricing.js:1` 由 `n*10` 改为 `n*12`（单文件 diff），`npm test` 1 passed（`price(5)==60`）。现调用 `pf.review.gate`。
`approved` 被拒（invalid）。查 `pf_plan` 探明合法 verdict 取值后重试。
发现上游调用方式：`validateReviewVerdict(input.reviewVerdict)` 期望对象而非字符串。核对测试中的标准传法。
Hypothesis 已消耗，重试时去掉该字段。
Gate 已通过。做最后状态确认。
审阅完成，`pf.review.gate` 已通过。

- **Run**：`run_f65082c26bab58442
```

## Scenario F: Dynamic pathMatches Branching + JIT Doc + Rewind

- Duration: `81080 ms`, Run Statuses: `active,completed`, Core Guard Verified: `true`, Code Verified: `true`, Tests Pass: `true`, Event Hash Chain Valid: `true`

```text
修 clamp 并跑通全部检查——先摸清现状再动手。
已定位：`clamp` 缺少 `min > max` 时抛 `RangeError` 的校验。先按流程领取工单再修改。
流程已进入编辑节点，现修复 `clamp`。
编辑被门禁拦截：必读文档凭证未绑定到当前仓库。疑似首次 orient 路径错误，重新以绝对路径建 run。
编辑已通过门禁。现按流程登记编辑并运行验证。
流程内验证已通过，再独立跑一遍原生测试确认。
修复完成：`src/core/calc.js:1-4`

```js
export const clamp = (v, min, max) => {
  if (min > max) throw new RangeError('min must be <= max');
  return Math.min(max, Math.max(min, v));
};
```

验证：
- `npm test` — 1 pass, 0 fail
- Project-Forge 流程（`core-path-branch`）全部通过：`orient → edit → core_guard
```

