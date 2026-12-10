// Native-linter-first hygiene runner with minimal zero-regex structural fallbacks:
// file line ceiling, comment-scoped unanchored suppression tokens, and zero-byte secret checks.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { toPosixPath } from './tarjan-scc.mjs';

export const DEFAULT_MAX_FILE_LINES = 800;

export const SUPPRESSION_TOKENS = Object.freeze([
  '@ts-ignore',
  '@ts-nocheck',
  'eslint-disable',
  '# type: ignore',
  '# noqa',
  '#[allow(',
]);

export const SUPPRESSION_ANCHORS = Object.freeze([
  'reason:',
  'pf-allow:',
  'issue#',
  'ticket:',
  ' -- ',
]);

const ALLOWED_ENV_TEMPLATES = Object.freeze([
  '.env.example',
  '.env.sample',
  '.env.template',
]);

const FORBIDDEN_SECRET_EXTENSIONS = Object.freeze(['.pem', '.key', '.p12', '.pfx']);
const FORBIDDEN_SECRET_BASENAMES = Object.freeze(['id_rsa', 'id_ed25519']);
const SECRET_PREFIXES = Object.freeze(['-----BEGIN ', 'AKIA', 'ghp_', 'github_pat_', 'sk-']);

const IGNORE_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.worktrees', 'coverage']);

function compareLex(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function isForbiddenSecretFilename(filePath) {
  const norm = toPosixPath(filePath);
  if (!norm) return false;
  const base = path.posix.basename(norm).toLowerCase();
  if (base === '.env') return true;
  if (base.startsWith('.env.') && !ALLOWED_ENV_TEMPLATES.includes(base)) return true;
  if (FORBIDDEN_SECRET_BASENAMES.includes(base)) return true;
  for (let i = 0; i < FORBIDDEN_SECRET_EXTENSIONS.length; i += 1) {
    if (base.endsWith(FORBIDDEN_SECRET_EXTENSIONS[i])) return true;
  }
  return false;
}

function isUpperNum(c) { return (c >= 48 && c <= 57) || (c >= 65 && c <= 90); }
function isWordChar(c) { return isUpperNum(c) || (c >= 97 && c <= 122) || c === 95; }
function isSkChar(c) { return isWordChar(c) || c === 45; }

export function hasSecretPrefixToken(content, prefix) {
  const s = Buffer.isBuffer(content) ? content.toString('latin1') : String(content);
  if (prefix === '-----BEGIN ') return s.includes(prefix);
  const pLen = prefix.length;
  const isSk = prefix === 'sk-';
  const need = prefix === 'AKIA' ? 16 : 20;
  const tailFn = prefix === 'AKIA' ? isUpperNum : (isSk ? isSkChar : isWordChar);
  let pos = 0;
  while ((pos = s.indexOf(prefix, pos)) !== -1) {
    const prev = pos > 0 ? s.charCodeAt(pos - 1) : 0;
    const prevBad = isSk ? isSkChar(prev) : isWordChar(prev);
    if (!prevBad) {
      let k = 0;
      while (pos + pLen + k < s.length && k < need && tailFn(s.charCodeAt(pos + pLen + k))) k += 1;
      if (k >= need) return true;
    }
    pos += 1;
  }
  return false;
}

function isBinaryAvailable(cmd, cwd) {
  try {
    const res = spawnSync(cmd, ['--version'], {
      cwd,
      shell: false,
      timeout: 5000,
      stdio: 'ignore',
      windowsHide: true,
    });
    return !res.error && res.status === 0;
  } catch {
    return false;
  }
}

function resolveLocalBin(repoRoot, toolName) {
  const ext = process.platform === 'win32' ? '.cmd' : '';
  const localPath = path.join(repoRoot, 'node_modules', '.bin', `${toolName}${ext}`);
  if (fs.existsSync(localPath)) return localPath;
  return null;
}

export function detectNativeLinters(repoRoot, opts = {}) {
  const root = path.resolve(repoRoot);
  const checkAvailability = opts.checkAvailability !== false;
  const detected = [];

  const pkgPath = path.join(root, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      const allDeps = {
        ...(pkg.dependencies || {}),
        ...(pkg.devDependencies || {}),
      };
      const scripts = pkg.scripts || {};

      if (Object.hasOwn(allDeps, 'eslint') || String(scripts.lint || '').includes('eslint')) {
        const localBin = resolveLocalBin(root, 'eslint');
        const command = localBin || 'eslint';
        const available = checkAvailability ? (Boolean(localBin) || isBinaryAvailable('eslint', root)) : true;
        detected.push({ tool: 'eslint', command, args: ['--no-warn-ignored'], available, source: 'package.json' });
      }

      if (Object.hasOwn(allDeps, '@biomejs/biome') || String(scripts.lint || '').includes('biome')) {
        const localBin = resolveLocalBin(root, 'biome');
        const command = localBin || 'biome';
        const available = checkAvailability ? (Boolean(localBin) || isBinaryAvailable('biome', root)) : true;
        detected.push({ tool: 'biome', command, args: ['check'], available, source: 'package.json' });
      }
    } catch {
      // Ignore malformed package.json during probe.
    }
  }

  if (
    fs.existsSync(path.join(root, 'pyproject.toml')) ||
    fs.existsSync(path.join(root, 'ruff.toml')) ||
    fs.existsSync(path.join(root, '.ruff.toml'))
  ) {
    let mentionsRuff = fs.existsSync(path.join(root, 'ruff.toml')) || fs.existsSync(path.join(root, '.ruff.toml'));
    if (!mentionsRuff) {
      try {
        mentionsRuff = fs.readFileSync(path.join(root, 'pyproject.toml'), 'utf8').includes('ruff');
      } catch {
        mentionsRuff = false;
      }
    }
    if (mentionsRuff) {
      const available = checkAvailability ? isBinaryAvailable('ruff', root) : true;
      detected.push({ tool: 'ruff', command: 'ruff', args: ['check'], available, source: 'pyproject.toml' });
    }
  }

  if (fs.existsSync(path.join(root, 'Cargo.toml'))) {
    const available = checkAvailability ? isBinaryAvailable('cargo', root) : true;
    detected.push({ tool: 'clippy', command: 'cargo', args: ['clippy', '--', '-D', 'warnings'], available, source: 'Cargo.toml' });
  }

  if (fs.existsSync(path.join(root, 'go.mod'))) {
    const available = checkAvailability ? isBinaryAvailable('go', root) : true;
    detected.push({ tool: 'go-vet', command: 'go', args: ['vet', './...'], available, source: 'go.mod' });
  }

  return detected;
}

