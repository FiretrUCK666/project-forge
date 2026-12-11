// Core kernel run execution engine: run lookup/creation, epoch construction,
// backward shortest-path planning, predicate-aware completion checks, and pf_run execution.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObj, isSafeId, parseJson, sha256Hex } from './primitives.mjs';
import { appendRunEvent, attachWorkspaceRoot, canonicalJson, normalizeRow, withImmediateTx } from './store.mjs';
import { emitFact, isFactSatisfyingInvariant, listRunFacts } from './facts.mjs';
import { computeDownstreamClosure, computeStepKey, evaluatePredicate, getAllowedScopeModesForLane, projectCapabilityLease, recordFailureAndCheckStagnation, resetStagnationWithHypothesis, validateAndSortGraph } from './graph.mjs';
import { checkBaseRefPinning, checkDominatorInvariant, checkSeparationOfDuties, computeChallengeHash, consumeAuthorityByNonce, createInterrupt, listActiveApprovals, listPendingInterrupts } from './policy.mjs';
import { evaluateRules, resolveEffectiveRules } from './rules.mjs';
import { loadWorkflowSpec, workflowExists } from './workflows.mjs';
import { probeWorkspaceDir, resolveAttachedWorkspaceId, runGitReadOnly } from './workspace-probe.mjs';
import { applySessionBinding, findActiveRunBySession, requiresCoordinatorIsolation } from './session-guard.mjs';
const POST_HOOK_TTL_MS = 10 * 60 * 1000;

export function toolOk(payload) { return { content: [{ type: 'text', text: JSON.stringify(payload) }], structuredContent: payload }; }
export function toolError(code, message, remediation = '') { return { isError: true, content: [{ type: 'text', text: JSON.stringify({ code, message, remediation }) }] }; }

export const specForRun = (ctx, run) => loadWorkflowSpec({
  pfHome: ctx.pfHome, defaultsDir: ctx.defaultsDir,
  workflowId: run.workflow_id, lane: run.lane, graphOverrideJson: run.graph_override_json,
});

export function planShortestPath(spec, registry, satisfiedFacts, targetNodeId) {
  const sortedIds = validateAndSortGraph(spec);
  const satisfied = satisfiedFacts instanceof Set ? satisfiedFacts : new Set(satisfiedFacts ?? []);
  const producers = new Map();
  for (const id of sortedIds) {
    for (const ft of Array.isArray(spec.nodes[id]?.emits) ? spec.nodes[id].emits : []) {
      if (!producers.has(ft)) producers.set(ft, []);
      producers.get(ft).push(id);
    }
  }
  const targets = targetNodeId ? [targetNodeId] : sortedIds.filter((id) => !sortedIds.some((other) => (spec.nodes[other]?.dependsOn ?? []).includes(id)));
  const visited = new Set(), ordered = [], blockedBy = new Set();
  function visit(nodeId) {
    if (visited.has(nodeId)) return;
    const node = spec.nodes[nodeId];
    if (!node) { blockedBy.add(`missing_node:${nodeId}`); return; }
    visited.add(nodeId);
    const emits = Array.isArray(node.emits) ? node.emits : [];
    if (emits.length > 0 && emits.every((f) => satisfied.has(f))) return;
    for (const dep of node.dependsOn ?? []) visit(dep);
    for (const req of node.requiredFacts ?? []) {
      if (satisfied.has(req.fact)) continue;
      const prod = producers.get(req.fact);
      if (prod && prod.length > 0) visit(prod[0]); else blockedBy.add(`missing_producer:${req.fact}`);
    }
    if (registry && typeof registry.hasCapability === 'function' && node.capabilityId && !registry.hasCapability(node.capabilityId)) blockedBy.add(`unregistered_capability:${node.capabilityId}`);
    ordered.push({ nodeId, capabilityId: node.capabilityId ?? null, emits, requires: (node.requiredFacts ?? []).map((r) => r.fact) });
  }
  for (const t of targets) visit(t);
  return { satisfied: ordered.length === 0 && blockedBy.size === 0, shortestPath: ordered, blockedBy: [...blockedBy] };
}

export function derivePostHookOnline(run) {
  if (!run || typeof run.last_post_hook_at !== 'string' || !run.last_post_hook_at) return false;
  const ts = Date.parse(run.last_post_hook_at);
  return Number.isFinite(ts) && Date.now() - ts <= POST_HOOK_TTL_MS;
}

export function deriveEnforcementGrade(run) {
  if (process.env.PF_OS_SANDBOX === '1') return 'sandbox_lock';
  if (derivePostHookOnline(run)) return 'hook_guard';
  return 'mcp_advisory';
}

function resolveEffectiveSessionKey(args = {}, meta = {}) {
  const raw = meta?.mcpMetaSessionId ?? args.sessionKey ?? meta?.envSessionId ?? process.env.PF_SESSION_ID ?? meta?.shimSessionId ?? null;
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : null;
}

