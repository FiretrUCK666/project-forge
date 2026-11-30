/**
 * review-locks.mjs —— 六锁防无限审查硬拦截、增量视野 hunk 解析、Pass 门禁核验与处置统计。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块）与 `kit/skills/lib/`。
 */

import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { hasSkillSupport } from '../../lib/cli.mjs'
import { normalizeMustFixCriteria, parseStructuredCriterionIds } from '../../lib/collab-render.mjs'
import { evaluateStoredVisualEvidence } from '../../lib/empirical-artifacts.mjs'
import { DEFAULT_ENFORCE_GATES } from '../../lib/gate-enforcement.mjs'
import { collectGateReceiptKey, hasReusableGateCheck, writeGateReceipt } from '../../lib/gate-receipt.mjs'
import {
  checkDistinctRoundReviewer, collectExcludedReviewers, evaluateThreeRoundStopLoss, normActorId,
} from '../../lib/critique-rounds.mjs'
import { gitRun, gitRunBuffer, posixPath, readTextSafe, sha256Text } from '../../lib/git.mjs'
import {
  getCachedRangeDiffCommits, isAncestorLinearFast, parseRawAndUnifiedDiff,
  resolveGitDirFast, setCachedRangeDiffCommits,
} from '../../lib/git-fast.mjs'
import { resolveHostMode } from '../../lib/harness-context.mjs'
import { verifyPlanningProvenance } from '../../lib/ledger.mjs'
import { isProfileExplicitNone, parseAgentsProfile } from '../../lib/profile.mjs'
import { detectGateWeakening, evaluateArchRules, gitDiffRawEntriesAndText, isUiVisualFile, splitDiffByFile } from '../../lib/static-gates.mjs'
import { determineWorkflowPolicy, hasRepoCiWorkflow, hasValidE2eObservationOnHead, readVerificationEvidence, resolveEffectiveBaseSha, runLowRiskDocStaticCheck, validateE2eEvidenceText } from '../../lib/workflow-policy.mjs'
import { EXIT, hasCommits } from './review-diff.mjs'
import { hasRealTestCommandsInProfile } from './review-empirical-state.mjs'

export { checkDistinctRoundReviewer, collectExcludedReviewers, evaluateThreeRoundStopLoss, normActorId }

/** C22③: 判断任务是否属于低风险纯非可执行文档变更，允许可选 review-pack record 免令牌落盘。 */
export async function isOptionalLowRiskReview({ mainRoot, targetRoot, baseLedger }) {
  if (!baseLedger?.baseSha) return false
  const dRes = await gitDiffRawEntriesAndText(targetRoot, `${baseLedger.baseSha}..HEAD`)
  if (!dRes.ok || dRes.entries.length === 0) return false
  const profile = parseAgentsProfile(mainRoot)
  const chg = dRes.entries.map((e) => e.file)
  const gwHits = await detectGateWeakening(targetRoot, baseLedger.baseSha, baseLedger.baseBranch, { nameStatusEntries: dRes.entries })
  const pol = determineWorkflowPolicy({
    changedFiles: chg,
    ownArchived: [baseLedger.archivedTodoFile, baseLedger.archivedSpecFile, baseLedger.archivedPrdFile].filter(Boolean),
    caseType: baseLedger.caseType,
    highRiskGlobs: profile.highRisk,
    doNotEditGlobs: profile.doNotEdit,
    gateWeakeningHits: gwHits,
    hasRemote: baseLedger.role !== 'local-only',
    hasCiWorkflow: hasRepoCiWorkflow(targetRoot),
    visualFilesChanged: chg.filter((f) => isUiVisualFile(f, { repoRoot: targetRoot })),
    diffText: dRes.diffText ?? null,
    profile,
    hasDevReview: hasSkillSupport(mainRoot, 'dev-review'),
    repoRoot: targetRoot,
  })
  return pol.riskTier === 'low' && !pol.independentReviewRequired
}

/** 计算待审分支相对 `baseSha` 的代码改动基线指纹（A4 防空转）。 */
export async function computeReviewArtifactBaseline({ targetRoot, baseSha, headSha } = {}) {
  if (!targetRoot || !baseSha || !headSha || headSha === 'UNBORN') {
    return { headSha: headSha ?? null, diffSha: null, files: [] }
  }
  const diffRes = await gitDiffRawEntriesAndText(targetRoot, `${baseSha}..${headSha}`)
  if (!diffRes.ok) return { headSha, diffSha: null, files: [] }
  const files = diffRes.entries.map((e) => `${e.status}:${normRel(e.file)}`).sort()
  const digest = sha256Text(`${files.join('\n')}\n${String(diffRes.diffText ?? diffRes.text ?? '')}`)
  return { headSha, diffSha: digest.slice(0, 16), files }
}

/** 构造停损升级结构化证据包（C13/A4），携带热点文件、重复指纹与交接命令。 */
export function buildReviewStopLossPacket({
  taskId, round, headSha, reasons = [], repeatedItems = [], mustFixList = [], excludedReviewers = [], ledgerPath = null,
} = {}) {
  const hotspotFiles = [...new Set((mustFixList ?? []).map((m) => m?.file).filter(Boolean).map(normRel))]
  return {
    code: 'STOP_LOSS_ESCALATE',
    taskId,
    round,
    headSha,
    reasons,
    repeatedFingerprints: (repeatedItems ?? []).map((i) => i.fingerprint).filter(Boolean),
    hotspotFiles,
    excludedReviewers,
    rootCauseHypothesis: '同一阻塞问题连续复现或审查已满 3 轮仍未闭环，局部返工无法收敛，须拆出专项根治单或人工裁决。',
    docPlanBridge: `node ".agents/skills/dev-plan/scripts/doc-plan.mjs" triage --touches-contract --summary "Stop-loss escalation for ${taskId}"`,
    ledgerPath,
    recoveryCommand: `node ".agents/skills/dev-review/scripts/review-pack.mjs" override --task ${taskId} --human-approved --reason "<维护者裁决原因>"`,
  }
}

