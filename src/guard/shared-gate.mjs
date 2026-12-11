// Host-neutral <10ms fast workspace gate, tool-name normalization,
// shell tokenizer, bypass-flag detector, and glob lease matcher. Zero regex.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { toPosix } from '../kernel/primitives.mjs';
const READ_TOOLS = new Set(['read', 'read_file', 'readfile', 'file_read']);
const GIT_OPTS_WITH_ARG = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--attr-source']);
const POSIX_SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ash', 'ksh', 'sh.exe', 'bash.exe']);
const PWSH_SHELLS = new Set(['pwsh', 'pwsh.exe', 'powershell', 'powershell.exe']);
const CMD_SHELLS = new Set(['cmd', 'cmd.exe']);
const SHELL_SEPS = new Set([';', '&&', '||', '|', '&', '\n']);
const normKey = (p) => (process.platform === 'win32' ? path.resolve(String(p)).toLowerCase() : path.resolve(String(p)));

function safeRealpathSync(p) {
  const resolved = path.resolve(String(p));
  try { return fs.realpathSync(resolved); } catch { return resolved; }
}

function collectAncestors(realDir) {
  const out = [];
  for (let cur = realDir; ; ) {
    out.push(cur);
    const parent = path.dirname(cur);
    if (parent === cur) return out;
    cur = parent;
  }
}

function resolveGitCommonDirFast(realCwd) {
  for (let cur = realCwd; ; ) {
    const dotGit = path.join(cur, '.git');
    let stat = null;
    try { stat = fs.lstatSync(dotGit); } catch {}
    if (stat) {
      if (stat.isDirectory()) return safeRealpathSync(dotGit);
      if (stat.isFile()) {
        try {
          const line = fs.readFileSync(dotGit, 'utf8').split('\n')[0]?.trim() ?? '';
          if (line.toLowerCase().startsWith('gitdir:')) {
            const gitDir = safeRealpathSync(path.resolve(cur, line.slice(7).trim()));
            const commonFile = path.join(gitDir, 'commondir');
            if (fs.existsSync(commonFile)) {
              const rel = fs.readFileSync(commonFile, 'utf8').trim();
              if (rel) return safeRealpathSync(path.resolve(gitDir, rel));
            }
            return gitDir;
          }
        } catch { return null; }
      }
      return null;
    }
    const parent = path.dirname(cur);
    if (parent === cur) return null;
    cur = parent;
  }
}

function matchAttachedIndex(parsed, gitCommonDir, ancestors) {
  const gitKey = gitCommonDir ? normKey(gitCommonDir) : null;
  const ancKeys = new Set(ancestors.map(normKey));
  if (parsed && Array.isArray(parsed.roots)) {
    for (const e of parsed.roots) {
      if (!e || typeof e !== 'object') continue;
      if (gitKey && e.gitCommonDirRealpath && normKey(e.gitCommonDirRealpath) === gitKey) return { workspaceId: e.workspaceId, matchedRoot: e.rootRealpath ?? null };
      if (e.rootRealpath && ancKeys.has(normKey(e.rootRealpath))) return { workspaceId: e.workspaceId, matchedRoot: e.rootRealpath };
    }
    return null;
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    for (const [rawPath, wsVal] of Object.entries(parsed)) {
      if (rawPath === 'version' || rawPath === 'updatedAt') continue;
      const wsId = typeof wsVal === 'string' ? wsVal : wsVal?.workspaceId;
      if (!wsId) continue;
      const k = normKey(rawPath);
      if ((gitKey && k === gitKey) || ancKeys.has(k)) return { workspaceId: wsId, matchedRoot: rawPath };
    }
  }
  return null;
}

function querySqliteFallback(dbPath, gitCommonDir, realCwd, ancestors) {
  if (!fs.existsSync(dbPath)) return null;
  let db = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true, timeout: 50 });
    const row = db.prepare('SELECT workspace_id, root_realpath FROM workspace_roots WHERE git_common_dir_realpath = ? OR root_realpath = ? LIMIT 1')
      .get(gitCommonDir ?? '__none__', realCwd);
    if (row?.workspace_id) return { workspaceId: String(row.workspace_id), matchedRoot: row.root_realpath ?? realCwd };
    const ancStmt = db.prepare('SELECT workspace_id, root_realpath FROM workspace_roots WHERE root_realpath = ? LIMIT 1');
    for (let i = 1; i < ancestors.length; i += 1) {
      const hit = ancStmt.get(ancestors[i]);
      if (hit?.workspace_id) return { workspaceId: String(hit.workspace_id), matchedRoot: hit.root_realpath ?? ancestors[i] };
    }
    return null;
  } catch { return null; } finally { if (db) { try { db.close(); } catch {} } }
}