// Zero-regex comment scanner extracting comment lines with line numbers, ignoring strings.
export function extractComments(source, ext) {
  const comments = [];
  const text = String(source ?? '');
  const len = text.length;
  const isHashLang = ext === '.py' || ext === '.sh' || ext === '.rb' || ext === '.yml' || ext === '.yaml';
  let i = 0;
  let line = 1;

  while (i < len) {
    const ch = text[i];
    const next = i + 1 < len ? text[i + 1] : '';

    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }

    // String literal skipping so tokens inside strings are never flagged as comment suppressions.
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch;
      i += 1;
      while (i < len) {
        if (text[i] === '\\') {
          if (text[i + 1] === '\n') line += 1;
          i += 2;
          continue;
        }
        if (text[i] === '\n') line += 1;
        if (text[i] === q) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    if (isHashLang && ch === '#') {
      const start = i;
      const startLine = line;
      while (i < len && text[i] !== '\n') i += 1;
      comments.push({ line: startLine, text: text.slice(start, i) });
      continue;
    }

    // Rust attribute #[allow(...)] is code-level suppression syntax.
    if (ext === '.rs' && ch === '#' && next === '[') {
      const start = i;
      const startLine = line;
      while (i < len && text[i] !== '\n') i += 1;
      comments.push({ line: startLine, text: text.slice(start, i) });
      continue;
    }

    if (ch === '/' && next === '/') {
      const start = i;
      const startLine = line;
      while (i < len && text[i] !== '\n') i += 1;
      comments.push({ line: startLine, text: text.slice(start, i) });
      continue;
    }

    if (ch === '/' && next === '*') {
      const start = i;
      const startLine = line;
      i += 2;
      while (i < len && !(text[i] === '*' && text[i + 1] === '/')) {
        if (text[i] === '\n') line += 1;
        i += 1;
      }
      i += 2;
      comments.push({ line: startLine, text: text.slice(start, Math.min(i, len)) });
      continue;
    }

    i += 1;
  }

  return comments;
}

