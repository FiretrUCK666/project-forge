/**
 * cli.mjs —— 内置研发技能套件统一的 CLI 参数解析、动态技能探测与降级导航输出。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），供 kit/skills/ 下全部脚本共用。
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

import { EXIT } from './exit-codes.mjs'
import { canonicalPath, posixPath, readTextSafe, samePath, writeAtomic } from './git-core.mjs'
import { resolveRepoRoots } from './git-worktree-env.mjs'
import { parseFlowInputs } from './github-parse.mjs'
import { normalizeGitHubRepo } from './platform-probe.mjs'
import { formatSkillCliJson, isThinRuntimeRepo, rewriteSkillCliCommandsDeep, rewriteSkillCliCommandsInText } from './runtime-cmd.mjs'
import { discoverKitSkills } from './skill-discovery.mjs'

export const ASCII_C0_CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/

const TEXT_CONTENT_FLAGS = Object.freeze([
  'body', 'summary', 'reason', 'comment', 'note', 'rationale', 'title',
  'description', 'e2e-evidence', 'visual-evidence', 'visual-blocked-reason',
  'evidence', 'decision', 'question', 'rebut', 'must-fix', 'should-fix',
  'finding', 'findings',
])

const REPEATABLE_JOIN_FLAGS = Object.freeze(new Set(['decision', 'note']))
const OPTS_MULTI_VALUES = new WeakMap()

/** 读取 CLI 某标志在本次调用中的全量有序出现值（兼容 `parseStandardCli` 的 `opts` 对象）。 */
export function getRepeatedFlagValues(opts, key) {
  if (!opts || typeof opts !== 'object') return []
  const map = OPTS_MULTI_VALUES.get(opts)
  if (map && Array.isArray(map[key])) return [...map[key]]
  const val = opts[key]
  if (Array.isArray(val)) return val.map(String)
  if (typeof val === 'string' && val !== '') return [val]
  return []
}

export function findAsciiControlChar(value) {
  const str = String(value ?? '')
  const m = ASCII_C0_CONTROL_RE.exec(str)
  if (!m) return null
  const codePoint = m[0].codePointAt(0)
  const hex = `0x${codePoint.toString(16).padStart(2, '0')}`
  const caret = codePoint < 32 ? `^${String.fromCharCode(64 + codePoint)}` : hex
  const prefix = str.slice(0, m.index)
  const line = prefix.split('\n').length
  const start = Math.max(0, m.index - 16)
  const end = Math.min(str.length, m.index + 16)
  const preview = str.slice(start, end).replace(ASCII_C0_CONTROL_RE, (ch) => `<0x${ch.codePointAt(0).toString(16).padStart(2, '0')}>`)
  return { index: m.index, codePoint, hex, caret, line, preview }
}

export function validateNoAsciiControlChars(value, fieldLabel = '文本内容') {
  const hit = findAsciiControlChar(value)
  if (!hit) return { ok: true, hit: null }
  const reason = `BLOCKED_ASCII_CONTROL_CHAR: ${fieldLabel} 包含非法 ASCII C0 控制字符 ${hit.hex} (${hit.caret}，第 ${hit.line} 行，片段 "${hit.preview}")，常见于 Windows pwsh 双引号字符串内反引号 Markdown 被转义（如 \`a->\\x07）；请改用单引号 here-string (@'...'@) 或 Node/工具写入 UTF-8 文件后经 file 参数（如 body-file / rationale-file）传入。`
  return { ok: false, code: 'BLOCKED_ASCII_CONTROL_CHAR', exitCode: EXIT.USAGE, reason, hit }
}

export function assertNoAsciiControlChars(value, fieldLabel = '文本内容') {
  const res = validateNoAsciiControlChars(value, fieldLabel)
  if (!res.ok) {
    const err = new Error(res.reason)
    err.code = res.code
    err.exitCode = res.exitCode
    err.hit = res.hit
    throw err
  }
  return value
}

/**
 * 统一读取成对的自由文本与 UTF-8 文件 CLI 参数（默认 `--note` / `--note-file`）：
 * - 同时非空时 fail-closed 抛 `BLOCKED_CONFLICTING_TEXT_FLAGS`（退出码 2）；
 * - 显式静态键读取点适配 `preflight-command-spec.mjs`，全路径统一执行 `\r\n -> \n` 与 C0 控制字符校验。
 */
