// View 2: Flow & Causal Graph (#pipeline) — 4-Column Bezier SVG Causal Graph + Current Run Step Graph.

import { h, svg } from '../core/dom.js';
import { displayItem, resolveMeta } from '../core/display.js';

function buildFallbackCausal(state) {
  const focus = state.snapshot?.focus;
  const loops = state.studioAssets?.loops || [];
  const activeLoop = loops.find((l) => l.id === focus?.workflowId) || loops[0];
  const specNodes = activeLoop?.spec?.nodes || {};
  const specInvs = Array.isArray(activeLoop?.spec?.invariants) ? activeLoop.spec.invariants : [];
  const stepStatuses = new Map((focus?.steps || []).map((s) => [s.nodeId, s.status]));
  const actions = [], facts = [], mechanisms = [], gates = [], edges = [];
  const seenFacts = new Set(), seenMechs = new Set();

  for (const [nid, node] of Object.entries(specNodes)) {
    if (!node) continue;
    actions.push({
      id: `act:${nid}`, rawId: nid, tool: node.capabilityId, status: stepStatuses.get(nid) || 'pending',
      rejectTo: node.rejectTo, maxRetries: node.maxRetries, dependsOn: node.dependsOn || [],
      requiredFacts: node.requiredFacts || [], emits: node.emits || [],
      gatePills: (node.requiredFacts || []).map((rf) => typeof rf === 'string' ? rf : rf.fact), raw: node,
    });
    for (const em of (node.emits || [])) {
      const fid = `fact:${em}`;
      if (!seenFacts.has(fid)) {
        seenFacts.add(fid);
        facts.push({ id: fid, rawId: em, status: stepStatuses.get(nid) === 'done' ? 'verified' : 'pending', raw: { factType: em, producer: nid } });
      }
      edges.push({ from: `act:${nid}`, to: fid, kind: 'fact' });
    }
    if (node.capabilityId) {
      const mid = `mech:${node.capabilityId}`;
      if (!seenMechs.has(mid)) {
        seenMechs.add(mid);
        mechanisms.push({ id: mid, rawId: node.capabilityId, tool: node.capabilityId, status: 'verified', raw: { capabilityId: node.capabilityId } });
      }
      for (const em of (node.emits || [])) edges.push({ from: `fact:${em}`, to: mid, kind: 'compute' });
    }
  }

  for (const inv of specInvs) {
    const gid = `gate:${inv.id}`;
    gates.push({ id: gid, rawId: inv.id, tool: inv.capabilityId, status: inv.waivable ? 'warn' : 'verified', raw: inv });
    if (inv.capabilityId && seenMechs.has(`mech:${inv.capabilityId}`)) edges.push({ from: `mech:${inv.capabilityId}`, to: gid, kind: 'gate' });
    else if (inv.factType && seenFacts.has(`fact:${inv.factType}`)) edges.push({ from: `fact:${inv.factType}`, to: gid, kind: 'gate' });
  }
  for (const r of (state.rules || [])) {
    const gid = `rule:${r.id}`;
    gates.push({ id: gid, rawId: r.kind || r.id, title: r.title, description: r.description, scope: r.scope, status: r.enabled === false ? 'pending' : (r.outcome === 'deny' ? 'blocked' : 'warn'), sourceQuote: r.sourceQuote, raw: r });
    if (mechanisms[0]) edges.push({ from: mechanisms[0].id, to: gid, kind: 'gate' });
  }
  return {
    columns: [
      { key: 'actions', zh: '动作与步骤', en: 'Actions & Steps', items: actions },
      { key: 'facts', zh: '事实与证据', en: 'Facts & Evidence', items: facts },
      { key: 'mechanisms', zh: '计算与核验机制', en: 'Mechanisms', items: mechanisms },
      { key: 'gates', zh: '把关规则与门禁', en: 'Rules & Gates', items: gates },
    ],
    edges,
  };
}

function normalizeCausalItem(it) {
  return {
    ...it,
    rawId: it.rawId || it.nodeId || it.factType || it.ruleId || it.id,
    description: it.description || it.desc || it.subtitle || it.detail || '',
    status: it.status || it.verdict || 'pending',
    gatePills: Array.isArray(it.gatePills) ? it.gatePills : (Array.isArray(it.backRules) ? it.backRules : []),
  };
}

