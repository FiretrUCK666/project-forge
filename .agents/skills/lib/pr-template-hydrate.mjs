/**
 * pr-template-hydrate.mjs —— PR 可读标题提取与 `.github/pull_request_template.md` 实证回填。
 *
 * 从 workflow-helpers.mjs 拆出以严守单文件 <= 800 行红线，严格零第三方依赖（仅 Node 18+ 内置模块）。
 */

import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { assertNoAsciiControlChars } from './cli.mjs'
import {
  extractAuthAuditHeaderBlock, formatDocPathList, projectCriteriaLifecycleState,
  renderAuthAuditHeaderBlock, renderCriteriaProgressChecklist, renderNarrativeField,
} from './collab-render.mjs'
import { extractCriteria } from './criteria-lock.mjs'
import { evaluateIssueCloseGuard, readAuthGrantStore } from './doc-approval.mjs'
import { parseDocFrontmatter } from './doc-frontmatter.mjs'
import { evaluateMasterPrdClosureState } from './doc-snapshot.mjs'
import { evaluateObservationSubstance, formatArtifactEvidenceLines } from './empirical-artifacts.mjs'
import { formatWorkTitle } from './escalation.mjs'
import { posixPath, readTextSafe } from './git.mjs'
import { getLocalIssue } from './local-issues.mjs'
import {
  assertWellFormedMarkdownBody,
  extractHeadlessSummary,
  removeSectionIfPresent,
  replaceSectionIfPresent,
  scanLines,
  splitSections,
  stripHtmlCommentsOutsideFences,
} from './markdown-scan.mjs'
import {
  resolvePrimaryPlanDocCandidates,
  resolvePrimaryPlanDocOrder,
} from './master-criteria-sync.mjs'
import { PR_TEMPLATE_DIRS, PR_TEMPLATE_PATHS, buildRepoFileWebUrl } from './platform-registry.mjs'
import {
  buildFallbackSelfCheckSection,
  formatFileSample,
  formatRichIssueRefList,
  mergeSelfCheckSection,
  projectDynamicSelfCheckSection,
  resolveIssueLinkMetadata,
} from './pr-selfcheck.mjs'

export {
  assertWellFormedMarkdownBody,
  removeSectionIfPresent,
  replaceSectionIfPresent,
  stripHtmlCommentsOutsideFences,
}

function extractReadableHeading(text) {
  if (!text) return null
  const fm = parseDocFrontmatter(text)
  const fmTitle = typeof fm.data?.title === 'string' ? fm.data.title.trim() : ''
  const h1Match = /^#\s+(.+)$/m.exec(fm.body || text)
  const raw = fmTitle || (h1Match ? h1Match[1].trim() : '')
  if (!raw) return null
  return raw.replace(/^(?:SPEC|PRD|Todo|TODO|规范|规格|任务)\s*[:：]\s*/i, '').trim() || null
}

