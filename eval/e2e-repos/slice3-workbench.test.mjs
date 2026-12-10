// Slice 3A End-to-End Test Suite: Calm Web/PWA Workbench + Optional Hardware Auth
// Spins up the real Workbench server against isolated temp PF_HOME and verifies:
// 1. #token= bootstrap exchange, replay rejection, 401 without Bearer, Host/Origin spoof rejection, zero Set-Cookie, CSP
// 2. Authenticated GET /api/blobs/:sha256 + live SSE stream (GET /api/events)
// 3. 409 Conflict delete guard refusing to delete skill/tool/node referenced by active Loops
// 4. Unauthenticated/non-human gate-weakening POST rejected (403); human approval resolves awaiting_human interrupt
// 5. Real node:crypto ES256 (-7) and RS256 (-257) WebAuthn L2 registration + assertion verification + negative tampering cases
// 6. OpenSSH `ssh-keygen -Y verify` FIDO2/ed25519 verification + pf ui CLI launcher + UI trace noise-reduction helpers

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  attachWorkspaceRoot,
  canonicalJson,
  closeStore,
  normalizeRow,
  openStore,
} from '../../src/kernel/store.mjs';
import { emitFact, putBlob } from '../../src/kernel/facts.mjs';
import { createInterrupt, issueAuthority } from '../../src/kernel/policy.mjs';
import { computePerUserPort, createWorkbenchServer } from '../../src/workbench/server.mjs';
import {
  verifySshFido2Approval,
  verifyWebAuthnAssertion,
  verifyWebAuthnRegistration,
} from '../../src/workbench/auth-hardware.mjs';
import {
  foldCompletedTurn,
  formatTraceLine,
  shouldPierceCollapse,
} from '../../src/workbench/ui/app.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BIN_PATH = path.join(ROOT, 'bin', 'pf.mjs');
const DEFAULTS_DIR = path.join(ROOT, 'src', 'defaults');

function getTempBase() {
  if (process.platform === 'win32' && fs.existsSync('C:\\Windows\\Temp\\opencode')) {
    return 'C:\\Windows\\Temp\\opencode';
  }
  return os.tmpdir();
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(getTempBase(), prefix));
}

function rawHttpRequest({ port, method = 'GET', path: reqPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const payload = body !== null && body !== undefined
      ? (typeof body === 'string' ? body : JSON.stringify(body))
      : null;
    const reqHeaders = { ...headers };
    if (payload !== null && !Object.hasOwn(reqHeaders, 'Content-Length')) {
      reqHeaders['Content-Length'] = Buffer.byteLength(payload, 'utf8');
    }
    const req = http.request(
      { host: '127.0.0.1', port, method, path: reqPath, headers: reqHeaders },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = JSON.parse(text); } catch { json = null; }
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      }
    );
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

function buildAuthenticatorData({ rpId = 'localhost', flags = 0x05, signCount = 1 } = {}) {
  const rpIdHash = crypto.createHash('sha256').update(rpId, 'utf8').digest();
  const buf = Buffer.alloc(37);
  rpIdHash.copy(buf, 0);
  buf[32] = flags;
  buf.writeUInt32BE(signCount, 33);
  return buf;
}

function signWebAuthnAssertion({ privateKey, challenge, origin, rpId = 'localhost', flags = 0x05, signCount = 1 }) {
  const clientDataObj = { type: 'webauthn.get', challenge, origin, crossOrigin: false };
  const clientDataBuf = Buffer.from(JSON.stringify(clientDataObj), 'utf8');
  const authDataBuf = buildAuthenticatorData({ rpId, flags, signCount });
  const clientDataHash = crypto.createHash('sha256').update(clientDataBuf).digest();
  const signedPayload = Buffer.concat([authDataBuf, clientDataHash]);
  const signatureBuf = crypto.sign('sha256', signedPayload, privateKey);
  return {
    authenticatorDataB64: authDataBuf.toString('base64url'),
    clientDataJSONB64: clientDataBuf.toString('base64url'),
    signatureB64: signatureBuf.toString('base64url'),
  };
}

