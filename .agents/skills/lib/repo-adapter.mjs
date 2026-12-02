/**
 * repo-adapter.mjs —— 单源企业适配层 `resolveRepoAdapter()`。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），**直接导入复用 `kit/skills/lib/profile.mjs`**
 * 完成旧 `AGENTS.md` 入口层双读归一化（守 `checkDevProfileParity`，下游零 `if (legacy)` 分支，
 * 绝不强行压缩 `AGENTS.md` 正文篇幅）。
 *
 * 优先级：`<subdir>/.project-forge/adapter.json > root scopes[] > root .project-forge/adapter.json > AGENTS.md/sniffed`。
 * 子目录配置仅允许单向收紧，任何放宽立即阻断 `BLOCKED_ADAPTER_PRIVILEGE_RELAXATION`（`EXIT.FACT`）。
 * 外部 PR 强制以 `baseRefOid` 基线 Git Tree 读取策略，且 `.project-forge/**` 恒为 `high-risk`。
 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { EXIT } from './exit-codes.mjs'
import { matchGlob, normRel, posixPath, readJsonSafe, readTextSafe, uniqStrings } from './git-core.mjs'
import { readGitTreeBlobTextFast, resolveCommonGitDir } from './git-fast.mjs'
import {
  hasHumanMergeAuthority,
  isProfileExplicitNone,
  parseAgentsProfile,
  parseArchRuleItem,
  readDecisionMap,
  resolveAuthoritativeTddPath,
  resolveEffectiveMaxFileLines,
} from './profile.mjs'

export const ADAPTER_SCHEMA_VERSION = 1
export const ADAPTER_REL = '.project-forge/adapter.json'
export const FORCED_HIGH_RISK_PATTERNS = Object.freeze(['.project-forge/**'])
export const GOVERNANCE_TIERS = Object.freeze(['observe', 'ratchet', 'strict'])
export const GOVERNANCE_TIER_RANK = Object.freeze({ observe: 1, ratchet: 2, strict: 3 })
export const AUTHORITY_MODES = Object.freeze(['agent-attested', 'platform-oob'])
export const AUTHORITY_MODE_RANK = Object.freeze({ 'agent-attested': 1, 'platform-oob': 2 })
export const SUPPORTED_LOCALES = Object.freeze(['auto', 'en', 'zh'])
export const CODEOWNERS_CANDIDATES = Object.freeze(['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'])

const EXTERNAL_TICKET_RE = /^external:([A-Za-z][A-Za-z0-9_-]{0,24}-?)$/i

/** 解析 `tickets` 字段（支持 `external:<PREFIX>` 零 API 工单、`'platform'`、`'local'`、`'none'` 或对象形态）。 */
export function parseExternalTicketSpec(raw) {
  if (raw === null || raw === undefined) {
    return { mode: 'platform', isExternal: false, prefix: null, externalPrefix: null, zeroApi: false, raw: null }
  }
  const strVal = typeof raw === 'string'
    ? raw.trim()
    : (typeof raw?.backend === 'string'
        ? raw.backend.trim()
        : (typeof raw?.provider === 'string'
            ? raw.provider.trim()
            : (typeof raw?.mode === 'string' && raw.mode.trim().toLowerCase() === 'external' && typeof raw?.prefix === 'string'
                ? `external:${raw.prefix.trim()}`
                : '')))
  if (strVal) {
    const m = EXTERNAL_TICKET_RE.exec(strVal)
    if (m) {
      const prefix = m[1].toUpperCase()
      return { mode: 'external', isExternal: true, prefix, externalPrefix: prefix, zeroApi: true, raw: `external:${prefix}` }
    }
    const low = strVal.toLowerCase()
    if (low === 'none' || low === 'disabled') {
      return { mode: 'none', isExternal: false, prefix: null, externalPrefix: null, zeroApi: true, raw: 'none' }
    }
    if (low === 'local') {
      return { mode: 'local', isExternal: false, prefix: null, externalPrefix: null, zeroApi: true, raw: 'local' }
    }
    if (low === 'platform') {
      return { mode: 'platform', isExternal: false, prefix: null, externalPrefix: null, zeroApi: false, raw: 'platform' }
    }
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const modeLow = String(raw.mode ?? raw.kind ?? 'platform').trim().toLowerCase()
    const prefixRaw = String(raw.externalPrefix ?? raw.prefix ?? '').trim()
    if ((modeLow === 'external' || prefixRaw) && prefixRaw) {
      const prefix = prefixRaw.toUpperCase()
      return { mode: 'external', isExternal: true, prefix, externalPrefix: prefix, zeroApi: true, raw: `external:${prefix}` }
    }
    if (modeLow === 'none' || modeLow === 'local') {
      return { mode: modeLow, isExternal: false, prefix: null, externalPrefix: null, zeroApi: true, raw: modeLow }
    }
  }
  return { mode: 'platform', isExternal: false, prefix: null, externalPrefix: null, zeroApi: false, raw: strVal || 'platform' }
}

