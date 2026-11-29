/**
 * doc-comments.mjs —— PR / Issue 协同评论结构化渲染器与唯一双层归属格式化原语。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），由 doc-templates.mjs / docs.mjs / shared.mjs 汇总导出。
 */

import { formatChangeRef, formatLinkedChangeLine, renderNarrativeField } from './collab-render.mjs'
import { formatArtifactEvidenceLines } from './empirical-artifacts.mjs'
import { formatRichIssueRefList } from './pr-selfcheck.mjs'
import { buildReviewComments, cleanMdCell, renderReviewSection } from './review-comment-render.mjs'

export { buildReviewComments, formatChangeRef, formatLinkedChangeLine, renderReviewSection }

const INTERNAL_CLI_CMD_RE = /`?node\s+["']?\.agents\/[^`\n]+`?/gi

function sanitizeExternalCommentText(text) {
  return String(text ?? '').replace(INTERNAL_CLI_CMD_RE, '对应工作流命令').trim()
}

const VALID_HANDLE_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/

function stripAttributionDecorations(raw) {
  return String(raw ?? '').replace(/<[^>]*>/g, '').trim().replace(/^`+|`+$/g, '').replace(/^@+/, '').trim()
}

/**
 * 唯一双层正交归属格式化原语（能力驱动，零平台名硬编码与正则黑名单）：
 * - 仅当 `verifiedPlatformLogin === true` 且后端能力支持（`capabilities?.mention === true || supportsMention === true`）
 *   且 `account` 符合 handle 规范时输出 `@account`；
 * - 其余非空 `account` 与任意 `agent` 一律反引号包裹，缺失则省略（绝不捏造 `@maintainer`）；两者皆空返回 `''`。
 */
export function formatAttribution({
  account = null,
  verifiedPlatformLogin = false,
  agent = null,
  supportsMention = false,
  capabilities = null,
} = {}) {
  const cleanAccount = stripAttributionDecorations(account)
  const cleanAgent = stripAttributionDecorations(agent)
  const canMention = Boolean(verifiedPlatformLogin === true && (supportsMention === true || capabilities?.mention === true))

  const accountPart = cleanAccount
    ? (canMention && VALID_HANDLE_RE.test(cleanAccount) ? `@${cleanAccount}` : `\`${cleanAccount}\``)
    : ''

  const isDuplicate = Boolean(cleanAccount && cleanAgent && cleanAccount.toLowerCase() === cleanAgent.toLowerCase())
  const agentPart = cleanAgent && !isDuplicate ? `\`${cleanAgent}\`` : ''

  if (accountPart && agentPart) return `${accountPart}（${agentPart}）`
  return accountPart || agentPart || ''
}

