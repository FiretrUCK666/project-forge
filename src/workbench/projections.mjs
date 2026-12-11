// Read-only Workbench projections: epoch reconstruction, focus track,
// rule trace, run enrichment, and studio skill discovery.
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObj, isSafeId, parseJson, readJsonSafe, sha256Hex } from '../kernel/primitives.mjs';
import { canonicalJson, normalizeRow } from '../kernel/store.mjs';
import { isFactSatisfyingInvariant, listRunFacts } from '../kernel/facts.mjs';
import { getAllowedScopeModesForLane, NODE_FIELD_SCHEMA, validateAndSortGraph } from '../kernel/graph.mjs';
import { listPendingInterrupts } from '../kernel/policy.mjs';
import { deriveEnforcementGrade, derivePostHookOnline } from '../kernel/mcp-server.mjs';
import { ASSET_KINDS, computeRuleGuarantee, computeWorkflowGuarantee, PROPOSAL_KINDS, resolveEffectiveRules, RULE_KINDS, RULE_OUTCOMES, RULE_PHASES, RULE_SCOPES } from '../kernel/rules.mjs';
import { listWorkflowSpecs, loadWorkflowSpec } from '../kernel/workflows.mjs';

export const CAPABILITY_GROUPS = Object.freeze([
  { id: 'workspace', zh: '代码与工作区', en: 'Code & Workspace' },
  { id: 'verify', zh: '验证与安全', en: 'Verify & Security' },
  { id: 'review', zh: '审查与门禁', en: 'Review & Gates' },
  { id: 'forge', zh: 'Forge 与 PR', en: 'Forge & PR' },
]);

export function listExecutableCapabilities(registry) {
  const out = [];
  for (const reg of registry?.listCapabilities?.() || []) {
    if (!reg?.id || typeof reg.execute !== 'function') continue;
    const meta = isPlainObj(reg.metadata) ? reg.metadata : {};
    const group = meta.group || (reg.id.startsWith('pf.forge.') ? 'forge' : reg.id.startsWith('pf.review.') ? 'review' : reg.id.startsWith('pf.git.') || reg.id.startsWith('pf.workspace.') ? 'workspace' : 'verify');
    const role = meta.defaultRole || meta.role || (group === 'review' ? 'reviewer' : group === 'forge' ? 'coordinator' : 'solo');
    const sandboxMode = meta.defaultSandbox || meta.sandboxMode || (reg.effect === 'write' ? 'sandbox-write' : reg.effect === 'external' ? 'external-oneway' : 'read-only');
    out.push({
      id: reg.id, group, role, defaultRole: role, sandboxMode, defaultSandbox: sandboxMode,
      preset: Boolean(meta.preset), supportsSlot: Boolean(meta.supportsSlot),
      emits: [...(reg.emits || [])], effect: reg.effect, version: reg.version || '1.0.0', registered: true,
    });
  }
  return out;
}