function normalizeCausalData(raw, state) {
  if (raw && Array.isArray(raw.columns) && raw.columns.length === 4 && raw.columns.some((c) => c.items?.length > 0)) return raw;
  const cols = raw && raw.columns && !Array.isArray(raw.columns) ? raw.columns : raw;
  if (cols && (Array.isArray(cols.actions) || Array.isArray(cols.rules) || Array.isArray(cols.gates))) {
    return {
      columns: [
        { key: 'actions', zh: '动作与步骤', en: 'Actions & Steps', items: (cols.actions || []).map(normalizeCausalItem) },
        { key: 'facts', zh: '事实与证据', en: 'Facts & Evidence', items: (cols.facts || []).map(normalizeCausalItem) },
        { key: 'mechanisms', zh: '计算与核验机制', en: 'Mechanisms', items: (cols.mechanisms || []).map(normalizeCausalItem) },
        { key: 'gates', zh: '把关规则与门禁', en: 'Rules & Gates', items: (cols.rules || cols.gates || []).map(normalizeCausalItem) },
      ],
      edges: raw.edges || [],
    };
  }
  return buildFallbackCausal(state);
}

function renderCausalCanvas(data, state, actions) {
  const lang = state.lang;
  const edges = Array.isArray(data.edges) ? data.edges : [];
  const nodeEls = new Map();
  const edgeEls = [];
  const svgLayer = svg('svg', { class: 'causal-svg', 'aria-hidden': 'true' });

  const applyHover = (focusId) => {
    if (!focusId) {
      for (const el of nodeEls.values()) { el.classList.remove('dim'); el.classList.remove('hi'); }
      for (const rec of edgeEls) { rec.el.classList.remove('dim'); rec.el.classList.remove('hi'); }
      return;
    }
    const related = new Set([focusId]);
    for (const e of edges) if (e.from === focusId || e.to === focusId) { related.add(e.from); related.add(e.to); }
    for (const [id, el] of nodeEls.entries()) { el.classList.toggle('hi', id === focusId); el.classList.toggle('dim', !related.has(id)); }
    for (const rec of edgeEls) { const hit = rec.from === focusId || rec.to === focusId; rec.el.classList.toggle('hi', hit); rec.el.classList.toggle('dim', !hit); }
  };

  const colNodes = data.columns.map((col) => {
    const items = Array.isArray(col.items) ? col.items : [];
    return h('div', { class: 'causal-col' },
      h('div', { class: 'causal-col-head' }, h('span', null, lang === 'en' ? (col.en || col.title || col.key) : (col.zh || col.title || col.key)), h('span', { class: 'tech-id' }, String(items.length))),
      items.length === 0 ? h('div', { class: 'card-soft muted' }, lang === 'zh' ? '暂无条目' : 'None')
        : items.map((item) => {
          const nid = item.id || item.rawId || item.nodeId;
          const gatePills = (item.gatePills || []).slice(0, 3).map((g) => h('span', { class: 'pill pill-warn' }, resolveMeta(g, lang).title));
          const card = displayItem({
            id: item.rawId || item.id, title: item.title, description: item.description || item.desc,
            tool: item.tool || item.capabilityId, doc: item.doc, scope: item.scope, status: item.status, extraTags: gatePills,
          }, {
            lang, clickable: true, className: 'causal-node',
            onMouseenter: () => applyHover(nid), onMouseleave: () => applyHover(null),
            onClick: () => actions.openDrawer({
              id: item.rawId || item.id, title: item.title, description: item.description || item.desc,
              capabilityId: item.tool || item.capabilityId, doc: item.doc, status: item.status,
              rejectTo: item.rejectTo, maxRetries: item.maxRetries, dependsOn: item.dependsOn,
              requiredFacts: item.requiredFacts, emits: item.emits, sourceQuote: item.sourceQuote, raw: item.raw || item,
            }),
          });
          nodeEls.set(nid, card);
          return card;
        })
    );
  });

  const canvas = h('div', { class: 'causal-canvas' }, svgLayer, ...colNodes);
  const drawPaths = () => {
    while (svgLayer.firstChild) svgLayer.removeChild(svgLayer.firstChild);
    edgeEls.length = 0;
    const base = canvas.getBoundingClientRect();
    if (!base.width || !base.height) return;
    svgLayer.setAttribute('viewBox', `0 0 ${Math.round(base.width)} ${Math.round(base.height)}`);
    for (const e of edges) {
      const a = nodeEls.get(e.from), b = nodeEls.get(e.to);
      if (!a || !b) continue;
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      const x1 = ra.right - base.left, y1 = ra.top - base.top + (ra.height * 0.5);
      const x2 = rb.left - base.left, y2 = rb.top - base.top + (rb.height * 0.5);
      const dx = Math.max(28, Math.abs(x2 - x1) * 0.45);
      const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      const edgeTone = e.kind === 'gate' || e.kind === 'guards' ? 'kind-gate' : (e.kind === 'fact' || e.kind === 'emits' || e.kind === 'feeds' ? 'kind-fact' : '');
      const pathEl = svg('path', { d, class: `causal-edge ${edgeTone}` });
      svgLayer.appendChild(pathEl);
      edgeEls.push({ from: e.from, to: e.to, el: pathEl });
    }
  };
  window.requestAnimationFrame(() => window.requestAnimationFrame(drawPaths));
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => window.requestAnimationFrame(drawPaths)).observe(canvas);
  return h('div', { class: 'causal-wrap' }, canvas);
}

