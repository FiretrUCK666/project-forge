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
export const KIT_SKILL_WARN_BYTES = 14 * 1024
export const KIT_SKILL_MAX_BYTES = 16 * 1024
/** 受管套件清单相对路径（全仓单源）。 */
export const PF_MANIFEST_REL = '.agents/skills/.pf-manifest.json'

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

const AGENTS_REGION_MARK_RE = /^\s*<!--\s*project-forge:\s*(begin|end)\s+(.+?)\s*-->\s*$/

/**
 * 单源计量 `AGENTS.md` 总字节、纯工具托管区字节、用户填充/定制区间字节与受管区外实质手写字节（供 protocol.mjs、govern-docs.mjs、edit-gate.mjs 与 workflow-helpers.mjs 共用）。
 * 跳过围栏代码块与行内示例标记，将配对区间按归属拆分为 `managedBytes` 与 `userFillBytes`，区间外实质正文计入 `unmanagedBytes`。
 */
export function measureAgentsManagedBreakdown(text) {
  const raw = String(text ?? '').replace(/\r\n/g, '\n')
  const bytes = Buffer.byteLength(raw, 'utf8')
  const scanned = scanLines(raw)
  const lines = raw.split('\n')
  const inRegion = new Uint8Array(lines.length)
  const open = new Map()
  let managedBytes = 0
  let userFillBytes = 0
  for (const info of scanned) {
    if (info.inFence) continue
    if (info.line.includes('`') && /`[^`]*<!--|<!--[^>]*-->`/.test(info.line)) continue
    const m = AGENTS_REGION_MARK_RE.exec(info.line)
    if (!m) continue
    const kind = m[1]
    const rest = m[2].trim()
    const custMatch = /^(.*?)\s+customized$/.exec(rest)
    const id = custMatch ? custMatch[1].trim() : rest
    const customized = Boolean(custMatch)
    if (kind === 'begin') {
      open.set(id, { index: info.index, customized })
    } else if (kind === 'end') {
      const opened = open.get(id)
      if (!opened) continue
      open.delete(id)
      for (let idx = opened.index; idx <= info.index; idx += 1) inRegion[idx] = 1
      const segBytes = Buffer.byteLength(lines.slice(opened.index, info.index + 1).join('\n'), 'utf8')
      if (opened.customized || USER_FILL_REGION_IDS.has(id)) {
        userFillBytes += segBytes
      } else {
        managedBytes += segBytes
      }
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
  PF_MANIFEST_REL,
])

/** 用户合法扩展槽路径前缀（由 `equip`、`govern-checks` 豁免，并由 `review-diff` 纳入供应链扫描）。 */
export const USER_EXTENSION_SLOTS = Object.freeze([
  '.agents/forge-overlays/',
  '.agents/extensions/',
  '.agents/forge-hooks.json',
  '.githooks/pre-push.local',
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
export function isNonRuntimeArtifactPath(rel, { preserveUserExtensions = false } = {}) {
  const raw = normalizeRelPath(rel)
  if (!raw) return false
  const isExplicitDir = raw.endsWith('/')
  const p = raw.replace(/\/+$/, '')
  if (!p) return false

  if (isToolOwnedPath(p)) return true

  if (p === '.github/workflows' || p.startsWith('.github/workflows/')) {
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
    if (seg.startsWith('.') && seg.length > 1) return true
    if (NON_RUNTIME_SEGMENT_NAMES.has(low)) return true
  }

  const last = segs[segs.length - 1]?.toLowerCase() ?? ''
  if (NON_RUNTIME_HIDDEN_DIRS.has(last) || NON_RUNTIME_SEGMENT_NAMES.has(last)) return true
  return false
}
