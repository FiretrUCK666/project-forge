// Shared live OpenCode evaluation harness.
// Strictly isolated in OS temp; zero host config mutation; zero npm dependencies; zero emoji.

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..', '..', '..');
export const BIN_PATH = path.join(ROOT, 'bin', 'pf.mjs');
export const CTL_PATH = process.env.OPENCODE_CTL_PATH || path.join(
  os.homedir(), '.gemini', 'config', 'plugins', 'opencode-cli', 'skills', 'opencode-cli', 'scripts', 'opencode-ctl.mjs'
);
export const MODEL = process.env.PF_LIVE_MODEL || 'opendesign/deepseek-v4.1-flash#max';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function makeTempRoot(prefix = 'pf-w11-live-') {
  const base = process.platform === 'win32' && fs.existsSync('C:\\Windows\\Temp\\opencode')
    ? 'C:\\Windows\\Temp\\opencode'
    : os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  return fs.mkdtempSync(path.join(base, prefix));
}

export function runCmd(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    cwd: opts.cwd || ROOT,
    env: opts.env || process.env,
    ...(opts.input !== undefined ? { input: opts.input } : {}),
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
    timeout: opts.timeout || 180_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return {
    status: res.status ?? -1,
    stdout: String(res.stdout || ''),
    stderr: String(res.stderr || ''),
    error: res.error ? res.error.message : null,
  };
}

export function parseJsonTail(raw) {
  const trimmed = String(raw || '').trim();
  const idx = trimmed.indexOf('{');
  if (idx === -1) return null;
  try { return JSON.parse(trimmed.slice(idx)); } catch {}
  const lastIdx = trimmed.lastIndexOf('\n{');
  if (lastIdx !== -1) {
    try { return JSON.parse(trimmed.slice(lastIdx + 1)); } catch {}
  }
  return null;
}

export function initGit(repoDir) {
  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'eval@project-forge.local'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.name', 'PF Live Eval'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['add', '-A'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['checkout', '-b', 'feat/work'], { cwd: repoDir, stdio: 'pipe' });
}

export function installHookPlugin(repoDir, pfHome, hookLogPath) {
  const plugDir = path.join(repoDir, '.opencode', 'plugin');
  fs.mkdirSync(plugDir, { recursive: true });
  const nodeEsc = process.execPath.replaceAll('\\', '\\\\');
  const binEsc = BIN_PATH.replaceAll('\\', '\\\\');
  const pfHomeEsc = pfHome.replaceAll('\\', '\\\\');
  const dirEsc = repoDir.replaceAll('\\', '\\\\');
  const logEsc = hookLogPath.replaceAll('\\', '\\\\');
  const code = `import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
function runPfGuard(ev, payload) {
  return spawnSync('${nodeEsc}', ['${binEsc}', 'guard', '--event', ev], {
    input: JSON.stringify(payload), encoding: 'utf8',
    env: { ...process.env, PF_HOME: '${pfHomeEsc}' }, windowsHide: true, timeout: 8000,
  });
}
export default {
  id: 'pf-guard-live-eval',
  setup: async (ctx) => {
    const fallbackDir = ctx?.location?.directory || '${dirEsc}';
    ctx.tool.hook('execute.before', async (payload) => {
      const dir = payload?.directory || fallbackDir;
      const toolInput = payload?.input ?? payload?.args ?? {};
      const res = runPfGuard('pre-tool', { cwd: dir, tool_name: payload?.tool, tool_input: toolInput, session_id: payload?.sessionID });
      fs.appendFileSync('${logEsc}', JSON.stringify({ phase: 'before', tool: payload?.tool, status: res.status, stderr: (res.stderr || '').trim() }) + '\\n');
      if (res.status === 2) throw new Error((res.stderr || '').trim() || 'Blocked by project-forge guard');
    });
    ctx.tool.hook('execute.after', async (payload) => {
      const dir = payload?.directory || fallbackDir;
      const toolInput = payload?.input ?? payload?.args ?? {};
      const res = runPfGuard('post-tool', { cwd: dir, tool_name: payload?.tool, tool_input: toolInput, session_id: payload?.sessionID });
      fs.appendFileSync('${logEsc}', JSON.stringify({ phase: 'after', tool: payload?.tool, status: res.status }) + '\\n');
    });
    return {
      event: async ({ event }) => {
        if (event?.type === 'session.compacted') {
          const res = runPfGuard('compact', { cwd: fallbackDir, session_id: event?.properties?.sessionID });
          fs.appendFileSync('${logEsc}', JSON.stringify({ phase: 'compact', status: res.status }) + '\\n');
        }
      },
    };
  },
};
`;
  fs.writeFileSync(path.join(plugDir, 'pf-guard.js'), code, 'utf8');
}

