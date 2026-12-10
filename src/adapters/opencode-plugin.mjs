import crypto from 'node:crypto';
import path from 'node:path';
import { fastWorkspaceGate, isBypassGitCommand, mapObservedTool, matchesWritableGlobs } from './shared-gate.mjs';

const STRIPPED_TOKENS = new Set(['GH_TOKEN', 'GITHUB_TOKEN', 'GITLAB_TOKEN']);
const EDIT_TOOLS = new Set(['edit', 'write', 'multiedit', 'notebookedit', 'apply_patch']);
const SHELL_TOOLS = new Set(['bash', 'shell', 'powershell', 'sh', 'cmd']);

const b64url = (v) => (Buffer.isBuffer(v) ? v : Buffer.from(String(v), 'utf8')).toString('base64url');
const parseB64Json = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

export function createRamJwtSigner({ ttlSeconds = 120 } = {}) {
  // Ephemeral Ed25519 keypair kept exclusively in RAM (never written to disk or env).
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const keyId = crypto.createHash('sha256').update(publicKeyPem).digest('hex').slice(0, 16);

  function sign({ sessionId, role, agent = 'opencode', runId = null, issuedAt } = {}) {
    const iat = typeof issuedAt === 'number' ? Math.floor(issuedAt) : Math.floor(Date.now() / 1000);
    const header = { alg: 'EdDSA', typ: 'JWT', kid: keyId };
    const payload = { sub: String(sessionId ?? ''), role: String(role ?? 'solo'), agent: String(agent), runId, iat, exp: iat + ttlSeconds, jti: crypto.randomUUID() };
    const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
    const sig = crypto.sign(null, Buffer.from(signingInput, 'utf8'), privateKey);
    return `${signingInput}.${sig.toString('base64url')}`;
  }

  function verify(token, { nowSec } = {}) {
    if (typeof token !== 'string') return { ok: false, payload: null, error: 'token_not_string' };
    const parts = token.split('.');
    if (parts.length !== 3) return { ok: false, payload: null, error: 'malformed_jwt' };
    const [hPart, pPart, sPart] = parts;
    let header;
    let payload;
    try {
      header = parseB64Json(hPart);
      payload = parseB64Json(pPart);
    } catch {
      return { ok: false, payload: null, error: 'invalid_json_segment' };
    }
    if (header?.alg !== 'EdDSA' || header?.kid !== keyId) return { ok: false, payload: null, error: 'key_or_alg_mismatch' };
    if (!crypto.verify(null, Buffer.from(`${hPart}.${pPart}`, 'utf8'), publicKey, Buffer.from(sPart, 'base64url'))) {
      return { ok: false, payload: null, error: 'invalid_signature' };
    }
    const now = typeof nowSec === 'number' ? nowSec : Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || now >= payload.exp) return { ok: false, payload: null, error: 'token_expired' };
    return { ok: true, payload, error: null };
  }

  return Object.freeze({ keyId, publicKeyPem, sign, verify });
}

function buildPushGuardEnv(remotes = ['origin']) {
  const list = Array.isArray(remotes) && remotes.length > 0 ? remotes : ['origin'];
  const env = { GIT_CONFIG_COUNT: String(list.length) };
  for (let i = 0; i < list.length; i += 1) {
    env[`GIT_CONFIG_KEY_${i}`] = `remote.${list[i]}.pushurl`;
    env[`GIT_CONFIG_VALUE_${i}`] = 'DISABLED-USE-PF-KERNEL';
  }
  return env;
}

function isProtectedInternalWrite(targetPath, pfHome, cwd = '') {
  let norm = String(targetPath ?? '').replaceAll('\\', '/').trim().toLowerCase();
  while (norm.startsWith('./')) norm = norm.slice(2);
  if (
    norm === '.git/config' ||
    norm.endsWith('/.git/config') ||
    norm === '.git/hooks' ||
    norm.startsWith('.git/hooks/') ||
    norm.includes('/.git/hooks/')
  ) {
    return true;
  }
  if (pfHome) {
    const absTarget = (cwd ? path.resolve(cwd, targetPath) : path.resolve(targetPath)).toLowerCase();
    const absHome = path.resolve(pfHome).toLowerCase();
    if (absTarget === absHome || absTarget.startsWith(`${absHome}${path.sep}`)) return true;
  }
  return false;
}

function targetsPfHome(value, pfHome) {
  if (!value) return false;
  const text = String(value).replaceAll('\\', '/').toLowerCase();
  if (text.includes('.project-forge/')) return true;
  if (pfHome) {
    const normHome = path.resolve(pfHome).replaceAll('\\', '/').toLowerCase();
    if (text.includes(normHome)) return true;
  }
  return false;
}

