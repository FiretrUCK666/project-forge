// Axiom 2: id-keyed StepGraph validation & topological sort, CapabilityLease
// projection, stepKey hashing, loop/stagnation brakes, and re-exported patch/subgraph APIs.
import path from 'node:path';
import { compareLex, isPlainObject, makeError, parseJson, sha256Hex, toPosix } from './primitives.mjs';
import { appendRunEvent, canonicalJson, normalizeRow, withImmediateTx } from './store.mjs';
import { isFactSatisfyingInvariant } from './facts.mjs';
import { applyMergePatch, assertSafeKeys, evaluatePredicate, makeMergePatch } from './merge-patch.mjs';
import { createSubgraphExecutor, MAX_SUBGRAPH_DEPTH } from './subgraph.mjs';

export { applyMergePatch, evaluatePredicate, makeMergePatch, MAX_SUBGRAPH_DEPTH };
export const NODE_FIELD_SCHEMA = Object.freeze([
  ['kind', 'select', 'primary', 'atomic'], ['title', 'string', 'primary', ''], ['capabilityId', 'select', 'primary', ''],
  ['order', 'number', 'advanced', 50], ['role', 'select', 'primary', 'implementer'], ['sandboxMode', 'select', 'primary', 'read-only'],
  ['dependsOn', 'csv', 'advanced', []], ['emits', 'csv', 'advanced', []], ['rejectTo', 'select', 'primary', ''],
  ['maxRetries', 'number', 'advanced', 3], ['input', 'json', 'primary', {}], ['skillId', 'string', 'advanced', ''],
  ['docRefs', 'csv', 'advanced', []], ['when', 'json', 'advanced', null], ['outputs', 'json', 'advanced', null],
  ['onFail', 'json', 'advanced', null], ['writableGlobs', 'csv', 'advanced', null], ['requiredFacts', 'json', 'advanced', []],
  ['requireDistinctSession', 'boolean', 'advanced', false],
]);
export const NODE_SCHEMA_FIELDS = Object.freeze(NODE_FIELD_SCHEMA.map((f) => f[0]));
const MAX_DEAD_ENDS = 20;

export function validateAndSortGraph(spec) {
  if (!isPlainObject(spec)) {
    throw makeError('PF_E_INVALID_GRAPH', 'StepGraphSpec must be a plain object');
  }
  if (!Object.hasOwn(spec, 'nodes') || !isPlainObject(spec.nodes)) {
    throw makeError('PF_E_NODES_MUST_BE_MAP', 'StepGraphSpec.nodes must be an id-keyed plain object map');
  }
  assertSafeKeys(spec.nodes);
  const activeNodes = new Map();
  for (const nodeId of Object.keys(spec.nodes)) {
    if (!Object.hasOwn(spec.nodes, nodeId)) continue;
    const node = spec.nodes[nodeId];
    if (node === null || node === undefined) continue;
    if (!isPlainObject(node)) {
      throw makeError('PF_E_INVALID_GRAPH', `Node "${nodeId}" must be a plain object or null`);
    }
    const kind = node.kind ?? 'atomic';
    if (kind === 'atomic') {
      if (typeof node.capabilityId !== 'string' || node.capabilityId.trim().length === 0) {
        throw makeError('PF_E_INVALID_GRAPH', `Atomic node "${nodeId}" requires capabilityId`);
      }
    } else if (kind !== 'subgraph') {
      throw makeError('PF_E_INVALID_GRAPH', `Unsupported node kind "${String(kind)}" on "${nodeId}"`);
    }
    activeNodes.set(nodeId, node);
  }
  for (const [nodeId, node] of activeNodes.entries()) {
    const deps = Array.isArray(node.dependsOn) ? node.dependsOn : [];
    for (let i = 0; i < deps.length; i += 1) {
      if (!activeNodes.has(deps[i])) {
        throw makeError('PF_E_MISSING_DEPENDENCY', `Node "${nodeId}" depends on missing node "${deps[i]}"`);
      }
    }
  }
  const state = new Map();
  const depth = new Map();
  const ancestors = new Map();
  function visit(nodeId) {
    const st = state.get(nodeId) ?? 0;
    if (st === 1) throw makeError('PF_E_GRAPH_CYCLE', `Cycle detected involving node "${nodeId}"`);
    if (st === 2) return;
    state.set(nodeId, 1);
    const node = activeNodes.get(nodeId);
    const deps = Array.isArray(node.dependsOn) ? node.dependsOn : [];
    let maxDepDepth = -1;
    const anc = new Set();
    for (let i = 0; i < deps.length; i += 1) {
      const depId = deps[i];
      visit(depId);
      const d = depth.get(depId);
      if (d > maxDepDepth) maxDepDepth = d;
      anc.add(depId);
      for (const a of ancestors.get(depId)) anc.add(a);
    }
    depth.set(nodeId, maxDepDepth + 1);
    ancestors.set(nodeId, anc);
    state.set(nodeId, 2);
  }
  for (const nodeId of activeNodes.keys()) visit(nodeId);
  for (const [nodeId, node] of activeNodes.entries()) {
    if (node.rejectTo !== undefined && node.rejectTo !== null) {
      const anc = ancestors.get(nodeId);
      if (typeof node.rejectTo !== 'string' || !anc.has(node.rejectTo)) {
        throw makeError(
          'PF_E_INVALID_REJECT_TO',
          `Node "${nodeId}" rejectTo "${String(node.rejectTo)}" must be a strict topological ancestor`
        );
      }
    }
  }
  return [...activeNodes.keys()].sort((a, b) => {
    const da = depth.get(a);
    const db = depth.get(b);
    if (da !== db) return da - db;
    const oa = typeof activeNodes.get(a).order === 'number' ? activeNodes.get(a).order : 1000;
    const ob = typeof activeNodes.get(b).order === 'number' ? activeNodes.get(b).order : 1000;
    if (oa !== ob) return oa - ob;
    return compareLex(a, b);
  });
}

