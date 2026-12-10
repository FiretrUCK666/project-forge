// Controlled verification MCP sub-backend client:
// Lazy single-flight spawn, drained 1 MiB stderr ring buffer, longest-prefix routing,
// <5s crash circuit breaker, -32601 on server-initiated elicitation/sampling, and hard
// localhost:<pfPort> port block via new URL() (zero regex).

import { spawn } from 'node:child_process';
import { buildSanitizedEnv } from '../../kernel/sandbox-contract.mjs';

export const DEFAULT_MAX_STDERR_BYTES = 1048576;
export const DEFAULT_CRASH_WINDOW_MS = 5000;

const UNSUPPORTED_SERVER_METHODS = new Set(['elicitation/create', 'sampling/createMessage']);
const URL_DELIMS = ' \t\r\n"\'`,;(){}<>';

function isAsciiDigit(c) { return c >= '0' && c <= '9'; }
function isSchemeChar(c) {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || isAsciiDigit(c) || c === '+' || c === '-' || c === '.';
}
function isHostChar(c) {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || isAsciiDigit(c) || c === '.' || c === '-' || c === ':' || c === '_';
}

function isLoopbackOrUnspecifiedHost(rawHost) {
  let h = String(rawHost ?? '').trim().toLowerCase();
  if (!h) return false;
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
  while (h.endsWith('.')) h = h.slice(0, -1);
  if (!h) return false;
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (h === '0.0.0.0' || h === '::1' || h === '::' || h === '0:0:0:0:0:0:0:1' || h === '0:0:0:0:0:0:0:0') return true;
  if (h.startsWith('127.')) {
    const parts = h.split('.');
    if (parts.length === 4 && parts.every((p) => p.length > 0 && p.length <= 3 && [...p].every(isAsciiDigit) && Number(p) <= 255)) return true;
  }
  if (h.startsWith('::ffff:')) {
    const tail = h.slice(7);
    if (tail === '0.0.0.0' || tail === '0:0' || tail.startsWith('127.')) return true;
    const colon = tail.indexOf(':');
    if (colon > 0) {
      const hi = Number.parseInt(tail.slice(0, colon), 16);
      if (!Number.isNaN(hi) && hi >= 0x7f00 && hi <= 0x7fff) return true;
    }
  }
  return false;
}

export class StderrRingBuffer {
  constructor(maxBytes = DEFAULT_MAX_STDERR_BYTES) {
    this.maxBytes = Math.max(1024, Number(maxBytes) || DEFAULT_MAX_STDERR_BYTES);
    this.chunks = [];
    this.totalBytes = 0;
  }

  push(chunk) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    if (buf.byteLength === 0) return;
    if (buf.byteLength >= this.maxBytes) {
      this.chunks = [buf.subarray(buf.byteLength - this.maxBytes)];
      this.totalBytes = this.maxBytes;
      return;
    }
    this.chunks.push(buf);
    this.totalBytes += buf.byteLength;
    while (this.totalBytes > this.maxBytes && this.chunks.length > 0) {
      const overflow = this.totalBytes - this.maxBytes;
      const head = this.chunks[0];
      if (head.byteLength <= overflow) {
        this.chunks.shift();
        this.totalBytes -= head.byteLength;
      } else {
        this.chunks[0] = head.subarray(overflow);
        this.totalBytes -= overflow;
      }
    }
  }

  toString() {
    return Buffer.concat(this.chunks, this.totalBytes).toString('utf8');
  }
}

