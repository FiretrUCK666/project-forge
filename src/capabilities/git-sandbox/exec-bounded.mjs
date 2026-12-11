import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const MAX_HEAD_BYTES = 32 * 1024 * 1024;
export const MAX_TAIL_BYTES = 1 * 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 15_000;
export const PUSH_GUARD_DISABLED_URL = 'DISABLED-USE-PF-KERNEL';

export const SAFE_ENV_ALLOWLIST = Object.freeze([
  'PATH', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'TEMP', 'TMP', 'TMPDIR',
  'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TERM',
  'NO_COLOR', 'CI', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'TZ', 'APPDATA', 'LOCALAPPDATA',
  'PROGRAMFILES', 'PROGRAMFILES(X86)', 'COMMONPROGRAMFILES', 'SYSTEMDRIVE', 'OS', 'NUMBER_OF_PROCESSORS',
]);

export const STRIPPED_ENV_KEYS = Object.freeze([
  'NODE_OPTIONS', 'PYTHONPATH', 'PYTHONSTARTUP', 'LD_PRELOAD', 'DYLD_INSERT_LIBRARIES',
  'RUBYOPT', 'PERL5OPT', 'BASH_ENV', 'ENV', 'GIT_EXTERNAL_DIFF', 'GIT_EXEC_PATH',
  'GIT_SSH_COMMAND', 'GIT_TEMPLATE_DIR', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR',
  'GIT_INDEX_FILE', 'NODE_PENDING_PIPE_INSTANCES', 'GH_TOKEN', 'GITHUB_TOKEN', 'GITLAB_TOKEN',
]);

const SAFE_ALLOWLIST_SET = new Set(SAFE_ENV_ALLOWLIST);
const STRIPPED_KEY_SET = new Set(STRIPPED_ENV_KEYS);

function isForbiddenEnvKey(key) {
  const upper = String(key).toUpperCase();
  if (STRIPPED_KEY_SET.has(upper)) return true;
  if (upper.startsWith('GIT_CONFIG_')) return true;
  if (upper === 'GIT_CONFIG') return true;
  return false;
}

export function buildPushGuardEnv(remoteNames = ['origin']) {
  const list = Array.isArray(remoteNames) ? remoteNames : ['origin'];
  const unique = [];
  const seen = new Set();

  for (const raw of list) {
    if (typeof raw !== 'string') continue;
    const name = raw.trim();
    if (!name || name.includes('\0') || name.includes('\n') || name.includes('\r')) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    unique.push(name);
  }

  const guardEnv = {
    GIT_CONFIG_COUNT: String(unique.length),
  };

  for (let i = 0; i < unique.length; i += 1) {
    guardEnv[`GIT_CONFIG_KEY_${i}`] = `remote.${unique[i]}.pushurl`;
    guardEnv[`GIT_CONFIG_VALUE_${i}`] = PUSH_GUARD_DISABLED_URL;
  }

  return guardEnv;
}

export function buildSanitizedExecEnv(opts = {}) {
  const baseEnv = opts.baseEnv ?? process.env;
  const extraEnv = opts.extraEnv ?? null;
  const pushGuardRemotes = opts.pushGuardRemotes ?? null;

  const out = {};

  if (baseEnv && typeof baseEnv === 'object') {
    for (const key of Object.keys(baseEnv)) {
      const value = baseEnv[key];
      if (value === undefined || value === null) continue;
      if (isForbiddenEnvKey(key)) continue;
      const upper = key.toUpperCase();
      if (!SAFE_ALLOWLIST_SET.has(upper)) continue;
      out[key] = String(value);
    }
  }

  if (extraEnv && typeof extraEnv === 'object') {
    for (const key of Object.keys(extraEnv)) {
      const value = extraEnv[key];
      if (value === undefined || value === null) continue;
      if (isForbiddenEnvKey(key)) continue;
      out[key] = String(value);
    }
  }

  out.GIT_TERMINAL_PROMPT = '0';

  if (Array.isArray(pushGuardRemotes)) {
    const guard = buildPushGuardEnv(pushGuardRemotes);
    for (const key of Object.keys(guard)) {
      out[key] = guard[key];
    }
  }

  return out;
}

