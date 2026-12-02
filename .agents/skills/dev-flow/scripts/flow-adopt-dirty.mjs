/**
 * flow-adopt-dirty.mjs —— `flow start --adopt-dirty` 脏主仓原子自救引擎。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块与同套件 `kit/skills/lib/`，守自包含红线）：
 *   1) 调用 `snapshot-zip.mjs` 在仓外生成完整 `.zip` 快照及逐文件 SHA-256 清单；
 *   2) 将主仓全部脏改动与未跟踪文件迁入新隔离工作树/沙箱；
 *   3) 逐文件比对目标工作树 SHA-256，任一文件不匹配立即返回 `BLOCKED_ADOPT_DIRTY_HASH_MISMATCH` 且绝不复位主仓；
 *   4) 仅在 100% 校验无损后复位主仓已跟踪改动并仅清理经核验的未跟踪文件。
 */

import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { EXIT } from '../../lib/exit-codes.mjs'
import { gitRun, gitStatusPorcelainZ, normRel } from '../../lib/git.mjs'
import { createDirtyFilesSnapshot } from '../../lib/snapshot-zip.mjs'

function sha256BufferFile(absPath) {
  return createHash('sha256').update(readFileSync(absPath)).digest('hex')
}

function filterAdoptableEntries(entries = []) {
  return (Array.isArray(entries) ? entries : [])
    .map((e) => ({
      xy: String(e?.xy ?? '').trim(),
      status: String(e?.status ?? e?.xy ?? '').trim(),
      file: normRel(e?.file ?? ''),
      oldFile: e?.oldFile ? normRel(e.oldFile) : '',
    }))
    .filter((e) => {
      if (!e.file) return false
      if (e.file === '.worktrees' || e.file.startsWith('.worktrees/')) return false
      if (e.file === '.git' || e.file.startsWith('.git/')) return false
      return true
    })
}

/** 逐文件核验目标工作树中的迁入文件与快照清单 SHA-256 完全一致。 */
export function verifyAdoptedFilesIntegrity(manifest = [], targetRoot) {
  const mismatches = []
  let verifiedCount = 0
  for (const item of Array.isArray(manifest) ? manifest : []) {
    const destAbs = join(targetRoot, item.path)
    if (item.deleted) {
      if (existsSync(destAbs)) {
        mismatches.push({ path: item.path, expected: 'deleted', actual: 'still-exists' })
      } else {
        verifiedCount += 1
      }
      continue
    }
    if (!existsSync(destAbs)) {
      mismatches.push({ path: item.path, expected: item.sha256, actual: 'missing' })
      continue
    }
    const actualSha = sha256BufferFile(destAbs)
    if (actualSha !== item.sha256) {
      mismatches.push({ path: item.path, expected: item.sha256, actual: actualSha })
      continue
    }
    verifiedCount += 1
  }
  return { ok: mismatches.length === 0, verifiedCount, mismatches }
}

/**
 * 将主仓未提交脏改动与未跟踪文件原子迁入目标隔离工作树/沙箱，校验 100% SHA-256 无损后再复位主仓。
 */
export async function adoptDirtyChangesIntoWorktree({
  mainRoot,
  targetRoot,
  gitDir = null,
  entries = null,
  label = 'adopt-dirty',
  env = process.env,
  onBeforeVerify = null,
} = {}) {
  const mainAbs = resolve(String(mainRoot || process.cwd()))
  const targetAbs = resolve(String(targetRoot || ''))
  if (!targetAbs || !existsSync(targetAbs)) {
    throw new Error(`目标工作树目录不存在，无法执行 --adopt-dirty：${targetAbs}`)
  }

  let rawEntries = entries
  if (!Array.isArray(rawEntries)) {
    const st = await gitStatusPorcelainZ(mainAbs)
    if (!st.ok) throw new Error(`读取主仓脏状态失败：${st.stderr}`)
    rawEntries = st.entries ?? []
  }
  const adoptable = filterAdoptableEntries(rawEntries)
  if (adoptable.length === 0) {
    return {
      ok: false,
      blocked: true,
      code: 'BLOCKED_ADOPT_DIRTY_NO_CHANGES',
      exitCode: EXIT.FACT,
      mainReset: false,
      reason: 'BLOCKED_ADOPT_DIRTY_NO_CHANGES: 主仓当前没有可迁入的脏改动或未跟踪文件，无需使用 --adopt-dirty。',
    }
  }

  const snapshot = createDirtyFilesSnapshot({
    repoRoot: mainAbs,
    gitDir,
    entries: adoptable,
    label,
    env,
  })

  const migratedFiles = []
  const deletedFiles = []
  for (const item of snapshot.manifest) {
    const srcAbs = join(mainAbs, item.path)
    const destAbs = join(targetAbs, item.path)
    if (item.oldFile && item.oldFile !== item.path) {
      const oldDest = join(targetAbs, item.oldFile)
      if (existsSync(oldDest)) rmSync(oldDest, { force: true })
    }
    if (item.deleted) {
      if (existsSync(destAbs)) rmSync(destAbs, { force: true })
      deletedFiles.push(item.path)
      continue
    }
    mkdirSync(dirname(destAbs), { recursive: true })
    copyFileSync(srcAbs, destAbs)
    if (typeof item.mode === 'number' && item.mode > 0) {
      try { chmodSync(destAbs, item.mode) } catch { /* windows NTFS */ }
    }
    migratedFiles.push(item.path)
  }

  if (typeof onBeforeVerify === 'function') {
    await onBeforeVerify({ mainRoot: mainAbs, targetRoot: targetAbs, snapshot })
  }

  const verifyRes = verifyAdoptedFilesIntegrity(snapshot.manifest, targetAbs)
  if (!verifyRes.ok) {
    return {
      ok: false,
      blocked: true,
      code: 'BLOCKED_ADOPT_DIRTY_HASH_MISMATCH',
      exitCode: EXIT.FACT,
      snapshotPath: snapshot.zipPath,
      mismatches: verifyRes.mismatches,
      mainReset: false,
      reason: `BLOCKED_ADOPT_DIRTY_HASH_MISMATCH: 迁入目标工作树后 SHA-256 核验失败（${verifyRes.mismatches.map((m) => m.path).join(', ')}），主仓保持原样未做任何复位；仓外快照保留于 ${snapshot.zipPath}。`,
    }
  }

  // 仅在 100% 字节级 SHA-256 核验通过后才清理主仓（已跟踪复位 + 仅删本次核验通过的未跟踪文件）
  const resetRes = await gitRun(mainAbs, ['reset', '--hard', 'HEAD'])
  if (!resetRes.ok) {
    throw new Error(`迁入已核验成功，但复位主仓已跟踪改动失败（快照保留于 ${snapshot.zipPath}）：${resetRes.stderr}`)
  }
  for (const item of snapshot.manifest) {
    if (!item.untracked || item.deleted) continue
    const mainUntracked = join(mainAbs, item.path)
    if (existsSync(mainUntracked)) rmSync(mainUntracked, { force: true })
  }

  return {
    ok: true,
    blocked: false,
    snapshotPath: snapshot.zipPath,
    migratedFiles,
    deletedFiles,
    verifiedCount: verifyRes.verifiedCount,
    mainReset: true,
  }
}