/** 渲染 `claim` / `takeover` / `release` 统一结构化评论（动态省略空归属与不适用字段）。 */
export function buildClaimComments({
  action = 'claim',
  taskId = null,
  account = null,
  verifiedPlatformLogin = false,
  agent = null,
  actor = null,
  actorDisplay = null,
  branch = null,
  previousActor = null,
  previousAccount = null,
  previousVerifiedPlatformLogin = false,
  previousAgent = null,
  reason = '',
  issues = [],
  issueContext = [],
  remoteTarget = null,
  prNumber = null,
  prUrl = null,
  prRefPrefix = '#',
  supportsMention = false,
  capabilities = null,
} = {}) {
  const normAction = ['claim', 'takeover', 'release'].includes(String(action).toLowerCase())
    ? String(action).toLowerCase()
    : 'claim'
  const headingMap = {
    claim: '### 认领任务',
    takeover: '### 接管认领',
    release: '### 释放认领',
  }
  const hasExplicitLayers = account !== null || agent !== null
  const actorText = String(actorDisplay ?? '').trim() || formatAttribution({
    account: hasExplicitLayers ? account : null,
    verifiedPlatformLogin: Boolean(verifiedPlatformLogin),
    agent: hasExplicitLayers ? agent : actor,
    supportsMention,
    capabilities,
  })
  const prevObj = (previousActor && typeof previousActor === 'object') ? previousActor : null
  const hasPrevLayers = previousAccount !== null || previousAgent !== null
  const prevText = prevObj
    ? formatAttribution({ ...prevObj, supportsMention, capabilities })
    : ((previousAccount || previousAgent || previousActor)
        ? formatAttribution({
            account: hasPrevLayers ? previousAccount : null,
            verifiedPlatformLogin: Boolean(previousVerifiedPlatformLogin),
            agent: hasPrevLayers ? previousAgent : previousActor,
            supportsMention,
            capabilities,
          })
        : '')

  const cleanTask = taskId ? String(taskId).trim() : ''
  const cleanBranch = branch ? String(branch).trim() : ''
  const cleanReason = reason ? String(reason).trim() : ''
  const issuesText = formatRichIssueRefList(issues, { issueContext, remoteTarget })

  const nextStepMap = {
    claim: '在隔离工作区完成实现、验证并提交待审。',
    takeover: '在既有分支继续完成修改、验证后更新同一 PR 提审。',
    release: '任务已恢复待认领状态，其他协作者可直接认领接手。',
  }

  const linkedChangeLine = formatLinkedChangeLine({ prNumber, prUrl, prRefPrefix })

  const issueLines = [
    headingMap[normAction],
    '',
    ...(actorText ? [`- **认领人**：${actorText}`] : []),
    ...(cleanTask ? [`- **任务**：\`${cleanTask}\``] : []),
    ...(cleanBranch ? [`- **分支**：\`${cleanBranch}\``] : []),
    ...(normAction === 'takeover' && prevText ? [`- **原认领人**：${prevText}`] : []),
    ...(linkedChangeLine ? [linkedChangeLine] : []),
    ...(cleanReason ? [`- **原因**：${cleanReason}`] : []),
    `- **下一步**：${nextStepMap[normAction]}`,
  ]

  const prLines = [
    headingMap[normAction],
    '',
    ...(actorText ? [`- **认领人**：${actorText}`] : []),
    ...(cleanTask ? [`- **任务**：\`${cleanTask}\``] : []),
    ...(cleanBranch ? [`- **分支**：\`${cleanBranch}\``] : []),
    ...(normAction === 'takeover' && prevText ? [`- **原认领人**：${prevText}`] : []),
    ...(issuesText ? [`- **关联 Issue**：${issuesText}`] : []),
    ...(cleanReason ? [`- **原因**：${cleanReason}`] : []),
    `- **下一步**：${nextStepMap[normAction]}`,
  ]

  return {
    issueCommentBody: issueLines.join('\n'),
    prCommentBody: prLines.join('\n'),
  }
}

function splitNarrativeLines(entries) {
  const inline = []
  const sections = []
  for (const [label, heading, text] of entries) {
    const rendered = renderNarrativeField(label, heading, text, '####')
    if (rendered.length === 1) inline.push(rendered[0])
    else if (rendered.length > 1) sections.push(...rendered, '')
  }
  return { inline, sections }
}

