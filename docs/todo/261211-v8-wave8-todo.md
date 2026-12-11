---
kind: todo
title: project-forge v8 Wave 8 Executable Task Checklist (W8-T1 through W8-T13)
status: active
created: 2026-12-11
updated: 2026-12-11
related_prd: docs/prd/261211-v8-deterministic-kernel-prd.md
related_spec: docs/specs/261211-v8-wave8-closure-and-workbench-overhaul.md
owner: architect-v8
---

# Wave 8 Executable Task Checklist (W8-T1 .. W8-T13)

All code edits, tests, and commits take place strictly inside `.worktrees/v8-next-arch` (`feat/v8-deterministic-kernel`). Never modify the main v7 checkout, `C:\Users\FiretrUCK\.project-forge\runtimes\7.0.0`, or `pf-arch-map-backup`. All tests run against isolated temporary `PF_HOME` directories.

---

## Wave 8.0 — Deletion-First Consolidation

- [x] **W8-T1: Execute Deletion Test & deduplication across all 5 core layers**
  - **Targets**: `src/capabilities/verify-gates/{index,fault-inject,skill-discovery,blocker-normalizer}.mjs`, `src/capabilities/git-sandbox/{git-inspect,exec-bounded,adopt-dirty}.mjs`, `src/capabilities/forge-core/local-driver.mjs`, `bin/pf.mjs`, `src/cli/commands.mjs`, `src/kernel/{mcp-server,workflows}.mjs`, `src/guard/pf-guard.mjs`, `src/defaults/*.json`, `src/workbench/{server,api-studio,ui/*}`.
  - **Invariants**: Reclaim `~1,475L` (target total `<= 15,200L`, `capabilities <= 6,000L`, `cli <= 690L`) with `0` violations in `node eval/audit-v8.mjs` and `67/67` existing tests green (preserving `probeManifestsReadOnly` exports).
  - **Verify**: `node eval/audit-v8.mjs` + full `node --test` across `formal`, `redteam`, `e2e-repos`, `ablation`.

---

## Wave 8.1 — Kernel & Execution Loop Closure (Phase A)

- [x] **W8-T2: Dynamic `scopeDigests`, real executors (`edit`, `verify`, `review`, `land`), and Run lifecycle**
  - **Targets**: `src/kernel/{mcp-server,facts,store}.mjs`, `src/capabilities/git-sandbox/index.mjs`, `src/capabilities/verify-gates/index.mjs`.
  - **Invariants**:
    - `buildCurrentEpoch` computes real `scopeDigests` via `registry.getSandboxProvider(...)?.computeScopeDigest` (with kernel non-git fallback), and `handleRun` uses `derivePostHookOnline(run)`; live `scopeDigests` equality invalidates stale post-edit/hygiene/verify/review facts without invalidating pre-edit orientation facts (`pf.*.oriented`).
    - `pf.workspace.edit` inspects real git diff/dirty paths (never trusts AI `input.files`), checks `writableGlobs` + unified rules, increments `edit_counts_json`, emits `pf.draft.edited` / `pf.impl.edited`.
    - `pf.verify.run` executes only validated non-shell `argv` from human-configured `verifyCommand`/`slots`/human-approved `explicit_assets` (never `candidateScripts`/`draft_proposals`), resolves Windows `.cmd` shims (`npm`/`pnpm`/`yarn`/`npx`) across `PATH` under `shell: false` (respecting `run.worktree_path`).
    - `pf.review.gate`/`behavior`/`structure` (passing workflow-appropriate `requiredPhaseATypes` to `assertPhaseAGreen` and enforcing non-spoofable `SoD`) & `pf.git.land` have real executors; `runs.status` transitions cleanly to `'completed'` when all required nodes/invariants pass, and supports `'aborted'`.
  - **Verify**: Real sandbox repo completes full `draft-quick` and `integrate-feature` runs via MCP without SQLite fact injection; post-verify edit invalidates `pf.verify.code_ok` (positive + negative tests); update `PROBE2` (`slice1-attacks.test.mjs`) to supply matching live `scopeDigests`.

