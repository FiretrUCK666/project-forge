// CLI command suite for project-forge v8:
// attach, detach, init-mcp, export-config, promote, approve, diff, doctor, export-skill, orient, ui, guard.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isPlainObj, readJsonSafe } from '../kernel/primitives.mjs';
import { computeBrokerEndpoint, ensureBrokerConnected, tryConnectAndPing } from '../kernel/broker.mjs';
import { applyMergePatch } from '../kernel/graph.mjs';
import { closeStore, openStore, resolvePfHome, sha256Hex, writeJsonAtomic } from '../kernel/store.mjs';
import { exportWorkspaceConfig, importWorkspaceConfig } from '../kernel/rules.mjs';
import { loadWorkflowSpec, resolveFactoryWorkflowPath } from '../kernel/workflows.mjs';
import { probeWorkspaceDir, runGitReadOnly } from '../kernel/workspace-probe.mjs';
import { adoptDirtyIntoWorktree, createFullWorktree } from '../capabilities/git-sandbox/index.mjs';

function parseArgs(argv) {
  const positionals = [], flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2), next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) { flags[key] = next; i += 1; } else flags[key] = true;
    } else positionals.push(token);
  }
  return { positionals, flags };
}

const output = (data, asJson, humanText) => process.stdout.write((asJson ? JSON.stringify(data, null, 2) : humanText) + '\n');
const readJsonOrEmpty = (filePath) => { const p = readJsonSafe(filePath, {}); return isPlainObj(p) ? p : {}; };

function readConfirmationInput() {
  const fd = fs.openSync(process.platform === 'win32' ? 'CONIN$' : '/dev/tty', 'r');
  try {
    const buf = Buffer.alloc(256), bytes = fs.readSync(fd, buf, 0, buf.length, null);
    return buf.subarray(0, bytes).toString('utf8').split('\n')[0].trim();
  } finally { fs.closeSync(fd); }
}

function isNodeSupported(versionStr) {
  const cleaned = String(versionStr || '').startsWith('v') ? String(versionStr).slice(1) : String(versionStr || '');
  const [major = 0, minor = 0] = cleaned.split('.').map((n) => Number(n) || 0);
  return major > 22 || (major === 22 && minor >= 18);
}

async function cmdAttach(positionals, flags, ctx) {
  const target = path.resolve(positionals[1] || process.cwd());
  const probe = probeWorkspaceDir(target);
  if (!probe.ok) throw new Error(probe.error || `Target directory does not exist: ${target}`);
  const { rootRealpath, gitCommonDirRealpath, isGitRepo, name, ecosystems, candidateScripts } = probe;
  const attachCfg = { ecosystems, candidateScripts, registeredProbesOnly: Boolean(flags['non-interactive']) };
  let inferredLane = flags.lane === 'integrate' || flags.lane === 'draft' ? flags.lane : undefined;
  if (typeof flags.workflow === 'string' && flags.workflow.trim()) {
    attachCfg.workflowId = flags.workflow.trim();
    if (!inferredLane) {
      try {
        const wfSpec = loadWorkflowSpec({ pfHome: ctx.pfHome, defaultsDir: path.join(ctx.pkgRoot, 'src', 'defaults'), workflowId: attachCfg.workflowId, lane: 'draft' });
        if (wfSpec?.lane === 'integrate' || wfSpec?.lane === 'draft') inferredLane = wfSpec.lane;
      } catch {}
    }
  }
  if (typeof flags.verify === 'string' && flags.verify.trim()) {
    attachCfg.slots = { test: flags.verify.trim() };
    attachCfg.verifyCommand = flags.verify.trim();
  }
  const client = await ensureBrokerConnected(ctx.pfHome, ctx.binPath);
  try {
    const res = await client.call('workspace/attach', {
      workspaceId: typeof flags.workspace === 'string' ? flags.workspace : undefined,
      rootRealpath, gitCommonDirRealpath, isGitRepo, name, ...(inferredLane ? { defaultLane: inferredLane } : {}), config: attachCfg,
    });
    output({ ...res, isGitRepo, ecosystems, candidateScripts }, Boolean(flags.json), `Attached workspace ${res.workspaceId} (${rootRealpath})`);
    return 0;
  } finally { await client.close(); }
}

