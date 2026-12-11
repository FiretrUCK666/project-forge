// Workbench Studio API router: state, shadow dry-run explain, guard probe,
// 7-primitive rules CRUD, draft proposals, explicit asset import & probe, authorities & why.
import fs from 'node:fs';
import path from 'node:path';
import { assertSafeSlotCmd, compareLex, isPlainObj, isSafeId, makeErr, parseJson, readJsonSafe, sha256Hex, toPosix } from '../kernel/primitives.mjs';
import { appendRunEvent, normalizeRow, verifyRunEventChain, withImmediateTx } from '../kernel/store.mjs';
import { listRunFacts } from '../kernel/facts.mjs';
import { listPendingInterrupts } from '../kernel/policy.mjs';
import { collectRequiredReadDocs, collectRequiredSkills, DEFAULT_INLINE_BUDGET, parseSkillFrontmatter } from '../kernel/doc-delivery.mjs';
import { evaluatePredicate, projectCapabilityLease, validateAndSortGraph } from '../kernel/graph.mjs';
import { deriveEnforcementGrade, derivePostHookOnline, planShortestPath } from '../kernel/mcp-server.mjs';
import { createBrokerRpcHandlers } from '../kernel/broker-rpc.mjs';
import { findOrCreateRun } from '../kernel/run-engine.mjs';
import { runGuardEvent } from '../guard/pf-guard.mjs';
import {
  approveDraftProposal, createDraftProposal, createRule, deleteRule,
  discardDraftProposal, evaluateRulesShadow, exportWorkspaceConfig, getExplicitAsset, getRule,
  listDraftProposals, listExplicitAssets, listRules, registerExplicitAsset, resolveEffectiveRules, updateRule,
} from '../kernel/rules.mjs';
import { enrichRuns } from './projections.mjs';
import { createOverridesRouter } from './api-overrides.mjs';
import { runWorkspacePreflight } from './preflight.mjs';

function listCompanionFiles(dir, baseDir = dir, depth = 0, out = []) {
  if (depth > 2) return out;
  let entries;
  try { entries = fs.readdirSync(baseDir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries.sort((a, b) => compareLex(a.name, b.name))) {
    if (e.name === '.git' || e.name === 'node_modules') continue;
    const full = path.join(baseDir, e.name);
    if (e.isDirectory()) listCompanionFiles(dir, full, depth + 1, out);
    else { const rel = toPosix(path.relative(dir, full)); if (rel !== 'SKILL.md') out.push(rel); }
  }
  return out;
}

function checkSkillScriptBindings(skillDir, fm) {
  const meta = isPlainObj(fm?.frontmatter?.metadata) ? fm.frontmatter.metadata : {};
  const decls = [meta.script, ...(Array.isArray(meta.extra_routes) ? meta.extra_routes.map((r) => r?.script) : [])].filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim());
  const exts = ['.mjs', '.js', '.cjs', '.py', '.sh'], tokens = new Set();
  for (const d of decls) for (const raw of d.replaceAll('`', ' ').replaceAll('"', ' ').replaceAll("'", ' ').replaceAll(',', ' ').split(' ')) {
    const tok = toPosix(raw.trim());
    if (tok && exts.some((ex) => tok.endsWith(ex))) tokens.add(tok);
  }
  const resolved = [], missing = [];
  for (const tok of [...tokens].sort(compareLex)) {
    const sIdx = tok.indexOf('scripts/'), rel = sIdx !== -1 ? tok.slice(sIdx) : `scripts/${path.posix.basename(tok)}`;
    if (fs.existsSync(path.join(skillDir, rel))) resolved.push(rel);
    else if (fs.existsSync(path.join(skillDir, path.posix.basename(tok)))) resolved.push(path.posix.basename(tok));
    else missing.push(rel);
  }
  return { declaredScripts: decls, resolved, missing, bindingsValid: missing.length === 0 };
}