export function resolveTextOrFileOption(baseRoot, opts, {
  textKey = 'note',
  fileKey = 'note-file',
  fallbackKeys = [],
  label = '--note',
} = {}) {
  const rawText = textKey === 'note' ? opts?.note : opts?.[textKey]
  const rawFile = fileKey === 'note-file' ? opts?.['note-file'] : opts?.[fileKey]
  const hasText = rawText !== undefined && rawText !== null && String(rawText).trim() !== ''
  const hasFile = rawFile !== undefined && rawFile !== null && String(rawFile).trim() !== ''
  if (hasText && hasFile) {
    throw Object.assign(new Error(`BLOCKED_CONFLICTING_TEXT_FLAGS: ${label} 与 --${fileKey} 互斥，请仅传入其中一项。`), {
      code: 'BLOCKED_CONFLICTING_TEXT_FLAGS',
      exitCode: EXIT.USAGE,
    })
  }
  if (hasFile) {
    const filePathStr = String(rawFile).trim()
    const abs = isAbsolute(filePathStr) ? filePathStr : resolve(baseRoot || process.cwd(), filePathStr)
    if (!existsSync(abs)) {
      throw Object.assign(new Error(`FILE_NOT_FOUND: --${fileKey} 指定的文件不存在：${abs}`), {
        code: 'FILE_NOT_FOUND',
        exitCode: EXIT.ACTION,
      })
    }
    let rawContent
    try {
      rawContent = readFileSync(abs, 'utf8')
    } catch (cause) {
      throw Object.assign(new Error(`FILE_UNREADABLE: 无法读取 --${fileKey} 指定的文件：${abs}（${cause?.message ?? cause}）`), {
        code: 'FILE_UNREADABLE',
        exitCode: EXIT.ACTION,
      })
    }
    const normalized = rawContent.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
    assertNoAsciiControlChars(normalized, `--${fileKey}`)
    return normalized.trim()
  }
  let chosen = hasText ? String(rawText) : ''
  let chosenLabel = label
  if (!chosen && Array.isArray(fallbackKeys)) {
    for (const fk of fallbackKeys) {
      const v = opts?.[fk]
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        chosen = String(v)
        chosenLabel = `--${fk}`
        break
      }
    }
  }
  if (!chosen) return ''
  const normalized = chosen.replace(/\r\n/g, '\n')
  assertNoAsciiControlChars(normalized, chosenLabel)
  return normalized.trim()
}

export function getKnownKitSkills(kitDir) {
  return Object.freeze(discoverKitSkills(kitDir).map((s) => s.dirName))
}

/** 各技能声明的降级文案。正文生成与提示段共用这一份，避免两处各写一套。 */
export function getSkillFallbacks(kitDir) {
  const map = new Map()
  for (const s of discoverKitSkills(kitDir)) {
    if (s.fallback) map.set(s.dirName, s.fallback)
  }
  return map
}

function toSet(list) {
  if (!list) return new Set()
  return list instanceof Set ? new Set(list) : new Set(list)
}

function parseBooleanValue(flagName, raw) {
  const v = String(raw ?? '').trim().toLowerCase()
  if (v === '' || v === 'true' || v === '1' || v === 'yes') return true
  if (v === 'false' || v === '0' || v === 'no') return false
  throw new Error(`布尔选项 --${flagName} 不支持参数值「${raw}」（仅允许 true | false）`)
}

/**
 * 统一标准 CLI 参数解析器：
 *   - 同时支持位置目标目录、`--dir`、`--repo` 与 `--k=v`；
 *   - 布尔标志支持 `--flag` 与 `--flag=true|false`；
 *   - 未知 flag 立刻抛出错误，绝不静默吞掉后续位置参数；
 *   - 任何位置传 `--help` / `-h` 均不因缺少参数报错，交给调用方输出帮助。
 */