export const VALID_DISPOSITIONS = new Set(['fixed', 'rebutted-wrong', 'intentional', 'deferred'])

const DETERMINISTIC_FAILURE_RE = /\b(?:arch-?rules|preflight|fixtures|merge-?gate|smoke-?verify|full-?test|quick-?test|BLOCKED_[A-Z0-9_]+|TypeError|SyntaxError|ReferenceError|AssertionError|EPERM|ENOENT|exit(?:\s*code)?\s*[=:]?\s*[1-9]|tests?\s+fail(?:ed|ing)?|CI\s+fail(?:ed|ing)?)\b|(?:单测失败|门禁失败|静态检查失败|退出码\s*[1-9]|架构禁引|死链接)/i
const FILE_LINE_RE = /(?:^|[\s`"'(\[])((?:[A-Za-z0-9_.\u4e00-\u9fa5-]+\/)*[A-Za-z0-9_.\u4e00-\u9fa5-]+\.[A-Za-z0-9]{1,10}):(\d+)(?:-(\d+))?(?::\d+)?(?=$|[\s`"',;.)\]：:])/
const BARE_FILE_RE = /(?:^|[\s`"'(\[])((?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.\u4e00-\u9fa5-]+\.[A-Za-z0-9]{1,10})(?=$|[\s`"',;.)\]：:])/

/** 中文行号写法：`第 88 行`、`第88行`、`第 88-90 行`。 */
const CN_LINE_RE = /第\s*(\d+)(?:\s*[-–—~至到]\s*(\d+))?\s*行/
/** 不带「第」的行号写法：`88 行`。前面的字符不能是数字或「第」，否则「第 88 行」会被重复计一次。 */
const BARE_LINE_RE = /(?:^|[^第\d])\s*(\d+)\s*行/
/** 盘符前缀：`C:/...` 里的盘符不是文件路径的一部分。字母前不能是字母，否则会误伤 `https://` 的 `s:`。 */
const DRIVE_PREFIX_RE = /(?<![A-Za-z0-9])[A-Za-z]:(?=\/)/g

function normRel(p) {
  return posixPath(String(p ?? '')).trim().replace(/^\.\//, '').replace(/^\/+/, '')
}

/**
 * 归一摘要文本里的路径分隔符，供正则抽取文件与行号使用。
 *
 * 归一在这里做一次，而不是给每个正则各加一个反斜杠分支：后者每新增一处路径正则就要再补一遍，
 * 漏掉一处就退回今天的病。
 */
function normalizePathSeparators(text) {
  return String(text ?? '').replace(/\\/g, '/').replace(DRIVE_PREFIX_RE, '')
}

function normSummaryText(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/^(?:c\d+(?:\s*[,，;；、]\s*c\d+)*\s*[:：-]\s*)/i, '')
    .replace(/:\d+(?:-\d+)?(?::\d+)?/g, '')
    .replace(/\bline\s+\d+\b/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ')
    .trim()
}

export function computeFingerprint(criterion, file, summary) {
  const key = [
    criterion ? String(criterion).toUpperCase() : '',
    normRel(file).toLowerCase(),
    normSummaryText(summary),
  ].filter(Boolean).join('|')
  return createHash('sha1').update(key || 'empty').digest('hex').slice(0, 12)
}

export function extractFileAndLines(text) {
  const raw = normalizePathSeparators(text)
  const m = FILE_LINE_RE.exec(raw)
  if (m && !/^https?:/i.test(m[1])) {
    const line = Number(m[2])
    const endLine = m[3] ? Math.max(line, Number(m[3])) : line
    return { file: normRel(m[1]), line: line > 0 ? line : null, endLine: endLine > 0 ? endLine : null }
  }
  const bm = BARE_FILE_RE.exec(raw)
  const file = bm && !/^https?:/i.test(bm[1]) ? normRel(bm[1]) : ''
  // 文件与行号分开取：摘要里写「第 88 行」时，路径仍可来自文件名正则，两者互不依赖。
  // 两者都取不到才算真的没有定位点。
  const range = CN_LINE_RE.exec(raw)
  const bare = range ? null : BARE_LINE_RE.exec(raw)
  const start = range ? Number(range[1]) : (bare ? Number(bare[1]) : null)
  const end = range && range[2] ? Math.max(start, Number(range[2])) : start
  const line = Number.isInteger(start) && start > 0 ? start : null
  return { file, line, endLine: line ? end : null }
}

export function normalizeMustFixObj(obj, idx) {
  const criteria = normalizeMustFixCriteria(obj)
  const criterion = criteria[0]
  const summary = String(obj.summary ?? obj.message ?? obj.text ?? obj.id ?? '').trim()
  const extracted = extractFileAndLines(summary)
  const file = normRel(obj.file ?? '') || extracted.file
  const rawLine = obj.line !== undefined && obj.line !== null ? Number(obj.line) : extracted.line
  const line = Number.isInteger(rawLine) && rawLine > 0 ? rawLine : null
  const rawEnd = obj.endLine !== undefined && obj.endLine !== null ? Number(obj.endLine) : extracted.endLine
  const endLine = line ? (Number.isInteger(rawEnd) && rawEnd >= line ? rawEnd : line) : null
  const fpKey = criteria.length > 1 ? criteria.join(',') : criterion
  const fp = obj.fingerprint ? String(obj.fingerprint).trim() : computeFingerprint(fpKey, file, summary)
  return {
    id: String(obj.id ?? criterion ?? `MF-${idx + 1}`),
    criterion,
    criteria,
    file,
    line,
    endLine,
    summary,
    fingerprint: fp,
    ...(obj.repro ? { repro: String(obj.repro).trim() } : {}),
    ...(obj.rootCause ? { rootCause: String(obj.rootCause).trim() } : {}),
    ...(obj.impact ? { impact: String(obj.impact).trim() } : {}),
    ...(obj.fixHint ? { fixHint: String(obj.fixHint).trim() } : {}),
    gateFailure: Boolean(obj.gateFailure),
    empiricalFailure: Boolean(obj.empiricalFailure),
    status: obj.status ?? 'open',
  }
}

export function parseMustFixItem(raw, idx) {
  if (typeof raw === 'string' && raw.trim().startsWith('{')) {
    try {
      return normalizeMustFixObj(JSON.parse(raw), idx)
    } catch { /* fall back to text */ }
  }
  const text = String(raw ?? '').trim()
  const cMatch = /^(C\d+(?:\s*[,，;；、]\s*C\d+)*)\s*[:：-]\s*(.+)$/i.exec(text)
  const criteria = cMatch ? parseStructuredCriterionIds(cMatch[1]) : []
  const criterion = criteria[0]
  const body = cMatch ? cMatch[2].trim() : text
  const { file, line, endLine } = extractFileAndLines(body)
  const fpKey = criteria.length > 1 ? criteria.join(',') : criterion
  const fp = computeFingerprint(fpKey, file, body)
  return {
    id: criterion ?? `MF-${idx + 1}`,
    criterion,
    criteria,
    file,
    line,
    endLine,
    summary: text,
    fingerprint: fp,
    gateFailure: false,
    empiricalFailure: false,
    status: 'open',
  }
}

/**
 * 两个阻塞项是不是同一个。
 *
 * ## 判据编号只排除、不认定
 *
 * `criterion` 就是 SPEC 的 `C` 编号，同一判据下天然有多条互不相干的缺陷：一条修完，
 * 另一条不该跟着消失。所以编号不同可以直接判「不是同一个」，编号相同什么也证明不了。
 *
 * ## 定位点层：同一文件且行区间相交
 *
 * 单一 `path:line` 落成区间 `[n, n]`。`88` 与 `89` 是两个不相交的单位区间——相邻
 * 不是相同，用一个「差几行以内也算」的容差等于拿可调魔数换掉可证伪的判据。
 *
 * 两边都没有行号时退回「同一文件且归一化摘要逐字相等」：宁可漏并，也不误并。
 */
export function sameBlockerItem(a, b) {
  if (!a || !b) return false

  const ca = String(a.criterion ?? '').trim().toUpperCase()
  const cb = String(b.criterion ?? '').trim().toUpperCase()
  if (ca && cb && ca !== cb) return false

  if (a.fingerprint && b.fingerprint && a.fingerprint === b.fingerprint) return true

  const fa = normRel(a.file).toLowerCase()
  const fb = normRel(b.file).toLowerCase()
  if (fa !== fb) return false

  const ra = lineRange(a)
  const rb = lineRange(b)
  if (ra && rb) return ra.start <= rb.end && ra.end >= rb.start

  // 行号只在一侧出现时，定位点层无从比较，退回文本相等而不是短路成「不同」。
  const sa = normSummaryText(a.summary)
  const sb = normSummaryText(b.summary)
  return Boolean(sa && sb && sa === sb)
}

/** 取条目的行区间；两边都没行号时返回 `null`，交给文本层兜底。 */
function lineRange(item) {
  const start = Number(item.line)
  if (!Number.isInteger(start) || start <= 0) return null
  const rawEnd = Number(item.endLine)
  const end = Number.isInteger(rawEnd) && rawEnd >= start ? rawEnd : start
  return { start, end }
}

/** 解析 unified diff 的新侧 hunk 行区间（纯删除 count=0 锚定在 start，省略 count 按 1，±contextPadding 行）。 */
export function parseDiffHunkRanges(diffText, { contextPadding = 3 } = {}) {
  const chunks = splitDiffByFile(diffText)
  const map = new Map()
  for (const [rawFile, chunk] of chunks.entries()) {
    const file = normRel(rawFile)
    if (!file) continue
    const ranges = map.get(file) ?? []
    for (const line of String(chunk).split('\n')) {
      const m = /^@@\s+-\d+(?:,\d+)?\s+\+(\d+)(?:,(\d+))?\s+@@/.exec(line)
      if (!m) continue
      const start = Number(m[1])
      const count = m[2] !== undefined ? Number(m[2]) : 1
      if (count === 0) {
        const anchor = Math.max(1, start)
        ranges.push({ start: Math.max(1, anchor - contextPadding), end: anchor + contextPadding })
      } else {
        ranges.push({
          start: Math.max(1, start - contextPadding),
          end: Math.max(1, start + count - 1 + contextPadding),
        })
      }
    }
    map.set(file, ranges)
  }
  return map
}

/** 解析 `git range-diff --no-color` 输出的新侧变更/新增提交 SHA（! 与 >）。 */
export function parseRangeDiffNewCommits(text) {
  const shas = []
  for (const rawLine of String(text ?? '').split('\n')) {
    const m = /^\s*(?:\d+|-)\s*:\s*[0-9a-f-]+\s+([!>=<])\s+(?:\d+|-)\s*:\s*([0-9a-f]+)\b/i.exec(rawLine)
    if (!m) continue
    const op = m[1]
    const sha = m[2]
    if ((op === '!' || op === '>') && sha && !/^-+$/.test(sha) && !shas.includes(sha)) {
      shas.push(sha)
    }
  }
  return shas
}

function collectFilesFromShowNameStatusZ(buf, fileRanges) {
  const tokens = Buffer.isBuffer(buf) ? buf.toString('utf8').split('\0') : String(buf ?? '').split('\0')
  for (let i = 0; i < tokens.length; i += 1) {
    const st = tokens[i]?.trim()
    if (!st) continue
    if (/^[RC]/.test(st)) {
      const f = normRel(tokens[i + 2] ?? '')
      i += 2
      if (f && !fileRanges.has(f)) fileRanges.set(f, [])
    } else if (/^[MADTU]/.test(st)) {
      const f = normRel(tokens[i + 1] ?? '')
      i += 1
      if (f && !fileRanges.has(f)) fileRanges.set(f, [])
    }
  }
}

const scopeRangeCache = new Map()

export async function collectIncrementalScope(targetRoot, { prevHead, headSha, baseSha, baseBranch, prevRoundBaseSha, currentBaseSha, roundBaseSha } = {}) {
  if (!targetRoot || !headSha || headSha === 'UNBORN') {
    return { available: false, range: null, fileRanges: new Map() }
  }
  const shaHexRe = /^[0-9a-f]{40,64}$/i
  if (prevHead && shaHexRe.test(prevHead) && shaHexRe.test(headSha)) {
    const cacheKey = `${targetRoot}\0${prevHead}\0${headSha}\0${baseSha ?? ''}`
    if (scopeRangeCache.has(cacheKey)) return scopeRangeCache.get(cacheKey)
  }
  const saveScopeCache = (result) => {
    if (result?.available && prevHead && shaHexRe.test(prevHead) && shaHexRe.test(headSha)) {
      const cacheKey = `${targetRoot}\0${prevHead}\0${headSha}\0${baseSha ?? ''}`
      if (scopeRangeCache.size >= 32) scopeRangeCache.clear()
      scopeRangeCache.set(cacheKey, result)
    }
    return result
  }
  let range = null
  if (prevHead && prevHead !== 'UNBORN') {
    const wtGitDir = resolveGitDirFast(targetRoot)
    const cdTxt = wtGitDir ? readTextSafe(join(wtGitDir, 'commondir')) : null
    const commonDir = wtGitDir ? (cdTxt ? resolve(wtGitDir, cdTxt.trim()) : wtGitDir) : null
    const fastAnc = commonDir ? isAncestorLinearFast(commonDir, prevHead, headSha) : null
    const ancOk = fastAnc !== null ? fastAnc : (await gitRun(targetRoot, ['--no-optional-locks', 'merge-base', '--is-ancestor', prevHead, headSha])).ok
    if (ancOk) range = `${prevHead}..${headSha}`
    else {
      const oldBase = prevRoundBaseSha ?? roundBaseSha?.prevBaseSha
      const newBase = currentBaseSha ?? roundBaseSha?.newBaseSha ?? baseSha
      if (oldBase && newBase) {
        if (oldBase === prevHead) {
          range = `${newBase}..${headSha}`
        } else {
          const oldR = `${oldBase}..${prevHead}`
          const newR = `${newBase}..${headSha}`
          const shaRangeOk = Boolean(commonDir && /^[0-9a-f]{40}\.\.[0-9a-f]{40}$/i.test(oldR) && /^[0-9a-f]{40}\.\.[0-9a-f]{40}$/i.test(newR))
          let commits = shaRangeOk ? getCachedRangeDiffCommits(commonDir, oldR, newR) : null
          if (!commits) {
            const rdRes = await gitRun(targetRoot, ['--no-optional-locks', 'range-diff', '--no-color', oldR, newR])
            if (rdRes.ok) {
              commits = parseRangeDiffNewCommits(rdRes.stdout)
              if (shaRangeOk) setCachedRangeDiffCommits(commonDir, oldR, newR, commits)
            }
          }
          if (commits) {
            const label = `range-diff (${commits.length} changed/new commit(s))`
            if (commits.length === 0) return saveScopeCache({ available: true, range: label, fileRanges: new Map() })
            if (commits.length === 1) {
              const oneRes = await gitRunBuffer(targetRoot, ['--no-optional-locks', 'show', '--format=tformat:', '--raw', '--unified=0', '--no-ext-diff', '--no-color', commits[0]], { maxBuffer: 32 * 1024 * 1024 })
              if (oneRes.ok) {
                const { entries: rawEntries, diffText } = parseRawAndUnifiedDiff(oneRes.stdout)
                const fileRanges = parseDiffHunkRanges(diffText, { contextPadding: 3 })
                for (const e of rawEntries) { const f = normRel(e.file); if (f && !fileRanges.has(f)) fileRanges.set(f, []) }
                return saveScopeCache({ available: true, range: label, fileRanges })
              }
            }
            const [showDiff, showNs] = await Promise.all([
              gitRunBuffer(targetRoot, ['--no-optional-locks', 'show', '--format=tformat:', '--unified=0', '--no-ext-diff', '--no-color', ...commits], { maxBuffer: 32 * 1024 * 1024 }),
              gitRunBuffer(targetRoot, ['--no-optional-locks', 'show', '--format=tformat:', '--name-status', '-z', ...commits]),
            ])
            if (showDiff.ok) {
              const fileRanges = parseDiffHunkRanges(showDiff.stdout.toString('utf8').replace(/\r\n/g, '\n'), { contextPadding: 3 })
              if (showNs.ok) collectFilesFromShowNameStatusZ(showNs.stdout, fileRanges)
              return saveScopeCache({ available: true, range: label, fileRanges })
            }
          }
        }
      }
    }
    if (!range && baseSha && (shaHexRe.test(baseSha) || (await gitRun(targetRoot, ['rev-parse', '--verify', baseSha])).ok)) range = `${baseSha}..${headSha}`
  } else if (baseSha) {
    const fastOk = shaHexRe.test(String(baseSha)) || (await gitRun(targetRoot, ['rev-parse', '--verify', baseSha])).ok
    if (fastOk) range = `${baseSha}..${headSha}`
  }

  if (!range && baseBranch) {
    const mb = await gitRun(targetRoot, ['--no-optional-locks', 'merge-base', baseBranch, headSha])
    if (mb.ok && mb.stdout.trim()) range = `${mb.stdout.trim()}..${headSha}`
  }
  if (!range) return { available: false, range: null, fileRanges: new Map() }

  const rawDiffRes = await gitRunBuffer(targetRoot, [
    '--no-optional-locks', 'diff', '--raw', '--unified=0', '--no-ext-diff', '--no-color', range,
  ], { maxBuffer: 32 * 1024 * 1024 })
  if (!rawDiffRes.ok) return { available: false, range, fileRanges: new Map() }

  const { entries: rawEntries, diffText } = parseRawAndUnifiedDiff(rawDiffRes.stdout)
  const fileRanges = parseDiffHunkRanges(diffText, { contextPadding: 3 })
  for (const e of rawEntries) {
    const f = normRel(e.file)
    if (f && !fileRanges.has(f)) fileRanges.set(f, [])
  }
  return saveScopeCache({ available: true, range, fileRanges })
}

/** 锁 A：历史轮次已触发停损且未经人类解锁时，硬阻断 Round 4+ pass/changes 绕过（退出码 4）。 */
export function checkHistoricalStopLoss(prevRounds, ledger, opts = {}) {
  const hasStopLoss = Array.isArray(prevRounds) && prevRounds.some((r) => Boolean(r.stopLossTriggered))
  if (!hasStopLoss || ledger?.humanApprovedStopLoss) return { blocked: false }
  if (opts['human-approved'] && String(opts.reason ?? '').trim()) {
    return { blocked: false, unlockedNow: true, reason: String(opts.reason).trim() }
  }
  return {
    blocked: true,
    code: 'STOP_LOSS_ESCALATE',
    exitCode: EXIT.HUMAN,
    message: 'STOP_LOSS_ESCALATE: 历史轮次已触发停损且未获人类维护者解锁，禁止继续通过 record 绕过；请先运行 `review-pack.mjs override --human-approved --reason "..."`。',
  }
}

/** 锁 B：硬拒任意轮次（含 Round 1）同 (round, headSha) 重复记账及 Round 2+ 相同 HEAD 原地复审（退出码 3）。 */
export function checkSameHeadRereview({ round, prevRound, prevRounds = [], headSha }) {
  const validHead = Boolean(headSha && headSha !== 'UNBORN')
  if (validHead && Array.isArray(prevRounds)) {
    const dup = prevRounds.find((r) => Number(r?.round) === Number(round) && r?.headSha && r.headSha !== 'UNBORN' && r.headSha === headSha)
    if (dup) {
      return {
        blocked: true,
        code: 'BLOCKED_SAME_HEAD_REREVIEW',
        exitCode: EXIT.FACT,
        message: `BLOCKED_SAME_HEAD_REREVIEW: Round ${round} 在当前 HEAD (${headSha.slice(0, 7)}) 已有审查记录，禁止重复记账或重复发表评审评论；若已修复请提交新 commit 后推进至下一轮。`,
      }
    }
  }
  if (round >= 2 && prevRound?.headSha && prevRound.headSha !== 'UNBORN' && headSha && headSha !== 'UNBORN' && prevRound.headSha === headSha) {
    return {
      blocked: true,
      code: 'BLOCKED_SAME_HEAD_REREVIEW',
      exitCode: EXIT.FACT,
      message: `BLOCKED_SAME_HEAD_REREVIEW: Round ${round} 待审 HEAD (${headSha.slice(0, 7)}) 与 Round ${prevRound.round} 完全相同，实施者必须提交新修复后再复审。`,
    }
  }
  return { blocked: false }
}

function matchesRebutList(mf, rebuts = []) {
  for (const rb of rebuts) {
    if (!rb) continue
    const fid = typeof rb === 'string' ? rb : String(rb.findingId ?? '').trim()
    if (!fid) continue
    const low = fid.toLowerCase()
    if (low === String(mf.id ?? '').toLowerCase() || low === String(mf.fingerprint ?? '').toLowerCase()
      || (mf.criterion && low === mf.criterion.toLowerCase()) || (mf.file && low === mf.file.toLowerCase())) {
      return true
    }
  }
  return false
}

/** 锁 C：Round 2+ 增量视野硬锁，拦截指向未改旧文件/旧行或无据主观新挑刺（退出码 2）。 */
export async function checkIncrementalScopeLock({
  round, verdict, mustFixList, prevOpen, rebuts, targetRoot,
  prevHead, headSha, baseSha, baseBranch, prevRoundBaseSha, currentBaseSha, roundBaseSha, evidence, lastVerifyExitCode,
}) {
  if (round < 2 || verdict !== 'changes' || !Array.isArray(mustFixList) || mustFixList.length === 0) {
    return { blocked: false }
  }
  const scope = await collectIncrementalScope(targetRoot, { prevHead, headSha, baseSha, baseBranch, prevRoundBaseSha, currentBaseSha, roundBaseSha })
  const hasFailedEvidence = Boolean(
    (lastVerifyExitCode !== null && lastVerifyExitCode !== undefined && lastVerifyExitCode !== 0)
    || (evidence && evidence.headSha === headSha && evidence.exitCode !== 0),
  )

  const outOfScope = []
  for (const mf of mustFixList) {
    if ((prevOpen ?? []).some((pm) => sameBlockerItem(mf, pm)) || matchesRebutList(mf, rebuts)) {
      continue
    }
    if (mf.file) {
      if (!scope.available) continue
      const ranges = scope.fileRanges.get(mf.file)
      if (!ranges) {
        outOfScope.push({ item: mf, reason: `文件 ${mf.file} 不在增量 diff (${scope.range}) 改动范围内` })
        continue
      }
      if (mf.line !== null && ranges.length > 0) {
        const mfEnd = mf.endLine ?? mf.line
        const hit = ranges.some((r) => mf.line <= r.end && mfEnd >= r.start)
        if (!hit) {
          outOfScope.push({ item: mf, reason: `${mf.file}:${mf.line} 不在增量修改 hunk（±3 行）范围内` })
        }
      }
    } else if (!mf.gateFailure && !mf.empiricalFailure && !hasFailedEvidence && !DETERMINISTIC_FAILURE_RE.test(mf.summary)) {
      outOfScope.push({ item: mf, reason: 'Round 2+ 无文件路径且未关联确定性门禁/实证失败的新增主观挑刺不允许阻塞合入' })
    }
  }

  if (outOfScope.length > 0) {
    return {
      blocked: true,
      code: 'BLOCKED_OUT_OF_SCOPE_MUST_FIX',
      exitCode: EXIT.FACT,
      range: scope.range,
      outOfScope,
      message: `BLOCKED_OUT_OF_SCOPE_MUST_FIX: Round ${round} 增量视野硬锁拒绝以下越界阻塞项（非阻塞建议请改用 --should-fix 或 --pre-existing）：${outOfScope.map((o) => `[${o.item.id}] ${o.reason}`).join('；')}`,
    }
  }
  return { blocked: false, range: scope.range }
}

/** Pass 门禁阻断核验（`findingsBlocker`），仅在失败实证、缺失 E2E/观察实证或显式 `--enforce-gates` 时阻断虚假 pass。 */
export async function evaluatePassBlockers({
  mainRoot, targetRoot, gitDir, taskId, ledger, headSha, enforceGates = DEFAULT_ENFORCE_GATES, humanApproved = false, receipt = null, opts = {},
}) {
  const blockers = []
  if (ledger?.lastVerifyExitCode !== null && ledger?.lastVerifyExitCode !== undefined && ledger.lastVerifyExitCode !== 0) {
    blockers.push(`任务账本 lastVerifyExitCode=${ledger.lastVerifyExitCode}（verify 未通过）`)
  }
  const evidence = gitDir && taskId ? readVerificationEvidence(gitDir, taskId) : null
  if (evidence) {
    if (evidence.dirty === true) {
      blockers.push('evidence.json 处于脏工作区状态（dirty=true）')
    }
    if (headSha && headSha !== 'UNBORN' && evidence.headSha && evidence.headSha !== headSha) {
      blockers.push(`evidence.headSha (${evidence.headSha.slice(0, 7)}) 与当前 HEAD (${headSha.slice(0, 7)}) 不一致`)
    } else if (!headSha || headSha === 'UNBORN' || evidence.headSha === headSha) {
      const failedGate = Object.entries(evidence.gates ?? {}).find(([, g]) => g && g.headSha === evidence.headSha && (g.exitCode !== 0 || g.errorOnly === true || g.executed === false || g.succeeded === false))
      if (evidence.exitCode !== 0 || evidence.errorOnly === true || failedGate) {
        blockers.push(`evidence.json 记录存在失败或空跑门禁（${failedGate ? failedGate[0] : `exit=${evidence.exitCode}`}）`)
      }
    }
  }

  const hasAgentsProfile = Boolean(mainRoot && existsSync(join(mainRoot, 'AGENTS.md')))
  const profile = mainRoot ? parseAgentsProfile(mainRoot) : null
  let filesRes = null
  let changedFiles = []
  if (targetRoot && (await hasCommits(targetRoot))) {
    const ref = await resolveEffectiveBaseSha(targetRoot, ledger, { gitCommonDir: gitDir })
    filesRes = ref ? await gitDiffRawEntriesAndText(targetRoot, `${ref}..HEAD`) : { ok: false, entries: [] }
    changedFiles = filesRes.ok ? filesRes.entries.filter((e) => e.status !== 'D').map((e) => e.file) : []
  }

  const pol = changedFiles.length > 0
    ? determineWorkflowPolicy({
        changedFiles,
        ownArchived: [ledger?.archivedTodoFile, ledger?.archivedSpecFile, ledger?.archivedPrdFile].filter(Boolean),
        caseType: ledger?.caseType ?? 3,
        highRiskGlobs: profile?.highRisk ?? [],
        doNotEditGlobs: profile?.doNotEdit ?? [],
        visualFilesChanged: changedFiles.filter((f) => isUiVisualFile(f, { repoRoot: targetRoot ?? mainRoot })),
        diffText: filesRes?.diffText ?? null,
        profile,
        hasCiWorkflow: hasRepoCiWorkflow(targetRoot ?? mainRoot),
        repoRoot: targetRoot ?? mainRoot,
      })
    : null

  let staticDocBlocker = null
  if (pol?.staticDocCheckRequired && targetRoot) {
    const docCheck = runLowRiskDocStaticCheck(targetRoot, changedFiles, { diffText: filesRes?.diffText ?? filesRes?.text })
    if (!docCheck.ok) {
      staticDocBlocker = `BLOCKED_STATIC_DOC_CHECK_FAILED: ${docCheck.errors.map((e) => e?.message ?? String(e)).join('；')}`
      blockers.push(staticDocBlocker)
    }
  }

  const shouldEnforceSmokeOnPass = Boolean(
    enforceGates
    || receipt?.mechanicalPackSeen
    || receipt?.empiricalVerified
    || evidence
    || profile?.smokeVerify,
  )
  if (hasAgentsProfile && pol && profile && shouldEnforceSmokeOnPass) {
    if (pol.smokeRequired && pol.riskTier !== 'low' && !isProfileExplicitNone(profile, 'smoke-verify')) {
      const smokeOk = Boolean(
        (evidence && (!headSha || headSha === 'UNBORN' || evidence.headSha === headSha) && !evidence.dirty && evidence.smokeVerifiedOnHead !== false && evidence.gates?.smoke?.exitCode === 0)
        || (receipt?.empiricalVerified && (!headSha || headSha === 'UNBORN' || receipt.empiricalVerified.headSha === headSha) && receipt.empiricalVerified.executed !== false && !receipt.empiricalVerified.errorOnly && receipt.empiricalVerified.smokeExecuted === true),
      )
      const rawE2eObs = (typeof opts['e2e-evidence'] === 'string' && opts['e2e-evidence'].trim())
        || (typeof opts['visual-evidence'] === 'string' && opts['visual-evidence'].trim())
        || ''
      const e2eInput = Boolean(rawE2eObs && validateE2eEvidenceText(rawE2eObs).ok)
      const visEv = String(evidence?.visualCheckEvidence ?? '').trim()
      const e2eObsOk = Boolean(
        hasValidE2eObservationOnHead(evidence, headSha)
        || hasValidE2eObservationOnHead(receipt?.empiricalVerified, headSha)
        || e2eInput
        || (visEv && validateE2eEvidenceText(visEv).ok && (!headSha || evidence.visualVerifiedHead === headSha)),
      )
      if (!smokeOk || !e2eObsOk) {
        blockers.push(`缺少当前 HEAD 的 E2E 运行与观察实证（smokeVerifiedOnHead=${smokeOk}, e2eObservation=${e2eObsOk}）`)
      }
    }

    // 触及界面资源时，实证必须是真附件或真观察：布尔开关自己证明不了任何事。
    const visualProbe = evaluateStoredVisualEvidence({ evidence, policy: pol, headSha })
    if (!visualProbe.ok) blockers.push(visualProbe.reason)
  }

  if (receipt?.faultInjectedAndFailed && !receipt?.faultRestoredClean) {
    blockers.push('存在未还原复绿的故障注入残留（请还原代码并运行 review-pack.mjs check-fault --phase restore）')
  }
  if (
    hasAgentsProfile && pol && profile
    && (receipt?.mechanicalPackSeen || receipt?.empiricalVerified)
    && pol.faultInjectionRequired
    && (pol.runtimeFilesTouched?.length ?? 0) > 0
    && (!isProfileExplicitNone(profile, 'smoke-verify') || hasRealTestCommandsInProfile(profile))
  ) {
    const faultCycleOk = Boolean(
      (receipt?.faultInjectedAndFailed && receipt?.faultRestoredClean)
      || (ledger?.faultRecord?.restoredAt && (!headSha || headSha === 'UNBORN' || ledger.faultRecord.headSha === headSha)),
    )
    if (!faultCycleOk) {
      blockers.push('高风险/单向门变更尚未完成两阶段故障注入闭环（请运行 review-pack.mjs check-fault --phase fail 与 --phase restore）')
    }
  }

  if (enforceGates) {
    if (!ledger?.verifiedHead || (headSha && headSha !== 'UNBORN' && ledger.verifiedHead !== headSha)) {
      blockers.push(`--enforce-gates: verifiedHead (${String(ledger?.verifiedHead ?? 'null').slice(0, 7)}) 与当前 HEAD (${String(headSha ?? '').slice(0, 7)}) 不一致`)
    }
    if (targetRoot && filesRes) {
      const rcptKey = gitDir && headSha && headSha !== 'UNBORN'
        ? await collectGateReceiptKey({ workTreeRoot: targetRoot, gitCommonDir: gitDir, ledger, headSha, profile })
        : { valid: false }
      if (profile?.archRules?.length && changedFiles.length > 0) {
        const cachedArch = rcptKey.valid ? hasReusableGateCheck({ gitCommonDir: gitDir, taskId, key: rcptKey, checkName: 'archRules' }) : null
        if (!cachedArch) {
          const arch = evaluateArchRules(targetRoot, changedFiles, profile.archRules)
          if (!arch.ok) blockers.push(`--enforce-gates: 存在 ${arch.violations.length} 处 arch-rules 禁引违规`)
          else if (rcptKey.valid) writeGateReceipt({ gitCommonDir: gitDir, taskId, key: rcptKey, producer: 'review-locks', checks: { archRules: { ok: true, violations: 0 } } })
        }
      }
      if (!humanApproved && !ledger?.humanApprovedStopLoss) {
        const cachedGw = rcptKey.valid ? hasReusableGateCheck({ gitCommonDir: gitDir, taskId, key: rcptKey, checkName: 'gateWeakening' }) : null
        if (!cachedGw) {
          const gw = await detectGateWeakening(targetRoot, ledger?.baseSha, ledger?.baseBranch, {
            headSha,
            nameStatusEntries: filesRes.ok ? filesRes.entries : undefined,
          })
          if (gw.length > 0) blockers.push(`--enforce-gates: 检测到未授权的门禁弱化改动（${gw.map((h) => h.file).join(', ')}）`)
          else if (rcptKey.valid) writeGateReceipt({ gitCommonDir: gitDir, taskId, key: rcptKey, producer: 'review-locks', checks: { gateWeakening: { ok: true, count: 0 } } })
        }
      }
    }
  }

  if (mainRoot && ledger) {
    const provRels = [ledger.specFile, ledger.archivedSpecFile, ledger.todoFile, ledger.archivedTodoFile, ledger.prdFile, ledger.archivedPrdFile].filter(Boolean)
    if (provRels.length > 0) {
      const provRoot = targetRoot && provRels.some((r) => existsSync(resolve(targetRoot, r))) ? targetRoot : mainRoot
      const implActor = (ledger.claimedBy && ledger.claimedBy !== 'local-agent' ? ledger.claimedBy : null)
        ?? (ledger.agent && ledger.agent !== 'local-agent' ? ledger.agent : null)
        ?? (ledger.implementerId && ledger.implementerId !== 'local-agent' ? ledger.implementerId : null)
      const provCheck = verifyPlanningProvenance({
        mainRoot,
        docRoot: provRoot,
        docRels: provRels,
        taskId,
        ledger,
        implementerId: implActor,
        hostMode: resolveHostMode(opts),
        humanApproved,
        isGit: existsSync(resolve(mainRoot, '.git')),
      })
      if (provCheck.blocked) blockers.push(provCheck.reason)
    }
  }

  const onlyStaticDoc = Boolean(staticDocBlocker && blockers.length === 1)
  return {
    blocked: blockers.length > 0,
    code: onlyStaticDoc ? 'BLOCKED_STATIC_DOC_CHECK_FAILED' : 'BLOCKED_PASS_WITH_OPEN_BLOCKERS',
    exitCode: EXIT.FACT,
    blockers,
    message: onlyStaticDoc
      ? staticDocBlocker
      : (blockers.length > 0 ? `BLOCKED_PASS_WITH_OPEN_BLOCKERS: 存在未收口阻塞门禁，禁止记录 pass：${blockers.join('；')}` : ''),
  }
}

export function normalizeAdvisoryList(items = []) {
  const out = []
  const seen = new Set()
  for (const raw of Array.isArray(items) ? items : []) {
    const clean = String(raw ?? '').replace(/\s+/g, ' ').trim()
    if (!clean) continue
    const key = clean.toLowerCase()
    if (!seen.has(key)) { seen.add(key); out.push(clean) }
  }
  return out
}

export function parseDispositions(rawList = []) {
  const parsed = []
  for (const raw of Array.isArray(rawList) ? rawList : []) {
    const s = String(raw ?? '').trim()
    if (!s) continue
    const idx = s.lastIndexOf(':')
    if (idx <= 0 || idx === s.length - 1) {
      return { ok: false, error: `INVALID_DISPOSITION: --disposition 格式应为 "<idOrFp>:<fixed|rebutted-wrong|intentional|deferred>"，收到：${s}` }
    }
    const idOrFp = s.slice(0, idx).trim()
    const outcome = s.slice(idx + 1).trim().toLowerCase()
    if (!idOrFp || !VALID_DISPOSITIONS.has(outcome)) {
      return { ok: false, error: `INVALID_DISPOSITION: 无效处置枚举 "${outcome}"（仅允许 ${[...VALID_DISPOSITIONS].join(' | ')}）` }
    }
    parsed.push({ idOrFp, outcome })
  }
  return { ok: true, items: parsed }
}

export function computeDispositionStats(rounds = []) {
  const dedup = new Map()
  for (const r of Array.isArray(rounds) ? rounds : []) {
    const rNum = Number(r.round) || 0
    for (const d of Array.isArray(r.dispositions) ? r.dispositions : []) {
      if (!d?.idOrFp || !VALID_DISPOSITIONS.has(d.outcome)) continue
      dedup.set(`${rNum}:${String(d.idOrFp).toLowerCase()}`, d.outcome)
    }
  }
  const counts = { fixed: 0, 'rebutted-wrong': 0, intentional: 0, deferred: 0 }
  for (const outcome of dedup.values()) counts[outcome] += 1
  const total = dedup.size
  const invalidCount = counts['rebutted-wrong'] + counts.intentional
  return {
    ...counts,
    total,
    falsePositiveRate: total > 0 ? Number((invalidCount / total).toFixed(4)) : 0,
  }
}
