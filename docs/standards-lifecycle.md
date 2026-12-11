# Standards Lifecycle & Re-Verification Guide

Project Forge v8 maintains **zero per-host adapter lists** in the kernel. Cross-host compatibility rests strictly on two open protocols and a small stdin/stdout guard contract.

## 1. Tracked Open Standards

1. **MCP (Model Context Protocol)**
   - Primary spec URL: `https://modelcontextprotocol.io/specification/`
   - Negotiated revisions in `src/kernel/mcp-server.mjs`: legacy `initialize` (`2025-03-26` or requested revision) and `server/discover` (`2026-07-28`).
   - Session correlation: reads `params._meta['ai.opencode/sessionID']`, `params._meta.sessionId`, or `params._meta.session_id` when supplied by the client, otherwise binds cleanly via connection/launch key.
2. **Agent Plugins Specification (Portable Hooks)** & De Facto Hooks Wire Protocol
   - Primary spec URL: `https://agent-plugins.org/specification` and `https://github.com/agentplugins/agent-plugins-spec`
   - Generated bundle via `pf init-mcp --format agent-plugin`.
   - `pf guard --event <pre-tool|post-tool|stop> [--protocol <exit2|json-decision|cline-cancel>] [--probe]` normalizes:
     - `tool_profile` (`shell`, `file.read`, `file.modify`, `mcp`)
     - snake_case (`tool_name`, `tool_input`, `session_id`, `cwd`)
     - camelCase (`toolCall.name`, `toolCall.args`, `conversationId`)
     - nested pre-tool objects (`preToolUse`, `tool_call`).

## 2. Output Wire Protocols

| Flag | Allow output | Block output | Applicable standard |
| --- | --- | --- | --- |
| `--protocol exit2` (default) | Exit `0`, empty stdout | Exit `2`, reason on stderr | Claude Code de facto hooks schema |
| `--protocol json-decision` | Exit `0`, **empty stdout** | Exit `0`, `{"decision":"deny","reason":"..."}` on stdout | Agent Plugins 1.1.0 & fail-open JSON clients |
| `--protocol cline-cancel` | Exit `0`, `{"cancel":false}` | Exit `0`, `{"cancel":true,"errorMessage":"..."}` | Cancel-JSON file hook runners |

## 3. Periodic Re-Verification Procedure

When updating Project Forge for a new standard revision or validating an arbitrary agent environment:

1. **Web spec check**: Inspect the latest MCP changelog and `agent-plugins-spec` release/schema diff for field renames (`tool_profile` kinds, `server/discover`, `decision` JSON keys, session `_meta` propagation).
2. **Self-service print check**: Run `pf init-mcp --format agent-plugin` and `pf init-mcp --format prompt` to verify generated manifests and agent instructions remain vendor-neutral.
3. **Wire probe verification**: Pipe a sample pre-tool JSON payload into `pf guard --event pre-tool --probe --protocol <mode>` inside an attached workspace and verify:
   - The host treats the block verdict as a denial and surfaces the reason to the model;
   - `hook_probe_verified` appears in `run_events` and `pf doctor` reports active hook heartbeat.
4. **Static and formal gates**: Run `node eval/audit-v8.mjs` and `npm test` to confirm all producer-kind, zero-host-leakage, and LOC invariants pass.
