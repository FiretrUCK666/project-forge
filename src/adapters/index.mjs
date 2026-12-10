import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderClaudeHooksConfig } from './claude-hooks.mjs';
import { renderCodexConfig } from './codex-wrapper.mjs';
import { renderOpenCodePluginSource } from './opencode-plugin.mjs';
import { writeJsonAtomic } from '../kernel/store.mjs';

export {
  fastWorkspaceGate,
  isBypassGitCommand,
  mapObservedTool,
  matchesWritableGlobs,
  normalizeHostToolName,
  tokenizeCommandLine,
} from './shared-gate.mjs';

export {
  createOpenCodePlugin,
  createRamJwtSigner,
  renderOpenCodePluginSource,
} from './opencode-plugin.mjs';

export {
  dispatchClaudeHook,
  handlePostToolUse,
  handlePreToolUse,
  handleStop,
  renderClaudeHooksConfig,
} from './claude-hooks.mjs';

export {
  buildCodexExecSpec,
  CODEX_FORBIDDEN_PATTERNS,
  PF_STATIC_MCP_TOOLS,
  PHASE_SANDBOX_MODE,
  renderCodexConfig,
  renderCodexToml,
  resolveCodexSandboxMode,
} from './codex-wrapper.mjs';

function readJsonObj(filePath) {
  if (!fs.existsSync(filePath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function isPfClaudeHookGroup(group) {
  return Array.isArray(group?.hooks) && group.hooks.some((h) => typeof h?.command === 'string' && h.command.includes('hook claude '));
}

export function resolveHostAdapterPath(host, configRoot = null) {
  const base = configRoot ? path.resolve(configRoot) : os.homedir();
  if (host === 'opencode') return path.join(base, '.config', 'opencode', 'plugins', 'project-forge.mjs');
  if (host === 'claude') return path.join(base, '.claude', 'settings.json');
  if (host === 'codex') return path.join(base, '.codex', 'project-forge.json');
  return null;
}

export function writeHostAdapterConfig(host, adapterPath, { binPath = 'pf', pfHome = null, nodePath = process.execPath } = {}) {
  if (!adapterPath) return false;
  if (host === 'opencode') {
    fs.mkdirSync(path.dirname(adapterPath), { recursive: true });
    fs.writeFileSync(adapterPath, renderOpenCodePluginSource({ pfBinPath: binPath, pfHome }), 'utf8');
    return true;
  }
  if (host === 'claude') {
    const rendered = renderClaudeHooksConfig({ pfBinPath: binPath, nodePath });
    const current = readJsonObj(adapterPath);
    const next = { ...current, env: { ...(current.env || {}), ...rendered.env }, hooks: { ...(current.hooks || {}) } };
    for (const ev of Object.keys(rendered.hooks)) {
      const prevList = Array.isArray(next.hooks[ev]) ? next.hooks[ev].filter((g) => !isPfClaudeHookGroup(g)) : [];
      next.hooks[ev] = [...prevList, ...rendered.hooks[ev]];
    }
    writeJsonAtomic(adapterPath, next);
    return true;
  }
  if (host === 'codex') {
    writeJsonAtomic(adapterPath, renderCodexConfig({ pfBinPath: binPath, nodePath, pfHome }));
    return true;
  }
  return false;
}

export function removeHostAdapterConfig(host, adapterPath) {
  if (!adapterPath || !fs.existsSync(adapterPath)) return false;
  if (host === 'opencode' || host === 'codex') {
    fs.rmSync(adapterPath, { force: true });
    return true;
  }
  if (host === 'claude') {
    const current = readJsonObj(adapterPath);
    const next = { ...current };
    let changed = false;
    if (next.env && typeof next.env === 'object' && Object.hasOwn(next.env, 'CLAUDE_CODE_DISABLE_FILE_MENTIONS')) {
      const env = { ...next.env };
      delete env.CLAUDE_CODE_DISABLE_FILE_MENTIONS;
      if (Object.keys(env).length === 0) delete next.env;
      else next.env = env;
      changed = true;
    }
    if (next.hooks && typeof next.hooks === 'object') {
      const hooks = { ...next.hooks };
      for (const ev of Object.keys(hooks)) {
        if (!Array.isArray(hooks[ev])) continue;
        const filtered = hooks[ev].filter((g) => !isPfClaudeHookGroup(g));
        if (filtered.length !== hooks[ev].length) changed = true;
        if (filtered.length === 0) delete hooks[ev];
        else hooks[ev] = filtered;
      }
      if (Object.keys(hooks).length === 0) delete next.hooks;
      else next.hooks = hooks;
    }
    if (changed) {
      if (Object.keys(next).length === 0) fs.rmSync(adapterPath, { force: true });
      else writeJsonAtomic(adapterPath, next);
    }
    return changed;
  }
  return false;
}
