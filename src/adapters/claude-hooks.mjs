import path from 'node:path';
import { fastWorkspaceGate, isBypassGitCommand, mapObservedTool, matchesWritableGlobs } from './shared-gate.mjs';

const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

function targetsPfHome(value, pfHome) {
  if (!pfHome || !value) return false;
  const text = String(value).replaceAll('\\', '/').toLowerCase();
  const normHome = path.resolve(pfHome).replaceAll('\\', '/').toLowerCase();
  return text.includes(normHome) || text.includes('.project-forge/');
}

export function handlePreToolUse(payload = {}, opts = {}) {
  const cwd = payload.cwd ?? opts.cwd ?? process.cwd();
  const pfHome = opts.pfHome ?? null;
  const gate = fastWorkspaceGate(cwd, { pfHome, pfBinPath: opts.pfBinPath ?? null });
  if (!gate.attached) return { exitCode: 0, allow: true, stderr: '', gate };

  const toolName = String(payload.tool_name ?? payload.toolName ?? '');
  const toolInput = payload.tool_input ?? payload.toolInput ?? {};
  const lease = opts.lease ?? opts.leaseProvider?.({ cwd, workspaceId: gate.workspaceId }) ?? null;

  if (toolName === 'Read') return { exitCode: 0, allow: true, stderr: '', gate };

  if (SHELL_TOOLS.has(toolName)) {
    const command = String(toolInput.command ?? toolInput.cmd ?? '');
    const bypass = isBypassGitCommand(command);
    if (bypass.blocked) {
      return {
        exitCode: 2,
        allow: false,
        code: 'PF_E_BYPASS_BLOCKED',
        stderr: `[project-forge] Blocked ${toolName} (${bypass.reason}: ${bypass.token}).`,
        gate,
      };
    }
    if (targetsPfHome(command, pfHome)) {
      return {
        exitCode: 2,
        allow: false,
        code: 'PF_E_PF_HOME_WRITE_BLOCKED',
        stderr: '[project-forge] Blocked direct shell access into ~/.project-forge/.',
        gate,
      };
    }
    return { exitCode: 0, allow: true, stderr: '', gate };
  }

  if (WRITE_TOOLS.has(toolName)) {
    const filePath = String(toolInput.file_path ?? toolInput.filePath ?? toolInput.path ?? '');
    if (targetsPfHome(filePath, pfHome)) {
      return { exitCode: 2, allow: false, code: 'PF_E_PF_HOME_WRITE_BLOCKED', stderr: `[project-forge] Blocked ${toolName} into ~/.project-forge/.`, gate };
    }
    const globs = lease?.writableGlobs ?? [];
    if (!matchesWritableGlobs(filePath, globs, gate.matchedRoot ?? cwd)) {
      return {
        exitCode: 2,
        allow: false,
        code: 'PF_E_WRITE_OUTSIDE_LEASE',
        stderr: `[project-forge] Blocked ${toolName}: ${globs.length === 0 ? 'coordinator lease writableGlobs=[]' : `outside writableGlobs (${filePath})`}.`,
        gate,
      };
    }
  }

  return { exitCode: 0, allow: true, stderr: '', gate };
}

export async function handlePostToolUse(payload = {}, opts = {}) {
  const cwd = payload.cwd ?? opts.cwd ?? process.cwd();
  const gate = fastWorkspaceGate(cwd, { pfHome: opts.pfHome ?? null, pfBinPath: opts.pfBinPath ?? null });
  if (!gate.attached) return { exitCode: 0, emitted: false, gate };

  const observed = mapObservedTool('claude', payload.tool_name ?? payload.toolName, payload.tool_input ?? payload.toolInput ?? {}, gate.matchedRoot ?? cwd);
  if (!observed) return { exitCode: 0, emitted: false, gate };

  const fact = { tier: 'host-observed', host: 'claude', workspaceId: gate.workspaceId, type: observed.factType, subject: observed.subject, verdict: 'verified', observedAt: new Date().toISOString() };
  try { await opts.factEmitter?.(fact); } catch {}
  return { exitCode: 0, emitted: true, fact, gate };
}

export async function handleStop(payload = {}, opts = {}) {
  const cwd = payload.cwd ?? opts.cwd ?? process.cwd();
  const gate = fastWorkspaceGate(cwd, { pfHome: opts.pfHome ?? null, pfBinPath: opts.pfBinPath ?? null });
  if (!gate.attached) return { exitCode: 0, allow: true, stderr: '', gate };

  const checklist = typeof opts.checklistProvider === 'function'
    ? await opts.checklistProvider({ cwd, workspaceId: gate.workspaceId })
    : (opts.checklist ?? null);

  if (!checklist || checklist.lane !== 'integrate' || checklist.status === 'awaiting_human') {
    return { exitCode: 0, allow: true, stderr: '', gate };
  }

  const missing = [...(Array.isArray(checklist.missingFacts) ? checklist.missingFacts : [])];
  if (checklist.proofMissing) missing.push('proof.json');
  if (missing.length > 0) {
    return {
      exitCode: 2,
      allow: false,
      code: 'PF_E_INCOMPLETE_INTEGRATE_RUN',
      stderr: `[project-forge] Missing required integrate facts: ${missing.join(', ')}.`,
      missingFacts: missing,
      gate,
    };
  }
  return { exitCode: 0, allow: true, stderr: '', gate };
}

export async function dispatchClaudeHook(eventName, payload = {}, opts = {}) {
  if (eventName === 'PreToolUse' || eventName === 'PreSkillShellCommand') return handlePreToolUse(payload, opts);
  if (eventName === 'PostToolUse') return handlePostToolUse(payload, opts);
  if (eventName === 'Stop') return handleStop(payload, opts);
  return { exitCode: 0, allow: true, stderr: '' };
}

export function renderClaudeHooksConfig({ pfBinPath = 'pf', nodePath = 'node' } = {}) {
  const q = (v) => `"${String(v).replaceAll('"', '\\"')}"`;
  const cmd = (hook) => `${q(nodePath)} ${q(pfBinPath)} hook claude ${hook}`;
  return {
    env: { CLAUDE_CODE_DISABLE_FILE_MENTIONS: '1' },
    hooks: {
      PreToolUse: [
        {
          matcher: 'Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit|Read',
          hooks: [{ type: 'command', command: cmd('PreToolUse'), onFailure: 'block' }],
        },
      ],
      PostToolUse: [
        {
          matcher: 'Read|mcp__.*',
          hooks: [{ type: 'command', command: cmd('PostToolUse') }],
        },
      ],
      Stop: [
        {
          hooks: [{ type: 'command', command: cmd('Stop'), onFailure: 'block' }],
        },
      ],
    },
  };
}
