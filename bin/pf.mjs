#!/usr/bin/env node
// Unique CLI entry point for project-forge v8: filters only Node 22 SQLite
// ExperimentalWarning, routes subcommands via lazy dynamic import(), runs the
// thin zero-zombie stdio MCP shim, and boots the single-instance local broker.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Suppress only Node 22 SQLite ExperimentalWarning before loading node:sqlite.
const origEmitWarning = process.emitWarning.bind(process);
process.emitWarning = (warning, ...args) => {
  const name = typeof args[0] === 'string'
    ? args[0]
    : (args[0] && typeof args[0] === 'object' ? args[0].type : warning?.name);
  const msg = typeof warning === 'string' ? warning : String(warning?.message ?? '');
  if (name === 'ExperimentalWarning' && msg.includes('SQLite')) return;
  return origEmitWarning(warning, ...args);
};

const BIN_PATH = fileURLToPath(import.meta.url);
const PKG_ROOT = path.resolve(path.dirname(BIN_PATH), '..');
const DEFAULTS_DIR = path.join(PKG_ROOT, 'src', 'defaults');

async function loadOptionalCapabilities(registry, ctx = {}) {
  let gitProvider = null;
  const mods = [
    ['git-sandbox', 'registerGitSandboxCapabilities', (m, fn) => { gitProvider = fn(registry); }],
    ['verify-gates', 'registerVerifyGatesCapabilities', (_m, fn) => fn(registry, gitProvider)],
    ['forge-core', 'registerForgeCoreCapabilities', (_m, fn) => fn(registry, ctx)],
  ];
  for (const [dir, fnName, invoke] of mods) {
    const p = path.join(PKG_ROOT, 'src', 'capabilities', dir, 'index.mjs');
    if (!fs.existsSync(p)) continue;
    try {
      const mod = await import(pathToFileURL(p).href);
      if (typeof mod[fnName] === 'function') invoke(mod, mod[fnName]);
    } catch {
      // Optional capability may be absent during standalone kernel checks.
    }
  }
}

async function runMcpShim() {
  const { resolvePfHome } = await import('../src/kernel/store.mjs');
  const { ensureBrokerConnected, installShimWatchdog } = await import('../src/kernel/broker.mjs');

  const pfHome = resolvePfHome();
  const shimSessionId = `shim_${crypto.randomBytes(8).toString('hex')}`;
  let client = null;
  let exiting = false;

  const exitClean = () => {
    if (exiting) return;
    exiting = true;
    const finish = () => process.exit(0);
    if (client) {
      client.close().then(finish, finish);
      setTimeout(finish, 150).unref();
    } else {
      finish();
    }
  };

  installShimWatchdog({ onShutdown: exitClean });
  client = await ensureBrokerConnected(pfHome, BIN_PATH);

  let buf = Buffer.alloc(0);
  let queue = Promise.resolve();
  const handleLine = async (raw) => {
    let req;
    try {
      req = JSON.parse(raw);
    } catch {
      process.stdout.write(
        JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n'
      );
      return;
    }
    if (!req || typeof req !== 'object' || Array.isArray(req)) {
      process.stdout.write(
        JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }) + '\n'
      );
      return;
    }
    try {
      const envSessionId = typeof process.env.PF_SESSION_ID === 'string' && process.env.PF_SESSION_ID.trim()
        ? process.env.PF_SESSION_ID.trim()
        : null;
      const res = await client.call('mcp/request', { ...req, _pfMeta: { shimSessionId, envSessionId } });
      if (res !== null && res !== undefined) {
        process.stdout.write(JSON.stringify(res) + '\n');
      }
    } catch (err) {
      if (Object.hasOwn(req, 'id')) {
        process.stdout.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: req.id,
            error: { code: -32000, message: err instanceof Error ? err.message : String(err) },
          }) + '\n'
        );
      }
    }
  };
  process.stdin.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (true) {
      const nlIdx = buf.indexOf(0x0a);
      if (nlIdx === -1) break;
      const lineBuf = buf.subarray(0, nlIdx);
      buf = buf.subarray(nlIdx + 1);
      const raw = lineBuf.toString('utf8').trim();
      if (!raw) continue;
      queue = queue.then(() => handleLine(raw));
    }
  });
  process.stdin.resume();
}