function buildMdAsset(kind, fileOrContent, targetPath, fallback, opts = {}) {
  const isBuf = Buffer.isBuffer(fileOrContent), buf = isBuf ? fileOrContent : Buffer.from(String(fileOrContent), 'utf8');
  const fm = parseSkillFrontmatter(buf, fallback);
  const meta = { ...opts.extraMeta, sha256: sha256Hex(buf), bytes: buf.byteLength, frontmatter: fm.frontmatter };
  if (opts.isInline) meta.content = buf.toString('utf8');
  if (kind === 'skill') {
    const rawSkillId = opts.skillId || fm.name || fallback;
    if (!isSafeId(rawSkillId)) throw makeErr('PF_E_INVALID_SKILL_ID', `Unsafe or empty skillId: ${rawSkillId}`);
    const skillId = rawSkillId;
    Object.assign(meta, { skillId, name: fm.name, ...(opts.skillMdPath ? { skillMdPath: opts.skillMdPath, companionFiles: listCompanionFiles(path.dirname(opts.skillMdPath)), scriptBindings: checkSkillScriptBindings(path.dirname(opts.skillMdPath), fm) } : {}) });
    return { kind, title: opts.title || fm.title || skillId, description: opts.description || fm.description || '', target: targetPath, metadata: meta };
  }
  if (opts.docPath) meta.docPath = toPosix(opts.docPath);
  return { kind: 'doc', title: opts.title || fm.title || fallback, description: opts.description || fm.description || '', target: targetPath, metadata: meta };
}

function resolveImportAssets(body, wsRoot = null) {
  const kind = String(body.kind ?? '').trim(), target = String(body.target ?? body.path ?? body.command ?? '').trim();
  const titleIn = String(body.title ?? '').trim(), descIn = String(body.description ?? '').trim();
  const extraMeta = isPlainObj(body.metadata) ? { ...body.metadata } : {};
  const resolveTarget = (t) => (!t ? '' : (path.isAbsolute(t) ? t : path.resolve(wsRoot || process.cwd(), t)));
  if ((kind === 'skill' || kind === 'doc' || !kind || kind === 'skills' || kind === 'directory' || kind === 'auto') && target) {
    const abs = resolveTarget(target);
    if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
      const rootMd = path.join(abs, 'SKILL.md');
      if (kind !== 'doc' && fs.existsSync(rootMd) && fs.statSync(rootMd).isFile()) {
        return { batch: false, items: [buildMdAsset('skill', fs.readFileSync(rootMd), abs, path.basename(abs), { title: titleIn, description: descIn, skillId: body.skillId, skillMdPath: rootMd, extraMeta })], skipped: [] };
      }
      const items = [], skipped = [];
      if (kind !== 'doc') {
        for (const ent of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => compareLex(a.name, b.name))) {
          if (!ent.isDirectory() || !isSafeId(ent.name) || ent.name === 'node_modules' || ent.name.startsWith('.')) continue;
          const subDir = path.join(abs, ent.name), mdPath = path.join(subDir, 'SKILL.md');
          if (fs.existsSync(mdPath) && fs.statSync(mdPath).isFile()) items.push(buildMdAsset('skill', fs.readFileSync(mdPath), subDir, ent.name, { skillMdPath: mdPath, extraMeta }));
          else skipped.push(ent.name);
        }
      }
      if (kind === 'doc' || body.includeDocs === true) {
        for (const rel of listCompanionFiles(abs)) if (rel.toLowerCase().endsWith('.md')) items.push(buildMdAsset('doc', fs.readFileSync(path.join(abs, rel)), path.join(abs, rel), rel, { docPath: rel, extraMeta }));
      }
      return { batch: true, items, skipped };
    }
  }
  const metadata = { ...extraMeta };
  let title = titleIn, description = descIn;
  if (kind === 'skill' || kind === 'doc') {
    const abs = resolveTarget(target);
    if (abs && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      const fb = kind === 'skill' ? path.basename(path.dirname(abs)) : path.basename(abs);
      return { batch: false, items: [buildMdAsset(kind, fs.readFileSync(abs), abs, fb, { title, description, skillId: body.skillId, skillMdPath: kind === 'skill' ? abs : null, extraMeta })], skipped: [] };
    }
    if (typeof body.content === 'string') {
      return { batch: false, items: [buildMdAsset(kind, body.content, target, title || target || 'inline', { title, description, skillId: body.skillId, isInline: true, extraMeta })], skipped: [] };
    }
    if (!title) title = path.basename(target) || (kind === 'skill' ? 'Skill' : 'Document');
  } else if (kind === 'script') {
    const pkgPath = body.packageJsonPath ? path.resolve(body.packageJsonPath) : (target.endsWith('package.json') ? path.resolve(target) : null);
    if (pkgPath && body.scriptName) {
      if (!fs.existsSync(pkgPath)) throw makeErr('PF_E_SCRIPT_BINDING', `package.json not found: ${pkgPath}`);
      const cmd = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))?.scripts?.[body.scriptName];
      if (typeof cmd !== 'string' || !cmd.trim()) throw makeErr('PF_E_SCRIPT_BINDING', `Script "${body.scriptName}" not found in ${pkgPath}`);
      assertSafeSlotCmd(cmd);
      Object.assign(metadata, { command: cmd, scriptName: body.scriptName, packageJsonPath: pkgPath, bindingValid: true });
      if (!title) title = body.scriptName;
      if (!description) description = `执行脚本: ${cmd}`;
    } else if (target) assertSafeSlotCmd(target);
    if (!title) title = body.scriptName || target || 'Script';
  } else if (kind === 'mcp') {
    if (!title) title = body.serverName || body.id || target || 'MCP Server';
    if (!description) description = `已登记外部 MCP 服务 (${target})`;
  }
  return { batch: false, items: [{ kind, title, description, target: metadata.command || target, metadata }], skipped: [] };
}

