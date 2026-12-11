// Rich 6-View Workbench Studio API (State, 4-Column Causal Graph, Shadow Dry-Run Explain,
// 7-Primitive Rules CRUD, Draft Proposals, Explicit Asset Import & Probe, Audit & Why).

import fs from 'node:fs';
import path from 'node:path';
import { appendRunEvent, canonicalJson, normalizeRow, sha256Hex, verifyRunEventChain, withImmediateTx } from '../kernel/store.mjs';
import { isFactSatisfyingInvariant, listRunFacts } from '../kernel/facts.mjs';
import { getAllowedScopeModesForLane, validateAndSortGraph } from '../kernel/graph.mjs';
import { listPendingInterrupts } from '../kernel/policy.mjs';
import { deriveEnforcementGrade, derivePostHookOnline, planShortestPath } from '../kernel/mcp-server.mjs';
import {
  approveDraftProposal, assertSafeSlotCmd, createDraftProposal, createRule, deleteExplicitAsset, deleteRule,
  discardDraftProposal, evaluateRulesShadow, getExplicitAsset, getRule, importWorkspaceConfig, listDraftProposals,
  listExplicitAssets, listRules, registerExplicitAsset, resolveEffectiveRules, updateRule,
} from '../kernel/rules.mjs';

const isPlainObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const toPosix = (p) => String(p ?? '').replaceAll('\\', '/');

function extractDocMeta(rawText, fallbackTitle) {
  let title = fallbackTitle;
  let summary = '';
  for (const line of String(rawText ?? '').split('\n')) {
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith('# ') && title === fallbackTitle) { title = t.slice(2).trim() || fallbackTitle; continue; }
    if (!t.startsWith('#') && !t.startsWith('---') && !summary) { summary = t.slice(0, 140); break; }
  }
  return { title, summary };
}

function enrichRuns(runs, wsNameById) {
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

function buildCausalGraph(store, ctx, workspaceId, run) {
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

function resolveImportAssetPayload(body) {
  const kind = String(body.kind ?? '').trim();
  const target = String(body.target ?? body.path ?? body.command ?? '').trim();
  let title = String(body.title ?? '').trim();
  let description = String(body.description ?? '').trim();
  const metadata = isPlainObj(body.metadata) ? { ...body.metadata } : {};

  if (kind === 'skill' || kind === 'doc') {
    const abs = path.resolve(target);
    const mdPath = kind === 'skill' && fs.existsSync(abs) && fs.statSync(abs).isDirectory() ? path.join(abs, 'SKILL.md') : abs;
    if (fs.existsSync(mdPath) && fs.statSync(mdPath).isFile()) {
      const info = extractDocMeta(fs.readFileSync(mdPath, 'utf8'), kind === 'skill' ? path.basename(path.dirname(mdPath)) : path.basename(abs));
      if (!title) title = info.title;
      if (!description) description = info.summary;
      if (kind === 'skill') metadata.skillMdPath = mdPath;
      metadata.bytes = fs.statSync(mdPath).size;
    } else if (!title) title = path.basename(target) || (kind === 'skill' ? 'Skill' : 'Document');
  } else if (kind === 'script') {
    const pkgPath = body.packageJsonPath ? path.resolve(body.packageJsonPath) : (target.endsWith('package.json') ? path.resolve(target) : null);
    if (pkgPath && fs.existsSync(pkgPath) && body.scriptName) {
      try {
        const cmd = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))?.scripts?.[body.scriptName];
        if (typeof cmd === 'string') {
          Object.assign(metadata, { command: cmd, scriptName: body.scriptName, packageJsonPath: pkgPath });
          if (!title) title = body.scriptName;
          if (!description) description = `执行脚本: ${cmd}`;
        }
      } catch {}
    }
    if (!title) title = body.scriptName || target || 'Script';
  } else if (kind === 'mcp') {
    if (!title) title = body.serverName || body.id || target || 'MCP Server';
    if (!description) description = `已登记外部 MCP 服务 (${target})`;
  }
  return { kind, title, description, target: metadata.command || target, metadata };
}

