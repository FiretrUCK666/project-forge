#!/usr/bin/env node
/**
 * preflight-command-spec.mjs —— 单源 CommandSpec 12+1 入口全检、SUBCOMMAND_META 对拍与 SKILL.md/printNextStep 幽灵参数守卫。
 *
 * 替代旧事后警察 `cli-parity.mjs` 与 `subcommand-parity.mjs`：直接校验单源 `defineCommandSpec`、
 * `SUBCOMMAND_META` 覆盖度与全部 `kit/skills/dev-<name>/SKILL.md` / `printNextStep` 命令行零漂移。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { isMainModule } from '../../kit/skills/lib/git-core.mjs'
import { SUBCOMMAND_META, subcommandNamesFor } from '../../kit/skills/lib/subcommand-meta.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const DEFAULT_ROOT = resolve(HERE, '..', '..')

export const GLOBAL_FLAGS = Object.freeze(['help', 'json', 'dir', 'repo', 'out'])
export const GLOBAL_FLAG_SOURCE = 'kit/skills/lib/cli.mjs'

export const ENTRY_SPECS = Object.freeze([
  { label: '流程入口', file: 'kit/skills/dev-flow/scripts/flow.mjs', scope: 'kit/skills/dev-flow/scripts' },
  { label: '规划入口', file: 'kit/skills/dev-plan/scripts/doc-plan.mjs', scope: 'kit/skills/dev-plan/scripts' },
  { label: '治理入口', file: 'kit/skills/dev-govern/scripts/govern-audit.mjs', scope: 'kit/skills/dev-govern/scripts' },
  { label: '审查入口', file: 'kit/skills/dev-review/scripts/review-pack.mjs', scope: 'kit/skills/dev-review/scripts' },
  { label: '改码入口', file: 'kit/skills/dev-edit/scripts/edit-gate.mjs', scope: 'kit/skills/dev-edit/scripts' },
  { label: '定位入口', file: 'kit/skills/dev-explore/scripts/doc-locate.mjs', scope: 'kit/skills/dev-explore/scripts' },
  { label: '地图入口', file: 'kit/skills/dev-explore/scripts/repo-map.mjs', scope: 'kit/skills/dev-explore/scripts' },
  { label: '分诊入口', file: 'kit/skills/dev-flow/scripts/flow-intake.mjs', scope: 'kit/skills/dev-flow/scripts' },
  { label: '依赖入口', file: 'kit/skills/lib/worktree-deps.mjs', scope: 'kit/skills/lib' },
  { label: '复盘入口', file: 'kit/skills/dev-govern/scripts/govern-retro.mjs', scope: 'kit/skills/dev-govern/scripts' },
  { label: '迭代入口', file: 'kit/skills/dev-iterate/scripts/iterate.mjs', scope: 'kit/skills/dev-iterate/scripts' },
  { label: '工具入口', file: 'kit/skills/dev-verify-tools/scripts/verify-tools.mjs', scope: 'kit/skills/dev-verify-tools/scripts' },
])

export const DARK_BASELINE = Object.freeze({
  流程入口: Object.freeze(['action', 'branch', 'comment', 'due-on', 'fork-url', 'human-approved-exec', 'issues', 'pr-ref', 'run-govern-hook', 'strict-lifecycle']),
  规划入口: Object.freeze(['approve', 'decision', 'finding', 'force', 'human-approved', 'implemented', 'kind', 'reason', 'slug', 'type']),
  治理入口: Object.freeze(['apply-patches', 'audit-only', 'escalate', 'issues', 'message', 'note', 'plan-only', 'reconcile', 'rule', 'title']),
  审查入口: Object.freeze(['agent', 'criteria-status', 'external-pr', 'issue', 'review-token', 'reviewer-id', 'verdict']),
  改码入口: Object.freeze([]),
  定位入口: Object.freeze([]),
  地图入口: Object.freeze([]),
  分诊入口: Object.freeze([]),
  依赖入口: Object.freeze([]),
  复盘入口: Object.freeze([]),
  迭代入口: Object.freeze([]),
  工具入口: Object.freeze([]),
})

export const HAND_ROLLED_SPECS = Object.freeze([
  { label: '交棒入口', file: 'scripts/handoff.mjs', registered: ['help', 'scan', 'verify', 'strict-clean', 'json'], declared: ['help', 'scan', 'verify', 'strict-clean', 'json'] },
])

function readTextSafe(abs) {
  try { return readFileSync(abs, 'utf8') } catch { return null }
}

function matchBracket(text, open) {
  const pairs = { '[': ']', '{': '}', '(': ')' }
  const o = text[open]
  const c = pairs[o]
  if (!c) return -1
  let depth = 0
  let quote = null
  for (let i = open; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      if (ch === '\\') i += 1
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '\'' || ch === '"' || ch === '`') { quote = ch; continue }
    if (ch === o) depth += 1
    else if (ch === c) {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

function stringItemsOfArray(arrayText) {
  const inner = arrayText.slice(1, -1)
  const out = []
  let quote = null
  let buf = ''
  let depth = 0
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]
    if (quote) {
      if (ch === '\\') { buf += inner[i + 1] ?? ''; i += 1; continue }
      if (ch === quote) { quote = null; if (depth === 0 && buf) out.push(buf); buf = ''; continue }
      buf += ch
      continue
    }
    if (ch === '\'' || ch === '"' || ch === '`') { quote = ch; buf = ''; continue }
    if ('[{(]'.includes(ch)) depth += 1
    else if (']})'.includes(ch)) depth -= 1
  }
  return out
}

function arrayField(schemaText, key) {
  const m = new RegExp(`\\b${key}\\s*:\\s*\\[`).exec(schemaText)
  if (!m) return []
  const open = m.index + m[0].length - 1
  const close = matchBracket(schemaText, open)
  return close < 0 ? [] : stringItemsOfArray(schemaText.slice(open, close + 1))
}

export function extractRegistered(text) {
  const m = /\bdefineCommandSpec\(\s*\{/.exec(text) ?? /\bparseStandardCli\(\s*\w+\s*,\s*\{/.exec(text)
  if (!m) return { found: false, flags: [], aliases: {}, flagPresets: [] }
  const open = m.index + m[0].length - 1
  const close = matchBracket(text, open)
  if (close < 0) return { found: false, flags: [], aliases: {}, flagPresets: [] }
  const schemaText = text.slice(open, close + 1)
  const flags = [...new Set([
    ...arrayField(schemaText, 'booleanFlags'),
    ...arrayField(schemaText, 'valueFlags'),
    ...arrayField(schemaText, 'multiFlags'),
  ])]
  const aliases = {}
  const aliasM = /\baliases\s*:\s*\{/.exec(schemaText)
  if (aliasM) {
    const aOpen = aliasM.index + aliasM[0].length - 1
    const aClose = matchBracket(schemaText, aOpen)
    if (aClose > 0) {
      for (const p of schemaText.slice(aOpen + 1, aClose).matchAll(/(['"]?)([\w-]+)\1\s*:\s*(['"])([\w-]+)\3/g)) {
        aliases[p[2]] = p[4]
      }
    }
  }
  const flagPresets = []
  const presetM = /\bflagPresets\s*:\s*\{/.exec(schemaText)
  if (presetM) {
    const pOpen = presetM.index + presetM[0].length - 1
    const pClose = matchBracket(schemaText, pOpen)
    if (pClose > 0) {
      for (const p of schemaText.slice(pOpen + 1, pClose).matchAll(/(['"]?)([\w-]+)\1\s*:\s*\{/g)) {
        flagPresets.push(p[2])
      }
    }
  }
  return { found: true, flags: flags.sort(), aliases, flagPresets }
}

function extractHelpBody(text) {
  let body = null
  const fnM = /\bfunction\s+printHelp\(\s*\)\s*\{/.exec(text)
  if (fnM) {
    const open = fnM.index + fnM[0].length - 1
    const close = matchBracket(text, open)
    if (close >= 0) body = text.slice(open + 1, close)
  }
  if ((body && /\brenderCommandHelp\s*\(/.test(body)) || body === null) {
    const hm = /\bhelpLines\s*:\s*\[/.exec(text)
    if (hm) {
      const hOpen = hm.index + hm[0].length - 1
      const hClose = matchBracket(text, hOpen)
      if (hClose >= 0) body = text.slice(hOpen + 1, hClose)
    }
  }
  return body
}

export function extractDeclared(text) {
  const body = extractHelpBody(text)
  if (body === null) return { found: false, flags: [] }
  const flags = new Set()
  for (const rawLine of body.split('\n')) {
    const line = rawLine.trim()
    if (!line) continue
    const content = line.replace(/^['"`]\s*/, '').replace(/['"`]\s*,?\s*$/, '')
    const head = /^--([a-z0-9][\w-]*)/i.exec(content)
    if (head) flags.add(head[1])
    for (const grp of content.matchAll(/\[([^\]\n]*)\]/g)) {
      for (const flag of grp[1].matchAll(/--([a-z0-9][\w-]*)/gi)) flags.add(flag[1])
    }
  }
  return { found: true, flags: [...flags].sort() }
}

