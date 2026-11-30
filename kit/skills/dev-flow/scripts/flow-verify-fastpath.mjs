/**
 * flow-verify-fastpath.mjs —— 统一承载 `explicit-none` 与 `inner-low-risk-doc` 纯文档快速验证收口路径。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），拆分自 flow-lifecycle.mjs 以维持单源并控行 <= 740L。
 */

import { printNextStep, withNextSteps } from '../../lib/cli.mjs'
import { stageAndSyncTaskArtifacts } from '../../lib/empirical-artifacts.mjs'
import { EXIT } from '../../lib/exit-codes.mjs'
import { sha256Text } from '../../lib/git.mjs'
import { updateTaskLedger } from '../../lib/ledger.mjs'
import {
  readVerificationEvidence,
  runLowRiskDocStaticCheck,
  verificationEvidencePath,
} from '../../lib/workflow-policy.mjs'
import { buildPostVerifyNextSteps } from '../../lib/workflow-helpers.mjs'
import {
  buildVerifyLedgerPatch,
  handleVerifyPrecheckBlock,
  runFlowVerifyPrecheck,
  runLifecycleGovernHook,
  runPreVerifyEditGateHook,
} from './flow-lifecycle-hooks.mjs'
import {
  emitFlowSignal,
  recordVerifyEvidenceForFlow,
} from './flow-lifecycle-helpers.mjs'

/**
 * 执行免外部命令验证快路径：
 * - `explicit-none`：`Dev Profile` 显式配置 `none`；
 * - `inner-low-risk-doc`：沙箱内环（`--inner` 且无 `--cmd`）命中低风险纯文档改动，无条件执行 `runLowRiskDocStaticCheck`；
 * - `outer-low-risk-doc`：外环纯文档低风险改动，强制先过 `edit-gate --final` 与 `runLowRiskDocStaticCheck`，落盘 `inner: false`。
 */
