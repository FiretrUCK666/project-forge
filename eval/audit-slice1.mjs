// Static architecture, dependency boundary, SCC=0, zero-emoji, zero-regex, and LOC budget audit for Slice 1.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walkFiles(dir, extFilter = null) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, extFilter));
    } else if (!extFilter || extFilter(full)) {
      out.push(full);
    }
  }
  return out.sort();
}

function toRel(fullPath) {
  return path.relative(ROOT, fullPath).replaceAll('\\', '/');
}

function extractImports(source) {
  // Parse only top-level/statement ESM import/export ... from '...' and dynamic import('...'),
  // skipping comments and string/template contents accurately.
  const specs = [];
  let i = 0;
  const len = source.length;
  let inLineComment = false;
  let inBlockComment = false;
  let quote = null;

  const isWordChar = (c) =>
    (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c === '_' || c === '$';

  while (i < len) {
    const c = source[i];
    const next = i + 1 < len ? source[i + 1] : '';
    if (inLineComment) {
      if (c === '\n') inLineComment = false;
      i += 1;
      continue;
    }
    if (inBlockComment) {
      if (c === '*' && next === '/') {
        inBlockComment = false;
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }
    if (quote) {
      if (c === '\\') {
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i += 1;
      continue;
    }
    if (c === '/' && next === '/') {
      inLineComment = true;
      i += 2;
      continue;
    }
    if (c === '/' && next === '*') {
      inBlockComment = true;
      i += 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      quote = c;
      i += 1;
      continue;
    }

    const prevOk = i === 0 || !isWordChar(source[i - 1]);
    if (prevOk && source.startsWith('from', i) && !isWordChar(source[i + 4] || '')) {
      let j = i + 4;
      while (j < len && (source[j] === ' ' || source[j] === '\t' || source[j] === '\r' || source[j] === '\n')) j += 1;
      if (source[j] === "'" || source[j] === '"') {
        const q = source[j];
        const end = source.indexOf(q, j + 1);
        if (end !== -1) {
          specs.push(source.slice(j + 1, end));
          i = end + 1;
          continue;
        }
      }
    }
    if (prevOk && source.startsWith('import', i) && !isWordChar(source[i + 6] || '')) {
      let j = i + 6;
      while (j < len && (source[j] === ' ' || source[j] === '\t')) j += 1;
      if (source[j] === '(') {
        j += 1;
        while (j < len && (source[j] === ' ' || source[j] === '\t')) j += 1;
        if (source[j] === "'" || source[j] === '"') {
          const q = source[j];
          const end = source.indexOf(q, j + 1);
          if (end !== -1) {
            specs.push(source.slice(j + 1, end));
            i = end + 1;
            continue;
          }
        }
      } else if (source[j] === "'" || source[j] === '"') {
        const q = source[j];
        const end = source.indexOf(q, j + 1);
        if (end !== -1) {
          specs.push(source.slice(j + 1, end));
          i = end + 1;
          continue;
        }
      }
    }
    i += 1;
  }
  return specs;
}

function findEmojiPositions(text) {
  const hits = [];
  let line = 1;
  for (const ch of text) {
    if (ch === '\n') {
      line += 1;
      continue;
    }
    const cp = ch.codePointAt(0);
    const isEmoji =
      (cp >= 0x1f300 && cp <= 0x1faff) ||
      (cp >= 0x2600 && cp <= 0x27bf) ||
      cp === 0xfe0f ||
      cp === 0x200d;
    if (isEmoji) {
      hits.push({ line, cp: `U+${cp.toString(16).toUpperCase()}` });
    }
  }
  return hits;
}

function hasRegexUsage(source) {
  // Strip single-line comments and string literals safely (state machine, no regex).
  let i = 0;
  const len = source.length;
  let inLineComment = false;
  let inBlockComment = false;
  let quote = null;
  let cleaned = '';

  while (i < len) {
    const c = source[i];
    const next = i + 1 < len ? source[i + 1] : '';
    if (inLineComment) {
      if (c === '\n') {
        inLineComment = false;
        cleaned += '\n';
      }
      i += 1;
      continue;
    }
    if (inBlockComment) {
      if (c === '*' && next === '/') {
        inBlockComment = false;
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }
    if (quote) {
      if (c === '\\') {
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i += 1;
      continue;
    }
    if (c === '/' && next === '/') {
      inLineComment = true;
      i += 2;
      continue;
    }
    if (c === '/' && next === '*') {
      inBlockComment = true;
      i += 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      quote = c;
      cleaned += '""';
      i += 1;
      continue;
    }
    cleaned += c;
    i += 1;
  }

  return cleaned.includes('new RegExp') || cleaned.includes('RegExp(');
}

// Tarjan's SCC algorithm to detect cycles (SCC with size > 1 or self-loop).
function findCyclicSccs(nodes, adj) {
  let index = 0;
  const indices = new Map();
  const lowlink = new Map();
  const stack = [];
  const onStack = new Set();
  const cyclic = [];

  function strongConnect(v) {
    indices.set(v, index);
    lowlink.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);

    for (const w of adj.get(v) || []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v), lowlink.get(w)));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v), indices.get(w)));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const comp = [];
      while (true) {
        const w = stack.pop();
        onStack.delete(w);
        comp.push(w);
        if (w === v) break;
      }
      if (comp.length > 1 || (adj.get(v) || []).includes(v)) {
        cyclic.push(comp);
      }
    }
  }

  for (const v of nodes) {
    if (!indices.has(v)) strongConnect(v);
  }
  return cyclic;
}

