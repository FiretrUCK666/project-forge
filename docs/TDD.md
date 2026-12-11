# project-forge v8 — Technical Design & Architecture (TDD)

## 1. Overview & Runtime Baseline

`project-forge` (`8.0.0-alpha.1`) is a standalone, zero-dependency engineering kernel, local IPC broker, static 5-tool MCP server, and local Web/PWA Workbench exposed through a single CLI binary (`pf`).

| Dimension | Contract |
| --- | --- |
| Runtime | Node.js 24 LTS (compatible with `>=22.18.0`), pure ESM (`.mjs`), `0` third-party npm dependencies |
| Platforms | Linux, macOS, Windows (3-OS CI matrix) |
| Core Package Whitelist | `bin/` and `src/` (`npm pack` tarball `< 1 MB`) |
| State Isolation | All runtime state lives in Plane 1 (`~/.project-forge/`, overridable via `PF_HOME`); Plane 2 target repositories receive `0` engine files and `0` `.git/config` mutations |
| Static Gates | `0` npm deps, `0` RegExp constructors/literals in `src/**/*.{mjs,js}`, `kernel -> upper = 0`, `SCC = 0`, `0` emoji, single file `<= 650L`, total core LOC `<= 17,000L`, and 6 anti-entropy/drift gates in `eval/audit-v8.mjs` |

---

## 2. Two-Plane Architecture & Layer Boundaries

```text
Plane 1: Local Control Plane (~/.project-forge/ via PF_HOME)
  kernel.sqlite (WAL, single-writer pf broker) | blobs/ (sha256) | overrides/ | templates/ | sidecars/
        ^                                              ^
        | OS Native IPC (Pipe / <104B Unix Socket)     | HTTP/SSE (127.0.0.1 + ::1)
        |                                              |
  [pf mcp shim (stdio)]                         [pf ui Workbench (Web/PWA)]
   5 byte-frozen MCP tools                       #run / #builder / #templates + HW auth
        |
  Host-Agnostic Guard CLI (pf guard --event pre-tool|post-tool|stop, <10ms Workspace Gate)

Plane 2: Target Repositories (Zero Engine Pollution)
  Read-only workspace mapping via realpath(gitCommonDir) / realpath(rootDir)
  Isolated worktrees (integrate lane) or audited in-place execution (draft lane)
```

### Layer Dependency & LOC Budget

| Layer | Path | LOC Cap | Import Boundary |
| --- | --- | ---: | --- |
| CLI & Entry | `bin/pf.mjs`, `src/cli/` | `<= 800L` | Lazy `import()` routing to kernel, capabilities, guard, workbench |
| Kernel | `src/kernel/` | `<= 5,500L` | `node:*` and intra-kernel only (`primitives.mjs` single source, `workflows.mjs` single source, `run-engine.mjs`, `doc-delivery.mjs`, `broker-rpc.mjs`, `broker-client.mjs`, `merge-patch.mjs`, `subgraph.mjs`, etc.); forbidden from importing `capabilities/`, `cli/`, `workbench/`, `guard/` |
| Capabilities | `src/capabilities/` | `<= 6,500L` | Implements capability contracts (`git-sandbox/`, `verify-gates/`, `forge-core/`) registered into kernel at broker startup |
| Workbench | `src/workbench/` | `<= 4,500L` | Local HTTP/SSE server (`server.mjs`, `auth-session.mjs`, `projections.mjs`, `api-studio.mjs`, `api-overrides.mjs`, `preflight.mjs`), optional hardware auth, Broker DI mount, modular zero-build 3-workspace `ui/` (`core/`, `components/`, `views/`, `styles/`) |
| Guard & Defaults | `src/guard/`, `src/defaults/` | `<= 1,000L` | Host-neutral pre/post/stop guard (`pf-guard.mjs`, `shared-gate.mjs`, `apply_patch` target scan) + factory JSON workflow graphs |
| **Core Total** | `bin/` + `src/` | **`<= 17,000L`** | Enforced by `eval/audit-v8.mjs` (`SCC = 0`, `MAX_FILE_LOC = 650`) |

Optional capability packs (such as `packages/pf-pack-static-audit/`) live outside `bin/` and `src/` and are installed into `~/.project-forge/packs/`.

---

## 3. Four Kernel Axioms

### Axiom 1: `Fact` (Four-State Lattice Evidence)

Every verification or execution result is stored as a content-addressed `Fact` (`sha256` payload in `blobs/`, indexed in SQLite) using a strict four-state lattice:

- `verified`: machine-verified pass bound to current epoch
- `degraded`: partial or fallback check; never promoted to `verified`
- `failed`: deterministic failure with normalized blocker output
- `unavailable`: environment or sandbox lacks prerequisite capability; never promoted to `verified`

Each fact `epoch` cryptographically binds `lane` (`draft | integrate`), `isolationMode`, `scopeMode`, `scopeDigests`, `baseRefOid`, `policyRefOid`, `policyDigest`, and `verifierDigest`. A `draft` fact can never satisfy an `integrate` invariant. Unified verification artifacts are emitted as content-addressed `proof.json` bundles.

### Axiom 2: `StepGraph` & `CapabilityLease`

Workflows (`src/defaults/*.json`, loaded via single source `src/kernel/workflows.mjs`) are pure JSON DAGs with pure JSON condition ASTs (zero regex) and abstract check slots (`slot:test`, `slot:lint`, `slot:*`):

- `nodes` are keyed `id`-maps (`Record<string, NodeSpec | null>`), enabling lossless cumulative RFC 7396 JSON Merge Patch composition between factory defaults and user `overrides/*.patch.json`.
- Real loop closure: `pf.workspace.edit` recomputes live `scopeDigests`, `pf.verify.run` executes repo-bound slot commands directly (`execFile`, Windows `.cmd` safe), and verification failures trigger append-only `rejectTo` epoch rewinds (`rewind_epoch`, `fact_epoch_floors_json`).
- Active frontier nodes project a `CapabilityLease` enforced both at MCP call-time (`pf_run`) and by `pf guard` hooks (`integrate` `role='coordinator'` enforces `writableGlobs: []`).
- Execution tracks `stepKey` idempotency, `filesRead` (including inline `pushedDocs` auto-receipt & `post-tool` host read heartbeat), `filesModified`, `deadEnds[]`, `abort_run`, loop detection, and stagnation breakers (`PF_E_HYPOTHESIS_REQUIRED` -> single explicit hypothesis reset).

### Axiom 3: `Policy & Authority`

Four meta-invariants govern every state transition:

1. `dominator`: binds required gates to trusted `capabilityId + verifierDigest` and protects referenced `factType` namespaces.
2. `separation-of-duties`: prevents the same actor/role from both authoring and approving protected transitions.
3. `monotonic-ai-only`: restricts AI `pf_propose` actions to six typed operations (`insert_before`, `escalate_risk`, `split_run`, `waiver`, `abort_run`, `propose_registration`) and never weakens human-configured gates or locks out human operators.
4. `base-ref-pinning`: prevents stale or rebased base commits from reusing prior verification receipts.

Human approvals issue 32-byte random opaque authority tokens stored as SHA-256 hashes in the `authorities` table with O(1) revocation and atomic single-use `nonce` consumption.

### Axiom 4: `Store, Broker & Sandbox`

- **Single-Writer SQLite**: `~/.project-forge/kernel.sqlite` (12 tables: `workspaces`, `workspace_roots`, `runs`, `run_events`, `facts`, `step_receipts`, `authorities`, `interrupts`, `signals`, `rules`, `explicit_assets`, `draft_proposals`) uses Node's built-in `node:sqlite`. Only `pf broker` holds the RW connection, configuring `timeout: 250` before enabling `WAL` mode, using `withImmediateTx` SAVEPOINTs and `Object.hasOwn` lookups.
- **Zero-Zombie Broker IPC**: Multiple `pf mcp` stdio shims connect to one `pf broker` over OS-native IPC (Windows named pipe `\\.\pipe\pf-broker-<sidHash>` or POSIX Unix socket strictly `< 104B` with `/tmp` fallback).
- **Race-Free Startup & Teardown**: Exclusive `startup.lock` is removed exclusively inside `server.listen()` callback; broker spawn clears `NODE_PENDING_PIPE_INSTANCES`. Each `pf mcp` shim runs a 3-second `process.kill(initialPpid, 0)` watchdog so orphaned shims exit cleanly with zero zombie processes across Windows, macOS, and Linux.

---

## 4. Static 5-Tool MCP Contract

To preserve LLM KV prefix caches across hosts, tool definitions are deeply frozen at startup with `0` mid-session `tools/list_changed` notifications and `server.instructions < 1,500` characters:

| Tool | Role | Key Guarantees |
| --- | --- | --- |
| `pf_orient` | Fetch run ticket, active step guide, `CapabilityLease`, valid/missing facts, loop warnings (accepts `workflowId`, `lane`, `forceNewRun`, `activeSkills`, `targetPaths`) | Hard `<= 8 KB` response cap; unified cross-host skill & doc delivery (`explicit_assets` -> `PF_HOME/skills/` -> `.agents/skills/`), Inline-or-Spill (`<= 3 KB` inline emits `doc.read`/`skill.loaded`; oversized triggers `artifactRef` spill) |
| `pf_run` | Execute registered capability under call-time `CapabilityLease` | Produces epoch-bound `Fact`; verifies exit codes directly |
| `pf_plan` | Read-only backward search from target node | Computes shortest compliant fact path and active blockers |
| `pf_propose` | Submit typed workflow proposal | Restricted to `PROPOSAL_ACTIONS` (`insert_before`, `escalate_risk`, `split_run`, `waiver`, `propose_registration`, `abort_run`) |
| `pf_artifact` | Page content-addressed blobs | Lossless chunked retrieval for spilled skill docs, diffs, and logs; auto-emits `kernel-exec` `doc.read` and `skill.loaded` receipts |

Wire-level dual-channel rule: all successful responses mirror payload in both `content` (text JSON) and `structuredContent`; all error responses (`isError: true`) omit `structuredContent`.

---

## 5. Dual Lanes & Capabilities

### Dual Lanes (`draft` vs `integrate`)

- **`draft` lane**: Lightweight audited in-place flow (`draft-quick.json`) for fast local edits with minimal overhead (`<= 15%`), still tracking touched files and credential hygiene.
- **`integrate` lane**: Protected branch integration (`integrate-feature.json`) requiring isolated worktrees, epoch-pinned verification (`proof.json`), blind diff review (Stage A green before read-only Stage B review), and human approval for high-risk or waiver transitions.
- **`pf promote --adopt-dirty`**: Cleanly migrates dirty working tree changes from `draft` into an isolated `integrate` worktree without polluting the primary checkout.

### Capability Providers (`src/capabilities/`)

1. **`git-sandbox/`**: Hermetic worktree creation/teardown (including `sparse-checkout`, `.pth` anti-escape guard, Windows Junction safe unlinking), `adopt-dirty`, bounded process execution, git inspection, dependency guard, and `concurrency-radar`.
2. **`verify-gates/`**: `proof-bundle`, Stage B blind diff & `range-diff` (`review-gate`), conditional fault injection (`fault-inject`), zero-regex credential gate (`secrets`), zero-regex `untrusted_scan` (BiDi Trojan Source + protected paths + `package.json` `postinstall`), read-only `skill-discovery`, baseline-diff `env-probe`, blocker normalization, and controlled `mcp-subbackend` with ring-buffered `stderr` and `< 5s` circuit breaker.
3. **`forge-core/` (6-Method `ForgeDriver`)**:
   - Unified interface: `identity`, `getItem`, `postWorkpad`, `openPR`, `getPRStatus`, `mergePR`.
   - Transport hierarchy: native CLI drivers (`gh`, `glab`, `tea`), zero-dep REST fallback with host dialect resolution + SSH config resolution, and SQLite-backed `local-driver` for offline or git-only repositories.

---

## 6. Calm Web/PWA Workbench & Hardware Auth

`pf ui` (also hostable directly by `pf broker` via DI `workbenchHost`) launches a local dual-stack (`127.0.0.1` + `::1`) HTTP + SSE server (`server.mjs`, `auth-session.mjs`, `projections.mjs`, `api-studio.mjs`, `api-overrides.mjs`, `preflight.mjs`) on a deterministic per-user port (`4810..5809`), with zero-build modular ESM assets across three workspaces (`#run`, `#builder`, `#templates`):

- **Session Security**: Zero cookies; strict `Host`/`Origin` validation; one-time `#token=` URL fragment bootstrap immediately erased from browser history and exchanged for an in-memory `Authorization: Bearer` session token; strict CSP headers (`frame-ancestors 'none'`).
- **Workbench Workspaces**:
  - `#run`: live epoch projections, causal graph, one-click interrupt approve/deny, `abort_run`, and read-only detail drawer.
  - `#builder`: full 22 executable capabilities across 4 groups (`workspace`, `verify`, `review`, `forge`, dynamically fetched via `GET /api/capabilities`), 6 presets + Blank canvas, lossless 2-tier Step Inspector & JSON modal, dual-scope apply (workspace default via `PUT /api/workspaces/:id/config` or per-session override via `PATCH /api/runs/:runId/workflow` and `PUT /api/runs/:runId/override`, matching `pf orient --workflow --lane --session --new-run`), `<15ms` pure-structural preflight (`POST /api/workspaces/:workspaceId/preflight`), 7-rule policy editor, and enhanced shadow dry-run (`POST /api/explain`).
  - `#templates`: Unified 4-tab Asset Shelf (`slots`, `skills`, `docs`, `mcp`) supporting single or parent-directory bulk skill/doc import (`POST /api/assets/import`, e.g. `kit/skills/`, with YAML frontmatter parsing and `POST /api/assets/:id/probe`), cross-project workflow library (`/api/templates*`), `slot:*` check slot bindings, and portable config export/import.
