/**
 * profile.mjs —— 唯一权威的 AGENTS.md Dev Profile 解析器、取舍读取与动态多生态包清单发现。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），替代全套件多份重复解析器。
 * 严格保留显式填写的 `none` 禁用态，绝不回退猜测命令或默认高风险路径覆盖用户声明。
 */

import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { buildDocGraph } from './doc-graph.mjs'
import { PURE_DOC_EXT_RE } from './ecosystem-registry.mjs'
import { isMacOsJunkPath, posixPath, readJsonSafe, readTextSafe } from './git.mjs'
import { scanLines } from './markdown-scan.mjs'
import { parseAgentsDocLists, readDecisionMap, scanManagedMarkers } from './tool-owned.mjs'
import {
  discoverWorkspacePackages,
  parseYamlWorkspaceGlobs,
  sniffLayeredCommands,
} from './profile-sniffer.mjs'
import { stripInlineYamlComment, stripWrapQuotes } from './profile-sniffer-packages.mjs'

export { discoverWorkspacePackages, parseYamlWorkspaceGlobs, readDecisionMap, sniffLayeredCommands }

export const DEFAULT_HIGH_RISK_PATHS = Object.freeze(['.github/workflows/', 'AGENTS.md', '.gitattributes'])

export function defaultHighRiskPaths(repoRoot) {
  return repoRoot && existsSync(join(repoRoot, '.github'))
    ? [...DEFAULT_HIGH_RISK_PATHS]
    : ['AGENTS.md', '.gitattributes']
}

export const DEV_PROFILE_KEYS = Object.freeze([
  'quick-test',
  'full-test',
  'smoke-verify',
  'merge-gate',
  'arch-rules',
  'high-risk',
  'do-not-edit',
])

export const OPTIONAL_DEV_PROFILE_KEYS = Object.freeze([
  'evergreen-docs',
  'worktree-shared-readonly',
  'max-file-lines',
])

const EXPLICIT_NONE_RE = /^(?:none|\(none\)|null|n\/a|无|\(无\)|暂无|-)$/i

export function isAnglePlaceholder(val) {
  const s = stripWrapQuotes(val)
  return !s || /^<[^>\n]+>$/.test(s) || /^<!--/.test(s)
}

function isExplicitNoneValue(val) {
  const s = stripWrapQuotes(val)
  return EXPLICIT_NONE_RE.test(s)
}

function isPlaceholderVal(val) {
  return isAnglePlaceholder(val) || isExplicitNoneValue(val)
}

function parseListValue(raw) {
  const s = String(raw ?? '').trim()
  if (!s || /^\[?\s*\]?$/.test(s)) return []
  const inner = s.startsWith('[') && s.endsWith(']') ? s.slice(1, -1) : s
  return inner.split(/[,，;；]/)
    .map((x) => stripWrapQuotes(x))
    .filter((x) => x && !isPlaceholderVal(x))
}

export function parseArchRuleItem(rawRule) {
  if (rawRule && typeof rawRule === 'object') {
    const rawFrom = rawRule.fromGlob ?? rawRule.from
    const rawTo = rawRule.toGlob ?? rawRule.to
    if (!rawFrom || !rawTo) return null
    const from = stripWrapQuotes(rawFrom)
    const to = stripWrapQuotes(rawTo)
    if (isPlaceholderVal(from) || isPlaceholderVal(to)) return null
    return { from, to, fromGlob: from, toGlob: to, raw: `${from} -> ${to}` }
  }
  const s = stripWrapQuotes(String(rawRule ?? ''))
  if (!s || isPlaceholderVal(s)) return null
  const m = /^(.+?)\s*(?:->|→)\s*(.+)$/.exec(s)
  if (!m) return null
  const from = stripWrapQuotes(m[1])
  const to = stripWrapQuotes(m[2])
  if (isPlaceholderVal(from) || isPlaceholderVal(to)) return null
  return { from, to, fromGlob: from, toGlob: to, raw: `${from} -> ${to}` }
}

