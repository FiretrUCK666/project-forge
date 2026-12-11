// Read-only Workbench projections: epoch reconstruction, focus track,
// rule trace, 4-column causal graph, run enrichment, and studio skill discovery.
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObj, isSafeId, parseJson, readJsonSafe, sha256Hex } from '../kernel/primitives.mjs';
import { canonicalJson, normalizeRow } from '../kernel/store.mjs';
import { isFactSatisfyingInvariant, listRunFacts } from '../kernel/facts.mjs';
import { getAllowedScopeModesForLane, validateAndSortGraph } from '../kernel/graph.mjs';
import { listPendingInterrupts } from '../kernel/policy.mjs';
import { deriveEnforcementGrade, derivePostHookOnline } from '../kernel/mcp-server.mjs';
import { computeRuleGuarantee, computeWorkflowGuarantee, resolveEffectiveRules } from '../kernel/rules.mjs';
import { listWorkflowSpecs, loadWorkflowSpec } from '../kernel/workflows.mjs';

export const CAPABILITY_GROUPS = Object.freeze([
  { id: 'workspace', zh: '代码与工作区', en: 'Code & Workspace' },
  { id: 'verify', zh: '验证与安全', en: 'Verify & Security' },
  { id: 'review', zh: '审查与门禁', en: 'Review & Gates' },
  { id: 'forge', zh: 'Forge 与 PR', en: 'Forge & PR' },
]);

export const NON_EXECUTABLE_STUBS = new Set(['pf.sandbox.git', 'verify.secrets', 'verify.hygiene', 'verify.code']);
const CAP_CATALOG = [
  ['pf.git.snapshot', 'workspace', '核对仓库快照', 'Git Snapshot', 'coordinator', 'read-only', ['pf.integrate.oriented'], '核对项目现状与分工', 'Orient & Snapshot', false],
  ['pf.workspace.edit', 'workspace', '受控编辑代码', 'Controlled Edit', 'implementer', 'sandbox-write', ['pf.impl.edited'], '受控修改代码', 'Controlled Edit', false],
  ['pf.git.adopt_dirty', 'workspace', '抢救脏工作区至 Worktree', 'Adopt Dirty Tree', 'coordinator', 'sandbox-write', ['pf.git.dirty_adopted'], '迁移未提交改动到 Worktree', 'Adopt Dirty Changes', false],
  ['pf.git.concurrency_radar', 'workspace', 'Worktree 并发碰撞雷达', 'Concurrency Radar', 'coordinator', 'read-only', ['pf.git.concurrency_scanned'], '扫描多 Worktree 文件重叠', 'Scan Worktree Overlaps', false],
  ['pf.git.dep_guard', 'workspace', '依赖投毒与符号链接检查', 'Dependency Guard', 'implementer', 'read-only', ['pf.git.dep_checked'], '检查依赖目录投毒与链接', 'Dependency Guard', false],
  ['pf.git.land', 'workspace', '安全合入目标分支', 'Safe Land', 'coordinator', 'external-oneway', ['pf.integrate.landed'], '安全合入目标分支', 'Safe Land', false],
  ['pf.verify.draft_floor', 'verify', '草稿密钥与误推底线', 'Draft Floor', 'solo', 'read-only', ['pf.draft.floor_ok'], '草稿密钥与误推底线', 'Draft Floor Guard', false],
  ['pf.verify.hygiene_and_secrets', 'verify', '密钥与目录整洁扫描', 'Hygiene & Secrets', 'implementer', 'read-only', ['pf.verify.hygiene_ok', 'pf.verify.secrets_ok'], '密钥与目录卫士', 'Hygiene & Secret Gate', false],
  ['pf.verify.run', 'verify', '执行检查槽位', 'Check Slot Runner', 'implementer', 'read-only', ['pf.verify.code_ok'], '运行验证', 'Run Check Slot', true],
  ['pf.verify.untrusted_scan', 'verify', '外部 PR 供应链扫描', 'Untrusted Scan', 'reviewer', 'read-only', ['pf.verify.untrusted_scan_ok'], '外部 PR 安全扫描', 'Untrusted Static Scan', false],
  ['pf.verify.external_check', 'verify', '外部 PR 隔离环境检查', 'External Sandbox Check', 'reviewer', 'read-only', ['pf.verify.external_check_ok'], '隔离环境检查', 'Sandboxed Check', false],
  ['pf.verify.proof_bundle', 'verify', '证据包签名与完整性校验', 'Proof Bundle Verify', 'reviewer', 'read-only', ['pf.verify.proof_ok'], '校验机器证据包', 'Verify Proof Bundle', false],
  ['pf.verify.fault_inject', 'verify', '高风险故障注入校验', 'Fault Injection', 'reviewer', 'read-only', ['pf.verify.fault_inject_ok'], '高风险故障注入校验', 'Fault Injection Probe', false],
  ['pf.verify.env_probe', 'verify', '基线环境差异探测', 'Baseline Env Probe', 'coordinator', 'read-only', ['pf.verify.env_probe_ok'], '基线环境差异探测', 'Env Differential Probe', false],
  ['pf.review.gate', 'review', '独立审查与人类拍板', 'Review & Gate', 'reviewer', 'read-only', ['pf.review.approved'], '独立审查与拍板', 'Review & Gate', false],
  ['pf.review.behavior', 'review', '行为门审查 (B1)', 'Behavior Review', 'reviewer', 'read-only', ['pf.review.behavior'], '行为门审查', 'Behavior Review', false],
  ['pf.review.structure', 'review', '结构门审查 (B2)', 'Structure Review', 'reviewer', 'read-only', ['pf.review.structure'], '结构门审查', 'Structure Review', false],
  ['pf.review.maintainer_decision', 'review', '维护者外部 PR 裁决', 'Maintainer Decision', 'coordinator', 'external-oneway', ['pf.external_pr.decided'], '维护者最终裁决', 'Maintainer Decision', false],
  ['pf.forge.identity', 'forge', '读取 Forge 身份与远端', 'Forge Identity', 'coordinator', 'read-only', ['pf.forge.identity'], '读取远端与身份', 'Forge Identity', false],
  ['pf.forge.post_workpad', 'forge', '发布 Workpad 状态评论', 'Post Workpad', 'coordinator', 'external-oneway', ['pf.forge.workpad_posted'], '发布 Workpad 进展', 'Post Workpad', false],
  ['pf.forge.open_pr', 'forge', '发起 Pull Request', 'Open PR', 'coordinator', 'external-oneway', ['pf.forge.pr_opened'], '创建 Pull Request', 'Open PR', false],
  ['pf.forge.merge_pr', 'forge', '合并 Pull Request', 'Merge PR', 'coordinator', 'external-oneway', ['pf.forge.pr_merged'], '合并 Pull Request', 'Merge PR', false],
];

