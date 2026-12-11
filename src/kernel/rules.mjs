// 7-Primitive Zero-Regex Plain-Language Deterministic Rule Engine,
// Monotonic Safety Union (Global U Team-Shared U Workspace-Local U Run),
// Explicit Asset Registry, Draft Proposals, and Shadow Dry-Run Evaluator.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assertSafeSlotCmd, isPlainObj, isSafeId, makeErr, parseJson, sha256Hex, toPosix } from './primitives.mjs';
import { canonicalJson, normalizeRow, updateWorkspaceConfig, withImmediateTx } from './store.mjs';
import { validateAndSortGraph } from './graph.mjs';

export { assertSafeSlotCmd };

export const RULE_KINDS = Object.freeze(['require_read', 'require_check', 'require_skill', 'forbid_target', 'require_approval', 'warn_only', 'bounded_loop']);
export const RULE_OUTCOMES = Object.freeze(['deny', 'warn', 'require_approval']);
export const RULE_SCOPES = Object.freeze(['global', 'workspace', 'run']);
export const RULE_PHASES = Object.freeze(['any', 'before_edit', 'before_verify', 'before_land', 'on_stop']);
export const ASSET_KINDS = Object.freeze(['skill', 'mcp', 'script', 'doc']);
export const PROPOSAL_KINDS = Object.freeze(['rule', 'asset', 'team_config']);
export const PROPOSAL_ACTIONS = Object.freeze(['insert_before', 'escalate_risk', 'split_run', 'waiver', 'propose_registration', 'abort_run']);

const KIND_SET = new Set(RULE_KINDS);
const OUTCOME_SET = new Set(RULE_OUTCOMES);
const SCOPE_SET = new Set(RULE_SCOPES);
const PHASE_SET = new Set(RULE_PHASES);
const ASSET_SET = new Set(ASSET_KINDS);
const PROPOSAL_SET = new Set(PROPOSAL_KINDS);
const VERDICT_RANK = Object.freeze({ allow: 0, warn: 1, require_approval: 2, deny: 3 });
const SCOPE_RANK = Object.freeze({ global: 0, team: 1, workspace: 2, run: 3 });

export function matchesTargetPattern(targetValue, pattern) {
  const pat = toPosix(String(pattern ?? '').trim());
  const val = toPosix(String(targetValue ?? '').trim());
  if (!pat) return false;
  if (pat === '*' || pat === '**' || pat === '**/*') return true;
  if (!val) return false;
  let cleanVal = val; while (cleanVal.startsWith('./')) cleanVal = cleanVal.slice(2);
  let cleanPat = pat; while (cleanPat.startsWith('./')) cleanPat = cleanPat.slice(2);
  if (cleanVal === cleanPat || cleanVal.toLowerCase() === cleanPat.toLowerCase()) return true;
  if (path.posix.matchesGlob(cleanVal, cleanPat) || (cleanPat.endsWith('/') && cleanVal.startsWith(cleanPat))) return true;
  return !cleanPat.includes('*') && !cleanPat.includes('?') && cleanVal.startsWith(`${cleanPat}/`);
}

function hydrateRule(row) {
  if (!row) return null;
  return {
    id: row.rule_id, ruleId: row.rule_id, scope: row.scope, workspaceId: row.workspace_id ?? null, runId: row.run_id ?? null,
    kind: row.kind, title: row.title, description: row.description ?? '', target: row.target ?? '*', requirement: row.requirement ?? '',
    outcome: row.outcome, phase: row.phase ?? null, sourceQuote: row.source_quote ?? '', enabled: Number(row.enabled) === 1, origin: row.origin ?? 'local', createdAt: row.created_at,
  };
}

function hydrateAsset(row) {
  if (!row) return null;
  let metadata = {};
  try { metadata = JSON.parse(row.metadata_json || '{}') || {}; } catch {}
  return {
    id: row.asset_id, assetId: row.asset_id, kind: row.kind, scope: row.scope, workspaceId: row.workspace_id ?? null,
    title: row.title, description: row.description ?? '', target: row.target, metadata, createdAt: row.created_at,
  };
}

function hydrateProposal(row) {
  if (!row) return null;
  let payload = {};
  try { payload = JSON.parse(row.payload_json || '{}') || {}; } catch {}
  return {
    id: row.proposal_id, proposalId: row.proposal_id, kind: row.kind, scope: row.scope, workspaceId: row.workspace_id ?? null,
    runId: row.run_id ?? null, title: row.title, description: row.description ?? '', payload, sourceQuote: row.source_quote ?? '',
    status: row.status, createdAt: row.created_at, resolvedAt: row.resolved_at ?? null,
  };
}