/** 渲染 `flow.mjs submit`（首次提审 / 同轮 HEAD 更新 / 返工更新）结构化多行评论（零平台名硬编码、零 `PR #null`、单次裸 `prUrl` 原生富展开）。 */
export function buildSubmitComments({
  isRework = false, isHeadUpdate = false, round = 1, shortHead = 'HEAD', actorDisplay = '', branch,
  verifiedCmd, prNumber = null, prUrl = null, prRefPrefix = '#', linkedIssues = [], issueContext = [], remoteTarget = null,
  recentRebuts = '', reworkSummary = '', note = '', artifacts = [], visual = null,
} = {}) {
  const cleanActor = String(actorDisplay ?? '').trim()
  const rawRework = String(reworkSummary ?? '').trim()
  const rawNote = String(note ?? '').trim()
  const cleanReworkSummary = sanitizeExternalCommentText(rawRework || rawNote)
  const cleanExtraReworkNote = (rawRework && rawNote && rawRework !== rawNote) ? sanitizeExternalCommentText(rawNote) : ''
  const cleanNote = sanitizeExternalCommentText(rawNote || rawRework)
  const artList = Array.isArray(artifacts) ? artifacts : []
  const artLines = artList.length > 0 ? formatArtifactEvidenceLines({ records: artList, visual }) : []
  const artBlock = artLines.length > 0 ? ['', '#### 最新实证附件与对比', ...artLines, ''] : []
  const issuesText = formatRichIssueRefList(linkedIssues, { issueContext, remoteTarget })
  const cleanPrUrl = String(prUrl ?? '').trim()
  const validPrNum = Number.isInteger(Number(prNumber)) && Number(prNumber) > 0 ? Number(prNumber) : null
  const prToken = formatChangeRef({ prNumber: validPrNum, prRefPrefix })
  const linkedChangeLine = formatLinkedChangeLine({ prNumber: validPrNum, prUrl: cleanPrUrl, prRefPrefix })
  const branchText = branch ? `\`${branch}\`` : '`HEAD`'
  const branchLine = `- **分支**：${branchText}（HEAD \`${shortHead}\`）`
  if (isRework && validPrNum) {
    const rwNarr = splitNarrativeLines([
      ['返工说明', '返工说明', cleanReworkSummary],
      ['补充说明', '补充说明', cleanExtraReworkNote],
    ])
    const prCommentBody = [
      `### 返工已提交（Round ${round} @ \`${shortHead}\`）`,
      '',
      ...(cleanActor ? [`- **实施人**：${cleanActor}`] : []),
      branchLine,
      `- **验证命令**：\`${verifiedCmd}\`（退出码 0）`,
      ...rwNarr.inline,
      ...(recentRebuts ? [`- **反驳与说明**：${recentRebuts}`] : []),
      ...(issuesText ? [`- **关联 Issue**：${issuesText}`] : []),
      ...rwNarr.sections,
      ...artBlock,
      `- **下一步**：请新建独立审查上下文复核 Round ${round}（更新同一 PR）。`,
    ].join('\n')
    const issueCommentBodyFor = () => [
      `### 返工已提交（Round ${round} @ \`${shortHead}\`）`,
      '',
      ...(cleanActor ? [`- **实施人**：${cleanActor}`] : []),
      branchLine,
      `- **验证命令**：\`${verifiedCmd}\`（退出码 0）`,
      ...rwNarr.inline,
      ...(recentRebuts ? [`- **反驳与说明**：${recentRebuts}`] : []),
      ...(linkedChangeLine ? [linkedChangeLine] : []),
      ...rwNarr.sections,
      ...artBlock,
      `- **下一步**：等待 Round ${round} 独立审查复核。`,
    ].join('\n')
    return { prCommentBody, issueCommentBodyFor }
  }
  const noteNarr = splitNarrativeLines([['补充说明', '补充说明', cleanNote]])
  if (!isRework && isHeadUpdate) {
    const heading = `### 提交更新（Round ${round} · HEAD 更新 @ \`${shortHead}\`）`
    const prCommentBody = [
      heading,
      '',
      ...(cleanActor ? [`- **实施人**：${cleanActor}`] : []),
      branchLine,
      `- **验证命令**：\`${verifiedCmd}\`（退出码 0）`,
      ...noteNarr.inline,
      ...(issuesText ? [`- **关联 Issue**：${issuesText}`] : []),
      ...noteNarr.sections,
      ...artBlock,
      `- **下一步**：请独立审查上下文按最新 HEAD \`${shortHead}\` 复核 Round ${round}。`,
    ].join('\n')
    const issueCommentBodyFor = () => [
      heading,
      '',
      ...(cleanActor ? [`- **实施人**：${cleanActor}`] : []),
      branchLine,
      `- **验证命令**：\`${verifiedCmd}\`（退出码 0）`,
      ...noteNarr.inline,
      ...(linkedChangeLine ? [linkedChangeLine] : []),
      ...noteNarr.sections,
      ...artBlock,
      `- **下一步**：等待 Round ${round} 独立审查复核（同轮 HEAD 已更新）。`,
    ].join('\n')
    return { prCommentBody, issueCommentBodyFor }
  }
  const prCommentBody = [
    `### 提交待审（Round 1 @ \`${shortHead}\`）`,
    '',
    ...(cleanActor ? [`- **实施人**：${cleanActor}`] : []),
    branchLine,
    `- **验证命令**：\`${verifiedCmd}\`（退出码 0）`,
    ...noteNarr.inline,
    ...(issuesText ? [`- **关联 Issue**：${issuesText}`] : []),
    ...noteNarr.sections,
    ...artBlock,
    '- **下一步**：请独立审查上下文执行双门核验与故障注入复核。',
  ].join('\n')
  const firstIssueHeading = cleanPrUrl
    ? `### 提交待审（@ \`${shortHead}\`）`
    : (prToken ? `### 提交待审 · 已提 ${prToken}（@ \`${shortHead}\`）` : `### 提交待审 · 分支 ${branchText}（@ \`${shortHead}\`）`)
  const issueCommentBodyFor = () => [
    firstIssueHeading,
    '',
    ...(cleanActor ? [`- **实施人**：${cleanActor}`] : []),
    branchLine,
    `- **验证命令**：\`${verifiedCmd}\`（退出码 0）`,
    ...noteNarr.inline,
    ...(linkedChangeLine ? [linkedChangeLine] : []),
    ...noteNarr.sections,
    ...artBlock,
    '- **下一步**：等待 Round 1 独立审查复核。',
  ].join('\n')
  return { prCommentBody, issueCommentBodyFor }
}