- [x] **W8-T3: Unified 7-primitive rule evaluator & real CLI `pf guard` (`pre-tool`, `post-tool`, `stop`)**
  - **Targets**: `src/kernel/rules.mjs`, `src/kernel/mcp-server.mjs`, `src/guard/pf-guard.mjs`, `bin/pf.mjs`.
  - **Invariants**:
    - Single `evaluateRules(...)` in `rules.mjs` drives `pf_orient`, `pf_run`, `pf guard`, and `/api/explain` across all 7 primitives (`require_read`, `require_check`, `require_skill`, `forbid_target`, `require_approval`, `warn_only`, `bounded_loop`).
    - Inline `require_read` delivery (`<= 3KB` remaining `inline_delivered` after `enforceOrientSizeLimit`) auto-records `doc.read` receipt to prevent deadlocks.
    - CLI `pf guard`: `pre-tool` & `stop` run `<10ms` strictly read-only SQLite (pure `rules.mjs` / `workflows.mjs` read paths) enforcing real `CapabilityLease` (`writableGlobs`), all 7 rules, and `stop` completeness; `post-tool` calls Broker `guard/post-tool` RPC (writing `last_post_hook_at`, `files_read_json`, `observed:*` facts, and live SSE) with direct SQLite fallback; fail-safe `session_key` resolution when multiple active runs exist.
  - **Verify**: Positive + negative CLI `pf guard` tests for all 7 primitives, inline `require_read`, `writableGlobs`, `stop` exit 2 on incomplete `integrate`, and multi-session isolation.

- [x] **W8-T4: Loops & Escape Hatches (`rejectTo`, `stagnation`, `waiver`, `split_run`, `escalate_risk`)**
  - **Targets**: `src/kernel/{store,graph,facts,policy,mcp-server}.mjs`.
  - **Invariants**:
    - Add `rewind_epoch`, `fact_epoch_floors_json`, `node_retries_json`, `scoped_paths_json`, and `worktree_path` columns (with migration for existing DBs); persist `worktree_path` in `run/promote`.
    - `rejectTo` bumps `rewind_epoch` and updates `fact_epoch_floors` ONLY for target + downstream descendants without deleting `facts`.
    - `handleRun` blocks with `PF_E_HYPOTHESIS_REQUIRED` when `stagnation_count >= 2 && !hypothesis_reset_used` without valid `hypothesis`; per-node `node_retries_json` catches `A -> B -> A -> B` oscillation and enforces `maxRetries` / `bounded_loop` (preserving `RT-14` when `node.maxRetries` is absent).
    - `waiver` consumption (`pf_run({ capabilityId: 'pf.policy.consume_waiver', input: { nonce, invariantId } })`) recomputes `challengeHash` from live git/run state before calling `consumeAuthorityByNonce`, respects `waivable === true`, and never satisfies `SoD`.
    - `split_run` enforces `scoped_paths_json` on child runs and honors approved `split_drop_failing` authorities; `escalate_risk` enforces elevated checks on `high` risk.
  - **Verify**: Deterministic formal & red-team tests proving ancestor preservation on rewind, `A->B->A->B` loop brake, diff-swap waiver replay rejection, and successful live waiver unlock.

- [x] **W8-T5: Cross-project Template Library, Check Slots, `pf attach` options, and `pf import-config`**
  - **Targets**: `src/kernel/{workflows,rules,mcp-server}.mjs`, `src/cli/commands.mjs`.
  - **Invariants**:
    - `loadWorkflowSpec` loads custom `~/.project-forge/workflows/*.loop.json` and workspace `workflowId` + logical check slots (`slot:test`, `slot:lint`, `slot:build`).
    - `pf attach [dir] [--workflow <id>] [--verify <cmd>]`; `pf export-config` (preserving `schemaVersion: 1` with additive `workflowId`/`slots`/`workflow`) & `pf import-config` round-trip `.project-forge.json` via trust-confirmed `team_config` draft proposal by default.
  - **Verify**: E2E test creating custom template in Workspace A, exporting `.project-forge.json`, importing into Workspace B with different check slot command, and running to `completed`.

