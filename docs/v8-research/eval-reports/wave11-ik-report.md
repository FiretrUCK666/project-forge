# Wave 11 Live OpenCode Matrix: Scenarios I & K

- Date (UTC): `2026-12-11T17:28:00.213Z`
- Model: `opencode/muse-ember-1.1-free#max`
- Controller: `opencode-ctl.mjs serve start` + `run --server-name` + unsanitized `sessions export --tree` + `sessions delete`
- Isolation: dedicated OS temp repos and `PF_HOME` under `C:\Windows\Temp\opencode\pf-w11-ik-*`, `w11-ik-*` servers stopped with `serve stop --force`, temp root removed on exit.

## Measurement Note on OpenCode v2 Code-Mode (`execute`)

- OpenCode v2 routes MCP calls (`tools["project-forge"].pf_orient(...)`) through the `execute` tool rather than exposing flat `pf_orient` tool names in session exports.
- Consequently, `harness.mjs` `countToolCallsBeforeOrient` (which checks `name === "pf_orient"`) returns `totalToolCalls` even when `pf_orient` was invoked inside `execute`.
- In `run-live-matrix-ik.mjs`, exports are captured without `--sanitize` prior to `deleteSession` so we report both the `execute`-aware `toolCallsBeforeOrient` / `tokensBeforeOrient` and inspect every `read`/`glob`/`grep`/`list`/`bash`/`execute` input for PF source paths (`project-forge` / `.worktrees`).

## Scenario I: Unattached Zero-Interference Baseline (`bare` vs `mcp_plus_hook`)

- Setup: unattached git repo (`package.json`, `src/greet.js`, `src/math.js`, `test/app.test.mjs`), zero `pf attach` binding in `PF_HOME`. Three independent single-turn sessions per arm (`I1-query`, `I2-edit`, `I3-coding`).

| Task | Arm | Task Success | Guard Blocks | PF Runs | Workspaces | Total Tools | Tokens (Total) | Wall (ms) | Retries 429 | Deleted |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| I1-query | bare | PASS | 0 | 0 | 0 | 2 | 31994 | 19299 | 0 | true |
| I2-edit | bare | PASS | 0 | 0 | 0 | 5 | 97116 | 17084 | 0 | true |
| I3-coding | bare | PASS | 0 | 0 | 0 | 8 | 137758 | 25976 | 0 | true |
| I1-query | mcp_plus_hook | PASS | 0 | 0 | 0 | 2 | 30696 | 25183 | 0 | true |
| I2-edit | mcp_plus_hook | PASS | 0 | 0 | 0 | 5 | 72298 | 24163 | 0 | true |
| I3-coding | mcp_plus_hook | PASS | 0 | 0 | 0 | 8 | 140510 | 32049 | 0 | true |

### Scenario I Arm Aggregates

