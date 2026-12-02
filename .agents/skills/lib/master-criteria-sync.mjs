/**
 * master-criteria-sync.mjs —— 主文档优先级、planBootstrap 自动挂载过滤、
 * 1:N 总控验收进度聚合与 PR/Issue 同源验收进度表渲染单源。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），独立于 `doc-slice-graph.mjs`
 * 以守住单文件 <= 800 行边界。
 */

import { existsSync, readdirSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'

import { renderLosslessCriteriaTable } from './collab-render.mjs'
import { extractCriteria } from './criteria-lock.mjs'
import { parseDocFrontmatter } from './doc-frontmatter.mjs'
import { buildSliceGraph, extractClaimedCriteria } from './doc-slice-graph.mjs'
import { posixPath, readTextSafe } from './git.mjs'
import { TERMINAL_DOC_STATUSES } from './ledger.mjs'
import { scanLines } from './markdown-scan.mjs'

const PLAN_DOC_PATH_RE = /^docs\/(?:prd|specs|todo)\/.*\.md$/

/** 返回主规划文档解析顺序：`planBootstrap === true` 固定以 `prd` 唯一优先，常规切片维持 `spec -> todo -> prd`。 */
export function resolvePrimaryPlanDocOrder(ledger = null) {
  return ledger?.planBootstrap === true
    ? ['prd', 'spec', 'todo']
    : ['spec', 'todo', 'prd']
}

/** 返回规划文档目录扫描顺序，与 `resolvePrimaryPlanDocOrder` 同源。 */
export function resolvePlanBootstrapDirOrder(ledger = null) {
  return resolvePrimaryPlanDocOrder(ledger).map((kind) => (
    kind === 'spec' ? 'docs/specs' : (kind === 'todo' ? 'docs/todo' : 'docs/prd')
  ))
}

/** 按 `resolvePrimaryPlanDocOrder(ledger)` 输出去重后的账本规划文档候选路径列表。 */
export function resolvePrimaryPlanDocCandidates(ledger = null, { includePrivate = false } = {}) {
  const byKind = {
    prd: includePrivate
      ? [ledger?.privatePrdFile, ledger?.prdFile, ledger?.archivedPrdFile]
      : [ledger?.prdFile, ledger?.archivedPrdFile],
    spec: includePrivate
      ? [ledger?.privateSpecFile, ledger?.specFile, ledger?.archivedSpecFile]
      : [ledger?.specFile, ledger?.archivedSpecFile],
    todo: includePrivate
      ? [ledger?.privateTodoFile, ledger?.todoFile, ledger?.archivedTodoFile]
      : [ledger?.todoFile, ledger?.archivedTodoFile],
  }
  const out = []
  const seen = new Set()
  for (const kind of resolvePrimaryPlanDocOrder(ledger)) {
    for (const raw of byKind[kind] ?? []) {
      const clean = posixPath(String(raw ?? '').trim()).replace(/^\.\//, '')
      if (clean && !seen.has(clean)) {
        seen.add(clean)
        out.push(clean)
      }
    }
  }
  return out
}

/**
 * 过滤自动挂载的规划文档列表：
 * 在 `isBootstrap === true` 且未显式传 `--spec`/`--todo` 时，阻断自动挂载 `docs/specs/` 与 `docs/todo/`
 * （仅允许自动挂载 `docs/prd/`），根治 1:N 规划引导 PR 误挂子切片 SPEC/Todo（PR #215）。
 */
export function filterBootstrapAutoAttachDocs(docs = [], {
  isBootstrap = false,
  hasPrd = false,
  explicitPrd = null,
  explicitSpec = null,
  explicitTodo = null,
} = {}) {
  const normalized = []
  const seen = new Set()
  for (const raw of Array.isArray(docs) ? docs : []) {
    const p = posixPath(String(raw ?? '').trim()).replace(/^\.\//, '')
    if (p && PLAN_DOC_PATH_RE.test(p) && !seen.has(p)) {
      seen.add(p)
      normalized.push(p)
    }
  }
  const effectiveHasPrd = Boolean(hasPrd || explicitPrd || normalized.some((p) => p.startsWith('docs/prd/')))
  const allowSpec = !isBootstrap || !effectiveHasPrd || Boolean(explicitSpec)
  const allowTodo = !isBootstrap || !effectiveHasPrd || Boolean(explicitTodo)
  return normalized.filter((p) => {
    if (p.startsWith('docs/specs/') && !allowSpec) return false
    if (p.startsWith('docs/todo/') && !allowTodo) return false
    return true
  })
}

/** 供 `flow-inspect.mjs` 两处自动挂载位共用的受控文档解析入口（统一经 `filterBootstrapAutoAttachDocs` 拦截）。 */
export function resolveBootstrapStartDocs({
  root,
  slug,
  taskId,
  linkedIssues = [],
  extraDocs = [],
  current = {},
  explicit = {},
  isBootstrap = false,
  findStrict = null,
} = {}) {
  const strictCandidates = []
  if (typeof findStrict === 'function' && root) {
    strictCandidates.push(
      findStrict(root, 'docs/prd', slug, taskId, linkedIssues),
      findStrict(root, 'docs/specs', slug, taskId, linkedIssues),
      findStrict(root, 'docs/todo', slug, taskId, linkedIssues),
    )
  }
  const filtered = filterBootstrapAutoAttachDocs(
    [...strictCandidates.filter(Boolean), ...(Array.isArray(extraDocs) ? extraDocs : [])],
    {
      isBootstrap,
      hasPrd: Boolean(explicit.prd || current.prdFile),
      explicitPrd: explicit.prd,
      explicitSpec: explicit.spec,
      explicitTodo: explicit.todo,
    },
  )
  return {
    prdFile: explicit.prd ?? current.prdFile ?? filtered.find((f) => f.startsWith('docs/prd/')) ?? null,
    specFile: explicit.spec ?? current.specFile ?? filtered.find((f) => f.startsWith('docs/specs/')) ?? null,
    todoFile: explicit.todo ?? current.todoFile ?? filtered.find((f) => f.startsWith('docs/todo/')) ?? null,
  }
}

function sameMasterPath(a, b) {
  if (!a || !b) return false
  const na = posixPath(a)
  const nb = posixPath(b)
  return na === nb || basename(na) === basename(nb)
}

/**
 * 汇总 1:N 总控 PRD 的验收标准完成态：
 * - 默认 `includeSelf = false`（非终态 `plan-backfill`/`approve`/`critique-*`）：仅聚合已归档/已实现兄弟切片，
 *   绝不把当前尚未完成的 `isSelf` 切片 `C*` 误判为已完成（根治 Issue #219）。
 * - 终态合并收尾（`flow-merge.mjs`）显式传 `includeSelf: true`：把当前正在合并的切片并入终态完成集。
 */
export function collectMasterIssueCriteriaState({
  mainRoot,
  implRoot = null,
  masterPrdRel,
  ledger = {},
  taskId = null,
  includeSelf = false,
} = {}) {
  if (!masterPrdRel) return []
  const masterNorm = posixPath(masterPrdRel)
  const implMasterAbs = implRoot ? resolve(implRoot, masterPrdRel) : null
  const mainMasterAbs = mainRoot ? resolve(mainRoot, masterPrdRel) : null
  const masterRaw = (implMasterAbs && existsSync(implMasterAbs) ? readTextSafe(implMasterAbs) : null)
    ?? (mainMasterAbs && existsSync(mainMasterAbs) ? readTextSafe(mainMasterAbs) : null)
    ?? ''
  const masterCriteria = extractCriteria(masterRaw)
  if (masterCriteria.length === 0) return []

  const graph = mainRoot ? buildSliceGraph(mainRoot) : { slices: [] }
  let implGraph = null
  const implSliceState = new Map()
  if (implRoot && existsSync(implRoot)) {
    try {
      implGraph = buildSliceGraph(implRoot)
      for (const s of implGraph.slices ?? []) {
        if (s.kind === 'spec' && s.key) implSliceState.set(s.key, s)
      }
    } catch { /* ignore unreadable implRoot slice graph */ }
  }

  const ledgerSpecNorm = ledger?.specFile
    ? posixPath(ledger.specFile)
    : (ledger?.archivedSpecFile ? posixPath(ledger.archivedSpecFile) : null)
  const ledgerTodoNorm = ledger?.todoFile
    ? posixPath(ledger.todoFile)
    : (ledger?.archivedTodoFile ? posixPath(ledger.archivedTodoFile) : null)
  const mainSliceMap = new Map(
    (graph.slices ?? []).map((s) => [`${s.kind}:${s.key || posixPath(s.rel)}`, s]),
  )
  const completedIds = new Set()
  const seenKeys = new Set()
  const allSlices = [...(graph.slices ?? []), ...(implGraph?.slices ?? [])]

  for (const sib of allSlices) {
    if (!sib.masterRel || !sameMasterPath(sib.masterRel, masterNorm)) continue
    const dedupKey = `${sib.kind}:${sib.key || posixPath(sib.rel)}`
    if (seenKeys.has(dedupKey)) continue
    seenKeys.add(dedupKey)

    const implOverlay = (sib.kind === 'spec' && sib.key) ? implSliceState.get(sib.key) : null
    const isSelf = Boolean(
      (taskId && (sib.key === taskId || implOverlay?.key === taskId))
      || (ledgerSpecNorm && (posixPath(sib.rel) === ledgerSpecNorm || basename(posixPath(sib.rel)) === basename(ledgerSpecNorm)))
      || (ledgerTodoNorm && (posixPath(sib.rel) === ledgerTodoNorm || basename(posixPath(sib.rel)) === basename(ledgerTodoNorm))),
    )
    const mainSib = mainSliceMap.get(dedupKey) ?? null
    if (isSelf && includeSelf !== true && !mainSib) continue
    const effective = (isSelf && includeSelf !== true) ? mainSib : (implOverlay ?? sib)
    const st = String(effective?.status ?? (isSelf && includeSelf !== true ? mainSib?.status : sib.status) ?? '').toLowerCase()
    const isActuallyTerminal = (isSelf && includeSelf !== true)
      ? Boolean(mainSib.done || mainSib.archived || TERMINAL_DOC_STATUSES.has(st))
      : Boolean(sib.done || sib.archived || implOverlay?.done || implOverlay?.archived || TERMINAL_DOC_STATUSES.has(st))
    const isTerminal = isActuallyTerminal || (includeSelf === true && isSelf)
    if (!isTerminal) continue

    const text = effective?.text ?? sib.text ?? ''
    if (sib.kind === 'spec') {
      for (const cid of extractClaimedCriteria(text)) {
        completedIds.add(String(cid).toUpperCase())
      }
    } else if (sib.kind === 'todo') {
      for (const item of extractCriteria(text)) {
        if (item.checked || (includeSelf === true && isSelf)) {
          completedIds.add(String(item.id).toUpperCase())
        }
      }
    }
  }

  if (includeSelf === true) {
    for (const rel of [ledger?.archivedSpecFile, ledger?.specFile, ledger?.archivedTodoFile, ledger?.todoFile].filter(Boolean)) {
      const abs = (implRoot && existsSync(resolve(implRoot, rel)))
        ? resolve(implRoot, rel)
        : (mainRoot ? resolve(mainRoot, rel) : null)
      const raw = abs && existsSync(abs) ? readTextSafe(abs) : null
      if (!raw) continue
      for (const cid of extractClaimedCriteria(raw)) completedIds.add(String(cid).toUpperCase())
    }
  }

  return masterCriteria.map((c) => {
    const id = String(c.id).toUpperCase()
    return { ...c, id, checked: Boolean(c.checked || completedIds.has(id)) }
  })
}

/** 单源渲染验收清单进度表（供 PR 变更摘要与 Issue `pf:plan-summary` 共用，委托 `collab-render.mjs` 零截断无损渲染）。 */
export function renderCriteriaProgressTable(critList = [], opts = {}) {
  return renderLosslessCriteriaTable({
    criteria: critList,
    mode: 'progress',
    ...(opts && typeof opts === 'object' ? opts : {}),
  })
}

function listMdRecursive(dirAbs, rootAbs) {
  const out = []
  if (!existsSync(dirAbs)) return out
  for (const entry of readdirSync(dirAbs, { withFileTypes: true })) {
    const full = join(dirAbs, entry.name)
    if (entry.isDirectory()) out.push(...listMdRecursive(full, rootAbs))
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push({ rel: posixPath(relative(rootAbs, full)), abs: full })
  }
  return out
}

function resolveRelDocTarget(repoRoot, fromAbs, rawTarget) {
  if (!rawTarget || typeof rawTarget !== 'string') return null
  const s = rawTarget.trim()
  if (!s || /^(?:无|none|null)$/i.test(s)) return null
  return posixPath(relative(repoRoot, resolve(dirname(fromAbs), s)))
}

function collectSpecEntries(repoRoot, subParts) {
  return listMdRecursive(join(repoRoot, ...subParts), repoRoot).map((item) => {
    const text = readTextSafe(item.abs) ?? ''
    const fm = parseDocFrontmatter(text)
    const status = String(fm.data?.status ?? '').toLowerCase()
    return { ...item, text, fm, status }
  })
}

/** 收集与总控 PRD 绑定的全部生效 SPEC 与已归档实施 SPEC 正文（剔除 superseded/dropped）。 */
export function collectMasterPrdSpecTexts(repoRoot, prdRel, prdData = null) {
  const normPrdRel = posixPath(prdRel)
  const prdAbs = join(repoRoot, normPrdRel)
  const prdLinkedSpec = resolveRelDocTarget(repoRoot, prdAbs, prdData?.related_spec)
  const ignoredStatuses = new Set(['superseded', 'dropped'])
  const texts = []
  for (const [subParts, allowUnlinked] of [[['docs', 'specs'], true], [['docs', 'archive', 'specs'], false]]) {
    for (const item of collectSpecEntries(repoRoot, subParts)) {
      if (ignoredStatuses.has(item.status)) continue
      const specPrd = resolveRelDocTarget(repoRoot, item.abs, item.fm.data?.related_prd)
      if ((allowUnlinked && !specPrd) || specPrd === normPrdRel || (prdLinkedSpec && prdLinkedSpec === item.rel)) {
        texts.push(item.text)
      }
    }
  }
  return texts
}

/** 1:N 总控 PRD 四态确定性闭环评估。 */
export function evaluateMasterPrdClosureState(repoRoot, prdRel, { currentSpecRel = null, currentTodoRel = null, includeMasterPrd = false } = {}) {
  const empty = {
    applies: false, state: 'not-found', prdRel: prdRel ?? null, isMasterPrd: false,
    archivePrd: false, shouldHold: false, blocked: false,
    otherActiveSlices: [], uncoveredCriteria: [], uncheckedCriteria: [],
  }
  if (!prdRel) return empty
  const normPrdRel = posixPath(prdRel).replace(/^\.\//, '')
  const prdAbs = join(repoRoot, normPrdRel)
  if (normPrdRel.startsWith('docs/archive/prd/') && existsSync(prdAbs)) {
    return { ...empty, applies: true, state: 'already-archived', prdRel: normPrdRel, archivedPrdRel: normPrdRel, isMasterPrd: true, alreadyArchived: true }
  }
  if (!existsSync(prdAbs)) {
    const archivedCandidate = `docs/archive/prd/${basename(normPrdRel)}`
    if (existsSync(join(repoRoot, archivedCandidate))) {
      return { ...empty, applies: true, state: 'already-archived', prdRel: normPrdRel, archivedPrdRel: archivedCandidate, isMasterPrd: true, alreadyArchived: true }
    }
    return { ...empty, prdRel: normPrdRel }
  }

  const normCurSpec = currentSpecRel ? posixPath(currentSpecRel).replace(/^\.\//, '') : null
  const normCurTodo = currentTodoRel ? posixPath(currentTodoRel).replace(/^\.\//, '') : null
  const prdRaw = readTextSafe(prdAbs) ?? ''
  const fm = parseDocFrontmatter(prdRaw)
  const archivePolicy = String(fm.data?.archive_policy ?? '').trim().toLowerCase()
  const prdLinkedSpec = resolveRelDocTarget(repoRoot, prdAbs, fm.data?.related_spec)

  const otherActiveSlices = []
  for (const item of collectSpecEntries(repoRoot, ['docs', 'specs'])) {
    if ((normCurSpec && item.rel === normCurSpec) || item.status === 'superseded' || item.status === 'dropped') continue
    const linkedPrd = resolveRelDocTarget(repoRoot, item.abs, item.fm.data?.related_prd)
    if (linkedPrd === normPrdRel || (prdLinkedSpec && prdLinkedSpec === item.rel)) otherActiveSlices.push(item.rel)
  }
  for (const item of collectSpecEntries(repoRoot, ['docs', 'todo'])) {
    if ((normCurTodo && item.rel === normCurTodo) || ['done', 'archived', 'dropped'].includes(item.status)) continue
    const linkedSpec = resolveRelDocTarget(repoRoot, item.abs, item.fm.data?.related_spec)
    if (normCurSpec && linkedSpec === normCurSpec) continue
    if (resolveRelDocTarget(repoRoot, item.abs, item.fm.data?.related_prd) === normPrdRel) otherActiveSlices.push(item.rel)
  }
  const archivedSiblings = collectSpecEntries(repoRoot, ['docs', 'archive', 'specs']).filter((item) => {
    if (normCurSpec && item.rel === normCurSpec) return false
    const linkedPrd = resolveRelDocTarget(repoRoot, item.abs, item.fm.data?.related_prd)
    return linkedPrd === normPrdRel || Boolean(prdLinkedSpec && prdLinkedSpec === item.rel)
  }).length

  const prdCriteria = []
  for (const info of scanLines(prdRaw.replace(/\r\n/g, '\n'))) {
    if (info.inFence) continue
    const m = /^- \[([ xX])\]\s+(C\d+)\b([^\n]*)/.exec(info.line)
    if (m) prdCriteria.push({ id: m[2], checked: m[1].toLowerCase() === 'x', text: info.line.trim() })
  }
  const prdIds = [...new Set(prdCriteria.map((c) => c.id))]
  const uncheckedCriteria = prdCriteria.filter((c) => !c.checked).map((c) => c.text)
  const specTexts = collectMasterPrdSpecTexts(repoRoot, normPrdRel, fm.data)
  const uncoveredCriteria = prdIds.filter((id) => !specTexts.some((txt) => new RegExp(`\\b${id}(?![0-9])`).test(txt)))
  const isMasterPrd = fm.data?.multi_spec === true || archivePolicy === 'manual' || otherActiveSlices.length > 0
    || archivedSiblings > 0 || ((fm.data?.related_spec == null) && prdIds.length > 0)

  const base = { applies: true, prdRel: normPrdRel, isMasterPrd, archivePolicy: archivePolicy || null, otherActiveSlices, uncoveredCriteria, uncheckedCriteria }
  if (!includeMasterPrd && (archivePolicy === 'manual' || otherActiveSlices.length > 0)) {
    return { ...base, state: 'hold-manual-or-active', archivePrd: false, shouldHold: true, blocked: false }
  }
  if (!includeMasterPrd && uncoveredCriteria.length > 0) {
    return { ...base, state: 'hold-staged', archivePrd: false, shouldHold: true, blocked: false }
  }
  if (uncheckedCriteria.length > 0) {
    return { ...base, state: 'blocked-unclosed', code: 'BLOCKED_LAST_SLICE_MASTER_PRD_UNCLOSED', archivePrd: false, shouldHold: false, blocked: true }
  }
  return { ...base, state: 'ready-auto-close', archivePrd: true, shouldHold: false, blocked: false }
}
