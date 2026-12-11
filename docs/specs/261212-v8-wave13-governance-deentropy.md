---
kind: spec
title: project-forge v8.0.0 Wave 13 — Anti-Entropy Refactoring, Multi-Session Subagent Governance, Chained Rules, Compaction Resilience & 4-View Workbench
status: active
tier: L3
version: 8.0.0
created: 2026-12-12
updated: 2026-12-12
branch: feat/v8-wave13-governance
slice: wave-13
related_prd: docs/prd/261212-v8-governance-deentropy-prd.md
depends_on:
  - docs/specs/261211-v8-wave8-closure-and-workbench-overhaul.md
owner: architect-v8
---

# project-forge v8.0.0 Wave 13 Technical Specification

## 1. Scope & Exact Layer LOC Budget

Wave 13 hardens kernel determinism, removes accumulated entropy/patches, simplifies Workbench UI into 4 schema-aligned views, installs bidirectional anti-drift gates, and validates the whole engine under extreme multi-file / subagent / compaction stress.

| Layer | Baseline | After Phase A | Target Final | Hard Cap |
| --- | ---: | ---: | ---: | ---: |
| `cli` (`bin/` + `src/cli/`) | `573` | `~565` | `~580` | `800` |
| `kernel` (`src/kernel/`) | `5,265` | `~5,202` | `~5,380` | `5,500` |
| `capabilities` (`src/capabilities/`) | `5,765` | `~5,546` | `~5,580` | `6,500` |
| `workbench` (`src/workbench/`) | `4,412` | `~4,182` | `~4,180` | `4,500` |
| `guard + defaults` | `803` | `~803` | `~890` | `1,000` |
| **TOTAL CORE (`bin/` + `src/`)** | **`16,818`** | **`~16,298`** | **`~16,610`** | **`17,000`** |

Single-file cap: `<= 650L` across every file in `bin/` and `src/`. SQLite remains at `12` tables (`store.mjs` `SCHEMA_SQL` unchanged except additive checks if zero new tables).

File-level LOC headroom strategy (avoiding `> 650L` single-file breaches or layer overflows):
- `src/kernel/`: `store.mjs` drops dead `recordSignal` (`636L -> ~604L`), `workflows.mjs` drops `defaultSpecForLane` (`253L -> ~225L`), deduplicating `primitives.mjs` / `rules.mjs` / `policy.mjs` helpers reclaims ~80L. Cohesive session-binding, `RULE_PHASES` / epoch check, and frontmatter `derivedRules` expansion helpers are extracted cleanly into `src/kernel/session-guard.mjs` (`~140-180L`) so `run-engine.mjs` (`<= 610L`) and `rules.mjs` (`<= 580L`) retain safe margin below `650L` and `src/kernel/` stays `<= 5,500L`.
- `src/workbench/`: retiring `buildCausalGraph`/`/api/causal`, `CAP_CATALOG`, `BLOCK_PRESET_TYPES`, `EXTRA_WORKFLOW_PRESETS`, and replacing the legacy 3-workspace views with manifest-driven `#run`/`#rules`/`#flows`/`#workspace` keeps `app.js <= 520L`, `api-studio.mjs <= 480L`, `projections.mjs <= 480L`, and total `src/workbench/ <= 4,350L`.

---

## 2. Phase A: Deletion-First De-Entropy & Active Bug Fixes

### A1. Active Bug Fixes
1. `src/workbench/api-studio.mjs` (`/api/explain`): compute missing `requiredFacts` using `rf?.minKind ? rf.minKind !== 'host-observed' : rf?.tier === 'universal'`.
2. `src/workbench/ui/app.js` (`applyTemplateToRun`): read `state.templates` (not `state.snapshot?.templates`) and derive `tpl?.spec?.lane`.
3. `src/workbench/ui/components/drawer.js`: replace broken `RULE_KINDS.find((k) => k.id === proposal.kind)` with proposal-kind lookup from manifest/labels; store selected proposal approval scope in `state.proposalScopes[proposal.proposalId]` so SSE refreshes preserve selection.
4. `src/capabilities/verify-gates/review-gate.mjs`: replace hardcoded `allowedTools: ['Read', 'Grep', 'Glob']` with host-neutral `['read', 'search']`; format `validateReviewVerdict` error using `v.codes?.join(', ') || 'invalid'`; require non-empty `reviewVerdict` (do not fall back cleanly when `reviewVerdict` is invalid even if `summary` is passed).
5. `src/workbench/preflight.mjs`: remove phantom `r.kind === 'require_doc'`.
6. `src/workbench/ui/` stale copy: remove v7 `kit/skills` hint and hardcoded `(6)` preset count.