export function parseStandardCli(argv = [], schema = {}) {
  const args = Array.isArray(argv) ? argv : []
  const subcommands = schema.subcommands ? [...schema.subcommands] : null
  const booleanFlags = toSet(['help', 'json', ...(schema.booleanFlags ?? [])])
  const valueFlags = toSet(['dir', 'repo', 'out', ...(schema.valueFlags ?? [])])
  const multiFlags = toSet(schema.multiFlags ?? [])
  const aliases = { h: 'help', repo: 'dir', ...(schema.aliases ?? {}) }
  const flagPresets = schema.flagPresets && typeof schema.flagPresets === 'object' ? schema.flagPresets : {}
  const joinFlags = schema.joinFlags && typeof schema.joinFlags === 'object' ? schema.joinFlags : {}
  const strict = schema.strict !== false

  let sub = null
  let startIdx = 0
  if (subcommands && args.length > 0 && !String(args[0]).startsWith('-')) {
    if (subcommands.includes(args[0])) {
      sub = args[0]
      startIdx = 1
    } else if (!schema.allowPositionalWithoutSubcommand) {
      sub = args[0]
      startIdx = 1
    }
  }

  const opts = { _: [] }
  const multiValues = {}
  OPTS_MULTI_VALUES.set(opts, multiValues)
  for (const mf of multiFlags) opts[mf] = []

  const setOpt = (key, val, isMulti) => {
    if (!Array.isArray(multiValues[key])) multiValues[key] = []
    multiValues[key].push(val)
    if (isMulti) {
      if (!Array.isArray(opts[key])) opts[key] = []
      opts[key].push(val)
      return
    }
    const hasCustomJoin = Object.prototype.hasOwnProperty.call(joinFlags, key) && joinFlags[key] !== false
    const isRepeatableJoin = hasCustomJoin || REPEATABLE_JOIN_FLAGS.has(key)
    if (isRepeatableJoin && typeof opts[key] === 'string' && opts[key] !== '') {
      const sep = hasCustomJoin && typeof joinFlags[key] === 'string' ? joinFlags[key] : '\n'
      opts[key] = `${opts[key]}${sep}${val}`
    } else {
      opts[key] = val
    }
  }

  let endOfFlags = false
  for (let i = startIdx; i < args.length; i += 1) {
    const raw = String(args[i])
    if (endOfFlags) {
      opts._.push(raw)
      continue
    }
    if (raw === '--') {
      endOfFlags = true
      continue
    }
    if (raw === '-h') {
      opts.help = true
      continue
    }
    if (!raw.startsWith('-')) {
      opts._.push(raw)
      continue
    }
    if (!raw.startsWith('--')) {
      throw new Error(`未知短参数：${raw}（请使用 --help 查看可用选项）`)
    }

    const eq = raw.indexOf('=')
    const rawKey = eq > 0 ? raw.slice(2, eq) : raw.slice(2)
    const canonicalKey = aliases[rawKey] ?? rawKey
    const hasInlineVal = eq > 0
    const inlineVal = hasInlineVal ? raw.slice(eq + 1) : undefined

    if (booleanFlags.has(canonicalKey) || booleanFlags.has(rawKey)) {
      const targetKey = booleanFlags.has(canonicalKey) ? canonicalKey : rawKey
      opts[targetKey] = hasInlineVal ? parseBooleanValue(rawKey, inlineVal) : true
      continue
    }

    const preset = flagPresets[rawKey]
    if (preset && typeof preset === 'object' && preset.flag) {
      const enabled = hasInlineVal ? parseBooleanValue(rawKey, inlineVal) : true
      if (enabled) opts[preset.flag] = preset.value
      if (preset.keepBoolean !== false) opts[rawKey] = enabled
      continue
    }

    const isMulti = multiFlags.has(canonicalKey) || multiFlags.has(rawKey)
    const isVal = isMulti || valueFlags.has(canonicalKey) || valueFlags.has(rawKey)
    if (isVal) {
      const targetKey = multiFlags.has(canonicalKey)
        ? canonicalKey
        : (multiFlags.has(rawKey) ? rawKey : (valueFlags.has(canonicalKey) ? canonicalKey : rawKey))
      if (hasInlineVal) {
        setOpt(targetKey, inlineVal, isMulti)
      } else {
        if (i + 1 >= args.length) {
          throw new Error(`选项 --${rawKey} 缺少参数值`)
        }
        i += 1
        setOpt(targetKey, String(args[i]), isMulti)
      }
      continue
    }

    if (!strict) {
      if (hasInlineVal) {
        setOpt(canonicalKey, inlineVal, false)
      } else if (i + 1 < args.length && !String(args[i + 1]).startsWith('--')) {
        i += 1
        setOpt(canonicalKey, String(args[i]), false)
      } else {
        opts[canonicalKey] = true
      }
      continue
    }

    const hint = schema.usageHint ? `；${schema.usageHint}` : ''
    throw new Error(`未知参数：--${rawKey}（使用 --help 查看支持选项${hint}）`)
  }

  if (!sub && subcommands && opts._.length > 0 && subcommands.includes(opts._[0])) {
    sub = opts._.shift()
  }

  let targetDir = process.cwd()
  if (opts.dir !== undefined && String(opts.dir).trim() !== '') {
    targetDir = resolve(String(opts.dir))
  } else if (schema.positionalDir === 'first' && opts._.length > 0) {
    targetDir = resolve(String(opts._[0]))
  } else if (schema.positionalDir === 'auto' && opts._.length > 0) {
    const cand = resolve(String(opts._[0]))
    try {
      if (existsSync(cand) && statSync(cand).isDirectory()) targetDir = cand
    } catch { /* 保持 process.cwd() */ }
  }

  const textFlags = new Set([...TEXT_CONTENT_FLAGS, ...(schema.textFlags ?? [])])
  for (const flagKey of textFlags) {
    const rawVal = opts[flagKey]
    if (Array.isArray(rawVal)) {
      for (let idx = 0; idx < rawVal.length; idx += 1) {
        assertNoAsciiControlChars(rawVal[idx], `--${flagKey}[${idx}]`)
      }
    } else if (typeof rawVal === 'string') {
      assertNoAsciiControlChars(rawVal, `--${flagKey}`)
    }
    const repeated = multiValues[flagKey]
    if (Array.isArray(repeated) && repeated.length > 1) {
      for (let idx = 0; idx < repeated.length; idx += 1) {
        assertNoAsciiControlChars(repeated[idx], `--${flagKey}[${idx}]`)
      }
    }
  }

  return {
    sub,
    opts,
    flags: opts,
    multiValues,
    positionals: opts._,
    _: opts._,
    targetDir,
    explicitDir: (opts.dir !== undefined && String(opts.dir).trim() !== '') ? resolve(String(opts.dir)) : null,
    help: Boolean(opts.help),
    json: Boolean(opts.json),
  }
}