/** 仅从 `AGENTS.md`「## 取舍」或「## Dev Profile」区间判断是否显式声明 `merge-authority: human`。 */
export function hasHumanMergeAuthority(agentsText) {
  if (typeof agentsText !== 'string' || !agentsText) return false
  const decVal = readDecisionMap(agentsText).get('merge-authority')
  if (decVal && /^`?human`?(?:\s|$|[，。；,;（(])/i.test(decVal.trim())) return true
  const scoped = extractDevProfileLines(agentsText).join('\n')
  return /^\s*(?:[-*]\s*)?`?merge-authority`?\s*[:：]\s*`?human`?\b/im.test(scoped)
}

/** 从 AGENTS.md 的「## 取舍」节读出已表态的决定，返回 `Set<id>`。 */
export function readDecisions(agentsText) {
  return new Set(readDecisionMap(agentsText).keys())
}

export function hasDecisionKey(decisions, agentsText, key) {
  if (decisions instanceof Set) return decisions.has(key)
  if (decisions instanceof Map) return decisions.has(key)
  if (Array.isArray(decisions)) return decisions.includes(key)
  if (typeof decisions === 'string') return readDecisions(decisions).has(key)
  if (agentsText) return readDecisions(agentsText).has(key)
  return false
}

export function resolveDecisionValue(decisions, agentsText, key) {
  if (decisions instanceof Map) return decisions.get(key) ?? null
  if (typeof decisions === 'string') return readDecisionMap(decisions).get(key) ?? null
  if (agentsText) return readDecisionMap(agentsText).get(key) ?? null
  return null
}

const DESIGN_DOC_EXT_RE = PURE_DOC_EXT_RE
const DESIGN_DOC_STEM_RE = /(?:^|[-_.])(?:architecture|design|tdd|rfc|adr|spec)(?:[-_.]|$)/i
const DESIGN_DOC_ROOT_DIRS = Object.freeze([
  'docs/design', 'docs/architecture', 'docs/adr', 'docs/rfcs',
  'doc', 'documentation', 'rfcs', 'adr',
])
const DESIGN_DOC_SKIP_DIRS = new Set([
  '.git', '.worktrees', '.agents', 'node_modules', 'vendor', 'third_party',
  'dist', 'build', 'out', 'target', '__pycache__', '.venv', 'venv', 'fixtures',
])

function walkDesignDir(root, relDir, maxDepth, out) {
  const queue = [{ rel: relDir, depth: relDir ? relDir.split('/').length : 0 }]
  while (queue.length > 0 && out.length < 2000) {
    const { rel, depth } = queue.shift()
    const abs = rel ? join(root, rel) : root
    if (!existsSync(abs)) continue
    let entries = []
    try { entries = readdirSync(abs, { withFileTypes: true }) } catch { continue }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const ent of entries) {
      if (isMacOsJunkPath(ent.name) || ent.name === '.gitkeep') continue
      const nextRel = rel ? `${rel}/${ent.name}` : ent.name
      if (ent.isDirectory()) {
        if (depth < maxDepth && !DESIGN_DOC_SKIP_DIRS.has(ent.name)) queue.push({ rel: nextRel, depth: depth + 1 })
      } else if (ent.isFile() && DESIGN_DOC_EXT_RE.test(ent.name)) {
        out.push(nextRel)
      }
    }
  }
}

/**
 * 单源发现仓库存量架构/设计文档（基于 `readdirSync` + `toLowerCase()` 去重，消除大小写不敏感 FS 重复条目）。
 */
