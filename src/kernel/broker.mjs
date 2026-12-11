// Axiom 4: Broker IPC server, zero-zombie shim watchdog, idle shutdown with
// WAL checkpoint, and re-exported client connection helpers.

import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { closeStore, normalizeRow } from './store.mjs';
import {
  computeBrokerEndpoint,
  ensureBrokerConnected,
  MAX_FRAME_BYTES,
  safeUnlink,
  tryBrokerCall,
  tryConnectAndPing,
  tryConnectOnce,
} from './broker-client.mjs';

export {
  computeBrokerEndpoint,
  ensureBrokerConnected,
  MAX_FRAME_BYTES,
  tryBrokerCall,
  tryConnectAndPing,
  tryConnectOnce,
};

function sendJsonRpc(socket, msg) {
  if (!socket.destroyed && socket.writable) {
    socket.write(JSON.stringify(msg) + '\n', 'utf8');
  }
}

export async function runBrokerServer(opts) {
  const resolvedHome = path.resolve(opts.pfHome);
  const startupLockPath = opts.startupLockPath || null;
  const idleTtlMs = Math.max(250, Number(opts.idleTtlMs ?? process.env.PF_BROKER_IDLE_MS ?? 300_000));
  const handlers = opts.handlers || {};
  const store = opts.store || null;
  const workbenchHost = opts.workbenchHost || null;
  const { kind, endpoint } = computeBrokerEndpoint(resolvedHome);
  const startedAt = new Date().toISOString();

  if (kind === 'unix') {
    fs.mkdirSync(path.dirname(endpoint), { recursive: true, mode: 0o700 });
    if (fs.existsSync(endpoint)) {
      const live = await tryConnectAndPing(endpoint, 400);
      if (live) {
        await live.client.close();
        safeUnlink(startupLockPath);
        if (store) closeStore(store, { checkpoint: false });
        return;
      }
      safeUnlink(endpoint);
    }
  }

  let activeIpcLeases = 0;
  let activeSseClients = 0;
  let idleSince = Date.now();
  let shuttingDown = false;
  const sockets = new Set();

  function countPendingInterrupts() {
    if (!store || !store.db) return 0;
    try {
      const row = normalizeRow(store.db.prepare('SELECT COUNT(*) AS cnt FROM interrupts WHERE status = ?').get('pending'));
      return row ? Number(row.cnt) : 0;
    } catch {
      return 0;
    }
  }

  let idleTimer = null;

  function shutdown(exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    if (idleTimer) clearInterval(idleTimer);
    if (workbenchHost && typeof workbenchHost.stop === 'function') {
      try { Promise.resolve(workbenchHost.stop()).catch(() => {}); } catch {}
    }
    for (const sock of sockets) {
      try { sock.end(); sock.destroy(); } catch {}
    }
    sockets.clear();
    server.close(() => {
      if (store) closeStore(store, { checkpoint: true });
      if (kind === 'unix') safeUnlink(endpoint);
      if (opts.noProcessExit !== true) process.exit(exitCode);
    });
    setTimeout(() => {
      if (store) closeStore(store, { checkpoint: true });
      if (kind === 'unix') safeUnlink(endpoint);
      if (opts.noProcessExit !== true) process.exit(exitCode);
    }, 500).unref();
  }

  const server = net.createServer((socket) => {
    if (shuttingDown) {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    activeIpcLeases += 1;
    idleSince = Date.now();
    let buf = Buffer.alloc(0);
    let frameQueue = Promise.resolve();

    socket.on('close', () => {
      sockets.delete(socket);
      activeIpcLeases = Math.max(0, activeIpcLeases - 1);
      if (activeIpcLeases === 0) idleSince = Date.now();
    });

    socket.on('error', () => {});

    async function processFrame(rawLine) {
      let req;
      try {
        req = JSON.parse(rawLine);
      } catch {
        sendJsonRpc(socket, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid JSON frame' } });
        return;
      }

      if (!req || typeof req !== 'object' || Array.isArray(req)) {
        sendJsonRpc(socket, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } });
        return;
      }

      const id = Object.hasOwn(req, 'id') ? req.id : null;
      const method = typeof req.method === 'string' ? req.method : '';
      const params = Object.hasOwn(req, 'params') ? req.params : {};

      if (method === 'broker/ping') {
        sendJsonRpc(socket, { jsonrpc: '2.0', id, result: { ok: true, pid: process.pid, startedAt, pfHome: resolvedHome } });
        return;
      }

      if (method === 'broker/shutdown') {
        const reply = JSON.stringify({ jsonrpc: '2.0', id, result: { ok: true, shuttingDown: true } }) + '\n';
        if (!socket.destroyed && socket.writable) {
          socket.write(reply, 'utf8', () => { setTimeout(() => shutdown(0), 20).unref(); });
        } else {
          setImmediate(() => shutdown(0));
        }
        return;
      }

      if (method === 'workbench/ensure' && workbenchHost && typeof workbenchHost.ensureStarted === 'function') {
        try {
          const info = await workbenchHost.ensureStarted({
            port: params?.port,
            setSseCount: (n) => { activeSseClients = Math.max(0, Number(n) || 0); },
          });
          sendJsonRpc(socket, { jsonrpc: '2.0', id, result: info });
        } catch (err) {
          sendJsonRpc(socket, { jsonrpc: '2.0', id, error: { code: -32000, message: err instanceof Error ? err.message : String(err) } });
        }
        return;
      }

      const handler = Object.hasOwn(handlers, method) ? handlers[method] : null;
      if (typeof handler !== 'function') {
        sendJsonRpc(socket, { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
        return;
      }

      try {
        const result = await handler(params, {
          pfHome: resolvedHome,
          setSseCount: (n) => { activeSseClients = Math.max(0, Number(n) || 0); },
        });
        if (workbenchHost && typeof workbenchHost.notifyMutation === 'function' && method !== 'run/status' && method !== 'workspace/list' && method !== 'interrupt/list' && method !== 'guard/stop-check') {
          try { workbenchHost.notifyMutation(method, params, result); } catch {}
        }
        sendJsonRpc(socket, { jsonrpc: '2.0', id, result });
      } catch (err) {
        sendJsonRpc(socket, {
          jsonrpc: '2.0',
          id,
          error: {
            code: -32000,
            message: err instanceof Error ? err.message : String(err),
            data: { code: err?.code || 'PF_E_INTERNAL' },
          },
        });
      }
    }

    socket.on('data', (chunk) => {
      idleSince = Date.now();
      buf = Buffer.concat([buf, chunk]);
      if (buf.byteLength > MAX_FRAME_BYTES) {
        sendJsonRpc(socket, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Frame exceeds 4 MiB limit' } });
        socket.destroy();
        return;
      }

      while (true) {
        const nlIdx = buf.indexOf(0x0a);
        if (nlIdx === -1) break;
        const lineBuf = buf.subarray(0, nlIdx);
        buf = buf.subarray(nlIdx + 1);
        if (lineBuf.byteLength === 0) continue;
        const rawLine = lineBuf.toString('utf8');
        frameQueue = frameQueue.then(() => processFrame(rawLine)).catch(() => {});
      }
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', (err) => {
      safeUnlink(startupLockPath);
      if (store) closeStore(store, { checkpoint: true });
      reject(err);
    });

    server.listen(endpoint, () => {
      if (kind === 'unix') {
        try { fs.chmodSync(endpoint, 0o600); } catch {}
      }
      safeUnlink(startupLockPath);
      resolve();
    });
  });

  const checkInterval = Math.min(500, Math.max(100, Math.floor(idleTtlMs / 4)));
  idleTimer = setInterval(() => {
    const pendingHumanInterrupts = countPendingInterrupts();
    if (activeIpcLeases > 0 || activeSseClients > 0 || pendingHumanInterrupts > 0) {
      idleSince = Date.now();
      return;
    }
    if (Date.now() - idleSince >= idleTtlMs) shutdown(0);
  }, checkInterval);
  idleTimer.unref();

  const onSig = () => shutdown(0);
  process.on('SIGINT', onSig);
  process.on('SIGTERM', onSig);

  return { endpoint, shutdown, server };
}

export function installShimWatchdog(opts) {
  const initialPpid = opts?.initialPpid ?? process.ppid;
  const intervalMs = Math.max(250, Number(opts?.intervalMs ?? 3000));
  const onShutdown = typeof opts?.onShutdown === 'function' ? opts.onShutdown : () => process.exit(0);
  let triggered = false;

  function trigger() {
    if (triggered) return;
    triggered = true;
    clearInterval(timer);
    onShutdown();
  }

  const onStdinEnd = () => trigger();
  const onStdinClose = () => trigger();
  const onStdoutError = (err) => { if (err && err.code === 'EPIPE') trigger(); };
  const onSignal = () => trigger();

  process.stdin.on('end', onStdinEnd);
  process.stdin.on('close', onStdinClose);
  process.stdout.on('error', onStdoutError);
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);

  const timer = setInterval(() => {
    if (process.platform !== 'win32' && process.ppid !== initialPpid) {
      trigger();
      return;
    }
    try {
      process.kill(initialPpid, 0);
    } catch (err) {
      if (err && err.code === 'ESRCH') trigger();
    }
  }, intervalMs);
  timer.unref();

  return function uninstallWatchdog() {
    clearInterval(timer);
    process.stdin.off('end', onStdinEnd);
    process.stdin.off('close', onStdinClose);
    process.stdout.off('error', onStdoutError);
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  };
}
