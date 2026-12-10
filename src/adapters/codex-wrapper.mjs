import { fastWorkspaceGate } from './shared-gate.mjs';

export const PHASE_SANDBOX_MODE = Object.freeze({
  explore: 'read-only',
  review: 'read-only',
  review_behavior: 'read-only',
  review_structure: 'read-only',
  plan: 'read-only',
  implement: 'workspace-write',
});

export const CODEX_FORBIDDEN_PATTERNS = Object.freeze([
  '--no-verify',
  'HUSKY=0',
  'LEFTHOOK=0',
  'core.hooksPath=',
]);

export const PF_STATIC_MCP_TOOLS = Object.freeze([
  'pf_orient',
  'pf_run',
  'pf_plan',
  'pf_propose',
  'pf_artifact',
]);

export function resolveCodexSandboxMode(phase) {
  const key = String(phase ?? '').trim().toLowerCase();
  return Object.hasOwn(PHASE_SANDBOX_MODE, key) ? PHASE_SANDBOX_MODE[key] : 'read-only';
}

export function buildCodexExecSpec({
  phase = 'explore',
  prompt,
  cwd = process.cwd(),
  model = null,
  pfHome = null,
  pfBinPath = null,
  extraArgs = [],
} = {}) {
  const gate = fastWorkspaceGate(cwd, { pfHome, pfBinPath });
  const sandboxMode = resolveCodexSandboxMode(phase);
  const args = ['exec', '-s', sandboxMode];

  if (cwd) {
    args.push('-C', cwd);
  }
  if (model) {
    args.push('-m', String(model));
  }
  for (const arg of extraArgs) {
    if (typeof arg === 'string' && arg.length > 0) args.push(arg);
  }
  if (typeof prompt === 'string' && prompt.length > 0) {
    args.push(prompt);
  }

  return {
    command: 'codex',
    args,
    cwd,
    phase,
    sandboxMode,
    attached: gate.attached,
    workspaceId: gate.workspaceId ?? null,
    hostCapabilities: Object.freeze({ hasPostToolHook: false }),
    readOnlyPaths: Object.freeze(['.git/', '.codex/', '.agents/', '~/.project-forge/']),
  };
}

export function renderCodexConfig({
  pfBinPath = 'pf',
  nodePath = 'node',
  pfHome = null,
} = {}) {
  return {
    host: 'codex',
    hostCapabilities: {
      hasPostToolHook: false,
    },
    mcpServers: {
      'project-forge': {
        transport: 'stdio',
        command: nodePath,
        args: [pfBinPath, 'mcp'],
        env: pfHome ? { PF_HOME: pfHome } : {},
        tools: [...PF_STATIC_MCP_TOOLS],
      },
    },
    sandboxPhases: { ...PHASE_SANDBOX_MODE },
    rules: {
      forbidden: [...CODEX_FORBIDDEN_PATTERNS],
    },
  };
}

export function renderCodexToml({
  pfBinPath = 'pf',
  nodePath = 'node',
} = {}) {
  return [
    '[mcp_servers.project-forge]',
    `command = ${JSON.stringify(nodePath)}`,
    `args = [${JSON.stringify(pfBinPath)}, "mcp"]`,
    '',
  ].join('\n');
}
