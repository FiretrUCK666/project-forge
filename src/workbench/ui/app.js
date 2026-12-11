// Entry point for Zero-Build 3-Workspace Workbench UI (#run, #builder, #templates).
// Preserves { h, formatTraceLine, foldCompletedTurn, shouldPierceCollapse } exports.

import { clearAndAppend, h } from './core/dom.js';
import { BLOCK_TYPES, tr } from './core/i18n.js';
import { foldCompletedTurn, formatTraceLine, resolveMeta, shouldPierceCollapse } from './core/display.js';
import { TOKEN_STORAGE_KEY, UNLOCK_STORAGE_KEY, apiFetch, bootstrapAuthFromHash, getWebAuthnAssertionPayload, registerWebAuthnKey, startSseLoop, unlockHumanAuth } from './core/api.js';
import { renderSidebar, renderTopbar, renderUrgentBanner } from './components/shell.js';
import { renderDrawer, renderModal } from './components/drawer.js';
import { renderRunView } from './views/view-run.js';
import { renderBuilderView } from './views/view-builder.js';
import { renderTemplatesView } from './views/view-templates.js';

export { h, formatTraceLine, foldCompletedTurn, shouldPierceCollapse };

const VIEW_ALIASES = {
  run: 'run', focus: 'run', approvals: 'run', audit: 'run',
  builder: 'builder', pipeline: 'builder', studio: 'builder', dryrun: 'builder',
  templates: 'templates',
};
const initialDark = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-color-scheme: dark)').matches
  : false;

const state = {
  token: typeof sessionStorage !== 'undefined' ? (sessionStorage.getItem(TOKEN_STORAGE_KEY) || '') : '',
  unlockCode: typeof sessionStorage !== 'undefined' ? (sessionStorage.getItem(UNLOCK_STORAGE_KEY) || '') : '',
  lang: 'zh',
  theme: initialDark ? 'dark' : 'light',
  view: 'run',
  builderTab: 'flow',
  selectedWorkspaceId: '',
  selectedRunId: '',
  sseConnected: false,
  statusError: '',
  statusToast: '',
  snapshot: null,
  templates: [],
  studioAssets: null,
  rules: [],
  proposals: [],
  assets: [],
  causalData: null,
  auditData: null,
  dryrunResult: null,
  planResult: null,
  drawerItem: null,
  drawerTab: 'rules',
  modal: null,
  shortCodeDrafts: {},
  builderSourceId: 'integrate-feature',
  builderTemplateId: 'custom-team-flow',
  builderLane: 'integrate',
  builderBlocks: [],
  wsConfigDraft: { workflowId: '', defaultLane: 'draft', slots: { test: '', lint: '', build: '' } },
  importConfigText: '',
  dryrunForm: { actionId: 'edit_impl', targetPath: 'src/billing/refund.js', changedFiles: 2, mockReadDocs: [], mockChecks: [] },
  ruleDraft: { matchTarget: 'src/**', kind: 'require_read', requirement: 'docs/TDD.md', scope: 'workspace', outcome: 'deny', title: '' },
  mcpDraft: { id: '', command: '' },
};

if (typeof document !== 'undefined') document.documentElement.dataset.theme = state.theme;

const api = (urlPath, opts = {}) => apiFetch(state, urlPath, opts, () => render());
const readHashView = () => {
  const raw = (window.location.hash || '').slice(1).split('?')[0].trim();
  return VIEW_ALIASES[raw] || 'run';
};
const wsQuery = () => {
  const qs = [];
  if (state.selectedWorkspaceId) qs.push(`workspaceId=${encodeURIComponent(state.selectedWorkspaceId)}`);
  if (state.selectedRunId) qs.push(`runId=${encodeURIComponent(state.selectedRunId)}`);
  return qs.length > 0 ? `?${qs.join('&')}` : '';
};
const setFeedback = (err = '', toast = '') => { state.statusError = err; state.statusToast = toast; render(); };

