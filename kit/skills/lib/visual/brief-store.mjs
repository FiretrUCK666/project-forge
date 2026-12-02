/**
 * visual/brief-store.mjs —— 仓外 Visual Brief sidecar 读写、原型附件暂存、提示格式化与过期清理。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），零仓内写入。
 */

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { formatClickableFileUri } from '../cli-envelope.mjs'
import { critiqueTextFingerprint, parseDocFilename, parseDocFrontmatter } from '../doc-frontmatter.mjs'
import { EXIT } from '../exit-codes.mjs'
import { normRel, stripHomedirLeaks } from '../git-core.mjs'
import { resolveCommonGitDir } from '../git-fast.mjs'
import { posixPath, readJsonSafe, readTextSafe, resolveFlowStateRoot, sha256Text, withFileLockSync, writeJsonAtomic } from '../git.mjs'
import { TERMINAL_DOC_STATUSES, TERMINAL_TASK_STATUSES, listTaskLedgers } from '../ledger.mjs'
import { indexPlanDocs } from '../plan-index.mjs'
import { readSessionState } from '../session-state.mjs'
import { resolveBriefsDir } from '../state-paths.mjs'

export { resolveBriefsDir }

export const BRIEF_SCHEMA_VERSION = 1
export const MAX_PROTOTYPE_FILE_BYTES = 512 * 1024
export const ALLOWED_PROTOTYPE_SCHEMES = Object.freeze(['http:', 'https:', 'file:'])
export const SAFE_BRIEF_KEY_RE = /^[a-z0-9\u4e00-\u9fa5._-]{1,80}$/

const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif|svg)$/i
const HTML_EXT_RE = /\.(?:html?|xhtml)$/i

export function resolveBriefLockPath(mainRoot, briefKey = null) {
  const root = resolve(String(mainRoot || process.cwd()))
  const gitCommonDir = resolveCommonGitDir(root)
  const locksDir = gitCommonDir ? join(resolveFlowStateRoot(gitCommonDir, root), 'locks') : join(root, '.worktrees', '.state', 'locks')
  return join(locksDir, briefKey ? `brief-${sanitizeBriefKey(briefKey)}.lock` : 'briefs.lock')
}

export function withBriefLockSync(mainRoot, briefKey, fn, { alreadyHeld = false } = {}) {
  if (alreadyHeld) return fn()
  return withFileLockSync(resolveBriefLockPath(mainRoot, briefKey), fn)
}

export function legacySanitizeBriefKey(raw) {
  const s = String(raw ?? '').trim().toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5._-]+/g, '-')
    .replace(/\.{2,}/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
  return (s || 'default').slice(0, 80)
}

export function sanitizeBriefKey(raw) {
  const src = String(raw ?? '').trim().normalize('NFC')
  if (!src) return 'default'
  const hasNonAscii = /[^\x20-\x7e]/.test(src)
  const asciiSlug = src.toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!hasNonAscii && asciiSlug && asciiSlug.length <= 48) return asciiSlug
  const hash6 = sha256Text(src).slice(0, 6)
  const prefix = (asciiSlug || 'topic').slice(0, 36).replace(/-+$/g, '') || 'topic'
  return `${prefix}-${hash6}`
}

export function hasSubstantiveBriefContent(sidecar) {
  if (!sidecar || typeof sidecar !== 'object') return false
  return ['goals', 'affectedFeatures', 'affectedDomains', 'decisions', 'openQuestions', 'prototypes']
    .some((k) => Array.isArray(sidecar[k]) && sidecar[k].length > 0)
}

export function isValidBriefKey(raw) {
  const s = String(raw ?? '').trim()
  return Boolean(s && SAFE_BRIEF_KEY_RE.test(s) && !s.includes('..'))
}

export function deriveMasterPrdBriefKey(prdRelOrPath) {
  const raw = posixPath(String(prdRelOrPath ?? '').trim())
  if (!raw) return null
  const fn = parseDocFilename(raw)
  if (fn?.slug) return sanitizeBriefKey(fn.slug)
  const stem = basename(raw, '.md').replace(/^\d{6,8}-(?:issue\d+-)?/i, '').replace(/-prd$/i, '')
  return sanitizeBriefKey(stem || basename(raw, '.md'))
}

