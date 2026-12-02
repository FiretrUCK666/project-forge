/**
 * visual/render.mjs —— VisualViewModel v2 单文件离线 HTML/SVG 渲染器。
 *
 * 严格零第三方依赖、零外部网络请求、离线 `file://` 可直接打开，支持浅/深色主题、
 * 中英文 i18n、10 镜头证据面板、结构化决策与 `H0 -> H1 -> H2` 波及链展示。
 */

import { stripHomedirLeaks } from '../git-core.mjs'

const I18N = Object.freeze({
  'zh-CN': Object.freeze({
    themeToggle: '切换主题',
    nodes: '模块',
    edges: '依赖',
    cycles: '循环',
    churnFiles: '分析文件',
    added: '新增',
    modified: '修改',
    removed: '移除',
    impacted: '波及',
    context: '上下文',
    blueprint: '变更模块',
    goals: '目标与范围',
    nonGoals: '本期不做',
    decisions: '已拍板决策',
    pending: '待确认与开放问题',
    criteria: '验收标准',
    scopeFiles: '涉及文件',
    impactChains: '下游波及链 (H0 -> H1 -> H2)',
    childSlices: '子切片进度',
    hotspotsEmpty: '当前未采集到 Git 变更热度数据。',
    graphEmpty: '当前功能地图为空。',
    churnColFile: '文件',
    churnColDomain: '域',
    churnColChurn: '变更频次',
    churnColLoc: '行数',
    churnColFan: '入/出度',
    selectedProto: '已选定',
  }),
  en: Object.freeze({
    themeToggle: 'Toggle Theme',
    nodes: 'Modules',
    edges: 'Edges',
    cycles: 'Cycles',
    churnFiles: 'Analyzed Files',
    added: 'Added',
    modified: 'Modified',
    removed: 'Removed',
    impacted: 'Impacted',
    context: 'Context',
    blueprint: 'Changed Modules',
    goals: 'Goals & Scope',
    nonGoals: 'Out of Scope',
    decisions: 'Decisions',
    pending: 'Open / Pending',
    criteria: 'Acceptance Criteria',
    scopeFiles: 'Scope Files',
    impactChains: 'Downstream Impact Chains (H0 -> H1 -> H2)',
    childSlices: 'Child Slices',
    hotspotsEmpty: 'No Git churn data available.',
    graphEmpty: 'Feature map has no modules.',
    churnColFile: 'File',
    churnColDomain: 'Domain',
    churnColChurn: 'Churn',
    churnColLoc: 'Lines',
    churnColFan: 'In/Out',
    selectedProto: 'Selected',
  }),
})

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function safeJsonEmbed(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

function renderDependencySvg(graph, t) {
  const domains = graph?.domains ?? []
  const nodes = graph?.nodes ?? []
  const edges = graph?.edges ?? []
  if (nodes.length === 0) return `<p class="pf-empty">${esc(t.graphEmpty)}</p>`

  const colW = 220
  const colGap = 24
  const pad = 20
  const nodeH = 44
  const nodeGap = 12
  const headerH = 34
  const colsPerRow = Math.max(1, Math.min(4, domains.length || 1))
  const byDomain = new Map(domains.map((d) => [d.id, nodes.filter((n) => n.domain === d.id)]))

  const coords = new Map()
  const domainBoxes = []
  let maxY = 0
  domains.forEach((dom, idx) => {
    const col = idx % colsPerRow
    const row = Math.floor(idx / colsPerRow)
    const list = byDomain.get(dom.id) ?? []
    const x = pad + col * (colW + colGap)
    const rowTop = row === 0 ? pad : maxY + 24
    const h = headerH + Math.max(1, list.length) * (nodeH + nodeGap) + 12
    domainBoxes.push({ dom, x, y: rowTop, w: colW, h })
    list.forEach((n, ni) => {
      coords.set(n.id, { x: x + 12, y: rowTop + headerH + ni * (nodeH + nodeGap), w: colW - 24, h: nodeH, node: n })
    })
    if (col === colsPerRow - 1 || idx === domains.length - 1) maxY = Math.max(maxY, rowTop + h)
  })

  const svgW = Math.max(480, pad * 2 + colsPerRow * colW + (colsPerRow - 1) * colGap)
  const svgH = Math.max(240, maxY + pad)
  const parts = [
    `<svg class="pf-svg" viewBox="0 0 ${svgW} ${svgH}" width="100%" role="img" aria-label="${esc(t.nodes)}">`,
    '<defs><marker id="pf-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor" /></marker></defs>',
  ]
  for (const b of domainBoxes) {
    parts.push(`<g class="pf-zone"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="10" /><text x="${b.x + 12}" y="${b.y + 22}" class="pf-zone-title">${esc(b.dom.title)} (${b.dom.nodeCount})</text></g>`)
  }
  for (const e of edges.slice(0, 120)) {
    const a = coords.get(e.from)
    const b = coords.get(e.to)
    if (!a || !b) continue
    const x1 = a.x + a.w / 2
    const y1 = a.y + a.h
    const x2 = b.x + b.w / 2
    const y2 = b.y
    const midY = Math.round((y1 + y2) / 2)
    parts.push(`<path class="pf-edge" d="M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}" marker-end="url(#pf-arrow)" />`)
  }
  for (const c of coords.values()) {
    const st = c.node.diffState || 'context'
    const label = c.node.title.length > 22 ? `${c.node.title.slice(0, 21)}…` : c.node.title
    const hopTag = c.node.impactHop >= 1 ? ` · H${c.node.impactHop}` : ''
    parts.push(
      `<g class="pf-node is-${esc(st)}" data-node-id="${esc(c.node.id)}">`
      + `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="7" />`
      + `<text x="${c.x + 10}" y="${c.y + 19}" class="pf-node-title">${esc(label)}</text>`
      + `<text x="${c.x + 10}" y="${c.y + 34}" class="pf-node-meta">${esc(c.node.id)} · ${esc(t[st] || st)}${esc(hopTag)}</text></g>`,
    )
  }
  parts.push('</svg>')
  return parts.join('')
}

function renderListCard(heading, items) {
  if (!Array.isArray(items) || items.length === 0) return ''
  const lis = items.map((x) => `<li>${esc(typeof x === 'string' ? x : (x.text || x.title || JSON.stringify(x)))}</li>`).join('')
  return `<section class="pf-card"><h3>${esc(heading)}</h3><ul>${lis}</ul></section>`
}

function renderBlueprintPanel(bp, t, graph = null) {
  const cards = []
  if (bp.summary) cards.push(`<section class="pf-card pf-summary"><p>${esc(bp.summary)}</p></section>`)
  const changedNodes = (graph?.nodes ?? []).filter((n) => n.diffState && n.diffState !== 'context')
  if (changedNodes.length > 0) {
    const lis = changedNodes.map((n) => {
      const cd = n.changeDetail || {}
      const detail = cd.before && cd.after ? `${cd.before} -> ${cd.after}` : (cd.note || '')
      return `<li><strong>${esc(n.title)}</strong> [${esc(t[n.diffState] || n.diffState)}]${detail ? ` — ${esc(detail)}` : ''}</li>`
    }).join('')
    cards.push(`<section class="pf-card"><h3>${esc(t.blueprint)}</h3><ul>${lis}</ul></section>`)
  }
  if (Array.isArray(bp.impactChains) && bp.impactChains.length > 0) {
    cards.push(renderListCard(t.impactChains, bp.impactChains.slice(0, 12).map((c) => `H${c.hop}: ${(c.path ?? []).join(' -> ')}`)))
  }
  cards.push(renderListCard(t.goals, bp.goals))
  cards.push(renderListCard(t.decisions, bp.decisions))
  const pendingAll = [
    ...(bp.openQuestions ?? []),
    ...(bp.pendingDecisions ?? []).map((p) => `${p.file}:${p.line} ${p.text}`),
  ]
  cards.push(renderListCard(t.pending, pendingAll))
  cards.push(renderListCard(t.nonGoals, bp.nonGoals))
  if (Array.isArray(bp.criteria) && bp.criteria.length > 0) {
    const lis = bp.criteria.map((c) => `<li class="${c.checked ? 'is-done' : ''}">[${c.checked ? 'x' : ' '}] ${esc(c.text)}</li>`).join('')
    cards.push(`<section class="pf-card"><h3>${esc(t.criteria)}</h3><ul class="pf-check">${lis}</ul></section>`)
  }
  const truth = bp.fileDiffTruth ?? {}
  cards.push(renderListCard(t.scopeFiles, (bp.scopeFiles ?? []).slice(0, 40).map((f) => (truth[f] ? `[${t[truth[f]] || truth[f]}] ${f}` : f))))
  if (Array.isArray(bp.childSlices) && bp.childSlices.length > 0) {
    const lis = bp.childSlices.map((s) => `<li>W${s.wave || 1} · ${esc(s.key)} (${esc(s.status)})</li>`).join('')
    cards.push(`<section class="pf-card"><h3>${esc(t.childSlices)}</h3><ul>${lis}</ul></section>`)
  }
  return `<div class="pf-grid">${cards.filter(Boolean).join('') || `<p class="pf-empty">${esc(t.graphEmpty)}</p>`}</div>`
}

function renderHotspotsPanel(hotspots, t) {
  const items = hotspots?.items ?? []
  if (items.length === 0) return `<p class="pf-empty">${esc(t.hotspotsEmpty)}</p>`
  const maxChurn = Math.max(1, hotspots.maxChurn || 1)
  const rows = items.map((it) => {
    const pct = Math.min(100, Math.round((it.churn / maxChurn) * 100))
    return `<tr><td class="pf-mono">${esc(it.path)}</td><td>${esc(it.domain)}</td>`
      + `<td><div class="pf-bar"><span style="width:${pct}%"></span><em>${it.churn}</em></div></td>`
      + `<td>${it.lineCount}</td><td>${it.fanIn}/${it.fanOut}</td></tr>`
  }).join('')
  return `<div class="pf-table-wrap"><table class="pf-table"><thead><tr><th>${esc(t.churnColFile)}</th>`
    + `<th>${esc(t.churnColDomain)}</th><th>${esc(t.churnColChurn)}</th><th>${esc(t.churnColLoc)}</th>`
    + `<th>${esc(t.churnColFan)}</th></tr></thead><tbody>${rows}</tbody></table></div>`
}

function renderEvidenceDiagramPanel(id, diag, locale) {
  if (!diag || typeof diag !== 'object') return ''
  const isEn = locale === 'en'
  if (id === 'erd') {
    const entItems = (diag.entities ?? []).slice(0, 24).map((e) => `${e.name} (${(e.fields ?? []).slice(0, 6).join(', ')})`)
    const relItems = (diag.relations ?? []).slice(0, 32).map((r) => `${r.from} -> ${r.to} [${r.label}]`)
    return `<div class="pf-grid">${renderListCard(isEn ? 'Entities' : '数据实体', entItems)}${renderListCard(isEn ? 'Relations' : '外键与关联', relItems)}</div>`
  }
  if (id === 'class') {
    const edgeItems = (diag.edges ?? []).slice(0, 40).map((e) => `${e.from} --${e.kind}--> ${e.to}`)
    return `<div class="pf-grid">${renderListCard(isEn ? 'Type Hierarchy' : '类型继承与实现', edgeItems)}</div>`
  }
  if (id === 'sequence') {
    const chains = Array.isArray(diag.chains) && diag.chains.length > 0 ? diag.chains : [{ label: 'Primary', steps: diag.steps ?? [] }]
    const cards = chains.map((ch) => renderListCard(`${ch.label} (${(ch.steps ?? []).length})`, (ch.steps ?? []).map((s) => `${s.hop}. ${s.from} -> ${s.to} [${s.label || ''}]`)))
    return `<div class="pf-grid">${cards.join('')}</div>`
  }
  if (id === 'lifecycle') {
    const machines = Array.isArray(diag.machines) && diag.machines.length > 0 ? diag.machines : [{ name: 'Lifecycle', transitions: diag.transitions ?? [] }]
    const cards = machines.map((m) => renderListCard(m.name, (m.transitions ?? []).map((tr) => `${tr.from} -> ${tr.to}`)))
    return `<div class="pf-grid">${cards.join('')}</div>`
  }
  if (id === 'dataflow') {
    const lanes = Array.isArray(diag.lanes) && diag.lanes.length > 0 ? diag.lanes : [{ name: 'Pipeline', edges: diag.edges ?? [] }]
    const cards = lanes.map((ln) => renderListCard(ln.name, (ln.edges ?? []).map((e) => `${e.from} -> ${e.to}`)))
    return `<div class="pf-grid">${cards.join('')}</div>`
  }
  if (id === 'workflow') {
    const items = (diag.edges ?? []).length > 0
      ? diag.edges.slice(0, 40).map((e) => `${e.from} -> ${e.to}${e.isBackEdge ? ' (back-edge)' : ''}`)
      : (diag.steps ?? []).slice(0, 40).map((s) => `${s.index + 1}. ${s.action || s.label || s.feature}`)
    return `<div class="pf-grid">${renderListCard(isEn ? 'Workflow Steps' : '调用流与步骤', items)}</div>`
  }
  if (id === 'tree') {
    const lines = []
    const walk = (n, depth = 0) => {
      if (!n || lines.length >= 120) return
      lines.push(`${'  '.repeat(depth)}${n.name}${n.fileCount ? ` (${n.fileCount})` : ''}`)
      for (const c of n.children ?? []) walk(c, depth + 1)
    }
    walk(diag.root, 0)
    return `<section class="pf-card"><pre class="pf-mono">${esc(lines.join('\n'))}</pre></section>`
  }
  if (id === 'timeline') {
    const items = (diag.events ?? []).slice(-40).reverse().map((ev) => `[${ev.date || ev.kind}] ${ev.label || ev.id}`)
    return `<div class="pf-grid">${renderListCard(isEn ? 'Milestones' : '版本与里程碑', items)}</div>`
  }
  if (id === 'waterfall') {
    const total = Math.max(1, diag.totalMs || 1)
    const rows = (diag.spans ?? []).map((sp) => {
      const pct = Math.min(100, Math.round((sp.durationMs / total) * 100))
      return `<tr><td class="pf-mono">${esc(sp.label)}</td><td>${sp.startMs} ms</td><td><div class="pf-bar"><span style="width:${pct}%"></span><em>${sp.durationMs} ms</em></div></td></tr>`
    }).join('')
    return `<div class="pf-table-wrap"><table class="pf-table"><thead><tr><th>Span</th><th>Start</th><th>Duration</th></tr></thead><tbody>${rows}</tbody></table></div>`
  }
  return ''
}

const SAFE_RENDER_PROTOCOLS = new Set(['http:', 'https:', 'file:'])

function sanitizeRenderUri(raw) {
  const s = String(raw ?? '').trim()
  if (!s || /[\u0000-\u001f\u007f]/.test(s)) return null
  if (/^\.\/[^\\]+$/.test(s) && !s.includes('..')) return s
  if (s.startsWith('//')) return null
  const compact = s.replace(/[\u0000-\u0020]+/g, '')
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(compact)) return null
  try {
    const parsed = new URL(compact)
    return SAFE_RENDER_PROTOCOLS.has(parsed.protocol.toLowerCase()) ? s : null
  } catch {
    return null
  }
}