export function computeStepKey(input) {
  if (!isPlainObject(input)) {
    throw makeError('PF_E_INVALID_STEP_KEY', 'computeStepKey requires a plain object input');
  }
  const normalized = {
    runId: input.runId ?? null,
    lane: input.lane ?? null,
    isolationMode: input.isolationMode ?? null,
    capId: input.capId ?? null,
    capVersion: input.capVersion ?? null,
    verifierDigest: input.verifierDigest ?? null,
    inputHash: input.inputHash ?? null,
    scopeMode: input.scopeMode ?? null,
    scopeDigests: isPlainObject(input.scopeDigests) ? input.scopeDigests : {},
    baseRefOid: input.baseRefOid ?? null,
    policyRefOid: input.policyRefOid ?? null,
    treeDigests: isPlainObject(input.treeDigests) ? input.treeDigests : {},
    policyDigest: input.policyDigest ?? null,
    envFingerprint: input.envFingerprint ?? null,
    rewindEpoch: Number(input.rewindEpoch ?? 0),
  };
  return sha256Hex(canonicalJson(normalized));
}

export function computeDownstreamClosure(spec, targetNodeId) {
  const nodes = isPlainObject(spec?.nodes) ? spec.nodes : {};
  const invalidatedNodes = new Set();
  const invalidatedFacts = new Set();
  if (!targetNodeId || !nodes[targetNodeId]) return invalidatedFacts;
  const queue = [targetNodeId];
  while (queue.length > 0) {
    const curId = queue.shift();
    if (invalidatedNodes.has(curId)) continue;
    const node = nodes[curId];
    if (!node) continue;
    invalidatedNodes.add(curId);
    const emits = Array.isArray(node.emits) ? node.emits : [];
    for (const ft of emits) invalidatedFacts.add(ft);
    for (const [otherId, other] of Object.entries(nodes)) {
      if (!other || invalidatedNodes.has(otherId)) continue;
      const deps = Array.isArray(other.dependsOn) ? other.dependsOn : [];
      const reqs = Array.isArray(other.requiredFacts) ? other.requiredFacts.map((r) => r.fact) : [];
      if (deps.includes(curId) || reqs.some((ft) => emits.includes(ft))) queue.push(otherId);
    }
  }
  return invalidatedFacts;
}

