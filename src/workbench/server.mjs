// Local Calm Web/PWA Workbench HTTP + SSE server (zero third-party deps, zero cookies,
// dual-stack 127.0.0.1 + ::1, strict Host/Origin, #token= exchange, modular UI allowlist,
// human-authenticated mutations, and content-addressed blob serving).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isLowerHex64, isPlainObj, isSafeId, parseJson, readJsonSafe, safeUsername } from '../kernel/primitives.mjs';
import { normalizeRow, openStore, resolvePfHome, writeJsonAtomic } from '../kernel/store.mjs';
import { isFactSatisfyingInvariant, listRunFacts } from '../kernel/facts.mjs';
import { getAllowedScopeModesForLane } from '../kernel/graph.mjs';
import { ensureBrokerConnected } from '../kernel/broker.mjs';
import { computeChallengeHash, listPendingInterrupts, resolveInterruptWithApproval } from '../kernel/policy.mjs';
import { planShortestPath } from '../kernel/mcp-server.mjs';
import { getDefaultRegistry } from '../kernel/sandbox-contract.mjs';
import { probeHardwareAuthStatus } from './auth-hardware.mjs';
import { computePerUserPort, createAuthSessionManager, mintBootstrapToken } from './auth-session.mjs';
import {
  buildFocusProjection, buildRuleTrace, buildWorkbenchEpoch, buildWorkbenchManifest, CAPABILITY_GROUPS, findReferencingLoops,
  listExecutableCapabilities, listStudioSkills, listWorkflowFiles, loadWorkflowSpecForRun,
} from './projections.mjs';
import { createStudioApiRouter } from './api-studio.mjs';

export { buildWorkbenchEpoch, computePerUserPort, mintBootstrapToken };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_UI_DIR = path.join(HERE, 'ui');
const MAX_BODY_BYTES = 1 * 1024 * 1024;
const HEARTBEAT_MS = 15_000;
const UI_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; frame-src 'self' blob:; frame-ancestors 'none'";
const BLOB_CSP = "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:;";
const STATIC_ROOT_FILES = new Set(['index.html', 'manifest.json', 'app.js', 'style.css']);
const STATIC_SUBDIRS = new Set(['styles', 'core', 'components', 'views']);
const STATIC_MIME = Object.freeze({ '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8' });

function persistKernelPort(pfHome, port) {
  if (!pfHome) return;
  const kPath = path.join(pfHome, 'kernel.json');
  const existing = readJsonSafe(kPath, {});
  writeJsonAtomic(kPath, { ...(isPlainObj(existing) ? existing : {}), workbenchPort: port, workbenchOrigin: `http://localhost:${port}`, updatedAt: new Date().toISOString() });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body, 'utf8'), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  res.end(body);
  return true;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.byteLength;
      if (total > MAX_BODY_BYTES) { const e = new Error('Request body exceeds 1 MiB limit'); e.statusCode = 413; reject(e); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try { const parsed = JSON.parse(Buffer.concat(chunks, total).toString('utf8')); resolve(isPlainObj(parsed) ? parsed : {}); }
      catch { const e = new Error('Invalid JSON request body'); e.statusCode = 400; reject(e); }
    });
    req.on('error', reject);
  });
}

function resolveModularUiAsset(uiDir, pathname) {
  if (pathname === '/' || pathname === '/index.html') return { fullPath: path.join(uiDir, 'index.html'), type: STATIC_MIME['.html'] };
  if (!pathname.startsWith('/') || pathname.includes('\\') || pathname.includes('\0') || pathname.includes('..')) return null;
  const segs = pathname.slice(1).split('/');
  if (segs.some((s) => !s || s === '.' || s === '..')) return null;
  if (segs.length === 1 && !STATIC_ROOT_FILES.has(segs[0])) return null;
  if (segs.length === 2 && !STATIC_SUBDIRS.has(segs[0])) return null;
  if (segs.length > 2) return null;
  const ext = path.extname(segs[segs.length - 1]).toLowerCase();
  if (!Object.hasOwn(STATIC_MIME, ext)) return null;
  const fullPath = path.resolve(uiDir, ...segs);
  const rootPrefix = uiDir.endsWith(path.sep) ? uiDir : `${uiDir}${path.sep}`;
  if (!fullPath.startsWith(rootPrefix)) return null;
  return { fullPath, type: segs[segs.length - 1] === 'manifest.json' ? 'application/manifest+json; charset=utf-8' : STATIC_MIME[ext] };
}

