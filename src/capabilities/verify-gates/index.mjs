import fs from 'node:fs';
import path from 'node:path';
import { tokenizeArgs } from '../../kernel/primitives.mjs';
import { compareLex, computeScopeDigest, getRepoSnapshot, listChangedFilesSinceBase, matchesPatternList, resolveWindowsCmdShim, runExecBounded, toPosixPath, validateNonShellArgv } from '../git-sandbox/index.mjs';
import { listActiveApprovals } from '../../kernel/policy.mjs';
import { listExplicitAssets } from '../../kernel/rules.mjs';
import { ALLOWED_ENV_TEMPLATES, FORBIDDEN_SECRET_BASENAMES, FORBIDDEN_SECRET_EXTENSIONS, hasSecretPrefixToken, isForbiddenSecretFilename, MAX_SECRET_SCAN_BYTES, scanFilesFromDisk, scanSecrets, SECRET_PREFIXES } from './secrets.mjs';
import { BLOCKER_NORMALIZERS, computeBlockerFingerprint, normalizeBlockerString } from './blocker-normalizer.mjs';
import { assertValidProofBundle, validateProofBundle } from './proof-bundle.mjs';
import { assertPhaseAGreen, buildPhaseB1Context, buildPhaseB2Context, canUnlockPhaseB2, executeReviewGate, interrogateFindings, validateReviewVerdict } from './review-gate.mjs';
import { DEFAULT_TEST_FILE_GLOBS, hasAutomatedTests, isAutomatedTestPath, listCurrentTestFiles, runFaultInjection } from './fault-inject.mjs';
import { fenceUntrustedAdvisoryText, hasVerifiedOsSandbox, runUntrustedScan } from './untrusted-scan.mjs';
import { ControlledMcpSubBackend, findBlockedPortInArgs, isBlockedLocalhostPortUrl } from './mcp-subbackend.mjs';
import { runBaselineDifferentialProbe } from './env-probe.mjs';
export * from './proof-bundle.mjs';
export * from './review-gate.mjs';
export * from './fault-inject.mjs';
export * from './untrusted-scan.mjs';
export * from './mcp-subbackend.mjs';
export * from './env-probe.mjs';
export { ALLOWED_ENV_TEMPLATES, BLOCKER_NORMALIZERS, computeBlockerFingerprint, DEFAULT_TEST_FILE_GLOBS, FORBIDDEN_SECRET_BASENAMES, FORBIDDEN_SECRET_EXTENSIONS, hasSecretPrefixToken, isForbiddenSecretFilename, MAX_SECRET_SCAN_BYTES, normalizeBlockerString, scanFilesFromDisk, scanSecrets, SECRET_PREFIXES };

export const DEFAULT_PROTECTED_PATHS = Object.freeze([
  '.github/workflows/**', '.gitlab-ci.yml', '.project-forge.json',
  'AGENTS.md', '**/AGENTS.md', '.agents/**',
]);

export const DEFAULT_SKILL_ROOTS = Object.freeze(['.agents/skills/**']);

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

export const hasAutomatedTestsAtBase = ({ rootDir, baseRefOid, testGlobs = DEFAULT_TEST_FILE_GLOBS }) =>
  hasAutomatedTests({ rootDir, baseRefOid, testGlobs });

