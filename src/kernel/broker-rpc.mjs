// Broker JSON-RPC handler table: workspace lifecycle, run orient/promote/abort,
// guard post-tool/stop-check hooks, run status, and interrupt resolution.

import crypto from 'node:crypto';
import { isPlainObj, isSafeId, parseJson } from './primitives.mjs';
import {
  appendRunEvent,
  attachWorkspaceRoot,
  canonicalJson,
  detachWorkspaceRoot,
  listWorkspaces,
  normalizeRow,
  withImmediateTx,
} from './store.mjs';
import { emitFact, isFactSatisfyingInvariant, listRunFacts } from './facts.mjs';
import { getAllowedScopeModesForLane, projectCapabilityLease } from './graph.mjs';
import { resolveEffectiveRules } from './rules.mjs';
import { listPendingInterrupts, resolveInterruptWithApproval } from './policy.mjs';
import { loadWorkflowSpec, workflowExists } from './workflows.mjs';
import {
  buildCurrentEpoch,
  derivePostHookOnline,
  resolveEffectiveRoot,
  specForRun,
} from './run-engine.mjs';
import { findActiveRunBySession } from './session-guard.mjs';

export function createBrokerRpcHandlers(ctx) {
  const { store, pfHome, registry, mcpHandler } = ctx;
  const resolvedPfHome = pfHome || store?.pfHome;
  const dispatchMcp = typeof mcpHandler === 'function'
    ? mcpHandler
    : async () => { throw new Error('mcpHandler is required'); };

  return {
    'mcp/request': async (params) => dispatchMcp(params),
    'workspace/attach': async (params) => attachWorkspaceRoot(store, params),
    'workspace/detach': async (params) => detachWorkspaceRoot(store, params?.rootRealpath),
    'workspace/list': async () => ({ workspaces: listWorkspaces(store) }),
    'run/orient': async (params) => (await dispatchMcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'pf_orient', arguments: params || {} } }))?.result,
    'run/promote': async (params) => {
      const isolationMode = params?.isolationMode === 'hermetic-worktree' ? 'hermetic-worktree' : 'in-place-audited';
      const baseRefOid = params?.baseRefOid || null;
      return withImmediateTx(store, () => {
        let workspaceId = params?.workspaceId || null;
        const parentRunId = params?.runId || null;
        let riskTier = 'standard';
        let prev = null;
        if (parentRunId) {
          prev = normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(parentRunId));
          if (!prev) throw new Error(`Run not found: ${parentRunId}`);
          workspaceId = prev.workspace_id;
          riskTier = prev.peak_risk_tier || prev.risk_tier || 'standard';
        } else if (params?.rootRealpath) {
          const rootRow = normalizeRow(store.db.prepare('SELECT workspace_id FROM workspace_roots WHERE root_realpath = ?').get(params.rootRealpath));
          if (!rootRow) throw new Error('Workspace is not attached');
          workspaceId = rootRow.workspace_id;
        }
        if (!workspaceId) throw new Error('workspaceId, runId, or rootRealpath is required');
        const wsRow = normalizeRow(store.db.prepare('SELECT config_json FROM workspaces WHERE workspace_id = ?').get(workspaceId));
        const wsCfg = parseJson(wsRow?.config_json, {});
        const canUseIntWf = (id) => isSafeId(id) && id !== 'draft-quick' && workflowExists({ pfHome: resolvedPfHome, defaultsDir: ctx.defaultsDir, workflowId: id }) && loadWorkflowSpec({ pfHome: resolvedPfHome, defaultsDir: ctx.defaultsDir, workflowId: id, lane: 'integrate' })?.lane !== 'draft';
        let workflowId = typeof params?.workflowId === 'string' && params.workflowId.trim() ? params.workflowId.trim() : '';
        if (workflowId && !canUseIntWf(workflowId)) throw new Error(`Invalid or non-integrate workflowId: ${workflowId}`);
        if (!workflowId) workflowId = canUseIntWf(prev?.workflow_id) ? prev.workflow_id : (canUseIntWf(wsCfg.workflowId) ? wsCfg.workflowId.trim() : 'integrate-feature');
        const isTrusted = params?._trustedChannel === true;
        const graphOverrideJson = isTrusted && isPlainObj(params?.graphOverride)
          ? canonicalJson(params.graphOverride)
          : (prev?.graph_override_json && prev.graph_override_json !== '{}' && workflowId === prev.workflow_id ? prev.graph_override_json : '{}');
        const newRunId = `run_${crypto.randomBytes(10).toString('hex')}`;
        const now = new Date().toISOString();
        const promotedSession = typeof params?.sessionKey === 'string' && params.sessionKey.trim() ? params.sessionKey.trim() : (prev?.session_key ?? null);
        const effRules = resolveEffectiveRules(store, { workspaceId });
        const initSnap = canonicalJson({
          frozenAt: now, rules: effRules, spilledDocs: {},
          ...(promotedSession ? { sessionBindings: { [promotedSession]: { role: 'coordinator', boundAt: now } } } : {}),
        });
        store.db
          .prepare('INSERT INTO runs(run_id, workspace_id, workflow_id, lane, isolation_mode, risk_tier, peak_risk_tier, status, claim_epoch, base_ref_oid, parent_run_id, session_key, graph_override_json, frozen_snapshot_json, worktree_path, created_at, updated_at) VALUES (?, ?, ?, \'integrate\', ?, ?, ?, \'active\', 1, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(newRunId, workspaceId, workflowId, isolationMode, riskTier, riskTier, baseRefOid, parentRunId, promotedSession, graphOverrideJson, initSnap, params?.worktreePath ?? null, now, now);
        appendRunEvent(store, newRunId, 'run_promoted', { workspaceId, parentRunId, workflowId, lane: 'integrate', isolationMode, baseRefOid, worktreePath: params?.worktreePath ?? null });
        return { runId: newRunId, workspaceId, workflowId, lane: 'integrate', isolationMode, baseRefOid, parentRunId, worktreePath: params?.worktreePath ?? null };
      });
    },
    'run/abort': async (params) => {
      const runId = String(params?.runId || '');
      if (!runId) throw new Error('runId is required');
      return withImmediateTx(store, () => {
        const now = new Date().toISOString();
        const info = store.db.prepare("UPDATE runs SET status = 'aborted', updated_at = ? WHERE run_id = ? AND status IN ('active', 'awaiting_human')").run(now, runId);
        if (Number(info.changes) > 0) appendRunEvent(store, runId, 'run_aborted', { reason: params?.reason || 'Aborted via broker' });
        return { runId, aborted: Number(info.changes) > 0 };
      });
    },
    'guard/heartbeat': async (params) => {
      const workspaceId = String(params?.workspaceId || '');
      if (!workspaceId) return { ok: false };
      const sk = typeof params?.sessionKey === 'string' && params.sessionKey.trim() ? params.sessionKey.trim() : null;
      const { run } = findActiveRunBySession(store, workspaceId, sk);
      if (!run) return { ok: false };
      const now = new Date().toISOString();
      withImmediateTx(store, () => {
        if (params?.compact === true) {
          const snap = parseJson(run.frozen_snapshot_json, {});
          const nextSnap = { ...snap, compactionEpoch: Number(snap.compactionEpoch || 0) + 1 };
          store.db.prepare('UPDATE runs SET last_post_hook_at = ?, frozen_snapshot_json = ?, updated_at = ? WHERE run_id = ?')
            .run(now, canonicalJson(nextSnap), now, run.run_id);
          appendRunEvent(store, run.run_id, 'session_compacted', { sessionKey: sk, compactionEpoch: nextSnap.compactionEpoch });
        } else {
          store.db.prepare('UPDATE runs SET last_post_hook_at = ?, updated_at = ? WHERE run_id = ?').run(now, now, run.run_id);
        }
        if (params?.probe === true) appendRunEvent(store, run.run_id, 'hook_probe_verified', { sessionKey: sk, tool: params?.toolName || null });
      });
      return { ok: true, runId: run.run_id, stampedAt: now };
    },
    'guard/post-tool': async (params) => {
      const workspaceId = String(params?.workspaceId || '');
      if (!workspaceId) return { ok: false };
      const observed = params?.observed || null;
      if (observed?.factType && !String(observed.factType).startsWith('observed:')) {
        return { ok: false, code: 'PF_E_FORBIDDEN_FACT_TYPE' };
      }
      const sk = typeof params?.sessionKey === 'string' && params.sessionKey.trim() ? params.sessionKey.trim() : null;
      const { run } = findActiveRunBySession(store, workspaceId, sk);
      if (!run) return { ok: false };
      const now = new Date().toISOString();
      const filesRead = parseJson(run.files_read_json, []);
      if (observed?.factType === 'observed:read' && observed.relPath && !observed.relPath.startsWith('..') && !observed.relPath.startsWith('/') && !filesRead.includes(observed.relPath)) {
        filesRead.push(observed.relPath);
      }
      withImmediateTx(store, () => {
        if (params?.isHostWrite === true) {
          const snap = parseJson(run.frozen_snapshot_json, {});
          const nextSnap = { ...snap, lastHostWriteAt: now };
          store.db.prepare('UPDATE runs SET last_post_hook_at = ?, files_read_json = ?, frozen_snapshot_json = ?, updated_at = ? WHERE run_id = ?')
            .run(now, canonicalJson(filesRead), canonicalJson(nextSnap), now, run.run_id);
        } else {
          store.db.prepare('UPDATE runs SET last_post_hook_at = ?, files_read_json = ?, updated_at = ? WHERE run_id = ?')
            .run(now, canonicalJson(filesRead), now, run.run_id);
        }
      });
      if (observed?.factType && observed?.subject) {
        const ep = await buildCurrentEpoch(store, run, registry, resolveEffectiveRoot(store, run), specForRun(ctx, run));
        emitFact(store, resolvedPfHome, {
          workspaceId, runId: run.run_id, subject: observed.subject, type: observed.factType, verdict: 'verified',
          lane: run.lane, isolationMode: run.isolation_mode, scopeMode: ep.scopeMode, epoch: ep,
          proof: { kind: 'host-observed', actor: 'host-hook' }, payload: { tool: params?.toolName || null, relPath: observed.relPath || null },
        });
      }
      return { ok: true, runId: run.run_id, stampedAt: now };
    },
    'guard/stop-check': async (params) => {
      const run = params?.runId ? normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(params.runId)) : null;
      if (!run) return { found: false };
      const spec = specForRun(ctx, run);
      const facts = listRunFacts(store, run.run_id);
      const currentEpoch = await buildCurrentEpoch(store, run, registry, resolveEffectiveRoot(store, run), spec);
      const allowedScopes = getAllowedScopeModesForLane(run.lane);
      const lease = projectCapabilityLease({ run, spec, facts, role: run.lane === 'integrate' ? 'coordinator' : 'solo', hostCapabilities: { hasPostToolHook: derivePostHookOnline(run) }, currentEpoch });
      const validTypes = new Set(facts.filter((f) => isFactSatisfyingInvariant(f, { factType: f.type, allowedScopeModes: allowedScopes, minKind: 'kernel-delivered' }, currentEpoch)).map((f) => f.type));
      const invCapByType = new Map((Array.isArray(spec.invariants) ? spec.invariants : []).filter((i) => i?.factType && i?.capabilityId).map((i) => [i.factType, i.capabilityId]));
      const missingFacts = (Array.isArray(spec.invariants) ? spec.invariants : [])
        .filter((inv) => inv?.factType && !facts.some((f) => isFactSatisfyingInvariant(f, { factType: inv.factType, allowedScopeModes: allowedScopes, minKind: 'kernel-delivered', ...(inv.capabilityId ? { capabilityId: inv.capabilityId } : {}) }, currentEpoch)))
        .map((inv) => inv.factType);
      for (const r of lease.requiredFacts || []) {
        const capId = invCapByType.get(r?.fact);
        const ok = capId ? facts.some((f) => isFactSatisfyingInvariant(f, { factType: r.fact, allowedScopeModes: allowedScopes, minKind: r.minKind || 'kernel-delivered', capabilityId: capId }, currentEpoch)) : validTypes.has(r?.fact);
        if (r?.fact && !ok && !missingFacts.includes(r.fact)) missingFacts.push(r.fact);
      }
      return { found: true, lane: run.lane, status: run.status, missingFacts, activeNodeIds: lease.activeNodeIds, currentEpoch };
    },
    'run/status': async (params) => {
      const row = params?.runId
        ? normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(params.runId))
        : normalizeRow(store.db.prepare('SELECT * FROM runs ORDER BY updated_at DESC LIMIT 1').get());
      if (!row) return { found: false };
      return { found: true, run: row, pendingInterrupts: listPendingInterrupts(store, { runId: row.run_id }) };
    },
    'interrupt/list': async (params) => ({ interrupts: listPendingInterrupts(store, params || {}) }),
    'interrupt/resolve': async (params) => {
      const shortCode = String(params?.shortCode || '');
      if (params?._trustedChannel !== true && params?.confirmationCode !== shortCode) {
        return { ok: false, code: 'PF_E_CONFIRMATION_REQUIRED', reason: 'confirmationCode must match shortCode on plain broker socket' };
      }
      return resolveInterruptWithApproval(store, shortCode, {
        approved: Boolean(params?.approved),
        actor: params?.actor || 'human-cli',
        reason: params?.reason || '',
      });
    },
  };
}
