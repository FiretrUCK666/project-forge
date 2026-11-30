/**
 * bypass-audit.mjs —— 极轻只读终检旁路审计原语（零重型工作流依赖，单次读 + Frontmatter 切片 + 同步/异步双入口）。
 */

import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs'
import { open as fsOpen, readdir as fsReaddir, readFile as fsReadFile } from 'node:fs/promises'
import { join } from 'node:path'

import { parseDocFrontmatter } from './doc-frontmatter.mjs'
import { posixPath, readJsonSafe } from './git-core.mjs'
import { scanLines } from './markdown-scan.mjs'

const HEAD_BYTES = 2048
const HEAD_BUF = Buffer.allocUnsafe(HEAD_BYTES)
const UNCHECKED_FAST_RE = /^[ \t]*-[ \t]+\[ \][ \t]+/m
const DOC_DIRS = Object.freeze([
  ['docs/specs', 'spec'],
  ['docs/archive/specs', 'spec'],
  ['docs/todo', 'todo'],
  ['docs/archive/todo', 'todo'],
])

function readSpecHeadSync(absPath) {
  let fd = null
  try {
    fd = openSync(absPath, 'r')
    const n = readSync(fd, HEAD_BUF, 0, HEAD_BYTES, 0)
    return n > 0 ? HEAD_BUF.toString('utf8', 0, n) : ''
  } catch {
    return ''
  } finally {
    if (fd !== null) {
      try { closeSync(fd) } catch { /* ignore */ }
    }
  }
}

async function readSpecHeadAsync(absPath) {
  let fh = null
  try {
    fh = await fsOpen(absPath, 'r')
    const buf = Buffer.allocUnsafe(HEAD_BYTES)
    const { bytesRead } = await fh.read(buf, 0, HEAD_BYTES, 0)
    return bytesRead > 0 ? buf.toString('utf8', 0, bytesRead) : ''
  } catch {
    return ''
  } finally {
    if (fh !== null) {
      try { await fh.close() } catch { /* ignore */ }
    }
  }
}

function parseFrontmatterHeadOnly(text) {
  if (!text || (!text.startsWith('---\n') && !text.startsWith('---\r\n'))) return null
  const closeIdx = text.indexOf('\n---', 3)
  return parseDocFrontmatter(closeIdx < 0 ? text : text.slice(0, closeIdx + 5))?.data ?? null
}

function inspectDocContent(rel, kind, content, taskId, findings) {
  const fm = parseFrontmatterHeadOnly(content)
  if (!fm) return
  const status = String(fm.status ?? '').trim().toLowerCase()
  const docTask = fm.task_id ? String(fm.task_id).trim() : null
  if (taskId && docTask && docTask !== taskId && !rel.includes(taskId)) return
  if (status === 'superseded' || status === 'dropped') return

  if (kind === 'spec' && (status === 'implemented' || status === 'done' || fm.implemented === true)) {
    const approvedOk = fm.approved === true || String(fm.approved).toLowerCase() === 'true'
    const critiqueOk = /^(?:passed|skipped|override)\b/i.test(String(fm.plan_critique ?? '').trim())
    if (!approvedOk || !critiqueOk) {
      findings.push({
        code: 'BYPASS_UNAPPROVED_SPEC',
        file: rel,
        taskId: docTask,
        detail: `SPEC 已标 ${status} 但 approved=${String(fm.approved ?? false)} / plan_critique=${String(fm.plan_critique ?? 'none')}`,
      })
    }
  }

  if (kind === 'todo' && (status === 'done' || status === 'archived')) {
    if (!rel.startsWith('docs/archive/')) {
      findings.push({ code: 'BYPASS_UNARCHIVED_TODO', file: rel, taskId: docTask, detail: `Todo 已标 ${status} 但仍滞留 ${rel}` })
    }
    if (UNCHECKED_FAST_RE.test(content)) {
      let unchecked = 0
      for (const info of scanLines(content.replace(/\r\n/g, '\n'))) {
        if (info.inFence) continue
        if (/^\s*-\s+\[\s\]\s+/.test(info.line) && !/waived|豁免/i.test(info.line)) unchecked += 1
      }
      if (unchecked > 0) {
        findings.push({ code: 'BYPASS_UNCHECKED_TODO', file: rel, taskId: docTask, detail: `Todo 已标 ${status} 但仍有 ${unchecked} 条未勾选` })
      }
    }
  }
}

