/**
 * guard-check.mjs —— 零宿主纯仓态执行期护栏原语（pre-write / pre-commit / pre-push / stop-check）。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块与同层 lib/），绝不内建多宿主 Hook 方言表。
 * 统一输出 POSIX 退出码 `0`（放行）/ `2`（阻断 + stderr 唯一 `Next:`）与通用 JSON `{ allowed, code, reason, next }`。
 */

import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import { EXIT } from './exit-codes.mjs'
import { canonicalPath, matchGlob, normRel, posixPath, readJsonSafe, resolveFlowStateRoot, updateJsonLockedSync } from './git-core.mjs'
import {
  readHeadFast,
  readRefsFast,
  resolveCommonGitDir,
  resolveDefaultBranchFromRefs,
  resolveGitDirFast,
} from './git-fast.mjs'
import { resolveRepoAdapter } from './repo-adapter.mjs'
import { formatSkillCliJson, rewriteSkillCliCommandsDeep, rewriteSkillCliCommandsInText } from './runtime-cmd.mjs'

export const GUARD_STAGES = Object.freeze(['pre-write', 'pre-commit', 'pre-push', 'stop-check'])

const PURE_DOC_EXT_RE = /\.(?:md|markdown|txt|rst|adoc|org)$/i
const DOC_CONTROL_FILES = new Set(['AGENTS.md', 'SKILL.md', 'CLAUDE.md'])
const TRUTHY_ENV_RE = /^(?:1|true|yes)$/i
const ZERO_SHA_RE = /^0{40,64}$/

function isTruthyEnv(val) {
  return TRUTHY_ENV_RE.test(String(val ?? '').trim())
}

function toRepoRel(repoRoot, filePath) {
  if (!filePath) return ''
  const raw = String(filePath).trim()
  if (!raw) return ''
  if (isAbsolute(raw)) {
    const rel = posixPath(relative(resolve(repoRoot), resolve(raw)))
    if (rel.startsWith('../') || rel === '..') return ''
    return normRel(rel)
  }
  return normRel(raw)
}

function matchesAnyGlob(rel, patterns = []) {
  const clean = normRel(rel)
  if (!clean || !Array.isArray(patterns) || patterns.length === 0) return false
  return patterns.some((raw) => {
    const p = posixPath(String(raw ?? '').trim()).replace(/^\.\//, '')
    if (!p) return false
    if (p.endsWith('/')) return clean === p.slice(0, -1) || clean.startsWith(p)
    return matchGlob(clean, p) || clean === p || clean.startsWith(`${p}/`)
  })
}

export function isGuardDoNotEditPath(rel, adapter) {
  const clean = normRel(rel)
  if (!clean) return false
  const patterns = [...(adapter?.doNotEdit ?? [])]
  const archiveDir = normRel(adapter?.docs?.archiveDir ?? 'docs/archive').replace(/\/+$/, '')
  if (archiveDir && !patterns.some((p) => normRel(p).replace(/\/+$/, '') === archiveDir)) {
    patterns.push(`${archiveDir}/`)
  }
  return matchesAnyGlob(clean, patterns)
}

export function isReleaseNotePath(rel, adapter) {
  const clean = normRel(rel)
  if (!clean) return false
  const configured = adapter?.docs?.releaseNotes ? normRel(adapter.docs.releaseNotes).replace(/\/+$/, '') : ''
  if (configured && (clean === configured || clean.startsWith(`${configured}/`))) return true
  return /(?:^|\/)release[-_]?notes\/.+\.md$/i.test(clean)
}

export function isCase1PureDocPath(rel, adapter) {
  const clean = normRel(rel)
  if (!clean) return false
  if (!PURE_DOC_EXT_RE.test(clean)) return false
  if (DOC_CONTROL_FILES.has(clean)) return false
  if (clean.startsWith('.github/') || clean.startsWith('.project-forge/') || clean.startsWith('.agents/')) return false
  if (matchesAnyGlob(clean, adapter?.highRisk ?? [])) return false
  if (isGuardDoNotEditPath(clean, adapter)) return false
  return true
}

function hasInProgressGitOpSync(wtGitDir) {
  if (!wtGitDir) return null
  if (existsSync(join(wtGitDir, 'MERGE_HEAD'))) return 'merge'
  if (existsSync(join(wtGitDir, 'REBASE_HEAD')) || existsSync(join(wtGitDir, 'rebase-merge')) || existsSync(join(wtGitDir, 'rebase-apply'))) {
    return 'rebase'
  }
  if (existsSync(join(wtGitDir, 'CHERRY_PICK_HEAD'))) return 'cherry-pick'
  if (existsSync(join(wtGitDir, 'REVERT_HEAD'))) return 'revert'
  return null
}

function readProtectedBranches(repoRoot, commonGitDir, currentBranch, env = process.env) {
  const rawEnv = String(env?.PF_PROTECTED_BRANCHES ?? '').trim()
  if (rawEnv) return rawEnv.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean)
  const cfg = spawnSync('git', ['config', '--get', 'project-forge.protectedBranches'], {
    cwd: repoRoot, encoding: 'utf8', windowsHide: true,
  })
  if (cfg.status === 0 && cfg.stdout?.trim()) {
    return cfg.stdout.trim().split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean)
  }
  const envDefault = String(env?.PF_DEFAULT_BRANCH ?? '').trim()
  if (envDefault) return [envDefault]
  const localInit = spawnSync('git', ['config', '--local', '--get', 'init.defaultBranch'], {
    cwd: repoRoot, encoding: 'utf8', windowsHide: true,
  })
  const initBranch = localInit.status === 0 ? localInit.stdout?.trim() : undefined
  const resolved = commonGitDir
    ? (readRefsFast(commonGitDir, currentBranch, initBranch, { strict: true })
        ?? resolveDefaultBranchFromRefs('', currentBranch, initBranch, { strict: true }))
    : (initBranch || 'main')
  return [resolved || 'main']
}

