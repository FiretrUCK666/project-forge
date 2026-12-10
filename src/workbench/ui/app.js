// Zero-build Calm Workbench frontend: 15L XSS-safe h() DOM builder, #token= bootstrap,
// authenticated fetch SSE stream, 1-Card Focus View, 4 trace noise-reduction rules,
// Machine-Truth Approvals, 3-Tab Studio, Rule Trace + Find a way, WebAuthn L2, and generic slots.

const TOKEN_STORAGE_KEY = 'pf_session_token';

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'class') el.className = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
  }
  return el;
}

const I18N = {
  en: {
    focus: 'Focus', studio: 'Studio', inspector: 'Inspector',
    draftLane: 'Draft Fast-Lane', integrateLane: 'Integrate Guarded',
    noActiveRun: 'No active task yet. Start a run from your editor or CLI.',
    waitingDecision: 'Needs your confirmation before continuing.',
    runningSmooth: 'Work is progressing within guardrails.',
    doneSummary: 'All required checks passed.',
    approve: 'Approve', reject: 'Reject',
    hardwareApprove: 'Approve with Hardware Key',
    shortCodePlaceholder: 'Type short code (e.g. PF-XXXXXX)',
    aiQuarantine: 'AI Claim (Unverified)',
    machineTruth: 'Verified Machine Facts',
    findWay: 'Find a way',
    ruleTrace: 'Rule Trace',
    registerKey: 'Register Hardware Key (WebAuthn)',
    saveLoop: 'Save run as .loop.json',
    signInPrompt: 'Session required. Run `pf ui` in your terminal to open a verified link.',
  },
  zh: {
    focus: '专注视图', studio: '管理台', inspector: '规则追踪',
    draftLane: '草稿快车道', integrateLane: '集成门禁车道',
    noActiveRun: '当前没有进行中的任务。请在编辑器或命令行启动任务。',
    waitingDecision: '需要你的确认才能继续。',
    runningSmooth: '任务正在规则护栏内推进。',
    doneSummary: '所有必需检查已通过。',
    approve: '批准继续', reject: '拒绝',
    hardwareApprove: '使用硬件密钥批准',
    shortCodePlaceholder: '输入确认码（如 PF-XXXXXX）',
    aiQuarantine: 'AI 声明（未经验证，已隔离）',
    machineTruth: '内核已核实事实',
    findWay: '找一条可行路径',
    ruleTrace: '规则追踪',
    registerKey: '注册硬件密钥 (WebAuthn)',
    saveLoop: '保存为 .loop.json',
    signInPrompt: '需要会话令牌。请在终端运行 `pf ui` 打开验证链接。',
  },
};

const state = {
  token: typeof sessionStorage !== 'undefined' ? (sessionStorage.getItem(TOKEN_STORAGE_KEY) || '') : '',
  lang: 'en',
  theme: 'auto',
  view: 'focus',
  studioTab: 'loops',
  snapshot: null,
  studioAssets: null,
  ruleTrace: null,
  planResult: null,
  upstreamPreview: null,
  statusError: '',
  selectedRunId: null,
  sseConnected: false,
  autoScrollPinned: true,
};

function t(key) {
  return (I18N[state.lang] && I18N[state.lang][key]) || I18N.en[key] || key;
}

