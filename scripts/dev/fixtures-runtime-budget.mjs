/**
 * fixtures-runtime-budget.mjs —— 门禁防耗时膨胀静态结构门禁与显式诊断预算工具。
 *
 * 严格零墙钟硬门禁：
 *   - 默认契约检查仅做 100% 确定性的静态结构校验（与机器快慢无关，杜绝共享 CI VM 抖红）；
 *   - 实测耗时诊断仅在显式传入 `--profile --check-budget` / `--enforce-budget` 时使用。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

import { maskLiteralsInCodeLine, stripCodeCommentsLines } from '../../kit/skills/lib/static-gates-lexer.mjs'

export const MAX_DECLARED_CASE_COST_MS = 25000
export const UNDECLARED_SLOW_CASE_MS = 15000
export const ALLOWED_PREFLIGHT_PHASES = Object.freeze(['contracts', 'suite', 'e2e'])
export const EQUIP_LOOP_EXEMPT_FILES = new Set([
  'fixtures-helpers.mjs',
  'fixtures-equip.mjs',
  'fixtures-onboarding.mjs',
  'fixtures-brownfield-onboarding.mjs',
  'fixtures-w6a-survey-handoff.mjs',
])

/** 读取 `PF_WORKER_BUDGET` 正整数核预算上界；未设或非法时返回 `null`。 */
export function parseWorkerBudget(env = process.env) {
  const raw = env?.PF_WORKER_BUDGET
  if (raw === undefined || raw === null || String(raw).trim() === '') return null
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 1) return null
  return Math.floor(n)
}

function buildMaskedCode(src) {
  const noComments = stripCodeCommentsLines(src, 'mjs')
  return noComments.map((line) => maskLiteralsInCodeLine(line, 'mjs')).join('\n')
}

function lineNumberAt(text, offset) {
  let line = 1
  for (let i = 0; i < offset && i < text.length; i += 1) {
    if (text[i] === '\n') line += 1
  }
  return line
}

function findMatchingDelim(text, openIdx, openCh, closeCh) {
  let depth = 0
  for (let i = openIdx; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === openCh) depth += 1
    else if (ch === closeCh) {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

function splitTopLevelItems(inner) {
  const items = []
  let pDepth = 0
  let bDepth = 0
  let cDepth = 0
  let start = 0
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]
    if (ch === '(') pDepth += 1
    else if (ch === ')') pDepth = Math.max(0, pDepth - 1)
    else if (ch === '[') bDepth += 1
    else if (ch === ']') bDepth = Math.max(0, bDepth - 1)
    else if (ch === '{') cDepth += 1
    else if (ch === '}') cDepth = Math.max(0, cDepth - 1)
    else if (ch === ',' && pDepth === 0 && bDepth === 0 && cDepth === 0) {
      items.push({ text: inner.slice(start, i), offset: start })
      start = i + 1
    }
  }
  const tail = inner.slice(start)
  if (tail.trim()) items.push({ text: tail, offset: start })
  return items
}

/**
 * 静态扫描夹具源码中 `cases.push([name, fn, costMs])` 声明的成本：
 * 拦截 `costMs > MAX_DECLARED_CASE_COST_MS` 的巨型串行用例，倒逼拆分为并行用例。
 */