function resolveInstalledSkillsHostRoot(scriptPath) {
  if (!scriptPath) return null
  const abs = resolve(String(scriptPath))
  const norm = posixPath(abs)
  const m = /^(.*?)\/\.agents\/skills(?:\/|$)/.exec(norm)
  if (!m) return null
  const prefix = m[1] || '/'
  return resolve(prefix)
}

function collectKnownRemoteRepos(roots) {
  const repos = new Set()
  const cfgDir = roots?.gitCommonDir ?? roots?.gitDir
  if (!roots?.isGit || !cfgDir) return repos
  const configText = readTextSafe(join(cfgDir, 'config')) ?? ''
  for (const m of configText.matchAll(/^\s*url\s*=\s*(.+?)\s*$/gm)) {
    const slug = normalizeGitHubRepo(m[1])
    if (slug) repos.add(slug.toLowerCase())
  }
  if (roots.mainRoot) {
    const pkgText = readTextSafe(join(roots.mainRoot, 'package.json'))
    if (pkgText) {
      try {
        const pkg = JSON.parse(pkgText)
        const repoField = typeof pkg?.repository === 'string' ? pkg.repository : pkg?.repository?.url
        const slug = normalizeGitHubRepo(repoField)
        if (slug) repos.add(slug.toLowerCase())
      } catch { /* ignore invalid package.json */ }
    }
  }
  return repos
}

function collectUrlReposFromInputs({ urlRepo, urlRepos, argv = [] }) {
  const found = new Set()
  for (const item of [urlRepo, ...(Array.isArray(urlRepos) ? urlRepos : [])]) {
    const clean = normalizeGitHubRepo(item) ?? (typeof item === 'string' && /^[^/\s]+\/[^/\s]+$/.test(item.trim()) ? item.trim() : null)
    if (clean) found.add(clean)
  }
  const parsed = parseFlowInputs(Array.isArray(argv) ? argv : [])
  for (const ref of [...parsed.issues, ...parsed.prs, ...parsed.milestones]) {
    if (ref?.repo) found.add(ref.repo)
  }
  return [...found]
}

/**
 * 校验 CLI 当前工作目录（cwd）、脚本所在 `.agents/skills` 宿主仓与显式平台 URL 所属仓是否一致。
 * 未显式传 `--dir`/`--repo` 时，一旦出现跨仓错位立即 fail-closed 返回 `BLOCKED_CROSS_REPO_CWD_MISMATCH`（exit 3）。
 */