function clearNode(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function stripTechnicalPrefix(raw) {
  let s = String(raw || '').trim();
  const prefixes = ['mcp__', 'pf_verify_', 'pf.verify.', 'pf.git.', 'pf.workspace.', 'pf.review.', 'pf_', 'pf.'];
  for (const p of prefixes) {
    if (s.startsWith(p)) s = s.slice(p.length);
  }
  return s.replaceAll('_', ' ').replaceAll('.', ' ').trim() || 'step';
}

// Rule 1: Verb + Single Subject plain-language trace formatting.
export function formatTraceLine(ev) {
  const kind = String(ev?.kind || '');
  const p = ev?.payload || {};
  if (kind === 'capability_executed') {
    const cap = stripTechnicalPrefix(p.capabilityId || p.nodeId);
    const subj = p.nodeId ? stripTechnicalPrefix(p.nodeId) : cap;
    const verb = p.verdict === 'failed' ? 'Failed' : 'Checked';
    return { verb, text: `${verb} ${subj}`, failed: p.verdict === 'failed', approval: false };
  }
  if (kind === 'interrupt_created') {
    return { verb: 'Paused', text: `Waiting approval for ${p.kind || 'gate'} (${p.shortCode || ''})`, failed: false, approval: true };
  }
  if (kind === 'interrupt_approved') {
    return { verb: 'Confirmed', text: `Approved ${p.shortCode || 'request'}`, failed: false, approval: false };
  }
  if (kind === 'interrupt_denied') {
    return { verb: 'Rejected', text: `Rejected ${p.shortCode || 'request'}`, failed: true, approval: false };
  }
  if (kind === 'run_created' || kind === 'run_promoted') {
    return { verb: 'Started', text: `Started ${p.lane || 'draft'} task`, failed: false, approval: false };
  }
  const clean = stripTechnicalPrefix(kind);
  return { verb: 'Updated', text: `Updated ${clean}`, failed: false, approval: false };
}

// Rule 4: Errors and pending approvals pierce through collapsed trace containers.
export function shouldPierceCollapse(ev) {
  const line = formatTraceLine(ev);
  return line.failed || line.approval;
}

// Rule 3: Completed turn collapses to 1 sentence with <= 3 deduplicated verbs.
export function foldCompletedTurn(events) {
  if (!Array.isArray(events) || events.length === 0) return 'No activity yet.';
  const verbs = [];
  const seen = new Set();
  for (const ev of events) {
    const info = formatTraceLine(ev);
    const key = info.verb.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      verbs.push(info.text);
      if (verbs.length === 3) break;
    }
  }
  return verbs.join(', ');
}

// Rule 2: Smart auto-scroll pauses when user scrolls upward.
function attachSmartScroll(el) {
  el.addEventListener('scroll', () => {
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    state.autoScrollPinned = dist < 24;
  });
  queueMicrotask(() => {
    if (state.autoScrollPinned) el.scrollTop = el.scrollHeight;
  });
}

async function apiFetch(urlPath, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(urlPath, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    credentials: 'omit',
  });
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (res.status === 401) {
    state.token = '';
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    render();
  }
  return { ok: res.ok, status: res.status, data };
}

function bufferToBase64Url(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function base64UrlToUint8Array(str) {
  const norm = String(str || '').replaceAll('-', '+').replaceAll('_', '/');
  const pad = norm.length % 4 === 0 ? norm : norm + '='.repeat(4 - (norm.length % 4));
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function bootstrapAuthFromHash() {
  const hash = window.location.hash || '';
  if (!hash.startsWith('#token=')) return;
  const rawToken = decodeURIComponent(hash.slice('#token='.length));
  // Strip #token= immediately so it never stays in browser history or referrer.
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  if (!rawToken) return;
  const res = await fetch('/api/auth/exchange', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: rawToken }),
    credentials: 'omit',
  });
  if (res.ok) {
    const data = await res.json();
    if (data.sessionToken) {
      state.token = data.sessionToken;
      sessionStorage.setItem(TOKEN_STORAGE_KEY, state.token);
      state.statusError = '';
    }
  } else {
    state.statusError = 'Bootstrap link expired or already used. Run `pf ui` again.';
  }
}

async function refreshState() {
  if (!state.token) return;
  const qs = state.selectedRunId ? `?runId=${encodeURIComponent(state.selectedRunId)}` : '';
  const res = await apiFetch(`/api/state${qs}`);
  if (res.ok) {
    state.snapshot = res.data;
    if (res.data.activeRun) state.selectedRunId = res.data.activeRun.run_id;
  }
  render();
}

