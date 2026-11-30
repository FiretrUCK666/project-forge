/**
 * profile-sniffer-packages.mjs —— 多生态清单解析、工作区 glob 与子包命令发现辅助模块。
 *
 * 从 `profile-sniffer.mjs` 拆出以控制单文件行数 <= 800 且保持零第三方依赖（仅 Node 18+ 内置模块）。
 */

import { existsSync, readdirSync } from 'node:fs'
import { join, posix as pathPosix, relative } from 'node:path'

import { DEFAULT_WALK_SKIP_DIRS, isMacOsJunkPath, posixPath, readJsonSafe, readTextSafe } from './git.mjs'

export const VENDOR_OR_EXAMPLE_SKIP_DIRS = new Set([
  'vendor', 'vendored', 'third_party', 'examples', 'samples', 'fixtures', 'testdata', '__mocks__',
])

/** 跨引擎与套件单源共享的生态清单、工作区清单与锁文件定义表。 */
export const ECOSYSTEM_MANIFEST_TABLE = Object.freeze([
  { kind: 'node', bucketKind: 'node', manifests: ['package.json'], workspaceManifests: ['package.json'], extraFiles: ['pnpm-workspace.yaml'], lockfiles: ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'] },
  { kind: 'deno', bucketKind: 'deno', manifests: ['deno.json', 'deno.jsonc', 'jsr.json', 'jsr.jsonc'], workspaceManifests: ['deno.json', 'deno.jsonc', 'jsr.json', 'jsr.jsonc'], lockfiles: ['deno.lock'] },
  { kind: 'python', bucketKind: 'python', manifests: ['pyproject.toml', 'requirements.txt', 'setup.py'], workspaceManifests: ['pyproject.toml'], extraFiles: ['setup.cfg', 'pytest.ini', 'Pipfile'], lockfiles: ['poetry.lock', 'uv.lock', 'Pipfile.lock'], filePattern: /^requirements.*\.txt$/i },
  { kind: 'java', bucketKind: 'java', manifests: ['pom.xml', 'build.gradle', 'build.gradle.kts'], workspaceManifests: ['pom.xml', 'build.gradle', 'build.gradle.kts'], extraFiles: ['settings.gradle', 'settings.gradle.kts', 'mvnw', 'mvnw.cmd', 'gradlew', 'gradlew.bat'], lockfiles: ['gradle.lockfile'] },
  { kind: 'rust', bucketKind: 'rust', manifests: ['Cargo.toml'], workspaceManifests: ['Cargo.toml'], lockfiles: ['Cargo.lock'] },
  { kind: 'go', bucketKind: 'go', manifests: ['go.mod'], workspaceManifests: ['go.mod'], extraFiles: ['go.work'], lockfiles: ['go.sum'] },
  { kind: 'dotnet', bucketKind: 'dotnet', manifests: [], workspaceManifests: [], lockfiles: ['packages.lock.json'], suffixPattern: /\.(?:sln|slnx|csproj|fsproj|vbproj)$/i, workspaceSuffixPattern: /\.(?:csproj|fsproj|vbproj|sln|slnx)$/i },
  { kind: 'swift', bucketKind: 'apple', manifests: ['Package.swift'], workspaceManifests: [], lockfiles: ['Package.resolved'], suffixPattern: /\.(?:xcodeproj|xcworkspace)$/i },
  { kind: 'cpp', bucketKind: 'cpp', manifests: ['CMakeLists.txt', 'meson.build'], workspaceManifests: [], lockfiles: [] },
  { kind: 'php', bucketKind: 'php', manifests: ['composer.json'], workspaceManifests: ['composer.json'], lockfiles: ['composer.lock'] },
  { kind: 'ruby', bucketKind: 'ruby', manifests: ['Gemfile'], workspaceManifests: ['Gemfile'], lockfiles: ['Gemfile.lock'], suffixPattern: /\.gemspec$/i },
  { kind: 'dart', bucketKind: 'dart', manifests: ['pubspec.yaml'], workspaceManifests: [], lockfiles: [] },
  { kind: 'elixir', bucketKind: 'elixir', manifests: ['mix.exs'], workspaceManifests: [], lockfiles: [] },
])

export const ECOSYSTEM_MANIFEST_BY_KIND = Object.freeze(
  Object.fromEntries(ECOSYSTEM_MANIFEST_TABLE.map((e) => [e.kind, e])),
)

export const WORKSPACE_MANIFEST_NAMES = new Set(
  ECOSYSTEM_MANIFEST_TABLE.flatMap((e) => e.workspaceManifests ?? []),
)

export function isWorkspaceManifestFile(name) {
  return WORKSPACE_MANIFEST_NAMES.has(name) || Boolean(ECOSYSTEM_MANIFEST_BY_KIND.dotnet.workspaceSuffixPattern.test(name))
}

/** 按单源清单表将文件名归类到对应子包生态名（未命中返回 null）。 */
export function classifyManifestEcosystem(base) {
  for (const entry of ECOSYSTEM_MANIFEST_TABLE) {
    if (entry.manifests?.includes(base) || entry.extraFiles?.includes(base) || entry.lockfiles?.includes(base)) {
      return entry.bucketKind
    }
    if (entry.filePattern?.test(base) || entry.suffixPattern?.test(base)) {
      return entry.bucketKind
    }
  }
  return null
}

/** 判断 Python 目录是否具备 pytest 测试配置或测试文件证据（单源复用）。 */
export function hasPytestEvidence(absDir) {
  for (const rel of ['pytest.ini', 'tox.ini', 'conftest.py']) {
    if (existsSync(join(absDir, rel))) return true
  }
  for (const rel of ['pyproject.toml', 'setup.cfg']) {
    const text = readTextSafe(join(absDir, rel)) ?? ''
    if (/\[tool\.pytest|\[tool:pytest\]/.test(text)) return true
  }
  if (existsSync(join(absDir, 'tests')) || existsSync(join(absDir, 'test'))) return true
  try {
    return readdirSync(absDir).some((n) => !isMacOsJunkPath(n) && (n.endsWith('_test.py') || (n.startsWith('test_') && n.endsWith('.py'))))
  } catch {
    return false
  }
}

const TASK_RUNNER_BASENAMES = [
  'Makefile', 'GNUmakefile', 'makefile', 'justfile', 'Justfile', '.justfile', 'Taskfile.yml', 'Taskfile.yaml',
]

const MANIFEST_BASENAMES = new Set([
  ...ECOSYSTEM_MANIFEST_TABLE.flatMap((e) => [...(e.manifests ?? []), ...(e.extraFiles ?? [])]),
  ...TASK_RUNNER_BASENAMES,
])

const LOCKFILE_ONLY_NAMES = new Set([
  ...ECOSYSTEM_MANIFEST_TABLE.flatMap((e) => e.lockfiles ?? []),
  'flake.lock',
])

export function shouldSkipSegment(name) {
  return DEFAULT_WALK_SKIP_DIRS.has(name) || VENDOR_OR_EXAMPLE_SKIP_DIRS.has(name)
}

export function stripInlineYamlComment(val) {
  const s = String(val ?? '')
  let quote = ''
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i]
    if (quote) {
      if (ch === '\\' && quote === '"') { i += 1; continue }
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === '\'' || ch === '`') { quote = ch; continue }
    if (ch === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i).trim()
  }
  return s.trim()
}