async function cmdDetach(positionals, flags, ctx) {
  const target = path.resolve(positionals[1] || process.cwd());
  const rootRealpath = fs.existsSync(target) ? fs.realpathSync(target) : target;
  const client = await ensureBrokerConnected(ctx.pfHome, ctx.binPath);
  try {
    const res = await client.call('workspace/detach', { rootRealpath });
    if (!res.detached) { output(res, Boolean(flags.json), res.reason || 'Workspace was not attached'); return 1; }
    output(res, Boolean(flags.json), `Detached workspace ${res.workspaceId} (${rootRealpath})`);
    return 0;
  } finally { await client.close(); }
}

async function cmdInitMcp(flags) {
  const fmt = typeof flags.format === 'string' ? flags.format.trim().toLowerCase() : 'standard';
  if (fmt === 'agent-plugin') {
    const bundle = {
      pluginJson: { name: 'project-forge', version: '8.0.0-alpha.1', description: 'Deterministic engineering workflow kernel' },
      mcpJson: { mcpServers: { 'project-forge': { command: 'pf', args: ['mcp'] } } },
      hooksJson: {
        hooks: {
          PreToolUse: [{ command: 'pf', args: ['guard', '--event', 'pre-tool', '--protocol', 'json-decision'] }],
          PostToolUse: [{ command: 'pf', args: ['guard', '--event', 'post-tool', '--protocol', 'json-decision'] }],
          Stop: [{ command: 'pf', args: ['guard', '--event', 'stop', '--protocol', 'json-decision'] }],
        },
      },
    };
    process.stdout.write(JSON.stringify(bundle, null, 2) + '\n');
    return 0;
  }
  if (fmt === 'prompt') {
    process.stdout.write([
      '# Project Forge Self-Service Agent Integration Contract',
      '1. Connect MCP server via stdio: command `pf`, args `["mcp"]`.',
      '2. Attach tool hooks invoking `pf guard --event <pre-tool|post-tool|stop> --protocol <exit2|json-decision>`.',
      '   - Use `exit2` if exit code 2 + stderr denies the tool call; use `json-decision` if exit 0 + `{"decision":"deny","reason":"..."}` (empty stdout allows).',
      '   - Pipe tool JSON (`tool_name`, `tool_input`, `session_id`, `cwd`) on stdin.',
      '3. Verify the hook wiring by piping `{}` into `pf guard --event pre-tool --probe --protocol <mode>` and confirming it blocks.',
      '',
    ].join('\n'));
    return 0;
  }
  const mcpConfig = {
    mcpServers: { 'project-forge': { command: 'pf', args: ['mcp'] } },
    optionalCommandHooks: { preTool: { command: 'pf guard --event pre-tool', onFailure: 'block' }, postTool: { command: 'pf guard --event post-tool' }, stop: { command: 'pf guard --event stop', onFailure: 'block' } },
  };
  const jsonText = JSON.stringify(mcpConfig, null, 2) + '\n';
  process.stdout.write((flags.print === true || flags.json === true ? '' : '# Standard host-neutral MCP configuration (copy into your MCP client config; pf never mutates host files):\n') + jsonText);
  return 0;
}

async function cmdExportConfig(positionals, flags, ctx) {
  const targetDir = path.resolve(positionals[1] || process.cwd());
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) throw new Error(`Target directory does not exist: ${targetDir}`);
  const rootRealpath = fs.realpathSync(targetDir);
  const outPath = typeof flags.out === 'string' ? path.resolve(flags.out) : path.join(rootRealpath, '.project-forge.json');
  const store = await openStore(ctx.pfHome);
  try {
    const exported = exportWorkspaceConfig(store, rootRealpath, { pfHome: ctx.pfHome });
    if (!exported) { output({ ok: false, code: 'PF_E_WORKSPACE_NOT_ATTACHED', rootRealpath }, Boolean(flags.json), 'Workspace is not attached; run `pf attach` first.'); return 1; }
    if (flags['dry-run'] !== true) writeJsonAtomic(outPath, exported);
    output({ ok: true, outPath, dryRun: Boolean(flags['dry-run']), rulesCount: exported.rules.length, assetsCount: exported.assets.length }, Boolean(flags.json), `Exported .project-forge.json to ${outPath}`);
    return 0;
  } finally { closeStore(store, { checkpoint: false }); }
}

async function cmdImportConfig(positionals, flags, ctx) {
  const targetDir = path.resolve(positionals[1] || process.cwd());
  const rootRealpath = fs.existsSync(targetDir) ? fs.realpathSync(targetDir) : targetDir;
  const inPath = path.resolve(typeof flags.file === 'string' ? flags.file : path.join(rootRealpath, '.project-forge.json'));
  if (!fs.existsSync(inPath)) throw new Error(`Config file not found: ${inPath}`);
  const parsed = JSON.parse(fs.readFileSync(inPath, 'utf8'));
  const store = await openStore(ctx.pfHome);
  try {
    const res = importWorkspaceConfig(store, rootRealpath, parsed, { directApply: Boolean(flags.apply || flags.yes), pfHome: ctx.pfHome });
    output({ ok: true, ...res }, Boolean(flags.json), res.mode === 'draft' ? `Queued import proposal ${res.proposal.proposalId}` : `Applied config from ${inPath}`);
    return 0;
  } finally { closeStore(store, { checkpoint: true }); }
}

