/**
 * flow-lifecycle-finalize.mjs —— `flow.mjs finalize` 成对归档、SPEC 正文状态表同步与 TDD 日期校验。
 *
 * 从 `flow-lifecycle.mjs` 拆出以严守单文件 <= 800 行红线，严格零第三方依赖（仅 Node 18+ 内置模块）。
 */

import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { emitBlockedOutput, printNextStep, resolveTextOrFileOption, withNextSteps } from '../../lib/cli.mjs'
import { emitBlock } from '../../lib/cli-envelope.mjs'
import { FEATURE_MAP_REL } from '../../lib/feature-map.mjs'
import { checkFrozenCriteria } from '../../lib/criteria-lock.mjs'
import { parseDocFrontmatter } from '../../lib/doc-frontmatter.mjs'
import { archiveCompletedDocsGroup, docIsoDate, syncPlanDocBodyMeta } from '../../lib/docs.mjs'
import { EXIT } from '../../lib/exit-codes.mjs'
import {
  detectInProgressGitOp, gitRun, gitStatusPorcelainZ, posixPath, readTextSafe, writeAtomic,
} from '../../lib/git.mjs'
import { readHeadFast, resolveGitDirFast } from '../../lib/git-fast.mjs'
import { resolveTaskContext, updateTaskLedger } from '../../lib/ledger.mjs'
import { parseAgentsProfile, readDecisions } from '../../lib/profile.mjs'
import { resolveFirstVerifyMode } from '../../lib/workflow-helpers.mjs'
import { CODE_EXT_RE, gitDiffRawEntriesAndText, isUiVisualFile } from '../../lib/static-gates.mjs'
import { checkTddSyncParity } from '../../lib/tdd-parity.mjs'
import { isOneWayBoundaryFile, LOW_RISK_TEXT_EXT_RE, resolveEffectiveBaseSha } from '../../lib/workflow-policy.mjs'
import {
  collectFinalizeChangedFiles,
  computeFlowCoupledSync,
  ensureSpecImplNoteReady,
  evaluateFlowMasterPrdGate,
  findStrictDocBySlug,
  findUncheckedLines,
  handleForkFinalize,
  promotePlanningInLedgerOnFinalize,
  validatePlanningReadyForFinalize,
} from './flow-lifecycle-helpers.mjs'
import { checkLifecyclePreconditions, checkTaskSlotBoundaryOrEmit, runLifecycleGovernHook, runLifecycleVisualBriefHook } from './flow-lifecycle-hooks.mjs'
import { guardSandboxPreSubmitOrFinalize } from './flow-sandbox.mjs'

const ARCH_MANIFEST_RE = /(?:^|\/)(?:package\.json|go\.mod|Cargo\.toml|pyproject\.toml|pom\.xml|build\.gradle(?:\.kts)?|tsconfig(?:\.[^/]+)?\.json)$/i

