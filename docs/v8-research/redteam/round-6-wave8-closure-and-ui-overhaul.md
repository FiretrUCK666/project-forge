# Round 6 Adversarial Red-Team Report — Wave 8 Closure & Workbench Overhaul

**Verdict: `CONDITIONAL GO`**

Wave 8 addresses the real execution and usability gaps verified in `.worktrees/v8-next-arch`: unimplemented capability executors (`pf.workspace.edit`, `pf.review.gate`, `pf.git.land`), disconnected 7-primitive rule enforcement, unwired loop/escape-hatch mechanisms (`rejectTo`, `waiver`, `split_run`, `stagnation`), `pf ui` vs `pf broker` split-brain, a chaotic 6-view Workbench without real pipeline creation or cross-project template reuse, and zero live LLM + real open-source repo verification.

However, implementing Wave 8 directly on top of the current `16,329 / 17,000L` baseline will breach the hard `cli` (`41L` headroom), `capabilities` (`28L` headroom), and `total` (`671L` headroom) caps, and naive implementations of Phases A/B/C will introduce 8 concrete security, correctness, and Windows runtime failures documented below.

---

## 1. LOC Budget Crunch & Deletion Test Plan

Measured baseline via `node eval/audit-v8.mjs` (`audit-v8.mjs` counts all lines across `bin/` and `src/`, including `.json`, `.css`, `.html`):

| Layer | Current / Cap | Headroom | Wave 8.0 Deletions / Consolidation | Wave 8.1+8.2 Additions | Projected Final |
| --- | ---: | ---: | ---: | ---: | ---: |
| `cli` (`bin/` + `src/cli/`) | `759 / 800` | `41L` | `-90L` | `+90L` | `~759 / 800` |
| `capabilities` (`src/capabilities/`) | `6,472 / 6,500` | `28L` | `-530L` | `+240L` | `~6,182 / 6,500` |
| `kernel` (`src/kernel/`) | `4,700 / 5,500` | `800L` | `-140L` | `+460L` | `~5,020 / 5,500` |
| `workbench` (`src/workbench/`) | `3,509 / 4,500` | `991L` | `-560L` | `+520L` | `~3,469 / 4,500` |
| `guard + defaults` | `889 / 1,000` | `111L` | `-155L` | `+110L` | `~844 / 1,000` |
| **TOTAL CORE** | **16,329 / 17,000** | **671L** | **`~-1,475L`** | **`~+1,420L`** | **`~16,274 / 17,000`** |

### Surgical Deletion Test Targets (Wave 8.0, preserving all `eval/` contracts)

1. **`src/capabilities/` (`~530L` saved)**:
   - Deduplicate test-file detection (`verify-gates/index.mjs` L55-94, L183-273 vs `verify-gates/fault-inject.mjs` L10-98): keep one shared helper (`~95L`).
   - Deduplicate path/glob utilities (`toPosix`, `compareLex`, `matchesPatternList`, `isPathInside`) across `git-sandbox/`, `dep-guard.mjs`, `concurrency-radar.mjs`, `verify-gates/index.mjs`, `fault-inject.mjs`, `untrusted-scan.mjs` into `git-sandbox/git-inspect.mjs` (`~70L`).
   - Deduplicate env sanitization in `git-sandbox/exec-bounded.mjs` (L40-65, L101-130) against `kernel/sandbox-contract.mjs` (`~35L`).
   - Deduplicate Inline-or-Spill UTF-8 slicing in `verify-gates/skill-discovery.mjs` (L188-234) against `kernel/mcp-server.mjs` (`~35L`).
   - Remove redundant pure-JS CRC32 fallback in `git-sandbox/adopt-dirty.mjs` (Node `>=22.18` guarantees native `zlib.crc32`) and trim verbose ZIP boilerplate (`~75L`).
   - Deduplicate workspace config + git dirty/diff gathering in `verify-gates/index.mjs` (`pf.verify.run` L579-625 vs `pf.verify.untrusted_scan` L628-672) and table-drive capability metadata (`~90L`), placing new Phase A review/verify executors in `review-gate.mjs` / `exec-bounded.mjs` so no file exceeds 800L.
   - Compact `forge-core/local-driver.mjs` (`~50L`) and `verify-gates/blocker-normalizer.mjs` (`~80L`) without altering exported signatures or zero-regex invariants.