const failures = [];

// 1. package.json zero-dependency check.
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const deps = Object.keys(pkg.dependencies || {});
if (deps.length > 0) failures.push(`package.json must have 0 dependencies, found: ${deps.join(', ')}`);

// 2. Collect files and LOC table.
const srcFiles = walkFiles(path.join(ROOT, 'src'));
const binFiles = walkFiles(path.join(ROOT, 'bin'));
const evalFiles = walkFiles(path.join(ROOT, 'eval'));
const mjsFiles = [...binFiles, ...srcFiles].filter((f) => f.endsWith('.mjs'));

const locRows = [];
const layerTotals = { cli: 0, kernel: 0, capabilities: 0, defaults: 0 };

for (const f of [...binFiles, ...srcFiles]) {
  const rel = toRel(f);
  const content = fs.readFileSync(f, 'utf8');
  const lines = content.split('\n').length;
  locRows.push({ rel, lines });
  if (rel.startsWith('bin/') || rel.startsWith('src/cli/')) layerTotals.cli += lines;
  else if (rel.startsWith('src/kernel/')) layerTotals.kernel += lines;
  else if (rel.startsWith('src/capabilities/')) layerTotals.capabilities += lines;
  else if (rel.startsWith('src/defaults/')) layerTotals.defaults += lines;
}

if (layerTotals.cli > 800) failures.push(`CLI LOC ${layerTotals.cli} exceeds 800`);
if (layerTotals.kernel > 5500) failures.push(`Kernel LOC ${layerTotals.kernel} exceeds 5500`);
if (layerTotals.capabilities > 6600) failures.push(`Capabilities LOC ${layerTotals.capabilities} exceeds 6600`);
if (layerTotals.defaults > 1600) failures.push(`Defaults LOC ${layerTotals.defaults} exceeds 1600`);

// 3. Kernel boundary + SCC=0 check.
const forbiddenKernelTargets = ['src/capabilities/', 'src/cli/', 'src/workbench/', 'src/adapters/'];
const adj = new Map();
const nodeSet = new Set(mjsFiles.map(toRel));

for (const f of mjsFiles) {
  const rel = toRel(f);
  const content = fs.readFileSync(f, 'utf8');
  const imports = extractImports(content);
  const edges = [];

  for (const spec of imports) {
    if (spec.startsWith('node:')) continue;
    if (spec.startsWith('.')) {
      const targetRel = toRel(path.resolve(path.dirname(f), spec));
      if (nodeSet.has(targetRel)) edges.push(targetRel);
      if (rel.startsWith('src/kernel/')) {
        for (const bad of forbiddenKernelTargets) {
          if (targetRel.startsWith(bad)) {
            failures.push(`Kernel boundary violation: ${rel} imports ${targetRel}`);
          }
        }
      }
    } else {
      failures.push(`Non-builtin third-party import "${spec}" in ${rel}`);
    }
  }
  adj.set(rel, edges);
}

const sccs = findCyclicSccs([...nodeSet], adj);
if (sccs.length > 0) {
  failures.push(`Cyclic SCCs detected: ${JSON.stringify(sccs)}`);
}

// 4. Zero-emoji check across src/, bin/, eval/.
const emojiHits = [];
for (const f of [...binFiles, ...srcFiles, ...evalFiles]) {
  const rel = toRel(f);
  const hits = findEmojiPositions(fs.readFileSync(f, 'utf8'));
  if (hits.length > 0) emojiHits.push({ rel, hits });
}
if (emojiHits.length > 0) {
  failures.push(`Emoji found in: ${JSON.stringify(emojiHits)}`);
}

// 5. Zero-RegExp check in src/kernel/ and src/capabilities/verify-gates/.
for (const f of mjsFiles) {
  const rel = toRel(f);
  if (rel.startsWith('src/kernel/') || rel.startsWith('src/capabilities/verify-gates/')) {
    if (hasRegexUsage(fs.readFileSync(f, 'utf8'))) {
      failures.push(`RegExp usage detected in ${rel}`);
    }
  }
}

console.log('=== Slice 1 Static Architecture Audit ===');
console.log(`package.json dependencies: ${deps.length}`);
console.log(`Kernel boundary violations: ${failures.filter((x) => x.startsWith('Kernel')).length}`);
console.log(`Cyclic SCC count: ${sccs.length}`);
console.log(`Emoji count (bin/src/eval): ${emojiHits.length}`);
console.log('');
console.log('File LOC Table:');
for (const row of locRows) {
  console.log(`  ${row.rel.padEnd(54)} ${String(row.lines).padStart(5)}`);
}
console.log('');
console.log(`Layer totals: cli=${layerTotals.cli}/800, kernel=${layerTotals.kernel}/5500, capabilities=${layerTotals.capabilities}/6600, defaults=${layerTotals.defaults}/1600`);
console.log(`Total src+bin LOC: ${locRows.reduce((acc, r) => acc + r.lines, 0)}`);

if (failures.length > 0) {
  console.error('\nAUDIT FAILED:');
  for (const f of failures) console.error('  -', f);
  process.exit(1);
}
console.log('\nAUDIT PASSED: 0 violations');