export async function validateCrossRepoTarget({
  cwd = process.cwd(),
  targetDir = null,
  argv = [],
  explicitDir = null,
  scriptPath = process.argv[1] ?? null,
  urlRepo = null,
  urlRepos = null,
  checkUrls = true,
} = {}) {
  const hasExplicitDir = Boolean(explicitDir && String(explicitDir).trim() !== '')
  const cwdRoots = await resolveRepoRoots(cwd)

  if (!hasExplicitDir) {
    const hostDir = resolveInstalledSkillsHostRoot(scriptPath)
    if (hostDir) {
      const hostRoots = await resolveRepoRoots(hostDir)
      const expectedRoot = hostRoots.isGit ? canonicalPath(hostRoots.mainRoot) : canonicalPath(hostDir)
      const actualRoot = cwdRoots.isGit ? canonicalPath(cwdRoots.mainRoot) : null
      if (!actualRoot || !samePath(actualRoot, expectedRoot)) {
        return {
          ok: false,
          blocked: true,
          code: 'BLOCKED_CROSS_REPO_CWD_MISMATCH',
          exitCode: EXIT.FACT,
          expectedRoot,
          actualRoot: actualRoot ?? canonicalPath(cwd),
          reason: `BLOCKED_CROSS_REPO_CWD_MISMATCH: 脚本宿主仓为 ${expectedRoot}，但当前工作目录 ${canonicalPath(cwd)} ${actualRoot ? `指向另一 Git 仓 ${actualRoot}` : '不在该 Git 仓内'}；请切入目标仓执行或显式传入 --dir "${expectedRoot}"。`,
        }
      }
    }
  }

  if (checkUrls) {
    const targetRoot = hasExplicitDir ? resolve(String(explicitDir)) : (targetDir ? resolve(String(targetDir)) : cwd)
    const targetRoots = await resolveRepoRoots(targetRoot)
    const knownRepos = collectKnownRemoteRepos(targetRoots)
    if (knownRepos.size > 0) {
      const referenced = collectUrlReposFromInputs({ urlRepo, urlRepos, argv })
      const mismatch = referenced.find((r) => !knownRepos.has(r.toLowerCase()))
      if (mismatch) {
        return {
          ok: false,
          blocked: true,
          code: 'BLOCKED_CROSS_REPO_CWD_MISMATCH',
          exitCode: EXIT.FACT,
          urlRepo: mismatch,
          knownRepos: [...knownRepos],
          targetRoot: canonicalPath(targetRoots.mainRoot || targetRoot),
          reason: `BLOCKED_CROSS_REPO_CWD_MISMATCH: 目标引用指向远程仓库 ${mismatch}，与当前目标仓 ${canonicalPath(targetRoots.mainRoot || targetRoot)} 的远端（${[...knownRepos].join(', ')}）不匹配；请切入 ${mismatch} 对应仓库或显式传入 --dir <targetRepo>。`,
        }
      }
    }
  }

  return { ok: true, blocked: false, exitCode: EXIT.OK }
}

const SIBLING_SKILL_SCRIPT_RE = /^(.*?\/(?:\.agents\/skills|kit\/skills|skills))\/([a-z0-9._-]+)\/scripts\/[^/]+\.mjs$/i

function scanSkillsDirectory(dirPath) {
  const found = new Set()
  if (!dirPath || !existsSync(dirPath)) return { exists: false, skills: found }
  try {
    if (!statSync(dirPath).isDirectory()) return { exists: false, skills: found }
    for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
      const entryDir = join(dirPath, entry.name)
      if (existsSync(join(entryDir, 'SKILL.md')) || existsSync(join(entryDir, 'scripts'))) {
        found.add(entry.name)
      }
    }
    return { exists: true, skills: found }
  } catch {
    return { exists: false, skills: found }
  }
}

function rewriteSiblingSkillPaths(text, skillsInfo) {
  const s = String(text ?? '')
  if (!s) return s
  if (skillsInfo?.isThinRuntime) return rewriteSkillCliCommandsInText(s, skillsInfo.repoRoot)
  if (skillsInfo?.resolvedFrom !== 'sibling-kit' || !skillsInfo.siblingSkillsDir) return s
  const sibDir = skillsInfo.siblingSkillsDir
  return s.replace(/\.agents\/skills\/([a-z0-9._-]+)\//gi, (full, skillName) => {
    if (skillsInfo.repoAvailable?.has(skillName)) return full
    if (skillsInfo.available?.has(skillName)) return `${sibDir}/${skillName}/`
    return full
  })
}

/**
 * 现场探测目标仓库 `.agents/skills/` 下实际已装配的技能目录，
 * 用于裁剪/降级 `[NEXT STEP]` 指引，兼容用户手动删减或禁用技能场景。
 * 当 `scriptPath` 明确命中真实技能脚本入口且仓内缺失对应技能时，自动识别兄弟套件目录并重写可执行路径（严禁无条件回退 `import.meta.url`）。
 */