export function findOrCreateRun(store, args, meta = {}, ctx = null) {
  if (args.runId) {
    const row = normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(args.runId));
    if (!row) return { error: ['PF_E_RUN_NOT_FOUND', `Run not found: ${args.runId}`, 'Call pf_orient with workspacePath to start a run.'] };
    const reqKey = resolveEffectiveSessionKey(args, meta);
    if (reqKey && args.role) {
      const snap = parseJson(row.frozen_snapshot_json, {});
      const bound = applySessionBinding(snap, reqKey, args.role);
      if (!bound.ok) return { error: bound.error };
      if (bound.changed) {
        withImmediateTx(store, () => {
          store.db.prepare('UPDATE runs SET frozen_snapshot_json = ?, updated_at = ? WHERE run_id = ?')
            .run(canonicalJson(bound.frozenSnap), new Date().toISOString(), row.run_id);
        });
        row.frozen_snapshot_json = canonicalJson(bound.frozenSnap);
      }
    }
    return { run: row };
  }
  let wsRow = null, workspaceProbe = null;
  if (args.workspacePath) {
    const hit = resolveAttachedWorkspaceId(store, args.workspacePath);
    if (hit) wsRow = normalizeRow(store.db.prepare('SELECT * FROM workspaces WHERE workspace_id = ?').get(hit.workspaceId));
    else if (args.autoAttach === true) {
      const probe = probeWorkspaceDir(args.workspacePath);
      if (!probe.ok) return { error: ['PF_E_DIR_NOT_FOUND', probe.error || `Directory not found: ${args.workspacePath}`, 'Pass an existing local directory as workspacePath.'] };
      const att = attachWorkspaceRoot(store, { rootRealpath: probe.rootRealpath, gitCommonDirRealpath: probe.gitCommonDirRealpath, isGitRepo: probe.isGitRepo, name: probe.name, config: { ecosystems: probe.ecosystems, candidateScripts: probe.candidateScripts } });
      wsRow = normalizeRow(store.db.prepare('SELECT * FROM workspaces WHERE workspace_id = ?').get(att.workspaceId));
      workspaceProbe = { newlyAttached: true, workspaceId: att.workspaceId, rootRealpath: probe.rootRealpath, name: probe.name, isGitRepo: probe.isGitRepo, ecosystems: probe.ecosystems, candidateScripts: probe.candidateScripts.slice(0, 12), suggestedSlots: probe.suggestedSlots };
    }
  } else {
    wsRow = normalizeRow(store.db.prepare('SELECT * FROM workspaces ORDER BY updated_at DESC LIMIT 1').get());
  }
  if (!wsRow) return { error: ['PF_E_WORKSPACE_NOT_ATTACHED', 'No attached workspace matches the request', 'Run `pf attach` or pass `autoAttach: true` to pf_orient.'] };
  const sessionKey = resolveEffectiveSessionKey(args, meta);
  const wsCfg = parseJson(wsRow.config_json, {});
  const reqWf = typeof args.workflowId === 'string' && args.workflowId.trim() ? args.workflowId.trim() : null;
  const configuredWf = typeof wsCfg.workflowId === 'string' && wsCfg.workflowId.trim() ? wsCfg.workflowId.trim() : null;
  const effectiveWf = reqWf || configuredWf;
  const reqLane = args.lane === 'integrate' || args.lane === 'draft' ? args.lane : null;
  if (reqWf && !isSafeId(reqWf)) return { error: ['PF_E_INVALID_WORKFLOW', `Invalid workflowId: ${reqWf}`, 'Provide a safe workflow identifier without path separators.'] };
  if (reqWf && ctx && !workflowExists({ pfHome: ctx.pfHome, defaultsDir: ctx.defaultsDir, workflowId: reqWf })) return { error: ['PF_E_WORKFLOW_NOT_FOUND', `Workflow not found: ${reqWf}`, 'Choose an installed factory or user workflow template.'] };
  const probedWf = effectiveWf && ctx ? loadWorkflowSpec({ pfHome: ctx.pfHome, defaultsDir: ctx.defaultsDir, workflowId: effectiveWf, lane: wsRow.default_lane || 'draft' }) : null;
  if (args.forceNewRun !== true) {
    const activeRuns = store.db.prepare('SELECT * FROM runs WHERE workspace_id = ? AND status IN (?, ?) ORDER BY updated_at DESC').all(wsRow.workspace_id, 'active', 'awaiting_human').map(normalizeRow);
    let activeRun = sessionKey
      ? activeRuns.find((r) => r.session_key === sessionKey || Object.hasOwn(parseJson(r.frozen_snapshot_json, {})?.sessionBindings || {}, sessionKey))
      : activeRuns.find((r) => r.session_key === null);
    if (!activeRun && (args.role === 'reviewer' || args.role === 'implementer')) {
      if (activeRuns.length === 0) {
        if (args.role === 'reviewer') return { waiting: true, workspace: wsRow, ...(workspaceProbe ? { workspaceProbe } : {}) };
      } else if (activeRuns.length === 1) {
        const cand = activeRuns[0];
        const candSpec = ctx ? loadWorkflowSpec({ pfHome: ctx.pfHome, defaultsDir: ctx.defaultsDir, workflowId: cand.workflow_id, lane: cand.lane, graphOverrideJson: cand.graph_override_json }) : null;
        const hasRole = args.role === 'reviewer' || cand.lane === 'integrate' || Object.values(candSpec?.nodes || {}).some((n) => n?.role === args.role);
        if (hasRole) activeRun = cand;
      } else {
        return { error: ['PF_E_AMBIGUOUS_SESSION', 'Multiple active runs in workspace; pass explicit runId to join as subagent.', 'Inspect runs via pf doctor or pass runId.'] };
      }
    }
    if (activeRun && sessionKey && args.role) {
      const snap = parseJson(activeRun.frozen_snapshot_json, {});
      const bound = applySessionBinding(snap, sessionKey, args.role);
      if (!bound.ok) return { error: bound.error };
      if (bound.changed) {
        withImmediateTx(store, () => {
          store.db.prepare('UPDATE runs SET frozen_snapshot_json = ?, updated_at = ? WHERE run_id = ?')
            .run(canonicalJson(bound.frozenSnap), new Date().toISOString(), activeRun.run_id);
        });
        activeRun.frozen_snapshot_json = canonicalJson(bound.frozenSnap);
      }
    }
    if (activeRun && (!reqLane || reqLane === activeRun.lane)) {
      if (reqWf && reqWf !== activeRun.workflow_id) {
        if (activeRun.status === 'awaiting_human') return { error: ['PF_E_WORKFLOW_DOWNGRADE', 'Cannot switch workflow while awaiting human decision', 'Resolve pending interrupt or use forceNewRun: true.'] };
        if (activeRun.lane === 'integrate') {
          const curSpec = ctx ? loadWorkflowSpec({ pfHome: ctx.pfHome, defaultsDir: ctx.defaultsDir, workflowId: activeRun.workflow_id, lane: 'integrate' }) : null;
          const nextInvs = new Set((probedWf?.invariants || []).map((x) => x.id));
          const dropsInv = (curSpec?.invariants || []).some((x) => !x.waivable && !nextInvs.has(x.id));
          if (wsRow.mode === 'team' || probedWf?.lane === 'draft' || reqWf === 'draft-quick' || dropsInv) {
            return { error: ['PF_E_WORKFLOW_DOWNGRADE', `Cannot downgrade active integrate workflow from ${activeRun.workflow_id} to ${reqWf}`, 'Use PATCH /api/runs/:runId/workflow with human authorization or forceNewRun: true.'] };
          }
        }
        withImmediateTx(store, () => {
          store.db.prepare('UPDATE runs SET workflow_id = ?, updated_at = ? WHERE run_id = ?').run(reqWf, new Date().toISOString(), activeRun.run_id);
          appendRunEvent(store, activeRun.run_id, 'run_workflow_switched', { from: activeRun.workflow_id, to: reqWf });
        });
        return { run: normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(activeRun.run_id)), workspace: wsRow, ...(workspaceProbe ? { workspaceProbe } : {}) };
      }
      return { run: activeRun, workspace: wsRow, ...(workspaceProbe ? { workspaceProbe } : {}) };
    }
  }
  const runId = `run_${crypto.randomBytes(10).toString('hex')}`;
  let lane = reqLane || (probedWf?.lane === 'integrate' || probedWf?.lane === 'draft' ? probedWf.lane : null) || wsRow.default_lane || 'draft';
  if (wsRow.mode === 'team' && lane === 'integrate' && (probedWf?.lane === 'draft' || reqWf === 'draft-quick')) {
    return { error: ['PF_E_WORKFLOW_DOWNGRADE', `Cannot run draft workflow ${reqWf} on team integrate lane`, 'Select an integrate workflow template.'] };
  }
  const isolationMode = lane === 'integrate' ? 'in-place-audited' : 'in-place-draft';
  const workflowId = effectiveWf || (lane === 'integrate' ? 'integrate-feature' : 'draft-quick');
  const now = new Date().toISOString();
  const wsRootRow = normalizeRow(store.db.prepare('SELECT root_realpath FROM workspace_roots WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 1').get(wsRow.workspace_id));
  const baseRefOid = wsRow.is_git_repo && wsRootRow?.root_realpath ? (runGitReadOnly(wsRootRow.root_realpath, ['rev-parse', 'HEAD']) || null) : null;
  const specObj = probedWf || (ctx ? loadWorkflowSpec({ pfHome: ctx.pfHome, defaultsDir: ctx.defaultsDir, workflowId, lane }) : null);
  const specDigest = specObj ? sha256Hex(canonicalJson(specObj)) : null;
  const frozenRules = resolveEffectiveRules(store, { workspaceId: wsRow.workspace_id });
  const initBindings = sessionKey && args.role ? { [sessionKey]: { role: args.role, boundAt: now } } : {};
  const frozenSnapshot = { frozenAt: now, rules: frozenRules, rulesDigest: sha256Hex(canonicalJson(frozenRules)), ...(specDigest ? { specDigest } : {}), spilledDocs: {}, ...(Object.keys(initBindings).length > 0 ? { sessionBindings: initBindings } : {}) };
  withImmediateTx(store, () => {
    store.db
      .prepare('INSERT INTO runs(run_id, workspace_id, workflow_id, lane, isolation_mode, risk_tier, peak_risk_tier, status, claim_epoch, base_ref_oid, policy_ref_oid, session_key, frozen_snapshot_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, \'standard\', \'standard\', \'active\', 1, ?, ?, ?, ?, ?, ?)')
      .run(runId, wsRow.workspace_id, workflowId, lane, isolationMode, baseRefOid, wsRow.policy_ref_oid ?? null, sessionKey, canonicalJson(frozenSnapshot), now, now);
    appendRunEvent(store, runId, 'run_created', { workspaceId: wsRow.workspace_id, lane, isolationMode, workflowId, sessionKey, baseRefOid });
  });
  return { run: normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(runId)), workspace: wsRow, ...(workspaceProbe ? { workspaceProbe } : {}) };
}

