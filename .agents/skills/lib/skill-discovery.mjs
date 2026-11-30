/**
 * skill-discovery.mjs —— 零第三方依赖的单源内置/自有技能扫描与 YAML metadata 解析器。
 *
 * 严格零外部依赖（仅 Node 18+ 内置模块与同层 git.mjs），供 kit/skills/lib/cli.mjs 与
 * scripts/lib/protocol.mjs 共同复用，严守 arch-rules 单向隔离边界。
 */

import { createHash } from 'node:crypto'
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { COMMON_SKIP_DIRS, isMacOsJunkPath, posixPath, readTextSafe } from './git.mjs'
import { indentOf, parseYamlScalar, readYamlBlockScalar } from './doc-frontmatter.mjs'

export const DEFAULT_KIT_SKILLS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const UNIFIED_SKILL_NAMES = Object.freeze([
  'dev-explore',
  'dev-plan',
  'dev-edit',
  'dev-flow',
  'dev-verify-tools',
  'dev-review',
  'dev-iterate',
  'dev-govern',
])
const SKIP_CONTAINERS = new Set([
  ...COMMON_SKIP_DIRS,
  '.git', '.worktrees', '.github', '.agents', 'fixtures', 'testdata', 'vendor', 'third_party', '__mocks__',
])
const KEY_VAL_RE = /^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/

function nextMeaningfulIndex(lines, startIdx) {
  let i = startIdx
  while (i < lines.length) {
    const t = lines[i].trim()
    if (t && !t.startsWith('#')) return i
    i += 1
  }
  return lines.length
}

function parseYamlSequence(lines, startIdx, seqIndent, syntaxErrors) {
  const items = []
  let i = startIdx
  while (i < lines.length) {
    i = nextMeaningfulIndex(lines, i)
    if (i >= lines.length) break
    const line = lines[i]
    const ind = indentOf(line)
    if (ind < seqIndent) break
    if (ind > seqIndent) {
      syntaxErrors.push(`YAML 序列缩进异常（第 ${i + 2} 行）：${line}`)
      i += 1
      continue
    }
    const trimmed = line.slice(seqIndent)
    if (!trimmed.startsWith('- ') && trimmed !== '-') break
    const afterDash = trimmed === '-' ? '' : trimmed.slice(2).trim()
    if (!afterDash) {
      const nextIdx = nextMeaningfulIndex(lines, i + 1)
      if (nextIdx < lines.length && indentOf(lines[nextIdx]) > seqIndent) {
        const sub = parseYamlMapping(lines, nextIdx, seqIndent + 1, syntaxErrors)
        items.push(sub.value)
        i = sub.nextIdx
      } else {
        items.push(null)
        i += 1
      }
      continue
    }
    const inlineKv = KEY_VAL_RE.exec(afterDash)
    if (inlineKv) {
      const entry = {}
      const key = inlineKv[1]
      const tail = inlineKv[2].trim()
      if (/^[|>][+-]?$/.test(tail)) {
        const blk = readYamlBlockScalar(lines, i + 1, seqIndent, tail)
        entry[key] = blk.value
        i = blk.nextIdx
      } else if (!tail) {
        const nextIdx = nextMeaningfulIndex(lines, i + 1)
        if (nextIdx < lines.length && indentOf(lines[nextIdx]) > seqIndent + 2) {
          const sub = parseYamlMapping(lines, nextIdx, seqIndent + 3, syntaxErrors)
          entry[key] = sub.value
          i = sub.nextIdx
        } else {
          entry[key] = null
          i += 1
        }
      } else {
        entry[key] = parseYamlScalar(tail)
        i += 1
      }
      const contIdx = nextMeaningfulIndex(lines, i)
      if (contIdx < lines.length && indentOf(lines[contIdx]) > seqIndent) {
        const rest = parseYamlMapping(lines, contIdx, seqIndent + 1, syntaxErrors)
        Object.assign(entry, rest.value)
        i = rest.nextIdx
      }
      items.push(entry)
      continue
    }
    items.push(parseYamlScalar(afterDash))
    i += 1
  }
  return { value: items, nextIdx: i }
}