/** 渲染 `flow.mjs merge` 成功后的 PR 与关联 Issue 结构化收尾评论（零 `PR #null`，支持方言前缀与单次裸 `prUrl`）。 */
export function buildMergeComments({
  prNumber = null, prUrl = null, prRefPrefix = '#', branch, baseBranch, headSha = '', mergeCommit = '',
  reviewerId = null, reviewerDisplay = null,
  implementerDisplay = '', linkedIssues = [], issueContext = [], remoteTarget = null, humanApprovedReason = null,
  bypassed = [], mergeNotes = '', note = '',
} = {}) {
  const shortHead = headSha ? String(headSha).slice(0, 7) : ''
  const shortMerge = mergeCommit ? String(mergeCommit).slice(0, 7) : ''
  const issuesText = formatRichIssueRefList(linkedIssues, { issueContext, remoteTarget })
  const cleanImpl = String(implementerDisplay ?? '').trim()
  const cleanReviewer = String(reviewerDisplay ?? (reviewerId ? formatAttribution({ agent: reviewerId }) : '')).trim()
  const cleanMergeNote = sanitizeExternalCommentText(mergeNotes || note)
  const mergeNarr = splitNarrativeLines([['合并说明', '合并说明', cleanMergeNote]])
  const skipped = (Array.isArray(bypassed) ? bypassed : []).filter(Boolean)
  const cleanPrUrl = String(prUrl ?? '').trim()
  const branchText = branch ? `\`${branch}\`` : '`HEAD`'
  const prToken = formatChangeRef({ prNumber, prRefPrefix })
  const linkedChangeLine = formatLinkedChangeLine({ prNumber, prUrl: cleanPrUrl, prRefPrefix })
  const prTitlePart = cleanPrUrl ? branchText : (prToken || `分支 ${branchText}`)
  // 结论行要么写清是谁独立复核放的，要么写清人类凭什么放行、逐条列出被绕过的项。
  // 「门禁检查通过」这种不带主语的结论什么也没说：既没说谁判的，也没说绕过了什么。
  const conclusion = (suffix) => {
    if (cleanReviewer) return `- **审查人**：${cleanReviewer}（独立复核通过${suffix}，fail: 无）`
    const parts = [`- **门禁结论**：人类签字放行${suffix}`]
    if (humanApprovedReason) parts.push(`- **放行理由**：${humanApprovedReason}`)
    parts.push(skipped.length > 0 ? `- **被绕过项**：${skipped.join('、')}` : '- **被绕过项**：无（逐条核对通过）')
    return parts.join('\n')
  }
  const prCommentBody = [
    `### 已合并（${prTitlePart} -> \`${baseBranch}\`）`,
    '',
    conclusion(''),
    ...(shortMerge ? [`- **合并提交**：\`${shortMerge}\``] : []),
    cleanImpl
      ? `- **来源分支 / 实施人**：${branchText}${shortHead ? ` @ \`${shortHead}\`` : ''} · ${cleanImpl}`
      : `- **来源分支**：${branchText}${shortHead ? ` @ \`${shortHead}\`` : ''}`,
    ...mergeNarr.inline,
    ...(issuesText ? [`- **关联 Issue**：${issuesText}`] : []),
    ...mergeNarr.sections,
    '- **下一步**：核对待清理 Worktree 与分支清单，经维护者确认后执行清理收尾。',
  ].join('\n')
  const issueHeading = cleanPrUrl
    ? `### 已合并（${branchText} -> \`${baseBranch}\`）`
    : (prToken ? `### 已合并 · ${prToken}（${branchText} -> \`${baseBranch}\`）` : `### 已合并 · 分支 ${branchText}（-> \`${baseBranch}\`）`)
  const issueCommentBody = [
    issueHeading,
    '',
    conclusion('并合并'),
    ...(shortMerge ? [`- **合并提交**：\`${shortMerge}\``] : []),
    ...(cleanImpl ? [`- **实施人**：${cleanImpl}`] : []),
    ...mergeNarr.inline,
    ...(linkedChangeLine ? [linkedChangeLine] : []),
    ...mergeNarr.sections,
    '- **下一步**：主干已更新，按收尾清单清理工作区。',
  ].join('\n')
  return { prCommentBody, issueCommentBody }
}