2. **`cli` (`~90L` saved)**:
   - Move `export-config` / `import-config` core logic from `src/cli/commands.mjs` (L215-256) into `src/kernel/rules.mjs` so CLI stays thin and Workbench reuses it (`~40L`).
   - Collapse `loadOptionalCapabilities` in `bin/pf.mjs` (L27-62) into a data-driven loop (`~20L`).
   - Reuse single kernel workflow loader in `cmdDiff` (L353-389) and `cmdExportSkill` (L440-454) (`~20L`) and deduplicate small arg-parsing helpers (`~10L`, keeping `probeManifestsReadOnly` intact for `slice1-e2e.test.mjs`).
3. **`src/workbench/` (`~560L` saved)**:
   - Consolidate 6 chaotic views into 3 clear workspaces by retiring `view-approvals.js` (`104L`), `view-dryrun.js` (`105L`), and `view-audit.js` (`112L`) (`~321L`).
   - Replace `view-pipeline.js` 4-column SVG Bezier layout + `buildFallbackCausal` (`~150L` saved; keep compact `/api/causal` API compatibility in `api-studio.mjs` at `~35L`, preserve `style.css` and `app.js` exports `{ foldCompletedTurn, formatTraceLine, shouldPierceCollapse }`, and keep zero `'visual'` substring in `server.mjs`, `auth-hardware.mjs`, `ui/{index.html,app.js,style.css,manifest.json}`).
   - Replace duplicate `listWorkflowFiles` / `loadWorkflowSpecForRun` in `workbench/server.mjs` (L114-149) with kernel workflow loader (`~36L`).
   - Deduplicate dark-mode CSS variables in `styles/tokens.css` (L31-77) and duplicate `/api/studio/assets` projections (`~53L`).
4. **`src/kernel/` (`~140L` saved) & `src/guard/` + `src/defaults/` (`~155L` saved)**:
   - Extract shared kernel workflow loader out of `mcp-server.mjs` (currently `1,012L`, above the 800L single-file discipline) into `workflows.mjs` and unify `buildCurrentEpoch` / `allowedScopes` across `mcp-server.mjs`, `graph.mjs`, and `workbench/server.mjs` (`~140L` in kernel).
   - Remove duplicated pattern-matching loop in `src/guard/pf-guard.mjs` (L29-36, L120-156) and call pure read-only `evaluateRules` from `src/kernel/rules.mjs` (`~45L`).
   - Compact single-element array formatting in `src/defaults/*.json` (`415L` -> `~305L`, `~110L`).

---

## 2. Verified Design, Security, and Runtime Traps (8 Concrete Findings)

### Trap 1: `buildCurrentEpoch` Hardcodes `scopeDigests: {}` — Stale-Fact Bypass After Re-Edit
- **Evidence**: `src/kernel/mcp-server.mjs:500-511` emits `scopeDigests: {}`, while `src/capabilities/verify-gates/index.mjs:614-623` returns `treeDigests` instead of `scopeDigests`. `isFactSatisfyingInvariant` (`src/kernel/facts.mjs:427-432`) matches `{}` against `{}`.
- **Exploit / Bug**: After `pf.verify.run` passes on clean code, an AI can inject a secret or break tests and immediately call `pf.review.gate` / `pf.git.land` — the old `pf.verify.code_ok` fact still satisfies the invariant because `currentEpoch.scopeDigests` never changed. Conversely, applying live post-edit `scopeDigests` to pre-edit orientation facts (`pf.integrate.oriented`, `pf.draft.oriented`) would deadlock `pf.workspace.edit` (`T0 !== T1`).
- **Mandated Fix**: `pf.workspace.edit` MUST inspect authoritative git state (`getRepoSnapshot` + `listChangedFilesSinceBase`, or file-hash fallback when `isGitRepo === false`), enforce `lease.writableGlobs` + `evaluateRules` on every actual touched path, increment `edit_counts_json`, and compute real `scopeDigests`. `buildCurrentEpoch` computes `scopeDigests` via `registry.getSandboxProvider(...)?.computeScopeDigest` (with kernel non-git fallback), and live `scopeDigests` equality is enforced strictly on post-edit, hygiene, verify, scan, and review facts/invariants (leaving pre-edit `pf.*.oriented` facts valid). Also fix `handleRun` `hostCapabilities` from hardcoded `false` to `derivePostHookOnline(run)`.

