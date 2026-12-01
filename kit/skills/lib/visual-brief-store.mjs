/**
 * visual-brief-store.mjs —— 仓外 Living Visual Brief 存储、sidecar 规范化、原型暂存与过期清理。
 *
 * 从 `visual-brief.mjs` 抽离以严守单文件 <= 600 行预算，保持 `BRIEF_SCHEMA_VERSION = 1` 兼容。
 */

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { basename, extname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { parseDocFilename, parseDocFrontmatter } from './doc-frontmatter.mjs'
import { EXIT } from './exit-codes.mjs'
import { stripHomedirLeaks } from './git-core.mjs'
import { posixPath, readJsonSafe, readTextSafe, resolveFlowStateRoot, sha256Text, withFileLockSync, writeJsonAtomic } from './git.mjs'
import { resolveCommonGitDir } from './git-fast.mjs'
import { TERMINAL_DOC_STATUSES, TERMINAL_TASK_STATUSES, listTaskLedgers } from './ledger.mjs'
import { indexPlanDocs } from './plan-index.mjs'
import { readSessionState } from './session-state.mjs'
import { toRelPath } from './visual-layout.mjs'
import { MAX_PROTOTYPE_SRCDOC_BYTES } from './visual-render.mjs'

export const BRIEF_SCHEMA_VERSION = 1
export const MAX_PROTOTYPE_FILE_BYTES = MAX_PROTOTYPE_SRCDOC_BYTES
export const ALLOWED_PROTOTYPE_SCHEMES = Object.freeze(['http:', 'https:', 'file:'])
export const SAFE_BRIEF_KEY_RE = /^[a-z0-9\u4e00-\u9fa5._-]{1,80}$/

const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif|svg)$/i
const HTML_EXT_RE = /\.(?:html?|xhtml)$/i

export function resolveBriefsDir(mainRoot) {
  const root = resolve(String(mainRoot || process.cwd()))
  const gitCommonDir = resolveCommonGitDir(root)
  return gitCommonDir ? join(resolveFlowStateRoot(gitCommonDir, root), 'briefs') : join(root, '.worktrees', '.state', 'briefs')
}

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
  const s = String(raw ?? '').trim().normalize('NFC').toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5._-]+/g, '-').replace(/\.{2,}/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
  return s || 'default'
}

export function sanitizeBriefKey(raw) {
  const src = String(raw ?? '').trim().normalize('NFC')
  if (!src) return 'default'
  const low = src.toLowerCase()
  const hasNonAscii = /[^\x20-\x7e]/.test(src)
  const asciiSlug = low
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!hasNonAscii && asciiSlug && asciiSlug.length <= 48) {
    return asciiSlug
  }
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

/** 工作区根目录解析：显式非 mainRoot 的 workRoot 优先，其次穿透 ledger.worktreePath，最后回退 mainRoot。 */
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

function extractReadableSlugFromDocPath(file) {
  if (!file) return null
  const raw = posixPath(String(file).trim())
  if (!raw) return null
  const fn = parseDocFilename(raw)
  const rawSlug = fn?.slug || basename(raw, '.md').replace(/^\d{6,8}-/, '').replace(/-(?:prd|spec|todo)$/i, '')
  const cleaned = String(rawSlug || '').replace(/^issue\d+-/i, '').trim()
  return cleaned ? sanitizeBriefKey(cleaned) : null
}

/**
 * 5 级确定性目标 Brief Key 解析：
 * 1) 显式 briefKey 或 ledger.briefKey；2) taskId / fm.task_id / ledger.taskId；
 * 3) 文档文件名剥离日期、issueN- 与后缀后的可读 slug；4) PRD / masterPrdRel；5) 扫描 sidecars 反查。
 */
