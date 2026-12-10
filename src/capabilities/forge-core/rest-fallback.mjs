import fs from 'node:fs';
import path from 'node:path';
import { buildWorkpadMarker, embedWorkpadMarker, execCli, forgeFetch, sleepMs } from './transport.mjs';

export const KNOWN_PUBLIC_HOSTS = Object.freeze({
  'github.com': { dialect: 'github', apiBase: 'https://api.github.com', cli: 'gh' },
  'gitlab.com': { dialect: 'gitlab', apiBase: 'https://gitlab.com/api/v4', cli: 'glab' },
  'gitcode.com': { dialect: 'gitcode', apiBase: 'https://api.gitcode.com/api/v5', cli: null },
  'gitee.com': { dialect: 'gitee', apiBase: 'https://gitee.com/api/v5', cli: null },
  'codeberg.org': { dialect: 'gitea', apiBase: 'https://codeberg.org/api/v1', cli: 'tea' },
});

function ghLikeDialect(overrides = {}) {
  return {
    authHeader: (t) => ({ Authorization: `Bearer ${t}` }),
    userPath: () => '/user',
    itemPath: (o, r, n) => `/repos/${o}/${r}/issues/${n}`,
    commentsPath: (o, r, n) => `/repos/${o}/${r}/issues/${n}/comments`,
    updateComment: (o, r, _n, id) => ({ method: 'PATCH', path: `/repos/${o}/${r}/issues/comments/${id}` }),
    openPRPath: (o, r) => `/repos/${o}/${r}/pulls`,
    prPath: (o, r, n) => `/repos/${o}/${r}/pulls/${n}`,
    mergePath: (o, r, n) => ({ method: 'PUT', path: `/repos/${o}/${r}/pulls/${n}/merge` }),
    prPayload: ({ head, base, title, body, draft }) => ({ head, base, title, body, ...(draft ? { draft: true } : {}) }),
    mergePayload: ({ strategy, expectedHeadSha }) => ({ merge_method: strategy, ...(expectedHeadSha ? { sha: expectedHeadSha } : {}) }),
    ...overrides,
  };
}

export const DIALECTS = Object.freeze({
  github: ghLikeDialect(),
  gitcode: ghLikeDialect({ mergePayload: ({ strategy }) => ({ merge_method: strategy }) }),
  gitee: ghLikeDialect({ mergePayload: ({ strategy }) => ({ merge_method: strategy }) }),
  gitea: ghLikeDialect({
    authHeader: (t) => ({ Authorization: `token ${t}` }),
    mergePath: (o, r, n) => ({ method: 'POST', path: `/repos/${o}/${r}/pulls/${n}/merge` }),
    mergePayload: ({ strategy, expectedHeadSha }) => ({ Do: strategy, ...(expectedHeadSha ? { head_commit_id: expectedHeadSha } : {}) }),
  }),
  gitlab: {
    authHeader: (t) => ({ 'PRIVATE-TOKEN': t }),
    userPath: () => '/user',
    itemPath: (o, r, n) => `/projects/${encodeURIComponent(`${o}/${r}`)}/issues/${n}`,
    commentsPath: (o, r, n) => `/projects/${encodeURIComponent(`${o}/${r}`)}/issues/${n}/notes`,
    updateComment: (o, r, n, id) => ({ method: 'PUT', path: `/projects/${encodeURIComponent(`${o}/${r}`)}/issues/${n}/notes/${id}` }),
    openPRPath: (o, r) => `/projects/${encodeURIComponent(`${o}/${r}`)}/merge_requests`,
    prPath: (o, r, n) => `/projects/${encodeURIComponent(`${o}/${r}`)}/merge_requests/${n}`,
    mergePath: (o, r, n) => ({ method: 'PUT', path: `/projects/${encodeURIComponent(`${o}/${r}`)}/merge_requests/${n}/merge` }),
    prPayload: ({ head, base, title, body, draft }) => ({ source_branch: head, target_branch: base, title: draft ? `Draft: ${title}` : title, description: body }),
    mergePayload: ({ strategy, expectedHeadSha }) => ({ squash: strategy === 'squash', ...(expectedHeadSha ? { sha: expectedHeadSha } : {}) }),
  },
});

