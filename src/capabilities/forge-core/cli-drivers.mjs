import { buildWorkpadMarker, embedWorkpadMarker, execCli, sleepMs } from './transport.mjs';

const MERGE_RETRY_DELAYS = [1500, 3000];

const itemNum = (ref) => (typeof ref === 'object' && ref !== null ? String(ref.number ?? ref.id ?? '') : String(ref ?? ''));

function parseJson(text, ctx) {
  try { return JSON.parse(text); } catch { throw new Error(`${ctx}: expected JSON output`); }
}

async function lsRemoteSha(cwd, branch, execFn) {
  if (!cwd || !branch) return null;
  const res = await execFn('git', ['ls-remote', 'origin', `refs/heads/${branch}`], { cwd, timeoutMs: 8000 });
  if (!res.ok) return null;
  const first = res.stdout.split('\n')[0]?.trim() ?? '';
  const tab = first.indexOf('\t');
  return tab > 0 ? first.slice(0, tab).trim() : null;
}

async function runCliJson(execFn, bin, args, opts, ctx) {
  const res = await execFn(bin, args, opts);
  if (!res.ok) {
    const err = new Error(`${bin} ${ctx} failed (${res.exitCode}): ${res.stderr.trim()}`);
    err.code = 'PF_E_FORGE_CLI';
    throw err;
  }
  return res.stdout.trim() ? parseJson(res.stdout, `${bin} ${ctx}`) : null;
}

async function runMergeRetry(execFn, bin, args, opts, retryDelaysMs) {
  for (let i = 0; i <= retryDelaysMs.length; i += 1) {
    const res = await execFn(bin, args, opts);
    if (res.ok) return res.stdout.trim() ? parseJson(res.stdout, `${bin} mergePR`) : {};
    const transient = res.stderr.includes('405') || res.stderr.includes('409');
    if (!transient || i === retryDelaysMs.length) {
      const err = new Error(`${bin} mergePR failed: ${res.stderr.trim()}`);
      err.code = 'PF_E_FORGE_MERGE';
      throw err;
    }
    await sleepMs(retryDelaysMs[i]);
  }
  return {};
}

function createGhDriver({ host, owner, repo, cwd, timeoutMs, execFn, retryDelaysMs }) {
  const slug = `${owner}/${repo}`;
  const hArgs = host && host !== 'github.com' ? ['--hostname', host] : [];
  const gh = (args, ctx) => runCliJson(execFn, 'gh', ['api', ...hArgs, ...args], { cwd, timeoutMs }, ctx);

  return Object.freeze({
    dialect: 'github',
    transport: 'cli:gh',
    capabilities: Object.freeze({ supportsPR: true, supportsWorkpad: true, supportsRemoteChecks: true, supportsMerge: true }),
    async identity() {
      const u = await gh(['user'], 'identity');
      return { provider: 'github', host, login: u?.login ?? null, authenticated: Boolean(u?.login) };
    },
    async getItem(ref) {
      const n = itemNum(ref);
      const d = await gh([`repos/${slug}/issues/${n}`], 'getItem');
      return { id: String(d.number ?? n), title: d.title ?? '', body: d.body ?? '', state: d.state ?? 'open', url: d.html_url ?? null, isPR: Boolean(d.pull_request) };
    },
    async postWorkpad(itemRef, marker, markdown) {
      const n = itemNum(itemRef);
      const tag = buildWorkpadMarker(marker);
      const body = embedWorkpadMarker(marker, markdown);
      const list = await gh([`repos/${slug}/issues/${n}/comments`], 'listComments');
      const hit = Array.isArray(list) ? list.find((c) => typeof c?.body === 'string' && c.body.includes(tag)) : null;
      if (hit) {
        const up = await gh(['-X', 'PATCH', `repos/${slug}/issues/comments/${hit.id}`, '-f', `body=${body}`], 'updateWorkpad');
        return { commentId: String(up?.id ?? hit.id), updated: true };
      }
      const cr = await gh(['-X', 'POST', `repos/${slug}/issues/${n}/comments`, '-f', `body=${body}`], 'createWorkpad');
      return { commentId: String(cr?.id ?? ''), updated: false };
    },
    async openPR({ head, base, title, body, draft = false }) {
      const pr = await gh(['-X', 'POST', `repos/${slug}/pulls`, '-f', `head=${head}`, '-f', `base=${base}`, '-f', `title=${title}`, '-f', `body=${body ?? ''}`, '-F', `draft=${draft ? 'true' : 'false'}`], 'openPR');
      return { number: pr.number, url: pr.html_url ?? null, headSha: pr.head?.sha ?? null };
    },
    async getPRStatus(prRef) {
      const pr = await gh([`repos/${slug}/pulls/${itemNum(prRef)}`], 'getPRStatus');
      return { number: pr.number, state: pr.merged ? 'merged' : (pr.state ?? 'open'), merged: Boolean(pr.merged), mergeable: pr.mergeable ?? null, headBranch: pr.head?.ref ?? null, headSha: pr.head?.sha ?? null, baseBranch: pr.base?.ref ?? null };
    },
    async mergePR(prRef, { strategy = 'squash', expectedHeadSha } = {}) {
      const args = ['api', ...hArgs, '-X', 'PUT', `repos/${slug}/pulls/${itemNum(prRef)}/merge`, '-f', `merge_method=${strategy}`];
      if (expectedHeadSha) args.push('-f', `sha=${expectedHeadSha}`);
      const d = await runMergeRetry(execFn, 'gh', args, { cwd, timeoutMs }, retryDelaysMs);
      return { merged: Boolean(d.merged ?? true), sha: d.sha ?? expectedHeadSha ?? null, strategy };
    },
  });
}

