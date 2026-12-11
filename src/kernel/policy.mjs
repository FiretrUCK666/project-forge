// Axiom 3: Four meta-invariants, typed pf_propose actions, full 12-tuple waiver
// challenges, opaque authority token table, and interrupt state machine.
import crypto from 'node:crypto';
import { isPlainObject, makeError, parseJson } from './primitives.mjs';
import {
  appendRunEvent,
  canonicalJson,
  normalizeRow,
  sha256Hex,
  withImmediateTx,
} from './store.mjs';
import { applyMergePatch, validateAndSortGraph } from './graph.mjs';
import { PROPOSAL_ACTIONS } from './rules.mjs';
const RISK_ORDER = Object.freeze({ low: 0, standard: 1, high: 2 });
const ALLOWED_PROPOSAL_ACTIONS = new Set(PROPOSAL_ACTIONS.filter((a) => a !== 'propose_registration'));
const VALID_AUTHORITY_KINDS = new Set(['waiver', 'approval', 'policy_edit', 'session']);
const VALID_INTERRUPT_KINDS = new Set([
  'waiver', 'tests_deleted', 'verifier_modified', 'split_drop_failing', 'stagnation', 'approval',
]);
const SHORT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateShortCode() {
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i += 1) code += SHORT_CODE_ALPHABET[bytes[i] % SHORT_CODE_ALPHABET.length];
  return `PF-${code}`;
}

export function computeChallengeHash(tuple) {
  if (!isPlainObject(tuple)) throw makeError('PF_E_INVALID_CHALLENGE', 'Challenge tuple must be a plain object');
  return sha256Hex(canonicalJson(tuple));
}

export function checkDominatorInvariant(spec, fact, registry) {
  const invariants = Array.isArray(spec?.invariants) ? spec.invariants : [];
  const matching = invariants.filter((inv) => inv && inv.factType === fact?.type);
  if (matching.length === 0) return { ok: true };
  const capId = isPlainObject(fact?.proof) ? fact.proof.capabilityId : null;
  if (!capId || typeof capId !== 'string') {
    return { ok: false, code: 'PF_E_DOMINATOR_VIOLATION', reason: 'Protected factType missing proof.capabilityId' };
  }
  if (capId.startsWith('exec://')) {
    return { ok: false, code: 'PF_E_DOMINATOR_VIOLATION', reason: 'Inline exec:// cannot satisfy protected invariant' };
  }
  if (!matching.some((inv) => inv.capabilityId === capId)) {
    return { ok: false, code: 'PF_E_DOMINATOR_VIOLATION', reason: `Capability "${capId}" is not bound to "${fact.type}"` };
  }
  if (registry && typeof registry.getCapability === 'function') {
    const cap = registry.getCapability(capId);
    if (!cap) return { ok: false, code: 'PF_E_DOMINATOR_VIOLATION', reason: `Unregistered capability "${capId}"` };
    if (cap.verifierDigest && fact?.epoch?.verifierDigest !== cap.verifierDigest) {
      return { ok: false, code: 'PF_E_VERIFIER_MISMATCH', reason: 'Fact verifierDigest mismatch' };
    }
  }
  return { ok: true };
}
const DEFAULT_IMPL_FACT_TYPES = new Set(['pf.impl.edited', 'pf.verify.code_ok', 'impl.completed', 'verify.passed']);
const DEFAULT_REVIEW_FACT_TYPES = new Set(['pf.review.approved', 'review.approved']);

