// Entry point for Zero-Build 6-View Chinese-First Workbench UI.
// Exports { h, formatTraceLine, foldCompletedTurn, shouldPierceCollapse } for unit test compatibility.

import { clearAndAppend, h } from './core/dom.js';
import { tr } from './core/i18n.js';
import { foldCompletedTurn, formatTraceLine, resolveMeta, shouldPierceCollapse } from './core/display.js';
import { TOKEN_STORAGE_KEY, apiFetch, bootstrapAuthFromHash, getWebAuthnAssertionPayload, registerWebAuthnKey, startSseLoop } from './core/api.js';
import { renderSidebar, renderTopbar, renderUrgentBanner } from './components/shell.js';
import { renderDrawer, renderModal } from './components/drawer.js';
import { renderFocusView } from './views/view-focus.js';
import { renderPipelineView } from './views/view-pipeline.js';
import { renderDryrunView } from './views/view-dryrun.js';
import { renderStudioView } from './views/view-studio.js';
import { renderApprovalsView } from './views/view-approvals.js';
import { renderAuditView } from './views/view-audit.js';

export { h, formatTraceLine, foldCompletedTurn, shouldPierceCollapse };

const VALID_VIEWS = new Set(['focus', 'approvals', 'pipeline', 'studio', 'dryrun', 'audit']);
const extractList = (d, k) => (Array.isArray(d?.[k]) ? d[k] : Array.isArray(d?.items) ? d.items : Array.isArray(d) ? d : []);

const state = {
  token: typeof sessionStorage !== 'undefined' ? (sessionStorage.getItem(TOKEN_STORAGE_KEY) || '') : '',
  lang: 'zh', theme: 'light', view: 'focus', pipelineTab: 'causal', studioTab: 'rules', auditTab: 'objects', auditZoom: 'summary',
  selectedWorkspaceId: '', selectedRunId: '', sseConnected: false, autoScrollPinned: true, statusError: '', statusToast: '',
  snapshot: null, studioAssets: null, rules: [], proposals: [], assets: [], causalData: null, auditData: null,
  dryrunResult: null, planResult: null, upstreamPreview: null, drawerItem: null, drawerTab: 'rules', modal: null,
  dryrunForm: { actionId: 'edit_impl', targetPath: 'src/billing/refund.js', changedFiles: 2, mockReadDocs: [], mockChecks: [] },
  ruleDraft: { matchTarget: 'src/billing/*', kind: 'require_read', requirement: 'docs/TDD.md', scope: 'workspace', outcome: 'deny', title: '' },
  importDraft: { kind: 'skill', title: '', path: '' },
  mcpDraft: { kind: 'script', id: '', command: '' },
};

const api = (urlPath, opts = {}) => apiFetch(state, urlPath, opts, () => render());
const readHashView = () => { const r = (window.location.hash || '').slice(1).split('?')[0].trim(); return VALID_VIEWS.has(r) ? r : 'focus'; };
const wsQuery = () => {
  const qs = [];
  if (state.selectedWorkspaceId) qs.push(`workspaceId=${encodeURIComponent(state.selectedWorkspaceId)}`);
  if (state.selectedRunId) qs.push(`runId=${encodeURIComponent(state.selectedRunId)}`);
  return qs.length > 0 ? `?${qs.join('&')}` : '';
};
const setFeedback = (err = '', toast = '') => { state.statusError = err; state.statusToast = toast; render(); };

async function refreshCore() {
  if (!state.token) return;
  const qs = state.selectedRunId ? `?runId=${encodeURIComponent(state.selectedRunId)}` : '';
  const [stRes, propRes, rulesRes] = await Promise.all([api(`/api/state${qs}`), api('/api/proposals'), api(`/api/rules${wsQuery()}`)]);
  if (stRes.ok) {
    state.snapshot = stRes.data;
    if (!state.selectedRunId && stRes.data.activeRun) state.selectedRunId = stRes.data.activeRun.run_id;
    if (!state.selectedWorkspaceId) state.selectedWorkspaceId = stRes.data.activeRun?.workspace_id || stRes.data.workspaces?.[0]?.workspace_id || '';
  }
  if (propRes.ok) state.proposals = extractList(propRes.data, 'proposals');
  if (rulesRes.ok) state.rules = extractList(rulesRes.data, 'rules');
  await refreshViewData(state.view);
  render();
}

