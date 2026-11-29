/**
 * empirical-artifacts.mjs —— 工具无关结构化实证附件校验、UI 变更防敷衍判定与 PR 实证清单排版。
 *
 * 判据只有一条：**附件必须是真实存在的非空常规文件**，观察必须是真的写下来的运行/渲染结果。
 * 用什么工具产出附件、在哪个环境渲染，本模块一概不感知——它只看客观产物。
 * 记录落在仓外状态目录（`evidence.json` 与审查回执），不碰任何 Git 跟踪文件。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块）。
 */

import { EXIT } from './exit-codes.mjs'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path'

import { posixPath, readTextSafe, sha256File, updateJsonLockedSync } from './git.mjs'
import { containsHomedirLeak, stripHomedirLeaks } from './git-core.mjs'
import { SYNTHETIC_OBSERVATION_TEXTS, evaluateTextSubstance, isSyntheticObservationText } from './evidence-substance.mjs'
import { isNonUiVisualAsset, isUiVisualFileCandidate } from './static-gates.mjs'
import { stageTaskArtifact, validateE2eEvidenceText } from './verify-state.mjs'

export { SYNTHETIC_OBSERVATION_TEXTS, isNonUiVisualAsset, isUiVisualFileCandidate }

/** 单个附件体积上限：超过它就不再是「实证产物」，而是留下来的临时大二进制。 */
export const ARTIFACT_MAX_BYTES = 50 * 1024 * 1024

const ARTIFACT_STAGE_PREFIX_RE = /^(before|after):(.+)$/i

/** 解析 `--artifact` 可选 `before:` / `after:` 阶段前缀（默认 `after`，绝不误拆 Windows `C:\...` 盘符路径）。 */
export function parseArtifactStageInput(raw) {
  const trimmed = String(raw ?? '').trim()
  const m = ARTIFACT_STAGE_PREFIX_RE.exec(trimmed)
  if (!m) return { stage: 'after', path: trimmed }
  return { stage: m[1].toLowerCase(), path: m[2].trim() }
}

function normStage(stage) {
  return String(stage ?? 'after').trim().toLowerCase() === 'before' ? 'before' : 'after'
}

