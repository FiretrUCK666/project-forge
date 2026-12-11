// Axiom 2: id-keyed StepGraph, RFC 7396 Merge Patch with prototype guard,
// pure JSON predicate AST, CapabilityLease projection, stepKey, and loop/stagnation brakes.

import path from 'node:path';
import {
  appendRunEvent,
  canonicalJson,
  normalizeRow,
  sha256Hex,
  withImmediateTx,
} from './store.mjs';
import {
  createMerkleRollupFact,
  emitFact,
  isFactSatisfyingInvariant,
  listRunFacts,
  verifyMerkleRollup,
} from './facts.mjs';

export const MAX_SUBGRAPH_DEPTH = 8;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_DEAD_ENDS = 20;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function makeError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function assertSafeKeys(obj) {
  if (!isPlainObject(obj)) return;
  const names = Object.getOwnPropertyNames(obj);
  for (let i = 0; i < names.length; i += 1) {
    if (FORBIDDEN_KEYS.has(names[i])) {
      throw makeError('PF_E_PROTO_POLLUTION', `Forbidden key "${names[i]}" in JSON patch`);
    }
  }
}

function cloneSafe(value) {
  if (Array.isArray(value)) {
    return value.map((item) => cloneSafe(item));
  }
  if (isPlainObject(value)) {
    assertSafeKeys(value);
    const out = {};
    for (const k of Object.keys(value)) {
      if (Object.hasOwn(value, k)) {
        out[k] = cloneSafe(value[k]);
      }
    }
    return out;
  }
  return value;
}

// RFC 7396 JSON Merge Patch (~25 lines core logic + prototype pollution guard).
export function applyMergePatch(target, patch) {
  if (!isPlainObject(patch)) return cloneSafe(patch);
  assertSafeKeys(patch);
  const out = isPlainObject(target) ? cloneSafe(target) : {};
  for (const key of Object.keys(patch)) {
    if (!Object.hasOwn(patch, key)) continue;
    if (patch[key] === null) {
      delete out[key];
    } else {
      out[key] = applyMergePatch(Object.hasOwn(out, key) ? out[key] : undefined, patch[key]);
    }
  }
  return out;
}

export function makeMergePatch(base, edited) {
  if (!isPlainObject(base) || !isPlainObject(edited)) return cloneSafe(edited);
  assertSafeKeys(base);
  assertSafeKeys(edited);
  const patch = {};
  for (const key of Object.keys(base)) {
    if (Object.hasOwn(base, key) && !Object.hasOwn(edited, key)) {
      patch[key] = null;
    }
  }
  for (const key of Object.keys(edited)) {
    if (!Object.hasOwn(edited, key)) continue;
    if (!Object.hasOwn(base, key)) {
      patch[key] = cloneSafe(edited[key]);
    } else if (canonicalJson(base[key]) !== canonicalJson(edited[key])) {
      patch[key] = makeMergePatch(base[key], edited[key]);
    }
  }
  return patch;
}

function normalizePosixPath(p) {
  return String(p ?? '').split('\\').join('/');
}

function resolveField(ctx, fieldPath) {
  if (typeof fieldPath !== 'string' || fieldPath.length === 0) return undefined;
  const parts = fieldPath.split('.');
  const root = isPlainObject(ctx?.fields) ? ctx.fields : ctx;
  let cur = root;
  for (let i = 0; i < parts.length; i += 1) {
    const seg = parts[i];
    if (FORBIDDEN_KEYS.has(seg)) return undefined;
    if (!cur || typeof cur !== 'object' || !Object.hasOwn(cur, seg)) {
      return undefined;
    }
    cur = cur[seg];
  }
  return cur;
}