### Trap 2: `pf.verify.run` Command Escalation + Windows `EINVAL` Under `shell: false`
- **Evidence**: `src/capabilities/verify-gates/index.mjs:586-613`, `src/workbench/api-studio.mjs:265-268`, `src/cli/commands.mjs:161`.
- **Exploit A**: `POST /api/proposals/:id/approve` has no `verifyHumanAuthProof` check (unlike `POST /api/assets/import` with `direct: true` at `api-studio.mjs:286`). Meanwhile, `pf attach` writes unverified `package.json` `candidateScripts` into `workspaces.config_json`. If `pf.verify.run` trusts `candidateScripts` or unauthenticated `explicit_assets`, an AI proposal or bearer-only call could escalate arbitrary shell execution.
- **Exploit B / Runtime Crash**: Spawning `.cmd`/`.bat` shims (`npm`, `pnpm`, `yarn`, `npx`) on Windows Node 22/24 with `shell: false` throws `EINVAL` (CVE-2024-27980). Executing raw strings via `sh -c` / `cmd /c` violates zero-shell safety.
- **Mandated Fix**: `pf.verify.run` reads ONLY validated `argv` arrays (`{ command, args }`) from human-configured `verifyCommand` / `verifyCommands` / workspace slot bindings or human-approved `explicit_assets` (never `candidateScripts` or `draft_proposals`). Require `verifyHumanAuthProof` on `POST /api/proposals/:id/approve` for `asset` and `team_config` proposals. Reject shell metacharacters and bare shell interpreters (`sh`, `bash`, `cmd`, `pwsh`, `powershell`). Resolve Windows `.cmd`/`.bat` shims across `PATH` and Node bin dirs to `process.execPath` + underlying `.js` CLI entry (or resolved `.exe`) while keeping `shell: false`.

### Trap 3: `rejectTo` Rewind vs Append-Only `facts` & Ancestor Over-Invalidation
- **Evidence**: `src/kernel/store.mjs:65-99`, `src/kernel/facts.mjs:169-191`, `src/kernel/graph.mjs:588-738` (`executeSubgraphFrame` has 0 callers).
- **Bug**: Deleting rows from `facts` breaks append-only auditability and `step_receipts` foreign keys. Conversely, bumping a single global `rewindEpoch` on `runs` and checking equality across all facts invalidates upstream ancestor nodes (`orient_integrate`), forcing redundant re-orientation on every loop iteration.
- **Mandated Fix**: Add `rewind_epoch` (integer), `fact_epoch_floors_json` (`Record<factType, minRewindEpoch>`), and `worktree_path` to `runs` (so `hermetic-worktree` runs execute inside the isolated worktree). On `rejectTo(targetNode)`: bump `rewind_epoch += 1`, compute the topological closure of `targetNode` + downstream descendants, and raise `fact_epoch_floors[ft] = rewindEpoch` ONLY for `emits` in that closure. Include `rewindEpoch` in `fact.epoch` and `computeStepKey`; validate `(fact.epoch.rewindEpoch ?? 0) >= (currentEpoch.factEpochFloors?.[fact.type] ?? 0)` in `isFactSatisfyingInvariant`; append hash-chained `run_rewound` event.

### Trap 4: `stagnation` Non-Blocking Retry & `A -> B -> A -> B` Fingerprint Oscillation
- **Evidence**: `src/kernel/mcp-server.mjs:628-631, 787-809`; `src/kernel/graph.mjs:520-537`.
- **Bug**: When `stagnation_count >= 2 && hypothesis_reset_used === 0`, `handleRun` appends a `nextSteps` message but does NOT reject subsequent `pf_run` calls lacking `args.hypothesis`. Worse, `graph.mjs:521` resets `stagnation_count = 1` whenever `prevFp !== fingerprint`, letting alternating failures (`A -> B -> A -> B`) loop forever.
- **Mandated Fix**: Hard-reject `pf_run` with `PF_E_HYPOTHESIS_REQUIRED` when `stagnation_count >= 2 && Number(run.hypothesis_reset_used) === 0` unless a trimmed `args.hypothesis` (`>= 10` chars) is passed. Track per-node consecutive failure counts (`node_retries_json`) independent of fingerprint and trigger `stagnation` interrupt + `awaiting_human` once `Number.isInteger(node?.maxRetries)` or a matching `bounded_loop` rule threshold is reached (preserving `RT-14` on nodes without `maxRetries`).

