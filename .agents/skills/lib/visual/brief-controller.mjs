/**
 * visual/brief-controller.mjs —— 面向 `doc-plan brief` 的单向只读仓外简报门面（消费 VisualViewModel v1）。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），零仓内 HTML 写入。
 */

import { existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { buildSliceGraph, evaluateSliceGraph } from '../doc-slice-graph.mjs'
import { EXIT } from '../exit-codes.mjs'
import { FEATURE_MAP_REL, readFeatureMapStatus } from '../feature-map.mjs'
import { computeFeatureMapFingerprint } from '../feature-map-graph.mjs'
import { posixPath, writeAtomic } from '../git.mjs'
import { TERMINAL_TASK_STATUSES, listTaskLedgers } from '../ledger.mjs'
import { analyzePendingDecisions } from '../pending-decisions.mjs'
import { indexPlanDocs, isPlanDocApproved } from '../plan-index.mjs'
import { readSessionState, setTopicBriefKey } from '../session-state.mjs'
import { analyzeRepoStaticSync } from '../static-analyzer.mjs'
import {
  ALLOWED_PROTOTYPE_SCHEMES, BRIEF_SCHEMA_VERSION, MAX_PROTOTYPE_FILE_BYTES, SAFE_BRIEF_KEY_RE,
  buildBriefSummaryObject, buildRenderablePrototypes, computeBriefFingerprint, deriveMasterPrdBriefKey,
  emitShowUserNotice, formatClickableFileUri, formatShowUserNotice, getVisualBriefSummary,
  hasSubstantiveBriefContent, isValidBriefKey, listBriefSidecars, normAddedFeaturesList,
  normFeatureChangesMap, normRemovedFeaturesList, normalizeSidecar, pruneStaleBriefs, readBriefSidecar,
  removePrototypeAttachment, resolveBriefPaths, resolveBriefsDir, resolveBriefTargetKey,
  resolveConfirmedState, resolveEffectiveWorkRoot, sanitizeBriefKey, stagePrototypeAttachment,
  uniqClean, withBriefLockSync, writeBriefSidecar,
} from './brief-store.mjs'
import { renderVisualViewModelHtml } from './render.mjs'
import {
  VISUAL_VIEWMODEL_SCHEMA_VERSION, buildVisualViewModel, extractCompactPlanProjection,
  resolveBriefVerdictMeta,
} from './viewmodel.mjs'

export {
  ALLOWED_PROTOTYPE_SCHEMES, BRIEF_SCHEMA_VERSION, MAX_PROTOTYPE_FILE_BYTES, SAFE_BRIEF_KEY_RE,
  VISUAL_VIEWMODEL_SCHEMA_VERSION, buildBriefSummaryObject, computeBriefFingerprint,
  deriveMasterPrdBriefKey, emitShowUserNotice, formatClickableFileUri, formatShowUserNotice,
  getVisualBriefSummary, hasSubstantiveBriefContent, isValidBriefKey, listBriefSidecars,
  normalizeSidecar, pruneStaleBriefs, readBriefSidecar, removePrototypeAttachment, resolveBriefPaths,
  resolveBriefsDir, resolveBriefTargetKey, resolveBriefVerdictMeta, resolveConfirmedState,
  resolveEffectiveWorkRoot, sanitizeBriefKey, stagePrototypeAttachment,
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

function selectRelevantDocs(allDocs, norm, masterRel) {
  const key = sanitizeBriefKey(norm.taskId || norm.briefKey)
  return allDocs.filter((d) => {
    const rel = posixPath(d.rel)
    if (norm.kind === 'master-prd' && masterRel) {
      return rel === posixPath(masterRel) || posixPath(String(d.data?.related_prd ?? '')).endsWith(posixPath(masterRel).split('/').pop())
    }
    const tid = d.data?.task_id ? sanitizeBriefKey(d.data.task_id) : ''
    return tid === key || rel.toLowerCase().includes(key)
  })
}

/** 单向只读投影仓外 VisualViewModel v1（严格单调生命周期状态 + 2+1 视图）。 */
export function projectVisualBriefViewModel({ mainRoot, workRoot = mainRoot, sidecar, prDiff = null, analysis = null, locale = null }) {
  const effMain = resolve(String(mainRoot || process.cwd()))
  const effWork = resolve(String(workRoot || effMain))
  const norm = normalizeSidecar(sidecar, sidecar?.briefKey || 'default')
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
    || sanitizeBriefKey(l.taskId) === norm.briefKey
  )) ?? null
  const masterRel = norm.masterPrdRel || matchedLedger?.prdFile || null
  const relevantDocs = selectRelevantDocs(allDocs, norm, masterRel)
  const docProj = extractCompactPlanProjection({
    relevantDocs, featureMap, manualFeatureChanges: norm.featureChanges, prDiff,
  })

  const mergedGoals = uniqClean([...norm.goals, ...docProj.goals])
  const mergedDecisions = uniqClean([...(liveTopic?.decisions ?? []), ...norm.decisions, ...docProj.decisions])
  const mergedNonGoals = uniqClean([...(liveTopic?.nonGoals ?? []), ...norm.nonGoals, ...docProj.nonGoals])
  const mergedOpen = uniqClean([
    ...((liveTopic?.open ?? []).filter((o) => o && o.status !== 'resolved').map((o) => o.text)),
    ...norm.openQuestions,
  ])

  const pendingDecisions = []
  for (const d of relevantDocs) {
    for (const u of analyzePendingDecisions(d.text).unresolved ?? []) {
      pendingDecisions.push({ file: d.rel, line: u.line, text: u.text })
    }
  }

  const normMasterRel = masterRel ? posixPath(masterRel).replace(/^\.\//, '') : null
  const masterBase = normMasterRel ? normMasterRel.split('/').pop() : null
  const filteredRaw = (sliceGraph.slices ?? []).filter((s) => {
    if (!normMasterRel) return true
    const mRel = s.masterRel ? posixPath(s.masterRel).replace(/^\.\//, '') : ''
    if (!mRel) return false
    return mRel === normMasterRel || (Boolean(masterBase) && mRel.endsWith(`/${masterBase}`))
  })
  const dedupedByKey = new Map()
  for (const s of filteredRaw) {
    const key = s.key || s.rel
    const prev = dedupedByKey.get(key)
    if (!prev || (prev.kind !== 'spec' && s.kind === 'spec')) dedupedByKey.set(key, s)
  }
  const uniqueSlices = [...dedupedByKey.values()]
  const sliceKeySet = new Set(uniqueSlices.map((s) => s.key).filter(Boolean))
  const waveByKey = new Map()
  const remaining = new Set(sliceKeySet)
  let waveNum = 1
  while (remaining.size > 0) {
    const ready = [...remaining].filter((k) => {
      const deps = dedupedByKey.get(k)?.dependsOn ?? []
      return deps.every((d) => !sliceKeySet.has(d) || waveByKey.has(d))
    })
    if (ready.length === 0) break
    for (const k of ready) { waveByKey.set(k, waveNum); remaining.delete(k) }
    waveNum += 1
  }
  for (const k of remaining) waveByKey.set(k, waveNum)

  const childSlices = uniqueSlices.map((s) => ({
    key: s.key,
    rel: s.rel,
    title: s.title || s.key,
    status: s.status || 'draft',
    done: Boolean(s.archived || ['implemented', 'merged'].includes(String(s.status ?? '').toLowerCase())),
    wave: waveByKey.get(s.key) ?? 1,
    dependsOn: s.dependsOn ?? [],
  }))

  const activeWorktrees = ledgers
    .filter((l) => l && !TERMINAL_TASK_STATUSES.has(String(l.status ?? '').toLowerCase()) && l.worktreePath)
    .map((l) => ({ taskId: l.taskId, status: l.status, branch: l.branch ?? null, worktreePath: l.worktreePath }))

  const briefFingerprint = computeBriefFingerprint(norm)
  const confirmedState = resolveConfirmedState(norm, briefFingerprint)
  const featureList = Array.isArray(featureMap?.features) ? featureMap.features : []
  const domainAffected = norm.affectedDomains.length > 0
    ? featureList.filter((f) => norm.affectedDomains.includes(f?.domain)).map((f) => f.id)
    : []
  const modifiedFeatureIds = uniqClean([...norm.affectedFeatures, ...domainAffected, ...docProj.autoModifiedFeatureIds])

  const isMasterContext = norm.kind === 'master-prd'
    || relevantDocs.some((d) => d.kind === 'prd' && d.data?.multi_spec === true)
  const verdictMeta = resolveBriefVerdictMeta({
    relevantDocs,
    ledger: matchedLedger,
    confirmedState,
    briefKind: isMasterContext ? 'master-prd' : norm.kind,
    childSlices: isMasterContext ? childSlices : [],
    locale: locale || 'zh-CN',
  })

  let resolvedAnalysis = analysis
  if (!resolvedAnalysis) {
    try { resolvedAnalysis = analyzeRepoStaticSync(effWork, { cacheRoot: effMain }) } catch { resolvedAnalysis = null }
  }

  const parentBriefHref = norm.parentBriefKey && isValidBriefKey(norm.parentBriefKey) ? `./${norm.parentBriefKey}.html` : null
  const childBriefLinks = norm.kind === 'master-prd'
    ? childSlices.map((sl) => ({ key: sl.key, href: `./${sanitizeBriefKey(sl.key)}.html?from=${encodeURIComponent(norm.briefKey)}` }))
    : []

  const viewModel = buildVisualViewModel({
    repoRoot: effWork,
    mode: 'visual-brief',
    locale,
    title: `${norm.title} — Visual Brief`,
    featureMap,
    featureMapSha256,
    analysis: resolvedAnalysis,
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
      kind: norm.kind,
      confirmedState,
      summary: norm.verdict || docProj.specSummaryLine || '',
      goals: mergedGoals,
      nonGoals: mergedNonGoals,
      decisions: mergedDecisions,
      openQuestions: mergedOpen,
      pendingDecisions,
      criteria: docProj.criteria,
      scopeFiles: docProj.scopeFiles,
      flowDeltas: norm.flowDeltas,
      childSlices: norm.kind === 'master-prd' ? childSlices : [],
      activeWorktrees,
      prototypes: buildRenderablePrototypes(effMain, norm.briefKey, norm.prototypes),
      nav: { parentBriefHref, childBriefLinks, siblingBriefLinks: [] },
    },
  })

  return {
    sidecar: norm,
    briefFingerprint,
    confirmedState,
    featureMapSource,
    featureMapSha256,
    viewModel,
    liveProjection: {
      childSlices,
      sliceGraphOk: sliceEval.ok,
      sliceGraphErrors: sliceEval.errors.length,
      activeWorktrees,
      pendingDecisions,
      mergedDecisions,
      mergedNonGoals,
      mergedOpen,
      criteria: docProj.criteria,
      scopeFiles: docProj.scopeFiles,
      approved: relevantDocs.some((d) => isPlanDocApproved(d)),
    },
  }
}

export function renderVisualBrief({ mainRoot, workRoot = mainRoot, sidecar, prDiff = null, analysis = null, locale = null, lockHeld = false }) {
  const effMain = resolve(String(mainRoot || process.cwd()))
  const projected = projectVisualBriefViewModel({ mainRoot: effMain, workRoot, sidecar, prDiff, analysis, locale })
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

export function upsertVisualBrief(mainRoot, {
  workRoot = mainRoot, briefKey, kind, parentBriefKey, prDiffBase, prDiff = null, title, topicId, taskId, masterPrdRel,
  verdict, goals, nonGoals, affectedDomains, affectedFeatures, featureChanges, addedFeatures, removedFeatures,
  affectedFlows, flowDeltas, decisions, openQuestions, prototypesToAdd = [], removePrototypeIds = [],
  selectPrototypeId = null, sourceSkill = '', prototypeNote = '', confirm = false, locale = null,
} = {}) {
  const effMain = resolve(String(mainRoot || process.cwd()))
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
      confirmedAt: existing?.confirmedAt ?? null,
      confirmedFingerprint: existing?.confirmedFingerprint ?? null,
      updatedAt: now,
    }, key)

    for (const rawProto of Array.isArray(prototypesToAdd) ? prototypesToAdd : (prototypesToAdd ? [prototypesToAdd] : [])) {
      const staged = stagePrototypeAttachment({
        mainRoot: effMain, workRoot, briefKey: key, rawSpec: rawProto, sourceSkill, note: prototypeNote, existingCount: next.prototypes.length,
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
        throw Object.assign(
          new Error(`PROTOTYPE_ID_NOT_FOUND: 未找到原型 "${selectPrototypeId}"`),
          { code: 'PROTOTYPE_ID_NOT_FOUND', exitCode: EXIT.USAGE },
        )
      }
      next.prototypes = next.prototypes.map((p) => ({ ...p, selected: p.id === hit.id }))
    }

    const fp = computeBriefFingerprint(next)
    if (confirm) { next.confirmedAt = now; next.confirmedFingerprint = fp }
    writeBriefSidecar(effMain, key, next, { lockHeld: true })
    if (next.topicId) { try { setTopicBriefKey(effMain, next.topicId, key) } catch { /* non-fatal */ } }

    const rendered = renderVisualBrief({ mainRoot: effMain, workRoot, sidecar: next, prDiff, locale, lockHeld: true })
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