async function refreshStudio() {
  const res = await apiFetch('/api/studio/assets');
  if (res.ok) state.studioAssets = res.data;
  render();
}

async function refreshRuleTrace() {
  const runId = state.snapshot?.activeRun?.run_id;
  if (!runId) return;
  const res = await apiFetch(`/api/runs/${encodeURIComponent(runId)}/rule-trace`);
  if (res.ok) state.ruleTrace = res.data;
  render();
}

async function connectSse() {
  if (!state.token) return;
  try {
    const res = await fetch('/api/events', {
      headers: { Authorization: `Bearer ${state.token}`, Accept: 'text/event-stream' },
      credentials: 'omit',
    });
    if (!res.ok || !res.body) return;
    state.sseConnected = true;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let sep = buf.indexOf('\n\n');
      while (sep !== -1) {
        const block = buf.slice(0, sep);
        buf = buf.slice(sep + 2);
        if (block.includes('event: ') && !block.includes('event: connected')) {
          refreshState();
        }
        sep = buf.indexOf('\n\n');
      }
    }
  } catch {
    state.sseConnected = false;
  }
}

async function registerWebAuthnKey() {
  if (!window.PublicKeyCredential || !navigator.credentials) {
    state.statusError = 'WebAuthn is not available in this browser.';
    return render();
  }
  const optRes = await apiFetch('/api/auth/webauthn/register/options', { method: 'POST', body: { purpose: 'register' } });
  if (!optRes.ok) { state.statusError = optRes.data.error || 'Failed to get options'; return render(); }
  const { challengeId, options } = optRes.data;
  try {
    const cred = await navigator.credentials.create({
      publicKey: {
        ...options,
        challenge: base64UrlToUint8Array(options.challenge),
        user: { ...options.user, id: base64UrlToUint8Array(options.user.id) },
      },
    });
    const spkiBuf = cred.response.getPublicKey();
    const alg = cred.response.getPublicKeyAlgorithm();
    const regRes = await apiFetch('/api/auth/webauthn/register', {
      method: 'POST',
      body: {
        challengeId,
        credentialId: cred.id,
        publicKeyBase64: bufferToBase64Url(spkiBuf),
        alg,
        clientDataJSONB64: bufferToBase64Url(cred.response.clientDataJSON),
      },
    });
    state.statusError = regRes.ok ? '' : (regRes.data.message || 'Registration failed');
    await refreshState();
  } catch (err) {
    state.statusError = err.message || 'Hardware registration cancelled';
    render();
  }
}

async function getWebAuthnAssertionPayload() {
  const chgRes = await apiFetch('/api/auth/webauthn/assert/options', { method: 'POST', body: { purpose: 'assert' } });
  if (!chgRes.ok) throw new Error(chgRes.data.error || 'Failed to request challenge');
  const { challengeId, challenge, allowCredentials } = chgRes.data;
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: base64UrlToUint8Array(challenge),
      rpId: 'localhost',
      userVerification: 'required',
      allowCredentials: (allowCredentials || []).map((c) => ({ type: 'public-key', id: base64UrlToUint8Array(c.id) })),
    },
  });
  return {
    challengeId,
    credentialId: assertion.id,
    authenticatorDataB64: bufferToBase64Url(assertion.response.authenticatorData),
    clientDataJSONB64: bufferToBase64Url(assertion.response.clientDataJSON),
    signatureB64: bufferToBase64Url(assertion.response.signature),
  };
}

