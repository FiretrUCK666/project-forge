/**
 * static-gates-lexer.mjs —— 多语言词法注释与字面量剥离器、死代码块及单测反作弊扫描内核。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），支持：
 *   - JS/TS/Rust/C-family 行/块注释与正则字面量避让；
 *   - Rust `'a` / `'static` 生命周期与 C/C++ `#define` 预处理避让；
 *   - HTML `<!-- ... -->` 多行注释与 Python `"""` / `'''` 多行块；
 *   - 剥离字符串与正则字面量构建纯代码视图，消除规则源码自检误报。
 */

export const C_FAMILY_NO_HASH_COMMENT_EXTS = new Set([
  'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'cs', 'java', 'kt', 'kts', 'rs', 'go',
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'mts', 'cts', 'swift', 'dart', 'php',
])
export const C_PREPROC_RE = /^#\s*(?:define|include|if|ifdef|ifndef|else|elif|endif|pragma|undef|error|warning|line|region|endregion)\b/
const PY_TRIPLE_PREFIX_RE = /^(?:[rRuUfFbB]|[fFbB][rR]|[rR][fFbB])?("""|''')/

export function isRustLifetimeAt(s, idx, ext) {
  if (ext && ext !== 'rs') return false
  const rest = s.slice(idx)
  if (!/^'(?:_|[A-Za-z][A-Za-z0-9_]*)/.test(rest)) return false
  const m = /^'([A-Za-z_][A-Za-z0-9_]*)/.exec(rest)
  if (!m) return false
  const after = rest[m[0].length]
  return after !== '\''
}

function findPyTripleEnd(s, startIdx, delim) {
  let j = startIdx
  while (j < s.length) {
    if (s[j] === '\\') { j += 2; continue }
    if (s.slice(j, j + 3) === delim) return j
    j += 1
  }
  return -1
}

/**
 * 多语言词法注释提取器：
 * 返回 `{ commentText, codeText, nextInBlock, pureSingleLine }`。
 */
export function extractLineCommentInfo(line, inBlock = false, ext = '') {
  const s = String(line ?? '')
  const extLow = String(ext ?? '').toLowerCase().replace(/^\./, '')
  const allowHashComment = !C_FAMILY_NO_HASH_COMMENT_EXTS.has(extLow)
  const isPy = extLow === 'py'
  const commentParts = []
  let codeText = ''
  let segStart = 0
  let i = 0
  let block = inBlock
  let quote = ''
  let prevSig = ''
  let onlyComment = true
  let pureSingleLine = false

  if (block === 'py-dq' || block === 'py-sq') {
    const delim = block === 'py-dq' ? '"""' : '\'\'\''
    const end = findPyTripleEnd(s, 0, delim)
    if (end === -1) {
      return { commentText: '', codeText: '', nextInBlock: block, pureSingleLine: false }
    }
    block = false
    i = end + 3
    segStart = i
    prevSig = delim[0]
    onlyComment = false
  } else if (block) {
    const closeToken = block === 'html' ? '-->' : '*/'
    const end = s.indexOf(closeToken)
    if (end === -1) {
      return { commentText: s.trim(), codeText: '', nextInBlock: block, pureSingleLine: false }
    }
    commentParts.push(s.slice(0, end))
    block = false
    i = end + closeToken.length
    segStart = i
    onlyComment = false
  }

  while (i < s.length) {
    const ch = s[i]
    const next = s[i + 1]
    if (quote) {
      onlyComment = false
      if (ch === '\\') { i += 2; continue }
      if (ch === quote) quote = ''
      i += 1
      continue
    }

    if (isPy && (i === 0 || !/[A-Za-z0-9_]/.test(s[i - 1]))) {
      const pm = PY_TRIPLE_PREFIX_RE.exec(s.slice(i))
      if (pm) {
        const delim = pm[1]
        const prefixLen = pm[0].length - 3
        onlyComment = false
        codeText += s.slice(segStart, i)
        const closeIdx = findPyTripleEnd(s, i + prefixLen + 3, delim)
        if (closeIdx === -1) {
          block = delim === '"""' ? 'py-dq' : 'py-sq'
          segStart = s.length
          break
        }
        i = closeIdx + 3
        segStart = i
        prevSig = delim[0]
        continue
      }
    }

    if (ch === '\'') {
      if (isRustLifetimeAt(s, i, extLow)) {
        onlyComment = false
        prevSig = '\''
        i += 1
        continue
      }
      onlyComment = false
      quote = ch
      prevSig = ch
      i += 1
      continue
    }
    if (ch === '"' || ch === '`') {
      onlyComment = false
      quote = ch
      prevSig = ch
      i += 1
      continue
    }
    if (ch === '/' && next === '/') {
      codeText += s.slice(segStart, i)
      segStart = s.length
      if (!prevSig && s[i + 2] !== '/' && s[i + 2] !== '!') pureSingleLine = true
      commentParts.push(s.slice(i + 2))
      break
    }
    if (ch === '/' && next === '*') {
      onlyComment = false
      codeText += s.slice(segStart, i)
      const end = s.indexOf('*/', i + 2)
      if (end === -1) {
        commentParts.push(s.slice(i + 2))
        block = true
        segStart = s.length
        break
      }
      commentParts.push(s.slice(i + 2, end))
      i = end + 2
      segStart = i
      continue
    }
    if (ch === '<' && s.slice(i, i + 4) === '<!--') {
      onlyComment = false
      codeText += s.slice(segStart, i)
      const end = s.indexOf('-->', i + 4)
      if (end === -1) {
        commentParts.push(s.slice(i + 4))
        block = 'html'
        segStart = s.length
        break
      }
      commentParts.push(s.slice(i + 4, end))
      i = end + 3
      segStart = i
      continue
    }
    if (ch === '/' && !isPy) {
      const canRegex = !prevSig || '=(:,?[!&|;{}~^+-*'.includes(prevSig)
        || /\b(?:return|case|throw|typeof|await|yield)$/.test(s.slice(0, i).trimEnd())
      if (canRegex) {
        let j = i + 1
        let inClass = false
        let closed = false
        while (j < s.length) {
          const rc = s[j]
          if (rc === '\\') { j += 2; continue }
          if (rc === '[') inClass = true
          else if (rc === ']' && inClass) inClass = false
          else if (rc === '/' && !inClass) { closed = true; break }
          j += 1
        }
        if (closed) {
          onlyComment = false
          prevSig = '/'
          i = j + 1
          continue
        }
      }
    }
    if (ch === '#' && allowHashComment) {
      const prevCh = i > 0 ? s[i - 1] : ''
      const rest = s.slice(i)
      if ((isPy || i === 0 || /\s/.test(prevCh)) && next !== '!' && next !== '[' && !C_PREPROC_RE.test(rest)) {
        codeText += s.slice(segStart, i)
        segStart = s.length
        if (!prevSig && onlyComment) pureSingleLine = true
        commentParts.push(s.slice(i + 1))
        break
      }
    }
    if (!/\s/.test(ch)) {
      prevSig = ch
      onlyComment = false
    }
    i += 1
  }

  if (segStart < s.length) codeText += s.slice(segStart)
  return { commentText: commentParts.join(' ').trim(), codeText, nextInBlock: block, pureSingleLine }
}