async function cmdPromote(positionals, flags, ctx) {
  const runId = positionals[1] || null;
  const targetDir = path.resolve(typeof flags.dir === 'string' ? flags.dir : process.cwd());
  const rootRealpath = fs.existsSync(targetDir) ? fs.realpathSync(targetDir) : targetDir;
  const adoptDirty = Boolean(flags['adopt-dirty']);
  const isolationMode = typeof flags.isolation === 'string' ? flags.isolation : (adoptDirty ? 'hermetic-worktree' : 'in-place-audited');
  const baseRefOid = runGitReadOnly(rootRealpath, ['rev-parse', 'HEAD']), statusOut = runGitReadOnly(rootRealpath, ['status', '--porcelain=v2']);
  const isDirty = Boolean(statusOut && statusOut.length > 0);
  if (isDirty && isolationMode === 'hermetic-worktree' && !adoptDirty) {
    const warn = { ok: false, code: 'PF_E_DIRTY_TREE', message: 'Working tree has uncommitted changes; use --isolation in-place-audited or --adopt-dirty' };
    output(warn, Boolean(flags.json), warn.message);
    return 2;
  }
  let worktreePath = null, adoptResult = null;
  if (isolationMode === 'hermetic-worktree' && adoptDirty) {
    const slotDir = typeof flags['worktree-dir'] === 'string' ? path.resolve(flags['worktree-dir']) : path.join(ctx.pfHome, 'worktrees', `${path.basename(rootRealpath)}-${Date.now()}`);
    if (!fs.existsSync(path.join(slotDir, '.git'))) worktreePath = (await createFullWorktree({ repoRoot: rootRealpath, slotDir, commitOid: baseRefOid || 'HEAD' })).worktreePath;
    else worktreePath = fs.realpathSync(slotDir);
    adoptResult = await adoptDirtyIntoWorktree({ repoRoot: rootRealpath, worktreePath, backupDir: path.join(ctx.pfHome, 'backups') });
  }
  const client = await ensureBrokerConnected(ctx.pfHome, ctx.binPath);
  try {
    const res = await client.call('run/promote', { runId, rootRealpath, isolationMode, baseRefOid, worktreePath, ...(typeof flags.workflow === 'string' && flags.workflow.trim() ? { workflowId: flags.workflow.trim() } : {}) });
    output({ ok: true, ...res, dirtyTree: isDirty, worktreePath, adopt: adoptResult }, Boolean(flags.json), `Promoted to integrate lane: run ${res.runId} (${res.isolationMode}, baseRefOid=${res.baseRefOid || 'none'})`);
    return 0;
  } finally { await client.close(); }
}

async function cmdApprove(positionals, flags, ctx) {
  if (Object.hasOwn(flags, 'tty-input')) {
    const err = { ok: false, code: 'PF_E_INVALID_FLAG', message: 'Flag --tty-input is not allowed; interactive TTY confirmation is required' };
    output(err, Boolean(flags.json), err.message);
    return 2;
  }
  const shortCode = positionals[1];
  if (!shortCode) throw new Error('Usage: pf approve <shortCode> [--deny] [--reason <text>]');
  const client = await ensureBrokerConnected(ctx.pfHome, ctx.binPath);
  try {
    const target = ((await client.call('interrupt/list', {})).interrupts || []).find((it) => it.shortCode === shortCode);
    if (!target) { output({ ok: false, code: 'PF_E_INTERRUPT_NOT_FOUND', shortCode }, Boolean(flags.json), `Interrupt not found: ${shortCode}`); return 1; }
    if (!flags.json) {
      process.stdout.write(`=== MACHINE TRUTH (kernel-verified) ===\n${JSON.stringify(target.machineTruth, null, 2)}\n=== AI CLAIM (untrusted) ===\n${JSON.stringify(target.aiClaim, null, 2)}\nConfirm short code (${shortCode}): `);
    }
    const readFn = typeof ctx.readConfirmation === 'function' ? ctx.readConfirmation : readConfirmationInput;
    if (String((await readFn(shortCode, target)) ?? '').trim() !== shortCode) {
      output({ ok: false, code: 'PF_E_CONFIRMATION_MISMATCH', expected: shortCode }, Boolean(flags.json), 'Confirmation mismatch; aborted.');
      return 2;
    }
    const approved = !Boolean(flags.deny);
    const res = await client.call('interrupt/resolve', { shortCode, confirmationCode: shortCode, approved, actor: os.userInfo().username || 'human-cli', reason: typeof flags.reason === 'string' ? flags.reason : '' });
    output({ ok: true, ...res }, Boolean(flags.json), `${approved ? 'Approved' : 'Denied'} interrupt ${shortCode}`);
    return 0;
  } finally { await client.close(); }
}

