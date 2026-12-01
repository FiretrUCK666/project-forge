/**
 * survey-workspace.mjs —— 版本控制、工作区扫描、文档/工作流/设计体系与套件清单探测。
 */

import { countLinesFast } from '../../kit/skills/lib/static-gates.mjs'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFile, realpathSync, stat } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { hasDotGitInAncestors } from '../../kit/skills/lib/git-fast.mjs'
import {
  PEM_OR_CERT_EXT_RE, SAFE_ENV_RE, SECRET_FILE_RE, isEnvFile, isNpmrcFile, isSensitiveSecretFile,
} from '../../kit/skills/lib/credential-scan.mjs'
import {
  classifyHomePath,
  collectUntrackedCandidatesInDir,
  isExplicitlyUnignoredPath,
  parseGitignoreNegations,
  scanBufferSecretsAndLeaks,
} from './survey-workspace-secrets.mjs'
import * as protocol from './protocol.mjs'
import { isMacMetadataName } from './text.mjs'
import { CODE_EXT, DOC_EXT, OUTPUT_DIRS, SKIP_DIRS, TEXT_EXT, isJunkFile } from './survey-ecosystem.mjs'
import {
  getSystemGitConfigEntriesAsync,
  hasIgnoredTrackedImpossibleFast,
  inspectDotGitFast,
  mergeScopeConfigFast,
  readGitIndexFast,
  readUserScopeConfigFast,
} from './survey-git-fast.mjs'
import { detectGit, git, runCmd } from './survey-workspace-git.mjs'

export { detectConventions, detectDocs } from './survey-docs.mjs'
export { classifyHomePath, detectGit, git, runCmd }

const SECRET_FAST_PRECHECK_RE = /(?:\b(?:gh[pousr]_[A-Za-z0-9]{20}|github_pat_[A-Za-z0-9_]{20}|npm_[A-Za-z0-9]{20}|pypi-[A-Za-z0-9_-]{20}|sk-(?:proj-)?[A-Za-z0-9]{20}|AKIA[0-9A-Z]{16})|-----BEGIN [A-Z ]*PRIVATE KEY-----)/
const DEPENDENCY_OUTPUT_DIRS = new Set(['node_modules', '.venv', '__pycache__', 'target'])
const WORKSPACE_EXTRA_SKIP_DIRS = new Set(['benches', 'benchmarks', 'vendored'])

function processFileBuffer(rec, buf, homeFastRe, homeRe, homeIsAscii = true) {
  if (buf === undefined || (buf.length > 4096 ? buf.subarray(0, 4096) : buf).includes(0)) {
    rec.unreadable = true
    return
  }
  const isSkillFile = rec.rel.startsWith('.agents/skills/')
  const isCodeFile = CODE_EXT.test(rec.name)
  const isNpmrc = isNpmrcFile(rec.name)
  const isEnv = isEnvFile(rec.name)
  const isPemOrCert = PEM_OR_CERT_EXT_RE.test(rec.name)
  if (isSkillFile) rec.rawBuf = buf
  const needText = isNpmrc || isEnv || isPemOrCert || (!isCodeFile
    && !rec.rel.startsWith('docs/archive/')
    && !rec.rel.startsWith('kit/')
    && (!isSkillFile || rec.rel === protocol.PF_MANIFEST_REL || rec.rel.endsWith('/SKILL.md') || rec.rel.endsWith('/skill.md')))
  let text = (needText || !homeIsAscii) ? buf.toString('utf8') : buf.toString('latin1')
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1)
  if (isCodeFile && !isSkillFile && !rec.rel.startsWith('kit/')) {
    rec.lineCount = countLinesFast(text)
  } else if (needText) {
    if (text.includes('\r')) text = text.replace(/\r\n/g, '\n')
    rec.text = text
  }
  if (isPemOrCert) return
  const mightHaveSecret = SECRET_FAST_PRECHECK_RE.test(text)
  const mightHaveHome = Boolean(homeFastRe && homeFastRe.test(text))
  if (mightHaveSecret || mightHaveHome) {
    if (!needText && homeIsAscii) text = buf.toString('utf8')
    scanBufferSecretsAndLeaks(rec, text, homeFastRe, homeRe, mightHaveSecret, mightHaveHome, SECRET_FAST_PRECHECK_RE)
  }
}

