/**
 * runtime-cmd.mjs —— 薄运行时（thin-runtime）与完整镜像（vendored）命令渲染单一真相源。
 *
 * 严格零第三方依赖且保持纯叶子边界（仅导入 `node:fs` 与 `node:path`，保证 `SCC = 0`）：
 *   - 判定目标仓是否为 `thin-runtime`（支持 `.pf-manifest.json`、文件系统探测、子目录向上查找，
 *     以及不含本地 `.agents/skills/` 的 git worktree 经 `.git` gitfile + `commondir` 回溯主仓根）；
 *   - 在 `thin-runtime` 目标仓统一渲染为 `node ".agents/skills/pf-run.mjs" <alias> ...`；
 *   - 提供单出口递归对象/文本重写 `rewriteSkillCliCommandsDeep` / `formatSkillCliJson` / `withThinRuntimeStdioRewrite`；
 *   - 在 `vendored` 仓（含本仓自举）零开销原样透传 `.agents/skills/<skill>/scripts/<script>.mjs`。
 */

import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

export const SKILL_CLI_TARGETS = Object.freeze({
  flow: Object.freeze({ alias: 'flow', rel: 'dev-flow/scripts/flow.mjs', skill: 'dev-flow' }),
  plan: Object.freeze({ alias: 'plan', rel: 'dev-plan/scripts/doc-plan.mjs', skill: 'dev-plan' }),
  edit: Object.freeze({ alias: 'edit', rel: 'dev-edit/scripts/edit-gate.mjs', skill: 'dev-edit' }),
  review: Object.freeze({ alias: 'review', rel: 'dev-review/scripts/review-pack.mjs', skill: 'dev-review' }),
  govern: Object.freeze({ alias: 'govern', rel: 'dev-govern/scripts/govern-audit.mjs', skill: 'dev-govern' }),
  'verify-tools': Object.freeze({ alias: 'verify-tools', rel: 'dev-verify-tools/scripts/verify-tools.mjs', skill: 'dev-verify-tools' }),
  iterate: Object.freeze({ alias: 'iterate', rel: 'dev-iterate/scripts/iterate.mjs', skill: 'dev-iterate' }),
  explore: Object.freeze({ alias: 'explore', rel: 'dev-explore/scripts/repo-map.mjs', skill: 'dev-explore' }),
  locate: Object.freeze({ alias: 'locate', rel: 'dev-explore/scripts/doc-locate.mjs', skill: 'dev-explore' }),
})

const ALIAS_LOOKUP = Object.freeze({
  flow: SKILL_CLI_TARGETS.flow,
  'dev-flow': SKILL_CLI_TARGETS.flow,
  plan: SKILL_CLI_TARGETS.plan,
  'doc-plan': SKILL_CLI_TARGETS.plan,
  'dev-plan': SKILL_CLI_TARGETS.plan,
  edit: SKILL_CLI_TARGETS.edit,
  'edit-gate': SKILL_CLI_TARGETS.edit,
  'dev-edit': SKILL_CLI_TARGETS.edit,
  review: SKILL_CLI_TARGETS.review,
  'review-pack': SKILL_CLI_TARGETS.review,
  'dev-review': SKILL_CLI_TARGETS.review,
  govern: SKILL_CLI_TARGETS.govern,
  'govern-audit': SKILL_CLI_TARGETS.govern,
  'dev-govern': SKILL_CLI_TARGETS.govern,
  'verify-tools': SKILL_CLI_TARGETS['verify-tools'],
  'dev-verify-tools': SKILL_CLI_TARGETS['verify-tools'],
  iterate: SKILL_CLI_TARGETS.iterate,
  'dev-iterate': SKILL_CLI_TARGETS.iterate,
  explore: SKILL_CLI_TARGETS.explore,
  'repo-map': SKILL_CLI_TARGETS.explore,
  locate: SKILL_CLI_TARGETS.locate,
  'doc-locate': SKILL_CLI_TARGETS.locate,
})

const REL_LOOKUP = new Map(Object.values(SKILL_CLI_TARGETS).map((t) => [t.rel, t]))
const VENDORED_CMD_RE = /\bnode\s+(?:\\"\.agents\/skills\/(dev-[a-z0-9-]+\/scripts\/[a-z0-9-]+\.mjs)\\"|"\.agents\/skills\/(dev-[a-z0-9-]+\/scripts\/[a-z0-9-]+\.mjs)"|'\.agents\/skills\/(dev-[a-z0-9-]+\/scripts\/[a-z0-9-]+\.mjs)'|\.agents\/skills\/(dev-[a-z0-9-]+\/scripts\/[a-z0-9-]+\.mjs))/g
const DEFAULT_DEEP_SKIP_KEYS = Object.freeze(new Set(['diffText']))
const STDIO_REWRITE_ACTIVE = Symbol.for('project-forge.thin-runtime-stdio-rewrite')

