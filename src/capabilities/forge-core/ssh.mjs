import { execCli } from './transport.mjs';

export async function resolveSshHost(alias, opts = {}) {
  const target = String(alias ?? '').trim();
  if (!target) return { ok: false, alias: '', hostname: '', port: 22, user: null };
  const execFn = opts.execFn ?? execCli;
  const res = await execFn('ssh', ['-G', target], { timeoutMs: opts.timeoutMs ?? 3000 });
  if (!res.ok) return { ok: false, alias: target, hostname: target, port: 22, user: null };

  let hostname = target;
  let port = 22;
  let user = null;
  let gotHost = false;
  let gotPort = false;
  let gotUser = false;

  for (const raw of res.stdout.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (!gotHost && line.startsWith('hostname ')) {
      hostname = line.slice(9).trim() || target;
      gotHost = true;
    } else if (!gotPort && line.startsWith('port ')) {
      const n = Number.parseInt(line.slice(5).trim(), 10);
      if (Number.isInteger(n) && n > 0) port = n;
      gotPort = true;
    } else if (!gotUser && line.startsWith('user ')) {
      user = line.slice(5).trim() || null;
      gotUser = true;
    }
  }
  return { ok: true, alias: target, hostname, port, user };
}