export async function detectTestsDeleted({ rootDir, baseRefOid, candidateFiles, testGlobs = DEFAULT_TEST_FILE_GLOBS }) {
  const baseInfo = await hasAutomatedTestsAtBase({ rootDir, baseRefOid, testGlobs });
  if (!baseInfo.hasTests) {
    return {
      testsDeleted: false, hasBaseTests: false, skipReason: 'legacy-untested', code: null,
      interruptKind: null, baselineTestCount: 0, currentTestCount: 0, deletedTestPaths: [],
    };
  }
  const currentTestPaths = Array.isArray(candidateFiles)
    ? candidateFiles.map(toPosixPath).filter((p) => isAutomatedTestPath(p, testGlobs))
    : await listCurrentTestFiles(rootDir, testGlobs, { requireNonEmpty: false });
  const currentSet = new Set(currentTestPaths);
  const deletedTestPaths = baseInfo.baselineTestPaths.filter((p) => !currentSet.has(p));
  const testsDeleted = currentTestPaths.length === 0;
  return {
    testsDeleted, hasBaseTests: true, skipReason: null,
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

async function collectChangedSet(gitProvider, rootDir, baseRefOid, includeAll = false) {
  const snap = gitProvider ? await gitProvider.getRepoSnapshot(rootDir) : await getRepoSnapshot(rootDir);
  const cwd = snap.toplevelRealpath ?? snap.rootRealpath ?? rootDir;
  const set = new Set([...snap.trackedDirtyFiles, ...snap.untrackedFiles, ...(includeAll ? [...snap.stagedFiles, ...snap.infoExcludeFiles] : [])]);
  if (baseRefOid) {
    const diffRes = gitProvider ? await gitProvider.listChangedFilesSinceBase(cwd, baseRefOid) : await listChangedFilesSinceBase(cwd, baseRefOid);
    if (diffRes.ok) for (const p of diffRes.files) set.add(p);
  }
  return { snap, cwd, changedFiles: Array.from(set).sort(compareLex) };
}

export async function runHermeticOrAuditedVerify({
  rootDir, lane = 'integrate', isolationMode = 'in-place-audited', command, args = [], env = {},
  baseRefOid = null, allowlistGlobs = [], registeredVerifierPaths = [], protectedPaths = [],
  skillRoots = DEFAULT_SKILL_ROOTS, scopeGlobs = [], timeoutMs = 60_000, pushGuardRemotes = null,
}) {
  const { snap: snapshot, cwd, changedFiles } = await collectChangedSet(null, rootDir, baseRefOid, false);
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
    validateProofBundle, assertValidProofBundle,
    assertPhaseAGreen, buildPhaseB1Context, buildPhaseB2Context, canUnlockPhaseB2, validateReviewVerdict,
    interrogateFindings, runFaultInjection, runUntrustedScan, fenceUntrustedAdvisoryText, hasVerifiedOsSandbox,
    ControlledMcpSubBackend, isBlockedLocalhostPortUrl, findBlockedPortInArgs, runBaselineDifferentialProbe,
  });
}

function loadWorkspaceConfigJson(store, workspaceId) {
  const wsRow = store?.db?.prepare('SELECT config_json FROM workspaces WHERE workspace_id = ?').get(workspaceId);
  try { return JSON.parse(wsRow?.config_json || '{}') || {}; } catch { return {}; }
}

