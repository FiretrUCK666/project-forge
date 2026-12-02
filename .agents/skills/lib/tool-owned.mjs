/**
 * tool-owned.mjs —— 工具严格托管的核心路径与用户合法扩展槽归属声明。
 *
 * 规模类判据（`codeFiles` / `effectiveFiles` / 行数 / 模块数）与可复用模块扫描
 * 只过滤工具自身托管的核心技能与运行库，正式放开同目录下用户自定义资产与扩展槽。
 */

import { scanLines } from './markdown-scan.mjs'
import { UNIFIED_SKILL_NAMES } from './skill-discovery.mjs'

export const AGENTS_MAX_BYTES = 30720
export const AGENTS_COMPACT_RECOMMENDED_BYTES = 24576
export const AGENTS_WARN_BYTES = AGENTS_COMPACT_RECOMMENDED_BYTES
export const AGENTS_MANAGED_MAX_BYTES = AGENTS_WARN_BYTES
export const AGENTS_MANAGED_WARN_BYTES = 22 * 1024
export const KIT_SKILL_WARN_BYTES = 14 * 1024
export const KIT_SKILL_MAX_BYTES = 16 * 1024
/** 受管套件清单相对路径（全仓单源）。 */
export const PF_MANIFEST_REL = '.agents/skills/.pf-manifest.json'
/** 唯一机读功能地图相对路径（全仓单源）。 */
export const FEATURE_MAP_REL = 'docs/feature-map.json'

/** 由项目维护者按事实手填的区间 ID（不计入工具托管预算 `managedBytes`）。 */
export const USER_FILL_REGION_IDS = Object.freeze(new Set([
  '项目定位',
  'Dev Profile',
  '架构与关键不变量',
  '修改守则补充',
  '高风险路径',
  '改哪看哪',
  '取舍',
]))

const MARKER_NS_DEFAULT = 'project-forge'
const MARKER_KIND_RE = /^(generated|begin|end|fill)\b\s*([\s\S]*)$/

function escapeNsRe(ns) {
  return String(ns ?? MARKER_NS_DEFAULT).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** `begin`/`end` 正文解析：剥离可选的 `customized` 后缀（全仓唯一实现）。 */
export function parseBeginMark(rest) {
  const text = String(rest ?? '').trim()
  const m = /^(.*?)\s+customized$/.exec(text)
  if (m === null) return { id: text, customized: false }
  return { id: m[1].trim(), customized: true }
}

/** 判断单行是否属于行内代码反引号包裹的标记示例（防误判正文示例为真实标记）。 */
export function isInlineMarkerExample(line, ns = MARKER_NS_DEFAULT) {
  const s = String(line ?? '')
  if (!s.includes('`')) return false
  const nsRe = escapeNsRe(ns)
  return /`[^`]*<!--|<!--[^>]*-->`/.test(s) || new RegExp(`\`[^\`]*#\\s*${nsRe}:`).test(s)
}

/** 单行提取标记正文（支持 HTML 注释与 YAML `#` 注释）；非标记行返回 `undefined`。 */
export function extractMarkerBody(line, ns = MARKER_NS_DEFAULT) {
  const s = String(line ?? '')
  const nsRe = escapeNsRe(ns)
  const html = new RegExp(`^\\s*<!--\\s*${nsRe}:\\s*([\\s\\S]*?)\\s*-->\\s*$`).exec(s)
  if (html) return html[1].trim()
  const hash = new RegExp(`^\\s*#\\s*${nsRe}:\\s*(.*?)\\s*$`).exec(s)
  if (hash) return hash[1].trim()
  return undefined
}

/** 解析单行受管标记为结构化记录 `{ body, kind, id, what, customized }`；非合法标记返回 `null`。 */
export function parseMarkerLine(line, ns = MARKER_NS_DEFAULT) {
  if (isInlineMarkerExample(line, ns)) return null
  const body = extractMarkerBody(line, ns)
  if (body === undefined) return null
  const m = MARKER_KIND_RE.exec(body)
  if (!m) return null
  const kind = m[1]
  const rest = m[2].trim()
  if (kind === 'begin' || kind === 'end') {
    const parsed = parseBeginMark(rest)
    return { body, kind, rawId: rest, id: parsed.id, customized: parsed.customized, what: undefined }
  }
  return { body, kind, rawId: undefined, id: undefined, customized: false, what: kind === 'fill' ? rest : undefined }
}

/**
 * 单源扫描文档全部受管标记与 `begin`/`end` 配对区间（跳过围栏代码块与行内反引号示例，兼容 `customized` 后缀）。
 */
