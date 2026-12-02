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

function parseYamlInlineOrList(lines, idx, indent, tail, allowJobObj = false) {
  const val = String(tail ?? '').replace(/\s+#.*$/, '').trim()
  if (val) {
    if (val.startsWith('[') && val.endsWith(']')) {
      return val.slice(1, -1).split(',').map((s) => stripWrapQuotes(s.trim())).filter(Boolean)
    }
    const single = stripWrapQuotes(val)
    return single ? [single] : []
  }
  const out = []
  for (let i = idx + 1; i < lines.length; i += 1) {
    const raw = lines[i]
    const trimmed = raw.replace(/\s+#.*$/, '').trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    if (raw.length - raw.trimStart().length <= indent) break
    const m = (allowJobObj && /^-\s+job\s*:\s*(.+)$/.exec(trimmed)) || /^-\s+([^\s:#][^#]*)$/.exec(trimmed)
    const clean = m ? stripWrapQuotes(m[1].trim()) : ''
    if (clean) out.push(clean)
  }
  return out
}

function makeDagCollector(relFile) {
  const stageMap = new Map()
  const edges = []
  const seen = new Set()
  const ensure = (label, stage = 'pipeline') => {
    const id = `${relFile}:${label}`
    if (!stageMap.has(id)) stageMap.set(id, { id, label, stage, kind: 'ci-job', needs: [] })
    return stageMap.get(id)
  }
  const addEdge = (fromLabel, toLabel) => {
    if (!fromLabel || !toLabel || fromLabel === toLabel) return
    const from = `${relFile}:${fromLabel}`
    const to = `${relFile}:${toLabel}`
    const key = `${from}->${to}`
    if (seen.has(key)) return
    seen.add(key)
    edges.push({ from, to, source: relFile })
  }
  return { stageMap, edges, ensure, addEdge }
}

function extractGithubWorkflowDag(relFile, text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
  const nameM = /^name\s*:\s*(.+)$/m.exec(text)
  const pipeName = nameM ? stripWrapQuotes(nameM[1].replace(/\s+#.*$/, '').trim()) : relFile.split('/').pop()
  const jobs = splitWorkflowJobs(lines)
  if (jobs.length === 0) return null
  const dag = makeDagCollector(relFile)
  for (const job of jobs) {
    const st = dag.ensure(job.id, 'jobs')
    for (let i = 1; i < job.lines.length; i += 1) {
      const raw = job.lines[i]
      const trimmed = raw.replace(/\s+#.*$/, '').trim()
      const nm = /^needs\s*:\s*(.*)$/.exec(trimmed)
      if (!nm) continue
      for (const dep of parseYamlInlineOrList(job.lines, i, raw.length - raw.trimStart().length, nm[1])) {
        if (!dep || dep === job.id) continue
        dag.ensure(dep, 'jobs')
        if (!st.needs.includes(dep)) st.needs.push(dep)
        dag.addEdge(dep, job.id)
      }
    }
  }
  return { id: relFile, name: pipeName || relFile, source: relFile, stages: [...dag.stageMap.values()], edges: dag.edges }
}

function extractGitLabPipelineDag(repoRoot, relFile, text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
  const declaredStages = []
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^stages\s*:\s*(.*)$/.exec(lines[i])
    if (m) for (const s of parseYamlInlineOrList(lines, i, 0, m[1])) if (!declaredStages.includes(s)) declaredStages.push(s)
  }
  const texts = [text, ...extractGitLabIncludePaths(text).map((inc) => readTextSafe(join(repoRoot, inc))).filter(Boolean)]
  const jobBlocks = []
  for (const txt of texts) {
    let cur = null
    const flush = () => { if (cur && !cur.name.startsWith('.')) jobBlocks.push(cur); cur = null }
    for (const raw of String(txt).replace(/\r\n/g, '\n').split('\n')) {
      if (!raw.trim() || /^\s*#/.test(raw)) { if (cur) cur.lines.push(raw); continue }
      if (raw.length - raw.trimStart().length === 0) {
        flush()
        const km = /^([.A-Za-z0-9_/: -]+?)\s*:\s*(?:#.*)?$/.exec(raw)
        const key = km ? stripWrapQuotes(km[1].trim()) : null
        if (key && !GITLAB_RESERVED_TOP_KEYS.has(key)) cur = { name: key, lines: [] }
      } else if (cur) cur.lines.push(raw)
    }
    flush()
  }
  if (jobBlocks.length === 0) return null
  const dag = makeDagCollector(relFile)
  const jobsByStage = new Map()
  for (const jb of jobBlocks) {
    let stageName = 'test'
    const needs = []
    for (let i = 0; i < jb.lines.length; i += 1) {
      const raw = jb.lines[i]
      const trimmed = raw.replace(/\s+#.*$/, '').trim()
      const sm = /^stage\s*:\s*(.+)$/.exec(trimmed)
      if (sm) { stageName = stripWrapQuotes(sm[1].trim()) || stageName; continue }
      const nm = /^(?:needs|dependencies)\s*:\s*(.*)$/.exec(trimmed)
      if (nm) for (const d of parseYamlInlineOrList(jb.lines, i, raw.length - raw.trimStart().length, nm[1], true)) if (!needs.includes(d)) needs.push(d)
    }
    const st = dag.ensure(jb.name, stageName)
    st.stage = stageName
    st.needs = needs
    if (!jobsByStage.has(stageName)) jobsByStage.set(stageName, [])
    jobsByStage.get(stageName).push(jb.name)
  }
  for (const st of dag.stageMap.values()) {
    for (const dep of st.needs) { dag.ensure(dep, 'upstream'); dag.addEdge(dep, st.label) }
  }
  const activeStages = declaredStages.filter((s) => (jobsByStage.get(s)?.length ?? 0) > 0)
  for (let i = 1; i < activeStages.length; i += 1) {
    const prevJobs = (jobsByStage.get(activeStages[i - 1]) ?? []).slice(0, 4)
    for (const curJob of jobsByStage.get(activeStages[i]) ?? []) {
      if ((dag.stageMap.get(`${relFile}:${curJob}`)?.needs.length ?? 0) > 0) continue
      for (const prevJob of prevJobs) dag.addEdge(prevJob, curJob)
    }
  }
  return { id: relFile, name: relFile, source: relFile, stages: [...dag.stageMap.values()], edges: dag.edges }
}

function extractGenericCiDag(relFile, text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
  const dag = makeDagCollector(relFile)
  let curName = null
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]
    const trimmed = raw.replace(/\s+#.*$/, '').trim()
    const nm = /^(?:-\s+)?(?:name|stage|key|job)\s*:\s*(.+)$/.exec(trimmed)
    if (nm) {
      const label = stripWrapQuotes(nm[1].trim())
      if (label && /^[A-Za-z0-9_./ -]{1,64}$/.test(label)) { curName = label; dag.ensure(label, 'pipeline') }
      continue
    }
    const dm = curName && /^(?:depends_on|dependsOn|requires|needs)\s*:\s*(.*)$/.exec(trimmed)
    if (!dm) continue
    const st = dag.ensure(curName, 'pipeline')
    for (const dep of parseYamlInlineOrList(lines, i, raw.length - raw.trimStart().length, dm[1])) {
      if (!dep || dep === curName) continue
      dag.ensure(dep, 'pipeline')
      if (!st.needs.includes(dep)) st.needs.push(dep)
      dag.addEdge(dep, curName)
    }
  }
  return dag.stageMap.size >= 2 && dag.edges.length > 0
    ? { id: relFile, name: relFile, source: relFile, stages: [...dag.stageMap.values()], edges: dag.edges }
    : null
}

/** 平台中性多阶段 CI 流水线 DAG 提取器：统一扫描受支持 CI 清单并输出中立 `{ pipelines }` 结构。 */
export function extractCiPipelineDags(repoRoot, repoFiles = null) {
  const pipelines = []
  const candidates = new Set()
  if (Array.isArray(repoFiles) && repoFiles.length > 0) {
    for (const raw of repoFiles) {
      const norm = posix.normalize(String(raw ?? '').replace(/\\/g, '/')).replace(/^\.\//, '')
      if (/^\.github\/workflows\/[^/]+\.ya?ml$/i.test(norm) || EXTRA_CI_MANIFEST_FILES.includes(norm)) candidates.add(norm)
    }
  } else {
    const wfDir = join(repoRoot, '.github', 'workflows')
    if (existsSync(wfDir)) {
      try { for (const n of readdirSync(wfDir).sort()) if (/\.ya?ml$/i.test(n)) candidates.add(`.github/workflows/${n}`) } catch { /* ignore */ }
    }
    for (const rel of EXTRA_CI_MANIFEST_FILES) if (existsSync(join(repoRoot, rel))) candidates.add(rel)
  }
  for (const rel of [...candidates].sort()) {
    const txt = readTextSafe(join(repoRoot, rel))
    if (!txt) continue
    const dag = rel.startsWith('.github/workflows/')
      ? extractGithubWorkflowDag(rel, txt)
      : (/^\.gitlab-ci\.ya?ml$/i.test(rel) ? extractGitLabPipelineDag(repoRoot, rel, txt) : extractGenericCiDag(rel, txt))
    if (dag && dag.stages.length > 0) pipelines.push(dag)
  }
  return { pipelines }
}
