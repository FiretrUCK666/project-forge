#!/usr/bin/env node
/**
 * edit-gate.mjs —— 第 6 技能 `dev-edit` 全量改码入口边界核对与词法静态门禁引擎。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块与 `kit/skills/lib/`），覆盖：
 *   - `pre-edit`：禁改区（do-not-edit）拦截、高风险与 730-800 行紧文件预警、相邻复用符号提示；
 *   - `verify` / `standalone`：词法剥离注释与字面量后阻断压制注释、履历墓碑、注释死代码、
 *     arch-rules 越界导入、单测反作弊与 >800 行文件膨胀，并按需联动目标仓原生校验配置。
 */

import { existsSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

import { flushAndExit, parseStandardCli } from '../../lib/cli.mjs'
import { defineCommandSpec, renderCommandHelp, toParseStandardCliSchema } from '../../lib/command-spec.mjs'
import { buildPreEditEnrichment } from '../../lib/concurrency-radar.mjs'
import { summarizeTargetEntropy } from '../../lib/entropy-signals.mjs'
import {
  gitRunBuffer, isDefaultBranch, isMainModule, posixPath, readTextSafe, resolveDefaultBranch, resolveRepoRoots,
} from '../../lib/git.mjs'
import { readHeadFast, resolveGitDirFast } from '../../lib/git-fast.mjs'
import { readBlobBatch } from '../../lib/git-fast-objects.mjs'
import { listTaskLedgers, readTaskLedger, sanitizeTaskId, updateTaskLedger } from '../../lib/ledger.mjs'
import { loadForgeHooksConfig } from '../../lib/overlay.mjs'
import { parseDevProfile } from '../../lib/profile.mjs'
import { resolveAdapterMaxFileLinesPolicy, resolveRepoAdapter } from '../../lib/repo-adapter.mjs'
import { formatSkillCliCommand } from '../../lib/runtime-cmd.mjs'
import { detectMultiLangImportCycles, evaluateImportSccGate, sccCycleKey } from '../../lib/import-graph.mjs'
import {
  classifyTestFileTier, detectOptionalNativeCheckers, detectTestTierMetadata,
} from '../../lib/profile-sniffer.mjs'
import { appendGovernSignal, inferSignalModule } from '../../lib/signals.mjs'
import { measureFileMetricsStreaming } from '../../lib/static-analyzer.mjs'
import {
  ASSERTION_RE, CODE_EXT_RE, FIXTURE_FILE_RE, NEAR_LIMIT_LINES, TEST_CASE_RE, TEST_FILE_RE,
  checkProcessArtifactFilename, countEffectiveSourceLines, countTextLines, evaluateArchRules, evaluateFileHygiene,
  hasBehavioralAssertion, isLegalArchiveMove, isMetaTestHarness, isReleaseNotesDocPath, isTestOrFixtureFile,
  matchGlob, scanTestAntiCheat, splitDiffByFile, summarizeHunkChanges,
} from '../../lib/static-gates.mjs'
import {
  buildSplitReuseGuidance, checkMechanicalSplitName, classifyOversizedFile, detectLineSquashCheat,
  detectNewCircularImports, resolveOversizedExemption, scanBrokenCommentPaths,
} from '../../lib/static-gates-comment-hygiene.mjs'
import { EXIT } from '../../lib/exit-codes.mjs'
import { FEATURE_MAP_REL } from '../../lib/feature-map.mjs'
import { collectGateReceiptKey, writeGateReceipt } from '../../lib/gate-receipt.mjs'
import {
  AGENTS_MAX_BYTES, AGENTS_WARN_BYTES, evaluateAgentsOversizedGrowth, measureAgentsManagedBreakdown,
} from '../../lib/tool-owned.mjs'
import { reconcileWorktreeDeps } from '../../lib/worktree-dep-pool.mjs'
import {
  collectChangedEntries, collectSiblingReuseHints, formatEditGateText, isUnmodifiedManagedSkillFile,
  loadManagedSkillManifestHashes, mergeAdapterNativeCheckers, normalizeRelFile, resolveCompareBaseSha, runOptionalNativeChecks,
} from './edit-gate-scope.mjs'

export { EXIT }
const VALID_MODES = new Set(['verify', 'pre-edit', 'standalone'])
const BROWNFIELD_GROWTH_LIMIT = 80

export const EDIT_GATE_COMMAND_SPEC = defineCommandSpec({
  toolKey: 'edit-gate',
  scriptRel: 'kit/skills/dev-edit/scripts/edit-gate.mjs',
  allowPositionalWithoutSubcommand: true,
  positionalDir: 'auto',
  booleanFlags: ['changed', 'with-native', 'skip-edit-gate', 'final', 'emit-signals', 'pre-edit'],
  valueFlags: ['mode', 'files', 'task', 'reason', 'base'],
  usageHint: 'edit-gate.mjs [--mode verify|pre-edit|standalone] [--pre-edit] [--files a,b] [--changed] [--base <ref>] [--with-native] [--json]',
  helpLines: [
    '用法：node edit-gate.mjs [--mode verify|pre-edit|standalone] [--pre-edit] [--files a,b] [--changed] [--base <ref>] [--with-native] [--dir <path>] [--task <id>] [--final] [--skip-edit-gate --reason <why>] [--json]',
    '',
    'Options:',
    '  --mode <mode>       verify | pre-edit | standalone (default: standalone)',
    '  --pre-edit          Alias for --mode pre-edit (outputs contextBrief & concurrencyRadar)',
    '  --files <a,b>       Comma-separated target files to check',
    '  --changed           Collect uncommitted and branch-changed files from git',
    '  --base <ref>        Explicit base git ref/SHA for --changed diff (supports detached HEAD)',
    '  --with-native       Optionally run declared native lint/typecheck commands if configured',
    '  --dir <path>        Repository root directory (default: cwd)',
    '  --task <id>         Optional task ID for audit signal / ledger attribution',
    '  --skip-edit-gate    Explicitly skip gate (requires --reason; blocked with --final)',
    '  --final             Final pre-merge verification (forbids --skip-edit-gate)',
    '  --reason <text>     Reason recorded when --skip-edit-gate is passed',
    '  --emit-signals      Append violation signals to <gitCommonDir>/project-forge-govern/signals.jsonl',
    '  --json              Emit machine-readable JSON output',
  ],
})

function printHelp() {
  process.stdout.write(renderCommandHelp(EDIT_GATE_COMMAND_SPEC))
}

/** 执行 `dev-edit` 改码门禁（可被 CLI 或 `flow-lifecycle-hooks.mjs` 直接调用）。 */
export async function runEditGate(opts = {}) {
  const mode = String(opts.mode ?? 'standalone').trim().toLowerCase()
  if (!VALID_MODES.has(mode)) {
    return { ok: false, exitCode: EXIT.USAGE, error: `Invalid --mode "${mode}". Expected: verify | pre-edit | standalone` }
  }

  const targetDir = resolve(String(opts.dir ?? opts.targetDir ?? process.cwd()))
  if (!existsSync(targetDir)) {
    return { ok: false, exitCode: EXIT.USAGE, error: `Directory does not exist: ${targetDir}` }
  }

  const roots = await resolveRepoRoots(targetDir)
  const { isGit, mainRoot, workTreeRoot, gitDir } = roots
  const taskId = opts.task ? sanitizeTaskId(opts.task) : null

  if (opts.skipEditGate) {
    if (opts.final) {
      return { ok: false, mode, exitCode: EXIT.FACT, code: 'BLOCKED_SKIP_EDIT_GATE_FORBIDDEN_ON_FINAL', error: '最终合并前 verify 禁止使用 --skip-edit-gate 绕过词法静态门禁。' }
    }
    const reason = String(opts.reason ?? '').trim()
    if (!reason) {
      return { ok: false, mode, exitCode: EXIT.USAGE, error: '--skip-edit-gate requires non-empty --reason "<text>" for auditability.' }
    }
    await appendGovernSignal({
      mainRoot, gitDir, isGit, category: 'hygiene', module: 'edit-gate', pattern: 'edit-gate.skipped',
      ruleId: 'edit.skip-gate', defectClass: 'suppression-bypass', severity: 'medium', source: 'edit-gate',
      message: `edit-gate skipped (mode=${mode}): ${reason}`, taskId, meta: { mode, reason },
    })
    if (taskId && readTaskLedger(mainRoot, taskId)) {
      await updateTaskLedger(mainRoot, taskId, (cur) => ({ ...cur, editGateSkipped: { at: new Date().toISOString(), mode, reason } }))
    }
    return {
      ok: true, mode, skipped: true, recorded: true, reason, taskId, exitCode: EXIT.OK, checkedFiles: [], blockers: [],
      warnings: [{ ruleId: 'edit.skip-gate', message: `已显式记账跳过 edit-gate：${reason}` }],
    }
  }

  const devProfile = parseDevProfile(workTreeRoot)
  if (mode !== 'pre-edit' && roots.isWorktree && mainRoot !== workTreeRoot) {
    try { reconcileWorktreeDeps(mainRoot, workTreeRoot) } catch { /* non-fatal drift hook */ }
  }
  const defaultBranch = isGit ? await resolveDefaultBranch(workTreeRoot) : null
  const doNotEditGlobs = devProfile['do-not-edit'] ?? []
  const highRiskGlobs = devProfile['high-risk'] ?? []
  const archRules = devProfile['arch-rules'] ?? []

  const allLedgers = isGit || taskId ? listTaskLedgers(mainRoot, { includeTerminal: true }) : []
  let taskLedger = taskId ? (readTaskLedger(mainRoot, taskId) ?? allLedgers.find((l) => l.taskId === taskId) ?? null) : null
  if (!taskLedger && isGit) {
    const wtRel = roots.isWorktree ? posixPath(relative(mainRoot, workTreeRoot)) : null
    const br = readHeadFast(resolveGitDirFast(workTreeRoot), gitDir)?.branch ?? null
    if (wtRel || (br && !(await isDefaultBranch(workTreeRoot, br)))) {
      taskLedger = allLedgers.find((l) => (wtRel && (l.worktreePath === wtRel || l.reviewWorktreePath === wtRel)) || (br && l.branch === br)) ?? null
    }
  }

  const ratchetInfo = await resolveCompareBaseSha(workTreeRoot, isGit, defaultBranch, taskLedger, opts.base)
  const toSyntheticEntries = (rawList) => rawList
    .map((f) => normalizeRelFile(workTreeRoot, f))
    .filter(Boolean)
    .map((file) => ({ file, status: isReleaseNotesDocPath(file) && !existsSync(join(workTreeRoot, file)) ? 'A' : 'M' }))

  let entries = []
  let deletedFiles = new Set()
  if (Array.isArray(opts.files) && opts.files.length > 0) {
    entries = toSyntheticEntries(opts.files)
  } else if (typeof opts.files === 'string' && opts.files.trim()) {
    entries = toSyntheticEntries(opts.files.split(','))
  } else {
    const collected = await collectChangedEntries(workTreeRoot, isGit, defaultBranch, { taskLedger, explicitBase: opts.base, baseInfo: ratchetInfo })
    entries = collected.entries
    deletedFiles = collected.deletedFiles
  }

  const dedupEntries = []
  const seenFiles = new Set()
  for (const e of entries) {
    if (!e.file || seenFiles.has(e.file)) continue
    seenFiles.add(e.file)
    dedupEntries.push(e)
  }

  const blockers = []
  const warnings = []
  const nearLimitFiles = []
  const highRiskHits = []
  const skippedManagedFiles = []
  const checkedFiles = dedupEntries.map((e) => e.file)
  if (ratchetInfo.baseFallbackReason) {
    warnings.push({ ruleId: 'edit.base-fallback', severity: 'medium', file: '', message: ratchetInfo.baseFallbackReason })
  }

  const ownArchived = new Set()
  const addLedgerArchived = (ldg) => {
    for (const p of [
      ldg?.archivedTodoFile, ldg?.archivedSpecFile, ldg?.archivedPrdFile,
      ...(Array.isArray(ldg?.archivedDocs) ? ldg.archivedDocs : []),
      ...[ldg?.todoFile, ldg?.specFile, ldg?.prdFile].filter((x) => typeof x === 'string' && posixPath(x).startsWith('docs/archive/')),
    ]) { if (p) ownArchived.add(posixPath(p)) }
  }
  addLedgerArchived(taskLedger)
  if (taskLedger) {
    const taskIssues = new Set((taskLedger.linkedIssues ?? []).map((x) => String(x?.number ?? x)).filter(Boolean))
    const taskPrds = new Set([taskLedger.prdFile, taskLedger.archivedPrdFile].filter(Boolean).map((x) => posixPath(x)))
    for (const sib of allLedgers) {
      const sibIssues = (sib.linkedIssues ?? []).map((x) => String(x?.number ?? x)).filter(Boolean)
      const sharesIssue = sibIssues.some((n) => taskIssues.has(n))
      const sharesPrd = [sib.prdFile, sib.archivedPrdFile].filter(Boolean).some((x) => taskPrds.has(posixPath(x)))
      if (sharesIssue || sharesPrd) addLedgerArchived(sib)
    }
  }

  const gitAttributesText = readTextSafe(join(workTreeRoot, '.gitattributes'), 64 * 1024) ?? ''
  const agentsText = readTextSafe(join(workTreeRoot, 'AGENTS.md'), 64 * 1024) ?? ''
  const forgeHooksConfig = loadForgeHooksConfig(mainRoot, workTreeRoot)?.config ?? null
  const managedManifestHashes = loadManagedSkillManifestHashes(workTreeRoot)
  const gitBaseRef = ratchetInfo.baseRef || 'HEAD'
  const baseBlobMap = (isGit && dedupEntries.length > 0)
    ? await readBlobBatch(workTreeRoot, gitBaseRef, dedupEntries.map((e) => e.file))
    : new Map()

  for (const entry of dedupEntries) {
    const rel = entry.file
    if (!isLegalArchiveMove(entry, deletedFiles, ownArchived) && doNotEditGlobs.some((pat) => matchGlob(rel, pat))) {
      blockers.push({
        ruleId: 'edit.do-not-edit', code: 'BLOCKED_DO_NOT_EDIT', trigger: rel, defectClass: 'stale-contract', severity: 'high', file: rel, line: 1,
        message: `目标文件命中 AGENTS.md do-not-edit 禁改路径：${rel}`,
        fixHint: '停止修改受保护归档/生成目录；若属合法任务归档请走 flow.mjs finalize。',
        fixCmd: formatSkillCliCommand(mainRoot, 'flow', 'finalize', { quoteScript: false }),
      })
    }
    if (mode === 'pre-edit' || existsSync(join(workTreeRoot, rel))) {
      const procNameHit = checkProcessArtifactFilename(rel)
      if (procNameHit) blockers.push(procNameHit)
    }
    const isMarkedNew = entry.status === '??' || /^A/i.test(String(entry.status ?? ''))
    const isNewlyAdded = isMarkedNew || (!isGit ? !existsSync(join(workTreeRoot, rel)) : (baseBlobMap.get(rel) ?? null) === null)
    if (isNewlyAdded) {
      const mechHit = checkMechanicalSplitName(rel)
      if (mechHit) warnings.push(mechHit)
    }
    if (highRiskGlobs.some((pat) => matchGlob(rel, pat))) {
      highRiskHits.push(rel)
      warnings.push({ ruleId: 'edit.high-risk-path', severity: 'medium', file: rel, message: `目标文件落入 high-risk 高风险路径（合并前须独立审查与故障注入）：${rel}` })
    }
  }

  const nativeCheckers = mergeAdapterNativeCheckers(workTreeRoot, detectOptionalNativeCheckers(workTreeRoot), checkedFiles)
  const findSiblingsFor = (hints, rel) => {
    const d = posixPath(dirname(rel))
    return hints.find((h) => h.dir === (d === '.' ? '.' : d))?.siblings ?? []
  }

  const maxLinesPolicy = resolveAdapterMaxFileLinesPolicy(workTreeRoot, { changedFiles: checkedFiles, devProfile })
  const lineCapDisabled = maxLinesPolicy.disabled
  const lineCap = maxLinesPolicy.lineCap ?? 800
  const nearCap = Math.min(NEAR_LIMIT_LINES, Math.max(1, lineCap - 70))

  if (mode === 'pre-edit') {
    const reuseHints = collectSiblingReuseHints(workTreeRoot, checkedFiles)
    const splitGuidance = []
    for (const rel of checkedFiles) {
      const abs = join(workTreeRoot, rel)
      if (!existsSync(abs) || !CODE_EXT_RE.test(rel) || FIXTURE_FILE_RE.test(rel) || TEST_FILE_RE.test(rel)) continue
      const measured = measureFileMetricsStreaming(abs)
      if (!measured || measured.isBinary || typeof measured.text !== 'string') continue
      const txt = measured.text
      const lineCount = measured.truncatedAnalysis ? measured.lineCount : countEffectiveSourceLines(txt, rel)
      if (measured.truncatedAnalysis) {
        warnings.push({
          ruleId: 'edit.truncated-analysis', severity: 'low', file: rel, bytes: measured.bytes, lines: lineCount,
          analyzedBytes: measured.analyzedBytes, truncatedAnalysis: true,
          message: `文件超过 512KB（${measured.bytes}B，流式精确统计 ${lineCount} 行），词法分析限定于前 ${measured.analyzedBytes}B：${rel}`,
        })
      }
      const ext = rel.split('.').pop()?.toLowerCase() ?? ''
      if (!lineCapDisabled && lineCount > lineCap) {
        const cls = classifyOversizedFile({ fileRel: rel, fullText: measured.truncatedAnalysis ? '' : txt, ext, fullLineCount: lineCount, warnLines: lineCap, gitAttributesText })
        const exempt = resolveOversizedExemption({ fileRel: rel, agentsText, forgeHooksConfig })
        if (cls?.downgrade) {
          warnings.push({ ruleId: 'edit.oversized-downgraded', severity: 'low', file: rel, lines: lineCount, category: cls.category, message: `超限文件自动降级放行（${cls.category}，${lineCount} 行）：${rel}` })
        } else if (exempt.exempt) {
          warnings.push({ ruleId: 'edit.oversized-exempt', severity: 'low', file: rel, lines: lineCount, source: exempt.source, message: `超限文件命中审查豁免（${exempt.source}，${lineCount} 行）：${rel}` })
        } else {
          const g = buildSplitReuseGuidance({ fileRel: rel, fullText: txt, ext, siblingReuse: findSiblingsFor(reuseHints, rel) })
          splitGuidance.push(g)
          warnings.push({ ruleId: 'edit.existing-oversized', severity: 'medium', file: rel, lines: lineCount, limit: lineCap, ...(measured.truncatedAnalysis ? { truncatedAnalysis: true } : {}), message: `目标文件当前已有 ${lineCount} 行（> ${lineCap} 行上限），请先拆分模块再继续扩展：${rel}`, fixHint: g.fixHint })
        }
      } else if (!lineCapDisabled && lineCount >= nearCap) {
        const g = buildSplitReuseGuidance({ fileRel: rel, fullText: txt, ext, siblingReuse: findSiblingsFor(reuseHints, rel) })
        splitGuidance.push(g)
        nearLimitFiles.push({ file: rel, lines: lineCount, limit: lineCap })
        warnings.push({ ruleId: 'edit.file-near-limit', severity: 'low', file: rel, lines: lineCount, limit: lineCap, message: `目标文件处于紧文件区（${lineCount}/${lineCap} 行），新增逻辑建议抽离独立模块：${rel}`, fixHint: g.fixHint })
      }
    }
    const preExtra = buildPreEditEnrichment({ workTreeRoot, mainRoot, checkedFiles, taskId, taskLedger, isWorktree: roots.isWorktree })
    const entropySummary = summarizeTargetEntropy(workTreeRoot, checkedFiles, { cacheOnly: true, mainRoot, gitDir, isGit })
    const ok = blockers.length === 0
    return {
      ok, mode, exitCode: ok ? EXIT.OK : EXIT.FACT, repoRoot: posixPath(workTreeRoot),
      checkedFiles, blockers, violations: blockers, warnings, nearLimitFiles, highRiskHits, reuseHints, splitGuidance, nativeCheckers,
      entropySummary, ...preExtra,
      summary: { checked: checkedFiles.length, blockers: blockers.length, warnings: warnings.length },
    }
  }

  const tierMeta = detectTestTierMetadata(workTreeRoot, checkedFiles)
  const enableCommentPathCheck = opts.changed === true || !(
    (Array.isArray(opts.files) && opts.files.length > 0) || (typeof opts.files === 'string' && opts.files.trim())
  )
  const codeRelList = []
  const changedFilesMap = new Map()
  const baseTextMap = new Map()
  let diffChunks = null
  const headPathList = enableCommentPathCheck
    ? dedupEntries.filter((e) => CODE_EXT_RE.test(e.file) && !isTestOrFixtureFile(e.file)).map((e) => e.file)
    : []
  const [diffRes, headBlobMap] = await Promise.all([
    (isGit && ratchetInfo.baseRef && dedupEntries.some((e) => CODE_EXT_RE.test(e.file)))
      ? gitRunBuffer(workTreeRoot, ['--no-optional-locks', 'diff', '--unified=3', '--no-ext-diff', '--no-color', ratchetInfo.baseRef])
      : Promise.resolve(null),
    (isGit && headPathList.length > 0)
      ? (gitBaseRef === 'HEAD' ? Promise.resolve(baseBlobMap) : readBlobBatch(workTreeRoot, 'HEAD', headPathList))
      : Promise.resolve(new Map()),
  ])
  if (diffRes?.ok) {
    diffChunks = splitDiffByFile(diffRes.stdout.toString('utf8').replace(/\r\n/g, '\n'))
  }

  for (const entry of dedupEntries) {
    const rel = entry.file
    const abs = join(workTreeRoot, rel)
    if (!existsSync(abs)) continue
    if (isUnmodifiedManagedSkillFile(workTreeRoot, rel, managedManifestHashes)) {
      skippedManagedFiles.push(rel)
      continue
    }
    if (!CODE_EXT_RE.test(rel)) {
      if (/\.(?:md|mdx|rst|txt|sql)$/i.test(rel)) {
        const docMeasured = measureFileMetricsStreaming(abs)
        if (!docMeasured || docMeasured.isBinary) continue
        const docTxt = docMeasured.text ?? ''
        const docLines = docMeasured.truncatedAnalysis ? docMeasured.lineCount : countTextLines(docTxt)
        if (docLines > lineCap) {
          const cls = classifyOversizedFile({ fileRel: rel, fullText: docMeasured.truncatedAnalysis ? '' : docTxt, fullLineCount: docLines, warnLines: lineCap, gitAttributesText })
          if (cls?.downgrade) warnings.push({ ruleId: 'edit.oversized-downgraded', severity: 'low', file: rel, lines: docLines, category: cls.category, message: `非运行逻辑文件超出 ${lineCap} 行（${cls.category}，${docLines} 行），已自动降级放行：${rel}` })
        }
        if (docTxt && rel.toLowerCase() === 'agents.md') {
          const baseAgentsText = isGit ? (baseBlobMap.get(rel) ?? null) : null
          const growth = evaluateAgentsOversizedGrowth(docTxt, baseAgentsText)
          if (growth.oversize) {
            const exempt = resolveOversizedExemption({ fileRel: rel, agentsText: docTxt, forgeHooksConfig })
            const withinExplicitMax = Boolean(exempt.exempt && Number.isFinite(exempt.maxBytes) && growth.cur.bytes <= exempt.maxBytes)
            if (growth.grew && !withinExplicitMax) {
              blockers.push({
                ruleId: 'edit.agents-oversized-growth', code: 'BLOCKED_AGENTS_OVERSIZED_GROWTH', trigger: `${growth.cur.bytes}B > ${AGENTS_MAX_BYTES}B`,
                defectClass: 'file-bloat', severity: 'high', file: rel, line: 1, bytes: growth.cur.bytes, baseBytes: growth.base.bytes,
                message: `根 ${rel} 已超 ${AGENTS_MAX_BYTES}B 参考线（当前 ${growth.cur.bytes}B，custom=${growth.cur.customBytes}B，unmanaged=${growth.cur.unmanagedBytes}B）且净增项目正文，触发只减不增棘轮。`,
                fixHint: '将新增细节外置至 <subdir>/AGENTS.md 或 docs/TDD.md 并在根 AGENTS.md 只留一行索引指针；普通 `oversized-allow`: AGENTS.md 仅豁免存量净增 <= 0（除非显式声明 `max=<bytes>` 且未超）。',
                fixCmd: 'node scripts/compose-agents.mjs . --check',
              })
            } else if (exempt.exempt) {
              warnings.push({
                ruleId: 'edit.oversized-exempt', severity: 'low', file: rel, bytes: growth.cur.bytes, source: exempt.source,
                ...(Number.isFinite(exempt.maxBytes) ? { maxBytes: exempt.maxBytes } : {}),
                message: `超限 ${rel} 命中审查豁免且净增受控（${exempt.source}，${growth.cur.bytes}B）`,
              })
            }
          } else if (growth.cur.bytes > AGENTS_WARN_BYTES) {
            const baseBd = typeof baseAgentsText === 'string' ? measureAgentsManagedBreakdown(baseAgentsText) : null
            const grewInWarnZone = baseBd === null
              ? true
              : (baseBd.managedBytes === 0
                ? growth.cur.unmanagedBytes > baseBd.unmanagedBytes
                : (growth.cur.userFillBytes + growth.cur.unmanagedBytes) > (baseBd.userFillBytes + baseBd.unmanagedBytes))
            if (grewInWarnZone) {
              warnings.push({
                ruleId: 'edit.agents-approaching-cap', severity: 'low', file: rel, bytes: growth.cur.bytes,
                warnBytes: AGENTS_WARN_BYTES, maxBytes: AGENTS_MAX_BYTES,
                message: `根 ${rel} 当前 ${growth.cur.bytes}B 位于 (${AGENTS_WARN_BYTES}B, ${AGENTS_MAX_BYTES}B] 预警区且较基线净增，接近 30KB 截断红线`,
                fixHint: '建议将新增细则外置至 <subdir>/AGENTS.md 或 docs/TDD.md，避免继续净增触发 30KB 阻断。',
              })
            }
          }
        }
      }
      continue
    }

    const measured = measureFileMetricsStreaming(abs)
    if (!measured || measured.isBinary || typeof measured.text !== 'string') continue
    const txt = measured.text
    codeRelList.push(rel)
    changedFilesMap.set(rel, txt)

    const isNewEntry = entry.status === '??' || /^A/i.test(String(entry.status ?? ''))
    const ext = rel.split('.').pop()?.toLowerCase() ?? ''
    const fileChunk = (!isNewEntry && diffChunks && diffChunks.has(rel)) ? diffChunks.get(rel) : null
    const parsedChunk = fileChunk !== null ? summarizeHunkChanges(fileChunk) : null
    const lines = parsedChunk !== null ? parsedChunk.added : txt.replace(/\r\n/g, '\n').split('\n')
    const hunks = parsedChunk !== null ? parsedChunk.hunks : null
    const fullLineCount = measured.truncatedAnalysis ? measured.lineCount : countEffectiveSourceLines(txt, rel)
    if (measured.truncatedAnalysis) {
      warnings.push({
        ruleId: 'edit.truncated-analysis', severity: 'low', file: rel, bytes: measured.bytes, lines: fullLineCount,
        analyzedBytes: measured.analyzedBytes, truncatedAnalysis: true,
        message: `变更源码超过 512KB（${measured.bytes}B，流式精确统计 ${fullLineCount} 行），静态词法检查限定于前 ${measured.analyzedBytes}B：${rel}`,
      })
    }
    const hyg = evaluateFileHygiene({
      fileRel: rel, lines, hunks, fullText: txt, fullLineCount, warnLines: lineCap, nearLimitLines: nearCap,
      gitAttributesText, agentsText, forgeHooksConfig, truncatedAnalysis: measured.truncatedAnalysis,
    })
    for (const s of hyg.excuseSuppressions) {
      const isIssueMissing = s.kind === 'missing-issue-link'
      blockers.push({
        ruleId: isIssueMissing ? 'edit.hack-without-issue' : 'edit.suppression-bypass',
        code: isIssueMissing ? 'BLOCKED_HACK_WITHOUT_ISSUE' : 'BLOCKED_SUPPRESSION_BYPASS',
        trigger: s.excerpt,
        defectClass: 'suppression-bypass', severity: 'high', file: rel, line: s.line, excerpt: s.excerpt,
        message: isIssueMissing ? `检测到未关联追踪单号（#<issue>）的 HACK/WORKAROUND/TEMP 注释：${rel}:${s.line}` : `检测到无正当锚点的压制/借口注释：${rel}:${s.line}`,
        fixHint: isIssueMissing
          ? '临时 HACK/WORKAROUND/TEMP 必须关联追踪单号（示例：`// HACK(#123): <原因>`），或直接根治。'
          : '直接修复根因错误；如确属必要，在注释中写明正当锚点（示例：`// pf-allow: <原因>` 或 `// justification: <原因>`）。',
        ...(isIssueMissing ? { fixCmd: formatSkillCliCommand(mainRoot, 'flow', 'issue create --title "<临时绕过跟踪>"', { quoteScript: false }) } : {}),
      })
    }
    if (enableCommentPathCheck && !isTestOrFixtureFile(rel)) {
      for (const bp of scanBrokenCommentPaths({ repoRoot: workTreeRoot, fileRel: rel, text: txt, headText: headBlobMap.get(rel) ?? null })) {
        blockers.push({
          ruleId: 'edit.broken-comment-path', code: 'BLOCKED_BROKEN_COMMENT_PATH', trigger: bp.path,
          defectClass: 'stale-contract', severity: 'high', file: rel, line: bp.line, excerpt: bp.raw,
          message: `注释引用了不存在的仓库路径 \`${bp.path}\`：${rel}:${bp.line}`,
          fixHint: '同步更新或删除失效的反引号路径引用，保持注释与真实文件树一致。',
        })
      }
    }
    for (const t of hyg.tombstoneComments) {
      blockers.push({
        ruleId: 'edit.tombstone-comment', code: 'BLOCKED_TOMBSTONE_COMMENT', trigger: t.excerpt,
        defectClass: 'stale-contract', severity: 'high', file: rel, line: t.line, excerpt: t.excerpt,
        message: `检测到履历墓碑注释：${rel}:${t.line}`,
        fixHint: '仅描述当前不变量与现状，历史改动交由 Git 提交记录保存。',
      })
    }
    for (const db of hyg.deadCodeBlocks) {
      blockers.push({
        ruleId: 'edit.dead-code-block', code: 'BLOCKED_DEAD_CODE_BLOCK', trigger: db.excerpt,
        defectClass: 'dead-code', severity: 'high', file: rel, line: db.line, endLine: db.endLine, excerpt: db.excerpt,
        message: `检测到连续注释死代码块（${db.length} 行）：${rel}:${db.line}-${db.endLine}`,
        fixHint: '直接删除废弃注释代码块，依靠版本历史追溯；若为文档示例请使用 Markdown 围栏（// ``` ... // ```）或 `// Example:` 头。',
      })
    }
    const baseText = (!isNewEntry && isGit && ratchetInfo.baseRef) ? (baseBlobMap.get(rel) ?? null) : null
    if (typeof baseText === 'string') baseTextMap.set(rel, baseText)
    const baseLineCount = baseText !== null ? countEffectiveSourceLines(baseText, rel) : null
    if (baseText !== null && !measured.truncatedAnalysis && baseLineCount > NEAR_LIMIT_LINES) {
      const squashHit = detectLineSquashCheat({ fileRel: rel, ext, baseText, currentText: txt, baseLineCount, currentLineCount: fullLineCount })
      if (squashHit) blockers.push({ code: 'BLOCKED_LINE_SQUASH_CHEAT', trigger: `${baseLineCount}->${fullLineCount}L`, ...squashHit })
    }
    if (hyg.godFile) {
      const exempt = hyg.oversizedExempt ?? resolveOversizedExemption({ fileRel: rel, agentsText, forgeHooksConfig })
      if (exempt.exempt) {
        warnings.push({ ruleId: 'edit.oversized-exempt', severity: 'low', file: rel, lines: fullLineCount, source: exempt.source, message: `超限文件命中审查豁免（${exempt.source}，${fullLineCount} 行）：${rel}` })
      } else {
        const sibs = findSiblingsFor(collectSiblingReuseHints(workTreeRoot, [rel]), rel)
        const guidance = buildSplitReuseGuidance({ fileRel: rel, fullText: txt, ext, siblingReuse: sibs })
        const isUntouchedOnMain = !ratchetInfo.hasBranchBase && baseText !== null && isGit
          && baseText.replace(/\r\n/g, '\n') === txt.replace(/\r\n/g, '\n')
        const oversizedTarget = lineCapDisabled ? warnings : blockers
        if (isUntouchedOnMain && baseLineCount !== null && baseLineCount > lineCap) {
          warnings.push({
            ruleId: 'edit.existing-oversized', severity: 'medium', file: rel, lines: fullLineCount, baseLines: baseLineCount, netGrowth: 0,
            message: `主干未改动存量大文件（${fullLineCount} 行 > ${lineCap} 行上限，净增 0），降级预警放行：${rel}`,
          })
        } else if (baseLineCount !== null && baseLineCount > lineCap) {
          const netGrowth = fullLineCount - baseLineCount
          if (netGrowth > BROWNFIELD_GROWTH_LIMIT) {
            oversizedTarget.push({
              ruleId: 'edit.file-oversized-growth', code: 'BLOCKED_FILE_OVERSIZED_GROWTH', trigger: `${baseLineCount}->${fullLineCount}L (+${netGrowth})`,
              defectClass: 'file-bloat', severity: lineCapDisabled ? 'medium' : 'high', file: rel,
              line: fullLineCount, lines: fullLineCount, baseLines: baseLineCount, netGrowth,
              ...(measured.truncatedAnalysis ? { truncatedAnalysis: true } : {}),
              message: `存量大文件单次净增超限（基线 ${baseLineCount} 行 -> 当前 ${fullLineCount} 行，净增 +${netGrowth} > ${BROWNFIELD_GROWTH_LIMIT} 行棘轮上限）：${rel}`,
              fixHint: guidance.fixHint,
            })
          } else {
            warnings.push({
              ruleId: 'edit.existing-oversized', severity: 'medium', file: rel, lines: fullLineCount, baseLines: baseLineCount, netGrowth,
              message: `存量大文件局部修改放行（基线 ${baseLineCount} 行 -> 当前 ${fullLineCount} 行，净增 ${netGrowth >= 0 ? `+${netGrowth}` : netGrowth} <= ${BROWNFIELD_GROWTH_LIMIT} 行棘轮上限）：${rel}`,
            })
          }
        } else {
          oversizedTarget.push({
            ruleId: 'edit.file-oversized', code: 'BLOCKED_FILE_OVERSIZED', trigger: `${fullLineCount}/${lineCap}L`,
            defectClass: 'file-bloat', severity: lineCapDisabled ? 'medium' : 'high', file: rel, line: fullLineCount, lines: fullLineCount,
            ...(measured.truncatedAnalysis ? { truncatedAnalysis: true } : {}),
            message: `源文件超出 ${lineCap} 行上限（当前 ${fullLineCount} 行）：${rel}`, fixHint: guidance.fixHint,
          })
        }
      }
    } else if (hyg.declarativeDataFile) {
      warnings.push({
        ruleId: 'edit.declarative-data-file', severity: 'low', file: rel, lines: fullLineCount,
        literalRatio: hyg.declarativeDataFile.literalRatio, controlFlowCount: hyg.declarativeDataFile.controlFlowCount,
        message: `纯声明式数据源码超出 ${lineCap} 行（${fullLineCount} 行，字面量占比 ${Math.round(hyg.declarativeDataFile.literalRatio * 100)}%，控制流 ${hyg.declarativeDataFile.controlFlowCount}），已降级放行（建议按领域拆表或外置 JSON）：${rel}`,
      })
    } else if (hyg.oversizedClass?.downgrade) {
      warnings.push({ ruleId: 'edit.oversized-downgraded', severity: 'low', file: rel, lines: fullLineCount, category: hyg.oversizedClass.category, message: `超限文件自动降级放行（${hyg.oversizedClass.category}，${fullLineCount} 行）：${rel}` })
    } else if (hyg.nearLimitFile) {
      nearLimitFiles.push(hyg.nearLimitFile)
      warnings.push({ ruleId: 'edit.file-near-limit', severity: 'low', file: rel, lines: fullLineCount, message: `紧文件预警（${fullLineCount}/${lineCap} 行），建议提前规划模块拆分：${rel}` })
    }

    const isMetaHarness = isMetaTestHarness(rel, txt)
    const exemptZeroProbe = Boolean(opts.exemptZeroAssertion) || /(?:^|\/)scratch\//i.test(rel)
    if (TEST_FILE_RE.test(rel) && !FIXTURE_FILE_RE.test(rel) && !isMetaHarness) {
      const { tier } = classifyTestFileTier(rel, txt, tierMeta)
      for (const hit of scanTestAntiCheat({
        fileRel: rel, text: txt, assertionRe: ASSERTION_RE, hasAssertion: hasBehavioralAssertion, testCaseRe: TEST_CASE_RE, isNonUnit: tier !== 'unit',
      })) {
        if (exemptZeroProbe && hit.ruleId === 'edit.test-zero-assertion') continue
        blockers.push(hit)
      }
    }
  }

  const adapterForScc = resolveRepoAdapter(workTreeRoot)
  const sccTier = adapterForScc.hasAdapterJson ? adapterForScc.governanceTier : 'ratchet'
  const seenCycleKeys = new Set()
  for (const cyc of detectNewCircularImports({ changedFilesMap, baseTextMap, repoRoot: workTreeRoot })) {
    const key = sccCycleKey(cyc.cycleNodes ?? [])
    seenCycleKeys.add(key)
    if (sccTier === 'observe') {
      warnings.push({
        ruleId: 'edit.circular-import-observe', severity: 'low',
        file: cyc.file ?? (cyc.cycleNodes?.[0] ?? ''), line: cyc.line ?? 1, key,
        cycleNodes: cyc.cycleNodes ?? [],
        message: `导入图存在循环依赖（observe 仅预警）：${(cyc.cycleNodes ?? []).join(' -> ')}`,
      })
    } else {
      blockers.push({ code: 'BLOCKED_CIRCULAR_IMPORT', trigger: (cyc.cycleNodes ?? []).join(' -> '), ...cyc })
    }
  }
  const multiCycles = detectMultiLangImportCycles(workTreeRoot, codeRelList, { fileTexts: changedFilesMap })
  let baseCycles = []
  if (baseTextMap.size > 0) {
    const baseGraphTexts = new Map(changedFilesMap)
    for (const [k, v] of baseTextMap.entries()) baseGraphTexts.set(k, v)
    baseCycles = detectMultiLangImportCycles(workTreeRoot, codeRelList, { fileTexts: baseGraphTexts })
  }
  const sccGate = evaluateImportSccGate({ cycles: multiCycles, baselineCycles: baseCycles, tier: sccTier })
  for (const b of sccGate.blockers) {
    if (!seenCycleKeys.has(b.key)) blockers.push(b)
  }
  for (const w of sccGate.warnings) {
    if (!seenCycleKeys.has(w.key)) warnings.push(w)
  }

  const archRes = evaluateArchRules(workTreeRoot, codeRelList, archRules)
  for (const v of archRes.violations) {
    blockers.push({
      ruleId: 'edit.arch-boundary', code: 'BLOCKED_ARCH_BOUNDARY', trigger: v.rule, defectClass: 'arch-boundary',
      severity: 'high', file: v.file, line: v.line, rule: v.rule, specifier: v.specifier, message: v.message, fixHint: v.fixHint,
    })
  }

  let nativeRun = null
  if (opts.withNative) {
    nativeRun = await runOptionalNativeChecks(workTreeRoot, nativeCheckers)
    for (const r of nativeRun.results) {
      if (r.status === 'failed') {
        blockers.push({
          ruleId: `edit.native-${r.id}`, code: 'BLOCKED_NATIVE_CHECK_FAILED', trigger: r.command,
          defectClass: 'general', severity: 'high', file: '', line: 1,
          message: `原生检查失败（${r.command}，exit=${r.exitCode}）：${r.output}`,
          fixHint: `运行 \`${r.command}\` 修复原生校验报错。`,
          fixCmd: r.command,
        })
      }
    }
  }

  if (opts.emitSignals && blockers.length > 0) {
    for (const b of blockers.slice(0, 20)) {
      await appendGovernSignal({
        mainRoot, gitDir, isGit, category: 'hygiene', module: inferSignalModule(b.file),
        pattern: b.ruleId, ruleId: b.ruleId, defectClass: b.defectClass, severity: b.severity || 'high',
        source: 'edit-gate', file: b.file || '', line: b.line, message: b.message, taskId,
      })
    }
  }

  const ok = blockers.length === 0
  if (ok && isGit && gitDir && mode !== 'pre-edit' && !opts.files && (opts.final || opts.changed)) {
    const rcptKey = await collectGateReceiptKey({
      workTreeRoot, gitCommonDir: gitDir, ledger: taskLedger, baseSha: ratchetInfo.baseRef, profile: devProfile,
    })
    if (rcptKey.valid) {
      writeGateReceipt({
        gitCommonDir: gitDir, taskId: taskId ?? taskLedger?.taskId ?? null, key: rcptKey, producer: 'edit-gate',
        checks: {
          structuralHygiene: { ok: true, checkedFiles: checkedFiles.length },
          archRules: { ok: true, violations: 0 },
        },
      })
    }
  }
  return {
    ok, mode, exitCode: ok ? EXIT.OK : EXIT.FACT, repoRoot: posixPath(workTreeRoot),
    checkedFiles, skippedManagedFiles, blockers, violations: blockers, warnings, nearLimitFiles, highRiskHits, nativeCheckers,
    ...(nativeRun ? { nativeRun } : {}),
    summary: { checked: checkedFiles.length, skippedManaged: skippedManagedFiles.length, blockers: blockers.length, warnings: warnings.length },
  }
}

export async function runCli(argv = process.argv.slice(2)) {
  if (argv.includes('--help') || argv.includes('-h')) { printHelp(); return EXIT.OK }
  let parsed
  try {
    parsed = parseStandardCli(argv, toParseStandardCliSchema(EDIT_GATE_COMMAND_SPEC))
  } catch (err) {
    process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`)
    return EXIT.USAGE
  }
  const { opts, targetDir } = parsed
  const res = await runEditGate({
    mode: opts.mode ?? (opts['pre-edit'] ? 'pre-edit' : (opts.task ? 'verify' : 'standalone')),
    dir: targetDir, files: opts.files, changed: Boolean(opts.changed), base: opts.base,
    withNative: Boolean(opts['with-native']), task: opts.task, skipEditGate: Boolean(opts['skip-edit-gate']),
    final: Boolean(opts.final), reason: opts.reason, emitSignals: Boolean(opts['emit-signals']),
  })
  if (opts.json) process.stdout.write(`${JSON.stringify(res, null, 2)}\n`)
  else process.stdout.write(`${formatEditGateText(res)}\n`)
  if (!res.ok && res.error) process.stderr.write(`${res.error}\n`)
  return res.exitCode
}

if (isMainModule(import.meta.url, process.argv[1])) {
  runCli()
    .then((code) => flushAndExit(code))
    .catch((err) => {
      process.stderr.write(`edit-gate 错误：${err instanceof Error ? err.message : String(err)}\n`)
      return flushAndExit(1)
    })
}
