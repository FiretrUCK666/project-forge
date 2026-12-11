// Local Calm Web/PWA Workbench HTTP + SSE server (Zero third-party deps, zero cookies,
// dual-stack 127.0.0.1 + ::1, strict Host/Origin, #token= exchange, modular UI allowlist,
// 409 delete guard, human-authenticated mutations, and content-addressed blob serving).

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalJson, normalizeRow, openStore, resolvePfHome, sha256Hex, withImmediateTx, writeJsonAtomic } from '../kernel/store.mjs';
import { isFactSatisfyingInvariant, listRunFacts } from '../kernel/facts.mjs';
import { applyMergePatch, getAllowedScopeModesForLane, validateAndSortGraph } from '../kernel/graph.mjs';
import { ensureBrokerConnected } from '../kernel/broker.mjs';
import { computeChallengeHash, issueAuthority, listPendingInterrupts, resolveInterruptWithApproval, verifyAuthorityToken } from '../kernel/policy.mjs';
import { planShortestPath } from '../kernel/mcp-server.mjs';
import { deleteExplicitAsset } from '../kernel/rules.mjs';
import { listWorkflowSpecs, loadWorkflowSpec } from '../kernel/workflows.mjs';
import { getDefaultRegistry } from '../kernel/sandbox-contract.mjs';
import {
  createWebAuthnRegistrationOptions, getAllowedSignersPath, loadWebAuthnCredentials,
  probeHardwareAuthStatus, saveWebAuthnCredential, updateWebAuthnSignCount,
  verifySshFido2Approval, verifyWebAuthnAssertion, verifyWebAuthnRegistration,
} from './auth-hardware.mjs';
import { createStudioApiRouter } from './api-studio.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_UI_DIR = path.join(HERE, 'ui');
const MAX_BODY_BYTES = 1 * 1024 * 1024;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const BOOTSTRAP_TTL_MS = 60 * 1000;
const CHALLENGE_TTL_MS = 120 * 1000;
const HEARTBEAT_MS = 15_000;
const UI_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; frame-src 'self' blob:; frame-ancestors 'none'";
const BLOB_CSP = "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:;";
const STATIC_ROOT_FILES = new Set(['index.html', 'manifest.json', 'app.js', 'style.css']);
const STATIC_SUBDIRS = new Set(['styles', 'core', 'components', 'views']);
const STATIC_MIME = Object.freeze({ '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8' });

const isPlainObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isSafeId = (id) => typeof id === 'string' && id.length > 0 && id !== '.' && id !== '..' && !id.includes('/') && !id.includes('\\') && !id.includes('\0');
function isLowerHex64(s) {
  if (typeof s !== 'string' || s.length !== 64) return false;
  for (let i = 0; i < 64; i += 1) { const c = s.charCodeAt(i); if (!((c >= 48 && c <= 57) || (c >= 97 && c <= 102))) return false; }
  return true;
}
function safeUsername() {
  try { const u = os.userInfo().username; if (u) return u; } catch {}
  return process.env.USERNAME || process.env.USER || 'user';
}
export function computePerUserPort(osIdentityString) {
  const id = typeof osIdentityString === 'string' && osIdentityString.length > 0 ? osIdentityString : safeUsername();
  return 4810 + (crypto.createHash('sha256').update(id, 'utf8').digest().readUInt32BE(0) % 1000);
}
function readJsonFile(filePath, fallback = null) {
  if (!filePath || !fs.existsSync(filePath)) return fallback;
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return fallback; }
}
function persistKernelPort(pfHome, port) {
  if (!pfHome) return;
  const kPath = path.join(pfHome, 'kernel.json');
  const existing = readJsonFile(kPath, {});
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
function extractBearer(req) {
  const raw = req.headers.authorization;
  if (typeof raw !== 'string' || !raw.startsWith('Bearer ')) return null;
  const tok = raw.slice(7).trim();
  return tok.length > 0 ? tok : null;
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

export function mintBootstrapToken(store) {
  const unlockCode = `PF-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const issued = issueAuthority(store, { kind: 'session', workspaceId: null, ttlMs: BOOTSTRAP_TTL_MS, issuedBy: 'pf-ui', scope: { tokenType: 'bootstrap', unlockCode } });
  return { bootstrapToken: issued.rawToken, unlockCode, authorityId: issued.authorityId, nonce: issued.nonce, expiresAt: issued.expiresAt };
}

function mergePatchPreserveNulls(base, patch) {
  if (!isPlainObj(patch)) return patch;
  const out = isPlainObj(base) ? { ...base } : {};
  for (const key of Object.keys(patch)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const val = patch[key];
    out[key] = isPlainObj(val) && isPlainObj(out[key]) ? mergePatchPreserveNulls(out[key], val) : val;
  }
  return out;
}

export function buildWorkbenchEpoch(store, run, facts = []) {
  const ws = normalizeRow(store.db.prepare('SELECT policy_digest, policy_ref_oid FROM workspaces WHERE workspace_id = ?').get(run.workspace_id));
  let factEpochFloors = {};
  try { factEpochFloors = JSON.parse(run.fact_epoch_floors_json || '{}') || {}; } catch {}
  const lastScoped = [...facts].reverse().find((f) => isPlainObj(f?.epoch?.scopeDigests) && Object.keys(f.epoch.scopeDigests).length > 0);
  return {
    lane: run.lane,
    isolationMode: run.isolation_mode,
    scopeMode: run.lane === 'integrate' ? 'exclude-non-code' : 'narrow-glob',
    scopeDigests: lastScoped?.epoch?.scopeDigests || {},
    policyDigest: ws?.policy_digest || 'default',
    baseRefOid: run.base_ref_oid ?? null,
    policyRefOid: run.policy_ref_oid ?? ws?.policy_ref_oid ?? null,
    rewindEpoch: Number(run.rewind_epoch ?? 0),
    factEpochFloors,
  };
}

const listWorkflowFiles = (defaultsDir, pfHome) => listWorkflowSpecs({ pfHome, defaultsDir });
const loadWorkflowSpecForRun = (defaultsDir, pfHome, run) => loadWorkflowSpec({
  pfHome, defaultsDir, workflowId: run.workflow_id, lane: run.lane, graphOverrideJson: run.graph_override_json,
});

function isPatchWeakeningGates(baseSpec, patch) {
  if (!isPlainObj(patch)) return false;
  if (Object.hasOwn(patch, 'invariants')) {
    if (!Array.isArray(patch.invariants)) return true;
    for (const inv of Array.isArray(baseSpec?.invariants) ? baseSpec.invariants : []) {
      const next = patch.invariants.find((x) => x && x.id === inv.id);
      if (!next || next.factType !== inv.factType || next.capabilityId !== inv.capabilityId || canonicalJson(next.scope ?? null) !== canonicalJson(inv.scope ?? null) || next.waivable !== inv.waivable) return true;
    }
  }
  if (isPlainObj(patch.gates)) {
    for (const v of Object.values(patch.gates)) {
      if (v === null || v === false || v === 'off' || v === 'disabled') return true;
      if (isPlainObj(v) && (v.disabled === true || v.enabled === false || v.skip === true)) return true;
    }
  }
  if (isPlainObj(patch.nodes)) {
    const baseNodes = isPlainObj(baseSpec?.nodes) ? baseSpec.nodes : {};
    for (const nodeId of Object.keys(patch.nodes)) {
      const pNode = patch.nodes[nodeId];
      const bNode = baseNodes[nodeId];
      if (pNode === null && bNode) return true;
      if (!isPlainObj(pNode)) continue;
      if (pNode.disabled === true || pNode.enabled === false || pNode.skip === true) return true;
      if (!bNode) continue;
      if (Object.hasOwn(pNode, 'requiredFacts') && (Array.isArray(bNode.requiredFacts) ? bNode.requiredFacts : []).some((br) => !(Array.isArray(pNode.requiredFacts) ? pNode.requiredFacts : []).some((nr) => nr?.fact === br.fact))) return true;
      if (Object.hasOwn(pNode, 'dependsOn') && (Array.isArray(bNode.dependsOn) ? bNode.dependsOn : []).some((bd) => !(Array.isArray(pNode.dependsOn) ? pNode.dependsOn : []).includes(bd))) return true;
      if (Object.hasOwn(pNode, 'capabilityId') && bNode.capabilityId && pNode.capabilityId !== bNode.capabilityId) return true;
      if (Object.hasOwn(pNode, 'when') && canonicalJson(pNode.when) !== canonicalJson(bNode.when ?? null)) return true;
    }
  }
  return false;
}

function findReferencingLoops(store, defaultsDir, pfHome, assetId) {
  const refs = new Set();
  const checkSpec = (label, spec) => {
    if (!isPlainObj(spec)) return;
    if (isPlainObj(spec.nodes)) {
      for (const [nodeId, node] of Object.entries(spec.nodes)) {
        if (!isPlainObj(node)) continue;
        if (nodeId === assetId || node.capabilityId === assetId || node.skillId === assetId || node.skillUri === assetId || node.skillUri === `skill://global/${assetId}` || node.skillUri === `skill://repo/${assetId}` || node.toolId === assetId || node.subgraphRef === assetId || node.guideRef === assetId || node.guideRef === `${assetId}.md` || (Array.isArray(node.skills) && node.skills.includes(assetId)) || (Array.isArray(node.tools) && node.tools.includes(assetId)) || (Array.isArray(node.dependsOn) && node.dependsOn.includes(assetId))) refs.add(label);
      }
    }
    if (Array.isArray(spec.invariants) && spec.invariants.some((inv) => inv && (inv.id === assetId || inv.capabilityId === assetId))) refs.add(label);
  };
  for (const wf of listWorkflowFiles(defaultsDir, pfHome)) checkSpec(wf.id, wf.merged);
  for (const raw of store.db.prepare('SELECT run_id, workflow_id, graph_override_json FROM runs WHERE status IN (?, ?)').all('active', 'awaiting_human')) {
    const r = normalizeRow(raw);
    if (!r) continue;
    let ov = null; try { ov = JSON.parse(r.graph_override_json || '{}'); } catch {}
    if (ov && Object.keys(ov).length > 0) checkSpec(`${r.workflow_id} (${r.run_id})`, ov);
  }
  return [...refs];
}