export function resolveBriefPaths(mainRoot, briefKey) {
  const key = sanitizeBriefKey(briefKey)
  const dir = resolveBriefsDir(mainRoot)
  return { dir, briefKey: key, jsonPath: join(dir, `${key}.json`), htmlPath: join(dir, `${key}.html`), prototypesDir: join(dir, `${key}-prototypes`) }
}

export function resolveEffectiveWorkRoot({ mainRoot, workRoot = null, ledger = null } = {}) {
  const effMain = resolve(String(mainRoot || process.cwd()))
  if (workRoot) {
    const absWork = resolve(String(workRoot))
    if (absWork !== effMain && existsSync(absWork)) return absWork
  }
  if (ledger?.worktreePath) {
    const wtAbs = resolve(effMain, String(ledger.worktreePath))
    if (existsSync(wtAbs)) return wtAbs
  }
  return workRoot ? resolve(String(workRoot)) : effMain
}

export { formatClickableFileUri }

export { stripHomedirLeaks }

export function uniqClean(arr, existing = [], maxLen = 1200) {
  const out = [...(Array.isArray(existing) ? existing : [])]
  const seen = new Set(out)
  const incoming = Array.isArray(arr) ? arr : (arr !== undefined && arr !== null ? [arr] : [])
  for (const item of incoming) {
    const s = String(item ?? '').trim().slice(0, maxLen)
    if (s && !seen.has(s)) { seen.add(s); out.push(s) }
  }
  return out
}

export function normalizePrototypeEntry(p, idx = 0) {
  if (!p || typeof p !== 'object') return null
  const id = sanitizeBriefKey(p.id || `proto-${idx + 1}`)
  const kindRaw = String(p.kind ?? 'url').trim().toLowerCase()
  const kind = ['html', 'image', 'url'].includes(kindRaw) ? kindRaw : 'url'
  const title = String(p.title ?? id).trim().slice(0, 120) || id
  const target = String(p.target ?? '').trim()
  if (!target) return null
  return {
    id, title, kind, target,
    ...(p.stagedFile ? { stagedFile: basename(String(p.stagedFile)) } : {}),
    ...(p.sourceSkill ? { sourceSkill: String(p.sourceSkill).trim().slice(0, 80) } : {}),
    ...(p.note ? { note: String(p.note).trim().slice(0, 300) } : {}),
    selected: Boolean(p.selected),
  }
}

export function normFeatureChangesMap(rawMap) {
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return {}
  const out = {}
  for (const [rawId, val] of Object.entries(rawMap)) {
    const id = String(rawId ?? '').trim()
    if (!id || !val || typeof val !== 'object') continue
    const state = ['added', 'modified', 'removed', 'impacted', 'context'].includes(val.state) ? val.state : 'modified'
    out[id] = {
      state,
      ...(val.note ? { note: String(val.note).trim().slice(0, 2400) } : {}),
      ...(val.before ? { before: String(val.before).trim().slice(0, 400) } : {}),
      ...(val.after ? { after: String(val.after).trim().slice(0, 400) } : {}),
      ...(val.reason ? { reason: String(val.reason).trim().slice(0, 400) } : {}),
    }
  }
  return out
}

export function normAddedFeaturesList(rawList) {
  const out = []
  const seen = new Set()
  for (const item of Array.isArray(rawList) ? rawList : []) {
    const id = String(item?.id ?? '').trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push({
      id,
      domain: String(item.domain ?? 'planned').trim() || 'planned',
      title: String(item.title ?? id).trim().slice(0, 120),
      summary: String(item.summary ?? item.description ?? '').trim().slice(0, 300),
      dependsOn: uniqClean(item.dependsOn ?? []),
    })
  }
  return out
}

export function normRemovedFeaturesList(rawList) {
  const out = []
  const seen = new Set()
  for (const item of Array.isArray(rawList) ? rawList : []) {
    const id = String(item?.id ?? '').trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push({
      id,
      reason: String(item.reason ?? '').trim().slice(0, 300),
      ...(item.replacementId ? { replacementId: String(item.replacementId).trim().slice(0, 120) } : {}),
    })
  }
  return out
}

