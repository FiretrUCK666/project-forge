#!/usr/bin/env node
/**
 * flow.mjs —— Git 协同流转状态机总入口（零记忆自动推断 --task，按子命令按需加载减少启动耗时）。
 *
 * 子命令：
 *   inspect | next | orient | explore | intake | start | promote | issue | close | milestone | claim | release | finalize | verify | submit | ship | guard | rework | sync | merge | cleanup | status | abort | batch
 */

import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'

import { emitBlockedOutput, flushAndExit, hasSkillSupport, parseStandardCli, printNextStep, validateCrossRepoTarget, withNextSteps } from '../../lib/cli.mjs'
import { diagnosePowerShellUnquotedArg, emitBlock, hydrateCliInputPayload } from '../../lib/cli-envelope.mjs'
import { allowedKeysOfCommandSpec, defineCommandSpec, renderCommandHelp, toParseStandardCliSchema } from '../../lib/command-spec.mjs'
import { EXIT, blockedExitOf, exitCodeForBlocked } from '../../lib/exit-codes.mjs'
import { isMainModule, resolveRepoRoots } from '../../lib/git.mjs'
import { parsePrNumber } from '../../lib/platform.mjs'
import { buildInspectNextSteps } from '../../lib/concurrency-radar.mjs'
import { withThinRuntimeStdioRewrite } from '../../lib/runtime-cmd.mjs'
import { subcommandNamesFor } from '../../lib/subcommand-meta.mjs'
import { analyzeIssueDependencies, inspectWorkspace } from './flow-inspect.mjs'

export { main as runCli, analyzeIssueDependencies, inspectWorkspace }

const SUBCOMMANDS = subcommandNamesFor('flow')

