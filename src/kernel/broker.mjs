// Axiom 4: OS-native IPC (Windows Named Pipe / POSIX <104B Unix Socket),
// NDJSON JSON-RPC 2.0 framing, race-free startup.lock election, zero-zombie
// shim watchdog, and idle broker shutdown with WAL checkpoint.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { closeStore, normalizeRow, sha256Hex } from './store.mjs';

export const MAX_FRAME_BYTES = 4 * 1024 * 1024;
const STALE_LOCK_MS = 15_000;
const POSIX_SUN_PATH_LIMIT = 104;

function makeError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function delayMs(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    fs.unlinkSync(filePath);
  } catch {
    // Ignore ENOENT or already-removed files.
  }
}

function safeUsername() {
  try {
    const info = os.userInfo();
    if (info && typeof info.username === 'string' && info.username.length > 0) {
      return info.username;
    }
  } catch {
    // Fallback to environment variables when passwd lookup fails.
  }
  return process.env.USERNAME || process.env.USER || 'user';
}

export function computeBrokerEndpoint(pfHome) {
  const resolvedHome = path.resolve(pfHome);
  const runDir = path.join(resolvedHome, 'run');
  const lockPath = path.join(runDir, 'startup.lock');

  if (process.platform === 'win32') {
    const sidHash = sha256Hex(`${safeUsername()}|${resolvedHome.toLowerCase()}`).slice(0, 16);
    return {
      kind: 'pipe',
      endpoint: `\\\\.\\pipe\\pf-broker-${sidHash}`,
      lockPath,
    };
  }

  const candidate = path.join(runDir, 'broker.sock');
  if (Buffer.byteLength(candidate, 'utf8') < POSIX_SUN_PATH_LIMIT) {
    return {
      kind: 'unix',
      endpoint: candidate,
      lockPath,
    };
  }

  const uid = typeof process.getuid === 'function' ? process.getuid() : 0;
  const fallbackDir = path.join('/tmp', `pf-${uid}-${sha256Hex(resolvedHome).slice(0, 8)}`);
  return {
    kind: 'unix',
    endpoint: path.join(fallbackDir, 'broker.sock'),
    lockPath,
  };
}

function isProcessAlive(pid) {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err && err.code === 'EPERM') return true;
    return false;
  }
}

function createRpcClientFromSocket(socket, endpoint) {
  let nextId = 1;
  let closed = false;
  const pending = new Map();
  let buf = Buffer.alloc(0);

  function failAll(err) {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    pending.clear();
  }

  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    if (buf.byteLength > MAX_FRAME_BYTES) {
      failAll(makeError('PF_E_FRAME_TOO_LARGE', 'Broker response frame exceeded 4 MiB limit'));
      socket.destroy();
      return;
    }
    while (true) {
      const nlIdx = buf.indexOf(0x0a);
      if (nlIdx === -1) break;
      const lineBuf = buf.subarray(0, nlIdx);
      buf = buf.subarray(nlIdx + 1);
      if (lineBuf.byteLength === 0) continue;
      let msg;
      try {
        msg = JSON.parse(lineBuf.toString('utf8'));
      } catch {
        continue;
      }
      if (msg && typeof msg === 'object' && !Array.isArray(msg) && Object.hasOwn(msg, 'id') && pending.has(msg.id)) {
        const entry = pending.get(msg.id);
        pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (Object.hasOwn(msg, 'error') && msg.error) {
          const rpcErr = makeError(msg.error.data?.code || 'PF_E_RPC', msg.error.message || 'Broker RPC error');
          rpcErr.rpcCode = msg.error.code;
          rpcErr.data = msg.error.data;
          entry.reject(rpcErr);
        } else {
          entry.resolve(msg.result);
        }
      }
    }
  });

  socket.on('error', (err) => {
    closed = true;
    failAll(err);
  });

  socket.on('close', () => {
    closed = true;
    failAll(makeError('PF_E_BROKER_CLOSED', 'Broker IPC connection closed'));
  });

  function call(method, params = {}, callTimeoutMs = 15_000) {
    if (closed) {
      return Promise.reject(makeError('PF_E_BROKER_CLOSED', 'Broker IPC connection already closed'));
    }
    const id = nextId;
    nextId += 1;
    const frame = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
    if (Buffer.byteLength(frame, 'utf8') > MAX_FRAME_BYTES) {
      return Promise.reject(makeError('PF_E_FRAME_TOO_LARGE', 'Request frame exceeds 4 MiB limit'));
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(makeError('PF_E_RPC_TIMEOUT', `Broker RPC timeout for method ${method}`));
      }, callTimeoutMs);
      timer.unref();
      pending.set(id, { resolve, reject, timer });
      socket.write(frame, 'utf8');
    });
  }

  function close() {
    if (closed) return Promise.resolve();
    closed = true;
    return new Promise((resolve) => {
      socket.once('close', () => resolve());
      socket.end();
      setTimeout(() => {
        if (!socket.destroyed) socket.destroy();
        resolve();
      }, 200).unref();
    });
  }

  return { endpoint, call, close, socket };
}