function parseYamlMapping(lines, startIdx, minIndent, syntaxErrors) {
  const firstIdx = nextMeaningfulIndex(lines, startIdx)
  if (firstIdx >= lines.length) return { value: {}, nextIdx: firstIdx }
  const mapIndent = indentOf(lines[firstIdx])
  if (mapIndent < minIndent) return { value: {}, nextIdx: firstIdx }

  const obj = {}
  let i = firstIdx
  while (i < lines.length) {
    i = nextMeaningfulIndex(lines, i)
    if (i >= lines.length) break
    const line = lines[i]
    const ind = indentOf(line)
    if (ind < mapIndent) break
    if (ind > mapIndent) {
      syntaxErrors.push(`YAML 映射缩进异常（第 ${i + 2} 行）：${line}`)
      i += 1
      continue
    }
    if (/^\s*-\s+/.test(line)) break
    const kv = KEY_VAL_RE.exec(line.slice(mapIndent))
    if (!kv) {
      syntaxErrors.push(`Frontmatter 第 ${i + 2} 行格式无效：${line}`)
      i += 1
      continue
    }
    const key = kv[1]
    const tail = kv[2].trim()
    if (/^[|>][+-]?$/.test(tail)) {
      const blk = readYamlBlockScalar(lines, i + 1, mapIndent, tail)
      obj[key] = blk.value
      i = blk.nextIdx
      continue
    }
    if (!tail) {
      const nextIdx = nextMeaningfulIndex(lines, i + 1)
      if (nextIdx < lines.length && indentOf(lines[nextIdx]) > mapIndent) {
        const nextLine = lines[nextIdx].trimStart()
        if (nextLine.startsWith('- ') || nextLine === '-') {
          const seq = parseYamlSequence(lines, nextIdx, indentOf(lines[nextIdx]), syntaxErrors)
          obj[key] = seq.value
          i = seq.nextIdx
        } else if (KEY_VAL_RE.test(nextLine)) {
          const sub = parseYamlMapping(lines, nextIdx, mapIndent + 1, syntaxErrors)
          obj[key] = sub.value
          i = sub.nextIdx
        } else {
          const blk = readYamlBlockScalar(lines, i + 1, mapIndent, '>')
          obj[key] = blk.value
          i = blk.nextIdx
        }
      } else {
        obj[key] = null
        i += 1
      }
      continue
    }
    obj[key] = parseYamlScalar(tail)
    i += 1
  }
  return { value: obj, nextIdx: i }
}

/** 零依赖解析 SKILL.md YAML Frontmatter（含多行 description 与嵌套 metadata）。 */
export function parseSkillFrontmatter(text) {
  const norm = String(text ?? '').replace(/\r\n/g, '\n')
  if (!norm.startsWith('---\n') && norm !== '---') {
    return {
      hasFrontmatter: false, malformed: false, valid: false,
      syntaxErrors: ['缺少 YAML Frontmatter（首行 ---）'], data: {}, body: norm,
    }
  }
  const fmMatch = /^---\n([\s\S]*?)\n---(?:\n([\s\S]*))?$/.exec(norm)
    ?? /^---\n---(?:\n([\s\S]*))?$/.exec(norm)
  if (!fmMatch) {
    return {
      hasFrontmatter: false, malformed: true, valid: false,
      syntaxErrors: ['Frontmatter 缺少闭合 --- 分隔行'], data: {}, body: norm,
    }
  }
  const fmRaw = fmMatch.length === 3 ? fmMatch[1] : ''
  const body = fmMatch.length === 3 ? (fmMatch[2] ?? '') : (fmMatch[1] ?? '')
  const lines = fmRaw ? fmRaw.split('\n') : []
  const syntaxErrors = []
  if (lines.some((l) => /^\t+/.test(l))) syntaxErrors.push('YAML Frontmatter 不支持 Tab 缩进')
  const { value: data } = parseYamlMapping(lines, 0, 0, syntaxErrors)
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  const description = typeof data.description === 'string' ? data.description.replace(/\s+/g, ' ').trim() : ''
  const malformed = syntaxErrors.length > 0
  return {
    hasFrontmatter: true,
    malformed,
    valid: !malformed && Boolean(name && description),
    syntaxErrors,
    data,
    name,
    description,
    body,
  }
}

