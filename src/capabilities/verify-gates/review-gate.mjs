// Strict two-phase review gate: Phase A prerequisite -> Phase B1 (review_behavior, diff locked)
// -> Phase B2 (review_structure, diff unlocked, R2+ git range-diff +-3 line scope lock,
// [minor]/[nit] & 0-mustFix guard, and /interrogate rerun-or-drop). Zero regex.
import { isPlainObject, toPosix } from '../../kernel/primitives.mjs';
import { runExecBounded } from '../git-sandbox/index.mjs';
import { isFactSatisfyingInvariant, listRunFacts } from '../../kernel/facts.mjs';
import { fenceUntrustedAdvisoryText } from './untrusted-scan.mjs';
const MINOR_SEVERITIES = new Set(['minor', 'nit', 'info', 'style', 'advisory', 'suggestion']);
const DEFAULT_PHASE_A_TYPES = Object.freeze(['pf.verify.untrusted_scan_ok', 'pf.verify.code_ok']);

function isDigitCode(c) {
  return c >= 48 && c <= 57;
}

function parseLeadingUint(str, start) {
  let i = start;
  while (i < str.length && isDigitCode(str.charCodeAt(i))) i += 1;
  if (i === start) return { value: null, next: start };
  return { value: Number(str.slice(start, i)), next: i };
}

export function isNonBlockingFinding(finding) {
  if (!isPlainObject(finding)) return false;
  const sev = typeof finding.severity === 'string' ? finding.severity.trim().toLowerCase() : '';
  if (MINOR_SEVERITIES.has(sev)) return true;
  const text = `${finding.title || ''} ${finding.message || ''}`.trim().toLowerCase();
  return text.startsWith('[minor]') || text.startsWith('[nit]');
}

export function assertPhaseAGreen(runState, requiredPhaseATypes = DEFAULT_PHASE_A_TYPES) {
  const facts = Array.isArray(runState?.facts) ? runState.facts : [];
  const req = Array.isArray(requiredPhaseATypes) ? requiredPhaseATypes : DEFAULT_PHASE_A_TYPES;
  const missing = [];
  const matched = [];
  for (const factType of req) {
    const okFact = facts.find((f) => {
      if (!f || f.type !== factType) return false;
      if ((Array.isArray(f.payload?.touchedProtectedPaths) && f.payload.touchedProtectedPaths.length > 0) || f.payload?.requiresHumanConfirm === true) {
        return false;
      }
      if (f.verdict === 'verified' && f.proof?.kind !== 'unverified-claim') return true;
      if (f.verdict === 'degraded' && f.payload?.skipReason === 'legacy-untested') return true;
      if (f.verdict === 'unavailable' && runState?.isExternalPR === true && f.payload?.reason === 'no_os_sandbox_for_untrusted_pr') {
        return true;
      }
      return false;
    });
    if (!okFact) missing.push(factType);
    else matched.push(okFact);
  }
  return { ok: missing.length === 0, missing, phaseAFacts: matched };
}

export function buildPhaseB1Context({
  runState = {},
  acceptanceCriteria = [],
  featureMap = null,
  proofBundle = null,
  changedPaths = [],
  fencedRepoDocs = [],
} = {}) {
  const docs = Array.isArray(fencedRepoDocs)
    ? fencedRepoDocs.map((d) =>
      d && d.untrustedData === true
        ? d
        : fenceUntrustedAdvisoryText(d?.label || 'repo-doc', d?.content ?? '', d?.sourceRef || '')
    )
    : [];
  const normPaths = (Array.isArray(changedPaths) ? changedPaths : []).map(toPosix);
  let featureSlice = null;
  if (featureMap && Array.isArray(featureMap.features)) {
    featureSlice = featureMap.features.filter((feat) => {
      const paths = Array.isArray(feat?.paths) ? feat.paths : [];
      return paths.length === 0 || paths.some((fp) => normPaths.some((cp) => cp === toPosix(fp) || cp.startsWith(`${toPosix(fp)}/`)));
    });
  }
  return {
    phase: 'review_behavior',
    runId: runState?.runId ?? runState?.run_id ?? null,
    headSha: runState?.headSha ?? null,
    diffLocked: true,
    diffHunks: null,
    allowedTools: ['Read', 'Grep', 'Glob'],
    forbiddenCommands: ['git diff', 'git show', 'git format-patch'],
    acceptanceCriteria: Array.isArray(acceptanceCriteria) ? acceptanceCriteria : [],
    featureMapSlice: featureSlice,
    proofBundle: proofBundle || null,
    changedPaths: normPaths,
    fencedRepoDocs: docs,
  };
}

