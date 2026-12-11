// Host-agnostic command guard (`pf guard [--event pre-tool|post-tool|stop]`):
// reads stdin JSON, runs <10ms fastWorkspaceGate, enforces bypass flags,
// protected paths, unified 7-rule evaluator, active CapabilityLease, stop
// invariant checks, and Broker-or-SQLite post-tool heartbeat. Zero regex.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tryBrokerCall } from '../kernel/broker.mjs';
import { isFactSatisfyingInvariant } from '../kernel/facts.mjs';
import { getAllowedScopeModesForLane, projectCapabilityLease } from '../kernel/graph.mjs';
import { parseJson, toPosix } from '../kernel/primitives.mjs';
import { evaluateRules, resolveEffectiveRules } from '../kernel/rules.mjs';
import { canonicalJson, normalizeRow } from '../kernel/store.mjs';
import { loadWorkflowSpec } from '../kernel/workflows.mjs';
import { extractNormalizedToolCall, fastWorkspaceGate, isBypassGitCommand, mapObservedTool, matchesWritableGlobs } from './shared-gate.mjs';
const SHELL_TOOLS = new Set(['bash', 'sh', 'zsh', 'powershell', 'pwsh', 'cmd', 'shell', 'exec', 'terminal', 'run_command']);
const WRITE_TOOLS = new Set(['edit', 'write', 'multiedit', 'notebookedit', 'write_file', 'edit_file', 'patch', 'apply_patch']);
const SHELL_INPUT_KEYS = Object.freeze(['command', 'cmd', 'CommandLine', 'command_line']);
const WRITE_INPUT_KEYS = Object.freeze(['content', 'new_string', 'newString', 'replacement', 'Replacement', 'edits', 'Edits', 'patchText', 'patch_text', 'ReplacementContent', 'CodeContent', 'CodeChunks']);
const extractShellCommand = (inp) => {
  if (!inp || typeof inp !== 'object') return '';
  for (const k of SHELL_INPUT_KEYS) if (typeof inp[k] === 'string' && inp[k].trim()) return inp[k];
  return '';
};
const hasWritePayload = (inp) => Boolean(inp && typeof inp === 'object' && WRITE_INPUT_KEYS.some((k) => inp[k] !== undefined && inp[k] !== null));
const extractFilePath = (inp) => String(inp?.file_path ?? inp?.filePath ?? inp?.path ?? inp?.Path ?? inp?.TargetFile ?? inp?.target_file ?? inp?.target ?? '').trim();
const PROTECTED_SEGS = Object.freeze(['.git/config', '.git/hooks/', '.project-forge/']);
const PATCH_PREFIXES = Object.freeze(['*** Add File:', '*** Update File:', '*** Delete File:', '*** Move to:']);

function extractPatchTargets(raw) {
  if (typeof raw !== 'string' || !raw) return [];
  const out = [];
  for (const line of raw.split('\n')) {
    const t = line.trim();
    for (const prefix of PATCH_PREFIXES) {
      if (t.startsWith(prefix)) {
        const fp = t.slice(prefix.length).trim();
        if (fp) out.push(fp);
        break;
      }
    }
  }
  return out;
}

function normalizeRel(targetPath, rootDir) {
  const raw = String(targetPath ?? '').trim();
  if (!raw) return '';
  let rel = toPosix(raw);
  if (rootDir && path.isAbsolute(raw)) {
    const comp = path.relative(rootDir, raw);
    if (!comp.startsWith('..') && !path.isAbsolute(comp)) rel = toPosix(comp);
  }
  while (rel.startsWith('./')) rel = rel.slice(2);
  return rel;
}

function checkProtectedToken(raw, pfNorm) {
  const norm = path.posix.normalize(toPosix(raw)).toLowerCase();
  if (pfNorm && norm.includes(pfNorm)) return 'pf_home';
  for (const seg of PROTECTED_SEGS) if (norm.includes(seg)) return seg;
  return null;
}

