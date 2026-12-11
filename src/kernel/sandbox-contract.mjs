// Dependency-inversion contract between kernel and upper capability layers.
// Kernel modules may import this file; this file imports only Node built-ins.

import { isPlainObject } from './primitives.mjs';
import { PRODUCER_KINDS } from './facts.mjs';

export const STRIPPED_ENV_KEYS = Object.freeze(['NODE_OPTIONS', 'PYTHONPATH', 'PYTHONSTARTUP', 'LD_PRELOAD', 'DYLD_INSERT_LIBRARIES', 'BASH_ENV', 'ENV', 'GIT_EXTERNAL_DIFF', 'NODE_PENDING_PIPE_INSTANCES']);
const STRIPPED_UPPER = new Set(STRIPPED_ENV_KEYS.map((k) => k.toUpperCase()));
const VALID_EFFECTS = new Set(['read', 'write', 'verify', 'external']);
const VALID_SANDBOX_MODES = new Set(['in-place-draft', 'in-place-audited', 'hermetic-worktree']);

export function buildSanitizedEnv(baseEnv = process.env, extraAllow = {}) {
  const out = {};
  for (const src of [baseEnv, extraAllow]) {
    if (!src || typeof src !== 'object') continue;
    for (const key of Object.keys(src)) {
      if (!STRIPPED_UPPER.has(key.toUpperCase()) && typeof src[key] === 'string') out[key] = src[key];
    }
  }
  return out;
}

function validateCapabilitySpec(capSpec) {
  if (!isPlainObject(capSpec)) { const e = new Error('Capability spec must be a plain object'); e.code = 'PF_E_INVALID_CAPABILITY'; throw e; }
  if (!Object.hasOwn(capSpec, 'id') || typeof capSpec.id !== 'string' || capSpec.id.trim().length === 0) { const e = new Error('Capability spec requires a non-empty string id'); e.code = 'PF_E_INVALID_CAPABILITY'; throw e; }
  const effect = Object.hasOwn(capSpec, 'effect') && capSpec.effect !== undefined ? capSpec.effect : 'verify';
  if (!VALID_EFFECTS.has(effect)) { const e = new Error(`Invalid capability effect: ${String(effect)}`); e.code = 'PF_E_INVALID_CAPABILITY'; throw e; }
  if (capSpec.id.startsWith('exec://') && effect === 'read') { const e = new Error('exec:// capabilities may never declare effect "read"'); e.code = 'PF_E_EXEC_READ_FORBIDDEN'; throw e; }
  if (Object.hasOwn(capSpec, 'execute') && capSpec.execute !== undefined && typeof capSpec.execute !== 'function') { const e = new Error(`Capability ${capSpec.id} execute handler must be a function`); e.code = 'PF_E_INVALID_CAPABILITY'; throw e; }
  const proofKind = capSpec.proofKind !== undefined ? String(capSpec.proofKind) : 'kernel-exec';
  if (!PRODUCER_KINDS.includes(proofKind) || proofKind === 'unverified-claim') { const e = new Error(`Invalid capability proofKind: ${proofKind}`); e.code = 'PF_E_INVALID_CAPABILITY'; throw e; }
  const verdictInputs = Array.isArray(capSpec.verdictInputs) ? Object.freeze(capSpec.verdictInputs.map(String)) : Object.freeze([]);
  return Object.freeze({
    id: capSpec.id, version: typeof capSpec.version === 'string' && capSpec.version.length > 0 ? capSpec.version : '1.0.0', effect, proofKind, verdictInputs,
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

  const registerSandboxProvider = (mode, provider) => {
    if (typeof mode !== 'string' || !VALID_SANDBOX_MODES.has(mode)) { const e = new Error(`Unsupported sandbox isolation mode: ${String(mode)}`); e.code = 'PF_E_INVALID_SANDBOX_MODE'; throw e; }
    if (!isPlainObject(provider)) { const e = new Error(`Sandbox provider for ${mode} must be an object`); e.code = 'PF_E_INVALID_SANDBOX_PROVIDER'; throw e; }
    sandboxProviders.set(mode, provider);
    return provider;
  };
  const registerVerifierProvider = (id, provider) => {
    if (typeof id !== 'string' || id.trim().length === 0 || !isPlainObject(provider)) { const e = new Error('Verifier provider requires a non-empty id and object implementation'); e.code = 'PF_E_INVALID_VERIFIER'; throw e; }
    verifierProviders.set(id, provider);
    return provider;
  };
  const registerCapability = (capSpec) => { const n = validateCapabilitySpec(capSpec); capabilities.set(n.id, n); return n; };
  const registerCapabilityExecutor = (idOrSpec, executeFn, meta = {}) => registerCapability(isPlainObject(idOrSpec) ? idOrSpec : { ...meta, id: idOrSpec, execute: executeFn });
  return Object.freeze({
    registerSandboxProvider, getSandboxProvider: (m) => sandboxProviders.get(m) ?? null, listSandboxModes: () => [...sandboxProviders.keys()],
    registerVerifierProvider, getVerifierProvider: (id) => verifierProviders.get(id) ?? null, listVerifierProviders: () => [...verifierProviders.keys()],
    registerCapability, registerCapabilityExecutor, getCapability: (id) => capabilities.get(id) ?? null, hasCapability: (id) => capabilities.has(id), listCapabilities: () => [...capabilities.values()],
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