const BARE_SHELL_NAMES = new Set([
  'sh', 'bash', 'zsh', 'dash', 'ash', 'ksh', 'cmd', 'cmd.exe', 'pwsh', 'pwsh.exe', 'powershell', 'powershell.exe',
]);
const SHELL_META_TOKENS = Object.freeze([';', '|', '&', '`', '$(', '>', '<', '\n', '\r', '\0']);

export function validateNonShellArgv(command, args = []) {
  if (typeof command !== 'string' || command.trim().length === 0) {
    return { ok: false, code: 'PF_E_UNSAFE_COMMAND', message: 'command must be a non-empty string' };
  }
  const cmd = command.trim();
  for (const tok of SHELL_META_TOKENS) {
    if (cmd.includes(tok)) {
      return { ok: false, code: 'PF_E_UNSAFE_COMMAND', message: `Unsafe shell token "${tok}" in command` };
    }
  }
  const base = path.basename(cmd).toLowerCase();
  if (BARE_SHELL_NAMES.has(base)) {
    return { ok: false, code: 'PF_E_UNSAFE_COMMAND', message: `Bare shell interpreter "${base}" is not allowed` };
  }
  if (!Array.isArray(args)) {
    return { ok: false, code: 'PF_E_UNSAFE_COMMAND', message: 'args must be an array' };
  }
  for (const a of args) {
    if (typeof a !== 'string' || a.includes('\0')) {
      return { ok: false, code: 'PF_E_UNSAFE_COMMAND', message: 'Invalid command argument' };
    }
  }
  return { ok: true, command: cmd, args: [...args] };
}

function parseCmdShimJsTarget(cmdFilePath) {
  let raw = '';
  try { raw = fs.readFileSync(cmdFilePath, 'utf8'); } catch { return null; }
  const dir = path.dirname(cmdFilePath);
  for (const line of raw.split('\n')) {
    const idx = line.toLowerCase().indexOf('dp0%');
    if (idx === -1) continue;
    let rest = line.slice(idx + 4).trim();
    if (rest.startsWith('\\') || rest.startsWith('/')) rest = rest.slice(1);
    const quoteEnd = rest.indexOf('"');
    const spaceEnd = rest.indexOf(' ');
    const end = quoteEnd !== -1 && (spaceEnd === -1 || quoteEnd < spaceEnd) ? quoteEnd : spaceEnd;
    const rel = (end === -1 ? rest : rest.slice(0, end)).trim();
    if (!rel || (!rel.endsWith('.js') && !rel.endsWith('.mjs') && !rel.endsWith('.cjs'))) continue;
    const resolved = path.resolve(dir, rel.replaceAll('\\', path.sep).replaceAll('/', path.sep));
    if (fs.existsSync(resolved)) return resolved;
  }
  return null;
}

export function resolveWindowsCmdShim(command, args = []) {
  if (process.platform !== 'win32' || typeof command !== 'string' || !command.trim()) {
    return { command, args };
  }
  const cmd = command.trim();
  const lower = cmd.toLowerCase();
  if (lower.endsWith('.cmd') || lower.endsWith('.bat')) {
    const js = fs.existsSync(cmd) ? parseCmdShimJsTarget(cmd) : null;
    return js ? { command: process.execPath, args: [js, ...args] } : { command: cmd, args };
  }
  if (path.isAbsolute(cmd) || cmd.includes('\\') || cmd.includes('/')) {
    if (fs.existsSync(cmd)) return { command: cmd, args };
    if (fs.existsSync(`${cmd}.exe`)) return { command: `${cmd}.exe`, args };
    if (fs.existsSync(`${cmd}.cmd`)) {
      const js = parseCmdShimJsTarget(`${cmd}.cmd`);
      if (js) return { command: process.execPath, args: [js, ...args] };
    }
    return { command: cmd, args };
  }
  const searchDirs = [path.dirname(process.execPath), ...String(process.env.PATH || '').split(path.delimiter).filter(Boolean)];
  for (const dir of searchDirs) {
    const exeCand = path.join(dir, lower.endsWith('.exe') ? cmd : `${cmd}.exe`);
    if (fs.existsSync(exeCand)) return { command: exeCand, args };
    const cmdCand = path.join(dir, `${cmd}.cmd`);
    if (fs.existsSync(cmdCand)) {
      const js = parseCmdShimJsTarget(cmdCand);
      if (js) return { command: process.execPath, args: [js, ...args] };
    }
  }
  return { command: cmd, args };
}