export function loadHostsConfig(pfHome) {
  if (!pfHome) return {};
  const filePath = path.join(pfHome, 'hosts.json');
  if (!fs.existsSync(filePath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function resolveHostDialect(hostname, hostsMap = {}) {
  const key = String(hostname ?? '').trim().toLowerCase();
  if (!key) return null;
  if (hostsMap && typeof hostsMap === 'object' && Object.hasOwn(hostsMap, key)) {
    const entry = hostsMap[key];
    if (entry && typeof entry === 'object' && typeof entry.dialect === 'string') {
      const norm = entry.dialect === 'forgejo' ? 'gitea' : entry.dialect;
      if (Object.hasOwn(DIALECTS, norm)) {
        const rawBase = String(entry.apiBase ?? `https://${key}/api/v1`).trim();
        return { host: key, dialect: norm, apiBase: rawBase.endsWith('/') ? rawBase.slice(0, -1) : rawBase, cli: entry.cli ?? null, source: 'hosts.json' };
      }
    }
  }
  return Object.hasOwn(KNOWN_PUBLIC_HOSTS, key) ? { host: key, ...KNOWN_PUBLIC_HOSTS[key], source: 'builtin' } : null;
}

const itemId = (ref) => (typeof ref === 'object' && ref !== null ? String(ref.number ?? ref.id ?? '') : String(ref ?? ''));

export function createRestForgeDriver({
  dialect, apiBase, host, owner, repo, token = '', cwd,
  timeoutMs = 15_000, fetchFn = forgeFetch, execFn = execCli, retryDelaysMs = [1500, 3000],
}) {
  const norm = dialect === 'forgejo' ? 'gitea' : dialect;
  const spec = DIALECTS[norm];
  if (!spec) throw new Error(`Unsupported REST forge dialect: ${String(dialect)}`);

  const base = String(apiBase).endsWith('/') ? String(apiBase).slice(0, -1) : String(apiBase);
  const secrets = token ? [token] : [];
  const authHeaders = token ? spec.authHeader(token) : {};
  const api = async (method, rel, body) => (await fetchFn(`${base}${rel}`, { method, headers: authHeaders, body, timeoutMs, secrets })).data;

  return Object.freeze({
    dialect: norm,
    transport: 'rest',
    capabilities: Object.freeze({ supportsPR: true, supportsWorkpad: true, supportsRemoteChecks: norm === 'github' || norm === 'gitlab', supportsMerge: true }),
    async identity() {
      const u = await api('GET', spec.userPath());
      const login = u?.login ?? u?.username ?? null;
      return { provider: norm, host, login, authenticated: Boolean(login) };
    },
    async getItem(ref) {
      const n = itemId(ref);
      const d = await api('GET', spec.itemPath(owner, repo, n));
      return { id: String(d?.number ?? d?.iid ?? n), title: d?.title ?? '', body: d?.body ?? d?.description ?? '', state: d?.state ?? 'open', url: d?.html_url ?? d?.web_url ?? null, isPR: Boolean(d?.pull_request) };
    },
    async postWorkpad(itemRef, marker, markdown) {
      const n = itemId(itemRef);
      const tag = buildWorkpadMarker(marker);
      const body = embedWorkpadMarker(marker, markdown);
      const list = await api('GET', spec.commentsPath(owner, repo, n));
      const hit = Array.isArray(list) ? list.find((c) => typeof c?.body === 'string' && c.body.includes(tag)) : null;
      if (hit) {
        const up = spec.updateComment(owner, repo, n, hit.id);
        const res = await api(up.method, up.path, { body });
        return { commentId: String(res?.id ?? hit.id), updated: true };
      }
      const cr = await api('POST', spec.commentsPath(owner, repo, n), { body });
      return { commentId: String(cr?.id ?? ''), updated: false };
    },
    async openPR({ head, base: targetBase, title, body, draft = false }) {
      const res = await api('POST', spec.openPRPath(owner, repo), spec.prPayload({ head, base: targetBase, title, body: body ?? '', draft }));
      return { number: res?.number ?? res?.iid ?? null, url: res?.html_url ?? res?.web_url ?? null, headSha: res?.head?.sha ?? res?.sha ?? null };
    },
    async getPRStatus(prRef) {
      const n = itemId(prRef);
      const pr = await api('GET', spec.prPath(owner, repo, n));
      const headBranch = pr?.head?.ref ?? pr?.source_branch ?? null;
      let headSha = pr?.head?.sha ?? pr?.sha ?? null;
      if ((norm === 'gitlab' || norm === 'gitcode') && cwd && headBranch) {
        const ls = await execFn('git', ['ls-remote', 'origin', `refs/heads/${headBranch}`], { cwd, timeoutMs: 8000 });
        if (ls.ok) {
          const line = ls.stdout.split('\n')[0]?.trim() ?? '';
          const tab = line.indexOf('\t');
          if (tab > 0) headSha = line.slice(0, tab).trim();
        }
      }
      return { number: pr?.number ?? pr?.iid ?? Number(n), state: pr?.merged || pr?.state === 'merged' ? 'merged' : (pr?.state ?? 'open'), merged: Boolean(pr?.merged || pr?.state === 'merged'), mergeable: pr?.mergeable ?? (pr?.merge_status === 'can_be_merged'), headBranch, headSha, baseBranch: pr?.base?.ref ?? pr?.target_branch ?? null };
    },
    async mergePR(prRef, { strategy = 'squash', expectedHeadSha } = {}) {
      const n = itemId(prRef);
      if (expectedHeadSha && (norm === 'gitcode' || norm === 'gitee')) {
        const cur = await this.getPRStatus(n);
        if (cur.headSha && cur.headSha !== expectedHeadSha) {
          const err = new Error(`REST mergePR headSha mismatch: expected ${expectedHeadSha}, got ${cur.headSha}`);
          err.code = 'PF_E_FORGE_SHA_MISMATCH';
          throw err;
        }
      }
      const target = spec.mergePath(owner, repo, n);
      const payload = spec.mergePayload({ strategy, expectedHeadSha });
      for (let i = 0; i <= retryDelaysMs.length; i += 1) {
        try {
          const res = await api(target.method, target.path, payload);
          return { merged: Boolean(res?.merged ?? true), sha: res?.sha ?? res?.merge_commit_sha ?? expectedHeadSha ?? null, strategy };
        } catch (err) {
          if ((err?.status !== 405 && err?.status !== 409) || i === retryDelaysMs.length) throw err;
          await sleepMs(retryDelaysMs[i]);
        }
      }
      return { merged: false, sha: null, strategy };
    },
  });
}