export function summarizeSkillDescription(desc, maxLen = 80) {
  if (!desc) return undefined
  const collapsed = String(desc).replace(/\s+/g, ' ').trim()
  if (!collapsed) return undefined
  if (maxLen > 80 && collapsed.length <= maxLen) return collapsed
  const sentence = collapsed.split(/[。！？!?]|(?<=\.)\s+/)[0].trim() || collapsed
  if (sentence.length <= maxLen) return sentence
  return `${sentence.slice(0, Math.max(1, maxLen - 3)).trimEnd()}...`
}

function normalizeExtraRoutes(rawRoutes) {
  if (!Array.isArray(rawRoutes)) return []
  return rawRoutes
    .filter((r) => r && typeof r === 'object')
    .map((r) => ({
      order: Number.isFinite(Number(r.order)) ? Number(r.order) : 100,
      intent: String(r.intent ?? r.intent_remote ?? '').trim(),
      ...(r.intent_local || r.intentLocal ? { intentLocal: String(r.intent_local ?? r.intentLocal).trim() } : {}),
      script: String(r.script ?? '').trim(),
    }))
    .filter((r) => r.intent && r.script)
}

/** 扫描 `kit/skills/` 并解析内置技能元数据，返回按 `order` 升序排列的列表与诊断信息。 */
export function discoverKitSkillsDetailed(kitSkillsRoot = DEFAULT_KIT_SKILLS_DIR) {
  const root = resolve(kitSkillsRoot)
  const skills = []
  const diagnostics = []
  if (!existsSync(root)) return { skills, diagnostics }

  let entries = []
  try {
    entries = readdirSync(root, { withFileTypes: true })
      .filter((e) => !e.name.startsWith('.') && e.name !== 'lib' && e.name !== 'templates' && !isMacOsJunkPath(e.name))
      .sort((a, b) => a.name.localeCompare(b.name))
  } catch (err) {
    diagnostics.push({ dir: root, message: `无法读取技能目录：${err instanceof Error ? err.message : String(err)}` })
    return { skills, diagnostics }
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const skillDir = join(root, entry.name)
    const entryName = existsSync(join(skillDir, 'SKILL.md'))
      ? 'SKILL.md'
      : (existsSync(join(skillDir, 'skill.md')) ? 'skill.md' : null)
    if (!entryName) continue

    const relSkill = `${entry.name}/${entryName}`
    const raw = readTextSafe(join(skillDir, entryName))
    if (raw === undefined) {
      diagnostics.push({ dir: entry.name, dirName: entry.name, file: relSkill, message: `无法读取 ${relSkill}` })
      continue
    }
    const fm = parseSkillFrontmatter(raw)
    if (!fm.valid) {
      const reason = fm.syntaxErrors.length > 0
        ? fm.syntaxErrors.join('；')
        : '缺少必填 YAML frontmatter 字段 name 或 description'
      diagnostics.push({ dir: entry.name, dirName: entry.name, file: relSkill, message: `${relSkill} 格式无效：${reason}` })
      continue
    }

    const meta = fm.data.metadata && typeof fm.data.metadata === 'object' && !Array.isArray(fm.data.metadata)
      ? fm.data.metadata
      : {}

    const hasOrder = meta.order !== undefined && meta.order !== null && String(meta.order).trim() !== ''
    const orderNum = hasOrder ? Number(meta.order) : 500
    if (!Number.isFinite(orderNum)) {
      diagnostics.push({
        dir: entry.name, dirName: entry.name, file: relSkill,
        message: `${relSkill} metadata.order 必须为有限数字：${meta.order}`,
      })
      continue
    }
    const order = orderNum
    const summary = summarizeSkillDescription(fm.description) ?? ''
    const intent = String(meta.intent ?? (summary || fm.description || fm.name)).trim()
    const intentLocal = meta.intent_local ? String(meta.intent_local).trim() : undefined
    const script = String(meta.script ?? '').trim()
    const fallback = String(meta.fallback ?? `按原生 git 与项目流程手动执行（未装配 ${fm.name} 技能）`).trim()

    skills.push({
      dirName: entry.name,
      name: fm.name,
      description: fm.description,
      summary,
      intent,
      ...(intentLocal ? { intentLocal } : {}),
      script,
      order,
      fallback,
      extraRoutes: normalizeExtraRoutes(meta.extra_routes),
      path: `.agents/skills/${entry.name}/SKILL.md`,
    })
  }

  skills.sort((a, b) => (a.order - b.order) || a.dirName.localeCompare(b.dirName))
  return { skills, diagnostics }
}

