/**
 * visual-brief.mjs —— 仓外 Single-Truth 实时投影 Living Visual Brief 引擎。
 *
 * 存储、sidecar 规范化、原型暂存与过期清理已拆入 `visual-brief-store.mjs`，
 * 本文件专注实时投影、真实每步导览目标解析、`?from=` 父子简报互链与 3-dot PR diff 接入。
 */

import { existsSync, mkdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

import { collectRepoVisualEvidenceSync } from './architecture-map.mjs'
import { parseCritiqueRounds, readPlanCritiqueEntrySync } from './critique-rounds.mjs'
import { computePrDiffContext } from './diff-materiality.mjs'
import { parseDocFrontmatter } from './doc-frontmatter.mjs'
import { buildSliceGraph, evaluateSliceGraph } from './doc-slice-graph.mjs'
import { EXIT } from './exit-codes.mjs'
import { FEATURE_MAP_REL, readFeatureMapStatus } from './feature-map.mjs'
import { computeFeatureMapFingerprint } from './feature-map-graph.mjs'
import { gitRun, posixPath, readTextSafe, writeAtomic } from './git.mjs'
import { TERMINAL_TASK_STATUSES, listTaskLedgers } from './ledger.mjs'
import { analyzePendingDecisions } from './pending-decisions.mjs'
import { indexPlanDocs, isPlanDocApproved } from './plan-index.mjs'
import { readSessionState, setTopicBriefKey } from './session-state.mjs'
import { computeChildSlicesWithWaves, extractPlanDocProjection, selectRelevantPlanDocs } from './visual-brief-doc-extract.mjs'
import {
  ALLOWED_PROTOTYPE_SCHEMES, BRIEF_SCHEMA_VERSION, MAX_PROTOTYPE_FILE_BYTES, SAFE_BRIEF_KEY_RE, SHOW_USER_MILESTONES,
  buildBriefNavLinks, buildBriefSummaryObject, buildRenderablePrototypes, computeBriefFingerprint, deriveMasterPrdBriefKey,
  emitShowUserNotice, formatClickableFileUri, formatShowUserNotice, getVisualBriefSummary, hasSubstantiveBriefContent,
  isValidBriefKey, listBriefSidecars, moveBriefFiles, normAddedFeaturesList, normalizeSidecar, normFeatureChangesMap,
  normRemovedFeaturesList, pruneStaleBriefs, readBriefSidecar, removePrototypeAttachment, resolveBriefPaths,
  resolveBriefsDir, resolveBriefTargetKey, resolveConfirmedState, resolveEffectiveWorkRoot, resolveSliceBriefKey,
  sanitizeBriefKey, stagePrototypeAttachment, stripHomedirLeaks, uniqClean, withBriefLockSync, writeBriefSidecar,
} from './visual-brief-store.mjs'
import { buildVisualModel } from './visual-layout.mjs'
import { renderVisualHtml } from './visual-render.mjs'

export {
  ALLOWED_PROTOTYPE_SCHEMES, BRIEF_SCHEMA_VERSION, MAX_PROTOTYPE_FILE_BYTES, SAFE_BRIEF_KEY_RE, SHOW_USER_MILESTONES,
  buildBriefSummaryObject, computeBriefFingerprint, deriveMasterPrdBriefKey, emitShowUserNotice,
  formatClickableFileUri, formatShowUserNotice, getVisualBriefSummary, isValidBriefKey, listBriefSidecars,
  normalizeSidecar, pruneStaleBriefs, readBriefSidecar, removePrototypeAttachment, resolveBriefPaths,
  resolveBriefsDir, resolveBriefTargetKey, resolveConfirmedState, resolveEffectiveWorkRoot, resolveSliceBriefKey,
  sanitizeBriefKey, stagePrototypeAttachment,
}

/** 融合主文档生命周期（spec > prd > todo）、多切片总控进度、账本状态与人类 confirmedState，消除误标草稿或提前标已完成。 */
export function resolveBriefVerdictMeta({ relevantDocs = [], ledger = null, confirmedState = 'draft', briefKind = '', childSlices = [] } = {}) {
  if (confirmedState === 'stale') return { status: '待重审', tone: 'warn' }
  const docs = Array.isArray(relevantDocs) ? relevantDocs : []
  const prdDoc = docs.find((d) => d?.kind === 'prd') || null
  const slices = Array.isArray(childSlices) ? childSlices : []
  const isMultiSpecPrd = Boolean(prdDoc && (prdDoc.data?.multi_spec === true || String(prdDoc.data?.multi_spec).toLowerCase() === 'true'))
  if (briefKind === 'master-prd' || isMultiSpecPrd) {
    const prdSt = String(prdDoc?.status ?? prdDoc?.data?.status ?? '').trim().toLowerCase()
    const prdTerminal = Boolean(prdDoc && (prdDoc.archived || ['implemented', 'done', 'merged'].includes(prdSt)))
    if (slices.length > 0) {
      const stOf = (s) => String(s?.status ?? '').trim().toLowerCase()
      const isDone = (s) => Boolean(s?.done) || ['implemented', 'done', 'merged', 'cleaned'].includes(stOf(s))
      const isRunning = (s) => !isDone(s) && ['implementing', 'started', 'verified', 'finalized', 'in_review', 'submitted', 'local-ready', 'awaiting-upstream-merge', 'active'].includes(stOf(s))
      const doneCnt = slices.filter(isDone).length
      if (doneCnt === slices.length) return prdTerminal ? { status: '已完成', tone: 'pass' } : { status: '实施中', tone: 'pass' }
      if (doneCnt > 0 || slices.some(isRunning)) return { status: '实施中', tone: 'pass' }
      if (slices.every((s) => stOf(s) === 'approved') || prdSt === 'approved' || (prdDoc && isPlanDocApproved(prdDoc))) return { status: '已批准', tone: 'pass' }
      return confirmedState === 'confirmed' ? { status: '已确认', tone: 'pass' } : { status: '草稿', tone: 'warn' }
    }
    if (prdTerminal) return { status: '已完成', tone: 'pass' }
    if (prdSt === 'approved' || (prdDoc && isPlanDocApproved(prdDoc))) return { status: '已批准', tone: 'pass' }
    if (prdSt === 'active') return { status: '实施中', tone: 'pass' }
    return confirmedState === 'confirmed' ? { status: '已确认', tone: 'pass' } : { status: '草稿', tone: 'warn' }
  }
  const primary = docs.find((d) => d?.kind === 'spec') || prdDoc || docs.find((d) => d?.kind === 'todo') || docs[0] || null
  const docSt = String(primary?.status ?? primary?.data?.status ?? '').trim().toLowerCase()
  const ledSt = String(ledger?.status ?? '').trim().toLowerCase()
  if (['implemented', 'done', 'merged'].includes(docSt) || ['merged', 'cleaned'].includes(ledSt)) {
    return { status: '已完成', tone: 'pass' }
  }
  if (['in_review', 'submitted', 'local-ready'].includes(docSt) || ['in_review', 'submitted', 'local-ready', 'awaiting-upstream-merge'].includes(ledSt)) {
    return { status: '审查中', tone: 'pass' }
  }
  if (['implementing', 'started', 'verified', 'finalized'].includes(docSt) || ['implementing', 'started', 'verified', 'finalized'].includes(ledSt)) {
    return { status: '实施中', tone: 'pass' }
  }
  if (docSt === 'approved' || (primary && isPlanDocApproved(primary))) {
    return { status: '已批准', tone: 'pass' }
  }
  if (confirmedState === 'confirmed') return { status: '已确认', tone: 'pass' }
  return { status: '草稿', tone: 'warn' }
}

function loadFeatureMapWithPrecedence(mainRoot, workRoot) {
  const effWork = workRoot ? resolve(workRoot) : null
  const effMain = resolve(mainRoot)
  if (effWork && existsSync(join(effWork, FEATURE_MAP_REL))) {
    const st = readFeatureMapStatus(effWork)
    if (st.exists && !st.corrupt && st.raw) return { raw: st.raw, source: 'workRoot', root: effWork }
  }
  if (existsSync(join(effMain, FEATURE_MAP_REL))) {
    const st = readFeatureMapStatus(effMain)
    if (st.exists && !st.corrupt && st.raw) return { raw: st.raw, source: 'mainRoot', root: effMain }
  }
  return { raw: { version: 2, domains: [], features: [], flows: [] }, source: 'none', root: effWork || effMain }
}

/** 为每一步导览按语义/ID/文件名匹配真实目标节点与所属视图，根治旧版全部硬绑 `modifiedFeatureIds[0]` 缺陷。 */
export function resolveWalkthroughTarget({ text = '', stepIdx = 0, candidateIds = [], featureList = [], preferredId = '' }) {
  if (preferredId && featureList.some((f) => f.id === preferredId)) return preferredId
  const haystack = String(text || '').toLowerCase()
  const rankedFeatures = [
    ...featureList.filter((f) => candidateIds.includes(f.id)),
    ...featureList.filter((f) => !candidateIds.includes(f.id)),
  ]
  for (const f of rankedFeatures) {
    const fid = String(f.id || '').toLowerCase()
    const title = String(f.title || f.name || '').toLowerCase()
    if (fid && haystack.includes(fid)) return f.id
    if (title && title.length >= 2 && haystack.includes(title)) return f.id
    const paths = [...(f.entrypoints || []), ...(f.modules || [])]
    if (paths.some((p) => p && haystack.includes(String(p).toLowerCase()))) return f.id
  }
  if (candidateIds.length > 0) return candidateIds[stepIdx % candidateIds.length]
  if (featureList.length > 0) return featureList[stepIdx % featureList.length].id
  return ''
}

function buildPerStepWalkthrough({ norm, mergedDecisions, mergedOpen, livePendingDecisions, childSlices, modifiedFeatureIds, featureList, featureChanges = {} }) {
  const fc = featureChanges && typeof featureChanges === 'object' ? featureChanges : {}
  const fcIds = Object.keys(fc).filter((id) => ['added', 'modified', 'removed'].includes(fc[id]?.state))
  const candidates = uniqClean([
    ...modifiedFeatureIds,
    ...(norm.addedFeatures || []).map((a) => a.id),
    ...(norm.removedFeatures || []).map((r) => r.id),
    ...fcIds,
  ])
  const allFeat = [
    ...featureList,
    ...(norm.addedFeatures || []).map((a) => ({ id: a.id, title: a.title, domain: a.domain, description: a.summary || '' })),
  ]
  const featMap = new Map(allFeat.map((f) => [f.id, f]))
  const addedMap = new Map((norm.addedFeatures || []).map((a) => [a.id, a]))
  const removedMap = new Map((norm.removedFeatures || []).map((r) => [r.id, r]))
  const seenDetails = new Set()
  const pushStep = (arr, step) => {
    const key = `${step.preferredId || ''}::${String(step.detail || '').trim().slice(0, 72)}`
    if (!step.detail || seenDetails.has(key)) return
    seenDetails.add(key)
    arr.push(step)
  }
  const rawSteps = []
  for (const detail of norm.goals) pushStep(rawSteps, { title: '目标', detail, tab: 'architecture', kind: 'goal' })
  for (const detail of norm.flowDeltas) pushStep(rawSteps, { title: '流程变化', detail, tab: 'workflow', kind: 'flow-delta' })
  let modSteps = 0
  for (const fid of candidates) {
    if (modSteps >= 8) break
    const cd = fc[fid] || {}
    const st = cd.state || (addedMap.has(fid) ? 'added' : (removedMap.has(fid) ? 'removed' : 'modified'))
    const feat = featMap.get(fid)
    const label = feat?.title || feat?.name || fid
    const verb = st === 'added' ? '新增模块' : (st === 'removed' ? '移除模块' : '变更模块')
    const detail = String(
      cd.after || (Array.isArray(cd.noteItems) && cd.noteItems[0]) || cd.note || cd.reason
      || addedMap.get(fid)?.summary || removedMap.get(fid)?.reason || feat?.description || feat?.summary || `${label}（${fid}）`,
    ).trim()
    pushStep(rawSteps, { title: `${verb}：${label}`, detail, tab: 'architecture', kind: 'module', preferredId: fid })
    modSteps += 1
  }
  for (const detail of mergedDecisions) pushStep(rawSteps, { title: '已拍板决策', detail, tab: 'architecture', kind: 'decision' })
  for (const sl of childSlices) pushStep(rawSteps, { title: `切片：${sl.key}`, detail: `${sl.rel}（${sl.status}）`, tab: 'architecture', kind: 'slice', preferredId: sl.key })
  for (const detail of mergedOpen) pushStep(rawSteps, { title: '待确认问题', detail, tab: 'brief', kind: 'open' })
  for (const pd of livePendingDecisions) pushStep(rawSteps, { title: `待拍板（${pd.file}）`, detail: pd.text, tab: 'architecture', kind: 'pending' })
  return rawSteps.map((step, idx) => {
    const tab = step.tab || 'architecture'
    const targetId = tab === 'brief' || tab === 'prototypes'
      ? ''
      : resolveWalkthroughTarget({ text: `${step.title} ${step.detail}`, stepIdx: idx, candidateIds: candidates, featureList: allFeat, preferredId: step.preferredId || '' })
    return { targetId, tab, ...(step.kind ? { kind: step.kind } : {}), title: step.title, detail: step.detail }
  })
}

/** Single-Truth Live Projection：`workRoot` 优先读 `feature-map.json`，聚合 1:N PRD、切片、Worktree、账本、3-dot diff 与 Critique。 */
export function projectVisualBriefViewModel({ mainRoot, workRoot = mainRoot, sidecar, prDiff = null, analysis = null, evidence = null }) {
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
  const mergedDecisions = uniqClean([...(liveTopic?.decisions ?? []), ...norm.decisions])
  const mergedNonGoals = uniqClean([...(liveTopic?.nonGoals ?? []), ...norm.nonGoals])
  const mergedOpen = uniqClean([
    ...((liveTopic?.open ?? []).filter((o) => o && o.status !== 'resolved').map((o) => o.text)),
    ...norm.openQuestions,
  ])
  const topicAnchors = uniqClean([...(liveTopic?.anchors ?? []), ...(prDiff?.materialFiles ?? [])])

  const matchedLedger = ledgers.find((l) => l && (
    (norm.taskId && sanitizeBriefKey(l.taskId) === sanitizeBriefKey(norm.taskId))
    || (l.briefKey && sanitizeBriefKey(l.briefKey) === norm.briefKey)
    || sanitizeBriefKey(l.taskId) === norm.briefKey
  )) ?? null
  const ledgerPrdRel = matchedLedger?.prdFile ? posixPath(matchedLedger.prdFile) : null
  const matchingMasterPrd = allDocs.find((d) =>
    d.kind === 'prd' && (
      (norm.masterPrdRel && posixPath(d.rel) === posixPath(norm.masterPrdRel))
      || (ledgerPrdRel && posixPath(d.rel) === ledgerPrdRel)
      || (norm.kind === 'master-prd' && deriveMasterPrdBriefKey(d.rel) === norm.briefKey)
      || (!norm.parentBriefKey && d.data?.multi_spec === true && deriveMasterPrdBriefKey(d.rel) === norm.briefKey)
      || (norm.parentBriefKey && deriveMasterPrdBriefKey(d.rel) === norm.parentBriefKey)
    )) ?? null

  const masterRel = matchingMasterPrd?.rel ?? norm.masterPrdRel ?? ledgerPrdRel ?? null
  const allSidecars = listBriefSidecars(effMain)
  const childSlices = computeChildSlicesWithWaves({
    sliceGraph, masterRel, masterPrdText: matchingMasterPrd?.text || '',
    resolveBriefKey: (s) => resolveSliceBriefKey(effMain, s, allSidecars),
  })

  const ownDocs = selectRelevantPlanDocs({ allDocs, norm, masterRel, effWork })
  const effectiveIsMasterPrd = norm.kind === 'master-prd'
    || (!norm.parentBriefKey && Boolean(matchingMasterPrd && (matchingMasterPrd.data?.multi_spec === true || matchedLedger?.planBootstrap)) && !ownDocs.some((d) => d.kind === 'spec'))
  const effectiveKind = effectiveIsMasterPrd ? 'master-prd' : norm.kind
  const relevantDocs = effectiveIsMasterPrd && norm.kind !== 'master-prd'
    ? selectRelevantPlanDocs({ allDocs, norm: { ...norm, kind: 'master-prd' }, masterRel, effWork })
    : ownDocs
  const docProj = extractPlanDocProjection({
    relevantDocs,
    featureMap,
    manualFeatureChanges: norm.featureChanges,
    prDiff,
  })

  const mergedGoals = uniqClean([...norm.goals, ...docProj.goals])
  const allMergedDecisions = uniqClean([...mergedDecisions, ...docProj.decisions])
  const allMergedNonGoals = uniqClean([...mergedNonGoals, ...docProj.nonGoals])
  const allTopicAnchors = uniqClean([...topicAnchors, ...docProj.scopeFiles])

  const livePendingDecisions = []
  const liveCritiqueRounds = []
  for (const d of relevantDocs) {
    for (const u of analyzePendingDecisions(d.text).unresolved ?? []) {
      livePendingDecisions.push({ file: d.rel, line: u.line, text: u.text })
    }
    const { entry } = readPlanCritiqueEntrySync({
      repoRoot: d.root || effWork, mainRoot: effMain, taskId: d.taskId ?? norm.taskId ?? null, fmData: d.data, relDoc: d.rel,
    })
    const rounds = parseCritiqueRounds(d.data, d.text, entry)
    if (rounds.length > 0) {
      const last = rounds[rounds.length - 1]
      const roundNum = Math.max(rounds.length, Number(last.round) || 0)
      liveCritiqueRounds.push({
        file: d.rel,
        rounds: rounds.length,
        lastRound: roundNum,
        lastVerdict: last.verdict ?? 'unknown',
        approved: isPlanDocApproved(d),
      })
    }
  }

  const activeWorktrees = ledgers
    .filter((l) => l && !TERMINAL_TASK_STATUSES.has(String(l.status ?? '').toLowerCase()) && l.worktreePath)
    .map((l) => ({ taskId: l.taskId, status: l.status, branch: l.branch ?? null, worktreePath: l.worktreePath }))

  const briefFingerprint = computeBriefFingerprint(norm)
  const confirmedState = resolveConfirmedState(norm, briefFingerprint)
  const featureList = Array.isArray(featureMap?.features) ? featureMap.features : []
  const domainAffected = norm.affectedDomains.length > 0 ? featureList.filter((f) => norm.affectedDomains.includes(f?.domain)).map((f) => f.id) : []
  const modifiedFeatureIds = uniqClean([...norm.affectedFeatures, ...domainAffected, ...docProj.autoModifiedFeatureIds])
  const verdictMeta = resolveBriefVerdictMeta({
    relevantDocs,
    ledger: matchedLedger,
    confirmedState,
    briefKind: effectiveKind,
    childSlices: effectiveIsMasterPrd ? childSlices : [],
  })
  const verdictStatus = verdictMeta.status
  const verdictTone = verdictMeta.tone

  const latestCritique = liveCritiqueRounds.length > 0
    ? liveCritiqueRounds.reduce((best, cur) => ((cur.lastRound || 0) >= (best.lastRound || 0) ? cur : best), liveCritiqueRounds[0])
    : null
  const critiqueStatusText = latestCritique
    ? (latestCritique.lastVerdict === 'passed'
        ? `内审 R${latestCritique.lastRound} 通过`
        : (latestCritique.lastVerdict === 'rejected' ? `内审 R${latestCritique.lastRound} 待返工` : `内审 R${latestCritique.lastRound}`))
    : '未内审'

  const verdictSummary = norm.verdict || (confirmedState === 'stale'
    ? '简报在确认后发生变更，请复核更新并重新确认。'
    : (norm.kind === 'master-prd'
        ? `${norm.title} — ${allMergedDecisions.length} 项已拍板，${mergedOpen.length + livePendingDecisions.length} 项待确认，${childSlices.length} 个切片。`
        : `${norm.title} — 验收项 ${docProj.criteria.length} 条 · 涉及 ${docProj.scopeFiles.length} 文件 · ${critiqueStatusText}。`))

  const walkthrough = buildPerStepWalkthrough({
    norm: { ...norm, goals: mergedGoals },
    mergedDecisions: allMergedDecisions,
    mergedOpen,
    livePendingDecisions,
    childSlices: norm.kind === 'master-prd' ? childSlices : [],
    modifiedFeatureIds,
    featureList,
    featureChanges: docProj.mergedFeatureChanges,
  })

  const { parentBriefHref, childBriefLinks, siblingBriefLinks } = buildBriefNavLinks({ norm, childSlices, masterRel })

  const masterPrdInfo = matchingMasterPrd ? { rel: matchingMasterPrd.rel, status: matchingMasterPrd.status, approved: isPlanDocApproved(matchingMasterPrd) } : null
  const evBundle = collectRepoVisualEvidenceSync({
    workRoot: effWork,
    cacheRoot: effMain,
    featureMap: featureMapSource !== 'none' ? featureMap : null,
    analysis,
    evidence,
  })
  const resolvedAnalysis = evBundle.analysis
  const resolvedEvidence = evBundle.evidence
  const treeRepoName = String(featureMap?.repoName || featureMap?.project || basename(effMain || effWork)).trim() || '项目仓库'

  const visualModel = buildVisualModel({
    featureMap,
    analysis: resolvedAnalysis,
    evidence: resolvedEvidence,
    diffOverlay: {
      modified: modifiedFeatureIds,
      impacted: prDiff?.impactedFeatures ?? [],
      changedFiles: allTopicAnchors,
      addedNodes: norm.addedFeatures,
      removed: norm.removedFeatures,
      featureChanges: docProj.mergedFeatureChanges,
    },
    mode: 'visual-brief',
    title: `${norm.title} — 实时规划简报`,
    briefSpec: {
      repoName: treeRepoName,
      treeRepoName,
      briefTitle: norm.title,
      title: `${norm.title} — 实时规划简报`,
      verdict: { status: verdictStatus, tone: verdictTone, summary: verdictSummary },
      scopeChips: [
        `简报:${norm.briefKey}`, `类型:${norm.kind}`, `状态:${verdictStatus}`, `拓扑:${featureMapSource}`,
        ...(norm.parentBriefKey ? [`父简报:${norm.parentBriefKey}`] : []),
        ...(norm.kind === 'master-prd' && childSlices.length > 0 ? [`切片:${childSlices.filter((s) => s.done).length}/${childSlices.length}`] : []),
        ...(norm.kind !== 'master-prd' && docProj.criteria.length > 0 ? [`验收项:${docProj.criteria.length}`] : []),
        ...(docProj.scopeFiles.length > 0 ? [`文件:${docProj.scopeFiles.length}`] : []),
        ...(norm.prototypes.length > 0 ? [`原型:${norm.prototypes.length}`] : []),
      ],
      metrics: [
        { label: '状态', value: verdictStatus },
        { label: '受影响模块', value: String(modifiedFeatureIds.length + norm.addedFeatures.length + norm.removedFeatures.length) },
        { label: '已拍板', value: String(allMergedDecisions.length) },
        { label: '待确认', value: String(mergedOpen.length + livePendingDecisions.length) },
        norm.kind === 'master-prd'
          ? { label: '切片进度', value: `${childSlices.filter((s) => s.done).length}/${childSlices.length}` }
          : { label: '验收清单', value: `${docProj.criteria.filter((c) => c.checked).length}/${docProj.criteria.length}` },
        { label: '方案原型', value: String(norm.prototypes.length) },
      ],
      walkthrough: walkthrough.length > 0 ? walkthrough : undefined,
      prototypes: buildRenderablePrototypes(effMain, norm.briefKey, norm.prototypes),
      briefData: {
        kind: norm.kind,
        confirmedState,
        verdict: verdictSummary,
        specSummaryLine: docProj.specSummaryLine || '',
        goals: mergedGoals,
        nonGoals: allMergedNonGoals,
        flowDeltas: norm.flowDeltas,
        masterPrd: masterPrdInfo,
        parentBriefHref,
        childBriefLinks,
        siblingBriefLinks,
        childSlices: norm.kind === 'master-prd' ? childSlices : [],
        activeWorktrees,
        mergedDecisions: allMergedDecisions,
        mergedOpen,
        pendingDecisions: livePendingDecisions,
        critiqueRounds: liveCritiqueRounds,
        critiqueStatusText: latestCritique ? critiqueStatusText : '',
        criteria: docProj.criteria,
        scopeFiles: docProj.scopeFiles,
        prDiff,
      },
    },
  })
  visualModel.analysis = resolvedAnalysis || null
  if (visualModel.briefData) {
    const groups = { added: [], modified: [], removed: [], impacted: [] }
    for (const n of visualModel.tree.nodes) {
      if (groups[n.diffState]) groups[n.diffState].push({ id: n.id, title: n.title, domain: n.domain, domainTitle: n.domainTitle, diffState: n.diffState, changeDetail: n.changeDetail, impactReasons: n.impactReasons || [], summary: n.description || '' })
    }
    visualModel.briefData.changeGroups = groups
  }

  return {
    sidecar: norm, briefFingerprint, confirmedState, featureMapSource, featureMapSha256,
    liveProjection: {
      masterPrd: masterPrdInfo,
      parentBriefHref,
      childBriefLinks,
      siblingBriefLinks,
      childSlices, sliceGraphOk: sliceEval.ok, sliceGraphErrors: sliceEval.errors.length,
      activeWorktrees, pendingDecisions: livePendingDecisions, critiqueRounds: liveCritiqueRounds,
      mergedDecisions: allMergedDecisions, mergedNonGoals: allMergedNonGoals, mergedOpen,
      criteria: docProj.criteria, scopeFiles: docProj.scopeFiles,
    },
    visualModel,
  }
}

export function renderVisualBrief({ mainRoot, workRoot = mainRoot, sidecar, prDiff = null, analysis = null, evidence = null, lockHeld = false }) {
  const effMain = resolve(String(mainRoot || process.cwd()))
  const projected = projectVisualBriefViewModel({ mainRoot: effMain, workRoot, sidecar, prDiff, analysis, evidence })
  const rendered = renderVisualHtml({ visualModel: projected.visualModel, featureMapSha256: projected.featureMapSha256, mode: 'visual-brief' })
  const cleanHtml = stripHomedirLeaks(rendered.html)
  const paths = resolveBriefPaths(effMain, projected.sidecar.briefKey)
  withBriefLockSync(effMain, projected.sidecar.briefKey, () => {
    mkdirSync(paths.dir, { recursive: true })
    writeAtomic(paths.htmlPath, cleanHtml)
  }, { alreadyHeld: lockHeld })
  return { ...projected, htmlPath: paths.htmlPath, htmlUri: formatClickableFileUri(paths.htmlPath), jsonPath: paths.jsonPath, bytes: Buffer.byteLength(cleanHtml, 'utf8') }
}

export function upsertVisualBrief(mainRoot, {
  workRoot = mainRoot, briefKey, kind, parentBriefKey, prDiffBase, prDiff = null, title, topicId, taskId, masterPrdRel,
  verdict, goals, nonGoals, affectedDomains, affectedFeatures, featureChanges, addedFeatures, removedFeatures,
  affectedFlows, flowDeltas,
  decisions, openQuestions, prototypesToAdd = [], removePrototypeIds = [], selectPrototypeId = null, sourceSkill = '', prototypeNote = '', confirm = false,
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
          new Error(`PROTOTYPE_ID_NOT_FOUND: 未找到原型 "${selectPrototypeId}"（可用：${next.prototypes.map((p) => p.id).join(', ') || '无'}）`),
          { code: 'PROTOTYPE_ID_NOT_FOUND', exitCode: EXIT.USAGE },
        )
      }
      next.prototypes = next.prototypes.map((p) => ({ ...p, selected: p.id === hit.id }))
    }

    const fp = computeBriefFingerprint(next)
    if (confirm) { next.confirmedAt = now; next.confirmedFingerprint = fp }
    writeBriefSidecar(effMain, key, next, { lockHeld: true })
    if (next.topicId) { try { setTopicBriefKey(effMain, next.topicId, key) } catch { /* non-fatal */ } }

    const rendered = renderVisualBrief({ mainRoot: effMain, workRoot, sidecar: next, prDiff, lockHeld: true })
    return {
      ok: true, briefKey: key, sidecar: next,
      summary: buildBriefSummaryObject(effMain, next, rendered),
      liveProjection: rendered.liveProjection, bytes: rendered.bytes,
      htmlPath: rendered.htmlPath, htmlUri: rendered.htmlUri, jsonPath: rendered.jsonPath,
    }
  })
}

