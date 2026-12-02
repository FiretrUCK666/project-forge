/**
 * edit-gate-scope.mjs —— edit-gate 的基线解析、变更集收集、托管套件哈希跳过、邻近复用提示与报告格式化模块。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块与 `kit/skills/lib/`），单向被 `edit-gate.mjs` 引用。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative } from 'node:path'

import { formatPreEditEnrichmentLines } from '../../lib/concurrency-radar.mjs'
import { execSafe, execShellCommand, resolveExecutable } from '../../lib/exec.mjs'
import {
  LIKELY_DEFAULT_BRANCHES, gitDiffNameStatusZ, gitRun, gitStatusPorcelainZ, isMacOsJunkPath,
  posixPath, readJsonSafe, readTextSafe, sha256Text,
} from '../../lib/git.mjs'
import { readGitObjectFast, readHeadFast, resolveCommonGitDir, resolveGitDirFast, resolveRefShaFast } from '../../lib/git-fast.mjs'
import { resolveRepoAdapter } from '../../lib/repo-adapter.mjs'
import { CODE_EXT_RE, FIXTURE_FILE_RE, TEST_FILE_RE } from '../../lib/static-gates.mjs'
import { extractSymbols } from '../../lib/symbol-index.mjs'
import { PF_MANIFEST_REL } from '../../lib/tool-owned.mjs'

async function isDetachedHead(workRoot, fastHead) {
  if (fastHead) return !fastHead.branch
  const sym = await gitRun(workRoot, ['symbolic-ref', '--quiet', 'HEAD'])
  return !sym.ok
}

async function verifyCommitSha(workRoot, commonDir, sha) {
  if (!sha) return false
  if (commonDir && /^[0-9a-f]{40,64}$/i.test(sha) && readGitObjectFast(commonDir, sha)?.type === 'commit') {
    return true
  }
  return (await gitRun(workRoot, ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`])).ok
}

/**
 * 严格按优先级解析 diff / 棘轮基线：
 * 1) 显式 `--base <ref>`；
 * 2) `taskLedger.baseSha`（验真为有效 commit；等于 HEAD 时短接，不落入过期 origin/<branch>）；
 * 3) 本地默认分支 `merge-base`（本地分支存在且等于 HEAD 时同样短接）；
 * 4) 仅本地默认分支均缺失时回退 `origin/<defaultBranch>`；
 * 5) 游离 HEAD 或浅克隆基线不可达时显性降级 `HEAD~1` 并附 `baseFallbackReason`。
 */
