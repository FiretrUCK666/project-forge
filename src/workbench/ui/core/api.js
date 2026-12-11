// Auth bootstrap (#token= strip -> /api/auth/exchange + unlockCode), Bearer API client, SSE reader & WebAuthn helpers.

import { h } from './dom.js';

export const TOKEN_STORAGE_KEY = 'pf_session_token';
export const UNLOCK_STORAGE_KEY = 'pf_unlock_code';

function bufToB64Url(buf) {
  let bin = '';
  for (const b of new Uint8Array(buf)) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function b64UrlToU8(str) {
  const norm = String(str || '').replaceAll('-', '+').replaceAll('_', '/');
  const pad = norm.length % 4 === 0 ? norm : norm + '='.repeat(4 - (norm.length % 4));
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export async function bootstrapAuthFromHash(state) {
  const hash = window.location.hash || '';
  if (!hash.startsWith('#token=')) return;
  const rawToken = decodeURIComponent(hash.slice('#token='.length));
  window.history.replaceState(null, '', window.location.pathname + window.location.search + '#run');
  if (!rawToken) return;
  const res = await fetch('/api/auth/exchange', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: rawToken }), credentials: 'omit',
  });
  if (res.ok) {
    const data = await res.json();
    if (data.sessionToken) {
      state.token = data.sessionToken;
      sessionStorage.setItem(TOKEN_STORAGE_KEY, state.token);
      if (data.unlockCode) {
        state.unlockCode = data.unlockCode;
        sessionStorage.setItem(UNLOCK_STORAGE_KEY, data.unlockCode);
      }
      state.statusError = '';
    }
  } else {
    state.statusError = state.lang === 'zh' ? '验证链接已过期或已被使用，请在终端重新运行 pf ui。' : 'Bootstrap link expired or already used.';
  }
}

export async function apiFetch(state, urlPath, opts = {}, onUnauthorized = null) {
  const headers = { ...(opts.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  try {
    const res = await fetch(urlPath, {
      method: opts.method || 'GET', headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined, credentials: 'omit',
    });
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
    if (res.status === 401) {
      state.token = '';
      state.unlockCode = '';
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      sessionStorage.removeItem(UNLOCK_STORAGE_KEY);
      if (onUnauthorized) onUnauthorized();
    }
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 0, data: { error: 'NETWORK_ERROR', message: err.message } };
  }
}

export async function unlockHumanAuth(state, api) {
  if (!state.unlockCode) return { ok: false, error: state.lang === 'zh' ? '当前会话未持有本地确认密钥，请用 pf ui 重新打开或使用硬件密钥。' : 'No local unlock code; reopen via pf ui or use hardware key.' };
  const res = await api('/api/auth/unlock', {
    method: 'POST',
    body: { unlockCode: state.unlockCode, workspaceId: state.selectedWorkspaceId || undefined },
  });
  return res.ok && res.data?.authorityToken
    ? { ok: true, authorityToken: res.data.authorityToken }
    : { ok: false, error: res.data?.message || res.data?.error || 'Unlock failed' };
}

export function startSseLoop(state, { onEvent, onStatusChange }) {
  let stopped = false;
  let retryMs = 1500;
  async function connectOnce() {
    if (stopped || !state.token) return;
    try {
      const res = await fetch('/api/events', { headers: { Authorization: `Bearer ${state.token}`, Accept: 'text/event-stream' }, credentials: 'omit' });
      if (!res.ok || !res.body) throw new Error(`SSE HTTP ${res.status}`);
      state.sseConnected = true;
      retryMs = 1500;
      if (onStatusChange) onStatusChange(true);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      while (!stopped) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        for (let sep = buf.indexOf('\n\n'); sep !== -1; sep = buf.indexOf('\n\n')) {
          const block = buf.slice(0, sep);
          buf = buf.slice(sep + 2);
          if (block.includes('event: ') && !block.includes('event: connected') && onEvent) onEvent(block);
        }
      }
    } catch {}
    state.sseConnected = false;
    if (onStatusChange) onStatusChange(false);
    if (!stopped && state.token) {
      const wait = retryMs;
      retryMs = Math.min(retryMs * 2, 10000);
      window.setTimeout(connectOnce, wait);
    }
  }
  connectOnce();
  return () => { stopped = true; };
}

export async function registerWebAuthnKey(state, api) {
  if (!window.PublicKeyCredential || !navigator.credentials) {
    return { ok: false, error: state.lang === 'zh' ? '当前浏览器不支持 WebAuthn 硬件密钥。' : 'WebAuthn unavailable.' };
  }
  const unlock = await unlockHumanAuth(state, api);
  if (!unlock.ok) return unlock;
  const optRes = await api('/api/auth/webauthn/register/options', { method: 'POST', body: { purpose: 'register' } });
  if (!optRes.ok) return { ok: false, error: optRes.data.message || optRes.data.error || 'Failed to get options' };
  const { challengeId, options } = optRes.data;
  try {
    const cred = await navigator.credentials.create({
      publicKey: { ...options, challenge: b64UrlToU8(options.challenge), user: { ...options.user, id: b64UrlToU8(options.user.id) } },
    });
    const regRes = await api('/api/auth/webauthn/register', {
      method: 'POST',
      body: {
        authorityToken: unlock.authorityToken, challengeId, credentialId: cred.id,
        publicKeyBase64: bufToB64Url(cred.response.getPublicKey()),
        alg: cred.response.getPublicKeyAlgorithm(), clientDataJSONB64: bufToB64Url(cred.response.clientDataJSON),
      },
    });
    return regRes.ok ? { ok: true } : { ok: false, error: regRes.data.message || regRes.data.error || 'Registration failed' };
  } catch (err) {
    return { ok: false, error: err.message || 'Cancelled' };
  }
}

export async function getWebAuthnAssertionPayload(api) {
  const chgRes = await api('/api/auth/webauthn/assert/options', { method: 'POST', body: { purpose: 'assert' } });
  if (!chgRes.ok) throw new Error(chgRes.data.error || 'Failed to request challenge');
  const { challengeId, challenge, allowCredentials } = chgRes.data;
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: b64UrlToU8(challenge), rpId: 'localhost', userVerification: 'required',
      allowCredentials: (allowCredentials || []).map((c) => ({ type: 'public-key', id: b64UrlToU8(c.id) })),
    },
  });
  return {
    challengeId, credentialId: assertion.id,
    authenticatorDataB64: bufToB64Url(assertion.response.authenticatorData),
    clientDataJSONB64: bufToB64Url(assertion.response.clientDataJSON),
    signatureB64: bufToB64Url(assertion.response.signature),
  };
}

export function renderBlobSlotFrame(state, slot) {
  const container = h('div', { class: 'card-soft' }, h('strong', null, slot.title || (state.lang === 'zh' ? '附加证据视图' : 'Attached Artifact')));
  const qs = slot.workspaceId ? `?workspaceId=${encodeURIComponent(slot.workspaceId)}` : '';
  fetch(`/api/blobs/${encodeURIComponent(slot.blobSha256)}${qs}`, { headers: { Authorization: `Bearer ${state.token}` }, credentials: 'omit' })
    .then(async (res) => {
      if (!res.ok) return;
      const blobUrl = URL.createObjectURL(await res.blob());
      container.appendChild(h('iframe', { class: 'slot-frame', sandbox: 'allow-scripts', src: blobUrl, onLoad: () => URL.revokeObjectURL(blobUrl) }));
    }).catch(() => {});
  return container;
}