export function canUnlockPhaseB2({ facts = [], b1Fact = null, currentEpoch = null, headSha = null } = {}) {
  const candidates = [];
  if (b1Fact) candidates.push(b1Fact);
  if (Array.isArray(facts)) {
    for (const f of facts) {
      if (f && (f.type === 'pf.review.behavior' || f.type === 'review.behavior' || f.type === 'behavioralVerdict')) {
        candidates.push(f);
      }
    }
  }
  const valid = candidates.find((f) => {
    if (!f || f.verdict !== 'verified') return false;
    if (f.proof?.kind === 'unverified-claim') return false;
    if (currentEpoch) {
      if (typeof f.lane !== 'string' || !f.lane || !isPlainObject(f.epoch)) return false;
      if (currentEpoch.lane && f.lane !== currentEpoch.lane) return false;
      if (currentEpoch.policyDigest && f.epoch.policyDigest !== currentEpoch.policyDigest) return false;
      if (currentEpoch.baseRefOid && f.epoch.baseRefOid !== currentEpoch.baseRefOid) return false;
    }
    if (headSha && (typeof f.payload?.headSha !== 'string' || f.payload.headSha !== headSha)) return false;
    return true;
  });
  if (!valid) {
    return {
      ok: false,
      code: 'PF_E_PHASE_B1_REQUIRED',
      reason: 'Phase B2 (review_structure) cannot unlock before a verified Phase B1 behavioralVerdict exists for the current epoch',
    };
  }
  return { ok: true, b1Fact: valid };
}

export function parseRangeDiffScope(rangeDiffText, margin = 3) {
  const scope = new Map();
  const lines = String(rangeDiffText ?? '').split('\n');
  let currentFile = null;
  for (let i = 0; i < lines.length; i += 1) {
    let line = lines[i];
    if (line.endsWith('\r')) line = line.slice(0, -1);
    let trimmed = line.trimStart();
    if (trimmed.startsWith('++++ b/')) {
      currentFile = toPosix(trimmed.slice('++++ b/'.length).trim());
      continue;
    }
    if ((trimmed.startsWith('+') || trimmed.startsWith('-')) && trimmed.slice(1).startsWith('+++ b/')) {
      currentFile = toPosix(trimmed.slice(1 + '+++ b/'.length).trim());
      continue;
    }
    if (trimmed.startsWith('+++ b/')) {
      currentFile = toPosix(trimmed.slice('+++ b/'.length).trim());
      continue;
    }
    if (trimmed.startsWith('+@@') || trimmed.startsWith('-@@')) {
      trimmed = trimmed.slice(1);
    }
    if (currentFile && trimmed.startsWith('@@ ')) {
      const plusIdx = trimmed.indexOf(' +', 2);
      if (plusIdx === -1) continue;
      const startParsed = parseLeadingUint(trimmed, plusIdx + 2);
      if (startParsed.value === null) continue;
      let count = 1;
      if (trimmed[startParsed.next] === ',') {
        const countParsed = parseLeadingUint(trimmed, startParsed.next + 1);
        if (countParsed.value !== null) count = countParsed.value;
      }
      const startLine = Math.max(1, startParsed.value - margin);
      const endLine = startParsed.value + Math.max(0, count - 1) + margin;
      if (!scope.has(currentFile)) scope.set(currentFile, []);
      scope.get(currentFile).push({ startLine, endLine });
    }
  }
  return scope;
}