async function refreshViewData(view) {
  if (!state.token) return;
  if (view === 'pipeline') {
    const [cRes, sRes] = await Promise.all([api(`/api/causal${wsQuery()}`), api('/api/studio/assets')]);
    if (cRes.ok) state.causalData = cRes.data;
    if (sRes.ok) state.studioAssets = sRes.data;
  } else if (view === 'studio') {
    const wsQs = state.selectedWorkspaceId ? `?workspaceId=${encodeURIComponent(state.selectedWorkspaceId)}` : '';
    const [sRes, aRes, rRes, pRes] = await Promise.all([api('/api/studio/assets'), api(`/api/assets${wsQs}`), api(`/api/rules${wsQuery()}`), api('/api/proposals')]);
    if (sRes.ok) state.studioAssets = sRes.data;
    if (aRes.ok) state.assets = extractList(aRes.data, 'assets');
    if (rRes.ok) state.rules = extractList(rRes.data, 'rules');
    if (pRes.ok) state.proposals = extractList(pRes.data, 'proposals');
  } else if (view === 'audit' || view === 'approvals') {
    const aRes = await api(`/api/audit${wsQuery()}`);
    if (aRes.ok) state.auditData = aRes.data;
  }
}

const actions = {
  navigate(view) {
    if (!VALID_VIEWS.has(view)) return;
    state.view = view;
    if (window.location.hash !== `#${view}`) window.location.hash = `#${view}`;
    refreshViewData(view).then(() => render());
    render();
  },
  selectWorkspace(wsId) {
    state.selectedWorkspaceId = wsId;
    state.selectedRunId = (state.snapshot?.runs || []).find((r) => r.workspace_id === wsId)?.run_id || '';
    refreshCore();
  },
  selectRun(runId, goFocus = false) {
    state.selectedRunId = runId;
    if (goFocus) { state.view = 'focus'; window.location.hash = '#focus'; }
    refreshCore();
  },
  toggleTheme() { state.theme = state.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = state.theme; render(); },
  toggleLang() { state.lang = state.lang === 'zh' ? 'en' : 'zh'; document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en'; render(); },
  openModal(name) { state.modal = name; render(); },
  closeModal() { state.modal = null; render(); },
  openDrawer(item) { state.drawerItem = item; state.drawerTab = 'rules'; render(); },
  closeDrawer() { state.drawerItem = null; render(); },
  setDrawerTab(t) { state.drawerTab = t; render(); },
  setPipelineTab(t) { state.pipelineTab = t; render(); },
  setStudioTab(t) { state.studioTab = t; render(); },
  setAuditTab(t) { state.auditTab = t; render(); },
  setAuditZoom(z) { state.auditZoom = z; render(); },
  clearUpstreamPreview() { state.upstreamPreview = null; render(); },
  updateDryrunForm(p, r = true) { Object.assign(state.dryrunForm, p); if (r) render(); },
  updateRuleDraft(p, r = true) { Object.assign(state.ruleDraft, p); if (r) render(); },
  updateImportDraft(p, r = true) { Object.assign(state.importDraft, p); if (r) render(); },
  updateMcpDraft(p, r = true) { Object.assign(state.mcpDraft, p); if (r) render(); },
  openInDryrun(item) {
    state.drawerItem = null;
    state.dryrunForm.actionId = item.id || item.nodeId || 'edit_impl';
    if (item.targetPath) state.dryrunForm.targetPath = item.targetPath;
    actions.navigate('dryrun');
  },
  startSampleDryrun() {
    state.dryrunForm = { actionId: 'edit_impl', targetPath: 'src/billing/refund.js', changedFiles: 3, mockReadDocs: [], mockChecks: [] };
    actions.navigate('dryrun');
    actions.runDryrun();
  },
  async copyText(text) {
    try { await navigator.clipboard.writeText(text); setFeedback('', state.lang === 'zh' ? '已复制到剪贴板。' : 'Copied.'); }
    catch { setFeedback(state.lang === 'zh' ? '浏览器限制自动复制，请手动全选复制。' : 'Copy blocked by browser.'); }
  },
  async runDryrun() {
    const res = await api('/api/explain', { method: 'POST', body: { workspaceId: state.selectedWorkspaceId || undefined, runId: state.selectedRunId || undefined, ...state.dryrunForm } });
    if (res.ok) { state.dryrunResult = res.data; setFeedback('', ''); }
    else setFeedback(res.data.message || res.data.error || 'Explain failed');
  },
  async runFindWay() {
    if (!state.selectedRunId) {
      state.planResult = {
        steps: [
          { actor: 'ai', nodeId: 'orient_integrate', capabilityId: 'pf.git.snapshot' },
          { actor: 'ai', nodeId: 'hygiene_and_secret_gate', capabilityId: 'pf.verify.hygiene_and_secrets' },
          { actor: 'ai', nodeId: 'verify_code', capabilityId: 'pf.verify.run' },
          { actor: 'human', action: state.lang === 'zh' ? '在审批箱核实机器事实并拍板' : 'Approve verified machine facts' },
        ],
      };
      return render();
    }
    const res = await api(`/api/plan/${encodeURIComponent(state.selectedRunId)}`);
    if (res.ok) { state.planResult = res.data; setFeedback('', ''); }
    else setFeedback(res.data.message || res.data.error || 'Plan failed');
  },
  async createRule() {
    const f = state.ruleDraft;
    const res = await api('/api/rules', {
      method: 'POST',
      body: {
        workspaceId: state.selectedWorkspaceId || undefined, runId: f.scope === 'run' ? state.selectedRunId : undefined,
        kind: f.kind, target: f.matchTarget.trim(), requirement: f.requirement.trim(), scope: f.scope, outcome: f.outcome,
        title: f.title.trim() || resolveMeta(f.kind, state.lang).title, description: f.title.trim() || `${f.matchTarget} -> ${f.requirement}`,
      },
    });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Failed to save rule');
    state.ruleDraft.title = '';
    setFeedback('', state.lang === 'zh' ? '规则已生效。' : 'Rule saved.');
    await refreshViewData('studio');
    render();
  },
  async toggleRule(r) {
    const res = await api(`/api/rules/${encodeURIComponent(r.id)}`, { method: 'PATCH', body: { enabled: r.enabled === false } });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Update failed');
    await refreshViewData('studio');
    render();
  },
  async deleteRule(id) {
    const res = await api(`/api/rules/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Delete failed');
    await refreshViewData('studio');
    render();
  },
  async approveProposal(id, scope) {
    const res = await api(`/api/proposals/${encodeURIComponent(id)}/approve`, { method: 'POST', body: { scope, workspaceId: state.selectedWorkspaceId || undefined } });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Approve failed');
    setFeedback('', state.lang === 'zh' ? '提案已批准启用。' : 'Proposal approved.');
    await refreshCore();
  },
  async discardProposal(id) {
    const res = await api(`/api/proposals/${encodeURIComponent(id)}/discard`, { method: 'POST', body: {} });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Discard failed');
    await refreshCore();
  },
  async importAsset(payload) {
    const res = await api('/api/assets/import', { method: 'POST', body: { ...payload, workspaceId: state.selectedWorkspaceId || undefined } });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Import failed');
    Object.assign(state.importDraft, { title: '', path: '' });
    Object.assign(state.mcpDraft, { id: '', command: '' });
    setFeedback('', state.lang === 'zh' ? '已成功接入。' : 'Registered.');
    await refreshViewData('studio');
    render();
  },
  async probeAsset(id) {
    const res = await api(`/api/assets/${encodeURIComponent(id)}/probe`, { method: 'POST', body: {} });
    setFeedback(res.ok ? '' : (res.data.message || res.data.error || 'Probe failed'), res.ok ? (state.lang === 'zh' ? `连通检测通过：${id}` : `Probe OK: ${id}`) : '');
    await refreshViewData('studio');
    render();
  },
  async deleteAsset(kind, id) {
    let res = await api(`/api/assets/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.status === 404) res = await api(`/api/studio/assets/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.status === 409) {
      const refs = (res.data.referencedBy || []).join(', ');
      return setFeedback(state.lang === 'zh' ? `已阻止误删（409）：该项正被流程引用（${refs}）。` : `Blocked (409): referenced by ${refs}`);
    }
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Delete failed');
    setFeedback('', state.lang === 'zh' ? '已安全删除。' : 'Deleted.');
    await refreshViewData('studio');
    render();
  },
  async allowMcp(id, command) {
    const res = await api('/api/mcp/allowlist', { method: 'POST', body: { id, command } });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Human auth required');
    setFeedback('', state.lang === 'zh' ? '已加入人工信任白名单。' : 'Added to allowlist.');
    await refreshViewData('studio');
    render();
  },
  async patchLoopNode(loopId, nodeId, patchObj) {
    const res = await api(`/api/overrides/${encodeURIComponent(loopId)}`, { method: 'POST', body: { patch: { nodes: { [nodeId]: patchObj } } } });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Override rejected');
    setFeedback('', state.lang === 'zh' ? '流程配置已更新。' : 'Loop updated.');
    await refreshViewData('studio');
    render();
  },
  async saveLoop(loopId, spec) {
    const res = await api(`/api/studio/loops/${encodeURIComponent(loopId)}`, { method: 'PUT', body: { saveAsLoop: true, spec } });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Save failed');
    setFeedback('', state.lang === 'zh' ? '已保存为 .loop.json。' : 'Saved .loop.json.');
    await refreshViewData('studio');
    render();
  },
  async upstreamAction(loopId, action) {
    const res = await api(`/api/studio/templates/${encodeURIComponent(loopId)}/upstream`, { method: 'POST', body: { action } });
    if (res.ok && action === 'inspect') { state.upstreamPreview = { id: loopId, ...res.data }; return render(); }
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Action failed');
    state.upstreamPreview = null;
    await refreshViewData('studio');
    render();
  },
  async resolveInterrupt(intr, approved, opts = {}) {
    const body = { interruptId: intr.interruptId, approved, reason: opts.reason || '' };
    if (opts.shortCode) body.shortCode = opts.shortCode.trim();
    if (opts.ssh) body.ssh = opts.ssh;
    if (opts.useWebAuthn) { try { body.webauthn = await getWebAuthnAssertionPayload(api); } catch (e) { return setFeedback(e.message); } }
    const res = await api(`/api/runs/${encodeURIComponent(intr.runId)}/${approved ? 'approve' : 'reject'}`, { method: 'POST', body });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Approval failed');
    setFeedback('', approved ? (state.lang === 'zh' ? '已批准并恢复推进。' : 'Approved.') : (state.lang === 'zh' ? '已拒绝并记录。' : 'Rejected.'));
    await refreshCore();
  },
  async registerHardwareKey() {
    const res = await registerWebAuthnKey(state, api);
    if (!res.ok) return setFeedback(res.error);
    setFeedback('', state.lang === 'zh' ? '硬件密钥注册成功。' : 'Hardware key registered.');
    await refreshCore();
  },
  async requestSshChallenge(action, targetId) {
    const res = await api('/api/auth/ssh/challenge', { method: 'POST', body: { action, targetId } });
    if (!res.ok) { setFeedback(res.data.message || res.data.error || 'SSH challenge failed'); return null; }
    return res.data;
  },
  async inspectWhy(runId, factType) {
    const res = await api(`/api/why?runId=${encodeURIComponent(runId || '')}&factType=${encodeURIComponent(factType || '')}`);
    const data = res.ok ? res.data : { factType, note: res.data?.message || 'No provenance found' };
    actions.openDrawer({ id: factType, status: data.verdict || 'verified', facts: Array.isArray(data.facts) ? data.facts : (data.fact ? [data.fact] : []), outputs: [factType], raw: data });
  },
};

function render() {
  renderSidebar(state, actions);
  renderTopbar(state, actions);
  renderUrgentBanner(state, actions);
  renderDrawer(state, actions);
  renderModal(state, actions);
  const main = document.getElementById('main');
  if (!main) return;
  if (!state.token) {
    return clearAndAppend(main, h('div', { class: 'card stack' },
      h('h1', { class: 'page-title' }, tr(state.lang, 'signInTitle')),
      h('p', { class: 'muted' }, tr(state.lang, 'signInDesc')),
      state.statusError ? h('div', { class: 'banner banner-bad' }, state.statusError) : null
    ));
  }
  const notices = [
    state.statusError ? h('div', { class: 'banner banner-bad' }, h('span', null, state.statusError), h('button', { class: 'btn btn-sm', onClick: () => setFeedback('', '') }, '×')) : null,
    state.statusToast ? h('div', { class: 'banner banner-good' }, h('span', null, state.statusToast), h('button', { class: 'btn btn-sm', onClick: () => setFeedback('', '') }, '×')) : null,
  ].filter(Boolean);

  const viewNode = state.view === 'pipeline' ? renderPipelineView(state, actions)
    : state.view === 'dryrun' ? renderDryrunView(state, actions)
      : state.view === 'studio' ? renderStudioView(state, actions)
        : state.view === 'approvals' ? renderApprovalsView(state, actions)
          : state.view === 'audit' ? renderAuditView(state, actions)
            : renderFocusView(state, actions);
  clearAndAppend(main, ...notices, viewNode);
}

async function init() {
  await bootstrapAuthFromHash(state);
  state.view = readHashView();
  window.addEventListener('hashchange', () => {
    const next = readHashView();
    if (next !== state.view) { state.view = next; refreshViewData(next).then(() => render()); render(); }
  });
  render();
  if (state.token) {
    await refreshCore();
    startSseLoop(state, { onEvent: () => refreshCore(), onStatusChange: () => renderTopbar(state, actions) });
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') init();