export function registerVerifyGatesCapabilities(registry, gitProvider = null) {
  const vp = createVerifyGatesProvider();
  registry.registerVerifierProvider(vp.id || 'pf.verifier.gates', vp);
  registry.registerCapability({
    id: 'pf.verify.draft_floor',
    effect: 'verify',
    emits: ['pf.draft.floor_ok'],
    metadata: { group: 'verify', defaultRole: 'solo', defaultSandbox: 'read-only', preset: false, supportsSlot: false },
    execute: async ({ run, workspaceRoot, epoch }) => {
      const root = run?.worktree_path || workspaceRoot;
      if (!gitProvider || !root) return { exitCode: 1, verdict: 'failed', factType: 'pf.draft.floor_ok', summary: 'workspaceRoot unavailable' };
      const snap = await gitProvider.getRepoSnapshot(root);
      const authFiles = Array.from(new Set([...snap.trackedDirtyFiles, ...snap.stagedFiles, ...snap.untrackedFiles, ...snap.infoExcludeFiles]));
      const r = await gitProvider.checkDraftPushFloor({ rootDir: snap.toplevelRealpath || root, targetRef: snap.branch || undefined, stagedOrChangedFiles: authFiles });
      return { exitCode: r.ok ? 0 : 1, verdict: r.ok ? 'verified' : 'failed', factType: 'pf.draft.floor_ok', scopeDigests: epoch?.scopeDigests || {}, payload: r, summary: r.ok ? '' : (r.violations.map((v) => `${v.code}: ${v.message}`).join('; ') || 'draft floor blocked') };
    },
  });
  registry.registerCapability({
    id: 'pf.verify.hygiene_and_secrets',
    effect: 'verify',
    emits: ['pf.verify.hygiene_ok', 'pf.verify.secrets_ok'],
    metadata: { group: 'verify', defaultRole: 'implementer', defaultSandbox: 'read-only', preset: true, supportsSlot: false },
    execute: async ({ run, workspaceRoot, input, epoch }) => {
      const root = run?.worktree_path || workspaceRoot;
      if (!root) return { exitCode: 1, verdict: 'failed', factTypes: ['pf.verify.hygiene_ok', 'pf.verify.secrets_ok'], summary: 'workspaceRoot unavailable' };
      const res = await vp.runHygieneAndSecretsGate({ rootDir: root, allowlistGlobs: Array.isArray(input?.allowlistGlobs) ? input.allowlistGlobs : [], baseRefOid: run?.base_ref_oid ?? input?.baseRefOid ?? null });
      if (res.ok) return { exitCode: 0, verdict: 'verified', factTypes: ['pf.verify.hygiene_ok', 'pf.verify.secrets_ok'], scopeDigests: epoch?.scopeDigests || {}, payload: res };
      const failedTypes = [];
      if (!res.hygiene.ok) failedTypes.push('pf.verify.hygiene_ok');
      if (!res.secrets.ok) failedTypes.push('pf.verify.secrets_ok');
      const parts = [];
      if (!res.hygiene.ok) parts.push(`untracked hygiene: ${res.hygiene.unexpectedUntracked.join(', ')}`);
      if (!res.secrets.ok) parts.push(`secrets: ${res.secrets.findings.map((f) => `${f.path}(${f.reason})`).join(', ')}`);
      return { exitCode: 1, verdict: 'failed', factTypes: failedTypes, scopeDigests: epoch?.scopeDigests || {}, payload: res, summary: parts.join('; ') || String(res.code || 'hygiene_or_secrets_failed') };
    },
  });
  registry.registerCapability({
    id: 'pf.verify.run',
    effect: 'verify',
    emits: ['pf.verify.code_ok'],
    metadata: { group: 'verify', defaultRole: 'implementer', defaultSandbox: 'read-only', preset: true, supportsSlot: true },
    execute: async ({ store, run, workspaceRoot, input, epoch }) => {
      const root = run?.worktree_path || workspaceRoot;
      if (!root) return { exitCode: 1, verdict: 'failed', factType: 'pf.verify.code_ok', summary: 'workspaceRoot unavailable' };
      const cfg = loadWorkspaceConfigJson(store, run.workspace_id);
      const rawSlot = typeof input?.slot === 'string' ? input.slot.trim() : '';
      const hasExplicitSlot = rawSlot.length > 0;
      const slotName = rawSlot.startsWith('slot:') ? rawSlot.slice(5).trim() : (rawSlot || null);
      let rawCmd = null;
      if (hasExplicitSlot) {
        rawCmd = (slotName && cfg.slots?.[slotName]) || null;
        if (!rawCmd && store && slotName) {
          const scripts = listExplicitAssets(store, { workspaceId: run.workspace_id, kind: 'script' });
          const picked = scripts.find((s) => s.title === slotName || s.metadata?.slot === slotName);
          if (picked) rawCmd = picked.metadata?.argv || picked.target;
        }
        if (!rawCmd) {
          return {
            exitCode: 1, verdict: 'failed', factType: 'pf.verify.code_ok',
            payload: { code: 'PF_E_SLOT_UNBOUND', slot: slotName || rawSlot },
            summary: `Requested verification slot "${rawSlot}" is not bound`,
          };
        }
      } else {
        rawCmd = (input?.verifierId && cfg.verifyCommands?.[input.verifierId])
          || cfg.verifyCommand
          || cfg.verifyCommands?.default
          || cfg.slots?.test
          || null;
        if (!rawCmd && store) {
          const scripts = listExplicitAssets(store, { workspaceId: run.workspace_id, kind: 'script' });
          const picked = (input?.assetId && scripts.find((s) => s.assetId === input.assetId)) || scripts[0];
          if (picked) rawCmd = picked.metadata?.argv || picked.target;
        }
      }
      let cmdSpec = null;
      if (typeof rawCmd === 'string' && rawCmd.trim()) {
        const parts = tokenizeArgs(rawCmd);
        if (parts.length > 0) cmdSpec = { command: parts[0], args: parts.slice(1) };
      } else if (Array.isArray(rawCmd)) {
        cmdSpec = { command: rawCmd[0], args: rawCmd.slice(1) };
      } else if (rawCmd && typeof rawCmd === 'object') {
        cmdSpec = { command: rawCmd.command, args: Array.isArray(rawCmd.args) ? rawCmd.args : [] };
      }
      if (!cmdSpec || typeof cmdSpec.command !== 'string' || cmdSpec.command.trim().length === 0) {
        return { exitCode: 1, verdict: 'failed', factType: 'pf.verify.code_ok', payload: { code: 'PF_E_VERIFY_UNCONFIGURED' }, summary: 'No registered verify command configured' };
      }
      const safe = validateNonShellArgv(cmdSpec.command, cmdSpec.args);
      if (!safe.ok) {
        return { exitCode: 1, verdict: 'failed', factType: 'pf.verify.code_ok', payload: { code: safe.code }, summary: safe.message };
      }
      const resolved = resolveWindowsCmdShim(safe.command, safe.args);
      const r = await vp.runHermeticOrAuditedVerify({
        rootDir: root, lane: run.lane, isolationMode: run.isolation_mode, command: resolved.command, args: resolved.args,
        baseRefOid: run.base_ref_oid ?? null, allowlistGlobs: Array.isArray(cfg.hygieneAllowlistGlobs) ? cfg.hygieneAllowlistGlobs : [],
        registeredVerifierPaths: Array.isArray(cfg.registeredVerifierPaths) ? cfg.registeredVerifierPaths : [],
        protectedPaths: Array.isArray(cfg.protectedPaths) ? cfg.protectedPaths : [],
      });
      const scopeDigests = r.scopeDigest ? { [r.scopeMode || epoch?.scopeMode || 'exclude-non-code']: r.scopeDigest } : (epoch?.scopeDigests || {});
      return {
        exitCode: r.verdict === 'verified' ? 0 : (typeof r.exitCode === 'number' && r.exitCode !== 0 ? r.exitCode : 1),
        verdict: r.verdict, factType: 'pf.verify.code_ok', scopeMode: r.scopeMode, scopeDigests,
        treeDigests: r.treeDigest ? { root: r.treeDigest } : {}, failureFingerprint: r.failureFingerprint || undefined,
        summary: r.verdict === 'verified' ? '' : (r.normalizedBlocker || String(r.code || 'verify failed')),
        payload: { ...r, slot: slotName || undefined },
      };
    },
  });
  registry.registerCapability({
    id: 'pf.review.gate', effect: 'verify', emits: ['pf.review.approved'],
    metadata: { group: 'review', defaultRole: 'reviewer', defaultSandbox: 'read-only', preset: true, supportsSlot: false },
    execute: (args) => {
      const defaults = ['pf.verify.hygiene_ok', 'pf.verify.secrets_ok', 'pf.verify.code_ok'];
      let reqTypes = defaults;
      if (args?.spec && typeof args.spec === 'object' && args.spec.nodes && typeof args.spec.nodes === 'object') {
        const declared = new Set();
        for (const n of Object.values(args.spec.nodes)) if (Array.isArray(n?.emits)) for (const ft of n.emits) declared.add(ft);
        for (const inv of Array.isArray(args.spec.invariants) ? args.spec.invariants : []) if (inv?.factType) declared.add(inv.factType);
        const explicit = Array.isArray(args.activeNode?.requiredFacts) ? args.activeNode.requiredFacts.map((r) => r?.fact).filter(Boolean) : [];
        reqTypes = [...new Set([...defaults.filter((ft) => declared.has(ft)), ...explicit])];
      }
      return executeReviewGate({ ...args, gitProvider, factType: 'pf.review.approved', requiredPhaseATypes: reqTypes });
    },
  });
  registry.registerCapability({
    id: 'pf.verify.external_check', effect: 'verify', emits: ['pf.verify.external_check_ok'],
    metadata: { group: 'verify', defaultRole: 'reviewer', defaultSandbox: 'read-only', preset: false, supportsSlot: false },
    execute: async ({ epoch }) => hasVerifiedOsSandbox()
      ? { exitCode: 0, verdict: 'verified', factType: 'pf.verify.external_check_ok', scopeDigests: epoch?.scopeDigests || {}, payload: { sandboxed: true } }
      : { exitCode: 0, verdict: 'unavailable', factType: 'pf.verify.external_check_ok', scopeDigests: epoch?.scopeDigests || {}, payload: { reason: 'no_os_sandbox_for_untrusted_pr' } },
  });
  registry.registerCapability({
    id: 'pf.review.maintainer_decision', effect: 'external', emits: ['pf.external_pr.decided'],
    metadata: { group: 'review', defaultRole: 'coordinator', defaultSandbox: 'external-oneway', preset: false, supportsSlot: false },
    execute: async ({ store, run, epoch }) => {
      const approved = store && run && listActiveApprovals(store, run.run_id).length > 0;
      return approved
        ? { exitCode: 0, verdict: 'verified', factType: 'pf.external_pr.decided', scopeDigests: epoch?.scopeDigests || {}, payload: { decided: true } }
        : { exitCode: 1, verdict: 'failed', factType: 'pf.external_pr.decided', scopeDigests: epoch?.scopeDigests || {}, summary: 'Maintainer approval authority required', payload: { code: 'PF_E_HUMAN_AUTH_REQUIRED' } };
    },
  });
  registry.registerCapability({
    id: 'pf.verify.untrusted_scan',
    effect: 'verify',
    emits: ['pf.verify.untrusted_scan_ok'],
    metadata: { group: 'verify', defaultRole: 'reviewer', defaultSandbox: 'read-only', preset: false, supportsSlot: false },
    execute: async ({ store, run, workspaceRoot, input, epoch }) => {
      if (!workspaceRoot) return { exitCode: 1, verdict: 'failed', factType: 'pf.verify.untrusted_scan_ok', summary: 'workspaceRoot unavailable' };
      const cfg = loadWorkspaceConfigJson(store, run.workspace_id);
      const baseRefOid = run.base_ref_oid ?? input?.baseRefOid ?? null;
      const { cwd, changedFiles } = await collectChangedSet(gitProvider, workspaceRoot, baseRefOid, true);
      const r = await runUntrustedScan({
        repoRoot: cwd, baseRefOid, changedFiles, fileContents: null,
        policyProtectedGlobs: [...(Array.isArray(cfg.protectedPaths) ? cfg.protectedPaths : []), ...(Array.isArray(input?.policyProtectedGlobs) ? input.policyProtectedGlobs : [])],
        registeredVerifierPaths: [...(Array.isArray(cfg.registeredVerifierPaths) ? cfg.registeredVerifierPaths : []), ...(Array.isArray(input?.registeredVerifierPaths) ? input.registeredVerifierPaths : [])],
        isExternalPR: Boolean(input?.isExternalPR || run.workflow_id === 'external-pr-review'),
        osSandboxAvailable: hasVerifiedOsSandbox(),
      });
      return { exitCode: r.verdict === 'failed' ? 1 : 0, verdict: r.verdict, factType: 'pf.verify.untrusted_scan_ok', scopeDigests: epoch?.scopeDigests || {}, payload: r };
    },
  });
  registry.registerCapability({
    id: 'pf.verify.proof_bundle', effect: 'verify', emits: ['pf.verify.proof_ok'],
    metadata: { group: 'verify', defaultRole: 'reviewer', defaultSandbox: 'read-only', preset: false, supportsSlot: false },
    execute: async ({ input }) => {
      const r = validateProofBundle(input?.proof, input?.ctx || {});
      return { exitCode: r.ok ? 0 : 1, verdict: r.ok ? 'verified' : 'failed', factType: 'pf.verify.proof_ok', payload: r };
    },
  });
  registry.registerCapability({
    id: 'pf.verify.fault_inject', effect: 'verify', emits: ['pf.verify.fault_inject_ok'],
    metadata: { group: 'verify', defaultRole: 'reviewer', defaultSandbox: 'read-only', preset: false, supportsSlot: false },
    execute: async ({ run, workspaceRoot, input }) => {
      const r = await runFaultInjection({
        worktreePath: input?.worktreePath || workspaceRoot, repoRoot: workspaceRoot,
        baseRefOid: run.base_ref_oid ?? input?.baseRefOid ?? null, lane: run.lane, riskTier: run.risk_tier,
        testCap: input?.testCap, mutationPlan: input?.mutationPlan,
      });
      return { exitCode: r.verdict === 'failed' ? 1 : 0, verdict: r.verdict, factType: 'pf.verify.fault_inject_ok', payload: r };
    },
  });
  registry.registerCapability({
    id: 'pf.verify.env_probe', effect: 'read', emits: ['pf.verify.env_probe_ok'],
    metadata: { group: 'verify', defaultRole: 'coordinator', defaultSandbox: 'read-only', preset: false, supportsSlot: false },
    execute: async ({ run, workspaceRoot, input }) => {
      const r = await runBaselineDifferentialProbe({
        probeSpec: input?.probeSpec, repoRoot: workspaceRoot, worktreePath: input?.worktreePath || null,
        baseRefOid: run.base_ref_oid ?? input?.baseRefOid ?? null,
      });
      return { exitCode: r.verdict === 'failed' ? 1 : 0, verdict: r.verdict, factType: 'pf.verify.env_probe_ok', payload: r };
    },
  });
  registry.registerCapability({
    id: 'pf.review.behavior', effect: 'verify', emits: ['pf.review.behavior'],
    metadata: { group: 'review', defaultRole: 'reviewer', defaultSandbox: 'read-only', preset: false, supportsSlot: false },
    execute: (args) => executeReviewGate({ ...args, gitProvider, factType: 'pf.review.behavior', requiredPhaseATypes: ['pf.verify.untrusted_scan_ok'] }),
  });
  registry.registerCapability({
    id: 'pf.review.structure', effect: 'verify', emits: ['pf.review.structure'],
    metadata: { group: 'review', defaultRole: 'reviewer', defaultSandbox: 'read-only', preset: false, supportsSlot: false },
    execute: (args) => executeReviewGate({ ...args, gitProvider, factType: 'pf.review.structure', requiredPhaseATypes: ['pf.verify.untrusted_scan_ok', 'pf.review.behavior'] }),
  });
  return vp;
}