/**
 * collab-sync.mjs —— Issue 与 PR/MR 协作面唯一 L3 刷新编排入口。
 *
 * 严格单向依赖（仅 node:* 与同级 kit/skills/lib/，零 L3->L4 导入，保证 SCC = 0），
 * 严守多托管平台抽象（零硬编码平台品牌词），统一收口：
 * - `collectMergedArchivedRenames` / `resolveMasterPrdForSubmit`：归档路径推导与总控 PRD 识别单源；
 * - `patchPrSummaryCriteriaBlock`：围栏感知原地刷新 PR/MR 顶部 `## 变更摘要` 验收状态；
 * - `refreshIssueSurface` / `refreshPrSurface` / `syncCollaborationSurfaces`：全生命周期幂等刷新。
 */

import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { projectCriteriaLifecycleState } from './collab-render.mjs'
import { extractCriteria } from './criteria-lock.mjs'
import { parseDocFrontmatter } from './doc-frontmatter.mjs'
import { posixPath, readTextSafe } from './git.mjs'
import { assertWellFormedMarkdownBody, scanLines, splitSections } from './markdown-scan.mjs'
import { collectMasterIssueCriteriaState } from './master-criteria-sync.mjs'
import { collectPlanSummaryMeta, syncIssueSummaryBody } from './plan-sync.mjs'
import { syncFaultInjectionSelfCheckLine } from './pr-selfcheck.mjs'
import {
  buildLatestReviewStatusSection,
  canRefreshPrBodyByOwnership,
  extractAuthorProseBlock,
  hydratePrTemplateBody,
  mergeRefreshedPrBody,
} from './pr-template-hydrate.mjs'

const SUMMARY_HEADING_MATCHERS = [
  '变更摘要', '改了什么', '变更说明', '改动说明',
  /^(?:summary|description|overview|what(?:\s+changed)?|changes)$/i,
]
const PF_STATE_LINE_RE = /^\s*<!--\s*pf-state:[\s\S]*?-->\s*$/
const PROGRESS_LINE_RE = /^\s*-\s+\*\*验收进度\*\*\s*[:：]/
const NUMBERED_CHECKBOX_RE = /^\s*[-*]\s+\[[ xX]\]\s+(?:\*\*)?C\d+(?:\*\*)?(?:\s*[:：]|\s|$)/i

const STAGE_META_MAP = Object.freeze({
  planning: Object.freeze({ issuePhase: 'init', metaLabel: 'planning', latestPhase: '' }),
  implementing: Object.freeze({ issuePhase: 'implement', metaLabel: 'in-progress', latestPhase: '' }),
  submitted: Object.freeze({ issuePhase: 'submit', metaLabel: 'in-review', latestPhase: 'head-update' }),
  reworked: Object.freeze({ issuePhase: 'submit', metaLabel: 'in-review', latestPhase: 'rework-submit' }),
  changes_requested: Object.freeze({ issuePhase: 'review', metaLabel: 'changes-requested', latestPhase: 'review-changes' }),
  review_passed: Object.freeze({ issuePhase: 'review', metaLabel: 'reviewed', latestPhase: 'review-pass' }),
  merged: Object.freeze({ issuePhase: 'merge', metaLabel: 'merged', latestPhase: 'merged' }),
})

function isSummaryHeading(headingLine) {
  const clean = String(headingLine ?? '')
    .replace(/^##\s+/, '')
    .replace(/^(?:\d+[.)、]\s*|[一二三四五六七八九十]+[、.)]\s*)/, '')
    .replace(/[:：]\s*$/, '')
    .trim()
  const low = clean.toLowerCase()
  return SUMMARY_HEADING_MATCHERS.some((m) => (m instanceof RegExp ? m.test(clean) : m.toLowerCase() === low))
}

