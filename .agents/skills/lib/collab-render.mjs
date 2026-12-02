/**
 * collab-render.mjs —— PR / MR / Issue 单源协同渲染纯函数叶模块。
 *
 * 零内部依赖、零外部依赖（0 import，天然保证 SCC = 0），统一收口：
 * - `formatChangeRef` / `formatLinkedChangeLine`：五远端变更引用（裸 prUrl > 方言 #N/!N > 分支名，严禁 `PR #N` / `PR #null`）与独立 `关联 PR` / `关联 MR` 行；
 * - `sanitizeLosslessCell` / `renderLosslessCriteriaTable`：两态（progress / review）无损条款表与原生 `<details>` 折叠；
 * - `formatStructuredCritique`：结构化解析 `plan_critique` 元数据；
 * - `truncateAtSemanticBoundary`：句末/分句语义截断（绝不截断行内代码反引号与 Markdown 链接）。
 */

/** 唯一变更引用原语：优先单次裸 URL，其次方言前缀编号（#N / !N），最后回退分支名。 */
export function formatChangeRef({
  prNumber = null,
  prUrl = null,
  prRefPrefix = '#',
  branch = null,
} = {}) {
  const cleanUrl = String(prUrl ?? '').trim()
  if (cleanUrl) return cleanUrl
  const num = Number(prNumber)
  if (Number.isInteger(num) && num > 0) {
    const prefix = String(prRefPrefix ?? '#').trim() || '#'
    return `${prefix}${num}`
  }
  const cleanBranch = String(branch ?? '').trim()
  if (cleanBranch) return `分支 \`${cleanBranch}\``
  return ''
}

/** 唯一独立变更关联行原语：方言前缀 `!` 输出 `- **关联 MR**：${ref}`，其余输出 `- **关联 PR**：${ref}`；无有效引用返回空串，行尾零紧贴标点。 */
export function formatLinkedChangeLine({
  prNumber = null,
  prUrl = null,
  prRefPrefix = '#',
} = {}) {
  const ref = formatChangeRef({ prNumber, prUrl, prRefPrefix })
  if (!ref) return ''
  const label = String(prRefPrefix ?? '#').trim() === '!' ? '关联 MR' : '关联 PR'
  return `- **${label}**：${ref}`
}

/** 双形态自由叙事渲染单源：单行输出紧凑列表项，多行输出独立标题小节（供评论与 PR 最新状态共用）。 */
export function renderNarrativeField(label, heading, text, headingPrefix = '####') {
  const clean = String(text ?? '').replace(/\r\n/g, '\n').trim()
  if (!clean) return []
  if (!clean.includes('\n')) return [`- **${label}**：${clean}`]
  const prefix = String(headingPrefix ?? '####').trim() || '####'
  return ['', `${prefix} ${heading || label}`, '', clean]
}

/** 无损安全化 Markdown 表格单元格：仅折行并转义未转义竖线，零字符硬截断。 */
export function sanitizeLosslessCell(raw) {
  return String(raw ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/(?<!\\)\|/g, '\\|')
    .trim()
}

function compareCriterionId(a, b) {
  const ma = /^C(\d+)$/i.exec(a)
  const mb = /^C(\d+)$/i.exec(b)
  if (ma && mb) return Number(ma[1]) - Number(mb[1])
  return a.localeCompare(b)
}

function wrapDetailsTable(summaryText, tableLines) {
  return [
    '<details>',
    `<summary>${summaryText}</summary>`,
    '',
    ...tableLines,
    '',
    '</details>',
  ].join('\n')
}

/**
 * 原生验收复选框单源渲染器（兼容 `(critList, opts)` 与 `{ criteria, ... }` 两种调用方式）：
 * - 输出原生 `- [ ] C1: ...` / `- [x] C1: ...`（零字符截断，折叠多行为空格）；
 * - 超过阈值或 `forceFold === true` 时折入前后留空行的 `<details>` 块。
 */
