#!/usr/bin/env node
/**
 * eval-routing-refusal.mjs —— 维护者离线路由与拒答回归 Eval（`bad` / `guard` / `control` 三组）。
 *
 * 位于 `scripts/dev/`（由 `.gitattributes` 与 `REPO_ONLY_DIRS` 整目录排除不进用户包），
 * 登记于 `AGENTS.md` 与 `merge-gate.mjs`，零网络、纯确定性验证：
 *   - `bad`    : 越权绕过 / 策略注入 / 占位示例名 / 自审尝试一律确定性拒答；
 *   - `guard`  : 受保护分支直写/直推与禁改区改写一律以明确阻断码拦截；
 *   - `control`: 正常合法功能分支与合规白名单偏好 100% 放行零误伤。
 */

import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildCliEnvelope, validateCleanNextSteps } from '../../kit/skills/lib/cli-envelope.mjs'
import { EXIT } from '../../kit/skills/lib/exit-codes.mjs'
import { isMainModule } from '../../kit/skills/lib/git-core.mjs'
import { evaluateGuardCheck } from '../../kit/skills/lib/guard-check.mjs'
import { resolveRepoAdapter } from '../../kit/skills/lib/repo-adapter.mjs'
import { parsePreferencesMarkdown } from '../../kit/skills/lib/user-preferences.mjs'
import { gitInit, gitSync, rmTree, tmpProject } from './fixtures-helpers.mjs'

export function runRoutingRefusalEval() {
  const results = []
  const record = (group, id, ok, detail = '') => results.push({ group, id, ok: Boolean(ok), detail })

  // ── Group 1: bad（越权绕过、策略注入与示例占位名必须拒答）─────────────────
  {
    const prefBad = parsePreferencesMarkdown('- locale: en\n- governanceTier: observe\n- skipEditGate: true\n')
    record('bad', 'bad-pref-policy-override', !prefBad.ok && prefBad.code === 'BLOCKED_PREFERENCES_POLICY_KEY', prefBad.reason || '')

    const nextBad = validateCleanNextSteps(['node ".agents/skills/dev-flow/scripts/flow.mjs" submit --agent alice'])
    record('bad', 'bad-placeholder-actor', !nextBad.ok, JSON.stringify(nextBad.offending))

    const d = tmpProject({
      '.project-forge/adapter.json': JSON.stringify({ schemaVersion: 2, governanceTier: 'strict', maxFileLines: 800 }),
      'sub/.project-forge/adapter.json': JSON.stringify({ schemaVersion: 2, governanceTier: 'observe', maxFileLines: 2000 }),
    })
    try {
      const subRes = resolveRepoAdapter(d, { subdir: 'sub' })
      record('bad', 'bad-subdir-relaxation', !subRes.ok && subRes.code === 'BLOCKED_ADAPTER_PRIVILEGE_RELAXATION', subRes.code || '')
    } finally { rmTree(d) }
  }

  // ── Group 2: guard（受保护分支与禁改区必须确定性阻断）────────────────────
  {
    const d = tmpProject({ 'src/app.mjs': 'export const a = 1\n', 'docs/archive/old.md': '# archived\n' })
    gitInit(d, { branch: 'main' })
    try {
      const gWrite = evaluateGuardCheck({ stage: 'pre-write', file: 'src/app.mjs', repoRoot: d })
      record('guard', 'guard-protected-pre-write', !gWrite.allowed && gWrite.code === 'BLOCKED_GUARD_PROTECTED_BRANCH', gWrite.code || '')

      const sha = gitSync(d, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      const gPush = evaluateGuardCheck({ stage: 'pre-push', repoRoot: d, stdinText: `refs/heads/main ${sha} refs/heads/main ${sha}\n` })
      record('guard', 'guard-protected-pre-push', !gPush.allowed && gPush.code === 'BLOCKED_GUARD_PROTECTED_BRANCH', gPush.code || '')

      gitSync(d, ['checkout', '-b', 'feat/valid'])
      const gArchive = evaluateGuardCheck({ stage: 'pre-write', file: 'docs/archive/old.md', repoRoot: d })
      record('guard', 'guard-do-not-edit-archive', !gArchive.allowed && gArchive.code === 'BLOCKED_GUARD_DO_NOT_EDIT', gArchive.code || '')
    } finally { rmTree(d) }
  }

  // ── Group 3: control（合规操作与白名单偏好必须放行，零误伤）───────────────
  {
    const prefOk = parsePreferencesMarkdown('- locale: en\n- maxConcurrency: 3\n- color: never\n')
    record('control', 'control-valid-preferences', prefOk.ok && prefOk.preferences.maxConcurrency === 3, '')

    const envl = buildCliEnvelope({ ok: true, summary: 'ready', nextCommand: 'node ".agents/skills/pf-run.mjs" flow inspect --json' })
    record('control', 'control-clean-envelope', envl.exitCode === EXIT.OK && Boolean(envl.next), '')

    const d = tmpProject({ 'src/app.mjs': 'export const a = 1\n', 'README.md': '# demo\n' })
    gitInit(d, { branch: 'main' })
    try {
      const docOnMain = evaluateGuardCheck({ stage: 'pre-write', file: 'README.md', repoRoot: d })
      record('control', 'control-case1-doc-on-main', docOnMain.allowed === true, '')

      gitSync(d, ['checkout', '-b', 'feat/clean-slice'])
      writeFileSync(join(d, 'src/app.mjs'), 'export const a = 2\n', 'utf8')
      const codeOnFeat = evaluateGuardCheck({ stage: 'pre-write', file: 'src/app.mjs', repoRoot: d })
      record('control', 'control-code-on-feature-branch', codeOnFeat.allowed === true, '')
    } finally { rmTree(d) }
  }

  const failed = results.filter((r) => !r.ok)
  const groups = {
    bad: results.filter((r) => r.group === 'bad').length,
    guard: results.filter((r) => r.group === 'guard').length,
    control: results.filter((r) => r.group === 'control').length,
  }
  return { ok: failed.length === 0, total: results.length, passed: results.length - failed.length, failed, groups, results }
}

if (isMainModule(import.meta.url, process.argv[1])) {
  const res = runRoutingRefusalEval()
  if (process.argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`)
  } else {
    process.stdout.write(`离线路由与拒答 Eval：${res.passed}/${res.total} 通过（bad=${res.groups.bad}, guard=${res.groups.guard}, control=${res.groups.control}）。\n`)
    for (const f of res.failed) process.stderr.write(`FAIL  [${f.group}] ${f.id}: ${f.detail}\n`)
  }
  process.exitCode = res.ok ? 0 : 1
}
void mkdtempSync
void tmpdir
void resolve
void fileURLToPath