export async function resolveCompareBaseSha(workRoot, isGit, defaultBranch, taskLedger, explicitBase = null) {
  if (!isGit) return { hasBranchBase: false, baseRef: null, source: 'non-git' }
  const fastGitDir = resolveGitDirFast(workRoot)
  const commonDir = fastGitDir ? (resolveCommonGitDir(fastGitDir, { treatAsGitDir: true }) ?? fastGitDir) : null
  const fastHead = readHeadFast(fastGitDir, commonDir)
  const headSha = fastHead?.oid ?? ((await gitRun(workRoot, ['rev-parse', '--verify', 'HEAD'])).stdout?.trim() || null)
  if (!headSha) return { hasBranchBase: false, baseRef: null, source: 'unborn-head' }

  if (explicitBase) {
    const cleanBase = String(explicitBase).trim()
    let targetSha = null
    if (commonDir && !/[~^:@]/.test(cleanBase)) {
      targetSha = /^[0-9a-f]{40,64}$/i.test(cleanBase) && readGitObjectFast(commonDir, cleanBase)?.type === 'commit'
        ? cleanBase
        : (resolveRefShaFast(commonDir, cleanBase.startsWith('refs/') ? cleanBase : `refs/heads/${cleanBase}`)
          ?? resolveRefShaFast(commonDir, `refs/remotes/${cleanBase}`) ?? null)
    }
    if (!targetSha) targetSha = (await gitRun(workRoot, ['rev-parse', '--verify', '--quiet', `${cleanBase}^{commit}`])).stdout?.trim() || null
    if (targetSha) {
      const mbSha = (await gitRun(workRoot, ['--no-optional-locks', 'merge-base', targetSha, 'HEAD'])).stdout?.trim() || ''
      if (mbSha && mbSha !== headSha) return { hasBranchBase: true, baseRef: mbSha, source: 'explicit-base' }
      if (targetSha !== headSha) return { hasBranchBase: true, baseRef: targetSha, source: 'explicit-base' }
      return { hasBranchBase: false, baseRef: 'HEAD', source: 'explicit-base-head' }
    }
  }

  let baseFallbackReason = null
  if (taskLedger?.baseSha) {
    const ledgerSha = String(taskLedger.baseSha).trim()
    if (ledgerSha === headSha) {
      return { hasBranchBase: false, baseRef: 'HEAD', source: 'task-ledger-head' }
    }
    if (await verifyCommitSha(workRoot, commonDir, ledgerSha)) {
      return { hasBranchBase: true, baseRef: ledgerSha, source: 'task-ledger' }
    }
    baseFallbackReason = `taskLedger.baseSha (${ledgerSha.slice(0, 12)}) 不可达（疑似浅克隆），已显性降级基线解析`
  }

  const localCandidates = [...new Set([defaultBranch, ...LIKELY_DEFAULT_BRANCHES].filter(Boolean))]
  let foundAnyLocalDefault = false
  for (const branchName of localCandidates) {
    const localSha = (commonDir ? resolveRefShaFast(commonDir, `refs/heads/${branchName}`) : null)
      ?? ((await gitRun(workRoot, ['rev-parse', '--verify', '--quiet', `refs/heads/${branchName}`])).stdout?.trim() || null)
    if (!localSha) continue
    foundAnyLocalDefault = true
    if (localSha === headSha) {
      return { hasBranchBase: false, baseRef: 'HEAD', source: 'local-default-head', ...(baseFallbackReason ? { baseFallbackReason } : {}) }
    }
    const mbSha = (await gitRun(workRoot, ['--no-optional-locks', 'merge-base', localSha, 'HEAD'])).stdout?.trim() || ''
    if (mbSha && mbSha !== headSha) {
      return { hasBranchBase: true, baseRef: mbSha, source: 'local-default-branch', ...(baseFallbackReason ? { baseFallbackReason } : {}) }
    }
    if (mbSha === headSha) {
      return { hasBranchBase: false, baseRef: 'HEAD', source: 'local-default-head', ...(baseFallbackReason ? { baseFallbackReason } : {}) }
    }
  }

  if (!foundAnyLocalDefault) {
    for (const branchName of localCandidates) {
      const remoteRef = `origin/${branchName}`
      const remoteSha = (commonDir ? resolveRefShaFast(commonDir, `refs/remotes/${remoteRef}`) : null)
        ?? ((await gitRun(workRoot, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remoteRef}`])).stdout?.trim() || null)
      if (!remoteSha) continue
      const mbSha = (await gitRun(workRoot, ['--no-optional-locks', 'merge-base', remoteSha, 'HEAD'])).stdout?.trim() || ''
      if (mbSha && mbSha !== headSha) {
        return { hasBranchBase: true, baseRef: mbSha, source: 'origin-fallback', ...(baseFallbackReason ? { baseFallbackReason } : {}) }
      }
    }
  }

  if (baseFallbackReason || await isDetachedHead(workRoot, fastHead)) {
    const parentRes = await gitRun(workRoot, ['rev-parse', '--verify', '--quiet', 'HEAD~1'])
    if (parentRes.ok && parentRes.stdout.trim() && parentRes.stdout.trim() !== headSha) {
      return {
        hasBranchBase: true,
        baseRef: parentRes.stdout.trim(),
        detachedFallback: !baseFallbackReason,
        source: baseFallbackReason ? 'shallow-parent-fallback' : 'detached-parent-fallback',
        ...(baseFallbackReason ? { baseFallbackReason } : {}),
      }
    }
  }
  return { hasBranchBase: false, baseRef: 'HEAD', source: 'head', ...(baseFallbackReason ? { baseFallbackReason } : {}) }
}

export function normalizeRelFile(repoRoot, raw) {
  const s = String(raw ?? '').trim()
  if (!s) return ''
  const rel = isAbsolute(s) ? relative(repoRoot, s) : s
  return posixPath(rel).replace(/^\.\//, '').replace(/^\/+/, '')
}

export async function collectChangedEntries(workRoot, isGit, defaultBranch, { taskLedger = null, explicitBase = null, baseInfo = null } = {}) {
  const byFile = new Map()
  const deletedFiles = new Set()
  if (!isGit) return { entries: [], deletedFiles }

  const st = await gitStatusPorcelainZ(workRoot)
  if (st.ok) {
    for (const e of st.entries) {
      if (!e.file || isMacOsJunkPath(e.file)) continue
      const status = String(e.status ?? 'M').trim()
      const rel = posixPath(e.file)
      if (status.includes('D') && !status.includes('R')) {
        deletedFiles.add(rel)
        continue
      }
      byFile.set(rel, { file: rel, status: status.includes('R') ? 'R' : status || 'M' })
    }
  }

  const fastGitDir = resolveGitDirFast(workRoot)
  const fastHead = readHeadFast(fastGitDir)
  const hasHead = fastHead ? Boolean(fastHead.oid) : (await gitRun(workRoot, ['rev-parse', '--verify', 'HEAD'])).ok
  if (!hasHead) return { entries: [...byFile.values()], deletedFiles }

  const resolvedBase = baseInfo ?? await resolveCompareBaseSha(workRoot, isGit, defaultBranch, taskLedger, explicitBase)
  const shouldDiffBase = resolvedBase.hasBranchBase
    && resolvedBase.baseRef
    && resolvedBase.baseRef !== 'HEAD'
    && (!resolvedBase.detachedFallback || (byFile.size === 0 && deletedFiles.size === 0))
  if (shouldDiffBase) {
    const diff = await gitDiffNameStatusZ(workRoot, [`${resolvedBase.baseRef}..HEAD`])
    if (diff.ok) {
      for (const e of diff.entries) {
        if (!e.file || isMacOsJunkPath(e.file)) continue
        const rel = posixPath(e.file)
        if (e.status === 'D') {
          deletedFiles.add(rel)
          continue
        }
        if (!byFile.has(rel)) byFile.set(rel, { file: rel, status: String(e.status || 'M') })
      }
    }
  }
  return { entries: [...byFile.values()].sort((a, b) => a.file.localeCompare(b.file)), deletedFiles }
}

/**
 * 加载 `.agents/skills/.pf-manifest.json` 托管文件校验和表；
 * 仅用于目标仓跳过与 manifest 校验一致且未漂移的 `.agents/skills/**` 重复扫描，绝不跳过本仓真源 `kit/skills/**`。
 */
export function loadManagedSkillManifestHashes(workTreeRoot) {
  const manifestPath = join(workTreeRoot, PF_MANIFEST_REL)
  if (!existsSync(manifestPath)) return null
  const manifest = readJsonSafe(manifestPath)
  if (!manifest || typeof manifest !== 'object' || !manifest.files || typeof manifest.files !== 'object') return null
  const map = new Map()
  for (const [rawKey, meta] of Object.entries(manifest.files)) {
    const norm = posixPath(rawKey).replace(/^\.agents\/skills\//, '').replace(/^\/+/, '')
    const sha = typeof meta === 'string' ? meta : meta?.sha256
    if (norm && typeof sha === 'string' && sha) map.set(norm, sha)
  }
  return map.size > 0 ? map : null
}

/** 判定路径是否属于目标仓中与 `.pf-manifest.json` 哈希一致且未被篡改的托管 `.agents/skills/**` 文件。 */
export function isUnmodifiedManagedSkillFile(workTreeRoot, rel, manifestHashes) {
  if (!manifestHashes || manifestHashes.size === 0) return false
  const norm = posixPath(rel).replace(/^\.\//, '')
  if (!norm.startsWith('.agents/skills/') || norm === PF_MANIFEST_REL) return false
  const relKey = norm.slice('.agents/skills/'.length)
  const expectedSha = manifestHashes.get(relKey)
  if (!expectedSha) return false
  const abs = join(workTreeRoot, norm)
  if (!existsSync(abs)) return false
  try {
    const buf = readFileSync(abs)
    const rawHash = sha256Text(buf.toString('utf8'))
    if (rawHash === expectedSha) return true
    if (!buf.subarray(0, 4096).includes(0)) {
      const textNormHash = sha256Text(buf.toString('utf8').replace(/\r\n/g, '\n'))
      if (textNormHash === expectedSha) return true
    }
    return false
  } catch {
    return false
  }
}

export function collectSiblingReuseHints(workRoot, targetFiles) {
  const hints = []
  const seenDirs = new Set()
  const targetSet = new Set(targetFiles)
  for (const rel of targetFiles) {
    const dirRel = posixPath(dirname(rel))
    const key = dirRel === '.' ? '' : dirRel
    if (seenDirs.has(key)) continue
    seenDirs.add(key)
    const absDir = key ? join(workRoot, key) : workRoot
    if (!existsSync(absDir)) continue
    let entries = []
    try { entries = readdirSync(absDir, { withFileTypes: true }) } catch { continue }
    const siblings = []
    for (const ent of entries) {
      if (!ent.isFile() || !CODE_EXT_RE.test(ent.name)) continue
      const sibRel = key ? `${key}/${ent.name}` : ent.name
      if (targetSet.has(sibRel) || TEST_FILE_RE.test(sibRel) || FIXTURE_FILE_RE.test(sibRel)) continue
      const txt = readTextSafe(join(absDir, ent.name), 256 * 1024)
      if (!txt) continue
      const ext = ent.name.split('.').pop()?.toLowerCase() ?? ''
      const sym = extractSymbols(txt, ext)
      if (sym.supported && sym.symbols.length > 0) {
        siblings.push({ file: sibRel, symbols: sym.symbols.slice(0, 8) })
      }
      if (siblings.length >= 6) break
    }
    if (siblings.length > 0) hints.push({ dir: key || '.', siblings })
  }
  return hints
}

/** 合并 `adapter.json`（含 `scopes[].nativeCheckers`）声明的原生校验器并排在嗅探校验器之前优先委托。 */
export function mergeAdapterNativeCheckers(workRoot, nativeInfo, changedFiles = []) {
  const adapter = resolveRepoAdapter(workRoot, { changedFiles })
  const declaredCmds = Array.isArray(adapter?.nativeCheckers) ? adapter.nativeCheckers : []
  const baseConfigured = Array.isArray(nativeInfo?.configured) ? nativeInfo.configured : []
  if (declaredCmds.length === 0) return nativeInfo
  const seenCmds = new Set()
  const adapterEntries = []
  for (let i = 0; i < declaredCmds.length; i += 1) {
    const cmd = String(declaredCmds[i] ?? '').trim()
    if (!cmd || seenCmds.has(cmd)) continue
    seenCmds.add(cmd)
    adapterEntries.push({
      id: `adapter-native-${i + 1}`,
      tool: cmd.split(/\s+/)[0],
      command: cmd,
      declared: true,
      source: 'adapter.json',
    })
  }
  const mergedConfigured = [
    ...adapterEntries,
    ...baseConfigured.filter((c) => !c?.command || !seenCmds.has(String(c.command).trim())),
  ]
  return {
    ...(nativeInfo ?? {}),
    hasNativeConfig: true,
    adapterDelegated: true,
    configured: mergedConfigured,
  }
}

export async function runOptionalNativeChecks(workRoot, nativeInfo) {
  const results = []
  if (!nativeInfo?.hasNativeConfig) {
    return { executed: false, delegatedToNative: false, skipped: 'no-native-config', results }
  }
  for (const item of nativeInfo.configured) {
    if (!item.declared || !item.command) {
      results.push({ id: item.id, tool: item.tool, status: 'skipped', reason: 'not-declared-in-scripts' })
      continue
    }
    const useShell = item.source === 'adapter.json' || /[|&;<>'"`$()]/.test(item.command)
    let res
    if (useShell) {
      res = await execShellCommand(item.command, workRoot, { timeout: 30000 })
    } else {
      const parts = item.command.split(/\s+/).filter(Boolean)
      const cmd = parts[0]
      const args = parts.slice(1)
      if (!resolveExecutable(cmd, { cwd: workRoot })) {
        results.push({ id: item.id, tool: item.tool, command: item.command, status: 'skipped', reason: 'binary-unavailable' })
        continue
      }
      res = await execSafe(cmd, args, { cwd: workRoot, timeoutMs: 30000 })
    }
    if (res.ok) {
      results.push({ id: item.id, tool: item.tool, command: item.command, source: item.source ?? 'sniffed', status: 'passed' })
    } else if (!useShell && /ENOENT|not recognized|not found/i.test(String(res.stderr ?? '') + String(res.error ?? ''))) {
      results.push({ id: item.id, tool: item.tool, command: item.command, source: item.source ?? 'sniffed', status: 'skipped', reason: 'binary-unavailable' })
    } else {
      results.push({
        id: item.id,
        tool: item.tool,
        command: item.command,
        source: item.source ?? 'sniffed',
        status: 'failed',
        exitCode: res.status ?? res.code ?? 1,
        output: String(res.stderr || res.stdout || '').trim().slice(0, 300),
      })
    }
  }
  const executed = results.some((r) => r.status === 'passed' || r.status === 'failed')
  return { executed, delegatedToNative: executed, results }
}

export function formatEditGateText(res) {
  if (res.error) return `Error: ${res.error}`
  const lines = [
    `=== DEV-EDIT GATE (${String(res.mode ?? 'standalone').toUpperCase()}) ===`,
    `Status   : ${res.skipped ? 'SKIPPED (RECORDED)' : (res.ok ? 'PASS' : 'BLOCKED')}`,
    `Checked  : ${res.checkedFiles?.length ?? 0} file(s) | Blockers=${res.blockers?.length ?? 0} | Warnings=${res.warnings?.length ?? 0}`,
  ]
  if (res.blockers?.length > 0) {
    lines.push('', '--- Blockers ---')
    for (const b of res.blockers) {
      const loc = b.file ? `${b.file}${b.line ? `:${b.line}` : ''}` : 'repo'
      const codeTag = b.code ? ` (${b.code})` : ''
      const trig = b.trigger ? ` [hit: ${b.trigger}]` : ''
      lines.push(`  - [${b.ruleId}${codeTag}] ${loc}${trig}: ${b.message}`)
      if (b.fixHint) lines.push(`      Fix: ${b.fixHint}`)
      if (b.fixCmd) lines.push(`      Cmd: ${b.fixCmd}`)
    }
  }
  if (res.warnings?.length > 0) lines.push('', '--- Warnings ---', ...res.warnings.map((w) => `  - [${w.ruleId}] ${w.file || 'repo'}: ${w.message}`))
  if (res.reuseHints?.length > 0) lines.push('', '--- Adjacent Reuse Hints ---', ...res.reuseHints.map((h) => `  - ${h.dir}: ${h.siblings.map((s) => `${s.file} (${s.symbols.slice(0, 4).join(', ')})`).join(' | ')}`))
  if (res.entropySummary?.factsLines?.length > 0) lines.push('', '--- Structural Entropy Hints ---', ...res.entropySummary.factsLines.slice(0, 3).map((fl) => `  - ${fl}`))
  lines.push(...formatPreEditEnrichmentLines(res))
  return lines.join('\n')
}
