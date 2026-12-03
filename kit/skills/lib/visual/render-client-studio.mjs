/**
 * visual/render-client-studio.mjs —— 可读、可语法验真的 Spatial Studio 交互层运行时构建器。
 *
 * 覆盖：
 * - 全 10 镜头 + Churn 热点 + 任意点击边的统一 6 段式右侧 Inspector 抽屉与按图定制 AI 提问意图；
 * - ⌘K 命令面板、上下文同步 Walkthrough 导览、`?` 快捷键帮助、浅/深色切换持久化 `localStorage`；
 * - Direction B 变更蓝图实时筛选/域 Tab/4 态胶囊/一键复制/折叠展开、划词浮窗提问 + `file://` 剪贴板回退；
 * - `?from=` 严格白名单校验、URL Hash 深链历史（`Alt+←`）与原型切换/并排对比。
 */

export const SAFE_FROM_BRIEF_RE_SRC = '^[a-z0-9\\u4e00-\\u9fa5._-]{1,80}$'

export function buildClientStudioScript({
  isBrief = true,
  showProto = true,
  hasDiff = true,
  hasWalkthrough = true,
} = {}) {
  return `
const CP_ICO = '<svg class="pf-ico" viewBox="0 0 16 16"><rect x="5" y="5" width="8" height="8" rx="1"/><path d="M3 11V3h8"/></svg>';
const SAFE_FROM_RE = /${SAFE_FROM_BRIEF_RE_SRC}/;
const validFromKey = (raw) => { const s = String(raw || '').trim(); return s && !s.includes('..') && SAFE_FROM_RE.test(s) ? s : ''; };
const isRelPath = (s) => { const p = String(s || '').trim(); return Boolean(p && p !== '.' && !/\\s/.test(p) && (p.includes('/') || /\\.[a-z0-9]{1,8}$/i.test(p))); };
let toastTimer = 0, noHash = 0, cmdkReady = 0, lastExcerpt = '', inWalk = 0;

function setTheme(pref) {
  const mode = pref === 'light' || pref === 'dark' ? pref : 'auto';
  const resolved = mode === 'auto' ? (W.matchMedia && W.matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light') : mode;
  SA(DE, 'data-theme', resolved);
  try { localStorage.setItem('pf-visual-theme', mode); } catch {}
}
try { setTheme(localStorage.getItem('pf-visual-theme') || 'auto'); } catch { setTheme('auto'); }
ON('btn-theme', 'click', () => setTheme(A(DE, 'data-theme') === 'dark' ? 'light' : 'dark'));

function showToast(msg) {
  const el = G('pf-toast'); if (!el) return;
  el.innerHTML = '<span class="pf-toast-dot"></span><span>' + E(msg) + '</span>';
  H(el, 0); clearTimeout(toastTimer); toastTimer = setTimeout(() => H(el, 1), 2200);
}
function flashCopied(btn, span) {
  if (!btn) return;
  const target = span || btn, orig = target.innerHTML;
  T(btn, 'is-copied', 1); target.textContent = I18N.toastCopied || 'Copied';
  clearTimeout(btn._ct); btn._ct = setTimeout(() => { T(btn, 'is-copied', 0); target.innerHTML = orig; }, 1600);
}
function openClipboardFallback(text) {
  const box = G('clipboard-fallback'), area = G('clipboard-fallback-text');
  if (!box || !area) return;
  area.value = text; H(box, 0); area.focus(); area.select(); showToast(I18N.toastCopyFallback);
}
function copyText(text, msg) {
  const val = String(text || ''), toastMsg = msg || I18N.toastCopied;
  const fallback = () => {
    try {
      const ta = CE('textarea'); ta.value = val; ta.style.cssText = 'position:fixed;opacity:0';
      D.body.appendChild(ta); ta.select();
      const ok = D.execCommand && D.execCommand('copy');
      ta.remove(); if (ok) { showToast(toastMsg); return 1; }
    } catch {}
    openClipboardFallback(val); return 0;
  };
  return navigator.clipboard && navigator.clipboard.writeText
    ? navigator.clipboard.writeText(val).then(() => (showToast(toastMsg), 1)).catch(fallback)
    : Promise.resolve(fallback());
}

${isBrief ? `
(function initParentBar() {
  const bar = G('pf-parent-bar'), lk = G('pf-parent-link');
  if (!bar || !lk) return;
  let href = DM.parentBriefHref || '', fromKey = '';
  try {
    const f = validFromKey(new URLSearchParams(W.location.search || '').get('from'));
    if (f) { fromKey = f; href = './' + encodeURIComponent(f) + '.html'; }
  } catch {}
  if (href && /^\\.\\/[^/\\\\:]+\\.html$/i.test(href)) { SA(lk, 'href', href); H(bar, 0); }
  if (fromKey) {
    FE(Q('[data-sib-key]', bar), (el) => {
      const sk = validFromKey(A(el, 'data-sib-key'));
      if (sk) SA(el, 'href', './' + encodeURIComponent(sk) + '.html?from=' + encodeURIComponent(fromKey));
    });
  }
})();` : ''}

function intentsForTab(tab) {
  const map = I18N.intents || {};
  const list = map[tab] || map.architecture || [['boundary', 'Explain', 'Explain this item']];
  if (!list.some((c) => c[0] === S.ai)) S.ai = list[0][0];
  return list;
}
function jumpItem(tab, id, label, meta) { return { tab, id, label: label || id, meta: meta || '' }; }
function cpItem(text, isDoc) { return { text, copy: text, ...(isDoc ? { isDoc: 1 } : {}) }; }

function getInspectorSpec(tab, id) {
  const dl = I18N.diffLabels || {};
  const archSpec = (f, st) => {
    const r = computeReach(f.id);
    const up = [...new Set(incoming.get(f.id) || [])], dn = [...new Set(outgoing.get(f.id) || [])];
    const paths = [...new Set([].concat(f.entrypoints || [], f.modules || []))].filter(isRelPath).slice(0, 8);
    const mc = f.modules?.length || 0;
    const ds = f.diffState || 'context';
    return {
      tab: st, id: f.id, title: f.title || f.id, desc: f.description || (f.domainTitle || f.domain || ''),
      pill: dl[ds] || ds, pillCls: ds !== 'context' ? 'pf-pill-' + ds : '',
      diffState: ds, changeDetail: f.changeDetail || null,
      impactReasons: Array.isArray(f.impactPath) && f.impactPath.length > 1 ? [f.impactPath.join(' -> ')] : [],
      metrics: [[f.fanIn || 0, I18N.inspFanIn], [f.fanOut || 0, I18N.inspFanOut], [f.inCycle ? I18N.inCycle : I18N.noCycle, I18N.cycleLbl, Boolean(f.inCycle)], [f.churnCommits || mc, f.churnCommits ? I18N.commitsLbl : I18N.filesLbl]],
      uT: I18N.inspUpstream + ' (' + up.length + ' · ' + r.upstream.size + ')',
      uI: up.map((x) => jumpItem(st, x, nodeById.get(x)?.title || x, x)),
      dT: I18N.inspDownstream + ' (' + dn.length + ' · ' + r.downstream.size + ')',
      dI: dn.map((x) => jumpItem(st, x, nodeById.get(x)?.title || x, x)),
      aT: I18N.inspAnchors, an: paths.map((p) => cpItem(p)),
      cycleWarn: f.inCycle && f.cycleMembers?.length ? f.cycleMembers.join(' -> ') : '',
      reachCount: r.upstream.size + r.downstream.size, archHitId: st === AR ? '' : f.id, bpId: f.id,
    };
  };
  if (tab === AR) { const f = nodeById.get(id); return f ? archSpec(f, AR) : null; }
  const d = dOf(tab); if (!d) return null;
  const activeChain = tab === 'sequence' && Array.isArray(d.chains) ? (d.chains[S.seqIdx] || d.chains[0]) : d;
  const ns = activeChain.nodes || [], ix = ns.findIndex((x) => x.id === id), n = ns[ix];
  if (!n) return null;
  const nm = new Map(ns.map((x) => [x.id, x])), lb = (x) => joinLines(nm.get(x)?.t) || nodeById.get(x)?.title || x;
  const es = activeChain.edges || [], iE = es.filter((e) => e.t === id), oE = es.filter((e) => e.f === id);
  const pv = ns[ix - 1], nx = ns[ix + 1], nt = joinLines(n.t) || n.id;
  const pa = (s) => (isRelPath(s) ? [cpItem(s)] : []);
  if (tab === 'workflow') {
    const f = nodeById.get(id);
    const uI = iE.map((e) => jumpItem(tab, e.f, lb(e.f), e.l || (e.bk ? I18N.inspBackEdge : '')));
    const dI = oE.map((e) => jumpItem(tab, e.t, lb(e.t), e.l || (e.bk ? I18N.inspBackEdge : '')));
    if (f) {
      const ds = f.diffState || 'context';
      const paths = [...new Set([].concat(f.entrypoints || [], f.modules || []))].filter(isRelPath).slice(0, 8);
      const extraArch = [...new Set([].concat(incoming.get(f.id) || [], outgoing.get(f.id) || []))].filter((x) => !nm.has(x));
      return {
        tab, id: f.id, title: f.title || nt, desc: f.description || joinLines(n.s),
        pill: ds !== 'context' ? (dl[ds] || ds) : I18N.inspFlow, pillCls: ds !== 'context' ? 'pf-pill-' + ds : '',
        diffState: ds, changeDetail: f.changeDetail || null,
        impactReasons: Array.isArray(f.impactPath) && f.impactPath.length > 1 ? [f.impactPath.join(' -> ')] : [],
        metrics: [[iE.length, I18N.inShort], [oE.length, I18N.outShort], [f.inCycle ? I18N.inCycle : I18N.noCycle, I18N.cycleLbl, Boolean(f.inCycle)], [f.churnCommits || (f.modules?.length || 0), f.churnCommits ? I18N.commitsLbl : I18N.filesLbl]],
        uT: I18N.inspUpstream + ' (' + uI.length + ')', uI,
        dT: I18N.inspDownstream + ' (' + dI.length + ')', dI,
        extraRelSec: extraArch.length ? { title: (I18N.inspArchDeps || I18N.inspJumpArch) + ' (' + extraArch.length + ')', items: extraArch.map((x) => jumpItem(AR, x, nodeById.get(x)?.title || x, x)) } : null,
        aT: I18N.inspAnchors, an: (paths.length ? paths.map((p) => cpItem(p)) : pa(id)),
        cycleWarn: f.inCycle && f.cycleMembers?.length ? f.cycleMembers.join(' -> ') : '',
        archHitId: f.id, bpId: f.id,
      };
    }
    return { tab, id, title: nt, desc: joinLines(n.s), pill: I18N.inspFlow, metrics: [[iE.length, I18N.inShort], [oE.length, I18N.outShort]], uT: I18N.inspUpstream + ' (' + uI.length + ')', uI, dT: I18N.inspDownstream + ' (' + dI.length + ')', dI, aT: I18N.inspAnchors, an: pa(id) };
  }
  if (tab === 'tree') {
    const fp = n.fp || n.id, ks = ns.filter((x) => x.p === n.id);
    return { tab, id, title: nt, desc: fp, pill: n.lf ? (I18N.diagRoleLabels.tree?.core || I18N.filesLbl) : (I18N.diagRoleLabels.tree?.entry || I18N.inspItems), metrics: [[n.fc || 0, I18N.filesLbl], [ks.length, I18N.inspItems]], uT: I18N.inspUpstream, uI: n.p && nm.get(n.p) ? [jumpItem(tab, n.p, lb(n.p), '')] : [], dT: I18N.inspDownstream, dI: ks.map((c) => jumpItem(tab, c.id, lb(c.id), c.fc ? String(c.fc) : '')), aT: I18N.inspAnchors, an: pa(fp) };
  }
  if (tab === 'erd') {
    const fl = n.aflds || n.flds || [];
    return { tab, id, title: nt, desc: n.src || '', pill: I18N.inspErd, metrics: [[fl.length, I18N.inspFields], [oE.length, I18N.inspFk], [iE.length, I18N.inspRef]], uT: I18N.inspUpstream, uI: oE.map((e) => jumpItem(tab, e.t, lb(e.t), e.c || e.l || I18N.inspFk)), dT: I18N.inspDownstream, dI: iE.map((e) => jumpItem(tab, e.f, lb(e.f), e.c || e.l || I18N.inspRef)), aT: I18N.inspAnchors, an: pa(n.src), detailSec: fl.length ? { title: I18N.inspFields + ' (' + fl.length + ')', items: fl.map((x) => ({ text: x })) } : null };
  }
  if (tab === 'class') {
    const ck = n.k || 'class';
    return { tab, id, title: nt, desc: n.src || '', pill: (I18N.classKinds && I18N.classKinds[ck]) || ck, metrics: [[oE.length, I18N.inspBase], [iE.length, I18N.inspSub]], uT: I18N.inspUpstream, uI: oE.map((e) => jumpItem(tab, e.t, lb(e.t), e.l || e.k || '')), dT: I18N.inspDownstream, dI: iE.map((e) => jumpItem(tab, e.f, lb(e.f), e.l || e.k || '')), aT: I18N.inspAnchors, an: pa(n.src) };
  }
  if (tab === 'sequence') {
    const ms = activeChain.messages || [], ic = ms.filter((m) => m.t === id), oc = ms.filter((m) => m.f === id), al = ms.filter((m) => m.f === id || m.t === id);
    return { tab, id, title: nt, desc: n.src || id, pill: I18N.inspParticipant, metrics: [[ic.length, I18N.inShort], [oc.length, I18N.outShort], [al.length, I18N.inspHops]], uT: I18N.inspUpstream, uI: ic.map((m) => jumpItem(tab, m.f, lb(m.f), '#' + (m.hp || ''))), dT: I18N.inspDownstream, dI: oc.map((m) => jumpItem(tab, m.t, lb(m.t), '#' + (m.hp || ''))), aT: I18N.inspAnchors, an: pa(n.src || id), detailSec: al.length ? { title: I18N.inspSteps + ' (' + al.length + ')', items: al.map((m, i) => ({ text: '#' + (m.hp || i + 1) + ' ' + lb(m.f) + ' -> ' + lb(m.t) + (m.l ? ': ' + m.l : '') })) } : null };
  }
  if (tab === 'lifecycle') {
    return { tab, id, title: nt, desc: n.src || '', pill: n.sp ? (I18N.diagRoleLabels.lifecycle?.service || I18N.inspFlow) : (I18N.diagRoleLabels.lifecycle?.gate || I18N.inspFlow), metrics: [[iE.length, I18N.inShort], [oE.length, I18N.outShort]], uT: I18N.inspUpstream, uI: iE.map((e) => jumpItem(tab, e.f, lb(e.f), e.l || '')), dT: I18N.inspDownstream, dI: oE.map((e) => jumpItem(tab, e.t, lb(e.t), e.l || '')), aT: I18N.inspAnchors, an: pa(n.src) };
  }
  if (tab === 'dataflow') {
    return { tab, id, title: nt, desc: n.src || '', pill: I18N.inspStagePrefix + ((n.si || 0) + 1), metrics: [[iE.length, I18N.inShort], [oE.length, I18N.outShort]], uT: I18N.inspUpstream, uI: iE.map((e) => jumpItem(tab, e.f, lb(e.f), '')), dT: I18N.inspDownstream, dI: oE.map((e) => jumpItem(tab, e.t, lb(e.t), '')), aT: I18N.inspAnchors, an: pa(n.src) };
  }
  if (tab === 'timeline') {
    const cl = d.md === 'changelog-fallback', details = [n.sha ? { text: I18N.inspCommitPrefix + n.sha, copy: n.sha } : null, n.dt ? { text: I18N.inspDatePrefix + n.dt } : null, n.sub ? { text: n.sub } : null, d.sum ? { text: d.sum } : null].filter(Boolean);
    return { tab, id, title: nt, desc: (n.dt || '') + (n.sha ? ' · ' + n.sha : ''), pill: n.k === 'tag' ? I18N.inspTag : I18N.inspMilestone, metrics: [[ix + 1, '#'], [ns.length, I18N.inspShown], [d.tot || ns.length, I18N.inspTotal]], uT: I18N.inspUpstream, uI: pv ? [jumpItem(tab, pv.id, lb(pv.id), pv.dt || '')] : [], dT: I18N.inspDownstream, dI: nx ? [jumpItem(tab, nx.id, lb(nx.id), nx.dt || '')] : [], aT: I18N.inspAnchors, an: [], detailSec: details.length ? { title: cl ? I18N.inspReleaseInfo : I18N.inspCommitInfo, items: details } : null };
  }
  if (tab === 'waterfall') {
    const pc = d.totalMs ? M.round(((n.ms || 0) / d.totalMs) * 100) : 0;
    return { tab, id, title: nt, desc: d.totalMs + 'ms · ' + pc + '%', pill: I18N.inspSpan, metrics: [[(n.st || 0) + 'ms', I18N.inspStart], [n.ms + 'ms', I18N.inspDur], [n.en + 'ms', I18N.inspEnd], [pc + '%', '%']], uT: I18N.inspUpstream, uI: pv ? [jumpItem(tab, pv.id, lb(pv.id), pv.ms + 'ms')] : [], dT: I18N.inspDownstream, dI: nx ? [jumpItem(tab, nx.id, lb(nx.id), nx.ms + 'ms')] : [], aT: I18N.inspAnchors, an: [] };
  }
  if (tab === 'churn-hotspots') {
    return { tab, id, title: n.t, desc: n.dm || '', pill: n.cyc ? I18N.churnCycleBadge : I18N.inspHotspot, pillCls: n.cyc ? 'pf-pill-removed' : '', metrics: [[n.ch, I18N.commitsLbl], [n.loc, I18N.inspLoc], [n.fi, I18N.inspFanIn], [n.fo, I18N.inspFanOut]], uT: I18N.inspUpstream, uI: pv ? [jumpItem(tab, pv.id, pv.t, pv.ch + '')] : [], dT: I18N.inspDownstream, dI: nx ? [jumpItem(tab, nx.id, nx.t, nx.ch + '')] : [], aT: I18N.inspAnchors, an: pa(n.id) };
  }
  return null;
}

function getEdgeInspectorSpec(tab, f, t) {
  const d = dOf(tab);
  const seqCh = tab === 'sequence' && Array.isArray(d?.chains) && d.chains.length > 0 ? (d.chains[S.seqIdx] || d.chains[0]) : null;
  const es = tab === AR ? edges : (seqCh ? (seqCh.messages || []) : (d?.edges || d?.messages || []));
  const eg = es.find((e) => (e.fromId || e.f) === f && (e.toId || e.t) === t);
  const ndList = seqCh ? (seqCh.nodes || []) : (d?.nodes || []);
  const ndMap = new Map(ndList.map((x) => [x.id, joinLines(x.t) || x.id]));
  const nameOf = (x) => (tab === AR && nodeById.get(x) ? nodeById.get(x).title : (ndMap.get(x) || x));
  const esLbl = eg?.edgeState && I18N.diffLabels ? (I18N.diffLabels[eg.edgeState] || eg.edgeState) : '';
  const rf = Array.isArray(tree.refFiles) ? tree.refFiles : [];
  const refs = (Array.isArray(eg?.refs) ? eg.refs : []).map((r) => (Array.isArray(r) && rf[r[0]] && rf[r[1]] ? rf[r[0]] + ' -> ' + rf[r[1]] : String(r || ''))).filter(Boolean);
  return {
    tab, id: f + '->' + t, title: eg?.l || I18N.inspEdge, desc: nameOf(f) + ' -> ' + nameOf(t),
    pill: eg?.bk ? I18N.inspBackEdge : (esLbl || I18N.inspEdge),
    metrics: [[eg?.bk ? 1 : 0, I18N.inspBackEdge, Boolean(eg?.bk)], [refs.length || 1, refs.length ? I18N.inspCalls : I18N.inspEdge]],
    uT: I18N.inspFrom, uI: [jumpItem(tab, f, nameOf(f), f)],
    dT: I18N.inspTo, dI: [jumpItem(tab, t, nameOf(t), t)],
    aT: I18N.inspAnchors, an: refs.map((r) => cpItem(r)),
  };
}

function buildDiagramContext(tab, id, intentKey, excerpt) {
  const sp = id ? getInspectorSpec(tab, id) : null;
  const cs = intentsForTab(tab), pick = cs.find((c) => c[0] === intentKey) || cs[0];
  const jn = (ls) => (ls && ls.length ? ls.slice(0, 5).map((x) => x.label).join(', ') : I18N.noneText);
  return [
    (DM.title || 'Visual Studio') + ' [' + (S.v === 'brief' ? 'blueprint' : tab) + ']',
    sp ? sp.title + ' (' + sp.id + ') [' + sp.pill + ']' : I18N.inspGlobalView,
    sp ? I18N.inspUpstream + ': [' + jn(sp.uI) + '] | ' + I18N.inspDownstream + ': [' + jn(sp.dI) + ']' : '',
    sp?.an?.length ? I18N.inspAnchors + ': ' + sp.an.slice(0, 5).map((a) => a.copy || a.text).join(', ') : '',
    S.rp.length ? I18N.inspPathPrefix + S.rp.join(' -> ') : '',
    excerpt ? I18N.inspExcerptPrefix + excerpt : '',
    '[' + pick[1] + '] ' + pick[2],
  ].filter(Boolean).join('\\n');
}

function renderInspector() {
  const p = G('pf-inspector'), h = G('passport-content');
  if (!p || !h) return;
  const tab = S.d, id = cS();
  const sp = S.io ? (id ? getInspectorSpec(tab, id) : (S.selEdge && S.selEdge.tab === tab ? getEdgeInspectorSpec(tab, S.selEdge.f, S.selEdge.t) : null)) : null;
  if (!sp) { H(p, 1); T(p, 'is-collapsed', 1); T(CL(p, '.pf-canvas-shell'), 'has-inspector', 0); invRc(); return; }
  const cs = intentsForTab(tab), ctx = buildDiagramContext(tab, id, S.ai, '');
  const dv = (c, b) => '<div class="' + c + '">' + b + '</div>';
  const bt = (c, a, l) => '<button type="button" class="' + c + '" ' + a + '>' + l + '</button>';
  const sec = (t, b) => dv('pp-section', dv('pp-sec-title', t) + b);
  const rel = (ls) => (ls && ls.length ? dv('pp-rel-list', ls.slice(0, 10).map((x) => bt('pp-jump', 'data-jump-tab="' + E(x.tab) + '" data-jump-id="' + E(x.id) + '"', '<span class="pp-jump-main">' + E(x.label) + '</span>' + (x.meta ? '<span class="pp-jump-meta">' + E(x.meta) + '</span>' : '') + '<span class="pp-jump-arr">-&gt;</span>')).join('')) : dv('pp-empty-hint', E(I18N.noneText)));
  const anc = (ls) => (ls && ls.length ? '<ul class="pp-list">' + ls.map((a) => (a.copy ? '<li>' + bt('pp-copy-row', 'data-copy-path="' + E(a.copy) + '"', '<span class="mono-path' + (a.isDoc ? ' is-doc' : '') + '">' + E(a.text) + '</span><span class="pp-copy-st">' + CP_ICO + '</span>') + '</li>' : '<li class="mono-path">' + E(a.text) + '</li>')).join('') + '</ul>' : '');
  const exActs = tab === AR
    ? bt('pf-btn-sec' + (S.re ? ' is-active' : ''), 'data-act="toggle-reach"', E(I18N.inspDownstream) + ' (' + (sp.reachCount || 0) + ')') + bt('pf-btn-sec' + (S.rm ? ' is-active' : ''), 'data-act="toggle-route"', E(I18N.inspRouteBtn || I18N.dockRoute))
    : (sp.archHitId ? bt('pf-btn-sec', 'data-jump-node="' + E(sp.archHitId) + '"', E(I18N.inspJumpArch)) : '');
  let chgHtml = '';
  const isDiff = Boolean(sp.diffState && sp.diffState !== 'context');
  if (isDiff) {
    const cd = sp.changeDetail || {}, parts = [];
    if (cd.before && cd.after) parts.push(dv('pf-diff-pair', dv('pf-before', '<span class="pf-tag-before">' + E(I18N.bpBefore) + '</span><span>' + E(cd.before) + '</span>') + dv('pf-after', '<span class="pf-tag-after">' + E(I18N.bpAfter) + '</span><span>' + E(cd.after) + '</span>')));
    else if (cd.reason) parts.push('<p class="pp-desc">' + E(cd.reason) + (cd.replacementId ? ' · ' + E(I18N.bpReplace) + E(cd.replacementId) : '') + '</p>');
    else if (cd.note) parts.push('<p class="pp-desc">' + E(cd.note) + '</p>');
    if (sp.impactReasons?.length) parts.push('<ul class="pp-note-list">' + sp.impactReasons.map((r) => '<li class="pp-impact-line">' + E(r) + '</li>').join('') + '</ul>');
    if (cd.scopeFiles?.length) parts.push(dv('pp-scope-block', anc(cd.scopeFiles.slice(0, 6).map((f) => cpItem(f)))));
    if (parts.length) chgHtml = dv('pp-section pp-change-sec', dv('pp-sec-title', E(I18N.inspChangeSec)) + parts.join(''));
  }
  const bpBtn = ${isBrief ? "isDiff ? bt('pf-btn-emph', 'data-jump-blueprint=\"' + E(sp.bpId || sp.id) + '\"', E(I18N.inspViewBlueprint)) : ''" : "''"};
  const extraRelHtml = sp.extraRelSec && sp.extraRelSec.items?.length ? sec(E(sp.extraRelSec.title), rel(sp.extraRelSec.items)) : '';
  const detailHtml = sp.detailSec && sp.detailSec.items?.length ? sec(E(sp.detailSec.title), anc(sp.detailSec.items)) : '';
  h.innerHTML = dv('pp-header', dv('pp-eyebrow', '<span class="mono-id">' + E(sp.id) + '</span>' + dv('pf-controls', '<span class="pf-pill' + (sp.pillCls ? ' ' + E(sp.pillCls) : '') + '">' + E(sp.pill) + '</span>' + bt('pf-btn-icon', 'id="pf-insp-close" data-act="close-inspector"', 'x'))) + '<h2 class="pp-title">' + E(sp.title) + '</h2>' + (sp.desc ? '<p class="pp-desc">' + E(sp.desc) + '</p>' : ''))
    + dv('pp-metrics', (sp.metrics || []).map(([v, l, w]) => dv('pp-metric', '<span class="pp-m-val' + (w ? ' is-warn' : '') + '">' + E(v) + '</span><span class="pp-m-lbl">' + E(l) + '</span>')).join(''))
    + dv('pp-actions', bt('pf-btn-emph', 'data-act="zoom-node"', E(I18N.inspCenterZoom)) + bpBtn + exActs) + chgHtml
    + (sp.cycleWarn ? sec(E(I18N.cycleLbl), dv('mono-path', E(sp.cycleWarn))) : '')
    + sec(E(sp.uT), rel(sp.uI)) + sec(E(sp.dT), rel(sp.dI)) + extraRelHtml + detailHtml
    + (sp.an && sp.an.length ? sec(E(sp.aT || I18N.inspAnchors), anc(sp.an)) : '')
    + sec(E(I18N.askAiTitle), dv('pf-intent-row', cs.map(([k, l]) => bt('pf-intent-chip' + (S.ai === k ? ' is-active' : ''), 'data-intent="' + E(k) + '"', E(l))).join('')) + '<div class="pf-intent-answer" id="pf-intent-preview">' + E(ctx) + '</div>' + dv('pp-ai-actions', bt('pf-btn-emph pf-btn-sm', 'data-act="copy-intent"', CP_ICO + '<span>' + E(I18N.askAiCopyPrompt) + '</span>') + bt('pf-btn-sec pf-btn-sm', 'data-act="open-qa"', E(I18N.askAiEdit))));
  H(p, 0); T(p, 'is-collapsed', 0); T(CL(p, '.pf-canvas-shell'), 'has-inspector', 1); invRc();
}

function pushHash() {
  if (noHash) return;
  const p = new URLSearchParams({ tab: S.v === 'canvas' ? S.d : S.v });
  if (cS()) p.set('focus', cS());
  if (S.d === AR) p.set('reach', S.re ? '1' : '0');
  if (S.d === AR && S.rp.length >= 2) p.set('route', S.rp[0] + ',' + S.rp[S.rp.length - 1]);
  const h = '#' + p; S.nh.push(h); if (S.nh.length > 40) S.nh.shift();
  try { if (W.location.hash !== h) W.history.pushState(null, '', h); } catch {}
}
function loadHash(hs) {
  const r = String(hs || W.location.hash || '').replace(/^#/, ''); if (!r) return;
  noHash = 1;
  try {
    const p = new URLSearchParams(r), tb = p.get('tab');
    if ((tb === 'brief' || tb === 'prototypes') && G('panel-' + tb)) S.v = tb;
    else if (tb && (tb === AR || dOf(tb))) { S.v = 'canvas'; S.d = tb; }
    const fc = p.get('focus') || ''; S.sel = fc ? { tab: S.d, id: fc } : { tab: '', id: '' }; S.io = fc ? 1 : 0;
    if (p.has('reach')) S.re = p.get('reach') !== '0';
    const rt = (p.get('route') || '').split(',').filter(Boolean);
    S.rp = S.d === AR && rt.length === 2 && nodeById.has(rt[0]) && nodeById.has(rt[1]) ? findShortestRoute(rt[0], rt[1]) : [];
    syncUi(1);
  } finally { noHash = 0; }
}
ON(W, 'popstate', () => loadHash(W.location.hash));
ON(W, 'hashchange', () => loadHash(W.location.hash));

function syncUi(skipHash) {
  SA(D.body, 'data-mode-canvas', S.v === 'canvas' ? '1' : '0');
  H(G('panel-brief'), S.v !== 'brief'); H(G('panel-canvas'), S.v !== 'canvas'); H(G('panel-prototypes'), S.v !== 'prototypes');
  FE(Q('[data-tab-target]'), (b) => { const t = A(b, 'data-tab-target'); T(b, 'is-active', (S.v === 'brief' && t === 'brief') || (S.v === 'prototypes' && t === 'prototypes') || (S.v === 'canvas' && t === AR)); });
  FE(Q('[data-diagram-tab]'), (b) => T(b, 'is-active', A(b, 'data-diagram-tab') === S.d));
  if (S.v === 'canvas') { mountCanvasTab(S.d, false); syncDockCapabilities(); syncHighlight(); renderInspector(); }
  else { const p = G('pf-inspector'); if (p) { H(p, 1); T(p, 'is-collapsed', 1); } }
  if (!skipHash) pushHash();
  if (S.wo && !inWalk && walkKey() !== S.wkKey) syncWalk();
}
function clearSelection() { S.sel = { tab: '', id: '' }; S.selEdge = null; S.hovEdge = ''; S.io = 0; syncUi(); }
function selectEdge(tab, f, t) { if (!tab || !f || !t) return; S.v = 'canvas'; S.d = tab; S.sel = { tab: '', id: '' }; S.selEdge = { tab, f, t }; S.io = 1; syncUi(1); }
function selectNode(tab, id, opts) {
  opts = opts || {};
  if (!tab || !id) return clearSelection();
  let targetTab = tab, needRebuild = false;
  if (targetTab === 'lifecycle') {
    const ld = dOf('lifecycle'), tn = (ld?.nodes || []).find((x) => x.id === id);
    if (tn && S.lcMid && tn.mid !== S.lcMid) { S.lcMid = tn.mid || ''; needRebuild = true; }
  } else if (targetTab === 'sequence') {
    const sd = dOf('sequence');
    if (sd && Array.isArray(sd.chains) && sd.chains.length > 1) {
      const curNodes = (sd.chains[S.seqIdx] || sd.chains[0])?.nodes || [];
      if (!curNodes.some((x) => x.id === id)) {
        const hitIdx = sd.chains.findIndex((ch) => (ch.nodes || []).some((x) => x.id === id));
        if (hitIdx >= 0) { S.seqIdx = hitIdx; needRebuild = true; }
      }
    }
  }
  S.v = 'canvas'; S.d = targetTab; S.selEdge = null;
  H(G('panel-brief'), 1); H(G('panel-canvas'), 0); H(G('panel-prototypes'), 1);
  mountCanvasTab(targetTab, needRebuild);
  if (targetTab !== AR && !nodeRectOf(targetTab, id)) {
    if (nodeById.has(id)) {
      targetTab = AR; S.d = AR;
      mountCanvasTab(AR, false);
      S.sel = { tab: AR, id }; S.io = 1; intentsForTab(AR); syncUi();
      focusCameraOnNode(AR, id);
      if (I18N.toastSwitchedArch) showToast(I18N.toastSwitchedArch);
      return;
    }
    return clearSelection();
  }
  if (targetTab === AR && S.rm && nodeById.has(id)) {
    if (!S.rs || S.rn) { S.rs = id; S.rn = ''; S.rp = []; } else { S.rn = id; S.rp = findShortestRoute(S.rs, S.rn); }
    S.sel = { tab: targetTab, id }; S.io = 1; syncUi(); return opts.focus && focusCameraOnNode(targetTab, id);
  }
  if (opts.toggle && S.sel.tab === targetTab && S.sel.id === id && S.io) return clearSelection();
  S.sel = { tab: targetTab, id }; S.io = 1; intentsForTab(targetTab); syncUi();
  if (opts.focus || needRebuild) focusCameraOnNode(targetTab, id);
}

function toggleHelp() {
  let d = G('pf-help-dialog');
  if (!d) {
    d = CE('div'); d.id = 'pf-help-dialog'; d.className = 'pf-dialog'; SA(d, 'role', 'dialog');
    d.innerHTML = '<div class="pf-dialog-card"><div class="pf-dlg-head"><h3>' + E(I18N.helpTitle) + '</h3><button type="button" class="pf-btn-sec pf-btn-sm" data-act="close-help">' + E(I18N.helpClose) + '</button></div><ul class="pp-list">' + (I18N.helpLines || []).map((l) => '<li>' + E(l) + '</li>').join('') + '</ul></div>';
    ON(d, 'click', (e) => { if (e.target === d) H(d, 1); });
    D.body.appendChild(d); return;
  }
  H(d, !d.hidden);
}
function syncChromeH() {
  const ch = Q1('.pf-chrome-top');
  if (ch) DE.style.setProperty('--pf-chrome-h', M.ceil(ch.getBoundingClientRect().height) + 'px');
  invRc();
}
ON(W, 'resize', syncChromeH);

const walkKey = () => S.v + '|' + (S.v === 'canvas' ? S.d : '') + '|' + (S.od ? 1 : 0);
const clrWalkFocus = () => FE(Q('.is-walk-focus,.is-flash-focus'), (el) => { T(el, 'is-walk-focus', 0); T(el, 'is-flash-focus', 0); });
${hasWalkthrough ? `
function buildWalkSteps() {
  if (S.v === 'canvas') {
    const ls = S.d === AR ? nodes.slice() : ((dOf(S.d)?.chains ? (dOf(S.d).chains[S.seqIdx] || dOf(S.d).chains[0]).nodes : dOf(S.d)?.nodes) || []);
    return ls.map((n) => ({ mode: 'node', tab: S.d, targetId: n.id, title: n.title || joinLines(n.t) || n.id, detail: n.description || '' }));
  }
  if (S.v === 'brief') {
    const pb = G('panel-brief'); if (!pb) return [];
    const out = [];
    FE(Q('[data-walk-sec],.pf-slice[data-slice-id]', pb), (el) => {
      if (el.hidden) return;
      const t = (Q1('h2,h3,.pf-slice-title', el)?.textContent || '').trim() || A(el, 'data-slice-id') || A(el, 'data-walk-sec');
      out.push({ mode: 'dom', tab: 'brief', el, title: t, detail: '' });
    });
    return out;
  }
  if (S.v === 'prototypes') {
    const gd = G('pf-proto-grid'); if (!gd) return [];
    return [...Q('.pf-proto-card[data-proto-index]', gd)].map((cd) => ({ mode: 'proto', tab: 'prototypes', el: cd, protoIdx: A(cd, 'data-proto-index'), title: (Q1('h4', cd)?.textContent || '').trim(), detail: '' }));
  }
  return [];
}
function closeWalk() { clrWalkFocus(); S.wo = 0; S.wi = -1; S.wk = []; S.wkKey = ''; H(G('walk-bar'), 1); syncChromeH(); }
function renderWalk(opts) {
  const b = G('walk-bar'), lb = G('walk-step-label'), bg = G('walk-step-badge');
  if (!b || !lb) return;
  if (!S.wk.length) return closeWalk();
  S.wo = 1; S.wkKey = walkKey(); S.wi = clamp(S.wi < 0 ? 0 : S.wi, 0, S.wk.length - 1);
  const st = S.wk[S.wi]; H(b, 0);
  if (bg) bg.textContent = (S.wi + 1) + ' / ' + S.wk.length;
  lb.textContent = st.title + (st.detail && st.detail !== st.title ? ' — ' + st.detail : '');
  syncChromeH(); if (opts && opts.silent) return;
  inWalk = 1;
  try {
    clrWalkFocus();
    if (st.mode === 'node' && st.targetId) selectNode(st.tab, st.targetId, { focus: 1 });
    else if (st.el) {
      if (st.mode === 'proto') {
        const gd = G('pf-proto-grid');
        if (gd && !CC(gd, 'is-compare')) { FE(Q('.pf-proto-card', gd), (z) => H(z, A(z, 'data-proto-index') !== st.protoIdx)); }
      }
      T(st.el, 'is-walk-focus', 1);
      if (st.el.scrollIntoView) st.el.scrollIntoView({ behavior: redMotion() ? 'auto' : 'smooth', block: 'center' });
    }
  } finally { inWalk = 0; }
}
function stepWalk(delta) { if (!S.wk.length) S.wk = buildWalkSteps(); if (!S.wk.length) return closeWalk(); S.wi = (S.wi + delta + S.wk.length) % S.wk.length; renderWalk(); }
function syncWalk() { if (!S.wo || inWalk) return; S.wk = buildWalkSteps(); S.wkKey = walkKey(); if (!S.wk.length) return closeWalk(); S.wi = 0; renderWalk(); }` : 'function buildWalkSteps(){return[];} function closeWalk(){} function renderWalk(){} function stepWalk(){} function syncWalk(){}'}

function openCmdk() {
  if (!cmdkReady) {
    cmdkReady = 1;
    const ct = G('pf-cmdk-catalog');
    if (ct) {
      const dm = new Map((tree.domains || []).map((d) => [d.id, d.title])), bd = new Map();
      FE(nodes, (n) => { const arr = bd.get(n.domain) || []; arr.push(n); bd.set(n.domain, arr); });
      const dl = I18N.diffLabels || {};
      ct.innerHTML = [...bd.entries()].map(([k, ls]) => '<section class="pf-catalog-group"><div class="pf-catalog-dom"><span>' + E(dm.get(k) || k) + '</span><span>' + ls.length + '</span></div>'
        + ls.map((n) => '<button type="button" class="pf-catalog-item" data-target-id="' + E(n.id) + '"><div class="pf-catalog-head"><span>' + E(n.title) + '</span>' + (n.diffState && n.diffState !== 'context' ? '<span class="pf-pill pf-pill-' + E(n.diffState) + '">' + E(dl[n.diffState] || n.diffState) + '</span>' : '') + '</div><span class="pf-catalog-paths">' + E((n.entrypoints || n.modules || [])[0] || n.id) + '</span></button>').join('') + '</section>').join('') || '<div class="pf-empty-box">' + E(I18N.noneText) + '</div>';
    }
  }
  H(G('pf-cmdk'), 0); const s = G('pf-search'); if (s) { s.focus(); s.select(); }
}

function openQa(excerpt) {
  lastExcerpt = excerpt || '';
  const d = G('prompt-dialog'), ta = G('prompt-dialog-text'), rw = G('qa-intent-row');
  if (!d || !ta) return;
  const tab = S.v === 'canvas' ? S.d : AR;
  if (rw) rw.innerHTML = intentsForTab(tab).map(([k, l]) => '<button type="button" class="pf-intent-chip' + (S.ai === k ? ' is-active' : '') + '" data-qa-intent="' + E(k) + '">' + E(l) + '</button>').join('');
  ta.value = buildDiagramContext(tab, cS(), S.ai, lastExcerpt);
  H(G('clipboard-fallback'), 1); H(d, 0); ta.focus();
}

${isBrief ? `
function applyBlueprintFilters() {
  const q = String(S.bq || '').trim().toLowerCase(), ts = q ? q.split(/\\s+/).filter(Boolean) : [];
  const hasFilter = S.df !== 'all' || Boolean(S.ff) || ts.length > 0;
  FE(Q('[data-domain-filter]'), (b) => T(b, 'is-active', (A(b, 'data-domain-filter') || 'all') === S.df));
  FE(Q('[data-diff-filter]'), (b) => T(b, 'is-active', Boolean(S.ff) && A(b, 'data-diff-filter') === S.ff));
  let tot = 0, vis = 0, dv = 0, iv = 0;
  FE(Q('[data-slice-id]'), (cd) => {
    tot += 1;
    const dm = A(cd, 'data-slice-domain'), st = A(cd, 'data-diff-state'), gp = A(cd, 'data-slice-group') || 'direct', ex = A(cd, 'data-impacted-extra') === '1';
    let ok = (S.df === 'all' || dm === S.df) && (!S.ff || st === S.ff);
    if (ok && ts.length) {
      const hay = (A(cd, 'data-slice-id') + ' ' + dm + ' ' + st + ' ' + (cd.textContent || '')).toLowerCase();
      ok = ts.every((tm) => hay.includes(tm));
    }
    const folded = ok && !hasFilter && ex && !S.ie;
    H(cd, !ok || folded);
    if (ok && !folded) { vis += 1; if (gp === 'impacted') iv += 1; else dv += 1; }
  });
  H(G('pf-group-direct'), dv === 0); H(G('pf-group-impacted'), iv === 0);
  const dc = Q1('[data-group-count="direct"]'), ic = Q1('[data-group-count="impacted"]');
  if (dc) dc.textContent = String(dv); if (ic) ic.textContent = String(iv);
  const fb = G('pf-impacted-fold-bar'), tb = G('btn-toggle-impacted');
  if (fb) {
    H(fb, hasFilter);
    if (tb) { const n = A(tb, 'data-extra-count') || ''; tb.textContent = fmt(S.ie ? I18N.bpCollapseImpacted : I18N.bpExpandImpacted, n); }
  }
  const mc = G('pf-bp-match-count'); if (mc) mc.textContent = fmt(I18N.bpMatchCount, vis, tot);
  H(G('pf-bp-reset'), !hasFilter); H(G('pf-bp-empty'), vis > 0 || tot === 0);
}
function resetBlueprintFilters() { S.df = 'all'; S.ff = ''; S.bq = ''; const bs = G('pf-bp-search'); if (bs) bs.value = ''; applyBlueprintFilters(); }` : ''}

ON(D, 'click', (ev) => {
  const c = (sel) => CL(ev.target, sel);
  let x;
  if ((x = c('[data-tab-target]'))) { const t = A(x, 'data-tab-target'); S.v = t === 'brief' ? 'brief' : (t === 'prototypes' ? 'prototypes' : 'canvas'); return syncUi(); }
  if ((x = c('[data-diagram-tab]'))) { S.v = 'canvas'; S.d = A(x, 'data-diagram-tab') || AR; S.sel = { tab: '', id: '' }; S.hov = { tab: '', id: '' }; S.selEdge = null; S.hovEdge = ''; S.rf = ''; S.io = S.rm = 0; S.rp = []; return syncUi(); }
  if ((x = c('[data-seq-chain]'))) {
    S.seqIdx = Number(A(x, 'data-seq-chain')) || 0;
    const sd = dOf('sequence'), ch = Array.isArray(sd?.chains) ? (sd.chains[S.seqIdx] || sd.chains[0]) : sd;
    const nSet = new Set((ch?.nodes || []).map((n) => n.id));
    if (S.sel.tab === 'sequence' && S.sel.id && !nSet.has(S.sel.id)) { S.sel = { tab: '', id: '' }; S.io = 0; }
    if (S.selEdge && S.selEdge.tab === 'sequence' && (!nSet.has(S.selEdge.f) || !nSet.has(S.selEdge.t))) { S.selEdge = null; S.io = 0; }
    mountCanvasTab('sequence', true); syncHighlight(); renderInspector(); return;
  }
  if ((x = c('[data-lc-machine]'))) {
    S.lcMid = A(x, 'data-lc-machine') || '';
    const ld = dOf('lifecycle'), nSet = new Set((ld?.nodes || []).filter((n) => !S.lcMid || n.mid === S.lcMid).map((n) => n.id));
    if (S.sel.tab === 'lifecycle' && S.sel.id && !nSet.has(S.sel.id)) { S.sel = { tab: '', id: '' }; S.io = 0; }
    if (S.selEdge && S.selEdge.tab === 'lifecycle' && (!nSet.has(S.selEdge.f) || !nSet.has(S.selEdge.t))) { S.selEdge = null; S.io = 0; }
    mountCanvasTab('lifecycle', true); syncHighlight(); renderInspector(); return;
  }
  if ((x = c(SN))) return noClick || selectNode(S.d, A(x, 'data-node-id'), { toggle: 1 });
  if ((x = c(EL2))) return noClick || selectEdge(S.d, A(x, 'data-from-id'), A(x, 'data-to-id'));
  if (!c('#pf-role-legend')) T(G('pf-role-legend'), 'is-folded', 1);
  if (c('[data-clear-rf]')) { S.rf = ''; return syncUi(1); }
  if ((x = c('[data-role-filter]'))) { const v = A(x, 'data-role-filter'); S.rf = S.rf === v ? '' : v; return syncUi(1); }
  if ((x = c('[data-jump-tab][data-jump-id]'))) return selectNode(A(x, 'data-jump-tab'), A(x, 'data-jump-id'), { focus: 1 });
  if ((x = c('[data-jump-node],[data-target-id]'))) { const i = A(x, 'data-jump-node') || A(x, 'data-target-id'); H(G('pf-cmdk'), 1); if (i && nodeById.has(i)) selectNode(AR, i, { focus: 1 }); return; }
  if ((x = c('[data-copy-path]'))) { flashCopied(x, Q1('.pp-copy-st', x)); return copyText(A(x, 'data-copy-path')); }
  if ((x = c('[data-intent]'))) { S.ai = A(x, 'data-intent'); return renderInspector(); }
  if ((x = c('[data-qa-intent]'))) { S.ai = A(x, 'data-qa-intent'); return openQa(lastExcerpt); }
  ${isBrief ? `
  if ((x = c('[data-domain-filter]'))) { S.df = A(x, 'data-domain-filter') || 'all'; return applyBlueprintFilters(); }
  if ((x = c('[data-diff-filter]'))) { const s = A(x, 'data-diff-filter') || ''; S.ff = S.ff === s ? '' : s; return applyBlueprintFilters(); }
  if (c('#pf-bp-reset') || c('#pf-bp-empty-reset')) return resetBlueprintFilters();
  if (c('[data-jump-bp-work]')) { const ws = G('pf-bp-toolbar') || G('pf-bp-workspace'); if (ws && ws.scrollIntoView) ws.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  if ((x = c('[data-jump-blueprint]'))) {
    const tid = A(x, 'data-jump-blueprint'); S.v = 'brief'; S.df = 'all'; S.ff = S.bq = '';
    const bs = G('pf-bp-search'); if (bs) bs.value = '';
    const cd = [...Q('[data-slice-id]')].find((z) => A(z, 'data-slice-id') === tid);
    if (cd && A(cd, 'data-impacted-extra') === '1') S.ie = true;
    applyBlueprintFilters(); syncUi();
    if (cd) { if (cd.scrollIntoView) cd.scrollIntoView({ behavior: 'smooth', block: 'center' }); T(cd, 'is-flash-focus', 1); setTimeout(() => T(cd, 'is-flash-focus', 0), 1600); }
    return;
  }
  if (c('#btn-jump-diff-tree')) {
    S.v = 'canvas'; S.d = AR; if (DM.hasActiveDiff) S.od = 1;
    const fd = nodes.find((n) => n.diffState !== 'context');
    if (fd) { S.sel = { tab: AR, id: fd.id }; S.io = 1; intentsForTab(AR); }
    syncUi(); if (fd) focusCameraOnNode(AR, fd.id); return;
  }
  if ((x = c('.pf-slice[data-slice-id]')) && !c('button,a,summary,details,input,[data-copy-path]')) {
    const sid = A(x, 'data-slice-id'); if (sid && nodeById.has(sid)) return selectNode(AR, sid, { focus: 1 });
  }` : ''}
  ${showProto ? `
  const pt = c('[data-proto-tab]'), pm = c('[data-proto-mode]');
  if (pt || pm) {
    const gd = G('pf-proto-grid'); if (!gd) return;
    FE(Q('[data-proto-tab],[data-proto-mode]'), (b) => T(b, 'is-active', 0));
    if (pm) { T(pm, 'is-active', 1); T(gd, 'is-compare', 1); FE(Q('.pf-proto-card', gd), (z) => H(z, 0)); }
    else { T(pt, 'is-active', 1); T(gd, 'is-compare', 0); const ix = A(pt, 'data-proto-tab'); FE(Q('.pf-proto-card', gd), (z) => H(z, A(z, 'data-proto-index') !== ix)); }
    return;
  }` : ''}
  if (c('#btn-cmdk')) return openCmdk();
  if (c('#cmdk-close')) return H(G('pf-cmdk'), 1);
  if (c('#btn-walk-start')) { S.wk = buildWalkSteps(); if (!S.wk.length) { closeWalk(); return showToast(I18N.walkEmpty); } S.wi = 0; return renderWalk(); }
  if (c('#walk-prev')) return stepWalk(-1);
  if (c('#walk-next')) return stepWalk(1);
  if (c('#walk-close')) return closeWalk();
  if (c('#btn-followup-ctx') || c('[data-followup-panel]')) return openQa('');
  if ((x = c('#prompt-copy-btn'))) { flashCopied(x); return copyText((G('prompt-dialog-text') || {}).value || ''); }
  if (c('#prompt-close-btn')) return H(G('prompt-dialog'), 1);
  const ab = c('[data-act]'), act = A(ab, 'data-act'); if (!act) return;
  const actions = {
    'close-inspector': clearSelection,
    'toggle-help': toggleHelp,
    'close-help': () => H(G('pf-help-dialog'), 1),
    'toggle-legend': () => T(G('pf-role-legend'), 'is-folded'),
    'toggle-wheel-mode': cycleWheelMode,
    'zoom-node': () => { if (cS()) { S.v = 'canvas'; syncUi(1); focusCameraOnNode(S.d, cS()); } else if (S.selEdge && S.selEdge.tab === S.d) { S.v = 'canvas'; syncUi(1); focusCameraOnEdge(S.d, S.selEdge.f, S.selEdge.t); } },
    'copy-intent': () => { flashCopied(ab, Q1('span', ab)); const pv = G('pf-intent-preview'); copyText(pv ? pv.textContent : buildDiagramContext(S.d, cS(), S.ai, '')); },
    'toggle-reach': () => { S.re = !S.re; S.rm = 0; S.rp = []; syncUi(); },
    'toggle-edges': () => { S.ef = !S.ef; syncUi(1); },
    'toggle-only-diff': () => { S.od = !S.od; syncUi(1); },
    ${isBrief ? "'toggle-impacted': () => { S.ie = !S.ie; applyBlueprintFilters(); }," : ''}
    'reset-layout': () => resetLayout(S.d),
    'zoom-in': () => zoomBy(0.82),
    'zoom-out': () => zoomBy(1.22),
    'zoom-fit': () => fitCamera(S.d),
    'export-svg': exportSvg,
    'export-png': exportPng,
    'open-qa': () => openQa(''),
  };
  if (actions[act]) actions[act]();
  else if (act === 'toggle-route' && S.d === AR) { S.rm = !S.rm; S.rs = S.rm ? cS() : ''; S.rn = ''; S.rp = []; syncUi(); }
});

FE(['pf-cmdk', 'prompt-dialog'], (id) => { const m = G(id); ON(m, 'click', (ev) => { if (ev.target === m) H(m, 1); }); });
const si = G('pf-search');
ON(si, 'input', () => {
  const q = (si.value || '').trim().toLowerCase();
  FE(Q('.pf-catalog-group'), (g) => {
    let v = 0;
    FE(Q('.pf-catalog-item', g), (t) => {
      const n = nodeById.get(A(t, 'data-target-id'));
      const ok = !q || (n && [n.id, n.title, n.domainTitle, n.description, ...(n.modules || [])].join(' ').toLowerCase().includes(q));
      H(t, !ok); if (ok) v += 1;
    });
    H(g, !v);
  });
});
${isBrief ? "const bps = G('pf-bp-search'); ON(bps, 'input', () => { S.bq = bps.value || ''; applyBlueprintFilters(); });" : ''}
const sfb = G('pf-selection-float');
ON(D, 'mouseup', (e) => {
  const d = G('prompt-dialog');
  if (!sfb || (d && !d.hidden)) return;
  const sel = W.getSelection ? String(W.getSelection()).trim() : '';
  if (sel.length >= 6) {
    sfb.style.left = M.round(M.min(W.innerWidth - 160, M.max(12, e.clientX + 8))) + 'px';
    sfb.style.top = M.round(M.min(W.innerHeight - 44, M.max(12, e.clientY - 36))) + 'px';
    SA(sfb, 'data-selection-excerpt', sel.slice(0, 240)); H(sfb, 0);
  } else H(sfb, 1);
});
ON(sfb, 'click', () => { H(sfb, 1); openQa(A(sfb, 'data-selection-excerpt') || ''); });

ON(D, 'keydown', (e) => {
  const inInput = D.activeElement && /^(INPUT|TEXTAREA)$/.test(D.activeElement.tagName);
  const K = e.key, k = K.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && k === 'k') { e.preventDefault(); const m = G('pf-cmdk'); if (m) m.hidden ? openCmdk() : H(m, 1); return; }
  if (e.altKey && K === 'ArrowLeft') { e.preventDefault(); if (S.nh.length > 1) { S.nh.pop(); loadHash(S.nh[S.nh.length - 1]); } else { try { W.history.back(); } catch {} } return; }
  if (K === 'Escape') {
    const l = G('pf-role-legend'); if (l && !CC(l, 'is-folded')) return T(l, 'is-folded', 1);
    for (const i of ['pf-help-dialog', 'prompt-dialog', 'pf-cmdk']) { const el = G(i); if (el && !el.hidden) return H(el, 1); }
    const w = G('walk-bar'); if (w && !w.hidden) return closeWalk();
    if (S.rm) { S.rm = 0; S.rp = []; return syncUi(); }
    if (cS() || S.selEdge || S.io) return clearSelection();
    return;
  }
  if (inInput) return;
  if (e.code === 'Space' && S.v === 'canvas') { e.preventDefault(); return camCtrl && camCtrl.setSpaceDown(1); }
  if (K === '?' || K === '？') { e.preventDefault(); return toggleHelp(); }
  if (k === 'l' && S.v === 'canvas') { e.preventDefault(); return T(G('pf-role-legend'), 'is-folded'); }
  if (k === 'r' && S.v === 'canvas' && S.d === AR) { e.preventDefault(); S.rm = !S.rm; S.rs = S.rm ? cS() : ''; S.rn = ''; S.rp = []; return syncUi(); }
  if (K === '0' && S.v === 'canvas') { e.preventDefault(); return fitCamera(S.d); }
  const w = G('walk-bar');
  if (w && !w.hidden && S.wo && (K === 'ArrowRight' || K === 'ArrowLeft')) { e.preventDefault(); stepWalk(K === 'ArrowRight' ? 1 : -1); }
});

if (W.location.hash) loadHash(W.location.hash); else syncUi(1);
syncChromeH();
`
}
