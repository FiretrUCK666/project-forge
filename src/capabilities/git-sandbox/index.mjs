import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildPushGuardEnv,
  buildSanitizedExecEnv,
  killProcessTree,
  MAX_HEAD_BYTES,
  MAX_TAIL_BYTES,
  PUSH_GUARD_DISABLED_URL,
  runExecBounded,
  SAFE_ENV_ALLOWLIST,
  STRIPPED_ENV_KEYS,
} from './exec-bounded.mjs';
import {
  compareLex,
  getCurrentBranch,
  getRepoSnapshot,
  listBaseRefFiles,
  listChangedFilesSinceBase,
  listGitRemotes,
  parsePorcelainV2Z,
  resolveGitCommonDir,
  runGit,
  splitNul,
  toPosixPath,
} from './git-inspect.mjs';
import { createFullWorktree, removeWorktreeSafely } from './worktree.mjs';
import { adoptDirtyIntoWorktree, adoptDirtyWorkspace } from './adopt-dirty.mjs';
import { detectRunOverlaps, planSerialByOverlap, scanWorktreeConcurrency } from './concurrency-radar.mjs';
import { checkDepPoisoning, inspectDependencyPoisoning, isJunctionOrSymlink, safeRemoveWorktree, unlinkLinksBeforeRemove } from './dep-guard.mjs';
import { scanFilesFromDisk, scanSecrets } from '../verify-gates/secrets.mjs';

export * from './adopt-dirty.mjs';
export * from './concurrency-radar.mjs';
export * from './dep-guard.mjs';

export {
  buildPushGuardEnv, buildSanitizedExecEnv, createFullWorktree, getCurrentBranch, getRepoSnapshot,
  killProcessTree, listBaseRefFiles, listChangedFilesSinceBase, listGitRemotes, MAX_HEAD_BYTES,
  MAX_TAIL_BYTES, parsePorcelainV2Z, PUSH_GUARD_DISABLED_URL, removeWorktreeSafely,
  resolveGitCommonDir, runExecBounded, SAFE_ENV_ALLOWLIST, STRIPPED_ENV_KEYS,
};

export const DEFAULT_NON_CODE_GLOBS = Object.freeze([
  '**/*.md',
  'docs/**',
  'LICENSE*',
]);

export const DEFAULT_PROTECTED_BRANCHES = Object.freeze([
  'main',
  'master',
]);

function matchesAnyGlob(relPath, globs) {
  const norm = toPosixPath(relPath);
  for (const raw of globs) {
    if (typeof raw !== 'string' || raw.length === 0) continue;
    const g = toPosixPath(raw);
    if (path.posix.matchesGlob(norm, g)) return true;
    if (g.endsWith('/') && path.posix.matchesGlob(norm, `${g}**`)) return true;
  }
  return false;
}