/** 剥离源码行内全部注释，保留原始行号映射。 */
export function stripCodeCommentsLines(text, ext = '') {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
  const out = []
  let inBlock = false
  for (const line of lines) {
    const info = extractLineCommentInfo(line, inBlock, ext)
    inBlock = info.nextInBlock
    out.push(info.codeText)
  }
  return out
}

/** 在已去注释的单行代码中屏蔽字符串字面量与正则字面量内容，保留结构标点与行长映射。 */
export function maskLiteralsInCodeLine(codeLine, ext = '') {
  const s = String(codeLine ?? '')
  const extLow = String(ext ?? '').toLowerCase().replace(/^\./, '')
  const isPy = extLow === 'py'
  const out = []
  let i = 0
  let prevSig = ''

  while (i < s.length) {
    const ch = s[i]
    if (ch === '\'' && isRustLifetimeAt(s, i, extLow)) {
      out.push(ch)
      prevSig = '\''
      i += 1
      continue
    }
    if (ch === '\'' || ch === '"' || ch === '`') {
      const q = ch
      out.push(q)
      i += 1
      while (i < s.length) {
        const c = s[i]
        if (c === '\\') { out.push(' ', ' '); i += 2; continue }
        if (c === q) { out.push(q); i += 1; break }
        out.push(' ')
        i += 1
      }
      prevSig = q
      continue
    }
    if (ch === '/' && !isPy) {
      const canRegex = !prevSig || '=(:,?[!&|;{}~^+-*'.includes(prevSig)
        || /\b(?:return|case|throw|typeof|await|yield)$/.test(s.slice(0, i).trimEnd())
      if (canRegex) {
        let j = i + 1
        let inClass = false
        let closed = false
        while (j < s.length) {
          const rc = s[j]
          if (rc === '\\') { j += 2; continue }
          if (rc === '[') inClass = true
          else if (rc === ']' && inClass) inClass = false
          else if (rc === '/' && !inClass) { closed = true; break }
          j += 1
        }
        if (closed) {
          out.push('/')
          for (let k = i + 1; k < j; k += 1) out.push(' ')
          out.push('/')
          i = j + 1
          while (i < s.length && /[A-Za-z]/.test(s[i])) { out.push(s[i]); i += 1 }
          prevSig = '/'
          continue
        }
      }
    }
    out.push(ch)
    if (!/\s/.test(ch)) prevSig = ch
    i += 1
  }
  return out.join('')
}