function probeAssetOnDisk(asset) {
  const checkedAt = new Date().toISOString();
  if (!asset) return { ok: false, summary: '资产不存在', checkedAt };
  if (asset.kind === 'skill' || asset.kind === 'doc') {
    if (typeof asset.metadata?.content === 'string') return { ok: true, summary: `内联内容 (${asset.metadata.content.length} chars)`, checkedAt };
    const checkPath = asset.metadata?.skillMdPath || asset.target;
    if (!checkPath || !fs.existsSync(checkPath)) return { ok: false, summary: `未找到文件: ${checkPath}`, checkedAt };
    const mdTarget = fs.statSync(checkPath).isDirectory() ? path.join(checkPath, 'SKILL.md') : checkPath;
    if (!fs.existsSync(mdTarget)) return { ok: false, summary: `目录中缺少 SKILL.md: ${checkPath}`, checkedAt };
    const buf = fs.readFileSync(mdTarget), curSha = sha256Hex(buf), drifted = Boolean(asset.metadata?.sha256 && asset.metadata.sha256 !== curSha);
    if (asset.kind === 'skill') {
      const sb = checkSkillScriptBindings(path.dirname(mdTarget), parseSkillFrontmatter(buf, asset.metadata?.skillId || asset.title));
      return { ok: sb.bindingsValid, summary: `文件可读 (${buf.byteLength} B${drifted ? ', 已变更' : ''})`, bytes: buf.byteLength, sha256: curSha, drifted, scriptBindings: sb, checkedAt };
    }
    return { ok: true, summary: `文件可读 (${buf.byteLength} B)`, bytes: buf.byteLength, sha256: curSha, drifted, checkedAt };
  }
  if (asset.kind === 'script') {
    if (asset.metadata?.packageJsonPath && fs.existsSync(asset.metadata.packageJsonPath)) {
      const pkg = readJsonSafe(asset.metadata.packageJsonPath, null);
      if (!pkg) return { ok: false, summary: 'package.json 解析失败', checkedAt };
      const cmd = pkg?.scripts?.[asset.metadata.scriptName];
      return { ok: Boolean(cmd), summary: cmd ? `已绑定 package.json 脚本: ${asset.metadata.scriptName}` : `package.json 缺少脚本: ${asset.metadata.scriptName}`, checkedAt };
    }
    return { ok: Boolean(asset.target), summary: asset.target ? `命令已就绪: ${asset.target}` : '缺少可执行命令', checkedAt };
  }
  if (asset.kind === 'mcp') return { ok: Boolean(asset.target), summary: asset.target ? `MCP 入口已配置: ${asset.target}` : '缺少 MCP 启动命令', checkedAt };
  return { ok: false, summary: `不支持的资产类型: ${asset.kind}`, checkedAt };
}