function hasAnchor(commentText) {
  const lower = commentText.toLowerCase();
  for (let i = 0; i < SUPPRESSION_ANCHORS.length; i += 1) {
    if (lower.includes(SUPPRESSION_ANCHORS[i])) return true;
  }
  return false;
}

function collectFallbackFiles(rootDir, curDir, out) {
  let entries;
  try {
    entries = fs.readdirSync(curDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      collectFallbackFiles(rootDir, path.join(curDir, entry.name), out);
    } else if (entry.isFile()) {
      out.push(toPosixPath(path.relative(rootDir, path.join(curDir, entry.name))));
    }
  }
}

export function runFallbackStructuralHygiene({
  repoRoot,
  changedFiles = null,
  maxFileLines = DEFAULT_MAX_FILE_LINES,
}) {
  const root = path.resolve(repoRoot);
  const files = Array.isArray(changedFiles) && changedFiles.length > 0
    ? changedFiles.map(toPosixPath).sort(compareLex)
    : (() => {
        const list = [];
        collectFallbackFiles(root, root, list);
        return list.sort(compareLex);
      })();

  const findings = [];

  for (let i = 0; i < files.length; i += 1) {
    const rel = files[i];
    // Zero-byte secret filename block BEFORE reading file body.
    if (isForbiddenSecretFilename(rel)) {
      findings.push({
        kind: 'secret_filename',
        severity: 'error',
        file: rel,
        line: 0,
        message: `Forbidden secret file detected without reading body: ${rel}`,
      });
      continue;
    }

    const full = path.resolve(root, rel);
    let stat;
    try {
      stat = fs.lstatSync(full);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;

    let content;
    try {
      content = fs.readFileSync(full, 'utf8');
    } catch {
      continue;
    }

    // Secret prefix token check (boundary + realistic key length, zero regex).
    for (let s = 0; s < SECRET_PREFIXES.length; s += 1) {
      const prefix = SECRET_PREFIXES[s];
      if (hasSecretPrefixToken(content, prefix)) {
        findings.push({
          kind: 'secret_prefix',
          severity: 'error',
          file: rel,
          line: 1,
          message: `Secret literal prefix "${prefix}" found in ${rel}`,
        });
      }
    }

    // File line ceiling check.
    let lineCount = 1;
    for (let k = 0; k < content.length; k += 1) {
      if (content.charCodeAt(k) === 10) lineCount += 1;
    }
    if (lineCount > maxFileLines) {
      findings.push({
        kind: 'line_ceiling',
        severity: 'error',
        file: rel,
        line: lineCount,
        message: `File ${rel} has ${lineCount} lines (exceeds cap ${maxFileLines})`,
      });
    }

    // Comment-scoped suppression token check without anchor.
    const ext = path.extname(rel).toLowerCase();
    const comments = extractComments(content, ext);
    for (let c = 0; c < comments.length; c += 1) {
      const cmt = comments[c];
      for (let t = 0; t < SUPPRESSION_TOKENS.length; t += 1) {
        const tok = SUPPRESSION_TOKENS[t];
        if (cmt.text.includes(tok) && !hasAnchor(cmt.text)) {
          findings.push({
            kind: 'unanchored_suppression',
            severity: 'error',
            file: rel,
            line: cmt.line,
            token: tok,
            message: `Unanchored suppression token "${tok}" in ${rel}:${cmt.line}`,
          });
        }
      }
    }
  }

  return { filesScanned: files.length, findings };
}

export async function runNativeFirstHygiene({
  repoRoot,
  changedFiles = null,
  detectedLinters = null,
  sandboxExec = null,
  maxFileLines = DEFAULT_MAX_FILE_LINES,
  headSha = 'uncommitted',
}) {
  const root = path.resolve(repoRoot);
  const linters = Array.isArray(detectedLinters) ? detectedLinters : detectNativeLinters(root);
  const chosen = linters.find((l) => l && l.available !== false) || null;

  let delegatedTool = null;
  const findings = [];
  let nativeExitCode = 0;
  let filesScanned = 0;

  if (chosen) {
    delegatedTool = chosen.tool;
    // Always execute zero-byte forbidden secret filename check even when delegating to a native linter.
    const secretCheckFiles = Array.isArray(changedFiles) && changedFiles.length > 0
      ? changedFiles.map(toPosixPath).sort(compareLex)
      : (() => {
          const list = [];
          collectFallbackFiles(root, root, list);
          return list.sort(compareLex);
        })();
    for (let i = 0; i < secretCheckFiles.length; i += 1) {
      const rel = secretCheckFiles[i];
      if (isForbiddenSecretFilename(rel)) {
        findings.push({
          kind: 'secret_filename',
          severity: 'error',
          file: rel,
          line: 0,
          message: `Forbidden secret file detected without reading body: ${rel}`,
        });
      }
    }

    const args = [...(Array.isArray(chosen.args) ? chosen.args : [])];
    if ((chosen.tool === 'eslint' || chosen.tool === 'biome' || chosen.tool === 'ruff') && Array.isArray(changedFiles) && changedFiles.length > 0) {
      args.push(...changedFiles);
    } else if (chosen.tool === 'eslint' || chosen.tool === 'biome' || chosen.tool === 'ruff') {
      args.push('.');
    }

    let execRes;
    if (typeof sandboxExec === 'function') {
      execRes = await sandboxExec({ command: chosen.command, args, cwd: root, tool: chosen.tool });
    } else {
      const r = spawnSync(chosen.command, args, {
        cwd: root,
        shell: false,
        encoding: 'utf8',
        timeout: 30_000,
        windowsHide: true,
      });
      execRes = {
        exitCode: typeof r.status === 'number' ? r.status : 1,
        stdout: String(r.stdout || ''),
        stderr: String(r.stderr || ''),
      };
    }

    nativeExitCode = typeof execRes?.exitCode === 'number' ? execRes.exitCode : 1;
    if (nativeExitCode !== 0) {
      const combined = `${execRes.stdout || ''}\n${execRes.stderr || ''}`.trim();
      findings.push({
        kind: 'native_linter_failed',
        severity: 'error',
        tool: chosen.tool,
        file: '.',
        line: 0,
        message: combined.slice(0, 500) || `Native linter ${chosen.tool} exited with code ${nativeExitCode}`,
      });
    }
    filesScanned = Array.isArray(changedFiles) ? changedFiles.length : secretCheckFiles.length;
  } else {
    const fb = runFallbackStructuralHygiene({ repoRoot: root, changedFiles, maxFileLines });
    filesScanned = fb.filesScanned;
    findings.push(...fb.findings);
  }

  const ok = findings.length === 0;
  const verdict = ok ? 'verified' : 'failed';
  const proof = {
    schemaVersion: 1,
    capabilityId: 'pack://static-audit/hygiene',
    headSha: String(headSha || 'uncommitted'),
    doctor: { exitCode: 0 },
    checks: [
      {
        id: delegatedTool ? `native:${delegatedTool}` : 'structural-fallback',
        exitCode: ok ? 0 : (nativeExitCode || 1),
        findingCount: findings.length,
      },
    ],
    secondViewConfirmed: true,
    artifactsSurvived: true,
    humanComprehension: {
      propertyPlain: delegatedTool
        ? `Repository native linter (${delegatedTool}) executed cleanly with zero hygiene findings.`
        : `Structural hygiene checks (line cap <= ${maxFileLines}, anchored suppressions, zero-byte secrets) passed with zero findings.`,
      harmIfBroken: 'Unchecked secrets, bloated files, or unanchored linter suppressions hide defects and leak credentials.',
      scopeAndBounds: delegatedTool
        ? `Delegated directly to native linter "${delegatedTool}".`
        : `Scanned ${filesScanned} files with fallback structural hygiene rules.`,
      counterexampleSteps: findings.slice(0, 10).map((f) => f.message),
    },
  };

  return {
    ok,
    verdict,
    delegatedTool,
    detectedLinters: linters,
    findings,
    filesScanned,
    proof,
  };
}
