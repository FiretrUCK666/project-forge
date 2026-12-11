// Cohesive kernel helpers for multi-session role binding, frontmatter skill->doc->check
// chain expansion, orient compaction resilience, and artifact byte-range merging. Zero regex.

import fs from 'node:fs';
import path from 'node:path';
import { isPlainObj, isSafeId, makeErr, parseJson, readJsonSafe, sha256Hex, toPosix } from './primitives.mjs';
import { resolvePortableSkill } from './doc-delivery.mjs';
import { normalizeRow } from './store.mjs';

const VALID_ROLES = new Set(['coordinator', 'implementer', 'reviewer', 'solo']);
const MAX_CHAIN_DEPTH = 3, MAX_CHAIN_SKILLS = 16, MAX_CHAIN_DOCS = 32, MAX_CHAIN_CHECKS = 16;

export function findActiveRunBySession(dbOrStore, workspaceId, sessionKey = null) {
  const db = dbOrStore?.db || dbOrStore;
  if (!db || !workspaceId) return { run: null, boundRole: null, ambiguous: false, activeCount: 0 };
  const rows = db.prepare('SELECT * FROM runs WHERE workspace_id = ? AND status IN (?, ?) ORDER BY updated_at DESC').all(workspaceId, 'active', 'awaiting_human').map(normalizeRow);
  const sk = typeof sessionKey === 'string' && sessionKey.trim().length > 0 ? sessionKey.trim() : null;
  if (sk) {
    for (const r of rows) {
      const snap = parseJson(r.frozen_snapshot_json, {});
      if (r.session_key === sk || Object.hasOwn(snap?.sessionBindings || {}, sk)) {
        return { run: r, boundRole: snap?.sessionBindings?.[sk]?.role || (r.session_key === sk ? 'solo' : null), ambiguous: false, activeCount: rows.length };
      }
    }
  }
  if (rows.length === 1) return { run: rows[0], boundRole: null, ambiguous: false, activeCount: 1 };
  if (rows.length > 1) return { run: null, boundRole: null, ambiguous: true, activeCount: rows.length };
  return { run: null, boundRole: null, ambiguous: false, activeCount: 0 };
}

export function applySessionBinding(frozenSnap, sessionKey, role, nowIso = new Date().toISOString()) {
  const snap = isPlainObj(frozenSnap) ? frozenSnap : {};
  const sk = typeof sessionKey === 'string' && sessionKey.trim().length > 0 ? sessionKey.trim() : null;
  if (!sk || !VALID_ROLES.has(role)) return { ok: true, frozenSnap: snap, changed: false };
  const bindings = isPlainObj(snap.sessionBindings) ? snap.sessionBindings : {};
  const existing = bindings[sk];
  if (existing?.role === 'reviewer' && (role === 'implementer' || role === 'coordinator')) {
    return { ok: false, error: ['PF_E_ROLE_REBIND_DENIED', 'Session bound as reviewer cannot rebind to implementer/coordinator', 'Start a new run or bind an independent implementer session.'] };
  }
  if (existing?.role === 'implementer' && role === 'reviewer') {
    return { ok: false, error: ['PF_E_ROLE_REBIND_DENIED', 'Session bound as implementer cannot rebind to reviewer', 'Delegate review to an independent reviewer session.'] };
  }
  if (existing?.role === role) return { ok: true, frozenSnap: snap, changed: false };
  return { ok: true, frozenSnap: { ...snap, sessionBindings: { ...bindings, [sk]: { role, boundAt: existing?.boundAt || nowIso } } }, changed: true };
}

export function requiresCoordinatorIsolation(spec, frozenSnap) {
  if (spec?.strictRoleIsolation === true) return true;
  if (Object.values(spec?.nodes || {}).some((n) => n?.requireDistinctSession === true && (n?.sandboxMode === 'sandbox-write' || n?.role === 'implementer'))) return true;
  return isPlainObj(frozenSnap?.sessionBindings) && Object.values(frozenSnap.sessionBindings).some((b) => b?.role === 'implementer');
}