export function isBlockedLocalhostPortUrl(rawValue, blockedPort) {
  if (typeof rawValue !== 'string' || blockedPort === null || blockedPort === undefined) return { blocked: false };
  const targetPort = Number(blockedPort);
  if (!Number.isInteger(targetPort) || targetPort <= 0) return { blocked: false };
  const trimmed = rawValue.trim();
  if (trimmed.length === 0) return { blocked: false };

  const candidates = new Set();
  if (trimmed.includes('://')) candidates.add(trimmed);
  for (let idx = trimmed.indexOf('://'); idx !== -1; idx = trimmed.indexOf('://', idx + 3)) {
    let s = idx;
    while (s > 0 && isSchemeChar(trimmed[s - 1])) s -= 1;
    let e = idx + 3;
    while (e < trimmed.length && !URL_DELIMS.includes(trimmed[e])) e += 1;
    if (s < idx && e > idx + 3) candidates.add(trimmed.slice(s, e));
  }
  const portSuffix = `:${targetPort}`;
  for (let pos = trimmed.indexOf(portSuffix); pos !== -1; pos = trimmed.indexOf(portSuffix, pos + 1)) {
    const after = trimmed[pos + portSuffix.length] || '';
    if (after && isAsciiDigit(after)) continue;
    if (pos > 0 && trimmed[pos - 1] === ']') {
      const open = trimmed.lastIndexOf('[', pos - 1);
      if (open !== -1) candidates.add(`http://${trimmed.slice(open, pos)}${portSuffix}`);
      continue;
    }
    let s = pos;
    while (s > 0 && isHostChar(trimmed[s - 1])) s -= 1;
    const tok = trimmed.slice(s, pos);
    if (!tok) continue;
    if (tok.includes(':')) {
      candidates.add(`http://[${tok}]${portSuffix}`);
      const lastColon = tok.lastIndexOf(':');
      if (lastColon + 1 < tok.length) candidates.add(`http://${tok.slice(lastColon + 1)}${portSuffix}`);
    } else {
      candidates.add(`http://${tok}${portSuffix}`);
    }
  }

  for (const cand of candidates) {
    let parsed;
    try { parsed = new URL(cand); } catch { continue; }
    const host = parsed.hostname.toLowerCase();
    if (!isLoopbackOrUnspecifiedHost(host)) continue;
    const effectivePort = parsed.port
      ? Number(parsed.port)
      : (parsed.protocol === 'https:' || parsed.protocol === 'wss:' ? 443 : 80);
    if (effectivePort === targetPort) return { blocked: true, url: trimmed, host, port: effectivePort };
  }
  return { blocked: false };
}