export function renderCriteriaProgressChecklist(input = [], opts = {}) {
  const isObjArg = Boolean(input && !Array.isArray(input) && typeof input === 'object')
  if (isObjArg && Array.isArray(input.rows) && typeof input.checklistBlock === 'string') {
    const doneCount = input.rows.filter((r) => Boolean(r?.checkboxChecked)).length
    return {
      doneCount,
      total: input.rows.length,
      folded: Boolean(input.folded),
      summaryLine: input.summaryLine,
      lines: Array.isArray(input.checklistLines) ? input.checklistLines : [],
      block: input.checklistBlock,
    }
  }
  const rawList = Array.isArray(input) ? input : (Array.isArray(input?.criteria) ? input.criteria : [])
  const cfg = isObjArg ? input : (opts && typeof opts === 'object' ? opts : {})
  const foldRowThreshold = Number.isFinite(Number(cfg.foldRowThreshold)) ? Number(cfg.foldRowThreshold) : 5
  const foldCharThreshold = Number.isFinite(Number(cfg.foldCharThreshold)) ? Number(cfg.foldCharThreshold) : 1200
  const forceFold = Boolean(cfg.forceFold)

  const list = rawList
    .map((c) => ({
      id: String(c?.id ?? '').trim().toUpperCase(),
      checked: Boolean(c?.checkboxChecked ?? c?.checked),
      text: String(c?.text ?? '').replace(/\r?\n+/g, ' ').trim(),
    }))
    .filter((c) => c.id)
    .sort((a, b) => compareCriterionId(a.id, b.id))

  if (list.length === 0) {
    return { doneCount: 0, total: 0, folded: false, summaryLine: '未定义 C1..Cn', lines: [], block: '' }
  }
  const doneCount = list.filter((c) => c.checked).length
  const summaryLine = typeof cfg.summaryLine === 'string' && cfg.summaryLine.trim()
    ? cfg.summaryLine.trim()
    : `${doneCount}/${list.length} 已完成（${list.map((c) => `${c.checked ? '[x]' : '[ ]'} ${c.id}`).join('、')}）`
  const foldTitle = typeof cfg.foldSummaryTitle === 'string' && cfg.foldSummaryTitle.trim()
    ? cfg.foldSummaryTitle.trim()
    : `查看全部 ${list.length} 条验收标准`
  const lines = list.map((c) => `- [${c.checked ? 'x' : ' '}] ${c.id}: ${c.text || '-'}`)
  const rawBlock = lines.join('\n')
  const shouldFold = forceFold || list.length > foldRowThreshold || rawBlock.length > foldCharThreshold
  const block = shouldFold ? wrapDetailsTable(foldTitle, lines) : rawBlock
  return { doneCount, total: list.length, folded: shouldFold, summaryLine, lines, block }
}

/**
 * 三端唯一无损验收条款表格渲染器：
 * - `mode: 'progress'`（Issue `pf:plan-summary` 与 PR/MR 正文）：表头 `| 条款 | 状态 | 说明 |`，首列带反引号 `` `C1` ``；
 * - `mode: 'review'`（PR/Issue 审查评论）：表头 `| 标准 | 状态 | 核对内容与阻塞定位 |`，首列无反引号 `| C1 | FAIL |`；
 * - `FAIL` 行永远顶置展开不折叠；短清单（`<= foldRowThreshold` 且 `<= foldCharThreshold`）直接完整展开；
 *   长清单将全量或已通过行折入 `<details>`（表前后留空行兼容五远端），零字符硬截断。
 */
