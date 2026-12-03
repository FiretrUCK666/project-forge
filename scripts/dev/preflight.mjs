#!/usr/bin/env node
/**
 * preflight.mjs —— 这个 skill 自己的结构自检主入口（协调契约、套件卫生、端到端冒烟与 --package 校验）。
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { countTextLines } from '../../kit/skills/lib/static-gates.mjs'
import { stripCodeCommentsLines } from '../../kit/skills/lib/static-gates-lexer.mjs'
import { isRepoOnlyPath, templateVarsOf } from '../lib/protocol.mjs'
import { isMainModule } from '../lib/text.mjs'
import {
  acceptanceIdMissing, completionRecordBeforeMerge, finishCommandsOf,
  finishRequiredMissing, finishSectionRange, finishSiteRolesMissing,
  finishStepBodies, finishStepsState, matchHeadings, reviewBlockMissing,
  runContractChecks, validateDocTocAnchors,
} from './preflight-contracts.mjs'
import { evaluateKitSkillBudget, runSuiteChecks } from './preflight-suite.mjs'
import { runE2eChecks } from './preflight-e2e.mjs'

export {
  acceptanceIdMissing,
  completionRecordBeforeMerge,
  evaluateKitSkillBudget,
  finishCommandsOf,
  finishRequiredMissing,
  finishSectionRange,
  finishSiteRolesMissing,
  finishStepBodies,
  finishStepsState,
  matchHeadings,
  reviewBlockMissing,
  validateDocTocAnchors,
}

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..', '..')

if (isMainModule(import.meta.url, process.argv[1])) {
  const cleanups = []
  if (!String(process.env.PF_BACKUP_DIR ?? '').trim()) {
    const testBackupRoot = mkdtempSync(join(tmpdir(), 'pf-test-bk-'))
    process.env.PF_BACKUP_DIR = testBackupRoot
    cleanups.push(testBackupRoot)
  }
  if (!String(process.env.PF_RUNTIME_CACHE_DIR ?? '').trim()) {
    const testRuntimeRoot = mkdtempSync(join(tmpdir(), 'pf-test-rt-'))
    process.env.PF_RUNTIME_CACHE_DIR = testRuntimeRoot
    cleanups.push(testRuntimeRoot)
  }
  if (cleanups.length > 0) {
    process.on('exit', () => {
      for (const d of cleanups) {
        try {
          rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
        } catch { /* 留给系统清理 */ }
      }
    })
  }
}

const failures = []
const notes = []
const fail = (msg) => failures.push(msg)
const note = (msg) => notes.push(msg)

function rel(p) {
  return relative(ROOT, p).split('\\').join('/')
}

function isWorktreeCheckout(dir) {
  try {
    return statSync(join(dir, '.git')).isFile()
  } catch {
    return false
  }
}

const rawTextCache = new Map()
function readRawText(p) {
  let v = rawTextCache.get(p)
  if (v === undefined) {
    v = readFileSync(p, 'utf8')
    rawTextCache.set(p, v)
  }
  return v
}

const textCache = new Map()
function readText(p) {
  let v = textCache.get(p)
  if (v === undefined) {
    v = readRawText(p).replace(/^\uFEFF/, '')
    textCache.set(p, v)
  }
  return v
}

const codeTextCache = new Map()
function getCodeText(abs, text = null) {
  let v = codeTextCache.get(abs)
  if (v === undefined) {
    v = stripCodeCommentsLines(text ?? readText(abs), 'mjs').join('\n')
    codeTextCache.set(abs, v)
  }
  return v
}

const walkDirCache = new Map()
function walkAllRaw(dir) {
  let cached = walkDirCache.get(dir)
  if (cached) return cached
  const out = []
  if (existsSync(dir)) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.worktrees') continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) out.push(...walkAllRaw(full))
      else if (entry.isFile()) out.push(full)
    }
  }
  walkDirCache.set(dir, out)
  return out
}

function walk(dir, pred) {
  const all = walkAllRaw(dir)
  return pred === undefined ? [...all] : all.filter(pred)
}

const TRAILING_BLANK_LINE_RE = /\r?\n[ \t]*\r?\n+$/

const KIT_TEXT_EXT_RE = /\.(?:mjs|js|md|json|ya?ml|sh|txt|svg)$/i

