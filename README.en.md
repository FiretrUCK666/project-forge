<p align="center">
  <img src="assets/readme/hero-en.svg" alt="project-forge: external deterministic AI engineering kernel with MCP control plane, local workbench, and pluggable gates, zero dependencies, any AI host and repository" width="100%">
</p>

<p align="center">
  <a href="README.md">简体中文</a> | <strong>English</strong>
</p>

<p align="center">
  <a href="RELEASING.md"><img src="https://img.shields.io/badge/version-v8.0.0--alpha.1-4E7496?style=flat-square" alt="Version v8.0.0-alpha.1"></a>
  <a href="#install-and-quick-start"><img src="https://img.shields.io/badge/node-%3E%3D22.18-1F6F5B?style=flat-square" alt="Node.js 22.18 or newer"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/dependencies-0-1F6F5B?style=flat-square" alt="Zero third-party dependencies"></a>
  <a href="#supported-languages-and-ai-hosts"><img src="https://img.shields.io/badge/languages-any-D96B27?style=flat-square" alt="Works with any language"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-526075?style=flat-square" alt="MIT License"></a>
</p>

Relying on prompt instructions alone to make AI agents read docs first, run real checks, or stay clear of sensitive files breaks down as context grows—models easily skip checks and leave half-tested patches on your main branch.

**project-forge** (`pf`) moves execution state and guardrails outside your repository, combining a static 5-tool MCP control plane, physical hook guards, and a local Web Workbench so every edit, check, rewind, and human decision is verifiable. It writes zero files into target repositories, installs zero third-party packages, and runs on Node.js 22.18 or newer.

## Contents

<!-- toc:start -->

