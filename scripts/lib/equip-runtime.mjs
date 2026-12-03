/**
 * equip-runtime.mjs —— 外部锁版本运行时（thin-runtime）与本仓自举（vendored）分轨原语。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块）：
 *   1. 自举分轨：目标仓含 `kit/skills/` 时强制锁定 `vendored` 字节镜像；外部目标仓默认 `thin-runtime`（保留 `--vendor` 兜底）；
 *   2. 锁版本缓存：计算 `kit/skills/**` 确定性树哈希 `runtimeSha256` 并同步至 `~/.project-forge/runtimes/<version>/`（绝不联网）；
 *   3. 薄发现桩：为 8 套研发技能生成精简合法 YAML frontmatter 发现桩 + 独立 `pf-run.mjs` + 目标仓初始 adapter.json。
 */

import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import { normalizedSha256, walkKitFiles } from './equip-bootstrap.mjs'
import { writeAtomic } from './fs-atomic.mjs'
import { isMacOsMetadata } from './protocol.mjs'
import { posixPath, readJsonSafe } from './text.mjs'

export const EQUIP_MODES = Object.freeze({
  THIN_RUNTIME: 'thin-runtime',
  VENDORED: 'vendored',
})

const SKILL_ROUTE_MAP = Object.freeze({
  'dev-explore': 'doc-locate',
  'dev-plan': 'doc-plan',
  'dev-flow': 'flow',
  'dev-edit': 'edit-gate',
  'dev-review': 'review-pack',
  'dev-verify-tools': 'verify-tools',
  'dev-govern': 'govern-audit',
  'dev-iterate': 'iterate',
})

/** 目标目录含 `kit/skills/` 即判定为本仓自举（必须锁定 `vendored` 字节镜像）。 */
export function isSelfBootstrapRepo(targetDir) {
  const root = resolve(targetDir)
  return existsSync(join(root, 'kit', 'skills'))
}

/** 根据目标仓身份、显式开关与既有清单决定装配模式（`vendored` | `thin-runtime`）。 */
export function resolveEquipMode(targetDir, {
  vendor = false,
  thinRuntime = false,
  existingManifest = null,
  kitDir = null,
  defaultKitDir = null,
} = {}) {
  if (isSelfBootstrapRepo(targetDir)) return EQUIP_MODES.VENDORED
  if (vendor) return EQUIP_MODES.VENDORED
  if (thinRuntime) return EQUIP_MODES.THIN_RUNTIME
  if (kitDir && defaultKitDir && resolve(kitDir) !== resolve(defaultKitDir)) {
    return EQUIP_MODES.VENDORED
  }
  if (existingManifest && typeof existingManifest === 'object') {
    if (existingManifest.mode === EQUIP_MODES.VENDORED) return EQUIP_MODES.VENDORED
    if (existingManifest.mode === EQUIP_MODES.THIN_RUNTIME) return EQUIP_MODES.THIN_RUNTIME
    const keys = Object.keys(existingManifest.files ?? {})
    if (keys.some((k) => k.endsWith('.mjs') && k !== 'pf-run.mjs')) return EQUIP_MODES.VENDORED
  }
  return EQUIP_MODES.THIN_RUNTIME
}

const SAFE_VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

/** 校验锁版本运行时标识合法性（禁止 `.`、`..`、路径分隔符与前缀点穿越）。 */
export function isValidRuntimeVersion(version) {
  const s = String(version ?? '').trim()
  if (!s || s === '.' || s === '..' || s.includes('..') || s.includes('/') || s.includes('\\') || s.includes('\0')) {
    return false
  }
  return SAFE_VERSION_RE.test(s)
}