export async function runVerifyFastPath({
  reasonKind = 'explicit-none',
  roots,
  implRoot,
  taskId,
  ledger,
  mode,
  profileKey,
  rawTarget,
  sbVerify,
  opts,
  verifySnap,
  editGateRes = null,
  e2eEvidenceInput,
  artifactsInput,
  visualCheckedRawInput,
  visualBlockedReasonInput,
  hasVisualCheckFlag,
}) {
  const isInnerDocFastPath = reasonKind === 'inner-low-risk-doc'
  const isOuterDocFastPath = reasonKind === 'outer-low-risk-doc'
  const isDocFastPath = isInnerDocFastPath || isOuterDocFastPath
  let resolvedEditGate = editGateRes
  if (isOuterDocFastPath && (!resolvedEditGate || resolvedEditGate.skipped)) {
    resolvedEditGate = await runPreVerifyEditGateHook({ mainRoot: roots.mainRoot, implRoot, taskId, ledger, opts })
    if (!resolvedEditGate.ok) {
      if (opts.json) process.stdout.write(`${JSON.stringify(resolvedEditGate, null, 2)}\n`)
      process.stderr.write(`${resolvedEditGate.message}\n`)
      return { exitCode: resolvedEditGate.exitCode ?? EXIT.FACT }
    }
  }
  const { currentHead, dirty, stStdout, changedFiles, policy, diffText } = verifySnap
  const preRunPrecheck = runFlowVerifyPrecheck({
    implRoot, roots, taskId, headSha: currentHead, dirty, policy, mode, isInner: isOuterDocFastPath ? false : sbVerify.inner,
    artifacts: artifactsInput, visualCheckedRaw: visualCheckedRawInput,
    visualBlockedReason: visualBlockedReasonInput, observationSummary: e2eEvidenceInput,
  })
  if (preRunPrecheck?.blocked) {
    const preMsg = `${preRunPrecheck.code ?? 'BLOCKED_VERIFY_PRECHECK'}: ${preRunPrecheck.reason ?? preRunPrecheck.message ?? '实证前置校验未通过'}`
    process.stderr.write(`${preMsg}\n`)
    return handleVerifyPrecheckBlock({ opts, roots, taskId, mode, ledger, evRec: { precheck: preRunPrecheck }, finalExit: preRunPrecheck.exitCode ?? EXIT.FACT, updateTaskLedger })
  }

  const runDocStatic = isDocFastPath || policy.staticDocCheckRequired
  const docStaticRes = runDocStatic ? runLowRiskDocStaticCheck(implRoot, changedFiles, { diffText }) : null
  const docOk = !docStaticRes || docStaticRes.ok
  const cmdLabel = isOuterDocFastPath
    ? 'static-doc-check (outer-low-risk-doc)'
    : (isInnerDocFastPath ? 'static-doc-check (inner-low-risk-doc)' : 'none (explicitly disabled)')

  const evRec = recordVerifyEvidenceForFlow({
    roots, implRoot, taskId, ledger, profileKey, currentHead, dirty, policy, modeName: mode, targetVal: rawTarget,
    cmdStr: cmdLabel, customCmd: false, exitCode: EXIT.OK,
    explicitNoneSkipped: !isOuterDocFastPath, docStaticRes, inner: isOuterDocFastPath ? false : sbVerify.inner,
    fastPathKind: isDocFastPath ? reasonKind : null,
    editGatePassed: isOuterDocFastPath ? Boolean(resolvedEditGate?.ok) : null,
    e2eObservationText: e2eEvidenceInput,
    artifacts: artifactsInput,
    visualCheckedRaw: visualCheckedRawInput,
    visualBlockedReason: visualBlockedReasonInput,
    precheckResult: preRunPrecheck,
  })
  if (evRec.precheck?.blocked) {
    return handleVerifyPrecheckBlock({ opts, roots, taskId, mode, ledger, evRec, finalExit: evRec.overallExit || EXIT.FACT, updateTaskLedger })
  }

  const allOk = docOk && evRec.overallExit === 0
  if (allOk && roots.gitDir && artifactsInput.length > 0) {
    await stageAndSyncTaskArtifacts({
      repoRoot: implRoot, gitCommonDir: roots.gitDir, mainRoot: roots.mainRoot, taskId,
      evidencePath: verificationEvidencePath(roots.gitDir, taskId),
      records: readVerificationEvidence(roots.gitDir, taskId)?.artifacts ?? [],
      artifacts: artifactsInput, backend: null, observationSummary: e2eEvidenceInput,
    }).catch(() => null)
  }

  ledger.verifiedHead = allOk ? currentHead : null
  ledger.verifiedCmd = cmdLabel
  ledger.verifiedMode = mode
  ledger.verifiedTarget = rawTarget
  ledger.verifiedDirtyHash = sha256Text(stStdout)
  ledger.lastVerifyExitCode = allOk ? 0 : (evRec.overallExit || EXIT.FACT)
  ledger.visualFilesChanged = policy.visualFilesChanged
  ledger.empiricalVisualCheckRequired = policy.visualFilesChanged.length > 0
  if (allOk && hasVisualCheckFlag) {
    ledger.visualVerifiedHead = currentHead
    const priorEvidence = typeof ledger.visualCheckEvidence === 'string' ? ledger.visualCheckEvidence.trim() : ''
    ledger.visualCheckEvidence = e2eEvidenceInput || priorEvidence || null
  }
  ledger.status = sbVerify.nextStatus(allOk, dirty)

  const governRes = await runLifecycleGovernHook({ stage: 'verify', mainRoot: roots.mainRoot, implRoot, taskId, ledger, opts })
  if (!governRes.ok) {
    ledger.verifiedHead = null
    ledger.status = 'verify-failed'
    await updateTaskLedger(roots.mainRoot, taskId, (cur) => buildVerifyLedgerPatch(cur, ledger, { allOk, currentHead, hasVisualCheckFlag, e2eEvidenceInput, governFailed: true }), { createIfMissing: true, defaults: ledger })
    if (opts.json) process.stdout.write(`${JSON.stringify(governRes, null, 2)}\n`)
    process.stderr.write(`${governRes.message}\n`)
    return { exitCode: governRes.exitCode ?? EXIT.FACT }
  }

  await updateTaskLedger(roots.mainRoot, taskId, (cur) => buildVerifyLedgerPatch(cur, ledger, { allOk, currentHead, hasVisualCheckFlag, e2eEvidenceInput }), { createIfMissing: true, defaults: ledger })
  await emitFlowSignal(roots, {
    category: allOk ? 'tests' : 'docs',
    module: 'workflow',
    pattern: allOk ? `verify.${mode}.pass` : `verify.${mode}.doc-static-fail`,
    severity: docOk ? 'info' : 'medium',
    source: 'flow-verify',
    file: docStaticRes?.errors?.[0]?.file ?? '',
    taskId,
    message: allOk ? `verify (${mode}) ${reasonKind} pass` : `verify (${mode}) ${reasonKind} failed`,
  })

  if (!docOk) {
    const msg = `BLOCKED_STATIC_DOC_CHECK_FAILED: 低风险文档静态必检未通过：${docStaticRes.errors.map((e) => e.message).slice(0, 3).join('；')}`
    if (opts.json) process.stdout.write(`${JSON.stringify({ ok: false, code: 'BLOCKED_STATIC_DOC_CHECK_FAILED', errors: docStaticRes.errors }, null, 2)}\n`)
    process.stderr.write(`${msg}\n`)
    return { exitCode: EXIT.FACT }
  }
  if (!allOk) {
    if (opts.json) process.stdout.write(`${JSON.stringify({ ok: false, taskId, mode, code: evRec.shallowE2eEvidence?.code ?? 'BLOCKED_VERIFY_EVIDENCE', exitCode: evRec.overallExit || EXIT.FACT, reason: evRec.shallowE2eEvidence?.reason ?? null }, null, 2)}\n`)
    return { exitCode: evRec.overallExit || EXIT.FACT }
  }

  const nextSteps = buildPostVerifyNextSteps({
    taskId, ledger, policy, evidence: evRec.evidence ?? evRec, currentHead,
    visualFilesChanged: policy.visualFilesChanged ?? [],
    empiricalVisualCheckRequired: (policy.visualFilesChanged?.length ?? 0) > 0,
    isInner: sbVerify.inner === true,
  })

  const jsonPayload = {
    taskId,
    mode,
    cmd: ledger.verifiedCmd,
    skippedReason: reasonKind,
    ...(isDocFastPath ? { fastPathKind: reasonKind } : {}),
    inner: isOuterDocFastPath ? false : sbVerify.inner,
    ok: true,
    exitCode: EXIT.OK,
    verifiedHead: currentHead,
    riskTier: policy.riskTier,
    docStatic: docStaticRes,
  }
  if (opts.json) {
    process.stdout.write(`${JSON.stringify(withNextSteps(jsonPayload, nextSteps, { repoRoot: roots.mainRoot }), null, 2)}\n`)
  } else {
    const summaryLine = isOuterDocFastPath
      ? `verify (${mode}): 外环纯文档低风险改动已通过 edit-gate 与静态文档检查（outer-low-risk-doc, inner=false），绑定 HEAD=${currentHead ?? 'unborn'}\n`
      : (isInnerDocFastPath
          ? `verify (${mode}): 沙箱纯文档低风险改动已通过静态文档检查（inner=true），绑定 HEAD=${currentHead ?? 'unborn'}\n`
          : `verify (${mode}): AGENTS.md Dev Profile 显式配置 \`${profileKey}: none\`，已放行并绑定 HEAD=${currentHead ?? 'unborn'}\n`)
    process.stdout.write(summaryLine)
    printNextStep(nextSteps, { repoRoot: roots.mainRoot })
  }
  return { exitCode: EXIT.OK }
}