function renderTopbar() {
  const bar = document.getElementById('topbar');
  clearNode(bar);
  const wsList = state.snapshot?.workspaces || [];
  const activeRun = state.snapshot?.activeRun;
  const activeWs = wsList.find((w) => w.workspace_id === activeRun?.workspace_id) || wsList[0];

  const left = h('div', { class: 'topbar-group' },
    h('span', { class: 'brand' }, 'project-forge'),
    activeWs ? h('span', { class: 'pill' }, activeWs.name || activeWs.workspace_id) : null,
    activeRun ? h('span', { class: activeRun.lane === 'integrate' ? 'pill pill-accent' : 'pill' },
      activeRun.lane === 'integrate' ? t('integrateLane') : t('draftLane')
    ) : null,
    activeWs ? h('span', { class: 'pill' }, `L${activeWs.maturity_level ?? 1}${activeWs.mode === 'team' ? ' [Team Lock]' : ''}`) : null
  );

  const navBtn = (id, label, onOpen) => h('button', {
    class: state.view === id ? 'btn btn-primary' : 'btn',
    onClick: () => { state.view = id; if (onOpen) onOpen(); render(); },
  }, label);

  const right = h('div', { class: 'topbar-group' },
    navBtn('focus', t('focus')),
    navBtn('studio', t('studio'), refreshStudio),
    navBtn('inspector', t('inspector'), refreshRuleTrace),
    h('button', {
      class: 'btn',
      onClick: () => { state.lang = state.lang === 'en' ? 'zh' : 'en'; render(); },
    }, state.lang === 'en' ? 'ZH' : 'EN'),
    h('button', {
      class: 'btn',
      onClick: () => {
        state.theme = state.theme === 'dark' ? 'light' : 'dark';
        document.documentElement.dataset.theme = state.theme;
      },
    }, state.theme === 'dark' ? 'Light' : 'Dark')
  );

  bar.appendChild(left);
  bar.appendChild(right);
}

function renderApprovalBlock(intr) {
  const truth = intr.machineTruth || {};
  const proofComp = truth.humanComprehension || {};
  let codeInputVal = '';

  const cells = [
    h('div', { class: 'truth-cell' }, h('strong', null, 'Code: '), intr.shortCode),
    h('div', { class: 'truth-cell' }, h('strong', null, 'Reason: '), intr.kind),
  ];
  if (truth.diffSummary) cells.push(h('div', { class: 'truth-cell' }, h('strong', null, 'Diff: '), String(truth.diffSummary)));
  if (truth.testSummary) cells.push(h('div', { class: 'truth-cell' }, h('strong', null, 'Tests: '), String(truth.testSummary)));
  if (proofComp.propertyPlain) cells.push(h('div', { class: 'truth-cell' }, h('strong', null, 'Guarantee: '), String(proofComp.propertyPlain)));
  if (proofComp.harmIfBroken) cells.push(h('div', { class: 'truth-cell' }, h('strong', null, 'Risk: '), String(proofComp.harmIfBroken)));
  if (truth.canItFailWitness) cells.push(h('div', { class: 'truth-cell' }, h('strong', null, 'Witness: '), String(truth.canItFailWitness)));

  const resolve = async (approved, useHardware) => {
    const body = { interruptId: intr.interruptId, approved, shortCode: codeInputVal.trim() };
    if (useHardware) {
      try { body.webauthn = await getWebAuthnAssertionPayload(); } catch (e) { state.statusError = e.message; return render(); }
    }
    const endpoint = `/api/runs/${encodeURIComponent(intr.runId)}/${approved ? 'approve' : 'reject'}`;
    const res = await apiFetch(endpoint, { method: 'POST', body });
    state.statusError = res.ok ? '' : (res.data.message || res.data.error || 'Action failed');
    await refreshState();
  };

  const inputEl = h('input', {
    type: 'text',
    placeholder: t('shortCodePlaceholder'),
    onInput: (e) => { codeInputVal = e.target.value; },
  });

  const hwRegistered = Boolean(state.snapshot?.hardwareStatus?.webauthnRegistered);
  return h('div', { class: 'approval-box' },
    h('div', null, h('strong', null, t('machineTruth'))),
    h('div', { class: 'truth-grid' }, ...cells),
    h('details', { class: 'quarantined-claim' },
      h('summary', null, t('aiQuarantine')),
      h('pre', null, JSON.stringify(intr.aiClaim || {}, null, 2))
    ),
    h('div', { class: 'btn-row' },
      inputEl,
      h('button', { class: 'btn btn-primary', onClick: () => resolve(true, false) }, t('approve')),
      hwRegistered ? h('button', { class: 'btn btn-primary', onClick: () => resolve(true, true) }, t('hardwareApprove')) : null,
      h('button', { class: 'btn btn-danger', onClick: () => resolve(false, false) }, t('reject'))
    )
  );
}

