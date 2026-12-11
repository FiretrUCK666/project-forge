---
kind: todo
title: project-forge v8 Wave 13 Governance & De-Entropy Task Checklist (W13-T1 .. W13-T12)
status: active
created: 2026-12-12
updated: 2026-12-12
related_prd: docs/prd/261212-v8-governance-deentropy-prd.md
related_spec: docs/specs/261212-v8-wave13-governance-deentropy.md
owner: architect-v8
---

# Wave 13 Governance & De-Entropy Checklist (W13-T1 .. W13-T12)

All edits, tests, and commits stay strictly inside `.worktrees/v8-governance-deentropy` (`feat/v8-wave13-governance`). Never modify `~/.project-forge/runtimes/7.0.0/` or git tag `v7.0.0`.

---

## Phase A — Deletion-First De-Entropy & Drift Bug Fixes

- [ ] **W13-T1: Fix 6 active Workbench/Review drift bugs**
  - **Targets**: `src/workbench/api-studio.mjs`, `src/workbench/ui/app.js`, `src/workbench/ui/components/drawer.js`, `src/capabilities/verify-gates/review-gate.mjs`, `src/workbench/preflight.mjs`, `src/workbench/ui/views/{view-templates.js,view-builder.js}`.
  - **Invariants**: `minKind` replaces `tier === 'universal'` in `/api/explain`; `state.templates` drives lane switch; `proposalScopes` survives SSE; `review-gate.mjs` uses `['read', 'search']` + `v.codes` + mandatory structured `reviewVerdict`; no phantom `require_doc` or `kit/skills`.
  - **Verify**: `npm test` green.

- [ ] **W13-T2: Delete dead code, 4 stub capabilities & deduplicate primitives/enums (~450-510L reclaimed)**
  - **Targets**: `src/kernel/{store,workflows,sandbox-contract,facts,policy,rules,doc-delivery,mcp-server}.mjs`, `src/capabilities/git-sandbox/{index,git-inspect,dep-guard}.mjs`, `src/capabilities/verify-gates/{index,secrets,skill-discovery}.mjs`, `src/capabilities/forge-core/{cli-drivers,transport}.mjs`, `src/workbench/{projections,api-overrides,api-studio,ui/core/i18n.js}`, `eval/{audit-slice1.mjs,e2e-repos/slice2-e2e.test.mjs,e2e-repos/wave7-guard-studio.test.mjs,e2e-repos/wave8-templates-workbench.test.mjs,ablation/synthetic-30.mjs}`, `package.json`.
  - **Invariants**: Single-source capability metadata inside `registerCapability`; zero duplicate `FORBIDDEN_KEYS`/`parseJson`/`compareLex`/`isPathInside`/`PRODUCER_RANK`; zero non-executable stub capabilities.
  - **Verify**: `node eval/audit-v8.mjs && npm test && npm run test:ablation`.

---

## Phase B — Subagent Governance, Chained Rules & Compaction Resilience

- [ ] **W13-T3: Multi-session `sessionBindings` + strict `coordinator`/`reviewer` isolation + generalized SoD**
  - **Targets**: `src/kernel/{run-engine,session-guard,broker-rpc,policy,mcp-server}.mjs`, `src/guard/pf-guard.mjs`.
  - **Invariants**: Zero DDL changes (stored in `frozen_snapshot_json.sessionBindings`); `findActiveRunBySession` shared across kernel/broker/guard; subagent `implementer`/`reviewer` joins single active run safely; `reviewer` always read-only; `coordinator` read-only when role isolation declared; `requireDistinctSession` blocks null `sessionKey`.
  - **Verify**: Bidirectional tests covering multi-session binding, role rebind denial, coordinator isolation, and legacy single-session preservation.

- [ ] **W13-T4: `RULE_PHASES`, epoch check staleness & `lastHostWriteAt` guard lock**
  - **Targets**: `src/kernel/{rules,facts,run-engine}.mjs`, `src/guard/pf-guard.mjs`.
  - **Invariants**: `require_read`/`require_skill` default `before_edit`; `require_check` defaults `before_land`; `phase == null` stays backward compatible; `doc.read:`/`skill.loaded:` exempt from code `scopeDigests` churn; `require_check` invalidated by subsequent host/sandbox edits.
  - **Verify**: No edit deadlock on `require_check`; `git commit` & `stop` blocked on missing/stale checks.