/** 从任意文本提取匹配 `external:<PREFIX>` 的外部工单引用（如 `JIRA-123`），零网络调用。 */
export function extractExternalTicketRefs(text, ticketSpecOrPrefix) {
  const prefix = typeof ticketSpecOrPrefix === 'string'
    ? ticketSpecOrPrefix.replace(/^external:/i, '').trim().toUpperCase()
    : (ticketSpecOrPrefix?.externalPrefix ?? '')
  if (!prefix) return []
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const sep = /[-_]$/.test(prefix) ? '' : '-'
  const re = new RegExp(`(?<![A-Za-z0-9_])${escaped}${sep}\\d+(?![A-Za-z0-9_])`, 'gi')
  const out = []
  const seen = new Set()
  for (const m of String(text ?? '').matchAll(re)) {
    const canon = m[0].toUpperCase()
    if (!seen.has(canon)) { seen.add(canon); out.push(canon) }
  }
  return out
}

/** 解析标准 `CODEOWNERS` 文件正文为有序规则列表（标准末行优先语义）。 */
export function parseCodeownersText(text) {
  const rules = []
  for (const rawLine of String(text ?? '').replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const parts = line.split(/\s+/).filter(Boolean)
    if (parts.length < 2) continue
    const rawPattern = parts[0]
    const owners = uniqStrings(parts.slice(1).filter((o) => !o.startsWith('#')))
    if (owners.length === 0) continue
    rules.push({ pattern: rawPattern, owners })
  }
  return rules
}

function normalizeCodeownersGlob(pattern) {
  const raw = posixPath(String(pattern ?? '')).trim()
  if (!raw) return ''
  const anchored = raw.startsWith('/')
  let clean = raw.replace(/^\/+/, '')
  if (clean.endsWith('/')) clean = `${clean}**`
  if (!anchored && !clean.includes('/')) return `**/${clean}`
  return clean
}

/** 对单个仓库相对路径执行 CODEOWNERS 末行优先匹配。 */
export function matchCodeowners(rules = [], relPath = '') {
  const norm = normRel(relPath)
  if (!norm || !Array.isArray(rules) || rules.length === 0) {
    return { matched: false, owners: [], pattern: null }
  }
  let winner = null
  for (const r of rules) {
    if (!r?.pattern || !Array.isArray(r.owners) || r.owners.length === 0) continue
    const glob = normalizeCodeownersGlob(r.pattern)
    if (!glob) continue
    if (matchGlob(norm, glob) || (glob.startsWith('**/') && matchGlob(norm, glob.slice(3)))) {
      winner = r
    }
  }
  return winner
    ? { matched: true, owners: [...winner.owners], pattern: winner.pattern }
    : { matched: false, owners: [], pattern: null }
}

/** 展开 `scopes[]` 命令模板中的 `{scopeDir}` 与 `{changedFiles}` 占位符。 */
export function expandScopeCommand(cmd, { scopeDir = '', changedFiles = [] } = {}) {
  const raw = String(cmd ?? '').trim()
  if (!raw) return raw
  const dirClean = normRel(scopeDir).replace(/\/+$/, '') || '.'
  const filesClean = (Array.isArray(changedFiles) ? changedFiles : [])
    .map((f) => normRel(f))
    .filter(Boolean)
    .map((f) => (/\s/.test(f) ? `"${f}"` : f))
    .join(' ')
  return raw
    .replace(/\{scopeDir\}/g, dirClean)
    .replace(/\{changedFiles\}/g, filesClean)
    .replace(/\s+/g, ' ')
    .trim()
}

/** 从指定 Git ref/OID 只读读取文件内容（优先零子进程 `readGitTreeBlobTextFast`，回退 `git show`）。 */
export function readTextFromGitRef(repoRoot, refOid, relPath) {
  const norm = normRel(relPath)
  if (!repoRoot || !refOid || !norm) return null
  const commonDir = resolveCommonGitDir(repoRoot)
  if (commonDir && /^[0-9a-f]{40}$/i.test(String(refOid))) {
    const fast = readGitTreeBlobTextFast(commonDir, String(refOid), norm)
    if (fast !== null) return fast.exists ? fast.text : null
  }
  const res = spawnSync('git', ['show', `${refOid}:${norm}`], {
    cwd: repoRoot, encoding: 'utf8', windowsHide: true,
  })
  if (res.status !== 0 || typeof res.stdout !== 'string') return null
  return res.stdout.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
}