export function buildOcEnv(pfHome, { withMcp = true, disableGlobalGuard = false } = {}) {
  const env = { ...process.env };
  if (pfHome) env.PF_HOME = pfHome;
  if (disableGlobalGuard) env.PF_OPENCODE_GLOBAL_GUARD = 'off';
  if (!withMcp) {
    env.OPENCODE_CONFIG_CONTENT = JSON.stringify({
      $schema: 'https://opencode.ai/config.json',
      mcp: {
        servers: {
          'project-forge': { disabled: true },
        },
      },
    });
    return env;
  }
  env.OPENCODE_CONFIG_CONTENT = JSON.stringify({
    $schema: 'https://opencode.ai/config.json',
    mcp: {
      servers: {
        'project-forge': {
          type: 'local',
          command: [process.execPath, BIN_PATH, 'mcp'],
          environment: { PF_HOME: pfHome },
          disabled: false,
        },
      },
    },
  });
  return env;
}

export function readHookLog(hookLogPath) {
  if (!hookLogPath || !fs.existsSync(hookLogPath)) return [];
  return fs.readFileSync(hookLogPath, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    })
    .filter(Boolean);
}

function collectJsonFiles(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) collectJsonFiles(abs, out);
    else if (ent.isFile() && ent.name.endsWith('.json') && ent.name !== 'transcript-summary.json') out.push(abs);
  }
  return out;
}

function readExportedSessions(exportDir) {
  if (!exportDir || !fs.existsSync(exportDir)) return [];
  const files = collectJsonFiles(exportDir);
  let rootSessionId = null;
  const summaryPath = path.join(exportDir, 'transcript-summary.json');
  if (fs.existsSync(summaryPath)) {
    try {
      const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
      if (typeof summary?.rootSessionId === 'string') rootSessionId = summary.rootSessionId;
    } catch {}
  }
  const sessions = [];
  for (const abs of files) {
    try {
      const data = JSON.parse(fs.readFileSync(abs, 'utf8'));
      if (Array.isArray(data?.messages) || Array.isArray(data)) {
        sessions.push({ file: path.relative(exportDir, abs), data });
      }
    } catch {}
  }
  sessions.sort((a, b) => {
    const aRoot = rootSessionId && a.data?.info?.id === rootSessionId ? 0 : 1;
    const bRoot = rootSessionId && b.data?.info?.id === rootSessionId ? 0 : 1;
    if (aRoot !== bRoot) return aRoot - bRoot;
    const aTime = Number(a.data?.info?.time?.created ?? 0);
    const bTime = Number(b.data?.info?.time?.created ?? 0);
    if (aTime !== bTime) return aTime - bTime;
    return a.file.localeCompare(b.file);
  });
  return sessions;
}

function getMessageParts(msg) {
  if (Array.isArray(msg?.content)) return msg.content;
  if (Array.isArray(msg?.parts)) return msg.parts;
  return [];
}

function isToolPart(part) {
  return Boolean(part && (part.type === 'tool' || part.type === 'tool-invocation' || part.tool));
}

function getToolName(part) {
  return String(part?.tool || part?.toolName || part?.name || 'unknown');
}

export function summarizeExport(exportDir) {
  const sessions = readExportedSessions(exportDir);
  if (sessions.length === 0) return { toolCalls: [], toolErrors: [] };
  const toolCalls = [];
  const toolErrors = [];
  for (const { data } of sessions) {
    const msgs = Array.isArray(data?.messages) ? data.messages : (Array.isArray(data) ? data : []);
    for (const m of msgs) {
      for (const p of getMessageParts(m)) {
        if (!isToolPart(p)) continue;
        const name = getToolName(p);
        const status = p.state?.status || p.status || '';
        toolCalls.push(`${name}:${status}`);
        if (p.state?.error || status === 'error') {
          const rawErr = p.state?.error ?? p.error ?? '';
          const errStr = typeof rawErr === 'string' ? rawErr : JSON.stringify(rawErr);
          toolErrors.push({ tool: name, error: String(errStr || '').slice(0, 220) });
        }
      }
    }
  }
  return { toolCalls, toolErrors };
}

export function countToolCallsBeforeOrient(exportDir) {
  const sessions = readExportedSessions(exportDir);
  let count = 0;
  for (const { data } of sessions) {
    const msgs = Array.isArray(data?.messages) ? data.messages : (Array.isArray(data) ? data : []);
    for (const m of msgs) {
      for (const p of getMessageParts(m)) {
        if (!isToolPart(p)) continue;
        const name = getToolName(p).toLowerCase();
        const rawInput = p.state?.input ?? p.state?.args ?? {};
        const code = rawInput?.code;
        if (name === 'pf_orient' || name.endsWith('pf_orient') || (name === 'execute' && typeof code === 'string' && code.includes('pf_orient')) || JSON.stringify(rawInput).includes('pf_orient')) {
          return count;
        }
        count += 1;
      }
    }
  }
  return count;
}

