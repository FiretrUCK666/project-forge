// Read-only local workspace probe: Git common-dir detection, manifest ecosystem survey,
// candidate script discovery, and safe verification slot suggestions (zero repo writes).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { buildSanitizedEnv } from './sandbox-contract.mjs';

const STATIC_MANIFEST_TABLE = Object.freeze([
  ['package.json', 'node', true], ['deno.json', 'deno', true], ['composer.json', 'php', true],
  ['Cargo.toml', 'rust', false], ['pyproject.toml', 'python', false], ['go.mod', 'go', false],
  ['Makefile', 'make', false], ['pom.xml', 'java', false], ['build.gradle', 'java', false],
  ['Gemfile', 'ruby', false], ['Package.swift', 'swift', false], ['mix.exs', 'elixir', false],
  ['pubspec.yaml', 'dart', false], ['CMakeLists.txt', 'cpp', false],
].map(([file, ecosystem, json]) => ({ file, ecosystem, json })));
const SLOT_KEYS = new Set(['test', 'lint', 'build', 'typecheck', 'e2e']);

export function runGitReadOnly(cwd, args) {
  try {
    return execFileSync('git', args, { cwd, env: buildSanitizedEnv(process.env), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000 }).trim();
  } catch { return null; }
}

export function probeManifestsReadOnly(rootDir) {
  const ecosystems = [], candidateScripts = [];
  for (const entry of STATIC_MANIFEST_TABLE) {
    const fullPath = path.join(rootDir, entry.file);
    if (!fs.existsSync(fullPath)) continue;
    ecosystems.push(entry.ecosystem);
    if (!entry.json) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      const scripts = parsed && typeof parsed === 'object' ? (parsed.scripts || parsed.tasks || null) : null;
      if (scripts && typeof scripts === 'object') {
        for (const name of Object.keys(scripts)) {
          if (typeof scripts[name] === 'string') candidateScripts.push({ source: entry.file, name, command: scripts[name] });
        }
      }
    } catch {}
  }
  return { ecosystems, candidateScripts };
}

function buildSuggestedSlots(candidateScripts) {
  const slots = {};
  for (const s of candidateScripts) {
    if (!SLOT_KEYS.has(s.name) || Object.hasOwn(slots, s.name)) continue;
    if (s.source === 'package.json') slots[s.name] = s.name === 'test' ? 'npm test' : `npm run ${s.name}`;
    else if (s.source === 'deno.json') slots[s.name] = s.name === 'test' ? 'deno test' : `deno task ${s.name}`;
    else if (s.source === 'composer.json') slots[s.name] = s.name === 'test' ? 'composer test' : `composer run ${s.name}`;
  }
  return slots;
}

export function probeWorkspaceDir(dirPath) {
  const raw = typeof dirPath === 'string' ? dirPath.trim() : '';
  if (!raw) return { ok: false, error: 'Target directory path is required', rootRealpath: '', name: '', isGitRepo: false, gitCommonDirRealpath: null, ecosystems: [], candidateScripts: [], suggestedSlots: {} };
  const target = path.resolve(raw);
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
    return { ok: false, error: `Target directory does not exist: ${target}`, rootRealpath: target, name: path.basename(target), isGitRepo: false, gitCommonDirRealpath: null, ecosystems: [], candidateScripts: [], suggestedSlots: {} };
  }
  const rootRealpath = fs.realpathSync(target);
  const gitCommonRaw = runGitReadOnly(rootRealpath, ['rev-parse', '--git-common-dir']);
  const isGitRepo = Boolean(gitCommonRaw);
  let gitCommonDirRealpath = null;
  if (gitCommonRaw) {
    const resolvedGit = path.resolve(rootRealpath, gitCommonRaw);
    gitCommonDirRealpath = fs.existsSync(resolvedGit) ? fs.realpathSync(resolvedGit) : resolvedGit;
  }
  const { ecosystems, candidateScripts } = probeManifestsReadOnly(rootRealpath);
  return { ok: true, rootRealpath, name: path.basename(rootRealpath) || 'workspace', isGitRepo, gitCommonDirRealpath, ecosystems, candidateScripts, suggestedSlots: buildSuggestedSlots(candidateScripts) };
}

export function resolveAttachedWorkspaceId(store, targetPath) {
  if (!store?.db || typeof targetPath !== 'string' || !targetPath.trim()) return null;
  let realTarget;
  try { realTarget = fs.realpathSync(targetPath.trim()); } catch { realTarget = path.resolve(targetPath.trim()); }
  const norm = (p) => { const s = String(p || ''); const t = s.length > 1 && s.endsWith(path.sep) ? s.slice(0, -1) : s; return process.platform === 'win32' ? t.toLowerCase() : t; };
  const rows = store.db.prepare('SELECT workspace_id, root_realpath, git_common_dir_realpath FROM workspace_roots').all();
  const targetNorm = norm(realTarget);
  for (const r of rows) if (norm(r.root_realpath) === targetNorm) return { workspaceId: r.workspace_id, matchedRoot: r.root_realpath, matchKind: 'exact' };
  let best = null;
  for (const r of rows) {
    const rNorm = norm(r.root_realpath);
    if (!rNorm) continue;
    const prefix = rNorm.endsWith(path.sep) ? rNorm : `${rNorm}${path.sep}`;
    if (targetNorm.startsWith(prefix) && (!best || rNorm.length > best.len)) best = { workspaceId: r.workspace_id, matchedRoot: r.root_realpath, len: rNorm.length };
  }
  if (best) return { workspaceId: best.workspaceId, matchedRoot: best.matchedRoot, matchKind: 'subdirectory' };
  if (fs.existsSync(realTarget)) {
    const startDir = fs.statSync(realTarget).isDirectory() ? realTarget : path.dirname(realTarget);
    const gcdRaw = runGitReadOnly(startDir, ['rev-parse', '--git-common-dir']);
    if (gcdRaw) {
      const resolvedGcd = path.resolve(startDir, gcdRaw);
      const gcdNorm = norm(fs.existsSync(resolvedGcd) ? fs.realpathSync(resolvedGcd) : resolvedGcd);
      for (const r of rows) if (r.git_common_dir_realpath && norm(r.git_common_dir_realpath) === gcdNorm) return { workspaceId: r.workspace_id, matchedRoot: r.root_realpath, matchKind: 'worktree' };
    }
  }
  return null;
}
