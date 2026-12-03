/**
 * command-spec.mjs —— 单源声明式 CLI 命令规格（CommandSpec）。
 *
 * 一次声明子命令、布尔/值/重复参数、别名、预设与帮助文本，同时派生：
 *   1. `toParseStandardCliSchema(spec)` -> 供 `parseStandardCli` 消费的解析规格；
 *   2. `renderCommandHelp(spec)` -> 供 `--help` 输出的标准帮助文本；
 *   3. `extractCommandSpecMetadata(spec)` -> 供门禁与自检读取的结构化元数据。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块）。
 */

import { resolve } from 'node:path'

import { uniqStrings } from './git-core.mjs'
import { rewriteSkillCliCommandsInText } from './runtime-cmd.mjs'

/**
 * 定义并冻结单源 CLI 命令规格。
 *
 * @param {object} raw
 * @returns {Readonly<object>}
 */
export function defineCommandSpec(raw = {}) {
  const toolKey = String(raw.toolKey ?? '').trim()
  if (!toolKey) throw new Error('defineCommandSpec: 缺少 toolKey')
  const subcommands = raw.subcommands ? uniqStrings(raw.subcommands) : null
  const booleanFlags = uniqStrings(raw.booleanFlags)
  const valueFlags = uniqStrings(raw.valueFlags)
  const multiFlags = uniqStrings(raw.multiFlags)
  const aliases = raw.aliases && typeof raw.aliases === 'object' ? Object.freeze({ ...raw.aliases }) : Object.freeze({})
  const flagPresets = raw.flagPresets && typeof raw.flagPresets === 'object' ? Object.freeze({ ...raw.flagPresets }) : Object.freeze({})
  const joinFlags = raw.joinFlags && typeof raw.joinFlags === 'object' ? Object.freeze({ ...raw.joinFlags }) : Object.freeze({})
  const helpLines = Array.isArray(raw.helpLines) ? Object.freeze(raw.helpLines.map((l) => String(l ?? ''))) : Object.freeze([])

  return Object.freeze({
    toolKey,
    scriptRel: String(raw.scriptRel ?? '').trim(),
    subcommands: subcommands ? Object.freeze(subcommands) : null,
    allowPositionalWithoutSubcommand: Boolean(raw.allowPositionalWithoutSubcommand),
    positionalDir: raw.positionalDir ?? null,
    strict: raw.strict !== false,
    booleanFlags: Object.freeze(booleanFlags),
    valueFlags: Object.freeze(valueFlags),
    multiFlags: Object.freeze(multiFlags),
    aliases,
    flagPresets,
    joinFlags,
    usageHint: String(raw.usageHint ?? `${toolKey}`).trim(),
    helpLines,
  })
}

/** 从单源 CommandSpec 派生 `parseStandardCli(argv, schema)` 消费的解析对象。 */
export function toParseStandardCliSchema(spec) {
  if (!spec || typeof spec !== 'object') throw new Error('toParseStandardCliSchema: 无效 CommandSpec')
  return {
    ...(spec.subcommands ? { subcommands: [...spec.subcommands] } : {}),
    ...(spec.allowPositionalWithoutSubcommand ? { allowPositionalWithoutSubcommand: true } : {}),
    ...(spec.positionalDir ? { positionalDir: spec.positionalDir } : {}),
    strict: spec.strict !== false,
    booleanFlags: [...(spec.booleanFlags ?? [])],
    valueFlags: [...(spec.valueFlags ?? [])],
    multiFlags: [...(spec.multiFlags ?? [])],
    aliases: { ...(spec.aliases ?? {}) },
    flagPresets: { ...(spec.flagPresets ?? {}) },
    joinFlags: { ...(spec.joinFlags ?? {}) },
    usageHint: spec.usageHint,
  }
}

function resolveHelpRepoRoot(argv = process.argv.slice(2)) {
  for (let i = 0; i < argv.length; i += 1) {
    const a = String(argv[i] ?? '')
    if (a === '--') break
    if ((a === '--dir' || a === '--repo') && i + 1 < argv.length) return resolve(String(argv[i + 1]))
    if (a.startsWith('--dir=')) return resolve(a.slice('--dir='.length))
    if (a.startsWith('--repo=')) return resolve(a.slice('--repo='.length))
  }
  return process.cwd()
}

/** 从单源 CommandSpec 派生 `--help` 标准帮助正文（在 `thin-runtime` 目标仓自动重写为 `pf-run.mjs <alias>`）。 */
export function renderCommandHelp(spec, repoRoot = resolveHelpRepoRoot()) {
  if (!spec || typeof spec !== 'object') return ''
  const lines = Array.isArray(spec.helpLines) ? spec.helpLines : []
  const raw = lines.length === 0 ? `用法：${spec.usageHint ?? spec.toolKey}\n` : `${lines.join('\n')}\n`
  return rewriteSkillCliCommandsInText(raw, repoRoot)
}

/** 从单源 CommandSpec 派生 `--input-file` / `--input -` 允许注入的参数键白名单。 */
export function allowedKeysOfCommandSpec(spec) {
  return uniqStrings([
    'help', 'json', 'dir', 'repo', 'out',
    ...(spec?.booleanFlags ?? []),
    ...(spec?.valueFlags ?? []),
    ...(spec?.multiFlags ?? []),
    ...Object.keys(spec?.aliases ?? {}),
    ...Object.keys(spec?.flagPresets ?? {}),
  ])
}

/** 从单源 CommandSpec 抽取注册参数与声明参数元数据，供对拍检查复用。 */
export function extractCommandSpecMetadata(spec) {
  const registeredFlags = [...new Set([
    ...(spec?.booleanFlags ?? []),
    ...(spec?.valueFlags ?? []),
    ...(spec?.multiFlags ?? []),
  ])].sort()
  const declared = new Set()
  for (const rawLine of spec?.helpLines ?? []) {
    const content = String(rawLine ?? '').trim()
    const head = /^--([a-z0-9][\w-]*)/i.exec(content)
    if (head) declared.add(head[1])
    for (const grp of content.matchAll(/\[([^\]\n]*)\]/g)) {
      for (const flag of grp[1].matchAll(/--([a-z0-9][\w-]*)/gi)) declared.add(flag[1])
    }
  }
  return {
    toolKey: spec?.toolKey ?? null,
    subcommands: spec?.subcommands ? [...spec.subcommands] : [],
    registeredFlags,
    declaredFlags: [...declared].sort(),
    aliases: { ...(spec?.aliases ?? {}) },
    flagPresets: Object.keys(spec?.flagPresets ?? {}),
    usageHint: spec?.usageHint ?? '',
  }
}