export function extractMarkdownSectionText(text, headingPatterns = []) {
  if (!text) return ''
  const clean = stripHtmlCommentsOutsideFences(parseDocFrontmatter(text).body || text)
  let capturing = false
  const buf = []
  for (const info of scanLines(clean)) {
    if (info.inFence) { if (capturing) buf.push(info.line); continue }
    if (/^##\s+/.test(info.line)) {
      if (capturing) break
      const title = info.line.replace(/^##\s+/, '').trim()
      if (headingPatterns.some((re) => re.test(title))) capturing = true
      continue
    }
    if (capturing) buf.push(info.line)
  }
  return buf.join('\n').trim()
}

const EMPTY_PARENT_LABEL_RE = /^(?:\*\*[^*\n]+\*\*|__[^_\n]+__|[^:`\n]{2,40})\s*[:：]\s*$/

function extractMeaningfulBullets(text, maxItems = 4) {
  if (!text) return []
  const out = []
  for (const info of scanLines(stripHtmlCommentsOutsideFences(text))) {
    if (info.inFence) continue
    const t = info.line.trim()
    if (!t || /^#/.test(t) || /^\|/.test(t) || /^[-*_]{3,}$/.test(t)) continue
    const cleaned = t.replace(/^(?:[-*]|\d+\.)\s+(?:\[[ xX]\]\s*)?/, '').trim()
    if (cleaned.length < 4 || EMPTY_PARENT_LABEL_RE.test(cleaned)) continue
    if (/^(?:\*\*)?在合并之前写完/.test(cleaned) || /待实施后补全|TBD|FIXME/i.test(cleaned)) continue
    out.push(cleaned)
    if (out.length >= maxItems) break
  }
  return out
}

/** PR 正文作者自由工程表达块起止锚点（仅在非空 authorNote 时写入，空值零注释输出）。 */
export const AUTHOR_PROSE_START = '<!-- pf:author-prose:start -->'
export const AUTHOR_PROSE_END = '<!-- pf:author-prose:end -->'

const AUTHOR_PROSE_TAG_RE = /<!--\s*pf:author-prose:(?:start|end)\s*-->/gi
const AUTHOR_PROSE_START_LINE_RE = /^\s*<!--\s*pf:author-prose:start\s*-->\s*$/i
const AUTHOR_PROSE_END_LINE_RE = /^\s*<!--\s*pf:author-prose:end\s*-->\s*$/i

function sanitizeAuthorProse(raw) {
  const norm = String(raw ?? '').replace(/\r\n/g, '\n').trim()
  if (!norm) return ''
  const out = []
  for (const info of scanLines(norm)) {
    if (info.inFence) {
      out.push(info.raw)
      continue
    }
    const stripped = info.raw.replace(AUTHOR_PROSE_TAG_RE, '')
    out.push(stripped.replace(/^(\s*)#{1,2}(\s+)/, '$1###$2'))
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** 围栏感知提取 PR 正文中最外层成对 `pf:author-prose` 注释块内容（跳过代码围栏内伪标记）。 */
export function extractAuthorProseBlock(md) {
  const scanned = scanLines(String(md ?? '').replace(/\r\n/g, '\n'))
  let startIdx = -1
  let endIdx = -1
  for (let i = 0; i < scanned.length; i += 1) {
    if (scanned[i].inFence) continue
    if (startIdx < 0 && AUTHOR_PROSE_START_LINE_RE.test(scanned[i].line)) {
      startIdx = i
    } else if (startIdx >= 0 && AUTHOR_PROSE_END_LINE_RE.test(scanned[i].line)) {
      endIdx = i
    }
  }
  if (startIdx < 0 || endIdx <= startIdx) return ''
  return scanned.slice(startIdx + 1, endIdx).map((s) => s.raw).join('\n').trim()
}

/**
 * PR 模板的分节标题——派生正文时的唯一来源。
 *
 * 模板里没有某段时，兜底正文必须用同一批词去分段，否则「模板缺段」和「模板换了说法」
 * 会产出两种不同的正文，读的人分不清哪份是准的。这份常量因此要跟
 * `.github/pull_request_template.md` 实际标题保持一致；`preflight` 对拍两者。
 */
export const PR_SECTION_TITLES = Object.freeze({
  summary: '变更摘要',
  issues: '关联 Issue 与文档',
  why: '改动理由',
  verify: '验证证据',
  impact: '影响面、风险与回滚方式',
  mergeAuth: '合并授权',
  selfCheck: '自查',
})

/** PR/MR 正文「最新审查与实证状态」托管节标题单源（不污染 7 项模板对拍常量）。 */
export const LATEST_REVIEW_STATUS_HEADING = '最新审查与实证状态'

/** 渲染 `## 最新审查与实证状态` 托管节（供 `flow submit` 返工刷新与 `review-sync` 审查后同步共用）。 */
export function buildLatestReviewStatusSection({
  phase = '',
  round = 1,
  verdict = null,
  headSha = '',
  mergeCommit = null,
  reviewerDisplay = '',
  summary = '',
  reworkSummary = '',
  verifiedCmd = '',
  artifacts = [],
  visual = null,
} = {}) {
  const r = Number.isInteger(Number(round)) && Number(round) > 0 ? Number(round) : 1
  const shortHead = String(headSha ?? '').slice(0, 7)
  let stateText = `Round ${r} 待审`
  if (phase === 'merged') stateText = `已合并（MERGED @ \`${String(mergeCommit || headSha || '').slice(0, 7) || 'HEAD'}\`）`
  else if (phase === 'review-pass' || verdict === 'pass') stateText = `Round ${r} 审核通过（PASS）`
  else if (phase === 'review-changes' || verdict === 'changes') stateText = `Round ${r} 退回修改（CHANGES_REQUESTED）`
  else if (phase === 'rework-submit') stateText = `Round ${r} 返工待审`
  else if (phase === 'head-update') stateText = `Round ${r} 提交更新待审`
  const cleanReviewer = String(reviewerDisplay ?? '').trim()
  const cleanSummary = String(summary ?? '').trim()
  const cleanRework = String(reworkSummary ?? '').trim()
  const cleanCmd = String(verifiedCmd ?? '').trim()
  const narrativeSummary = renderNarrativeField('审查结论', '审查结论', cleanSummary, '###')
  const narrativeRework = renderNarrativeField('返工说明', '返工说明', cleanRework, '###')
  const lines = [
    `## ${LATEST_REVIEW_STATUS_HEADING}`,
    '',
    `- **当前状态**：${stateText}`,
    ...(shortHead ? [`- **最新 HEAD**：\`${shortHead}\``] : []),
    ...(cleanReviewer ? [`- **最新审查人**：${cleanReviewer}`] : []),
    ...(narrativeSummary.length === 1 ? narrativeSummary : []),
    ...(narrativeRework.length === 1 ? narrativeRework : []),
    ...(cleanCmd ? [`- **最新验证命令**：\`${cleanCmd}\``] : []),
  ]
  const artList = Array.isArray(artifacts) ? artifacts : []
  if (artList.length > 0) lines.push(`- **实证附件**：${artList.length} 个（详见「${PR_SECTION_TITLES.verify}」节）`)
  if (visual?.required) {
    const visStatus = visual.satisfiedBy === 'artifacts' && artList.length > 0
      ? '已附真实非空实证附件'
      : (visual.satisfiedBy === 'observation' ? visual.observation
        : (visual.satisfiedBy === 'blocked' ? `环境阻塞（${visual.blockedReason}）` : '待补充实证附件或观察记录'))
    lines.push(`- **视觉与交互核验**：${visStatus}`)
  }
  if (narrativeSummary.length > 1) lines.push(...narrativeSummary)
  if (narrativeRework.length > 1) lines.push(...narrativeRework)
  return `${lines.join('\n')}\n`
}

/**
 * 标题来源：人工改名（`caller`）还是从文档与 Issue 派生（`derived`）。
 *
 * 通道保留，来源要记账：事后有人问「这个标题哪来的」，答案得在记录里。
 */
export function resolveReadablePrTitleWithSource(repoRoot, ledger, explicitTitle = null) {
  const manual = String(explicitTitle ?? '').trim()
  if (manual) return { title: formatWorkTitle(manual, ledger?.caseType), titleSource: 'caller' }
  return { title: resolveReadablePrTitle(repoRoot, ledger, null), titleSource: 'derived' }
}

/** 优先按 `resolvePrimaryPlanDocOrder` 从关联规划文档（planBootstrap 优先 PRD，常规切片优先 SPEC/Todo）或 Issue 提取可读标题。 */
export function resolveReadablePrTitle(repoRoot, ledger, explicitTitle = null) {
  const manual = String(explicitTitle ?? '').trim()
  if (manual) return formatWorkTitle(manual, ledger?.caseType)
  const docCandidates = resolvePrimaryPlanDocCandidates(ledger)
  if (repoRoot) {
    for (const rel of docCandidates) {
      const abs = join(repoRoot, rel)
      if (!existsSync(abs)) continue
      const title = extractReadableHeading(readTextSafe(abs))
      if (title) return formatWorkTitle(title, ledger?.caseType)
    }
  }
  const issueTitle = Array.isArray(ledger?.issueContext)
    ? ledger.issueContext.map((i) => String(i?.title ?? '').trim()).find(Boolean)
    : ''
  if (issueTitle) return formatWorkTitle(issueTitle, ledger?.caseType)
  return formatWorkTitle(ledger?.slug ?? ledger?.taskId ?? 'update', ledger?.caseType)
}

function formatDurationMs(ms) {
  const n = Number(ms)
  if (!Number.isFinite(n) || n < 0) return '-'
  if (n < 1000) return `${Math.round(n)}ms`
  return `${(n / 1000).toFixed(2)}s`
}

/**
 * 渲染 PR「验证证据」：门禁表格 + 验证基线 + 结构化实证摘要与附件清单。
 * 实证附件与视觉核验那几行统一由 `empirical-artifacts.mjs` 产出，本函数只负责门禁表格。
 */
export function buildVerificationEvidenceSection({ evidence, ledger, policy = null, shortHead, visualFilesChanged = [], visualVerifiedOnHead = false, visualView = null }) {
  const rows = []
  const gates = evidence?.gates && typeof evidence.gates === 'object' ? evidence.gates : null
  const labelMap = { gate: 'merge-gate', full: 'full-test', smoke: 'smoke-verify', quick: 'quick-test', docStatic: 'doc-static' }
  if (gates) {
    for (const key of ['gate', 'full', 'smoke', 'quick', 'docStatic']) {
      const g = gates[key]
      if (!g) continue
      const status = g.status === 'skipped-explicit-none'
        ? 'SKIP (none)'
        : ((g.exitCode === 0 && g.ok !== false && g.succeeded !== false) ? 'PASS' : 'FAIL')
      const cmdPart = g.cmd ? ` (\`${String(g.cmd).slice(0, 72)}\`)` : ''
      rows.push(`| ${labelMap[key] ?? key}${cmdPart} | ${status} | ${formatDurationMs(g.durationMs)} | ${g.exitCode ?? 0} |`)
    }
  }
  if (rows.length === 0) {
    const mode = ledger?.verifiedMode ?? 'verify'
    const cmdPart = ledger?.verifiedCmd ? ` (\`${String(ledger.verifiedCmd).slice(0, 72)}\`)` : ''
    const exit = ledger?.lastVerifyExitCode ?? 0
    rows.push(`| ${mode}${cmdPart} | ${exit === 0 ? 'PASS' : 'FAIL'} | - | ${exit} |`)
  }
  const lines = [
    '| 验证项 | 结果 | 耗时 | 退出码 |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    `- **验证基线**：HEAD \`${shortHead}\``,
  ]
  const e2eSummary = String(evidence?.e2eObservation?.summary ?? '').trim()
  if (e2eSummary) lines.push(`- **E2E 运行观察**：${e2eSummary}`)
  lines.push(...formatArtifactEvidenceLines({
    records: Array.isArray(evidence?.artifacts) ? evidence.artifacts : [],
    visual: visualView ?? buildVisualEvidenceView({ evidence, ledger, policy, visualFilesChanged, visualVerifiedOnHead }),
  }))
  return lines.join('\n')
}

/**
 * 把 evidence.json 与账本里的界面核验结论汇成 `formatArtifactEvidenceLines` 需要的一层视图。
 *
 * 顺序即优先级：真附件 > 已落账观察 > 已落账环境阻塞 > 账本里的观察结论。
 * `visualVerifiedOnHead` 只用来区分「声明了核验」与「什么都没声明」，绝不拿它推断证据形态
 * ——一个布尔值证明不了附件存在，也替代不了观察原文。
 */
function buildVisualEvidenceView({ evidence, ledger, policy = null, visualFilesChanged = [], visualVerifiedOnHead = false }) {
  const uiFiles = [...new Set([
    ...(Array.isArray(visualFilesChanged) ? visualFilesChanged : []),
    ...(Array.isArray(policy?.visualFilesChanged) ? policy.visualFilesChanged : []),
  ].map((f) => posixPath(String(f ?? '')).trim()).filter(Boolean))].sort()
  if (uiFiles.length === 0) return null
  const stored = evidence?.visual && typeof evidence.visual === 'object' ? evidence.visual : null
  const records = Array.isArray(evidence?.artifacts) ? evidence.artifacts : []
  const view = {
    required: true,
    uiFiles,
    satisfiedBy: records.length > 0 ? 'artifacts' : null,
    observation: '',
    blockedReason: '',
    claimedNoProof: false,
  }
  if (view.satisfiedBy) return view
  const candidates = [
    { satisfiedBy: 'observation', text: String(stored?.observation ?? '').trim() },
    { satisfiedBy: 'blocked', text: String(stored?.blockedReason ?? '').trim() },
    { satisfiedBy: 'observation', text: String(ledger?.visualCheckEvidence ?? '').trim() },
  ]
  for (const cand of candidates) {
    if (!cand.text) continue
    const substance = evaluateObservationSubstance(cand.text)
    if (!substance.ok) continue
    view.satisfiedBy = cand.satisfiedBy
    if (cand.satisfiedBy === 'blocked') view.blockedReason = substance.text
    else view.observation = substance.text
    return view
  }
  view.claimedNoProof = Boolean(visualVerifiedOnHead)
  return view
}

function removeSectionByHeading(md, headingTitle) {
  let cur = md
  const target = [String(headingTitle).trim()]
  while (true) {
    const r = removeSectionIfPresent(cur, target)
    if (!r.matched) break
    cur = r.text
  }
  return cur
}

function dedupRawBodyIssueRefs(rawBody, knownIssueNums = []) {
  const seen = new Set(knownIssueNums.map(Number).filter((n) => Number.isInteger(n) && n > 0))
  const out = []
  for (const line of String(rawBody ?? '').replace(/\r\n/g, '\n').split('\n')) {
    const m = /^\s*(?:[-*]\s*关联工单\s*[:：]\s*)?(?:fixes|closes|resolves|part\s+of)\s+(?:https?:\/\/[^/\s]+\/[^\s]+\/(?:-\/)?issues\/(\d+)(?:[/?#][^\s]*)?|(?:[^\s#]+)?#(\d+))(?:\s*(?:—|（)[\s\S]*)?$/i.exec(line)
    if (m) {
      const n = Number(m[1] ?? m[2])
      if (seen.has(n)) continue
      seen.add(n)
    }
    out.push(line)
  }
  return out.join('\n').trim()
}

/** 读取 `.github/pull_request_template.md`，剥离引导注释并基于 SPEC/Todo/`evidence.json` 填充实证 PR 正文。 */
export function hydratePrTemplateBody({
  repoRoot,
  taskId,
  ledger,
  policy = null,
  evidence = null,
  actorDisplay = '',
  implementerDisplay = null,
  visualFilesChanged = [],
  visualVerifiedOnHead = false,
  currentHead = '',
  changedFiles = [],
  rawBody = '',
  authorNote = '',
  includeLatestStatus = false,
  latestStatusPhase = '',
  round = 1,
  reworkSummary = '',
  criteriaStage = '',
  criteriaProjection = null,
  remoteTarget = null,
  issueContext = null,
  gitDir = null,
  profile = null,
  authGrant = null,
  adapter = null,
} = {}) {
  if (rawBody) assertNoAsciiControlChars(String(rawBody), 'PR rawBody')
  if (authorNote) assertNoAsciiControlChars(String(authorNote), 'PR authorNote')
  const storedGrants = !authGrant && !ledger?.authGrant && repoRoot ? (readAuthGrantStore(repoRoot)?.grants ?? []) : []
  const matchedGrant = authGrant ?? ledger?.authGrant ?? storedGrants.find((g) => g && !g.revoked && (!taskId || !g.taskId || g.taskId === taskId)) ?? null
  const authAuditHeader = renderAuthAuditHeaderBlock({ authGrant: matchedGrant, ledger, adapter, policy })
  const shortHead = String(currentHead ?? '').slice(0, 7) || 'unknown'
  const specRel = ledger?.specFile ?? ledger?.archivedSpecFile
  const todoRel = ledger?.todoFile ?? ledger?.archivedTodoFile
  const prdRel = ledger?.prdFile ?? ledger?.archivedPrdFile
  const specText = repoRoot && specRel && existsSync(join(repoRoot, specRel)) ? readTextSafe(join(repoRoot, specRel)) : ''
  const todoText = repoRoot && todoRel && existsSync(join(repoRoot, todoRel)) ? readTextSafe(join(repoRoot, todoRel)) : ''
  const prdText = repoRoot && prdRel && existsSync(join(repoRoot, prdRel)) ? readTextSafe(join(repoRoot, prdRel)) : ''
  const prdIssueNum = Number(parseDocFrontmatter(prdText).data?.issue)
  const masterClosure = (repoRoot && prdRel)
    ? evaluateMasterPrdClosureState(repoRoot, prdRel, { currentSpecRel: specRel, currentTodoRel: todoRel })
    : null
  const uniqueLinkedIssues = [...new Set(
    (ledger?.linkedIssues ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0),
  )]
  const linkMeta = resolveIssueLinkMetadata({
    repoRoot,
    gitDir,
    ledger,
    issueContext,
    remoteTarget,
    linkedIssues: uniqueLinkedIssues,
    specText,
    todoText,
    prdText,
    readLocalIssue: getLocalIssue,
  })
  const resolvedStage = criteriaStage || (ledger?.status === 'merged' ? 'merged' : (ledger?.reviewPassed === true ? 'review_passed' : (latestStatusPhase === 'rework-submit' ? 'reworked' : 'submitted')))
  const rawIssueRefs = formatRichIssueRefList(linkMeta.items, {
    remoteTarget: linkMeta.remoteTarget,
    keyword: (item) => evaluateIssueCloseGuard({ ledger, issueNumber: item.number, masterClosure, prdIssueNum }).keyword,
    separator: '\n',
    preferExplicitTitle: true,
  })
  const issueLines = rawIssueRefs
    ? rawIssueRefs.split('\n').filter(Boolean).map((line) => `- 关联工单：${line}`).join('\n')
    : '- 关联工单：无（独立变更任务）'
  const isPlanOnlyPr = Boolean(ledger?.deliveryKind === 'plan-only' || ledger?.planBootstrap === true)
  const bootstrapDocs = isPlanOnlyPr
    ? (Array.isArray(changedFiles) ? changedFiles.filter((f) => /^docs\/(?:prd|specs|todo)\/.*\.md$/.test(posixPath(f))) : [])
    : []
  const docLinks = [...new Set([specRel, todoRel, prdRel, ...bootstrapDocs].filter(Boolean))]
  const docRef = resolvedStage === 'merged' ? (ledger?.baseBranch || 'main') : (ledger?.branch || ledger?.baseBranch || '')
  const docSummary = formatDocPathList(docLinks, {
    buildUrl: (p) => buildRepoFileWebUrl({ ...(linkMeta.remoteTarget ?? {}), ref: docRef, filePath: p }),
    emptyText: `无（Case ${ledger?.caseType ?? 3}）`,
  })
  const issueAndDocsBlock = `${issueLines}\n- 关联文档：${docSummary}`
  const pfTag = `<!-- pf-state:${JSON.stringify({ taskId, action: 'pr-body', branch: ledger?.branch ?? null, headSha: currentHead || null })} -->`
  const readableTitle = resolveReadablePrTitle(repoRoot, ledger)

  const docByKind = { prd: prdText, spec: specText, todo: todoText }
  const orderedTexts = resolvePrimaryPlanDocOrder(ledger).map((k) => docByKind[k]).filter(Boolean)
  const primaryGoalDoc = orderedTexts[0] ?? ''
  const specGoalBullets = extractMeaningfulBullets(extractMarkdownSectionText(primaryGoalDoc, [/(?:目标|范围|概述|要解决的问题|背景|产品目标|summary|overview|goal|motivation|background|context|problem)/i]), 3)
  const todoOutcomeBullets = isPlanOnlyPr
    ? []
    : extractMeaningfulBullets(extractMarkdownSectionText(todoText, [/(?:完成后的记录|实际结果|成果|results?|outcomes?|summary|notes)/i]), 3)
  const headlessFallback = (todoOutcomeBullets.length === 0 && specGoalBullets.length === 0)
    ? (() => {
        const rawDoc = primaryGoalDoc || specText || todoText || prdText
        const bodyBullets = extractMeaningfulBullets(parseDocFrontmatter(rawDoc).body || rawDoc, 2)
        if (bodyBullets.length > 0) return bodyBullets
        const hl = extractHeadlessSummary(rawDoc, { maxLength: 180 })
        return hl ? [hl] : []
      })()
    : []
  const effectiveGoalBullets = specGoalBullets.length > 0 ? specGoalBullets : headlessFallback
  const primaryCriteria = (() => {
    for (const txt of orderedTexts) {
      const list = extractCriteria(txt)
      if (list.length > 0) return list
    }
    return []
  })()
  const criteriaProj = criteriaProjection ?? projectCriteriaLifecycleState({ stage: resolvedStage, criteria: primaryCriteria, round, headSha: currentHead })
  const criteriaProgress = renderCriteriaProgressChecklist(criteriaProj)
  const effectiveImpl = String(implementerDisplay ?? actorDisplay ?? '').trim()
  const cleanAuthorProse = sanitizeAuthorProse(authorNote)
  const summaryBodyLines = cleanAuthorProse
    ? [AUTHOR_PROSE_START, cleanAuthorProse, AUTHOR_PROSE_END]
    : (todoOutcomeBullets.length > 0
        ? todoOutcomeBullets.map((b) => `- ${b}`)
        : (effectiveGoalBullets.length > 0 ? effectiveGoalBullets.map((b) => `- ${b}`) : [`- ${readableTitle}`]))
  const summaryText = [
    ...summaryBodyLines,
    ...(criteriaProgress.block ? ['', `- **验收进度**：${criteriaProgress.summaryLine}`, '', criteriaProgress.block] : []),
  ].join('\n')
  const whyBullets = extractMeaningfulBullets(
    extractMarkdownSectionText(primaryGoalDoc, [/(?:痛点|背景与边界声明|要解决的问题|背景|动机|为什么|motivation|why|background|context|problem)/i]),
    3,
  )
  const effectiveWhyBullets = whyBullets.length > 0 ? whyBullets : effectiveGoalBullets.slice(0, 2)
  const whyFallback = changedFiles.length > 0
    ? `- 围绕「${readableTitle}」完成 ${formatFileSample(changedFiles, 3, '个文件')} 的改动与验证。`
    : `- 围绕「${readableTitle}」完成变更与验证。`
  const whyText = effectiveWhyBullets.length > 0
    ? effectiveWhyBullets.map((b) => `- ${b}`).join('\n')
    : whyFallback
  const basisText = [
    `- 档位与风险：Case ${ledger?.caseType ?? 3} / risk=\`${policy?.riskTier ?? 'medium'}\``,
    `- 分支与隔离：\`${ledger?.branch ?? 'unknown'}\`（${ledger?.worktreePath ?? 'branch'}）`,
    `- 关联文档：${docSummary}`,
  ].join('\n')
  const riskLines = [
    effectiveImpl ? `- 实施人：${effectiveImpl}` : null,
    `- 风险等级：\`${policy?.riskTier ?? 'medium'}\`（变更文件 ${changedFiles.length} 个）`,
    policy?.highRiskHits?.length ? `- 命中高风险路径：${formatFileSample(policy.highRiskHits, 6, '项')}` : null,
    policy?.oneWayBoundaryHits?.length ? `- 触及 one-way 边界：${formatFileSample(policy.oneWayBoundaryHits, 6, '项')}` : null,
  ].filter(Boolean).join('\n')
  const visualView = buildVisualEvidenceView({ evidence, ledger, policy, visualFilesChanged, visualVerifiedOnHead })
  const verifyText = buildVerificationEvidenceSection({ evidence, ledger, policy, shortHead, visualFilesChanged, visualVerifiedOnHead, visualView })
  const rollbackText = `- 回滚基线：\`${String(ledger?.baseSha ?? '').slice(0, 7) || ledger?.baseBranch || 'HEAD'}\`（反向提交 \`git revert\` 并重跑完整门禁）`
  const mergeAuthText = policy?.independentReviewRequired === false
    ? '- 低风险纯文档改动：门禁绿灯可直接合入'
    : '- 独立审查 `fail` 为空且 CI 绿灯后由审查者合入（审查结论以独立评论记录；若含弱化门禁须人工确认）'

  const verifyPassed = Boolean(ledger?.lastVerifyExitCode === 0 && (!currentHead || ledger?.verifiedHead === currentHead))
  const latestSection = (includeLatestStatus || ledger?.lastReview)
    ? buildLatestReviewStatusSection({
        phase: latestStatusPhase || (ledger?.lastReview?.verdict === 'pass' ? 'review-pass' : (ledger?.lastReview?.verdict === 'changes' ? 'review-changes' : '')),
        round: latestStatusPhase ? round : (ledger?.lastReview?.round ?? round),
        verdict: latestStatusPhase ? null : (ledger?.lastReview?.verdict ?? null),
        headSha: currentHead || ledger?.lastReview?.headSha || '',
        summary: latestStatusPhase ? '' : (ledger?.lastReview?.summary ?? ''),
        reworkSummary,
        verifiedCmd: ledger?.verifiedCmd ?? '',
        artifacts: Array.isArray(evidence?.artifacts) ? evidence.artifacts : [],
        visual: visualView,
      }).trimEnd()
    : ''
  const tplPath = resolvePrTemplatePath(repoRoot)
  const tplRaw = tplPath ? readTextSafe(tplPath) : null
  if (!tplRaw) {
    // 兜底正文用与模板同一份标题常量分段：模板缺段时不该另起一套说法。
    const fallbackSelfCheck = buildFallbackSelfCheckSection({
      headingTitle: PR_SECTION_TITLES.selfCheck,
      repoRoot,
      verifyPassed,
      finalized: Boolean(ledger?.finalized),
      hasNoSecrets: verifyPassed,
      shortHead,
      changedFiles,
      evidence,
      policy,
      ledger,
      profile,
      visualView,
      specText,
      todoText,
      prdText,
    })
    const fallbackRendered = [
      ...(authAuditHeader ? [authAuditHeader, ''] : []),
      `## ${PR_SECTION_TITLES.summary}`, '', summaryText,
      '', `## ${PR_SECTION_TITLES.why}`, '', whyText,
      '', `## ${PR_SECTION_TITLES.issues}`, '', issueAndDocsBlock,
      '', `## ${PR_SECTION_TITLES.impact}`, '', riskLines,
      '', `## ${PR_SECTION_TITLES.verify}`, '', verifyText,
      '', fallbackSelfCheck,
      ...(latestSection ? ['', latestSection] : []),
      '', pfTag,
    ].join('\n')
    assertWellFormedMarkdownBody(fallbackRendered, 'PR 模板兜底正文')
    return fallbackRendered
  }

  let body = stripHtmlCommentsOutsideFences(tplRaw)
  body = removeSectionByHeading(body, '独立审查与故障注入')
  const sectionUpdates = [
    [['变更摘要', '改了什么', '变更说明', '改动说明', /^(?:summary|description|overview|what(?:\s+changed)?|changes)$/i], summaryText],
    [['关联 Issue 与文档', /^(?:related\s+issues?\s*(?:&|and)\s*docs?)$/i], issueAndDocsBlock],
    [['关联 Issue', /^(?:related\s+issues?|issues?|linked\s+issues?)$/i], issueLines],
    [['改动理由', '为什么', /^(?:motivation|why|background|context|rationale)$/i], whyText],
    [['实现依据', /^(?:design|implementation|approach)$/i], basisText],
    [['影响面、风险与回滚方式', /^(?:impact,?\s*risk\s*(?:&|and)\s*rollback)$/i], [riskLines, rollbackText].filter(Boolean).join('\n')],
    [['影响面与风险', '风险与影响范围', /^(?:impact|risks?|breaking\s+changes?)$/i], riskLines],
    [['验证证据', '怎么验证的', '验证方式', '测试验证', /^(?:testing|test\s+plan|verification|how\s+has\s+this\s+been\s+tested\??)$/i], verifyText],
    [['回滚方式', '回滚点', /^(?:rollback|revert\s+plan)$/i], rollbackText],
    [['合并授权', /^(?:merge\s+authority|approval)$/i], mergeAuthText],
  ]
  let matchedCount = 0
  for (const [headings, content] of sectionUpdates) {
    const r = replaceSectionIfPresent(body, headings, content)
    body = r.text
    if (r.matched) matchedCount += 1
  }
  const cleanRawBody = dedupRawBodyIssueRefs(rawBody, uniqueLinkedIssues)
  if (matchedCount === 0) {
    const fallbackAppend = [
      `## ${PR_SECTION_TITLES.summary}`, '', summaryText,
      '', `## ${PR_SECTION_TITLES.issues}`, '', issueAndDocsBlock,
      '', `## ${PR_SECTION_TITLES.verify}`, '', verifyText,
      ...(cleanRawBody ? ['', cleanRawBody] : []),
    ].join('\n')
    body = `${body.trimEnd()}\n\n${fallbackAppend}`
  } else if (cleanRawBody && !body.includes(cleanRawBody)) {
    body = `${body.trimEnd()}\n\n${cleanRawBody}`
  }
  body = projectDynamicSelfCheckSection({
    md: body,
    repoRoot,
    verifyPassed,
    finalized: Boolean(ledger?.finalized),
    hasNoSecrets: verifyPassed,
    shortHead,
    changedFiles,
    evidence,
    policy,
    ledger,
    profile,
    visualView,
    classifyHeading: classifyManagedHeading,
    specText,
    todoText,
    prdText,
  })
  const bodyWithLatest = latestSection
    ? (() => {
        const rep = replaceSectionIfPresent(body, [LATEST_REVIEW_STATUS_HEADING], latestSection.split('\n').slice(2).join('\n'))
        return rep.matched ? rep.text : `${body.trimEnd()}\n\n${latestSection}`
      })()
    : body
  const withAuthAudit = authAuditHeader
    ? `${authAuditHeader}\n\n${extractAuthAuditHeaderBlock(bodyWithLatest).rest}`
    : bodyWithLatest
  const rendered = `${withAuthAudit.replace(/\n{3,}/g, '\n\n').trimEnd()}\n\n${pfTag}\n`
  assertNoAsciiControlChars(rendered, 'PR 模板渲染正文')
  assertWellFormedMarkdownBody(rendered, 'PR 模板渲染正文')
  return rendered
}

/** 按优先级查找 PR/MR 模板（先单文件候选，再多模板目录优先 default.md 否则字典序首份 .md）。 */
export function resolvePrTemplatePath(repoRoot) {
  if (!repoRoot) return ''
  for (const rel of PR_TEMPLATE_PATHS) {
    const abs = join(repoRoot, ...rel.split('/'))
    if (existsSync(abs)) return abs
  }
  for (const dirRel of PR_TEMPLATE_DIRS) {
    const dirAbs = join(repoRoot, ...dirRel.split('/'))
    if (!existsSync(dirAbs)) continue
    try {
      const mdFiles = readdirSync(dirAbs).filter((n) => /\.md$/i.test(n)).sort((a, b) => a.localeCompare(b))
      if (mdFiles.length === 0) continue
      const def = mdFiles.find((n) => n.toLowerCase() === 'default.md')
      return join(dirAbs, def ?? mdFiles[0])
    } catch { /* ignore unreadable template dir */ }
  }
  return ''
}

const MANAGED_SECTION_RULES = [
  ['summary', ['变更摘要', '改了什么', '变更说明', '改动说明', /^(?:summary|description|overview|what(?:\s+changed)?|changes)$/i]],
  ['issues', ['关联 Issue 与文档', '关联 Issue', /^(?:related\s+issues?\s*(?:&|and)\s*docs?|related\s+issues?|issues?|linked\s+issues?)$/i]],
  ['why', ['改动理由', '为什么', /^(?:motivation|why|background|context|rationale)$/i]],
  ['impact', ['影响面、风险与回滚方式', '影响面与风险', '风险与影响范围', /^(?:impact,?\s*risk\s*(?:&|and)\s*rollback|impact|risks?|breaking\s+changes?)$/i]],
  ['verify', ['验证证据', '怎么验证的', '验证方式', '测试验证', /^(?:testing|test\s+plan|verification|how\s+has\s+this\s+been\s+tested\??)$/i]],
  ['latestReview', [LATEST_REVIEW_STATUS_HEADING, /^(?:latest\s+review(?:\s*(?:&|and)\s*empirical)?\s*status)$/i]],
  ['selfCheck', ['自查', /^(?:checklist|self[- ]?check)$/i]],
]

function classifyManagedHeading(headingLine) {
  const clean = String(headingLine ?? '')
    .replace(/^##\s+/, '')
    .replace(/^(?:\d+[.)、]\s*|[一二三四五六七八九十]+[、.)]\s*)/, '')
    .replace(/[:：]\s*$/, '')
    .trim()
  const low = clean.toLowerCase()
  for (const [key, matchers] of MANAGED_SECTION_RULES) {
    if (matchers.some((m) => (m instanceof RegExp ? m.test(clean) : m.toLowerCase() === low))) return key
  }
  return null
}

const PF_STATE_LINE_RE = /^\s*<!--\s*pf-state:[\s\S]*?-->\s*$/

function extractPfStateTagsOutsideFences(md) {
  const tags = []
  const kept = []
  for (const info of scanLines(String(md ?? '').replace(/\r\n/g, '\n'))) {
    if (!info.inFence && PF_STATE_LINE_RE.test(info.line)) {
      tags.push(info.line.trim())
    } else {
      kept.push(info.raw)
    }
  }
  return { clean: kept.join('\n'), tags }
}

/**
 * 围栏感知幂等合并刷新 PR/MR 正文：
 * - 复用 `markdown-scan.mjs` 围栏状态机切分顶级 `##` 章节；
 * - 仅刷新白名单托管节，完整保留白名单外手写节、`## 自查` 人工勾选与人工新增项；
 * - 纯手写无受管标题且无 `<!-- pf-state:` 标记的 PR 保守零覆盖；无变化时跳过写调用。
 */
export function mergeRefreshedPrBody(existingBody, freshBody) {
  const normExisting = String(existingBody ?? '').replace(/\r\n/g, '\n')
  const normFresh = String(freshBody ?? '').replace(/\r\n/g, '\n')
  if (!normFresh.trim()) return { body: normExisting, changed: false, skippedReason: 'empty-fresh-body' }
  if (!normExisting.trim()) {
    assertWellFormedMarkdownBody(normFresh, 'PR 刷新正文')
    return { body: normFresh, changed: true, skippedReason: null }
  }

  const exAudit = extractAuthAuditHeaderBlock(normExisting)
  const frAudit = extractAuthAuditHeaderBlock(normFresh)
  const topAuthAudit = frAudit.block || exAudit.block
  const exSplitRaw = extractPfStateTagsOutsideFences(exAudit.rest)
  const frSplitRaw = extractPfStateTagsOutsideFences(frAudit.rest)
  const exParts = splitSections(exSplitRaw.clean)
  const frParts = splitSections(frSplitRaw.clean)
  const hasManagedHeading = exParts.sections.some((s) => classifyManagedHeading(s.heading) !== null)
  const hasPfState = exSplitRaw.tags.length > 0

  if (!hasManagedHeading && !hasPfState) {
    return { body: normExisting, changed: false, skippedReason: 'unmanaged-custom-body' }
  }

  const freshByKey = new Map()
  for (const sec of frParts.sections) {
    const key = classifyManagedHeading(sec.heading)
    if (key && !freshByKey.has(key)) freshByKey.set(key, sec)
  }

  const emittedKeys = new Set()
  const mergedSections = []
  for (const sec of exParts.sections) {
    const key = classifyManagedHeading(sec.heading)
    if (!key) {
      mergedSections.push({ key: null, text: sec.text.trimEnd() })
      continue
    }
    const freshSec = freshByKey.get(key)
    if (!freshSec) {
      mergedSections.push({ key, text: sec.text.trimEnd() })
      continue
    }
    emittedKeys.add(key)
    if (key === 'selfCheck') {
      mergedSections.push({ key, text: mergeSelfCheckSection(sec.text, freshSec.text) })
    } else {
      const freshBodyLines = freshSec.text.split('\n').slice(1)
      mergedSections.push({ key, text: [sec.heading, ...freshBodyLines].join('\n').trimEnd() })
    }
  }

  const missingManaged = []
  for (const [key, sec] of freshByKey.entries()) {
    if (!emittedKeys.has(key)) missingManaged.push({ key, text: sec.text.trimEnd() })
  }
  if (missingManaged.length > 0) {
    const scIdx = mergedSections.findIndex((s) => s.key === 'selfCheck')
    if (scIdx >= 0) mergedSections.splice(scIdx, 0, ...missingManaged)
    else mergedSections.push(...missingManaged)
  }

  const finalTag = frSplitRaw.tags.at(-1) ?? exSplitRaw.tags.at(-1) ?? ''
  const headText = exParts.head.trim()
  const pieces = [
    ...(topAuthAudit ? [topAuthAudit] : []),
    ...(headText ? [headText] : []),
    ...mergedSections.map((s) => s.text.trimEnd()).filter(Boolean),
    ...(finalTag ? [finalTag] : []),
  ]
  const mergedBody = `${pieces.join('\n\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`
  const canonicalExisting = `${normExisting.replace(/\n{3,}/g, '\n\n').trimEnd()}\n`
  if (mergedBody === canonicalExisting) {
    return { body: normExisting, changed: false, skippedReason: 'unchanged' }
  }
  assertWellFormedMarkdownBody(mergedBody, 'PR 刷新正文', { baselineBody: normExisting })
  return { body: mergedBody, changed: true, skippedReason: null }
}

/**
 * 外部/他人 PR 正文只读归属守卫（单源供 `review-sync.mjs` 与 `flow-lifecycle-hooks.mjs` 共用）：
 * 命中外部 PR 标记、非己方 fork 远端或 `pr.author !== currentLogin` 时严格拒绝修改对方正文。
 */
export function canRefreshPrBodyByOwnership({ ledger = null, pr = null, currentLogin = null, targetRepo = null } = {}) {
  const taskId = String(ledger?.taskId ?? '').trim()
  const role = String(ledger?.role ?? '').trim().toLowerCase()
  if (ledger?.externalPr || ledger?.isExternalPr === true
    || role === 'inbound-external-pr'
    || String(ledger?.kind ?? '').trim().toLowerCase() === 'external-pr'
    || /^review-pr-/i.test(taskId)) {
    return { allowed: false, reason: 'external-pr-read-only' }
  }
  const headRepo = String(ledger?.headRepo ?? pr?.headRepo ?? pr?.headRepository?.nameWithOwner ?? pr?.head?.repo?.full_name ?? '').trim().toLowerCase()
  const cleanTarget = String(targetRepo ?? '').trim().toLowerCase()
  if (headRepo && cleanTarget && headRepo !== cleanTarget && role !== 'contributor-fork') {
    return { allowed: false, reason: 'external-fork-pr-read-only' }
  }
  const rawAuthor = typeof pr?.author === 'string'
    ? pr.author
    : (pr?.author?.login ?? pr?.author?.username ?? pr?.user?.login ?? pr?.user?.username ?? '')
  const prAuthor = String(rawAuthor ?? '').trim()
  const actorLogin = String(currentLogin ?? ledger?.account ?? '').trim()
  if (prAuthor && actorLogin && prAuthor.toLowerCase() !== actorLogin.toLowerCase()) {
    return { allowed: false, reason: 'pr-author-mismatch' }
  }
  return { allowed: true, reason: null }
}
