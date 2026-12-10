import fs from 'node:fs';
import path from 'node:path';

export const SECRET_PREFIXES = Object.freeze([
  '-----BEGIN ',
  'AKIA',
  'ghp_',
  'github_pat_',
  'sk-',
]);

export const ALLOWED_ENV_TEMPLATES = Object.freeze([
  '.env.example',
  '.env.sample',
  '.env.template',
]);

export const FORBIDDEN_SECRET_EXTENSIONS = Object.freeze([
  '.pem',
  '.key',
  '.p12',
  '.pfx',
]);

export const FORBIDDEN_SECRET_BASENAMES = Object.freeze([
  'id_rsa',
  'id_ed25519',
]);

export const MAX_SECRET_SCAN_BYTES = 8 * 1024 * 1024;

function normalizePosixPath(filePath) {
  return String(filePath ?? '').replaceAll('\\', '/');
}

function makeError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function isPathContained(realRoot, targetPath) {
  const rel = path.relative(realRoot, targetPath);
  if (rel === '' || rel === '.') return true;
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || rel.startsWith('../') || path.isAbsolute(rel)) {
    return false;
  }
  return true;
}

export function isForbiddenSecretFilename(filePath) {
  const normalized = normalizePosixPath(filePath);
  if (!normalized) return false;
  const base = path.posix.basename(normalized).toLowerCase();
  if (base === '.env') return true;
  if (base.startsWith('.env.') && !ALLOWED_ENV_TEMPLATES.includes(base)) return true;
  if (FORBIDDEN_SECRET_BASENAMES.includes(base)) return true;
  for (const ext of FORBIDDEN_SECRET_EXTENSIONS) {
    if (base.endsWith(ext)) return true;
  }
  return false;
}

export function scanSecrets(files) {
  const findings = [];
  if (!Array.isArray(files)) {
    return { ok: true, findings };
  }

  for (const entry of files) {
    const filePath = typeof entry === 'string' ? entry : entry?.path;
    if (typeof filePath !== 'string' || filePath.length === 0) continue;

    // Zero-byte filename block: never read or inspect bodies of forbidden secret files.
    if (isForbiddenSecretFilename(filePath)) {
      findings.push({
        path: filePath,
        reason: 'forbidden_filename',
      });
      continue;
    }

    const content = typeof entry === 'object' && entry !== null ? entry.content : undefined;
    if (content === undefined || content === null) continue;

    if (Buffer.isBuffer(content)) {
      for (const prefix of SECRET_PREFIXES) {
        if (content.includes(prefix)) {
          findings.push({
            path: filePath,
            reason: 'secret_prefix',
            match: prefix,
          });
        }
      }
    } else if (typeof content === 'string') {
      for (const prefix of SECRET_PREFIXES) {
        if (content.includes(prefix)) {
          findings.push({
            path: filePath,
            reason: 'secret_prefix',
            match: prefix,
          });
        }
      }
    }
  }

  return {
    ok: findings.length === 0,
    findings,
  };
}

export function scanFilesFromDisk(rootDir, relPaths, opts = {}) {
  const maxBytes = typeof opts.maxBytes === 'number' && opts.maxBytes > 0
    ? opts.maxBytes
    : MAX_SECRET_SCAN_BYTES;
  const items = [];

  if (!Array.isArray(relPaths) || relPaths.length === 0) {
    return { ok: true, findings: [] };
  }

  const resolvedRoot = path.resolve(rootDir);
  let realRoot;
  try {
    realRoot = fs.realpathSync(resolvedRoot);
  } catch {
    realRoot = resolvedRoot;
  }

  for (const rawRel of relPaths) {
    if (typeof rawRel !== 'string' || rawRel.length === 0) continue;
    if (rawRel.includes('\0')) {
      throw makeError('PF_E_PATH_TRAVERSAL', 'Null byte in path is forbidden');
    }

    const fullPath = path.resolve(realRoot, rawRel);
    if (!isPathContained(realRoot, fullPath)) {
      throw makeError('PF_E_PATH_TRAVERSAL', `Path escapes workspace root: ${rawRel}`);
    }

    let stat = null;
    try {
      stat = fs.lstatSync(fullPath);
    } catch {
      stat = null;
    }

    if (stat) {
      let canonicalTarget = null;
      try {
        canonicalTarget = fs.realpathSync(fullPath);
      } catch {
        if (stat.isSymbolicLink()) {
          try {
            canonicalTarget = path.resolve(path.dirname(fullPath), fs.readlinkSync(fullPath));
          } catch {
            canonicalTarget = null;
          }
        }
      }
      if (canonicalTarget && !isPathContained(realRoot, canonicalTarget)) {
        throw makeError('PF_E_PATH_TRAVERSAL', `Canonical path escapes workspace root: ${rawRel}`);
      }
    }

    const relPath = normalizePosixPath(path.relative(realRoot, fullPath));

    // Block forbidden filenames before reading file bodies so private keys/.env contents are never read.
    if (isForbiddenSecretFilename(relPath)) {
      items.push({ path: relPath });
      continue;
    }

    if (!stat || !stat.isFile()) continue;

    let content;
    try {
      if (stat.size <= maxBytes) {
        content = fs.readFileSync(fullPath);
      } else {
        const fd = fs.openSync(fullPath, 'r');
        try {
          const buf = Buffer.allocUnsafe(maxBytes);
          const bytesRead = fs.readSync(fd, buf, 0, maxBytes, 0);
          content = buf.subarray(0, bytesRead);
        } finally {
          fs.closeSync(fd);
        }
      }
    } catch {
      continue;
    }

    items.push({ path: relPath, content });
  }

  return scanSecrets(items);
}
