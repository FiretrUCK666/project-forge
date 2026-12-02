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
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const EXIT = Object.freeze({ OK: 0, ACTION: 1, USAGE: 2, FACT: 3, HUMAN: 4 })

export const VENDORED_SCRIPT_ROUTES = Object.freeze({
  flow: 'dev-flow/scripts/flow.mjs',
  'dev-flow': 'dev-flow/scripts/flow.mjs',
  'doc-plan': 'dev-plan/scripts/doc-plan.mjs',
  'dev-plan': 'dev-plan/scripts/doc-plan.mjs',
  'edit-gate': 'dev-edit/scripts/edit-gate.mjs',
  'dev-edit': 'dev-edit/scripts/edit-gate.mjs',
  'review-pack': 'dev-review/scripts/review-pack.mjs',
  'dev-review': 'dev-review/scripts/review-pack.mjs',
  'govern-audit': 'dev-govern/scripts/govern-audit.mjs',
  'dev-govern': 'dev-govern/scripts/govern-audit.mjs',
  'verify-tools': 'dev-verify-tools/scripts/verify-tools.mjs',
  'dev-verify-tools': 'dev-verify-tools/scripts/verify-tools.mjs',
  iterate: 'dev-iterate/scripts/iterate.mjs',
  'dev-iterate': 'dev-iterate/scripts/iterate.mjs',
  'repo-map': 'dev-explore/scripts/repo-map.mjs',
  'doc-locate': 'dev-explore/scripts/doc-locate.mjs',
})

function isMacJunk(name) {
  return name === '.DS_Store' || name === '__MACOSX' || name.startsWith('._')
}

function normalizedBufSha256(buf) {
  const head = buf.length > 4096 ? buf.subarray(0, 4096) : buf
  const payload = !head.includes(0) && buf.includes(13)
    ? Buffer.from(buf.toString('latin1').replace(/\r\n/g, '\n'), 'latin1')
    : buf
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
      if (e.isDirectory()) stack.push(full)
      else if (e.isFile()) {
        const rel = relative(rootDir, full).replace(/\\/g, '/')
        entries.push([rel, normalizedBufSha256(readFileSync(full))])
      }
    }
  }
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  const hash = createHash('sha256')
  for (const [rel, sha] of entries) hash.update(`${rel}\0${sha}\n`, 'utf8')
  return hash.digest('hex')
}

function readManifestSafe(skillsDir) {
  const p = join(skillsDir, '.pf-manifest.json')
  if (!existsSync(p)) return null
  try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return null }
}

export function resolveRuntimeDir(targetRel, { skillsDir = HERE, env = process.env } = {}) {
  // Level 1: vendored in-tree runtime
  if (existsSync(join(skillsDir, targetRel))) {
    return { ok: true, level: 'vendored', runtimeDir: skillsDir }
  }
  const manifest = readManifestSafe(skillsDir)
  const runtimeVersion = String(manifest?.runtimeVersion || manifest?.forgeVersion || '').trim()
  const expectedSha = String(manifest?.runtimeSha256 || '').trim().toLowerCase()

  // Level 2: explicit PF_RUNTIME_DIR -> Level 3: global locked version cache
  const envDir = String(env?.PF_RUNTIME_DIR ?? '').trim()
  const cacheBase = String(env?.PF_RUNTIME_CACHE_DIR ?? '').trim()
    || join(resolve(String(env?.HOME || env?.USERPROFILE || '').trim() || homedir()), '.project-forge', 'runtimes')
  const cacheDir = runtimeVersion ? join(cacheBase, runtimeVersion.replace(/[^A-Za-z0-9._-]/g, '_')) : ''
  const candidates = [
    ...(envDir ? [{ level: 'env', dir: resolve(envDir) }] : []),
    ...(cacheDir ? [{ level: 'cache', dir: resolve(cacheDir) }] : []),
  ]

  const matched = candidates.find((c) => existsSync(join(c.dir, targetRel)))
  if (!matched) {
    return {
      ok: false,
      code: 'BLOCKED_RUNTIME_MISSING',
      exitCode: EXIT.FACT,
      reason: `BLOCKED_RUNTIME_MISSING: 未找到离线锁版本运行时（期望版本 ${runtimeVersion || 'unknown'}，已查 vendored -> PF_RUNTIME_DIR -> ${cacheDir || '~/.project-forge/runtimes/<version>'}；离线模式严禁联网下载）。请设置 PF_RUNTIME_DIR 或重新运行离线 equip.mjs 同步缓存。`,
    }
  }
  if (expectedSha) {
    const actualSha = computeDirTreeSha256(matched.dir)
    if (actualSha !== expectedSha) {
      return {
        ok: false,
        code: 'BLOCKED_RUNTIME_SHA_MISMATCH',
        exitCode: EXIT.FACT,
        reason: `BLOCKED_RUNTIME_SHA_MISMATCH: 外部运行时目录 ${matched.dir} SHA-256 校验失败（期望 ${expectedSha.slice(0, 12)}，实际 ${actualSha.slice(0, 12)}；拒绝执行且绝不联网）。请重新运行离线 equip.mjs 恢复受信任缓存或切 --vendor。`,
      }
    }
  }
  return { ok: true, level: matched.level, runtimeDir: matched.dir }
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
      '用法：node ".agents/skills/pf-run.mjs" <guard|flow|doc-plan|edit-gate|review-pack|govern-audit|verify-tools|iterate> [参数...]',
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
    const { runGuardCli } = await import(pathToFileURL(join(rt.runtimeDir, 'lib/guard-check.mjs')).href)
    return runGuardCli(rest, { cwd, env, stdinText: readStdinIfPiped(stage) })
  }
  const relScript = VENDORED_SCRIPT_ROUTES[cmd]
  if (!relScript) {
    process.stderr.write(`未知路由目标：${cmd}（可用：guard, ${Object.keys(VENDORED_SCRIPT_ROUTES).join(', ')}）\n`)
    return EXIT.USAGE
  }
  const rt = resolveRuntimeDir(relScript, { skillsDir, env })
  if (!rt.ok) return emitRuntimeError(rt, wantsJson)
  const res = spawnSync(process.execPath, [join(rt.runtimeDir, relScript), ...rest], { cwd, env, stdio: 'inherit', windowsHide: true })
  return res.status ?? EXIT.ACTION
}

const isEntry = process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])
if (isEntry) {
  dispatchPfRun(process.argv.slice(2)).then((code) => { process.exitCode = code })
}