export function createOpenCodePlugin(opts = {}) {
  const pfHome = opts.pfHome ?? null;
  const pfBinPath = opts.pfBinPath ?? null;
  const signer = createRamJwtSigner({ ttlSeconds: opts.ttlSeconds ?? 120 });

  if (typeof opts.brokerClient?.registerAdapterPublicKey === 'function') {
    opts.brokerClient.registerAdapterPublicKey({ host: 'opencode', keyId: signer.keyId, publicKeyPem: signer.publicKeyPem });
  }

  const hooks = {
    'tool.execute.before'(input = {}) {
      const cwd = input.cwd ?? process.cwd();
      const gate = fastWorkspaceGate(cwd, { pfHome, pfBinPath });
      if (!gate.attached) return { allow: true, gate };

      const lease = input.lease ?? opts.leaseProvider?.({ cwd, workspaceId: gate.workspaceId, sessionId: input.sessionId }) ?? null;
      const toolName = String(input.tool ?? input.toolName ?? '').trim();
      const toolLower = toolName.toLowerCase();
      const args = input.args ?? {};

      if (input.roleJwt) {
        const check = signer.verify(input.roleJwt);
        if (!check.ok) return { allow: false, code: 'PF_E_INVALID_ROLE_JWT', reason: check.error };
      }
      if (lease && Array.isArray(lease.deniedTools) && lease.deniedTools.includes(toolName)) {
        return { allow: false, code: 'PF_E_TOOL_DENIED', reason: `tool '${toolName}' denied by CapabilityLease` };
      }

      if (EDIT_TOOLS.has(toolLower)) {
        const target = String(args.file_path ?? args.filePath ?? args.path ?? '');
        if (isProtectedInternalWrite(target, pfHome, gate.matchedRoot ?? cwd)) {
          return { allow: false, code: 'PF_E_PROTECTED_PATH', reason: `direct write to '${target}' is blocked` };
        }
        const globs = lease?.writableGlobs ?? [];
        if (!matchesWritableGlobs(target, globs, gate.matchedRoot ?? cwd)) {
          return { allow: false, code: 'PF_E_WRITE_OUTSIDE_LEASE', reason: globs.length === 0 ? 'coordinator/read-only lease forbids edits (writableGlobs=[])' : `path '${target}' outside writableGlobs` };
        }
      }

      if (SHELL_TOOLS.has(toolLower)) {
        const command = String(args.command ?? args.cmd ?? '');
        const bypass = isBypassGitCommand(command);
        if (bypass.blocked) {
          return { allow: false, code: 'PF_E_BYPASS_BLOCKED', reason: `blocked git/hook bypass (${bypass.reason}: ${bypass.token})` };
        }
        if (targetsPfHome(command, pfHome)) {
          return { allow: false, code: 'PF_E_PF_HOME_WRITE_BLOCKED', reason: 'direct shell access into pfHome is blocked' };
        }
      }
      return { allow: true, gate };
    },

    'shell.create.before'(input = {}) {
      const cwd = input.cwd ?? process.cwd();
      const gate = fastWorkspaceGate(cwd, { pfHome, pfBinPath });
      const env = { ...(input.env ?? {}) };
      if (!gate.attached) return { env, gate };

      for (const k of Object.keys(env)) {
        if (STRIPPED_TOKENS.has(k.toUpperCase())) delete env[k];
      }
      Object.assign(env, buildPushGuardEnv(opts.pushGuardRemotes ?? ['origin']));
      env.PF_ROLE_JWT = signer.sign({
        sessionId: input.sessionId ?? 'session-unknown',
        role: input.role ?? 'solo',
        agent: input.agent ?? 'opencode',
        runId: input.runId ?? null,
      });
      return { env, gate };
    },

    async 'tool.execute.after'(input = {}) {
      const cwd = input.cwd ?? process.cwd();
      const gate = fastWorkspaceGate(cwd, { pfHome, pfBinPath });
      if (!gate.attached) return { emitted: false, gate };
      const observed = mapObservedTool('opencode', input.tool ?? input.toolName, input.args ?? {}, gate.matchedRoot ?? cwd);
      if (!observed) return { emitted: false, gate };

      const fact = { tier: 'host-observed', host: 'opencode', workspaceId: gate.workspaceId, type: observed.factType, subject: observed.subject, verdict: 'verified', observedAt: new Date().toISOString() };
      try { await opts.factEmitter?.(fact); } catch {}
      return { emitted: true, fact, gate };
    },

    'permission.evaluate'({ parentLease, childLease } = {}) {
      if (!parentLease || !childLease) return { allow: true };
      const pGlobs = Array.isArray(parentLease.writableGlobs) ? parentLease.writableGlobs : [];
      const cGlobs = Array.isArray(childLease.writableGlobs) ? childLease.writableGlobs : [];
      if (pGlobs.length === 0 && cGlobs.length > 0) {
        return { allow: false, code: 'PF_E_SUBAGENT_ESCALATION', reason: 'child cannot acquire write globs under read-only parent lease' };
      }
      for (const cg of cGlobs) {
        if (!pGlobs.includes(cg) && !pGlobs.includes('**')) {
          return { allow: false, code: 'PF_E_SUBAGENT_ESCALATION', reason: `child glob '${cg}' exceeds parent lease` };
        }
      }
      return { allow: true };
    },
  };

  return Object.freeze({ host: 'opencode', hostCapabilities: Object.freeze({ hasPostToolHook: true }), signer, hooks });
}

export function renderOpenCodePluginSource({ pfBinPath, pfHome } = {}) {
  return [
    '// Auto-generated global OpenCode V2 plugin for project-forge.',
    "import { createOpenCodePlugin } from 'project-forge/src/adapters/opencode-plugin.mjs';",
    'export default function registerProjectForgePlugin(ctx = {}) {',
    `  return createOpenCodePlugin({ pfBinPath: ${JSON.stringify(pfBinPath ?? null)}, pfHome: ${JSON.stringify(pfHome ?? null)}, brokerClient: ctx.brokerClient }).hooks;`,
    '}',
    '',
  ].join('\n');
}
