import { createCliForgeDriver } from './cli-drivers.mjs';
import { createLocalForgeDriver, createMemoryTaskStore, createSqliteTaskStore } from './local-driver.mjs';
import { createRestForgeDriver, DIALECTS, KNOWN_PUBLIC_HOSTS, loadHostsConfig, resolveHostDialect } from './rest-fallback.mjs';
import { resolveSshHost } from './ssh.mjs';
import { buildWorkpadMarker, embedWorkpadMarker, execCli, forgeFetch, redactTokens } from './transport.mjs';

export {
  buildWorkpadMarker, createCliForgeDriver, createLocalForgeDriver, createMemoryTaskStore,
  createRestForgeDriver, createSqliteTaskStore, DIALECTS, embedWorkpadMarker, execCli, forgeFetch,
  KNOWN_PUBLIC_HOSTS, loadHostsConfig, redactTokens, resolveHostDialect, resolveSshHost,
};

function splitOwnerRepo(rawPath) {
  let clean = String(rawPath ?? '');
  while (clean.startsWith('/')) clean = clean.slice(1);
  while (clean.endsWith('/')) clean = clean.slice(0, -1);
  if (clean.endsWith('.git')) clean = clean.slice(0, -4);
  const slash = clean.lastIndexOf('/');
  return slash > 0 && slash < clean.length - 1
    ? { owner: clean.slice(0, slash), repo: clean.slice(slash + 1) }
    : { owner: '', repo: clean };
}

export function parseRemoteUrl(rawUrl) {
  const input = String(rawUrl ?? '').trim();
  if (!input) return null;
  if (input.includes('://')) {
    try {
      const u = new URL(input);
      const protocol = u.protocol.endsWith(':') ? u.protocol.slice(0, -1) : u.protocol;
      const { owner, repo } = splitOwnerRepo(u.pathname);
      return { protocol, host: u.hostname, port: u.port ? Number.parseInt(u.port, 10) : null, owner, repo, isSsh: protocol === 'ssh' };
    } catch {
      return null;
    }
  }
  const colon = input.indexOf(':');
  if (colon > 0 && !input.startsWith('/') && !(colon === 1 && input.length > 2)) {
    const hostPart = input.slice(0, colon);
    const at = hostPart.lastIndexOf('@');
    const host = at >= 0 ? hostPart.slice(at + 1) : hostPart;
    const { owner, repo } = splitOwnerRepo(input.slice(colon + 1));
    if (!host || !owner || !repo) return null;
    return { protocol: 'ssh', host, port: null, owner, repo, isSsh: true };
  }
  return null;
}

async function detectOriginRemoteUrl(cwd, execFn) {
  if (!cwd) return null;
  const res = await execFn('git', ['remote', 'get-url', 'origin'], { cwd, timeoutMs: 5000 });
  return res.ok ? (res.stdout.split('\n')[0]?.trim() || null) : null;
}

async function isCliAvailable(cli, availability, execFn) {
  if (!cli) return false;
  if (availability && Object.hasOwn(availability, cli)) return Boolean(availability[cli]);
  return (await execFn(cli, ['--version'], { timeoutMs: 3000 })).ok;
}

export async function selectForgeDriver(opts = {}) {
  const execFn = opts.execFn ?? execCli;
  const rawUrl = opts.remoteUrl ?? (await detectOriginRemoteUrl(opts.cwd, execFn));
  const parsed = parseRemoteUrl(rawUrl);
  if (!parsed || !parsed.owner || !parsed.repo) {
    return createLocalForgeDriver({ localTaskStore: opts.localTaskStore, mode: 'git-only' });
  }
  let effectiveHost = parsed.host;
  if (parsed.isSsh) {
    const resolved = await resolveSshHost(parsed.host, { execFn });
    if (resolved.hostname) effectiveHost = resolved.hostname;
  }
  const hostsMap = opts.hostsMap ?? loadHostsConfig(opts.pfHome);
  const hostInfo = resolveHostDialect(effectiveHost, hostsMap);
  if (!hostInfo) {
    // Unknown host degrades cleanly to git-only without anonymous DNS/HTTP probing.
    return createLocalForgeDriver({ localTaskStore: opts.localTaskStore, mode: 'git-only' });
  }
  if (opts.preferCli !== false && hostInfo.cli && (await isCliAvailable(hostInfo.cli, opts.cliAvailability, execFn))) {
    return createCliForgeDriver({
      dialect: hostInfo.dialect, host: hostInfo.host, owner: parsed.owner, repo: parsed.repo,
      cwd: opts.cwd, timeoutMs: opts.timeoutMs, execFn,
    });
  }
  if (opts.token || opts.allowAnonymousRest) {
    return createRestForgeDriver({
      dialect: hostInfo.dialect, apiBase: hostInfo.apiBase, host: hostInfo.host, owner: parsed.owner, repo: parsed.repo,
      token: opts.token ?? '', cwd: opts.cwd, timeoutMs: opts.timeoutMs, fetchFn: opts.fetchFn, execFn,
    });
  }
  return createLocalForgeDriver({ localTaskStore: opts.localTaskStore, mode: 'git-only' });
}

export function registerForgeCoreCapabilities(registry, { store = null } = {}) {
  const localTaskStore = store ? createSqliteTaskStore(store) : createMemoryTaskStore();
  const localDriver = createLocalForgeDriver({ localTaskStore, mode: 'git-only' });
  registry.registerCapability({
    id: 'pf.forge.identity',
    effect: 'read',
    emits: ['pf.forge.identity'],
    metadata: { group: 'forge', defaultRole: 'coordinator', defaultSandbox: 'read-only', preset: false, supportsSlot: false },
    execute: async ({ input }) => ({
      exitCode: 0,
      verdict: 'verified',
      factType: 'pf.forge.identity',
      payload: await localDriver.identity(input || {}),
    }),
  });
  registry.registerCapability({
    id: 'pf.forge.post_workpad',
    effect: 'external',
    emits: ['pf.forge.workpad_posted'],
    metadata: { group: 'forge', defaultRole: 'coordinator', defaultSandbox: 'external-oneway', preset: false, supportsSlot: false },
    execute: async ({ input }) => ({
      exitCode: 0,
      verdict: 'verified',
      factType: 'pf.forge.workpad_posted',
      payload: await localDriver.postWorkpad(input?.itemRef, input?.marker || 'pf-workpad', input?.markdown || ''),
    }),
  });
  registry.registerCapability({
    id: 'pf.forge.open_pr',
    effect: 'external',
    emits: ['pf.forge.pr_opened'],
    metadata: { group: 'forge', defaultRole: 'coordinator', defaultSandbox: 'external-oneway', preset: false, supportsSlot: false },
    execute: async ({ input }) => ({
      exitCode: 0,
      verdict: 'verified',
      factType: 'pf.forge.pr_opened',
      payload: await localDriver.openPR(input || {}),
    }),
  });
  registry.registerCapability({
    id: 'pf.forge.merge_pr',
    effect: 'external',
    emits: ['pf.forge.pr_merged'],
    metadata: { group: 'forge', defaultRole: 'coordinator', defaultSandbox: 'external-oneway', preset: false, supportsSlot: false },
    execute: async ({ input }) => ({
      exitCode: 0,
      verdict: 'verified',
      factType: 'pf.forge.pr_merged',
      payload: await localDriver.mergePR(input?.prRef, {
        strategy: input?.strategy || 'squash',
        expectedHeadSha: input?.expectedHeadSha ?? null,
      }),
    }),
  });
  return { localTaskStore, localDriver };
}