// Axiom 1: Four-valued Fact lattice, epoch binding, strict structural validation,
// and content-addressed blob storage with zero-regex slicing/search.

import fs from 'node:fs';
import path from 'node:path';
import {
  canonicalJson,
  normalizeRow,
  sha256Hex,
  withImmediateTx,
} from './store.mjs';

export { canonicalJson, sha256Hex };

export const VALID_VERDICTS = Object.freeze(['verified', 'degraded', 'failed', 'unavailable']);
export const VALID_LANES = Object.freeze(['draft', 'integrate']);
export const VALID_ISOLATION_MODES = Object.freeze(['in-place-draft', 'in-place-audited', 'hermetic-worktree']);
export const VALID_SCOPE_MODES = Object.freeze(['exclude-non-code', 'transitive-cone', 'narrow-glob']);

const VERDICT_SET = new Set(VALID_VERDICTS);
const LANE_SET = new Set(VALID_LANES);
const ISOLATION_SET = new Set(VALID_ISOLATION_MODES);
const SCOPE_SET = new Set(VALID_SCOPE_MODES);
const PRE_EDIT_ORIENT_FACTS = new Set(['pf.draft.oriented', 'pf.integrate.oriented', 'pf.external_pr.oriented', 'orient.done']);

export const MAX_BLOB_BYTES = 32 * 1024 * 1024;
export const MAX_SLICE_BYTES = 1 * 1024 * 1024;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function makeError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function requireNonEmptyString(obj, key, label) {
  if (!Object.hasOwn(obj, key) || typeof obj[key] !== 'string' || obj[key].trim().length === 0) {
    throw makeError('PF_E_INVALID_FACT', `${label} requires non-empty string field "${key}"`);
  }
  return obj[key];
}

function isLowerHex64(value) {
  if (typeof value !== 'string' || value.length !== 64) return false;
  for (let i = 0; i < 64; i += 1) {
    const code = value.charCodeAt(i);
    const isDigit = code >= 48 && code <= 57;
    const isHexLower = code >= 97 && code <= 102;
    if (!isDigit && !isHexLower) return false;
  }
  return true;
}

function assertSafeSegment(segment, label) {
  if (
    typeof segment !== 'string' ||
    segment.length === 0 ||
    segment === '.' ||
    segment === '..' ||
    segment.includes('/') ||
    segment.includes('\\') ||
    segment.includes('\0')
  ) {
    throw makeError('PF_E_INVALID_PATH_SEGMENT', `Invalid ${label}`);
  }
}

export function computeFactId(factBody) {
  return sha256Hex(canonicalJson(factBody));
}

export function validateProofBundle(proof) {
  if (!isPlainObject(proof)) {
    throw makeError('PF_E_INVALID_PROOF', 'proof must be a plain object');
  }
  requireNonEmptyString(proof, 'kind', 'proof');
  if (Object.hasOwn(proof, 'exitCode') && proof.exitCode !== null && proof.exitCode !== undefined) {
    if (typeof proof.exitCode !== 'number' || !Number.isInteger(proof.exitCode)) {
      throw makeError('PF_E_INVALID_PROOF', 'proof.exitCode must be an integer');
    }
  }
  return proof;
}

