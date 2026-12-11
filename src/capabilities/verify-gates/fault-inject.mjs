// Conditional 2-phase (fail -> restore) fault injection gate anchored to immutable baseRefOid.
// Emits tests_deleted waiting_human interrupt when base tests were removed; emits honest
// legacy-untested degraded skip (never fake verified) when baseRefOid had no automated tests. Zero regex.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { compareLex, getRepoSnapshot, isPathInside, listBaseRefFiles, matchesPatternList, runExecBounded, toPosixPath } from '../git-sandbox/index.mjs';

export const DEFAULT_TEST_FILE_GLOBS = Object.freeze([
  '**/*.test.*', '**/*.spec.*', '**/*_test.*', '**/test_*.*',
  'test/**', 'tests/**', '__tests__/**', 'spec/**', '**/__tests__/**', '**/tests/**', '**/test/**',
]);
export const NON_TEST_DOC_GLOBS = Object.freeze(['**/*.md', '**/*.txt', '**/.gitkeep']);
export const isAutomatedTestPath = (relPath, globs = DEFAULT_TEST_FILE_GLOBS) => !matchesPatternList(relPath, NON_TEST_DOC_GLOBS) && matchesPatternList(relPath, globs);

export async function hasAutomatedTests(repoRootOrOpts, baseRefOidArg, optsArg = {}) {
  const opts = typeof repoRootOrOpts === 'object' && repoRootOrOpts !== null
    ? repoRootOrOpts
    : { repoRoot: repoRootOrOpts, baseRefOid: baseRefOidArg, ...optsArg };
  const rootDir = opts.repoRoot || opts.rootDir;
  const baseRefOid = opts.baseRefOid;
  const testGlobs = Array.isArray(opts.testGlobs) ? opts.testGlobs : DEFAULT_TEST_FILE_GLOBS;

  let files = [];
  let error = null;
  if (typeof opts.gitExec === 'function') {
    const r = await opts.gitExec(['ls-tree', '-r', '--name-only', '-z', baseRefOid], { cwd: rootDir });
    if (r?.exitCode === 0 && r.stdout) files = String(r.stdout).split('\0').filter(Boolean).map(toPosixPath).sort(compareLex);
  } else {
    const listed = await listBaseRefFiles(rootDir, baseRefOid);
    files = listed.ok ? listed.files : [];
    error = listed.error ?? null;
  }
  const baselineTestPaths = files.filter((p) => isAutomatedTestPath(p, testGlobs));
  return { hasTests: baselineTestPaths.length > 0, baseRefOid: baseRefOid ?? null, baselineTestPaths, baselineTestCount: baselineTestPaths.length, error };
}

export async function listCurrentTestFiles(rootDir, testGlobs = DEFAULT_TEST_FILE_GLOBS, { requireNonEmpty = true } = {}) {
  const snap = await getRepoSnapshot(rootDir);
  const cwd = snap.toplevelRealpath ?? snap.rootRealpath ?? rootDir;
  const res = await runExecBounded({ command: 'git', args: ['ls-files', '-z'], cwd, timeoutMs: 15_000 });
  const set = new Set();
  const addIfPresent = (rel) => {
    try {
      const st = fs.statSync(path.resolve(cwd, rel));
      if (st.isFile() && (!requireNonEmpty || st.size > 0)) set.add(rel);
    } catch {}
  };
  if (res.exitCode === 0 && res.stdout) for (const rel of res.stdout.split('\0')) if (rel) addIfPresent(toPosixPath(rel));
  for (const rel of snap.untrackedFiles) addIfPresent(rel);
  return [...set].filter((p) => isAutomatedTestPath(p, testGlobs)).sort(compareLex);
}

async function execTestCap(testCap, cwd, sandboxExec) {
  if (typeof testCap === 'function') {
    const r = await testCap({ cwd });
    return { exitCode: typeof r?.exitCode === 'number' ? r.exitCode : (r?.ok ? 0 : 1), stdout: String(r?.stdout ?? ''), stderr: String(r?.stderr ?? '') };
  }
  if (testCap && typeof testCap.execute === 'function') {
    const r = await testCap.execute({ cwd });
    return { exitCode: typeof r?.exitCode === 'number' ? r.exitCode : (r?.ok ? 0 : 1), stdout: String(r?.stdout ?? ''), stderr: String(r?.stderr ?? '') };
  }
  const command = testCap?.command;
  const args = Array.isArray(testCap?.args) ? testCap.args : [];
  const timeoutMs = typeof testCap?.timeoutMs === 'number' ? testCap.timeoutMs : 30_000;
  if (typeof sandboxExec === 'function') return sandboxExec({ command, args, cwd, timeoutMs });
  return runExecBounded({ command, args, cwd, timeoutMs });
}

async function readTreeDigest(cwd, gitExec) {
  const res = typeof gitExec === 'function'
    ? await gitExec(['write-tree'], { cwd })
    : await runExecBounded({ command: 'git', args: ['write-tree'], cwd, timeoutMs: 10_000 });
  return res?.exitCode === 0 ? String(res.stdout ?? '').trim() : null;
}

