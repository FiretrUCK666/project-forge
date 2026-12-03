/**
 * profile-sniffer-ci.mjs —— 中立 CI YAML/Jenkinsfile 块解析、POSIX 内置与裸单词拦截、
 * workingDirectory 隔离与生态亲和选路辅助模块（从 `profile-sniffer.mjs` 下沉以控行 <= 650L）。
 *
 * 零第三方依赖（仅 Node 18+ 内置模块与同层叶子模块）。
 */

import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { EXTRA_CI_MANIFEST_FILES, extractYamlRunBlocks, parseCiManifestSteps } from './ci-manifest-parser.mjs'
import {
  classifyCommandText, commandHeadOf, isTestCommandIntent, splitCommandSegments,
  stripQuotedAndComment, validateExecutableCommandShape,
} from './command-lex.mjs'
import { SCRIPT_EXT_SRC } from './ecosystem-registry.mjs'
import { isMacOsJunkPath, readTextSafe } from './git.mjs'
import { stripWrapQuotes } from './profile-sniffer-packages.mjs'

export { extractYamlRunBlocks }

export const NEUTRAL_CI_CONFIGS = Object.freeze([
  '.circleci/config.yml', '.circleci/config.yaml',
  'azure-pipelines.yml', 'azure-pipelines.yaml',
  'Jenkinsfile', '.travis.yml', '.drone.yml',
  '.buildkite/pipeline.yml', '.buildkite/pipeline.yaml',
  '.woodpecker.yml',
])

export const CI_COMMAND_KINDS = [
  { key: 'test', re: /\b(?:test|tests|runtest|spec|specs|check|verify|validate|preflight|pytest|unittest|vitest|jest|mocha|rspec|ctest|phpunit)\b/i },
  { key: 'lint', re: /\b(?:lint|clippy|rubocop|eslint|oxlint|flake8|pylint|ruff|mypy|pyright|biome|format|fmt|oxfmt|dprint|hlint|vet)\b/i },
  { key: 'build', re: /\b(?:build|compile|bundle|package|make|assemble)\b/i },
  { key: 'install', re: /\b(?:install|deps|dependencies|setup|bootstrap|restore)\b/i },
]

export const HEAVY_E2E_CMD_RE = /\b(?:playwright|cypress|selenium|puppeteer|wdio|testcafe)\b|:e2e\b/i