export async function computeScopeDigest({
  rootDir,
  scopeMode = 'exclude-non-code',
  scopeGlobs = [],
  nonCodeGlobs = DEFAULT_NON_CODE_GLOBS,
}) {
  const resolved = await resolveGitCommonDir(rootDir);
  const cwd = resolved.toplevelRealpath ?? resolved.rootRealpath;

  const trackedRes = await runGit(cwd, ['ls-files', '-z']);
  const candidateSet = new Set();
  if (trackedRes.exitCode === 0) {
    for (const p of splitNul(trackedRes.stdout)) {
      candidateSet.add(toPosixPath(p));
    }
  }

  const untrackedRes = await runGit(cwd, ['ls-files', '--others', '--exclude-standard', '-z']);
  if (untrackedRes.exitCode === 0) {
    for (const p of splitNul(untrackedRes.stdout)) {
      candidateSet.add(toPosixPath(p));
    }
  }

  const allCandidates = Array.from(candidateSet).sort(compareLex);
  const included = [];
  let excludedCount = 0;

  for (const relPath of allCandidates) {
    if (scopeMode === 'narrow-glob') {
      if (Array.isArray(scopeGlobs) && scopeGlobs.length > 0 && matchesAnyGlob(relPath, scopeGlobs)) {
        included.push(relPath);
      } else {
        excludedCount += 1;
      }
    } else if (scopeMode === 'transitive-cone' && Array.isArray(scopeGlobs) && scopeGlobs.length > 0) {
      if (matchesAnyGlob(relPath, scopeGlobs) && !matchesAnyGlob(relPath, nonCodeGlobs)) {
        included.push(relPath);
      } else {
        excludedCount += 1;
      }
    } else {
      // Default fail-closed exclude-non-code
      if (matchesAnyGlob(relPath, nonCodeGlobs)) {
        excludedCount += 1;
      } else {
        included.push(relPath);
      }
    }
  }

  const hash = crypto.createHash('sha256');
  hash.update(`scopeMode:${scopeMode}\0`);

  for (const relPath of included) {
    const fullPath = path.resolve(cwd, relPath);
    let stat;
    try {
      stat = fs.lstatSync(fullPath);
    } catch {
      hash.update(`D\0${relPath}\0`);
      continue;
    }

    if (stat.isSymbolicLink()) {
      let target = '';
      try {
        target = fs.readlinkSync(fullPath);
      } catch {
        target = '';
      }
      hash.update(`L\0${relPath}\0${target}\0`);
      continue;
    }

    if (!stat.isFile()) {
      hash.update(`O\0${relPath}\0`);
      continue;
    }

    const fileHash = crypto.createHash('sha256').update(fs.readFileSync(fullPath)).digest('hex');
    hash.update(`F\0${relPath}\0${stat.size}\0${fileHash}\0`);
  }

  return {
    scopeMode,
    digest: hash.digest('hex'),
    fileCount: included.length,
    excludedCount,
    files: included,
  };
}

function normalizeBranchRef(ref) {
  if (typeof ref !== 'string' || ref.length === 0) return null;
  if (ref.startsWith('refs/heads/')) return ref.slice('refs/heads/'.length);
  return ref;
}

export async function checkDraftPushFloor({
  rootDir,
  targetRef,
  protectedBranches = DEFAULT_PROTECTED_BRANCHES,
  stagedOrChangedFiles,
}) {
  const startMs = Date.now();
  const violations = [];

  let targetBranch = normalizeBranchRef(targetRef);
  if (!targetBranch && rootDir) {
    targetBranch = await getCurrentBranch(rootDir);
  }

  const protectedList = Array.isArray(protectedBranches) ? protectedBranches : DEFAULT_PROTECTED_BRANCHES;
  if (targetBranch) {
    for (const pattern of protectedList) {
      if (typeof pattern !== 'string' || pattern.length === 0) continue;
      if (targetBranch === pattern || path.posix.matchesGlob(targetBranch, pattern)) {
        violations.push({
          code: 'PF_E_PROTECTED_BRANCH',
          branch: targetBranch,
          pattern,
          message: `direct push to protected branch '${targetBranch}' is blocked`,
        });
        break;
      }
    }
  }

  let secretResult = { ok: true, findings: [] };
  if (Array.isArray(stagedOrChangedFiles)) {
    const hasInlineContent = stagedOrChangedFiles.some((item) => typeof item === 'object' && item !== null);
    if (hasInlineContent) {
      const inlineItems = [];
      const diskPaths = [];
      for (const item of stagedOrChangedFiles) {
        if (typeof item === 'string') {
          diskPaths.push(item);
        } else if (item && typeof item === 'object') {
          if (item.content !== undefined) {
            inlineItems.push(item);
          } else if (typeof item.path === 'string') {
            if (rootDir) diskPaths.push(item.path);
            else inlineItems.push(item);
          }
        }
      }
      const r1 = scanSecrets(inlineItems);
      const r2 = rootDir && diskPaths.length > 0 ? scanFilesFromDisk(rootDir, diskPaths) : scanSecrets(diskPaths);
      const findings = [...r1.findings, ...r2.findings];
      secretResult = { ok: findings.length === 0, findings };
    } else if (rootDir) {
      secretResult = scanFilesFromDisk(rootDir, stagedOrChangedFiles);
    } else {
      secretResult = scanSecrets(stagedOrChangedFiles);
    }
  } else if (rootDir) {
    const snap = await getRepoSnapshot(rootDir);
    const paths = Array.from(new Set([...snap.trackedDirtyFiles, ...snap.untrackedFiles]));
    secretResult = scanFilesFromDisk(rootDir, paths);
  }

  if (!secretResult.ok) {
    for (const finding of secretResult.findings) {
      violations.push({
        code: 'PF_E_SECRET_DETECTED',
        path: finding.path,
        reason: finding.reason,
        match: finding.match,
        message: finding.reason === 'forbidden_filename'
          ? `forbidden secret filename '${finding.path}'`
          : `secret literal prefix '${finding.match}' detected in '${finding.path}'`,
      });
    }
  }

  return {
    ok: violations.length === 0,
    elapsedMs: Date.now() - startMs,
    targetBranch,
    violations,
    secretFindings: secretResult.findings,
  };
}

