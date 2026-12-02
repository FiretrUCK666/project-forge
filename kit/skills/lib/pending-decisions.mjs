/**
 * pending-decisions.mjs —— 认「待拍板事项到底清没清」。
 *
 * ## 治的病
 *
 * `dev-plan/SKILL.md` 写着一条硬门槛：
 *
 * > 文档中「待拍板事项 / 未决问题」全部消解且路径/命令核实后，才可进入 `audit` 与独立 Critique。
 *
 * **这条门槛在代码里不存在。** 实测：一份写着两条「待确认：…」的 PRD，
 * `audit` 通过、`critique-pass` 通过、`approve` 也通过，状态直接变成 `active`。
 *
 * 后果不是「文档薄」，而是**没想清楚的事被当成想清楚了**：PRD 里的问号没人回答，
 * 拆出来的 SPEC 只能自己猜答案，实现子代理再猜一遍——最后做出来的东西
 * 和一开始想做的不是同一件，而每一步都「通过了」。
 *
 * ## 判据
 *
 * 一条待拍板事项算**已消解**，当且仅当它自己那一段里出现了明确的结论标记：
 *
 * - `已定：…` / `决定：…` / `结论：…` / `采纳建议` / `按建议执行`
 * - 或者整节写「无」/「待确认：无」（没有遗留问题）
 *
 * 只有「建议：…」不算——建议是**提给谁看的**，不是谁拍的板。
 * 这条区分是全部意义所在：把「我建议」当成「已决定」，
 * 就是这套流程最容易糊弄过去的地方。
 */

/**
 * 规划双态枚举。
 *
 * - `interactive`：逐题问到零待拍板。适合会产生**不可逆或跨契约**决定的规划——问错了，
 *   改的是别人已经依赖的东西，代价由后面的人承担。
 * - `autonomous`：按仓内既有最佳模式默认推进，只在单向门、Case 5 冲突或真业务歧义时停。
 *   适合局部、可逆的改动——每件小事都先开一轮问答，人会直接绕过整套流程。
 *
 * 两种都是合规流，判据只有一条：**这份规划的错，撤得回来吗**。
 */
import { EXIT } from './exit-codes.mjs'
import { scanLines } from './markdown-scan.mjs'

export const PLAN_MODES = Object.freeze(['interactive', 'autonomous'])
export const DECISION_KINDS = Object.freeze(['business', 'technical'])

/** Frontmatter 历史兼容字段名（新文档不再写入，仅用于旧文档兼容读与非法枚举拦截）。 */
export const PLAN_MODE_FIELD = 'plan_mode'

/** 是否合法枚举（大小写与首尾空白不敏感，回写时统一小写）。 */
export function isValidPlanMode(value) {
  return PLAN_MODES.includes(normalizePlanMode(value))
}

