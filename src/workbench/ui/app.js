// Entry point for Zero-Build 4-Workspace Workbench UI (#run, #rules, #flows, #workspace).
// Preserves { h, formatTraceLine, foldCompletedTurn, shouldPierceCollapse } exports.
import { clearAndAppend, h } from './core/dom.js';
import { tr } from './core/i18n.js';
import { foldCompletedTurn, formatTraceLine, resolveMeta, shouldPierceCollapse } from './core/display.js';
import { TOKEN_STORAGE_KEY, UNLOCK_STORAGE_KEY, apiFetch, bootstrapAuthFromHash, getWebAuthnAssertionPayload, registerWebAuthnKey, startSseLoop, unlockHumanAuth } from './core/api.js';
import { renderSidebar, renderTopbar } from './components/shell.js';
import { renderDrawer, renderModal } from './components/drawer.js';
import { drawAllFlowSvgs } from './components/flow-track.js';
import { renderRunView } from './views/view-run.js';
import { renderRulesView } from './views/view-rules.js';
import { buildSpecFromBlocks, renderFlowsView } from './views/view-flows.js';
import { renderWorkspaceView } from './views/view-workspace.js';

export { h, formatTraceLine, foldCompletedTurn, shouldPierceCollapse };
const VIEW_ALIASES = { run: 'run', focus: 'run', approvals: 'run', audit: 'run', rules: 'rules', dryrun: 'rules', flows: 'flows', builder: 'flows', pipeline: 'flows', studio: 'flows', workspace: 'workspace', templates: 'workspace', assets: 'workspace' };
const urlTheme = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('theme') : '';
const initialDark = urlTheme === 'dark' ? true : urlTheme === 'light' ? false : (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)').matches : false);
const KNOWN_NODE_KEYS = new Set(['kind', 'title', 'capabilityId', 'order', 'role', 'sandboxMode', 'dependsOn', 'emits', 'rejectTo', 'maxRetries', 'input', 'skillId', 'docRefs', 'when', 'outputs', 'onFail', 'writableGlobs', 'requiredFacts', 'requireDistinctSession']);
const KNOWN_SPEC_KEYS = new Set(['id', 'lane', 'nodes', 'invariants']);
const state = {
  token: typeof sessionStorage !== 'undefined' ? (sessionStorage.getItem(TOKEN_STORAGE_KEY) || '') : '',
  unlockCode: typeof sessionStorage !== 'undefined' ? (sessionStorage.getItem(UNLOCK_STORAGE_KEY) || '') : '',
  lang: 'zh', theme: initialDark ? 'dark' : 'light', view: 'run', selectedWorkspaceId: '', selectedRunId: '',
  sseConnected: false, statusError: '', statusToast: '', snapshot: null, templates: [], studioAssets: null,
  capabilities: [], capabilityGroups: [], manifest: null, nodeFields: [], authorities: [], hookProbeResult: null,
  chainWizardOpen: false, chainWizardDraft: { target: 'src/**', scope: 'workspace', skillId: '', docPath: 'docs/TDD.md', checkRef: 'slot:test', titlePrefix: '' },
  nodeJsonErrors: {},
  rules: [], proposals: [], assets: [], proposalScopes: {}, auditData: null, dryrunResult: null, planResult: null,
  preflightResult: null, confirmAbort: false, confirmDetachWsId: '', drawerItem: null, drawerTab: 'rules', modal: null, shortCodeDrafts: {},
  jsonModalDraft: '', jsonModalError: '',
  attachDraft: { path: '', name: '', workflowId: '', defaultLane: 'draft', slotsList: [], probing: false, error: '', probe: null },
  builderSourceId: 'integrate-feature', builderTemplateId: 'custom-team-flow', builderLane: 'integrate', builderBlocks: [],
  builderSpecExtra: {}, builderInvariants: [], builderInvariantsCustom: false, builderDirty: false, builderInitialized: false,
  selectedBuilderIdx: 0, editingRuleId: null, ruleEditDraft: null, creatingRule: false,
  assetTab: 'skill', assetImportDraft: { skillPath: '', skillScope: 'workspace', docPath: '', docTitle: '' },
  wsConfigDraft: { workflowId: '', defaultLane: 'draft', slotsList: [], originalSlotNames: [], newSlotName: '', newSlotCmd: '' },
  wsConfigDirty: false, wsConfigServerChanged: false, wsConfigLoadedSig: '',
  importConfigText: '',
  dryrunForm: { actionId: 'edit_impl', lane: '', targetPath: 'src/billing/refund.js', changedFiles: 2, activeSkills: '', mockReadDocs: [], mockChecks: [], useDraftSpec: true },
  ruleDraft: { matchTarget: 'src/**', kind: 'require_read', phase: 'before_edit', requirement: 'docs/TDD.md', scope: 'workspace', outcome: 'deny', title: '' },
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
const pickExtra = (obj, known) => Object.fromEntries(Object.entries(obj || {}).filter(([k]) => !known.has(k)));
const touchBlocks = (resetDeps = false) => {
  if (resetDeps) state.builderBlocks.forEach((b) => { b.dependsOn = null; });
  sanitizeBlockRewinds(state.builderBlocks); state.builderDirty = true; render();
};
const setMsg = (ok, errMsg, okMsg) => (ok ? setFeedback('', okMsg) : setFeedback(errMsg));

const findCap = (capId) => state.capabilities.find((c) => c.id === capId) || state.capabilities[0] || { id: capId || 'pf.verify.run', group: 'verify', role: 'solo', sandboxMode: 'read-only', emits: ['pf.verify.code_ok'] };
function specToBuilderBlocks(spec) {
  state.builderSpecExtra = pickExtra(spec, KNOWN_SPEC_KEYS); state.builderInvariants = Array.isArray(spec?.invariants) ? spec.invariants : []; state.builderInvariantsCustom = false;
  return Object.entries(spec?.nodes || {}).sort((a, b) => Number(a[1]?.order ?? 999) - Number(b[1]?.order ?? 999)).map(([nodeId, n]) => {
    const capId = String(n?.capabilityId || 'pf.verify.run'), cap = findCap(capId), inp = n?.input && typeof n.input === 'object' ? { ...n.input } : {};
    const slot = inp.slot || (capId === 'pf.verify.run' ? 'slot:test' : ''); delete inp.slot;
    return {
      nodeId, kind: n?.kind || 'atomic', order: n?.order ?? undefined, customTitle: n?.title || '', type: cap.type || cap.group || 'verify', capabilityId: capId, role: n?.role || cap.role || 'solo', sandboxMode: n?.sandboxMode || cap.sandboxMode || 'read-only',
      emits: Array.isArray(n?.emits) ? [...n.emits] : [...(cap.emits || [])], rejectTo: n?.rejectTo || '', maxRetries: n?.maxRetries ?? 3, slot, skillId: n?.skillId || '',
      docRefs: Array.isArray(n?.docRefs) ? [...n.docRefs] : [], when: n?.when ?? null, inputExtra: Object.keys(inp).length > 0 ? inp : null, outputs: n?.outputs ?? null, onFail: n?.onFail ?? null,
      writableGlobs: Array.isArray(n?.writableGlobs) ? [...n.writableGlobs] : null, requiredFacts: Array.isArray(n?.requiredFacts) ? [...n.requiredFacts] : null,
      dependsOn: Array.isArray(n?.dependsOn) ? [...n.dependsOn] : null, requireDistinctSession: Boolean(n?.requireDistinctSession), extra: pickExtra(n, KNOWN_NODE_KEYS),
    };
  });
}
function sanitizeBlockRewinds(blocks) {
  const validIds = new Set(blocks.map((b) => b.nodeId));
  blocks.forEach((b, i) => {
    if (Array.isArray(b.dependsOn)) b.dependsOn = b.dependsOn.filter((d) => validIds.has(d) && blocks.findIndex((x) => x.nodeId === d) < i);
    if (b.rejectTo) { const ti = blocks.findIndex((x) => x.nodeId === b.rejectTo); if (ti < 0 || ti >= i) b.rejectTo = ''; }
  });
}
function makeBlockFromType(capOrId, blocks) {
  const cap = typeof capOrId === 'object' && capOrId ? capOrId : (state.capabilities.find((c) => c.id === capOrId || c.group === capOrId) || { id: 'pf.verify.run', group: 'verify', role: 'implementer', sandboxMode: 'read-only', emits: ['pf.verify.code_ok'], supportsSlot: true });
  const base = String(cap.group || 'step'); let n = blocks.length + 1; while (blocks.some((b) => b.nodeId === `${base}_step_${n}`)) n += 1;
  return {
    nodeId: `${base}_step_${n}`, kind: 'atomic', order: undefined, customTitle: resolveMeta(cap.id, state.lang).title || cap.id, type: cap.group || 'verify', capabilityId: cap.id, role: cap.defaultRole || cap.role || 'solo',
    sandboxMode: cap.defaultSandbox || cap.sandboxMode || 'read-only', emits: [...(cap.emits || [])], rejectTo: '', maxRetries: 3, slot: cap.supportsSlot ? 'slot:test' : '',
    skillId: '', docRefs: [], when: null, inputExtra: null, outputs: null, onFail: null, writableGlobs: null, requiredFacts: null, dependsOn: null, requireDistinctSession: false, extra: {},
  };
}
function hydrateWsConfig(activeWs, force = false) {
  if (!activeWs) return;
  const slotsSorted = Object.entries(activeWs.slots || {}).sort((a, b) => a[0].localeCompare(b[0])), sig = JSON.stringify({ w: activeWs.workflowId || '', l: activeWs.default_lane || 'draft', s: slotsSorted });
  if (!force && state.wsConfigDirty) { if (state.wsConfigLoadedSig && state.wsConfigLoadedSig !== sig) state.wsConfigServerChanged = true; return; }
  state.wsConfigDraft = { workflowId: activeWs.workflowId || '', defaultLane: activeWs.default_lane || 'draft', slotsList: slotsSorted.map(([name, command]) => ({ name, command: String(command || '') })), originalSlotNames: slotsSorted.map(([name]) => name), newSlotName: '', newSlotCmd: '' };
  state.wsConfigDirty = false; state.wsConfigServerChanged = false; state.wsConfigLoadedSig = sig;
}

async function refreshCore() {
  if (!state.token) return;
  const qs = wsQuery();
  const reqs = [api(`/api/state${qs}`), api('/api/proposals'), api(`/api/rules${qs}`), api('/api/templates')];
  if (!state.manifest) reqs.push(api('/api/manifest'));
  const [stRes, propRes, rulesRes, tplRes, manRes] = await Promise.all(reqs);
  if (manRes?.ok && Array.isArray(manRes.data?.capabilities)) {
    state.manifest = manRes.data;
    state.capabilities = manRes.data.capabilities;
    state.capabilityGroups = Array.isArray(manRes.data.capabilityGroups) ? manRes.data.capabilityGroups : [];
    state.nodeFields = Array.isArray(manRes.data.nodeFields) ? manRes.data.nodeFields : [];
  }
  if (stRes.ok) {
    state.snapshot = stRes.data;
    const wss = stRes.data.workspaces || [];
    if (wss.length > 0 && (!state.selectedWorkspaceId || !wss.some((w) => w.workspace_id === state.selectedWorkspaceId))) {
      state.selectedWorkspaceId = stRes.data.activeRun?.workspace_id || wss[0].workspace_id || '';
      state.selectedRunId = '';
    } else if (wss.length === 0) { state.selectedWorkspaceId = ''; state.selectedRunId = ''; }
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
    if (!state.builderInitialized && !state.builderDirty && state.builderBlocks.length === 0 && state.templates.length > 0) {
      const def = state.templates.find((t) => t.id === (state.snapshot?.focus?.workflowId || 'integrate-feature')) || state.templates[0];
      state.builderSourceId = def.id; state.builderLane = def.spec?.lane || 'integrate';
      state.builderBlocks = specToBuilderBlocks(def.spec); state.selectedBuilderIdx = 0; state.builderInitialized = true;
    }
  }
  await refreshViewData(state.view);
  render();
}

async function refreshViewData(view) {
  if (!state.token) return;
  if (view === 'run') {
    const aRes = await api(`/api/audit${wsQuery()}`);
    if (aRes.ok) state.auditData = aRes.data;
  } else {
    const wsQs = state.selectedWorkspaceId ? `?workspaceId=${encodeURIComponent(state.selectedWorkspaceId)}` : '';
    const extraReqs = [api('/api/studio/assets'), api(`/api/assets${wsQs}`)];
    if (view === 'workspace') extraReqs.push(api(`/api/authorities${wsQs}`));
    const [sRes, aRes, authRes] = await Promise.all(extraReqs);
    if (sRes.ok) state.studioAssets = sRes.data;
    if (aRes.ok) state.assets = Array.isArray(aRes.data?.assets) ? aRes.data.assets : [];
    if (authRes?.ok) state.authorities = Array.isArray(authRes.data?.authorities) ? authRes.data.authorities : [];
  }
}
const actions = {
  navigate(view) {
    const next = VIEW_ALIASES[view] || 'run';
    state.view = next; state.confirmAbort = false; state.drawerItem = null; state.modal = null;
    if (window.location.hash !== `#${next}`) window.location.hash = `#${next}`;
    refreshViewData(next).then(() => render()); render();
  },
  selectWorkspace(wsId) {
    state.selectedWorkspaceId = wsId; state.wsConfigDirty = false; state.preflightResult = null;
    const match = (state.snapshot?.runs || []).find((r) => r.workspace_id === wsId);
    state.selectedRunId = match ? match.run_id : ''; state.planResult = null; state.confirmAbort = false;
    refreshCore();
  },
  selectRun(runId) { state.selectedRunId = runId; state.planResult = null; state.confirmAbort = false; refreshCore(); },
  toggleTheme() { state.theme = state.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = state.theme; render(); },
  toggleLang() { state.lang = state.lang === 'zh' ? 'en' : 'zh'; document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en'; render(); },
  openModal(name) { state.modal = name; render(); },
  openAttachModal() { state.attachDraft = { path: '', name: '', workflowId: '', defaultLane: 'draft', slotsList: [], probing: false, error: '', probe: null }; state.modal = 'attach-workspace'; render(); },
  closeModal() { state.modal = null; render(); },
  async probeAttachDir() {
    const d = state.attachDraft;
    if (!String(d.path || '').trim()) { d.error = state.lang === 'zh' ? '请填写本地项目目录路径。' : 'Path required.'; return render(); }
    d.probing = true; d.error = ''; render();
    const res = await api('/api/workspaces/probe', { method: 'POST', body: { path: d.path.trim() } });
    d.probing = false;
    if (!res.ok) { d.probe = null; d.error = res.data?.message || res.data?.error || 'Probe failed'; return render(); }
    d.probe = res.data;
    if (!d.name) d.name = res.data.name || '';
    d.slotsList = Object.entries(res.data.suggestedSlots || {}).map(([name, command]) => ({ name, command: String(command || '') }));
    render();
  },
  addAttachSlot(name, command) {
    const list = state.attachDraft.slotsList;
    if (!list.some((s) => s.name === name)) { list.push({ name, command }); render(); }
  },
  removeAttachSlot(idx) { state.attachDraft.slotsList.splice(idx, 1); render(); },
  async attachWorkspaceFromModal() {
    const d = state.attachDraft;
    if (!String(d.path || '').trim()) { d.error = state.lang === 'zh' ? '请填写本地项目目录路径。' : 'Path required.'; return render(); }
    const slots = {};
    for (const s of d.slotsList || []) if (String(s.name || '').trim() && String(s.command || '').trim()) slots[String(s.name).trim()] = String(s.command).trim();
    const res = await api('/api/workspaces/attach', { method: 'POST', body: { path: d.path.trim(), name: d.name?.trim() || undefined, defaultLane: d.defaultLane, workflowId: d.workflowId || undefined, slots } });
    if (!res.ok) { d.error = res.data?.message || res.data?.error || 'Attach failed'; return render(); }
    state.modal = null; state.selectedWorkspaceId = res.data.workspaceId; state.selectedRunId = ''; state.wsConfigDirty = false;
    setFeedback('', state.lang === 'zh' ? `已绑定项目目录 ${res.data.name}` : `Bound ${res.data.name}`);
    await refreshCore();
  },
  toggleDetachConfirm(wsId) { state.confirmDetachWsId = wsId || ''; render(); },
  async detachWorkspace(wsId) {
    state.confirmDetachWsId = '';
    const out = await runMutation(`/api/workspaces/${encodeURIComponent(wsId)}`, { method: 'DELETE' }, state.lang === 'zh' ? '已解除项目目录绑定。' : 'Workspace detached.');
    if (out && state.selectedWorkspaceId === wsId) { state.selectedWorkspaceId = ''; state.selectedRunId = ''; state.wsConfigDirty = false; await refreshCore(); }
  },
  openDrawer(item) { state.drawerItem = item; state.drawerTab = 'rules'; render(); },
  closeDrawer() { state.drawerItem = null; render(); },
  setDrawerTab(t) { state.drawerTab = t; render(); },
  updateDryrunForm(p, r = true) { Object.assign(state.dryrunForm, p); if (r) render(); },
  updateRuleDraft(p, r = true) { Object.assign(state.ruleDraft, p); if (r) render(); },
  updateMcpDraft(p, r = true) { Object.assign(state.mcpDraft, p); if (r) render(); },
  fillShortCode(intrId, code) { state.shortCodeDrafts[intrId] = code || ''; render(); },
  toggleAbortConfirm(v) { state.confirmAbort = v !== undefined ? Boolean(v) : !state.confirmAbort; render(); },
  openInDryrun(item) { state.drawerItem = null; state.dryrunForm.actionId = item.id || item.nodeId || 'edit_impl'; if (item.targetPath) state.dryrunForm.targetPath = item.targetPath; actions.navigate('rules'); },
  startSampleDryrun() { Object.assign(state.dryrunForm, { actionId: 'edit_impl', targetPath: 'src/billing/refund.js', changedFiles: 3, mockReadDocs: [], mockChecks: [] }); actions.navigate('rules'); actions.runDryrun(); },
  refreshRender() { render(); },
  loadTemplateToBuilder(tplId) { actions.loadTemplateIntoBuilder(tplId); },
  resolveTemplateDrift: (tplId, action) => runMutation(`/api/studio/templates/${encodeURIComponent(tplId)}/upstream`, { method: 'POST', body: { action } }, state.lang === 'zh' ? '已处理模板同步。' : 'Template sync updated.'),
  async probeGuardHook() {
    const res = await api('/api/guard/probe', { method: 'POST', body: { workspaceId: state.selectedWorkspaceId || undefined } });
    if (!res.ok) return setFeedback(res.data?.message || res.data?.error || 'Probe failed');
    state.hookProbeResult = res.data;
    setFeedback('', state.lang === 'zh' ? `钩子自检通过：${res.data.code} (${res.data.enforcementGrade})` : `Probe OK: ${res.data.code}`);
    await refreshCore();
  },
  async startNewRun() {
    const res = await api('/api/runs/start', { method: 'POST', body: { workspaceId: state.selectedWorkspaceId || undefined, workflowId: state.wsConfigDraft?.workflowId || undefined, lane: state.wsConfigDraft?.defaultLane || undefined } });
    if (!res.ok) return setFeedback(res.data?.message || res.data?.error || 'Start run failed');
    state.selectedRunId = res.data.runId || '';
    setFeedback('', state.lang === 'zh' ? `已启动新任务 ${state.selectedRunId}` : `Started ${state.selectedRunId}`);
    await refreshCore();
  },
  async promoteRun(runId) {
    const res = await api(`/api/runs/${encodeURIComponent(runId)}/promote`, { method: 'POST', body: { isolationMode: 'in-place-audited' } });
    if (!res.ok) return setFeedback(res.data?.message || res.data?.error || 'Promote failed');
    state.selectedRunId = res.data.runId || '';
    setFeedback('', state.lang === 'zh' ? `已升格为正式合入 ${state.selectedRunId}` : `Promoted ${state.selectedRunId}`);
    await refreshCore();
  },
  async exportWorkspaceJson(wsId) {
    const res = await api(`/api/workspaces/${encodeURIComponent(wsId)}/export`);
    if (!res.ok) return setFeedback(res.data?.message || res.data?.error || 'Export failed');
    state.jsonModalDraft = JSON.stringify(res.data, null, 2); state.jsonModalError = ''; state.modal = 'json-export'; render();
  },
  async revokeAuthority(authId) {
    const out = await runMutation(`/api/authorities/${encodeURIComponent(authId)}/revoke`, { method: 'POST', body: {} }, state.lang === 'zh' ? '凭证已吊销。' : 'Authority revoked.');
    if (out) { await refreshViewData('workspace'); render(); }
  },
  toggleChainWizard(open) { state.chainWizardOpen = open; render(); },
  async createChainRuleWizard(cw) {
    const base = String(cw.titlePrefix || cw.target || 'chain').trim(), tgt = String(cw.target || 'src/**').trim() || 'src/**', sc = cw.scope || 'workspace';
    const items = [];
    if (String(cw.skillId || '').trim()) items.push({ kind: 'require_skill', phase: 'before_edit', requirement: cw.skillId.trim(), title: `${base}: 载入技能` });
    if (String(cw.docPath || '').trim()) items.push({ kind: 'require_read', phase: 'before_edit', requirement: cw.docPath.trim(), title: `${base}: 必读文档` });
    if (String(cw.checkRef || '').trim()) items.push({ kind: 'require_check', phase: 'before_land', requirement: cw.checkRef.trim(), title: `${base}: 必过检查` });
    if (items.length === 0) return setFeedback(state.lang === 'zh' ? '请至少填写一项技能、文档或检查。' : 'Fill at least one step.');
    for (const it of items) {
      const res = await api('/api/rules', { method: 'POST', body: { workspaceId: state.selectedWorkspaceId || undefined, runId: sc === 'run' ? state.selectedRunId : undefined, ...it, target: tgt, scope: sc, outcome: 'deny' } });
      if (!res.ok) return setFeedback(res.data?.message || res.data?.error || 'Chain rule failed');
    }
    state.chainWizardOpen = false;
    setFeedback('', state.lang === 'zh' ? `已生成 ${items.length} 条联动规则。` : `Created ${items.length} chain rules.`);
    await refreshCore();
  },
  async copyText(text) {
    try { await navigator.clipboard.writeText(text); setFeedback('', state.lang === 'zh' ? '已复制到剪贴板。' : 'Copied.'); } catch { setFeedback(state.lang === 'zh' ? '请手动复制。' : 'Copy blocked.'); }
  },
  async runDryrun() {
    const f = state.dryrunForm, tps = String(f.targetPath || '').split(',').map((s) => s.trim()).filter(Boolean), sks = String(f.activeSkills || '').split(',').map((s) => s.trim()).filter(Boolean);
    const body = { workspaceId: state.selectedWorkspaceId || undefined, runId: state.selectedRunId || undefined, actionId: f.actionId, changedFiles: Number(f.changedFiles) || 0, targetPath: tps[0] || '', targetPaths: tps, activeSkills: sks, mockReadDocs: f.mockReadDocs || [], mockChecks: f.mockChecks || [], ...(f.lane ? { lane: f.lane } : {}), ...(f.useDraftSpec && state.builderBlocks.length > 0 ? { spec: buildSpecFromBlocks(state) } : {}) };
    const res = await api('/api/explain', { method: 'POST', body });
    if (res.ok) { state.dryrunResult = res.data; setFeedback('', ''); } else setFeedback(res.data.message || res.data.error || 'Explain failed');
  },
  async toggleFindWay(forceClose = false) {
    if (forceClose || state.planResult) { state.planResult = null; return render(); }
    if (!state.selectedRunId) return;
    const res = await api(`/api/plan/${encodeURIComponent(state.selectedRunId)}`);
    if (res.ok) { state.planResult = res.data; setFeedback('', ''); } else setFeedback(res.data.message || res.data.error || 'Plan failed');
  },
  abortRun(runId) { state.confirmAbort = false; return runMutation(`/api/runs/${encodeURIComponent(runId)}/abort`, { method: 'POST', body: { reason: 'Stopped from Workbench' } }, state.lang === 'zh' ? '任务已中止。' : 'Run aborted.'); },
  refreshRunRules(runId) { return runMutation(`/api/runs/${encodeURIComponent(runId)}/refresh-rules`, { method: 'POST', body: {} }, state.lang === 'zh' ? '最新规则已应用到当前任务。' : 'Applied latest rules to run.'); },
  loadTemplateIntoBuilder(tplId) {
    const tpl = state.templates.find((t) => t.id === tplId); if (!tpl) return;
    state.builderSourceId = tpl.id; state.builderTemplateId = tpl.source === 'factory' ? `${tpl.id}-custom` : (tpl.spec?.id || tpl.id); state.builderLane = tpl.spec?.lane || 'integrate';
    state.builderBlocks = specToBuilderBlocks(tpl.spec); state.builderDirty = false; state.builderInitialized = true; state.selectedBuilderIdx = 0; state.preflightResult = null; render();
  },
  startBlankWorkflow() { state.builderSourceId = ''; state.builderTemplateId = 'custom-workflow'; state.builderLane = 'draft'; state.builderBlocks = []; state.builderSpecExtra = {}; state.builderInvariants = []; state.builderInvariantsCustom = false; state.builderDirty = true; state.builderInitialized = true; state.selectedBuilderIdx = 0; state.preflightResult = null; render(); },
  selectBuilderBlock(idx) { state.selectedBuilderIdx = idx; render(); },
  refreshBuilderView() { render(); },
  addBuilderBlock(type) { const blk = makeBlockFromType(type, state.builderBlocks); blk.dependsOn = state.builderBlocks.length > 0 ? [state.builderBlocks[state.builderBlocks.length - 1].nodeId] : []; state.builderBlocks.push(blk); state.selectedBuilderIdx = state.builderBlocks.length - 1; touchBlocks(); },
  insertBuilderBlock(idx, type = 'verify') { state.builderBlocks.splice(idx, 0, makeBlockFromType(type, state.builderBlocks)); state.selectedBuilderIdx = idx; touchBlocks(true); },
  moveBuilderBlock(idx, delta) { const arr = state.builderBlocks, j = idx + delta; if (j < 0 || j >= arr.length) return; [arr[idx], arr[j]] = [arr[j], arr[idx]]; if (state.selectedBuilderIdx === idx) state.selectedBuilderIdx = j; else if (state.selectedBuilderIdx === j) state.selectedBuilderIdx = idx; touchBlocks(true); },
  reorderBuilderBlock(fromIdx, toIdx) {
    const arr = state.builderBlocks;
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= arr.length || toIdx >= arr.length || fromIdx === toIdx) return;
    const selId = arr[state.selectedBuilderIdx]?.nodeId, [moved] = arr.splice(fromIdx, 1);
    arr.splice(toIdx, 0, moved);
    const nextSel = arr.findIndex((b) => b.nodeId === selId); state.selectedBuilderIdx = nextSel >= 0 ? nextSel : toIdx;
    touchBlocks(true);
  },
  removeBuilderBlock(idx) {
    if (state.builderBlocks.length === 0) return;
    state.builderBlocks.splice(idx, 1);
    state.selectedBuilderIdx = Math.max(0, Math.min(state.selectedBuilderIdx, state.builderBlocks.length - 1));
    touchBlocks();
  },
  updateBuilderBlock(idx, patch, rerender = false) { if (state.builderBlocks[idx]) { Object.assign(state.builderBlocks[idx], patch); state.builderDirty = true; if (rerender) render(); } },
  renameBuilderNodeId(idx, rawId) {
    const blk = state.builderBlocks[idx], nextId = String(rawId || '').trim();
    if (!blk || !nextId || nextId === blk.nodeId || state.builderBlocks.some((b, i) => i !== idx && b.nodeId === nextId)) return;
    const prevId = blk.nodeId; blk.nodeId = nextId;
    for (const b of state.builderBlocks) {
      if (b.rejectTo === prevId) b.rejectTo = nextId;
      if (Array.isArray(b.dependsOn)) b.dependsOn = b.dependsOn.map((d) => (d === prevId ? nextId : d));
    }
    state.builderDirty = true; render();
  },
  updateBuilderBlockTitle(idx, val) {
    const blk = state.builderBlocks[idx];
    if (!blk) return;
    blk.customTitle = val; state.builderDirty = true;
    const el = typeof document !== 'undefined' ? document.querySelector(`.step-row[data-step-idx="${idx}"] .step-name`) : null;
    if (el) el.textContent = val || resolveMeta(blk.nodeId, state.lang).title;
  },
  setBuilderBlockCapability(idx, capabilityId) {
    const blk = state.builderBlocks[idx]; if (!blk) return;
    const cap = findCap(capabilityId);
    Object.assign(blk, {
      capabilityId: cap.id || cap.capabilityId, type: cap.group || cap.type || 'verify', sandboxMode: cap.sandboxMode || 'read-only',
      emits: [...(cap.emits || [])], role: cap.role || blk.role, slot: (cap.id || cap.capabilityId) === 'pf.verify.run' ? (blk.slot || 'slot:test') : '',
    });
    state.builderDirty = true; render();
  },
  openJsonModal(mode) {
    const spec = buildSpecFromBlocks(state), blk = state.builderBlocks[state.selectedBuilderIdx];
    if (mode === 'json-node' && !blk) return;
    state.jsonModalDraft = JSON.stringify(mode === 'json-node' ? (spec.nodes[blk.nodeId] || {}) : spec, null, 2);
    state.jsonModalError = ''; state.modal = mode; render();
  },
  applyJsonModal() {
    let parsed;
    try { parsed = JSON.parse(state.jsonModalDraft || '{}'); } catch (e) { state.jsonModalError = e.message; return render(); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { state.jsonModalError = '必须是 JSON 对象'; return render(); }
    if (state.modal === 'json-node') {
      const spec = buildSpecFromBlocks(state), blk = state.builderBlocks[state.selectedBuilderIdx];
      if (!blk) return;
      spec.nodes[blk.nodeId] = parsed; state.builderBlocks = specToBuilderBlocks(spec);
    } else {
      if (!parsed.nodes || typeof parsed.nodes !== 'object') { state.jsonModalError = '缺少 nodes 对象'; return render(); }
      state.builderTemplateId = parsed.id || state.builderTemplateId; state.builderLane = parsed.lane || state.builderLane;
      state.builderBlocks = specToBuilderBlocks(parsed); state.builderInvariantsCustom = Array.isArray(parsed.invariants);
    }
    state.builderDirty = true; state.modal = null; state.jsonModalError = ''; render();
  },
  async saveTemplateSpec(spec, bindToWorkspace = false) {
    const res = await api('/api/templates', { method: 'POST', body: { id: spec.id, spec } });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Template save failed');
    if (bindToWorkspace && state.selectedWorkspaceId) {
      const bRes = await api(`/api/workspaces/${encodeURIComponent(state.selectedWorkspaceId)}/config`, { method: 'PUT', body: { workflowId: spec.id, defaultLane: spec.lane } });
      if (!bRes.ok) return setFeedback(bRes.data.message || bRes.data.error || 'Bind failed');
    }
    state.builderDirty = false;
    setMsg(true, '', state.lang === 'zh' ? `模板 ${spec.id} 已保存${bindToWorkspace ? '并设为默认' : ''}。` : `Saved ${spec.id}.`);
    await refreshCore();
  },
  async applyWorkflowScope(scope) {
    const spec = buildSpecFromBlocks(state), srcTpl = state.templates.find((t) => t.id === state.builderSourceId);
    if (scope === 'workspace') {
      if (!state.selectedWorkspaceId) return setFeedback(state.lang === 'zh' ? '请先附加项目工作区。' : 'Workspace required.');
      let targetWfId = spec.id;
      if (!state.builderDirty && srcTpl?.source === 'factory') targetWfId = srcTpl.id;
      else {
        if (srcTpl?.source === 'factory' && targetWfId === srcTpl.id) targetWfId = `${srcTpl.id}-custom`;
        const sRes = await api('/api/templates', { method: 'POST', body: { id: targetWfId, spec: { ...spec, id: targetWfId } } });
        if (!sRes.ok) return setFeedback(sRes.data?.message || sRes.data?.error || 'Template save failed');
      }
      const cRes = await api(`/api/workspaces/${encodeURIComponent(state.selectedWorkspaceId)}/config`, { method: 'PUT', body: { workflowId: targetWfId, defaultLane: spec.lane } });
      if (!cRes.ok) return setFeedback(cRes.data?.message || cRes.data?.error || 'Workspace bind failed');
      state.builderDirty = false; state.wsConfigDirty = false;
      setMsg(true, '', state.lang === 'zh' ? `已将「${targetWfId}」设为当前项目默认模板。` : `Set ${targetWfId} as default.`);
      return refreshCore();
    }
    if (!state.selectedRunId) return setFeedback(state.lang === 'zh' ? '请先选择或启动一个运行会话。' : 'Select an active run first.');
    let rRes = !state.builderDirty && srcTpl
      ? await api(`/api/runs/${encodeURIComponent(state.selectedRunId)}/workflow`, { method: 'PATCH', body: { workflowId: srcTpl.id, lane: spec.lane, resetOverride: true } })
      : await api(`/api/runs/${encodeURIComponent(state.selectedRunId)}/override`, { method: 'PUT', body: { mode: 'replace', spec } });
    if (!rRes.ok && rRes.status === 403 && rRes.data?.error === 'HUMAN_AUTH_REQUIRED') {
      const unlock = await unlockHumanAuth(state, api);
      if (!unlock.ok) return setFeedback(unlock.error);
      rRes = await api(`/api/runs/${encodeURIComponent(state.selectedRunId)}/override`, { method: 'PUT', body: { mode: 'replace', spec, authorityToken: unlock.authorityToken } });
    }
    if (!rRes.ok) return setFeedback(rRes.data?.message || rRes.data?.error || 'Apply failed');
    state.builderDirty = false;
    setMsg(true, '', state.lang === 'zh' ? '已仅应用于当前会话（不改变项目默认配置）。' : 'Applied to current session only.');
    return refreshCore();
  },
  async applyTemplateToRun(tplId) {
    if (!state.selectedRunId) return setFeedback(state.lang === 'zh' ? '请先选择一个运行会话。' : 'Select a run first.');
    const tpl = (state.templates || []).find((t) => t.id === tplId);
    const nextLane = tpl?.spec?.lane || tpl?.lane;
    return runMutation(`/api/runs/${encodeURIComponent(state.selectedRunId)}/workflow`, { method: 'PATCH', body: { workflowId: tplId, ...(nextLane ? { lane: nextLane } : {}), resetOverride: true } }, state.lang === 'zh' ? `当前会话已切换为 ${tplId}` : `Session switched to ${tplId}`);
  },
  async runPreflight(useDraft = true) {
    if (!state.selectedWorkspaceId) return setFeedback(state.lang === 'zh' ? '请先选择项目工作区。' : 'Workspace required.');
    const body = { workflowId: state.builderTemplateId || state.builderSourceId || undefined, runId: state.selectedRunId || undefined };
    if (useDraft && state.builderBlocks.length > 0) body.spec = buildSpecFromBlocks(state);
    const res = await api(`/api/workspaces/${encodeURIComponent(state.selectedWorkspaceId)}/preflight`, { method: 'POST', body });
    if (!res.ok) return setFeedback(res.data?.message || res.data?.error || 'Preflight failed');
    state.preflightResult = res.data; setFeedback('', '');
  },
  setAssetTab(tab) { state.assetTab = tab; render(); },
  openAssetTab(tab, prefill = {}) {
    state.assetTab = tab === 'slots' ? 'script' : (tab === 'skills' ? 'skill' : (tab === 'docs' ? 'doc' : tab));
    if (prefill.newSlotName) { state.wsConfigDraft.newSlotName = prefill.newSlotName; state.wsConfigDirty = true; }
    if (prefill.docPath) state.assetImportDraft.docPath = prefill.docPath;
    if (prefill.skillPath) state.assetImportDraft.skillPath = prefill.skillPath;
    actions.navigate('workspace');
  },
  async importAsset(kind) {
    const d = state.assetImportDraft, rawPath = String(kind === 'skill' ? d.skillPath : d.docPath).trim();
    if (!rawPath) return setFeedback(state.lang === 'zh' ? '请填写本地目录或文件路径。' : 'Path required.');
    const unlock = await unlockHumanAuth(state, api);
    const body = { kind, path: rawPath, workspaceId: state.selectedWorkspaceId || undefined, scope: kind === 'skill' ? (d.skillScope || 'workspace') : 'workspace', ...(kind === 'doc' && d.docTitle?.trim() ? { title: d.docTitle.trim() } : {}), ...(unlock.ok ? { direct: true, authorityToken: unlock.authorityToken, copyToPfHome: kind === 'skill' } : {}) };
    const res = await api('/api/assets/import', { method: 'POST', body });
    if (!res.ok) return setFeedback(res.data?.message || res.data?.error || 'Import failed');
    if (kind === 'skill') d.skillPath = ''; else { d.docPath = ''; d.docTitle = ''; }
    setFeedback('', res.data.mode === 'saved' ? (state.lang === 'zh' ? `已导入 ${res.data.count || 1} 项${kind === 'skill' ? '技能' : '文档'}。` : `Imported ${res.data.count || 1}.`) : (state.lang === 'zh' ? '已提交为待确认提案。' : 'Queued import proposal.'));
    await refreshCore();
  },
  markWsConfigDirty() { state.wsConfigDirty = true; },
  reloadWsConfigFromServer() {
    const ws = (state.snapshot?.workspaces || []).find((w) => w.workspace_id === state.selectedWorkspaceId) || (state.snapshot?.workspaces || [])[0];
    if (ws) { hydrateWsConfig(ws, true); setFeedback('', state.lang === 'zh' ? '已重新加载服务器配置。' : 'Reloaded server config.'); }
  },
  deleteTemplate: (id) => runMutation(`/api/templates/${encodeURIComponent(id)}`, { method: 'DELETE' }, state.lang === 'zh' ? `已删除模板 ${id}` : `Deleted ${id}`),
  updateSlotRow(idx, cmd) { if (state.wsConfigDraft.slotsList[idx]) { state.wsConfigDraft.slotsList[idx].command = cmd; state.wsConfigDirty = true; } },
  removeSlotRow(idx) { state.wsConfigDraft.slotsList.splice(idx, 1); state.wsConfigDirty = true; render(); },
  addSlotRow(presetName = '', presetCmd = '') {
    const d = state.wsConfigDraft;
    let raw = String(presetName || d.newSlotName || '').trim();
    if (raw.startsWith('slot:')) raw = raw.slice(5).trim();
    const cmd = String(presetCmd || d.newSlotCmd || '').trim();
    if (!raw) return setFeedback(state.lang === 'zh' ? '请填写槽位名称。' : 'Slot name required.');
    if (d.slotsList.some((s) => s.name === raw)) return setFeedback(state.lang === 'zh' ? `槽位 slot:${raw} 已存在。` : `Slot ${raw} exists.`);
    d.slotsList.push({ name: raw, command: cmd }); state.wsConfigDirty = true;
    if (!presetName) { d.newSlotName = ''; d.newSlotCmd = ''; }
    setFeedback('', '');
  },
  async saveWorkspaceConfig(wsId) {
    const d = state.wsConfigDraft, slots = {};
    for (const orig of d.originalSlotNames || []) slots[orig] = null;
    for (const row of d.slotsList || []) if (String(row.name || '').trim()) slots[String(row.name).trim()] = String(row.command || '').trim();
    const ok = await runMutation(`/api/workspaces/${encodeURIComponent(wsId)}/config`, { method: 'PUT', body: { workflowId: d.workflowId, defaultLane: d.defaultLane, slots } }, state.lang === 'zh' ? '项目配置与检查槽位已保存。' : 'Workspace config saved.');
    if (ok) state.wsConfigDirty = false;
    return ok;
  },
  bindWorkspaceTemplate: (wsId, workflowId) => runMutation(`/api/workspaces/${encodeURIComponent(wsId)}/config`, { method: 'PUT', body: { workflowId } }, state.lang === 'zh' ? '已设为当前项目默认模板。' : 'Template bound.'),
  async importConfigText(rawText) {
    let parsed; try { parsed = JSON.parse(String(rawText || '')); } catch { return setFeedback(state.lang === 'zh' ? 'JSON 格式无效。' : 'Invalid JSON.'); }
    const out = await runMutation('/api/templates/import', { method: 'POST', body: { workspaceId: state.selectedWorkspaceId || undefined, config: parsed } }, state.lang === 'zh' ? '已提交为待确认提案。' : 'Queued import proposal.');
    if (out) state.importConfigText = '';
  },
  toggleRuleCreator(open) { state.creatingRule = open; render(); },
  applyRulePreset(pr) { Object.assign(state.ruleDraft, { kind: pr.kind, matchTarget: pr.matchTarget, requirement: pr.requirement, outcome: pr.outcome, scope: pr.scope, title: pr.title }); state.creatingRule = true; render(); },
  async createRule() {
    const f = state.ruleDraft;
    const out = await runMutation('/api/rules', { method: 'POST', body: { workspaceId: state.selectedWorkspaceId || undefined, runId: f.scope === 'run' ? state.selectedRunId : undefined, kind: f.kind, phase: f.phase || 'any', target: f.matchTarget.trim(), requirement: f.requirement.trim(), scope: f.scope, outcome: f.outcome, title: f.title.trim() || resolveMeta(f.kind, state.lang).title, description: f.title.trim() || `${f.matchTarget} -> ${f.requirement}` } }, state.lang === 'zh' ? '规则已生效。' : 'Rule saved.');
    if (out) { state.ruleDraft.title = ''; state.creatingRule = false; render(); }
  },
  startEditRule(rule) {
    if (state.editingRuleId === rule.id) { state.editingRuleId = null; state.ruleEditDraft = null; return render(); }
    state.editingRuleId = rule.id;
    state.ruleEditDraft = { title: rule.title || '', target: rule.target || '*', requirement: rule.requirement || '', phase: rule.phase || 'any', outcome: rule.outcome || 'deny', description: rule.description || '' };
    render();
  },
  cancelEditRule() { state.editingRuleId = null; state.ruleEditDraft = null; render(); },
  updateRuleEditDraft(patch) { if (state.ruleEditDraft) Object.assign(state.ruleEditDraft, patch); },
  async saveRuleEdit(ruleId) {
    const ed = state.ruleEditDraft; if (!ed) return;
    const out = await runMutation(`/api/rules/${encodeURIComponent(ruleId)}`, { method: 'PATCH', body: { title: ed.title.trim(), target: ed.target.trim(), requirement: ed.requirement.trim(), phase: ed.phase || 'any', outcome: ed.outcome, description: ed.description } }, state.lang === 'zh' ? '规则已更新。' : 'Rule updated.');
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
    const res = await api(`/api/assets/${encodeURIComponent(id)}/probe`, { method: 'POST', body: {} }), okProbe = res.ok && res.data?.ok === true;
    setFeedback(okProbe ? '' : (res.data?.summary || res.data?.message || 'Probe failed'), okProbe ? (state.lang === 'zh' ? `连通通过：${res.data.summary || id}` : `Probe OK: ${id}`) : '');
  },
  deleteAsset: (kind, id) => runMutation(`/api/assets/${encodeURIComponent(id)}`, { method: 'DELETE' }, state.lang === 'zh' ? '已删除。' : 'Deleted.'),
  async allowMcp(id, command) {
    const unlock = await unlockHumanAuth(state, api); if (!unlock.ok) return setFeedback(unlock.error);
    const res = await api('/api/mcp/allowlist', { method: 'POST', body: { id, command, authorityToken: unlock.authorityToken } });
    if (!res.ok) return setFeedback(res.data.message || res.data.error || 'Allowlist update failed');
    Object.assign(state.mcpDraft, { id: '', command: '' }); setFeedback('', state.lang === 'zh' ? '已加入白名单。' : 'Added to allowlist.');
    await refreshViewData('workspace'); render();
  },
  async resolveInterrupt(intr, approved, opts = {}) {
    const body = { interruptId: intr.interruptId, approved, reason: opts.reason || '' };
    if (opts.shortCode) body.shortCode = opts.shortCode.trim();
    if (opts.useWebAuthn) { try { body.webauthn = await getWebAuthnAssertionPayload(api); } catch (e) { return setFeedback(e.message); } }
    const out = await runMutation(`/api/runs/${encodeURIComponent(intr.runId)}/${approved ? 'approve' : 'reject'}`, { method: 'POST', body }, approved ? (state.lang === 'zh' ? '已批准放行。' : 'Approved.') : (state.lang === 'zh' ? '已打回修改。' : 'Rejected.'));
    if (out) delete state.shortCodeDrafts[intr.interruptId];
  },
  async registerHardwareKey() {
    const res = await registerWebAuthnKey(state, api); if (!res.ok) return setFeedback(res.error);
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
  renderSidebar(state, actions); renderTopbar(state, actions); renderDrawer(state, actions); renderModal(state, actions);
  const main = document.getElementById('main');
  if (!main) return;
  if (!state.token) {
    return clearAndAppend(main, h('div', { class: 'module-card' }, h('h1', { class: 'page-title' }, tr(state.lang, 'signInTitle')), h('p', { class: 'muted' }, tr(state.lang, 'signInDesc')), state.statusError ? h('div', { class: 'banner banner-bad' }, state.statusError) : null));
  }
  const notices = [
    state.statusError ? h('div', { class: 'banner banner-bad' }, h('span', null, state.statusError), h('button', { class: 'btn btn-sm', onClick: () => setFeedback('', '') }, '×')) : null,
    state.statusToast ? h('div', { class: 'banner banner-good' }, h('span', null, state.statusToast), h('button', { class: 'btn btn-sm', onClick: () => setFeedback('', '') }, '×')) : null,
  ].filter(Boolean);
  const viewNode = state.view === 'rules' ? renderRulesView(state, actions) : state.view === 'flows' ? renderFlowsView(state, actions) : state.view === 'workspace' ? renderWorkspaceView(state, actions) : renderRunView(state, actions);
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