export function resolveBriefTargetKey({
  mainRoot, workRoot = mainRoot, briefKey = null, taskId = null, file = null, ledger = null, masterPrdRel = null,
} = {}) {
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

  // Level 1: 显式 briefKey / ledger.briefKey
  const lv1 = hasKey(briefKey) || hasKey(ledger?.briefKey)
  if (lv1) return lv1

  // Level 2: taskId / fm.task_id / ledger.taskId
  const candTask = taskId || fmData?.task_id || ledger?.taskId || null
  const lv2 = hasKey(candTask)
  if (lv2) return lv2

  // Level 3: 文档文件名剥离 issueN- 与 -(prd|spec|todo) 后的可读 slug
  const fileSlug = extractReadableSlugFromDocPath(file)
  const lv3 = hasKey(fileSlug)
  if (lv3) return lv3

  // Level 4: PRD 文档或 masterPrdRel
  const isPrdDoc = String(fmData?.kind ?? '').toLowerCase() === 'prd' || (file && /(?:^|\/)prd\//.test(posixPath(file)))
  const prdCand = isPrdDoc ? file : (masterPrdRel || ledger?.prdFile || null)
  if (prdCand) {
    const lv4 = hasKey(deriveMasterPrdBriefKey(prdCand))
    if (lv4) return lv4
  }

  // Level 5: 扫描已有 sidecars 精确反查 taskId / masterPrdRel
  const normRel = file ? posixPath(file) : (masterPrdRel ? posixPath(masterPrdRel) : null)
  const normTask = candTask ? sanitizeBriefKey(candTask) : null
  for (const sc of listBriefSidecars(effMain)) {
    if (normTask && sc.taskId && sanitizeBriefKey(sc.taskId) === normTask) return sc.briefKey
    if (normRel && sc.masterPrdRel && posixPath(sc.masterPrdRel) === normRel) return sc.briefKey
  }
  return null
}

/** 为兄弟/子切片解析与实际仓外简报文件一致的可读 key（消除裸 issue-N.html 404，不改 sliceKeyOf 依赖图键语义）。 */
export function resolveSliceBriefKey(mainRoot, slice, sidecars = null) {
  const effMain = resolve(String(mainRoot || process.cwd()))
  const allSc = Array.isArray(sidecars) ? sidecars : listBriefSidecars(effMain)
  const rawTaskId = String(slice?.data?.task_id || slice?.taskId || '').trim()
  const readableSlug = extractReadableSlugFromDocPath(slice?.rel)
  const rawKey = String(slice?.key || '').trim()

  const candidates = [rawTaskId, readableSlug, rawKey].filter(Boolean).map(sanitizeBriefKey)
  for (const c of candidates) {
    const hit = allSc.find((sc) => sc.briefKey === c || (sc.taskId && sanitizeBriefKey(sc.taskId) === c))
    if (hit) return hit.briefKey
  }
  if (rawTaskId && !/^issue-?\d+$/i.test(rawTaskId)) return sanitizeBriefKey(rawTaskId)
  if (readableSlug && !/^issue-?\d+$/i.test(readableSlug)) return readableSlug
  return sanitizeBriefKey(rawKey || 'slice')
}

/** 从指定简报安全移除原型附件（防路径穿越），未命中抛 PROTOTYPE_ID_NOT_FOUND。 */
export function removePrototypeAttachment({ mainRoot, briefKey, sidecar, prototypeId }) {
  const rawId = String(prototypeId ?? '').trim()
  const want = sanitizeBriefKey(rawId)
  const list = Array.isArray(sidecar?.prototypes) ? sidecar.prototypes : []
  const hit = list.find((p) => p.id === want || p.id === rawId || p.title.toLowerCase() === rawId.toLowerCase())
  if (!hit) {
    throw Object.assign(
      new Error(`PROTOTYPE_ID_NOT_FOUND: 未找到原型 "${rawId}"（可用：${list.map((p) => p.id).join(', ') || '无'}）`),
      { code: 'PROTOTYPE_ID_NOT_FOUND', exitCode: EXIT.USAGE },
    )
  }
  if (hit.stagedFile) {
    const { prototypesDir } = resolveBriefPaths(mainRoot, briefKey)
    const dirAbs = resolve(prototypesDir)
    const safeBase = basename(String(hit.stagedFile))
    const stagedAbs = resolve(dirAbs, safeBase)
    if (stagedAbs.startsWith(dirAbs) && existsSync(stagedAbs)) {
      rmSync(stagedAbs, { force: true })
    }
  }
  return { removed: hit, remaining: list.filter((p) => p.id !== hit.id) }
}

export function formatClickableFileUri(absPath) {
  return pathToFileURL(resolve(String(absPath || ''))).href
}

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

const TEMPLATE_ANGLE_SPAN_RE = /<([^<>\n]{2,160})>/g
const KNOWN_STUB_ANGLE_RE = /^(?:tbd|todo|placeholder|fill|none|待补齐|待补充|待填写)$/i
const LOWER_TAG_WORD_RE = /^[a-z][a-z0-9-]{0,19}$/

function stripTemplateAnglePlaceholders(text) {
  let matched = false
  const cleaned = String(text ?? '').replace(TEMPLATE_ANGLE_SPAN_RE, (full, inner, offset, str) => {
    const prev = offset > 0 ? str[offset - 1] : ''
    const next = str[offset + full.length] || ''
    if (/[A-Za-z0-9_$]/.test(prev) || prev === '/' || next === '/' || /^\s/.test(inner)) return full
    if (LOWER_TAG_WORD_RE.test(inner) && !KNOWN_STUB_ANGLE_RE.test(inner)) return full
    if (/[\u4e00-\u9fff]/.test(inner) || inner.includes('|') || /\s\/\s/.test(inner) || KNOWN_STUB_ANGLE_RE.test(inner.trim())) {
      matched = true
      return ''
    }
    return full
  })
  return { matched, cleaned }
}

/** 识别初始模板尖括号占位行（如 `<这件事做成之后…>`、`门型：<two-way | one-way>`），不误杀泛型、标签、数值比较与路径模式。 */
export function isTemplatePlaceholderText(raw) {
  const s = String(raw ?? '').trim()
  if (!s || !s.includes('<') || !s.includes('>')) return false
  const { matched, cleaned } = stripTemplateAnglePlaceholders(s)
  if (!matched) return false
  const clauses = cleaned.split(/[；;]+/).map((c) => c.trim()).filter(Boolean)
  return clauses.every((cl) => cl.replace(/^[^<>]{1,24}[:：]\s*/, '').replace(/[\s，,。:：()（）\-—_]+/g, '').length === 0)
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
      ...(Array.isArray(val.noteItems) && val.noteItems.length > 0 ? { noteItems: val.noteItems.map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 24) } : {}),
      ...(val.before ? { before: String(val.before).trim().slice(0, 400) } : {}),
      ...(val.after ? { after: String(val.after).trim().slice(0, 400) } : {}),
      ...(val.reason ? { reason: String(val.reason).trim().slice(0, 400) } : {}),
      ...(val.replacementId ? { replacementId: String(val.replacementId).trim().slice(0, 120) } : {}),
      ...(val.targetDomain ? { targetDomain: String(val.targetDomain).trim().slice(0, 120) } : {}),
    }
  }
  return out
}