export function createWorkbenchServer(opts = {}) {
  const store = opts.store;
  if (!store || !store.db) throw new Error('createWorkbenchServer requires an open store');
  const pfHome = path.resolve(opts.pfHome || store.pfHome || resolvePfHome());
  const uiDir = path.resolve(opts.uiDir || DEFAULT_UI_DIR);
  const defaultsDir = opts.defaultsDir ? path.resolve(opts.defaultsDir) : path.resolve(HERE, '..', 'defaults');
  const registry = opts.registry || getDefaultRegistry();
  const requestedPort = opts.port !== undefined && opts.port !== null ? Number(opts.port) : computePerUserPort(`${safeUsername()}|${pfHome.toLowerCase()}`);
  const onSseCountChange = typeof opts.onSseCountChange === 'function' ? opts.onSseCountChange : null;
  const sseClients = new Set();
  let serverV4 = null;
  let serverV6 = null;
  let heartbeatTimer = null;
  let actualPort = requestedPort;
  let ipv6Active = false;
  const notifySse = () => { if (onSseCountChange) onSseCountChange(sseClients.size); };
  const expectedOrigin = () => `http://localhost:${actualPort}`;
  const hasAnyTeamWorkspace = () => Boolean(normalizeRow(store.db.prepare('SELECT 1 AS hit FROM workspaces WHERE mode = ? LIMIT 1').get('team')));
  function publishEvent(eventType, data) {
    const frame = `event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of sseClients) {
      if (!res.writableEnded && !res.destroyed) { try { res.write(frame); } catch { sseClients.delete(res); } }
      else sseClients.delete(res);
    }
    notifySse();
  }
  const authMgr = createAuthSessionManager({ store, pfHome, expectedOrigin, sendJson, readJsonBody });
  const verifyHumanAuthProof = (body, context = {}) => authMgr.verifyHumanAuthProof(body, context, computeChallengeHash);
  function serveBlob(res, sha, wsHint) {
    if (!isLowerHex64(sha)) return sendJson(res, 400, { error: 'INVALID_BLOB_SHA256' });
    const wsIds = wsHint && isSafeId(wsHint) ? [wsHint] : [];
    for (const r of store.db.prepare('SELECT workspace_id FROM workspaces').all()) {
      const id = normalizeRow(r)?.workspace_id;
      if (id && isSafeId(id) && !wsIds.includes(id)) wsIds.push(id);
    }
    for (const wsId of wsIds) {
      const p = path.join(pfHome, 'workspaces', wsId, 'blobs', sha.slice(0, 2), sha);
      if (fs.existsSync(p) && fs.statSync(p).isFile()) {
        const bytes = fs.readFileSync(p);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': bytes.byteLength, 'Content-Security-Policy': BLOB_CSP, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
        res.end(bytes);
        return;
      }
    }
    sendJson(res, 404, { error: 'BLOB_NOT_FOUND' });
  }
  async function handleApproval(res, intr, approved, body) {
    if (!intr) return sendJson(res, 404, { error: 'INTERRUPT_NOT_FOUND' });
    const proof = await verifyHumanAuthProof(body, { interrupt: intr, action: approved ? 'approve' : 'reject', targetId: intr.interruptId });
    if (!proof.ok) return sendJson(res, 403, { error: 'HUMAN_AUTH_REQUIRED', message: proof.error });
    try {
      const result = resolveInterruptWithApproval(store, intr.shortCode, { approved, actor: proof.actor, reason: String(body.reason || '') });
      publishEvent('interrupt', { interruptId: intr.interruptId, runId: intr.runId, status: result.interrupt.status });
      publishEvent('run', { runId: intr.runId, status: approved ? 'active' : 'awaiting_human' });
      return sendJson(res, 200, { ok: true, authMode: proof.mode, ...result });
    } catch (err) { return sendJson(res, 400, { error: err?.code || 'APPROVAL_ERROR', message: err.message }); }
  }
  const handleStudioApi = createStudioApiRouter({
    store, pfHome, defaultsDir, registry, sendJson, publishEvent, hasAnyTeamWorkspace, verifyHumanAuthProof, probeHardwareAuthStatus,
    findReferencingLoops: (assetId) => findReferencingLoops(store, defaultsDir, pfHome, assetId),
    buildWorkbenchEpoch: (run, facts) => buildWorkbenchEpoch(store, run, facts),
    listWorkflowFiles: () => listWorkflowFiles(defaultsDir, pfHome),
    loadWorkflowSpecForRun: (run) => loadWorkflowSpecForRun(defaultsDir, pfHome, run),
    buildFocusProjection: (run) => buildFocusProjection(store, defaultsDir, pfHome, run),
    listStudioSkills: () => listStudioSkills(pfHome),
  });
  async function handleRequest(req, res) {
    const method = (req.method || 'GET').toUpperCase();
    const expectedHost = `localhost:${actualPort}`;
    if (String(req.headers.host || '').toLowerCase() !== expectedHost) return sendJson(res, 403, { error: 'FORBIDDEN_HOST', message: `Host must be ${expectedHost}` });
    const originHeader = req.headers.origin;
    const isMutating = method !== 'GET' && method !== 'HEAD';
    if ((originHeader !== undefined && originHeader !== expectedOrigin()) || (isMutating && originHeader !== expectedOrigin())) return sendJson(res, 403, { error: 'FORBIDDEN_ORIGIN', message: 'Origin validation failed' });
    let urlObj;
    try { urlObj = new URL(req.url || '/', expectedOrigin()); } catch { return sendJson(res, 400, { error: 'BAD_URL' }); }
    const pathname = urlObj.pathname;
    if (method === 'GET' || method === 'HEAD') {
      const staticAsset = resolveModularUiAsset(uiDir, pathname);
      if (staticAsset) {
        if (!fs.existsSync(staticAsset.fullPath) || !fs.statSync(staticAsset.fullPath).isFile()) return sendJson(res, 404, { error: 'UI_ASSET_MISSING' });
        const data = fs.readFileSync(staticAsset.fullPath);
        res.writeHead(200, { 'Content-Type': staticAsset.type, 'Content-Length': data.byteLength, 'Content-Security-Policy': UI_CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-cache' });
        res.end(method === 'HEAD' ? undefined : data);
        return;
      }
    }
    if (method === 'POST' && pathname === '/api/auth/exchange') return authMgr.handleExchange(req, res);
    if (!pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'NOT_FOUND' });
    if (!authMgr.verifySessionBearer(req)) return sendJson(res, 401, { error: 'UNAUTHORIZED', message: 'Valid Bearer session token required' });
    if (method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Content-Type-Options': 'nosniff' });
      sseClients.add(res); notifySse();
      res.write(`event: connected\ndata: ${JSON.stringify({ port: actualPort, at: new Date().toISOString() })}\n\n`);
      req.on('close', () => { sseClients.delete(res); notifySse(); });
      return;
    }
    if (method === 'GET' && pathname === '/api/workspaces') {
      return sendJson(res, 200, { workspaces: store.db.prepare('SELECT r.root_id, r.workspace_id, r.root_realpath, r.is_git_repo, w.name, w.mode, w.maturity_level, w.default_lane, w.config_json FROM workspace_roots r JOIN workspaces w ON w.workspace_id = r.workspace_id ORDER BY r.root_realpath ASC').all().map((r) => { const n = normalizeRow(r); const cfg = parseJson(n.config_json, {}); return { ...n, workflowId: cfg.workflowId || null, slots: cfg.slots || {} }; }) });
    }
    const parts = pathname.split('/').filter(Boolean);
    let body = {};
    if (isMutating) { try { body = await readJsonBody(req); } catch (e) { return sendJson(res, e.statusCode || 400, { error: e.message }); } }
    if ((await authMgr.handleAuthRoutes(method, pathname, body, res)) !== null) return;
    if ((await handleStudioApi({ method, pathname, urlObj, parts, body, res })) !== null) return;
    if (method === 'GET' && parts.length === 3 && parts[1] === 'blobs') return serveBlob(res, parts[2], urlObj.searchParams.get('workspaceId'));
    if (method === 'GET' && parts.length === 4 && parts[1] === 'runs' && parts[3] === 'focus') {
      const run = normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(parts[2]));
      return run ? sendJson(res, 200, buildFocusProjection(store, defaultsDir, pfHome, run)) : sendJson(res, 404, { error: 'RUN_NOT_FOUND' });
    }
    if (method === 'GET' && parts.length === 4 && parts[1] === 'runs' && parts[3] === 'rule-trace') {
      const run = normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(parts[2]));
      return run ? sendJson(res, 200, buildRuleTrace(store, defaultsDir, pfHome, run)) : sendJson(res, 404, { error: 'RUN_NOT_FOUND' });
    }
    if ((method === 'GET' && parts.length === 3 && parts[1] === 'plan') || (method === 'POST' && parts.length === 4 && parts[1] === 'runs' && parts[3] === 'plan')) {
      const runId = parts[2];
      const run = normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(runId));
      if (!run) return sendJson(res, 404, { error: 'RUN_NOT_FOUND' });
      const spec = loadWorkflowSpecForRun(defaultsDir, pfHome, run);
      const facts = listRunFacts(store, run.run_id);
      const epoch = buildWorkbenchEpoch(store, run, facts);
      const scopes = getAllowedScopeModesForLane(run.lane);
      const satisfied = new Set(facts.filter((f) => isFactSatisfyingInvariant(f, { factType: f.type, allowedScopeModes: scopes, minKind: 'kernel-delivered' }, epoch)).map((f) => f.type));
      const plan = planShortestPath(spec, registry, satisfied);
      const steps = [...listPendingInterrupts(store, { runId }).map((it) => ({ actor: 'human', action: `Approve ${it.shortCode} (${it.kind})`, interruptId: it.interruptId })), ...plan.shortestPath.map((s) => ({ actor: 'ai', nodeId: s.nodeId, capabilityId: s.capabilityId, emits: s.emits }))];
      return sendJson(res, 200, { ok: true, runId, ...plan, steps });
    }
    if (method === 'GET' && pathname === '/api/manifest') {
      return sendJson(res, 200, buildWorkbenchManifest(registry));
    }
    if (method === 'GET' && pathname === '/api/capabilities') {
      return sendJson(res, 200, { groups: CAPABILITY_GROUPS, capabilities: listExecutableCapabilities(registry) });
    }
    if (method === 'GET' && pathname === '/api/studio/assets') {
      const loops = listWorkflowFiles(defaultsDir, pfHome).map((w) => ({ id: w.id, source: w.source, hasOverride: Boolean(w.patch), upstreamChanged: w.upstreamChanged, factorySha256: w.factorySha256, baseSha256: w.baseSha256, spec: w.merged, patch: w.patch }));
      const tools = registry.listCapabilities().map((c) => ({ id: c.id, version: c.version, effect: c.effect, emits: c.emits }));
      const mcpAllowlist = readJsonSafe(path.join(pfHome, 'mcp-allowlist.json'), { allowed: [] }).allowed || [];
      return sendJson(res, 200, { skills: listStudioSkills(pfHome), tools, mcpAllowlist, loops });
    }
    if (method === 'POST' && parts.length === 4 && parts[1] === 'runs' && (parts[3] === 'approve' || parts[3] === 'reject')) {
      const pending = listPendingInterrupts(store, { runId: parts[2] });
      const intr = (body.interruptId && pending.find((it) => it.interruptId === body.interruptId)) || (body.shortCode && pending.find((it) => it.shortCode === body.shortCode)) || pending[0];
      return handleApproval(res, intr, parts[3] === 'approve', body);
    }
    return sendJson(res, 404, { error: 'NOT_FOUND' });
  }
  async function start() {
    const onReq = (req, res) => { handleRequest(req, res).catch((err) => { if (!res.headersSent) sendJson(res, 500, { error: 'INTERNAL_ERROR', message: err.message }); }); };
    serverV4 = http.createServer(onReq);
    await new Promise((resolve, reject) => {
      serverV4.once('error', reject);
      serverV4.listen(requestedPort, '127.0.0.1', () => { actualPort = serverV4.address()?.port || requestedPort; resolve(); });
    });
    serverV6 = http.createServer(onReq);
    await new Promise((resolve) => {
      serverV6.once('error', () => { serverV6 = null; ipv6Active = false; resolve(); });
      serverV6.listen(actualPort, '::1', () => { ipv6Active = true; resolve(); });
    });
    persistKernelPort(pfHome, actualPort);
    heartbeatTimer = setInterval(() => {
      for (const res of sseClients) if (!res.writableEnded && !res.destroyed) { try { res.write(': ping\n\n'); } catch { sseClients.delete(res); } }
    }, HEARTBEAT_MS);
    heartbeatTimer.unref();
    return { port: actualPort, origins: [expectedOrigin()], ipv6Active };
  }
  async function stop() {
    if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
    for (const res of sseClients) { try { res.end(); } catch {} }
    sseClients.clear(); notifySse();
    const closeOne = (srv) => srv ? new Promise((r) => srv.close(() => r())) : Promise.resolve();
    await Promise.all([closeOne(serverV4), closeOne(serverV6)]);
    serverV4 = null; serverV6 = null;
  }
  return { start, stop, publishEvent, mintBootstrapToken: () => mintBootstrapToken(store), activeSseCount: () => sseClients.size, getPort: () => actualPort };
}

export async function runUiCommand(args = [], ctx = {}) {
  const flags = {};
  for (let i = 0; i < args.length; i += 1) {
    if (args[i].startsWith('--')) {
      const k = args[i].slice(2);
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('--')) { flags[k] = next; i += 1; } else flags[k] = true;
    }
  }
  const pfHome = path.resolve(ctx.pfHome || resolvePfHome());
  if (flags.once !== true && flags['print-only'] !== true && flags.standalone !== true && ctx.binPath) {
    try {
      const client = await ensureBrokerConnected(pfHome, ctx.binPath);
      try {
        const res = await client.call('workbench/ensure', { port: flags.port !== undefined ? Number(flags.port) : undefined });
        if (flags.json) process.stdout.write(JSON.stringify({ ok: true, brokerHosted: true, ...res }) + '\n');
        else process.stdout.write(`project-forge Workbench (broker-hosted) listening on http://localhost:${res.port}\nOpen: ${res.url}\n`);
        await new Promise((resolve) => {
          process.once('SIGINT', resolve);
          process.once('SIGTERM', resolve);
        });
        return 0;
      } finally { await client.close(); }
    } catch {}
  }
  const store = await openStore(pfHome);
  const registry = getDefaultRegistry();
  if (ctx.pkgRoot && registry.listCapabilities().length === 0) {
    let gp = null;
    for (const [dir, fn] of [['git-sandbox', 'registerGitSandboxCapabilities'], ['verify-gates', 'registerVerifyGatesCapabilities'], ['forge-core', 'registerForgeCoreCapabilities']]) {
      const p = path.join(ctx.pkgRoot, 'src', 'capabilities', dir, 'index.mjs');
      if (fs.existsSync(p)) {
        try { const m = await import(pathToFileURL(p).href); if (typeof m[fn] === 'function') { const r = m[fn](registry, dir === 'verify-gates' ? gp : { store, pfHome }); if (dir === 'git-sandbox') gp = r; } } catch {}
      }
    }
  }
  const server = createWorkbenchServer({ store, pfHome, defaultsDir: ctx.pkgRoot ? path.join(ctx.pkgRoot, 'src', 'defaults') : undefined, registry, port: flags.port !== undefined ? Number(flags.port) : undefined });
  const started = await server.start();
  const boot = server.mintBootstrapToken();
  const url = `http://localhost:${started.port}/#token=${boot.bootstrapToken}`;
  if (flags.json) process.stdout.write(JSON.stringify({ ok: true, port: started.port, url, expiresAt: boot.expiresAt }) + '\n');
  else process.stdout.write(`project-forge Workbench listening on http://localhost:${started.port}\nOpen: ${url}\n`);
  if (flags.once === true || flags['print-only'] === true) { await server.stop(); store.db.close(); return 0; }
  await new Promise((resolve) => {
    const done = async () => { await server.stop(); try { store.db.close(); } catch {} resolve(); };
    process.once('SIGINT', done);
    process.once('SIGTERM', done);
  });
  return 0;
}