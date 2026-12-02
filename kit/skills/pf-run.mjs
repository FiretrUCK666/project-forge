#!/usr/bin/env node
/**
 * pf-run.mjs —— 套件独立薄路由入口：3 级确定性运行时定位 + SHA-256 离线验真 + guard/脚本转发。
 *
 * 严格零第三方依赖且仅静态导入 `node:*`（在 `thin-runtime` 目标仓无 `.agents/skills/lib/` 时可独立运行）：
 *   Level 1: `vendored`（目标仓内 `.agents/skills/<relScript>`）
 *   Level 2: `PF_RUNTIME_DIR`（显式离线运行时目录 + SHA-256 校验）
 *   Level 3: 全局锁版本缓存 `~/.project-forge/runtimes/<runtimeVersion>/`（+ SHA-256 校验）
 * 缺失或校验失败绝不联网，fail-closed 返回 `EXIT.FACT`（`3`）与离线修复指引。
 */

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const EXIT = Object.freeze({ OK: 0, ACTION: 1, USAGE: 2, FACT: 3, HUMAN: 4 })
const SHA256_HEX_RE = /^[0-9a-f]{64}$/
const SAFE_RUNTIME_VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

export const VENDORED_SCRIPT_ROUTES = Object.freeze({
  flow: 'dev-flow/scripts/flow.mjs', 'dev-flow': 'dev-flow/scripts/flow.mjs',
  plan: 'dev-plan/scripts/doc-plan.mjs', 'doc-plan': 'dev-plan/scripts/doc-plan.mjs', 'dev-plan': 'dev-plan/scripts/doc-plan.mjs',
  edit: 'dev-edit/scripts/edit-gate.mjs', 'edit-gate': 'dev-edit/scripts/edit-gate.mjs', 'dev-edit': 'dev-edit/scripts/edit-gate.mjs',
  review: 'dev-review/scripts/review-pack.mjs', 'review-pack': 'dev-review/scripts/review-pack.mjs', 'dev-review': 'dev-review/scripts/review-pack.mjs',
  govern: 'dev-govern/scripts/govern-audit.mjs', 'govern-audit': 'dev-govern/scripts/govern-audit.mjs', 'dev-govern': 'dev-govern/scripts/govern-audit.mjs',
  'verify-tools': 'dev-verify-tools/scripts/verify-tools.mjs', 'dev-verify-tools': 'dev-verify-tools/scripts/verify-tools.mjs',
  iterate: 'dev-iterate/scripts/iterate.mjs', 'dev-iterate': 'dev-iterate/scripts/iterate.mjs',
  explore: 'dev-explore/scripts/repo-map.mjs', 'repo-map': 'dev-explore/scripts/repo-map.mjs',
  locate: 'dev-explore/scripts/doc-locate.mjs', 'doc-locate': 'dev-explore/scripts/doc-locate.mjs',
})

const failFact = (code, reason) => ({ ok: false, code, exitCode: EXIT.FACT, reason })
const safeRealpath = (p) => { try { return realpathSync(p) } catch { return resolve(p) } }
const isMacJunk = (n) => n === '.DS_Store' || n === '__MACOSX' || n.startsWith('._')
const isValidRuntimeVersion = (raw) => {
  const s = String(raw ?? '').trim()
  return Boolean(s && s !== '.' && s !== '..' && !s.includes('..') && !/[/\\\0]/.test(s) && SAFE_RUNTIME_VERSION_RE.test(s))
}

function normalizedBufSha256(buf) {
  const head = buf.length > 4096 ? buf.subarray(0, 4096) : buf
  const payload = !head.includes(0) && buf.includes(13) ? Buffer.from(buf.toString('latin1').replace(/\r\n/g, '\n'), 'latin1') : buf
  return createHash('sha256').update(payload).digest('hex')
}

function computeDirTreeSha256(rootDir) {
  const entries = []
  const stack = [resolve(rootDir)]
  while (stack.length > 0) {
    const cur = stack.pop()
    let items = []
    try { items = readdirSync(cur, { withFileTypes: true }) } catch { continue }
    for (const e of items) {
      if (isMacJunk(e.name) || e.name.startsWith('.')) continue
      const full = join(cur, e.name)
      let isSym = e.isSymbolicLink()
      if (!isSym) { try { isSym = lstatSync(full).isSymbolicLink() } catch { isSym = false } }
      if (isSym) return { ok: false, symlink: full }
      if (e.isDirectory()) stack.push(full)
      else if (e.isFile()) entries.push([relative(rootDir, full).replace(/\\/g, '/'), normalizedBufSha256(readFileSync(full))])
    }
  }
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  const hash = createHash('sha256')
  for (const [rel, sha] of entries) hash.update(`${rel}\0${sha}\n`, 'utf8')
  return { ok: true, sha256: hash.digest('hex') }
}