function normRel(p) {
  return posixPath(String(p ?? '')).trim().replace(/^\.\//, '').replace(/^\/+/, '')
}

/** 把 CLI 的 `--artifact`（单值、多值或逗号分隔）统一成路径数组。 */
export function artifactPathsOf(opts = {}) {
  const raw = []
  for (const key of ['artifact', 'artifacts']) {
    const val = opts?.[key]
    if (Array.isArray(val)) raw.push(...val)
    else if (typeof val === 'string') raw.push(val)
  }
  return raw.flatMap((s) => String(s ?? '').split(',')).map((s) => s.trim()).filter(Boolean)
}

/** 把用户声明的附件路径解析为仓库内相对路径；仓库外附件保留绝对路径并标记 external。 */
function resolveArtifactRel(repoRoot, rawPath) {
  const raw = String(rawPath ?? '').trim()
  if (!raw) return null
  const abs = isAbsolute(raw) ? resolve(raw) : resolve(repoRoot ?? process.cwd(), raw)
  if (!repoRoot) return { relPath: posixPath(abs), abs, external: true }
  const rel = relative(resolve(repoRoot), abs)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return { relPath: posixPath(abs), abs, external: true }
  return { relPath: posixPath(rel), abs, external: false }
}

/**
 * 校验并登记单个附件：必须真实存在、是常规文件、字节数大于 0。
 * 目录、空文件、不存在三者各自给出可执行的修正提示，绝不退化成「跳过」。
 */
export function resolveArtifactRecord(repoRoot, rawPath, capturedAt = new Date().toISOString()) {
  const parsed = parseArtifactStageInput(rawPath)
  const located = resolveArtifactRel(repoRoot, parsed.path)
  if (!located) {
    return { ok: false, code: 'BLOCKED_ARTIFACT_INVALID', reason: '--artifact 传入了空路径，请给出实证附件的真实路径。' }
  }
  let st
  try {
    st = statSync(located.abs)
  } catch {
    return {
      ok: false,
      code: 'BLOCKED_ARTIFACT_MISSING',
      reason: `实证附件不存在：${located.relPath}；请传真实产出的附件路径，不要把尚未生成的文件写进 --artifact。`,
    }
  }
  if (st.isDirectory()) {
    return {
      ok: false,
      code: 'BLOCKED_ARTIFACT_IS_DIRECTORY',
      reason: `实证附件是目录而非文件：${located.relPath}；--artifact 只接受常规文件，请指向具体产物。`,
    }
  }
  if (!st.isFile()) {
    return {
      ok: false,
      code: 'BLOCKED_ARTIFACT_NOT_REGULAR',
      reason: `实证附件不是常规文件（符号链接、设备或管道）：${located.relPath}。`,
    }
  }
  if (st.size <= 0) {
    return {
      ok: false,
      code: 'BLOCKED_ARTIFACT_EMPTY',
      reason: `实证附件是 0 字节空文件：${located.relPath}；空文件证明不了任何事，请确认真实产出后重传。`,
    }
  }
  if (st.size > ARTIFACT_MAX_BYTES) {
    return {
      ok: false,
      code: 'BLOCKED_ARTIFACT_TOO_LARGE',
      reason: `实证附件 ${located.relPath} 有 ${st.size} 字节，超过 ${ARTIFACT_MAX_BYTES} 字节上限；大体积临时产物不要留在工作区或实证链里。`,
    }
  }
  const digest = sha256File(located.abs)
  return {
    ok: true,
    record: {
      relPath: located.relPath,
      stage: parsed.stage,
      bytes: st.size,
      sha256Prefix: String(digest ?? '').slice(0, 12),
      capturedAt: String(capturedAt),
      ...(located.external ? { external: true } : {}),
    },
  }
}

/** 批量归一化声明附件：出错即整体失败，不把坏附件混进账本。 */
export function normalizeArtifactRecords({ repoRoot = null, artifacts = [], capturedAt = null } = {}) {
  const stamp = capturedAt ? String(capturedAt) : new Date().toISOString()
  const records = []
  const errors = []
  const seen = new Set()
  for (const raw of Array.isArray(artifacts) ? artifacts : []) {
    const res = resolveArtifactRecord(repoRoot, raw, stamp)
    if (!res.ok) {
      errors.push({ path: normRel(parseArtifactStageInput(raw).path), code: res.code, message: res.reason })
      continue
    }
    const dedupKey = `${normStage(res.record.stage)}:${res.record.relPath}`
    if (seen.has(dedupKey)) continue
    seen.add(dedupKey)
    records.push(res.record)
  }
  return { ok: errors.length === 0, records, errors, error: errors[0]?.message ?? null, code: errors[0]?.code ?? null }
}

/**
 * 判断一段观察文本是否「有实质」：拒绝占位符、无信息水话与旧式合成串。
 * 判据只有一处实现（`evidence-substance.mjs`），提审、审查回执、放行理由三处都调它。
 */
export function evaluateObservationSubstance(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return { ok: false, code: 'BLOCKED_VISUAL_OBSERVATION_REQUIRED', reason: '未提供视觉/渲染观察摘要。' }
  if (isSyntheticObservationText(text)) {
    return {
      ok: false,
      code: 'BLOCKED_VISUAL_OBSERVATION_PLACEHOLDER',
      reason: `观察摘要「${text}」是旧式硬编码确认串，没有记录任何真实渲染结果；请写清看了哪个界面、看到了什么。`,
    }
  }
  const check = evaluateTextSubstance(text, { subject: '观察摘要' })
  if (!check.ok) return { ok: false, code: check.code, reason: check.reason }
  return { ok: true, code: null, reason: null, text: check.cleaned }
}

/**
 * 结构化实证与 UI 变更判定总入口。
 *
 * - `artifacts`：任意数量的真实非空附件，每一个都要过存在性/常规文件/非空校验。
 * - `visualFilesChanged`：命中界面资源扩展名的变更文件；为空则整套视觉判据不生效。
 * - `visualCheckedRaw`：裸布尔开关。它**只能**声明「我核验过」，不能自己充当证据。
 * - `observationSummary`：视觉/交互观察摘要，必须通过实质判据。
 * - `visualBlockedReason`：环境确实不具备渲染观察条件时的诚实报阻说明。
 */
export function validateArtifactsAndVisual({
  repoRoot = null,
  artifacts = [],
  visualFilesChanged = [],
  visualCheckedRaw = false,
  observationSummary = '',
  visualBlockedReason = '',
} = {}) {
  const normalized = normalizeArtifactRecords({ repoRoot, artifacts })
  const uiFiles = [...new Set((Array.isArray(visualFilesChanged) ? visualFilesChanged : [])
    .map((f) => posixPath(String(f ?? '')).trim())
    .filter(Boolean))].sort()
  if (!normalized.ok) {
    return {
      ok: false,
      code: normalized.code ?? 'BLOCKED_ARTIFACT_INVALID',
      exitCode: EXIT.FACT,
      reason: normalized.error,
      records: normalized.records,
      errors: normalized.errors,
      visual: { required: uiFiles.length > 0, uiFiles, satisfiedBy: null },
    }
  }

  const required = uiFiles.length > 0
  const observation = evaluateObservationSubstance(observationSummary)
  const blocked = evaluateObservationSubstance(visualBlockedReason)
  const hasArtifacts = normalized.records.length > 0
  const visual = {
    required,
    uiFiles,
    headSha: null,
    hasArtifacts,
    observational: observation.ok,
    blocked: blocked.ok,
    visualCheckedRaw: Boolean(visualCheckedRaw),
    satisfiedBy: hasArtifacts ? 'artifacts' : (blocked.ok ? 'blocked' : null),
    ...(observation.ok ? { observation: observation.text } : {}),
    ...(blocked.ok ? { blockedReason: blocked.text } : {}),
  }

  if (!required || visual.satisfiedBy) {
    return { ok: true, code: null, exitCode: EXIT.OK, reason: null, records: normalized.records, errors: [], visual }
  }

  const placeholder = observation.code === 'BLOCKED_VISUAL_OBSERVATION_PLACEHOLDER' ? observation.reason : null
  const invalidBlockedReason = String(visualBlockedReason ?? '').trim() && !blocked.ok ? blocked.reason : null
  const reason = [
    `BLOCKED_UI_ARTIFACT_REQUIRED: 变更触及界面资源（${uiFiles.slice(0, 5).join(', ')}），仅凭文字观察或 --visual-checked 开关不足以放行。`,
    placeholder,
    invalidBlockedReason,
    '请至少满足一项：① 附真实非空截图/录像实证附件 --artifact "<产物路径>"（可多个）；② 环境确实无法渲染时显式声明 --visual-blocked-reason "<阻塞原因>" 诚实报阻。',
  ].filter(Boolean).join(' ')
  return { ok: false, code: 'BLOCKED_UI_ARTIFACT_REQUIRED', exitCode: EXIT.FACT, reason, records: normalized.records, errors: [], visual }
}

/**
 * 提交/合并阶段的存量实证判定：只看 `evidence.json` 里已经落下的东西。
 *
 * 「什么都没声明」不算敷衍放行——那种情况下方已有独立门禁（`visualVerifiedHead`、
 * `behavioralGate`）会拦住。这里只拦一种行为：**声明了视觉核验，却拿不出证据**。
 */
export function evaluateStoredVisualEvidence({ evidence = null, policy = null, headSha = null } = {}) {
  const uiFiles = [...new Set((Array.isArray(policy?.visualFilesChanged) ? policy.visualFilesChanged : [])
    .map((f) => posixPath(String(f ?? '')).trim())
    .filter(Boolean))].sort()
  if (uiFiles.length === 0) return { ok: true, code: null, reason: null, unclaimed: true, uiFiles }

  const stored = evidence?.visual && typeof evidence.visual === 'object' ? evidence.visual : null
  if (stored && headSha && stored.headSha && stored.headSha !== headSha) {
    return {
      ok: false,
      code: 'BLOCKED_VISUAL_EVIDENCE_STALE',
      reason: `视觉实证绑定的 HEAD（${String(stored.headSha).slice(0, 7)}）已过期，请核验当前 HEAD（${String(headSha).slice(0, 7)}）后重跑 verify。`,
      uiFiles,
    }
  }

  const artifacts = Array.isArray(evidence?.artifacts)
    ? evidence.artifacts.filter((r) => String(r?.relPath ?? '').trim() && (r?.bytes === undefined || Number(r.bytes) > 0))
    : []
  if (artifacts.length > 0) return { ok: true, code: null, reason: null, unclaimed: false, uiFiles, satisfiedBy: 'artifacts' }
  for (const key of ['observation', 'blockedReason']) {
    const text = String(stored?.[key] ?? '').trim()
    if (!text) continue
    const sub = evaluateObservationSubstance(text)
    if (sub.ok) return { ok: true, code: null, reason: null, unclaimed: false, uiFiles, satisfiedBy: stored.satisfiedBy ?? key }
  }

  const claims = [
    { source: 'e2eObservation', text: String(evidence?.e2eObservation?.summary ?? '').trim() },
    { source: 'visualCheckEvidence', text: String(evidence?.visualCheckEvidence ?? '').trim() },
  ].filter((c) => c.text)
  for (const claim of claims) {
    const sub = evaluateObservationSubstance(claim.text)
    if (sub.ok) return { ok: true, code: null, reason: null, unclaimed: false, uiFiles, satisfiedBy: claim.source }
    if (sub.code === 'BLOCKED_VISUAL_OBSERVATION_PLACEHOLDER') {
      return {
        ok: false,
        code: 'BLOCKED_VISUAL_EVIDENCE_PLACEHOLDER',
        reason: `BLOCKED_VISUAL_EVIDENCE_PLACEHOLDER: ${sub.reason} 界面资源（${uiFiles.slice(0, 5).join(', ')}）改动不接受布尔开关自证的核验结论。`,
        uiFiles,
      }
    }
  }

  if (stored || claims.length > 0) {
    return {
      ok: false,
      code: 'BLOCKED_VISUAL_EVIDENCE_REQUIRED',
      reason: `BLOCKED_VISUAL_EVIDENCE_REQUIRED: 已声明核验界面资源（${uiFiles.slice(0, 5).join(', ')}），但实证里没有非空附件或可核对的渲染观察。请补 --artifact 或写下实际渲染/交互观察（无渲染环境时用 --visual-blocked-reason 诚实报阻）。`,
      uiFiles,
    }
  }
  return { ok: true, code: null, reason: null, unclaimed: true, uiFiles }
}

/** 合并新旧附件记录：按 `stage:relPath` 归并以最新一次为准并保留同指纹已上传缓存，按路径稳定排序。 */
export function mergeArtifactRecords(previous = [], next = []) {
  const byKey = new Map()
  for (const rec of [...(Array.isArray(previous) ? previous : []), ...(Array.isArray(next) ? next : [])]) {
    const relPath = posixPath(String(rec?.relPath ?? '')).trim()
    if (!relPath) continue
    const stage = normStage(rec?.stage)
    const key = `${stage}:${relPath}`
    const prev = byKey.get(key)
    const sha = String(rec.sha256Prefix ?? prev?.sha256Prefix ?? '')
    const sameHash = Boolean(prev && sha && prev.sha256Prefix === sha)
    const stagedPath = rec.stagedPath ?? (sameHash ? prev?.stagedPath : undefined)
    const observation = rec.observation ?? (sameHash ? prev?.observation : undefined)
    const uploaded = rec.uploaded ?? (sameHash ? prev?.uploaded : undefined)
    byKey.set(key, {
      relPath,
      stage,
      bytes: Number(rec.bytes ?? prev?.bytes ?? 0),
      sha256Prefix: sha,
      capturedAt: String(rec.capturedAt ?? prev?.capturedAt ?? ''),
      ...(rec.external || prev?.external ? { external: true } : {}),
      ...(stagedPath ? { stagedPath: posixPath(String(stagedPath)) } : {}),
      ...(observation ? { observation: String(observation).trim() } : {}),
      ...(uploaded && typeof uploaded === 'object' ? { uploaded } : {}),
    })
  }
  return [...byKey.values()].sort((a, b) => a.relPath.localeCompare(b.relPath) || (a.stage === 'before' ? -1 : 1) - (b.stage === 'before' ? -1 : 1))
}

const IMAGE_EXT_RE = /\.(?:png|jpe?g|gif|webp|svg|bmp|avif)$/i

export function guessArtifactContentType(filename) {
  switch (extname(String(filename ?? '')).toLowerCase()) {
    case '.png': return 'image/png'
    case '.jpg':
    case '.jpeg': return 'image/jpeg'
    case '.webp': return 'image/webp'
    case '.gif': return 'image/gif'
    case '.svg': return 'image/svg+xml'
    case '.mp4': return 'video/mp4'
    case '.webm': return 'video/webm'
    case '.json': return 'application/json'
    case '.md':
    case '.txt':
    case '.log': return 'text/plain; charset=utf-8'
    default: return 'application/octet-stream'
  }
}

/**
 * 暂存实证附件至仓外 `<gitCommonDir>/project-forge-flow/artifacts/<taskId>/`，
 * 并在托管平台声明 `capabilities.uploadAttachment === true` 时原生上传且缓存至 `evidence.json` 防重传。
 * 不支持附件上传的托管平台直接保留本地元数据摘要，不询问图床。
 */
export async function stageAndSyncTaskArtifacts({
  repoRoot = null,
  gitCommonDir = null,
  mainRoot = null,
  taskId = null,
  evidencePath = null,
  records = [],
  artifacts = [],
  backend = null,
  targetRepo = null,
  observationSummary = '',
} = {}) {
  const seedRecords = Array.isArray(records) && records.length > 0
    ? records.map((r) => ({ ...r }))
    : (Array.isArray(artifacts) && artifacts.length > 0
        ? normalizeArtifactRecords({ repoRoot, artifacts }).records
        : [])
  if (seedRecords.length === 0) {
    return { ok: true, records: [], uploadedCount: 0, cachedCount: 0, skippedUpload: true, warnings: [] }
  }

  const canUpload = Boolean(backend?.capabilities?.uploadAttachment === true && typeof backend.uploadAttachment === 'function')
  const providerKey = String(backend?.providerId ?? backend?.kind ?? '').trim().toLowerCase()
  const warnings = []
  let uploadedCount = 0
  let cachedCount = 0
  const updated = []

  for (const rawRec of seedRecords) {
    const rec = { ...rawRec }
    const obsClean = String(observationSummary ?? '').trim()
    if (obsClean && !rec.observation) rec.observation = obsClean

    let resolvedAbs = null
    if (rec.stagedPath && existsSync(rec.stagedPath)) {
      resolvedAbs = rec.stagedPath
    } else if (rec.relPath) {
      const cand = isAbsolute(rec.relPath) ? resolve(rec.relPath) : (repoRoot ? resolve(repoRoot, rec.relPath) : resolve(rec.relPath))
      if (existsSync(cand)) resolvedAbs = cand
    }

    if (gitCommonDir && taskId && resolvedAbs) {
      try {
        const staged = stageTaskArtifact(gitCommonDir, taskId, resolvedAbs, mainRoot ?? repoRoot ?? process.cwd(), { maxBytes: ARTIFACT_MAX_BYTES })
        if (staged.ok) {
          rec.stagedPath = staged.stagedPath
          if (!rec.sha256Prefix) rec.sha256Prefix = staged.sha256Prefix
          if (!rec.bytes) rec.bytes = staged.bytes
          resolvedAbs = staged.stagedPath
        }
      } catch (err) {
        warnings.push(`暂存附件 ${rec.relPath} 失败：${err instanceof Error ? err.message : String(err)}`)
      }
    }

    if (canUpload) {
      const cached = rec.uploaded
        && String(rec.uploaded.providerId ?? '').toLowerCase() === providerKey
        && String(rec.uploaded.sha256Prefix ?? '') === String(rec.sha256Prefix ?? '')
        && Boolean(rec.uploaded.url || rec.uploaded.markdown)
      if (cached) {
        cachedCount += 1
      } else if (resolvedAbs && existsSync(resolvedAbs)) {
        try {
          const filename = basename(rec.relPath || resolvedAbs)
          const buffer = readFileSync(resolvedAbs)
          const contentType = guessArtifactContentType(filename)
          const upRes = await backend.uploadAttachment({
            repo: targetRepo,
            filePath: resolvedAbs,
            filename,
            buffer,
            contentType,
          })
          if (upRes?.ok && (upRes.url || upRes.markdown)) {
            const url = upRes.url ?? null
            const md = upRes.markdown ?? (url ? (IMAGE_EXT_RE.test(filename) ? `![${filename}](${url})` : `[${filename}](${url})`) : null)
            rec.uploaded = {
              providerId: providerKey,
              url,
              markdown: md,
              sha256Prefix: String(rec.sha256Prefix ?? ''),
              uploadedAt: new Date().toISOString(),
            }
            uploadedCount += 1
          } else {
            warnings.push(`附件 ${filename} 上传失败（已回退为本地元数据摘要）：${upRes?.error ?? upRes?.reason ?? 'unknown'}`)
          }
        } catch (err) {
          warnings.push(`附件 ${rec.relPath} 上传异常（已回退为本地元数据摘要）：${err instanceof Error ? err.message : String(err)}`)
        }
      }
    }
    updated.push(rec)
  }

  let persisted = updated
  if (evidencePath) {
    updateJsonLockedSync(evidencePath, (prev) => {
      if (!prev || typeof prev !== 'object') return undefined
      persisted = mergeArtifactRecords(prev.artifacts ?? [], updated)
      return { ...prev, artifacts: persisted, updatedAt: new Date().toISOString() }
    })
  }
  return {
    ok: true,
    records: persisted,
    uploadedCount,
    cachedCount,
    skippedUpload: !canUpload,
    warnings,
  }
}

/**
 * 宿主无关实证桥接判据：无 shell smoke 命令时，须同时具备真实非空常规文件附件与通过实质校验的运行观察，
 * 零工具名硬编码，不弱化 requiredGates 与 check-fault。
 */
export function isHostArtifactSmokeVerified({ artifactRecords = [], e2eEvidence = '' } = {}) {
  const validArtifacts = (Array.isArray(artifactRecords) ? artifactRecords : []).filter(
    (r) => r && String(r.relPath ?? r.stagedPath ?? '').trim() && Number(r.bytes) > 0,
  )
  if (validArtifacts.length === 0) return false
  return validateE2eEvidenceText(e2eEvidence).ok === true
}

/**
 * `flow verify` 前置预检：先判校验，通过后把附件元数据与视觉结论并入 `evidence.json`。
 * 只写仓外状态文件；`evidencePath` 为空时退化为纯校验（不落账）。
 */
export function precheckVisualAndArtifacts({
  repoRoot = null,
  evidencePath = null,
  headSha = null,
  artifacts = [],
  visualFilesChanged = [],
  visualCheckedRaw = false,
  observationSummary = '',
  visualBlockedReason = '',
} = {}) {
  const gate = validateArtifactsAndVisual({
    repoRoot, artifacts, visualFilesChanged, visualCheckedRaw, observationSummary, visualBlockedReason,
  })
  if (!gate.ok) return gate
  if (!evidencePath) {
    return {
      ...gate,
      visual: { ...gate.visual, headSha: headSha ?? null },
      recorded: false,
    }
  }
  let records = []
  updateJsonLockedSync(evidencePath, (prev) => {
    records = mergeArtifactRecords(prev?.artifacts ?? [], gate.records ?? [])
    const visual = { ...gate.visual, headSha: headSha ?? prev?.headSha ?? null, recordedAt: new Date().toISOString() }
    return {
      ...(prev && typeof prev === 'object' ? prev : {}),
      ...(records.length > 0 ? { artifacts: records } : {}),
      ...(visual.required ? { visual } : {}),
      updatedAt: new Date().toISOString(),
    }
  })
  return { ...gate, records, recorded: true }
}

/**
 * 渲染 PR「验证证据」里的结构化实证摘要与附件清单。
 * 只写客观事实：文件相对路径、字节数、校验指纹前缀、环境阻塞说明。
 *
 * 一条铁律：**没有附件记录就不能说「已附附件」**。`satisfiedBy` 只描述证据形态，
 * 真附件是否存在以 `records` 为准——两者不一致时按最保守的一侧渲染。
 */
function escapeMdCell(raw, maxLen = 80) {
  const clean = String(raw ?? '').replace(/\r?\n+/g, ' ').replace(/\|/g, '\\|').trim()
  if (!clean) return '-'
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean
}

function resolveUploadedImageMarkdown(rec, base) {
  const md = String(rec?.uploaded?.markdown ?? '').trim()
  if (md && /^!\[/.test(md)) return md
  if (rec?.uploaded?.url && IMAGE_EXT_RE.test(base)) return `![${base}](${rec.uploaded.url})`
  return null
}

const HOST_ARTIFACT_PATH_RE = /(?:^|\/)(?:Users|home|WINDOWS|Windows|Temp|tmp|ProgramData|AppData|private\/tmp|var\/folders)\//i
const WIN_DRIVE_PATH_RE = /^[A-Za-z]:\//
const PLACEHOLDER_OBS_SEG_RE = /^(?:\.{2,}|…|\*|<[^>\s]+>)$/
const GENERIC_SYS_SUBDIR_RE = /^(?:temp|tmp|local|roaming|system32)$/i

function isPlaceholderObsSeg(seg) {
  const clean = String(seg ?? '').replace(/[,，。、;；:：]+$/, '')
  return !clean || PLACEHOLDER_OBS_SEG_RE.test(clean)
}

function isPlaceholderPathTail(tail) {
  const segs = String(tail ?? '').replace(/\\/g, '/').split('/').filter(Boolean)
  if (segs.length === 0) return true
  if (isPlaceholderObsSeg(segs[0])) return true
  if (segs.length === 2 && GENERIC_SYS_SUBDIR_RE.test(segs[0]) && isPlaceholderObsSeg(segs[1])) return true
  return segs.every((seg) => isPlaceholderObsSeg(seg))
}

/**
 * 将实证附件路径收敛为可安全写入公开 PR/Issue/评论的显示名：
 * - 仓外路径（`external === true`）、`file:///` URI、绝对路径、Windows 盘符路径或命中宿主机路径特征时，一律收敛为安全 basename；
 * - 仓库内相对路径原样返回；本地 `evidence.json` 仍保留完整路径供文件校验使用。
 */
export function formatPublicArtifactPath(recOrPath) {
  const isObj = recOrPath && typeof recOrPath === 'object'
  const raw = isObj ? (recOrPath.relPath ?? recOrPath.path ?? '') : recOrPath
  const rawStr = posixPath(String(raw ?? '')).trim()
  if (!rawStr) return 'artifact'
  const isFileUri = /^file:\/\//i.test(rawStr)
  const norm = /^file:\/\/\/[A-Za-z]:\//i.test(rawStr)
    ? rawStr.replace(/^file:\/\/\//i, '')
    : (isFileUri ? rawStr.replace(/^file:\/\//i, '') : rawStr)
  if (!norm) return 'artifact'
  const external = isObj && recOrPath.external === true
  const looksHostAbs = external
    || isFileUri
    || isAbsolute(norm)
    || WIN_DRIVE_PATH_RE.test(norm)
    || norm.startsWith('/')
    || containsHomedirLeak(norm)
    || HOST_ARTIFACT_PATH_RE.test(norm)
  if (!looksHostAbs) return norm
  const base = basename(norm.replace(/\/+$/, ''))
  if (!base || base === '.' || base === '..' || WIN_DRIVE_PATH_RE.test(base) || /[\\/]/.test(base)) {
    return 'artifact'
  }
  return base
}

/** 剥离对外文本中的仓库绝对前缀、宿主机主目录及跨平台真实绝对路径/file URI（保留占位写法如 `C:/Users/...` 与 `/tmp/...`）。 */
export function sanitizePublicPathText(raw, repoRoot = null) {
  let out = String(raw ?? '')
  if (repoRoot) {
    const fwd = posixPath(resolve(repoRoot)).replace(/\/+$/, '')
    const bwd = fwd.replace(/\//g, '\\')
    for (const prefix of [`file:///${fwd}/`, `file://${fwd}/`, `${fwd}/`, `${bwd}\\`, `file:///${fwd}`, `file://${fwd}`, fwd, bwd]) {
      if (prefix && out.includes(prefix)) out = out.split(prefix).join('')
    }
  }
  out = stripHomedirLeaks(out)
  out = out.replace(/(?:file:\/\/\/?)?(?<![A-Za-z0-9_])[A-Za-z]:[/\\](?:Users|WINDOWS|Windows|Temp|tmp|ProgramData|AppData)[/\\]([^\s`'")\]<>]+)/gi, (m, tail) => (isPlaceholderPathTail(tail) ? m : formatPublicArtifactPath(m)))
  out = out.replace(/(?:file:\/\/|(?<![A-Za-z0-9_.:/-]))\/(?:Users|home)\/([A-Za-z0-9._-]+)\/([^\s`'")\]<>]+)/g, (m, u) => (isPlaceholderObsSeg(u) ? m : formatPublicArtifactPath(m)))
  out = out.replace(/(?:file:\/\/|(?<![A-Za-z0-9_.:/-]))\/(?:private\/tmp|tmp|var\/folders)\/([^\s`'")\]<>]+)/g, (m, tail) => (isPlaceholderPathTail(tail) ? m : formatPublicArtifactPath(m)))
  return out
}

export function formatArtifactEvidenceLines({ records = [], visual = null } = {}) {
  const lines = []
  const list = Array.isArray(records) ? records : []
  if (list.length > 0) {
    lines.push('', '| 实证附件 | 字节数 | 校验指纹 | 实证观察摘要 | 附件展示 |', '| --- | --- | --- | --- | --- |')
    const defaultObs = visual?.observation
      || (visual?.blockedReason ? `环境阻塞：${visual.blockedReason}` : '已验非空常规文件')
    const beforeImages = []
    const afterImages = []
    for (const rec of list) {
      const publicName = formatPublicArtifactPath(rec)
      const base = basename(publicName)
      const stage = normStage(rec.stage)
      const stageLabel = stage === 'before' ? '改前' : '改后'
      const obsCell = escapeMdCell(sanitizePublicPathText(rec.observation || defaultObs), 80)
      const imgMd = resolveUploadedImageMarkdown(rec, base)
      let displayCell = `仅本地元数据（${stageLabel} · \`${base}\`）`
      if (imgMd) {
        displayCell = `已上传（${stageLabel}，见下方实证大图）`
        if (stage === 'before') beforeImages.push({ base, md: imgMd })
        else afterImages.push({ base, md: imgMd })
      } else if (rec.uploaded?.markdown) {
        displayCell = `${stageLabel} · ${String(rec.uploaded.markdown).replace(/\|/g, '\\|')}`
      } else if (rec.uploaded?.url) {
        displayCell = `${stageLabel} · [${base}](${rec.uploaded.url})`
      }
      lines.push(`| ${stageLabel} · \`${publicName}\` | ${Number(rec.bytes ?? 0)} | \`${String(rec.sha256Prefix ?? '')}\` | ${obsCell} | ${displayCell} |`)
    }
    lines.push('', `- **实证附件合计**：${list.length} 个（元数据登记在仓外 \`evidence.json\`，不改动被跟踪文件）`)

    if (beforeImages.length > 0 && afterImages.length > 0) {
      lines.push('', '| 改前实证 | 改后实证 |', '| --- | --- |')
      const rows = Math.max(beforeImages.length, afterImages.length)
      for (let i = 0; i < rows; i += 1) {
        const left = beforeImages[i] ? beforeImages[i].md.replace(/\|/g, '\\|') : '-'
        const right = afterImages[i] ? afterImages[i].md.replace(/\|/g, '\\|') : '-'
        lines.push(`| ${left} | ${right} |`)
      }
    } else if (afterImages.length > 0 || beforeImages.length > 0) {
      const imgs = afterImages.length > 0 ? afterImages : beforeImages
      const label = afterImages.length > 0 ? '改后实证' : '改前实证'
      lines.push('', `**${label}大图展示**`, '')
      for (const img of imgs) lines.push(img.md)
    }
  }
  if (visual?.required) {
    if (lines.length > 0 && lines[lines.length - 1] !== '' && !lines[lines.length - 1].startsWith('- ')) {
      lines.push('')
    }
    const touch = `涉及界面资源 ${visual.uiFiles.slice(0, 5).join(', ')}${visual.uiFiles.length > 5 ? ' 等' : ''}`
    const byArtifacts = visual.satisfiedBy === 'artifacts' && list.length > 0
    if (byArtifacts) lines.push(`- **视觉与交互核验**：${touch}；已附真实非空实证附件`)
    else if (visual.satisfiedBy === 'observation') lines.push(`- **视觉与交互核验**：${visual.observation}`)
    else if (visual.satisfiedBy === 'blocked') {
      lines.push(`- **视觉与交互核验**：环境阻塞待人工或带界面节点核验——${visual.blockedReason}`)
    } else if (visual.claimedNoProof) {
      lines.push(`- **视觉与交互核验**：${touch}；账本声明已核验，但实证里查不到附件或观察原文，需人工复核`)
    } else lines.push(`- **视觉与交互核验**：${touch}；尚未提供实证附件或观察记录`)
  }
  return lines
}

/** 附件清单的一行摘要，用于终端输出与回执里的短段。 */
export function summarizeArtifactRecords(records = []) {
  const list = Array.isArray(records) ? records : []
  if (list.length === 0) return 'none'
  return list.map((rec) => `${basename(String(rec.relPath ?? ''))}(${Number(rec.bytes ?? 0)}B)`).join(', ')
}