export function renderLosslessCriteriaTable({
  criteria = [],
  mode = 'progress',
  foldRowThreshold = 5,
  foldCharThreshold = 1200,
} = {}) {
  const isReview = mode === 'review'
  const rawList = Array.isArray(criteria) ? criteria : []

  if (!isReview) {
    const list = rawList
      .map((c) => ({
        id: String(c?.id ?? '').trim().toUpperCase(),
        checked: Boolean(c?.checked),
        text: String(c?.text ?? '').trim(),
      }))
      .filter((c) => c.id)
      .sort((a, b) => compareCriterionId(a.id, b.id))
    if (list.length === 0) {
      return { doneCount: 0, total: 0, folded: false, summaryLine: '未定义 C1..Cn', tableLines: [], block: '' }
    }
    const doneCount = list.filter((c) => c.checked).length
    const summaryLine = `${doneCount}/${list.length} 已完成（${list.map((c) => `${c.checked ? '[x]' : '[ ]'} ${c.id}`).join('、')}）`
    const tableLines = [
      '| 条款 | 状态 | 说明 |',
      '| --- | --- | --- |',
      ...list.map((c) => `| \`${c.id}\` | ${c.checked ? '[x]' : '[ ]'} | ${sanitizeLosslessCell(c.text || '-')} |`),
    ]
    const rawTable = tableLines.join('\n')
    const shouldFold = list.length > foldRowThreshold || rawTable.length > foldCharThreshold
    const block = shouldFold
      ? wrapDetailsTable(`验收标准逐条核对（${doneCount}/${list.length} 已完成，点击展开）`, tableLines)
      : rawTable
    return { doneCount, total: list.length, folded: shouldFold, summaryLine, tableLines, block }
  }

  const list = rawList
    .map((c) => {
      const id = sanitizeLosslessCell(String(c?.id ?? '').trim())
      const status = String(c?.status ?? (c?.fail ? 'FAIL' : (c?.pending ? 'PENDING' : 'PASS'))).trim().toUpperCase()
      const note = sanitizeLosslessCell(c?.note ?? c?.text ?? '-') || '-'
      return { id, status, note }
    })
    .filter((c) => c.id)

  if (list.length === 0) {
    return { passCount: 0, failCount: 0, total: 0, folded: false, tableLines: [], block: '' }
  }

  const headerLines = ['| 标准 | 状态 | 核对内容与阻塞定位 |', '| --- | --- | --- |']
  const toRow = (c) => `| ${c.id} | ${c.status} | ${c.note} |`
  const allTableLines = [...headerLines, ...list.map(toRow)]
  const rawTable = allTableLines.join('\n')
  const passCount = list.filter((c) => c.status === 'PASS').length
  const failList = list.filter((c) => c.status === 'FAIL')
  const nonFailList = list.filter((c) => c.status !== 'FAIL')
  const shouldFold = list.length > foldRowThreshold || rawTable.length > foldCharThreshold

  if (!shouldFold) {
    return {
      passCount,
      failCount: failList.length,
      total: list.length,
      folded: false,
      tableLines: allTableLines,
      block: rawTable,
    }
  }

  const parts = []
  if (failList.length > 0) {
    parts.push([...headerLines, ...failList.map(toRow)].join('\n'))
    if (nonFailList.length > 0) {
      parts.push(wrapDetailsTable(
        `验收标准逐条核对（${passCount}/${list.length} PASS，点击展开）`,
        [...headerLines, ...nonFailList.map(toRow)],
      ))
    }
  } else {
    parts.push(wrapDetailsTable(
      `验收标准逐条核对（${passCount}/${list.length} PASS，点击展开）`,
      allTableLines,
    ))
  }

  return {
    passCount,
    failCount: failList.length,
    total: list.length,
    folded: true,
    tableLines: allTableLines,
    block: parts.join('\n\n'),
  }
}

const CRITIQUE_STATUS_LABELS = Object.freeze({
  passed: '通过（passed）',
  rejected: '退回修改（rejected）',
  recorded: '已记录（recorded）',
  override: '人类裁决解锁（override）',
  overridden: '人类裁决解锁（overridden）',
})

/** 结构化解析 `plan_critique` 机器串，生成独立状态行与摘要（长摘要自动折入 `<details>`）。 */
export function formatStructuredCritique(raw, { summaryFoldThreshold = 160 } = {}) {
  const clean = String(raw ?? '').replace(/\r\n/g, '\n').trim()
  if (!clean) {
    return { parsed: false, verdict: '', round: null, reviewer: '', sha: '', summary: '', statusLine: '', detailsBlock: '', lines: [], formatted: '' }
  }
  const m = /^(passed|rejected|recorded|override|overridden)\s*\(([\s\S]*)\)$/i.exec(clean)
  if (!m) {
    return { parsed: false, verdict: '', round: null, reviewer: '', sha: '', summary: '', statusLine: clean, detailsBlock: '', lines: [clean], formatted: clean }
  }
  const verdict = m[1].toLowerCase()
  const inner = m[2].trim()
  const summaryIdx = inner.search(/(?:^|,\s*)summary\s*=/i)
  const metaPart = summaryIdx >= 0 ? inner.slice(0, summaryIdx).trim() : inner
  const summaryRaw = summaryIdx >= 0
    ? inner.slice(summaryIdx).replace(/^(?:,\s*)?summary\s*=/i, '').trim()
    : ''

  let reviewer = ''
  let round = null
  let sha = ''
  for (const seg of metaPart.split(',')) {
    const kv = /^\s*([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(.+?)\s*$/.exec(seg)
    if (!kv) continue
    const key = kv[1].toLowerCase()
    const val = kv[2].trim()
    if (key === 'reviewer') reviewer = val
    else if (key === 'round') {
      const n = Number(val)
      if (Number.isInteger(n) && n > 0) round = n
    } else if (key === 'sha') sha = val
  }

  const parts = [CRITIQUE_STATUS_LABELS[verdict] ?? verdict]
  if (round !== null) parts.push(`Round ${round}`)
  if (reviewer) parts.push(`审校人 \`${reviewer}\``)
  if (sha) parts.push(`SHA \`${sha}\``)
  const statusLine = parts.join(' · ')

  let detailsBlock = ''
  const lines = [statusLine]
  if (summaryRaw) {
    if (summaryRaw.length > summaryFoldThreshold) {
      detailsBlock = [
        '<details>',
        `<summary>内审摘要（点击展开，共 ${summaryRaw.length} 字）</summary>`,
        '',
        summaryRaw,
        '',
        '</details>',
      ].join('\n')
      lines.push('', detailsBlock)
    } else {
      lines.push(`- **内审摘要**：${summaryRaw}`)
    }
  }
  return {
    parsed: true,
    verdict,
    round,
    reviewer,
    sha,
    summary: summaryRaw,
    statusLine,
    detailsBlock,
    lines,
    formatted: lines.join('\n'),
  }
}

function collectProtectedInlineSpans(text) {
  const { spans } = scanBacktickSpans(text)
  const linkRe = /!?\[[^\]\n]*\]\([^)\n]*\)/g
  for (const m of text.matchAll(linkRe)) {
    const start = m.index
    const end = start + m[0].length
    if (!spans.some(([a, b]) => start >= a && end <= b)) spans.push([start, end])
  }
  spans.sort((x, y) => x[0] - y[0])
  return spans
}

