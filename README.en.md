# project-forge

English | [简体中文](README.md)

`project-forge` (`v8.0.0-alpha.1`) is a standalone, **zero-dependency** local deterministic engineering kernel, zero-zombie IPC broker, static 5-tool MCP server, and calm Web/PWA Workbench.

Exposed through a single CLI entry (`pf`), it stores all runtime state outside your repositories (`~/.project-forge/`) and enforces deterministic verification gates, dual-lane workflows, and optional hardware approvals with **zero engine files** and **zero `.git/config` writes** in target repositories.

## Highlights

- **Zero npm dependencies, `< 1 MB` package**: Uses only Node.js built-in `node:*` modules and `node:sqlite`. The published tarball ships only `bin/` and `src/` (plus package metadata).
- **Out-of-repo single-instance broker**: SQLite WAL database, content-addressed `blobs/`, user `overrides/`, and `sidecars/` live under `~/.project-forge/` (overridable via `PF_HOME`), keeping target repositories clean.
- **5 byte-frozen static MCP tools**: Zero mid-session `tools/list_changed` events to preserve LLM KV prefix caches, with dual-channel success mirroring (`content` + `structuredContent`) and strict error hygiene (omitting `structuredContent` on `isError: true`).
- **Dual lanes (`draft` / `integrate`)**: Fast audited in-place edits on the `draft` lane; isolated worktrees, epoch-bound `proof.json` receipts, and read-only blind review on the `integrate` lane. Upgrade dirty work safely via `pf promote --adopt-dirty`.
- **Calm Web/PWA Workbench & three-tier approvals**: Local dual-stack `pf ui` (`127.0.0.1` + `::1`) with optional WebAuthn Level 2 / OpenSSH FIDO2 (`ssh-keygen -Y`) hardware auth, independent terminal `pf approve <shortCode>`, and remote PR approvals.
- **Unified 6-method `ForgeDriver`**: Bridges native forge CLIs (`gh`, `glab`, `tea`), zero-dep REST fallback, and an offline SQLite `local-driver` behind one contract (`identity`, `getItem`, `postWorkpad`, `openPR`, `getPRStatus`, `mergePR`).

## Requirements & Installation

- **Node.js**: Node 24 LTS recommended (compatible with `>= 22.18.0`)
- **Git**: Native `git` binary on `PATH`

```sh
npm install -g project-forge
pf --version
pf doctor
```

Configure supported AI hosts (`opencode`, `claude`, `codex`, `cursor`) to use `pf mcp` and host adapters:

```sh
pf setup
```

Attach a target repository read-only (zero files written inside the repository):

```sh
pf attach /path/to/your-repo
```

## CLI Reference

| Command | Purpose |
| --- | --- |
| `pf setup [host...]` | Configure `pf mcp` and adapter hooks for selected or all supported hosts (`--all`) |
| `pf uninstall-host [host...]` | Remove `project-forge` entries from host configuration files |
| `pf attach [path]` | Probe manifests read-only and register the repository under `~/.project-forge/` |
| `pf detach [path]` | Remove the repository mapping from `~/.project-forge/` |
| `pf orient [path]` | Inspect run ticket, active step guide, and `CapabilityLease` |
| `pf promote [--adopt-dirty]` | Promote `draft` work into an isolated `integrate` worktree |
| `pf approve <shortCode>` | Compare kernel-verified `MACHINE TRUTH` vs untrusted `AI CLAIM` and approve/deny in a terminal |
| `pf ui` | Start the local dual-stack Web/PWA Workbench on a deterministic per-user port |
| `pf diff [workflowId]` | Compare factory workflow defaults against user RFC 7396 merge-patch overrides |
| `pf export-skill <id> --out <dir>` | Export merged workflow JSON and `SKILL.md` |
| `pf doctor` | Verify Node version, `node:sqlite`, IPC socket/pipe bounds, broker liveness, and attached roots |
| `pf mcp` / `pf broker` | Thin stdio MCP shim (with 3s PPID watchdog) and single-instance local broker |

## Static 5-Tool MCP Interface

`pf mcp` exposes five byte-frozen tools enforced by call-time `CapabilityLease` checks in the broker:

| Tool | Responsibility |
| --- | --- |
| `pf_orient` | Fetch run ticket, active step guide, `CapabilityLease`, valid/missing facts, and loop warnings (`<= 8 KB` cap; external `SKILL.md > 3 KB` triggers Inline-or-Spill) |
| `pf_run` | Execute a registered capability under lease enforcement and emit an epoch-bound four-state fact (`verified \| degraded \| failed \| unavailable`) |
| `pf_plan` | Read-only backward search from a target node computing the shortest compliant fact path and active blockers |
| `pf_propose` | Submit typed workflow proposals (`insert_before`, `escalate_risk`, `split_run`, `waiver`) under monotonicity invariants |
| `pf_artifact` | Losslessly page content-addressed blobs for spilled guides, diffs, and logs |

## Dual Lanes

| Lane | Use Case | Isolation & Gates |
| --- | --- | --- |
| **`draft`** | Everyday edits, styling tweaks, local exploration | Lightweight audited in-place workflow (`draft-quick.json`) with credential checks and file tracking; `draft` facts never satisfy `integrate` invariants |
| **`integrate`** | Feature integration, high-risk paths, protected branches | Isolated worktree (`integrate-feature.json`), kernel-executed `proof.json`, Stage A green before read-only Stage B blind diff review, conditional fault injection, and human approval |

## Calm Web/PWA Workbench & Optional Hardware Auth

`pf ui` serves a zero-build local Web/PWA app on a deterministic per-user dual-stack port (`4810..5809`):

- Cookie-free auth with strict `Host`/`Origin` validation, CSP headers, and one-time `#token=` fragment bootstrap immediately stripped from browser history into an in-memory `Authorization: Bearer` token.
- Workflow inspection, pending approval queue, sandboxed `<iframe sandbox="allow-scripts">` blob preview slot (`slots.workbenchTab`), and `409 Conflict` referential-integrity protection on deletion.
- **Three-tier approval ladder**:
  1. Optional hardware auth: zero-CBOR WebAuthn Level 2 (SPKI DER `ES256` / `RS256`) or OpenSSH FIDO2 detached signature verification (`ssh-keygen -Y verify`, argv-only, zero shell).
  2. Independent terminal confirmation: `pf approve <shortCode>` separating kernel `MACHINE TRUTH` from untrusted `AI CLAIM`.
  3. Remote forge enforcement: protected branch Rulesets, remote CI re-verification, and remote PR approvals.

## Architecture Layers & Hard Budgets

| Layer | Path | Hard LOC Cap | Responsibility |
| --- | --- | ---: | --- |
| CLI & Entry | `bin/pf.mjs`, `src/cli/` | `<= 800L` | Single entry point, lazy subcommands, thin stdio MCP shim |
| Kernel | `src/kernel/` | `<= 5,500L` | Four axioms (`store`, `facts`, `graph`, `policy`, `sandbox-contract`, `broker`, `mcp-server`); zero upper-layer imports |
| Capabilities | `src/capabilities/` | `<= 6,600L` | `git-sandbox`, `verify-gates` (including controlled `mcp-subbackend` and zero-regex scanners), `forge-core` (6-method `ForgeDriver`) |
| Workbench | `src/workbench/` | `<= 2,500L` | Dual-stack HTTP/SSE server, optional hardware auth, zero-build Web/PWA UI |
| Adapters & Defaults | `src/adapters/`, `src/defaults/` | `<= 1,600L` | Four-host adapters (`< 10ms` Workspace Gate) and factory JSON workflow graphs |
| **Core Total** | `bin/` + `src/` | **`<= 17,000L`** | `0` npm deps, `0` regex in `src/`, `kernel -> upper = 0`, `SCC = 0`, `0` emoji |

Optional packs live under `packages/` (for example `packages/pf-pack-static-audit/`) and are excluded from the core npm package. See [`docs/TDD.md`](docs/TDD.md) for full architecture and threat-model details.

## Development & Verification

```sh
# 1. Unified static architecture audit (0 deps, boundaries, SCC=0, 0 regex, 0 emoji, LOC caps)
node eval/audit-v8.mjs

# 2. Formal properties, red-team attacks, real-repo E2E, and pack/ablation suites
node --test eval/formal/*.test.mjs eval/redteam/*.test.mjs eval/e2e-repos/*.test.mjs eval/ablation/slice3-pack-and-ablation.test.mjs

# 3. Verify npm package whitelist and tarball size (< 1 MB)
npm pack --dry-run
```

## License

Released under the [MIT License](LICENSE). See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines.
