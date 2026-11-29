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
  const rawList = Array.isArray(input) ? input : (Array.isArray(input?.criteria) ? input.criteria : [])
  const cfg = isObjArg ? input : (opts && typeof opts === 'object' ? opts : {})
  const foldRowThreshold = Number.isFinite(Number(cfg.foldRowThreshold)) ? Number(cfg.foldRowThreshold) : 5
  const foldCharThreshold = Number.isFinite(Number(cfg.foldCharThreshold)) ? Number(cfg.foldCharThreshold) : 1200
  const forceFold = Boolean(cfg.forceFold)

  const list = rawList
    .map((c) => ({
      id: String(c?.id ?? '').trim().toUpperCase(),
      checked: Boolean(c?.checked),
      text: String(c?.text ?? '').replace(/\r?\n+/g, ' ').trim(),
    }))
    .filter((c) => c.id)
    .sort((a, b) => compareCriterionId(a.id, b.id))

  if (list.length === 0) {
    return { doneCount: 0, total: 0, folded: false, summaryLine: '未定义 C1..Cn', lines: [], block: '' }
  }
  const doneCount = list.filter((c) => c.checked).length
  const summaryLine = `${doneCount}/${list.length} 已完成（${list.map((c) => `${c.checked ? '[x]' : '[ ]'} ${c.id}`).join('、')}）`
  const lines = list.map((c) => `- [${c.checked ? 'x' : ' '}] ${c.id}: ${c.text || '-'}`)
  const rawBlock = lines.join('\n')
  const shouldFold = forceFold || list.length > foldRowThreshold || rawBlock.length > foldCharThreshold
  const block = shouldFold
    ? wrapDetailsTable(`验收标准（${doneCount}/${list.length} 已完成，点击展开）`, lines)
    : rawBlock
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

function scanBacktickSpans(text) {
  const src = String(text ?? '')
  const len = src.length
  const spans = []
  let unclosedIdx = -1
  let i = 0
  while (i < len) {
    if (src[i] === '\\' && i + 1 < len && (src[i + 1] === '`' || src[i + 1] === '\\')) {
      i += 2
      continue
    }
    if (src[i] === '`') {
      let tickEnd = i
      while (tickEnd < len && src[tickEnd] === '`') tickEnd += 1
      const tickLen = tickEnd - i
      let closeIdx = -1
      let j = tickEnd
      while (j < len) {
        if (src[j] === '`') {
          let cEnd = j
          while (cEnd < len && src[cEnd] === '`') cEnd += 1
          if (cEnd - j === tickLen) { closeIdx = cEnd; break }
          j = cEnd
        } else {
          j += 1
        }
      }
      if (closeIdx >= 0) {
        spans.push([i, closeIdx])
        i = closeIdx
        continue
      }
      unclosedIdx = i
      break
    }
    i += 1
  }
  return { spans, unclosedIdx }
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

function balanceInlineBackticks(piece) {
  let out = String(piece ?? '')
  for (let guard = 0; guard < 16; guard += 1) {
    const { unclosedIdx } = scanBacktickSpans(out)
    if (unclosedIdx < 0) return out
    if (unclosedIdx > 0) {
      out = out.slice(0, unclosedIdx).replace(/[\s、，,;；:：(\[（-]+$/, '').trimEnd()
    } else {
      out = out.replace(/^`+/, '').trimStart()
    }
  }
  return out.replace(/`/g, '')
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
    const piece = balanceInlineBackticks(rawPiece)
    const modified = piece !== rawPiece
    return (bestCut > 0 && terminalPunct && !modified) ? piece : `${piece.replace(/[;；,，]+$/, '').trimEnd()}...`
  }

  let cut = stripTrailingUnclosedLink(s.slice(0, limit))
  cut = balanceInlineBackticks(cut)
  return `${cut.replace(/[\s、，,;；:：(\[（-]+$/, '').trimEnd()}...`
}
