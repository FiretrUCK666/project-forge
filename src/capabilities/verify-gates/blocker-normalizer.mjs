import crypto from 'node:crypto';
import os from 'node:os';

function isDigit(code) {
  return code >= 48 && code <= 57;
}

function isHex(code) {
  return (code >= 48 && code <= 57)
    || (code >= 65 && code <= 70)
    || (code >= 97 && code <= 102);
}

function isIdentChar(code) {
  return (code >= 48 && code <= 57)
    || (code >= 65 && code <= 90)
    || (code >= 97 && code <= 122)
    || code === 95;
}

function isDigitsRange(str, start, count) {
  if (start < 0 || start + count > str.length) return false;
  for (let i = 0; i < count; i += 1) {
    if (!isDigit(str.charCodeAt(start + i))) return false;
  }
  return true;
}

function isHexRange(str, start, count) {
  if (start < 0 || start + count > str.length) return false;
  for (let i = 0; i < count; i += 1) {
    if (!isHex(str.charCodeAt(start + i))) return false;
  }
  return true;
}

// 1. ANSI escape sequences (CSI and OSC)
export function stripAnsi(text) {
  let out = '';
  let i = 0;
  const len = text.length;
  while (i < len) {
    if (text.charCodeAt(i) === 0x1b && i + 1 < len) {
      const next = text.charCodeAt(i + 1);
      if (next === 0x5b) {
        // CSI: ESC [ ... final byte 0x40..0x7E
        let j = i + 2;
        while (j < len) {
          const c = text.charCodeAt(j);
          j += 1;
          if (c >= 0x40 && c <= 0x7e) break;
        }
        i = j;
        continue;
      }
      if (next === 0x5d) {
        // OSC: ESC ] ... BEL or ESC \
        let j = i + 2;
        while (j < len) {
          const c = text.charCodeAt(j);
          if (c === 0x07) {
            j += 1;
            break;
          }
          if (c === 0x1b && j + 1 < len && text.charCodeAt(j + 1) === 0x5c) {
            j += 2;
            break;
          }
          j += 1;
        }
        i = j;
        continue;
      }
    }
    out += text[i];
    i += 1;
  }
  return out;
}

// 2. ISO-8601 timestamps (YYYY-MM-DD[T ]HH:MM:SS[.sss][Z|+/-HH:MM])
export function normalizeIsoTimestamps(text) {
  let out = '';
  let i = 0;
  const len = text.length;
  while (i < len) {
    if (
      i + 19 <= len
      && isDigitsRange(text, i, 4)
      && text[i + 4] === '-'
      && isDigitsRange(text, i + 5, 2)
      && text[i + 7] === '-'
      && isDigitsRange(text, i + 8, 2)
      && (text[i + 10] === 'T' || text[i + 10] === ' ')
      && isDigitsRange(text, i + 11, 2)
      && text[i + 13] === ':'
      && isDigitsRange(text, i + 14, 2)
      && text[i + 16] === ':'
      && isDigitsRange(text, i + 17, 2)
    ) {
      let j = i + 19;
      if (j < len && text[j] === '.') {
        let k = j + 1;
        while (k < len && isDigit(text.charCodeAt(k))) k += 1;
        if (k > j + 1) j = k;
      }
      if (j < len && (text[j] === 'Z' || text[j] === 'z')) {
        j += 1;
      } else if (
        j + 6 <= len
        && (text[j] === '+' || text[j] === '-')
        && isDigitsRange(text, j + 1, 2)
        && text[j + 3] === ':'
        && isDigitsRange(text, j + 4, 2)
      ) {
        j += 6;
      }
      out += '<TS>';
      i = j;
      continue;
    }
    out += text[i];
    i += 1;
  }
  return out;
}

// 3. RFC-4122 UUIDs (8-4-4-4-12 hex)
export function normalizeUuids(text) {
  let out = '';
  let i = 0;
  const len = text.length;
  while (i < len) {
    if (
      i + 36 <= len
      && (i === 0 || !isHex(text.charCodeAt(i - 1)))
      && isHexRange(text, i, 8)
      && text[i + 8] === '-'
      && isHexRange(text, i + 9, 4)
      && text[i + 13] === '-'
      && isHexRange(text, i + 14, 4)
      && text[i + 18] === '-'
      && isHexRange(text, i + 19, 4)
      && text[i + 23] === '-'
      && isHexRange(text, i + 24, 12)
      && (i + 36 === len || !isHex(text.charCodeAt(i + 36)))
    ) {
      out += '<UUID>';
      i += 36;
      continue;
    }
    out += text[i];
    i += 1;
  }
  return out;
}

