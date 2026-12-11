// Subgraph frame execution, stepKey receipt memoization, cycle/depth guards, and Merkle rollup binding.

import { isPlainObject, makeError, sha256Hex } from './primitives.mjs';
import { canonicalJson, normalizeRow, withImmediateTx } from './store.mjs';
import { createMerkleRollupFact, emitFact, listRunFacts, verifyMerkleRollup } from './facts.mjs';
import { evaluatePredicate } from './merge-patch.mjs';

export const MAX_SUBGRAPH_DEPTH = 8;

function lookupMemoizedFact(store, stepKey, allFacts, epoch) {
  if (!store || !stepKey) return null;
  const receipt = normalizeRow(
    store.db.prepare('SELECT fact_id, verdict FROM step_receipts WHERE step_key = ?').get(stepKey)
  );
  if (!receipt || receipt.verdict !== 'verified') return null;
  const fact = allFacts.find((f) => f && f.factId === receipt.fact_id);
  if (!fact || fact.verdict !== 'verified') return null;
  if (Object.hasOwn(fact.epoch || {}, 'expiresAt') && fact.epoch.expiresAt) {
    const expMs = Date.parse(String(fact.epoch.expiresAt));
    if (!Number.isFinite(expMs) || expMs <= Date.now()) return null;
  }
  if (fact.proof?.kind === 'merkle-rollup') {
    const check = verifyMerkleRollup(fact, allFacts, epoch);
    if (!check.ok) return null;
  }
  return fact;
}

