/**
 * cli-envelope.mjs —— ACI 统一回执信封、闭集 `emitBlock()`、PowerShell 零回显诊断、
 * `--input-file`/`--input -` 载荷注入与 `O_CREAT|O_EXCL` + `fsync` 终态排他原子写。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块）。
 */

import { closeSync, constants, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { assertNoAsciiControlChars, emitBlockedOutput, findAsciiControlChar } from './cli.mjs'
import { EXIT, blockedExitOf } from './exit-codes.mjs'
import { canonicalPath, isInsideDir, posixPath, samePath } from './git-core.mjs'
import { rewriteSkillCliCommandsInText } from './runtime-cmd.mjs'
import { loadUserPreferences } from './user-preferences.mjs'

/**
 * 唯一单源跨平台可点击 `file:///` URI 格式化器：
 * 经 `canonicalPath` + `pathToFileURL` 规范 Windows 盘符/中文/空格，并将 `(` `)` 编码为 `%28`/`%29`
 * 防止 Markdown 链接截断；本地 `[SHOW USER]` 与 `reviewArtifacts[].fileUri` 严禁经 `stripHomedirLeaks`。
 */
export function formatClickableFileUri(absPath) {
  const raw = String(absPath ?? '').trim()
  if (!raw) return ''
  return pathToFileURL(canonicalPath(raw)).href
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
}

/** 构造单源人类审阅呈递包（自动按 absPath -> workRoot -> mainRoot 定位并标注 location）。 */
export function buildHumanReviewPacket({
  title = '需要人类审阅确认',
  reason = '',
  artifacts = [],
  workRoot = null,
  mainRoot = null,
  promptLines = [],
} = {}) {
  const effWork = workRoot ? canonicalPath(workRoot) : null
  const effMain = mainRoot ? canonicalPath(mainRoot) : null
  const seen = new Set()
  const reviewArtifacts = []
  for (const rawItem of Array.isArray(artifacts) ? artifacts : []) {
    if (!rawItem) continue
    const item = typeof rawItem === 'string' ? { path: rawItem } : rawItem
    const explicitAbs = item.absPath ? String(item.absPath).trim() : ''
    const rawRel = item.path ? String(item.path).trim() : ''
    let resolvedAbs = ''
    if (explicitAbs && isAbsolute(explicitAbs)) {
      resolvedAbs = canonicalPath(explicitAbs)
    } else if (rawRel && isAbsolute(rawRel)) {
      resolvedAbs = canonicalPath(rawRel)
    } else if (rawRel) {
      const candWork = effWork ? resolve(effWork, rawRel) : null
      const candMain = effMain ? resolve(effMain, rawRel) : null
      if (candWork && existsSync(candWork)) resolvedAbs = canonicalPath(candWork)
      else if (candMain && existsSync(candMain)) resolvedAbs = canonicalPath(candMain)
      else resolvedAbs = canonicalPath(candWork || candMain || resolve(rawRel))
    }
    if (!resolvedAbs) continue
    const dedupKey = resolvedAbs.toLowerCase()
    if (seen.has(dedupKey)) continue
    seen.add(dedupKey)

    let location = item.location || 'state-out-of-repo'
    if (!item.location) {
      if (effWork && effMain && !samePath(effWork, effMain) && isInsideDir(resolvedAbs, effWork)) {
        location = 'worktree'
      } else if (effMain && isInsideDir(resolvedAbs, effMain)) {
        location = 'main'
      } else if (effWork && isInsideDir(resolvedAbs, effWork)) {
        location = 'worktree'
      } else {
        location = 'state-out-of-repo'
      }
    }
    const displayPath = (effWork && isInsideDir(resolvedAbs, effWork))
      ? posixPath(relative(effWork, resolvedAbs))
      : ((effMain && isInsideDir(resolvedAbs, effMain)) ? posixPath(relative(effMain, resolvedAbs)) : posixPath(resolvedAbs))
    reviewArtifacts.push({
      label: String(item.label || basename(resolvedAbs)).trim(),
      path: displayPath || posixPath(resolvedAbs),
      absPath: resolvedAbs,
      fileUri: formatClickableFileUri(resolvedAbs),
      location,
      exists: existsSync(resolvedAbs),
      ...(item.kind ? { kind: item.kind } : {}),
    })
  }
  const cleanPrompts = (Array.isArray(promptLines) ? promptLines : [promptLines])
    .map((l) => String(l ?? '').trim())
    .filter(Boolean)
  return {
    title: String(title || '需要人类审阅确认').trim(),
    reason: String(reason || '').trim(),
    reviewArtifacts,
    promptLines: cleanPrompts,
  }
}

/** 将人工呈递包渲染为 `[SHOW USER]` 终端可读清单（零 `stripHomedirLeaks`、零绕过命令）。 */
export function formatHumanReviewChecklist(packet) {
  const p = packet && Array.isArray(packet.reviewArtifacts) ? packet : buildHumanReviewPacket(packet ?? {})
  const lines = [`[SHOW USER] ${p.title}`]
  if (p.reason) lines.push(`原因：${p.reason}`)
  if (p.reviewArtifacts.length > 0) {
    lines.push('待审阅文件（可点击打开）：')
    for (const art of p.reviewArtifacts) {
      lines.push(`  - [${art.label}] (${art.location}) ${art.fileUri}`)
    }
  }
  if (p.promptLines.length > 0) {
    lines.push('等待人类确认：')
    for (const line of p.promptLines) lines.push(`  - ${line}`)
  }
  return lines.join('\n')
}

/** 结构化 `nextSteps` 严禁出现的 5 个占位示例名（防弱模型照抄示例身份或路径）。 */
export const FORBIDDEN_EXAMPLE_NAMES = Object.freeze(['alice', 'bob', 'foo', 'bar', 'example'])
const FORBIDDEN_EXAMPLE_RE = new RegExp(`(?<![a-z0-9_-])(?:${FORBIDDEN_EXAMPLE_NAMES.join('|')})(?![a-z0-9_-])`, 'i')

/** 检测当前宿主 Shell 类型（`pwsh` | `cmd` | `posix`）。 */
export function detectRuntimeShell(env = process.env, platform = process.platform) {
  if (env?.PF_SHELL && ['pwsh', 'cmd', 'posix'].includes(String(env.PF_SHELL).toLowerCase())) {
    return String(env.PF_SHELL).toLowerCase()
  }
  if (platform === 'win32') {
    if (env?.PSModulePath || env?.POWERSHELL_DISTRIBUTION_CHANNEL) return 'pwsh'
    return 'cmd'
  }
  return 'posix'
}

/** 按目标 OS/Shell 对单个参数执行安全转义。 */
export function escapeShellArgForEnv(value, shell = detectRuntimeShell()) {
  const s = String(value ?? '')
  if (!s) return shell === 'cmd' ? '""' : "''"
  if (/^[A-Za-z0-9_./:@=-]+$/.test(s)) return s
  if (shell === 'pwsh') return `'${s.replace(/'/g, "''")}'`
  if (shell === 'cmd') return `"${s.replace(/"/g, '""')}"`
  return `'${s.replace(/'/g, "'\\''")}'`
}

/** 构造按 OS/Shell 转义的单一 `Next:` 命令行。 */
export function formatShellNextCommand(tokensOrCmd, { shell = detectRuntimeShell() } = {}) {
  if (Array.isArray(tokensOrCmd)) {
    return tokensOrCmd.map((tok, idx) => (idx === 0 ? String(tok) : escapeShellArgForEnv(tok, shell))).join(' ')
  }
  return String(tokensOrCmd ?? '').trim()
}

/**
 * 校验结构化 `nextSteps` 不含 5 个禁列示例名（`alice`/`bob`/`foo`/`bar`/`example`）。
 * 命中时 fail-closed 返回 `{ ok: false, offending }`。
 */
export function validateCleanNextSteps(nextSteps) {
  const list = Array.isArray(nextSteps) ? nextSteps : (nextSteps ? [nextSteps] : [])
  const offending = []
  for (const raw of list) {
    const text = typeof raw === 'object' && raw !== null ? String(raw.command ?? raw.text ?? '') : String(raw ?? '')
    const m = FORBIDDEN_EXAMPLE_RE.exec(text)
    if (m) offending.push({ step: text, token: m[0] })
  }
  return { ok: offending.length === 0, offending }
}

/**
 * 规范化信封头部计数字段（`<key>_count`）与标识列表字段（`<key>_ids`），保证位于 JSON 与文本最前。
 */
function buildEnvelopeHeaderFields(counts = {}, ids = {}) {
  const header = {}
  const lines = []
  for (const [k, v] of Object.entries(counts ?? {})) {
    const key = k.endsWith('_count') ? k : `${k}_count`
    const num = Number(v)
    if (!Number.isFinite(num)) continue
    header[key] = Math.max(0, Math.floor(num))
    lines.push(`${key}: ${header[key]}`)
  }
  for (const [k, v] of Object.entries(ids ?? {})) {
    const key = k.endsWith('_ids') ? k : `${k}_ids`
    const arr = Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : []
    header[key] = arr
    lines.push(`${key}: [${arr.join(', ')}]`)
  }
  return { header, lines }
}

/**
 * 统一 ACI 双胞胎回执信封（人类文本 + `--json` 同源）：
 * - 头部先放 `<key>_count` / `<key>_ids`；
 * - 尾部仅放一条按 OS/Shell 转义的 `Next:` 命令；
 * - 当 `terminal || waiting || unverifiable` 时强制禁发 `Next:`；
 * - 拒收含 5 示例名的 `nextSteps` / `nextCommand`。
 */
export function buildCliEnvelope({
  ok = true,
  status = ok ? 'OK' : 'BLOCKED',
  code = null,
  exitCode = ok ? EXIT.OK : EXIT.FACT,
  summary = '',
  counts = {},
  ids = {},
  data = {},
  nextCommand = null,
  nextSteps = null,
  terminal = false,
  waiting = false,
  unverifiable = false,
  shell = detectRuntimeShell(),
  env = process.env,
  repoRoot = null,
} = {}) {
  const prefRes = loadUserPreferences({ env })
  if (!prefRes.ok) {
    throw Object.assign(
      new Error(prefRes.reason || 'BLOCKED_PREFERENCES_POLICY_KEY: preferences.md 包含禁止覆写的策略/门禁键'),
      { code: 'BLOCKED_PREFERENCES_POLICY_KEY', exitCode: EXIT.FACT, rejectedKeys: prefRes.rejectedKeys ?? [] },
    )
  }
  const effectivePrefs = { locale: prefRes.preferences.locale, color: prefRes.preferences.color }
  const suppressNext = Boolean(terminal || waiting || unverifiable || exitCode === EXIT.HUMAN)
  const check = validateCleanNextSteps(nextSteps ?? (nextCommand ? [nextCommand] : []))
  if (!check.ok) {
    const err = new Error(`INVALID_INPUT_PAYLOAD: 结构化 nextSteps 禁止包含占位示例名（命中：${check.offending.map((x) => x.token).join(', ')}）`)
    err.code = 'INVALID_INPUT_PAYLOAD'
    err.exitCode = EXIT.USAGE
    throw err
  }
  const rawNext = suppressNext ? null : (nextCommand ? formatShellNextCommand(nextCommand, { shell }) : null)
  const resolvedNext = rawNext && repoRoot ? rewriteSkillCliCommandsInText(rawNext, repoRoot) : rawNext
  const { header, lines: headerLines } = buildEnvelopeHeaderFields(counts, ids)
  const payload = {
    ...header,
    ok: Boolean(ok),
    status,
    ...(code ? { code } : {}),
    exitCode,
    ...(summary ? { summary } : {}),
    ...data,
    ...(resolvedNext ? { next: resolvedNext } : {}),
  }
  const textLines = [
    ...headerLines,
    `${status}${code && code !== status ? ` (${code})` : ''}${summary ? `: ${summary}` : ''}`,
  ]
  if (resolvedNext) textLines.push(`Next: ${resolvedNext}`)
  return { payload, text: `${textLines.join('\n')}\n`, next: resolvedNext, exitCode, preferences: effectivePrefs }
}

/**
 * 闭集 `emitBlock(code, details)`：
 * - 强制查 `exit-codes.mjs:blockedExitOf(code)`，未入册 `BLOCKED_*` 立即抛错绝不静默降级；
 * - 等待态 / 终态 / `unverifiable` / `EXIT.HUMAN (4)` 自动禁发 `Next:`；
 * - 双胞胎输出（`--json` 与文本同源）并复用 `emitBlockedOutput`。
 */
export function emitBlock(code, {
  opts = {},
  reason = '',
  message = null,
  counts = {},
  ids = {},
  extra = {},
  nextCommand = null,
  nextSteps = [],
  terminal = false,
  waiting = false,
  unverifiable = false,
  reviewPacket = null,
  shell = detectRuntimeShell(),
  repoRoot = null,
} = {}) {
  const cleanCode = String(code ?? '').trim()
  const registeredTier = blockedExitOf(cleanCode)
  if (registeredTier === null) {
    throw new Error(`UNREGISTERED_BLOCK_CODE: 阻断码「${cleanCode}」未在 exit-codes.mjs 登记，闭集 emitBlock 拒绝静默降级`)
  }
  const isHuman = registeredTier === EXIT.HUMAN
  const suppressNext = Boolean(terminal || waiting || unverifiable || isHuman || reviewPacket)
  const rawSteps = suppressNext ? [] : (nextCommand ? [formatShellNextCommand(nextCommand, { shell })] : nextSteps)
  const candidateSteps = repoRoot
    ? rawSteps.map((s) => (typeof s === 'string' ? rewriteSkillCliCommandsInText(s, repoRoot) : (s && typeof s === 'object' && typeof s.text === 'string' ? { ...s, text: rewriteSkillCliCommandsInText(s.text, repoRoot) } : s)))
    : rawSteps
  const cleanCheck = validateCleanNextSteps(candidateSteps)
  if (!cleanCheck.ok) {
    throw new Error(`INVALID_INPUT_PAYLOAD: emitBlock(${cleanCode}) nextSteps 含禁列示例名：${cleanCheck.offending.map((x) => x.token).join(', ')}`)
  }
  const { header } = buildEnvelopeHeaderFields(counts, ids)
  const packet = reviewPacket
    ? (Array.isArray(reviewPacket.reviewArtifacts) ? reviewPacket : buildHumanReviewPacket(reviewPacket))
    : null
  const checklistText = packet ? formatHumanReviewChecklist(packet) : null
  const reviewExtra = packet
    ? {
        waiting: true,
        reviewArtifacts: packet.reviewArtifacts,
        humanReview: {
          title: packet.title,
          reason: packet.reason,
          promptLines: packet.promptLines,
          checklist: checklistText,
        },
      }
    : (isHuman || waiting ? { waiting: true } : {})
  const out = emitBlockedOutput({
    opts,
    code: cleanCode,
    reason: reason || cleanCode,
    message,
    exitCode: registeredTier,
    extra: {
      ...header,
      ...reviewExtra,
      ...extra,
      ...(suppressNext ? {} : (candidateSteps[0] ? { next: candidateSteps[0] } : {})),
    },
    nextSteps: candidateSteps,
    repoRoot,
  })
  if (!opts?.json && checklistText) {
    process.stdout.write(`${checklistText}\n`)
  }
  return out
}

/**
 * PowerShell 5.1 脱引号零回显诊断：
 * 检测未加引号导致参数裂开或反引号被转义成 C0 控制字符的用法异常，
 * 诊断信息严禁回显原始参数值（防止误把敏感凭据或长正文回显进日志）。
 */
export function diagnosePowerShellUnquotedArg(argv = [], err = null, { env = process.env, platform = process.platform } = {}) {
  const args = Array.isArray(argv) ? argv.map((x) => String(x ?? '')) : []
  const msg = String(err?.message ?? '')
  if (/BLOCKED_ASCII_CONTROL_CHAR/.test(msg)) {
    return { detected: false, code: null, exitCode: EXIT.USAGE, reason: null }
  }
  const isWinOrPwsh = platform === 'win32' || Boolean(env?.PSModulePath) || Boolean(env?.POWERSHELL_DISTRIBUTION_CHANNEL)
  const hasC0 = args.some((a) => findAsciiControlChar(a) !== null)
  const looksUnknownSplit = /未知选项|unknown\s+option|缺少参数值|missing\s+value/i.test(msg)
  const hasUnmatchedQuote = args.some((a) => {
    const dq = (a.match(/"/g) ?? []).length
    const sq = (a.match(/'/g) ?? []).length
    return (dq % 2 === 1 && !a.includes("'")) || (sq % 2 === 1 && !a.includes('"'))
  })
  const hasBareAfterTextFlag = args.some((tok, idx) => (
    /^--(?:reason|note|title|body|summary|rationale|e2e-evidence|visual-evidence)$/.test(tok)
    && idx + 2 < args.length
    && !args[idx + 1].startsWith('-')
    && !args[idx + 2].startsWith('-')
  ))
  if (!(hasC0 || hasUnmatchedQuote || (isWinOrPwsh && (looksUnknownSplit || hasBareAfterTextFlag)))) {
    return { detected: false, code: null, exitCode: EXIT.USAGE, reason: null }
  }
  return {
    detected: true,
    code: 'BLOCKED_POWERSHELL_UNQUOTED_ARG',
    exitCode: EXIT.USAGE,
    reason: 'BLOCKED_POWERSHELL_UNQUOTED_ARG: 检测到命令行参数可能被 PowerShell 脱引号拆分或含转义控制字符（为保护隐私已省略原始参数值）；请改用单引号、here-string 或写入 UTF-8 JSON 后经 --input-file <path> / --input - 传入。',
  }
}

/**
 * 一等载荷读取器：支持 `--input-file <utf8-path>` 与 `--input -`（stdin JSON），
 * 显式命令行参数优先级高于载荷文件；校验无 C0 控制字符与合法 JSON 对象。
 */
export function hydrateCliInputPayload(opts, { baseRoot = process.cwd(), stdinText = null, allowedKeys = null, env = process.env } = {}) {
  const prefRes = loadUserPreferences({ env })
  if (!prefRes.ok) {
    throw Object.assign(
      new Error(prefRes.reason || 'BLOCKED_PREFERENCES_POLICY_KEY: preferences.md 包含禁止覆写的策略/门禁键'),
      { code: 'BLOCKED_PREFERENCES_POLICY_KEY', exitCode: EXIT.FACT, rejectedKeys: prefRes.rejectedKeys ?? [] },
    )
  }
  if (!opts || typeof opts !== 'object') return { loaded: false, source: null, keys: [] }
  const rawFile = opts['input-file']
  const rawInput = opts.input
  const hasFile = rawFile !== undefined && rawFile !== null && String(rawFile).trim() !== ''
  const hasInput = rawInput !== undefined && rawInput !== null && String(rawInput).trim() !== ''
  if (!hasFile && !hasInput) return { loaded: false, source: null, keys: [] }
  if (hasFile && hasInput) {
    throw Object.assign(new Error('INVALID_INPUT_PAYLOAD: --input-file 与 --input 互斥，请仅传入其中一项。'), {
      code: 'INVALID_INPUT_PAYLOAD',
      exitCode: EXIT.USAGE,
    })
  }
  let rawText = ''
  let source = ''
  if (hasFile) {
    const fileStr = String(rawFile).trim()
    const abs = isAbsolute(fileStr) ? fileStr : resolve(baseRoot, fileStr)
    if (!existsSync(abs)) {
      throw Object.assign(new Error(`INVALID_INPUT_PAYLOAD: --input-file 指定文件不存在：${abs}`), {
        code: 'INVALID_INPUT_PAYLOAD',
        exitCode: EXIT.USAGE,
      })
    }
    rawText = readFileSync(abs, 'utf8')
    source = abs
  } else {
    const mode = String(rawInput).trim()
    if (mode !== '-') {
      throw Object.assign(new Error('INVALID_INPUT_PAYLOAD: --input 仅支持 "-"（从 stdin 读取 UTF-8 JSON），文件路径请使用 --input-file <path>。'), {
        code: 'INVALID_INPUT_PAYLOAD',
        exitCode: EXIT.USAGE,
      })
    }
    rawText = stdinText !== null ? String(stdinText) : readFileSync(0, 'utf8')
    source = 'stdin'
  }
  const clean = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim()
  let parsed
  try {
    parsed = JSON.parse(clean)
  } catch {
    throw Object.assign(new Error(`INVALID_INPUT_PAYLOAD: 载荷（${source}）不是合法 UTF-8 JSON 对象。`), {
      code: 'INVALID_INPUT_PAYLOAD',
      exitCode: EXIT.USAGE,
    })
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Object.assign(new Error(`INVALID_INPUT_PAYLOAD: 载荷（${source}）顶层必须为 JSON 对象。`), {
      code: 'INVALID_INPUT_PAYLOAD',
      exitCode: EXIT.USAGE,
    })
  }
  const forbiddenProtoKeys = new Set(['__proto__', 'constructor', 'prototype'])
  for (const ownKey of Object.getOwnPropertyNames(parsed)) {
    if (forbiddenProtoKeys.has(ownKey)) {
      throw Object.assign(new Error(`INVALID_INPUT_PAYLOAD: 载荷禁止包含危险原型键「${ownKey}」。`), {
        code: 'INVALID_INPUT_PAYLOAD',
        exitCode: EXIT.USAGE,
      })
    }
  }
  const allowedSet = Array.isArray(allowedKeys) ? new Set(allowedKeys) : null
  const applied = []
  for (const [k, v] of Object.entries(parsed)) {
    if (k === 'input-file' || k === 'input' || k === '_') continue
    if (allowedSet && !allowedSet.has(k)) {
      throw Object.assign(new Error(`INVALID_INPUT_PAYLOAD: 载荷包含未声明参数键「${k}」。`), {
        code: 'INVALID_INPUT_PAYLOAD',
        exitCode: EXIT.USAGE,
      })
    }
    if (typeof v === 'string') assertNoAsciiControlChars(v, `input.${k}`)
    else if (Array.isArray(v)) {
      for (const item of v) if (typeof item === 'string') assertNoAsciiControlChars(item, `input.${k}`)
    }
    if (opts[k] === undefined || (Array.isArray(opts[k]) && opts[k].length === 0)) {
      opts[k] = v
      applied.push(k)
    }
  }
  return { loaded: true, source, keys: applied }
}

/**
 * 终态排他原子写（`O_CREAT | O_EXCL` + `fsync`）：
 * 若目标已存在则 fail-closed 抛 `EEXIST`，绝不静默覆盖终态产物或回执。
 */
export function writeExclusiveAtomicSync(filePath, content) {
  const abs = resolve(filePath)
  mkdirSync(dirname(abs), { recursive: true })
  const buf = Buffer.from(String(content ?? '').replace(/^\uFEFF/, ''), 'utf8')
  const flags = constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY
  const fd = openSync(abs, flags, 0o600)
  try {
    writeSync(fd, buf, 0, buf.length, 0)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  return { path: abs, bytes: buf.length }
}