function targetsProtected(value, pfHome) {
  if (!value) return null;
  const pfNorm = pfHome ? toPosix(path.resolve(pfHome)).toLowerCase() : null;
  const whole = checkProtectedToken(value, pfNorm);
  if (whole) return whole;
  for (const tok of String(value).split(' ')) {
    const clean = tok.trim().replaceAll('"', '').replaceAll("'", '');
    if (!clean) continue;
    const hit = checkProtectedToken(clean, pfNorm);
    if (hit) return hit;
  }
  return null;
}

function resolveSessionKey(payload, opts, norm = null) {
  const cand = norm?.sessionId ?? payload?.session_id ?? payload?.sessionId ?? payload?.conversation_id ?? payload?.conversationId ?? opts?.sessionKey ?? process.env.PF_SESSION_ID;
  return typeof cand === 'string' && cand.trim().length > 0 ? cand.trim() : null;
}

function findRunRow(db, workspaceId, sessionKey) {
  if (sessionKey) {
    const hit = normalizeRow(
      db.prepare('SELECT * FROM runs WHERE workspace_id = ? AND session_key = ? AND status IN (?, ?) ORDER BY updated_at DESC LIMIT 1')
        .get(workspaceId, sessionKey, 'active', 'awaiting_human')
    );
    if (hit) return { run: hit, ambiguous: false };
  }
  const rows = db.prepare('SELECT * FROM runs WHERE workspace_id = ? AND status IN (?, ?) ORDER BY updated_at DESC LIMIT 2')
    .all(workspaceId, 'active', 'awaiting_human');
  if (rows.length > 1) return { run: null, ambiguous: true };
  return { run: rows.length === 1 ? normalizeRow(rows[0]) : null, ambiguous: false };
}

function hydrateFacts(db, run) {
  const facts = [];
  if (!run) return facts;
  for (const r of db.prepare('SELECT * FROM facts WHERE run_id = ? ORDER BY created_at ASC').all(run.run_id)) {
    facts.push({
      factId: r.fact_id, workspaceId: r.workspace_id, runId: r.run_id, subject: r.subject, type: r.type,
      verdict: r.verdict, lane: r.lane, isolationMode: r.isolation_mode, scopeMode: r.scope_mode,
      epoch: parseJson(r.epoch_json, {}), payload: parseJson(r.payload_json, {}),
      proof: parseJson(r.proof_json, {}), createdAt: r.created_at,
    });
  }
  for (const p of parseJson(run.files_read_json, [])) {
    const doc = toPosix(p);
    if (doc) facts.push({ type: `doc.read:${doc}`, subject: doc, verdict: 'verified', lane: run.lane, isolationMode: run.isolation_mode, scopeMode: 'narrow-glob', epoch: { lane: run.lane, scopeMode: 'narrow-glob', policyDigest: 'default', scopeDigests: {} }, proof: { kind: 'host-observed' } });
  }
  return facts;
}