function hasNewCommitMarker(rangeDiffText) {
  for (const raw of String(rangeDiffText ?? '').split('\n')) {
    const trimmed = raw.trimStart();
    if (trimmed.startsWith('-:') && trimmed.includes(' > ')) return true;
  }
  return false;
}

export async function buildPhaseB2Context({
  runState = {},
  b1Fact = null,
  facts = null,
  currentEpoch = null,
  repoRoot = null,
  baseRefOid = null,
  prevReviewHeadSha = null,
  currentHeadSha = null,
  round = 1,
  gitExec = null,
} = {}) {
  const allFacts = Array.isArray(facts) ? facts : (Array.isArray(runState?.facts) ? runState.facts : []);
  const gate = canUnlockPhaseB2({ facts: allFacts, b1Fact, currentEpoch, headSha: currentHeadSha });
  if (!gate.ok) {
    const err = new Error(gate.reason);
    err.code = gate.code;
    throw err;
  }
  const effectiveRound = Math.max(1, Number(round) || (prevReviewHeadSha ? 2 : 1));
  let rangeDiffText = '';
  let rangeDiffScope = null;
  if (effectiveRound >= 2 && repoRoot && baseRefOid && prevReviewHeadSha && currentHeadSha) {
    const execGit = async (args) => (
      typeof gitExec === 'function'
        ? gitExec(args, { cwd: repoRoot })
        : runExecBounded({ command: 'git', args, cwd: repoRoot, timeoutMs: 15_000 })
    );
    const res = await execGit(['range-diff', '-U3', `${baseRefOid}..${prevReviewHeadSha}`, `${baseRefOid}..${currentHeadSha}`]);
    rangeDiffText = String(res?.stdout ?? '');
    rangeDiffScope = parseRangeDiffScope(rangeDiffText, 3);
    if (prevReviewHeadSha !== currentHeadSha && (rangeDiffScope.size === 0 || hasNewCommitMarker(rangeDiffText))) {
      const diffRes = await execGit(['diff', '-U0', prevReviewHeadSha, currentHeadSha]);
      const parsed = parseRangeDiffScope(String(diffRes?.stdout ?? ''), 3);
      for (const [file, ranges] of parsed.entries()) {
        const existing = rangeDiffScope.get(file);
        if (!existing) rangeDiffScope.set(file, ranges);
        else existing.push(...ranges);
      }
    }
  }
  return {
    phase: 'review_structure',
    runId: runState?.runId ?? runState?.run_id ?? null,
    headSha: currentHeadSha,
    round: effectiveRound,
    diffLocked: false,
    b1FactId: gate.b1Fact.factId ?? null,
    rangeDiffText,
    rangeDiffScope,
  };
}

export function checkFindingInRangeDiffScope(finding, rangeDiffScope) {
  if (!rangeDiffScope) return { inScope: true };
  if (finding?.category === 'security' || finding?.category === 'crash' || finding?.isRegression === true) {
    return { inScope: true, bypassReason: 'regression_or_security' };
  }
  const rel = toPosix(finding?.file || finding?.path || '');
  const line = typeof finding?.line === 'number' && Number.isFinite(finding.line) ? finding.line : null;
  const ranges = rangeDiffScope instanceof Map
    ? rangeDiffScope.get(rel)
    : (isPlainObject(rangeDiffScope) && Object.hasOwn(rangeDiffScope, rel) ? rangeDiffScope[rel] : null);
  if (!Array.isArray(ranges) || ranges.length === 0) {
    return { inScope: false, code: 'PF_E_OUT_OF_SCOPE_MUST_FIX', reason: `File "${rel}" outside R2+ range-diff scope` };
  }
  if (line === null) {
    return { inScope: false, code: 'PF_E_OUT_OF_SCOPE_MUST_FIX', reason: `Finding on "${rel}" must include numeric line in R2+ range-diff scope` };
  }
  const inside = ranges.some((r) => line >= r.startLine && line <= r.endLine);
  if (!inside) {
    return { inScope: false, code: 'PF_E_OUT_OF_SCOPE_MUST_FIX', reason: `Line ${rel}:${line} outside +-3 line range-diff scope` };
  }
  return { inScope: true };
}

