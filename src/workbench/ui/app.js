// Entry point for Zero-Build 3-Workspace Workbench UI (#run, #builder, #templates).
// Preserves { h, formatTraceLine, foldCompletedTurn, shouldPierceCollapse } exports.

import { clearAndAppend, h } from './core/dom.js';
import { CAPABILITY_OPTIONS, tr } from './core/i18n.js';
import { foldCompletedTurn, formatTraceLine, resolveMeta, shouldPierceCollapse } from './core/display.js';
import { TOKEN_STORAGE_KEY, UNLOCK_STORAGE_KEY, apiFetch, bootstrapAuthFromHash, getWebAuthnAssertionPayload, registerWebAuthnKey, startSseLoop, unlockHumanAuth } from './core/api.js';
import { renderSidebar, renderTopbar, renderUrgentBanner } from './components/shell.js';
import { renderDrawer, renderModal } from './components/drawer.js';
import { drawAllFlowSvgs } from './components/flow-track.js';
import { renderRunView } from './views/view-run.js';
import { renderBuilderView } from './views/view-builder.js';
import { renderTemplatesView } from './views/view-templates.js';

export { h, formatTraceLine, foldCompletedTurn, shouldPierceCollapse };

const VIEW_ALIASES = { run: 'run', focus: 'run', approvals: 'run', audit: 'run', builder: 'builder', pipeline: 'builder', studio: 'builder', dryrun: 'builder', templates: 'templates' };
const urlTheme = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('theme') : '';
const initialDark = urlTheme === 'dark' ? true : urlTheme === 'light' ? false : (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)').matches : false);

const state = {
  token: typeof sessionStorage !== 'undefined' ? (sessionStorage.getItem(TOKEN_STORAGE_KEY) || '') : '',
  unlockCode: typeof sessionStorage !== 'undefined' ? (sessionStorage.getItem(UNLOCK_STORAGE_KEY) || '') : '',
  lang: 'zh', theme: initialDark ? 'dark' : 'light', view: 'run', selectedWorkspaceId: '', selectedRunId: '',
  sseConnected: false, statusError: '', statusToast: '', snapshot: null, templates: [], studioAssets: null,
  rules: [], proposals: [], assets: [], causalData: null, auditData: null, dryrunResult: null, planResult: null,
  confirmAbort: false, drawerItem: null, drawerTab: 'rules', modal: null, shortCodeDrafts: {},
  builderSourceId: 'integrate-feature', builderTemplateId: 'custom-team-flow', builderLane: 'integrate', builderBlocks: [],
  selectedBuilderIdx: 0, editingRuleId: null, ruleEditDraft: null, creatingRule: false,
  wsConfigDraft: { workflowId: '', defaultLane: 'draft', slotsList: [], originalSlotNames: [], newSlotName: '', newSlotCmd: '' },
  importConfigText: '',
  dryrunForm: { actionId: 'edit_impl', targetPath: 'src/billing/refund.js', changedFiles: 2, mockReadDocs: [], mockChecks: [] },
  ruleDraft: { matchTarget: 'src/**', kind: 'require_read', requirement: 'docs/TDD.md', scope: 'workspace', outcome: 'deny', title: '' },
  mcpDraft: { id: '', command: '' },
};

if (typeof document !== 'undefined') document.documentElement.dataset.theme = state.theme;
const api = (urlPath, opts = {}) => apiFetch(state, urlPath, opts, () => render());
const readHashView = () => VIEW_ALIASES[(window.location.hash || '').slice(1).split('?')[0].trim()] || 'run';
const wsQuery = () => {
  const qs = [];
  if (state.selectedWorkspaceId) qs.push(`workspaceId=${encodeURIComponent(state.selectedWorkspaceId)}`);
  if (state.selectedRunId) qs.push(`runId=${encodeURIComponent(state.selectedRunId)}`);
  return qs.length > 0 ? `?${qs.join('&')}` : '';
};
const setFeedback = (err = '', toast = '') => { state.statusError = err; state.statusToast = toast; render(); };

async function runMutation(urlPath, opts, okToast) {
  const res = await api(urlPath, opts);
  if (!res.ok) { setFeedback(res.data?.message || res.data?.error || 'Request failed'); return null; }
  if (okToast) setFeedback('', okToast);
  await refreshCore();
  return res.data;
}