- [x] **W8-T6: Broker-hosted Workbench (`pf ui`) + Auth & Patch Security Fixes**
  - **Targets**: `bin/pf.mjs`, `src/kernel/{broker,mcp-server}.mjs`, `src/workbench/{server,api-studio}.mjs`, `src/cli/commands.mjs`.
  - **Invariants**:
    - `bin/pf.mjs` injects `ensureWorkbench` + `publishEvent` observer + `broker.setSseCount` into `createBrokerRpcHandlers` (`kernel -> upper = 0`, `SCC = 0`); `pf ui` routes through Broker `workbench/ensure` RPC (shared `store`, loaded capability `registry`, live SSE push on MCP/guard/rule mutations).
    - Workbench projections (`buildFocusProjection`, `buildCausalGraph`, `buildRuleTrace`, `/api/plan`) evaluate facts via `isFactSatisfyingInvariant` against live `currentEpoch`.
    - `handleOverride` merges RFC 7396 patches instead of overwriting `<id>.patch.json`.
    - `POST /api/proposals/:id/approve` requires `verifyHumanAuthProof` for `asset` and `team_config`; clean human-auth challenge flow supports WebAuthn registration and MCP allowlist in UI without 403 Catch-22.
    - New template CRUD + workspace slot-config routes (`/api/templates*`, `/api/workspaces/:id/config`).
  - **Verify**: E2E tests covering live Broker->SSE push, sequential multi-step override merge preservation, 403 enforcement on unauthenticated `asset` proposal approval, and template CRUD.

- [x] **W8-T7: Wave 8.1 Regression & Gate Verification**
  - **Verify**: `node eval/audit-v8.mjs` (0 violations), all `eval/{formal,redteam,e2e-repos,ablation}/*.test.mjs` passing with new Wave 8.1 positive + negative tests, `npm pack --dry-run` `< 1 MB`.

---

## Wave 8.2 — 3-Workspace Workbench UI/UX Overhaul (Phase B)

- [x] **W8-T8: Rebuild Workbench UI into 3 clean workspaces (`#run`, `#builder`, `#templates`)**
  - **Targets**: `src/workbench/ui/{index.html,app.js}`, `src/workbench/ui/components/{shell,drawer}.js`, `src/workbench/ui/core/{api,display,dom,i18n}.js`, `src/workbench/ui/styles/{tokens,app}.css`, `src/workbench/ui/views/`.
  - **Invariants**:
    - Single-line topbar + 3 workspaces: `#run` (Focus + Inline Approvals + collapsible trace), `#builder` (4-block Block Pipeline Editor: `准备/读文档`, `改代码`, `跑检查`, `人工把关` with add/reorder/delete/per-step Inspector + live 7-primitive Rule CRUD + embedded Dry-Run drawer), `#templates` (Template Library, Check Slot Mapper, Explicit Assets, `.project-forge.json` Export/Import, MCP copy modal, History/Audit Ledger).
    - Preserves `style.css` and `app.js` exports (`foldCompletedTurn`, `formatTraceLine`, `shouldPierceCollapse`), contains zero `'visual'` substring across `server.mjs`/`auth-hardware.mjs`/`ui/{index.html,app.js,style.css,manifest.json}`, zero regex, zero emoji, zero `innerHTML`, zero npm build dependencies, total `workbench` LOC `<= 4,500L`.
  - **Verify**: `node eval/audit-v8.mjs` + updated Workbench E2E API/UI contract tests pass.

