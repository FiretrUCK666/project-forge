# project-forge — Architecture & Governance Map

Standalone zero-dependency CLI (`pf`), single-instance local broker, static 5-tool MCP server, and local Web/PWA Workbench (Node `>=22.18.0`, pure ESM).

All engine state, SQLite store, user overrides, and evidence blobs live outside target repositories under `~/.project-forge/` (`PF_HOME`). Target repositories receive zero engine files and zero `.git/config` writes.

## Repository Map

| Path | Responsibility | LOC Cap |
| --- | --- | ---: |
| `bin/pf.mjs` + `src/cli/` | Single CLI entry (`pf`: `attach`, `detach`, `init-mcp`, `export-config`, `import-config`, `guard`, `orient`, `promote`, `approve`, `diff`, `doctor`, `export-skill`, `ui`, `mcp`, `broker`) | `<= 800L` |
| `src/kernel/` | 4 axioms + modular engine (`primitives.mjs` single source, `store.mjs` SQLite schema, `facts.mjs`, `merge-patch.mjs`, `subgraph.mjs`, `graph.mjs`, `workflows.mjs`, `policy.mjs`, `rules.mjs`, `session-guard.mjs`, `sandbox-contract.mjs`, `broker-client.mjs`, `broker.mjs`, `broker-rpc.mjs`, `doc-delivery.mjs`, `run-engine.mjs`, `mcp-server.mjs`) | `<= 5,500L` |
| `src/capabilities/` | Capability providers: `git-sandbox/`, `verify-gates/`, `forge-core/` (6-method `ForgeDriver`) | `<= 6,500L` |
| `src/workbench/` | Local dual-stack HTTP/SSE Workbench (`server.mjs`, `auth-session.mjs`, `auth-hardware.mjs`, `projections.mjs` `buildWorkbenchManifest`, `api-studio.mjs`, `api-overrides.mjs`, `preflight.mjs`, Broker DI host) + zero-build 4-view `ui/` (`#run`, `#rules`, `#flows`, `#workspace`) backed by `/api/manifest` | `<= 4,500L` |
| `src/guard/` + `src/defaults/` | Host-agnostic deterministic command/patch guard (`pf-guard.mjs`, `shared-gate.mjs`, `<10ms` Workspace Gate) + factory JSON workflow graphs | `<= 1,000L` |
| `packages/` | Optional external packs (`packages/pf-pack-static-audit/`), excluded from core npm package | n/a |
| `eval/` | Non-shipped gates: `audit-v8.mjs` (Gates A–M), `formal/`, `redteam/`, `e2e-repos/`, `ablation/`, `live-opencode/` | n/a |
| `docs/` | Chinese architecture design (`docs/TDD.md`), active PRD (`docs/prd/`), specs (`docs/specs/`), eval reports (`docs/v8-research/eval-reports/`), archive (`docs/archive/`) | n/a |

## Hard Invariants

1. **Zero npm dependencies**: `package.json` declares `0` dependencies; `bin/` and `src/` import only `node:*` built-ins and relative modules.
2. **Zero regex in `src/`**: No `RegExp` constructors or regex literals anywhere in `src/**/*.{mjs,js}`. Use pure JSON AST, `path.matchesGlob()`, `JSON.parse()`, and literal/character-code scans.
3. **Strict layering (`kernel -> upper = 0`, `SCC = 0`)**: `src/kernel/` never imports `src/capabilities/`, `src/cli/`, `src/workbench/`, or `src/guard/`. No cyclic import graphs across `bin/` and `src/`.
4. **Hard LOC budget & anti-entropy gates**: Every single file in `bin/` + `src/` stays `<= 650L`, core package stays `<= 17,000L` within per-layer caps above, and `npm pack` ships only `bin/` + `src/` (+ metadata) under `1 MB`. `eval/audit-v8.mjs` enforces Gates A–M continuously.
5. **Byte-frozen 5-tool MCP**: `pf_orient`, `pf_run`, `pf_plan`, `pf_propose`, `pf_artifact` are frozen at startup (zero `tools/list_changed`); success responses mirror `content` + `structuredContent`; error responses (`isError: true`) omit `structuredContent`.
6. **Zero emoji & present-state docs**: No emoji in code, tests, docs, or commit messages. Describe current reality only; never embed changelogs in source or docs.

## Verification Commands

```sh
node eval/audit-v8.mjs
npm test
npm run test:ablation
npm pack --dry-run
```

For full technical architecture, read `docs/TDD.md`. For human installation and usage, read `README.md` / `README.en.md`.

## Kernel-to-Workbench Co-Evolution Matrix

Whenever kernel schemas, capabilities, or CLI/guard boundaries change, `node eval/audit-v8.mjs` (Gates A–M) enforces parity across the targets below (drifts fail exit code 1):

| Change Surface | Kernel / Source Truth | Mandatory Co-Updated Workbench / Docs / Gate Targets | Enforcing Gate |
| --- | --- | --- | --- |
| Executable Capabilities | `register*Capabilities()` in `src/capabilities/` | `src/workbench/projections.mjs` (`buildWorkbenchManifest`), `src/workbench/ui/core/i18n.js` (`ITEM_CATALOG`), `src/workbench/ui/views/view-flows.js` | Gates F & L |
| Workflow Node Schema | `NODE_FIELD_SCHEMA` / `NODE_SCHEMA_FIELDS` in `src/kernel/graph.mjs` | `src/workbench/ui/app.js` (`KNOWN_NODE_KEYS`), `src/workbench/ui/views/view-flows.js`, `src/workbench/ui/core/i18n.js` (`field:*`) | Gates G, K & L |
| Rule / Asset / Proposal / Phase Enums | `RULE_KINDS`, `RULE_OUTCOMES`, `RULE_SCOPES`, `RULE_PHASES`, `ASSET_KINDS`, `PROPOSAL_KINDS` in `src/kernel/rules.mjs` | `src/kernel/store.mjs` (`CHECK`), `src/workbench/ui/core/i18n.js`, `src/workbench/ui/views/view-rules.js`, `src/workbench/ui/views/view-workspace.js`, `src/workbench/ui/components/drawer.js`, `src/kernel/mcp-server.mjs` (`PROPOSAL_ACTIONS`) | Gates C, H, J & L |
| SQLite Schema | `SCHEMA_SQL` in `src/kernel/store.mjs` | `docs/TDD.md` table inventory + `src/workbench/projections.mjs` | Gates D & J |
| CLI Subcommands & Version | `bin/pf.mjs` + `src/cli/commands.mjs` + `package.json` | `--help` output, `README.md`, `README.en.md`, `src/kernel/mcp-server.mjs` | Gates E & M |
| Guard & Neutrality Boundary | `src/guard/pf-guard.mjs`, `src/kernel/`, `src/capabilities/` | Payload-shape predicates, `minKind`/`allowedKinds` on `isFactSatisfyingInvariant`, zero host tool leaks | Gates I & M, `npm test` |
