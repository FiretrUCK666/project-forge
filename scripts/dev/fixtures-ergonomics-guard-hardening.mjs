/**
 * fixtures-ergonomics-guard-hardening.mjs —— flow ship、adopt-dirty 回滚、plan-only 净度与审批、
 * 停滞熔断全链路、critique-pass 业务决策上下文装配、远端 CAS 租约抢占与护栏边界的正反双向断言。
 */

import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { critiqueTextFingerprint } from '../../kit/skills/lib/critique-rounds.mjs'
import { recordAuthGrant } from '../../kit/skills/lib/doc-approval.mjs'
import { EXIT } from '../../kit/skills/lib/exit-codes.mjs'
import { resolveRepoRoots } from '../../kit/skills/lib/git.mjs'
import { evaluateGuardCheck } from '../../kit/skills/lib/guard-check.mjs'
import { readTaskLedger, writeTaskLedger } from '../../kit/skills/lib/ledger.mjs'
import { createLocalIssue } from '../../kit/skills/lib/local-issues.mjs'
import { verifyBusinessDecisionsAgainstContext } from '../../kit/skills/lib/pending-decisions.mjs'
import { evaluateStagnationState } from '../../kit/skills/lib/review-stagnation.mjs'
import { appendPreInitNote } from '../../kit/skills/lib/session-state.mjs'
import { runEditGate } from '../../kit/skills/dev-edit/scripts/edit-gate.mjs'
import { handleStart } from '../../kit/skills/dev-flow/scripts/flow-inspect.mjs'
import { readGitClaimLease } from '../../kit/skills/dev-flow/scripts/flow-merge-claim.mjs'
import { evaluatePlanOnlyDeliveryDiff } from '../../kit/skills/dev-flow/scripts/flow-start-ergonomics.mjs'
import { assessStructuralGate } from '../../kit/skills/dev-review/scripts/review-gates.mjs'
import { handleOverride, handleRecord } from '../../kit/skills/dev-review/scripts/review-ledger.mjs'
import { installGitHooks } from '../lib/equip-bootstrap.mjs'
import { gitCommitFast, gitInit, gitSync, issueTokenFor, rmTree, runAbsAsync, seedExploredFor, tmpProject } from './fixtures-helpers.mjs'

async function captureIo(fn) {
  const origOut = process.stdout.write
  const origErr = process.stderr.write
  let out = ''
  let err = ''
  process.stdout.write = (c) => { out += typeof c === 'string' ? c : Buffer.from(c).toString('utf8'); return true }
  process.stderr.write = (c) => { err += typeof c === 'string' ? c : Buffer.from(c).toString('utf8'); return true }
  try {
    const res = await fn()
    return { res, out, err }
  } finally {
    process.stdout.write = origOut
    process.stderr.write = origErr
  }
}

function makeAgents(extra = '') {
  return [
    '# demo',
    '',
    '## Dev Profile',
    '',
    '```yaml',
    'quick-test: node -e "process.exit(0)"',
    'full-test: node -e "process.exit(0)"',
    'smoke-verify: node -e "process.exit(0)"',
    'merge-gate: node -e "process.exit(0)"',
    'high-risk: src/core/',
    'do-not-edit: docs/archive/, docs/release-notes/',
    ...(extra ? [extra] : []),
    '```',
    '',
  ].join('\n')
}

function makeAuditCleanSpec({
  title = 'Ergonomics Plan',
  status = 'approved',
  approved = true,
  issue = null,
  taskId = 'plan-t1',
  owner = 'planner-a',
  critique = 'passed (reviewer=critic-1, round=1, sha=placeholder)',
  kind = 'spec',
  extraSections = '',
} = {}) {
  const draft = [
    '---',
    ...(kind !== null ? [`kind: ${kind}`] : []),
    `title: "${title}"`,
    `status: ${status}`,
    'tier: L3',
    'created: 2026-12-02',
    'updated: 2026-12-02',
    `issue: ${issue ?? 'null'}`,
    `task_id: ${taskId}`,
    `owner: ${owner}`,
    `approved: ${approved}`,
    'implemented: false',
    `plan_critique: "${critique}"`,
    'related_prd: null',
    'related_todo: null',
    '---',
    '',
    `# SPEC: ${title}`,
    '',
    '## 要解决的问题',
    '- 为 `src/app.mjs` 补齐稳定契约并验证退出码 `0`。',
    '',
    '## 本期不做',
    '- 不改动 `docs/archive/` 历史文档。',
    '',
    '## 验收标准',
    '- [ ] C1: `src/app.mjs` 在 `node -e "process.exit(0)"` 下返回退出码 `0`。',
    ...(extraSections ? ['', extraSections] : []),
    '',
  ].join('\n')
  if (!critique.includes('sha=placeholder')) return draft
  const realSha = critiqueTextFingerprint(draft)
  return draft.replace('sha=placeholder', `sha=${realSha}`)
}