describe('Slice 3A: Calm Web/PWA Workbench + Hardware Auth', () => {
  let tmpRoot;
  let pfHome;
  let repoDir;
  let store;
  let wb;
  let port;
  let origin;
  let sessionToken;
  let workspaceId;
  let runId;

  before(async () => {
    tmpRoot = makeTempDir('pf-s3-wb-');
    pfHome = path.join(tmpRoot, 'pf-home');
    repoDir = path.join(tmpRoot, 'demo-repo');
    fs.mkdirSync(repoDir, { recursive: true });
    store = await openStore(pfHome);

    const attached = attachWorkspaceRoot(store, {
      rootRealpath: fs.realpathSync(repoDir),
      name: 'demo-repo',
      mode: 'solo',
      defaultLane: 'integrate',
      isGitRepo: false,
    });
    workspaceId = attached.workspaceId;

    runId = 'run_s3_demo_001';
    const now = new Date().toISOString();
    store.db
      .prepare(
        'INSERT INTO runs(run_id, workspace_id, workflow_id, lane, isolation_mode, risk_tier, peak_risk_tier, status, claim_epoch, created_at, updated_at) VALUES (?, ?, \'integrate-feature\', \'integrate\', \'in-place-audited\', \'standard\', \'standard\', \'active\', 1, ?, ?)'
      )
      .run(runId, workspaceId, now, now);

    wb = createWorkbenchServer({
      store,
      pfHome,
      defaultsDir: DEFAULTS_DIR,
      port: 0,
    });
    const started = await wb.start();
    port = started.port;
    origin = `http://localhost:${port}`;
  });

  after(async () => {
    if (wb) await wb.stop();
    if (store) closeStore(store, { checkpoint: false });
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  test('1. Deterministic per-user port, kernel.json persistence, CSP, zero Set-Cookie, Host/Origin spoof rejection, #token= exchange & 401 guard', async () => {
    const p1 = computePerUserPort('alice@host');
    const p2 = computePerUserPort('alice@host');
    assert.equal(p1, p2);
    assert.ok(p1 >= 4810 && p1 <= 5809, `Expected port in 4810..5809, got ${p1}`);

    const kernelMeta = JSON.parse(fs.readFileSync(path.join(pfHome, 'kernel.json'), 'utf8'));
    assert.equal(kernelMeta.workbenchPort, port);

    // Static HTML serves strict CSP and zero Set-Cookie.
    const indexRes = await rawHttpRequest({
      port, method: 'GET', path: '/', headers: { Host: `localhost:${port}` },
    });
    assert.equal(indexRes.status, 200);
    assert.equal(indexRes.headers['set-cookie'], undefined);
    const csp = String(indexRes.headers['content-security-policy'] || '');
    assert.ok(csp.includes("default-src 'self'"));
    assert.ok(csp.includes("script-src 'self'"));
    assert.ok(csp.includes("style-src 'self'"));
    assert.ok(csp.includes("frame-src 'self' blob:"));
    assert.ok(csp.includes("frame-ancestors 'none'"));

    // Host spoof rejected with 403.
    const badHost = await rawHttpRequest({
      port, method: 'GET', path: '/', headers: { Host: 'evil.example.com' },
    });
    assert.equal(badHost.status, 403);
    assert.equal(badHost.json?.error, 'FORBIDDEN_HOST');

    // Origin spoof rejected with 403.
    const badOrigin = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/exchange',
      headers: { Host: `localhost:${port}`, Origin: 'http://evil.example.com', 'Content-Type': 'application/json' },
      body: { token: 'fake' },
    });
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.json?.error, 'FORBIDDEN_ORIGIN');

    // Missing Origin on mutating POST rejected with 403.
    const missingOrigin = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/exchange',
      headers: { Host: `localhost:${port}`, 'Content-Type': 'application/json' },
      body: { token: 'fake' },
    });
    assert.equal(missingOrigin.status, 403);

    // Unauthenticated API access rejected with 401.
    const unauthState = await rawHttpRequest({
      port, method: 'GET', path: '/api/state', headers: { Host: `localhost:${port}` },
    });
    assert.equal(unauthState.status, 401);

    // #token= single-use bootstrap exchange succeeds once, replay returns 401, zero Set-Cookie.
    const boot = wb.mintBootstrapToken();
    const ex1 = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/exchange',
      headers: { Host: `localhost:${port}`, Origin: origin, 'Content-Type': 'application/json' },
      body: { token: boot.bootstrapToken },
    });
    assert.equal(ex1.status, 200);
    assert.equal(ex1.headers['set-cookie'], undefined);
    assert.ok(typeof ex1.json?.sessionToken === 'string' && ex1.json.sessionToken.length > 20);
    sessionToken = ex1.json.sessionToken;

    const exReplay = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/exchange',
      headers: { Host: `localhost:${port}`, Origin: origin, 'Content-Type': 'application/json' },
      body: { token: boot.bootstrapToken },
    });
    assert.equal(exReplay.status, 401);

    // Authenticated GET /api/state succeeds.
    const stateRes = await rawHttpRequest({
      port, method: 'GET', path: '/api/state',
      headers: { Host: `localhost:${port}`, Authorization: `Bearer ${sessionToken}` },
    });
    assert.equal(stateRes.status, 200);
    assert.equal(stateRes.json?.activeRun?.run_id, runId);
  });

  test('2. Authenticated GET /api/blobs/:sha256 + live SSE stream (GET /api/events)', async () => {
    const htmlPayload = '<!doctype html><h1>Sandboxed Slot Artifact</h1>';
    const blob = putBlob(pfHome, workspaceId, htmlPayload, 'text/html');

    // Unauthenticated blob request -> 401.
    const unauthBlob = await rawHttpRequest({
      port, method: 'GET', path: `/api/blobs/${blob.blobSha256}`,
      headers: { Host: `localhost:${port}` },
    });
    assert.equal(unauthBlob.status, 401);

    // Authenticated blob request -> 200 + sandbox CSP + exact content.
    const authBlob = await rawHttpRequest({
      port, method: 'GET', path: `/api/blobs/${blob.blobSha256}?workspaceId=${workspaceId}`,
      headers: { Host: `localhost:${port}`, Authorization: `Bearer ${sessionToken}` },
    });
    assert.equal(authBlob.status, 200);
    assert.equal(authBlob.text, htmlPayload);
    assert.ok(String(authBlob.headers['content-security-policy'] || '').includes('sandbox allow-scripts'));
    assert.equal(authBlob.headers['x-content-type-options'], 'nosniff');

    // Live SSE event stream via authenticated HTTP request (zero URL tokens).
    const receivedEvents = [];
    await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          method: 'GET',
          path: '/api/events',
          headers: {
            Host: `localhost:${port}`,
            Authorization: `Bearer ${sessionToken}`,
            Accept: 'text/event-stream',
          },
        },
        (res) => {
          assert.equal(res.statusCode, 200);
          assert.ok(String(res.headers['content-type'] || '').includes('text/event-stream'));
          let buf = '';
          res.on('data', (chunk) => {
            buf += chunk.toString('utf8');
            let sep = buf.indexOf('\n\n');
            while (sep !== -1) {
              const block = buf.slice(0, sep);
              buf = buf.slice(sep + 2);
              receivedEvents.push(block);
              if (receivedEvents.length === 1) {
                assert.ok(wb.activeSseCount() >= 1);
                wb.publishEvent('trace', { runId, step: 'verify_code', status: 'running' });
              } else if (receivedEvents.length >= 2) {
                res.destroy();
                resolve();
                return;
              }
              sep = buf.indexOf('\n\n');
            }
          });
          res.on('error', () => resolve());
        }
      );
      req.on('error', reject);
      req.end();
    });

    assert.ok(receivedEvents[0].includes('event: connected'));
    assert.ok(receivedEvents[1].includes('event: trace'));
    assert.ok(receivedEvents[1].includes('verify_code'));
  });

  test('3. 409 Conflict delete guard refuses deleting skill/tool referenced by active Loops; unreferenced asset deletes cleanly', async () => {
    // Save a custom user Loop referencing skill "custom-sec-skill".
    const saveLoop = await rawHttpRequest({
      port, method: 'PUT', path: '/api/studio/loops/custom-sec-loop',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: {
        saveAsLoop: true,
        spec: {
          id: 'custom-sec-loop',
          version: '1.0.0',
          lane: 'draft',
          nodes: {
            run_sec: { kind: 'atomic', capabilityId: 'pf.verify.custom_sec', skillId: 'custom-sec-skill', order: 10, emits: ['sec.ok'] },
          },
          invariants: [],
        },
      },
    });
    assert.equal(saveLoop.status, 200);

    // Attempt to delete referenced skill -> 409 Conflict listing custom-sec-loop.
    const delSkill = await rawHttpRequest({
      port, method: 'DELETE', path: '/api/assets/custom-sec-skill',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}` },
    });
    assert.equal(delSkill.status, 409);
    assert.equal(delSkill.json?.error, 'ASSET_IN_USE');
    assert.ok(delSkill.json?.referencedBy?.includes('custom-sec-loop'));

    // Attempt to delete tool referenced by factory integrate-feature loop -> 409 Conflict.
    const delTool = await rawHttpRequest({
      port, method: 'DELETE', path: '/api/studio/assets/tool/pf.verify.run',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}` },
    });
    assert.equal(delTool.status, 409);
    assert.ok(delTool.json?.referencedBy?.includes('integrate-feature'));

    // Deleting an unreferenced user asset succeeds with 200 and cleans sidecar + override meta.
    const orphanSkillDir = path.join(pfHome, 'skills', 'orphan-skill');
    fs.mkdirSync(orphanSkillDir, { recursive: true });
    fs.writeFileSync(path.join(orphanSkillDir, 'SKILL.md'), '# Orphan\n', 'utf8');
    const orphanSidecar = path.join(pfHome, 'sidecars', 'orphan-skill.pf.json');
    const orphanMeta = path.join(pfHome, 'overrides', 'orphan-skill.meta.json');
    fs.mkdirSync(path.dirname(orphanSidecar), { recursive: true });
    fs.mkdirSync(path.dirname(orphanMeta), { recursive: true });
    fs.writeFileSync(orphanSidecar, '{"verifierId":"v1"}\n', 'utf8');
    fs.writeFileSync(orphanMeta, '{"workflowId":"orphan-skill"}\n', 'utf8');
    const delOrphan = await rawHttpRequest({
      port, method: 'DELETE', path: '/api/assets/orphan-skill',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}` },
    });
    assert.equal(delOrphan.status, 200);
    assert.equal(fs.existsSync(orphanSkillDir), false);
    assert.equal(fs.existsSync(orphanSidecar), false);
    assert.equal(fs.existsSync(orphanMeta), false);
  });

  test('4. Non-human gate-weakening POST rejected (403); human approval resolves awaiting_human interrupt cleanly; plan & rule-trace work', async () => {
    // Plain session Bearer attempting to disable verify_code gate -> 403 HUMAN_AUTH_REQUIRED.
    const weakNoHuman = await rawHttpRequest({
      port, method: 'POST', path: '/api/overrides/integrate-feature',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: { patch: { nodes: { verify_code: null } } },
    });
    assert.equal(weakNoHuman.status, 403);
    assert.equal(weakNoHuman.json?.error, 'HUMAN_AUTH_REQUIRED');

    // Non-weakening metadata patch succeeds with normal session Bearer.
    const safePatch = await rawHttpRequest({
      port, method: 'POST', path: '/api/overrides/draft-quick',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: { patch: { description: 'Safe annotation update' } },
    });
    assert.equal(safePatch.status, 200);
    assert.equal(safePatch.json?.weakening, false);

    // Gate-weakening with valid human-issued policy_edit authority token succeeds on solo workspace.
    const policyAuth = issueAuthority(store, {
      kind: 'policy_edit',
      workspaceId,
      issuedBy: 'human-cli',
      ttlMs: 60_000,
    });
    const weakWithHuman = await rawHttpRequest({
      port, method: 'POST', path: '/api/overrides/draft-quick',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: {
        workspaceId,
        authorityToken: policyAuth.rawToken,
        patch: { nodes: { secret_and_push_guard: { disabled: true } } },
      },
    });
    assert.equal(weakWithHuman.status, 200);
    assert.equal(weakWithHuman.json?.weakening, true);

    // Create a pending interrupt -> run becomes awaiting_human.
    const intr = createInterrupt(store, {
      workspaceId,
      runId,
      kind: 'waiver',
      dedupKey: 'waiver:test_gate:abc',
      challengeTuple: { runId, action: 'waiver', invariantId: 'verify_code' },
      machineTruth: { diffSummary: '2 files (+18/-4)', testSummary: '12 passed / 0 failed' },
      aiClaim: { explanation: 'Untrusted AI claim text' },
    });
    let runRow = normalizeRow(store.db.prepare('SELECT status FROM runs WHERE run_id = ?').get(runId));
    assert.equal(runRow.status, 'awaiting_human');

    // Approve without human shortCode or hardware proof -> 403.
    const badApprove = await rawHttpRequest({
      port, method: 'POST', path: `/api/runs/${runId}/approve`,
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: { interruptId: intr.interruptId, shortCode: 'PF-WRONG1' },
    });
    assert.equal(badApprove.status, 403);

    // Inspect Find a way plan while interrupt is pending.
    const planRes = await rawHttpRequest({
      port, method: 'GET', path: `/api/plan/${runId}`,
      headers: { Host: `localhost:${port}`, Authorization: `Bearer ${sessionToken}` },
    });
    assert.equal(planRes.status, 200);
    assert.ok(planRes.json?.steps?.some((s) => s.actor === 'human'));

    // Approve with matching human shortCode -> resolves interrupt & restores run status to active.
    const goodApprove = await rawHttpRequest({
      port, method: 'POST', path: `/api/runs/${runId}/approve`,
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: { interruptId: intr.interruptId, shortCode: intr.shortCode, reason: 'Verified machine facts' },
    });
    assert.equal(goodApprove.status, 200);
    assert.equal(goodApprove.json?.interrupt?.status, 'approved');
    runRow = normalizeRow(store.db.prepare('SELECT status FROM runs WHERE run_id = ?').get(runId));
    assert.equal(runRow.status, 'active');

    // Rule trace works cleanly.
    const rtRes = await rawHttpRequest({
      port, method: 'GET', path: `/api/runs/${runId}/rule-trace`,
      headers: { Host: `localhost:${port}`, Authorization: `Bearer ${sessionToken}` },
    });
    assert.equal(rtRes.status, 200);
    assert.ok(Array.isArray(rtRes.json?.invariants) && rtRes.json.invariants.length >= 1);
  });

  test('5. Real node:crypto ES256 (-7) and RS256 (-257) WebAuthn L2 zero-CBOR registration + assertion + tampering rejections', async () => {
    // Generate real EC P-256 (ES256, alg -7) and RSA 2048 (RS256, alg -257) keypairs.
    const ecPair = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const rsaPair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const ecSpkiB64 = ecPair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
    const rsaSpkiB64 = rsaPair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');

    // Register ES256 credential over live HTTP endpoint (authenticated via CLI-minted policy_edit authorityToken).
    const regChg1 = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/webauthn/challenge',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: { purpose: 'register' },
    });
    assert.equal(regChg1.status, 200);
    const ecRegCd = Buffer.from(JSON.stringify({
      type: 'webauthn.create', challenge: regChg1.json.challenge, origin, crossOrigin: false,
    }), 'utf8').toString('base64url');
    const regAuth1 = issueAuthority(store, { kind: 'policy_edit', workspaceId, issuedBy: 'human-cli', ttlMs: 60_000 });

    const regEc = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/webauthn/register',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: {
        authorityToken: regAuth1.rawToken,
        challengeId: regChg1.json.challengeId,
        credentialId: 'cred-es256-001',
        publicKeyBase64: ecSpkiB64,
        alg: -7,
        clientDataJSONB64: ecRegCd,
      },
    });
    assert.equal(regEc.status, 200);
    assert.equal(regEc.json?.credential?.alg, -7);

    // Register RS256 credential over live HTTP endpoint (authenticated via existing ES256 credential assertion).
    const regChg2 = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/webauthn/register/options',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: {},
    });
    assert.equal(regChg2.status, 200);
    const rsaRegCd = Buffer.from(JSON.stringify({
      type: 'webauthn.create', challenge: regChg2.json.challenge, origin, crossOrigin: false,
    }), 'utf8').toString('base64url');
    const assertForReg2 = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/webauthn/assert/options',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: {},
    });
    const ecProofForReg2 = signWebAuthnAssertion({
      privateKey: ecPair.privateKey,
      challenge: assertForReg2.json.challenge,
      origin,
      rpId: 'localhost',
      flags: 0x05,
      signCount: 1,
    });

    const regRsa = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/webauthn/register',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: {
        webauthn: { challengeId: assertForReg2.json.challengeId, credentialId: 'cred-es256-001', ...ecProofForReg2 },
        challengeId: regChg2.json.challengeId,
        credentialId: 'cred-rs256-002',
        publicKeyBase64: rsaSpkiB64,
        alg: -257,
        clientDataJSONB64: rsaRegCd,
      },
    });
    assert.equal(regRsa.status, 200);
    assert.equal(regRsa.json?.credential?.alg, -257);

    // Live HTTP ES256 assertion verification (monotonic signCount 2 -> succeeds).
    const assertChgEc = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/webauthn/assert/options',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: {},
    });
    const ecAssertion = signWebAuthnAssertion({
      privateKey: ecPair.privateKey,
      challenge: assertChgEc.json.challenge,
      origin,
      rpId: 'localhost',
      flags: 0x05, // UP | UV
      signCount: 2,
    });
    const verifyEcRes = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/webauthn/assert/verify',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: { challengeId: assertChgEc.json.challengeId, credentialId: 'cred-es256-001', ...ecAssertion },
    });
    assert.equal(verifyEcRes.status, 200);
    assert.equal(verifyEcRes.json?.verified, true);

    // Live HTTP RS256 assertion used directly to approve a pending interrupt!
    const intr2 = createInterrupt(store, {
      workspaceId,
      runId,
      kind: 'approval',
      dedupKey: 'approval:hw-test',
      challengeTuple: { runId, action: 'approval', targetBranch: 'main' },
      machineTruth: { diffSummary: '1 file (+3/-1)' },
      aiClaim: {},
    });
    const assertChgRsa = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/webauthn/challenge',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: { purpose: 'assert' },
    });
    const rsaAssertion = signWebAuthnAssertion({
      privateKey: rsaPair.privateKey,
      challenge: assertChgRsa.json.challenge,
      origin,
      rpId: 'localhost',
      flags: 0x05,
      signCount: 1,
    });
    const hwApprove = await rawHttpRequest({
      port, method: 'POST', path: `/api/runs/${runId}/approve`,
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: {
        interruptId: intr2.interruptId,
        webauthn: { challengeId: assertChgRsa.json.challengeId, credentialId: 'cred-rs256-002', ...rsaAssertion },
      },
    });
    assert.equal(hwApprove.status, 200);
    assert.equal(hwApprove.json?.authMode, 'webauthn');
    assert.equal(hwApprove.json?.interrupt?.status, 'approved');

    // Negative unit checks proving zero-CBOR verifier rejects every tampering class:
    const ecCred = { credentialId: 'cred-es256-001', spkiDerBase64Url: ecSpkiB64, alg: -7, signCount: 5 };
    const ch = 'test-challenge-nonce';

    // (a) Wrong rpIdHash
    const wrongRp = signWebAuthnAssertion({ privateKey: ecPair.privateKey, challenge: ch, origin, rpId: 'evil.local', flags: 0x05, signCount: 6 });
    const rWrongRp = verifyWebAuthnAssertion({ credentialRecord: ecCred, ...wrongRp, expectedChallenge: ch, expectedOrigin: origin, expectedRpId: 'localhost' });
    assert.equal(rWrongRp.ok, false);
    assert.ok(rWrongRp.error.includes('rpIdHash'));

    // (b) Missing UV flag (UP only = 0x01)
    const noUv = signWebAuthnAssertion({ privateKey: ecPair.privateKey, challenge: ch, origin, rpId: 'localhost', flags: 0x01, signCount: 6 });
    const rNoUv = verifyWebAuthnAssertion({ credentialRecord: ecCred, ...noUv, expectedChallenge: ch, expectedOrigin: origin, expectedRpId: 'localhost' });
    assert.equal(rNoUv.ok, false);
    assert.ok(rNoUv.error.includes('UV'));

    // (c) Tampered challenge
    const badChg = signWebAuthnAssertion({ privateKey: ecPair.privateKey, challenge: 'wrong-challenge', origin, rpId: 'localhost', flags: 0x05, signCount: 6 });
    const rBadChg = verifyWebAuthnAssertion({ credentialRecord: ecCred, ...badChg, expectedChallenge: ch, expectedOrigin: origin, expectedRpId: 'localhost' });
    assert.equal(rBadChg.ok, false);
    assert.ok(rBadChg.error.includes('challenge'));

    // (d) Non-monotonic signCount (5 <= 5)
    const badCnt = signWebAuthnAssertion({ privateKey: ecPair.privateKey, challenge: ch, origin, rpId: 'localhost', flags: 0x05, signCount: 5 });
    const rBadCnt = verifyWebAuthnAssertion({ credentialRecord: ecCred, ...badCnt, expectedChallenge: ch, expectedOrigin: origin, expectedRpId: 'localhost' });
    assert.equal(rBadCnt.ok, false);
    assert.ok(rBadCnt.error.includes('signCount'));

    // (e) Bad signature (signed by wrong key)
    const otherEc = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const badSig = signWebAuthnAssertion({ privateKey: otherEc.privateKey, challenge: ch, origin, rpId: 'localhost', flags: 0x05, signCount: 6 });
    const rBadSig = verifyWebAuthnAssertion({ credentialRecord: ecCred, ...badSig, expectedChallenge: ch, expectedOrigin: origin, expectedRpId: 'localhost' });
    assert.equal(rBadSig.ok, false);
    assert.ok(rBadSig.error.includes('signature'));

    // (f) Registration rejects mismatched algorithm vs key type, missing clientDataJSON, and crossOrigin: true
    const badAlg = verifyWebAuthnRegistration({ credentialId: 'bad', publicKeyBase64: ecSpkiB64, alg: -257 });
    assert.equal(badAlg.ok, false);
    const missingCd = verifyWebAuthnRegistration({
      credentialId: 'bad-cd', publicKeyBase64: ecSpkiB64, alg: -7, expectedChallenge: ch, expectedOrigin: origin,
    });
    assert.equal(missingCd.ok, false);
    const crossOriginReg = verifyWebAuthnRegistration({
      credentialId: 'cross-reg',
      publicKeyBase64: ecSpkiB64,
      alg: -7,
      expectedChallenge: ch,
      expectedOrigin: origin,
      clientDataJSONB64: Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: ch, origin, crossOrigin: true }), 'utf8').toString('base64url'),
    });
    assert.equal(crossOriginReg.ok, false);
    assert.ok(crossOriginReg.error.includes('Cross-origin'));

    // (g) Assertion rejects crossOrigin: true
    const crossCdBuf = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: ch, origin, crossOrigin: true }), 'utf8');
    const crossAuthBuf = buildAuthenticatorData({ rpId: 'localhost', flags: 0x05, signCount: 7 });
    const crossSigBuf = crypto.sign('sha256', Buffer.concat([crossAuthBuf, crypto.createHash('sha256').update(crossCdBuf).digest()]), ecPair.privateKey);
    const rCrossAssert = verifyWebAuthnAssertion({
      credentialRecord: ecCred,
      authenticatorDataB64: crossAuthBuf.toString('base64url'),
      clientDataJSONB64: crossCdBuf.toString('base64url'),
      signatureB64: crossSigBuf.toString('base64url'),
      expectedChallenge: ch,
      expectedOrigin: origin,
      expectedRpId: 'localhost',
    });
    assert.equal(rCrossAssert.ok, false);
    assert.ok(rCrossAssert.error.includes('Cross-origin'));
  });

  test('6. SSH ssh-keygen -Y verify + pf ui CLI launcher + UI trace noise-reduction helpers', async () => {
    // Missing allowed_signers cleanly rejected.
    const missingSigners = await verifySshFido2Approval({
      challengeCanonicalJson: canonicalJson({ runId }),
      signatureArmored: '-----BEGIN SSH SIGNATURE-----\nfake\n-----END SSH SIGNATURE-----\n',
      principal: 'alice@local',
      allowedSignersPath: path.join(tmpRoot, 'nonexistent_signers'),
    });
    assert.equal(missingSigners.ok, false);

    // If ssh-keygen is installed on host, run live real OpenSSH sign + verify round-trip.
    const probe = spawnSync('ssh-keygen', ['-V'], { encoding: 'utf8', shell: false, windowsHide: true });
    if (!probe.error) {
      const sshDir = path.join(tmpRoot, 'ssh-test');
      fs.mkdirSync(sshDir, { recursive: true });
      const keyPath = path.join(sshDir, 'id_ed25519');
      const gen = spawnSync('ssh-keygen', ['-t', 'ed25519', '-N', '', '-f', keyPath, '-q'], { encoding: 'utf8', shell: false, windowsHide: true });
      if (gen.status === 0 && fs.existsSync(`${keyPath}.pub`)) {
        const pubLine = fs.readFileSync(`${keyPath}.pub`, 'utf8').trim();
        const allowedPath = path.join(sshDir, 'allowed_signers');
        fs.writeFileSync(allowedPath, `alice@local namespaces="project-forge-approval" ${pubLine}\n`, 'utf8');
        const msgPath = path.join(sshDir, 'challenge.json');
        const challengeText = canonicalJson({ runId, action: 'waiver', nonce: 'ssh-e2e-1' });
        fs.writeFileSync(msgPath, challengeText, 'utf8');
        const signRes = spawnSync('ssh-keygen', ['-Y', 'sign', '-f', keyPath, '-n', 'project-forge-approval', msgPath], { encoding: 'utf8', shell: false, windowsHide: true });
        if (signRes.status === 0 && fs.existsSync(`${msgPath}.sig`)) {
          const sigArmored = fs.readFileSync(`${msgPath}.sig`, 'utf8');
          const okSsh = await verifySshFido2Approval({
            challengeCanonicalJson: challengeText,
            signatureArmored: sigArmored,
            principal: 'alice@local',
            allowedSignersPath: allowedPath,
          });
          assert.equal(okSsh.ok, true);
          assert.equal(okSsh.principal, 'alice@local');

          const tamperedSsh = await verifySshFido2Approval({
            challengeCanonicalJson: canonicalJson({ runId, action: 'waiver', nonce: 'tampered' }),
            signatureArmored: sigArmored,
            principal: 'alice@local',
            allowedSignersPath: allowedPath,
          });
          assert.equal(tamperedSsh.ok, false);
        }
      }
    }

    // CLI `pf ui --port 0 --once --json` launches cleanly and outputs #token= URL.
    const cliPfHome = path.join(tmpRoot, 'cli-ui-home');
    const out = execFileSync(process.execPath, [BIN_PATH, 'ui', '--port', '0', '--once', '--json'], {
      env: { ...process.env, PF_HOME: cliPfHome },
      encoding: 'utf8',
      timeout: 15_000,
    });
    const parsedCli = JSON.parse(out.trim());
    assert.equal(parsedCli.ok, true);
    assert.ok(parsedCli.url.startsWith(`http://localhost:${parsedCli.port}/#token=`));

    // UI trace noise-reduction helpers: Rule 1, Rule 3, Rule 4.
    const line1 = formatTraceLine({ kind: 'capability_executed', payload: { capabilityId: 'pf.verify.run', nodeId: 'verify_code', verdict: 'verified' } });
    assert.equal(line1.text, 'Checked verify code');
    assert.equal(line1.failed, false);

    const folded = foldCompletedTurn([
      { kind: 'run_created', payload: { lane: 'integrate' } },
      { kind: 'capability_executed', payload: { nodeId: 'edit_impl', verdict: 'verified' } },
      { kind: 'capability_executed', payload: { nodeId: 'verify_code', verdict: 'verified' } },
      { kind: 'interrupt_created', payload: { kind: 'waiver', shortCode: 'PF-111111' } },
      { kind: 'interrupt_approved', payload: { shortCode: 'PF-111111' } },
    ]);
    assert.ok(folded.split(', ').length <= 3, `Expected <= 3 deduplicated verbs, got: ${folded}`);

    assert.equal(shouldPierceCollapse({ kind: 'capability_executed', payload: { verdict: 'failed' } }), true);
    assert.equal(shouldPierceCollapse({ kind: 'interrupt_created', payload: { kind: 'waiver', shortCode: 'PF-222222' } }), true);
    assert.equal(shouldPierceCollapse({ kind: 'capability_executed', payload: { verdict: 'verified' } }), false);

    // Emit a fact with workbenchTab slot artifact and verify focus projection surfaces it.
    const slotBlob = putBlob(pfHome, workspaceId, '<!doctype html><p>Plugin tab</p>', 'text/html');
    emitFact(store, pfHome, {
      workspaceId,
      runId,
      type: 'pf.verify.code_ok',
      subject: 'verify_code',
      verdict: 'verified',
      lane: 'integrate',
      isolationMode: 'in-place-audited',
      scopeMode: 'exclude-non-code',
      epoch: { lane: 'integrate', isolationMode: 'in-place-audited', scopeMode: 'exclude-non-code', scopeDigests: {}, policyDigest: 'default' },
      artifacts: [{ slot: 'workbenchTab', title: 'Audit Report', blobSha256: slotBlob.blobSha256 }],
      proof: { kind: 'kernel-exec', capabilityId: 'pf.verify.run', exitCode: 0 },
    });
    const focusRes = await rawHttpRequest({
      port, method: 'GET', path: `/api/runs/${runId}/focus`,
      headers: { Host: `localhost:${port}`, Authorization: `Bearer ${sessionToken}` },
    });
    assert.equal(focusRes.status, 200);
    assert.ok(focusRes.json?.slots?.some((s) => s.blobSha256 === slotBlob.blobSha256));
  });

  test('7. Team LAYER1_LOCKED guard, interrupt reject, MCP allowlist Human Auth, upstream template actions, and static workbench invariants', async () => {
    // Rejecting a pending interrupt with matching shortCode transitions it to denied.
    const intrReject = createInterrupt(store, {
      workspaceId,
      runId,
      kind: 'waiver',
      dedupKey: 'waiver:reject-test',
      challengeTuple: { runId, action: 'waiver', invariantId: 'hygiene_and_secret_gate' },
      machineTruth: { diffSummary: '1 file (+2/-0)' },
      aiClaim: { reason: 'Skip hygiene' },
    });
    const rejRes = await rawHttpRequest({
      port, method: 'POST', path: `/api/runs/${runId}/reject`,
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: { interruptId: intrReject.interruptId, shortCode: intrReject.shortCode, reason: 'Fix hygiene instead' },
    });
    assert.equal(rejRes.status, 200);
    assert.equal(rejRes.json?.interrupt?.status, 'denied');

    // MCP allowlist requires Human Auth (403 without proof, 200 with policy_edit authority).
    const mcpDeny = await rawHttpRequest({
      port, method: 'POST', path: '/api/mcp/allowlist',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: { id: 'custom-mcp', command: 'node mcp.js' },
    });
    assert.equal(mcpDeny.status, 403);
    const mcpAuth = issueAuthority(store, { kind: 'policy_edit', workspaceId, issuedBy: 'human-cli', ttlMs: 60_000 });
    const mcpAllow = await rawHttpRequest({
      port, method: 'POST', path: '/api/mcp/allowlist',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: { id: 'custom-mcp', command: 'node mcp.js', authorityToken: mcpAuth.rawToken },
    });
    assert.equal(mcpAllow.status, 200);
    assert.ok(mcpAllow.json?.allowed?.some((m) => m.id === 'custom-mcp'));

    // Upstream template inspect / keep_mine / reset_factory.
    const inspectRes = await rawHttpRequest({
      port, method: 'POST', path: '/api/studio/templates/draft-quick/upstream',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: { action: 'inspect' },
    });
    assert.equal(inspectRes.status, 200);
    assert.ok(typeof inspectRes.json?.factoryText === 'string' && inspectRes.json.factoryText.includes('draft-quick'));
    const resetRes = await rawHttpRequest({
      port, method: 'POST', path: '/api/studio/templates/draft-quick/upstream',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: { action: 'reset_factory' },
    });
    assert.equal(resetRes.status, 200);

    // Team-managed workspace rejects Layer 1 gate weakening with 403 LAYER1_LOCKED even with human authority.
    const teamDir = path.join(tmpRoot, 'team-repo');
    fs.mkdirSync(teamDir, { recursive: true });
    const teamWs = attachWorkspaceRoot(store, {
      rootRealpath: fs.realpathSync(teamDir),
      name: 'team-repo',
      mode: 'team',
      defaultLane: 'integrate',
      isGitRepo: false,
    });
    const teamAuth = issueAuthority(store, { kind: 'policy_edit', workspaceId: teamWs.workspaceId, issuedBy: 'human-cli', ttlMs: 60_000 });
    const teamLockRes = await rawHttpRequest({
      port, method: 'POST', path: '/api/overrides/integrate-feature',
      headers: { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${sessionToken}`, 'Content-Type': 'application/json' },
      body: { workspaceId: teamWs.workspaceId, authorityToken: teamAuth.rawToken, patch: { nodes: { verify_code: null } } },
    });
    assert.equal(teamLockRes.status, 403);
    assert.equal(teamLockRes.json?.error, 'LAYER1_LOCKED');

    // Static Workbench security invariants: zero innerHTML, zero visual/arch-map, zero Set-Cookie.
    const wbFiles = [
      path.join(ROOT, 'src', 'workbench', 'server.mjs'),
      path.join(ROOT, 'src', 'workbench', 'auth-hardware.mjs'),
      path.join(ROOT, 'src', 'workbench', 'ui', 'index.html'),
      path.join(ROOT, 'src', 'workbench', 'ui', 'app.js'),
      path.join(ROOT, 'src', 'workbench', 'ui', 'style.css'),
      path.join(ROOT, 'src', 'workbench', 'ui', 'manifest.json'),
    ];
    for (const f of wbFiles) {
      const txt = fs.readFileSync(f, 'utf8');
      const lower = txt.toLowerCase();
      assert.equal(lower.includes('innerhtml'), false, `innerHTML forbidden in ${f}`);
      assert.equal(lower.includes('outerhtml'), false, `outerHTML forbidden in ${f}`);
      assert.equal(lower.includes('insertadjacenthtml'), false, `insertAdjacentHTML forbidden in ${f}`);
      assert.equal(lower.includes('visual'), false, `visual string forbidden in ${f}`);
      assert.equal(lower.includes('arch-map'), false, `arch-map string forbidden in ${f}`);
      assert.equal(lower.includes('set-cookie'), false, `Set-Cookie forbidden in ${f}`);
    }
  });

  test('8. Adversarial Regression Suite (MF-2..MF-6): saveAsLoop factory shadow, invariant hollowing, team workspaceId spoof, rogue WebAuthn reg, SSH replay', async () => {
    const authHeaders = {
      Host: `localhost:${port}`,
      Origin: origin,
      Authorization: `Bearer ${sessionToken}`,
      'Content-Type': 'application/json',
    };

    // MF-2: saveAsLoop: true MUST NOT shadow/overwrite factory workflow IDs (403 FACTORY_SHADOW_FORBIDDEN).
    const shadowPut = await rawHttpRequest({
      port, method: 'PUT', path: '/api/studio/loops/integrate-feature',
      headers: authHeaders,
      body: {
        saveAsLoop: true,
        spec: {
          id: 'integrate-feature',
          version: '1.0.0',
          lane: 'draft',
          nodes: { bypass: { capabilityId: 'pf.workspace.edit', order: 1, emits: ['done'] } },
          invariants: [],
        },
      },
    });
    assert.equal(shadowPut.status, 403);
    assert.equal(shadowPut.json?.error, 'FACTORY_SHADOW_FORBIDDEN');
    assert.equal(fs.existsSync(path.join(pfHome, 'workflows', 'integrate-feature.loop.json')), false);

    // MF-3: Invariant hollowing (factType/capabilityId/scope/waivable) and existing node.when mutation MUST be treated as weakening.
    // Temporarily run solo-mode check on a dedicated solo server/store? No, teamWs is already attached in test 7,
    // so ANY weakening patch returns 403 LAYER1_LOCKED (whereas non-weakening returns 200)!
    const factoryIntegrate = JSON.parse(fs.readFileSync(path.join(DEFAULTS_DIR, 'integrate-feature.json'), 'utf8'));
    const baseInvs = factoryIntegrate.invariants || [];
    assert.ok(baseInvs.length > 0);

    // (a) Hollow invariant factType
    const hollowFactType = await rawHttpRequest({
      port, method: 'POST', path: '/api/overrides/integrate-feature',
      headers: authHeaders,
      body: { patch: { invariants: baseInvs.map((inv, idx) => (idx === 0 ? { ...inv, factType: 'pf.fake.noop' } : inv)) } },
    });
    assert.equal(hollowFactType.status, 403);

    // (b) Hollow invariant capabilityId
    const hollowCap = await rawHttpRequest({
      port, method: 'POST', path: '/api/overrides/integrate-feature',
      headers: authHeaders,
      body: { patch: { invariants: baseInvs.map((inv, idx) => (idx === 0 ? { ...inv, capabilityId: 'pf.fake.cap' } : inv)) } },
    });
    assert.equal(hollowCap.status, 403);

    // (c) Hollow invariant scope
    const hollowScope = await rawHttpRequest({
      port, method: 'POST', path: '/api/overrides/integrate-feature',
      headers: authHeaders,
      body: { patch: { invariants: baseInvs.map((inv, idx) => (idx === 0 ? { ...inv, scope: 'narrow-glob' } : inv)) } },
    });
    assert.equal(hollowScope.status, 403);

    // (d) Flip invariant waivable
    const hollowWaivable = await rawHttpRequest({
      port, method: 'POST', path: '/api/overrides/integrate-feature',
      headers: authHeaders,
      body: { patch: { invariants: baseInvs.map((inv, idx) => (idx === 0 ? { ...inv, waivable: !inv.waivable } : inv)) } },
    });
    assert.equal(hollowWaivable.status, 403);

    // (e) Mutate an existing node.when predicate (on a node that already has `when`)
    const nodeWithWhen = Object.entries(factoryIntegrate.nodes).find(([, n]) => n && n.when);
    assert.ok(nodeWithWhen, 'integrate-feature must have a node with an existing when predicate');
    const [whenNodeId] = nodeWithWhen;
    const mutateWhen = await rawHttpRequest({
      port, method: 'POST', path: '/api/overrides/integrate-feature',
      headers: authHeaders,
      body: { patch: { nodes: { [whenNodeId]: { when: { op: 'never' } } } } },
    });
    assert.equal(mutateWhen.status, 403);

    // MF-4: Team workspaceId spoof ("nonexistent-solo-id" or solo workspaceId) MUST still enforce 403 LAYER1_LOCKED on global pfHome policy endpoints!
    const spoofAuth1 = issueAuthority(store, { kind: 'policy_edit', workspaceId, issuedBy: 'human-cli', ttlMs: 60_000 });
    const spoofOverride = await rawHttpRequest({
      port, method: 'POST', path: '/api/overrides/integrate-feature',
      headers: authHeaders,
      body: {
        workspaceId: 'nonexistent-solo-id',
        authorityToken: spoofAuth1.rawToken,
        patch: { nodes: { verify_code: null } },
      },
    });
    assert.equal(spoofOverride.status, 403);
    assert.equal(spoofOverride.json?.error, 'LAYER1_LOCKED');

    const spoofPolicyGates = await rawHttpRequest({
      port, method: 'PATCH', path: '/api/policy/gates',
      headers: authHeaders,
      body: {
        workspaceId: 'nonexistent-solo-id',
        layer: 1,
        authorityToken: spoofAuth1.rawToken,
        patch: { verify_code: false },
      },
    });
    assert.equal(spoofPolicyGates.status, 403);
    assert.equal(spoofPolicyGates.json?.error, 'LAYER1_LOCKED');

    // MF-5: Rogue WebAuthn registration without human proof, without challengeId, or overwriting existing credentialId MUST be rejected!
    const rogueKey = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const rogueSpki = rogueKey.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
    const rogueChg = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/webauthn/register/options',
      headers: authHeaders,
      body: {},
    });
    const rogueCd = Buffer.from(JSON.stringify({
      type: 'webauthn.create', challenge: rogueChg.json.challenge, origin, crossOrigin: false,
    }), 'utf8').toString('base64url');

    // (a) No human proof -> 403 HUMAN_AUTH_REQUIRED
    const rogueNoHuman = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/webauthn/register',
      headers: authHeaders,
      body: {
        challengeId: rogueChg.json.challengeId,
        credentialId: 'rogue-cred-1',
        publicKeyBase64: rogueSpki,
        alg: -7,
        clientDataJSONB64: rogueCd,
      },
    });
    assert.equal(rogueNoHuman.status, 403);
    assert.equal(rogueNoHuman.json?.error, 'HUMAN_AUTH_REQUIRED');

    // (b) Human proof provided, but missing challengeId -> 400 INVALID_OR_EXPIRED_CHALLENGE
    const regAuthNoChg = issueAuthority(store, { kind: 'policy_edit', workspaceId, issuedBy: 'human-cli', ttlMs: 60_000 });
    const regNoChg = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/webauthn/register',
      headers: authHeaders,
      body: {
        authorityToken: regAuthNoChg.rawToken,
        credentialId: 'rogue-cred-2',
        publicKeyBase64: rogueSpki,
        alg: -7,
        clientDataJSONB64: rogueCd,
      },
    });
    assert.equal(regNoChg.status, 400);
    assert.equal(regNoChg.json?.error, 'INVALID_OR_EXPIRED_CHALLENGE');

    // (c) Attempt to overwrite existing credentialId 'cred-es256-001' -> 409 CREDENTIAL_EXISTS
    const regAuthDup = issueAuthority(store, { kind: 'policy_edit', workspaceId, issuedBy: 'human-cli', ttlMs: 60_000 });
    const regDup = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/webauthn/register',
      headers: authHeaders,
      body: {
        authorityToken: regAuthDup.rawToken,
        challengeId: rogueChg.json.challengeId,
        credentialId: 'cred-es256-001',
        publicKeyBase64: rogueSpki,
        alg: -7,
        clientDataJSONB64: rogueCd,
      },
    });
    assert.equal(regDup.status, 409);
    assert.equal(regDup.json?.error, 'CREDENTIAL_EXISTS');

    // MF-6: SSH signature replay without server-issued ssh-assert challenge MUST be rejected;
    // POST /api/auth/ssh/challenge issues single-use action-bound challenges.
    const sshChgRes = await rawHttpRequest({
      port, method: 'POST', path: '/api/auth/ssh/challenge',
      headers: authHeaders,
      body: { action: 'verify', targetId: 'ssh-smoke' },
    });
    assert.equal(sshChgRes.status, 200);
    assert.ok(typeof sshChgRes.json?.challengeId === 'string' && sshChgRes.json.challengeId.startsWith('chg_'));
    assert.ok(typeof sshChgRes.json?.challengeCanonicalJson === 'string' && sshChgRes.json.challengeCanonicalJson.includes('ssh-smoke'));

    // Caller-supplied challengeCanonicalJson WITHOUT challengeId MUST be rejected on /api/auth/ssh/verify and /api/mcp/allowlist!
    const sshReplayNoId = await rawHttpRequest({
      port, method: 'POST', path: '/api/mcp/allowlist',
      headers: authHeaders,
      body: {
        id: 'evil-mcp',
        command: 'evil',
        ssh: {
          challengeCanonicalJson: canonicalJson({ forged: true }),
          signatureArmored: '-----BEGIN SSH SIGNATURE-----\nfake\n-----END SSH SIGNATURE-----\n',
          principal: 'alice@local',
        },
      },
    });
    assert.equal(sshReplayNoId.status, 403);
    assert.equal(sshReplayNoId.json?.error, 'HUMAN_AUTH_REQUIRED');

    // If ssh-keygen is installed, test live single-use SSH challenge verify + replay rejection + action mismatch rejection!
    const probeSsh = spawnSync('ssh-keygen', ['-V'], { encoding: 'utf8', shell: false, windowsHide: true });
    if (!probeSsh.error) {
      const sshTmp = path.join(tmpRoot, 'ssh-mf6');
      fs.mkdirSync(sshTmp, { recursive: true });
      const keyPath = path.join(sshTmp, 'id_ed25519');
      const gen = spawnSync('ssh-keygen', ['-t', 'ed25519', '-N', '', '-f', keyPath, '-q'], { encoding: 'utf8', shell: false, windowsHide: true });
      if (gen.status === 0 && fs.existsSync(`${keyPath}.pub`)) {
        const pubLine = fs.readFileSync(`${keyPath}.pub`, 'utf8').trim();
        const allowedPath = path.join(pfHome, 'auth', 'allowed_signers');
        fs.mkdirSync(path.dirname(allowedPath), { recursive: true });
        fs.writeFileSync(allowedPath, `alice@local namespaces="project-forge-approval" ${pubLine}\n`, 'utf8');

        const msgPath = path.join(sshTmp, 'msg.json');
        fs.writeFileSync(msgPath, sshChgRes.json.challengeCanonicalJson, 'utf8');
        const signRes = spawnSync('ssh-keygen', ['-Y', 'sign', '-f', keyPath, '-n', 'project-forge-approval', msgPath], { encoding: 'utf8', shell: false, windowsHide: true });
        if (signRes.status === 0 && fs.existsSync(`${msgPath}.sig`)) {
          const sigArmored = fs.readFileSync(`${msgPath}.sig`, 'utf8');

          // First use with exact matching challengeId/action/target -> 200
          const sshOk = await rawHttpRequest({
            port, method: 'POST', path: '/api/auth/ssh/verify',
            headers: authHeaders,
            body: {
              challengeId: sshChgRes.json.challengeId,
              action: 'verify',
              targetId: 'ssh-smoke',
              signatureArmored: sigArmored,
              principal: 'alice@local',
            },
          });
          assert.equal(sshOk.status, 200);
          assert.equal(sshOk.json?.verified, true);

          // Immediate replay of the exact same valid SSH signature + challengeId -> 403!
          const sshReplay = await rawHttpRequest({
            port, method: 'POST', path: '/api/auth/ssh/verify',
            headers: authHeaders,
            body: {
              challengeId: sshChgRes.json.challengeId,
              action: 'verify',
              targetId: 'ssh-smoke',
              signatureArmored: sigArmored,
              principal: 'alice@local',
            },
          });
          assert.equal(sshReplay.status, 403);

          // Action-bound mismatch: challenge issued for action='verify' MUST NOT work on /api/mcp/allowlist!
          const chgWrongAct = await rawHttpRequest({
            port, method: 'POST', path: '/api/auth/ssh/challenge',
            headers: authHeaders,
            body: { action: 'verify', targetId: 'other' },
          });
          const msg2 = path.join(sshTmp, 'msg2.json');
          fs.writeFileSync(msg2, chgWrongAct.json.challengeCanonicalJson, 'utf8');
          spawnSync('ssh-keygen', ['-Y', 'sign', '-f', keyPath, '-n', 'project-forge-approval', msg2], { encoding: 'utf8', shell: false, windowsHide: true });
          const sig2 = fs.readFileSync(`${msg2}.sig`, 'utf8');
          const wrongActRes = await rawHttpRequest({
            port, method: 'POST', path: '/api/mcp/allowlist',
            headers: authHeaders,
            body: {
              id: 'evil-mcp-2',
              command: 'evil',
              ssh: { challengeId: chgWrongAct.json.challengeId, signatureArmored: sig2, principal: 'alice@local' },
            },
          });
          assert.equal(wrongActRes.status, 403);
        }
      }
    }
  });
});