### A2. Deletions & Single-Source Consolidation
1. **Kernel cleanups**:
   - Delete dead `recordSignal()` from `src/kernel/store.mjs` (`-32L`, keeping `signals` DDL).
   - Delete `defaultSpecForLane()` from `src/kernel/workflows.mjs` (`-28L`), auto-resolving `src/defaults/` relative to `import.meta.url` when `defaultsDir` is omitted; pass temp `defaultsDir` in `eval/ablation/synthetic-30.mjs` for its mock workflow.
   - Delete unused `registerCapabilityExecutor()` from `src/kernel/sandbox-contract.mjs` (`-3L`).
   - Share `compareLex`, `parseJson`, `delayMs`, `toPosix`, `isPathInside`, `makeError`, and `FORBIDDEN_KEYS` from `src/kernel/primitives.mjs` and `src/kernel/merge-patch.mjs` across all core files (`facts.mjs`, `policy.mjs`, `doc-delivery.mjs`, `api-overrides.mjs`, `cli-drivers.mjs`, `transport.mjs`, `git-inspect.mjs`, `dep-guard.mjs`, `secrets.mjs`).
   - Import `PRODUCER_RANK` in `rules.mjs` from `facts.mjs`; import `PROPOSAL_KINDS`, `RULE_SCOPES`, `VALID_LANES` into `mcp-server.mjs`; derive `ALLOWED_PROPOSAL_ACTIONS` in `policy.mjs` from `PROPOSAL_ACTIONS`.
2. **Capabilities & Eval cleanups**:
   - Delete 4 non-executable stub capabilities (`pf.sandbox.git`, `verify.secrets`, `verify.hygiene`, `verify.code`) and remove `NON_EXECUTABLE_STUBS` filter from `projections.mjs` & `eval/audit-v8.mjs`.
   - Delete dead `src/capabilities/verify-gates/skill-discovery.mjs` (211L) and remove its re-export in `src/capabilities/verify-gates/index.mjs`; retarget the test block in `eval/e2e-repos/slice2-e2e.test.mjs` to kernel `src/kernel/doc-delivery.mjs`.
   - Delete superseded `eval/audit-slice1.mjs` and `audit:slice1` npm script.
   - Inline structural metadata (`{ group, defaultRole, defaultSandbox, preset, supportsSlot }`) inside `registerCapability({ ..., metadata })` across `src/capabilities/*/index.mjs`.
3. **Workbench cleanups**:
   - Delete `CAP_CATALOG` (`projections.mjs`), `CAPABILITY_OPTIONS`, `BLOCK_PRESET_TYPES`, `EXTRA_WORKFLOW_PRESETS` (`i18n.js`).
   - Align UI `ENFORCEMENT_GRADES` directly on kernel enum keys (`sandbox_lock`, `hook_guard`, `mcp_advisory`).
   - Fold lightweight `invariants`, `deadEnds`, and `stagnation` summary into `buildFocusProjection` and keep any needed `/api/causal` compatibility minimal or update the 2 eval test call sites if `/api/causal` is retired (prefer folding invariants into `buildFocusProjection` and removing dead 4-col frontend calls; update `wave7-guard-studio.test.mjs` & `wave8-templates-workbench.test.mjs` cleanly if `/api/causal` is retired, OR keep a tiny 12-line `/api/causal` shim only if needed). Spec choice: retire dead `buildCausalGraph` + `/api/causal` (`-72L`) and verify `focus` + `rule-trace` in those 2 tests cleanly.

---

## 3. Phase B: Deterministic Subagent Governance, Chained Rules & Compaction Resilience

### B1. Multi-Session Role Binding (`sessionBindings` in `runs.frozen_snapshot_json`)
- **Storage** (0 new SQLite tables):
  ```json
  "sessionBindings": {
    "<sessionKey>": { "role": "coordinator|implementer|reviewer|solo", "boundAt": "<iso>" }
  }
  ```