function assertTargetInsideRuntime(runtimeDir, targetRel) {
  const targetJoin = join(runtimeDir, targetRel)
  try {
    if (lstatSync(targetJoin).isSymbolicLink()) return failFact('BLOCKED_RUNTIME_SHA_MISMATCH', `BLOCKED_RUNTIME_SHA_MISMATCH: 目标运行时脚本为非法符号链接：${targetJoin}`)
  } catch { /* checked before */ }
  const rootReal = safeRealpath(runtimeDir)
  const targetReal = safeRealpath(targetJoin)
  const rel = relative(rootReal, targetReal)
  if (!rel || rel === '.' || rel.startsWith('..') || isAbsolute(rel)) {
    return failFact('BLOCKED_RUNTIME_SHA_MISMATCH', `BLOCKED_RUNTIME_SHA_MISMATCH: 目标脚本真实路径逃逸运行时根目录（${targetReal}）。`)
  }
  return { ok: true, path: targetReal }
}

function readManifestSafe(skillsDir) {
  const p = join(skillsDir, '.pf-manifest.json')
  if (!existsSync(p)) return null
  try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null }
}

export function resolveRuntimeDir(targetRel, { skillsDir = HERE, env = process.env } = {}) {
  if (existsSync(join(skillsDir, targetRel))) {
    const inside = assertTargetInsideRuntime(skillsDir, targetRel)
    return inside.ok ? { ok: true, level: 'vendored', runtimeDir: skillsDir, targetPath: inside.path } : inside
  }
  const manifest = readManifestSafe(skillsDir)
  const runtimeVersion = String(manifest?.runtimeVersion ?? manifest?.forgeVersion ?? '').trim()
  if (runtimeVersion && !isValidRuntimeVersion(runtimeVersion)) {
    return failFact('BLOCKED_RUNTIME_SHA_MISMATCH', `BLOCKED_RUNTIME_SHA_MISMATCH: .pf-manifest.json 含非法 runtimeVersion「${runtimeVersion}」（禁止路径穿越或分隔符）。`)
  }
  const expectedSha = String(manifest?.runtimeSha256 || '').trim().toLowerCase()
  const envDir = String(env?.PF_RUNTIME_DIR ?? '').trim()
  const cacheBase = resolve(String(env?.PF_RUNTIME_CACHE_DIR ?? '').trim() || join(resolve(String(env?.HOME || env?.USERPROFILE || '').trim() || homedir()), '.project-forge', 'runtimes'))
  let cacheDir = ''
  if (runtimeVersion) {
    const candidate = resolve(cacheBase, runtimeVersion)
    const relCache = relative(cacheBase, candidate)
    if (!relCache || relCache === '.' || relCache.startsWith('..') || isAbsolute(relCache)) {
      return failFact('BLOCKED_RUNTIME_SHA_MISMATCH', `BLOCKED_RUNTIME_SHA_MISMATCH: runtimeVersion「${runtimeVersion}」解析越出缓存根目录。`)
    }
    cacheDir = candidate
  }
  const candidates = [...(envDir ? [{ level: 'env', dir: resolve(envDir) }] : []), ...(cacheDir ? [{ level: 'cache', dir: cacheDir }] : [])]
  const matched = candidates.find((c) => existsSync(join(c.dir, targetRel)))
  if (!matched) {
    return failFact('BLOCKED_RUNTIME_MISSING', `BLOCKED_RUNTIME_MISSING: 未找到离线锁版本运行时（版本 ${runtimeVersion || 'unknown'}，已查 vendored -> PF_RUNTIME_DIR -> ${cacheDir || '~/.project-forge/runtimes/<version>'}；严禁联网）。请设 PF_RUNTIME_DIR 或运行离线 equip.mjs。`)
  }
  if (!SHA256_HEX_RE.test(expectedSha)) {
    return failFact('BLOCKED_RUNTIME_SHA_MISMATCH', `BLOCKED_RUNTIME_SHA_MISMATCH: .pf-manifest.json 缺少合法 64 位十六进制 runtimeSha256（拒绝执行未锁校验和的外部运行时 ${matched.dir}）。`)
  }
  const treeRes = computeDirTreeSha256(matched.dir)
  if (!treeRes.ok) return failFact('BLOCKED_RUNTIME_SHA_MISMATCH', `BLOCKED_RUNTIME_SHA_MISMATCH: 外部运行时目录含非法符号链接（拒绝执行）：${treeRes.symlink}`)
  if (treeRes.sha256 !== expectedSha) {
    return failFact('BLOCKED_RUNTIME_SHA_MISMATCH', `BLOCKED_RUNTIME_SHA_MISMATCH: 外部运行时 ${matched.dir} SHA-256 校验失败（期望 ${expectedSha.slice(0, 12)}，实际 ${treeRes.sha256.slice(0, 12)}；严禁联网）。`)
  }
  const inside = assertTargetInsideRuntime(matched.dir, targetRel)
  return inside.ok ? { ok: true, level: matched.level, runtimeDir: matched.dir, targetPath: inside.path } : inside
}