- [ ] **W13-T5: Zero-regex `skill://` doc containment & frontmatter `requiresDocs`/`requiresChecks` chain expansion**
  - **Targets**: `src/kernel/{doc-delivery,rules,mcp-server}.mjs`.
  - **Invariants**: `realpath` confinement on `skill://`; bounded BFS (`maxDepth=3`, `maxSkills=16`, `maxDocs=32`, `maxChecks=16`); strict allowlist on `requiresChecks`; expanded prerequisites persisted into `frozenSnap.derivedRules` (separate from `frozenSnap.rules`).
  - **Verify**: Path-traversal, cycle, and shell-injection rejection tests + live chain enforcement in `pf_orient` & `pf guard`.

- [ ] **W13-T6: Cold-start attached workspace gate, compaction-resilient `pf_orient` & `pf_artifact` anti-gaming**
  - **Targets**: `src/guard/pf-guard.mjs`, `src/kernel/{mcp-server,rules}.mjs`.
  - **Invariants**: Cold-start write & mutating git commands blocked with `PF_E_RUN_NOT_ORIENTED` while read-only inspection & `git status/diff/log` stay allowed; rapid unbroken `pf_orient` emits ~180B stub per session and auto-re-inlines on compaction/new subagent/rewind; `pf_artifact` blocks empty search & `<256B` peeks and supports `#full`.
  - **Verify**: Cold-start, compaction recall, 1-byte peek rejection, empty search rejection, and `W7-E2E-1`/`W9-2B` compatibility pass.

---

## Phase C — Manifest-Backed 4-View Workbench Overhaul

- [ ] **W13-T7: Kernel structural schema + Workbench backend endpoints (`manifest`, `guard/probe`, `export`, `runs/start|promote`, `authorities`)**
  - **Targets**: `src/kernel/graph.mjs`, `src/workbench/{projections,api-studio,api-overrides,server}.mjs`.
  - **Invariants**: `workbench <= 4,500L`, `kernel <= 5,500L`, `kernel -> upper = 0`, `SCC = 0`.
  - **Verify**: Unit/E2E HTTP checks on all new endpoints.

- [ ] **W13-T8: Clean 4-view UI (`#run`, `#rules`, `#flows`, `#workspace`) + live browser screenshot verification**
  - **Targets**: `src/workbench/ui/{app.js,core/*,components/*,views/*,styles/*}`, `eval/audit-v8.mjs`, `eval/e2e-repos/wave9-unification-preflight.test.mjs`.
  - **Invariants**: Zero hardcoded capability lists; 6-kind interrupt `machineTruth` rendering; chained `Skill -> Doc -> Check` wizard; schema-driven `<details>` node fields; `buildSpecFromBlocks` export preserved.
  - **Verify**: Live browser subagent checks all 4 views with 0 console errors on a temporary `PF_HOME`.

---

## Phase D — Anti-Drift Gates J–M & Deterministic Suite Verification

- [ ] **W13-T9: Implement Gates J–M + Gate D/F/G/H sync, rewrite Chinese `docs/TDD.md`, co-update `README`/`AGENTS.md` & add `wave13-governance.test.mjs`**
  - **Targets**: `eval/audit-v8.mjs`, `eval/formal/wave13-governance.test.mjs`, `package.json`, `AGENTS.md`, `docs/TDD.md`, `README.md`, `README.en.md`.
  - **Invariants**: `docs/TDD.md` 100% Chinese modeled on early TDD layout (`7a1f5af:docs/TDD.md`) with zero hardcoded `v8` or brittle numeric counts; `README.md`, `README.en.md`, and `AGENTS.md` describe 4-view Workbench & Gates A–M accurately; zero emoji.
  - **Verify**: `node eval/audit-v8.mjs && npm test && npm run test:ablation && npm pack --dry-run`.

---

## Phase E — Independent Review, Extreme Live Matrix `M1..M5` & Ship

- [ ] **W13-T10: Independent dual-gate code + security review (`research` subagent) & fix any findings**
  - **Verify**: Re-run full static audit + `npm test` + `npm run test:ablation`.

- [ ] **W13-T11: Run Wave 13 Live OpenCode Governance Matrix (`M1..M5`) on `opendesign/deepseek-v4.1-flash#max`**
  - **Targets**: `eval/live-opencode/lib/harness.mjs`, `eval/live-opencode/run-live-governance-matrix.mjs`, `docs/v8-research/eval-reports/wave13-governance-report.md`.
  - **Verify**: Real LLM multi-module blind prompt, parent->subagent delegation, 4-link chain, long-context `session.compact` blind recovery, and mid-run refresh + rewind/stagnation pass with `0` rule violations; exact token overhead logged.

- [ ] **W13-T12: Clean OpenCode DB, run final `main` verification, merge & `npm link`**
  - **Verify**: OpenCode DB clean (`credential=3`, `integrity_check=ok`, `0` temp sessions/dirs); `runtimes/7.0.0/` untouched; `audit-v8`, `npm test`, `test:ablation`, `npm pack --dry-run` 100% green on `main`.
