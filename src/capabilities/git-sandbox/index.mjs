import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buildPushGuardEnv, buildSanitizedExecEnv, killProcessTree, MAX_HEAD_BYTES, MAX_TAIL_BYTES, PUSH_GUARD_DISABLED_URL, resolveWindowsCmdShim, runExecBounded, SAFE_ENV_ALLOWLIST, STRIPPED_ENV_KEYS, validateNonShellArgv } from './exec-bounded.mjs';
import { compareLex, getCurrentBranch, getRepoSnapshot, isPathInside, listBaseRefFiles, listChangedFilesSinceBase, listGitRemotes, matchesPatternList, parsePorcelainV2Z, resolveGitCommonDir, runGit, splitNul, toPosixPath } from './git-inspect.mjs';
import { listRunFacts } from '../../kernel/facts.mjs';
import { recordFileEdit } from '../../kernel/graph.mjs';
import { createInterrupt, listActiveApprovals } from '../../kernel/policy.mjs';
import { evaluateRules } from '../../kernel/rules.mjs';
import { canonicalJson, normalizeRow, sha256Hex } from '../../kernel/store.mjs';
import { createFullWorktree, removeWorktreeSafely } from './worktree.mjs';
import { adoptDirtyIntoWorktree, adoptDirtyWorkspace } from './adopt-dirty.mjs';
import { detectRunOverlaps, planSerialByOverlap, scanWorktreeConcurrency } from './concurrency-radar.mjs';
import { checkDepPoisoning, inspectDependencyPoisoning, isJunctionOrSymlink, safeRemoveWorktree, unlinkLinksBeforeRemove } from './dep-guard.mjs';
import { scanFilesFromDisk, scanSecrets } from '../verify-gates/secrets.mjs';

export * from './adopt-dirty.mjs';
export * from './concurrency-radar.mjs';
export * from './dep-guard.mjs';

export { buildPushGuardEnv, buildSanitizedExecEnv, compareLex, createFullWorktree, getCurrentBranch, getRepoSnapshot, isPathInside, killProcessTree, listBaseRefFiles, listChangedFilesSinceBase, listGitRemotes, matchesPatternList, MAX_HEAD_BYTES, MAX_TAIL_BYTES, parsePorcelainV2Z, PUSH_GUARD_DISABLED_URL, removeWorktreeSafely, resolveGitCommonDir, resolveWindowsCmdShim, runExecBounded, SAFE_ENV_ALLOWLIST, STRIPPED_ENV_KEYS, toPosixPath, validateNonShellArgv };

export const DEFAULT_NON_CODE_GLOBS = Object.freeze(['**/*.md', 'docs/**', 'LICENSE*']);
export const DEFAULT_PROTECTED_BRANCHES = Object.freeze(['main', 'master']);
const matchesAnyGlob = matchesPatternList;

