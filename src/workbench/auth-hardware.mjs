// Optional hardware authentication providers (Tier 1):
// 1. WebAuthn Level 2 zero-CBOR verifier using response.getPublicKey() SPKI DER (ES256 -7, RS256 -257)
// 2. OpenSSH FIDO2 detached signature verification via `ssh-keygen -Y verify` (argv-only, zero shell)

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../kernel/store.mjs';

const VALID_ALGS = new Set([-7, -257]);
const FLAG_UP = 0x01;
const FLAG_UV = 0x04;

function isPlainObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function sha256Buf(input) {
  return crypto.createHash('sha256').update(Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8')).digest();
}

export function decodeBase64Flexible(input) {
  if (Buffer.isBuffer(input)) return input;
  if (typeof input !== 'string') return null;
  const s = input.trim();
  if (!s) return null;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    const ok = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57)
      || c === 43 || c === 47 || c === 45 || c === 95 || c === 61;
    if (!ok) return null;
  }
  const norm = s.replaceAll('-', '+').replaceAll('_', '/');
  const rem = norm.length % 4;
  if (rem === 1) return null;
  return Buffer.from(rem === 0 ? norm : norm + '='.repeat(4 - rem), 'base64');
}

function parseClientData(raw) {
  const buf = Buffer.isBuffer(raw)
    ? raw
    : typeof raw === 'string'
      ? (raw.trim().startsWith('{') ? Buffer.from(raw.trim(), 'utf8') : decodeBase64Flexible(raw))
      : null;
  if (!buf || buf.byteLength === 0) return { ok: false, error: 'Missing or invalid clientDataJSON' };
  try {
    const parsed = JSON.parse(buf.toString('utf8'));
    return isPlainObj(parsed) ? { ok: true, buf, parsed } : { ok: false, error: 'clientDataJSON must be an object' };
  } catch {
    return { ok: false, error: 'clientDataJSON is not valid JSON' };
  }
}

function validateSpkiKey(spkiBuf, alg) {
  let keyObj;
  try {
    keyObj = crypto.createPublicKey({ key: spkiBuf, format: 'der', type: 'spki' });
  } catch {
    return { ok: false, error: 'Invalid SPKI DER public key' };
  }
  if (alg === -7) {
    if (keyObj.asymmetricKeyType !== 'ec' || keyObj.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
      return { ok: false, error: 'ES256 (-7) requires EC P-256 (prime256v1) SPKI key' };
    }
  } else if (alg === -257) {
    if (keyObj.asymmetricKeyType !== 'rsa') return { ok: false, error: 'RS256 (-257) requires RSA SPKI key' };
  } else {
    return { ok: false, error: `Unsupported COSE algorithm: ${String(alg)}` };
  }
  return { ok: true, keyObj };
}

export function createWebAuthnRegistrationOptions({ userId = 'pf-human', userName = 'local-human', rpId = 'localhost' } = {}) {
  return {
    challenge: crypto.randomBytes(32).toString('base64url'),
    rp: { id: String(rpId || 'localhost'), name: 'project-forge Workbench' },
    user: {
      id: Buffer.from(String(userId || 'pf-human'), 'utf8').toString('base64url'),
      name: String(userName || 'local-human'),
      displayName: String(userName || 'Local Human'),
    },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' },
    attestation: 'none',
    timeout: 60_000,
  };
}