export function scanManagedMarkers(text, { ns = MARKER_NS_DEFAULT } = {}) {
  const raw = String(text ?? '').replace(/\r\n/g, '\n')
  const scanned = scanLines(raw)
  const markers = []
  const regions = []
  const broken = []
  const open = new Map()
  for (const info of scanned) {
    if (info.inFence) continue
    const parsed = parseMarkerLine(info.line, ns)
    if (!parsed) continue
    markers.push({
      body: parsed.body,
      kind: parsed.kind,
      id: parsed.kind === 'begin' || parsed.kind === 'end' ? parsed.rawId : undefined,
      parsedId: parsed.id,
      customized: parsed.customized,
      what: parsed.what,
      line: info.index + 1,
      index: info.index,
    })
    if (parsed.kind === 'begin') {
      if (open.has(parsed.id)) broken.push(parsed.id)
      open.set(parsed.id, { index: info.index, customized: parsed.customized })
    } else if (parsed.kind === 'end') {
      const opened = open.get(parsed.id)
      if (opened === undefined) { broken.push(parsed.id); continue }
      open.delete(parsed.id)
      regions.push({ id: parsed.id, start: opened.index, end: info.index, customized: opened.customized })
    }
  }
  for (const id of open.keys()) broken.push(id)
  return { markers, regions, broken, lines: raw.split('\n') }
}

/**
 * 单源计量 `AGENTS.md` 总字节、纯工具托管区字节、用户填充/定制区间字节与受管区外实质手写字节（供 protocol.mjs、govern-docs.mjs、edit-gate.mjs 与 workflow-helpers.mjs 共用）。
 * 跳过围栏代码块与行内示例标记，将配对区间按归属拆分为 `managedBytes` 与 `userFillBytes`，区间外实质正文计入 `unmanagedBytes`。
 */
export function measureAgentsManagedBreakdown(text) {
  const raw = String(text ?? '').replace(/\r\n/g, '\n')
  const bytes = Buffer.byteLength(raw, 'utf8')
  const { regions, lines } = scanManagedMarkers(raw)
  const inRegion = new Uint8Array(lines.length)
  let managedBytes = 0
  let userFillBytes = 0
  for (const reg of regions) {
    for (let idx = reg.start; idx <= reg.end; idx += 1) inRegion[idx] = 1
    const segBytes = Buffer.byteLength(lines.slice(reg.start, reg.end + 1).join('\n'), 'utf8')
    if (reg.customized || USER_FILL_REGION_IDS.has(reg.id)) {
      userFillBytes += segBytes
    } else {
      managedBytes += segBytes
    }
  }
  const unmanagedLines = []
  let sawStdH1 = false
  let skippedStdIntro = false
  for (let i = 0; i < lines.length; i += 1) {
    if (inRegion[i]) continue
    const trimmed = lines[i].trim()
    if (!trimmed) continue
    if (!sawStdH1 && unmanagedLines.length === 0 && /^#\s+.+—\s*项目工程契约/.test(trimmed)) {
      sawStdH1 = true
      continue
    }
    if (sawStdH1 && !skippedStdIntro && /^(?:AI\s*新会话先读本文件|本文件面向\s*AI\s*会话)/.test(trimmed)) {
      skippedStdIntro = true
      continue
    }
    unmanagedLines.push(lines[i])
  }
  const unmanagedBytes = unmanagedLines.length > 0 ? Buffer.byteLength(unmanagedLines.join('\n'), 'utf8') : 0
  const customBytes = Math.max(0, bytes - managedBytes)
  return { bytes, managedBytes, customBytes, userFillBytes, unmanagedBytes }
}

/**
 * 全仓单源 `AGENTS.md` 三分体积评估（严格单调，保 E11 brownfield 无损契约）：
 * - `managedBytes > 24576B` -> `critical` / `managed-over-24kb`
 * - `managedBytes` 处于 `[22528B, 24576B]` -> `medium` / `managed-near-24kb`
 * - `managedBytes < 22528B` 且 `bytes > 30720B` -> `info` / `total-over-30kb-brownfield`
 * - `managedBytes < 22528B` 且 `bytes` 处于 `(24576B, 30720B]` -> `info` / `total-near-30kb`
 * - 其余 -> `ok` / `ok`
 */