function createGlabDriver({ host, owner, repo, cwd, timeoutMs, execFn, retryDelaysMs }) {
  const proj = encodeURIComponent(`${owner}/${repo}`);
  const env = host && host !== 'gitlab.com' ? { ...process.env, GITLAB_HOST: host } : undefined;
  const glab = (args, ctx) => runCliJson(execFn, 'glab', ['api', ...args], { cwd, env, timeoutMs }, ctx);

  return Object.freeze({
    dialect: 'gitlab',
    transport: 'cli:glab',
    capabilities: Object.freeze({ supportsPR: true, supportsWorkpad: true, supportsRemoteChecks: true, supportsMerge: true }),
    async identity() {
      const u = await glab(['user'], 'identity');
      return { provider: 'gitlab', host, login: u?.username ?? null, authenticated: Boolean(u?.username) };
    },
    async getItem(ref) {
      const n = itemNum(ref);
      const d = await glab([`projects/${proj}/issues/${n}`], 'getItem');
      return { id: String(d.iid ?? n), title: d.title ?? '', body: d.description ?? '', state: d.state ?? 'opened', url: d.web_url ?? null, isPR: false };
    },
    async postWorkpad(itemRef, marker, markdown) {
      const n = itemNum(itemRef);
      const kind = typeof itemRef === 'object' && itemRef?.isPR ? 'merge_requests' : 'issues';
      const tag = buildWorkpadMarker(marker);
      const body = embedWorkpadMarker(marker, markdown);
      const notes = await glab([`projects/${proj}/${kind}/${n}/notes`], 'listNotes');
      const hit = Array.isArray(notes) ? notes.find((x) => typeof x?.body === 'string' && x.body.includes(tag)) : null;
      if (hit) {
        const up = await glab(['-X', 'PUT', `projects/${proj}/${kind}/${n}/notes/${hit.id}`, '-f', `body=${body}`], 'updateWorkpad');
        return { commentId: String(up?.id ?? hit.id), updated: true };
      }
      const cr = await glab(['-X', 'POST', `projects/${proj}/${kind}/${n}/notes`, '-f', `body=${body}`], 'createWorkpad');
      return { commentId: String(cr?.id ?? ''), updated: false };
    },
    async openPR({ head, base, title, body, draft = false }) {
      const mrTitle = draft && !title.startsWith('Draft: ') ? `Draft: ${title}` : title;
      const mr = await glab(['-X', 'POST', `projects/${proj}/merge_requests`, '-f', `source_branch=${head}`, '-f', `target_branch=${base}`, '-f', `title=${mrTitle}`, '-f', `description=${body ?? ''}`], 'openPR');
      return { number: mr.iid, url: mr.web_url ?? null, headSha: mr.sha ?? null };
    },
    async getPRStatus(prRef) {
      const mr = await glab([`projects/${proj}/merge_requests/${itemNum(prRef)}`], 'getPRStatus');
      const lsSha = await lsRemoteSha(cwd, mr.source_branch, execFn);
      return { number: mr.iid, state: mr.state === 'merged' ? 'merged' : mr.state, merged: mr.state === 'merged', mergeable: mr.merge_status === 'can_be_merged', headBranch: mr.source_branch ?? null, headSha: lsSha ?? mr.sha ?? null, baseBranch: mr.target_branch ?? null };
    },
    async mergePR(prRef, { strategy = 'squash', expectedHeadSha } = {}) {
      const args = ['api', '-X', 'PUT', `projects/${proj}/merge_requests/${itemNum(prRef)}/merge`];
      if (strategy === 'squash') args.push('-f', 'squash=true');
      if (expectedHeadSha) args.push('-f', `sha=${expectedHeadSha}`);
      const d = await runMergeRetry(execFn, 'glab', args, { cwd, env, timeoutMs }, retryDelaysMs);
      return { merged: d.state === 'merged' || Boolean(d.merge_commit_sha), sha: d.merge_commit_sha ?? expectedHeadSha ?? null, strategy };
    },
  });
}