export function checkSeparationOfDuties(run, facts = [], approvals = [], opts = {}) {
  if ((run?.lane ?? 'draft') !== 'integrate') return { ok: true };
  const implTypes = Array.isArray(opts?.implFactTypes) && opts.implFactTypes.length > 0
    ? new Set(opts.implFactTypes)
    : DEFAULT_IMPL_FACT_TYPES;
  const reviewTypes = Array.isArray(opts?.reviewFactTypes) && opts.reviewFactTypes.length > 0
    ? new Set(opts.reviewFactTypes)
    : DEFAULT_REVIEW_FACT_TYPES;
  const implFact = facts.find(
    (f) => f && f.verdict === 'verified' && f.lane === 'integrate' && implTypes.has(f.type)
  );
  if (!implFact) {
    return { ok: false, code: 'PF_E_SOD_MISSING_IMPL', reason: 'Integrate lane requires verified impl/verify fact' };
  }
  const implActor = implFact.proof?.actor ?? implFact.payload?.actor ?? null;
  const reviewFact = facts.find(
    (f) => f && f.verdict === 'verified' && f.lane === 'integrate' && reviewTypes.has(f.type)
  );
  if (reviewFact) {
    const revActor = reviewFact.proof?.actor ?? reviewFact.payload?.actor ?? null;
    if (implActor && revActor && implActor === revActor) {
      return { ok: false, code: 'PF_E_SOD_SELF_APPROVE', reason: 'Reviewer actor must differ from implementer' };
    }
    return { ok: true };
  }
  if (approvals.some((a) => a && a.kind === 'approval' && !a.revoked_at && (!implActor || a.issued_by !== implActor))) {
    return { ok: true };
  }
  return { ok: false, code: 'PF_E_SOD_MISSING_REVIEW', reason: 'Integrate lane requires independent review or human approval' };
}

export function listActiveApprovals(store, runId) {
  const rows = store.db
    .prepare(
      'SELECT authority_id, kind, workspace_id, run_id, scope_json, issued_by, revoked_at, expires_at FROM authorities WHERE run_id = ? AND kind IN (?, ?) AND revoked_at IS NULL'
    )
    .all(runId, 'approval', 'waiver');
  const now = Date.now();
  return rows
    .map((r) => normalizeRow(r))
    .filter((r) => r && Date.parse(String(r.expires_at)) > now)
    .map((r) => ({ ...r, scope: parseJson(r.scope_json, {}) }));
}

export function checkMonotonicAiOnly(proposal) {
  if (!isPlainObject(proposal) || typeof proposal.action !== 'string') {
    return { ok: false, code: 'PF_E_PROPOSAL_FORBIDDEN', reason: 'Proposal must include a typed action' };
  }
  if (!ALLOWED_PROPOSAL_ACTIONS.has(proposal.action)) {
    return { ok: false, code: 'PF_E_PROPOSAL_FORBIDDEN', reason: `Action "${proposal.action}" is not allowed via pf_propose` };
  }
  return { ok: true };
}

export function checkBaseRefPinning(changedPaths = [], registeredVerifierPaths = []) {
  const normChanged = new Set(changedPaths.map((p) => String(p).split('\\').join('/')));
  const touchedPaths = registeredVerifierPaths
    .map((p) => String(p).split('\\').join('/'))
    .filter((vp) => normChanged.has(vp));
  return { violated: touchedPaths.length > 0, touchedPaths };
}

export function issueAuthority(store, opts) {
  if (!isPlainObject(opts)) throw makeError('PF_E_INVALID_AUTHORITY', 'Authority options must be a plain object');
  const kind = opts.kind;
  if (!VALID_AUTHORITY_KINDS.has(kind)) throw makeError('PF_E_INVALID_AUTHORITY', `Invalid authority kind: ${String(kind)}`);
  const workspaceId = opts.workspaceId ?? null;
  if (kind !== 'session' && !workspaceId) {
    throw makeError('PF_E_WORKSPACE_REQUIRED', `Authority kind "${kind}" requires workspaceId`);
  }
  const issuedBy = typeof opts.issuedBy === 'string' && opts.issuedBy.trim().length > 0 ? opts.issuedBy.trim() : 'human';
  const ttlMs = Math.max(1000, Number(opts.ttlMs ?? 300_000));
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = sha256Hex(rawToken);
  const nonce = typeof opts.nonce === 'string' && opts.nonce.length > 0 ? opts.nonce : crypto.randomBytes(16).toString('hex');
  const authorityId = `auth_${crypto.randomBytes(12).toString('hex')}`;
  const nowMs = Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + ttlMs).toISOString();
  const scopeJson = canonicalJson(isPlainObject(opts.scope) ? opts.scope : {});
  withImmediateTx(store, () => {
    store.db
      .prepare(
        'INSERT INTO authorities(authority_id, token_hash, kind, workspace_id, run_id, nonce, scope_json, issued_by, consumed_at, revoked_at, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)'
      )
      .run(authorityId, tokenHash, kind, workspaceId, opts.runId ?? null, nonce, scopeJson, issuedBy, expiresAt, createdAt);
  });
  return { authorityId, rawToken, nonce, expiresAt };
}

