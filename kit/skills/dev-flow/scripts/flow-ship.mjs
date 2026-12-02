/**
 * flow-ship.mjs —— 强模型幂等可重入交付命令 `flow ship`。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），严格执行确定性安全次序：
 *   1. 先跑 `edit-gate --final`（失败即阻断，零提交）；
 *   2. 先在提交前跑 `verify`（失败即阻断，绝不提前 commit 污染历史）；
 *   3. 幂等归档（按需 `finalize`）并原子 `git commit`；
 *   4. 同源码树 6 维干净 `HEAD` 回执核验（源码树零漂移则直接签发干净 `HEAD` 实证与 `gate-receipt.json`，
 *      若发现任何源码树漂移则自动在干净 `HEAD` 上复验）；
 *   5. 幂等 `submit`（已提交同 `HEAD` 不重复建 PR，中断修复后重跑无痛续接）。
 */

import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { emitBlockedOutput, printNextStep, withNextSteps } from '../../lib/cli.mjs'
import { EXIT } from '../../lib/exit-codes.mjs'
import { collectGateReceiptKey, writeGateReceipt } from '../../lib/gate-receipt.mjs'
import {
  gitDiffNameStatusZ, gitRun, gitStatusPorcelainZ, posixPath, sha256File, sha256Text,
} from '../../lib/git.mjs'
import { resolveTaskContext, updateTaskLedger } from '../../lib/ledger.mjs'
import { isProfileExplicitNone, parseAgentsProfile } from '../../lib/profile.mjs'
import {
  readVerificationEvidence, resolveEffectiveBaseSha, writeVerificationEvidence,
} from '../../lib/workflow-policy.mjs'
import { handleFinalize } from './flow-lifecycle-finalize.mjs'
import {
  assertSubmitOwnership, checkTaskSlotBoundaryOrEmit, runPreVerifyEditGateHook,
} from './flow-lifecycle-hooks.mjs'
import { handleSubmit, handleVerify } from './flow-lifecycle.mjs'
import { guardSandboxPreSubmitOrFinalize } from './flow-sandbox.mjs'

const DOC_ARCHIVE_ONLY_RE = /^docs\/(?:archive\/|prd\/|specs\/|todo\/)/i

