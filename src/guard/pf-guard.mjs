// Host-agnostic command guard (`pf guard [--event pre-tool|post-tool|stop]`):
// reads stdin JSON, runs <10ms fastWorkspaceGate, enforces bypass flags,
// protected paths, active run CapabilityLease/rules, and stamps real
// server-side post-tool heartbeat (`runs.last_post_hook_at`). Zero regex.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fastWorkspaceGate, isBypassGitCommand, mapObservedTool, matchesWritableGlobs } from './shared-gate.mjs';

const SHELL_TOOLS = new Set(['bash', 'sh', 'zsh', 'powershell', 'pwsh', 'cmd', 'shell', 'exec', 'terminal', 'run_command']);
const WRITE_TOOLS = new Set(['edit', 'write', 'multiedit', 'notebookedit', 'write_file', 'edit_file', 'patch', 'apply_patch']);
const PROTECTED_SEGS = Object.freeze(['.git/config', '.git/hooks/', '.project-forge/']);
const toPosix = (p) => String(p ?? '').replaceAll('\\', '/');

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

function matchesPattern(target, pattern) {
  const pat = toPosix(String(pattern ?? '').trim());
  const val = toPosix(String(target ?? '').trim());
  if (!pat || !val) return false;
  if (pat === '*' || pat === '**' || pat === '**/*' || val === pat || val.toLowerCase() === pat.toLowerCase()) return true;
  if (path.posix.matchesGlob(val, pat) || (pat.endsWith('/') && val.startsWith(pat))) return true;
  return !pat.includes('*') && !pat.includes('?') && val.startsWith(`${pat}/`);
}

function targetsProtected(value, pfHome) {
  if (!value) return null;
  const text = toPosix(value).toLowerCase();
  if (pfHome && text.includes(toPosix(path.resolve(pfHome)).toLowerCase())) return 'pf_home';
  for (const seg of PROTECTED_SEGS) if (text.includes(seg)) return seg;
  return null;
}

function resolveSessionKey(payload, opts) {
  const cand = payload?.session_id ?? payload?.sessionId ?? payload?.conversation_id ?? payload?.conversationId ?? opts?.sessionKey ?? process.env.PF_SESSION_ID;
  return typeof cand === 'string' && cand.trim().length > 0 ? cand.trim() : null;
}

function findRunRow(db, workspaceId, sessionKey) {
  if (sessionKey) {
    const hit = db.prepare('SELECT * FROM runs WHERE workspace_id = ? AND session_key = ? AND status IN (?, ?) ORDER BY updated_at DESC LIMIT 1')
      .get(workspaceId, sessionKey, 'active', 'awaiting_human');
    if (hit) return hit;
  }
  return db.prepare('SELECT * FROM runs WHERE workspace_id = ? AND status IN (?, ?) ORDER BY updated_at DESC LIMIT 1')
    .get(workspaceId, 'active', 'awaiting_human') ?? null;
}

function loadActiveGuardState(pfHome, workspaceId, sessionKey) {
  const dbPath = path.join(pfHome, 'kernel.sqlite');
  if (!fs.existsSync(dbPath)) return { run: null, rules: [], readDocs: new Set() };
  let db = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true, timeout: 60 });
    const run = findRunRow(db, workspaceId, sessionKey);
    let rules = [];
    try {
      rules = db.prepare("SELECT * FROM rules WHERE enabled = 1 AND (scope = 'global' OR (scope = 'workspace' AND workspace_id = ?) OR (scope = 'run' AND run_id = ?))")
        .all(workspaceId, run?.run_id ?? '__none__');
    } catch {}
    const readDocs = new Set();
    if (run) {
      try { for (const p of JSON.parse(run.files_read_json || '[]')) readDocs.add(toPosix(p)); } catch {}
      try {
        for (const f of db.prepare("SELECT type, subject FROM facts WHERE run_id = ? AND verdict = 'verified'").all(run.run_id)) {
          if (typeof f.type === 'string' && f.type.startsWith('doc.read:')) readDocs.add(toPosix(f.subject || f.type.slice(9).split('@')[0]));
          if (f.type === 'observed:read' && typeof f.subject === 'string') readDocs.add(toPosix(f.subject.startsWith('read:') ? f.subject.slice(5).split('@')[0] : f.subject));
        }
      } catch {}
    }
    return { run, rules, readDocs };
  } catch { return { run: null, rules: [], readDocs: new Set() }; } finally { if (db) { try { db.close(); } catch {} } }
}