async function cmdDiff(positionals, flags, ctx) {
  const workflowId = positionals[1] || 'integrate-feature';
  const factoryPath = resolveFactoryWorkflowPath(path.join(ctx.pkgRoot, 'src', 'defaults'), workflowId);
  const overridePath = path.join(ctx.pfHome, 'overrides', `${workflowId}.patch.json`);
  const hasFactory = Boolean(factoryPath && fs.existsSync(factoryPath)), hasOverride = fs.existsSync(overridePath);
  const factoryText = hasFactory ? fs.readFileSync(factoryPath, 'utf8') : null, factorySha = factoryText ? sha256Hex(factoryText) : null;
  const patch = hasOverride ? JSON.parse(fs.readFileSync(overridePath, 'utf8')) : null;
  const merged = hasFactory && hasOverride ? applyMergePatch(JSON.parse(factoryText), patch) : null;
  const data = { ok: true, workflowId, hasFactory, factorySha256: factorySha, hasOverride, patch, mergedNodeIds: merged?.nodes ? Object.keys(merged.nodes) : [] };
  output(data, Boolean(flags.json), hasOverride ? `Workflow "${workflowId}" has user override (${Object.keys(patch || {}).join(', ')})` : `Workflow "${workflowId}" matches factory defaults (sha256=${factorySha || 'none'})`);
  return 0;
}

async function cmdDoctor(flags, ctx) {
  const checks = [{ id: 'node-version', ok: isNodeSupported(process.version), detail: process.version }];
  let sqliteOk = false;
  try { const mod = await import('node:sqlite'); sqliteOk = typeof (mod.Database ?? mod.DatabaseSync) === 'function'; } catch {}
  checks.push({ id: 'node-sqlite', ok: sqliteOk, detail: sqliteOk ? 'available' : 'missing' });
  const ep = computeBrokerEndpoint(ctx.pfHome), endpointBytes = Buffer.byteLength(ep.endpoint, 'utf8');
  checks.push({ id: 'ipc-endpoint', ok: ep.kind === 'pipe' || endpointBytes < 104, detail: `${ep.kind}:${ep.endpoint} (${endpointBytes}B)` });
  const live = await tryConnectAndPing(ep.endpoint, 300);
  let brokerStatus = 'stopped';
  if (live) { brokerStatus = `running (pid=${live.pong.pid})`; await live.client.close(); }
  checks.push({ id: 'broker-ipc', ok: true, detail: brokerStatus });
  const rootsPath = path.join(ctx.pfHome, 'attached-roots.json');
  const attachedCount = fs.existsSync(rootsPath) ? (readJsonOrEmpty(rootsPath).roots || []).length : 0;
  checks.push({ id: 'attached-roots', ok: true, detail: `${attachedCount} attached` });
  const dbPath = path.join(ctx.pfHome, 'kernel.sqlite');
  let hookDetail = '0 active runs';
  if (fs.existsSync(dbPath)) {
    const store = await openStore(ctx.pfHome);
    try {
      const rows = store.db.prepare("SELECT run_id, last_post_hook_at FROM runs WHERE status IN ('active', 'awaiting_human')").all();
      const online = rows.filter((r) => typeof r.last_post_hook_at === 'string' && Date.now() - Date.parse(r.last_post_hook_at) <= 600_000).length;
      hookDetail = `${online}/${rows.length} active runs with hook heartbeat`;
    } finally { closeStore(store, { checkpoint: false }); }
  }
  checks.push({ id: 'hook-heartbeat', ok: true, detail: hookDetail });
  const ok = checks.every((c) => c.ok);
  output({ ok, pfHome: ctx.pfHome, checks }, Boolean(flags.json), checks.map((c) => `[${c.ok ? 'OK' : 'FAIL'}] ${c.id}: ${c.detail}`).join('\n'));
  return ok ? 0 : 1;
}

