/**
 * doc-facts.mjs —— 把文档里的**可机械核实的断言**抽出来并当场验掉。
 *
 * ## 治的病：审核为什么慢
 *
 * 一份 SPEC 里有一百多处 `像代码一样` 的断言：
 *
 * - 这个文件存在吗（`kit/skills/lib/tdd-parity.mjs`）
 * - 这个函数在吗、返回哪些键（`checkTddSyncParity` → `missingModulesInTdd`）
 * - 这条命令跑得通吗（`node <测试入口> --only "…"`）
 * - 这个常量是什么值（`COMMAND_DISPLAY_MAX_BYTES = 500`）
 * - 这个 id 会出现在输出里吗（`docs.tdd-shell`）
 *
 * 这些**没有一个需要人判断**。但审核人每次都拿手工去核，一条一条跑命令——
 * 一轮十几分钟全花在这上面，而真正需要判断的（「这条判据能不能证伪」）只占很小一部分。
 *
 * ## 做法
 *
 * 抽出四类断言，逐条自动核：
 *
 * | 类别 | 怎么核 |
 * | --- | --- |
 * | 文件路径 | 存在？ |
 * | 导出名 | `import()` 之后 `Object.keys` 里有吗？ |
 * | 命令 | 真跑一遍，看退出码与输出里有没有它声称的东西 |
 * | 常量 | 用 `import()` 取值，与文档写的一致吗？ |
 *
 * 核不出来的（纯人判断的句子）**不猜**，如实列为「需要人看」。
 * 结果是：审核人拿到的是「这一百条我已经核过了，全对／这三条不对」，
 * 于是他的时间只花在剩下那一小部分真正需要判断的地方。
 *
 * ## 边界
 *
 * 这不是「自动审核」。它只回答事实问题，不回答「这条判据够不够硬」。
 * 后者仍然只有人能判——但那是**少量**的判断，不是把整份文档重读一遍。
 */

import { existsSync } from 'node:fs'
import { isAbsolute, join, posix, relative, resolve } from 'node:path'

import { DOC_CMD_RE } from './doc-facts-commands.mjs'
import { CODE_DOC_CONFIG_EXT_SRC, REPO_PATH_EXT_RE } from './ecosystem-registry.mjs'