function persistAndMoveBrief({ mainRoot, workRoot, fromKey, targetKey, sidecar, moveFromSource }) {
  if (moveFromSource) moveBriefFiles({ mainRoot, fromKey, targetKey })
  writeBriefSidecar(mainRoot, targetKey, sidecar)
  const rendered = renderVisualBrief({ mainRoot, workRoot, sidecar })
  return {
    migrated: Boolean(moveFromSource && fromKey && fromKey !== targetKey),
    fromKey: moveFromSource ? fromKey : null,
    briefKey: targetKey,
    kind: sidecar.kind,
    parentBriefKey: sidecar.parentBriefKey ?? null,
    summary: buildBriefSummaryObject(mainRoot, sidecar, rendered),
  }
}

/** 1:N 与多 Worktree 归属迁移（standalone -> taskId；master-prd -> prd-slug；child slice 派生 parentBriefKey 且绝不覆写父 PRD Brief）。 */
export function migrateVisualBriefOnInit({
  mainRoot, workRoot = mainRoot, topicId = null, existingBriefKey = null, taskId = null, slug = null,
  kind = 'spec', multiSpec = false, prdRel = null, relatedPrdRel = null, title = '',
} = {}) {
  const effMain = resolve(String(mainRoot || process.cwd()))
  const sourceKey = existingBriefKey ? sanitizeBriefKey(existingBriefKey) : (topicId ? sanitizeBriefKey(topicId) : null)
  const sourceSidecar = sourceKey ? readBriefSidecar(effMain, sourceKey) : null
  const isMasterPrd = kind === 'prd' && Boolean(multiSpec) && Boolean(prdRel)
  const isChildSlice = !isMasterPrd && Boolean(relatedPrdRel)
  const now = new Date().toISOString()

  if (isMasterPrd) {
    const targetKey = deriveMasterPrdBriefKey(prdRel)
    if (!targetKey || (!sourceSidecar && !topicId)) return null
    const merged = normalizeSidecar({
      ...(sourceSidecar ?? {}), briefKey: targetKey, kind: 'master-prd',
      title: title || sourceSidecar?.title || targetKey,
      topicId: topicId ?? sourceSidecar?.topicId ?? null,
      masterPrdRel: posixPath(prdRel), updatedAt: now,
    }, targetKey)
    return persistAndMoveBrief({ mainRoot: effMain, workRoot, fromKey: sourceKey, targetKey, sidecar: merged, moveFromSource: Boolean(sourceSidecar) })
  }

  if (isChildSlice) {
    const parentBriefKey = deriveMasterPrdBriefKey(relatedPrdRel)
    let targetKey = sanitizeBriefKey(taskId || slug || 'slice')
    if (parentBriefKey && targetKey === parentBriefKey) targetKey = sanitizeBriefKey(`${targetKey}-slice`)
    const canMigrateTopic = Boolean(sourceSidecar && sourceSidecar.kind === 'topic' && sourceKey !== parentBriefKey && sourceKey !== targetKey)
    const base = canMigrateTopic ? sourceSidecar : readBriefSidecar(effMain, targetKey)
    const childSidecar = normalizeSidecar({
      ...(base ?? {}), briefKey: targetKey, kind: 'task',
      ...(parentBriefKey ? { parentBriefKey } : {}),
      title: title || base?.title || targetKey, taskId: taskId || slug || targetKey,
      masterPrdRel: posixPath(relatedPrdRel), updatedAt: now,
    }, targetKey)
    const res = persistAndMoveBrief({ mainRoot: effMain, workRoot, fromKey: sourceKey, targetKey, sidecar: childSidecar, moveFromSource: canMigrateTopic })
    if (parentBriefKey) {
      const parentSidecar = readBriefSidecar(effMain, parentBriefKey)
      if (parentSidecar) { try { renderVisualBrief({ mainRoot: effMain, workRoot, sidecar: parentSidecar }) } catch { /* non-fatal */ } }
    }
    return res
  }

  if (!sourceSidecar) return null
  const targetKey = sanitizeBriefKey(taskId || slug || sourceKey)
  const merged = normalizeSidecar({
    ...sourceSidecar, briefKey: targetKey, kind: 'task',
    title: title || sourceSidecar.title || targetKey, taskId: taskId || slug || targetKey, updatedAt: now,
  }, targetKey)
  return persistAndMoveBrief({ mainRoot: effMain, workRoot, fromKey: sourceKey, targetKey, sidecar: merged, moveFromSource: true })
}