export function findBlockedPortInArgs(value, blockedPort, depth = 0) {
  if (depth > 12 || value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const check = isBlockedLocalhostPortUrl(value, blockedPort);
    return check.blocked ? check : null;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findBlockedPortInArgs(value[i], blockedPort, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof value === 'object') {
    for (const k of Object.keys(value)) {
      if (!Object.hasOwn(value, k)) continue;
      const hit = findBlockedPortInArgs(value[k], blockedPort, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

export class ControlledMcpSubBackend {
  constructor(opts = {}) {
    this.catalogCachePath = opts.catalogCachePath ?? null;
    this.workbenchPort = opts.workbenchPort ?? opts.pfPort ?? null;
    this.maxStderrBytes = opts.maxStderrBytes ?? DEFAULT_MAX_STDERR_BYTES;
    this.crashWindowMs = opts.crashWindowMs ?? DEFAULT_CRASH_WINDOW_MS;
    this.spawnFn = opts.spawnFn ?? spawn;
    this.configs = new Map();
    this.states = new Map();
    this.nextReqId = 1;

    if (opts.backends && typeof opts.backends === 'object') {
      for (const id of Object.keys(opts.backends)) {
        if (Object.hasOwn(opts.backends, id)) this.registerBackend(id, opts.backends[id]);
      }
    }
  }

  registerBackend(backendId, config) {
    this.configs.set(backendId, {
      command: config.command,
      args: Array.isArray(config.args) ? [...config.args] : [],
      cwd: config.cwd ?? process.cwd(),
      env: config.env ?? {},
      prefixes: Array.isArray(config.prefixes) ? [...config.prefixes] : [],
      cachedTools: Array.isArray(config.cachedTools) ? [...config.cachedTools] : [],
      timeoutMs: typeof config.timeoutMs === 'number' ? config.timeoutMs : 15_000,
    });
    if (!this.states.has(backendId)) {
      this.states.set(backendId, {
        child: null,
        spawningPromise: null,
        spawnedAt: 0,
        breakerOpen: false,
        consecutiveCrashes: 0,
        stderrRing: new StderrRingBuffer(this.maxStderrBytes),
        stdoutBuf: '',
        pending: new Map(),
      });
    }
  }

  async listCachedTools(backendId) {
    const cfg = this.configs.get(backendId);
    return cfg ? [...cfg.cachedTools] : [];
  }

  resolveBackendByToolName(toolName) {
    if (typeof toolName !== 'string' || toolName.length === 0) return null;
    const candidates = [];
    for (const [backendId, cfg] of this.configs.entries()) {
      for (const prefix of cfg.prefixes) {
        if (typeof prefix === 'string' && prefix.length > 0) {
          candidates.push({ prefix, backendId });
        }
      }
    }
    candidates.sort((a, b) => b.prefix.length - a.prefix.length);
    for (const item of candidates) {
      if (toolName.startsWith(item.prefix)) return item.backendId;
    }
    return null;
  }

  getStderr(backendId) {
    const st = this.states.get(backendId);
    return st ? st.stderrRing.toString() : '';
  }

  getBackendState(backendId) {
    const st = this.states.get(backendId);
    if (!st) return null;
    return {
      spawned: Boolean(st.child),
      breakerOpen: st.breakerOpen,
      consecutiveCrashes: st.consecutiveCrashes,
      stderrBytes: st.stderrRing.totalBytes,
    };
  }

  _handleStdoutLine(state, line) {
    const trimmed = line.trim();
    if (trimmed.length === 0) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      return;
    }
    // Reject server-initiated elicitation/sampling with JSON-RPC -32601 immediately.
    if (typeof msg.method === 'string' && Object.hasOwn(msg, 'id') && UNSUPPORTED_SERVER_METHODS.has(msg.method)) {
      if (state.child && state.child.stdin && !state.child.stdin.destroyed) {
        state.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } })}\n`);
      }
      return;
    }
    if (Object.hasOwn(msg, 'id') && state.pending.has(msg.id)) {
      const entry = state.pending.get(msg.id);
      state.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error) entry.reject(Object.assign(new Error(msg.error.message || 'Sub-backend error'), { rpcError: msg.error }));
      else entry.resolve(msg.result);
    }
  }

  async _ensureSpawned(backendId) {
    const cfg = this.configs.get(backendId);
    const state = this.states.get(backendId);
    if (!cfg || !state) {
      const err = new Error(`Unknown sub-backend: ${String(backendId)}`);
      err.code = 'PF_E_UNKNOWN_SUBBACKEND';
      throw err;
    }
    if (state.breakerOpen) {
      const err = new Error(`Sub-backend "${backendId}" crash circuit breaker is open`);
      err.code = 'PF_E_SUBBACKEND_BREAKER_OPEN';
      err.reason = 'subbackend_crash_breaker';
      throw err;
    }
    if (state.child && !state.child.killed && state.child.exitCode === null) return state;
    if (state.spawningPromise) return state.spawningPromise;

    state.spawningPromise = new Promise((resolve, reject) => {
      const env = buildSanitizedEnv(process.env, cfg.env);
      const child = this.spawnFn(cfg.command, cfg.args, { cwd: cfg.cwd, env, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
      state.child = child;
      state.spawnedAt = Date.now();
      state.stdoutBuf = '';

      if (child.stderr) {
        child.stderr.on('data', (chunk) => state.stderrRing.push(chunk));
      }
      if (child.stdout) {
        child.stdout.on('data', (chunk) => {
          state.stdoutBuf += chunk.toString('utf8');
          let nl = state.stdoutBuf.indexOf('\n');
          while (nl !== -1) {
            const line = state.stdoutBuf.slice(0, nl);
            state.stdoutBuf = state.stdoutBuf.slice(nl + 1);
            this._handleStdoutLine(state, line);
            nl = state.stdoutBuf.indexOf('\n');
          }
        });
      }

      const failPending = (reasonMsg) => {
        for (const [id, entry] of state.pending.entries()) {
          clearTimeout(entry.timer);
          const e = new Error(reasonMsg);
          e.code = state.breakerOpen ? 'PF_E_SUBBACKEND_BREAKER_OPEN' : 'PF_E_SUBBACKEND_EXITED';
          e.reason = 'subbackend_crash_breaker';
          entry.reject(e);
          state.pending.delete(id);
        }
      };

      child.on('exit', () => {
        const lifetime = Date.now() - state.spawnedAt;
        state.child = null;
        state.spawningPromise = null;
        state.consecutiveCrashes += 1;
        if (lifetime < this.crashWindowMs || state.consecutiveCrashes >= 2) {
          state.breakerOpen = true;
        }
        failPending(`Sub-backend "${backendId}" exited after ${lifetime}ms`);
      });

      child.on('error', (err) => {
        state.child = null;
        state.spawningPromise = null;
        state.consecutiveCrashes += 1;
        state.breakerOpen = true;
        failPending(err.message);
        reject(err);
      });

      queueMicrotask(() => {
        if (state.child === child) resolve(state);
      });
    });

    try {
      return await state.spawningPromise;
    } finally {
      if (state.child) state.spawningPromise = null;
    }
  }

  async callTool(backendId, toolName, args = {}, lease = null) {
    const blocked = findBlockedPortInArgs(args, this.workbenchPort);
    if (blocked) {
      const err = new Error(`WORKBENCH_PORT_FORBIDDEN: access to loopback port ${blocked.port} (${blocked.url}) is blocked`);
      err.code = 'WORKBENCH_PORT_FORBIDDEN';
      throw err;
    }

    const resolvedId = backendId || this.resolveBackendByToolName(toolName);
    if (!resolvedId || !this.configs.has(resolvedId)) {
      return { ok: false, verdict: 'unavailable', reason: 'unknown_subbackend', code: 'PF_E_UNKNOWN_SUBBACKEND' };
    }
    const state = this.states.get(resolvedId);
    if (state.breakerOpen) {
      return { ok: false, verdict: 'unavailable', reason: 'subbackend_crash_breaker', code: 'PF_E_SUBBACKEND_BREAKER_OPEN' };
    }

    let active;
    try {
      active = await this._ensureSpawned(resolvedId);
    } catch (err) {
      return {
        ok: false,
        verdict: 'unavailable',
        reason: err?.reason || 'subbackend_crash_breaker',
        code: err?.code || 'PF_E_SUBBACKEND_BREAKER_OPEN',
        stderrTail: state.stderrRing.toString(),
      };
    }

    const cfg = this.configs.get(resolvedId);
    const id = this.nextReqId;
    this.nextReqId += 1;

    try {
      const result = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          active.pending.delete(id);
          const err = new Error(`Sub-backend "${resolvedId}" tool call timed out`);
          err.code = 'PF_E_SUBBACKEND_TIMEOUT';
          reject(err);
        }, cfg.timeoutMs);
        active.pending.set(id, { resolve, reject, timer });
        const frame = JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: toolName, arguments: args, lease } });
        active.child.stdin.write(`${frame}\n`);
      });
      active.consecutiveCrashes = 0;
      return { ok: true, verdict: 'verified', backendId: resolvedId, result, stderrTail: active.stderrRing.toString() };
    } catch (err) {
      return {
        ok: false,
        verdict: active.breakerOpen ? 'unavailable' : 'failed',
        reason: active.breakerOpen ? 'subbackend_crash_breaker' : (err?.code || 'subbackend_call_failed'),
        code: err?.code || 'PF_E_SUBBACKEND_CALL_FAILED',
        message: err instanceof Error ? err.message : String(err),
        stderrTail: active.stderrRing.toString(),
      };
    }
  }

  async shutdownAll() {
    const waiters = [];
    for (const state of this.states.values()) {
      for (const [id, entry] of state.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(Object.assign(new Error('Sub-backend shutdown'), { code: 'PF_E_SUBBACKEND_SHUTDOWN' }));
        state.pending.delete(id);
      }
      const child = state.child;
      state.child = null;
      state.spawningPromise = null;
      if (child && child.exitCode === null) {
        waiters.push(new Promise((resolve) => {
          let settled = false;
          const done = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve();
          };
          child.once('exit', done);
          const timer = setTimeout(() => {
            try { child.kill('SIGKILL'); } catch { /* ignore */ }
            done();
          }, 1000);
          timer.unref();
          try { if (child.stdin && !child.stdin.destroyed) child.stdin.end(); } catch { /* ignore */ }
          try { child.kill('SIGTERM'); } catch { done(); }
        }));
      }
    }
    if (waiters.length > 0) await Promise.all(waiters);
  }
}