- **Shared lookup helper**: `findActiveRunBySession(db, workspaceId, sessionKey)` checks `runs.session_key === sessionKey` OR `Object.hasOwn(frozenSnap.sessionBindings || {}, sessionKey)`, returning `{ run, boundRole, ambiguous }` (`ambiguous: true` only when `> 1` active runs exist AND `sessionKey` matches none). Used consistently by `run-engine.mjs`, `broker-rpc.mjs` (`guard/heartbeat`, `guard/post-tool`), and `pf-guard.mjs`.
- **Join & rebind rules (`src/kernel/run-engine.mjs`)**:
  - Explicit `runId` + `callerSessionKey`: bind `sessionBindings[callerSessionKey] = { role }` on first sight; reject rebinding a `reviewer` session to `implementer`/`coordinator` (`PF_E_ROLE_REBIND_DENIED`).
  - Omitted `runId` with `args.role === 'reviewer' || args.role === 'implementer'` when `callerSessionKey` has no own run: if `activeRuns.length === 1` in `workspace_id` and its workflow contains that role, join that run and persist `sessionBindings[callerSessionKey]`. If `activeRuns.length === 0` and `role === 'reviewer'`, return `{ waiting: true }` (`waiting_for_implementer`). If `activeRuns.length > 1`, return `PF_E_AMBIGUOUS_SESSION`.
  - `run/promote` (`broker-rpc.mjs`) & `split_run` (`policy.mjs`) copy caller `sessionKey` onto the new run.
- **Role isolation & generalized SoD**:
  - `pf-guard.mjs` enforces `boundRole === 'reviewer'` as strictly read-only (`role: 'reviewer'`, `writableGlobs: []`).
  - `pf-guard.mjs` enforces `boundRole === 'coordinator'` as strictly read-only (`writableGlobs: []`) whenever ANY edit node sets `requireDistinctSession: true`, `spec.strictRoleIsolation === true`, OR another distinct `implementer` session exists in `sessionBindings`. When NONE of those 3 isolation triggers hold (preserving solo/single-session `integrate` workflows such as `W8-LOOP-1` and `W8-LOOP-3`), `pf-guard.mjs` passes `'implementer'` (rather than `'coordinator'`) to `projectCapabilityLease`.
  - `run-engine.mjs` generalizes `requireDistinctSession: true` to ANY node role (not just `pf.review.*`), comparing `callerSessionKey` against verified facts from any different node role and failing closed with `PF_E_SOD_SAME_SESSION` if a prior different-role fact has a `sessionKey` and `callerSessionKey` is null or equal.

### B2. Chained `skill -> doc -> check`, Rule `phase`, Epoch Check Staleness & `skill://` Refs
- **Rule phases (`src/kernel/rules.mjs`)**:
  - `export const RULE_PHASES = Object.freeze(['any', 'before_edit', 'before_verify', 'before_land', 'on_stop']);`
  - Default phase (applied ONLY when caller passes explicit `phase !== null`): `require_read` / `require_skill` -> `'before_edit'`; `require_check` -> `'before_land'`; `forbid_target` / `require_approval` / `warn_only` / `bounded_loop` -> `'any'`.
  - Phase matching: when `phase === 'on_stop'`, evaluate rules matching `['on_stop', 'before_land', 'any']` so `require_check` (default `'before_land'`) blocks both `git commit/push` AND `handleStop`; all other explicit phases match `[phase, 'any']`.
  - Backward compatibility: when `evaluateRules({ ..., phase = null })` omits `phase`, evaluate ALL matching rules across all phases (keeps `W7-P1`, `W12-T1`, `/api/explain`, `pf_orient` green).
  - Phase mapping in callers:
    - `pf-guard.mjs`: `isWriteCall` passes `phase: 'before_edit'`; `isShellCall` classifies land commands (`git commit`, `git push`, `git tag`, `gh pr create`, `gh pr merge`) via `tokenizeCommandLine` (`before_land`, `action: 'land'`, `targetPaths: ['land', shellCmd, ...editedPaths]`) and other shell commands as `before_edit`; `handleStop` passes `phase: 'on_stop'`, `action: 'land'` when dirty/edited files exist on active `integrate` OR `draft` runs.
    - `run-engine.mjs`: `pf.workspace.edit` -> `'before_edit'`; `pf.verify.*` -> `'before_verify'`; `pf.git.land` / external -> `'before_land'`.