/** 门禁：拦截 `kit/` 文本文件 EOF 尾空行（兼容 LF 与 Windows CRLF，自动跳过含 NUL 字节的二进制文件）。 */
export function checkKitTrailingBlankLines({
  ROOT: rootDir = ROOT,
  rel: relFn = rel,
  walk: walkFn = walk,
  readRawText: readRawFn = null,
  fail: failFn = fail,
  note: noteFn = note,
} = {}) {
  const kitFiles = walkFn(join(rootDir, 'kit'))
  let checkedText = 0
  let badCount = 0
  for (const abs of kitFiles) {
    let text
    if (typeof readRawFn === 'function' && KIT_TEXT_EXT_RE.test(abs)) {
      try { text = readRawFn(abs) } catch { continue }
      if (text.slice(0, 4096).includes('\0')) continue
    } else {
      let buf
      try { buf = readFileSync(abs) } catch { continue }
      if (buf.subarray(0, 4096).includes(0)) continue
      text = buf.toString('utf8')
    }
    checkedText += 1
    if (TRAILING_BLANK_LINE_RE.test(text)) {
      badCount += 1
      failFn(`kit/ 文本文件末尾存在多余空行（触发 git diff --check 告警）：${relFn(abs)}`)
    }
  }
  if (badCount === 0) noteFn(`kit/ EOF 尾空行门禁：${checkedText} 个文本文件均无多余尾空行（兼容 LF/CRLF）`)
}

/** 门禁：校验逐字 `from -> to` 注入条目数不超过只降不增棘轮上限（671），防脆性替换表膨胀。 */
export async function checkVerbatimInjectionRatchet({ fail: failFn = fail, note: noteFn = note } = {}) {
  const { evaluateVerbatimInjectionRatchet, INJECTIONS } = await import('./injections-data.mjs')
  const res = evaluateVerbatimInjectionRatchet(INJECTIONS)
  if (!res.ok) {
    failFn(res.reason)
    return res
  }
  noteFn(`逐字注入棘轮：${res.verbatimCount}/${res.maxAllowed} 条（只降不增，重构换轨须同 PR 注销旧条目并下调上限）`)
  return res
}

/**
 * 这个相对路径是不是「产品层」——拿到包的人真正需要的那几处。
 */
export function isProductLayerPath(relPath) {
  const p = String(relPath ?? '').replace(/\\/g, '/')
  if (p === 'SKILL.md' || p === 'README.md' || p === 'LICENSE') return true
  if (/^README\.[a-z0-9_-]+\.md$/i.test(p)) return true
  if (/^assets\/readme\/[a-z0-9_-]+\.svg$/i.test(p)) return true
  return /^(?:references|templates|scripts|kit)\//.test(p)
}

function checkPackage(listPath) {
  if (!existsSync(listPath)) {
    process.stderr.write(`找不到条目清单：${listPath}\n`)
    return 2
  }
  const all = readFileSync(listPath, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean)
  if (all.length === 0) {
    process.stderr.write('条目清单是空的——`git archive` 那一步失败时，空清单会被读成「没漏」，那是假绿。\n')
    return 1
  }
  const entries = all.filter((e) => !e.endsWith('/'))
  const dirs = all.length - entries.length

  const leaked = entries.filter((e) => isRepoOnlyPath(e))
  if (leaked.length > 0) {
    for (const e of leaked) process.stderr.write(`FAIL  ${e} 属于「不进包」的结构规则，却出现在用户包里\n`)
    process.stderr.write(`\n用户包核对未通过：${leaked.length} 个条目不该在包里。\n`)
    return 1
  }

  const unclaimed = entries.filter((e) => !isProductLayerPath(e))
  if (unclaimed.length > 0) {
    for (const e of unclaimed) process.stderr.write(`FAIL  ${e} 不在产品层（SKILL.md / references/ / templates/ / scripts/ / kit/ / assets/readme/*.svg），也没被排除——它凭什么在用户包里？\n`)
    process.stderr.write(`\n用户包核对未通过：${unclaimed.length} 个条目没有归属。要发就归进产品层，不发就写进 .gitattributes 的 export-ignore。\n`)
    return 1
  }

  let missingRequired = 0
  for (const r of ['SKILL.md', 'LICENSE', 'README.md']) {
    if (entries.includes(r)) continue
    process.stderr.write(`FAIL  用户包里没有 ${r}\n`)
    missingRequired += 1
  }
  if (missingRequired > 0) {
    process.stderr.write(`\n用户包核对未通过：缺 ${missingRequired} 个必需项。\n`)
    return 1
  }
  process.stdout.write(`用户包：${entries.length} 个文件（另有 ${dirs} 个目录项），没有越界，没有无归属条目，必需项齐全。\n`)
  return 0
}

