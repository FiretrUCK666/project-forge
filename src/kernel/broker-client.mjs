// Broker IPC client: OS-native endpoint computation, NDJSON JSON-RPC 2.0
// framing, single-probe connect, and race-free startup.lock spawning.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { delayMs, makeError, safeUsername, sha256Hex } from './primitives.mjs';

export const MAX_FRAME_BYTES = 4 * 1024 * 1024;
const STALE_LOCK_MS = 15_000;
const POSIX_SUN_PATH_LIMIT = 104;

export function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    fs.unlinkSync(filePath);
  } catch {
    // Ignore ENOENT or already-removed files.
  }
}

export function computeBrokerEndpoint(pfHome) {
  const resolvedHome = path.resolve(pfHome);
  const runDir = path.join(resolvedHome, 'run');
  const lockPath = path.join(runDir, 'startup.lock');

  if (process.platform === 'win32') {
    const sidHash = sha256Hex(`${safeUsername()}|${resolvedHome.toLowerCase()}`).slice(0, 16);
    return { kind: 'pipe', endpoint: `\\\\.\\pipe\\pf-broker-${sidHash}`, lockPath };
  }

  const candidate = path.join(runDir, 'broker.sock');
  if (Buffer.byteLength(candidate, 'utf8') < POSIX_SUN_PATH_LIMIT) {
    return { kind: 'unix', endpoint: candidate, lockPath };
  }

  const uid = typeof process.getuid === 'function' ? process.getuid() : 0;
  const fallbackDir = path.join('/tmp', `pf-${uid}-${sha256Hex(resolvedHome).slice(0, 8)}`);
  return { kind: 'unix', endpoint: path.join(fallbackDir, 'broker.sock'), lockPath };
}

function isProcessAlive(pid) {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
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
    if (pong && pong.ok === true) return { client, pong };
    await client.close();
    return null;
  } catch {
    if (client) {
      try { await client.close(); } catch {}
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
    const existing = await tryConnectAndPing(endpoint, Math.min(800, Math.max(200, deadline - Date.now())));
    if (existing) return existing.client;

    fs.mkdirSync(path.dirname(lockPath), { recursive: true, mode: 0o700 });
    let acquired = false;
    try {
      const fd = fs.openSync(lockPath, 'wx', 0o600);
      try {
        fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: Date.now(), endpoint }), 'utf8');
      } finally {
        fs.closeSync(fd);
      }
      acquired = true;
    } catch (err) {
      if (err && err.code === 'EEXIST') tryCleanStaleLock(lockPath);
      else throw err;
    }

    if (acquired) {
      const brokerEnv = { ...process.env, PF_HOME: resolvedHome };
      for (const k of Object.keys(brokerEnv)) {
        if (k.toUpperCase() === 'NODE_PENDING_PIPE_INSTANCES') delete brokerEnv[k];
      }
      try {
        const child = spawn(
          process.execPath,
          [binPath, 'broker', '--startup-lock', lockPath],
          { detached: true, stdio: 'ignore', windowsHide: true, env: brokerEnv }
        );
        child.unref();
      } catch (spawnErr) {
        safeUnlink(lockPath);
        throw spawnErr;
      }

      while (Date.now() < deadline) {
        const connected = await tryConnectAndPing(endpoint, 500);
        if (connected) return connected.client;
        await delayMs(50);
      }
      break;
    }

    const jitter = 50 + Math.floor(Math.random() * 100);
    await delayMs(Math.min(jitter, Math.max(10, deadline - Date.now())));
  }

  throw makeError('PF_E_BROKER_CONNECT_TIMEOUT', `Timed out connecting to broker at ${endpoint}`);
}