function buildFocusProjection(store, defaultsDir, pfHome, run) {
  if (!run) return null;
  const spec = loadWorkflowSpecForRun(defaultsDir, pfHome, run);
  const facts = listRunFacts(store, run.run_id);
  const events = store.db.prepare('SELECT seq, kind, payload_json, created_at FROM run_events WHERE run_id = ? ORDER BY seq DESC LIMIT 60').all(run.run_id).map((r) => {
    const row = normalizeRow(r);
    let payload = {}; try { payload = JSON.parse(row.payload_json || '{}'); } catch {}
    return { seq: Number(row.seq), kind: row.kind, payload, createdAt: row.created_at };
  }).reverse();
  const verifiedTypes = new Set(facts.filter((f) => isFactSatisfyingInvariant(f, { factType: f.type, allowedScopeModes: getAllowedScopeModesForLane(run.lane) }, buildWorkbenchEpoch(store, run, facts))).map((f) => f.type));
  let sortedNodes = [];
  try { sortedNodes = validateAndSortGraph(spec); } catch { sortedNodes = Object.keys(spec.nodes || {}); }
  const steps = sortedNodes.map((nodeId) => {
    const node = spec.nodes[nodeId];
    const emits = Array.isArray(node?.emits) ? node.emits : [];
    const done = emits.length > 0 && emits.every((e) => verifiedTypes.has(e));
    const failed = facts.some((f) => f.subject === nodeId && f.verdict === 'failed');
    return {
      nodeId, capabilityId: node?.capabilityId || '', role: node?.role || 'solo', rejectTo: node?.rejectTo || null,
      dependsOn: Array.isArray(node?.dependsOn) ? node.dependsOn : [],
      requiredFacts: Array.isArray(node?.requiredFacts) ? node.requiredFacts : [],
      emits, maxRetries: node?.maxRetries ?? null, sandboxMode: node?.sandboxMode || 'read-only',
      status: done ? 'done' : failed ? 'failed' : 'pending',
    };
  });
  const slots = facts.flatMap((f) => (Array.isArray(f.artifacts) ? f.artifacts : []).filter((a) => isPlainObj(a) && a.slot === 'workbenchTab' && typeof a.blobSha256 === 'string').map((a) => ({ title: a.title || f.subject, blobSha256: a.blobSha256, workspaceId: run.workspace_id })));
  return {
    runId: run.run_id, workspaceId: run.workspace_id, workflowId: run.workflow_id, lane: run.lane, isolationMode: run.isolation_mode,
    riskTier: run.risk_tier, status: run.status, activeStep: steps.find((s) => s.status !== 'done') || steps[steps.length - 1] || null,
    steps, factsCount: facts.length, events, pendingInterrupts: listPendingInterrupts(store, { runId: run.run_id }), slots,
  };
}

function buildRuleTrace(store, defaultsDir, pfHome, run) {
  const spec = loadWorkflowSpecForRun(defaultsDir, pfHome, run);
  const ws = normalizeRow(store.db.prepare('SELECT * FROM workspaces WHERE workspace_id = ?').get(run.workspace_id));
  const facts = listRunFacts(store, run.run_id);
  const epoch = buildWorkbenchEpoch(store, run, facts);
  const scopes = getAllowedScopeModesForLane(run.lane);
  const invariants = (Array.isArray(spec.invariants) ? spec.invariants : []).map((inv) => {
    const m = facts.find((f) => isFactSatisfyingInvariant(f, { factType: inv.factType, capabilityId: inv.capabilityId, allowedScopeModes: scopes }, epoch));
    return { id: inv.id, factType: inv.factType, capabilityId: inv.capabilityId, waivable: Boolean(inv.waivable), provenance: ws?.mode === 'team' && inv.waivable === false ? 'Layer 1' : 'Factory', status: m ? 'passed' : 'missing', factId: m ? m.factId : null };
  });
  const driftWarnings = ws?.policy_ref_oid && run.policy_ref_oid && ws.policy_ref_oid !== run.policy_ref_oid ? [`policyRefOid drifted (${run.policy_ref_oid} -> ${ws.policy_ref_oid})`] : [];
  return { runId: run.run_id, workflowId: run.workflow_id, lane: run.lane, invariants, driftWarnings };
}

