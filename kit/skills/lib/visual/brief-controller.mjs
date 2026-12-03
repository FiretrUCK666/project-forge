/**
 * visual/brief-controller.mjs —— 面向 `doc-plan brief` 与 `doc-plan approve` 的单向只读仓外简报门面。
 *
 * 整合围栏免疫文档抽取、Git 机器真相 Diff、`boundDocsFingerprint` 防假 stale、
 * 10 镜头三层证据与 `approve` 自动补渲/确认原子闭环，严守零第三方依赖与零仓内 HTML 写入。
 */

import { existsSync, mkdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

import { parseCritiqueRounds, readPlanCritiqueEntrySync } from '../critique-rounds.mjs'
import { parseDocFilename, parseDocFrontmatter } from '../doc-frontmatter.mjs'
import { buildSliceGraph, evaluateSliceGraph } from '../doc-slice-graph.mjs'
import { EXIT } from '../exit-codes.mjs'
import { FEATURE_MAP_REL, readFeatureMapStatus } from '../feature-map.mjs'
import { computeFeatureMapFingerprint } from '../feature-map-graph.mjs'
import { posixPath, normRel, readTextSafe, writeAtomic } from '../git-core.mjs'
import { TERMINAL_TASK_STATUSES, listTaskLedgers } from '../ledger.mjs'
import { analyzePendingDecisions } from '../pending-decisions.mjs'
import { indexPlanDocs, isPlanDocApproved } from '../plan-index.mjs'
import { readSessionState, setTopicBriefKey } from '../session-state.mjs'
import { analyzeRepoStaticSync } from '../static-analyzer.mjs'
import {
  buildBriefNavLinks,
  computeChildSlicesWithWaves,
  extractPlanDocProjection,
  selectRelevantPlanDocs,
} from './brief-extract.mjs'
import {
  ALLOWED_PROTOTYPE_SCHEMES, BRIEF_SCHEMA_VERSION, MAX_PROTOTYPE_FILE_BYTES, SAFE_BRIEF_KEY_RE,
  buildBriefSummaryObject, buildRenderablePrototypes, computeBoundDocsFingerprint, computeBriefFingerprint,
  deriveMasterPrdBriefKey, emitShowUserNotice, formatClickableFileUri, formatShowUserNotice,
  getVisualBriefSummary, hasSubstantiveBriefContent, isValidBriefKey, listBriefSidecars,
  normAddedFeaturesList, normFeatureChangesMap, normRemovedFeaturesList, normalizeSidecar,
  pruneStaleBriefs, readBriefSidecar, removePrototypeAttachment, resolveBriefPaths, resolveBriefsDir,
  resolveBriefTargetKey, resolveConfirmedState, resolveEffectiveWorkRoot, sanitizeBriefKey,
  stagePrototypeAttachment, uniqClean, withBriefLockSync, writeBriefSidecar,
} from './brief-store.mjs'
import { extractMultiDiagramEvidenceSync } from './evidence.mjs'
import { renderVisualViewModelHtml } from './render.mjs'
import {
  VISUAL_VIEWMODEL_SCHEMA_VERSION, buildVisualViewModel, resolveBriefVerdictMeta, resolveVisualLocale,
} from './viewmodel.mjs'

export {
  ALLOWED_PROTOTYPE_SCHEMES, BRIEF_SCHEMA_VERSION, MAX_PROTOTYPE_FILE_BYTES, SAFE_BRIEF_KEY_RE,
  VISUAL_VIEWMODEL_SCHEMA_VERSION, buildBriefSummaryObject, computeBoundDocsFingerprint,
  computeBriefFingerprint, deriveMasterPrdBriefKey, emitShowUserNotice, formatClickableFileUri,
  formatShowUserNotice, getVisualBriefSummary, hasSubstantiveBriefContent, isValidBriefKey,
  listBriefSidecars, normalizeSidecar, pruneStaleBriefs, readBriefSidecar, removePrototypeAttachment,
  resolveBriefPaths, resolveBriefsDir, resolveBriefTargetKey, resolveBriefVerdictMeta,
  resolveConfirmedState, resolveEffectiveWorkRoot, sanitizeBriefKey, stagePrototypeAttachment,
}

function loadFeatureMapWithPrecedence(mainRoot, workRoot) {
  const effWork = workRoot ? resolve(workRoot) : null
  const effMain = resolve(mainRoot)
  for (const [root, source] of [[effWork, 'workRoot'], [effMain, 'mainRoot']]) {
    if (!root || !existsSync(join(root, FEATURE_MAP_REL))) continue
    const st = readFeatureMapStatus(root)
    if (st.exists && !st.corrupt && st.raw) return { raw: st.raw, source }
  }
  return { raw: { version: 2, domains: [], features: [], flows: [] }, source: 'none' }
}

function resolveMasterContext(allDocs, norm, matchedLedger, effWork) {
  const ledgerPrdRel = matchedLedger?.prdFile ? posixPath(matchedLedger.prdFile) : null
  const ownDocs = selectRelevantPlanDocs({ allDocs, norm, masterRel: norm.masterPrdRel || ledgerPrdRel, effWork })
  const specRelatedPrd = ownDocs.find((d) => d.kind === 'spec' && typeof d.data?.related_prd === 'string')?.data?.related_prd || null
  const specPrdBase = specRelatedPrd ? basename(posixPath(specRelatedPrd)) : null

  const matchingMasterPrd = allDocs.find((d) => d.kind === 'prd' && (
    (norm.masterPrdRel && posixPath(d.rel) === posixPath(norm.masterPrdRel))
    || (ledgerPrdRel && posixPath(d.rel) === ledgerPrdRel)
    || (specPrdBase && basename(posixPath(d.rel)) === specPrdBase)
    || (norm.kind === 'master-prd' && deriveMasterPrdBriefKey(d.rel) === norm.briefKey)
    || (!norm.parentBriefKey && d.data?.multi_spec === true && deriveMasterPrdBriefKey(d.rel) === norm.briefKey)
    || (norm.parentBriefKey && deriveMasterPrdBriefKey(d.rel) === norm.parentBriefKey)
  )) ?? null

  const masterRel = matchingMasterPrd?.rel || norm.masterPrdRel || ledgerPrdRel || null
  const hasOwnSpec = ownDocs.some((d) => d.kind === 'spec')
  const isMasterContext = norm.kind === 'master-prd'
    || (!norm.parentBriefKey && !hasOwnSpec && Boolean(matchingMasterPrd && (matchingMasterPrd.data?.multi_spec === true || matchedLedger?.planBootstrap)))
    || (!hasOwnSpec && ownDocs.some((d) => d.kind === 'prd' && d.data?.multi_spec === true))

  const relevantDocs = isMasterContext && norm.kind !== 'master-prd'
    ? selectRelevantPlanDocs({ allDocs, norm: { ...norm, kind: 'master-prd' }, masterRel, effWork })
    : ownDocs
  return { matchingMasterPrd, masterRel, isMasterContext, relevantDocs }
}

function filterScopedSliceErrors(errors, { masterRel, relevantDocs, childSlices, sliceGraph }) {
  const list = Array.isArray(errors) ? errors : []
  if (list.length === 0) return []
  const hasBinding = Boolean(masterRel || (relevantDocs?.length ?? 0) > 0 || (childSlices?.length ?? 0) > 0)
  if (!hasBinding) return list
  const scopedFiles = new Set()
  const scopedKeys = new Set()
  const normMaster = masterRel ? normRel(masterRel) : null
  const masterBase = normMaster ? basename(normMaster) : null
  if (normMaster) scopedFiles.add(normMaster)
  for (const d of relevantDocs ?? []) {
    if (d?.rel) scopedFiles.add(normRel(d.rel))
    if (d?.taskId) scopedKeys.add(String(d.taskId).trim())
  }
  for (const sl of childSlices ?? []) {
    if (sl?.rel) scopedFiles.add(normRel(sl.rel))
    if (sl?.key) scopedKeys.add(String(sl.key).trim())
  }
  if (normMaster) {
    for (const s of sliceGraph?.slices ?? []) {
      const mRel = s?.masterRel ? normRel(s.masterRel) : ''
      if (!mRel) continue
      if (mRel === normMaster || (masterBase && (mRel === masterBase || mRel.endsWith(`/${masterBase}`)))) {
        if (s.rel) scopedFiles.add(normRel(s.rel))
        if (s.key) scopedKeys.add(String(s.key).trim())
      }
    }
  }
  return list.filter((err) => {
    const errFiles = String(err?.file ?? '').split(/\s*,\s*/).map((p) => normRel(p)).filter(Boolean)
    if (errFiles.some((f) => scopedFiles.has(f))) return true
    if (err?.dep && scopedKeys.has(String(err.dep).trim())) return true
    if (Array.isArray(err?.cycle) && err.cycle.some((k) => scopedKeys.has(String(k).trim()))) return true
    return false
  })
}

/** 单向只读投影仓外 VisualViewModel v2（10 镜头证据 + 机器真相 Diff + `boundDocsFingerprint` + 兄弟切片）。 */
export function projectVisualBriefViewModel({
  mainRoot, workRoot = mainRoot, sidecar, prDiff = null, analysis = null, evidence = null, locale = null,
}) {
  const effMain = resolve(String(mainRoot || process.cwd()))
  const effWork = resolve(String(workRoot || effMain))
  const norm = normalizeSidecar(sidecar, sidecar?.briefKey || 'default')
  const resolvedLocale = resolveVisualLocale(effMain, locale || norm.verdictLocale)
  const { raw: featureMap, source: featureMapSource } = loadFeatureMapWithPrecedence(effMain, effWork)
  const featureMapSha256 = computeFeatureMapFingerprint(featureMap)

  const allDocs = indexPlanDocs({ repoRoot: effWork, mainRoot: effMain, includeArchive: true, includeWorktrees: true, managedOnly: true })
  const sliceGraph = buildSliceGraph(effWork)
  const sliceEval = evaluateSliceGraph(effWork, { graph: sliceGraph, closing: false })
  const ledgers = listTaskLedgers(effMain, { includeTerminal: true, includePendingCleanup: true })
  const session = readSessionState(effMain)

  const liveTopic = norm.topicId && session?.topics?.[norm.topicId] ? session.topics[norm.topicId] : null
  const matchedLedger = ledgers.find((l) => l && (
    (norm.taskId && sanitizeBriefKey(l.taskId) === sanitizeBriefKey(norm.taskId))
    || (l.briefKey && sanitizeBriefKey(l.briefKey) === norm.briefKey)
    || sanitizeBriefKey(l.taskId) === norm.briefKey
  )) ?? null

  const { masterRel, isMasterContext, relevantDocs } = resolveMasterContext(allDocs, norm, matchedLedger, effWork)
  const childSlices = masterRel ? computeChildSlicesWithWaves({ sliceGraph, masterRel }) : []
  const docProj = extractPlanDocProjection({
    repoRoot: effWork,
    baseRef: norm.prDiffBase || null,
    relevantDocs,
    featureMap,
    manualFeatureChanges: norm.featureChanges,
    prDiff,
  })

  const mergedGoals = uniqClean([...norm.goals, ...docProj.goals])
  const mergedDecisions = uniqClean([...(liveTopic?.decisions ?? []), ...norm.decisions, ...docProj.decisions])
  const mergedNonGoals = uniqClean([...(liveTopic?.nonGoals ?? []), ...norm.nonGoals, ...docProj.nonGoals])
  const mergedOpen = uniqClean([
    ...((liveTopic?.open ?? []).filter((o) => o && o.status !== 'resolved').map((o) => o.text)),
    ...norm.openQuestions,
  ])

  const pendingDecisions = []
  const critiqueRounds = []
  for (const d of relevantDocs) {
    for (const u of analyzePendingDecisions(d.text).unresolved ?? []) {
      pendingDecisions.push({ file: d.rel, line: u.line, text: u.text })
    }
    try {
      const { entry } = readPlanCritiqueEntrySync({
        repoRoot: d.root || effWork, mainRoot: effMain, taskId: d.taskId ?? norm.taskId ?? null, fmData: d.data, relDoc: d.rel,
      })
      const rounds = parseCritiqueRounds(d.data, d.text, entry)
      if (rounds.length > 0) {
        const last = rounds[rounds.length - 1]
        critiqueRounds.push({ file: d.rel, rounds: rounds.length, lastRound: Math.max(rounds.length, Number(last.round) || 0), lastVerdict: last.verdict ?? 'unknown', approved: isPlanDocApproved(d) })
      }
    } catch { /* non-fatal critique read */ }
  }

  const activeWorktrees = ledgers
    .filter((l) => l && !TERMINAL_TASK_STATUSES.has(String(l.status ?? '').toLowerCase()) && l.worktreePath)
    .map((l) => ({ taskId: l.taskId, status: l.status, branch: l.branch ?? null, worktreePath: l.worktreePath }))

  const boundDocsFingerprint = computeBoundDocsFingerprint(relevantDocs)
  const briefFingerprint = computeBriefFingerprint(norm, { boundDocsFingerprint })
  const confirmedState = resolveConfirmedState(norm, briefFingerprint, { boundDocsFingerprint })

  const featureList = Array.isArray(featureMap?.features) ? featureMap.features : []
  const domainAffected = norm.affectedDomains.length > 0
    ? featureList.filter((f) => norm.affectedDomains.includes(f?.domain)).map((f) => f.id)
    : []
  const modifiedFeatureIds = uniqClean([...norm.affectedFeatures, ...domainAffected, ...docProj.autoModifiedFeatureIds])

  const verdictMeta = resolveBriefVerdictMeta({
    relevantDocs,
    ledger: matchedLedger,
    confirmedState,
    briefKind: isMasterContext ? 'master-prd' : norm.kind,
    childSlices: isMasterContext ? childSlices : [],
    locale: resolvedLocale,
  })

  let resolvedAnalysis = analysis
  if (!resolvedAnalysis) {
    try { resolvedAnalysis = analyzeRepoStaticSync(effWork, { cacheRoot: effMain }) } catch { resolvedAnalysis = null }
  }
  const resolvedEvidence = evidence ?? extractMultiDiagramEvidenceSync(effWork, {
    mainRoot: effMain,
    analysis: resolvedAnalysis,
    featureMap,
    cacheRoot: effMain,
  })
  const nav = buildBriefNavLinks({ norm, childSlices, isMasterContext })
  const scopedSliceErrors = filterScopedSliceErrors(sliceEval.errors, { masterRel, relevantDocs, childSlices, sliceGraph })

  const viewModel = buildVisualViewModel({
    repoRoot: effWork,
    mainRoot: effMain,
    mode: 'visual-brief',
    locale: resolvedLocale,
    title: `${norm.title} — Visual Brief`,
    featureMap,
    featureMapSha256,
    analysis: resolvedAnalysis,
    evidence: resolvedEvidence,
    diffOverlay: {
      modified: modifiedFeatureIds,
      impacted: prDiff?.impactedFeatures ?? [],
      addedNodes: norm.addedFeatures,
      removed: norm.removedFeatures,
      featureChanges: docProj.mergedFeatureChanges,
    },
    verdict: {
      ...verdictMeta,
      summary: norm.verdict || `${norm.title} — ${verdictMeta.status}`,
    },
    brief: {
      kind: isMasterContext ? 'master-prd' : norm.kind,
      confirmedState,
      summary: norm.verdict || docProj.specSummaryLine || '',
      goals: mergedGoals,
      nonGoals: mergedNonGoals,
      decisions: mergedDecisions,
      structuredDecisions: docProj.structuredDecisions,
      openQuestions: mergedOpen,
      pendingDecisions,
      criteria: docProj.criteria,
      scopeFiles: docProj.scopeFiles,
      fileDiffTruth: docProj.fileDiffTruth,
      flowDeltas: norm.flowDeltas,
      childSlices: isMasterContext ? childSlices : [],
      critiqueRounds,
      activeWorktrees,
      prototypes: buildRenderablePrototypes(effMain, norm.briefKey, norm.prototypes),
      nav,
    },
  })

  return {
    sidecar: norm,
    boundDocsFingerprint,
    briefFingerprint,
    confirmedState,
    featureMapSource,
    featureMapSha256,
    viewModel,
    liveProjection: {
      childSlices,
      sliceGraphOk: scopedSliceErrors.length === 0,
      sliceGraphErrors: scopedSliceErrors.length,
      activeWorktrees,
      pendingDecisions,
      critiqueRounds,
      mergedDecisions,
      mergedNonGoals,
      mergedOpen,
      criteria: docProj.criteria,
      scopeFiles: docProj.scopeFiles,
      fileDiffTruth: docProj.fileDiffTruth,
      siblingBriefLinks: nav.siblingBriefLinks,
      approved: relevantDocs.some((d) => isPlanDocApproved(d)),
    },
  }
}

export function renderVisualBrief({ mainRoot, workRoot = mainRoot, sidecar, prDiff = null, analysis = null, evidence = null, locale = null, lockHeld = false }) {
  const effMain = resolve(String(mainRoot || process.cwd()))
  const projected = projectVisualBriefViewModel({ mainRoot: effMain, workRoot, sidecar, prDiff, analysis, evidence, locale })
  const rendered = renderVisualViewModelHtml(projected.viewModel)
  const paths = resolveBriefPaths(effMain, projected.sidecar.briefKey)
  withBriefLockSync(effMain, projected.sidecar.briefKey, () => {
    mkdirSync(paths.dir, { recursive: true })
    writeAtomic(paths.htmlPath, rendered.html)
  }, { alreadyHeld: lockHeld })
  return {
    ...projected,
    htmlPath: paths.htmlPath,
    htmlUri: formatClickableFileUri(paths.htmlPath),
    jsonPath: paths.jsonPath,
    bytes: rendered.bytes,
  }
}

function resolveDocsFingerprintForSidecar(effMain, effWork, sidecar) {
  const allDocs = indexPlanDocs({ repoRoot: effWork, mainRoot: effMain, includeArchive: true, includeWorktrees: true, managedOnly: true })
  const ledgers = listTaskLedgers(effMain, { includeTerminal: true, includePendingCleanup: true })
  const matchedLedger = ledgers.find((l) => l && (
    (sidecar.taskId && sanitizeBriefKey(l.taskId) === sanitizeBriefKey(sidecar.taskId))
    || sanitizeBriefKey(l.taskId) === sidecar.briefKey
  )) ?? null
  const { relevantDocs } = resolveMasterContext(allDocs, sidecar, matchedLedger, effWork)
  return computeBoundDocsFingerprint(relevantDocs)
}

export function upsertVisualBrief(mainRoot, {
  workRoot = mainRoot, briefKey, kind, parentBriefKey, prDiffBase, prDiff = null, title, topicId, taskId, masterPrdRel,
  verdict, goals, nonGoals, affectedDomains, affectedFeatures, featureChanges, addedFeatures, removedFeatures,
  affectedFlows, flowDeltas, decisions, openQuestions, prototypesToAdd = [], removePrototypeIds = [],
  selectPrototypeId = null, sourceSkill = '', prototypeNote = '', confirm = false, locale = null,
} = {}) {
  const effMain = resolve(String(mainRoot || process.cwd()))
  const effWork = resolve(String(workRoot || effMain))
  const key = sanitizeBriefKey(briefKey || taskId || topicId || (masterPrdRel ? deriveMasterPrdBriefKey(masterPrdRel) : null) || 'default')
  return withBriefLockSync(effMain, key, () => {
    const existing = readBriefSidecar(effMain, key)
    const now = new Date().toISOString()

    const mergedAdded = [...(existing?.addedFeatures ?? [])]
    for (const item of normAddedFeaturesList(addedFeatures)) {
      const idx = mergedAdded.findIndex((x) => x.id === item.id)
      if (idx >= 0) mergedAdded[idx] = item
      else mergedAdded.push(item)
    }
    const mergedRemoved = [...(existing?.removedFeatures ?? [])]
    for (const item of normRemovedFeaturesList(removedFeatures)) {
      const idx = mergedRemoved.findIndex((x) => x.id === item.id)
      if (idx >= 0) mergedRemoved[idx] = item
      else mergedRemoved.push(item)
    }

    const next = normalizeSidecar({
      ...(existing ?? {}),
      briefKey: key,
      kind: kind || existing?.kind || (masterPrdRel && !taskId ? 'master-prd' : (taskId ? 'task' : 'topic')),
      ...(parentBriefKey !== undefined ? { parentBriefKey } : (existing?.parentBriefKey ? { parentBriefKey: existing.parentBriefKey } : {})),
      ...(prDiffBase ? { prDiffBase } : (existing?.prDiffBase ? { prDiffBase: existing.prDiffBase } : {})),
      title: title || existing?.title || key,
      ...(topicId ? { topicId } : (existing?.topicId ? { topicId: existing.topicId } : {})),
      ...(taskId ? { taskId } : (existing?.taskId ? { taskId: existing.taskId } : {})),
      ...(masterPrdRel ? { masterPrdRel } : (existing?.masterPrdRel ? { masterPrdRel: existing.masterPrdRel } : {})),
      verdict: verdict !== undefined && verdict !== null && String(verdict).trim() !== '' ? String(verdict).trim() : (existing?.verdict ?? ''),
      goals: uniqClean(goals ?? [], existing?.goals ?? []),
      nonGoals: uniqClean(nonGoals ?? [], existing?.nonGoals ?? []),
      affectedDomains: uniqClean(affectedDomains ?? [], existing?.affectedDomains ?? []),
      affectedFeatures: uniqClean(affectedFeatures ?? [], existing?.affectedFeatures ?? []),
      featureChanges: { ...(existing?.featureChanges ?? {}), ...normFeatureChangesMap(featureChanges) },
      addedFeatures: mergedAdded,
      removedFeatures: mergedRemoved,
      affectedFlows: uniqClean(affectedFlows ?? [], existing?.affectedFlows ?? []),
      flowDeltas: uniqClean(flowDeltas ?? [], existing?.flowDeltas ?? []),
      decisions: uniqClean(decisions ?? [], existing?.decisions ?? []),
      openQuestions: uniqClean(openQuestions ?? [], existing?.openQuestions ?? []),
      prototypes: [...(existing?.prototypes ?? [])],
      ...(locale ? { verdictLocale: resolveVisualLocale(effMain, locale) } : (existing?.verdictLocale ? { verdictLocale: existing.verdictLocale } : {})),
      confirmedAt: existing?.confirmedAt ?? null,
      confirmedFingerprint: existing?.confirmedFingerprint ?? null,
      updatedAt: now,
    }, key)

    for (const rawProto of Array.isArray(prototypesToAdd) ? prototypesToAdd : (prototypesToAdd ? [prototypesToAdd] : [])) {
      const staged = stagePrototypeAttachment({
        mainRoot: effMain, workRoot: effWork, briefKey: key, rawSpec: rawProto, sourceSkill, note: prototypeNote, existingCount: next.prototypes.length,
      })
      const idx = next.prototypes.findIndex((p) => p.id === staged.id)
      if (idx >= 0) next.prototypes[idx] = { ...staged, selected: next.prototypes[idx].selected }
      else next.prototypes.push(staged)
    }
    for (const rmId of Array.isArray(removePrototypeIds) ? removePrototypeIds : (removePrototypeIds ? [removePrototypeIds] : [])) {
      const { remaining } = removePrototypeAttachment({ mainRoot: effMain, briefKey: key, sidecar: next, prototypeId: rmId })
      next.prototypes = remaining
    }
    if (selectPrototypeId) {
      const want = sanitizeBriefKey(selectPrototypeId)
      const hit = next.prototypes.find((p) => p.id === want || p.id === selectPrototypeId || p.title.toLowerCase() === String(selectPrototypeId).trim().toLowerCase())
      if (!hit) {
        throw Object.assign(new Error(`PROTOTYPE_ID_NOT_FOUND: 未找到原型 "${selectPrototypeId}"`), { code: 'PROTOTYPE_ID_NOT_FOUND', exitCode: EXIT.USAGE })
      }
      next.prototypes = next.prototypes.map((p) => ({ ...p, selected: p.id === hit.id }))
    }

    const boundDocsFingerprint = resolveDocsFingerprintForSidecar(effMain, effWork, next)
    if (boundDocsFingerprint) next.boundDocsFingerprint = boundDocsFingerprint
    const fp = computeBriefFingerprint(next, { boundDocsFingerprint })
    if (confirm) { next.confirmedAt = now; next.confirmedFingerprint = fp }
    writeBriefSidecar(effMain, key, next, { lockHeld: true })
    if (next.topicId) { try { setTopicBriefKey(effMain, next.topicId, key) } catch { /* non-fatal */ } }

    const rendered = renderVisualBrief({ mainRoot: effMain, workRoot: effWork, sidecar: next, prDiff, locale, lockHeld: true })
    return {
      ok: true,
      briefKey: key,
      sidecar: next,
      summary: buildBriefSummaryObject(effMain, next, rendered),
      viewModel: rendered.viewModel,
      liveProjection: rendered.liveProjection,
      bytes: rendered.bytes,
      htmlPath: rendered.htmlPath,
      htmlUri: rendered.htmlUri,
      jsonPath: rendered.jsonPath,
    }
  })
}

function resolveDocBriefSeed({ mainRoot, workRoot, file, taskId = null }) {
  const effMain = resolve(String(mainRoot || process.cwd()))
  const effWork = resolve(String(workRoot || effMain))
  const abs = file ? resolve(effWork, file) : null
  const raw = (abs && existsSync(abs) ? readTextSafe(abs) : null) ?? (file ? readTextSafe(resolve(effMain, file)) : null) ?? ''
  const fm = parseDocFrontmatter(raw)?.data ?? {}
  const fn = file ? parseDocFilename(file) : null
  const isMasterPrd = String(fm.kind ?? '').toLowerCase() === 'prd' && fm.multi_spec === true
  const existingKey = resolveBriefTargetKey({ mainRoot: effMain, workRoot: effWork, taskId, file })
  const briefKey = existingKey
    || (isMasterPrd ? deriveMasterPrdBriefKey(file) : null)
    || sanitizeBriefKey(taskId || fm.task_id || fn?.slug || (file ? basename(file, '.md') : 'default'))
  const kind = isMasterPrd ? 'master-prd' : 'task'
  const title = String(fm.title || briefKey).trim()
  const resolvedTaskId = isMasterPrd ? null : String(taskId || fm.task_id || fn?.slug || briefKey).trim()
  const masterPrdRel = isMasterPrd ? posixPath(file) : null
  return { effMain, effWork, briefKey, kind, title, resolvedTaskId, masterPrdRel, fm }
}

/** `doc-plan approve` 前置异步 Brief 自动补渲与刷新：确定性指纹（同正文重入一致，不破坏二段 presentationSha）。 */
export function ensureBriefForApprove({ mainRoot, workRoot = mainRoot, file, taskId = null, locale = null } = {}) {
  if (!file) return null
  const seed = resolveDocBriefSeed({ mainRoot, workRoot, file, taskId })
  return withBriefLockSync(seed.effMain, seed.briefKey, () => {
    const existing = readBriefSidecar(seed.effMain, seed.briefKey)
    const paths = resolveBriefPaths(seed.effMain, seed.briefKey)
    const now = new Date().toISOString()
    const next = normalizeSidecar({
      ...(existing ?? {}),
      briefKey: seed.briefKey,
      kind: existing?.kind || seed.kind,
      title: existing?.title || seed.title,
      ...(seed.resolvedTaskId ? { taskId: existing?.taskId || seed.resolvedTaskId } : {}),
      ...(seed.masterPrdRel ? { masterPrdRel: existing?.masterPrdRel || seed.masterPrdRel } : {}),
      confirmedAt: existing?.confirmedAt ?? null,
      confirmedFingerprint: existing?.confirmedFingerprint ?? null,
      updatedAt: existing?.updatedAt || now,
    }, seed.briefKey)

    const boundDocsFingerprint = resolveDocsFingerprintForSidecar(seed.effMain, seed.effWork, next)
    if (boundDocsFingerprint) next.boundDocsFingerprint = boundDocsFingerprint
    const fp = computeBriefFingerprint(next, { boundDocsFingerprint })
    const needsWrite = !existing || !existsSync(paths.htmlPath) || existing.boundDocsFingerprint !== next.boundDocsFingerprint
    let rendered = null
    if (needsWrite) {
      next.updatedAt = now
      writeBriefSidecar(seed.effMain, seed.briefKey, next, { lockHeld: true })
      rendered = renderVisualBrief({ mainRoot: seed.effMain, workRoot: seed.effWork, sidecar: next, locale, lockHeld: true })
    }
    const confirmedState = resolveConfirmedState(next, fp, { boundDocsFingerprint })
    return {
      briefKey: seed.briefKey,
      briefFingerprint: fp,
      boundDocsFingerprint,
      confirmedState,
      htmlPath: paths.htmlPath,
      htmlUri: formatClickableFileUri(paths.htmlPath),
      jsonPath: paths.jsonPath,
      refreshed: needsWrite,
      summary: buildBriefSummaryObject(seed.effMain, next, rendered ?? { briefFingerprint: fp, boundDocsFingerprint, confirmedState }),
    }
  })
}

/** `doc-plan approve` 批准后原子同步 Brief 确认指纹并重渲仓外 HTML。 */
export function confirmBriefForApprove({ mainRoot, workRoot = mainRoot, briefKey = null, file = null, taskId = null, locale = null } = {}) {
  const seed = resolveDocBriefSeed({ mainRoot, workRoot, file, taskId })
  const key = sanitizeBriefKey(briefKey || seed.briefKey)
  return withBriefLockSync(seed.effMain, key, () => {
    const existing = readBriefSidecar(seed.effMain, key)
    if (!existing) return null
    const now = new Date().toISOString()
    const boundDocsFingerprint = resolveDocsFingerprintForSidecar(seed.effMain, seed.effWork, existing)
    const next = normalizeSidecar({
      ...existing,
      ...(boundDocsFingerprint ? { boundDocsFingerprint } : {}),
      updatedAt: now,
    }, key)
    const fp = computeBriefFingerprint(next, { boundDocsFingerprint })
    next.confirmedAt = now
    next.confirmedFingerprint = fp
    writeBriefSidecar(seed.effMain, key, next, { lockHeld: true })
    const rendered = renderVisualBrief({ mainRoot: seed.effMain, workRoot: seed.effWork, sidecar: next, locale, lockHeld: true })
    return buildBriefSummaryObject(seed.effMain, next, rendered)
  })
}