async function runBrokerCommand(args) {
  const { openStore, resolvePfHome } = await import('../src/kernel/store.mjs');
  const { getDefaultRegistry } = await import('../src/kernel/sandbox-contract.mjs');
  const { runBrokerServer } = await import('../src/kernel/broker.mjs');
  const { createBrokerRpcHandlers } = await import('../src/kernel/mcp-server.mjs');

  let startupLockPath = null;
  let idleTtlMs;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--startup-lock' && args[i + 1]) {
      startupLockPath = args[i + 1];
      i += 1;
    } else if (args[i] === '--idle-ms' && args[i + 1]) {
      idleTtlMs = Number(args[i + 1]);
      i += 1;
    }
  }

  const pfHome = resolvePfHome();
  const store = await openStore(pfHome);
  const registry = getDefaultRegistry();
  await loadOptionalCapabilities(registry, { store, pfHome });

  const handlers = createBrokerRpcHandlers({
    store,
    pfHome,
    registry,
    defaultsDir: DEFAULTS_DIR,
  });

  let wbServer = null;
  const workbenchHost = {
    async ensureStarted({ port, setSseCount }) {
      if (!wbServer) {
        const { createWorkbenchServer } = await import('../src/workbench/server.mjs');
        wbServer = createWorkbenchServer({
          store, pfHome, defaultsDir: DEFAULTS_DIR, registry, port, onSseCountChange: setSseCount,
        });
        await wbServer.start();
      }
      const boot = wbServer.mintBootstrapToken();
      return { port: wbServer.getPort(), url: `http://localhost:${wbServer.getPort()}/#token=${boot.bootstrapToken}`, expiresAt: boot.expiresAt };
    },
    notifyMutation(method, params, result) {
      if (wbServer) wbServer.publishEvent('mutation', { method, runId: result?.runId || params?.runId || null, at: new Date().toISOString() });
    },
    async stop() { if (wbServer) { await wbServer.stop(); wbServer = null; } },
  };

  await runBrokerServer({
    pfHome,
    startupLockPath,
    idleTtlMs,
    handlers,
    store,
    workbenchHost,
  });
}

async function runGuardCommand(args) {
  let eventName = 'pre-tool';
  let protocol = 'exit2';
  let probe = false;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--event' && args[i + 1]) { eventName = args[i + 1]; i += 1; }
    else if (args[i] === '--protocol' && args[i + 1]) { protocol = args[i + 1]; i += 1; }
    else if (args[i] === '--probe') probe = true;
    else if (!args[i].startsWith('--') && i === 0) eventName = args[i];
  }
  const writeDeny = (msg) => {
    if (protocol === 'json-decision') { process.stdout.write(JSON.stringify({ decision: 'deny', reason: msg }) + '\n'); process.exitCode = 0; return; }
    if (protocol === 'cline-cancel') { process.stdout.write(JSON.stringify({ cancel: true, errorMessage: msg }) + '\n'); process.exitCode = 0; return; }
    process.stderr.write(`${msg}\n`);
    process.exitCode = 2;
  };
  let raw = '';
  if (!process.stdin.isTTY) {
    for await (const chunk of process.stdin) raw += chunk.toString('utf8');
  }
  let payload = {};
  if (raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) payload = parsed;
    } catch {
      writeDeny('[project-forge] Invalid guard JSON payload on stdin.');
      return;
    }
  }
  const envHome = typeof process.env.PF_HOME === 'string' && process.env.PF_HOME.trim() ? process.env.PF_HOME.trim() : null;
  const pfHome = envHome ? path.resolve(envHome) : path.join(os.homedir(), '.project-forge');
  const { runGuardEvent } = await import('../src/guard/pf-guard.mjs');
  const res = await runGuardEvent(eventName, payload, { pfHome, pfBinPath: BIN_PATH, defaultsDir: DEFAULTS_DIR, protocol, probe });
  if (res?.exitCode === 2 || res?.allow === false) {
    writeDeny(res?.stderr || '[project-forge] Blocked by policy guard.');
    return;
  }
  if (protocol === 'cline-cancel') process.stdout.write('{"cancel":false}\n');
  process.exitCode = typeof res?.exitCode === 'number' ? res.exitCode : 0;
}

async function main() {
  const argv = process.argv.slice(2);
  const sub = argv[0];

  if (sub === 'mcp') {
    await runMcpShim();
    return;
  }
  if (sub === 'broker') {
    await runBrokerCommand(argv.slice(1));
    return;
  }
  if (sub === 'guard') {
    await runGuardCommand(argv.slice(1));
    return;
  }

  const { runCli } = await import('../src/cli/commands.mjs');
  process.exitCode = await runCli(argv, { binPath: BIN_PATH, pkgRoot: PKG_ROOT });
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  process.stderr.write(`pf error: ${msg}\n`);
  process.exitCode = err?.exitCode || 1;
});