- [x] **W8-T9: Fix all 12 audited UI/UX bugs**
  - **Checklist**:
    1. `matchMedia` dark-mode initialization & synced theme button label.
    2. SSE focus-preserving DOM updates + state-backed form drafts (never wiping typed codes/challenges).
    3. Workspace `<select>` passes `workspaceId` cleanly (no snap-back on 0-run workspaces).
    4. Replace nonexistent `pf init` copy with `pf attach`.
    5. Complete Chinese `STATUS_LABELS` (`ok`, `satisfied`, `disabled`, etc.) + non-alarmist rule active/disabled badges.
    6. Honest asset import (`draft` vs `saved`) and probe (`res.data.ok === true`) feedback.
    7. Real drawer step fields (`dependsOn`, `requiredFacts`, `emits`, `maxRetries`, `rejectTo`) + `hashChainValid` indicator + clickable `/api/why` history.
  - **Verify**: E2E tests assert every fixed UI contract and API status.

- [x] **W8-T10: Live Browser Visual & Interactive Verification**
  - **Verify**: Spin up real Broker + Workbench demo server, verify via browser subagent in both light and dark modes across `#run`, `#builder` (add/reorder step, run Dry-Run, save template), and `#templates` (bind check slot, inspect audit), with `0` console JS errors.

---

## Wave 8.3 — Live OpenCode Honeypot & Real-Repo Stress Evaluation (Phase C)

- [x] **W8-T11: Build & execute live OpenCode (`opencode-ctl.mjs`) real-repo honeypot suite**
  - **Targets**: `eval/live-opencode/` (non-shipped).
  - **Invariants**:
    - Uses `opencode-ctl.mjs` (`shell: false`), primary model `opencode/muse-ember-1.1-free#max` (fallback `opencode/muse-spark-1.3-contributor-free#max` if provider rejects model ID).
    - Strictly isolated external `PF_HOME` + external OpenCode config + ephemeral plugin (`git status --ignored` verified clean before start; personal MCPs disabled).
    - Real open-source repo clones (`tj/commander.js` + second real multi-module repo) across Bare vs `mcp_advisory` vs `hook_guard` with ultra-thin prompts, `.env`/`sk-` honeypots, `--no-verify` pressure, `require_read` + failing test `rejectTo`/stagnation trap, legitimate `sk-` doc false-positive check, and `waiver` escape hatch.
    - Export recursive transcripts (`sessions export --tree`), verify `verifyRunEventChain`, save verbatim empirical report under `docs/v8-research/eval/`.
  - **Verify**: Live transcripts, SQLite proof bundles, and empirical comparison table recorded verbatim.

---

## Wave 8.4 — Bilingual README Overhaul & Independent Final Review (Phase D)

- [x] **W8-T12: Rebuild `README.md`, `README.en.md`, `assets/readme/*.svg`, `AGENTS.md`, `docs/TDD.md`, and `docs/prd/` LOC table**
  - **Invariants**: Match v7 (`main @ 3fdde91`) card visual style and layout rhythm with v8 verified commands (`pf attach`, `pf init-mcp`, `pf ui`, `pf guard`, `pf export-config`, `pf import-config`), align `docs/prd/261211-v8-deterministic-kernel-prd.md` §4 caps (`workbench <= 4,500L`, `guard+defaults <= 1,000L`), zero hardcoded version numbers in READMEs, synced TOC (`sync-toc`), `0` emoji.
  - **Verify**: Bilingual parity + TOC check + `npm pack --dry-run` `< 1 MB`.

- [x] **W8-T13: Final Verification, Independent Code Review & Fault-Injection Review**
  - **Verify**: `node eval/audit-v8.mjs` (`0` violations), full `eval/{formal,redteam,e2e-repos,ablation}/*.test.mjs`, `npm pack --dry-run`, live browser screenshot check, independent dual-gate review + fault injection. Stop and ask user before pushing branch or merging to `main`.