export function resolveEffectiveRoot(store, run) {
  if (typeof run?.worktree_path === 'string' && run.worktree_path.trim().length > 0) return run.worktree_path;
  const row = normalizeRow(store.db.prepare('SELECT root_realpath FROM workspace_roots WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 1').get(run.workspace_id));
  return row?.root_realpath || null;
}

export async function buildCurrentEpoch(store, run, registry = null, workspaceRoot = null, spec = null) {
  const ws = normalizeRow(store.db.prepare('SELECT policy_digest, policy_ref_oid FROM workspaces WHERE workspace_id = ?').get(run.workspace_id));
  const scopeMode = run.lane === 'integrate' ? 'exclude-non-code' : 'narrow-glob';
  const scopedGlobs = parseJson(run.scoped_paths_json, []);
  const factEpochFloors = parseJson(run.fact_epoch_floors_json, {});
  const frozenSnap = parseJson(run.frozen_snapshot_json, {});
  const specDigest = spec ? sha256Hex(canonicalJson(spec)) : (typeof frozenSnap?.specDigest === 'string' ? frozenSnap.specDigest : undefined);
  let scopeDigests = {};
  if (workspaceRoot && registry && typeof registry.getSandboxProvider === 'function') {
    const sp = registry.getSandboxProvider(run.isolation_mode) ?? registry.getSandboxProvider('in-place-audited') ?? registry.getSandboxProvider('in-place-draft');
    if (sp && typeof sp.computeScopeDigest === 'function') {
      try {
        const res = await sp.computeScopeDigest({ rootDir: workspaceRoot, scopeMode, scopeGlobs: Array.isArray(scopedGlobs) ? scopedGlobs : [] });
        if (res && typeof res.digest === 'string') scopeDigests = { [scopeMode]: res.digest };
      } catch {}
    }
  }
  return {
    lane: run.lane, isolationMode: run.isolation_mode, scopeMode, scopeDigests,
    policyDigest: ws?.policy_digest || 'default', baseRefOid: run.base_ref_oid ?? null,
    policyRefOid: run.policy_ref_oid ?? ws?.policy_ref_oid ?? null, rewindEpoch: Number(run.rewind_epoch ?? 0),
    factEpochFloors: isPlainObj(factEpochFloors) ? factEpochFloors : {},
    ...(specDigest ? { specDigest } : {}),
  };
}

export function getEffectiveSnapshotRules(store, run) {
  const frozenSnap = parseJson(run.frozen_snapshot_json, {});
  const snap = isPlainObj(frozenSnap) ? frozenSnap : {};
  return { frozenSnap: snap, rules: resolveEffectiveRules(store, { workspaceId: run.workspace_id, runId: run.run_id, frozenSnapshot: snap }) };
}