/** 归一化：非字符串一律返回空串，避免把 `null` 当成合法值。 */
export function normalizePlanMode(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

/**
 * 推导默认规划态。
 *
 * 按「这份规划错了撤不撤得回来」判：单向门、跨模块或改外部契约的 `L3`、
 * 以及作为整个产品容器的总控 PRD，共同点是**决定一旦落地就要别人跟着改**，
 * 所以默认逐题落实到零。剩下那些局部可逆的改动走自治推进，不必每件小事都先开一轮问答。
 *
 * 判据全部来自文档已声明的事实（门型、档位、`tier`、文档类型），不看事情「大不大」——
 * 大小是形容词，量不出来，也无法在代码里复核。
 */
export function deriveDefaultPlanMode({ kind = null, tier = null, caseType = null, doorType = null } = {}) {
  const door = typeof doorType === 'string' ? doorType.trim().toLowerCase() : ''
  const tierNorm = typeof tier === 'string' ? tier.trim().toUpperCase() : ''
  const num = Number(caseType)
  if (door === 'one-way') return 'interactive'
  if (Number.isInteger(num) && num >= 4) return 'interactive'
  if (tierNorm === 'L3' || tierNorm === 'L4') return 'interactive'
  if (kind === 'prd') return 'interactive'
  return 'autonomous'
}

/**
 * 规划态取值：合法枚举优先，否则按文档类型与档位推导默认值。
 *
 * 非法值在生成阶段就归一为默认值，而不是原样写进 Frontmatter——写进去只会让
 * 后续 `audit` 报一条本可以在源头避免的错误。`doc-plan.mjs` 回显与文档生成都走这一处，
 * 保证「写进文档的」与「报给用户的」永远是同一个值。
 */
export function resolveDocPlanMode({ kind = null, tier = null, caseType = null, doorType = null, explicit = null } = {}) {
  const norm = normalizePlanMode(explicit)
  if (isValidPlanMode(norm)) return norm
  return deriveDefaultPlanMode({ kind, tier, caseType, doorType })
}

const EXPLICIT_ONE_WAY_DOC_RE = /(?:^|\n)[^\n]*门型[^\n]*[:：]\s*`?one-way`?(?=\s|$|[；;，,。])/i

/**
 * 单源有效规划态推导（永不信任 Frontmatter `plan_mode: autonomous` 绕过交互门禁）：
 * - Case 1/2（无规划文档）-> `'not-applicable'`
 * - Case 3 独立 `two-way` L2 Todo -> `'autonomous'`（除非 `one-way`、`platform-oob` 或显式 `interactive`）
 * - Case 4 / L3 / SPEC / PRD（含 `multi_spec`）/ `one-way` / Case 5 (`tdd`) / `platform-oob` -> `'interactive'`
 */
export function resolveEffectivePlanMode({
  kind = null,
  tier = null,
  caseType = null,
  doorType = null,
  multiSpec = false,
  adapter = null,
  explicit = null,
  docText = '',
} = {}) {
  const kindNorm = typeof kind === 'string' ? kind.trim().toLowerCase() : ''
  const tierNorm = typeof tier === 'string' ? tier.trim().toUpperCase() : ''
  const door = typeof doorType === 'string' ? doorType.trim().toLowerCase() : ''
  const num = Number(caseType)
  const exp = normalizePlanMode(explicit)
  const rawText = String(docText ?? '')
  const docOneWay = !door && Boolean(rawText) && EXPLICIT_ONE_WAY_DOC_RE.test(rawText) && !/two-way\s*\|\s*one-way/i.test(rawText)

  if (num === 5 || kindNorm === 'tdd') return 'interactive'
  if (Number.isInteger(num) && (num === 1 || num === 2) && kindNorm !== 'prd' && kindNorm !== 'spec') {
    return 'not-applicable'
  }
  if (
    door === 'one-way'
    || docOneWay
    || adapter?.authority?.mode === 'platform-oob'
    || kindNorm === 'prd'
    || Boolean(multiSpec)
    || kindNorm === 'spec'
    || tierNorm === 'L3'
    || tierNorm === 'L4'
    || (Number.isInteger(num) && num >= 4)
    || exp === 'interactive'
  ) {
    return 'interactive'
  }
  return 'autonomous'
}

/**
 * Frontmatter 里的 `plan_mode` 枚举校验。
 *
 * 放在这里而不是塞进 `auditDoc`，理由与 `pendingDecisionErrors` 相同：这是一条
 * **声明是否成立**的判据，与结构判据分开更好查；而 `doc-plan.mjs` 与 `audit` 都要用同一份枚举。
 *
 * @param {string} rawText 文档全文
 * @returns {Array<{code: string, line: number, message: string, fixHint: string}>}
 */
export function planModeErrors(rawText) {
  const lines = String(rawText ?? '').replace(/\r\n/g, '\n').split('\n')
  if (!rawText || lines[0].trim() !== '---') return []
  const re = new RegExp(`^${PLAN_MODE_FIELD}:\\s*(.*)$`)
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === '---') break
    const m = re.exec(lines[i])
    if (!m) continue
    const raw = m[1].trim().replace(/^["']|["']$/g, '')
    if (isValidPlanMode(raw)) return []
    return [{
      code: 'INVALID_PLAN_MODE',
      line: i + 1,
      message: `${PLAN_MODE_FIELD}: ${raw || '(空)'} 不在允许枚举中`,
      fixHint: `请改用 ${PLAN_MODES.join(' | ')}：不可逆或跨契约的规划用 interactive 逐题问到零待拍板，`
        + '局部可逆的改动用 autonomous 默认推进。',
    }]
  }
  return []
}

/** 整节为空 / 明确写「无」或「无。+ 补充说明」的否定收敛句式。 */
const EMPTY_SECTION_RE = /^(?:\s*(?:[-*]\s*)?(?:待确认|待拍板|未决)\s*[:：]\s*)?(?:无|没有|暂无|无待拍板(?:事项|问题)?|无待定(?:事项|问题)?|无未决(?:事项|问题)?|none|n\/a)(?:$|[。.,，；;：:\s])/i

/** 属于风险提示而非待拍板裁决的章节标题（与 doc-requirements.mjs SECTION_DEFS.risks 对齐）。 */
export const RISK_NON_DECISION_HEADING_RE = /(?:风险与开放问题|风险与应对|风险评估|风险提示|\brisks?\b)/i

/** 一条已被拍板的事项必须带这些标记之一。 */
const DECIDED_RE = /(?:已定|已拍板|决定|结论|采纳建议|按建议执行|已确认)\s*[:：]/i
export { DECIDED_RE }

/** 章节标题里认「这是待拍板那一节」。 */
const PENDING_HEADING_RE = /^#{2,4}\s*(?:[一二三四五六七八九十百]+[、.]\s*)?([^\n]*)$/

const PENDING_WORDS = /(?:待拍板|未决问题|待确认|待决定|开放问题|待定事项|仍待.*?拍板|open\s+questions?|pending\s+decisions?)/i
const INLINE_UNRESOLVED_RE = /(?:仍待定|（待拍板[^）]*）|\(待拍板[^)]*\)|（待定[^）]*）|\(待定[^)]*\)|待拍板\s*[:：]\s*(?!(?:无|没有|暂无)(?=$|[\s，,。.；;）)])|none\b)|待确认\s*[:：]\s*(?!(?:无|没有|暂无)(?=$|[\s，,。.；;）)])|none\b)|\bTBD\b)/i

