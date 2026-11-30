/**
 * profile-sniffer.mjs —— 唯一单源三层命令嗅探与全深度非 vendor 子包探测器。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），零平台禁词（使用中性 CI 配置清单）：
 *   Layer 1: AGENTS.md `## Dev Profile`
 *   Layer 2: 中性 CI 配置（2/4 空格 YAML、Jenkinsfile）+ Taskfile / Makefile / justfile
 *   Layer 3: 全深度递归包清单探测（跳过 COMMON_SKIP_DIRS 与 vendor/examples 等参考目录，Windows 安全）
 */

import { existsSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'

import { posixPath, readJsonSafe, readTextSafe } from './git.mjs'
import {
  HEAVY_E2E_CMD_RE,
  NEUTRAL_CI_CONFIGS,
  classifyCiCommand,
  extractStructuredCiSteps,
  extractYamlRunBlocks,
  pickRootMatchedCiCommand,
  scanNeutralCiSteps,
} from './profile-sniffer-ci.mjs'
import {
  ECOSYSTEM_MANIFEST_BY_KIND,
  ECOSYSTEM_MANIFEST_TABLE,
  VENDOR_OR_EXAMPLE_SKIP_DIRS,
  WORKSPACE_MANIFEST_NAMES,
  detectNonNodePackageCommands,
  groupPackageManifests,
  hasDotnetMinVer,
  hasPytestEvidence,
  isDotnetTestProject,
  isInteractiveWatchTestScript,
  isWorkspaceManifestFile,
  parseYamlWorkspaceGlobs,
  readDenoOrJsrManifest,
  readJsoncSafe,
  resolveJavaWrapper,
  resolveNodePackageManager,
  resolveNodeTestCommand,
  resolvePythonTestCommand,
  stripInlineYamlComment,
  stripWrapQuotes,
} from './profile-sniffer-packages.mjs'

export {
  ECOSYSTEM_MANIFEST_BY_KIND,
  ECOSYSTEM_MANIFEST_TABLE,
  NEUTRAL_CI_CONFIGS,
  VENDOR_OR_EXAMPLE_SKIP_DIRS,
  WORKSPACE_MANIFEST_NAMES,
  classifyCiCommand,
  extractStructuredCiSteps,
  extractYamlRunBlocks,
  hasDotnetMinVer,
  hasPytestEvidence,
  isDotnetTestProject,
  isInteractiveWatchTestScript,
  isWorkspaceManifestFile,
  parseYamlWorkspaceGlobs,
  readDenoOrJsrManifest,
  readJsoncSafe,
  resolveJavaWrapper,
  resolveNodePackageManager,
  resolveNodeTestCommand,
  resolvePythonTestCommand,
  scanNeutralCiSteps,
  stripInlineYamlComment,
  stripWrapQuotes,
}

const TASKFILE_ALIASES = {
  test: ['test', 'tests', 'check', 'verify', 'spec', 'specs', 'runtest', 'unittest'],
  lint: ['lint', 'vet', 'fmt-check', 'format-check', 'style'],
  build: ['build', 'all', 'compile', 'dist'],
  install: ['install', 'deps', 'dependencies', 'setup', 'bootstrap'],
}

/** 提取根级 Makefile / justfile / Taskfile 任务入口（带行号证据）。 */
export function scanDeclaredTaskRunners(repoRoot) {
  const commands = {}
  const sources = {}
  const evidence = []
  const makeTargets = new Set()
  const justRecipes = new Set()
  const taskNames = new Set()
  const runners = []

  const findLine = (lines, re) => {
    const idx = lines.findIndex((l) => re.test(l))
    return idx >= 0 ? idx + 1 : 1
  }

  const makefile = ['Makefile', 'GNUmakefile', 'makefile'].find((n) => existsSync(join(repoRoot, n)))
  if (makefile) {
    const text = readTextSafe(join(repoRoot, makefile)) ?? ''
    for (const m of text.matchAll(/^([A-Za-z0-9_.-]+)\s*:(?!=)/gm)) {
      if (!m[1].startsWith('.')) makeTargets.add(m[1])
    }
    runners.push({ runner: 'make', file: makefile, names: makeTargets, lines: text.split('\n') })
  }
  const justfile = ['justfile', 'Justfile', '.justfile'].find((n) => existsSync(join(repoRoot, n)))
  if (justfile) {
    const text = readTextSafe(join(repoRoot, justfile)) ?? ''
    for (const m of text.matchAll(/^@?([A-Za-z0-9_-]+)(?:\s+[^:\n]*)?:(?!=)/gm)) justRecipes.add(m[1])
    runners.push({ runner: 'just', file: justfile, names: justRecipes, lines: text.split('\n') })
  }
  const taskfile = ['Taskfile.yml', 'Taskfile.yaml'].find((n) => existsSync(join(repoRoot, n)))
  if (taskfile) {
    const text = readTextSafe(join(repoRoot, taskfile)) ?? ''
    const tasksSec = /\ntasks:\s*\n([\s\S]*?)(?:\n[a-z]+:|\s*$)/.exec(`\n${text}`)
    if (tasksSec) {
      for (const m of tasksSec[1].matchAll(/^ {2,4}([A-Za-z0-9_.-]+)\s*:/gm)) taskNames.add(m[1])
    }
    runners.push({ runner: 'task', file: taskfile, names: taskNames, lines: text.split('\n') })
  }

  for (const { runner, file, names, lines } of runners) {
    for (const [kind, aliases] of Object.entries(TASKFILE_ALIASES)) {
      if (commands[kind] !== undefined) continue
      const hit = aliases.find((alias) => names.has(alias))
      if (!hit) continue
      const cmd = `${runner} ${hit}`
      commands[kind] = cmd
      sources[kind] = file
      const lineNo = findLine(lines, new RegExp(`^\\s*@?${hit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:`))
      evidence.push({ layer: 'ci-or-taskfile', kind, file, line: lineNo, command: cmd })
    }
  }

  return { commands, sources, evidence, makeTargets, justRecipes, taskNames }
}

function detectNodePackageCommands(repoRoot, dirRel, rootPm) {
  const absDir = dirRel ? join(repoRoot, dirRel) : repoRoot
  const pkg = readJsonSafe(join(absDir, 'package.json'))
  if (!pkg) return null
  const hasLocalPmHint = existsSync(join(absDir, 'pnpm-lock.yaml')) || existsSync(join(absDir, 'pnpm-workspace.yaml'))
    || existsSync(join(absDir, 'yarn.lock')) || existsSync(join(absDir, 'bun.lock')) || existsSync(join(absDir, 'bun.lockb'))
    || existsSync(join(absDir, 'package-lock.json')) || typeof pkg.packageManager === 'string'
  const pm = hasLocalPmHint ? resolveNodePackageManager(absDir, pkg) : (rootPm ?? 'npm')
  const prefixArg = dirRel
    ? (pm === 'npm' ? ` --prefix ${dirRel}` : pm === 'pnpm' ? ` --dir ${dirRel}` : ` --cwd ${dirRel}`)
    : ''
  const wrapDir = (subCmd) => `${pm}${prefixArg} ${subCmd}`
  const scripts = pkg.scripts ?? {}
  const quickTest = resolveNodeTestCommand(scripts, pm, null, { wrapSubCmd: wrapDir }) ?? undefined
  let fullTest
  let lint
  let build
  if (scripts.check) fullTest = wrapDir(pm === 'npm' ? 'run check' : 'check')
  else if (scripts.verify) fullTest = wrapDir(pm === 'npm' ? 'run verify' : 'verify')
  else if (scripts.ci) fullTest = wrapDir(pm === 'npm' ? 'run ci' : 'ci')
  if (scripts.lint) lint = wrapDir(pm === 'npm' ? 'run lint' : 'lint')
  if (scripts.build) build = wrapDir(pm === 'npm' ? 'run build' : 'build')
  return { name: pkg.name ?? (dirRel || 'root'), scripts: Object.keys(scripts), pm, quickTest, fullTest, lint, build }
}

/** 动态发现全仓库多语言包清单与任务入口（全深度、跳过 vendor/examples 等参考目录，Windows 安全无 subshell cd）。 */
export function discoverWorkspacePackages(repoRoot, fileRelList = null) {
  const byDir = groupPackageManifests(repoRoot, fileRelList)
  const rootPm = resolveNodePackageManager(repoRoot)
  const packages = []
  const allEcosystems = new Set()

  for (const bucket of [...byDir.values()].sort((a, b) => a.dirRel.localeCompare(b.dirRel))) {
    for (const eco of bucket.ecosystems) allEcosystems.add(eco)
    if (bucket.ecosystems.has('node')) {
      const nodeInfo = detectNodePackageCommands(repoRoot, bucket.dirRel, rootPm)
      if (nodeInfo) { bucket.name = nodeInfo.name; bucket.commands.node = nodeInfo }
    }
    detectNonNodePackageCommands(repoRoot, bucket)
    packages.push({
      dirRel: bucket.dirRel,
      name: bucket.name ?? (bucket.dirRel || basename(repoRoot)),
      ecosystems: [...bucket.ecosystems].sort(),
      manifests: bucket.manifests.sort(),
      lockfiles: [...new Set(bucket.lockfiles)].sort(),
      commands: bucket.commands,
    })
  }

  return {
    packages,
    ecosystems: [...allEcosystems].sort(),
    workspaceGlobs: parseYamlWorkspaceGlobs(repoRoot),
  }
}

const HEAVY_E2E_SEG_RE = /(?:^|\/)(?:e2e|webtest|web-tests?|browser-tests?|playwright|cypress|selenium)(?:\/|$)/i

function isHeavyE2ePackage(pkg, cmdObj) {
  const dirRel = String(pkg?.dirRel ?? '')
  const pkgName = String(pkg?.name ?? '')
  if (HEAVY_E2E_SEG_RE.test(dirRel) || /(?:^|[-_/])(?:e2e|webtest)$/i.test(pkgName)) return true
  const cmds = [cmdObj?.quickTest, cmdObj?.fullTest].filter(Boolean)
  return cmds.some((c) => HEAVY_E2E_CMD_RE.test(String(c)))
}

/** 统一三层优先级命令嗅探：Dev Profile / 中立 CI + Taskfile / 递归子包清单（根清单生态优先）。 */
export function sniffLayeredCommands(repoRoot, { profile = null, fileRelList = null } = {}) {
  const structuredCi = extractStructuredCiSteps(repoRoot)
  const taskRunners = scanDeclaredTaskRunners(repoRoot)
  const discovery = discoverWorkspacePackages(repoRoot, fileRelList)
  const detectionEvidence = [...structuredCi.evidence]
  const ciCommands = { ...structuredCi.commands }
  const ciSources = { ...structuredCi.sources }
  const ciCommandsByKind = {
    test: [...structuredCi.commandsByKind.test],
    lint: [...structuredCi.commandsByKind.lint],
    build: [...structuredCi.commandsByKind.build],
    install: [...structuredCi.commandsByKind.install],
  }
  const ciVerifyCommands = [...structuredCi.verifyCommands]
  const seenVerify = new Set(ciVerifyCommands)
  const ciE2eCommands = [...structuredCi.e2eCommands]

  for (const ev of taskRunners.evidence) {
    if (ciCommands[ev.kind] === undefined) {
      ciCommands[ev.kind] = ev.command
      ciSources[ev.kind] = ev.file
    }
    if (!ciCommandsByKind[ev.kind].includes(ev.command)) ciCommandsByKind[ev.kind].push(ev.command)
    if (ev.kind !== 'install' && !seenVerify.has(ev.command)) { seenVerify.add(ev.command); ciVerifyCommands.push(ev.command) }
    detectionEvidence.push(ev)
  }

  const pkgQuick = []
  const pkgFull = []
  const pkgLint = []
  const pkgBuild = []
  const rootPkgQuick = []
  const rootPkgFull = []
  const rootPkgLint = []
  const rootPkgBuild = []
  const rootEcos = new Set()
  const e2eCommands = [...ciE2eCommands]
  const e2ePackages = []
  for (const pkg of discovery.packages) {
    const isRootPkg = !pkg.dirRel
    if (isRootPkg) for (const eco of pkg.ecosystems ?? []) rootEcos.add(eco)
    const mFile = pkg.dirRel ? `${pkg.dirRel}/${pkg.manifests[0] ?? ''}` : (pkg.manifests[0] ?? '')
    for (const c of Object.values(pkg.commands)) {
      if (isHeavyE2ePackage(pkg, c)) {
        if (pkg.dirRel && !e2ePackages.includes(pkg.dirRel)) e2ePackages.push(pkg.dirRel)
        for (const cmd of [c.quickTest, c.fullTest]) {
          if (cmd && !e2eCommands.includes(cmd)) {
            e2eCommands.push(cmd)
            detectionEvidence.push({ layer: 'manifest-e2e', kind: 'e2e', file: mFile, line: 1, command: cmd })
          }
        }
        continue
      }
      if (c.quickTest && !pkgQuick.includes(c.quickTest)) {
        pkgQuick.push(c.quickTest)
        if (isRootPkg) rootPkgQuick.push(c.quickTest)
        detectionEvidence.push({ layer: 'manifest', kind: 'test', file: mFile, line: 1, command: c.quickTest })
      }
      if (c.fullTest && !pkgFull.includes(c.fullTest)) {
        pkgFull.push(c.fullTest)
        if (isRootPkg) rootPkgFull.push(c.fullTest)
        detectionEvidence.push({ layer: 'manifest', kind: 'verify', file: mFile, line: 1, command: c.fullTest })
      }
      if (c.lint && !pkgLint.includes(c.lint)) {
        pkgLint.push(c.lint)
        if (isRootPkg) rootPkgLint.push(c.lint)
        detectionEvidence.push({ layer: 'manifest', kind: 'lint', file: mFile, line: 1, command: c.lint })
      }
      if (c.build && !pkgBuild.includes(c.build)) {
        pkgBuild.push(c.build)
        if (isRootPkg) rootPkgBuild.push(c.build)
        detectionEvidence.push({ layer: 'manifest', kind: 'build', file: mFile, line: 1, command: c.build })
      }
    }
  }
  if (pkgQuick.length === 0 && existsSync(join(repoRoot, 'test'))) {
    try {
      if (readdirSync(join(repoRoot, 'test')).some((n) => /\.(?:m?js|cjs|ts)$/i.test(n))) {
        pkgQuick.push('node --test')
        rootPkgQuick.push('node --test')
        detectionEvidence.push({ layer: 'manifest', kind: 'test', file: 'test/', line: 1, command: 'node --test' })
      }
    } catch { /* ignore */ }
  }
  if (profile) {
    const aLines = (readTextSafe(join(repoRoot, 'AGENTS.md')) ?? '').split('\n')
    for (const [key, prop] of [['quick-test', 'quickTest'], ['full-test', 'fullTest'], ['smoke-verify', 'smokeVerify'], ['merge-gate', 'mergeGate']]) {
      if (profile[prop]) {
        const idx = aLines.findIndex((l) => new RegExp(`^\\s*(?:[-*]\\s+)?\`?${key}\`?\\s*:`, 'i').test(l))
        detectionEvidence.unshift({ layer: 'dev-profile', kind: key, file: 'AGENTS.md', line: idx >= 0 ? idx + 1 : 1, command: profile[prop] })
      }
    }
  }

  const rootQuickStr = rootPkgQuick.length > 0 ? rootPkgQuick.join(' && ') : undefined
  const allQuickStr = pkgQuick.length > 0 ? pkgQuick.join(' && ') : undefined
  const rootFullStr = rootPkgFull.length > 0 ? rootPkgFull.join(' && ') : undefined
  const allFullStr = pkgFull.length > 0 ? pkgFull.join(' && ') : undefined
  const rootLintStr = rootPkgLint.length > 0 ? rootPkgLint.join(' && ') : undefined
  const allLintStr = pkgLint.length > 0 ? pkgLint.join(' && ') : undefined
  const rootBuildStr = rootPkgBuild.length > 0 ? rootPkgBuild.join(' && ') : undefined
  const allBuildStr = pkgBuild.length > 0 ? pkgBuild.join(' && ') : undefined

  const quickTest = pickRootMatchedCiCommand(ciCommandsByKind.test, rootEcos, rootQuickStr, allQuickStr)
  const lint = pickRootMatchedCiCommand(ciCommandsByKind.lint, rootEcos, rootLintStr, allLintStr)
  const build = pickRootMatchedCiCommand(ciCommandsByKind.build, rootEcos, rootBuildStr, allBuildStr)
  const fullTest = (allFullStr ?? rootFullStr) ?? quickTest

  return {
    quickTest,
    fullTest,
    lint,
    build,
    install: ciCommands.install,
    e2eTest: e2eCommands.length > 0 ? e2eCommands.join(' && ') : undefined,
    e2eCommands, e2ePackages, ciVerifyCommands, ciCommandsByKind,
    kinds: discovery.ecosystems, packages: discovery.packages,
    ciCommands, ciSources, taskRunners, detectionEvidence,
  }
}

const E2E_FILE_SUFFIX_RE = /\.(?:e2e|browser)\.(?:test|spec)\.[^/]+$|\.(?:e2e|cy)\.[^/]+$/i
const INT_FILE_SUFFIX_RE = /\.(?:integration|int)\.(?:test|spec)\.[^/]+$/i

function extractPathArgsFromScript(scriptStr) {
  const dirs = []
  for (const tok of String(scriptStr ?? '').split(/\s+/)) {
    const clean = posixPath(tok.replace(/^['"`]|['"`]$/g, '')).replace(/^\.\//, '').replace(/\/+$/, '')
    if (!clean || clean.startsWith('-') || /^(?:node|npx|npm|pnpm|yarn|bun|vitest|jest|mocha|pytest|playwright|cypress|cargo|go|run|test|exec|uv|poetry)$/i.test(clean)) continue
    if (clean.includes('/') || /^(?:test|tests|e2e|integration|unit|spec|specs|cypress)$/i.test(clean)) dirs.push(clean.replace(/\/\*+$/, ''))
  }
  return [...new Set(dirs)]
}

/** 探测目标仓实际已配置的原生静态/类型校验工具（仅返回 `{ configured, hasNativeConfig }`，不做 `.agents/` 配置文本猜测）。 */
export function detectOptionalNativeCheckers(repoRoot) {
  const configured = []
  const pkg = readJsonSafe(join(repoRoot, 'package.json'))
  const scripts = (pkg && typeof pkg.scripts === 'object' && pkg.scripts) ? pkg.scripts : {}
  const pm = resolveNodePackageManager(repoRoot, pkg)
  const runScript = (name) => (pm === 'npm' ? `npm run ${name}` : `${pm} ${name}`)
  const hasFile = (...names) => names.find((n) => existsSync(join(repoRoot, n)))

  const oxlintCfg = hasFile('.oxlintrc.json', '.oxlintrc.jsonc', 'oxlint.config.ts', 'oxlint.config.mts', 'oxlint.config.js', 'oxlint.config.mjs')
    || (pkg?.oxlint ? 'package.json' : null)
  if (oxlintCfg) {
    configured.push({ id: 'oxlint', tool: 'oxlint', configFile: oxlintCfg, command: scripts.lint ? runScript('lint') : null, declared: Boolean(scripts.lint) })
  }

  const oxfmtCfg = hasFile('.oxfmtrc.json', '.oxfmtrc.jsonc', '.oxfmtrc', 'oxfmt.config.ts', 'oxfmt.config.js', 'oxfmt.config.mjs')
  if (oxfmtCfg) {
    configured.push({ id: 'oxfmt', tool: 'oxfmt', configFile: oxfmtCfg, command: scripts.fmt ? runScript('fmt') : null, declared: Boolean(scripts.fmt) })
  }

  const eslintCfg = hasFile('eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', 'eslint.config.ts', '.eslintrc.json', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc.yml', '.eslintrc.yaml')
  const eslintIgnore = hasFile('.eslintignore')
  if (eslintCfg || eslintIgnore || scripts.lint) {
    const cfg = eslintCfg ?? eslintIgnore ?? 'package.json'
    configured.push({ id: 'eslint', tool: 'eslint', configFile: cfg, command: scripts.lint ? runScript('lint') : null, declared: Boolean(scripts.lint) })
  }

  const biomeCfg = hasFile('biome.json', 'biome.jsonc')
  if (biomeCfg) {
    configured.push({ id: 'biome', tool: 'biome', configFile: biomeCfg, command: scripts.lint ? runScript('lint') : null, declared: Boolean(scripts.lint) })
  }

  const dprintCfg = hasFile('dprint.json', 'dprint.jsonc')
  if (dprintCfg) {
    configured.push({ id: 'dprint', tool: 'dprint', configFile: dprintCfg, command: scripts.fmt ? runScript('fmt') : null, declared: Boolean(scripts.fmt) })
  }

  const tsCfg = hasFile('tsconfig.json')
  if (tsCfg) {
    const tcKey = ['typecheck', 'type-check', 'check-types'].find((k) => scripts[k])
    configured.push({ id: 'typescript', tool: 'tsc', configFile: tsCfg, command: tcKey ? runScript(tcKey) : null, declared: Boolean(tcKey) })
  }

  const pyProj = readTextSafe(join(repoRoot, 'pyproject.toml')) ?? ''
  const setupCfg = readTextSafe(join(repoRoot, 'setup.cfg')) ?? ''
  const ruffCfg = hasFile('ruff.toml', '.ruff.toml') || (/\[tool\.ruff\b/.test(pyProj) ? 'pyproject.toml' : null)
  if (ruffCfg) {
    configured.push({ id: 'ruff', tool: 'ruff', configFile: ruffCfg, command: 'ruff check .', declared: true })
  }
  const mypyCfg = hasFile('mypy.ini', '.mypy.ini') || (/\[tool\.mypy\b/.test(pyProj) ? 'pyproject.toml' : (/\[mypy\b/.test(setupCfg) ? 'setup.cfg' : null))
  if (mypyCfg) {
    configured.push({ id: 'mypy', tool: 'mypy', configFile: mypyCfg, command: 'mypy .', declared: true })
  }
  const pyrightCfg = hasFile('pyrightconfig.json') || (/\[tool\.pyright\b/.test(pyProj) ? 'pyproject.toml' : null)
  if (pyrightCfg) {
    configured.push({ id: 'pyright', tool: 'pyright', configFile: pyrightCfg, command: 'pyright', declared: true })
  }
  const preCommitCfg = hasFile('.pre-commit-config.yaml', '.pre-commit-config.yml')
  if (preCommitCfg) {
    configured.push({ id: 'pre-commit', tool: 'pre-commit', configFile: preCommitCfg, command: 'pre-commit run --all-files', declared: true })
  }
  const mdLintCfg = hasFile('.markdownlint.json', '.markdownlint.jsonc', '.markdownlint.yaml', '.markdownlint.yml', '.markdownlintrc')
  const mdLintIgnore = hasFile('.markdownlintignore')
  if (mdLintCfg || mdLintIgnore) {
    const targetMdCfg = mdLintCfg ?? mdLintIgnore
    configured.push({ id: 'markdownlint', tool: 'markdownlint', configFile: targetMdCfg, command: null, declared: true })
  }
  const prettierCfg = hasFile(
    '.prettierrc', '.prettierrc.json', '.prettierrc.yml', '.prettierrc.yaml', '.prettierrc.json5',
    '.prettierrc.js', '.prettierrc.cjs', '.prettierrc.mjs', '.prettierrc.ts',
    'prettier.config.js', 'prettier.config.cjs', 'prettier.config.mjs', 'prettier.config.ts',
  ) || (pkg?.prettier ? 'package.json' : null)
  const prettierIgnore = hasFile('.prettierignore')
  if (prettierCfg || prettierIgnore) {
    const targetPrettierCfg = prettierCfg ?? prettierIgnore
    const fmtKey = scripts.format ? 'format' : (scripts.fmt ? 'fmt' : null)
    configured.push({ id: 'prettier', tool: 'prettier', configFile: targetPrettierCfg, command: fmtKey ? runScript(fmtKey) : null, declared: Boolean(fmtKey) })
  }
  if (existsSync(join(repoRoot, 'Cargo.toml'))) configured.push({ id: 'clippy', tool: 'cargo-clippy', configFile: 'Cargo.toml', command: 'cargo clippy --all-targets', declared: true })
  if (existsSync(join(repoRoot, 'go.mod'))) configured.push({ id: 'go-vet', tool: 'go-vet', configFile: 'go.mod', command: 'go vet ./...', declared: true })
  return { configured, hasNativeConfig: configured.length > 0 }
}

/** 探测目标仓测试分层元数据（package.json 脚本、测试框架配置、Pytest markers、Cargo/Go 结构）。 */
export function detectTestTierMetadata(repoRoot, fileRelList = null) {
  const unitDirs = new Set()
  const integrationDirs = new Set()
  const e2eDirs = new Set()
  const scriptsByTier = { unit: [], integration: [], e2e: [] }
  const pytestMarkers = new Set()
  const pkg = readJsonSafe(join(repoRoot, 'package.json'))
  const scripts = (pkg && typeof pkg.scripts === 'object' && pkg.scripts) ? pkg.scripts : {}
  for (const [name, cmd] of Object.entries(scripts)) {
    const low = name.toLowerCase()
    const val = String(cmd ?? '')
    if (/^(?:test:)?e2e$|^test:(?:browser|ui|playwright|cypress)$/i.test(low) || HEAVY_E2E_CMD_RE.test(val)) {
      scriptsByTier.e2e.push({ name, cmd: val })
      for (const d of extractPathArgsFromScript(val)) e2eDirs.add(d)
    } else if (/^test:(?:int|integration|it|api|db)$|^integration$/i.test(low)) {
      scriptsByTier.integration.push({ name, cmd: val })
      for (const d of extractPathArgsFromScript(val)) integrationDirs.add(d)
    } else if (/^test:unit$|^unit$/i.test(low)) {
      scriptsByTier.unit.push({ name, cmd: val })
      for (const d of extractPathArgsFromScript(val)) unitDirs.add(d)
    }
  }
  for (const cfgName of ['playwright.config.ts', 'playwright.config.js', 'playwright.config.mjs', 'cypress.config.ts', 'cypress.config.js', 'cypress.config.mjs']) {
    const txt = readTextSafe(join(repoRoot, cfgName))
    if (!txt) continue
    const td = /\btestDir\s*:\s*['"]([^'"]+)['"]/.exec(txt)?.[1]
    if (td) e2eDirs.add(posixPath(td).replace(/^\.\//, '').replace(/\/+$/, ''))
    const spec = /\bspecPattern\s*:\s*['"]([^'"]+)['"]/.exec(txt)?.[1]
    if (spec) e2eDirs.add(posixPath(spec).replace(/^\.\//, '').split('/')[0])
  }
  for (const cfgName of ['vitest.config.ts', 'vitest.config.js', 'vitest.config.mjs', 'jest.config.js', 'jest.config.cjs', 'jest.config.mjs', 'jest.config.ts']) {
    const txt = readTextSafe(join(repoRoot, cfgName))
    if (!txt) continue
    for (const m of txt.matchAll(/name\s*:\s*['"](unit|integration|e2e)['"][\s\S]{0,200}?(?:include|testMatch|roots)\s*:\s*\[\s*['"]([^'"]+)['"]/gi)) {
      const base = posixPath(m[2]).replace(/^\.\//, '').replace(/^<rootDir>\//, '').split(/[*?]/)[0].replace(/\/+$/, '')
      if (!base) continue
      const t = m[1].toLowerCase()
      if (t === 'e2e') e2eDirs.add(base)
      else if (t === 'integration') integrationDirs.add(base)
      else unitDirs.add(base)
    }
  }
  for (const pyCfg of ['pytest.ini', 'pyproject.toml', 'setup.cfg']) {
    const txt = readTextSafe(join(repoRoot, pyCfg))
    if (txt) for (const m of txt.matchAll(/^\s*(e2e|integration|unit|slow|browser)\s*:/gim)) pytestMarkers.add(m[1].toLowerCase())
  }
  const relList = Array.isArray(fileRelList) ? fileRelList.map((f) => posixPath(String(f ?? '')).replace(/^\.\//, '')) : []
  const hasCargo = existsSync(join(repoRoot, 'Cargo.toml')) || relList.some((r) => r === 'Cargo.toml' || r.endsWith('/Cargo.toml'))
  const hasGoMod = existsSync(join(repoRoot, 'go.mod')) || relList.some((r) => r === 'go.mod' || r.endsWith('/go.mod'))
  const hasMultiTierConfig = scriptsByTier.e2e.length > 0 || scriptsByTier.integration.length > 0
    || e2eDirs.size > 0 || integrationDirs.size > 0 || pytestMarkers.has('e2e') || pytestMarkers.has('integration')
  return {
    unitDirs: [...unitDirs], integrationDirs: [...integrationDirs], e2eDirs: [...e2eDirs],
    scriptsByTier, pytestMarkers: [...pytestMarkers], hasCargo, hasGoMod, hasMultiTierConfig,
    fileCountHint: Array.isArray(fileRelList) ? fileRelList.length : null,
  }
}

/** 结合仓库测试分层元数据与文件级标记精准判定单个测试文件层级（unit / integration / e2e）。 */
export function classifyTestFileTier(relFile, fileText = '', tierMeta = null) {
  const rel = posixPath(relFile).replace(/^\.\//, '')
  const ext = rel.split('.').pop()?.toLowerCase() ?? ''
  const txt = String(fileText ?? '')
  const dirMatches = (dirs) => (dirs ?? []).some((d) => rel === d || rel.startsWith(`${d}/`))
  if (ext === 'go') {
    const tagM = /^\/\/(?:go:build|\s*\+build)\s+(.+)$/m.exec(txt.split('\n').slice(0, 12).join('\n'))
    if (tagM) {
      if (/\be2e\b/i.test(tagM[1])) return { tier: 'e2e', reason: 'go-build-tag' }
      if (/\b(?:integration|functional|acceptance)\b/i.test(tagM[1])) return { tier: 'integration', reason: 'go-build-tag' }
    }
  }
  if (ext === 'py') {
    if (/@pytest\.mark\.(?:e2e|browser|playwright|selenium)\b/.test(txt)) return { tier: 'e2e', reason: 'pytest-marker' }
    if (/@pytest\.mark\.(?:integration|slow|db)\b/.test(txt)) return { tier: 'integration', reason: 'pytest-marker' }
  }
  if (dirMatches(tierMeta?.e2eDirs)) return { tier: 'e2e', reason: 'config-e2e-dir' }
  if (dirMatches(tierMeta?.integrationDirs)) return { tier: 'integration', reason: 'config-integration-dir' }
  if (dirMatches(tierMeta?.unitDirs)) return { tier: 'unit', reason: 'config-unit-dir' }
  if (ext === 'rs') {
    if (rel.startsWith('tests/') || rel.includes('/tests/')) return { tier: 'integration', reason: 'cargo-tests-dir' }
    if (tierMeta?.hasCargo) return { tier: 'unit', reason: 'cargo-lib-unit' }
  }
  if (E2E_FILE_SUFFIX_RE.test(rel)) return { tier: 'e2e', reason: 'explicit-e2e-suffix' }
  if (INT_FILE_SUFFIX_RE.test(rel)) return { tier: 'integration', reason: 'explicit-integration-suffix' }
  return { tier: 'unit', reason: 'default-unit' }
}