function specToBuilderBlocks(spec) {
  return Object.entries(spec?.nodes || {}).sort((a, b) => Number(a[1]?.order ?? 999) - Number(b[1]?.order ?? 999)).map(([nodeId, n]) => {
    const capId = String(n?.capabilityId || 'pf.verify.run');
    const cap = CAPABILITY_OPTIONS.find((c) => c.capabilityId === capId) || CAPABILITY_OPTIONS[3];
    return {
      nodeId, customTitle: n?.title || '', type: cap.type, capabilityId: capId, role: n?.role || cap.role,
      sandboxMode: n?.sandboxMode || cap.sandboxMode, emits: Array.isArray(n?.emits) ? n.emits : cap.emits,
      rejectTo: n?.rejectTo || '', maxRetries: n?.maxRetries ?? 3, slot: n?.input?.slot || (capId === 'pf.verify.run' ? 'slot:test' : ''),
    };
  });
}

function sanitizeBlockRewinds(blocks) {
  blocks.forEach((b, i) => {
    if (!b.rejectTo) return;
    const ti = blocks.findIndex((x) => x.nodeId === b.rejectTo);
    if (ti < 0 || ti >= i) b.rejectTo = '';
  });
}

function makeBlockFromType(type, blocks) {
  const cap = CAPABILITY_OPTIONS.find((c) => c.type === type) || CAPABILITY_OPTIONS[3];
  let n = blocks.length + 1;
  while (blocks.some((b) => b.nodeId === `${type}_step_${n}`)) n += 1;
  return {
    nodeId: `${type}_step_${n}`, customTitle: state.lang === 'en' ? cap.defaultTitleEn : cap.defaultTitleZh,
    type: cap.type, capabilityId: cap.capabilityId, role: cap.role, sandboxMode: cap.sandboxMode,
    emits: [...cap.emits], rejectTo: '', maxRetries: 3, slot: cap.defaultSlot || '',
  };
}

function hydrateWsConfig(activeWs) {
  if (!activeWs) return;
  const entries = Object.entries(activeWs.slots || {});
  state.wsConfigDraft = {
    workflowId: activeWs.workflowId || '', defaultLane: activeWs.default_lane || 'draft',
    slotsList: entries.map(([name, command]) => ({ name, command: String(command || '') })),
    originalSlotNames: entries.map(([name]) => name), newSlotName: '', newSlotCmd: '',
  };
}