function parseNameStatusZ(buf) {
  if (!buf) return []
  const tokens = String(buf).split('\0')
  const entries = []
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]
    if (!tok) continue
    const status = tok.trim().toUpperCase()
    if (status.startsWith('R') || status.startsWith('C')) {
      const oldFile = normRel(tokens[i + 1] ?? '')
      const file = normRel(tokens[i + 2] ?? '')
      i += 2
      if (file || oldFile) entries.push({ status, oldFile, file })
    } else {
      const file = normRel(tokens[i + 1] ?? '')
      i += 1
      if (file) entries.push({ status, oldFile: '', file })
    }
  }
  return entries
}

function readStagedEntriesSync(repoRoot) {
  const res = spawnSync('git', ['diff', '--cached', '--name-status', '-z'], {
    cwd: repoRoot, encoding: 'utf8', windowsHide: true,
  })
  if (res.status !== 0) return []
  return parseNameStatusZ(res.stdout ?? '')
}

function readPorcelainEntriesSync(repoRoot) {
  const res = spawnSync('git', ['status', '--porcelain', '-z', '-u'], {
    cwd: repoRoot, encoding: 'utf8', windowsHide: true,
  })
  if (res.status !== 0 || !res.stdout) return []
  const tokens = res.stdout.split('\0')
  const out = []
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]
    if (!tok || tok.length < 4) continue
    const xy = tok.slice(0, 2)
    const file = normRel(tok.slice(3))
    let oldFile = ''
    if (/[RC]/.test(xy)) {
      oldFile = normRel(tokens[i + 1] ?? '')
      i += 1
    }
    if (file) out.push({ status: xy.trim() || 'M', xy, file, oldFile })
  }
  return out
}

function isExistingDoNotEditMutation(entry, adapter) {
  const st = String(entry?.status ?? '').trim().toUpperCase()
  const file = normRel(entry?.file ?? '')
  const oldFile = normRel(entry?.oldFile ?? '')
  if (st.startsWith('R')) {
    if (oldFile && isGuardDoNotEditPath(oldFile, adapter)) return true
    return false
  }
  if (st.startsWith('A') || st === '??') return false
  if (file && isGuardDoNotEditPath(file, adapter)) return true
  return false
}

const INITIAL_ONBOARDING_ADDED_RE = /^(?:\.agents\/skills\/.+|\.githooks\/pre-(?:commit|push)|docs\/(?:prd|specs|todo)\/\.gitkeep)$/
const INITIAL_ONBOARDING_CFG_FILES = new Set(['AGENTS.md', '.gitignore', '.gitattributes'])

