import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { compareLex, parsePorcelainV2Z, runGit, safeRealpath, toPosixPath } from './git-inspect.mjs';

const ZIP_LOCAL_SIG = 0x04034b50;
const ZIP_CENTRAL_SIG = 0x02014b50;
const ZIP_EOCD_SIG = 0x06054b50;
const ZIP_METHOD_STORE = 0;
const ZIP_METHOD_DEFLATE = 8;
const ZIP_FLAG_UTF8 = 0x0800;

function computeCrc32(buf) {
  if (typeof zlib.crc32 === 'function') {
    return zlib.crc32(buf) >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function formatUtcStamp(date = new Date()) {
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}${pad(date.getUTCMilliseconds(), 3)}Z`;
}

export function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(toPosixPath(entry.name), 'utf8');
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const crc = computeCrc32(raw);

    let method = ZIP_METHOD_STORE;
    let payload = raw;
    if (raw.length > 0) {
      const deflated = zlib.deflateRawSync(raw);
      if (deflated.length < raw.length) {
        method = ZIP_METHOD_DEFLATE;
        payload = deflated;
      }
    }

    const local = Buffer.alloc(30);
    local.writeUInt32LE(ZIP_LOCAL_SIG, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(ZIP_FLAG_UTF8, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    localParts.push(local, nameBuf, payload);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(ZIP_CENTRAL_SIG, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(ZIP_FLAG_UTF8, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);

    centralParts.push(central, nameBuf);
    offset += local.length + nameBuf.length + payload.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(ZIP_EOCD_SIG, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

export function readZipEntries(zipBuf) {
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuf.length - 65557);
  for (let i = zipBuf.length - 22; i >= minOffset; i -= 1) {
    if (zipBuf.readUInt32LE(i) === ZIP_EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP archive: EOCD signature not found');
  }

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const centralOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  const out = new Map();

  let cursor = centralOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (zipBuf.readUInt32LE(cursor) !== ZIP_CENTRAL_SIG) {
      throw new Error('Invalid ZIP archive: corrupt central directory header');
    }
    const method = zipBuf.readUInt16LE(cursor + 10);
    const expectedCrc = zipBuf.readUInt32LE(cursor + 16);
    const compSize = zipBuf.readUInt32LE(cursor + 20);
    const uncompSize = zipBuf.readUInt32LE(cursor + 24);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localOffset = zipBuf.readUInt32LE(cursor + 42);
    const name = zipBuf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    if (zipBuf.readUInt32LE(localOffset) !== ZIP_LOCAL_SIG) {
      throw new Error(`Invalid ZIP archive: corrupt local header for ${name}`);
    }
    const localNameLen = zipBuf.readUInt16LE(localOffset + 26);
    const localExtraLen = zipBuf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = zipBuf.subarray(dataStart, dataStart + compSize);

    let data;
    if (method === ZIP_METHOD_STORE) {
      data = Buffer.from(compressed);
    } else if (method === ZIP_METHOD_DEFLATE) {
      data = zlib.inflateRawSync(compressed);
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);
    }

    if (data.length !== uncompSize) {
      throw new Error(`ZIP size mismatch for ${name}`);
    }
    if (computeCrc32(data) !== expectedCrc) {
      throw new Error(`ZIP CRC-32 mismatch for ${name}`);
    }
    out.set(name, data);
  }

  return out;
}

function computeManifestSha256(sourceHashes, deletedFiles) {
  const hash = crypto.createHash('sha256');
  const keys = Array.from(sourceHashes.keys()).sort(compareLex);
  for (const rel of keys) {
    hash.update(`F\0${rel}\0${sourceHashes.get(rel)}\0`);
  }
  for (const rel of deletedFiles) {
    hash.update(`D\0${rel}\0`);
  }
  return hash.digest('hex');
}

function isInsideBase(targetPath, baseReal) {
  const nb = process.platform === 'win32' ? baseReal.toLowerCase() : baseReal;
  const nt = process.platform === 'win32' ? targetPath.toLowerCase() : targetPath;
  if (nt === nb) return true;
  const rel = path.relative(nb, nt);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function inspectSegmentsSafe(baseReal, relPath) {
  const norm = toPosixPath(relPath);
  if (!norm || path.isAbsolute(norm)) return { safe: false, escaped: true, exists: false, isLink: false, linkPath: null, fullPath: null };
  const parts = norm.split('/').filter(Boolean);
  let cur = baseReal;
  for (let i = 0; i < parts.length; i += 1) {
    if (parts[i] === '.' || parts[i] === '..') return { safe: false, escaped: true, exists: false, isLink: false, linkPath: null, fullPath: null };
    cur = path.join(cur, parts[i]);
    if (!isInsideBase(cur, baseReal)) return { safe: false, escaped: true, exists: false, isLink: false, linkPath: null, fullPath: null };
    let st;
    try { st = fs.lstatSync(cur); } catch {
      return { safe: true, escaped: false, exists: false, isLink: false, linkPath: null, fullPath: path.join(baseReal, ...parts) };
    }
    if (st.isSymbolicLink()) {
      const targetReal = safeRealpath(cur);
      return { safe: isInsideBase(targetReal, baseReal), escaped: false, exists: true, isLink: true, linkPath: cur, fullPath: cur };
    }
  }
  return { safe: true, escaped: false, exists: true, isLink: false, linkPath: null, fullPath: cur };
}

function safeRemoveInsideBase(baseReal, relPath) {
  const check = inspectSegmentsSafe(baseReal, relPath);
  if (check.escaped || !check.exists) return false;
  if (check.isLink) {
    try { fs.unlinkSync(check.linkPath); } catch { try { fs.rmdirSync(check.linkPath); } catch {} }
    return true;
  }
  fs.rmSync(check.fullPath, { force: true });
  return true;
}

export async function adoptDirtyIntoWorktree({
  repoRoot,
  worktreePath,
  backupDir,
  gitExec = runGit,
}) {
  if (!repoRoot || !worktreePath || !backupDir) {
    const err = new Error('repoRoot, worktreePath, and backupDir are required');
    err.code = 'PF_E_ADOPT_INVALID_ARGS';
    throw err;
  }

  const rootReal = safeRealpath(repoRoot);
  const wtReal = safeRealpath(worktreePath);
  const statusRes = await gitExec(rootReal, ['status', '--porcelain=v2', '-z', '--untracked-files=all']);
  if (statusRes.exitCode !== 0) {
    throw new Error(`git status failed: ${statusRes.stderr.trim() || statusRes.stdout.trim()}`);
  }

  const parsed = parsePorcelainV2Z(statusRes.stdout);
  const candidateSet = new Set([...parsed.trackedDirtyFiles, ...parsed.untrackedFiles, ...(parsed.renamedFromFiles || [])]);
  const allPaths = Array.from(candidateSet).sort(compareLex);

  if (allPaths.length === 0) {
    return {
      adopted: false,
      clean: true,
      backupZipPath: null,
      fileCount: 0,
      deletedCount: 0,
      adoptedFiles: [],
      deletedFiles: [],
      manifestSha256: null,
      primaryCleaned: false,
    };
  }

  const sourceHashes = new Map();
  const sourceModes = new Map();
  const zipEntries = [];
  const deletedFiles = [];
  const untrackedSet = new Set(parsed.untrackedFiles);

  for (const relPath of allPaths) {
    const check = inspectSegmentsSafe(rootReal, relPath);
    if (check.escaped || check.isLink) continue;
    if (!check.exists) {
      deletedFiles.push(relPath);
      continue;
    }
    const stat = fs.lstatSync(check.fullPath);
    if (!stat.isFile()) continue;
    const bytes = fs.readFileSync(check.fullPath);
    sourceHashes.set(relPath, sha256Hex(bytes));
    sourceModes.set(relPath, stat.mode);
    zipEntries.push({ name: relPath, data: bytes });
  }

  deletedFiles.sort(compareLex);
  const manifestSha256 = computeManifestSha256(sourceHashes, deletedFiles);

  fs.mkdirSync(backupDir, { recursive: true });
  const backupZipPath = path.join(backupDir, `${formatUtcStamp()}-adopt-dirty.zip`);
  const zipBuf = buildZipBuffer(zipEntries);
  fs.writeFileSync(backupZipPath, zipBuf);

  // Verify backup ZIP integrity before modifying worktree or primary tree.
  const verifyZipMap = readZipEntries(fs.readFileSync(backupZipPath));
  if (verifyZipMap.size !== sourceHashes.size) {
    const err = new Error('Backup ZIP entry count mismatch');
    err.code = 'PF_E_ADOPT_BACKUP_CORRUPT';
    throw err;
  }
  for (const [relPath, expectedHash] of sourceHashes.entries()) {
    const entryBytes = verifyZipMap.get(relPath);
    if (!entryBytes || sha256Hex(entryBytes) !== expectedHash) {
      const err = new Error(`Backup ZIP SHA-256 mismatch for ${relPath}`);
      err.code = 'PF_E_ADOPT_BACKUP_CORRUPT';
      throw err;
    }
  }

  // Copy dirty/untracked files into target worktree and mirror tracked deletions/renames.
  const adoptedFiles = Array.from(sourceHashes.keys()).sort(compareLex);
  for (const relPath of adoptedFiles) {
    const srcCheck = inspectSegmentsSafe(rootReal, relPath);
    const dstCheck = inspectSegmentsSafe(wtReal, relPath);
    if (!srcCheck.safe || srcCheck.isLink || !dstCheck.safe || dstCheck.isLink) {
      const err = new Error(`Unsafe symlink/traversal path refused during adopt-dirty: ${relPath}`);
      err.code = 'PF_E_PATH_TRAVERSAL';
      throw err;
    }
    fs.mkdirSync(path.dirname(dstCheck.fullPath), { recursive: true });
    fs.copyFileSync(srcCheck.fullPath, dstCheck.fullPath);
    const mode = sourceModes.get(relPath);
    if (typeof mode === 'number' && process.platform !== 'win32') {
      try { fs.chmodSync(dstCheck.fullPath, mode); } catch {}
    }
  }

  for (const relPath of deletedFiles) {
    safeRemoveInsideBase(wtReal, relPath);
  }

  // Re-read every copied file from target worktree and assert 100% SHA-256 parity.
  const targetHashes = new Map();
  for (const relPath of adoptedFiles) {
    const dstFull = path.join(wtReal, relPath);
    if (!fs.existsSync(dstFull)) {
      const err = new Error(`Adopted file missing in target worktree: ${relPath}`);
      err.code = 'PF_E_ADOPT_PARITY_MISMATCH';
      throw err;
    }
    targetHashes.set(relPath, sha256Hex(fs.readFileSync(dstFull)));
  }

  if (targetHashes.size !== sourceHashes.size) {
    const err = new Error('Adopted file set size mismatch');
    err.code = 'PF_E_ADOPT_PARITY_MISMATCH';
    throw err;
  }
  for (const [relPath, srcHash] of sourceHashes.entries()) {
    if (targetHashes.get(relPath) !== srcHash) {
      const err = new Error(`SHA-256 parity mismatch for ${relPath}`);
      err.code = 'PF_E_ADOPT_PARITY_MISMATCH';
      throw err;
    }
  }
  for (const relPath of deletedFiles) {
    if (fs.existsSync(path.join(wtReal, relPath))) {
      const err = new Error(`Deleted file still present in target worktree: ${relPath}`);
      err.code = 'PF_E_ADOPT_PARITY_MISMATCH';
      throw err;
    }
  }

  // Step 6: ONLY after 100% parity passes, clean the primary working tree.
  if (parsed.stagedFiles.length > 0) {
    const resetRes = await gitExec(rootReal, ['reset', '-q', 'HEAD', '--', '.']);
    if (resetRes.exitCode !== 0) {
      throw new Error(`git reset failed: ${resetRes.stderr.trim()}`);
    }
  }
  if (parsed.trackedDirtyFiles.length > 0) {
    const coRes = await gitExec(rootReal, ['checkout', '--', '.']);
    if (coRes.exitCode !== 0) {
      throw new Error(`git checkout -- . failed: ${coRes.stderr.trim()}`);
    }
  }
  for (const relPath of allPaths) {
    if (untrackedSet.has(relPath) || (parsed.stagedFiles.includes(relPath) && !parsed.trackedDirtyFiles.includes(relPath))) {
      safeRemoveInsideBase(rootReal, relPath);
    }
  }
  // Remove newly-staged files that were untracked before staging (now unstaged).
  const postStatus = await gitExec(rootReal, ['status', '--porcelain=v2', '-z', '--untracked-files=all']);
  if (postStatus.exitCode === 0) {
    const remaining = parsePorcelainV2Z(postStatus.stdout);
    for (const relPath of remaining.untrackedFiles) {
      if (candidateSet.has(relPath)) {
        safeRemoveInsideBase(rootReal, relPath);
      }
    }
  }

  return {
    adopted: true,
    clean: false,
    backupZipPath,
    fileCount: adoptedFiles.length,
    deletedCount: deletedFiles.length,
    adoptedFiles,
    deletedFiles,
    manifestSha256,
    primaryCleaned: true,
  };
}

export const adoptDirtyWorkspace = adoptDirtyIntoWorktree;