/** 渲染 E2E 升级工单随主分支合并自动关闭的结构化多行 Markdown 评论。 */
export function buildEscalatedResolvedComment({
  taskId = null,
  baseBranch = 'main',
  prNumber = null,
  prUrl = null,
  prRefPrefix = '#',
  branch = null,
  mergeNotes = '',
  note = '',
} = {}) {
  const cleanTask = String(taskId ?? '').trim()
  const cleanBase = String(baseBranch ?? 'main').trim() || 'main'
  const cleanBranch = String(branch ?? '').trim()
  const linkedChangeLine = formatLinkedChangeLine({ prNumber, prUrl, prRefPrefix })
  const cleanMergeNote = sanitizeExternalCommentText(mergeNotes || note)
  const mergeNarr = splitNarrativeLines([['合并说明', '合并说明', cleanMergeNote]])
  return [
    `### 升级工单已随合并解决（-> \`${cleanBase}\`）`,
    '',
    ...(cleanTask ? [`- **关联任务**：\`${cleanTask}\``] : []),
    ...(cleanBranch ? [`- **来源分支**：\`${cleanBranch}\``] : []),
    ...(linkedChangeLine ? [linkedChangeLine] : []),
    ...mergeNarr.inline,
    ...mergeNarr.sections,
    '- **处理结果**：关联变更已合入目标分支，自动关闭本升级工单并移除滞留状态标签。',
  ].join('\n')
}

const INTAKE_DECISION_LABELS = Object.freeze({
  accept: '接收进入规划/审查（ACCEPT）',
  reject: '拒绝关闭（REJECT）',
  defer: '暂缓排期（DEFER）',
  'merge-duplicate': '重复提案关闭（MERGE-DUPLICATE）',
  'needs-info': '需补充信息（NEEDS-INFO）',
})