export async function runFaultInjection(opts = {}) {
  const {
    worktreePath,
    repoRoot = worktreePath,
    baseRefOid,
    headSha = null,
    lane = 'integrate',
    riskTier = 'high',
    testCap,
    mutationPlan,
    gitExec = null,
    sandboxExec = null,
    testGlobs = DEFAULT_TEST_FILE_GLOBS,
  } = opts;

  if (lane !== 'integrate' || riskTier !== 'high') {
    return {
      ok: true,
      skipped: true,
      verdict: 'verified',
      skipReason: 'not_high_risk_integrate',
      interruptKind: null,
      canItFailWitness: null,
    };
  }

  const baseInfo = await hasAutomatedTests(repoRoot, baseRefOid, { gitExec, testGlobs });
  if (!baseInfo.hasTests) {
    // Honest legacy-untested skip: never emits fake 'verified'!
    return {
      ok: true,
      skipped: true,
      verdict: 'degraded',
      skipReason: 'legacy-untested',
      interruptKind: null,
      baselineTestCount: 0,
      canItFailWitness: null,
    };
  }

  const currentTests = await listCurrentTestFiles(worktreePath, testGlobs);
  if (currentTests.length === 0) {
    return {
      ok: false,
      skipped: false,
      verdict: 'failed',
      status: 'waiting_human',
      code: 'PF_E_TESTS_DELETED',
      interruptKind: 'tests_deleted',
      reason: 'tests_deleted',
      baselineTestCount: baseInfo.baselineTestCount,
      currentTestCount: 0,
      deletedTestPaths: baseInfo.baselineTestPaths,
      canItFailWitness: null,
    };
  }

  if (!mutationPlan || typeof mutationPlan.targetPath !== 'string' || mutationPlan.targetPath.length === 0) {
    return { ok: false, skipped: false, verdict: 'failed', code: 'PF_E_INVALID_MUTATION_PLAN', reason: 'mutationPlan.targetPath is required', canItFailWitness: null };
  }

  const resolvedRoot = fs.realpathSync(worktreePath);
  const fullTarget = path.resolve(resolvedRoot, mutationPlan.targetPath);
  if (!isPathInside(resolvedRoot, fullTarget) || !fs.existsSync(fullTarget)) {
    return { ok: false, skipped: false, verdict: 'failed', code: 'PF_E_INVALID_MUTATION_TARGET', reason: `Invalid mutation target: ${mutationPlan.targetPath}`, canItFailWitness: null };
  }

  const originalBytes = fs.readFileSync(fullTarget);
  const originalSha = crypto.createHash('sha256').update(originalBytes).digest('hex');
  const preTreeDigest = await readTreeDigest(resolvedRoot, gitExec);

  let mutatedBytes;
  if (Buffer.isBuffer(mutationPlan.mutatedBytes)) {
    mutatedBytes = mutationPlan.mutatedBytes;
  } else if (typeof mutationPlan.mutatedContent === 'string') {
    mutatedBytes = Buffer.from(mutationPlan.mutatedContent, 'utf8');
  } else if (typeof mutationPlan.findText === 'string' && typeof mutationPlan.replaceText === 'string') {
    const origText = originalBytes.toString('utf8');
    const idx = origText.indexOf(mutationPlan.findText);
    if (idx === -1) {
      return { ok: false, skipped: false, verdict: 'failed', code: 'PF_E_MUTATION_NO_MATCH', reason: 'findText not found in targetPath', canItFailWitness: null };
    }
    mutatedBytes = Buffer.from(
      origText.slice(0, idx) + mutationPlan.replaceText + origText.slice(idx + mutationPlan.findText.length),
      'utf8'
    );
  } else {
    return { ok: false, skipped: false, verdict: 'failed', code: 'PF_E_INVALID_MUTATION_PLAN', reason: 'mutationPlan requires mutatedContent, mutatedBytes, or findText+replaceText', canItFailWitness: null };
  }

  let failRes;
  try {
    // Phase 1: Inject fault & verify tests catch it (exitCode !== 0).
    fs.writeFileSync(fullTarget, mutatedBytes);
    failRes = await execTestCap(testCap, resolvedRoot, sandboxExec);
  } finally {
    // Always restore exact original bytes.
    fs.writeFileSync(fullTarget, originalBytes);
  }

  const restoredSha = crypto.createHash('sha256').update(fs.readFileSync(fullTarget)).digest('hex');
  const postTreeDigest = await readTreeDigest(resolvedRoot, gitExec);
  const treeRestored = restoredSha === originalSha && (!preTreeDigest || !postTreeDigest || preTreeDigest === postTreeDigest);

  if (failRes.exitCode === 0) {
    return {
      ok: false,
      skipped: false,
      verdict: 'failed',
      code: 'WEAK_TESTS_SURVIVED_MUTATION',
      headSha,
      baseRefOid,
      treeRestored,
      canItFailWitness: {
        mutatedTarget: toPosixPath(mutationPlan.targetPath),
        failExitCode: 0,
        restoredExitCode: null,
        verified: false,
      },
    };
  }

  // Phase 2: Re-run tests on restored workspace & verify pass (exitCode === 0).
  const restoreRes = await execTestCap(testCap, resolvedRoot, sandboxExec);
  const verified = treeRestored && failRes.exitCode !== 0 && restoreRes.exitCode === 0;
  return {
    ok: verified,
    skipped: false,
    verdict: verified ? 'verified' : 'failed',
    code: verified ? null : 'PF_E_FAULT_RESTORE_FAILED',
    headSha,
    baseRefOid,
    treeRestored,
    canItFailWitness: {
      mutatedTarget: toPosix(mutationPlan.targetPath),
      failExitCode: failRes.exitCode,
      restoredExitCode: restoreRes.exitCode,
      verified,
    },
  };
}