/** 解析用户级锁版本运行时缓存目录（默认 `~/.project-forge/runtimes/<version>`，硬拦截路径穿越）。 */
export function resolveGlobalRuntimeRoot(version, { env = process.env } = {}) {
  const cleanVer = String(version ?? '').trim()
  if (!isValidRuntimeVersion(cleanVer)) {
    throw Object.assign(
      new Error(`BLOCKED_RUNTIME_SHA_MISMATCH: 非法 runtimeVersion「${cleanVer}」（禁止路径穿越或分隔符）。`),
      { code: 'BLOCKED_RUNTIME_SHA_MISMATCH', exitCode: 3 },
    )
  }
  const explicitCache = String(env?.PF_RUNTIME_CACHE_DIR ?? '').trim()
  const home = String(env?.HOME || env?.USERPROFILE || '').trim() || homedir()
  const cacheBase = resolve(explicitCache || join(resolve(home), '.project-forge', 'runtimes'))
  const candidate = resolve(cacheBase, cleanVer)
  const rel = relative(cacheBase, candidate)
  if (!rel || rel === '.' || rel.startsWith('..') || isAbsolute(rel)) {
    throw Object.assign(
      new Error(`BLOCKED_RUNTIME_SHA_MISMATCH: runtimeVersion「${cleanVer}」越出锁版本缓存根目录。`),
      { code: 'BLOCKED_RUNTIME_SHA_MISMATCH', exitCode: 3 },
    )
  }
  return candidate
}

/** 计算 `kit/skills/**` 确定性目录树 SHA-256（与 `pf-run.mjs` 离线校验算法逐字节一致）。 */
export function computeRuntimeTreeSha256(kitFilesMap) {
  const hash = createHash('sha256')
  const sortedKeys = [...kitFilesMap.keys()].sort()
  for (const rel of sortedKeys) {
    const entry = kitFilesMap.get(rel)
    if (!entry?.sha256) continue
    hash.update(`${rel}\0${entry.sha256}\n`, 'utf8')
  }
  return hash.digest('hex')
}

function walkRuntimeDirFiles(rootDir) {
  const files = new Map()
  if (!existsSync(rootDir)) return files
  const stack = [resolve(rootDir)]
  while (stack.length > 0) {
    const cur = stack.pop()
    let entries = []
    try { entries = readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)) } catch { continue }
    for (const e of entries) {
      if (isMacOsMetadata(e.name) || e.name.startsWith('.') || /\.tmp-\d+-\d+-\d+$/.test(e.name)) continue
      const full = join(cur, e.name)
      let isSym = e.isSymbolicLink()
      if (!isSym) {
        try { isSym = lstatSync(full).isSymbolicLink() } catch { isSym = false }
      }
      if (isSym) {
        throw Object.assign(
          new Error(`BLOCKED_RUNTIME_SHA_MISMATCH: 运行时缓存目录含非法符号链接：${full}`),
          { code: 'BLOCKED_RUNTIME_SHA_MISMATCH', exitCode: 3 },
        )
      }
      if (e.isDirectory()) {
        stack.push(full)
      } else if (e.isFile()) {
        const rel = posixPath(relative(rootDir, full))
        try {
          const buf = readFileSync(full)
          files.set(rel, { buf, sha256: normalizedSha256(buf) })
        } catch (err) {
          if (err?.code === 'ENOENT') continue
          throw err
        }
      }
    }
  }
  return files
}

function writeCacheFileConcurrentSafe(dest, buf, expectedSha = null) {
  try {
    writeAtomic(dest, buf)
  } catch (err) {
    if (existsSync(dest)) {
      try {
        const onDisk = readFileSync(dest)
        if (!expectedSha || normalizedSha256(onDisk) === expectedSha) return
      } catch { /* fall through */ }
    }
    throw err
  }
}

/** 离线同步 `kit/skills/**` 到锁版本缓存 `~/.project-forge/runtimes/<version>/`。 */
export function syncLockedRuntimeCache(kitDir, version, { env = process.env, dryRun = false, kitFiles = null } = {}) {
  const fullFiles = kitFiles ?? walkKitFiles(kitDir)
  const runtimeSha256 = computeRuntimeTreeSha256(fullFiles)
  const cacheDir = resolveGlobalRuntimeRoot(version, { env })
  const metaPath = join(cacheDir, '.pf-runtime.json')

  const existingMeta = readJsonSafe(metaPath)
  let alreadySynced = false
  if (existingMeta?.runtimeSha256 === runtimeSha256 && existsSync(cacheDir)) {
    const diskFiles = walkRuntimeDirFiles(cacheDir)
    alreadySynced = computeRuntimeTreeSha256(diskFiles) === runtimeSha256
  }
  if (alreadySynced || dryRun) {
    return { cacheDir, runtimeVersion: version, runtimeSha256, synced: !dryRun && !alreadySynced, cached: alreadySynced }
  }

  mkdirSync(cacheDir, { recursive: true })
  const diskFiles = walkRuntimeDirFiles(cacheDir)
  for (const rel of diskFiles.keys()) {
    if (!fullFiles.has(rel)) {
      try { rmSync(join(cacheDir, rel), { force: true }) } catch { /* ignore */ }
    }
  }
  for (const [rel, src] of fullFiles.entries()) {
    const dest = join(cacheDir, rel)
    const prev = diskFiles.get(rel)
    if (prev && prev.sha256 === src.sha256) continue
    mkdirSync(dirname(dest), { recursive: true })
    writeCacheFileConcurrentSafe(dest, src.buf, src.sha256)
  }
  writeCacheFileConcurrentSafe(metaPath, Buffer.from(`${JSON.stringify({ schemaVersion: 1, runtimeVersion: version, runtimeSha256 }, null, 2)}\n`, 'utf8'))
  return { cacheDir, runtimeVersion: version, runtimeSha256, synced: true, cached: false }
}

