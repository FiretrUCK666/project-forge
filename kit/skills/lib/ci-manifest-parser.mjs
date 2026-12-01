/**
 * ci-manifest-parser.mjs —— 单源 CI 工作流与 YAML 流水线解析器。
 *
 * 合并 `profile-sniffer-ci.mjs`、`survey-docs.mjs` 与 `workflow-policy.mjs` 三份重复解析逻辑，
 * 支持：
 *   - GitHub Actions 工作流（含本地可复用工作流 `uses: ./.github/workflows/*.yml` 与 `workflow_call`）；
 *   - `.gitlab-ci.yml`（含 `include:` 本地文件展开与 `extends:` 隐藏模板继承，带环路守卫）；
 *   - 通用中立 CI 配置（CircleCI / Azure Pipelines / Travis / Drone / Buildkite / Woodpecker）。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），属多平台内核隔离单源模块。
 */

import { existsSync, readdirSync } from 'node:fs'
import { join, posix } from 'node:path'

import { readTextSafe } from './git.mjs'
import { stripWrapQuotes } from './profile-sniffer-packages.mjs'

export const EXTRA_CI_MANIFEST_FILES = Object.freeze([
  '.gitlab-ci.yml',
  '.gitlab-ci.yaml',
  '.circleci/config.yml',
  '.circleci/config.yaml',
  'azure-pipelines.yml',
  'azure-pipelines.yaml',
  '.travis.yml',
  '.drone.yml',
  '.buildkite/pipeline.yml',
  '.buildkite/pipeline.yaml',
  '.woodpecker.yml',
])

const STEP_MAPPING_KEY_RE = /^(?:name|command|shell|working[-_]directory|environment|env|when|no_output_timeout|background|if|id|continue-on-error)\s*:/i