const isTokenChar = (c, allowColon) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 45 || c === 95 || c === 46 || (allowColon && c === 58);

export function isSafeDerivedCheckRef(raw) {
  const s = String(raw ?? '').trim();
  if (!s || s.length > 128) return false;
  if (s.startsWith('slot:')) {
    const slotName = s.slice(5).trim();
    if (!isSafeId(slotName)) return false;
    for (let i = 0; i < slotName.length; i += 1) if (!isTokenChar(slotName.charCodeAt(i), false)) return false;
    return true;
  }
  for (let i = 0; i < s.length; i += 1) if (!isTokenChar(s.charCodeAt(i), true)) return false;
  return s.includes('.');
}

function isSafeDerivedDocRef(raw) {
  const s = String(raw ?? '').trim();
  if (!s || s.length > 240 || s.includes('\0') || s.includes('\\')) return false;
  const lower = s.toLowerCase();
  if (lower.includes('%2e') || lower.includes('%2f') || lower.includes('%5c')) return false;
  const base = s.endsWith('#full') ? s.slice(0, -5) : s;
  if (!base) return false;
  const body = base.startsWith('skill://') ? base.slice(8) : base;
  if (base.startsWith('/') || body.startsWith('/') || body.includes(':')) return false;
  return toPosix(body).split('/').every((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
}

const toStrList = (v) => (Array.isArray(v) ? v : (typeof v === 'string' ? [v] : []));

export function expandFrontmatterChains({ store, pfHome, wsRoot, workspaceId, resolvedSkills = [] } = {}) {
  const queue = (Array.isArray(resolvedSkills) ? resolvedSkills : []).map((sk) => ({ sk, depth: 0 }));
  const seenSkills = new Set(), seenDocs = new Set(), seenChecks = new Set();
  const derivedRules = [], violations = [], extraSkillIds = [];
  while (queue.length > 0 && seenSkills.size < MAX_CHAIN_SKILLS) {
    const { sk, depth } = queue.shift();
    if (!sk?.skillId || seenSkills.has(sk.skillId) || depth > MAX_CHAIN_DEPTH) continue;
    seenSkills.add(sk.skillId);
    const fm = isPlainObj(sk.fm?.frontmatter) ? sk.fm.frontmatter : {};
    const sidecar = pfHome && isSafeId(sk.skillId) ? readJsonSafe(path.join(pfHome, 'sidecars', `${sk.skillId}.pf.json`), {}) : {};
    for (const rawDoc of [...toStrList(fm.requiresDocs), ...toStrList(sidecar?.requiresDocs)]) {
      if (seenDocs.size >= MAX_CHAIN_DOCS) break;
      const docRef = String(rawDoc ?? '').trim();
      if (!docRef) continue;
      if (!isSafeDerivedDocRef(docRef)) { violations.push({ kind: 'requiresDocs', skillId: sk.skillId, value: docRef, code: 'PF_E_PATH_TRAVERSAL' }); continue; }
      if (seenDocs.has(docRef)) continue;
      seenDocs.add(docRef);
      derivedRules.push({
        ruleId: `derived:doc:${sk.skillId}:${sha256Hex(docRef).slice(0, 8)}`, scope: 'run', workspaceId: workspaceId ?? null,
        kind: 'require_read', phase: 'before_edit', target: '**/*', requirement: docRef, outcome: 'deny', enabled: true,
        origin: 'derived', sourceQuote: `skill:${sk.skillId}`, title: `技能 ${sk.skillId} 前置必读 ${docRef}`, description: '',
      });
    }
    for (const rawChk of [...toStrList(fm.requiresChecks), ...toStrList(sidecar?.requiresChecks)]) {
      if (seenChecks.size >= MAX_CHAIN_CHECKS) break;
      const chkRef = String(rawChk ?? '').trim();
      if (!chkRef) continue;
      if (!isSafeDerivedCheckRef(chkRef)) { violations.push({ kind: 'requiresChecks', skillId: sk.skillId, value: chkRef, code: 'PF_E_INVALID_SKILL_CHECK' }); continue; }
      if (seenChecks.has(chkRef)) continue;
      seenChecks.add(chkRef);
      derivedRules.push({
        ruleId: `derived:check:${sk.skillId}:${sha256Hex(chkRef).slice(0, 8)}`, scope: 'run', workspaceId: workspaceId ?? null,
        kind: 'require_check', phase: 'before_land', target: '**/*', requirement: chkRef, outcome: 'deny', enabled: true,
        origin: 'derived', sourceQuote: `skill:${sk.skillId}`, title: `技能 ${sk.skillId} 前置检查 ${chkRef}`, description: '',
      });
    }
    if (depth < MAX_CHAIN_DEPTH) {
      for (const rawChild of [...toStrList(fm.requiresSkills), ...toStrList(sidecar?.requiresSkills)]) {
        if (seenSkills.size + queue.length >= MAX_CHAIN_SKILLS) break;
        const childId = String(rawChild ?? '').trim();
        if (!childId || !isSafeId(childId) || seenSkills.has(childId)) continue;
        const childHit = resolvePortableSkill(store, pfHome, wsRoot, childId, workspaceId);
        if (childHit && !childHit.digestMismatch) { extraSkillIds.push(childHit.skillId); queue.push({ sk: childHit, depth: depth + 1 }); }
      }
    }
  }
  return { derivedRules, violations, extraSkillIds };
}

export function mergeReadIntervals(existingRanges = [], start = 0, end = 0, totalBytes = 0) {
  const tot = Math.max(0, Number(totalBytes) || 0);
  const s0 = Math.max(0, Math.min(Math.floor(Number(start) || 0), tot)), e0 = Math.max(s0, Math.min(Math.floor(Number(end) || 0), tot));
  const items = [];
  for (const r of Array.isArray(existingRanges) ? existingRanges : []) {
    if (Array.isArray(r) && r.length === 2) {
      const s = Math.max(0, Math.min(Number(r[0]) || 0, tot)), e = Math.max(s, Math.min(Number(r[1]) || 0, tot));
      if (e > s) items.push([s, e]);
    }
  }
  if (e0 > s0) items.push([s0, e0]);
  items.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const [s, e] of items) {
    if (merged.length === 0 || s > merged[merged.length - 1][1]) merged.push([s, e]);
    else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
  }
  const coveredBytes = merged.reduce((sum, [s, e]) => sum + (e - s), 0);
  return { ranges: merged, coveredBytes, totalBytes: tot, coverageRatio: tot > 0 ? Number((coveredBytes / tot).toFixed(4)) : 1, fullRead: tot === 0 ? true : coveredBytes >= tot };
}

export function canEmitCompactOrient(frozenSnap, sessionKey, docDigest, currentSeq, nowMs, rewindEpoch, stagnationCount) {
  const entry = frozenSnap?.orientDelivered?.[sessionKey || '_default'];
  if (!entry || entry.docDigest !== docDigest || Number(stagnationCount || 0) !== 0) return false;
  if (Number(entry.rewindEpoch || 0) !== Number(rewindEpoch || 0) || Number(entry.compactionEpoch || 0) !== Number(frozenSnap?.compactionEpoch || 0)) return false;
  return (Number(currentSeq || 0) - Number(entry.atSeq || 0)) < 6 && (nowMs - Number(entry.atMs || 0)) < 180_000;
}

export const assertValidDerivedCheckRef = (raw) => { if (!isSafeDerivedCheckRef(raw)) throw makeErr('PF_E_INVALID_SKILL_CHECK', `Unsafe derived check reference: ${String(raw)}`); };
