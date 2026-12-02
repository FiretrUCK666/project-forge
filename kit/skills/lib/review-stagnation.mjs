/**
 * review-stagnation.mjs —— 精细指纹 2 轮停滞熔断器与单次新假设重置原语。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块与同层 lib/）：
 *   - 精细指纹：`(gateId | primaryFile | normalizedErrorSig)`；
 *   - 进度防误熔断：若错误数严格下降或 `diffSha` 推进并出现新错误签名，绝不误触发停滞；
 *   - 2 轮同指纹无收敛熔断 -> `BLOCKED_STAGNATION_MELTDOWN`（exit 3），允许 `--reset-stagnation --hypothesis "<新假设>"` 最多重置 1 次；
 *   - 3 轮耗尽（或重置后再次停滞）-> 自动转 `waiting_human`（`BLOCKED_STAGNATION_WAITING_HUMAN`，exit 4，禁发绕过 `Next:`）。
 */

import { createHash } from 'node:crypto'

import { EXIT } from './exit-codes.mjs'
import { normRel } from './git-core.mjs'

export const DEFAULT_MAX_STAGNANT_ROUNDS = 2
export const DEFAULT_MAX_TOTAL_ROUNDS = 3
export const DEFAULT_MAX_STAGNATION_RESETS = 1