function loadActiveGuardState(pfHome, workspaceId, sessionKey, defaultsDir = null) {
  const dbPath = path.join(pfHome, 'kernel.sqlite');
  if (!fs.existsSync(dbPath)) return { run: null, ambiguous: false, facts: [], spec: null, leaseEpoch: null, frozenSnap: null, dbWrap: null };
  let db = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true, timeout: 60 });
    const { run, ambiguous } = findRunRow(db, workspaceId, sessionKey);
    const facts = hydrateFacts(db, run);
    const frozenSnap = run ? parseJson(run.frozen_snapshot_json, {}) : null;
    const editCounts = run ? parseJson(run.edit_counts_json, {}) : {};
    const nodeRetries = run ? parseJson(run.node_retries_json, {}) : {};
    const maxRetry = Object.values(nodeRetries).reduce((m, v) => Math.max(m, Number(v) || 0), 0);
    const resolvedRules = resolveEffectiveRules({ db }, { workspaceId, runId: run?.run_id ?? null, frozenSnapshot: frozenSnap });
    const ws = normalizeRow(db.prepare('SELECT policy_digest, policy_ref_oid FROM workspaces WHERE workspace_id = ?').get(workspaceId));
    const hasActiveApproval = run ? Boolean(db.prepare("SELECT 1 FROM authorities WHERE run_id = ? AND kind = 'approval' AND revoked_at IS NULL AND expires_at > ? LIMIT 1").get(run.run_id, new Date().toISOString())) : false;
    let spec = null;
    let leaseEpoch = null;
    if (run) {
      spec = loadWorkflowSpec({ pfHome, defaultsDir, workflowId: run.workflow_id, lane: run.lane, graphOverrideJson: run.graph_override_json });
      const lastScopedFact = [...facts].reverse().find((f) => f?.epoch?.scopeDigests && Object.keys(f.epoch.scopeDigests).length > 0);
      leaseEpoch = {
        lane: run.lane, isolationMode: run.isolation_mode,
        scopeMode: run.lane === 'integrate' ? 'exclude-non-code' : 'narrow-glob',
        scopeDigests: lastScopedFact?.epoch?.scopeDigests || {},
        policyDigest: ws?.policy_digest || 'default',
        baseRefOid: run.base_ref_oid ?? null, policyRefOid: run.policy_ref_oid ?? ws?.policy_ref_oid ?? null,
        rewindEpoch: Number(run.rewind_epoch ?? 0), factEpochFloors: parseJson(run.fact_epoch_floors_json, {}),
      };
    }
    return {
      run, ambiguous, facts, spec, leaseEpoch, frozenSnap, resolvedRules, hasActiveApproval,
      changedFilesCount: Object.keys(editCounts).length, maxRetry,
    };
  } catch {
    return { run: null, ambiguous: false, facts: [], spec: null, leaseEpoch: null, frozenSnap: null, resolvedRules: [], changedFilesCount: 0, maxRetry: 0 };
  } finally {
    if (db) { try { db.close(); } catch {} }
  }
}

function stampPostHookHeartbeat(pfHome, workspaceId, sessionKey, readRelPath) {
  const dbPath = path.join(pfHome, 'kernel.sqlite');
  if (!fs.existsSync(dbPath)) return false;
  let db = null;
  try {
    db = new DatabaseSync(dbPath, { timeout: 150 });
    const { run } = findRunRow(db, workspaceId, sessionKey);
    if (!run) return false;
    const now = new Date().toISOString();
    const filesRead = parseJson(run.files_read_json, []);
    if (readRelPath && !filesRead.includes(readRelPath)) filesRead.push(readRelPath);
    db.prepare('UPDATE runs SET last_post_hook_at = ?, files_read_json = ?, updated_at = ? WHERE run_id = ?')
      .run(now, canonicalJson(filesRead), now, run.run_id);
    return true;
  } catch { return false; } finally { if (db) { try { db.close(); } catch {} } }
}
const block = (code, zh, en, gate) => ({ exitCode: 2, allow: false, code, stderr: `[project-forge] ${zh} / ${en}`, gate });