function collectWorkspaceWalk(root, opts = {}) {
  const homeNorm = homedir().replace(/\\/g, '/')
  const homeIsAscii = !/[^\x00-\x7f]/.test(homeNorm)
  const homeFastRe = homeNorm.length > 4
    ? new RegExp(homeNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\//g, '[\\\\/]+'), 'i')
    : undefined
  const homeRe = homeNorm.length > 4
    ? new RegExp(`(?<![\\w.\\-/:])${homeNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i')
    : undefined

  const maxDepth = Number.isFinite(opts.maxDepth) ? opts.maxDepth : 64
  let maxFiles = Number.isFinite(opts.maxFiles) ? opts.maxFiles : 200000
  let gitIndexChecked = Number.isFinite(opts.maxFiles)
  const files = []
  const dirs = []
  const nestedRepos = []
  const readQueue = []
  const seenRealDirs = new Set()
  let depthReached = 0
  let truncated = false

  const walk = (dir, depth, relPrefix) => {
    if (files.length >= maxFiles && !gitIndexChecked) {
      gitIndexChecked = true
      const dot = inspectDotGitFast(root)
      const idx = dot ? readGitIndexFast(dot.workGitDir, dot.isSha256) : null
      if (idx && idx.length + 50000 > maxFiles) maxFiles = idx.length + 50000
    }
    if (depth > maxDepth || files.length >= maxFiles) { truncated = true; return }
    if (depth === 0) {
      let realDir = dir
      try { realDir = realpathSync(dir) } catch { return }
      if (seenRealDirs.has(realDir)) return
      seenRealDirs.add(realDir)
    }
    if (depth > depthReached) depthReached = depth
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || isMacMetadataName(entry.name)) continue
      const full = join(dir, entry.name)
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (entry.name === '.git') {
          if (rel !== '.git') nestedRepos.push(rel)
          continue
        }
        if (entry.name === '.worktrees') continue
        dirs.push(rel)
        if (SKIP_DIRS.has(entry.name) || WORKSPACE_EXTRA_SKIP_DIRS.has(entry.name)) continue
        walk(full, depth + 1, rel)
      } else if (entry.isFile()) {
        if (entry.name === '.git') { nestedRepos.push(rel); continue }
        if (entry.name === '.gitmodules') nestedRepos.push(rel)
        const rec = {
          rel,
          name: entry.name,
          full,
          size: 0,
          text: null,
          rawBuf: null,
          textSecrets: null,
          textLeaks: null,
          unreadable: false,
        }
        readQueue.push({ rec, full, isText: TEXT_EXT.test(entry.name) || isNpmrcFile(entry.name) || isEnvFile(entry.name) || PEM_OR_CERT_EXT_RE.test(entry.name) })
        files.push(rec)
      }
    }
  }
  walk(root, 0, '')
  const nestedUnique = [...new Set(nestedRepos.map((p) => p.replace(/\/?\.gitmodules$/, '').replace(/\/?\.git$/, '') || '.'))]
    .filter((p) => p !== '.')

  return { files, dirs, nestedUnique, depthReached, truncated, readQueue, homeFastRe, homeRe, homeIsAscii }
}

export function startWorkspaceWalkAsync(root, opts = {}) {
  const ctx = collectWorkspaceWalk(root, opts)
  const { files, dirs, nestedUnique, depthReached, truncated, readQueue, homeFastRe, homeRe, homeIsAscii } = ctx
  const relFiles = files.map((f) => f.rel)
  const readPromise = readQueue.length === 0
    ? Promise.resolve({ files, dirs, nestedUnique, depthReached, truncated })
    : new Promise((resolveDone) => {
        const limit = Math.min(128, readQueue.length)
        let cursor = 0
        let active = 0
        const pump = () => {
          while (active < limit && cursor < readQueue.length) {
            const { rec, full, isText } = readQueue[cursor++]
            active += 1
            if (!isText) {
              stat(full, (err, st) => {
                if (!err && st) rec.size = st.size
                active -= 1
                if (active === 0 && cursor >= readQueue.length) resolveDone({ files, dirs, nestedUnique, depthReached, truncated })
                else pump()
              })
              continue
            }
            readFile(full, (err, buf) => {
              if (!err && buf !== undefined) {
                rec.size = buf.length
                if (buf.length <= 256 * 1024) processFileBuffer(rec, buf, homeFastRe, homeRe, homeIsAscii)
              } else {
                processFileBuffer(rec, undefined, homeFastRe, homeRe, homeIsAscii)
              }
              active -= 1
              if (active === 0 && cursor >= readQueue.length) resolveDone({ files, dirs, nestedUnique, depthReached, truncated })
              else pump()
            })
          }
        }
        pump()
      })
  return { relFiles, dirs, readPromise }
}

export async function scanWorkspaceRawAsync(root, opts = {}) {
  return startWorkspaceWalkAsync(root, opts).readPromise
}

export async function finalizeWalkWorkspace(root, raw, gitFacts) {
  const { files, dirs, nestedUnique, depthReached, truncated } = raw
  const canAskGit = gitFacts.present === true && gitFacts.isRepoRoot !== false
  const trackedSet = new Set(canAskGit ? gitFacts.trackedPaths : [])

  const ignoredSet = new Set(canAskGit ? (gitFacts._statusIgnored ?? []) : [])
  const ignoredTracked = canAskGit && Array.isArray(gitFacts._ignoredTracked)
    ? [...gitFacts._ignoredTracked]
    : []
  for (const p of ignoredTracked) ignoredSet.add(p)

  const hasIgnoredPrefix = (rel) => {
    if (ignoredSet.has(rel)) return true
    let slash = rel.indexOf('/')
    while (slash > 0) {
      if (ignoredSet.has(rel.slice(0, slash))) return true
      slash = rel.indexOf('/', slash + 1)
    }
    return false
  }

  const pendingTrackableDirs = []
  const gitignoreNegations = canAskGit ? parseGitignoreNegations(root, files.map((f) => f.rel)) : []
  if (canAskGit) {
    const checkList = []
    for (const d of dirs) {
      const leaf = d.split('/').pop()
      if (OUTPUT_DIRS.has(leaf) && !hasIgnoredPrefix(d)) checkList.push(d)
    }
    for (const f of files) {
      if (!trackedSet.has(f.rel) && !hasIgnoredPrefix(f.rel)) {
        const isSecret = SECRET_FILE_RE.test(f.name) && !SAFE_ENV_RE.test(f.name)
          && ((!isNpmrcFile(f.name) && !isEnvFile(f.name) && !PEM_OR_CERT_EXT_RE.test(f.name)) || f.size > 256 * 1024 || isSensitiveSecretFile(f.name, f.text, f.rel))
        if (isSecret || OUTPUT_DIRS.has(f.rel.split('/')[0])) checkList.push(f.rel)
      }
    }
    if (checkList.length > 0) {
      const res = await git(root, ['check-ignore', '-z', '--stdin'], { input: `${checkList.join('\0')}\0` })
      if (res.ok || res.status === 1) {
        for (const item of res.stdout.split('\0')) {
          if (item) ignoredSet.add(item.replace(/\/$/, ''))
        }
      }
    }
    if (!Array.isArray(gitFacts._ignoredTracked)) {
      for (const p of trackedSet) if (ignoredSet.has(p)) ignoredTracked.push(p)
    }
  }

  let codeFiles = 0
  let codeLines = 0
  let docFiles = 0
  let effectiveFiles = 0
  let skippedLargeFiles = 0
  let unreadableFiles = 0
  const secretFiles = []
  const secretContent = []
  const homePathLeaks = []
  const largeFiles = []
  const unignoredOutputDirs = []

  for (const dir of dirs) {
    const leaf = dir.split('/').pop()
    if (!OUTPUT_DIRS.has(leaf) || hasIgnoredPrefix(dir)) continue
    if (!canAskGit) {
      if (leaf !== 'bin') unignoredOutputDirs.push(dir)
      continue
    }
    if (isExplicitlyUnignoredPath(dir, gitignoreNegations)) continue
    if (DEPENDENCY_OUTPUT_DIRS.has(leaf)
      && collectUntrackedCandidatesInDir(root, dir, trackedSet, hasIgnoredPrefix, gitignoreNegations, 4).length === 0) {
      continue
    }
    if (DEPENDENCY_OUTPUT_DIRS.has(leaf)) {
      unignoredOutputDirs.push(dir)
    } else {
      const candidates = collectUntrackedCandidatesInDir(root, dir, trackedSet, hasIgnoredPrefix, gitignoreNegations)
      if (candidates.length > 0) pendingTrackableDirs.push({ dir, candidates })
    }
  }

  if (canAskGit && pendingTrackableDirs.length > 0) {
    const allCandidates = [...new Set(pendingTrackableDirs.flatMap((x) => x.candidates))]
    const res = await git(root, ['check-ignore', '-z', '--stdin'], { input: `${allCandidates.join('\0')}\0` })
    if (res.ok || res.status === 1) {
      for (const item of res.stdout.split('\0')) {
        if (item) ignoredSet.add(item.replace(/\/$/, ''))
      }
    }
    for (const { dir, candidates } of pendingTrackableDirs) {
      if (candidates.some((rel) => !hasIgnoredPrefix(rel))) unignoredOutputDirs.push(dir)
    }
  }

  for (const file of files) {
    // 规模判据只读项目自己的东西。
    //
    // 工具装进项目里的技能源码不是这个项目的代码量：实测装套件前 codeFiles 是 40，
    // 装完变 86，于是 tier 从 single-pass 跳到 parallel-subagents——
    // **「先装套件还是先勘察」决定了这个项目该不该并行探索**。因果是倒的。
    const toolOwned = protocol.isToolOwnedPath(file.rel)
    if (!isJunkFile(file.rel) && !toolOwned) {
      effectiveFiles += 1
      if (CODE_EXT.test(file.name)) {
        codeFiles += 1
        // 行数只能从已经读进内存的文本里数，不为此多开一次 IO。
        if (typeof file.lineCount === 'number') codeLines += file.lineCount
        else if (typeof file.text === 'string') codeLines += countLinesFast(file.text)
      } else if (DOC_EXT.test(file.name)) docFiles += 1
    }

    const tracked = trackedSet.has(file.rel)
    const ignored = hasIgnoredPrefix(file.rel)
    const fileSize = file.size

    if (fileSize >= 20 * 1024 * 1024 && !ignored) {
      largeFiles.push({ file: file.rel, sizeMB: Math.round(fileSize / (1024 * 1024)), tracked })
    }

    if (SECRET_FILE_RE.test(file.name) && !SAFE_ENV_RE.test(file.name)) {
      const tooLarge = fileSize > 256 * 1024
      if (tooLarge || isSensitiveSecretFile(file.name, file.text, file.rel)) {
        const status = !canAskGit ? 'undetermined'
          : tooLarge ? 'unverified-large'
            : tracked ? 'tracked' : (ignored ? 'ignored' : 'exposed')
        secretFiles.push({ file: file.rel, status, sizeKB: Math.round(fileSize / 1024) })
        if (tooLarge) skippedLargeFiles += 1
      }
    }

    if (ignored || (!TEXT_EXT.test(file.name) && !isNpmrcFile(file.name) && !isEnvFile(file.name)) || fileSize > 256 * 1024) continue
    if (file.unreadable) { unreadableFiles += 1; continue }
    if (file.textSecrets) {
      for (const s of file.textSecrets) {
        secretContent.push({ ...s, status: tracked ? 'tracked' : 'exposed' })
      }
    }
    if (file.textLeaks) {
      homePathLeaks.push(...file.textLeaks)
    }
  }

  return {
    totalFiles: files.length,
    effectiveFiles,
    codeFiles,
    codeLines,
    docFiles,
    unignoredOutputDirs,
    ignoredButTracked: ignoredTracked,
    secretFiles,
    secretContent,
    homePathLeaks,
    largeFiles,
    scanCoverage: { truncated, depthReached, scannedFiles: files.length, skippedLargeFiles, unreadableFiles },
    nestedRepos: nestedUnique,
  }
}

export const GOVERNANCE_CHECK_PATHS = Object.freeze([
  protocol.PF_MANIFEST_REL,
  '.agents/skills/lib/git.mjs',
  '.agents/skills/templates/docs-todo.md',
  '.agents/skills/dev-flow/scripts/flow.mjs',
  'docs/TDD.md',
  'docs/feature-map.json',
  'AGENTS.md',
])

const AGENTS_PARENT_IGNORE_RE = /^(?:\/|\*\*\/)?\.agents(?:\/\*?\*?)?$/

export function buildGitignoreAnchorAdvice(pattern, path, source = '.gitignore') {
  const pat = String(pattern ?? '').trim()
  const normPath = String(path ?? '').replace(/\\/g, '/')
  if (normPath === '.agents/skills' || normPath.startsWith('.agents/skills/')) {
    if (AGENTS_PARENT_IGNORE_RE.test(pat) || (pat && !pat.includes('skills'))) {
      return `父目录规则 \`${pat}\` 导致 gitignore(5) 无法直接回纳子目录；请在 \`${source}\` 末尾追加 4 行解锁序列：\n!.agents/\n.agents/*\n!.agents/skills/\n!.agents/skills/**`
    }
    return `在 \`${source}\` 末尾追加零副作用精确回纳规则 \`!.agents/skills/\` 与 \`!.agents/skills/**\`（保留原有 \`${pat || '忽略'}\` 规则不改写）`
  }
  if (!pat) return `检查 \`${source}\` 中遮蔽 \`${normPath}\` 的规则，或在末尾追加 \`!${normPath}\``
  return `在 \`${source}\` 末尾为 \`${normPath}\` 追加精确回纳规则 \`!${normPath}\`（保留既有 \`${pat}\` 规则的原始语义）`
}