function renderFocusView() {
  const focus = state.snapshot?.focus;
  if (!focus) {
    return h('div', { class: 'card' },
      h('h1', { class: 'card-title' }, 'Ready'),
      h('p', { class: 'muted' }, t('noActiveRun'))
    );
  }

  const stageNames = [
    { key: 'edit', label: 'Edit' },
    { key: 'verify', label: 'Verify' },
    { key: 'confirm', label: 'Confirm' },
    { key: 'land', label: 'Land' },
  ];
  const pills = (focus.steps && focus.steps.length > 0 ? focus.steps : stageNames.map((s) => ({ nodeId: s.label, status: 'pending' }))).map((s) => {
    const cls = s.status === 'done' ? 'pill pill-ok' : s.status === 'failed' ? 'pill pill-err' : 'pill';
    return h('span', { class: cls }, stripTechnicalPrefix(s.nodeId));
  });

  const summaryLine = focus.pendingInterrupts.length > 0
    ? t('waitingDecision')
    : focus.status === 'completed'
      ? t('doneSummary')
      : t('runningSmooth');

  const pierced = (focus.events || []).filter(shouldPierceCollapse);
  const foldedText = foldCompletedTurn(focus.events || []);

  const traceBox = h('div', { class: 'trace-box' },
    ...(focus.events || []).map((ev) => {
      const info = formatTraceLine(ev);
      return h('div', { class: 'trace-item' },
        h('span', { class: info.failed ? 'pill pill-err' : '' }, info.text),
        h('details', null, h('summary', { class: 'muted' }, 'Details'), h('pre', null, JSON.stringify(ev.payload, null, 2)))
      );
    })
  );
  attachSmartScroll(traceBox);

  const slotNodes = (focus.slots || []).map((slot) => renderSlotFrame(slot));

  return h('div', { class: 'card' },
    h('h1', { class: 'card-title' }, `${stripTechnicalPrefix(focus.workflowId)}`),
    h('p', { class: 'muted' }, summaryLine),
    h('div', { class: 'pills' }, ...pills),
    ...pierced.map((ev) => h('div', { class: 'banner-warn' }, formatTraceLine(ev).text)),
    ...focus.pendingInterrupts.map((intr) => renderApprovalBlock(intr)),
    h('details', null,
      h('summary', { class: 'muted' }, `Recent: ${foldedText}`),
      traceBox
    ),
    ...slotNodes
  );
}

// Generic plugin slot: fetches /api/blobs/:sha256 with Bearer auth and mounts via revoked Blob URL.
function renderSlotFrame(slot) {
  const container = h('div', { class: 'list-item' },
    h('strong', null, slot.title || 'Attached Artifact')
  );
  const qs = slot.workspaceId ? `?workspaceId=${encodeURIComponent(slot.workspaceId)}` : '';
  fetch(`/api/blobs/${encodeURIComponent(slot.blobSha256)}${qs}`, {
    headers: { Authorization: `Bearer ${state.token}` },
    credentials: 'omit',
  }).then(async (res) => {
    if (!res.ok) return;
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    const frame = h('iframe', {
      class: 'slot-frame',
      sandbox: 'allow-scripts',
      src: blobUrl,
      onLoad: () => URL.revokeObjectURL(blobUrl),
    });
    container.appendChild(frame);
  }).catch(() => {});
  return container;
}