- **Epoch staleness validation**:
  - `src/kernel/facts.mjs`: exempt `doc.read:` and `skill.loaded:` prefixes from code `scopeDigests` invalidation in `isFactSatisfyingInvariant` (only check `lane`, `policyDigest`, `rewindEpoch` floor, and sha match).
  - `src/kernel/rules.mjs`: `evaluateRules` accepts optional `currentEpoch`; when `currentEpoch` is supplied, `hasCheckEvidence` verifies check facts against `currentEpoch` (`lane`, `policyDigest`, `baseRefOid`, `rewindEpoch`, `scopeDigests`).
  - `src/guard/pf-guard.mjs` + `src/kernel/run-engine.mjs`: `handlePostTool` stamps `lastHostWriteAt` into `frozenSnap` (via broker or heartbeat helper) on host write calls, and `run-engine.mjs` stamps `frozenSnap.lastCheckAt[checkName] = nowIso()` whenever a check node or check capability succeeds (handling content-addressed `emitFact` hits after revert+recheck). On `before_land` shell commands or `on_stop` when `require_check` rules exist or `lane === 'integrate'`, fetch live `scopeDigests` via `guard/stop-check` and block with `PF_E_STALE_CHECK` if `lastHostWriteAt` exceeds `max(fact.created_at, frozenSnap.lastCheckAt[checkName])`.
- **Safe `skill://` Doc Refs & Frontmatter Chain Expansion (zero regex)**:
  - `src/kernel/doc-delivery.mjs`: unify `PF_SKILL_DIRS` / `wsCfg.skillDirs` lookup inside `resolvePortableSkill`.
  - Support `skill://<skillId>/<relPath>` (and `skill://global/<id>/<rel>`, `skill://repo/<id>/<rel>`) strictly zero-regex: reject `\0`, `\`, `%2e`, `%2f`, extra `:`, `..`/`.` segments, verify `isSafeId(skillId)` and `fs.realpathSync` confinement inside the resolved skill directory.
  - Parse declarative `requiresDocs` and `requiresChecks` from skill YAML frontmatter (via existing line-based YAML parser) and optional `.pf.json` sidecar via bounded BFS (`maxDepth = 3`, `maxSkills = 16`, `maxDocs = 32`, `maxChecks = 16`). Allow ONLY `slot:<safeId>` or dotted capability/fact identifiers in `requiresChecks`.
  - Inside `pf_orient`, materialize expanded `require_read` (`before_edit`) and `require_check` (`before_land`) rules into `frozenSnap.derivedRules` (kept separate from `frozenSnap.rules` so `rulesDrifted` remains exact), and `resolveEffectiveRules` unions both.

### B3. Cold-Start Gate, Compaction-Resilient `pf_orient` & `pf_artifact` Anti-Gaming
- **Cold-start attached workspace gate (`src/guard/pf-guard.mjs`)**:
  - When `gate.attached && !state.run && !state.ambiguous && !opts.lease && !opts.leaseProvider`, after bypass/protected/rules checks, block ALL `isWriteCall` and mutating VCS shell commands (`git commit/push/reset/checkout/merge/rebase/clean`) with `PF_E_RUN_NOT_ORIENTED` (`exitCode: 2`) instructing `pf_orient({ workspacePath })`, while allowing read-only tools and read-only shell commands (`git status/diff/log`).
  - Also block mutating shell commands when `run.status === 'awaiting_human'` and always include `{ runId, status, activeNodeIds, pendingInterruptShortCodes }` in block stderr.
- **Compaction-resilient `pf_orient` (`src/kernel/mcp-server.mjs`)**:
  - Include `pendingInterrupts` (`shortCode`, `kind`) in `pf_orient` output.
  - Track delivered doc/skill sha + `(atEventSeq, atMs, rewindEpoch, compactionEpoch, artifactRef)` per `(runId, callerSessionKey || '_default')` inside `frozenSnap.orientDelivered`.
  - Emit a compact ~180B recall stub (`deliveryStatus: 'already_delivered_compact'`, `artifactRef`, `headingsPreview`) ONLY on unbroken rapid same-session re-orients (`seqDelta < 6 && ageMs < 180_000 && rewindEpoch unchanged && stagnation === 0 && compactionEpoch unchanged`); always re-inline full content for a new subagent session, after `seqDelta >= 6`, `>= 180s`, rewind/stagnation, or `pf guard --event compact`.
- **`pf_artifact` anti-gaming (`src/kernel/mcp-server.mjs` + `src/kernel/rules.mjs`)**:
  - Reject empty `mode: 'search'` receipts (`matches.length === 0`, returning `receiptPendingReason: 'empty_search_result'`); non-empty `mode: 'search'` receipts (`matches.length > 0`) continue to satisfy search inspection cleanly.
  - For `mode: 'read'`, merge raw blob `[offset, end)` byte intervals in `frozenSnap.artifactReadRanges[artifactRef]` (always measuring raw Buffer bytes, not decoded JS string length), require `coveredBytes >= Math.min(totalBytes, 256)` to issue a receipt (blocking 1-byte peeks while preserving `limit: 256`/`512` tests), attach `{ bytesRead, totalBytes, coverageRatio, fullRead }`, and support `#full` suffix on `require_read` / `require_skill` (`f.payload?.fullRead === true`).

