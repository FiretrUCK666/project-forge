// Workbench overrides, templates CRUD, upstream template actions, asset cleanup,
// policy gates/allowlist mutations, and unified workspace config updates.
import fs from 'node:fs';
import path from 'node:path';
import { assertSafeSlotCmd, isPlainObj, isSafeId, parseJson, readJsonSafe, sha256Hex } from '../kernel/primitives.mjs';
import { appendRunEvent, attachWorkspaceRoot, canonicalJson, detachWorkspaceRoot, normalizeRow, syncAttachedRootsIndex, updateWorkspaceConfig, withImmediateTx, writeJsonAtomic } from '../kernel/store.mjs';
import { applyMergePatch, makeMergePatch, validateAndSortGraph } from '../kernel/graph.mjs';
import { deleteExplicitAsset, getExplicitAsset, importWorkspaceConfig, resolveEffectiveRules } from '../kernel/rules.mjs';
import { loadWorkflowSpec } from '../kernel/workflows.mjs';
import { probeWorkspaceDir, resolveAttachedWorkspaceId } from '../kernel/workspace-probe.mjs';

function mergePatchPreserveNulls(base, patch) {
  if (!isPlainObj(patch)) return patch;
  const out = isPlainObj(base) ? { ...base } : {};
  for (const key of Object.keys(patch)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const val = patch[key];
    out[key] = isPlainObj(val) && isPlainObj(out[key]) ? mergePatchPreserveNulls(out[key], val) : val;
  }
  return out;
}

function isPatchWeakeningGates(baseSpec, patch) {
  if (!isPlainObj(patch)) return false;
  if (Object.hasOwn(patch, 'invariants')) {
    if (!Array.isArray(patch.invariants)) return true;
    for (const inv of Array.isArray(baseSpec?.invariants) ? baseSpec.invariants : []) {
      const next = patch.invariants.find((x) => x && x.id === inv.id);
      if (!next || next.factType !== inv.factType || next.capabilityId !== inv.capabilityId || canonicalJson(next.scope ?? null) !== canonicalJson(inv.scope ?? null) || next.waivable !== inv.waivable) return true;
    }
  }
  if (isPlainObj(patch.gates)) {
    for (const v of Object.values(patch.gates)) {
      if (v === null || v === false || v === 'off' || v === 'disabled') return true;
      if (isPlainObj(v) && (v.disabled === true || v.enabled === false || v.skip === true)) return true;
    }
  }
  if (isPlainObj(patch.nodes)) {
    const baseNodes = isPlainObj(baseSpec?.nodes) ? baseSpec.nodes : {};
    for (const nodeId of Object.keys(patch.nodes)) {
      const pNode = patch.nodes[nodeId];
      const bNode = baseNodes[nodeId];
      if (pNode === null && bNode) return true;
      if (!isPlainObj(pNode)) continue;
      if (pNode.disabled === true || pNode.enabled === false || pNode.skip === true) return true;
      if (!bNode) continue;
      if (Object.hasOwn(pNode, 'requiredFacts') && (Array.isArray(bNode.requiredFacts) ? bNode.requiredFacts : []).some((br) => !(Array.isArray(pNode.requiredFacts) ? pNode.requiredFacts : []).some((nr) => nr?.fact === br.fact))) return true;
      if (Object.hasOwn(pNode, 'dependsOn') && (Array.isArray(bNode.dependsOn) ? bNode.dependsOn : []).some((bd) => !(Array.isArray(pNode.dependsOn) ? pNode.dependsOn : []).includes(bd))) return true;
      if (Object.hasOwn(pNode, 'capabilityId') && bNode.capabilityId && pNode.capabilityId !== bNode.capabilityId) return true;
      if (Object.hasOwn(pNode, 'when') && canonicalJson(pNode.when) !== canonicalJson(bNode.when ?? null)) return true;
    }
  }
  return false;
}

