/**
 * write-probe-audit.mjs —— 全量扫描 kit/skills/ 写入口与裸 probeGitHubEnv 调用的共享静态门禁。
 *
 * 供 scripts/dev/preflight-suite.mjs 与 scripts/dev/fixtures-handoff-review.mjs 共同复用，
 * 先调用 stripCodeCommentsLines 剥除注释，再剥离字符串/模板/正则字面量并对 probeGitHubEnv(...)
 * 执行括号平衡提取，兼顾任意键序与多行对象参数。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { stripCodeCommentsLines } from '../../kit/skills/lib/static-gates-lexer.mjs'

export const WRITE_PROBE_SKIP_FILES = new Set([
  'kit/skills/lib/platform.mjs',
  'kit/skills/lib/platform-probe.mjs',
  'kit/skills/lib/github-client.mjs',
  'kit/skills/lib/github-labels.mjs',
  'kit/skills/lib/task-backend-local.mjs',
  'kit/skills/lib/task-backend.mjs',
])

const MEMBER_WRITE_CALL_RE = /(?:\.|\?\.\s*)(createIssue|postComment|addLabels|removeLabel|createPr|mergePr|updatePrBase|claimTask|releaseTask|getCommitChecks|findOpenPrForBranch|listOpenPrsByBase|closePr|closeIssue)\s*\(/g
const BARE_WRITE_CALL_RE = /(?<![.\w$])(createIssue|removeLabel)\s*\(/g
const PROBE_FOR_WRITE_CALL_RE = /\bprobeForWrite\s*\(/g
const PROBE_ENV_CALL_RE = /\bprobeGitHubEnv\s*\(/g

function walkMjsFiles(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.worktrees') continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walkMjsFiles(full, out)
    else if (entry.isFile() && entry.name.endsWith('.mjs')) out.push(full)
  }
  return out
}

export function collectKitWriteProbeTargets(rootDir, { walk = null, readText = null, getCodeText = null } = {}) {
  const kitSkillsDir = join(rootDir, 'kit', 'skills')
  const files = typeof walk === 'function' ? walk(kitSkillsDir, (f) => f.endsWith('.mjs')) : walkMjsFiles(kitSkillsDir)
  const readFn = typeof readText === 'function' ? readText : (p) => readFileSync(p, 'utf8')
  const targets = []
  for (const abs of files) {
    const rel = relative(rootDir, abs).split('\\').join('/')
    if (WRITE_PROBE_SKIP_FILES.has(rel)) continue
    const text = readFn(abs)
    targets.push({ file: rel, abs, text, getCodeText })
  }
  return targets.sort((a, b) => a.file.localeCompare(b.file))
}

/**
 * 保留换行符与标点结构的前提下将字符串、模板字面量静态片段及正则字面量正文置为空格，
 * 避免引号内文本干扰括号深度匹配或误当作真实函数调用。
 */