export function stripWrapQuotes(val) {
  const s = String(val ?? '').trim()
  if ((s.startsWith('`') && s.endsWith('`')) || (s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).trim()
  }
  return s
}

/** 从 AGENTS.md 的「## 取舍」节读出已表态键值映射，返回 `Map<id, value>`（兼容无冒号裸取舍开关，单源供 profile 与 doc-graph 共用）。 */
export function readDecisionMap(agentsText) {
  const map = new Map()
  if (typeof agentsText !== 'string') return map
  const lines = agentsText.replace(/\r\n/g, '\n').split('\n')
  let inSection = false
  for (const line of lines) {
    if (/^##\s+取舍(?:\s|$|[（(:：])/.test(line.trim())) { inSection = true; continue }
    if (inSection && /^#{1,2}\s+/.test(line)) break
    if (!inSection) continue
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('<!--') || trimmed.startsWith('>') || trimmed.startsWith('```')) continue
    const m = /^\s*(?:[-*]\s*)?`?([a-z][a-z0-9._-]*)`?\s*[:：]\s*(.*)$/.exec(line)
    if (m) {
      map.set(m[1], m[2].trim())
      continue
    }
    const bare = /^\s*(?:[-*]\s*)?`?([a-z][a-z0-9._-]*)`?\s*(?:<!--[\s\S]*?-->)?\s*$/.exec(line)
    if (bare) map.set(bare[1], 'true')
  }
  return map
}

/** 单源提取 AGENTS.md 中的 `evergreen-docs`、`non-governed-docs` 与「## 改哪看哪」耦合路径（零循环依赖）。 */
export function parseAgentsDocLists(agentsText) {
  const evergreenDocs = []
  const nonGovernedDocs = []
  const coupledPaths = []
  const lines = String(agentsText ?? '').replace(/\r\n/g, '\n').split('\n')
  let activeKey = null
  let inCoupled = false
  for (const line of lines) {
    const trimmed = line.trim()
    if (/^##\s+改哪看哪(?:\s|$|[（(:：])/.test(trimmed)) { inCoupled = true; continue }
    if (inCoupled && /^##\s+/.test(trimmed)) inCoupled = false
    if (inCoupled && trimmed.startsWith('|')) {
      for (const m of trimmed.matchAll(/`([^`\n]+\.[a-z0-9_-]+)`/gi)) {
        const p = posixPath(m[1].trim()).replace(/^\.\//, '')
        if (p && !p.includes('*') && !p.includes('<') && !/\s/.test(p)) coupledPaths.push(p)
      }
    }
    if (/^(?:```|~~~)/.test(trimmed)) { activeKey = null; continue }
    if (activeKey) {
      if (/^[-*]\s+/.test(trimmed) && /^\s+[-*]/.test(line)) {
        const item = stripWrapQuotes(trimmed.replace(/^[-*]\s+/, '').replace(/\s+#.*$/, ''))
        if (item && !/^(?:none|\(none\)|null|n\/a|无|\(无\)|暂无|-|<[^>\n]+>)$/i.test(item)) {
          (activeKey === 'evergreen' ? evergreenDocs : nonGovernedDocs).push(item)
        }
        continue
      }
      if (trimmed !== '' && !trimmed.startsWith('#')) activeKey = null
      else continue
    }
    const kv = /^(?:[-*]\s+)?`?(evergreen-docs|non-governed-docs)`?\s*:\s*(.*)$/i.exec(trimmed)
    if (!kv) continue
    const key = kv[1].toLowerCase() === 'evergreen-docs' ? 'evergreen' : 'nonGoverned'
    const rawVal = kv[2].replace(/(?:^|\s)#.*$/, '').trim()
    if (!rawVal) activeKey = key
    else if (!/^(?:none|\(none\)|null|n\/a|无|\(无\)|暂无|-)$/i.test(stripWrapQuotes(rawVal))) {
      const inner = rawVal.startsWith('[') && rawVal.endsWith(']') ? rawVal.slice(1, -1) : rawVal
      for (const part of inner.split(/[,，]/)) {
        const item = stripWrapQuotes(part)
        if (item && !/^(?:none|null|<[^>\n]+>)$/i.test(item)) (key === 'evergreen' ? evergreenDocs : nonGovernedDocs).push(item)
      }
    }
  }
  return { evergreenDocs, nonGovernedDocs, coupledPaths }
}

/** 判断 package.json 测试脚本是否属于默认常驻监听的交互式命令（会挂起非交互 CI/实证）。 */
export function isInteractiveWatchTestScript(scriptBody) {
  const body = String(scriptBody ?? '').trim()
  if (!body) return false
  if (/(?:^|\s)--watch(?:All|-all)?(?=\s|=|$)/i.test(body)) return true
  if (/\bvitest\b/i.test(body) && !/\bvitest\s+run\b|\b--run\b|\b--ci\b|\bCI=true\b/i.test(body)) return true
  return false
}

/** 选出首个非交互的 Node 测试命令：跳过 `--watch`/默认监听脚本，按 test:ci -> test:unit -> test:run -> test:once 回退。 */
export function resolveNodeTestCommand(scripts, packageManager, runPrefix = null, { wrapSubCmd = null } = {}) {
  const sc = scripts && typeof scripts === 'object' ? scripts : {}
  const pm = packageManager || 'npm'
  const prefix = runPrefix || (pm === 'npm' ? 'npm run' : pm)
  const isUsable = (key) => {
    const body = String(sc[key] ?? '').trim()
    if (!body || /no test specified/i.test(body)) return false
    return !isInteractiveWatchTestScript(body)
  }
  if (isUsable('test')) {
    return typeof wrapSubCmd === 'function' ? wrapSubCmd('test') : (pm === 'npm' ? 'npm test' : `${pm} test`)
  }
  for (const fallback of ['test:ci', 'test:unit', 'test:run', 'test:once']) {
    if (isUsable(fallback)) {
      return typeof wrapSubCmd === 'function'
        ? wrapSubCmd(pm === 'npm' ? `run ${fallback}` : fallback)
        : `${prefix} ${fallback}`
    }
  }
  return null
}

/** 单源探测 Python 测试命令：统一支持 uv / poetry / .venv / pytest（兼顾单包与子目录）。 */
export function resolvePythonTestCommand(repoRoot, absDir = repoRoot, dirRel = '') {
  if (!hasPytestEvidence(absDir)) return null
  const isUv = existsSync(join(absDir, 'uv.lock')) || existsSync(join(repoRoot, 'uv.lock'))
  const isPoetry = existsSync(join(absDir, 'poetry.lock')) || existsSync(join(repoRoot, 'poetry.lock'))
  const venvSub = process.platform === 'win32' ? ['.venv', 'Scripts', 'python.exe'] : ['.venv', 'bin', 'python']
  const venvSep = process.platform === 'win32' ? '\\' : '/'
  const venvInPkg = existsSync(join(absDir, ...venvSub))
  const venvInRoot = !venvInPkg && existsSync(join(repoRoot, ...venvSub))
  const venvPy = venvInPkg
    ? (dirRel ? `${dirRel.replace(/\//g, venvSep)}${venvSep}${venvSub.join(venvSep)}` : venvSub.join(venvSep))
    : (venvInRoot ? venvSub.join(venvSep) : null)
  const pytestBase = venvPy ? `${venvPy} -m pytest` : 'pytest'
  if (dirRel) {
    return isUv ? `uv run --directory ${dirRel} pytest` : isPoetry ? `poetry -C ${dirRel} run pytest` : `${pytestBase} ${dirRel}`
  }
  return isUv ? 'uv run pytest' : isPoetry ? 'poetry run pytest' : pytestBase
}

/** 剥离 JSONC 行内/块级注释与尾逗号（保留字符串字面量内的 `//` 与 `/*`）。 */
export function stripJsonComments(text) {
  const s = String(text ?? '')
  let out = ''
  let inString = false
  let inLineComment = false
  let inBlockComment = false
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i]
    const next = s[i + 1]
    if (inLineComment) {
      if (ch === '\n') { inLineComment = false; out += ch }
      continue
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') { inBlockComment = false; i += 1 }
      else if (ch === '\n') out += '\n'
      continue
    }
    if (inString) {
      out += ch
      if (ch === '\\' && i + 1 < s.length) { out += s[i + 1]; i += 1; continue }
      if (ch === '"') inString = false
      continue
    }
    if (ch === '"') { inString = true; out += ch; continue }
    if (ch === '/' && next === '/') { inLineComment = true; i += 1; continue }
    if (ch === '/' && next === '*') { inBlockComment = true; i += 1; continue }
    out += ch
  }
  return out.replace(/,(\s*[}\]])/g, '$1')
}

export function readJsoncSafe(filePath) {
  const raw = readTextSafe(filePath)
  if (raw === undefined) return undefined
  try { return JSON.parse(stripJsonComments(raw)) } catch { return undefined }
}

/** 从根目录锁文件、`pnpm-workspace.yaml` 与 `package.json#packageManager` 推断包管理器。 */
export function resolveNodePackageManager(repoRoot, pkg = null) {
  if (existsSync(join(repoRoot, 'pnpm-lock.yaml')) || existsSync(join(repoRoot, 'pnpm-workspace.yaml'))) return 'pnpm'
  if (existsSync(join(repoRoot, 'yarn.lock'))) return 'yarn'
  if (existsSync(join(repoRoot, 'bun.lock')) || existsSync(join(repoRoot, 'bun.lockb'))) return 'bun'
  if (existsSync(join(repoRoot, 'package-lock.json'))) return 'npm'
  const rootPkg = pkg ?? readJsonSafe(join(repoRoot, 'package.json'))
  const pmDecl = typeof rootPkg?.packageManager === 'string' ? rootPkg.packageManager.trim().toLowerCase() : ''
  if (pmDecl.startsWith('pnpm@')) return 'pnpm'
  if (pmDecl.startsWith('yarn@')) return 'yarn'
  if (pmDecl.startsWith('bun@')) return 'bun'
  return 'npm'
}

/** 读取 `jsr.json` / `jsr.jsonc` / `deno.json` / `deno.jsonc` 元数据（含 name/version/exports/tasks/publishable）。 */
export function readDenoOrJsrManifest(absDir) {
  const denoCfgName = ['deno.json', 'deno.jsonc'].find((n) => existsSync(join(absDir, n)))
  const jsrCfgName = ['jsr.json', 'jsr.jsonc'].find((n) => existsSync(join(absDir, n)))
  if (!denoCfgName && !jsrCfgName) return null
  const denoCfg = denoCfgName ? readJsoncSafe(join(absDir, denoCfgName)) : null
  const jsrCfg = jsrCfgName ? readJsoncSafe(join(absDir, jsrCfgName)) : null
  if (!denoCfg && !jsrCfg) return null
  const name = (typeof jsrCfg?.name === 'string' && jsrCfg.name.trim())
    || (typeof denoCfg?.name === 'string' && denoCfg.name.trim())
    || undefined
  const version = (typeof jsrCfg?.version === 'string' && jsrCfg.version.trim())
    || (typeof denoCfg?.version === 'string' && denoCfg.version.trim())
    || undefined
  const exportsVal = jsrCfg?.exports ?? denoCfg?.exports
  const tasks = (denoCfg?.tasks && typeof denoCfg.tasks === 'object' && !Array.isArray(denoCfg.tasks))
    ? denoCfg.tasks
    : {}
  const workspace = Array.isArray(denoCfg?.workspace)
    ? denoCfg.workspace
    : (Array.isArray(jsrCfg?.workspace) ? jsrCfg.workspace : undefined)
  const manifests = [jsrCfgName, denoCfgName].filter(Boolean)
  const publishable = Boolean(name && version && exportsVal && jsrCfg?.publish !== false && denoCfg?.publish !== false)
  return {
    manifests,
    primaryManifest: jsrCfgName || denoCfgName,
    name,
    version,
    exports: exportsVal,
    tasks,
    workspace,
    publishable,
  }
}

/** 判定目录是否为明确 .NET 测试工程（排除 Benchmarks / BenchmarkDotNet 纯基准工程）。 */
export function isDotnetTestProject(absDir, dirRel = '') {
  const normDir = posixPath(dirRel)
  if (/(?:^|\/)(?:benchmarks?|perf|benches)(?:\/|$)/i.test(normDir)) return false
  let entries = []
  try { entries = readdirSync(absDir) } catch { return false }
  const projFiles = entries.filter((n) => /\.(?:cs|fs|vb)proj$/i.test(n))
  if (projFiles.length === 0) return false
  let hasTestRef = false
  let hasBenchmarkOnly = false
  for (const name of projFiles) {
    if (/(?:benchmark|benchmarks)\.(?:cs|fs|vb)proj$/i.test(name)) hasBenchmarkOnly = true
    const text = readTextSafe(join(absDir, name)) ?? ''
    if (/\b(?:Microsoft\.NET\.Test\.Sdk|xunit|nunit|mstest|TUnit)\b/i.test(text)
      || /<IsTestProject>\s*true\s*<\/IsTestProject>/i.test(text)) {
      hasTestRef = true
    } else if (/\.?Tests?\.(?:cs|fs|vb)proj$/i.test(name) && !/Benchmark/i.test(name)) {
      hasTestRef = true
    }
    if (/\bBenchmarkDotNet\b/i.test(text) && !hasTestRef) hasBenchmarkOnly = true
  }
  if (hasTestRef) return true
  if (hasBenchmarkOnly) return false
  return false
}

/** 检查目录或其祖先 `Directory.Build.props` / `*.csproj` 是否使用 MinVer 版本驱动。 */
export function hasDotnetMinVer(absDir, repoRoot = absDir) {
  const checkFile = (p) => {
    const txt = readTextSafe(p)
    return Boolean(txt && /\bMinVer\b/i.test(txt))
  }
  if (checkFile(join(absDir, 'Directory.Build.props'))) return true
  if (repoRoot && repoRoot !== absDir && checkFile(join(repoRoot, 'Directory.Build.props'))) return true
  try {
    for (const name of readdirSync(absDir)) {
      if (/\.(?:cs|fs|vb)proj$/i.test(name) && checkFile(join(absDir, name))) return true
    }
  } catch { /* ignore */ }
  return false
}

/** 解析 `pnpm-workspace.yaml`、`package.json#workspaces` 与 `deno.json(c)#workspace` 中的工作区模式（完整保留 `!` 负向排除）。 */
export function parseYamlWorkspaceGlobs(repoRoot) {
  const globs = []
  const pnpmWs = readTextSafe(join(repoRoot, 'pnpm-workspace.yaml'))
  if (pnpmWs) {
    let inPkgs = false
    for (const line of pnpmWs.split('\n')) {
      const t = line.trim()
      if (!t || t.startsWith('#')) continue
      if (/^packages\s*:/.test(t)) { inPkgs = true; continue }
      if (inPkgs) {
        if (/^-\s+/.test(t)) {
          const item = stripWrapQuotes(stripInlineYamlComment(t.replace(/^-\s+/, '')))
          if (item) globs.push(posixPath(item).replace(/\/+$/, ''))
        } else if (!/^\s/.test(line)) {
          inPkgs = false
        }
      }
    }
  }
  const pkg = readJsonSafe(join(repoRoot, 'package.json'))
  const ws = Array.isArray(pkg?.workspaces) ? pkg.workspaces : pkg?.workspaces?.packages
  if (Array.isArray(ws)) {
    for (const item of ws) {
      const clean = posixPath(String(item ?? '').trim()).replace(/\/+$/, '')
      if (clean) globs.push(clean)
    }
  }
  const denoInfo = readDenoOrJsrManifest(repoRoot)
  if (Array.isArray(denoInfo?.workspace)) {
    for (const item of denoInfo.workspace) {
      const clean = posixPath(String(item ?? '').trim()).replace(/^\.\//, '').replace(/\/+$/, '')
      if (clean) globs.push(clean)
    }
  }
  return [...new Set(globs)]
}

export function collectManifestFilesSync(repoRoot) {
  const hits = []
  const queue = [repoRoot]
  let visitedDirs = 0
  while (queue.length > 0 && visitedDirs < 8000) {
    const dir = queue.shift()
    visitedDirs += 1
    let entries = []
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { continue }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (entry.isSymbolicLink() || isMacOsJunkPath(entry.name)) continue
      const full = join(dir, entry.name)
      const rel = posixPath(relative(repoRoot, full))
      if (entry.isDirectory()) {
        if (entry.name.endsWith('.xcodeproj') || entry.name.endsWith('.xcworkspace')) {
          hits.push(rel)
          continue
        }
        if (!shouldSkipSegment(entry.name)) queue.push(full)
      } else if (entry.isFile()) {
        hits.push(rel)
      }
    }
  }
  return hits
}

export function isInterestingManifestRel(rel) {
  const base = pathPosix.basename(rel)
  if (MANIFEST_BASENAMES.has(base) || LOCKFILE_ONLY_NAMES.has(base)) return true
  if (/^requirements.*\.txt$/i.test(base)) return true
  if (/\.(?:sln|slnx|csproj|fsproj|vbproj|xcodeproj|xcworkspace)$/i.test(base)) return true
  return false
}

export function resolveJavaWrapper(absDir, repoRoot, dirRel, unixName, winName, fallbackBin) {
  const localUnix = existsSync(join(absDir, unixName))
  const localWin = existsSync(join(absDir, winName))
  const rootUnix = existsSync(join(repoRoot, unixName))
  const rootWin = existsSync(join(repoRoot, winName))
  if (process.platform === 'win32') {
    if (localWin && !localUnix) return dirRel ? `${dirRel}\\${winName}` : winName
    if (localUnix) return `./${dirRel ? `${dirRel}/` : ''}${unixName}`
    if (rootWin && !rootUnix) return winName
    if (rootUnix) return `./${unixName}`
    return fallbackBin
  }
  if (localUnix) return `./${dirRel ? `${dirRel}/` : ''}${unixName}`
  if (rootUnix) return `./${unixName}`
  return fallbackBin
}

export function groupPackageManifests(repoRoot, fileRelList = null) {
  const rawFiles = Array.isArray(fileRelList) ? fileRelList : collectManifestFilesSync(repoRoot)
  const relevant = rawFiles.filter((raw) => {
    const rel = posixPath(raw)
    if (isMacOsJunkPath(rel)) return false
    const segs = rel.split('/')
    if (segs.slice(0, -1).some((s) => shouldSkipSegment(s))) return false
    return isInterestingManifestRel(rel)
  })

  const byDir = new Map()
  const ensureDir = (dirRel) => {
    const key = dirRel === '.' ? '' : dirRel
    if (!byDir.has(key)) {
      byDir.set(key, { dirRel: key, ecosystems: new Set(), manifests: [], lockfiles: [], commands: {} })
    }
    return byDir.get(key)
  }

  for (const rel of relevant) {
    const base = pathPosix.basename(rel)
    const dirRel = pathPosix.dirname(rel) === '.' ? '' : pathPosix.dirname(rel)
    const bucket = ensureDir(dirRel)
    if (LOCKFILE_ONLY_NAMES.has(base) || /^requirements.*\.txt$/i.test(base)) bucket.lockfiles.push(base)
    if (!LOCKFILE_ONLY_NAMES.has(base)) bucket.manifests.push(base)

    const eco = classifyManifestEcosystem(base)
    if (eco) bucket.ecosystems.add(eco)
  }
  return byDir
}

export function detectNonNodePackageCommands(repoRoot, bucket) {
  const dirRel = bucket.dirRel
  const absDir = dirRel ? join(repoRoot, dirRel) : repoRoot

  if (bucket.ecosystems.has('deno')) {
    const denoInfo = readDenoOrJsrManifest(absDir)
    if (denoInfo) {
      if (denoInfo.name && !bucket.name) bucket.name = denoInfo.name
      const tasks = denoInfo.tasks ?? {}
      const cmdObj = {}
      if (tasks.test) cmdObj.quickTest = dirRel ? `deno task --cwd ${dirRel} test` : 'deno task test'
      if (tasks.check) cmdObj.fullTest = dirRel ? `deno task --cwd ${dirRel} check` : 'deno task check'
      if (tasks.lint) cmdObj.lint = dirRel ? `deno task --cwd ${dirRel} lint` : 'deno task lint'
      if (tasks.build) cmdObj.build = dirRel ? `deno task --cwd ${dirRel} build` : 'deno task build'
      if (Object.keys(cmdObj).length > 0) bucket.commands.deno = cmdObj
    }
  }
  if (bucket.ecosystems.has('java')) {
    const hasMvn = existsSync(join(absDir, 'pom.xml'))
    const hasGradle = existsSync(join(absDir, 'build.gradle')) || existsSync(join(absDir, 'build.gradle.kts'))
    if (hasMvn) {
      const bin = resolveJavaWrapper(absDir, repoRoot, dirRel, 'mvnw', 'mvnw.cmd', 'mvn')
      const fileFlag = dirRel ? ` -f ${dirRel}/pom.xml` : ''
      const hasSrcTest = existsSync(join(absDir, 'src', 'test'))
      bucket.commands.java = { quickTest: `${bin}${fileFlag} test`, build: `${bin}${fileFlag} package -DskipTests`, hasSrcTest }
    } else if (hasGradle) {
      const bin = resolveJavaWrapper(absDir, repoRoot, dirRel, 'gradlew', 'gradlew.bat', 'gradle')
      const projFlag = dirRel ? ` -p ${dirRel}` : ''
      const hasSrcTest = existsSync(join(absDir, 'src', 'test'))
      bucket.commands.java = { quickTest: `${bin}${projFlag} test`, build: `${bin}${projFlag} build -x test`, hasSrcTest }
    }
  }
  if (bucket.ecosystems.has('python')) {
    const cmd = resolvePythonTestCommand(repoRoot, absDir, dirRel)
    if (cmd) bucket.commands.python = { quickTest: cmd }
  }
  if (bucket.ecosystems.has('rust') && existsSync(join(absDir, 'Cargo.toml'))) {
    const mf = dirRel ? ` --manifest-path ${dirRel}/Cargo.toml` : ''
    bucket.commands.rust = { quickTest: `cargo test${mf}`, build: `cargo build${mf}` }
  }
  if (bucket.ecosystems.has('go') && (existsSync(join(absDir, 'go.mod')) || existsSync(join(absDir, 'go.work')))) {
    bucket.commands.go = {
      quickTest: dirRel ? `go -C ${dirRel} test ./...` : 'go test ./...',
      build: dirRel ? `go -C ${dirRel} build ./...` : 'go build ./...',
    }
  }
  if (bucket.ecosystems.has('dotnet')) {
    const isTest = isDotnetTestProject(absDir, dirRel)
    bucket.commands.dotnet = {
      ...(isTest ? { quickTest: dirRel ? `dotnet test ${dirRel}` : 'dotnet test' } : {}),
      build: dirRel ? `dotnet build ${dirRel}` : 'dotnet build',
    }
  }
  if (bucket.ecosystems.has('apple') && existsSync(join(absDir, 'Package.swift'))) {
    const pkgFlag = dirRel ? ` --package-path ${dirRel}` : ''
    bucket.commands.apple = { quickTest: `swift test${pkgFlag}`, build: `swift build${pkgFlag}` }
  }
  if (bucket.ecosystems.has('cpp') && existsSync(join(absDir, 'CMakeLists.txt'))) {
    const bdir = dirRel ? `${dirRel}/build` : 'build'
    bucket.commands.cpp = { quickTest: `ctest --test-dir ${bdir} --output-on-failure`, build: `cmake --build ${bdir}` }
  }
}