const RUNNER_HEADS = new Set(['npm', 'pnpm', 'yarn', 'bun', 'deno', 'uv', 'poetry', 'bundle', 'npx', 'pnpx', 'pipenv', 'pdm', 'hatch', 'rye'])
const RUNNER_SUBVERBS = new Set(['run', 'exec', 'task', 'x'])
const CI_CONTROL_FLOW_RE = /(?:^|[;&|]\s*)(?:if|then|elif|else|fi|for|while|until|do|done|case|esac)\b|<<-?\s*['"]?[A-Za-z0-9_]+['"]?|;;/i

const POSIX_BUILTIN_HEADS = new Set([
  'test', '[', '[[', 'echo', 'printf', 'mkdir', 'cd', 'export', 'set', 'unset',
  'true', 'false', 'exit', 'return', 'shift', 'read', 'eval', 'source', '.',
  'pwd', 'cat', 'cp', 'mv', 'rm', 'ln', 'chmod', 'chown', 'touch', 'sleep',
  'grep', 'sed', 'awk', 'find', 'ls', 'head', 'tail', 'cut', 'tr', 'sort',
  'uniq', 'wc', 'xargs', 'tee', 'date', 'which', 'command', 'type', 'dirname',
  'basename', 'env',
])

const BARE_GENERIC_VERBS = new Set([
  'test', 'tests', 'build', 'lint', 'check', 'verify', 'install', 'compile',
  'format', 'fmt', 'run', 'clean', 'deploy', 'setup', 'bootstrap', 'package',
  'bundle', 'validate', 'spec', 'specs', 'restore', 'assemble',
])

const CMD_HEAD_TO_ECOSYSTEM = Object.freeze({
  npm: 'node', pnpm: 'node', yarn: 'node', bun: 'node', node: 'node', npx: 'node', pnpx: 'node',
  vitest: 'node', jest: 'node', mocha: 'node', eslint: 'node', oxlint: 'node', tsc: 'node', biome: 'node',
  deno: 'deno',
  pytest: 'python', python: 'python', python3: 'python', uv: 'python', poetry: 'python',
  pipenv: 'python', pdm: 'python', hatch: 'python', rye: 'python', ruff: 'python',
  mypy: 'python', pyright: 'python', flake8: 'python', pylint: 'python',
  cargo: 'rust', rustc: 'rust',
  go: 'go',
  mvn: 'java', mvnw: 'java', 'mvnw.cmd': 'java', gradle: 'java', gradlew: 'java', 'gradlew.bat': 'java',
  dotnet: 'dotnet',
  swift: 'apple',
  cmake: 'cpp', ctest: 'cpp', meson: 'cpp',
  bundle: 'ruby', rspec: 'ruby', rubocop: 'ruby', rake: 'ruby',
  composer: 'php', phpunit: 'php',
  dart: 'dart', flutter: 'dart',
  mix: 'elixir',
})

const BOT_OR_OPS_WORKFLOW_RE = /(?:^|[-_])(?:autofix|comment|comments|label|labeler|labels|triage|stale|release|publish|deploy|dependabot|welcome|lock|assign|cla|sync|bump|duplicate)(?:[-_.]|$)/i
const PRIMARY_CI_WORKFLOW_RE = /^(?:ci|test|tests|check|checks|build|lint|verify|pr)(?:[-_].*)?$/i

/** 扫描仓库中所有中立 CI 配置（支持 GitHub 可复用工作流、多 CI manifest 与 Jenkinsfile）。 */
export function scanNeutralCiSteps(repoRoot) {
  const steps = []
  const ciConfigFiles = []

  const wfDir = join(repoRoot, '.github', 'workflows')
  if (existsSync(wfDir)) {
    try {
      const wfNames = readdirSync(wfDir)
        .filter((n) => /\.ya?ml$/i.test(n) && !isMacOsJunkPath(n))
        .sort((a, b) => {
          const sa = a.replace(/\.ya?ml$/i, '')
          const sb = b.replace(/\.ya?ml$/i, '')
          const pa = PRIMARY_CI_WORKFLOW_RE.test(sa) ? 0 : 1
          const pb = PRIMARY_CI_WORKFLOW_RE.test(sb) ? 0 : 1
          return pa !== pb ? pa - pb : a.localeCompare(b)
        })
      for (const name of wfNames) {
        const rel = `.github/workflows/${name}`
        ciConfigFiles.push(rel)
        const stem = name.replace(/\.ya?ml$/i, '')
        if (BOT_OR_OPS_WORKFLOW_RE.test(stem)) continue
        const text = readTextSafe(join(wfDir, name))
        if (text) steps.push(...parseCiManifestSteps(repoRoot, rel, text).steps)
      }
    } catch { /* ignore */ }
  }

  for (const rel of [...new Set([...NEUTRAL_CI_CONFIGS, ...EXTRA_CI_MANIFEST_FILES])]) {
    const abs = join(repoRoot, rel)
    if (!existsSync(abs)) continue
    ciConfigFiles.push(rel)
    const text = readTextSafe(abs)
    if (!text) continue
    if (rel === 'Jenkinsfile') {
      text.split('\n').forEach((ln, idx) => {
        for (const m of ln.matchAll(/\bsh\s+['"]([^'"]+)['"]/g)) {
          if (m[1]?.trim()) steps.push({ file: rel, line: idx + 1, cmd: m[1].trim() })
        }
      })
    } else {
      steps.push(...parseCiManifestSteps(repoRoot, rel, text).steps)
    }
  }

  const wpDir = join(repoRoot, '.woodpecker')
  if (existsSync(wpDir)) {
    try {
      for (const name of readdirSync(wpDir).filter((n) => /\.ya?ml$/i.test(n) && !isMacOsJunkPath(n)).sort()) {
        const rel = `.woodpecker/${name}`
        ciConfigFiles.push(rel)
        const text = readTextSafe(join(wpDir, name))
        if (text) steps.push(...extractYamlRunBlocks(rel, text))
      }
    } catch { /* ignore */ }
  }

  return { steps, ciConfigFiles: [...new Set(ciConfigFiles)].sort() }
}

/** 分类 CI 单步命令类型（拦截 POSIX 内置命令头与无参数裸通用动词）。 */
export function classifyCiCommand(cmd) {
  const segs = splitCommandSegments(cmd)
  const executableSegs = []
  for (const seg of segs) {
    const words = seg.trim().split(/\s+/).filter(Boolean)
    if (words.length === 0) continue
    const headRaw = commandHeadOf(seg)
    if (!headRaw) continue
    const headBase = headRaw.split(/[/\\]/).pop().toLowerCase()
    if (POSIX_BUILTIN_HEADS.has(headBase)) continue
    if (words.length === 1 && BARE_GENERIC_VERBS.has(headBase)) continue
    executableSegs.push({ seg, words, headRaw, headBase })
  }
  if (executableSegs.length === 0) return undefined

  for (const { seg } of executableSegs) {
    const direct = classifyCommandText(seg, CI_COMMAND_KINDS)
    if (direct) return direct
  }

  for (const { words, headRaw, headBase } of executableSegs) {
    const headIdx = words.indexOf(headRaw)
    let target = null
    if (/^python3?(?:\.exe)?$/i.test(headBase)) {
      const mIdx = words.indexOf('-m', headIdx + 1)
      if (mIdx >= 0 && words[mIdx + 1]) target = words[mIdx + 1]
    } else if (RUNNER_HEADS.has(headBase)) {
      for (let i = headIdx + 1; i < words.length; i += 1) {
        const w = words[i]
        if (w.startsWith('-')) {
          if (/^--(?:prefix|dir|cwd|directory|filter|manifest-path)$/i.test(w) || w === '-C') i += 1
          continue
        }
        if (RUNNER_SUBVERBS.has(w.toLowerCase())) continue
        target = w
        break
      }
    }
    if (!target) continue
    const leaf = target.split(/[/\\]/).pop()
    for (const kind of CI_COMMAND_KINDS) {
      if (kind.re.test(leaf)) return kind.key
    }
  }
  return undefined
}

function normalizeCmdKey(cmd) {
  return String(cmd ?? '').trim().replace(/\s+/g, ' ')
}

const CI_SIDE_EFFECT_FLAG_RE = /(?:^|\s)--(?:publish|fix|allow-dirty)\b/i
const CI_FILE_REDIRECT_RE = /(?:^|\s)\d*>>?\s*(?!\/dev\/null\b|&[12]\b)[^\s&|;]+/
const CI_OPS_SCRIPT_RE = new RegExp(
  `(?:^|[\\s/"'=])(?:clear-target-dir(?:\\.[a-z0-9]+)?|github-[a-z0-9_-]+\\.[a-z0-9]+|(?:scripts|ci|hack|tools)\\/[^/\\s]*(?:clear|clean|prune|purge|release|publish|deploy|upload|notify|comment|label|tag|bump|sync|github-)[^/\\s]*\\.(?:${SCRIPT_EXT_SRC}))\\b`,
  'i',
)
const CI_STANDALONE_INSTALL_RE = /^(?:sudo\s+)?(?:pip3?|python3?\s+-m\s+pip|npm|apt-get|apt|brew)\s+(?:install|update)\b/i

function isCiSideEffectOrOpsCommand(cmd) {
  if (CI_SIDE_EFFECT_FLAG_RE.test(cmd)) return true
  const unquoted = stripQuotedAndComment(cmd)
  if (CI_FILE_REDIRECT_RE.test(unquoted)) return true
  if (CI_OPS_SCRIPT_RE.test(cmd)) return true
  const segs = splitCommandSegments(cmd)
  let hasExecutable = false
  let allInstall = true
  for (const seg of segs) {
    const cleanSeg = stripQuotedAndComment(seg).trim()
    if (!cleanSeg) continue
    if (/\bcargo(?:\.exe)?\s+(?:\+\S+\s+)?fmt\b/i.test(cleanSeg) && !/(?:^|\s)--check(?:\s|$)/.test(cleanSeg)) {
      return true
    }
    const segNoEnv = cleanSeg.replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=\S+\s+)*/, '').trim()
    const head = commandHeadOf(segNoEnv)
    const headBase = head ? head.split(/[/\\]/).pop().toLowerCase() : ''
    if (!headBase || POSIX_BUILTIN_HEADS.has(headBase)) continue
    hasExecutable = true
    if (!CI_STANDALONE_INSTALL_RE.test(segNoEnv)) allInstall = false
  }
  if (hasExecutable && allInstall) return true
  return false
}