const ANSI_RE = /\x1B\[[0-9;]*[A-Za-z]/g
const ISO_TS_RE = /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\b/g
const ABS_TEMP_PATH_RE = /(?:[A-Za-z]:\\|\/)(?:tmp|var\/folders|Users\/[^/\\]+\/AppData\/Local\/Temp)[^\s:'"`)}\]]*/gi
const LINE_COL_RE = /(?::\d+(?::\d+)?|\bline\s+\d+(?:,\s*col(?:umn)?\s+\d+)?)/gi

/** 归一化错误签名：剔除 ANSI、时间戳、临时目录与波动行号，保留核心逻辑错误形态。 */
export function normalizeErrorSignature(raw) {
  return String(raw ?? '')
    .replace(ANSI_RE, '')
    .replace(ISO_TS_RE, '<ts>')
    .replace(ABS_TEMP_PATH_RE, '<tmp>')
    .replace(LINE_COL_RE, ':<n>')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, 240)
}

/** 计算精细三元组停滞指纹 `(gateId | primaryFile | normalizedErrorSig)`。 */
export function computeStagnationFingerprint({
  gateId = 'review',
  primaryFile = '',
  errorSig = '',
} = {}) {
  const cleanGate = String(gateId ?? 'review').trim().toLowerCase() || 'review'
  const cleanFile = normRel(primaryFile) || '(repo)'
  const cleanSig = normalizeErrorSignature(errorSig) || '(unknown)'
  const key = `${cleanGate} | ${cleanFile} | ${cleanSig}`
  const sha256 = createHash('sha256').update(key).digest('hex').slice(0, 16)
  return {
    key,
    gateId: cleanGate,
    primaryFile: cleanFile,
    normalizedErrorSig: cleanSig,
    sha256,
  }
}

/**
 * 评估新一轮失败样本是否触发停滞熔断或 3 轮耗尽转人工（`waiting_human`, exit 4）。
 */
export function evaluateStagnationState(prevState = null, sample = {}, {
  maxStagnantRounds = DEFAULT_MAX_STAGNANT_ROUNDS,
  maxTotalRounds = DEFAULT_MAX_TOTAL_ROUNDS,
  maxResets = DEFAULT_MAX_STAGNATION_RESETS,
} = {}) {
  const prev = prevState && typeof prevState === 'object' ? prevState : {}
  const history = Array.isArray(prev.history) ? [...prev.history] : []
  const resetCount = Number.isInteger(Number(prev.resetCount)) ? Number(prev.resetCount) : 0
  const fp = computeStagnationFingerprint({
    gateId: sample.gateId,
    primaryFile: sample.primaryFile,
    errorSig: sample.errorSig,
  })
  const rawErrCount = sample.errorCount
  const hasValidErrCount = rawErrCount !== null && rawErrCount !== undefined
    && typeof rawErrCount !== 'boolean'
    && !(typeof rawErrCount === 'string' && rawErrCount.trim() === '')
  const parsedErrCount = hasValidErrCount ? Number(rawErrCount) : Number.NaN
  const errorCount = Number.isFinite(parsedErrCount) ? Math.max(0, parsedErrCount) : null
  const diffSha = sample.diffSha ? String(sample.diffSha).trim() : null
  const round = Number.isInteger(Number(sample.round)) ? Number(sample.round) : (history.length + 1)

  const lastEntry = history.length > 0 ? history[history.length - 1] : null
  const prevWasReset = prev.lastAction === 'reset'
  const sameFingerprint = Boolean(!prevWasReset && lastEntry?.fingerprint?.key === fp.key)
  const errorCountDecreased = Boolean(
    !prevWasReset
    && lastEntry
    && Number.isFinite(lastEntry.errorCount)
    && errorCount !== null
    && errorCount < lastEntry.errorCount,
  )
  const diffProgressedWithNewError = Boolean(
    !prevWasReset
    && lastEntry?.diffSha
    && diffSha
    && lastEntry.diffSha !== diffSha
    && !sameFingerprint,
  )

  const progressed = errorCountDecreased || diffProgressedWithNewError || !sameFingerprint
  const prevConsecutive = prevWasReset ? 0 : (Number(prev.consecutiveStagnant) || 0)
  const consecutiveStagnant = progressed ? 1 : (prevConsecutive + 1)
  const totalFailureRounds = (Number(prev.totalFailureRounds) || 0) + 1

  const nextEntry = {
    round,
    at: new Date().toISOString(),
    fingerprint: fp,
    errorCount,
    diffSha,
    progressed,
  }
  const nextHistory = [...history, nextEntry].slice(-12)

  let status = 'active'
  let stagnated = false
  let escalated = false
  let code = null
  let exitCode = EXIT.OK
  let reason = null
  let next = null

  const hitRoundLimit = totalFailureRounds >= maxTotalRounds
  const hitStagnation = consecutiveStagnant >= maxStagnantRounds

  if (hitRoundLimit || (hitStagnation && resetCount >= maxResets)) {
    status = 'waiting_human'
    stagnated = true
    escalated = true
    code = 'BLOCKED_STAGNATION_WAITING_HUMAN'
    exitCode = EXIT.HUMAN
    reason = hitRoundLimit
      ? `BLOCKED_STAGNATION_WAITING_HUMAN: 连续失败已耗尽 ${totalFailureRounds}/${maxTotalRounds} 轮上限，已自动转入 waiting_human 等待人类介入决策。`
      : `BLOCKED_STAGNATION_WAITING_HUMAN: 已用尽 ${resetCount}/${maxResets} 次新假设重置后再次在同指纹（${fp.key}）停滞，已自动转入 waiting_human。`
  } else if (hitStagnation) {
    status = 'stagnated'
    stagnated = true
    escalated = false
    code = 'BLOCKED_STAGNATION_MELTDOWN'
    exitCode = EXIT.FACT
    reason = `BLOCKED_STAGNATION_MELTDOWN: 连续 ${consecutiveStagnant} 轮在同一精细指纹（${fp.key}）未收敛且错误数未下降；请换新根因假设后执行 --reset-stagnation --hypothesis "<新假设>"（每任务限 1 次）或交人类拍板。`
    next = 'node ".agents/skills/dev-review/scripts/review-pack.mjs" override --task <taskId> --reset-stagnation --hypothesis "<新假设>"'
  }

  const state = {
    status,
    consecutiveStagnant,
    totalFailureRounds,
    resetCount,
    lastAction: 'evaluate',
    lastFingerprint: fp,
    resets: Array.isArray(prev.resets) ? [...prev.resets] : [],
    history: nextHistory,
    updatedAt: nextEntry.at,
  }

  return {
    ok: !stagnated,
    status,
    stagnated,
    escalated,
    progressed,
    errorCountDecreased,
    code,
    exitCode,
    reason,
    next,
    fingerprint: fp,
    state,
  }
}

/**
 * 申请单次新假设重置（`--reset-stagnation --hypothesis "<新假设>"`），每任务严格限 1 次。
 */
export function applyStagnationReset(prevState = null, {
  hypothesis = '',
  actor = 'implementer',
  maxResets = DEFAULT_MAX_STAGNATION_RESETS,
} = {}) {
  const cleanHyp = String(hypothesis ?? '').trim()
  if (cleanHyp.length < 8) {
    return {
      ok: false,
      blocked: true,
      code: 'BLOCKED_MISSING_HYPOTHESIS',
      exitCode: EXIT.USAGE,
      reason: 'BLOCKED_MISSING_HYPOTHESIS: --reset-stagnation 必须附带不少于 8 字的具体 --hypothesis "<新根因假设>"。',
    }
  }
  const prev = prevState && typeof prevState === 'object' ? prevState : {}
  const resetCount = Number.isInteger(Number(prev.resetCount)) ? Number(prev.resetCount) : 0
  if (resetCount >= maxResets) {
    return {
      ok: false,
      blocked: true,
      code: 'BLOCKED_STAGNATION_RESET_EXHAUSTED',
      exitCode: EXIT.FACT,
      reason: `BLOCKED_STAGNATION_RESET_EXHAUSTED: 本任务已使用 ${resetCount}/${maxResets} 次停滞重置额度，禁止再次重置；请转入 waiting_human 由人类裁决。`,
    }
  }
  const now = new Date().toISOString()
  const resets = [
    ...(Array.isArray(prev.resets) ? prev.resets : []),
    { at: now, actor: String(actor || 'implementer').trim(), hypothesis: cleanHyp },
  ]
  const state = {
    ...prev,
    status: 'active',
    consecutiveStagnant: 0,
    resetCount: resetCount + 1,
    lastAction: 'reset',
    resets,
    updatedAt: now,
  }
  return { ok: true, blocked: false, resetCount: state.resetCount, remainingResets: Math.max(0, maxResets - state.resetCount), state }
}

/**
 * 统一协调 2 轮精细停滞熔断（exit 3 + `--reset-stagnation`）与 3 轮硬停损（exit 4 `waiting_human`）。
 */
export function coordinateReviewStopLossAndStagnation({
  sl = {},
  stagnationResult = null,
  humanApproved = false,
  prevResetCount = 0,
  maxResets = DEFAULT_MAX_STAGNATION_RESETS,
} = {}) {
  const repeatedWithoutProgress = Boolean(sl.repeatedTrigger && !stagnationResult?.errorCountDecreased)
  const hitEscalation = !humanApproved && Boolean(
    sl.maxRoundsExceeded
    || stagnationResult?.escalated
    || (repeatedWithoutProgress && prevResetCount >= maxResets),
  )
  const hitMeltdown = !humanApproved && !hitEscalation && Boolean(
    stagnationResult?.stagnated
    || (repeatedWithoutProgress && prevResetCount < maxResets),
  )
  const waitingHuman = hitEscalation && Boolean(stagnationResult?.escalated || (repeatedWithoutProgress && prevResetCount >= maxResets))
  const reasons = [...(Array.isArray(sl.reasons) ? sl.reasons : [])]
  if (stagnationResult?.escalated && stagnationResult.reason && !reasons.includes(stagnationResult.reason)) {
    reasons.push(stagnationResult.reason)
  }
  const meltdownReason = hitMeltdown
    ? (stagnationResult?.reason
      || `BLOCKED_STAGNATION_MELTDOWN: 连续 2 轮出现相同阻塞项且未见收敛；请换新根因假设后执行 --reset-stagnation --hypothesis "<新假设>"（每任务限 ${maxResets} 次）或交人类拍板。`)
    : null
  let nextState = stagnationResult?.state ?? null
  if (hitMeltdown && nextState && nextState.status !== 'stagnated') {
    nextState = {
      ...nextState,
      status: 'stagnated',
      consecutiveStagnant: Math.max(DEFAULT_MAX_STAGNANT_ROUNDS, Number(nextState.consecutiveStagnant) || 0),
    }
  } else if (waitingHuman && nextState && nextState.status !== 'waiting_human') {
    nextState = { ...nextState, status: 'waiting_human' }
  }
  return {
    effectiveStopLoss: hitEscalation,
    effectiveStopReasons: hitEscalation ? reasons : [],
    stagnationMeltdown: hitMeltdown,
    meltdownReason,
    waitingHuman,
    nextStagnationState: nextState,
  }
}

/** 构造 2 轮停滞熔断（exit 3）的结构化 JSON 载荷与可读文本行。 */
export function buildStagnationMeltdownOutput({
  taskId, round, headSha, reviewerId, reason, stagnationState, mustFixList = [], excludedReviewers = [], ledgerPath, githubSync,
} = {}) {
  const resetCmd = `node ".agents/skills/dev-review/scripts/review-pack.mjs" override --task ${taskId} --reset-stagnation --hypothesis "<新根因假设>"`
  const payload = {
    ok: false,
    blocked: true,
    status: 'BLOCKED_STAGNATION_MELTDOWN',
    code: 'BLOCKED_STAGNATION_MELTDOWN',
    exitCode: EXIT.FACT,
    taskId,
    round,
    headSha,
    reviewerId,
    reason,
    stagnation: stagnationState ?? null,
    mustFixCount: mustFixList.length,
    unresolvedMustFix: mustFixList,
    excludedReviewers,
    ledgerPath,
    githubSync,
    nextStep: resetCmd,
  }
  const lines = [
    'BLOCKED_STAGNATION_MELTDOWN',
    `Task     : ${taskId} | Round ${round} | HEAD ${headSha}`,
    `Exit Code: ${EXIT.FACT} (stagnation meltdown: 1 reset allowed with new hypothesis)`,
    `Reason   : ${reason}`,
    ...(mustFixList.length > 0 ? ['Open Must-Fix:', ...mustFixList.map((m) => `  - [${m.id}] (fp:${m.fingerprint}) ${m.summary}`)] : []),
  ]
  return { resetCmd, payload, lines }
}

/**
 * 同一次独立盲审的条件双镜头展开计划：
 *   - Case 1 非高风险：免审；
 *   - 低风险 Case 2（小改动、无高风险/单向门/新增公共抽象/导入图变化）：仅镜头 A（正确性、验收标准与测试）；
 *   - Case >= 3 / 高风险 / 单向门 / 高 Churn / 新增公共抽象 / 依赖图变化：同一次盲审同步展开镜头 A + 镜头 B（Deletion Test 与架构抽象审查）。
 */
export function evaluateReviewLensPlan({ diff = null, task = null, hrHits = [], doorAssessment = null } = {}) {
  const caseNum = Number(task?.caseType ?? 3)
  const files = [...(diff?.files ?? []).map((f) => f.file), ...(diff?.untracked ?? [])]
  const diffText = String(diff?.text ?? '')
  const isOneWay = doorAssessment?.doorType === 'one-way'
  const hasHighRisk = (hrHits?.length ?? 0) > 0
  if (caseNum === 1 && !hasHighRisk && !isOneWay) {
    return { exempt: true, lenses: [], lensA: false, lensB: false, reason: 'case-1-low-risk-exempt', lensBChecklist: [] }
  }
  const highChurn = files.length >= 6 || Number(diff?.bytes ?? 0) >= 12000
  const hasNewPublicExport = /^\+(?!\+)\s*(?:export\s+(?:default\s+|async\s+)?(?:function|const|class|interface|type)\s+|pub\s+(?:fn|struct|enum|trait)\s+)/m.test(diffText)
  const hasImportDelta = /^\+(?!\+)\s*(?:import\s+.+\s+from\s+['"]|export\s+.+\s+from\s+['"])/m.test(diffText)
  const expandLensB = caseNum >= 3 || hasHighRisk || isOneWay || highChurn || hasNewPublicExport || hasImportDelta
  const triggers = []
  if (caseNum >= 3) triggers.push(`case-${caseNum}`)
  if (hasHighRisk) triggers.push('high-risk')
  if (isOneWay) triggers.push('one-way')
  if (highChurn) triggers.push('high-churn')
  if (hasNewPublicExport) triggers.push('new-public-abstraction')
  if (hasImportDelta) triggers.push('import-graph-delta')
  return {
    exempt: false,
    lenses: expandLensB ? ['A', 'B'] : ['A'],
    lensA: true,
    lensB: expandLensB,
    triggers,
    reason: expandLensB ? `dual-lens:${triggers.join(',')}` : 'low-risk-case-2-lens-a-only',
    lensBChecklist: expandLensB
      ? [
          'Deletion Test: 是否可删除或合并到现有单源模块而不叠加平行抽象',
          '架构边界: 检查单向依赖、Plumbing/Porcelain 分层与循环导入风险',
          '公共契约面: 核对新增导出符号、CLI 选项与回滚边界是否最小化',
        ]
      : [],
  }
}
