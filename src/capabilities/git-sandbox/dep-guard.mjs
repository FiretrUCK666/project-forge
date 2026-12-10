import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runGit, safeRealpath, splitLines } from './git-inspect.mjs';

function normalizeComparePath(p) {
  const resolved = safeRealpath(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function isPathInside(candidatePath, baseDir) {
  const cand = normalizeComparePath(candidatePath);
  const base = normalizeComparePath(baseDir);
  if (cand === base) return true;
  const rel = path.relative(base, cand);
  if (!rel) return true;
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

function pointsToMainOutsideWorktree(targetPath, mainRoot, worktreeRoot) {
  return isPathInside(targetPath, mainRoot) && !isPathInside(targetPath, worktreeRoot);
}

function inspectNodeModulesDir(nmDir, mainRoot, worktreeRoot, findings) {
  let entries;
  try {
    entries = fs.readdirSync(nmDir);
  } catch {
    return;
  }

  for (const name of entries) {
    if (name === '.bin' || name === '.cache') continue;
    const full = path.join(nmDir, name);
    let stat;
    try {
      stat = fs.lstatSync(full);
    } catch {
      continue;
    }

    if (stat.isSymbolicLink()) {
      const resolvedTarget = safeRealpath(full);
      if (pointsToMainOutsideWorktree(resolvedTarget, mainRoot, worktreeRoot)) {
        findings.push({
          path: full,
          target: resolvedTarget,
          kind: 'node_modules_symlink',
          reason: 'points_to_main',
        });
      }
      continue;
    }

    if (name.startsWith('@') && stat.isDirectory()) {
      let scopedEntries;
      try {
        scopedEntries = fs.readdirSync(full);
      } catch {
        continue;
      }
      for (const pkg of scopedEntries) {
        const scopedFull = path.join(full, pkg);
        let scopedStat;
        try {
          scopedStat = fs.lstatSync(scopedFull);
        } catch {
          continue;
        }
        if (scopedStat.isSymbolicLink()) {
          const resolvedTarget = safeRealpath(scopedFull);
          if (pointsToMainOutsideWorktree(resolvedTarget, mainRoot, worktreeRoot)) {
            findings.push({
              path: scopedFull,
              target: resolvedTarget,
              kind: 'node_modules_symlink',
              reason: 'points_to_main',
            });
          }
        }
      }
    }
  }
}

function findSitePackagesDirs(venvDir) {
  const out = [];
  const winSp = path.join(venvDir, 'Lib', 'site-packages');
  if (fs.existsSync(winSp)) out.push(winSp);

  const posixLib = path.join(venvDir, 'lib');
  if (fs.existsSync(posixLib)) {
    let entries = [];
    try {
      entries = fs.readdirSync(posixLib);
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      if (!entry.startsWith('python')) continue;
      const sp = path.join(posixLib, entry, 'site-packages');
      if (fs.existsSync(sp)) out.push(sp);
    }
  }
  return out;
}

function inspectPythonSitePackages(sitePackagesDir, mainRoot, worktreeRoot, findings) {
  let entries;
  try {
    entries = fs.readdirSync(sitePackagesDir);
  } catch {
    return;
  }

  for (const name of entries) {
    const full = path.join(sitePackagesDir, name);

    if (name.endsWith('.pth') || name.endsWith('.egg-link')) {
      let raw;
      try {
        raw = fs.readFileSync(full, 'utf8');
      } catch {
        continue;
      }
      const kind = name.endsWith('.egg-link') ? 'python_egg_link' : 'python_pth';
      for (const rawLine of splitLines(raw)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#') || line.startsWith('import ')) continue;
        const resolvedTarget = safeRealpath(path.resolve(sitePackagesDir, line));
        if (pointsToMainOutsideWorktree(resolvedTarget, mainRoot, worktreeRoot)) {
          findings.push({
            path: full,
            target: resolvedTarget,
            kind,
            reason: 'points_to_main',
          });
        }
        if (kind === 'python_egg_link') break;
      }
      continue;
    }

    if (name.endsWith('.dist-info')) {
      const directUrlPath = path.join(full, 'direct_url.json');
      if (!fs.existsSync(directUrlPath)) continue;
      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(directUrlPath, 'utf8'));
      } catch {
        continue;
      }
      const url = typeof parsed?.url === 'string' ? parsed.url.trim() : '';
      if (!url.startsWith('file://')) continue;
      let targetPath;
      try {
        targetPath = fileURLToPath(url);
      } catch {
        continue;
      }
      const resolvedTarget = safeRealpath(targetPath);
      if (pointsToMainOutsideWorktree(resolvedTarget, mainRoot, worktreeRoot)) {
        findings.push({
          path: directUrlPath,
          target: resolvedTarget,
          kind: 'python_direct_url',
          reason: 'points_to_main',
        });
      }
    }
  }
}

function resolveLinkTarget(linkPath) {
  try {
    return fs.realpathSync(linkPath);
  } catch {
    try {
      return path.resolve(path.dirname(linkPath), fs.readlinkSync(linkPath));
    } catch {
      return path.resolve(linkPath);
    }
  }
}

function checkTopLevelLink(dirPath, kind, mainRoot, worktreeRoot, findings) {
  let stat;
  try { stat = fs.lstatSync(dirPath); } catch { return { exists: false, poisoned: false }; }
  if (!stat.isSymbolicLink()) return { exists: true, poisoned: false };
  const resolvedTarget = resolveLinkTarget(dirPath);
  if (pointsToMainOutsideWorktree(resolvedTarget, mainRoot, worktreeRoot)) {
    findings.push({ path: dirPath, target: resolvedTarget, kind, reason: 'points_to_main' });
    return { exists: true, poisoned: true };
  }
  return { exists: true, poisoned: false };
}

export async function inspectDependencyPoisoning(opts = {}) {
  const worktreeRoot = safeRealpath(opts.worktreeRoot ?? opts.worktreePath ?? '');
  const mainRoot = safeRealpath(opts.mainRoot ?? opts.primaryRepoRoot ?? '');
  const findings = [];

  const nmCandidates = [path.join(worktreeRoot, 'node_modules')];
  if (Array.isArray(opts.extraNodeModulesDirs)) {
    for (const dir of opts.extraNodeModulesDirs) {
      if (typeof dir === 'string' && dir.length > 0) nmCandidates.push(path.resolve(worktreeRoot, dir));
    }
  }
  for (const nmDir of nmCandidates) {
    const top = checkTopLevelLink(nmDir, 'node_modules_symlink', mainRoot, worktreeRoot, findings);
    if (top.exists && !top.poisoned) {
      inspectNodeModulesDir(nmDir, mainRoot, worktreeRoot, findings);
    }
  }

  const venvCandidates = [path.join(worktreeRoot, '.venv'), path.join(worktreeRoot, 'venv')];
  if (Array.isArray(opts.extraVenvDirs)) {
    for (const dir of opts.extraVenvDirs) {
      if (typeof dir === 'string' && dir.length > 0) venvCandidates.push(path.resolve(worktreeRoot, dir));
    }
  }
  for (const venvDir of venvCandidates) {
    const top = checkTopLevelLink(venvDir, 'venv_symlink', mainRoot, worktreeRoot, findings);
    if (!top.exists || top.poisoned) continue;
    for (const spDir of findSitePackagesDirs(venvDir)) {
      inspectPythonSitePackages(spDir, mainRoot, worktreeRoot, findings);
    }
  }

  const poisoned = findings.length > 0;
  return {
    safe: !poisoned,
    poisoned,
    reason: poisoned ? 'points_to_main' : null,
    poisonedPaths: findings,
  };
}

export const checkDepPoisoning = inspectDependencyPoisoning;

export function isJunctionOrSymlink(entryPath) {
  let stat;
  try {
    stat = fs.lstatSync(entryPath);
  } catch {
    return { exists: false, isLink: false, isJunction: false, target: null };
  }

  if (!stat.isSymbolicLink()) {
    return { exists: true, isLink: false, isJunction: false, target: null };
  }

  let target = null;
  let targetIsDir = false;
  try {
    target = fs.readlinkSync(entryPath);
  } catch {
    target = null;
  }
  try {
    targetIsDir = fs.statSync(entryPath).isDirectory();
  } catch {
    targetIsDir = false;
  }

  return {
    exists: true,
    isLink: true,
    isJunction: process.platform === 'win32' && targetIsDir,
    target,
  };
}

export function unlinkLinksBeforeRemove(rootDir, { maxDepth = 32 } = {}) {
  const unlinked = [];

  function walk(dirPath, depth) {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(dirPath);
    } catch {
      return;
    }

    for (const name of entries) {
      const full = path.join(dirPath, name);
      let stat;
      try {
        stat = fs.lstatSync(full);
      } catch {
        continue;
      }

      if (stat.isSymbolicLink()) {
        try {
          fs.unlinkSync(full);
        } catch {
          fs.rmdirSync(full);
        }
        unlinked.push(full);
        continue;
      }

      if (stat.isDirectory()) {
        walk(full, depth + 1);
      }
    }
  }

  if (fs.existsSync(rootDir)) {
    walk(rootDir, 0);
  }

  return { unlinked };
}

export async function safeRemoveWorktree({
  repoRoot,
  worktreePath,
  activeLeasesLookup,
  gitExec = runGit,
}) {
  const resolvedWorktree = path.resolve(worktreePath);
  if (typeof activeLeasesLookup === 'function') {
    const active = await activeLeasesLookup(resolvedWorktree);
    if (active) {
      const err = new Error(`cannot remove worktree with active lease: ${resolvedWorktree}`);
      err.code = 'PF_E_WORKTREE_ACTIVE_LEASE';
      throw err;
    }
  }

  const { unlinked } = unlinkLinksBeforeRemove(resolvedWorktree);
  const resolvedRoot = repoRoot ? safeRealpath(repoRoot) : null;
  if (resolvedRoot) {
    await gitExec(resolvedRoot, ['worktree', 'remove', '--force', resolvedWorktree]);
  }
  if (fs.existsSync(resolvedWorktree)) {
    fs.rmSync(resolvedWorktree, { recursive: true, force: true });
  }
  if (resolvedRoot) {
    await gitExec(resolvedRoot, ['worktree', 'prune']);
  }

  return {
    removed: !fs.existsSync(resolvedWorktree),
    worktreePath: resolvedWorktree,
    unlinkedJunctions: unlinked,
  };
}