export function normalizeSidecar(raw = {}, fallbackKey = 'default') {
  const briefKey = sanitizeBriefKey(raw.briefKey || fallbackKey)
  const kindRaw = String(raw.kind ?? 'topic').trim().toLowerCase()
  const kind = ['topic', 'task', 'master-prd'].includes(kindRaw) ? kindRaw : 'topic'
  const prototypes = (Array.isArray(raw.prototypes) ? raw.prototypes : []).map((p, i) => normalizePrototypeEntry(p, i)).filter(Boolean)
  return {
    schemaVersion: BRIEF_SCHEMA_VERSION,
    briefKey,
    kind,
    ...(raw.parentBriefKey ? { parentBriefKey: sanitizeBriefKey(raw.parentBriefKey) } : {}),
    title: String(raw.title ?? briefKey).trim().slice(0, 200) || briefKey,
    ...(raw.topicId ? { topicId: String(raw.topicId).trim().slice(0, 120) } : {}),
    ...(raw.taskId ? { taskId: String(raw.taskId).trim().slice(0, 120) } : {}),
    ...(raw.masterPrdRel ? { masterPrdRel: posixPath(String(raw.masterPrdRel).trim()) } : {}),
    ...(raw.prDiffBase ? { prDiffBase: String(raw.prDiffBase).trim().slice(0, 120) } : {}),
    verdict: String(raw.verdict ?? '').trim().slice(0, 500),
    goals: uniqClean(raw.goals ?? []),
    nonGoals: uniqClean(raw.nonGoals ?? []),
    affectedDomains: uniqClean(raw.affectedDomains ?? []),
    affectedFeatures: uniqClean(raw.affectedFeatures ?? []),
    featureChanges: normFeatureChangesMap(raw.featureChanges),
    addedFeatures: normAddedFeaturesList(raw.addedFeatures),
    removedFeatures: normRemovedFeaturesList(raw.removedFeatures),
    affectedFlows: uniqClean(raw.affectedFlows ?? []),
    flowDeltas: uniqClean(raw.flowDeltas ?? []),
    decisions: uniqClean(raw.decisions ?? []),
    openQuestions: uniqClean(raw.openQuestions ?? []),
    prototypes,
    ...(raw.boundDocsFingerprint ? { boundDocsFingerprint: String(raw.boundDocsFingerprint).trim().slice(0, 64) } : {}),
    ...(raw.verdictLocale ? { verdictLocale: String(raw.verdictLocale).trim().slice(0, 16) } : {}),
    confirmedAt: raw.confirmedAt ? String(raw.confirmedAt) : null,
    confirmedFingerprint: raw.confirmedFingerprint ? String(raw.confirmedFingerprint) : null,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : null,
  }
}

/** 对绑定规划文档集合计算正文语义指纹（单源复用 `critiqueTextFingerprint`，仅改元数据不变、改正文必变）。 */
export function computeBoundDocsFingerprint(relevantDocs = []) {
  const docs = (Array.isArray(relevantDocs) ? relevantDocs : [])
    .filter((d) => d && typeof d.text === 'string' && d.text.trim())
    .map((d) => ({ rel: normRel(d.rel || d.file || 'doc'), sha: critiqueTextFingerprint(d.text) }))
    .sort((a, b) => a.rel.localeCompare(b.rel))
  if (docs.length === 0) return null
  return sha256Text(docs.map((d) => `${d.rel}:${d.sha}`).join('\n')).slice(0, 16)
}

export function readBriefSidecar(mainRoot, briefKey) {
  if (!mainRoot || !briefKey) return null
  const primary = resolveBriefPaths(mainRoot, briefKey)
  const raw = readJsonSafe(primary.jsonPath, null)
  if (raw && typeof raw === 'object') return normalizeSidecar(raw, primary.briefKey)
  const legacyKey = legacySanitizeBriefKey(briefKey)
  if (legacyKey && legacyKey !== primary.briefKey) {
    const legacyRaw = readJsonSafe(join(primary.dir, `${legacyKey}.json`), null)
    if (legacyRaw && typeof legacyRaw === 'object') return normalizeSidecar(legacyRaw, primary.briefKey)
  }
  return null
}

export function listBriefSidecars(mainRoot) {
  const dir = resolveBriefsDir(mainRoot)
  if (!existsSync(dir)) return []
  const out = []
  try {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      if (!ent.isFile() || !ent.name.endsWith('.json')) continue
      const key = ent.name.slice(0, -5)
      const raw = readJsonSafe(join(dir, ent.name), null)
      if (raw && typeof raw === 'object') out.push(normalizeSidecar(raw, key))
    }
  } catch { /* ignore unreadable briefs dir */ }
  return out.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
}