export function tryConnectOnce(endpoint, connectTimeoutMs = 800) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(endpoint);
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(makeError('PF_E_CONNECT_TIMEOUT', 'IPC connect timeout'));
    }, connectTimeoutMs);
    timer.unref();

    socket.once('connect', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(createRpcClientFromSocket(socket, endpoint));
    });

    socket.once('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
  });
}

export async function tryConnectAndPing(endpoint, timeoutMs = 1000) {
  let client = null;
  try {
    client = await tryConnectOnce(endpoint, timeoutMs);
    const pong = await client.call('broker/ping', {}, timeoutMs);
    if (pong && pong.ok === true) {
      return { client, pong };
    }
    await client.close();
    return null;
  } catch {
    if (client) {
      try {
        await client.close();
      } catch {
        // Ignore cleanup failure.
      }
    }
    return null;
  }
}

export async function tryBrokerCall(pfHome, method, params = {}, timeoutMs = 180) {
  let client = null;
  try {
    const { endpoint } = computeBrokerEndpoint(path.resolve(pfHome));
    client = await tryConnectOnce(endpoint, timeoutMs);
    return await client.call(method, params, timeoutMs);
  } catch {
    return null;
  } finally {
    if (client) {
      try { await client.close(); } catch {}
    }
  }
}

function tryCleanStaleLock(lockPath) {
  let raw = '';
  try {
    raw = fs.readFileSync(lockPath, 'utf8');
  } catch {
    return;
  }
  let lock = null;
  try {
    lock = JSON.parse(raw);
  } catch {
    // Treat unreadable lock older than stale threshold as stale.
    try {
      const stat = fs.statSync(lockPath);
      if (Date.now() - stat.mtimeMs <= STALE_LOCK_MS) return;
    } catch {
      return;
    }
  }
  const deadOwner = lock && typeof lock.pid === 'number' && !isProcessAlive(lock.pid);
  const expired = !lock || (typeof lock.startedAt === 'number' && Date.now() - lock.startedAt > STALE_LOCK_MS);
  if (!deadOwner && !expired) return;

  // Atomic rename before unlink prevents deleting a newly elected winner's lock.
  const stalePath = `${lockPath}.stale.${process.pid}.${Date.now()}`;
  try {
    fs.renameSync(lockPath, stalePath);
    fs.unlinkSync(stalePath);
  } catch {
    // Another contender already renamed or removed the stale lock.
  }
}

export async function ensureBrokerConnected(pfHome, binPath, opts = {}) {
  const resolvedHome = path.resolve(pfHome);
  const timeoutMs = Math.max(1000, Number(opts.timeoutMs ?? 5000));
  const deadline = Date.now() + timeoutMs;
  const { endpoint, lockPath } = computeBrokerEndpoint(resolvedHome);

  while (Date.now() < deadline) {
    // Step 1: Connect-first probe.
    const existing = await tryConnectAndPing(endpoint, Math.min(800, Math.max(200, deadline - Date.now())));
    if (existing) {
      return existing.client;
    }

    // Step 2: Exclusive startup.lock election.
    fs.mkdirSync(path.dirname(lockPath), { recursive: true, mode: 0o700 });
    let acquired = false;
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600);
      try {
        const lockBody = JSON.stringify({
          pid: process.pid,
          startedAt: Date.now(),
          endpoint,
        });
        fs.writeFileSync(fd, lockBody, 'utf8');
      } finally {
        fs.closeSync(fd);
      }
      acquired = true;
    } catch (err) {
      if (err && err.code === 'EEXIST') {
        tryCleanStaleLock(lockPath);
      } else {
        throw err;
      }
    }

    if (acquired) {
      // Step 4: Spawn detached broker with sanitized NODE_PENDING_PIPE_INSTANCES.
      const brokerEnv = { ...process.env, PF_HOME: resolvedHome };
      for (const k of Object.keys(brokerEnv)) {
        if (k.toUpperCase() === 'NODE_PENDING_PIPE_INSTANCES') delete brokerEnv[k];
      }
      try {
        const child = spawn(
          process.execPath,
          [binPath, 'broker', '--startup-lock', lockPath],
          {
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
            env: brokerEnv,
          }
        );
        child.unref();
      } catch (spawnErr) {
        safeUnlink(lockPath);
        throw spawnErr;
      }

      // Poll until broker listens and answers broker/ping.
      while (Date.now() < deadline) {
        const connected = await tryConnectAndPing(endpoint, 500);
        if (connected) {
          return connected.client;
        }
        await delayMs(50);
      }
      break;
    }

    const jitter = 50 + Math.floor(Math.random() * 100);
    await delayMs(Math.min(jitter, Math.max(10, deadline - Date.now())));
  }

  throw makeError('PF_E_BROKER_CONNECT_TIMEOUT', `Timed out connecting to broker at ${endpoint}`);
}