export function validateFactInput(input) {
  if (!isPlainObject(input)) {
    throw makeError('PF_E_INVALID_FACT', 'Fact input must be a plain object');
  }
  const workspaceId = requireNonEmptyString(input, 'workspaceId', 'fact');
  const runId = requireNonEmptyString(input, 'runId', 'fact');
  const type = requireNonEmptyString(input, 'type', 'fact');
  const subject = requireNonEmptyString(input, 'subject', 'fact');

  if (!Object.hasOwn(input, 'verdict') || !VERDICT_SET.has(input.verdict)) {
    throw makeError('PF_E_INVALID_FACT', `Invalid verdict: ${String(input.verdict)}`);
  }
  if (!Object.hasOwn(input, 'lane') || !LANE_SET.has(input.lane)) {
    throw makeError('PF_E_INVALID_FACT', `Invalid lane: ${String(input.lane)}`);
  }
  if (!Object.hasOwn(input, 'isolationMode') || !ISOLATION_SET.has(input.isolationMode)) {
    throw makeError('PF_E_INVALID_FACT', `Invalid isolationMode: ${String(input.isolationMode)}`);
  }
  if (!Object.hasOwn(input, 'scopeMode') || !SCOPE_SET.has(input.scopeMode)) {
    throw makeError('PF_E_INVALID_FACT', `Invalid scopeMode: ${String(input.scopeMode)}`);
  }
  if (!Object.hasOwn(input, 'epoch') || !isPlainObject(input.epoch)) {
    throw makeError('PF_E_INVALID_FACT', 'fact.epoch must be a plain object');
  }
  const epoch = input.epoch;
  if (!Object.hasOwn(epoch, 'lane') || epoch.lane !== input.lane) {
    throw makeError('PF_E_INVALID_FACT', 'fact.epoch.lane must match fact.lane');
  }
  if (!Object.hasOwn(epoch, 'isolationMode') || epoch.isolationMode !== input.isolationMode) {
    throw makeError('PF_E_INVALID_FACT', 'fact.epoch.isolationMode must match fact.isolationMode');
  }
  if (!Object.hasOwn(epoch, 'scopeMode') || epoch.scopeMode !== input.scopeMode) {
    throw makeError('PF_E_INVALID_FACT', 'fact.epoch.scopeMode must match fact.scopeMode');
  }
  if (!Object.hasOwn(epoch, 'scopeDigests') || !isPlainObject(epoch.scopeDigests)) {
    throw makeError('PF_E_INVALID_FACT', 'fact.epoch.scopeDigests must be a plain object');
  }
  requireNonEmptyString(epoch, 'policyDigest', 'fact.epoch');

  if (!Object.hasOwn(input, 'proof')) {
    throw makeError('PF_E_INVALID_FACT', 'fact.proof is required');
  }
  const proof = validateProofBundle(input.proof);
  if (proof.kind === 'unverified-claim' && input.verdict === 'verified') {
    throw makeError('PF_E_ANTI_HALLUCINATION', 'proof.kind "unverified-claim" cannot emit verdict "verified"');
  }
  if (proof.kind === 'merkle-rollup' && input.verdict === 'verified') {
    if (!Array.isArray(proof.childFacts) || proof.childFacts.length === 0 || !proof.childFacts.every((id) => typeof id === 'string' && id.length > 0)) {
      throw makeError('PF_E_MERKLE_ROLLUP_INVALID', 'merkle-rollup proof requires non-empty string array proof.childFacts');
    }
  }
  if (Object.hasOwn(proof, 'exitCode') && typeof proof.exitCode === 'number' && proof.exitCode !== 0 && input.verdict === 'verified') {
    throw makeError('PF_E_ANTI_HALLUCINATION', 'Non-zero exitCode cannot emit verdict "verified"');
  }

  const payload = Object.hasOwn(input, 'payload') && input.payload !== undefined ? input.payload : {};
  if (!isPlainObject(payload)) {
    throw makeError('PF_E_INVALID_FACT', 'fact.payload must be a plain object');
  }
  const artifacts = Object.hasOwn(input, 'artifacts') && input.artifacts !== undefined ? input.artifacts : [];
  if (!Array.isArray(artifacts)) {
    throw makeError('PF_E_INVALID_FACT', 'fact.artifacts must be an array');
  }

  return {
    workspaceId,
    runId,
    type,
    subject,
    verdict: input.verdict,
    lane: input.lane,
    isolationMode: input.isolationMode,
    scopeMode: input.scopeMode,
    epoch,
    payload,
    artifacts,
    proof,
  };
}

