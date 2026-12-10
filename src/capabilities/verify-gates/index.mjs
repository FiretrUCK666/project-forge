import fs from 'node:fs';
import path from 'node:path';
import {
  computeScopeDigest,
  getRepoSnapshot,
  listBaseRefFiles,
  listChangedFilesSinceBase,
  runExecBounded,
} from '../git-sandbox/index.mjs';
import {
  ALLOWED_ENV_TEMPLATES,
  FORBIDDEN_SECRET_BASENAMES,
  FORBIDDEN_SECRET_EXTENSIONS,
  hasSecretPrefixToken,
  isForbiddenSecretFilename,
  MAX_SECRET_SCAN_BYTES,
  scanFilesFromDisk,
  scanSecrets,
  SECRET_PREFIXES,
} from './secrets.mjs';
import {
  BLOCKER_NORMALIZERS,
  computeBlockerFingerprint,
  normalizeBlockerString,
} from './blocker-normalizer.mjs';
import { discoverSkills, prepareSkillPayload, readSkillContent } from './skill-discovery.mjs';
import { assertValidProofBundle, validateProofBundle } from './proof-bundle.mjs';
import {
  assertPhaseAGreen,
  buildPhaseB1Context,
  buildPhaseB2Context,
  canUnlockPhaseB2,
  interrogateFindings,
  validateReviewVerdict,
} from './review-gate.mjs';
import { runFaultInjection } from './fault-inject.mjs';
import { fenceUntrustedAdvisoryText, hasVerifiedOsSandbox, runUntrustedScan } from './untrusted-scan.mjs';
import { ControlledMcpSubBackend, findBlockedPortInArgs, isBlockedLocalhostPortUrl } from './mcp-subbackend.mjs';
import { runBaselineDifferentialProbe } from './env-probe.mjs';

export * from './skill-discovery.mjs';
export * from './proof-bundle.mjs';
export * from './review-gate.mjs';
export * from './fault-inject.mjs';
export * from './untrusted-scan.mjs';
export * from './mcp-subbackend.mjs';
export * from './env-probe.mjs';

export {
  ALLOWED_ENV_TEMPLATES, BLOCKER_NORMALIZERS, computeBlockerFingerprint, FORBIDDEN_SECRET_BASENAMES,
  FORBIDDEN_SECRET_EXTENSIONS, hasSecretPrefixToken, isForbiddenSecretFilename, MAX_SECRET_SCAN_BYTES,
  normalizeBlockerString, scanFilesFromDisk, scanSecrets, SECRET_PREFIXES,
};

export const DEFAULT_TEST_FILE_GLOBS = Object.freeze([
  '**/*.test.*', '**/*.spec.*', '**/*_test.*', '**/test_*.*',
  'test/**', 'tests/**', '__tests__/**', 'spec/**', '**/__tests__/**', '**/tests/**', '**/test/**',
]);

const NON_TEST_DOC_GLOBS = Object.freeze(['**/*.md', '**/*.txt', '**/.gitkeep']);

export const DEFAULT_PROTECTED_PATHS = Object.freeze([
  '.github/workflows/**', '.gitlab-ci.yml', '.project-forge.json',
  'AGENTS.md', '**/AGENTS.md', 'CLAUDE.md', '**/CLAUDE.md',
]);

export const DEFAULT_SKILL_ROOTS = Object.freeze(['.agents/skills/**']);

function toPosixPath(p) {
  return String(p ?? '').replaceAll('\\', '/');
}