---

## 4. Phase C: Manifest-Backed 4-View Workbench Overhaul (`<= 4,350L`)

1. **Structural Manifest Source**:
   - Upgrade `NODE_SCHEMA_FIELDS` in `src/kernel/graph.mjs` to `NODE_FIELD_SCHEMA` tuples `[key, kind, tier, defaultVal]` (plus `strictRoleIsolation` support), deriving `NODE_SCHEMA_FIELDS`.
   - Expose `GET /api/manifest` in `src/workbench/api-studio.mjs` (retaining `/api/capabilities` alias) returning `{ capabilities, capabilityGroups, nodeFields, ruleKinds, ruleOutcomes, ruleScopes, rulePhases, assetKinds, proposalKinds, interruptKinds, enforcementGrades }`. Keep bilingual display text in `src/workbench/ui/core/i18n.js` so `src/kernel/` stays free of presentation bloat.
2. **Backend Routes (`src/workbench/api-studio.mjs`, `api-overrides.mjs`)**:
   - `POST /api/guard/probe`: executes `runGuardEvent('pre-tool', { cwd: wsRoot }, { pfHome, probe: true })` and returns `{ ok, exitCode, code, postHookOnline, enforcementGrade }`.
   - `GET /api/workspaces/:id/export`: calls `exportWorkspaceConfig(store, wsRoot, { pfHome })`.
   - `POST /api/runs/start` & `POST /api/runs/:id/promote`: starts or promotes runs cleanly from Workbench.
   - `GET /api/authorities` & `POST /api/authorities/:id/revoke`: lists and revokes active approvals/waivers.
3. **4-View UI (`#run`, `#rules`, `#flows`, `#workspace`)**:
   - **`#run` (`view-run.js`)**: 3-step live onboarding (Attach -> Probe Hook -> Start Run), active run header + `Promote to Integrate`, vertical step track + `deadEnds`/stagnation diagnostics + full ledger with localized `PRODUCER_KINDS`, Human Inbox showing actual `machineTruth` fields for all 6 interrupt kinds + SSE-persistent `proposalScopes`.
   - **`#rules` (`view-rules.js`)**: Guided sentence builder (type-aware requirement control + `phase` + allowed `outcome`), 1-click **"Skill -> Doc -> Check" chain wizard**, scope-grouped rules with guarantee pills, workspace-preloaded Dry-Run simulator.
   - **`#flows` (`view-flows.js`)**: Template selector + upstream drift actions (`inspect`/`keep_mine`/`reset_factory`), manifest preset chips, drag-and-drop flow track, primary controls (`capabilityId`, `role`, `rejectTo`, separate `slot` + `sandboxMode`), 30-line manifest-driven advanced loop over `NODE_FIELD_SCHEMA` (with inline JSON error feedback), `<15ms` preflight strip, 3 distinct save actions (preserving `buildSpecFromBlocks` export and updating `eval/e2e-repos/wave9-unification-preflight.test.mjs` import to `view-flows.js`).
   - **`#workspace` (`view-workspace.js`)**: Config editor (attach/detach, mode, lane/workflow, slots, Export/Import `.project-forge.json`), 4-tab asset library (`skill`, `doc`, `script`, `mcp`), Hook Probe button + dual-standard setup drawer + WebAuthn + active `authorities` revocation list.