function hasArchitectureImpactFile(changed, repoRoot = null) {
  return changed.some((f) => {
    if (!f) return false
    if (f === FEATURE_MAP_REL) return true
    if (/^docs\/(?:prd|specs|todo|archive)\//.test(f) || LOW_RISK_TEXT_EXT_RE.test(f)) return false
    return CODE_EXT_RE.test(f) || isUiVisualFile(f, { repoRoot }) || isOneWayBoundaryFile(f, { repoRoot }) || ARCH_MANIFEST_RE.test(f)
  })
}

/**
 * 同步 SPEC 正文 `## 文档信息与变更概览` 状态表（当前状态 / 更新日期 / 内审状态 / 关联归档路径），
 * 统一委托给 `docs.mjs` 的单源 `syncPlanDocBodyMeta`。
 */
export function syncSpecBodyStatusTable(specText, {
  status = 'implemented',
  today,
  prdRel = null,
  todoRel = null,
  critiquePassed = false,
} = {}) {
  return syncPlanDocBodyMeta(specText, {}, { status, today, prdRel, todoRel, critiquePassed })
}

function syncSpecStatusTableOnDisk(implRoot, specRel, { today, prdRel, todoRel }) {
  if (!specRel) return false
  const abs = join(implRoot, specRel)
  if (!existsSync(abs)) return false
  const text = readTextSafe(abs)
  if (!text) return false
  const fm = parseDocFrontmatter(text)
  const critiquePassed = Boolean(fm.data?.approved === true || /^passed/i.test(String(fm.data?.plan_critique ?? '')))
  const synced = syncPlanDocBodyMeta(text, fm.data ?? {}, {
    status: String(fm.data?.status ?? 'implemented'),
    today,
    prdRel,
    todoRel,
    critiquePassed,
  })
  if (synced === text) return false
  writeAtomic(abs, synced)
  return true
}

export async function handleFinalize(opts, roots) {
  const ctx = await resolveTaskContext(roots, opts)
  const { taskId, ledger } = ctx
  const implRoot = ledger.worktreePath ? resolve(roots.mainRoot, ledger.worktreePath) : roots.mainRoot
  if (!existsSync(implRoot)) throw new Error(`实施工作区不存在：${implRoot}`)
  const finalizeNote = resolveTextOrFileOption(implRoot, opts)
  const slotOk = checkTaskSlotBoundaryOrEmit(roots.mainRoot, implRoot, ledger, opts)
  if (!slotOk.ok) return { exitCode: slotOk.exitCode }
  const sbGuard = guardSandboxPreSubmitOrFinalize(ledger, { ...opts, repoRoot: roots.mainRoot }, 'finalize')
  if (!sbGuard.ok) return { exitCode: sbGuard.exitCode }

  const preCheck = checkLifecyclePreconditions(ledger, opts)
  if (!preCheck.ok) {
    return emitBlockedOutput({ opts, code: preCheck.code, reason: preCheck.message, exitCode: preCheck.exitCode ?? EXIT.FACT })
  }

  const fastFinHead = readHeadFast(resolveGitDirFast(implRoot), roots.gitDir)?.oid ?? null
  const [stZ, headRes] = await Promise.all([
    gitStatusPorcelainZ(implRoot),
    fastFinHead ? Promise.resolve({ ok: true, stdout: fastFinHead }) : gitRun(implRoot, ['rev-parse', 'HEAD']),
  ])
  const op = await detectInProgressGitOp(implRoot, { statusEntries: stZ.entries })
  if (op.inProgress) throw new Error(`BLOCKED_GIT_CONFLICT_IN_PROGRESS: 工作区正处于 ${op.op} 冲突状态，请先解决冲突后再 finalize`)

  const currentHead = headRes.ok ? headRes.stdout.trim() : null
  const today = docIsoDate()

  // deliveryKind === 'plan-only'（显式 --delivery plan-only）：不提前归档规划文档，100% 校验变更目录净度与逐份审批凭证
  if (ledger.deliveryKind === 'plan-only' && ledger.planOnlyDelivery === true && ledger.planning !== true && ledger.status !== 'planning') {
    const { evaluatePlanOnlyDeliveryDiff } = await import('./flow-start-ergonomics.mjs')
    const baseShaPlan = await resolveEffectiveBaseSha(implRoot, ledger, { gitCommonDir: roots.gitDir })
    const purity = await evaluatePlanOnlyDeliveryDiff({
      repoRoot: implRoot, mainRoot: roots.mainRoot, gitDir: roots.gitDir, taskId, baseSha: baseShaPlan, headSha: currentHead || 'HEAD',
    })
    if (purity.blocked) {
      return emitBlockedOutput({ opts, code: purity.code, reason: purity.reason, exitCode: purity.exitCode ?? EXIT.FACT, extra: purity })
    }
    ledger.finalized = true
    ledger.finalizedHead = currentHead
    ledger.status = 'finalized'
    await updateTaskLedger(roots.mainRoot, taskId, (cur) => ({
      ...cur, finalized: true, finalizedHead: currentHead, status: 'finalized',
    }), { createIfMissing: true, defaults: ledger })
    const nextPlanOnly = [{ skill: 'dev-flow', text: `node ".agents/skills/dev-flow/scripts/flow.mjs" verify --task ${taskId} --mode gate --json` }]
    if (opts.json) process.stdout.write(`${JSON.stringify(withNextSteps({ ok: true, taskId, deliveryKind: 'plan-only', finalized: true, finalizedHead: currentHead, purity }, nextPlanOnly, { repoRoot: roots.mainRoot }), null, 2)}\n`)
    else {
      process.stdout.write(`plan-only finalize 完成（${purity.verifiedPlanDocs} 份受管规划文档净度与审批校验通过，不提前归档）。\n`)
      printNextStep(nextPlanOnly, { repoRoot: roots.mainRoot })
    }
    return { exitCode: EXIT.OK }
  }

  // contributor-fork：若上游仓库并未接入 docs/ 体系，严禁把本地私有 docs/ 混入 PR diff
  if (ledger.role === 'contributor-fork') {
    const forkOut = await handleForkFinalize({ implRoot, roots, ledger, taskId, stZ, currentHead, opts })
    if (forkOut) return forkOut
  }

  const todoRel = ledger.todoFile ?? ledger.archivedTodoFile ?? findStrictDocBySlug(implRoot, 'docs/todo', ledger)
  const specRel = ledger.specFile ?? ledger.archivedSpecFile ?? findStrictDocBySlug(implRoot, 'docs/specs', ledger)
  const prdRel = ledger.prdFile ?? ledger.archivedPrdFile ?? findStrictDocBySlug(implRoot, 'docs/prd', ledger)
  const includeMasterPrd = Boolean(opts['include-master-prd'])
  const prdGate = evaluateFlowMasterPrdGate(implRoot, {
    prdRel, specRel, todoRel, includeMasterPrd, ledger, isVerify: false, taskId,
  })
  if (prdGate.blocked) {
    return emitBlockedOutput({
      opts,
      code: prdGate.code ?? 'BLOCKED_LAST_SLICE_MASTER_PRD_UNCLOSED',
      reason: prdGate.message,
      exitCode: prdGate.exitCode,
      extra: prdGate,
      nextSteps: prdGate.nextStep ? [prdGate.nextStep] : [],
      repoRoot: roots.mainRoot,
    })
  }

  const effectiveBase = await resolveEffectiveBaseSha(implRoot, ledger, { gitCommonDir: roots.gitDir })
  const finDiff = effectiveBase
    ? (currentHead && currentHead === effectiveBase ? { ok: true, entries: [], diffText: '' } : await gitDiffRawEntriesAndText(implRoot, `${effectiveBase}..HEAD`))
    : null
  const finDiffEntries = finDiff?.ok ? finDiff.entries : undefined
  const changed = await collectFinalizeChangedFiles(implRoot, ledger, stZ.entries, roots.gitDir, currentHead, finDiffEntries)

  if (ledger.planBootstrap === true) {
    const codePollution = changed.filter((f) => f && !/^docs\//.test(posixPath(f)))
    if (codePollution.length > 0) {
      return emitBlockedOutput({
        opts,
        code: 'BLOCKED_PLAN_ONLY_CONTAMINATED_DIFF',
        reason: `BLOCKED_PLAN_ONLY_CONTAMINATED_DIFF: 任务 ${taskId} 经 --allow-plan-bootstrap 锁定为 plan-only，严禁携带非文档代码改动（${codePollution.slice(0, 6).join(', ')}）或静默转正 impl；请完成规划审批后另建实施位。`,
        exitCode: EXIT.FACT,
        extra: { taskId, codePollution },
      })
    }
  }

  const planningCheck = validatePlanningReadyForFinalize({ implRoot, mainRoot: roots.mainRoot, ledger, taskId, specRel, todoRel, prdRel, changedFiles: changed })
  if (planningCheck.blocked) {
    if (planningCheck.exitCode === EXIT.HUMAN || planningCheck.reviewPacket) {
      return emitBlock(planningCheck.code || 'BLOCKED_HUMAN_APPROVAL_REQUIRED', {
        opts, reason: planningCheck.message, waiting: true, reviewPacket: planningCheck.reviewPacket ?? null,
        extra: { taskId, reasons: planningCheck.reasons, checked: planningCheck.checked }, repoRoot: roots.mainRoot,
      })
    }
    return emitBlockedOutput({ opts, code: planningCheck.code ?? 'BLOCKED_PLAN_NOT_READY', reason: planningCheck.message, exitCode: planningCheck.exitCode ?? EXIT.FACT, extra: planningCheck })
  }

  const hasBootstrapPrdOrSpec = Boolean(prdRel || specRel || stZ.entries.some((e) => /^docs\/(?:prd|specs)\//.test(posixPath(e.file ?? ''))))
  const isPlanBootstrapDocs = Boolean(
    !planningCheck.shouldPromotePlanning && (
      (ledger.deliveryKind === 'plan-only' && ledger.planBootstrap !== true)
      || (ledger.planBootstrap === true && hasBootstrapPrdOrSpec)
    ),
  )

  if (!isPlanBootstrapDocs) {
    for (const [label, relDoc] of [['TODO', todoRel], ['SPEC', specRel], ['PRD', prdGate.checkPrdInFinalize ? prdRel : null]]) {
      if (!relDoc) continue
      const absDoc = join(implRoot, relDoc)
      if (!existsSync(absDoc)) continue
      const unchecked = findUncheckedLines(readTextSafe(absDoc) ?? '')
      if (unchecked.length > 0) {
        return emitBlockedOutput({
          opts,
          code: `BLOCKED_UNCHECKED_${label}`,
          reason: `${relDoc} 仍有未勾选验收条目：\n${unchecked.map((u) => `  ${u}`).join('\n')}`,
          exitCode: EXIT.ACTION,
          extra: { file: relDoc, unchecked },
        })
      }
    }
  }

  const criteriaDrift = checkFrozenCriteria(ledger, implRoot)
  if (criteriaDrift.blocked) {
    return emitBlockedOutput({ opts, code: 'BLOCKED_CRITERIA_DRIFT', reason: criteriaDrift.message, exitCode: EXIT.ACTION })
  }
  if (!isPlanBootstrapDocs) {
    const specNoteCheck = ensureSpecImplNoteReady(implRoot, specRel, { currentHead, taskId, note: finalizeNote })
    if (!specNoteCheck.ok) {
      return emitBlockedOutput({ opts, code: specNoteCheck.code ?? 'BLOCKED_SPEC_IMPL_NOTE', reason: specNoteCheck.message, exitCode: EXIT.ACTION })
    }
  }

  const parity = await checkTddSyncParity(implRoot, changed, ledger, {
    statusEntries: stZ.entries, diffEntries: finDiffEntries, diffText: finDiff?.diffText,
  })
  const coupledSyncWarnings = computeFlowCoupledSync(implRoot, roots.mainRoot, changed)
  const agentsRoot = existsSync(join(implRoot, 'AGENTS.md')) ? implRoot : roots.mainRoot
  const agentsDecisions = readDecisions(readTextSafe(join(agentsRoot, 'AGENTS.md')) ?? '')
  if (parity.tddSyncWarning && !opts['no-tdd'] && !agentsDecisions.has('no-tdd')) {
    const blockedOut = {
      ok: false,
      blocked: true,
      code: 'BLOCKED_TDD_SYNC',
      taskId,
      coupledSyncWarnings,
      ...parity,
    }
    if (opts.json) process.stdout.write(`${JSON.stringify(blockedOut, null, 2)}\n`)
    process.stderr.write(`BLOCKED_TDD_SYNC: ${parity.tddSyncWarning}\n`)
    return { exitCode: EXIT.ACTION }
  }

  let archivedGroup = { moved: [], byKind: { prd: prdRel, spec: specRel, todo: todoRel }, archivedMasterPrd: null }
  if (isPlanBootstrapDocs) {
    // 规划引导 PR 阶段保留活跃 PRD/SPEC/Todo 在原目录，供后续各切片实施时逐步推进与归档
    if (specRel && existsSync(join(implRoot, specRel))) {
      syncSpecStatusTableOnDisk(implRoot, specRel, { today, prdRel, todoRel })
    }
  } else if (prdRel || specRel || todoRel) {
    const existingSpecOwner = specRel && existsSync(join(implRoot, specRel))
      ? parseDocFrontmatter(readTextSafe(join(implRoot, specRel)) ?? '').data?.owner
      : null
    const existingTodoOwner = todoRel && existsSync(join(implRoot, todoRel))
      ? parseDocFrontmatter(readTextSafe(join(implRoot, todoRel)) ?? '').data?.owner
      : null
    archivedGroup = await archiveCompletedDocsGroup(implRoot, {
      prdFile: prdRel, specFile: specRel, todoFile: todoRel, slugOrPath: specRel ?? todoRel ?? prdRel ?? ledger.slug,
      issue: ledger.linkedIssues?.[0], pr: ledger.prNumber ?? undefined, branch: ledger.branch,
      owner: (existingSpecOwner || existingTodoOwner) ? undefined : (ledger.implementerId ?? undefined),
      doneAt: today,
      includeMasterPrd, ledgerRoot: roots.mainRoot,
    })
    if (archivedGroup.byKind.prd) {
      ledger.prdFile = archivedGroup.byKind.prd
      ledger.archivedPrdFile = archivedGroup.byKind.prd.startsWith('docs/archive/')
        ? archivedGroup.byKind.prd
        : null
    }
    if (archivedGroup.byKind.spec) {
      ledger.specFile = archivedGroup.byKind.spec
      ledger.archivedSpecFile = archivedGroup.byKind.spec
      if (ledger.criteriaFingerprint && archivedGroup.byKind.spec.startsWith('docs/archive/')) {
        ledger.criteriaFrozenFrom = archivedGroup.byKind.spec
      }
    }
    if (archivedGroup.byKind.todo) { ledger.todoFile = archivedGroup.byKind.todo; ledger.archivedTodoFile = archivedGroup.byKind.todo }
    const movedRenames = (Array.isArray(archivedGroup.moved) ? archivedGroup.moved : [])
      .filter((m) => m?.from && m?.to && m.from !== m.to)
      .map((m) => ({ from: posixPath(m.from), to: posixPath(m.to) }))
    if (movedRenames.length > 0) {
      const seen = new Set()
      ledger.archivedDocRenames = [...(Array.isArray(ledger.archivedDocRenames) ? ledger.archivedDocRenames : []), ...movedRenames]
        .filter((it) => {
          if (!it?.from || !it?.to || it.from === it.to) return false
          const k = `${it.from}->${it.to}`
          if (seen.has(k)) return false
          seen.add(k)
          return true
        })
    }
    syncSpecStatusTableOnDisk(implRoot, archivedGroup.byKind.spec ?? specRel, {
      today,
      prdRel: archivedGroup.byKind.prd ?? prdRel,
      todoRel: archivedGroup.byKind.todo ?? todoRel,
    })
    const pathsToStage = [
      ...archivedGroup.moved.flatMap((m) => [m.from, m.to]),
      archivedGroup.byKind.prd,
      archivedGroup.byKind.spec,
      archivedGroup.byKind.todo,
    ].filter(Boolean)
    if (pathsToStage.length > 0 && roots.isGit) {
      await gitRun(implRoot, ['add', '-A', '--', ...new Set(pathsToStage)])
    }
  }

  const governHook = await runLifecycleGovernHook({ stage: 'finalize', mainRoot: roots.mainRoot, implRoot, taskId, ledger, opts })
  if (!governHook.ok) {
    if (opts.json) process.stdout.write(`${JSON.stringify(governHook, null, 2)}\n`)
    process.stderr.write(`${governHook.message}\n`)
    return { exitCode: governHook.exitCode ?? EXIT.FACT }
  }

  if (planningCheck.shouldPromotePlanning) promotePlanningInLedgerOnFinalize(ledger, opts)
  ledger.finalized = true
  ledger.finalizedHead = currentHead
  ledger.status = 'finalized'
  await updateTaskLedger(roots.mainRoot, taskId, (cur) => {
    const mergedRenames = (() => {
      const raw = [
        ...(Array.isArray(cur?.archivedDocRenames) ? cur.archivedDocRenames : []),
        ...(Array.isArray(ledger.archivedDocRenames) ? ledger.archivedDocRenames : []),
      ]
      const seen = new Set()
      return raw.filter((it) => {
        if (!it?.from || !it?.to || it.from === it.to) return false
        const k = `${it.from}->${it.to}`
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
    })()
    const next = {
      ...cur,
      ...(archivedGroup.byKind.prd ? { prdFile: ledger.prdFile, archivedPrdFile: ledger.archivedPrdFile } : {}),
      ...(archivedGroup.byKind.spec ? {
        specFile: ledger.specFile, archivedSpecFile: ledger.archivedSpecFile,
        ...(ledger.criteriaFrozenFrom ? { criteriaFrozenFrom: ledger.criteriaFrozenFrom } : {}),
      } : {}),
      ...(archivedGroup.byKind.todo ? { todoFile: ledger.todoFile, archivedTodoFile: ledger.archivedTodoFile } : {}),
      ...(mergedRenames.length > 0 ? { archivedDocRenames: mergedRenames } : {}),
      finalized: true,
      finalizedHead: currentHead,
      status: 'finalized',
    }
    if (planningCheck.shouldPromotePlanning) promotePlanningInLedgerOnFinalize(next, opts)
    return next
  }, { createIfMissing: true, defaults: ledger })
  const briefHook = await runLifecycleVisualBriefHook({ stage: 'finalize', mainRoot: roots.mainRoot, implRoot, taskId, ledger, opts })

  const out = {
    taskId, finalized: true, finalizedHead: currentHead,
    prdFile: ledger.prdFile, archivedPrdFile: ledger.archivedPrdFile, archivedMasterPrd: archivedGroup.archivedMasterPrd ?? null,
    specFile: ledger.specFile, todoFile: ledger.todoFile,
    archivedDocs: archivedGroup.moved, coupledSyncWarnings, ...(governHook.governSummary ? { governSummary: governHook.governSummary } : {}), ...(governHook.governWarnings?.length ? { governWarnings: governHook.governWarnings } : {}), ...(preCheck.warnings.length ? { lifecycleWarnings: preCheck.warnings } : {}), ...(briefHook.visualBrief ? { visualBrief: briefHook.visualBrief } : {}), ...(briefHook.showUserNotice ? { showUserNotice: briefHook.showUserNotice } : {}), ...parity,
  }
  const wtFlag = ledger.worktreePath ? ` -C "${ledger.worktreePath}"` : ''
  const firstVerifyMode = resolveFirstVerifyMode(parseAgentsProfile(implRoot), ledger)
  const finalizeNext = [
    `1. 若 finalize 移动或更新了文档，先在工作区提交变更：git${wtFlag} add -A && git${wtFlag} commit -m "..."`,
    { skill: 'dev-flow', text: `2. 运行实证门禁锁定 HEAD：node ".agents/skills/dev-flow/scripts/flow.mjs" verify --task ${taskId} --mode ${firstVerifyMode}` },
  ]
  if (opts.json) process.stdout.write(`${JSON.stringify(withNextSteps(out, finalizeNext, { repoRoot: roots.mainRoot }), null, 2)}\n`)
  else {
    process.stdout.write(`finalize 完成：HEAD=${currentHead ?? 'uncommitted'}，Todo=${ledger.todoFile ?? '无'}，SPEC=${ledger.specFile ?? '无'}\n`)
    if (parity.tddSyncWarning) process.stdout.write(`[TDD SYNC REMINDER]: ${parity.tddSyncWarning}\n`)
    for (const w of coupledSyncWarnings) {
      process.stdout.write(`[COUPLED SYNC]: 触及 ${w.touchedTriggers.join(', ')} -> 需检查伴随更新 ${w.expectedCompanions.join(', ')}\n`)
    }
    printNextStep(finalizeNext, { repoRoot: roots.mainRoot })
  }
  if (opts['strict-sync'] && coupledSyncWarnings.length > 0) {
    return emitBlockedOutput({
      opts: { ...opts, json: false },
      code: 'BLOCKED_COUPLED_SYNC',
      reason: `触发 AGENTS.md「改哪看哪」联动同步规则且未更新伴随文件（共 ${coupledSyncWarnings.length} 组）。`,
      exitCode: EXIT.ACTION,
    })
  }
  return { exitCode: EXIT.OK }
}
