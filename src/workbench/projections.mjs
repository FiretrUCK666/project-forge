// Read-only Workbench projections: epoch reconstruction, focus track,
// rule trace, 4-column causal graph, run enrichment, and studio skill discovery.

import fs from 'node:fs';
import path from 'node:path';
import { isPlainObj, isSafeId, parseJson, readJsonSafe } from '../kernel/primitives.mjs';
import { normalizeRow } from '../kernel/store.mjs';
import { isFactSatisfyingInvariant, listRunFacts } from '../kernel/facts.mjs';
import { getAllowedScopeModesForLane, validateAndSortGraph } from '../kernel/graph.mjs';
import { listPendingInterrupts } from '../kernel/policy.mjs';
import { deriveEnforcementGrade, derivePostHookOnline } from '../kernel/mcp-server.mjs';
import { resolveEffectiveRules } from '../kernel/rules.mjs';
import { listWorkflowSpecs, loadWorkflowSpec } from '../kernel/workflows.mjs';

export function buildWorkbenchEpoch(store, run, facts = []) {
  const ws = normalizeRow(store.db.prepare('SELECT policy_digest, policy_ref_oid FROM workspaces WHERE workspace_id = ?').get(run.workspace_id));
  const factEpochFloors = parseJson(run.fact_epoch_floors_json, {});
  const lastScoped = [...facts].reverse().find((f) => isPlainObj(f?.epoch?.scopeDigests) && Object.keys(f.epoch.scopeDigests).length > 0);
  return {
    lane: run.lane,
    isolationMode: run.isolation_mode,
    scopeMode: run.lane === 'integrate' ? 'exclude-non-code' : 'narrow-glob',
    scopeDigests: lastScoped?.epoch?.scopeDigests || {},
    policyDigest: ws?.policy_digest || 'default',
    baseRefOid: run.base_ref_oid ?? null,
    policyRefOid: run.policy_ref_oid ?? ws?.policy_ref_oid ?? null,
    rewindEpoch: Number(run.rewind_epoch ?? 0),
    factEpochFloors: isPlainObj(factEpochFloors) ? factEpochFloors : {},
  };
}

export const listWorkflowFiles = (defaultsDir, pfHome) => listWorkflowSpecs({ pfHome, defaultsDir });

export const loadWorkflowSpecForRun = (defaultsDir, pfHome, run) => loadWorkflowSpec({
  pfHome, defaultsDir, workflowId: run.workflow_id, lane: run.lane, graphOverrideJson: run.graph_override_json,
});

export function findReferencingLoops(store, defaultsDir, pfHome, assetId) {
  const refs = new Set();
  const checkSpec = (label, spec) => {
    if (!isPlainObj(spec)) return;
    if (isPlainObj(spec.nodes)) {
      for (const [nodeId, node] of Object.entries(spec.nodes)) {
        if (!isPlainObj(node)) continue;
        if (nodeId === assetId || node.capabilityId === assetId || node.skillId === assetId || node.skillUri === assetId || node.skillUri === `skill://global/${assetId}` || node.skillUri === `skill://repo/${assetId}` || node.toolId === assetId || node.subgraphRef === assetId || node.guideRef === assetId || node.guideRef === `${assetId}.md` || (Array.isArray(node.skills) && node.skills.includes(assetId)) || (Array.isArray(node.tools) && node.tools.includes(assetId)) || (Array.isArray(node.dependsOn) && node.dependsOn.includes(assetId))) refs.add(label);
      }
    }
    if (Array.isArray(spec.invariants) && spec.invariants.some((inv) => inv && (inv.id === assetId || inv.capabilityId === assetId))) refs.add(label);
  };
  for (const wf of listWorkflowFiles(defaultsDir, pfHome)) checkSpec(wf.id, wf.merged);
  for (const raw of store.db.prepare('SELECT run_id, workflow_id, graph_override_json FROM runs WHERE status IN (?, ?)').all('active', 'awaiting_human')) {
    const r = normalizeRow(raw);
    if (!r) continue;
    const ov = parseJson(r.graph_override_json, null);
    if (isPlainObj(ov) && Object.keys(ov).length > 0) checkSpec(`${r.workflow_id} (${r.run_id})`, ov);
  }
  return [...refs];
}