export function validateReviewVerdict({
  phase = 'review_structure',
  verdict,
  findings = [],
  round = 1,
  rangeDiffScope = null,
} = {}) {
  const errors = [];
  const codes = [];
  const all = Array.isArray(findings) ? findings : [];
  const mustFix = [];
  const nonBlocking = [];
  for (const f of all) {
    if (!isPlainObject(f)) continue;
    if (isNonBlockingFinding(f)) nonBlocking.push(f);
    else mustFix.push(f);
  }
  const normalizedVerdict = verdict === 'approved' ? 'approved' : 'changes';
  if (verdict !== 'approved' && verdict !== 'changes') {
    errors.push(`Unsupported review verdict: ${String(verdict)}`);
    codes.push('PF_E_INVALID_REVIEW_VERDICT');
  }
  if (normalizedVerdict === 'changes' && mustFix.length === 0) {
    errors.push('EMPTY_CHANGES_VERDICT: changes verdict requires at least one blocking Must Fix finding (minor/nit cannot block)');
    codes.push('PF_E_EMPTY_CHANGES_VERDICT');
  }
  if (round >= 2 && rangeDiffScope) {
    for (const f of mustFix) {
      const scopeCheck = checkFindingInRangeDiffScope(f, rangeDiffScope);
      if (!scopeCheck.inScope) {
        errors.push(scopeCheck.reason);
        codes.push(scopeCheck.code);
      }
    }
  }
  return {
    ok: errors.length === 0,
    phase,
    normalizedVerdict,
    errors,
    codes: [...new Set(codes)],
    mustFix,
    nonBlocking,
  };
}

function normalizeReproCommand(finding) {
  const raw = finding?.reproCmd ?? finding?.reproCommand ?? null;
  if (Array.isArray(raw) && raw.length > 0 && typeof raw[0] === 'string' && raw[0].length > 0) {
    return { command: raw[0], args: raw.slice(1).map(String) };
  }
  if (isPlainObject(raw) && typeof raw.command === 'string' && raw.command.length > 0) {
    return { command: raw.command, args: Array.isArray(raw.args) ? raw.args.map(String) : [] };
  }
  return null;
}

export async function interrogateFindings({
  findings = [],
  worktreePath,
  sandboxExec = null,
  policy = {},
  timeoutMs = 15_000,
} = {}) {
  const verifiedMustFix = [];
  const dropped = [];
  const nonBlocking = [];
  for (const finding of Array.isArray(findings) ? findings : []) {
    if (!isPlainObject(finding)) continue;
    if (isNonBlockingFinding(finding)) {
      nonBlocking.push(finding);
      continue;
    }
    const cmd = normalizeReproCommand(finding);
    if (!cmd) {
      if (finding.executable === true && policy.requireReproForCode !== false) {
        dropped.push({ ...finding, dropReason: 'missing_repro_command' });
      } else {
        verifiedMustFix.push(finding);
      }
      continue;
    }
    const execRes = typeof sandboxExec === 'function'
      ? await sandboxExec({ command: cmd.command, args: cmd.args, cwd: worktreePath, timeoutMs })
      : await runExecBounded({ command: cmd.command, args: cmd.args, cwd: worktreePath, timeoutMs });
    const exitCode = typeof execRes?.exitCode === 'number' ? execRes.exitCode : -1;
    const errCode = execRes?.errorCode;
    if (execRes?.timedOut || execRes?.spawnError || errCode === 'ENOENT' || errCode === 'PF_E_SPAWN_ERROR' || errCode === 'PF_E_SPAWN_FAILED' || errCode === 'PF_E_EXEC_TIMEOUT' || exitCode === -1) {
      dropped.push({ ...finding, dropReason: 'repro_command_unavailable_or_timeout', reproExitCode: exitCode });
      continue;
    }
    if (exitCode === 0) {
      dropped.push({ ...finding, dropReason: 'failed_to_reproduce', reproExitCode: 0 });
      continue;
    }
    if (typeof finding.expectedFailurePattern === 'string' && finding.expectedFailurePattern.length > 0) {
      const combined = `${execRes?.stdout ?? ''}\n${execRes?.stderr ?? ''}`;
      if (!combined.includes(finding.expectedFailurePattern)) {
        dropped.push({ ...finding, dropReason: 'pattern_not_observed', reproExitCode: exitCode });
        continue;
      }
    }
    verifiedMustFix.push({ ...finding, reproExitCode: exitCode, reproVerified: true });
  }
  return { verifiedMustFix, dropped, nonBlocking };
}