export function normAddedFeaturesList(rawList) {
  const out = [], seen = new Set()
  for (const item of Array.isArray(rawList) ? rawList : []) {
    const id = String(item?.id ?? '').trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push({ id, domain: String(item.domain ?? 'planned').trim() || 'planned', title: String(item.title ?? id).trim().slice(0, 120), summary: String(item.summary ?? item.description ?? '').trim().slice(0, 300), dependsOn: uniqClean(item.dependsOn ?? []) })
  }
  return out
}

export function normRemovedFeaturesList(rawList) {
  const out = [], seen = new Set()
  for (const item of Array.isArray(rawList) ? rawList : []) {
    const id = String(item?.id ?? '').trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push({ id, reason: String(item.reason ?? '').trim().slice(0, 300), ...(item.replacementId ? { replacementId: String(item.replacementId).trim().slice(0, 120) } : {}) })
  }
  return out
}

export function normalizeSidecar(raw = {}, fallbackKey = 'default') {
  const briefKey = sanitizeBriefKey(raw.briefKey || fallbackKey)
  const kindRaw = String(raw.kind ?? 'topic').trim().toLowerCase()
  const kind = ['topic', 'task', 'master-prd'].includes(kindRaw) ? kindRaw : 'topic'
  const prototypes = (Array.isArray(raw.prototypes) ? raw.prototypes : []).map((p, i) => normalizePrototypeEntry(p, i)).filter(Boolean)
  const cleanProse = (arr) => uniqClean(arr).filter((x) => !isTemplatePlaceholderText(x))
  const rawVerdict = String(raw.verdict ?? '').trim().slice(0, 500)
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
    verdict: isTemplatePlaceholderText(rawVerdict) ? '' : rawVerdict,
    goals: cleanProse(raw.goals ?? []),
    nonGoals: cleanProse(raw.nonGoals ?? []),
    affectedDomains: uniqClean(raw.affectedDomains ?? []),
    affectedFeatures: uniqClean(raw.affectedFeatures ?? []),
    featureChanges: normFeatureChangesMap(raw.featureChanges),
    addedFeatures: normAddedFeaturesList(raw.addedFeatures),
    removedFeatures: normRemovedFeaturesList(raw.removedFeatures),
    affectedFlows: uniqClean(raw.affectedFlows ?? []),
    flowDeltas: cleanProse(raw.flowDeltas ?? []),
    decisions: cleanProse(raw.decisions ?? []),
    openQuestions: cleanProse(raw.openQuestions ?? []),
    prototypes,
    confirmedAt: raw.confirmedAt ? String(raw.confirmedAt) : null,
    confirmedFingerprint: raw.confirmedFingerprint ? String(raw.confirmedFingerprint) : null,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : null,
  }
}