function createTeaDriver({ host, owner, repo, cwd, timeoutMs, execFn }) {
  const capped = Math.min(timeoutMs, 15_000);
  const rArgs = ['--repo', `${owner}/${repo}`];
  const teaJson = (args, ctx) => runCliJson(execFn, 'tea', [...args, '--output', 'json'], { cwd, timeoutMs: capped }, ctx);

  return Object.freeze({
    dialect: 'gitea',
    transport: 'cli:tea',
    capabilities: Object.freeze({ supportsPR: true, supportsWorkpad: true, supportsRemoteChecks: false, supportsMerge: true }),
    async identity() {
      const d = await teaJson(['whoami'], 'identity');
      return { provider: 'gitea', host, login: d?.login ?? d?.username ?? null, authenticated: Boolean(d) };
    },
    async getItem(ref) {
      const n = itemNum(ref);
      const d = await teaJson(['issues', ...rArgs, n], 'getItem');
      return { id: String(d?.index ?? n), title: d?.title ?? '', body: d?.body ?? '', state: d?.state ?? 'open', url: d?.url ?? null, isPR: false };
    },
    async postWorkpad(itemRef, marker, markdown) {
      const n = itemNum(itemRef);
      const res = await execFn('tea', ['comment', ...rArgs, n, embedWorkpadMarker(marker, markdown)], { cwd, timeoutMs: capped });
      if (!res.ok) throw new Error(`tea postWorkpad failed: ${res.stderr.trim()}`);
      return { commentId: `${n}:${marker}`, updated: false };
    },
    async openPR({ head, base, title, body }) {
      const res = await execFn('tea', ['pulls', 'create', ...rArgs, '--head', head, '--base', base, '--title', title, '--description', body ?? ''], { cwd, timeoutMs: capped });
      if (!res.ok) throw new Error(`tea openPR failed: ${res.stderr.trim()}`);
      return { number: null, url: res.stdout.trim() || null, headSha: null };
    },
    async getPRStatus(prRef) {
      const n = itemNum(prRef);
      const pr = await teaJson(['pulls', ...rArgs, n], 'getPRStatus');
      return { number: pr?.index ?? Number(n), state: pr?.merged ? 'merged' : (pr?.state ?? 'open'), merged: Boolean(pr?.merged), mergeable: pr?.mergeable ?? null, headBranch: pr?.head?.ref ?? null, headSha: pr?.head?.sha ?? null, baseBranch: pr?.base?.ref ?? null };
    },
    async mergePR(prRef, { strategy = 'squash', expectedHeadSha } = {}) {
      const n = itemNum(prRef);
      const st = await this.getPRStatus(n);
      if (expectedHeadSha && st.headSha && st.headSha !== expectedHeadSha) {
        const err = new Error(`tea mergePR headSha mismatch: expected ${expectedHeadSha}, got ${st.headSha}`);
        err.code = 'PF_E_FORGE_SHA_MISMATCH';
        throw err;
      }
      const res = await execFn('tea', ['pulls', 'merge', ...rArgs, '--style', strategy, n], { cwd, timeoutMs: capped });
      if (!res.ok) throw new Error(`tea mergePR failed: ${res.stderr.trim()}`);
      return { merged: true, sha: expectedHeadSha ?? st.headSha ?? null, strategy };
    },
  });
}

export function createCliForgeDriver(opts) {
  const cfg = {
    host: opts.host ?? '',
    owner: opts.owner ?? '',
    repo: opts.repo ?? '',
    cwd: opts.cwd,
    timeoutMs: opts.timeoutMs ?? 15_000,
    execFn: opts.execFn ?? execCli,
    retryDelaysMs: opts.retryDelaysMs ?? MERGE_RETRY_DELAYS,
  };
  if (opts.dialect === 'github') return createGhDriver(cfg);
  if (opts.dialect === 'gitlab') return createGlabDriver(cfg);
  if (opts.dialect === 'gitea' || opts.dialect === 'forgejo') return createTeaDriver(cfg);
  throw new Error(`Unsupported CLI forge dialect: ${String(opts.dialect)}`);
}
