/**
 * agents-sections.mjs —— AGENTS.md 受管区间刷新、漂移比对、同义标题识别与覆盖检查。
 *
 * 仅依赖 node:* 内置模块与同层 lib/。供 scripts/compose-agents.mjs 调用并重导出。
 */

import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { scanLines } from '../../kit/skills/lib/markdown-scan.mjs'
import { validateExecutableCommandShape } from '../../kit/skills/lib/command-lex.mjs'
import { PF_MANIFEST_REL, REGION_MIGRATIONS, markerRegions, normalizePfManifest, parseMarkers } from './protocol.mjs'
import { readJsonSafe } from './text.mjs'
import { DEV_PROFILE_KEYS, isAnglePlaceholder } from '../../kit/skills/lib/profile.mjs'

/** 按 `REGION_MIGRATIONS` 将旧版 `AGENTS.md` 受管区间名称平滑迁移至当前规范 ID（保留 customized 标志与正文）。 */
export function migrateRegionMarkers(text, migrations = REGION_MIGRATIONS) {
  const source = String(text ?? '').replace(/\r\n/g, '\n')
  if (!migrations || typeof migrations !== 'object') return { text: source, migrated: [] }
  const { regions, broken } = markerRegions(source, 'AGENTS.md')
  if (broken.length > 0) return { text: source, migrated: [] }
  const lines = source.split('\n')
  const presentIds = new Set(regions.map((r) => r.id))
  const migrated = []
  for (const r of regions) {
    const targetId = migrations[r.id]
    if (!targetId || targetId === r.id || presentIds.has(targetId)) continue
    lines[r.start] = `<!-- project-forge: begin ${targetId}${r.customized ? ' customized' : ''} -->`
    lines[r.end] = `<!-- project-forge: end ${targetId} -->`
    presentIds.add(targetId)
    migrated.push({ from: r.id, to: targetId })
  }
  return { text: lines.join('\n'), migrated }
}