function isInsideSpan(pos, spans) {
  return spans.some(([a, b]) => pos > a && pos < b)
}

function stripTrailingUnclosedLink(cut) {
  const { spans: btSpans } = scanBacktickSpans(cut)
  const insideBt = (pos) => btSpans.some(([a, b]) => pos >= a && pos < b)
  for (let i = cut.length - 1; i >= 0; i -= 1) {
    if (cut[i] !== '[' || insideBt(i)) continue
    const closeBracket = cut.indexOf(']', i + 1)
    const linkStart = (i > 0 && cut[i - 1] === '!') ? i - 1 : i
    if (closeBracket < 0) return cut.slice(0, linkStart)
    if (cut[closeBracket + 1] === '(') {
      if (cut.indexOf(')', closeBracket + 2) < 0) return cut.slice(0, linkStart)
    }
    break
  }
  return cut
}

/** 语义边界截断：优先在句末/分句标点截断，绝不截断行内代码反引号或 Markdown 链接，全路径保证反引号配平。 */
export function truncateAtSemanticBoundary(text, maxLen = 180) {
  const s = String(text ?? '').trim()
  if (!s || s.length <= maxLen) return s

  const spans = collectProtectedInlineSpans(s)
  let limit = maxLen
  for (const [a, b] of spans) {
    if (limit > a && limit < b) {
      limit = a > 0 ? a : maxLen
      break
    }
  }

  const minPos = Math.max(16, Math.floor(maxLen * 0.4))
  let bestCut = -1
  let commaCut = -1
  let terminalPunct = false
  for (let i = Math.min(limit, s.length - 1); i >= minPos; i -= 1) {
    if (isInsideSpan(i, spans)) continue
    const ch = s[i]
    const nextCh = i + 1 < s.length ? s[i + 1] : ''
    if (ch === '。' || ch === '！' || ch === '？') {
      bestCut = i + 1
      terminalPunct = true
      break
    }
    if (ch === '；' || ch === ';') {
      bestCut = i + 1
      terminalPunct = false
      break
    }
    if ((ch === '）' || ch === ')') && (!nextCh || /[\s，,。；;！!？?：:、]/.test(nextCh))) {
      bestCut = i + 1
      terminalPunct = false
      break
    }
    if (ch === '.' && (!nextCh || /\s/.test(nextCh))) {
      bestCut = i + 1
      terminalPunct = true
      break
    }
    if (commaCut < 0 && (ch === '，' || (ch === ',' && (!nextCh || /\s/.test(nextCh))))) {
      commaCut = i + 1
    }
  }

  const chosenCut = bestCut > 0 ? bestCut : commaCut
  if (chosenCut > 0) {
    const rawPiece = s.slice(0, chosenCut).trimEnd()
    const piece = balanceInlineBackticks(rawPiece, { mode: 'truncate' })
    const modified = piece !== rawPiece
    return (bestCut > 0 && terminalPunct && !modified) ? piece : `${piece.replace(/[;；,，]+$/, '').trimEnd()}...`
  }

  let cut = stripTrailingUnclosedLink(s.slice(0, limit))
  cut = balanceInlineBackticks(cut, { mode: 'truncate' })
  return `${cut.replace(/[\s、，,;；:：(\[（-]+$/, '').trimEnd()}...`
}

export const CRITERIA_LIFECYCLE_STAGES = Object.freeze([
  'planning',
  'implementing',
  'submitted',
  'reworked',
  'changes_requested',
  'review_passed',
  'merged',
])