- **Safe Mutations & Proposal Auth**: Template/workflow graph deletion enforces `409 Conflict` when referenced by active runs or graphs. Approving sensitive `asset` / `team_config` proposals requires `verifyHumanAuthProof` (`/api/auth/status`, `/api/auth/unlock` with exchange `unlockCode`, or hardware FIDO2/WebAuthn).
- **Three-Tier Approval Ladder**:
  1. Optional local hardware authentication (`src/workbench/auth-hardware.mjs`): zero-CBOR WebAuthn Level 2 SPKI DER (`ES256 -7`, `RS256 -257`) or OpenSSH FIDO2 detached signature verification via `ssh-keygen -Y verify` (argv-only, zero shell).
  2. Independent terminal confirmation (`pf approve <shortCode>`) displaying kernel-verified `MACHINE TRUTH` separated from untrusted `AI CLAIM`.
  3. Remote forge PR approval and protected branch Rulesets.

---

## 7. Honest Three-Tier Threat Model

| Threat Model | Real Physical Protection | Explicit Boundary |
| --- | --- | --- |
| **Model A: Drifting / Non-Malicious LLM** | Frozen 5-tool MCP, call-time `CapabilityLease`, Tier-1 host hooks blocking `--no-verify`/`HUSKY=0`/`LEFTHOOK=0`, kernel-executed verification, Stage B read-only review, authenticated Workbench | Does not rely on prompt compliance or self-reported CLI status |
| **Model B-Sandboxed: Prompt-Injected Agent in OS Sandbox** | `~/.project-forge/` and `.git/` remain outside sandbox write roots; agent acts solely through stdio MCP bridge; hardware public keys stay outside sandbox | No state is written inside target repo or shared writable pools |
| **Model B-Unsandboxed: Compromised Same-UID Unsandboxed Shell** | Remote branch Rulesets, remote CI re-verification, and remote maintainer PR approval; unsandboxed external PR test execution is refused locally (`unavailable`) | Local same-UID files, hooks, or PTY sessions cannot defend against a same-UID malicious process |

---

## 8. Three-Layer Evaluation & CI Verification

1. **Static Architecture Audit (`eval/audit-v8.mjs`)**: Verifies `0` npm deps, `0` kernel boundary violations, `SCC = 0`, `0` emoji, `0` regex in `src/**/*.{mjs,js}`, per-layer + `<= 17,000L` LOC budgets, plus 6 anti-entropy/drift gates (`MAX_FILE_LOC <= 650`, single-source `primitives.mjs`, `pf_propose`/`PROPOSAL_ACTIONS` parity, SQLite 12-table parity against `docs/TDD.md`, CLI subcommand parity across router/`--help`/`README*.md`, and 22-capability Workbench exposure parity).
2. **Formal, Red-Team & E2E Test Suites (`npm test`, `node --test`)**:
   - `npm test` runs all 12 core suites across `eval/formal/` (3 suites), `eval/redteam/` (2 suites), and `eval/e2e-repos/` (7 suites, including `slice3-workbench.test.mjs`, `wave7-guard-studio.test.mjs`, `wave8-loop-closure.test.mjs`, `wave8-templates-workbench.test.mjs`, and `wave9-unification-preflight.test.mjs`).
   - `npm run test:ablation` (`eval/ablation/`): Pack integration & deterministic `oracle.mjs` ablation harness (`synthetic-30` and `enterprise-15` suites).
   - `eval/live-opencode/`: Zero-pollution live OpenCode v2 real-repo honeypot & stress harness (`opencode/muse-ember-1.1-free#max` across shallow-cloned OSS repos; report at `docs/v8-research/eval-reports/wave8-live-opencode-report.md`).
3. **Package Integrity (`npm pack --dry-run`)**: Verifies whitelist (`bin/` + `src/` + package metadata) and tarball size `< 1 MB` across Ubuntu, macOS, and Windows on Node 24.