export function camelOf(flag) {
  return String(flag).replace(/-([a-z0-9])/gi, (_all, ch) => ch.toUpperCase())
}

function extractFileFlagFacts(text) {
  const constants = new Map()
  for (const m of text.matchAll(/\b(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*=\s*(['"`])([^'"`]+)\2/g)) {
    if (!constants.has(m[1])) constants.set(m[1], m[3])
  }
  const directReads = new Set()
  const bracketIdents = new Set()
  if (text.includes('opts')) {
    for (const m of text.matchAll(/\bopts\s*\??\s*\.\s*([A-Za-z_$][\w$]*)/g)) directReads.add(m[1])
    for (const m of text.matchAll(/\bopts\s*\??\s*\.?\s*\[\s*(['"])([^'"]+)\1\s*\]/g)) directReads.add(m[2])
    for (const m of text.matchAll(/\bopts\s*\??\s*\.?\s*\[\s*([A-Za-z_$][\w$]*)\s*\]/g)) {
      if (m[1] !== 'undefined') bracketIdents.add(m[1])
    }
    for (const m of text.matchAll(/\bfor\s*\(\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s+of\s*\[([^\]]*)\]/g)) {
      if (!new RegExp(`\\bopts\\s*\\??\\s*\\.?\\s*\\[\\s*${m[1]}\\s*\\]`).test(text)) continue
      for (const lit of m[2].matchAll(/(['"])([^'"]+)\1/g)) directReads.add(lit[2])
    }
  }
  return { constants, directReads, bracketIdents }
}

function mergeFlagFacts(factsList, constantFactsList = factsList) {
  const constants = new Map()
  for (const f of constantFactsList) {
    for (const [k, v] of f.constants) if (!constants.has(k)) constants.set(k, v)
  }
  const read = new Set()
  for (const f of factsList) {
    for (const r of f.directReads) read.add(r)
    for (const id of f.bracketIdents) if (constants.has(id)) read.add(constants.get(id))
  }
  return read
}

export function collectReadFlags(files, constantSources = files) {
  const fileFacts = files.map((s) => s._flagFacts ?? extractFileFlagFacts(s.text))
  const constFacts = constantSources === files ? fileFacts : constantSources.map((s) => s._flagFacts ?? extractFileFlagFacts(s.text))
  return mergeFlagFacts(fileFacts, constFacts)
}

export function hasReadPoint(flag, readSet, aliases) {
  const candidates = new Set([flag, camelOf(flag)])
  const target = aliases?.[flag]
  if (target) { candidates.add(target); candidates.add(camelOf(target)) }
  for (const c of candidates) if (readSet.has(c)) return true
  return false
}

export function auditEntry(spec, { ROOT, walk, readText = null, _libCache = null }) {
  const readFn = typeof readText === 'function' ? (p) => { try { return readText(p) } catch { return null } } : readTextSafe
  const entryText = readFn(join(ROOT, spec.file))
  if (entryText === null) return { ok: false, label: spec.label, error: `读不到入口脚本：${spec.file}` }
  const registered = extractRegistered(entryText)
  if (!registered.found) return { ok: false, label: spec.label, error: `${spec.file} 缺少 CommandSpec / parseStandardCli schema` }
  const declared = extractDeclared(entryText)
  if (!declared.found) return { ok: false, label: spec.label, error: `${spec.file} 缺少 printHelp / helpLines 声明` }

  const loadFacts = (dir) => walk(dir, (f) => f.endsWith('.mjs'))
    .map((abs) => {
      if (_libCache?.byAbs?.has(abs)) return _libCache.byAbs.get(abs)
      const text = readFn(abs)
      if (text === null) return null
      const facts = extractFileFlagFacts(text)
      if (_libCache?.byAbs) _libCache.byAbs.set(abs, facts)
      return facts
    })
    .filter(Boolean)
  const libFacts = _libCache?.libFacts ?? loadFacts(join(ROOT, 'kit', 'skills', 'lib'))
  const factsList = spec.scope === 'kit/skills/lib' ? libFacts : [...loadFacts(join(ROOT, spec.scope)), ...libFacts]
  const readSet = mergeFlagFacts(factsList)
  const regSet = new Set(registered.flags)
  const declSet = new Set(declared.flags)
  const globalSet = new Set(GLOBAL_FLAGS)
  return {
    ok: true,
    label: spec.label,
    file: spec.file,
    registered: registered.flags.length,
    declared: declared.flags.length,
    dark: registered.flags.filter((f) => !declSet.has(f)),
    undeclaredInCode: declared.flags.filter((f) => !regSet.has(f) && !globalSet.has(f)),
    dead: registered.flags.filter((f) => !hasReadPoint(f, readSet, registered.aliases)),
  }
}

export function auditHandRolled(spec, { ROOT } = {}) {
  const regSet = new Set(spec.registered)
  const declSet = new Set(spec.declared)
  const branches = []
  if (ROOT) {
    const text = readTextSafe(join(ROOT, spec.file)) ?? ''
    const cs = extractRegistered(text)
    if (cs.found) branches.push(...cs.flags)
    for (const m of text.matchAll(/\barg\s*===\s*'(--[\w-]+)'/g)) branches.push(m[1].slice(2))
    for (const m of text.matchAll(/\barg\s*===\s*'-h'/g)) branches.push('help')
  }
  const unlisted = [...new Set(branches.filter((b) => !regSet.has(b)))]
  return {
    ok: true,
    label: spec.label,
    file: spec.file,
    registered: spec.registered.length,
    declared: spec.declared.length,
    dark: spec.registered.filter((f) => !declSet.has(f)),
    undeclaredInCode: spec.declared.filter((f) => !regSet.has(f)),
    dead: [],
    unlistedBranches: unlisted,
    branchesFound: new Set(branches).size,
  }
}

export function auditGlobalWhitelist({ ROOT }) {
  const text = readTextSafe(join(ROOT, GLOBAL_FLAG_SOURCE))
  if (text === null) return { ok: false, error: `读不到全局参数登记点：${GLOBAL_FLAG_SOURCE}` }
  const callCount = (text.match(/toSet\(\[/g) ?? []).length
  const problems = []
  if (callCount !== 2) problems.push(`${GLOBAL_FLAG_SOURCE} 里 toSet([...]) 出现 ${callCount} 处（应为 2 处）`)
  if (!/toSet\(\['help',\s*'json'/.test(text)) problems.push(`${GLOBAL_FLAG_SOURCE} 缺布尔全局参数登记`)
  if (!/toSet\(\['dir',\s*'repo'/.test(text)) problems.push(`${GLOBAL_FLAG_SOURCE} 缺取值全局参数登记`)
  return { ok: problems.length === 0, error: problems.join('；') || null }
}

export function evaluateParity(audits, baseline = DARK_BASELINE) {
  const failures = []
  const notes = []
  for (const a of audits) {
    if (!a.ok) { failures.push(a.error ?? `${a.label} 对拍失败`); continue }
    if (a.undeclaredInCode.length > 0) failures.push(`${a.label}帮助里声明了未注册参数：${a.undeclaredInCode.join(', ')}`)
    if (a.dead.length > 0) failures.push(`${a.label}存在无读取点的死参数：${a.dead.join(', ')}`)
    const known = new Set(baseline[a.label] ?? [])
    const fresh = a.dark.filter((f) => !known.has(f))
    if (fresh.length > 0) failures.push(`${a.label}新增暗参数：${fresh.join(', ')}`)
    if (Array.isArray(a.unlistedBranches) && a.unlistedBranches.length > 0) {
      failures.push(`${a.label}解析分支存在未登记参数：${a.unlistedBranches.join(', ')}`)
    }
    notes.push(`${a.label} ${a.registered}/${a.declared}，暗参数 ${a.dark.length} 个在册`)
  }
  return { failures, notes }
}

function setDiff(expected, actual) {
  const expSet = new Set(expected)
  const actSet = new Set(actual)
  return { missing: expected.filter((x) => !actSet.has(x)), extra: actual.filter((x) => !expSet.has(x)) }
}

export function evaluateSkillSubcommandCoverage(ROOT = DEFAULT_ROOT) {
  const failures = []
  let covered = 0
  let total = 0
  for (const [toolKey, meta] of Object.entries(SUBCOMMAND_META)) {
    const skillRel = meta.file.replace(/\/scripts\/[^/]+$/, '/SKILL.md')
    const abs = join(ROOT, skillRel)
    const expected = subcommandNamesFor(toolKey)
    total += expected.length
    if (!existsSync(abs)) { failures.push(`${toolKey}（${skillRel}）：缺少对应 SKILL.md`); continue }
    const text = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n')
    const missing = []
    for (const cmd of expected) {
      const re = new RegExp(`(?<![a-z0-9-])${cmd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9-])`)
      if (re.test(text)) covered += 1
      else missing.push(cmd)
    }
    if (missing.length > 0) failures.push(`${toolKey}（${skillRel}）缺少已注册子命令：missing=[${missing.join(',')}]`)
  }
  return { ok: failures.length === 0, failures, covered, total, note: `skill-md(${covered}/${total})` }
}

export function evaluateSubcommandParity(ROOT = DEFAULT_ROOT) {
  const failures = []
  const notes = []
  for (const [toolKey, meta] of Object.entries(SUBCOMMAND_META)) {
    const abs = join(ROOT, meta.file)
    if (!existsSync(abs)) { failures.push(`${toolKey}：缺少入口文件 ${meta.file}`); continue }
    const text = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n')
    const expected = subcommandNamesFor(toolKey)
    if (!text.includes('subcommand-meta.mjs') || !new RegExp(`subcommandNamesFor\\(\\s*['"]${toolKey}['"]\\s*\\)`).test(text)) {
      failures.push(`${toolKey}（${meta.file}）：必须导入并调用 subcommandNamesFor('${toolKey}')`)
    }
    const body = extractHelpBody(text)
    if (body === null) {
      failures.push(`${toolKey}（${meta.file}）：缺少 printHelp / helpLines`)
    } else {
      const cmds = new Set()
      const expSet = new Set(expected)
      for (const line of body.split('\n')) {
        if (/用法|usage/i.test(line)) {
          for (const grp of line.matchAll(/[[<]([a-z0-9-]+(?:\|[a-z0-9-]+)+)[\]>]/gi)) {
            for (const item of grp[1].split('|')) cmds.add(item.trim())
          }
        }
        const clean = line.trim().replace(/^['"`]\s*/, '').replace(/['"`]\s*,?\s*$/, '')
        const m = /^([a-z][a-z0-9-]*)(?:\s+(?:\||--|\[|<|$))/.exec(clean)
        if (m && expSet.has(m[1])) cmds.add(m[1])
      }
      const d = setDiff(expected, [...cmds])
      if (d.missing.length > 0 || d.extra.length > 0) {
        failures.push(`${toolKey}（${meta.file}）printHelp 与 SUBCOMMAND_META 不一致：missing=[${d.missing.join(',')}], extra=[${d.extra.join(',')}]`)
      }
    }
    const hintM = /\busageHint\s*:\s*(['"`])([^'"`]+)\1/.exec(text)
    const dynHint = /\busageHint\s*:\s*`[^`]*\$\{SUBCOMMANDS\.join\(\s*['"]\|['"]\s*\)\}/.test(text)
    if (!dynHint && !hintM) {
      failures.push(`${toolKey}（${meta.file}）：缺少 usageHint`)
    } else if (!dynHint && hintM) {
      const grp = /[[<]([a-z0-9-]+(?:\|[a-z0-9-]+)+)[\]>]/i.exec(hintM[2])
      const d = setDiff(expected, grp ? grp[1].split('|').map((s) => s.trim()).filter(Boolean) : [])
      if (d.missing.length > 0 || d.extra.length > 0) {
        failures.push(`${toolKey}（${meta.file}）usageHint 与 SUBCOMMAND_META 不一致：missing=[${d.missing.join(',')}], extra=[${d.extra.join(',')}]`)
      }
    }
    if (failures.every((f) => !f.startsWith(`${toolKey}（`))) notes.push(`${toolKey}(full:${expected.length})`)
  }
  const skillCov = evaluateSkillSubcommandCoverage(ROOT)
  failures.push(...skillCov.failures)
  notes.push(skillCov.note)
  return { ok: failures.length === 0, failures, notes }
}

const REQUIRED_SUBCOMMAND_FLAGS = Object.freeze({
  'flow.mjs': {
    submit: ({ flags }) => (flags.has('agent') || ((flags.has('single-session') || flags.has('host-mode')) && flags.has('human-approved')) ? [] : ['--agent']),
    cleanup: ({ flags }) => (flags.has('confirm') && !flags.has('preview-hash') ? ['--preview-hash'] : []),
    close: ({ flags }) => ['issue', 'reason'].filter((f) => !flags.has(f)).map((f) => `--${f}`),
  },
  'doc-plan.mjs': {
    init: ({ flags, sourceKind }) => {
      const missing = ['kind', 'slug', 'title'].filter((f) => !flags.has(f)).map((f) => `--${f}`)
      if (sourceKind === 'skill-md' && !flags.has('owner') && !flags.has('agent')) missing.push('--owner|--agent')
      return missing
    },
    approve: ({ flags }) => (flags.has('file') ? [] : ['--file']),
    authorize: ({ flags }) => (flags.has('auth-scope') ? [] : ['--auth-scope']),
    'critique-pass': ({ flags }) => ['file', 'reviewer'].filter((f) => !flags.has(f)).map((f) => `--${f}`),
    'critique-reject': ({ flags }) => ['file', 'reviewer'].filter((f) => !flags.has(f)).map((f) => `--${f}`),
    'critique-override': ({ flags }) => ['file', 'human-approved', 'reason'].filter((f) => !flags.has(f)).map((f) => `--${f}`),
  },
  'review-pack.mjs': {
    record: ({ flags }) => ['verdict', 'reviewer-id'].filter((f) => !flags.has(f)).map((f) => `--${f}`),
    override: ({ flags }) => (flags.has('reset-stagnation')
      ? (flags.has('hypothesis') ? [] : ['--hypothesis'])
      : ['human-approved', 'reason'].filter((f) => !flags.has(f)).map((f) => `--${f}`)),
    'check-fault': ({ flags }) => ['phase', 'cmd'].filter((f) => !flags.has(f)).map((f) => `--${f}`),
  },
  'iterate.mjs': {
    cycle: ({ flags, sourceKind }) => (sourceKind === 'skill-md' && !flags.has('goal') ? ['--goal'] : []),
  },
})

function buildEntryCatalog(ROOT) {
  const byBase = new Map()
  const subsByBase = new Map()
  for (const meta of Object.values(SUBCOMMAND_META)) {
    subsByBase.set(basename(meta.file), new Set(meta.subcommands.map((s) => s.name)))
  }
  for (const spec of ENTRY_SPECS) {
    const text = readTextSafe(join(ROOT, spec.file))
    if (!text) continue
    const reg = extractRegistered(text)
    if (!reg.found) continue
    const base = basename(spec.file)
    byBase.set(base, {
      spec,
      base,
      allowed: new Set([...reg.flags, ...GLOBAL_FLAGS, ...Object.keys(reg.aliases ?? {}), ...(reg.flagPresets ?? [])]),
      subcommands: subsByBase.get(base) ?? new Set(),
    })
  }
  return byBase
}

function stripTemplateExprs(raw) {
  let out = ''
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === '$' && raw[i + 1] === '{') {
      let depth = 1
      let j = i + 2
      while (j < raw.length && depth > 0) {
        if (raw[j] === '{') depth += 1
        else if (raw[j] === '}') depth -= 1
        j += 1
      }
      out += ' <expr> '
      i = j - 1
    } else {
      out += raw[i]
    }
  }
  return out
}

export function auditCommandSnippet(snippet, { ROOT, sourceLabel = 'snippet', sourceKind = 'snippet', _catalog = null } = {}) {
  const catalog = _catalog ?? buildEntryCatalog(ROOT)
  const cleaned = stripTemplateExprs(snippet).trim()
  const m = cleaned ? /\bnode\s+["']?(?:[^"'\s]*\/)?([a-z0-9_-]+\.mjs)["']?(?:\s+([\s\S]*))?$/i.exec(cleaned) : null
  const entry = m ? catalog.get(m[1]) : null
  if (!entry) return { ok: true, skippedExternal: true, failures: [] }

  const tail = m[2] ?? ''
  const stripped = tail.replace(/(--(?:cmd|command|live-e2e-cmd|summary|reason|rationale|title|body|notes?|description|e2e-evidence|visual-evidence|visual-blocked-reason|evidence|findings|rebut|goal)\s+)(?:"[^"]*"|'[^']*')/gi, '$1<quoted>')
  const tokens = stripped.match(/--[a-z0-9][\w-]*|[a-z0-9][\w-]*/gi) ?? []
  const sub = tokens[0] && !tokens[0].startsWith('--') && entry.subcommands.has(tokens[0]) ? tokens[0] : null
  const flags = new Set()
  for (const mf of stripped.matchAll(/(?:^|[\s\[(|])--([a-z0-9][\w-]*)\b/gi)) flags.add(mf[1])

  const failures = []
  for (const f of flags) {
    if (!entry.allowed.has(f)) failures.push(`${sourceLabel} 调用 ${entry.base}${sub ? ` ${sub}` : ''} 使用了未注册幽灵参数 --${f}`)
  }
  if (sub && typeof REQUIRED_SUBCOMMAND_FLAGS[entry.base]?.[sub] === 'function') {
    const missing = REQUIRED_SUBCOMMAND_FLAGS[entry.base][sub]({ flags, sourceKind })
    if (missing.length > 0) failures.push(`${sourceLabel} 调用 ${entry.base} ${sub} 缺少必填参数：${missing.join('、')}`)
  }
  return { ok: failures.length === 0, skippedExternal: false, entry: entry.base, sub, flags: [...flags], failures }
}

function extractShellCommandsFromMarkdown(mdText) {
  const lines = String(mdText ?? '').replace(/\r\n/g, '\n').split('\n')
  const cmds = []
  let inFence = false
  let fenceLang = ''
  let buf = ''
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim()
    if (/^```/.test(trimmed)) {
      if (!inFence) { inFence = true; fenceLang = trimmed.slice(3).trim().toLowerCase() }
      else { if (buf.trim()) cmds.push({ line: i + 1, cmd: buf.trim() }); buf = ''; inFence = false; fenceLang = '' }
      continue
    }
    if (!inFence || (fenceLang && !/^(?:sh|bash|shell|zsh|pwsh|powershell)?$/.test(fenceLang))) continue
    if (!trimmed || trimmed.startsWith('#')) { if (buf.trim()) { cmds.push({ line: i, cmd: buf.trim() }); buf = '' } continue }
    const cleanLine = trimmed.replace(/\s+#\s+.*$/, '')
    if (cleanLine.endsWith('\\')) { buf += (buf ? ' ' : '') + cleanLine.slice(0, -1).trim(); continue }
    const full = (buf ? `${buf} ` : '') + cleanLine
    buf = ''
    for (const part of full.split(/\s*(?:;|&&|\|\||->)\s*/)) if (part.trim()) cmds.push({ line: i + 1, cmd: part.trim() })
  }
  return cmds
}

function extractNextStepCommandsFromScript(text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
  const hits = []
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (!line.includes('.mjs')) continue
    if (!/(?:printNextStep|nextStep|nextSteps|command\s*=|command\s*:|parts\s*=|steps\.push|next\.unshift|nextTier|unlockCmd)/.test(line)
      && !/['"`][^'"`]*node\s+["']?\.agents\/skills\//.test(line)) continue
    for (const lit of line.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)) {
      if (lit[2].includes('.mjs') && /\bnode\s+/.test(lit[2])) hits.push({ line: i + 1, cmd: lit[2] })
    }
  }
  return hits
}

function walkMjsFilesLocal(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.git') continue
    const full = join(dir, ent.name)
    if (ent.isDirectory()) walkMjsFilesLocal(full, out)
    else if (ent.isFile() && ent.name.endsWith('.mjs')) out.push(full)
  }
  return out
}

/** 扫描全仓 `kit/skills/dev-<name>/SKILL.md` 及 `kit/skills/` 中 `printNextStep`/导航命令，拦截幽灵参数与缺失必填参数。 */
export function auditSkillDocsAndNextSteps({ ROOT = DEFAULT_ROOT, walk = null, readText = null } = {}) {
  const readFn = typeof readText === 'function' ? (p) => { try { return readText(p) } catch { return null } } : readTextSafe
  const catalog = buildEntryCatalog(ROOT)
  const failures = []
  let checkedCommands = 0
  const skillsRoot = join(ROOT, 'kit', 'skills')
  if (existsSync(skillsRoot)) {
    const skillDirs = readdirSync(skillsRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.startsWith('dev-')).map((d) => d.name).sort()
    for (const dirName of skillDirs) {
      const mdRel = `kit/skills/${dirName}/SKILL.md`
      const text = readFn(join(ROOT, mdRel))
      if (!text) continue
      for (const item of extractShellCommandsFromMarkdown(text)) {
        const res = auditCommandSnippet(item.cmd, { ROOT, sourceLabel: `${mdRel}:${item.line}`, sourceKind: 'skill-md', _catalog: catalog })
        if (!res.skippedExternal) { checkedCommands += 1; failures.push(...res.failures) }
      }
    }
    const mjsFiles = typeof walk === 'function' ? walk(skillsRoot, (f) => f.endsWith('.mjs')) : walkMjsFilesLocal(skillsRoot)
    const rootResolvedLen = resolve(ROOT).length + 1
    for (const abs of mjsFiles) {
      const relPath = abs.slice(rootResolvedLen).replace(/\\/g, '/')
      const text = readFn(abs)
      if (!text || !text.includes('.mjs')) continue
      for (const item of extractNextStepCommandsFromScript(text)) {
        const res = auditCommandSnippet(item.cmd, { ROOT, sourceLabel: `${relPath}:${item.line}`, sourceKind: 'script-next-step', _catalog: catalog })
        if (!res.skippedExternal) { checkedCommands += 1; failures.push(...res.failures) }
      }
    }
  }
  return { ok: failures.length === 0, checkedCommands, failures }
}

/** 统一执行全部 CommandSpec 12+1 入口、SUBCOMMAND_META 与 SKILL.md/printNextStep 校验。 */
export function runCommandSpecChecks({ ROOT = DEFAULT_ROOT, walk, readText = null, fail, note }) {
  const walkFn = walk ?? ((dir, pred) => walkMjsFilesLocal(dir).filter((f) => !pred || pred(f)))
  const readFn = typeof readText === 'function' ? (p) => { try { return readText(p) } catch { return null } } : readTextSafe
  const byAbs = new Map()
  const libFacts = []
  for (const abs of walkFn(join(ROOT, 'kit', 'skills', 'lib'), (f) => f.endsWith('.mjs'))) {
    const text = readFn(abs)
    if (text === null) continue
    const facts = extractFileFlagFacts(text)
    byAbs.set(abs, facts)
    libFacts.push(facts)
  }
  const libCache = { byAbs, libFacts }
  const audits = [
    ...ENTRY_SPECS.map((spec) => auditEntry(spec, { ROOT, walk: walkFn, readText: readFn, _libCache: libCache })),
    ...HAND_ROLLED_SPECS.map((spec) => auditHandRolled(spec, { ROOT })),
  ]
  const { failures, notes } = evaluateParity(audits)
  const docParity = auditSkillDocsAndNextSteps({ ROOT, walk: walkFn, readText: readFn })
  const allFailures = [...failures, ...docParity.failures]
  for (const m of allFailures) fail(`CommandSpec 自检：${m}`)
  const globalCheck = auditGlobalWhitelist({ ROOT })
  if (!globalCheck.ok) fail(`CommandSpec 自检：${globalCheck.error}`)
  if (allFailures.length === 0 && globalCheck.ok) {
    note(`CommandSpec 12+1 入口自检：${notes.join('；')}；SKILL.md/printNextStep ${docParity.checkedCommands} 条命令零漂移`)
  }
  const subParity = evaluateSubcommandParity(ROOT)
  for (const m of subParity.failures) fail(`子命令对拍：${m}`)
  if (subParity.ok) note(`子命令对拍：${subParity.notes.join('、')} 全部与 SUBCOMMAND_META 对齐`)
}

if (isMainModule(import.meta.url, process.argv[1])) {
  const failures = []
  const notes = []
  runCommandSpecChecks({ ROOT: DEFAULT_ROOT, fail: (m) => failures.push(m), note: (m) => notes.push(m) })
  for (const n of notes) process.stdout.write(`${n}\n`)
  if (failures.length > 0) {
    for (const f of failures) process.stderr.write(`FAIL  ${f}\n`)
    process.exit(1)
  }
}