function sendJsonRpc(socket, msg) {
  if (!socket.destroyed && socket.writable) {
    socket.write(JSON.stringify(msg) + '\n', 'utf8');
  }
}

export async function runBrokerServer(opts) {
  const resolvedHome = path.resolve(opts.pfHome);
  const startupLockPath = opts.startupLockPath || null;
  const idleTtlMs = Math.max(
    250,
    Number(opts.idleTtlMs ?? process.env.PF_BROKER_IDLE_MS ?? 300_000)
  );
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
      const row = normalizeRow(
        store.db.prepare('SELECT COUNT(*) AS cnt FROM interrupts WHERE status = ?').get('pending')
      );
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
      try {
        sock.end();
        sock.destroy();
      } catch {
        // Ignore socket teardown error.
      }
    }
    sockets.clear();
    server.close(() => {
      if (store) closeStore(store, { checkpoint: true });
      if (kind === 'unix') safeUnlink(endpoint);
      if (opts.noProcessExit !== true) {
        process.exit(exitCode);
      }
    });
    setTimeout(() => {
      if (store) closeStore(store, { checkpoint: true });
      if (kind === 'unix') safeUnlink(endpoint);
      if (opts.noProcessExit !== true) {
        process.exit(exitCode);
      }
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

    socket.on('error', () => {
      // Handled by close listener.
    });

    async function processFrame(rawLine) {
      let req;
      try {
        req = JSON.parse(rawLine);
      } catch {
        sendJsonRpc(socket, {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Invalid JSON frame' },
        });
        return;
      }

      if (!req || typeof req !== 'object' || Array.isArray(req)) {
        sendJsonRpc(socket, {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid Request' },
        });
        return;
      }

      const id = Object.hasOwn(req, 'id') ? req.id : null;
      const method = typeof req.method === 'string' ? req.method : '';
      const params = Object.hasOwn(req, 'params') ? req.params : {};

      if (method === 'broker/ping') {
        sendJsonRpc(socket, {
          jsonrpc: '2.0',
          id,
          result: { ok: true, pid: process.pid, startedAt, pfHome: resolvedHome },
        });
        return;
      }

      if (method === 'broker/shutdown') {
        const reply = JSON.stringify({
          jsonrpc: '2.0',
          id,
          result: { ok: true, shuttingDown: true },
        }) + '\n';
        if (!socket.destroyed && socket.writable) {
          socket.write(reply, 'utf8', () => {
            setTimeout(() => shutdown(0), 20).unref();
          });
        } else {
          setImmediate(() => shutdown(0));
        }
        return;
      }

      if (method === 'workbench/ensure') {
        if (workbenchHost && typeof workbenchHost.ensureStarted === 'function') {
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
      }

      const handler = Object.hasOwn(handlers, method) ? handlers[method] : null;
      if (typeof handler !== 'function') {
        sendJsonRpc(socket, {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${method}` },
        });
        return;
      }

      try {
        const result = await handler(params, {
          pfHome: resolvedHome,
          setSseCount: (n) => {
            activeSseClients = Math.max(0, Number(n) || 0);
          },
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
        sendJsonRpc(socket, {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Frame exceeds 4 MiB limit' },
        });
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
        try {
          fs.chmodSync(endpoint, 0o600);
        } catch {
          // Ignore chmod error on exotic filesystems.
        }
      }
      // Unlink startup.lock ONLY inside server.listen() success callback.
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
    if (Date.now() - idleSince >= idleTtlMs) {
      shutdown(0);
    }
  }, checkInterval);
  idleTimer.unref();

  const onSig = () => shutdown(0);
  process.on('SIGINT', onSig);
  process.on('SIGTERM', onSig);

  return {
    endpoint,
    shutdown,
    server,
  };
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
  const onStdoutError = (err) => {
    if (err && err.code === 'EPIPE') trigger();
  };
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
      if (err && err.code === 'ESRCH') {
        trigger();
      }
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