export function registerErgonomicsGuardHardeningCases(cases) {
  cases.push(['[GuardHardening-1] flow ship --delivery plan-only 走 finalize 净度闭环与 --json 失败结构化输出', async () => {
    const dir = tmpProject({
      'AGENTS.md': makeAgents(),
      'src/app.mjs': 'export const ok = 1\n',
      'test.mjs': 'import { ok } from "./src/app.mjs"; if (ok !== 1) process.exit(1)\n',
    })
    writeFileSync(join(dir, 'AGENTS.md'), makeAgents().replace(/node -e "process\.exit\(0\)"/g, 'node test.mjs'), 'utf8')
    try {
      gitInit(dir, { branch: 'main' })
      gitSync(dir, ['config', 'user.name', 'Test User'])
      gitSync(dir, ['config', 'user.email', 'test@example.com'])

      // 1. plan-only 混入业务源码 -> flow ship --json 必须在 finalize 阶段阻断（零提前 commit）且输出可解析 JSON
      const poStart = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'ship-po-1', '--case', '4', '--delivery', 'plan-only', '--agent', 'planner-a',
        '--no-issue', '--reason', '测试 plan-only flow ship', '--json',
      ], { cwd: dir })
      if (poStart.status !== 0) return `plan-only start 失败：${poStart.stderr || poStart.stdout}`
      await seedExploredFor(dir, 'ship-po-1')
      const poWt = join(dir, JSON.parse(poStart.stdout).worktreePath)
      const headBefore = gitSync(poWt, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      mkdirSync(join(poWt, 'docs/specs'), { recursive: true })
      const specRel = 'docs/specs/261202-ship-po-1-spec.md'
      writeFileSync(join(poWt, specRel), makeAuditCleanSpec({ title: 'Ship Plan Only', taskId: 'ship-po-1' }), 'utf8')
      writeFileSync(join(poWt, 'src/leak.mjs'), 'export const leak = true\n', 'utf8')

      const badPoShip = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'ship', '--task', 'ship-po-1', '--agent', 'planner-a', '--mode', 'gate', '--json',
      ], { cwd: poWt })
      const headAfterBadPo = gitSync(poWt, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      if (badPoShip.status === 0 || headAfterBadPo !== headBefore) {
        return `plan-only 混入源码时 flow ship 误放行或提前 commit：exit=${badPoShip.status} headMoved=${headAfterBadPo !== headBefore}`
      }
      let badPoJson
      try { badPoJson = JSON.parse(badPoShip.stdout) } catch { return `plan-only flow ship --json 失败未输出可解析 JSON：stdout=${JSON.stringify(badPoShip.stdout)}` }
      if (!badPoJson.blocked || badPoJson.failedStage !== 'finalize' || badPoJson.code !== 'BLOCKED_PLAN_ONLY_CONTAMINATED_DIFF') {
        return `plan-only flow ship --json 失败结构错误：${JSON.stringify(badPoJson)}`
      }

      // 2. 清理污染文件后重跑 flow ship --json -> finalize + commit + 6D 回执 + submit 全通（绝不死锁 BLOCKED_NOT_FINALIZED）
      rmSync(join(poWt, 'src/leak.mjs'))
      const okPoShip = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'ship', '--task', 'ship-po-1', '--agent', 'planner-a', '--mode', 'gate',
        '--e2e-evidence', 'node test.mjs exited 0 and verified plan-only spec purity', '--json',
      ], { cwd: poWt })
      if (okPoShip.status !== 0) return `纯净 plan-only flow ship 失败：${okPoShip.stderr || okPoShip.stdout}`
      const okPoJson = JSON.parse(okPoShip.stdout)
      const poLedger = readTaskLedger(dir, 'ship-po-1')
      if (!okPoJson.committed || !okPoJson.stepsExecuted?.includes('finalize') || !poLedger?.finalized || poLedger.finalizedHead !== okPoJson.headSha) {
        return `plan-only flow ship 未走 finalize 或未同步 finalizedHead：out=${JSON.stringify(okPoJson)} ledger=${JSON.stringify({ fin: poLedger?.finalized, finHead: poLedger?.finalizedHead })}`
      }

      // 3. 普通 Case 2 verify 失败时 flow ship --json 也必须输出非空可解析 JSON
      const c2Start = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'ship-fail-json', '--case', '2', '--agent', 'impl-ship-j', '--no-issue', '--reason', '测试 verify 失败 JSON 输出', '--json',
      ], { cwd: dir })
      if (c2Start.status !== 0) return `c2 start 失败：${c2Start.stderr}`
      const c2Wt = join(dir, JSON.parse(c2Start.stdout).worktreePath)
      writeFileSync(join(c2Wt, 'src/app.mjs'), 'export const ok = 99\n', 'utf8')
      const badVerifyShip = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'ship', '--task', 'ship-fail-json', '--agent', 'impl-ship-j', '--mode', 'full', '--json',
      ], { cwd: c2Wt })
      if (badVerifyShip.status === 0) return 'verify 失败时 flow ship 竟返回 0'
      let badVerifyJson
      try { badVerifyJson = JSON.parse(badVerifyShip.stdout) } catch { return `verify 失败时 flow ship --json 输出空或非 JSON：${JSON.stringify(badVerifyShip.stdout)}` }
      if (!badVerifyJson.blocked || badVerifyJson.failedStage !== 'verify:full' || !Array.isArray(badVerifyJson.stepsExecuted)) {
        return `verify 失败 JSON 缺 failedStage/stepsExecuted：${JSON.stringify(badVerifyJson)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[GuardHardening-2] --adopt-dirty 干净主仓前置阻断与哈希失配全资源回滚后可立即重试（Tier2 + Sandbox）', async () => {
    const dir = tmpProject({ 'AGENTS.md': makeAgents(), 'src/a.mjs': 'export const v = 1\n' })
    try {
      gitInit(dir, { branch: 'main' })
      const roots = await resolveRepoRoots(dir)

      // 1. 干净主仓 Tier 2 & Sandbox 传入 --adopt-dirty -> 前置阻断，零占位账本/工作树/分支
      for (const [taskId, isSandbox] of [['adopt-clean-t2', false], ['adopt-clean-sb', true]]) {
        const res = await captureIo(() => handleStart({
          task: taskId, case: '2', agent: 'impl-adp', 'no-issue': true, reason: '测试干净主仓 adopt-dirty',
          'adopt-dirty': true, ...(isSandbox ? { sandbox: true } : {}), json: true,
        }, roots))
        const parsed = JSON.parse(res.out)
        const wtRel = isSandbox ? `.worktrees/sandbox-${taskId}` : `.worktrees/impl-${taskId}`
        if (res.res.exitCode !== EXIT.FACT || parsed.code !== 'BLOCKED_ADOPT_DIRTY_NO_CHANGES') {
          return `${taskId} 干净主仓未前置阻断：${JSON.stringify({ exit: res.res.exitCode, out: res.out })}`
        }
        if (readTaskLedger(dir, taskId) || existsSync(join(dir, wtRel))) {
          return `${taskId} 前置阻断后仍泄漏账本或工作树`
        }
      }

      // 2. 脏主仓 + 哈希失配故障注入（Tier 2 与 Sandbox）-> 全资源回滚且可立即重试成功
      for (const [taskId, isSandbox] of [['adopt-retry-t2', false], ['adopt-retry-sb', true]]) {
        writeFileSync(join(dir, 'src/a.mjs'), `export const v = '${taskId}'\n`, 'utf8')
        let capturedSnap = null
        const failRes = await captureIo(() => handleStart({
          task: taskId, case: '2', agent: 'impl-adp', 'no-issue': true, reason: '测试哈希失配回滚',
          'adopt-dirty': true, ...(isSandbox ? { sandbox: true } : {}), json: true,
          _onBeforeAdoptVerify: ({ targetRoot, snapshot }) => {
            capturedSnap = snapshot.zipPath
            writeFileSync(join(targetRoot, 'src/a.mjs'), 'CORRUPTED_BYTES\n', 'utf8')
          },
        }, roots))
        const failJson = JSON.parse(failRes.out)
        const wtRel = isSandbox ? `.worktrees/sandbox-${taskId}` : `.worktrees/impl-${taskId}`
        const branchName = isSandbox ? `sandbox/${taskId}` : `fix/${taskId}`
        if (failRes.res.exitCode !== EXIT.FACT || failJson.code !== 'BLOCKED_ADOPT_DIRTY_HASH_MISMATCH') {
          return `${taskId} 哈希失配未阻断：${failRes.out}`
        }
        if (readFileSync(join(dir, 'src/a.mjs'), 'utf8') !== `export const v = '${taskId}'\n`) {
          return `${taskId} 哈希失配后误复位了主仓源码！`
        }
        if (!capturedSnap || !existsSync(capturedSnap)) {
          return `${taskId} 哈希失配后未保留仓外快照：${capturedSnap}`
        }
        if (readTaskLedger(dir, taskId) || existsSync(join(dir, wtRel))) {
          return `${taskId} 哈希失配后遗留僵尸账本或工作树！`
        }
        const brCheck = gitSync(dir, ['show-ref', '--verify', '--quiet', `refs/heads/${branchName}`])
        if (brCheck.status === 0) return `${taskId} 哈希失配后未清理新建分支 ${branchName}`
        if (!isSandbox && await readGitClaimLease(dir, taskId)) {
          return `${taskId} 哈希失配后未回滚 Git CAS 租约`
        }

        // 立即重试同 taskId 必须直接成功
        const retryRes = await captureIo(() => handleStart({
          task: taskId, case: '2', agent: 'impl-adp', 'no-issue': true, reason: '测试回滚后立即重试',
          'adopt-dirty': true, ...(isSandbox ? { sandbox: true } : {}), json: true,
        }, roots))
        if (retryRes.res.exitCode !== EXIT.OK) {
          return `${taskId} 回滚后立即重试失败：${retryRes.err || retryRes.out}`
        }
        if (!existsSync(join(dir, wtRel)) || readFileSync(join(dir, wtRel, 'src/a.mjs'), 'utf8') !== `export const v = '${taskId}'\n`) {
          return `${taskId} 重试后未无损迁入脏文件`
        }
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[GuardHardening-3] plan-only 堵死空 diff、失败 diff、裸 YAML skipped、错缺 kind 与未过 auditDoc 绕过', async () => {
    const dir = tmpProject({ 'AGENTS.md': makeAgents(), 'src/app.mjs': 'export const ok = 1\n' })
    try {
      gitInit(dir, { branch: 'main' })
      const baseSha = gitSync(dir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()

      // 1. 0 文件空 diff -> BLOCKED_PLAN_ONLY_EMPTY_DIFF
      const emptyRes = await evaluatePlanOnlyDeliveryDiff({ repoRoot: dir, baseSha, headSha: 'HEAD' })
      if (!emptyRes.blocked || emptyRes.code !== 'BLOCKED_PLAN_ONLY_EMPTY_DIFF') {
        return `空 diff 未阻断 BLOCKED_PLAN_ONLY_EMPTY_DIFF：${JSON.stringify(emptyRes)}`
      }
      // 2. 非法 baseSha (!diffRes.ok) -> BLOCKED_PLAN_ONLY_DIFF_FAILED
      const badDiff = await evaluatePlanOnlyDeliveryDiff({ repoRoot: dir, baseSha: 'deadbeef00000000000000000000000000000000', headSha: 'HEAD' })
      if (!badDiff.blocked || badDiff.code !== 'BLOCKED_PLAN_ONLY_DIFF_FAILED') {
        return `非法 baseSha 未阻断 BLOCKED_PLAN_ONLY_DIFF_FAILED：${JSON.stringify(badDiff)}`
      }

      mkdirSync(join(dir, 'docs/specs'), { recursive: true })
      const specPath = join(dir, 'docs/specs/261202-plan-gate-spec.md')

      // 3. 裸写 YAML approved: true + plan_critique: skipped（无账本 skipApproved）-> 必拦
      writeFileSync(specPath, makeAuditCleanSpec({
        title: 'Bypass Skip', taskId: 'plan-skip',
        critique: 'skipped (reason=arbitrary bypass without ledger record)',
      }), 'utf8')
      const bareSkip = await evaluatePlanOnlyDeliveryDiff({ repoRoot: dir, mainRoot: dir, baseSha, headSha: 'HEAD' })
      if (!bareSkip.blocked || bareSkip.code !== 'BLOCKED_PLAN_ONLY_DOC_UNREADY') {
        return `裸 YAML skipped 竟绕过 plan-only 门禁：${JSON.stringify(bareSkip)}`
      }

      // 4. docs/specs/ 错填 kind: note 或缺 kind -> 必拦
      for (const badKind of ['note', null]) {
        writeFileSync(specPath, makeAuditCleanSpec({ title: 'Bad Kind', taskId: 'plan-kind', kind: badKind }), 'utf8')
        const kindRes = await evaluatePlanOnlyDeliveryDiff({ repoRoot: dir, mainRoot: dir, baseSha, headSha: 'HEAD' })
        if (!kindRes.blocked || kindRes.code !== 'BLOCKED_PLAN_ONLY_DOC_UNREADY') {
          return `错/缺 kind (${String(badKind)}) 竟绕过 plan-only 门禁：${JSON.stringify(kindRes)}`
        }
      }

      // 5. 含未消解待拍板事项（auditDoc 不通过）即使 SHA 合法 -> 必拦
      writeFileSync(specPath, makeAuditCleanSpec({
        title: 'Audit Fail', taskId: 'plan-audit',
        extraSections: '## 待拍板事项\n- 计费周期是否按年？建议：按年',
      }), 'utf8')
      const auditFail = await evaluatePlanOnlyDeliveryDiff({ repoRoot: dir, mainRoot: dir, baseSha, headSha: 'HEAD' })
      if (!auditFail.blocked || auditFail.code !== 'BLOCKED_PLAN_ONLY_DOC_UNREADY') {
        return `未过 auditDoc 的 SPEC 竟绕过 plan-only 门禁：${JSON.stringify(auditFail)}`
      }

      // 6. 正例：合法 auditDoc 通过 + approved + 真实 passed SHA -> 放行
      writeFileSync(specPath, makeAuditCleanSpec({ title: 'Valid Plan', taskId: 'plan-ok' }), 'utf8')
      const okRes = await evaluatePlanOnlyDeliveryDiff({ repoRoot: dir, mainRoot: dir, baseSha, headSha: 'HEAD' })
      if (!okRes.ok || okRes.blocked || okRes.verifiedPlanDocs !== 1) {
        return `合法 approved SPEC 被误拦：${JSON.stringify(okRes)}`
      }

      // 7. 反例：未提交 git mv 将非规划源码移入 docs/specs/ -> 必须通过 stRes.entries[].oldFile 拦住污染
      gitSync(dir, ['mv', 'src/app.mjs', 'docs/specs/261202-renamed-src.md'])
      const mvContaminated = await evaluatePlanOnlyDeliveryDiff({ repoRoot: dir, mainRoot: dir, baseSha, headSha: 'HEAD' })
      if (!mvContaminated.blocked || mvContaminated.code !== 'BLOCKED_PLAN_ONLY_CONTAMINATED_DIFF'
        || !mvContaminated.contaminated?.includes('src/app.mjs')) {
        return `未提交 git mv 的 oldFile 未被 plan-only 拦截：${JSON.stringify(mvContaminated)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[GuardHardening-4] errorCount=null 不误降与 review-pack record R1->R2(exit 3)->reset->R3(exit 4) 端到端', async () => {
    // 1. 单元反例：errorCount=null / '' / undefined 不得被 Number(...) 强转为 0
    const s1 = evaluateStagnationState(null, { gateId: 'tests', primaryFile: 'src/a.mjs', errorSig: 'TypeError boom', errorCount: 3, diffSha: 'd1', round: 1 })
    for (const missingCount of [null, undefined, '']) {
      const s2 = evaluateStagnationState(s1.state, { gateId: 'tests', primaryFile: 'src/a.mjs', errorSig: 'TypeError boom', errorCount: missingCount, diffSha: 'd2', round: 2 })
      if (s2.errorCountDecreased || !s2.stagnated || s2.code !== 'BLOCKED_STAGNATION_MELTDOWN' || s2.exitCode !== EXIT.FACT) {
        return `errorCount=${JSON.stringify(missingCount)} 被误算成错误数下降或未熔断：${JSON.stringify(s2)}`
      }
    }

    // 2. 端到端 review-pack record R1 -> R2 (exit 3) -> override --reset-stagnation -> R3 (exit 4)
    const dir = tmpProject({ 'AGENTS.md': makeAgents(), 'src/app.mjs': 'export const a = 1\n' })
    try {
      gitInit(dir, { branch: 'main' })
      const roots = await resolveRepoRoots(dir)
      const st = await captureIo(() => handleStart({
        task: 'stag-e2e', case: '2', agent: 'impl-stag', 'no-issue': true, reason: '测试停滞熔断全链路', json: true,
      }, roots))
      if (st.res.exitCode !== 0) return `start 失败：${st.err || st.out}`
      const wt = join(dir, JSON.parse(st.out).worktreePath)

      writeFileSync(join(wt, 'src/app.mjs'), 'export const a = 2\n', 'utf8')
      gitCommitFast(wt, 'fix: r1', { updateOnly: true })
      const t1 = await issueTokenFor(dir, 'stag-e2e', 1)
      const r1 = await captureIo(() => handleRecord({
        task: 'stag-e2e', round: '1', verdict: 'changes', evidence: 'ran tests exit=1',
        'reviewer-id': 'rev-1', 'review-token': t1, 'must-fix': ['C1: src/app.mjs:10 TypeError: null ref'], json: true,
      }, roots))
      if (r1.res !== EXIT.OK) return `R1 应返回 exit 0，收到 ${r1.res}: ${r1.err}`

      // R2: 同逻辑错误（行号偏移 10 -> 25）-> 必触发 exit 3 BLOCKED_STAGNATION_MELTDOWN
      writeFileSync(join(wt, 'src/app.mjs'), 'export const a = 3\n', 'utf8')
      gitCommitFast(wt, 'fix: r2', { updateOnly: true })
      const t2 = await issueTokenFor(dir, 'stag-e2e', 2)
      const r2 = await captureIo(() => handleRecord({
        task: 'stag-e2e', round: '2', verdict: 'changes', evidence: 'ran tests exit=1',
        'reviewer-id': 'rev-2', 'review-token': t2, 'must-fix': ['C1: src/app.mjs:25 TypeError: null ref'], json: true,
      }, roots))
      const r2Json = JSON.parse(r2.out)
      if (r2.res !== EXIT.FACT || r2Json.code !== 'BLOCKED_STAGNATION_MELTDOWN' || !String(r2Json.nextStep ?? '').includes('--reset-stagnation --hypothesis')) {
        return `R2 未触发 exit 3 BLOCKED_STAGNATION_MELTDOWN 或缺少重置指引：exit=${r2.res} out=${r2.out}`
      }

      // 合法单次新假设重置 -> exit 0
      const rst = await captureIo(() => handleOverride({
        task: 'stag-e2e', 'reset-stagnation': true, hypothesis: 'Replace raw lookup with defensive guard in app.mjs', json: true,
      }, roots))
      if (rst.res !== EXIT.OK) return `override --reset-stagnation 失败：exit=${rst.res} err=${rst.err}`

      // R3 仍未收敛 -> exit 4 BLOCKED_STAGNATION_WAITING_HUMAN（零绕过 nextStep）
      writeFileSync(join(wt, 'src/app.mjs'), 'export const a = 4\n', 'utf8')
      gitCommitFast(wt, 'fix: r3', { updateOnly: true })
      const t3 = await issueTokenFor(dir, 'stag-e2e', 3)
      const r3 = await captureIo(() => handleRecord({
        task: 'stag-e2e', round: '3', verdict: 'changes', evidence: 'ran tests exit=1',
        'reviewer-id': 'rev-3', 'review-token': t3, 'must-fix': ['C1: src/app.mjs:25 TypeError: null ref'], json: true,
      }, roots))
      const r3Json = JSON.parse(r3.out)
      if (r3.res !== EXIT.HUMAN || r3Json.status !== 'BLOCKED_STAGNATION_WAITING_HUMAN' || r3Json.nextStep) {
        return `R3 未转 exit 4 BLOCKED_STAGNATION_WAITING_HUMAN（零绕过 nextStep）：exit=${r3.res} out=${r3.out}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[GuardHardening-5] doc-plan critique-pass CLI 自动装配 Issue/preInit/authGrant 与堵死空上下文 #999 绕过', async () => {
    const dir = tmpProject({ 'AGENTS.md': makeAgents(), 'src/app.mjs': 'export const ok = 1\n' })
    try {
      gitInit(dir, { branch: 'main' })
      // 1. 单元反例：空上下文写 #999 绝不得放行
      const fakeTable = '| 决策 | 结论 | kind | 依据 |\n| --- | --- | --- | --- |\n| 计费周期 | 改为按年扣费 | business | #999 |\n'
      const fakeBypass = verifyBusinessDecisionsAgainstContext({ docText: fakeTable, issueBody: '', preInitOpenQuestions: [], authGrant: null })
      if (!fakeBypass.blocked || fakeBypass.code !== 'BLOCKED_UNVERIFIED_BUSINESS_DECISION') {
        return `空上下文写 #999 竟绕过反核：${JSON.stringify(fakeBypass)}`
      }

      // 2. CLI 反例：无任何 Issue/preInit/authGrant 来源时，写伪造 #999 被 doc-plan critique-pass 拦截
      mkdirSync(join(dir, 'docs/specs'), { recursive: true })
      const badRel = 'docs/specs/261202-biz-fake-spec.md'
      writeFileSync(join(dir, badRel), makeAuditCleanSpec({
        title: 'Biz Fake', status: 'draft', approved: false, taskId: 'biz-fake', critique: 'pending',
        extraSections: `## 决策表\n\n${fakeTable}`,
      }), 'utf8')
      const badCli = await runAbsAsync('kit/skills/dev-plan/scripts/doc-plan.mjs', [
        'critique-pass', '--file', badRel, '--reviewer', 'critic-biz', '--task', 'biz-fake', '--json',
      ], { cwd: dir })
      if (badCli.status === 0 || !`${badCli.stdout}\n${badCli.stderr}`.includes('BLOCKED_UNVERIFIED_BUSINESS_DECISION')) {
        return `伪造 #999 未被 doc-plan critique-pass 阻断：status=${badCli.status} out=${badCli.stdout} err=${badCli.stderr}`
      }

      // 3. CLI 正例：自动装配本地 Issue + 账本 issueContext + preInit 已消解记录 + authGrant 后合法 business 决策放行
      const roots = await resolveRepoRoots(dir)
      const locIss = await createLocalIssue({
        mainRoot: dir, gitDir: roots.gitDir, title: '计费周期调整', body: '产品已确认：默认计费周期改为按年扣费。',
      })
      const issNum = locIss.number
      appendPreInitNote(dir, {
        topic: 'biz-real', open: ['导出数据脱敏规则'], resolve: ['导出数据脱敏规则'], decision: '保留手机号后四位',
      })
      const okRel = `docs/specs/261202-issue${issNum}-biz-real-spec.md`
      recordAuthGrant(dir, {
        docRel: okRel, taskId: 'biz-real', mode: 'platform-oob', oobRef: 'gh-comment#8899', issuedBy: 'maintainer',
      })
      writeTaskLedger(dir, {
        taskId: 'biz-real', slug: 'biz-real', specFile: okRel, linkedIssues: [issNum],
        issueContext: [{ number: issNum, title: '退款窗口确认', body: '支持 7 天无理由退款', fetched: true }],
      })
      const realTable = [
        '## 决策表',
        '',
        '| 决策 | 结论 | kind | 依据 |',
        '| --- | --- | --- | --- |',
        `| 默认计费周期 | 改为按年扣费 | business | Issue #${issNum} |`,
        `| 退款窗口 | 支持 7 天无理由退款 | business | Issue #${issNum} |`,
        '| 导出数据脱敏规则 | 保留手机号后四位 | business | preInit 已定 |',
        '| 审批流降级 | 允许外部审批放行 | business | gh-comment#8899 |',
        '| 内部缓存 | Map LRU | technical | 性能优化 |',
      ].join('\n')
      writeFileSync(join(dir, okRel), makeAuditCleanSpec({
        title: 'Biz Real', status: 'draft', approved: false, issue: issNum, taskId: 'biz-real',
        critique: 'pending', extraSections: realTable,
      }), 'utf8')
      const okCli = await runAbsAsync('kit/skills/dev-plan/scripts/doc-plan.mjs', [
        'critique-pass', '--file', okRel, '--reviewer', 'critic-biz', '--task', 'biz-real', '--topic', 'biz-real', '--json',
      ], { cwd: dir })
      if (okCli.status !== 0) {
        return `有真实授权来源的 business 决策在 doc-plan critique-pass 被误拦：status=${okCli.status} out=${okCli.stdout} err=${okCli.stderr}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[GuardHardening-6] 本地 bare remote 双人并发 CAS 抢占、Step 5 建树失败回滚与 plan-only 豁免', async () => {
    const bareDir = tmpProject({})
    const seedDir = tmpProject({ 'AGENTS.md': makeAgents(), 'src/app.mjs': 'export const ok = 1\n' })
    const parentClones = tmpProject({})
    const cloneA = join(parentClones, 'clone-a')
    const cloneB = join(parentClones, 'clone-b')
    try {
      gitSync(bareDir, ['init', '--bare', '-b', 'main'])
      gitInit(seedDir, { branch: 'main', name: 'Alice', email: 'alice@example.com' })
      gitSync(seedDir, ['remote', 'add', 'origin', bareDir])
      gitSync(seedDir, ['push', '-u', 'origin', 'main'])

      gitSync(parentClones, ['clone', bareDir, cloneA])
      gitSync(parentClones, ['clone', bareDir, cloneB])
      for (const [c, nm, em] of [[cloneA, 'Alice', 'alice@example.com'], [cloneB, 'Bob', 'bob@example.com']]) {
        gitSync(c, ['config', 'user.name', nm])
        gitSync(c, ['config', 'user.email', em])
      }

      // 1. cloneA 抢先 start -> 远端 refs/pf/claims/cas-shared 落盘；cloneB 抢同任务必被 BLOCKED_ISSUE_ALREADY_CLAIMED 拦截
      const startA = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'cas-shared', '--case', '2', '--agent', 'alice', '--clone-choice', 'standalone',
        '--no-issue', '--reason', '测试双人远端 CAS 抢占', '--json',
      ], { cwd: cloneA })
      if (startA.status !== 0) return `cloneA start 失败：${startA.stderr || startA.stdout}`
      const remoteRefA = gitSync(bareDir, ['show-ref', 'refs/pf/claims/cas-shared'], { encoding: 'utf8' })
      if (remoteRefA.status !== 0 || !remoteRefA.stdout.trim()) {
        return `cloneA 未推送远端 CAS 租约到 bare remote：${remoteRefA.stdout} ${remoteRefA.stderr}`
      }
      const startB = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'cas-shared', '--case', '2', '--agent', 'bob', '--clone-choice', 'standalone',
        '--no-issue', '--reason', '测试双人远端 CAS 冲突', '--json',
      ], { cwd: cloneB })
      if (startB.status !== EXIT.FACT || !`${startB.stdout}\n${startB.stderr}`.includes('BLOCKED_ISSUE_ALREADY_CLAIMED')) {
        return `cloneB 未被远端 CAS 租约阻断：status=${startB.status} out=${startB.stdout} err=${startB.stderr}`
      }

      // 2. Step 5 建树失败（哈希失配回滚路径）必须同步回滚远端 bare remote CAS 租约，随后 cloneB 可立即认领
      writeFileSync(join(cloneA, 'src/app.mjs'), 'export const ok = 999\n', 'utf8')
      const rootsA = await resolveRepoRoots(cloneA)
      const failRollback = await captureIo(() => handleStart({
        task: 'cas-rb', case: '2', agent: 'alice', 'no-issue': true, reason: '测试远端租约回滚',
        'adopt-dirty': true, json: true,
        _onBeforeAdoptVerify: ({ targetRoot }) => {
          writeFileSync(join(targetRoot, 'src/app.mjs'), 'BROKEN\n', 'utf8')
        },
      }, rootsA))
      if (failRollback.res.exitCode !== EXIT.FACT) return `预期哈希失配失败，收到 ${failRollback.res.exitCode}`
      const remoteAfterRb = gitSync(bareDir, ['show-ref', 'refs/pf/claims/cas-rb'], { encoding: 'utf8' })
      if (remoteAfterRb.status === 0 && remoteAfterRb.stdout.trim()) {
        return `Step 5 失败后远端 bare remote 仍遗留僵尸租约：${remoteAfterRb.stdout}`
      }
      gitSync(cloneA, ['checkout', '--', 'src/app.mjs'])
      const claimB = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'cas-rb', '--case', '2', '--agent', 'bob', '--no-issue',
        '--reason', '测试远端 CAS 租约回滚后 cloneB 在 bare remote 接手启动 exit=0', '--json',
      ], { cwd: cloneB })
      if (claimB.status !== 0) return `远端租约回滚后 cloneB 仍无法接手：${claimB.stderr || claimB.stdout}`

      // 3. --delivery plan-only 不应抢占实施 CAS 租约
      const poStart = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'cas-planonly', '--case', '4', '--delivery', 'plan-only', '--agent', 'alice',
        '--no-issue', '--reason', '测试 plan-only 不抢实施租约', '--json',
      ], { cwd: cloneA })
      if (poStart.status !== 0) return `plan-only start 失败：${poStart.stderr || poStart.stdout}`
      const remotePoRef = gitSync(bareDir, ['show-ref', 'refs/pf/claims/cas-planonly'], { encoding: 'utf8' })
      if (remotePoRef.status === 0 && remotePoRef.stdout.trim()) {
        return `explicit plan-only 误抢占实施 CAS 租约：${remotePoRef.stdout}`
      }
      return true
    } finally {
      rmTree(parentClones); rmTree(seedDir); rmTree(bareDir)
    }
  }])

  cases.push(['[GuardHardening-7] pre-commit 空格路径、guard -u/AM/oldFile、host-worktree 切分支与三处统一 maxFileLines', async () => {
    const dir = tmpProject({
      'AGENTS.md': makeAgents(),
      '.project-forge/adapter.json': JSON.stringify({
        schemaVersion: 1,
        scopes: [{ dir: 'apps/web', maxFileLines: 120 }],
      }, null, 2),
      'src/a.mjs': 'export const a = 1\n',
      'apps/web/big.mjs': `${Array.from({ length: 150 }, (_, i) => `export const v${i} = ${i}`).join('\n')}\n`,
      'docs/archive/old.md': '# Old Archive\n',
      'docs/release-notes/v1.0.0.md': '# v1.0.0\n',
    })
    const hostWtParent = tmpProject({})
    const hostWtDetached = join(hostWtParent, 'detached-host-wt')
    try {
      gitInit(dir, { branch: 'main' })
      installGitHooks(dir)
      gitCommitFast(dir, 'chore: install githooks')
      const postHookStatus = gitSync(dir, ['status', '--porcelain'], { encoding: 'utf8' }).stdout.trim()
      if (postHookStatus !== '') {
        return `gitCommitFast 提交可执行钩子后工作树未保持干净：${postHookStatus}`
      }
      if (process.platform !== 'win32') {
        const hookTree = gitSync(dir, ['ls-tree', 'HEAD', '.githooks/pre-commit'], { encoding: 'utf8' }).stdout.trim()
        if (!hookTree.startsWith('100755 ')) {
          return `非 Windows 平台 fast-commit 未保留 .githooks/pre-commit 100755 模式：${hookTree}`
        }
        chmodSync(join(dir, 'src/a.mjs'), 0o755)
        gitCommitFast(dir, 'chore: chmod exec bit')
        const postChmodStatus = gitSync(dir, ['status', '--porcelain'], { encoding: 'utf8' }).stdout.trim()
        const aTree = gitSync(dir, ['ls-tree', 'HEAD', 'src/a.mjs'], { encoding: 'utf8' }).stdout.trim()
        if (postChmodStatus !== '' || !aTree.startsWith('100755 ')) {
          return `仅改可执行位（blob SHA 未变）fast-commit 未同步更新索引与树模式：status=${postChmodStatus} tree=${aTree}`
        }
        chmodSync(join(dir, 'src/a.mjs'), 0o644)
        gitCommitFast(dir, 'chore: restore mode')
      }

      // 静态守卫：githooks 脚本中 $(...) 内禁止直接嵌套 case ...)，防止 macOS /bin/sh (bash 3.2.57) 解析期语法崩溃
      const findCmdSubstCase = (shText) => {
        const cleaned = shText.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')
        for (let i = 0; i < cleaned.length - 1; i += 1) {
          if (cleaned[i] !== '$' || cleaned[i + 1] !== '(') continue
          let depth = 1
          let j = i + 2
          while (j < cleaned.length && depth > 0) {
            if (cleaned[j] === '$' && cleaned[j + 1] === '(') { depth += 1; j += 2; continue }
            if (cleaned[j] === ')') depth -= 1
            j += 1
          }
          const body = cleaned.slice(i + 2, j - 1)
          if (/\bcase\s+/.test(body)) return body.slice(0, 80)
        }
        return null
      }
      for (const hookRel of ['.githooks/pre-commit', '.githooks/pre-push']) {
        const badSubst = findCmdSubstCase(readFileSync(join(dir, hookRel), 'utf8'))
        if (badSubst) {
          return `${hookRel} 在 $(...) 内直接嵌套 case 会在 macOS bash 3.2.57 触发语法崩溃：${badSubst}`
        }
      }

      // SF-1a: guard-check -u（未跟踪纯文档目录放行）、AM 新增 release-notes 放行、重命名受保护 archive 报 oldFile
      mkdirSync(join(dir, 'docs/new-notes'), { recursive: true })
      writeFileSync(join(dir, 'docs/new-notes/readme.md'), '# Untracked doc dir\n', 'utf8')
      const stopUntrackedDocDir = evaluateGuardCheck({ repoRoot: dir, stage: 'stop-check' })
      if (!stopUntrackedDocDir.allowed) {
        return `未跟踪纯文档目录在 stop-check 被误拦：${JSON.stringify(stopUntrackedDocDir)}`
      }
      writeFileSync(join(dir, 'docs/release-notes/v9.9.9.md'), '# v9.9.9\n', 'utf8')
      gitSync(dir, ['add', 'docs/release-notes/v9.9.9.md'])
      writeFileSync(join(dir, 'docs/release-notes/v9.9.9.md'), '# v9.9.9 edited\n', 'utf8')
      const stopAmNote = evaluateGuardCheck({ repoRoot: dir, stage: 'stop-check' })
      if (!stopAmNote.allowed) {
        return `新增后继续编辑（AM）的 release-notes 在 stop-check 被误拦：${JSON.stringify(stopAmNote)}`
      }
      gitSync(dir, ['rm', '--cached', '-f', 'docs/release-notes/v9.9.9.md'])
      rmSync(join(dir, 'docs/release-notes/v9.9.9.md'), { force: true })
      rmSync(join(dir, 'docs/new-notes'), { recursive: true, force: true })

      gitSync(dir, ['mv', 'docs/archive/old.md', 'docs/moved.md'])
      const stopRename = evaluateGuardCheck({ repoRoot: dir, stage: 'stop-check' })
      if (stopRename.allowed || !stopRename.details?.files?.includes('docs/archive/old.md')) {
        return `重命名受保护归档文件未优先报 oldFile：${JSON.stringify(stopRename)}`
      }
      gitSync(dir, ['reset', '--hard', 'HEAD'])

      // SF-1b: pre-commit 无 Node POSIX fallback 含空格纯文档名放行、含空格源码名阻断，并过 sh -n 语法检查
      const hookPath = join(dir, '.githooks/pre-commit')
      const shCheck = spawnSync('sh', ['-c', 'command -v sh'], { encoding: 'utf8' })
      if (shCheck.status === 0) {
        for (const hRel of ['.githooks/pre-commit', '.githooks/pre-push']) {
          const syn = spawnSync('sh', ['-n', join(dir, hRel)], { cwd: dir, encoding: 'utf8' })
          if (syn.status !== 0) {
            return `${hRel} 未通过 sh -n POSIX 语法检查：exit=${syn.status} err=${syn.stderr}`
          }
        }
        mkdirSync(join(dir, 'docs'), { recursive: true })
        writeFileSync(join(dir, 'docs/my guide.md'), '# Spaced Doc\n', 'utf8')
        gitSync(dir, ['add', 'docs/my guide.md'])
        const spacedDoc = spawnSync('sh', [hookPath], { cwd: dir, encoding: 'utf8' })
        if (spacedDoc.status !== 0) {
          return `pre-commit 无 Node fallback 对含空格纯文档名误拦：exit=${spacedDoc.status} err=${spacedDoc.stderr}`
        }
        gitSync(dir, ['reset', '--hard', 'HEAD'])
        rmSync(join(dir, 'docs/my guide.md'), { force: true })

        writeFileSync(join(dir, 'src/my app.mjs'), 'export const s = 1\n', 'utf8')
        gitSync(dir, ['add', 'src/my app.mjs'])
        const spacedCode = spawnSync('sh', [hookPath], { cwd: dir, encoding: 'utf8' })
        if (spacedCode.status !== 2) {
          return `pre-commit 无 Node fallback 对含空格源码名未阻断：exit=${spacedCode.status}`
        }
        gitSync(dir, ['reset', '--hard', 'HEAD'])
        rmSync(join(dir, 'src/my app.mjs'), { force: true })
      }

      // SF-2a: 单人低风险 Case 2 主仓直通 workspaceTopology === null（不再误标 isolated-clone）
      const lowPass = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'sf2-low', '--case', '2', '--single-session', '--agent', 'solo-dev',
        '--files', 'src/a.mjs', '--no-issue', '--reason', '测试 topology', '--json',
      ], { cwd: dir })
      if (lowPass.status !== 0) return `low-risk start 失败：${lowPass.stderr}`
      const lowJson = JSON.parse(lowPass.stdout)
      if (lowJson.workspaceTopology !== null) {
        return `单人低风险 Case 2 直通误标 workspaceTopology=${lowJson.workspaceTopology}（应为 null）`
      }
      gitSync(dir, ['switch', 'main'])

      // SF-2b: detached HEAD host-worktree 使用 --use-current-workspace 自动切出特性分支
      gitSync(dir, ['worktree', 'add', '--detach', hostWtDetached, 'main'])
      const adoptDetached = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'sf2-detached', '--case', '2', '--agent', 'impl-sf2', '--no-issue',
        '--reason', '测试 detached host-worktree 切分支', '--use-current-workspace', '--json',
      ], { cwd: hostWtDetached })
      if (adoptDetached.status !== 0) return `detached host-worktree 领养失败：${adoptDetached.stderr || adoptDetached.stdout}`
      const detJson = JSON.parse(adoptDetached.stdout)
      const headBranch = gitSync(hostWtDetached, ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      if (headBranch === 'HEAD' || headBranch !== detJson.branch) {
        return `detached host-worktree 未切分支导致 HEAD (${headBranch}) 与 ledger.branch (${detJson.branch}) 脱节`
      }

      // SF-3a: review-gates 读取 adapter.json scopes[].maxFileLines=120 拦住 150 行 apps/web/big.mjs
      const revGate = assessStructuralGate({
        reviewRoot: dir, mainRoot: dir,
        diff: { files: [{ status: 'A', file: 'apps/web/big.mjs' }], untracked: [], text: '' },
        devProfile: { 'max-file-lines': 800, 'arch-rules': [] },
      })
      if (!revGate.godFiles.some((g) => g.file === 'apps/web/big.mjs')) {
        return `review-gates 未按 adapter.json scopes[].maxFileLines=120 拦截 150 行文件：${JSON.stringify(revGate.godFiles)}`
      }

      // SF-3b: edit-gate pre-edit 分支走 resolveEffectiveMaxFileLines（120 行上限报 existing-oversized；none 禁用时不误报）
      const preHit = await runEditGate({ dir, mode: 'pre-edit', files: 'apps/web/big.mjs' })
      if (!preHit.warnings.some((w) => w.ruleId === 'edit.existing-oversized' && w.file === 'apps/web/big.mjs')) {
        return `edit-gate pre-edit 未按 scopes[].maxFileLines=120 预警：${JSON.stringify(preHit.warnings)}`
      }
      writeFileSync(join(dir, '.project-forge/adapter.json'), JSON.stringify({ schemaVersion: 1, maxFileLines: null }, null, 2), 'utf8')
      writeFileSync(join(dir, 'src/huge.mjs'), `${Array.from({ length: 850 }, (_, i) => `export const h${i} = ${i}`).join('\n')}\n`, 'utf8')
      const preNone = await runEditGate({ dir, mode: 'pre-edit', files: 'src/huge.mjs' })
      if (preNone.warnings.some((w) => w.ruleId === 'edit.existing-oversized' || w.ruleId === 'edit.file-near-limit')) {
        return `edit-gate pre-edit 在 maxFileLines=null 时仍硬编码 800 误报：${JSON.stringify(preNone.warnings)}`
      }
      return true
    } finally {
      rmTree(hostWtParent); rmTree(dir)
    }
  }])
}