/** 按顶层 `jobs:` 分割工作流 job 块（供 `survey-docs.mjs` 安全审计与本模块共用）。 */
export function splitWorkflowJobs(lines) {
  const src = Array.isArray(lines) ? lines : String(lines ?? '').replace(/\r\n/g, '\n').split('\n')
  const jobsIdx = src.findIndex((l) => /^jobs\s*:\s*(?:#.*)?$/.test(l))
  if (jobsIdx < 0) return []
  const jobs = []
  let jobIndent = -1
  let current = null
  for (let i = jobsIdx + 1; i < src.length; i += 1) {
    const raw = src[i]
    if (!raw.trim() || /^\s*#/.test(raw)) {
      if (current) current.lines.push(raw)
      continue
    }
    const indent = /^(\s*)/.exec(raw)[1].length
    if (indent === 0) break
    if (jobIndent < 0) jobIndent = indent
    const keyM = new RegExp(`^\\s{${jobIndent}}([A-Za-z0-9_.-]+)\\s*:(?:\\s*(?:#.*)?$)`).exec(raw)
    if (keyM && indent === jobIndent) {
      if (current) jobs.push(current)
      current = { id: keyM[1], headerLine: raw, prevLine: src[i - 1] ?? '', lines: [raw] }
    } else if (current) {
      current.lines.push(raw)
    }
  }
  if (current) jobs.push(current)
  return jobs
}

/** 兼容 2 空格 / 4 空格 / 混合缩进 YAML 的 `run:` / `script:` / `commands:` / `command:` 提取器。 */
export function extractYamlRunBlocks(relFile, text) {
  const steps = []
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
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
    if (lineIndent === 0 && /^[A-Za-z0-9_.-]+\s*:/.test(trimmed)) { inJobs = false; inJobDefaultsRun = false; jobWorkingDir = null }
    if (inJobs && lineIndent === 2 && /^[A-Za-z0-9_.-]+\s*:/.test(trimmed)) {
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

    const m = /^(\s*)(?:-\s+)?(?:run|script|before_script|after_script|commands|command)\s*:\s*(.*)$/.exec(rawLine)
    if (!m) continue
    const listPrefix = /^(\s*-\s+)(?:run|script|before_script|after_script|commands|command)\s*:/.exec(rawLine)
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
        if (!tail && STEP_MAPPING_KEY_RE.test(raw.trim())) { isYamlStepObject = true; break }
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
      continue
    }
    const cleanTail = tail.replace(/\s+#.*$/, '').trim()
    if (cleanTail && !/^(?:true|false|null)$/i.test(cleanTail)) {
      pushStep(startLine, stripWrapQuotes(cleanTail))
    }
  }
  return steps
}

/** 提取 GitHub Actions 工作流中引用的本地可复用工作流相对路径（`uses: ./.github/workflows/*.yml`）。 */
export function extractLocalReusableWorkflowRefs(text) {
  const refs = []
  const seen = new Set()
  for (const m of String(text ?? '').matchAll(/^\s*(?:-\s+)?uses\s*:\s*['"]?(\.\/\.github\/workflows\/[^'"\s@#]+\.ya?ml)['"]?/gim)) {
    const norm = posix.normalize(m[1]).replace(/^\.\//, '')
    if (!norm || norm.includes('..') || seen.has(norm)) continue
    seen.add(norm)
    refs.push(norm)
  }
  return refs
}

/** 递归展开 GitHub Actions 可复用工作流（含环路守卫），返回合并后的步骤列表与引用链。 */
export function resolveReusableWorkflowSteps(repoRoot, relFile, text, { maxDepth = 4, visited = new Set() } = {}) {
  const normFile = posix.normalize(String(relFile ?? '').replace(/\\/g, '/')).replace(/^\.\//, '')
  if (!normFile || visited.has(normFile) || visited.size >= maxDepth + 4) {
    return { steps: [], includedFiles: [] }
  }
  visited.add(normFile)
  const content = typeof text === 'string' ? text : (readTextSafe(join(repoRoot, normFile)) ?? '')
  const steps = extractYamlRunBlocks(normFile, content)
  const includedFiles = []
  if (maxDepth > 0) {
    for (const ref of extractLocalReusableWorkflowRefs(content)) {
      if (visited.has(ref)) continue
      const abs = join(repoRoot, ref)
      if (!existsSync(abs)) continue
      includedFiles.push(ref)
      const sub = resolveReusableWorkflowSteps(repoRoot, ref, null, { maxDepth: maxDepth - 1, visited })
      steps.push(...sub.steps)
      includedFiles.push(...sub.includedFiles)
    }
  }
  return { steps, includedFiles: [...new Set(includedFiles)] }
}

/** 解析 `.gitlab-ci.yml` 中的 `include:` 本地文件列表（支持标量、数组与 `- local: <path>` 对象形式）。 */
export function extractGitLabIncludePaths(text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
  const out = []
  const seen = new Set()
  const addPath = (raw) => {
    const clean = stripWrapQuotes(String(raw ?? '').replace(/\s+#.*$/, '').trim()).replace(/^\/+/, '').replace(/^\.\//, '')
    if (!clean || clean.includes('..') || !/\.ya?ml$/i.test(clean) || /^https?:/i.test(clean)) return
    const norm = posix.normalize(clean)
    if (!norm || norm.startsWith('..') || seen.has(norm)) return
    seen.add(norm)
    out.push(norm)
  }
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]
    const m = /^include\s*:\s*(.*)$/.exec(raw)
    if (!m) continue
    const tail = m[1].trim()
    if (tail && !tail.startsWith('#')) {
      if (tail.startsWith('[') && tail.endsWith(']')) {
        for (const item of tail.slice(1, -1).split(',')) addPath(item)
      } else {
        addPath(tail)
      }
      continue
    }
    for (let j = i + 1; j < lines.length; j += 1) {
      const sub = lines[j]
      if (!sub.trim() || /^\s*#/.test(sub)) continue
      const indent = /^(\s*)/.exec(sub)[1].length
      if (indent === 0) break
      const localM = /^\s*(?:-\s+)?local\s*:\s*(.+)$/.exec(sub)
      if (localM) { addPath(localM[1]); continue }
      const itemM = /^\s*-\s+([^\s:#][^:#]*\.ya?ml)(?:\s+#.*)?$/i.exec(sub)
      if (itemM) { addPath(itemM[1]); continue }
    }
  }
  return out
}

const GITLAB_RESERVED_TOP_KEYS = new Set([
  'stages', 'variables', 'default', 'include', 'workflow', 'image', 'services', 'cache', 'before_script', 'after_script', 'pages',
])

/** 解析 `.gitlab-ci.yml` 顶层 job/template 定义（含 `extends` 与 `script`）。 */
function parseGitLabTopLevelJobs(relFile, text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
  const jobs = new Map()
  let curName = null
  let curLines = []
  const flush = () => {
    if (!curName) return
    const body = curLines.join('\n')
    const extendsList = []
    for (let k = 0; k < curLines.length; k += 1) {
      const em = /^\s+extends\s*:\s*(.*)$/.exec(curLines[k])
      if (!em) continue
      const tail = em[1].trim()
      if (tail) {
        if (tail.startsWith('[') && tail.endsWith(']')) {
          for (const part of tail.slice(1, -1).split(',')) {
            const c = stripWrapQuotes(part.trim())
            if (c) extendsList.push(c)
          }
        } else {
          const c = stripWrapQuotes(tail.replace(/\s+#.*$/, '').trim())
          if (c) extendsList.push(c)
        }
      } else {
        for (let m = k + 1; m < curLines.length; m += 1) {
          const ln = curLines[m]
          if (!ln.trim() || /^\s*#/.test(ln)) continue
          const itemM = /^\s+-\s+(.+)$/.exec(ln)
          if (!itemM) break
          const c = stripWrapQuotes(itemM[1].replace(/\s+#.*$/, '').trim())
          if (c) extendsList.push(c)
        }
      }
    }
    const ownSteps = extractYamlRunBlocks(relFile, body)
    jobs.set(curName, { name: curName, file: relFile, hidden: curName.startsWith('.'), extends: extendsList, steps: ownSteps })
  }
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]
    if (!raw.trim() || /^\s*#/.test(raw)) {
      if (curName) curLines.push(raw)
      continue
    }
    const indent = /^(\s*)/.exec(raw)[1].length
    if (indent === 0) {
      flush()
      const km = /^([.A-Za-z0-9_/: -]+?)\s*:\s*(?:#.*)?$/.exec(raw)
      const key = km ? stripWrapQuotes(km[1].trim()) : null
      if (key && !GITLAB_RESERVED_TOP_KEYS.has(key)) {
        curName = key
        curLines = []
      } else {
        curName = null
        curLines = []
      }
      continue
    }
    if (curName) curLines.push(raw)
  }
  flush()
  return jobs
}

/** 递归解析 `.gitlab-ci.yml` 的 `include:` 本地模板与 `extends:` 继承链（带环路保护）。 */
export function resolveGitLabCiSteps(repoRoot, relFile = '.gitlab-ci.yml', text = null, { maxDepth = 4 } = {}) {
  const jobsByName = new Map()
  const includedFiles = []
  const visitedFiles = new Set()

  const loadFile = (rel, inlineText, depth) => {
    const norm = posix.normalize(String(rel ?? '').replace(/\\/g, '/')).replace(/^\.\//, '')
    if (!norm || visitedFiles.has(norm) || depth < 0) return
    visitedFiles.add(norm)
    const content = typeof inlineText === 'string' ? inlineText : (readTextSafe(join(repoRoot, norm)) ?? '')
    if (!content) return
    for (const inc of extractGitLabIncludePaths(content)) {
      if (visitedFiles.has(inc)) continue
      if (existsSync(join(repoRoot, inc))) {
        includedFiles.push(inc)
        loadFile(inc, null, depth - 1)
      }
    }
    for (const [name, job] of parseGitLabTopLevelJobs(norm, content)) {
      jobsByName.set(name, job)
    }
  }
  loadFile(relFile, text, maxDepth)

  const resolveInheritedSteps = (jobName, stack = new Set()) => {
    if (stack.has(jobName)) return []
    const job = jobsByName.get(jobName)
    if (!job) return []
    stack.add(jobName)
    const inherited = []
    for (const parent of job.extends) {
      inherited.push(...resolveInheritedSteps(parent, stack))
    }
    stack.delete(jobName)
    return job.steps.length > 0 ? [...inherited, ...job.steps] : inherited
  }

  const steps = []
  const seenKey = new Set()
  const resolvedJobs = []
  for (const [name, job] of jobsByName) {
    if (job.hidden) continue
    const effective = resolveInheritedSteps(name)
    resolvedJobs.push({ name, file: job.file, extends: job.extends, stepCount: effective.length })
    for (const st of effective) {
      const key = `${st.file}:${st.line}:${st.cmd}`
      if (seenKey.has(key)) continue
      seenKey.add(key)
      steps.push(st)
    }
  }
  return { steps, includedFiles: [...new Set(includedFiles)], jobs: resolvedJobs }
}

/** 单源解析任意受支持 CI 配置文件的命令步骤（自动分发 GitHub reusable workflow / GitLab include+extends / 通用 YAML）。 */
export function parseCiManifestSteps(repoRoot, relFile, text = null) {
  const norm = posix.normalize(String(relFile ?? '').replace(/\\/g, '/')).replace(/^\.\//, '')
  if (/^\.gitlab-ci\.ya?ml$/i.test(norm) || /(?:^|\/)gitlab.*\.ya?ml$/i.test(norm)) {
    return resolveGitLabCiSteps(repoRoot, norm, text)
  }
  if (norm.startsWith('.github/workflows/')) {
    return resolveReusableWorkflowSteps(repoRoot, norm, text)
  }
  const content = typeof text === 'string' ? text : (readTextSafe(join(repoRoot, norm)) ?? '')
  return { steps: extractYamlRunBlocks(norm, content), includedFiles: [] }
}

/** 探测仓库是否配置了在 PR/MR 或默认分支推送时自动触发的 CI 检查工作流（统一 GitHub Actions + `.gitlab-ci.yml` + 通用 CI）。 */
export function hasRepoCiWorkflow(repoRoot) {
  const wfDir = join(repoRoot, '.github', 'workflows')
  if (existsSync(wfDir)) {
    try {
      for (const name of readdirSync(wfDir)) {
        if (!/\.(?:yml|yaml)$/i.test(name)) continue
        const txt = (readTextSafe(join(wfDir, name)) ?? '').replace(/#[^\n]*/g, '').slice(0, 2400)
        if (!/\bon\s*:/i.test(txt)) continue
        if (/\b(?:pull_request|workflow_call)\b/i.test(txt)) return true
        if (/\bpush\b/i.test(txt) && !(/\btags\s*:/i.test(txt) && !/\bbranches\s*:/i.test(txt))) return true
      }
    } catch { /* ignore */ }
  }
  for (const rel of EXTRA_CI_MANIFEST_FILES) {
    if (existsSync(join(repoRoot, rel))) return true
  }
  return false
}