export function readAdapterJsonFromGitRef(repoRoot, refOid, relPath = ADAPTER_REL) {
  const text = readTextFromGitRef(repoRoot, refOid, relPath)
  if (!text) return null
  try {
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

function normalizeGovTier(raw, fallback = 'strict') {
  const v = String(raw ?? '').trim().toLowerCase()
  return GOVERNANCE_TIERS.includes(v) ? v : fallback
}

function normalizeLocale(raw, fallback = 'auto') {
  const v = String(raw ?? '').trim().toLowerCase()
  if (v === 'zh-cn' || v === 'zh-hans') return 'zh'
  if (v === 'en-us' || v === 'en-gb') return 'en'
  return SUPPORTED_LOCALES.includes(v) ? v : fallback
}

function normalizeAuthority(rawAuth, legacyMergeAuthority = 'reviewer') {
  const obj = rawAuth && typeof rawAuth === 'object' && !Array.isArray(rawAuth) ? rawAuth : {}
  const modeRaw = String(obj.mode ?? 'agent-attested').trim().toLowerCase()
  const mode = AUTHORITY_MODES.includes(modeRaw) ? modeRaw : 'agent-attested'
  const mergeRaw = String(obj.mergeAuthority ?? legacyMergeAuthority ?? 'reviewer').trim().toLowerCase()
  const mergeAuthority = mergeRaw === 'human' ? 'human' : 'reviewer'
  return {
    mode,
    allowSingleSession: obj.allowSingleSession === true,
    mergeAuthority,
  }
}

function normalizeArchRulesList(rawList) {
  const out = []
  const seen = new Set()
  for (const item of Array.isArray(rawList) ? rawList : []) {
    const parsed = parseArchRuleItem(item)
    if (parsed && !seen.has(parsed.raw)) {
      seen.add(parsed.raw)
      out.push(parsed)
    }
  }
  return out
}

function pickRawMaxFileLines(obj) {
  if (!obj || typeof obj !== 'object') return undefined
  return obj.maxFileLines !== undefined ? obj.maxFileLines : obj['max-file-lines']
}

function normalizeMaxFileLines(raw, fallback = 800) {
  if (raw === undefined) return fallback
  if (raw === null || String(raw).trim().toLowerCase() === 'none') return null
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
}

function normalizeCommandVal(raw, fallback = undefined) {
  if (raw === undefined) return fallback
  if (raw === null) return undefined
  const s = String(raw).trim()
  if (!s || /^none$/i.test(s)) return undefined
  return s
}

function normalizeScopeEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const dir = normRel(raw.dir ?? raw.path ?? raw.scopeDir ?? '').replace(/\/+$/, '')
  const glob = raw.glob ? posixPath(String(raw.glob).trim()) : (dir ? `${dir}/**` : '')
  if (!dir && !glob) return null
  const cmds = raw.commands && typeof raw.commands === 'object' ? raw.commands : {}
  const wtEnv = raw.worktreeEnv && typeof raw.worktreeEnv === 'object' && !Array.isArray(raw.worktreeEnv)
    ? { ...raw.worktreeEnv }
    : {}
  return {
    id: String(raw.id ?? (dir || glob)).trim(),
    dir,
    glob,
    commands: {
      quickTest: normalizeCommandVal(cmds.quickTest ?? cmds['quick-test'] ?? raw.quickTest),
      fullTest: normalizeCommandVal(cmds.fullTest ?? cmds['full-test'] ?? raw.fullTest),
      smokeVerify: normalizeCommandVal(cmds.smokeVerify ?? cmds['smoke-verify'] ?? raw.smokeVerify),
      mergeGate: normalizeCommandVal(cmds.mergeGate ?? cmds['merge-gate'] ?? raw.mergeGate),
    },
    nativeCheckers: uniqStrings(Array.isArray(raw.nativeCheckers) ? raw.nativeCheckers : []),
    maxFileLines: normalizeMaxFileLines(pickRawMaxFileLines(raw), undefined),
    archRules: normalizeArchRulesList(raw.archRules ?? raw['arch-rules'] ?? []),
    worktreeEnv: wtEnv,
  }
}

/** 校验 `<subdir>/.project-forge/adapter.json` 相对根配置是否发生任何越权放宽（子目录只允许单向收紧）。 */
export function checkSubdirPrivilegeRelaxation(rootAdapter, subRaw, subRel = '') {
  const violations = []
  if (!subRaw || typeof subRaw !== 'object' || Array.isArray(subRaw)) {
    return { ok: true, blocked: false, violations }
  }
  const tag = subRel ? `${subRel}/${ADAPTER_REL}` : ADAPTER_REL

  if (subRaw.governanceTier !== undefined) {
    const subTier = normalizeGovTier(subRaw.governanceTier, null)
    const rootTier = normalizeGovTier(rootAdapter?.governanceTier, 'strict')
    if (!subTier || GOVERNANCE_TIER_RANK[subTier] < GOVERNANCE_TIER_RANK[rootTier]) {
      violations.push(`${tag}: governanceTier 试图从 ${rootTier} 放宽为 ${subRaw.governanceTier}`)
    }
  }

  if (subRaw.authority && typeof subRaw.authority === 'object') {
    const rootAuth = rootAdapter?.authority ?? { mode: 'agent-attested', allowSingleSession: false, mergeAuthority: 'reviewer' }
    if (subRaw.authority.allowSingleSession === true && rootAuth.allowSingleSession !== true) {
      violations.push(`${tag}: authority.allowSingleSession 禁止在子目录由 false 放宽为 true`)
    }
    if (subRaw.authority.mode !== undefined) {
      const subMode = String(subRaw.authority.mode).trim().toLowerCase()
      if ((AUTHORITY_MODE_RANK[subMode] ?? 0) < (AUTHORITY_MODE_RANK[rootAuth.mode] ?? 1)) {
        violations.push(`${tag}: authority.mode 试图从 ${rootAuth.mode} 降级为 ${subRaw.authority.mode}`)
      }
    }
    if (subRaw.authority.mergeAuthority !== undefined) {
      const subMerge = String(subRaw.authority.mergeAuthority).trim().toLowerCase()
      if (rootAuth.mergeAuthority === 'human' && subMerge !== 'human') {
        violations.push(`${tag}: authority.mergeAuthority 试图从 human 放宽为 ${subRaw.authority.mergeAuthority}`)
      }
    }
  }

  if (subRaw.maxFileLines !== undefined || subRaw['max-file-lines'] !== undefined) {
    const subLimit = normalizeMaxFileLines(pickRawMaxFileLines(subRaw), undefined)
    const rootLimit = rootAdapter?.maxFileLines ?? 800
    if (rootLimit !== null && (subLimit === null || subLimit > rootLimit)) {
      violations.push(`${tag}: maxFileLines 试图从 ${rootLimit} 放宽为 ${subLimit === null ? 'none' : subLimit}`)
    }
  }

  if (subRaw.highRisk === null || String(subRaw.highRisk ?? '').trim().toLowerCase() === 'none'
    || (Array.isArray(subRaw.excludeHighRisk) && subRaw.excludeHighRisk.length > 0)) {
    violations.push(`${tag}: 禁止移除或清空根级 highRisk 保护规则`)
  }
  if (subRaw.doNotEdit === null || String(subRaw.doNotEdit ?? '').trim().toLowerCase() === 'none'
    || (Array.isArray(subRaw.excludeDoNotEdit) && subRaw.excludeDoNotEdit.length > 0)) {
    if ((rootAdapter?.doNotEdit?.length ?? 0) > 0 || Array.isArray(subRaw.excludeDoNotEdit)) {
      violations.push(`${tag}: 禁止移除或清空根级 doNotEdit 保护规则`)
    }
  }
  if (subRaw.archRules === null || String(subRaw.archRules ?? '').trim().toLowerCase() === 'none'
    || (Array.isArray(subRaw.excludeArchRules) && subRaw.excludeArchRules.length > 0)) {
    if ((rootAdapter?.archRules?.length ?? 0) > 0 || Array.isArray(subRaw.excludeArchRules)) {
      violations.push(`${tag}: 禁止移除或清空根级 archRules 架构约束`)
    }
  }

  const subCmds = subRaw.commands && typeof subRaw.commands === 'object' ? subRaw.commands : {}
  const rootCmds = rootAdapter?.commands ?? {}
  for (const [k, dash] of [['quickTest', 'quick-test'], ['fullTest', 'full-test'], ['smokeVerify', 'smoke-verify'], ['mergeGate', 'merge-gate']]) {
    const rawVal = subCmds[k] ?? subCmds[dash]
    if (rawVal === undefined) continue
    const disables = rawVal === null || /^none$/i.test(String(rawVal).trim())
    if (disables && rootCmds[k]) {
      violations.push(`${tag}: commands.${k} 禁止将根级验证命令放宽禁用为 none`)
    }
  }

  if (violations.length === 0) return { ok: true, blocked: false, violations: [] }
  return {
    ok: false,
    blocked: true,
    code: 'BLOCKED_ADAPTER_PRIVILEGE_RELAXATION',
    exitCode: EXIT.FACT,
    violations,
    reason: `BLOCKED_ADAPTER_PRIVILEGE_RELAXATION: 子目录适配配置试图放宽根级约束（${violations.join('；')}）`,
  }
}

function loadCodeowners(root, { baseRefOid = null, untrustedExternalPr = false, adapterRules = [] } = {}) {
  const files = []
  const rules = []
  for (const rel of CODEOWNERS_CANDIDATES) {
    const text = (untrustedExternalPr && baseRefOid)
      ? readTextFromGitRef(root, baseRefOid, rel)
      : (existsSync(join(root, rel)) ? readTextSafe(join(root, rel)) : null)
    if (text) {
      files.push(rel)
      rules.push(...parseCodeownersText(text))
    }
  }
  for (const entry of Array.isArray(adapterRules) ? adapterRules : []) {
    if (typeof entry === 'string') rules.push(...parseCodeownersText(entry))
    else if (entry?.pattern && Array.isArray(entry.owners)) {
      rules.push({ pattern: String(entry.pattern), owners: uniqStrings(entry.owners) })
    }
  }
  return { files, rules }
}

/** 唯一权威架构文档解析器（优先 `.project-forge/adapter.json: docs.architecture`，回退 `profile.mjs` 单源含薄指针识别）。 */
export function resolveAdapterArchitectureDoc(repoRoot, { decisions = null, adapter = null } = {}) {
  if (!repoRoot) return null
  const root = resolve(String(repoRoot))
  const explicitArch = adapter?.docs?.architecture
  if (typeof explicitArch === 'string' && explicitArch.trim()) {
    const rel = normRel(explicitArch)
    if (rel && !rel.includes('..') && existsSync(join(root, rel))) return rel
  }
  return resolveAuthoritativeTddPath(root, decisions)
}

/**
 * 单源企业适配解析器：
 *   - 入口双读目标仓 adapter.json 与旧 `AGENTS.md`（复用 `profile.mjs`，绝不复写解析器）；
 *   - 下游拿到统一归一化结构，零 `if (legacy)` 分支；
 *   - 外部 PR 锁定 `baseRefOid` 基线；子目录仅允许单向收紧，违者返回 `BLOCKED_ADAPTER_PRIVILEGE_RELAXATION`。
 */
const KNOWN_SURFACE_KINDS = Object.freeze(['unit', 'ui', 'http', 'cli', 'data'])

function normalizeSurfaceDefs(raw) {
  const defs = []
  const names = []
  const pushDef = (kindRaw, globsRaw = [], command = null) => {
    const kind = String(kindRaw ?? '').trim().toLowerCase()
    if (!kind) return
    const globs = uniqStrings((Array.isArray(globsRaw) ? globsRaw : (globsRaw ? [globsRaw] : [])).map((g) => posixPath(String(g).trim())).filter(Boolean))
    names.push(kind)
    defs.push({ kind, globs, ...(command ? { command: String(command).trim() } : {}) })
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') pushDef(item)
      else if (item && typeof item === 'object') {
        pushDef(item.kind ?? item.name ?? item.surface, item.paths ?? item.globs ?? item.glob, item.command ?? item.probe ?? null)
      }
    }
  } else if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      if (v === false || v === null) continue
      if (v === true) pushDef(k)
      else if (Array.isArray(v) || typeof v === 'string') pushDef(k, v)
      else if (typeof v === 'object') pushDef(k, v.paths ?? v.globs ?? v.glob, v.command ?? v.probe ?? null)
    }
  }
  if (names.length === 0) pushDef('unit')
  const uniqueNames = uniqStrings(names)
  if (!uniqueNames.includes('unit')) {
    uniqueNames.unshift('unit')
    defs.unshift({ kind: 'unit', globs: [] })
  }
  return { surfaces: uniqueNames, surfaceDefs: defs }
}