/** 解析技能别名或相对脚本路径到权威目标定义（对齐 `pf-run.mjs` `VENDORED_SCRIPT_ROUTES`）。 */
export function resolveSkillCliTarget(aliasOrRel) {
  const key = String(aliasOrRel ?? '').trim().replace(/^\.agents\/skills\//, '')
  if (!key) return null
  return ALIAS_LOOKUP[key] ?? REL_LOOKUP.get(key) ?? null
}

function resolveMainRootFromGitFile(repoDir) {
  const dotGit = join(repoDir, '.git')
  let st
  try { st = statSync(dotGit) } catch { return null }
  if (!st.isFile()) return null
  let raw
  try { raw = readFileSync(dotGit, 'utf8') } catch { return null }
  const m = /^gitdir:\s*(.+)$/m.exec(raw.replace(/\r\n/g, '\n'))
  if (!m) return null
  const rawGitDir = m[1].trim()
  if (!rawGitDir) return null
  const gitDir = isAbsolute(rawGitDir) ? resolve(rawGitDir) : resolve(repoDir, rawGitDir)
  const commonFile = join(gitDir, 'commondir')
  if (existsSync(commonFile)) {
    try {
      const commonRel = readFileSync(commonFile, 'utf8').trim()
      if (commonRel) {
        const commonDir = isAbsolute(commonRel) ? resolve(commonRel) : resolve(gitDir, commonRel)
        return dirname(commonDir)
      }
    } catch { /* fall through */ }
  }
  const parentDir = dirname(gitDir)
  if (parentDir.endsWith('/worktrees') || parentDir.endsWith('\\worktrees')) {
    return dirname(dirname(parentDir))
  }
  return null
}

function resolveSkillsDirFrom(startDir) {
  let cur = resolve(String(startDir))
  for (let i = 0; i < 12; i += 1) {
    const candidate = join(cur, '.agents', 'skills')
    if (existsSync(candidate)) return candidate
    if (existsSync(join(cur, '.git'))) {
      const mainRoot = resolveMainRootFromGitFile(cur)
      if (mainRoot) {
        const mainSkills = join(mainRoot, '.agents', 'skills')
        if (existsSync(mainSkills)) return mainSkills
      }
      return candidate
    }
    const parent = dirname(cur)
    if (parent === cur) break
    cur = parent
  }
  return join(resolve(String(startDir)), '.agents', 'skills')
}

/**
 * 判定目标仓是否为 `thin-runtime`（无本地 vendored 子脚本目录，须经 `.agents/skills/pf-run.mjs` 路由）。
 */
export function isThinRuntimeRepo(repoRoot) {
  if (!repoRoot) return false
  let skillsDir
  try { skillsDir = resolveSkillsDirFrom(repoRoot) } catch { return false }
  const manifestPath = join(skillsDir, '.pf-manifest.json')
  if (existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(readFileSync(manifestPath, 'utf8'))
      if (parsed?.mode === 'thin-runtime') return true
      if (parsed?.mode === 'vendored') return false
    } catch { /* fall through to filesystem check */ }
  }
  return existsSync(join(skillsDir, 'pf-run.mjs'))
    && !existsSync(join(skillsDir, 'dev-flow', 'scripts', 'flow.mjs'))
}

/**
 * 单源渲染技能 CLI 命令：
 * - `thin-runtime` 目标仓输出 `node ".agents/skills/pf-run.mjs" <alias>[ args]`；
 * - `vendored` 目标仓与本仓自举保持原 `node ".agents/skills/<skill>/scripts/<script>.mjs"[ args]`。
 */
export function formatSkillCliCommand(repoRoot, alias, args = '', { quoteScript = true } = {}) {
  const target = resolveSkillCliTarget(alias)
  if (!target) {
    throw new Error(`formatSkillCliCommand: 未知技能路由别名「${alias}」`)
  }
  const tail = String(args ?? '').trim()
  if (isThinRuntimeRepo(repoRoot)) {
    return `node ".agents/skills/pf-run.mjs" ${target.alias}${tail ? ` ${tail}` : ''}`
  }
  const scriptToken = quoteScript ? `".agents/skills/${target.rel}"` : `.agents/skills/${target.rel}`
  return `node ${scriptToken}${tail ? ` ${tail}` : ''}`
}