- [Install and Quick Start](#install-and-quick-start)
- [Core Mechanisms](#core-mechanisms)
- [Workflows and Daily Usage](#workflows-and-daily-usage)
- [Supported Languages and AI Hosts](#supported-languages-and-ai-hosts)
- [CLI Reference](#cli-reference)
- [License](#license)

<!-- toc:end -->

## Install and Quick Start

Works on Windows, macOS, and Linux with **`Node.js >= 22.18`** (built-in `node:sqlite`) and native **`git`**. Every module uses built-in Node APIs only, with zero third-party `npm` dependencies.

| Option | Command | Best for |
| --- | --- | --- |
| **Global install** | `npm install -g project-forge` | Everyday use across local repositories via `pf` |
| **Source clone** | `git clone https://github.com/FiretrUCK666/project-forge.git` then `npm link` | Modifying the tool itself or running from source |
| **Direct run** | `node bin/pf.mjs --help` | Running directly with Node without global linking |

Run `pf doctor` to verify your environment, then follow three steps to start:

1. **Open the Workbench and bind any directory**: Run `pf ui` to open the local console, click **`+ Bind Folder`** in the top-left to select or probe any local folder (or run `pf attach <dir>` in the CLI), writing zero files into your repository.
2. **Connect MCP (and optional hooks) in your AI host**: Run `pf init-mcp --print` and copy the standard `mcpServers` config into Claude Code, OpenCode, Codex, Cursor, Antigravity, or any MCP client (with optional `pf guard` command hooks for hard enforcement).
3. **Ask the AI in chat to set up your workflow**: In any attached directory or fresh conversation, tell the AI "Use project-forge to configure workflows, test checks, and rules for this project." The AI binds the folder via MCP, inspects manifests, and submits a draft configuration proposal for your one-click approval in the Workbench.

```sh
pf doctor
pf init-mcp --print
pf ui
```

## Core Mechanisms

- **Out-of-Repo Dual Planes with Zero Intrusion**: Execution epochs, verification facts, a tamper-evident SHA-256 event hash chain, workflows, and policies all live outside target repos under `~/.project-forge/` (overridable via `PF_HOME`), managed by a single-writer `pf broker` daemon. Repositories bind read-only by real path with zero engine files or `.git/config` writes, leaving zero trace after `pf detach`.
- **Static 5-Tool MCP and On-Demand Asset Delivery**: Exposes exactly five byte-frozen tools (`pf_orient`, `pf_run`, `pf_plan`, `pf_propose`, and `pf_artifact`) with zero mid-session schema churn to protect client prompt KV caches. `pf_orient` delivers relevant skills and mandatory docs for the active step and target paths: compact items arrive inline with automatic read receipts, while larger items spill safely and auto-credit when paged through `pf_artifact`.
- **Deterministic Check Slots, `rejectTo` Rewind, and Stagnation Brake**: Workflow steps reference abstract check slots (`slot:test`, `slot:lint`) instead of hardcoded per-repo commands. Editing recomputes live scope digests and invalidates stale downstream facts; failed checks automatically trigger `rejectTo` epoch rewinds back to the edit step, and repeated identical failures trip a root-cause hypothesis brake before retrying.
- **`pf guard` Hook Enforcement and Protected-Path Guardrails**: When host hooks invoke `pre-tool`, `post-tool`, and `stop` events, `pf guard` blocks protected paths (`.git/config`, `.git/hooks/`, `PF_HOME`), git bypass flags (`--no-verify`, `HUSKY=0`, `LEFTHOOK=0`), out-of-lease multi-file patch targets, and edits missing required preconditions, while crediting host-observed file reads.
- **Human Escape Hatch and Pending Proposals**: Critical approvals are never skipped; when blocked or proposing rule/asset changes, agents submit typed requests through `pf_propose` (inserting steps, escalating risk, splitting runs, requesting a single-use waiver, proposing registrations, or aborting a stuck run). Operators review kernel-verified machine truth in the Workbench or `pf approve <shortCode>`, minting single-use non-replayable waivers.

## Workflows and Daily Usage

### Binding Repositories and Conversational Setup

<p align="center">
  <img src="assets/readme/workflow-en.svg" alt="4-step deterministic lifecycle: Attach Repo (pf attach / UI), AI Orient (pf_orient), Run & Rewind (pf_run · rejectTo), and Escape & Reuse (pf_propose · reuse)" width="100%">
</p>

From initial onboarding to cross-project reuse, work flows through four clear steps:

1. **Attach Repo (`pf attach` / UI / `autoAttach`)**: Click **`+ Bind Folder`** in the Workbench, run `pf attach <dir> --verify "<cmd>"`, or let `pf_orient` auto-attach during conversation to inspect manifests and candidate scripts read-only.
2. **AI Orient (`pf_orient`)**: Fetch the active step frontier, writable `CapabilityLease`, required docs, and bound skills; during setup, the AI can also propose initial workflows, slots, and rules via `pf_propose` for human confirmation.
3. **Run & Rewind (`pf_run` · `rejectTo`)**: Execute bound steps to emit epoch-pinned facts; failed checks automatically rewind to `rejectTo` so fixes re-run downstream gates, while `pf_plan` computes the shortest compliant path whenever blocked.
4. **Escape & Reuse (`pf_propose` · reuse)**: Escalate genuine blocks or risk changes to human decision; package sanitized workflows, slots, and rules via `pf export-config` and apply them in new repositories with `pf import-config --file <path> --apply`.

### Dual-Plane Isolation and Four-View Workbench

<p align="center">
  <img src="assets/readme/architecture-en.svg" alt="Dual-plane and isolation topology: Plane 1 control plane and Plane 2 zero-intrusion repo, 5-tool MCP + pf guard on the left, .worktrees isolation and independent gate on the right, powered by the four-view Workbench" width="100%">
</p>

The `draft` lane allows lightweight audited iteration in place, while the `integrate` lane (or `pf promote --adopt-dirty`) cleanly migrates uncommitted edits into an isolated `.worktrees` worktree gated by independent checks and review before landing. Launch the local Workbench with `pf ui` (driven live by `/api/manifest`):

| View | Purpose | Key Safeguards |
| --- | --- | --- |
| **`#run` (Run Monitor)** | Three-step onboarding, live SVG step track, lane promotion (`Promote`), stagnation/dead-end diagnostics, and hash-verified ledger | Displays machine truth (`machineTruth`) separately from AI claims; one-click approve/reject and run abort |
| **`#rules` (Rules & Dry-Run)** | Guided `Skill -> Doc -> Check` chain wizard, phase-aware rule editor grouped by scope, and workspace-preloaded Dry-Run simulator | Enforces `before_edit` and `before_land` phases, invalidates stale checks after edits, and blocks empty-search gaming |
| **`#flows` (Workflows)** | Manifest-driven preset chips, drag-and-drop flow track, dynamic `NODE_FIELD_SCHEMA` inspector, and fast preflight checks | Apply as **workspace default**, **session only**, or **save template** with upstream diff sync |
| **`#workspace` (Workspace & Trust)** | Folder attach/detach, config export/import, **`skill \| doc \| script \| mcp`** asset library, hook probe button, and active authority revocation | Hardware key binding, live hook probe verification, and instant revocation of active approvals/waivers |

### Execution Loop and Everyday Prompts

<p align="center">
  <img src="assets/readme/skills-cycle-en.svg" alt="Execution and asset loop: upper chain flows through pf_orient, pf_run, pf guard, pf_plan, and pf_propose; lower loop flows through skills & docs, check slots, and rule dry-run & preflight back into workflows" width="100%">
</p>

You do not need to memorize commands—plain requests in chat drive the loop automatically:

| What you say in chat | What happens under the hood |
| --- | --- |
| "Use project-forge to configure workflows, test checks, and rules for this project" | `pf_orient` attaches and inspects manifests read-only; the AI submits a `pf_propose` configuration draft for one-click approval in `#run` |
| "Fix the empty-input crash using the TDD loop and verify tests pass" | `pf_orient` issues the step lease → `pf_run` edits code and runs `slot:test` → failures rewind via `rejectTo` until green |
| "Promote these draft edits to an isolated worktree for full review" | `pf promote --adopt-dirty` moves uncommitted edits into an isolated `.worktrees` checkout under `integrate` gates |
| "Require reading the design doc before editing code and block .env access" | Enable `require_read` and `forbid_target` in `#rules` (or via AI proposal), test in dry-run, and enforce via `pf guard` |

### Customizable Rules and Asset Layers

<p align="center">
  <img src="assets/readme/docs-layers-en.svg" alt="4 customizability and asset layers: Workflow Graph (#flows), Rules & Phases (#rules), Slots & Skills (slots · skills), and Approvals & Reuse (proposals · #workspace)" width="100%">
</p>

1. **Workflow Graph (`#flows`)**: Pure JSON DAGs assembled from manifest presets or a blank canvas with custom capabilities, roles, `rejectTo` rewind targets, conditions, and `docRefs`; compare overrides against factory defaults anytime with `pf diff`.
2. **Rules & Execution Phases (`#rules`)**: Policies covering `require_read`, `require_check`, `require_skill`, `forbid_target`, `require_approval`, `warn_only`, and `bounded_loop` with `phase` targeting and 1-click `Skill -> Doc -> Check` chains across global, workspace, and run scopes.
3. **Slots & Skills (`slots` · `skills` · `docs`)**: Decouple concrete commands behind `slot:*` check slots and manage portable skills (exportable via `pf export-skill`) and reference docs for on-demand inline or paged delivery.
4. **Approvals & Reuse (`proposals` · `templates`)**: New rules, external assets, and imported team configurations queue safely as proposals for human review before becoming active or shared across repositories.

## Supported Languages and AI Hosts

**Works with any language and repository layout.** Manifest probing only pre-fills candidate check commands when attaching a directory—it never restricts what repositories you can manage.

| Setup | How it works |
| --- | --- |
| **Auto-probed manifests** | Read-only discovery of scripts from `Node.js`, `Deno`, `Python`, `Rust`, `Go`, `Java`, `Ruby`, `PHP`, `Swift`, `Elixir`, `Dart`, `C/C++`, and `Makefile` projects |
| **Any other language or docs repo** | Bind any build, test, lint, or custom verification command via `pf attach --verify "<cmd>"` or **`#workspace` → Command Slots** in the Workbench |
| **Any MCP-capable AI host** | Standard stdio MCP (`pf init-mcp --print`) and host-neutral command hooks (`pf guard`) compatible with Claude Code, OpenCode, Codex, Cursor, Antigravity, and other MCP clients |

## CLI Reference

Everyday tasks work directly through the Workbench and chat; expand below for all 15 CLI subcommands:

<details>
<summary>Show all 15 CLI subcommands</summary>

| Command | Purpose |
| --- | --- |
| `pf ui` | Launch the local four-view (`#run` / `#rules` / `#flows` / `#workspace`) Workbench |
| `pf attach [dir] [--workflow <id>] [--verify <cmd>] [--non-interactive]` | Attach a local directory read-only and optionally bind default workflow and check slot |
| `pf detach [dir]` | Detach a workspace from the control plane with zero repository residue |
| `pf init-mcp [--print]` | Print host-neutral `mcpServers` and optional `pf guard` hook snippets |
| `pf orient [dir] [--workflow <id>] [--lane draft\|integrate] [--session <key>] [--new-run]` | Orient a session, switch workflow or lane, or inspect the active lease from CLI |
| `pf promote [dir] [--adopt-dirty] [--isolation <mode>]` | Migrate `draft` edits into an isolated `integrate` worktree cleanly |
| `pf approve <shortCode> [--deny] [--reason <text>]` | Inspect machine truth and approve or deny a pending interrupt from an independent terminal |
| `pf guard --event pre-tool\|post-tool\|stop` | Deterministic `pre-tool`, `post-tool`, and `stop` gate invoked by host hooks |
| `pf export-config [dir] [--out <path>] [--dry-run]` | Export secret-free workflow, slot, rule, and asset config for reuse |
| `pf import-config [dir] --file <path> [--apply \| --yes]` | Queue an import proposal (default) or apply an exported configuration bundle |
| `pf diff [workflowId]` | Compare effective workflow overrides against factory defaults |
| `pf export-skill <id> --out <dir>` | Export a portable `SKILL.md` and `workflow.json` bundle |
| `pf doctor` | Check Node version, `node:sqlite`, IPC endpoint, broker status, and attached roots |
| `pf mcp` | Standard stdio MCP shim entrypoint invoked by AI host clients |
| `pf broker` | Single-writer local IPC broker daemon entrypoint (auto-started on demand) |

</details>

## License

This project is released under the [MIT](LICENSE) license. See [CONTRIBUTING.md](CONTRIBUTING.md) and [RELEASING.md](RELEASING.md) for details.