export function buildFocusProjection(store, defaultsDir, pfHome, run) {
  if (!run) return null;
  const spec = loadWorkflowSpecForRun(defaultsDir, pfHome, run);
  const facts = listRunFacts(store, run.run_id);
  const events = store.db.prepare('SELECT seq, kind, payload_json, created_at FROM run_events WHERE run_id = ? ORDER BY seq DESC LIMIT 60').all(run.run_id).map((r) => {
    const row = normalizeRow(r);
    return { seq: Number(row.seq), kind: row.kind, payload: parseJson(row.payload_json, {}), createdAt: row.created_at };
  }).reverse();
  const verifiedTypes = new Set(facts.filter((f) => isFactSatisfyingInvariant(f, { factType: f.type, allowedScopeModes: getAllowedScopeModesForLane(run.lane) }, buildWorkbenchEpoch(store, run, facts))).map((f) => f.type));
  let sortedNodes = [];
  try { sortedNodes = validateAndSortGraph(spec); } catch { sortedNodes = Object.keys(spec.nodes || {}); }
  const steps = sortedNodes.map((nodeId) => {
    const node = spec.nodes[nodeId];
    const emits = Array.isArray(node?.emits) ? node.emits : [];
    const done = emits.length > 0 && emits.every((e) => verifiedTypes.has(e));
    const failed = facts.some((f) => f.subject === nodeId && f.verdict === 'failed');
    return {
      nodeId, capabilityId: node?.capabilityId || '', role: node?.role || 'solo', rejectTo: node?.rejectTo || null,
      dependsOn: Array.isArray(node?.dependsOn) ? node.dependsOn : [],
      requiredFacts: Array.isArray(node?.requiredFacts) ? node.requiredFacts : [],
      emits, maxRetries: node?.maxRetries ?? null, sandboxMode: node?.sandboxMode || 'read-only',
      status: done ? 'done' : failed ? 'failed' : 'pending',
    };
  });
  const slots = facts.flatMap((f) => (Array.isArray(f.artifacts) ? f.artifacts : []).filter((a) => isPlainObj(a) && a.slot === 'workbenchTab' && typeof a.blobSha256 === 'string').map((a) => ({ title: a.title || f.subject, blobSha256: a.blobSha256, workspaceId: run.workspace_id })));
  return {
    runId: run.run_id, workspaceId: run.workspace_id, workflowId: run.workflow_id, lane: run.lane, isolationMode: run.isolation_mode,
    riskTier: run.risk_tier, status: run.status, activeStep: steps.find((s) => s.status !== 'done') || steps[steps.length - 1] || null,
    steps, factsCount: facts.length, events, pendingInterrupts: listPendingInterrupts(store, { runId: run.run_id }), slots,
  };
}

export function buildRuleTrace(store, defaultsDir, pfHome, run) {
  const spec = loadWorkflowSpecForRun(defaultsDir, pfHome, run);
  const ws = normalizeRow(store.db.prepare('SELECT * FROM workspaces WHERE workspace_id = ?').get(run.workspace_id));
  const facts = listRunFacts(store, run.run_id);
  const epoch = buildWorkbenchEpoch(store, run, facts);
  const scopes = getAllowedScopeModesForLane(run.lane);
  const invariants = (Array.isArray(spec.invariants) ? spec.invariants : []).map((inv) => {
    const m = facts.find((f) => isFactSatisfyingInvariant(f, { factType: inv.factType, capabilityId: inv.capabilityId, allowedScopeModes: scopes }, epoch));
    return { id: inv.id, factType: inv.factType, capabilityId: inv.capabilityId, waivable: Boolean(inv.waivable), provenance: ws?.mode === 'team' && inv.waivable === false ? 'Layer 1' : 'Factory', status: m ? 'passed' : 'missing', factId: m ? m.factId : null };
  });
  const driftWarnings = ws?.policy_ref_oid && run.policy_ref_oid && ws.policy_ref_oid !== run.policy_ref_oid ? [`policyRefOid drifted (${run.policy_ref_oid} -> ${ws.policy_ref_oid})`] : [];
  return { runId: run.run_id, workflowId: run.workflow_id, lane: run.lane, invariants, driftWarnings };
}