function isInitialGovernanceOnboardingCommit(entries = [], adapter = {}) {
  const addingManifest = entries.some(
    (e) => normRel(e?.file ?? '') === '.agents/skills/.pf-manifest.json'
      && String(e?.status ?? '').trim().toUpperCase() === 'A',
  )
  if (!addingManifest) return false
  return entries.every((e) => {
    const st = String(e?.status ?? '').trim().toUpperCase()
    const file = normRel(e?.file ?? '')
    if (!file) return true
    if (isAllowedProtectedBranchEntry(e, adapter)) return true
    if (st === 'A' && INITIAL_ONBOARDING_ADDED_RE.test(file)) return true
    if ((st === 'A' || st === 'M') && INITIAL_ONBOARDING_CFG_FILES.has(file)) return true
    return false
  })
}

function isAllowedProtectedBranchEntry(entry, adapter) {
  const st = String(entry?.status ?? '').trim().toUpperCase()
  const file = normRel(entry?.file ?? '')
  if (!file) return true
  if (isCase1PureDocPath(file, adapter)) return true
  if ((st.startsWith('A') || st === '??') && isReleaseNotePath(file, adapter)) return true
  return false
}

function buildBlocked({ stage, code, reason, next, details = {}, exitCode = EXIT.USAGE }) {
  return {
    ok: false,
    allowed: false,
    exitCode,
    stage,
    code,
    reason,
    next,
    details,
  }
}

function findActiveTaskLedgerForRootSync(root, commonGitDir, currentBranch) {
  const mainRoot = dirname(commonGitDir)
  const taskDirs = [
    join(resolveFlowStateRoot(commonGitDir, mainRoot), 'tasks'),
    join(mainRoot, '.worktrees', '.state', 'tasks'),
  ].filter((d) => existsSync(d))
  if (taskDirs.length === 0) return null
  const canonRoot = canonicalPath(root)
  const term = new Set(['merged', 'cleaned', 'aborted', 'closed'])
  for (const tasksDir of taskDirs) {
    let entries = []
    try { entries = readdirSync(tasksDir).filter((n) => n.endsWith('.json')) } catch { continue }
    for (const name of entries) {
      const rec = readJsonSafe(join(tasksDir, name))
      if (!rec || typeof rec !== 'object' || term.has(String(rec.status ?? '').toLowerCase())) continue
      if (rec.worktreePath && canonicalPath(resolve(mainRoot, rec.worktreePath)) === canonRoot) return rec
      if (currentBranch && rec.branch === currentBranch && (!rec.worktreePath || canonicalPath(resolve(mainRoot, rec.worktreePath)) === canonRoot)) return rec
    }
  }
  return null
}