export function createOverridesRouter(ctx) {
  const { store, pfHome, sendJson, publishEvent, hasAnyTeamWorkspace, verifyHumanAuthProof } = ctx;
  async function handleOverride(res, workflowId, body) {
    if (!isSafeId(workflowId)) return sendJson(res, 400, { error: 'INVALID_WORKFLOW_ID' });
    const existing = ctx.listWorkflowFiles().find((w) => w.id === workflowId);
    const baseSpec = existing ? existing.factorySpec : { id: workflowId, version: '1.0.0', lane: 'draft', nodes: {}, invariants: [] };
    if (body.saveAsLoop === true && isPlainObj(body.spec)) {
      if (existing?.source === 'factory') return sendJson(res, 403, { error: 'FACTORY_SHADOW_FORBIDDEN', message: 'Cannot overwrite factory workflow with saveAsLoop' });
      try { validateAndSortGraph(body.spec); } catch (err) { return sendJson(res, 400, { error: err.code || 'INVALID_GRAPH', message: err.message }); }
      const outPath = path.join(pfHome, 'workflows', `${workflowId}.loop.json`);
      writeJsonAtomic(outPath, { ...body.spec, id: workflowId });
      publishEvent('workspace', { kind: 'loop_saved', workflowId });
      return sendJson(res, 200, { ok: true, savedPath: outPath, workflowId });
    }
    const incomingPatch = isPlainObj(body.patch) ? body.patch : body;
    const patchPath = path.join(pfHome, 'overrides', `${workflowId}.patch.json`);
    const prevPatch = body.replace === true ? {} : readJsonSafe(patchPath, {});
    const combinedPatch = body.replace === true ? incomingPatch : mergePatchPreserveNulls(prevPatch, incomingPatch);
    const weakening = isPatchWeakeningGates(baseSpec, combinedPatch);
    if (weakening) {
      if (hasAnyTeamWorkspace()) return sendJson(res, 403, { error: 'LAYER1_LOCKED', message: 'Cannot weaken Layer 1 rules while a team workspace is attached' });
      const proof = await verifyHumanAuthProof(body, { action: 'override', targetId: workflowId, payload: incomingPatch });
      if (!proof.ok) return sendJson(res, 403, { error: 'HUMAN_AUTH_REQUIRED', message: proof.error });
    }
    let merged;
    try { merged = applyMergePatch(baseSpec, combinedPatch); validateAndSortGraph(merged); } catch (err) { return sendJson(res, 400, { error: err?.code || 'INVALID_PATCH', message: err.message }); }
    writeJsonAtomic(patchPath, combinedPatch);
    writeJsonAtomic(path.join(pfHome, 'overrides', `${workflowId}.meta.json`), { workflowId, baseSha256: existing?.factorySha256 || null, updatedAt: new Date().toISOString() });
    publishEvent('workspace', { kind: 'override_saved', workflowId, weakening });
    return sendJson(res, 200, { ok: true, workflowId, weakening, merged, patch: combinedPatch });
  }
  return async function handleOverridesApi({ method, pathname, parts, body, res }) {
    if (method === 'POST' && parts.length === 3 && parts[1] === 'overrides') return handleOverride(res, parts[2], body);
    if (method === 'PUT' && parts.length === 4 && parts[1] === 'studio' && parts[2] === 'loops') return handleOverride(res, parts[3], body);
    if (method === 'POST' && parts.length === 5 && parts[1] === 'studio' && parts[2] === 'templates' && parts[4] === 'upstream') {
      const wf = ctx.listWorkflowFiles().find((w) => w.id === parts[3]);
      if (!wf) return sendJson(res, 404, { error: 'TEMPLATE_NOT_FOUND' });
      if (body.action === 'inspect') return sendJson(res, 200, { ok: true, factoryText: JSON.stringify(wf.factorySpec, null, 2), userText: JSON.stringify(wf.merged, null, 2) });
      if (body.action === 'keep_mine') { writeJsonAtomic(wf.metaPath, { workflowId: parts[3], baseSha256: wf.factorySha256, updatedAt: new Date().toISOString() }); return sendJson(res, 200, { ok: true, action: 'keep_mine' }); }
      if (body.action === 'reset_factory') { if (fs.existsSync(wf.patchPath)) fs.unlinkSync(wf.patchPath); if (fs.existsSync(wf.metaPath)) fs.unlinkSync(wf.metaPath); return sendJson(res, 200, { ok: true, action: 'reset_factory' }); }
      return sendJson(res, 400, { error: 'INVALID_UPSTREAM_ACTION' });
    }
    if ((method === 'DELETE' && parts.length === 3 && parts[1] === 'assets') || (method === 'DELETE' && parts.length === 5 && parts[1] === 'studio' && parts[2] === 'assets')) {
      const assetId = parts[1] === 'assets' ? parts[2] : parts[4];
      if (!isSafeId(assetId)) return sendJson(res, 400, { error: 'INVALID_ASSET_ID' });
      const asset = getExplicitAsset(store, assetId);
      const altId = asset?.metadata?.skillId || null;
      const referencedBy = [...new Set([...ctx.findReferencingLoops(assetId), ...(altId && altId !== assetId ? ctx.findReferencingLoops(altId) : [])])];
      if (referencedBy.length > 0) return sendJson(res, 409, { error: 'ASSET_IN_USE', assetId, referencedBy, message: `Asset "${assetId}" is referenced by active loops: ${referencedBy.join(', ')}` });
      deleteExplicitAsset(store, assetId);
      for (const p of [path.join(pfHome, 'workflows', `${assetId}.loop.json`), path.join(pfHome, 'workflows', `${assetId}.json`), path.join(pfHome, 'overrides', `${assetId}.patch.json`), path.join(pfHome, 'overrides', `${assetId}.meta.json`), path.join(pfHome, 'sidecars', `${assetId}.pf.json`), path.join(pfHome, 'skills', assetId)]) {
        if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
      }
      publishEvent('workspace', { kind: 'asset_deleted', assetId });
      return sendJson(res, 200, { ok: true, deleted: assetId });
    }
    if (method === 'POST' && parts.length === 4 && parts[1] === 'runs' && parts[3] === 'refresh-rules') {
      const runId = parts[2];
      const run = normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(runId));
      if (!run) return sendJson(res, 404, { error: 'RUN_NOT_FOUND' });
      const rules = resolveEffectiveRules(store, { workspaceId: run.workspace_id, runId });
      const snap = parseJson(run.frozen_snapshot_json, {});
      const now = new Date().toISOString();
      const nextSnap = { ...(isPlainObj(snap) ? snap : {}), rules, rulesDigest: sha256Hex(canonicalJson(rules)), refreshedAt: now };
      withImmediateTx(store, () => {
        store.db.prepare('UPDATE runs SET frozen_snapshot_json = ?, updated_at = ? WHERE run_id = ?').run(canonicalJson(nextSnap), now, runId);
        appendRunEvent(store, runId, 'run_rules_refreshed', { rulesCount: rules.length, refreshedAt: now });
      });
      publishEvent('run', { runId, rulesRefreshed: true, rulesCount: rules.length });
      return sendJson(res, 200, { ok: true, runId, rulesCount: rules.length, refreshedAt: now });
    }
    if (method === 'PATCH' && parts.length === 4 && parts[1] === 'runs' && parts[3] === 'workflow') {
      const runId = parts[2];
      const run = normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(runId));
      if (!run) return sendJson(res, 404, { error: 'RUN_NOT_FOUND' });
      const workflowId = String(body.workflowId ?? '').trim();
      if (!isSafeId(workflowId)) return sendJson(res, 400, { error: 'INVALID_WORKFLOW_ID' });
      const wf = ctx.listWorkflowFiles().find((w) => w.id === workflowId);
      if (!wf) return sendJson(res, 404, { error: 'TEMPLATE_NOT_FOUND', message: `Workflow not found: ${workflowId}` });
      const ws = normalizeRow(store.db.prepare('SELECT mode FROM workspaces WHERE workspace_id = ?').get(run.workspace_id));
      const nextLane = body.lane === 'draft' || body.lane === 'integrate' ? body.lane : run.lane;
      if (ws?.mode === 'team' && run.lane === 'integrate' && (nextLane === 'draft' || wf.merged?.lane === 'draft')) {
        return sendJson(res, 403, { error: 'LAYER1_LOCKED', message: 'Cannot switch team integrate run to a draft workflow' });
      }
      const nextIsolation = nextLane === 'integrate' ? (run.isolation_mode === 'hermetic-worktree' ? 'hermetic-worktree' : 'in-place-audited') : 'in-place-draft';
      const nextOverride = body.resetOverride === true ? '{}' : (isPlainObj(body.graphOverride) ? canonicalJson(body.graphOverride) : (run.graph_override_json || '{}'));
      withImmediateTx(store, () => {
        store.db.prepare('UPDATE runs SET workflow_id = ?, lane = ?, isolation_mode = ?, graph_override_json = ?, updated_at = ? WHERE run_id = ?')
          .run(workflowId, nextLane, nextIsolation, nextOverride, new Date().toISOString(), runId);
        appendRunEvent(store, runId, 'run_workflow_switched', { from: run.workflow_id, to: workflowId, lane: nextLane, resetOverride: body.resetOverride === true });
      });
      const updated = normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(runId));
      const spec = ctx.loadWorkflowSpecForRun(updated);
      publishEvent('run', { runId, workflowId, lane: nextLane });
      return sendJson(res, 200, { ok: true, runId, workflowId, lane: nextLane, spec });
    }
    if (method === 'PUT' && parts.length === 4 && parts[1] === 'runs' && parts[3] === 'override') {
      const runId = parts[2], run = normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(runId));
      if (!run) return sendJson(res, 404, { error: 'RUN_NOT_FOUND' });
      const baseSpec = loadWorkflowSpec({ pfHome, defaultsDir: ctx.defaultsDir, workflowId: run.workflow_id, lane: run.lane });
      const isFullSpec = isPlainObj(body.spec) || (body.mode === 'replace' && isPlainObj(body.nodes));
      let storedOverride, mergedSpec, weakening = false;
      try {
        if (isFullSpec) {
          const customSpec = isPlainObj(body.spec) ? { ...body.spec } : { ...body };
          for (const k of ['mode', 'authorityToken', 'webauthn', 'ssh']) delete customSpec[k];
          if (!customSpec.id) customSpec.id = run.workflow_id;
          validateAndSortGraph(customSpec);
          weakening = isPatchWeakeningGates(baseSpec, makeMergePatch(baseSpec, customSpec));
          storedOverride = { ...customSpec, _replace: true };
          mergedSpec = customSpec;
        } else {
          const skip = new Set(['replace', 'mode', 'authorityToken', 'webauthn', 'ssh', 'workspaceId']);
          const incoming = isPlainObj(body.patch) ? body.patch : Object.fromEntries(Object.entries(body).filter(([k]) => !skip.has(k)));
          const prev = body.replace === true ? {} : parseJson(run.graph_override_json, {});
          if (prev._replace === true && isPlainObj(prev.nodes)) {
            const prevClean = { ...prev }; delete prevClean._replace;
            mergedSpec = applyMergePatch(prevClean, incoming); validateAndSortGraph(mergedSpec);
            weakening = isPatchWeakeningGates(baseSpec, makeMergePatch(baseSpec, mergedSpec));
            storedOverride = { ...mergedSpec, _replace: true };
          } else {
            storedOverride = mergePatchPreserveNulls(prev, incoming);
            weakening = isPatchWeakeningGates(baseSpec, storedOverride);
            mergedSpec = applyMergePatch(baseSpec, storedOverride); validateAndSortGraph(mergedSpec);
          }
        }
      } catch (err) { return sendJson(res, 400, { error: err?.code || 'INVALID_PATCH', message: err.message }); }
      if (weakening) {
        if (hasAnyTeamWorkspace()) return sendJson(res, 403, { error: 'LAYER1_LOCKED', message: 'Cannot weaken Layer 1 rules while a team workspace is attached' });
        const proof = await verifyHumanAuthProof(body, { action: 'run_override', targetId: runId, payload: storedOverride });
        if (!proof.ok) return sendJson(res, 403, { error: 'HUMAN_AUTH_REQUIRED', message: proof.error });
      }
      withImmediateTx(store, () => {
        store.db.prepare('UPDATE runs SET graph_override_json = ?, updated_at = ? WHERE run_id = ?').run(canonicalJson(storedOverride), new Date().toISOString(), runId);
        appendRunEvent(store, runId, 'run_override_updated', { mode: isFullSpec ? 'replace' : 'merge-patch', weakening });
      });
      publishEvent('run', { runId, workflowId: run.workflow_id, overrideUpdated: true });
      return sendJson(res, 200, { ok: true, runId, workflowId: run.workflow_id, mode: isFullSpec ? 'replace' : 'merge-patch', weakening, spec: mergedSpec, graphOverride: storedOverride });
    }
    if (method === 'PATCH' && pathname === '/api/policy/gates') {
      if (hasAnyTeamWorkspace()) return sendJson(res, 403, { error: 'LAYER1_LOCKED', message: 'Layer 1 rules are locked while a team workspace is attached' });
      const gatePatch = isPlainObj(body.patch) ? body.patch : {};
      const proof = await verifyHumanAuthProof(body, { action: 'policy_gates', targetId: null, payload: gatePatch });
      if (!proof.ok) return sendJson(res, 403, { error: 'HUMAN_AUTH_REQUIRED', message: proof.error });
      const p = path.join(pfHome, 'policy-gates.json');
      writeJsonAtomic(p, applyMergePatch(readJsonSafe(p, {}), gatePatch));
      return sendJson(res, 200, { ok: true, authMode: proof.mode });
    }
    if (method === 'POST' && pathname === '/api/mcp/allowlist') {
      const entryId = typeof body.id === 'string' ? body.id.trim() : '';
      const proof = await verifyHumanAuthProof(body, { action: 'mcp_allowlist', targetId: entryId || null });
      if (!proof.ok) return sendJson(res, 403, { error: 'HUMAN_AUTH_REQUIRED', message: proof.error });
      if (!entryId) return sendJson(res, 400, { error: 'INVALID_MCP_ENTRY' });
      const p = path.join(pfHome, 'mcp-allowlist.json');
      const allowed = (readJsonSafe(p, { allowed: [] }).allowed || []).filter((x) => x && x.id !== entryId);
      allowed.push({ id: entryId, command: body.command || '', approvedBy: proof.actor, approvedAt: new Date().toISOString() });
      writeJsonAtomic(p, { version: 1, allowed });
      return sendJson(res, 200, { ok: true, allowed });
    }
    if (method === 'GET' && pathname === '/api/templates') {
      return sendJson(res, 200, { templates: ctx.listWorkflowFiles().map((w) => ({ id: w.id, source: w.source, hasOverride: Boolean(w.patch), upstreamChanged: w.upstreamChanged, spec: w.merged })) });
    }
    if ((method === 'POST' && pathname === '/api/templates') || (method === 'PUT' && parts.length === 3 && parts[1] === 'templates')) {
      const tplId = String(parts[2] || body.id || body.spec?.id || '').trim();
      if (!isSafeId(tplId)) return sendJson(res, 400, { error: 'INVALID_TEMPLATE_ID' });
      const existing = ctx.listWorkflowFiles().find((w) => w.id === tplId);
      if (existing?.source === 'factory') return sendJson(res, 403, { error: 'FACTORY_SHADOW_FORBIDDEN', message: 'Cannot overwrite factory template; save under a new ID' });
      const spec = isPlainObj(body.spec) ? { ...body.spec, id: tplId } : null;
      if (!spec || !isPlainObj(spec.nodes)) return sendJson(res, 400, { error: 'INVALID_TEMPLATE_SPEC', message: 'Template spec.nodes is required' });
      try { validateAndSortGraph(spec); } catch (err) { return sendJson(res, 400, { error: err?.code || 'INVALID_GRAPH', message: err.message }); }
      const outPath = path.join(pfHome, 'workflows', `${tplId}.loop.json`);
      writeJsonAtomic(outPath, spec);
      publishEvent('workspace', { kind: 'template_saved', templateId: tplId });
      return sendJson(res, 200, { ok: true, id: tplId, savedPath: outPath, spec });
    }
    if (method === 'DELETE' && parts.length === 3 && parts[1] === 'templates') {
      const tplId = parts[2];
      if (!isSafeId(tplId)) return sendJson(res, 400, { error: 'INVALID_TEMPLATE_ID' });
      const existing = ctx.listWorkflowFiles().find((w) => w.id === tplId);
      if (!existing) return sendJson(res, 404, { error: 'TEMPLATE_NOT_FOUND' });
      if (existing.source === 'factory') return sendJson(res, 403, { error: 'FACTORY_DELETE_FORBIDDEN' });
      const refs = ctx.findReferencingLoops ? ctx.findReferencingLoops(tplId) : [];
      if (refs.length > 0) return sendJson(res, 409, { error: 'TEMPLATE_IN_USE', referencedBy: refs });
      for (const p of [path.join(pfHome, 'workflows', `${tplId}.loop.json`), path.join(pfHome, 'workflows', `${tplId}.json`), path.join(pfHome, 'overrides', `${tplId}.patch.json`), path.join(pfHome, 'overrides', `${tplId}.meta.json`)]) {
        if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
      }
      publishEvent('workspace', { kind: 'template_deleted', templateId: tplId });
      return sendJson(res, 200, { ok: true, deleted: tplId });
    }
    if (method === 'POST' && pathname === '/api/templates/import') {
      try {
        const wsId = typeof body.workspaceId === 'string' && body.workspaceId ? body.workspaceId : null;
        let rootPath = typeof body.rootRealpath === 'string' && body.rootRealpath ? body.rootRealpath : null;
        if (!rootPath && wsId) rootPath = normalizeRow(store.db.prepare('SELECT root_realpath FROM workspace_roots WHERE workspace_id = ? LIMIT 1').get(wsId))?.root_realpath || null;
        if (!rootPath) return sendJson(res, 400, { error: 'WORKSPACE_REQUIRED', message: 'workspaceId or rootRealpath is required' });
        const cfgObj = isPlainObj(body.config) ? body.config : body;
        if (body.direct === true) {
          const proof = await verifyHumanAuthProof(body, { action: 'config_import', targetId: wsId || rootPath });
          if (!proof.ok) return sendJson(res, 403, { error: 'HUMAN_AUTH_REQUIRED', message: proof.error });
        }
        const resImp = importWorkspaceConfig(store, rootPath, cfgObj, { directApply: body.direct === true, pfHome });
        publishEvent(resImp.mode === 'draft' ? 'proposal' : 'workspace', { action: 'config_imported', workspaceId: resImp.workspaceId });
        return sendJson(res, 200, { ok: true, ...resImp });
      } catch (err) { return sendJson(res, 400, { error: err?.code || 'IMPORT_FAILED', message: err.message }); }
    }
    if ((method === 'GET' || method === 'PUT' || method === 'POST') && parts.length === 4 && parts[1] === 'workspaces' && parts[3] === 'config') {
      const ws = normalizeRow(store.db.prepare('SELECT * FROM workspaces WHERE workspace_id = ?').get(parts[2]));
      if (!ws) return sendJson(res, 404, { error: 'WORKSPACE_NOT_FOUND' });
      const cur = parseJson(ws.config_json, {});
      if (method === 'GET') return sendJson(res, 200, { workspaceId: ws.workspace_id, name: ws.name, mode: ws.mode, defaultLane: ws.default_lane, config: cur, workflowId: cur.workflowId || null, slots: cur.slots || {} });
      try {
        if (isPlainObj(body.slots)) for (const v of Object.values(body.slots)) if (v) assertSafeSlotCmd(v);
        const nextMode = body.mode === 'team' || body.mode === 'solo' ? body.mode : ws.mode;
        if (ws.mode === 'team' && nextMode === 'solo' && hasAnyTeamWorkspace()) return sendJson(res, 403, { error: 'LAYER1_LOCKED', message: 'Cannot downgrade team workspace mode' });
        const updated = updateWorkspaceConfig(store, ws.workspace_id, ({ config }) => {
          if (isPlainObj(body.slots)) {
            config.slots = { ...(isPlainObj(config.slots) ? config.slots : {}), ...body.slots };
            for (const [k, v] of Object.entries(config.slots)) if (v === null || v === '') delete config.slots[k];
          }
          if (body.workflowId !== undefined) {
            if (body.workflowId === null || body.workflowId === '') delete config.workflowId;
            else config.workflowId = String(body.workflowId).trim();
          }
          const defaultLane = body.defaultLane === 'integrate' || body.defaultLane === 'draft' ? body.defaultLane : ws.default_lane;
          return { mode: nextMode, defaultLane, config };
        });
        publishEvent('workspace', { kind: 'config_updated', workspaceId: ws.workspace_id });
        return sendJson(res, 200, { ok: true, workspaceId: ws.workspace_id, mode: updated.mode, defaultLane: updated.defaultLane, config: updated.config, workflowId: updated.config.workflowId || null, slots: updated.config.slots || {} });
      } catch (err) { return sendJson(res, 400, { error: err?.code || 'INVALID_CONFIG', message: err.message }); }
    }
    if (method === 'POST' && pathname === '/api/workspaces/probe') {
      const rawPath = typeof body.path === 'string' ? body.path.trim() : '';
      if (!rawPath) return sendJson(res, 400, { error: 'PATH_REQUIRED', message: 'Directory path is required' });
      const probe = probeWorkspaceDir(rawPath);
      if (!probe.ok) return sendJson(res, 400, { error: 'PF_E_DIR_NOT_FOUND', message: probe.error });
      const hit = resolveAttachedWorkspaceId(store, probe.rootRealpath);
      return sendJson(res, 200, { ...probe, alreadyAttachedWorkspaceId: hit?.workspaceId || null });
    }
    if (method === 'POST' && pathname === '/api/workspaces/attach') {
      try {
        const rawPath = typeof body.path === 'string' ? body.path.trim() : '';
        if (!rawPath) return sendJson(res, 400, { error: 'PATH_REQUIRED', message: 'Directory path is required' });
        const probe = probeWorkspaceDir(rawPath);
        if (!probe.ok) return sendJson(res, 400, { error: 'PF_E_DIR_NOT_FOUND', message: probe.error });
        if (body.slots !== undefined && !isPlainObj(body.slots)) return sendJson(res, 400, { error: 'INVALID_SLOTS', message: 'slots must be an object' });
        if (isPlainObj(body.slots)) for (const v of Object.values(body.slots)) if (v) assertSafeSlotCmd(v);
        if (typeof body.verifyCommand === 'string' && body.verifyCommand.trim()) assertSafeSlotCmd(body.verifyCommand.trim());
        const wfId = typeof body.workflowId === 'string' && body.workflowId.trim() ? body.workflowId.trim() : '';
        if (wfId && !isSafeId(wfId)) return sendJson(res, 400, { error: 'INVALID_WORKFLOW_ID', message: `Invalid workflowId: ${wfId}` });
        const prevRoot = normalizeRow(store.db.prepare('SELECT workspace_id FROM workspace_roots WHERE root_realpath = ?').get(probe.rootRealpath));
        const prevWs = prevRoot ? normalizeRow(store.db.prepare('SELECT default_lane, config_json FROM workspaces WHERE workspace_id = ?').get(prevRoot.workspace_id)) : null;
        const prevCfg = prevWs ? parseJson(prevWs.config_json, {}) : {};
        const wsName = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : probe.name;
        const defaultLane = body.defaultLane === 'integrate' ? 'integrate' : (body.defaultLane === 'draft' ? 'draft' : (prevWs?.default_lane || 'draft'));
        const baseCfg = { ...(isPlainObj(prevCfg) ? prevCfg : {}), ecosystems: probe.ecosystems, candidateScripts: probe.candidateScripts };
        const att = attachWorkspaceRoot(store, { rootRealpath: probe.rootRealpath, gitCommonDirRealpath: probe.gitCommonDirRealpath, isGitRepo: probe.isGitRepo, name: wsName, defaultLane, config: baseCfg });
        if (body.defaultLane !== undefined || body.workflowId !== undefined || body.slots !== undefined || body.verifyCommand !== undefined) {
          updateWorkspaceConfig(store, att.workspaceId, ({ config }) => {
            if (wfId) config.workflowId = wfId; else if (body.workflowId === null || body.workflowId === '') delete config.workflowId;
            if (isPlainObj(body.slots)) {
              config.slots = { ...(isPlainObj(config.slots) ? config.slots : {}) };
              for (const [k, v] of Object.entries(body.slots)) { if (v === null || v === '') delete config.slots[k]; else config.slots[k] = String(v).trim(); }
            }
            if (typeof body.verifyCommand === 'string' && body.verifyCommand.trim()) config.verifyCommand = body.verifyCommand.trim();
            return { defaultLane, config };
          });
        }
        publishEvent('workspace', { kind: 'workspace_attached', workspaceId: att.workspaceId, rootRealpath: probe.rootRealpath });
        return sendJson(res, 200, { ok: true, workspaceId: att.workspaceId, rootRealpath: probe.rootRealpath, name: wsName, isGitRepo: probe.isGitRepo, ecosystems: probe.ecosystems, candidateScripts: probe.candidateScripts, suggestedSlots: probe.suggestedSlots });
      } catch (err) { return sendJson(res, 400, { error: err?.code || 'ATTACH_FAILED', message: err.message }); }
    }
    if (method === 'DELETE' && parts.length === 3 && parts[1] === 'workspaces') {
      const workspaceId = parts[2];
      if (!isSafeId(workspaceId)) return sendJson(res, 400, { error: 'INVALID_WORKSPACE_ID' });
      const ws = normalizeRow(store.db.prepare('SELECT workspace_id FROM workspaces WHERE workspace_id = ?').get(workspaceId));
      const roots = store.db.prepare('SELECT root_realpath FROM workspace_roots WHERE workspace_id = ?').all(workspaceId).map(normalizeRow).filter(Boolean);
      if (!ws && roots.length === 0) return sendJson(res, 404, { error: 'WORKSPACE_NOT_FOUND' });
      for (const r of roots) detachWorkspaceRoot(store, r.root_realpath);
      if (roots.length === 0 && ws) withImmediateTx(store, () => { store.db.prepare('DELETE FROM workspaces WHERE workspace_id = ?').run(workspaceId); syncAttachedRootsIndex(store); });
      publishEvent('workspace', { kind: 'workspace_detached', workspaceId });
      return sendJson(res, 200, { ok: true, workspaceId, detached: true });
    }
    return null;
  };
}