function refreshParentMasterPrdBrief(effMain, effWork, sidecar) {
  const parentKey = sidecar?.parentBriefKey || (sidecar?.masterPrdRel ? deriveMasterPrdBriefKey(sidecar.masterPrdRel) : null)
  if (!parentKey || parentKey === sidecar?.briefKey) return null
  const parentSc = readBriefSidecar(effMain, parentKey)
  if (!parentSc) return null
  try {
    const rendered = renderVisualBrief({ mainRoot: effMain, workRoot: effWork, sidecar: parentSc })
    return buildBriefSummaryObject(effMain, parentSc, rendered)
  } catch { return null }
}

/** 根据文档变更（clarify / critique-pass / critique-reject / approve）刷新关联 Brief；复用 5 级 key 解析与 workRoot 穿透。 */
export function refreshVisualBriefForDoc({ mainRoot, workRoot = mainRoot, file = null, taskId = null, ledger = null, prDiff = null, addedDecision = '' } = {}) {
  const effMain = resolve(String(mainRoot || process.cwd()))
  const effWork = resolveEffectiveWorkRoot({ mainRoot: effMain, workRoot, ledger })
  const targetKey = resolveBriefTargetKey({ mainRoot: effMain, workRoot: effWork, taskId, file, ledger })
  if (!targetKey) return null
  let res
  if (addedDecision) {
    res = upsertVisualBrief(effMain, { workRoot: effWork, briefKey: targetKey, decisions: [addedDecision], prDiff })
  } else {
    const sidecar = readBriefSidecar(effMain, targetKey)
    if (!sidecar) return null
    const rendered = renderVisualBrief({ mainRoot: effMain, workRoot: effWork, sidecar, prDiff })
    res = { ok: true, briefKey: targetKey, sidecar, summary: buildBriefSummaryObject(effMain, sidecar, rendered) }
  }
  refreshParentMasterPrdBrief(effMain, effWork, res.sidecar || readBriefSidecar(effMain, targetKey))
  return res
}