export function createGitSandboxProvider() {
  return Object.freeze({
    id: 'pf.sandbox.git',
    modes: Object.freeze(['in-place-draft', 'in-place-audited', 'hermetic-worktree']),
    resolveGitCommonDir,
    listGitRemotes,
    getCurrentBranch,
    getRepoSnapshot,
    listBaseRefFiles,
    listChangedFilesSinceBase,
    computeScopeDigest,
    buildPushGuardEnv,
    buildSanitizedExecEnv,
    checkDraftPushFloor,
    runExecBounded,
    createFullWorktree,
    removeWorktreeSafely,
    adoptDirtyIntoWorktree,
    adoptDirtyWorkspace,
    scanWorktreeConcurrency,
    detectRunOverlaps,
    planSerialByOverlap,
    inspectDependencyPoisoning,
    checkDepPoisoning,
    isJunctionOrSymlink,
    unlinkLinksBeforeRemove,
    safeRemoveWorktree,

    async prepare(opts) {
      const mode = opts.mode ?? 'in-place-draft';
      if (mode === 'hermetic-worktree') {
        return createFullWorktree({
          repoRoot: opts.repoRoot,
          slotDir: opts.slotDir,
          commitOid: opts.commitOid ?? 'HEAD',
          sparsePaths: opts.sparsePaths ?? [],
        });
      }
      const snapshot = await getRepoSnapshot(opts.repoRoot);
      return {
        worktreePath: snapshot.toplevelRealpath ?? snapshot.rootRealpath,
        commitOid: snapshot.headSha,
        isolationMode: mode,
        sparseEnabled: false,
        snapshot,
      };
    },

    async exec(opts) {
      const remotes = Array.isArray(opts.pushGuardRemotes)
        ? opts.pushGuardRemotes
        : (opts.cwd ? await listGitRemotes(opts.cwd) : ['origin']);
      return runExecBounded({
        command: opts.command,
        args: opts.args,
        cwd: opts.cwd,
        env: opts.env,
        timeoutMs: opts.timeoutMs,
        maxHeadBytes: opts.maxHeadBytes,
        maxTailBytes: opts.maxTailBytes,
        pushGuardRemotes: remotes,
      });
    },

    async cleanup(opts) {
      if (opts.mode !== 'hermetic-worktree') {
        return { removed: false, worktreePath: opts.worktreePath ?? null, unlinkedLinks: [] };
      }
      return removeWorktreeSafely({
        repoRoot: opts.repoRoot,
        worktreePath: opts.worktreePath,
        activeLeasesLookup: opts.activeLeasesLookup,
      });
    },
  });
}