function renderPrototypesPanel(prototypes, t) {
  if (!Array.isArray(prototypes) || prototypes.length === 0) return ''
  const cards = prototypes.map((p) => {
    const badge = p.selected ? `<span class="pf-badge is-pass">${esc(t.selectedProto)}</span>` : ''
    let body = ''
    if (p.kind === 'iframe' && p.srcdoc) {
      body = `<iframe class="pf-proto-frame" sandbox="allow-scripts" srcdoc="${esc(p.srcdoc)}" title="${esc(p.title)}"></iframe>`
    } else if (p.kind === 'img' && p.src) {
      const safeSrc = sanitizeRenderUri(p.src)
      if (safeSrc) body = `<img class="pf-proto-img" src="${esc(safeSrc)}" alt="${esc(p.title)}" />`
    } else if (p.url) {
      const safeUrl = sanitizeRenderUri(p.url)
      if (safeUrl) body = `<a class="pf-link" href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer">${esc(safeUrl)}</a>`
    }
    return `<section class="pf-card"><h3>${esc(p.title)} ${badge}</h3>${p.caption ? `<p class="pf-meta">${esc(p.caption)}</p>` : ''}${body}</section>`
  }).join('')
  return `<div class="pf-grid">${cards}</div>`
}

const CSS = `:root{--bg:#f4f7fb;--sf:#fff;--ink:#0f172a;--mut:#475569;--bd:#cbd5e1;--ac:#0e7490;--add:#047857;--mod:#c2410c;--rem:#be123c;--imp:#0f766e}
:root[data-theme="dark"]{--bg:#0f172a;--sf:#1e293b;--ink:#e2e8f0;--mut:#94a3b8;--bd:#334155;--ac:#38bdf8;--add:#34d399;--mod:#fb923c;--rem:#fb7185;--imp:#2dd4bf}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.55 system-ui,-apple-system,"Segoe UI","PingFang SC",sans-serif}
.pf-wrap{max-width:1280px;margin:0 auto;padding:20px}.pf-top{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;margin-bottom:16px}
.pf-title{margin:0;font-size:20px}.pf-badges{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.pf-badge{padding:3px 10px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid var(--bd);background:var(--sf);color:var(--ink);text-decoration:none}
.pf-badge.is-pass{border-color:var(--add);color:var(--add)}.pf-badge.is-warn{border-color:var(--mod);color:var(--mod)}
.pf-tabs{display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap}.pf-tab,.pf-btn{padding:6px 12px;border-radius:8px;border:1px solid var(--bd);background:var(--sf);color:var(--ink);cursor:pointer;font:inherit}
.pf-tab.is-active{border-color:var(--ac);color:var(--ac);font-weight:600}.pf-panel{display:none}.pf-panel.is-active{display:block}
.pf-svg{background:var(--sf);border:1px solid var(--bd);border-radius:12px;padding:8px}.pf-zone rect{fill:var(--bg);stroke:var(--bd)}
.pf-zone-title{fill:var(--mut);font-size:12px;font-weight:650}.pf-edge{fill:none;stroke:var(--mut);stroke-width:1.3;opacity:.65}
.pf-node rect{fill:var(--sf);stroke:var(--bd);stroke-width:1.4}.pf-node.is-added rect{stroke:var(--add);stroke-width:2}
.pf-node.is-modified rect{stroke:var(--mod);stroke-width:2}.pf-node.is-removed rect{stroke:var(--rem);stroke-dasharray:4 3}
.pf-node.is-impacted rect{stroke:var(--imp);stroke-width:2}.pf-node-title{fill:var(--ink);font-size:12px;font-weight:600}
.pf-node-meta{fill:var(--mut);font-size:10.5px}.pf-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px}
.pf-card{background:var(--sf);border:1px solid var(--bd);border-radius:10px;padding:14px}.pf-card h3{margin:0 0 8px;font-size:14px}
.pf-card ul{margin:0;padding-left:18px}.pf-check{list-style:none;padding-left:0}.pf-check li.is-done{color:var(--add)}
.pf-table-wrap{overflow:auto;background:var(--sf);border:1px solid var(--bd);border-radius:10px}
.pf-table{width:100%;border-collapse:collapse;font-size:13px}.pf-table th,.pf-table td{padding:8px 10px;border-bottom:1px solid var(--bd);text-align:left}
.pf-mono{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px}.pf-bar{display:flex;align-items:center;gap:8px}
.pf-bar span{display:inline-block;height:8px;border-radius:4px;background:var(--ac);min-width:4px}.pf-empty,.pf-meta{color:var(--mut)}
.pf-proto-frame{width:100%;height:360px;border:1px solid var(--bd);border-radius:8px}.pf-proto-img{max-width:100%;border-radius:8px}`

