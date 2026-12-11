// Local Workbench authentication, per-user deterministic port, bootstrap token minting,
// Bearer session validation, local unlock codes, and WebAuthn/SSH hardware proof checks.

import crypto from 'node:crypto';
import { isPlainObj, parseJson, safeUsername, sha256Hex } from '../kernel/primitives.mjs';
import { canonicalJson, normalizeRow, withImmediateTx } from '../kernel/store.mjs';
import { issueAuthority, verifyAuthorityToken } from '../kernel/policy.mjs';
import {
  createWebAuthnRegistrationOptions, getAllowedSignersPath, loadWebAuthnCredentials,
  probeHardwareAuthStatus, saveWebAuthnCredential, updateWebAuthnSignCount,
  verifySshFido2Approval, verifyWebAuthnAssertion, verifyWebAuthnRegistration,
} from './auth-hardware.mjs';

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const BOOTSTRAP_TTL_MS = 60 * 1000;
const CHALLENGE_TTL_MS = 120 * 1000;

export function computePerUserPort(osIdentityString) {
  const id = typeof osIdentityString === 'string' && osIdentityString.length > 0 ? osIdentityString : safeUsername();
  return 4810 + (crypto.createHash('sha256').update(id, 'utf8').digest().readUInt32BE(0) % 1000);
}

export function mintBootstrapToken(store) {
  const unlockCode = `PF-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const issued = issueAuthority(store, { kind: 'session', workspaceId: null, ttlMs: BOOTSTRAP_TTL_MS, issuedBy: 'pf-ui', scope: { tokenType: 'bootstrap', unlockCode } });
  return { bootstrapToken: issued.rawToken, unlockCode, authorityId: issued.authorityId, nonce: issued.nonce, expiresAt: issued.expiresAt };
}

function extractBearer(req) {
  const raw = req.headers.authorization;
  if (typeof raw !== 'string' || !raw.startsWith('Bearer ')) return null;
  const tok = raw.slice(7).trim();
  return tok.length > 0 ? tok : null;
}

export function createAuthSessionManager({ store, pfHome, expectedOrigin, sendJson, readJsonBody }) {
  const activeChallenges = new Map();
  const localUnlockHashes = new Map();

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

  async function verifyHumanAuthProof(body, context = {}, computeChallengeHash = null) {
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
      if (body.challengeHash && typeof computeChallengeHash === 'function' && body.challengeHash !== computeChallengeHash(context.interrupt.challengeTuple)) {
        return { ok: false, error: 'Challenge tuple hash mismatch' };
      }
      return { ok: true, mode: 'shortCode', actor: typeof body.actor === 'string' && body.actor.trim() ? body.actor.trim() : 'human-workbench' };
    }
    return { ok: false, error: 'Human authentication proof required' };
  }

  async function handleExchange(req, res) {
    let body;
    try { body = await readJsonBody(req); } catch (e) { return sendJson(res, e.statusCode || 400, { error: e.message }); }
    const rawToken = typeof body.token === 'string' ? body.token.trim() : '';
    if (!rawToken) return sendJson(res, 401, { error: 'INVALID_BOOTSTRAP_TOKEN' });
    const exchanged = withImmediateTx(store, () => {
      const row = normalizeRow(store.db.prepare('SELECT authority_id, kind, scope_json, consumed_at, revoked_at, expires_at FROM authorities WHERE token_hash = ?').get(sha256Hex(rawToken)));
      if (!row || row.kind !== 'session' || row.revoked_at !== null || row.consumed_at !== null || Date.parse(String(row.expires_at)) <= Date.now()) return null;
      const scope = parseJson(row.scope_json, {});
      if (scope.tokenType !== 'bootstrap') return null;
      if (Number(store.db.prepare('UPDATE authorities SET consumed_at = ? WHERE authority_id = ? AND consumed_at IS NULL').run(new Date().toISOString(), row.authority_id).changes) !== 1) return null;
      const issued = issueAuthority(store, { kind: 'session', workspaceId: null, ttlMs: SESSION_TTL_MS, issuedBy: 'workbench-session', scope: { tokenType: 'bearer' } });
      return { ...issued, unlockCode: scope.unlockCode || null };
    });
    if (!exchanged) return sendJson(res, 401, { error: 'INVALID_OR_REPLAYED_TOKEN' });
    if (exchanged.unlockCode) localUnlockHashes.set(sha256Hex(exchanged.unlockCode), Date.now() + SESSION_TTL_MS);
    return sendJson(res, 200, { sessionToken: exchanged.rawToken, expiresAt: exchanged.expiresAt, unlockCode: exchanged.unlockCode, hardwareStatus: probeHardwareAuthStatus(pfHome) });
  }

  async function handleAuthRoutes(method, pathname, body, res) {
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
    if (method === 'POST' && (pathname === '/api/auth/webauthn/challenge' || pathname === '/api/auth/webauthn/register/options' || pathname === '/api/auth/webauthn/assert/options')) {
      const isReg = pathname.endsWith('/register/options') || body.purpose === 'register';
      const options = createWebAuthnRegistrationOptions({ userName: safeUsername(), rpId: 'localhost' });
      const chg = issueChallenge(isReg ? 'webauthn-register' : 'webauthn-assert', { purpose: isReg ? 'register' : 'assert' });
      options.challenge = chg.challenge;
      return sendJson(res, 200, { challengeId: chg.challengeId, challenge: chg.challenge, options, allowCredentials: loadWebAuthnCredentials(pfHome).map((c) => ({ type: 'public-key', id: c.credentialId })) });
    }
    if (method === 'POST' && pathname === '/api/auth/webauthn/register') {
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
    return null;
  }

  return { verifySessionBearer, verifyHumanAuthProof, handleExchange, handleAuthRoutes };
}
