import path from 'node:path';
import { compareLex, parsePorcelainV2Z, runGit, safeRealpath, splitLines, toPosixPath } from './git-inspect.mjs';

function parseWorktreeListPorcelain(stdout) {
  const blocks = [];
  let current = null;
  const lines = String(stdout ?? '').split('\n');

  for (const rawLine of lines) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line.length === 0) {
      if (current) {
        blocks.push(current);
        current = null;
      }
      continue;
    }

    if (line.startsWith('worktree ')) {
      if (current) blocks.push(current);
      current = {
        path: safeRealpath(line.slice('worktree '.length).trim()),
        head: null,
        branch: null,
        detached: false,
        bare: false,
      };
      continue;
    }

    if (!current) continue;
    if (line.startsWith('HEAD ')) {
      current.head = line.slice('HEAD '.length).trim();
    } else if (line.startsWith('branch ')) {
      current.branch = line.slice('branch '.length).trim();
    } else if (line === 'detached') {
      current.detached = true;
    } else if (line === 'bare') {
      current.bare = true;
    }
  }

  if (current) blocks.push(current);
  return blocks;
}

function normalizeList(items) {
  if (!Array.isArray(items)) return [];
  const out = [];
  const seen = new Set();
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const norm = toPosixPath(item.trim());
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(norm);
  }
  out.sort(compareLex);
  return out;
}

function globPrefix(glob) {
  let idx = glob.length;
  for (const ch of ['*', '?', '[', '{']) {
    const found = glob.indexOf(ch);
    if (found !== -1 && found < idx) idx = found;
  }
  return glob.slice(0, idx);
}

function globsMayOverlap(a, b) {
  if (a === b) return true;
  if (a === '**' || a === '*' || b === '**' || b === '*') return true;
  if (path.posix.matchesGlob(a, b) || path.posix.matchesGlob(b, a)) return true;

  const preA = globPrefix(a);
  const preB = globPrefix(b);
  if (preA.length === 0 || preB.length === 0) return true;
  return preA.startsWith(preB) || preB.startsWith(preA);
}

function pathMatchesGlob(relPath, glob) {
  if (relPath === glob) return true;
  if (path.posix.matchesGlob(relPath, glob)) return true;
  if (glob.endsWith('/') && path.posix.matchesGlob(relPath, `${glob}**`)) return true;
  return false;
}

function findScopeIntersection(scopeA, scopeB) {
  const pathsA = normalizeList(scopeA.touchedPaths ?? scopeA.files ?? scopeA.paths);
  const pathsB = normalizeList(scopeB.touchedPaths ?? scopeB.files ?? scopeB.paths);
  const globsA = normalizeList(scopeA.scopeGlobs ?? scopeA.globs);
  const globsB = normalizeList(scopeB.scopeGlobs ?? scopeB.globs);

  const hits = new Set();
  const setB = new Set(pathsB);

  for (const p of pathsA) {
    if (setB.has(p)) hits.add(p);
    for (const g of globsB) {
      if (pathMatchesGlob(p, g)) hits.add(p);
    }
  }
  for (const p of pathsB) {
    for (const g of globsA) {
      if (pathMatchesGlob(p, g)) hits.add(p);
    }
  }
  for (const ga of globsA) {
    for (const gb of globsB) {
      if (globsMayOverlap(ga, gb)) {
        hits.add(ga.length >= gb.length ? ga : gb);
      }
    }
  }

  return Array.from(hits).sort(compareLex);
}