export function listExecutableCapabilities(registry) {
  const byId = new Map();
  for (const c of registry?.listCapabilities?.() || []) if (c?.id && !NON_EXECUTABLE_STUBS.has(c.id)) byId.set(c.id, c);
  const out = CAP_CATALOG.map(([id, group, zh, en, role, sandboxMode, emits, defaultTitleZh, defaultTitleEn, supportsSlot]) => {
    const reg = byId.get(id);
    if (reg) byId.delete(id);
    return {
      id, group, zh, en, role, sandboxMode, emits: reg?.emits?.length ? [...reg.emits] : emits,
      defaultTitleZh, defaultTitleEn, supportsSlot, effect: reg?.effect || (sandboxMode === 'external-oneway' ? 'external' : sandboxMode === 'sandbox-write' ? 'write' : 'verify'),
      version: reg?.version || '1.0.0', registered: Boolean(reg),
    };
  });
  for (const reg of byId.values()) {
    out.push({
      id: reg.id, group: reg.id.startsWith('pf.forge.') ? 'forge' : reg.id.startsWith('pf.review.') ? 'review' : reg.id.startsWith('pf.git.') || reg.id.startsWith('pf.workspace.') ? 'workspace' : 'verify',
      zh: reg.id, en: reg.id, role: 'solo', sandboxMode: reg.effect === 'write' ? 'sandbox-write' : reg.effect === 'external' ? 'external-oneway' : 'read-only',
      emits: [...(reg.emits || [])], defaultTitleZh: reg.id, defaultTitleEn: reg.id, supportsSlot: false,
      effect: reg.effect, version: reg.version || '1.0.0', registered: true,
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
  return {
    runId: run.run_id, workspaceId: run.workspace_id, workflowId: run.workflow_id, lane: run.lane, isolationMode: run.isolation_mode,
    riskTier: run.risk_tier, status: run.status, activeStep: steps.find((s) => s.status !== 'done') || steps[steps.length - 1] || null,
    rulesDrifted, frozenRulesCount: frozenRules.length, liveRulesCount: liveRules.length, guarantee: computeWorkflowGuarantee(spec),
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

export function buildCausalGraph(store, ctx, workspaceId, run) {
  const spec = run ? ctx.loadWorkflowSpecForRun(run) : (ctx.listWorkflowFiles().find((w) => w.id === 'integrate-feature')?.merged || { id: 'integrate-feature', nodes: {}, invariants: [] });
  const facts = run ? listRunFacts(store, run.run_id) : [];
  const rules = resolveEffectiveRules(store, { workspaceId, runId: run?.run_id ?? null });
  const epoch = run && ctx.buildWorkbenchEpoch ? ctx.buildWorkbenchEpoch(run, facts) : null;
  const scopes = run ? getAllowedScopeModesForLane(run.lane) : ['exclude-non-code', 'transitive-cone', 'narrow-glob'];
  const verifiedSet = new Set(
    (epoch ? facts.filter((f) => isFactSatisfyingInvariant(f, { factType: f.type, allowedScopeModes: scopes, minKind: 'kernel-delivered' }, epoch)) : facts.filter((f) => f.verdict === 'verified'))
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
    ruleNodes.push({ id: rid, ruleId: inv.id, title: inv.title || inv.id, kind: 'require_check', outcome: inv.waivable ? 'require_approval' : 'deny', status: ok ? 'satisfied' : 'active', sourceQuote: inv.waivable ? '可申请人类豁免' : '流程核心不变量', enforcementGrade: grade, guaranteeKind: 'kernel-exec' });
    edges.push({ from: mechId, to: rid, kind: 'guards', active: !ok });
  }
  for (const r of rules) {
    const rid = `rule:${r.ruleId}`;
    const mechId = `mech:rule:${r.ruleId}`;
    mechanisms.push({ id: mechId, title: `${r.kind} (${r.target})`, kind: r.kind, status: r.enabled ? 'ok' : 'pending', detail: r.requirement || r.description || r.title });
    ruleNodes.push({ id: rid, ruleId: r.ruleId, title: r.title, kind: r.kind, outcome: r.outcome, status: r.enabled ? 'active' : 'disabled', sourceQuote: r.sourceQuote, enforcementGrade: grade, guaranteeKind: computeRuleGuarantee(r) });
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