function collectChangedRelPaths(root) {
  const out = new Set()
  const st = spawnSync('git', ['status', '--porcelain=v1', '-z'], { cwd: root, encoding: 'utf8' })
  if (st.status === 0 && st.stdout) {
    const parts = st.stdout.split('\0')
    for (let i = 0; i < parts.length; i += 1) {
      const entry = parts[i]
      if (!entry || entry.length < 4) continue
      const code = entry.slice(0, 2)
      const p = entry.slice(3).replace(/\\/g, '/')
      if (p) out.add(p)
      if (code.includes('R') || code.includes('C')) i += 1
    }
  }
  if (out.size === 0) {
    const df = spawnSync('git', ['diff', '--name-only', 'HEAD~1..HEAD'], { cwd: root, encoding: 'utf8' })
    if (df.status === 0 && df.stdout) {
      for (const line of df.stdout.split(/\r?\n/)) {
        const p = line.trim().replace(/\\/g, '/')
        if (p) out.add(p)
      }
    }
  }
  return out
}

async function main() {
  const argv = process.argv.slice(2)
  const changedOnly = argv.includes('--changed')
  const pkgIndex = argv.indexOf('--package')
  if (pkgIndex >= 0) {
    const listPath = argv[pkgIndex + 1]
    if (!listPath) {
      process.stderr.write('用法：node scripts/dev/preflight.mjs --package <条目清单文件>\n')
      return 2
    }
    return checkPackage(listPath)
  }

  const validPhases = new Set(['contracts', 'suite', 'e2e'])
  const onlyPhaseEq = argv.find((a) => a.startsWith('--only-phase='))
  const onlyPhaseIdx = argv.indexOf('--only-phase')
  const rawOnlyPhase = onlyPhaseEq
    ? onlyPhaseEq.slice('--only-phase='.length)
    : (onlyPhaseIdx >= 0 ? argv[onlyPhaseIdx + 1] : null)
  let selectedPhases = null
  if (rawOnlyPhase !== null) {
    const parsed = String(rawOnlyPhase ?? '').split(',').map((s) => s.trim()).filter(Boolean)
    if (parsed.length === 0 || parsed.some((p) => !validPhases.has(p))) {
      process.stderr.write(`用法：--only-phase 仅支持 contracts,suite,e2e 的子集，收到：${rawOnlyPhase}\n`)
      return 2
    }
    selectedPhases = new Set(parsed)
  }

  const changedSet = changedOnly ? collectChangedRelPaths(ROOT) : null
  if (changedOnly && changedSet.size === 0) {
    process.stdout.write('\n自检通过（--changed）：工作区无改动，0 项失败。\n')
    return 0
  }

  const ctx = {
    ROOT,
    rel,
    readRawText,
    readText,
    getCodeText,
    countLines: countTextLines,
    walk,
    isWorktreeCheckout,
    templateVarsOf,
    isRepoOnlyPath,
    isProductLayerPath,
    changedSet,
    fail,
    note,
  }

  const runContracts = !selectedPhases || selectedPhases.has('contracts')
  const runSuite = !selectedPhases || selectedPhases.has('suite')
  const needsE2e = (!selectedPhases || selectedPhases.has('e2e')) && (!changedSet || [...changedSet].some((p) => (
    p === 'SKILL.md' || p === 'AGENTS.md' || /^templates\//.test(p)
    || /^scripts\/(?:[^/]+\.mjs|lib\/)/.test(p) || /^kit\//.test(p)
  )))

  const e2ePromise = needsE2e
    ? runE2eChecks(ctx)
    : Promise.resolve(selectedPhases ? undefined : note('增量模式（--changed）：未触及产品引擎与模板，跳过全量 E2E 冒烟'))
  const suitePromise = runSuite
    ? Promise.all([
        runSuiteChecks(ctx),
        checkVerbatimInjectionRatchet(ctx),
        Promise.resolve().then(() => checkKitTrailingBlankLines(ctx)),
      ])
    : Promise.resolve()
  const contractsPromise = runContracts ? runContractChecks(ctx) : Promise.resolve()

  await Promise.all([e2ePromise, suitePromise, contractsPromise])

  for (const n of notes) process.stdout.write(`  ${n}\n`)
  if (failures.length === 0) {
    process.stdout.write(`\n自检通过：0 项失败（${notes.length} 项读数）。\n`)
    return 0
  }
  process.stderr.write('\n')
  for (const f of failures) process.stderr.write(`FAIL  ${f}\n`)
  process.stderr.write(`\n自检未通过：${failures.length} 项失败。\n`)
  return 1
}

if (isMainModule(import.meta.url, process.argv[1])) {
  Promise.resolve(main()).then((code) => process.exit(code))
}