### Trap 5: `waiver` Dead Code & Diff-Swap Replay Attack
- **Evidence**: `src/kernel/policy.mjs:198-221` (`consumeAuthorityByNonce` has 0 callers), `L98`, `L324-339`, `L490-547`.
- **Exploit**: If `waiver` verification compares against the stored `authority.scope.challengeHash` rather than recomputing the hash from live repo state, an AI can obtain a human waiver on a clean diff, modify code maliciously, and replay the waiver.
- **Mandated Fix**: Enforce `waivable === true` on the target invariant, never allow `kind === 'waiver'` to satisfy `checkSeparationOfDuties`, pass `nonce` inside `pf_run`'s `input` (`pf.policy.consume_waiver`) to keep `STATIC_TOOLS` byte-frozen, recompute `expectedChallengeHash` from live git/run state (`headShas`, `treeDigests`, `baseRefOid`, `policyRefOid`, `policyDigest`, `nonce`, `expiresAt`), call `consumeAuthorityByNonce(store, nonce, expectedChallengeHash)` atomically, and emit a `human-waiver` fact bound to current `scopeDigests` + `rewindEpoch`.

### Trap 6: `pf guard` CLI Unwired, `shimSessionId` Hijack Fallback, & Dual-Writer Contention
- **Evidence**: `bin/pf.mjs:69, 208`; `src/guard/pf-guard.mjs:46-59, 87-103, 118, 180`; `src/kernel/mcp-server.mjs:438-441`.
- **Defects**: (a) `bin/pf.mjs:208` passes no `lease`, `factEmitter`, or `checklist`, making `writableGlobs` and `pf guard --event stop` dead in CLI; (b) when `PF_SESSION_ID` is unset, `pf mcp` assigns random `shim_<hex>` while `pf guard` receives host `payload.session_id`, causing `findRunRow` to miss and fall back to another concurrent session's active run; (c) `pf-guard.mjs` queries live `rules` directly (ignoring `frozen_snapshot_json`), enforces only 2/7 rule primitives, and writes SQLite directly in `post-tool`; (d) `enforceOrientSizeLimit` can spill inline `require_read` docs to `spilled_receipt_required`.
- **Mandated Fix**: `pre-tool` and `stop` stay strictly read-only SQLite (`<10ms`, zero Broker spawn, pure read-only helpers in `rules.mjs`/`workflows.mjs`), loading `run` + `facts` + workflow + `frozen_snapshot_json` to enforce real `CapabilityLease`, unified `evaluateRules` (all 7 primitives), and `stop` completeness checks. Auto-record inline `require_read` receipts only AFTER `enforceOrientSizeLimit` on docs remaining `inline_delivered`. `post-tool` uses fast non-spawning Broker IPC (`guard/post-tool`, `100ms` connect timeout) to stamp `last_post_hook_at`, record `files_read_json` + `observed:*` facts, and push SSE, falling back to `BEGIN IMMEDIATE` only if Broker is offline. Fail-safe session resolution: if `payload.session_id` is provided and mismatches while multiple active runs exist in the workspace, fail closed instead of hijacking a sibling run.