export function verifyWebAuthnRegistration(input = {}) {
  const credentialId = typeof input.credentialId === 'string' ? input.credentialId.trim() : '';
  if (!credentialId) return { ok: false, error: 'credentialId is required' };
  const alg = Number(input.algorithm ?? input.alg);
  if (!VALID_ALGS.has(alg)) return { ok: false, error: 'Only ES256 (-7) and RS256 (-257) are supported' };
  const spkiBuf = decodeBase64Flexible(input.spkiDerBase64Url ?? input.publicKeyBase64 ?? input.spkiDer);
  if (!spkiBuf || spkiBuf.byteLength < 32) return { ok: false, error: 'Missing or invalid SPKI DER publicKey' };
  const keyCheck = validateSpkiKey(spkiBuf, alg);
  if (!keyCheck.ok) return { ok: false, error: keyCheck.error };

  const rawCd = input.clientDataJSON ?? input.clientDataJSONB64;
  const expOrigin = input.expectedOrigin ?? input.origin;
  if (!input.expectedChallenge || !expOrigin) {
    return { ok: false, error: 'expectedChallenge and expectedOrigin are required' };
  }
  const cd = parseClientData(rawCd);
  if (!cd.ok) return { ok: false, error: cd.error };
  if (cd.parsed.type !== 'webauthn.create') return { ok: false, error: `Unexpected type: ${String(cd.parsed.type)}` };
  if (cd.parsed.challenge !== input.expectedChallenge) return { ok: false, error: 'Registration challenge mismatch' };
  if (cd.parsed.origin !== expOrigin) return { ok: false, error: 'Registration origin mismatch' };
  if (cd.parsed.crossOrigin === true) return { ok: false, error: 'Cross-origin WebAuthn registration is forbidden' };
  return {
    ok: true,
    credentialRecord: {
      credentialId, spkiDerBase64Url: spkiBuf.toString('base64url'), alg, signCount: 0, createdAt: new Date().toISOString(),
    },
  };
}

export function verifyWebAuthnAssertion({
  credentialRecord, authenticatorDataB64, clientDataJSONB64, signatureB64,
  expectedChallenge, expectedOrigin, expectedRpId = 'localhost',
} = {}) {
  if (!isPlainObj(credentialRecord)) return { ok: false, error: 'Missing credentialRecord' };
  const alg = Number(credentialRecord.alg);
  if (!VALID_ALGS.has(alg)) return { ok: false, error: `Unsupported algorithm: ${String(alg)}` };
  if (!expectedChallenge || !expectedOrigin) return { ok: false, error: 'expectedChallenge and expectedOrigin are required' };

  const cd = parseClientData(clientDataJSONB64);
  if (!cd.ok) return { ok: false, error: cd.error };
  if (cd.parsed.type !== 'webauthn.get') return { ok: false, error: `Invalid assertion type: ${String(cd.parsed.type)}` };
  if (cd.parsed.challenge !== expectedChallenge) return { ok: false, error: 'Assertion challenge mismatch' };
  if (cd.parsed.origin !== expectedOrigin) return { ok: false, error: 'Assertion origin mismatch' };
  if (cd.parsed.crossOrigin === true) return { ok: false, error: 'Cross-origin WebAuthn assertion is forbidden' };

  const authBuf = decodeBase64Flexible(authenticatorDataB64);
  if (!authBuf || authBuf.byteLength < 37) return { ok: false, error: 'authenticatorData must be >= 37 bytes' };
  if (!crypto.timingSafeEqual(authBuf.subarray(0, 32), sha256Buf(String(expectedRpId || 'localhost')))) {
    return { ok: false, error: 'authenticatorData rpIdHash mismatch' };
  }
  const flags = authBuf[32];
  if ((flags & FLAG_UP) === 0) return { ok: false, error: 'User Presence (UP) flag is not set' };
  if ((flags & FLAG_UV) === 0) return { ok: false, error: 'User Verification (UV) flag is not set' };

  const prevCount = Number(credentialRecord.signCount || 0);
  const newSignCount = authBuf.readUInt32BE(33);
  if ((prevCount > 0 || newSignCount > 0) && newSignCount <= prevCount) {
    return { ok: false, error: `Non-monotonic signCount (${newSignCount} <= ${prevCount})` };
  }

  const spkiBuf = decodeBase64Flexible(credentialRecord.spkiDerBase64Url ?? credentialRecord.publicKeyBase64);
  if (!spkiBuf) return { ok: false, error: 'Stored credential SPKI key is corrupt' };
  const keyCheck = validateSpkiKey(spkiBuf, alg);
  if (!keyCheck.ok) return { ok: false, error: keyCheck.error };

  const sigBuf = decodeBase64Flexible(signatureB64);
  if (!sigBuf || sigBuf.byteLength === 0) return { ok: false, error: 'Missing or invalid signature' };

  const signedPayload = Buffer.concat([authBuf, sha256Buf(cd.buf)]);
  let verified = false;
  try { verified = crypto.verify('sha256', signedPayload, keyCheck.keyObj, sigBuf); } catch { verified = false; }
  return verified ? { ok: true, newSignCount } : { ok: false, error: 'Cryptographic signature verification failed' };
}