export function resolveAvailableSkills(repoRoot = process.cwd(), { kitDir, scriptPath = process.argv[1] } = {}) {
  const skillsDir = join(resolve(repoRoot), '.agents', 'skills')
  const repoScan = scanSkillsDirectory(skillsDir)
  const repoAvailable = new Set(repoScan.skills)
  const available = new Set(repoScan.skills)
  let hasSkillsDir = repoScan.exists
  let resolvedFrom = repoScan.exists ? 'repo' : 'none'
  let siblingSkillsDir = null

  if (scriptPath && typeof scriptPath === 'string') {
    const normScript = posixPath(resolve(scriptPath))
    const m = SIBLING_SKILL_SCRIPT_RE.exec(normScript)
    if (m) {
      const candDir = resolve(m[1])
      const invokedSkill = m[2]
      if (!samePath(candDir, skillsDir) && (!repoScan.exists || !repoAvailable.has(invokedSkill))) {
        const sibScan = scanSkillsDirectory(candDir)
        if (sibScan.exists && sibScan.skills.size > 0) {
          for (const s of sibScan.skills) available.add(s)
          hasSkillsDir = true
          resolvedFrom = 'sibling-kit'
          siblingSkillsDir = posixPath(candDir)
        }
      }
    }
  }

  return {
    hasSkillsDir,
    repoRoot: resolve(repoRoot),
    isThinRuntime: isThinRuntimeRepo(repoRoot),
    skillsDir,
    resolvedFrom,
    siblingSkillsDir,
    repoAvailable,
    skills: [...available].sort(),
    available,
    knownKitSkills: getKnownKitSkills(kitDir),
    has(skillName) {
      return available.has(skillName)
    },
    scriptPath(skillName, scriptRel) {
      if (!available.has(skillName)) return null
      const rel = String(scriptRel ?? '').replace(/^\/+/, '')
      if (repoAvailable.has(skillName) || resolvedFrom !== 'sibling-kit' || !siblingSkillsDir) {
        return `.agents/skills/${skillName}/${rel}`
      }
      return `${siblingSkillsDir}/${skillName}/${rel}`
    },
  }
}

/**
 * 原子写入 CLI 文本输出到 `--out <file>`（UTF-8 无 BOM），未传 `outPath` 时直写 `process.stdout`。
 */
export function writeCliOutput(text, outPath = null, { repoRoot = null } = {}) {
  const raw = String(text ?? '').replace(/^\uFEFF/, '')
  const clean = repoRoot ? rewriteSkillCliCommandsInText(raw, repoRoot) : raw
  const bytes = Buffer.byteLength(clean, 'utf8')
  if (typeof outPath === 'string' && outPath.trim() !== '') {
    const abs = resolve(outPath.trim())
    writeAtomic(abs, clean)
    process.stderr.write(`已写入 ${abs}（${bytes} 字节，UTF-8 无 BOM）\n`)
    return { written: true, path: abs, bytes }
  }
  process.stdout.write(clean)
  return { written: false, path: null, bytes }
}

/**
 * 判断仓库是否支持指定内置技能：
 * - 若未装配 `.agents/skills/` 目录（`hasSkillsDir === false`），按默认完整基线兼容返回 `true`；
 * - 若已显式装配 `.agents/skills/`，则仅当目标技能真实存在时返回 `true`。
 */
export function hasSkillSupport(repoRoot = process.cwd(), skillName = 'dev-review') {
  const info = resolveAvailableSkills(repoRoot)
  if (!info.hasSkillsDir) return true
  return info.has(skillName)
}

/**
 * 把一行里指向未装配技能的命令降级成通用做法。
 *
 * 只做「字符串进、字符串出」，因为它要服务的两边形态不同：`printNextStep` 拿到的是
 * 结构化 step item，正文生成拿到的是拼好的整行字符串。两边各写一套判定，迟早分叉——
 * 而分叉的表现就是「提示降级了、正文没降」，那正是这条判据要治的病。
 *
 * 降级不是「把话说少」：替换结果必须仍指向一个可执行的动作类别。
 */
export function degradeSkillCommands(line, skillsInfo, fallbackMap = new Map()) {
  const text = String(line ?? '').trim()
  if (!text || !skillsInfo) return text
  const m = /\.agents\/skills\/([a-z0-9._-]+)\//i.exec(text)
  if (!m) return text
  if (skillsInfo.has(m[1])) return rewriteSiblingSkillPaths(text, skillsInfo)
  return fallbackMap.get(m[1])
    ?? text.replace(/node\s+["']?\.agents\/skills\/[^"'\s]+["']?[^\n]*/g, '按原生 git 与项目测试流程手动执行')
}

function formatStepItem(item, skillsInfo, fallbackMap) {
  if (item && typeof item === 'object') {
    const skill = item.skill
    const text = String(item.text ?? '').trim()
    const defaultFb = skill ? `按原生 git 与项目流程手动执行（未装配 ${skill} 技能）` : text
    const fallback = String(item.fallback ?? fallbackMap.get(skill) ?? defaultFb).trim()
    if (skill && skillsInfo && !skillsInfo.has(skill)) {
      return fallback
    }
    return rewriteSiblingSkillPaths(text, skillsInfo)
  }

  return degradeSkillCommands(String(item ?? ''), skillsInfo, fallbackMap)
}

/**
 * 单源解析与降级 `[NEXT STEP]` 条目，供文本输出（`printNextStep`）与 `--json`（`nextSteps`）共用。
 */