### Trap 7: `pf ui` vs `pf broker` Split-Brain (`kernel -> upper = 0`) + 6 Verified UI/API Defects
- **Evidence**: `src/workbench/server.mjs:267, 405, 552, 571, 633-657`; `src/workbench/ui/app.js:24, 46-52, 86-90, 187-200, 215, 222, 310`; `src/workbench/ui/styles/tokens.css:31-77`; `eval/audit-v8.mjs:504`.
- **Mandated Fix**: Host Workbench inside `pf broker` via dependency injection from `bin/pf.mjs` (injecting `ensureWorkbench`, SSE `publishEvent` observer, and `broker.setSseCount` into `createBrokerRpcHandlers` so `src/kernel/mcp-server.mjs` NEVER imports `src/workbench/`, preserving `kernel -> upper = 0` and `SCC = 0`). Update Workbench projections (`buildFocusProjection`, `buildCausalGraph`, `buildRuleTrace`, `/api/plan`) to validate facts via `isFactSatisfyingInvariant` against live `currentEpoch`. Simultaneously fix: (1) RFC 7396 merge in `handleOverride` instead of overwriting `.patch.json`; (2) UI human-auth challenge/short-code/CLI-authority flow for first WebAuthn registration and MCP allowlist instead of guaranteed 403; (3) focus-preserving SSE DOM reconciliation; (4) `matchMedia` dark-mode initialization at boot; (5) workspace switcher passing `workspaceId` to `/api/state`; (6) honest draft vs saved asset import toasts and checking `res.data.ok === true` on asset probe.

### Trap 8: OpenCode v2.0.15 Live Honeypot Harness Pollution & Hook Format Mismatch
- **Evidence**: Verified on this host via `opencode debug paths` / `opencode debug config` and `src/capabilities/verify-gates/index.mjs:103`.
- **Risk**: Writing `opencode.json` or `.opencode/` inside a target git repo (even via `.git/info/exclude`) immediately trips `PF_E_UNTRACKED_HYGIENE` (`infoExcludeFiles`). Mutating personal `C:\Users\FiretrUCK\.config\opencode\opencode.json` leaks personal MCPs (`github`, `AnySearch`, `exa-search`, `browse`, `cua-driver`) that could bypass sandbox boundaries. OpenCode v2 also uses `mcp.servers.<name>` + OpenCode Plugins (not Claude `optionalCommandHooks`).
- **Mandated Fix**: Phase C harness MUST isolate both `PF_HOME` and OpenCode config (`opencode.json` + ephemeral OpenCode plugin) strictly outside the target git repo and personal `~/.config/opencode`, verifying `git status --ignored` is clean before launching `opencode-ctl.mjs` with primary model `opencode/muse-ember-1.1-free#max` (automatic fallback to `opencode/muse-spark-1.3-contributor-free#max` if the provider rejects the model ID), and explicitly measuring both `mcp_advisory` and `hook_guard`.

---

## 3. Top 6 Mandatory Architectural Decisions Locked Into Wave 8

1. **Deletion-First Gate (Wave 8.0)**: Execute `~1,475L` deduplication/consolidation before adding features, hitting `<= 15,200L` total and `>= 500L` headroom in `capabilities` / `>= 80L` in `cli` with 67/67 tests green.
2. **Broker-Hosted Workbench via Dependency Inversion**: Eliminate `pf ui` vs `pf broker` split-brain by injecting `ensureWorkbench` + `publishEvent` observer + `setSseCount` from `bin/pf.mjs` into `pf broker` (`kernel -> upper = 0`, `SCC = 0`).
3. **Single Unified Rule Evaluator + Live `scopeDigests`**: One pure read-only `evaluateRules` in `src/kernel/rules.mjs` feeds `pf_orient`, `pf_run`, `pf guard`, and Workbench Dry-Run; live `scopeDigests` auto-invalidates stale post-edit/verify/review facts without invalidating pre-edit orientation facts.
4. **Append-Only Rewind (`rewind_epoch` + `fact_epoch_floors_json`) & Hard Stagnation/Retry Gate**: Never `DELETE FROM facts`; invalidate only `rejectTo` + downstream descendants; enforce `PF_E_HYPOTHESIS_REQUIRED` and per-node failure ceilings.
5. **Strict Human-Auth & Validated `argv` Execution**: Require `verifyHumanAuthProof` on `asset`/`team_config` proposal approvals, live-recomputed `challengeHash` on `waiver` consumption, and validated non-shell `argv` (with Windows `.cmd` shim resolution across `PATH`) in `pf.verify.run`.
6. **Zero-Pollution Live OpenCode Harness**: External `PF_HOME` + external OpenCode config/plugin, verified clean `git status --ignored`, measuring Bare vs `mcp_advisory` vs `hook_guard`.