const CLIENT_JS = `(function(){var r=document.documentElement;var m=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches;r.dataset.theme=m?'dark':'light';
var tb=document.getElementById('pf-theme-btn');if(tb)tb.addEventListener('click',function(){r.dataset.theme=r.dataset.theme==='dark'?'light':'dark'});
var tabs=document.querySelectorAll('.pf-tab');var panels=document.querySelectorAll('.pf-panel');
tabs.forEach(function(btn){btn.addEventListener('click',function(){var id=btn.dataset.tab;tabs.forEach(function(b){b.classList.toggle('is-active',b.dataset.tab===id)});panels.forEach(function(p){p.classList.toggle('is-active',p.dataset.panel===id)})})});})();`

/** 将 VisualViewModel v2 渲染为单文件离线可读 HTML（零外部依赖，自动剥离宿主目录泄漏）。 */
export function renderVisualViewModelHtml(viewModel) {
  const vm = viewModel && typeof viewModel === 'object' ? viewModel : {}
  const locale = vm.locale === 'en' ? 'en' : 'zh-CN'
  const t = I18N[locale]
  const tabs = Array.isArray(vm.activeTabs) && vm.activeTabs.length > 0
    ? vm.activeTabs
    : [{ id: 'dependency-graph', label: t.nodes }]
  const graph = vm.views?.dependencyGraph ?? { domains: [], nodes: [], edges: [], cycles: [] }
  const bp = vm.views?.blueprint ?? {}
  const hotspots = vm.views?.churnHotspots ?? { totalFiles: 0, maxChurn: 0, items: [] }
  const verdict = vm.verdict ?? { status: '', tone: 'neutral' }
  const diagrams = vm.diagrams ?? {}

  const tabButtons = tabs.map((tab, idx) => (
    `<button type="button" class="pf-tab${idx === 0 ? ' is-active' : ''}" data-tab="${esc(tab.id)}">${esc(tab.label)}</button>`
  )).join('')

  const panelMap = {
    'dependency-graph': renderDependencySvg(graph, t),
    blueprint: renderBlueprintPanel(bp, t, graph),
    'churn-hotspots': renderHotspotsPanel(hotspots, t),
    prototypes: renderPrototypesPanel(bp.prototypes, t),
  }
  const panelHtml = tabs.map((tab, idx) => {
    const content = Object.prototype.hasOwnProperty.call(panelMap, tab.id)
      ? panelMap[tab.id]
      : renderEvidenceDiagramPanel(tab.id, diagrams[tab.id], locale)
    return `<div class="pf-panel${idx === 0 ? ' is-active' : ''}" data-panel="${esc(tab.id)}">${content ?? ''}</div>`
  }).join('')

  const navLinks = []
  const safeParentHref = sanitizeRenderUri(bp.nav?.parentBriefHref)
  if (safeParentHref) navLinks.push(`<a class="pf-badge" href="${esc(safeParentHref)}">Parent</a>`)
  for (const ch of (bp.nav?.childBriefLinks ?? []).slice(0, 8)) {
    const safeChildHref = sanitizeRenderUri(ch?.href)
    if (safeChildHref) navLinks.push(`<a class="pf-badge" href="${esc(safeChildHref)}">${esc(ch.key)}</a>`)
  }
  for (const sb of (bp.nav?.siblingBriefLinks ?? []).slice(0, 8)) {
    const safeSibHref = sanitizeRenderUri(sb?.href)
    if (safeSibHref) navLinks.push(`<a class="pf-badge" href="${esc(safeSibHref)}">${esc(sb.key)}</a>`)
  }

  const rawHtml = [
    '<!DOCTYPE html>',
    `<html lang="${esc(locale)}" data-theme="auto">`,
    `<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${esc(vm.title || vm.repoName || 'Visual View')}</title><style>${CSS}</style></head>`,
    '<body><main class="pf-wrap">',
    `<header class="pf-top"><h1 class="pf-title">${esc(vm.title || vm.repoName || 'Visual View')}</h1><div class="pf-badges">`,
    verdict.status ? `<span class="pf-badge is-${esc(verdict.tone || 'neutral')}">${esc(verdict.status)}</span>` : '',
    `<span class="pf-badge">${esc(t.nodes)}: ${graph.nodes?.length ?? 0}</span>`,
    `<span class="pf-badge">${esc(t.edges)}: ${graph.edges?.length ?? 0}</span>`,
    `<span class="pf-badge">${esc(t.cycles)}: ${graph.cycles?.length ?? 0}</span>`,
    `<span class="pf-badge">${esc(t.churnFiles)}: ${hotspots.totalFiles ?? 0}</span>`,
    ...navLinks,
    `<button type="button" id="pf-theme-btn" class="pf-btn">${esc(t.themeToggle)}</button>`,
    '</div></header>',
    `<nav class="pf-tabs">${tabButtons}</nav>`,
    panelHtml,
    `<script type="application/json" id="pf-viewmodel">${safeJsonEmbed(vm)}</script>`,
    `<script>${CLIENT_JS}</script>`,
    '</main></body></html>\n',
  ].join('')

  const html = stripHomedirLeaks(rawHtml)
  return { html, bytes: Buffer.byteLength(html, 'utf8'), activeTabs: tabs }
}
