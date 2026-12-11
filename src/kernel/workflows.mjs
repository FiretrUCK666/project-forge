// Single kernel workflow & template loader (factory defaults, user .loop.json templates,
// RFC 7396 overrides/*.patch.json, upstream baseSha256 drift detection, and run overrides).

import fs from 'node:fs';
import path from 'node:path';
import { applyMergePatch } from './graph.mjs';
import { isPlainObj, readJsonSafe, sha256Hex } from './primitives.mjs';

export function defaultSpecForLane(lane) {
  if (lane === 'integrate') {
    return {
      id: 'integrate-feature',
      version: '1.0.0',
      lane: 'integrate',
      nodes: {
        orient_integrate: { capabilityId: 'pf.orient', order: 10, sandboxMode: 'read-only', emits: ['orient.done'] },
        edit_impl: { capabilityId: 'pf.edit', dependsOn: ['orient_integrate'], order: 20, sandboxMode: 'sandbox-write', writableGlobs: ['**/*'], emits: ['impl.completed'] },
        hygiene_and_secret_gate: { capabilityId: 'verify.hygiene', dependsOn: ['edit_impl'], order: 30, sandboxMode: 'read-only', emits: ['hygiene.passed'] },
        verify_code: { capabilityId: 'verify.code', dependsOn: ['hygiene_and_secret_gate'], order: 40, sandboxMode: 'read-only', emits: ['verify.passed'] },
        land_integrate: { capabilityId: 'git.land', dependsOn: ['verify_code'], order: 50, sandboxMode: 'external-oneway', emits: ['land.completed'] },
      },
      invariants: [
        { id: 'inv_hygiene', factType: 'hygiene.passed', capabilityId: 'verify.hygiene', waivable: false },
        { id: 'inv_verify', factType: 'verify.passed', capabilityId: 'verify.code', waivable: false },
      ],
    };
  }
  return {
    id: 'draft-quick',
    version: '1.0.0',
    lane: 'draft',
    nodes: {
      orient_draft: { capabilityId: 'pf.orient', order: 10, sandboxMode: 'read-only', emits: ['orient.done'] },
      edit_draft: { capabilityId: 'pf.edit', dependsOn: ['orient_draft'], order: 20, sandboxMode: 'sandbox-write', writableGlobs: ['**/*'], emits: ['draft.edited'] },
      secret_and_push_guard: { capabilityId: 'verify.secrets', dependsOn: ['edit_draft'], order: 30, sandboxMode: 'read-only', emits: ['secrets.clean'] },
    },
    invariants: [{ id: 'inv_secrets', factType: 'secrets.clean', capabilityId: 'verify.secrets', waivable: false }],
  };
}

export function resolveFactoryWorkflowPath(defaultsDir, workflowId) {
  if (!defaultsDir || !workflowId) return null;
  for (const p of [path.join(defaultsDir, 'workflows', `${workflowId}.json`), path.join(defaultsDir, `${workflowId}.json`)]) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export function workflowExists({ pfHome, defaultsDir, workflowId } = {}) {
  if (!workflowId) return false;
  if (resolveFactoryWorkflowPath(defaultsDir, workflowId)) return true;
  if (!pfHome) return false;
  return [path.join(pfHome, 'workflows', `${workflowId}.loop.json`), path.join(pfHome, 'workflows', `${workflowId}.json`)].some((p) => fs.existsSync(p));
}

export function listWorkflowSpecs({ pfHome, defaultsDir } = {}) {
  const entries = new Map();
  const scanDir = (dir, source) => {
    if (!dir || !fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.json')) continue;
      const full = path.join(dir, name);
      if (!fs.statSync(full).isFile()) continue;
      const spec = readJsonSafe(full);
      if (!spec || !isPlainObj(spec.nodes)) continue;
      const id = String(spec.id || (name.endsWith('.loop.json') ? name.slice(0, -10) : name.slice(0, -5)));
      if (source === 'user' && entries.has(id) && entries.get(id).source === 'factory') continue;
      entries.set(id, {
        id, source, factoryPath: source === 'factory' ? full : null, factorySpec: spec,
        factorySha256: source === 'factory' ? sha256Hex(fs.readFileSync(full, 'utf8')) : null,
      });
    }
  };
  if (defaultsDir) {
    scanDir(defaultsDir, 'factory');
    scanDir(path.join(defaultsDir, 'workflows'), 'factory');
  }
  if (pfHome) scanDir(path.join(pfHome, 'workflows'), 'user');
  return [...entries.values()].map((item) => {
    const patchPath = pfHome ? path.join(pfHome, 'overrides', `${item.id}.patch.json`) : null;
    const metaPath = pfHome ? path.join(pfHome, 'overrides', `${item.id}.meta.json`) : null;
    const patch = readJsonSafe(patchPath, null);
    const meta = readJsonSafe(metaPath, null);
    const merged = patch ? applyMergePatch(item.factorySpec, patch) : item.factorySpec;
    const baseSha256 = meta?.baseSha256 || item.factorySha256;
    return {
      ...item, patchPath, metaPath, patch, merged, baseSha256,
      upstreamChanged: Boolean(item.factorySha256 && patch && baseSha256 && baseSha256 !== item.factorySha256),
    };
  });
}

export function loadWorkflowSpec({ pfHome, defaultsDir, workflowId, lane = 'draft', graphOverrideJson = null } = {}) {
  const wfId = workflowId || (lane === 'integrate' ? 'integrate-feature' : 'draft-quick');
  const factoryPath = resolveFactoryWorkflowPath(defaultsDir, wfId);
  let baseSpec = factoryPath ? readJsonSafe(factoryPath, null) : null;
  if (!baseSpec && pfHome) {
    for (const p of [path.join(pfHome, 'workflows', `${wfId}.loop.json`), path.join(pfHome, 'workflows', `${wfId}.json`)]) {
      baseSpec = readJsonSafe(p, null);
      if (baseSpec) break;
    }
  }
  if (!baseSpec) baseSpec = defaultSpecForLane(lane);
  if (pfHome) {
    const patch = readJsonSafe(path.join(pfHome, 'overrides', `${wfId}.patch.json`), null);
    if (patch) baseSpec = applyMergePatch(baseSpec, patch);
  }
  const applyRunOverride = (runOverride) => {
    if (!isPlainObj(runOverride) || Object.keys(runOverride).length === 0) return baseSpec;
    if (runOverride._replace === true && isPlainObj(runOverride.nodes)) {
      const clean = { ...runOverride };
      delete clean._replace;
      return clean;
    }
    return applyMergePatch(baseSpec, runOverride);
  };
  if (typeof graphOverrideJson === 'string' && graphOverrideJson.trim().length > 0 && graphOverrideJson.trim() !== '{}') {
    try { return applyRunOverride(JSON.parse(graphOverrideJson)); } catch {}
  } else if (isPlainObj(graphOverrideJson) && Object.keys(graphOverrideJson).length > 0) {
    return applyRunOverride(graphOverrideJson);
  }
  return baseSpec;
}