function readStdinIfPiped(stage) {
  if (stage !== 'pre-push' || process.stdin.isTTY) return ''
  try { return readFileSync(0, 'utf8') } catch { return '' }
}

function emitRuntimeError(rt, wantsJson) {
  if (wantsJson) {
    process.stdout.write(`${JSON.stringify({ ok: false, status: 'BLOCKED', code: rt.code, exitCode: rt.exitCode, reason: rt.reason }, null, 2)}\n`)
  }
  process.stderr.write(`${rt.reason}\n`)
  return rt.exitCode
}

export async function dispatchPfRun(argv = process.argv.slice(2), { cwd = process.cwd(), env = process.env, skillsDir = HERE } = {}) {
  const [cmd, ...rest] = argv
  if (!cmd || cmd === '--help' || cmd === '-h') {
    process.stdout.write([
      '用法：node ".agents/skills/pf-run.mjs" <guard|orient|flow|plan|edit|review|govern|explore|locate|verify-tools|iterate> [参数...]',
      '',
      '  解析顺序：vendored -> PF_RUNTIME_DIR -> ~/.project-forge/runtimes/<version>（离线 SHA-256 强制验真）',
      '',
    ].join('\n'))
    return EXIT.OK
  }
  const wantsJson = rest.includes('--json')
  if (cmd === 'guard') {
    const rt = resolveRuntimeDir('lib/guard-check.mjs', { skillsDir, env })
    if (!rt.ok) return emitRuntimeError(rt, wantsJson)
    const stageIdx = rest.findIndex((a) => a === '--stage' || a.startsWith('--stage='))
    const stage = stageIdx >= 0
      ? (rest[stageIdx].startsWith('--stage=') ? rest[stageIdx].slice('--stage='.length) : (rest[stageIdx + 1] ?? ''))
      : ''
    const { runGuardCli } = await import(pathToFileURL(rt.targetPath || join(rt.runtimeDir, 'lib/guard-check.mjs')).href)
    return runGuardCli(rest, { cwd, env, stdinText: readStdinIfPiped(stage) })
  }
  if (cmd === 'orient') {
    const rt = resolveRuntimeDir(VENDORED_SCRIPT_ROUTES.flow, { skillsDir, env })
    if (!rt.ok) return emitRuntimeError(rt, wantsJson)
    const res = spawnSync(process.execPath, [rt.targetPath || join(rt.runtimeDir, VENDORED_SCRIPT_ROUTES.flow), 'orient', ...rest], { cwd, env, stdio: 'inherit', windowsHide: true })
    return res.status ?? EXIT.ACTION
  }
  const relScript = VENDORED_SCRIPT_ROUTES[cmd]
  if (!relScript) {
    process.stderr.write(`未知路由目标：${cmd}（可用：guard, orient, ${Object.keys(VENDORED_SCRIPT_ROUTES).join(', ')}）\n`)
    return EXIT.USAGE
  }
  const rt = resolveRuntimeDir(relScript, { skillsDir, env })
  if (!rt.ok) return emitRuntimeError(rt, wantsJson)
  const res = spawnSync(process.execPath, [rt.targetPath || join(rt.runtimeDir, relScript), ...rest], { cwd, env, stdio: 'inherit', windowsHide: true })
  return res.status ?? EXIT.ACTION
}

const normEntry = (p) => (process.platform === 'win32' ? safeRealpath(p).toLowerCase() : safeRealpath(p))
const isEntry = Boolean(process.argv[1]) && normEntry(fileURLToPath(import.meta.url)) === normEntry(process.argv[1])
if (isEntry) {
  dispatchPfRun(process.argv.slice(2)).then((code) => { process.exitCode = code })
}
