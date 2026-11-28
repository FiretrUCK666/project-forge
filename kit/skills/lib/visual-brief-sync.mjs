/**
 * visual-brief-sync.mjs —— 单源 Living Visual Brief 生命周期同步内核与 5 里程碑 [SHOW USER] 提醒格式化器。
 *
 * 严格单向 DAG（零循环依赖、零第三方依赖），收口 doc-plan / dev-flow / verify-tools 全链路刷新逻辑。
 */

import { basename, resolve } from 'node:path'

import { computePrDiffContext } from './diff-materiality.mjs'
import { gitRun, posixPath } from './git.mjs'
import {
  deriveMasterPrdBriefKey,
  formatClickableFileUri,
  readBriefSidecar,
  resolveBriefTargetKey,
  resolveEffectiveWorkRoot,
  sanitizeBriefKey,
} from './visual-brief-store.mjs'
import {
  buildBriefSummaryObject,
  renderVisualBrief,
  upsertVisualBrief,
} from './visual-brief.mjs'

export const SHOW_USER_MILESTONES = Object.freeze([
  'triage',
  'init',
  'slice',
  'clarify',
  'critique-pass',
  'critique-reject',
  'critique-continue',
  'critique-override',
  'approve',
  'verify',
  'submit',
  'render',
])

const MILESTONE_LABELS = Object.freeze({
  triage: '需求分流',
  init: '规划初始化',
  slice: '切片拆解',
  clarify: '澄清确认',
  'critique-pass': '规划内审通过',
  'critique-reject': '规划内审退回',
  'critique-continue': '停损继续规划',
  'critique-override': '人类裁决解锁',
  approve: '规划批准',
  verify: '实证验证',
  submit: '提审就绪',
  render: '常青架构图刷新',
  start: '开工就绪',
  finalize: '文档归档同步',
  merge: '合入收尾',
})

/** 生成统一的 `[SHOW USER]` 提醒块（含可点击 file:// URI、生命周期状态与摘要计数）。 */
export function formatShowUserNotice({ stage = 'sync', brief = null, archMap = null, title = '' } = {}) {
  const label = MILESTONE_LABELS[stage] || stage
  if (archMap) {
    const uri = archMap.htmlUri || (archMap.absPath ? formatClickableFileUri(archMap.absPath) : '')
    const tabs = Array.isArray(archMap.activeTabs) ? archMap.activeTabs.length : 0
    const status = archMap.optedOut ? '已豁免' : '已同步'
    const summary = `${archMap.relPath || 'docs/architecture-map.html'} · ${tabs || 1} 类图表${archMap.bytes ? ` · ${archMap.bytes} B` : ''}`
    const text = `[SHOW USER] ${label} · ${title || '架构全景图'}（${status} | ${summary}）\n  -> ${uri}`
    return { stage, kind: 'architecture-map', uri, status, summary, text }
  }
  if (!brief || !brief.htmlUri) return null
  const status = brief.verdictStatus || (brief.confirmedState === 'confirmed' ? '已确认' : (brief.confirmedState === 'stale' ? '待重审' : '草稿'))
  const parts = []
  if (brief.briefKey) parts.push(`简报:${brief.briefKey}`)
  if (Number(brief.changedCount) > 0) parts.push(`变更:${brief.changedCount}`)
  if (Number(brief.impactedCount) > 0) parts.push(`波及:${brief.impactedCount}`)
  if (Number(brief.activeTabCount) > 0) parts.push(`图表:${brief.activeTabCount}`)
  if (Number(brief.prototypeCount) > 0) parts.push(`原型:${brief.prototypeCount}`)
  const summary = parts.join(' · ') || status
  const text = `[SHOW USER] Living Visual Brief（${label}）· ${brief.title || title || brief.briefKey}（${status} | ${summary}）\n  -> ${brief.htmlUri}`
  return { stage, kind: 'visual-brief', uri: brief.htmlUri, status, summary, text }
}

/** 非 JSON 模式下直接输出 `[SHOW USER]` 块；JSON 模式返回结构供负载展开。 */
export function emitShowUserNotice(notice, { json = false, stream = process.stdout } = {}) {
  if (!notice?.text) return null
  if (!json && stream && typeof stream.write === 'function') {
    stream.write(`${notice.text}\n`)
  }
  return notice
}