export function checkRunSatisfied(spec, facts, currentEpoch, run, pendingCount) {
  if (pendingCount > 0) return false;
  const lane = run?.lane || currentEpoch.lane;
  const sorted = validateAndSortGraph(spec);
  const allowedScopes = getAllowedScopeModesForLane(lane);
  const validPredFacts = facts.filter((f) => f && isFactSatisfyingInvariant(f, { factType: f.type, allowedScopeModes: allowedScopes, minKind: f.type?.startsWith('observed:') ? 'host-observed' : 'kernel-delivered' }, currentEpoch));
  const changedPaths = [...new Set([...Object.keys(parseJson(run?.edit_counts_json, {})), ...Object.keys(currentEpoch.scopeDigests || {})])];
  const predCtx = { fields: { lane, riskTier: run?.risk_tier ?? run?.riskTier ?? 'standard', isolationMode: run?.isolation_mode ?? run?.isolationMode ?? currentEpoch.isolationMode ?? 'in-place-draft' }, facts: validPredFacts, paths: changedPaths };
  const activeEmits = sorted.flatMap((id) => {
    const n = spec.nodes?.[id];
    if (!n || (n.when && !evaluatePredicate(n.when, predCtx))) return [];
    return Array.isArray(n.emits) ? n.emits : [];
  });
  const invByType = new Map((Array.isArray(spec?.invariants) ? spec.invariants : []).filter((i) => i?.factType).map((i) => [i.factType, i]));
  const reqTypes = new Set([...activeEmits, ...invByType.keys()]);
  if (reqTypes.size === 0) return false;
  const nodes = Object.values(spec.nodes || {});
  for (const ft of reqTypes) {
    const producers = nodes.filter((n) => Array.isArray(n?.emits) && n.emits.includes(ft));
    if (producers.length > 0 && producers.every((n) => n.when && !evaluatePredicate(n.when, predCtx))) continue;
    const inv = invByType.get(ft);
    if (!facts.some((f) => isFactSatisfyingInvariant(f, { factType: ft, allowedScopeModes: allowedScopes, minKind: 'kernel-delivered', ...(inv?.capabilityId ? { capabilityId: inv.capabilityId } : {}) }, currentEpoch))) return false;
  }
  return projectCapabilityLease({ run, spec, facts, role: lane === 'integrate' ? 'coordinator' : 'solo', currentEpoch, changedPaths }).activeNodeIds.length === 0;
}

function handleConsumeWaiver({ store, pfHome, registry }, run, spec, args, role, currentEpoch) {
  const nonce = String(args.input?.nonce || '').trim();
  if (!nonce) return toolError('PF_E_INVALID_INPUT', 'pf.policy.consume_waiver requires input.nonce', 'Pass the nonce from your approved waiver authority.');
  const authRow = normalizeRow(store.db.prepare('SELECT authority_id, kind, workspace_id, run_id, issued_by, scope_json FROM authorities WHERE nonce = ?').get(nonce));
  if (!authRow || authRow.workspace_id !== run.workspace_id || authRow.run_id !== run.run_id || authRow.kind !== 'waiver') {
    return toolError('PF_E_WAIVER_DENIED', 'Waiver nonce does not match an active waiver authority for this run', 'Request a waiver via pf_propose and have a human approve it.');
  }
  const scope = parseJson(authRow.scope_json, {});
  const storedTuple = scope.challengeTuple || {};
  const invariantId = String(args.input?.invariantId || storedTuple.invariantId || '');
  const wsRow = normalizeRow(store.db.prepare('SELECT policy_digest, policy_ref_oid FROM workspaces WHERE workspace_id = ?').get(run.workspace_id));
  const liveTuple = {
    repoId: run.workspace_id, runId: run.run_id, action: 'waiver', invariantId,
    targetBranch: args.input?.targetBranch ?? storedTuple.targetBranch ?? 'main',
    baseRefOid: run.base_ref_oid ?? null, policyRefOid: run.policy_ref_oid ?? wsRow?.policy_ref_oid ?? null,
    headShas: args.input?.headShas ?? storedTuple.headShas ?? {},
    treeDigests: args.input?.treeDigests ?? storedTuple.treeDigests ?? {},
    policyDigest: wsRow?.policy_digest || '', nonce,
    expiresAt: args.input?.expiresAt ?? storedTuple.expiresAt,
  };
  const consumed = consumeAuthorityByNonce(store, nonce, computeChallengeHash(liveTuple));
  if (!consumed.ok) return toolError('PF_E_WAIVER_DENIED', consumed.reason, 'Repo/policy drifted or waiver already consumed; request a fresh waiver.');
  const waiverFact = emitFact(store, pfHome, {
    workspaceId: run.workspace_id, runId: run.run_id, subject: invariantId || nonce, type: 'human-waiver',
    verdict: 'verified', lane: run.lane, isolationMode: run.isolation_mode, scopeMode: currentEpoch.scopeMode,
    epoch: { ...currentEpoch, expiresAt: storedTuple.expiresAt },
    payload: { invariantId, nonce, authorityId: consumed.authorityId, reason: scope.reason || '' },
    proof: { kind: 'human-signed', capabilityId: 'pf.policy.consume_waiver', authorityId: consumed.authorityId, actor: authRow.issued_by || role },
  });
  const emittedIds = [waiverFact.factId];
  const emittedTypes = [waiverFact.type];
  const targetInv = (Array.isArray(spec.invariants) ? spec.invariants : []).find((i) => i && i.id === invariantId && i.waivable === true);
  if (targetInv?.factType) {
    const boundCap = targetInv.capabilityId ? registry?.getCapability?.(targetInv.capabilityId) : null;
    const waivedFact = emitFact(store, pfHome, {
      workspaceId: run.workspace_id, runId: run.run_id, subject: targetInv.id, type: targetInv.factType,
      verdict: 'verified', lane: run.lane, isolationMode: run.isolation_mode, scopeMode: currentEpoch.scopeMode,
      epoch: { ...currentEpoch, expiresAt: storedTuple.expiresAt, verifierDigest: boundCap?.verifierDigest ?? undefined },
      payload: { waivedBy: consumed.authorityId, invariantId: targetInv.id },
      proof: { kind: 'human-signed', capabilityId: targetInv.capabilityId || 'pf.policy.consume_waiver', authorityId: consumed.authorityId, actor: authRow.issued_by || role },
    });
    emittedIds.push(waivedFact.factId);
    emittedTypes.push(waivedFact.type);
  }
  return toolOk({ workspaceId: run.workspace_id, factId: waiverFact.factId, factIds: emittedIds, emittedTypes, verdict: 'verified', exitCode: 0, nextSteps: ['Call pf_orient to inspect unlocked workflow nodes.'] });
}