/** 遇到下一个同级或更高级标题就结束。 */
function sectionBody(lines, startIdx) {
  const startLevel = (lines[startIdx].match(/^#+/) ?? ['##'])[0].length
  let end = lines.length
  for (let i = startIdx + 1; i < lines.length; i += 1) {
    const m = /^(#+)\s/.exec(lines[i])
    if (m && m[1].length <= startLevel) { end = i; break }
  }
  return { body: lines.slice(startIdx + 1, end), endIdx: end }
}

/**
 * 从文档里抽出待拍板事项，并判断哪些还没消解（含章节标题变体与正文/表格内隐式待拍板文本）。
 *
 * @param {string} text 文档全文
 * @returns {{ found: boolean, total: number, unresolved: Array<{line: number, text: string}> }}
 */
export function analyzePendingDecisions(text) {
  const scanned = scanLines(String(text ?? '').replace(/\r\n/g, '\n'))
  const lines = scanned.map((info) => info.line)
  let found = false
  let total = 0
  const unresolved = []
  const coveredLines = new Set()

  for (let i = 0; i < scanned.length; i += 1) {
    if (scanned[i].inFence) continue
    const h = PENDING_HEADING_RE.exec(lines[i])
    if (!h) continue
    if (!PENDING_WORDS.test(h[1])) continue
    if (RISK_NON_DECISION_HEADING_RE.test(h[1]) && !/(?:待拍板|待确认|待决定|未决问题|pending\s+decisions?)/i.test(h[1])) continue
    found = true

    const { body, endIdx } = sectionBody(lines, i)
    for (let k = i; k < endIdx; k += 1) coveredLines.add(k)
    const content = body.filter((l) => l.trim() && !/^\s*<!--/.test(l))
    const meaningful = content.filter((l) => !/^\s*>/.test(l))
    if (meaningful.length === 0) continue
    if (meaningful.every((l) => EMPTY_SECTION_RE.test(l.replace(/^[-*]\s*/, '')) && !INLINE_UNRESOLVED_RE.test(l))) {
      continue
    }

    // 逐条判：一个条目从它自己那行起，到下一个同级条目为止。
    const items = splitItems(body, i + 1)
    total += items.length
    for (const item of items) {
      const cleanHead = item.head.replace(/^[-*]\s*/, '')
      if (EMPTY_SECTION_RE.test(cleanHead) && !INLINE_UNRESOLVED_RE.test(item.block)) continue
      if (DECIDED_RE.test(item.block) && !INLINE_UNRESOLVED_RE.test(item.block)) continue
      unresolved.push({ line: item.line, text: item.head })
    }
  }

  return { found, total, unresolved }
}

/**
 * 把整节切成条目。顶级列表项（`- ` / `1. `）各算一条，缩进续行与子项归到上一条。
 *
 * @param {string[]} body
 * @param {number} baseLineOffset 1-based line offset of body[0]
 * @returns {Array<{line: number, head: string, block: string}>}
 */
function splitItems(body, baseLineOffset = 1) {
  const out = []
  let cur = null
  // 有列表项时，节首那段说明文字（「以下八项是产品级取舍」）不是一件事项；
  // 没有列表项、整节是散文时，每段才算一条。
  const hasList = body.some((l) => /^(?:[-*]|\d+[.、)])\s+/.test(l))
  for (let i = 0; i < body.length; i += 1) {
    const line = body[i]
    if (/^\s*>/.test(line)) continue
    const isTop = /^(?:[-*]|\d+[.、)])\s+/.test(line)
    if (isTop) {
      if (cur) out.push(cur)
      cur = { line: baseLineOffset + i, head: line.replace(/^(?:[-*]|\d+[.、)])\s+/, '').slice(0, 120), block: line }
      continue
    }
    if (cur) cur.block += `\n${line}`
    else if (!hasList && line.trim()) {
      cur = { line: baseLineOffset + i, head: line.trim().slice(0, 120), block: line }
    }
  }
  if (cur) out.push(cur)
  return out
}