function refreshParentMasterPrdBrief(effMain, effWork, sidecar) {
  const parentKey = sidecar?.parentBriefKey || (sidecar?.masterPrdRel ? deriveMasterPrdBriefKey(sidecar.masterPrdRel) : null)
  if (!parentKey || parentKey === sidecar?.briefKey) return null
  const parentSc = readBriefSidecar(effMain, parentKey)
  if (!parentSc) return null
  try {
    const rendered = renderVisualBrief({ mainRoot: effMain, workRoot: effWork, sidecar: parentSc })
    return buildBriefSummaryObject(effMain, parentSc, rendered)
  } catch {
    return null
  }
}

/**
 * 单源 Living Visual Brief 同步内核：
 * - 自动穿透 workRoot（worktree 优先于 mainRoot）并按 5 级优先级定位 targetKey；
 * - verify / submit 阶段自动计算真实 3-dot prDiff（非 Git 或无 merge-base 静默降级 null）；
 * - 子切片刷新时非致命联动刷新父 master-prd Brief；
 * - 命中 5 里程碑时自动生成 `[SHOW USER]` 提醒对象；任何异常均捕获降级不中断主流程。
 */
export async function syncVisualBrief({
  mainRoot,
  workRoot = mainRoot,
  stage = 'sync',
  file = null,
  taskId = null,
  briefKey = null,
  ledger = null,
  addedDecision = '',
  createIfMissing = false,
  includePrDiff = null,
  prDiffBase = null,
  showUser = null,
  title = '',
  kind = null,
  topicId = null,
  masterPrdRel = null,
  verdict = undefined,
  affectedFeatures = undefined,
  nonGoals = undefined,
  decisions = undefined,
  openQuestions = undefined,
} = {}) {
  try {
    const effMain = resolve(String(mainRoot || process.cwd()))
    const effWork = resolveEffectiveWorkRoot({ mainRoot: effMain, workRoot, ledger })
    let targetKey = resolveBriefTargetKey({
      mainRoot: effMain,
      workRoot: effWork,
      briefKey,
      taskId,
      file,
      ledger,
      masterPrdRel,
    })

    if (!targetKey && !createIfMissing) {
      return { ok: true, skipped: true, reason: 'brief-not-found', briefKey: null, summary: null, showUserNotice: null }
    }
    if (!targetKey) {
      targetKey = sanitizeBriefKey(briefKey || taskId || topicId || (masterPrdRel ? deriveMasterPrdBriefKey(masterPrdRel) : null) || basename(effWork))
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
      } catch {
        prDiff = null
      }
    }

    let rendered
    let sidecar
    const mergedDecisions = [
      ...(Array.isArray(decisions) ? decisions : []),
      ...(addedDecision ? [addedDecision] : []),
    ]
    if (!existing || mergedDecisions.length > 0 || createIfMissing || verdict !== undefined || affectedFeatures?.length || nonGoals?.length || openQuestions?.length) {
      const up = upsertVisualBrief(effMain, {
        workRoot: effWork,
        briefKey: targetKey,
        kind: kind || existing?.kind || (taskId ? 'task' : (topicId ? 'topic' : 'task')),
        taskId: taskId || existing?.taskId || ledger?.taskId || undefined,
        topicId: topicId || existing?.topicId || undefined,
        masterPrdRel: masterPrdRel || existing?.masterPrdRel || ledger?.prdFile || undefined,
        title: title || existing?.title || targetKey,
        verdict,
        affectedFeatures,
        nonGoals,
        decisions: mergedDecisions,
        openQuestions,
        prDiff,
      })
      sidecar = up.sidecar
      rendered = up
    } else {
      sidecar = existing
      rendered = renderVisualBrief({ mainRoot: effMain, workRoot: effWork, sidecar, prDiff })
    }

    const summary = rendered.summary || buildBriefSummaryObject(effMain, sidecar, rendered)
    const parentBrief = refreshParentMasterPrdBrief(effMain, effWork, sidecar)
    const shouldNotice = showUser === true || (showUser !== false && SHOW_USER_MILESTONES.includes(stage))
    const showUserNotice = shouldNotice ? formatShowUserNotice({ stage, brief: summary, title: sidecar?.title }) : null

    return {
      ok: true,
      stage,
      briefKey: targetKey,
      workRoot: effWork,
      summary,
      prDiff,
      parentBrief,
      showUserNotice,
    }
  } catch (err) {
    return {
      ok: false,
      degraded: true,
      stage,
      error: err instanceof Error ? err.message : String(err),
      summary: null,
      showUserNotice: null,
    }
  }
}