export function computeBriefFingerprint(sidecar, { boundDocsFingerprint = null } = {}) {
  const n = normalizeSidecar(sidecar, sidecar?.briefKey || 'default')
  const effBound = boundDocsFingerprint !== null && boundDocsFingerprint !== undefined
    ? String(boundDocsFingerprint).trim()
    : (n.boundDocsFingerprint ?? '')
  return sha256Text(JSON.stringify({
    title: n.title, verdict: n.verdict, goals: n.goals, nonGoals: n.nonGoals,
    affectedDomains: n.affectedDomains, affectedFeatures: n.affectedFeatures,
    featureChanges: n.featureChanges, addedFeatures: n.addedFeatures, removedFeatures: n.removedFeatures,
    affectedFlows: n.affectedFlows, flowDeltas: n.flowDeltas,
    decisions: n.decisions, openQuestions: n.openQuestions,
    ...(effBound ? { boundDocsFingerprint: effBound } : {}),
    prototypes: n.prototypes.map((p) => ({
      id: p.id, title: p.title, kind: p.kind, target: p.target,
      stagedFile: p.stagedFile ?? null, sourceSkill: p.sourceSkill ?? null, note: p.note ?? null, selected: Boolean(p.selected),
    })),
  }))
}

export function resolveConfirmedState(sidecar, fingerprint = null, { boundDocsFingerprint = null } = {}) {
  if (!sidecar?.confirmedAt || !sidecar?.confirmedFingerprint) return 'draft'
  const fp = fingerprint || computeBriefFingerprint(sidecar, { boundDocsFingerprint })
  return sidecar.confirmedFingerprint === fp ? 'confirmed' : 'stale'
}

export function removePrototypeAttachment({ mainRoot, briefKey, sidecar, prototypeId }) {
  const rawId = String(prototypeId ?? '').trim()
  const want = sanitizeBriefKey(rawId)
  const list = Array.isArray(sidecar?.prototypes) ? sidecar.prototypes : []
  const hit = list.find((p) => p.id === want || p.id === rawId || p.title.toLowerCase() === rawId.toLowerCase())
  if (!hit) {
    throw Object.assign(
      new Error(`PROTOTYPE_ID_NOT_FOUND: 未找到原型 "${rawId}"`),
      { code: 'PROTOTYPE_ID_NOT_FOUND', exitCode: EXIT.USAGE },
    )
  }
  if (hit.stagedFile) {
    const { prototypesDir } = resolveBriefPaths(mainRoot, briefKey)
    const dirAbs = resolve(prototypesDir)
    const stagedAbs = resolve(dirAbs, basename(String(hit.stagedFile)))
    if (stagedAbs.startsWith(dirAbs) && existsSync(stagedAbs)) rmSync(stagedAbs, { force: true })
  }
  return { removed: hit, remaining: list.filter((p) => p.id !== hit.id) }
}