/**
 * 待拍板事项：文档自己写好了一堆问题，然后一路通过 audit / critique / approve。
 *
 * `dev-plan/SKILL.md` 写着「全部消解后才可进入 audit 与独立 Critique」，
 * 而这条门槛此前只存在于文档里。放在这里而不是塞进 auditDoc，
 * 是因为它是一条**语义**判据（这条被拍板了吗），与结构判据分开更好查。
 *
 * @param {string} rawText 文档全文
 * @returns {Array<{code: string, line: number, message: string, fixHint: string}>}
 */
export function pendingDecisionErrors(rawText) {
  const { found, total, unresolved } = analyzePendingDecisions(rawText)
  if (!found || unresolved.length === 0) return []
  return [{
    code: 'BLOCKED_PENDING_DECISIONS',
    line: unresolved[0].line,
    message: `还有 ${unresolved.length}/${total} 条待拍板事项没有结论：${unresolved.slice(0, 3).map((u) => u.text).join('；')}`,
    fixHint: '每条要么写「已定：…」给出结论，要么删掉它。只写「建议：…」不算拍板——'
      + '建议是提给谁看的，不是谁拍的板。',
  }]
}

const TABLE_SEP_CELL_RE = /^:?-{2,}:?$/
const KIND_COL_RE = /^(?:kind|类型|性质|分类|决策类型|decision\s*kind)$/i
const TOPIC_COL_RE = /^(?:决策|决定|事项|问题|议题|取舍|decision|item|topic|question)$/i
const CONCLUSION_COL_RE = /^(?:结论|方案|选择|结果|answer|conclusion|resolution|choice|decision)$/i
const SOURCE_COL_RE = /^(?:依据|来源|拍板人|出处|source|basis|evidence|origin|owner)$/i

function splitMdTableRow(line) {
  const trimmed = String(line ?? '').trim()
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return null
  return trimmed.slice(1, -1).split('|').map((c) => c.trim())
}

function isTableSeparatorRow(cells) {
  return Array.isArray(cells) && cells.length >= 2 && cells.every((c) => TABLE_SEP_CELL_RE.test(c))
}

