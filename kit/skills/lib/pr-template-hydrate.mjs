/**
 * pr-template-hydrate.mjs —— PR 可读标题提取与 `.github/pull_request_template.md` 实证回填。
 *
 * 从 workflow-helpers.mjs 拆出以严守单文件 <= 800 行红线，严格零第三方依赖（仅 Node 18+ 内置模块）。
 */

import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { assertNoAsciiControlChars } from './cli.mjs'
import { projectCriteriaLifecycleState, renderCriteriaProgressChecklist, truncateAtSemanticBoundary } from './collab-render.mjs'
import { extractCriteria } from './criteria-lock.mjs'
import { parseDocFrontmatter } from './doc-frontmatter.mjs'
import { evaluateMasterPrdClosureState } from './doc-substantive.mjs'
import { evaluateObservationSubstance, formatArtifactEvidenceLines } from './empirical-artifacts.mjs'
import { formatWorkTitle } from './escalation.mjs'
import { posixPath, readTextSafe } from './git.mjs'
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
import { PR_TEMPLATE_DIRS, PR_TEMPLATE_PATHS } from './platform-registry.mjs'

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
  const lines = clean.split('\n')
  let inFence = false
  let capturing = false
  const buf = []
  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) { inFence = !inFence; if (capturing) buf.push(line); continue }
    if (!inFence && /^##\s+/.test(line)) {
      if (capturing) break
      const title = line.replace(/^##\s+/, '').trim()
      if (headingPatterns.some((re) => re.test(title))) capturing = true
      continue
    }
    if (capturing) buf.push(line)
  }
  return buf.join('\n').trim()
}