function renderRunFlowView(state, actions) {
  const lang = state.lang;
  const focus = state.snapshot?.focus;
  const loops = state.studioAssets?.loops || [];
  const activeLoop = loops.find((l) => l.id === focus?.workflowId) || loops[0];
  const stepMap = new Map((focus?.steps || []).map((s) => [s.nodeId, s]));
  const ordered = Object.entries(activeLoop?.spec?.nodes || {}).sort((a, b) => (a[1]?.order || 0) - (b[1]?.order || 0));

  return h('div', { class: 'stack' },
    h('div', { class: 'row-between' },
      h('strong', null, resolveMeta(activeLoop?.id || focus?.workflowId || 'integrate-feature', lang).title),
      h('span', { class: 'muted' }, lang === 'zh' ? '点击任意步骤打开右侧三栏详情' : 'Click any step to open 3-tab inspector')
    ),
    ...ordered.map(([nid, node], idx) => {
      const live = stepMap.get(nid);
      const extraTags = [
        node.rejectTo ? h('span', { class: 'pill pill-warn' }, `${lang === 'zh' ? '不通过打回：' : 'Reject -> '}${resolveMeta(node.rejectTo, lang).title}`) : null,
        node.maxRetries ? h('span', { class: 'pill' }, `${lang === 'zh' ? '最多重试' : 'Max retries'} ${node.maxRetries}`) : null,
      ].filter(Boolean);
      return displayItem({ id: nid, title: `${idx + 1}. ${resolveMeta(nid, lang).title}`, tool: node.capabilityId, status: live?.status || 'pending', extraTags }, {
        lang, clickable: true,
        onClick: () => actions.openDrawer({
          id: nid, capabilityId: node.capabilityId, status: live?.status || 'pending',
          rejectTo: node.rejectTo, maxRetries: node.maxRetries, dependsOn: node.dependsOn,
          requiredFacts: node.requiredFacts, emits: node.emits, raw: node,
        }),
      });
    })
  );
}

export function renderPipelineView(state, actions) {
  const lang = state.lang;
  const mode = state.pipelineTab || 'causal';
  return h('div', { class: 'card' },
    h('div', { class: 'card-head' },
      h('div', null,
        h('h1', { class: 'page-title' }, lang === 'zh' ? '流程与因果全景图' : 'Flow & Causal Graph'),
        h('p', { class: 'muted' }, lang === 'zh' ? '悬停任意卡片聚焦上下游连线；点击卡片在右侧查看输入、规则参数与产出，并可带入试跑。' : 'Hover any node to highlight causal links; click for 3-tab inspector.')
      ),
      h('div', { class: 'row' },
        h('button', { class: mode === 'causal' ? 'btn btn-sm btn-primary' : 'btn btn-sm', onClick: () => actions.setPipelineTab('causal') }, lang === 'zh' ? '四列因果图' : '4-Column Causal'),
        h('button', { class: mode === 'flow' ? 'btn btn-sm btn-primary' : 'btn btn-sm', onClick: () => actions.setPipelineTab('flow') }, lang === 'zh' ? '当前流程执行图' : 'Run Steps')
      )
    ),
    mode === 'causal' ? renderCausalCanvas(normalizeCausalData(state.causalData, state), state, actions) : renderRunFlowView(state, actions)
  );
}