export function readBriefSidecar(mainRoot, briefKey) {
  if (!mainRoot || !briefKey) return null
  const primary = resolveBriefPaths(mainRoot, briefKey)
  const raw = readJsonSafe(primary.jsonPath, null)
  if (raw && typeof raw === 'object') return normalizeSidecar(raw, primary.briefKey)
  const legacyKey = legacySanitizeBriefKey(briefKey)
  if (legacyKey && legacyKey !== primary.briefKey) {
    const legacyRaw = readJsonSafe(join(primary.dir, `${legacyKey}.json`), null)
    if (legacyRaw && typeof legacyRaw === 'object') return normalizeSidecar(legacyRaw, legacyKey)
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

export function computeBriefFingerprint(sidecar) {
  const n = normalizeSidecar(sidecar, sidecar?.briefKey || 'default')
  return sha256Text(JSON.stringify({
    title: n.title, verdict: n.verdict, goals: n.goals, nonGoals: n.nonGoals,
    affectedDomains: n.affectedDomains, affectedFeatures: n.affectedFeatures,
    featureChanges: n.featureChanges, addedFeatures: n.addedFeatures, removedFeatures: n.removedFeatures,
    affectedFlows: n.affectedFlows, flowDeltas: n.flowDeltas,
    decisions: n.decisions, openQuestions: n.openQuestions,
    prototypes: n.prototypes.map((p) => ({
      id: p.id, title: p.title, kind: p.kind, target: p.target,
      stagedFile: p.stagedFile ?? null, sourceSkill: p.sourceSkill ?? null, note: p.note ?? null, selected: Boolean(p.selected),
    })),
  }))
}

export function resolveConfirmedState(sidecar, fingerprint = null) {
  if (!sidecar?.confirmedAt || !sidecar?.confirmedFingerprint) return 'draft'
  return sidecar.confirmedFingerprint === (fingerprint || computeBriefFingerprint(sidecar)) ? 'confirmed' : 'stale'
}

function parsePrototypeSpec(rawSpec, fallbackTitle = '') {
  const raw = String(rawSpec ?? '').trim()
  if (!raw) throw Object.assign(new Error('INVALID_PROTOTYPE: --prototype 不能为空'), { code: 'INVALID_PROTOTYPE', exitCode: EXIT.USAGE })
  const eqIdx = raw.indexOf('=')
  const hasTitle = eqIdx > 0 && !raw.slice(0, eqIdx).includes('://') && !raw.slice(0, eqIdx).includes('/') && !raw.slice(0, eqIdx).includes('\\')
  return { parsedTitle: hasTitle ? raw.slice(0, eqIdx).trim() : String(fallbackTitle || '').trim(), rawTarget: hasTitle ? raw.slice(eqIdx + 1).trim() : raw }
}

function stageLocalPrototypeFile({ mainRoot, briefKey, absPath, rawTarget, id, title, sourceSkill, note, existingCount }) {
  const st = statSync(absPath)
  if (!st.isFile()) throw Object.assign(new Error(`INVALID_PROTOTYPE: "${rawTarget}" 不是普通文件`), { code: 'INVALID_PROTOTYPE', exitCode: EXIT.USAGE })
  if (st.size > MAX_PROTOTYPE_FILE_BYTES) {
    throw Object.assign(
      new Error(`BLOCKED_PROTOTYPE_TOO_LARGE: 本地原型 "${basename(absPath)}" 体积 ${st.size} B 超过 ${MAX_PROTOTYPE_FILE_BYTES} B (512 KB) 上限。`),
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
    id, title: title || basename(absPath), kind,
    target: toRelPath(rawTarget) || basename(absPath),
    stagedFile: safeBase, sourceSkill, note, selected: false,
  }, existingCount)
}

/** 校验并暂存宿主中立 UI 原型附件（仅允许 http/https/file 白名单，本地单文件 <= 512 KB）。 */
export function stagePrototypeAttachment({ mainRoot, workRoot = mainRoot, briefKey, rawSpec, title = '', sourceSkill = '', note = '', existingCount = 0 }) {
  const { parsedTitle, rawTarget } = parsePrototypeSpec(rawSpec, title)
  if (!rawTarget) throw Object.assign(new Error('INVALID_PROTOTYPE: 原型目标路径或 URL 不能为空'), { code: 'INVALID_PROTOTYPE', exitCode: EXIT.USAGE })
  const compact = rawTarget.replace(/[\u0000-\u0020]+/g, '')
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]+):/.exec(compact)
  const id = sanitizeBriefKey(parsedTitle || basename(rawTarget).replace(/\.[^.]+$/, '') || `proto-${existingCount + 1}`)

  if (schemeMatch) {
    const scheme = `${schemeMatch[1].toLowerCase()}:`
    if (!ALLOWED_PROTOTYPE_SCHEMES.includes(scheme)) {
      throw Object.assign(
        new Error(`BLOCKED_UNSAFE_PROTOTYPE_URI: 原型协议 "${scheme}" 不在白名单（仅允许 http: / https: / file:），已拦截。`),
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

export function moveBriefFiles({ mainRoot, fromKey, targetKey, lockHeld = false }) {
  return withBriefLockSync(mainRoot, null, () => {
    const dstPaths = resolveBriefPaths(mainRoot, targetKey)
    if (fromKey && fromKey !== targetKey) {
      const srcPaths = resolveBriefPaths(mainRoot, fromKey)
      if (existsSync(srcPaths.prototypesDir)) {
        mkdirSync(dstPaths.prototypesDir, { recursive: true })
        for (const ent of readdirSync(srcPaths.prototypesDir, { withFileTypes: true })) {
          if (ent.isFile()) copyFileSync(join(srcPaths.prototypesDir, ent.name), join(dstPaths.prototypesDir, ent.name))
        }
      }
      rmSync(srcPaths.jsonPath, { force: true })
      rmSync(srcPaths.htmlPath, { force: true })
      rmSync(srcPaths.prototypesDir, { recursive: true, force: true })
    }
    mkdirSync(dstPaths.dir, { recursive: true })
    return dstPaths
  }, { alreadyHeld: lockHeld })
}

export function writeBriefSidecar(mainRoot, briefKey, sidecar, { lockHeld = false } = {}) {
  return withBriefLockSync(mainRoot, briefKey, () => {
    const paths = resolveBriefPaths(mainRoot, briefKey)
    mkdirSync(paths.dir, { recursive: true })
    writeJsonAtomic(paths.jsonPath, sidecar)
    return paths
  }, { alreadyHeld: lockHeld })
}

/** 清理已终态归档或过期的仓外 Brief（供 `flow cleanup` / `flow abort` 调用）。 */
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
      if (explicitTaskKey && sc.kind !== 'master-prd' && (sc.taskId === taskId || sc.briefKey === explicitTaskKey || sc.parentBriefKey === explicitTaskKey)) {
        shouldPrune = true
      } else if (sc.kind === 'task' && sc.taskId) {
        const led = ledgerByTask.get(sc.taskId)
        const updatedMs = sc.updatedAt ? Date.parse(sc.updatedAt) : NaN
        if (led && TERMINAL_TASK_STATUSES.has(String(led.status ?? '').toLowerCase())) shouldPrune = true
        else if (!led && Number.isFinite(updatedMs) && updatedMs < cutoffMs) shouldPrune = true
      } else if (sc.kind === 'master-prd' && sc.masterPrdRel) {
        const prdDoc = allDocs.find((d) => d.kind === 'prd' && deriveMasterPrdBriefKey(d.rel) === sc.briefKey)
        if (prdDoc && (prdDoc.archived || TERMINAL_DOC_STATUSES.has(prdDoc.status))) {
          const hasActiveChild = ledgers.some((l) =>
            l && !TERMINAL_TASK_STATUSES.has(String(l.status ?? '').toLowerCase())
            && l.prdFile && deriveMasterPrdBriefKey(l.prdFile) === sc.briefKey)
          if (!hasActiveChild) shouldPrune = true
        }
      } else if (sc.kind === 'topic') {
        const tEntry = sc.topicId ? session?.topics?.[sc.topicId] : null
        const updatedMs = sc.updatedAt ? Date.parse(sc.updatedAt) : NaN
        const consumedLed = tEntry?.consumedByTaskId ? ledgerByTask.get(tEntry.consumedByTaskId) : null
        const consumedByTarget = Boolean(taskId && tEntry?.consumedByTaskId === taskId)
        const consumedByTerminal = Boolean(consumedLed && TERMINAL_TASK_STATUSES.has(String(consumedLed.status ?? '').toLowerCase()))
        if (consumedByTarget || consumedByTerminal || tEntry?.consumedByTaskId || (Number.isFinite(updatedMs) && updatedMs < cutoffMs)) {
          shouldPrune = true
        }
      }

      if (shouldPrune) {
        const p = resolveBriefPaths(effMain, sc.briefKey)
        rmSync(p.jsonPath, { force: true })
        rmSync(p.htmlPath, { force: true })
        rmSync(p.prototypesDir, { recursive: true, force: true })
        pruned.push(sc.briefKey)
      } else {
        kept += 1
      }
    }
    return { pruned, kept }
  })
}