export class BoundedOutputBuffer {
  constructor(maxHeadBytes = MAX_HEAD_BYTES, maxTailBytes = MAX_TAIL_BYTES) {
    this.maxHeadBytes = Math.max(0, maxHeadBytes);
    this.maxTailBytes = Math.max(0, maxTailBytes);
    this.headChunks = [];
    this.headBytes = 0;
    this.tailChunks = [];
    this.tailBytes = 0;
    this.totalBytes = 0;
    this.truncated = false;
  }

  push(chunk) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    if (buf.length === 0) return;

    this.totalBytes += buf.length;

    if (!this.truncated && this.headBytes + buf.length <= this.maxHeadBytes) {
      this.headChunks.push(buf);
      this.headBytes += buf.length;
      return;
    }

    let overflow = buf;
    if (!this.truncated) {
      const remainingHead = this.maxHeadBytes - this.headBytes;
      if (remainingHead > 0) {
        this.headChunks.push(buf.subarray(0, remainingHead));
        this.headBytes += remainingHead;
        overflow = buf.subarray(remainingHead);
      }
      this.truncated = true;
    }

    if (this.maxTailBytes <= 0 || overflow.length === 0) return;

    if (overflow.length >= this.maxTailBytes) {
      this.tailChunks = [overflow.subarray(overflow.length - this.maxTailBytes)];
      this.tailBytes = this.maxTailBytes;
      return;
    }

    this.tailChunks.push(overflow);
    this.tailBytes += overflow.length;

    while (this.tailBytes > this.maxTailBytes && this.tailChunks.length > 0) {
      const excess = this.tailBytes - this.maxTailBytes;
      const first = this.tailChunks[0];
      if (first.length <= excess) {
        this.tailChunks.shift();
        this.tailBytes -= first.length;
      } else {
        this.tailChunks[0] = first.subarray(excess);
        this.tailBytes -= excess;
      }
    }
  }

  headBuffer() {
    return this.headChunks.length === 1 ? this.headChunks[0] : Buffer.concat(this.headChunks, this.headBytes);
  }

  tailBuffer() {
    if (!this.truncated || this.tailBytes === 0) return Buffer.alloc(0);
    return this.tailChunks.length === 1 ? this.tailChunks[0] : Buffer.concat(this.tailChunks, this.tailBytes);
  }

  toBuffer() {
    if (!this.truncated) return this.headBuffer();
    const head = this.headBuffer();
    const tail = this.tailBuffer();
    if (tail.length === 0) return head;
    const omitted = Math.max(0, this.totalBytes - head.length - tail.length);
    const marker = Buffer.from(`\n[pf:truncated omittedBytes=${omitted}]\n`, 'utf8');
    return Buffer.concat([head, marker, tail]);
  }
}

export function killProcessTree(pid, platform = process.platform) {
  if (!Number.isInteger(pid) || pid <= 0) return;

  if (platform === 'win32') {
    try {
      spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], {
        stdio: 'ignore',
        windowsHide: true,
        timeout: 5000,
      });
      return;
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // Process already exited.
      }
      return;
    }
  }

  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      return;
    }
  }

  const timer = setTimeout(() => {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // Process already exited.
      }
    }
  }, 500);
  timer.unref();
}