export function listStudioSkills(pfHome) {
  const out = [];
  const dir = path.join(pfHome, 'skills');
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isDirectory() || !isSafeId(ent.name)) continue;
    const mdPath = path.join(dir, ent.name, 'SKILL.md');
    if (!fs.existsSync(mdPath)) continue;
    const sidecar = readJsonSafe(path.join(pfHome, 'sidecars', `${ent.name}.pf.json`), null);
    out.push({ id: ent.name, source: 'global', path: mdPath, trustLevel: sidecar && (sidecar.verifierId || sidecar.subgraph) ? 'verified' : 'advisory', hasSidecar: Boolean(sidecar) });
  }
  return out;
}

export function enrichRuns(runs, wsNameById) {
  const activeCounts = new Map();
  for (const r of runs) {
    if (r.status === 'active' || r.status === 'awaiting_human') activeCounts.set(r.workspace_id, (activeCounts.get(r.workspace_id) || 0) + 1);
  }
  return runs.map((r) => {
    const wsName = wsNameById.get(r.workspace_id) || r.workspace_id;
    const tag = r.session_key ? String(r.session_key).slice(-6) : String(r.run_id).slice(-6);
    return {
      ...r, runId: r.run_id, workspaceId: r.workspace_id, workflowId: r.workflow_id,
      isolationMode: r.isolation_mode, riskTier: r.risk_tier, sessionKey: r.session_key ?? null,
      humanTitle: `${wsName} / ${r.lane === 'integrate' ? '正式合入' : '草稿探索'} (${tag})`,
      parallelRunsCount: activeCounts.get(r.workspace_id) || 0,
      postHookOnline: derivePostHookOnline(r),
      enforcementGrade: deriveEnforcementGrade(r),
    };
  });
}

