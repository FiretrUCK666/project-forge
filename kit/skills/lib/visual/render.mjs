/**
 * visual/render.mjs —— 完整双语 Spatial Studio 单文件离线 HTML 渲染器。
 *
 * 组装 Direction B 变更蓝图、父子/兄弟切片栏、10 镜头 + Churn 热点空间画布、
 * 6 段 Inspector、沙盒原型对比与双语交互脚本；强制执行零宿主绝对路径、零 XSS、
 * 安全 URI 白名单、`iframe[sandbox="allow-scripts"]` 与分层体积预算（`< 180 KB` / `< 320 KB`）。
 */

import { sha256Text, stripHomedirLeaks } from '../git-core.mjs'
import {
  clipAtSemanticBoundary,
  computeVisualLayouts,
  escapeHtml,
  escapeJsonForScript,
  escapeXml,
  sanitizeVisualHref,
  sanitizeVisualImgSrc,
  toSafeRelPath,
} from './layout.mjs'
import { buildClientCanvasScript } from './render-client-canvas.mjs'
import { buildClientStudioScript } from './render-client-studio.mjs'
import { buildStudioStylesCss, getStudioI18n } from './render-styles.mjs'
import {
  buildCompactViewModelPayload,
  buildSharedSvgDefsHtml,
  computeNodeCouplingMap,
  renderArchitectureSvg,
} from './render-svg.mjs'

export const MAX_PROTOTYPE_SRCDOC_BYTES = 512 * 1024
export const VISUAL_HTML_BUDGET_BRIEF_BYTES = 180 * 1024
export const VISUAL_HTML_BUDGET_FULL_STUDIO_BYTES = 320 * 1024

const IMPACTED_FOLD_LIMIT = 6
const COPY_ICO_SVG = '<svg class="pf-ico" viewBox="0 0 16 16"><rect x="5" y="5" width="8" height="8" rx="1"/><path d="M3 11V3h8"/></svg>'
const THEME_ICO_SVG = '<svg class="pf-ico" viewBox="0 0 16 16"><circle cx="8" cy="8" r="3.2"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1"/></svg>'

const fmt = (tpl, ...args) => String(tpl || '').replace(/\{(\d+)\}/g, (_, k) => String(args[Number(k)] ?? ''))