export function resolveNextSteps(lines, { repoRoot, availableSkills, kitDir, scriptPath } = {}) {
  const skillsInfo = availableSkills ?? (repoRoot ? resolveAvailableSkills(repoRoot, { kitDir, ...(scriptPath !== undefined ? { scriptPath } : {}) }) : null)
  const fallbackMap = getSkillFallbacks(kitDir)
  const rawItems = Array.isArray(lines) ? lines : [lines]
  const rendered = []
  for (const item of rawItems) {
    if (!item) continue
    const line = formatStepItem(item, skillsInfo, fallbackMap)
    if (line && !rendered.includes(line)) rendered.push(line)
  }
  return rendered
}

/** 为 `--json` 输出对象单源附加规范化 `nextSteps` 字段。 */
export function withNextSteps(payload, lines, opts = {}) {
  const nextSteps = resolveNextSteps(lines, opts)
  return { ...(payload ?? {}), nextSteps }
}

/**
 * 单源生成 `[NEXT STEP]` 文本行数组（自动复用 `resolveNextSteps` 完成缺失技能降级）。
 */
export function formatNextStepLines(lines, opts = {}) {
  const rendered = resolveNextSteps(lines, opts)
  if (rendered.length === 0) return []
  return ['', '[NEXT STEP]', ...rendered.map((line) => `  - ${line}`)]
}

/**
 * 单源输出 CLI 阻断结果：
 * - `--json` 下仅向 `stdout` 输出合法单 JSON（`ok: false, blocked: true, code, reason, exitCode`），不混入裸 `[NEXT STEP]`；
 * - 始终向 `stderr` 输出可读阻断原因；
 * - 非 `--json` 且提供 `nextSteps` 时经 `printNextStep` 输出下一步指引。
 */
export function emitBlockedOutput({
  opts = {},
  code,
  reason,
  message,
  exitCode = EXIT.FACT,
  extra = {},
  nextSteps = [],
  repoRoot = null,
} = {}) {
  const effRoot = repoRoot || opts?.dir || process.cwd()
  const finalReason = rewriteSkillCliCommandsInText(String(reason ?? message ?? code ?? 'blocked').trim(), effRoot)
  const stderrLine = rewriteSkillCliCommandsInText(String(
    message ?? (code && !finalReason.startsWith(`${code}`) ? `${code}: ${finalReason}` : finalReason),
  ).trim(), effRoot)
  const steps = Array.isArray(nextSteps) ? nextSteps.filter(Boolean) : (nextSteps ? [nextSteps] : [])
  const basePayload = rewriteSkillCliCommandsDeep({ ok: false, blocked: true, code, reason: finalReason, exitCode, ...extra }, effRoot)
  if (opts?.json) {
    const payload = steps.length > 0 ? withNextSteps(basePayload, steps, { repoRoot: effRoot }) : basePayload
    process.stdout.write(formatSkillCliJson(payload, effRoot))
  }
  if (stderrLine) process.stderr.write(`${stderrLine}\n`)
  if (!opts?.json && steps.length > 0) printNextStep(steps, { repoRoot: effRoot })
  return { ok: false, blocked: true, code, exitCode, reason: finalReason }
}

/**
 * 在每个 CLI 输出末尾打印清晰的下一步唯一合法动作卡片。
 * 当传入 repoRoot 或 availableSkills 时，对缺失的兄弟技能自动降级为纯 Git / 人工指令。
 */
export function printNextStep(lines, { jsonMode = false, repoRoot, availableSkills, kitDir } = {}) {
  const rendered = resolveNextSteps(lines, { repoRoot, availableSkills, kitDir })
  if (jsonMode || rendered.length === 0) return rendered
  process.stdout.write('\n[NEXT STEP]\n')
  for (const line of rendered) {
    process.stdout.write(`  - ${line}\n`)
  }
  return rendered
}

function flushWritable(stream) {
  if (!stream || stream.destroyed || stream.writableEnded || stream.writableFinished || !stream.writable) {
    return Promise.resolve()
  }
  return new Promise((done) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      done()
    }
    const timer = setTimeout(finish, 2000)
    timer.unref?.()
    try {
      stream.write('', finish)
    } catch {
      finish()
    }
  })
}

/**
 * 在退出前显式排空 stdout 与 stderr 写入缓冲区（防止 macOS Node 18 并发管道截断大 JSON），
 * 随后调用 `process.exit(code)` 防止残留句柄导致子进程无限挂起。
 */
export async function flushAndExit(code = 0) {
  const exitCode = Number.isInteger(code) ? code : 0
  await Promise.all([flushWritable(process.stdout), flushWritable(process.stderr)])
  process.exit(exitCode)
}