export function revokeAuthority(store, authorityId) {
  return withImmediateTx(store, () => {
    const info = store.db
      .prepare('UPDATE authorities SET revoked_at = ? WHERE authority_id = ? AND revoked_at IS NULL')
      .run(new Date().toISOString(), authorityId);
    return Number(info.changes) > 0;
  });
}

export function verifyAuthorityToken(store, rawToken) {
  if (typeof rawToken !== 'string' || rawToken.length === 0) return { ok: false, reason: 'Missing authority token' };
  const row = normalizeRow(
    store.db
      .prepare('SELECT authority_id, kind, workspace_id, run_id, nonce, scope_json, issued_by, consumed_at, revoked_at, expires_at FROM authorities WHERE token_hash = ?')
      .get(sha256Hex(rawToken))
  );
  if (!row) return { ok: false, reason: 'Authority token not found' };
  if (row.revoked_at !== null) return { ok: false, reason: 'Authority token revoked' };
  if (Date.parse(String(row.expires_at)) <= Date.now()) return { ok: false, reason: 'Authority token expired' };
  return {
    ok: true,
    authority: {
      authorityId: row.authority_id,
      kind: row.kind,
      workspaceId: row.workspace_id,
      runId: row.run_id,
      nonce: row.nonce,
      scope: JSON.parse(row.scope_json || '{}'),
      issuedBy: row.issued_by,
      consumedAt: row.consumed_at,
      expiresAt: row.expires_at,
    },
  };
}

export function consumeAuthorityByNonce(store, nonce, expectedChallengeHash) {
  if (typeof nonce !== 'string' || nonce.length === 0) return { ok: false, reason: 'Missing nonce' };
  return withImmediateTx(store, () => {
    const row = normalizeRow(
      store.db.prepare('SELECT authority_id, scope_json, consumed_at, revoked_at, expires_at FROM authorities WHERE nonce = ?').get(nonce)
    );
    if (!row) return { ok: false, reason: 'Authority nonce not found' };
    if (row.revoked_at !== null) return { ok: false, reason: 'Authority has been revoked' };
    if (row.consumed_at !== null) return { ok: false, reason: 'Authority nonce already consumed' };
    if (Date.parse(String(row.expires_at)) <= Date.now()) return { ok: false, reason: 'Authority has expired' };
    const scope = JSON.parse(row.scope_json || '{}');
    if (expectedChallengeHash !== undefined && expectedChallengeHash !== null) {
      if (!Object.hasOwn(scope, 'challengeHash') || scope.challengeHash !== expectedChallengeHash) {
        return { ok: false, reason: 'Challenge tuple hash mismatch' };
      }
    }
    const info = store.db
      .prepare('UPDATE authorities SET consumed_at = ? WHERE authority_id = ? AND consumed_at IS NULL AND revoked_at IS NULL')
      .run(new Date().toISOString(), row.authority_id);
    return Number(info.changes) === 1
      ? { ok: true, authorityId: row.authority_id }
      : { ok: false, reason: 'Concurrent authority consumption detected' };
  });
}