/** 反引号里的东西。 */
const TICK_RE = /`([^`\n]+)`/g

/** 看起来像仓库相对路径：有斜杠、有扩展名、不带空格。 */
const PATH_RE = new RegExp("^(?<![\\w./-])((?:[\\w.-]+\\/)+[\\w.-]+\\.(?:" + CODE_DOC_CONFIG_EXT_SRC + "))$", "i")

/** 契约路径校验允许的扩展名（与 claims.mjs / govern-docs.mjs 共用单源）。 */
const CLAIM_PATH_EXT_RE = REPO_PATH_EXT_RE

const CLAIM_NOT_A_PATH = [
  /^https?:/i,
  /^mailto:/i,
  /^[A-Za-z]:[\\/]/,
  /^\//,
  /^~(?:\/|[A-Za-z])/,
  /^\$[A-Za-z_{]/,
  /^%[A-Za-z_]+%[\\/]/,
  /^<.*>$/,
  /[<>*?,]/,
  /\/$/,
]

const CLAIM_OPTIONAL_INFRA_DIRS = new Set([
  '.github', '.github/workflows', '.worktrees', '.git', 'docs/archive',
  'build', 'dist', 'coverage', 'node_modules',
])

const CLAIM_INLINE_CODE_RE = /`([^`\n]+)`/g
const CLAIM_FENCE_BLOCK_RE = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g
const NON_SHELL_CLAIM_FENCE_LANGS = new Set([
  'mermaid', 'json', 'jsonc', 'diff', 'patch', 'markdown', 'md',
  'html', 'xml', 'css', 'svg', 'sql', 'graphql', 'text', 'txt', 'plaintext',
])
const CLAIM_BRANCH_CMD_RE = /\bgit\s+(?:switch|checkout)\s+([A-Za-z0-9][A-Za-z0-9._/-]*)/g
const DEV_PROFILE_CMD_PREFIX_RE = /^(?:[-*]\s+)?`?(?:quick-test|full-test|smoke-verify|merge-gate)`?\s*:\s*(.*)$/i

/** 看起来像一条可执行命令。 */
const CMD_RE = DOC_CMD_RE

/** 跨层共享的占位路径与可选语境校验原语（供 scripts/lib/claims.mjs 与 govern-docs.mjs 单源共用）。 */
export const PLACEHOLDER_PATH_RE = /^(?:\.\/)?(?:path\/to|foo\/bar|example)(?:\/|\.[a-z0-9]+|$)|(?:^|\/)(?:your-[a-z0-9._-]+|some_(?:module|file|dir|pkg|crate|service|handler|component))(?:\/|\.[a-z0-9]+|$)/i
export const OPTIONAL_PATH_PREFIX_RE = /(?:若存在|如存在|如果存在|可选|按需|optional|if\s+(?:it\s+)?exists?)\s*[:：]?\s*$/i
export const OPTIONAL_PATH_SUFFIX_RE = /^\s*[（(]\s*(?:若存在|如存在|如果存在|可选|按需|if\s+(?:it\s+)?exists?|optional)[^）)]*[）)]/i

/** 成对剥离外层 YAML 引号（`"..."` 或 `'...'`），并安全反转义双引号内 `\"`/`\\` 与单引号内 `''`。 */
export function stripOuterYamlQuotes(raw) {
  const s = String(raw ?? '').trim()
  if (s.length < 2) return s
  if (s[0] === '"' && s[s.length - 1] === '"') {
    for (let i = 1; i < s.length - 1; i += 1) {
      if (s[i] === '\\') { i += 1; continue }
      if (s[i] === '"') return s
    }
    return s.slice(1, -1).replace(/\\([\\"])/g, '$1').trim()
  }
  if (s[0] === "'" && s[s.length - 1] === "'") {
    for (let i = 1; i < s.length - 1; i += 1) {
      if (s[i] === "'") {
        if (i + 1 < s.length - 1 && s[i + 1] === "'") { i += 1; continue }
        return s
      }
    }
    return s.slice(1, -1).replace(/''/g, "'").trim()
  }
  return s
}

/** 按空白、中英文标点及非 URL/非盘符场景下的中英文冒号拆词，提取契约文本中的候选路径词元。 */
export function splitClaimWords(text) {
  const out = []
  for (const raw of String(text ?? '').split(/[\s,、，。；;（）【】「」『』《》—]+/)) {
    const tok = raw.trim().replace(/^[\[(\{]+|[\])\}`]+$/g, '')
    if (!tok) continue
    const isUrlOrDrive = /^(?:https?:|mailto:|ssh:|git@|[A-Za-z]:[\\/]|[^@\s]+@[^:\s]+:)/i.test(tok)
    if (!isUrlOrDrive && /[:：]/.test(tok)) {
      for (const part of tok.split(/[:：]+/)) {
        const clean = part.trim().replace(/^[\[(\{]+|[\])\}`]+$/g, '')
        if (clean) out.push(clean)
      }
    } else {
      out.push(tok)
    }
  }
  return out
}

/** 判断相对路径是否属于文档示例占位符（如 `path/to/*`、`foo/bar/*`、`example/*`、`your-*` 或 `<...>`）。 */
export function isPlaceholderRepoPath(raw) {
  const s = String(raw ?? '').trim().replace(/^['"`]|['"`]$/g, '').replace(/^(?:\.\/)+/, '')
  if (!s) return true
  if (/[<>]/.test(s)) return true
  return PLACEHOLDER_PATH_RE.test(s)
}

function stripRelPrefix(raw) {
  let out = String(raw ?? '').replace(/\\/g, '/')
  while (out.startsWith('./')) out = out.slice(2)
  return out
}

function joinRepoCwd(baseCwd, rawRel) {
  const clean = String(rawRel ?? '').trim().replace(/^['"]|['"]$/g, '').replace(/\\/g, '/')
  if (!clean || clean === '.') return { cwd: baseCwd, outside: false }
  if (clean === '-' || clean.startsWith('/') || clean.startsWith('~') || clean.startsWith('$') || /^[A-Za-z]:\//.test(clean) || /[<>]/.test(clean)) {
    return { cwd: baseCwd, outside: true }
  }
  const combined = posix.normalize(baseCwd ? `${baseCwd}/${clean}` : clean).replace(/^\/+|\/+$/g, '')
  if (!combined || combined === '.') return { cwd: '', outside: false }
  if (combined === '..' || combined.startsWith('../')) return { cwd: '', outside: true }
  return { cwd: combined, outside: false }
}

function normalizeClaimTokenPath(token, effectiveCwd = '') {
  const quoted = String(token ?? '').trim().replace(/^['"]|['"]$/g, '')
  if (!quoted) return null
  if (CLAIM_NOT_A_PATH.some((re) => re.test(quoted))) return null
  const raw = stripRelPrefix(quoted)
  if (!raw || raw.includes('..')) return null
  if (CLAIM_NOT_A_PATH.some((re) => re.test(raw))) return null
  if (isPlaceholderRepoPath(raw)) return null
  if (!CLAIM_PATH_EXT_RE.test(raw)) return null
  if (effectiveCwd) {
    const joined = posix.normalize(`${effectiveCwd}/${raw}`).replace(/^\.\//, '')
    if (!joined || joined.startsWith('../') || isPlaceholderRepoPath(joined)) return null
    return joined
  }
  if (!raw.includes('/')) return null
  return raw
}

function tokenizeShellSegment(seg) {
  const tokens = []
  let cur = ''
  let quote = ''
  for (let i = 0; i < seg.length; i += 1) {
    const ch = seg[i]
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < seg.length) { cur += seg[i + 1]; i += 1; continue }
      if (ch === quote) { quote = ''; continue }
      cur += ch
      continue
    }
    if (ch === '\'' || ch === '"') { quote = ch; continue }
    if (/\s/.test(ch)) {
      if (cur) { tokens.push(cur); cur = '' }
      continue
    }
    cur += ch
  }
  if (cur) tokens.push(cur)
  return tokens
}

function splitShellCommandEvents(cmdLine) {
  const events = []
  let buf = ''
  let quote = ''
  const flush = () => {
    const trimmed = buf.trim()
    if (trimmed) events.push({ kind: 'cmd', raw: trimmed })
    buf = ''
  }
  for (let i = 0; i < cmdLine.length; i += 1) {
    const ch = cmdLine[i]
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < cmdLine.length) { buf += ch + cmdLine[i + 1]; i += 1; continue }
      if (ch === quote) quote = ''
      buf += ch
      continue
    }
    if (ch === '\'' || ch === '"') { quote = ch; buf += ch; continue }
    if (ch === '(') {
      flush()
      events.push({ kind: 'push' })
      continue
    }
    if (ch === ')') {
      flush()
      events.push({ kind: 'pop' })
      continue
    }
    if (ch === ';' || ch === '\n') {
      flush()
      continue
    }
    if ((ch === '&' && cmdLine[i + 1] === '&') || (ch === '|' && cmdLine[i + 1] === '|')) {
      flush()
      i += 1
      continue
    }
    buf += ch
  }
  flush()
  return events
}

function stripEnvPrefixTokens(tokens) {
  let idx = 0
  while (idx < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[idx])) idx += 1
  if (tokens[idx] === 'env') {
    idx += 1
    while (idx < tokens.length && (/^-/.test(tokens[idx]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[idx]))) idx += 1
  }
  return tokens.slice(idx)
}

function extractPkgScriptFromTokens(cmdTokens, baseCwd) {
  if (cmdTokens.length === 0) return { overrideCwd: null, scriptRef: null, outside: false, skipArgIndices: new Set() }
  const pm = cmdTokens[0]
  if (!/^(?:npm|pnpm|yarn|bun)$/.test(pm)) {
    return { overrideCwd: null, scriptRef: null, outside: false, skipArgIndices: new Set() }
  }
  let effectiveCwd = baseCwd
  let outside = false
  const skipArgIndices = new Set()
  let idx = 1
  while (idx < cmdTokens.length) {
    const tok = cmdTokens[idx]
    if ((tok === '--prefix' || tok === '--dir' || tok === '-C' || tok === '--cwd') && idx + 1 < cmdTokens.length) {
      const joined = joinRepoCwd(baseCwd, cmdTokens[idx + 1])
      effectiveCwd = joined.cwd
      outside = joined.outside
      skipArgIndices.add(idx)
      skipArgIndices.add(idx + 1)
      idx += 2
      continue
    }
    const eqM = /^--(?:prefix|dir|cwd)=(.+)$/.exec(tok)
    if (eqM) {
      const joined = joinRepoCwd(baseCwd, eqM[1])
      effectiveCwd = joined.cwd
      outside = joined.outside
      skipArgIndices.add(idx)
      idx += 1
      continue
    }
    if (tok.startsWith('-')) { idx += 1; continue }
    break
  }
  const sub = cmdTokens[idx]
  if (!sub) return { overrideCwd: effectiveCwd, scriptRef: null, outside, skipArgIndices }
  if ((sub === 'run' || sub === 'run-script') && idx + 1 < cmdTokens.length) {
    const name = cmdTokens[idx + 1]
    if (name && !name.startsWith('-') && !/[<>]/.test(name)) {
      return { overrideCwd: effectiveCwd, scriptRef: { cwd: effectiveCwd, script: name }, outside, skipArgIndices }
    }
  } else if (sub === 'test') {
    return { overrideCwd: effectiveCwd, scriptRef: { cwd: effectiveCwd, script: 'test' }, outside, skipArgIndices }
  }
  return { overrideCwd: effectiveCwd, scriptRef: null, outside, skipArgIndices }
}

/**
 * 单源 CWD 感知命令解析器：按 shell 分隔符（`&&`/`||`/`;`/子 shell `(...)`）分段跟踪
 * 有效相对工作目录，识别 `cd`/`(cd ...)`/`--prefix`/`--dir`/`-C`/`--cwd`/`mvn -f` 并输出
 * 归一化的仓库相对路径、包管理器脚本引用（含 `cwd`）与分支引用。
 */
export function parseCommandCwdAndTargets(cmdLine) {
  const paths = []
  const pathSet = new Set()
  const scriptRefs = []
  const scriptRefKeys = new Set()
  const branches = []
  const branchSet = new Set()
  const segments = []

  const stack = [{ cwd: '', outside: false }]
  const current = () => stack[stack.length - 1]
  const addPath = (p) => {
    if (p && !pathSet.has(p)) { pathSet.add(p); paths.push(p) }
  }
  const addScriptRef = (cwd, script) => {
    const key = `${cwd}::${script}`
    if (!scriptRefKeys.has(key)) { scriptRefKeys.add(key); scriptRefs.push({ cwd, script }) }
  }

  for (const ev of splitShellCommandEvents(String(cmdLine ?? ''))) {
    if (ev.kind === 'push') {
      stack.push({ cwd: current().cwd, outside: current().outside })
      continue
    }
    if (ev.kind === 'pop') {
      if (stack.length > 1) stack.pop()
      continue
    }
    const raw = ev.raw.replace(/\s+#.*$/, '').trim()
    if (!raw || raw.startsWith('#')) continue
    for (const bm of raw.matchAll(CLAIM_BRANCH_CMD_RE)) {
      if (!branchSet.has(bm[1])) { branchSet.add(bm[1]); branches.push(bm[1]) }
    }

    const tokens = stripEnvPrefixTokens(tokenizeShellSegment(raw))
    if (tokens.length === 0) continue

    if (tokens[0] === 'cd' || tokens[0] === 'pushd') {
      const arg = tokens[1] === '--' ? tokens[2] : tokens[1]
      if (arg) {
        const next = joinRepoCwd(current().outside ? '' : current().cwd, arg)
        current().cwd = next.cwd
        current().outside = next.outside
      } else {
        current().outside = true
      }
      segments.push({ cwd: current().cwd, outside: current().outside, raw })
      continue
    }

    if (current().outside) {
      segments.push({ cwd: current().cwd, outside: true, raw })
      continue
    }

    let effectiveCwd = current().cwd
    let outside = false
    const skipArgIndices = new Set()

    const pmInfo = extractPkgScriptFromTokens(tokens, current().cwd)
    if (pmInfo.overrideCwd !== null) {
      effectiveCwd = pmInfo.overrideCwd
      outside = pmInfo.outside
      for (const idx of pmInfo.skipArgIndices) skipArgIndices.add(idx)
    }
    if (!outside && pmInfo.scriptRef) {
      addScriptRef(pmInfo.scriptRef.cwd, pmInfo.scriptRef.script)
    }

    if ((tokens[0] === 'git' || tokens[0] === 'make') && tokens[1] === '-C' && tokens[2]) {
      const joined = joinRepoCwd(current().cwd, tokens[2])
      effectiveCwd = joined.cwd
      outside = joined.outside
      skipArgIndices.add(1)
      skipArgIndices.add(2)
    }

    if (tokens[0] === 'mvn' || tokens[0] === './mvnw' || tokens[0] === 'mvnw') {
      for (let i = 1; i < tokens.length; i += 1) {
        if ((tokens[i] === '-f' || tokens[i] === '--file') && tokens[i + 1]) {
          const rawTarget = tokens[i + 1]
          const resolvedFile = normalizeClaimTokenPath(rawTarget, effectiveCwd)
          if (resolvedFile) addPath(resolvedFile)
          else if (!rawTarget.includes('.') && !rawTarget.startsWith('/')) {
            const joined = joinRepoCwd(effectiveCwd, rawTarget)
            if (!joined.outside && joined.cwd) addPath(`${joined.cwd}/pom.xml`)
          }
          skipArgIndices.add(i)
          skipArgIndices.add(i + 1)
          i += 1
        }
      }
    }

    segments.push({ cwd: effectiveCwd, outside, raw })
    if (outside) continue

    for (let i = 0; i < tokens.length; i += 1) {
      if (skipArgIndices.has(i)) continue
      const tok = tokens[i]
      if (tok.startsWith('-')) continue
      for (const word of splitClaimWords(tok)) {
        const p = normalizeClaimTokenPath(word, effectiveCwd)
        if (p) addPath(p)
      }
    }
  }

  return { paths, scriptRefs, branches, segments }
}

const NODE_INLINE_CODE_FLAGS = new Set(['-e', '--eval', '-p', '--print'])
const NODE_VALUE_FLAGS = new Set([
  '-r', '--require', '--import', '--loader', '--experimental-loader', '--conditions',
  '-C', '--env-file', '--test-name-pattern', '--title', '--redirect-warnings', '--heapsnapshot-signal',
])

/**
 * 单源 CWD 感知 Node 脚本校验：复用 `parseCommandCwdAndTargets` 识别 `cd <subdir> && node <script>`，
 * 跳过 `-e`/`--eval`/`-p`/`--print`/`-r`/`--require` 参数值并拦截缺失或越出仓库根目录的脚本。
 */
export function findCommandMissingNodeScripts(workRoot, command) {
  const rawCmd = String(command ?? '').trim()
  if (!rawCmd || !workRoot) return []
  const absRoot = resolve(workRoot)
  const parsed = parseCommandCwdAndTargets(rawCmd)
  const missing = []
  const seen = new Set()

  for (const seg of parsed.segments) {
    const tokens = stripEnvPrefixTokens(tokenizeShellSegment(seg.raw))
    if (tokens.length < 2) continue
    const headBase = tokens[0].split(/[/\\]/).pop().toLowerCase().replace(/\.exe$/, '')
    if (headBase !== 'node') continue

    let scriptTok = null
    for (let i = 1; i < tokens.length; i += 1) {
      const tok = tokens[i]
      if (NODE_INLINE_CODE_FLAGS.has(tok) || /^--(?:eval|print)=/.test(tok)) { scriptTok = null; break }
      if (NODE_VALUE_FLAGS.has(tok)) { i += 1; continue }
      if (tok.startsWith('-')) continue
      scriptTok = tok
      break
    }
    if (!scriptTok || !/\.[cm]?js$/i.test(scriptTok) || /[<>*?]/.test(scriptTok)) continue

    if (seg.outside) {
      if (!seen.has(scriptTok)) { seen.add(scriptTok); missing.push(scriptTok) }
      continue
    }
    const cleanTok = scriptTok.replace(/\\/g, '/')
    const relScript = isAbsolute(scriptTok)
      ? cleanTok
      : (seg.cwd ? posix.normalize(`${seg.cwd}/${cleanTok}`) : posix.normalize(cleanTok)).replace(/^\.\//, '')
    const absScript = isAbsolute(scriptTok) ? resolve(scriptTok) : resolve(absRoot, relScript)
    const relFromRoot = relative(absRoot, absScript)
    const inside = Boolean(relFromRoot && !relFromRoot.startsWith('..') && !isAbsolute(relFromRoot))
    if (!inside || !existsSync(absScript)) {
      const displayPath = relScript || scriptTok
      if (!seen.has(displayPath)) { seen.add(displayPath); missing.push(displayPath) }
    }
  }
  return missing
}

/** 从文本中切出某个 `## <heading>` 段落正文（直到下一个 `## ` 二级标题）。 */
export function extractMarkdownSectionBody(source, headingPrefix) {
  const lines = String(source ?? '').replace(/\r\n/g, '\n').split('\n')
  const escaped = headingPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`^##\\s+${escaped}(?:$|[\\s（(:：])`)
  let start = -1
  for (let i = 0; i < lines.length; i += 1) {
    if (re.test(lines[i])) { start = i + 1; break }
  }
  if (start === -1) return ''
  let end = lines.length
  for (let i = start; i < lines.length; i += 1) {
    if (/^##\s+/.test(lines[i])) { end = i; break }
  }
  return lines.slice(start, end).join('\n')
}

function normalizeClaimProfileDir(token) {
  let raw = String(token ?? '').trim().replace(/^[`'"]+|[`'"]+$/g, '').trim()
  while (raw.startsWith('./') || raw.startsWith('.\\')) raw = raw.slice(2)
  raw = raw.trim()
  if (!raw || /^(?:none|none>|无|n\/a)$/i.test(raw)) return undefined
  if (/[<>*?{}\s]/.test(raw) || /^(?:https?:|mailto:|git@|ssh:)/i.test(raw)) return undefined
  if (/^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith('/') || raw.includes('..')) return undefined
  const hasTrailingSlash = raw.endsWith('/')
  const stripped = raw.replace(/\/+$/, '')
  if (!stripped || CLAIM_OPTIONAL_INFRA_DIRS.has(stripped)) return undefined
  if (!hasTrailingSlash && (!stripped.includes('/') || CLAIM_PATH_EXT_RE.test(stripped))) return undefined
  return `${stripped}/`
}

/**
 * 统一契约断言提取器（供 `scripts/lib/claims.mjs` 与 `kit/skills/dev-govern/scripts/govern-docs.mjs` 单源共用）：
 * 提取仓库路径、可选路径、目录前缀、分支名以及带 `cwd` 归属的包管理器脚本引用。
 */
export function extractContractClaims(text, { ignoreAfterDecisionsHeading = false } = {}) {
  const fullSource = String(text ?? '').replace(/\r\n/g, '\n')
  const cutIdx = ignoreAfterDecisionsHeading ? fullSource.search(/^##\s+(?:取舍|Decisions)(?:$|[\s（(:：])/im) : -1
  const source = cutIdx >= 0 ? fullSource.slice(0, cutIdx) : fullSource

  const paths = new Set()
  const optionalPaths = new Set()
  const dirs = new Set()
  const branches = new Set()
  const scripts = new Set()
  const scriptRefs = []
  const scriptRefKeys = new Set()

  const addScriptRef = (cwd, script) => {
    scripts.add(script)
    const key = `${cwd}::${script}`
    if (!scriptRefKeys.has(key)) { scriptRefKeys.add(key); scriptRefs.push({ cwd, script }) }
  }

  const inlineSource = source.replace(CLAIM_FENCE_BLOCK_RE, (full, lang = '') => (
    NON_SHELL_CLAIM_FENCE_LANGS.has(String(lang).toLowerCase()) ? full.replace(/[^\n]/g, ' ') : full
  ))

  for (const m of inlineSource.matchAll(CLAIM_INLINE_CODE_RE)) {
    const token = m[1].trim()
    const lineStart = inlineSource.lastIndexOf('\n', m.index) + 1
    const rawLineEnd = inlineSource.indexOf('\n', m.index)
    const lineText = inlineSource.slice(lineStart, rawLineEnd === -1 ? inlineSource.length : rawLineEnd).trim()
    if ((lineText.startsWith('|') || /^(?:[-*]|\d+\.)\s/.test(lineText)) && /<[^>\n]+>/.test(lineText)) {
      continue
    }
    const after = inlineSource.slice(m.index + m[0].length, m.index + m[0].length + 28)
    const before = inlineSource.slice(Math.max(0, m.index - 24), m.index)
    const optional = OPTIONAL_PATH_SUFFIX_RE.test(after) || OPTIONAL_PATH_PREFIX_RE.test(before)

    const parsed = parseCommandCwdAndTargets(token)
    for (const p of parsed.paths) {
      paths.add(p)
      if (optional) optionalPaths.add(p)
    }
    for (const b of parsed.branches) branches.add(b)
  }

  for (const block of source.matchAll(CLAIM_FENCE_BLOCK_RE)) {
    if (NON_SHELL_CLAIM_FENCE_LANGS.has(String(block[1] ?? '').toLowerCase())) continue
    for (const rawLine of block[2].split('\n')) {
      const clean = rawLine.replace(/\s+#.*$/, '').trim()
      if (!clean || clean.startsWith('#')) continue
      const dpMatch = DEV_PROFILE_CMD_PREFIX_RE.exec(clean)
      const cmdText = dpMatch ? stripOuterYamlQuotes(dpMatch[1].trim()) : clean
      if (!cmdText || /^(?:none|\(none\)|null|n\/a|无)$/i.test(cmdText)) continue
      const parsed = parseCommandCwdAndTargets(cmdText)
      for (const p of parsed.paths) paths.add(p)
      for (const b of parsed.branches) branches.add(b)
    }
  }

  // `Dev Profile` 与 `## 高风险路径` 目录前缀提取
  const profileSection = extractMarkdownSectionBody(source, 'Dev Profile')
  const profileScope = profileSection || source
  for (const m of profileScope.matchAll(/```ya?ml\n([\s\S]*?)```/gi)) {
    for (const line of m[1].split('\n')) {
      const code = line.replace(/(?:^|\s)#.*$/, '').trim()
      const kv = /^(?:high-risk|do-not-edit):\s*(.+)$/i.exec(code)
      if (!kv) continue
      for (const part of kv[1].split(/[,，;；]/)) {
        const dir = normalizeClaimProfileDir(part)
        if (dir) dirs.add(dir)
      }
    }
  }
  const hrBody = extractMarkdownSectionBody(source, '高风险路径')
  if (hrBody) {
    for (const line of hrBody.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('|') || /^\|\s*-+/.test(trimmed)) continue
      const cells = trimmed.split('|').slice(1, -1)
      if (cells.length === 0) continue
      const tick = /^`([^`\n]+)`$/.exec(cells[0].trim())
      if (!tick || !tick[1].trim().endsWith('/')) continue
      const dir = normalizeClaimProfileDir(tick[1].trim())
      if (dir) dirs.add(dir)
    }
  }

  // `Dev Profile` 与 `## 环境与构建验证` 包管理器脚本引用（CWD 感知）
  const buildSection = extractMarkdownSectionBody(source, '环境与构建验证')
  const hasHeadings = /^##\s+/m.test(source)
  const targetSections = []
  if (profileSection) targetSections.push(profileSection)
  if (buildSection) targetSections.push(buildSection)
  if (targetSections.length === 0 && !hasHeadings) targetSections.push(source)
  for (const sec of targetSections) {
    for (const block of sec.matchAll(CLAIM_FENCE_BLOCK_RE)) {
      if (NON_SHELL_CLAIM_FENCE_LANGS.has(String(block[1] ?? '').toLowerCase())) continue
      for (const rawLine of block[2].split('\n')) {
        const code = rawLine.replace(/(?:^|\s)#.*$/, '').trim()
        if (!code || code.startsWith('#')) continue
        const dpMatch = DEV_PROFILE_CMD_PREFIX_RE.exec(code)
        const cmdText = dpMatch ? stripOuterYamlQuotes(dpMatch[1].trim()) : code
        if (!cmdText) continue
        const parsed = parseCommandCwdAndTargets(cmdText)
        for (const ref of parsed.scriptRefs) addScriptRef(ref.cwd, ref.script)
      }
    }
  }

  return {
    paths: [...paths].sort(),
    optionalPaths: [...optionalPaths].sort(),
    dirs: [...dirs].sort(),
    branches: [...branches].sort(),
    scripts: [...scripts].sort(),
    scriptRefs,
  }
}

/**
 * 抽一份文档里的可核实断言。
 *
 * @param {string} text 文档全文
 * @returns {{ paths: string[], commands: string[], identifiers: string[], constants: Array<{name: string, value: string}> }}
 */
export function collectDocClaims(text) {
  const paths = new Set()
  const commands = new Set()
  const identifiers = new Set()
  const constants = []

  for (const m of String(text ?? '').matchAll(TICK_RE)) {
    const raw = m[1].trim()
    if (!raw) continue

    // `NAME = 500` 这种常量声明
    const constMatch = /^([A-Z][A-Z0-9_]{2,})\s*=\s*(.+)$/.exec(raw)
    if (constMatch) { constants.push({ name: constMatch[1], value: constMatch[2].trim() }); continue }

    if (CMD_RE.test(raw)) { commands.add(raw); continue }

    if (PATH_RE.test(raw) && !/\s/.test(raw)) {
      const rel = raw.replace(/^\.\//, '')
      // 正文里紧跟 `(new)` 的是「这次要新建」——它现在不存在是对的，别报假红灯。
      const at = m.index + m[0].length
      if (/\(\s*new\s*\)/i.test(String(text ?? "").slice(at, at + 8))) continue
      paths.add(rel)
      continue
    }

    // 标识符：驼峰或下划线，长度够、不是普通英文词
    if (/^[A-Za-z_][A-Za-z0-9_]{3,}$/.test(raw) && /[A-Z_]/.test(raw)) identifiers.add(raw)
  }

  return {
    paths: [...paths],
    commands: [...commands],
    identifiers: [...identifiers],
    constants,
  }
}

/**
 * 核一遍「这个路径存在吗」。
 *
 * 文档里写路径时有几类合法写法，不能一刀切：
 * - `xxx.mjs`(new) —— 这次要新建的；
 * - 目录（以 `/` 结尾）；
 * - 带通配的（`kit/**`）—— 不是具体文件。
 *
 * @param {string} root
 * @param {string} rel
 * @returns {{ ok: boolean, why?: string }}
 */
export function checkPathClaim(root, rel) {
  if (!rel) return { ok: true }
  if (/[*?{}]/.test(rel)) return { ok: true, why: '通配，不是具体文件' }
  if (rel.endsWith('/')) {
    return existsSync(join(root, rel.replace(/\/+$/, ''))) ? { ok: true } : { ok: false, why: '目录不存在' }
  }
  if (existsSync(join(root, rel))) return { ok: true }
  return { ok: false, why: '文件不存在' }
}