function checkRulesFromState(state, action, targetPaths, gate, rawCommand = null) {
  const rulesList = Array.isArray(state?.resolvedRules) ? state.resolvedRules : [];
  if (rulesList.length === 0) return null;
  const ev = evaluateRules({
    store: null,
    workspaceId: state?.run?.workspace_id ?? null,
    runId: state?.run?.run_id ?? null,
    action,
    targetPaths,
    facts: state.facts,
    changedFilesCount: state.changedFilesCount ?? 0,
    retryCount: state.maxRetry ?? 0,
    enforcementGrade: 'hook_guard',
    frozenSnapshot: { rules: rulesList },
  });
  if (ev.verdict === 'deny' || (ev.verdict === 'require_approval' && !state?.hasActiveApproval)) {
    const firstReq = ev.missingRequirements[0];
    const hitTrace = ev.ruleTrace.find((t) => t.fired && (t.outcome === 'deny' || t.outcome === 'require_approval'));
    const code = firstReq?.kind === 'require_read' ? 'PF_E_REQUIRE_READ'
      : firstReq?.kind === 'require_skill' ? 'PF_E_REQUIRE_SKILL'
        : firstReq?.kind === 'require_check' ? 'PF_E_REQUIRE_CHECK'
          : hitTrace?.kind === 'forbid_target' ? 'PF_E_RULE_FORBID_TARGET'
            : 'PF_E_RULE_DENIED';
    const baseDetail = `${firstReq?.actionHint || hitTrace?.title || code}`;
    const detail = !state?.run && firstReq
      ? `${baseDetail}（请先调用 pf_orient 启动当前任务） / Call pf_orient first to initialize run and load receipts`
      : baseDetail;
    return block(code, hitTrace?.message || firstReq?.title || '规则拦截', detail, gate);
  }
  if (rawCommand) {
    for (const r of rulesList) {
      if (r.kind === 'forbid_target' && r.target && rawCommand.includes(r.target)) {
        return block('PF_E_RULE_FORBID_TARGET', `规则「${r.title}」禁止执行 ${r.target}`, `Blocked by rule "${r.title}"`, gate);
      }
    }
  }
  return null;
}

export function handlePreTool(payload = {}, opts = {}) {
  const norm = extractNormalizedToolCall(payload);
  const cwd = norm.cwd ?? opts.cwd ?? process.cwd();
  const pfHome = opts.pfHome ?? path.join(os.homedir(), '.project-forge');
  const gate = fastWorkspaceGate(cwd, { pfHome, pfBinPath: opts.pfBinPath ?? null });
  if (!gate.attached) return { exitCode: 0, allow: true, stderr: '', gate };
  const rawTool = norm.rawTool || (norm.profileKind ? `profile:${norm.profileKind}` : '');
  const toolLower = rawTool.toLowerCase();
  const toolInput = norm.toolInput;
  const sessionKey = resolveSessionKey(payload, opts, norm);
  const state = loadActiveGuardState(pfHome, gate.workspaceId, sessionKey, opts.defaultsDir ?? null);
  const shellCmd = norm.profileCmd || extractShellCommand(toolInput);
  const patchTargets = extractPatchTargets(toolInput.patchText ?? toolInput.patch_text);
  const directPath = norm.profilePaths[0] || extractFilePath(toolInput);
  const isShellCall = norm.profileKind === 'shell' || SHELL_TOOLS.has(toolLower) || Boolean(shellCmd);
  const isWriteCall = !isShellCall && (norm.profileKind === 'write' || WRITE_TOOLS.has(toolLower) || (hasWritePayload(toolInput) && Boolean(directPath || patchTargets.length > 0)));
  if (state.run && !opts.lease && !opts.leaseProvider) stampPostHookHeartbeat(pfHome, gate.workspaceId, sessionKey, null);
  if (state.ambiguous && (isShellCall || isWriteCall) && !opts.lease && !opts.leaseProvider) {
    return block('PF_E_AMBIGUOUS_SESSION', '发现多个并发活跃任务且当前会话未绑定 sessionKey', 'Multiple active runs without matching sessionKey; call pf_orient first.', gate);
  }
  let lease = opts.lease ?? opts.leaseProvider?.({ cwd, workspaceId: gate.workspaceId, sessionKey }) ?? null;
  if (!lease && state.run && state.spec) {
    const scoped = parseJson(state.run.scoped_paths_json, []);
    if (state.run.status === 'awaiting_human') lease = { writableGlobs: [] };
    else if (state.run.lane === 'integrate' || (Array.isArray(scoped) && scoped.length > 0)) {
      lease = projectCapabilityLease({
        run: state.run, spec: state.spec, facts: state.facts,
        role: payload.role || opts.role || (state.run.lane === 'integrate' ? 'implementer' : 'solo'),
        hostCapabilities: { hasPostToolHook: true }, currentEpoch: state.leaseEpoch,
      });
    }
  }
  if (isShellCall) {
    const bypass = isBypassGitCommand(shellCmd);
    if (bypass.blocked) return block('PF_E_BYPASS_BLOCKED', `禁止绕过 Git 门禁 (${bypass.token})`, `Blocked ${rawTool} (${bypass.reason}: ${bypass.token})`, gate);
    const prot = targetsProtected(shellCmd, pfHome);
    if (prot) return block('PF_E_PROTECTED_PATH_BLOCKED', `禁止命令行访问受保护路径 (${prot})`, `Blocked shell access to protected path (${prot})`, gate);
    const denied = checkRulesFromState(state, rawTool, [shellCmd], gate, shellCmd);
    if (denied) return denied;
    return { exitCode: 0, allow: true, stderr: '', gate };
  }
  if (isWriteCall) {
    const candidates = norm.profileKind === 'write' && norm.profilePaths.length > 0 ? norm.profilePaths : (patchTargets.length > 0 ? patchTargets : [directPath]);
    for (const filePath of candidates) {
      const prot = targetsProtected(filePath, pfHome);
      if (prot) return block('PF_E_PROTECTED_PATH_BLOCKED', `禁止直接修改受保护路径 (${prot})`, `Blocked ${rawTool} on protected path (${prot})`, gate);
      const relPath = normalizeRel(filePath, gate.matchedRoot ?? cwd);
      const denied = checkRulesFromState(state, 'edit', [relPath, rawTool].filter(Boolean), gate);
      if (denied) return denied;
      if (lease && !matchesWritableGlobs(filePath, lease.writableGlobs ?? [], gate.matchedRoot ?? cwd)) {
        return block('PF_E_WRITE_OUTSIDE_LEASE', `路径 ${relPath || filePath} 不在当前步骤可写范围内`, `Blocked ${rawTool}: outside lease writableGlobs`, gate);
      }
    }
    return { exitCode: 0, allow: true, stderr: '', gate };
  }
  const relP = directPath ? normalizeRel(directPath, gate.matchedRoot ?? cwd) : '';
  const forbidRules = (Array.isArray(state?.resolvedRules) ? state.resolvedRules : []).filter((r) => r?.kind === 'forbid_target');
  if (relP) {
    const deniedPath = checkRulesFromState({ ...state, resolvedRules: forbidRules }, rawTool, [relP], gate);
    if (deniedPath) return deniedPath;
  }
  const exactForbid = forbidRules.filter((r) => r.target && r.target !== '*' && r.target !== '**/*');
  const deniedTool = checkRulesFromState({ ...state, resolvedRules: exactForbid }, rawTool, [rawTool], gate);
  return deniedTool || { exitCode: 0, allow: true, stderr: '', gate };
}

