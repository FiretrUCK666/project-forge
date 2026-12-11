// Single kernel workflow & template loader (factory defaults, user .loop.json templates,
// RFC 7396 overrides/*.patch.json, upstream baseSha256 drift detection, and run overrides).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyMergePatch } from './graph.mjs';
import { isPlainObj, readJsonSafe, sha256Hex } from './primitives.mjs';

const DEFAULT_DEFAULTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'defaults');

export function resolveFactoryWorkflowPath(defaultsDir, workflowId) {
  const effDir = defaultsDir || DEFAULT_DEFAULTS_DIR;
  if (!effDir || !workflowId) return null;
  for (const p of [path.join(effDir, 'workflows', `${workflowId}.json`), path.join(effDir, `${workflowId}.json`)]) {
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
  const effDir = defaultsDir || DEFAULT_DEFAULTS_DIR;
  if (effDir) {
    scanDir(effDir, 'factory');
    scanDir(path.join(effDir, 'workflows'), 'factory');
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
  if (!baseSpec) baseSpec = readJsonSafe(resolveFactoryWorkflowPath(DEFAULT_DEFAULTS_DIR, lane === 'integrate' ? 'integrate-feature' : 'draft-quick'), null);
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