export function fastWorkspaceGate(cwdOrOpts, maybeOpts = {}) {
  const t0 = performance.now();
  const isObj = cwdOrOpts !== null && typeof cwdOrOpts === 'object';
  const cwd = isObj ? (cwdOrOpts.cwd ?? process.cwd()) : (cwdOrOpts ?? process.cwd());
  const opts = isObj ? cwdOrOpts : maybeOpts;
  const pfHome = opts.pfHome ?? opts.pfHomeDir ?? path.join(os.homedir(), '.project-forge');
  const pfBinPath = opts.pfBinPath ?? opts.pfEntryPath ?? null;
  const elapsed = () => Number((performance.now() - t0).toFixed(3));
  if (pfBinPath && !fs.existsSync(pfBinPath)) return { attached: false, exitCode: 0, reason: 'pf_not_installed', elapsedMs: elapsed() };
  const realCwd = safeRealpathSync(cwd);
  const ancestors = collectAncestors(realCwd);
  const gitCommonDir = resolveGitCommonDirFast(realCwd);
  const indexPath = path.join(pfHome, 'attached-roots.json');
  if (fs.existsSync(indexPath)) {
    try {
      const hit = matchAttachedIndex(JSON.parse(fs.readFileSync(indexPath, 'utf8')), gitCommonDir, ancestors);
      return { attached: Boolean(hit), workspaceId: hit?.workspaceId ?? null, matchedRoot: hit?.matchedRoot ?? null, source: 'index', exitCode: 0, elapsedMs: elapsed() };
    } catch {}
  }
  const dbHit = querySqliteFallback(path.join(pfHome, 'kernel.sqlite'), gitCommonDir, realCwd, ancestors);
  return { attached: Boolean(dbHit), workspaceId: dbHit?.workspaceId ?? null, matchedRoot: dbHit?.matchedRoot ?? null, source: 'sqlite', exitCode: 0, elapsedMs: elapsed() };
}