/** 仅在 `doc-locate --topic` / `repo-map --topic` 显式传入 `--topic` 时刷新仓外 Brief（零仓内写入）。 */
export function refreshVisualBriefForTopic({ mainRoot, workRoot = mainRoot, topicId, anchors = [] } = {}) {
  const cleanTopic = String(topicId ?? '').trim()
  if (!cleanTopic) return null
  const effMain = resolve(String(mainRoot || process.cwd()))
  const effWork = resolve(String(workRoot || effMain))
  const key = sanitizeBriefKey(cleanTopic)
  const existing = readBriefSidecar(effMain, key)
  const { raw: fm } = loadFeatureMapWithPrecedence(effMain, effWork)
  const anchorSet = new Set(uniqClean(anchors).map((a) => posixPath(a)))
  const hitFeatures = (Array.isArray(fm?.features) ? fm.features : [])
    .filter((f) => [...(f?.entrypoints ?? []), ...(f?.modules ?? []), ...(f?.tests ?? [])].some((p) => anchorSet.has(posixPath(p))))
    .map((f) => f.id)
  return upsertVisualBrief(effMain, {
    workRoot: effWork, briefKey: existing?.briefKey ?? key, kind: existing?.kind ?? 'topic',
    topicId: cleanTopic, title: existing?.title ?? cleanTopic, affectedFeatures: hitFeatures,
  })
}

