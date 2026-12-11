// Pure structural <15ms Workspace Compatibility Preflight (zero shell spawns, zero RegExp).
import fs from 'node:fs';
import path from 'node:path';
import { assertSafeSlotCmd, isPlainObj, parseJson, readJsonSafe, toPosix } from '../kernel/primitives.mjs';
import { normalizeRow } from '../kernel/store.mjs';
import { validateAndSortGraph } from '../kernel/graph.mjs';
import { listExplicitAssets, resolveEffectiveRules } from '../kernel/rules.mjs';
import { loadWorkflowSpec } from '../kernel/workflows.mjs';
import { normalizeSkillRef, resolvePortableSkill } from '../kernel/doc-delivery.mjs';

function checkDocExists(docId, { docAssets, wsRoot, pfHome, isGuideRef }) {
  const clean = toPosix(String(docId ?? '').trim());
  if (!clean) return { ok: true, source: 'empty' };
  const ast = docAssets.find((a) => {
    const tgt = toPosix(a.target || ''), dp = toPosix(a.metadata?.docPath || '');
    return a.title === docId || a.assetId === docId || tgt === clean || tgt.endsWith(`/${clean}`) || dp === clean;
  });
  if (ast && (typeof ast.metadata?.content === 'string' || (ast.target && fs.existsSync(ast.target) && fs.statSync(ast.target).isFile()))) {
    return { ok: true, source: 'explicit_asset' };
  }
  if (wsRoot) {
    const wsNorm = wsRoot.endsWith(path.sep) ? wsRoot.slice(0, -1) : wsRoot, abs = path.resolve(wsRoot, clean);
    if ((abs === wsNorm || abs.startsWith(wsNorm + path.sep)) && fs.existsSync(abs) && fs.statSync(abs).isFile()) return { ok: true, source: 'workspace' };
  }
  if (isGuideRef && pfHome && fs.existsSync(path.join(pfHome, 'templates', clean))) return { ok: true, source: 'pf_home_template' };
  return { ok: false, source: null };
}