const EMPTY_PARENT_LABEL_RE = /^(?:\*\*[^*\n]+\*\*|__[^_\n]+__|[^:`\n]{2,40})\s*[:：]\s*$/

function extractMeaningfulBullets(text, maxItems = 4) {
  if (!text) return []
  const lines = stripHtmlCommentsOutsideFences(text).split('\n')
  const out = []
  let inFence = false
  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) { inFence = !inFence; continue }
    if (inFence) continue
    const t = line.trim()
    if (!t || /^#/.test(t) || /^\|/.test(t) || /^[-*_]{3,}$/.test(t)) continue
    const cleaned = t.replace(/^(?:[-*]|\d+\.)\s+(?:\[[ xX]\]\s*)?/, '').trim()
    if (cleaned.length < 4 || EMPTY_PARENT_LABEL_RE.test(cleaned)) continue
    if (/^(?:\*\*)?在合并之前写完/.test(cleaned) || /待实施后补全|TBD|FIXME/i.test(cleaned)) continue
    out.push(truncateAtSemanticBoundary(cleaned, 180))
    if (out.length >= maxItems) break
  }
  return out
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
  const lines = [
    `## ${LATEST_REVIEW_STATUS_HEADING}`,
    '',
    `- **当前状态**：${stateText}`,
    ...(shortHead ? [`- **最新 HEAD**：\`${shortHead}\``] : []),
    ...(cleanReviewer ? [`- **最新审查人**：${cleanReviewer}`] : []),
    ...(cleanSummary ? [`- **审查结论**：${cleanSummary}`] : []),
    ...(cleanRework ? [`- **返工说明**：${cleanRework}`] : []),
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
export function buildVerificationEvidenceSection({ evidence, ledger, shortHead, visualFilesChanged = [], visualVerifiedOnHead = false }) {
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
    visual: buildVisualEvidenceView({ evidence, ledger, visualFilesChanged, visualVerifiedOnHead }),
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
function buildVisualEvidenceView({ evidence, ledger, visualFilesChanged = [], visualVerifiedOnHead = false }) {
  const uiFiles = (Array.isArray(visualFilesChanged) ? visualFilesChanged : [])
    .map((f) => posixPath(String(f ?? '')).trim()).filter(Boolean).sort()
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

const DOC_SYNC_FILE_RE = /^(?:README(?:\.[A-Za-z-]+)?\.md|AGENTS\.md|CONTRIBUTING\.md|RELEASING\.md|CHANGELOG\.md|ARCHITECTURE\.md|SKILL\.md|docs\/.*\.md|references\/.*\.md)$/i
const FIXTURE_OR_TEST_FILE_RE = /(?:^|\/)(?:fixtures(?:-[^/]+)?\.[^/]+|injections-data(?:-[^/]+)?\.[^/]+|[^/]*coverage[^/]*\.[^/]+|[^/]+\.(?:test|spec)\.[^/]+|[^/]+_test\.[^/]+|test_[^/]+\.[^/]+)$/i

function formatFileSample(list, limit = 3, unit = '项') {
  const shown = list.slice(0, limit).map((f) => `\`${f}\``).join('、')
  return list.length > limit ? `${shown} 等 ${list.length} ${unit}` : shown
}

function collectPassedGateLabels(evidence, ledger, verifyPassed) {
  const gates = evidence?.gates && typeof evidence.gates === 'object' ? evidence.gates : null
  const labelMap = { gate: 'merge-gate', full: 'full-test', smoke: 'smoke-verify', quick: 'quick-test', docStatic: 'doc-static' }
  const out = []
  if (gates) {
    for (const key of ['gate', 'full', 'smoke', 'quick', 'docStatic']) {
      const g = gates[key]
      if (!g || g.status === 'skipped-explicit-none') continue
      if (g.exitCode === 0 && g.ok !== false && g.succeeded !== false) out.push(labelMap[key] ?? key)
    }
  }
  if (out.length === 0 && verifyPassed) {
    const mode = String(ledger?.verifiedMode ?? '').trim()
    out.push(labelMap[mode] ?? (mode || 'verify'))
  }
  return out
}

function updateChecklistByEvidence(md, {
  verifyPassed, finalized, hasNoSecrets, shortHead = 'HEAD',
  changedFiles = [], evidence = null, policy = null, ledger = null,
}) {
  const normFiles = (Array.isArray(changedFiles) ? changedFiles : []).map((f) => posixPath(String(f ?? '')).trim()).filter(Boolean)
  const passedGates = collectPassedGateLabels(evidence, ledger, verifyPassed)
  const gateWeakened = Boolean(
    policy?.gateWeakened
    || (Array.isArray(policy?.gateWeakeningFindings) && policy.gateWeakeningFindings.length > 0),
  )
  const touchedDocs = normFiles.filter((f) => DOC_SYNC_FILE_RE.test(f))
  const touchedFixtures = normFiles.filter((f) => FIXTURE_OR_TEST_FILE_RE.test(f))
  const archivedDocs = [...new Set([
    ledger?.archivedPrdFile,
    ledger?.archivedSpecFile,
    ledger?.archivedTodoFile,
    ...normFiles.filter((f) => f.startsWith('docs/archive/')),
  ].filter(Boolean))]
  const caseType = Number(ledger?.caseType ?? 3)

  const rewriteSelfCheckLine = (full, label) => {
    const t = String(label).trim()
    if (/(?:弱化.*门禁|跳过测试|weaken.*gate|skip.*test)/i.test(t)) {
      if (gateWeakened) return `- [ ] ${t}（检出疑似弱化门禁或跳过测试项，须人工审阅确认）`
      if (verifyPassed) return `- [x] ${t}（静态扫描未检出弱化门禁或跳过测试）`
      return full
    }
    if (/(?:双向夹具|正反双向|fixtures|coverage|单测|回归测试|test\s+cases?)/i.test(t)) {
      if (touchedFixtures.length > 0) return `- [x] ${t}（已补/更新：${formatFileSample(touchedFixtures, 3, '项')}）`
      return full
    }
    if (/(?:敏感|凭据|密钥|本机路径|\b(?:secrets?|credentials?|tokens?|keys?)\b)/i.test(t)) {
      if (!hasNoSecrets) return full
      const archNote = archivedDocs.length > 0
        ? `已归档：${formatFileSample(archivedDocs, 3, '份')}`
        : (caseType <= 2 ? `Case ${caseType} 无规划文档归档` : (finalized ? '已完成归档同步' : '待归档同步'))
      const checked = archivedDocs.length > 0 || caseType <= 2 || finalized
      return `${checked ? '- [x]' : '- [ ]'} ${t}（${archNote}；静态卫生校验 0 阻塞）`
    }
    if (/(?:验证|测试|门禁|构建|全绿|通过|\b(?:test|tests|verify|verified|check|checks|gate|build|ci|lint|pass|passed|green)\b)/i.test(t)) {
      if (!verifyPassed) return full
      return `- [x] ${t}（已实证：${passedGates.join(' / ')} 退出码 0 @ \`${shortHead}\`）`
    }
    if (/(?:文档|Todo|SPEC|README|TDD|AGENTS|归档|\b(?:docs?|documentation|spec|todo|readme|tdd|archived?|changelog)\b)/i.test(t)) {
      if (touchedDocs.length > 0) return `- [x] ${t}（已同步：${formatFileSample(touchedDocs, 4, '份')}）`
      if (finalized && archivedDocs.length > 0) return `- [x] ${t}（已归档：${formatFileSample(archivedDocs, 3, '份')}）`
      if (finalized) return `- [x] ${t}（已完成核对与归档）`
      return full
    }
    return full
  }

  const { head, sections } = splitSections(md)
  if (sections.length === 0) return md
  const nextSections = sections.map((sec) => {
    if (classifyManagedHeading(sec.heading) !== 'selfCheck') return sec.text
    return scanLines(sec.text).map((info) => {
      if (info.inFence) return info.raw
      const m = /^- \[ \] (.+)$/.exec(info.line)
      return m ? rewriteSelfCheckLine(info.line, m[1]) : info.raw
    }).join('\n')
  })
  return (sections[0].start > 0 ? [head, ...nextSections] : nextSections).join('\n')
}

function dedupRawBodyIssueRefs(rawBody, knownIssueNums = []) {
  const seen = new Set(knownIssueNums.map(Number).filter((n) => Number.isInteger(n) && n > 0))
  const out = []
  for (const line of String(rawBody ?? '').replace(/\r\n/g, '\n').split('\n')) {
    const m = /^\s*(?:fixes|closes|resolves|part\s+of)\s+#(\d+)\s*$/i.exec(line)
    if (m) {
      const n = Number(m[1])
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
  includeLatestStatus = false,
  latestStatusPhase = '',
  round = 1,
  reworkSummary = '',
  criteriaStage = '',
  criteriaProjection = null,
} = {}) {
  if (rawBody) assertNoAsciiControlChars(String(rawBody), 'PR rawBody')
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
  const keepOpenMasterIssue = (n) => {
    if (ledger?.planBootstrap === true) return true
    if (!masterClosure?.applies || !masterClosure?.isMasterPrd) return false
    if (masterClosure.state === 'ready-auto-close' || masterClosure.state === 'already-archived') return false
    return Number(n) === prdIssueNum
  }
  const uniqueLinkedIssues = [...new Set(
    (ledger?.linkedIssues ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0),
  )]
  const fixesLine = uniqueLinkedIssues
    .map((n) => (keepOpenMasterIssue(n) ? `Part of #${n}` : `Fixes #${n}`))
    .join('\n') || '无（独立变更任务）'
  const bootstrapDocs = ledger?.planBootstrap
    ? (Array.isArray(changedFiles) ? changedFiles.filter((f) => /^docs\/(?:prd|specs|todo)\/.*\.md$/.test(posixPath(f))) : [])
    : []
  const docLinks = [...new Set([specRel, todoRel, prdRel, ...bootstrapDocs].filter(Boolean))]
  const docSummary = docLinks.length > 0 ? docLinks.map((p) => `\`${p}\``).join('、') : `无（Case ${ledger?.caseType ?? 3}）`
  const pfTag = `<!-- pf-state:${JSON.stringify({ taskId, action: 'pr-body', branch: ledger?.branch ?? null, headSha: currentHead || null })} -->`
  const readableTitle = resolveReadablePrTitle(repoRoot, ledger)

  const docByKind = { prd: prdText, spec: specText, todo: todoText }
  const orderedTexts = resolvePrimaryPlanDocOrder(ledger).map((k) => docByKind[k]).filter(Boolean)
  const primaryGoalDoc = orderedTexts[0] ?? ''
  const specGoalBullets = extractMeaningfulBullets(extractMarkdownSectionText(primaryGoalDoc, [/(?:目标|范围|概述|要解决的问题|背景|产品目标|summary|overview|goal|motivation|background|context|problem)/i]), 3)
  const todoOutcomeBullets = ledger?.planBootstrap === true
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
  const resolvedStage = criteriaStage || (ledger?.status === 'merged' ? 'merged' : (ledger?.reviewPassed === true ? 'review_passed' : (latestStatusPhase === 'rework-submit' ? 'reworked' : 'submitted')))
  const criteriaProj = criteriaProjection ?? projectCriteriaLifecycleState({ stage: resolvedStage, criteria: primaryCriteria, round, headSha: currentHead })
  const criteriaProgress = renderCriteriaProgressChecklist(criteriaProj)
  const effectiveImpl = String(implementerDisplay ?? actorDisplay ?? '').trim()
  const implFragment = effectiveImpl ? `，实施人：${effectiveImpl}` : ''
  const summaryText = [
    `- **${readableTitle}**（任务 \`${taskId}\`${implFragment}，涉及 ${changedFiles.length} 个文件）`,
    ...todoOutcomeBullets.map((b) => `- ${b}`),
    ...(todoOutcomeBullets.length === 0 ? effectiveGoalBullets.map((b) => `- ${b}`) : []),
    ...(criteriaProgress.block ? ['', `- **验收进度**：${criteriaProgress.summaryLine}`, '', criteriaProgress.block] : []),
  ].join('\n')
  const whyText = effectiveGoalBullets.length > 0
    ? effectiveGoalBullets.slice(0, 2).map((b) => `- ${b}`).join('\n')
    : `- 完成任务 \`${taskId}\` 并对齐工程契约与文档。`
  const basisText = [
    `- 档位与风险：Case ${ledger?.caseType ?? 3} / risk=\`${policy?.riskTier ?? 'medium'}\``,
    `- 分支与隔离：\`${ledger?.branch ?? 'unknown'}\`（${ledger?.worktreePath ?? 'branch'}）`,
    `- 关联文档：${docSummary}`,
  ].join('\n')
  const riskLines = [
    `- 风险等级：\`${policy?.riskTier ?? 'medium'}\`（变更文件 ${changedFiles.length} 个）`,
    policy?.highRiskHits?.length ? `- 命中高风险路径：${formatFileSample(policy.highRiskHits, 6, '项')}` : null,
    policy?.oneWayBoundaryHits?.length ? `- 触及 one-way 边界：${formatFileSample(policy.oneWayBoundaryHits, 6, '项')}` : null,
  ].filter(Boolean).join('\n')
  const verifyText = buildVerificationEvidenceSection({ evidence, ledger, shortHead, visualFilesChanged, visualVerifiedOnHead })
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
        visual: buildVisualEvidenceView({ evidence, ledger, visualFilesChanged, visualVerifiedOnHead }),
      }).trimEnd()
    : ''
  const tplPath = resolvePrTemplatePath(repoRoot)
  const tplRaw = tplPath ? readTextSafe(tplPath) : null
  if (!tplRaw) {
    // 兜底正文用与模板同一份标题常量分段：模板缺段时不该另起一套说法。
    const fallbackRendered = [
      `## ${PR_SECTION_TITLES.summary}`, '', summaryText,
      '', `## ${PR_SECTION_TITLES.why}`, '', whyText,
      '', `## ${PR_SECTION_TITLES.issues}`, '', fixesLine,
      '', `## ${PR_SECTION_TITLES.impact}`, '', riskLines,
      '', `## ${PR_SECTION_TITLES.verify}`, '', verifyText,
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
    [['关联 Issue 与文档', /^(?:related\s+issues?\s*(?:&|and)\s*docs?)$/i], `${fixesLine}\n- 关联文档：${docSummary}`],
    [['关联 Issue', /^(?:related\s+issues?|issues?|linked\s+issues?)$/i], fixesLine],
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
      '', `## ${PR_SECTION_TITLES.issues}`, '', fixesLine,
      '', `## ${PR_SECTION_TITLES.verify}`, '', verifyText,
      ...(cleanRawBody ? ['', cleanRawBody] : []),
    ].join('\n')
    body = `${body.trimEnd()}\n\n${fallbackAppend}`
  } else if (cleanRawBody && !body.includes(cleanRawBody)) {
    body = `${body.trimEnd()}\n\n${cleanRawBody}`
  }
  body = updateChecklistByEvidence(body, {
    verifyPassed,
    finalized: Boolean(ledger?.finalized),
    hasNoSecrets: verifyPassed,
    shortHead,
    changedFiles,
    evidence,
    policy,
    ledger,
  })
  const bodyWithLatest = latestSection
    ? (() => {
        const rep = replaceSectionIfPresent(body, [LATEST_REVIEW_STATUS_HEADING], latestSection.split('\n').slice(2).join('\n'))
        return rep.matched ? rep.text : `${body.trimEnd()}\n\n${latestSection}`
      })()
    : body
  const rendered = `${bodyWithLatest.replace(/\n{3,}/g, '\n\n').trimEnd()}\n\n${pfTag}\n`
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

function checklistItemKey(line) {
  const m = /^(\s*[-*]\s+)\[([ xX])\]\s+(.+)$/.exec(line)
  if (!m) return null
  const label = m[3].replace(/（(?:已实证|已同步|已补\/更新|已归档|静态扫描|检出疑似|Case\s+\d+|已完成|待归档)[^）]*）\s*$/, '').trim()
  return { prefix: m[1], checked: m[2].toLowerCase() === 'x', label, raw: line }
}

function mergeSelfCheckSection(existingSecText, freshSecText) {
  const exLines = String(existingSecText ?? '').replace(/\r\n/g, '\n').split('\n')
  const frLines = String(freshSecText ?? '').replace(/\r\n/g, '\n').split('\n')
  const exHeading = exLines[0] || frLines[0] || `## ${PR_SECTION_TITLES.selfCheck}`
  const existingChecked = new Map()
  const existingExtras = []
  const freshKeys = new Set()
  for (const l of frLines.slice(1)) {
    const parsed = checklistItemKey(l)
    if (parsed) freshKeys.add(parsed.label)
  }
  for (const l of exLines.slice(1)) {
    const parsed = checklistItemKey(l)
    if (!parsed) continue
    if (parsed.checked) existingChecked.set(parsed.label, l)
    if (!freshKeys.has(parsed.label)) existingExtras.push(l)
  }
  const out = [exHeading]
  for (const l of frLines.slice(1)) {
    const parsed = checklistItemKey(l)
    if (parsed && !parsed.checked && existingChecked.has(parsed.label)) {
      out.push(existingChecked.get(parsed.label))
    } else {
      out.push(l)
    }
  }
  if (existingExtras.length > 0) {
    while (out.length > 1 && out[out.length - 1].trim() === '') out.pop()
    out.push(...existingExtras)
  }
  return out.join('\n').trimEnd()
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

  const exSplitRaw = extractPfStateTagsOutsideFences(normExisting)
  const frSplitRaw = extractPfStateTagsOutsideFences(normFresh)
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