export function assessAgentsBudget(text) {
  const { bytes, managedBytes, customBytes, userFillBytes, unmanagedBytes } = measureAgentsManagedBreakdown(text)
  const totalOversize = bytes > AGENTS_MAX_BYTES
  const managedOversize = managedBytes > AGENTS_MANAGED_MAX_BYTES
  const managedNearLimit = !managedOversize && managedBytes >= AGENTS_MANAGED_WARN_BYTES
  const brownfieldOversize = !managedOversize && totalOversize && unmanagedBytes > 0
  const customOversize = !managedOversize && totalOversize
  let level = 'ok'
  let code = 'ok'
  if (managedOversize) {
    level = 'critical'
    code = 'managed-over-24kb'
  } else if (managedNearLimit) {
    level = 'medium'
    code = 'managed-near-24kb'
  } else if (totalOversize) {
    level = 'info'
    code = 'total-over-30kb-brownfield'
  } else if (bytes > AGENTS_MANAGED_MAX_BYTES) {
    level = 'info'
    code = 'total-near-30kb'
  }
  return {
    level,
    code,
    bytes,
    managedBytes,
    customBytes,
    userFillBytes,
    unmanagedBytes,
    totalOversize,
    managedOversize,
    customOversize,
    brownfieldOversize,
    oversize: managedOversize,
    warn: managedNearLimit,
  }
}

/** 判定根 `AGENTS.md` 超 30KB 时的只减不增棘轮状态（首接仅查 `unmanagedBytes`，日常查 `userFillBytes + unmanagedBytes`）。 */
export function evaluateAgentsOversizedGrowth(curText, baseText = null) {
  const cur = measureAgentsManagedBreakdown(curText)
  if (cur.bytes <= AGENTS_MAX_BYTES) return { oversize: false, grew: false, cur, base: null }
  const base = typeof baseText === 'string' ? measureAgentsManagedBreakdown(baseText) : null
  const grew = base !== null && (base.managedBytes === 0
    ? cur.unmanagedBytes > base.unmanagedBytes
    : (cur.userFillBytes + cur.unmanagedBytes) > (base.userFillBytes + base.unmanagedBytes))
  return { oversize: true, grew, cur, base }
}

/**
 * 工具严格托管的核心路径前缀（动态对齐 `UNIFIED_SKILL_NAMES`、`lib/`、`templates/` 与清单账本）。
 * 用户自定义扩展（`.agents/forge-overlays/`、`.agents/extensions/`、`.agents/forge-hooks.json`
 * 及 `.agents/skills/<custom>/`）归项目自身所有，不再被误判为工具托管产物。
 */
export const TOOL_OWNED_PREFIXES = Object.freeze([
  ...UNIFIED_SKILL_NAMES.map((name) => `.agents/skills/${name}/`),
  '.agents/skills/lib/',
  '.agents/skills/templates/',
  '.agents/skills/pf-run.mjs',
  PF_MANIFEST_REL,
])

/** 用户合法扩展槽路径前缀（由 `equip`、`govern-checks` 豁免，并由 `review-diff` 纳入供应链扫描）。 */
export const USER_EXTENSION_SLOTS = Object.freeze([
  '.agents/forge-overlays/',
  '.agents/extensions/',
  '.agents/forge-hooks.json',
  '.githooks/pre-push.local',
  '.githooks/pre-commit.local',
])

/** 工具建的空骨架文件：目录存在不代表项目有真实内容。 */
export const TOOL_SKELETON_FILES = Object.freeze([
  'docs/prd/.gitkeep',
  'docs/specs/.gitkeep',
  'docs/todo/.gitkeep',
])