/** 单源 CLI 参数加引号（默认仅含空白时加双引号；`always: true` 恒包裹并转义内部双引号）。 */
export function quoteCliArg(value, { always = false } = {}) {
  const s = String(value ?? '')
  if (always) return `"${s.replace(/"/g, '\\"')}"`
  return /\s/.test(s) ? `"${s}"` : s
}

/** 单源正整数解析（`allowHash: true` 兼容 `#123` 工单号；`floor: true` 兼容向下取整）。 */
export function parsePositiveInt(val, { allowHash = false, floor = false } = {}) {
  if (val === undefined || val === null || val === '') return null
  const raw = allowHash ? String(val).replace(/^#/, '').trim() : val
  const num = Number(raw)
  if (!Number.isFinite(num) || num < 1) return null
  if (floor) return Math.floor(num)
  return Number.isInteger(num) ? num : null
}

/** 单源逗号列表切分（兼容标量与数组输入，自动去空白与空项）。 */
export function splitCsv(raw) {
  if (!raw) return []
  const list = Array.isArray(raw) ? raw : [raw]
  return list.flatMap((v) => String(v ?? '').split(',')).map((s) => s.trim()).filter(Boolean)
}

/** 单源标准输出：JSON 模式输出格式化 JSON，否则逐行打印文本数组。 */
export function emitOut(opts, payload, lines, { repoRoot = null } = {}) {
  const effRoot = repoRoot || opts?.dir || process.cwd()
  if (opts?.json) process.stdout.write(formatSkillCliJson(payload, effRoot))
  else process.stdout.write(`${rewriteSkillCliCommandsInText((Array.isArray(lines) ? lines : [lines]).join('\n'), effRoot)}\n`)
}

/** 解析非严格态 `dev-govern` 钩子输出并生成 1-2 行紧凑告警，避免静默吞错。 */
export function summarizeGovernHookOutput(res, { stage = '', isRetro = false } = {}) {
  const stdout = String(res?.stdout ?? '').trim()
  const stderr = String(res?.stderr ?? '').trim()
  let parsed = null
  if (stdout) {
    try { parsed = JSON.parse(stdout) } catch {
      const idx = stdout.indexOf('{')
      if (idx >= 0) { try { parsed = JSON.parse(stdout.slice(idx)) } catch { /* ignore */ } }
    }
  }
  const findings = Array.isArray(parsed?.findings) ? parsed.findings : []
  const bySev = { high: 0, medium: 0, low: 0 }
  for (const f of findings) {
    const s = String(f?.severity ?? '').toLowerCase()
    if (s === 'high' || s === 'critical') bySev.high += 1
    else if (s === 'medium') bySev.medium += 1
    else bySev.low += 1
  }
  const findingsCount = findings.length || Number(parsed?.summary?.total ?? parsed?.findingsCount ?? 0) || 0
  const topItems = findings.slice(0, 2).map((f) => String(f?.title || f?.id || '').trim()).filter(Boolean)
  const summary = isRetro
    ? {
        ok: Boolean(res?.ok),
        signalCount: Number(parsed?.signalCount ?? parsed?.totalSignals ?? 0) || 0,
        suggestionCount: Array.isArray(parsed?.suggestions) ? parsed.suggestions.length : (Number(parsed?.suggestionCount ?? 0) || 0),
        ...(stderr && !res?.ok ? { error: stderr.slice(0, 180) } : {}),
      }
    : {
        ok: Boolean(res?.ok),
        findingsCount,
        bySeverity: bySev,
        ...(topItems.length > 0 ? { topItems } : {}),
        ...(stderr && !res?.ok ? { error: stderr.slice(0, 180) } : {}),
      }
  const warningLines = []
  if (!isRetro && (findingsCount > 0 || !res?.ok)) {
    const detail = topItems.length > 0 ? `；首项：${topItems[0].slice(0, 120)}` : (stderr ? `；${stderr.slice(0, 140)}` : '')
    warningLines.push(`[govern/${stage || 'hook'}] 巡检告警：${findingsCount} 项（high=${bySev.high}, medium=${bySev.medium}, low=${bySev.low}）${detail}`)
    if (topItems.length > 1) warningLines.push(`[govern/${stage || 'hook'}] 另含：${topItems[1].slice(0, 140)}`)
  } else if (isRetro && !res?.ok) {
    warningLines.push(`[govern/${stage || 'hook'}] 复盘摘要异常（exit=${res?.code ?? 1}）：${(stderr || stdout || 'unknown').slice(0, 140)}`)
  }
  return { summary, warningLines }
}
