#!/usr/bin/env node
/**
 * pf-run.mjs —— 套件内薄路由入口（guard 纯仓态检查 + vendored 研发脚本转发）。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），随 `kit/skills/**` 同步至 `.agents/skills/pf-run.mjs`。
 */

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { EXIT } from './lib/exit-codes.mjs'
import { runGuardCli } from './lib/guard-check.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))

export const VENDORED_SCRIPT_ROUTES = Object.freeze({
  flow: 'dev-flow/scripts/flow.mjs',
  'dev-flow': 'dev-flow/scripts/flow.mjs',
  'doc-plan': 'dev-plan/scripts/doc-plan.mjs',
  'dev-plan': 'dev-plan/scripts/doc-plan.mjs',
  'edit-gate': 'dev-edit/scripts/edit-gate.mjs',
  'dev-edit': 'dev-edit/scripts/edit-gate.mjs',
  'review-pack': 'dev-review/scripts/review-pack.mjs',
  'dev-review': 'dev-review/scripts/review-pack.mjs',
  'govern-audit': 'dev-govern/scripts/govern-audit.mjs',
  'dev-govern': 'dev-govern/scripts/govern-audit.mjs',
  'verify-tools': 'dev-verify-tools/scripts/verify-tools.mjs',
  'dev-verify-tools': 'dev-verify-tools/scripts/verify-tools.mjs',
  iterate: 'dev-iterate/scripts/iterate.mjs',
  'dev-iterate': 'dev-iterate/scripts/iterate.mjs',
  'repo-map': 'dev-explore/scripts/repo-map.mjs',
  'doc-locate': 'dev-explore/scripts/doc-locate.mjs',
})

function readStdinIfPiped(stage) {
  if (stage !== 'pre-push' || process.stdin.isTTY) return ''
  try {
    return readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

export function dispatchPfRun(argv = process.argv.slice(2), { cwd = process.cwd(), env = process.env } = {}) {
  const [cmd, ...rest] = argv
  if (!cmd || cmd === '--help' || cmd === '-h') {
    process.stdout.write([
      '用法：node ".agents/skills/pf-run.mjs" <guard|flow|doc-plan|edit-gate|review-pack|govern-audit|verify-tools|iterate> [参数...]',
      '',
      '示例：',
      '  node ".agents/skills/pf-run.mjs" guard --stage pre-commit --json',
      '  node ".agents/skills/pf-run.mjs" flow status --json',
      '',
    ].join('\n'))
    return EXIT.OK
  }
  if (cmd === 'guard') {
    const stageIdx = rest.findIndex((a) => a === '--stage' || a.startsWith('--stage='))
    const stage = stageIdx >= 0
      ? (rest[stageIdx].startsWith('--stage=') ? rest[stageIdx].slice('--stage='.length) : (rest[stageIdx + 1] ?? ''))
      : ''
    return runGuardCli(rest, { cwd, env, stdinText: readStdinIfPiped(stage) })
  }
  const relScript = VENDORED_SCRIPT_ROUTES[cmd]
  if (!relScript) {
    process.stderr.write(`未知路由目标：${cmd}（可用：guard, ${Object.keys(VENDORED_SCRIPT_ROUTES).join(', ')}）\n`)
    return EXIT.USAGE
  }
  const absScript = join(HERE, relScript)
  if (!existsSync(absScript)) {
    process.stderr.write(`未找到目标脚本：${relScript}\n`)
    return EXIT.ACTION
  }
  const res = spawnSync(process.execPath, [absScript, ...rest], { cwd, env, stdio: 'inherit', windowsHide: true })
  return res.status ?? EXIT.ACTION
}

const isEntry = process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])
if (isEntry) {
  process.exitCode = dispatchPfRun(process.argv.slice(2))
}