export function getAllowedScopeModesForLane(lane) {
  return lane === 'integrate'
    ? ['exclude-non-code', 'transitive-cone']
    : ['exclude-non-code', 'transitive-cone', 'narrow-glob'];
}

function hasValidFactForType(facts, factType, currentEpoch, lane, reqOpts = {}) {
  const allowedScopeModes = getAllowedScopeModesForLane(lane);
  const expected = {
    factType, allowedScopeModes, minKind: reqOpts.minKind || 'kernel-delivered',
    ...(reqOpts.capabilityId ? { capabilityId: reqOpts.capabilityId } : {}),
    ...(Array.isArray(reqOpts.allowedKinds) ? { allowedKinds: reqOpts.allowedKinds } : {}),
  };
  for (let i = 0; i < facts.length; i += 1) if (isFactSatisfyingInvariant(facts[i], expected, currentEpoch)) return true;
  return false;
}

export function projectCapabilityLease(opts) {
  const {
    run,
    spec,
    frame,
    facts = [],
    role = 'solo',
    hostCapabilities = { hasPostToolHook: false },
    currentEpoch,
  } = opts ?? {};
  const activeSpec = frame && isPlainObject(frame.spec) ? frame.spec : spec;
  const sortedNodeIds = validateAndSortGraph(activeSpec);
  const runId = run?.run_id ?? run?.runId ?? '';
  const lane = run?.lane ?? activeSpec?.lane ?? currentEpoch?.lane ?? 'draft';
  const epoch = currentEpoch ?? {
    lane,
    isolationMode: run?.isolation_mode ?? run?.isolationMode ?? 'in-place-draft',
    scopeMode: lane === 'integrate' ? 'exclude-non-code' : 'narrow-glob',
    scopeDigests: {},
    policyDigest: 'default',
    baseRefOid: run?.base_ref_oid ?? run?.baseRefOid ?? null,
    policyRefOid: run?.policy_ref_oid ?? run?.policyRefOid ?? null,
  };
  const allowedScopes = getAllowedScopeModesForLane(lane);
  const validPredFacts = currentEpoch
    ? facts.filter((f) => f && isFactSatisfyingInvariant(f, { factType: f.type, allowedScopeModes: allowedScopes, minKind: f.type?.startsWith('observed:') ? 'host-observed' : 'kernel-delivered' }, epoch))
    : facts.filter((f) => f && f.verdict === 'verified' && f.lane === lane);
  const predCtx = {
    fields: {
      lane,
      role,
      riskTier: run?.risk_tier ?? run?.riskTier ?? 'standard',
      isolationMode: run?.isolation_mode ?? run?.isolationMode ?? 'in-place-draft',
    },
    facts: validPredFacts,
    paths: Array.isArray(opts?.changedPaths) ? opts.changedPaths : [],
  };
  const satisfiedNodes = new Set();
  const skippedNodes = new Set();
  for (let i = 0; i < sortedNodeIds.length; i += 1) {
    const nodeId = sortedNodeIds[i];
    const node = activeSpec.nodes[nodeId];
    if (!evaluatePredicate(node.when, predCtx)) {
      skippedNodes.add(nodeId);
      satisfiedNodes.add(nodeId);
      continue;
    }
    const emits = Array.isArray(node.emits) ? node.emits : [];
    const hasCapAttribution = emits.some((ft) => facts.some((f) => f && f.type === ft && f.verdict === 'verified' && Boolean(f.proof?.capabilityId)));
    const emitOpts = { minKind: 'kernel-delivered', ...(node.capabilityId && hasCapAttribution ? { capabilityId: node.capabilityId } : {}) };
    if (emits.length > 0 && emits.every((ft) => hasValidFactForType(facts, ft, epoch, lane, emitOpts))) {
      satisfiedNodes.add(nodeId);
    }
  }
  const activeNodeIds = [];
  const reqMap = new Map();
  const pinnedTools = {};
  const degradedAdvisories = [];
  let hasUniversalBlock = false;
  let hasHostObservedBlock = false;
  let hasEligibleExternalNode = false;
  let desiredSandboxMode = 'read-only';
  const writableSet = new Set();
  for (let i = 0; i < sortedNodeIds.length; i += 1) {
    const nodeId = sortedNodeIds[i];
    if (satisfiedNodes.has(nodeId) || skippedNodes.has(nodeId)) continue;
    const node = activeSpec.nodes[nodeId];
    const deps = Array.isArray(node.dependsOn) ? node.dependsOn : [];
    if (!deps.every((d) => satisfiedNodes.has(d))) continue;
    activeNodeIds.push(nodeId);
    if (node.capabilityId) pinnedTools[nodeId] = [node.capabilityId];
    const reqs = Array.isArray(node.requiredFacts) ? node.requiredFacts : [];
    let nodeUniversalBlocked = false;
    for (let j = 0; j < reqs.length; j += 1) {
      const req = reqs[j];
      const minKind = req.minKind || (req.tier === 'host-observed' ? 'host-observed' : 'kernel-delivered');
      const key = `${req.tier || minKind}:${req.fact}`;
      if (!reqMap.has(key)) reqMap.set(key, { fact: req.fact, tier: req.tier, minKind });
      const satisfied = hasValidFactForType(facts, req.fact, epoch, lane, { minKind });
      if (!satisfied) {
        if (minKind !== 'host-observed') {
          hasUniversalBlock = true;
          nodeUniversalBlocked = true;
        } else if (req.tier === 'host-observed' || minKind === 'host-observed') {
          if (hostCapabilities && hostCapabilities.hasPostToolHook === true) {
            hasHostObservedBlock = true;
          } else {
            degradedAdvisories.push(`Advisory: host-observed prerequisite "${req.fact}" cannot be enforced without a tool hook`);
          }
        }
      }
    }
    const nodeMode = node.sandboxMode ?? (Array.isArray(node.writableGlobs) && node.writableGlobs.length > 0 ? 'sandbox-write' : 'read-only');
    if (nodeMode === 'external-oneway') {
      desiredSandboxMode = 'external-oneway';
      if (!nodeUniversalBlocked) hasEligibleExternalNode = true;
    } else if (nodeMode === 'sandbox-write' && desiredSandboxMode !== 'external-oneway') {
      desiredSandboxMode = 'sandbox-write';
    }
    if (Array.isArray(node.writableGlobs)) {
      for (let k = 0; k < node.writableGlobs.length; k += 1) writableSet.add(node.writableGlobs[k]);
    } else if (nodeMode === 'sandbox-write') {
      writableSet.add('**/*');
    }
  }
  const isReviewer = role === 'reviewer';
  const isCoordinatorIntegrate = lane === 'integrate' && role === 'coordinator';
  const blockedByFacts = hasUniversalBlock || hasHostObservedBlock;
  let sandboxMode;
  if (isReviewer) {
    sandboxMode = 'read-only';
  } else if (isCoordinatorIntegrate) {
    sandboxMode = desiredSandboxMode === 'external-oneway' && hasEligibleExternalNode && !blockedByFacts
      ? 'external-oneway'
      : 'read-only';
  } else {
    sandboxMode = blockedByFacts ? 'read-only' : desiredSandboxMode;
  }
  let writableGlobs = isReviewer || isCoordinatorIntegrate || blockedByFacts || sandboxMode === 'read-only'
    ? []
    : [...writableSet];
  if (writableGlobs.length > 0) {
    const raw = run?.scoped_paths_json ?? run?.scopedPaths;
    const scoped = Array.isArray(raw) ? raw : parseJson(raw, []);
    if (Array.isArray(scoped) && scoped.length > 0) {
      writableGlobs = writableGlobs.includes('**/*') || writableGlobs.includes('**') || writableGlobs.includes('*')
        ? scoped.map(toPosix)
        : writableGlobs.filter((g) => scoped.some((sp) => path.posix.matchesGlob(toPosix(sp), toPosix(g)) || sp === g));
    }
  }
  const allowedTools = ['pf_orient', 'pf_run', 'pf_plan', 'pf_propose', 'pf_artifact', 'read', 'search'];
  if (writableGlobs.length > 0) allowedTools.push('write');
  return {
    runId, role, activeNodeIds, requiredFacts: [...reqMap.values()],
    allowedTools, pinnedTools, writableGlobs, sandboxMode, degradedAdvisories,
  };
}