function stageLocalPrototypeFile({ mainRoot, briefKey, absPath, rawTarget, id, title, sourceSkill, note, existingCount }) {
  const st = statSync(absPath)
  if (!st.isFile()) throw Object.assign(new Error(`INVALID_PROTOTYPE: "${rawTarget}" 不是普通文件`), { code: 'INVALID_PROTOTYPE', exitCode: EXIT.USAGE })
  if (st.size > MAX_PROTOTYPE_FILE_BYTES) {
    throw Object.assign(
      new Error(`BLOCKED_PROTOTYPE_TOO_LARGE: 本地原型 "${basename(absPath)}" 超过 512 KB 上限`),
      { code: 'BLOCKED_PROTOTYPE_TOO_LARGE', exitCode: EXIT.FACT },
    )
  }
  const ext = extname(absPath).toLowerCase()
  const kind = IMAGE_EXT_RE.test(ext) ? 'image' : (HTML_EXT_RE.test(ext) ? 'html' : 'html')
  const safeBase = `${id}${ext || (kind === 'image' ? '.png' : '.html')}`
  const { prototypesDir } = resolveBriefPaths(mainRoot, briefKey)
  mkdirSync(prototypesDir, { recursive: true })
  copyFileSync(absPath, join(prototypesDir, safeBase))
  return normalizePrototypeEntry({
    id, title: title || basename(absPath), kind, target: posixPath(rawTarget).replace(/^\.\//, '') || basename(absPath),
    stagedFile: safeBase, sourceSkill, note, selected: false,
  }, existingCount)
}

export function stagePrototypeAttachment({ mainRoot, workRoot = mainRoot, briefKey, rawSpec, title = '', sourceSkill = '', note = '', existingCount = 0 }) {
  const raw = String(rawSpec ?? '').trim()
  if (!raw) throw Object.assign(new Error('INVALID_PROTOTYPE: --prototype 不能为空'), { code: 'INVALID_PROTOTYPE', exitCode: EXIT.USAGE })
  const eqIdx = raw.indexOf('=')
  const hasTitle = eqIdx > 0 && !raw.slice(0, eqIdx).includes('://') && !raw.slice(0, eqIdx).includes('/') && !raw.slice(0, eqIdx).includes('\\')
  const parsedTitle = hasTitle ? raw.slice(0, eqIdx).trim() : String(title || '').trim()
  const rawTarget = hasTitle ? raw.slice(eqIdx + 1).trim() : raw
  if (!rawTarget) throw Object.assign(new Error('INVALID_PROTOTYPE: 原型目标路径或 URL 不能为空'), { code: 'INVALID_PROTOTYPE', exitCode: EXIT.USAGE })

  const compact = rawTarget.replace(/[\u0000-\u0020]+/g, '')
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]+):/.exec(compact)
  const id = sanitizeBriefKey(parsedTitle || basename(rawTarget).replace(/\.[^.]+$/, '') || `proto-${existingCount + 1}`)
  if (schemeMatch) {
    const scheme = `${schemeMatch[1].toLowerCase()}:`
    if (!ALLOWED_PROTOTYPE_SCHEMES.includes(scheme)) {
      throw Object.assign(
        new Error(`BLOCKED_UNSAFE_PROTOTYPE_URI: 协议 "${scheme}" 不在白名单（仅允许 http:/https:/file:）`),
        { code: 'BLOCKED_UNSAFE_PROTOTYPE_URI', exitCode: EXIT.USAGE },
      )
    }
    if (scheme === 'http:' || scheme === 'https:') {
      return normalizePrototypeEntry({ id, title: parsedTitle || rawTarget.slice(0, 60), kind: 'url', target: rawTarget, sourceSkill, note, selected: false }, existingCount)
    }
    let fileLocalAbs = null
    try { fileLocalAbs = fileURLToPath(rawTarget) } catch { fileLocalAbs = null }
    if (!fileLocalAbs || !existsSync(fileLocalAbs)) {
      return normalizePrototypeEntry({ id, title: parsedTitle || basename(rawTarget) || id, kind: 'url', target: rawTarget, sourceSkill, note, selected: false }, existingCount)
    }
    return stageLocalPrototypeFile({ mainRoot, briefKey, absPath: fileLocalAbs, rawTarget, id, title: parsedTitle, sourceSkill, note, existingCount })
  }

  const candWork = resolve(workRoot || mainRoot, rawTarget)
  const candMain = resolve(mainRoot, rawTarget)
  const absPath = existsSync(candWork) ? candWork : (existsSync(candMain) ? candMain : null)
  if (!absPath) throw Object.assign(new Error(`PROTOTYPE_NOT_FOUND: 找不到本地原型文件 "${rawTarget}"`), { code: 'PROTOTYPE_NOT_FOUND', exitCode: EXIT.USAGE })
  return stageLocalPrototypeFile({ mainRoot, briefKey, absPath, rawTarget, id, title: parsedTitle, sourceSkill, note, existingCount })
}

export function buildRenderablePrototypes(mainRoot, briefKey, sidecarPrototypes = []) {
  const { prototypesDir } = resolveBriefPaths(mainRoot, briefKey)
  const out = []
  for (const p of sidecarPrototypes) {
    const caption = [p.sourceSkill ? `来源：${p.sourceSkill}` : '', p.note || ''].filter(Boolean).join(' · ')
    if (p.kind === 'html' && p.stagedFile) {
      const stagedAbs = join(prototypesDir, basename(p.stagedFile))
      if (existsSync(stagedAbs)) {
        const buf = readFileSync(stagedAbs)
        if (buf.byteLength <= MAX_PROTOTYPE_FILE_BYTES) {
          out.push({ id: p.id, title: p.title, selected: Boolean(p.selected), kind: 'iframe', srcdoc: buf.toString('utf8'), caption })
          continue
        }
      }
    }
    if (p.kind === 'image' && p.stagedFile) {
      out.push({ id: p.id, title: p.title, selected: Boolean(p.selected), kind: 'img', src: `./${briefKey}-prototypes/${encodeURIComponent(basename(p.stagedFile))}`, caption })
      continue
    }
    out.push({ id: p.id, title: p.title, selected: Boolean(p.selected), kind: 'url', url: p.target, caption })
  }
  return out
}