export async function executeCapabilityRun(ctx, args = {}, meta = {}) {
  const { store, pfHome, registry } = ctx;
  const found = findOrCreateRun(store, { runId: args.runId });
  if (found.error) return toolError(...found.error);
  let { run } = found;
  if (run.status === 'awaiting_human') return toolError('PF_E_AWAITING_HUMAN', 'Run is paused awaiting human approval', 'Resolve pending interrupt via `pf approve <shortCode>`.');
  if (run.status === 'aborted') return toolError('PF_E_RUN_ABORTED', 'Run has been aborted', 'Start a new run via pf_orient.');
  if (typeof args.hypothesis === 'string' && args.hypothesis.trim().length > 0) {
    if (args.hypothesis.trim().length < 10) {
      return toolError('PF_E_HYPOTHESIS_REJECTED', 'Hypothesis must be at least 10 characters explaining root cause', 'Provide a concrete root-cause hypothesis and corrective change.');
    }
    const reset = resetStagnationWithHypothesis(store, run.run_id, args.hypothesis);
    if (!reset.ok) return toolError('PF_E_HYPOTHESIS_REJECTED', reset.reason, 'Request human guidance or inspect deadEnds.');
    run = normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(run.run_id)) || run;
  } else if (Number(run.stagnation_count) >= 2 && Number(run.hypothesis_reset_used) === 0) {
    return toolError('PF_E_HYPOTHESIS_REQUIRED', 'Stagnation hard brake: repeated identical failures require a root-cause hypothesis', 'Pass `hypothesis` (>=10 chars) to pf_run to consume your single hypothesis reset.');
  }
  const callerSessionKey = resolveEffectiveSessionKey(args, meta);
  const spec = specForRun(ctx, run);
  const preSnap = parseJson(run.frozen_snapshot_json, {});
  const boundRole = callerSessionKey ? (preSnap?.sessionBindings?.[callerSessionKey]?.role ?? null) : null;
  if (boundRole && args.role) {
    if (boundRole === 'reviewer' && (args.role === 'implementer' || args.role === 'coordinator')) {
      return toolError('PF_E_ROLE_REBIND_DENIED', 'Session bound as reviewer cannot execute as implementer/coordinator', 'Start an independent implementer session.');
    }
    if (boundRole === 'implementer' && args.role === 'reviewer') {
      return toolError('PF_E_ROLE_REBIND_DENIED', 'Session bound as implementer cannot execute as reviewer', 'Delegate verification/review to an independent session.');
    }
  }
  const role = boundRole === 'reviewer'
    ? 'reviewer'
    : (boundRole === 'coordinator' && requiresCoordinatorIsolation(spec, preSnap) ? 'coordinator' : (args.role || boundRole || 'solo'));
  const facts = listRunFacts(store, run.run_id);
  const workspaceRoot = resolveEffectiveRoot(store, run);
  const currentEpoch = await buildCurrentEpoch(store, run, registry, workspaceRoot, spec);
  if (args.capabilityId === 'pf.policy.consume_waiver') {
    return handleConsumeWaiver(ctx, run, spec, args, role, currentEpoch);
  }
  const cap = registry ? registry.getCapability(args.capabilityId) : null;
  if (!cap) return toolError('PF_E_UNKNOWN_CAPABILITY', `Capability not registered: ${args.capabilityId}`, 'Inspect available steps with pf_plan.');
  const postHookOnline = derivePostHookOnline(run);
  const editCounts = parseJson(run.edit_counts_json, {});
  const rawPaths = Array.isArray(args.input?.targetPaths) ? args.input.targetPaths : (args.input?.path ? [args.input.path] : (Array.isArray(args.input?.paths) ? args.input.paths : []));
  const leaseChangedPaths = [...new Set([...rawPaths, ...Object.keys(editCounts), ...Object.keys(currentEpoch.scopeDigests || {})])];
  const lease = projectCapabilityLease({ run, spec, facts, role, hostCapabilities: { hasPostToolHook: postHookOnline }, currentEpoch, changedPaths: leaseChangedPaths });
  if (cap.effect === 'write' && lease.writableGlobs.length === 0) {
    return toolError('PF_E_LEASE_DENIED', `Role "${role}" cannot execute write capability "${cap.id}"`, 'Switch role or satisfy prerequisite facts.');
  }
  const allowedScopes = getAllowedScopeModesForLane(run.lane);
  const invCapByType = new Map((Array.isArray(spec.invariants) ? spec.invariants : []).filter((i) => i?.factType && i?.capabilityId).map((i) => [i.factType, i.capabilityId]));
  if (cap.effect === 'external') {
    const universalReqs = (lease.requiredFacts || []).filter((r) => (r.minKind ? r.minKind !== 'host-observed' : r.tier === 'universal'));
    const allUniversalSatisfied = universalReqs.every((req) => facts.some((f) => isFactSatisfyingInvariant(f, { factType: req.fact, allowedScopeModes: allowedScopes, minKind: req.minKind || 'kernel-delivered', ...(invCapByType.get(req.fact) ? { capabilityId: invCapByType.get(req.fact) } : {}) }, currentEpoch)));
    if (role === 'reviewer' || lease.sandboxMode !== 'external-oneway' || !allUniversalSatisfied) {
      return toolError('PF_E_LEASE_DENIED', `Role "${role}" cannot execute external capability "${cap.id}" without external-oneway lease and satisfied universal prerequisites`, 'Satisfy all universal prerequisite facts and reach the external-oneway node.');
    }
    if (run.lane === 'integrate') {
      const sod = checkSeparationOfDuties(run, facts, listActiveApprovals(store, run.run_id));
      if (!sod.ok) return toolError(sod.code, sod.reason, 'Obtain independent review or human approval before external transition.');
    }
  }
  const isReviewCap = cap.id.startsWith('pf.review.');
  if (run.lane === 'integrate' && isReviewCap) {
    const reviewActor = (typeof args.input?.actor === 'string' && args.input.actor.trim()) ? args.input.actor.trim() : role;
    const implFact = facts.find((f) => f && f.verdict === 'verified' && f.lane === 'integrate' && (f.type === 'pf.impl.edited' || f.type === 'pf.verify.code_ok' || f.type === 'impl.completed'));
    const implActor = implFact?.proof?.actor ?? implFact?.payload?.actor ?? null;
    if (implActor && reviewActor && implActor === reviewActor) {
      return toolError('PF_E_SOD_SELF_APPROVE', 'Reviewer actor must differ from implementer', 'Switch to an independent reviewer actor.');
    }
  }
  const nodeId = args.nodeId || lease.activeNodeIds.find((id) => spec.nodes?.[id]?.capabilityId === cap.id) || lease.activeNodeIds[0] || cap.id;
  const activeNode = spec.nodes?.[nodeId] || null;
  if (cap.effect !== 'external' && cap.effect !== 'write' && Array.isArray(activeNode?.requiredFacts)) {
    const reqs = activeNode.requiredFacts.filter((r) => (r.minKind ? r.minKind !== 'host-observed' : r.tier !== 'host-observed'));
    const missing = reqs.find((req) => !facts.some((f) => isFactSatisfyingInvariant(f, { factType: req.fact, allowedScopeModes: allowedScopes, minKind: req.minKind || 'kernel-delivered', ...(invCapByType.get(req.fact) ? { capabilityId: invCapByType.get(req.fact) } : {}) }, currentEpoch)));
    if (missing) return toolError('PF_E_LEASE_DENIED', `Capability "${cap.id}" requires verified "${missing.fact}" first`, 'Run prerequisite workflow nodes first.');
  }
  const mergedInput = { ...(isPlainObj(activeNode?.input) ? activeNode.input : {}), ...(isPlainObj(args.input) ? args.input : {}) };
  const { frozenSnap, rules: effRules } = getEffectiveSnapshotRules(store, run);
  const nodeRetries = parseJson(run.node_retries_json, {});
  if (activeNode?.requireDistinctSession === true) {
    const nodeRole = activeNode.role || role;
    const execFacts = facts.filter((f) => {
      if (!f || f.verdict !== 'verified') return false;
      const fCap = f.proof?.capabilityId || '';
      if (!fCap || fCap === 'pf.doc.inline_push' || fCap === 'pf.skill.inline_push' || fCap === 'pf_artifact') return false;
      const srcRole = spec.nodes?.[f.subject]?.role || f.proof?.actor || null;
      return Boolean(srcRole && srcRole !== nodeRole);
    });
    if (execFacts.length > 0 && (!callerSessionKey || execFacts.some((f) => !f.proof?.sessionKey || f.proof.sessionKey === callerSessionKey))) {
      return toolError('PF_E_SOD_SAME_SESSION', 'This node requires a distinct subagent sessionKey from prior role execution', 'Delegate execution to an independent subagent session.');
    }
  }
  const collectChangedRepoPaths = async () => {
    const changedSet = new Set(Array.isArray(mergedInput.changedPaths) ? mergedInput.changedPaths : []);
    const sp = registry?.getSandboxProvider?.(run.isolation_mode) ?? registry?.getSandboxProvider?.('in-place-audited') ?? null;
    if (sp && workspaceRoot) {
      if (typeof sp.getRepoSnapshot === 'function') {
        const snap = await sp.getRepoSnapshot(workspaceRoot);
        for (const p of [...(snap.trackedDirtyFiles || []), ...(snap.stagedFiles || []), ...(snap.untrackedFiles || []), ...(snap.infoExcludeFiles || [])]) changedSet.add(p);
      }
      if (run.base_ref_oid && typeof sp.listChangedFilesSinceBase === 'function') {
        const diffRes = await sp.listChangedFilesSinceBase(workspaceRoot, run.base_ref_oid);
        if (diffRes?.ok && Array.isArray(diffRes.files)) for (const p of diffRes.files) changedSet.add(p);
      }
    }
    return [...changedSet];
  };
  let targetPaths = Array.isArray(mergedInput.targetPaths)
    ? [...mergedInput.targetPaths]
    : (mergedInput.path ? [mergedInput.path] : (Array.isArray(mergedInput.paths) ? [...mergedInput.paths] : []));
  if (cap.id === 'pf.git.land' && workspaceRoot) targetPaths = [...new Set([...targetPaths, ...(await collectChangedRepoPaths())])];
  const ruleAction = cap.id === 'pf.git.land' ? 'land' : cap.id === 'pf.workspace.edit' ? 'edit' : cap.id;
  const rulePhase = cap.id === 'pf.workspace.edit' ? 'before_edit' : cap.id.startsWith('pf.verify.') ? 'before_verify' : (cap.id === 'pf.git.land' || cap.effect === 'external') ? 'before_land' : null;
  const ruleEval = evaluateRules({
    store, workspaceId: run.workspace_id, runId: run.run_id, action: ruleAction,
    targetPaths, facts, changedFilesCount: Object.keys(editCounts).length,
    retryCount: Number(nodeRetries[nodeId] ?? 0), activeSkills: [],
    enforcementGrade: deriveEnforcementGrade(run), frozenSnapshot: frozenSnap,
    phase: rulePhase, currentEpoch, lastHostWriteAt: frozenSnap.lastHostWriteAt ?? null, lastCheckAt: frozenSnap.lastCheckAt ?? null,
  });
  if (ruleEval.verdict === 'deny') {
    const firstReq = ruleEval.missingRequirements[0];
    const code = firstReq?.stale ? 'PF_E_STALE_CHECK' : 'PF_E_RULE_DENIED';
    const msg = firstReq ? `${firstReq.title}: ${firstReq.actionHint}` : (ruleEval.ruleTrace.find((t) => t.fired && t.outcome === 'deny')?.message || 'Blocked by workspace rule');
    return toolError(code, msg, firstReq?.actionHint || 'Satisfy workspace rules before invoking pf_run.');
  }
  if (ruleEval.verdict === 'require_approval' && listActiveApprovals(store, run.run_id).length === 0) {
    const hint = ruleEval.missingRequirements[0]?.title || ruleAction;
    let intr = null;
    try {
      intr = createInterrupt(store, {
        workspaceId: run.workspace_id, runId: run.run_id, kind: 'approval',
        dedupKey: `rule_approval:${ruleAction}:${nodeId}`,
        challengeTuple: { runId: run.run_id, action: ruleAction, nodeId, nonce: crypto.randomBytes(12).toString('hex') },
        machineTruth: { missingRequirements: ruleEval.missingRequirements }, aiClaim: { role },
      });
    } catch {}
    return toolError('PF_E_RULE_APPROVAL_REQUIRED', `Rule requires human approval for "${hint}"`, intr ? `Approve interrupt ${intr.shortCode} via pf approve.` : 'Approve pending interrupt via pf approve.');
  }
  if (ruleEval.warnings.length > 0) {
    withImmediateTx(store, () => appendRunEvent(store, run.run_id, 'rule_warn_only', { capabilityId: cap.id, warnings: ruleEval.warnings.map((w) => w.ruleId) }));
  }
  if (run.lane === 'integrate' && (cap.effect === 'external' || isReviewCap)) {
    const wsCfgRow = normalizeRow(store.db.prepare('SELECT config_json FROM workspaces WHERE workspace_id = ?').get(run.workspace_id));
    const wsCfg = parseJson(wsCfgRow?.config_json, {});
    const regPaths = Array.isArray(wsCfg.registeredVerifierPaths) ? wsCfg.registeredVerifierPaths : [];
    if (regPaths.length > 0) {
      const changedPaths = await collectChangedRepoPaths();
      if (changedPaths.length > 0) {
        const pin = checkBaseRefPinning(changedPaths, regPaths);
        if (pin.violated) {
          try {
            createInterrupt(store, {
              workspaceId: run.workspace_id, runId: run.run_id, kind: 'verifier_modified',
              dedupKey: `verifier_modified:${sha256Hex(canonicalJson(pin.touchedPaths)).slice(0, 12)}`,
              challengeTuple: { runId: run.run_id, touchedPaths: pin.touchedPaths, baseRefOid: run.base_ref_oid ?? null },
              machineTruth: { touchedPaths: pin.touchedPaths, capabilityId: cap.id }, aiClaim: { role },
            });
          } catch {}
          return toolError('PF_E_VERIFIER_MODIFIED', `Registered verifier paths modified: ${pin.touchedPaths.join(', ')}`, 'Approve verifier_modified interrupt via pf approve.');
        }
      }
    }
  }
  if (typeof cap.execute !== 'function') {
    return toolError('PF_E_CAPABILITY_UNAVAILABLE', `Capability "${cap.id}" has no registered executor`, 'Register an executable capability provider before invoking pf_run.');
  }
  const execRes = await cap.execute({ store, pfHome, run, lease, nodeId, spec, activeNode, workspaceRoot, input: mergedInput, epoch: currentEpoch });
  const exitCode = typeof execRes?.exitCode === 'number' ? execRes.exitCode : 0;
  const verdict = exitCode !== 0 ? 'failed' : (execRes?.verdict || 'verified');
  const epoch = {
    ...currentEpoch,
    scopeMode: execRes?.scopeMode || currentEpoch.scopeMode,
    scopeDigests: execRes?.scopeDigests || currentEpoch.scopeDigests,
    verifierDigest: cap.verifierDigest || execRes?.verifierDigest || undefined,
  };
  const factTypes = cap.id === 'pf.verify.run' && Array.isArray(activeNode?.emits) && activeNode.emits.length > 0
    ? activeNode.emits
    : (Array.isArray(execRes?.factTypes) && execRes.factTypes.length > 0
      ? execRes.factTypes
      : [execRes?.factType || (cap.emits[0] ?? `cap.${cap.id}`)]);
  const candidateFacts = factTypes.map((ft) => ({
    workspaceId: run.workspace_id, runId: run.run_id, type: ft, subject: execRes?.subject || nodeId,
    verdict, lane: run.lane, isolationMode: run.isolation_mode, scopeMode: epoch.scopeMode, epoch,
    payload: execRes?.payload || {}, artifacts: Array.isArray(execRes?.artifacts) ? execRes.artifacts : [],
    proof: { kind: cap.proofKind || 'kernel-exec', capabilityId: cap.id, exitCode, actor: role, ...((callerSessionKey || run.session_key) ? { sessionKey: callerSessionKey || run.session_key } : {}) },
  }));
  for (let i = 0; i < candidateFacts.length; i += 1) {
    const dom = checkDominatorInvariant(spec, candidateFacts[i], registry);
    if (!dom.ok) return toolError(dom.code, dom.reason, 'Use the registered invariant capability bound in the workflow.');
  }
  const emittedList = candidateFacts.map((cf) => emitFact(store, pfHome, cf));
  const emitted = emittedList[0];
  const stepKey = computeStepKey({
    runId: run.run_id, lane: run.lane, isolationMode: run.isolation_mode, capId: cap.id, capVersion: cap.version,
    verifierDigest: epoch.verifierDigest ?? null, inputHash: sha256Hex(canonicalJson(mergedInput)),
    scopeMode: epoch.scopeMode, scopeDigests: epoch.scopeDigests, baseRefOid: epoch.baseRefOid,
    policyRefOid: epoch.policyRefOid, treeDigests: execRes?.treeDigests || {}, policyDigest: epoch.policyDigest,
    envFingerprint: execRes?.envFingerprint || process.platform, rewindEpoch: currentEpoch.rewindEpoch,
  });
  const checkedAt = new Date().toISOString();
  withImmediateTx(store, () => {
    if (emitted.verdict === 'verified' && (cap.effect === 'verify' || cap.id.startsWith('pf.verify.'))) {
      const nextCheckAt = { ...(isPlainObj(frozenSnap.lastCheckAt) ? frozenSnap.lastCheckAt : {}) };
      nextCheckAt[cap.id] = checkedAt;
      if (mergedInput.slot) nextCheckAt[String(mergedInput.slot).startsWith('slot:') ? mergedInput.slot : `slot:${mergedInput.slot}`] = checkedAt;
      for (const e of emittedList) nextCheckAt[e.type] = checkedAt;
      const updatedSnap = { ...frozenSnap, lastCheckAt: nextCheckAt };
      store.db.prepare('UPDATE runs SET frozen_snapshot_json = ?, updated_at = ? WHERE run_id = ?')
        .run(canonicalJson(updatedSnap), checkedAt, run.run_id);
    }
    store.db.prepare('INSERT OR REPLACE INTO step_receipts(step_key, run_id, node_id, fact_id, verdict, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(stepKey, run.run_id, nodeId, emitted.factId, emitted.verdict, emitted.createdAt);
    appendRunEvent(store, run.run_id, 'capability_executed', {
      capabilityId: cap.id, nodeId, factId: emitted.factId, factIds: emittedList.map((e) => e.factId),
      verdict: emitted.verdict, exitCode, stepKey,
    });
  });
  const nextSteps = [];
  if (emitted.verdict === 'failed') {
    const nextRetries = { ...nodeRetries, [nodeId]: Number(nodeRetries[nodeId] ?? 0) + 1 };
    withImmediateTx(store, () => {
      store.db.prepare('UPDATE runs SET node_retries_json = ?, updated_at = ? WHERE run_id = ?')
        .run(canonicalJson(nextRetries), new Date().toISOString(), run.run_id);
    });
    const boundedRule = effRules.find((r) => r.kind === 'bounded_loop' && (r.target === '*' || r.target === nodeId || r.target === cap.id));
    const maxRetries = Number.isInteger(activeNode?.maxRetries)
      ? activeNode.maxRetries
      : (boundedRule ? Number.parseInt(String(boundedRule.requirement || '').split('=').pop() || '3', 10) : null);
    const fp = execRes?.failureFingerprint || sha256Hex(`${cap.id}:${exitCode}:${execRes?.summary || ''}`).slice(0, 16);
    const stag = recordFailureAndCheckStagnation(store, run.run_id, {
      fingerprint: fp, summary: execRes?.summary || `Capability ${cap.id} failed (${exitCode})`, capabilityId: cap.id,
    });
    if (Number.isInteger(maxRetries) && nextRetries[nodeId] >= maxRetries) {
      try {
        const intr = createInterrupt(store, {
          workspaceId: run.workspace_id, runId: run.run_id, kind: 'stagnation', dedupKey: `max_retries:${nodeId}:${nextRetries[nodeId]}`,
          challengeTuple: { runId: run.run_id, nodeId, retries: nextRetries[nodeId], maxRetries },
          machineTruth: { nodeId, retries: nextRetries[nodeId], maxRetries, capabilityId: cap.id }, aiClaim: { role },
        });
        nextSteps.push(`Retry limit (${maxRetries}) reached on ${nodeId}; escalated to ${intr.shortCode}.`);
      } catch {
        nextSteps.push(`Retry limit reached on ${nodeId}; paused on existing interrupt.`);
      }
    } else if (activeNode?.rejectTo && spec.nodes?.[activeNode.rejectTo]) {
      const nextRewind = Number(run.rewind_epoch ?? 0) + 1;
      const invTypes = computeDownstreamClosure(spec, activeNode.rejectTo);
      const nextFloors = { ...currentEpoch.factEpochFloors };
      for (const ft of invTypes) nextFloors[ft] = nextRewind;
      withImmediateTx(store, () => {
        store.db.prepare('UPDATE runs SET rewind_epoch = ?, fact_epoch_floors_json = ?, updated_at = ? WHERE run_id = ?')
          .run(nextRewind, canonicalJson(nextFloors), new Date().toISOString(), run.run_id);
        appendRunEvent(store, run.run_id, 'run_rewound', { fromNodeId: nodeId, rejectTo: activeNode.rejectTo, rewindEpoch: nextRewind, invalidatedFacts: [...invTypes] });
      });
      nextSteps.push(`Rewound to "${activeNode.rejectTo}" (rewindEpoch=${nextRewind}); re-run invalidated downstream steps.`);
    } else if (stag.action === 'require_hypothesis') {
      nextSteps.push('Stagnation detected: retry pf_run with an explicit root-cause `hypothesis` (1 reset allowed).');
    } else if (stag.action === 'escalate_human') {
      try {
        const intr = createInterrupt(store, {
          workspaceId: run.workspace_id, runId: run.run_id, kind: 'stagnation', dedupKey: `stagnation:${fp}`,
          challengeTuple: { runId: run.run_id, fingerprint: fp },
          machineTruth: { fingerprint: fp, capabilityId: cap.id, exitCode }, aiClaim: { activeHypothesis: run.active_hypothesis || '' },
        });
        nextSteps.push(`Escalated to human interrupt ${intr.shortCode}; awaiting pf approve.`);
      } catch {
        nextSteps.push('Run paused on existing stagnation interrupt.');
      }
    } else {
      nextSteps.push('Inspect failure output and call pf_plan.');
    }
  } else {
    const updatedFacts = [...facts, ...emittedList];
    const postEpoch = { ...currentEpoch, scopeDigests: epoch.scopeDigests };
    const pendingCnt = listPendingInterrupts(store, { runId: run.run_id }).length;
    if (checkRunSatisfied(spec, updatedFacts, postEpoch, run, pendingCnt)) {
      withImmediateTx(store, () => {
        store.db.prepare('UPDATE runs SET status = ?, updated_at = ? WHERE run_id = ? AND status = ?').run('completed', new Date().toISOString(), run.run_id, 'active');
        appendRunEvent(store, run.run_id, 'run_completed', { runId: run.run_id, lane: run.lane });
      });
      nextSteps.push('All workflow invariants verified; run marked completed.');
    } else {
      nextSteps.push('Call pf_orient to inspect the next frontier node.');
    }
  }
  const failDiag = emitted.verdict === 'failed'
    ? { ...(execRes?.summary ? { summary: execRes.summary } : {}), ...(execRes?.payload?.code ? { failureCode: execRes.payload.code } : {}) }
    : {};
  return toolOk({
    workspaceId: run.workspace_id, factId: emitted.factId, factIds: emittedList.map((e) => e.factId),
    emittedTypes: emittedList.map((e) => e.type), verdict: emitted.verdict, exitCode, stepKey,
    ...failDiag,
    ruleWarnings: ruleEval.warnings, artifactRefs: emitted.artifacts, nextSteps,
  });
}