export function runWorkspacePreflight({ store, pfHome, defaultsDir, registry = null, workspaceId, body = {}, hardwareStatus = {} }) {
  const t0 = performance.now();
  const ws = normalizeRow(store.db.prepare('SELECT * FROM workspaces WHERE workspace_id = ?').get(workspaceId));
  if (!ws) return { status: 404, body: { error: 'WORKSPACE_NOT_FOUND' } };
  const wsCfg = parseJson(ws.config_json, {});
  const wsRoot = normalizeRow(store.db.prepare('SELECT root_realpath FROM workspace_roots WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 1').get(workspaceId))?.root_realpath || null;
  let run = null;
  if (typeof body.runId === 'string' && body.runId.trim()) {
    run = normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ? AND workspace_id = ?').get(body.runId.trim(), workspaceId));
    if (!run) return { status: 404, body: { error: 'RUN_NOT_FOUND' } };
  }
  const workflowId = (typeof body.workflowId === 'string' && body.workflowId.trim()) ? body.workflowId.trim() : (run?.workflow_id || wsCfg.workflowId || (ws.default_lane === 'integrate' ? 'integrate-feature' : 'draft-quick'));
  const lane = (isPlainObj(body.spec) && (body.spec.lane === 'draft' || body.spec.lane === 'integrate')) ? body.spec.lane : (run?.lane || ws.default_lane || 'draft');
  const rawOverride = isPlainObj(body.graphOverride) ? body.graphOverride : (run?.graph_override_json || null);
  const spec = isPlainObj(body.spec) && isPlainObj(body.spec.nodes) ? body.spec : loadWorkflowSpec({ pfHome, defaultsDir, workflowId, lane, graphOverrideJson: rawOverride });
  const items = [];
  let graphValid = true, graphError = null, sortedIds = [];
  try { sortedIds = validateAndSortGraph(spec); }
  catch (err) {
    graphValid = false; graphError = err instanceof Error ? err.message : String(err);
    sortedIds = isPlainObj(spec?.nodes) ? Object.keys(spec.nodes).filter((k) => spec.nodes[k] != null) : [];
    items.push({ kind: 'graph', id: workflowId, status: 'invalid', severity: 'error', title: 'Invalid workflow graph', message: graphError });
  }
  const effRules = resolveEffectiveRules(store, { workspaceId, runId: run?.run_id ?? null });
  const assets = listExplicitAssets(store, { workspaceId });
  const scriptAssets = assets.filter((a) => a.kind === 'script'), docAssets = assets.filter((a) => a.kind === 'doc'), mcpAssets = assets.filter((a) => a.kind === 'mcp');
  const wsSlots = isPlainObj(wsCfg.slots) ? wsCfg.slots : {};
  const mcpAllowlist = readJsonSafe(path.join(pfHome, 'mcp-allowlist.json'), { allowed: [] }).allowed || [];
  const policyGates = readJsonSafe(path.join(pfHome, 'policy-gates.json'), {});
  const missingSlots = [], missingSkills = [], missingDocs = [], slotChecks = [], skillChecks = [], docChecks = [], mcpChecks = [];
  const seenSlots = new Set(), seenSkills = new Set(), seenDocs = new Set(), seenMcps = new Set();
  const fail = (arr, checks, kind, id, status, extra) => { arr.push(id); checks.push({ id, ok: false, status, ...extra }); items.push({ kind, id, status, severity: 'error', ...extra }); };
  const addSlotCheck = (slotName, nodeId = null, ruleId = null) => {
    if (!slotName || seenSlots.has(slotName)) return;
    seenSlots.add(slotName);
    const slotCmd = wsSlots[slotName] || null, assetHit = !slotCmd ? scriptAssets.find((s) => s.title === slotName || s.metadata?.slot === slotName) : null;
    const bound = slotCmd || assetHit?.metadata?.argv || assetHit?.target || null;
    if (!bound) return fail(missingSlots, slotChecks, 'slot', slotName, 'missing', { nodeId, ruleId, title: `Missing verification slot "${slotName}"`, remediation: `Bind slots.${slotName} or register a script asset` });
    try { assertSafeSlotCmd(bound); slotChecks.push({ id: slotName, ok: true, source: slotCmd ? 'workspace_slot' : 'script_asset', nodeId, ruleId }); }
    catch (err) { fail(missingSlots, slotChecks, 'slot', slotName, 'unsafe', { nodeId, ruleId, title: `Unsafe slot "${slotName}"`, message: err.message }); }
  };
  const addSkillCheck = (rawRef, nodeId = null, ruleId = null) => {
    const { skillId } = normalizeSkillRef(rawRef);
    if (!skillId || seenSkills.has(skillId)) return;
    seenSkills.add(skillId);
    const hit = resolvePortableSkill(store, pfHome, wsRoot, rawRef, workspaceId);
    if (!hit || hit.digestMismatch) return fail(missingSkills, skillChecks, 'skill', skillId, hit?.digestMismatch ? 'digest_mismatch' : 'missing', { nodeId, ruleId, title: `Missing skill "${skillId}"`, remediation: `Import "${skillId}" via POST /api/assets/import` });
    skillChecks.push({ id: skillId, ok: true, source: hit.source, sha256: hit.sha256, nodeId, ruleId });
  };
  const addDocCheck = (docId, nodeId = null, ruleId = null, isGuideRef = false) => {
    const clean = String(docId ?? '').trim();
    if (!clean || seenDocs.has(clean)) return;
    seenDocs.add(clean);
    const res = checkDocExists(clean, { docAssets, wsRoot, pfHome, isGuideRef });
    if (!res.ok) return fail(missingDocs, docChecks, 'doc', clean, 'missing', { nodeId, ruleId, title: `Missing document "${clean}"`, remediation: `Add "${clean}" or import via POST /api/assets/import` });
    docChecks.push({ id: clean, ok: true, source: res.source, nodeId, ruleId });
  };
  const addMcpCheck = (mcpId, nodeId = null) => {
    const clean = String(mcpId ?? '').trim();
    if (!clean || seenMcps.has(clean)) return;
    seenMcps.add(clean);
    const ok = mcpAssets.some((a) => a.title === clean || a.assetId === clean || a.metadata?.serverName === clean) || (Array.isArray(mcpAllowlist) && mcpAllowlist.some((x) => x?.id === clean));
    if (!ok) { mcpChecks.push({ id: clean, ok: false, nodeId }); items.push({ kind: 'mcp', id: clean, status: 'missing', severity: 'error', nodeId, title: `Unbound MCP server "${clean}"` }); }
    else mcpChecks.push({ id: clean, ok: true, nodeId });
  };
  for (const nodeId of sortedIds) {
    const node = spec.nodes?.[nodeId];
    if (!isPlainObj(node)) continue;
    const rawSlot = typeof node.input?.slot === 'string' ? node.input.slot.trim() : (typeof node.slot === 'string' ? node.slot.trim() : '');
    if (rawSlot) addSlotCheck(rawSlot.startsWith('slot:') ? rawSlot.slice(5).trim() : rawSlot, nodeId);
    else if (node.capabilityId === 'pf.verify.run') {
      const fallbackCmd = wsCfg.verifyCommand || wsCfg.verifyCommands?.default;
      if (fallbackCmd) {
        try { assertSafeSlotCmd(fallbackCmd); slotChecks.push({ id: 'test', ok: true, source: 'default_verify', nodeId }); }
        catch (err) { items.push({ kind: 'slot', id: 'test', status: 'unsafe', severity: 'error', nodeId, title: err.message }); slotChecks.push({ id: 'test', ok: false, source: 'default_verify', nodeId }); }
      } else if (wsSlots.test || scriptAssets.length > 0) slotChecks.push({ id: 'test', ok: true, source: 'default_verify', nodeId });
      else addSlotCheck('test', nodeId);
    }
    if (node.skillId) addSkillCheck(node.skillId, nodeId);
    if (node.skillUri) addSkillCheck(node.skillUri, nodeId);
    for (const s of Array.isArray(node.skills) ? node.skills : []) addSkillCheck(s, nodeId);
    for (const d of Array.isArray(node.docRefs) ? node.docRefs : []) addDocCheck(isPlainObj(d) ? (d.docPath || d.path || d.id) : d, nodeId);
    if (node.guideRef) addDocCheck(node.guideRef, nodeId, null, true);
    if (node.mcpServer || node.mcpId) addMcpCheck(node.mcpServer || node.mcpId, nodeId);
    if (typeof node.capabilityId === 'string' && (node.capabilityId.startsWith('mcp:') || node.capabilityId.startsWith('mcp://'))) addMcpCheck(node.capabilityId.replace('mcp://', '').replace('mcp:', ''), nodeId);
    else if (registry && node.capabilityId && registry.listCapabilities().length > 0 && !registry.hasCapability(node.capabilityId)) items.push({ kind: 'capability', id: node.capabilityId, status: 'unregistered', severity: 'warning', nodeId, title: `Unregistered capability "${node.capabilityId}"` });
  }
  for (const r of effRules) {
    if (r.kind === 'require_skill') addSkillCheck(r.requirement || r.args?.skillId || r.skillId, null, r.ruleId);
    else if (r.kind === 'require_read' || r.kind === 'require_doc') addDocCheck(r.requirement || r.args?.docPath || r.docPath, null, r.ruleId);
    else if (r.kind === 'require_check' && String(r.requirement || '').startsWith('slot:')) addSlotCheck(String(r.requirement).slice(5).trim(), null, r.ruleId);
  }
  const requiresHardware = Boolean(wsCfg.requireHardwareAuth || policyGates.requireHardwareAuth);
  const hasHardware = Boolean(hardwareStatus?.webauthnRegistered || hardwareStatus?.sshAllowedSignersPresent);
  if (requiresHardware && !hasHardware) items.push({ kind: 'hardware', id: 'hardware_auth', status: 'missing', severity: 'error', title: 'Hardware approval credential required' });
  const errorCount = items.filter((it) => it.severity === 'error').length;
  const ok = graphValid && errorCount === 0 && missingSlots.length === 0 && missingSkills.length === 0 && missingDocs.length === 0;
  const allChecks = [...slotChecks, ...skillChecks, ...docChecks, ...mcpChecks];
  return {
    status: 200,
    body: {
      ok, workspaceId, workflowId, runId: run?.run_id || null, elapsedMs: Number((performance.now() - t0).toFixed(3)),
      summary: { totalChecks: 1 + allChecks.length, passedChecks: (graphValid ? 1 : 0) + allChecks.filter((c) => c.ok).length, errorCount, missingSlotsCount: missingSlots.length, missingSkillsCount: missingSkills.length, missingDocsCount: missingDocs.length },
      checks: { graph: { ok: graphValid, error: graphError }, slots: slotChecks, skills: skillChecks, docs: docChecks, mcp: mcpChecks, hardware: { ok: !requiresHardware || hasHardware, required: requiresHardware, webauthnRegistered: Boolean(hardwareStatus?.webauthnRegistered), sshAllowedSignersPresent: Boolean(hardwareStatus?.sshAllowedSignersPresent) }, policy: { mode: ws.mode, defaultLane: ws.default_lane, teamLocked: ws.mode === 'team', rulesCount: effRules.length } },
      missingSlots, missingSkills, missingDocs, items,
    },
  };
}