export async function executeReviewGate({ store, run, workspaceRoot, input = {}, epoch, factType = 'pf.review.approved', requiredPhaseATypes = ['pf.verify.hygiene_ok', 'pf.verify.secrets_ok', 'pf.verify.code_ok'], gitProvider = null } = {}) {
  const allFacts = store && run ? listRunFacts(store, run.run_id) : [];
  const validFacts = epoch
    ? allFacts.filter((f) => isFactSatisfyingInvariant(f, { factType: f.type, allowedScopeModes: ['exclude-non-code', 'transitive-cone', 'narrow-glob'] }, epoch))
    : allFacts;
  const phaseA = assertPhaseAGreen({ facts: validFacts, isExternalPR: run?.workflow_id === 'external-pr-review' }, requiredPhaseATypes);
  if (!phaseA.ok) {
    return {
      exitCode: 1, verdict: 'failed', factType, scopeDigests: epoch?.scopeDigests || {},
      summary: `Phase A incomplete: missing ${phaseA.missing.join(', ')}`,
      payload: { code: 'PF_E_PHASE_A_INCOMPLETE', missing: phaseA.missing },
    };
  }
  const hasReviewEvidence = Boolean(input?.reviewVerdict || (typeof input?.summary === 'string' && input.summary.trim().length > 0) || (Array.isArray(input?.diffFiles) && input.diffFiles.length > 0));
  if (!hasReviewEvidence) {
    return {
      exitCode: 1, verdict: 'failed', factType, scopeDigests: epoch?.scopeDigests || {},
      summary: 'Review gate requires explicit reviewVerdict, summary, or non-empty diffFiles',
      payload: { code: 'PF_E_REVIEW_VERDICT_REQUIRED' },
    };
  }
  if (input?.reviewVerdict) {
    const v = validateReviewVerdict(input.reviewVerdict);
    if (!v.ok) {
      return {
        exitCode: 1, verdict: 'failed', factType, scopeDigests: epoch?.scopeDigests || {},
        summary: `Review verdict rejected: ${v.code || 'invalid'}`, payload: v,
      };
    }
  }
  const snap = gitProvider && workspaceRoot ? await gitProvider.getRepoSnapshot(workspaceRoot) : null;
  const b1 = buildPhaseB1Context({
    runState: { runId: run?.run_id, headSha: snap?.headSha ?? null },
    changedPaths: snap ? [...(snap.trackedDirtyFiles || []), ...(snap.stagedFiles || [])] : [],
  });
  return {
    exitCode: 0,
    verdict: 'verified',
    factType,
    scopeDigests: epoch?.scopeDigests || {},
    payload: { phaseA: phaseA.phaseAFacts.map((f) => f.type), reviewContext: b1, actor: input?.actor || 'reviewer' },
  };
}