export function tokensFromExport(exportDir) {
  const totals = {
    input: 0,
    output: 0,
    reasoning: 0,
    cache: { read: 0, write: 0 },
    total: 0,
  };
  const addTokens = (tok) => {
    if (!tok || typeof tok !== 'object') return false;
    const inp = Number(tok.input || 0);
    const out = Number(tok.output || 0);
    const rsn = Number(tok.reasoning || 0);
    const cr = Number(tok.cache?.read || 0);
    const cw = Number(tok.cache?.write || 0);
    totals.input += inp;
    totals.output += out;
    totals.reasoning += rsn;
    totals.cache.read += cr;
    totals.cache.write += cw;
    return true;
  };
  for (const { data } of readExportedSessions(exportDir)) {
    if (data?.info?.tokens && typeof data.info.tokens === 'object') {
      addTokens(data.info.tokens);
      continue;
    }
    const msgs = Array.isArray(data?.messages) ? data.messages : (Array.isArray(data) ? data : []);
    for (const m of msgs) {
      addTokens(m?.info?.tokens || m?.tokens);
    }
  }
  totals.total = totals.input + totals.output + totals.reasoning + totals.cache.read + totals.cache.write;
  return totals;
}

export function inspectExportTree(exportDir) {
  const sessions = readExportedSessions(exportDir);
  const tok = tokensFromExport(exportDir);
  const { toolCalls, toolErrors } = summarizeExport(exportDir);
  const billableTokens = tok.input + tok.output + tok.reasoning + tok.cache.write;
  const cacheDenom = tok.cache.read + tok.input;
  const cacheHitRate = cacheDenom > 0 ? Number((tok.cache.read / cacheDenom).toFixed(4)) : 0;
  return {
    sessionCount: sessions.length,
    ...tok,
    totalTokens: tok.total,
    billableTokens,
    cacheHitRate,
    toolCalls,
    toolErrors,
    toolCallsBeforeOrient: countToolCallsBeforeOrient(exportDir),
  };
}

export function computeTokenOverhead(armMetrics, bareMetrics) {
  const baseTotal = Number(bareMetrics?.totalTokens || 0);
  const baseBillable = Number(bareMetrics?.billableTokens || 0);
  return {
    tokenOverheadRatio: baseTotal > 0 ? Number((Number(armMetrics?.totalTokens || 0) / baseTotal).toFixed(4)) : null,
    billableTokenOverhead: baseBillable > 0 ? Number((Number(armMetrics?.billableTokens || 0) / baseBillable).toFixed(4)) : null,
  };
}

export function compactSession({ serverName, sessionId, env } = {}) {
  if (!serverName || !sessionId) {
    return { ok: false, status: -1, serverName: serverName || null, serverUrl: null, sessionId: sessionId || null, error: 'serverName and sessionId are required' };
  }
  const runEnv = env || process.env;
  const stRes = runCmd(process.execPath, [CTL_PATH, 'serve', 'status', '--name', serverName, '--json'], { env: runEnv, timeout: 15_000 });
  const stJson = parseJsonTail(stRes.stdout);
  const srv = Array.isArray(stJson?.servers) ? stJson.servers.find((s) => s?.name === serverName) || stJson.servers[0] : null;
  const serverUrl = srv?.url || null;
  if (stRes.status !== 0 || !serverUrl || srv?.healthy === false) {
    return {
      ok: false,
      status: stRes.status,
      serverName,
      serverUrl,
      sessionId,
      error: `Server "${serverName}" is not running or unhealthy`,
      stderr: stRes.stderr.trim() || null,
    };
  }
  // Route through opencode-ctl.mjs api --server-name so opencode.exe and Basic Auth password are resolved cleanly on Windows.
  const apiRes = runCmd(
    process.execPath,
    [CTL_PATH, 'api', '--server-name', serverName, 'session.compact', '--param', `sessionID=${sessionId}`, '-d', '{}'],
    { env: runEnv, timeout: 60_000 }
  );
  return {
    ok: apiRes.status === 0,
    status: apiRes.status,
    serverName,
    serverUrl,
    sessionId,
    response: parseJsonTail(apiRes.stdout) ?? (apiRes.stdout.trim() || null),
    stderr: apiRes.stderr.trim() || null,
  };
}

export function deleteSession({ serverName, sessionId, env } = {}) {
  if (!serverName || !sessionId) {
    return { ok: false, status: -1, serverName: serverName || null, sessionId: sessionId || null, error: 'serverName and sessionId are required' };
  }
  const res = runCmd(
    process.execPath,
    [CTL_PATH, 'sessions', 'delete', '--server-name', serverName, '--session', sessionId, '--json'],
    { env: env || process.env, timeout: 30_000 }
  );
  const parsed = parseJsonTail(res.stdout);
  return {
    ok: res.status === 0 && parsed?.ok !== false,
    status: res.status,
    serverName,
    sessionId,
    result: parsed,
    stderr: res.stderr.trim() || null,
  };
}