// 4. PID and port numbers
const PID_PORT_TOKENS = Object.freeze([
  { prefix: 'pid=', replacement: 'pid=<PID>', boundary: true },
  { prefix: 'pid:', replacement: 'pid:<PID>', boundary: true },
  { prefix: 'pid ', replacement: 'pid <PID>', boundary: true },
  { prefix: 'port=', replacement: 'port=<PORT>', boundary: true },
  { prefix: 'port:', replacement: 'port:<PORT>', boundary: true },
  { prefix: 'port ', replacement: 'port <PORT>', boundary: true },
  { prefix: '127.0.0.1:', replacement: '127.0.0.1:<PORT>', boundary: false },
  { prefix: 'localhost:', replacement: 'localhost:<PORT>', boundary: true },
  { prefix: '[::1]:', replacement: '[::1]:<PORT>', boundary: false },
]);

export function normalizePidAndPort(text) {
  const lower = text.toLowerCase();
  let out = '';
  let i = 0;
  const len = text.length;

  while (i < len) {
    let matched = false;
    for (const token of PID_PORT_TOKENS) {
      const plen = token.prefix.length;
      if (
        lower.startsWith(token.prefix, i)
        && (!token.boundary || i === 0 || !isIdentChar(text.charCodeAt(i - 1)))
      ) {
        let j = i + plen;
        while (j < len && text[j] === ' ') j += 1;
        const digitStart = j;
        while (j < len && isDigit(text.charCodeAt(j))) j += 1;
        if (j > digitStart) {
          out += token.replacement;
          i = j;
          matched = true;
          break;
        }
      }
    }
    if (!matched) {
      out += text[i];
      i += 1;
    }
  }

  return out;
}

// 5. Temporary directory paths
function isPathTerminator(code) {
  return code === 32 || code === 9 || code === 10 || code === 13
    || code === 34 || code === 39 || code === 41 || code === 44
    || code === 58 || code === 59 || code === 62 || code === 93;
}

export function normalizeTempPaths(text) {
  const sysTmp = os.tmpdir();
  const sysTmpFwd = sysTmp.replaceAll('\\', '/');
  const prefixes = [
    sysTmp.endsWith('\\') || sysTmp.endsWith('/') ? sysTmp : `${sysTmp}\\`,
    sysTmpFwd.endsWith('/') ? sysTmpFwd : `${sysTmpFwd}/`,
    'C:\\Windows\\Temp\\',
    'C:/Windows/Temp/',
    '/private/var/folders/',
    '/var/folders/',
    '/private/tmp/',
    '/tmp/',
  ];

  const uniqueLower = [];
  const seen = new Set();
  for (const p of prefixes) {
    if (!p) continue;
    const lp = p.toLowerCase();
    if (seen.has(lp)) continue;
    seen.add(lp);
    uniqueLower.push(lp);
  }

  const lower = text.toLowerCase();
  let out = '';
  let i = 0;
  const len = text.length;

  while (i < len) {
    let matchedLen = 0;
    for (const p of uniqueLower) {
      if (lower.startsWith(p, i)) {
        matchedLen = p.length;
        break;
      }
    }
    if (matchedLen > 0) {
      let j = i + matchedLen;
      while (j < len && !isPathTerminator(text.charCodeAt(j))) {
        j += 1;
      }
      out += '<TMP>';
      i = j;
      continue;
    }
    out += text[i];
    i += 1;
  }

  return out;
}

// 6. :line:col locations
export function normalizeLineCol(text) {
  let out = '';
  let i = 0;
  const len = text.length;

  while (i < len) {
    if (text[i] === ':' && i + 1 < len && isDigit(text.charCodeAt(i + 1))) {
      let j = i + 1;
      while (j < len && isDigit(text.charCodeAt(j))) j += 1;
      if (j < len && text[j] === ':' && j + 1 < len && isDigit(text.charCodeAt(j + 1))) {
        let k = j + 1;
        while (k < len && isDigit(text.charCodeAt(k))) k += 1;
        if (k === len || !isDigit(text.charCodeAt(k))) {
          out += ':<LINE>:<COL>';
          i = k;
          continue;
        }
      }
    }
    out += text[i];
    i += 1;
  }

  return out;
}

export const BLOCKER_NORMALIZERS = Object.freeze([
  stripAnsi,
  normalizeIsoTimestamps,
  normalizeUuids,
  normalizePidAndPort,
  normalizeTempPaths,
  normalizeLineCol,
]);

export function normalizeBlockerString(text) {
  if (typeof text !== 'string' || text.length === 0) return '';
  let current = text.replaceAll('\r\n', '\n');
  for (const fn of BLOCKER_NORMALIZERS) {
    current = fn(current);
  }
  return current.trim();
}

export function computeBlockerFingerprint(text) {
  const normalized = normalizeBlockerString(text);
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}