/** 按 `adapter.json` 的显式 `surfaces` 声明与变更文件列表推导本次需要核验的实证表面（`unit` 恒为默认一级表面）。 */
export function resolveRequiredSurfaces(adapter, changedFiles = []) {
  const files = (Array.isArray(changedFiles) ? changedFiles : []).map((f) => normRel(f)).filter(Boolean)
  const defs = Array.isArray(adapter?.surfaceDefs) ? adapter.surfaceDefs : [{ kind: 'unit', globs: [] }]
  const required = ['unit']
  const matchedBySurface = { unit: files }
  for (const def of defs) {
    const kind = String(def?.kind ?? '').trim().toLowerCase()
    if (!kind || kind === 'unit' || !KNOWN_SURFACE_KINDS.includes(kind)) continue
    const globs = Array.isArray(def.globs) ? def.globs : []
    if (globs.length === 0) {
      if (!required.includes(kind)) required.push(kind)
      matchedBySurface[kind] = files
      continue
    }
    const hits = files.filter((f) => globs.some((g) => matchGlob(f, g)))
    if (hits.length > 0) {
      if (!required.includes(kind)) required.push(kind)
      matchedBySurface[kind] = hits
    }
  }
  return {
    required,
    nonUnitRequired: required.filter((s) => s !== 'unit'),
    matchedBySurface,
  }
}