export function buildCausalGraph(store, ctx, workspaceId, run) {
  const spec = run ? ctx.loadWorkflowSpecForRun(run) : (ctx.listWorkflowFiles().find((w) => w.id === 'integrate-feature')?.merged || { id: 'integrate-feature', nodes: {}, invariants: [] });
  const facts = run ? listRunFacts(store, run.run_id) : [];
  const rules = resolveEffectiveRules(store, { workspaceId, runId: run?.run_id ?? null });
  const epoch = run && ctx.buildWorkbenchEpoch ? ctx.buildWorkbenchEpoch(run, facts) : null;
  const scopes = run ? getAllowedScopeModesForLane(run.lane) : ['exclude-non-code', 'transitive-cone', 'narrow-glob'];
  const verifiedSet = new Set(
    (epoch ? facts.filter((f) => isFactSatisfyingInvariant(f, { factType: f.type, allowedScopeModes: scopes }, epoch)) : facts.filter((f) => f.verdict === 'verified'))
      .map((f) => f.type)
  );
  const failedSet = new Set(facts.filter((f) => f.verdict === 'failed').map((f) => f.type));
  const grade = run ? deriveEnforcementGrade(run) : 'mcp_advisory';
  let sortedIds = [];
  try { sortedIds = validateAndSortGraph(spec); } catch { sortedIds = Object.keys(spec.nodes || {}); }

  const actions = [];
  const factNodes = new Map();
  const mechanisms = [];
  const ruleNodes = [];
  const edges = [];

  for (const nodeId of sortedIds) {
    const node = spec.nodes[nodeId];
    if (!node) continue;
    const emits = Array.isArray(node.emits) ? node.emits : [];
    const done = emits.length > 0 && emits.every((e) => verifiedSet.has(e));
    const failed = facts.some((f) => f.subject === nodeId && f.verdict === 'failed');
    const actId = `act:${nodeId}`;
    actions.push({
      id: actId, nodeId, title: node.title || nodeId, subtitle: node.description || `执行能力 ${node.capabilityId || nodeId}`,
      capabilityId: node.capabilityId || '', role: node.role || 'solo', sandboxMode: node.sandboxMode || 'read-only',
      status: done ? 'done' : failed ? 'failed' : 'pending', backRules: (node.requiredFacts || []).map((r) => r.fact),
    });
    for (const ft of emits) {
      const fid = `fact:${ft}`;
      if (!factNodes.has(fid)) {
        const m = facts.find((f) => f.type === ft);
        factNodes.set(fid, { id: fid, factType: ft, title: ft, verdict: verifiedSet.has(ft) ? 'verified' : failedSet.has(ft) ? 'failed' : 'missing', factId: m?.factId ?? null });
      }
      edges.push({ from: actId, to: fid, kind: 'emits', active: verifiedSet.has(ft) });
    }
  }

  for (const inv of Array.isArray(spec.invariants) ? spec.invariants : []) {
    const mechId = `mech:${inv.id}`;
    const ok = verifiedSet.has(inv.factType);
    mechanisms.push({ id: mechId, title: inv.title || inv.id, kind: 'invariant', capabilityId: inv.capabilityId || '', status: ok ? 'ok' : 'pending', detail: `需要已验证事实 ${inv.factType}` });
    const fid = `fact:${inv.factType}`;
    if (!factNodes.has(fid)) factNodes.set(fid, { id: fid, factType: inv.factType, title: inv.factType, verdict: ok ? 'verified' : 'missing', factId: null });
    edges.push({ from: fid, to: mechId, kind: 'feeds', active: ok });
    const rid = `rule:inv:${inv.id}`;
    ruleNodes.push({ id: rid, ruleId: inv.id, title: inv.title || inv.id, kind: 'require_check', outcome: inv.waivable ? 'require_approval' : 'deny', status: ok ? 'satisfied' : 'active', sourceQuote: inv.waivable ? '可申请人类豁免' : '流程核心不变量', enforcementGrade: grade });
    edges.push({ from: mechId, to: rid, kind: 'guards', active: !ok });
  }

  for (const r of rules) {
    const rid = `rule:${r.ruleId}`;
    const mechId = `mech:rule:${r.ruleId}`;
    mechanisms.push({ id: mechId, title: `${r.kind} (${r.target})`, kind: r.kind, status: r.enabled ? 'ok' : 'pending', detail: r.requirement || r.description || r.title });
    ruleNodes.push({ id: rid, ruleId: r.ruleId, title: r.title, kind: r.kind, outcome: r.outcome, status: r.enabled ? 'active' : 'disabled', sourceQuote: r.sourceQuote, enforcementGrade: grade });
    edges.push({ from: mechId, to: rid, kind: 'guards', active: r.enabled });
    if (actions.length > 0) edges.push({ from: actions[0].id, to: mechId, kind: 'requires', active: r.enabled });
  }

  const drift = [];
  if (run && workspaceId) {
    const ws = normalizeRow(store.db.prepare('SELECT policy_ref_oid FROM workspaces WHERE workspace_id = ?').get(workspaceId));
    if (ws?.policy_ref_oid && run.policy_ref_oid && ws.policy_ref_oid !== run.policy_ref_oid) {
      drift.push({ kind: 'policy_ref_drift', message: `策略版本已漂移 (${run.policy_ref_oid} -> ${ws.policy_ref_oid})` });
    }
  }
  return { columns: { actions, facts: [...factNodes.values()], mechanisms, rules: ruleNodes }, edges, drift };
}
