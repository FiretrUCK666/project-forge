// Unified v8 Static Architecture Audit:
// Checks 0 npm deps, 0 kernel boundary violations, 0 cyclic SCCs across all src/**/*.mjs,
// 0 emoji (bin/src/eval), 0 RegExp constructors/literals in src/, and exact LOC breakdown
// against per-layer budgets and the <= 17,000L total core cap.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const MAX_FILE_LOC = 650;
const LAYER_CAPS = Object.freeze({
  cli: 800,
  kernel: 5500,
  capabilities: 6500,
  workbench: 4500,
  guardAndDefaults: 1000,
  total: 17000,
});

const PRIMITIVE_GUARD_NAMES = Object.freeze([
  'isPlainObj',
  'isPlainObject',
  'toPosix',
  'makeErr',
  'makeError',
  'sha256Hex',
  'compareLex',
  'isLowerHex64',
  'assertSafeSlotCmd',
  'FORBIDDEN_KEYS',
  'isPathInside',
  'delayMs',
  'parseJson',
  'readJsonSafe',
  'isSafeId',
]);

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

function stripCommentsAndOptionallyStrings(source, stripStrings) {
  let out = '';
  let i = 0;
  const len = source.length;
  while (i < len) {
    const c = source[i];
    const next = i + 1 < len ? source[i + 1] : '';
    if (c === '/' && next === '/') {
      out += '  ';
      i += 2;
      while (i < len && source[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }
    if (c === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i + 1 < len) {
        out += '  ';
        i += 2;
      }
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const q = c;
      out += q;
      i += 1;
      while (i < len) {
        const ch = source[i];
        if (ch === '\\' && i + 1 < len) {
          out += stripStrings ? (source[i + 1] === '\n' ? ' \n' : '  ') : ch + source[i + 1];
          i += 2;
          continue;
        }
        if (ch === q) {
          out += q;
          i += 1;
          break;
        }
        out += stripStrings ? (ch === '\n' ? '\n' : ' ') : ch;
        i += 1;
      }
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

function extractSqlTableNames(storeSource) {
  const marker = 'CREATE TABLE IF NOT EXISTS ';
  const tables = [];
  let idx = 0;
  while ((idx = storeSource.indexOf(marker, idx)) !== -1) {
    let j = idx + marker.length;
    while (j < storeSource.length && isWs(storeSource[j])) j += 1;
    const start = j;
    while (j < storeSource.length && isWordChar(storeSource[j])) j += 1;
    const name = storeSource.slice(start, j);
    if (name) tables.push(name);
    idx = j;
  }
  return tables;
}

function hasIdentifierToken(src, tok) {
  let pos = 0;
  while ((pos = src.indexOf(tok, pos)) !== -1) {
    const prev = pos > 0 ? src[pos - 1] : '';
    const next = pos + tok.length < src.length ? src[pos + tok.length] : '';
    if (!isWordChar(prev) && !isWordChar(next)) return true;
    pos += tok.length;
  }
  return false;
}

function extractDeclaredTableCounts(tddText) {
  const lower = tddText.toLowerCase();
  const counts = [];
  for (const suffix of [' tables', ' table', '-table', '张表', ' 张表', '张数据表', '张核心表']) {
    let idx = 0;
    while ((idx = lower.indexOf(suffix, idx)) !== -1) {
      const afterIdx = idx + suffix.length;
      const nextCh = lower[afterIdx] || '';
      if (!isWordChar(nextCh)) {
        let j = idx - 1;
        while (j >= 0 && lower[j] === ' ') j -= 1;
        const endNum = j + 1;
        while (j >= 0 && isDigit(lower[j])) j -= 1;
        const numStr = lower.slice(j + 1, endNum);
        if (numStr.length > 0 && (j < 0 || !isWordChar(lower[j]))) {
          counts.push(Number(numStr));
        }
      }
      idx = afterIdx;
    }
  }
  return counts;
}

function extractCallSliceBalanced(src, openParenIdx) {
  let depth = 0, quote = '', escape = false;
  for (let i = openParenIdx; i < src.length; i += 1) {
    const ch = src[i];
    if (quote) {
      if (escape) { escape = false; continue; }
      if (ch === '\\') { escape = true; continue; }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return src.slice(openParenIdx, i + 1);
    }
  }
  return src.slice(openParenIdx, Math.min(src.length, openParenIdx + 480));
}

function extractSqlCheckEnums(sql) {
  const out = new Map();
  let tblIdx = 0;
  const marker = 'CREATE TABLE IF NOT EXISTS ';
  while ((tblIdx = sql.indexOf(marker, tblIdx)) !== -1) {
    const nameStart = tblIdx + marker.length;
    let nameEnd = nameStart;
    while (nameEnd < sql.length && (isWordChar(sql[nameEnd]) || sql[nameEnd] === '_')) nameEnd += 1;
    const tbl = sql.slice(nameStart, nameEnd);
    const nextTbl = sql.indexOf(marker, nameEnd);
    const body = sql.slice(nameEnd, nextTbl === -1 ? sql.length : nextTbl);
    for (const line of body.split('\n')) {
      const t = line.trim();
      if (!t.includes(' IN (')) continue;
      let colEnd = 0;
      while (colEnd < t.length && (isWordChar(t[colEnd]) || t[colEnd] === '_')) colEnd += 1;
      const col = t.slice(0, colEnd);
      if (!col || col === 'CHECK') continue;
      const inPos = t.indexOf(' IN (', colEnd);
      if (inPos === -1) continue;
      const listSlice = extractCallSliceBalanced(t, inPos + 4);
      const vals = [];
      for (let i = 0; i < listSlice.length; i += 1) {
        if (listSlice[i] === "'") {
          const endQ = listSlice.indexOf("'", i + 1);
          if (endQ !== -1) { vals.push(listSlice.slice(i + 1, endQ)); i = endQ; }
        }
      }
      if (vals.length > 0) out.set(`${tbl}.${col}`, vals);
    }
    tblIdx = nameEnd;
  }
  return out;
}

function extractRoutedCommands(source, varName) {
  const cleaned = stripCommentsAndOptionallyStrings(source, false);
  const out = [];
  const prefix = `${varName} === `;
  let idx = 0;
  while ((idx = cleaned.indexOf(prefix, idx)) !== -1) {
    const prevCh = idx > 0 ? cleaned[idx - 1] : '';
    if (isWordChar(prevCh)) {
      idx += prefix.length;
      continue;
    }
    let j = idx + prefix.length;
    while (j < cleaned.length && (cleaned[j] === ' ' || cleaned[j] === '\t')) j += 1;
    const q = cleaned[j];
    if (q === "'" || q === '"') {
      const end = cleaned.indexOf(q, j + 1);
      if (end !== -1) {
        const val = cleaned.slice(j + 1, end).trim();
        if (val && !val.startsWith('-') && val !== 'help') out.push(val);
        idx = end + 1;
        continue;
      }
    }
    idx += prefix.length;
  }
  return out;
}

function containsCliCommand(text, cmd) {
  const needle = `pf ${cmd}`;
  let idx = 0;
  while ((idx = text.indexOf(needle, idx)) !== -1) {
    const prev = idx > 0 ? text[idx - 1] : '';
    const next = text[idx + needle.length] || '';
    const prevOk = !prev || (!isWordChar(prev) && prev !== '-');
    const nextOk = !next || (!isWordChar(next) && next !== '-');
    if (prevOk && nextOk) return true;
    idx += needle.length;
  }
  return false;
}

function isCliTokenChar(c) {
  return (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c === '-';
}

function findPhantomPfSubcommands(text, validSet) {
  const bad = [];
  const lower = text.toLowerCase();
  for (const phantom of ['pf pack install', 'pf pack ']) {
    if (lower.includes(phantom)) bad.push(phantom.trim());
  }
  let idx = 0;
  while ((idx = text.indexOf('`pf ', idx)) !== -1) {
    const close = text.indexOf('`', idx + 4);
    if (close === -1) break;
    const snippet = text.slice(idx + 4, close).trim();
    let j = 0;
    while (j < snippet.length && isCliTokenChar(snippet[j])) j += 1;
    const sub = snippet.slice(0, j);
    if (sub && !validSet.has(sub) && sub !== 'help') {
      bad.push(`\`pf ${sub}\``);
    }
    idx = close + 1;
  }
  const lines = text.split('\n');
  let inShFence = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith('```')) {
      const lang = line.slice(3).trim().toLowerCase();
      inShFence = !inShFence && (lang === 'sh' || lang === 'bash' || lang === 'shell');
      continue;
    }
    if (inShFence && line.startsWith('pf ')) {
      const rest = line.slice(3).trim();
      let j = 0;
      while (j < rest.length && isCliTokenChar(rest[j])) j += 1;
      const sub = rest.slice(0, j);
      if (sub && !validSet.has(sub) && sub !== 'help') {
        bad.push(`sh:pf ${sub}`);
      }
    }
  }
  return [...new Set(bad)];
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
let maxFileRow = { rel: 'none', lines: 0 };
for (const row of locRows) {
  if (row.lines > maxFileRow.lines) maxFileRow = row;
  if (row.lines > MAX_FILE_LOC) {
    failures.push(`Single file LOC ${row.lines} exceeds ${MAX_FILE_LOC}: ${row.rel}`);
  }
}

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

// 6. Gate B: Single-source primitives.mjs guard (no duplicate helper definitions in src/).
const primitiveDupHits = [];
for (const f of srcJsFiles) {
  const rel = toRel(f);
  if (rel === 'src/kernel/primitives.mjs') continue;
  const strippedLines = stripCommentsAndOptionallyStrings(fs.readFileSync(f, 'utf8'), true).split('\n');
  for (let idx = 0; idx < strippedLines.length; idx += 1) {
    const line = strippedLines[idx];
    for (const name of PRIMITIVE_GUARD_NAMES) {
      if (
        line.includes(`function ${name}(`) ||
        line.includes(`function ${name} (`) ||
        line.includes(`const ${name} =`) ||
        line.includes(`let ${name} =`) ||
        line.includes(`var ${name} =`)
      ) {
        primitiveDupHits.push({ rel, line: idx + 1, name });
        failures.push(`Duplicate primitive definition "${name}" in ${rel}:${idx + 1} (must live only in src/kernel/primitives.mjs)`);
      }
    }
  }
}

// 7. Gate C: pf_propose action.enum vs PROPOSAL_ACTIONS parity.
const { STATIC_TOOLS } = await import(pathToFileURL(path.join(ROOT, 'src', 'kernel', 'mcp-server.mjs')).href);
const { PROPOSAL_ACTIONS } = await import(pathToFileURL(path.join(ROOT, 'src', 'kernel', 'rules.mjs')).href);
const proposeTool = Array.isArray(STATIC_TOOLS) ? STATIC_TOOLS.find((t) => t && t.name === 'pf_propose') : null;
const proposeEnum = Array.isArray(proposeTool?.inputSchema?.properties?.action?.enum)
  ? proposeTool.inputSchema.properties.action.enum
  : [];
const expectedProposalActions = Array.isArray(PROPOSAL_ACTIONS) ? [...PROPOSAL_ACTIONS] : [];
const proposeEnumSet = new Set(proposeEnum);
const expectedProposalSet = new Set(expectedProposalActions);
const missingProposalActions = expectedProposalActions.filter((a) => !proposeEnumSet.has(a));
const extraProposalActions = proposeEnum.filter((a) => !expectedProposalSet.has(a));
const proposeParityOk = Boolean(proposeTool) && expectedProposalActions.length > 0 && missingProposalActions.length === 0 && extraProposalActions.length === 0;
if (!proposeParityOk) {
  failures.push(`pf_propose action.enum vs PROPOSAL_ACTIONS mismatch (missing=${JSON.stringify(missingProposalActions)}, extra=${JSON.stringify(extraProposalActions)})`);
}

// 8. Gate D: SQLite table count & inventory parity (store.mjs vs docs/TDD.md).
const storeSource = fs.readFileSync(path.join(ROOT, 'src', 'kernel', 'store.mjs'), 'utf8');
const tddText = fs.readFileSync(path.join(ROOT, 'docs', 'TDD.md'), 'utf8');
const storeTables = extractSqlTableNames(storeSource);
const tddDeclaredCounts = extractDeclaredTableCounts(tddText);
const missingTddTables = storeTables.filter((t) => !tddText.includes(t));
const tddCountParityOk =
  storeTables.length > 0 &&
  missingTddTables.length === 0 &&
  tddDeclaredCounts.every((n) => n === storeTables.length);
if (!tddCountParityOk) {
  failures.push(
    `SQLite table parity failed (store.mjs=${storeTables.length}, docs/TDD.md counts=${JSON.stringify(tddDeclaredCounts)}, missingTables=${JSON.stringify(missingTddTables)})`
  );
}

// 9. Gate E: CLI subcommand parity (router vs --help, README.md, README.en.md, and zero phantom commands).
const binSource = fs.readFileSync(path.join(ROOT, 'bin', 'pf.mjs'), 'utf8');
const cliSource = fs.readFileSync(path.join(ROOT, 'src', 'cli', 'commands.mjs'), 'utf8');
const routedCommands = [...new Set([...extractRoutedCommands(cliSource, 'cmd'), ...extractRoutedCommands(binSource, 'sub')])].sort();
const routedSet = new Set(routedCommands);
const helpStdout = execFileSync(process.execPath, [path.join(ROOT, 'bin', 'pf.mjs'), '--help'], { encoding: 'utf8', timeout: 10_000 });
const helpCmdLine = helpStdout.split('\n').find((l) => l.trim().startsWith('Commands:')) || '';
const helpCommands = helpCmdLine
  .slice(helpCmdLine.indexOf(':') + 1)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
  .sort();
const helpSet = new Set(helpCommands);
const missingInHelp = routedCommands.filter((c) => !helpSet.has(c));
const extraInHelp = helpCommands.filter((c) => !routedSet.has(c));
if (missingInHelp.length > 0 || extraInHelp.length > 0) {
  failures.push(`CLI --help parity failed (missing=${JSON.stringify(missingInHelp)}, extra=${JSON.stringify(extraInHelp)})`);
}
const readmeZh = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const readmeEn = fs.readFileSync(path.join(ROOT, 'README.en.md'), 'utf8');
const missingInReadmeZh = routedCommands.filter((c) => !containsCliCommand(readmeZh, c));
const missingInReadmeEn = routedCommands.filter((c) => !containsCliCommand(readmeEn, c));
if (missingInReadmeZh.length > 0) failures.push(`README.md missing CLI commands: ${missingInReadmeZh.join(', ')}`);
if (missingInReadmeEn.length > 0) failures.push(`README.en.md missing CLI commands: ${missingInReadmeEn.join(', ')}`);
const docParityTargets = [
  'README.md',
  'README.en.md',
  'AGENTS.md',
  'docs/TDD.md',
  'docs/prd/261211-v8-deterministic-kernel-prd.md',
];
const phantomDocCmds = [];
for (const docRel of docParityTargets) {
  const docTxt = fs.readFileSync(path.join(ROOT, docRel), 'utf8');
  const found = findPhantomPfSubcommands(docTxt, routedSet);
  if (found.length > 0) {
    phantomDocCmds.push({ docRel, found });
    failures.push(`Phantom CLI command(s) in ${docRel}: ${found.join(', ')}`);
  }
}

// 10. Gate F: Executable capability exposure parity (22 capabilities + Workbench UI wiring).
const { createCapabilityRegistry } = await import(pathToFileURL(path.join(ROOT, 'src', 'kernel', 'sandbox-contract.mjs')).href);
const { registerGitSandboxCapabilities } = await import(pathToFileURL(path.join(ROOT, 'src', 'capabilities', 'git-sandbox', 'index.mjs')).href);
const { registerVerifyGatesCapabilities } = await import(pathToFileURL(path.join(ROOT, 'src', 'capabilities', 'verify-gates', 'index.mjs')).href);
const { registerForgeCoreCapabilities } = await import(pathToFileURL(path.join(ROOT, 'src', 'capabilities', 'forge-core', 'index.mjs')).href);
const { CAPABILITY_GROUPS, listExecutableCapabilities } = await import(pathToFileURL(path.join(ROOT, 'src', 'workbench', 'projections.mjs')).href);

const testRegistry = createCapabilityRegistry();
const testGitProvider = registerGitSandboxCapabilities(testRegistry);
registerVerifyGatesCapabilities(testRegistry, testGitProvider);
registerForgeCoreCapabilities(testRegistry);

const registeredExecutableIds = testRegistry
  .listCapabilities()
  .filter((c) => typeof c?.execute === 'function')
  .map((c) => c.id)
  .sort();
const exposedCapabilities = listExecutableCapabilities(testRegistry);
const exposedCapIds = exposedCapabilities.map((c) => c.id).sort();
const regExecSet = new Set(registeredExecutableIds);
const exposedCapSet = new Set(exposedCapIds);
const missingExposedCaps = registeredExecutableIds.filter((id) => !exposedCapSet.has(id));
const extraExposedCaps = exposedCapIds.filter((id) => !regExecSet.has(id));
const unregisteredExposedCaps = exposedCapabilities.filter((c) => !c.registered).map((c) => c.id);
const capParityOk =
  registeredExecutableIds.length > 0 &&
  exposedCapabilities.length === registeredExecutableIds.length &&
  missingExposedCaps.length === 0 &&
  extraExposedCaps.length === 0 &&
  unregisteredExposedCaps.length === 0;
if (!capParityOk) {
  failures.push(
    `Capability exposure parity failed (registered=${registeredExecutableIds.length}, exposed=${exposedCapabilities.length}, missing=${JSON.stringify(missingExposedCaps)}, extra=${JSON.stringify(extraExposedCaps)}, unregistered=${JSON.stringify(unregisteredExposedCaps)})`
  );
}
const wbServerSource = fs.readFileSync(path.join(ROOT, 'src', 'workbench', 'server.mjs'), 'utf8');
const wbProjectionsSource = fs.readFileSync(path.join(ROOT, 'src', 'workbench', 'projections.mjs'), 'utf8');
const wbAppSource = fs.readFileSync(path.join(ROOT, 'src', 'workbench', 'ui', 'app.js'), 'utf8');
const wbRunSource = fs.readFileSync(path.join(ROOT, 'src', 'workbench', 'ui', 'views', 'view-run.js'), 'utf8');
const wbRulesSource = fs.readFileSync(path.join(ROOT, 'src', 'workbench', 'ui', 'views', 'view-rules.js'), 'utf8');
const wbFlowsSource = fs.readFileSync(path.join(ROOT, 'src', 'workbench', 'ui', 'views', 'view-flows.js'), 'utf8');
const wbWorkspaceSource = fs.readFileSync(path.join(ROOT, 'src', 'workbench', 'ui', 'views', 'view-workspace.js'), 'utf8');
const wbI18nSource = fs.readFileSync(path.join(ROOT, 'src', 'workbench', 'ui', 'core', 'i18n.js'), 'utf8');
if (!wbServerSource.includes("'/api/manifest'") || !wbServerSource.includes('buildWorkbenchManifest(')) {
  failures.push('Workbench server.mjs missing dynamic /api/manifest endpoint backed by buildWorkbenchManifest');
}
if (!wbAppSource.includes("'/api/manifest'") || !wbAppSource.includes('state.capabilities') || !wbAppSource.includes('state.capabilityGroups')) {
  failures.push('Workbench UI app.js must dynamically fetch /api/manifest into state.capabilities and state.capabilityGroups');
}
if (!wbFlowsSource.includes('state.capabilities') || !wbFlowsSource.includes('state.capabilityGroups')) {
  failures.push('Workbench UI view-flows.js must render dynamic state.capabilities and state.capabilityGroups');
}
for (const grp of CAPABILITY_GROUPS) {
  if (!wbProjectionsSource.includes(`'${grp.id}'`)) {
    failures.push(`Workbench projections.mjs missing capability group "${grp.id}"`);
  }
  if (!exposedCapabilities.some((c) => c.group === grp.id)) {
    failures.push(`Capability group "${grp.id}" exposes 0 capabilities`);
  }
}
if (wbFlowsSource.includes('绑定能力 (22)')) {
  failures.push('Workbench UI view-flows.js must not hardcode capability count "(22)"');
}
for (const cap of exposedCapabilities) {
  if (!wbI18nSource.includes(`'${cap.id}'`)) {
    failures.push(`Workbench UI i18n.js ITEM_CATALOG missing capability "${cap.id}"`);
  }
}

// 11. Gate G: Kernel NODE_SCHEMA_FIELDS <-> Workbench Flows/i18n parity (whole-identifier match, zero substring bypass).
const { NODE_SCHEMA_FIELDS } = await import(pathToFileURL(path.join(ROOT, 'src', 'kernel', 'graph.mjs')).href);
const missingNodeInApp = NODE_SCHEMA_FIELDS.filter((f) => !hasIdentifierToken(wbAppSource, f));
const missingNodeInFlows = NODE_SCHEMA_FIELDS.filter((f) => !hasIdentifierToken(wbFlowsSource, f));
const missingNodeInI18n = NODE_SCHEMA_FIELDS.filter((f) => !wbI18nSource.includes(`'field:${f}'`));
const nodeParityOk = missingNodeInApp.length === 0 && missingNodeInFlows.length === 0 && missingNodeInI18n.length === 0;
if (!nodeParityOk) {
  failures.push(`Kernel NODE_SCHEMA_FIELDS <-> Workbench parity failed (missingApp=${JSON.stringify(missingNodeInApp)}, missingFlows=${JSON.stringify(missingNodeInFlows)}, missingI18n=${JSON.stringify(missingNodeInI18n)})`);
}

// 12. Gate H: Kernel rules/assets/proposals enums <-> Workbench UI parity.
const { ASSET_KINDS, PROPOSAL_KINDS, RULE_KINDS, RULE_OUTCOMES, RULE_PHASES, RULE_SCOPES } = await import(pathToFileURL(path.join(ROOT, 'src', 'kernel', 'rules.mjs')).href);
const { RULE_KINDS: wbRuleKinds } = await import(pathToFileURL(path.join(ROOT, 'src', 'workbench', 'ui', 'core', 'i18n.js')).href);
const wbDrawerSource = fs.readFileSync(path.join(ROOT, 'src', 'workbench', 'ui', 'components', 'drawer.js'), 'utf8');
const wbRuleKindSet = new Set(wbRuleKinds.map((r) => r.id));
const kernelRuleKindSet = new Set(RULE_KINDS);
const missingRuleKinds = RULE_KINDS.filter((k) => !wbRuleKindSet.has(k));
const extraRuleKinds = [...wbRuleKindSet].filter((k) => !kernelRuleKindSet.has(k));
const missingOutcomes = RULE_OUTCOMES.filter((o) => !wbRulesSource.includes(`'${o}'`));
const missingPhases = RULE_PHASES.filter((p) => !wbI18nSource.includes(`'phase:${p}'`));
const missingRulesScopes = RULE_SCOPES.filter((s) => !wbRulesSource.includes(`'${s}'`));
const missingDrawerScopes = RULE_SCOPES.filter((s) => !wbDrawerSource.includes(`'${s}'`));
const missingAssetKinds = ASSET_KINDS.filter((a) => !wbWorkspaceSource.includes(`'${a}'`));
const missingProposalKinds = PROPOSAL_KINDS.filter((p) => !wbDrawerSource.includes(`'${p}'`) && !wbI18nSource.includes(`${p}:`));
const enumParityOk =
  missingRuleKinds.length === 0 &&
  extraRuleKinds.length === 0 &&
  missingOutcomes.length === 0 &&
  missingPhases.length === 0 &&
  missingRulesScopes.length === 0 &&
  missingDrawerScopes.length === 0 &&
  missingAssetKinds.length === 0 &&
  missingProposalKinds.length === 0 &&
  wbRunSource.includes('renderRunView');
if (!enumParityOk) {
  failures.push(
    `Kernel enum <-> Workbench UI parity failed (ruleKindsMissing=${JSON.stringify(missingRuleKinds)}, ruleKindsExtra=${JSON.stringify(extraRuleKinds)}, outcomes=${JSON.stringify(missingOutcomes)}, phases=${JSON.stringify(missingPhases)}, rulesScopes=${JSON.stringify(missingRulesScopes)}, drawerScopes=${JSON.stringify(missingDrawerScopes)}, assetKinds=${JSON.stringify(missingAssetKinds)}, proposalKinds=${JSON.stringify(missingProposalKinds)})`
  );
}

// 13. Gate I & M: Producer trust enforcement, balanced minKind check, capability neutrality, docs zero-emoji & version parity.
const factsSource = fs.readFileSync(path.join(ROOT, 'src', 'kernel', 'facts.mjs'), 'utf8');
const hasProducerKindsDecl = factsSource.includes('PRODUCER_KINDS = Object.freeze');
if (!hasProducerKindsDecl) failures.push('Gate I: src/kernel/facts.mjs must declare PRODUCER_KINDS = Object.freeze');
const missingMinKindCalls = [];
for (const f of srcJsFiles) {
  const rel = toRel(f);
  const src = fs.readFileSync(f, 'utf8');
  let pos = 0;
  while ((pos = src.indexOf('isFactSatisfyingInvariant(', pos)) !== -1) {
    const before = src.slice(Math.max(0, pos - 16), pos);
    if (!before.includes('function ')) {
      const openIdx = src.indexOf('(', pos);
      const callArgs = openIdx !== -1 ? extractCallSliceBalanced(src, openIdx) : '';
      const preDecl = src.slice(Math.max(0, pos - 240), pos);
      if (!callArgs.includes('minKind') && !callArgs.includes('allowedKinds') && !preDecl.includes('minKind') && !preDecl.includes('allowedKinds')) {
        missingMinKindCalls.push(`${rel}@${pos}`);
      }
    }
    pos += 26;
  }
}
if (missingMinKindCalls.length > 0) failures.push(`Gate I: isFactSatisfyingInvariant call(s) without minKind/allowedKinds: ${missingMinKindCalls.join(', ')}`);
const forbiddenKernelTokens = ['PostToolUse', 'PreToolUse', 'windsurf', 'antigravity', 'copilot', "'Read'", "'Grep'", "'Glob'", "'Edit'", "'Write'"];
const kernelLeakHits = [];
for (const f of srcJsFiles.filter((p) => { const r = toRel(p); return r.startsWith('src/kernel/') || r.startsWith('src/capabilities/'); })) {
  const rel = toRel(f);
  const src = fs.readFileSync(f, 'utf8');
  const lower = src.toLowerCase();
  for (const tok of forbiddenKernelTokens) {
    const matched = tok.startsWith("'") ? src.includes(tok) : lower.includes(tok.toLowerCase());
    if (matched) kernelLeakHits.push(`${rel}:${tok}`);
  }
}
if (kernelLeakHits.length > 0) failures.push(`Gate I/M: host-specific token leak(s): ${kernelLeakHits.join(', ')}`);
const gateIOk = hasProducerKindsDecl && missingMinKindCalls.length === 0 && kernelLeakHits.length === 0;

// 14. Gate J: SQLite CHECK constraints vs Kernel enum constants.
const { VALID_ISOLATION_MODES, VALID_LANES, VALID_SCOPE_MODES, VALID_VERDICTS } = await import(pathToFileURL(path.join(ROOT, 'src', 'kernel', 'facts.mjs')).href);
const sqlCheckMap = extractSqlCheckEnums(storeSource);
const expectedSqlChecks = [
  ['rules.scope', RULE_SCOPES],
  ['rules.kind', RULE_KINDS],
  ['rules.outcome', RULE_OUTCOMES],
  ['rules.phase', RULE_PHASES],
  ['explicit_assets.kind', ASSET_KINDS],
  ['explicit_assets.scope', RULE_SCOPES],
  ['draft_proposals.kind', PROPOSAL_KINDS],
  ['draft_proposals.scope', RULE_SCOPES],
  ['facts.verdict', VALID_VERDICTS],
  ['facts.lane', VALID_LANES],
  ['facts.scope_mode', VALID_SCOPE_MODES],
  ['runs.lane', VALID_LANES],
  ['runs.isolation_mode', VALID_ISOLATION_MODES],
];
const sqlEnumDiffs = [];
for (const [colKey, expectedVals] of expectedSqlChecks) {
  const actual = new Set(sqlCheckMap.get(colKey) || []);
  const exp = new Set(expectedVals);
  const miss = [...exp].filter((v) => !actual.has(v));
  const extra = [...actual].filter((v) => !exp.has(v));
  if (miss.length > 0 || extra.length > 0) sqlEnumDiffs.push(`${colKey}(miss=${JSON.stringify(miss)},extra=${JSON.stringify(extra)})`);
}
if (sqlEnumDiffs.length > 0) failures.push(`Gate J: SQLite CHECK vs Kernel enum mismatch: ${sqlEnumDiffs.join('; ')}`);

// 15. Gate K: Factory defaults DAG, executable capabilities, minKind & schema integrity.
const { validateAndSortGraph } = await import(pathToFileURL(path.join(ROOT, 'src', 'kernel', 'graph.mjs')).href);
const defaultsDir = path.join(ROOT, 'src', 'defaults');
const defaultFiles = fs.readdirSync(defaultsDir).filter((f) => f.endsWith('.json'));
const nodeFieldSet = new Set(NODE_SCHEMA_FIELDS);
const gateKErrs = [];
for (const df of defaultFiles) {
  const spec = JSON.parse(fs.readFileSync(path.join(defaultsDir, df), 'utf8'));
  try { validateAndSortGraph(spec); } catch (err) { gateKErrs.push(`${df}: ${err.message}`); continue; }
  for (const [nid, node] of Object.entries(spec.nodes || {})) {
    const cap = testRegistry.getCapability(node.capabilityId);
    if (!cap || typeof cap.execute !== 'function') gateKErrs.push(`${df}.${nid}: non-executable capability ${node.capabilityId}`);
    for (const k of Object.keys(node)) if (!nodeFieldSet.has(k)) gateKErrs.push(`${df}.${nid}: unknown node field ${k}`);
    for (const rf of node.requiredFacts || []) if (!rf?.minKind) gateKErrs.push(`${df}.${nid}: requiredFacts missing minKind`);
  }
}
if (defaultFiles.length === 0 || gateKErrs.length > 0) failures.push(`Gate K: Factory defaults integrity failed: ${gateKErrs.join('; ') || 'no defaults'}`);

// 16. Gate L: Bidirectional MCP schema, manifest & i18n parity.
const { SERVER_INSTRUCTIONS } = await import(pathToFileURL(path.join(ROOT, 'src', 'kernel', 'mcp-server.mjs')).href);
const { buildWorkbenchManifest } = await import(pathToFileURL(path.join(ROOT, 'src', 'workbench', 'projections.mjs')).href);
const { ENFORCEMENT_GRADES, ITEM_CATALOG } = await import(pathToFileURL(path.join(ROOT, 'src', 'workbench', 'ui', 'core', 'i18n.js')).href);
const manifest = buildWorkbenchManifest(testRegistry);
const gateLErrs = [];
if (STATIC_TOOLS.length !== 5) gateLErrs.push(`STATIC_TOOLS.length=${STATIC_TOOLS.length} != 5`);
if (SERVER_INSTRUCTIONS.length >= 1500) gateLErrs.push(`SERVER_INSTRUCTIONS.length=${SERVER_INSTRUCTIONS.length} >= 1500`);
const catalogCaps = Object.keys(ITEM_CATALOG).filter((k) => k.startsWith('pf.'));
const capSet = new Set(exposedCapabilities.map((c) => c.id));
const catCapSet = new Set(catalogCaps);
const missCatCap = [...capSet].filter((c) => !catCapSet.has(c));
const extraCatCap = [...catCapSet].filter((c) => !capSet.has(c));
if (missCatCap.length || extraCatCap.length) gateLErrs.push(`caps i18n mismatch miss=${JSON.stringify(missCatCap)} extra=${JSON.stringify(extraCatCap)}`);
const catFields = Object.keys(ITEM_CATALOG).filter((k) => k.startsWith('field:')).map((k) => k.slice(6));
const missCatField = NODE_SCHEMA_FIELDS.filter((f) => !catFields.includes(f));
const extraCatField = catFields.filter((f) => !nodeFieldSet.has(f));
if (missCatField.length || extraCatField.length) gateLErrs.push(`nodeFields i18n mismatch miss=${JSON.stringify(missCatField)} extra=${JSON.stringify(extraCatField)}`);
const enfDiff = manifest.enforcementGrades.filter((g) => !Object.hasOwn(ENFORCEMENT_GRADES, g)).concat(Object.keys(ENFORCEMENT_GRADES).filter((g) => !manifest.enforcementGrades.includes(g)));
if (enfDiff.length) gateLErrs.push(`enforcementGrades mismatch=${JSON.stringify(enfDiff)}`);
if (gateLErrs.length > 0) failures.push(`Gate L: Bidirectional MCP/manifest parity failed: ${gateLErrs.join('; ')}`);

// 17. Gate M additions: Docs zero-emoji & package version parity.
const docEmojiHits = [];
for (const docRel of ['docs/TDD.md', 'AGENTS.md', 'README.md', 'README.en.md']) {
  const docAbs = path.join(ROOT, docRel);
  if (!fs.existsSync(docAbs)) continue;
  for (const h of findEmojiPositions(fs.readFileSync(docAbs, 'utf8'))) {
    docEmojiHits.push(`${docRel}:${h.line}(${h.cp})`);
  }
}
if (docEmojiHits.length > 0) failures.push(`Gate M: Emoji detected in docs: ${docEmojiHits.join(', ')}`);
const cliSrc = fs.readFileSync(path.join(ROOT, 'src', 'cli', 'commands.mjs'), 'utf8');
const mcpSrc = fs.readFileSync(path.join(ROOT, 'src', 'kernel', 'mcp-server.mjs'), 'utf8');
if (!cliSrc.includes(pkg.version) || !mcpSrc.includes(pkg.version)) {
  failures.push(`Gate M: Version parity failed (pkg=${pkg.version} missing in CLI or MCP)`);
}

console.log('=== Unified v8 Static Architecture Audit ===');
console.log(`package.json dependencies: ${deps.length}`);
console.log(`Kernel boundary violations: ${kernelBoundaryViolations}`);
console.log(`Cyclic SCC count (bin+src): ${sccs.length}`);
console.log(`Emoji count (bin/src/eval): ${emojiHits.length} (docs=${docEmojiHits.length})`);
console.log(`RegExp constructors/literals (src/**/*.{mjs,js}): ${regexHits.length}`);
console.log(`Max single file LOC: ${maxFileRow.lines} / ${MAX_FILE_LOC} (${maxFileRow.rel})`);
console.log(`Duplicate primitive defs outside primitives.mjs: ${primitiveDupHits.length}`);
console.log(`pf_propose / PROPOSAL_ACTIONS parity: ${proposeParityOk ? `${expectedProposalActions.length}/${proposeEnum.length} matched` : 'MISMATCH'}`);
console.log(`SQLite tables (store.mjs vs docs/TDD.md): ${storeTables.length} / ${tddDeclaredCounts.length ? tddDeclaredCounts.join(',') : 'present'} (${missingTddTables.length} undocumented)`);
console.log(`CLI commands parity (router vs --help/README*): ${routedCommands.length} routed, ${phantomDocCmds.length} phantom doc refs`);
console.log(`Executable capability parity: ${exposedCapabilities.length} / ${registeredExecutableIds.length} (groups=${CAPABILITY_GROUPS.map((g) => g.id).join(',')})`);
console.log(`Node schema parity (Gate G): ${NODE_SCHEMA_FIELDS.length}/${NODE_SCHEMA_FIELDS.length} (${nodeParityOk ? 'matched' : 'MISMATCH'})`);
console.log(`Kernel enum parity (Gate H): rules=${RULE_KINDS.length}/${wbRuleKinds.length}, assets=${ASSET_KINDS.length}, proposals=${PROPOSAL_KINDS.length} (${enumParityOk ? 'matched' : 'MISMATCH'})`);
console.log(`Producer trust & neutrality (Gate I/M): minKindMissing=${missingMinKindCalls.length}, leaks=${kernelLeakHits.length} (${gateIOk ? 'matched' : 'MISMATCH'})`);
console.log(`SQLite CHECK & Defaults (Gates J/K): sqlDiffs=${sqlEnumDiffs.length}, defaults=${defaultFiles.length} (${sqlEnumDiffs.length === 0 && gateKErrs.length === 0 ? 'matched' : 'MISMATCH'})`);
console.log(`MCP & Manifest parity (Gate L): tools=${STATIC_TOOLS.length}, instrLen=${SERVER_INSTRUCTIONS.length}, errs=${gateLErrs.length}`);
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