export async function scanWorktreeConcurrency({
  repoRoot,
  gitExec = runGit,
}) {
  const rootReal = safeRealpath(repoRoot);
  const listRes = await gitExec(rootReal, ['--no-optional-locks', 'worktree', 'list', '--porcelain']);
  if (listRes.exitCode !== 0) {
    throw new Error(`git worktree list failed: ${listRes.stderr.trim() || listRes.stdout.trim()}`);
  }

  const parsedWorktrees = parseWorktreeListPorcelain(listRes.stdout).filter((wt) => !wt.bare);
  const worktrees = await Promise.all(
    parsedWorktrees.map(async (wt) => {
      const st = await gitExec(wt.path, [
        '--no-optional-locks',
        'status',
        '--porcelain=v2',
        '-z',
        '--untracked-files=all',
      ]);
      const parsed = st.exitCode === 0 ? parsePorcelainV2Z(st.stdout) : parsePorcelainV2Z('');
      const changedFiles = normalizeList([...parsed.trackedDirtyFiles, ...parsed.untrackedFiles]);
      return {
        path: wt.path,
        head: wt.head,
        branch: wt.branch,
        detached: wt.detached,
        changedFiles,
      };
    }),
  );

  const fileOwners = new Map();
  for (const wt of worktrees) {
    for (const file of wt.changedFiles) {
      let owners = fileOwners.get(file);
      if (!owners) {
        owners = [];
        fileOwners.set(file, owners);
      }
      owners.push(wt.path);
    }
  }

  const overlappingFiles = [];
  for (const [file, owners] of fileOwners.entries()) {
    if (owners.length > 1) overlappingFiles.push(file);
  }
  overlappingFiles.sort(compareLex);

  const overlaps = [];
  for (let i = 0; i < worktrees.length; i += 1) {
    for (let j = i + 1; j < worktrees.length; j += 1) {
      const shared = findScopeIntersection(
        { touchedPaths: worktrees[i].changedFiles },
        { touchedPaths: worktrees[j].changedFiles },
      );
      if (shared.length > 0) {
        overlaps.push({
          worktreeA: worktrees[i].path,
          worktreeB: worktrees[j].path,
          files: shared,
        });
      }
    }
  }

  return {
    worktrees,
    overlaps,
    overlappingFiles,
    hasOverlaps: overlaps.length > 0,
    mode: overlaps.length > 0 ? 'serial-by-overlap' : 'parallel-safe',
  };
}

export function detectRunOverlaps(candidateScope, activeRuns = []) {
  const candidate = candidateScope ?? {};
  const conflictingRunIds = [];
  const overlappingSet = new Set();

  for (const run of activeRuns) {
    if (!run || (candidate.runId && run.runId === candidate.runId)) continue;
    const hits = findScopeIntersection(candidate, run);
    if (hits.length > 0) {
      if (run.runId) conflictingRunIds.push(run.runId);
      for (const h of hits) overlappingSet.add(h);
    }
  }

  conflictingRunIds.sort(compareLex);
  const overlappingPaths = Array.from(overlappingSet).sort(compareLex);
  const mode = conflictingRunIds.length > 0 ? 'serial-by-overlap' : 'parallel-safe';

  return {
    mode,
    conflictingRunIds,
    waitForRunIds: conflictingRunIds,
    overlappingPaths,
  };
}

export function planSerialByOverlap(slices = []) {
  if (!Array.isArray(slices) || slices.length === 0) {
    return { waves: [], edges: [], schedule: [], mode: 'parallel-safe' };
  }

  const normalized = slices.map((slice, idx) => ({
    id: String(slice?.id ?? `slice-${idx}`),
    touchedPaths: normalizeList(slice?.touchedPaths ?? slice?.files ?? slice?.paths),
    scopeGlobs: normalizeList(slice?.scopeGlobs ?? slice?.globs),
  }));

  const edges = [];
  const waveIndex = new Map();
  const depsById = new Map();
  const waves = [];

  for (let i = 0; i < normalized.length; i += 1) {
    const cur = normalized[i];
    const deps = [];
    let minWave = 0;

    for (let j = 0; j < i; j += 1) {
      const prev = normalized[j];
      const overlapping = findScopeIntersection(cur, prev);
      if (overlapping.length > 0) {
        deps.push(prev.id);
        edges.push({
          from: prev.id,
          to: cur.id,
          reason: 'overlap',
          overlapping,
        });
        const prevWave = waveIndex.get(prev.id) ?? 0;
        if (prevWave + 1 > minWave) minWave = prevWave + 1;
      }
    }

    waveIndex.set(cur.id, minWave);
    depsById.set(cur.id, deps);
    while (waves.length <= minWave) waves.push([]);
    waves[minWave].push(cur.id);
  }

  const schedule = normalized.map((s) => ({
    id: s.id,
    wave: waveIndex.get(s.id) ?? 0,
    dependsOn: depsById.get(s.id) ?? [],
  }));

  return {
    waves,
    edges,
    schedule,
    mode: edges.length > 0 ? 'serial-by-overlap' : 'parallel-safe',
  };
}
