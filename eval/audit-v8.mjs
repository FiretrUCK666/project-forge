// Unified v8 Static Architecture Audit:
// Checks 0 npm deps, 0 kernel boundary violations, 0 cyclic SCCs across all src/**/*.mjs,
// 0 emoji (bin/src/eval), 0 RegExp constructors/literals in src/, and exact LOC breakdown
// against per-layer budgets and the <= 17,000L total core cap.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const LAYER_CAPS = Object.freeze({
  cli: 800,
  kernel: 5500,
  capabilities: 6500,
  workbench: 4500,
  guardAndDefaults: 1000,
  total: 17000,
});

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return', 'throw', 'case', 'delete', 'void', 'typeof',
  'in', 'instanceof', 'of', 'new', 'yield', 'await', 'else', 'do',
]);

const REGEX_PRECEDING_PUNCT = new Set([
  '(', '[', '{', ',', ';', ':', '?', '=', '!', '&', '|', '^', '~', '+', '-', '*', '%', '<', '>',
]);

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

function isWordStart(c) {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c === '$';
}

function isWordChar(c) {
  return isWordStart(c) || (c >= '0' && c <= '9');
}

function isDigit(c) {
  return c >= '0' && c <= '9';
}

function isWs(c) {
  return c === ' ' || c === '\t' || c === '\r' || c === '\n';
}

function extractImports(source) {
  const specs = [];
  let i = 0;
  const len = source.length;
  let inLineComment = false;
  let inBlockComment = false;
  let quote = null;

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
      while (j < len && isWs(source[j])) j += 1;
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

function findRegexUsages(source) {
  // Zero-regex JS lexer detecting both RegExp constructors and /pattern/flags literals.
  const hits = [];
  const len = source.length;
  let i = 0;
  let line = 1;
  let prevKind = 'start'; // 'start' | 'punct' | 'keyword' | 'value'
  let prevText = '';
  const templateBraceStack = [];

  const canStartRegex = () => {
    if (prevKind === 'start') return true;
    if (prevKind === 'keyword') return REGEX_PRECEDING_KEYWORDS.has(prevText);
    if (prevKind === 'punct') return REGEX_PRECEDING_PUNCT.has(prevText) || prevText === '=>';
    return false;
  };

  while (i < len) {
    const c = source[i];
    const next = i + 1 < len ? source[i + 1] : '';

    if (c === '\n') {
      line += 1;
      i += 1;
      continue;
    }
    if (isWs(c)) {
      i += 1;
      continue;
    }

    // Line comment.
    if (c === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') i += 1;
      continue;
    }

    // Block comment.
    if (c === '/' && next === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line += 1;
        i += 1;
      }
      i += 2;
      continue;
    }

    // Single/double quoted strings.
    if (c === "'" || c === '"') {
      const q = c;
      i += 1;
      while (i < len) {
        if (source[i] === '\\') {
          if (source[i + 1] === '\n') line += 1;
          i += 2;
          continue;
        }
        if (source[i] === '\n') line += 1;
        if (source[i] === q) {
          i += 1;
          break;
        }
        i += 1;
      }
      prevKind = 'value';
      prevText = 'string';
      continue;
    }

    // Template literal start or continuation after closing '}' of ${...}.
    const scanTemplateTail = () => {
      while (i < len) {
        if (source[i] === '\\') {
          if (source[i + 1] === '\n') line += 1;
          i += 2;
          continue;
        }
        if (source[i] === '\n') {
          line += 1;
          i += 1;
          continue;
        }
        if (source[i] === '`') {
          i += 1;
          prevKind = 'value';
          prevText = 'template';
          return;
        }
        if (source[i] === '$' && source[i + 1] === '{') {
          i += 2;
          templateBraceStack.push(0);
          prevKind = 'punct';
          prevText = '{';
          return;
        }
        i += 1;
      }
    };

    if (c === '`') {
      i += 1;
      scanTemplateTail();
      continue;
    }

    if (c === '{' && templateBraceStack.length > 0) {
      templateBraceStack[templateBraceStack.length - 1] += 1;
      prevKind = 'punct';
      prevText = '{';
      i += 1;
      continue;
    }

    if (c === '}' && templateBraceStack.length > 0) {
      const top = templateBraceStack[templateBraceStack.length - 1];
      if (top === 0) {
        templateBraceStack.pop();
        i += 1;
        scanTemplateTail();
        continue;
      }
      templateBraceStack[templateBraceStack.length - 1] = top - 1;
      prevKind = 'value';
      prevText = '}';
      i += 1;
      continue;
    }

    // Potential regex literal vs division operator.
    if (c === '/') {
      if (canStartRegex()) {
        const startLine = line;
        let j = i + 1;
        let inClass = false;
        let closed = false;
        while (j < len && source[j] !== '\n' && source[j] !== '\r') {
          if (source[j] === '\\') {
            j += 2;
            continue;
          }
          if (source[j] === '[') {
            inClass = true;
            j += 1;
            continue;
          }
          if (source[j] === ']' && inClass) {
            inClass = false;
            j += 1;
            continue;
          }
          if (source[j] === '/' && !inClass) {
            closed = true;
            j += 1;
            break;
          }
          j += 1;
        }
        if (closed) {
          while (j < len && isWordStart(source[j])) j += 1;
          hits.push({ kind: 'regex_literal', line: startLine, snippet: source.slice(i, Math.min(j, i + 40)) });
          i = j;
          prevKind = 'value';
          prevText = 'regex';
          continue;
        }
      }
      prevKind = 'punct';
      prevText = '/';
      i += 1;
      continue;
    }

    // Numbers.
    if (isDigit(c)) {
      while (i < len && (isWordChar(source[i]) || source[i] === '.')) i += 1;
      prevKind = 'value';
      prevText = 'number';
      continue;
    }

    // Identifiers and keywords.
    if (isWordStart(c)) {
      const start = i;
      while (i < len && isWordChar(source[i])) i += 1;
      const word = source.slice(start, i);
      if (word === 'RegExp') {
        let j = i;
        while (j < len && isWs(source[j])) j += 1;
        if (source[j] === '(' || prevText === 'new') {
          hits.push({ kind: 'regexp_constructor', line, snippet: `${prevText === 'new' ? 'new ' : ''}RegExp` });
        }
      }
      if (REGEX_PRECEDING_KEYWORDS.has(word)) {
        prevKind = 'keyword';
        prevText = word;
      } else {
        prevKind = 'value';
        prevText = word;
      }
      continue;
    }

    // Multi-char operators.
    if (c === '=' && next === '>') {
      prevKind = 'punct';
      prevText = '=>';
      i += 2;
      continue;
    }
    if ((c === '+' && next === '+') || (c === '-' && next === '-')) {
      prevKind = 'value';
      prevText = c + next;
      i += 2;
      continue;
    }
    if (c === ')' || c === ']' || c === '}') {
      prevKind = 'value';
      prevText = c;
      i += 1;
      continue;
    }

    prevKind = 'punct';
    prevText = c;
    i += 1;
  }

  return hits;
}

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