export const FLOW_COMMAND_SPEC = defineCommandSpec({
  toolKey: 'flow',
  scriptRel: 'kit/skills/dev-flow/scripts/flow.mjs',
  subcommands: SUBCOMMANDS,
  booleanFlags: [
    'probe-auth', 'parallel', 'draft', 'confirm', 'force',
    'keep-branch', 'keep-worktree', 'only-review-worktree', 'keep-local-branch', 'keep-remote-branch',
    'human-approved', 'human-approved-exec', 'visual-checked', 'strict-sync', 'include-master-prd',
    'create-issue', 'no-issue', 'takeover', 'reset-review-slot',
    'strict-deps', 'enqueue-only', 'new-pr', 'trial-local', 'handoff', 'no-tdd', 'offline',
    'ack-no-issue-context', 'apply', 'dry-run', 'skip-edit-gate', 'skip-govern', 'strict-lifecycle', 'run-govern-hook',
    'allow-plan-bootstrap', 'planning', 'all', 'reopen', 'sandbox', 'inner', 'conflicts-tdd', 'worktree',
    'with-orient', 'adopt-dirty', 'use-current-workspace', 'once-per-head',
  ],
  valueFlags: [
    'task', 'slug', 'case', 'files', 'external-pr', 'pr', 'issue', 'issues', 'base',
    'branch', 'clone-choice', 'fork-url', 'pr-ref', 'todo', 'spec', 'prd',
    'agent', 'note', 'note-file', 'mode', 'timeout', 'target', 'cmd', 'e2e-evidence', 'visual-evidence', 'title', 'body', 'body-file', 'comment', 'state',
    'labels', 'method', 'reason', 'into', 'after', 'onto', 'tasks', 'enqueue', 'action', 'focus',
    'milestone', 'due', 'due-on', 'description',
    'feature-ref', 'decision', 'rationale', 'rationale-file', 'duplicate-of', 'context-basis',
    'visual-blocked-reason', 'surface-blocked-reason', 'host-mode', 'reviewer-id', 'preview-hash', 'write-scope', 'role',
    'delivery', 'slice', 'stage', 'file', 'message',
    'input-file', 'input',
  ],
  aliases: {
    tier: 'mode',
    by: 'agent',
    actor: 'agent',
    implementer: 'agent',
  },
  flagPresets: {
    'single-session': { flag: 'host-mode', value: 'single-session', keepBoolean: true },
  },
  multiFlags: ['rebut', 'allow-outbound', 'artifact'],
  usageHint: `flow.mjs <${SUBCOMMANDS.join('|')}>`,
  helpLines: [
    '用法：node .agents/skills/dev-flow/scripts/flow.mjs <子命令> [选项]',
    '',
    '子命令（next/orient/explore/promote/claim/release/finalize/verify/submit/rework/sync/merge/cleanup/status/abort 支持自动推断 --task）：',
    '  inspect   [inputs...] [--probe-auth] [--external-pr <M>] [--json]',
    '  next      [--task <id>] [--ack-no-issue-context --reason "<原因>"] [--probe-auth] [--handoff] [--json]',
    '  orient    [--task <id>] [--role <implementer|reviewer|critique|plan|explore>] [--base <sha>] [--spec <path>] [--json]',
    '  explore   [--task <id>] [--focus <subdir>] [--mode <mode>] [--agent <id>] [--json]',
    '  intake    [--pr <M> | --issue <N>] [--decision <accept|reject|merge-duplicate|needs-info|defer>] [--rationale "<说明>" | --rationale-file <路径>] [--duplicate-of <N>] [--feature-ref <path>] [--context-basis <sha256>] [--apply | --dry-run] [--json]',
    '  start     [--task <id>] [--base <branch>] [--slug <slug>] [--case <1..5>] [--worktree] [--sandbox] [--write-scope <glob,...>] [--issue <N>] [--slice <key>] [--delivery <impl|plan-only>] [--with-orient] [--adopt-dirty] [--use-current-workspace] [--create-issue --title "<标题>"] [--no-issue --reason "<原因>"] [--body "<内容>" | --body-file <路径>] [--spec <path>] [--todo <path>] [--prd <path>] [--pr <M|URL>] [--milestone <N|标题|URL>] [--after <parent>] [--files <a,b>] [--parallel] [--planning] [--external-pr <M>] [--clone-choice <c>] [--strict-deps] [--allow-plan-bootstrap] [--force] [--json]',
    '  promote   [--task <id>] [--issue <N>] [--issues <a,b>] [--body "<内容>" | --body-file <路径>] [--todo <path>] [--no-issue --reason "<原因>"] [--conflicts-tdd] [--agent <id>] [--json]',
    '  issue     <create|list|view|comment|close|migrate> [--issue <N>] [--title "<标题>"] [--case <1..5>] [--spec <path>] [--todo <path>] [--prd <path>] [--files <a,b>] [--body "<内容>" | --body-file <路径>] [--labels a,b] [--milestone <N|标题>] [--state open|closed|all] [--reason "<原因>"] [--json]',
    '  close     --issue <N> [--into <targetIssue>] --reason "<原因>" [--task <id>] [--json]',
    '  milestone <create|list|assign|close> [--milestone <N|标题|URL>] [--title "<标题>"] [--description "<描述>"] [--due <ISO>] [--issue <N>] [--pr <N>] [--task <id>] [--state open|closed|all] [--json]',
    '  claim     [--task <id>] [--issue <N>] [--slice <key>] [--agent <id>] [--with-orient] [--takeover --reason "<原因>"] [--json]',
    '  release   [--task <id>] [--issue <N>] [--agent <id>] [--reason "<原因>"] [--json]',
    '  finalize  [--task <id>] [--note <text> | --note-file <path>] [--strict-sync] [--no-tdd] [--include-master-prd] [--skip-govern] [--json]',
    '  verify    [--task <id>] [--mode quick|smoke|full|gate] [--inner] [--timeout <ms>] [--target <file>] [--cmd <custom>] [--e2e-evidence <text>] [--visual-evidence <text>] [--artifact <path>] [--visual-checked] [--visual-blocked-reason <text>] [--surface-blocked-reason <text>] [--human-approved] [--skip-edit-gate] [--skip-govern] [--json]',
    '  submit    [--task <id>] [--agent <id>] [--note <text> | --note-file <path>] [--host-mode <multi-agent|single-session>] [--human-approved] [--draft] [--new-pr] [--offline] [--reset-review-slot] [--json]',
    '  ship      [--task <id>] [--agent <id>] [--mode full|gate] [--message "<提交说明>"] [--note <text> | --note-file <path>] [--e2e-evidence <text>] [--surface-blocked-reason <text>] [--draft] [--offline] [--json]',
    '  guard     [--stage <pre-write|pre-commit|pre-push|stop-check>] [--file <path>] [--once-per-head] [--json]',
    '  rework    [--task <id>] [--reopen --reason "<原因>"] [--rebut "<findingId>: <reason>"] [--json]',
    '  sync      [--task <id>] [--onto <branch>] [--probe-auth] [--json]',
    '  merge     [--task <id>] [--reviewer-id <id>] [--method merge|squash|rebase] [--note <text> | --note-file <path>] [--human-approved] [--reason <text>] [--skip-govern] [--json]',
    '  cleanup   [--task <id>] [--preview-hash <hash>] [--confirm] [--only-review-worktree|--keep-worktree] [--keep-local-branch] [--keep-remote-branch] [--keep-branch] [--force] [--allow-outbound <路径>] [--skip-govern] [--json]',
    '  status    [--task <id>] [--all] [--json]',
    '  abort     [--task <id>] [--confirm] [--keep-branch] [--force] [--allow-outbound <路径>] [--json]',
    '  batch     <plan|check-disjoint|merge-queue|resume-session> [--tasks <a,b>] [--enqueue <id>] [--enqueue-only] [--trial-local] [--handoff] [--task <id>] [--json]',
    '',
    '全局载荷参数：',
    '  --input-file <utf8-json-path>  从 UTF-8 JSON 文件读取命令参数（显式命令行参数优先）',
    '  --input -                      从 stdin 读取 UTF-8 JSON 命令参数',
  ],
})

