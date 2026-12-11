// Shared zero-regex, zero-dependency kernel primitives: object/path/hex guards,
// safe JSON readers, SHA-256 hashing, deterministic sorting, and argv helpers.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const isPlainObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const isPlainObject = isPlainObj;
export const toPosix = (p) => String(p ?? '').replaceAll('\\', '/');
export const compareLex = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const delayMs = (ms, opts = {}) => new Promise((resolve) => {
  const t = setTimeout(resolve, Math.max(0, Number(ms) || 0));
  if (opts?.unref && typeof t.unref === 'function') t.unref();
});
export const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const SHELL_META_TOKENS = Object.freeze([';', '|', '&', '`', '$(', '>', '<', '\n', '\r', '\0']);

export function isPathInside(rootDir, targetPath, opts = {}) {
  let cand = String(targetPath ?? '');
  let base = String(rootDir ?? '');
  if (opts?.realpath) {
    const safeReal = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
    cand = safeReal(cand);
    base = safeReal(base);
    if (process.platform === 'win32') { cand = cand.toLowerCase(); base = base.toLowerCase(); }
  }
  if (cand === base) return true;
  const rel = path.relative(base, cand);
  if (!rel) return true;
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !rel.startsWith('../') && !path.isAbsolute(rel);
}

export function makeError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}
export const makeErr = makeError;

export function parseJson(raw, fallback = null) {
  if (typeof raw !== 'string' && !Buffer.isBuffer(raw)) return fallback;
  const text = String(raw);
  if (text.length === 0) return fallback;
  try { return JSON.parse(text) ?? fallback; } catch { return fallback; }
}

export function readJsonSafe(filePath, fallback = null) {
  if (!filePath || !fs.existsSync(filePath)) return fallback;
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')) ?? fallback; } catch { return fallback; }
}

export function sha256Hex(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function isLowerHex64(s) {
  if (typeof s !== 'string' || s.length !== 64) return false;
  for (let i = 0; i < 64; i += 1) {
    const c = s.charCodeAt(i);
    if (!((c >= 48 && c <= 57) || (c >= 97 && c <= 102))) return false;
  }
  return true;
}

export function safeUsername() {
  try {
    const u = os.userInfo()?.username;
    if (typeof u === 'string' && u.length > 0) return u;
  } catch {}
  return process.env.USERNAME || process.env.USER || 'user';
}

export const isSafeId = (id) =>
  typeof id === 'string' && id.length > 0 && id !== '.' && id !== '..'
  && !id.includes('/') && !id.includes('\\') && !id.includes('\0');

export function tokenizeArgs(rawCmd) {
  const parts = [];
  let cur = '';
  let quote = null;
  for (const ch of String(rawCmd ?? '').trim()) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ' ' || ch === '\t') {
      if (cur) { parts.push(cur); cur = ''; }
    } else {
      cur += ch;
    }
  }
  if (cur) parts.push(cur);
  return parts;
}

export function assertSafeSlotCmd(cmd) {
  const txt = Array.isArray(cmd) ? cmd.join(' ') : (isPlainObj(cmd) ? [cmd.command, ...(cmd.args || [])].join(' ') : String(cmd ?? ''));
  for (const s of SHELL_META_TOKENS) {
    if (txt.includes(s)) throw makeError('PF_E_INVALID_SLOT_CMD', `Unsafe shell token in slot command: ${s}`);
  }
}