export async function handlePostTool(payload = {}, opts = {}) {
  const norm = extractNormalizedToolCall(payload);
  const cwd = norm.cwd ?? opts.cwd ?? process.cwd();
  const pfHome = opts.pfHome ?? path.join(os.homedir(), '.project-forge');
  const gate = fastWorkspaceGate(cwd, { pfHome, pfBinPath: opts.pfBinPath ?? null });
  if (!gate.attached) return { exitCode: 0, emitted: false, gate };
  const rawTool = norm.rawTool || (norm.profileKind ? `profile:${norm.profileKind}` : '');
  const toolInput = norm.profileKind === 'read' && norm.profilePaths[0] ? { file_path: norm.profilePaths[0] } : norm.toolInput;
  const sessionKey = resolveSessionKey(payload, opts, norm);
  const observed = mapObservedTool('generic', norm.profileKind === 'read' ? 'read' : rawTool, toolInput, gate.matchedRoot ?? cwd);
  const readRel = observed?.factType === 'observed:read' ? (observed.relPath || null) : null;
  const rpcRes = await tryBrokerCall(pfHome, 'guard/post-tool', {
    workspaceId: gate.workspaceId, sessionKey, toolName: rawTool, observed,
  }, 150);
  const stamped = rpcRes?.ok === true ? true : stampPostHookHeartbeat(pfHome, gate.workspaceId, sessionKey, readRel);
  const fact = observed ? { tier: 'host-observed', workspaceId: gate.workspaceId, type: observed.factType, subject: observed.subject, verdict: 'verified', observedAt: new Date().toISOString() } : null;
  if (fact) { try { await opts.factEmitter?.(fact); } catch {} }
  return { exitCode: 0, emitted: Boolean(fact), stamped, fact, gate };
}