const SHALLOW_BLOCKED_REASON_RE = /^(?:ok|skip|skipped|none|n\/a|na|todo|tbd|pass|passed|blocked|headless)$/i

/** 探测当前执行环境是否为无头/受限环境，并返回结构化环境探针事实。 */
export function probeHeadlessEnvironment(env = process.env) {
  const hasDisplay = Boolean(String(env?.DISPLAY ?? '').trim() || String(env?.WAYLAND_DISPLAY ?? '').trim())
  const isCi = /^(?:1|true|yes)$/i.test(String(env?.CI ?? '').trim())
  const headless = process.platform === 'linux' ? !hasDisplay : isCi
  return {
    platform: process.platform,
    ci: isCi,
    hasDisplay,
    headless,
    nodeVersion: process.version,
  }
}

/**
 * 核验 `adapter.json: surfaces` 显式声明的非 `unit` 表面（`ui`/`http`/`cli`/`data`）是否满足实证或诚实环境报阻。
 */
export function evaluateSurfaceVerification({
  repoRoot = process.cwd(),
  changedFiles = [],
  mode = 'full',
  isInner = false,
  e2eEvidence = '',
  artifacts = [],
  surfaceBlockedReason = '',
  adapter = null,
  env = process.env,
} = {}) {
  const effAdapter = adapter ?? resolveRepoAdapter(repoRoot, { changedFiles })
  const surfacePlan = resolveRequiredSurfaces(effAdapter, changedFiles)
  if (isInner || mode === 'quick' || surfacePlan.nonUnitRequired.length === 0) {
    return { ok: true, blocked: false, surfaces: surfacePlan.required, nonUnitRequired: surfacePlan.nonUnitRequired, satisfiedBy: 'unit-only-or-inner' }
  }
  const hasEvidence = String(e2eEvidence ?? '').trim().length >= 8
  const hasArtifacts = Array.isArray(artifacts) && artifacts.length > 0
  if (hasEvidence || hasArtifacts) {
    return { ok: true, blocked: false, surfaces: surfacePlan.required, nonUnitRequired: surfacePlan.nonUnitRequired, satisfiedBy: hasArtifacts ? 'artifact' : 'e2e-evidence' }
  }
  const cleanBlocked = String(surfaceBlockedReason ?? '').trim()
  if (cleanBlocked.length >= 8 && !SHALLOW_BLOCKED_REASON_RE.test(cleanBlocked)) {
    const headlessProbe = probeHeadlessEnvironment(env)
    return {
      ok: true,
      blocked: false,
      surfaces: surfacePlan.required,
      nonUnitRequired: surfacePlan.nonUnitRequired,
      satisfiedBy: 'surface-blocked-reason',
      surfaceBlockedReason: cleanBlocked,
      headlessProbe,
    }
  }
  return {
    ok: false,
    blocked: true,
    code: 'BLOCKED_SURFACE_CHECK_REQUIRED',
    exitCode: EXIT.FACT,
    surfaces: surfacePlan.required,
    missingSurfaces: surfacePlan.nonUnitRequired,
    reason: `BLOCKED_SURFACE_CHECK_REQUIRED: 改动命中显式声明的实证表面（${surfacePlan.nonUnitRequired.join(', ')}），请提供 --e2e-evidence "<实测观察>" / --artifact <路径>，或在无头环境传入具体 --surface-blocked-reason "<环境阻塞说明>"。`,
  }
}