export async function computeScopeDigest({ rootDir, scopeMode = 'exclude-non-code', scopeGlobs = [], nonCodeGlobs = DEFAULT_NON_CODE_GLOBS }) {
  const resolved = await resolveGitCommonDir(rootDir);
  const cwd = resolved.toplevelRealpath ?? resolved.rootRealpath;
  const trackedRes = await runGit(cwd, ['ls-files', '-z']);
  const candidateSet = new Set();
  if (trackedRes.exitCode === 0) for (const p of splitNul(trackedRes.stdout)) candidateSet.add(toPosixPath(p));
  const untrackedRes = await runGit(cwd, ['ls-files', '--others', '--exclude-standard', '-z']);
  if (untrackedRes.exitCode === 0) for (const p of splitNul(untrackedRes.stdout)) candidateSet.add(toPosixPath(p));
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
  registry.registerCapability({
    id: 'pf.git.snapshot',
    effect: 'read',
    emits: ['pf.draft.oriented', 'pf.integrate.oriented'],
    metadata: { group: 'workspace', defaultRole: 'coordinator', defaultSandbox: 'read-only', preset: true, supportsSlot: false },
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
  registry.registerCapability({
    id: 'pf.workspace.edit',
    effect: 'write',
    emits: ['pf.draft.edited', 'pf.impl.edited'],
    metadata: { group: 'workspace', defaultRole: 'implementer', defaultSandbox: 'sandbox-write', preset: true, supportsSlot: false },
    execute: async ({ store, run, lease, workspaceRoot, input, epoch }) => {
      const effectiveRoot = run?.worktree_path || workspaceRoot;
      const factType = run?.lane === 'integrate' ? 'pf.impl.edited' : 'pf.draft.edited';
      if (!effectiveRoot) return { exitCode: 1, verdict: 'failed', factType, summary: 'workspaceRoot unavailable' };
      const snap = await gitProvider.getRepoSnapshot(effectiveRoot);
      const cwd = snap.toplevelRealpath ?? snap.rootRealpath ?? effectiveRoot;
      const changedSet = new Set();
      if (snap.isGitRepo) {
        for (const p of [...snap.trackedDirtyFiles, ...snap.stagedFiles, ...snap.untrackedFiles]) changedSet.add(p);
        if (run?.base_ref_oid) {
          const diff = await gitProvider.listChangedFilesSinceBase(cwd, run.base_ref_oid);
          if (diff.ok) for (const p of diff.files) changedSet.add(p);
        }
      } else {
        const walkNonGit = (dir) => {
          for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
            if (ent.name === '.git' || ent.name === 'node_modules') continue;
            const full = path.join(dir, ent.name);
            if (ent.isDirectory()) walkNonGit(full);
            else changedSet.add(toPosixPath(path.relative(cwd, full)));
          }
        };
        walkNonGit(cwd);
      }
      const changedFiles = Array.from(changedSet).sort(compareLex);
      const globs = Array.isArray(lease?.writableGlobs) ? lease.writableGlobs : ['**/*'];
      const outside = changedFiles.filter((p) => !matchesPatternList(p, globs));
      if (outside.length > 0) {
        return { exitCode: 1, verdict: 'failed', factType, summary: `Edited paths outside writableGlobs: ${outside.join(', ')}`, payload: { code: 'PF_E_WRITE_OUTSIDE_LEASE', outside } };
      }
      if (store && run) for (const p of changedFiles) recordFileEdit(store, run.run_id, p);
      const scopeMode = epoch?.scopeMode || (run?.lane === 'integrate' ? 'exclude-non-code' : 'narrow-glob');
      let scopeDigests = {};
      if (snap.isGitRepo) {
        const sc = await computeScopeDigest({ rootDir: cwd, scopeMode });
        scopeDigests = { [sc.scopeMode]: sc.digest };
      } else {
        const h = crypto.createHash('sha256');
        for (const rel of changedFiles) {
          try { h.update(`F\0${rel}\0`).update(fs.readFileSync(path.join(cwd, rel))); } catch {}
        }
        scopeDigests = { [scopeMode]: h.digest('hex') };
      }
      if (store && run) {
        let frozenSnapshot = null;
        try { frozenSnapshot = JSON.parse(run.frozen_snapshot_json || '{}'); } catch {}
        const facts = listRunFacts(store, run.run_id);
        const ruleRes = evaluateRules({ store, workspaceId: run.workspace_id, runId: run.run_id, action: 'edit', targetPaths: changedFiles, facts, changedFilesCount: changedFiles.length, frozenSnapshot });
        if (ruleRes.verdict === 'deny') {
          return { exitCode: 1, verdict: 'failed', factType, scopeDigests, summary: 'Blocked by active rule', payload: { code: 'PF_E_RULE_BLOCKED', ruleTrace: ruleRes.ruleTrace } };
        }
        if (ruleRes.verdict === 'require_approval') {
          const scopeKey = canonicalJson(scopeDigests);
          const approved = listActiveApprovals(store, run.run_id).some((a) => a.scope?.challengeTuple?.scopeDigest === scopeKey);
          if (!approved) {
            const intr = createInterrupt(store, {
              workspaceId: run.workspace_id, runId: run.run_id, kind: 'approval',
              dedupKey: `approval:edit:${sha256Hex(scopeKey).slice(0, 12)}`,
              challengeTuple: { runId: run.run_id, action: 'edit', scopeDigest: scopeKey, changedFiles },
              machineTruth: { changedFiles, diffSummary: `${changedFiles.length} file(s)`, ruleTrace: ruleRes.ruleTrace.filter((t) => t.fired) },
              aiClaim: { actor: input?.actor || 'implementer' },
            });
            return { exitCode: 1, verdict: 'failed', factType, scopeDigests, summary: `Approval required (${intr.shortCode})`, payload: { code: 'PF_E_AWAITING_HUMAN', shortCode: intr.shortCode } };
          }
        }
      }
      return { exitCode: 0, verdict: 'verified', factType, scopeDigests, payload: { changedFiles, actor: input?.actor || 'implementer', sessionKey: run?.session_key ?? null } };
    },
  });
  registry.registerCapability({
    id: 'pf.git.land',
    effect: 'external',
    emits: ['pf.integrate.landed'],
    metadata: { group: 'workspace', defaultRole: 'coordinator', defaultSandbox: 'external-oneway', preset: true, supportsSlot: false },
    execute: async ({ store, run, workspaceRoot, input, epoch }) => {
      const effectiveRoot = run?.worktree_path || workspaceRoot;
      if (!effectiveRoot) return { exitCode: 1, verdict: 'failed', factType: 'pf.integrate.landed', summary: 'workspaceRoot unavailable' };
      if (store && run && run.lane === 'integrate' && (run.peak_risk_tier === 'high' || run.risk_tier === 'high')) {
        const facts = listRunFacts(store, run.run_id);
        const hasFault = facts.some((f) => f && f.type === 'pf.verify.fault_inject_ok' && f.verdict === 'verified');
        const hasHuman = listActiveApprovals(store, run.run_id).length > 0;
        if (!hasFault && !hasHuman) {
          return { exitCode: 1, verdict: 'failed', factType: 'pf.integrate.landed', scopeDigests: epoch?.scopeDigests || {}, summary: 'High-risk run requires fault injection or human approval before landing', payload: { code: 'PF_E_HIGH_RISK_UNVERIFIED' } };
        }
      }
      const snap = await gitProvider.getRepoSnapshot(effectiveRoot);
      const cwd = snap.toplevelRealpath ?? snap.rootRealpath ?? effectiveRoot;
      let protectedBranches = DEFAULT_PROTECTED_BRANCHES;
      let allowProtectedPush = false;
      if (store && run) {
        const rootRow = normalizeRow(store.db.prepare('SELECT protected_branches_json FROM workspace_roots WHERE workspace_id = ? ORDER BY created_at ASC LIMIT 1').get(run.workspace_id));
        const wsRow = normalizeRow(store.db.prepare('SELECT config_json FROM workspaces WHERE workspace_id = ?').get(run.workspace_id));
        try { const parsed = JSON.parse(rootRow?.protected_branches_json || '[]'); if (Array.isArray(parsed) && parsed.length > 0) protectedBranches = parsed; } catch {}
        try { allowProtectedPush = JSON.parse(wsRow?.config_json || '{}')?.allowProtectedPush === true; } catch {}
      }
      const scanCandidates = new Set([...(snap.trackedDirtyFiles || []), ...(snap.stagedFiles || []), ...(snap.untrackedFiles || [])]);
      if (snap.isGitRepo && run?.base_ref_oid) {
        const diffSinceBase = await listChangedFilesSinceBase(cwd, run.base_ref_oid);
        if (diffSinceBase?.ok && Array.isArray(diffSinceBase.files)) for (const p of diffSinceBase.files) scanCandidates.add(p);
      }
      const fullSecretCheck = scanFilesFromDisk(cwd, [...scanCandidates]);
      if (!fullSecretCheck.ok) {
        return { exitCode: 1, verdict: 'failed', factType: 'pf.integrate.landed', scopeDigests: epoch?.scopeDigests || {}, summary: 'Full-tree secret scan failed before landing', payload: { code: 'PF_E_SECRETS_DETECTED', findings: fullSecretCheck.findings } };
      }
      if (snap.isGitRepo && snap.branch && matchesPatternList(snap.branch, protectedBranches) && !allowProtectedPush && (snap.trackedDirty || snap.untrackedFiles.length > 0)) {
        return { exitCode: 1, verdict: 'failed', factType: 'pf.integrate.landed', scopeDigests: epoch?.scopeDigests || {}, summary: `Direct dirty landing on protected branch "${snap.branch}" is blocked`, payload: { code: 'PF_E_PROTECTED_BRANCH', branch: snap.branch } };
      }
      let headSha = snap.headSha ?? null;
      if (snap.isGitRepo && input?.commitMessage && (snap.trackedDirty || snap.untrackedFiles.length > 0)) {
        const addRes = await runGit(cwd, ['add', '-A']);
        if (addRes.exitCode !== 0) return { exitCode: 1, verdict: 'failed', factType: 'pf.integrate.landed', summary: addRes.stderr || 'git add failed' };
        const commitRes = await runGit(cwd, ['commit', '-m', String(input.commitMessage)]);
        if (commitRes.exitCode !== 0) return { exitCode: 1, verdict: 'failed', factType: 'pf.integrate.landed', summary: commitRes.stderr || commitRes.stdout || 'git commit failed' };
        headSha = (await gitProvider.getRepoSnapshot(cwd)).headSha ?? headSha;
      }
      return { exitCode: 0, verdict: 'verified', factType: 'pf.integrate.landed', scopeDigests: epoch?.scopeDigests || {}, payload: { branch: snap.branch ?? null, headSha, landed: true } };
    },
  });
  registry.registerCapability({
    id: 'pf.git.adopt_dirty',
    effect: 'write',
    emits: ['pf.git.dirty_adopted'],
    metadata: { group: 'workspace', defaultRole: 'coordinator', defaultSandbox: 'sandbox-write', preset: false, supportsSlot: false },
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
    metadata: { group: 'workspace', defaultRole: 'coordinator', defaultSandbox: 'read-only', preset: false, supportsSlot: false },
    execute: async ({ workspaceRoot }) => {
      const payload = await scanWorktreeConcurrency({ repoRoot: workspaceRoot });
      return { exitCode: 0, verdict: 'verified', factType: 'pf.git.concurrency_scanned', payload };
    },
  });
  registry.registerCapability({
    id: 'pf.git.dep_guard',
    effect: 'verify',
    emits: ['pf.git.dep_checked'],
    metadata: { group: 'workspace', defaultRole: 'implementer', defaultSandbox: 'read-only', preset: false, supportsSlot: false },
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