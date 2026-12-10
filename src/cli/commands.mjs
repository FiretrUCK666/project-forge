// CLI command suite for project-forge v8:
// attach, detach, setup, uninstall-host, promote, approve, diff, doctor, export-skill, orient, status.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeBrokerEndpoint, ensureBrokerConnected, tryConnectAndPing } from '../kernel/broker.mjs';
import { applyMergePatch } from '../kernel/graph.mjs';
import { buildSanitizedEnv } from '../kernel/sandbox-contract.mjs';
import { resolvePfHome, sha256Hex, writeJsonAtomic } from '../kernel/store.mjs';
import { adoptDirtyIntoWorktree, createFullWorktree } from '../capabilities/git-sandbox/index.mjs';
import { removeHostAdapterConfig, resolveHostAdapterPath, writeHostAdapterConfig } from '../adapters/index.mjs';

const STATIC_MANIFEST_TABLE = Object.freeze([
  { file: 'package.json', ecosystem: 'node', json: true },
  { file: 'deno.json', ecosystem: 'deno', json: true },
  { file: 'composer.json', ecosystem: 'php', json: true },
  { file: 'Cargo.toml', ecosystem: 'rust', json: false },
  { file: 'pyproject.toml', ecosystem: 'python', json: false },
  { file: 'go.mod', ecosystem: 'go', json: false },
  { file: 'Makefile', ecosystem: 'make', json: false },
  { file: 'pom.xml', ecosystem: 'java', json: false },
  { file: 'build.gradle', ecosystem: 'java', json: false },
  { file: 'Gemfile', ecosystem: 'ruby', json: false },
  { file: 'Package.swift', ecosystem: 'swift', json: false },
  { file: 'mix.exs', ecosystem: 'elixir', json: false },
  { file: 'pubspec.yaml', ecosystem: 'dart', json: false },
  { file: 'CMakeLists.txt', ecosystem: 'cpp', json: false },
]);

const SUPPORTED_HOSTS = Object.freeze(['opencode', 'claude', 'codex', 'cursor']);

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(token);
    }
  }
  return { positionals, flags };
}

function output(data, asJson, humanText) {
  if (asJson) {
    process.stdout.write(JSON.stringify(data, null, 2) + '\n');
  } else {
    process.stdout.write(humanText + '\n');
  }
}

function runGitReadOnly(cwd, args) {
  try {
    return execFileSync('git', args, {
      cwd,
      env: buildSanitizedEnv(process.env),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 10_000,
    }).trim();
  } catch {
    return null;
  }
}

function probeManifestsReadOnly(rootDir) {
  const ecosystems = [];
  const candidateScripts = [];
  for (let i = 0; i < STATIC_MANIFEST_TABLE.length; i += 1) {
    const entry = STATIC_MANIFEST_TABLE[i];
    const fullPath = path.join(rootDir, entry.file);
    if (!fs.existsSync(fullPath)) continue;
    ecosystems.push(entry.ecosystem);
    if (entry.json) {
      try {
        const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
        const scripts = parsed && typeof parsed === 'object'
          ? (parsed.scripts || parsed.tasks || null)
          : null;
        if (scripts && typeof scripts === 'object') {
          for (const name of Object.keys(scripts)) {
            if (typeof scripts[name] === 'string') {
              candidateScripts.push({ source: entry.file, name, command: scripts[name] });
            }
          }
        }
      } catch {
        // Ignore malformed JSON manifest during read-only survey.
      }
    }
  }
  return { ecosystems, candidateScripts };
}

function resolveHostConfigPath(host, configRoot) {
  const base = configRoot ? path.resolve(configRoot) : os.homedir();
  if (host === 'opencode') return path.join(base, '.config', 'opencode', 'opencode.json');
  if (host === 'claude') return path.join(base, '.claude.json');
  if (host === 'codex') return path.join(base, '.codex', 'mcp.json');
  if (host === 'cursor') return path.join(base, '.cursor', 'mcp.json');
  throw new Error(`Unsupported host: ${host}`);
}

function selectHosts(positionals, flags) {
  if (flags.all === true) return [...SUPPORTED_HOSTS];
  const requested = positionals.slice(1).filter((h) => SUPPORTED_HOSTS.includes(h));
  if (requested.length > 0) return requested;
  return [...SUPPORTED_HOSTS];
}

