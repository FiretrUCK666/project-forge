import fs from 'node:fs';
import path from 'node:path';
import { runGit, safeRealpath, splitLines } from './git-inspect.mjs';

export async function createFullWorktree({
  repoRoot,
  slotDir,
  commitOid = 'HEAD',
  sparsePaths = [],
}) {
  const resolvedRoot = safeRealpath(repoRoot);
  const resolvedSlot = path.resolve(slotDir);
  fs.mkdirSync(path.dirname(resolvedSlot), { recursive: true });

  const useSparse = Array.isArray(sparsePaths) && sparsePaths.length > 0;
  if (useSparse) {
    const addRes = await runGit(resolvedRoot, [
      'worktree',
      'add',
      '--detach',
      '--no-checkout',
      resolvedSlot,
      commitOid,
    ]);
    if (addRes.exitCode !== 0) {
      throw new Error(`git worktree add failed: ${addRes.stderr.trim() || addRes.stdout.trim()}`);
    }

    const initRes = await runGit(resolvedSlot, ['sparse-checkout', 'init', '--cone']);
    if (initRes.exitCode !== 0) {
      throw new Error(`git sparse-checkout init failed: ${initRes.stderr.trim()}`);
    }

    const setRes = await runGit(resolvedSlot, ['sparse-checkout', 'set', '--', ...sparsePaths]);
    if (setRes.exitCode !== 0) {
      throw new Error(`git sparse-checkout set failed: ${setRes.stderr.trim()}`);
    }

    const coRes = await runGit(resolvedSlot, ['checkout', '--detach', commitOid]);
    if (coRes.exitCode !== 0) {
      throw new Error(`git checkout failed: ${coRes.stderr.trim()}`);
    }
  } else {
    const addRes = await runGit(resolvedRoot, [
      'worktree',
      'add',
      '--detach',
      resolvedSlot,
      commitOid,
    ]);
    if (addRes.exitCode !== 0) {
      throw new Error(`git worktree add failed: ${addRes.stderr.trim() || addRes.stdout.trim()}`);
    }
  }

  const headRes = await runGit(resolvedSlot, ['rev-parse', 'HEAD']);
  const resolvedOid = headRes.exitCode === 0 ? (splitLines(headRes.stdout)[0] ?? commitOid) : commitOid;

  return {
    worktreePath: safeRealpath(resolvedSlot),
    commitOid: resolvedOid,
    isolationMode: 'hermetic-worktree',
    sparseEnabled: useSparse,
  };
}

function unlinkSymlinksAndJunctions(dirPath, unlinkedLinks) {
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
      // Unlink symlinks and Windows NTFS junctions before removal so targets are never deleted.
      fs.unlinkSync(full);
      unlinkedLinks.push(full);
      continue;
    }

    if (stat.isDirectory()) {
      unlinkSymlinksAndJunctions(full, unlinkedLinks);
    }
  }
}

export async function removeWorktreeSafely({
  repoRoot,
  worktreePath,
  activeLeasesLookup,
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

  const unlinkedLinks = [];
  if (fs.existsSync(resolvedWorktree)) {
    unlinkSymlinksAndJunctions(resolvedWorktree, unlinkedLinks);
  }

  const resolvedRoot = repoRoot ? safeRealpath(repoRoot) : null;
  if (resolvedRoot) {
    await runGit(resolvedRoot, ['worktree', 'remove', '--force', resolvedWorktree]);
  }

  if (fs.existsSync(resolvedWorktree)) {
    fs.rmSync(resolvedWorktree, { recursive: true, force: true });
  }

  if (resolvedRoot) {
    await runGit(resolvedRoot, ['worktree', 'prune']);
  }

  return {
    removed: !fs.existsSync(resolvedWorktree),
    worktreePath: resolvedWorktree,
    unlinkedLinks,
  };
}
