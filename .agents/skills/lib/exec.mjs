/**
 * exec.mjs —— 跨平台无弹窗安全子进程执行、Windows `.cmd`/`.bat` 解析、
 * POSIX 可执行位探测与进程树超时强杀原语。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），供 `git.mjs`、`platform-probe.mjs` 等套件共享。
 */

import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  accessSync, closeSync, constants, existsSync, mkdirSync, openSync,
  readFileSync, statSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'

import { EXIT } from './exit-codes.mjs'

const WIN_CMD_BATCH_EXT_RE = /\.(?:cmd|bat)$/i
const WIN_GIT_WRAPPER_RE = /[\\/]cmd[\\/]git\.exe$/i
const SAFE_BARE_ARG_RE = /^[A-Za-z0-9_./:=+-]+$/
const UNSAFE_WIN_BATCH_ARG_RE = /[\r\n\0&|<>^%!"]/
const WIN_NODE_PKG_MGR_ENTRIES = Object.freeze({
  'npm.cmd': Object.freeze(['node_modules/npm/bin/npm-cli.js']),
  'npx.cmd': Object.freeze(['node_modules/npm/bin/npx-cli.js']),
  'pnpm.cmd': Object.freeze(['node_modules/pnpm/bin/pnpm.cjs', 'node_modules/corepack/dist/pnpm.js', '../pnpm/bin/pnpm.cjs']),
  'yarn.cmd': Object.freeze(['node_modules/yarn/bin/yarn.js', 'node_modules/corepack/dist/yarn.js', '../yarn/bin/yarn.js']),
})
const resolveCache = new Map()
const MAX_CACHE_ENTRIES = 128

/** 构造全平台防交互弹窗子进程环境变量。 */
export function buildNonInteractiveEnv(baseEnv = process.env, extra = {}) {
  return {
    ...baseEnv,
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: '',
    SSH_ASKPASS: '',
    SSH_ASKPASS_REQUIRE: 'never',
    GCM_INTERACTIVE: 'never',
    GH_PROMPT_DISABLED: '1',
    GIT_EDITOR: 'true',
    GIT_SEQUENCE_EDITOR: 'true',
    ...extra,
  }
}

function isExecutableFilePosix(filePath) {
  try {
    const st = statSync(filePath)
    if (!st.isFile()) return false
    accessSync(filePath, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function isRegularFile(filePath) {
  try {
    return statSync(filePath).isFile()
  } catch {
    return false
  }
}

function winPathExts(env) {
  const raw = env?.PATHEXT || process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD'
  const list = raw.split(';').map((s) => s.trim()).filter(Boolean)
  for (const fallback of ['.exe', '.cmd', '.bat', '.com']) {
    if (!list.some((e) => e.toLowerCase() === fallback)) list.push(fallback)
  }
  return list
}

function probeWinCandidate(basePath, exts) {
  if (extname(basePath) && isRegularFile(basePath)) {
    return { path: basePath, isBatch: WIN_CMD_BATCH_EXT_RE.test(basePath) }
  }
  for (const ext of exts) {
    const candidate = `${basePath}${ext}`
    if (isRegularFile(candidate)) {
      return { path: candidate, isBatch: WIN_CMD_BATCH_EXT_RE.test(candidate) }
    }
  }
  if (isRegularFile(basePath)) {
    return { path: basePath, isBatch: WIN_CMD_BATCH_EXT_RE.test(basePath) }
  }
  return null
}

function unwrapWinGitWrapper(found) {
  if (!found || found.isBatch || !WIN_GIT_WRAPPER_RE.test(found.path)) return found
  const gitRoot = dirname(dirname(found.path))
  for (const arch of ['mingw64', 'clangarm64', 'mingw32']) {
    const archDir = join(gitRoot, arch)
    const realGit = join(archDir, 'bin', 'git.exe')
    if (isRegularFile(realGit)) {
      const extraDirs = [
        join(archDir, 'libexec', 'git-core'),
        join(archDir, 'bin'),
        join(gitRoot, 'usr', 'bin'),
      ].filter((d) => existsSync(d))
      return {
        path: realGit,
        isBatch: false,
        extraPathPrefix: extraDirs.join(';'),
        extraEnv: { PLINK_PROTOCOL: 'ssh' },
      }
    }
  }
  return found
}

function applyResolvedWinEnv(env, resolved) {
  if (!resolved?.extraPathPrefix && !resolved?.extraEnv) return env
  const next = { ...env }
  if (resolved.extraEnv) {
    for (const [k, v] of Object.entries(resolved.extraEnv)) {
      if (next[k] === undefined) next[k] = v
    }
  }
  if (resolved.extraPathPrefix) {
    const pathKey = 'PATH' in next ? 'PATH' : ('Path' in next ? 'Path' : 'PATH')
    const cur = String(next[pathKey] ?? '')
    const lowerCur = cur.toLowerCase()
    const firstPrefix = resolved.extraPathPrefix.split(';')[0]?.toLowerCase() ?? ''
    if (!firstPrefix || !lowerCur.includes(firstPrefix)) {
      next[pathKey] = cur ? `${resolved.extraPathPrefix};${cur}` : resolved.extraPathPrefix
    }
  }
  return next
}

/**
 * 解析命令真实可执行路径，兼容 Windows `.cmd`/`.bat` shim、Git-for-Windows 包装器直通
 * 与 POSIX `+x` 权限校验。找不到可执行目标返回 `null`（交由系统返回精确的 `ENOENT` / `EACCES`）。
 */
export function resolveExecutable(cmd, { cwd, env = process.env } = {}) {
  const name = String(cmd ?? '').trim()
  if (!name) return null
  const hasSep = name.includes('/') || name.includes('\\')

  if (process.platform === 'win32') {
    const exts = winPathExts(env)
    if (hasSep) {
      const abs = resolve(cwd || process.cwd(), name)
      return unwrapWinGitWrapper(probeWinCandidate(abs, exts))
    }
    const pathVal = env?.PATH ?? env?.Path ?? process.env.PATH ?? process.env.Path ?? ''
    const cacheKey = `win\0${pathVal}\0${exts.join(';')}\0${name}`
    if (resolveCache.has(cacheKey)) return resolveCache.get(cacheKey)

    let found = null
    for (const dir of pathVal.split(';')) {
      const cleanDir = dir.trim().replace(/^"+|"+$/g, '')
      if (!cleanDir) continue
      found = probeWinCandidate(join(cleanDir, name), exts)
      if (found) break
    }
    found = unwrapWinGitWrapper(found)
    if (resolveCache.size >= MAX_CACHE_ENTRIES) resolveCache.clear()
    resolveCache.set(cacheKey, found)
    return found
  }

  if (hasSep) {
    const abs = resolve(cwd || process.cwd(), name)
    return isExecutableFilePosix(abs) ? { path: abs, isBatch: false } : null
  }

  const pathVal = env?.PATH ?? process.env.PATH ?? ''
  const cacheKey = `posix\0${pathVal}\0${name}`
  if (resolveCache.has(cacheKey)) return resolveCache.get(cacheKey)

  let found = null
  for (const dir of pathVal.split(':')) {
    const cleanDir = dir.trim()
    if (!cleanDir) continue
    const candidate = join(cleanDir, name)
    if (isExecutableFilePosix(candidate)) {
      found = { path: candidate, isBatch: false }
      break
    }
  }
  if (resolveCache.size >= MAX_CACHE_ENTRIES) resolveCache.clear()
  resolveCache.set(cacheKey, found)
  return found
}

function quoteForCmdArg(arg) {
  const s = String(arg ?? '').replace(/[\r\n\0]+/g, ' ')
  if (s.length > 0 && SAFE_BARE_ARG_RE.test(s)) return s
  // 转义双引号内部前置反斜杠（Windows CommandLineToArgvW + cmd /s /c 规范）
  const escaped = s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')
  return `"${escaped}"`
}

function buildWindowsCmdLine(filePath, args) {
  const quotedExe = `"${String(filePath).replace(/"/g, '')}"`
  const quotedArgs = (args ?? []).map(quoteForCmdArg)
  const inner = quotedArgs.length > 0 ? `${quotedExe} ${quotedArgs.join(' ')}` : quotedExe
  return `"${inner}"`
}

/**
 * 判断当前运行环境是否可安全使用 `detached: true`：
 * macOS Node < 20（libuv < 1.45）下 `detached: true` 会退回多线程裸 `fork()` 并触发 malloc/dyld 锁死锁；
 * Windows 走 `taskkill /T /F` 无需 `detached`。
 */
export function supportsSafeDetachedSpawn({
  platform = process.platform,
  nodeVersion = process.versions?.node,
} = {}) {
  if (platform === 'win32') return false
  const nodeMajor = Number(String(nodeVersion ?? '').split('.')[0]) || 0
  if (platform === 'darwin' && nodeMajor > 0 && nodeMajor < 20) return false
  return true
}

/** 超时或异常时按平台终止整个子进程树（仅以进程组启动时发 -pgid），防止孤儿进程驻留或误伤无关 pgid。 */
export function killProcessTree(child, useProcessGroup = true) {
  if (!child || !child.pid) return
  if (process.platform === 'win32') {
    execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {
      try { child.kill() } catch { /* 已退出 */ }
    })
    return
  }
  const terminate = (sig) => {
    if (useProcessGroup) {
      try {
        process.kill(-child.pid, sig)
        return
      } catch { /* fallback to direct child kill */ }
    }
    try { child.kill(sig) } catch { /* 已退出 */ }
  }
  terminate('SIGTERM')
  const killTimer = setTimeout(() => terminate('SIGKILL'), 300)
  if (typeof killTimer.unref === 'function') killTimer.unref()
}

/**
 * 第一层 CVE-2024-27980 防护：对常见 Node 包管理器 `.cmd` 静态解析官方 JS CLI 入口，
 * 直接以 `process.execPath`（node）执行，彻底绕开 `cmd.exe` 二次解释。
 */
export function resolveNodePkgManagerJsEntry(batchPath) {
  const base = basename(String(batchPath ?? '')).toLowerCase()
  const candidates = WIN_NODE_PKG_MGR_ENTRIES[base]
  if (!candidates) return null
  const dir = dirname(batchPath)
  for (const rel of candidates) {
    const abs = resolve(dir, rel)
    if (isRegularFile(abs)) return abs
  }
  try {
    const head = readFileSync(batchPath, 'utf8').slice(0, 4096)
    const m = /%(?:~dp0|dp0%)\\?([^\r\n"']+\.(?:c?js|mjs))/i.exec(head)
    if (m) {
      const abs = resolve(dir, m[1].replace(/\\/g, '/'))
      if (isRegularFile(abs)) return abs
    }
  } catch { /* ignore unreadable batch */ }
  return null
}

/**
 * 第二层 CVE-2024-27980 防护：其余 `.cmd`/`.bat` 放行含空格/括号合法路径与常规垫片参数，
 * 严格拦截批处理命令拼接、变量展开、控制字符与闭合引号的嵌入式双引号。
 */
export function validateWinBatchArgs(args = []) {
  for (let i = 0; i < (args ?? []).length; i += 1) {
    const raw = String(args[i] ?? '')
    if (UNSAFE_WIN_BATCH_ARG_RE.test(raw)) {
      const err = new Error(`BLOCKED_UNSAFE_WIN_BATCH_ARG: Windows 批处理参数包含禁止的命令拼接/元字符（arg[${i}]）`)
      err.code = 'BLOCKED_UNSAFE_WIN_BATCH_ARG'
      err.blockedCode = 'BLOCKED_UNSAFE_WIN_BATCH_ARG'
      err.exitCode = EXIT.USAGE
      throw err
    }
  }
}

/**
 * 按平台解析外部命令调用参数（Windows 包管理器 `.cmd` 优先直调 node，其余 `.cmd`/`.bat`
 * 经元字符拦截后转 `cmd.exe /d /s /c`；Git-for-Windows 包装器直通真实二进制减少双重进程开销）。
 */
export function prepareExecInvocation(cmd, args = [], { cwd, env = process.env, platform = process.platform } = {}) {
  if (platform !== 'win32') {
    return { cmd, args, env, windowsVerbatimArguments: false }
  }
  let resolved = process.platform === 'win32' ? resolveExecutable(cmd, { cwd, env }) : null
  if (!resolved && (String(cmd ?? '').includes('/') || String(cmd ?? '').includes('\\'))) {
    const abs = resolve(cwd || process.cwd(), String(cmd))
    if (isRegularFile(abs)) resolved = { path: abs, isBatch: WIN_CMD_BATCH_EXT_RE.test(abs) }
  }
  if (resolved?.isBatch) {
    const directJs = resolveNodePkgManagerJsEntry(resolved.path)
    if (directJs) {
      return {
        cmd: process.execPath,
        args: [directJs, ...(args ?? [])],
        env,
        windowsVerbatimArguments: false,
        directNodeBypass: true,
      }
    }
    validateWinBatchArgs(args)
    return {
      cmd: env.ComSpec || process.env.ComSpec || 'cmd.exe',
      args: ['/d', '/s', '/c', buildWindowsCmdLine(resolved.path, args)],
      env,
      windowsVerbatimArguments: true,
    }
  }
  if (resolved?.path) {
    return {
      cmd: resolved.path,
      args,
      env: applyResolvedWinEnv(env, resolved),
      windowsVerbatimArguments: false,
    }
  }
  return { cmd, args, env, windowsVerbatimArguments: false }
}

/**
 * 为子进程 stdio 流挂载空错误监听器，防止 Windows 管道初始化失败（如 ENOTCONN）抛出未捕获异常。
 */
export function attachChildStreamErrorGuards(child) {
  if (!child) return
  for (const stream of [child.stdin, child.stdout, child.stderr]) {
    if (stream && typeof stream.on === 'function') stream.on('error', () => {})
  }
}

/**
 * 安全执行外部命令（默认不经过 shell；Windows `.cmd`/`.bat` 自动经
 * `cmd.exe /d /s /c` + `windowsVerbatimArguments` 解析），并注入全套防弹窗环境变量。
 * 区分 cwd 不存在（`missingCwd`）与命令缺失（`missing`），永不抛出未捕获异常。
 */
export function execSafe(cmd, args = [], opts = {}) {
  return new Promise((done) => {
    if (opts.cwd && !existsSync(opts.cwd)) {
      done({
        ok: false,
        code: 1,
        missing: false,
        missingCwd: true,
        timedOut: false,
        stdout: opts.buffer ? Buffer.alloc(0) : '',
        stderr: `工作目录不存在：${opts.cwd}`,
      })
      return
    }
    const env = buildNonInteractiveEnv(process.env, opts.env ?? {})
    const isBuffer = Boolean(opts.buffer)
    const timeoutMs = opts.timeout ?? 15000
    const maxBuffer = opts.maxBuffer ?? 16 * 1024 * 1024
    const hasInput = opts.input !== undefined

    let child
    try {
      const inv = prepareExecInvocation(cmd, args, { cwd: opts.cwd, env, ...(opts._platform ? { platform: opts._platform } : {}) })
      child = spawn(inv.cmd, inv.args, {
        cwd: opts.cwd,
        env: inv.env,
        windowsHide: true,
        detached: false,
        stdio: hasInput ? ['pipe', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe'],
        ...(inv.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
      })
      attachChildStreamErrorGuards(child)
    } catch (err) {
      if (err?.blockedCode === 'BLOCKED_UNSAFE_WIN_BATCH_ARG' || err?.code === 'BLOCKED_UNSAFE_WIN_BATCH_ARG') {
        done({
          ok: false,
          code: EXIT.USAGE,
          status: EXIT.USAGE,
          blockedCode: 'BLOCKED_UNSAFE_WIN_BATCH_ARG',
          missing: false,
          timedOut: false,
          stdout: isBuffer ? Buffer.alloc(0) : '',
          stderr: err instanceof Error ? err.message : String(err),
        })
        return
      }
      done({
        ok: false,
        code: 1,
        missing: err?.code === 'ENOENT',
        timedOut: false,
        stdout: isBuffer ? Buffer.alloc(0) : '',
        stderr: err instanceof Error ? err.message : String(err),
      })
      return
    }

    const outChunks = []
    const errChunks = []
    let outBytes = 0
    let errBytes = 0
    let forcedTimeout = false
    let forcedOverflow = false
    let settled = false
    let exitedCode = null
    let spawnErr = null
    let treeTimer = null
    let closeGraceTimer = null

    const armCloseGrace = (fallbackCode) => {
      if (settled || closeGraceTimer) return
      closeGraceTimer = setTimeout(() => {
        try { child.stdout?.destroy() } catch { /* ignore */ }
        try { child.stderr?.destroy() } catch { /* ignore */ }
        finish(fallbackCode)
      }, 1500)
      closeGraceTimer.unref?.()
    }

    const finish = (code) => {
      if (settled) return
      settled = true
      if (treeTimer) clearTimeout(treeTimer)
      if (closeGraceTimer) clearTimeout(closeGraceTimer)
      const timedOut = forcedTimeout
      const effectiveCode = timedOut
        ? 1
        : (typeof code === 'number' ? code : (spawnErr ? 1 : 1))
      const outRaw = Buffer.concat(outChunks)
      const outVal = isBuffer
        ? outRaw
        : outRaw.toString('utf8').replace(/\r\n/g, '\n').trimEnd()
      const errRaw = Buffer.concat(errChunks).toString('utf8').replace(/\r\n/g, '\n').trim()
      const errVal = errRaw || (spawnErr ? spawnErr.message : (forcedOverflow ? 'maxBuffer exceeded' : ''))
      done({
        ok: !timedOut && !forcedOverflow && !spawnErr && effectiveCode === 0,
        code: (forcedOverflow && effectiveCode === 0) ? 1 : effectiveCode,
        missing: spawnErr?.code === 'ENOENT',
        timedOut,
        stdout: outVal,
        stderr: errVal,
      })
    }

    child.stdout?.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      if (maxBuffer > 0 && outBytes + buf.length > maxBuffer) {
        forcedOverflow = true
        killProcessTree(child, false)
        armCloseGrace(1)
        return
      }
      outBytes += buf.length
      outChunks.push(buf)
    })

    child.stderr?.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      if (maxBuffer > 0 && errBytes + buf.length > maxBuffer) {
        forcedOverflow = true
        killProcessTree(child, false)
        armCloseGrace(1)
        return
      }
      errBytes += buf.length
      errChunks.push(buf)
    })

    if (timeoutMs > 0) {
      treeTimer = setTimeout(() => {
        forcedTimeout = true
        killProcessTree(child, false)
        armCloseGrace(1)
      }, timeoutMs)
      if (typeof treeTimer.unref === 'function') treeTimer.unref()
    }

    child.on('exit', (code) => {
      exitedCode = code
      armCloseGrace(code)
    })
    child.on('error', (err) => {
      spawnErr = err
      finish(1)
    })
    child.on('close', (code) => {
      finish(typeof code === 'number' ? code : exitedCode)
    })

    if (hasInput && child.stdin) {
      child.stdin.end(opts.input)
    }
  })
}

/**
 * 执行项目自备验证命令字符串（来自 Dev Profile 或用户 --cmd）。
 * 超时时按平台杀整棵进程树（Windows taskkill /T /F，POSIX detached + 进程组 -pid）。
 */
function tryParseDirectNodeArgs(commandStr) {
  const s = String(commandStr ?? '').trim()
  if (!s || /[&|;<>~*?$\\`%\r\n!']/.test(s)) return null
  const tokens = []
  let i = 0
  while (i < s.length) {
    while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i += 1
    if (i >= s.length) break
    let tok = ''
    if (s[i] === '"') {
      i += 1
      const end = s.indexOf('"', i)
      if (end < 0) return null
      tok = s.slice(i, end)
      i = end + 1
      if (i < s.length && s[i] !== ' ' && s[i] !== '\t') return null
    } else {
      const start = i
      while (i < s.length && s[i] !== ' ' && s[i] !== '\t') {
        if (s[i] === '"' || s[i] === '(' || s[i] === ')') return null
        i += 1
      }
      tok = s.slice(start, i)
    }
    tokens.push(tok)
  }
  if (tokens.length === 0) return null
  if (tokens[0] !== 'node' && tokens[0] !== process.execPath) return null
  return tokens.slice(1)
}

/**
 * Windows cmd.exe 会将首段正斜杠相对可执行路径（如 `./.venv/Scripts/python.exe`）
 * 拆成开关参数；仅在命令首 token 以 `./` / `.venv/` / `venv/` 开头时归一化为反斜杠。
 */
export function normalizeWindowsLeadingRelativeCmd(commandStr, platform = process.platform) {
  const raw = String(commandStr ?? '')
  if (platform !== 'win32') return raw
  const quoted = /^(\s*)"((?:\.\/|\.venv\/|venv\/)[^"]+)"([\s\S]*)$/.exec(raw)
  if (quoted) {
    return `${quoted[1]}"${quoted[2].replace(/\//g, '\\')}"${quoted[3]}`
  }
  const bare = /^(\s*)((?:\.\/|\.venv\/|venv\/)[^\s&|;<>()"]+)([\s\S]*)$/.exec(raw)
  if (bare) {
    return `${bare[1]}${bare[2].replace(/\//g, '\\')}${bare[3]}`
  }
  return raw
}

export function execShellCommand(commandStr, cwd, opts = {}) {
  return new Promise((done) => {
    if (cwd && !existsSync(cwd)) {
      done({ ok: false, code: 1, timedOut: false, stdout: '', stderr: `工作目录不存在：${cwd}` })
      return
    }
    const trimCmd = String(commandStr ?? '').trim()
    if (!opts.stdio) {
      const exitM = /^exit(?:\s+(\d+))?$/i.exec(trimCmd)
      if (exitM) {
        const code = exitM[1] !== undefined ? (Number(exitM[1]) & 255) : 0
        done({ ok: code === 0, code, timedOut: false, stdout: '', stderr: '' })
        return
      }
      if (trimCmd === 'true') {
        done({ ok: true, code: 0, timedOut: false, stdout: '', stderr: '' })
        return
      }
    }
    const env = buildNonInteractiveEnv(process.env, opts.env ?? {})
    // macOS Node 18 (libuv < 1.45) 下 detached: true 会退回非 fork-safe 裸 fork() 触发 malloc/dyld 死锁
    const canUseDetached = supportsSafeDetachedSpawn()
    const directNodeArgs = !opts.stdio ? tryParseDirectNodeArgs(trimCmd) : null
    const shellCmd = directNodeArgs ? null : normalizeWindowsLeadingRelativeCmd(commandStr)
    const child = directNodeArgs
      ? spawn(process.execPath, directNodeArgs, {
          cwd,
          shell: false,
          detached: canUseDetached,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          env,
        })
      : spawn(shellCmd, {
          cwd,
          shell: true,
          detached: canUseDetached,
          stdio: opts.stdio ?? ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          env,
        })
    attachChildStreamErrorGuards(child)
    const outChunks = []
    const errChunks = []
    let timedOut = false
    let settled = false
    let exitedCode = null
    let closeGraceTimer = null
    const finish = (code, extraStderr = '') => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (closeGraceTimer) clearTimeout(closeGraceTimer)
      const exitCode = timedOut ? 124 : (typeof code === 'number' ? code : 1)
      const errBuf = Buffer.concat(errChunks).toString('utf8').trimEnd()
      const stderr = extraStderr ? (errBuf ? `${errBuf}\n${extraStderr}` : extraStderr) : errBuf
      done({
        ok: exitCode === 0,
        code: exitCode,
        timedOut,
        stdout: Buffer.concat(outChunks).toString('utf8').trimEnd(),
        stderr,
      })
    }
    const timer = setTimeout(() => {
      timedOut = true
      killProcessTree(child, canUseDetached)
      closeGraceTimer = setTimeout(() => {
        try { child.stdout?.destroy() } catch { /* ignore */ }
        try { child.stderr?.destroy() } catch { /* ignore */ }
        finish(124)
      }, 1500)
      closeGraceTimer.unref?.()
    }, opts.timeout ?? 120000)
    timer.unref?.()

    child.stdout?.on('data', (d) => outChunks.push(d))
    child.stderr?.on('data', (d) => errChunks.push(d))
    child.on('exit', (code) => {
      exitedCode = code
      if (settled || closeGraceTimer) return
      closeGraceTimer = setTimeout(() => {
        try { child.stdout?.destroy() } catch { /* ignore */ }
        try { child.stderr?.destroy() } catch { /* ignore */ }
        finish(exitedCode)
      }, 1500)
      closeGraceTimer.unref?.()
    })
    child.on('error', (err) => finish(1, err.message))
    child.on('close', (code) => finish(typeof code === 'number' ? code : exitedCode))
  })
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err?.code === 'EPERM'
  }
}

function tryAcquireLockOnce(absLock, token, staleMs) {
  let fd
  try {
    fd = openSync(absLock, 'wx')
    try {
      writeFileSync(fd, `${JSON.stringify({ pid: process.pid, token, createdAt: Date.now() })}\n`, 'utf8')
    } finally {
      try { closeSync(fd) } catch { /* ignore */ }
    }
    return true
  } catch (err) {
    const code = err?.code
    if (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY') return false
    if (code !== 'EEXIST') throw err
    let parsed = null
    let mtimeMs = 0
    try {
      const st = statSync(absLock)
      mtimeMs = st.mtimeMs
      const raw = readFileSync(absLock, 'utf8').trim()
      if (raw) parsed = JSON.parse(raw)
    } catch (readErr) {
      if (readErr?.code === 'ENOENT') return false
    }

    const stamp = Number(parsed?.createdAt) || mtimeMs || 0
    const expired = stamp > 0 && (Date.now() - stamp) >= staleMs
    const deadOwner = Boolean(parsed?.pid && parsed.pid !== process.pid && !isPidAlive(Number(parsed.pid)) && (Date.now() - stamp) >= 200)
    if (expired || deadOwner) {
      try {
        const recheck = readFileSync(absLock, 'utf8').trim()
        const curParsed = recheck ? JSON.parse(recheck) : null
        if (!parsed?.token || curParsed?.token === parsed.token) {
          unlinkSync(absLock)
        }
      } catch {
        try { unlinkSync(absLock) } catch { /* ignore */ }
      }
    }
    return false
  }
}

function releaseLockFile(absLock, token) {
  try {
    const raw = readFileSync(absLock, 'utf8').trim()
    const cur = raw ? JSON.parse(raw) : null
    if (!cur?.token || cur.token === token) unlinkSync(absLock)
  } catch { /* already removed */ }
}

const SYNC_WAIT_BUF = new Int32Array(new SharedArrayBuffer(4))

/**
 * 基于 `O_EXCL` (`wx`) 原子文件互斥锁，支持陈旧死锁自动回收与超时拦截。
 */
export async function withFileLock(lockPath, fn, { timeoutMs = 15000, staleMs = 30000, pollMs = 25 } = {}) {
  const absLock = resolve(String(lockPath))
  mkdirSync(dirname(absLock), { recursive: true })
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  const deadline = Date.now() + Math.max(50, Number(timeoutMs) || 15000)

  while (!tryAcquireLockOnce(absLock, token, staleMs)) {
    if (Date.now() >= deadline) {
      throw new Error(`LOCK_TIMEOUT: 无法在 ${timeoutMs}ms 内获取互斥锁 ${absLock}`)
    }
    await new Promise((r) => setTimeout(r, Math.max(5, Number(pollMs) || 25)))
  }

  try {
    return await fn()
  } finally {
    releaseLockFile(absLock, token)
  }
}

/** 同步版原子文件互斥锁（与 `withFileLock` 共用同一锁文件格式，供同步兼容写封装复用）。 */
export function withFileLockSync(lockPath, fn, { timeoutMs = 15000, staleMs = 30000, pollMs = 15 } = {}) {
  const absLock = resolve(String(lockPath))
  mkdirSync(dirname(absLock), { recursive: true })
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  const deadline = Date.now() + Math.max(50, Number(timeoutMs) || 15000)
  const stepMs = Math.max(5, Number(pollMs) || 15)

  while (!tryAcquireLockOnce(absLock, token, staleMs)) {
    if (Date.now() >= deadline) {
      throw new Error(`LOCK_TIMEOUT: 无法在 ${timeoutMs}ms 内获取互斥锁 ${absLock}`)
    }
    Atomics.wait(SYNC_WAIT_BUF, 0, 0, stepMs)
  }

  try {
    return fn()
  } finally {
    releaseLockFile(absLock, token)
  }
}

/**
 * 为并行 Worktree 计算确定性隔离环境变量（槽位、端口偏移、测试端口与独立缓存目录）。
 */
export function computeWorktreeEnv({ mainRoot, gitDir, taskId = 'default', slotIndex, basePort = 18000 } = {}) {
  const cleanId = String(taskId ?? 'default').trim().replace(/[^a-zA-Z0-9._-]/g, '_') || 'default'
  const slot = slotIndex !== undefined && slotIndex !== null && Number.isInteger(Number(slotIndex)) && Number(slotIndex) >= 0
    ? Number(slotIndex)
    : (createHash('sha1').update(cleanId).digest()[0] % 128)
  const portOffset = slot * 100
  const port = Number(basePort) + portOffset
  const baseGitDir = gitDir || join(mainRoot || process.cwd(), '.git')
  const cacheDir = join(baseGitDir, 'project-forge-flow', 'cache', cleanId)
  mkdirSync(cacheDir, { recursive: true })
  return {
    PF_SLOT: String(slot),
    PF_PORT_OFFSET: String(portOffset),
    PF_PORT: String(port),
    PF_CACHE_DIR: cacheDir,
    VITE_CACHE_DIR: join(cacheDir, 'vite'),
    JEST_CACHE_DIR: join(cacheDir, 'jest'),
    BABEL_CACHE_PATH: join(cacheDir, 'babel', 'cache.json'),
    ESLINT_CACHE_LOCATION: join(cacheDir, 'eslint'),
    CARGO_TARGET_DIR: join(cacheDir, 'cargo-target'),
    PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN: 'false',
  }
}