function parseDevProfileYamlEntries(yamlBody) {
  const entries = []
  let active = null
  for (const rawLine of String(yamlBody ?? '').split('\n')) {
    const noComment = rawLine.replace(/(?:^|\s)#.*$/, '')
    const trimmed = noComment.trim()
    if (!trimmed) continue
    if (active && /^\s+[-*]\s+/.test(noComment)) {
      active.listItems.push(trimmed.replace(/^[-*]\s+/, '').trim())
      continue
    }
    const kv = /^([a-z-]+)\s*:\s*(.*)$/i.exec(trimmed)
    if (!kv) {
      active = null
      continue
    }
    active = { key: kv[1], inlineVal: kv[2].trim(), listItems: [] }
    entries.push(active)
  }
  return entries
}

function isCalibratedDevProfile(regionId, bodyLines) {
  if (regionId !== 'Dev Profile') return false
  const bodyText = bodyLines.join('\n')
  if (parseMarkers(bodyText, 'AGENTS.md').some((m) => m.kind === 'fill')) return false
  const yamlMatch = /```ya?ml\n([\s\S]*?)```/i.exec(bodyText)
  if (!yamlMatch) return false
  const found = new Map()
  for (const entry of parseDevProfileYamlEntries(yamlMatch[1])) {
    found.set(entry.key.toLowerCase(), entry)
  }
  return DEV_PROFILE_KEYS.every((k) => {
    const entry = found.get(k)
    if (!entry) return false
    if (entry.inlineVal) return !isAnglePlaceholder(entry.inlineVal)
    return entry.listItems.length > 0 && entry.listItems.every((v) => v.length > 0 && !isAnglePlaceholder(v))
  })
}

function isPlaceholderTradeoffLine(line) {
  const t = line.trim()
  return /^[-*]?\s*`?<[^>\n]+>`?(?:\s*[:：]\s*`?<[^>\n]+>`?)?$/.test(t)
    || /^[-*]?\s*`?[a-z][a-z0-9._-]*`?\s*[:：]\s*`?<[^>\n]+>`?$/i.test(t)
}

function isHandwrittenTradeoff(regionId, bodyLines) {
  if (regionId !== '取舍') return false
  const bodyText = bodyLines.join('\n')
  if (parseMarkers(bodyText, 'AGENTS.md').some((m) => m.kind === 'fill')) return false
  const meaningful = bodyLines
    .map((l) => l.trim())
    .filter((l) => {
      if (!l) return false
      if (/^#{1,3}\s+取舍/.test(l)) return false
      if (/^由维护者手写，脚本不碰/.test(l)) return false
      if (/^可用键名见体检/.test(l)) return false
      if (/^```/.test(l)) return false
      if (/^<!--[\s\S]*-->$/.test(l)) return false
      return true
    })
  if (meaningful.length === 0) return false
  return !meaningful.some(isPlaceholderTradeoffLine)
}

export function sha256Of(text) {
  return createHash('sha256').update(String(text ?? '').replace(/\r\n/g, '\n'), 'utf8').digest('hex')
}

export function regionBodySha(lines) {
  return sha256Of(lines.join('\n'))
}

export function fillLinesOf(text) {
  return new Set(
    parseMarkers(text, 'AGENTS.md').filter((m) => m.kind === 'fill').map((m) => m.index),
  )
}

/** 过滤 `意图路由` 区间中被禁用或当前档位未装配的内置技能行。 */
export function filterIntentRouting(rendered, excludedSkills) {
  const excluded = excludedSkills instanceof Set ? excludedSkills : new Set(excludedSkills ?? [])
  if (excluded.size === 0) return rendered
  const lines = String(rendered ?? '').replace(/\r\n/g, '\n').split('\n')
  const { regions } = markerRegions(lines.join('\n'), 'AGENTS.md')
  const intentRegion = regions.find((r) => r.id === '意图路由')
  if (!intentRegion) return rendered

  const out = []
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (i > intentRegion.start && i < intentRegion.end && /^\s*\|/.test(line)) {
      const m = /\.agents\/skills\/([a-z0-9._-]+)\//i.exec(line)
      if (m && excluded.has(m[1])) continue
    }
    out.push(line)
  }
  return out.join('\n')
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function maskVolatile(text, values) {
  let out = String(text ?? '')
  for (const value of values) {
    if (typeof value !== 'string' || value.length < 2) continue
    const re = new RegExp(`(?<![A-Za-z0-9_./-])${escapeRegExp(value)}(?![A-Za-z0-9_./-])`, 'g')
    out = out.replace(re, '\u0000VOLATILE\u0000')
  }
  return out
}

function normalizeBody(bodyLines, volatile = []) {
  return maskVolatile(
    bodyLines
      .map((line) => line.replace(/\s+$/, ''))
      .filter((line) => line.trim() !== '')
      .join('\n'),
    volatile,
  )
}

const HEADING_PREFIX = /^#{2,3}\s+(?:\d+[.)、]\s*)?(?:[一二三四五六七八九十]+[、.)]\s*)?/

export const CORE_PROTECTED_SECTIONS = Object.freeze(new Set([
  '意图路由',
  'Dev Profile',
  '修改守则',
  '日常协作与风险分流',
  '取舍',
]))

const CORE_SECTION_STRICT_RE = {
  意图路由: /^(?:意图路由|intent\s+routing)(?:$|[：:（(\s])/i,
  'Dev Profile': /^dev\s+profile(?:$|[：:（(\s])/i,
  修改守则: /^(?:修改守则|工程修改守则|硬性规范|编码规范|开发规范|项目红线|coding\s+rules)(?:$|[：:（(与和])/i,
  日常协作与风险分流: /^(?:日常协作(?:与风险分流)?|改动怎么落地|协作流程|daily\s+collaboration)(?:$|[：:（(与])/i,
  取舍: /^(?:取舍|工程取舍|engineering\s+trade-?offs?)(?:$|[：:（(])/i,
}

const SECTION_KEYWORDS = {
  意图路由: { words: ['意图路由', 'Intent Routing'] },
  行事总纲: { words: ['行事总纲', '决策准则', 'Operating Principles', 'Core Principles'] },
  项目定位: { words: ['项目定位', '定位', '项目简介', '项目概述', 'Overview', 'Introduction', 'About'] },
  'Dev Profile': { words: ['Dev Profile'] },
  上下文阅读护栏: { words: ['上下文阅读护栏', '阅读护栏', 'Context Reading', 'Reading Guardrails'] },
  探索策略: { words: ['探索策略', '探索与接入策略', 'Exploration Strategy'] },
  架构与关键不变量: {
    words: ['架构', '模块结构', '目录结构', '关键不变量', 'Architecture', 'Project Structure', 'Invariants'],
    exclude: ['数据结构'],
  },
  构建与验证: {
    words: ['构建与验证', '构建与测试', '构建', '环境与构建', '测试命令', '验证命令', '运行环境', '安装依赖', '验证',
      'Setup', 'Install', 'Build & Test', 'Build and Test', 'Build Commands', 'Building', 'Test Commands', 'Verif', 'Commands', 'Environment'],
    exclude: ['审查', '流程', '审核', '评审', '环境变量', 'review'],
  },
  修改守则: { words: ['修改守则', '硬性规范', '编码规范', '开发规范', '项目红线', 'Coding Rules'] },
  版本与发布: { words: ['版本管理', '版本与发布', '发版', '发布流程', 'Version', 'Release', 'Publish'] },
  日常协作与风险分流: { words: ['日常协作', '改动怎么落地', '协作流程', 'Daily Collaboration'] },
  高风险路径: { words: ['高风险路径', '高风险', 'High Risk', 'Sensitive Paths'] },
  改哪看哪: { words: ['改哪看哪', '联动同步', 'Coupled'] },
  取舍: { words: ['取舍', '工程取舍', 'Engineering Trade-off', 'Engineering Tradeoff'] },
}

function renderedTitleOf(id, rendered) {
  const lines = String(rendered ?? '').replace(/\r\n/g, '\n').split('\n')
  const region = markerRegions(rendered, 'AGENTS.md').regions.find((r) => r.id === id)
  if (region === undefined) return undefined
  const heading = lines.slice(region.start + 1, region.end).find((line) => /^##\s+/.test(line))
  return heading === undefined ? undefined : heading.replace(/^##\s+/, '').trim()
}

export function headingLines(text) {
  return scanLines(String(text ?? '').replace(/\r\n/g, '\n'))
    .filter((info) => !info.inFence && /^#{2,3}\s+/.test(info.line))
    .map((info) => info.line)
    .join('\n')
}

function isSubstantiveSectionForHeading(existingText, matchedTitle) {
  if (!existingText || !matchedTitle) return true
  const lines = String(existingText).replace(/\r\n/g, '\n').split('\n')
  let idx = -1
  for (let i = 0; i < lines.length; i += 1) {
    if (/^#{2,3}\s+/.test(lines[i]) && lines[i].replace(HEADING_PREFIX, '').trim() === matchedTitle) {
      idx = i
      break
    }
  }
  if (idx < 0) return true
  const body = []
  for (let i = idx + 1; i < lines.length; i += 1) {
    if (/^#{1,3}\s+/.test(lines[i])) break
    const t = lines[i].trim()
    if (t && !t.startsWith('<!--')) body.push(t)
  }
  if (body.length >= 2) return true
  return body.some((l) => /`[^`]+`|```/.test(l))
}

function findMatchingHeading(id, headingsText, rendered, existingText = null) {
  const rawLines = String(headingsText ?? '').split('\n').filter(Boolean)
  if (CORE_PROTECTED_SECTIONS.has(id)) {
    const strictRe = CORE_SECTION_STRICT_RE[id]
    for (const line of rawLines) {
      const title = line.replace(HEADING_PREFIX, '').trim()
      if (strictRe && strictRe.test(title)) return title
    }
    return null
  }
  const rule = SECTION_KEYWORDS[id]
  if (rule !== undefined) {
    for (const line of rawLines) {
      const title = line.replace(HEADING_PREFIX, '').trim()
      const lower = title.toLowerCase()
      if ((rule.exclude ?? []).some((w) => lower.includes(w.toLowerCase()))) continue
      if (rule.words.some((w) => lower.includes(w.toLowerCase()))) {
        if (id === '构建与验证' && existingText && !isSubstantiveSectionForHeading(existingText, title)) continue
        return title
      }
    }
    return null
  }
  const normal = renderedTitleOf(id, rendered)
  if (normal === undefined) return null
  for (const line of rawLines) {
    const title = line.replace(HEADING_PREFIX, '').trim()
    if (title === normal) return title
  }
  return null
}

export function sectionAlreadyPresent(id, headingsText, rendered, existingText = null) {
  return findMatchingHeading(id, headingsText, rendered, existingText) !== null
}

export function analyzeContractSections(existingText, rendered, removedRegions = null) {
  const existing = String(existingText ?? '').replace(/\r\n/g, '\n')
  const presentIds = new Set(markerRegions(existing, 'AGENTS.md').regions.map((r) => r.id))
  const wanted = markerRegions(rendered, 'AGENTS.md').regions.map((r) => r.id)
  const headings = headingLines(existing)
  const removedSet = removedRegions instanceof Set ? removedRegions : new Set(removedRegions ?? [])
  const missingRegions = []
  const skippedByHeading = []
  for (const id of wanted) {
    if (presentIds.has(id) || removedSet.has(id)) continue
    const matchedHeading = findMatchingHeading(id, headings, rendered, existing)
    if (matchedHeading !== null) skippedByHeading.push({ id, heading: matchedHeading })
    else missingRegions.push(id)
  }
  return { missingRegions, skippedByHeading }
}

export function missingRegionsOf(presentIds, rendered, existingText, removedRegions = null) {
  const wanted = markerRegions(rendered, 'AGENTS.md').regions.map((r) => r.id)
  const headings = headingLines(existingText)
  const removedSet = removedRegions instanceof Set ? removedRegions : new Set(removedRegions ?? [])
  return wanted.filter((id) => !presentIds.has(id) && !removedSet.has(id) && !sectionAlreadyPresent(id, headings, rendered, existingText))
}

/**
 * 刷新受管区间：填空、跟随基线更新、插入新节（跳过用户主动删除的区间），
 * 并对缺少 `agentsRegions` 基线的既有非空区段默认采取 `protect` 策略。
 */
export function refreshRegions(existing, rendered, volatile = [], baselineRegions = null, removedRegions = null) {
  const mig = migrateRegionMarkers(existing)
  const migratedInput = mig.text
  const current = markerRegions(migratedInput, 'AGENTS.md')
  const fresh = markerRegions(rendered, 'AGENTS.md')
  if (current.broken.length > 0) {
    return {
      text: existing, changed: false, broken: current.broken,
      kept: [], inserted: [], filled: [], synced: [], protectedRegions: [], migratedRegions: [],
    }
  }

  const lines = migratedInput.split('\n')
  const renderedLines = rendered.split('\n')
  const freshById = new Map(fresh.regions.map((r) => [r.id, r]))
  const currentById = new Map(current.regions.map((r) => [r.id, r]))
  const renderedOrder = fresh.regions.map((r) => r.id)
  const fillLines = fillLinesOf(existing)
  const removedSet = removedRegions instanceof Set ? removedRegions : new Set(removedRegions ?? [])

  const ops = []
  const kept = []
  const filled = []
  const synced = []
  const protectedRegions = []

  for (const region of current.regions) {
    if (region.customized) { kept.push(region.id); continue }
    const source = freshById.get(region.id)
    if (!source) { kept.push(region.id); continue }
    const renderedBody = renderedLines.slice(source.start + 1, source.end)
    const bodyLines = lines.slice(region.start + 1, region.end)
    const baselineSha = baselineRegions?.[region.id]?.sha256
    const diskSha = baselineSha ? regionBodySha(bodyLines) : undefined
    const hasNonEmptyBody = bodyLines.some((l) => l.trim() !== '')

    const renderedHasFill = parseMarkers(renderedBody.join('\n'), 'AGENTS.md').some((m) => m.kind === 'fill')
    let bodyHasFill = false
    for (let i = region.start + 1; i < region.end; i += 1) {
      if (fillLines.has(i)) { bodyHasFill = true; break }
    }

    if (renderedHasFill) {
      if (!bodyHasFill) { kept.push(region.id); continue }
      if (baselineSha && diskSha !== baselineSha) {
        protectedRegions.push(region.id)
        kept.push(region.id)
        continue
      }
      if (bodyLines.join('\n') === renderedBody.join('\n')) { kept.push(region.id); continue }
      filled.push(region.id)
    } else {
      if (isCalibratedDevProfile(region.id, bodyLines)) {
        protectedRegions.push(region.id)
        kept.push(region.id)
        continue
      }
      if (isHandwrittenTradeoff(region.id, bodyLines)) {
        kept.push(region.id)
        continue
      }
      if (normalizeBody(bodyLines, volatile) === normalizeBody(renderedBody, volatile)) {
        kept.push(region.id)
        continue
      }
      if (!bodyHasFill) {
        if (!baselineSha) {
          if (hasNonEmptyBody) {
            protectedRegions.push(region.id)
            kept.push(region.id)
            continue
          }
        } else if (diskSha !== baselineSha) {
          protectedRegions.push(region.id)
          kept.push(region.id)
          continue
        }
      }
      synced.push(region.id)
    }

    ops.push({
      at: region.start + 1,
      remove: region.end - region.start - 1,
      insert: renderedBody,
      seq: -1,
    })
  }

  const inserted = []
  const existingHeadings = headingLines(existing)
  const takenSections = new Set(
    renderedOrder.filter((id) => currentById.has(id) || removedSet.has(id) || sectionAlreadyPresent(id, existingHeadings, rendered)),
  )
  for (let i = 0; i < renderedOrder.length; i += 1) {
    const id = renderedOrder[i]
    if (takenSections.has(id) || !freshById.has(id)) continue
    const source = freshById.get(id)
    const block = [
      renderedLines[source.start],
      ...renderedLines.slice(source.start + 1, source.end),
      renderedLines[source.end],
    ]

    let position
    for (let j = i + 1; j < renderedOrder.length; j += 1) {
      const anchor = currentById.get(renderedOrder[j])
      if (anchor) { position = anchor.start; break }
    }
    if (position === undefined) {
      for (let j = i - 1; j >= 0; j -= 1) {
        const anchor = currentById.get(renderedOrder[j])
        if (anchor) { position = anchor.end + 1; break }
      }
    }
    if (position === undefined) position = lines.length

    ops.push({ at: position, remove: 0, insert: ['', ...block], seq: i })
    inserted.push(id)
  }

  if (ops.length === 0) {
    return {
      text: migratedInput, changed: migratedInput !== existing, broken: [], kept, inserted: [], filled, synced, protectedRegions, migratedRegions: mig.migrated,
    }
  }

  ops.sort((a, b) => (b.at - a.at) || (b.seq - a.seq))
  for (const op of ops) lines.splice(op.at, op.remove, ...op.insert)
  const nextText = lines.join('\n')
  return {
    text: nextText, changed: nextText !== existing, broken: [], kept, inserted, filled, synced, protectedRegions, migratedRegions: mig.migrated,
  }
}

export function driftRegions(existing, rendered, volatile = []) {
  const current = markerRegions(existing, 'AGENTS.md')
  const fresh = markerRegions(rendered, 'AGENTS.md')
  if (current.broken.length > 0) return []

  const lines = existing.split('\n')
  const renderedLines = rendered.split('\n')
  const freshById = new Map(fresh.regions.map((r) => [r.id, r]))
  const drifted = []

  for (const region of current.regions) {
    if (region.customized) continue
    const source = freshById.get(region.id)
    if (!source) continue
    const bodyLines = lines.slice(region.start + 1, region.end)
    if (isCalibratedDevProfile(region.id, bodyLines)) continue
    if (isHandwrittenTradeoff(region.id, bodyLines)) continue
    const renderedBody = renderedLines.slice(source.start + 1, source.end)
    if (parseMarkers(renderedBody.join('\n'), 'AGENTS.md').some((m) => m.kind === 'fill')) continue

    const a = normalizeBody(bodyLines, volatile)
    const b = normalizeBody(renderedBody, volatile)
    if (a !== b) drifted.push(region.id)
  }
  return drifted
}

export function collectMissingSections(rendered, existing) {
  const renderedLines = rendered.split('\n')
  const { regions } = markerRegions(rendered, 'AGENTS.md')
  const headings = headingLines(existing)
  const out = []
  for (const region of regions) {
    const block = [
      renderedLines[region.start],
      ...renderedLines.slice(region.start + 1, region.end),
      renderedLines[region.end],
    ]
    const heading = block.find((line) => /^##\s+/.test(line))
    if (!heading) continue
    if (sectionAlreadyPresent(region.id, headings, rendered)) continue
    out.push(block.join('\n'))
  }
  return out
}

export const HANDWRITTEN_MIN_CHARS = 80

export function handWrittenCoverage(text) {
  const body = String(text ?? '').replace(/\r\n/g, '\n')
  const lowerBody = body.toLowerCase()
  const contentLines = body.split('\n').filter((line) => line.trim() !== '' && !/^#/.test(line))
  const chars = contentLines.join('').replace(/\s/g, '').length
  const has = (words) => words.some((w) => lowerBody.includes(w.toLowerCase()))
  const missing = []
  if (!has(['定位', '简介', '概述', '做什么', 'Overview', 'About', 'Introduction'])) missing.push('项目定位')
  if (!has(['构建', '安装', '运行', '测试', '命令', 'Setup', 'Install', 'Build', 'Test', 'Commands'])) missing.push('构建与验证')
  if (!has(['守则', '规范', '约定', '红线', '高风险', 'Rules', 'Guidelines', 'Conventions', 'Standards'])) missing.push('修改边界')
  return { chars, missing, ok: chars >= HANDWRITTEN_MIN_CHARS && missing.length === 0 }
}

function normalizedFileSha(filePath) {
  const buf = readFileSync(filePath)
  const isText = !buf.subarray(0, 8192).includes(0)
  const payload = isText ? Buffer.from(buf.toString('utf8').replace(/\r\n/g, '\n'), 'utf8') : buf
  return createHash('sha256').update(payload).digest('hex')
}

/** 兼容 v1/v2/v3 manifest 检查 `.agents/skills/` 状态，豁免墓碑与已登记定制文件。 */
export function inspectKitManifestForReview(root, kit) {
  if (!kit?.manifestExists) return { state: 'absent' }
  const norm = normalizePfManifest(readJsonSafe(join(root, PF_MANIFEST_REL)))
  const rawManifest = norm.valid ? norm.data : null
  const v2Valid = norm.valid
  if (kit.corrupted && !v2Valid) return { state: 'corrupted' }

  const disabledSet = new Set(rawManifest ? rawManifest.disabledSkills : (kit.disabledSkills ?? []))
  const removedSet = new Set(Object.keys(rawManifest?.removedFiles ?? kit.removedFiles ?? {}))
  const customMap = rawManifest?.customizedFiles ?? kit.customizedFiles ?? {}

  const filesCount = kit.corrupted && v2Valid ? Object.keys(rawManifest.files).length : kit.filesCount
  let missingFiles = (kit.missingFiles ?? []).filter((f) => !removedSet.has(f) && !disabledSet.has(f.split('/')[0]))
  let modifiedFiles = (kit.modifiedFiles ?? []).filter((f) => {
    const entry = customMap[f]
    if (!entry?.baseSha256) return true
    try { return normalizedFileSha(join(root, '.agents', 'skills', f)) !== entry.baseSha256 } catch { return true }
  })
  if (kit.corrupted && v2Valid) {
    missingFiles = []
    modifiedFiles = []
    for (const [rel, val] of Object.entries(rawManifest.files)) {
      if (removedSet.has(rel) || disabledSet.has(rel.split('/')[0])) continue
      const abs = join(root, '.agents', 'skills', rel)
      if (!existsSync(abs)) { missingFiles.push(rel); continue }
      const expected = typeof val === 'string' ? val : val?.sha256
      const diskSha = normalizedFileSha(abs)
      if (expected && diskSha !== expected && customMap[rel]?.baseSha256 !== diskSha) modifiedFiles.push(rel)
    }
  }
  return {
    state: 'ok',
    filesCount,
    missingFiles,
    modifiedFiles,
    versionMismatch: Boolean(kit.versionMismatch),
    mode: rawManifest?.mode ?? kit.mode ?? 'vendored',
    ...(rawManifest?.runtimeVersion ? { runtimeVersion: rawManifest.runtimeVersion } : {}),
    tier: rawManifest?.tier ?? kit.tier,
    forgeVersion: rawManifest?.forgeVersion ?? kit.forgeVersion,
    customCount: Object.keys(customMap).length,
  }
}

const INTENT_ROUTING_ENTRY_RE = /\.agents\/skills\/(?:pf-run\.mjs|[a-z0-9._-]+\/(?:SKILL\.md|scripts\/))/i

export const MISSING_INTENT_ROUTING_HINT = '至少包含 1 条指向 `.agents/skills/<name>/SKILL.md` 或 `pf-run.mjs` / `scripts/` 的路由表项'

/** 判定契约文件是否含有效意图路由入口（受管 `意图路由` 区间或围栏外显式 `.agents/skills/` 技能指针）。 */
export function hasIntentRoutingEntry(agentsText) {
  const text = String(agentsText ?? '').replace(/\r\n/g, '\n')
  if (!text.trim()) return false
  const { regions } = markerRegions(text, 'AGENTS.md')
  if (regions.some((r) => r.id === '意图路由')) return true
  for (const info of scanLines(text)) {
    if (info.inFence) continue
    if (INTENT_ROUTING_ENTRY_RE.test(info.line)) return true
  }
  return false
}

/** 核对 AGENTS.md 意图路由引用的 `.agents/skills/<name>/SKILL.md` 是否真实存在于磁盘。 */
export function findMissingIntentRoutingSkills(root, agentsText) {
  if (!root || (!existsSync(join(root, '.agents')) && !existsSync(join(root, PF_MANIFEST_REL)))) {
    return []
  }
  const text = String(agentsText ?? '').replace(/\r\n/g, '\n')
  const { regions } = markerRegions(text, 'AGENTS.md')
  const intentRegion = regions.find((r) => r.id === '意图路由')
  const lines = text.split('\n')
  let scopeLines
  if (intentRegion) {
    scopeLines = lines.slice(intentRegion.start + 1, intentRegion.end)
  } else if (regions.length > 0) {
    return []
  } else {
    const startIdx = lines.findIndex((l) => /^##\s+意图路由/.test(l))
    if (startIdx < 0) return []
    const endRel = lines.slice(startIdx + 1).findIndex((l) => /^##\s+/.test(l))
    scopeLines = endRel >= 0 ? lines.slice(startIdx + 1, startIdx + 1 + endRel) : lines.slice(startIdx + 1)
  }
  const missing = []
  const seen = new Set()
  for (const line of scopeLines) {
    for (const m of line.matchAll(/\.agents\/skills\/([a-z0-9._-]+)\/SKILL\.md/gi)) {
      const skill = m[1]
      const rel = `.agents/skills/${skill}/SKILL.md`
      if (seen.has(rel)) continue
      seen.add(rel)
      if (!existsSync(join(root, rel))) missing.push({ skill, rel })
    }
  }
  return missing
}

const DEV_PROFILE_COMMAND_KEYS = new Set(['quick-test', 'full-test', 'smoke-verify', 'merge-gate'])

/** 校验 AGENTS.md Dev Profile 区间非空、不含未填占位值且命令键符合可执行 CLI 形态。 */
export function validateDevProfileRegion(agentsText) {
  const text = String(agentsText ?? '').replace(/\r\n/g, '\n')
  const { regions } = markerRegions(text, 'AGENTS.md')
  const dp = regions.find((r) => r.id === 'Dev Profile')
  if (!dp) return { ok: true }
  const body = text.split('\n').slice(dp.start + 1, dp.end).join('\n')
  if (parseMarkers(body, 'AGENTS.md').some((m) => m.kind === 'fill')) {
    return { ok: false, reason: 'Dev Profile 含未填 fill 标记' }
  }
  const yamlMatch = /```ya?ml\n([\s\S]*?)```/i.exec(body)
  if (!yamlMatch) return { ok: false, reason: 'Dev Profile 缺少 yaml 配置块' }
  const entries = parseDevProfileYamlEntries(yamlMatch[1])
  const isUnfilled = (v) => !v || isAnglePlaceholder(v) || /^(?:待填|待补充|tbd|fixme)$/i.test(v)
  for (const entry of entries) {
    const keyLower = entry.key.toLowerCase()
    const isCmdKey = DEV_PROFILE_COMMAND_KEYS.has(keyLower)
    if (entry.inlineVal) {
      if (isUnfilled(entry.inlineVal)) {
        return { ok: false, reason: `Dev Profile 键 ${entry.key} 仍为占位或空值（${entry.inlineVal}）` }
      }
      if (isCmdKey) {
        const shape = validateExecutableCommandShape(entry.inlineVal, { allowNone: true })
        if (!shape.ok) {
          return { ok: false, reason: `Dev Profile 命令键 ${entry.key} 非可执行命令形态（${shape.reason}：${entry.inlineVal}）` }
        }
      }
      continue
    }
    if (entry.listItems.length === 0) {
      return { ok: false, reason: `Dev Profile 键 ${entry.key} 仍为占位或空值（空）` }
    }
    const badItem = entry.listItems.find((item) => isUnfilled(item))
    if (badItem !== undefined) {
      return { ok: false, reason: `Dev Profile 键 ${entry.key} 仍为占位或空值（${badItem || '空'}）` }
    }
    if (isCmdKey) {
      for (const item of entry.listItems) {
        const shape = validateExecutableCommandShape(item, { allowNone: true })
        if (!shape.ok) {
          return { ok: false, reason: `Dev Profile 命令键 ${entry.key} 含非可执行命令项（${shape.reason}：${item}）` }
        }
      }
    }
  }
  return entries.length > 0 ? { ok: true } : { ok: false, reason: 'Dev Profile 配置块为空' }
}