/** 扫描 `kit/skills/` 并按 `order` 升序返回标准化内置技能描述符列表。 */
export function discoverKitSkills(kitSkillsRoot = DEFAULT_KIT_SKILLS_DIR) {
  return discoverKitSkillsDetailed(kitSkillsRoot).skills
}

function collectManifestManagedDirs(manifest) {
  const managed = new Set()
  if (!manifest || typeof manifest !== 'object' || !manifest.files || typeof manifest.files !== 'object' || Array.isArray(manifest.files)) {
    return { hasValidFiles: false, managed }
  }
  for (const key of Object.keys(manifest.files)) {
    const clean = posixPath(key).replace(/^\.agents\/skills\//, '').replace(/^\/+/, '')
    const top = clean.split('/')[0]
    if (top && top !== 'lib') managed.add(top)
  }
  return { hasValidFiles: true, managed }
}

function sha256Normalized(text) {
  return createHash('sha256').update(String(text ?? '').replace(/\r\n/g, '\n'), 'utf8').digest('hex')
}

export function listCustomContainers(repoRoot, knownDirs = null) {
  const root = resolve(repoRoot)
  const sourceContainers = []
  const hiddenContainers = []
  const dirList = Array.isArray(knownDirs) ? knownDirs : (knownDirs instanceof Set ? [...knownDirs] : null)
  const dirSet = dirList ? new Set(dirList.map((d) => posixPath(d))) : null
  if (dirSet) {
    const kitNorm = resolve(DEFAULT_KIT_SKILLS_DIR)
    for (const rel of dirSet) {
      const parts = rel.split('/')
      if (parts.some((seg) => !seg || SKIP_CONTAINERS.has(seg))) continue
      if (parts[0].startsWith('.')) {
        if (parts.length === 2 && parts[1] === 'skills') hiddenContainers.push(rel)
        continue
      }
      if (parts.some((seg, i) => i < parts.length - 1 && (seg.startsWith('.') || seg === 'skills'))) continue
      if (parts.length <= 17 && parts[parts.length - 1] === 'skills') {
        if (resolve(root, rel) !== kitNorm) sourceContainers.push(rel)
      }
    }
    const agentsContainers = []
    for (const rel of ['.agents/skills', '.agents/extensions']) {
      if (dirSet.has(rel)) agentsContainers.push(rel)
      else {
        try {
          if (existsSync(join(root, rel)) && statSync(join(root, rel)).isDirectory()) agentsContainers.push(rel)
        } catch { /* ignore */ }
      }
    }
    return [...new Set([...sourceContainers.sort(), ...agentsContainers, ...hiddenContainers.sort()])]
  }
  const seenReal = new Set()

  const walkNested = (absDir, relPrefix, depth) => {
    if (depth > 16) return
    let realDir = absDir
    try { realDir = realpathSync(absDir) } catch { return }
    if (seenReal.has(realDir)) return
    seenReal.add(realDir)

    let entries = []
    try {
      entries = readdirSync(absDir, { withFileTypes: true })
        .filter((e) => !isMacOsJunkPath(e.name))
        .sort((a, b) => a.name.localeCompare(b.name))
    } catch { return }

    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
      if (SKIP_CONTAINERS.has(entry.name)) continue
      const nextRel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name
      const nextAbs = join(absDir, entry.name)
      try {
        if (!statSync(nextAbs).isDirectory()) continue
      } catch { continue }
      if (entry.name.startsWith('.')) {
        if (depth === 0) {
          const sub = join(nextAbs, 'skills')
          try {
            if (existsSync(sub) && statSync(sub).isDirectory()) hiddenContainers.push(`${nextRel}/skills`)
          } catch { /* ignore */ }
        }
        continue
      }
      if (entry.name === 'skills') {
        if (resolve(nextAbs) !== resolve(DEFAULT_KIT_SKILLS_DIR)) sourceContainers.push(nextRel)
        continue
      }
      walkNested(nextAbs, nextRel, depth + 1)
    }
  }

  walkNested(root, '', 0)
  const agentsContainers = []
  for (const rel of ['.agents/skills', '.agents/extensions']) {
    const abs = join(root, rel)
    try {
      if (existsSync(abs) && statSync(abs).isDirectory()) agentsContainers.push(rel)
    } catch { /* ignore */ }
  }

  return [...new Set([...sourceContainers.sort(), ...agentsContainers, ...hiddenContainers.sort()])]
}

