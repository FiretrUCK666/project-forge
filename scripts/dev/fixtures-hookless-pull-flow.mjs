/**
 * fixtures-hookless-pull-flow.mjs —— 无 Hook 拉取式协作内核、渐进披露、确定性跑偏回弹与状态机闭环正反双向夹具。
 *
 * 自动被 `scripts/dev/fixtures.mjs` 发现并注册为 `--domain hookless-pull-flow`。
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { resolveRepoRoots } from '../../kit/skills/lib/git.mjs'
import { readTaskLedger, writeTaskLedger } from '../../kit/skills/lib/ledger.mjs'
import { determineWorkflowPolicy, readVerificationEvidence, validateVerificationEvidence } from '../../kit/skills/lib/workflow-policy.mjs'
import { acquireGitClaimLease, handleClaim, readGitClaimLease } from '../../kit/skills/dev-flow/scripts/flow-merge-claim.mjs'
import { reviewProject } from '../review.mjs'
import { SKILL_ROOT, gitCommitFast, gitInit, gitSync, rmTree, runAbsAsync, seedExploredFor, tmpProject } from './fixtures-helpers.mjs'

const WORK_ROOT = SKILL_ROOT

function countFileLines(relPath) {
  return readFileSync(join(WORK_ROOT, relPath), 'utf8').replace(/\r\n/g, '\n').split('\n').length
}

function hasPathLikeEntry(list) {
  return (list ?? []).some((s) => /[/\\]|\.md\b|^\./i.test(String(s ?? '')))
}

export function registerHooklessPullFlowCases(cases) {
  // C1: orient 纯函数渐进披露、逻辑名 requiredSkills、非线性折返（reset/amend）、无 shell explore 与主 Agent 重锚
  cases.push(['[hookless-pull-flow][C1] flow orient 纯函数渐进披露、非线性折返、无 shell explore 与 next 重锚', async () => {
    const dir = tmpProject({
      '.gitignore': '.worktrees/\n',
      'README.md': '# demo\n',
      'AGENTS.md': '# demo\n\n## Dev Profile\n\n```yaml\nquick-test: node -e "process.exit(0)"\nfull-test: node -e "process.exit(0)"\nsmoke-verify: none\nmerge-gate: node -e "process.exit(0)"\nhigh-risk: src/core/\n```\n',
      'src/app.mjs': 'export const run = () => 1\n',
      'src/core/engine.mjs': 'export const boot = () => 1\n',
      'docs/specs/261201-orient-demo-spec.md': [
        '---', 'kind: spec', 'title: Orient Demo', 'status: approved', 'tier: L3',
        'created: 2026-12-01', 'updated: 2026-12-01', 'owner: planner-o', 'approved: true',
        'plan_critique: "passed (reviewer=critic-o, round=1, sha=aaaaaaaaaaaa)"',
        'task_id: orient-demo', '---', '', '# Orient Demo', '',
        '## 五、冻结的验收标准', '', '- [ ] C1: `src/app.mjs` 行为正常', '',
      ].join('\n'),
      'docs/todo/261201-orient-demo-todo.md': [
        '---', 'kind: todo', 'title: Orient Demo', 'status: active',
        'created: 2026-12-01', 'updated: 2026-12-01', 'owner: planner-o', 'task_id: orient-demo', '---', '',
        '# Orient Demo', '', '- [ ] C1: `src/app.mjs` 行为正常', '',
      ].join('\n'),
    })
    gitInit(dir, { branch: 'main', name: 'dev', email: 'dev@orient.test' })
    try {
      // 1. 启动普通 Case 2 任务（不触发 faultInjectionRequired / visualCheckRequired）
      const st2 = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'low-orient', '--slug', 'low-orient', '--case', '2',
        '--agent', 'impl-o', '--no-issue', '--reason', '验证普通改动渐进披露不剧透故障注入与视觉指引', '--json',
      ], { cwd: dir })
      if (st2.status !== 0) return `C1 start low-orient 失败：${st2.stderr}`
      const wt2 = join(dir, '.worktrees/impl-low-orient')
      writeFileSync(join(wt2, 'src/app.mjs'), 'export const run = () => 2\n', 'utf8')
      gitCommitFast(wt2, 'fix: update app')

      // 别名 --role impl -> implementer，requiredSkills 纯逻辑名且无路径硬编码
      const oriImpl = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'orient', '--task', 'low-orient', '--role', 'impl', '--json',
      ], { cwd: wt2 })
      if (oriImpl.status !== 0) return `C1 orient --role impl 失败：${oriImpl.stderr}`
      const implJson = JSON.parse(oriImpl.stdout)
      if (implJson.role !== 'implementer') return `C1 别名 impl 未归一为 implementer：${implJson.role}`
      if (!Array.isArray(implJson.requiredSkills) || !implJson.requiredSkills.includes('dev-edit') || !implJson.requiredSkills.includes('dev-flow') || hasPathLikeEntry(implJson.requiredSkills)) {
        return `C1 requiredSkills 非纯逻辑名数组：${JSON.stringify(implJson.requiredSkills)}`
      }
      if (implJson.riskAxes?.faultInjectionRequired !== false || implJson.riskAxes?.visualCheckRequired !== false) {
        return `C1 普通改动风险轴误触发：${JSON.stringify(implJson.riskAxes)}`
      }
      if (implJson.conditionalGuidance?.faultInjection || implJson.conditionalGuidance?.visualCheck) {
        return `C1 未命中风险轴时提前倾倒了故障注入或视觉指引：${JSON.stringify(implJson.conditionalGuidance)}`
      }

      // 验证后再 amend 制造 HEAD 漂移 -> orient 立即判实证过期并重算合法出口，不锁死
      const vOk = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'verify', '--task', 'low-orient', '--mode', 'full', '--json',
      ], { cwd: wt2 })
      if (vOk.status !== 0) return `C1 verify full 失败：${vOk.stderr}`
      writeFileSync(join(wt2, 'src/app.mjs'), 'export const run = () => 3\n', 'utf8')
      gitSync(wt2, ['add', 'src/app.mjs'])
      gitSync(wt2, ['commit', '--amend', '-m', 'fix: amend app'])
      const oriAfterAmend = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'orient', '--task', 'low-orient', '--role', 'implementer', '--json',
      ], { cwd: wt2 })
      const amendJson = JSON.parse(oriAfterAmend.stdout)
      if (!Array.isArray(amendJson.staleReceipts) || !amendJson.staleReceipts.includes('evidence')) {
        return `C1 amend 后 orient 未立即检出过期实证：${JSON.stringify(amendJson)}`
      }
      if (!JSON.stringify(amendJson.legalNextActions ?? []).includes('verify')) {
        return `C1 amend 后 legalNextActions 未重算出 verify 出口：${JSON.stringify(amendJson.legalNextActions)}`
      }

      // 反向：非法 --role 返回非零码 + formatDriftRecoveryError 字段
      const badRole = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'orient', '--task', 'low-orient', '--role', 'bogus-role', '--json',
      ], { cwd: wt2 })
      if (badRole.status === 0) return 'C1 非法 --role 竟返回 0'
      const badRoleJson = JSON.parse(badRole.stdout)
      if (!badRoleJson.rootCause || !badRoleJson.recoveryCmd || !badRoleJson.requiredSkill || hasPathLikeEntry([badRoleJson.requiredSkill])) {
        return `C1 非法 role 未返回标准回弹字段：${badRole.stdout}`
      }

      // 高风险改动触碰 src/core/engine.mjs -> 触发 faultInjectionRequired 条件披露
      writeFileSync(join(wt2, 'src/core/engine.mjs'), 'export const boot = () => 2\n', 'utf8')
      gitCommitFast(wt2, 'feat: touch high-risk core')
      const oriRev = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'orient', '--task', 'low-orient', '--role', 'review', '--json',
      ], { cwd: wt2 })
      const revJson = JSON.parse(oriRev.stdout)
      if (revJson.role !== 'reviewer' || !revJson.requiredSkills?.includes('dev-review') || !revJson.requiredSkills?.includes('dev-flow') || hasPathLikeEntry(revJson.requiredSkills)) {
        return `C1 reviewer orient 异常：${oriRev.stdout}`
      }
      if (revJson.riskAxes?.faultInjectionRequired !== true || !revJson.conditionalGuidance?.faultInjection) {
        return `C1 命中 high-risk 时未披露 faultInjection 指引：${JSON.stringify(revJson)}`
      }

      // 无 shell 只读 explore 模式
      const oriExp = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'orient', '--task', 'low-orient', '--role', 'explore', '--json',
      ], { cwd: dir })
      const expJson = JSON.parse(oriExp.stdout)
      if (expJson.role !== 'explore' || expJson.shellMode !== 'optional-readonly' || !expJson.requiredSkills?.includes('dev-explore')) {
        return `C1 explore 无 shell 模式字段异常：${oriExp.stdout}`
      }

      // 主 Agent 长上下文实时重锚：flow next & doc-plan next 均含 guardrails + dispatchAnchor
      const flowNext = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'next', '--task', 'low-orient', '--json',
      ], { cwd: dir })
      const fnJson = JSON.parse(flowNext.stdout)
      if (!Array.isArray(fnJson.guardrails) || fnJson.guardrails.length === 0 || !fnJson.dispatchAnchor?.pullCommand || hasPathLikeEntry(fnJson.dispatchAnchor?.requiredSkills)) {
        return `C1 flow next 缺少 guardrails 或纯逻辑名 dispatchAnchor：${JSON.stringify({ g: fnJson.guardrails, a: fnJson.dispatchAnchor })}`
      }
      const planNext = await runAbsAsync('kit/skills/dev-plan/scripts/doc-plan.mjs', [
        'next', '--file', 'docs/specs/261201-orient-demo-spec.md', '--json',
      ], { cwd: dir })
      const pnJson = JSON.parse(planNext.stdout)
      if (!Array.isArray(pnJson.guardrails) || pnJson.guardrails.length === 0 || !pnJson.dispatchAnchor?.requiredSkills || hasPathLikeEntry(pnJson.dispatchAnchor?.requiredSkills)) {
        return `C1 doc-plan next 缺少 guardrails 或纯逻辑名 dispatchAnchor：${JSON.stringify({ g: pnJson.guardrails, a: pnJson.dispatchAnchor })}`
      }
      return true
    } finally { rmTree(dir) }
  }, 20000])

  // C2: Deletion Test 四简报与贴顶文件行数预算硬校验
  cases.push(['[hookless-pull-flow][C2] Deletion Test 4 简报行数预算(<=1550L)与贴顶文件守卫', async () => {
    const budgets = [
      ['kit/skills/lib/handoff-package.mjs', 300],
      ['kit/skills/lib/plan-next.mjs', 420],
      ['kit/skills/lib/session-orient.mjs', 520],
      ['kit/skills/lib/context-brief.mjs', 310],
    ]
    let total = 0
    for (const [rel, maxL] of budgets) {
      const n = countFileLines(rel)
      total += n
      if (n > maxL) return `C2 ${rel} 超预算：${n}L > ${maxL}L`
    }
    if (total > 1550) return `C2 4 套简报总行数超预算：${total}L > 1550L`
    const tightBudgets = [
      ['kit/skills/dev-flow/scripts/flow-inspect.mjs', 744],
      ['kit/skills/dev-review/scripts/review-gates.mjs', 744],
      ['kit/skills/dev-plan/scripts/doc-plan-ops.mjs', 794],
      ['kit/skills/dev-plan/scripts/doc-plan.mjs', 794],
      ['scripts/review.mjs', 794],
    ]
    for (const [rel, maxL] of tightBudgets) {
      const n = countFileLines(rel)
      if (n > maxL) return `C2 贴顶文件 ${rel} 超预算：${n}L > ${maxL}L`
    }
    return true
  }])

  // C3: 5 类跑偏统一确定性回弹、sandbox audit 去噪、flow status 与 review.mjs 旁路检测
  cases.push(['[hookless-pull-flow][C3] 5 类跑偏回弹、sandbox audit 去噪与 bypassAudit 外环旁路检测', async () => {
    const { formatDriftRecoveryError, runBypassAudit } = await import('../../kit/skills/lib/session-orient.mjs')
    if (typeof formatDriftRecoveryError !== 'function' || typeof runBypassAudit !== 'function') {
      return 'C3 session-orient.mjs 缺少 formatDriftRecoveryError 或 runBypassAudit 导出'
    }
    const sample = formatDriftRecoveryError({
      code: 'BLOCKED_STALE_VERIFICATION',
      rootCause: 'HEAD 已变更，实证失效',
      recoveryCmd: 'node ".agents/skills/dev-flow/scripts/flow.mjs" verify --task demo',
      requiredSkill: '.agents/skills/dev-flow/SKILL.md',
    })
    if (sample.requiredSkill !== 'dev-flow' || hasPathLikeEntry([sample.requiredSkill]) || !sample.rootCause || !sample.recoveryCmd) {
      return `C3 formatDriftRecoveryError 未剥离路径或缺失字段：${JSON.stringify(sample)}`
    }

    const dir = tmpProject({
      '.gitignore': '.worktrees/\n',
      'README.md': '# c3\n',
      '.agents/skills/dev-flow/SKILL.md': '---\nname: dev-flow\n---\n',
      '.agents/skills/dev-plan/SKILL.md': '---\nname: dev-plan\n---\n',
      'AGENTS.md': '# c3\n\n## Dev Profile\n\n```yaml\nquick-test: node -e "process.exit(0)"\nfull-test: node -e "process.exit(0)"\nsmoke-verify: none\nmerge-gate: node -e "process.exit(0)"\n```\n',
      'src/a.mjs': 'export const a = 1\n',
    })
    gitInit(dir, { branch: 'main', name: 'dev', email: 'dev@c3.test' })
    try {
      // 1) 未 verify 直接 submit -> 返回非零 + rootCause + recoveryCmd + requiredSkill='dev-flow'
      await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'drift-t', '--slug', 'drift-t', '--case', '2',
        '--agent', 'impl-d', '--no-issue', '--reason', '测试跑偏确定性回弹契约', '--json',
      ], { cwd: dir })
      const wt = join(dir, '.worktrees/impl-drift-t')
      writeFileSync(join(wt, 'src/a.mjs'), 'export const a = 2\n', 'utf8')
      gitCommitFast(wt, 'fix: drift change')

      const subNoVerify = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'submit', '--task', 'drift-t', '--agent', 'impl-d', '--json',
      ], { cwd: wt })
      if (subNoVerify.status === 0) return 'C3 未 verify 竟然允许 submit'
      const subNvJson = JSON.parse(subNoVerify.stdout)
      if (!subNvJson.rootCause || !subNvJson.recoveryCmd?.includes('verify') || subNvJson.requiredSkill !== 'dev-flow') {
        return `C3 缺 verify submit 未返回标准回弹字段：${subNoVerify.stdout}`
      }

      // 2) verify --skip-edit-gate -> 漏 edit-gate 确定性回弹 (requiredSkill='dev-edit')
      const skipEg = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'verify', '--task', 'drift-t', '--mode', 'full', '--skip-edit-gate', '--json',
      ], { cwd: wt })
      if (skipEg.status === 0) return 'C3 verify --skip-edit-gate 未拦截'
      const skipEgJson = JSON.parse(skipEg.stdout)
      if (!skipEgJson.rootCause || !skipEgJson.recoveryCmd?.includes('edit-gate') || skipEgJson.requiredSkill !== 'dev-edit') {
        return `C3 skip-edit-gate 未返回标准回弹字段：${skipEg.stdout}`
      }

      // 3) 审查者跑过 mechanical pack 但未过 check-empirical 直接 --include-diff -> 返回 requiredSkill='dev-review' + recoveryCmd
      await runAbsAsync('kit/skills/dev-review/scripts/review-pack.mjs', [
        '--task', 'drift-t', '--json',
      ], { cwd: dir })
      const rpBlock = await runAbsAsync('kit/skills/dev-review/scripts/review-pack.mjs', [
        '--task', 'drift-t', '--include-diff', '--json',
      ], { cwd: dir })
      if (rpBlock.status === 0) return 'C3 未过 check-empirical 竟放行 --include-diff'
      const rpJson = JSON.parse(rpBlock.stdout)
      if (!rpJson.rootCause || !rpJson.recoveryCmd?.includes('check-empirical') || rpJson.requiredSkill !== 'dev-review') {
        return `C3 review-pack --include-diff 阻断缺少回弹字段：${rpBlock.stdout}`
      }

      // 4) 跨角色越权 submit (coordinator) -> 返回 requiredSkill='dev-flow' + recoveryCmd
      const badActor = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'submit', '--task', 'drift-t', '--agent', 'coordinator-1', '--json',
      ], { cwd: wt })
      if (badActor.status === 0) return 'C3 coordinator 代提未拦截'
      const badActorJson = JSON.parse(badActor.stdout)
      if (!badActorJson.rootCause || !badActorJson.recoveryCmd || badActorJson.requiredSkill !== 'dev-flow') {
        return `C3 越权 submit 缺少回弹字段：${badActor.stdout}`
      }

      // 5) sandbox 内 doc-plan audit 不喊 flow start --case 3
      await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'sb-aud', '--slug', 'sb-aud', '--sandbox', '--agent', 'impl-sb',
        '--no-issue', '--reason', '测试沙箱审计去噪', '--json',
      ], { cwd: dir })
      const sbWt = join(dir, '.worktrees/sandbox-sb-aud')
      mkdirSync(join(sbWt, 'docs/todo'), { recursive: true })
      writeFileSync(join(sbWt, 'docs/todo/261201-sb-aud-todo.md'), [
        '---', 'kind: todo', 'title: Sandbox Audit', 'status: active',
        'created: 2026-12-01', 'updated: 2026-12-01', 'owner: plan-sb', 'task_id: sb-aud', '---', '',
        '# Sandbox Audit', '', '## 任务范围与验证基准', '', '- **影响路径**：`src/a.mjs`',
        '- **本期不做**：不改外部接口', '- **门型与回滚路径**：two-way', '',
        '## 验收标准与执行清单', '', '- [ ] C1: 完成 `src/a.mjs` 修改', '',
      ].join('\n'), 'utf8')
      const sbAudit = await runAbsAsync('kit/skills/dev-plan/scripts/doc-plan.mjs', [
        'audit', '--file', 'docs/todo/261201-sb-aud-todo.md', '--json',
      ], { cwd: sbWt })
      if (sbAudit.status !== 0) return `C3 sandbox audit 失败：${sbAudit.stdout} ${sbAudit.stderr}`
      const sbAudSteps = JSON.stringify(JSON.parse(sbAudit.stdout).nextSteps ?? [])
      if (sbAudSteps.includes('--case 3') || !sbAudSteps.includes('promote')) {
        return `C3 sandbox 内 audit 仍误导 flow start --case 3：${sbAudSteps}`
      }

      // 6) bypassAudit：未批准 implemented SPEC + 未勾选 archived Todo + 缺失审查回执 merged ledger
      mkdirSync(join(dir, 'docs/archive/specs'), { recursive: true })
      mkdirSync(join(dir, 'docs/archive/todo'), { recursive: true })
      writeFileSync(join(dir, 'docs/archive/specs/261201-bypass-spec.md'), [
        '---', 'kind: spec', 'title: Bypass Spec', 'status: implemented', 'approved: false', 'plan_critique: pending', '---', '',
        '# Bypass Spec', '', '- [x] C1: ok', '',
      ].join('\n'), 'utf8')
      writeFileSync(join(dir, 'docs/archive/todo/261201-bypass-todo.md'), [
        '---', 'kind: todo', 'title: Bypass Todo', 'status: archived', '---', '',
        '# Bypass Todo', '', '- [ ] C1: 未勾选却已归档', '',
      ].join('\n'), 'utf8')
      writeTaskLedger(dir, {
        taskId: 'bypass-merged', slug: 'bypass-merged', caseType: 3, role: 'local-only',
        status: 'merged', mergedAt: '2026-12-01T00:00:00Z', reviewPassed: false, rounds: [],
      })

      const stAll = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['status', '--all', '--json'], { cwd: dir })
      const stJson = JSON.parse(stAll.stdout)
      const bpCodes = new Set((stJson.bypassAudit?.findings ?? []).map((f) => f.code))
      if (!bpCodes.has('BYPASS_UNAPPROVED_SPEC') || !bpCodes.has('BYPASS_UNCHECKED_TODO') || !bpCodes.has('BYPASS_MISSING_REVIEW_RECEIPT')) {
        return `C3 flow status --all bypassAudit 漏报：${JSON.stringify(stJson.bypassAudit)}`
      }
      const revRes = await reviewProject(dir, { scopes: new Set(['docs']) })
      if (!revRes.missing.some((r) => r.id === 'docs.bypass-audit')) {
        return `C3 scripts/review.mjs 未经 review-helpers 报红 docs.bypass-audit：${JSON.stringify(revRes.missing)}`
      }
      return true
    } finally { rmTree(dir) }
  }, 20000])

  // C4: 离线/--offline claim 零网络 + 可读 lease commit 双向兼容、init pair/all 写 caseType:4、outer-low-risk-doc 快路径闭环
  cases.push(['[hookless-pull-flow][C4] 离线 claim 零网络与可读 lease、init caseType:4、outer-low-risk-doc 全链路', async () => {
    const dir = tmpProject({
      '.gitignore': '.worktrees/\n',
      'README.md': '# c4\n',
      'docs/guide.md': '# Guide\n\nhello\n',
      'AGENTS.md': '# c4\n\n## Dev Profile\n\n```yaml\nquick-test: node -e "process.exit(1)"\nfull-test: node -e "process.exit(1)"\nsmoke-verify: none\nmerge-gate: node -e "process.exit(1)"\nhigh-risk: AGENTS.md, src/core/\n```\n',
      'src/core/x.mjs': 'export const x = 1\n',
    })
    gitInit(dir, { branch: 'main', name: 'dev', email: 'dev@c4.test', origin: 'https://127.0.0.1:1/unreachable/repo.git' })
    try {
      const roots = await resolveRepoRoots(dir)

      // (a) local-only / local-ledger-only / --offline 零远端 fetch/push + 可读两段式 lease commit + 旧单行兼容
      const leaseRes = await acquireGitClaimLease(dir, 'offline-lease', {
        taskId: 'offline-lease', actor: 'impl-off', branch: 'feat/off', claimedAt: '2026-12-01T00:00:00Z',
      }, { remoteUrls: { origin: 'https://127.0.0.1:1/unreachable/repo.git' }, role: 'maintainer', opts: { offline: true } })
      if (!leaseRes.ok) return `C4(a) --offline acquireGitClaimLease 失败：${JSON.stringify(leaseRes)}`
      const rawCommitBody = gitSync(dir, ['log', '-1', '--format=%B', leaseRes.oid], { encoding: 'utf8' }).stdout
      if (!rawCommitBody.startsWith('chore(claim): claim offline-lease by impl-off\n\n{')) {
        return `C4(a) lease commit 未采用人类可读首行+空行+JSON 正文：${JSON.stringify(rawCommitBody)}`
      }
      const parsedNew = await readGitClaimLease(dir, 'offline-lease')
      if (parsedNew?.actor !== 'impl-off' || parsedNew?.taskId !== 'offline-lease') {
        return `C4(a) readGitClaimLease 解析两段式 commit 失败：${JSON.stringify(parsedNew)}`
      }
      // 反向兼容旧单行 JSON lease commit
      const treeOid = gitSync(dir, ['mktree'], { input: '', encoding: 'utf8' }).stdout.trim()
      const legacyOid = gitSync(dir, ['-c', 'user.name=pf', '-c', 'user.email=pf@local', 'commit-tree', treeOid, '-m', JSON.stringify({ taskId: 'legacy-l', actor: 'old-impl' })], { encoding: 'utf8' }).stdout.trim()
      gitSync(dir, ['update-ref', 'refs/pf/claims/legacy-l', legacyOid])
      const parsedLegacy = await readGitClaimLease(dir, 'legacy-l')
      if (parsedLegacy?.actor !== 'old-impl') return `C4(a) readGitClaimLease 未兼容旧单行 JSON：${JSON.stringify(parsedLegacy)}`

      // flow start --offline + claim --offline 在不可达远端下快速零网络通过
      const t0 = Date.now()
      const stOff = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'doc-fast', '--slug', 'doc-fast', '--case', '2',
        '--agent', 'impl-doc', '--no-issue', '--reason', '测试离线启动与外环纯文档快路径', '--offline', '--json',
      ], { cwd: dir })
      if (stOff.status !== 0) return `C4(a) start --offline 失败：${stOff.stderr}`
      const clOff = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'claim', '--task', 'doc-fast', '--agent', 'impl-doc', '--offline', '--json',
      ], { cwd: dir })
      if (clOff.status !== 0) return `C4(a) claim --offline 失败：${clOff.stderr}`
      if (Date.now() - t0 > 12000) return `C4(a) --offline 耗时异常，疑似触发了远端网络请求`

      // (b) doc-plan init --kind pair / all / spec 显式写 caseType: 4 进 taskLedger
      const initPair = await runAbsAsync('kit/skills/dev-plan/scripts/doc-plan.mjs', [
        'init', '--kind', 'pair', '--slug', 'case4-pair', '--title', 'Case4 Pair', '--agent', 'plan-c4', '--json',
      ], { cwd: dir })
      if (initPair.status !== 0) return `C4(b) init pair 失败：${initPair.stderr}`
      const pairLedger = readTaskLedger(dir, 'case4-pair')
      if (pairLedger?.caseType !== 4) return `C4(b) init --kind pair 未写入 caseType: 4：${JSON.stringify(pairLedger)}`

      const initAll = await runAbsAsync('kit/skills/dev-plan/scripts/doc-plan.mjs', [
        'init', '--kind', 'all', '--slug', 'case4-all', '--title', 'Case4 All', '--agent', 'plan-c4', '--json',
      ], { cwd: dir })
      if (initAll.status !== 0) return `C4(b) init all 失败：${initAll.stderr}`
      const allLedger = readTaskLedger(dir, 'case4-all')
      if (allLedger?.caseType !== 4) return `C4(b) init --kind all 未写入 caseType: 4：${JSON.stringify(allLedger)}`

      // (c) outer-low-risk-doc 外环纯文档快路径：纯改 docs/guide.md 绕过失败的 full-test 走 edit-gate + docStatic + inner:false
      const wtDoc = join(dir, '.worktrees/impl-doc-fast')
      writeFileSync(join(wtDoc, 'docs/guide.md'), '# Guide\n\nupdated outer pure doc\n', 'utf8')
      gitCommitFast(wtDoc, 'docs: update guide')
      const verDoc = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'verify', '--task', 'doc-fast', '--mode', 'full', '--json',
      ], { cwd: wtDoc })
      if (verDoc.status !== 0) return `C4(c) outer-low-risk-doc verify 失败：${verDoc.stdout} ${verDoc.stderr}`
      const evDoc = readVerificationEvidence(roots.gitDir, 'doc-fast')
      if (evDoc?.fastPathKind !== 'outer-low-risk-doc' || evDoc?.inner !== false) {
        return `C4(c) evidence.json 缺少 fastPathKind=outer-low-risk-doc 或 inner=false：${JSON.stringify(evDoc)}`
      }
      const polDoc = determineWorkflowPolicy({ changedFiles: ['docs/guide.md'], caseType: 2, highRiskGlobs: ['AGENTS.md', 'src/core/'] })
      const valDoc = validateVerificationEvidence({ policy: polDoc, evidence: evDoc, headSha: evDoc.headSha })
      if (!valDoc.ok) return `C4(c) validateVerificationEvidence 未认可 outer-low-risk-doc：${JSON.stringify(valDoc)}`

      // 反向 1：伪造 inner:true 仍硬拒 BLOCKED_INNER_EVIDENCE_FORBIDDEN_IN_OUTER
      const valInner = validateVerificationEvidence({ policy: polDoc, evidence: { ...evDoc, inner: true }, headSha: evDoc.headSha })
      if (valInner.ok || valInner.code !== 'BLOCKED_INNER_EVIDENCE_FORBIDDEN_IN_OUTER') {
        return `C4(c) 反向 inner:true 未硬拒：${JSON.stringify(valInner)}`
      }
      // 反向 2：碰高风险文档 AGENTS.md 立即回退全量验证（full-test: exit 1 必须失败）
      writeFileSync(join(wtDoc, 'AGENTS.md'), `${readFileSync(join(wtDoc, 'AGENTS.md'), 'utf8')}\n<!-- touch -->\n`, 'utf8')
      gitCommitFast(wtDoc, 'docs: touch high-risk AGENTS.md')
      const verHr = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'verify', '--task', 'doc-fast', '--mode', 'full', '--json',
      ], { cwd: wtDoc })
      if (verHr.status === 0) return 'C4(c) 反向：修改高风险 AGENTS.md 竟仍走了 outer-low-risk-doc 快路径'
      return true
    } finally { rmTree(dir) }
  }, 20000])

  // C5: 8 份 SKILL.md 与 templates/agents-project.md 双向逻辑名 Skill 激活与预算校验
  cases.push(['[hookless-pull-flow][C5] 8 份 SKILL.md 与 templates/agents-project.md 双向 Skill 激活与零冲突', async () => {
    const skills = ['dev-explore', 'dev-plan', 'dev-edit', 'dev-flow', 'dev-verify-tools', 'dev-review', 'dev-govern', 'dev-iterate']
    for (const name of skills) {
      const rel = `kit/skills/${name}/SKILL.md`
      const txt = readFileSync(join(WORK_ROOT, rel), 'utf8')
      const lines = txt.replace(/\r\n/g, '\n').split('\n').length
      const bytes = Buffer.byteLength(txt, 'utf8')
      if (lines > 180) return `C5 ${rel} 超 180 行上限：${lines}L`
      if (bytes > 16 * 1024) return `C5 ${rel} 超 16KB 上限：${bytes}B`
      if (name === 'dev-flow' && bytes >= 12 * 1024) return `C5 kit/skills/dev-flow/SKILL.md 超 12KB 告警线：${bytes}B`
    }
    const flowSkill = readFileSync(join(WORK_ROOT, 'kit/skills/dev-flow/SKILL.md'), 'utf8')
    const tplAgents = readFileSync(join(WORK_ROOT, 'templates/agents-project.md'), 'utf8')
    if (!flowSkill.includes('orient') || !flowSkill.includes('requiredSkills')) {
      return 'C5 kit/skills/dev-flow/SKILL.md 缺少 orient 或 requiredSkills 逻辑名激活契约'
    }
    if (!tplAgents.includes('orient') || !tplAgents.includes('requiredSkills')) {
      return 'C5 templates/agents-project.md 缺少 orient / requiredSkills 双向激活契约'
    }
    return true
  }])
}
