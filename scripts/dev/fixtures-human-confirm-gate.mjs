/**
 * fixtures-human-confirm-gate.mjs —— VS-1 强制人类确认硬门禁、12 处绕过后门对抗、
 * 5 处跨平台路径/退出码坑、authGrant v2 三域、两段式 pendingReviews 与 visual/ 懒加载边界双向断言。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { renderAuthAuditHeaderBlock } from '../../kit/skills/lib/collab-render.mjs'
import { critiqueTextFingerprint } from '../../kit/skills/lib/doc-frontmatter.mjs'
import { syncDocsLifecycle } from '../../kit/skills/lib/docs.mjs'
import { blockedExitOf, EXIT } from '../../kit/skills/lib/exit-codes.mjs'
import { evaluateGuardCheck } from '../../kit/skills/lib/guard-check.mjs'
import { evaluatePlanExitGate, resolveApprovalBasis } from '../../kit/skills/lib/plan-exit-gate.mjs'
import { findBlockingTriageDowngrade, markTriageConsumed, readSessionState, recordTriageDecision } from '../../kit/skills/lib/session-state.mjs'
import { gitCommitFast, gitInit, gitSync, rmTree, runAbsAsync, SKILL_ROOT, tmpProject } from './fixtures-helpers.mjs'

const DOC_PLAN = 'kit/skills/dev-plan/scripts/doc-plan.mjs'
const FLOW = 'kit/skills/dev-flow/scripts/flow.mjs'
const VERIFY_TOOLS = 'kit/skills/dev-verify-tools/scripts/verify-tools.mjs'

function makeAgentsMd() {
  return [
    '# Demo',
    '',
    '## Dev Profile',
    '',
    '```yaml',
    'quick-test: node -e "process.exit(0)"',
    'full-test: node -e "process.exit(0)"',
    'smoke-verify: none',
    'merge-gate: node -e "process.exit(0)"',
    'high-risk: src/critical/',
    'do-not-edit: docs/archive/',
    '```',
    '',
  ].join('\n')
}

function makeValidSpec({
  slug = 'demo-feat',
  taskId = slug,
  status = 'draft',
  approved = false,
  planCritique = 'pending',
  planModeLine = '',
  doorType = 'two-way',
  relatedPrd = null,
  highRiskPaths = null,
  extraLine = '',
} = {}) {
  const fm = [
    '---',
    'kind: spec',
    `title: Spec ${slug}`,
    `status: ${status}`,
    'tier: L3',
    'created: 2026-12-03',
    'updated: 2026-12-03',
    'issue: null',
    'pr: null',
    `branch: feat/${slug}`,
    'owner: planner-a',
    'planned_at: 0000000000000000000000000000000000000000',
    `approved: ${approved}`,
    'implemented: false',
    `plan_critique: "${planCritique}"`,
    ...(relatedPrd ? [`related_prd: ${relatedPrd}`] : []),
    ...(highRiskPaths ? [`high_risk_paths: [${highRiskPaths.join(', ')}]`] : []),
    ...(planModeLine ? [planModeLine] : []),
    `task_id: ${taskId}`,
    '---',
  ]
  return [
    ...fm,
    '',
    `# Spec ${slug}`,
    '',
    '## 一、背景与边界声明',
    '',
    '- **要改什么**：落地独立验证模块 `src/app.mjs` 并补全回归断言。',
    '- **本期不做**：不修改外部接口协议或无关模块。',
    '- **复用既有模块**：`src/app.mjs`。',
    '',
    '## 二、设计方案与契约变更',
    '',
    '改动集中在 `src/app.mjs`，导出确定性函数并由单测验证。',
    '',
    '## 三、备选方案与否决理由',
    '',
    '保持单源实现，否决重复拷贝以防逻辑分叉。',
    '',
    '## 四、改动清单与影响面',
    '',
    '- `src/app.mjs`：新增业务逻辑导出。',
    '',
    '## 五、冻结的验收标准',
    '',
    '<!-- criteria:start -->',
    '- [ ] C1: `node src/app.mjs` 退出码为 0 并输出合法结果',
    '<!-- criteria:end -->',
    '',
    '## 六、高风险点、门型与回滚路径',
    '',
    `- **门型与回滚路径**：\`${doorType}\`；回滚采用 git revert。`,
    '',
    '## 实现说明',
    '',
    '- 实现提交基线与验证记录见最终提交。',
    ...(extraLine ? ['', extraLine] : []),
    '',
  ].join('\n')
}

function makeMasterPrd({ slug = 'master-demo', slices = ['slice-a'], status = 'draft', planCritique = 'pending', extraLine = '' } = {}) {
  return [
    '---',
    'kind: prd',
    `title: Master PRD ${slug}`,
    `status: ${status}`,
    'created: 2026-12-03',
    'updated: 2026-12-03',
    'issue: null',
    'pr: null',
    'owner: planner-a',
    `plan_critique: "${planCritique}"`,
    'multi_spec: true',
    '---',
    '',
    `# Master PRD ${slug}`,
    '',
    '## 一、要解决的问题',
    '',
    '统一规划多切片交付边界，解决模块漂移问题。',
    '',
    '## 二、范围与非目标',
    '',
    `- 切片列表：${slices.map((s) => `\`${s}\``).join('、')}`,
    '- **明确不做**：不改动与本主题无关的外部接口。',
    '',
    '## 三、验收标准',
    '',
    '<!-- criteria:start -->',
    '- [ ] C1: 完成全部切片落地并跑绿门禁',
    '<!-- criteria:end -->',
    '',
    '## 四、门型与回滚路径',
    '',
    '- **门型判定**：`two-way`，按切片独立 `git revert` 回滚。',
    ...(extraLine ? ['', extraLine] : []),
    '',
  ].join('\n')
}

export function registerHumanConfirmGateCases(cases) {
  cases.push(['[VS1-C1] 单源 resolveEffectivePlanMode 四档推导、忽略 YAML plan_mode 且 critiqueTextFingerprint 下沉零环', async () => {
    const pdMod = await import('../../kit/skills/lib/pending-decisions.mjs')
    const crMod = await import('../../kit/skills/lib/critique-rounds.mjs')
    const fmMod = await import('../../kit/skills/lib/doc-frontmatter.mjs')
    if (typeof pdMod.resolveEffectivePlanMode !== 'function') return 'pending-decisions.mjs 缺少 resolveEffectivePlanMode 导出'
    if (typeof fmMod.critiqueTextFingerprint !== 'function') return 'doc-frontmatter.mjs 缺少下沉的 critiqueTextFingerprint'
    if (crMod.critiqueTextFingerprint !== fmMod.critiqueTextFingerprint) return 'critique-rounds.mjs 未薄重导出 doc-frontmatter.mjs 的 critiqueTextFingerprint'

    const { resolveEffectivePlanMode } = pdMod
    if (resolveEffectivePlanMode({ caseType: 1 }) !== 'not-applicable') return 'Case 1 应返回 not-applicable'
    if (resolveEffectivePlanMode({ caseType: 2 }) !== 'not-applicable') return 'Case 2 应返回 not-applicable'
    if (resolveEffectivePlanMode({ kind: 'todo', caseType: 3, doorType: 'two-way' }) !== 'autonomous') {
      return '独立 two-way Case 3 Todo 应默认 autonomous'
    }
    if (resolveEffectivePlanMode({ kind: 'todo', caseType: 3, doorType: 'two-way', explicit: 'interactive' }) !== 'interactive') {
      return '显式 interactive 应覆盖 Todo 默认 autonomous'
    }
    if (resolveEffectivePlanMode({ kind: 'spec', tier: 'L3', caseType: 4, doorType: 'two-way' }) !== 'interactive') {
      return '普通 two-way Case 4 SPEC 必须默认 interactive'
    }
    if (resolveEffectivePlanMode({ kind: 'spec', tier: 'L3', caseType: 4, doorType: 'two-way', explicit: 'autonomous' }) !== 'interactive') {
      return '绝不能信任 autonomous 覆写 Case 4 SPEC 交互门禁'
    }
    if (resolveEffectivePlanMode({ kind: 'prd', multiSpec: true, doorType: 'two-way' }) !== 'interactive') {
      return '总控 PRD 必须默认 interactive'
    }
    if (resolveEffectivePlanMode({ kind: 'todo', caseType: 3, doorType: 'one-way' }) !== 'interactive') {
      return 'one-way 单向门必须为 interactive'
    }
    if (resolveEffectivePlanMode({ kind: 'tdd', caseType: 5 }) !== 'interactive') {
      return 'Case 5 TDD 必须为 interactive'
    }
    if (resolveEffectivePlanMode({ kind: 'todo', caseType: 3, adapter: { authority: { mode: 'platform-oob' } } }) !== 'interactive') {
      return 'platform-oob 策略下必须为 interactive'
    }

    const tplSrc = readFileSync(join(SKILL_ROOT, 'kit/skills/lib/doc-templates.mjs'), 'utf8')
    if (/^\s*planMode\s*=\s*null/m.test(tplSrc)) return 'doc-templates.mjs 仍残留未使用的死 planMode 参数'

    // collab-render.mjs 删除遗留 ledger.planMode === autonomous 分支，仅凭仓外 authGrant 或 preAuthorized 渲染审计块
    const noGrantBlock = renderAuthAuditHeaderBlock({ ledger: { planMode: 'autonomous' } })
    if (noGrantBlock !== '') return `collab-render 仍凭遗留 ledger.planMode=autonomous 渲染审计块：${noGrantBlock}`
    const grantBlock = renderAuthAuditHeaderBlock({
      authGrant: { scope: 'repo-autonomous', mode: 'agent-attested', userQuote: '全仓自动执行本轮任务', issuedBy: 'human', baseRefOid: 'abcdef123456' },
    })
    if (!grantBlock.includes('repo-autonomous') || !grantBlock.includes('全仓自动执行本轮任务')) {
      return `collab-render 未正确展示 authGrant v2 scope：${grantBlock}`
    }
    return true
  }])

  cases.push(['[VS1-C2-URI] 单源 formatClickableFileUri、buildHumanReviewPacket 与 5 处路径/退出码坑修复', async () => {
    const envMod = await import('../../kit/skills/lib/cli-envelope.mjs')
    if (typeof envMod.formatClickableFileUri !== 'function') return 'cli-envelope.mjs 缺少 formatClickableFileUri'
    if (typeof envMod.buildHumanReviewPacket !== 'function') return 'cli-envelope.mjs 缺少 buildHumanReviewPacket'
    if (typeof envMod.formatHumanReviewChecklist !== 'function') return 'cli-envelope.mjs 缺少 formatHumanReviewChecklist'

    const baseHome = join(homedir(), '.pf-vs1-uri-test (中文 空格)')
    const trickyPath = join(baseHome, '子目录 (v1)', '设计 规范 (最终).md')
    const uri = envMod.formatClickableFileUri(trickyPath)
    if (!uri.startsWith('file:///')) return `URI 未以 file:/// 开头：${uri}`
    if (uri.includes('~/') || uri.includes('~%')) return `URI 被 stripHomedirLeaks 破坏：${uri}`
    if (uri.includes('(') || uri.includes(')')) return `URI 未编码括号 () -> %28/%29：${uri}`
    if (!uri.includes('%28') || !uri.includes('%29') || !uri.includes('%20')) {
      return `URI 缺少括号或空格编码：${uri}`
    }

    const dir = tmpProject({
      '.gitignore': '.worktrees/\n',
      'AGENTS.md': makeAgentsMd(),
      'src/app.mjs': 'export const ok = 1\n',
      'docs/specs/demo.md': '# main spec\n',
    })
    try {
      const wtDir = join(dir, '.worktrees', 'impl-t1')
      mkdirSync(join(wtDir, 'docs', 'specs'), { recursive: true })
      writeFileSync(join(wtDir, 'docs', 'specs', 'demo.md'), '# wt spec\n', 'utf8')
      const stateFile = join(homedir(), '.pf-state-test.html')
      const packet = envMod.buildHumanReviewPacket({
        title: '人工审批呈递',
        reason: '需要确认方案',
        workRoot: wtDir,
        mainRoot: dir,
        artifacts: [
          { label: '规格书', path: 'docs/specs/demo.md' },
          { label: '简报', absPath: stateFile },
        ],
        promptLines: ['请审阅后回复确认'],
      })
      if (packet.reviewArtifacts.length !== 2) return `reviewArtifacts 数量异常：${JSON.stringify(packet)}`
      if (packet.reviewArtifacts[0].location !== 'worktree') return `Worktree 文件未优先定位为 worktree：${JSON.stringify(packet.reviewArtifacts[0])}`
      if (packet.reviewArtifacts[1].location !== 'state-out-of-repo') return `仓外文件未标为 state-out-of-repo：${JSON.stringify(packet.reviewArtifacts[1])}`
      const checklist = envMod.formatHumanReviewChecklist(packet)
      if (!checklist.includes('[SHOW USER]') || !checklist.includes(packet.reviewArtifacts[0].fileUri)) {
        return `formatHumanReviewChecklist 缺少 [SHOW USER] 或可点击 URI：\n${checklist}`
      }

      // exit-codes.mjs: BLOCKED_CONFIRMATION_REQUIRED 必须为 EXIT.HUMAN (4)
      if (blockedExitOf('BLOCKED_CONFIRMATION_REQUIRED') !== EXIT.HUMAN) {
        return `BLOCKED_CONFIRMATION_REQUIRED 应登记为 EXIT.HUMAN (4)，实际 ${blockedExitOf('BLOCKED_CONFIRMATION_REQUIRED')}`
      }

      // flow cleanup & flow abort 缺 --confirm 均返回 EXIT.HUMAN (4)、保留 previewHash/checklist 且零绕过 Next:
      gitInit(dir)
      const stRes = await runAbsAsync(FLOW, [
        'start', '--task', 'cln-t1', '--slug', 'cln-t1', '--case', '2',
        '--agent', 'impl-1', '--no-issue', '--reason', '验证 cleanup 与 abort 退出码 4 契约', '--json',
      ], { cwd: dir })
      if (stRes.status !== 0) return `start 失败：${stRes.stderr}`

      const clnNoConf = await runAbsAsync(FLOW, ['cleanup', '--task', 'cln-t1', '--json'], { cwd: dir })
      if (clnNoConf.status !== EXIT.HUMAN) return `cleanup 缺 --confirm 应退 4，实为 ${clnNoConf.status}: ${clnNoConf.stdout}`
      const clnJson = JSON.parse(clnNoConf.stdout)
      if (!clnJson.previewHash || !clnJson.checklist || clnJson.waiting !== true) {
        return `cleanup --json 缺少 previewHash/checklist/waiting：${clnNoConf.stdout}`
      }
      if (JSON.stringify(clnJson.nextSteps ?? []).includes('--confirm') || clnJson.next) {
        return `cleanup 退 4 仍泄漏 --confirm 绕过 Next:：${clnNoConf.stdout}`
      }

      const abortNoConf = await runAbsAsync(FLOW, ['abort', '--task', 'cln-t1', '--json'], { cwd: dir })
      if (abortNoConf.status !== EXIT.HUMAN) return `abort 缺 --confirm 应退 4，实为 ${abortNoConf.status}: ${abortNoConf.stdout}`
      const abortJson = JSON.parse(abortNoConf.stdout)
      if (!abortJson.worktrees || abortJson.waiting !== true) {
        return `abort --json 缺少 worktrees/waiting：${abortNoConf.stdout}`
      }
      if (JSON.stringify(abortJson.nextSteps ?? []).includes('--confirm') || abortJson.next) {
        return `abort 退 4 仍泄漏 --confirm 绕过 Next:：${abortNoConf.stdout}`
      }

      // doc-plan-brief.mjs:247 绝不再使用 `${mainRoot}/${ledger.worktreePath}` 混拼分隔符
      const briefSrc = readFileSync(join(SKILL_ROOT, 'kit/skills/dev-plan/scripts/doc-plan-brief.mjs'), 'utf8')
      if (briefSrc.includes('`${mainRoot}/${ledger.worktreePath}`')) {
        return 'doc-plan-brief.mjs 仍使用模板字符串混拼 mainRoot 与 ledger.worktreePath'
      }
      // flow-merge.mjs 删 EXIT.HUMAN 下 --human-approved 绕过 Next:
      const mergeSrc = readFileSync(join(SKILL_ROOT, 'kit/skills/dev-flow/scripts/flow-merge.mjs'), 'utf8')
      if (/merge --task \$\{taskId\} --human-approved/.test(mergeSrc)) {
        return 'flow-merge.mjs 仍残留 EXIT.HUMAN 下 --human-approved 绕过 Next:'
      }
      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['[VS1-C1/C2] 两段式 pendingReviews 抗压缩重入、docSha 漂移失效、master-prd 合法继承与 5 项漂移重拦、repo-autonomous 与 platform-oob', async () => {
    const dir = tmpProject({
      '.gitignore': '.worktrees/\n',
      'AGENTS.md': makeAgentsMd(),
      'docs/TDD.md': '# TDD\n\n## 背景\n基线架构说明。\n',
      'src/app.mjs': 'export const ok = 1\n',
    })
    try {
      gitInit(dir)
      mkdirSync(join(dir, 'docs', 'specs'), { recursive: true })
      mkdirSync(join(dir, 'docs', 'prd'), { recursive: true })
      const specRel = 'docs/specs/261203-two-stage-spec.md'
      writeFileSync(join(dir, specRel), makeValidSpec({ slug: 'two-stage' }), 'utf8')
      const cp = await runAbsAsync(DOC_PLAN, ['critique-pass', '--file', specRel, '--reviewer', 'critic-1', '--round', '1', '--json'], { cwd: dir })
      if (cp.status !== 0) return `critique-pass 失败：${cp.stderr}`

      // 后门 ① & ⑩：首次调用即使直接偷带 --human-approved --reason 也必须先写 pendingReviews 并退 4
      const firstSneak = await runAbsAsync(DOC_PLAN, [
        'approve', '--file', specRel, '--human-approved', '--reason', '我自己先填一段很长的批准理由企图首次调用就绕过呈递', '--json',
      ], { cwd: dir })
      if (firstSneak.status !== EXIT.HUMAN) {
        return `后门⑩ 未拦截首调偷带 --human-approved：exit=${firstSneak.status} out=${firstSneak.stdout}`
      }
      const p1 = JSON.parse(firstSneak.stdout)
      if (p1.code !== 'BLOCKED_HUMAN_APPROVAL_REQUIRED' || !Array.isArray(p1.reviewArtifacts) || p1.reviewArtifacts.length === 0 || !p1.presentationSha) {
        return `首次退 4 缺少 reviewArtifacts 或 presentationSha：${firstSneak.stdout}`
      }
      if (p1.next || (p1.nextSteps && p1.nextSteps.length > 0)) {
        return `首次退 4 泄漏了绕过 Next:：${firstSneak.stdout}`
      }

      // 后门 ⑩：二次重入但传水话短理由 "ok" 仍被拦截
      const shallowRetry = await runAbsAsync(DOC_PLAN, [
        'approve', '--file', specRel, '--human-approved', '--reason', 'ok', '--json',
      ], { cwd: dir })
      if (shallowRetry.status === 0) return `短水话 --reason "ok" 未被拦截：${shallowRetry.stdout}`

      // 正向：二次重入（模拟长对话压缩/换代理后）凭匹配 presentationSha + 实质用户原话成功批准并落盘 authGrant v2
      const secondOk = await runAbsAsync(DOC_PLAN, [
        'approve', '--file', specRel, '--human-approved', '--reason', '已审阅方案规格书与验收标准，同意按 two-way 方案推进实施', '--json',
      ], { cwd: dir })
      if (secondOk.status !== 0) return `二段人类确认 approve 失败：exit=${secondOk.status} err=${secondOk.stderr} out=${secondOk.stdout}`

      // 后门 ⑩：批准后修改正文，原有 doc authGrant 因 docSha 漂移失效，verifyPlanApprovalState 必拦
      const { verifyPlanApprovalState, readAuthGrantStore } = await import('../../kit/skills/lib/doc-approval.mjs')
      const storeAfter = readAuthGrantStore(dir)
      if (storeAfter.schemaVersion !== 2) return `auth-grants.json 未升级至 schemaVersion 2：${JSON.stringify(storeAfter)}`
      writeFileSync(join(dir, specRel), readFileSync(join(dir, specRel), 'utf8').replace('导出确定性函数并由单测验证。', '导出确定性函数并私自新增未审范围。'), 'utf8')
      const drifted = verifyPlanApprovalState({ mainRoot: dir, docRoot: dir, docRel: specRel })
      if (drifted.ok) return '批准后修改正文，verifyPlanApprovalState 未因 docSha/critique 漂移拦截'

      // master-prd 授权：合法子切片无缝继承 vs 5 项漂移任一重拦退 4
      const prdRel = 'docs/prd/261203-master-demo-prd.md'
      writeFileSync(join(dir, prdRel), makeMasterPrd({ slug: 'master-demo', slices: ['slice-ok', 'slice-oneway', 'slice-hr'] }), 'utf8')
      const prdCp = await runAbsAsync(DOC_PLAN, ['critique-pass', '--file', prdRel, '--reviewer', 'critic-m1', '--round', '1', '--json'], { cwd: dir })
      if (prdCp.status !== 0) return `PRD critique-pass 失败：${prdCp.stderr}`
      const authMaster = await runAbsAsync(DOC_PLAN, [
        'authorize', '--auth-scope', 'master-prd', '--file', prdRel,
        '--reason', '维护者已审阅总控 PRD 并授权按已规划切片顺序推进实施', '--json',
      ], { cwd: dir })
      if (authMaster.status !== 0) return `doc-plan authorize master-prd 失败：${authMaster.stderr || authMaster.stdout}`
      const prdApprove = await runAbsAsync(DOC_PLAN, ['approve', '--file', prdRel, '--json'], { cwd: dir })
      if (prdApprove.status !== 0) return `持有 master-prd 授权批准总控 PRD 失败：${prdApprove.stderr || prdApprove.stdout}`

      // 合法子切片 slice-ok 无漂移直接继承放行（无需再次退 4）
      const sliceOkRel = 'docs/specs/261203-slice-ok-spec.md'
      writeFileSync(join(dir, sliceOkRel), makeValidSpec({ slug: 'slice-ok', relatedPrd: '../prd/261203-master-demo-prd.md' }), 'utf8')
      await runAbsAsync(DOC_PLAN, ['critique-pass', '--file', sliceOkRel, '--reviewer', 'critic-s1', '--round', '1', '--json'], { cwd: dir })
      const sliceOkApprove = await runAbsAsync(DOC_PLAN, ['approve', '--file', sliceOkRel, '--json'], { cwd: dir })
      if (sliceOkApprove.status !== 0) return `合法子切片继承 master-prd 授权失败：${sliceOkApprove.stderr || sliceOkApprove.stdout}`

      // 漂移 2（未规划野切片）-> 退 4
      const rogueRel = 'docs/specs/261203-slice-rogue-spec.md'
      writeFileSync(join(dir, rogueRel), makeValidSpec({ slug: 'slice-rogue', relatedPrd: '../prd/261203-master-demo-prd.md' }), 'utf8')
      await runAbsAsync(DOC_PLAN, ['critique-pass', '--file', rogueRel, '--reviewer', 'critic-s2', '--round', '1', '--json'], { cwd: dir })
      const rogueRes = await runAbsAsync(DOC_PLAN, ['approve', '--file', rogueRel, '--json'], { cwd: dir })
      if (rogueRes.status !== EXIT.HUMAN) return `漂移2 未规划野切片未退 4：exit=${rogueRes.status}`

      // 漂移 3（门型升格 one-way）-> 退 4
      const owRel = 'docs/specs/261203-slice-oneway-spec.md'
      writeFileSync(join(dir, owRel), makeValidSpec({ slug: 'slice-oneway', doorType: 'one-way', relatedPrd: '../prd/261203-master-demo-prd.md' }), 'utf8')
      await runAbsAsync(DOC_PLAN, ['critique-pass', '--file', owRel, '--reviewer', 'critic-s3', '--round', '1', '--json'], { cwd: dir })
      const owRes = await runAbsAsync(DOC_PLAN, ['approve', '--file', owRel, '--json'], { cwd: dir })
      if (owRes.status !== EXIT.HUMAN) return `漂移3 one-way 子切片未退 4：exit=${owRes.status}`

      // 漂移 4（引入总控未声明的高风险路径）-> 退 4
      const hrRel = 'docs/specs/261203-slice-hr-spec.md'
      writeFileSync(join(dir, hrRel), makeValidSpec({ slug: 'slice-hr', highRiskPaths: ['.github/workflows/'], relatedPrd: '../prd/261203-master-demo-prd.md' }), 'utf8')
      await runAbsAsync(DOC_PLAN, ['critique-pass', '--file', hrRel, '--reviewer', 'critic-s4', '--round', '1', '--json'], { cwd: dir })
      const hrRes = await runAbsAsync(DOC_PLAN, ['approve', '--file', hrRel, '--json'], { cwd: dir })
      if (hrRes.status !== EXIT.HUMAN) return `漂移4 新增高风险路径子切片未退 4：exit=${hrRes.status}`

      // 漂移 5（docs/TDD.md 发生漂移）-> 退 4
      writeFileSync(join(dir, 'docs/TDD.md'), '# TDD\n\n## 背景\n基线架构已发生重大变更。\n', 'utf8')
      const tddDriftCheck = verifyPlanApprovalState({ mainRoot: dir, docRoot: dir, docRel: sliceOkRel })
      if (tddDriftCheck.ok || tddDriftCheck.exitCode !== EXIT.HUMAN) {
        return `漂移5 TDD 变更后未重拦继承授权：${JSON.stringify(tddDriftCheck)}`
      }

      // 漂移 1（父 PRD 正文改稿）-> 退 4
      writeFileSync(join(dir, 'docs/TDD.md'), '# TDD\n\n## 背景\n基线架构说明。\n', 'utf8')
      writeFileSync(join(dir, prdRel), readFileSync(join(dir, prdRel), 'utf8') + '\n- 事后修改父 PRD 目标\n', 'utf8')
      const prdDriftCheck = verifyPlanApprovalState({ mainRoot: dir, docRoot: dir, docRel: sliceOkRel })
      if (prdDriftCheck.ok || prdDriftCheck.exitCode !== EXIT.HUMAN) {
        return `漂移1 父 PRD 改稿后未重拦继承授权：${JSON.stringify(prdDriftCheck)}`
      }

      // repo-autonomous：普通 two-way Case 4 SPEC 放行，但 one-way 红线仍退 4
      const dirAuto = tmpProject({ '.gitignore': '.worktrees/\n', 'AGENTS.md': makeAgentsMd(), 'src/app.mjs': 'export const a = 1\n' })
      try {
        gitInit(dirAuto)
        mkdirSync(join(dirAuto, 'docs', 'specs'), { recursive: true })
        const authRepo = await runAbsAsync(DOC_PLAN, [
          'authorize', '--auth-scope', 'repo-autonomous',
          '--reason', '维护者显式授予本仓本轮迭代常规 two-way 方案自动审批权限', '--json',
        ], { cwd: dirAuto })
        if (authRepo.status !== 0) return `authorize repo-autonomous 失败：${authRepo.stderr || authRepo.stdout}`
        const sTwo = 'docs/specs/261203-auto-two-spec.md'
        const sOne = 'docs/specs/261203-auto-one-spec.md'
        writeFileSync(join(dirAuto, sTwo), makeValidSpec({ slug: 'auto-two', doorType: 'two-way' }), 'utf8')
        writeFileSync(join(dirAuto, sOne), makeValidSpec({ slug: 'auto-one', doorType: 'one-way' }), 'utf8')
        await runAbsAsync(DOC_PLAN, ['critique-pass', '--file', sTwo, '--reviewer', 'c-a1', '--round', '1', '--json'], { cwd: dirAuto })
        await runAbsAsync(DOC_PLAN, ['critique-pass', '--file', sOne, '--reviewer', 'c-a2', '--round', '1', '--json'], { cwd: dirAuto })
        const rTwo = await runAbsAsync(DOC_PLAN, ['approve', '--file', sTwo, '--json'], { cwd: dirAuto })
        if (rTwo.status !== 0) return `repo-autonomous 未放行常规 two-way SPEC：${rTwo.stderr || rTwo.stdout}`
        const rOne = await runAbsAsync(DOC_PLAN, ['approve', '--file', sOne, '--json'], { cwd: dirAuto })
        if (rOne.status !== EXIT.HUMAN) return `repo-autonomous 竟放行了 one-way 红线 SPEC：exit=${rOne.status}`

        // platform-oob：仅凭 --oob-ref 直接放行
        const oobSpec = 'docs/specs/261203-oob-spec.md'
        writeFileSync(join(dirAuto, oobSpec), makeValidSpec({ slug: 'oob', doorType: 'one-way' }), 'utf8')
        await runAbsAsync(DOC_PLAN, ['critique-pass', '--file', oobSpec, '--reviewer', 'c-a3', '--round', '1', '--json'], { cwd: dirAuto })
        const rOob = await runAbsAsync(DOC_PLAN, ['approve', '--file', oobSpec, '--oob-ref', 'https://github.com/org/repo/issues/99#issuecomment-1', '--json'], { cwd: dirAuto })
        if (rOob.status !== 0) return `platform-oob 凭 --oob-ref 审批失败：${rOob.stderr || rOob.stdout}`
      } finally { rmTree(dirAuto) }

      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['[VS1-C2] 12 处防绕过后门全量对抗测试（②③④⑤⑥⑦⑧⑨⑪⑫）', async () => {
    const dir = tmpProject({
      '.gitignore': '.worktrees/\n',
      'AGENTS.md': makeAgentsMd(),
      'src/app.mjs': 'export const ok = 1\n',
    })
    try {
      gitInit(dir)
      mkdirSync(join(dir, 'docs', 'specs'), { recursive: true })
      mkdirSync(join(dir, 'docs', 'prd'), { recursive: true })

      // 后门 ②：裸写 YAML plan_mode: autonomous 不可跳过人类确认
      const s2 = 'docs/specs/261203-backdoor2-spec.md'
      writeFileSync(join(dir, s2), makeValidSpec({ slug: 'backdoor2', planModeLine: 'plan_mode: autonomous' }), 'utf8')
      await runAbsAsync(DOC_PLAN, ['critique-pass', '--file', s2, '--reviewer', 'c-b2', '--round', '1', '--json'], { cwd: dir })
      const b2Res = await runAbsAsync(DOC_PLAN, ['approve', '--file', s2, '--json'], { cwd: dir })
      if (b2Res.status !== EXIT.HUMAN) return `后门② 裸写 plan_mode: autonomous 绕过了人类审批：exit=${b2Res.status}`

      // 后门 ③：裸改 YAML status: approved + approved: true（无 authGrant）被退场门禁与 flow start 拦截
      const s3 = 'docs/specs/261203-backdoor3-spec.md'
      const rawS3 = makeValidSpec({ slug: 'backdoor3', status: 'approved', approved: true })
      const shaS3 = critiqueTextFingerprint(rawS3)
      writeFileSync(join(dir, s3), makeValidSpec({
        slug: 'backdoor3', status: 'approved', approved: true, planCritique: `passed (reviewer=c-b3, round=1, sha=${shaS3})`,
      }), 'utf8')
      const gate3 = evaluatePlanExitGate(dir, { caseType: 4, slug: 'backdoor3', taskId: 'backdoor3', docs: { spec: s3 } })
      if (!gate3.blocked) return '后门③ 裸改 YAML approved: true（无 authGrant）未被 evaluatePlanExitGate 拦截'

      // 后门 ④：新文件手填无 sha= 的 passed 戳被拦截（历史已提交老文件才豁免）
      const s4New = 'docs/specs/261203-backdoor4-new-spec.md'
      writeFileSync(join(dir, s4New), makeValidSpec({
        slug: 'backdoor4-new', status: 'approved', approved: true, planCritique: 'passed (reviewer=fake, round=1)',
      }), 'utf8')
      const basis4 = resolveApprovalBasis({
        rel: s4New, kind: 'spec', docType: 'spec', repoRoot: dir,
        text: readFileSync(join(dir, s4New), 'utf8'),
        data: { kind: 'spec', status: 'approved', approved: true, plan_critique: 'passed (reviewer=fake, round=1)' },
      })
      if (basis4.hasBasis) return `后门④ 新增文档手填无 sha= passed 竟被放行：${JSON.stringify(basis4)}`

      // 后门 ⑥：非外部 PR 传 --pr-ref 不可跳过规划退场门禁
      const gate6 = evaluatePlanExitGate(dir, {
        caseType: 4, slug: 'backdoor3', taskId: 'backdoor3', docs: { spec: s3 }, reusePrRef: true, role: 'maintainer',
      })
      if (!gate6.blocked) return '后门⑥ 非外部 PR 传 --pr-ref 竟跳过了规划退场门禁'
      const gate6Ext = evaluatePlanExitGate(dir, {
        caseType: 4, slug: 'backdoor3', taskId: 'backdoor3', docs: { spec: s3 }, reusePrRef: true, role: 'inbound-external-pr',
      })
      if (gate6Ext.blocked) return '合法 inbound-external-pr 被误拦'

      // 后门 ⑪：syncDocsLifecycle 禁止外部直接写 approved: true / planCritique / approving status
      let b11Blocked = 0
      for (const patch of [{ approved: true }, { planCritique: 'passed (reviewer=x)' }, { status: 'approved' }]) {
        try {
          await syncDocsLifecycle(dir, { slugOrPath: s2, ...patch })
        } catch (err) {
          if (err?.code === 'BLOCKED_APPROVAL_HAS_SINGLE_ENTRY') b11Blocked += 1
        }
      }
      if (b11Blocked !== 3) return `后门⑪ syncDocsLifecycle 未全部拦截外部直写审批态（拦截 ${b11Blocked}/3）`

      // 后门 ⑧：未消费高档 triage 换 slug 降档必须拦截，已消费高档 triage 对新无关任务放行
      recordTriageDecision(dir, { caseType: 4, summary: 'complex cross module contract change' })
      const b8Unconsumed = findBlockingTriageDowngrade(readSessionState(dir), {
        taskId: 'totally-other-slug', slug: 'totally-other-slug', summary: 'small fix', nextCase: 2, reason: '',
      })
      if (b8Unconsumed.ok || b8Unconsumed.code !== 'BLOCKED_TRIAGE_DOWNGRADE') {
        return `后门⑧ 未消费高档 triage 换 slug 降档未被拦截：${JSON.stringify(b8Unconsumed)}`
      }
      markTriageConsumed(dir, { taskId: 'real-task-1', slug: 'real-task-1' })
      const b8ConsumedNew = findBlockingTriageDowngrade(readSessionState(dir), {
        taskId: 'unrelated-bug-2', slug: 'unrelated-bug-2', summary: 'fix typo', nextCase: 2, reason: '',
      })
      if (!b8ConsumedNew.ok) return `已消费高档 triage 误拦了全新无关任务：${JSON.stringify(b8ConsumedNew)}`

      // 后门 ⑫ (skipped 无 sha 或 sha 漂移)：resolveApprovalBasis 必验 skipApproved.sha === currentSha
      const s12Skip = makeValidSpec({ slug: 'skip-sha', planCritique: 'skipped (reason=单会话紧急跳过评审验证说明)' })
      const basis12NoSha = resolveApprovalBasis({
        rel: 'docs/specs/261203-skip-sha-spec.md', kind: 'spec', docType: 'spec', repoRoot: dir,
        text: s12Skip, data: { kind: 'spec', plan_critique: 'skipped (reason=单会话紧急跳过评审验证说明)' },
        ledgerEntry: { skipApproved: { approved: true, humanApproved: true, hostMode: 'single-session', reason: '单会话紧急跳过评审验证说明' } },
      })
      if (basis12NoSha.hasBasis) return '后门⑫ skipApproved 缺 sha 竟被放行'

      // 后门 ⑤（--allow-plan-bootstrap 锁定 plan-only，混入业务代码 finalize 必拦）
      const bootStart = await runAbsAsync(FLOW, [
        'start', '--task', 'boot-sneak', '--slug', 'boot-sneak', '--case', '4',
        '--agent', 'impl-b5', '--allow-plan-bootstrap', '--no-issue', '--reason', '测试 bootstrap 锁定 plan-only 防转正', '--json',
      ], { cwd: dir })
      if (bootStart.status !== 0) return `bootstrap start 失败：${bootStart.stderr}`
      const bootWt = join(dir, '.worktrees', 'impl-boot-sneak')
      writeFileSync(join(bootWt, 'src/app.mjs'), 'export const ok = 999\n', 'utf8')
      gitSync(bootWt, ['add', 'src/app.mjs'])
      gitCommitFast(bootWt, 'feat: sneak code in bootstrap')
      const bootFin = await runAbsAsync(FLOW, ['finalize', '--task', 'boot-sneak', '--json'], { cwd: bootWt })
      if (bootFin.status === 0) return `后门⑤ --allow-plan-bootstrap 混入业务代码竟通过 finalize 并静默转正 impl：${bootFin.stdout}`

      // 后门 ⑨（复用旧账本改写 --spec 必重跑门禁）
      const reuseStart = await runAbsAsync(FLOW, [
        'start', '--task', 'reuse-b9', '--slug', 'reuse-b9', '--case', '2',
        '--agent', 'impl-b9', '--no-issue', '--reason', '测试旧账本复用重检规划门禁', '--json',
      ], { cwd: dir })
      if (reuseStart.status !== 0) return `reuse start 失败：${reuseStart.stderr}`
      const reuseSneak = await runAbsAsync(FLOW, [
        'start', '--task', 'reuse-b9', '--spec', s3, '--case', '4', '--json',
      ], { cwd: dir })
      if (reuseSneak.status === 0) return `后门⑨ 复用旧账本强塞未授权 --spec 未重跑门禁：${reuseSneak.stdout}`

      // 后门 ⑦（flow promote 拦截裸改 YAML 伪造审批的 SPEC）
      const sbStart = await runAbsAsync(FLOW, [
        'start', '--sandbox', '--task', 'sb-b7', '--slug', 'sb-b7', '--agent', 'impl-b7', '--json',
      ], { cwd: dir })
      if (sbStart.status !== 0) return `sandbox start 失败：${sbStart.stderr}`
      const sbWt = join(dir, '.worktrees', 'sandbox-sb-b7')
      writeFileSync(join(sbWt, 'src/app.mjs'), 'export const ok = 777\n', 'utf8')
      gitSync(sbWt, ['add', 'src/app.mjs'])
      gitCommitFast(sbWt, 'feat: sandbox change')
      const sbProm = await runAbsAsync(FLOW, ['promote', '--task', 'sb-b7', '--case', '4', '--spec', s3, '--json'], { cwd: sbWt })
      const sbPromJson = (() => { try { return JSON.parse(sbProm.stdout) } catch { return {} } })()
      if (sbProm.status === 0 && sbPromJson.outcome !== 'needs-spec' && sbPromJson.status !== 'sandbox-needs-spec') {
        return `后门⑦ flow promote 接受了裸改 YAML 无 authGrant 的伪造 SPEC：${sbProm.stdout}`
      }

      // 后门 ⑫（guard-check 兜底拦截 Case >= 4 无 SPEC 改码）
      const noSpecLedgerDir = join(dir, '.git', 'project-forge-flow', 'tasks')
      mkdirSync(noSpecLedgerDir, { recursive: true })
      const gWt = join(dir, '.worktrees', 'impl-reuse-b9')
      writeFileSync(join(noSpecLedgerDir, 'reuse-b9.json'), JSON.stringify({
        taskId: 'reuse-b9', slug: 'reuse-b9', caseType: 4, status: 'started',
        worktreePath: '.worktrees/impl-reuse-b9', branch: 'fix/reuse-b9', deliveryKind: 'impl', specFile: null,
      }, null, 2))
      const gCheck = evaluateGuardCheck({ repoRoot: gWt, stage: 'pre-commit', files: ['src/app.mjs'] })
      if (gCheck.allowed) return `后门⑫ guard-check 未兜底阻断 Case 4 无 SPEC 改码：${JSON.stringify(gCheck)}`

      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['[VS1-C3] kit/skills/lib/visual/ 独立动态懒加载边界与 verify-tools render --telemetry-spans 透传', async () => {
    const expectedVisual = [
      'kit/skills/lib/visual/index.mjs',
      'kit/skills/lib/visual/brief-store.mjs',
      'kit/skills/lib/visual/brief-controller.mjs',
      'kit/skills/lib/visual/viewmodel.mjs',
      'kit/skills/lib/visual/render.mjs',
    ]
    for (const rel of expectedVisual) {
      if (!existsSync(join(SKILL_ROOT, rel))) return `缺少迁入视觉模块：${rel}`
    }
    const retiredFlat = [
      'kit/skills/lib/visual-brief.mjs',
      'kit/skills/lib/visual-brief-store.mjs',
      'kit/skills/lib/visual-viewmodel.mjs',
      'kit/skills/lib/visual-html.mjs',
    ]
    for (const rel of retiredFlat) {
      if (existsSync(join(SKILL_ROOT, rel))) return `旧平铺视觉文件未删除：${rel}`
    }

    const briefSrc = readFileSync(join(SKILL_ROOT, 'kit/skills/dev-plan/scripts/doc-plan-brief.mjs'), 'utf8')
    const renderSrc = readFileSync(join(SKILL_ROOT, 'kit/skills/dev-verify-tools/scripts/verify-tools-render.mjs'), 'utf8')
    const staticVisualRe = /^\s*import\s+[\s\S]*?from\s+['"][^'"]*visual/m
    if (staticVisualRe.test(briefSrc)) return 'doc-plan-brief.mjs 仍存在顶层静态导入 visual/'
    if (staticVisualRe.test(renderSrc)) return 'verify-tools-render.mjs 仍存在顶层静态导入 visual/'
    if (!briefSrc.includes("import('../../lib/visual/index.mjs')")) return 'doc-plan-brief.mjs 未改为动态懒加载 visual/index.mjs'
    if (!renderSrc.includes("import('../../lib/visual/index.mjs')")) return 'verify-tools-render.mjs 未改为动态懒加载 visual/index.mjs'

    const storeSrc = readFileSync(join(SKILL_ROOT, 'kit/skills/lib/visual/brief-store.mjs'), 'utf8')
    if (/\bexport\s+function\s+formatClickableFileUri\b/.test(storeSrc)) {
      return 'visual/brief-store.mjs 仍保留重复 formatClickableFileUri 定义，未改从 ../cli-envelope.mjs 导入'
    }

    // verify-tools render 透传 --telemetry-spans
    const dir = tmpProject({
      'src/app.mjs': 'export const ok = 1\n',
      'docs/feature-map.json': JSON.stringify({
        version: 2,
        domains: [{ id: 'core', title: 'Core' }],
        features: [{ id: 'app', domain: 'core', title: 'App', entrypoints: ['src/app.mjs'], modules: ['src/app.mjs'], dependsOn: [] }],
      }, null, 2),
      'spans.json': JSON.stringify({ spans: [{ name: 'boot', startMs: 0, durationMs: 12 }] }),
    })
    try {
      gitInit(dir)
      const ren = await runAbsAsync(VERIFY_TOOLS, ['render', '--dir', dir, '--telemetry-spans', 'spans.json', '--json'], { cwd: dir })
      if (ren.status !== 0) return `verify-tools render --telemetry-spans 失败：${ren.stderr || ren.stdout}`
      const parsed = JSON.parse(ren.stdout)
      if (!Array.isArray(parsed.telemetrySpans) || parsed.telemetrySpans.length !== 1) {
        return `verify-tools render 未透传 telemetrySpans：${ren.stdout}`
      }
      return true
    } finally { rmTree(dir) }
  }])
}