function readJsonOrEmpty(filePath) {
  if (!fs.existsSync(filePath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function applyHostMcpEntry(host, config) {
  const next = { ...config };
  if (host === 'opencode') {
    const mcp = next.mcp && typeof next.mcp === 'object' ? { ...next.mcp } : {};
    mcp['project-forge'] = { type: 'local', command: ['pf', 'mcp'], enabled: true };
    next.mcp = mcp;
    return next;
  }
  const servers = next.mcpServers && typeof next.mcpServers === 'object' ? { ...next.mcpServers } : {};
  servers['project-forge'] = { command: 'pf', args: ['mcp'] };
  next.mcpServers = servers;
  return next;
}

function removeHostMcpEntry(host, config) {
  const next = { ...config };
  let removed = false;
  if (host === 'opencode' && next.mcp && typeof next.mcp === 'object' && Object.hasOwn(next.mcp, 'project-forge')) {
    const mcp = { ...next.mcp };
    delete mcp['project-forge'];
    next.mcp = mcp;
    removed = true;
  }
  if (next.mcpServers && typeof next.mcpServers === 'object' && Object.hasOwn(next.mcpServers, 'project-forge')) {
    const servers = { ...next.mcpServers };
    delete servers['project-forge'];
    next.mcpServers = servers;
    removed = true;
  }
  return { next, removed };
}

function readConfirmationInput() {
  const ttyPath = process.platform === 'win32' ? 'CONIN$' : '/dev/tty';
  const fd = fs.openSync(ttyPath, 'r');
  try {
    const buf = Buffer.alloc(256);
    const bytes = fs.readSync(fd, buf, 0, buf.length, null);
    return buf.subarray(0, bytes).toString('utf8').split('\n')[0].trim();
  } finally {
    fs.closeSync(fd);
  }
}

function parseNodeVersion(v) {
  const cleaned = String(v || '').startsWith('v') ? String(v).slice(1) : String(v || '');
  const parts = cleaned.split('.').map((n) => Number(n) || 0);
  return { major: parts[0] || 0, minor: parts[1] || 0, patch: parts[2] || 0 };
}

function isNodeSupported(versionStr) {
  const { major, minor } = parseNodeVersion(versionStr);
  return major > 22 || (major === 22 && minor >= 18);
}

async function cmdAttach(positionals, flags, ctx) {
  const target = path.resolve(positionals[1] || process.cwd());
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
    throw new Error(`Target directory does not exist: ${target}`);
  }
  const rootRealpath = fs.realpathSync(target);
  const gitCommonRaw = runGitReadOnly(rootRealpath, ['rev-parse', '--git-common-dir']);
  const isGitRepo = Boolean(gitCommonRaw);
  let gitCommonDirRealpath = null;
  if (gitCommonRaw) {
    const resolvedGit = path.resolve(rootRealpath, gitCommonRaw);
    gitCommonDirRealpath = fs.existsSync(resolvedGit) ? fs.realpathSync(resolvedGit) : resolvedGit;
  }
  const probe = probeManifestsReadOnly(rootRealpath);
  const client = await ensureBrokerConnected(ctx.pfHome, ctx.binPath);
  try {
    const res = await client.call('workspace/attach', {
      workspaceId: typeof flags.workspace === 'string' ? flags.workspace : undefined,
      rootRealpath,
      gitCommonDirRealpath,
      isGitRepo,
      name: path.basename(rootRealpath),
      config: {
        ecosystems: probe.ecosystems,
        candidateScripts: flags['non-interactive'] ? probe.candidateScripts : probe.candidateScripts,
        registeredProbesOnly: Boolean(flags['non-interactive']),
      },
    });
    const out = { ...res, isGitRepo, ecosystems: probe.ecosystems, candidateScripts: probe.candidateScripts };
    output(out, Boolean(flags.json), `Attached workspace ${res.workspaceId} (${rootRealpath})`);
    return 0;
  } finally {
    await client.close();
  }
}

async function cmdDetach(positionals, flags, ctx) {
  const target = path.resolve(positionals[1] || process.cwd());
  const rootRealpath = fs.existsSync(target) ? fs.realpathSync(target) : target;
  const client = await ensureBrokerConnected(ctx.pfHome, ctx.binPath);
  try {
    const res = await client.call('workspace/detach', { rootRealpath });
    if (!res.detached) {
      output(res, Boolean(flags.json), res.reason || 'Workspace was not attached');
      return 1;
    }
    output(res, Boolean(flags.json), `Detached workspace ${res.workspaceId} (${rootRealpath})`);
    return 0;
  } finally {
    await client.close();
  }
}

async function cmdSetup(positionals, flags, ctx) {
  const hosts = selectHosts(positionals, flags);
  const dryRun = Boolean(flags['dry-run']);
  const configRoot = typeof flags['config-root'] === 'string' ? flags['config-root'] : (typeof flags['target-dir'] === 'string' ? flags['target-dir'] : null);
  const results = [];

  for (let i = 0; i < hosts.length; i += 1) {
    const host = hosts[i];
    const filePath = resolveHostConfigPath(host, configRoot);
    const adapterPath = resolveHostAdapterPath(host, configRoot);
    const updated = applyHostMcpEntry(host, readJsonOrEmpty(filePath));
    let adapterConfigured = false;
    if (!dryRun) {
      writeJsonAtomic(filePath, updated);
      adapterConfigured = writeHostAdapterConfig(host, adapterPath, ctx);
    }
    results.push({ host, filePath, adapterPath, adapterConfigured, dryRun, configured: true });
  }
  output({ ok: true, hosts: results }, Boolean(flags.json), `Configured MCP entry for: ${hosts.join(', ')}`);
  return 0;
}

async function cmdUninstallHost(positionals, flags) {
  const hosts = selectHosts(positionals, flags);
  const configRoot = typeof flags['config-root'] === 'string' ? flags['config-root'] : (typeof flags['target-dir'] === 'string' ? flags['target-dir'] : null);
  const results = [];

  for (let i = 0; i < hosts.length; i += 1) {
    const host = hosts[i];
    const filePath = resolveHostConfigPath(host, configRoot);
    const adapterPath = resolveHostAdapterPath(host, configRoot);
    let removed = false;
    if (fs.existsSync(filePath)) {
      const res = removeHostMcpEntry(host, readJsonOrEmpty(filePath));
      removed = res.removed;
      if (removed) writeJsonAtomic(filePath, res.next);
    }
    const adapterRemoved = removeHostAdapterConfig(host, adapterPath);
    results.push({ host, filePath, removed, adapterPath, adapterRemoved });
  }
  output({ ok: true, hosts: results }, Boolean(flags.json), `Uninstalled MCP entry for: ${hosts.join(', ')}`);
  return 0;
}

async function cmdPromote(positionals, flags, ctx) {
  const runId = positionals[1] || null;
  const targetDir = path.resolve(typeof flags.dir === 'string' ? flags.dir : process.cwd());
  const rootRealpath = fs.existsSync(targetDir) ? fs.realpathSync(targetDir) : targetDir;
  const adoptDirty = Boolean(flags['adopt-dirty']);
  const isolationMode = typeof flags.isolation === 'string' ? flags.isolation : (adoptDirty ? 'hermetic-worktree' : 'in-place-audited');
  const baseRefOid = runGitReadOnly(rootRealpath, ['rev-parse', 'HEAD']);
  const statusOut = runGitReadOnly(rootRealpath, ['status', '--porcelain=v2']);
  const isDirty = Boolean(statusOut && statusOut.length > 0);

  if (isDirty && isolationMode === 'hermetic-worktree' && !adoptDirty) {
    const warn = { ok: false, code: 'PF_E_DIRTY_TREE', message: 'Working tree has uncommitted changes; use --isolation in-place-audited or --adopt-dirty' };
    output(warn, Boolean(flags.json), warn.message);
    return 2;
  }

  let worktreePath = null;
  let adoptResult = null;
  if (isolationMode === 'hermetic-worktree' && adoptDirty) {
    const slotDir = typeof flags['worktree-dir'] === 'string'
      ? path.resolve(flags['worktree-dir'])
      : path.join(ctx.pfHome, 'worktrees', `${path.basename(rootRealpath)}-${Date.now()}`);
    if (!fs.existsSync(path.join(slotDir, '.git'))) {
      const wt = await createFullWorktree({ repoRoot: rootRealpath, slotDir, commitOid: baseRefOid || 'HEAD' });
      worktreePath = wt.worktreePath;
    } else {
      worktreePath = fs.realpathSync(slotDir);
    }
    adoptResult = await adoptDirtyIntoWorktree({
      repoRoot: rootRealpath,
      worktreePath,
      backupDir: path.join(ctx.pfHome, 'backups'),
    });
  }

  const client = await ensureBrokerConnected(ctx.pfHome, ctx.binPath);
  try {
    const res = await client.call('run/promote', { runId, rootRealpath, isolationMode, baseRefOid, worktreePath });
    output(
      { ok: true, ...res, dirtyTree: isDirty, worktreePath, adopt: adoptResult },
      Boolean(flags.json),
      `Promoted to integrate lane: run ${res.runId} (${res.isolationMode}, baseRefOid=${res.baseRefOid || 'none'})`
    );
    return 0;
  } finally {
    await client.close();
  }
}

async function cmdApprove(positionals, flags, ctx) {
  if (Object.hasOwn(flags, 'tty-input')) {
    const err = { ok: false, code: 'PF_E_INVALID_FLAG', message: 'Flag --tty-input is not allowed; interactive TTY confirmation is required' };
    output(err, Boolean(flags.json), err.message);
    return 2;
  }
  const shortCode = positionals[1];
  if (!shortCode) {
    throw new Error('Usage: pf approve <shortCode> [--deny] [--reason <text>]');
  }
  const client = await ensureBrokerConnected(ctx.pfHome, ctx.binPath);
  try {
    const listRes = await client.call('interrupt/list', {});
    const target = (listRes.interrupts || []).find((it) => it.shortCode === shortCode);
    if (!target) {
      output({ ok: false, code: 'PF_E_INTERRUPT_NOT_FOUND', shortCode }, Boolean(flags.json), `Interrupt not found: ${shortCode}`);
      return 1;
    }

    if (!flags.json) {
      process.stdout.write(`=== MACHINE TRUTH (kernel-verified) ===\n${JSON.stringify(target.machineTruth, null, 2)}\n`);
      process.stdout.write(`=== AI CLAIM (untrusted) ===\n${JSON.stringify(target.aiClaim, null, 2)}\n`);
      process.stdout.write(`Confirm short code (${shortCode}): `);
    }

    const readFn = typeof ctx.readConfirmation === 'function' ? ctx.readConfirmation : readConfirmationInput;
    const entered = String((await readFn(shortCode, target)) ?? '').trim();
    if (entered !== shortCode) {
      output({ ok: false, code: 'PF_E_CONFIRMATION_MISMATCH', expected: shortCode }, Boolean(flags.json), 'Confirmation mismatch; aborted.');
      return 2;
    }

    const approved = !Boolean(flags.deny);
    const res = await client.call('interrupt/resolve', {
      shortCode,
      approved,
      actor: os.userInfo().username || 'human-cli',
      reason: typeof flags.reason === 'string' ? flags.reason : '',
    });
    output({ ok: true, ...res }, Boolean(flags.json), `${approved ? 'Approved' : 'Denied'} interrupt ${shortCode}`);
    return 0;
  } finally {
    await client.close();
  }
}

function findFactoryWorkflowPath(pkgRoot, workflowId) {
  const nested = path.join(pkgRoot, 'src', 'defaults', 'workflows', `${workflowId}.json`);
  if (fs.existsSync(nested)) return nested;
  const flat = path.join(pkgRoot, 'src', 'defaults', `${workflowId}.json`);
  return fs.existsSync(flat) ? flat : nested;
}

async function cmdDiff(positionals, flags, ctx) {
  const workflowId = positionals[1] || 'integrate-feature';
  const factoryPath = findFactoryWorkflowPath(ctx.pkgRoot, workflowId);
  const overridePath = path.join(ctx.pfHome, 'overrides', `${workflowId}.patch.json`);

  const hasFactory = fs.existsSync(factoryPath);
  const hasOverride = fs.existsSync(overridePath);
  const factoryText = hasFactory ? fs.readFileSync(factoryPath, 'utf8') : null;
  const factorySha = factoryText ? sha256Hex(factoryText) : null;
  const patch = hasOverride ? JSON.parse(fs.readFileSync(overridePath, 'utf8')) : null;
  const merged = hasFactory && hasOverride ? applyMergePatch(JSON.parse(factoryText), patch) : null;

  const data = {
    ok: true,
    workflowId,
    hasFactory,
    factorySha256: factorySha,
    hasOverride,
    patch,
    mergedNodeIds: merged && merged.nodes ? Object.keys(merged.nodes) : [],
  };
  output(
    data,
    Boolean(flags.json),
    hasOverride
      ? `Workflow "${workflowId}" has user override (${Object.keys(patch || {}).join(', ')})`
      : `Workflow "${workflowId}" matches factory defaults (sha256=${factorySha || 'none'})`
  );
  return 0;
}

async function cmdDoctor(flags, ctx) {
  const checks = [];
  const nodeOk = isNodeSupported(process.version);
  checks.push({ id: 'node-version', ok: nodeOk, detail: process.version });

  let sqliteOk = false;
  try {
    const mod = await import('node:sqlite');
    sqliteOk = typeof (mod.Database ?? mod.DatabaseSync) === 'function';
  } catch {
    sqliteOk = false;
  }
  checks.push({ id: 'node-sqlite', ok: sqliteOk, detail: sqliteOk ? 'available' : 'missing' });

  const ep = computeBrokerEndpoint(ctx.pfHome);
  const endpointBytes = Buffer.byteLength(ep.endpoint, 'utf8');
  const sockOk = ep.kind === 'pipe' || endpointBytes < 104;
  checks.push({ id: 'ipc-endpoint', ok: sockOk, detail: `${ep.kind}:${ep.endpoint} (${endpointBytes}B)` });

  const live = await tryConnectAndPing(ep.endpoint, 300);
  let brokerStatus = 'stopped';
  if (live) {
    brokerStatus = `running (pid=${live.pong.pid})`;
    await live.client.close();
  }
  checks.push({ id: 'broker-ipc', ok: true, detail: brokerStatus });

  const rootsPath = path.join(ctx.pfHome, 'attached-roots.json');
  const attachedCount = fs.existsSync(rootsPath)
    ? (readJsonOrEmpty(rootsPath).roots || []).length
    : 0;
  checks.push({ id: 'attached-roots', ok: true, detail: `${attachedCount} attached` });

  const ok = checks.every((c) => c.ok);
  output(
    { ok, pfHome: ctx.pfHome, checks },
    Boolean(flags.json),
    checks.map((c) => `[${c.ok ? 'OK' : 'FAIL'}] ${c.id}: ${c.detail}`).join('\n')
  );
  return ok ? 0 : 1;
}

async function cmdExportSkill(positionals, flags, ctx) {
  const id = positionals[1];
  const outDir = typeof flags.out === 'string' ? path.resolve(flags.out) : null;
  if (!id || !outDir) {
    throw new Error('Usage: pf export-skill <id> --out <dir>');
  }
  fs.mkdirSync(outDir, { recursive: true });
  const factoryWf = findFactoryWorkflowPath(ctx.pkgRoot, id);
  const overrideWf = path.join(ctx.pfHome, 'overrides', `${id}.patch.json`);
  const userGuide = path.join(ctx.pfHome, 'templates', `${id}.md`);
  const factoryGuide = path.join(ctx.pkgRoot, 'src', 'defaults', 'guides', `${id}.md`);

  const exported = [];
  if (fs.existsSync(factoryWf)) {
    let spec = JSON.parse(fs.readFileSync(factoryWf, 'utf8'));
    if (fs.existsSync(overrideWf)) {
      spec = applyMergePatch(spec, JSON.parse(fs.readFileSync(overrideWf, 'utf8')));
    }
    const wfOut = path.join(outDir, 'workflow.json');
    fs.writeFileSync(wfOut, JSON.stringify(spec, null, 2) + '\n', 'utf8');
    exported.push(wfOut);
  }

  let guideBody = `# ${id}\n\nExported from project-forge v8.\n`;
  if (fs.existsSync(userGuide)) guideBody = fs.readFileSync(userGuide, 'utf8');
  else if (fs.existsSync(factoryGuide)) guideBody = fs.readFileSync(factoryGuide, 'utf8');
  const skillOut = path.join(outDir, 'SKILL.md');
  fs.writeFileSync(skillOut, guideBody, 'utf8');
  exported.push(skillOut);

  output({ ok: true, id, outDir, files: exported }, Boolean(flags.json), `Exported skill "${id}" to ${outDir}`);
  return 0;
}

async function cmdOrient(positionals, flags, ctx) {
  const workspacePath = path.resolve(positionals[1] || process.cwd());
  const client = await ensureBrokerConnected(ctx.pfHome, ctx.binPath);
  try {
    const res = await client.call('run/orient', {
      workspacePath,
      role: typeof flags.role === 'string' ? flags.role : 'solo',
    });
    const payload = res?.structuredContent || res;
    output(payload, Boolean(flags.json), JSON.stringify(payload, null, 2));
    return res?.isError ? 1 : 0;
  } finally {
    await client.close();
  }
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
      'Commands: attach, detach, setup, uninstall-host, promote, approve, diff, doctor, export-skill, orient, ui, mcp, broker\n'
    );
    return 0;
  }
  if (cmd === '--version' || cmd === '-v') {
    process.stdout.write('8.0.0-alpha.1\n');
    return 0;
  }

  if (cmd === 'attach') return cmdAttach(positionals, flags, ctx);
  if (cmd === 'detach') return cmdDetach(positionals, flags, ctx);
  if (cmd === 'setup') return cmdSetup(positionals, flags, ctx);
  if (cmd === 'uninstall-host') return cmdUninstallHost(positionals, flags);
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