function checkPlanBootstrapOrMissingSpecEntries(stage, entries, root, commonGitDir, currentBranch) {
  const ledger = findActiveTaskLedgerForRootSync(root, commonGitDir, currentBranch)
  if (!ledger || ledger.role === 'inbound-external-pr' || ledger.sandboxMode === true) return null
  const nonDocFiles = entries
    .map((e) => normRel(e?.file ?? ''))
    .filter((f) => f && !/^docs\//.test(f) && !PURE_DOC_EXT_RE.test(f))
  if (nonDocFiles.length === 0) return null
  if (ledger.planBootstrap === true || ledger.deliveryKind === 'plan-only') {
    return buildBlocked({
      stage,
      code: 'BLOCKED_PLAN_ONLY_CONTAMINATED_DIFF',
      exitCode: EXIT.FACT,
      reason: `任务 ${ledger.taskId} 处于 plan-only / --allow-plan-bootstrap 规划态，禁止提交或残留非文档代码改动（${nonDocFiles.slice(0, 4).join(', ')}）`,
      next: `先移除非文档改动或完成 SPEC 审批后正式启动实施位（flow.mjs start --task ${ledger.taskId}）`,
      details: { taskId: ledger.taskId, files: nonDocFiles },
    })
  }
  if (Number(ledger.caseType) >= 4 && !ledger.specFile && !ledger.archivedSpecFile) {
    return buildBlocked({
      stage,
      code: 'BLOCKED_PLAN_NOT_READY',
      exitCode: EXIT.FACT,
      reason: `Case ${ledger.caseType} 任务 ${ledger.taskId} 尚未绑定已批准 SPEC，禁止直接提交或残留代码改动（${nonDocFiles.slice(0, 4).join(', ')}）`,
      next: `node ".agents/skills/dev-plan/scripts/doc-plan.mjs" init --kind pair --slug ${ledger.slug || ledger.taskId} --task ${ledger.taskId} --title "${ledger.slug || ledger.taskId}" --agent <id>`,
      details: { taskId: ledger.taskId, files: nonDocFiles },
    })
  }
  return null
}

function buildAllowed({ stage, reason = 'ok', details = {} }) {
  return {
    ok: true,
    allowed: true,
    exitCode: EXIT.OK,
    stage,
    code: null,
    reason,
    next: null,
    details,
  }
}

export function evaluateGuardCheck({
  repoRoot = process.cwd(),
  stage = '',
  file = null,
  files = null,
  oncePerHead = false,
  env = process.env,
  stdinText = '',
} = {}) {
  const out = evaluateGuardCheckCore({ repoRoot, stage, file, files, oncePerHead, env, stdinText })
  return rewriteSkillCliCommandsDeep(out, repoRoot)
}

function evaluateGuardCheckCore({
  repoRoot = process.cwd(),
  stage = '',
  file = null,
  files = null,
  oncePerHead = false,
  env = process.env,
  stdinText = '',
} = {}) {
  const cleanStage = String(stage ?? '').trim().toLowerCase()
  if (!GUARD_STAGES.includes(cleanStage)) {
    return buildBlocked({
      stage: cleanStage || 'unknown',
      code: 'BLOCKED_GUARD_INVALID_STAGE',
      reason: `未知 guard 检查阶段：${cleanStage || '(空)'}（允许：${GUARD_STAGES.join(' | ')}）`,
      next: 'node ".agents/skills/pf-run.mjs" guard --stage <pre-write|pre-commit|pre-push|stop-check>',
    })
  }

  const root = resolve(String(repoRoot || process.cwd()))
  const wtGitDir = resolveGitDirFast(root)
  const commonGitDir = resolveCommonGitDir(root)
  if (!wtGitDir || !commonGitDir) {
    return buildAllowed({ stage: cleanStage, reason: 'non-git-repo' })
  }

  if (cleanStage === 'pre-commit' && isTruthyEnv(env?.PF_ALLOW_DIRECT_COMMIT)) {
    return buildAllowed({ stage: cleanStage, reason: 'PF_ALLOW_DIRECT_COMMIT' })
  }
  if (cleanStage === 'pre-push' && isTruthyEnv(env?.PF_ALLOW_DIRECT_PUSH)) {
    return buildAllowed({ stage: cleanStage, reason: 'PF_ALLOW_DIRECT_PUSH' })
  }

  const head = readHeadFast(wtGitDir, commonGitDir)
  if (!head || !head.oid) {
    return buildAllowed({ stage: cleanStage, reason: 'unborn-head' })
  }
  const gitOp = hasInProgressGitOpSync(wtGitDir)
  if (gitOp) {
    return buildAllowed({ stage: cleanStage, reason: `git-op-${gitOp}`, details: { gitOp } })
  }

  const currentBranch = head.detached ? null : (head.branch ?? null)
  const protectedBranches = readProtectedBranches(root, commonGitDir, currentBranch, env)
  const onProtectedBranch = Boolean(currentBranch && protectedBranches.includes(currentBranch))
  const adapter = resolveRepoAdapter(root)

  if (cleanStage === 'pre-write') {
    const rel = toRepoRel(root, file)
    if (!rel) return buildAllowed({ stage: cleanStage, reason: 'no-target-file' })
    const targetExists = existsSync(join(root, rel))
    if (targetExists && isGuardDoNotEditPath(rel, adapter)) {
      return buildBlocked({
        stage: cleanStage,
        code: 'BLOCKED_GUARD_DO_NOT_EDIT',
        reason: `禁止修改或删除受保护的只读归档路径：${rel}`,
        next: '先检查 AGENTS.md 的 do-not-edit 边界，改为编辑活跃文档或通过 flow.mjs finalize 归档',
        details: { file: rel },
      })
    }
    if (onProtectedBranch) {
      const allowedNewNote = !targetExists && isReleaseNotePath(rel, adapter)
      if (!isCase1PureDocPath(rel, adapter) && !allowedNewNote) {
        return buildBlocked({
          stage: cleanStage,
          code: 'BLOCKED_GUARD_PROTECTED_BRANCH',
          reason: `受保护分支 ${currentBranch} 禁止直接写改非 Case 1 纯文档文件：${rel}`,
          next: 'node ".agents/skills/dev-flow/scripts/flow.mjs" start --task <taskId> --adopt-dirty',
          details: { branch: currentBranch, file: rel },
        })
      }
    }
    return buildAllowed({ stage: cleanStage, reason: 'pre-write-ok', details: { file: rel, branch: currentBranch } })
  }

  if (cleanStage === 'pre-commit') {
    const entries = Array.isArray(files)
      ? files.map((f) => (typeof f === 'string' ? { status: 'M', file: normRel(f), oldFile: '' } : {
          status: String(f.status ?? 'M').trim().toUpperCase(),
          file: normRel(f.file ?? ''),
          oldFile: normRel(f.oldFile ?? ''),
        })).filter((e) => e.file || e.oldFile)
      : readStagedEntriesSync(root)
    if (entries.length === 0) return buildAllowed({ stage: cleanStage, reason: 'nothing-staged' })

    const doNotEditHits = entries.filter((e) => isExistingDoNotEditMutation(e, adapter))
    if (doNotEditHits.length > 0) {
      const hitList = doNotEditHits.map((e) => e.oldFile && isGuardDoNotEditPath(e.oldFile, adapter) ? e.oldFile : e.file)
      return buildBlocked({
        stage: cleanStage,
        code: 'BLOCKED_GUARD_DO_NOT_EDIT',
        reason: `禁止修改或删除已有 do-not-edit / 归档文件：${hitList.join(', ')}`,
        next: `git restore --staged ${hitList.join(' ')}`,
        details: { branch: currentBranch, files: hitList },
      })
    }

    if (onProtectedBranch && !isInitialGovernanceOnboardingCommit(entries, adapter)) {
      const disallowed = entries.filter((e) => !isAllowedProtectedBranchEntry(e, adapter))
      if (disallowed.length > 0) {
        const badFiles = disallowed.map((e) => e.file)
        return buildBlocked({
          stage: cleanStage,
          code: 'BLOCKED_GUARD_PROTECTED_BRANCH',
          reason: `受保护分支 ${currentBranch} 禁止直接提交非放行改动（${badFiles.slice(0, 6).join(', ')}）`,
          next: 'node ".agents/skills/dev-flow/scripts/flow.mjs" start --task <taskId> --adopt-dirty',
          details: { branch: currentBranch, files: badFiles },
        })
      }
    }
    const planGuardHit = checkPlanBootstrapOrMissingSpecEntries(cleanStage, entries, root, commonGitDir, currentBranch)
    if (planGuardHit) return planGuardHit
    return buildAllowed({ stage: cleanStage, reason: 'pre-commit-ok', details: { branch: currentBranch, count: entries.length } })
  }

  if (cleanStage === 'pre-push') {
    const lines = String(stdinText ?? '').replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean)
    const refSpecs = lines.length > 0
      ? lines.map((line) => {
          const [localRef = '', localSha = '', remoteRef = '', remoteSha = ''] = line.split(/\s+/)
          return { localRef, localSha, remoteRef, remoteSha }
        })
      : (currentBranch ? [{ localRef: `refs/heads/${currentBranch}`, localSha: head.oid, remoteRef: `refs/heads/${currentBranch}`, remoteSha: '' }] : [])
    for (const ref of refSpecs) {
      if (ref.localRef === '(delete)' || ZERO_SHA_RE.test(ref.localSha)) continue
      for (const pb of protectedBranches) {
        if (ref.remoteRef === `refs/heads/${pb}`) {
          return buildBlocked({
            stage: cleanStage,
            code: 'BLOCKED_GUARD_PROTECTED_BRANCH',
            reason: `禁止直接推送到受保护分支 ${pb}（${ref.remoteRef}）`,
            next: 'node ".agents/skills/dev-flow/scripts/flow.mjs" start --task <taskId> --slug <slug> --case <2|3|4>',
            details: { branch: pb, remoteRef: ref.remoteRef },
          })
        }
      }
    }
    return buildAllowed({ stage: cleanStage, reason: 'pre-push-ok', details: { checkedRefs: refSpecs.length } })
  }

  // stop-check
  const cachePath = join(commonGitDir, 'project-forge-flow', 'guard-stop-cache.json')
  const dirtyEntries = readPorcelainEntriesSync(root)
  const stopPlanHit = dirtyEntries.length > 0 ? checkPlanBootstrapOrMissingSpecEntries(cleanStage, dirtyEntries, root, commonGitDir, currentBranch) : null
  if (stopPlanHit) return stopPlanHit
  if (oncePerHead && dirtyEntries.length === 0) {
    const cached = readJsonSafe(cachePath)
    if (cached && cached.headSha === head.oid && cached.branch === currentBranch) {
      return buildAllowed({ stage: cleanStage, reason: 'stop-check-cached', details: { headSha: head.oid, cached: true } })
    }
  }
  const doNotEditDirty = dirtyEntries.filter((e) => isExistingDoNotEditMutation(e, adapter))
  if (doNotEditDirty.length > 0) {
    const hitList = doNotEditDirty.map((e) => (e.oldFile && isGuardDoNotEditPath(e.oldFile, adapter) ? e.oldFile : e.file))
    return buildBlocked({
      stage: cleanStage,
      code: 'BLOCKED_GUARD_DO_NOT_EDIT',
      reason: `工作区存在对已有 do-not-edit / 归档文件的改动：${hitList.join(', ')}`,
      next: `git checkout -- ${hitList.join(' ')}`,
      details: { branch: currentBranch, files: hitList },
    })
  }
  if (onProtectedBranch && dirtyEntries.length > 0) {
    const disallowed = dirtyEntries.filter((e) => !isAllowedProtectedBranchEntry(e, adapter))
    if (disallowed.length > 0) {
      const badFiles = disallowed.map((e) => e.file)
      return buildBlocked({
        stage: cleanStage,
        code: 'BLOCKED_GUARD_STOP_CHECK',
        reason: `受保护分支 ${currentBranch} 残留未隔离的非放行改动（${badFiles.slice(0, 6).join(', ')}）`,
        next: 'node ".agents/skills/dev-flow/scripts/flow.mjs" start --task <taskId> --adopt-dirty',
        details: { branch: currentBranch, files: badFiles },
      })
    }
  }
  if (oncePerHead && dirtyEntries.length === 0) {
    try {
      updateJsonLockedSync(cachePath, () => ({ headSha: head.oid, branch: currentBranch, checkedAt: new Date().toISOString() }), { fallback: {} })
    } catch { /* best-effort cache */ }
  }
  return buildAllowed({ stage: cleanStage, reason: 'stop-check-ok', details: { headSha: head.oid, dirtyCount: dirtyEntries.length } })
}