/** 计算工作区全部非文档归档源码文件的确定性内容指纹，用于同树 6 维干净 HEAD 回执核验。 */
export async function computeSourceTreeFingerprint(implRoot, baseRef = null) {
  const [stZ, diffRes] = await Promise.all([
    gitStatusPorcelainZ(implRoot),
    baseRef ? gitDiffNameStatusZ(implRoot, [baseRef, 'HEAD']) : Promise.resolve({ ok: true, entries: [] }),
  ])
  const candidateFiles = new Set()
  for (const e of diffRes?.entries ?? []) {
    const f = posixPath(e?.file ?? '').replace(/^\.\//, '')
    if (f && !DOC_ARCHIVE_ONLY_RE.test(f)) candidateFiles.add(f)
  }
  for (const e of stZ?.entries ?? []) {
    const f = posixPath(e?.file ?? '').replace(/^\.\//, '')
    if (f && !DOC_ARCHIVE_ONLY_RE.test(f)) candidateFiles.add(f)
  }
  const sorted = [...candidateFiles].sort()
  const lines = []
  for (const rel of sorted) {
    const abs = join(implRoot, rel)
    if (!existsSync(abs)) {
      lines.push(`${rel}:DELETED`)
    } else {
      lines.push(`${rel}:${sha256File(abs) ?? 'UNREADABLE'}`)
    }
  }
  return {
    hash: sha256Text(lines.join('\n')),
    files: sorted,
  }
}

/** 校验 6 维同树条件并签发干净 HEAD 实证回执（`evidence.json` + `gate-receipt.json` + `ledger.verifiedHead`）。 */
async function promoteSameTreeCleanHeadReceipt({
  roots, implRoot, taskId, ledger, headSha, baseSha, preSourceHash, postSourceHash, profile,
  editGateOk = false, capturedPreGates = {},
}) {
  const prevEv = roots.gitDir ? readVerificationEvidence(roots.gitDir, taskId) : null
  const dims = {
    sameSourceTree: Boolean(preSourceHash && postSourceHash && preSourceHash === postSourceHash),
    sameBaseSha: Boolean(!baseSha || !prevEv?.baseSha || prevEv.baseSha === baseSha || ledger.baseSha === baseSha),
    outerVerifyPassed: Boolean(prevEv && prevEv.inner !== true && Number(prevEv.exitCode) === 0),
    editGatePassed: Boolean(editGateOk && prevEv?.editGatePassed !== false),
    cleanHead: Boolean(headSha && headSha !== 'UNBORN'),
    policyAligned: Boolean(prevEv?.riskTier || prevEv?.policy?.riskTier),
  }
  const allMatched = Object.values(dims).every(Boolean)
  if (!allMatched) return { promoted: false, dims }

  const key = await collectGateReceiptKey({
    workTreeRoot: implRoot,
    gitCommonDir: roots.gitDir,
    ledger,
    baseSha,
    headSha,
    dirty: false,
    profile,
  })
  if (!key.valid) return { promoted: false, dims: { ...dims, cleanHead: false } }

  if (roots.gitDir) {
    writeVerificationEvidence(roots.gitDir, taskId, (cur) => {
      const base = cur ?? prevEv
      const prevHead = base?.headSha ?? prevEv?.headSha ?? null
      const mergedGates = { ...(capturedPreGates ?? {}), ...(base?.gates ?? {}) }
      const promotedGates = {}
      for (const [k, g] of Object.entries(mergedGates)) {
        if (!g || typeof g !== 'object') continue
        const matchesPrev = !prevHead || g.headSha === prevHead
        promotedGates[k] = (matchesPrev && Number(g.exitCode) === 0 && g.inner !== true)
          ? { ...g, headSha, dirty: false }
          : g
      }
      const smokeOk = Boolean(
        promotedGates.smoke && promotedGates.smoke.exitCode === 0 && promotedGates.smoke.dirty === false
        && promotedGates.smoke.executed !== false && promotedGates.smoke.succeeded !== false,
      )
      const nextObs = base?.e2eObservation && (!prevHead || base.e2eObservation.headSha === prevHead)
        ? {
            ...base.e2eObservation,
            headSha,
            ...(!base.e2eObservation.shallowRejected && smokeOk ? { succeeded: true } : {}),
          }
        : base?.e2eObservation
      const nextVisHead = base?.visualVerifiedHead && (!prevHead || base.visualVerifiedHead === prevHead)
        ? headSha
        : base?.visualVerifiedHead
      return {
        ...base,
        headSha,
        dirty: false,
        editGatePassed: true,
        gates: promotedGates,
        ...(nextObs ? { e2eObservation: nextObs } : {}),
        ...(nextVisHead ? { visualVerifiedHead: nextVisHead } : {}),
        ...(smokeOk ? { smokeVerifiedOnHead: true } : {}),
        promotedSameTreeReceipt: {
          at: new Date().toISOString(),
          fromHeadSha: prevHead,
          sourceTreeHash: postSourceHash,
          dimensions: dims,
        },
      }
    })
    writeGateReceipt({
      gitCommonDir: roots.gitDir,
      taskId,
      key,
      checks: {
        structuralHygiene: { ok: true, passedAt: new Date().toISOString() },
      },
      producer: 'flow-ship',
    })
  }
  await updateTaskLedger(roots.mainRoot, taskId, (cur) => ({
    ...cur,
    verifiedHead: headSha,
    verifiedDirtyHash: sha256Text(''),
    lastVerifyExitCode: 0,
    status: 'verified',
  }), { createIfMissing: true, defaults: ledger })
  return { promoted: true, dims, key }
}

function buildDefaultShipCommitMessage(ledger, opts = {}) {
  const explicit = String(opts.message ?? '').trim()
  if (explicit) return explicit
  const prefix = Number(ledger?.caseType) === 1 ? 'docs' : (Number(ledger?.caseType) === 2 ? 'fix' : 'feat')
  const slug = String(ledger?.slug || ledger?.taskId || 'update').trim()
  return `${prefix}: deliver ${slug}`
}

async function runShipSubstep(opts, fn) {
  if (!opts?.json) {
    const res = await fn()
    return { res, capturedStdout: '', capturedStderr: '' }
  }
  const origOut = process.stdout.write
  const origErr = process.stderr.write
  let capturedStdout = ''
  let capturedStderr = ''
  process.stdout.write = (chunk) => {
    capturedStdout += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
    return true
  }
  process.stderr.write = (chunk) => {
    capturedStderr += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
    return true
  }
  try {
    const res = await fn()
    return { res, capturedStdout, capturedStderr }
  } finally {
    process.stdout.write = origOut
    process.stderr.write = origErr
  }
}

function parseShipSubstepJson(raw) {
  const txt = String(raw ?? '').trim()
  if (!txt) return null
  try {
    const parsed = JSON.parse(txt)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    const start = txt.indexOf('{')
    const end = txt.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(txt.slice(start, end + 1))
        return parsed && typeof parsed === 'object' ? parsed : null
      } catch {
        return null
      }
    }
    return null
  }
}