// 2. Collect files and LOC breakdown.
const binFiles = walkFiles(path.join(ROOT, 'bin'));
const srcFiles = walkFiles(path.join(ROOT, 'src'));
const evalFiles = walkFiles(path.join(ROOT, 'eval'));
const coreMjsFiles = [...binFiles, ...srcFiles].filter((f) => f.endsWith('.mjs'));
const srcJsFiles = srcFiles.filter((f) => f.endsWith('.mjs') || f.endsWith('.js'));

const locRows = [];
const layers = {
  cli: 0,
  kernel: 0,
  capabilities: 0,
  workbench: 0,
  guard: 0,
  defaults: 0,
};

for (const f of [...binFiles, ...srcFiles]) {
  const rel = toRel(f);
  const lines = fs.readFileSync(f, 'utf8').split('\n').length;
  locRows.push({ rel, lines });
  if (rel.startsWith('bin/') || rel.startsWith('src/cli/')) layers.cli += lines;
  else if (rel.startsWith('src/kernel/')) layers.kernel += lines;
  else if (rel.startsWith('src/capabilities/')) layers.capabilities += lines;
  else if (rel.startsWith('src/workbench/')) layers.workbench += lines;
  else if (rel.startsWith('src/guard/')) layers.guard += lines;
  else if (rel.startsWith('src/defaults/')) layers.defaults += lines;
}

const guardAndDefaults = layers.guard + layers.defaults;
const totalCoreLoc = locRows.reduce((acc, r) => acc + r.lines, 0);

