# project-forge v8 — Architecture Map

Standalone zero-dependency CLI (`pf`), single-instance local broker, static 5-tool MCP server, and local Web/PWA Workbench (`project-forge@8.0.0-alpha.1`, Node 24 LTS / `>=22.18.0`, pure ESM).

All engine state, SQLite store, user overrides, and evidence blobs live outside target repositories under `~/.project-forge/` (`PF_HOME`). Target repositories receive zero engine files and zero `.git/config` writes.

## Repository Map

| Path | Responsibility | LOC Cap |
| --- | --- | ---: |
| `bin/pf.mjs` + `src/cli/` | Single CLI entry (`pf`), lazy subcommand routing, thin stdio MCP shim, broker launcher | `<= 800L` |
| `src/kernel/` | 4 axioms: `store.mjs` (`node:sqlite` WAL), `facts.mjs`, `graph.mjs`, `policy.mjs`, `sandbox-contract.mjs`, `broker.mjs`, `mcp-server.mjs` | `<= 5,500L` |
| `src/capabilities/` | Capability providers: `git-sandbox/`, `verify-gates/`, `forge-core/` (6-method `ForgeDriver`) | `<= 6,600L` |
| `src/workbench/` | Local dual-stack HTTP/SSE Workbench (`server.mjs`), optional hardware auth (`auth-hardware.mjs`), zero-build `ui/` + PWA manifest | `<= 2,500L` |
| `src/adapters/` + `src/defaults/` | Host adapters (`opencode`, `claude`, `codex`, `<10ms` Workspace Gate) and factory JSON workflow graphs | `<= 1,600L` |
| `packages/` | Optional external packs (`packages/pf-pack-static-audit/`), excluded from core npm package | n/a |
| `eval/` | Non-shipped gates: `audit-v8.mjs`, `formal/`, `redteam/`, `e2e-repos/`, `ablation/` | n/a |
| `docs/` | Architecture design (`docs/TDD.md`), active PRD (`docs/prd/`), specs (`docs/specs/`), archive (`docs/archive/`) | n/a |

## Hard Invariants

1. **Zero npm dependencies**: `package.json` declares `0` dependencies; `bin/` and `src/` import only `node:*` built-ins and relative modules.
2. **Zero regex in `src/`**: No `RegExp` constructors or regex literals anywhere in `src/**/*.mjs`. Use pure JSON AST, `path.matchesGlob()`, `JSON.parse()`, and literal/character-code scans.
3. **Strict layering (`kernel -> upper = 0`, `SCC = 0`)**: `src/kernel/` never imports `src/capabilities/`, `src/cli/`, `src/workbench/`, or `src/adapters/`. No cyclic import graphs across `bin/` and `src/`.
4. **Hard LOC budget**: Core package (`bin/` + `src/`) stays `<= 17,000L` total within per-layer caps above; `npm pack` ships only `bin/` + `src/` (+ metadata) under `1 MB`.
5. **Byte-frozen 5-tool MCP**: `pf_orient`, `pf_run`, `pf_plan`, `pf_propose`, `pf_artifact` are frozen at startup (zero `tools/list_changed`); success responses mirror `content` + `structuredContent`; error responses (`isError: true`) omit `structuredContent`.
6. **Zero emoji & present-state docs**: No emoji in code, tests, docs, or commit messages. Describe current reality only; never embed changelogs in source or docs.

## Verification Commands

Run all three checks before declaring work complete:

```sh
node eval/audit-v8.mjs
node --test eval/formal/*.test.mjs eval/redteam/*.test.mjs eval/e2e-repos/*.test.mjs eval/ablation/slice3-pack-and-ablation.test.mjs
npm pack --dry-run
```

For full technical architecture, threat model, and protocol contracts, read `docs/TDD.md`. For human installation and usage, read `README.md` / `README.en.md`.