async function refreshCore() {
  if (!state.token) return;
  const qs = wsQuery();
  const [stRes, propRes, rulesRes, tplRes] = await Promise.all([api(`/api/state${qs}`), api('/api/proposals'), api(`/api/rules${qs}`), api('/api/templates')]);
  if (stRes.ok) {
    state.snapshot = stRes.data;
    const wss = stRes.data.workspaces || [];
    if (!state.selectedWorkspaceId && wss.length > 0) state.selectedWorkspaceId = stRes.data.activeRun?.workspace_id || wss[0].workspace_id || '';
    hydrateWsConfig(wss.find((w) => w.workspace_id === state.selectedWorkspaceId) || wss[0]);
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
      const def = state.templates.find((t) => t.id === (state.snapshot?.focus?.workflowId || 'integrate-feature')) || state.templates[0];
      state.builderSourceId = def.id; state.builderBlocks = specToBuilderBlocks(def.spec); state.selectedBuilderIdx = 0;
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
    state.view = next; state.confirmAbort = false;
    if (window.location.hash !== `#${next}`) window.location.hash = `#${next}`;
    refreshViewData(next).then(() => render()); render();
  },
  selectWorkspace(wsId) {
    state.selectedWorkspaceId = wsId;
    const match = (state.snapshot?.runs || []).find((r) => r.workspace_id === wsId);
    state.selectedRunId = match ? match.run_id : ''; state.planResult = null; state.confirmAbort = false;
    refreshCore();
  },
  selectRun(runId) { state.selectedRunId = runId; state.planResult = null; state.confirmAbort = false; refreshCore(); },
  toggleTheme() { state.theme = state.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = state.theme; render(); },
  toggleLang() { state.lang = state.lang === 'zh' ? 'en' : 'zh'; document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en'; render(); },
  openModal(name) { state.modal = name; render(); },
  closeModal() { state.modal = null; render(); },
  openDrawer(item) { state.drawerItem = item; state.drawerTab = 'rules'; render(); },
  closeDrawer() { state.drawerItem = null; render(); },
  setDrawerTab(t) { state.drawerTab = t; render(); },
  updateDryrunForm(p, r = true) { Object.assign(state.dryrunForm, p); if (r) render(); },
  updateRuleDraft(p, r = true) { Object.assign(state.ruleDraft, p); if (r) render(); },
  updateMcpDraft(p, r = true) { Object.assign(state.mcpDraft, p); if (r) render(); },
  fillShortCode(intrId, code) { state.shortCodeDrafts[intrId] = code || ''; render(); },
  toggleAbortConfirm(v) { state.confirmAbort = v !== undefined ? Boolean(v) : !state.confirmAbort; render(); },
  openInDryrun(item) { state.drawerItem = null; state.dryrunForm.actionId = item.id || item.nodeId || 'edit_impl'; if (item.targetPath) state.dryrunForm.targetPath = item.targetPath; actions.navigate('builder'); },
  startSampleDryrun() { state.dryrunForm = { actionId: 'edit_impl', targetPath: 'src/billing/refund.js', changedFiles: 3, mockReadDocs: [], mockChecks: [] }; actions.navigate('builder'); actions.runDryrun(); },
  async copyText(text) {
    try { await navigator.clipboard.writeText(text); setFeedback('', state.lang === 'zh' ? '已复制到剪贴板。' : 'Copied.'); }
    catch { setFeedback(state.lang === 'zh' ? '请手动复制。' : 'Copy blocked.'); }
  },
  async runDryrun() {
    const res = await api('/api/explain', { method: 'POST', body: { workspaceId: state.selectedWorkspaceId || undefined, runId: state.selectedRunId || undefined, ...state.dryrunForm } });
    if (res.ok) { state.dryrunResult = res.data; setFeedback('', ''); } else setFeedback(res.data.message || res.data.error || 'Explain failed');
  },
  async toggleFindWay(forceClose = false) {
    if (forceClose || state.planResult) { state.planResult = null; return render(); }
    if (!state.selectedRunId) return;
    const res = await api(`/api/plan/${encodeURIComponent(state.selectedRunId)}`);
    if (res.ok) { state.planResult = res.data; setFeedback('', ''); } else setFeedback(res.data.message || res.data.error || 'Plan failed');
  },
  abortRun(runId) { state.confirmAbort = false; return runMutation(`/api/runs/${encodeURIComponent(runId)}/abort`, { method: 'POST', body: { reason: 'Stopped from Workbench' } }, state.lang === 'zh' ? '任务已中止。' : 'Run aborted.'); },
  loadTemplateIntoBuilder(tplId) {
    const tpl = state.templates.find((t) => t.id === tplId);
    if (!tpl) return;
    state.builderSourceId = tpl.id; state.builderTemplateId = tpl.source === 'factory' ? `${tpl.id}-custom` : tpl.id;
    state.builderLane = tpl.spec?.lane || 'integrate'; state.builderBlocks = specToBuilderBlocks(tpl.spec); state.selectedBuilderIdx = 0; render();
  },
  selectBuilderBlock(idx) { state.selectedBuilderIdx = idx; render(); },
  refreshBuilderView() { render(); },
  addBuilderBlock(type) { state.builderBlocks.push(makeBlockFromType(type, state.builderBlocks)); state.selectedBuilderIdx = state.builderBlocks.length - 1; render(); },
  insertBuilderBlock(idx, type = 'verify') { state.builderBlocks.splice(idx, 0, makeBlockFromType(type, state.builderBlocks)); sanitizeBlockRewinds(state.builderBlocks); state.selectedBuilderIdx = idx; render(); },
  moveBuilderBlock(idx, delta) {
    const arr = state.builderBlocks; const j = idx + delta;
    if (j < 0 || j >= arr.length) return;
    const tmp = arr[idx]; arr[idx] = arr[j]; arr[j] = tmp; sanitizeBlockRewinds(arr);
    if (state.selectedBuilderIdx === idx) state.selectedBuilderIdx = j; else if (state.selectedBuilderIdx === j) state.selectedBuilderIdx = idx;
    render();
  },
  reorderBuilderBlock(fromIdx, toIdx) {
    const arr = state.builderBlocks;
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= arr.length || toIdx >= arr.length || fromIdx === toIdx) return;
    const selId = arr[state.selectedBuilderIdx]?.nodeId;
    const [moved] = arr.splice(fromIdx, 1); arr.splice(toIdx, 0, moved); sanitizeBlockRewinds(arr);
    const nextSel = arr.findIndex((b) => b.nodeId === selId); state.selectedBuilderIdx = nextSel >= 0 ? nextSel : toIdx; render();
  },
  removeBuilderBlock(idx) {
    if (state.builderBlocks.length <= 1) return;
    state.builderBlocks.splice(idx, 1); sanitizeBlockRewinds(state.builderBlocks);
    state.selectedBuilderIdx = Math.min(state.selectedBuilderIdx, state.builderBlocks.length - 1); render();
  },
  updateBuilderBlock(idx, patch, rerender = false) { if (state.builderBlocks[idx]) { Object.assign(state.builderBlocks[idx], patch); if (rerender) render(); } },
  updateBuilderBlockTitle(idx, val) {
    const blk = state.builderBlocks[idx];
    if (!blk) return;
    blk.customTitle = val;
    const el = typeof document !== 'undefined' ? document.querySelector(`.step-row[data-step-idx="${idx}"] .step-name`) : null;
    if (el) el.textContent = val || resolveMeta(blk.nodeId, state.lang).title;
  },
  setBuilderBlockCapability(idx, capabilityId) {
    const blk = state.builderBlocks[idx];
    if (!blk) return;
    const cap = CAPABILITY_OPTIONS.find((c) => c.capabilityId === capabilityId) || CAPABILITY_OPTIONS[3];
    Object.assign(blk, { capabilityId: cap.capabilityId, type: cap.type, sandboxMode: cap.sandboxMode, emits: [...cap.emits], slot: cap.capabilityId === 'pf.verify.run' ? (blk.slot || 'slot:test') : '' });
    render();
  },
  async saveTemplateSpec(spec, bindToWorkspace = false) {
    const res = await api('/api/templates', { method: 'POST', body: { id: spec.id, spec } });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Template save failed');
    if (bindToWorkspace && state.selectedWorkspaceId) {
      const bRes = await api(`/api/workspaces/${encodeURIComponent(state.selectedWorkspaceId)}/config`, { method: 'POST', body: { workflowId: spec.id, defaultLane: spec.lane } });
      if (!bRes.ok) return setFeedback(bRes.data.message || bRes.data.error || 'Bind failed');
    }
    setFeedback('', state.lang === 'zh' ? `模板 ${spec.id} 已保存${bindToWorkspace ? '并绑定' : ''}。` : `Saved ${spec.id}.`);
    await refreshCore();
  },
  deleteTemplate: (id) => runMutation(`/api/templates/${encodeURIComponent(id)}`, { method: 'DELETE' }, state.lang === 'zh' ? `已删除模板 ${id}` : `Deleted ${id}`),
  updateSlotRow(idx, cmd) { if (state.wsConfigDraft.slotsList[idx]) state.wsConfigDraft.slotsList[idx].command = cmd; },
  removeSlotRow(idx) { state.wsConfigDraft.slotsList.splice(idx, 1); render(); },
  addSlotRow(presetName = '', presetCmd = '') {
    const d = state.wsConfigDraft;
    let raw = String(presetName || d.newSlotName || '').trim();
    if (raw.startsWith('slot:')) raw = raw.slice(5).trim();
    const cmd = String(presetCmd || d.newSlotCmd || '').trim();
    if (!raw) return setFeedback(state.lang === 'zh' ? '请填写槽位名称。' : 'Slot name required.');
    if (d.slotsList.some((s) => s.name === raw)) return setFeedback(state.lang === 'zh' ? `槽位 slot:${raw} 已存在。` : `Slot ${raw} exists.`);
    d.slotsList.push({ name: raw, command: cmd });
    if (!presetName) { d.newSlotName = ''; d.newSlotCmd = ''; }
    setFeedback('', '');
  },
  saveWorkspaceConfig(wsId) {
    const d = state.wsConfigDraft; const slots = {};
    for (const orig of d.originalSlotNames || []) slots[orig] = null;
    for (const row of d.slotsList || []) if (String(row.name || '').trim()) slots[String(row.name).trim()] = String(row.command || '').trim();
    return runMutation(`/api/workspaces/${encodeURIComponent(wsId)}/config`, { method: 'POST', body: { workflowId: d.workflowId, defaultLane: d.defaultLane, slots } }, state.lang === 'zh' ? '项目配置与检查槽位已保存。' : 'Workspace config saved.');
  },
  bindWorkspaceTemplate: (wsId, workflowId) => runMutation(`/api/workspaces/${encodeURIComponent(wsId)}/config`, { method: 'POST', body: { workflowId } }, state.lang === 'zh' ? '已设为当前项目默认模板。' : 'Template bound.'),
  async importConfigText(rawText) {
    let parsed; try { parsed = JSON.parse(String(rawText || '')); } catch { return setFeedback(state.lang === 'zh' ? 'JSON 格式无效。' : 'Invalid JSON.'); }
    const out = await runMutation('/api/templates/import', { method: 'POST', body: { workspaceId: state.selectedWorkspaceId || undefined, config: parsed } }, state.lang === 'zh' ? '已提交为待确认提案。' : 'Queued import proposal.');
    if (out) state.importConfigText = '';
  },
  toggleRuleCreator(open) { state.creatingRule = open; render(); },
  applyRulePreset(pr) { Object.assign(state.ruleDraft, { kind: pr.kind, matchTarget: pr.matchTarget, requirement: pr.requirement, outcome: pr.outcome, scope: pr.scope, title: pr.title }); state.creatingRule = true; render(); },
  async createRule() {
    const f = state.ruleDraft;
    const out = await runMutation('/api/rules', {
      method: 'POST',
      body: { workspaceId: state.selectedWorkspaceId || undefined, runId: f.scope === 'run' ? state.selectedRunId : undefined, kind: f.kind, target: f.matchTarget.trim(), requirement: f.requirement.trim(), scope: f.scope, outcome: f.outcome, title: f.title.trim() || resolveMeta(f.kind, state.lang).title, description: f.title.trim() || `${f.matchTarget} -> ${f.requirement}` },
    }, state.lang === 'zh' ? '规则已生效。' : 'Rule saved.');
    if (out) { state.ruleDraft.title = ''; state.creatingRule = false; render(); }
  },
  startEditRule(rule) {
    if (state.editingRuleId === rule.id) { state.editingRuleId = null; state.ruleEditDraft = null; return render(); }
    state.editingRuleId = rule.id;
    state.ruleEditDraft = { title: rule.title || '', target: rule.target || '*', requirement: rule.requirement || '', outcome: rule.outcome || 'deny', description: rule.description || '' };
    render();
  },
  cancelEditRule() { state.editingRuleId = null; state.ruleEditDraft = null; render(); },
  updateRuleEditDraft(patch) { if (state.ruleEditDraft) Object.assign(state.ruleEditDraft, patch); },
  async saveRuleEdit(ruleId) {
    const ed = state.ruleEditDraft;
    if (!ed) return;
    const out = await runMutation(`/api/rules/${encodeURIComponent(ruleId)}`, { method: 'PATCH', body: { title: ed.title.trim(), target: ed.target.trim(), requirement: ed.requirement.trim(), outcome: ed.outcome, description: ed.description } }, state.lang === 'zh' ? '规则已更新。' : 'Rule updated.');
    if (out) { state.editingRuleId = null; state.ruleEditDraft = null; render(); }
  },
  toggleRule: (r) => runMutation(`/api/rules/${encodeURIComponent(r.id)}`, { method: 'PATCH', body: { enabled: r.enabled === false } }),
  async deleteRule(id) {
    const out = await runMutation(`/api/rules/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (out && state.editingRuleId === id) { state.editingRuleId = null; state.ruleEditDraft = null; }
  },
  async approveProposal(id, scope, needsHumanAuth = false) {
    const body = { scope, workspaceId: state.selectedWorkspaceId || undefined };
    if (needsHumanAuth) { const unlock = await unlockHumanAuth(state, api); if (!unlock.ok) return setFeedback(unlock.error); body.authorityToken = unlock.authorityToken; }
    return runMutation(`/api/proposals/${encodeURIComponent(id)}/approve`, { method: 'POST', body }, state.lang === 'zh' ? '提案已批准启用。' : 'Proposal approved.');
  },
  discardProposal: (id) => runMutation(`/api/proposals/${encodeURIComponent(id)}/discard`, { method: 'POST', body: {} }),
  async probeAsset(id) {
    const res = await api(`/api/assets/${encodeURIComponent(id)}/probe`, { method: 'POST', body: {} });
    const okProbe = res.ok && res.data?.ok === true;
    setFeedback(okProbe ? '' : (res.data?.summary || res.data?.message || 'Probe failed'), okProbe ? (state.lang === 'zh' ? `连通通过：${res.data.summary || id}` : `Probe OK: ${id}`) : '');
  },
  deleteAsset: (kind, id) => runMutation(`/api/assets/${encodeURIComponent(id)}`, { method: 'DELETE' }, state.lang === 'zh' ? '已删除。' : 'Deleted.'),
  async allowMcp(id, command) {
    const unlock = await unlockHumanAuth(state, api);
    if (!unlock.ok) return setFeedback(unlock.error);
    const res = await api('/api/mcp/allowlist', { method: 'POST', body: { id, command, authorityToken: unlock.authorityToken } });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Allowlist update failed');
    Object.assign(state.mcpDraft, { id: '', command: '' });
    setFeedback('', state.lang === 'zh' ? '已加入白名单。' : 'Added to allowlist.');
    await refreshViewData('templates'); render();
  },
  async resolveInterrupt(intr, approved, opts = {}) {
    const body = { interruptId: intr.interruptId, approved, reason: opts.reason || '' };
    if (opts.shortCode) body.shortCode = opts.shortCode.trim();
    if (opts.useWebAuthn) { try { body.webauthn = await getWebAuthnAssertionPayload(api); } catch (e) { return setFeedback(e.message); } }
    const out = await runMutation(`/api/runs/${encodeURIComponent(intr.runId)}/${approved ? 'approve' : 'reject'}`, { method: 'POST', body }, approved ? (state.lang === 'zh' ? '已批准放行。' : 'Approved.') : (state.lang === 'zh' ? '已打回修改。' : 'Rejected.'));
    if (out) delete state.shortCodeDrafts[intr.interruptId];
  },
  async registerHardwareKey() {
    const res = await registerWebAuthnKey(state, api);
    if (!res.ok) return setFeedback(res.error);
    setFeedback('', state.lang === 'zh' ? '硬件密钥已注册。' : 'Key registered.'); await refreshCore();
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

  renderSidebar(state, actions); renderTopbar(state, actions); renderUrgentBanner(state, actions); renderDrawer(state, actions); renderModal(state, actions);
  const main = document.getElementById('main');
  if (!main) return;
  if (!state.token) {
    return clearAndAppend(main, h('div', { class: 'module-card' }, h('h1', { class: 'page-title' }, tr(state.lang, 'signInTitle')), h('p', { class: 'muted' }, tr(state.lang, 'signInDesc')), state.statusError ? h('div', { class: 'banner banner-bad' }, state.statusError) : null));
  }
  const notices = [
    state.statusError ? h('div', { class: 'banner banner-bad' }, h('span', null, state.statusError), h('button', { class: 'btn btn-sm', onClick: () => setFeedback('', '') }, '×')) : null,
    state.statusToast ? h('div', { class: 'banner banner-good' }, h('span', null, state.statusToast), h('button', { class: 'btn btn-sm', onClick: () => setFeedback('', '') }, '×')) : null,
  ].filter(Boolean);
  const viewNode = state.view === 'builder' ? renderBuilderView(state, actions) : state.view === 'templates' ? renderTemplatesView(state, actions) : renderRunView(state, actions);
  clearAndAppend(main, ...notices, viewNode);
  drawAllFlowSvgs();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(drawAllFlowSvgs);
  if (focusKey) {
    const restored = main.querySelector(`[data-focus-key="${focusKey}"]`);
    if (restored && typeof restored.focus === 'function') {
      restored.focus();
      if (selStart !== null && typeof restored.setSelectionRange === 'function') { try { restored.setSelectionRange(selStart, selEnd ?? selStart); } catch {} }
    }
  }
}

async function init() {
  await bootstrapAuthFromHash(state);
  state.view = readHashView();
  window.addEventListener('hashchange', () => { const next = readHashView(); if (next !== state.view) { state.view = next; refreshViewData(next).then(() => render()); render(); } });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (state.modal) actions.closeModal(); else if (state.drawerItem) actions.closeDrawer(); } });
  window.addEventListener('resize', () => drawAllFlowSvgs());
  render();
  if (state.token) { await refreshCore(); startSseLoop(state, { onEvent: () => refreshCore(), onStatusChange: () => renderTopbar(state, actions) }); }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') init();