export function writeBriefSidecar(mainRoot, briefKey, sidecar, { lockHeld = false } = {}) {
  return withBriefLockSync(mainRoot, briefKey, () => {
    const paths = resolveBriefPaths(mainRoot, briefKey)
    mkdirSync(paths.dir, { recursive: true })
    writeJsonAtomic(paths.jsonPath, sidecar)
    return paths
  }, { alreadyHeld: lockHeld })
}

export function formatShowUserNotice({ stage = 'render', brief = null, visual = null, title = '' } = {}) {
  if (visual?.htmlUri) {
    const tabs = Array.isArray(visual.activeTabs) ? visual.activeTabs.length : 1
    const summary = `${tabs} 个视图${visual.bytes ? ` · ${visual.bytes} B` : ''}`
    const text = `[SHOW USER] VisualViewModel v2（${stage}）· ${title || '架构视图'}（${summary}）\n  -> ${visual.htmlUri}`
    return { stage, kind: 'visual-viewmodel', uri: visual.htmlUri, summary, text }
  }
  if (!brief?.htmlUri) return null
  const status = brief.verdictStatus || brief.confirmedState || 'draft'
  const text = `[SHOW USER] Visual Brief（${stage}）· ${brief.title || title || brief.briefKey}（${status}）\n  -> ${brief.htmlUri}`
  return { stage, kind: 'visual-brief', uri: brief.htmlUri, status, summary: status, text }
}

export function emitShowUserNotice(notice, { json = false, stream = process.stdout } = {}) {
  if (!notice?.text) return null
  if (!json && stream && typeof stream.write === 'function') stream.write(`${notice.text}\n`)
  return notice
}

export function buildBriefSummaryObject(mainRoot, sidecar, extra = {}) {
  if (!sidecar) return null
  const paths = resolveBriefPaths(mainRoot, sidecar.briefKey)
  const boundDocsFingerprint = extra.boundDocsFingerprint ?? sidecar.boundDocsFingerprint ?? null
  const fp = extra.briefFingerprint || computeBriefFingerprint(sidecar, { boundDocsFingerprint })
  const confirmedState = extra.confirmedState || resolveConfirmedState(sidecar, fp, { boundDocsFingerprint })
  const selected = (sidecar.prototypes ?? []).find((p) => p.selected) ?? null
  const oc = extra.viewModel?.overlayCounts || null
  const verdictStatus = extra.viewModel?.verdict?.status || null
  return {
    briefKey: sidecar.briefKey,
    kind: sidecar.kind,
    ...(sidecar.parentBriefKey ? { parentBriefKey: sidecar.parentBriefKey } : {}),
    title: sidecar.title,
    confirmedState,
    ...(verdictStatus ? { verdictStatus } : {}),
    confirmedAt: sidecar.confirmedAt ?? null,
    briefFingerprint: fp,
    htmlPath: paths.htmlPath,
    htmlUri: formatClickableFileUri(paths.htmlPath),
    jsonPath: paths.jsonPath,
    prototypeCount: (sidecar.prototypes ?? []).length,
    selectedPrototypeId: selected?.id ?? null,
    ...(oc ? { changedCount: (oc.added || 0) + (oc.modified || 0) + (oc.removed || 0), impactedCount: oc.impacted || 0 } : {}),
    ...(Array.isArray(extra.viewModel?.activeTabs) ? { activeTabCount: extra.viewModel.activeTabs.length } : {}),
    updatedAt: sidecar.updatedAt ?? null,
  }
}