function emitShipSubstepFailure({ opts, taskId, failedStage, sub, stepsExecuted }) {
  const exitCode = sub?.res?.exitCode ?? EXIT.FACT
  if (!opts?.json) return { exitCode }
  const parsed = parseShipSubstepJson(sub?.capturedStdout)
  const errLine = String(sub?.capturedStderr ?? '').trim().split(/\r?\n/).filter(Boolean).at(-1) ?? ''
  const code = String(parsed?.code || sub?.res?.code || 'BLOCKED_SHIP_SUBSTEP_FAILED').trim()
  const reason = String(
    parsed?.reason || parsed?.error || parsed?.message || sub?.res?.reason || errLine
    || `flow ship 子步骤 ${failedStage} 失败（exitCode=${exitCode}）`,
  ).trim()
  return emitBlockedOutput({
    opts,
    code,
    reason,
    exitCode,
    extra: {
      taskId,
      failedStage,
      exitCode,
      stepsExecuted,
      ...(parsed ? { substep: parsed } : {}),
    },
  })
}

export async function handleShip(opts, roots) {
  const ctx = await resolveTaskContext(roots, opts)
  const { taskId } = ctx
  let { ledger } = ctx
  const implRoot = ledger.worktreePath ? resolve(roots.mainRoot, ledger.worktreePath) : roots.mainRoot
  if (!existsSync(implRoot)) throw new Error(`工作区目录不存在：${implRoot}`)

  const slotOk = checkTaskSlotBoundaryOrEmit(roots.mainRoot, implRoot, ledger, opts)
  if (!slotOk.ok) return { exitCode: slotOk.exitCode }
  const sbGuard = guardSandboxPreSubmitOrFinalize(ledger, { ...opts, repoRoot: roots.mainRoot }, 'ship')
  if (!sbGuard.ok) return { exitCode: sbGuard.exitCode }

  const effectiveAgent = opts.agent || ledger.claimedBy || ledger.implementerId || ''
  const shipOpts = { ...opts, task: taskId, ...(effectiveAgent ? { agent: effectiveAgent } : {}) }
  const ownRes = assertSubmitOwnership(ledger, shipOpts, { mainRoot: roots.mainRoot, docRoot: implRoot })
  if (!ownRes.ok) {
    return emitBlockedOutput({ opts, code: ownRes.code, reason: ownRes.message, exitCode: ownRes.exitCode ?? EXIT.FACT })
  }

  const stepsExecuted = []
  const profile = parseAgentsProfile(implRoot)
  const baseSha = await resolveEffectiveBaseSha(implRoot, ledger, { gitCommonDir: roots.gitDir })

  // Step 1: 先跑 edit-gate --final（未过直接阻断，绝不提前 commit）
  const editRes = await runPreVerifyEditGateHook({ mainRoot: roots.mainRoot, implRoot, taskId, ledger, opts: shipOpts })
  if (!editRes.ok) {
    return emitBlockedOutput({
      opts,
      code: editRes.code ?? 'BLOCKED_EDIT_GATE_FAILED',
      reason: editRes.message ?? 'edit-gate --final 未通过',
      exitCode: editRes.exitCode ?? EXIT.FACT,
      extra: { stage: 'edit-gate', stepsExecuted },
    })
  }
  stepsExecuted.push('edit-gate')

  // Step 2: 在 commit 前先跑 verify（验证失败绝不提交脏树）
  const headBeforeRes = await gitRun(implRoot, ['rev-parse', 'HEAD'])
  const headBefore = headBeforeRes.ok ? headBeforeRes.stdout.trim() : null
  const stBefore = await gitStatusPorcelainZ(implRoot)
  const dirtyBefore = (stBefore.entries?.length ?? 0) > 0
  const preSourceFp = await computeSourceTreeFingerprint(implRoot, baseSha)

  const alreadyVerifiedClean = Boolean(
    !dirtyBefore && headBefore && ledger.verifiedHead === headBefore && ledger.lastVerifyExitCode === 0,
  )
  const verifyMode = String(opts.mode || (ledger.caseType <= 2 ? 'full' : 'gate')).trim().toLowerCase()
  const subJson = Boolean(opts.json)
  const capturedPreGates = {}
  if (!alreadyVerifiedClean) {
    const verifySub = await runShipSubstep(opts, () => handleVerify({ ...shipOpts, mode: verifyMode, json: subJson }, roots))
    if (verifySub.res.exitCode !== 0) {
      return emitShipSubstepFailure({ opts, taskId, failedStage: `verify:${verifyMode}`, sub: verifySub, stepsExecuted })
    }
    Object.assign(capturedPreGates, (roots.gitDir ? readVerificationEvidence(roots.gitDir, taskId)?.gates : null) ?? {})
    stepsExecuted.push(`verify:${verifyMode}`)
    const needsSeparateSmoke = verifyMode === 'full'
      && Boolean(profile.smokeVerify)
      && !isProfileExplicitNone(profile, 'smoke-verify')
      && !profile.smokeVerify.includes('{target}')
    if (needsSeparateSmoke) {
      const smokeSub = await runShipSubstep(opts, () => handleVerify({ ...shipOpts, mode: 'smoke', json: subJson }, roots))
      if (smokeSub.res.exitCode !== 0) {
        return emitShipSubstepFailure({ opts, taskId, failedStage: 'verify:smoke', sub: smokeSub, stepsExecuted })
      }
      Object.assign(capturedPreGates, (roots.gitDir ? readVerificationEvidence(roots.gitDir, taskId)?.gates : null) ?? {})
      stepsExecuted.push('verify:smoke')
    }
  } else {
    stepsExecuted.push('verify:reused-clean')
  }
  ledger = (await resolveTaskContext(roots, { task: taskId })).ledger

  // Step 3: 幂等归档/净度校验（含 deliveryKind=plan-only）+ 原子 commit + 同步 finalizedHead
  const needsFinalize = Boolean(
    ledger.deliveryKind === 'plan-only'
    || ledger.caseType === 3
    || ledger.caseType === 4
    || ledger.todoFile
    || ledger.specFile,
  )
  const finalizeStale = Boolean(
    !ledger.finalized
    || (ledger.deliveryKind === 'plan-only' && dirtyBefore)
    || (ledger.finalizedHead && headBefore && ledger.finalizedHead !== headBefore),
  )
  if (needsFinalize && finalizeStale) {
    const finSub = await runShipSubstep(opts, () => handleFinalize({ ...shipOpts, json: subJson }, roots))
    if (finSub.res.exitCode !== 0) {
      return emitShipSubstepFailure({ opts, taskId, failedStage: 'finalize', sub: finSub, stepsExecuted })
    }
    stepsExecuted.push('finalize')
    ledger = (await resolveTaskContext(roots, { task: taskId })).ledger
  }

  let committed = false
  let commitSha = headBefore
  const stAfterFin = await gitStatusPorcelainZ(implRoot)
  if ((stAfterFin.entries?.length ?? 0) > 0) {
    const addRes = await gitRun(implRoot, ['add', '-A'])
    if (!addRes.ok) throw new Error(`flow ship 暂存改动失败：${addRes.stderr}`)
    const msg = buildDefaultShipCommitMessage(ledger, opts)
    const commitRes = await gitRun(implRoot, ['commit', '-m', msg])
    if (!commitRes.ok) throw new Error(`flow ship 原子提交失败：${commitRes.stderr}`)
    committed = true
    stepsExecuted.push('commit')
  }
  const headAfterRes = await gitRun(implRoot, ['rev-parse', 'HEAD'])
  commitSha = headAfterRes.ok ? headAfterRes.stdout.trim() : commitSha
  if (committed && commitSha && ledger.finalized && ledger.finalizedHead !== commitSha) {
    await updateTaskLedger(roots.mainRoot, taskId, (cur) => ({
      ...cur,
      finalizedHead: commitSha,
    }), { createIfMissing: true, defaults: ledger })
    ledger = (await resolveTaskContext(roots, { task: taskId })).ledger
  }

  // Step 4: 同源码树 6 维干净 HEAD 回执核验（无源码漂移直接签发，有漂移则复验）
  const postSourceFp = await computeSourceTreeFingerprint(implRoot, baseSha)
  let sameTreeReceipt = { promoted: false }
  if (committed && commitSha) {
    sameTreeReceipt = await promoteSameTreeCleanHeadReceipt({
      roots, implRoot, taskId, ledger, headSha: commitSha, baseSha,
      preSourceHash: preSourceFp.hash, postSourceHash: postSourceFp.hash, profile,
      editGateOk: editRes.ok === true, capturedPreGates,
    })
    if (sameTreeReceipt.promoted) {
      stepsExecuted.push('receipt:promoted-6d')
    } else {
      const reVerifySub = await runShipSubstep(opts, () => handleVerify({ ...shipOpts, mode: verifyMode, json: subJson }, roots))
      if (reVerifySub.res.exitCode !== 0) {
        return emitShipSubstepFailure({ opts, taskId, failedStage: `verify:post-commit:${verifyMode}`, sub: reVerifySub, stepsExecuted })
      }
      stepsExecuted.push(`verify:post-commit:${verifyMode}`)
      const needsPostSmoke = verifyMode === 'full'
        && Boolean(profile.smokeVerify)
        && !isProfileExplicitNone(profile, 'smoke-verify')
        && !profile.smokeVerify.includes('{target}')
      if (needsPostSmoke) {
        const postSmokeSub = await runShipSubstep(opts, () => handleVerify({ ...shipOpts, mode: 'smoke', json: subJson }, roots))
        if (postSmokeSub.res.exitCode !== 0) {
          return emitShipSubstepFailure({ opts, taskId, failedStage: 'verify:post-commit:smoke', sub: postSmokeSub, stepsExecuted })
        }
        stepsExecuted.push('verify:post-commit:smoke')
      }
    }
    ledger = (await resolveTaskContext(roots, { task: taskId })).ledger
  }

  // Step 5: 幂等 submit
  const alreadySubmittedHead = Boolean(
    commitSha && ledger.lastSubmittedHead === commitSha
    && (ledger.prNumber || ledger.role === 'local-only' || ledger.role === 'generic-git'),
  )
  let submitRes = { exitCode: EXIT.OK, idempotentSkipped: false }
  if (alreadySubmittedHead) {
    submitRes = { exitCode: EXIT.OK, idempotentSkipped: true }
    stepsExecuted.push('submit:idempotent-skip')
  } else {
    const submitSub = await runShipSubstep(opts, () => handleSubmit({ ...shipOpts, json: subJson }, roots))
    if (submitSub.res.exitCode !== 0) {
      return emitShipSubstepFailure({ opts, taskId, failedStage: 'submit', sub: submitSub, stepsExecuted })
    }
    submitRes = submitSub.res
    stepsExecuted.push('submit')
  }
  ledger = (await resolveTaskContext(roots, { task: taskId })).ledger

  const nextSteps = [{ skill: 'dev-flow', text: `node ".agents/skills/dev-flow/scripts/flow.mjs" next --task ${taskId}` }]
  const summary = {
    ok: true,
    taskId,
    headSha: commitSha,
    committed,
    sameTreeReceiptPromoted: sameTreeReceipt.promoted === true,
    idempotentSubmitSkipped: submitRes.idempotentSkipped === true,
    stepsExecuted,
    status: ledger.status,
    prNumber: ledger.prNumber ?? null,
    prUrl: ledger.prUrl ?? null,
  }
  if (opts.json) {
    process.stdout.write(`${JSON.stringify(withNextSteps(summary, nextSteps, { repoRoot: roots.mainRoot }), null, 2)}\n`)
  } else {
    process.stdout.write(`flow ship 完成（task=${taskId}, HEAD=${String(commitSha ?? '').slice(0, 7)}, steps=${stepsExecuted.join(' -> ')}, status=${ledger.status}）。\n`)
    printNextStep(nextSteps, { repoRoot: roots.mainRoot })
  }
  return { exitCode: EXIT.OK, ...summary }
}
