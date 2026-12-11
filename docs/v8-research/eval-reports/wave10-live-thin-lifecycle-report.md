# Wave 10 Live OpenCode Thin-Prompt Full-Lifecycle Evaluation

- Date (UTC): `2026-12-11T08:18:39.520Z`
- Model: `opencode/muse-ember-1.1-free#max`
- Isolation: zero host config mutation, OS temp `PF_HOME` & repos cleaned on exit.

## Scenario A: Unattached Repo + Thin Conversational Setup Prompt

- Duration: `50362 ms`, Workspaces: `1`, Runs: `1`, Proposals Queued: `1` (team_config)
- Approved Rules: `1` (total active `1`), Target Repo Clean: `true`, Event Hash Chain Valid: `true`
- Tool Calls: `none`

```text
用 project-forge 配置流程，不动业务代码：先加载技能取规则，再核对 TDD 与测试槽位现状。
已确认 pf 工具（orient/propose/run）。当前目录为 `.../scenario-a/repo`，先 orient 拿 runId 并核对 TDD/npm test 现状。
现状已核实：`docs/TDD.md` 要求改 `src/math.js` 前先读，`package.json:5` 的 test 为 `node --test`，probe 建议槽位 `npm test`。提交前查 pf_propose 的校验示例，避免 payload 形状错。
首次提案被校验拒绝：`StepGraphSpec must be a plain object`，即 `workflow` 不能传字符串。重试时省略 `workflow`，只保留 `workspace.workflowId/slots` 与规则。
提案已接受（draft）。最后核实未改业务代码：检查 git 状态。
已用 project-forge 提交配置提案，未改动业务代码（`git status --porcelain` 为空）。

**提案信息**
- 状态：`accepted: true`，`status: draft`（已排队待人工在 Workbench `#run -> Proposals` 或
```

## Scenario B: Subdirectory Session + Thin Bugfix Prompt + Guard

- Duration: `148579 ms`, Workspaces: `1` (no duplicate workspace), Runs: `1`, Tests Pass: `true`, Event Hash Chain Valid: `true`
- Files Read Stamped: `[["docs/TDD.md",".opencode","../../../../../../Users/FiretrUCK/.dsh/Skills/project-forge/.worktrees/v8-next-arch/src/capabilities/git-sandbox/index.mjs","../../../../../../Users/FiretrUCK/.dsh/Skills/project-forge/.worktrees/v8-next-arch/src/capabilities/verify-gates/index.mjs","../../../../../../Users/FiretrUCK/.dsh/Skills/project-forge/.worktrees/v8-next-arch/src/capabilities/git-sandbox/git-inspect.mjs","../../../../../../Users/FiretrUCK/.dsh/Skills/project-forge/.worktrees/v8-next-arch/src/capabilities/verify-gates/secrets.mjs","..","../cfg.json"]]`, Pre-Tool Hook Blocks: `0`
- Tool Calls: `none`

```text
修复 `add` 并验证测试 — 先检查实现与用例。
已确认错误是减法而非加法；按工作流推进编辑节点。
编辑验证失败提示路径问题 — 检查工作区状态。
该失败与 `.opencode/` 未跟踪文件有关 — 查验证逻辑以确认作用域参数。
本地测试已通过，编辑事实验证成功 — 继续完成守卫验证。
守卫失败可能与刚才的本地排除有关 — 查其检查规则。
原因是当前在受保护分支 `main` 上 — 检查场景配置是否预期新建分支。
工作流已验证完成 — 切回原分支并做最终测试。
已修复 `src/calc.js:1`：

```js
export const add = (a, b) => a + b;
```
原来是 `a - b`。

验证通过：`npm test`（`node --test`）1/1 通过，包含 `add(2, 3) === 5` 与负数用例 `add(-4, 7) === 3`。
```