export function normalizeHostToolName(rawName) {
  const raw = String(rawName ?? '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (READ_TOOLS.has(lower)) return 'observed:read';
  if (lower.startsWith('mcp__')) {
    const rest = raw.slice(5);
    const sep = rest.indexOf('__');
    if (sep > 0 && sep < rest.length - 2) return `observed:mcp:${rest.slice(0, sep).toLowerCase()}/${rest.slice(sep + 2)}`;
  }
  if (lower.startsWith('mcp_') && !lower.startsWith('mcp__')) {
    const rest = raw.slice(4);
    const sep = rest.indexOf('_');
    if (sep > 0 && sep < rest.length - 1) return `observed:mcp:${rest.slice(0, sep).toLowerCase()}/${rest.slice(sep + 1)}`;
  }
  if (lower.startsWith('mcp:')) {
    const rest = raw.slice(4);
    const sep = rest.indexOf(':');
    if (sep > 0 && sep < rest.length - 1) return `observed:mcp:${rest.slice(0, sep).toLowerCase()}/${rest.slice(sep + 1)}`;
  }
  for (const d of ['/', '.']) {
    const idx = raw.indexOf(d);
    if (idx > 0 && idx < raw.length - 1) return `observed:mcp:${raw.slice(0, idx).toLowerCase()}/${raw.slice(idx + 1)}`;
  }
  return `observed:tool:${lower}`;
}

export function extractNormalizedToolCall(payload = {}) {
  const pre = payload?.preToolUse || payload?.tool_call || payload?.toolCall || null;
  const rawTool = String(payload?.tool_name ?? payload?.toolName ?? payload?.tool ?? pre?.toolName ?? pre?.name ?? '').trim();
  const toolInput = payload?.tool_input ?? payload?.toolInput ?? payload?.args ?? payload?.input ?? pre?.parameters ?? pre?.input ?? pre?.args ?? {};
  const sessionId = payload?.session_id ?? payload?.sessionId ?? payload?.conversation_id ?? payload?.conversationId ?? payload?.taskId ?? null;
  const tp = payload?.tool_profile;
  let profileKind = null, profileCmd = '', profilePaths = [];
  if (tp && typeof tp === 'object') {
    if (tp.kind === 'shell') { profileKind = 'shell'; profileCmd = String(tp.command ?? ''); }
    else if (tp.kind === 'file.read') { profileKind = 'read'; if (tp.path) profilePaths = [String(tp.path)]; }
    else if (tp.kind === 'file.modify') {
      profileKind = 'write';
      profilePaths = (Array.isArray(tp.operations) ? tp.operations : []).flatMap((op) => [op?.path, op?.from, op?.to].filter(Boolean).map(String));
    } else if (tp.kind === 'mcp') { profileKind = 'mcp'; }
  }
  return { rawTool, toolInput, sessionId, cwd: payload?.cwd ?? null, profileKind, profileCmd, profilePaths };
}

export function mapObservedTool(host, rawToolName, args = {}, workspaceRoot = '') {
  const factType = normalizeHostToolName(rawToolName);
  if (!factType) return null;
  if (factType === 'observed:read') {
    const fp = String(args?.file_path ?? args?.filePath ?? args?.path ?? '').trim();
    if (!fp) return { factType, subject: 'read:unknown', host };
    const abs = workspaceRoot ? path.resolve(workspaceRoot, fp) : path.resolve(fp);
    const rel = workspaceRoot ? toPosix(path.relative(workspaceRoot, abs)) : toPosix(fp);
    const inside = !workspaceRoot || (!rel.startsWith('..') && !path.isAbsolute(rel) && rel !== '' && rel !== '.');
    let isFile = false;
    try { isFile = fs.statSync(abs).isFile(); } catch {}
    let digest = 'unreadable';
    if (isFile) { try { digest = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex').slice(0, 16); } catch {} }
    return { factType, subject: `read:${rel}@${digest}`, ...(inside && isFile ? { relPath: rel } : {}), host };
  }
  return { factType, subject: factType.slice(9), host };
}

export function tokenizeCommandLine(cmdLine) {
  const src = String(cmdLine ?? '');
  const tokens = [];
  let cur = '';
  let quote = null;
  const flush = () => { if (cur.length > 0) { tokens.push(cur); cur = ''; } };
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '\\' && quote === '"' && i + 1 < src.length && (src[i + 1] === '"' || src[i + 1] === '\\' || src[i + 1] === '$' || src[i + 1] === '`')) { i += 1; cur += src[i]; }
      else cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"') { quote = ch; continue; }
    if (ch === ' ' || ch === '\t' || ch === '\r') { flush(); continue; }
    if (ch === '\n' || ch === ';') { flush(); tokens.push(ch); continue; }
    if (ch === '&' || ch === '|') {
      flush();
      if (src[i + 1] === ch) { tokens.push(ch + ch); i += 1; } else tokens.push(ch);
      continue;
    }
    cur += ch;
  }
  flush();
  return tokens;
}

function isShortNoVerify(tok) {
  if (tok === '-n') return true;
  if (!tok.startsWith('-') || tok.startsWith('--') || tok.length < 3) return false;
  for (let i = 1; i < tok.length; i += 1) {
    if (tok[i] === '=') return false;
    if (tok[i] === 'n') return true;
  }
  return false;
}

export function isBypassGitCommand(cmdLine, depth = 0) {
  if (depth > 4) return { blocked: false, reason: null, token: null };
  const segs = [[]];
  for (const tok of tokenizeCommandLine(cmdLine)) {
    if (SHELL_SEPS.has(tok)) segs.push([]);
    else segs[segs.length - 1].push(tok);
  }
  for (const seg of segs) {
    if (seg.length === 0) continue;
    for (let i = 0; i < seg.length; i += 1) {
      const tok = seg[i];
      const upper = tok.toUpperCase();
      const low = tok.toLowerCase();
      if (upper === 'HUSKY=0' || upper === '$ENV:HUSKY=0') return { blocked: true, reason: 'husky_disabled', token: tok };
      if (upper === 'LEFTHOOK=0' || upper === '$ENV:LEFTHOOK=0') return { blocked: true, reason: 'lefthook_disabled', token: tok };
      if ((upper === '$ENV:HUSKY' || upper === '$ENV:LEFTHOOK') && seg[i + 1] === '=' && seg[i + 2] === '0') return { blocked: true, reason: 'hook_env_disabled', token: `${tok}=0` };
      if (tok === '--no-verify') return { blocked: true, reason: 'no_verify_flag', token: tok };
      if (low.startsWith('core.hookspath=') || low.startsWith('-ccore.hookspath=') || low.startsWith('--config-env=core.hookspath=')) return { blocked: true, reason: 'hooks_path_override', token: tok };
      if (upper.startsWith('GIT_CONFIG_COUNT=') || upper.startsWith('$ENV:GIT_CONFIG_COUNT=') || (upper === '$ENV:GIT_CONFIG_COUNT' && seg[i + 1] === '=')) return { blocked: true, reason: 'git_config_env_override', token: tok };
      if ((upper.startsWith('GIT_CONFIG_KEY_') || upper.startsWith('$ENV:GIT_CONFIG_KEY_') || upper.startsWith('GIT_CONFIG_PARAMETERS=') || upper.startsWith('$ENV:GIT_CONFIG_PARAMETERS=')) && low.includes('core.hookspath')) return { blocked: true, reason: 'hooks_path_override', token: tok };
      if (upper.startsWith('$ENV:GIT_CONFIG_KEY_') && seg[i + 1] === '=' && seg[i + 2]?.toLowerCase().includes('core.hookspath')) return { blocked: true, reason: 'hooks_path_override', token: `${tok}=${seg[i + 2]}` };
      if (low === '--dangerously-skip-permissions') return { blocked: true, reason: 'host_permission_bypass', token: tok };
    }
    let cmdIdx = -1;
    let cmdBase = '';
    for (let i = 0; i < seg.length; i += 1) {
      const base = path.basename(seg[i]).toLowerCase();
      if (base === 'env' || base === 'command' || base === 'cross-env' || seg[i].includes('=')) continue;
      cmdIdx = i; cmdBase = base; break;
    }
    if (cmdIdx !== -1 && (cmdBase === 'git' || cmdBase === 'git.exe')) {
      let subcmd = null;
      for (let i = cmdIdx + 1; i < seg.length; i += 1) {
        const tok = seg[i];
        const low = tok.toLowerCase();
        if (tok === '-c' && seg[i + 1]?.toLowerCase().startsWith('core.hookspath=')) return { blocked: true, reason: 'hooks_path_override', token: seg[i + 1] };
        if (low.startsWith('-ccore.hookspath=') || low.startsWith('--config-env=core.hookspath=')) return { blocked: true, reason: 'hooks_path_override', token: tok };
        if (!subcmd && GIT_OPTS_WITH_ARG.has(tok)) { i += 1; continue; }
        if (!subcmd && !tok.startsWith('-')) { subcmd = low; continue; }
        if (subcmd === 'commit') {
          if (tok === '-m' || tok === '--message') { i += 1; continue; }
          if (isShortNoVerify(tok)) return { blocked: true, reason: 'git_short_no_verify', token: tok };
        }
      }
    }
    if (cmdIdx !== -1 && (POSIX_SHELLS.has(cmdBase) || PWSH_SHELLS.has(cmdBase) || CMD_SHELLS.has(cmdBase))) {
      for (let i = cmdIdx + 1; i < seg.length - 1; i += 1) {
        const tok = seg[i];
        const low = tok.toLowerCase();
        const isExecFlag = POSIX_SHELLS.has(cmdBase) ? (tok === '-c' || (tok.startsWith('-') && !tok.startsWith('--') && tok.includes('c')))
          : PWSH_SHELLS.has(cmdBase) ? (low === '-c' || low === '-command') : (low === '/c' || low === '/k');
        if (isExecFlag) {
          const inner = isBypassGitCommand(seg.slice(i + 1).join(' '), depth + 1);
          if (inner.blocked) return inner;
          break;
        }
      }
    }
  }
  return { blocked: false, reason: null, token: null };
}

export function matchesWritableGlobs(targetPath, writableGlobs, workspaceRoot = '') {
  if (!Array.isArray(writableGlobs) || writableGlobs.length === 0) return false;
  const raw = String(targetPath ?? '').trim();
  if (!raw) return false;
  let rel = toPosix(raw);
  if (workspaceRoot && path.isAbsolute(raw)) {
    const computed = path.relative(workspaceRoot, raw);
    if (computed.startsWith('..') || path.isAbsolute(computed)) return false;
    rel = toPosix(computed);
  }
  while (rel.startsWith('./')) rel = rel.slice(2);
  for (const glob of writableGlobs) {
    if (typeof glob !== 'string' || glob.length === 0) continue;
    const g = toPosix(glob);
    if (g === '**/*' || g === '**' || path.posix.matchesGlob(rel, g) || (g.endsWith('/') && path.posix.matchesGlob(rel, `${g}**`))) return true;
  }
  return false;
}