---

## 5. Phase D: Permanent Anti-Drift Gates J–M, Chinese `docs/TDD.md`, Co-Updated Docs & Verification Suite

Update `eval/audit-v8.mjs` Gates D/F/G/H and add 4 permanent mechanical gates:
- **Gate D (Chinese TDD Parity)** + **Gates F/G/H path alignment**: update Gate D so `docs/TDD.md` may be 100% Chinese without hardcoded English `12 tables` or `v8` strings (verifying all SQLite table names exist in `docs/TDD.md` and any numeric count matches `storeTables.length`); update Gates F/G/H to scan `view-run.js`, `view-rules.js`, `view-flows.js`, `view-workspace.js`.
- **Gate J**: SQLite `CHECK (... IN (...))` constraints in `src/kernel/store.mjs` match kernel enums (`RULE_KINDS`, `RULE_OUTCOMES`, `RULE_SCOPES`, `ASSET_KINDS`, `PROPOSAL_KINDS`, `VALID_VERDICTS`, `VALID_LANES`, `VALID_ISOLATION_MODES`, `VALID_SCOPE_MODES`).
- **Gate K**: Every `src/defaults/*.json` validates cleanly with `validateAndSortGraph`, every `capabilityId` has an executable handler (`typeof cap.execute === 'function'`), every `requiredFacts` uses `minKind`, and every node field is in `NODE_SCHEMA_FIELDS`.
- **Gate L**: Bidirectional set equality (`missing === 0 && extra === 0`) across MCP `STATIC_TOOLS.length === 5` (`SERVER_INSTRUCTIONS.length < 1500` and tool enums vs kernel enums), executable capabilities <-> `i18n.js`, `NODE_SCHEMA_FIELDS` <-> `i18n.js`/builder usage, and `ENFORCEMENT_GRADES`.
- **Gate M**: Expanded Gate B primitive guard, Gate I host-tool token checks extended to `src/capabilities/`, balanced-paren `isFactSatisfyingInvariant` `minKind` scan, docs/README zero-emoji scan, and `package.json` version parity across `src/cli/commands.mjs` & `src/kernel/mcp-server.mjs`.

Rewrite `docs/TDD.md` in 100% Chinese modeled on early TDD layout (`git show 7a1f5af:docs/TDD.md`: `# project-forge 技术设计与架构说明`, `## 文档信息`, `## 目录`, Mermaid `flowchart LR`, 8 present-state sections, zero hardcoded `v8` or brittle numeric counts, zero stale content, zero emoji) and co-update `AGENTS.md`, `README.md`, and `README.en.md` to reflect the 4-view Workbench, `/api/manifest`, `RULE_PHASES`, and Gates A–M.

Add `eval/formal/wave13-governance.test.mjs` (registered in `package.json`) with bidirectional positive/negative tests for multi-session binding, role isolation, null-session SoD block, rule `phase` & epoch staleness, `skill://` containment & BFS chain expansion, cold-start block vs read-only allow, compaction-resilient orient & artifact anti-gaming, and Workbench `/api/manifest`, `/api/guard/probe`, `/api/workspaces/:id/export`, `/api/runs/start`, `/api/runs/:id/promote`, and `/api/authorities`.

---

## 6. Phase E: Live Extreme Governance Matrix (`M1..M5`)

Add unified recursive `inspectExportTree` + JSON sidecar (`tokenOverheadRatio`, `billableTokenOverhead`, `cacheHitRate`) in `eval/live-opencode/lib/harness.mjs` and run `eval/live-opencode/run-live-governance-matrix.mjs` on `opendesign/deepseek-v4.1-flash#max` (plus baseline comparisons against `bare` / `mcp_only` / `mcp_plus_hook`) covering realistic multi-module repos (`M1` blind thin-prompt token tax, `M2` parent->subagent delegation, `M3` 4-link `skill->doc->check->forbid` chain, `M4` long-context `session.compact` blind recovery, `M5` mid-run refresh + `rejectTo` rewind + stagnation brake). Report results in `docs/v8-research/eval-reports/wave13-governance-report.md` and clean OpenCode DB completely afterward.