function normalizeDecisionKind(raw) {
  const clean = String(raw ?? '').replace(/`/g, '').trim().toLowerCase()
  if (clean === 'technical' || clean === 'tech' || clean === '技术') return 'technical'
  // 保守默认 business：缺失或未知枚举绝不允许 AI 静默降级为纯技术决策
  return 'business'
}

/**
 * 解析规划文档中的结构化决策表（支持 `kind: business | technical` 列，缺省保守归一为 `business`）。
 */
export function parseStructuredDecisionTable(rawText) {
  const scanned = scanLines(String(rawText ?? '').replace(/\r\n/g, '\n'))
  const rows = []
  for (let i = 0; i < scanned.length - 2; i += 1) {
    if (scanned[i].inFence) continue
    const headerCells = splitMdTableRow(scanned[i].line)
    if (!headerCells || headerCells.length < 2) continue
    const sepCells = splitMdTableRow(scanned[i + 1].line)
    if (!isTableSeparatorRow(sepCells) || sepCells.length !== headerCells.length) continue

    const kindIdx = headerCells.findIndex((c) => KIND_COL_RE.test(c.replace(/`/g, '').trim()))
    const topicIdx = headerCells.findIndex((c) => TOPIC_COL_RE.test(c.replace(/`/g, '').trim()))
    if (kindIdx < 0) continue
    const conclusionIdx = headerCells.findIndex((c, idx) => idx !== kindIdx && idx !== topicIdx && CONCLUSION_COL_RE.test(c.replace(/`/g, '').trim()))
    const sourceIdx = headerCells.findIndex((c, idx) => idx !== kindIdx && SOURCE_COL_RE.test(c.replace(/`/g, '').trim()))

    for (let r = i + 2; r < scanned.length; r += 1) {
      if (scanned[r].inFence) break
      const cells = splitMdTableRow(scanned[r].line)
      if (!cells || cells.length !== headerCells.length) break
      const rawKind = cells[kindIdx] ?? ''
      const kind = normalizeDecisionKind(rawKind)
      const topic = topicIdx >= 0 ? cells[topicIdx] : (cells[0] ?? '')
      const conclusion = conclusionIdx >= 0 ? cells[conclusionIdx] : (cells[1] ?? '')
      const source = sourceIdx >= 0 ? cells[sourceIdx] : ''
      if (!topic && !conclusion) continue
      rows.push({
        line: r + 1,
        topic: topic.replace(/`/g, '').trim(),
        conclusion: conclusion.replace(/`/g, '').trim(),
        source: source.replace(/`/g, '').trim(),
        rawKind: rawKind.replace(/`/g, '').trim(),
        kind,
        defaultedToBusiness: !rawKind.replace(/`/g, '').trim() || !/^(?:business|technical|tech|业务|技术)$/i.test(rawKind.replace(/`/g, '').trim()),
      })
    }
  }
  return rows
}

function extractMatchTokens(text) {
  return [...new Set(
    String(text ?? '')
      .toLowerCase()
      .split(/[\s,，。；;:：/()（）[\]`'"|]+/)
      .filter((t) => t.length >= 2),
  )]
}

/**
 * Critic 反核结构化决策表中的 `kind: business` 项：
 *   - `kind: technical` 直接放行；
 *   - `kind: business`（含缺省保守归类的项）必须在原 Issue 正文、已消解 `preInit.openQuestions`、
 *     显式人类拍板来源或有效 `authGrant` 中有可验证依据，禁止 AI 擅自拍板业务决策。
 */
export function verifyBusinessDecisionsAgainstContext({
  docText = '',
  issueBody = '',
  preInitOpenQuestions = [],
  authGrant = null,
} = {}) {
  const rows = parseStructuredDecisionTable(docText)
  if (rows.length === 0) return { ok: true, blocked: false, rows, unverified: [] }

  const issueNorm = String(issueBody ?? '').toLowerCase()
  const resolvedPreInitTexts = (Array.isArray(preInitOpenQuestions) ? preInitOpenQuestions : [])
    .map((q) => {
      if (typeof q === 'string') return q.trim().toLowerCase()
      if (!q || typeof q !== 'object') return ''
      const st = String(q.status ?? '').toLowerCase()
      const hasResolved = st === 'resolved' || st === 'decided'
        || Boolean(String(q.answer ?? q.resolution ?? q.decision ?? '').trim())
      if (!hasResolved) return ''
      return `${q.question ?? q.topic ?? q.text ?? ''} ${q.answer ?? q.resolution ?? q.decision ?? ''}`.trim().toLowerCase()
    })
    .filter(Boolean)
  const grantList = (Array.isArray(authGrant) ? authGrant : [authGrant]).filter((g) => g && typeof g === 'object')
  const authTexts = grantList
    .map((g) => `${g.userQuote ?? ''} ${g.scope ?? ''} ${g.oobRef ?? ''}`.trim().toLowerCase())
    .filter(Boolean)
  const oobRefs = grantList
    .map((g) => String(g.oobRef ?? '').trim().toLowerCase())
    .filter(Boolean)
  const contextCorpus = [issueNorm, ...resolvedPreInitTexts, ...authTexts].filter(Boolean).join('\n')

  const unverified = []
  for (const row of rows) {
    if (row.kind === 'technical') continue
    const tokens = extractMatchTokens(`${row.topic} ${row.conclusion}`)
    const matchedInContext = Boolean(contextCorpus) && tokens.some((tok) => contextCorpus.includes(tok))
    const rowEvidenceLow = `${row.source} ${row.conclusion}`.toLowerCase()
    const matchedOobGrant = oobRefs.length > 0 && oobRefs.some((ref) => rowEvidenceLow.includes(ref))
    if (matchedInContext || matchedOobGrant) continue
    unverified.push({
      line: row.line,
      topic: row.topic,
      kind: row.kind,
      source: row.source || '(空)',
      reason: `L${row.line}「${row.topic}」为 business 决策，但原 Issue 正文、已消解 preInit 与 authGrant 均无对应人类拍板依据`,
    })
  }

  if (unverified.length === 0) return { ok: true, blocked: false, rows, unverified: [] }
  return {
    ok: false,
    blocked: true,
    code: 'BLOCKED_UNVERIFIED_BUSINESS_DECISION',
    exitCode: EXIT.FACT,
    rows,
    unverified,
    reason: `BLOCKED_UNVERIFIED_BUSINESS_DECISION: 发现 ${unverified.length} 条未经原 Issue 或 preInit.openQuestions 实证的人类拍板 business 决策（${unverified.slice(0, 3).map((u) => u.topic).join('、')}），请交人类确认或附明确依据。`,
  }
}
