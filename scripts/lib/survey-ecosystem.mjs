/**
 * survey-ecosystem.mjs —— 生态清单识别、通用任务入口与工作区多包/产物探测。
 */

import { existsSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'

import {
  ECOSYSTEM_MANIFEST_BY_KIND,
  discoverWorkspacePackages,
  extractStructuredCiSteps,
  hasDotnetMinVer,
  hasPytestEvidence,
  isDotnetTestProject,
  isWorkspaceManifestFile,
  parseYamlWorkspaceGlobs,
  readDenoOrJsrManifest,
  resolveJavaWrapper,
  resolveNodePackageManager,
  scanDeclaredTaskRunners,
} from '../../kit/skills/lib/profile-sniffer.mjs'
import { BROAD_CODE_EXT_RE, COMMON_OUTPUT_DIRS, matchGlobList } from '../../kit/skills/lib/git-core.mjs'
import { summarizeSkillDescription } from '../../kit/skills/lib/skill-discovery.mjs'
import { COMMON_SKIP_DIRS } from './protocol.mjs'
import { isMacMetadataName, isMacMetadataPath, readJsonSafe, readTextSafe } from './text.mjs'
import { normalizeDeclaredRepo } from '../../kit/skills/lib/platform.mjs'

export const SKIP_DIRS = COMMON_SKIP_DIRS

export function isVendoredOrEmbeddedPackageDir(dirRel) {
  const norm = String(dirRel ?? '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  if (!norm) return false
  return norm.split('/').some((seg) => seg === 'vendor' || seg === 'third_party')
    || /(?:^|\/)vscode-web\/extensions(?:\/|$)/i.test(norm)
}

export const OUTPUT_DIRS = new Set([...COMMON_OUTPUT_DIRS, 'bin'])

export const CODE_EXT = BROAD_CODE_EXT_RE

export const TEXT_EXT = /\.(?:js|mjs|cjs|ts|tsx|jsx|vue|svelte|astro|py|rs|go|java|kt|kts|scala|c|cc|cpp|h|hpp|m|mm|cs|rb|php|sh|bash|zsh|ps1|lua|r|swift|dart|ex|exs|clj|hs|erl|jl|zig|sol|sql|proto|md|mdx|txt|rst|ya?ml|json|toml|html|css|scss|svg)$/i

export const DOC_EXT = /\.(?:md|mdx|txt|rst)$/i

function tomlString(text, key) { return new RegExp(`^\\s*${key}\\s*=\\s*["']([^"']+)["']`, 'm').exec(text)?.[1] }
function cleanReaddir(dir) { try { return readdirSync(dir).filter((n) => !isMacMetadataName(n)) } catch { return [] } }
export function hasSuffix(root, suffix) { return cleanReaddir(root).some((n) => n.endsWith(suffix)) }
export function findSuffix(root, suffix) { return cleanReaddir(root).sort().find((n) => n.endsWith(suffix)) }
export function hasPrefix(root, prefix, suffix) { return cleanReaddir(root).some((n) => n.startsWith(prefix) && n.endsWith(suffix)) }

function gradleTestEvidence(root) {
  if (existsSync(join(root, 'src', 'test'))) return true
  return ['build.gradle', 'build.gradle.kts'].some((rel) => /useJUnit|useTestNG|enableTest|tasks\.test|test\s*\{/.test(readTextSafe(join(root, rel)) ?? ''))
}

function cmakeHasTests(root) {
  return /enable_testing\s*\(|add_test\s*\(|include\s*\(\s*CTest/.test(readTextSafe(join(root, 'CMakeLists.txt')) ?? '')
    || existsSync(join(root, 'tests')) || existsSync(join(root, 'test'))
}

function hasRakeTestTarget(root) {
  const text = readTextSafe(join(root, 'Rakefile')) ?? ''
  return /^\s*task\s+:test\b|^\s*desc\s+.{0,80}\btest\b/m.test(text) || /^\s*task\s+default:/m.test(text)
}

function listXcodeSchemes(containerPath) {
  const schemesDir = join(containerPath, 'xcshareddata', 'xcschemes')
  return existsSync(schemesDir) ? cleanReaddir(schemesDir).filter((f) => f.endsWith('.xcscheme')).map((f) => f.replace(/\.xcscheme$/, '')) : []
}

function detectByManifestEntry(root, kind) {
  const entry = ECOSYSTEM_MANIFEST_BY_KIND[kind]
  if (!entry) return false
  if (entry.manifests?.some((m) => existsSync(join(root, m)))) return true
  if (entry.suffixPattern && cleanReaddir(root).some((n) => entry.suffixPattern.test(n))) return true
  return false
}

function primaryManifestOf(root, kind, fallback = null) {
  const entry = ECOSYSTEM_MANIFEST_BY_KIND[kind]
  const hit = entry?.manifests?.find((m) => existsSync(join(root, m)))
  if (hit) return hit
  if (entry?.suffixPattern) {
    const suffixHit = cleanReaddir(root).sort().find((n) => entry.suffixPattern.test(n))
    if (suffixHit) return suffixHit
  }
  return fallback ?? entry?.manifests?.[0] ?? null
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
export function resolveNodeTestCommand(scripts, packageManager, runPrefix) {
  const sc = scripts && typeof scripts === 'object' ? scripts : {}
  const isUsable = (key) => {
    const body = String(sc[key] ?? '').trim()
    if (!body || /no test specified/i.test(body)) return false
    return !isInteractiveWatchTestScript(body)
  }
  if (isUsable('test')) {
    return packageManager === 'npm' ? 'npm test' : `${packageManager} test`
  }
  for (const fallback of ['test:ci', 'test:unit', 'test:run', 'test:once']) {
    if (isUsable(fallback)) return `${runPrefix} ${fallback}`
  }
  return null
}

const ECOSYSTEM_SPECS = [
  {
    kind: 'node',
    read: (root, s) => {
      const pkg = readJsonSafe(join(root, 'package.json'))
      if (!pkg) return
      if (typeof pkg.name === 'string' && pkg.name.trim()) s.projectName = pkg.name.trim().replace(/^@[^/]+\//, '')
      if (typeof pkg.version === 'string') s.declaredVersion = pkg.version.trim()
      if (pkg.private === true) s.private = true
      const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url
      if (repo) s.declaredRepo = normalizeDeclaredRepo(repo)
      s.packageManager = s._inheritedPackageManager
        && !ECOSYSTEM_MANIFEST_BY_KIND.node.lockfiles.some((lf) => existsSync(join(root, lf)))
        ? s._inheritedPackageManager
        : resolveNodePackageManager(root, pkg)
      const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {}
      s.packageScripts = [...new Set([...(s.packageScripts ?? []), ...Object.keys(scripts)])]
      const runPrefix = s.packageManager === 'npm' ? 'npm run' : s.packageManager
      const hasNodeLockfile = ECOSYSTEM_MANIFEST_BY_KIND.node.lockfiles.some((lf) => existsSync(join(root, lf)))
      const hasNodeDeps = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].some(
        (k) => pkg[k] && typeof pkg[k] === 'object' && Object.keys(pkg[k]).length > 0,
      ) || Boolean(pkg.workspaces && (Array.isArray(pkg.workspaces) ? pkg.workspaces.length > 0 : Object.keys(pkg.workspaces).length > 0))
      if (hasNodeDeps || hasNodeLockfile) {
        s.commands.install = s.packageManager === 'npm' && existsSync(join(root, 'package-lock.json'))
          ? 'npm ci' : `${s.packageManager} install`
      }
      if (scripts.build) s.commands.build = `${runPrefix} build`
      if (scripts.typecheck) s.commands.typecheck = `${runPrefix} typecheck`
      if (scripts.lint) s.commands.lint = `${runPrefix} lint`
      const resolvedTestCmd = resolveNodeTestCommand(scripts, s.packageManager, runPrefix)
      if (resolvedTestCmd) s.commands.test = resolvedTestCmd
      if (scripts.check) s.commands.verify = `${runPrefix} check`
      else if (scripts.verify) s.commands.verify = `${runPrefix} verify`
      if (!s.private && typeof pkg.name === 'string' && typeof pkg.version === 'string') s.publishable = true
      if (pkg.engines?.node) s.runtimeRequirements.push(`Node ${pkg.engines.node}`)
    },
  },
  {
    kind: 'python',
    read: (root, s) => {
      const pyproject = join(root, 'pyproject.toml')
      if (existsSync(pyproject)) {
        const text = readTextSafe(pyproject) ?? ''
        const name = tomlString(text, 'name')
        const version = tomlString(text, 'version')
        if (name) s.projectName = name
        if (version && !s.declaredVersion) s.declaredVersion = version
        if (/\[build-system\]/.test(text) && name) s.publishable = true
        const requires = tomlString(text, 'requires-python')
        if (requires) s.runtimeRequirements.push(`Python ${requires}`)
        const urls = /\[project\.urls\]([\s\S]*?)(?:\n\[|$)/.exec(text)?.[1] ?? ''
        if (!s.declaredRepo) {
          for (const key of ['Repository', 'Source', 'Homepage', 'Home']) {
            const repo = normalizeDeclaredRepo(new RegExp(`^\\s*${key}\\s*=\\s*["']([^"']+)["']`, 'mi').exec(urls)?.[1])
            if (repo) { s.declaredRepo = repo; break }
          }
        }
      }
      if (!s.declaredRepo && existsSync(join(root, 'setup.py'))) {
        s.declaredRepo = normalizeDeclaredRepo(/url\s*=\s*["']([^"']+)["']/.exec(readTextSafe(join(root, 'setup.py')) ?? '')?.[1])
      }
      if (existsSync(join(root, 'uv.lock'))) s.commands.install ??= 'uv sync'
      else if (existsSync(join(root, 'pyproject.toml')) || existsSync(join(root, 'setup.py'))) s.commands.install ??= 'pip install -e .'
      else if (existsSync(join(root, 'requirements.txt'))) s.commands.install ??= 'pip install -r requirements.txt'
      if (hasPytestEvidence(root)) {
        const venvSub = process.platform === 'win32' ? ['.venv', 'Scripts', 'python.exe'] : ['.venv', 'bin', 'python']
        const venvPy = existsSync(join(root, ...venvSub)) ? venvSub.join(process.platform === 'win32' ? '\\' : '/') : null
        s.commands.test ??= venvPy ? `${venvPy} -m pytest` : 'pytest'
      }
    },
  },
  {
    kind: 'rust',
    read: (root, s) => {
      const text = readTextSafe(join(root, 'Cargo.toml')) ?? ''
      const name = tomlString(text, 'name')
      const version = tomlString(text, 'version')
      if (name) s.projectName = name
      if (version && !s.declaredVersion) s.declaredVersion = version
      if (/publish\s*=\s*false/.test(text)) s.private = true
      else if (name && version) s.publishable = true
      const rustVersion = tomlString(text, 'rust-version')
      if (rustVersion) s.runtimeRequirements.push(`Rust ${rustVersion}`)
      if (!s.declaredRepo) s.declaredRepo = normalizeDeclaredRepo(tomlString(text, 'repository'))
      s.commands.build ??= 'cargo build'
      s.commands.test ??= 'cargo test'
      s.commands.lint ??= 'cargo clippy -- -D warnings'
    },
  },
  {
    kind: 'go',
    read: (root, s) => {
      const text = readTextSafe(join(root, 'go.mod')) ?? ''
      const mod = /^module\s+(\S+)/m.exec(text)?.[1]
      if (mod) {
        s.projectName = mod.split('/').pop() || s.projectName
        s.declaredRepo ??= normalizeDeclaredRepo(mod)
        s.registryFree = true
      }
      const goVer = /^go\s+(\S+)/m.exec(text)?.[1]
      if (goVer) s.runtimeRequirements.push(`Go ${goVer}`)
      s.commands.build ??= 'go build ./...'
      s.commands.test ??= 'go test ./...'
    },
  },
  {
    kind: 'java',
    manifest: (root) => (existsSync(join(root, 'pom.xml')) ? 'pom.xml' : 'build.gradle'),
    read: (root, s) => {
      if (existsSync(join(root, 'pom.xml'))) {
        const mvn = resolveJavaWrapper(root, root, '', 'mvnw', 'mvnw.cmd', 'mvn')
        s.commands.build ??= `${mvn} -B package`
        if (existsSync(join(root, 'src', 'test')) || hasSuffix(root, '.java')) s.commands.test ??= `${mvn} -B test`
        s.publishable = true
        return
      }
      const gradle = resolveJavaWrapper(root, root, '', 'gradlew', 'gradlew.bat', 'gradle')
      s.commands.build ??= `${gradle} build`
      if (gradleTestEvidence(root)) s.commands.test ??= `${gradle} test`
    },
  },
  {
    kind: 'ruby',
    manifest: () => 'Gemfile',
    read: (root, s) => {
      s.commands.install ??= 'bundle install'
      if (existsSync(join(root, 'Rakefile')) && hasRakeTestTarget(root)) s.commands.test ??= 'bundle exec rake test'
      else if (existsSync(join(root, 'spec')) || hasSuffix(root, '_spec.rb')) s.commands.test ??= 'bundle exec rspec'
      if (hasSuffix(root, '.gemspec')) s.publishable = true
    },
  },
  {
    kind: 'php',
    read: (root, s) => {
      const c = readJsonSafe(join(root, 'composer.json'))
      if (c?.name) { s.projectName = c.name; s.publishable = true }
      s.commands.install ??= 'composer install'
      if (!s.declaredRepo) {
        for (const candidate of [typeof c?.repository === 'string' ? c.repository : c?.repository?.url, typeof c?.homepage === 'string' ? c.homepage : undefined]) {
          const repo = normalizeDeclaredRepo(candidate)
          if (repo) { s.declaredRepo = repo; break }
        }
      }
    },
  },
  {
    kind: 'deno',
    detect: (root) => Boolean(readDenoOrJsrManifest(root)),
    manifest: (root) => readDenoOrJsrManifest(root)?.primaryManifest ?? 'deno.json',
    read: (root, s) => {
      const info = readDenoOrJsrManifest(root)
      if (!info) return
      for (const mf of info.manifests) if (!s.manifests.includes(mf)) s.manifests.push(mf)
      if (info.name) s.projectName = info.name.replace(/^@[^/]+\//, '')
      if (info.version && !s.declaredVersion) s.declaredVersion = info.version
      if (info.exports !== undefined) s.exports = info.exports
      if (info.publishable) { s.publishable = true; s.private = false }
      const tasks = info.tasks ?? {}
      if (tasks.test) s.commands.test ??= 'deno task test'
      else if (hasSuffix(root, '_test.ts') || hasSuffix(root, '.test.ts')) s.commands.test ??= 'deno test'
      if (tasks.check) s.commands.verify ??= 'deno task check'
      if (tasks.lint) s.commands.lint ??= 'deno task lint'
      if (tasks.build) s.commands.build ??= 'deno task build'
    },
  },
  {
    kind: 'dotnet',
    manifest: (root) => findSuffix(root, '.slnx') || findSuffix(root, '.sln') || '*.csproj',
    read: (root, s) => {
      s.commands.build ??= 'dotnet build'
      if (isDotnetTestProject(root, s._dirRel ?? '')) s.commands.test ??= 'dotnet test'
      if (hasDotnetMinVer(root, s._repoRoot ?? root)) s.versionSource = 'MinVer (Git tag)'
    },
  },
  {
    kind: 'cpp',
    read: (root, s) => {
      if (existsSync(join(root, 'CMakeLists.txt'))) {
        s.commands.build ??= 'cmake -B build && cmake --build build'
        if (cmakeHasTests(root)) s.commands.test ??= 'ctest --test-dir build --output-on-failure'
      } else {
        s.commands.build ??= 'meson compile -C build'
        if (existsSync(join(root, 'test')) || existsSync(join(root, 'tests'))) s.commands.test ??= 'meson test -C build'
      }
    },
  },
  {
    kind: 'dart',
    read: (root, s) => {
      s.commands.install ??= 'dart pub get'
      if (existsSync(join(root, 'test'))) s.commands.test ??= 'dart test'
      s.publishable = true
    },
  },
  {
    kind: 'swift',
    manifest: (root) => (existsSync(join(root, 'Package.swift')) ? 'Package.swift' : (findSuffix(root, '.xcworkspace') || findSuffix(root, '.xcodeproj') || 'Package.swift')),
    read: (root, s) => {
      const hasPkg = existsSync(join(root, 'Package.swift'))
      const xcws = findSuffix(root, '.xcworkspace')
      const xcp = findSuffix(root, '.xcodeproj')
      if (xcws && !s.manifests.includes(xcws)) s.manifests.push(xcws)
      if (xcp && !s.manifests.includes(xcp)) s.manifests.push(xcp)
      if (hasPkg) {
        const text = readTextSafe(join(root, 'Package.swift')) ?? ''
        const ver = /swift-tools-version:\s*([0-9]+(?:\.[0-9]+)*)/i.exec(text)?.[1]
        if (ver) s.runtimeRequirements.push(`Swift ${ver}`)
        const pkgName = /name:\s*["']([^"']+)["']/.exec(text)?.[1]
        if (pkgName && !s.projectName) s.projectName = pkgName
        s.commands.build ??= 'swift build'
        if (existsSync(join(root, 'Tests')) || existsSync(join(root, 'Tests.swift'))) s.commands.test ??= 'swift test'
        return
      }
      const container = xcws || xcp
      if (container) {
        const schemes = listXcodeSchemes(join(root, container))
        if (schemes.length === 1) {
          s.commands.build ??= `xcodebuild ${xcws ? `-workspace "${xcws}"` : `-project "${xcp}"`} -scheme "${schemes[0]}" build`
        }
      }
    },
  },
  {
    kind: 'elixir',
    read: (root, s) => {
      s.commands.install ??= 'mix deps.get'
      if (existsSync(join(root, 'test'))) s.commands.test ??= 'mix test'
    },
  },
]

export const ECOSYSTEMS = ECOSYSTEM_SPECS.map((spec) => ({
  kind: spec.kind,
  detect: spec.detect ?? ((root) => detectByManifestEntry(root, spec.kind)),
  manifest: spec.manifest ?? ((root) => primaryManifestOf(root, spec.kind)),
  read: spec.read,
}))

export function isJunkFile(rel) {
  const p = String(rel ?? '').replace(/\\/g, '/')
  if (isMacMetadataPath(p)) return true
  if (/(^|\/)Thumbs\.db$/i.test(p)) return true
  if (/(^|\/)desktop\.ini$/i.test(p)) return true
  if (/(^|\/)\.(vscode|idea|fleet)\//.test(p)) return true
  return false
}

const PLUGIN_HINTS = [
  { kind: 'vscode-extension', marker: 'package.json', test: (root) => {
    const p = readJsonSafe(join(root, 'package.json'))
    return Boolean(p?.engines?.vscode || p?.contributes)
  } },
  { kind: 'obsidian-plugin', marker: 'manifest.json', test: (root) => {
    const m = readJsonSafe(join(root, 'manifest.json'))
    return Boolean(m && typeof m.id === 'string' && typeof m.minAppVersion === 'string')
  } },
  { kind: 'config-patch-plugin', marker: 'package.json', test: (root) => {
    const p = readJsonSafe(join(root, 'package.json'))
    return Boolean(
      p?.configPatch || p?.patchManifest || p?.pluginConfig
      || existsSync(join(root, 'plugin.patch.yml')) || existsSync(join(root, 'plugin.patch.yaml')),
    )
  } },
]

function extractSkillDescription(fmBody) {
  const lines = String(fmBody ?? '').replace(/\r\n/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const m = /^description:\s*(.*)$/.exec(lines[i])
    if (!m) continue
    const rest = m[1].trim()
    if (/^[|>][+-]?$/.test(rest) || rest === '') {
      const collected = []
      for (let j = i + 1; j < lines.length; j++) {
        if (/^[A-Za-z0-9_-]+:\s*/.test(lines[j])) break
        if (!/^\s+/.test(lines[j]) && lines[j].trim() !== '') break
        const t = lines[j].trim()
        if (t) collected.push(t)
      }
      return collected.join(' ').trim() || undefined
    }
    return rest.replace(/^['"]|['"]$/g, '').trim() || undefined
  }
  return undefined
}

export function detectSkillKind(root) {
  for (const name of ['SKILL.md', 'skill.md']) {
    const p = join(root, name)
    if (!existsSync(p)) continue
    const text = readTextSafe(p) ?? ''
    const fm = /^---\n([\s\S]*?)\n---/.exec(text.replace(/\r\n/g, '\n'))
    if (!fm) return { skillMeta: { hasValidFrontmatter: false, entry: name } }
    const nameValue = /^name:\s*(.+)$/m.exec(fm[1])?.[1]?.trim()
    const descValue = extractSkillDescription(fm[1])
    const summary = summarizeSkillDescription(descValue)
    const verValue = /^[ \t]+version:[ \t]*["']?([^"'\n]+?)["']?[ \t]*$/m.exec(fm[1])?.[1]?.trim()
    const srcValue = /^[ \t]+source:[ \t]*["']?([^"'\n]+?)["']?[ \t]*$/m.exec(fm[1])?.[1]?.trim()
    return {
      skillMeta: {
        hasValidFrontmatter: Boolean(nameValue && descValue),
        entry: name,
        name: nameValue,
        summary,
        version: verValue,
        source: srcValue,
      },
    }
  }
  return undefined
}

function detectRootWorkspaceEcosystems(root) {
  const ecos = new Set()
  const cargoToml = readTextSafe(join(root, 'Cargo.toml'))
  if (cargoToml && /^\s*\[workspace\]\s*$/m.test(cargoToml)) ecos.add('rust')
  if (existsSync(join(root, 'go.work'))) ecos.add('go')
  return ecos
}

function scanSubdirectories(root, s, fileRelList = null) {
  const filteredFiles = Array.isArray(fileRelList) ? fileRelList.filter((rel) => !isVendoredOrEmbeddedPackageDir(rel)) : null
  const rootHasManifestOrCmd = s.manifests.length > 0 || Object.keys(s.commands).length > 0
  const rootWorkspaceEcos = detectRootWorkspaceEcosystems(root)
  if (Array.isArray(s.packageScripts) && !s.packageScriptsByDir['']) {
    s.packageScriptsByDir[''] = [...s.packageScripts]
  }
  const discovery = discoverWorkspacePackages(root, filteredFiles)
  for (const pkg of discovery.packages) {
    const dir = pkg.dirRel
    if (!dir || pkg.ecosystems.length === 0 || isVendoredOrEmbeddedPackageDir(dir)) continue
    const full = join(root, dir)
    if (!existsSync(full)) continue
    const sub = newEcosystemState()
    sub._inheritedPackageManager = s.packageManager
    sub._repoRoot = root
    sub._dirRel = dir
    scanEcosystemAt(full, sub, { name: dir })
    if (sub.kinds.length === 0) continue
    for (const kind of sub.kinds) if (!s.kinds.includes(kind)) s.kinds.push(kind)
    for (const name of sub.manifests) if (!s.manifests.includes(name)) s.manifests.push(name)
    if (sub.publishable) s.publishable = true
    if (sub.private) s.private = true
    if (sub.versionSource && !s.versionSource) s.versionSource = sub.versionSource
    if (Array.isArray(sub.packageScripts)) {
      s.packageScriptsByDir[dir] = [...sub.packageScripts]
      s.packageScripts = [...new Set([...(s.packageScripts ?? []), ...sub.packageScripts])]
    }
    for (const req of sub.runtimeRequirements) {
      if (!s.runtimeRequirements.includes(req)) s.runtimeRequirements.push(req)
    }
    const coveredByRootWorkspace = rootWorkspaceEcos.size > 0 && sub.kinds.every((k) => rootWorkspaceEcos.has(k))
    if (coveredByRootWorkspace) continue
    const mergedSubCmds = { ...sub.commands }
    for (const ecoCmd of Object.values(pkg.commands ?? {})) {
      if (ecoCmd.quickTest) mergedSubCmds.test = ecoCmd.quickTest
      if (ecoCmd.fullTest) mergedSubCmds.verify = ecoCmd.fullTest
      if (ecoCmd.lint) mergedSubCmds.lint = ecoCmd.lint
      if (ecoCmd.build) mergedSubCmds.build = ecoCmd.build
    }
    s.subdirs.push({ dir, kinds: sub.kinds, commands: mergedSubCmds })
    if (!rootHasManifestOrCmd) {
      for (const [key, value] of Object.entries(mergedSubCmds)) {
        if (s.commands[key] === undefined) s.commands[key] = value
      }
    }
    if (Object.keys(mergedSubCmds).length > 0) s.commandsByEcosystem[dir] = mergedSubCmds
  }
}

function newEcosystemState() {
  return {
    projectName: undefined, kinds: [], manifests: [], commands: {}, commandsByEcosystem: {},
    runtimeRequirements: [], publishable: false, private: false, registryFree: false,
    declaredVersion: undefined, versionSource: undefined, exports: undefined,
    declaredRepo: undefined, packageManager: undefined, packageScripts: undefined,
    packageScriptsByDir: {},
    skillMeta: undefined, subdirs: [],
  }
}

function scanEcosystemAt(root, s, { name } = {}) {
  if (s.projectName === undefined) s.projectName = name ?? basename(root)
  for (const row of ECOSYSTEMS) {
    if (!row.detect(root)) continue
    s.kinds.push(row.kind)
    if (row.manifest) {
      const manifest = row.manifest(root)
      if (manifest && !s.manifests.includes(manifest)) s.manifests.push(manifest)
    }
    const scoped = {}
    const merged = s.commands
    s.commands = scoped
    try {
      row.read(root, s)
    } finally {
      s.commands = merged
    }
    for (const [key, value] of Object.entries(scoped)) {
      if (merged[key] === undefined) merged[key] = value
    }
    if (Object.keys(scoped).length > 0) s.commandsByEcosystem[row.kind] = scoped
  }
}

export function detectEcosystem(root, fileRelList = null) {
  const s = newEcosystemState()
  scanEcosystemAt(root, s)
  scanSubdirectories(root, s, fileRelList)
  for (const hint of PLUGIN_HINTS) {
    if (!hint.test(root)) continue
    if (!s.kinds.includes(hint.kind)) s.kinds.push(hint.kind)
    if (!s.manifests.includes(hint.marker)) s.manifests.push(hint.marker)
  }
  const skill = detectSkillKind(root)
  if (skill) {
    s.kinds.push('skill')
    s.skillMeta = skill.skillMeta
    if (!s.manifests.includes(skill.skillMeta.entry)) s.manifests.push(skill.skillMeta.entry)
    if (skill.skillMeta.version && !s.declaredVersion) s.declaredVersion = skill.skillMeta.version
    if (skill.skillMeta.source && !s.declaredRepo) s.declaredRepo = normalizeDeclaredRepo(skill.skillMeta.source)
    s.registryFree = true
  }
  delete s._inheritedPackageManager
  delete s._repoRoot
  delete s._dirRel
  return s
}

/** 从 CI 配置读取语言无关结构化单步命令（单源实现于 profile-sniffer.mjs，绝不跨 workflow 拼接）。 */
export function detectCiCommands(root, neutralCi = null) {
  const { commands, sources, evidence, omittedSteps } = extractStructuredCiSteps(root, { neutralCi })
  const outCommands = { ...commands }
  const outSources = { ...sources }
  for (const om of omittedSteps ?? []) {
    if (outCommands[om.kind] === undefined && om.bytes > 500) {
      outCommands[om.kind] = om.cmd
      outSources[om.kind] = om.file
    }
  }
  return { commands: outCommands, sources: outSources, evidence }
}

export function detectDeclaredTaskCommands(root, preRunners = null) {
  const { commands, sources, evidence } = preRunners ?? scanDeclaredTaskRunners(root)
  return { commands, sources, evidence }
}

/** 语言无关的命令兜底：CI 优先，其次 Makefile / justfile / Taskfile。 */
export function detectUniversalCommands(root, opts = {}) {
  const ci = detectCiCommands(root, opts.neutralCi ?? null)
  const declared = detectDeclaredTaskCommands(root, opts.runners ?? null)
  const commands = {}
  const sources = {}
  const detectionEvidence = []
  for (const key of ['test', 'lint', 'build', 'install']) {
    const from = ci.commands[key] !== undefined ? ci : (declared.commands[key] !== undefined ? declared : null)
    if (!from) continue
    commands[key] = from.commands[key]
    sources[key] = from.sources[key]
    const ev = (from.evidence ?? []).find((e) => e.kind === key)
    if (ev) detectionEvidence.push(ev)
  }
  return { commands, sources, detectionEvidence }
}

export function detectTaskEntriesDetailed(root, preRunners = null) {
  const runners = preRunners ?? scanDeclaredTaskRunners(root)
  const commands = {}
  for (const [set, bin, keys] of [[runners.makeTargets, 'make', ['test', 'build', 'lint']], [runners.justRecipes, 'just', ['test', 'build']], [runners.taskNames, 'task', ['test', 'build']]]) {
    for (const k of keys) if (set.has(k)) commands[k] ??= `${bin} ${k}`
  }
  return { commands, makeTargets: runners.makeTargets, justRecipes: runners.justRecipes, taskNames: runners.taskNames, runners }
}

function collectWorkspaceDeclaredGlobs(root) {
  const normGlob = (v) => String(v ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
  const pushClean = (out, v, skipDot = false) => { const c = normGlob(v); if (c && (!skipDot || c !== '.')) out.push(c) }
  const globs = [...parseYamlWorkspaceGlobs(root)]
  for (const p of (readJsonSafe(join(root, 'lerna.json'))?.packages ?? [])) pushClean(globs, p)
  const cargoWs = /\[workspace\]([\s\S]*?)(?:\n\[|$)/.exec(readTextSafe(join(root, 'Cargo.toml')) ?? '')?.[1] ?? ''
  const memMatch = /\bmembers\s*=\s*\[([\s\S]*?)\]/.exec(cargoWs)
  if (memMatch) for (const m of memMatch[1].matchAll(/["']([^"']+)["']/g)) pushClean(globs, m[1])
  const goWork = readTextSafe(join(root, 'go.work')) ?? ''
  for (const m of goWork.matchAll(/^\s*use\s+([^\s()]+)\s*$/gm)) pushClean(globs, m[1], true)
  for (const rawLine of (/\buse\s*\(([\s\S]*?)\)/.exec(goWork)?.[1] ?? '').split('\n')) pushClean(globs, rawLine.replace(/\/\/.*$/, ''), true)
  return [...new Set(globs)]
}

function listWorkspaceCandidateDirs(root, relFiles = null) {
  const dirs = new Map()
  const addDir = (dirRel, hasManifest) => {
    if (!dirRel) return
    dirs.set(dirRel, (dirs.get(dirRel) ?? false) || hasManifest)
  }
  if (Array.isArray(relFiles) && relFiles.length > 0) {
    for (const raw of relFiles) {
      const rel = String(raw ?? '').replace(/\\/g, '/')
      const slash = rel.lastIndexOf('/')
      if (slash <= 0) continue
      const dirRel = rel.slice(0, slash)
      const base = rel.slice(slash + 1)
      if (isVendoredOrEmbeddedPackageDir(dirRel) || dirRel.split('/').some((seg) => SKIP_DIRS.has(seg) || seg === '.git' || seg === '.worktrees' || seg === 'fixtures')) continue
      addDir(dirRel, isWorkspaceManifestFile(base))
      const parts = dirRel.split('/')
      for (let i = 1; i < parts.length; i += 1) addDir(parts.slice(0, i).join('/'), false)
    }
    return dirs
  }
  const walk = (absDir, relPrefix, depth) => {
    if (depth > 5) return
    let entries = []
    try { entries = readdirSync(absDir, { withFileTypes: true }) } catch { return }
    const hasManifest = entries.some((e) => e.isFile() && isWorkspaceManifestFile(e.name))
    if (relPrefix) addDir(relPrefix, hasManifest)
    for (const entry of entries) {
      if (!entry.isDirectory() || isMacMetadataName(entry.name) || entry.isSymbolicLink()) continue
      if (SKIP_DIRS.has(entry.name) || entry.name === 'vendor' || entry.name === 'third_party' || entry.name === '.git' || entry.name === '.worktrees' || entry.name === 'fixtures') continue
      const nextRel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name
      if (isVendoredOrEmbeddedPackageDir(nextRel)) continue
      walk(join(absDir, entry.name), nextRel, depth + 1)
    }
  }
  walk(root, '', 0)
  return dirs
}

export function detectWorkspace(root, relFiles = null) {
  const cargo = readTextSafe(join(root, 'Cargo.toml')) ?? ''
  const declaredGlobs = collectWorkspaceDeclaredGlobs(root)
  const declared = existsSync(join(root, 'pnpm-workspace.yaml'))
    || existsSync(join(root, 'lerna.json'))
    || Boolean(readJsonSafe(join(root, 'package.json'))?.workspaces)
    || Boolean(readDenoOrJsrManifest(root)?.workspace)
    || (/^\s*\[workspace\]/m.test(cargo))
    || existsSync(join(root, 'go.work'))
  const packages = []
  if (declared) {
    const patterns = declaredGlobs.length > 0 ? declaredGlobs : ['packages/*', 'apps/*', 'crates/*', 'workspaces/*']
    const candidateDirs = listWorkspaceCandidateDirs(root, relFiles)
    for (const [dirRel, hasManifest] of candidateDirs.entries()) {
      if (!hasManifest || isVendoredOrEmbeddedPackageDir(dirRel)) continue
      if (matchGlobList(dirRel, patterns)) packages.push(dirRel)
    }
    if (packages.length === 0 && declaredGlobs.length === 0) {
      for (const dir of ['packages', 'apps', 'crates', 'workspaces']) {
        const p = join(root, dir)
        if (!existsSync(p)) continue
        try {
          for (const entry of readdirSync(p, { withFileTypes: true })) {
            if (isMacMetadataName(entry.name)) continue
            if (entry.isDirectory() && candidateDirs.get(`${dir}/${entry.name}`)) packages.push(`${dir}/${entry.name}`)
          }
        } catch { /* 读不到 */ }
      }
    }
  }
  const uniqPackages = [...new Set(packages)].sort()
  return { declared, globs: declaredGlobs, totalCount: uniqPackages.length, packages: uniqPackages.slice(0, 80) }
}

const CONTAINER_FILE_RE = /^(?:Dockerfile(?:\.[^/]+)?|Containerfile(?:\.[^/]+)?|(?:docker-)?compose(?:\.[^/]+)?\.ya?ml|Earthfile|Tiltfile|\.devcontainer\/devcontainer\.json)$/i
const AUTOMATION_SCRIPT_RE = /^(?:Makefile|GNUmakefile|justfile|Justfile|Taskfile\.ya?ml|Procfile|scripts\/[^/]+\.(?:sh|bash|zsh|ps1|py|mjs|ts))$/i

export function detectArtifacts(root, ecosystem, relFiles = null) {
  const hooks = []
  const pkg = readJsonSafe(join(root, 'package.json'))
  if (pkg?.scripts) {
    for (const key of ['preinstall', 'postinstall', 'prepare']) {
      if (typeof pkg.scripts[key] === 'string') hooks.push(`${key}: ${pkg.scripts[key]}`)
    }
  }
  const filesToInspect = Array.isArray(relFiles) && relFiles.length > 0
    ? relFiles.map((r) => String(r ?? '').replace(/\\/g, '/'))
    : [
        ...cleanReaddir(root),
        ...cleanReaddir(join(root, 'scripts')).map((n) => `scripts/${n}`),
        ...(existsSync(join(root, '.devcontainer', 'devcontainer.json')) ? ['.devcontainer/devcontainer.json'] : []),
      ]
  const containerFiles = [...new Set(filesToInspect.filter((rel) => CONTAINER_FILE_RE.test(rel) || CONTAINER_FILE_RE.test(basename(rel))))].sort()
  const automationScripts = [...new Set(filesToInspect.filter((rel) => AUTOMATION_SCRIPT_RE.test(rel)))].sort()
  return {
    heavyDirsPresent: ['dist', 'build', 'out', 'target'].filter((d) => existsSync(join(root, d))),
    installHooks: hooks,
    hasNpmIgnore: existsSync(join(root, '.npmignore')),
    containerFiles,
    automationScripts,
    runtimeRequirements: ecosystem.runtimeRequirements,
    publishableManifest: ecosystem.publishable
      ? { ecosystem: ecosystem.kinds[0], file: ecosystem.manifests[0] }
      : undefined,
  }
}