function specToBuilderBlocks(spec) {
  const nodes = spec?.nodes || {};
  return Object.entries(nodes)
    .sort((a, b) => Number(a[1]?.order ?? 999) - Number(b[1]?.order ?? 999))
    .map(([nodeId, n]) => {
      const cap = String(n?.capabilityId || '');
      const type = cap.includes('snapshot') || cap.includes('orient') ? 'orient'
        : cap.includes('edit') ? 'edit'
          : cap.includes('verify') || cap.includes('hygiene') ? 'verify' : 'review';
      return {
        nodeId, type, capabilityId: cap || BLOCK_TYPES.find((t) => t.type === type).capabilityId,
        role: n?.role || 'solo', emits: Array.isArray(n?.emits) ? n.emits : [],
        rejectTo: n?.rejectTo || '', maxRetries: n?.maxRetries ?? 3, slot: n?.input?.slot || 'slot:test',
      };
    });
}

async function refreshCore() {
  if (!state.token) return;
  const qsParts = [];
  if (state.selectedWorkspaceId) qsParts.push(`workspaceId=${encodeURIComponent(state.selectedWorkspaceId)}`);
  if (state.selectedRunId) qsParts.push(`runId=${encodeURIComponent(state.selectedRunId)}`);
  const qs = qsParts.length > 0 ? `?${qsParts.join('&')}` : '';
  const [stRes, propRes, rulesRes, tplRes] = await Promise.all([
    api(`/api/state${qs}`), api('/api/proposals'), api(`/api/rules${wsQuery()}`), api('/api/templates'),
  ]);
  if (stRes.ok) {
    state.snapshot = stRes.data;
    const wss = stRes.data.workspaces || [];
    if (!state.selectedWorkspaceId && wss.length > 0) {
      state.selectedWorkspaceId = stRes.data.activeRun?.workspace_id || wss[0].workspace_id || '';
    }
    const activeWs = wss.find((w) => w.workspace_id === state.selectedWorkspaceId) || wss[0];
    if (activeWs) {
      state.wsConfigDraft = {
        workflowId: activeWs.workflowId || '',
        defaultLane: activeWs.default_lane || 'draft',
        slots: { test: activeWs.slots?.test || '', lint: activeWs.slots?.lint || '', build: activeWs.slots?.build || '' },
      };
    }
    const wsRuns = (stRes.data.runs || []).filter((r) => !state.selectedWorkspaceId || r.workspace_id === state.selectedWorkspaceId);
    if (wsRuns.length > 0 && (!state.selectedRunId || !wsRuns.some((r) => r.run_id === state.selectedRunId))) {
      state.selectedRunId = wsRuns.find((r) => r.status === 'awaiting_human' || r.status === 'active')?.run_id || wsRuns[0].run_id;
    }
  }
  if (propRes.ok) state.proposals = Array.isArray(propRes.data?.proposals) ? propRes.data.proposals : [];
  if (rulesRes.ok) state.rules = Array.isArray(rulesRes.data?.rules) ? rulesRes.data.rules : [];
  if (tplRes.ok) {
    state.templates = Array.isArray(tplRes.data?.templates) ? tplRes.data.templates : [];
    if (state.builderBlocks.length === 0 && state.templates.length > 0) {
      const def = state.templates.find((t) => t.id === 'integrate-feature') || state.templates[0];
      state.builderSourceId = def.id;
      state.builderBlocks = specToBuilderBlocks(def.spec);
    }
  }
  await refreshViewData(state.view);
  render();
}

async function refreshViewData(view) {
  if (!state.token) return;
  if (view === 'run') {
    const [cRes, aRes] = await Promise.all([api(`/api/causal${wsQuery()}`), api(`/api/audit${wsQuery()}`)]);
    if (cRes.ok) state.causalData = cRes.data;
    if (aRes.ok) state.auditData = aRes.data;
  } else if (view === 'templates') {
    const wsQs = state.selectedWorkspaceId ? `?workspaceId=${encodeURIComponent(state.selectedWorkspaceId)}` : '';
    const [sRes, aRes] = await Promise.all([api('/api/studio/assets'), api(`/api/assets${wsQs}`)]);
    if (sRes.ok) state.studioAssets = sRes.data;
    if (aRes.ok) state.assets = Array.isArray(aRes.data?.assets) ? aRes.data.assets : [];
  }
}