/** 将文本中指向 vendored 子脚本的命令行在 `thin-runtime` 仓重写为 `pf-run.mjs <alias>`（`vendored` 仓原样透传）。 */
export function rewriteSkillCliCommandsInText(text, repoRoot, { knownThin = null } = {}) {
  const raw = String(text ?? '')
  if (!raw || !raw.includes('.agents/skills/')) return raw
  const thin = knownThin === null ? isThinRuntimeRepo(repoRoot) : Boolean(knownThin)
  if (!thin) return raw
  return raw.replace(VENDORED_CMD_RE, (full, escQ, q1, q2, bare) => {
    const rel = escQ || q1 || q2 || bare
    const target = REL_LOOKUP.get(rel)
    if (!target) return full
    return escQ
      ? `node \\".agents/skills/pf-run.mjs\\" ${target.alias}`
      : `node ".agents/skills/pf-run.mjs" ${target.alias}`
  })
}

/**
 * 单出口递归对象/字符串重写器：
 * - `vendored` 仓零开销原样返回同一对象引用；
 * - `thin-runtime` 仓递归重写所有字符串字段中的 vendored 命令行（默认跳过 `diffText` 原始代码差异正文）。
 */
export function rewriteSkillCliCommandsDeep(value, repoRoot, { skipKeys = DEFAULT_DEEP_SKIP_KEYS } = {}) {
  if (value === null || value === undefined) return value
  if (!isThinRuntimeRepo(repoRoot)) return value
  const skip = skipKeys instanceof Set ? skipKeys : new Set(skipKeys ?? [])
  const seen = new WeakMap()
  const walk = (node) => {
    if (typeof node === 'string') return rewriteSkillCliCommandsInText(node, repoRoot, { knownThin: true })
    if (!node || typeof node !== 'object') return node
    if (seen.has(node)) return seen.get(node)
    if (Array.isArray(node)) {
      let changed = false
      const out = new Array(node.length)
      seen.set(node, out)
      for (let i = 0; i < node.length; i += 1) {
        const next = walk(node[i])
        out[i] = next
        if (next !== node[i]) changed = true
      }
      return changed ? out : node
    }
    const proto = Object.getPrototypeOf(node)
    if (proto !== Object.prototype && proto !== null) return node
    let changed = false
    const out = {}
    seen.set(node, out)
    for (const key of Object.keys(node)) {
      const cur = node[key]
      const next = skip.has(key) ? cur : walk(cur)
      out[key] = next
      if (next !== cur) changed = true
    }
    return changed ? out : node
  }
  return walk(value)
}

/** 单源格式化 JSON 文本输出（`thin-runtime` 自动深度重写，`vendored` 零开销直出）。 */
export function formatSkillCliJson(value, repoRoot, { space = 2, skipKeys = DEFAULT_DEEP_SKIP_KEYS } = {}) {
  return `${JSON.stringify(rewriteSkillCliCommandsDeep(value, repoRoot, { skipKeys }), null, space)}\n`
}

/**
 * 作用域内单出口 stdio 重写包装器（仅在 `thin-runtime` 生效，`vendored` 零开销直通）：
 * 拦截子命令树内任何直写 `stdout`/`stderr` 的 vendored 路径命令行并恢复原流句柄。
 */
export async function withThinRuntimeStdioRewrite(repoRoot, fn) {
  if (!isThinRuntimeRepo(repoRoot) || process.stdout.write?.[STDIO_REWRITE_ACTIVE]) return await fn()
  const rawOut = process.stdout.write
  const rawErr = process.stderr.write
  const hadOwnOut = Object.prototype.hasOwnProperty.call(process.stdout, 'write')
  const hadOwnErr = Object.prototype.hasOwnProperty.call(process.stderr, 'write')
  const origOut = rawOut.bind(process.stdout)
  const origErr = rawErr.bind(process.stderr)
  const wrap = (orig) => function rewrittenWrite(chunk, encoding, cb) {
    if (typeof chunk === 'string' && chunk.includes('.agents/skills/')) {
      return orig(rewriteSkillCliCommandsInText(chunk, repoRoot, { knownThin: true }), encoding, cb)
    }
    return orig(chunk, encoding, cb)
  }
  const nextOut = wrap(origOut)
  const nextErr = wrap(origErr)
  nextOut[STDIO_REWRITE_ACTIVE] = true
  nextErr[STDIO_REWRITE_ACTIVE] = true
  process.stdout.write = nextOut
  process.stderr.write = nextErr
  try {
    return await fn()
  } finally {
    if (hadOwnOut) process.stdout.write = rawOut
    else delete process.stdout.write
    if (hadOwnErr) process.stderr.write = rawErr
    else delete process.stderr.write
  }
}