export function discoverDesignDocs(repoRoot, files = null) {
  const seenLower = new Set()
  const found = []
  const add = (rawRel) => {
    const rel = posixPath(String(rawRel ?? '')).replace(/^\.\//, '')
    if (!rel) return
    const low = rel.toLowerCase()
    if (low === 'docs/tdd.md') return
    if (seenLower.has(low)) return
    seenLower.add(low)
    found.push(rel)
  }

  const isTopOrDocsDesignFile = (rel) => {
    if (!DESIGN_DOC_EXT_RE.test(rel)) return false
    const slash = rel.lastIndexOf('/')
    const dir = slash >= 0 ? rel.slice(0, slash) : ''
    if (dir !== '' && dir.toLowerCase() !== 'docs') return false
    const base = slash >= 0 ? rel.slice(slash + 1) : rel
    const stem = base.replace(DESIGN_DOC_EXT_RE, '')
    return DESIGN_DOC_STEM_RE.test(stem)
  }

  if (Array.isArray(files) && files.length > 0) {
    const normList = files
      .map((f) => posixPath(String(f?.rel ?? f)).replace(/^\.\//, ''))
      .filter(Boolean)
      .sort()
    for (const rel of normList) {
      const low = rel.toLowerCase()
      if (isTopOrDocsDesignFile(rel)) { add(rel); continue }
      if (DESIGN_DOC_ROOT_DIRS.some((d) => low.startsWith(`${d}/`)) && DESIGN_DOC_EXT_RE.test(rel)) add(rel)
    }
    return found.sort()
  }

  for (const dirRel of ['', 'docs']) {
    const dirAbs = dirRel ? join(repoRoot, dirRel) : repoRoot
    if (!existsSync(dirAbs)) continue
    let entries = []
    try { entries = readdirSync(dirAbs, { withFileTypes: true }) } catch { continue }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const ent of entries) {
      if (!ent.isFile() || isMacOsJunkPath(ent.name)) continue
      const fullRel = dirRel ? `${dirRel}/${ent.name}` : ent.name
      if (isTopOrDocsDesignFile(fullRel)) add(fullRel)
    }
  }
  const nested = []
  for (const dirRel of DESIGN_DOC_ROOT_DIRS) walkDesignDir(repoRoot, dirRel, 4, nested)
  for (const rel of nested) add(rel)
  return found.sort()
}

const THIN_TDD_POINTER_HINT_RE = /(?:权威|架构|设计|详见|参见|见|移至|外置|指针|pointer|see\s+also|authoritative|canonical|redirect)/i

/**
 * 识别薄指针 `docs/TDD.md`：正文短小、无未填模板占位符，且显式指向仓内另一份存在的非空 Markdown 架构文档。
 * 统一 `review.mjs` 与 `govern-docs.mjs` 对存量架构文档薄指针的口径（根治 P1-11）。
 */
export function resolveThinTddPointerTarget(repoRoot, relPath, text = null) {
  const content = String(text ?? readTextSafe(join(repoRoot, relPath)) ?? '').replace(/\r\n/g, '\n')
  if (!content.trim() || /\{\{[A-Z0-9_]+\}\}|<!--\s*project-forge:\s*fill\b/i.test(content)) return null
  const nonEmptyLines = content.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  if (nonEmptyLines.length === 0 || nonEmptyLines.length > 20) return null
  if (!THIN_TDD_POINTER_HINT_RE.test(content)) return null
  const selfNorm = posixPath(relPath).replace(/^\.\//, '').toLowerCase()
  const candidates = []
  for (const m of content.matchAll(/\[[^\]]+\]\(([^)\s#]+\.mdx?)(?:#[^)]*)?\)/gi)) candidates.push(m[1])
  for (const m of content.matchAll(/`([^`\n]+\.mdx?)`/gi)) candidates.push(m[1])
  for (const raw of candidates) {
    const clean = posixPath(raw.trim()).replace(/^\.\//, '')
    if (!clean || clean.includes('..') || clean.startsWith('/')) continue
    const resolvedRel = clean.startsWith('docs/') || existsSync(join(repoRoot, clean))
      ? clean
      : posixPath(join(relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')) : '', clean))
    if (!resolvedRel || resolvedRel.includes('..') || resolvedRel.toLowerCase() === selfNorm) continue
    const targetAbs = join(repoRoot, resolvedRel)
    if (!existsSync(targetAbs)) continue
    const targetText = readTextSafe(targetAbs) ?? ''
    if (targetText.trim().length >= 40) return resolvedRel
  }
  return null
}

/**
 * 按项目实际优先识别权威架构文档路径：
 *   1. 目标仓 adapter.json 中显式声明的 `docs.architecture`（且文件真实存在）；
 *   2. `AGENTS.md`「## 取舍」显式声明的 `tdd-authority`（且文件真实存在）；
 *   3. 声明 `no-tdd` 时返回 `null`（合法豁免）；
 *   4. 依次检查 `docs/TDD.md`（若为有效薄指针则解引至真实架构文档）、`*-TDD.md`、`ARCHITECTURE.md`、`docs/architecture.md` 等既有架构文档。
 */
export function resolveAuthoritativeTddPath(repoRoot, decisions = null) {
  const adapterJson = readJsonSafe(join(repoRoot, '.project-forge', 'adapter.json'))
  const adapterArch = typeof adapterJson?.docs?.architecture === 'string'
    ? posixPath(adapterJson.docs.architecture.trim()).replace(/^\.\//, '')
    : ''
  if (adapterArch && !adapterArch.includes('..') && existsSync(join(repoRoot, adapterArch))) {
    return adapterArch
  }

  const agentsText = (decisions instanceof Map || typeof decisions === 'string')
    ? (typeof decisions === 'string' ? decisions : null)
    : readTextSafe(join(repoRoot, 'AGENTS.md'))

  if (hasDecisionKey(decisions, agentsText, 'tdd-authority')) {
    const rawVal = resolveDecisionValue(decisions, agentsText ?? readTextSafe(join(repoRoot, 'AGENTS.md')), 'tdd-authority')
    if (typeof rawVal === 'string' && rawVal.trim()) {
      const m = /`([^`\n]+\.mdx?)`/i.exec(rawVal)
        ?? /(?:^|\s)([A-Za-z0-9_./-]+\.mdx?)(?=\s|$|[，。；,;])/i.exec(rawVal)
      if (m) {
        const rel = posixPath(m[1].trim()).replace(/^\.\//, '')
        if (rel && !rel.includes('..') && existsSync(join(repoRoot, rel))) return rel
      }
    }
  }

  if (hasDecisionKey(decisions, agentsText, 'no-tdd')) return null

  const fixedCandidates = [
    'docs/TDD.md',
    'docs/tdd.md',
    'TDD.md',
    'tdd.md',
  ]
  for (const rel of fixedCandidates) {
    if (existsSync(join(repoRoot, rel))) {
      const thinTarget = resolveThinTddPointerTarget(repoRoot, rel)
      return thinTarget ?? rel
    }
  }

  for (const dirRel of ['', 'docs']) {
    const absDir = dirRel ? join(repoRoot, dirRel) : repoRoot
    if (!existsSync(absDir)) continue
    let names = []
    try { names = readdirSync(absDir).filter((n) => !isMacOsJunkPath(n)).sort() } catch { continue }
    for (const name of names) {
      if (/(?:-|_)tdd\.md$/i.test(name)) {
        return dirRel ? `${dirRel}/${name}` : name
      }
    }
  }

  const archCandidates = [
    'ARCHITECTURE.md',
    'architecture.md',
    'docs/ARCHITECTURE.md',
    'docs/architecture.md',
    'DESIGN.md',
    'design.md',
    'docs/DESIGN.md',
    'docs/design.md',
    'docs/architecture/README.md',
    'docs/design/README.md',
  ]
  for (const rel of archCandidates) {
    if (existsSync(join(repoRoot, rel))) return rel
  }

  for (const subRel of ['docs/architecture', 'docs/design']) {
    const subAbs = join(repoRoot, subRel)
    if (!existsSync(subAbs)) continue
    try {
      const md = readdirSync(subAbs, { withFileTypes: true })
        .filter((e) => e.isFile() && !isMacOsJunkPath(e.name) && /\.(?:md|mdx)$/i.test(e.name))
        .map((e) => e.name)
        .sort()
      if (md.length > 0) return `${subRel}/${md[0]}`
    } catch { /* ignore */ }
  }

  return null
}

function extractDevProfileLines(agentsText) {
  const norm = String(agentsText ?? '').replace(/\r\n/g, '\n')
  const { regions, lines } = scanManagedMarkers(norm)
  const dpRegion = regions.find((r) => r.id === 'Dev Profile')
  if (dpRegion) {
    return lines.slice(dpRegion.start + 1, dpRegion.end)
  }

  const secIdx = lines.findIndex((l) => /^##\s+Dev Profile\b/i.test(l.trim()))
  if (secIdx >= 0) {
    const out = []
    for (let i = secIdx + 1; i < lines.length; i += 1) {
      if (/^##\s+/.test(lines[i].trim())) break
      out.push(lines[i])
    }
    return out
  }

  // 无显式 `## Dev Profile` 标题时（如精简测试夹具），优先仅提取 yaml 代码块，否则提取非围栏行
  const yamlBlocks = [...norm.matchAll(/```ya?ml\s*\n([\s\S]*?)```/gi)]
  if (yamlBlocks.length > 0) {
    return yamlBlocks.flatMap((m) => m[1].split('\n'))
  }

  return scanLines(norm).filter((info) => !info.inFence).map((info) => info.line)
}

/** 查询某 Dev Profile 键是否被用户显式设为 `none`。 */
export function isProfileExplicitNone(profile, key) {
  if (!profile?.explicitNone) return false
  if (profile.explicitNone instanceof Set) return profile.explicitNone.has(key)
  if (Array.isArray(profile.explicitNone)) return profile.explicitNone.includes(key)
  return false
}

/**
 * 层级名到 Dev Profile 键的唯一映射：`gate` → `merge-gate`，其余同名。
 *
 * 如果把这套对应关系分散写在三个地方（分层证据校验、试合、verify 选命令），一处改了另两处
 * 不知道，于是「verify 跑的是 merge-gate、试合跑的是 full-test」这种偏差没有任何东西
 * 会报错。映射本身只有一份，取命令时再按「有没有显式 none」决定要不要用它。
 */
export const TIER_PROFILE_KEYS = Object.freeze({
  quick: 'quick-test',
  smoke: 'smoke-verify',
  full: 'full-test',
  gate: 'merge-gate',
})

export const TARGET_PLACEHOLDER_RE = /\{target\}/
const TARGET_PLACEHOLDER_GLOBAL_RE = /\{target\}/g
const TARGET_PLACEHOLDER_STRIP_RE = /\s*(?:--[A-Za-z0-9_-]+(?:=|\s+)|-[A-Za-z]\s+)?\{target\}\s*/g

/** 单源 `{target}` 占位符求值/剥离：有 target 时安全替换，缺 target 且 stripIfMissing 时剥离前导参数，否则返回 null。 */
export function applyTargetPlaceholder(cmd, target, { stripIfMissing = false } = {}) {
  const raw = String(cmd ?? '')
  if (!TARGET_PLACEHOLDER_RE.test(raw)) return raw
  const cleanTarget = target !== undefined && target !== null ? String(target).trim() : ''
  if (cleanTarget) {
    const safe = /\s/.test(cleanTarget) ? `"${cleanTarget}"` : cleanTarget
    return raw.replace(TARGET_PLACEHOLDER_GLOBAL_RE, safe)
  }
  if (stripIfMissing) {
    return raw.replace(TARGET_PLACEHOLDER_STRIP_RE, ' ').replace(/\s+/g, ' ').trim()
  }
  return null
}

/** 层级名 → Dev Profile 里的属性名（`merge-gate` → `mergeGate`）。 */
export function tierProfileProp(tier) {
  const key = TIER_PROFILE_KEYS[tier]
  if (!key) return null
  return key.replace(/-([a-z])/g, (_all, ch) => ch.toUpperCase())
}

/**
 * 按层级取配置好的命令；该层被显式设为 `none` 时返回 `undefined`。
 *
 * `fallback` 只用于 `gate`：没配合并门禁时退到全量测试，再退到快速测试。
 * 这条降级链只有一处，别的调用方不再各自拼。
 */
export function resolveTierCommand(profile, tier, { fallback = false } = {}) {
  if (!profile) return undefined
  const key = TIER_PROFILE_KEYS[tier]
  const prop = tierProfileProp(tier)
  if (!key || !prop) return undefined
  if (isProfileExplicitNone(profile, key)) return undefined
  const direct = profile[prop]
  if (direct || !fallback) return direct
  const chain = tier === 'gate' ? ['full', 'quick'] : tier === 'full' ? ['quick'] : []
  for (const next of chain) {
    const v = resolveTierCommand(profile, next)
    if (v) return v
  }
  return undefined
}

/** 从全仓库清单三层嗅探测试与门禁命令，作为 Dev Profile 缺失时的安全兜底。 */
export function detectEcosystemCommands(repoRoot) {
  return sniffLayeredCommands(repoRoot)
}

/**
 * 唯一权威 AGENTS.md Dev Profile 解析器：
 *   - 限定解析 `## Dev Profile` 区间（无标题时回退 yaml 围栏）；
 *   - 支持单行/多行 YAML 列表、`[a, b]`、`## 高风险路径` 表格与 `## 取舍`；
 *   - 严格将显式 `none` 记入 `explicitNone` 集合，绝不回退覆盖。
 */
export function parseAgentsProfile(repoRoot, { agentsText } = {}) {
  const agentsPath = join(repoRoot, 'AGENTS.md')
  const text = agentsText !== undefined ? (agentsText === null ? undefined : String(agentsText)) : readTextSafe(agentsPath)
  const explicitNone = new Set()
  const declaredKeys = new Set()
  const profile = {
    hasAgents: text !== undefined,
    hasDevProfile: false,
    declaredProfileKeys: [],
    quickTest: undefined,
    fullTest: undefined,
    smokeVerify: undefined,
    mergeGate: undefined,
    archRules: [],
    archRuleDiagnostics: [],
    highRisk: [],
    doNotEdit: [],
    evergreenDocs: [],
    nonGovernedDocs: [],
    coupledPaths: [],
    worktreeSharedReadonly: [],
    maxFileLines: 800,
    mergeAuthority: 'reviewer',
    explicitNone,
    decisions: new Set(),
  }

  if (text !== undefined) {
    profile.decisions = readDecisions(text)
    const scopedLines = extractDevProfileLines(text)
    let activeListKey = null

    for (let i = 0; i < scopedLines.length; i += 1) {
      const line = scopedLines[i]
      const trimmed = line.trim()
      if (/^(?:```|~~~)/.test(trimmed)) {
        activeListKey = null
        continue
      }

      if (activeListKey) {
        if (/^[-*]\s+/.test(trimmed) && /^\s+[-*]/.test(line)) {
          const item = stripWrapQuotes(stripInlineYamlComment(trimmed.replace(/^[-*]\s+/, '')))
          const activeRawKey = activeListKey === 'highRisk'
            ? 'high-risk'
            : activeListKey === 'doNotEdit'
              ? 'do-not-edit'
              : activeListKey === 'evergreenDocs'
                ? 'evergreen-docs'
                : activeListKey === 'worktreeSharedReadonly'
                  ? 'worktree-shared-readonly'
                  : 'arch-rules'
          const isOptionalList = activeListKey === 'evergreenDocs' || activeListKey === 'worktreeSharedReadonly'
          if (isExplicitNoneValue(item)) {
            explicitNone.add(activeRawKey)
            if (!isOptionalList) declaredKeys.add(activeRawKey)
          } else if (item && !isAnglePlaceholder(item)) {
            if (activeListKey === 'archRules') {
              const parsed = parseArchRuleItem(item)
              if (parsed) {
                profile.archRules.push(parsed)
                declaredKeys.add('arch-rules')
              } else {
                profile.archRuleDiagnostics.push({ raw: item, reason: '缺少 "->" / "→" 规则分隔符或起止路径无效' })
              }
            } else {
              profile[activeListKey].push(item)
              if (!isOptionalList) declaredKeys.add(activeRawKey)
            }
          }
          continue
        }
        if (trimmed !== '' && !trimmed.startsWith('#')) {
          activeListKey = null
        } else {
          continue
        }
      }

      const kv = /^(?:[-*]\s+)?`?(quick-test|full-test|smoke-verify|merge-gate|arch-rules|high-risk|do-not-edit)`?\s*:\s*(.*)$/i.exec(trimmed)
      if (!kv) {
        const optEv = /^(?:[-*]\s+)?`?(evergreen-docs|worktree-shared-readonly|max-file-lines)`?\s*:\s*(.*)$/i.exec(trimmed)
        if (optEv) {
          const optKey = optEv[1].toLowerCase()
          const rawOpt = stripInlineYamlComment(optEv[2])
          if (optKey === 'max-file-lines') {
            const cleaned = stripWrapQuotes(rawOpt)
            if (isExplicitNoneValue(cleaned)) {
              explicitNone.add(optKey)
              profile.maxFileLines = null
            } else if (/^\d+$/.test(cleaned)) {
              const parsedLines = Number.parseInt(cleaned, 10)
              if (Number.isFinite(parsedLines) && parsedLines > 0) profile.maxFileLines = parsedLines
            }
            continue
          }
          const optProp = optKey === 'evergreen-docs' ? 'evergreenDocs' : 'worktreeSharedReadonly'
          if (rawOpt === '') activeListKey = optProp
          else if (isExplicitNoneValue(rawOpt)) explicitNone.add(optKey)
          else {
            for (const item of parseListValue(rawOpt)) profile[optProp].push(item)
          }
        }
        continue
      }
      const key = kv[1].toLowerCase()
      const rawVal = stripInlineYamlComment(kv[2])

      if (key === 'quick-test' || key === 'full-test' || key === 'smoke-verify' || key === 'merge-gate') {
        const cleaned = stripWrapQuotes(rawVal)
        if (isExplicitNoneValue(cleaned)) {
          explicitNone.add(key)
          declaredKeys.add(key)
          if (key === 'quick-test') profile.quickTest = undefined
          else if (key === 'full-test') profile.fullTest = undefined
          else if (key === 'smoke-verify') profile.smokeVerify = undefined
          else profile.mergeGate = undefined
        } else if (!isAnglePlaceholder(cleaned)) {
          declaredKeys.add(key)
          if (key === 'quick-test') profile.quickTest = cleaned
          else if (key === 'full-test') profile.fullTest = cleaned
          else if (key === 'smoke-verify') profile.smokeVerify = cleaned
          else profile.mergeGate = cleaned
        }
        continue
      }

      const targetProp = key === 'high-risk' ? 'highRisk' : key === 'do-not-edit' ? 'doNotEdit' : 'archRules'
      if (rawVal === '') {
        activeListKey = targetProp
      } else if (isExplicitNoneValue(rawVal)) {
        explicitNone.add(key)
        declaredKeys.add(key)
      } else if (targetProp === 'archRules') {
        for (const item of parseListValue(rawVal)) {
          const parsed = parseArchRuleItem(item)
          if (parsed) {
            profile.archRules.push(parsed)
            declaredKeys.add(key)
          } else {
            profile.archRuleDiagnostics.push({ raw: item, reason: '缺少 "->" / "→" 规则分隔符或起止路径无效' })
          }
        }
      } else {
        for (const item of parseListValue(rawVal)) {
          profile[targetProp].push(item)
          declaredKeys.add(key)
        }
      }
    }

    if (profile.highRisk.length === 0 && !explicitNone.has('high-risk')) {
      const fullLines = text.split('\n')
      const hrStart = fullLines.findIndex((l) => /^##\s+高风险路径/.test(l))
      if (hrStart >= 0) {
        for (let i = hrStart + 1; i < fullLines.length; i += 1) {
          if (/^##\s+/.test(fullLines[i])) break
          const row = /^\|\s*`([^`]+)`\s*\|/.exec(fullLines[i].trim())
          if (row && !isPlaceholderVal(row[1])) profile.highRisk.push(row[1].trim())
        }
      }
    }

    if (profile.evergreenDocs.length === 0 && !explicitNone.has('evergreen-docs')) {
      const evDecision = readDecisionMap(text).get('evergreen-docs')
      if (typeof evDecision === 'string' && evDecision.trim() && !isExplicitNoneValue(evDecision)) {
        for (const item of parseListValue(evDecision.replace(/、/g, ','))) profile.evergreenDocs.push(item)
      }
    }

    const docLists = parseAgentsDocLists(text)
    if (docLists.nonGovernedDocs.length > 0) profile.nonGovernedDocs.push(...docLists.nonGovernedDocs)
    if (docLists.coupledPaths.length > 0) profile.coupledPaths.push(...docLists.coupledPaths)
    if (hasHumanMergeAuthority(text)) {
      profile.mergeAuthority = 'human'
    }
  }

  profile.declaredProfileKeys = [...declaredKeys]
  profile.hasDevProfile = ['quick-test', 'full-test', 'smoke-verify', 'merge-gate'].some((k) => declaredKeys.has(k))

  profile.highRisk = [...new Set(profile.highRisk)]
  profile.doNotEdit = [...new Set(profile.doNotEdit)]
  profile.evergreenDocs = [...new Set(profile.evergreenDocs)]
  profile.nonGovernedDocs = [...new Set(profile.nonGovernedDocs)]
  profile.coupledPaths = [...new Set(profile.coupledPaths)]
  profile.worktreeSharedReadonly = [...new Set(profile.worktreeSharedReadonly)]
  const seenRules = new Set()
  profile.archRules = profile.archRules.filter((r) => {
    if (seenRules.has(r.raw)) return false
    seenRules.add(r.raw)
    return true
  })
  const seenDiag = new Set()
  profile.archRuleDiagnostics = profile.archRuleDiagnostics.filter((d) => {
    if (seenDiag.has(d.raw)) return false
    seenDiag.add(d.raw)
    return true
  })
  if (profile.highRisk.length === 0 && !explicitNone.has('high-risk')) {
    profile.highRisk = defaultHighRiskPaths(repoRoot)
  }

  const needFallback = (!profile.quickTest && !explicitNone.has('quick-test'))
    || (!profile.fullTest && !explicitNone.has('full-test'))
    || (!profile.mergeGate && !explicitNone.has('merge-gate'))
  const fallback = needFallback ? detectEcosystemCommands(repoRoot) : undefined
  if (!fallback) {
    const aLines = text ? text.split('\n') : []
    const evidence = []
    for (const [key, prop] of [['quick-test', 'quickTest'], ['full-test', 'fullTest'], ['smoke-verify', 'smokeVerify'], ['merge-gate', 'mergeGate']]) {
      if (profile[prop]) {
        const idx = aLines.findIndex((l) => new RegExp(`^\\s*(?:[-*]\\s+)?\`?${key}\`?\\s*:`, 'i').test(l))
        evidence.push({ layer: 'dev-profile', kind: key, file: 'AGENTS.md', line: idx >= 0 ? idx + 1 : 1, command: profile[prop] })
      }
    }
    profile.detectionEvidence = evidence
    return profile
  }
  if (!profile.quickTest && !explicitNone.has('quick-test')) profile.quickTest = fallback.quickTest
  if (!profile.fullTest && !explicitNone.has('full-test')) {
    profile.fullTest = fallback.fullTest ?? (!explicitNone.has('quick-test') ? fallback.quickTest : undefined)
  }
  if (!profile.mergeGate && !explicitNone.has('merge-gate')) {
    profile.mergeGate = profile.fullTest ?? (!explicitNone.has('quick-test') ? profile.quickTest : undefined)
  }
  profile.detectedCommands = fallback
  profile.detectionEvidence = fallback.detectionEvidence
  return profile
}

/** 统一单源解析 `max-file-lines`（供 edit-gate / review-gates / govern-checks 共用，支持整数上限与 `none` 禁用）。 */
export function resolveEffectiveMaxFileLines(profileOrAdapter = null, fallback = 800) {
  const raw = profileOrAdapter && typeof profileOrAdapter === 'object'
    ? (profileOrAdapter['max-file-lines'] !== undefined ? profileOrAdapter['max-file-lines'] : profileOrAdapter.maxFileLines)
    : undefined
  if (raw === null || (typeof raw === 'string' && raw.trim().toLowerCase() === 'none')) {
    return { disabled: true, lineCap: null, highCap: null }
  }
  const n = Number(raw)
  const lineCap = Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
  return { disabled: false, lineCap, highCap: Math.max(lineCap * 2, 1500) }
}

/** 面向审查与审计脚本的键值对数组视图（与 parseAgentsProfile 单源同构）。 */
export function parseDevProfile(repoRoot) {
  const p = parseAgentsProfile(repoRoot)
  return {
    'quick-test': p.quickTest ? [p.quickTest] : [],
    'full-test': p.fullTest ? [p.fullTest] : [],
    'smoke-verify': p.smokeVerify ? [p.smokeVerify] : [],
    'merge-gate': p.mergeGate ? [p.mergeGate] : [],
    'arch-rules': p.archRules.map((r) => r.raw),
    archRuleDiagnostics: [...p.archRuleDiagnostics],
    'high-risk': [...p.highRisk],
    'do-not-edit': [...p.doNotEdit],
    'evergreen-docs': [...p.evergreenDocs],
    'worktree-shared-readonly': [...p.worktreeSharedReadonly],
    'max-file-lines': p.maxFileLines,
    explicitNone: p.explicitNone,
    mergeAuthority: p.mergeAuthority,
  }
}

/**
 * 通用文档图谱驱动的常青权威文档单一发现器（委托 `doc-graph.mjs`）：
 *   Layer 1 (profile)     : AGENTS.md Dev Profile `evergreen-docs:`（含非 Markdown 权威对象）、「改哪看哪」、「## 取舍」`tdd-authority`；
 *   Layer 2 (frontmatter) : 非瞬态 `.md` 头部 `evergreen: true` / `lifecycle: evergreen` / `authority: true`；
 *   Layer 3 (graph-link)  : 入口文档（`AGENTS.md` / `README*.md`）及其可达图谱链接与 `docs/feature-map.json`。
 */
export const DAY1_PREMISE_INSTRUCTION = '高维原则：动手前先质疑前提并做 Deletion Test（能删/合并单源绝不叠加平行抽象，直指业务根因）。'

/** 单源动态读取主仓 AGENTS.md「行事总纲」核心原则（主会话冷启动与子代理交接包共享，缺省回退单源常量）。 */
export function readAgentsPrincipleLines(mainRoot) {
  const raw = mainRoot ? readTextSafe(join(mainRoot, 'AGENTS.md')) : null
  if (!raw) return [`- ${DAY1_PREMISE_INSTRUCTION}`]
  const { regions, lines } = scanManagedMarkers(raw)
  const reg = regions.find((r) => r.id === '行事总纲')
  if (!reg) return [`- ${DAY1_PREMISE_INSTRUCTION}`]
  const picked = lines.slice(reg.start + 1, reg.end).map((l) => l.trim()).filter((l) => /^-\s*\*\*(?:准则|信任倒金字塔|改前改后|四条准则与高维认知|先例与反证研究)\*\*/.test(l))
  return picked.length > 0 ? picked : [`- ${DAY1_PREMISE_INSTRUCTION}`]
}

export function discoverEvergreenDocs(repoRoot, options = {}) {
  const root = String(repoRoot ?? '')
  if (!root || !existsSync(root)) {
    return { docs: [], markdownDocs: [], nonMarkdownDocs: [], featureMap: null, duplicateGroups: [], docGraph: null }
  }
  const agentsText = options.agentsText ?? (readTextSafe(join(root, 'AGENTS.md')) ?? '')
  const profile = options.profile ?? parseAgentsProfile(root)
  const decisionMap = readDecisionMap(agentsText)
  const authoritativeTddPath = options.authoritativeTddPath ?? resolveAuthoritativeTddPath(root, decisionMap)
  const graph = buildDocGraph(root, {
    ...options,
    agentsText,
    profile,
    decisionMap,
    authoritativeTddPath,
  })
  return {
    docs: graph.docs,
    markdownDocs: graph.markdownDocs,
    nonMarkdownDocs: graph.nonMarkdownDocs,
    featureMap: graph.featureMap,
    duplicateGroups: graph.duplicateGroups,
    docGraph: graph,
  }
}