function readSkillBaselineHashes(managedSet) {
  const map = new Map()
  for (const dirName of managedSet) {
    const raw = readTextSafe(join(DEFAULT_KIT_SKILLS_DIR, dirName, 'SKILL.md'))
      ?? readTextSafe(join(DEFAULT_KIT_SKILLS_DIR, dirName, 'skill.md'))
    if (raw) map.set(dirName, sha256Normalized(raw))
  }
  return map
}

function isSymlinkIntoAuthoritative(skillDir, root) {
  try {
    const realTarget = posixPath(realpathSync(skillDir))
    const realRoot = posixPath(realpathSync(root))
    if (!realTarget.startsWith(`${realRoot}/`)) return false
    const relTarget = realTarget.slice(realRoot.length + 1)
    return /^(?:[^./][^/]*\/)*skills\//i.test(relTarget) || /^\.agents\/skills\//i.test(relTarget)
  } catch {
    return false
  }
}

/**
 * 只读扫描非隐藏 `skills/*`（含嵌套 `*\/skills/*`）、`.agents/skills/*` 与隐藏容器 `.*\/skills/*`：
 * 区分手写源技能、`.agents/skills/*` 托管技能与宿主镜像副本（不误删、不双计）。
 */
export function discoverCustomSkillsWithMirrors(repoRoot, managedSet = new Set(), manifest = null, opts = {}) {
  const root = resolve(repoRoot)
  if (!existsSync(root)) return { customSkills: [], mirrorCopies: [] }

  const managed = managedSet instanceof Set ? managedSet : new Set(managedSet ?? [])
  const { hasValidFiles, managed: manifestManaged } = collectManifestManagedDirs(manifest)
  const containers = listCustomContainers(root, opts?.knownDirs ?? null)
  const customSkills = []
  const mirrorCopies = []
  const authoritativeSources = []
  const installedManaged = new Set()
  const seenSkillRealPaths = new Set()

  const agentsDir = join(root, '.agents', 'skills')
  if (existsSync(agentsDir)) {
    try {
      for (const e of readdirSync(agentsDir, { withFileTypes: true })) {
        if (!e.isDirectory() && !e.isSymbolicLink()) continue
        const isManaged = hasValidFiles ? manifestManaged.has(e.name) : managed.has(e.name)
        if (isManaged) installedManaged.add(e.name)
      }
    } catch { /* ignore */ }
  }
  let baselineHashes = null
  const getBaselineHashes = () => {
    if (!baselineHashes) baselineHashes = readSkillBaselineHashes(managed)
    return baselineHashes
  }

  for (const container of containers) {
    const absContainer = join(root, container)
    const isHiddenContainer = container.startsWith('.') && container !== '.agents/skills'
    let entries = []
    try {
      entries = readdirSync(absContainer, { withFileTypes: true })
        .filter((e) => !isMacOsJunkPath(e.name) && !e.name.startsWith('.'))
        .sort((a, b) => a.name.localeCompare(b.name))
    } catch { continue }

    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
      if (container === '.agents/skills' && entry.name === 'lib') continue
      if (container === '.agents/skills') {
        const isManaged = hasValidFiles ? manifestManaged.has(entry.name) : managed.has(entry.name)
        if (isManaged) continue
      }

      const skillDir = join(absContainer, entry.name)
      const entryName = existsSync(join(skillDir, 'SKILL.md'))
        ? 'SKILL.md'
        : (existsSync(join(skillDir, 'skill.md')) ? 'skill.md' : null)
      if (!entryName) continue

      let realSkillDir = skillDir
      try { realSkillDir = realpathSync(skillDir) } catch { /* keep logical path */ }
      if (!isHiddenContainer && seenSkillRealPaths.has(realSkillDir)) continue

      const raw = readTextSafe(join(skillDir, entryName))
      if (raw === undefined) continue
      const fm = parseSkillFrontmatter(raw)
      if (!fm.valid) continue

      const rawHash = sha256Normalized(raw)
      const summary = summarizeSkillDescription(fm.description)
      const skillPath = `${container}/${entry.name}`
      const rec = {
        name: fm.name,
        description: fm.description,
        ...(summary ? { summary } : {}),
        path: skillPath,
        container,
        dirName: entry.name,
        valid: true,
      }

      if (isHiddenContainer) {
        const symlinkMirror = entry.isSymbolicLink() && isSymlinkIntoAuthoritative(skillDir, root)
        const sourceMatch = authoritativeSources.find((src) => (
          (src.dirName === entry.name || src.name === fm.name)
          && (src.rawHash === rawHash || src.description === fm.description || symlinkMirror)
        ))
        const kitManagedMirror = (managed.has(entry.name) || manifestManaged.has(entry.name))
          && (installedManaged.has(entry.name) || getBaselineHashes().get(entry.name) === rawHash || symlinkMirror)
        if (symlinkMirror || sourceMatch || kitManagedMirror) {
          mirrorCopies.push({
            ...rec,
            isMirror: true,
            mirrorsOf: sourceMatch?.path ?? (kitManagedMirror ? `.agents/skills/${entry.name}` : 'authoritative'),
          })
          continue
        }
      } else {
        seenSkillRealPaths.add(realSkillDir)
        authoritativeSources.push({ ...rec, rawHash })
      }
      customSkills.push(rec)
    }
  }

  const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
  return {
    customSkills: customSkills.sort(byPath),
    mirrorCopies: mirrorCopies.sort(byPath),
  }
}

