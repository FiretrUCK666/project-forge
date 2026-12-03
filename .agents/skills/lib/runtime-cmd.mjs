/**
 * runtime-cmd.mjs —— 薄运行时（thin-runtime）与完整镜像（vendored）命令渲染单一真相源。
 *
 * 严格零第三方依赖且保持纯叶子边界（仅导入 `node:fs` 与 `node:path`，保证 `SCC = 0`）：
 *   - 判定目标仓是否为 `thin-runtime`（`.pf-manifest.json` `mode === 'thin-runtime'`，
 *     或存在 `.agents/skills/pf-run.mjs` 且不存在 `.agents/skills/dev-flow/scripts/flow.mjs`）；
 *   - 在 `thin-runtime` 目标仓统一渲染为 `node ".agents/skills/pf-run.mjs" <alias> ...`；
 *   - 在 `vendored` 仓（含本仓自举）原样保留 `node ".agents/skills/<skill>/scripts/<script>.mjs" ...`。
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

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
const VENDORED_CMD_RE = /\bnode\s+(?:"\.agents\/skills\/(dev-[a-z0-9-]+\/scripts\/[a-z0-9-]+\.mjs)"|'\.agents\/skills\/(dev-[a-z0-9-]+\/scripts\/[a-z0-9-]+\.mjs)'|\.agents\/skills\/(dev-[a-z0-9-]+\/scripts\/[a-z0-9-]+\.mjs))/g

/** 解析技能别名或相对脚本路径到权威目标定义（对齐 `pf-run.mjs` `VENDORED_SCRIPT_ROUTES`）。 */
export function resolveSkillCliTarget(aliasOrRel) {
  const key = String(aliasOrRel ?? '').trim().replace(/^\.agents\/skills\//, '')
  if (!key) return null
  return ALIAS_LOOKUP[key] ?? REL_LOOKUP.get(key) ?? null
}

function resolveSkillsDirFrom(startDir) {
  let cur = resolve(String(startDir))
  for (let i = 0; i < 12; i += 1) {
    const candidate = join(cur, '.agents', 'skills')
    if (existsSync(candidate) || existsSync(join(cur, '.git'))) return candidate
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
export function rewriteSkillCliCommandsInText(text, repoRoot) {
  const raw = String(text ?? '')
  if (!raw || !raw.includes('.agents/skills/') || !isThinRuntimeRepo(repoRoot)) return raw
  return raw.replace(VENDORED_CMD_RE, (full, q1, q2, bare) => {
    const rel = q1 || q2 || bare
    const target = REL_LOOKUP.get(rel)
    return target ? `node ".agents/skills/pf-run.mjs" ${target.alias}` : full
  })
}