function compactClientJs(src) {
  return String(src || '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('//'))
    .join('\n')
}

function stripHomedirDeep(val, seen = new WeakSet()) {
  if (typeof val === 'string') return stripHomedirLeaks(val)
  if (!val || typeof val !== 'object') return val
  if (seen.has(val)) return null
  seen.add(val)
  try {
    if (Array.isArray(val)) return val.map((item) => stripHomedirDeep(item, seen))
    const out = {}
    for (const [k, v] of Object.entries(val)) out[stripHomedirLeaks(k)] = stripHomedirDeep(v, seen)
    return out
  } finally {
    seen.delete(val)
  }
}

function renderFoldableList(items, t, foldLimit = 3) {
  const list = Array.isArray(items) ? items : []
  if (list.length <= foldLimit) return `<ul class="pf-brief-list">${list.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`
  const head = list.slice(0, foldLimit)
  const rest = list.slice(foldLimit)
  return `<ul class="pf-brief-list">${head.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`
    + `<details class="pf-more-fold"><summary>${escapeHtml(fmt(t.bpExpandMore, rest.length))}</summary><ul class="pf-brief-list">${rest.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul></details>`
}

function renderFileChipHtml(filePath, fileDiffTruth = {}, t) {
  const rel = toSafeRelPath(filePath)
  const truthState = fileDiffTruth[rel] || ''
  const pill = truthState && t.diffLabels[truthState]
    ? `<span class="pf-pill pf-pill-${escapeXml(truthState)} pf-mini-pill">${escapeHtml(t.diffLabels[truthState])}</span>`
    : ''
  return `<button type="button" class="pf-file-chip" data-copy-path="${escapeXml(rel)}" title="${escapeXml(rel)}">${pill}<span class="pf-file-chip-txt">${escapeHtml(rel)}</span><span class="pp-copy-st">${COPY_ICO_SVG}</span></button>`
}

function renderDecisionCardHtml(dec, idx, t) {
  const isObj = dec && typeof dec === 'object'
  const tag = isObj && dec.id ? dec.id : `D${idx + 1}`
  const heading = isObj && dec.title ? dec.title : t.bpDecisionTag
  const fullText = isObj ? [dec.conclusion, dec.rationale].filter(Boolean).join(' — ') : String(dec || '')
  const clipped = clipAtSemanticBoundary(fullText, 148)
  const bodyHtml = clipped.truncated
    ? `<p class="pf-dec-body">${escapeHtml(clipped.preview)}</p><details class="pf-more-fold pf-dec-fold"><summary>${escapeHtml(t.bpExpandFull)}</summary><p class="pf-dec-body pf-dec-full">${escapeHtml(fullText)}</p></details>`
    : `<p class="pf-dec-body">${escapeHtml(fullText)}</p>`
  return `<div class="pf-dec-item"><div class="pf-dec-head"><span class="pf-dec-tag">${escapeHtml(tag)}</span><span>${escapeHtml(heading)}</span></div>${bodyHtml}</div>`
}

function renderWaveNavigationHtml(childLinks = [], childSlices = [], t) {
  const list = Array.isArray(childLinks) && childLinks.length > 0
    ? childLinks
    : (Array.isArray(childSlices) ? childSlices.map((s) => ({ ...s, href: `./${encodeURIComponent(s.key)}.html` })) : [])
  if (list.length === 0) return ''
  const sliceByKey = new Map((Array.isArray(childSlices) ? childSlices : []).map((s) => [s.key, s]))
  const doneCount = list.filter((lnk) => lnk.done || sliceByKey.get(lnk.key)?.done || ['done', 'implemented', 'merged'].includes(String(lnk.status || '').toLowerCase())).length
  const statusCls = { done: 'pf-pill-added', implemented: 'pf-pill-added', merged: 'pf-pill-added', approved: 'pf-pill-added', in_review: 'pf-pill-impacted', implementing: 'pf-pill-modified', active: 'pf-pill-modified' }
  const cards = list.map((lnk) => {
    const meta = sliceByKey.get(lnk.key) || {}
    const stKey = String(lnk.status || meta.status || 'draft').toLowerCase()
    const stLbl = t.sliceStatus[stKey] || stKey
    const waveNum = Number(lnk.wave || meta.wave) || 1
    const deps = Array.isArray(lnk.dependsOn) ? lnk.dependsOn : (Array.isArray(meta.dependsOn) ? meta.dependsOn : [])
    const depText = deps.length > 0 ? fmt(t.bpWaveDeps, deps.join(', ')) : t.bpWaveParallel
    const safeHref = sanitizeVisualHref(lnk.href) || '#'
    const titleText = lnk.title && lnk.title !== lnk.key ? lnk.title : lnk.key
    return `<a class="pf-wave-card" href="${escapeHtml(safeHref)}" title="${escapeHtml(titleText)}">`
      + `<div class="pf-wave-top"><span class="pf-wave-badge">W${waveNum}</span><span class="mono-id pf-wave-key">${escapeHtml(lnk.key)}</span><span class="pf-pill ${statusCls[stKey] || ''}">${escapeHtml(stLbl)}</span></div>`
      + `<div class="pf-wave-title">${escapeHtml(titleText)}</div>`
      + `<div class="pf-wave-foot"><span class="pf-wave-meta">${escapeHtml(depText)}</span><span class="pf-wave-arr" aria-hidden="true">-&gt;</span></div></a>`
  }).join('')
  return `<section class="pf-wave-panel" data-walk-sec="waves" aria-label="${escapeXml(t.bpWavesTitle)}"><div class="pf-wave-head"><h2 class="pf-sec-h2">${escapeHtml(t.bpWavesTitle)}</h2><span class="mono-id">${escapeHtml(fmt(t.bpWavesProgress, doneCount, list.length))}</span></div><div class="pf-wave-grid">${cards}</div></section>`
}

function renderSliceCardHtml(node, idx, fileDiffTruth, t, { group = 'direct', extraFold = false, badgePrefix = 'S' } = {}) {
  const st = node.diffState || 'modified'
  const label = t.diffLabels[st] || st
  const d = node.changeDetail || {}
  const domainLabel = node.domainTitle || node.domain || 'core'
  const scopeFiles = Array.isArray(d.scopeFiles) && d.scopeFiles.length > 0 ? d.scopeFiles : (node.modules || [])
  const criteriaRefs = Array.isArray(d.criteriaRefs) ? d.criteriaRefs : []
  const bodyParts = []

  if (d.before && d.after) {
    bodyParts.push(`<div class="pf-diff-pair"><div class="pf-before"><span class="pf-tag-before">${escapeHtml(t.bpBefore)}</span><span>${escapeHtml(d.before)}</span></div><div class="pf-after"><span class="pf-tag-after">${escapeHtml(t.bpAfter)}</span><span>${escapeHtml(d.after)}</span></div></div>`)
  } else if (d.reason) {
    const rep = d.replacementId ? ` · ${escapeHtml(t.bpReplace)}<button type="button" class="pf-btn-ghost pf-btn-sm" data-jump-node="${escapeXml(d.replacementId)}">${escapeHtml(d.replacementId)}</button>` : ''
    bodyParts.push(`<p class="pf-chg-note">${escapeHtml(d.reason)}${rep}</p>`)
  } else if (Array.isArray(d.noteItems) && d.noteItems.length > 0) {
    const head = d.noteItems.slice(0, 3)
    const rest = d.noteItems.slice(3)
    const mkLi = (txt) => `<li class="pf-note-item"><span class="pf-note-desc">${escapeHtml(txt)}</span></li>`
    bodyParts.push(`<ul class="pf-note-list">${head.map(mkLi).join('')}</ul>${rest.length > 0 ? `<details class="pf-more-fold"><summary>${escapeHtml(fmt(t.bpExpandMore, rest.length))}</summary><ul class="pf-note-list">${rest.map(mkLi).join('')}</ul></details>` : ''}`)
  } else if (d.note) {
    bodyParts.push(`<p class="pf-chg-note">${escapeHtml(d.note)}</p>`)
  }
  if (st === 'impacted' && Array.isArray(node.impactPath) && node.impactPath.length > 1) {
    bodyParts.push(`<ul class="pf-note-list pf-impact-list"><li class="pf-note-item"><span class="pf-note-desc">${escapeHtml(t.bpImpactPrefix)}H${node.impactHop || 1}: ${escapeHtml(node.impactPath.join(' -> '))}</span></li></ul>`)
  }
  if (bodyParts.length === 0 && node.description) bodyParts.push(`<p class="pf-chg-note">${escapeHtml(node.description)}</p>`)
  if (scopeFiles.length > 0 || criteriaRefs.length > 0) {
    const critTags = criteriaRefs.map((cid) => `<span class="pf-tag-crit">${escapeHtml(cid)}</span>`).join('')
    const headFiles = scopeFiles.slice(0, 4).map((f) => renderFileChipHtml(f, fileDiffTruth, t)).join('')
    const restFiles = scopeFiles.slice(4)
    const restHtml = restFiles.length > 0
      ? `<details class="pf-more-fold"><summary>${escapeHtml(fmt(t.bpExpandMore, restFiles.length))}</summary><div class="pf-slice-tags">${restFiles.map((f) => renderFileChipHtml(f, fileDiffTruth, t)).join('')}</div></details>`
      : ''
    bodyParts.push(`<div class="pf-slice-tags">${critTags}${headFiles}</div>${restHtml}`)
  }

  const primaryFile = toSafeRelPath(scopeFiles[0] || node.entrypoints?.[0] || '')
  const countLbl = scopeFiles.length > 0 ? fmt(t.bpHitFiles, scopeFiles.length) : t.bpVirtualNode
  return `<article class="pf-slice" data-slice-id="${escapeXml(node.id)}" data-slice-domain="${escapeXml(node.domain || '')}" data-diff-state="${escapeXml(st)}" data-slice-group="${escapeXml(group)}"${extraFold ? ' data-impacted-extra="1" hidden' : ''}>`
    + `<div class="pf-slice-top"><div><div class="pf-slice-kicker"><span>${badgePrefix}${idx + 1} · ${escapeHtml(domainLabel)}</span><span class="pf-pill pf-pill-${escapeXml(st)}">${escapeHtml(label)}</span></div><h4 class="${st === 'removed' ? 'pf-slice-title is-removed' : 'pf-slice-title'}">${escapeHtml(node.title || node.id)}</h4></div>`
    + `<button type="button" class="pf-btn-ghost pf-btn-sm" data-jump-node="${escapeXml(node.id)}">${escapeHtml(t.bpJumpCanvas)}</button></div>${bodyParts.join('')}`
    + `<div class="pf-slice-foot"><span class="mono-id">${escapeHtml(node.id)}</span><span class="mono-id pf-foot-path">${escapeHtml(countLbl)}${primaryFile ? ` · ${escapeHtml(primaryFile)}` : ''}</span></div></article>`
}

/** 渲染 Direction B 完整双语 `变更蓝图`（Hero + 内审徽章 + 4 统计卡 + 1:N 波次 + D1..Dn + H0->H1->H2 链 + 分域工作区 + 验收清单）。 */
export function renderBlueprintLandingHtml(viewModel, archLayout, { activeLensCount = 1, t } = {}) {
  const bp = viewModel?.views?.blueprint || {}
  const counts = viewModel?.overlayCounts || { added: 0, modified: 0, removed: 0, impacted: 0 }
  const fileDiffTruth = bp.fileDiffTruth || {}
  const archNodes = archLayout?.nodes || []
  const nodeById = new Map(archNodes.map((n) => [n.id, n]))
  const roots = archNodes.filter((n) => n.diffState === 'added' || n.diffState === 'modified' || n.diffState === 'removed')
  const rootIds = new Set(roots.map((r) => r.id))
  const impactedNodes = archNodes.filter((n) => n.diffState === 'impacted' && !rootIds.has(n.id))
  const cardNodes = [...roots, ...impactedNodes]

  const critiqueRounds = Array.isArray(bp.critiqueRounds) ? bp.critiqueRounds : []
  const topCritique = critiqueRounds.length > 0
    ? critiqueRounds.reduce((best, cur) => ((cur.lastRound || cur.rounds || 0) >= (best.lastRound || best.rounds || 0) ? cur : best), critiqueRounds[0])
    : null
  const critiquePillHtml = topCritique
    ? `<span class="pf-pill ${topCritique.lastVerdict === 'passed' ? 'pf-pill-added' : 'pf-pill-modified'}">${escapeHtml(topCritique.lastVerdict === 'passed' ? fmt(t.bpCritiquePassed, topCritique.lastRound || topCritique.rounds || 1) : fmt(t.bpCritiqueOther, topCritique.lastRound || topCritique.rounds || 1, topCritique.lastVerdict || ''))}</span>`
    : ''

  const decisionsSource = Array.isArray(bp.structuredDecisions) && bp.structuredDecisions.length > 0
    ? bp.structuredDecisions
    : (Array.isArray(bp.decisions) ? bp.decisions : [])
  const headline = bp.summary || viewModel?.verdict?.summary || viewModel?.title || ''
  const flowDeltaLine = Array.isArray(bp.flowDeltas) && bp.flowDeltas.length > 0 ? `${t.bpFlowDeltaTitle}: ${bp.flowDeltas.slice(0, 2).join('; ')}` : ''
  const heroHtml = `<section class="pf-hero-strip" data-walk-sec="hero"><div><div class="pf-eyebrow-row"><span class="pf-eyebrow">${escapeHtml(viewModel?.repoName || 'project')} · ${escapeHtml(bp.kind || 'brief')}</span>${critiquePillHtml}</div>`
    + `<h2 class="pf-h1">${escapeHtml(viewModel?.title || t.tabBrief)}</h2>`
    + (headline ? `<p class="pf-subtitle">${escapeHtml(headline)}</p>` : '')
    + (flowDeltaLine ? `<p class="pf-chg-note">${escapeHtml(flowDeltaLine)}</p>` : '')
    + `<div class="pf-hero-actions"><button id="btn-jump-diff-tree" class="pf-btn-primary" type="button">${escapeHtml(t.bpHeroJumpCanvas)}</button>${cardNodes.length > 0 ? `<button id="btn-jump-bp-work" class="pf-btn-sec" type="button" data-jump-bp-work="1">${escapeHtml(t.bpHeroJumpWork)}</button>` : ''}</div></div>`
    + `<div class="pf-stat-grid"><div class="pf-stat"><div class="pf-stat-v">${roots.length}</div><div class="pf-stat-l">${escapeHtml(t.bpStatDirect)}</div></div>`
    + `<div class="pf-stat"><div class="pf-stat-v">${counts.impacted || 0}</div><div class="pf-stat-l">${escapeHtml(t.bpStatImpacted)}</div></div>`
    + `<div class="pf-stat"><div class="pf-stat-v">${decisionsSource.length}</div><div class="pf-stat-l">${escapeHtml(t.bpStatDecisions)}</div></div>`
    + `<div class="pf-stat"><div class="pf-stat-v">${Math.min(10, activeLensCount)} / 10</div><div class="pf-stat-l">${escapeHtml(t.bpStatDiagrams)}</div></div></div></section>`

  const waveNavHtml = renderWaveNavigationHtml(bp.nav?.childBriefLinks, bp.childSlices, t)
  const topDecisions = decisionsSource.slice(0, 3)
  const restDecisions = decisionsSource.slice(3)
  const decisionsHtml = topDecisions.length > 0
    ? `<section class="pf-decision-panel" data-walk-sec="decisions"><div class="pf-wave-head"><h2 class="pf-sec-h2">${escapeHtml(t.bpDecisionsTitle)}</h2><span class="mono-id">${escapeHtml(fmt(t.bpDecisionsTotal, decisionsSource.length))}</span></div>`
      + `<div class="pf-decision-row">${topDecisions.map((d, i) => renderDecisionCardHtml(d, i, t)).join('')}</div>`
      + (restDecisions.length > 0 ? `<details class="pf-more-fold pf-dec-extra"><summary>${escapeHtml(fmt(t.bpExpandMore, restDecisions.length))}</summary><div class="pf-decision-row pf-decision-extra-grid">${restDecisions.map((d, i) => renderDecisionCardHtml(d, i + 3, t)).join('')}</div></details>` : '')
      + '</section>'
    : ''

  const chainSteps = []
  const seenChain = new Set()
  for (const r of roots) { seenChain.add(r.id); chainSteps.push({ node: r, hop: 0, role: t.diffLabels[r.diffState] || r.diffState }) }
  for (const ch of Array.isArray(bp.impactChains) ? bp.impactChains : []) {
    const nd = nodeById.get(ch.targetId)
    if (!nd || seenChain.has(nd.id)) continue
    seenChain.add(nd.id)
    chainSteps.push({ node: nd, hop: ch.hop || 1, role: t.diffLabels.impacted })
  }
  const chainHtml = chainSteps.length > 0
    ? `<section class="pf-chain-panel" data-walk-sec="chain"><div class="pf-chain-top"><h2 class="pf-sec-h2">${escapeHtml(t.bpChainTitle)}</h2><span class="pf-chain-hint">${escapeHtml(t.bpChainHint)}</span></div>`
      + `<div class="pf-chain-strip">${chainSteps.slice(0, 12).map((c, idx) => `<button type="button" class="pf-chain-node" data-jump-node="${escapeXml(c.node.id)}"><span class="pf-chain-head"><span class="pf-chain-hop">H${c.hop}</span><span>${escapeHtml(c.role)}</span></span><strong class="pf-chain-id">${escapeHtml(c.node.id)}</strong><span class="pf-chain-rel">${escapeHtml(c.node.title || c.node.id)}</span></button>${idx < Math.min(12, chainSteps.length) - 1 ? '<span class="pf-chain-arrow" aria-hidden="true">-&gt;</span>' : ''}`).join('')}</div></section>`
    : ''

  const domMap = new Map()
  for (const n of cardNodes) if (n.domain && !domMap.has(n.domain)) domMap.set(n.domain, n.domainTitle || n.domain)
  const domBtns = `<button type="button" class="pf-dom-tab is-active" data-domain-filter="all">${escapeHtml(t.bpAllDomains)}</button>`
    + [...domMap.entries()].map(([id, lbl]) => `<button type="button" class="pf-dom-tab" data-domain-filter="${escapeXml(id)}">${escapeHtml(lbl)}</button>`).join('')
  const stateBtns = [['added', 'var(--da)'], ['modified', 'var(--dm)'], ['removed', 'var(--dr)'], ['impacted', 'var(--di)']]
    .map(([st, col]) => {
      const num = counts[st] || 0
      return `<button type="button" class="pf-seg-btn pf-state-chip${num === 0 ? ' is-zero' : ''}" data-diff-filter="${st}"><span class="pf-dot" style="--dc:${col}"></span><span>${escapeHtml(t.diffLabels[st])}</span><strong>${num}</strong></button>`
    }).join('')

  const initialVisible = roots.length + Math.min(impactedNodes.length, IMPACTED_FOLD_LIMIT)
  const extraImpacted = Math.max(0, impactedNodes.length - IMPACTED_FOLD_LIMIT)
  const directHtml = roots.length > 0
    ? `<section class="pf-bp-group" id="pf-group-direct" data-bp-group="direct"><div class="pf-group-head"><div class="pf-group-title-row"><h3>${escapeHtml(t.bpChangedModules)}</h3><span class="pf-group-count" data-group-count="direct">${roots.length}</span></div><span class="pf-group-hint">${escapeHtml(t.bpDirectHint)}</span></div><div class="pf-slice-grid">${roots.map((n, i) => renderSliceCardHtml(n, i, fileDiffTruth, t, { group: 'direct', badgePrefix: 'S' })).join('')}</div></section>`
    : ''
  const impactedHtml = impactedNodes.length > 0
    ? `<section class="pf-bp-group" id="pf-group-impacted" data-bp-group="impacted"><div class="pf-group-head"><div class="pf-group-title-row"><h3>${escapeHtml(t.bpImpactedTitle)}</h3><span class="pf-group-count" data-group-count="impacted">${impactedNodes.length}</span></div><span class="pf-group-hint">${escapeHtml(t.bpImpactedHint)}</span></div><div class="pf-slice-grid">${impactedNodes.map((n, i) => renderSliceCardHtml(n, i, fileDiffTruth, t, { group: 'impacted', extraFold: i >= IMPACTED_FOLD_LIMIT, badgePrefix: 'I' })).join('')}</div>${extraImpacted > 0 ? `<div class="pf-fold-bar" id="pf-impacted-fold-bar"><button type="button" class="pf-btn-sec" id="btn-toggle-impacted" data-act="toggle-impacted" data-extra-count="${extraImpacted}">${escapeHtml(fmt(t.bpExpandImpacted, extraImpacted))}</button></div>` : ''}</section>`
    : ''

  const workspaceHtml = cardNodes.length > 0
    ? `<section class="pf-bp-workspace" id="pf-bp-workspace"><div class="pf-bp-toolbar" id="pf-bp-toolbar"><div class="pf-bp-bar-top"><h2 class="pf-sec-h2">${escapeHtml(t.bpWorkspaceTitle)}</h2><div class="pf-bp-search-wrap"><input id="pf-bp-search" class="pf-bp-search" type="search" placeholder="${escapeXml(t.bpSearchPlaceholder)}" /><span id="pf-bp-match-count" class="pf-bp-count">${escapeHtml(fmt(t.bpMatchCount, initialVisible, cardNodes.length))}</span><button type="button" id="pf-bp-reset" class="pf-btn-ghost pf-btn-sm" hidden>${escapeHtml(t.bpResetFilter)}</button></div></div><div class="pf-bp-bar-filters"><div class="pf-bp-filter-row"><span class="pf-filter-lbl">${escapeHtml(t.bpDomainFilter)}</span><div class="pf-dom-tabs">${domBtns}</div></div><div class="pf-bp-filter-row"><span class="pf-filter-lbl">${escapeHtml(t.bpStateFilter)}</span><div class="pf-state-pills">${stateBtns}</div></div></div></div>${directHtml}${impactedHtml}<div id="pf-bp-empty" class="pf-empty-box" hidden><span>${escapeHtml(t.bpEmptyFilter)}</span> <button type="button" id="pf-bp-empty-reset" class="pf-btn-ghost pf-btn-sm">${escapeHtml(t.bpResetFilter)}</button></div></section>`
    : `<div class="pf-empty-box">${escapeHtml(t.bpEmptyWorkspace)}</div>`

  const ledgerSecs = []
  if ((bp.goals?.length || 0) > 0 || (bp.nonGoals?.length || 0) > 0) {
    ledgerSecs.push(`<section class="pf-brief-sec" data-walk-sec="goals"><h3>${escapeHtml(t.bpGoalsTitle)}</h3>${bp.goals?.length ? `<div class="pp-sec-title">${escapeHtml(t.bpGoalsSub)}</div>${renderFoldableList(bp.goals, t)}` : ''}${bp.nonGoals?.length ? `<div class="pp-sec-title">${escapeHtml(t.bpNonGoalsSub)}</div>${renderFoldableList(bp.nonGoals, t)}` : ''}</section>`)
  }
  const openItems = [...(bp.openQuestions || []), ...(bp.pendingDecisions || []).map((p) => `${p.file}:${p.line} ${p.text}`)]
  if (openItems.length > 0) ledgerSecs.push(`<section class="pf-brief-sec" data-walk-sec="open"><h3>${escapeHtml(t.bpOpenTitle)} (${openItems.length})</h3>${renderFoldableList(openItems, t)}</section>`)
  if ((bp.scopeFiles?.length || 0) > 0) {
    ledgerSecs.push(`<section class="pf-brief-sec" data-walk-sec="scope-files"><h3>${escapeHtml(t.bpScopeFilesTitle)}</h3><div class="pf-slice-tags">${bp.scopeFiles.slice(0, 32).map((f) => renderFileChipHtml(f, fileDiffTruth, t)).join('')}</div></section>`)
  }

  const criteriaList = Array.isArray(bp.criteria) ? bp.criteria : []
  const criteriaHtml = criteriaList.length > 0 ? (() => {
    const doneCount = criteriaList.filter((c) => c.checked).length
    const pct = Math.round((doneCount / criteriaList.length) * 100)
    const rows = criteriaList.map((c) => `<li class="pf-crit-row"><span class="pf-tag-crit">${escapeHtml(c.id)}</span><span class="${c.checked ? 'pf-crit-st is-done' : 'pf-crit-st'}">${escapeHtml(c.checked ? t.bpCriteriaDone : t.bpCriteriaTodo)}</span><span class="pf-crit-txt">${escapeHtml(c.text)}</span></li>`).join('')
    return `<section class="pf-brief-sec pf-criteria-sec" data-walk-sec="criteria"><details class="pf-criteria-fold"${criteriaList.length <= 5 ? ' open' : ''}><summary class="pf-criteria-sum"><span>${escapeHtml(t.bpCriteriaTitle)}</span><span class="pf-crit-meta"><span class="pf-crit-bar" aria-hidden="true"><i style="width:${pct}%"></i></span><span class="mono-id">${escapeHtml(fmt(t.bpCriteriaProgress, doneCount, criteriaList.length))}</span></span></summary><ul class="pf-criteria-list">${rows}</ul></details></section>`
  })() : ''

  return `<div class="pf-bp-wrap">${heroHtml}${waveNavHtml}${decisionsHtml}${chainHtml}${workspaceHtml}${ledgerSecs.length > 0 ? `<div class="pf-brief-ledger">${ledgerSecs.join('')}</div>` : ''}${criteriaHtml}</div>`
}

/** 渲染沙盒原型对比区（严禁 `allow-same-origin`、512 KB 上限拦截、安全协议白名单）。 */
export function renderPrototypesSectionHtml(prototypes = [], t) {
  if (!Array.isArray(prototypes) || prototypes.length === 0) return ''
  const selIdx = prototypes.findIndex((p) => p?.selected)
  const activeIdx = selIdx >= 0 ? selIdx : 0
  const switcher = `<div class="pf-filters">${prototypes.map((p, idx) => `<button type="button" class="${idx === activeIdx ? 'pf-seg-btn is-active' : 'pf-seg-btn'}" data-proto-tab="${idx}">${escapeHtml(p?.title || `P${idx + 1}`)}${p?.selected ? `<span class="pf-pill pf-pill-added">${escapeHtml(t.protoSelected)}</span>` : ''}</button>`).join('')}${prototypes.length >= 2 ? `<button type="button" class="pf-seg-btn" data-proto-mode="compare">${escapeHtml(t.protoCompare)}</button>` : ''}</div>`
  const cards = prototypes.map((proto, idx) => {
    const title = escapeHtml(proto?.title || `P${idx + 1}`)
    const kind = String(proto?.kind || (proto?.srcdoc ? 'iframe' : ((proto?.imgSrc || proto?.src) ? 'img' : 'url'))).toLowerCase()
    const badge = proto?.selected ? `<span class="pf-pill pf-pill-added">${escapeHtml(t.protoSelected)}</span>` : ''
    const cap = proto?.caption ? `<p class="pf-proto-cap">${escapeHtml(proto.caption)}</p>` : ''
    let body = ''
    if (kind === 'iframe' && typeof proto?.srcdoc === 'string') {
      const byteLen = Buffer.byteLength(proto.srcdoc, 'utf8')
      body = byteLen > MAX_PROTOTYPE_SRCDOC_BYTES
        ? `<p class="pf-proto-blocked">${escapeHtml(fmt(t.protoTooLarge, byteLen))}</p>`
        : `<iframe class="pf-proto-frame" sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="${escapeHtml(proto.srcdoc)}" title="${title}"></iframe>`
    } else if (kind === 'img') {
      const safeImg = sanitizeVisualImgSrc(proto?.src || proto?.imgSrc || '')
      body = safeImg ? `<img class="pf-proto-img" src="${escapeHtml(safeImg)}" alt="${title}" loading="lazy" />` : `<p class="pf-proto-blocked">${escapeHtml(t.protoBadImg)}</p>`
    } else {
      const safeUrl = sanitizeVisualHref(proto?.url || proto?.href || '')
      body = safeUrl ? `<p><a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(safeUrl)}</a></p>` : `<p class="pf-proto-blocked">${escapeHtml(t.protoBadUrl)}</p>`
    }
    return `<article class="pf-proto-card" data-proto-index="${idx}"${idx === activeIdx ? '' : ' hidden'}><div class="pf-proto-head"><h4>${title}</h4>${badge}</div>${body}${cap}</article>`
  }).join('')
  return `<section id="panel-prototypes" class="pf-panel" data-tab-panel="prototypes" hidden><div class="pf-panel-head"><h2 class="pf-panel-title">${escapeHtml(t.protoTitle)}</h2>${switcher}</div><div id="pf-proto-grid" class="pf-proto-grid">${cards}</div></section>`
}

function renderCanvasDockHtml(hasActiveDiff, t, edgesFocusDefault = false) {
  const ico = (d) => `<svg class="pf-ico" viewBox="0 0 16 16">${d}</svg>`
  const btn = (cls, attrs, body) => `<button type="button" class="pf-btn-icon${cls}" ${attrs}>${body}</button>`
  return '<div class="pf-hud-dock" role="toolbar">'
    + btn(' is-active', 'id="btn-reach-mode" data-act="toggle-reach"', `${ico('<circle cx="8" cy="8" r="2.2"/><circle cx="8" cy="8" r="5.5" stroke-dasharray="2.5 2.5"/>')}<span class="pf-dock-lbl">${escapeHtml(t.dockReach)}</span>`)
    + btn('', 'id="btn-route-mode" data-act="toggle-route"', `${ico('<circle cx="3.5" cy="12.5" r="2"/><circle cx="12.5" cy="3.5" r="2"/><path d="M5.5 12.5h2.5a2 2 0 0 0 2-2V5.5a2 2 0 0 1 2-2"/>')}<span class="pf-dock-lbl">${escapeHtml(t.dockRoute)}</span>`)
    + btn(edgesFocusDefault ? ' is-active' : '', 'id="btn-edge-mode" data-act="toggle-edges"', `${ico('<path d="M2.5 4h11M2.5 8h7M2.5 12h11"/>')}<span class="pf-dock-lbl" id="edge-mode-lbl">${escapeHtml(edgesFocusDefault ? t.dockEdgesFocus : t.dockEdgesStd)}</span>`)
    + btn('', 'id="btn-wheel-mode" data-act="toggle-wheel-mode"', `<span class="pf-dock-lbl" id="wheel-mode-lbl">${escapeHtml(t.dockWheelAuto)}</span>`)
    + btn('', 'id="btn-zoom-selected" data-act="zoom-node" disabled', `${ico('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14M7 5v4M5 7h4"/>')}<span class="pf-dock-lbl">${escapeHtml(t.dockZoomSel)}</span>`)
    + (hasActiveDiff ? btn('', 'id="btn-only-diff" data-act="toggle-only-diff"', `<span class="pf-dock-lbl">${escapeHtml(t.dockOnlyDiff)}</span>`) : '')
    + btn('', 'id="btn-reset-layout" data-act="reset-layout" hidden', `${ico('<path d="M3 8a5 5 0 1 0 1.4-3.5L3 6"/><path d="M3 3v3h3"/>')}<span class="pf-dock-lbl">${escapeHtml(t.dockResetLayout)}</span>`)
    + '<span class="pf-hud-sep"></span>' + btn('', 'data-act="zoom-out"', '-') + '<span class="pf-zoom-val" id="zoom-readout">100%</span>' + btn('', 'data-act="zoom-in"', '+')
    + btn('', 'data-act="zoom-fit"', `${ico('<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>')}<span class="pf-dock-lbl">${escapeHtml(t.dockFit)}</span>`)
    + '<span class="pf-hud-sep"></span>' + btn('', 'data-act="export-svg"', 'SVG') + btn('', 'data-act="export-png"', 'PNG') + '</div>'
}

/** 将 VisualViewModel v2 渲染为完整双语单文件离线 Spatial Studio HTML（零外部依赖、自动剥离宿主目录泄漏）。 */
export function renderVisualViewModelHtml(viewModel) {
  const vm = viewModel && typeof viewModel === 'object' ? viewModel : {}
  const locale = vm.locale === 'en' ? 'en' : 'zh-CN'
  const t = getStudioI18n(locale)
  const isBrief = vm.mode === 'visual-brief'
  const layouts = computeVisualLayouts(vm)
  const arch = layouts.architecture
  const bp = vm.views?.blueprint || {}
  const prototypes = Array.isArray(bp.prototypes) ? bp.prototypes : []
  const showProto = prototypes.length > 0
  const couplingMap = computeNodeCouplingMap(arch.nodes, arch.edges, vm.views?.churnHotspots, vm.views?.dependencyGraph?.cycles)
  const payload = buildCompactViewModelPayload(vm, layouts, { couplingMap })
  const activeLensTabs = payload.activeTabs
  const allTabIds = activeLensTabs.map((x) => x.id)
  const activeDiagramCount = allTabIds.filter((id) => id !== 'churn-hotspots').length
  const hasDiff = Boolean(layouts.hasDiff)
  const hasWaterfall = allTabIds.includes('waterfall')
  const hasChurn = allTabIds.includes('churn-hotspots')
  const hasWalkthrough = isBrief || showProto || allTabIds.length > 0

  const roleSet = new Set((arch.roleLegend || []).map((r) => r.id))
  if (allTabIds.includes('tree') || allTabIds.includes('sequence')) roleSet.add('entry')
  if (allTabIds.includes('erd') || hasWaterfall || hasChurn) roleSet.add('data')
  if (allTabIds.includes('class') || allTabIds.includes('tree')) roleSet.add('core')
  if (allTabIds.includes('lifecycle')) roleSet.add('gate')
  if (allTabIds.includes('timeline') || hasWaterfall || hasChurn) roleSet.add('external')
  roleSet.add('service')
  const defsLegend = [...roleSet].map((id) => (arch.roleLegend || []).find((r) => r.id === id) || { id, icon: id, count: 1 })

  const topTabsList = [
    isBrief ? `<button class="pf-tab is-active" type="button" data-tab-target="brief">${escapeHtml(t.tabBrief)}</button>` : '',
    `<button class="pf-tab${isBrief ? '' : ' is-active'}" type="button" data-tab-target="architecture">${escapeHtml(t.tabCanvas)}</button>`,
    showProto ? `<button class="pf-tab" type="button" data-tab-target="prototypes">${escapeHtml(t.tabProtos)}</button>` : '',
  ].filter(Boolean)

  const safeParentHref = sanitizeVisualHref(bp.nav?.parentBriefHref)
  const siblings = Array.isArray(bp.nav?.siblingBriefLinks) ? bp.nav.siblingBriefLinks : []
  const siblingRailHtml = siblings.length > 0
    ? `<div class="pf-sibling-rail" role="navigation" aria-label="${escapeXml(t.siblingRailAria)}">${siblings.map((sib) => {
        const safeHref = sanitizeVisualHref(sib.href) || '#'
        const lbl = `W${Number(sib.wave) || 1} · ${sib.key}`
        return `<a class="pf-sib-item" href="${escapeHtml(safeHref)}" data-sib-key="${escapeXml(sib.key)}" title="${escapeHtml(sib.title || sib.key)}">${escapeHtml(lbl)}</a>`
      }).join('')}</div>`
    : `<span class="mono-id">${escapeHtml(t.contextNav)}</span>`
  const parentBarHidden = safeParentHref || siblings.length > 0 ? '' : ' hidden'

  const lensTabsHtml = activeLensTabs.map((tab, idx) => (
    `<button type="button" class="pf-hud-tab${tab.id === 'architecture' || idx === 0 ? ' is-active' : ''}" data-diagram-tab="${escapeXml(tab.id)}">${escapeHtml(tab.title)}${Number(tab.tier) >= 2 ? `<span class="pf-hud-ev">${escapeHtml(t.evBadge)}</span>` : ''}</button>`
  )).join('')
  const svgHostsHtml = activeLensTabs.map((tab) => {
    const isArch = tab.id === 'architecture'
    const inner = isArch ? renderArchitectureSvg(arch, { couplingMap, locale }) : ''
    return `<div class="pf-svg-host" data-svg-host="${escapeXml(tab.id)}"${isArch ? '' : ' hidden'}>${inner}</div>`
  }).join('')

  const lazyTabIds = allTabIds.filter((id) => id !== 'architecture')
  const clientJs = `(function(){\n${compactClientJs(buildClientCanvasScript({ lazyTabIds, hasDiff, hasWaterfall, hasChurn }))}\n${compactClientJs(buildClientStudioScript({ isBrief, showProto, hasDiff, hasWalkthrough }))}\n})();`
  const css = buildStudioStylesCss({ isBrief, showProto, hasDiff, hasWaterfall, hasChurn, activeRoles: [...roleSet] })
  const title = escapeHtml(vm.title || vm.repoName || 'Visual Studio')
  const verdict = vm.verdict || { status: '', tone: 'neutral' }

  const rawHtml = [
    '<!DOCTYPE html>',
    `<html lang="${escapeXml(locale)}" data-theme="auto"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${title}</title><style>${css}</style></head>`,
    `<body data-mode-canvas="${isBrief ? '0' : '1'}"><div class="pf-shell">`,
    isBrief || safeParentHref ? `<div id="pf-parent-bar" class="pf-parent-bar"${parentBarHidden}><a id="pf-parent-link" class="pf-parent-link" href="${safeParentHref ? escapeHtml(safeParentHref) : '#'}">${escapeHtml(t.backToMaster)}</a>${siblingRailHtml}</div>` : '',
    `<div class="pf-chrome-top"><header class="pf-topbar"><div class="pf-brand"><span class="pf-mark" aria-hidden="true"></span><h1 class="pf-title" title="${title}">${title}</h1>${verdict.status ? `<span class="pf-verdict-pill" data-tone="${escapeXml(verdict.tone || 'neutral')}">${escapeHtml(verdict.status)}</span>` : ''}</div>`,
    `<nav class="pf-tabs" role="tablist"${topTabsList.length <= 1 ? ' hidden' : ''}>${topTabsList.join('')}</nav>`,
    `<div class="pf-controls"><button id="btn-cmdk" class="pf-btn-sec" type="button">${escapeHtml(t.cmdkBtn)}</button><button id="btn-walk-start" class="pf-btn-icon" type="button">${escapeHtml(t.walkBtn)}</button><button id="btn-help" class="pf-btn-icon" type="button" data-act="toggle-help" title="${escapeXml(t.helpBtn)}">?</button><button id="btn-theme" class="pf-btn-icon" type="button" title="${escapeXml(t.themeBtn)}" aria-label="${escapeXml(t.themeBtn)}">${THEME_ICO_SVG}</button><button id="btn-followup-ctx" class="pf-btn-primary" type="button">${escapeHtml(t.askAiBtn)}</button></div></header>`,
    `<div id="walk-bar" class="walk-bar" hidden><div class="walk-bar-inner"><span id="walk-step-badge" class="walk-badge">1 / 1</span><span id="walk-step-label" class="walk-bar-text"></span><div class="walk-actions"><button id="walk-prev" class="pf-btn-sec pf-btn-sm" type="button">${escapeHtml(t.walkPrev)}</button><button id="walk-next" class="pf-btn-primary pf-btn-sm" type="button">${escapeHtml(t.walkNext)}</button><span class="pf-hud-sep"></span><button id="walk-close" class="pf-btn-ghost pf-btn-sm" type="button">${escapeHtml(t.walkClose)}</button></div></div></div></div>`,
    '<main class="pf-workspace">',
    isBrief ? `<section id="panel-brief" class="pf-panel" data-tab-panel="brief">${renderBlueprintLandingHtml(vm, arch, { activeLensCount: activeDiagramCount, t })}</section>` : '',
    `<section id="panel-canvas" class="pf-panel" data-tab-panel="architecture"${isBrief ? ' hidden' : ''}><div class="pf-canvas-shell">${buildSharedSvgDefsHtml({ hasActiveDiff: hasDiff, roleLegend: defsLegend, hasClass: allTabIds.includes('class') })}<div class="pf-hud-top-left"><div class="pf-hud-lens" role="tablist">${lensTabsHtml}</div><div id="pf-hud-subbar" class="pf-hud-subbar" hidden></div><div class="pf-hud-status" id="route-status-text">${escapeHtml(t.statusIdle)}</div></div><div id="pf-canvas-stage" class="pf-canvas-stage">${svgHostsHtml}</div><div class="pf-hud-bottom"><div id="pf-role-legend" class="pf-role-legend is-folded"><button type="button" class="pf-btn-icon" id="btn-legend-fold" data-act="toggle-legend">${escapeHtml(t.legendLabel)}</button><div class="pf-role-list"></div></div>${renderCanvasDockHtml(hasDiff, t, (arch.edges || []).length > 25)}</div><aside id="pf-inspector" class="pf-inspector is-collapsed" aria-live="polite" hidden><div id="passport-content"></div></aside></div></section>`,
    showProto ? renderPrototypesSectionHtml(prototypes, t) : '',
    '</main></div>',
    `<div id="pf-cmdk" class="pf-dialog" role="dialog" hidden><div class="pf-dialog-card pf-cmdk-card"><div class="pf-cmdk-top"><input id="pf-search" class="pf-search" type="search" placeholder="${escapeXml(t.cmdkPlaceholder)}" /><button id="cmdk-close" class="pf-btn-sec pf-btn-sm" type="button">Esc</button></div><div id="pf-cmdk-catalog" class="pf-catalog"></div></div></div>`,
    `<div id="prompt-dialog" class="pf-dialog" role="dialog" hidden><div class="pf-dialog-card"><div class="pf-dlg-head"><h3>${escapeHtml(t.askAiTitle)}</h3><button id="prompt-close-btn" class="pf-btn-sec pf-btn-sm" type="button">${escapeHtml(t.helpClose)}</button></div><div id="qa-intent-row" class="pf-intent-row"></div><textarea id="prompt-dialog-text" class="pf-dialog-area" placeholder="${escapeXml(t.askAiPlaceholder)}"></textarea><div id="clipboard-fallback" class="pf-clipboard-fallback" hidden><span>${escapeHtml(t.clipboardFallbackLbl)}</span><textarea id="clipboard-fallback-text" class="pf-dialog-area pf-dialog-area-sm" readonly></textarea></div><div class="pf-dlg-foot"><button id="prompt-copy-btn" class="pf-btn-primary" type="button">${escapeHtml(t.askAiCopy)}</button></div></div></div>`,
    `<button id="pf-selection-float" class="pf-btn-primary pf-selection-float" type="button" hidden>${escapeHtml(t.askSelection)}</button><div id="pf-toast" class="pf-toast" hidden></div>`,
    `<script id="pf-viewmodel" type="application/json">${escapeJsonForScript(stripHomedirDeep(payload))}</script>`,
    `<script>${clientJs}</script></body></html>\n`,
  ].filter(Boolean).join('')

  const html = stripHomedirLeaks(rawHtml)
  return { html, bytes: Buffer.byteLength(html, 'utf8'), sha256: sha256Text(html), activeTabs: vm.activeTabs || activeLensTabs, layouts }
}
