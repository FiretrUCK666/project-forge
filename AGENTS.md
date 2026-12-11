# project-forge v8 — Architecture Map

Standalone zero-dependency CLI (`pf`), single-instance local broker, static 5-tool MCP server, and local Web/PWA Workbench (`project-forge@8.0.0-alpha.1`, Node 24 LTS / `>=22.18.0`, pure ESM).

All engine state, SQLite store, user overrides, and evidence blobs live outside target repositories under `~/.project-forge/` (`PF_HOME`). Target repositories receive zero engine files and zero `.git/config` writes.

## Repository Map

| Path | Responsibility | LOC Cap |
| --- | --- | ---: |
| `bin/pf.mjs` + `src/cli/` | Single CLI entry (`pf`: `attach`, `detach`, `init-mcp`, `export-config`, `import-config`, `guard`, `orient`, `promote`, `approve`, `diff`, `doctor`, `export-skill`, `ui`, `mcp`, `broker`) | `<= 800L` |
| `src/kernel/` | 4 axioms + modular engine (`primitives.mjs` single source, `store.mjs` 12-table SQLite, `facts.mjs`, `merge-patch.mjs`, `subgraph.mjs`, `graph.mjs`, `workflows.mjs`, `policy.mjs`, `rules.mjs`, `sandbox-contract.mjs`, `broker-client.mjs`, `broker.mjs`, `broker-rpc.mjs`, `doc-delivery.mjs`, `run-engine.mjs`, `mcp-server.mjs`) | `<= 5,500L` |
| `src/capabilities/` | Capability providers: `git-sandbox/`, `verify-gates/`, `forge-core/` (6-method `ForgeDriver`) | `<= 6,500L` |
| `src/workbench/` | Local dual-stack HTTP/SSE Workbench (`server.mjs`, `auth-session.mjs`, `auth-hardware.mjs`, `projections.mjs`, `api-studio.mjs`, `api-overrides.mjs`, `preflight.mjs`, Broker DI host) + modular zero-build 3-workspace `ui/` (`core/`, `components/`, `views/`, `styles/`) exposing all 22 executable capabilities | `<= 4,500L` |
| `src/guard/` + `src/defaults/` | Host-agnostic deterministic command/patch guard (`pf-guard.mjs`, `shared-gate.mjs`, `<10ms` Workspace Gate) + factory JSON workflow graphs | `<= 1,000L` |
| `packages/` | Optional external packs (`packages/pf-pack-static-audit/`), excluded from core npm package | n/a |
| `eval/` | Non-shipped gates: `audit-v8.mjs`, `formal/`, `redteam/`, `e2e-repos/`, `ablation/`, `live-opencode/` | n/a |
| `docs/` | Architecture design (`docs/TDD.md`), active PRD (`docs/prd/`), specs (`docs/specs/`), eval reports (`docs/v8-research/eval-reports/`), archive (`docs/archive/`) | n/a |

## Hard Invariants

1. **Zero npm dependencies**: `package.json` declares `0` dependencies; `bin/` and `src/` import only `node:*` built-ins and relative modules.
2. **Zero regex in `src/`**: No `RegExp` constructors or regex literals anywhere in `src/**/*.{mjs,js}`. Use pure JSON AST, `path.matchesGlob()`, `JSON.parse()`, and literal/character-code scans.
3. **Strict layering (`kernel -> upper = 0`, `SCC = 0`)**: `src/kernel/` never imports `src/capabilities/`, `src/cli/`, `src/workbench/`, or `src/guard/` (Workbench & capability executors bind via DI callbacks / registry). No cyclic import graphs across `bin/` and `src/`.
4. **Hard LOC budget & anti-entropy gates**: Every single file in `bin/` + `src/` stays `<= 650L`, core package stays `<= 17,000L` within per-layer caps above, and `npm pack` ships only `bin/` + `src/` (+ metadata) under `1 MB`. `eval/audit-v8.mjs` also enforces single-source `primitives.mjs`, `pf_propose`/`PROPOSAL_ACTIONS` parity, 12-table SQLite/`docs/TDD.md` parity, CLI subcommand parity, and 22-capability Workbench exposure parity.
5. **Byte-frozen 5-tool MCP**: `pf_orient`, `pf_run`, `pf_plan`, `pf_propose`, `pf_artifact` are frozen at startup (zero `tools/list_changed`); success responses mirror `content` + `structuredContent`; error responses (`isError: true`) omit `structuredContent`.
6. **Zero emoji & present-state docs**: No emoji in code, tests, docs, or commit messages. Describe current reality only; never embed changelogs in source or docs.

## Verification Commands

Run all three checks before declaring work complete:

```sh
node eval/audit-v8.mjs
npm test
npm run test:ablation
npm pack --dry-run
```

For full technical architecture, threat model, and protocol contracts, read `docs/TDD.md`. For human installation and usage, read `README.md` / `README.en.md`.