function probeAssetOnDisk(asset) {
  const checkedAt = new Date().toISOString();
  if (!asset) return { ok: false, summary: '资产不存在', checkedAt };
  if (asset.kind === 'skill' || asset.kind === 'doc') {
    const checkPath = asset.metadata?.skillMdPath || asset.target;
    if (!checkPath || !fs.existsSync(checkPath)) return { ok: false, summary: `未找到文件: ${checkPath}`, checkedAt };
    const mdTarget = fs.statSync(checkPath).isDirectory() ? path.join(checkPath, 'SKILL.md') : checkPath;
    if (!fs.existsSync(mdTarget)) return { ok: false, summary: `目录中缺少 SKILL.md: ${checkPath}`, checkedAt };
    const size = fs.statSync(mdTarget).size;
    return { ok: true, summary: `文件可读 (${size} B)`, bytes: size, checkedAt };
  }
  if (asset.kind === 'script') {
    if (asset.metadata?.packageJsonPath && fs.existsSync(asset.metadata.packageJsonPath)) return { ok: true, summary: `已绑定 package.json 脚本: ${asset.metadata.scriptName || asset.title}`, checkedAt };
    return { ok: Boolean(asset.target), summary: asset.target ? `命令已就绪: ${asset.target}` : '缺少可执行命令', checkedAt };
  }
  if (asset.kind === 'mcp') return { ok: Boolean(asset.target), summary: asset.target ? `MCP 入口已配置: ${asset.target}` : '缺少 MCP 启动命令', checkedAt };
  return { ok: false, summary: `不支持的资产类型: ${asset.kind}`, checkedAt };
}