if (layers.cli > LAYER_CAPS.cli) failures.push(`CLI LOC ${layers.cli} exceeds ${LAYER_CAPS.cli}`);
if (layers.kernel > LAYER_CAPS.kernel) failures.push(`Kernel LOC ${layers.kernel} exceeds ${LAYER_CAPS.kernel}`);
if (layers.capabilities > LAYER_CAPS.capabilities) failures.push(`Capabilities LOC ${layers.capabilities} exceeds ${LAYER_CAPS.capabilities}`);
if (layers.workbench > LAYER_CAPS.workbench) failures.push(`Workbench LOC ${layers.workbench} exceeds ${LAYER_CAPS.workbench}`);
if (guardAndDefaults > LAYER_CAPS.guardAndDefaults) {
  failures.push(`Guard+Defaults LOC ${guardAndDefaults} exceeds ${LAYER_CAPS.guardAndDefaults}`);
}
if (totalCoreLoc > LAYER_CAPS.total) failures.push(`Total core LOC ${totalCoreLoc} exceeds ${LAYER_CAPS.total}`);

// 3. Kernel boundary, zero third-party imports, and SCC=0 across all bin/+src/ mjs files.
const forbiddenKernelTargets = ['src/capabilities/', 'src/cli/', 'src/workbench/', 'src/guard/'];
const adj = new Map();
const nodeSet = new Set(coreMjsFiles.map(toRel));
let kernelBoundaryViolations = 0;

for (const f of coreMjsFiles) {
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
            kernelBoundaryViolations += 1;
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

// 4. Zero-emoji check across bin/, src/, eval/.
const emojiHits = [];
for (const f of [...binFiles, ...srcFiles, ...evalFiles]) {
  const rel = toRel(f);
  const hits = findEmojiPositions(fs.readFileSync(f, 'utf8'));
  if (hits.length > 0) emojiHits.push({ rel, hits });
}
if (emojiHits.length > 0) {
  failures.push(`Emoji found in: ${JSON.stringify(emojiHits)}`);
}

// 5. Zero RegExp constructors or literals across ALL src/**/*.{mjs,js} (including workbench UI).
const regexHits = [];
for (const f of srcJsFiles) {
  const rel = toRel(f);
  const hits = findRegexUsages(fs.readFileSync(f, 'utf8'));
  if (hits.length > 0) {
    regexHits.push({ rel, hits });
    failures.push(`RegExp usage detected in ${rel}: ${JSON.stringify(hits)}`);
  }
}

console.log('=== Unified v8 Static Architecture Audit ===');
console.log(`package.json dependencies: ${deps.length}`);
console.log(`Kernel boundary violations: ${kernelBoundaryViolations}`);
console.log(`Cyclic SCC count (bin+src): ${sccs.length}`);
console.log(`Emoji count (bin/src/eval): ${emojiHits.length}`);
console.log(`RegExp constructors/literals (src/**/*.{mjs,js}): ${regexHits.length}`);
console.log('');
console.log('File LOC Breakdown:');
for (const row of locRows) {
  console.log(`  ${row.rel.padEnd(54)} ${String(row.lines).padStart(5)}`);
}
console.log('');
console.log('Layer LOC Summary:');
console.log(`  cli (bin + src/cli):                ${String(layers.cli).padStart(5)} / ${LAYER_CAPS.cli}`);
console.log(`  kernel (src/kernel):                ${String(layers.kernel).padStart(5)} / ${LAYER_CAPS.kernel}`);
console.log(`  capabilities (src/capabilities):    ${String(layers.capabilities).padStart(5)} / ${LAYER_CAPS.capabilities}`);
console.log(`  workbench (src/workbench):          ${String(layers.workbench).padStart(5)} / ${LAYER_CAPS.workbench}`);
console.log(`  guard + defaults:                   ${String(guardAndDefaults).padStart(5)} / ${LAYER_CAPS.guardAndDefaults} (guard=${layers.guard}, defaults=${layers.defaults})`);
console.log(`  TOTAL CORE (bin + src):             ${String(totalCoreLoc).padStart(5)} / ${LAYER_CAPS.total}`);

if (failures.length > 0) {
  console.error('\nAUDIT FAILED:');
  for (const f of failures) console.error('  -', f);
  process.exit(1);
}
console.log('\nAUDIT PASSED: 0 violations');