/** 推断单条 CI 命令所属生态（通用 task runner 如 `make`/`just`/`task` 返回 `null`；未知脚本返回 `'unknown'`）。 */
export function inferCiCommandEcosystem(cmd) {
  let sawExecutable = false
  for (const seg of splitCommandSegments(cmd)) {
    const headRaw = commandHeadOf(seg)
    if (!headRaw) continue
    const base = headRaw.split(/[/\\]/).pop().toLowerCase().replace(/\.exe$/, '')
    if (POSIX_BUILTIN_HEADS.has(base)) continue
    sawExecutable = true
    if (base === 'make' || base === 'just' || base === 'task') return null
    if (CMD_HEAD_TO_ECOSYSTEM[base]) return CMD_HEAD_TO_ECOSYSTEM[base]
  }
  return sawExecutable ? 'unknown' : null
}

/** 结合根包清单生态优先选出匹配真生态的 CI 命令，未知生态脚本不得覆盖已探测主生态的验证命令。 */
export function pickRootMatchedCiCommand(ciList, rootEcos, rootManifestCmd, allManifestCmd) {
  const list = Array.isArray(ciList) ? ciList : []
  if (rootEcos && rootEcos.size > 0) {
    const exact = list.find((c) => rootEcos.has(inferCiCommandEcosystem(c)))
    if (exact) return exact
    const generic = list.find((c) => inferCiCommandEcosystem(c) === null)
    if (generic) return generic
    if (rootManifestCmd) return rootManifestCmd
    if (allManifestCmd) return allManifestCmd
    if (list.length > 0) return list[0]
    return undefined
  }
  if (list.length > 0) return list[0]
  return rootManifestCmd ?? allManifestCmd
}