export function createStudioApiRouter(ctx) {
  const { store, pfHome, registry, sendJson, publishEvent, hasAnyTeamWorkspace, verifyHumanAuthProof, probeHardwareAuthStatus } = ctx;

  return async function handleStudioApi({ method, pathname, urlObj, parts, body, res }) {
    if (method === 'GET' && pathname === '/api/state') {
      const wsFilter = urlObj.searchParams.get('workspaceId') || null;
      const reqRunId = urlObj.searchParams.get('runId') || null;
      const workspaces = store.db.prepare('SELECT w.workspace_id, w.name, w.mode, w.maturity_level, w.default_lane, w.config_json, r.root_realpath FROM workspaces w LEFT JOIN workspace_roots r ON r.workspace_id = w.workspace_id ORDER BY w.updated_at DESC').all().map((w) => {
        const n = normalizeRow(w);
        let cfg = {}; try { cfg = JSON.parse(n.config_json || '{}') || {}; } catch {}
        return { ...n, workflowId: cfg.workflowId || null, slots: cfg.slots || {} };
      });
      const rawRuns = (wsFilter
        ? store.db.prepare('SELECT * FROM runs WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 30').all(wsFilter)
        : store.db.prepare('SELECT * FROM runs ORDER BY updated_at DESC LIMIT 30').all()).map(normalizeRow);
      const runs = enrichRuns(rawRuns, new Map(workspaces.map((w) => [w.workspace_id, w.name])));
      const activeRun = (reqRunId && runs.find((r) => r.run_id === reqRunId)) || runs.find((r) => r.status === 'awaiting_human' || r.status === 'active') || runs[0] || null;
      const activeWsId = wsFilter || activeRun?.workspace_id || workspaces[0]?.workspace_id || undefined;
      const hw = probeHardwareAuthStatus(pfHome);
      return sendJson(res, 200, {
        workspaces, runs, activeRunId: activeRun?.run_id ?? null, activeRun, focus: ctx.buildFocusProjection(activeRun),
        parallelRunsCount: activeRun?.parallelRunsCount ?? 0,
        postHookOnline: Boolean(activeRun?.postHookOnline),
        enforcementGrade: activeRun?.enforcementGrade ?? 'mcp_advisory',
        facts: activeRun ? listRunFacts(store, activeRun.run_id) : [],
        interrupts: listPendingInterrupts(store, wsFilter ? { workspaceId: wsFilter } : {}),
        draftProposals: listDraftProposals(store, { status: 'draft', workspaceId: activeWsId }),
        rules: listRules(store, { workspaceId: activeWsId }),
        assets: listExplicitAssets(store, { workspaceId: activeWsId }),
        workflows: ctx.listWorkflowFiles().map((w) => ({ id: w.id, source: w.source, hasOverride: Boolean(w.patch), upstreamChanged: w.upstreamChanged, spec: w.merged })),
        hardwareAuth: hw, hardwareStatus: hw, sseConnected: true,
      });
    }

    if (method === 'GET' && pathname === '/api/causal') {
      const wsId = urlObj.searchParams.get('workspaceId') || null;
      const runId = urlObj.searchParams.get('runId') || null;
      const run = runId ? normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(runId))
        : (wsId ? normalizeRow(store.db.prepare('SELECT * FROM runs WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 1').get(wsId)) : null);
      return sendJson(res, 200, buildCausalGraph(store, ctx, wsId || run?.workspace_id || null, run));
    }

    if (method === 'POST' && pathname === '/api/explain') {
      const wsId = typeof body.workspaceId === 'string' && body.workspaceId ? body.workspaceId : null;
      const runId = typeof body.runId === 'string' && body.runId ? body.runId : null;
      const run = runId ? normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(runId))
        : (wsId ? normalizeRow(store.db.prepare('SELECT * FROM runs WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 1').get(wsId)) : null);
      const simFacts = run ? [...listRunFacts(store, run.run_id)] : [];
      for (const d of Array.isArray(body.mockReadDocs) ? body.mockReadDocs : []) if (typeof d === 'string' && d.trim()) simFacts.push({ type: `doc.read:${toPosix(d.trim())}@mock`, subject: toPosix(d.trim()), verdict: 'verified', lane: run?.lane || 'draft', payload: {} });
      const mockChecks = Array.isArray(body.mockPassedChecks) ? body.mockPassedChecks : (Array.isArray(body.mockChecks) ? body.mockChecks : []);
      for (const c of mockChecks) if (typeof c === 'string' && c.trim()) simFacts.push({ type: c.trim(), subject: c.trim(), verdict: 'verified', lane: run?.lane || 'draft', payload: { command: c.trim(), check: c.trim() } });
      const action = String(body.action || body.actionId || 'edit');
      const targetPaths = body.targetPath ? [String(body.targetPath)] : (Array.isArray(body.targetPaths) ? body.targetPaths : []);
      const shadow = evaluateRulesShadow({
        store, workspaceId: wsId || run?.workspace_id || null, runId: run?.run_id ?? null, action, targetPaths, facts: simFacts,
        changedFilesCount: Number(body.changedFilesCount ?? body.changedFiles ?? 0), retryCount: Number(body.retryCount || 0),
        activeSkills: Array.isArray(body.activeSkills) ? body.activeSkills : [], enforcementGrade: run ? deriveEnforcementGrade(run) : 'mcp_advisory',
      });
      const planRes = run ? planShortestPath(ctx.loadWorkflowSpecForRun(run), registry, new Set(simFacts.filter((f) => f.verdict === 'verified').map((f) => f.type))) : { shortestPath: [] };
      const pendingIntrs = run ? listPendingInterrupts(store, { runId: run.run_id }) : [];
      const planSteps = [
        ...pendingIntrs.map((it, i) => ({ step: i + 1, actor: 'human', title: `待人类拍板 (${it.shortCode})`, action: 'approve_interrupt', detail: it.kind })),
        ...shadow.missingRequirements.map((m, i) => ({ step: pendingIntrs.length + i + 1, actor: m.kind === 'require_approval' || m.kind === 'bounded_loop' ? 'human' : 'ai', title: m.title, action: m.kind, detail: m.actionHint })),
        ...planRes.shortestPath.map((s, i) => ({ step: pendingIntrs.length + shadow.missingRequirements.length + i + 1, actor: 'ai', title: `执行步骤 ${s.nodeId}`, action: s.capabilityId || s.nodeId, detail: `产出事实: ${(s.emits || []).join(', ') || '无'}` })),
      ];
      const headlines = { allow: `放行：动作「${action}」符合当前所有生效规则`, warn: `带提醒放行：动作「${action}」触发了提示规则`, require_approval: `需人类拍板：动作「${action}」需要确认后才可继续`, deny: `已拦截：动作「${action}」未满足硬性约束` };
      return sendJson(res, 200, { verdict: shadow.verdict, headline: headlines[shadow.verdict] || headlines.allow, ruleTrace: shadow.ruleTrace, impact: shadow.impact, planSteps });
    }

    if (method === 'GET' && pathname === '/api/rules') return sendJson(res, 200, { rules: listRules(store, { workspaceId: urlObj.searchParams.get('workspaceId') || undefined }) });
    if (method === 'POST' && pathname === '/api/rules') {
      try { const rule = createRule(store, body); publishEvent('rule', { action: 'created', ruleId: rule.ruleId }); return sendJson(res, 200, { ok: true, rule }); }
      catch (err) { return sendJson(res, 400, { error: err?.code || 'INVALID_RULE', message: err.message }); }
    }
    if (method === 'PATCH' && parts.length === 3 && parts[1] === 'rules') {
      const existing = getRule(store, parts[2]);
      if (!existing) return sendJson(res, 404, { error: 'RULE_NOT_FOUND' });
      const weak = (existing.outcome === 'deny' || existing.kind === 'forbid_target') && (body.enabled === false || (body.outcome && body.outcome !== 'deny'));
      if (weak && hasAnyTeamWorkspace() && (existing.scope === 'global' || existing.origin === 'team')) return sendJson(res, 403, { error: 'LAYER1_LOCKED', message: 'Cannot weaken global/team deny rule while a team workspace is attached' });
      try { const rule = updateRule(store, parts[2], body); publishEvent('rule', { action: 'updated', ruleId: rule.ruleId }); return sendJson(res, 200, { ok: true, rule }); }
      catch (err) { return sendJson(res, 400, { error: err?.code || 'INVALID_RULE', message: err.message }); }
    }
    if (method === 'DELETE' && parts.length === 3 && parts[1] === 'rules') {
      const existing = getRule(store, parts[2]);
      if (!existing) return sendJson(res, 404, { error: 'RULE_NOT_FOUND' });
      if ((existing.outcome === 'deny' || existing.kind === 'forbid_target') && hasAnyTeamWorkspace() && (existing.scope === 'global' || existing.origin === 'team')) return sendJson(res, 403, { error: 'LAYER1_LOCKED', message: 'Cannot delete global/team deny rule while a team workspace is attached' });
      deleteRule(store, parts[2]); publishEvent('rule', { action: 'deleted', ruleId: parts[2] });
      return sendJson(res, 200, { ok: true, deleted: parts[2] });
    }

    if (method === 'GET' && pathname === '/api/proposals') {
      return sendJson(res, 200, { proposals: listDraftProposals(store, { status: urlObj.searchParams.get('status') || undefined, workspaceId: urlObj.searchParams.get('workspaceId') || undefined }) });
    }
    if (method === 'POST' && parts.length === 4 && parts[1] === 'proposals' && parts[3] === 'approve') {
      const propRow = normalizeRow(store.db.prepare('SELECT kind, title FROM draft_proposals WHERE proposal_id = ?').get(parts[2]));
      if (!propRow) return sendJson(res, 404, { error: 'PF_E_PROPOSAL_NOT_FOUND', message: `Proposal not found: ${parts[2]}` });
      if (propRow.kind === 'asset' || propRow.kind === 'team_config') {
        const proof = await verifyHumanAuthProof(body, { action: 'proposal_approve', targetId: parts[2] });
        if (!proof.ok) return sendJson(res, 403, { error: 'HUMAN_AUTH_REQUIRED', message: proof.error });
      }
      try { const out = approveDraftProposal(store, parts[2], { scope: body.scope, workspaceId: body.workspaceId, runId: body.runId }); publishEvent('proposal', { action: 'approved', proposalId: parts[2] }); return sendJson(res, 200, { ok: true, ...out }); }
      catch (err) { return sendJson(res, err?.code === 'PF_E_PROPOSAL_NOT_FOUND' ? 404 : 400, { error: err?.code || 'PROPOSAL_ERROR', message: err.message }); }
    }
    if (method === 'POST' && parts.length === 4 && parts[1] === 'proposals' && parts[3] === 'discard') {
      try { const proposal = discardDraftProposal(store, parts[2]); publishEvent('proposal', { action: 'discarded', proposalId: parts[2] }); return sendJson(res, 200, { ok: true, proposal }); }
      catch (err) { return sendJson(res, err?.code === 'PF_E_PROPOSAL_NOT_FOUND' ? 404 : 400, { error: err?.code || 'PROPOSAL_ERROR', message: err.message }); }
    }

    if (method === 'GET' && pathname === '/api/assets') {
      const workspaceId = urlObj.searchParams.get('workspaceId') || undefined;
      return sendJson(res, 200, {
        assets: listExplicitAssets(store, { workspaceId }), skills: ctx.listStudioSkills(),
        tools: registry.listCapabilities().map((c) => ({ id: c.id, version: c.version, effect: c.effect, emits: c.emits })),
        loops: ctx.listWorkflowFiles().map((w) => ({ id: w.id, source: w.source, hasOverride: Boolean(w.patch), upstreamChanged: w.upstreamChanged, spec: w.merged })),
      });
    }
    if (method === 'POST' && pathname === '/api/assets/import') {
      try {
        const parsed = resolveImportAssetPayload(body);
        if (body.direct === true) {
          const proof = await verifyHumanAuthProof(body, { action: 'asset_import', targetId: parsed.title });
          if (!proof.ok) return sendJson(res, 403, { error: 'HUMAN_AUTH_REQUIRED', message: proof.error });
          const asset = registerExplicitAsset(store, { ...parsed, scope: body.scope || 'workspace', workspaceId: body.workspaceId ?? null });
          publishEvent('asset', { action: 'imported', assetId: asset.assetId });
          return sendJson(res, 200, { ok: true, mode: 'saved', asset });
        }
        const proposal = createDraftProposal(store, { kind: 'asset', scope: body.scope || 'workspace', workspaceId: body.workspaceId ?? null, runId: body.runId ?? null, title: parsed.title, description: parsed.description, payload: parsed, sourceQuote: String(body.sourceQuote || `显式导入 ${parsed.kind}: ${parsed.target}`) });
        publishEvent('proposal', { action: 'created', proposalId: proposal.proposalId });
        return sendJson(res, 200, { ok: true, mode: 'draft', proposal });
      } catch (err) { return sendJson(res, 400, { error: err?.code || 'ASSET_IMPORT_FAILED', message: err.message }); }
    }
    if (method === 'POST' && parts.length === 4 && parts[1] === 'assets' && parts[3] === 'probe') {
      const asset = getExplicitAsset(store, parts[2]);
      return asset ? sendJson(res, 200, probeAssetOnDisk(asset)) : sendJson(res, 404, { error: 'ASSET_NOT_FOUND', ok: false, summary: '资产不存在' });
    }

    if (method === 'GET' && pathname === '/api/audit') {
      const wsId = urlObj.searchParams.get('workspaceId') || null;
      const runId = urlObj.searchParams.get('runId') || null;
      const runs = (wsId ? store.db.prepare('SELECT * FROM runs WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 30').all(wsId) : store.db.prepare('SELECT * FROM runs ORDER BY updated_at DESC LIMIT 30').all()).map(normalizeRow);
      const targetRun = (runId && runs.find((r) => r.run_id === runId)) || runs[0] || null;
      const facts = targetRun ? listRunFacts(store, targetRun.run_id) : [];
      const events = targetRun ? store.db.prepare('SELECT seq, run_id, kind, payload_json, prev_hash, event_hash, created_at FROM run_events WHERE run_id = ? ORDER BY seq ASC').all(targetRun.run_id).map((r) => {
        const row = normalizeRow(r);
        let payload = {}; try { payload = JSON.parse(row.payload_json || '{}'); } catch {}
        return { seq: Number(row.seq), runId: row.run_id, kind: row.kind, payload, eventHash: row.event_hash, createdAt: row.created_at };
      }) : [];
      const artifacts = facts.flatMap((f) => (Array.isArray(f.artifacts) ? f.artifacts : []).map((a) => ({ factId: f.factId, factType: f.type, ref: a })));
      let deadEnds = [];
      if (targetRun) { try { deadEnds = JSON.parse(targetRun.dead_ends_json || '[]'); } catch {} }
      const chain = targetRun ? verifyRunEventChain(store, targetRun.run_id) : { ok: true };
      return sendJson(res, 200, { objects: { runs, facts, artifacts, deadEnds }, events, hashChainValid: Boolean(chain.ok) });
    }

    if (method === 'GET' && pathname === '/api/why') {
      const runId = urlObj.searchParams.get('runId') || '';
      const factType = urlObj.searchParams.get('factType') || '';
      if (!runId) return sendJson(res, 400, { error: 'RUN_ID_REQUIRED', history: [] });
      const facts = listRunFacts(store, runId).filter((f) => !factType || f.type === factType || f.subject === factType);
      const events = store.db.prepare('SELECT seq, kind, payload_json, created_at FROM run_events WHERE run_id = ? ORDER BY seq ASC').all(runId).map((r) => {
        const row = normalizeRow(r);
        let payload = {}; try { payload = JSON.parse(row.payload_json || '{}'); } catch {}
        return { seq: Number(row.seq), kind: row.kind, payload, createdAt: row.created_at };
      }).filter((e) => !factType || e.kind === factType || JSON.stringify(e.payload).includes(factType));
      const proposals = store.db.prepare('SELECT proposal_id, kind, scope, title, status, source_quote, created_at, resolved_at FROM draft_proposals WHERE run_id = ? ORDER BY created_at ASC').all(runId).map((r) => {
        const row = normalizeRow(r);
        return { proposalId: row.proposal_id, kind: row.kind, scope: row.scope, title: row.title, status: row.status, sourceQuote: row.source_quote, createdAt: row.created_at, resolvedAt: row.resolved_at };
      }).filter((p) => !factType || factType === 'draft_proposal_created' || p.kind === factType || p.proposalId === factType || p.title.includes(factType));
      const history = [
        ...facts.map((f) => ({ source: 'fact', at: f.createdAt, type: f.type, verdict: f.verdict, subject: f.subject, proof: f.proof })),
        ...events.map((e) => ({ source: 'event', at: e.createdAt, seq: e.seq, kind: e.kind, payload: e.payload })),
        ...proposals.map((p) => ({ source: 'proposal', at: p.createdAt, proposalId: p.proposalId, kind: p.kind, status: p.status, title: p.title, sourceQuote: p.sourceQuote })),
      ].sort((a, b) => String(a.at).localeCompare(String(b.at)));
      return sendJson(res, 200, { runId, factType, verdict: facts[0]?.verdict || 'verified', facts, history });
    }
    if (method === 'POST' && parts.length === 4 && parts[1] === 'runs' && parts[3] === 'abort') {
      const runId = parts[2];
      const run = normalizeRow(store.db.prepare('SELECT run_id, status FROM runs WHERE run_id = ?').get(runId));
      if (!run) return sendJson(res, 404, { error: 'RUN_NOT_FOUND' });
      withImmediateTx(store, () => {
        store.db.prepare("UPDATE runs SET status = 'aborted', updated_at = ? WHERE run_id = ?").run(new Date().toISOString(), runId);
        appendRunEvent(store, runId, 'run_aborted', { reason: String(body.reason || 'Aborted in Workbench'), source: 'workbench' });
      });
      publishEvent('run', { runId, status: 'aborted' });
      return sendJson(res, 200, { ok: true, runId, status: 'aborted' });
    }
    if (method === 'GET' && pathname === '/api/templates') {
      return sendJson(res, 200, { templates: ctx.listWorkflowFiles().map((w) => ({ id: w.id, source: w.source, hasOverride: Boolean(w.patch), upstreamChanged: w.upstreamChanged, spec: w.merged })) });
    }
    if ((method === 'POST' && pathname === '/api/templates') || (method === 'PUT' && parts.length === 3 && parts[1] === 'templates')) {
      const tplId = String(parts[2] || body.id || body.spec?.id || '').trim();
      if (!ctx.isSafeId(tplId)) return sendJson(res, 400, { error: 'INVALID_TEMPLATE_ID' });
      const existing = ctx.listWorkflowFiles().find((w) => w.id === tplId);
      if (existing?.source === 'factory') return sendJson(res, 403, { error: 'FACTORY_SHADOW_FORBIDDEN', message: 'Cannot overwrite factory template; save under a new ID' });
      const spec = isPlainObj(body.spec) ? { ...body.spec, id: tplId } : null;
      if (!spec || !isPlainObj(spec.nodes)) return sendJson(res, 400, { error: 'INVALID_TEMPLATE_SPEC', message: 'Template spec.nodes is required' });
      try { validateAndSortGraph(spec); } catch (err) { return sendJson(res, 400, { error: err?.code || 'INVALID_GRAPH', message: err.message }); }
      const outPath = path.join(pfHome, 'workflows', `${tplId}.loop.json`);
      ctx.writeJsonAtomic(outPath, spec);
      publishEvent('workspace', { kind: 'template_saved', templateId: tplId });
      return sendJson(res, 200, { ok: true, id: tplId, savedPath: outPath, spec });
    }
    if (method === 'DELETE' && parts.length === 3 && parts[1] === 'templates') {
      const tplId = parts[2];
      if (!ctx.isSafeId(tplId)) return sendJson(res, 400, { error: 'INVALID_TEMPLATE_ID' });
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
      let cur = {}; try { cur = JSON.parse(ws.config_json || '{}') || {}; } catch {}
      if (method === 'GET') return sendJson(res, 200, { workspaceId: ws.workspace_id, name: ws.name, mode: ws.mode, defaultLane: ws.default_lane, config: cur, workflowId: cur.workflowId || null, slots: cur.slots || {} });
      try {
        if (isPlainObj(body.slots)) {
          for (const v of Object.values(body.slots)) if (v) assertSafeSlotCmd(v);
          cur.slots = { ...(isPlainObj(cur.slots) ? cur.slots : {}), ...body.slots };
          for (const [k, v] of Object.entries(cur.slots)) if (v === null || v === '') delete cur.slots[k];
        }
        if (body.workflowId !== undefined) {
          if (body.workflowId === null || body.workflowId === '') delete cur.workflowId;
          else cur.workflowId = String(body.workflowId).trim();
        }
        const nextLane = body.defaultLane === 'integrate' || body.defaultLane === 'draft' ? body.defaultLane : ws.default_lane;
        const nextMode = body.mode === 'team' || body.mode === 'solo' ? body.mode : ws.mode;
        if (ws.mode === 'team' && nextMode === 'solo' && hasAnyTeamWorkspace()) return sendJson(res, 403, { error: 'LAYER1_LOCKED', message: 'Cannot downgrade team workspace mode' });
        const pd = sha256Hex(canonicalJson({ mode: nextMode, defaultLane: nextLane, config: cur }));
        withImmediateTx(store, () => {
          store.db.prepare('UPDATE workspaces SET mode = ?, default_lane = ?, config_json = ?, policy_digest = ?, updated_at = ? WHERE workspace_id = ?')
            .run(nextMode, nextLane, canonicalJson(cur), pd, new Date().toISOString(), ws.workspace_id);
        });
        publishEvent('workspace', { kind: 'config_updated', workspaceId: ws.workspace_id });
        return sendJson(res, 200, { ok: true, workspaceId: ws.workspace_id, mode: nextMode, defaultLane: nextLane, config: cur, workflowId: cur.workflowId || null, slots: cur.slots || {} });
      } catch (err) { return sendJson(res, 400, { error: err?.code || 'INVALID_CONFIG', message: err.message }); }
    }
    return null;
  };
}