export function scanDeclaredCaseCosts(src, fileName = '<memory>', { maxCostMs = MAX_DECLARED_CASE_COST_MS, _masked = null } = {}) {
  const raw = String(src ?? '')
  if (!raw.includes('cases.push')) return []
  const masked = _masked ?? buildMaskedCode(raw)
  const violations = []
  const pushRe = /\bcases\.push\s*\(/g
  let m
  while ((m = pushRe.exec(masked)) !== null) {
    const parenOpen = masked.indexOf('(', m.index)
    const parenClose = findMatchingDelim(masked, parenOpen, '(', ')')
    if (parenClose < 0) break
    const callInner = masked.slice(parenOpen + 1, parenClose)
    const firstNonWs = callInner.search(/\S/)
    if (firstNonWs < 0 || callInner[firstNonWs] !== '[') continue
    const arrOpen = parenOpen + 1 + firstNonWs
    const arrClose = findMatchingDelim(masked, arrOpen, '[', ']')
    if (arrClose < 0 || arrClose > parenClose) continue
    const elems = splitTopLevelItems(masked.slice(arrOpen + 1, arrClose))
    if (elems.length < 3) continue
    const costRaw = elems[2].text.trim().replace(/_/g, '')
    if (!/^\d+(?:\.\d+)?$/.test(costRaw)) continue
    const costMs = Number(costRaw)
    if (costMs > maxCostMs) {
      const line = lineNumberAt(masked, arrOpen + 1 + elems[2].offset)
      violations.push({
        file: fileName,
        line,
        costMs,
        maxCostMs,
        rule: 'runtime-budget.max-case-cost',
        message: `${fileName}:${line} 声明单用例成本 ${costMs}ms 超过上限 ${maxCostMs}ms——请将巨型串行循环拆分为独立并行用例`,
      })
    }
  }
  return violations
}

/**
 * 静态扫描非装备专题夹具源码，拦截循环体内裸调 `equip(` 的高开销写法，
 * 引导复用 `seedEquippedSkills` / `cloneSeededEquippedRepo`。
 */
export function scanEquipCallsInLoops(src, fileName = '<memory>', { exemptFiles = EQUIP_LOOP_EXEMPT_FILES, _masked = null } = {}) {
  if (exemptFiles.has(basename(String(fileName)))) return []
  const raw = String(src ?? '')
  if (!/\bequip\s*\(/.test(raw)) return []
  const masked = _masked ?? buildMaskedCode(raw)
  const violations = []
  const len = masked.length
  let i = 0
  let braceDepth = 0
  const loopBraceDepths = []
  let pendingLoopHeader = false
  let singleStmtLoop = false
  let singleStmtParen = 0

  const isIdentStart = (ch) => /[A-Za-z_$]/.test(ch)
  const isIdentChar = (ch) => /[A-Za-z0-9_$]/.test(ch)

  while (i < len) {
    const ch = masked[i]
    if (ch === '{') {
      braceDepth += 1
      if (pendingLoopHeader) {
        loopBraceDepths.push(braceDepth)
        pendingLoopHeader = false
      }
      i += 1
      continue
    }
    if (ch === '}') {
      while (loopBraceDepths.length > 0 && loopBraceDepths[loopBraceDepths.length - 1] >= braceDepth) {
        loopBraceDepths.pop()
      }
      braceDepth = Math.max(0, braceDepth - 1)
      i += 1
      continue
    }
    if (singleStmtLoop) {
      if (ch === '(') singleStmtParen += 1
      else if (ch === ')') singleStmtParen = Math.max(0, singleStmtParen - 1)
      else if ((ch === ';' || ch === '\n') && singleStmtParen === 0) {
        singleStmtLoop = false
      }
    }
    if (isIdentStart(ch)) {
      const start = i
      let end = i + 1
      while (end < len && isIdentChar(masked[end])) end += 1
      const word = masked.slice(start, end)
      let prevIdx = start - 1
      while (prevIdx >= 0 && /\s/.test(masked[prevIdx])) prevIdx -= 1
      const prevCh = prevIdx >= 0 ? masked[prevIdx] : ''

      if ((word === 'for' || word === 'while') && prevCh !== '.') {
        let j = end
        while (j < len && /\s/.test(masked[j])) j += 1
        if (word === 'for' && masked.slice(j, j + 5) === 'await' && !isIdentChar(masked[j + 5] ?? '')) {
          j += 5
          while (j < len && /\s/.test(masked[j])) j += 1
        }
        if (masked[j] === '(') {
          const closeParen = findMatchingDelim(masked, j, '(', ')')
          if (closeParen > j) {
            let k = closeParen + 1
            while (k < len && /\s/.test(masked[k])) k += 1
            if (masked[k] === '{') pendingLoopHeader = true
            else if (masked[k] && masked[k] !== ';') {
              singleStmtLoop = true
              singleStmtParen = 0
            }
            i = closeParen + 1
            continue
          }
        }
      } else if (word === 'do' && prevCh !== '.') {
        let j = end
        while (j < len && /\s/.test(masked[j])) j += 1
        if (masked[j] === '{') pendingLoopHeader = true
        i = end
        continue
      } else if (word === 'equip' && prevCh !== '.' && (loopBraceDepths.length > 0 || singleStmtLoop)) {
        let j = end
        while (j < len && /\s/.test(masked[j])) j += 1
        if (masked[j] === '(') {
          const line = lineNumberAt(masked, start)
          violations.push({
            file: fileName,
            line,
            rule: 'runtime-budget.equip-in-loop',
            message: `${fileName}:${line} 在循环体内裸调 equip()——请改用 seedEquippedSkills 或 cloneSeededEquippedRepo 复用共享种子`,
          })
        }
      }
      i = end
      continue
    }
    i += 1
  }
  return violations
}

/** 校验全部 `runner: 'preflight'` 故障注入均显式声明合法 `phase`（contracts | suite | e2e）。 */
export function checkPreflightInjectionPhases(injections, { allowedPhases = ALLOWED_PREFLIGHT_PHASES } = {}) {
  const allowed = new Set(allowedPhases)
  const violations = []
  let checked = 0
  for (const entry of injections ?? []) {
    if (!entry || entry.runner !== 'preflight') continue
    checked += 1
    if (typeof entry.phase !== 'string' || !allowed.has(entry.phase)) {
      violations.push({
        id: entry.id ?? 'unknown',
        phase: entry.phase ?? null,
        rule: 'runtime-budget.preflight-phase',
        message: `preflight 故障注入 ${entry.id ?? 'unknown'} 缺少或声明了非法 phase（当前：${String(entry.phase ?? 'none')}，允许：${[...allowed].join(' | ')}）`,
      })
    }
  }
  return { ok: violations.length === 0, checked, violations }
}

/** 静态扫描 `scripts/dev/injections-data-*.mjs` 中的 `runner: 'preflight'` 注入对象并校验 `phase`。 */
export function scanPreflightInjectionPhasesInDir(devDir, { allowedPhases = ALLOWED_PREFLIGHT_PHASES, readText = null } = {}) {
  if (!existsSync(devDir)) return { ok: true, checked: 0, violations: [] }
  const readFn = typeof readText === 'function' ? readText : (p) => readFileSync(p, 'utf8')
  const files = readdirSync(devDir).filter((n) => /^injections-data-[^/]+\.mjs$/.test(n)).sort()
  const extracted = []
  for (const file of files) {
    const raw = readFn(join(devDir, file))
    if (!/\brunner\s*:\s*['"]preflight['"]/.test(raw)) continue
    const noCommentsLines = stripCodeCommentsLines(raw, 'mjs')
    const noComments = noCommentsLines.join('\n')
    const masked = noCommentsLines.map((line) => maskLiteralsInCodeLine(line, 'mjs')).join('\n')
    const runnerRe = /\brunner\s*:\s*['"]preflight['"]/g
    let m
    while ((m = runnerRe.exec(noComments)) !== null) {
      let objStart = -1
      let depth = 0
      for (let i = m.index; i >= 0; i -= 1) {
        const ch = masked[i]
        if (ch === '}') depth += 1
        else if (ch === '{') {
          if (depth === 0) { objStart = i; break }
          depth -= 1
        }
      }
      if (objStart < 0) continue
      const objEnd = findMatchingDelim(masked, objStart, '{', '}')
      if (objEnd < 0) continue
      const block = noComments.slice(objStart, objEnd + 1)
      const id = /\bid\s*:\s*['"]([^'"]+)['"]/.exec(block)?.[1] ?? `${file}:${lineNumberAt(noComments, objStart)}`
      const phase = /\bphase\s*:\s*['"]([^'"]+)['"]/.exec(block)?.[1] ?? undefined
      extracted.push({ id, runner: 'preflight', phase, file })
    }
  }
  return checkPreflightInjectionPhases(extracted, { allowedPhases })
}

/** 统一运行防耗时膨胀静态结构门禁（100% 确定性，零墙钟检查）。 */
export function checkRuntimeBudgetContracts(repoRoot, { injections = null, readText = null } = {}) {
  const devDir = join(repoRoot, 'scripts', 'dev')
  const readFn = typeof readText === 'function' ? readText : (p) => readFileSync(p, 'utf8')
  const violations = []
  let scannedFixtureFiles = 0

  if (existsSync(devDir)) {
    const fixtureFiles = readdirSync(devDir).filter((n) => /^fixtures-[^/]+\.mjs$/.test(n)).sort()
    for (const file of fixtureFiles) {
      scannedFixtureFiles += 1
      const text = readFn(join(devDir, file))
      const rel = `scripts/dev/${file}`
      const needCost = text.includes('cases.push')
      const needEquip = !EQUIP_LOOP_EXEMPT_FILES.has(file) && /\bequip\s*\(/.test(text)
      const sharedMasked = (needCost && needEquip) ? buildMaskedCode(text) : null
      if (needCost) violations.push(...scanDeclaredCaseCosts(text, rel, { _masked: sharedMasked }))
      if (needEquip) violations.push(...scanEquipCallsInLoops(text, rel, { _masked: sharedMasked }))
    }
  }

  const phaseRes = Array.isArray(injections)
    ? checkPreflightInjectionPhases(injections)
    : scanPreflightInjectionPhasesInDir(devDir, { readText: readFn })
  violations.push(...phaseRes.violations)

  return {
    ok: violations.length === 0,
    violations,
    scannedFixtureFiles,
    checkedPreflightInjections: phaseRes.checked,
  }
}

/** 显式 `--profile --check-budget` 诊断：识别未声明成本但实测达到阈值的慢用例。 */
export function evaluateProfileBudget(timings, caseCosts = [], { thresholdMs = UNDECLARED_SLOW_CASE_MS } = {}) {
  const undeclaredSlow = []
  for (const item of timings ?? []) {
    const ms = Number(item?.ms)
    const declared = Number(caseCosts[item?.index]) > 0 ? Number(caseCosts[item.index]) : 0
    if (Number.isFinite(ms) && ms >= thresholdMs && declared === 0) {
      undeclaredSlow.push({ index: item.index, name: item.name, ms, worker: item.worker ?? '' })
    }
  }
  undeclaredSlow.sort((a, b) => b.ms - a.ms)
  return {
    ok: undeclaredSlow.length === 0,
    thresholdMs,
    undeclaredSlow,
    totalCases: (timings ?? []).length,
  }
}

export function formatProfileBudgetReport(report) {
  if (!report || report.ok) {
    return `[budget] 0 个未声明成本的慢用例（阈值 >=${report?.thresholdMs ?? UNDECLARED_SLOW_CASE_MS}ms）。`
  }
  const lines = [
    `[budget] 发现 ${report.undeclaredSlow.length} 个未声明成本的慢用例（>=${report.thresholdMs}ms 且 cost === 0）：`,
  ]
  for (const item of report.undeclaredSlow) {
    lines.push(`  ${String(item.ms).padStart(6)}ms [#${item.index}${item.worker ? ` ${item.worker}` : ''}] ${item.name}`)
  }
  return lines.join('\n')
}

/** 汇总 `merge-gate.mjs` 分阶段耗时与最慢 Top-5 只读诊断数据。 */
export function buildMergeGateTimingSummary(executed, stageDurationsMs = {}, totalWallMs = 0) {
  const top5 = [...(executed ?? [])]
    .filter((item) => item && Number.isFinite(item.durationMs))
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, 5)
    .map((item) => ({
      cmd: String(item.cmd ?? '').split('\n')[0].slice(0, 90),
      stage: item.stage ?? 'unknown',
      durationMs: item.durationMs,
      status: item.status,
    }))
  return {
    totalWallMs: Math.max(0, Math.round(Number(totalWallMs) || 0)),
    stages: { ...stageDurationsMs },
    top5,
  }
}