export function evaluatePredicate(pred, ctx = {}) {
  if (pred === undefined || pred === null) return true;
  if (!isPlainObject(pred) || typeof pred.op !== 'string') {
    throw makeError('PF_E_INVALID_PREDICATE', 'Predicate must be an object with string op');
  }
  const op = pred.op;
  if (op === 'all') {
    if (!Array.isArray(pred.args)) throw makeError('PF_E_INVALID_PREDICATE', 'all requires args array');
    return pred.args.every((item) => evaluatePredicate(item, ctx));
  }
  if (op === 'any') {
    if (!Array.isArray(pred.args)) throw makeError('PF_E_INVALID_PREDICATE', 'any requires args array');
    return pred.args.some((item) => evaluatePredicate(item, ctx));
  }
  if (op === 'not') {
    return !evaluatePredicate(pred.arg, ctx);
  }
  if (op === 'eq') return resolveField(ctx, pred.field) === pred.value;
  if (op === 'ne') return resolveField(ctx, pred.field) !== pred.value;
  if (op === 'gt') return resolveField(ctx, pred.field) > pred.value;
  if (op === 'gte') return resolveField(ctx, pred.field) >= pred.value;
  if (op === 'lt') return resolveField(ctx, pred.field) < pred.value;
  if (op === 'lte') return resolveField(ctx, pred.field) <= pred.value;
  if (op === 'in') {
    if (!Array.isArray(pred.values)) throw makeError('PF_E_INVALID_PREDICATE', 'in requires values array');
    return pred.values.includes(resolveField(ctx, pred.field));
  }
  if (op === 'exists') return resolveField(ctx, pred.field) !== undefined;
  if (op === 'hasFact') {
    const facts = Array.isArray(ctx?.facts) ? ctx.facts : [];
    const expectedVerdict = pred.verdict ?? 'verified';
    return facts.some((f) => f && f.type === pred.factType && f.verdict === expectedVerdict);
  }
  if (op === 'pathMatches') {
    if (typeof pred.glob !== 'string' || pred.glob.length === 0) {
      throw makeError('PF_E_INVALID_PREDICATE', 'pathMatches requires non-empty glob');
    }
    const paths = Array.isArray(ctx?.paths)
      ? ctx.paths
      : Array.isArray(ctx?.changedPaths)
        ? ctx.changedPaths
        : [];
    return paths.some((p) => path.posix.matchesGlob(normalizePosixPath(p), normalizePosixPath(pred.glob)));
  }
  throw makeError('PF_E_INVALID_PREDICATE', `Unsupported predicate op: ${op}`);
}

function compareUtf16(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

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

  // DFS cycle detection, topological depth, and ancestor sets.
  const state = new Map(); // 0=unvisited, 1=visiting, 2=visited
  const depth = new Map();
  const ancestors = new Map();

  function visit(nodeId) {
    const st = state.get(nodeId) ?? 0;
    if (st === 1) {
      throw makeError('PF_E_GRAPH_CYCLE', `Cycle detected involving node "${nodeId}"`);
    }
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
      for (const a of ancestors.get(depId)) {
        anc.add(a);
      }
    }

    depth.set(nodeId, maxDepDepth + 1);
    ancestors.set(nodeId, anc);
    state.set(nodeId, 2);
  }

  for (const nodeId of activeNodes.keys()) {
    visit(nodeId);
  }

  // Strict topological ancestor validation for rejectTo.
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
    return compareUtf16(a, b);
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

function hasValidFactForType(facts, factType, currentEpoch, lane) {
  const allowedScopeModes = getAllowedScopeModesForLane(lane);
  for (let i = 0; i < facts.length; i += 1) {
    if (
      isFactSatisfyingInvariant(
        facts[i],
        { factType, allowedScopeModes },
        currentEpoch
      )
    ) {
      return true;
    }
  }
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
    ? facts.filter((f) => f && isFactSatisfyingInvariant(f, { factType: f.type, allowedScopeModes: allowedScopes }, epoch))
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
    if (emits.length > 0 && emits.every((ft) => hasValidFactForType(facts, ft, epoch, lane))) {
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
    if (node.capabilityId) {
      pinnedTools[nodeId] = [node.capabilityId];
    }

    const reqs = Array.isArray(node.requiredFacts) ? node.requiredFacts : [];
    let nodeUniversalBlocked = false;
    for (let j = 0; j < reqs.length; j += 1) {
      const req = reqs[j];
      const key = `${req.tier}:${req.fact}`;
      if (!reqMap.has(key)) {
        reqMap.set(key, { fact: req.fact, tier: req.tier });
      }
      const satisfied = hasValidFactForType(facts, req.fact, epoch, lane);
      if (!satisfied) {
        if (req.tier === 'universal') {
          hasUniversalBlock = true;
          nodeUniversalBlocked = true;
        } else if (req.tier === 'host-observed') {
          if (hostCapabilities && hostCapabilities.hasPostToolHook === true) {
            hasHostObservedBlock = true;
          } else {
            degradedAdvisories.push(
              `Advisory: host-observed prerequisite "${req.fact}" cannot be enforced without PostToolUse hook`
            );
          }
        }
      }
    }

    const nodeMode = node.sandboxMode ?? (Array.isArray(node.writableGlobs) && node.writableGlobs.length > 0 ? 'sandbox-write' : 'read-only');
    if (nodeMode === 'external-oneway') {
      desiredSandboxMode = 'external-oneway';
      if (!nodeUniversalBlocked) {
        hasEligibleExternalNode = true;
      }
    } else if (nodeMode === 'sandbox-write' && desiredSandboxMode !== 'external-oneway') {
      desiredSandboxMode = 'sandbox-write';
    }
    if (Array.isArray(node.writableGlobs)) {
      for (let k = 0; k < node.writableGlobs.length; k += 1) {
        writableSet.add(node.writableGlobs[k]);
      }
    } else if (nodeMode === 'sandbox-write') {
      writableSet.add('**/*');
    }
  }

  // Physical write prohibition for coordinator in integrate lane and reviewer everywhere.
  // Coordinator in integrate lane keeps writableGlobs=[] while permitting external-oneway once prerequisites are satisfied.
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
    let scoped = [];
    try {
      const raw = run?.scoped_paths_json ?? run?.scopedPaths;
      scoped = Array.isArray(raw) ? raw : JSON.parse(raw || '[]');
    } catch { scoped = []; }
    if (Array.isArray(scoped) && scoped.length > 0) {
      writableGlobs = writableGlobs.includes('**/*') || writableGlobs.includes('**') || writableGlobs.includes('*')
        ? scoped.map(normalizePosixPath)
        : writableGlobs.filter((g) => scoped.some((sp) => path.posix.matchesGlob(normalizePosixPath(sp), normalizePosixPath(g)) || sp === g));
    }
  }

  const allowedTools = ['pf_orient', 'pf_run', 'pf_plan', 'pf_propose', 'pf_artifact', 'Read', 'Grep', 'Glob'];
  if (writableGlobs.length > 0) {
    allowedTools.push('Edit', 'Write');
  }

  return {
    runId,
    role,
    activeNodeIds,
    requiredFacts: [...reqMap.values()],
    allowedTools,
    pinnedTools,
    writableGlobs,
    sandboxMode,
    degradedAdvisories,
  };
}