function stampPostHookHeartbeat(pfHome, workspaceId, sessionKey, readRelPath) {
  const dbPath = path.join(pfHome, 'kernel.sqlite');
  if (!fs.existsSync(dbPath)) return false;
  let db = null;
  try {
    db = new DatabaseSync(dbPath, { timeout: 150 });
    const run = findRunRow(db, workspaceId, sessionKey);
    if (!run) return false;
    const now = new Date().toISOString();
    let filesRead = [];
    try { filesRead = JSON.parse(run.files_read_json || '[]'); } catch { filesRead = []; }
    if (readRelPath && !filesRead.includes(readRelPath)) filesRead.push(readRelPath);
    db.prepare('UPDATE runs SET last_post_hook_at = ?, files_read_json = ?, updated_at = ? WHERE run_id = ?')
      .run(now, JSON.stringify(filesRead), now, run.run_id);
    return true;
  } catch { return false; } finally { if (db) { try { db.close(); } catch {} } }
}

const block = (code, zh, en, gate) => ({ exitCode: 2, allow: false, code, stderr: `[project-forge] ${zh} / ${en}`, gate });

export function handlePreTool(payload = {}, opts = {}) {
  const cwd = payload.cwd ?? opts.cwd ?? process.cwd();
  const pfHome = opts.pfHome ?? path.join(os.homedir(), '.project-forge');
  const gate = fastWorkspaceGate(cwd, { pfHome, pfBinPath: opts.pfBinPath ?? null });
  if (!gate.attached) return { exitCode: 0, allow: true, stderr: '', gate };

  const rawTool = String(payload.tool_name ?? payload.toolName ?? payload.tool ?? '').trim();
  const toolLower = rawTool.toLowerCase();
  const toolInput = payload.tool_input ?? payload.toolInput ?? payload.args ?? payload.input ?? {};
  const sessionKey = resolveSessionKey(payload, opts);
  const state = loadActiveGuardState(pfHome, gate.workspaceId, sessionKey);
  const lease = opts.lease ?? opts.leaseProvider?.({ cwd, workspaceId: gate.workspaceId, sessionKey }) ?? null;

  for (const rule of state.rules) {
    if (rule.kind === 'forbid_target' && matchesPattern(rawTool, rule.target)) {
      return block('PF_E_RULE_FORBID_TARGET', `规则「${rule.title}」禁止调用工具 ${rawTool}`, `Blocked by rule "${rule.title}" (${rule.target})`, gate);
    }
  }
  if (SHELL_TOOLS.has(toolLower)) {
    const command = String(toolInput.command ?? toolInput.cmd ?? '');
    const bypass = isBypassGitCommand(command);
    if (bypass.blocked) return block('PF_E_BYPASS_BLOCKED', `禁止绕过 Git 门禁 (${bypass.token})`, `Blocked ${rawTool} (${bypass.reason}: ${bypass.token})`, gate);
    const prot = targetsProtected(command, pfHome);
    if (prot) return block('PF_E_PROTECTED_PATH_BLOCKED', `禁止命令行访问受保护路径 (${prot})`, `Blocked shell access to protected path (${prot})`, gate);
    for (const rule of state.rules) {
      if (rule.kind === 'forbid_target' && rule.target && command.includes(rule.target)) {
        return block('PF_E_RULE_FORBID_TARGET', `规则「${rule.title}」禁止执行 ${rule.target}`, `Blocked by rule "${rule.title}"`, gate);
      }
    }
    return { exitCode: 0, allow: true, stderr: '', gate };
  }
  if (WRITE_TOOLS.has(toolLower)) {
    const filePath = String(toolInput.file_path ?? toolInput.filePath ?? toolInput.path ?? '');
    const prot = targetsProtected(filePath, pfHome);
    if (prot) return block('PF_E_PROTECTED_PATH_BLOCKED', `禁止直接修改受保护路径 (${prot})`, `Blocked ${rawTool} on protected path (${prot})`, gate);
    const relPath = normalizeRel(filePath, gate.matchedRoot ?? cwd);
    if (lease && !matchesWritableGlobs(filePath, lease.writableGlobs ?? [], gate.matchedRoot ?? cwd)) {
      return block('PF_E_WRITE_OUTSIDE_LEASE', `路径 ${relPath || filePath} 不在当前步骤可写范围内`, `Blocked ${rawTool}: outside lease writableGlobs`, gate);
    }
    for (const rule of state.rules) {
      if (rule.kind === 'forbid_target' && matchesPattern(relPath, rule.target)) {
        return block('PF_E_RULE_FORBID_TARGET', `规则「${rule.title}」禁止修改 ${relPath}`, `Blocked by forbid_target rule "${rule.title}"`, gate);
      }
      if (rule.kind === 'require_read' && rule.outcome === 'deny' && matchesPattern(relPath, rule.target)) {
        const reqDoc = toPosix(String(rule.requirement ?? '').trim());
        const hasRead = reqDoc && [...state.readDocs].some((d) => d === reqDoc || d.endsWith(`/${reqDoc}`));
        if (reqDoc && !hasRead) return block('PF_E_REQUIRE_READ', `修改 ${relPath} 前必须先阅读 ${reqDoc}（规则「${rule.title}」）`, `Read required doc "${reqDoc}" before editing "${relPath}"`, gate);
      }
    }
  }
  return { exitCode: 0, allow: true, stderr: '', gate };
}