export async function handleStop(payload = {}, opts = {}) {
  const cwd = payload.cwd ?? opts.cwd ?? process.cwd();
  const pfHome = opts.pfHome ?? path.join(os.homedir(), '.project-forge');
  const gate = fastWorkspaceGate(cwd, { pfHome, pfBinPath: opts.pfBinPath ?? null });
  if (!gate.attached) return { exitCode: 0, allow: true, stderr: '', gate };
  let checklist = typeof opts.checklistProvider === 'function' ? await opts.checklistProvider({ cwd, workspaceId: gate.workspaceId }) : (opts.checklist ?? null);
  if (!checklist) {
    const sessionKey = resolveSessionKey(payload, opts);
    const state = loadActiveGuardState(pfHome, gate.workspaceId, sessionKey, opts.defaultsDir ?? null);
    if (state.run) {
      const rpcStop = await tryBrokerCall(pfHome, 'guard/stop-check', { runId: state.run.run_id }, 180);
      if (rpcStop?.found) checklist = rpcStop;
      else if (state.run.lane === 'integrate' && state.run.status === 'active' && state.spec) {
        const allowedScopes = getAllowedScopeModesForLane(state.run.lane);
        const valid = new Set(state.facts.filter((f) => isFactSatisfyingInvariant(f, { factType: f.type, allowedScopeModes: allowedScopes, minKind: 'kernel-delivered' }, state.leaseEpoch)).map((f) => f.type));
        const missingFacts = (state.spec.invariants || []).filter((i) => i?.factType && !valid.has(i.factType)).map((i) => i.factType);
        checklist = { lane: state.run.lane, status: state.run.status, missingFacts };
      }
    }
  }
  if (!checklist || checklist.lane !== 'integrate' || checklist.status === 'awaiting_human' || checklist.status === 'completed') {
    return { exitCode: 0, allow: true, stderr: '', gate };
  }
  const missing = [...(Array.isArray(checklist.missingFacts) ? checklist.missingFacts : []), ...(checklist.proofMissing ? ['proof.json'] : [])];
  if (missing.length > 0) {
    return { ...block('PF_E_INCOMPLETE_INTEGRATE_RUN', `缺少正式合入必需凭证: ${missing.join(', ')}`, `Missing required integrate facts: ${missing.join(', ')}`, gate), missingFacts: missing };
  }
  return { exitCode: 0, allow: true, stderr: '', gate };
}

export async function runGuardEvent(eventName = 'pre-tool', payload = {}, opts = {}) {
  if (opts?.probe === true) {
    const norm = extractNormalizedToolCall(payload);
    const cwd = norm.cwd ?? opts.cwd ?? process.cwd();
    const pfHome = opts.pfHome ?? path.join(os.homedir(), '.project-forge');
    const gate = fastWorkspaceGate(cwd, { pfHome, pfBinPath: opts.pfBinPath ?? null });
    if (gate.attached) {
      const sk = resolveSessionKey(payload, opts, norm);
      const hb = await tryBrokerCall(pfHome, 'guard/heartbeat', { workspaceId: gate.workspaceId, sessionKey: sk, probe: true, toolName: norm.rawTool || 'probe' }, 150);
      if (hb?.ok !== true) stampPostHookHeartbeat(pfHome, gate.workspaceId, sk, null);
    }
    return block('PF_PROBE_BLOCK_OK', '钩子自检拦截成功', 'Hook probe block verified', gate);
  }
  const ev = String(eventName || 'pre-tool').trim().toLowerCase();
  if (ev === 'post-tool' || ev === 'posttooluse') return handlePostTool(payload, opts);
  if (ev === 'stop') return handleStop(payload, opts);
  return handlePreTool(payload, opts);
}