async function cmdExportSkill(positionals, flags, ctx) {
  const id = positionals[1], outDir = typeof flags.out === 'string' ? path.resolve(flags.out) : null;
  if (!id || !outDir) throw new Error('Usage: pf export-skill <id> --out <dir>');
  fs.mkdirSync(outDir, { recursive: true });
  const factoryWf = resolveFactoryWorkflowPath(path.join(ctx.pkgRoot, 'src', 'defaults'), id);
  const overrideWf = path.join(ctx.pfHome, 'overrides', `${id}.patch.json`), userGuide = path.join(ctx.pfHome, 'templates', `${id}.md`);
  const exported = [];
  if (factoryWf && fs.existsSync(factoryWf)) {
    let spec = JSON.parse(fs.readFileSync(factoryWf, 'utf8'));
    if (fs.existsSync(overrideWf)) spec = applyMergePatch(spec, JSON.parse(fs.readFileSync(overrideWf, 'utf8')));
    const wfOut = path.join(outDir, 'workflow.json');
    fs.writeFileSync(wfOut, JSON.stringify(spec, null, 2) + '\n', 'utf8');
    exported.push(wfOut);
  }
  const skillOut = path.join(outDir, 'SKILL.md');
  fs.writeFileSync(skillOut, fs.existsSync(userGuide) ? fs.readFileSync(userGuide, 'utf8') : `# ${id}\n\nExported from project-forge v8.\n`, 'utf8');
  exported.push(skillOut);
  output({ ok: true, id, outDir, files: exported }, Boolean(flags.json), `Exported skill "${id}" to ${outDir}`);
  return 0;
}

async function cmdOrient(positionals, flags, ctx) {
  const workspacePath = path.resolve(positionals[1] || process.cwd());
  const client = await ensureBrokerConnected(ctx.pfHome, ctx.binPath);
  try {
    const req = { workspacePath, role: typeof flags.role === 'string' ? flags.role : 'solo' };
    if (typeof flags.workflow === 'string' && flags.workflow.trim()) req.workflowId = flags.workflow.trim();
    if (flags.lane === 'draft' || flags.lane === 'integrate') req.lane = flags.lane;
    if (flags['new-run'] === true || flags.new === true) req.forceNewRun = true;
    if (typeof flags.session === 'string' && flags.session.trim()) req.sessionKey = flags.session.trim();
    const res = await client.call('run/orient', req);
    const payload = res?.structuredContent || res;
    output(payload, Boolean(flags.json), JSON.stringify(payload, null, 2));
    return res?.isError ? 1 : 0;
  } finally { await client.close(); }
}

export async function runCli(argv, opts) {
  const { positionals, flags } = parseArgs(argv);
  const cmd = positionals[0];
  const ctx = {
    pfHome: opts?.pfHome ? path.resolve(opts.pfHome) : resolvePfHome(),
    binPath: opts.binPath,
    pkgRoot: opts.pkgRoot,
    readConfirmation: typeof opts?.readConfirmation === 'function' ? opts.readConfirmation : null,
  };
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
    process.stdout.write(
      'project-forge (pf) v8.0.0-alpha.1\n' +
      'Commands: attach, detach, init-mcp, export-config, import-config, guard, promote, approve, diff, doctor, export-skill, orient, ui, mcp, broker\n'
    );
    return 0;
  }
  if (cmd === '--version' || cmd === '-v') {
    process.stdout.write('8.0.0-alpha.1\n');
    return 0;
  }
  if (cmd === 'attach') return cmdAttach(positionals, flags, ctx);
  if (cmd === 'detach') return cmdDetach(positionals, flags, ctx);
  if (cmd === 'init-mcp') return cmdInitMcp(flags);
  if (cmd === 'export-config') return cmdExportConfig(positionals, flags, ctx);
  if (cmd === 'import-config') return cmdImportConfig(positionals, flags, ctx);
  if (cmd === 'promote') return cmdPromote(positionals, flags, ctx);
  if (cmd === 'approve') return cmdApprove(positionals, flags, ctx);
  if (cmd === 'diff') return cmdDiff(positionals, flags, ctx);
  if (cmd === 'doctor') return cmdDoctor(flags, ctx);
  if (cmd === 'export-skill') return cmdExportSkill(positionals, flags, ctx);
  if (cmd === 'orient') return cmdOrient(positionals, flags, ctx);
  if (cmd === 'ui') return (await import('../workbench/server.mjs')).runUiCommand(argv.slice(1), ctx);
  process.stderr.write(`Unknown command: ${cmd}\n`);
  return 1;
}