export async function handlePostTool(payload = {}, opts = {}) {
  const cwd = payload.cwd ?? opts.cwd ?? process.cwd();
  const pfHome = opts.pfHome ?? path.join(os.homedir(), '.project-forge');
  const gate = fastWorkspaceGate(cwd, { pfHome, pfBinPath: opts.pfBinPath ?? null });
  if (!gate.attached) return { exitCode: 0, emitted: false, gate };
  const rawTool = payload.tool_name ?? payload.toolName ?? payload.tool;
  const toolInput = payload.tool_input ?? payload.toolInput ?? payload.args ?? payload.input ?? {};
  const sessionKey = resolveSessionKey(payload, opts);
  const observed = mapObservedTool('generic', rawTool, toolInput, gate.matchedRoot ?? cwd);
  const stamped = stampPostHookHeartbeat(pfHome, gate.workspaceId, sessionKey, observed?.relPath || null);
  const fact = observed ? { tier: 'host-observed', workspaceId: gate.workspaceId, type: observed.factType, subject: observed.subject, verdict: 'verified', observedAt: new Date().toISOString() } : null;
  if (fact) { try { await opts.factEmitter?.(fact); } catch {} }
  return { exitCode: 0, emitted: Boolean(fact), stamped, fact, gate };
}

export async function handleStop(payload = {}, opts = {}) {
  const cwd = payload.cwd ?? opts.cwd ?? process.cwd();
  const pfHome = opts.pfHome ?? path.join(os.homedir(), '.project-forge');
  const gate = fastWorkspaceGate(cwd, { pfHome, pfBinPath: opts.pfBinPath ?? null });
  if (!gate.attached) return { exitCode: 0, allow: true, stderr: '', gate };
  const checklist = typeof opts.checklistProvider === 'function' ? await opts.checklistProvider({ cwd, workspaceId: gate.workspaceId }) : (opts.checklist ?? null);
  if (!checklist || checklist.lane !== 'integrate' || checklist.status === 'awaiting_human') return { exitCode: 0, allow: true, stderr: '', gate };
  const missing = [...(Array.isArray(checklist.missingFacts) ? checklist.missingFacts : []), ...(checklist.proofMissing ? ['proof.json'] : [])];
  if (missing.length > 0) {
    return { ...block('PF_E_INCOMPLETE_INTEGRATE_RUN', `缺少正式合入必需凭证: ${missing.join(', ')}`, `Missing required integrate facts: ${missing.join(', ')}`, gate), missingFacts: missing };
  }
  return { exitCode: 0, allow: true, stderr: '', gate };
}

export async function runGuardEvent(eventName = 'pre-tool', payload = {}, opts = {}) {
  const ev = String(eventName || 'pre-tool').trim().toLowerCase();
  if (ev === 'post-tool' || ev === 'posttooluse') return handlePostTool(payload, opts);
  if (ev === 'stop') return handleStop(payload, opts);
  return handlePreTool(payload, opts);
}