function listStudioSkills(pfHome) {
  const out = [];
  const dir = path.join(pfHome, 'skills');
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isDirectory() || !isSafeId(ent.name)) continue;
    const mdPath = path.join(dir, ent.name, 'SKILL.md');
    if (!fs.existsSync(mdPath)) continue;
    const sidecar = readJsonFile(path.join(pfHome, 'sidecars', `${ent.name}.pf.json`), null);
    out.push({ id: ent.name, source: 'global', path: mdPath, trustLevel: sidecar && (sidecar.verifierId || sidecar.subgraph) ? 'verified' : 'advisory', hasSidecar: Boolean(sidecar) });
  }
  return out;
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
  const activeChallenges = new Map();
  const localUnlockHashes = new Map();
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

  function issueChallenge(kind, payload = {}) {
    const now = Date.now();
    for (const [k, rec] of activeChallenges.entries()) if (rec.expiresAtMs <= now) activeChallenges.delete(k);
    const rec = { challengeId: `chg_${crypto.randomBytes(12).toString('hex')}`, challenge: crypto.randomBytes(32).toString('base64url'), kind, payload, expiresAtMs: now + CHALLENGE_TTL_MS };
    activeChallenges.set(rec.challengeId, rec);
    return rec;
  }

  function consumeChallenge(challengeId, expectedKind) {
    const rec = activeChallenges.get(challengeId);
    if (!rec) return null;
    activeChallenges.delete(challengeId);
    return rec.expiresAtMs > Date.now() && (!expectedKind || rec.kind === expectedKind) ? rec : null;
  }

  function verifySessionBearer(req) {
    const tok = extractBearer(req);
    if (!tok) return null;
    const res = verifyAuthorityToken(store, tok);
    return res.ok && res.authority.kind === 'session' && res.authority.scope?.tokenType === 'bearer' ? res.authority : null;
  }

  async function verifyHumanAuthProof(body, context = {}) {
    if (isPlainObj(body.webauthn)) {
      const wa = body.webauthn;
      const chg = consumeChallenge(wa.challengeId, 'webauthn-assert');
      if (!chg) return { ok: false, error: 'Invalid or expired WebAuthn challengeId' };
      const cred = loadWebAuthnCredentials(pfHome).find((c) => c.credentialId === wa.credentialId);
      if (!cred) return { ok: false, error: 'Unknown WebAuthn credentialId' };
      const v = verifyWebAuthnAssertion({ credentialRecord: cred, authenticatorDataB64: wa.authenticatorDataB64, clientDataJSONB64: wa.clientDataJSONB64, signatureB64: wa.signatureB64, expectedChallenge: chg.challenge, expectedOrigin: expectedOrigin(), expectedRpId: 'localhost' });
      if (!v.ok) return { ok: false, error: v.error };
      updateWebAuthnSignCount(pfHome, cred.credentialId, v.newSignCount);
      return { ok: true, mode: 'webauthn', actor: `human:webauthn:${cred.credentialId.slice(0, 12)}` };
    }
    if (isPlainObj(body.ssh)) {
      const ssh = body.ssh;
      if (typeof ssh.challengeId !== 'string' || !ssh.challengeId.trim()) return { ok: false, error: 'Server-issued ssh-assert challengeId is required' };
      const chg = consumeChallenge(ssh.challengeId, 'ssh-assert');
      if (!chg || !chg.canonicalJson) return { ok: false, error: 'Invalid or expired SSH challengeId' };
      if (context.action && chg.payload?.action !== context.action) return { ok: false, error: 'SSH challenge action mismatch' };
      if ((context.targetId || chg.payload?.targetId) && chg.payload?.targetId !== (context.targetId ?? null)) return { ok: false, error: 'SSH challenge target mismatch' };
      if (context.payload !== undefined && chg.payload?.payload !== undefined && canonicalJson(chg.payload.payload) !== canonicalJson(context.payload)) return { ok: false, error: 'SSH challenge payload mismatch' };
      if (typeof ssh.challengeCanonicalJson === 'string' && ssh.challengeCanonicalJson !== chg.canonicalJson) return { ok: false, error: 'SSH challenge canonical payload mismatch' };
      const res = await verifySshFido2Approval({ challengeCanonicalJson: chg.canonicalJson, signatureArmored: ssh.signatureArmored, principal: ssh.principal, allowedSignersPath: getAllowedSignersPath(pfHome) });
      return res.ok ? { ok: true, mode: 'ssh', actor: `human:ssh:${res.principal}` } : { ok: false, error: res.error };
    }
    if (typeof body.authorityToken === 'string' && body.authorityToken.length > 0) {
      const verified = verifyAuthorityToken(store, body.authorityToken);
      if (!verified.ok) return { ok: false, error: verified.reason };
      const auth = verified.authority;
      const isGlobalUnlock = auth.kind === 'session' && auth.scope?.tokenType === 'policy_edit_global';
      if ((auth.kind !== 'policy_edit' && auth.kind !== 'approval' && !isGlobalUnlock) || auth.consumedAt) {
        return { ok: false, error: 'Invalid or already consumed human authority token' };
      }
      withImmediateTx(store, () => { store.db.prepare('UPDATE authorities SET consumed_at = ? WHERE authority_id = ?').run(new Date().toISOString(), auth.authorityId); });
      return { ok: true, mode: 'authority', actor: auth.issuedBy || 'human' };
    }
    if (context.interrupt && typeof body.shortCode === 'string' && body.shortCode.trim() === context.interrupt.shortCode) {
      if (body.challengeHash && body.challengeHash !== computeChallengeHash(context.interrupt.challengeTuple)) return { ok: false, error: 'Challenge tuple hash mismatch' };
      return { ok: true, mode: 'shortCode', actor: typeof body.actor === 'string' && body.actor.trim() ? body.actor.trim() : 'human-workbench' };
    }
    return { ok: false, error: 'Human authentication proof required' };
  }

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

  async function handleOverride(res, workflowId, body) {
    if (!isSafeId(workflowId)) return sendJson(res, 400, { error: 'INVALID_WORKFLOW_ID' });
    const existing = listWorkflowFiles(defaultsDir, pfHome).find((w) => w.id === workflowId);
    const baseSpec = existing ? existing.factorySpec : { id: workflowId, version: '1.0.0', lane: 'draft', nodes: {}, invariants: [] };
    if (body.saveAsLoop === true && isPlainObj(body.spec)) {
      if (existing?.source === 'factory') return sendJson(res, 403, { error: 'FACTORY_SHADOW_FORBIDDEN', message: 'Cannot overwrite factory workflow with saveAsLoop' });
      try { validateAndSortGraph(body.spec); } catch (err) { return sendJson(res, 400, { error: err.code || 'INVALID_GRAPH', message: err.message }); }
      const outPath = path.join(pfHome, 'workflows', `${workflowId}.loop.json`);
      writeJsonAtomic(outPath, { ...body.spec, id: workflowId });
      publishEvent('workspace', { kind: 'loop_saved', workflowId });
      return sendJson(res, 200, { ok: true, savedPath: outPath, workflowId });
    }
    const incomingPatch = isPlainObj(body.patch) ? body.patch : body;
    const patchPath = path.join(pfHome, 'overrides', `${workflowId}.patch.json`);
    const prevPatch = body.replace === true ? {} : readJsonFile(patchPath, {});
    const combinedPatch = body.replace === true ? incomingPatch : mergePatchPreserveNulls(prevPatch, incomingPatch);
    const weakening = isPatchWeakeningGates(baseSpec, combinedPatch);
    if (weakening) {
      if (hasAnyTeamWorkspace()) return sendJson(res, 403, { error: 'LAYER1_LOCKED', message: 'Cannot weaken Layer 1 rules while a team workspace is attached' });
      const proof = await verifyHumanAuthProof(body, { action: 'override', targetId: workflowId, payload: incomingPatch });
      if (!proof.ok) return sendJson(res, 403, { error: 'HUMAN_AUTH_REQUIRED', message: proof.error });
    }
    let merged;
    try { merged = applyMergePatch(baseSpec, combinedPatch); validateAndSortGraph(merged); } catch (err) { return sendJson(res, 400, { error: err?.code || 'INVALID_PATCH', message: err.message }); }
    writeJsonAtomic(patchPath, combinedPatch);
    writeJsonAtomic(path.join(pfHome, 'overrides', `${workflowId}.meta.json`), { workflowId, baseSha256: existing?.factorySha256 || null, updatedAt: new Date().toISOString() });
    publishEvent('workspace', { kind: 'override_saved', workflowId, weakening });
    return sendJson(res, 200, { ok: true, workflowId, weakening, merged, patch: combinedPatch });
  }

  const handleStudioApi = createStudioApiRouter({
    store, pfHome, defaultsDir, registry, sendJson, publishEvent, hasAnyTeamWorkspace, verifyHumanAuthProof, probeHardwareAuthStatus,
    isSafeId, writeJsonAtomic, readJsonFile,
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

    if (method === 'POST' && pathname === '/api/auth/exchange') {
      let body; try { body = await readJsonBody(req); } catch (e) { return sendJson(res, e.statusCode || 400, { error: e.message }); }
      const rawToken = typeof body.token === 'string' ? body.token.trim() : '';
      if (!rawToken) return sendJson(res, 401, { error: 'INVALID_BOOTSTRAP_TOKEN' });
      const exchanged = withImmediateTx(store, () => {
        const row = normalizeRow(store.db.prepare('SELECT authority_id, kind, scope_json, consumed_at, revoked_at, expires_at FROM authorities WHERE token_hash = ?').get(sha256Hex(rawToken)));
        if (!row || row.kind !== 'session' || row.revoked_at !== null || row.consumed_at !== null || Date.parse(String(row.expires_at)) <= Date.now()) return null;
        let scope = {}; try { scope = JSON.parse(row.scope_json || '{}'); } catch {}
        if (scope.tokenType !== 'bootstrap') return null;
        if (Number(store.db.prepare('UPDATE authorities SET consumed_at = ? WHERE authority_id = ? AND consumed_at IS NULL').run(new Date().toISOString(), row.authority_id).changes) !== 1) return null;
        const issued = issueAuthority(store, { kind: 'session', workspaceId: null, ttlMs: SESSION_TTL_MS, issuedBy: 'workbench-session', scope: { tokenType: 'bearer' } });
        return { ...issued, unlockCode: scope.unlockCode || null };
      });
      if (!exchanged) return sendJson(res, 401, { error: 'INVALID_OR_REPLAYED_TOKEN' });
      if (exchanged.unlockCode) localUnlockHashes.set(sha256Hex(exchanged.unlockCode), Date.now() + SESSION_TTL_MS);
      return sendJson(res, 200, { sessionToken: exchanged.rawToken, expiresAt: exchanged.expiresAt, unlockCode: exchanged.unlockCode, hardwareStatus: probeHardwareAuthStatus(pfHome) });
    }

    if (!pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'NOT_FOUND' });
    if (!verifySessionBearer(req)) return sendJson(res, 401, { error: 'UNAUTHORIZED', message: 'Valid Bearer session token required' });

    if (method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Content-Type-Options': 'nosniff' });
      sseClients.add(res); notifySse();
      res.write(`event: connected\ndata: ${JSON.stringify({ port: actualPort, at: new Date().toISOString() })}\n\n`);
      req.on('close', () => { sseClients.delete(res); notifySse(); });
      return;
    }

    if (method === 'GET' && pathname === '/api/workspaces') {
      return sendJson(res, 200, { workspaces: store.db.prepare('SELECT r.root_id, r.workspace_id, r.root_realpath, r.is_git_repo, w.name, w.mode, w.maturity_level, w.default_lane, w.config_json FROM workspace_roots r JOIN workspaces w ON w.workspace_id = r.workspace_id ORDER BY r.root_realpath ASC').all().map((r) => { const n = normalizeRow(r); let cfg = {}; try { cfg = JSON.parse(n.config_json || '{}') || {}; } catch {} return { ...n, workflowId: cfg.workflowId || null, slots: cfg.slots || {} }; }) });
    }
    if (method === 'GET' && pathname === '/api/auth/status') {
      return sendJson(res, 200, { ...probeHardwareAuthStatus(pfHome), localUnlockReady: localUnlockHashes.size > 0 });
    }

    const parts = pathname.split('/').filter(Boolean);
    let body = {};
    if (isMutating) { try { body = await readJsonBody(req); } catch (e) { return sendJson(res, e.statusCode || 400, { error: e.message }); } }

    if (method === 'POST' && pathname === '/api/auth/unlock') {
      const code = typeof body.unlockCode === 'string' ? body.unlockCode.trim() : '';
      let verifiedMode = null;
      let actor = 'human-workbench';
      if (code) {
        const exp = localUnlockHashes.get(sha256Hex(code));
        if (exp && exp > Date.now()) verifiedMode = 'localUnlockCode';
      }
      if (!verifiedMode && (isPlainObj(body.webauthn) || isPlainObj(body.ssh))) {
        const proof = await verifyHumanAuthProof(body, { action: 'unlock', targetId: null });
        if (!proof.ok) return sendJson(res, 403, { error: 'HUMAN_AUTH_REQUIRED', message: proof.error });
        verifiedMode = proof.mode; actor = proof.actor;
      }
      if (!verifiedMode) return sendJson(res, 403, { error: 'HUMAN_AUTH_REQUIRED', message: 'Valid unlockCode, WebAuthn, or SSH proof required' });
      const wsId = (typeof body.workspaceId === 'string' && body.workspaceId.trim())
        ? body.workspaceId.trim()
        : (normalizeRow(store.db.prepare('SELECT workspace_id FROM workspaces ORDER BY updated_at DESC LIMIT 1').get())?.workspace_id || null);
      const issued = wsId
        ? issueAuthority(store, { kind: 'policy_edit', workspaceId: wsId, ttlMs: 15 * 60_000, issuedBy: actor, scope: { mode: verifiedMode } })
        : issueAuthority(store, { kind: 'session', workspaceId: null, ttlMs: 15 * 60_000, issuedBy: actor, scope: { tokenType: 'policy_edit_global', mode: verifiedMode } });
      return sendJson(res, 200, { ok: true, authorityToken: issued.rawToken, expiresAt: issued.expiresAt, mode: verifiedMode });
    }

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
      const satisfied = new Set(facts.filter((f) => isFactSatisfyingInvariant(f, { factType: f.type, allowedScopeModes: scopes }, epoch)).map((f) => f.type));
      const plan = planShortestPath(spec, registry, satisfied);
      const steps = [...listPendingInterrupts(store, { runId }).map((it) => ({ actor: 'human', action: `Approve ${it.shortCode} (${it.kind})`, interruptId: it.interruptId })), ...plan.shortestPath.map((s) => ({ actor: 'ai', nodeId: s.nodeId, capabilityId: s.capabilityId, emits: s.emits }))];
      return sendJson(res, 200, { ok: true, runId, ...plan, steps });
    }
    if (method === 'GET' && pathname === '/api/studio/assets') {
      const loops = listWorkflowFiles(defaultsDir, pfHome).map((w) => ({ id: w.id, source: w.source, hasOverride: Boolean(w.patch), upstreamChanged: w.upstreamChanged, factorySha256: w.factorySha256, baseSha256: w.baseSha256, spec: w.merged, patch: w.patch }));
      const tools = registry.listCapabilities().map((c) => ({ id: c.id, version: c.version, effect: c.effect, emits: c.emits }));
      const mcpAllowlist = readJsonFile(path.join(pfHome, 'mcp-allowlist.json'), { allowed: [] }).allowed || [];
      return sendJson(res, 200, { skills: listStudioSkills(pfHome), tools, mcpAllowlist, loops });
    }

    if (method === 'POST' && parts.length === 4 && parts[1] === 'runs' && (parts[3] === 'approve' || parts[3] === 'reject')) {
      const pending = listPendingInterrupts(store, { runId: parts[2] });
      const intr = (body.interruptId && pending.find((it) => it.interruptId === body.interruptId)) || (body.shortCode && pending.find((it) => it.shortCode === body.shortCode)) || pending[0];
      return handleApproval(res, intr, parts[3] === 'approve', body);
    }
    if (method === 'POST' && parts.length === 4 && parts[1] === 'approvals' && parts[3] === 'resolve') {
      return handleApproval(res, listPendingInterrupts(store, {}).find((it) => it.interruptId === parts[2]), Boolean(body.approved), body);
    }
    if (method === 'POST' && parts.length === 3 && parts[1] === 'overrides') return handleOverride(res, parts[2], body);
    if (method === 'PUT' && parts.length === 4 && parts[1] === 'studio' && parts[2] === 'loops') return handleOverride(res, parts[3], body);

    if (method === 'POST' && parts.length === 5 && parts[1] === 'studio' && parts[2] === 'templates' && parts[4] === 'upstream') {
      const wf = listWorkflowFiles(defaultsDir, pfHome).find((w) => w.id === parts[3]);
      if (!wf) return sendJson(res, 404, { error: 'TEMPLATE_NOT_FOUND' });
      if (body.action === 'inspect') return sendJson(res, 200, { ok: true, factoryText: JSON.stringify(wf.factorySpec, null, 2), userText: JSON.stringify(wf.merged, null, 2) });
      if (body.action === 'keep_mine') { writeJsonAtomic(wf.metaPath, { workflowId: parts[3], baseSha256: wf.factorySha256, updatedAt: new Date().toISOString() }); return sendJson(res, 200, { ok: true, action: 'keep_mine' }); }
      if (body.action === 'reset_factory') { if (fs.existsSync(wf.patchPath)) fs.unlinkSync(wf.patchPath); if (fs.existsSync(wf.metaPath)) fs.unlinkSync(wf.metaPath); return sendJson(res, 200, { ok: true, action: 'reset_factory' }); }
      return sendJson(res, 400, { error: 'INVALID_UPSTREAM_ACTION' });
    }

    if ((method === 'DELETE' && parts.length === 3 && parts[1] === 'assets') || (method === 'DELETE' && parts.length === 5 && parts[1] === 'studio' && parts[2] === 'assets')) {
      const assetId = parts[1] === 'assets' ? parts[2] : parts[4];
      if (!isSafeId(assetId)) return sendJson(res, 400, { error: 'INVALID_ASSET_ID' });
      const referencedBy = findReferencingLoops(store, defaultsDir, pfHome, assetId);
      if (referencedBy.length > 0) return sendJson(res, 409, { error: 'ASSET_IN_USE', assetId, referencedBy, message: `Asset "${assetId}" is referenced by active loops: ${referencedBy.join(', ')}` });
      deleteExplicitAsset(store, assetId);
      for (const p of [path.join(pfHome, 'workflows', `${assetId}.loop.json`), path.join(pfHome, 'workflows', `${assetId}.json`), path.join(pfHome, 'overrides', `${assetId}.patch.json`), path.join(pfHome, 'overrides', `${assetId}.meta.json`), path.join(pfHome, 'sidecars', `${assetId}.pf.json`), path.join(pfHome, 'skills', assetId)]) {
        if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
      }
      publishEvent('workspace', { kind: 'asset_deleted', assetId });
      return sendJson(res, 200, { ok: true, deleted: assetId });
    }

    if (method === 'PATCH' && pathname === '/api/policy/gates') {
      if (hasAnyTeamWorkspace()) return sendJson(res, 403, { error: 'LAYER1_LOCKED', message: 'Layer 1 rules are locked while a team workspace is attached' });
      const gatePatch = isPlainObj(body.patch) ? body.patch : {};
      const proof = await verifyHumanAuthProof(body, { action: 'policy_gates', targetId: null, payload: gatePatch });
      if (!proof.ok) return sendJson(res, 403, { error: 'HUMAN_AUTH_REQUIRED', message: proof.error });
      const p = path.join(pfHome, 'policy-gates.json');
      writeJsonAtomic(p, applyMergePatch(readJsonFile(p, {}), gatePatch));
      return sendJson(res, 200, { ok: true, authMode: proof.mode });
    }

    if (method === 'POST' && pathname === '/api/mcp/allowlist') {
      const entryId = typeof body.id === 'string' ? body.id.trim() : '';
      const proof = await verifyHumanAuthProof(body, { action: 'mcp_allowlist', targetId: entryId || null });
      if (!proof.ok) return sendJson(res, 403, { error: 'HUMAN_AUTH_REQUIRED', message: proof.error });
      if (!entryId) return sendJson(res, 400, { error: 'INVALID_MCP_ENTRY' });
      const p = path.join(pfHome, 'mcp-allowlist.json');
      const allowed = (readJsonFile(p, { allowed: [] }).allowed || []).filter((x) => x && x.id !== entryId);
      allowed.push({ id: entryId, command: body.command || '', approvedBy: proof.actor, approvedAt: new Date().toISOString() });
      writeJsonAtomic(p, { version: 1, allowed });
      return sendJson(res, 200, { ok: true, allowed });
    }

    if (method === 'POST' && (pathname === '/api/auth/webauthn/challenge' || pathname === '/api/auth/webauthn/register/options' || pathname === '/api/auth/webauthn/assert/options')) {
      const isReg = pathname.endsWith('/register/options') || body.purpose === 'register';
      const options = createWebAuthnRegistrationOptions({ userName: safeUsername(), rpId: 'localhost' });
      const chg = issueChallenge(isReg ? 'webauthn-register' : 'webauthn-assert', { purpose: isReg ? 'register' : 'assert' });
      options.challenge = chg.challenge;
      return sendJson(res, 200, { challengeId: chg.challengeId, challenge: chg.challenge, options, allowCredentials: loadWebAuthnCredentials(pfHome).map((c) => ({ type: 'public-key', id: c.credentialId })) });
    }
    if (method === 'POST' && (pathname === '/api/auth/webauthn/register' || pathname === '/api/auth/webauthn/register/verify')) {
      const credId = typeof body.credentialId === 'string' ? body.credentialId.trim() : '';
      const proof = await verifyHumanAuthProof(body, { action: 'webauthn_register', targetId: credId || null });
      if (!proof.ok) return sendJson(res, 403, { error: 'HUMAN_AUTH_REQUIRED', message: proof.error });
      if (typeof body.challengeId !== 'string' || !body.challengeId.trim()) return sendJson(res, 400, { error: 'INVALID_OR_EXPIRED_CHALLENGE', message: 'Server-issued webauthn-register challengeId is required' });
      const chg = consumeChallenge(body.challengeId, 'webauthn-register');
      if (!chg) return sendJson(res, 400, { error: 'INVALID_OR_EXPIRED_CHALLENGE', message: 'Invalid or expired WebAuthn registration challenge' });
      if (credId && loadWebAuthnCredentials(pfHome).some((c) => c && c.credentialId === credId)) return sendJson(res, 409, { error: 'CREDENTIAL_EXISTS', message: `Credential "${credId}" is already registered` });
      const resReg = verifyWebAuthnRegistration({ ...body, expectedChallenge: chg.challenge, expectedOrigin: expectedOrigin() });
      if (!resReg.ok) return sendJson(res, 400, { error: 'WEBAUTHN_REGISTER_FAILED', message: resReg.error });
      saveWebAuthnCredential(pfHome, resReg.credentialRecord);
      return sendJson(res, 200, { ok: true, authMode: proof.mode, credential: resReg.credentialRecord });
    }
    if (method === 'POST' && pathname === '/api/auth/webauthn/assert/verify') {
      const proof = await verifyHumanAuthProof({ webauthn: body });
      return proof.ok ? sendJson(res, 200, { ok: true, verified: true, actor: proof.actor }) : sendJson(res, 403, { error: 'WEBAUTHN_ASSERT_FAILED', message: proof.error });
    }
    if (method === 'POST' && pathname === '/api/auth/ssh/challenge') {
      const action = typeof body.action === 'string' && body.action.trim() ? body.action.trim() : 'approve';
      const targetId = typeof body.targetId === 'string' && body.targetId.trim() ? body.targetId.trim() : null;
      const challengePayload = { action, targetId, origin: expectedOrigin(), nonce: crypto.randomBytes(16).toString('hex'), ...(isPlainObj(body.payload) ? { payload: body.payload } : {}) };
      const chg = issueChallenge('ssh-assert', challengePayload);
      chg.canonicalJson = canonicalJson({ challengeId: chg.challengeId, challenge: chg.challenge, ...challengePayload });
      return sendJson(res, 200, { challengeId: chg.challengeId, challenge: chg.challenge, action, targetId, challengeCanonicalJson: chg.canonicalJson, expiresAt: new Date(chg.expiresAtMs).toISOString() });
    }
    if (method === 'POST' && pathname === '/api/auth/ssh/verify') {
      const proof = await verifyHumanAuthProof({ ssh: body }, { action: typeof body.action === 'string' && body.action.trim() ? body.action.trim() : 'verify', targetId: body.targetId || null });
      return proof.ok ? sendJson(res, 200, { ok: true, verified: true, actor: proof.actor }) : sendJson(res, 403, { error: 'SSH_VERIFY_FAILED', message: proof.error });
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
  const server = createWorkbenchServer({ store, pfHome, defaultsDir: ctx.pkgRoot ? path.join(ctx.pkgRoot, 'src', 'defaults') : undefined, port: flags.port !== undefined ? Number(flags.port) : undefined });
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