export const SHOW_USER_MILESTONES = Object.freeze([
  'triage', 'init', 'slice', 'clarify',
  'critique-pass', 'critique-reject', 'critique-continue', 'critique-override',
  'approve', 'verify', 'submit', 'render',
])

const MILESTONE_LABELS = Object.freeze({
  triage: '需求分流', init: '规划初始化', slice: '切片拆解', clarify: '澄清确认',
  'critique-pass': '规划内审通过', 'critique-reject': '规划内审退回',
  'critique-continue': '停损继续规划', 'critique-override': '人类裁决解锁',
  approve: '规划批准', verify: '实证验证', submit: '提审就绪', render: '常青架构图刷新',
  start: '开工就绪', finalize: '文档归档同步', merge: '合入收尾',
})

/** 生成统一的 `[SHOW USER]` 提醒块（含可点击 file:// URI、生命周期状态与摘要计数）。 */
export function formatShowUserNotice({ stage = 'sync', brief = null, archMap = null, title = '' } = {}) {
  const label = MILESTONE_LABELS[stage] || stage
  if (archMap) {
    const uri = archMap.htmlUri || (archMap.absPath ? formatClickableFileUri(archMap.absPath) : '')
    const tabs = Array.isArray(archMap.activeTabs) ? archMap.activeTabs.length : 0
    const status = archMap.optedOut ? '已豁免' : '已同步'
    const summary = `${archMap.relPath || 'docs/architecture-map.html'} · ${tabs || 1} 类图表${archMap.bytes ? ` · ${archMap.bytes} B` : ''}`
    const text = `[SHOW USER] ${label} · ${title || '架构全景图'}（${status} | ${summary}）\n  -> ${uri}`
    return { stage, kind: 'architecture-map', uri, status, summary, text }
  }
  if (!brief || !brief.htmlUri) return null
  const status = brief.verdictStatus || (brief.confirmedState === 'confirmed' ? '已确认' : (brief.confirmedState === 'stale' ? '待重审' : '草稿'))
  const parts = []
  if (brief.briefKey) parts.push(`简报:${brief.briefKey}`)
  if (Number(brief.changedCount) > 0) parts.push(`变更:${brief.changedCount}`)
  if (Number(brief.impactedCount) > 0) parts.push(`波及:${brief.impactedCount}`)
  if (Number(brief.activeTabCount) > 0) parts.push(`图表:${brief.activeTabCount}`)
  if (Number(brief.prototypeCount) > 0) parts.push(`原型:${brief.prototypeCount}`)
  const summary = parts.join(' · ') || status
  const text = `[SHOW USER] Living Visual Brief（${label}）· ${brief.title || title || brief.briefKey}（${status} | ${summary}）\n  -> ${brief.htmlUri}`
  return { stage, kind: 'visual-brief', uri: brief.htmlUri, status, summary, text }
}