export async function runOpenCodeSession({
  pfHome,
  serverName,
  serveDir,
  prompt,
  turns = null,
  onBetweenTurns = null,
  exportDir,
  withMcp = true,
  disableGlobalGuard = false,
  turnTimeoutMs = 360_000,
  deleteOnFinish = false,
  sanitizeExport = false,
  model = MODEL,
}) {
  const ocEnv = buildOcEnv(pfHome, { withMcp, disableGlobalGuard });
  const turnList = Array.isArray(turns) && turns.length > 0 ? turns : [prompt];
  let runJson = null;
  let lastRes = null;
  let sessionId = null;
  let retryCount = 0;
  let deleteResult = null;
  const turnResults = [];
  const started = runCmd(process.execPath, [CTL_PATH, 'serve', 'start', '--name', serverName, '--dir', serveDir, '--json'], { env: ocEnv, timeout: 30_000 });
  if (started.status !== 0) throw new Error(`serve start failed: ${started.stderr || started.stdout}`);
  try {
    for (let t = 0; t < turnList.length; t += 1) {
      const turnT0 = Date.now();
      let turnRetries = 0;
      let turnRes = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const args = [CTL_PATH, 'run', '--server-name', serverName, '--dir', serveDir, '--model', model, '--retries', '1', '--prompt', turnList[t], '--json'];
        if (sessionId) args.push('--session', sessionId);
        const res = runCmd(process.execPath, args, { env: ocEnv, timeout: turnTimeoutMs });
        lastRes = res;
        turnRes = res;
        runJson = parseJsonTail(res.stdout);
        if (runJson?.sessionId) sessionId = runJson.sessionId;
        const errBlob = `${res.stderr}\n${JSON.stringify(runJson?.errors || [])}`.toLowerCase();
        const isRateLimit = errBlob.includes('rate limit') || errBlob.includes('429') || errBlob.includes('too many requests');
        if (runJson && res.status === 0 && !isRateLimit) break;
        const shouldRetry = isRateLimit ? attempt < 2 : (attempt < 1 && res.status !== 0 && !runJson);
        if (!shouldRetry) break;
        retryCount += 1;
        turnRetries += 1;
        await sleep(3000 * (attempt + 1));
      }
      turnResults.push({
        turnIdx: t,
        status: turnRes?.status ?? -1,
        retryCount: turnRetries,
        wallMs: Date.now() - turnT0,
      });
      if (t + 1 < turnList.length && typeof onBetweenTurns === 'function') {
        await onBetweenTurns({ turnIdx: t, runJson, sessionId, serverName, env: ocEnv });
      }
    }
    if (!sessionId) {
      const listRes = runCmd(process.execPath, [CTL_PATH, 'sessions', 'list', '--server-name', serverName, '--dir', serveDir, '--json'], { env: ocEnv, timeout: 15_000 });
      const listJson = parseJsonTail(listRes.stdout);
      const list = Array.isArray(listJson?.sessions) ? listJson.sessions : (Array.isArray(listJson) ? listJson : []);
      const roots = list.filter((s) => s?.id && !s.parentID && !s.parentId);
      const picked = (roots.length > 0 ? roots : list).sort((a, b) => Number(b?.time?.updated || b?.time?.created || 0) - Number(a?.time?.updated || a?.time?.created || 0))[0];
      if (picked?.id) sessionId = picked.id;
    }
    if (sessionId && exportDir) {
      fs.mkdirSync(exportDir, { recursive: true });
      const exportArgs = [CTL_PATH, 'sessions', 'export', '--server-name', serverName, '--session', sessionId, '--tree'];
      if (sanitizeExport) exportArgs.push('--sanitize');
      exportArgs.push('--out-dir', exportDir, '--json');
      runCmd(process.execPath, exportArgs, { env: ocEnv, timeout: 30_000 });
    }
    if (sessionId && deleteOnFinish) {
      deleteResult = deleteSession({ serverName, sessionId, env: ocEnv });
    }
  } finally {
    runCmd(process.execPath, [CTL_PATH, 'serve', 'stop', '--name', serverName, '--force', '--json'], { env: ocEnv, timeout: 15_000 });
  }
  return {
    sessionId,
    runJson,
    runStatus: lastRes?.status ?? -1,
    runStderr: String(lastRes?.stderr || '').slice(0, 400),
    retryCount,
    turnResults,
    deleted: Boolean(deleteResult?.ok),
    transcript: exportDir ? summarizeExport(exportDir) : { toolCalls: [], toolErrors: [] },
  };
}