function maskJsLiterals(codeText) {
  const s = String(codeText ?? '')
  const out = []
  const stack = [] // 'tmpl' entries track template expression `${ ... }` brace depth
  let i = 0
  let prevSig = ''

  const pushMaskedChar = (ch) => {
    out.push(ch === '\n' ? '\n' : ' ')
  }

  while (i < s.length) {
    const ch = s[i]
    const top = stack[stack.length - 1]

    if (top && top.kind === 'tmpl' && top.exprDepth === 0) {
      if (ch === '\\') {
        pushMaskedChar(ch)
        if (i + 1 < s.length) pushMaskedChar(s[i + 1])
        i += 2
        continue
      }
      if (ch === '$' && s[i + 1] === '{') {
        out.push('$', '{')
        top.exprDepth = 1
        prevSig = '{'
        i += 2
        continue
      }
      if (ch === '`') {
        out.push('`')
        stack.pop()
        prevSig = '`'
        i += 1
        continue
      }
      pushMaskedChar(ch)
      i += 1
      continue
    }

    if (ch === '\'' || ch === '"') {
      const q = ch
      out.push(q)
      i += 1
      while (i < s.length) {
        const c = s[i]
        if (c === '\\') {
          pushMaskedChar(c)
          if (i + 1 < s.length) pushMaskedChar(s[i + 1])
          i += 2
          continue
        }
        if (c === q) {
          out.push(q)
          i += 1
          break
        }
        pushMaskedChar(c)
        i += 1
      }
      prevSig = q
      continue
    }

    if (ch === '`') {
      out.push('`')
      stack.push({ kind: 'tmpl', exprDepth: 0 })
      prevSig = '`'
      i += 1
      continue
    }

    if (ch === '/') {
      const canRegex = !prevSig || '=(:,?[!&|;{}~^+-*'.includes(prevSig)
        || /\b(?:return|case|throw|typeof|await|yield)$/.test(s.slice(Math.max(0, i - 32), i).trimEnd())
      if (canRegex) {
        let j = i + 1
        let inClass = false
        let closed = false
        while (j < s.length) {
          const rc = s[j]
          if (rc === '\n') break
          if (rc === '\\') { j += 2; continue }
          if (rc === '[') inClass = true
          else if (rc === ']' && inClass) inClass = false
          else if (rc === '/' && !inClass) { closed = true; break }
          j += 1
        }
        if (closed) {
          out.push('/')
          for (let k = i + 1; k < j; k += 1) pushMaskedChar(s[k])
          out.push('/')
          i = j + 1
          while (i < s.length && /[A-Za-z]/.test(s[i])) {
            out.push(s[i])
            i += 1
          }
          prevSig = '/'
          continue
        }
      }
    }

    if (top && top.kind === 'tmpl' && top.exprDepth > 0) {
      if (ch === '{') top.exprDepth += 1
      else if (ch === '}') {
        top.exprDepth -= 1
        out.push('}')
        if (top.exprDepth === 0) prevSig = '}'
        else prevSig = '}'
        i += 1
        continue
      }
    }

    out.push(ch)
    if (!/\s/.test(ch)) prevSig = ch
    i += 1
  }

  return out.join('')
}

function lineAtIndex(text, idx) {
  return text.slice(0, idx).split('\n').length
}

function isFunctionDeclBefore(text, idx) {
  const before = text.slice(Math.max(0, idx - 64), idx)
  return /(?:\bfunction(?:\s*\*)?|\basync(?:\s+function)?)\s+$/.test(before)
}

function extractBalancedParenArgs(text, openParenIdx) {
  let depth = 0
  for (let i = openParenIdx; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === '(') depth += 1
    else if (ch === ')') {
      depth -= 1
      if (depth === 0) return text.slice(openParenIdx + 1, i)
    }
  }
  return text.slice(openParenIdx + 1)
}

function inspectProbeNetworkArg(argsText) {
  const firstNonWs = argsText.search(/\S/)
  if (firstNonWs < 0 || argsText[firstNonWs] !== '{') {
    return { hasProbeNetwork: false, isLiteralFalse: false }
  }
  let braceDepth = 0
  let parenDepth = 0
  let bracketDepth = 0
  for (let i = firstNonWs; i < argsText.length; i += 1) {
    const ch = argsText[i]
    if (ch === '{') {
      braceDepth += 1
      continue
    }
    if (ch === '}') {
      braceDepth -= 1
      if (braceDepth === 0) break
      continue
    }
    if (ch === '(') { parenDepth += 1; continue }
    if (ch === ')') { if (parenDepth > 0) parenDepth -= 1; continue }
    if (ch === '[') { bracketDepth += 1; continue }
    if (ch === ']') { if (bracketDepth > 0) bracketDepth -= 1; continue }

    if (braceDepth === 1 && parenDepth === 0 && bracketDepth === 0) {
      const slice = argsText.slice(i)
      const propMatch = /^probeNetwork\s*:/.exec(slice)
      const prevCh = i > 0 ? argsText[i - 1] : ''
      if (propMatch && !/[A-Za-z0-9_$.]/.test(prevCh)) {
        const valStart = i + propMatch[0].length
        let bD = 1
        let pD = 0
        let kD = 0
        let valEnd = argsText.length
        for (let j = valStart; j < argsText.length; j += 1) {
          const c = argsText[j]
          if (c === '{') bD += 1
          else if (c === '}') { bD -= 1; if (bD === 0) { valEnd = j; break } }
          else if (c === '(') pD += 1
          else if (c === ')') { if (pD > 0) pD -= 1 }
          else if (c === '[') kD += 1
          else if (c === ']') { if (kD > 0) kD -= 1 }
          else if (c === ',' && bD === 1 && pD === 0 && kD === 0) { valEnd = j; break }
        }
        const valText = argsText.slice(valStart, valEnd).trim()
        const isLiteralFalse = /^(?:\(\s*)*false(?:\s*\))*$/.test(valText)
        return { hasProbeNetwork: true, isLiteralFalse }
      }
    }
  }
  return { hasProbeNetwork: false, isLiteralFalse: false }
}