export function createSubgraphExecutor({ validateAndSortGraph, computeStepKey, projectCapabilityLease }) {
  return async function executeSubgraphFrame(ctx, frame, opts = {}) {
    if (!isPlainObject(frame) || !isPlainObject(frame.spec)) {
      throw makeError('PF_E_INVALID_GRAPH', 'SubgraphFrame requires a valid spec');
    }
    const depth = Number.isInteger(frame.depth) ? frame.depth : 0;
    if (depth > MAX_SUBGRAPH_DEPTH) {
      throw makeError('PF_E_SUBGRAPH_DEPTH_EXCEEDED', `Subgraph depth ${depth} exceeds MAX_SUBGRAPH_DEPTH (${MAX_SUBGRAPH_DEPTH})`);
    }
    const framePath = Array.isArray(frame.framePath) ? [...frame.framePath] : [];
    const specId = typeof frame.spec.id === 'string' && frame.spec.id.length > 0 ? frame.spec.id : 'anonymous';
    if (depth > 0 && framePath.slice(0, -1).includes(specId)) {
      throw makeError('SUBGRAPH_CYCLE_ERROR', `Subgraph cycle detected for "${specId}" in [${framePath.join(' -> ')}]`);
    }
    const activePath = framePath.length > 0 ? framePath : [specId];
    const sortedNodeIds = validateAndSortGraph(frame.spec);

    const run = ctx?.run || {};
    const runId = run.run_id ?? run.runId ?? '';
    const workspaceId = run.workspace_id ?? run.workspaceId ?? '';
    const lane = run.lane ?? frame.spec.lane ?? ctx?.currentEpoch?.lane ?? 'draft';
    const epoch = ctx?.currentEpoch ?? {
      lane,
      isolationMode: run.isolation_mode ?? run.isolationMode ?? 'in-place-draft',
      scopeMode: lane === 'integrate' ? 'exclude-non-code' : 'narrow-glob',
      scopeDigests: {},
      policyDigest: 'default',
      baseRefOid: run.base_ref_oid ?? run.baseRefOid ?? null,
      policyRefOid: run.policy_ref_oid ?? run.policyRefOid ?? null,
    };
    const facts = Array.isArray(ctx?.facts)
      ? [...ctx.facts]
      : (ctx?.store && runId ? listRunFacts(ctx.store, runId) : []);
    const childFactIds = [];
    const execAtomic = opts.executeAtomicNode || ctx?.executeAtomicNode || null;
    const resolveSubgraph = opts.resolveSubgraph || ctx?.resolveSubgraph || null;

    for (let i = 0; i < sortedNodeIds.length; i += 1) {
      const nodeId = sortedNodeIds[i];
      const node = frame.spec.nodes[nodeId];
      const predCtx = {
        fields: { lane, role: ctx?.role || 'solo', riskTier: run.risk_tier ?? run.riskTier ?? 'standard', isolationMode: epoch.isolationMode },
        facts,
        paths: Array.isArray(ctx?.changedPaths) ? ctx.changedPaths : [],
      };
      if (!evaluatePredicate(node.when, predCtx)) continue;

      const kind = node.kind ?? 'atomic';
      const stepKey = computeStepKey({
        runId, lane, isolationMode: epoch.isolationMode,
        capId: kind === 'subgraph' ? (node.subgraphRef || node.subgraph?.id || nodeId) : node.capabilityId,
        capVersion: frame.spec.version || '1.0.0', verifierDigest: epoch.verifierDigest ?? null,
        inputHash: sha256Hex(canonicalJson({ framePath: activePath, nodeId })),
        scopeMode: epoch.scopeMode, scopeDigests: epoch.scopeDigests,
        baseRefOid: epoch.baseRefOid ?? null, policyRefOid: epoch.policyRefOid ?? null,
        treeDigests: ctx?.treeDigests || {}, policyDigest: epoch.policyDigest,
        envFingerprint: ctx?.envFingerprint || process.platform,
      });

      const cached = lookupMemoizedFact(ctx?.store, stepKey, facts, epoch);
      if (cached) {
        childFactIds.push(cached.factId);
        continue;
      }

      if (kind === 'subgraph') {
        const childRef = node.subgraphRef || node.subgraph?.id || nodeId;
        if (activePath.includes(childRef)) {
          throw makeError('SUBGRAPH_CYCLE_ERROR', `Subgraph cycle detected: "${childRef}" already in [${activePath.join(' -> ')}]`);
        }
        const nextDepth = depth + 1;
        if (nextDepth > MAX_SUBGRAPH_DEPTH) {
          throw makeError('PF_E_SUBGRAPH_DEPTH_EXCEEDED', `Subgraph depth ${nextDepth} exceeds MAX_SUBGRAPH_DEPTH (${MAX_SUBGRAPH_DEPTH})`);
        }
        const childSpec = isPlainObject(node.subgraph)
          ? node.subgraph
          : (typeof resolveSubgraph === 'function' ? await resolveSubgraph(node.subgraphRef, node) : null);
        if (!isPlainObject(childSpec)) {
          throw makeError('PF_E_SUBGRAPH_NOT_FOUND', `Subgraph "${String(childRef)}" could not be resolved`);
        }
        const childRes = await executeSubgraphFrame(
          { ...ctx, facts, currentEpoch: epoch },
          { framePath: [...activePath, childRef], depth: nextDepth, parentNodeId: nodeId, spec: childSpec },
          opts
        );
        if (childRes.facts) {
          for (const f of childRes.facts) {
            if (f && !facts.some((x) => x.factId === f.factId)) facts.push(f);
          }
        }
        if (childRes.status !== 'completed') {
          return { ...childRes, childFactIds: [...childFactIds, ...childRes.childFactIds] };
        }
        const reqTypes = Array.isArray(node.requiredChildFacts) && node.requiredChildFacts.length > 0
          ? node.requiredChildFacts
          : Object.values(childSpec.nodes).filter(Boolean).flatMap((n) => Array.isArray(n.emits) ? n.emits : []);
        const rollupType = (Array.isArray(node.emits) && node.emits[0]) || `subgraph.${nodeId}.verified`;
        const rollupFact = createMerkleRollupFact({
          workspaceId, runId, subject: nodeId, type: rollupType, epoch,
          capabilityId: node.capabilityId || `subgraph:${childRef}`,
          childFacts: facts, requiredChildTypes: reqTypes,
          store: ctx?.store || null, pfHome: ctx?.pfHome || null,
        });
        const verified = verifyMerkleRollup(rollupFact, facts, epoch);
        if (!verified.ok) {
          throw makeError('PF_E_MERKLE_ROLLUP_INVALID', `Merkle rollup verification failed for "${nodeId}"`);
        }
        facts.push(rollupFact);
        childFactIds.push(rollupFact.factId);
        if (ctx?.store) {
          withImmediateTx(ctx.store, () => {
            ctx.store.db.prepare('INSERT OR REPLACE INTO step_receipts(step_key, run_id, node_id, fact_id, verdict, created_at) VALUES (?, ?, ?, ?, ?, ?)')
              .run(stepKey, runId, nodeId, rollupFact.factId, rollupFact.verdict, rollupFact.createdAt);
          });
        }
        continue;
      }

      const res = typeof execAtomic === 'function'
        ? await execAtomic({ nodeId, node, frame, stepKey, facts, epoch })
        : null;
      if (!res) continue;
      if (res.status === 'awaiting_human') {
        const nextFrontier = projectCapabilityLease({ run, spec: frame.spec, frame, facts, role: ctx?.role || 'solo', hostCapabilities: ctx?.hostCapabilities || { hasPostToolHook: false }, currentEpoch: epoch });
        return { status: 'awaiting_human', childFactIds, facts, nextFrontier };
      }
      const emitted = res.fact
        ? res.fact
        : (ctx?.store && res.factInput ? emitFact(ctx.store, ctx.pfHome, res.factInput) : null);
      if (emitted) {
        facts.push(emitted);
        childFactIds.push(emitted.factId);
        if (ctx?.store && emitted.verdict === 'verified') {
          withImmediateTx(ctx.store, () => {
            ctx.store.db.prepare('INSERT OR REPLACE INTO step_receipts(step_key, run_id, node_id, fact_id, verdict, created_at) VALUES (?, ?, ?, ?, ?, ?)')
              .run(stepKey, runId, nodeId, emitted.factId, emitted.verdict, emitted.createdAt);
          });
        }
        if (emitted.verdict === 'failed') {
          const nextFrontier = projectCapabilityLease({ run, spec: frame.spec, frame, facts, role: ctx?.role || 'solo', hostCapabilities: ctx?.hostCapabilities || { hasPostToolHook: false }, currentEpoch: epoch });
          return { status: node.rejectTo ? 'rejected' : 'failed', rejectTo: node.rejectTo || null, failedNodeId: nodeId, childFactIds, facts, nextFrontier };
        }
      }
    }

    const nextFrontier = projectCapabilityLease({
      run, spec: frame.spec, frame, facts, role: ctx?.role || 'solo',
      hostCapabilities: ctx?.hostCapabilities || { hasPostToolHook: false }, currentEpoch: epoch,
    });
    return { status: 'completed', childFactIds, facts, nextFrontier };
  };
}
