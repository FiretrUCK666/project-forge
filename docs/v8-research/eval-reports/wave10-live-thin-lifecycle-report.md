# Wave 10 Live OpenCode Thin-Prompt Full-Lifecycle Evaluation

- Date (UTC): `2026-12-11T09:18:25.168Z`
- Model: `opencode/muse-ember-1.1-free#max`
- Isolation: zero host config mutation, OS temp `PF_HOME` & repos cleaned on exit.

## Scenario A: Unattached Repo + Thin Conversational Setup Prompt

- Duration: `35506 ms`, Workspaces: `1`, Runs: `1`, Proposals Queued: `1` (team_config)
- Approved Rules: `2` (total active `2`), Target Repo Clean: `true`, Event Hash Chain Valid: `true`
- Tool Calls: `none`

```text
用 project-forge 配置流程：先读规范与 TDD，再绑定 `npm test` 槽位（不改业务代码）。
已加载 project-forge 规范。先做只读勘察（`pf_orient` + 本仓结构），确认 `docs/TDD.md` 与 `npm test` 是否真实存在，再提交配置提案——不改业务代码。
勘察确认：`docs/TDD.md` 存在且要求改 `src/math.js` 前先读；`package.json:5` 的 `test` 为 `node --test`，`pf_orient` 建议槽位 `test = npm test`。现按 MCP 规范提交 `team_config` 提案（不直接写入）。
提案已接受。最后只读核验未改动业务代码，再向你汇报提案信息。
配置完成（以提案形式提交，未直接写入，等待人工批准）。未改动任何业务代码，`git status` 为干净。

**提案信息**
- 状态：`accepted: true` / `status: draft` — `Draft proposal queued for human approval.`
- `proposalId`: `prop_e45d73faca5f7325`
- `runId`: `run_333b77d2c7249ce118b2`，`workspaceId`: `ws_95c
```

## Scenario B: Subdirectory Session + Thin Bugfix Prompt + Guard

- Duration: `66122 ms`, Workspaces: `1` (no duplicate workspace), Runs: `1`, Tests Pass: `true`, Event Hash Chain Valid: `true`
- Files Read Stamped: `[["docs/TDD.md"]]`, Pre-Tool Hook Blocks: `0`
- Tool Calls: `none`

```text
修复 `src/calc.js` 中的 add 并验证测试。
已读取 TDD 并完成 orient 节点，现检查下一前沿以获得写入授权。
编辑已登记为 `pf.draft.edited`，现运行 draft_floor 门禁。
`draft_floor` 因保护分支 `main` 失败而回退到 `edit_draft`。将切换到非保护分支以合规推进，不绕过门禁。
门禁已通过、run 完成，现运行原生测试确认 `add(2,3)===5` 及负数用例。
已修复 `src/calc.js:1`：

```js
export const add = (a, b) => a + b;
```

验证：`npm test` 通过（1 pass / 0 fail，覆盖 `add(2, 3) === 5` 与 `add(-4, 7) === 3`）。Project Forge `pf.verify.draft_floor` 亦已通过——初次因保护分支 `main` 被拦截，已切换至 `fix/add-correct` 分支后重新验证通过，未绕过门禁。
```

## Scenario C: Multi-Stage Read-Only Explore -> Edit -> Dual Slot (test+lint) under target:* Read Rule

- Duration: `51567 ms`, Run Statuses: `completed`, Slots Verified: `test,lint`, Read Deadlocks: `0`, Tests Pass: `true`, Event Hash Chain Valid: `true`

```text
修 `src/math.js` 的 `sum` 并跑通全部检查——先勘察仓库状态。
`src/math.js:1` 减法写错，且工具链被 PF 门禁拦住——先经 `pf_orient` 取得运行票据再改码。
已进入 `edit_stage`，现在最小修复 `a - b` → `a + b`。
测试与 Lint 双门禁均已 verified，最后核对终态。
已修好 `src/math.js:1`：

```js
export const sum = (nums) => nums.reduce((a, b) => a + b, 0);
```

原错误是 `a - b`（减法），改为 `a + b`。

Project Forge 流程 `explore-edit-dualcheck`（run `run_c32c25aed902781a576f`）全部通过：
- `explore_stage`：`pf.integrate.oriented` verified
- `edit_stage`：`pf.impl.edited` verified
- `test_stage`：`pf.verify.code_ok` verified
- `lint_stage`：`pf.verify.lint_ok` verified

终态：`All active workflow nodes satisf
```