/**
 * 兼容旧入口：返回去重后的非镜像自有技能列表（含非隐藏 `skills/*`、`*\/skills/*` 与 `.agents/skills/*`）。
 */
export function discoverCustomSkills(repoRoot, managedSet = new Set(), manifest = null) {
  return discoverCustomSkillsWithMirrors(repoRoot, managedSet, manifest).customSkills
}

/**
 * 将自有技能列表按父目录聚合计数并在超过阈值时折叠为紧凑摘要（单源，供 agents-defaults / render / survey 共用）。
 */
export function summarizeCustomSkills(customSkills, { threshold = 10, sampleCount = 5 } = {}) {
  const list = Array.isArray(customSkills) ? customSkills.filter(Boolean) : []
  const total = list.length
  if (total === 0) {
    return { total: 0, collapsed: false, breakdown: '', samples: '', text: '', entries: [] }
  }
  const byContainer = new Map()
  for (const s of list) {
    const norm = String(s.path ?? '').replace(/\\/g, '/').replace(/\/SKILL\.md$/i, '').replace(/\/+$/, '')
    const parts = norm.split('/').filter(Boolean)
    const container = parts.length >= 2 ? `${parts.slice(0, -1).join('/')}/` : `${parts[0] ?? '.agents/skills'}/`
    byContainer.set(container, (byContainer.get(container) ?? 0) + 1)
  }
  const entries = [...byContainer.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const breakdown = entries.map(([dir, cnt]) => `\`${dir}\`（${cnt} 个）`).join('、')
  const samples = list
    .slice(0, sampleCount)
    .map((s) => `\`${s.name || (String(s.path ?? '').split('/').filter(Boolean).pop() ?? 'skill')}\``)
    .join('、')
  const collapsed = total > threshold
  const text = collapsed
    ? `共 ${total} 个：${breakdown}（示例：${samples} 等）`
    : list.map((s) => `\`${s.path}\`${s.summary ? `（${s.summary}）` : ''}`).join('、')
  return { total, collapsed, breakdown, samples, text, entries }
}
