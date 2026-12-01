/**
 * profile-sniffer-ci.mjs —— 中立 CI YAML/Jenkinsfile 块解析、POSIX 内置与裸单词拦截、
 * workingDirectory 隔离与生态亲和选路辅助模块（从 `profile-sniffer.mjs` 下沉以控行 <= 650L）。
 *
 * 零第三方依赖（仅 Node 18+ 内置模块与同层叶子模块）。
 */

import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import {
  classifyCommandText, commandHeadOf, isTestCommandIntent, splitCommandSegments,
  stripQuotedAndComment, validateExecutableCommandShape,
} from './command-lex.mjs'
import { SCRIPT_EXT_SRC } from './ecosystem-registry.mjs'
import { isMacOsJunkPath, readTextSafe } from './git.mjs'
import { stripWrapQuotes } from './profile-sniffer-packages.mjs'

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

/** 兼容 2 空格 / 4 空格 / 混合缩进 YAML 的 `run:` / `script:` / `commands:` / `command:` 提取器（跳过 `jobs.<name>:` 键）。 */
export function extractYamlRunBlocks(relFile, text) {
  const steps = []
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
  const stepMappingKeyRe = /^(?:name|command|shell|working[-_]directory|environment|env|when|no_output_timeout|background|if|id|continue-on-error)\s*:/i
  let inJobs = false
  let inJobDefaultsRun = false
  let jobWorkingDir = null
  let stepWorkingDir = null
  let stepBaseIndent = -1
  const pushStep = (lineNo, cmdText) => {
    const wd = stepWorkingDir ?? jobWorkingDir ?? null
    steps.push({ file: relFile, line: lineNo, cmd: cmdText, ...(wd ? { workingDirectory: wd } : {}) })
  }
  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i]
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const lineIndent = rawLine.length - rawLine.trimStart().length
    if (lineIndent === 0 && /^jobs\s*:/.test(trimmed)) { inJobs = true; continue }
    if (lineIndent === 0 && /^[A-Za-z0-9_-]+\s*:/.test(trimmed)) { inJobs = false; inJobDefaultsRun = false; jobWorkingDir = null }
    if (inJobs && lineIndent === 2 && /^[A-Za-z0-9_-]+\s*:/.test(trimmed)) {
      jobWorkingDir = null; inJobDefaultsRun = false; stepWorkingDir = null; stepBaseIndent = -1
      continue
    }
    if (inJobs && lineIndent >= 4 && /^defaults\s*:/.test(trimmed)) { inJobDefaultsRun = false; continue }
    if (inJobs && lineIndent >= 6 && /^run\s*:\s*$/.test(trimmed)) { inJobDefaultsRun = true; continue }
    if (inJobDefaultsRun) {
      const wdM = /^working[-_]directory\s*:\s*["']?([^"'\n]+)["']?/.exec(trimmed)
      if (wdM) { jobWorkingDir = wdM[1].trim(); continue }
      if (lineIndent <= 4) inJobDefaultsRun = false
    }
    if (/^\s*-\s+/.test(rawLine) && (stepBaseIndent === -1 || lineIndent <= stepBaseIndent)) {
      stepBaseIndent = lineIndent; stepWorkingDir = null
    } else if (stepBaseIndent >= 0 && lineIndent < stepBaseIndent) {
      stepWorkingDir = null; stepBaseIndent = -1
    }
    const stepWdM = /^\s*(?:-\s+)?working[-_]directory\s*:\s*["']?([^"'\n]+)["']?/.exec(rawLine)
    if (stepWdM) { stepWorkingDir = stepWdM[1].trim(); continue }

    const m = /^(\s*)(?:-\s+)?(?:run|script|commands|command)\s*:\s*(.*)$/.exec(rawLine)
    if (!m) continue
    const listPrefix = /^(\s*-\s+)(?:run|script|commands|command)\s*:/.exec(rawLine)
    const baseIndent = listPrefix ? listPrefix[1].length : m[1].length
    const tail = m[2].trim()
    const startLine = i + 1

    if (!tail || /^[|>][+-]?$/.test(tail)) {
      const blockLines = []
      let blockIndent = null
      let isYamlStepObject = false
      for (let j = i + 1; j < lines.length; j += 1) {
        const raw = lines[j]
        if (!raw.trim()) { blockLines.push(''); continue }
        const curIndent = /^(\s*)/.exec(raw)[1].length
        if (curIndent <= baseIndent) break
        if (!tail && stepMappingKeyRe.test(raw.trim())) { isYamlStepObject = true; break }
        if (!tail && /^\s*-\s+/.test(raw)) {
          const itemCmd = raw.replace(/^\s*-\s+/, '').replace(/\s+#.*$/, '').trim()
          if (itemCmd && !/^(?:true|false|null)$/i.test(itemCmd)) {
            pushStep(j + 1, stripWrapQuotes(itemCmd))
          }
          i = j
          continue
        }
        if (blockIndent === null) blockIndent = curIndent
        else if (curIndent < blockIndent) break
        blockLines.push(raw.slice(Math.min(blockIndent, raw.length)))
        i = j
      }
      if (!isYamlStepObject) {
        let idx = 0
        while (idx < blockLines.length) {
          const clean = blockLines[idx].trim()
          if (!clean || clean.startsWith('#')) { idx += 1; continue }
          const stepStart = startLine + idx + 1
          let chunk = clean
          const hdM = /<<-?\s*['"]?([A-Za-z0-9_]+)['"]?/.exec(clean)
          if (hdM) {
            const endTag = hdM[1]
            idx += 1
            while (idx < blockLines.length) {
              const sub = blockLines[idx].trim()
              chunk += `\n${sub}`
              idx += 1
              if (sub === endTag) break
            }
            pushStep(stepStart, chunk)
            continue
          }
          if (/^(?:if|for|while|until|case)\b/.test(clean) && !/\b(?:fi|done|esac)\s*$/.test(clean)) {
            let depth = 1
            idx += 1
            while (idx < blockLines.length && depth > 0) {
              const sub = blockLines[idx].trim()
              chunk += `\n${sub}`
              if (/^(?:if|for|while|until|case)\b/.test(sub) && !/\b(?:fi|done|esac)\s*$/.test(sub)) depth += 1
              else if (/^(?:fi|done|esac)\b/.test(sub)) depth -= 1
              idx += 1
            }
            pushStep(stepStart, chunk)
            continue
          }
          while (/(?:^|[^\\])\\\s*$/.test(chunk) && idx + 1 < blockLines.length) {
            idx += 1
            chunk += `\n${blockLines[idx].trim()}`
          }
          pushStep(stepStart, chunk)
          idx += 1
        }
      }
    } else {
      const clean = stripWrapQuotes(tail.replace(/\s+#.*$/, '').trim())
      if (clean && !/^(?:true|false|null)$/i.test(clean)) pushStep(startLine, clean)
    }
  }
  return steps
}

/** 扫描仓库中所有中立 CI 配置（支持 2/4 空格 YAML 与 Jenkinsfile）。 */
export function scanNeutralCiSteps(repoRoot) {
  const steps = []
  const ciConfigFiles = []

  const wfDir = join(repoRoot, '.github', 'workflows')
  if (existsSync(wfDir)) {
    try {
      for (const name of readdirSync(wfDir).filter((n) => /\.ya?ml$/i.test(n) && !isMacOsJunkPath(n)).sort()) {
        const rel = `.github/workflows/${name}`
        ciConfigFiles.push(rel)
        const text = readTextSafe(join(wfDir, name))
        if (text) steps.push(...extractYamlRunBlocks(rel, text))
      }
    } catch { /* ignore */ }
  }

  for (const rel of NEUTRAL_CI_CONFIGS) {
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
      steps.push(...extractYamlRunBlocks(rel, text))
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

function isCiSideEffectOrOpsCommand(cmd) {
  if (CI_SIDE_EFFECT_FLAG_RE.test(cmd)) return true
  const unquoted = stripQuotedAndComment(cmd)
  if (CI_FILE_REDIRECT_RE.test(unquoted)) return true
  if (CI_OPS_SCRIPT_RE.test(cmd)) return true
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