export function recordFileEdit(store, runId, relPath, threshold = 4) {
  return withImmediateTx(store, () => {
    const row = normalizeRow(store.db.prepare('SELECT edit_counts_json FROM runs WHERE run_id = ?').get(runId));
    if (!row) throw makeError('PF_E_RUN_NOT_FOUND', `Run not found: ${runId}`);
    const counts = parseJson(row.edit_counts_json, {});
    const key = toPosix(relPath);
    const nextCount = (Object.hasOwn(counts, key) ? Number(counts[key]) : 0) + 1;
    counts[key] = nextCount;
    store.db.prepare('UPDATE runs SET edit_counts_json = ?, updated_at = ? WHERE run_id = ?')
      .run(canonicalJson(counts), new Date().toISOString(), runId);
    return { count: nextCount, loopDetected: nextCount >= threshold };
  });
}

export function recordFailureAndCheckStagnation(store, runId, failure) {
  return withImmediateTx(store, () => {
    const row = normalizeRow(
      store.db.prepare('SELECT dead_ends_json, last_failure_fingerprint, stagnation_count, hypothesis_reset_used FROM runs WHERE run_id = ?').get(runId)
    );
    if (!row) throw makeError('PF_E_RUN_NOT_FOUND', `Run not found: ${runId}`);
    const fingerprint = String(failure?.fingerprint ?? 'unknown');
    const summary = String(failure?.summary ?? '');
    const capabilityId = String(failure?.capabilityId ?? '');
    const now = new Date().toISOString();
    const deadEnds = parseJson(row.dead_ends_json, []).filter((item) => item && item.fingerprint !== fingerprint);
    deadEnds.push({ fingerprint, summary, capabilityId, at: now });
    const trimmedDeadEnds = deadEnds.slice(-MAX_DEAD_ENDS);
    const prevFp = row.last_failure_fingerprint;
    const nextStagnation = prevFp === fingerprint ? Number(row.stagnation_count) + 1 : 1;
    const resetUsed = Number(row.hypothesis_reset_used) === 1;
    store.db
      .prepare('UPDATE runs SET dead_ends_json = ?, last_failure_fingerprint = ?, stagnation_count = ?, updated_at = ? WHERE run_id = ?')
      .run(canonicalJson(trimmedDeadEnds), fingerprint, nextStagnation, now, runId);
    const stagnated = nextStagnation >= 2;
    const canResetWithHypothesis = stagnated && !resetUsed;
    return {
      stagnated, canResetWithHypothesis,
      action: !stagnated ? 'continue' : canResetWithHypothesis ? 'require_hypothesis' : 'escalate_human',
      deadEnds: trimmedDeadEnds,
    };
  });
}

export function resetStagnationWithHypothesis(store, runId, hypothesis) {
  if (typeof hypothesis !== 'string' || hypothesis.trim().length === 0) {
    return { ok: false, reason: 'Non-empty hypothesis is required' };
  }
  return withImmediateTx(store, () => {
    const row = normalizeRow(store.db.prepare('SELECT hypothesis_reset_used FROM runs WHERE run_id = ?').get(runId));
    if (!row) return { ok: false, reason: `Run not found: ${runId}` };
    if (Number(row.hypothesis_reset_used) !== 0) {
      return { ok: false, reason: 'Hypothesis reset already consumed for this run' };
    }
    const now = new Date().toISOString();
    const cleaned = hypothesis.trim();
    store.db
      .prepare('UPDATE runs SET stagnation_count = 0, last_failure_fingerprint = NULL, hypothesis_reset_used = 1, active_hypothesis = ?, updated_at = ? WHERE run_id = ?')
      .run(cleaned, now, runId);
    appendRunEvent(store, runId, 'hypothesis_reset', { hypothesis: cleaned });
    return { ok: true };
  });
}

export const executeSubgraphFrame = createSubgraphExecutor({
  validateAndSortGraph,
  computeStepKey,
  projectCapabilityLease,
});