const STRICT_CRITERIA_STRING_RE = /^C\d+(?:\s*[,，;；、\s]\s*C\d+)*$/i
const SINGLE_CRITERION_ID_RE = /^C\d+$/i
const CRITERIA_SPLIT_RE = /[\s,，;；、]+/

function formatProjectionBlockerLoc(m) {
  if (!m?.file) return '全局/门禁项'
  return m.line ? `${m.file}:${m.line}${m.endLine && m.endLine > m.line ? `-${m.endLine}` : ''}` : m.file
}

/** 仅解析结构化 `C<N>` 编号数组或纯编号列表串；严禁对自由自然语言执行正文正则猜条款。 */
export function parseStructuredCriterionIds(raw) {
  const out = new Set()
  const consumeStr = (s) => {
    const clean = String(s ?? '').trim()
    if (!clean || !STRICT_CRITERIA_STRING_RE.test(clean)) return
    for (const part of clean.split(CRITERIA_SPLIT_RE)) {
      const token = part.trim().toUpperCase()
      if (SINGLE_CRITERION_ID_RE.test(token)) out.add(token)
    }
  }
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === 'string') consumeStr(entry)
    }
  } else if (typeof raw === 'string') {
    consumeStr(raw)
  }
  return [...out].sort(compareCriterionId)
}

/** 一次性结构化归一化单条 Must-Fix 关联条款（`criteria` > `criterion` > `id` 严格匹配 `C<N>`），绝不扫描自由正文。 */
export function normalizeMustFixCriteria(item) {
  if (!item || typeof item !== 'object') return []
  const merged = new Set([
    ...parseStructuredCriterionIds(item.criteria),
    ...parseStructuredCriterionIds(item.criterion),
  ])
  if (merged.size === 0 && typeof item.id === 'string' && SINGLE_CRITERION_ID_RE.test(item.id.trim())) {
    merged.add(item.id.trim().toUpperCase())
  }
  return [...merged].sort(compareCriterionId)
}

/**
 * 验收标准全生命周期唯一状态投影纯函数（Issue 正文、PR 上下两节、审查评论上行与下表同源消费）：
 * - 单切片按七态确定性输出 `rows`、`criteriaStatusText`、`summaryLine`、`checklistBlock`、`reviewTableBlock`、`latestStatusText`；
 * - `changes_requested` 严格区分命中条款阻塞、纯全局阻塞、混合阻塞、越界 `C*` 与 `criteria.length === 0`；
 * - `criteria.length > 0` 时严禁 `explicitCriteriaStatus` 覆盖投影结果，从构造上消除上下分裂。
 */