const actions = {
  navigate(view) {
    const next = VIEW_ALIASES[view] || 'run';
    state.view = next;
    if (window.location.hash !== `#${next}`) window.location.hash = `#${next}`;
    refreshViewData(next).then(() => render());
    render();
  },
  selectWorkspace(wsId) {
    state.selectedWorkspaceId = wsId;
    const match = (state.snapshot?.runs || []).find((r) => r.workspace_id === wsId);
    state.selectedRunId = match ? match.run_id : '';
    refreshCore();
  },
  selectRun(runId) { state.selectedRunId = runId; refreshCore(); },
  toggleTheme() { state.theme = state.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = state.theme; render(); },
  toggleLang() { state.lang = state.lang === 'zh' ? 'en' : 'zh'; document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en'; render(); },
  openModal(name) { state.modal = name; render(); },
  closeModal() { state.modal = null; render(); },
  openDrawer(item) { state.drawerItem = item; state.drawerTab = 'rules'; render(); },
  closeDrawer() { state.drawerItem = null; render(); },
  setDrawerTab(t) { state.drawerTab = t; render(); },
  setBuilderTab(t) { state.builderTab = t; render(); },
  updateDryrunForm(p, r = true) { Object.assign(state.dryrunForm, p); if (r) render(); },
  updateRuleDraft(p, r = true) { Object.assign(state.ruleDraft, p); if (r) render(); },
  updateMcpDraft(p, r = true) { Object.assign(state.mcpDraft, p); if (r) render(); },
  openInDryrun(item) {
    state.drawerItem = null;
    state.dryrunForm.actionId = item.id || item.nodeId || 'edit_impl';
    if (item.targetPath) state.dryrunForm.targetPath = item.targetPath;
    state.builderTab = 'dryrun';
    actions.navigate('builder');
  },
  startSampleDryrun() {
    state.dryrunForm = { actionId: 'edit_impl', targetPath: 'src/billing/refund.js', changedFiles: 3, mockReadDocs: [], mockChecks: [] };
    state.builderTab = 'dryrun';
    actions.navigate('builder');
    actions.runDryrun();
  },
  async copyText(text) {
    try { await navigator.clipboard.writeText(text); setFeedback('', state.lang === 'zh' ? '已复制到剪贴板。' : 'Copied.'); }
    catch { setFeedback(state.lang === 'zh' ? '浏览器限制自动复制，请手动复制。' : 'Copy blocked.'); }
  },
  async runDryrun() {
    const res = await api('/api/explain', { method: 'POST', body: { workspaceId: state.selectedWorkspaceId || undefined, runId: state.selectedRunId || undefined, ...state.dryrunForm } });
    if (res.ok) { state.dryrunResult = res.data; setFeedback('', ''); }
    else setFeedback(res.data.message || res.data.error || 'Explain failed');
  },
  async runFindWay() {
    if (!state.selectedRunId) return;
    const res = await api(`/api/plan/${encodeURIComponent(state.selectedRunId)}`);
    if (res.ok) { state.planResult = res.data; setFeedback('', ''); }
    else setFeedback(res.data.message || res.data.error || 'Plan failed');
  },
  async abortRun(runId) {
    const res = await api(`/api/runs/${encodeURIComponent(runId)}/abort`, { method: 'POST', body: { reason: 'Stopped from Workbench' } });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Abort failed');
    setFeedback('', state.lang === 'zh' ? '任务已中止。' : 'Run aborted.');
    await refreshCore();
  },
  loadTemplateIntoBuilder(tplId) {
    const tpl = state.templates.find((t) => t.id === tplId);
    if (!tpl) return;
    state.builderSourceId = tpl.id;
    state.builderTemplateId = tpl.source === 'factory' ? `${tpl.id}-custom` : tpl.id;
    state.builderLane = tpl.spec?.lane || 'integrate';
    state.builderBlocks = specToBuilderBlocks(tpl.spec);
    render();
  },
  addBuilderBlock(type) {
    const meta = BLOCK_TYPES.find((t) => t.type === type) || BLOCK_TYPES[0];
    const idx = state.builderBlocks.length + 1;
    state.builderBlocks.push({
      nodeId: `${type}_step_${idx}`, type, capabilityId: meta.capabilityId,
      role: meta.role, emits: [...meta.emits], rejectTo: '', maxRetries: 3, slot: 'slot:test',
    });
    render();
  },
  moveBuilderBlock(idx, delta) {
    const arr = state.builderBlocks;
    const j = idx + delta;
    if (j < 0 || j >= arr.length) return;
    const tmp = arr[idx]; arr[idx] = arr[j]; arr[j] = tmp;
    render();
  },
  removeBuilderBlock(idx) { state.builderBlocks.splice(idx, 1); render(); },
  updateBuilderBlock(idx, patch) { if (state.builderBlocks[idx]) Object.assign(state.builderBlocks[idx], patch); },
  async saveTemplateSpec(spec, bindToWorkspace = false) {
    const res = await api('/api/templates', { method: 'POST', body: { id: spec.id, spec } });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Template save failed');
    if (bindToWorkspace && state.selectedWorkspaceId) {
      const bRes = await api(`/api/workspaces/${encodeURIComponent(state.selectedWorkspaceId)}/config`, { method: 'PUT', body: { workflowId: spec.id, defaultLane: spec.lane } });
      if (!bRes.ok) return setFeedback(bRes.data.message || bRes.data.error || 'Bind failed');
    }
    setFeedback('', state.lang === 'zh' ? `模板 ${spec.id} 已保存${bindToWorkspace ? '并绑定到当前项目' : ''}。` : `Saved template ${spec.id}.`);
    await refreshCore();
  },
  async deleteTemplate(id) {
    const res = await api(`/api/templates/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Delete template failed');
    setFeedback('', state.lang === 'zh' ? `已删除模板 ${id}` : `Deleted ${id}`);
    await refreshCore();
  },
  async saveWorkspaceConfig(wsId, cfg) {
    const res = await api(`/api/workspaces/${encodeURIComponent(wsId)}/config`, { method: 'PUT', body: cfg });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Config update failed');
    setFeedback('', state.lang === 'zh' ? '项目模板与检查槽位已保存。' : 'Workspace config saved.');
    await refreshCore();
  },
  async importConfigText(rawText) {
    let parsed;
    try { parsed = JSON.parse(String(rawText || '')); } catch { return setFeedback(state.lang === 'zh' ? 'JSON 格式无效，请检查语法。' : 'Invalid JSON.'); }
    const res = await api('/api/templates/import', { method: 'POST', body: { workspaceId: state.selectedWorkspaceId || undefined, config: parsed } });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Import failed');
    state.importConfigText = '';
    setFeedback('', state.lang === 'zh' ? '配置已提交为待确认提案，请前往运行台拍板启用。' : 'Queued import proposal in #run inbox.');
    await refreshCore();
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
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Save rule failed');
    state.ruleDraft.title = '';
    setFeedback('', state.lang === 'zh' ? '规则已保存生效。' : 'Rule saved.');
    await refreshCore();
  },
  async toggleRule(r) {
    const res = await api(`/api/rules/${encodeURIComponent(r.id)}`, { method: 'PATCH', body: { enabled: r.enabled === false } });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Update failed');
    await refreshCore();
  },
  async deleteRule(id) {
    const res = await api(`/api/rules/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Delete failed');
    await refreshCore();
  },
  async approveProposal(id, scope, needsHumanAuth = false) {
    const body = { scope, workspaceId: state.selectedWorkspaceId || undefined };
    if (needsHumanAuth) {
      const unlock = await unlockHumanAuth(state, api);
      if (!unlock.ok) return setFeedback(unlock.error);
      body.authorityToken = unlock.authorityToken;
    }
    const res = await api(`/api/proposals/${encodeURIComponent(id)}/approve`, { method: 'POST', body });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Approve failed');
    setFeedback('', state.lang === 'zh' ? '提案已批准启用。' : 'Proposal approved.');
    await refreshCore();
  },
  async discardProposal(id) {
    const res = await api(`/api/proposals/${encodeURIComponent(id)}/discard`, { method: 'POST', body: {} });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Discard failed');
    await refreshCore();
  },
  async probeAsset(id) {
    const res = await api(`/api/assets/${encodeURIComponent(id)}/probe`, { method: 'POST', body: {} });
    const okProbe = res.ok && res.data?.ok === true;
    setFeedback(okProbe ? '' : (res.data?.summary || res.data?.message || 'Probe failed'), okProbe ? (state.lang === 'zh' ? `连通检测通过：${res.data.summary || id}` : `Probe OK: ${id}`) : '');
  },
  async deleteAsset(kind, id) {
    const res = await api(`/api/assets/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Delete failed');
    setFeedback('', state.lang === 'zh' ? '已安全删除。' : 'Deleted.');
    await refreshCore();
  },
  async allowMcp(id, command) {
    const unlock = await unlockHumanAuth(state, api);
    if (!unlock.ok) return setFeedback(unlock.error);
    const res = await api('/api/mcp/allowlist', { method: 'POST', body: { id, command, authorityToken: unlock.authorityToken } });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Allowlist update failed');
    Object.assign(state.mcpDraft, { id: '', command: '' });
    setFeedback('', state.lang === 'zh' ? '已加入人工信任白名单。' : 'Added to MCP allowlist.');
    await refreshViewData('templates');
    render();
  },
  async resolveInterrupt(intr, approved, opts = {}) {
    const body = { interruptId: intr.interruptId, approved, reason: opts.reason || '' };
    if (opts.shortCode) body.shortCode = opts.shortCode.trim();
    if (opts.useWebAuthn) { try { body.webauthn = await getWebAuthnAssertionPayload(api); } catch (e) { return setFeedback(e.message); } }
    const res = await api(`/api/runs/${encodeURIComponent(intr.runId)}/${approved ? 'approve' : 'reject'}`, { method: 'POST', body });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Approval failed');
    delete state.shortCodeDrafts[intr.interruptId];
    setFeedback('', approved ? (state.lang === 'zh' ? '已批准并恢复推进。' : 'Approved.') : (state.lang === 'zh' ? '已拒绝继续。' : 'Rejected.'));
    await refreshCore();
  },
  async registerHardwareKey() {
    const res = await registerWebAuthnKey(state, api);
    if (!res.ok) return setFeedback(res.error);
    setFeedback('', state.lang === 'zh' ? '硬件密钥注册成功。' : 'Hardware key registered.');
    await refreshCore();
  },
  async inspectWhy(runId, factType) {
    const res = await api(`/api/why?runId=${encodeURIComponent(runId || '')}&factType=${encodeURIComponent(factType || '')}`);
    const data = res.ok ? res.data : { factType, note: res.data?.message || 'No provenance found' };
    actions.openDrawer({ id: factType, status: data.verdict || 'verified', facts: Array.isArray(data.facts) ? data.facts : [], outputs: [factType], raw: data });
  },
};

function render() {
  const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
  const focusKey = activeEl?.dataset?.focusKey || null;
  const selStart = typeof activeEl?.selectionStart === 'number' ? activeEl.selectionStart : null;
  const selEnd = typeof activeEl?.selectionEnd === 'number' ? activeEl.selectionEnd : null;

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

  const viewNode = state.view === 'builder' ? renderBuilderView(state, actions)
    : state.view === 'templates' ? renderTemplatesView(state, actions)
      : renderRunView(state, actions);
  clearAndAppend(main, ...notices, viewNode);

  if (focusKey) {
    const restored = main.querySelector(`[data-focus-key="${focusKey}"]`);
    if (restored && typeof restored.focus === 'function') {
      restored.focus();
      if (selStart !== null && typeof restored.setSelectionRange === 'function') {
        try { restored.setSelectionRange(selStart, selEnd ?? selStart); } catch {}
      }
    }
  }
}

async function init() {
  await bootstrapAuthFromHash(state);
  state.view = readHashView();
  window.addEventListener('hashchange', () => {
    const next = readHashView();
    if (next !== state.view) { state.view = next; refreshViewData(next).then(() => render()); render(); }
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.modal) actions.closeModal();
      else if (state.drawerItem) actions.closeDrawer();
    }
  });
  render();
  if (state.token) {
    await refreshCore();
    startSseLoop(state, { onEvent: () => refreshCore(), onStatusChange: () => renderTopbar(state, actions) });
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') init();