export function registerGitSandboxCapabilities(registry) {
  const gitProvider = createGitSandboxProvider();
  for (const mode of gitProvider.modes || ['in-place-draft', 'in-place-audited', 'hermetic-worktree']) {
    registry.registerSandboxProvider(mode, gitProvider);
  }
  registry.registerCapability({ id: gitProvider.id || 'pf.sandbox.git', effect: 'write', emits: ['sandbox.ready'] });
  registry.registerCapability({
    id: 'pf.git.snapshot',
    effect: 'read',
    emits: ['pf.draft.oriented', 'pf.integrate.oriented'],
    execute: async ({ run, workspaceRoot }) => {
      const snap = workspaceRoot ? await gitProvider.getRepoSnapshot(workspaceRoot) : { isGitRepo: false };
      return {
        exitCode: 0,
        verdict: 'verified',
        factType: run.lane === 'integrate' ? 'pf.integrate.oriented' : 'pf.draft.oriented',
        payload: snap,
      };
    },
  });
  registry.registerCapability({ id: 'pf.workspace.edit', effect: 'write', emits: ['pf.draft.edited', 'pf.impl.edited'] });
  registry.registerCapability({ id: 'pf.git.land', effect: 'external', emits: ['pf.integrate.landed'] });
  registry.registerCapability({
    id: 'pf.git.adopt_dirty',
    effect: 'write',
    emits: ['pf.git.dirty_adopted'],
    execute: async ({ workspaceRoot, pfHome, input }) => {
      const repoRoot = input?.repoRoot || workspaceRoot;
      const worktreePath = input?.worktreePath || null;
      const backupDir = input?.backupDir || (pfHome ? path.join(pfHome, 'backups') : null);
      if (!repoRoot || !worktreePath || !backupDir) {
        return { exitCode: 1, verdict: 'failed', factType: 'pf.git.dirty_adopted', summary: 'repoRoot, worktreePath, and backupDir are required' };
      }
      const payload = await adoptDirtyIntoWorktree({ repoRoot, worktreePath, backupDir });
      return { exitCode: 0, verdict: 'verified', factType: 'pf.git.dirty_adopted', payload };
    },
  });
  registry.registerCapability({
    id: 'pf.git.concurrency_radar',
    effect: 'read',
    emits: ['pf.git.concurrency_scanned'],
    execute: async ({ workspaceRoot }) => {
      const payload = await scanWorktreeConcurrency({ repoRoot: workspaceRoot });
      return { exitCode: 0, verdict: 'verified', factType: 'pf.git.concurrency_scanned', payload };
    },
  });
  registry.registerCapability({
    id: 'pf.git.dep_guard',
    effect: 'verify',
    emits: ['pf.git.dep_checked'],
    execute: async ({ workspaceRoot, input }) => {
      const worktreeRoot = input?.worktreeRoot || input?.worktreePath || workspaceRoot;
      let mainRoot = input?.mainRoot || input?.primaryRepoRoot || null;
      if (!mainRoot && worktreeRoot) {
        const resolved = await resolveGitCommonDir(worktreeRoot);
        mainRoot = resolved.gitCommonDirRealpath && path.basename(resolved.gitCommonDirRealpath) === '.git'
          ? path.dirname(resolved.gitCommonDirRealpath)
          : workspaceRoot;
      }
      if (!worktreeRoot || !mainRoot) {
        return { exitCode: 1, verdict: 'failed', factType: 'pf.git.dep_checked', summary: 'worktreeRoot and mainRoot are required' };
      }
      const payload = await inspectDependencyPoisoning({ worktreeRoot, mainRoot });
      return {
        exitCode: payload.safe ? 0 : 1,
        verdict: payload.safe ? 'verified' : 'failed',
        factType: 'pf.git.dep_checked',
        payload,
      };
    },
  });
  return gitProvider;
}