export function runExecBounded(opts) {
  const startMs = Date.now();
  let executable;
  let argv;

  if (Array.isArray(opts.command)) {
    executable = opts.command[0];
    argv = opts.command.slice(1).map(String);
  } else {
    executable = opts.command;
    argv = Array.isArray(opts.args) ? opts.args.map(String) : [];
  }

  if (typeof executable !== 'string' || executable.length === 0) {
    return Promise.resolve({
      exitCode: -1,
      signal: null,
      timedOut: false,
      durationMs: 0,
      stdout: '',
      stderr: '',
      stdoutBuffer: Buffer.alloc(0),
      stderrBuffer: Buffer.alloc(0),
      stdoutTruncated: false,
      stderrTruncated: false,
      stdoutTotalBytes: 0,
      stderrTotalBytes: 0,
      stdoutTail: '',
      stderrTail: '',
      errorCode: 'PF_E_INVALID_COMMAND',
      errorMessage: 'command must be a non-empty string or argv array',
    });
  }

  const timeoutMs = typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0
    ? opts.timeoutMs
    : DEFAULT_TIMEOUT_MS;
  const maxHeadBytes = typeof opts.maxHeadBytes === 'number' && opts.maxHeadBytes >= 0
    ? opts.maxHeadBytes
    : MAX_HEAD_BYTES;
  const maxTailBytes = typeof opts.maxTailBytes === 'number' && opts.maxTailBytes >= 0
    ? opts.maxTailBytes
    : MAX_TAIL_BYTES;

  const sanitizedEnv = buildSanitizedExecEnv({
    baseEnv: opts.baseEnv ?? process.env,
    extraEnv: opts.env ?? opts.extraEnv ?? null,
    pushGuardRemotes: opts.pushGuardRemotes ?? null,
  });

  const stdoutCap = new BoundedOutputBuffer(maxHeadBytes, maxTailBytes);
  const stderrCap = new BoundedOutputBuffer(maxHeadBytes, maxTailBytes);

  return new Promise((resolve) => {
    let settled = false;
    let timedOut = false;
    let timer = null;

    const finish = (exitCode, signal, errorCode = null, errorMessage = null) => {
      if (settled) return;
      settled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      const stdoutBuffer = stdoutCap.toBuffer();
      const stderrBuffer = stderrCap.toBuffer();
      resolve({
        exitCode,
        signal: signal ?? null,
        timedOut,
        durationMs: Date.now() - startMs,
        stdout: stdoutBuffer.toString('utf8'),
        stderr: stderrBuffer.toString('utf8'),
        stdoutBuffer,
        stderrBuffer,
        stdoutTruncated: stdoutCap.truncated,
        stderrTruncated: stderrCap.truncated,
        stdoutTotalBytes: stdoutCap.totalBytes,
        stderrTotalBytes: stderrCap.totalBytes,
        stdoutTail: stdoutCap.tailBuffer().toString('utf8'),
        stderrTail: stderrCap.tailBuffer().toString('utf8'),
        errorCode,
        errorMessage,
      });
    };

    let child;
    try {
      child = spawn(executable, argv, {
        cwd: opts.cwd,
        env: sanitizedEnv,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: process.platform !== 'win32',
      });
    } catch (err) {
      finish(-1, null, err?.code ?? 'PF_E_SPAWN_FAILED', err?.message ?? String(err));
      return;
    }

    if (child.stdout) {
      child.stdout.on('data', (chunk) => stdoutCap.push(chunk));
    }
    if (child.stderr) {
      child.stderr.on('data', (chunk) => stderrCap.push(chunk));
    }

    timer = setTimeout(() => {
      timedOut = true;
      if (child.pid) {
        killProcessTree(child.pid);
      }
    }, timeoutMs);
    timer.unref();

    child.on('error', (err) => {
      finish(-1, null, err?.code ?? 'PF_E_SPAWN_ERROR', err?.message ?? String(err));
    });

    child.on('close', (code, signal) => {
      const exitCode = timedOut ? -1 : (typeof code === 'number' ? code : -1);
      const errCode = timedOut ? 'PF_E_EXEC_TIMEOUT' : null;
      const errMsg = timedOut ? `command timed out after ${timeoutMs}ms` : null;
      finish(exitCode, signal, errCode, errMsg);
    });
  });
}