function extractSkillFrontmatterSummary(rawText, fallbackName) {
  const text = String(rawText ?? '').replace(/\r\n/g, '\n')
  const fmMatch = /^---\n([\s\S]*?)\n---/.exec(text)
  let name = fallbackName
  let description = `${fallbackName} engineering skill.`
  if (fmMatch) {
    const lines = fmMatch[1].split('\n')
    for (let i = 0; i < lines.length; i += 1) {
      const nm = /^name:\s*["']?([^"'\n]+)["']?\s*$/.exec(lines[i])
      if (nm) name = nm[1].trim()
      const dm = /^description:\s*(.*)$/.exec(lines[i])
      if (dm) {
        const inline = dm[1].trim()
        if (inline && inline !== '>' && inline !== '|' && inline !== '>-' && inline !== '|-') {
          description = inline.replace(/^["']|["']$/g, '').trim()
        } else {
          const block = []
          for (let j = i + 1; j < lines.length; j += 1) {
            if (!/^\s+/.test(lines[j])) break
            block.push(lines[j].trim())
          }
          if (block.length > 0) description = block.join(' ').trim()
        }
      }
    }
  }
  const compactDesc = description.replace(/\s+/g, ' ').slice(0, 140).replace(/"/g, "'")
  return { name, description: compactDesc }
}

/** 为外部目标仓生成极简薄发现桩（保持合法 YAML frontmatter 与 pf-run 路由）。 */
export function renderThinSkillStub(skillName, fullSkillMdText, runtimeVersion = '0.0.0') {
  const { name, description } = extractSkillFrontmatterSummary(fullSkillMdText, skillName)
  const route = SKILL_ROUTE_MAP[skillName] ?? skillName
  const extraLines = skillName === 'dev-verify-tools'
    ? ['架构全景图默认仓外输出（`.git/project-forge-flow/visuals/architecture-map.html`），禁止将渲染 HTML 拷贝进仓库或另行手写架构 HTML。']
    : []
  return [
    '---',
    `name: ${name}`,
    `description: "${description}"`,
    'metadata:',
    '  mode: thin-runtime',
    `  route: ${route}`,
    '---',
    `# ${name}`,
    '',
    `Run via \`node ".agents/skills/pf-run.mjs" ${route} [args]\` (runtime v${runtimeVersion}).`,
    ...extraLines,
    '',
  ].join('\n')
}

/** 从完整 `kitFiles` 派生 `thin-runtime` 目标仓落盘文件集（薄发现桩 + 独立 `pf-run.mjs`）。 */
export function buildThinRuntimeKitFiles(kitDir, fullKitFiles, { forgeVersion = '0.0.0' } = {}) {
  const thin = new Map()
  const skillNames = [...new Set(
    [...fullKitFiles.keys()]
      .filter((rel) => /^[^/]+\/SKILL\.md$/.test(rel) && !rel.startsWith('lib/'))
      .map((rel) => rel.split('/')[0]),
  )].sort()

  for (const skill of skillNames) {
    const srcEntry = fullKitFiles.get(`${skill}/SKILL.md`)
    if (!srcEntry) continue
    const stubText = renderThinSkillStub(skill, srcEntry.buf.toString('utf8'), forgeVersion)
    const buf = Buffer.from(stubText, 'utf8')
    thin.set(`${skill}/SKILL.md`, { abs: srcEntry.abs, buf, sha256: normalizedSha256(buf) })
  }
  const pfRunSrc = fullKitFiles.get('pf-run.mjs')
  if (pfRunSrc) {
    thin.set('pf-run.mjs', pfRunSrc)
  }
  return thin
}

function detectInitialAdapterArchitecture(root) {
  for (const rel of ['docs/TDD.md', 'ARCHITECTURE.md', 'docs/ARCHITECTURE.md']) {
    if (existsSync(join(root, rel))) return rel
  }
  try {
    const rootMds = readdirSync(root, { withFileTypes: true })
      .filter((e) => e.isFile() && !isMacOsMetadata(e.name) && /\.md$/i.test(e.name))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b))
    const tddSuffix = rootMds.find((name) => /(?:^|-)TDD\.md$/i.test(name))
    if (tddSuffix) return tddSuffix
    const tddAny = rootMds.find((name) => /TDD/i.test(name))
    if (tddAny) return tddAny
  } catch { /* ignore */ }
  return 'docs/TDD.md'
}

/** 若外部目标仓尚无适配器配置文件，落盘精简 v2 初始 adapter.json（绝不覆盖已有配置）。 */
export function ensureInitialRepoAdapter(targetDir, { dryRun = false } = {}) {
  const root = resolve(targetDir)
  const rel = '.project-forge/adapter.json'
  const abs = join(root, rel)
  if (existsSync(abs)) return { created: false, path: rel }
  const doc = {
    schemaVersion: 2,
    governanceTier: 'ratchet',
    docs: {
      architecture: detectInitialAdapterArchitecture(root),
      releaseNotes: existsSync(join(root, 'CHANGELOG.md')) ? 'CHANGELOG.md' : 'docs/release-notes',
    },
  }
  const text = `${JSON.stringify(doc, null, 2)}\n`
  if (!dryRun) {
    mkdirSync(dirname(abs), { recursive: true })
    writeAtomic(abs, Buffer.from(text, 'utf8'))
  }
  return { created: true, path: rel }
}

/** 格式化运行时模式摘要，供 review / handoff 复用。 */
export function formatRuntimeModeSummary(manifest) {
  if (!manifest || typeof manifest !== 'object') return ''
  if (manifest.mode === EQUIP_MODES.THIN_RUNTIME) {
    return `thin-runtime@${manifest.runtimeVersion || manifest.forgeVersion || 'unknown'}`
  }
  return manifest.mode === EQUIP_MODES.VENDORED ? 'vendored' : ''
}

/** 将 `ignoredGovernancePaths` 聚合为去重警告文本。 */
export function formatIgnoredGovWarnings(ignoredGovernancePaths) {
  const grouped = new Map()
  for (const x of ignoredGovernancePaths ?? []) {
    const k = `${x.source}::${x.pattern}`
    if (!grouped.has(k)) grouped.set(k, [])
    grouped.get(k).push(x)
  }
  return [...grouped.values()].map((items) => {
    const first = items[0]
    if (items.length === 1) return `关键治理路径被 ${first.source} (${first.pattern}) 遮蔽：${first.path}——${first.advice}`
    const sample = items.slice(0, 2).map((i) => i.path).join('、')
    return `关键治理路径被 ${first.source} (${first.pattern}) 遮蔽（共 ${items.length} 项，如 ${sample} 等）——${first.advice}`
  })
}

/** 构造 `--restore`/`--adopt-custom` 路径与技能过滤匹配器。 */
export function normalizeSkillFilterArg(raw) {
  return posixPath(String(raw ?? '')).trim().replace(/^\.\//, '').replace(/^\.agents\/skills\//, '').replace(/^\/+|\/+$/g, '')
}

export function buildEquipFilterMatcher(option) {
  if (!option) return null
  if (option === true) return () => true
  const list = (Array.isArray(option) ? option : [option]).map(normalizeSkillFilterArg).filter(Boolean)
  if (list.length === 0 || list.includes('*')) return () => true
  return (relOrSkill) => {
    const norm = normalizeSkillFilterArg(relOrSkill)
    return list.some((pat) => norm === pat || norm.startsWith(`${pat}/`))
  }
}