function parseGuardArgv(argv = []) {
  const opts = { stage: '', file: null, dir: null, oncePerHead: false, json: false, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--help' || a === '-h') opts.help = true
    else if (a === '--json') opts.json = true
    else if (a === '--once-per-head') opts.oncePerHead = true
    else if (a === '--stage' && i + 1 < argv.length) { i += 1; opts.stage = argv[i] }
    else if (a.startsWith('--stage=')) opts.stage = a.slice('--stage='.length)
    else if (a === '--file' && i + 1 < argv.length) { i += 1; opts.file = argv[i] }
    else if (a.startsWith('--file=')) opts.file = a.slice('--file='.length)
    else if (a === '--dir' && i + 1 < argv.length) { i += 1; opts.dir = argv[i] }
    else if (a.startsWith('--dir=')) opts.dir = a.slice('--dir='.length)
  }
  return opts
}

export function runGuardCli(argv = [], { cwd = process.cwd(), env = process.env, stdinText = '' } = {}) {
  const opts = parseGuardArgv(argv)
  if (opts.help) {
    process.stdout.write([
      '用法：node ".agents/skills/pf-run.mjs" guard --stage <pre-write|pre-commit|pre-push|stop-check> [选项]',
      '',
      '选项：',
      '  --stage <阶段>     必填：pre-write | pre-commit | pre-push | stop-check',
      '  --file <路径>      pre-write 阶段目标文件路径',
      '  --once-per-head    stop-check 阶段同 HEAD 干净态幂等缓存',
      '  --dir <仓库目录>   指定目标仓库根目录（默认当前目录）',
      '  --json             输出通用 JSON { allowed, code, reason, next }',
      '',
    ].join('\n'))
    return EXIT.OK
  }
  const effectiveRoot = opts.dir ? resolve(cwd, opts.dir) : cwd
  const result = evaluateGuardCheck({
    repoRoot: effectiveRoot,
    stage: opts.stage,
    file: opts.file,
    oncePerHead: opts.oncePerHead,
    env,
    stdinText,
  })
  const payload = rewriteSkillCliCommandsDeep({
    allowed: result.allowed,
    code: result.code,
    reason: result.reason,
    next: result.next,
    stage: result.stage,
  }, effectiveRoot)
  if (opts.json) {
    process.stdout.write(formatSkillCliJson(payload, effectiveRoot))
  } else if (!result.allowed) {
    process.stderr.write(`${result.code}: ${result.reason}\n`)
    if (result.next) process.stderr.write(`Next: ${result.next}\n`)
  }
  return result.exitCode
}
