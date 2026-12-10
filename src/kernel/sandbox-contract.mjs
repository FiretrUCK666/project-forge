// Dependency-inversion contract between kernel and upper capability layers.
// Kernel modules may import this file; this file imports only Node built-ins.

export const STRIPPED_ENV_KEYS = Object.freeze([
  'NODE_OPTIONS',
  'PYTHONPATH',
  'PYTHONSTARTUP',
  'LD_PRELOAD',
  'DYLD_INSERT_LIBRARIES',
  'BASH_ENV',
  'ENV',
  'GIT_EXTERNAL_DIFF',
  'NODE_PENDING_PIPE_INSTANCES',
]);

const STRIPPED_UPPER = new Set(STRIPPED_ENV_KEYS.map((k) => k.toUpperCase()));
const VALID_EFFECTS = new Set(['read', 'write', 'verify', 'external']);
const VALID_SANDBOX_MODES = new Set(['in-place-draft', 'in-place-audited', 'hermetic-worktree']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function buildSanitizedEnv(baseEnv = process.env, extraAllow = {}) {
  const out = {};
  if (baseEnv && typeof baseEnv === 'object') {
    for (const key of Object.keys(baseEnv)) {
      if (STRIPPED_UPPER.has(key.toUpperCase())) continue;
      const val = baseEnv[key];
      if (typeof val === 'string') {
        out[key] = val;
      }
    }
  }
  if (isPlainObject(extraAllow)) {
    for (const key of Object.keys(extraAllow)) {
      if (STRIPPED_UPPER.has(key.toUpperCase())) continue;
      const val = extraAllow[key];
      if (typeof val === 'string') {
        out[key] = val;
      }
    }
  }
  return out;
}

function validateCapabilitySpec(capSpec) {
  if (!isPlainObject(capSpec)) {
    const err = new Error('Capability spec must be a plain object');
    err.code = 'PF_E_INVALID_CAPABILITY';
    throw err;
  }
  if (!Object.hasOwn(capSpec, 'id') || typeof capSpec.id !== 'string' || capSpec.id.trim().length === 0) {
    const err = new Error('Capability spec requires a non-empty string id');
    err.code = 'PF_E_INVALID_CAPABILITY';
    throw err;
  }
  const effect = Object.hasOwn(capSpec, 'effect') && capSpec.effect !== undefined ? capSpec.effect : 'verify';
  if (!VALID_EFFECTS.has(effect)) {
    const err = new Error(`Invalid capability effect: ${String(effect)}`);
    err.code = 'PF_E_INVALID_CAPABILITY';
    throw err;
  }
  if (capSpec.id.startsWith('exec://') && effect === 'read') {
    const err = new Error('exec:// capabilities may never declare effect "read"');
    err.code = 'PF_E_EXEC_READ_FORBIDDEN';
    throw err;
  }
  if (Object.hasOwn(capSpec, 'execute') && capSpec.execute !== undefined && typeof capSpec.execute !== 'function') {
    const err = new Error(`Capability ${capSpec.id} execute handler must be a function`);
    err.code = 'PF_E_INVALID_CAPABILITY';
    throw err;
  }
  return Object.freeze({
    id: capSpec.id,
    version: typeof capSpec.version === 'string' && capSpec.version.length > 0 ? capSpec.version : '1.0.0',
    effect,
    verifierDigest: typeof capSpec.verifierDigest === 'string' ? capSpec.verifierDigest : null,
    emits: Array.isArray(capSpec.emits) ? Object.freeze([...capSpec.emits]) : Object.freeze([]),
    requires: Array.isArray(capSpec.requires) ? Object.freeze([...capSpec.requires]) : Object.freeze([]),
    execute: typeof capSpec.execute === 'function' ? capSpec.execute : null,
    metadata: isPlainObject(capSpec.metadata) ? Object.freeze({ ...capSpec.metadata }) : Object.freeze({}),
  });
}

export function createCapabilityRegistry() {
  const sandboxProviders = new Map();
  const verifierProviders = new Map();
  const capabilities = new Map();

  function registerSandboxProvider(mode, provider) {
    if (typeof mode !== 'string' || !VALID_SANDBOX_MODES.has(mode)) {
      const err = new Error(`Unsupported sandbox isolation mode: ${String(mode)}`);
      err.code = 'PF_E_INVALID_SANDBOX_MODE';
      throw err;
    }
    if (!isPlainObject(provider)) {
      const err = new Error(`Sandbox provider for ${mode} must be an object`);
      err.code = 'PF_E_INVALID_SANDBOX_PROVIDER';
      throw err;
    }
    sandboxProviders.set(mode, provider);
    return provider;
  }

  function getSandboxProvider(mode) {
    return sandboxProviders.get(mode) ?? null;
  }

  function listSandboxModes() {
    return [...sandboxProviders.keys()];
  }

  function registerVerifierProvider(id, provider) {
    if (typeof id !== 'string' || id.trim().length === 0 || !isPlainObject(provider)) {
      const err = new Error('Verifier provider requires a non-empty id and object implementation');
      err.code = 'PF_E_INVALID_VERIFIER';
      throw err;
    }
    verifierProviders.set(id, provider);
    return provider;
  }

  function getVerifierProvider(id) {
    return verifierProviders.get(id) ?? null;
  }

  function listVerifierProviders() {
    return [...verifierProviders.keys()];
  }

  function registerCapability(capSpec) {
    const normalized = validateCapabilitySpec(capSpec);
    capabilities.set(normalized.id, normalized);
    return normalized;
  }

  function registerCapabilityExecutor(idOrSpec, executeFn, meta = {}) {
    if (isPlainObject(idOrSpec)) {
      return registerCapability(idOrSpec);
    }
    return registerCapability({
      ...meta,
      id: idOrSpec,
      execute: executeFn,
    });
  }

  function getCapability(id) {
    return capabilities.get(id) ?? null;
  }

  function hasCapability(id) {
    return capabilities.has(id);
  }

  function listCapabilities() {
    return [...capabilities.values()];
  }

  return Object.freeze({
    registerSandboxProvider,
    getSandboxProvider,
    listSandboxModes,
    registerVerifierProvider,
    getVerifierProvider,
    listVerifierProviders,
    registerCapability,
    registerCapabilityExecutor,
    getCapability,
    hasCapability,
    listCapabilities,
  });
}

const defaultRegistry = createCapabilityRegistry();

export function getDefaultRegistry() {
  return defaultRegistry;
}

export function registerSandboxProvider(mode, provider) {
  return defaultRegistry.registerSandboxProvider(mode, provider);
}

export function registerVerifierProvider(id, provider) {
  return defaultRegistry.registerVerifierProvider(id, provider);
}

export function registerCapability(capSpec) {
  return defaultRegistry.registerCapability(capSpec);
}

export function registerCapabilityExecutor(idOrSpec, executeFn, meta = {}) {
  return defaultRegistry.registerCapabilityExecutor(idOrSpec, executeFn, meta);
}