const WRITE_PROBE_PRECHECK_RE = /\b(?:createIssue|postComment|addLabels|removeLabel|createPr|mergePr|updatePrBase|claimTask|releaseTask|getCommitChecks|findOpenPrForBranch|listOpenPrsByBase|closePr|closeIssue|probeGitHubEnv)\b/

export function scanKitWriteProbeViolations(entries = []) {
  const violations = []
  for (const entry of entries) {
    const file = String(entry?.file ?? entry?.path ?? '').split('\\').join('/')
    if (!file || WRITE_PROBE_SKIP_FILES.has(file)) continue
    const rawText = String(entry?.text ?? '')
    if (!WRITE_PROBE_PRECHECK_RE.test(rawText)) continue
    const codeText = typeof entry?.codeText === 'string'
      ? entry.codeText
      : (typeof entry?.getCodeText === 'function' && entry.abs ? entry.getCodeText(entry.abs, rawText) : stripCodeCommentsLines(rawText, '.mjs').join('\n'))
    const masked = maskJsLiterals(codeText)

    const writeHits = []
    for (const re of [MEMBER_WRITE_CALL_RE, BARE_WRITE_CALL_RE]) {
      re.lastIndex = 0
      let m
      while ((m = re.exec(masked)) !== null) {
        if (re === BARE_WRITE_CALL_RE && isFunctionDeclBefore(masked, m.index)) continue
        writeHits.push({ name: m[1], line: lineAtIndex(masked, m.index) })
      }
    }

    let hasProbeForWriteCall = false
    PROBE_FOR_WRITE_CALL_RE.lastIndex = 0
    let pm
    while ((pm = PROBE_FOR_WRITE_CALL_RE.exec(masked)) !== null) {
      if (!isFunctionDeclBefore(masked, pm.index)) {
        hasProbeForWriteCall = true
        break
      }
    }

    if (writeHits.length > 0 && !hasProbeForWriteCall) {
      writeHits.sort((a, b) => a.line - b.line)
      violations.push({
        file,
        line: writeHits[0].line,
        rule: 'missing-probe-for-write',
        message: `存在写入口调用 ${writeHits[0].name}(...) 但代码正文未调用 probeForWrite(...)`,
      })
    }

    PROBE_ENV_CALL_RE.lastIndex = 0
    let em
    while ((em = PROBE_ENV_CALL_RE.exec(masked)) !== null) {
      if (isFunctionDeclBefore(masked, em.index)) continue
      const line = lineAtIndex(masked, em.index)
      const openParenIdx = em.index + em[0].length - 1
      const argsText = extractBalancedParenArgs(masked, openParenIdx)
      const argCheck = inspectProbeNetworkArg(argsText)
      if (!argCheck.hasProbeNetwork) {
        violations.push({
          file,
          line,
          rule: 'bare-probe-github-env',
          message: '调用 probeGitHubEnv(...) 缺少显式 probeNetwork 属性（写路径须改用 probeForWrite，只读路径须显式传 probeNetwork）',
        })
      } else if (argCheck.isLiteralFalse) {
        violations.push({
          file,
          line,
          rule: 'probe-network-false',
          message: '调用 probeGitHubEnv(...) 禁止传入字面量 probeNetwork: false（写路径须改用 probeForWrite）',
        })
      }
    }
  }
  return violations
}