/** 单源 Living Visual Brief 同步内核：自动穿透 workRoot、计算 3-dot prDiff、联动父 PRD Brief 并生成 `[SHOW USER]` 提醒。 */
export async function syncVisualBrief({
  mainRoot, workRoot = mainRoot, stage = 'sync', file = null, taskId = null, briefKey = null, ledger = null,
  caseType = null, addedDecision = '', createIfMissing = false, includePrDiff = null, prDiffBase = null,
  showUser = null, title = '', kind = null, topicId = null, masterPrdRel = null,
  verdict = undefined, goals = undefined, affectedFeatures = undefined, nonGoals = undefined,
  decisions = undefined, openQuestions = undefined,
} = {}) {
  try {
    const effMain = resolve(String(mainRoot || process.cwd()))
    const effWork = resolveEffectiveWorkRoot({ mainRoot: effMain, workRoot, ledger })
    let targetKey = resolveBriefTargetKey({ mainRoot: effMain, workRoot: effWork, briefKey, taskId, file, ledger, masterPrdRel })
    if (!targetKey && !createIfMissing) {
      return { ok: true, skipped: true, reason: 'brief-not-found', briefKey: null, summary: null, showUserNotice: null }
    }
    if (!targetKey) {
      const fileSlug = file
        ? basename(posixPath(String(file)), '.md').replace(/^\d{6,8}-/, '').replace(/^issue\d+-/i, '').replace(/-(?:prd|spec|todo)$/i, '')
        : null
      targetKey = sanitizeBriefKey(briefKey || taskId || topicId || fileSlug || (masterPrdRel ? deriveMasterPrdBriefKey(masterPrdRel) : null) || basename(effWork))
    }

    const existing = readBriefSidecar(effMain, targetKey)
    const shouldDiff = includePrDiff === true || (includePrDiff !== false && (stage === 'verify' || stage === 'submit'))
    let prDiff = null
    if (shouldDiff) {
      const baseRef = prDiffBase || existing?.prDiffBase || ledger?.baseBranch || 'main'
      try {
        prDiff = await computePrDiffContext(effWork, { baseRef })
        if (prDiff && !prDiff.degraded) {
          const lg = await gitRun(effWork, ['log', '--format=%s', '-n', '5', `${baseRef}..HEAD`])
          if (lg.ok && lg.stdout.trim()) prDiff.commitSubjects = lg.stdout.trim().split(/\r?\n/).filter(Boolean)
        }
      } catch { prDiff = null }
    }

    let docExtracted = null, docTitle = ''
    if (file && (!existing || createIfMissing)) {
      const rawDoc = readTextSafe(resolve(effWork, file)) ?? readTextSafe(resolve(effMain, file)) ?? ''
      if (rawDoc) {
        const fm = parseDocFrontmatter(rawDoc)
        docTitle = typeof fm?.data?.title === 'string' ? fm.data.title.trim() : ''
        const docKind = String(fm?.data?.kind ?? '').trim().toLowerCase()
          || (posixPath(file).includes('/prd/') ? 'prd' : (posixPath(file).includes('/specs/') ? 'spec' : 'todo'))
        const fmSt = readFeatureMapStatus(effWork)
        const fmData = fmSt.exists && !fmSt.corrupt && fmSt.raw ? fmSt.raw : (readFeatureMapStatus(effMain).raw ?? { features: [] })
        docExtracted = extractPlanDocProjection({ relevantDocs: [{ rel: posixPath(file), kind: docKind, text: rawDoc, data: fm?.data ?? {} }], featureMap: fmData, prDiff })
      }
    }

    const effTitle = title || existing?.title || docTitle || targetKey
    const effGoals = [...(Array.isArray(goals) ? goals : (goals ? [goals] : [])), ...(docExtracted?.goals ?? []), ...(docExtracted?.specSummaryLine ? [docExtracted.specSummaryLine] : [])].map((x) => String(x ?? '').trim()).filter(Boolean)
    const effAffectedFeatures = [...(Array.isArray(affectedFeatures) ? affectedFeatures : []), ...(docExtracted?.autoModifiedFeatureIds ?? [])].filter(Boolean)
    const effNonGoals = [...(Array.isArray(nonGoals) ? nonGoals : []), ...(docExtracted?.nonGoals ?? [])].filter(Boolean)
    const mergedDecisions = [...(Array.isArray(decisions) ? decisions : []), ...(addedDecision ? [addedDecision] : []), ...(docExtracted?.decisions ?? [])].filter(Boolean)
    const effOpenQuestions = Array.isArray(openQuestions) ? openQuestions.filter(Boolean) : []
    const effFeatureChanges = docExtracted?.mergedFeatureChanges && Object.keys(docExtracted.mergedFeatureChanges).length > 0 ? docExtracted.mergedFeatureChanges : undefined

    if (!existing) {
      const candidateSidecar = normalizeSidecar({
        briefKey: targetKey, kind: kind || (taskId ? 'task' : (topicId ? 'topic' : 'task')), title: effTitle,
        goals: effGoals, affectedFeatures: effAffectedFeatures, nonGoals: effNonGoals, decisions: mergedDecisions, openQuestions: effOpenQuestions,
      }, targetKey)
      if (!hasSubstantiveBriefContent(candidateSidecar)) {
        return { ok: true, skipped: true, reason: 'empty-brief-shell', briefKey: targetKey, summary: null, showUserNotice: null }
      }
    }

    let rendered, sidecar
    if (!existing || mergedDecisions.length > 0 || createIfMissing || verdict !== undefined || effGoals.length > 0 || effAffectedFeatures.length > 0 || effNonGoals.length > 0 || effOpenQuestions.length > 0) {
      const up = upsertVisualBrief(effMain, {
        workRoot: effWork, briefKey: targetKey, kind: kind || existing?.kind || (taskId ? 'task' : (topicId ? 'topic' : 'task')),
        taskId: taskId || existing?.taskId || ledger?.taskId || undefined, topicId: topicId || existing?.topicId || undefined,
        masterPrdRel: masterPrdRel || existing?.masterPrdRel || ledger?.prdFile || undefined, title: effTitle, verdict,
        goals: effGoals.length > 0 ? effGoals : undefined, affectedFeatures: effAffectedFeatures.length > 0 ? effAffectedFeatures : undefined,
        featureChanges: effFeatureChanges, nonGoals: effNonGoals.length > 0 ? effNonGoals : undefined,
        decisions: mergedDecisions, openQuestions: effOpenQuestions.length > 0 ? effOpenQuestions : undefined, prDiff,
      })
      sidecar = up.sidecar; rendered = up
    } else {
      sidecar = existing
      rendered = renderVisualBrief({ mainRoot: effMain, workRoot: effWork, sidecar, prDiff })
    }

    const summary = rendered.summary || buildBriefSummaryObject(effMain, sidecar, rendered)
    const parentBrief = refreshParentMasterPrdBrief(effMain, effWork, sidecar)
    const isStartMilestone = stage === 'start' && Number(caseType ?? ledger?.caseType ?? 0) >= 3
    const hasSubstantiveDiff = Boolean(prDiff && !prDiff.degraded && Array.isArray(prDiff.materialFiles) && prDiff.materialFiles.length > 0)
    const shouldNotice = (hasSubstantiveBriefContent(sidecar) || hasSubstantiveDiff)
      && (showUser === true || (showUser !== false && (SHOW_USER_MILESTONES.includes(stage) || isStartMilestone)))
    const showUserNotice = shouldNotice ? formatShowUserNotice({ stage, brief: summary, title: sidecar?.title }) : null
    return { ok: true, stage, briefKey: targetKey, workRoot: effWork, summary, prDiff, parentBrief, showUserNotice }
  } catch (err) {
    return { ok: false, degraded: true, stage, error: err instanceof Error ? err.message : String(err), summary: null, showUserNotice: null }
  }
}