function hydrateInterrupt(row) {
  if (!row) return null;
  return {
    interruptId: row.interrupt_id,
    workspaceId: row.workspace_id,
    runId: row.run_id,
    kind: row.kind,
    shortCode: row.short_code,
    dedupKey: row.dedup_key,
    challengeTuple: JSON.parse(row.challenge_tuple_json),
    machineTruth: JSON.parse(row.machine_truth_json),
    aiClaim: JSON.parse(row.ai_claim_json),
    status: row.status,
    resolvedAuthorityId: row.resolved_authority_id,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

export function createInterrupt(store, input) {
  if (!isPlainObject(input)) throw makeError('PF_E_INVALID_INTERRUPT', 'Interrupt input must be a plain object');
  if (!VALID_INTERRUPT_KINDS.has(input.kind)) {
    throw makeError('PF_E_INVALID_INTERRUPT', `Unsupported interrupt kind: ${String(input.kind)}`);
  }
  const dedupKey = String(input.dedupKey ?? `${input.kind}:${input.runId}`);
  return withImmediateTx(store, () => {
    const existing = normalizeRow(
      store.db.prepare('SELECT interrupt_id, short_code FROM interrupts WHERE run_id = ? AND status = ? AND dedup_key = ?').get(input.runId, 'pending', dedupKey)
    );
    if (existing) {
      throw makeError('PF_E_DUPLICATE_INTERRUPT', `Pending interrupt already exists for "${dedupKey}" (${existing.short_code})`);
    }
    const interruptId = `int_${crypto.randomBytes(12).toString('hex')}`;
    const shortCode = generateShortCode();
    const createdAt = new Date().toISOString();
    const challengeTuple = {
      ...(isPlainObject(input.challengeTuple) ? input.challengeTuple : { runId: input.runId, kind: input.kind }),
      nonce: input.challengeTuple?.nonce || crypto.randomBytes(16).toString('hex'),
      expiresAt: input.challengeTuple?.expiresAt || new Date(Date.now() + 900_000).toISOString(),
    };
    store.db
      .prepare(
        'INSERT INTO interrupts(interrupt_id, workspace_id, run_id, kind, short_code, dedup_key, challenge_tuple_json, machine_truth_json, ai_claim_json, status, resolved_authority_id, created_at, resolved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, \'pending\', NULL, ?, NULL)'
      )
      .run(
        interruptId,
        input.workspaceId,
        input.runId,
        input.kind,
        shortCode,
        dedupKey,
        canonicalJson(challengeTuple),
        canonicalJson(isPlainObject(input.machineTruth) ? input.machineTruth : {}),
        canonicalJson(isPlainObject(input.aiClaim) ? input.aiClaim : {}),
        createdAt
      );
    store.db.prepare('UPDATE runs SET status = ?, updated_at = ? WHERE run_id = ?').run('awaiting_human', createdAt, input.runId);
    appendRunEvent(store, input.runId, 'interrupt_created', { interruptId, shortCode, kind: input.kind, dedupKey });
    return hydrateInterrupt(normalizeRow(store.db.prepare('SELECT * FROM interrupts WHERE interrupt_id = ?').get(interruptId)));
  });
}

export function listPendingInterrupts(store, filter = {}) {
  let rows;
  if (filter.runId) {
    rows = store.db.prepare('SELECT * FROM interrupts WHERE run_id = ? AND status = ? ORDER BY created_at ASC').all(filter.runId, 'pending');
  } else if (filter.workspaceId) {
    rows = store.db.prepare('SELECT * FROM interrupts WHERE workspace_id = ? AND status = ? ORDER BY created_at ASC').all(filter.workspaceId, 'pending');
  } else {
    rows = store.db.prepare('SELECT * FROM interrupts WHERE status = ? ORDER BY created_at ASC').all('pending');
  }
  return rows.map((r) => hydrateInterrupt(normalizeRow(r)));
}

export function resolveInterruptWithApproval(store, shortCode, decision) {
  const outcome = withImmediateTx(store, () => {
    const row = normalizeRow(store.db.prepare('SELECT * FROM interrupts WHERE short_code = ?').get(shortCode));
    if (!row) throw makeError('PF_E_INTERRUPT_NOT_FOUND', `Interrupt shortCode not found: ${shortCode}`);
    if (row.status !== 'pending') throw makeError('PF_E_INTERRUPT_RESOLVED', `Interrupt ${shortCode} is already ${row.status}`);
    const challengeTuple = JSON.parse(row.challenge_tuple_json);
    const now = new Date().toISOString();
    if (challengeTuple.expiresAt && Date.parse(String(challengeTuple.expiresAt)) <= Date.now()) {
      store.db.prepare('UPDATE interrupts SET status = ?, resolved_at = ? WHERE interrupt_id = ?').run('expired', now, row.interrupt_id);
      const remaining = normalizeRow(
        store.db.prepare('SELECT COUNT(*) AS cnt FROM interrupts WHERE run_id = ? AND status = ?').get(row.run_id, 'pending')
      );
      if (!remaining || Number(remaining.cnt) === 0) {
        store.db.prepare('UPDATE runs SET status = ?, updated_at = ? WHERE run_id = ? AND status = ?').run('active', now, row.run_id, 'awaiting_human');
      }
      appendRunEvent(store, row.run_id, 'interrupt_expired', { interruptId: row.interrupt_id, shortCode: row.short_code });
      return { expired: true };
    }
    const approved = Boolean(decision?.approved);
    const actor = typeof decision?.actor === 'string' && decision.actor.trim().length > 0 ? decision.actor.trim() : 'human';
    const reason = typeof decision?.reason === 'string' ? decision.reason : '';
    let authority;
    if (approved) {
      authority = issueAuthority(store, {
        kind: row.kind === 'waiver' ? 'waiver' : 'approval',
        workspaceId: row.workspace_id,
        runId: row.run_id,
        nonce: challengeTuple.nonce,
        scope: {
          interruptId: row.interrupt_id,
          shortCode: row.short_code,
          kind: row.kind,
          challengeHash: computeChallengeHash(challengeTuple),
          challengeTuple,
          reason,
        },
        issuedBy: actor,
        ttlMs: 900_000,
      });
      store.db
        .prepare('UPDATE interrupts SET status = ?, resolved_authority_id = ?, resolved_at = ? WHERE interrupt_id = ?')
        .run('approved', authority.authorityId, now, row.interrupt_id);
      const remaining = normalizeRow(
        store.db.prepare('SELECT COUNT(*) AS cnt FROM interrupts WHERE run_id = ? AND status = ?').get(row.run_id, 'pending')
      );
      if (!remaining || Number(remaining.cnt) === 0) {
        store.db.prepare('UPDATE runs SET status = ?, updated_at = ? WHERE run_id = ? AND status = ?').run('active', now, row.run_id, 'awaiting_human');
      }
      appendRunEvent(store, row.run_id, 'interrupt_approved', {
        interruptId: row.interrupt_id, shortCode: row.short_code, authorityId: authority.authorityId, actor, reason,
      });
    } else {
      store.db.prepare('UPDATE interrupts SET status = ?, resolved_at = ? WHERE interrupt_id = ?').run('denied', now, row.interrupt_id);
      appendRunEvent(store, row.run_id, 'interrupt_denied', { interruptId: row.interrupt_id, shortCode: row.short_code, actor, reason });
    }
    const updated = hydrateInterrupt(normalizeRow(store.db.prepare('SELECT * FROM interrupts WHERE interrupt_id = ?').get(row.interrupt_id)));
    return authority ? { interrupt: updated, authority } : { interrupt: updated };
  });
  if (outcome.expired) {
    throw makeError('PF_E_INTERRUPT_EXPIRED', `Interrupt ${shortCode} has expired`);
  }
  return outcome;
}

function getRunFailingPaths(store, run, proposal) {
  const failing = new Set();
  if (Array.isArray(proposal.failingPaths)) {
    for (const p of proposal.failingPaths) failing.add(String(p).split('\\').join('/'));
  }
  const rows = store.db.prepare('SELECT subject, payload_json FROM facts WHERE run_id = ? AND verdict = ?').all(run.run_id, 'failed');
  for (let i = 0; i < rows.length; i += 1) {
    const row = normalizeRow(rows[i]);
    if (!row) continue;
    if (row.subject) failing.add(String(row.subject).split('\\').join('/'));
    try {
      const payload = JSON.parse(row.payload_json || '{}');
      if (Array.isArray(payload.failedFiles)) {
        for (const f of payload.failedFiles) failing.add(String(f).split('\\').join('/'));
      }
    } catch {
      // Ignore malformed payload.
    }
  }
  return failing;
}

export function validateProposal(store, run, spec, proposal, registry) {
  const mono = checkMonotonicAiOnly(proposal);
  if (!mono.ok) return { accepted: false, code: mono.code, reason: mono.reason };
  const action = proposal.action;
  if (action === 'insert_before') {
    const { targetNodeId, nodeId, capabilityId } = proposal;
    if (!targetNodeId || !nodeId || !capabilityId) {
      return { accepted: false, code: 'PF_E_INVALID_PROPOSAL', reason: 'insert_before requires targetNodeId, nodeId, capabilityId' };
    }
    if (typeof capabilityId !== 'string' || capabilityId.startsWith('exec://')) {
      return { accepted: false, code: 'PF_E_INLINE_EXEC_FORBIDDEN', reason: 'Inline exec:// commands are forbidden in pf_propose' };
    }
    const cap = registry && typeof registry.getCapability === 'function' ? registry.getCapability(capabilityId) : null;
    if (!cap) return { accepted: false, code: 'PF_E_UNKNOWN_CAPABILITY', reason: `Capability "${capabilityId}" is not registered` };
    if (cap.id.startsWith('exec://') && cap.effect === 'read') {
      return { accepted: false, code: 'PF_E_EXEC_READ_FORBIDDEN', reason: 'exec:// capability cannot declare read effect' };
    }
    if (!isPlainObject(spec?.nodes) || !Object.hasOwn(spec.nodes, targetNodeId) || spec.nodes[targetNodeId] === null) {
      return { accepted: false, code: 'PF_E_UNKNOWN_NODE', reason: `Target node "${targetNodeId}" does not exist` };
    }
    if (Object.hasOwn(spec.nodes, nodeId) && spec.nodes[nodeId] !== null) {
      return { accepted: false, code: 'PF_E_NODE_EXISTS', reason: `Cannot overwrite existing node "${nodeId}"` };
    }
    const existingDeps = Array.isArray(spec.nodes[targetNodeId].dependsOn) ? [...spec.nodes[targetNodeId].dependsOn] : [];
    const patch = {
      nodes: {
        [nodeId]: { capabilityId, dependsOn: existingDeps, emits: cap.emits ? [...cap.emits] : [] },
        [targetNodeId]: { dependsOn: [...existingDeps, nodeId] },
      },
    };
    validateAndSortGraph(applyMergePatch(spec, patch));
    const nextOverride = applyMergePatch(JSON.parse(run.graph_override_json || '{}'), patch);
    const updatedGraphVersion = `${spec.version || '1.0.0'}+prop.${sha256Hex(canonicalJson(nextOverride)).slice(0, 8)}`;
    withImmediateTx(store, () => {
      store.db
        .prepare('UPDATE runs SET graph_override_json = ?, updated_at = ? WHERE run_id = ?')
        .run(canonicalJson(nextOverride), new Date().toISOString(), run.run_id);
      appendRunEvent(store, run.run_id, 'proposal_insert_before', { targetNodeId, nodeId, capabilityId, updatedGraphVersion });
    });
    return { accepted: true, updatedGraphVersion, reason: `Inserted "${nodeId}" before "${targetNodeId}"` };
  }
  if (action === 'escalate_risk') {
    const nextRisk = proposal.riskTier;
    if (nextRisk !== 'standard' && nextRisk !== 'high') {
      return { accepted: false, code: 'PF_E_INVALID_RISK_TIER', reason: 'escalate_risk supports only "standard" or "high"' };
    }
    const currentOrder = RISK_ORDER[run.risk_tier] ?? 1;
    const nextOrder = RISK_ORDER[nextRisk];
    if (nextOrder <= currentOrder) {
      return { accepted: false, code: 'PF_E_RISK_DOWNGRADE_FORBIDDEN', reason: `Cannot change risk tier from "${run.risk_tier}" to "${nextRisk}"` };
    }
    const nextPeak = nextOrder > (RISK_ORDER[run.peak_risk_tier] ?? currentOrder) ? nextRisk : run.peak_risk_tier;
    withImmediateTx(store, () => {
      store.db
        .prepare('UPDATE runs SET risk_tier = ?, peak_risk_tier = ?, updated_at = ? WHERE run_id = ?')
        .run(nextRisk, nextPeak, new Date().toISOString(), run.run_id);
      appendRunEvent(store, run.run_id, 'proposal_escalate_risk', { from: run.risk_tier, to: nextRisk, peakRiskTier: nextPeak, reason: proposal.reason ?? '' });
    });
    return { accepted: true, riskTier: nextRisk, peakRiskTier: nextPeak, reason: `Escalated risk tier to "${nextRisk}"` };
  }
  if (action === 'split_run') {
    const paths = Array.isArray(proposal.paths) ? proposal.paths.map((p) => String(p).split('\\').join('/')) : [];
    if (paths.length === 0) return { accepted: false, code: 'PF_E_INVALID_PROPOSAL', reason: 'split_run requires non-empty paths array' };
    const failingPaths = getRunFailingPaths(store, run, proposal);
    const droppedFailing = paths.filter((p) => failingPaths.has(p));
    if (droppedFailing.length > 0) {
      const approvals = listActiveApprovals(store, run.run_id);
      const hasSplitApproval = approvals.some(
        (a) => a.kind === 'approval' && a.scope?.kind === 'split_drop_failing'
          && canonicalJson(a.scope?.challengeTuple?.droppedFailing || []) === canonicalJson(droppedFailing)
      );
      if (!hasSplitApproval) {
        const intr = createInterrupt(store, {
          workspaceId: run.workspace_id,
          runId: run.run_id,
          kind: 'split_drop_failing',
          dedupKey: `split_drop_failing:${sha256Hex(canonicalJson(droppedFailing)).slice(0, 12)}`,
          challengeTuple: { runId: run.run_id, action: 'split_run', droppedFailing },
          machineTruth: { failingPaths: [...failingPaths], droppedFailing, parentPeakRiskTier: run.peak_risk_tier },
          aiClaim: { paths, reason: proposal.reason ?? '' },
        });
        return {
          accepted: false,
          interrupt: { interruptId: intr.interruptId, shortCode: intr.shortCode, kind: intr.kind },
          reason: 'Splitting failing paths requires explicit human approval',
        };
      }
    }
    const newRunId = `run_${crypto.randomBytes(10).toString('hex')}`;
    const childSnap = parseJson(run.frozen_snapshot_json, {});
    if (isPlainObject(childSnap)) {
      for (const k of ['sessionBindings', 'orientDelivered', 'artifactReadRanges', 'lastHostWriteAt', 'lastCheckAt']) delete childSnap[k];
    }
    withImmediateTx(store, () => {
      const now = new Date().toISOString();
      store.db
        .prepare(
          'INSERT INTO runs(run_id, workspace_id, workflow_id, lane, isolation_mode, risk_tier, peak_risk_tier, status, claim_epoch, base_ref_oid, policy_ref_oid, parent_run_id, graph_override_json, frozen_snapshot_json, scoped_paths_json, worktree_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, \'active\', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(newRunId, run.workspace_id, run.workflow_id, run.lane, run.isolation_mode, run.peak_risk_tier, run.peak_risk_tier, run.base_ref_oid, run.policy_ref_oid, run.run_id, run.graph_override_json || '{}', canonicalJson(childSnap), canonicalJson(paths), run.worktree_path ?? null, now, now);
      appendRunEvent(store, run.run_id, 'proposal_split_run', { newRunId, paths, inheritedPeakRiskTier: run.peak_risk_tier });
      appendRunEvent(store, newRunId, 'run_split_created', { parentRunId: run.run_id, paths, peakRiskTier: run.peak_risk_tier });
    });
    return { accepted: true, newRunId, peakRiskTier: run.peak_risk_tier, scopedPaths: paths, reason: `Created child run "${newRunId}"` };
  }
  if (action === 'waiver') {
    const { invariantId, scopeDigest, reason } = proposal;
    if (!invariantId || !scopeDigest) {
      return { accepted: false, code: 'PF_E_INVALID_PROPOSAL', reason: 'waiver requires invariantId and scopeDigest' };
    }
    const targetInv = (Array.isArray(spec?.invariants) ? spec.invariants : []).find((inv) => inv && inv.id === invariantId);
    if (!targetInv || targetInv.waivable !== true) {
      return { accepted: false, code: 'PF_E_INVARIANT_NOT_WAIVABLE', reason: `Invariant "${invariantId}" is not waivable` };
    }
    let policyDigest = typeof proposal.policyDigest === 'string' && proposal.policyDigest.length > 0
      ? proposal.policyDigest
      : '';
    if (!policyDigest) {
      const wsRow = normalizeRow(
        store.db.prepare('SELECT policy_digest FROM workspaces WHERE workspace_id = ?').get(run.workspace_id)
      );
      policyDigest = typeof wsRow?.policy_digest === 'string' ? wsRow.policy_digest : '';
    }
    const challengeTuple = {
      repoId: run.workspace_id,
      runId: run.run_id,
      action: 'waiver',
      invariantId,
      targetBranch: proposal.targetBranch ?? 'main',
      baseRefOid: run.base_ref_oid ?? null,
      policyRefOid: run.policy_ref_oid ?? null,
      headShas: isPlainObject(proposal.headShas) ? proposal.headShas : {},
      treeDigests: isPlainObject(proposal.treeDigests) ? proposal.treeDigests : {},
      policyDigest,
      nonce: crypto.randomBytes(16).toString('hex'),
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
    };
    try {
      const intr = createInterrupt(store, {
        workspaceId: run.workspace_id,
        runId: run.run_id,
        kind: 'waiver',
        dedupKey: `waiver:${invariantId}:${scopeDigest}`,
        challengeTuple,
        machineTruth: {
          invariantId, factType: targetInv.factType, capabilityId: targetInv.capabilityId,
          lane: run.lane, isolationMode: run.isolation_mode, baseRefOid: run.base_ref_oid,
          policyRefOid: run.policy_ref_oid, scopeDigest,
        },
        aiClaim: { reason: reason ?? '', scopeDigest },
      });
      return {
        accepted: false,
        interrupt: { interruptId: intr.interruptId, shortCode: intr.shortCode, kind: intr.kind },
        reason: `Waiver pending human approval (${intr.shortCode})`,
      };
    } catch (err) {
      if (err && err.code === 'PF_E_DUPLICATE_INTERRUPT') {
        return { accepted: false, code: 'PF_E_DUPLICATE_WAIVER', reason: err.message };
      }
      throw err;
    }
  }
  if (action === 'abort_run') {
    const reason = typeof proposal.reason === 'string' && proposal.reason.trim() ? proposal.reason.trim() : 'Aborted via pf_propose';
    withImmediateTx(store, () => {
      const now = new Date().toISOString();
      store.db.prepare("UPDATE runs SET status = 'aborted', updated_at = ? WHERE run_id = ?").run(now, run.run_id);
      appendRunEvent(store, run.run_id, 'run_aborted', { reason, source: 'pf_propose' });
    });
    return { accepted: true, status: 'aborted', runId: run.run_id, reason };
  }
  return { accepted: false, code: 'PF_E_PROPOSAL_FORBIDDEN', reason: 'Unsupported proposal action' };
}