function compareLex(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function matchesPatternList(relPath, patterns) {
  if (!Array.isArray(patterns) || patterns.length === 0) return false;
  const norm = toPosixPath(relPath);
  for (const raw of patterns) {
    if (typeof raw !== 'string' || raw.length === 0) continue;
    const pat = toPosixPath(raw);
    if (norm === pat) return true;
    if (path.posix.matchesGlob(norm, pat)) return true;
    if (pat.endsWith('/') && path.posix.matchesGlob(norm, `${pat}**`)) return true;
    if (!pat.includes('*') && !pat.includes('?') && norm.startsWith(`${pat}/`)) return true;
  }
  return false;
}

function isAutomatedTestPath(relPath, testGlobs) {
  if (matchesPatternList(relPath, NON_TEST_DOC_GLOBS)) return false;
  return matchesPatternList(relPath, testGlobs);
}

export async function runUntrackedHygieneGate({ rootDir, allowlistGlobs = [] }) {
  const snapshot = await getRepoSnapshot(rootDir);
  const candidates = new Map();

  for (const p of snapshot.untrackedFiles) {
    candidates.set(p, 'untracked');
  }
  for (const p of snapshot.infoExcludeFiles) {
    if (!candidates.has(p)) {
      candidates.set(p, 'info_exclude');
    }
  }

  const violations = [];
  const sortedPaths = Array.from(candidates.keys()).sort(compareLex);

  for (const relPath of sortedPaths) {
    if (!matchesPatternList(relPath, allowlistGlobs)) {
      violations.push({
        path: relPath,
        source: candidates.get(relPath),
      });
    }
  }

  const ok = violations.length === 0;
  return {
    ok,
    verdict: ok ? 'verified' : 'failed',
    code: ok ? null : 'PF_E_UNTRACKED_HYGIENE',
    checkedCount: sortedPaths.length,
    violations,
    unexpectedUntracked: violations.map((v) => v.path),
  };
}

function collectNonGitFiles(rootDir, baseDir = rootDir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(baseDir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const full = path.join(baseDir, entry.name);
    if (entry.isDirectory()) {
      collectNonGitFiles(rootDir, full, out);
    } else {
      out.push(toPosixPath(path.relative(rootDir, full)));
    }
  }
  return out;
}

export async function runHygieneAndSecretsGate({ rootDir, allowlistGlobs = [], baseRefOid = null }) {
  const snapshot = await getRepoSnapshot(rootDir);
  const cwd = snapshot.toplevelRealpath ?? snapshot.rootRealpath;
  const hygiene = await runUntrackedHygieneGate({ rootDir: cwd, allowlistGlobs });

  const fileSet = new Set();
  if (snapshot.isGitRepo) {
    for (const p of snapshot.trackedDirtyFiles) fileSet.add(p);
    for (const p of snapshot.stagedFiles) fileSet.add(p);
    for (const p of snapshot.untrackedFiles) fileSet.add(p);
    for (const p of snapshot.infoExcludeFiles) fileSet.add(p);
    if (baseRefOid) {
      const diffRes = await listChangedFilesSinceBase(cwd, baseRefOid);
      if (diffRes.ok) for (const p of diffRes.files) fileSet.add(p);
    }
  } else {
    for (const p of collectNonGitFiles(cwd)) fileSet.add(p);
  }

  const allFiles = Array.from(fileSet).sort(compareLex);
  const secrets = scanFilesFromDisk(cwd, allFiles);
  const ok = hygiene.ok && secrets.ok;
  return {
    ok,
    verdict: ok ? 'verified' : 'failed',
    code: !hygiene.ok ? hygiene.code : (!secrets.ok ? 'PF_E_SECRET_DETECTED' : null),
    hygiene,
    secrets,
    scannedCount: allFiles.length,
  };
}

export async function hasAutomatedTestsAtBase({
  rootDir,
  baseRefOid,
  testGlobs = DEFAULT_TEST_FILE_GLOBS,
}) {
  const listed = await listBaseRefFiles(rootDir, baseRefOid);
  if (!listed.ok) {
    return {
      hasTests: false,
      baseRefOid: baseRefOid ?? null,
      baselineTestPaths: [],
      baselineTestCount: 0,
      error: listed.error,
    };
  }

  const baselineTestPaths = listed.files.filter((p) => isAutomatedTestPath(p, testGlobs));
  return {
    hasTests: baselineTestPaths.length > 0,
    baseRefOid,
    baselineTestPaths,
    baselineTestCount: baselineTestPaths.length,
    error: null,
  };
}

export async function detectTestsDeleted({
  rootDir,
  baseRefOid,
  candidateFiles,
  testGlobs = DEFAULT_TEST_FILE_GLOBS,
}) {
  const baseInfo = await hasAutomatedTestsAtBase({ rootDir, baseRefOid, testGlobs });
  if (!baseInfo.hasTests) {
    return {
      testsDeleted: false,
      hasBaseTests: false,
      skipReason: 'legacy-untested',
      code: null,
      interruptKind: null,
      baselineTestCount: 0,
      currentTestCount: 0,
      deletedTestPaths: [],
    };
  }

  let currentTestPaths;
  if (Array.isArray(candidateFiles)) {
    currentTestPaths = candidateFiles.map(toPosixPath).filter((p) => isAutomatedTestPath(p, testGlobs));
  } else {
    const snap = await getRepoSnapshot(rootDir);
    const cwd = snap.toplevelRealpath ?? snap.rootRealpath;
    const lsRes = await runExecBounded({
      command: 'git',
      args: ['ls-files', '-z'],
      cwd,
      timeoutMs: 15_000,
    });
    const currentSet = new Set();
    if (lsRes.exitCode === 0 && lsRes.stdout) {
      for (const rel of lsRes.stdout.split('\0')) {
        if (!rel) continue;
        const norm = toPosixPath(rel);
        if (fs.existsSync(path.resolve(cwd, norm))) {
          currentSet.add(norm);
        }
      }
    }
    for (const rel of snap.untrackedFiles) {
      if (fs.existsSync(path.resolve(cwd, rel))) {
        currentSet.add(rel);
      }
    }
    currentTestPaths = Array.from(currentSet).filter((p) => isAutomatedTestPath(p, testGlobs)).sort(compareLex);
  }

  const currentSet = new Set(currentTestPaths);
  const deletedTestPaths = baseInfo.baselineTestPaths.filter((p) => !currentSet.has(p));
  const testsDeleted = currentTestPaths.length === 0;

  return {
    testsDeleted,
    hasBaseTests: true,
    skipReason: null,
    code: testsDeleted ? 'PF_E_TESTS_DELETED' : null,
    interruptKind: testsDeleted ? 'tests_deleted' : null,
    baselineTestCount: baseInfo.baselineTestCount,
    currentTestCount: currentTestPaths.length,
    deletedTestPaths,
  };
}

export function detectVerifierModified({
  changedFiles = [],
  registeredVerifierPaths = [],
  protectedPaths = [],
  skillRoots = DEFAULT_SKILL_ROOTS,
}) {
  const matchedVerifierPaths = [];
  const matchedProtectedPaths = [];
  const matchedSkillPaths = [];
  const allMatchedSet = new Set();

  if (Array.isArray(changedFiles)) {
    for (const raw of changedFiles) {
      if (typeof raw !== 'string' || raw.length === 0) continue;
      const norm = toPosixPath(raw);

      if (matchesPatternList(norm, registeredVerifierPaths)) {
        matchedVerifierPaths.push(norm);
        allMatchedSet.add(norm);
      }
      if (matchesPatternList(norm, protectedPaths)) {
        matchedProtectedPaths.push(norm);
        allMatchedSet.add(norm);
      }
      if (matchesPatternList(norm, skillRoots)) {
        matchedSkillPaths.push(norm);
        allMatchedSet.add(norm);
      }
    }
  }

  matchedVerifierPaths.sort(compareLex);
  matchedProtectedPaths.sort(compareLex);
  matchedSkillPaths.sort(compareLex);
  const allMatchedPaths = Array.from(allMatchedSet).sort(compareLex);
  const verifierModified = allMatchedPaths.length > 0;

  return {
    verifierModified,
    code: verifierModified ? 'PF_E_VERIFIER_MODIFIED' : null,
    interruptKind: verifierModified ? 'verifier_modified' : null,
    matchedVerifierPaths,
    matchedProtectedPaths,
    matchedSkillPaths,
    allMatchedPaths,
  };
}

export async function runHermeticOrAuditedVerify({
  rootDir,
  lane = 'integrate',
  isolationMode = 'in-place-audited',
  command,
  args = [],
  env = {},
  baseRefOid = null,
  allowlistGlobs = [],
  registeredVerifierPaths = [],
  protectedPaths = [],
  skillRoots = DEFAULT_SKILL_ROOTS,
  scopeGlobs = [],
  timeoutMs = 60_000,
  pushGuardRemotes = null,
}) {
  const snapshot = await getRepoSnapshot(rootDir);
  const cwd = snapshot.toplevelRealpath ?? snapshot.rootRealpath;

  const changedSet = new Set([...snapshot.trackedDirtyFiles, ...snapshot.untrackedFiles]);
  if (baseRefOid) {
    const diffRes = await listChangedFilesSinceBase(cwd, baseRefOid);
    if (diffRes.ok) {
      for (const p of diffRes.files) changedSet.add(p);
    }
  }
  const changedFiles = Array.from(changedSet).sort(compareLex);

  const scopeMode = lane === 'draft' && Array.isArray(scopeGlobs) && scopeGlobs.length > 0
    ? 'narrow-glob'
    : 'exclude-non-code';
  const scope = await computeScopeDigest({ rootDir: cwd, scopeMode, scopeGlobs });

  const makeBlockedResult = (fields) => {
    const rawBlocker = fields.blockerText ?? fields.code ?? 'verification_blocked';
    const normalizedBlocker = normalizeBlockerString(rawBlocker);
    return {
      verdict: 'failed',
      code: fields.code,
      interruptKind: fields.interruptKind ?? null,
      lane,
      isolationMode,
      scopeMode,
      scopeDigest: scope.digest,
      baseRefOid,
      headSha: snapshot.headSha,
      treeDigest: snapshot.treeDigest,
      exitCode: -1,
      timedOut: false,
      durationMs: 0,
      stdout: '',
      stderr: '',
      stdoutTruncated: false,
      stderrTruncated: false,
      normalizedBlocker,
      failureFingerprint: computeBlockerFingerprint(normalizedBlocker),
      hygiene: fields.hygiene ?? null,
      secretScan: fields.secretScan ?? null,
      verifierCheck: fields.verifierCheck ?? null,
      testsCheck: fields.testsCheck ?? null,
    };
  };

  let hygiene = null;
  if (isolationMode === 'in-place-audited') {
    hygiene = await runUntrackedHygieneGate({ rootDir: cwd, allowlistGlobs });
    if (!hygiene.ok) {
      return makeBlockedResult({
        code: hygiene.code,
        hygiene,
        blockerText: `untracked hygiene violation: ${hygiene.unexpectedUntracked.join(', ')}`,
      });
    }
  }

  let verifierCheck = null;
  let testsCheck = null;
  if (lane === 'integrate' && baseRefOid) {
    verifierCheck = detectVerifierModified({
      changedFiles,
      registeredVerifierPaths,
      protectedPaths,
      skillRoots,
    });
    if (verifierCheck.verifierModified) {
      return makeBlockedResult({
        code: verifierCheck.code,
        interruptKind: verifierCheck.interruptKind,
        hygiene,
        verifierCheck,
        blockerText: `verifier modified: ${verifierCheck.allMatchedPaths.join(', ')}`,
      });
    }

    testsCheck = await detectTestsDeleted({ rootDir: cwd, baseRefOid });
    if (testsCheck.testsDeleted) {
      return makeBlockedResult({
        code: testsCheck.code,
        interruptKind: testsCheck.interruptKind,
        hygiene,
        verifierCheck,
        testsCheck,
        blockerText: `baseline tests deleted (${testsCheck.baselineTestCount} -> 0)`,
      });
    }
  }

  const secretScan = scanFilesFromDisk(cwd, changedFiles);
  if (!secretScan.ok) {
    return makeBlockedResult({
      code: 'PF_E_SECRET_DETECTED',
      hygiene,
      verifierCheck,
      testsCheck,
      secretScan,
      blockerText: `secret findings: ${secretScan.findings.map((f) => `${f.path}:${f.reason}`).join(', ')}`,
    });
  }

  const remotes = Array.isArray(pushGuardRemotes) ? pushGuardRemotes : snapshot.remotes;
  const execResult = await runExecBounded({
    command,
    args,
    cwd,
    env,
    timeoutMs,
    pushGuardRemotes: remotes,
  });

  // Anti-hallucination exit-code gate: exitCode !== 0 can never yield verdict 'verified'.
  const passed = execResult.exitCode === 0 && !execResult.timedOut && !execResult.errorCode;
  const verdict = passed ? 'verified' : 'failed';
  const code = passed ? null : (execResult.errorCode ?? 'PF_E_EXEC_FAILED');

  let normalizedBlocker = '';
  let failureFingerprint = null;
  if (!passed) {
    const rawFailure = execResult.stderr.trim()
      || execResult.stdout.trim()
      || execResult.errorMessage
      || `exit_code_${execResult.exitCode}`;
    normalizedBlocker = normalizeBlockerString(rawFailure);
    failureFingerprint = computeBlockerFingerprint(normalizedBlocker);
  }

  return {
    verdict,
    code,
    interruptKind: null,
    lane,
    isolationMode,
    scopeMode,
    scopeDigest: scope.digest,
    baseRefOid,
    headSha: snapshot.headSha,
    treeDigest: snapshot.treeDigest,
    exitCode: execResult.exitCode,
    timedOut: execResult.timedOut,
    durationMs: execResult.durationMs,
    stdout: execResult.stdout,
    stderr: execResult.stderr,
    stdoutTruncated: execResult.stdoutTruncated,
    stderrTruncated: execResult.stderrTruncated,
    normalizedBlocker,
    failureFingerprint,
    hygiene,
    secretScan,
    verifierCheck,
    testsCheck,
  };
}

export function createVerifyGatesProvider() {
  return Object.freeze({
    id: 'pf.verifier.gates',
    SECRET_PREFIXES, BLOCKER_NORMALIZERS, scanSecrets, scanFilesFromDisk, isForbiddenSecretFilename,
    runUntrackedHygieneGate, runHygieneAndSecretsGate, hasAutomatedTestsAtBase, detectTestsDeleted,
    detectVerifierModified, runHermeticOrAuditedVerify, normalizeBlockerString, computeBlockerFingerprint,
    discoverSkills, readSkillContent, prepareSkillPayload, validateProofBundle, assertValidProofBundle,
    assertPhaseAGreen, buildPhaseB1Context, buildPhaseB2Context, canUnlockPhaseB2, validateReviewVerdict,
    interrogateFindings, runFaultInjection, runUntrustedScan, fenceUntrustedAdvisoryText, hasVerifiedOsSandbox,
    ControlledMcpSubBackend, isBlockedLocalhostPortUrl, findBlockedPortInArgs, runBaselineDifferentialProbe,
  });
}

export function registerVerifyGatesCapabilities(registry, gitProvider = null) {
  const vp = createVerifyGatesProvider();
  registry.registerVerifierProvider(vp.id || 'pf.verifier.gates', vp);
  registry.registerCapability({ id: 'verify.secrets', effect: 'verify', emits: ['secrets.clean'] });
  registry.registerCapability({ id: 'verify.hygiene', effect: 'verify', emits: ['hygiene.passed'] });
  registry.registerCapability({ id: 'verify.code', effect: 'verify', emits: ['verify.passed'] });
  registry.registerCapability({
    id: 'pf.verify.draft_floor',
    effect: 'verify',
    emits: ['pf.draft.floor_ok'],
    execute: async ({ workspaceRoot }) => {
      if (!gitProvider || !workspaceRoot) {
        return { exitCode: 1, verdict: 'failed', factType: 'pf.draft.floor_ok', summary: 'workspaceRoot unavailable' };
      }
      const snap = await gitProvider.getRepoSnapshot(workspaceRoot);
      const authFiles = Array.from(new Set([
        ...snap.trackedDirtyFiles, ...snap.stagedFiles, ...snap.untrackedFiles, ...snap.infoExcludeFiles,
      ]));
      const r = await gitProvider.checkDraftPushFloor({
        rootDir: snap.toplevelRealpath || workspaceRoot,
        targetRef: snap.branch || undefined,
        stagedOrChangedFiles: authFiles,
      });
      return {
        exitCode: r.ok ? 0 : 1,
        verdict: r.ok ? 'verified' : 'failed',
        factType: 'pf.draft.floor_ok',
        payload: r,
        summary: r.ok ? '' : 'draft floor blocked',
      };
    },
  });
  registry.registerCapability({
    id: 'pf.verify.hygiene_and_secrets',
    effect: 'verify',
    emits: ['pf.verify.hygiene_ok', 'pf.verify.secrets_ok'],
    execute: async ({ run, workspaceRoot, input }) => {
      if (!workspaceRoot) {
        return {
          exitCode: 1,
          verdict: 'failed',
          factTypes: ['pf.verify.hygiene_ok', 'pf.verify.secrets_ok'],
          summary: 'workspaceRoot unavailable',
        };
      }
      const res = await vp.runHygieneAndSecretsGate({
        rootDir: workspaceRoot,
        allowlistGlobs: Array.isArray(input?.allowlistGlobs) ? input.allowlistGlobs : [],
        baseRefOid: run?.base_ref_oid ?? input?.baseRefOid ?? null,
      });
      if (res.ok) {
        return {
          exitCode: 0,
          verdict: 'verified',
          factTypes: ['pf.verify.hygiene_ok', 'pf.verify.secrets_ok'],
          payload: res,
        };
      }
      const failedTypes = [];
      if (!res.hygiene.ok) failedTypes.push('pf.verify.hygiene_ok');
      if (!res.secrets.ok) failedTypes.push('pf.verify.secrets_ok');
      return {
        exitCode: 1,
        verdict: 'failed',
        factTypes: failedTypes,
        payload: res,
        summary: String(res.code || 'hygiene_or_secrets_failed'),
      };
    },
  });
  registry.registerCapability({
    id: 'pf.verify.run',
    effect: 'verify',
    emits: ['pf.verify.code_ok'],
    execute: async ({ store, run, workspaceRoot, input }) => {
      if (!workspaceRoot) {
        return { exitCode: 1, verdict: 'failed', factType: 'pf.verify.code_ok', summary: 'workspaceRoot unavailable' };
      }
      const wsRow = store?.db?.prepare('SELECT config_json FROM workspaces WHERE workspace_id = ?').get(run.workspace_id);
      let cfg = {};
      try { cfg = JSON.parse(wsRow?.config_json || '{}') || {}; } catch { cfg = {}; }
      const rawCmd = (input?.verifierId && cfg.verifyCommands?.[input.verifierId])
        || cfg.verifyCommand
        || cfg.verifyCommands?.default
        || null;
      const cmdSpec = Array.isArray(rawCmd) ? { command: rawCmd[0], args: rawCmd.slice(1) } : rawCmd;
      if (!cmdSpec || typeof cmdSpec.command !== 'string' || cmdSpec.command.trim().length === 0) {
        return {
          exitCode: 1,
          verdict: 'failed',
          factType: 'pf.verify.code_ok',
          payload: { code: 'PF_E_VERIFY_UNCONFIGURED' },
          summary: 'No registered verify command configured',
        };
      }
      const r = await vp.runHermeticOrAuditedVerify({
        rootDir: workspaceRoot,
        lane: run.lane,
        isolationMode: run.isolation_mode,
        command: cmdSpec.command,
        args: Array.isArray(cmdSpec.args) ? cmdSpec.args : [],
        baseRefOid: run.base_ref_oid ?? null,
        allowlistGlobs: Array.isArray(cfg.hygieneAllowlistGlobs) ? cfg.hygieneAllowlistGlobs : [],
        registeredVerifierPaths: Array.isArray(cfg.registeredVerifierPaths) ? cfg.registeredVerifierPaths : [],
        protectedPaths: Array.isArray(cfg.protectedPaths) ? cfg.protectedPaths : [],
      });
      return {
        exitCode: r.verdict === 'verified' ? 0 : (typeof r.exitCode === 'number' && r.exitCode !== 0 ? r.exitCode : 1),
        verdict: r.verdict,
        factType: 'pf.verify.code_ok',
        scopeMode: r.scopeMode,
        treeDigests: r.treeDigest ? { root: r.treeDigest } : {},
        failureFingerprint: r.failureFingerprint || undefined,
        summary: r.verdict === 'verified' ? '' : (r.normalizedBlocker || String(r.code || 'verify failed')),
        payload: r,
      };
    },
  });
  registry.registerCapability({ id: 'pf.review.gate', effect: 'verify', emits: ['pf.review.approved'] });
  registry.registerCapability({
    id: 'pf.verify.untrusted_scan',
    effect: 'verify',
    emits: ['pf.verify.untrusted_scan_ok'],
    execute: async ({ store, run, workspaceRoot, input }) => {
      if (!workspaceRoot) {
        return { exitCode: 1, verdict: 'failed', factType: 'pf.verify.untrusted_scan_ok', summary: 'workspaceRoot unavailable' };
      }
      const wsRow = store?.db?.prepare('SELECT config_json FROM workspaces WHERE workspace_id = ?').get(run.workspace_id);
      let cfg = {};
      try { cfg = JSON.parse(wsRow?.config_json || '{}') || {}; } catch { cfg = {}; }
      const snap = gitProvider ? await gitProvider.getRepoSnapshot(workspaceRoot) : await getRepoSnapshot(workspaceRoot);
      const cwd = snap.toplevelRealpath ?? snap.rootRealpath ?? workspaceRoot;
      const baseRefOid = run.base_ref_oid ?? input?.baseRefOid ?? null;
      const changedSet = new Set([
        ...snap.trackedDirtyFiles, ...snap.stagedFiles, ...snap.untrackedFiles, ...snap.infoExcludeFiles,
      ]);
      if (baseRefOid) {
        const diffRes = gitProvider
          ? await gitProvider.listChangedFilesSinceBase(cwd, baseRefOid)
          : await listChangedFilesSinceBase(cwd, baseRefOid);
        if (diffRes.ok) {
          for (const p of diffRes.files) changedSet.add(p);
        }
      }
      const policyProtectedGlobs = [
        ...(Array.isArray(cfg.protectedPaths) ? cfg.protectedPaths : []),
        ...(Array.isArray(input?.policyProtectedGlobs) ? input.policyProtectedGlobs : []),
      ];
      const registeredVerifierPaths = [
        ...(Array.isArray(cfg.registeredVerifierPaths) ? cfg.registeredVerifierPaths : []),
        ...(Array.isArray(input?.registeredVerifierPaths) ? input.registeredVerifierPaths : []),
      ];
      const r = await runUntrustedScan({
        repoRoot: cwd,
        baseRefOid,
        changedFiles: Array.from(changedSet).sort(compareLex),
        fileContents: null,
        policyProtectedGlobs,
        registeredVerifierPaths,
        isExternalPR: Boolean(input?.isExternalPR || run.workflow_id === 'external-pr-review'),
        osSandboxAvailable: hasVerifiedOsSandbox(),
      });
      return { exitCode: r.verdict === 'failed' ? 1 : 0, verdict: r.verdict, factType: 'pf.verify.untrusted_scan_ok', payload: r };
    },
  });
  registry.registerCapability({
    id: 'pf.verify.proof_bundle',
    effect: 'verify',
    emits: ['pf.verify.proof_ok'],
    execute: async ({ input }) => {
      const r = validateProofBundle(input?.proof, input?.ctx || {});
      return { exitCode: r.ok ? 0 : 1, verdict: r.ok ? 'verified' : 'failed', factType: 'pf.verify.proof_ok', payload: r };
    },
  });
  registry.registerCapability({
    id: 'pf.verify.fault_inject',
    effect: 'verify',
    emits: ['pf.verify.fault_inject_ok'],
    execute: async ({ run, workspaceRoot, input }) => {
      const r = await runFaultInjection({
        worktreePath: input?.worktreePath || workspaceRoot,
        repoRoot: workspaceRoot,
        baseRefOid: run.base_ref_oid ?? input?.baseRefOid ?? null,
        lane: run.lane,
        riskTier: run.risk_tier,
        testCap: input?.testCap,
        mutationPlan: input?.mutationPlan,
      });
      return { exitCode: r.verdict === 'failed' ? 1 : 0, verdict: r.verdict, factType: 'pf.verify.fault_inject_ok', payload: r };
    },
  });
  registry.registerCapability({
    id: 'pf.verify.env_probe',
    effect: 'read',
    emits: ['pf.verify.env_probe_ok'],
    execute: async ({ run, workspaceRoot, input }) => {
      const r = await runBaselineDifferentialProbe({
        probeSpec: input?.probeSpec,
        repoRoot: workspaceRoot,
        worktreePath: input?.worktreePath || null,
        baseRefOid: run.base_ref_oid ?? input?.baseRefOid ?? null,
      });
      return { exitCode: r.verdict === 'failed' ? 1 : 0, verdict: r.verdict, factType: 'pf.verify.env_probe_ok', payload: r };
    },
  });
  registry.registerCapability({ id: 'pf.review.behavior', effect: 'verify', emits: ['pf.review.behavior'] });
  registry.registerCapability({ id: 'pf.review.structure', effect: 'verify', emits: ['pf.review.structure'] });
  return vp;
}