export function resolveRepoAdapter(repoRoot = process.cwd(), {
  subdir = null,
  baseRefOid = null,
  untrustedExternalPr = false,
  changedFiles = [],
  throwOnRelaxation = false,
} = {}) {
  const root = resolve(String(repoRoot || process.cwd()))
  const lockedToBase = Boolean(untrustedExternalPr && baseRefOid)
  const diskAdapterPath = join(root, ADAPTER_REL)
  const diskRaw = existsSync(diskAdapterPath) ? (readJsonSafe(diskAdapterPath) ?? null) : null
  const baseRaw = lockedToBase ? readAdapterJsonFromGitRef(root, baseRefOid, ADAPTER_REL) : null
  const rootRaw = lockedToBase ? baseRaw : diskRaw
  const untrustedPolicyModified = Boolean(
    lockedToBase && JSON.stringify(diskRaw ?? null) !== JSON.stringify(baseRaw ?? null),
  )

  const baseAgentsRaw = lockedToBase ? readTextFromGitRef(root, baseRefOid, 'AGENTS.md') : undefined
  const profile = lockedToBase
    ? parseAgentsProfile(root, { agentsText: baseAgentsRaw ?? null })
    : parseAgentsProfile(root)
  const agentsText = lockedToBase
    ? (baseAgentsRaw ?? '')
    : (existsSync(join(root, 'AGENTS.md')) ? (readTextSafe(join(root, 'AGENTS.md')) ?? '') : '')
  const decisionsMap = readDecisionMap(agentsText)
  const legacyMergeAuth = hasHumanMergeAuthority(agentsText) ? 'human' : 'reviewer'

  const rawDocs = rootRaw?.docs && typeof rootRaw.docs === 'object' ? rootRaw.docs : {}
  const rawCmds = rootRaw?.commands && typeof rootRaw.commands === 'object' ? rootRaw.commands : {}
  const commands = {
    quickTest: normalizeCommandVal(rawCmds.quickTest ?? rawCmds['quick-test'], profile.quickTest),
    fullTest: normalizeCommandVal(rawCmds.fullTest ?? rawCmds['full-test'], profile.fullTest),
    smokeVerify: normalizeCommandVal(rawCmds.smokeVerify ?? rawCmds['smoke-verify'], profile.smokeVerify),
    mergeGate: normalizeCommandVal(rawCmds.mergeGate ?? rawCmds['merge-gate'], profile.mergeGate),
  }
  const explicitNone = new Set(profile.explicitNone instanceof Set ? profile.explicitNone : [])
  for (const [prop, dash] of [['quickTest', 'quick-test'], ['fullTest', 'full-test'], ['smokeVerify', 'smoke-verify'], ['mergeGate', 'merge-gate']]) {
    const r = rawCmds[prop] ?? rawCmds[dash]
    if (r === null || (typeof r === 'string' && /^none$/i.test(r.trim()))) {
      explicitNone.add(dash)
      commands[prop] = undefined
    } else if (typeof r === 'string' && r.trim()) {
      explicitNone.delete(dash)
    }
  }

  const highRisk = uniqStrings([
    ...FORCED_HIGH_RISK_PATTERNS,
    ...(profile.highRisk ?? []),
    ...(Array.isArray(rootRaw?.highRisk) ? rootRaw.highRisk : []),
  ])
  const doNotEdit = uniqStrings([
    ...(profile.doNotEdit ?? []),
    ...(Array.isArray(rootRaw?.doNotEdit) ? rootRaw.doNotEdit : []),
  ])
  const archRules = normalizeArchRulesList([
    ...(profile.archRules ?? []),
    ...(Array.isArray(rootRaw?.archRules) ? rootRaw.archRules : []),
  ])
  const authority = normalizeAuthority(rootRaw?.authority, legacyMergeAuth)
  const tickets = parseExternalTicketSpec(rootRaw?.tickets)
  const codeowners = loadCodeowners(root, {
    baseRefOid,
    untrustedExternalPr: lockedToBase,
    adapterRules: rootRaw?.codeowners,
  })
  const scopes = (Array.isArray(rootRaw?.scopes) ? rootRaw.scopes : [])
    .map(normalizeScopeEntry)
    .filter(Boolean)
  const { surfaces, surfaceDefs } = normalizeSurfaceDefs(rootRaw?.surfaces)
  const archDocCandidate = rawDocs.architecture ? normRel(rawDocs.architecture) : null
  const architectureDoc = (archDocCandidate && !archDocCandidate.includes('..') && existsSync(join(root, archDocCandidate)))
    ? archDocCandidate
    : resolveAuthoritativeTddPath(root, decisionsMap)

  const adapter = {
    ok: true,
    blocked: false,
    schemaVersion: Number(rootRaw?.schemaVersion) || ADAPTER_SCHEMA_VERSION,
    source: rootRaw ? (lockedToBase ? 'baseRefOid:adapter.json' : 'adapter.json') : 'agents-profile',
    hasAdapterJson: Boolean(rootRaw),
    policySource: lockedToBase ? 'baseRefOid' : 'workspace',
    baseRefOid: lockedToBase ? String(baseRefOid) : null,
    untrustedPolicyModified,
    governanceTier: normalizeGovTier(rootRaw?.governanceTier, 'strict'),
    locale: normalizeLocale(rootRaw?.locale, 'auto'),
    authority,
    tickets,
    docs: {
      architecture: architectureDoc ?? null,
      prdDir: normRel(rawDocs.prdDir ?? 'docs/prd') || 'docs/prd',
      specsDir: normRel(rawDocs.specsDir ?? 'docs/specs') || 'docs/specs',
      todoDir: normRel(rawDocs.todoDir ?? 'docs/todo') || 'docs/todo',
      archiveDir: normRel(rawDocs.archiveDir ?? 'docs/archive') || 'docs/archive',
      releaseNotes: rawDocs.releaseNotes
        ? normRel(rawDocs.releaseNotes)
        : (doNotEdit.find((p) => /release[-_]?notes/i.test(String(p ?? '')))?.replace(/\/+$/, '') || null),
      evergreen: uniqStrings([...(profile.evergreenDocs ?? []), ...(Array.isArray(rawDocs.evergreen) ? rawDocs.evergreen : [])]),
      nonGoverned: uniqStrings([...(profile.nonGovernedDocs ?? []), ...(Array.isArray(rawDocs.nonGoverned) ? rawDocs.nonGoverned : [])]),
      coupledPaths: [...(profile.coupledPaths ?? []), ...(Array.isArray(rawDocs.coupledPaths) ? rawDocs.coupledPaths : [])],
    },
    commands,
    explicitNone,
    highRisk,
    doNotEdit,
    archRules,
    maxFileLines: normalizeMaxFileLines(pickRawMaxFileLines(rootRaw), profile.maxFileLines),
    worktreeSharedReadonly: uniqStrings([
      ...(profile.worktreeSharedReadonly ?? []),
      ...(Array.isArray(rootRaw?.worktreeSharedReadonly) ? rootRaw.worktreeSharedReadonly : []),
    ]),
    worktreeEnv: (rootRaw?.worktreeEnv && typeof rootRaw.worktreeEnv === 'object' && !Array.isArray(rootRaw.worktreeEnv))
      ? { ...rootRaw.worktreeEnv }
      : {},
    nativeCheckers: uniqStrings(Array.isArray(rootRaw?.nativeCheckers) ? rootRaw.nativeCheckers : []),
    surfaces,
    surfaceDefs,
    scopes,
    codeowners,
    overlays: rootRaw?.overlays && typeof rootRaw.overlays === 'object' ? rootRaw.overlays : {},
    hooks: rootRaw?.hooks && typeof rootRaw.hooks === 'object' ? rootRaw.hooks : {},
    profile,
    activeScope: null,
  }

  const cleanSubdir = subdir ? normRel(subdir).replace(/\/+$/, '') : null
  const matchedScopes = scopes.filter((sc) => {
    if (cleanSubdir && sc.dir && (cleanSubdir === sc.dir || cleanSubdir.startsWith(`${sc.dir}/`))) return true
    if (Array.isArray(changedFiles) && changedFiles.length > 0 && sc.glob) {
      return changedFiles.some((f) => matchGlob(normRel(f), sc.glob))
    }
    return false
  })
  if (matchedScopes.length > 0) {
    const sc = matchedScopes[0]
    adapter.activeScope = sc
    const scopeFiles = (changedFiles ?? []).map(normRel).filter((f) => !sc.glob || matchGlob(f, sc.glob))
    for (const k of ['quickTest', 'fullTest', 'smokeVerify', 'mergeGate']) {
      if (sc.commands[k]) adapter.commands[k] = expandScopeCommand(sc.commands[k], { scopeDir: sc.dir, changedFiles: scopeFiles })
    }
    if (sc.nativeCheckers.length > 0) adapter.nativeCheckers = uniqStrings([...adapter.nativeCheckers, ...sc.nativeCheckers])
    if (sc.archRules.length > 0) adapter.archRules = normalizeArchRulesList([...adapter.archRules, ...sc.archRules])
    if (sc.maxFileLines !== undefined && sc.maxFileLines !== null && (adapter.maxFileLines === null || sc.maxFileLines < adapter.maxFileLines)) {
      adapter.maxFileLines = sc.maxFileLines
    }
    adapter.worktreeEnv = { ...adapter.worktreeEnv, ...sc.worktreeEnv }
  }

  if (cleanSubdir) {
    const subAdapterRel = `${cleanSubdir}/${ADAPTER_REL}`
    const subRaw = lockedToBase
      ? readAdapterJsonFromGitRef(root, baseRefOid, subAdapterRel)
      : (existsSync(join(root, subAdapterRel)) ? (readJsonSafe(join(root, subAdapterRel)) ?? null) : null)
    if (subRaw) {
      const check = checkSubdirPrivilegeRelaxation(adapter, subRaw, cleanSubdir)
      if (check.blocked) {
        if (throwOnRelaxation) throw Object.assign(new Error(check.reason), check)
        return { ...adapter, ...check }
      }
      if (subRaw.governanceTier) adapter.governanceTier = normalizeGovTier(subRaw.governanceTier, adapter.governanceTier)
      if (subRaw.authority && typeof subRaw.authority === 'object') {
        if (subRaw.authority.mode) adapter.authority.mode = normalizeAuthority(subRaw.authority, adapter.authority.mergeAuthority).mode
        if (subRaw.authority.mergeAuthority === 'human') adapter.authority.mergeAuthority = 'human'
        if (subRaw.authority.allowSingleSession === false) adapter.authority.allowSingleSession = false
      }
      if (subRaw.maxFileLines !== undefined || subRaw['max-file-lines'] !== undefined) {
        const subLimit = normalizeMaxFileLines(pickRawMaxFileLines(subRaw), adapter.maxFileLines)
        if (subLimit !== null && (adapter.maxFileLines === null || subLimit < adapter.maxFileLines)) {
          adapter.maxFileLines = subLimit
        }
      }
      if (Array.isArray(subRaw.highRisk)) adapter.highRisk = uniqStrings([...adapter.highRisk, ...subRaw.highRisk])
      if (Array.isArray(subRaw.doNotEdit)) adapter.doNotEdit = uniqStrings([...adapter.doNotEdit, ...subRaw.doNotEdit])
      if (Array.isArray(subRaw.archRules)) adapter.archRules = normalizeArchRulesList([...adapter.archRules, ...subRaw.archRules])
      if (subRaw.surfaces !== undefined) {
        const subSurf = normalizeSurfaceDefs(subRaw.surfaces)
        adapter.surfaces = uniqStrings([...adapter.surfaces, ...subSurf.surfaces])
        adapter.surfaceDefs = [...adapter.surfaceDefs, ...subSurf.surfaceDefs.filter((d) => d.kind !== 'unit')]
      }
      if (Array.isArray(subRaw.nativeCheckers)) adapter.nativeCheckers = uniqStrings([...adapter.nativeCheckers, ...subRaw.nativeCheckers])
      if (subRaw.worktreeEnv && typeof subRaw.worktreeEnv === 'object') {
        adapter.worktreeEnv = { ...adapter.worktreeEnv, ...subRaw.worktreeEnv }
      }
      const subCmds = subRaw.commands && typeof subRaw.commands === 'object' ? subRaw.commands : {}
      for (const [prop, dash] of [['quickTest', 'quick-test'], ['fullTest', 'full-test'], ['smokeVerify', 'smoke-verify'], ['mergeGate', 'merge-gate']]) {
        const c = normalizeCommandVal(subCmds[prop] ?? subCmds[dash])
        if (c) adapter.commands[prop] = expandScopeCommand(c, { scopeDir: cleanSubdir, changedFiles })
      }
      adapter.subdirAdapter = subAdapterRel
    }
  }

  return adapter
}

