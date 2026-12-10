import { spawn, spawnSync } from 'node:child_process';

const DEFAULT_TIMEOUT_MS = 15_000;
const TOKEN_PREFIXES = ['ghp_', 'github_pat_', 'glpat-', 'sk-', 'Bearer ', 'token '];
const TOKEN_DELIMS = ' \t\r\n"\'`,;)}]>';

export const buildWorkpadMarker = (marker) => {
  const raw = String(marker || 'default').trim() || 'default';
  if (raw.includes('-->') || raw.includes('<!--')) {
    const err = new Error('Workpad marker must not contain HTML comment delimiters');
    err.code = 'PF_E_INVALID_WORKPAD_MARKER';
    throw err;
  }
  return `<!-- pf:workpad:${raw} -->`;
};

export function embedWorkpadMarker(marker, markdown) {
  const tag = buildWorkpadMarker(marker);
  const body = String(markdown ?? '');
  return body.includes(tag) ? body : `${tag}\n${body}`;
}

export function redactTokens(text, secrets = []) {
  let out = String(text ?? '');
  if (!out) return out;
  for (const s of secrets) {
    if (typeof s === 'string' && s.length >= 4) out = out.replaceAll(s, '[REDACTED]');
  }
  for (const prefix of TOKEN_PREFIXES) {
    let idx = out.indexOf(prefix);
    while (idx !== -1) {
      const start = prefix.endsWith(' ') ? idx + prefix.length : idx;
      let end = start;
      while (end < out.length && !TOKEN_DELIMS.includes(out[end])) end += 1;
      if (end > start) {
        out = `${out.slice(0, start)}[REDACTED]${out.slice(end)}`;
        idx = out.indexOf(prefix, start + 10);
      } else {
        idx = out.indexOf(prefix, idx + prefix.length);
      }
    }
  }
  return out;
}

function killTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return;
  if (process.platform === 'win32') {
    try {
      spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true, timeout: 4000 });
    } catch {
      try { process.kill(pid, 'SIGKILL'); } catch {}
    }
    return;
  }
  try { process.kill(-pid, 'SIGTERM'); } catch {
    try { process.kill(pid, 'SIGTERM'); } catch {}
  }
}

export function execCli(bin, args = [], opts = {}) {
  const startMs = Date.now();
  const timeoutMs = typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0 ? opts.timeoutMs : DEFAULT_TIMEOUT_MS;
  const secrets = Array.isArray(opts.secrets) ? opts.secrets : [];

  return new Promise((resolve) => {
    let settled = false;
    let timedOut = false;
    let timer = null;
    const outChunks = [];
    const errChunks = [];

    const done = (exitCode, errMsg = null) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      const stdout = Buffer.concat(outChunks).toString('utf8');
      const stderr = redactTokens(Buffer.concat(errChunks).toString('utf8') || (errMsg ?? ''), secrets);
      resolve({ ok: exitCode === 0 && !timedOut, exitCode, stdout, stderr, timedOut, durationMs: Date.now() - startMs });
    };

    let child;
    try {
      child = spawn(String(bin), args.map(String), {
        cwd: opts.cwd,
        env: opts.env ?? process.env,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: process.platform !== 'win32',
      });
    } catch (err) {
      done(-1, err?.message ?? String(err));
      return;
    }

    child.stdout?.on('data', (c) => outChunks.push(c));
    child.stderr?.on('data', (c) => errChunks.push(c));
    timer = setTimeout(() => {
      timedOut = true;
      if (child.pid) killTree(child.pid);
    }, timeoutMs);
    timer.unref();

    child.on('error', (err) => done(-1, err?.message ?? String(err)));
    child.on('close', (code) => done(timedOut ? -1 : (typeof code === 'number' ? code : -1)));
  });
}

export async function forgeFetch(url, opts = {}) {
  const method = opts.method ?? 'GET';
  const timeoutMs = typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0 ? opts.timeoutMs : DEFAULT_TIMEOUT_MS;
  const secrets = Array.isArray(opts.secrets) ? opts.secrets : [];
  const headers = { Accept: 'application/json', ...(opts.headers ?? {}) };

  let body;
  if (opts.body !== undefined && opts.body !== null) {
    body = typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    if (typeof opts.body !== 'string' && !headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'application/json';
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref();

  try {
    const res = await fetch(url, { method, headers, body, redirect: 'manual', signal: controller.signal });
    if (res.status >= 300 && res.status < 400) {
      const err = new Error(`forgeFetch blocked redirect (${res.status}) for ${redactTokens(url, secrets)}`);
      err.code = 'PF_E_FORGE_REDIRECT';
      err.status = res.status;
      throw err;
    }
    const rawText = await res.text();
    if (res.status < 200 || res.status >= 300) {
      const err = new Error(`forgeFetch HTTP ${res.status}: ${redactTokens(rawText.slice(0, 400), secrets)}`);
      err.code = 'PF_E_FORGE_HTTP';
      err.status = res.status;
      throw err;
    }
    if (!rawText.trim()) return { status: res.status, data: null };
    try {
      return { status: res.status, data: JSON.parse(rawText) };
    } catch {
      const err = new Error(`forgeFetch invalid JSON response (${res.status})`);
      err.code = 'PF_E_FORGE_JSON';
      err.status = res.status;
      throw err;
    }
  } catch (err) {
    if (err?.name === 'AbortError') {
      const tErr = new Error(`forgeFetch timed out after ${timeoutMs}ms`);
      tErr.code = 'PF_E_FORGE_TIMEOUT';
      throw tErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function sleepMs(ms) {
  if (!(ms > 0)) return;
  await new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    t.unref();
  });
}