function inspectLedgers(mainRoot, ledgers, { taskId, includeCleaned }, findings) {
  for (const t of ledgers) {
    if (!t || typeof t !== 'object' || !t.taskId) continue
    if (taskId && t.taskId !== taskId) continue
    const isMerged = t.status === 'merged' || (includeCleaned && Boolean(t.mergedAt))
    if (!isMerged) continue
    if (t.todoFile && !posixPath(t.todoFile).startsWith('docs/archive/') && existsSync(join(mainRoot, t.todoFile))) {
      findings.push({ code: 'BYPASS_UNARCHIVED_TODO', file: posixPath(t.todoFile), taskId: t.taskId, detail: `任务 ${t.taskId} 已合入但 Todo 仍未归档` })
    }
    const caseType = Number(t.caseType ?? 2)
    const needsReview = caseType >= 2
      && !t.planBootstrap
      && !t.singleSessionHumanMerge
      && !(t.policy?.riskTier === 'low' && t.policy?.independentReviewRequired === false)
    const hasPassRound = Array.isArray(t.rounds) && t.rounds.some((r) => String(r?.verdict ?? '').toLowerCase() === 'pass')
    if (needsReview && (!t.reviewPassed || !hasPassRound)) {
      findings.push({ code: 'BYPASS_MISSING_REVIEW_RECEIPT', file: null, taskId: t.taskId, detail: `任务 ${t.taskId} 已合入但缺少有效独立审查通过回执` })
    }
  }
}

/** 同步终检旁路审计（供 `flow status` 等同步调用方使用）。 */
export function runBypassAudit(mainRoot, { taskId = null, includeCleaned = false } = {}) {
  const findings = []
  for (const [dirRel, kind] of DOC_DIRS) {
    const absDir = join(mainRoot, dirRel)
    if (!existsSync(absDir)) continue
    let names = []
    try { names = readdirSync(absDir).filter((n) => n.endsWith('.md')).sort() } catch { continue }
    for (const name of names) {
      const absFile = join(absDir, name)
      let content = ''
      if (kind === 'spec') content = readSpecHeadSync(absFile)
      else {
        try { content = readFileSync(absFile, 'utf8') } catch { continue }
      }
      inspectDocContent(posixPath(join(dirRel, name)), kind, content, taskId, findings)
    }
  }
  const tasksDir = join(mainRoot, '.worktrees', '.state', 'tasks')
  const ledgers = []
  if (existsSync(tasksDir)) {
    try {
      for (const n of readdirSync(tasksDir).filter((f) => f.endsWith('.json')).sort()) {
        const data = readJsonSafe(join(tasksDir, n))
        if (data) ledgers.push(data)
      }
    } catch { /* ignore */ }
  }
  inspectLedgers(mainRoot, ledgers, { taskId, includeCleaned }, findings)
  return { ok: findings.length === 0, count: findings.length, findings }
}

/** 异步并发终检旁路审计（供 `scripts/review.mjs` 与 `survey()` 并行掩盖 I/O 延迟）。 */
export async function runBypassAuditAsync(mainRoot, { taskId = null, includeCleaned = false } = {}) {
  const findings = []
  await Promise.all(DOC_DIRS.map(async ([dirRel, kind]) => {
    const absDir = join(mainRoot, dirRel)
    let names = []
    try { names = (await fsReaddir(absDir)).filter((n) => n.endsWith('.md')).sort() } catch { return }
    const contents = await Promise.all(names.map(async (name) => {
      const absFile = join(absDir, name)
      try { return kind === 'spec' ? await readSpecHeadAsync(absFile) : await fsReadFile(absFile, 'utf8') } catch { return '' }
    }))
    for (let i = 0; i < names.length; i += 1) {
      inspectDocContent(posixPath(join(dirRel, names[i])), kind, contents[i], taskId, findings)
    }
  }))
  const tasksDir = join(mainRoot, '.worktrees', '.state', 'tasks')
  let ledgers = []
  try {
    const tNames = (await fsReaddir(tasksDir)).filter((f) => f.endsWith('.json')).sort()
    ledgers = await Promise.all(tNames.map(async (n) => {
      try { return JSON.parse(await fsReadFile(join(tasksDir, n), 'utf8')) } catch { return null }
    }))
  } catch { ledgers = [] }
  inspectLedgers(mainRoot, ledgers, { taskId, includeCleaned }, findings)
  return { ok: findings.length === 0, count: findings.length, findings }
}