function parseIgnoredGovernanceOutput(stdout) {
  if (typeof stdout !== 'string' || !stdout) return []
  const parts = stdout.split('\0')
  const hits = []
  for (let i = 0; i + 3 < parts.length; i += 4) {
    const source = parts[i] || '.gitignore'
    const line = Number(parts[i + 1]) || 0
    const pattern = parts[i + 2]
    const path = parts[i + 3]
    if (!path || !pattern || pattern.startsWith('!')) continue
    hits.push({
      path,
      source,
      line,
      pattern,
      advice: buildGitignoreAnchorAdvice(pattern, path, source),
    })
  }
  return hits
}

function hasNestedGitignoreForPaths(root, paths) {
  const checked = new Set()
  for (const rel of paths) {
    const parts = String(rel ?? '').replace(/\\/g, '/').split('/')
    let prefix = ''
    for (let i = 0; i < parts.length - 1; i += 1) {
      prefix = prefix ? `${prefix}/${parts[i]}` : parts[i]
      if (checked.has(prefix)) continue
      checked.add(prefix)
      if (existsSync(join(root, prefix, '.gitignore'))) return true
    }
  }
  return false
}

/** 异步检测关键受管治理路径是否被 `.gitignore` 规则遮蔽（无候选路径或非 Git 仓零派生短路）。 */
export async function detectIgnoredGovernancePathsAsync(root, paths = GOVERNANCE_CHECK_PATHS) {
  if (!root || !Array.isArray(paths) || paths.length === 0) return []
  const dotFast = inspectDotGitFast(root)
  if (!dotFast && !existsSync(join(root, '.git')) && !hasDotGitInAncestors(root)) return []
  const normPaths = paths.map((p) => String(p ?? '').replace(/\\/g, '/').replace(/^\.\//, '')).filter(Boolean)
  if (normPaths.length === 0) return []
  if (dotFast?.isRepoRoot && !dotFast.useReftable && !hasNestedGitignoreForPaths(dotFast.workTreeRoot, normPaths)) {
    const userScopeMap = readUserScopeConfigFast(dotFast.commonDir)
    if (userScopeMap) {
      const sysEntries = await getSystemGitConfigEntriesAsync()
      if (hasIgnoredTrackedImpossibleFast(dotFast.workTreeRoot, dotFast.commonDir, normPaths, mergeScopeConfigFast(sysEntries, userScopeMap))) {
        return []
      }
    }
  }
  const res = await git(root, ['check-ignore', '-v', '-z', '--stdin'], {
    input: `${normPaths.join('\0')}\0`,
    timeout: 5000,
    rawStdout: true,
  })
  if ((res.status !== 0 && res.status !== 1) || !res.stdout) return []
  return parseIgnoredGovernanceOutput(res.stdout)
}

/** 同步兼容入口（供 equip.mjs 等同步调用方复用）。 */
export function detectIgnoredGovernancePaths(root, paths = GOVERNANCE_CHECK_PATHS) {
  if (!root || !Array.isArray(paths) || paths.length === 0) return []
  if (!existsSync(join(root, '.git')) && !hasDotGitInAncestors(root)) return []
  const res = spawnSync('git', ['-c', 'core.quotepath=false', '--no-optional-locks', 'check-ignore', '-v', '-z', '--stdin'], {
    cwd: root,
    input: `${paths.join('\0')}\0`,
    encoding: 'utf8',
    timeout: 5000,
    windowsHide: true,
  })
  if ((res.status !== 0 && res.status !== 1) || typeof res.stdout !== 'string' || !res.stdout) return []
  return parseIgnoredGovernanceOutput(res.stdout)
}

export async function walkWorkspace(root, gitFacts) {
  return finalizeWalkWorkspace(root, await scanWorkspaceRawAsync(root), gitFacts)
}