export function createRule(store, input) {
  if (!isPlainObj(input)) throw makeErr('PF_E_INVALID_RULE', 'Rule input must be an object');
  const kind = String(input.kind ?? '').trim();
  const scope = String(input.scope ?? 'workspace').trim();
  const defOut = kind === 'warn_only' ? 'warn' : (kind === 'require_approval' || kind === 'bounded_loop' ? 'require_approval' : 'deny');
  const outcome = String(input.outcome ?? defOut).trim();
  const rawPhase = input.phase === undefined || input.phase === null || input.phase === '' ? null : String(input.phase).trim();
  const title = String(input.title ?? '').trim();
  if (!KIND_SET.has(kind)) throw makeErr('PF_E_INVALID_RULE', `Unsupported rule kind: ${kind}`);
  if (!SCOPE_SET.has(scope)) throw makeErr('PF_E_INVALID_RULE', `Unsupported rule scope: ${scope}`);
  if (!OUTCOME_SET.has(outcome)) throw makeErr('PF_E_INVALID_RULE', `Unsupported rule outcome: ${outcome}`);
  if (rawPhase !== null && !PHASE_SET.has(rawPhase)) throw makeErr('PF_E_INVALID_RULE', `Unsupported rule phase: ${rawPhase}`);
  if (!title) throw makeErr('PF_E_INVALID_RULE', 'Rule title is required');
  const effOutcome = kind === 'forbid_target' ? 'deny' : (kind === 'warn_only' ? 'warn' : outcome);
  const ruleId = typeof input.ruleId === 'string' && input.ruleId.trim() ? input.ruleId.trim() : `rule_${crypto.randomBytes(8).toString('hex')}`;
  const createdAt = new Date().toISOString();
  const workspaceId = scope === 'global' ? null : (input.workspaceId ?? null);
  const runId = scope === 'run' ? (input.runId ?? null) : null;
  const target = String(input.target ?? input.matchTarget ?? '*');
  withImmediateTx(store, () => {
    store.db.prepare('INSERT INTO rules(rule_id, scope, workspace_id, run_id, kind, title, description, target, requirement, outcome, phase, source_quote, enabled, origin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(ruleId, scope, workspaceId, runId, kind, title, String(input.description ?? ''), target, String(input.requirement ?? ''), effOutcome, rawPhase, String(input.sourceQuote ?? ''), input.enabled === false ? 0 : 1, input.origin === 'team' ? 'team' : 'local', createdAt);
  });
  return hydrateRule(normalizeRow(store.db.prepare('SELECT * FROM rules WHERE rule_id = ?').get(ruleId)));
}

export function listRules(store, filter = {}) {
  return store.db.prepare('SELECT * FROM rules ORDER BY created_at ASC').all().map((r) => hydrateRule(normalizeRow(r))).filter((r) => {
    if (!r) return false;
    if (filter.enabledOnly && !r.enabled) return false;
    if (filter.scope && r.scope !== filter.scope) return false;
    if (filter.workspaceId && ((r.scope === 'workspace' && r.workspaceId !== filter.workspaceId) || (r.scope === 'run' && r.workspaceId && r.workspaceId !== filter.workspaceId))) return false;
    if (filter.runId && r.scope === 'run' && r.runId !== filter.runId) return false;
    return true;
  });
}

export const getRule = (store, ruleId) => hydrateRule(normalizeRow(store.db.prepare('SELECT * FROM rules WHERE rule_id = ?').get(ruleId)));

export function updateRule(store, ruleId, patch = {}) {
  const cur = getRule(store, ruleId);
  if (!cur) throw makeErr('PF_E_RULE_NOT_FOUND', `Rule not found: ${ruleId}`);
  let nextOut = patch.outcome !== undefined ? String(patch.outcome) : cur.outcome;
  if (!OUTCOME_SET.has(nextOut)) throw makeErr('PF_E_INVALID_RULE', `Unsupported rule outcome: ${nextOut}`);
  const nextPhase = patch.phase !== undefined ? (patch.phase === null || patch.phase === '' ? null : String(patch.phase).trim()) : cur.phase;
  if (nextPhase !== null && !PHASE_SET.has(nextPhase)) throw makeErr('PF_E_INVALID_RULE', `Unsupported rule phase: ${nextPhase}`);
  if (cur.kind === 'forbid_target') nextOut = 'deny';
  const nextTarget = patch.target !== undefined ? String(patch.target) : (patch.matchTarget !== undefined ? String(patch.matchTarget) : cur.target);
  withImmediateTx(store, () => {
    store.db.prepare('UPDATE rules SET title = ?, description = ?, target = ?, requirement = ?, outcome = ?, phase = ?, source_quote = ?, enabled = ? WHERE rule_id = ?')
      .run(typeof patch.title === 'string' && patch.title.trim() ? patch.title.trim() : cur.title, patch.description !== undefined ? String(patch.description) : cur.description, nextTarget, patch.requirement !== undefined ? String(patch.requirement) : cur.requirement, nextOut, nextPhase, patch.sourceQuote !== undefined ? String(patch.sourceQuote) : cur.sourceQuote, patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : (cur.enabled ? 1 : 0), ruleId);
  });
  return getRule(store, ruleId);
}

export const deleteRule = (store, ruleId) => withImmediateTx(store, () => Number(store.db.prepare('DELETE FROM rules WHERE rule_id = ?').run(ruleId).changes) > 0);

// Monotonic safety union: Global U Approved-Team-Shared U Workspace-Local U Run.
export function resolveEffectiveRules(store, { workspaceId = null, runId = null, frozenSnapshot = null } = {}) {
  const basePool = frozenSnapshot != null && Array.isArray(frozenSnapshot.rules)
    ? frozenSnapshot.rules.filter((r) => r && r.enabled !== false)
    : (store?.db ? listRules(store, { workspaceId, runId, enabledOnly: true }) : []);
  const derivedPool = Array.isArray(frozenSnapshot?.derivedRules)
    ? frozenSnapshot.derivedRules.filter((r) => r && r.enabled !== false)
    : [];
  const pool = [...basePool, ...derivedPool];
  const rankOf = (r) => (r.scope === 'global' ? SCOPE_RANK.global : r.scope === 'workspace' && r.origin === 'team' ? SCOPE_RANK.team : r.scope === 'workspace' ? SCOPE_RANK.workspace : SCOPE_RANK.run);
  const byKey = new Map();
  for (const r of [...pool].sort((a, b) => rankOf(a) - rankOf(b))) {
    const key = `${r.kind}::${toPosix(r.target).toLowerCase()}::${String(r.requirement).toLowerCase()}`;
    const prev = byKey.get(key);
    if (!prev) { byKey.set(key, r); continue; }
    const prevHard = prev.outcome === 'deny' || prev.kind === 'forbid_target';
    const nextRank = VERDICT_RANK[r.outcome] ?? 0;
    const prevRank = VERDICT_RANK[prev.outcome] ?? 0;
    if (prevHard && nextRank < prevRank) continue;
    if (nextRank >= prevRank) byKey.set(key, r);
  }
  return [...byKey.values()];
}

export function registerExplicitAsset(store, input) {
  if (!isPlainObj(input)) throw makeErr('PF_E_INVALID_ASSET', 'Asset input must be an object');
  const kind = String(input.kind ?? '').trim();
  const scope = String(input.scope ?? 'workspace').trim();
  const title = String(input.title ?? '').trim();
  const target = String(input.target ?? '').trim();
  if (!ASSET_SET.has(kind) || !SCOPE_SET.has(scope) || !title || !target) throw makeErr('PF_E_INVALID_ASSET', 'Invalid asset kind, scope, title, or target');
  const wsKey = scope === 'global' ? '' : String(input.workspaceId ?? '');
  const idHint = (isPlainObj(input.metadata) && (input.metadata.skillId || input.metadata.docPath)) || `${target}::${title}`;
  const assetId = typeof input.assetId === 'string' && input.assetId.trim()
    ? input.assetId.trim()
    : `ast_${sha256Hex(`${kind}:${scope}:${wsKey}:${idHint}`).slice(0, 16)}`;
  withImmediateTx(store, () => {
    store.db.prepare('INSERT OR REPLACE INTO explicit_assets(asset_id, kind, scope, workspace_id, title, description, target, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(assetId, kind, scope, scope === 'global' ? null : (input.workspaceId ?? null), title, String(input.description ?? ''), target, canonicalJson(isPlainObj(input.metadata) ? input.metadata : {}), new Date().toISOString());
  });
  return hydrateAsset(normalizeRow(store.db.prepare('SELECT * FROM explicit_assets WHERE asset_id = ?').get(assetId)));
}

export function listExplicitAssets(store, filter = {}) {
  return store.db.prepare('SELECT * FROM explicit_assets ORDER BY created_at DESC').all().map((r) => hydrateAsset(normalizeRow(r))).filter((a) => {
    if (!a) return false;
    if (filter.kind && a.kind !== filter.kind) return false;
    if (filter.workspaceId && a.scope !== 'global' && a.workspaceId !== filter.workspaceId) return false;
    return true;
  });
}

export const getExplicitAsset = (store, assetId) => hydrateAsset(normalizeRow(store.db.prepare('SELECT * FROM explicit_assets WHERE asset_id = ?').get(assetId)));
export const deleteExplicitAsset = (store, assetId) => withImmediateTx(store, () => Number(store.db.prepare('DELETE FROM explicit_assets WHERE asset_id = ?').run(assetId).changes) > 0);

export function createDraftProposal(store, input) {
  if (!isPlainObj(input)) throw makeErr('PF_E_INVALID_PROPOSAL', 'Proposal input must be an object');
  const kind = String(input.kind ?? 'rule').trim();
  const scope = String(input.scope ?? 'workspace').trim();
  const title = String(input.title ?? '').trim();
  if (!PROPOSAL_SET.has(kind) || !SCOPE_SET.has(scope) || !title) throw makeErr('PF_E_INVALID_PROPOSAL', 'Invalid proposal kind, scope, or title');
  const proposalId = `prop_${crypto.randomBytes(8).toString('hex')}`;
  withImmediateTx(store, () => {
    store.db.prepare("INSERT INTO draft_proposals(proposal_id, kind, scope, workspace_id, run_id, title, description, payload_json, source_quote, status, created_at, resolved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, NULL)")
      .run(proposalId, kind, scope, input.workspaceId ?? null, input.runId ?? null, title, String(input.description ?? ''), canonicalJson(isPlainObj(input.payload) ? input.payload : {}), String(input.sourceQuote ?? ''), new Date().toISOString());
  });
  return hydrateProposal(normalizeRow(store.db.prepare('SELECT * FROM draft_proposals WHERE proposal_id = ?').get(proposalId)));
}

export function listDraftProposals(store, filter = {}) {
  return store.db.prepare('SELECT * FROM draft_proposals ORDER BY created_at DESC').all().map((r) => hydrateProposal(normalizeRow(r))).filter((p) => {
    if (!p) return false;
    if (filter.status && p.status !== filter.status) return false;
    if (filter.workspaceId && p.workspaceId && p.workspaceId !== filter.workspaceId) return false;
    return true;
  });
}

function persistCustomWorkflow(pfHome, customWf, fallbackId) {
  if (!pfHome || !isPlainObj(customWf) || !isPlainObj(customWf.nodes)) return;
  const wfId = String(customWf.id || fallbackId || 'imported').replaceAll('..', '').replaceAll('/', '').replaceAll('\\', '');
  if (!wfId) return;
  const wfDir = path.join(pfHome, 'workflows');
  fs.mkdirSync(wfDir, { recursive: true });
  fs.writeFileSync(path.join(wfDir, `${wfId}.loop.json`), JSON.stringify({ ...customWf, id: wfId }, null, 2) + '\n', 'utf8');
}

function normalizeProposalAsset(a, store, workspaceId) {
  if (!a || a.kind !== 'skill') return a;
  const rawTarget = String(a.target ?? '').trim();
  if (!rawTarget) return a;
  let absTarget = path.isAbsolute(rawTarget) ? rawTarget : null;
  if (!absTarget && workspaceId && store?.db) {
    const rootRow = normalizeRow(store.db.prepare('SELECT root_realpath FROM workspace_roots WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 1').get(workspaceId));
    if (rootRow?.root_realpath) absTarget = path.resolve(rootRow.root_realpath, rawTarget);
  }
  if (!absTarget) absTarget = path.resolve(rawTarget);
  if (!fs.existsSync(absTarget)) return a;
  let mdPath = null;
  try {
    const st = fs.statSync(absTarget);
    if (st.isDirectory()) { const cand = path.join(absTarget, 'SKILL.md'); if (fs.existsSync(cand) && fs.statSync(cand).isFile()) mdPath = cand; }
    else if (st.isFile() && path.basename(absTarget) === 'SKILL.md') mdPath = absTarget;
  } catch { return a; }
  if (!mdPath) return a;
  const meta = isPlainObj(a.metadata) ? { ...a.metadata } : {};
  const skillId = String(meta.skillId || a.skillId || path.basename(path.dirname(mdPath)) || a.title || '').trim();
  if (!isSafeId(skillId)) throw makeErr('PF_E_INVALID_SKILL_ID', `Unsafe or empty skillId: ${skillId}`);
  const buf = fs.readFileSync(mdPath);
  return { ...a, target: absTarget, metadata: { ...meta, skillId, skillMdPath: mdPath, sha256: sha256Hex(buf), bytes: buf.byteLength } };
}

export function approveDraftProposal(store, proposalId, opts = {}) {
  let pendingWorkflow = null, fallbackWfId = null;
  const res = withImmediateTx(store, () => {
    const prop = hydrateProposal(normalizeRow(store.db.prepare('SELECT * FROM draft_proposals WHERE proposal_id = ?').get(proposalId)));
    if (!prop) throw makeErr('PF_E_PROPOSAL_NOT_FOUND', `Proposal not found: ${proposalId}`);
    if (prop.status !== 'draft') throw makeErr('PF_E_PROPOSAL_RESOLVED', `Proposal ${proposalId} is already ${prop.status}`);
    const scope = SCOPE_SET.has(opts.scope) ? opts.scope : prop.scope;
    const workspaceId = opts.workspaceId !== undefined ? opts.workspaceId : prop.workspaceId;
    const runId = opts.runId !== undefined ? opts.runId : prop.runId;
    const createdRules = [], createdAssets = [];
    if (prop.kind === 'rule') {
      createdRules.push(createRule(store, { ...prop.payload, title: prop.payload.title || prop.title, description: prop.payload.description ?? prop.description, sourceQuote: prop.payload.sourceQuote || prop.sourceQuote, scope, workspaceId, runId }));
    } else if (prop.kind === 'asset') {
      createdAssets.push(registerExplicitAsset(store, normalizeProposalAsset({ ...prop.payload, title: prop.payload.title || prop.title, description: prop.payload.description ?? prop.description, scope, workspaceId }, store, workspaceId)));
    } else if (prop.kind === 'team_config') {
      if (prop.payload.workflow !== undefined && prop.payload.workflow !== null) {
        validateAndSortGraph(prop.payload.workflow);
        pendingWorkflow = prop.payload.workflow;
        fallbackWfId = prop.payload.workspace?.workflowId ?? null;
      }
      for (const r of Array.isArray(prop.payload.rules) ? prop.payload.rules : []) createdRules.push(createRule(store, { ...r, scope: 'workspace', workspaceId, origin: 'team' }));
      for (const a of Array.isArray(prop.payload.assets) ? prop.payload.assets : []) createdAssets.push(registerExplicitAsset(store, normalizeProposalAsset({ ...a, scope: a.scope || scope, workspaceId }, store, workspaceId)));
      const wsCfgIn = prop.payload.workspace;
      if (workspaceId && isPlainObj(wsCfgIn)) {
        const hasLane = wsCfgIn.defaultLane === 'draft' || wsCfgIn.defaultLane === 'integrate';
        if (hasLane || wsCfgIn.workflowId || isPlainObj(wsCfgIn.slots)) {
          updateWorkspaceConfig(store, workspaceId, ({ ws, config }) => {
            if (typeof wsCfgIn.workflowId === 'string' && wsCfgIn.workflowId.trim()) config.workflowId = wsCfgIn.workflowId.trim();
            if (isPlainObj(wsCfgIn.slots)) {
              for (const v of Object.values(wsCfgIn.slots)) if (v) assertSafeSlotCmd(v);
              config.slots = { ...(isPlainObj(config.slots) ? config.slots : {}), ...wsCfgIn.slots };
            }
            return { defaultLane: hasLane ? wsCfgIn.defaultLane : ws.default_lane, config };
          });
        }
      }
    }
    store.db.prepare("UPDATE draft_proposals SET status = 'approved', scope = ?, resolved_at = ? WHERE proposal_id = ?").run(scope, new Date().toISOString(), proposalId);
    return { proposal: hydrateProposal(normalizeRow(store.db.prepare('SELECT * FROM draft_proposals WHERE proposal_id = ?').get(proposalId))), createdRules, createdAssets };
  });
  if (pendingWorkflow) persistCustomWorkflow(store.pfHome, pendingWorkflow, fallbackWfId);
  return res;
}

export function discardDraftProposal(store, proposalId) {
  return withImmediateTx(store, () => {
    const row = normalizeRow(store.db.prepare('SELECT * FROM draft_proposals WHERE proposal_id = ?').get(proposalId));
    if (!row) throw makeErr('PF_E_PROPOSAL_NOT_FOUND', `Proposal not found: ${proposalId}`);
    if (row.status !== 'draft') throw makeErr('PF_E_PROPOSAL_RESOLVED', `Proposal ${proposalId} is already ${row.status}`);
    store.db.prepare("UPDATE draft_proposals SET status = 'discarded', resolved_at = ? WHERE proposal_id = ?").run(new Date().toISOString(), proposalId);
    return hydrateProposal(normalizeRow(store.db.prepare('SELECT * FROM draft_proposals WHERE proposal_id = ?').get(proposalId)));
  });
}

function parseIntThreshold(raw, fallback) {
  const s = String(raw ?? '').trim();
  const idx = s.indexOf('=');
  const n = Number.parseInt(idx !== -1 ? s.slice(idx + 1).trim() : s, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function defaultPhaseForRuleKind(kind) {
  if (kind === 'require_read' || kind === 'require_skill') return 'before_edit';
  if (kind === 'require_check') return 'before_land';
  return 'any';
}

function ruleMatchesPhase(rule, callerPhase) {
  if (!callerPhase) return true;
  const eff = rule.phase || defaultPhaseForRuleKind(rule.kind);
  if (eff === 'any') return true;
  if (callerPhase === 'on_stop') return eff === 'on_stop' || eff === 'before_land';
  return eff === callerPhase;
}

function hasReadEvidence(facts, reqDoc) {
  const rawReq = String(reqDoc ?? '').trim();
  const fullRequired = rawReq.endsWith('#full');
  const clean = toPosix(fullRequired ? rawReq.slice(0, -5) : rawReq).trim();
  if (!clean) return true;
  return facts.some((f) => {
    if (!f || f.verdict !== 'verified') return false;
    if (fullRequired && f.payload?.fullRead !== true) return false;
    const raw = typeof f.type === 'string' && f.type.startsWith('doc.read:') ? (f.subject || f.type.slice(9).split('@')[0])
      : (f.type === 'observed:read' && typeof f.subject === 'string' ? (f.subject.startsWith('read:') ? f.subject.slice(5).split('@')[0] : f.subject) : '');
    const doc = toPosix(raw);
    return doc === clean || doc.endsWith(`/${clean}`);
  });
}

const CHECK_PRODUCERS = new Set(['kernel-exec', 'kernel-static', 'merkle-rollup', 'human-signed']);
export function computeRuleGuarantee(rule) {
  const kind = rule?.kind;
  if (kind === 'require_check') return 'kernel-exec';
  if (kind === 'require_approval') return 'human-signed';
  if (kind === 'bounded_loop') return 'kernel-static';
  if (kind === 'require_read' || kind === 'require_skill') return 'kernel-delivered';
  if (kind === 'forbid_target') {
    const t = String(rule?.target ?? '');
    return (t.includes('/') || t.includes('.') || t.includes('*')) ? 'kernel-static' : 'host-observed';
  }
  return 'advisory';
}
export function computeWorkflowGuarantee(spec) {
  const rank = { advisory: 0, 'host-observed': 1, 'kernel-delivered': 2, 'kernel-static': 3, 'kernel-exec': 4, 'merkle-rollup': 4, 'human-signed': 5 };
  let weakestKind = 'kernel-exec';
  const byNode = {};
  for (const [id, n] of Object.entries(spec?.nodes || {})) {
    if (!n) continue;
    let w = n.sandboxMode === 'read-only' || n.sandboxMode === 'external-oneway' || n.capabilityId ? 'kernel-exec' : 'host-observed';
    for (const req of Array.isArray(n.requiredFacts) ? n.requiredFacts : []) {
      const k = req?.minKind || (req?.tier === 'host-observed' ? 'host-observed' : 'kernel-delivered');
      if ((rank[k] ?? 0) < (rank[w] ?? 4)) w = k;
    }
    byNode[id] = w;
    if ((rank[w] ?? 0) < (rank[weakestKind] ?? 4)) weakestKind = w;
  }
  return { weakestKind, byNode };
}

function checkFactMatchesReq(f, clean) {
  if (clean.startsWith('slot:')) {
    const slotName = clean.slice(5).trim();
    return Boolean(f.payload?.slot ? f.payload.slot === slotName : slotName === 'test' && (f.type === 'pf.verify.code_ok' || f.type === 'pf.verify.run'));
  }
  return f.type === clean || f.subject === clean || f.payload?.command === clean || f.payload?.check === clean || f.payload?.script === clean;
}

function isFreshCheckFact(f, clean, currentEpoch, lastHostWriteAt, lastCheckAt) {
  if (currentEpoch && f.proof?.kind !== 'human-signed') {
    if (currentEpoch.lane && f.epoch?.lane && f.epoch.lane !== currentEpoch.lane) return false;
    if (currentEpoch.policyDigest && f.epoch?.policyDigest && f.epoch.policyDigest !== currentEpoch.policyDigest) return false;
    if (currentEpoch.baseRefOid && f.epoch?.baseRefOid && f.epoch.baseRefOid !== currentEpoch.baseRefOid) return false;
    if (Number(f.epoch?.rewindEpoch ?? 0) < Number(currentEpoch.rewindEpoch ?? 0)) return false;
    if (isPlainObj(currentEpoch.scopeDigests) && Object.keys(currentEpoch.scopeDigests).length > 0) {
      if (!isPlainObj(f.epoch?.scopeDigests) || canonicalJson(f.epoch.scopeDigests) !== canonicalJson(currentEpoch.scopeDigests)) return false;
    }
  }
  if (lastHostWriteAt) {
    const writeTs = Date.parse(String(lastHostWriteAt)) || 0;
    const factTs = Date.parse(String(f.createdAt || f.created_at || '')) || 0;
    const stampedTs = Math.max(Date.parse(String(lastCheckAt?.[clean] || '')) || 0, Date.parse(String(lastCheckAt?.[f.type] || '')) || 0);
    if (writeTs > 0 && Math.max(factTs, stampedTs) < writeTs) return false;
  }
  return true;
}

function evalCheckEvidence(facts, reqCheck, currentEpoch = null, lastHostWriteAt = null, lastCheckAt = null) {
  const clean = String(reqCheck ?? '').trim();
  if (!clean) return { ok: true, stale: false };
  let hadPriorCheck = false;
  for (const f of facts) {
    if (!f || f.verdict !== 'verified') continue;
    let proof = isPlainObj(f.proof) ? f.proof : null;
    if (!proof && typeof f.proof_json === 'string') { try { proof = JSON.parse(f.proof_json); } catch { proof = null; } }
    if (!proof || !CHECK_PRODUCERS.has(proof.kind)) continue;
    if (!checkFactMatchesReq(f, clean)) continue;
    hadPriorCheck = true;
    if (isFreshCheckFact(f, clean, currentEpoch, lastHostWriteAt, lastCheckAt)) return { ok: true, stale: false };
  }
  return { ok: false, stale: hadPriorCheck };
}

function hasSkillEvidence(facts, activeSkills, reqSkill) {
  const rawIn = String(reqSkill ?? '').trim();
  const fullRequired = rawIn.endsWith('#full');
  const raw = (fullRequired ? rawIn.slice(0, -5) : rawIn).trim();
  if (!raw) return true;
  const at = raw.indexOf('@');
  const reqId = (at === -1 ? raw : raw.slice(0, at)).trim();
  const reqSha = at === -1 ? '' : raw.slice(at + 1).trim().toLowerCase();
  const matchSha = (sha) => Boolean(sha) && (sha === reqSha || (reqSha.length >= 8 && sha.startsWith(reqSha)));
  if (!fullRequired) {
    for (const s of Array.isArray(activeSkills) ? activeSkills : []) {
      const sv = String(s ?? '').trim();
      if (!sv) continue;
      const sat = sv.indexOf('@');
      const sId = (sat === -1 ? sv : sv.slice(0, sat)).trim();
      const sSha = sat === -1 ? '' : sv.slice(sat + 1).trim().toLowerCase();
      if (reqSha ? (reqId ? sId === reqId : true) && matchSha(sSha) : sId === reqId) return true;
    }
  }
  return facts.some((f) => {
    if (!f || f.verdict !== 'verified' || typeof f.type !== 'string' || !f.type.startsWith('skill.loaded:')) return false;
    if (fullRequired && f.payload?.fullRead !== true) return false;
    const rest = f.type.slice(13);
    const fat = rest.indexOf('@');
    const fId = (fat === -1 ? rest : rest.slice(0, fat)).trim() || String(f.subject || f.payload?.skillId || '').trim();
    const fSha = ((fat === -1 ? '' : rest.slice(fat + 1)) || f.payload?.sha256 || '').trim().toLowerCase();
    if (reqId && fId !== reqId) return false;
    return reqSha ? matchSha(fSha) : true;
  });
}

export function evaluateRules({ store = null, workspaceId = null, runId = null, action = 'edit', targetPaths = [], facts = [], changedFilesCount = 0, retryCount = 0, activeSkills = [], enforcementGrade = 'mcp_advisory', frozenSnapshot = null, phase = null, currentEpoch = null, lastHostWriteAt = null, lastCheckAt = null } = {}) {
  const rules = resolveEffectiveRules(store, { workspaceId, runId, frozenSnapshot });
  const paths = Array.isArray(targetPaths) ? targetPaths.filter(Boolean).map(toPosix) : [];
  const factList = Array.isArray(facts) ? facts : [];
  const effLastWrite = lastHostWriteAt ?? frozenSnapshot?.lastHostWriteAt ?? null;
  const effLastCheck = lastCheckAt ?? frozenSnapshot?.lastCheckAt ?? null;

  let verdict = 'allow';
  const raise = (v) => { if ((VERDICT_RANK[v] ?? 0) > (VERDICT_RANK[verdict] ?? 0)) verdict = v; };
  const ruleTrace = [];
  const missingRequirements = [];
  const matchesAny = (pat) => matchesTargetPattern(action, pat) || paths.some((p) => matchesTargetPattern(p, pat)) || (paths.length === 0 && (pat === '*' || pat === '**/*'));

  for (const r of rules) {
    if (!ruleMatchesPhase(r, phase)) continue;
    let fired = false;
    let outcome = r.outcome;
    let message = '未命中或已满足';
    const hit = matchesAny(r.target);
    if (r.kind === 'forbid_target' && hit) {
      fired = true; outcome = 'deny'; message = `禁止触碰目标「${r.target}」`;
    } else if (r.kind === 'require_read' && hit && !hasReadEvidence(factList, r.requirement)) {
      fired = true; message = `尚未阅读必读文档「${r.requirement}」`;
      missingRequirements.push({ ruleId: r.ruleId, kind: r.kind, requirement: r.requirement, title: r.title, actionHint: `先阅读 ${r.requirement} 并取得 doc.read 凭证` });
    } else if (r.kind === 'require_check' && hit) {
      const chk = evalCheckEvidence(factList, r.requirement, currentEpoch, effLastWrite, effLastCheck);
      if (!chk.ok) {
        fired = true;
        message = chk.stale ? `代码修改后检查「${r.requirement}」已过期，需重跑` : `尚未通过必跑检查「${r.requirement}」`;
        missingRequirements.push({ ruleId: r.ruleId, kind: r.kind, requirement: r.requirement, title: r.title, stale: chk.stale, actionHint: `${chk.stale ? '代码改动后重跑' : '执行'}已登记检查 ${r.requirement}` });
      }
    } else if (r.kind === 'require_skill' && hit && (r.requirement || r.args?.skillId || r.skillId) && !hasSkillEvidence(factList, activeSkills, r.requirement || r.args?.skillId || r.skillId)) {
      const reqSkill = r.requirement || r.args?.skillId || r.skillId;
      fired = true; message = `尚未激活所需技能「${reqSkill}」`;
      missingRequirements.push({ ruleId: r.ruleId, kind: r.kind, requirement: reqSkill, title: r.title, actionHint: `激活技能 ${reqSkill}` });
    } else if (r.kind === 'require_approval') {
      const limit = parseIntThreshold(r.requirement, 0);
      const overFiles = limit > 0 && Number(changedFilesCount) > limit;
      if (hit && (limit === 0 || overFiles)) {
        fired = true; outcome = r.outcome === 'deny' ? 'deny' : 'require_approval';
        message = overFiles ? `改动文件数 (${changedFilesCount}) 超过阈值 (${limit})，需人类拍板` : `命中高危审批规则「${r.title}」，需人类拍板`;
        missingRequirements.push({ ruleId: r.ruleId, kind: r.kind, requirement: r.requirement || 'human_approval', title: r.title, actionHint: '经 pf_run 或 pf_propose(waiver) 提交审批并在工作台/pf approve 完成人类确认' });
      }
    } else if (r.kind === 'warn_only' && hit) {
      fired = true; outcome = 'warn'; message = r.description || `提示：命中注意规则「${r.title}」`;
    } else if (r.kind === 'bounded_loop') {
      const maxRetries = parseIntThreshold(r.requirement, 3);
      if (Number(retryCount) >= maxRetries) {
        fired = true; outcome = r.outcome === 'deny' ? 'deny' : 'require_approval';
        message = `重试次数 (${retryCount}) 达到上限 (${maxRetries})，自动交人类接管`;
        missingRequirements.push({ ruleId: r.ruleId, kind: r.kind, requirement: `maxRetries=${maxRetries}`, title: r.title, actionHint: '暂停自动重试并提交人类排查' });
      }
    }
    if (fired) raise(outcome);
    const traceStatus = fired ? (outcome === 'deny' ? 'blocked' : outcome) : 'passed';
    ruleTrace.push({ ruleId: r.ruleId, title: r.title, kind: r.kind, outcome, fired, passed: !fired, status: traceStatus, message, sourceQuote: r.sourceQuote, enforcementGrade });
  }
  const impact = [
    { field: 'action', before: 'idle', after: verdict === 'allow' || verdict === 'warn' ? `execute:${action}` : `blocked:${action}` },
    { field: 'verdict', before: 'pending', after: verdict },
    { field: 'missingRequirements', before: '0', after: String(missingRequirements.length) },
  ];
  const warnings = ruleTrace.filter((t) => t.fired && t.outcome === 'warn');
  return { verdict, ruleTrace, impact, missingRequirements, warnings };
}
export const evaluateRulesShadow = evaluateRules;

export function exportWorkspaceConfig(store, rootRealpath, opts = {}) {
  const rootRow = normalizeRow(store.db.prepare('SELECT workspace_id FROM workspace_roots WHERE root_realpath = ?').get(rootRealpath));
  if (!rootRow) return null;
  const ws = normalizeRow(store.db.prepare('SELECT workspace_id, name, mode, default_lane, config_json FROM workspaces WHERE workspace_id = ?').get(rootRow.workspace_id));
  let cfg = {};
  try { cfg = JSON.parse(ws?.config_json || '{}') || {}; } catch {}
  const rules = listRules(store, { workspaceId: rootRow.workspace_id, scope: 'workspace' });
  const assets = listExplicitAssets(store, { workspaceId: rootRow.workspace_id });
  const workspace = { name: ws?.name || path.basename(rootRealpath), mode: ws?.mode || 'solo', defaultLane: ws?.default_lane || 'draft' };
  if (typeof cfg.workflowId === 'string' && cfg.workflowId) workspace.workflowId = cfg.workflowId;
  if (isPlainObj(cfg.slots) && Object.keys(cfg.slots).length > 0) workspace.slots = cfg.slots;
  let workflow;
  if (opts?.pfHome && workspace.workflowId) {
    const customPath = path.join(opts.pfHome, 'workflows', `${workspace.workflowId}.loop.json`);
    if (fs.existsSync(customPath)) { try { workflow = JSON.parse(fs.readFileSync(customPath, 'utf8')); } catch {} }
  }
  const out = {
    schemaVersion: 1, exportedAt: new Date().toISOString(), workspace,
    rules: rules.map((r) => ({ kind: r.kind, title: r.title, description: r.description, target: r.target, requirement: r.requirement, outcome: r.outcome, ...(r.phase ? { phase: r.phase } : {}), sourceQuote: r.sourceQuote, enabled: r.enabled })),
    assets: assets.map((a) => ({ kind: a.kind, title: a.title, description: a.description, target: a.target, metadata: a.metadata })),
  };
  if (workflow) out.workflow = workflow;
  return out;
}

export function importWorkspaceConfig(store, rootRealpath, rawCfg, opts = {}) {
  if (!isPlainObj(rawCfg) || Number(rawCfg.schemaVersion) !== 1) throw makeErr('PF_E_INVALID_CONFIG', 'Config must have schemaVersion: 1');
  const rootRow = normalizeRow(store.db.prepare('SELECT workspace_id FROM workspace_roots WHERE root_realpath = ?').get(rootRealpath));
  if (!rootRow) throw makeErr('PF_E_WORKSPACE_NOT_ATTACHED', `Workspace is not attached: ${rootRealpath}`);
  const workspaceId = rootRow.workspace_id;
  const wsMeta = isPlainObj(rawCfg.workspace) ? rawCfg.workspace : {};
  if (isPlainObj(wsMeta.slots)) for (const v of Object.values(wsMeta.slots)) if (v) assertSafeSlotCmd(v);
  const rulesIn = Array.isArray(rawCfg.rules) ? rawCfg.rules : [];
  for (const r of rulesIn) {
    if (!r || !KIND_SET.has(String(r.kind)) || !OUTCOME_SET.has(String(r.outcome || 'deny'))) throw makeErr('PF_E_INVALID_RULE', `Invalid imported rule: ${r?.title || r?.kind}`);
  }
  const assetsIn = Array.isArray(rawCfg.assets) ? rawCfg.assets : [];
  for (const a of assetsIn) {
    if (!a || !ASSET_SET.has(String(a.kind)) || !a.title || !a.target) throw makeErr('PF_E_INVALID_ASSET', `Invalid imported asset: ${a?.title || a?.kind}`);
  }
  const customWf = isPlainObj(rawCfg.workflow) && isPlainObj(rawCfg.workflow.nodes) ? rawCfg.workflow : null;
  if (opts.directApply !== true) {
    const proposal = createDraftProposal(store, {
      kind: 'team_config', scope: 'workspace', workspaceId,
      title: `导入配置 (${wsMeta.name || path.basename(rootRealpath)})`,
      description: `Rules: ${rulesIn.length}, Assets: ${assetsIn.length}${wsMeta.workflowId ? `, Workflow: ${wsMeta.workflowId}` : ''}`,
      payload: { workspace: wsMeta, rules: rulesIn, assets: assetsIn, workflow: customWf },
      sourceQuote: String(opts.sourceQuote || '.project-forge.json import'),
    });
    return { mode: 'draft', workspaceId, proposal };
  }
  const createdRules = [];
  const createdAssets = [];
  withImmediateTx(store, () => {
    updateWorkspaceConfig(store, workspaceId, ({ ws, config }) => {
      if (typeof wsMeta.workflowId === 'string' && wsMeta.workflowId.trim()) config.workflowId = wsMeta.workflowId.trim();
      if (isPlainObj(wsMeta.slots)) config.slots = { ...(isPlainObj(config.slots) ? config.slots : {}), ...wsMeta.slots };
      const defaultLane = wsMeta.defaultLane === 'integrate' || wsMeta.defaultLane === 'draft' ? wsMeta.defaultLane : (ws.default_lane || 'draft');
      const mode = wsMeta.mode === 'team' || wsMeta.mode === 'solo' ? wsMeta.mode : (ws.mode || 'solo');
      return { mode, defaultLane, config };
    });
    for (const r of rulesIn) createdRules.push(createRule(store, { ...r, scope: 'workspace', workspaceId, origin: 'team' }));
    for (const a of assetsIn) createdAssets.push(registerExplicitAsset(store, { ...a, scope: 'workspace', workspaceId }));
  });
  if (customWf && opts.pfHome) {
    persistCustomWorkflow(opts.pfHome, customWf, wsMeta.workflowId);
  }
  return { mode: 'applied', workspaceId, createdRules, createdAssets };
}