export function projectCriteriaLifecycleState({
  stage = 'planning',
  criteria = [],
  mustFixList = [],
  round = 1,
  headSha = '',
  mergeCommit = null,
  isMasterPrd = false,
  explicitCriteriaStatus = '',
  foldRowThreshold = 5,
  foldCharThreshold = 1200,
  forceFold = false,
} = {}) {
  const effStage = CRITERIA_LIFECYCLE_STAGES.includes(stage) ? stage : 'planning'
  const r = Number.isInteger(Number(round)) && Number(round) > 0 ? Number(round) : 1
  const shortHead = String(headSha ?? '').trim().slice(0, 7) || 'HEAD'
  const shortMerge = String(mergeCommit ?? headSha ?? '').trim().slice(0, 7) || 'HEAD'

  const byId = new Map()
  for (const raw of Array.isArray(criteria) ? criteria : []) {
    const id = String(raw?.id ?? '').trim().toUpperCase()
    if (!id) continue
    const selfChecked = Boolean(raw?.checked ?? raw?.checkboxChecked)
    const text = String(raw?.text ?? '').replace(/\r?\n+/g, ' ').trim()
    const prev = byId.get(id)
    if (!prev) {
      byId.set(id, { id, text, selfChecked, status: raw?.status ?? null, unverified: raw?.unverified === true })
    } else if (selfChecked && !prev.selfChecked) {
      byId.set(id, { ...prev, selfChecked: true })
    }
  }
  const normCriteria = [...byId.values()].sort((a, b) => compareCriterionId(a.id, b.id))
  const total = normCriteria.length
  const selfCheckedCount = normCriteria.filter((c) => c.selfChecked).length
  const definedIdSet = new Set(normCriteria.map((c) => c.id))

  const blockersById = new Map()
  const unmappedBlockers = []
  const unmappedIdSet = new Set()
  const activeMustFix = effStage === 'changes_requested' && Array.isArray(mustFixList) ? mustFixList : []
  for (let i = 0; i < activeMustFix.length; i += 1) {
    const m = activeMustFix[i]
    if (!m || typeof m !== 'object') continue
    const ids = normalizeMustFixCriteria(m)
    const matched = ids.filter((id) => definedIdSet.has(id))
    const outOfBounds = ids.filter((id) => !definedIdSet.has(id))
    for (const id of matched) {
      if (!blockersById.has(id)) blockersById.set(id, [])
      blockersById.get(id).push(m)
    }
    if (matched.length === 0 || outOfBounds.length > 0) {
      unmappedBlockers.push(m)
      if (outOfBounds.length > 0) {
        for (const oid of outOfBounds) unmappedIdSet.add(oid)
      } else {
        unmappedIdSet.add(String(m.id ?? '').trim() || `MF-${i + 1}`)
      }
    }
  }
  const unmappedIds = [...unmappedIdSet]

  const rows = normCriteria.map((c) => {
    if (isMasterPrd) {
      return {
        id: c.id,
        text: c.text,
        checkboxChecked: c.selfChecked,
        reviewStatus: c.selfChecked ? 'PASS' : 'PENDING',
        blockers: [],
        note: sanitizeLosslessCell(c.text || '-'),
      }
    }
    if (effStage === 'review_passed' || effStage === 'merged') {
      return {
        id: c.id,
        text: c.text,
        checkboxChecked: true,
        reviewStatus: 'PASS',
        blockers: [],
        note: sanitizeLosslessCell(c.text || '-'),
      }
    }
    if (effStage === 'changes_requested') {
      if (blockersById.size === 0) {
        return {
          id: c.id,
          text: c.text,
          checkboxChecked: false,
          reviewStatus: 'PENDING',
          blockers: [],
          note: `${sanitizeLosslessCell(c.text || '-')}（待核验）`,
        }
      }
      const hits = blockersById.get(c.id) ?? []
      if (hits.length > 0) {
        return {
          id: c.id,
          text: c.text,
          checkboxChecked: false,
          reviewStatus: 'FAIL',
          blockers: hits,
          note: hits.map((h) => `[${h.id}] \`${formatProjectionBlockerLoc(h)}\`: ${sanitizeLosslessCell(h.summary)}`).join('；'),
        }
      }
      if (c.status === 'pending' || c.unverified === true) {
        return {
          id: c.id,
          text: c.text,
          checkboxChecked: false,
          reviewStatus: 'PENDING',
          blockers: [],
          note: `${sanitizeLosslessCell(c.text || '-')}（待核验）`,
        }
      }
      return {
        id: c.id,
        text: c.text,
        checkboxChecked: true,
        reviewStatus: 'PASS',
        blockers: [],
        note: sanitizeLosslessCell(c.text || '-'),
      }
    }
    return {
      id: c.id,
      text: c.text,
      checkboxChecked: false,
      reviewStatus: 'PENDING',
      blockers: [],
      note: sanitizeLosslessCell(c.text || '-'),
    }
  })

  const failIds = rows.filter((x) => x.reviewStatus === 'FAIL').map((x) => x.id)
  const passIds = rows.filter((x) => x.reviewStatus === 'PASS').map((x) => x.id)
  const pendingIds = rows.filter((x) => x.reviewStatus === 'PENDING').map((x) => x.id)
  const failCount = failIds.length
  const passCount = passIds.length
  const pendingCount = pendingIds.length

  let criteriaStatusText = ''
  if (total === 0) {
    const cleanExplicit = String(explicitCriteriaStatus ?? '').trim()
    if (cleanExplicit) criteriaStatusText = cleanExplicit
    else if (effStage === 'review_passed' || effStage === 'merged') {
      criteriaStatusText = `fail: 无 / pass: 全部已核验项 (HEAD ${shortHead})`
    } else if (effStage === 'changes_requested') {
      criteriaStatusText = `fail: ${unmappedIds.length > 0 ? unmappedIds.join(', ') : '未满足全部验收条件'}`
    } else {
      criteriaStatusText = 'pending: 未定义 C1..Cn'
    }
  } else if (effStage === 'review_passed' || effStage === 'merged') {
    criteriaStatusText = `fail: 无 / pass: ${passIds.join(', ')}`
  } else if (effStage === 'changes_requested') {
    if (failCount === 0 && unmappedBlockers.length > 0) {
      criteriaStatusText = `fail: ${unmappedIds.join(', ')} / pending: ${pendingIds.join(', ')}`
    } else if (failCount > 0 && unmappedBlockers.length > 0) {
      const combinedFail = [...new Set([...failIds, ...unmappedIds])]
      const tail = [
        passCount > 0 ? `pass: ${passIds.join(', ')}` : '',
        pendingCount > 0 ? `pending: ${pendingIds.join(', ')}` : '',
      ].filter(Boolean)
      criteriaStatusText = `fail: ${combinedFail.join(', ')}${tail.length > 0 ? ` / ${tail.join(' / ')}` : ''}`
    } else if (failCount > 0) {
      const tail = [
        passCount > 0 ? `pass: ${passIds.join(', ')}` : '',
        pendingCount > 0 ? `pending: ${pendingIds.join(', ')}` : '',
      ].filter(Boolean)
      criteriaStatusText = `fail: ${failIds.join(', ')}${tail.length > 0 ? ` / ${tail.join(' / ')}` : ''}`
    } else {
      criteriaStatusText = `fail: 未满足全部验收条件${pendingCount > 0 ? ` / pending: ${pendingIds.join(', ')}` : ''}`
    }
  } else if (isMasterPrd) {
    criteriaStatusText = `pass: ${passCount > 0 ? passIds.join(', ') : '无'} / pending: ${pendingCount > 0 ? pendingIds.join(', ') : '无'}`
  } else {
    criteriaStatusText = `pending: ${pendingIds.join(', ')}`
  }

  let summaryLine = '未定义 C1..Cn'
  const foldSummaryTitle = total > 0 ? `查看全部 ${total} 条验收标准` : ''
  if (total > 0) {
    if (isMasterPrd) {
      const doneCount = rows.filter((x) => x.checkboxChecked).length
      summaryLine = `${doneCount}/${total} 已完成（${rows.map((x) => `${x.checkboxChecked ? '[x]' : '[ ]'} ${x.id}`).join('、')}）`
    } else if (effStage === 'planning') {
      summaryLine = `规划中（0/${total}）`
    } else if (effStage === 'implementing') {
      summaryLine = `实施中（0/${total}）`
    } else if (effStage === 'submitted') {
      summaryLine = `独立审查待验 0/${total}（实施自检已完成，审查通过后自动勾选）`
    } else if (effStage === 'reworked') {
      summaryLine = `独立审查待验 0/${total}（Round ${r}，实施自检已完成，审查通过后自动勾选）`
    } else if (effStage === 'changes_requested') {
      if (failCount === 0 && unmappedBlockers.length > 0) {
        summaryLine = `独立审查退回（Round ${r}）：待全局阻塞修复（${unmappedBlockers.length} 项阻塞：${unmappedIds.join(', ')}）`
      } else if (failCount > 0 && unmappedBlockers.length > 0) {
        const allBlockIds = [...new Set([...failIds, ...unmappedIds])]
        summaryLine = `独立审查退回（Round ${r}：${passCount}/${total} 通过，${failCount} 项条款待修 + ${unmappedBlockers.length} 项全局阻塞：${allBlockIds.join(', ')}）`
      } else if (failCount > 0) {
        summaryLine = `独立审查退回（Round ${r}：${passCount}/${total} 通过，${failCount} 项待修：${failIds.join(', ')}）`
      } else {
        summaryLine = `独立审查退回（Round ${r}：待核验修订）`
      }
    } else if (effStage === 'review_passed') {
      summaryLine = `独立审查通过 ${passCount}/${total} · 待合入`
    } else {
      summaryLine = `已验收合入 ${total}/${total}（${total}/${total} 已完成：${rows.map((x) => `[x] ${x.id}`).join('、')}）`
    }
  }

  let latestStatusText = `Round ${r} 待审`
  if (effStage === 'planning') latestStatusText = '规划中'
  else if (effStage === 'implementing') latestStatusText = '实施中'
  else if (effStage === 'reworked') latestStatusText = `Round ${r} 返工待审`
  else if (effStage === 'changes_requested') latestStatusText = `Round ${r} 退回修改（CHANGES_REQUESTED）`
  else if (effStage === 'review_passed') latestStatusText = `Round ${r} 审核通过（PASS）`
  else if (effStage === 'merged') latestStatusText = `已合并（MERGED @ \`${shortMerge}\`）`

  const checklistView = renderCriteriaProgressChecklist({
    criteria: rows.map((x) => ({ id: x.id, checked: x.checkboxChecked, text: x.text })),
    summaryLine,
    foldSummaryTitle,
    foldRowThreshold,
    foldCharThreshold,
    forceFold,
  })
  const reviewTableView = total > 0
    ? renderLosslessCriteriaTable({
        criteria: rows.map((x) => ({ id: x.id, status: x.reviewStatus, note: x.note })),
        mode: 'review',
        foldRowThreshold,
        foldCharThreshold,
      })
    : { block: '' }

  return {
    stage: effStage,
    total,
    selfCheckedCount,
    passCount,
    failCount,
    pendingCount,
    rows,
    failIds,
    passIds,
    pendingIds,
    unmappedBlockers,
    unmappedIds,
    criteriaStatusText,
    summaryLine,
    foldSummaryTitle,
    checklistLines: checklistView.lines,
    checklistBlock: checklistView.block,
    folded: checklistView.folded,
    reviewTableBlock: reviewTableView.block,
    latestStatusText,
  }
}

