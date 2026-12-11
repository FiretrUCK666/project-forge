// RFC 7396 JSON Merge Patch with prototype pollution guard and zero-regex predicate AST evaluator.

import path from 'node:path';
import { isPlainObject, makeError, toPosix } from './primitives.mjs';
import { canonicalJson } from './store.mjs';

export const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function assertSafeKeys(obj) {
  if (!isPlainObject(obj)) return;
  const names = Object.getOwnPropertyNames(obj);
  for (let i = 0; i < names.length; i += 1) {
    if (FORBIDDEN_KEYS.has(names[i])) {
      throw makeError('PF_E_PROTO_POLLUTION', `Forbidden key "${names[i]}" in JSON patch`);
    }
  }
}

export function cloneSafe(value) {
  if (Array.isArray(value)) return value.map((item) => cloneSafe(item));
  if (isPlainObject(value)) {
    assertSafeKeys(value);
    const out = {};
    for (const k of Object.keys(value)) {
      if (Object.hasOwn(value, k)) out[k] = cloneSafe(value[k]);
    }
    return out;
  }
  return value;
}

export function applyMergePatch(target, patch) {
  if (!isPlainObject(patch)) return cloneSafe(patch);
  assertSafeKeys(patch);
  const out = isPlainObject(target) ? cloneSafe(target) : {};
  for (const key of Object.keys(patch)) {
    if (!Object.hasOwn(patch, key)) continue;
    if (patch[key] === null) delete out[key];
    else out[key] = applyMergePatch(Object.hasOwn(out, key) ? out[key] : undefined, patch[key]);
  }
  return out;
}

export function makeMergePatch(base, edited) {
  if (!isPlainObject(base) || !isPlainObject(edited)) return cloneSafe(edited);
  assertSafeKeys(base);
  assertSafeKeys(edited);
  const patch = {};
  for (const key of Object.keys(base)) {
    if (Object.hasOwn(base, key) && !Object.hasOwn(edited, key)) patch[key] = null;
  }
  for (const key of Object.keys(edited)) {
    if (!Object.hasOwn(edited, key)) continue;
    if (!Object.hasOwn(base, key)) patch[key] = cloneSafe(edited[key]);
    else if (canonicalJson(base[key]) !== canonicalJson(edited[key])) {
      patch[key] = makeMergePatch(base[key], edited[key]);
    }
  }
  return patch;
}

function resolveField(ctx, fieldPath) {
  if (typeof fieldPath !== 'string' || fieldPath.length === 0) return undefined;
  const parts = fieldPath.split('.');
  const root = isPlainObject(ctx?.fields) ? ctx.fields : ctx;
  let cur = root;
  for (let i = 0; i < parts.length; i += 1) {
    const seg = parts[i];
    if (FORBIDDEN_KEYS.has(seg)) return undefined;
    if (!cur || typeof cur !== 'object' || !Object.hasOwn(cur, seg)) return undefined;
    cur = cur[seg];
  }
  return cur;
}

export function evaluatePredicate(pred, ctx = {}) {
  if (pred === undefined || pred === null) return true;
  if (!isPlainObject(pred) || typeof pred.op !== 'string') {
    throw makeError('PF_E_INVALID_PREDICATE', 'Predicate must be an object with string op');
  }
  const op = pred.op;
  if (op === 'all') {
    if (!Array.isArray(pred.args)) throw makeError('PF_E_INVALID_PREDICATE', 'all requires args array');
    return pred.args.every((item) => evaluatePredicate(item, ctx));
  }
  if (op === 'any') {
    if (!Array.isArray(pred.args)) throw makeError('PF_E_INVALID_PREDICATE', 'any requires args array');
    return pred.args.some((item) => evaluatePredicate(item, ctx));
  }
  if (op === 'not') return !evaluatePredicate(pred.arg, ctx);
  if (op === 'eq') return resolveField(ctx, pred.field) === pred.value;
  if (op === 'ne') return resolveField(ctx, pred.field) !== pred.value;
  if (op === 'gt') return resolveField(ctx, pred.field) > pred.value;
  if (op === 'gte') return resolveField(ctx, pred.field) >= pred.value;
  if (op === 'lt') return resolveField(ctx, pred.field) < pred.value;
  if (op === 'lte') return resolveField(ctx, pred.field) <= pred.value;
  if (op === 'in') {
    if (!Array.isArray(pred.values)) throw makeError('PF_E_INVALID_PREDICATE', 'in requires values array');
    return pred.values.includes(resolveField(ctx, pred.field));
  }
  if (op === 'exists') return resolveField(ctx, pred.field) !== undefined;
  if (op === 'hasFact') {
    const facts = Array.isArray(ctx?.facts) ? ctx.facts : [];
    const expectedVerdict = pred.verdict ?? 'verified';
    return facts.some((f) => f && f.type === pred.factType && f.verdict === expectedVerdict);
  }
  if (op === 'pathMatches') {
    if (typeof pred.glob !== 'string' || pred.glob.length === 0) {
      throw makeError('PF_E_INVALID_PREDICATE', 'pathMatches requires non-empty glob');
    }
    const paths = Array.isArray(ctx?.paths)
      ? ctx.paths
      : Array.isArray(ctx?.changedPaths)
        ? ctx.changedPaths
        : [];
    return paths.some((p) => path.posix.matchesGlob(toPosix(p), toPosix(pred.glob)));
  }
  throw makeError('PF_E_INVALID_PREDICATE', `Unsupported predicate op: ${op}`);
}