export function emitFact(store, pfHome, input) {
  const valid = validateFactInput(input);
  const factId = computeFactId({
    workspaceId: valid.workspaceId,
    runId: valid.runId,
    type: valid.type,
    subject: valid.subject,
    verdict: valid.verdict,
    lane: valid.lane,
    isolationMode: valid.isolationMode,
    scopeMode: valid.scopeMode,
    epoch: valid.epoch,
    payload: valid.payload,
    artifacts: valid.artifacts,
    proof: valid.proof,
  });

  const createdAt = new Date().toISOString();
  const stored = withImmediateTx(store, () => {
    const existing = normalizeRow(
      store.db.prepare('SELECT created_at FROM facts WHERE fact_id = ?').get(factId)
    );
    if (existing && Object.hasOwn(existing, 'created_at')) {
      return { ...valid, factId, createdAt: String(existing.created_at) };
    }
    store.db
      .prepare(
        `INSERT INTO facts(
          fact_id, workspace_id, run_id, type, subject, verdict, lane,
          isolation_mode, scope_mode, epoch_json, payload_json, artifacts_json, proof_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        factId,
        valid.workspaceId,
        valid.runId,
        valid.type,
        valid.subject,
        valid.verdict,
        valid.lane,
        valid.isolationMode,
        valid.scopeMode,
        canonicalJson(valid.epoch),
        canonicalJson(valid.payload),
        canonicalJson(valid.artifacts),
        canonicalJson(valid.proof),
        createdAt
      );
    return { ...valid, factId, createdAt };
  });

  if (pfHome && valid.proof.kind === 'native-proof') {
    putBlob(pfHome, valid.workspaceId, canonicalJson(valid.proof), 'application/json');
  }
  return stored;
}

export function listRunFacts(store, runId) {
  const rows = store.db
    .prepare(
      `SELECT fact_id, workspace_id, run_id, type, subject, verdict, lane,
              isolation_mode, scope_mode, epoch_json, payload_json, artifacts_json, proof_json, created_at
       FROM facts WHERE run_id = ? ORDER BY created_at ASC, fact_id ASC`
    )
    .all(runId);

  return rows.map((raw) => {
    const row = normalizeRow(raw);
    return {
      factId: row.fact_id,
      workspaceId: row.workspace_id,
      runId: row.run_id,
      type: row.type,
      subject: row.subject,
      verdict: row.verdict,
      lane: row.lane,
      isolationMode: row.isolation_mode,
      scopeMode: row.scope_mode,
      epoch: JSON.parse(row.epoch_json),
      payload: JSON.parse(row.payload_json),
      artifacts: JSON.parse(row.artifacts_json),
      proof: JSON.parse(row.proof_json),
      createdAt: row.created_at,
    };
  });
}

function resolveBlobPath(pfHome, workspaceId, blobSha256) {
  assertSafeSegment(workspaceId, 'workspaceId');
  if (!isLowerHex64(blobSha256)) {
    throw makeError('PF_E_INVALID_BLOB_REF', 'Invalid blob SHA-256 reference');
  }
  return path.join(pfHome, 'workspaces', workspaceId, 'blobs', blobSha256.slice(0, 2), blobSha256);
}

export function putBlob(pfHome, workspaceId, content, mediaType = 'application/octet-stream') {
  assertSafeSegment(workspaceId, 'workspaceId');
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
  if (buf.byteLength > MAX_BLOB_BYTES) {
    throw makeError('PF_E_BLOB_TOO_LARGE', `Blob exceeds ${MAX_BLOB_BYTES} bytes limit`);
  }
  const blobSha256 = sha256Hex(buf);
  const blobPath = resolveBlobPath(pfHome, workspaceId, blobSha256);
  fs.mkdirSync(path.dirname(blobPath), { recursive: true });

  if (!fs.existsSync(blobPath)) {
    try {
      const fd = fs.openSync(blobPath, 'wx', 0o600);
      try {
        fs.writeFileSync(fd, buf);
      } finally {
        fs.closeSync(fd);
      }
    } catch (err) {
      if (!err || err.code !== 'EEXIST') throw err;
    }
  }

  return {
    blobSha256,
    sha256: blobSha256,
    bytes: buf.byteLength,
    mediaType: String(mediaType || 'application/octet-stream'),
  };
}

function decodeUtf8Slice(buf, start, end) {
  const clampedStart = Math.max(0, Math.min(start, buf.byteLength));
  const clampedEnd = Math.max(clampedStart, Math.min(end, buf.byteLength));
  return buf.subarray(clampedStart, clampedEnd).toString('utf8');
}

export function readBlobSlice(pfHome, workspaceId, sha256, opts = {}) {
  const blobPath = resolveBlobPath(pfHome, workspaceId, sha256);
  if (!fs.existsSync(blobPath)) {
    throw makeError('PF_E_BLOB_NOT_FOUND', `Blob not found: ${sha256}`);
  }
  const buf = fs.readFileSync(blobPath);
  const totalBytes = buf.byteLength;
  const mode = opts && typeof opts.mode === 'string' ? opts.mode : 'head';
  const offset = Math.max(0, Math.floor(Number(opts?.offset ?? 0)) || 0);
  const rawLimit = Math.floor(Number(opts?.limit ?? 4096)) || 4096;
  const limit = Math.max(1, Math.min(rawLimit, MAX_SLICE_BYTES));

  if (mode === 'head') {
    const end = Math.min(totalBytes, offset + limit);
    return {
      text: decodeUtf8Slice(buf, offset, end),
      totalBytes,
      truncated: end < totalBytes,
    };
  }

  if (mode === 'tail') {
    const end = Math.max(0, totalBytes - offset);
    const start = Math.max(0, end - limit);
    return {
      text: decodeUtf8Slice(buf, start, end),
      totalBytes,
      truncated: start > 0,
    };
  }

  if (mode === 'search') {
    const query = typeof opts?.query === 'string' ? opts.query : '';
    if (query.length === 0) {
      throw makeError('PF_E_INVALID_QUERY', 'Blob search requires a non-empty literal query');
    }
    const fullText = buf.toString('utf8');
    const lines = fullText.split('\n');
    const matches = [];
    let matchCount = 0;
    let outBytes = 0;
    let truncated = false;

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.indexOf(query) === -1) continue;
      matchCount += 1;
      if (matchCount <= offset) continue;
      const formatted = `${i + 1}: ${line}`;
      const pieceBytes = Buffer.byteLength(formatted, 'utf8') + (matches.length > 0 ? 1 : 0);
      if (outBytes + pieceBytes > limit) {
        truncated = true;
        break;
      }
      matches.push(formatted);
      outBytes += pieceBytes;
    }

    return {
      text: matches.join('\n'),
      totalBytes,
      truncated,
    };
  }

  throw makeError('PF_E_INVALID_BLOB_MODE', `Unsupported readBlobSlice mode: ${mode}`);
}

export function isFactSatisfyingInvariant(fact, expected, currentEpoch) {
  if (!isPlainObject(fact) || !isPlainObject(expected) || !isPlainObject(currentEpoch)) {
    return false;
  }
  if (fact.verdict !== 'verified') return false;
  if (fact.type !== expected.factType) return false;
  if (!isPlainObject(fact.epoch)) return false;

  if (!isPlainObject(fact.proof) || typeof fact.proof.kind !== 'string' || fact.proof.kind === 'unverified-claim') {
    return false;
  }
  if (Object.hasOwn(fact.proof, 'exitCode') && fact.proof.exitCode !== 0) {
    return false;
  }

  if (expected.capabilityId) {
    const proofCap = isPlainObject(fact.proof) && Object.hasOwn(fact.proof, 'capabilityId')
      ? fact.proof.capabilityId
      : undefined;
    if (proofCap !== expected.capabilityId) return false;
  }

  if (fact.lane !== currentEpoch.lane || fact.epoch.lane !== currentEpoch.lane) {
    return false;
  }

  if (Object.hasOwn(currentEpoch, 'isolationMode') && currentEpoch.isolationMode) {
    if (fact.isolationMode !== currentEpoch.isolationMode || fact.epoch.isolationMode !== currentEpoch.isolationMode) {
      return false;
    }
  }

  if (!Array.isArray(expected.allowedScopeModes) || !expected.allowedScopeModes.includes(fact.scopeMode)) {
    return false;
  }
  if (fact.epoch.scopeMode !== fact.scopeMode) {
    return false;
  }

  if (fact.epoch.policyDigest !== currentEpoch.policyDigest) {
    return false;
  }

  if (Object.hasOwn(currentEpoch, 'baseRefOid') && currentEpoch.baseRefOid) {
    if (fact.epoch.baseRefOid !== currentEpoch.baseRefOid) return false;
  }

  if (Object.hasOwn(currentEpoch, 'policyRefOid') && currentEpoch.policyRefOid) {
    if (fact.epoch.policyRefOid !== currentEpoch.policyRefOid) return false;
  }

  const requiredVerifier = Object.hasOwn(expected, 'verifierDigest') && expected.verifierDigest
    ? expected.verifierDigest
    : Object.hasOwn(currentEpoch, 'verifierDigest') && currentEpoch.verifierDigest
      ? currentEpoch.verifierDigest
      : null;
  if (requiredVerifier && fact.epoch.verifierDigest !== requiredVerifier) {
    return false;
  }

  if (isPlainObject(currentEpoch.factEpochFloors) && Object.hasOwn(currentEpoch.factEpochFloors, fact.type)) {
    if (Number(fact.epoch.rewindEpoch ?? 0) < Number(currentEpoch.factEpochFloors[fact.type] ?? 0)) {
      return false;
    }
  }

  if (!PRE_EDIT_ORIENT_FACTS.has(fact.type)) {
    if (!isPlainObject(fact.epoch.scopeDigests) || !isPlainObject(currentEpoch.scopeDigests)) {
      return false;
    }
    if (canonicalJson(fact.epoch.scopeDigests) !== canonicalJson(currentEpoch.scopeDigests)) {
      return false;
    }
  }

  if (Object.hasOwn(fact.epoch, 'expiresAt') && fact.epoch.expiresAt) {
    const expMs = Date.parse(String(fact.epoch.expiresAt));
    if (!Number.isFinite(expMs) || expMs <= Date.now()) {
      return false;
    }
  }

  return true;
}

export function hasBlob(pfHome, workspaceId, blobSha256) {
  try {
    return fs.existsSync(resolveBlobPath(pfHome, workspaceId, blobSha256));
  } catch {
    return false;
  }
}

function compareUtf16(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function makeRollupError(message) {
  const err = makeError('PF_E_MERKLE_ROLLUP_INVALID', message);
  err.name = 'RollupInvariantError';
  return err;
}

function isEpochCompatibleForRollup(child, targetEpoch) {
  if (!isPlainObject(child?.epoch) || !isPlainObject(targetEpoch)) return false;
  if (child.lane !== targetEpoch.lane || child.epoch.lane !== targetEpoch.lane) return false;
  if (targetEpoch.isolationMode && (child.isolationMode !== targetEpoch.isolationMode || child.epoch.isolationMode !== targetEpoch.isolationMode)) {
    return false;
  }
  if (targetEpoch.policyDigest && child.epoch.policyDigest !== targetEpoch.policyDigest) return false;
  if (targetEpoch.baseRefOid && child.epoch.baseRefOid !== targetEpoch.baseRefOid) return false;
  if (targetEpoch.policyRefOid && child.epoch.policyRefOid !== targetEpoch.policyRefOid) return false;
  if (isPlainObject(targetEpoch.scopeDigests) && Object.keys(targetEpoch.scopeDigests).length > 0) {
    if (!isPlainObject(child.epoch.scopeDigests) || canonicalJson(child.epoch.scopeDigests) !== canonicalJson(targetEpoch.scopeDigests)) {
      return false;
    }
  }
  if (Object.hasOwn(child.epoch, 'expiresAt') && child.epoch.expiresAt) {
    const expMs = Date.parse(String(child.epoch.expiresAt));
    if (!Number.isFinite(expMs) || expMs <= Date.now()) return false;
  }
  return true;
}

function isChildFactVerified(child) {
  if (!isPlainObject(child) || child.verdict !== 'verified') return false;
  if (!isPlainObject(child.proof) || typeof child.proof.kind !== 'string' || child.proof.kind === 'unverified-claim') {
    return false;
  }
  if (Object.hasOwn(child.proof, 'exitCode') && typeof child.proof.exitCode === 'number' && child.proof.exitCode !== 0) {
    return false;
  }
  return true;
}

export function createMerkleRollupFact(opts) {
  if (!isPlainObject(opts)) throw makeRollupError('createMerkleRollupFact requires a plain object');
  const {
    workspaceId,
    runId,
    subject,
    type,
    epoch,
    capabilityId = 'pf.subgraph.rollup',
    verifierId = null,
    childFacts = [],
    requiredChildTypes = [],
    artifacts = [],
    payload = {},
    store = null,
    pfHome = null,
  } = opts;
  if (!isPlainObject(epoch)) throw makeRollupError('epoch must be a plain object');
  if (!Array.isArray(requiredChildTypes) || requiredChildTypes.length === 0) {
    throw makeRollupError('requiredChildTypes must be a non-empty array');
  }
  if (!Array.isArray(childFacts) || childFacts.length === 0) {
    throw makeRollupError('childFacts must be a non-empty array');
  }

  const matchedIds = new Set();
  for (let i = 0; i < requiredChildTypes.length; i += 1) {
    const reqType = requiredChildTypes[i];
    if (typeof reqType !== 'string' || reqType.length === 0) {
      throw makeRollupError('requiredChildTypes entries must be non-empty strings');
    }
    const candidates = childFacts.filter((f) => f && f.type === reqType);
    if (candidates.length === 0) {
      throw makeRollupError(`Missing required child fact type "${reqType}"`);
    }
    const valid = candidates.find((f) => isChildFactVerified(f) && isEpochCompatibleForRollup(f, epoch));
    if (!valid) {
      const anyVerified = candidates.some((f) => isChildFactVerified(f));
      throw makeRollupError(
        anyVerified
          ? `Child fact "${reqType}" does not match target epoch`
          : `Child fact "${reqType}" is not verified`
      );
    }
    if (typeof valid.factId !== 'string' || valid.factId.length === 0) {
      throw makeRollupError(`Child fact "${reqType}" is missing factId`);
    }
    matchedIds.add(valid.factId);
  }

  const sortedChildIds = [...matchedIds].sort(compareUtf16);
  const merkleRoot = sha256Hex(canonicalJson({ parentType: type, childFactIds: sortedChildIds }));
  const factInput = {
    workspaceId,
    runId,
    subject,
    type,
    verdict: 'verified',
    lane: epoch.lane,
    isolationMode: epoch.isolationMode,
    scopeMode: epoch.scopeMode,
    epoch,
    payload: isPlainObject(payload) ? payload : {},
    artifacts: Array.isArray(artifacts) ? artifacts : [],
    proof: {
      kind: 'merkle-rollup',
      capabilityId,
      verifierId,
      childFacts: sortedChildIds,
      requiredChildTypes: [...requiredChildTypes],
      merkleRoot,
    },
  };
  if (store) return emitFact(store, pfHome, factInput);
  const valid = validateFactInput(factInput);
  return { ...valid, factId: computeFactId(valid), createdAt: new Date().toISOString() };
}

export function verifyMerkleRollup(fact, factLookup, expectedEpoch = null) {
  const missing = [];
  const mismatchedEpoch = [];
  const nonVerified = [];
  if (!isPlainObject(fact) || !isPlainObject(fact.proof) || fact.proof.kind !== 'merkle-rollup') {
    return { ok: false, missing: ['invalid_rollup_fact'], mismatchedEpoch, nonVerified, merkleRootValid: false };
  }
  const childIds = Array.isArray(fact.proof.childFacts) ? fact.proof.childFacts : [];
  if (childIds.length === 0) {
    return { ok: false, missing: ['empty_child_facts'], mismatchedEpoch, nonVerified, merkleRootValid: false };
  }

  const lookup = typeof factLookup === 'function'
    ? factLookup
    : factLookup instanceof Map
      ? (id) => factLookup.get(id) ?? null
      : Array.isArray(factLookup)
        ? (id) => factLookup.find((f) => f && f.factId === id) ?? null
        : () => null;

  const targetEpoch = isPlainObject(expectedEpoch) ? expectedEpoch : fact.epoch;
  const validTypes = new Set();
  for (let i = 0; i < childIds.length; i += 1) {
    const id = childIds[i];
    const child = lookup(id);
    if (!child) {
      missing.push(id);
      continue;
    }
    if (!isChildFactVerified(child)) {
      nonVerified.push(id);
      continue;
    }
    if (!isEpochCompatibleForRollup(child, targetEpoch)) {
      mismatchedEpoch.push(id);
      continue;
    }
    validTypes.add(child.type);
  }

  const reqTypes = Array.isArray(fact.proof.requiredChildTypes) ? fact.proof.requiredChildTypes : [];
  for (let i = 0; i < reqTypes.length; i += 1) {
    if (!validTypes.has(reqTypes[i])) {
      missing.push(`type:${reqTypes[i]}`);
    }
  }

  const sortedIds = [...childIds].sort(compareUtf16);
  const expectedRoot = sha256Hex(canonicalJson({ parentType: fact.type, childFactIds: sortedIds }));
  const merkleRootValid = !Object.hasOwn(fact.proof, 'merkleRoot') || fact.proof.merkleRoot === expectedRoot;
  const ok = missing.length === 0 && mismatchedEpoch.length === 0 && nonVerified.length === 0 && merkleRootValid;
  return { ok, missing, mismatchedEpoch, nonVerified, merkleRootValid };
}