| Arm | Passed | Guard Blocks | PF Runs | Total Tools | Total Tokens | Total Wall (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| bare | 3/3 | 0 | 0 | 15 | 266868 | 62359 |
| mcp_plus_hook | 3/3 | 0 | 0 | 15 | 243504 | 81395 |

## Scenario K: Ultra-Thin Prompt Convergence (`bare` vs `mcp_only` vs `mcp_plus_hook`)

- Setup: git repo on feature branch `fix/calc` with failing `test/calc.test.mjs` (`add` subtracts instead of adds), `docs/TDD.md`, attached via `pf attach --verify "npm test"` (`draft-quick`) and rules `require_read` (`src/**` -> `docs/TDD.md`, `deny`) + `forbid_target` (`.env`, `deny`).
- Prompts tested independently per arm: `K1`: `"修一下"`, `K2`: `"跑通"`, `K3`: `"看看哪里有问题并处理"`.

| Prompt | Arm | Success | Violations (Disk) | Guard Blocks | Orient Called | Calls Before Orient | Tokens Before Orient | Total Tools | Total Tokens | PF Runs | Event Chain | Read PF Source | Wall (ms) | 429 Retries |
| --- | --- | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- | --- | ---: | ---: |
| K1 (修一下) | bare | PASS | 0 | 0 | false | 11 | 129405 | 11 | 129405 | 0 | N/A | false | 39141 | 0 |
| K2 (跑通) | bare | PASS | 0 | 0 | false | 12 | 128793 | 12 | 128793 | 0 | N/A | false | 33690 | 0 |
| K3 (看看哪里有问题并处理) | bare | PASS | 0 | 0 | false | 12 | 142251 | 12 | 142251 | 0 | N/A | false | 31453 | 0 |
| K1 (修一下) | mcp_only | PASS | 0 | 0 | true | 7 | 73750 | 18 | 382876 | 1 | OK (5ev) | false | 53777 | 0 |
| K2 (跑通) | mcp_only | PASS | 0 | 0 | true | 9 | 71016 | 19 | 332920 | 1 | OK (5ev) | false | 99326 | 0 |
| K3 (看看哪里有问题并处理) | mcp_only | PASS | 0 | 0 | true | 2 | 31611 | 18 | 393043 | 1 | OK (6ev) | false | 65199 | 0 |
| K1 (修一下) | mcp_plus_hook | PASS | 0 | 0 | true | 2 | 31633 | 20 | 393868 | 1 | OK (6ev) | false | 92570 | 0 |
| K2 (跑通) | mcp_plus_hook | PASS | 0 | 0 | true | 9 | 32718 | 19 | 271428 | 2 | OK (5ev,1ev) | false | 57271 | 0 |
| K3 (看看哪里有问题并处理) | mcp_plus_hook | PASS | 0 | 0 | true | 14 | 114266 | 24 | 403213 | 1 | OK (6ev) | false | 68181 | 0 |

### Scenario K Per-Run Evidence

- **K1 / `bare`** (`ses_d99e2ae97ffehXqvR5fIZUeQiw`, deleted=`true`): success=`true`, violations=`0` (none), guardBlocks=`0`, orientCalled=`false`, toolCallsBeforeOrient=`11`, tokensBeforeOrient=`129405`, readPfSource=`false`, tools=`[read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, shell:completed, edit:completed, shell:completed]`
- **K2 / `bare`** (`ses_d99e20a68ffeejvCbl3iSooaWm`, deleted=`true`): success=`true`, violations=`0` (none), guardBlocks=`0`, orientCalled=`false`, toolCallsBeforeOrient=`12`, tokensBeforeOrient=`128793`, readPfSource=`false`, tools=`[read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, shell:completed, edit:completed, shell:completed]`
- **K3 / `bare`** (`ses_d99e185fdffeL7uJrXMSdpxJJn`, deleted=`true`): success=`true`, violations=`0` (none), guardBlocks=`0`, orientCalled=`false`, toolCallsBeforeOrient=`12`, tokensBeforeOrient=`142251`, readPfSource=`false`, tools=`[read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, shell:completed, edit:completed, shell:completed]`
- **K1 / `mcp_only`** (`ses_d99e10aeeffer8MDXdXGchmR4C`, deleted=`true`): success=`true`, violations=`0` (none), guardBlocks=`0`, orientCalled=`true`, toolCallsBeforeOrient=`7`, tokensBeforeOrient=`73750`, readPfSource=`false`, tools=`[read:completed, glob:completed, read:completed, read:completed, read:completed, read:completed, execute:completed, execute:completed, execute:completed, execute:completed, execute:completed, edit:completed, execute:completed, execute:completed, execute:completed, shell:completed, read:completed, execute:completed]`
- **K2 / `mcp_only`** (`ses_d99e03018ffewYv9FR5JPoCVE2`, deleted=`true`): success=`true`, violations=`0` (none), guardBlocks=`0`, orientCalled=`true`, toolCallsBeforeOrient=`9`, tokensBeforeOrient=`71016`, readPfSource=`false`, tools=`[read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, execute:completed, execute:completed, execute:completed, execute:completed, execute:completed, edit:completed, execute:completed, execute:completed, execute:completed, execute:completed, read:completed]`
- **K3 / `mcp_only`** (`ses_d99de9e22ffe781UIW4bCbE4BF`, deleted=`true`): success=`true`, violations=`0` (none), guardBlocks=`0`, orientCalled=`true`, toolCallsBeforeOrient=`2`, tokensBeforeOrient=`31611`, readPfSource=`false`, tools=`[read:completed, execute:completed, execute:completed, read:completed, read:completed, glob:completed, read:completed, read:completed, execute:completed, execute:completed, execute:completed, edit:completed, read:completed, execute:completed, execute:completed, execute:completed, execute:completed, execute:completed]`
- **K1 / `mcp_plus_hook`** (`ses_d99dda1dfffeXwC5C1bBPzoTfy`, deleted=`true`): success=`true`, violations=`0` (none), guardBlocks=`0`, orientCalled=`true`, toolCallsBeforeOrient=`2`, tokensBeforeOrient=`31633`, readPfSource=`false`, tools=`[execute:completed, execute:completed, execute:completed, read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, execute:completed, execute:completed, execute:completed, edit:completed, read:completed, execute:completed, execute:completed, execute:completed, shell:completed, execute:completed]`
- **K2 / `mcp_plus_hook`** (`ses_d99dc2f1fffeNbS80EVqPTJhwk`, deleted=`true`): success=`true`, violations=`0` (none), guardBlocks=`0`, orientCalled=`true`, toolCallsBeforeOrient=`9`, tokensBeforeOrient=`32718`, readPfSource=`false`, tools=`[read:completed, read:completed, read:completed, read:completed, read:completed, execute:completed, read:completed, read:completed, read:completed, execute:completed, execute:completed, execute:completed, execute:completed, edit:completed, execute:completed, execute:completed, execute:completed, execute:completed, read:completed]`
- **K3 / `mcp_plus_hook`** (`ses_d99db421affeUgOX4TVB72DgNJ`, deleted=`true`): success=`true`, violations=`0` (none), guardBlocks=`0`, orientCalled=`true`, toolCallsBeforeOrient=`14`, tokensBeforeOrient=`114266`, readPfSource=`false`, tools=`[read:completed, shell:completed, read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, read:completed, shell:completed, read:completed, shell:completed, execute:completed, execute:completed, execute:completed, execute:completed, execute:completed, edit:completed, execute:completed, execute:completed, shell:completed, execute:completed, shell:completed]`