export function buildWorkbenchEpoch(store, run, facts = []) {
  const ws = normalizeRow(store.db.prepare('SELECT policy_digest, policy_ref_oid FROM workspaces WHERE workspace_id = ?').get(run.workspace_id));
  const factEpochFloors = parseJson(run.fact_epoch_floors_json, {});
  const frozenSnap = parseJson(run.frozen_snapshot_json, {});
  const lastScoped = [...facts].reverse().find((f) => isPlainObj(f?.epoch?.scopeDigests) && Object.keys(f.epoch.scopeDigests).length > 0);
  return {
    lane: run.lane, isolationMode: run.isolation_mode, scopeMode: run.lane === 'integrate' ? 'exclude-non-code' : 'narrow-glob',
    scopeDigests: lastScoped?.epoch?.scopeDigests || {}, policyDigest: ws?.policy_digest || 'default',
    baseRefOid: run.base_ref_oid ?? null, policyRefOid: run.policy_ref_oid ?? ws?.policy_ref_oid ?? null,
    rewindEpoch: Number(run.rewind_epoch ?? 0), factEpochFloors: isPlainObj(factEpochFloors) ? factEpochFloors : {},
    ...(typeof frozenSnap?.specDigest === 'string' ? { specDigest: frozenSnap.specDigest } : {}),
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
  const verifiedTypes = new Set(facts.filter((f) => isFactSatisfyingInvariant(f, { factType: f.type, allowedScopeModes: getAllowedScopeModesForLane(run.lane), minKind: 'kernel-delivered' }, buildWorkbenchEpoch(store, run, facts))).map((f) => f.type));
  let sortedNodes = [];
  try { sortedNodes = validateAndSortGraph(spec); } catch { sortedNodes = Object.keys(spec.nodes || {}); }
  const steps = sortedNodes.map((nodeId) => {
    const node = spec.nodes[nodeId];
    const emits = Array.isArray(node?.emits) ? node.emits : [];
    const done = emits.length > 0 && emits.every((e) => verifiedTypes.has(e));
    const failed = facts.some((f) => f.subject === nodeId && f.verdict === 'failed');
    return {
      nodeId, title: node?.title || null, capabilityId: node?.capabilityId || '', role: node?.role || 'solo', rejectTo: node?.rejectTo || null,
      slot: node?.input?.slot || null, skillId: node?.skillId || null,
      dependsOn: Array.isArray(node?.dependsOn) ? node.dependsOn : [],
      requiredFacts: Array.isArray(node?.requiredFacts) ? node.requiredFacts : [],
      emits, maxRetries: node?.maxRetries ?? null, sandboxMode: node?.sandboxMode || 'read-only',
      status: done ? 'done' : failed ? 'failed' : 'pending',
    };
  });
  const slots = facts.flatMap((f) => (Array.isArray(f.artifacts) ? f.artifacts : []).filter((a) => isPlainObj(a) && a.slot === 'workbenchTab' && typeof a.blobSha256 === 'string').map((a) => ({ title: a.title || f.subject, blobSha256: a.blobSha256, workspaceId: run.workspace_id })));
  const frozenSnap = parseJson(run.frozen_snapshot_json, {});
  const frozenRules = Array.isArray(frozenSnap?.rules) ? frozenSnap.rules : [];
  const liveRules = resolveEffectiveRules(store, { workspaceId: run.workspace_id, runId: run.run_id });
  const rulesDrifted = Array.isArray(frozenSnap?.rules) ? sha256Hex(canonicalJson(frozenRules)) !== sha256Hex(canonicalJson(liveRules)) : false;
  const epoch = buildWorkbenchEpoch(store, run, facts);
  const scopes = getAllowedScopeModesForLane(run.lane);
  const invariants = [
    ...(Array.isArray(spec.invariants) ? spec.invariants : []).map((inv) => {
      const m = facts.find((f) => isFactSatisfyingInvariant(f, { factType: inv.factType, capabilityId: inv.capabilityId, allowedScopeModes: scopes, minKind: 'kernel-delivered' }, epoch));
      return { id: inv.id, title: inv.title || inv.id, factType: inv.factType, waivable: Boolean(inv.waivable), status: m ? 'passed' : 'missing', guaranteeKind: 'kernel-exec' };
    }),
    ...liveRules.map((r) => ({ id: r.ruleId, ruleId: r.ruleId, title: r.title, kind: r.kind, status: r.enabled ? 'active' : 'disabled', guaranteeKind: computeRuleGuarantee(r) })),
  ];
  const deadEnds = parseJson(run.dead_ends_json, []);
  return {
    runId: run.run_id, workspaceId: run.workspace_id, workflowId: run.workflow_id, lane: run.lane, isolationMode: run.isolation_mode,
    riskTier: run.risk_tier, status: run.status, activeStep: steps.find((s) => s.status !== 'done') || steps[steps.length - 1] || null,
    rulesDrifted, frozenRulesCount: frozenRules.length, liveRulesCount: liveRules.length, guarantee: computeWorkflowGuarantee(spec),
    steps, invariants, deadEnds: Array.isArray(deadEnds) ? deadEnds : [],
    stagnation: { failureCount: Number(frozenSnap?.failureCount || 0), rewindEpoch: Number(run.rewind_epoch || 0) },
    factsCount: facts.length, events, pendingInterrupts: listPendingInterrupts(store, { runId: run.run_id }), slots,
  };
}

export function buildRuleTrace(store, defaultsDir, pfHome, run) {
  const spec = loadWorkflowSpecForRun(defaultsDir, pfHome, run);
  const ws = normalizeRow(store.db.prepare('SELECT * FROM workspaces WHERE workspace_id = ?').get(run.workspace_id));
  const facts = listRunFacts(store, run.run_id);
  const epoch = buildWorkbenchEpoch(store, run, facts);
  const scopes = getAllowedScopeModesForLane(run.lane);
  const invariants = (Array.isArray(spec.invariants) ? spec.invariants : []).map((inv) => {
    const m = facts.find((f) => isFactSatisfyingInvariant(f, { factType: inv.factType, capabilityId: inv.capabilityId, allowedScopeModes: scopes, minKind: 'kernel-delivered' }, epoch));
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

export function buildWorkbenchManifest(registry) {
  return {
    capabilities: listExecutableCapabilities(registry),
    capabilityGroups: CAPABILITY_GROUPS,
    nodeFields: NODE_FIELD_SCHEMA,
    ruleKinds: RULE_KINDS,
    ruleOutcomes: RULE_OUTCOMES,
    ruleScopes: RULE_SCOPES,
    rulePhases: RULE_PHASES,
    assetKinds: ASSET_KINDS,
    proposalKinds: PROPOSAL_KINDS,
    interruptKinds: ['waiver', 'tests_deleted', 'verifier_modified', 'split_drop_failing', 'stagnation', 'approval'],
    enforcementGrades: ['sandbox_lock', 'hook_guard', 'mcp_advisory'],
  };
}