const CONCURRENCY_EXEMPT_FILES = new Set([
  'kit/skills/lib/git-core.mjs',
  'kit/skills/lib/exec.mjs',
  'scripts/lib/fs-atomic.mjs',
])

const LOCK_WRAPPER_NAMES = new Set([
  'withFileLock', 'withFileLockSync', 'withMergeLock', 'withBriefLockSync',
  'updateJsonLocked', 'updateJsonLockedSync', 'appendUniqueLinesLockedSync',
  'ensureGitInfoExcludeLines', 'updateTaskLedger', 'updateTaskLedgerSync',
  'mutateLocalIssue', 'mutateLocalStore',
])

const RAW_WRITE_CALL_RE = /(?<![.\w$])(writeAtomic|writeJsonAtomic|writeFileSync|appendFileSync|writeTaskLedger)\s*\(/g
const LEDGER_UPDATE_CALL_RE = /(?<![.\w$])(updateTaskLedger|updateTaskLedgerSync)\s*\(/g
const SHARED_STATE_LITERAL_RE = /(?:project-forge-verify|project-forge-govern|info['"`]\s*,\s*['"`]exclude|info\/exclude|\.scratch-meta\.json|analysis-cache\.json|merge-queue\.json|plan-sync-keys\.json|review-empirical\.json)/
const SHARED_STATE_FLOW_RE = /(?:project-forge-flow|\.worktrees['"`]\s*,\s*['"`]\.state|\.worktrees\/\.state)/
const SINGLE_TASK_WRITE_ONLY_RE = /(?:private-docs|artifacts|pf-(?:local|standalone|fork)-mode|scratch(?:Dir|Info|Root)|draftAbs|probe-)/
const SHARED_PATH_RESOLVER_RE = /\b(?:resolveVerifyCachePath|resolveScratchMetaPath|verificationEvidencePath|resolveEvidencePath|resolveBriefSidecarPath|resolveBriefHtmlPath|resolveBriefPath|baselinePath|loopStatePath|governStatePath|resolveGovernStatePath|resolveBaselinePath|resolveLoopStatePath|cycleStatePath|resolveCycleStatePath|resolveAnalysisCachePath|taskLedgerPath|resolveLedgerPath|resolveProvenanceStorePath|resolveQueueStatePath|resolveEmpiricalReceiptPath|resolvePlanSyncKeysPath)\b/
const BACKUP_INDEX_RE = /(?:project-forge-backups|backupDir)[\s\S]{0,120}(?:index\.json|indexPath)|\bindexPath\b/
const NAKED_PID_TEMP_RE = /\.tmp[-.]\$\{\s*process\.pid\s*\}(?![-.]\$\{)|\.tmp[-.]['"`]\s*\+\s*process\.pid(?!\s*\+\s*['"`][-.])/g
const EXCLUDE_REF_RE = /(?:['"`]info\/exclude['"`]|['"`]info['"`]\s*,\s*['"`]exclude['"`])/

export function collectConcurrencyAuditTargets(rootDir, { walk = null, readText = null, getCodeText = null } = {}) {
  const dirs = [join(rootDir, 'kit', 'skills'), join(rootDir, 'scripts')]
  const readFn = typeof readText === 'function' ? readText : (p) => readFileSync(p, 'utf8')
  const targets = []
  for (const dir of dirs) {
    const files = typeof walk === 'function' ? walk(dir, (f) => f.endsWith('.mjs')) : walkMjsFiles(dir)
    for (const abs of files) {
      const rel = relative(rootDir, abs).split('\\').join('/')
      if (rel.startsWith('scripts/dev/')) continue
      targets.push({ file: rel, abs, text: readFn(abs), getCodeText })
    }
  }
  return targets.sort((a, b) => a.file.localeCompare(b.file))
}

function splitTopLevelArgs(argsText) {
  const parts = []
  let start = 0
  let p = 0
  let b = 0
  let k = 0
  for (let i = 0; i < argsText.length; i += 1) {
    const c = argsText[i]
    if (c === '(') p += 1
    else if (c === ')') p = Math.max(0, p - 1)
    else if (c === '{') b += 1
    else if (c === '}') b = Math.max(0, b - 1)
    else if (c === '[') k += 1
    else if (c === ']') k = Math.max(0, k - 1)
    else if (c === ',' && p === 0 && b === 0 && k === 0) {
      parts.push({ start, end: i })
      start = i + 1
    }
  }
  parts.push({ start, end: argsText.length })
  return parts
}

function enclosingCallNames(masked, idx) {
  const names = []
  let parenDepth = 0
  let braceDepth = 0
  for (let i = idx - 1; i >= 0; i -= 1) {
    const c = masked[i]
    if (c === ')') { parenDepth += 1; continue }
    if (c === '}') { braceDepth += 1; continue }
    if (c === '(') {
      if (parenDepth > 0) { parenDepth -= 1; continue }
      const before = masked.slice(Math.max(0, i - 64), i)
      const m = /([A-Za-z_$][A-Za-z0-9_$]*)\s*$/.exec(before)
      if (m) names.push(m[1])
      continue
    }
    if (c === '{') {
      if (braceDepth > 0) { braceDepth -= 1; continue }
      const before = masked.slice(Math.max(0, i - 96), i)
      const fnM = /\bfunction\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\([^)]*\)\s*$/.exec(before)
      if (fnM) names.push(`fn:${fnM[1]}`)
    }
  }
  return names
}

function isInsideLockScope(masked, idx) {
  const ctx = enclosingCallNames(masked, idx)
  for (const name of ctx) {
    if (LOCK_WRAPPER_NAMES.has(name)) return { locked: true, unlockedHelper: null }
  }
  const helper = ctx.find((n) => n.startsWith('fn:') && n.endsWith('Unlocked'))
  return { locked: false, unlockedHelper: helper ? helper.slice(3) : null }
}

function resolveSingleHopExpr(codeText, callIdx, rawArg0) {
  const clean = String(rawArg0 ?? '').trim()
  if (!clean) return ''
  const idM = /^([A-Za-z_$][A-Za-z0-9_$]*)(?:\.([A-Za-z_$][A-Za-z0-9_$]*))?$/.exec(clean)
  if (!idM) return clean
  const varName = idM[1]
  const lookbackStart = Math.max(0, callIdx - 3200)
  const slice = codeText.slice(lookbackStart, callIdx)
  const declRe = new RegExp(`\\b(?:const|let|var)\\s+(?:\\{[^}]*\\b${varName}\\b[^}]*\\}|${varName})\\s*=\\s*([^;\\n]+)`, 'g')
  let lastRhs = ''
  let dm
  while ((dm = declRe.exec(slice)) !== null) lastRhs = dm[1]
  return lastRhs ? `${clean} = ${lastRhs}` : clean
}

function isSharedStateTargetExpr(expr) {
  if (!expr || SINGLE_TASK_WRITE_ONLY_RE.test(expr)) return false
  if (SHARED_PATH_RESOLVER_RE.test(expr)) return true
  if (SHARED_STATE_LITERAL_RE.test(expr)) return true
  if (BACKUP_INDEX_RE.test(expr)) return true
  if (SHARED_STATE_FLOW_RE.test(expr)) return true
  return false
}

function isStaleLedgerUpdater(updaterMasked) {
  const s = String(updaterMasked ?? '').trim()
  if (!s || !s.includes('=>')) return false
  if (/^(?:async\s+)?\(\s*\)\s*=>/.test(s)) {
    const body = s.replace(/^(?:async\s+)?\(\s*\)\s*=>\s*/, '').trim()
    if (/^\(?\s*\{\s*\.\.\.\s*[A-Za-z_$][\w$]*/.test(body) || /^[A-Za-z_$][\w$]*$/.test(body)) return true
  }
  const paramM = /^(?:async\s+)?(?:\(\s*([A-Za-z_$][\w$]*)\s*\)|([A-Za-z_$][\w$]*))\s*=>\s*([\s\S]+)$/.exec(s)
  if (!paramM) return false
  const p = paramM[1] || paramM[2]
  const body = paramM[3].trim()
  const fallbackSpread = new RegExp(`^\\(?\\s*\\{\\s*\\.\\.\\.\\s*\\(?\\s*${p}\\s*(?:\\?\\?|\\|\\|)\\s*[A-Za-z_$][\\w$]*\\s*\\)?\\s*,\\s*\\.\\.\\.\\s*[A-Za-z_$][\\w$]*`)
  if (fallbackSpread.test(body)) return true
  const blindSpread = new RegExp(`^\\(?\\s*\\{\\s*\\.\\.\\.\\s*${p}\\s*,\\s*\\.\\.\\.\\s*(?:ledger|existing|baseLedger|updated)\\b`)
  if (blindSpread.test(body)) return true
  return false
}

const CONCURRENCY_PRECHECK_RE = /\b(?:writeAtomic|writeJsonAtomic|writeFileSync|appendFileSync|writeTaskLedger|updateTaskLedger|updateTaskLedgerSync|appendUniqueLinesLockedSync)\b|\.tmp[-.]/

export function scanConcurrencyViolations(rootOrEntries, opts = {}) {
  const entries = typeof rootOrEntries === 'string'
    ? collectConcurrencyAuditTargets(rootOrEntries, opts)
    : (Array.isArray(rootOrEntries) ? rootOrEntries : [])
  const violations = []

  for (const entry of entries) {
    const file = String(entry?.file ?? entry?.path ?? '').split('\\').join('/')
    if (!file) continue
    const rawText = String(entry?.text ?? '')
    if (!CONCURRENCY_PRECHECK_RE.test(rawText)) continue
    const codeText = typeof entry?.codeText === 'string'
      ? entry.codeText
      : (typeof entry?.getCodeText === 'function' && entry.abs ? entry.getCodeText(entry.abs, rawText) : stripCodeCommentsLines(rawText, '.mjs').join('\n'))
    const masked = maskJsLiterals(codeText)
    const isExempt = CONCURRENCY_EXEMPT_FILES.has(file)

    // Rule 4: dual-exclude-writer (only git-core.mjs may write info/exclude)
    if (file !== 'kit/skills/lib/git-core.mjs' && EXCLUDE_REF_RE.test(codeText)) {
      const writeMatch = /(?<![.\w$])(?:writeAtomic|writeJsonAtomic|writeFileSync|appendFileSync|appendUniqueLinesLockedSync)\s*\(/.exec(masked)
      if (writeMatch) {
        violations.push({
          file,
          line: lineAtIndex(masked, writeMatch.index),
          rule: 'dual-exclude-writer',
          message: '禁止直接写入 .git/info/exclude，必须统一复用 kit/skills/lib/git-core.mjs 的 ensureGitInfoExcludeLines',
        })
      }
    }

    // Rule 3: naked-pid-temp (forbid .tmp-${process.pid} without monotonic counter/suffix)
    if (!isExempt) {
      NAKED_PID_TEMP_RE.lastIndex = 0
      let pm
      while ((pm = NAKED_PID_TEMP_RE.exec(codeText)) !== null) {
        violations.push({
          file,
          line: lineAtIndex(codeText, pm.index),
          rule: 'naked-pid-temp',
          message: '禁止使用裸 .tmp-${process.pid} 临时文件名（须带进程内单调计数或复用 writeAtomic）',
        })
      }
    }

    // Rule 2: stale-ledger-spread (forbid overwriting ledger with pre-lock snapshot spread)
    LEDGER_UPDATE_CALL_RE.lastIndex = 0
    let lm
    while ((lm = LEDGER_UPDATE_CALL_RE.exec(masked)) !== null) {
      if (isFunctionDeclBefore(masked, lm.index)) continue
      const openIdx = lm.index + lm[0].length - 1
      const argsMasked = extractBalancedParenArgs(masked, openIdx)
      const spans = splitTopLevelArgs(argsMasked)
      if (spans.length >= 3) {
        const updaterSlice = argsMasked.slice(spans[2].start, spans[2].end)
        if (isStaleLedgerUpdater(updaterSlice)) {
          violations.push({
            file,
            line: lineAtIndex(masked, lm.index),
            rule: 'stale-ledger-spread',
            message: `${lm[1]} 禁止将锁外旧账本整对象展开覆写（请改为锁内局部字段 patch）`,
          })
        }
      }
    }

    // Rule 1: unlocked-shared-state-write
    if (isExempt) continue
    RAW_WRITE_CALL_RE.lastIndex = 0
    let wm
    while ((wm = RAW_WRITE_CALL_RE.exec(masked)) !== null) {
      if (isFunctionDeclBefore(masked, wm.index)) continue
      const callName = wm[1]
      if (callName === 'writeTaskLedger') {
        if (file === 'kit/skills/lib/ledger.mjs') continue
        const scope = isInsideLockScope(masked, wm.index)
        if (!scope.locked) {
          violations.push({
            file,
            line: lineAtIndex(masked, wm.index),
            rule: 'unlocked-shared-state-write',
            message: '禁止在锁外直接调用 writeTaskLedger 覆写任务账本（请改用 updateTaskLedger / updateTaskLedgerSync）',
          })
        }
        continue
      }
      const openIdx = wm.index + wm[0].length - 1
      const argsMasked = extractBalancedParenArgs(masked, openIdx)
      const spans = splitTopLevelArgs(argsMasked)
      if (spans.length === 0) continue
      const arg0Raw = codeText.slice(openIdx + 1 + spans[0].start, openIdx + 1 + spans[0].end).trim()
      const resolvedExpr = resolveSingleHopExpr(codeText, wm.index, arg0Raw)
      if (!isSharedStateTargetExpr(resolvedExpr)) continue
      const scope = isInsideLockScope(masked, wm.index)
      if (scope.locked) continue
      if (scope.unlockedHelper) {
        const seenHelpers = new Set([scope.unlockedHelper])
        const queue = [scope.unlockedHelper]
        while (queue.length > 0) {
          const curHelper = queue.shift()
          const helperCallRe = new RegExp(`(?<![.\\w$])${curHelper}\\s*\\(`, 'g')
          let hm
          while ((hm = helperCallRe.exec(masked)) !== null) {
            if (isFunctionDeclBefore(masked, hm.index)) continue
            const callerScope = isInsideLockScope(masked, hm.index)
            if (callerScope.locked) continue
            if (callerScope.unlockedHelper) {
              if (!seenHelpers.has(callerScope.unlockedHelper)) {
                seenHelpers.add(callerScope.unlockedHelper)
                queue.push(callerScope.unlockedHelper)
              }
              continue
            }
            violations.push({
              file,
              line: lineAtIndex(masked, hm.index),
              rule: 'unlocked-shared-state-write',
              message: `调用未加锁辅助函数 ${curHelper}(...) 必须在锁作用域内执行`,
            })
          }
        }
        continue
      }
      violations.push({
        file,
        line: lineAtIndex(masked, wm.index),
        rule: 'unlocked-shared-state-write',
        message: `共享状态写盘 ${callName}(${arg0Raw.slice(0, 60)}) 未受文件锁或锁内原子更新原语保护`,
      })
    }
  }
  return violations
}
