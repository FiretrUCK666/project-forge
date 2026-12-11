import fs from 'node:fs';
import path from 'node:path';
import { runExecBounded } from './exec-bounded.mjs';

export function toPosixPath(p) {
  return String(p ?? '').replaceAll('\\', '/');
}

export function compareLex(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function matchesPatternList(relPath, patterns) {
  if (!Array.isArray(patterns) || patterns.length === 0) return false;
  const norm = toPosixPath(relPath);
  for (const raw of patterns) {
    if (typeof raw !== 'string' || raw.length === 0) continue;
    const pat = toPosixPath(raw);
    if (norm === pat || path.posix.matchesGlob(norm, pat)) return true;
    if (pat.endsWith('/') && path.posix.matchesGlob(norm, `${pat}**`)) return true;
    if (!pat.includes('*') && !pat.includes('?') && norm.startsWith(`${pat}/`)) return true;
  }
  return false;
}

export function isPathInside(rootDir, targetPath) {
  const rel = path.relative(rootDir, targetPath);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !rel.startsWith('../') && !path.isAbsolute(rel);
}

export function splitNul(text) {
  if (!text) return [];
  const raw = text.split('\0');
  const out = [];
  for (const item of raw) {
    if (item.length > 0) out.push(item);
  }
  return out;
}

export function splitLines(text) {
  if (!text) return [];
  const raw = text.split('\n');
  const out = [];
  for (const line of raw) {
    const trimmed = line.endsWith('\r') ? line.slice(0, -1) : line;
    if (trimmed.length > 0) out.push(trimmed);
  }
  return out;
}

export function safeRealpath(p) {
  const resolved = path.resolve(p);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

export async function runGit(cwd, args, opts = {}) {
  return runExecBounded({
    command: 'git',
    args,
    cwd,
    timeoutMs: opts.timeoutMs ?? 15_000,
    pushGuardRemotes: opts.pushGuardRemotes ?? null,
    env: opts.env ?? null,
  });
}

function nthSpaceIndex(str, count) {
  let idx = -1;
  for (let i = 0; i < count; i += 1) {
    idx = str.indexOf(' ', idx + 1);
    if (idx === -1) return -1;
  }
  return idx;
}

export function parsePorcelainV2Z(stdout) {
  const trackedDirtyFiles = [];
  const stagedFiles = [];
  const untrackedFiles = [];
  const ignoredFiles = [];
  const renamedFromFiles = [];
  const renames = [];

  if (!stdout) {
    return { trackedDirty: false, trackedDirtyFiles, stagedFiles, untrackedFiles, ignoredFiles, renamedFromFiles, renames };
  }

  const tokens = stdout.split('\0');
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (!tok) continue;

    const code = tok[0];
    if (code === '#') continue;

    if (code === '?') {
      const p = toPosixPath(tok.slice(2));
      if (p) untrackedFiles.push(p);
      continue;
    }

    if (code === '!') {
      const p = toPosixPath(tok.slice(2));
      if (p) ignoredFiles.push(p);
      continue;
    }

    if (code === '1') {
      const xy = tok.slice(2, 4);
      const pathStart = nthSpaceIndex(tok, 8);
      if (pathStart !== -1) {
        const p = toPosixPath(tok.slice(pathStart + 1));
        trackedDirtyFiles.push(p);
        if (xy[0] && xy[0] !== '.') stagedFiles.push(p);
      }
      continue;
    }

    if (code === '2') {
      const xy = tok.slice(2, 4);
      const pathStart = nthSpaceIndex(tok, 9);
      const origRaw = i + 1 < tokens.length ? tokens[i + 1] : '';
      const origPath = origRaw ? toPosixPath(origRaw) : '';
      if (pathStart !== -1) {
        const p = toPosixPath(tok.slice(pathStart + 1));
        trackedDirtyFiles.push(p);
        if (xy[0] && xy[0] !== '.') stagedFiles.push(p);
        if (origPath) {
          renames.push({ from: origPath, to: p, xy });
          if (xy[0] === 'R' || xy[1] === 'R') renamedFromFiles.push(origPath);
        }
      }
      // Type 2 entries are followed by an additional NUL-terminated origPath token.
      i += 1;
      continue;
    }

    if (code === 'u') {
      const pathStart = nthSpaceIndex(tok, 10);
      if (pathStart !== -1) {
        const p = toPosixPath(tok.slice(pathStart + 1));
        trackedDirtyFiles.push(p);
        stagedFiles.push(p);
      }
    }
  }

  trackedDirtyFiles.sort(compareLex);
  stagedFiles.sort(compareLex);
  untrackedFiles.sort(compareLex);
  ignoredFiles.sort(compareLex);
  renamedFromFiles.sort(compareLex);

  return {
    trackedDirty: trackedDirtyFiles.length > 0,
    trackedDirtyFiles,
    stagedFiles,
    untrackedFiles,
    ignoredFiles,
    renamedFromFiles,
    renames,
  };
}

export async function resolveGitCommonDir(rootDir) {
  const rootRealpath = safeRealpath(rootDir);
  const res = await runGit(rootRealpath, ['rev-parse', '--git-common-dir', '--show-toplevel']);
  if (res.exitCode !== 0) {
    return {
      isGitRepo: false,
      rootRealpath,
      toplevelRealpath: null,
      gitCommonDirRealpath: null,
    };
  }

  const lines = splitLines(res.stdout);
  if (lines.length < 2) {
    return {
      isGitRepo: false,
      rootRealpath,
      toplevelRealpath: null,
      gitCommonDirRealpath: null,
    };
  }

  const gitCommonDirRealpath = safeRealpath(path.resolve(rootRealpath, lines[0]));
  const toplevelRealpath = safeRealpath(path.resolve(rootRealpath, lines[1]));

  return {
    isGitRepo: true,
    rootRealpath,
    toplevelRealpath,
    gitCommonDirRealpath,
  };
}

export async function listGitRemotes(rootDir) {
  const res = await runGit(rootDir, ['remote']);
  if (res.exitCode !== 0) return [];
  return splitLines(res.stdout);
}

export async function getCurrentBranch(rootDir) {
  const res = await runGit(rootDir, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  if (res.exitCode !== 0) return null;
  const lines = splitLines(res.stdout);
  return lines[0] ?? null;
}

function hasActiveExcludeRules(excludePath) {
  let raw;
  try {
    raw = fs.readFileSync(excludePath, 'utf8');
  } catch {
    return false;
  }
  const lines = raw.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    if (trimmed.startsWith('#')) continue;
    return true;
  }
  return false;
}

export async function getRepoSnapshot(rootDir) {
  const resolved = await resolveGitCommonDir(rootDir);
  if (!resolved.isGitRepo) {
    return {
      isGitRepo: false,
      rootRealpath: resolved.rootRealpath,
      toplevelRealpath: null,
      gitCommonDirRealpath: null,
      headSha: null,
      branch: null,
      treeDigest: null,
      trackedDirty: false,
      trackedDirtyFiles: [],
      stagedFiles: [],
      untrackedFiles: [],
      infoExcludeFiles: [],
      remotes: [],
    };
  }

  const cwd = resolved.toplevelRealpath ?? resolved.rootRealpath;
  const [headRes, treeRes, statusRes, remotes, branch] = await Promise.all([
    runGit(cwd, ['rev-parse', '--verify', 'HEAD']),
    runGit(cwd, ['write-tree']),
    runGit(cwd, ['status', '--porcelain=v2', '-z', '--untracked-files=all']),
    listGitRemotes(cwd),
    getCurrentBranch(cwd),
  ]);

  const headSha = headRes.exitCode === 0 ? (splitLines(headRes.stdout)[0] ?? null) : null;
  const treeDigest = treeRes.exitCode === 0 ? (splitLines(treeRes.stdout)[0] ?? null) : null;
  const parsed = parsePorcelainV2Z(statusRes.exitCode === 0 ? statusRes.stdout : '');

  let infoExcludeFiles = [];
  if (resolved.gitCommonDirRealpath) {
    const excludePath = path.join(resolved.gitCommonDirRealpath, 'info', 'exclude');
    if (hasActiveExcludeRules(excludePath)) {
      const exRes = await runGit(cwd, [
        'ls-files',
        '--others',
        '--ignored',
        `--exclude-from=${excludePath}`,
        '-z',
      ]);
      if (exRes.exitCode === 0) {
        infoExcludeFiles = splitNul(exRes.stdout).map(toPosixPath).sort(compareLex);
      }
    }
  }

  return {
    isGitRepo: true,
    rootRealpath: resolved.rootRealpath,
    toplevelRealpath: resolved.toplevelRealpath,
    gitCommonDirRealpath: resolved.gitCommonDirRealpath,
    headSha,
    branch,
    treeDigest,
    trackedDirty: parsed.trackedDirty,
    trackedDirtyFiles: parsed.trackedDirtyFiles,
    stagedFiles: parsed.stagedFiles,
    untrackedFiles: parsed.untrackedFiles,
    infoExcludeFiles,
    remotes,
  };
}

export async function listBaseRefFiles(rootDir, baseRefOid) {
  if (typeof baseRefOid !== 'string' || baseRefOid.trim().length === 0) {
    return { ok: false, files: [], error: 'baseRefOid is required' };
  }
  const res = await runGit(rootDir, ['ls-tree', '-r', '--name-only', '-z', baseRefOid]);
  if (res.exitCode !== 0) {
    return { ok: false, files: [], error: res.stderr.trim() || `git ls-tree failed (${res.exitCode})` };
  }
  const files = splitNul(res.stdout).map(toPosixPath).sort(compareLex);
  return { ok: true, files, error: null };
}

export async function listChangedFilesSinceBase(rootDir, baseRefOid) {
  if (typeof baseRefOid !== 'string' || baseRefOid.trim().length === 0) {
    return { ok: false, files: [], error: 'baseRefOid is required' };
  }
  const res = await runGit(rootDir, ['diff', '--name-only', '-z', baseRefOid]);
  if (res.exitCode !== 0) {
    return { ok: false, files: [], error: res.stderr.trim() || `git diff failed (${res.exitCode})` };
  }
  const files = splitNul(res.stdout).map(toPosixPath).sort(compareLex);
  return { ok: true, files, error: null };
}