export function getWebAuthnCredentialsPath(pfHome) { return path.join(path.resolve(pfHome), 'auth', 'webauthn-credentials.json'); }
export function getAllowedSignersPath(pfHome) { return path.join(path.resolve(pfHome), 'auth', 'allowed_signers'); }

export function loadWebAuthnCredentials(pfHome) {
  const filePath = getWebAuthnCredentialsPath(pfHome);
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed?.credentials) ? parsed.credentials : [];
  } catch { return []; }
}

export function saveWebAuthnCredential(pfHome, record) {
  const current = loadWebAuthnCredentials(pfHome).filter((c) => c && c.credentialId !== record.credentialId);
  current.push(record);
  writeJsonAtomic(getWebAuthnCredentialsPath(pfHome), { version: 1, credentials: current });
  return record;
}

export function updateWebAuthnSignCount(pfHome, credentialId, newSignCount) {
  const current = loadWebAuthnCredentials(pfHome);
  let updated = false;
  for (let i = 0; i < current.length; i += 1) {
    if (current[i]?.credentialId === credentialId) {
      current[i] = { ...current[i], signCount: newSignCount, lastUsedAt: new Date().toISOString() };
      updated = true;
    }
  }
  if (updated) writeJsonAtomic(getWebAuthnCredentialsPath(pfHome), { version: 1, credentials: current });
  return updated;
}

export async function verifySshFido2Approval({
  challengeCanonicalJson, signatureArmored, principal, allowedSignersPath,
  namespace = 'project-forge-approval', sshKeygenBin = 'ssh-keygen',
} = {}) {
  if (!challengeCanonicalJson || !signatureArmored || !principal || !namespace) {
    return { ok: false, error: 'challengeCanonicalJson, signatureArmored, principal, and namespace are required' };
  }
  if (typeof allowedSignersPath !== 'string' || !fs.existsSync(allowedSignersPath)) {
    return { ok: false, error: 'allowed_signers file does not exist' };
  }
  const tmpDir = path.dirname(path.resolve(allowedSignersPath));
  fs.mkdirSync(tmpDir, { recursive: true });
  const sigTempPath = path.join(tmpDir, `.pf-ssh-sig-${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.sig`);
  try {
    fs.writeFileSync(sigTempPath, String(signatureArmored), { encoding: 'utf8', mode: 0o600 });
    const res = spawnSync(
      sshKeygenBin,
      ['-Y', 'verify', '-f', path.resolve(allowedSignersPath), '-I', String(principal).trim(), '-n', String(namespace).trim(), '-s', sigTempPath],
      { input: String(challengeCanonicalJson), encoding: 'utf8', shell: false, timeout: 5000, windowsHide: true }
    );
    if (res.error) return { ok: false, error: res.error.message || 'Failed to invoke ssh-keygen' };
    if (res.status === 0) return { ok: true, principal: String(principal).trim() };
    return { ok: false, error: String(res.stderr || res.stdout || '').trim() || `ssh-keygen exited ${String(res.status)}` };
  } finally {
    try { fs.unlinkSync(sigTempPath); } catch { /* ignore */ }
  }
}

export function probeHardwareAuthStatus(pfHome) {
  const creds = loadWebAuthnCredentials(pfHome);
  return {
    webauthnRegistered: creds.length > 0,
    credentialCount: creds.length,
    credentialIds: creds.map((c) => c.credentialId),
    sshAllowedSignersPresent: fs.existsSync(getAllowedSignersPath(pfHome)),
  };
}
