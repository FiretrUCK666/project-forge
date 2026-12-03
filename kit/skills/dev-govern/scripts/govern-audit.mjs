#!/usr/bin/env node
/**
 * govern-audit.mjs -- Repository code audit, tech-debt planning, baseline/incremental
 * governance loop tracking, GitHub issue payloads, harness reconcile, and release-prep.
 *
 * Self-contained module: uses Node 18+ built-in `node:*` modules and `kit/skills/lib/` only.
 *
 * 子命令：
 *   audit | reconcile | plan | issues | record | cluster | sample | retro | release-prep
 */

import { existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import { flushAndExit, parseStandardCli, writeCliOutput } from '../../lib/cli.mjs'
import { defineCommandSpec, renderCommandHelp, toParseStandardCliSchema } from '../../lib/command-spec.mjs'
import { CODE_EXT_RE } from '../../lib/ecosystem-registry.mjs'
import { subcommandNamesFor } from '../../lib/subcommand-meta.mjs'
import {
  canonicalPath, gitRun, gitRunBuffer, isMacOsJunkPath, isMainModule,
  posixPath, readTextSafe, resolveDefaultBranch, resolveRepoRoots, samePath, writeAtomic,
} from '../../lib/git.mjs'
import { readGitIndexPathsFast, readHeadFast } from '../../lib/git-fast.mjs'
import { parseDevProfile, readDecisions, resolveAuthoritativeTddPath } from '../../lib/profile.mjs'
import { formatSkillCliCommand, formatSkillCliJson, rewriteSkillCliCommandsInText } from '../../lib/runtime-cmd.mjs'
import { buildDeEntropyPool } from '../../lib/entropy-signals.mjs'
import { buildCoordinatorRehydration } from '../../lib/session-orient.mjs'
import { analyzeRepoStatic } from '../../lib/static-analyzer.mjs'
import { FEATURE_MAP_REL, readFeatureMapSafe } from '../../lib/suite-inventory.mjs'
import {
  addFinding, auditFilesStreaming, readTextStrictInfo, walkFiles,
} from './govern-checks.mjs'
import { runReconcileVerifyToolsAudit } from './govern-checks-hygiene.mjs'
import {
  buildClusterReport, buildGovernNextSteps, buildIssues, applyIssuesToBackend,
  collectChangedFilesSet, countBySeverity, filterFindingsByBaselineAndChanged,
  formatTextReport, handleRecordSignal, handleSampleCommits, loadBaseline,
  readSignalsJsonl, recordGovernAuditCheckpoint, recordGovernSkip,
  resolveGovernStateDir, saveBaseline, sortFindingsBySeverity, summarizeFindingsByRule, updateLoopState,
} from './govern-state.mjs'
import { auditDocs, buildPlan, discoverEvergreenAuthorityDocs } from './govern-docs.mjs'
import { handleRetro } from './govern-retro.mjs'
import { auditTests } from './govern-tests.mjs'
import { handleReleasePrep } from './release-prep-lib.mjs'

const ALL_CATEGORIES = ['security', 'deadcode', 'tests', 'docs', 'hygiene', 'perf']
const VALID_CATEGORIES = new Set(ALL_CATEGORIES)
const SUBCOMMANDS = subcommandNamesFor('govern-audit')

export const GOVERN_AUDIT_COMMAND_SPEC = defineCommandSpec({
  toolKey: 'govern-audit',
  scriptRel: 'kit/skills/dev-govern/scripts/govern-audit.mjs',
  subcommands: SUBCOMMANDS,
  allowPositionalWithoutSubcommand: true,
  positionalDir: 'auto',
  booleanFlags: [
    'audit-only', 'plan-only', 'execute', 'reconcile', 'cluster',
    'signals-only', 'loop', 'issues', 'apply-issues', 'apply-patches', 'write-todo', 'allow-main',
    'strict', 'quiet', 'auto', 'allow-tier3-fallback', 'skip-govern', 'escalate',
    'save-baseline', 'changed', 'all', 'all-docs',
  ],
  valueFlags: [
    'scope', 'categories', 'commits', 'from', 'to', 'version', 'max-findings',
    'category', 'pattern', 'rule', 'module', 'file', 'severity',
    'source', 'message', 'title', 'note', 'task', 'reason',
  ],
  aliases: { rule: 'pattern', title: 'message' },
  usageHint: `govern-audit.mjs [${SUBCOMMANDS.join('|')}] [dir]`,
  helpLines: [
    '用法：node govern-audit.mjs [audit|reconcile|plan|issues|record|cluster|sample|retro|release-prep] [targetDir] [options]',
    '',
    'Subcommands & Modes:',
    '  audit | --audit-only         Read-only audit outputting findings + [GAP_SCAN] (default)',
    '  reconcile | --reconcile      Check AGENTS.md 24KB/30KB cap & refs, TDD/Mermaid, 4-state .worktrees/, manifest v3',
    '  plan | --plan-only           Generate phased remediation batches + standard `-todo.md` preview',
    '  issues | --issues            Generate UTF-8 Issue payloads via TaskBackend (dry-run by default)',
    '  record                       Append governance signal into <gitCommonDir>/project-forge-govern/signals.jsonl',
    '  cluster                      Group signals & findings by module+pattern, flagging >= 2 repeat sink candidates',
    '  sample [--commits 30]        Inspect git Revert rate, 48h same-file rework hotspots, and rule-sinking actions',
    '  retro [--task <id>]          Aggregate signals.jsonl & task ledgers to emit rule/gate/fixture patches (--apply-patches)',
    '  release-prep                 Collect noise-filtered multi-version release-prep brief (shallow-aware)',
    '',
    'Options:',
    '  --dir <path>                 Repository directory (or pass positional targetDir)',
    '  --scope <dir>                Restrict scan to subdirectory inside repository',
    '  --categories <list>          Comma-separated subset of: security,deadcode,tests,docs,hygiene,perf',
    '  --save-baseline              Save full findings snapshot to <mainRoot>/.worktrees/.state/govern-baseline.json',
    '  --changed                    Incremental audit limited to branch/uncommitted changed files',
    '  --all                        Ignore baseline, --changed & --max-findings filters and output all findings',
    '  --all-docs                   Scan Mermaid width and dead links across all .md/.mdx files (not only evergreen/managed docs)',
    '  --max-findings <N>           Cap detailed findings output (default: 200; byRule always aggregates full counts)',
    '  --out <file>                 Write UTF-8 (no BOM) output atomically to file instead of stdout',
    '  --cluster                    Attach module+pattern deduplicated clusters to audit output',
    '  --signals-only               For `cluster`, read signals.jsonl only without running full live audit',
    '  --execute                    Guided closed-loop execution plan + verification checklist',
    '  --loop                       Include/track multi-round governance state in <mainRoot>/.worktrees/.state/',
    '  --apply-issues               Create issues via TaskBackend (GitHub: gh / local-only & generic-git: local-issues)',
    '  --write-todo                 Write standard Frontmatter `-todo.md` to docs/todo/ (with `plan` / `--plan-only`; blocked on default branch unless `--allow-main`)',
    '  --allow-main                 Explicitly allow `plan --write-todo` on the default branch when commits > 0',
    '  --commits <N>                Commit window size for `sample` (default: 30)',
    '  --from <tag|rev>             Base tag/commit for `release-prep`',
    '  --to <rev>                   Target revision for `release-prep` (default: HEAD)',
    '  --version <ver>              Target release version override for `release-prep`',
    '  --strict                     Exit 1 if critical/high findings remain after filtering',
    '  --quiet                      Concise lightweight output for automated lifecycle hooks',
    '  --auto                       Automatic post-merge/cleanup retro mode with checkpoint persistence',
    '  --allow-tier3-fallback       Explicit opt-in for `[TIER-3-FALLBACK]` prompt note (requires --reason)',
    '  --skip-govern                Skip audit/retro with mandatory auditable `--reason "<text>"`',
    '  --reason <text>              Audit rationale for `--skip-govern` or `--allow-tier3-fallback`',
    '  --json                       Emit machine-readable JSON',
    '',
    'Record Options:',
    '  --pattern <key> --message <text> [--module <dir>] [--file <path>] [--category <cat>] [--severity <sev>] [--source <src>]',
  ],
})

function printHelp() {
  process.stdout.write(renderCommandHelp(GOVERN_AUDIT_COMMAND_SPEC))
}

function parseRawAgentsMeta(workRoot) {
  const info = readTextStrictInfo(join(workRoot, 'AGENTS.md'))
  if (!info?.text) return { hasQuickKey: false, hasFullKey: false, hasHighRiskKey: false }
  const txt = info.text
  return {
    hasQuickKey: /^\s*(?:[-*]\s*)?`?quick-test`?\s*:/m.test(txt),
    hasFullKey: /^\s*(?:[-*]\s*)?`?full-test`?\s*:/m.test(txt),
    hasHighRiskKey: /^\s*(?:[-*]\s*)?`?high-risk`?\s*:/m.test(txt),
  }
}

function normalizeParsedArgs(cli) {
  const { opts } = cli
  let sub = cli.sub
  if (!sub && opts._.length === 1 && SUBCOMMANDS.includes(opts._[0])) {
    sub = opts._[0]
  } else if (opts._.length > 1) {
    throw new Error(`多余的位置参数：${opts._.slice(1).join(' ')}`)
  } else if (opts._.length === 1 && opts.dir !== undefined && !SUBCOMMANDS.includes(opts._[0])) {
    throw new Error(`未知子命令或多余参数：${opts._[0]}`)
  } else if (!sub && opts._.length === 1 && opts.dir === undefined) {
    const cand = resolve(String(opts._[0]))
    if (!existsSync(cand) || !statSync(cand).isDirectory()) {
      const msg = String(opts._[0]).includes('/') || String(opts._[0]).includes('\\') || String(opts._[0]).startsWith('.')
        ? `Error: directory does not exist: ${cand}`
        : `未知子命令或不存在的目录：${opts._[0]}`
      const err = new Error(msg)
      err.exitCode = msg.startsWith('Error: directory') ? 1 : 2
      throw err
    }
  }

  let categories = null
  if (opts.categories !== undefined) {
    const list = String(opts.categories).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
    for (const c of list) {
      if (!VALID_CATEGORIES.has(c)) throw new Error(`Unknown category "${c}". Valid: ${ALL_CATEGORIES.join(', ')}`)
    }
    categories = list
  }

  const commits = opts.commits !== undefined ? Number(opts.commits) : 30
  if (sub === 'sample' && (!Number.isInteger(commits) || commits < 1)) {
    throw new Error('--commits must be a positive integer.')
  }
  const maxFindings = opts['max-findings'] !== undefined ? Number(opts['max-findings']) : 200
  if (!Number.isInteger(maxFindings) || maxFindings < 1) {
    throw new Error('--max-findings must be a positive integer.')
  }

  return {
    sub,
    targetDir: cli.targetDir,
    reconcile: Boolean(opts.reconcile || sub === 'reconcile'),
    auditOnly: Boolean(opts['audit-only'] || sub === 'audit'),
    planOnly: Boolean(opts['plan-only'] || sub === 'plan'),
    execute: Boolean(opts.execute),
    cluster: Boolean(opts.cluster || sub === 'cluster'),
    signalsOnly: Boolean(opts['signals-only']),
    saveBaseline: Boolean(opts['save-baseline']),
    changed: Boolean(opts.changed),
    all: Boolean(opts.all),
    allDocs: Boolean(opts['all-docs']),
    maxFindings,
    out: opts.out ?? null,
    commits,
    from: opts.from,
    to: opts.to ?? 'HEAD',
    version: opts.version,
    scope: opts.scope ?? '',
    categories,
    loop: Boolean(opts.loop),
    issues: Boolean(opts.issues || sub === 'issues'),
    applyIssues: Boolean(opts['apply-issues']),
    applyPatches: Boolean(opts['apply-patches']),
    writeTodo: Boolean(opts['write-todo']),
    allowMain: Boolean(opts['allow-main']),
    strict: Boolean(opts.strict),
    quiet: Boolean(opts.quiet),
    auto: Boolean(opts.auto),
    allowTier3Fallback: Boolean(opts['allow-tier3-fallback']),
    skipGovern: Boolean(opts['skip-govern']),
    escalate: Boolean(opts.escalate),
    reason: opts.reason,
    json: Boolean(opts.json),
    task: opts.task,
    category: opts.category,
    pattern: opts.pattern,
    module: opts.module,
    file: opts.file,
    severity: opts.severity,
    source: opts.source,
    message: opts.message,
    note: opts.note,
  }
}

async function main(argv = process.argv.slice(2), runtimeOpts = {}) {
  if (argv.includes('--help') || argv.includes('-h')) {
    printHelp()
    return 0
  }

  let opts
  try {
    const cli = parseStandardCli(argv, toParseStandardCliSchema(GOVERN_AUDIT_COMMAND_SPEC))
    opts = normalizeParsedArgs(cli)
    if (runtimeOpts && typeof runtimeOpts === 'object') {
      if (runtimeOpts._ghProbe !== undefined) opts._ghProbe = runtimeOpts._ghProbe
      if (runtimeOpts._ghClient !== undefined) opts._ghClient = runtimeOpts._ghClient
    }
  } catch (err) {
    process.stderr.write(`${err.message.startsWith('Error:') ? err.message : `Error: ${err.message}`}\n`)
    return err.exitCode ?? 2
  }

  if (!existsSync(opts.targetDir)) {
    process.stderr.write(`Error: directory does not exist: ${opts.targetDir}\n`)
    return 1
  }

  const roots = await resolveRepoRoots(opts.targetDir)
  const { isGit, mainRoot, workTreeRoot, gitDir } = roots

  if (opts.sub === 'record') return await handleRecordSignal(mainRoot, gitDir, isGit, opts)
  if (opts.sub === 'sample') return await handleSampleCommits(workTreeRoot, mainRoot, gitDir, isGit, opts)
  if (opts.sub === 'retro') return await handleRetro(workTreeRoot, mainRoot, gitDir, isGit, opts)
  if (opts.sub === 'release-prep') return await handleReleasePrep(workTreeRoot, mainRoot, gitDir, isGit, opts)

  if (opts.skipGovern) {
    const skipRes = await recordGovernSkip({
      mainRoot, gitDir, isGit, taskId: opts.task ?? null, stage: opts.sub || 'audit', reason: opts.reason ?? '',
    })
    if (!skipRes.ok) {
      process.stderr.write(`Error: ${skipRes.error}\n`)
      return 2
    }
    const payload = { ok: true, mode: opts.sub || 'audit', skipped: true, recorded: true, ...skipRes }
    if (opts.json) process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`)
    else process.stdout.write(`DEV-GOVERN AUDIT SKIPPED (RECORDED): ${skipRes.record.reason}\n`)
    return 0
  }

  let scopeRel = ''
  if (opts.scope) {
    const scopeAbs = canonicalPath(resolve(workTreeRoot, opts.scope))
    const rootCanon = canonicalPath(workTreeRoot)
    const rel = posixPath(relative(rootCanon, scopeAbs))
    const isInside = samePath(scopeAbs, rootCanon)
      || (Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel) && !/^[A-Za-z]:/.test(rel))
    if (!existsSync(scopeAbs) || !isInside) {
      process.stderr.write(`Error: invalid --scope "${opts.scope}" inside ${workTreeRoot}\n`)
      return 1
    }
    scopeRel = samePath(scopeAbs, rootCanon) ? '' : rel
  }

  const categories = opts.reconcile
    ? (opts.categories ?? ['docs', 'hygiene', 'security'])
    : (opts.categories ?? ALL_CATEGORIES)
  const catSet = new Set(categories)
  const runLiveAudit = !(opts.sub === 'cluster' && opts.signalsOnly)
  const files = runLiveAudit ? walkFiles(workTreeRoot, scopeRel) : []

  const trackedSet = new Set()
  let defaultBranch = null
  let headSha = null
  if (isGit) {
    const fastHeadOid = readHeadFast(roots.workTreeGitDir, gitDir)?.oid ?? null
    const fastTrackedSet = runLiveAudit ? readGitIndexPathsFast(workTreeRoot) : null
    const [ls, defBr, hr] = await Promise.all([
      runLiveAudit && !fastTrackedSet ? gitRunBuffer(workTreeRoot, ['ls-files', '-z']) : Promise.resolve(null),
      resolveDefaultBranch(workTreeRoot),
      fastHeadOid ? Promise.resolve({ ok: true, stdout: fastHeadOid }) : gitRun(workTreeRoot, ['rev-parse', 'HEAD']),
    ])
    if (fastTrackedSet) {
      for (const p of fastTrackedSet) {
        const clean = posixPath(p)
        if (clean && !isMacOsJunkPath(clean)) trackedSet.add(clean)
      }
    } else if (ls?.ok) {
      for (const p of ls.stdout.toString('utf8').split('\0')) {
        const clean = posixPath(p)
        if (clean && !isMacOsJunkPath(clean)) trackedSet.add(clean)
      }
    }
    defaultBranch = defBr
    if (hr.ok && hr.stdout.trim()) headSha = hr.stdout.trim()
  }

  const agentsRootForDecisions = existsSync(join(workTreeRoot, 'AGENTS.md')) ? workTreeRoot : mainRoot
  const agentsDecisions = readDecisions(readTextSafe(join(agentsRootForDecisions, 'AGENTS.md')) ?? '')
  const authoritativeTddPath = resolveAuthoritativeTddPath(workTreeRoot, agentsDecisions)
  const fastChangedMode = Boolean(runLiveAudit && opts.changed && !opts.all && !opts.saveBaseline && !opts.reconcile)
  const preChangedSet = fastChangedMode ? await collectChangedFilesSet(workTreeRoot, isGit, defaultBranch) : null
  const scopedFiles = (fastChangedMode && opts.quiet && preChangedSet)
    ? files.filter((f) => preChangedSet.has(f.rel) || f.rel === 'AGENTS.md' || (authoritativeTddPath && f.rel === authoritativeTddPath))
    : files

  const devProfile = parseDevProfile(workTreeRoot)
  const rawAgentsMeta = parseRawAgentsMeta(workTreeRoot)
  const secretsArePlaceholders = agentsDecisions.has('secrets-are-placeholders')
  const rawFindings = []
  let testsMeta = { ciRunSteps: [], testInventory: null }

  const skipFullForEmptyChanged = fastChangedMode && opts.quiet && preChangedSet && preChangedSet.size === 0
  const interactiveGovernMode = Boolean(
    runLiveAudit && !opts.quiet && !opts.changed
    && (!opts.sub || ['audit', 'reconcile', 'plan'].includes(opts.sub)),
  )
  let sharedAnalysis = null
  if (interactiveGovernMode) {
    try { sharedAnalysis = await analyzeRepoStatic(workTreeRoot, { useCache: true }) } catch { sharedAnalysis = null }
  }
  let hygieneMeta = { worktrees: { total: 0, counts: {}, entries: [], stale: [] }, manifest: { present: false, status: 'not-checked', issues: [] }, archViolations: [] }
  if (runLiveAudit && !skipFullForEmptyChanged) {
    const streamCats = new Set()
    if (catSet.has('security')) streamCats.add('security')
    if (catSet.has('deadcode')) streamCats.add('deadcode')
    if (catSet.has('perf') && (!opts.quiet || opts.saveBaseline)) streamCats.add('perf')
    if (catSet.has('hygiene')) streamCats.add('hygiene')
    if (catSet.has('tests') && (!opts.quiet || opts.saveBaseline)) {
      testsMeta = auditTests(workTreeRoot, files, devProfile, rawAgentsMeta, rawFindings)
    }
    const hygChangedSet = preChangedSet ?? (opts.changed && isGit ? await collectChangedFilesSet(workTreeRoot, isGit, defaultBranch) : null)
    const [, streamHyg] = await Promise.all([
      catSet.has('docs')
        ? auditDocs(workTreeRoot, isGit, opts.quiet ? scopedFiles : files, devProfile, defaultBranch, scopeRel, rawAgentsMeta, rawFindings, { allDocs: opts.allDocs })
        : Promise.resolve(),
      streamCats.size > 0
        ? auditFilesStreaming({
          workRoot: workTreeRoot,
          mainRoot,
          isGit,
          files: scopedFiles,
          categories: streamCats,
          trackedSet,
          defaultBranch,
          devProfile,
          findings: rawFindings,
          opts: { secretsArePlaceholders, changedFilesSet: hygChangedSet, trackedSet, analysis: sharedAnalysis },
        })
        : Promise.resolve(hygieneMeta),
    ])
    hygieneMeta = streamHyg
  }

  let verifyToolsAudit = null
  if (opts.reconcile) {
    verifyToolsAudit = await runReconcileVerifyToolsAudit(workTreeRoot, mainRoot, gitDir, rawFindings, addFinding)
  }

  let rehydration = null
  let refactoringPool = null
  if (interactiveGovernMode) {
    try {
      rehydration = buildCoordinatorRehydration(mainRoot, { profile: devProfile })
    } catch { rehydration = null }
    try {
      refactoringPool = buildDeEntropyPool(workTreeRoot, {
        analysis: sharedAnalysis, mainRoot, gitDir, isGit, topN: 5,
      }).refactoringPool
    } catch { refactoringPool = [] }
  }

  return await finishAudit({
    opts, roots, workTreeRoot, mainRoot, gitDir, isGit, defaultBranch, headSha,
    scopeRel, categories, runLiveAudit, devProfile, rawFindings, testsMeta, hygieneMeta, verifyToolsAudit, preChangedSet, files,
    rehydration, refactoringPool,
  })
}

async function finishAudit({
  opts, roots, workTreeRoot, mainRoot, gitDir, isGit, defaultBranch, headSha,
  scopeRel, categories, runLiveAudit, devProfile, rawFindings, testsMeta, hygieneMeta, verifyToolsAudit = null, preChangedSet = null, files = [],
  rehydration = null, refactoringPool = null,
}) {

  let baselineSavedInfo = null
  if (opts.saveBaseline && runLiveAudit) {
    baselineSavedInfo = await saveBaseline(mainRoot, gitDir, isGit, rawFindings, headSha)
  }

  const existingBaseline = (!opts.saveBaseline && runLiveAudit) ? loadBaseline(mainRoot) : null
  const changedSet = (!opts.all && opts.changed && runLiveAudit)
    ? (preChangedSet ?? await collectChangedFilesSet(workTreeRoot, isGit, defaultBranch))
    : null
  const filtered = filterFindingsByBaselineAndChanged({
    findings: rawFindings,
    baseline: existingBaseline,
    changedSet,
    isAll: opts.all,
    isChanged: opts.changed,
  })
  const findings = filtered.findings

  let reconcileSummary
  if (opts.reconcile) {
    const agentsInfo = readTextStrictInfo(join(workTreeRoot, 'AGENTS.md'))
    const evDiscovery = discoverEvergreenAuthorityDocs(workTreeRoot, files, agentsInfo?.text ?? '')
    const evergreenDocs = evDiscovery.docs
    const duplicateGroups = evDiscovery.duplicateGroups
    const fm = readFeatureMapSafe(workTreeRoot)
    const staleFeatures = [...new Set([
      ...(fm.valid ? fm.features.filter((f) => f.stale === true).map((f) => f.id ?? f.name).filter(Boolean) : []),
      ...((verifyToolsAudit?.staleTools ?? []).map((s) => s.featureId).filter(Boolean)),
    ])]
    const missingEntryPaths = []
    const mappedPaths = new Set()
    const mappedPrefixes = []
    if (fm.valid) {
      for (const feat of fm.features) {
        for (const p of [
          ...(Array.isArray(feat.entrypoints) ? feat.entrypoints : []),
          ...(Array.isArray(feat.modules) ? feat.modules : []),
          ...(Array.isArray(feat.entryFiles) ? feat.entryFiles : []),
          ...(Array.isArray(feat.files) ? feat.files : []),
        ]) {
          const normP = posixPath(p).replace(/^\.\//, '')
          if (!normP) continue
          mappedPaths.add(normP)
          const cleanPrefix = normP.replace(/\/+$/, '')
          if (cleanPrefix) mappedPrefixes.push(cleanPrefix)
          if (!existsSync(join(workTreeRoot, normP))) missingEntryPaths.push({ feature: feat.id ?? feat.name, path: normP })
        }
      }
    }
    const isMappedSource = (rel) => mappedPaths.has(rel) || mappedPrefixes.some((cp) => rel === cp || rel.startsWith(`${cp}/`))
    const unmappedSourceModules = fm.valid
      ? files
          .map((f) => posixPath(f.rel ?? f))
          .filter((rel) => /^(?:src|lib|kit|app|apps|packages|pkg|cmd|internal|services|scripts)\//.test(rel)
            && CODE_EXT_RE.test(rel)
            && !/(?:^|\/)(?:test|tests|__tests__|fixtures|dev)\//i.test(rel)
            && !isMappedSource(rel))
          .slice(0, 20)
      : []
    const emptyDocAnchors = fm.valid
      ? fm.features.filter((f) => !Array.isArray(f.docAnchors) || f.docAnchors.length === 0).map((f) => f.id ?? f.name).filter(Boolean)
      : []
    const emptyToolDomains = fm.valid
      ? fm.features.filter((f) => !Array.isArray(f.verificationTools) || f.verificationTools.length === 0).map((f) => f.id ?? f.name).filter(Boolean)
      : []
    const emptyTestRefDomains = fm.valid
      ? fm.features.filter((f) => !Array.isArray(f.testRefs) || f.testRefs.length === 0).map((f) => f.id ?? f.name).filter(Boolean)
      : []
    const hotDocSkewModules = findings
      .filter((f) => String(f.id ?? '').startsWith('docs.stale-vs-churn'))
      .map((f) => f.file || f.title)
      .slice(0, 10)
    const dg = evDiscovery.docGraph
    const docGraphSummary = dg ? {
      entryCount: dg.accounted.entry.length,
      registeredAuthorityCount: dg.accounted.registeredAuthority.length,
      unaccountedCount: dg.accounted.unaccounted.length,
      unaccountedDocs: dg.unaccountedDocs.map((d) => d.path),
      nonMarkdownAuthorities: dg.nonMarkdownDocs.map((d) => d.path),
      brokenLinksCount: dg.brokenLinks.length,
      brokenAnchorsCount: dg.brokenAnchors.length,
      anchorWarningsCount: dg.anchorWarnings.length,
      cyclesCount: dg.cycles.length,
      redirectChainsCount: dg.redirectChains.length,
      orphansCount: dg.orphans.length,
      entryDivergenceCount: dg.entryDivergence.length,
    } : null
    const docGapOrDrift = findings.some((f) => f.category === 'docs')
      || duplicateGroups.length > 0
      || missingEntryPaths.length > 0
      || staleFeatures.length > 0
      || (verifyToolsAudit?.zombies?.length ?? 0) > 0
      || (verifyToolsAudit?.staleTools?.length ?? 0) > 0
      || (verifyToolsAudit?.schemaOk === false)
      || unmappedSourceModules.length > 0
      || emptyDocAnchors.length > 0
      || emptyToolDomains.length > 0
      || emptyTestRefDomains.length > 0
      || hotDocSkewModules.length > 0
      || Boolean(docGraphSummary && (docGraphSummary.unaccountedCount > 0 || docGraphSummary.brokenAnchorsCount > 0 || docGraphSummary.cyclesCount > 0))
      || (verifyToolsAudit?.architectureMap && !verifyToolsAudit.architectureMap.ok && !verifyToolsAudit.architectureMap.optedOut)
    const nextCommands = docGapOrDrift
      ? [
          formatSkillCliCommand(mainRoot, 'explore'),
          ...((verifyToolsAudit?.zombies?.length || verifyToolsAudit?.staleTools?.length || verifyToolsAudit?.schemaOk === false)
            ? [formatSkillCliCommand(mainRoot, 'verify-tools', 'audit')]
            : []),
          ...((verifyToolsAudit?.architectureMap && !verifyToolsAudit.architectureMap.ok && !verifyToolsAudit.architectureMap.optedOut)
            ? [formatSkillCliCommand(mainRoot, 'verify-tools', 'render')]
            : []),
          ...evDiscovery.markdownDocs.slice(0, 6).map((d) => formatSkillCliCommand(mainRoot, 'locate', `--file "${d.path}"`)),
        ]
      : []
    const finishTddPath = resolveAuthoritativeTddPath(workTreeRoot)
    reconcileSummary = {
      agentsBytes: agentsInfo?.text ? Buffer.byteLength(agentsInfo.text, 'utf8') : null,
      tddPresent: Boolean(finishTddPath && existsSync(join(workTreeRoot, finishTddPath))),
      evergreenDocs,
      duplicateGroups,
      docGraph: docGraphSummary,
      emptyDocAnchors,
      emptyToolDomains,
      emptyTestRefDomains,
      verifyToolsAudit,
      featureMap: {
        path: FEATURE_MAP_REL,
        present: fm.present,
        valid: fm.valid,
        featureCount: fm.features.length,
        businessFlowCount: fm.businessFlows.length,
        staleFeatures,
        missingEntryPaths,
      },
      featureMapDrift: {
        missingEntryPaths,
        unmappedSourceModules,
        emptyDocAnchors,
        emptyToolDomains,
        emptyTestRefDomains,
        staleFeatures,
        hotDocSkewModules,
      },
      nextCommands,
      worktrees: hygieneMeta.worktrees,
      manifest: hygieneMeta.manifest,
    }
  }

  let cluster
  let signalsPath
  if (opts.cluster) {
    const stateDir = resolveGovernStateDir(mainRoot, gitDir, isGit)
    const loaded = readSignalsJsonl(stateDir)
    signalsPath = posixPath(loaded.signalsPath)
    cluster = buildClusterReport(loaded.events, findings)
  }

  const mode = opts.sub === 'cluster' ? 'cluster'
    : opts.reconcile ? 'reconcile'
      : opts.execute ? 'execute'
        : opts.planOnly ? 'plan-only'
          : opts.issues ? 'issues' : 'audit-only'

  const needPlan = opts.planOnly || opts.execute || opts.writeTodo
  const plan = needPlan ? await buildPlan(findings, workTreeRoot, devProfile, isGit) : undefined
  if (opts.writeTodo && plan) {
    if (isGit && !roots.isWorktree && !opts.allowMain && headSha) {
      const curBranch = readHeadFast(roots.workTreeGitDir, gitDir)?.branch ?? null
      const effDef = defaultBranch || await resolveDefaultBranch(workTreeRoot)
      const onDefault = Boolean(curBranch && (effDef ? curBranch === effDef : ['main', 'master'].includes(curBranch)))
      if (onDefault) {
        const msg = `BLOCKED_MAIN_SLOT_VIOLATION: 拒绝在有提交的默认分支（${curBranch}）非隔离主工作区执行 plan --write-todo；请先切换到特性分支或运行 flow.mjs start 进入 .worktrees/ 隔离工作位（确需原地生成可显式传 --allow-main）。`
        if (opts.json) {
          process.stdout.write(formatSkillCliJson({ ok: false, blocked: true, code: 'BLOCKED_MAIN_SLOT_VIOLATION', exitCode: 3, branch: curBranch, error: msg }, mainRoot))
        }
        process.stderr.write(`${rewriteSkillCliCommandsInText(msg, mainRoot)}\n`)
        return 3
      }
    }
    mkdirSync(dirname(join(workTreeRoot, plan.todoRel)), { recursive: true })
    writeAtomic(join(workTreeRoot, plan.todoRel), plan.todoDraft)
  }

  const issues = opts.issues ? buildIssues(findings, { repoRoot: workTreeRoot }) : undefined
  let applyResult
  if (opts.issues && opts.applyIssues && issues) {
    applyResult = await applyIssuesToBackend(workTreeRoot, issues, {
      _ghProbe: opts._ghProbe,
      _ghClient: opts._ghClient,
    })
    if (applyResult.error) {
      const failCode = applyResult.exitCode ?? 1
      if (opts.json) {
        process.stdout.write(formatSkillCliJson({
          ok: false,
          blocked: Boolean(applyResult.blocked || applyResult.code),
          code: applyResult.code ?? 'BLOCKED_APPLY_ISSUES_FAILED',
          exitCode: failCode,
          error: applyResult.error,
          missing: applyResult.missing ?? [],
          reasons: applyResult.reasons ?? [],
          applyResult,
        }, mainRoot))
      }
      process.stderr.write(`Error: ${applyResult.error}\n`)
      return failCode
    }
  }

  const loop = opts.loop ? await updateLoopState(mainRoot, gitDir, isGit, findings, opts.execute) : undefined
  const counts = countBySeverity(findings)
  const nextSteps = buildGovernNextSteps({
    mode,
    opts: { ...opts, baselineApplied: filtered.baselineApplied, baselineSaved: Boolean(baselineSavedInfo) },
    mainRoot,
    cluster,
    devProfile,
    findings,
    plan,
    reconcileSummary,
    findingsCount: findings.length,
  })

  const blockingCount = (counts.critical ?? 0) + (counts.high ?? 0)
  const exitCode = (opts.strict && blockingCount > 0) ? 1 : 0
  if (opts.auto || opts.task) {
    await recordGovernAuditCheckpoint(mainRoot, gitDir, isGit, {
      headSha, changed: Boolean(opts.changed), taskId: opts.task ?? null, counts, findingsCount: findings.length,
    })
  }

  const byRule = summarizeFindingsByRule(findings)
  const sortedFindings = sortFindingsBySeverity(findings)
  const maxLimit = opts.all ? null : (opts.maxFindings ?? 200)
  const emittedFindings = (maxLimit !== null && sortedFindings.length > maxLimit)
    ? sortedFindings.slice(0, maxLimit)
    : sortedFindings
  const truncatedFindingsCount = Math.max(0, sortedFindings.length - emittedFindings.length)

  if (opts.quiet) {
    const quietResult = {
      ok: blockingCount === 0,
      blocked: Boolean(opts.strict && blockingCount > 0),
      exitCode,
      mode,
      repoRoot: posixPath(workTreeRoot),
      changedApplied: filtered.changedApplied,
      changedCount: changedSet ? changedSet.size : null,
      counts,
      byRule,
      maxFindings: maxLimit,
      totalMatchedFindings: sortedFindings.length,
      truncatedFindingsCount,
      findings: emittedFindings,
    }
    if (opts.json) writeCliOutput(formatSkillCliJson(quietResult, mainRoot), opts.out)
    else if (findings.length === 0) writeCliOutput(`DEV-GOVERN (${opts.changed ? 'CHANGED' : mode.toUpperCase()}): PASS (0 findings)\n`, opts.out, { repoRoot: mainRoot })
    else {
      const lines = [`DEV-GOVERN (${opts.changed ? 'CHANGED' : mode.toUpperCase()}): ${findings.length} finding(s) [critical=${counts.critical}, high=${counts.high}, medium=${counts.medium}]`]
      for (const f of emittedFindings.slice(0, 20)) lines.push(`  - [${f.severity.toUpperCase()}] ${f.id}: ${f.title}`)
      writeCliOutput(`${lines.join('\n')}\n`, opts.out, { repoRoot: mainRoot })
    }
    return exitCode
  }

  const result = {
    ok: blockingCount === 0,
    exitCode,
    mode,
    repoRoot: posixPath(workTreeRoot),
    mainRoot: posixPath(mainRoot),
    scope: scopeRel,
    categories,
    counts,
    byRule,
    maxFindings: maxLimit,
    totalMatchedFindings: sortedFindings.length,
    truncatedFindingsCount,
    findings: emittedFindings,
    baselineApplied: filtered.baselineApplied,
    changedApplied: filtered.changedApplied,
    totalRawFindings: filtered.totalRawFindings,
    suppressedByBaseline: filtered.suppressedByBaseline,
    suppressedByChanged: filtered.suppressedByChanged,
    ...(baselineSavedInfo ? { baselineSaved: true, baselinePath: baselineSavedInfo.path, baselineCount: baselineSavedInfo.count } : {}),
    testInventory: testsMeta.testInventory,
    ciRunSteps: testsMeta.ciRunSteps,
    cluster,
    signalsPath,
    reconcileSummary,
    plan,
    issues,
    applyResult,
    loop,
    ...(rehydration ? { rehydration } : {}),
    ...(Array.isArray(refactoringPool) ? { refactoringPool } : {}),
    nextSteps,
  }

  if (opts.json) writeCliOutput(formatSkillCliJson(result, mainRoot), opts.out)
  else writeCliOutput(`${rewriteSkillCliCommandsInText(formatTextReport(result), mainRoot)}\n`, opts.out)

  return exitCode
}

export { main as runCli }

if (isMainModule(import.meta.url, process.argv[1])) {
  main()
    .then((code) => flushAndExit(code))
    .catch((err) => {
      process.stderr.write(`govern-audit 错误：${err instanceof Error ? err.message : String(err)}\n`)
      return flushAndExit(1)
    })
}