export function getVisualBriefSummary(mainRoot, { briefKey = null, taskId = null, topicId = null, masterPrdRel = null } = {}) {
  if (!mainRoot) return null
  const effMain = resolve(String(mainRoot))
  const candidates = [briefKey, taskId, topicId, masterPrdRel ? deriveMasterPrdBriefKey(masterPrdRel) : null]
    .filter(Boolean).map((k) => sanitizeBriefKey(k))
  for (const cand of [...new Set(candidates)]) {
    const sidecar = readBriefSidecar(effMain, cand)
    if (sidecar) return buildBriefSummaryObject(effMain, sidecar)
  }
  if (!briefKey && !taskId && !topicId && !masterPrdRel) {
    const all = listBriefSidecars(effMain)
    if (all.length > 0) return buildBriefSummaryObject(effMain, all[0])
  }
  return null
}

export function pruneStaleBriefs(mainRoot, { maxAgeDays = 30, taskId = null } = {}) {
  const effMain = resolve(String(mainRoot || process.cwd()))
  return withBriefLockSync(effMain, null, () => {
    const all = listBriefSidecars(effMain)
    if (all.length === 0) return { pruned: [], kept: 0 }
    const ledgers = listTaskLedgers(effMain, { includeTerminal: true, includePendingCleanup: true })
    const ledgerByTask = new Map(ledgers.map((l) => [l.taskId, l]))
    const allDocs = indexPlanDocs({ repoRoot: effMain, mainRoot: effMain, includeArchive: true, includeWorktrees: false, managedOnly: true })
    const session = readSessionState(effMain)
    const cutoffMs = Date.now() - Math.max(1, Number(maxAgeDays) || 30) * 24 * 3600 * 1000
    const explicitTaskKey = taskId ? sanitizeBriefKey(taskId) : null
    const pruned = []
    let kept = 0
    for (const sc of all) {
      let shouldPrune = false
      if (explicitTaskKey && sc.kind !== 'master-prd' && (sc.taskId === taskId || sc.briefKey === explicitTaskKey || sc.parentBriefKey === explicitTaskKey)) shouldPrune = true
      else if (sc.kind === 'task' && sc.taskId) {
        const led = ledgerByTask.get(sc.taskId)
        const updatedMs = sc.updatedAt ? Date.parse(sc.updatedAt) : NaN
        if (led && TERMINAL_TASK_STATUSES.has(String(led.status ?? '').toLowerCase())) shouldPrune = true
        else if (!led && Number.isFinite(updatedMs) && updatedMs < cutoffMs) shouldPrune = true
      } else if (sc.kind === 'master-prd' && sc.masterPrdRel) {
        const prdDoc = allDocs.find((d) => d.kind === 'prd' && deriveMasterPrdBriefKey(d.rel) === sc.briefKey)
        if (prdDoc && (prdDoc.archived || TERMINAL_DOC_STATUSES.has(prdDoc.status))) shouldPrune = true
      } else if (sc.kind === 'topic') {
        const tEntry = sc.topicId ? session?.topics?.[sc.topicId] : null
        const updatedMs = sc.updatedAt ? Date.parse(sc.updatedAt) : NaN
        if (tEntry?.consumedByTaskId || (Number.isFinite(updatedMs) && updatedMs < cutoffMs)) shouldPrune = true
      }
      if (shouldPrune) {
        const p = resolveBriefPaths(effMain, sc.briefKey)
        rmSync(p.jsonPath, { force: true })
        rmSync(p.htmlPath, { force: true })
        rmSync(p.prototypesDir, { recursive: true, force: true })
        pruned.push(sc.briefKey)
      } else kept += 1
    }
    return { pruned, kept }
  })
}

export function resolveBriefTargetKey({ mainRoot, workRoot = mainRoot, briefKey = null, taskId = null, file = null, ledger = null } = {}) {
  const effMain = resolve(String(mainRoot || process.cwd()))
  const effWork = resolveEffectiveWorkRoot({ mainRoot: effMain, workRoot, ledger })
  const hasKey = (cand) => {
    if (!cand) return null
    const k = sanitizeBriefKey(cand)
    return readBriefSidecar(effMain, k) ? k : null
  }
  let fmData = {}
  if (file) {
    const raw = readTextSafe(resolve(effWork, file)) ?? readTextSafe(resolve(effMain, file)) ?? ''
    fmData = parseDocFrontmatter(raw)?.data ?? {}
  }
  return hasKey(briefKey) || hasKey(ledger?.briefKey) || hasKey(taskId || fmData?.task_id || ledger?.taskId) || null
}