/** 非 JSON 模式下直接输出 `[SHOW USER]` 块；JSON 模式返回结构供负载展开。 */
export function emitShowUserNotice(notice, { json = false, stream = process.stdout } = {}) {
  if (!notice?.text) return null
  if (!json && stream && typeof stream.write === 'function') stream.write(`${notice.text}\n`)
  return notice
}

export function buildBriefSummaryObject(mainRoot, sidecar, extra = {}) {
  if (!sidecar) return null
  const paths = resolveBriefPaths(mainRoot, sidecar.briefKey)
  const fp = extra.briefFingerprint || computeBriefFingerprint(sidecar)
  const confirmedState = extra.confirmedState || resolveConfirmedState(sidecar, fp)
  const selected = (sidecar.prototypes ?? []).find((p) => p.selected) ?? null
  const oc = extra.visualModel?.overlayCounts || null
  const verdictStatus = extra.visualModel?.verdict?.status || null
  return {
    briefKey: sidecar.briefKey, kind: sidecar.kind,
    ...(sidecar.parentBriefKey ? { parentBriefKey: sidecar.parentBriefKey } : {}),
    title: sidecar.title, confirmedState, ...(verdictStatus ? { verdictStatus } : {}), confirmedAt: sidecar.confirmedAt ?? null, briefFingerprint: fp,
    htmlPath: paths.htmlPath, htmlUri: formatClickableFileUri(paths.htmlPath), jsonPath: paths.jsonPath,
    prototypeCount: (sidecar.prototypes ?? []).length, selectedPrototypeId: selected?.id ?? null,
    ...(oc ? { changedCount: (oc.added || 0) + (oc.modified || 0) + (oc.removed || 0), impactedCount: oc.impacted || 0 } : {}),
    ...(Array.isArray(extra.visualModel?.activeTabs) ? { activeTabCount: extra.visualModel.activeTabs.length } : {}),
    updatedAt: sidecar.updatedAt ?? null,
    ...(extra.featureMapSource ? { featureMapSource: extra.featureMapSource } : {}),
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

/** 构造纯相对父/子/兄弟简报链接（零绝对路径与宿主目录泄漏）。 */
export function buildBriefNavLinks({ norm, childSlices, masterRel }) {
  const resolvedParentKey = norm.parentBriefKey && isValidBriefKey(norm.parentBriefKey)
    ? norm.parentBriefKey
    : (norm.kind !== 'master-prd' && masterRel ? deriveMasterPrdBriefKey(masterRel) : null)
  const parentBriefHref = resolvedParentKey && isValidBriefKey(resolvedParentKey) ? `./${resolvedParentKey}.html` : null
  const childBriefLinks = norm.kind === 'master-prd'
    ? childSlices.map((sl) => {
        const cKey = sanitizeBriefKey(sl.briefKey || sl.key)
        return {
          key: cKey, title: sl.title || sl.key, status: sl.status, done: Boolean(sl.done),
          wave: sl.wave || 1, scopeCount: Number(sl.scopeCount) || 0,
          dependsOn: Array.isArray(sl.dependsOn) ? sl.dependsOn : [],
          href: `./${cKey}.html?from=${encodeURIComponent(norm.briefKey)}`,
        }
      })
    : []
  const siblingBriefLinks = norm.kind !== 'master-prd' && childSlices.length > 0
    ? childSlices.map((sl) => {
        const cKey = sanitizeBriefKey(sl.briefKey || sl.key)
        const isCurrent = cKey === norm.briefKey || (norm.taskId && sanitizeBriefKey(norm.taskId) === cKey)
        return {
          key: cKey, title: sl.title || sl.key, status: sl.status, done: Boolean(sl.done),
          wave: sl.wave || 1, current: Boolean(isCurrent),
          href: resolvedParentKey && isValidBriefKey(resolvedParentKey)
            ? `./${cKey}.html?from=${encodeURIComponent(resolvedParentKey)}`
            : `./${cKey}.html`,
        }
      })
    : []
  return { parentBriefHref, childBriefLinks, siblingBriefLinks }
}