function renderStudioView() {
  const assets = state.studioAssets || { skills: [], tools: [], mcpAllowlist: [], loops: [] };
  const tabBtn = (id, label) => h('button', {
    class: state.studioTab === id ? 'btn btn-primary' : 'btn',
    onClick: () => { state.studioTab = id; render(); },
  }, label);

  const deleteAsset = async (kind, id) => {
    const res = await apiFetch(`/api/studio/assets/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.status === 409) {
      state.statusError = `Blocked (409): referenced by ${(res.data.referencedBy || []).join(', ')}`;
    } else if (!res.ok) {
      state.statusError = res.data.message || res.data.error || 'Delete failed';
    } else {
      state.statusError = '';
      await refreshStudio();
      return;
    }
    render();
  };

  let body;
  if (state.studioTab === 'skills') {
    body = h('div', null,
      assets.skills.length === 0 ? h('p', { class: 'muted' }, 'No local skills discovered yet.') : null,
      ...assets.skills.map((s) => h('div', { class: 'list-item' },
        h('div', null,
          h('strong', null, s.id), ' ',
          h('span', { class: s.trustLevel === 'verified' ? 'pill pill-ok' : 'pill' }, s.trustLevel)
        ),
        h('div', { class: 'muted' }, s.path),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn btn-danger', onClick: () => deleteAsset('skill', s.id) }, 'Delete')
        )
      ))
    );
  } else if (state.studioTab === 'tools') {
    let mcpId = '';
    let mcpCmd = '';
    body = h('div', null,
      h('h3', null, 'Registered Capabilities'),
      ...assets.tools.map((tool) => h('div', { class: 'list-item' },
        h('strong', null, tool.id), ' ', h('span', { class: 'pill' }, tool.effect)
      )),
      h('h3', null, 'MCP Allowlist (Human Auth Required)'),
      ...assets.mcpAllowlist.map((m) => h('div', { class: 'list-item' }, h('strong', null, m.id), ' ', h('span', { class: 'muted' }, m.command || ''))),
      h('div', { class: 'btn-row' },
        h('input', { type: 'text', placeholder: 'MCP server id', onInput: (e) => { mcpId = e.target.value; } }),
        h('input', { type: 'text', placeholder: 'Command', onInput: (e) => { mcpCmd = e.target.value; } }),
        h('button', {
          class: 'btn btn-primary',
          onClick: async () => {
            const res = await apiFetch('/api/mcp/allowlist', { method: 'POST', body: { id: mcpId, command: mcpCmd } });
            state.statusError = res.ok ? '' : (res.data.message || 'Human Auth required');
            await refreshStudio();
          },
        }, 'Allow')
      )
    );
  } else {
    body = h('div', null,
      ...assets.loops.map((loop) => {
        const nodes = Object.entries(loop.spec?.nodes || {}).filter(([, n]) => n);
        const upstreamBanner = loop.upstreamChanged ? h('div', { class: 'banner-warn' },
          'Upstream default changed. ',
          h('button', { class: 'btn', onClick: async () => { await apiFetch(`/api/studio/templates/${encodeURIComponent(loop.id)}/upstream`, { method: 'POST', body: { action: 'keep_mine' } }); await refreshStudio(); } }, 'Keep mine'),
          ' ',
          h('button', { class: 'btn', onClick: async () => { await apiFetch(`/api/studio/templates/${encodeURIComponent(loop.id)}/upstream`, { method: 'POST', body: { action: 'reset_factory' } }); await refreshStudio(); } }, 'Reset to factory'),
          ' ',
          h('button', { class: 'btn', onClick: async () => {
            const res = await apiFetch(`/api/studio/templates/${encodeURIComponent(loop.id)}/upstream`, { method: 'POST', body: { action: 'inspect' } });
            if (res.ok) { state.upstreamPreview = { id: loop.id, ...res.data }; render(); }
          } }, 'View side-by-side')
        ) : null;

        return h('div', { class: 'list-item' },
          h('div', null, h('strong', null, loop.id), ' ', h('span', { class: 'pill' }, loop.source)),
          upstreamBanner,
          ...nodes.map(([nid, node]) => h('div', { class: 'muted' },
            `${nid} -> ${node.capabilityId}`,
            node.rejectTo ? h('span', { class: 'pill' }, ` rejectTo: ${node.rejectTo}`) : null
          )),
          h('div', { class: 'btn-row' },
            h('button', {
              class: 'btn',
              onClick: async () => {
                const res = await apiFetch(`/api/studio/loops/${encodeURIComponent(loop.id)}`, {
                  method: 'PUT',
                  body: { saveAsLoop: true, spec: loop.spec },
                });
                state.statusError = res.ok ? '' : (res.data.message || 'Save failed');
                await refreshStudio();
              },
            }, t('saveLoop')),
            h('button', { class: 'btn btn-danger', onClick: () => deleteAsset('loop', loop.id) }, 'Delete')
          )
        );
      }),
      state.upstreamPreview ? h('div', { class: 'pre-pair' },
        h('div', null, h('strong', null, 'Factory Default'), h('pre', null, state.upstreamPreview.factoryText)),
        h('div', null, h('strong', null, 'Your Override'), h('pre', null, state.upstreamPreview.userText))
      ) : null
    );
  }

  return h('div', { class: 'card' },
    h('div', { class: 'tabs' },
      tabBtn('skills', 'Skills'),
      tabBtn('tools', 'Tools & MCP'),
      tabBtn('loops', 'Loops')
    ),
    body
  );
}

function renderInspectorView() {
  const runId = state.snapshot?.activeRun?.run_id;
  const rt = state.ruleTrace;
  const plan = state.planResult;

  return h('div', { class: 'card' },
    h('h2', { class: 'card-title' }, t('ruleTrace')),
    h('div', { class: 'btn-row' },
      runId ? h('button', {
        class: 'btn btn-primary',
        onClick: async () => {
          const res = await apiFetch(`/api/runs/${encodeURIComponent(runId)}/plan`, { method: 'POST', body: {} });
          if (res.ok) state.planResult = res.data;
          render();
        },
      }, t('findWay')) : null,
      h('button', { class: 'btn', onClick: registerWebAuthnKey }, t('registerKey'))
    ),
    rt && rt.driftWarnings && rt.driftWarnings.length > 0
      ? h('div', { class: 'banner-warn' }, rt.driftWarnings.join('; '))
      : null,
    rt ? h('div', null,
      ...(rt.invariants || []).map((inv) => h('div', { class: 'list-item' },
        h('strong', null, inv.id), ' ',
        h('span', { class: inv.status === 'passed' ? 'pill pill-ok' : 'pill pill-warn' }, inv.status), ' ',
        h('span', { class: 'pill' }, inv.provenance),
        h('div', { class: 'muted' }, `${inv.factType} via ${inv.capabilityId}`)
      ))
    ) : h('p', { class: 'muted' }, 'No run selected.'),
    plan ? h('div', { class: 'list-item' },
      h('strong', null, 'Shortest Compliant Path'),
      ...(plan.steps || []).map((step) => h('div', { class: 'muted' },
        `[${step.actor}] ${step.action || `${step.nodeId} (${step.capabilityId})`}`
      ))
    ) : null
  );
}

function render() {
  renderTopbar();
  const main = document.getElementById('main');
  clearNode(main);
  if (!state.token) {
    main.appendChild(h('div', { class: 'card' },
      h('h1', { class: 'card-title' }, 'project-forge Workbench'),
      h('p', { class: 'muted' }, t('signInPrompt')),
      state.statusError ? h('div', { class: 'banner-err' }, state.statusError) : null
    ));
    return;
  }
  if (state.statusError) {
    main.appendChild(h('div', { class: 'banner-err' }, state.statusError));
  }
  if (state.view === 'studio') main.appendChild(renderStudioView());
  else if (state.view === 'inspector') main.appendChild(renderInspectorView());
  else main.appendChild(renderFocusView());
}

async function init() {
  await bootstrapAuthFromHash();
  render();
  if (state.token) {
    await refreshState();
    connectSse();
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  init();
}