/** 结合 `isProfileExplicitNone` 判断适配层指定验证命令是否显式禁用。 */
export function isAdapterCommandDisabled(adapter, dashKey) {
  return isProfileExplicitNone(adapter, dashKey)
}

/** 单源结合 `adapter.json`（含 `scopes[].maxFileLines`）与 `devProfile` 解析生效文件行数上限。 */
export function resolveAdapterMaxFileLinesPolicy(repoRoot, { changedFiles = [], devProfile = null, fallback = 800 } = {}) {
  const adapter = resolveRepoAdapter(repoRoot, { changedFiles })
  const hasExplicitProfileCap = Boolean(
    devProfile && Object.prototype.hasOwnProperty.call(devProfile, 'max-file-lines') && devProfile['max-file-lines'] !== undefined,
  )
  const useAdapter = Boolean(
    adapter?.hasAdapterJson
    && ((adapter.activeScope?.maxFileLines !== undefined && adapter.activeScope?.maxFileLines !== null)
      || adapter.maxFileLines !== adapter.profile?.maxFileLines
      || !hasExplicitProfileCap),
  )
  return resolveEffectiveMaxFileLines(useAdapter ? adapter : (devProfile ?? adapter), fallback)
}

/** 将 `resolveRepoAdapter` 单源适配结果投影为审查/审计共用的 `devProfile` 视图（含外部 PR `baseRefOid` 锁定）。 */
export function resolveEffectiveDevProfile(repoRoot, options = {}) {
  const adapter = resolveRepoAdapter(repoRoot, options)
  const p = adapter.profile ?? {}
  const touchesForgeDir = Array.isArray(options?.changedFiles)
    && options.changedFiles.some((f) => posixPath(String(f ?? '')).replace(/^\.\//, '').startsWith('.project-forge/'))
  const includeForcedForge = Boolean(adapter.hasAdapterJson || options?.untrustedExternalPr || options?.baseRefOid || touchesForgeDir)
  const effectiveHighRisk = includeForcedForge ? [...(adapter.highRisk ?? [])] : [...(p.highRisk ?? [])]
  return {
    'quick-test': adapter.commands?.quickTest ? [adapter.commands.quickTest] : [],
    'full-test': adapter.commands?.fullTest ? [adapter.commands.fullTest] : [],
    'smoke-verify': adapter.commands?.smokeVerify ? [adapter.commands.smokeVerify] : [],
    'merge-gate': adapter.commands?.mergeGate ? [adapter.commands.mergeGate] : [],
    'arch-rules': (adapter.archRules ?? []).map((r) => r.raw),
    archRuleDiagnostics: [...(p.archRuleDiagnostics ?? [])],
    'high-risk': effectiveHighRisk,
    'do-not-edit': [...(adapter.doNotEdit ?? [])],
    'evergreen-docs': [...(adapter.docs?.evergreen ?? [])],
    'worktree-shared-readonly': [...(adapter.worktreeSharedReadonly ?? [])],
    'max-file-lines': adapter.maxFileLines,
    explicitNone: adapter.explicitNone,
    mergeAuthority: adapter.authority?.mergeAuthority ?? p.mergeAuthority ?? 'reviewer',
    governanceTier: adapter.governanceTier,
    policySource: adapter.policySource,
    untrustedPolicyModified: Boolean(adapter.untrustedPolicyModified),
  }
}