/** 规范化成 posix 相对路径。 */
export function normalizeRelPath(rel) {
  return String(rel ?? '').replace(/\\/g, '/').replace(/^\.\//, '')
}

/** 这个相对路径属于工具严格托管的核心产物吗。 */
export function isToolOwnedPath(rel) {
  const p = normalizeRelPath(rel)
  if (!p) return false
  return TOOL_OWNED_PREFIXES.some((prefix) => p === prefix.replace(/\/$/, '') || p.startsWith(prefix))
}

/** 这个相对路径属于用户声明式扩展槽（overlay / extension / forge-hooks / pre-push.local）吗。 */
export function isUserExtensionSlot(rel) {
  const p = normalizeRelPath(rel)
  if (!p) return false
  return USER_EXTENSION_SLOTS.some((slot) => p === slot.replace(/\/$/, '') || p.startsWith(slot))
}

/** 这是工具建的空骨架文件吗（`.gitkeep` 一类，存在不代表有内容）。 */
export function isToolSkeletonFile(rel) {
  return TOOL_SKELETON_FILES.includes(normalizeRelPath(rel))
}

/** 「这个目录里有真内容吗」：存在至少一个非 `.gitkeep` 的文件。 */
export function hasRealContent(rels) {
  return (rels ?? []).some((rel) => {
    const p = normalizeRelPath(rel)
    if (!p) return false
    if (isToolSkeletonFile(p)) return false
    return !p.endsWith('/.gitkeep')
  })
}

/** 从一批相对路径里剔除工具核心产物，返回项目自身的那部分。 */
export function projectOwnedPaths(rels) {
  return (rels ?? []).filter((rel) => !isToolOwnedPath(rel))
}

/** 宿主中性的常见非运行时隐藏配置/工具/IDE 目录名（其余非 `.github` 隐藏目录由通用点前缀规则统一拦截）。 */
export const NON_RUNTIME_HIDDEN_DIRS = Object.freeze(new Set([
  '.agents',
  '.semgrep',
  '.depot',
  '.flox',
  '.vscode',
  '.vim',
  '.zed',
  '.idea',
  '.devcontainer',
  '.husky',
]))

/** 非运行时工程辅助、夹具、文档、复现与三方托管目录段名（小写匹配）。 */
export const NON_RUNTIME_SEGMENT_NAMES = Object.freeze(new Set([
  'devenv',
  'e2e-playwright',
  'testdata',
  'fixtures',
  '__mocks__',
  'vendored',
  'docs',
  'test-case',
  'test-cases',
  'qa-repro',
]))

/**
 * 单源判断相对路径是否属于非运行时产物、工具/IDE 隐藏目录或测试夹具目录。
 * - 所有模式恒放行 `.github/workflows/`，恒排除 GitHub Actions 子目录与工具严格托管路径；
 * - 隐藏点目录采用通用宿主中性规则（排除所有非 `.github` 的隐藏父目录），绝不硬编码特定 AI 宿主名；
 * - `preserveUserExtensions: true` 时放行用户自定义 `.agents/skills/<custom>/` 与 `USER_EXTENSION_SLOTS`。
 */
export function isNonRuntimeArtifactPath(rel, { preserveUserExtensions = false, ignoreDocsAndFixtures = true } = {}) {
  const raw = normalizeRelPath(rel)
  if (!raw) return false
  const isExplicitDir = raw.endsWith('/')
  const p = raw.replace(/\/+$/, '')
  if (!p) return false

  if (isToolOwnedPath(p)) return true

  if (p === '.github/workflows' || p.startsWith('.github/workflows/')) {
    if (!ignoreDocsAndFixtures) return false
    const tailSegs = p.slice('.github/workflows'.length).split('/').filter(Boolean)
    return tailSegs.some((s) => NON_RUNTIME_SEGMENT_NAMES.has(s.toLowerCase()))
  }
  if (p === '.github/actions' || p.startsWith('.github/actions/')) return true

  if (p === '.agents' || p.startsWith('.agents/')) {
    if (!preserveUserExtensions) return true
    if (isUserExtensionSlot(p)) return false
    if (p === '.agents' || p === '.agents/skills' || p.startsWith('.agents/skills/')) return false
    if (p === '.agents/forge-overlays' || p === '.agents/extensions') return false
    return true
  }

  const segs = p.split('/').filter(Boolean)
  const dirSegs = isExplicitDir ? segs : segs.slice(0, -1)
  for (let i = 0; i < dirSegs.length; i += 1) {
    const seg = dirSegs[i]
    const low = seg.toLowerCase()
    if (low === '.github') {
      if (segs[i + 1]?.toLowerCase() === 'actions') return true
      continue
    }
    if (seg.startsWith('.') && seg.length > 1 && seg !== '..') return true
    if (ignoreDocsAndFixtures && NON_RUNTIME_SEGMENT_NAMES.has(low)) return true
  }

  const last = segs[segs.length - 1]?.toLowerCase() ?? ''
  if (NON_RUNTIME_HIDDEN_DIRS.has(last)) return true
  if (ignoreDocsAndFixtures && NON_RUNTIME_SEGMENT_NAMES.has(last)) return true
  return false
}

function stripWrapQuotesLocal(val) {
  const s = String(val ?? '').trim()
  if ((s.startsWith('`') && s.endsWith('`')) || (s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).trim()
  }
  return s
}

const DECISION_DISABLE_VAL_RE = /^(?:none|skip|off|false|不启用|不使用|不配置|暂不|不适用|跳过)(?=$|[\s，,。；;：:（(])/i

/** 从 AGENTS.md 的「## 取舍」节读出已表态键值映射，返回 `Map<id, value>`（兼容 `- git-hooks: no-git-hooks` 与 `- ci: none` 归一化）。 */
export function readDecisionMap(agentsText) {
  const map = new Map()
  if (typeof agentsText !== 'string') return map
  const lines = agentsText.replace(/\r\n/g, '\n').split('\n')
  let inSection = false
  for (const line of lines) {
    if (/^##\s+取舍(?:\s|$|[（(:：])/.test(line.trim())) { inSection = true; continue }
    if (inSection && /^#{1,2}\s+/.test(line)) break
    if (!inSection) continue
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('<!--') || trimmed.startsWith('>') || trimmed.startsWith('```')) continue
    const m = /^\s*(?:[-*]\s*)?`?([a-z][a-z0-9._-]*)`?\s*[:：]\s*(.*)$/.exec(line)
    if (m) {
      const key = m[1]
      const val = m[2].trim()
      map.set(key, val)
      const cleanVal = stripWrapQuotesLocal(val)
      if (key === 'git-hooks' && (/^no-git-hooks\b/i.test(cleanVal) || DECISION_DISABLE_VAL_RE.test(cleanVal))) {
        if (!map.has('no-git-hooks')) map.set('no-git-hooks', val)
      }
      if (key === 'ci' && (/^no-ci\b/i.test(cleanVal) || DECISION_DISABLE_VAL_RE.test(cleanVal))) {
        if (!map.has('no-ci')) map.set('no-ci', val)
      }
      continue
    }
    const bare = /^\s*(?:[-*]\s*)?`?([a-z][a-z0-9._-]*)`?\s*(?:<!--[\s\S]*?-->)?\s*$/.exec(line)
    if (bare) map.set(bare[1], 'true')
  }
  return map
}

/** 单源提取 AGENTS.md 中的 `evergreen-docs`、`non-governed-docs` 与「## 改哪看哪」耦合路径（零循环依赖）。 */
export function parseAgentsDocLists(agentsText) {
  const evergreenDocs = []
  const nonGovernedDocs = []
  const coupledPaths = []
  const lines = String(agentsText ?? '').replace(/\r\n/g, '\n').split('\n')
  let activeKey = null
  let inCoupled = false
  for (const line of lines) {
    const trimmed = line.trim()
    if (/^##\s+改哪看哪(?:\s|$|[（(:：])/.test(trimmed)) { inCoupled = true; continue }
    if (inCoupled && /^##\s+/.test(trimmed)) inCoupled = false
    if (inCoupled && trimmed.startsWith('|')) {
      for (const m of trimmed.matchAll(/`([^`\n]+\.[a-z0-9_-]+)`/gi)) {
        const p = normalizeRelPath(m[1].trim())
        if (p && !p.includes('*') && !p.includes('<') && !/\s/.test(p)) coupledPaths.push(p)
      }
    }
    if (/^(?:```|~~~)/.test(trimmed)) { activeKey = null; continue }
    if (activeKey) {
      if (/^[-*]\s+/.test(trimmed) && /^\s+[-*]/.test(line)) {
        const item = stripWrapQuotesLocal(trimmed.replace(/^[-*]\s+/, '').replace(/\s+#.*$/, ''))
        if (item && !/^(?:none|\(none\)|null|n\/a|无|\(无\)|暂无|-|<[^>\n]+>)$/i.test(item)) {
          (activeKey === 'evergreen' ? evergreenDocs : nonGovernedDocs).push(item)
        }
        continue
      }
      if (trimmed !== '' && !trimmed.startsWith('#')) activeKey = null
      else continue
    }
    const kv = /^(?:[-*]\s+)?`?(evergreen-docs|non-governed-docs)`?\s*:\s*(.*)$/i.exec(trimmed)
    if (!kv) continue
    const key = kv[1].toLowerCase() === 'evergreen-docs' ? 'evergreen' : 'nonGoverned'
    const rawVal = kv[2].replace(/(?:^|\s)#.*$/, '').trim()
    if (!rawVal) activeKey = key
    else if (!/^(?:none|\(none\)|null|n\/a|无|\(无\)|暂无|-)$/i.test(stripWrapQuotesLocal(rawVal))) {
      const inner = rawVal.startsWith('[') && rawVal.endsWith(']') ? rawVal.slice(1, -1) : rawVal
      for (const part of inner.split(/[,，]/)) {
        const item = stripWrapQuotesLocal(part)
        if (item && !/^(?:none|null|<[^>\n]+>)$/i.test(item)) (key === 'evergreen' ? evergreenDocs : nonGovernedDocs).push(item)
      }
    }
  }
  return { evergreenDocs, nonGovernedDocs, coupledPaths }
}