/** 一次词法扫描同时产出「纯代码视图」「去字面量代码视图」与「注释视图」。 */
export function buildLexedViews(text, ext = '') {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
  const codeLines = new Array(lines.length)
  const codeNoLiteralLines = new Array(lines.length)
  const commentLines = new Array(lines.length)
  const pureSingleLineFlags = new Array(lines.length)
  let inBlock = false

  for (let i = 0; i < lines.length; i += 1) {
    const info = extractLineCommentInfo(lines[i], inBlock, ext)
    inBlock = info.nextInBlock
    codeLines[i] = info.codeText
    codeNoLiteralLines[i] = maskLiteralsInCodeLine(info.codeText, ext)
    commentLines[i] = info.commentText
    pureSingleLineFlags[i] = info.pureSingleLine
  }
  return {
    lines,
    codeLines,
    codeNoLiteralLines,
    commentLines,
    pureSingleLineFlags,
    codeOnlyText: codeLines.join('\n'),
    codeNoLiteralsText: codeNoLiteralLines.join('\n'),
    commentOnlyText: commentLines.filter(Boolean).join('\n'),
  }
}

const DOC_COMMENT_HEADER_RE = /^(?:SAFETY|Examples?|Notes?|Invariants?|Panics|Errors|Returns|Arguments|Usage|Warning|Caution|See|Ref)\s*[:：]/i
const DOC_COMMENT_MD_HEADING_RE = /^#{1,4}\s+(?:Safety|Examples?|Notes?|Invariants?|Panics|Errors|Usage)\b/i
const COMMENT_FENCE_RE = /^(?:`{3,}|~{3,})/

/** 判定单行注释正文是否疑似被注释掉的死代码（显式排除 SAFETY:/Example:/Note:/Invariant: 与 Markdown 围栏）。 */
export function looksLikeCommentedCode(body) {
  const t = String(body ?? '').trim()
  if (!t || t.startsWith('@') || /^[-=*#]{3,}$/.test(t)) return false
  if (COMMENT_FENCE_RE.test(t) || DOC_COMMENT_HEADER_RE.test(t) || DOC_COMMENT_MD_HEADING_RE.test(t)) return false
  if (/[{};]\s*$/.test(t)) return true
  if (/^(?:const|let|var|function|async\s+function|class|if|else\s+if|for|while|switch|return|import|export|def|async\s+def|try|except|finally|fn|pub\s+fn|func)\b/.test(t)) return true
  if (/^[A-Za-z_][A-Za-z0-9_.]*\s*(?:=|:=|\([^)]*\)\s*(?:=>|\{|$))/.test(t)) return true
  if (/^\s*[})\]]+\s*[,;]?\s*$/.test(t)) return true
  return false
}

/** 扫描词法视图中的连续注释死代码块（>=4 行纯单行注释且含 >=3 行代码特征；跳过安全/示例文档注释段与注释内围栏代码块）。 */
export function detectCommentedDeadCodeBlocks(views, { minRun = 4, minCodeLines = 3 } = {}) {
  const blocks = []
  let run = []
  const flush = () => {
    if (run.length >= minRun) {
      const startLine = run[0].line
      const isLicenseHeader = startLine <= 12 && run.some((c) => /copyright|license|spdx/i.test(c.body))
      const firstBody = String(run[0].body ?? '').trim()
      const isDocSection = DOC_COMMENT_HEADER_RE.test(firstBody) || DOC_COMMENT_MD_HEADING_RE.test(firstBody)
      if (!isLicenseHeader && !isDocSection) {
        let inFence = false
        let codeCount = 0
        for (const c of run) {
          const trimmed = String(c.body ?? '').trim()
          if (COMMENT_FENCE_RE.test(trimmed)) { inFence = !inFence; continue }
          if (inFence) continue
          if (looksLikeCommentedCode(trimmed)) codeCount += 1
        }
        if (codeCount >= minCodeLines) {
          blocks.push({
            startLine,
            endLine: run[run.length - 1].line,
            length: run.length,
            excerpt: run[0].body.slice(0, 100),
          })
        }
      }
    }
    run = []
  }
  const len = views.commentLines.length
  for (let i = 0; i < len; i += 1) {
    const body = views.commentLines[i]
    if (views.pureSingleLineFlags[i] && body) run.push({ line: i + 1, body })
    else flush()
  }
  flush()
  return blocks
}

export const HARD_SLEEP_RULES = Object.freeze([
  /\bsetTimeout\s*\([^,\n]+,\s*(?:[1-9]\d{3,})\s*\)/,
  /\b(?:sleep|delay|waitForTimeout)\s*\(\s*(?:[1-9]\d{3,})\s*\)/,
  /\b(?:time|asyncio)\.sleep\s*\(\s*(?:[1-9]\d*(?:\.\d+)?)\s*\)/,
  /^\s*sleep\s+(?:[1-9]\d*(?:\.\d+)?)(?:\s|$)/,
  /\btime\.Sleep\s*\(\s*(?:[1-9]\d*\s*\*\s*time\.(?:Second|Minute)|(?:[1-9]\d{3,})\s*\*\s*time\.Millisecond)/,
  /\bthread::sleep\s*\(\s*Duration::(?:from_secs\s*\(\s*[1-9]|from_millis\s*\(\s*(?:[1-9]\d{3,}))/,
  /\bThread\.sleep\s*\(\s*(?:[1-9]\d{3,})\s*\)/,
])
export const MOCK_SETUP_RE = /\b(?:vi\.fn|vi\.spyOn|jest\.fn|jest\.spyOn|mock\.fn|sinon\.(?:stub|spy|mock)|unittest\.mock|MagicMock|patch\.object|mock\.patch|mockReturnValue|mockResolvedValue|when\([^\n]+\)\.thenReturn)\b|\bpatch\s*\(/g
export const MOCK_SPY_ASSERT_RE = /\bexpect\s*\((?:[^()\n]|\([^()\n]*\))+\)\s*(?:\.\s*not)?\s*\.\s*toHaveBeenCalled\w*\s*\((?:[^()\n]|\([^()\n]*\))*\)|[A-Za-z0-9_$.]+\s*\.\s*assert_(?:not_)?called(?:_once|_with|_once_with)?\s*\((?:[^()\n]|\([^()\n]*\))*\)|\bassert\s+[A-Za-z0-9_$.]+\s*\.\s*(?:called|calledOnce|calledTwice|calledThrice|call_count)\b[^\n]*|[A-Za-z0-9_$.]+\s*\.\s*(?:calledOnce|calledTwice|calledThrice|verify)\b(?:\s*\([^)\n]*\))?/

const TIMEOUT_GUARD_CONTEXT_RE = /\b(?:Promise\.race|AbortController|AbortSignal|clearTimeout|abort\s*\(|signal\s*[:.]|timed?\s*out|timeout)\b/i
const STUBBING_MOCK_RE = /\b(?:vi\.mock|jest\.mock|vi\.spyOn|jest\.spyOn|sinon\.stub|unittest\.mock|MagicMock|patch\.object|mock\.patch|mockReturnValue|mockResolvedValue|mockImplementation|when\([^\n]+\)\.thenReturn)\b|\bpatch\s*\(/

/** 判断命中 `HARD_SLEEP_RULES` 的行是否属于 `Promise.race` / `AbortController` / `abort` 超时保护模式。 */
export function isTimeoutGuardSleep(codeLines = [], lineIdx = 0) {
  const start = Math.max(0, lineIdx - 2)
  const end = Math.min(codeLines.length, lineIdx + 3)
  const windowText = codeLines.slice(start, end).join('\n')
  return TIMEOUT_GUARD_CONTEXT_RE.test(windowText)
}

/** 判断测试中的 `vi.fn()` / `jest.fn()` 是否仅作为回调 spy 传入真实生产函数验证，而非纯 Mock 桩自证。 */
export function isCallbackSpyTest(codeOnlyText = '') {
  const code = String(codeOnlyText ?? '')
  if (!code || STUBBING_MOCK_RE.test(code)) return false
  const spyVars = [...code.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:vi|jest|mock)\.fn\s*\(/g)].map((m) => m[1])
  if (spyVars.length === 0) return false
  for (const v of spyVars) {
    const escaped = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const passedToRealFn = new RegExp(`\\b(?!expect|vi|jest|mock|assert|it|test|describe|context|suite|beforeEach|afterEach|beforeAll|afterAll)[A-Za-z_$][A-Za-z0-9_$.]*\\s*\\([^\\n;{}]*\\b${escaped}\\b`).test(code)
    if (passedToRealFn) return true
  }
  return false
}

const TEST_SUPPORT_BASENAME_RE = /\.(?:setup|helpers?|fixtures?)\./i
const EXPLICIT_TEST_BASENAME_RE = /\.(?:[Tt][Ee][Ss][Tt]|[Ss][Pp][Ee][Cc])\.[^/]+$|_[Tt][Ee][Ss][Tt]\.[^/]+$|_[Tt][Ee][Ss][Tt]s?\.[Rr][Ss]$|^[Tt][Ee][Ss][Tt]_[^/]+\.[Pp][Yy]$|(?:Tests?|IT)\.(?:java|kt|cs|swift)$|_[Uu][Nn][Ii][Tt][Tt][Ee][Ss][Tt]\.(?:[Cc][Cc]|[Cc][Pp][Pp])$/

/** 单源判定文件名是否属于显式测试文件（排除 `.setup.`/`.helper.`/`.fixture.` 支撑文件且保留 Java/Kotlin/C#/Swift 大小写精确匹配）。 */
export function isExplicitTestFileName(baseName, testDeclCount = 0) {
  const name = String(baseName ?? '').split('/').pop() ?? ''
  if (!name) return false
  if (testDeclCount > 0) return true
  if (TEST_SUPPORT_BASENAME_RE.test(name)) return false
  return EXPLICIT_TEST_BASENAME_RE.test(name)
}

/**
 * 词法去噪后的单测反作弊检查（零断言、纯 Mock 自证、单测 >=1s 硬编码 sleep、非无头 UI 测试）。
 */
export function scanTestAntiCheat({
  fileRel, text, ext = '', assertionRe, hasAssertion = null, testCaseRe, isNonUnit = false,
} = {}) {
  const findings = []
  const extNorm = ext || String(fileRel ?? '').split('.').pop()?.toLowerCase() || ''
  const checkAssert = typeof hasAssertion === 'function'
    ? (code) => hasAssertion(code, { ext: extNorm })
    : (code) => Boolean((assertionRe ?? ASSERTION_RE)?.test(code))
  const views = buildLexedViews(text, extNorm)
  const codeOnlyText = views.codeOnlyText
  const codeNoLiterals = views.codeNoLiteralsText
  const testDeclCount = views.codeLines.filter((l) => testCaseRe.test(l)).length
  const baseName = String(fileRel ?? '').split('/').pop() ?? ''
  const isExplicitTest = isExplicitTestFileName(baseName, testDeclCount)
  const isRustWithoutTestDecl = extNorm === 'rs' && testDeclCount === 0

  if (isExplicitTest && !isRustWithoutTestDecl && !checkAssert(codeOnlyText)) {
    findings.push({
      ruleId: 'edit.test-zero-assertion',
      code: 'BLOCKED_TEST_ZERO_ASSERTION',
      trigger: fileRel,
      defectClass: 'mock-only-test',
      severity: 'high',
      file: fileRel,
      line: 1,
      message: `测试文件缺少真实断言（零断言用例）：${fileRel}`,
      fixHint: '补充针对真实输出或状态转换的 assert/expect 断言（如 assert.equal / expect / assert_eq!），避免空跑假绿。',
    })
  }

  if (isExplicitTest && !isRustWithoutTestDecl) {
    const mockCount = (codeNoLiterals.match(MOCK_SETUP_RE) ?? []).length
    const hasSpyAssert = MOCK_SPY_ASSERT_RE.test(codeOnlyText)
    const nonSpyCode = codeOnlyText.replace(new RegExp(MOCK_SPY_ASSERT_RE.source, 'g'), '')
    const hasRealAssertion = checkAssert(nonSpyCode)
    if (mockCount >= 5 && hasSpyAssert && !hasRealAssertion && !isCallbackSpyTest(codeOnlyText)) {
      findings.push({
        ruleId: 'edit.test-mock-tautology',
        code: 'BLOCKED_TEST_MOCK_TAUTOLOGY',
        trigger: `mocks=${mockCount}`,
        defectClass: 'mock-only-test',
        severity: 'high',
        file: fileRel,
        line: 1,
        message: `纯 Mock 自证测试（${mockCount} 处 mock 且仅有调用次数断言，0 真实行为断言）：${fileRel}`,
        fixHint: '直接验证被测模块真实返回值或副作用状态，而不是只验证 mock 是否被调用。',
      })
    }
  }

  if (!isNonUnit) {
    for (let i = 0; i < views.codeNoLiteralLines.length; i += 1) {
      if (HARD_SLEEP_RULES.some((re) => re.test(views.codeNoLiteralLines[i]))) {
        if (isTimeoutGuardSleep(views.codeNoLiteralLines, i)) continue
        findings.push({
          ruleId: 'edit.test-hard-sleep',
          code: 'BLOCKED_TEST_HARD_SLEEP',
          trigger: views.codeNoLiteralLines[i].trim().slice(0, 80),
          defectClass: 'race-condition',
          severity: 'high',
          file: fileRel,
          line: i + 1,
          message: `单元测试存在 >=1000ms 硬编码等待：${fileRel}:${i + 1}`,
          fixHint: '改用事件回调、条件轮询或假时钟，禁止硬编码长时 sleep/setTimeout。',
        })
        break
      }
    }
  }

  const hasHeadlessGuard = /\bprocess\.env\.(?:CI|HEADLESS|DISPLAY)|os\.environ|headless\s*:\s*(?:true|Boolean|process\.env)/i.test(codeNoLiterals)
  const hasTempHomeGuard = /\b(?:mkdtemp|tmpdir|tmp_path|tempdir|HOME\s*=|USERPROFILE\s*=)\b/i.test(codeNoLiterals)
  const explicitHeaded = (/\bheadless\s*:\s*false\b/i.test(codeNoLiterals) && !hasHeadlessGuard)
    || (/['"`]--headed['"`]/.test(codeOnlyText) && !hasHeadlessGuard)
    || (/\b(?:pyautogui|pynput|NSApplication\.shared|robot\.mouseClick|osascript)\b/i.test(codeNoLiterals) && !hasHeadlessGuard)
  const touchesRealHome = /(?:\b(?:os\.homedir\(\)|Path\.home\(\)|expanduser\(["']~)|["']~\/\.(?:config|local|ssh|aws|kube))/i.test(codeOnlyText)
    && !hasTempHomeGuard
  if (explicitHeaded || touchesRealHome) {
    findings.push({
      ruleId: 'edit.test-non-headless',
      code: 'BLOCKED_TEST_NON_HEADLESS',
      trigger: explicitHeaded ? 'headed-browser-or-gui' : 'host-home-path',
      defectClass: 'missing-runtime-proof',
      severity: 'high',
      file: fileRel,
      line: 1,
      message: explicitHeaded
        ? `测试未启用无头模式或缺少 CI/HEADLESS 守卫：${fileRel}`
        : `测试直接访问宿主用户主目录且缺少临时目录隔离：${fileRel}`,
      fixHint: '默认以 headless 模式运行并在临时目录中隔离测试状态。',
    })
  }

  return findings
}

export const PROCESS_ARTIFACT_EXCLUDED_DIR_RE = /^(?:docs\/(?:prd|specs|todo|archive|release-notes|adr)\/|\.git\/|\.worktrees\/|node_modules\/)/i
export const PROCESS_ARTIFACT_FILENAME_RE = /(?:^|[-_.])(?:issue\d+|pr\d+|mr\d+|ticket\d+|wave\d+|phase\d+|sprint\d+|slice\d+|batch\d+|stage[-_][a-z0-9]+|stage[0-9]+[a-z]?|stage[a-z][0-9]+|stage(?!d(?:$|[-_.])|s(?:$|[-_.]))[a-z])(?:$|[-_.])|[-_](?!(?:b2b|b2c|b2g|b2e|c2c|c2b)(?:$|[-_.]))[bc]\d+[a-z]?(?:$|[-_.])/i

/** 通用 Tier 2 静态规则：拦截源码/脚本/测试中的过程编号或阶段命名文件名（排除规划/归档文档目录）。 */
export function checkProcessArtifactFilename(fileRel) {
  const norm = String(fileRel ?? '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '')
  if (!norm || PROCESS_ARTIFACT_EXCLUDED_DIR_RE.test(norm)) return null
  const base = norm.split('/').pop() ?? ''
  const stem = base.replace(/\.[^.]+$/, '')
  if (!stem) return null
  const m = PROCESS_ARTIFACT_FILENAME_RE.exec(stem)
  if (!m) return null
  const token = m[0].replace(/^[-_.]+|[-_.]+$/g, '')
  return {
    ruleId: 'naming.process-artifact-filename',
    code: 'BLOCKED_PROCESS_ARTIFACT_FILENAME',
    trigger: token,
    defectClass: 'stale-contract',
    severity: 'high',
    file: norm,
    line: 1,
    token,
    message: `过程编号文件名违规（${norm}）：命中「${token}」——源码/脚本/测试须按功能域命名，禁止使用 issue/pr/mr/ticket/stage/wave/phase/sprint/slice/batch/-bN/-cN 等过程标识`,
    fixHint: '请按模块或功能域重命名文件（如 fixtures-edit-pyramid.mjs），过程编号仅保留在 docs/{prd,specs,todo,archive}/ 中。',
  }
}

export function findProcessArtifactFilenameViolations(fileRelList = []) {
  const out = []
  for (const rel of fileRelList ?? []) {
    const hit = checkProcessArtifactFilename(rel)
    if (hit) out.push(hit)
  }
  return out
}

export const ASSERTION_RE = /\b(?:[Aa]ssert(?:\.\w+)?|[Ee]xpect|[Ss]hould|pytest\.raises|t\.(?:Error|Errorf|Fatal|Fatalf|Fail)|assert_(?:eq|ne|matches)?|[Aa]ssert(?:Equals?|NotEquals?|DeepEqual|NoError|Error|Contains|True|False|Throws|Null|NotNull|That)|strictEqual|deepStrictEqual|equal|notEqual|throws|rejects|match|XCTAssert\w*|EXPECT_[A-Z0-9_]+|ASSERT_[A-Z0-9_]+|REQUIRE|CHECK)\b\s*(?:\(|!|\.)|\brequire\.[A-Z]\w*\s*\(|\b(?:expect[A-Z]\w*|assert[A-Z_]\w*|Assert[A-Z_]\w*)\s*\(|\b[Aa]ssert\s+/

export const NON_ASSERTION_RECEIVER_METHODS = new Set([
  'plan', 'end', 'comment', 'skip', 'todo', 'only', 'timeout', 'teardown',
  'before', 'after', 'beforesuite', 'aftersuite', 'beforeeach', 'aftereach',
  'log', 'diagnostic', 'run', 'parallel', 'helper', 'cleanup', 'setenv', 'tempdir',
])

const ASSERTION_RECEIVER_METHOD_RE = /(?:^|[^\w$.])(?:t|test|assert)\.(ok|notOk|true|false|truthy|falsy|is|not|equal|notEqual|equals|strictEqual|notStrictEqual|deepEqual|notDeepEqual|deepStrictEqual|notDeepStrictEqual|same|notSame|strictSame|strictNotSame|throws|doesNotThrow|notThrows|throwsAsync|notThrowsAsync|rejects|doesNotReject|match|doesNotMatch|regex|notRegex|like|snapshot|ifError|error|pass|fail|Error|Errorf|Fatal|Fatalf|Fail|FailNow|assert)\s*\(/g

export const ASSERTION_FAMILIES = Object.freeze({
  selfOrThisReceiver: /\bself\.assert[A-Za-z0-9_]*\s*\(|\$this->assert[A-Za-z0-9_]*\s*\(/,
  rubyAssertOrRefute: /\b(?:assert_[a-z0-9_]+|refute(?:_[a-z0-9_]+)?)\s*(?:\(|(?![=.:])[^\s;)}\]\n])/,
  swiftMacroExpect: /#\s*(?:expect|require)\s*\(/,
  rustMacroAssert: /\b(?:assert|assert_eq|assert_ne|debug_assert|debug_assert_eq|debug_assert_ne|prop_assert|prop_assert_eq|prop_assert_ne|assert_matches)!\s*\(/,
  rustSpecialAssert: /#\[\s*should_panic\b|\btrybuild::TestCases\b|\bTestCases::new\s*\(/,
  shellExitAssert: /\bset\s+(?:-[A-Za-z]*e[A-Za-z]*|-o\s+errexit)\b|\bexit\s+[1-9]\d*\b|\|\|\s*exit\b/,
  javaJunitAssert: /\bAssertions\.[A-Za-z0-9_]+\s*\(/,
})

function hasReceiverAssertionMethod(codeText) {
  ASSERTION_RECEIVER_METHOD_RE.lastIndex = 0
  let m
  while ((m = ASSERTION_RECEIVER_METHOD_RE.exec(codeText)) !== null) {
    const method = String(m[1] ?? '').toLowerCase()
    if (!NON_ASSERTION_RECEIVER_METHODS.has(method)) return true
  }
  return false
}

/**
 * 判断词法剥离注释后的代码片段是否至少包含一处跨生态真实行为断言。
 * 排除 `t.plan` / `t.end` / `t.comment` / `t.skip` / `t.todo` 等非断言生命周期调用。
 */
export function hasBehavioralAssertion(codeOnlyText, { ext = '', assertionRe = null } = {}) {
  const code = String(codeOnlyText ?? '')
  if (!code.trim()) return false
  const coreRe = assertionRe ?? ASSERTION_RE
  if (coreRe.test(code)) return true
  if (ASSERTION_FAMILIES.selfOrThisReceiver.test(code)) return true
  if (ASSERTION_FAMILIES.rubyAssertOrRefute.test(code)) return true
  if (ASSERTION_FAMILIES.swiftMacroExpect.test(code)) return true
  if (ASSERTION_FAMILIES.rustMacroAssert.test(code)) return true
  if (ASSERTION_FAMILIES.javaJunitAssert.test(code)) return true
  if (hasReceiverAssertionMethod(code)) return true
  const extLow = String(ext ?? '').toLowerCase().replace(/^\./, '')
  if (extLow === 'rs' && ASSERTION_FAMILIES.rustSpecialAssert.test(code)) return true
  if (/^(?:sh|bash|zsh|ksh)$/i.test(extLow) && ASSERTION_FAMILIES.shellExitAssert.test(code)) return true
  if (/^(?:py|pyi)$/i.test(extLow) && /\bpytest\.warns\s*\(/.test(code)) return true
  return false
}

function countRawLines(text) {
  const normalized = String(text ?? '').replace(/\r\n/g, '\n')
  if (normalized === '') return 0
  const lines = normalized.split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  return lines.length
}

/**
 * 统计 Rust 源码的有效生产行数：仅当顶层 `#[cfg(test)]` + 内联 `mod <ident> { ... }`
 * 位于文件末尾且闭合后无后续生产代码时扣除测试模块行数，防头部恶意置入绕过。
 */
export function countRustProductionLines(text) {
  const total = countRawLines(text)
  if (total === 0) return 0
  const codeLines = buildLexedViews(text, 'rs').codeNoLiteralLines
  const cfgTestMods = []
  let depth = 0
  for (let i = 0; i < codeLines.length; i += 1) {
    const line = codeLines[i] ?? ''
    if (depth === 0 && /^\s*#\[\s*cfg\s*\(\s*test\s*\)\s*\]/.test(line)) {
      let j = i + 1
      while (j < codeLines.length && (!codeLines[j].trim() || /^\s*#\[/.test(codeLines[j]))) j += 1
      if (j < codeLines.length && /^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+[A-Za-z_][A-Za-z0-9_]*\b/.test(codeLines[j])) {
        let modDepth = 0
        let seenOpen = false
        let k = j
        for (; k < codeLines.length; k += 1) {
          const cur = codeLines[k] ?? ''
          for (const ch of cur) {
            if (ch === '{') { modDepth += 1; seenOpen = true }
            else if (ch === '}' && modDepth > 0) modDepth -= 1
          }
          if (seenOpen && modDepth === 0) break
          if (!seenOpen && cur.includes(';')) break
        }
        if (seenOpen && modDepth === 0) {
          cfgTestMods.push({ start: i, end: k })
          i = k
          continue
        }
      }
    }
    for (const ch of line) {
      if (ch === '{') depth += 1
      else if (ch === '}' && depth > 0) depth -= 1
    }
  }
  if (cfgTestMods.length === 0) return total
  let tailBoundary = codeLines.length
  let deducted = 0
  for (let idx = cfgTestMods.length - 1; idx >= 0; idx -= 1) {
    const blk = cfgTestMods[idx]
    let hasTrailingProd = false
    for (let l = blk.end + 1; l < tailBoundary; l += 1) {
      if ((codeLines[l] ?? '').trim().length > 0) { hasTrailingProd = true; break }
    }
    if (hasTrailingProd) break
    deducted += (blk.end - blk.start + 1)
    tailBoundary = blk.start
  }
  return Math.max(0, total - deducted)
}

/** 单源计算有效源码行数（`.rs` 剥离末尾 `#[cfg(test)] mod`，其余语言与 `countTextLines` 一致）。 */
export function countEffectiveSourceLines(text, fileRel = '') {
  if (/\.rs$/i.test(String(fileRel ?? ''))) return countRustProductionLines(text)
  return countRawLines(text)
}