const GENERATED_BODY_SUBCOMMANDS = new Set(['submit', 'rework'])
const CONTENT_BODY_SUBCOMMANDS = new Set(['start', 'promote', 'issue', 'milestone', 'intake', 'next', 'claim', 'release'])

function printHelp() {
  process.stdout.write(renderCommandHelp(FLOW_COMMAND_SPEC))
}

async function main(argv) {
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') { printHelp(); return 0 }

  let cli
  try {
    cli = parseStandardCli(argv, toParseStandardCliSchema(FLOW_COMMAND_SPEC))
  } catch (err) {
    const diag = diagnosePowerShellUnquotedArg(argv, err)
    if (diag.detected) {
      return emitBlock('BLOCKED_POWERSHELL_UNQUOTED_ARG', { opts: { json: argv.includes('--json') }, reason: diag.reason }).exitCode
    }
    process.stderr.write(`flow 错误：${err.message}\n`)
    return EXIT.USAGE
  }
  const { sub, opts } = cli
  if (cli.help) { printHelp(); return 0 }
  try {
    hydrateCliInputPayload(opts, { baseRoot: cli.targetDir, allowedKeys: allowedKeysOfCommandSpec(FLOW_COMMAND_SPEC) })
  } catch (err) {
    if (err?.code === 'BLOCKED_PREFERENCES_POLICY_KEY') {
      return emitBlock('BLOCKED_PREFERENCES_POLICY_KEY', { opts, reason: err.message, extra: { rejectedKeys: err.rejectedKeys ?? [] } }).exitCode
    }
    return emitBlock('INVALID_INPUT_PAYLOAD', { opts, reason: err.message }).exitCode
  }
  const crossRepoCheck = await validateCrossRepoTarget({
    cwd: process.cwd(),
    targetDir: cli.targetDir,
    explicitDir: cli.explicitDir,
    argv: [
      ...(Array.isArray(opts._) ? opts._ : []),
      opts.issue, opts.issues, opts.pr, opts['external-pr'], opts.milestone,
    ].filter(Boolean).map(String),
    scriptPath: fileURLToPath(import.meta.url),
    checkUrls: sub !== 'inspect',
  })
  if (!crossRepoCheck.ok) {
    if (cli.json) {
      process.stdout.write(`${JSON.stringify({ ok: false, blocked: true, code: crossRepoCheck.code, reason: crossRepoCheck.reason, expectedRoot: crossRepoCheck.expectedRoot ?? null, actualRoot: crossRepoCheck.actualRoot ?? null, urlRepo: crossRepoCheck.urlRepo ?? null }, null, 2)}\n`)
    }
    process.stderr.write(`${crossRepoCheck.reason}\n`)
    return crossRepoCheck.exitCode
  }

  // 按子命令收窄：提审与返工分支的正文由脚本生成，不接受调用方传入 --body/--body-file/--comment（submit 放行 --note/--note-file 作为工程说明）。
  if (GENERATED_BODY_SUBCOMMANDS.has(sub) && (opts.body !== undefined || opts['body-file'] !== undefined || opts.comment !== undefined || (sub !== 'submit' && (opts.note !== undefined || opts['note-file'] !== undefined)))) {
    return emitBlock('BLOCKED_GENERATED_BODY_HAS_SINGLE_PRODUCER', {
      opts,
      reason: 'submit/rework 的提案正文由账本、模板与实证记录确定性生成，不接受 --body / --comment（rework 亦不接受 --note / --note-file）。想改正文里的事实，就去改账本与实证记录本身；想改标题，用 --title。',
    }).exitCode
  }
  if (!CONTENT_BODY_SUBCOMMANDS.has(sub) && !GENERATED_BODY_SUBCOMMANDS.has(sub) && (opts.body !== undefined || opts['body-file'] !== undefined)) {
    return emitBlockedOutput({
      opts,
      code: `BLOCKED_BODY_PARAM_ON_${String(sub ?? 'unknown').toUpperCase()}`,
      reason: `子命令 ${sub} 不写正文，不接受 --body。`,
      exitCode: EXIT.USAGE,
    }).exitCode
  }

  const roots = await resolveRepoRoots(cli.targetDir)

  return await withThinRuntimeStdioRewrite(roots.mainRoot, async () => {
  try {
    if (sub === 'inspect') {
      const data = await inspectWorkspace(cli.targetDir, {
        roots,
        inputs: opts._,
        probeAuth: Boolean(opts['probe-auth']),
        externalPr: opts['external-pr'],
        issue: opts.issue ?? opts.issues,
        pr: opts.pr,
      })
      const extPrNum = data.identity.role === 'inbound-external-pr'
        ? (data.inputs.prs[0]?.number ?? parsePrNumber(opts['external-pr']))
        : null
      const hasDevReview = hasSkillSupport(data.mainRoot, 'dev-review')
      const nextSteps = buildInspectNextSteps({
        role: data.identity.role,
        teamProbeHint: data.identity.teamProbeHint,
        extPrNum,
        reuseExistingPr: data.inputs.reuseExistingPr,
        hasDevReview,
        repoRoot: data.mainRoot,
      })
      if (cli.json) process.stdout.write(`${JSON.stringify(withNextSteps(data, nextSteps, { repoRoot: data.mainRoot }), null, 2)}\n`)
      else {
        const scopeLabel = data.identity.collaborationScope === 'team-collaborator'
          ? ' | 协同范围: 团队协作者'
          : (data.identity.collaborationScope === 'owner' ? ' | 协同范围: 所有者' : '')
        process.stdout.write(`# 工作区探测：${basename(data.mainRoot)}\n`)
        process.stdout.write(`- 身份: ${data.identity.role}${scopeLabel} (${data.identity.reason})\n`)
        if (data.identity.teamProbeHint) process.stdout.write(`- 团队权限提示: ${data.identity.teamProbeHint}\n`)
        process.stdout.write(`- 分支: ${data.branch ?? 'detached'} @ ${(data.head ?? 'unborn').slice(0, 7)} | 默认基线: ${data.defaultBranch} | 脏文件: ${data.dirty}\n`)
        process.stdout.write(`- 平台通道: provider=${data.github.providerId ?? data.identity?.providerId ?? 'none'}, TrackB=${data.github.trackB.tier}, https=${data.github.trackA.https}, ssh=${data.github.trackA.ssh}\n`)
        if (data.github.trackA.remediationCmd) process.stdout.write(`- 协议修复建议: ${data.github.trackA.remediationCmd}\n`)
        if (data.inputs.reuseExistingPr) process.stdout.write(`- 复用已有 PR: #${data.inputs.reuseExistingPr.prNumber} (${data.inputs.reuseExistingPr.note})\n`)
        if (data.inputs.issues.length > 1) process.stdout.write(`- 多 Issue 拓扑排序: ${data.inputs.issueGraph.orderedIssues.map((n) => `#${n}`).join(' -> ')}\n`)
        if ((data.inputs.milestones?.length ?? 0) > 0) process.stdout.write(`- 识别里程碑: ${data.inputs.milestones.map((m) => `#${m.number}`).join(', ')}\n`)
        for (const dw of data.driftWarnings ?? []) process.stdout.write(`- [提醒] ${dw.message}\n`)
        const { formatConcurrencyRadarLines } = await import('../../lib/concurrency-radar.mjs')
        for (const rl of formatConcurrencyRadarLines(data.concurrencyRadar)) process.stdout.write(`${rl}\n`)
        if (data.rehydration) {
          const { formatCoordinatorRehydrationBlock } = await import('../../lib/session-orient.mjs')
          const rehydrationText = formatCoordinatorRehydrationBlock(data.rehydration, data.mainRoot, { includeStuck: true, includeRadar: false })
          if (rehydrationText) process.stdout.write(`\n${rehydrationText}`)
        }
        // 认不出来的输入不许静默丢弃：JSON 里有 `inputs.unknown`，正文这边也得说，
        // 否则不看 JSON 的人会以为「传了就用上了」。
        const unknownInputs = data.inputs?.unknown ?? []
        if (unknownInputs.length > 0) {
          process.stdout.write(`- 以下输入没被使用（认不出来）：${unknownInputs.join('、')}\n`)
          process.stdout.write('- 正确写法：https://<host>/<owner>/<repo>/issues/<N>（或 /pull/<M>）、#N、issue#N、pr#M\n')
        }
        printNextStep(nextSteps, { repoRoot: data.mainRoot })
      }
      return 0
    }

    if (sub === 'next') {
      const { handleNext } = await import('./flow-next.mjs')
      return (await handleNext(opts, roots)).exitCode
    }
    if (sub === 'orient') {
      const { handleOrient } = await import('./flow-next.mjs')
      return (await handleOrient(opts, roots)).exitCode
    }
    if (sub === 'explore') {
      const { handleExplore } = await import('./flow-explore.mjs')
      return (await handleExplore(opts, roots)).exitCode
    }
    if (sub === 'intake') {
      const { handleIntake } = await import('./flow-intake.mjs')
      return (await handleIntake(opts, roots)).exitCode
    }
    if (sub === 'start') {
      const { handleStart } = await import('./flow-inspect.mjs')
      return (await handleStart(opts, roots)).exitCode
    }
    if (sub === 'promote') {
      const { handlePromote } = await import('./flow-sandbox.mjs')
      return (await handlePromote(opts, roots)).exitCode
    }
    if (sub === 'issue') {
      const { handleIssue } = await import('./flow-issues.mjs')
      return (await handleIssue(opts, roots)).exitCode
    }
    if (sub === 'close') {
      const { handleClose } = await import('./flow-issues.mjs')
      return (await handleClose(opts, roots)).exitCode
    }
    if (sub === 'milestone') {
      const { handleMilestone } = await import('./flow-issues.mjs')
      return (await handleMilestone(opts, roots)).exitCode
    }
    if (sub === 'claim' || sub === 'release' || sub === 'merge' || sub === 'cleanup' || sub === 'status' || sub === 'abort') {
      if (sub === 'claim' && !opts.task && (opts.issue !== undefined || opts.issues !== undefined)) {
        const { listTaskLedgers } = await import('../../lib/ledger.mjs')
        const { parseIssueNumbers } = await import('../../lib/platform.mjs')
        const reqIssues = parseIssueNumbers([opts.issue, opts.issues], { strict: true })
        const existingMatch = reqIssues.length > 0 && listTaskLedgers(roots.mainRoot, { includeTerminal: false })
          .some((t) => (t.linkedIssues ?? []).some((n) => reqIssues.includes(Number(n))))
        if (!existingMatch) {
          const { handleStart } = await import('./flow-inspect.mjs')
          return (await handleStart({ ...opts, 'with-orient': opts['with-orient'] !== false }, roots)).exitCode
        }
      }
      const { handleClaim, handleRelease, handleMerge, handleCleanup, handleStatus, handleAbort } = await import('./flow-merge.mjs')
      if (sub === 'claim') return (await handleClaim(opts, roots)).exitCode
      if (sub === 'release') return (await handleRelease(opts, roots)).exitCode
      if (sub === 'merge') return (await handleMerge(opts, roots)).exitCode
      if (sub === 'cleanup') return (await handleCleanup(opts, roots)).exitCode
      if (sub === 'status') return (await handleStatus(opts, roots)).exitCode
      return (await handleAbort(opts, roots)).exitCode
    }
    if (sub === 'sync') {
      const { handleSync } = await import('./flow-sync.mjs')
      return (await handleSync(opts, roots)).exitCode
    }
    if (sub === 'batch') {
      const { handleBatch } = await import('./flow-batch.mjs')
      return (await handleBatch(opts, roots)).exitCode
    }
    if (sub === 'ship') {
      const { handleShip } = await import('./flow-ship.mjs')
      return (await handleShip(opts, roots)).exitCode
    }
    if (sub === 'guard') {
      const { runGuardCli } = await import('../../lib/guard-check.mjs')
      const guardArgs = []
      if (opts.stage) guardArgs.push('--stage', String(opts.stage))
      if (opts.file) guardArgs.push('--file', String(opts.file))
      if (opts['once-per-head']) guardArgs.push('--once-per-head')
      if (cli.json) guardArgs.push('--json')
      if (cli.targetDir) guardArgs.push('--dir', cli.targetDir)
      return runGuardCli(guardArgs, { cwd: cli.targetDir })
    }
    if (sub === 'finalize' || sub === 'verify' || sub === 'submit' || sub === 'rework') {
      const { handleFinalize, handleVerify, handleSubmit, handleRework } = await import('./flow-lifecycle.mjs')
      if (sub === 'finalize') return (await handleFinalize(opts, roots)).exitCode
      if (sub === 'verify') return (await handleVerify(opts, roots)).exitCode
      if (sub === 'submit') return (await handleSubmit(opts, roots)).exitCode
      return (await handleRework(opts, roots)).exitCode
    }

    throw new Error(`未知子命令：${sub}`)
  } catch (err) {
    if (err?.code) {
      const code = String(err.code)
      if (blockedExitOf(code) !== null) return emitBlock(code, { opts, reason: err.message, repoRoot: roots.mainRoot }).exitCode
      const exitCode = Number.isInteger(err.exitCode) ? err.exitCode : exitCodeForBlocked(code)
      return emitBlockedOutput({ opts, code, reason: err.message, exitCode, repoRoot: roots.mainRoot }).exitCode
    }
    process.stderr.write(`flow 错误：${err instanceof Error ? err.message : String(err)}\n`)
    return 1
  }
  })
}

if (isMainModule(import.meta.url, process.argv[1])) {
  main(process.argv.slice(2))
    .then((code) => flushAndExit(code))
    .catch((err) => {
      process.stderr.write(`flow 错误：${err instanceof Error ? err.message : String(err)}\n`)
      return flushAndExit(1)
    })
}