export function createStudioApiRouter(ctx) {
  const { store, pfHome, defaultsDir, registry, sendJson, publishEvent, hasAnyTeamWorkspace, verifyHumanAuthProof, probeHardwareAuthStatus } = ctx;
  const handleOverridesApi = createOverridesRouter(ctx);
  return async function handleStudioApi({ method, pathname, urlObj, parts, body, res }) {
    if (method === 'GET' && pathname === '/api/state') {
      const wsFilter = urlObj.searchParams.get('workspaceId') || null, reqRunId = urlObj.searchParams.get('runId') || null;
      const workspaces = store.db.prepare('SELECT w.workspace_id, w.name, w.mode, w.maturity_level, w.default_lane, w.config_json, r.root_realpath FROM workspaces w LEFT JOIN workspace_roots r ON r.workspace_id = w.workspace_id ORDER BY w.updated_at DESC').all().map((w) => {
        const n = normalizeRow(w), cfg = parseJson(n.config_json, {});
        return { ...n, workflowId: cfg.workflowId || null, slots: cfg.slots || {} };
      });
      const rawRuns = (wsFilter ? store.db.prepare('SELECT * FROM runs WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 30').all(wsFilter) : store.db.prepare('SELECT * FROM runs ORDER BY updated_at DESC LIMIT 30').all()).map(normalizeRow);
      const runs = enrichRuns(rawRuns, new Map(workspaces.map((w) => [w.workspace_id, w.name])));
      const activeRun = (reqRunId && runs.find((r) => r.run_id === reqRunId)) || runs.find((r) => r.status === 'awaiting_human' || r.status === 'active') || runs[0] || null;
      const activeWsId = wsFilter || activeRun?.workspace_id || workspaces[0]?.workspace_id || undefined, hw = probeHardwareAuthStatus(pfHome);
      return sendJson(res, 200, {
        workspaces, runs, activeRunId: activeRun?.run_id ?? null, activeRun, focus: ctx.buildFocusProjection(activeRun),
        parallelRunsCount: activeRun?.parallelRunsCount ?? 0, postHookOnline: Boolean(activeRun?.postHookOnline), enforcementGrade: activeRun?.enforcementGrade ?? 'mcp_advisory',
        facts: activeRun ? listRunFacts(store, activeRun.run_id) : [], interrupts: listPendingInterrupts(store, wsFilter ? { workspaceId: wsFilter } : {}),
        draftProposals: listDraftProposals(store, { status: 'draft', workspaceId: activeWsId }), rules: listRules(store, { workspaceId: activeWsId }),
        assets: listExplicitAssets(store, { workspaceId: activeWsId }), workflows: ctx.listWorkflowFiles().map((w) => ({ id: w.id, source: w.source, hasOverride: Boolean(w.patch), upstreamChanged: w.upstreamChanged, spec: w.merged })),
        hardwareAuth: hw, hardwareStatus: hw, sseConnected: true,
      });
    }
    if (method === 'POST' && pathname === '/api/explain') {
      const wsIdIn = typeof body.workspaceId === 'string' && body.workspaceId ? body.workspaceId : null;
      const runId = typeof body.runId === 'string' && body.runId ? body.runId : null;
      const run = runId ? normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(runId))
        : (wsIdIn ? normalizeRow(store.db.prepare('SELECT * FROM runs WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 1').get(wsIdIn)) : null);
      const wsId = wsIdIn || run?.workspace_id || null;
      const wsRow = wsId ? normalizeRow(store.db.prepare('SELECT default_lane, config_json FROM workspaces WHERE workspace_id = ?').get(wsId)) : null;
      const wsCfg = parseJson(wsRow?.config_json, {});
      const wsRoot = wsId ? normalizeRow(store.db.prepare('SELECT root_realpath FROM workspace_roots WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 1').get(wsId))?.root_realpath || null : null;
      const simFacts = run ? [...listRunFacts(store, run.run_id)] : [];
      for (const d of Array.isArray(body.mockReadDocs) ? body.mockReadDocs : []) if (typeof d === 'string' && d.trim()) simFacts.push({ type: `doc.read:${toPosix(d.trim())}@mock`, subject: toPosix(d.trim()), verdict: 'verified', lane: run?.lane || 'draft', payload: {}, proof: { kind: 'kernel-delivered' } });
      const mockChecks = Array.isArray(body.mockPassedChecks) ? body.mockPassedChecks : (Array.isArray(body.mockChecks) ? body.mockChecks : []);
      for (const c of mockChecks) {
        if (typeof c !== 'string' || !c.trim()) continue;
        const tr = c.trim();
        simFacts.push({ type: tr, subject: tr, verdict: 'verified', lane: run?.lane || 'draft', payload: { command: tr, check: tr, ...(tr.startsWith('slot:') ? { slot: tr.slice(5).trim() } : {}) }, proof: { kind: 'kernel-exec' } });
      }
      const action = String(body.action || body.actionId || 'edit');
      const targetPaths = body.targetPath ? [String(body.targetPath)] : (Array.isArray(body.targetPaths) ? body.targetPaths.map(String).filter(Boolean) : []);
      const activeSkills = Array.isArray(body.activeSkills) ? body.activeSkills.map(String).filter(Boolean) : (typeof body.activeSkills === 'string' ? body.activeSkills.split(',').map((s) => s.trim()).filter(Boolean) : []);
      const shadow = evaluateRulesShadow({
        store, workspaceId: wsId, runId: run?.run_id ?? null, action, targetPaths, facts: simFacts,
        changedFilesCount: Number(body.changedFilesCount ?? body.changedFiles ?? 0), retryCount: Number(body.retryCount || 0),
        activeSkills, enforcementGrade: run ? deriveEnforcementGrade(run) : 'mcp_advisory',
      });
      const effSpec = isPlainObj(body.spec) && isPlainObj(body.spec.nodes) ? body.spec : (run ? ctx.loadWorkflowSpecForRun(run) : (ctx.listWorkflowFiles().find((w) => w.id === (wsCfg.workflowId || (wsRow?.default_lane === 'integrate' ? 'integrate-feature' : 'draft-quick')))?.merged || { id: 'draft', lane: 'draft', nodes: {}, invariants: [] }));
      const effLane = body.lane === 'draft' || body.lane === 'integrate' ? body.lane : (effSpec.lane || run?.lane || wsRow?.default_lane || 'draft');
      const simRun = run ? { ...run, lane: effLane } : { run_id: 'dryrun', workspace_id: wsId, lane: effLane, risk_tier: 'standard', isolation_mode: effLane === 'integrate' ? 'in-place-audited' : 'in-place-draft' };
      const simEpoch = { lane: effLane, isolationMode: simRun.isolation_mode, scopeMode: effLane === 'integrate' ? 'exclude-non-code' : 'narrow-glob', scopeDigests: {}, policyDigest: 'default', rewindEpoch: Number(run?.rewind_epoch ?? 0), factEpochFloors: {} };
      let lease = { activeNodeIds: Object.keys(effSpec.nodes || {}), writableGlobs: [], sandboxMode: 'read-only' };
      try { lease = projectCapabilityLease({ run: simRun, spec: effSpec, facts: simFacts, role: body.role || (effLane === 'integrate' ? 'coordinator' : 'solo'), currentEpoch: simEpoch, changedPaths: targetPaths }); } catch {}
      const effRules = resolveEffectiveRules(store, { workspaceId: wsId, runId: run?.run_id ?? null });
      const pushedDocs = collectRequiredReadDocs(effRules, wsRoot).map((d) => {
        const bytes = Buffer.byteLength(d.content || '', 'utf8');
        return { docPath: d.docPath, label: d.label, bytes, deliveryStatus: bytes <= DEFAULT_INLINE_BUDGET ? 'inline_delivered' : 'spilled_receipt_required' };
      });
      const skillBundle = collectRequiredSkills({ store, pfHome, wsRoot, workspaceId: wsId, spec: effSpec, lease, effRules, activeSkillsHint: activeSkills });
      const pushedSkills = skillBundle.resolved.map((s) => ({ skillId: s.skillId, title: s.fm?.title || s.skillId, source: s.source, bytes: s.bytes, sha256: s.sha256, deliveryStatus: s.bytes <= DEFAULT_INLINE_BUDGET ? 'inline_delivered' : 'spilled_receipt_required' }));
      const verifiedSet = new Set(simFacts.filter((f) => f && f.verdict === 'verified').map((f) => f.type));
      let sortedIds = [];
      try { sortedIds = validateAndSortGraph(effSpec); } catch { sortedIds = Object.keys(effSpec.nodes || {}); }
      const predCtx = { fields: { lane: effLane, role: simRun.lane === 'integrate' ? 'coordinator' : 'solo', riskTier: simRun.risk_tier || 'standard', isolationMode: simRun.isolation_mode }, facts: simFacts.filter((f) => f?.verdict === 'verified'), paths: targetPaths };
      const nodeEvaluations = sortedIds.map((nid) => {
        const n = effSpec.nodes?.[nid];
        if (!n) return null;
        let whenOk = true;
        try { whenOk = evaluatePredicate(n.when, predCtx); } catch { whenOk = false; }
        const emits = Array.isArray(n.emits) ? n.emits : [];
        const done = emits.length > 0 && emits.every((ft) => verifiedSet.has(ft));
        const missDeps = (Array.isArray(n.dependsOn) ? n.dependsOn : []).filter((d) => { const de = effSpec.nodes?.[d]?.emits || []; return de.length === 0 || !de.every((ft) => verifiedSet.has(ft)); });
        const missFacts = (Array.isArray(n.requiredFacts) ? n.requiredFacts : []).filter((rf) => (rf?.minKind ? rf.minKind !== 'host-observed' : rf?.tier === 'universal') && !verifiedSet.has(rf.fact)).map((rf) => rf.fact);
        const status = !whenOk ? 'skipped_when' : done ? 'done' : (missDeps.length === 0 && missFacts.length === 0 ? 'active' : 'blocked');
        const reason = !whenOk ? 'when 条件未满足（跳过）' : done ? '已满足签发事实' : missDeps.length > 0 ? `等待前置步骤: ${missDeps.join(', ')}` : missFacts.length > 0 ? `缺少前置事实: ${missFacts.join(', ')}` : '当前允许执行';
        return { nodeId: nid, title: n.title || nid, capabilityId: n.capabilityId || '', status, reason };
      }).filter(Boolean);
      let planRes = { shortestPath: [] };
      try { planRes = planShortestPath(effSpec, registry, verifiedSet); } catch {}
      const pendingIntrs = run ? listPendingInterrupts(store, { runId: run.run_id }) : [];
      const planSteps = [
        ...pendingIntrs.map((it, i) => ({ step: i + 1, actor: 'human', title: `待人类拍板 (${it.shortCode})`, action: 'approve_interrupt', detail: it.kind })),
        ...shadow.missingRequirements.map((m, i) => ({ step: pendingIntrs.length + i + 1, actor: m.kind === 'require_approval' || m.kind === 'bounded_loop' ? 'human' : 'ai', title: m.title, action: m.kind, detail: m.actionHint })),
        ...planRes.shortestPath.map((s, i) => ({ step: pendingIntrs.length + shadow.missingRequirements.length + i + 1, actor: 'ai', title: `执行步骤 ${s.nodeId}`, action: s.capabilityId || s.nodeId, detail: `产出事实: ${(s.emits || []).join(', ') || '无'}` })),
      ];
      const headlines = { allow: `放行：动作「${action}」符合当前所有生效规则`, warn: `带提醒放行：动作「${action}」触发了提示规则`, require_approval: `需人类拍板：动作「${action}」需要确认后才可继续`, deny: `已拦截：动作「${action}」未满足硬性约束` };
      return sendJson(res, 200, { verdict: shadow.verdict, headline: headlines[shadow.verdict] || headlines.allow, lane: effLane, ruleTrace: shadow.ruleTrace, impact: shadow.impact, planSteps, pushedDocs, pushedSkills, missingSkills: skillBundle.missing, nodeEvaluations, leaseSummary: { activeNodeIds: lease.activeNodeIds, sandboxMode: lease.sandboxMode, writableGlobs: lease.writableGlobs } });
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
      const assets = listExplicitAssets(store, { workspaceId }).map((a) => {
        if (a.kind !== 'skill' && a.kind !== 'doc') return a;
        const cp = a.metadata?.skillMdPath || a.target;
        return { ...a, diskAvailable: typeof a.metadata?.content === 'string' || Boolean(cp && fs.existsSync(cp)) };
      });
      return sendJson(res, 200, {
        assets, skills: ctx.listStudioSkills(),
        tools: registry.listCapabilities().map((c) => ({ id: c.id, version: c.version, effect: c.effect, emits: c.emits })),
        loops: ctx.listWorkflowFiles().map((w) => ({ id: w.id, source: w.source, hasOverride: Boolean(w.patch), upstreamChanged: w.upstreamChanged, spec: w.merged })),
      });
    }
    if (method === 'POST' && pathname === '/api/assets/import') {
      try {
        const workspaceId = body.workspaceId ?? null;
        const wsRoot = workspaceId ? normalizeRow(store.db.prepare('SELECT root_realpath FROM workspace_roots WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 1').get(workspaceId))?.root_realpath || null : null;
        const resolved = resolveImportAssets(body, wsRoot);
        if (resolved.items.length === 0) return sendJson(res, 400, { error: 'NO_ASSETS_FOUND', message: 'No skills or docs found in target directory' });
        const scope = body.scope || 'workspace';
        if (body.direct === true) {
          const proof = await verifyHumanAuthProof(body, { action: 'asset_import', targetId: resolved.batch ? String(body.path || body.target || 'batch') : resolved.items[0].title });
          if (!proof.ok) return sendJson(res, 403, { error: 'HUMAN_AUTH_REQUIRED', message: proof.error });
          const saved = [];
          const skillsRoot = path.resolve(pfHome, 'skills');
          for (const item of resolved.items) {
            const asset = registerExplicitAsset(store, { ...item, scope, workspaceId });
            if (item.kind === 'skill' && (body.copyToPfHome === true || scope === 'global') && item.metadata?.skillMdPath && fs.existsSync(item.metadata.skillMdPath)) {
              const sid = item.metadata.skillId;
              if (!isSafeId(sid)) throw makeErr('PF_E_INVALID_SKILL_ID', `Unsafe skillId: ${sid}`);
              const destDir = path.resolve(skillsRoot, sid);
              if (!destDir.startsWith(skillsRoot + path.sep)) throw makeErr('PF_E_PATH_TRAVERSAL', 'Destination escapes PF_HOME/skills');
              fs.mkdirSync(destDir, { recursive: true });
              fs.copyFileSync(item.metadata.skillMdPath, path.join(destDir, 'SKILL.md'));
            }
            saved.push(asset);
            publishEvent('asset', { action: 'imported', assetId: asset.assetId });
          }
          if (!resolved.batch && saved.length === 1) return sendJson(res, 200, { ok: true, mode: 'saved', asset: saved[0] });
          return sendJson(res, 200, { ok: true, mode: 'saved', count: saved.length, assets: saved, asset: saved[0] || null, skipped: resolved.skipped });
        }
        if (!resolved.batch && resolved.items.length === 1) {
          const single = resolved.items[0];
          const proposal = createDraftProposal(store, { kind: 'asset', scope, workspaceId, runId: body.runId ?? null, title: single.title, description: single.description, payload: single, sourceQuote: String(body.sourceQuote || `显式导入 ${single.kind}: ${single.target}`) });
          publishEvent('proposal', { action: 'created', proposalId: proposal.proposalId });
          return sendJson(res, 200, { ok: true, mode: 'draft', proposal });
        }
        const proposal = createDraftProposal(store, {
          kind: 'team_config', scope, workspaceId, runId: body.runId ?? null,
          title: `批量导入资产 (${resolved.items.length})`,
          description: resolved.items.map((x) => `${x.kind}:${x.metadata?.skillId || x.title}`).join(', ').slice(0, 240),
          payload: { assets: resolved.items.map((it) => ({ ...it, scope })) },
          sourceQuote: String(body.sourceQuote || `批量导入目录: ${body.path || body.target || ''}`),
        });
        publishEvent('proposal', { action: 'created', proposalId: proposal.proposalId });
        return sendJson(res, 200, { ok: true, mode: 'draft', count: resolved.items.length, proposal, items: resolved.items, skipped: resolved.skipped });
      } catch (err) { return sendJson(res, 400, { error: err?.code || 'ASSET_IMPORT_FAILED', message: err.message }); }
    }
    if (method === 'POST' && parts.length === 4 && parts[1] === 'workspaces' && parts[3] === 'preflight') {
      const pre = runWorkspacePreflight({ store, pfHome, defaultsDir: ctx.defaultsDir, registry, workspaceId: parts[2], body, hardwareStatus: probeHardwareAuthStatus(pfHome) });
      return sendJson(res, pre.status, pre.body);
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
        return { seq: Number(row.seq), runId: row.run_id, kind: row.kind, payload: parseJson(row.payload_json, {}), eventHash: row.event_hash, createdAt: row.created_at };
      }) : [];
      const artifacts = facts.flatMap((f) => (Array.isArray(f.artifacts) ? f.artifacts : []).map((a) => ({ factId: f.factId, factType: f.type, ref: a })));
      const deadEnds = targetRun ? parseJson(targetRun.dead_ends_json, []) : [];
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
        return { seq: Number(row.seq), kind: row.kind, payload: parseJson(row.payload_json, {}), createdAt: row.created_at };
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
    if (method === 'POST' && pathname === '/api/guard/probe') {
      const wsId = body.workspaceId || null;
      const ws = normalizeRow(wsId
        ? store.db.prepare('SELECT w.workspace_id, r.root_realpath FROM workspaces w LEFT JOIN workspace_roots r ON r.workspace_id = w.workspace_id WHERE w.workspace_id = ?').get(wsId)
        : store.db.prepare('SELECT w.workspace_id, r.root_realpath FROM workspaces w LEFT JOIN workspace_roots r ON r.workspace_id = w.workspace_id ORDER BY w.updated_at DESC LIMIT 1').get());
      if (!ws?.root_realpath) return sendJson(res, 404, { error: 'WORKSPACE_NOT_FOUND', message: 'No attached workspace to probe' });
      const resProbe = await runGuardEvent('pre-tool', { cwd: ws.root_realpath }, { pfHome, probe: true });
      const activeRun = normalizeRow(store.db.prepare("SELECT * FROM runs WHERE workspace_id = ? AND status IN ('active', 'awaiting_human') ORDER BY updated_at DESC LIMIT 1").get(ws.workspace_id));
      return sendJson(res, 200, {
        ok: resProbe.code === 'PF_PROBE_BLOCK_OK' && resProbe.exitCode === 2, exitCode: resProbe.exitCode, code: resProbe.code,
        postHookOnline: activeRun ? derivePostHookOnline(activeRun) : Boolean(resProbe.gate?.attached && resProbe.code === 'PF_PROBE_BLOCK_OK'),
        enforcementGrade: activeRun ? deriveEnforcementGrade(activeRun) : 'hook_guard', workspaceId: ws.workspace_id,
      });
    }
    if (method === 'GET' && parts.length === 4 && parts[1] === 'workspaces' && parts[3] === 'export') {
      const ws = normalizeRow(store.db.prepare('SELECT root_realpath FROM workspace_roots WHERE workspace_id = ? LIMIT 1').get(parts[2]));
      if (!ws?.root_realpath) return sendJson(res, 404, { error: 'WORKSPACE_NOT_FOUND' });
      return sendJson(res, 200, exportWorkspaceConfig(store, ws.root_realpath, { pfHome }));
    }
    if (method === 'POST' && pathname === '/api/runs/start') {
      let wsPath = typeof body.workspacePath === 'string' ? body.workspacePath.trim() : '';
      if (!wsPath && body.workspaceId) {
        const ws = normalizeRow(store.db.prepare('SELECT root_realpath FROM workspace_roots WHERE workspace_id = ? LIMIT 1').get(body.workspaceId));
        if (!ws?.root_realpath) return sendJson(res, 404, { error: 'WORKSPACE_NOT_FOUND', message: `Workspace not found: ${body.workspaceId}` });
        wsPath = ws.root_realpath;
      }
      const started = findOrCreateRun(store, {
        workspacePath: wsPath || undefined, workflowId: body.workflowId || undefined, lane: body.lane || undefined,
        role: body.role || 'coordinator', sessionKey: body.sessionKey || undefined, forceNewRun: body.forceNewRun !== false,
      }, {}, { pfHome, defaultsDir, registry });
      if (started.error) return sendJson(res, 400, { error: started.error[0], message: started.error[1] });
      publishEvent('run', { runId: started.run.run_id, status: started.run.status });
      return sendJson(res, 200, { ok: true, runId: started.run.run_id, run: started.run });
    }
    if (method === 'POST' && parts.length === 4 && parts[1] === 'runs' && parts[3] === 'promote') {
      try {
        const rpc = createBrokerRpcHandlers({ store, pfHome, defaultsDir, registry });
        const promoted = await rpc['run/promote']({ runId: parts[2], isolationMode: body.isolationMode, workflowId: body.workflowId, _trustedChannel: true });
        publishEvent('run', { runId: promoted.runId, status: 'active', promotedFrom: parts[2] });
        return sendJson(res, 200, { ok: true, ...promoted });
      } catch (err) { return sendJson(res, 400, { error: err?.code || 'PROMOTE_FAILED', message: err.message }); }
    }
    if (method === 'GET' && pathname === '/api/authorities') {
      const wsId = urlObj.searchParams.get('workspaceId'), runId = urlObj.searchParams.get('runId');
      const cols = 'authority_id, kind, workspace_id, run_id, scope_json, issued_by, consumed_at, expires_at, created_at';
      const nowIso = new Date().toISOString();
      const rows = (wsId
        ? store.db.prepare(`SELECT ${cols} FROM authorities WHERE workspace_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC`).all(wsId, nowIso)
        : runId
          ? store.db.prepare(`SELECT ${cols} FROM authorities WHERE run_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC`).all(runId, nowIso)
          : store.db.prepare(`SELECT ${cols} FROM authorities WHERE revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC`).all(nowIso)
      ).map(normalizeRow).map((a) => ({ ...a, authorityId: a.authority_id, scope: parseJson(a.scope_json, {}) }));
      return sendJson(res, 200, { authorities: rows });
    }
    if (method === 'POST' && parts.length === 4 && parts[1] === 'authorities' && parts[3] === 'revoke') {
      const authId = parts[2];
      const existing = normalizeRow(store.db.prepare('SELECT * FROM authorities WHERE authority_id = ?').get(authId));
      if (!existing) return sendJson(res, 404, { error: 'AUTHORITY_NOT_FOUND' });
      const now = new Date().toISOString();
      const info = withImmediateTx(store, () => {
        const resUpd = store.db.prepare('UPDATE authorities SET revoked_at = ? WHERE authority_id = ? AND revoked_at IS NULL').run(now, authId);
        if (existing.run_id) appendRunEvent(store, existing.run_id, 'authority_revoked', { authorityId: authId, kind: existing.kind });
        return resUpd;
      });
      publishEvent('authority', { authorityId: authId, revoked: true });
      return sendJson(res, 200, { ok: true, authorityId: authId, revoked: Number(info.changes) > 0 });
    }
    return handleOverridesApi({ method, pathname, urlObj, parts, body, res });
  };
}