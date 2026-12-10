// Read-only skill discovery (baseRefOid-anchored repo skills, global host skill dirs,
// out-of-repo sidecars) and <=3KB Inline-or-Spill payload preparation. Zero regex.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { putBlob } from '../../kernel/facts.mjs';
import { runExecBounded } from '../git-sandbox/index.mjs';

export const SKILL_INLINE_BUDGET_BYTES = 3072;
export const SKILL_SPILL_PREVIEW_BYTES = 2048;

const VALID_EFFECT_CLASSES = new Set(['read', 'sandbox-write', 'external-oneway']);

function sha256Buf(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function compareLex(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isSafeSkillId(id) {
  return (
    typeof id === 'string' &&
    id.length > 0 &&
    id !== '.' &&
    id !== '..' &&
    !id.includes('/') &&
    !id.includes('\\') &&
    !id.includes('\0')
  );
}

export function extractMarkdownTitle(rawText, fallbackId = '') {
  const str = Buffer.isBuffer(rawText) ? rawText.toString('utf8') : String(rawText ?? '');
  const nl = str.indexOf('\n');
  let firstLine = nl === -1 ? str : str.slice(0, nl);
  if (firstLine.endsWith('\r')) firstLine = firstLine.slice(0, -1);
  if (firstLine.startsWith('# ')) {
    const title = firstLine.slice(2).trim();
    if (title.length > 0) return title;
  }
  return fallbackId;
}

export function parseSidecarSpec(rawText) {
  let parsed;
  try {
    parsed = typeof rawText === 'string' ? JSON.parse(rawText) : rawText;
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) return null;
  if (parsed.schemaVersion !== 1) return null;
  if (!isSafeSkillId(parsed.skillId)) return null;
  if (!VALID_EFFECT_CLASSES.has(parsed.effectClass)) return null;
  return {
    schemaVersion: 1,
    skillId: parsed.skillId,
    effectClass: parsed.effectClass,
    requiredFacts: Array.isArray(parsed.requiredFacts) ? parsed.requiredFacts : [],
    pinnedTools: isPlainObject(parsed.pinnedTools) ? parsed.pinnedTools : {},
    verifierId: typeof parsed.verifierId === 'string' && parsed.verifierId.length > 0 ? parsed.verifierId : null,
    subgraph: isPlainObject(parsed.subgraph) ? parsed.subgraph : null,
  };
}

export function resolveGlobalSkillDirs(opts = {}) {
  if (Array.isArray(opts.globalDirs)) {
    return opts.globalDirs.filter((d) => typeof d === 'string' && d.trim().length > 0);
  }
  const env = opts.env ?? process.env;
  const dirs = [];
  const envRaw = env && typeof env.PF_SKILL_DIRS === 'string' ? env.PF_SKILL_DIRS : '';
  if (envRaw.trim().length > 0) {
    for (const part of envRaw.split(path.delimiter)) {
      const cleaned = part.trim();
      if (cleaned.length > 0) dirs.push(cleaned);
    }
  }
  const configDirs = Array.isArray(opts.configSkillDirs)
    ? opts.configSkillDirs
    : Array.isArray(opts.config?.skillDirs)
      ? opts.config.skillDirs
      : [];
  for (const d of configDirs) {
    if (typeof d === 'string' && d.trim().length > 0 && !dirs.includes(d.trim())) {
      dirs.push(d.trim());
    }
  }
  if (dirs.length > 0) return dirs;
  const home = opts.homeDir || os.homedir();
  return [
    path.join(home, '.agents', 'skills'),
    path.join(home, '.claude', 'skills'),
    path.join(home, '.config', 'opencode', 'skills'),
    path.join(home, '.dsh', 'Skills'),
  ];
}

function loadSidecarBinding(sidecarsDir, skillId) {
  if (!sidecarsDir || !isSafeSkillId(skillId)) return null;
  const filePath = path.join(sidecarsDir, `${skillId}.pf.json`);
  if (!fs.existsSync(filePath)) return null;
  try {
    return parseSidecarSpec(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

async function runGitBytes(repoRoot, args, gitExec) {
  if (typeof gitExec === 'function') {
    const res = await gitExec(args, { cwd: repoRoot });
    const out = res?.stdout ?? '';
    return { exitCode: typeof res?.exitCode === 'number' ? res.exitCode : 0, bytes: Buffer.isBuffer(out) ? out : Buffer.from(String(out), 'utf8') };
  }
  const res = await runExecBounded({ command: 'git', args, cwd: repoRoot, timeoutMs: 15_000 });
  return { exitCode: res.exitCode, bytes: Buffer.from(res.stdout || '', 'utf8') };
}

function classifySkillTrust(localSpec, sidecarSpec) {
  const effective = sidecarSpec || localSpec || null;
  const hasBinding = Boolean(effective && (effective.verifierId || effective.subgraph));
  return {
    effectiveSpec: effective,
    trustLevel: hasBinding ? 'verified' : 'advisory',
    emitsFactVerdict: hasBinding ? 'verified' : 'advisory',
  };
}

export async function discoverSkills(opts = {}) {
  const { repoRoot = null, baseRefOid = null, sidecarsDir = null, gitExec = null } = opts;
  const discovered = [];
  const seenUris = new Set();

  // 1. Repo skills strictly anchored to immutable baseRefOid (never working tree).
  if (repoRoot && baseRefOid) {
    const ls = await runGitBytes(repoRoot, ['ls-tree', '-r', '--name-only', baseRefOid, '--', '.agents/skills'], gitExec);
    if (ls.exitCode === 0) {
      const files = ls.bytes.toString('utf8').split('\n').map((s) => s.trim()).filter(Boolean).sort(compareLex);
      const fileSet = new Set(files);
      for (const rel of files) {
        if (!rel.startsWith('.agents/skills/') || !rel.endsWith('/SKILL.md')) continue;
        const rest = rel.slice('.agents/skills/'.length);
        const slash = rest.indexOf('/');
        if (slash <= 0 || rest.indexOf('/', slash + 1) !== -1) continue;
        const skillId = rest.slice(0, slash);
        if (!isSafeSkillId(skillId)) continue;
        const uri = `skill://repo/${skillId}`;
        if (seenUris.has(uri)) continue;
        seenUris.add(uri);

        const mdRes = await runGitBytes(repoRoot, ['show', `${baseRefOid}:${rel}`], gitExec);
        if (mdRes.exitCode !== 0) continue;
        const pfJsonPath = `.agents/skills/${skillId}/.pf.json`;
        let localSpec = null;
        if (fileSet.has(pfJsonPath)) {
          const pfRes = await runGitBytes(repoRoot, ['show', `${baseRefOid}:${pfJsonPath}`], gitExec);
          if (pfRes.exitCode === 0) localSpec = parseSidecarSpec(pfRes.bytes.toString('utf8'));
        }
        const sidecar = loadSidecarBinding(sidecarsDir, skillId);
        const trust = classifySkillTrust(localSpec, sidecar);
        discovered.push({
          uri, skillId, source: 'repo', repoRoot, baseRefOid, gitPath: rel,
          title: extractMarkdownTitle(mdRes.bytes, skillId),
          sha256: sha256Buf(mdRes.bytes), bytes: mdRes.bytes.byteLength,
          trustLevel: trust.trustLevel, emitsFactVerdict: trust.emitsFactVerdict,
          sidecar: trust.effectiveSpec,
        });
      }
    }
  }

  // 2. Host user global skill directories (read-only, priority order).
  const globalDirs = resolveGlobalSkillDirs(opts);
  for (const dir of globalDirs) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    const sorted = entries.filter((e) => e.isDirectory() && isSafeSkillId(e.name)).sort((a, b) => compareLex(a.name, b.name));
    for (const entry of sorted) {
      const skillId = entry.name;
      const uri = `skill://global/${skillId}`;
      if (seenUris.has(uri)) continue;
      const skillMdPath = path.join(dir, skillId, 'SKILL.md');
      let stat;
      try {
        stat = fs.statSync(skillMdPath);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;
      seenUris.add(uri);
      const bytes = fs.readFileSync(skillMdPath);
      let localSpec = null;
      const localPfPath = path.join(dir, skillId, '.pf.json');
      if (fs.existsSync(localPfPath)) {
        try { localSpec = parseSidecarSpec(fs.readFileSync(localPfPath, 'utf8')); } catch { localSpec = null; }
      }
      const sidecar = loadSidecarBinding(sidecarsDir, skillId);
      const trust = classifySkillTrust(localSpec, sidecar);
      discovered.push({
        uri, skillId, source: 'global', skillMdPath, rootDir: dir,
        title: extractMarkdownTitle(bytes, skillId),
        sha256: sha256Buf(bytes), bytes: bytes.byteLength,
        trustLevel: trust.trustLevel, emitsFactVerdict: trust.emitsFactVerdict,
        sidecar: trust.effectiveSpec,
      });
    }
  }

  return discovered;
}

export async function readSkillContent(skill, { gitExec = null } = {}) {
  if (!skill || typeof skill !== 'object') {
    const err = new Error('Invalid skill descriptor');
    err.code = 'PF_E_INVALID_SKILL';
    throw err;
  }
  if (skill.source === 'repo') {
    const res = await runGitBytes(skill.repoRoot, ['show', `${skill.baseRefOid}:${skill.gitPath}`], gitExec);
    if (res.exitCode !== 0) {
      const err = new Error(`Unable to read repo skill ${skill.skillId} at ${skill.baseRefOid}`);
      err.code = 'PF_E_SKILL_NOT_FOUND';
      throw err;
    }
    return { bytes: res.bytes, sha256: sha256Buf(res.bytes) };
  }
  const bytes = fs.readFileSync(skill.skillMdPath);
  return { bytes, sha256: sha256Buf(bytes) };
}

function sliceUtf8Boundary(buf, maxBytes) {
  if (buf.byteLength <= maxBytes) return buf;
  let end = maxBytes;
  while (end > 0 && (buf[end] & 0xc0) === 0x80) end -= 1;
  return buf.subarray(0, end);
}

function persistSkillBlob(blobStore, buf) {
  if (blobStore && typeof blobStore.putBlob === 'function') {
    const res = blobStore.putBlob(buf, 'text/markdown');
    return res?.blobSha256 || res?.sha256 || sha256Buf(buf);
  }
  if (blobStore && typeof blobStore.pfHome === 'string' && typeof blobStore.workspaceId === 'string') {
    return putBlob(blobStore.pfHome, blobStore.workspaceId, buf, 'text/markdown').blobSha256;
  }
  return sha256Buf(buf);
}

export function prepareSkillPayload(
  skill,
  contentBytes,
  blobStore,
  { inlineBudgetBytes = SKILL_INLINE_BUDGET_BYTES, spillPreviewBytes = SKILL_SPILL_PREVIEW_BYTES } = {}
) {
  const buf = Buffer.isBuffer(contentBytes) ? contentBytes : Buffer.from(String(contentBytes ?? ''), 'utf8');
  const sha256 = sha256Buf(buf);
  const base = {
    skillId: skill?.skillId || 'unknown',
    source: skill?.source || 'global',
    trustLevel: skill?.trustLevel || 'advisory',
    sha256,
    totalBytes: buf.byteLength,
  };
  if (buf.byteLength <= inlineBudgetBytes) {
    return { ...base, text: buf.toString('utf8'), truncated: false };
  }

  const blobSha256 = persistSkillBlob(blobStore, buf);
  const safePreviewLimit = Math.max(64, Math.min(spillPreviewBytes, buf.byteLength));
  const utf8Slice = sliceUtf8Boundary(buf, safePreviewLimit);
  const lastNl = utf8Slice.lastIndexOf(0x0a);
  const cutBuf = lastNl > 256 ? utf8Slice.subarray(0, lastNl) : (lastNl > 0 && safePreviewLimit <= 256 ? utf8Slice.subarray(0, lastNl) : utf8Slice);

  return {
    ...base,
    text: cutBuf.toString('utf8'),
    truncated: true,
    artifactRef: blobSha256,
    artifactMeta: { mediaType: 'text/markdown', bytes: buf.byteLength },
  };
}

export function prepareSkillBundlePayloads(
  items,
  blobStore,
  { inlineBudgetBytes = SKILL_INLINE_BUDGET_BYTES, spillPreviewBytes = SKILL_SPILL_PREVIEW_BYTES } = {}
) {
  let remaining = inlineBudgetBytes;
  const out = [];
  for (const item of Array.isArray(items) ? items : []) {
    const buf = Buffer.isBuffer(item?.bytes) ? item.bytes : Buffer.from(String(item?.bytes ?? ''), 'utf8');
    const budget = buf.byteLength <= remaining ? remaining : 0;
    const payload = prepareSkillPayload(item?.skill, buf, blobStore, {
      inlineBudgetBytes: budget,
      spillPreviewBytes: Math.min(spillPreviewBytes, Math.max(256, remaining || spillPreviewBytes)),
    });
    if (!payload.truncated) remaining = Math.max(0, remaining - buf.byteLength);
    out.push(payload);
  }
  return out;
}