/** 收集归档重命名对（`ledger.archivedDocRenames` + 账本字段差异 + `docs/archive/*` 推导），供 submit 与 merge 共用。 */
export function collectMergedArchivedRenames(ledger, terminalFiles = []) {
  const raw = [
    ...(Array.isArray(ledger?.archivedDocRenames) ? ledger.archivedDocRenames : []),
    ...(ledger?.specFile && ledger?.archivedSpecFile && ledger.specFile !== ledger.archivedSpecFile ? [{ from: ledger.specFile, to: ledger.archivedSpecFile }] : []),
    ...(ledger?.todoFile && ledger?.archivedTodoFile && ledger.todoFile !== ledger.archivedTodoFile ? [{ from: ledger.todoFile, to: ledger.archivedTodoFile }] : []),
    ...(ledger?.prdFile && ledger?.archivedPrdFile && ledger.prdFile !== ledger.archivedPrdFile ? [{ from: ledger.prdFile, to: ledger.archivedPrdFile }] : []),
  ]
  for (const p of terminalFiles) {
    const m = /^docs\/archive\/(prd|specs|todo)\/(.+)$/.exec(String(p ?? '').trim())
    if (m) raw.push({ from: `docs/${m[1]}/${m[2]}`, to: p })
  }
  const seen = new Set()
  return raw.filter((it) => {
    if (!it?.from || !it?.to || it.from === it.to) return false
    const k = `${it.from}->${it.to}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/** 识别任务关联的总控 PRD（`multi_spec: true`）与总控 Issue 编号。 */
export function resolveMasterPrdForSubmit(docRoot, mainRoot, ledger) {
  let prdRel = ledger?.archivedPrdFile ?? ledger?.prdFile ?? null
  if (!prdRel) {
    const specRel = ledger?.archivedSpecFile ?? ledger?.specFile ?? null
    if (specRel) {
      const specRaw = readTextSafe(resolve(docRoot, specRel)) ?? readTextSafe(resolve(mainRoot, specRel)) ?? ''
      const relPrd = String(parseDocFrontmatter(specRaw)?.data?.related_prd ?? '').trim()
      if (relPrd && relPrd !== 'null') prdRel = posixPath(join(dirname(specRel), relPrd))
    }
  }
  if (!prdRel) return { prdRel: null, isMaster: false, masterIssueNum: null }
  const prdRaw = readTextSafe(resolve(docRoot, prdRel)) ?? readTextSafe(resolve(mainRoot, prdRel)) ?? ''
  if (!prdRaw) return { prdRel: posixPath(prdRel), isMaster: false, masterIssueNum: null }
  const fm = parseDocFrontmatter(prdRaw)?.data ?? {}
  const issNum = Number(fm.issue)
  return {
    prdRel: posixPath(prdRel),
    isMaster: fm.multi_spec === true,
    masterIssueNum: Number.isInteger(issNum) && issNum > 0 ? issNum : null,
  }
}

function collectMergedSliceCriteria(docRoot, mainRoot, files = []) {
  const byId = new Map()
  for (const rel of files) {
    const raw = (docRoot ? readTextSafe(resolve(docRoot, rel)) : null)
      ?? (mainRoot ? readTextSafe(resolve(mainRoot, rel)) : null)
      ?? ''
    if (!raw) continue
    for (const c of extractCriteria(raw)) {
      const id = String(c.id ?? '').trim().toUpperCase()
      if (!id) continue
      const prev = byId.get(id)
      if (!prev) byId.set(id, { ...c, id, checked: Boolean(c.checked) })
      else if (c.checked && !prev.checked) byId.set(id, { ...prev, checked: true })
    }
  }
  return [...byId.values()]
}

function patchSummarySectionText(secText, projection) {
  const scanned = scanLines(String(secText ?? '').replace(/\r\n/g, '\n'))
  const replacementLines = [`- **验收进度**：${projection.summaryLine}`]
  if (projection.checklistBlock) {
    replacementLines.push('', ...projection.checklistBlock.split('\n'))
  }

  let progressIdx = -1
  for (let i = 1; i < scanned.length; i += 1) {
    if (!scanned[i].inFence && PROGRESS_LINE_RE.test(scanned[i].line)) {
      progressIdx = i
      break
    }
  }

  if (progressIdx >= 0) {
    let endIdx = progressIdx + 1
    let j = endIdx
    while (j < scanned.length && !scanned[j].inFence && scanned[j].line.trim() === '') j += 1
    if (j < scanned.length && !scanned[j].inFence && /^<details>\s*$/i.test(scanned[j].line.trim())) {
      const nextSummary = scanned[j + 1]?.line ?? ''
      if (/<summary>[^<]*验收标准/i.test(nextSummary)) {
        let closeIdx = j + 1
        while (closeIdx < scanned.length && !(!scanned[closeIdx].inFence && /^<\/details>\s*$/i.test(scanned[closeIdx].line.trim()))) {
          closeIdx += 1
        }
        if (closeIdx < scanned.length) endIdx = closeIdx + 1
      }
    } else if (j < scanned.length && !scanned[j].inFence && NUMBERED_CHECKBOX_RE.test(scanned[j].line)) {
      let k = j
      while (k < scanned.length && !scanned[k].inFence && NUMBERED_CHECKBOX_RE.test(scanned[k].line)) k += 1
      endIdx = k
    }
    const before = scanned.slice(0, progressIdx).map((s) => s.raw)
    const after = scanned.slice(endIdx).map((s) => s.raw)
    return [...before, ...replacementLines, ...after].join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()
  }

  const trailingTags = []
  let insertEnd = scanned.length
  while (insertEnd > 1) {
    const item = scanned[insertEnd - 1]
    if (!item.inFence && item.line.trim() === '') { insertEnd -= 1; continue }
    if (!item.inFence && PF_STATE_LINE_RE.test(item.line)) {
      trailingTags.unshift(item.raw.trim())
      insertEnd -= 1
      continue
    }
    break
  }
  const headLines = scanned.slice(0, insertEnd).map((s) => s.raw)
  const out = [...headLines, '', ...replacementLines]
  if (trailingTags.length > 0) out.push('', ...trailingTags)
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()
}

/**
 * 围栏感知局部刷新 PR/MR 正文顶部 `## 变更摘要` 中的验收进度行与复选框块：
 * - 完整保留 `## 变更摘要` 标题、改动要点及全部其他手写与托管章节；
 * - 若 `## 变更摘要` 尚无验收块且 `projection.rows.length > 0` 则在其末尾安全追加。
 */
export function patchPrSummaryCriteriaBlock(existingPrBody = '', projection = null) {
  const normExisting = String(existingPrBody ?? '').replace(/\r\n/g, '\n')
  if (!projection || !Array.isArray(projection.rows) || projection.rows.length === 0) {
    return { body: normExisting, changed: false, skippedReason: 'no-criteria' }
  }
  const { head, sections } = splitSections(normExisting)
  if (sections.length === 0) {
    return { body: normExisting, changed: false, skippedReason: 'no-summary-section' }
  }
  let matched = false
  const nextSections = sections.map((sec) => {
    if (matched || !isSummaryHeading(sec.heading)) return sec.text.trimEnd()
    matched = true
    return patchSummarySectionText(sec.text, projection)
  })
  if (!matched) {
    return { body: normExisting, changed: false, skippedReason: 'no-summary-section' }
  }
  const pieces = [
    ...(head.trim() ? [head.trimEnd()] : []),
    ...nextSections.filter(Boolean),
  ]
  const nextBody = `${pieces.join('\n\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`
  const canonicalExisting = `${normExisting.replace(/\n{3,}/g, '\n\n').trimEnd()}\n`
  if (nextBody === canonicalExisting) {
    return { body: normExisting, changed: false, skippedReason: 'unchanged' }
  }
  return { body: nextBody, changed: true, skippedReason: null }
}

/** 全生命周期幂等刷新关联 Issue 正文（按 1:N 总控 PRD 隔离与常规切片分治）。 */
export async function refreshIssueSurface({
  stage = 'submitted',
  backend,
  targetRepo = null,
  mainRoot,
  implRoot = null,
  workTreeRoot = null,
  ledger = {},
  linkedIssues = [],
  round = 1,
  headSha = '',
  mergeCommit = null,
  criteria = null,
  mustFixList = [],
  projection = null,
  renamedPaths = undefined,
  closeGuardByIssue = null,
  prefetchedIssueBodies = null,
} = {}) {
  const uniqueIssues = [...new Set((linkedIssues ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0))]
  if (ledger?.planBootstrap === true || !backend || uniqueIssues.length === 0) {
    return { ok: true, skipped: true, results: [] }
  }
  const stageMeta = STAGE_META_MAP[stage] ?? STAGE_META_MAP.submitted
  const docRoot = (workTreeRoot && existsSync(workTreeRoot))
    ? workTreeRoot
    : ((implRoot && existsSync(implRoot)) ? implRoot : mainRoot)
  const masterInfo = resolveMasterPrdForSubmit(docRoot, mainRoot, ledger)
  const nonMasterPrd = (!masterInfo.isMaster && (ledger?.archivedPrdFile ?? ledger?.prdFile))
    ? (ledger.archivedPrdFile ?? ledger.prdFile)
    : null
  const sliceFiles = [
    ledger?.archivedSpecFile ?? ledger?.specFile,
    ledger?.archivedTodoFile ?? ledger?.todoFile,
    nonMasterPrd,
  ].filter(Boolean)
  const effRenamedPaths = Array.isArray(renamedPaths)
    ? renamedPaths
    : collectMergedArchivedRenames(ledger, sliceFiles)

  const rawSliceCriteria = Array.isArray(criteria) && criteria.length > 0
    ? criteria
    : (sliceFiles.length > 0 ? collectMergedSliceCriteria(docRoot, mainRoot, sliceFiles) : [])
  const sliceProjection = projection
    ?? (rawSliceCriteria.length > 0
      ? projectCriteriaLifecycleState({ stage, criteria: rawSliceCriteria, mustFixList, round, headSha, mergeCommit })
      : null)
  const reviewStatusLine = sliceProjection?.latestStatusText
    ?? projectCriteriaLifecycleState({ stage, round, headSha, mergeCommit }).latestStatusText

  const issueRemoteTarget = targetRepo ? { providerId: backend?.providerId ?? ledger?.providerId ?? 'github', repoSlug: targetRepo } : null
  const issueDocRef = stage === 'merged' ? (ledger?.baseBranch || 'main') : (ledger?.branch || ledger?.baseBranch || '')
  const results = []
  for (const iss of uniqueIssues) {
    try {
      const prefetchedBody = prefetchedIssueBodies instanceof Map && prefetchedIssueBodies.has(iss)
        ? prefetchedIssueBodies.get(iss)
        : undefined
      const closeGuard = closeGuardByIssue instanceof Map ? closeGuardByIssue.get(iss) : closeGuardByIssue?.[iss]
      const isMasterTarget = Boolean(
        (closeGuard?.shouldClose === false && closeGuard?.masterPrd)
        || (masterInfo.isMaster && masterInfo.prdRel && masterInfo.masterIssueNum === iss),
      )
      if (isMasterTarget) {
        const masterPrdRel = closeGuard?.masterPrd || masterInfo.prdRel
        const includeSelfOnMaster = stage === 'merged'
        const masterCriteria = collectMasterIssueCriteriaState({
          mainRoot,
          implRoot: includeSelfOnMaster ? (implRoot || docRoot) : null,
          masterPrdRel,
          ledger,
          taskId: ledger?.taskId ?? null,
          includeSelf: includeSelfOnMaster,
        })
        const masterProjection = projectCriteriaLifecycleState({
          stage, criteria: masterCriteria, round, headSha, mergeCommit, isMasterPrd: true,
        })
        const summaryMeta = collectPlanSummaryMeta({
          repoRoot: includeSelfOnMaster ? docRoot : mainRoot,
          mainRoot,
          ledger,
          files: [masterPrdRel],
          onlyFiles: true,
          projection: masterProjection,
          phase: stageMeta.issuePhase,
          round,
          metaLabel: (stage === 'merged' && closeGuard?.shouldClose) ? 'merged' : 'planning',
          targetIssueNumber: iss,
          remoteTarget: issueRemoteTarget,
          docRef: issueDocRef,
        })
        const updated = await syncIssueSummaryBody(backend, {
          repo: targetRepo,
          number: iss,
          summaryBlock: summaryMeta.summaryBlock,
          renamedPaths: includeSelfOnMaster ? effRenamedPaths : [],
          criteria: summaryMeta.critList,
          projection: masterProjection,
          markAllCriteriaDone: false,
          preserveChecked: !includeSelfOnMaster,
          prefetchedBody,
        })
        results.push({ issue: iss, kind: 'master', ok: updated !== false, updated: updated === true })
      } else {
        if (sliceFiles.length === 0 && effRenamedPaths.length === 0 && !sliceProjection && stage !== 'merged') {
          results.push({ issue: iss, kind: 'slice', ok: true, skipped: true })
          continue
        }
        const summaryMeta = (sliceFiles.length > 0 || sliceProjection)
          ? collectPlanSummaryMeta({
              repoRoot: docRoot,
              mainRoot,
              ledger,
              files: sliceFiles,
              onlyFiles: true,
              ...(sliceProjection ? { projection: sliceProjection } : {}),
              reviewStatusLine,
              phase: stageMeta.issuePhase,
              round,
              metaLabel: stageMeta.metaLabel,
              targetIssueNumber: iss,
              remoteTarget: issueRemoteTarget,
              docRef: issueDocRef,
            })
          : null
        const markAllDone = stage === 'merged' && (
          summaryMeta ? (summaryMeta.critList.length > 0 && summaryMeta.critList.every((c) => c.checked)) : true
        )
        const updated = await syncIssueSummaryBody(backend, {
          repo: targetRepo,
          number: iss,
          summaryBlock: summaryMeta?.summaryBlock ?? null,
          renamedPaths: effRenamedPaths,
          criteria: summaryMeta?.critList ?? [],
          projection: sliceProjection,
          markAllCriteriaDone: markAllDone,
          preserveChecked: false,
          prefetchedBody,
        })
        results.push({ issue: iss, kind: 'slice', ok: updated !== false, updated: updated === true })
      }
    } catch (err) {
      results.push({ issue: iss, ok: false, error: err instanceof Error ? err.message : String(err) })
    }
  }
  return { ok: results.every((r) => r.ok !== false), results }
}

/** 全生命周期幂等刷新己方 PR/MR 正文（归属守卫 + 顶部 `## 变更摘要` + 底部 `## 最新审查与实证状态` 同源同步）。 */
function syncMergedPrDocLinks(existingBody, ledger) {
  const branch = String(ledger?.branch ?? '').trim()
  const baseBranch = String(ledger?.baseBranch ?? 'main').trim() || 'main'
  if (!branch || branch === baseBranch) return { body: existingBody, changed: false }
  const { head, sections } = splitSections(String(existingBody ?? ''))
  if (sections.length === 0) return { body: existingBody, changed: false }
  const encBranch = branch.split('/').map(encodeURIComponent).join('/')
  const encBase = baseBranch.split('/').map(encodeURIComponent).join('/')
  const escBranch = encBranch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const blobLinkRe = new RegExp(`(\\[\\\`[^\\\`\\n]+\\\`\\]\\(https?:\\/\\/[^\\s)]+\\/(?:-\\/blob|blob|src\\/branch)\\/)${escBranch}(\\/[^\\s)]+\\))`, 'g')
  let changed = false
  const nextSections = sections.map((sec) => {
    const title = sec.heading.replace(/^##\s+/, '').trim()
    if (!/^(?:关联\s*Issue\s*与文档|实现依据|related\s+issues?\s*(?:&|and)\s*docs?)$/i.test(title)) return sec.text
    return scanLines(sec.text).map((info) => (info.inFence ? info.raw : info.raw.replace(blobLinkRe, (_m, pre, tail) => { changed = true; return `${pre}${encBase}${tail}` }))).join('\n')
  })
  if (!changed) return { body: existingBody, changed: false }
  return { body: [head.trimEnd(), ...nextSections.map((s) => s.trimEnd())].filter(Boolean).join('\n\n'), changed: true }
}

export async function refreshPrSurface({
  stage = 'submitted',
  backend,
  targetRepo = null,
  prNumber = null,
  implRoot = null,
  workTreeRoot = null,
  mainRoot = null,
  taskId = '',
  ledger = {},
  policy = null,
  evidence = null,
  currentLogin = null,
  reviewerDisplay = '',
  submitDisplay = '',
  round = 1,
  verdict = null,
  headSha = '',
  mergeCommit = null,
  summary = '',
  reworkSummary = '',
  authorNote = '',
  verifiedCmd = '',
  visualFilesChanged = [],
  visualVerifiedOnHead = false,
  changedFiles = [],
  artifacts = [],
  visual = null,
  criteria = null,
  mustFixList = [],
  projection = null,
  fullPrHydrate = false,
  remoteTarget = null,
  issueContext = null,
} = {}) {
  if (!backend || !prNumber || typeof backend.getPr !== 'function' || typeof backend.updatePrBody !== 'function') {
    return { ok: false, skipped: true, reason: 'backend-unsupported' }
  }
  const preOwner = canRefreshPrBodyByOwnership({ ledger, currentLogin, targetRepo })
  if (!preOwner.allowed) return { ok: true, skipped: true, reason: preOwner.reason }

  const stageMeta = STAGE_META_MAP[stage] ?? STAGE_META_MAP.submitted
  const docRoot = (workTreeRoot && existsSync(workTreeRoot))
    ? workTreeRoot
    : ((implRoot && existsSync(implRoot)) ? implRoot : mainRoot)

  let effProjection = projection
  if (!effProjection) {
    const rawCriteria = Array.isArray(criteria) && criteria.length > 0
      ? criteria
      : (() => {
          const files = [
            ledger?.archivedSpecFile ?? ledger?.specFile,
            ledger?.archivedTodoFile ?? ledger?.todoFile,
            ledger?.archivedPrdFile ?? ledger?.prdFile,
          ].filter(Boolean)
          return files.length > 0 && (docRoot || mainRoot) ? collectMergedSliceCriteria(docRoot, mainRoot, files) : []
        })()
    if (rawCriteria.length > 0) {
      effProjection = projectCriteriaLifecycleState({ stage, criteria: rawCriteria, mustFixList, round, headSha, mergeCommit })
    }
  }

  try {
    const curPr = await Promise.resolve(backend.getPr(targetRepo, prNumber))
    if (!curPr?.ok) {
      return { ok: false, skipped: true, reason: curPr?.reason ?? curPr?.error ?? 'get-pr-failed' }
    }
    const owner = canRefreshPrBodyByOwnership({ ledger, pr: curPr, currentLogin, targetRepo })
    if (!owner.allowed) return { ok: true, skipped: true, reason: owner.reason }

    const existingBody = String(curPr.body ?? '')
    let nextBody = existingBody
    let changed = false
    let skippedReason = 'unchanged'

    if (fullPrHydrate) {
      const existingProse = extractAuthorProseBlock(existingBody)
      const resolvedAuthorNote = stage === 'reworked'
        ? existingProse
        : (existingProse || authorNote)
      const freshBody = hydratePrTemplateBody({
        repoRoot: docRoot,
        taskId: taskId || ledger?.taskId || '',
        ledger,
        policy,
        evidence,
        actorDisplay: submitDisplay,
        implementerDisplay: submitDisplay,
        visualFilesChanged,
        visualVerifiedOnHead,
        currentHead: headSha,
        changedFiles,
        authorNote: resolvedAuthorNote,
        includeLatestStatus: true,
        latestStatusPhase: stage === 'reworked' ? 'rework-submit' : 'head-update',
        round,
        reworkSummary,
        criteriaStage: stage,
        criteriaProjection: effProjection,
        remoteTarget,
        issueContext: issueContext ?? ledger?.issueContext ?? null,
      })
      const merged = mergeRefreshedPrBody(existingBody, freshBody)
      nextBody = merged.body
      changed = merged.changed
      skippedReason = merged.skippedReason ?? 'unchanged'
    } else {
      const patched = patchPrSummaryCriteriaBlock(existingBody, effProjection)
      let workingBody = patched.body
      let extraChanged = false
      if ((stage === 'review_passed' || stage === 'merged') && ledger?.faultRecord?.restoredAt) {
        const faultSync = syncFaultInjectionSelfCheckLine(workingBody, ledger.faultRecord.restoredAt)
        workingBody = faultSync.body
        if (faultSync.changed) extraChanged = true
      }
      if (stage === 'merged' && ledger?.branch) {
        const docLinkSync = syncMergedPrDocLinks(workingBody, ledger)
        workingBody = docLinkSync.body
        if (docLinkSync.changed) extraChanged = true
      }
      const latestSection = buildLatestReviewStatusSection({
        phase: stageMeta.latestPhase,
        round,
        verdict,
        headSha,
        mergeCommit,
        reviewerDisplay,
        summary,
        reworkSummary,
        verifiedCmd,
        artifacts,
        visual,
      })
      const merged = mergeRefreshedPrBody(workingBody, latestSection)
      nextBody = merged.body
      const normCur = existingBody.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trimEnd()
      const normNext = nextBody.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trimEnd()
      changed = Boolean(patched.changed || extraChanged || merged.changed) && normNext !== normCur
      skippedReason = changed ? null : (merged.skippedReason ?? patched.skippedReason ?? 'unchanged')
      if (changed) assertWellFormedMarkdownBody(nextBody, 'PR 刷新正文', { baselineBody: existingBody })
    }

    if (!changed) {
      return { ok: true, skipped: true, reason: skippedReason ?? 'unchanged' }
    }
    const upd = await Promise.resolve(backend.updatePrBody({
      repo: targetRepo, number: prNumber, body: nextBody, baselineBody: existingBody,
    }))
    if (upd?.skipped || upd?.delegated) {
      return {
        ok: Boolean(upd?.ok), skipped: Boolean(upd?.skipped), delegated: Boolean(upd?.delegated),
        reason: upd?.reason ?? null,
      }
    }
    return {
      ok: Boolean(upd?.ok),
      updated: Boolean(upd?.ok),
      ...(upd?.ok ? {} : { warning: upd?.error ?? upd?.reason ?? 'update-pr-body-failed' }),
    }
  } catch (err) {
    return { ok: false, skipped: true, warning: err instanceof Error ? err.message : String(err) }
  }
}

/** 唯一多端协作面编排入口：同源同步刷新关联 Issue 正文与己方 PR/MR 正文。 */
export async function syncCollaborationSurfaces(opts = {}) {
  const hasIssues = Array.isArray(opts.linkedIssues) && opts.linkedIssues.length > 0
  const hasPr = Boolean(opts.prNumber)
  const issueBodyRefresh = hasIssues ? await refreshIssueSurface(opts) : null
  const prBodyRefresh = hasPr ? await refreshPrSurface(opts) : null
  const ok = (issueBodyRefresh ? issueBodyRefresh.ok !== false : true)
    && (prBodyRefresh ? prBodyRefresh.ok !== false : true)
  return { ok, issueBodyRefresh, prBodyRefresh }
}