/**
 * 结构化单步 CI 命令候选提取器（唯一真相源）：
 * 逐 workflow/step 提取可执行单步命令；带 `workingDirectory` 的子目录步骤仅留存 `steps[]` 不升为根 `commands`/`verifyCommands`。
 */
export function extractStructuredCiSteps(repoRoot, { neutralCi = null, maxCmdBytes = 256 } = {}) {
  const ci = neutralCi ?? scanNeutralCiSteps(repoRoot)
  const steps = []
  const omittedSteps = []
  const commands = {}
  const sources = {}
  const commandsByKind = { test: [], lint: [], build: [], install: [] }
  const verifyCommands = []
  const seenVerify = new Set()
  const e2eCommands = []
  const evidence = []

  for (const step of ci.steps ?? []) {
    const rawCmd = String(step?.cmd ?? '').trim()
    if (!rawCmd) continue
    if (/[\r\n]/.test(rawCmd) || rawCmd.includes('${{') || /(?:^|[^\\])\\\s*$/.test(rawCmd)) continue
    if (CI_CONTROL_FLOW_RE.test(rawCmd)) continue
    const normCmd = normalizeCmdKey(rawCmd)
    const byteLen = Buffer.byteLength(normCmd, 'utf8')
    if (byteLen > maxCmdBytes) {
      if (byteLen <= 4096 && validateExecutableCommandShape(normCmd, { allowNone: false }).ok && !HEAVY_E2E_CMD_RE.test(normCmd)) {
        const longKind = classifyCiCommand(normCmd)
        if (longKind) omittedSteps.push({ file: step.file, line: step.line, cmd: normCmd, kind: longKind, bytes: byteLen })
      }
      continue
    }
    if (!validateExecutableCommandShape(normCmd, { allowNone: false }).ok) continue
    if (isCiSideEffectOrOpsCommand(normCmd)) continue
    if (HEAVY_E2E_CMD_RE.test(normCmd)) {
      if (!e2eCommands.includes(normCmd)) e2eCommands.push(normCmd)
      continue
    }
    const kind = classifyCiCommand(normCmd)
    if (!kind) continue
    if (kind === 'test' && !isTestCommandIntent(normCmd)) continue
    const hasWd = Boolean(step.workingDirectory && String(step.workingDirectory).trim() && String(step.workingDirectory).trim() !== '.')
    steps.push({ file: step.file, line: step.line, cmd: normCmd, kind, ...(hasWd ? { workingDirectory: step.workingDirectory } : {}) })
    if (hasWd) continue
    if (!commandsByKind[kind].includes(normCmd)) {
      commandsByKind[kind].push(normCmd)
      evidence.push({ layer: 'ci-or-taskfile', kind, file: step.file, line: step.line, command: normCmd })
    }
    if (sources[kind] === undefined) sources[kind] = step.file
    if (kind !== 'install' && !seenVerify.has(normCmd)) {
      seenVerify.add(normCmd)
      verifyCommands.push(normCmd)
    }
  }
  for (const [kind, cmds] of Object.entries(commandsByKind)) {
    if (cmds.length > 0) commands[kind] = cmds[0]
  }
  return {
    steps,
    rawSteps: ci.steps ?? [],
    omittedSteps,
    commands,
    commandsByKind,
    sources,
    ciConfigFiles: ci.ciConfigFiles ?? [],
    evidence,
    e2eCommands,
    verifyCommands,
  }
}
