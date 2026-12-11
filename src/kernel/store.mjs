// Machine-wide single SQLite store, 12-table DDL, nested SAVEPOINT transactions,
// hash-chained run_events, and atomic attached-roots index maintenance.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compareLex, delayMs, isPlainObj, parseJson, sha256Hex } from './primitives.mjs';

export { sha256Hex };

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS workspaces (
  workspace_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('solo', 'team')),
  maturity_level INTEGER NOT NULL DEFAULT 1 CHECK (maturity_level BETWEEN 0 AND 3),
  default_lane TEXT NOT NULL DEFAULT 'draft' CHECK (default_lane IN ('draft', 'integrate')),
  policy_ref_oid TEXT,
  policy_digest TEXT NOT NULL,
  config_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspace_roots (
  root_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
  root_realpath TEXT NOT NULL UNIQUE,
  git_common_dir_realpath TEXT,
  is_git_repo INTEGER NOT NULL DEFAULT 0 CHECK (is_git_repo IN (0, 1)),
  protected_branches_json TEXT NOT NULL DEFAULT '["main","master"]',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  run_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
  workflow_id TEXT NOT NULL,
  lane TEXT NOT NULL CHECK (lane IN ('draft', 'integrate')),
  isolation_mode TEXT NOT NULL CHECK (isolation_mode IN ('in-place-draft', 'in-place-audited', 'hermetic-worktree')),
  risk_tier TEXT NOT NULL DEFAULT 'standard' CHECK (risk_tier IN ('low', 'standard', 'high')),
  peak_risk_tier TEXT NOT NULL DEFAULT 'standard' CHECK (peak_risk_tier IN ('low', 'standard', 'high')),
  status TEXT NOT NULL CHECK (status IN ('active', 'awaiting_human', 'completed', 'aborted')),
  claim_epoch INTEGER NOT NULL DEFAULT 1,
  owner_pid INTEGER,
  owner_start_time TEXT,
  base_ref_oid TEXT,
  policy_ref_oid TEXT,
  parent_run_id TEXT,
  files_read_json TEXT NOT NULL DEFAULT '[]',
  files_modified_json TEXT NOT NULL DEFAULT '[]',
  verified_commands_json TEXT NOT NULL DEFAULT '[]',
  dead_ends_json TEXT NOT NULL DEFAULT '[]',
  edit_counts_json TEXT NOT NULL DEFAULT '{}',
  last_failure_fingerprint TEXT,
  stagnation_count INTEGER NOT NULL DEFAULT 0,
  hypothesis_reset_used INTEGER NOT NULL DEFAULT 0 CHECK (hypothesis_reset_used IN (0, 1)),
  active_hypothesis TEXT,
  graph_override_json TEXT NOT NULL DEFAULT '{}',
  session_key TEXT,
  last_post_hook_at TEXT,
  frozen_snapshot_json TEXT NOT NULL DEFAULT '{}',
  rewind_epoch INTEGER NOT NULL DEFAULT 0,
  fact_epoch_floors_json TEXT NOT NULL DEFAULT '{}',
  node_retries_json TEXT NOT NULL DEFAULT '{}',
  scoped_paths_json TEXT NOT NULL DEFAULT '[]',
  worktree_path TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS run_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  event_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS facts (
  fact_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
  run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  subject TEXT NOT NULL,
  verdict TEXT NOT NULL CHECK (verdict IN ('verified', 'degraded', 'failed', 'unavailable')),
  lane TEXT NOT NULL CHECK (lane IN ('draft', 'integrate')),
  isolation_mode TEXT NOT NULL,
  scope_mode TEXT NOT NULL CHECK (scope_mode IN ('exclude-non-code', 'transitive-cone', 'narrow-glob')),
  epoch_json TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  artifacts_json TEXT NOT NULL DEFAULT '[]',
  proof_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS step_receipts (
  step_key TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  fact_id TEXT NOT NULL REFERENCES facts(fact_id) ON DELETE CASCADE,
  verdict TEXT NOT NULL CHECK (verdict IN ('verified', 'degraded', 'failed', 'unavailable')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS authorities (
  authority_id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('waiver', 'approval', 'policy_edit', 'session')),
  workspace_id TEXT REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
  run_id TEXT,
  nonce TEXT NOT NULL UNIQUE,
  scope_json TEXT NOT NULL,
  issued_by TEXT NOT NULL,
  consumed_at TEXT,
  revoked_at TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK (kind = 'session' OR workspace_id IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS interrupts (
  interrupt_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
  run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('waiver', 'tests_deleted', 'verifier_modified', 'split_drop_failing', 'stagnation', 'approval')),
  short_code TEXT NOT NULL UNIQUE,
  dedup_key TEXT NOT NULL,
  challenge_tuple_json TEXT NOT NULL,
  machine_truth_json TEXT NOT NULL,
  ai_claim_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'denied', 'expired')),
  resolved_authority_id TEXT REFERENCES authorities(authority_id),
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS signals (
  signal_key TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(workspace_id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  last_run_id TEXT,
  promoted_at TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rules (
  rule_id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('global', 'workspace', 'run')),
  workspace_id TEXT,
  run_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('require_read', 'require_check', 'require_skill', 'forbid_target', 'require_approval', 'warn_only', 'bounded_loop')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  target TEXT NOT NULL DEFAULT '*',
  requirement TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL DEFAULT 'deny' CHECK (outcome IN ('deny', 'warn', 'require_approval')),
  source_quote TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  origin TEXT NOT NULL DEFAULT 'local',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS explicit_assets (
  asset_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('skill', 'mcp', 'script', 'doc')),
  scope TEXT NOT NULL DEFAULT 'workspace' CHECK (scope IN ('global', 'workspace', 'run')),
  workspace_id TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  target TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS draft_proposals (
  proposal_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('rule', 'asset', 'team_config')),
  scope TEXT NOT NULL DEFAULT 'workspace' CHECK (scope IN ('global', 'workspace', 'run')),
  workspace_id TEXT,
  run_id TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL DEFAULT '{}',
  source_quote TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'discarded')),
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_workspace_roots_git ON workspace_roots(git_common_dir_realpath);
CREATE INDEX IF NOT EXISTS idx_runs_workspace_status ON runs(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_run_events_run_seq ON run_events(run_id, seq);
CREATE INDEX IF NOT EXISTS idx_facts_run_type ON facts(run_id, type, lane);
CREATE INDEX IF NOT EXISTS idx_interrupts_pending ON interrupts(run_id, status, dedup_key);
CREATE INDEX IF NOT EXISTS idx_rules_scope_ws ON rules(scope, workspace_id, enabled);
CREATE INDEX IF NOT EXISTS idx_assets_ws ON explicit_assets(workspace_id, kind);
CREATE INDEX IF NOT EXISTS idx_proposals_status ON draft_proposals(status, workspace_id);
`;

const BACKOFF_SCHEDULE_MS = [25, 50, 100, 200];
const MAX_OPEN_ATTEMPTS = 10;

export function canonicalJson(value) {
  if (value === null || value === undefined) return 'null';
  const type = typeof value;
  if (type === 'boolean' || type === 'number') {
    return Number.isFinite(value) || type === 'boolean' ? JSON.stringify(value) : 'null';
  }
  if (type === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    const parts = [];
    for (let i = 0; i < value.length; i += 1) {
      parts.push(canonicalJson(value[i]));
    }
    return '[' + parts.join(',') + ']';
  }
  if (type === 'object') {
    const keys = Object.keys(value).sort(compareLex);
    const parts = [];
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      if (!Object.hasOwn(value, k)) continue;
      if (value[k] === undefined) continue;
      parts.push(JSON.stringify(k) + ':' + canonicalJson(value[k]));
    }
    return '{' + parts.join(',') + '}';
  }
  return 'null';
}

export function normalizeRow(row) {
  if (!row || typeof row !== 'object') return null;
  const out = {};
  for (const key of Object.keys(row)) if (Object.hasOwn(row, key)) out[key] = row[key];
  return out;
}

export function resolvePfHome(env = process.env) {
  const configured = env && Object.hasOwn(env, 'PF_HOME') ? env.PF_HOME : undefined;
  if (typeof configured === 'string' && configured.trim().length > 0) return path.resolve(configured.trim());
  return path.join(os.homedir(), '.project-forge');
}

function isSqliteBusyError(err) {
  if (!err) return false;
  const code = Object.hasOwn(err, 'errcode') ? err.errcode : undefined;
  if (code === 5 || code === 6) return true;
  const msg = String(err.message ?? err).toUpperCase();
  return msg.includes('SQLITE_BUSY') || msg.includes('SQLITE_LOCKED') || msg.includes('DATABASE IS LOCKED');
}

export async function openDbWithBackoff(dbPath, opts = {}) {
  const maxAttempts = Math.max(1, Number(opts.maxAttempts ?? MAX_OPEN_ATTEMPTS));
  const mod = await import('node:sqlite');
  const SqliteDb = mod.Database ?? mod.DatabaseSync;
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  let lastErr = null;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let db = null;
    try {
      db = new SqliteDb(dbPath, { timeout: 250 });
      db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');
      return db;
    } catch (err) {
      lastErr = err;
      if (db) { try { db.close(); } catch {} }
      if (!isSqliteBusyError(err) || attempt + 1 >= maxAttempts) throw err;
      const base = BACKOFF_SCHEDULE_MS[Math.min(attempt, BACKOFF_SCHEDULE_MS.length - 1)];
      const jitter = Math.floor(Math.random() * Math.max(5, Math.floor(base / 2)));
      await delayMs(base + jitter);
    }
  }
  throw lastErr ?? new Error('Failed to open SQLite database');
}

function migrateStoreSchema(db) {
  const cols = new Set(db.prepare('PRAGMA table_info(runs)').all().map((r) => String(r.name)));
  if (!cols.has('session_key')) db.exec('ALTER TABLE runs ADD COLUMN session_key TEXT');
  if (!cols.has('last_post_hook_at')) db.exec('ALTER TABLE runs ADD COLUMN last_post_hook_at TEXT');
  if (!cols.has('frozen_snapshot_json')) db.exec("ALTER TABLE runs ADD COLUMN frozen_snapshot_json TEXT NOT NULL DEFAULT '{}'");
  if (!cols.has('rewind_epoch')) db.exec('ALTER TABLE runs ADD COLUMN rewind_epoch INTEGER NOT NULL DEFAULT 0');
  if (!cols.has('fact_epoch_floors_json')) db.exec("ALTER TABLE runs ADD COLUMN fact_epoch_floors_json TEXT NOT NULL DEFAULT '{}'");
  if (!cols.has('node_retries_json')) db.exec("ALTER TABLE runs ADD COLUMN node_retries_json TEXT NOT NULL DEFAULT '{}'");
  if (!cols.has('scoped_paths_json')) db.exec("ALTER TABLE runs ADD COLUMN scoped_paths_json TEXT NOT NULL DEFAULT '[]'");
  if (!cols.has('worktree_path')) db.exec('ALTER TABLE runs ADD COLUMN worktree_path TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS idx_runs_workspace_session ON runs(workspace_id, session_key, status)');
}

export async function openStore(pfHome) {
  const resolvedHome = pfHome ? path.resolve(pfHome) : resolvePfHome();
  fs.mkdirSync(resolvedHome, { recursive: true });
  const dbPath = path.join(resolvedHome, 'kernel.sqlite');
  const db = await openDbWithBackoff(dbPath);
  const store = {
    db,
    pfHome: resolvedHome,
    dbPath,
    txDepth: 0,
  };
  withImmediateTx(store, () => {
    db.exec(SCHEMA_SQL);
    migrateStoreSchema(db);
  });
  return store;
}

export function withImmediateTx(store, fn) {
  if (!store || !store.db) {
    throw new Error('withImmediateTx requires a valid StoreHandle');
  }
  const depth = store.txDepth ?? 0;
  if (depth === 0) {
    store.db.exec('BEGIN IMMEDIATE');
    store.txDepth = 1;
    try {
      const result = fn();
      store.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        store.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure when connection already aborted transaction.
      }
      throw err;
    } finally {
      store.txDepth = 0;
    }
  }

  const sp = `sp_${depth}`;
  store.db.exec(`SAVEPOINT ${sp}`);
  store.txDepth = depth + 1;
  try {
    const result = fn();
    store.db.exec(`RELEASE SAVEPOINT ${sp}`);
    return result;
  } catch (err) {
    try {
      store.db.exec(`ROLLBACK TO SAVEPOINT ${sp}`);
      store.db.exec(`RELEASE SAVEPOINT ${sp}`);
    } catch {
      // Ignore savepoint rollback failure if parent transaction aborted.
    }
    throw err;
  } finally {
    store.txDepth = depth;
  }
}

function computeEventHash(runId, kind, payloadJson, prevHash, createdAt) {
  return sha256Hex(canonicalJson({ runId, kind, payloadJson, prevHash, createdAt }));
}

export function appendRunEvent(store, runId, kind, payload = {}) {
  return withImmediateTx(store, () => {
    const prevRow = normalizeRow(
      store.db
        .prepare('SELECT event_hash FROM run_events WHERE run_id = ? ORDER BY seq DESC LIMIT 1')
        .get(runId)
    );
    const prevHash = prevRow && Object.hasOwn(prevRow, 'event_hash') ? String(prevRow.event_hash) : 'GENESIS';
    const createdAt = new Date().toISOString();
    const payloadJson = canonicalJson(payload ?? {});
    const eventHash = computeEventHash(runId, kind, payloadJson, prevHash, createdAt);
    const info = store.db
      .prepare(
        'INSERT INTO run_events(run_id, kind, payload_json, prev_hash, event_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(runId, kind, payloadJson, prevHash, eventHash, createdAt);
    return {
      seq: Number(info.lastInsertRowid),
      eventHash,
    };
  });
}

export function verifyRunEventChain(store, runId) {
  const rows = store.db
    .prepare(
      'SELECT seq, run_id, kind, payload_json, prev_hash, event_hash, created_at FROM run_events WHERE run_id = ? ORDER BY seq ASC'
    )
    .all(runId);

  let expectedPrev = 'GENESIS';
  for (let i = 0; i < rows.length; i += 1) {
    const row = normalizeRow(rows[i]);
    if (!row) continue;
    const seq = Number(row.seq);
    if (row.prev_hash !== expectedPrev) {
      return { ok: false, brokenSeq: seq };
    }
    const expectedHash = computeEventHash(
      String(row.run_id),
      String(row.kind),
      String(row.payload_json),
      expectedPrev,
      String(row.created_at)
    );
    if (row.event_hash !== expectedHash) {
      return { ok: false, brokenSeq: seq };
    }
    expectedPrev = expectedHash;
  }
  return { ok: true };
}

export function recordSignal(store, workspaceId, signalKey, category, runId, payload = {}) {
  return withImmediateTx(store, () => {
    const now = new Date().toISOString();
    const payloadJson = canonicalJson(payload ?? {});
    const existing = normalizeRow(
      store.db
        .prepare('SELECT count, promoted_at FROM signals WHERE signal_key = ?')
        .get(signalKey)
    );
    if (existing && Object.hasOwn(existing, 'count')) {
      const nextCount = Number(existing.count) + 1;
      store.db
        .prepare(
          'UPDATE signals SET count = ?, category = ?, last_run_id = ?, payload_json = ?, updated_at = ? WHERE signal_key = ?'
        )
        .run(nextCount, category, runId ?? null, payloadJson, now, signalKey);
      return {
        count: nextCount,
        shouldPromote: nextCount >= 2 && existing.promoted_at === null,
      };
    }
    store.db
      .prepare(
        'INSERT INTO signals(signal_key, workspace_id, category, count, last_run_id, promoted_at, payload_json, updated_at) VALUES (?, ?, ?, 1, ?, NULL, ?, ?)'
      )
      .run(signalKey, workspaceId, category, runId ?? null, payloadJson, now);
    return {
      count: 1,
      shouldPromote: false,
    };
  });
}

export function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export function syncAttachedRootsIndex(store) {
  const rows = store.db
    .prepare(
      `SELECT r.root_id, r.workspace_id, r.root_realpath, r.git_common_dir_realpath, r.is_git_repo,
              r.protected_branches_json, w.name, w.mode, w.maturity_level, w.default_lane
       FROM workspace_roots r
       JOIN workspaces w ON w.workspace_id = r.workspace_id
       ORDER BY r.root_realpath ASC`
    )
    .all();

  const roots = rows.map((raw) => {
    const r = normalizeRow(raw);
    return {
      rootId: r.root_id,
      workspaceId: r.workspace_id,
      rootRealpath: r.root_realpath,
      gitCommonDirRealpath: r.git_common_dir_realpath,
      isGitRepo: Number(r.is_git_repo) === 1,
      protectedBranches: JSON.parse(r.protected_branches_json || '["main","master"]'),
      name: r.name,
      mode: r.mode,
      maturityLevel: Number(r.maturity_level),
      defaultLane: r.default_lane,
    };
  });

  const indexPath = path.join(store.pfHome, 'attached-roots.json');
  writeJsonAtomic(indexPath, {
    version: 1,
    updatedAt: new Date().toISOString(),
    roots,
  });
  return indexPath;
}

export function computePolicyDigest({ mode, defaultLane, protectedBranches = ['main', 'master'], config = {} }) {
  const branches = Array.isArray(protectedBranches) && protectedBranches.length > 0 ? protectedBranches : ['main', 'master'];
  return sha256Hex(canonicalJson({ mode, defaultLane, protectedBranches: branches, config }));
}

export function getWorkspaceProtectedBranches(store, workspaceId) {
  const row = normalizeRow(
    store.db.prepare('SELECT protected_branches_json FROM workspace_roots WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 1').get(workspaceId)
  );
  const parsed = parseJson(row?.protected_branches_json, null);
  return Array.isArray(parsed) && parsed.length > 0 ? parsed : ['main', 'master'];
}

export function updateWorkspaceConfig(store, workspaceId, patchFnOrObj) {
  return withImmediateTx(store, () => {
    const ws = normalizeRow(store.db.prepare('SELECT * FROM workspaces WHERE workspace_id = ?').get(workspaceId));
    if (!ws) return null;
    const rawCfg = parseJson(ws.config_json, {});
    const baseCfg = isPlainObj(rawCfg) ? { ...rawCfg } : {};
    const patchRes = typeof patchFnOrObj === 'function'
      ? patchFnOrObj({ ws, config: baseCfg })
      : (patchFnOrObj || {});
    const nextCfg = isPlainObj(patchRes?.config) ? patchRes.config : baseCfg;
    const nextMode = patchRes?.mode === 'team' || patchRes?.mode === 'solo' ? patchRes.mode : ws.mode;
    const nextLane = patchRes?.defaultLane === 'integrate' || patchRes?.defaultLane === 'draft' ? patchRes.defaultLane : ws.default_lane;
    const protectedBranches = Array.isArray(patchRes?.protectedBranches) && patchRes.protectedBranches.length > 0
      ? patchRes.protectedBranches
      : getWorkspaceProtectedBranches(store, workspaceId);
    const policyDigest = computePolicyDigest({ mode: nextMode, defaultLane: nextLane, protectedBranches, config: nextCfg });
    const now = new Date().toISOString();
    store.db.prepare('UPDATE workspaces SET mode = ?, default_lane = ?, config_json = ?, policy_digest = ?, updated_at = ? WHERE workspace_id = ?')
      .run(nextMode, nextLane, canonicalJson(nextCfg), policyDigest, now, workspaceId);
    return { workspaceId, mode: nextMode, defaultLane: nextLane, config: nextCfg, policyDigest };
  });
}

export function attachWorkspaceRoot(store, params) {
  const rootRealpath = String(params?.rootRealpath || '');
  if (!rootRealpath) throw new Error('rootRealpath is required');
  const name = String(params.name || path.basename(rootRealpath) || 'workspace');
  const gitCommonDir = params.gitCommonDirRealpath || null;
  const isGitRepo = params.isGitRepo ? 1 : 0;
  const mode = params.mode === 'team' ? 'team' : 'solo';
  const defaultLane = params.defaultLane === 'integrate' ? 'integrate' : 'draft';
  const config = params.config && typeof params.config === 'object' ? params.config : {};
  const protectedBranches = Array.isArray(params.protectedBranches) && params.protectedBranches.length > 0
    ? params.protectedBranches
    : ['main', 'master'];

  return withImmediateTx(store, () => {
    const existingRoot = normalizeRow(
      store.db.prepare('SELECT root_id, workspace_id FROM workspace_roots WHERE root_realpath = ?').get(rootRealpath)
    );
    const now = new Date().toISOString();
    const policyDigest = computePolicyDigest({ mode, defaultLane, protectedBranches, config });

    if (existingRoot) {
      store.db
        .prepare('UPDATE workspaces SET name = ?, config_json = ?, policy_digest = ?, updated_at = ? WHERE workspace_id = ?')
        .run(name, canonicalJson(config), policyDigest, now, existingRoot.workspace_id);
      store.db
        .prepare('UPDATE workspace_roots SET git_common_dir_realpath = ?, is_git_repo = ? WHERE root_id = ?')
        .run(gitCommonDir, isGitRepo, existingRoot.root_id);
      syncAttachedRootsIndex(store);
      return { workspaceId: existingRoot.workspace_id, rootId: existingRoot.root_id, rootRealpath, attached: true, existing: true };
    }

    const workspaceId = typeof params.workspaceId === 'string' && params.workspaceId.trim().length > 0
      ? params.workspaceId.trim()
      : `ws_${sha256Hex(gitCommonDir || rootRealpath).slice(0, 16)}`;
    const rootId = `rt_${sha256Hex(rootRealpath).slice(0, 16)}`;
    const existingWs = normalizeRow(
      store.db.prepare('SELECT workspace_id FROM workspaces WHERE workspace_id = ?').get(workspaceId)
    );
    if (!existingWs) {
      store.db
        .prepare(
          'INSERT INTO workspaces(workspace_id, name, mode, maturity_level, default_lane, policy_ref_oid, policy_digest, config_json, created_at, updated_at) VALUES (?, ?, ?, 1, ?, NULL, ?, ?, ?, ?)'
        )
        .run(workspaceId, name, mode, defaultLane, policyDigest, canonicalJson(config), now, now);
    }
    store.db
      .prepare(
        'INSERT INTO workspace_roots(root_id, workspace_id, root_realpath, git_common_dir_realpath, is_git_repo, protected_branches_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(rootId, workspaceId, rootRealpath, gitCommonDir, isGitRepo, canonicalJson(protectedBranches), now);
    syncAttachedRootsIndex(store);
    return { workspaceId, rootId, rootRealpath, attached: true, existing: false };
  });
}

export function detachWorkspaceRoot(store, rootRealpath) {
  const target = String(rootRealpath || '');
  const result = withImmediateTx(store, () => {
    const rootRow = normalizeRow(
      store.db.prepare('SELECT root_id, workspace_id FROM workspace_roots WHERE root_realpath = ?').get(target)
    );
    if (!rootRow) return { detached: false, reason: 'Workspace root not attached' };
    store.db.prepare('DELETE FROM workspace_roots WHERE root_id = ?').run(rootRow.root_id);
    const remaining = normalizeRow(
      store.db.prepare('SELECT COUNT(*) AS cnt FROM workspace_roots WHERE workspace_id = ?').get(rootRow.workspace_id)
    );
    if (!remaining || Number(remaining.cnt) === 0) {
      store.db.prepare('DELETE FROM workspaces WHERE workspace_id = ?').run(rootRow.workspace_id);
      try {
        fs.rmSync(path.join(store.pfHome, 'workspaces', rootRow.workspace_id), { recursive: true, force: true });
      } catch {
        // Ignore absent workspace directory.
      }
    }
    syncAttachedRootsIndex(store);
    return { detached: true, workspaceId: rootRow.workspace_id, rootRealpath: target };
  });
  try {
    store.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Ignore checkpoint error.
  }
  return result;
}

export function listWorkspaces(store) {
  const rows = store.db
    .prepare(
      'SELECT r.root_id, r.workspace_id, r.root_realpath, r.is_git_repo, w.name, w.mode, w.default_lane FROM workspace_roots r JOIN workspaces w ON w.workspace_id = r.workspace_id ORDER BY r.root_realpath ASC'
    )
    .all();
  return rows.map((r) => normalizeRow(r));
}

export function closeStore(store, opts = {}) {
  if (!store || !store.db) return;
  if (opts && opts.checkpoint === true) {
    try {
      store.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // Ignore checkpoint error if already closed or read-only.
    }
  }
  try {
    store.db.close();
  } catch {
    // Ignore double-close.
  }
}
