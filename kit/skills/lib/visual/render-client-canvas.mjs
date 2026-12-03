/**
 * visual/render-client-canvas.mjs —— 可读、可语法验真的空间画布客户端运行时构建器。
 *
 * 覆盖：
 * - 10 种镜头 + Churn 热点客户端即时纯矢量 SVG 构建器（含 Sequence 入口链切换与 Lifecycle 状态机筛选）；
 * - 原生 SVG `<g class="svg-world">` 矩阵变换相机（首次挂载锁定 `<svg viewBox>` 零闪屏，任意倍率真矢量渲染）、触控板/滚轮自适应、Space/中键拖拽；
 * - 节点实时拖拽 + 正交边/常驻与按需胶囊实时重路由 + 重置布局；
 * - rAF 合批悬停与默认 1 跳直连高亮（手动开启「追踪波及」展开有界 BFS 生成树）、`R` 路径探测、`L` 角色图例、连线模式、只看改动与克隆副本 SVG / 2x PNG 导出。
 */

import { buildClientSvgBuildersScript } from './render-svg.mjs'

export function buildClientCanvasScript({ lazyTabIds = null, hasDiff = true, hasWaterfall = true, hasChurn = false } = {}) {
  const svgBuildersScript = buildClientSvgBuildersScript({ lazyTabIds, hasWaterfall, hasChurn })
  return `
const D = document, DE = D.documentElement, W = window, M = Math, FN = Number.isFinite;
const G = (i) => D.getElementById(i);
const Q = (s, r) => (r || D).querySelectorAll(s);
const Q1 = (s, r) => (r || D).querySelector(s);
const CE = (t) => D.createElement(t);
const A = (e, k) => (e ? e.getAttribute(k) : '');
const SA = (e, k, v) => { if (e) e.setAttribute(k, v); };
const RA = (e, k) => { if (e) e.removeAttribute(k); };
const T = (e, c, b) => { if (e) b === undefined ? e.classList.toggle(c) : e.classList.toggle(c, Boolean(b)); };
const H = (e, b) => { if (e) e.hidden = Boolean(b); };
const ON = (i, ev, fn) => { const e = typeof i === 'string' ? G(i) : i; if (e) e.addEventListener(ev, fn); };
const FE = (a, f) => a.forEach(f);
const CL = (t, s) => (t && t.closest ? t.closest(s) : null);
const CC = (e, c) => Boolean(e && e.classList.contains(c));
const E = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = (tpl, ...args) => String(tpl || '').replace(/\\{(\\d+)\\}/g, (_, k) => String(args[Number(k)] ?? ''));
const toLines = (v) => (Array.isArray(v) ? v.filter(Boolean) : (v != null && v !== '' ? [String(v)] : []));
const joinLines = (v) => (Array.isArray(v) ? v.join('') : String(v == null ? '' : v));

const DM = G('pf-viewmodel') ? JSON.parse(G('pf-viewmodel').textContent || '{}') : {};
const I18N = DM.i18n || {};
const tree = DM.tree || { width: 680, height: 400, domains: [], nodes: [], edges: [] };
const nodes = tree.nodes || [];
const edges = tree.edges || [];
const nodeById = new Map(), outgoing = new Map(), incoming = new Map(), archEdgeMap = new Map();
FE(nodes, (n) => { nodeById.set(n.id, n); outgoing.set(n.id, []); incoming.set(n.id, []); });
FE(edges, (e) => {
  archEdgeMap.set(e.fromId + '->' + e.toId, e);
  if (outgoing.has(e.fromId)) outgoing.get(e.fromId).push(e.toId);
  if (incoming.has(e.toId)) incoming.get(e.toId).push(e.fromId);
});

const AR = 'architecture', SN = '.svg-node[data-node-id]', SE2 = '.svg-edge[data-from-id]', EL2 = '.svg-edge[data-from-id],.svg-edge-lbl[data-from-id]';
const DRAG_TABS = new Set([AR, 'workflow', 'tree', 'erd', 'class', 'lifecycle', 'dataflow']);
const EDGE_TABS = new Set([AR, 'workflow', 'tree', 'erd', 'class', 'lifecycle', 'dataflow', 'sequence']);
const S = {
  v: DM.defaultTab === 'brief' && G('panel-brief') ? 'brief' : 'canvas',
  d: AR, sel: { tab: '', id: '' }, hov: { tab: '', id: '' }, selEdge: null, hovEdge: '',
  rf: '', io: 0, re: 0, ef: edges.length > 25 ? 1 : 0, od: 0, rm: 0, rs: '', rn: '', rp: [],
  df: 'all', ff: '', bq: '', ie: false, ai: 'boundary',
  seqIdx: 0, lcMid: '', wo: 0, wi: -1, wk: [], wkKey: '', nh: [], cm: {},
};
const dragOffsetsByTab = new Map(), edgesByTabNode = new Map(), bRects = new Map(), domByTab = new Map(), hoverLblKeys = new Set();
const tDg = (t) => dragOffsetsByTab.get(t) || dragOffsetsByTab.set(t, new Map()).get(t);
const dOf = (t) => (DM.diagrams && DM.diagrams[t]) || null;
const cS = () => (S.sel.tab === S.d ? S.sel.id : '');
const cH = () => (S.hov.tab === S.d ? S.hov.id : '');
const actSvg = () => G('svg-' + S.d);
const STG = () => G('pf-canvas-stage');
let noClick = 0, wheelMode = 'auto', spDn = 0, ltTp = 0, rcCache = null, mountedTab = '', hlRaf = 0, lastHoverLblKey = '';

${svgBuildersScript}

function parseVb(s) {
  const p = String(s || '').trim().split(/\\s+/).map(Number);
  return p.length === 4 && p.every(FN) ? { x: p[0], y: p[1], w: p[2], h: p[3] } : { x: 0, y: 0, w: 960, h: 540 };
}
const clamp = (v, a, b) => M.max(a, M.min(b, v));
const redMotion = () => Boolean(W.matchMedia && W.matchMedia('(prefers-reduced-motion:reduce)').matches);
function invRc() { rcCache = null; }
function getRc(s) {
  const el = STG() || (s && s.parentElement && s.parentElement.parentElement) || s;
  if (!el) return null;
  if (rcCache && rcCache.s === el && rcCache.r.width > 10) return rcCache.r;
  return (rcCache = { s: el, r: el.getBoundingClientRect() }).r;
}
function stageMetric(r, v) {
  const sc = M.min(M.max(1, r.width) / M.max(1, v.w), M.max(1, r.height) / M.max(1, v.h));
  return { sc, ox: (r.width - v.w * sc) / 2, oy: (r.height - v.h * sc) / 2 };
}
function padVbForHud(b, s) {
  const r = getRc(s), hud = Q1('.pf-hud-top-left'), u = hud && hud.getBoundingClientRect();
  const rw = r ? r.width : 0, rh = r ? r.height : 0;
  const topInset = rw > 40 && rh > 80 && u && u.height > 0 ? clamp(u.bottom - (r.top || 0) + 14, 0, rh * 0.42) : 0;
  if (!topInset) return { ...b };
  const ty = b.y < 0 ? 0 : b.y, cH = M.max(1, b.y + b.h - ty), aH = rh - topInset, sc = M.min(rw / M.max(1, b.w), aH / cH);
  return { x: b.x, y: ty - (topInset + M.max(0, (aH - cH * sc) / 2)) / sc, w: b.w, h: rh / sc };
}
function fmtVb(v) { return [v.x, v.y, v.w, v.h].map((n) => Number(n || 0).toFixed(1)).join(' '); }
function getCam(id) {
  const s = G('svg-' + id);
  if (!s) return null;
  const r0 = getRc(s), ho = Boolean(r0 && r0.width > 40 && r0.height > 80);
  if (!S.cm[id] || (!S.cm[id].ho && ho)) {
    const rb = parseVb(A(s, 'data-base-vb') || A(s, 'viewBox')), b = padVbForHud(rb, s);
    SA(s, 'viewBox', fmtVb(b));
    S.cm[id] = { rb: { ...rb }, svgVb: { ...b }, base: { ...b }, vb: { ...b }, tgt: { ...b }, ho, raf: 0, pRaf: 0, iTm: 0 };
  }
  return S.cm[id];
}
function setZoomReadout(id, c) { const z = G('zoom-readout'); if (z && id === S.d) z.textContent = M.round((c.base.w / M.max(1, c.vb.w)) * 100) + '%'; }
function applyCameraTransform(id) {
  const tab = id || S.d, s = G('svg-' + tab), c = getCam(tab);
  if (!s || !c) return;
  const r = getRc(s), w = Q1('.svg-world', s);
  if (r && r.width >= 10 && w) {
    const m0 = stageMetric(r, c.svgVb), m1 = stageMetric(r, c.vb), k = m1.sc / M.max(1e-6, m0.sc);
    const tx = c.svgVb.x + (m1.ox - m0.ox) / M.max(1e-6, m0.sc) - c.vb.x * k;
    const ty = c.svgVb.y + (m1.oy - m0.oy) / M.max(1e-6, m0.sc) - c.vb.y * k;
    if (M.abs(k - 1) < 1e-5 && M.abs(tx) < 0.05 && M.abs(ty) < 0.05) RA(w, 'transform');
    else SA(w, 'transform', 'matrix(' + k.toFixed(6) + ' 0 0 ' + k.toFixed(6) + ' ' + tx.toFixed(2) + ' ' + ty.toFixed(2) + ')');
  }
  setZoomReadout(tab, c);
}
function scheduleCamera(id) {
  const tab = id || S.d, c = getCam(tab);
  if (!c) return;
  T(STG(), 'is-interacting', 1);
  if (!c.pRaf) c.pRaf = W.requestAnimationFrame(() => { c.pRaf = 0; applyCameraTransform(tab); });
}
function releaseInteract(id) {
  const tab = id || S.d, c = getCam(tab);
  if (!c) return;
  clearTimeout(c.iTm); c.iTm = setTimeout(() => { c.iTm = 0; T(STG(), 'is-interacting', 0); }, 100);
}
function stopCam(id) {
  const c = getCam(id || S.d);
  if (!c) return;
  if (c.raf) W.cancelAnimationFrame(c.raf);
  if (c.pRaf) W.cancelAnimationFrame(c.pRaf);
  c.raf = c.pRaf = 0; clearTimeout(c.iTm); c.iTm = 0; c.tgt = { ...c.vb };
}
function stepAnim(id, k, step) {
  const c = getCam(id);
  if (!c) return;
  const a = redMotion() ? 1 : (k || 0.28);
  const dx = c.tgt.x - c.vb.x, dy = c.tgt.y - c.vb.y, dw = c.tgt.w - c.vb.w, dh = c.tgt.h - c.vb.h;
  if (a >= 1 || (step || 0) > 14 || M.max(M.abs(dx), M.abs(dy), M.abs(dw), M.abs(dh)) < M.max(0.05, c.vb.w * 4e-4)) {
    c.vb = { ...c.tgt }; c.raf = 0; applyCameraTransform(id); T(STG(), 'is-interacting', 0); return;
  }
  T(STG(), 'is-interacting', 1);
  c.vb.x += dx * a; c.vb.y += dy * a; c.vb.w += dw * a; c.vb.h += dh * a;
  applyCameraTransform(id); c.raf = W.requestAnimationFrame(() => stepAnim(id, k, (step || 0) + 1));
}
function animateTo(id, nv, k) {
  const tab = id || S.d, c = getCam(tab);
  if (!c) return;
  c.tgt = { ...nv }; clearTimeout(c.iTm); c.iTm = 0;
  if (!c.raf) { if (c.pRaf) { W.cancelAnimationFrame(c.pRaf); c.pRaf = 0; } stepAnim(tab, k, 0); }
}
function fitCamera(id) {
  const tab = id || S.d, s = G('svg-' + tab), c = getCam(tab);
  if (c) { if (s && c.rb) c.base = padVbForHud(c.rb, s); animateTo(tab, { ...c.base }, 0.32); }
}
function zoomBy(fac, cx, cy, inst) {
  const s = actSvg(), c = getCam(S.d);
  if (!s || !c) return;
  const r = getRc(s), u = cx !== undefined ? c.vb : (c.tgt || c.vb);
  const nw = clamp(u.w * fac, M.min(c.base.w * 0.12, 320), c.base.w * 2.4), rt = nw / M.max(1, u.w);
  const { sc, ox, oy } = stageMetric(r, u);
  const ax = cx !== undefined ? u.x + (cx - r.left - ox) / sc : u.x + u.w / 2;
  const ay = cy !== undefined ? u.y + (cy - r.top - oy) / sc : u.y + u.h / 2;
  const nx = { x: ax - (ax - u.x) * rt, y: ay - (ay - u.y) * rt, w: nw, h: u.h * rt };
  if (inst) { stopCam(S.d); c.vb = nx; c.tgt = { ...nx }; applyCameraTransform(S.d); T(STG(), 'is-interacting', 0); }
  else if (cx !== undefined) { if (c.raf) { W.cancelAnimationFrame(c.raf); c.raf = 0; } c.vb = nx; c.tgt = { ...nx }; scheduleCamera(S.d); releaseInteract(S.d); }
  else animateTo(S.d, nx, 0.32);
}
function focusCameraOnRect(tab, r) {
  const d = tab || S.d, s = G('svg-' + d), c = getCam(d);
  if (!s || !c || !r) return;
  const rc = getRc(s), asp = rc && rc.width > 40 && rc.height > 40 ? clamp(rc.width / rc.height, 0.35, 4) : 1.65;
  const p = G('pf-inspector'), iw = p && !p.hidden && !CC(p, 'is-collapsed') && W.innerWidth > 768 ? (p.getBoundingClientRect().width + 14) : 0;
  const rw = rc ? rc.width : 0, oi = iw > 0 && rw > iw;
  const mw = M.max(r.w * 1.25 * (oi ? rw / M.max(120, rw - iw) : 1), r.h * 1.25 * asp, 320);
  const tw = M.min(M.max(mw, c.base.w), M.max(mw, M.min(c.base.w * 0.72, M.max((r.w || 220) * 3.2, 680)))), th = tw / asp;
  const sc = oi ? stageMetric(rc, { x: 0, y: 0, w: tw, h: th }).sc : 0;
  animateTo(d, { x: r.cx - tw / 2 + (sc > 0 ? iw / (2 * M.max(1e-6, sc)) : 0), y: r.cy - th / 2, w: tw, h: th }, 0.28);
}
function focusCameraOnNode(tab, nid) { focusCameraOnRect(tab, nodeRectOf(tab || S.d, nid)); }
function focusCameraOnEdge(tab, f, t) {
  const d = tab || S.d, a = nodeRectOf(d, f), b = nodeRectOf(d, t);
  if (!a || !b) return a ? focusCameraOnRect(d, a) : (b && focusCameraOnRect(d, b));
  const x1 = M.min(a.x, b.x), y1 = M.min(a.y, b.y), x2 = M.max(a.x + a.w, b.x + b.w), y2 = M.max(a.y + a.h, b.y + b.h);
  focusCameraOnRect(d, { x: x1, y: y1, w: x2 - x1, h: y2 - y1, cx: (x1 + x2) / 2, cy: (y1 + y2) / 2 });
}
function cycleWheelMode() {
  wheelMode = wheelMode === 'auto' ? 'zoom' : (wheelMode === 'zoom' ? 'pan' : 'auto');
  const txt = wheelMode === 'auto' ? I18N.dockWheelAuto : (wheelMode === 'zoom' ? I18N.dockWheelZoom : I18N.dockWheelPan);
  const lbl = G('wheel-mode-lbl'); if (lbl) lbl.textContent = txt;
  showToast(txt);
}

function indexTabDom(tab) {
  const s = G('svg-' + tab);
  if (!s) return;
  const rs = new Map(), mp = new Map(), lm = new Map();
  const nodeEls = [], edgeEls = [], labelEls = [];
  const gm = (m, k) => m.get(k) || m.set(k, []).get(k);
  FE(Q(SN, s), (g) => {
    const id = A(g, 'data-node-id'), r = Q1('rect', g);
    nodeEls.push({ el: g, id, role: A(g, 'data-role') || 'core', title: A(g, 'data-diag-title') || '', meta: A(g, 'data-diag-meta') || '' });
    if (id && r && !rs.has(id)) {
      const x = +A(r, 'x'), y = +A(r, 'y'), w = +A(r, 'width'), h = +A(r, 'height');
      if ([x, y, w, h].every(FN) && w > 0 && h > 0) rs.set(id, { x, y, w, h });
    }
  });
  FE(Q('.svg-edge-lbl', s), (g) => {
    if (CC(g, 'is-hover-lbl')) return;
    const f = A(g, 'data-from-id'), o = A(g, 'data-to-id'), r = Q1('rect', g);
    labelEls.push({ el: g, f, t: o, k: f + '->' + o });
    if (f && o && r) gm(lm, f + '->' + o).push({ e: g, ox: (+A(r, 'x') || 0) + (+A(r, 'width') || 0) / 2, oy: (+A(r, 'y') || 0) + (+A(r, 'height') || 0) / 2 });
  });
  FE(Q(SE2, s), (e) => {
    const f = A(e, 'data-from-id'), o = A(e, 'data-to-id'), k = f + '->' + o;
    edgeEls.push({ el: e, f, t: o, k });
    if (!e.dataset.od) e.dataset.od = A(e, 'd') || '';
    const rec = { e, f, t: o, od: e.dataset.od, lb: lm.get(k) || [] };
    gm(mp, f).push(rec);
    if (o !== f) gm(mp, o).push(rec);
  });
  bRects.set(tab, rs); edgesByTabNode.set(tab, mp);
  domByTab.set(tab, { svg: s, nodeEls, edgeEls, labelEls, hoverLayer: Q1('.svg-hover-labels', s) });
}
function dataNodeRectOf(tab, id) {
  const d = dOf(tab);
  if (!d) return null;
  const active = tab === 'sequence' && Array.isArray(d.chains) ? (d.chains[S.seqIdx] || d.chains[0]) : d;
  const n = (active?.nodes || []).find((x) => x.id === id && (tab !== 'lifecycle' || !S.lcMid || x.mid === S.lcMid));
  if (!n) return null;
  if (FN(n.x) && FN(n.y)) return { x: n.x, y: n.y, w: n.w || d.cw || 220, h: n.h || d.ch || 62 };
  if (FN(n.bx) && FN(n.y)) return { x: n.lx || 0, y: n.y, w: M.max(120, (n.bx + (n.bw || 80)) - (n.lx || 0)), h: n.h || 28 };
  return null;
}
function nodeRectOf(tab, id) {
  const off = tDg(tab).get(id) || { dx: 0, dy: 0 };
  let b = tab === AR ? nodeById.get(id) : ((!bRects.has(tab) && indexTabDom(tab)), bRects.get(tab)?.get(id) || (bRects.get(tab)?.size ? null : dataNodeRectOf(tab, id)));
  if (!b) return null;
  return { x: b.x + off.dx, y: b.y + off.dy, w: b.w, h: b.h, cx: b.x + b.w / 2 + off.dx, cy: b.y + b.h / 2 + off.dy };
}
function rerouteEdge(tab, rec) {
  const a = nodeRectOf(tab, rec.f), b = nodeRectOf(tab, rec.t);
  if (!a || !b) return;
  const dx = b.cx - a.cx, dy = b.cy - a.cy, z = M.abs(dx) >= M.abs(dy);
  const P = (x, y) => M.round(x) + ' ' + M.round(y);
  const x1 = z ? (dx >= 0 ? a.x + a.w : a.x) : a.cx, y1 = z ? a.cy : (dy >= 0 ? a.y + a.h : a.y);
  const x2 = z ? (dx >= 0 ? b.x : b.x + b.w) : b.cx, y2 = z ? b.cy : (dy >= 0 ? b.y : b.y + b.h);
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  SA(rec.e, 'd', z ? 'M' + P(x1, y1) + 'L' + P(mx, y1) + 'L' + P(mx, y2) + 'L' + P(x2, y2) : 'M' + P(x1, y1) + 'L' + P(x1, my) + 'L' + P(x2, my) + 'L' + P(x2, y2));
  FE(rec.lb, (l) => SA(l.e, 'transform', 'translate(' + (M.round(mx) - l.ox).toFixed(1) + ',' + (M.round(my) - l.oy).toFixed(1) + ')'));
}
function rerouteNode(tab, id) {
  if (!edgesByTabNode.has(tab)) indexTabDom(tab);
  const m = edgesByTabNode.get(tab);
  if (m && m.has(id)) FE(m.get(id), (rec) => rerouteEdge(tab, rec));
  if (tab === AR && (cH() || cS() || S.selEdge)) renderHoverEdgeLabels(cH() || cS(), S.hovEdge || (S.selEdge && S.selEdge.tab === AR ? S.selEdge.f + '->' + S.selEdge.t : ''));
}
function resetLayout(tab) {
  const t = tab || S.d, s = G('svg-' + t);
  if (!s) return;
  tDg(t).clear();
  FE(Q(SN, s), (g) => RA(g, 'transform'));
  const m = edgesByTabNode.get(t);
  if (m) {
    const done = new Set();
    m.forEach((list) => FE(list, (rec) => {
      if (done.has(rec.e)) return;
      done.add(rec.e); SA(rec.e, 'd', rec.od);
      FE(rec.lb, (b) => RA(b.e, 'transform'));
    }));
  }
  lastHoverLblKey = ''; hoverLblKeys.clear();
  H(G('btn-reset-layout'), 1); syncHighlight(); showToast(I18N.toastLayoutReset);
}

function bindStageGestures(st) {
  if (!st) return null;
  let pan = { a: 0 }, drg = { a: 0 };
  const rstSpace = () => { spDn = 0; T(st, 'is-space-pan', 0); };
  const applyDrag = (d) => { SA(d.g, 'transform', 'translate(' + d.dx.toFixed(1) + ',' + d.dy.toFixed(1) + ')'); tDg(d.t).set(d.i, { dx: d.dx, dy: d.dy }); rerouteNode(d.t, d.i); };
  ON(W, 'blur', rstSpace);
  ON(D, 'keyup', (e) => { if (e.code === 'Space') rstSpace(); });
  st.addEventListener('wheel', (e) => {
    e.preventDefault();
    const s = actSvg(), c = getCam(S.d);
    if (!s || !c) return;
    const now = Date.now(), r = getRc(s), dm = e.deltaMode === 1 ? 18 : (e.deltaMode === 2 ? (r.height || 600) : 1);
    const dx = e.deltaX * dm, dy = e.deltaY * dm;
    if (e.ctrlKey || e.metaKey) return zoomBy(M.exp(clamp(dy, -120, 120) * 0.0028), e.clientX, e.clientY, 0);
    const isTrackpad = dx !== 0 || (e.deltaMode === 0 && (M.abs(e.deltaY) < 48 || !Number.isInteger(e.deltaY) || (now - ltTp < 260)));
    if (wheelMode === 'pan' || (wheelMode === 'auto' && isTrackpad)) {
      ltTp = now; if (c.raf) { W.cancelAnimationFrame(c.raf); c.raf = 0; }
      const { sc } = stageMetric(r, c.vb);
      c.vb.x += dx / sc; c.vb.y += dy / sc; c.tgt = { ...c.vb };
      scheduleCamera(S.d); releaseInteract(S.d); return;
    }
    zoomBy(M.exp(clamp(dy, -120, 120) * 0.0028), e.clientX, e.clientY, 0);
  }, { passive: false });
  ON(st, 'pointerdown', (e) => {
    const forcePan = e.button === 1 || spDn;
    if (!forcePan && e.button !== 0) return;
    if (forcePan) e.preventDefault();
    stopCam(S.d);
    const s = actSvg(); if (!s) return;
    const rc = getRc(s), ne = !forcePan ? CL(e.target, SN) : null;
    if (ne) {
      const tab = S.d, id = A(ne, 'data-node-id');
      if (id && DRAG_TABS.has(tab)) {
        const o = tDg(tab).get(id) || { dx: 0, dy: 0 };
        drg = { a: 1, t: tab, i: id, g: ne, x: e.clientX, y: e.clientY, x0: o.dx, y0: o.dy, dx: o.dx, dy: o.dy, m: 0, r: 0, rc };
        T(ne, 'is-dragging', 1);
      }
      return;
    }
    if (!forcePan && CL(e.target, EL2)) return;
    const c = getCam(S.d);
    if (c) { pan = { a: 1, m: 0, x: e.clientX, y: e.clientY, v: { ...c.vb }, rc }; T(st, 'is-grabbing', 1); }
  });
  ON(st, 'dblclick', (e) => { const id = A(CL(e.target, SN), 'data-node-id'); if (id) selectNode(S.d, id, { focus: true }); });
  ON(st, 'pointerover', (e) => {
    if (drg.a || pan.a || CC(st, 'is-interacting')) return;
    const id = A(CL(e.target, SN), 'data-node-id');
    if (id && (S.hov.tab !== S.d || S.hov.id !== id)) { S.hov = { tab: S.d, id }; return scheduleHighlight(); }
    const eg = CL(e.target, EL2);
    if (eg) { const ek = A(eg, 'data-from-id') + '->' + A(eg, 'data-to-id'); if (S.hovEdge !== ek) { S.hovEdge = ek; scheduleHighlight(); } }
  });
  ON(st, 'pointerout', (e) => {
    if (CC(st, 'is-interacting')) return;
    const nx = A(CL(e.relatedTarget, SN), 'data-node-id');
    if (cH() && nx !== cH()) { S.hov = nx ? { tab: S.d, id: nx } : { tab: '', id: '' }; scheduleHighlight(); }
    const eg = CL(e.relatedTarget, EL2), ek = eg ? A(eg, 'data-from-id') + '->' + A(eg, 'data-to-id') : '';
    if (S.hovEdge && ek !== S.hovEdge) { S.hovEdge = ek; scheduleHighlight(); }
  });
  ON(W, 'pointermove', (e) => {
    if (drg.a) {
      const c = getCam(drg.t); if (!c || !drg.rc) return;
      const dx = e.clientX - drg.x, dy = e.clientY - drg.y;
      drg.m = M.max(drg.m, M.hypot(dx, dy)); if (drg.m <= 4) return;
      T(st, 'is-grabbing', 1); T(st, 'is-interacting', 1);
      const { sc } = stageMetric(drg.rc, c.vb);
      drg.dx = drg.x0 + dx / sc; drg.dy = drg.y0 + dy / sc;
      if (!drg.r) drg.r = W.requestAnimationFrame(() => { drg.r = 0; if (drg.g) applyDrag(drg); });
      return;
    }
    if (!pan.a || !pan.rc) return;
    const c = getCam(S.d); if (!c) return;
    const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
    pan.m = M.max(pan.m, M.hypot(dx, dy));
    const { sc } = stageMetric(pan.rc, pan.v);
    c.vb.x = pan.v.x - dx / sc; c.vb.y = pan.v.y - dy / sc; c.tgt = { ...c.vb }; scheduleCamera(S.d);
  });
  const endPtr = () => {
    if (drg.a) {
      const mv = drg.m, g = drg.g;
      if (drg.r) { W.cancelAnimationFrame(drg.r); drg.r = 0; }
      if (mv > 5 && g) { applyDrag(drg); H(G('btn-reset-layout'), 0); noClick = 1; setTimeout(() => { noClick = 0; }, 0); }
      T(g, 'is-dragging', 0); T(st, 'is-grabbing', 0); T(st, 'is-interacting', 0); drg = { a: 0 }; return;
    }
    if (!pan.a) return;
    const tap = pan.m <= 5, c = getCam(S.d);
    pan = { a: 0 };
    if (c && c.pRaf) { W.cancelAnimationFrame(c.pRaf); c.pRaf = 0; }
    if (!tap && c) applyCameraTransform(S.d);
    T(st, 'is-grabbing', 0); T(st, 'is-interacting', 0);
    if (tap && (cS() || S.selEdge || S.io)) clearSelection();
  };
  ON(W, 'pointerup', endPtr); ON(W, 'pointercancel', endPtr);
  return { setSpaceDown: (on) => { spDn = on ? 1 : 0; T(st, 'is-space-pan', spDn); } };
}

function computeReach(id) {
  const up = new Set(), dn = new Set(), te = new Set();
  if (!id || !nodeById.has(id)) return { upstream: up, downstream: dn, treeEdges: te };
  const walk = (adj, out, rev) => {
    const q = [id];
    while (q.length) { const c = q.shift(); for (const x of adj.get(c) || []) if (!out.has(x) && x !== id) { out.add(x); te.add(rev ? x + '->' + c : c + '->' + x); q.push(x); } }
  };
  walk(incoming, up, 1); walk(outgoing, dn, 0);
  return { upstream: up, downstream: dn, treeEdges: te };
}
function findShortestRoute(from, to) {
  if (!from || !to || from === to) return [];
  const bfs = (dir) => {
    const q = [[from]], seen = new Set([from]);
    while (q.length) {
      const path = q.shift(), last = path[path.length - 1];
      if (last === to) return path;
      const nb = dir === 'out' ? (outgoing.get(last) || []) : (dir === 'in' ? (incoming.get(last) || []) : [].concat(outgoing.get(last) || [], incoming.get(last) || []));
      for (const n of nb) if (!seen.has(n)) { seen.add(n); q.push(path.concat(n)); }
    }
    return [];
  };
  const r1 = bfs('out'); if (r1.length) return r1;
  const r2 = bfs('in'); return r2.length ? r2 : bfs('both');
}

function renderSubLensBar(tab) {
  const bar = G('pf-hud-subbar');
  if (!bar) return;
  const d = dOf(tab);
  if (tab === 'sequence' && d && Array.isArray(d.chains) && d.chains.length > 1) {
    bar.innerHTML = '<span class="pf-filter-lbl">' + E(I18N.seqChainLbl) + '</span>' + d.chains.map((ch, idx) => '<button type="button" class="pf-sub-pill' + (idx === S.seqIdx ? ' is-active' : '') + '" data-seq-chain="' + idx + '">' + E(ch.l || ch.id) + '</button>').join('');
    H(bar, 0); return;
  }
  if (tab === 'lifecycle' && d && Array.isArray(d.machines) && d.machines.length > 1) {
    bar.innerHTML = '<span class="pf-filter-lbl">' + E(I18N.lcMachineLbl) + '</span><button type="button" class="pf-sub-pill' + (!S.lcMid ? ' is-active' : '') + '" data-lc-machine="">' + E(I18N.lcAllMachines) + '</button>'
      + d.machines.map((m) => '<button type="button" class="pf-sub-pill' + (S.lcMid === m.id ? ' is-active' : '') + '" data-lc-machine="' + E(m.id) + '">' + E(m.n) + '</button>').join('');
    H(bar, 0); return;
  }
  bar.innerHTML = ''; H(bar, 1);
}

function mountCanvasTab(tab, forceRebuild) {
  const host = Q1('[data-svg-host="' + tab + '"]');
  if (!host) return;
  const hasSvg = Boolean(Q1('svg', host));
  if (!forceRebuild && mountedTab === tab && hasSvg) {
    if (!domByTab.has(tab)) indexTabDom(tab);
    const c = getCam(tab); if (c) setZoomReadout(tab, c);
    return;
  }
  if (forceRebuild || !hasSvg) {
    const svgHtml = buildDiagramSvg(tab, DM);
    if (svgHtml) host.innerHTML = svgHtml;
    delete S.cm[tab]; edgesByTabNode.delete(tab); bRects.delete(tab); domByTab.delete(tab);
    if (tab === AR) { lastHoverLblKey = ''; hoverLblKeys.clear(); }
  }
  FE(Q('[data-svg-host]'), (el) => H(el, A(el, 'data-svg-host') !== tab));
  mountedTab = tab; renderSubLensBar(tab); invRc();
  if (!domByTab.has(tab)) indexTabDom(tab);
  getCam(tab); applyCameraTransform(tab);
}

function renderRoleLegend() {
  const g = G('pf-role-legend'), s = actSvg();
  if (!g || !s) return;
  const ct = new Map();
  FE(Q(SN, s), (n) => { const r = A(n, 'data-role'); if (r) ct.set(r, (ct.get(r) || 0) + 1); });
  const ls = Q1('.pf-role-list', g), fb = G('btn-legend-fold');
  if (!ls) return;
  if (!ct.size) return H(g, 1);
  H(g, 0);
  const lm = new Map((tree.roleLegend || []).map((r) => [r.id, r]));
  const ov = (I18N.diagRoleLabels && I18N.diagRoleLabels[S.d]) || {};
  const labelOf = (id) => ov[id] || lm.get(id)?.label || (I18N.roles && I18N.roles[id]) || id;
  if (fb) {
    const hf = Boolean(S.rf && ct.has(S.rf));
    fb.innerHTML = hf ? E(I18N.legendLabel) + ': ' + E(labelOf(S.rf)) + ' <span data-clear-rf="1">x</span>' : E(I18N.legendLabel) + ' (' + ct.size + ')';
    T(g, 'has-filter', hf);
  }
  ls.innerHTML = [...ct.entries()].map(([id, cnt]) => '<button type="button" class="pf-role-chip' + (S.rf === id ? ' is-active' : '') + '" data-role-filter="' + E(id) + '" data-role="' + E(id) + '"><svg class="pf-ico" viewBox="0 0 16 16"><use href="#pf-ico-' + E(lm.get(id)?.icon || id) + '"/></svg><span>' + E(labelOf(id)) + '</span><strong>' + cnt + '</strong></button>').join('');
}

function syncDockCapabilities() {
  const tab = S.d, ia = tab === AR, s = actSvg();
  H(G('btn-reach-mode'), !ia); H(G('btn-route-mode'), !ia); H(G('btn-edge-mode'), !EDGE_TABS.has(tab));
  ${hasDiff ? "const bO = G('btn-only-diff'); H(bO, !DM.hasActiveDiff || !CC(s, 'has-diff')); T(bO, 'is-active', S.od);" : ''}
  H(G('btn-reset-layout'), !DRAG_TABS.has(tab) || !tDg(tab).size);
  const z = G('btn-zoom-selected'); if (z) z.disabled = !cS();
  T(G('btn-reach-mode'), 'is-active', S.re);
  T(G('btn-route-mode'), 'is-active', S.rm);
  T(G('btn-edge-mode'), 'is-active', S.ef);
  const elbl = G('edge-mode-lbl'); if (elbl) elbl.textContent = S.ef ? I18N.dockEdgesFocus : I18N.dockEdgesStd;
  renderRoleLegend();
}

function scheduleHighlight() { if (!hlRaf) hlRaf = W.requestAnimationFrame(() => { hlRaf = 0; syncHighlight(); }); }
function syncHoverLblActive(layer, ek) {
  FE(Q('.svg-edge-lbl', layer), (g) => T(g, 'is-active', !ek || (A(g, 'data-from-id') + '->' + A(g, 'data-to-id')) === ek));
}
function renderHoverEdgeLabels(hl, ek) {
  const layer = domByTab.get(AR)?.hoverLayer;
  if (!layer) return;
  const clr = () => { if (lastHoverLblKey || hoverLblKeys.size) { layer.innerHTML = ''; lastHoverLblKey = ''; hoverLblKeys.clear(); } };
  if (!hl && !ek) return clr();
  if (!hl && ek && hoverLblKeys.has(ek)) return syncHoverLblActive(layer, ek);
  const cands = [], used = [], seen = new Set();
  const pushEdge = (e) => {
    if (!e || !e.l) return;
    const k = e.fromId + '->' + e.toId;
    if (seen.has(k)) return;
    seen.add(k);
    if (!tree.edgeLabelsDeferred && e.lb) { used.push({ x: e.lb[0], y: e.lb[1], w: e.lb[2], h: e.lb[3] }); return; }
    cands.push(e);
  };
  if (hl) FE(edges, (e) => { if (e.fromId === hl || e.toId === hl) pushEdge(e); });
  if (ek && !seen.has(ek) && archEdgeMap.has(ek)) pushEdge(archEdgeMap.get(ek));
  const picked = cands.slice(0, 12);
  if (!picked.length) return clr();
  const dg = tDg(AR);
  const setKey = picked.map((e) => {
    const df = dg.get(e.fromId), dt = dg.get(e.toId);
    return e.fromId + '->' + e.toId + (df ? '@' + df.dx.toFixed(0) + ',' + df.dy.toFixed(0) : '') + (dt ? '#' + dt.dx.toFixed(0) + ',' + dt.dy.toFixed(0) : '');
  }).join('|');
  if (setKey === lastHoverLblKey) return syncHoverLblActive(layer, ek);
  lastHoverLblKey = setKey; hoverLblKeys.clear();
  const ov = (a, b) => a.x < b.x + b.w + 4 && a.x + a.w + 4 > b.x && a.y < b.y + b.h + 4 && a.y + a.h + 4 > b.y;
  const offs = [[0, 0], [0, -21], [0, 21], [0, -42], [0, 42], [28, 0], [-28, 0]];
  let out = '';
  for (const e of picked) {
    const a = nodeRectOf(AR, e.fromId), b = nodeRectOf(AR, e.toId), live = dg.has(e.fromId) || dg.has(e.toId) || !e.lp;
    if (live && (!a || !b)) continue;
    const cx = live ? (a.cx + b.cx) / 2 : e.lp[0], cy = live ? (a.cy + b.cy) / 2 : e.lp[1];
    let w = 0; for (const ch of String(e.l)) w += ch.charCodeAt(0) > 127 ? 10.8 : 6.4;
    const pw = M.max(42, M.min(184, M.ceil(w) + 18)), ph = 18;
    let box = { x: M.round(cx - pw / 2), y: M.round(cy - ph / 2), w: pw, h: ph };
    for (const [ox, oy] of offs) {
      const cand = { x: M.round(cx + ox - pw / 2), y: M.round(cy + oy - ph / 2), w: pw, h: ph };
      if (!used.some((u) => ov(cand, u))) { box = cand; break; }
    }
    used.push(box);
    const k = e.fromId + '->' + e.toId; hoverLblKeys.add(k);
    out += '<g class="svg-edge-lbl is-hover-lbl' + (!ek || k === ek ? ' is-active' : '') + '" data-from-id="' + E(e.fromId) + '" data-to-id="' + E(e.toId) + '"><title>' + E(e.l) + '</title>' + svgRect(box.x, box.y, box.w, box.h, 4, 'svg-edge-pill') + svgText(M.round(box.x + box.w / 2), M.round(box.y + box.h / 2 + 3.5), 'svg-edge-pill-txt', e.l, ' text-anchor="middle"') + '</g>';
  }
  layer.innerHTML = out;
}
function syncHighlight() {
  const s = actSvg(); if (!s) return;
  if (!domByTab.has(S.d)) indexTabDom(S.d);
  const idx = domByTab.get(S.d) || { nodeEls: [], edgeEls: [], labelEls: [] };
  T(s, 'is-edges-focus', EDGE_TABS.has(S.d) && S.ef);
  const st = G('route-status-text'), sid = cS(), hid = cH();
  const ek = S.hovEdge || (S.selEdge && S.selEdge.tab === S.d ? S.selEdge.f + '->' + S.selEdge.t : '');
  const ep = ek ? ek.split('->') : [], hl = hid || sid;
  if (S.d !== AR) {
    const nb = new Set(ep), rm = new Map();
    let info = '';
    FE(idx.nodeEls, (n) => { rm.set(n.id, n.role); });
    FE(idx.edgeEls, (p) => {
      const h = (ek && p.k === ek) || (hl && (p.f === hl || p.t === hl));
      const rfDim = S.rf && rm.get(p.f) !== S.rf && rm.get(p.t) !== S.rf;
      if (h) { nb.add(p.f); nb.add(p.t); }
      T(p.el, 'is-active', h); T(p.el, 'is-dim', rfDim || ((hl || ek) && !h));
    });
    FE(idx.labelEls, (l) => {
      const h = (ek && l.k === ek) || (hl && (l.f === hl || l.t === hl));
      T(l.el, 'is-active', h); T(l.el, 'is-dim', (hl || ek) && !h);
    });
    FE(idx.nodeEls, (n) => {
      const isS = n.id === sid, isH = n.id === hid, rfDim = S.rf && n.role !== S.rf;
      if (n.id === hl) info = (n.title || n.id) + (n.meta ? ' · ' + n.meta : '');
      T(n.el, 'is-selected', isS); T(n.el, 'is-hover', isH); T(n.el, 'is-upstream', !isS && !isH && nb.has(n.id));
      T(n.el, 'is-dim', rfDim || ((hl || ek) && !isS && !isH && !nb.has(n.id)));
    });
    if (st) {
      const d = dOf(S.d), sum = !info && !ek && d && d.sum ? d.sum : '';
      st.textContent = info ? (hid ? I18N.statusPreview : I18N.statusFocus) + info : (sum || I18N.statusIdleSimple);
    }
    return;
  }
  const useMulti = Boolean(S.re && sid && (!hid || hid === sid));
  const tr = Boolean(hl);
  const rc = !tr ? { upstream: new Set(), downstream: new Set(), treeEdges: new Set() }
    : (useMulti ? computeReach(hl) : { upstream: new Set(incoming.get(hl) || []), downstream: new Set(outgoing.get(hl) || []), treeEdges: new Set() });
  const rs = new Set(S.rp), rp = new Set();
  for (let i = 0; i < S.rp.length - 1; i += 1) { rp.add(S.rp[i] + '->' + S.rp[i + 1]); rp.add(S.rp[i + 1] + '->' + S.rp[i]); }
  const has = rs.size > 0 || tr || Boolean(ek);
  FE(idx.nodeEls, (it) => {
    const i = it.id, n = nodeById.get(i), isS = i === sid, isH = i === hid, isR = rs.has(i);
    const isU = rc.upstream.has(i) || ep[0] === i, isD = rc.downstream.has(i) || ep[1] === i;
    const rfDim = S.rf && n && (n.role || 'core') !== S.rf;
    const odDim = S.od && n && n.diffState === 'context';
    T(it.el, 'is-selected', isS); T(it.el, 'is-hover', isH); T(it.el, 'is-route', isR);
    T(it.el, 'is-upstream', !isR && isU); T(it.el, 'is-downstream', !isR && isD);
    T(it.el, 'is-dim', rfDim || odDim || (has && !isS && !isH && !isR && !isU && !isD));
  });
  FE(idx.edgeEls, (p) => {
    const isR = rp.has(p.k);
    const directHit = tr && (p.f === hl || p.t === hl);
    const isA = !rs.size && ((ek && p.k === ek) || directHit);
    const isI = !rs.size && useMulti && !isA && rc.treeEdges.has(p.k);
    const fn = nodeById.get(p.f), tn = nodeById.get(p.t), rfDim = S.rf && fn && tn && (fn.role || 'core') !== S.rf && (tn.role || 'core') !== S.rf;
    T(p.el, 'is-route', isR); T(p.el, 'is-active', !isR && isA); T(p.el, 'is-indirect', !isR && !isA && isI); T(p.el, 'is-dim', rfDim || (has && !isR && !isA && !isI));
  });
  FE(idx.labelEls, (l) => {
    const isA = (ek && l.k === ek) || (hl && (l.f === hl || l.t === hl));
    T(l.el, 'is-active', isA); T(l.el, 'is-dim', has && !isA);
  });
  renderHoverEdgeLabels(hl, ek);
  if (!st) return;
  if (S.rm) {
    st.textContent = !S.rs ? I18N.statusRoutePickStart : (!S.rn ? fmt(I18N.statusRoutePickEnd, S.rs) : (S.rp.length ? fmt(I18N.statusRouteFound, S.rp.length - 1, S.rp.join('->')) : I18N.statusRouteNone));
  } else if (ek) {
    const eo = archEdgeMap.get(ek);
    st.textContent = I18N.statusEdge + ek + (eo && eo.l ? ' · ' + eo.l : '');
  } else if (hl && nodeById.has(hl)) {
    st.textContent = (hid ? I18N.statusPreview : I18N.statusFocus) + nodeById.get(hl).title + ' (' + I18N.inShort + ' ' + rc.upstream.size + ' · ' + I18N.outShort + ' ' + rc.downstream.size + ')';
  } else {
    st.textContent = I18N.statusIdle;
  }
}

function buildStandaloneSvgMarkup() {
  const s = actSvg(); if (!s) return '';
  const cam = getCam(S.d), v = cam ? { ...cam.vb } : parseVb(A(s, 'viewBox'));
  const cs = getComputedStyle(DE), c = s.cloneNode(true);
  const ns = (t) => D.createElementNS('http://www.w3.org/2000/svg', t);
  const bg = ns('rect'), st = ns('style'), sd = Q1('#pf-svg-defs>defs');
  RA(Q1('.svg-world', c), 'transform');
  SA(c, 'xmlns', 'http://www.w3.org/2000/svg');
  SA(c, 'viewBox', fmtVb(v));
  SA(bg, 'x', v.x); SA(bg, 'y', v.y); SA(bg, 'width', v.w); SA(bg, 'height', v.h);
  SA(bg, 'fill', cs.getPropertyValue('--pf-bg').trim() || '#EAF0F6');
  c.prepend(st, bg); if (sd) c.insertBefore(sd.cloneNode(true), bg);
  st.textContent = ':root{' + [...cs].filter((k) => k.startsWith('--')).map((k) => k + ':' + cs.getPropertyValue(k).trim()).join(';') + '}\\n' + ((Q1('style') || {}).textContent || '');
  return c.outerHTML;
}
function downloadBlob(blob, fileName, msg) {
  const u = URL.createObjectURL(blob), a = CE('a');
  a.href = u; a.download = fileName; D.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
  showToast(msg);
}
function exportSvg() {
  const raw = buildStandaloneSvgMarkup();
  if (!raw) return showToast(I18N.toastNeedCanvas);
  downloadBlob(new Blob([raw], { type: 'image/svg+xml;charset=utf-8' }), (DM.repoName || 'studio') + '-' + S.d + '.svg', I18N.toastExportSvg);
}
function exportPng() {
  const s = actSvg(), raw = buildStandaloneSvgMarkup();
  if (!s || !raw) return showToast(I18N.toastNeedCanvas);
  const onErr = (u) => { if (u) URL.revokeObjectURL(u); showToast(I18N.toastPngFallback); };
  try {
    const cam = getCam(S.d), v = cam ? cam.vb : parseVb(A(s, 'viewBox'));
    const w = M.min(4096, M.max(800, M.round(v.w * 2))), h = M.min(4096, M.max(500, M.round(v.h * 2)));
    const im = new Image(), u = URL.createObjectURL(new Blob([raw], { type: 'image/svg+xml;charset=utf-8' }));
    im.onload = () => {
      try {
        const cv = CE('canvas'); cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = getComputedStyle(DE).getPropertyValue('--pf-bg').trim() || '#EAF0F6';
        ctx.fillRect(0, 0, w, h); ctx.drawImage(im, 0, 0, w, h);
        cv.toBlob((blob) => { URL.revokeObjectURL(u); blob ? downloadBlob(blob, (DM.repoName || 'studio') + '-' + S.d + '-2x.png', I18N.toastExportPng) : onErr(); });
      } catch { onErr(u); }
    };
    im.onerror = () => onErr(u);
    im.src = u;
  } catch { onErr(); }
}
const camCtrl = bindStageGestures(STG());
ON(W, 'resize', () => { invRc(); if (S.cm[S.d]) applyCameraTransform(S.d); });`
}