export function recordFileEdit(store, runId, relPath, threshold = 4) {
  return withImmediateTx(store, () => {
    const row = normalizeRow(
      store.db.prepare('SELECT edit_counts_json FROM runs WHERE run_id = ?').get(runId)
    );
    if (!row) {
      throw makeError('PF_E_RUN_NOT_FOUND', `Run not found: ${runId}`);
    }
    const counts = JSON.parse(row.edit_counts_json || '{}');
    const key = normalizePosixPath(relPath);
    const nextCount = (Object.hasOwn(counts, key) ? Number(counts[key]) : 0) + 1;
    counts[key] = nextCount;
    const now = new Date().toISOString();
    store.db
      .prepare('UPDATE runs SET edit_counts_json = ?, updated_at = ? WHERE run_id = ?')
      .run(canonicalJson(counts), now, runId);
    return {
      count: nextCount,
      loopDetected: nextCount >= threshold,
    };
  });
}

export function recordFailureAndCheckStagnation(store, runId, failure) {
  return withImmediateTx(store, () => {
    const row = normalizeRow(
      store.db
        .prepare(
          'SELECT dead_ends_json, last_failure_fingerprint, stagnation_count, hypothesis_reset_used FROM runs WHERE run_id = ?'
        )
        .get(runId)
    );
    if (!row) {
      throw makeError('PF_E_RUN_NOT_FOUND', `Run not found: ${runId}`);
    }
    const fingerprint = String(failure?.fingerprint ?? 'unknown');
    const summary = String(failure?.summary ?? '');
    const capabilityId = String(failure?.capabilityId ?? '');
    const now = new Date().toISOString();

    const deadEnds = JSON.parse(row.dead_ends_json || '[]').filter(
      (item) => item && item.fingerprint !== fingerprint
    );
    deadEnds.push({ fingerprint, summary, capabilityId, at: now });
    const trimmedDeadEnds = deadEnds.slice(-MAX_DEAD_ENDS);

    const prevFp = row.last_failure_fingerprint;
    const nextStagnation = prevFp === fingerprint ? Number(row.stagnation_count) + 1 : 1;
    const resetUsed = Number(row.hypothesis_reset_used) === 1;

    store.db
      .prepare(
        'UPDATE runs SET dead_ends_json = ?, last_failure_fingerprint = ?, stagnation_count = ?, updated_at = ? WHERE run_id = ?'
      )
      .run(canonicalJson(trimmedDeadEnds), fingerprint, nextStagnation, now, runId);

    const stagnated = nextStagnation >= 2;
    const canResetWithHypothesis = stagnated && !resetUsed;
    return {
      stagnated,
      canResetWithHypothesis,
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
    const row = normalizeRow(
      store.db
        .prepare('SELECT hypothesis_reset_used FROM runs WHERE run_id = ?')
        .get(runId)
    );
    if (!row) {
      return { ok: false, reason: `Run not found: ${runId}` };
    }
    if (Number(row.hypothesis_reset_used) !== 0) {
      return { ok: false, reason: 'Hypothesis reset already consumed for this run' };
    }
    const now = new Date().toISOString();
    const cleaned = hypothesis.trim();
    store.db
      .prepare(
        'UPDATE runs SET stagnation_count = 0, last_failure_fingerprint = NULL, hypothesis_reset_used = 1, active_hypothesis = ?, updated_at = ? WHERE run_id = ?'
      )
      .run(cleaned, now, runId);
    appendRunEvent(store, runId, 'hypothesis_reset', { hypothesis: cleaned });
    return { ok: true };
  });
}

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

export async function executeSubgraphFrame(ctx, frame, opts = {}) {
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
}
