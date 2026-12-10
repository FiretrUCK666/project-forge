// Pure read-only baseline-differential envProbe:
// Emits 'unavailable' ONLY when both current workspace and unmodified baseRefOid fail identically;
// otherwise classifies current failure as a 'failed' regression. Zero regex.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runExecBounded } from '../git-sandbox/index.mjs';
import { computeBlockerFingerprint, normalizeBlockerString } from './blocker-normalizer.mjs';

export const DEFAULT_UNAVAILABLE_TTL_MS = 300_000;

async function execProbeInDir(probeSpec, cwd, sandboxExec) {
  if (typeof probeSpec.execute === 'function') {
    const r = await probeSpec.execute({ cwd });
    return {
      exitCode: typeof r?.exitCode === 'number' ? r.exitCode : (r?.ok ? 0 : 1),
      stdout: String(r?.stdout ?? ''),
      stderr: String(r?.stderr ?? ''),
      errorCode: r?.errorCode ?? null,
    };
  }
  const command = probeSpec.command;
  const args = Array.isArray(probeSpec.args) ? probeSpec.args : [];
  const timeoutMs = typeof probeSpec.timeoutMs === 'number' && probeSpec.timeoutMs > 0 ? probeSpec.timeoutMs : 15_000;
  if (typeof sandboxExec === 'function') {
    return sandboxExec({ command, args, cwd, timeoutMs });
  }
  return runExecBounded({ command, args, cwd, timeoutMs });
}

async function createTempBaseCheckout(repoRoot, baseRefOid, gitExec) {
  const tempBase = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-envprobe-base-'));
  const runGit = async (args) => {
    if (typeof gitExec === 'function') return gitExec(args, { cwd: repoRoot });
    return runExecBounded({ command: 'git', args, cwd: repoRoot, timeoutMs: 15_000 });
  };
  const wtRes = await runGit(['worktree', 'add', '--detach', tempBase, baseRefOid]);
  if (wtRes.exitCode === 0) {
    return {
      dir: tempBase,
      cleanup: async () => {
        await runGit(['worktree', 'remove', '--force', tempBase]).catch(() => {});
        try { fs.rmSync(tempBase, { recursive: true, force: true }); } catch { /* ignore */ }
      },
    };
  }
  try { fs.rmSync(tempBase, { recursive: true, force: true }); } catch { /* ignore */ }
  return null;
}

function summarizeProbeFailure(res) {
  const raw = (res?.stderr || '').trim() || (res?.stdout || '').trim() || res?.errorCode || `exit_${res?.exitCode}`;
  const normalized = normalizeBlockerString(raw);
  return {
    exitCode: typeof res?.exitCode === 'number' ? res.exitCode : 1,
    normalized,
    fingerprint: computeBlockerFingerprint(normalized),
  };
}

export async function runBaselineDifferentialProbe(opts = {}) {
  const {
    probeSpec,
    repoRoot,
    worktreePath = null,
    baseRefOid = null,
    headSha = null,
    sandboxExec = null,
    gitExec = null,
    nowMs = Date.now(),
    ttlMs = DEFAULT_UNAVAILABLE_TTL_MS,
  } = opts;

  if (!probeSpec || typeof probeSpec !== 'object') {
    return { ok: false, verdict: 'failed', code: 'PF_E_INVALID_PROBE', reason: 'probeSpec is required', expiresAt: null };
  }
  if (probeSpec.effectClass !== 'read') {
    return {
      ok: false,
      verdict: 'failed',
      code: 'PF_E_PROBE_NOT_READ_ONLY',
      reason: `envProbe requires effectClass "read", got "${String(probeSpec.effectClass)}"`,
      expiresAt: null,
    };
  }

  const targetCwd = worktreePath || repoRoot;
  const headResult = await execProbeInDir(probeSpec, targetCwd, sandboxExec);
  if (headResult.exitCode === 0) {
    return {
      ok: true,
      verdict: 'verified',
      reason: 'probe_passed',
      differential: 'current_passed',
      headSha,
      baseRefOid,
      headResult,
      baselineResult: null,
      expiresAt: null,
    };
  }

  // Current workspace failed -> run identical read-only probe against unmodified baseRefOid.
  let baselineResult = null;
  if (typeof probeSpec.executeBaseline === 'function') {
    const r = await probeSpec.executeBaseline({ repoRoot, baseRefOid });
    baselineResult = {
      exitCode: typeof r?.exitCode === 'number' ? r.exitCode : (r?.ok ? 0 : 1),
      stdout: String(r?.stdout ?? ''),
      stderr: String(r?.stderr ?? ''),
      errorCode: r?.errorCode ?? null,
    };
  } else if (probeSpec.mode === 'external') {
    baselineResult = await execProbeInDir(probeSpec, os.tmpdir(), sandboxExec);
  } else if (repoRoot && baseRefOid) {
    const checkout = await createTempBaseCheckout(repoRoot, baseRefOid, gitExec);
    if (checkout) {
      try {
        baselineResult = await execProbeInDir(probeSpec, checkout.dir, sandboxExec);
      } finally {
        await checkout.cleanup();
      }
    }
  }

  if (!baselineResult) {
    return {
      ok: false,
      verdict: 'failed',
      reason: 'baseline_probe_missing',
      differential: 'head_failed_no_baseline',
      headSha,
      baseRefOid,
      headResult,
      baselineResult: null,
      expiresAt: null,
    };
  }

  if (baselineResult.exitCode === 0) {
    return {
      ok: false,
      verdict: 'failed',
      reason: 'head_regression',
      differential: 'baseline_passed_head_failed',
      headSha,
      baseRefOid,
      headResult,
      baselineResult,
      expiresAt: null,
    };
  }

  const headSig = summarizeProbeFailure(headResult);
  const baseSig = summarizeProbeFailure(baselineResult);
  const identicalFailure =
    headSig.exitCode === baseSig.exitCode &&
    (headSig.fingerprint === baseSig.fingerprint || headSig.normalized === baseSig.normalized);

  if (identicalFailure) {
    return {
      ok: false,
      verdict: 'unavailable',
      reason: 'baseline_env_unavailable',
      differential: 'both_failed_identically',
      headSha,
      baseRefOid,
      headResult,
      baselineResult,
      expiresAt: new Date(nowMs + Math.max(1000, ttlMs)).toISOString(),
    };
  }

  return {
    ok: false,
    verdict: 'failed',
    reason: 'head_regression_different_failure',
    differential: 'both_failed_differently',
    headSha,
    baseRefOid,
    headResult,
    baselineResult,
    expiresAt: null,
  };
}