/** 渲染 `flow.mjs intake` 三段式评论（结构化决策头 + AI 自由人话段 + 隐藏 `pf-state` 锚点），兼容三类后端。 */
export function buildIntakeDecisionComments({
  targetType = 'issue',
  targetNumber = null,
  prUrl = null,
  prRefPrefix = '#',
  decision = 'accept',
  reason = '',
  summary = '',
  rationale = '',
  humanExplanation = '',
  duplicateOf = null,
  dimensions = [],
  labels = [],
  featureRef = null,
  tddRefs = [],
  duplicates = [],
  rollbackHint = '',
  applied = false,
  closed = false,
  account = null,
  verifiedPlatformLogin = false,
  agent = null,
  supportsMention = false,
  capabilities = null,
  actor = null,
  actorDisplay = null,
  statePayload = null,
} = {}) {
  const kindLabel = targetType === 'pr' ? 'PR' : 'Issue'
  const refLabel = targetType === 'pr'
    ? (formatChangeRef({ prNumber: targetNumber, prUrl, prRefPrefix }) || kindLabel)
    : (targetNumber != null ? `Issue #${targetNumber}` : kindLabel)
  const decisionTitle = INTAKE_DECISION_LABELS[decision] ?? String(decision).toUpperCase()
  const normDupOf = duplicateOf ? String(duplicateOf).replace(/^#/, '').trim() : null
  const hasExplicitLayers = account !== null || agent !== null
  const resolvedActorDisplay = String(actorDisplay ?? '').trim() || formatAttribution({
    account: hasExplicitLayers ? account : null,
    verifiedPlatformLogin: Boolean(verifiedPlatformLogin),
    agent: hasExplicitLayers ? agent : actor,
    supportsMention,
    capabilities,
  })
  const cleanAccount = account ? String(account).trim() : null
  const cleanAgent = agent ? String(agent).trim() : null
  const stateActor = cleanAgent || cleanAccount || (actor ? String(actor).trim() : null) || null

  const payload = statePayload && typeof statePayload === 'object'
    ? statePayload
    : {
        kind: 'intake',
        targetType,
        targetNumber,
        decision,
        labels: Array.isArray(labels) ? labels : [],
        applied: Boolean(applied),
        closed: Boolean(closed),
        ...(featureRef ? { featureRef } : {}),
        ...(normDupOf ? { duplicateOf: normDupOf } : {}),
        ...(cleanAccount ? { account: cleanAccount, verifiedPlatformLogin: Boolean(verifiedPlatformLogin) } : {}),
        ...(cleanAgent ? { agent: cleanAgent } : {}),
        ...(stateActor ? { actor: stateActor } : {}),
      }
  const stateTag = `<!-- pf-state:${JSON.stringify(payload)} -->`

  const lines = [
    `### 业务分诊结论 · ${decisionTitle}（${refLabel}）`,
    '',
    ...(resolvedActorDisplay ? [`- **分诊人**：${resolvedActorDisplay}`] : []),
    `- **分诊判定**：\`${decision}\``,
    `- **处理方式**：${applied ? (closed ? '已执行打标并关闭' : '已执行评论与打标') : '仅预演评估（未执行远端写操作）'}`,
    ...(labels.length > 0 ? [`- **建议/已贴标签**：${labels.map((l) => `\`${l}\``).join('、')}`] : []),
    ...(normDupOf ? [`- **重复指向**：#${normDupOf}`] : []),
    ...(featureRef ? [`- **关联特性锚点**：\`${featureRef}\``] : []),
    ...(tddRefs.length > 0 ? [`- **契约定位依据**：${tddRefs.map((r) => `\`${r}\``).join('、')}`] : []),
    ...(duplicates.length > 0 ? [`- **历史相似条目**：${duplicates.map((d) => (typeof d === 'string' ? `\`${d}\`` : `\`${d.ref ?? d.path ?? d.title}\``)).join('、')}`] : []),
  ]

  if (Array.isArray(dimensions) && dimensions.length > 0) {
    lines.push('', '| 评估维度 | 结果 | 依据摘要 |', '| --- | --- | --- |')
    for (const d of dimensions) {
      lines.push(`| ${cleanMdCell(d.name ?? d.id)} | ${cleanMdCell(d.status ?? 'ok')} | ${cleanMdCell(d.detail ?? d.evidence ?? '-')} |`)
    }
  }

  lines.push('', '#### 说明与后续指引', '')
  const narrative = String(rationale || humanExplanation || reason || summary || '已完成五维业务边界与契约核对。').trim()
  lines.push(narrative)
  if (rollbackHint) {
    lines.push('', `- **撤销与恢复路径**：${sanitizeExternalCommentText(rollbackHint)}`)
  }
  lines.push('', stateTag)

  const commentBody = lines.join('\n')
  const delegatedPayload = {
    action: closed ? (targetType === 'pr' ? 'close-pr' : 'close-issue') : 'comment',
    targetType,
    targetNumber,
    decision,
    labels: Array.isArray(labels) ? labels : [],
    ...(normDupOf ? { duplicateOf: normDupOf } : {}),
    commentBody,
    statePayload: payload,
    ...(rollbackHint ? { rollbackHint } : {}),
  }
  return {
    commentBody,
    stateTag,
    statePayload: payload,
    delegatedPayload,
    summaryLine: `${refLabel}: ${decision}${reason ? ` (${reason})` : ''}`,
  }
}

/** 渲染 `flow.mjs close` / `flow.mjs issue close` 的结构化关单/归并评论（含 `pf-state` 锚点）。 */
export function buildIssueCloseComment({
  issueNumber = null,
  reason = '',
  intoIssue = null,
  taskId = null,
  actorDisplay = '',
  account = null,
  verifiedPlatformLogin = false,
  agent = null,
  supportsMention = false,
  capabilities = null,
  statePayload = null,
} = {}) {
  const num = Number(issueNumber)
  const issueLabel = Number.isInteger(num) && num > 0 ? `#${num}` : '工单'
  const intoNum = Number(intoIssue)
  const hasInto = Number.isInteger(intoNum) && intoNum > 0
  const cleanReason = String(reason ?? '').trim()
  const cleanTask = taskId ? String(taskId).trim() : ''
  const cleanActor = String(actorDisplay ?? '').trim() || formatAttribution({
    account, verifiedPlatformLogin: Boolean(verifiedPlatformLogin), agent, supportsMention, capabilities,
  })
  const payload = (statePayload && typeof statePayload === 'object') ? statePayload : {
    kind: 'issue-close',
    action: hasInto ? 'consolidate' : 'close',
    ...(Number.isInteger(num) && num > 0 ? { issue: num } : {}),
    ...(hasInto ? { into: intoNum } : {}),
    ...(cleanTask ? { taskId: cleanTask } : {}),
    ...(cleanReason ? { reason: cleanReason } : {}),
    ...(agent ? { agent: String(agent).trim() } : {}),
  }
  const stateTag = `<!-- pf-state:${JSON.stringify(payload)} -->`
  const heading = hasInto ? `### 工单归并关闭（${issueLabel} -> #${intoNum}）` : `### 工单结构化关闭（${issueLabel}）`
  const bodyWithoutTag = [
    heading,
    '',
    ...(cleanActor ? [`- **操作人**：${cleanActor}`] : []),
    ...(cleanTask ? [`- **关联任务**：\`${cleanTask}\``] : []),
    ...(hasInto ? [`- **归并目标**：#${intoNum}`] : []),
    `- **关闭原因**：${cleanReason || '已完成处理并关闭'}`,
    `- **下一步**：${hasInto ? `后续追踪与讨论统一收口至 #${intoNum}。` : '如需重新开启可补充复现事实并重开本工单。'}`,
  ].join('\n')
  return { commentBody: `${bodyWithoutTag}\n\n${stateTag}`, bodyWithoutTag, stateTag, statePayload: payload }
}