/** 将文档相对路径列表渲染为可点击链接（`buildUrl(p)` 返回合法 `http(s)://` 时输出 `` [`p`](url) ``，否则保留反引号）。 */
export function formatDocPathList(paths = [], { buildUrl = null, emptyText = '' } = {}) {
  const list = (Array.isArray(paths) ? paths : []).map((p) => String(p ?? '').trim()).filter(Boolean)
  if (list.length === 0) return emptyText
  return list.map((p) => {
    const url = typeof buildUrl === 'function' ? String(buildUrl(p) ?? '').trim() : ''
    return /^https?:\/\/[^\s)]+$/i.test(url) ? `[\`${p}\`](${url})` : `\`${p}\``
  }).join('、')
}

export const AUTH_AUDIT_HEADER_START = '<!-- pf-auth-audit:start -->'
export const AUTH_AUDIT_HEADER_END = '<!-- pf-auth-audit:end -->'

function cleanAuditVal(val, fallback = 'none') {
  const s = String(val ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()
  return s ? balanceInlineBackticks(s.slice(0, 160)) : fallback
}

/**
 * 渲染前置授权直通 PR 顶部的不可抑制授权审计块（普通非前置授权 PR 返回空串，零噪音）。
 */
export function renderAuthAuditHeaderBlock({ authGrant = null, ledger = null, adapter = null, policy = null } = {}) {
  const grant = (authGrant && typeof authGrant === 'object')
    ? authGrant
    : (ledger?.authGrant && typeof ledger.authGrant === 'object' ? ledger.authGrant : null)
  const isPreAuth = Boolean(grant || ledger?.preAuthorized === true)
  if (!isPreAuth) return ''
  const scope = cleanAuditVal(grant?.scope ?? (ledger?.preAuthorized ? 'repo-autonomous' : 'doc'))
  const mode = cleanAuditVal(grant?.mode ?? adapter?.authority?.mode ?? 'agent-attested')
  const mergeCeiling = cleanAuditVal(adapter?.authority?.mergeAuthority ?? 'reviewer')
  const evidenceRef = cleanAuditVal(grant?.oobRef || grant?.userQuote || ledger?.authQuote || 'autonomous-pre-authorized')
  const issuedBy = cleanAuditVal(grant?.issuedBy ?? grant?.actor ?? ledger?.account ?? 'human')
  const recordedAt = cleanAuditVal(grant?.recordedAt ?? grant?.issuedAt ?? ledger?.startedAt ?? '')
  const baseRefOid = cleanAuditVal(grant?.baseRefOid ?? ledger?.baseSha ?? '', 'HEAD')
  const riskTier = cleanAuditVal(policy?.riskTier ?? 'medium')
  return [
    AUTH_AUDIT_HEADER_START,
    '> **授权审计（前置授权直通 · 不可抑制）**',
    `> - 域与天花板：\`scope=${scope}\` | \`${mode}\` | \`mergeAuthority=${mergeCeiling}\` | \`riskTier=${riskTier}\``,
    `> - 授权依据：${evidenceRef} | 签发：\`${issuedBy}\` | 时间：\`${recordedAt}\` | 基线：\`${baseRefOid.slice(0, 12)}\``,
    AUTH_AUDIT_HEADER_END,
  ].join('\n')
}

/** 从 PR 正文提取/剥离受管授权审计块（供 `mergeRefreshedPrBody` 强制置顶不可抑制刷新）。 */
export function extractAuthAuditHeaderBlock(md) {
  const text = String(md ?? '').replace(/\r\n/g, '\n')
  const sIdx = text.indexOf(AUTH_AUDIT_HEADER_START)
  const eIdx = sIdx >= 0 ? text.indexOf(AUTH_AUDIT_HEADER_END, sIdx) : -1
  if (sIdx < 0 || eIdx < 0) return { block: '', rest: text }
  const endPos = eIdx + AUTH_AUDIT_HEADER_END.length
  const block = text.slice(sIdx, endPos).trim()
  const rest = `${text.slice(0, sIdx).trimEnd()}\n\n${text.slice(endPos).trimStart()}`.trim()
  return { block, rest }
}import { balanceInlineBackticks, scanBacktickSpans } from './markdown-scan.mjs'
