/**
 * fixtures-ux-collab-deentropy.mjs —— 全生命周期协作面一致性、UX 断裂点根治与核心降熵单源化正反双向夹具。
 *
 * 覆盖 C1–C6 全部正反双向行为断言，供 `fixtures.mjs --only ux-collab-deentropy` 与 `I1341..I1350` 故障注入实证。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  formatEngineCommand, quoteCliArg, resolveEngineScript,
} from '../lib/text.mjs'
import { toMarkdown } from '../lib/render.mjs'
import { survey } from '../survey.mjs'
import { computeS3NextStep } from '../lib/survey-questions.mjs'
import { buildRepoFileWebUrl } from '../../kit/skills/lib/platform-registry.mjs'
import {
  formatDocPathList, projectCriteriaLifecycleState, renderCriteriaProgressChecklist,
} from '../../kit/skills/lib/collab-render.mjs'
import { syncCollaborationSurfaces } from '../../kit/skills/lib/collab-sync.mjs'
import { extractPlanDocContext } from '../../kit/skills/lib/doc-snapshot.mjs'
import {
  findHostAbsolutePathLeaks, redactHostAbsolutePaths, stripHtmlCommentsOutsideFences,
} from '../../kit/skills/lib/markdown-scan.mjs'
import { hydratePrTemplateBody } from '../../kit/skills/lib/pr-template-hydrate.mjs'
import { syncFaultInjectionSelfCheckLine } from '../../kit/skills/lib/pr-selfcheck.mjs'
import {
  buildPostVerifyNextSteps, buildSubmitNextSteps, formatFlowStartCommand,
} from '../../kit/skills/lib/workflow-helpers.mjs'
import {
  evaluateNextState, runLowRiskDocStaticCheck,
} from '../../kit/skills/lib/workflow-policy.mjs'
import { resolveRecordNextSteps } from '../../kit/skills/dev-review/scripts/review-empirical-state.mjs'
import { sniffLayeredCommands } from '../../kit/skills/lib/profile-sniffer.mjs'
import { discoverEvergreenDocs } from '../../kit/skills/lib/profile.mjs'
import { collectTddFacts } from '../../kit/skills/lib/tdd-facts.mjs'
import { LOCKFILE_NAMES } from '../../kit/skills/lib/static-gates.mjs'
import { PF_MANIFEST_REL } from '../../kit/skills/lib/tool-owned.mjs'
import { TERMINAL_DOC_STATUSES, TERMINAL_TASK_STATUSES, readTaskLedger, writeTaskLedger } from '../../kit/skills/lib/ledger.mjs'
import { evaluatePlanExitGate } from '../../kit/skills/lib/plan-exit-gate.mjs'
import { runEditGate } from '../../kit/skills/dev-edit/scripts/edit-gate.mjs'
import { resolveRepoRoots } from '../../kit/skills/lib/git.mjs'
import { handleStart } from '../../kit/skills/dev-flow/scripts/flow-inspect.mjs'
import { handleVerify } from '../../kit/skills/dev-flow/scripts/flow-lifecycle.mjs'
import { handleCleanup, handleMerge } from '../../kit/skills/dev-flow/scripts/flow-merge.mjs'
import { handleRecord } from '../../kit/skills/dev-review/scripts/review-ledger.mjs'
import {
  gitCommitFast, gitInit, gitSync, issueTokenFor, rmTree, runAbsAsync, runNode, seedExploredFor, tmpProject,
} from './fixtures-helpers.mjs'

async function withQuietIo(fn) {
  const origOut = process.stdout.write.bind(process.stdout)
  const origErr = process.stderr.write.bind(process.stderr)
  let out = ''
  let err = ''
  process.stdout.write = (c) => { out += String(c); return true }
  process.stderr.write = (c) => { err += String(c); return true }
  try {
    const res = await fn()
    return { res, out, err }
  } finally {
    process.stdout.write = origOut
    process.stderr.write = origErr
  }
}

export function registerUxCollabDeentropyCases(cases) {
  // C1: 全生命周期协作面 4 项一致性（待审口径/折叠头/列表富链接与 blob 链接/故障注入自查与自动回勾/建单标题同源）
  cases.push(['[ux-collab-deentropy][C1] 协作面待审进度、统一折叠头、blob 文档链接、故障注入自动回勾与 SPEC 标题同源', async () => {
    const crits = Array.from({ length: 6 }, (_, i) => ({ id: `C${i + 1}`, checked: true, text: `条款 ${i + 1}` }))
    const subProj = projectCriteriaLifecycleState({ stage: 'submitted', criteria: crits, round: 1 })
    const rewProj = projectCriteriaLifecycleState({ stage: 'reworked', criteria: crits, round: 2 })
    if (subProj.summaryLine !== '独立审查待验 0/6（实施自检已完成，审查通过后自动勾选）'
      || rewProj.summaryLine !== '独立审查待验 0/6（Round 2，实施自检已完成，审查通过后自动勾选）') {
      return `C1.1 待审进度口径不符：sub=${subProj.summaryLine} | rew=${rewProj.summaryLine}`
    }
    const folded = renderCriteriaProgressChecklist({ criteria: crits })
    if (!folded.folded || !folded.block.includes('<summary>查看全部 6 条验收标准</summary>')) {
      return `C1.1 折叠标题未统一为查看全部 N 条验收标准：\n${folded.block}`
    }

    // C1.2: 5 平台 blob URL + 安全协议拦截 + local-only 回退反引号
    const ghUrl = buildRepoFileWebUrl({ providerId: 'github', repoSlug: 'acme/app', ref: 'feat/x', filePath: 'docs/specs/a b.md' })
    const glUrl = buildRepoFileWebUrl({ providerId: 'gitlab', repoSlug: 'acme/app', ref: 'main', filePath: 'docs/specs/a.md' })
    const gtUrl = buildRepoFileWebUrl({ providerId: 'gitea', repoSlug: 'acme/app', host: 'git.demo.test', ref: 'main', filePath: 'docs/specs/a.md' })
    const badUrl = buildRepoFileWebUrl({ providerId: 'github', repoSlug: 'acme/app', host: 'javascript:alert(1)', ref: 'main', filePath: 'docs/a.md' })
    if (ghUrl !== 'https://github.com/acme/app/blob/feat/x/docs/specs/a%20b.md'
      || glUrl !== 'https://gitlab.com/acme/app/-/blob/main/docs/specs/a.md'
      || gtUrl !== 'https://git.demo.test/acme/app/src/branch/main/docs/specs/a.md'
      || badUrl !== null) {
      return `C1.2 buildRepoFileWebUrl 多平台或安全边界异常：${JSON.stringify({ ghUrl, glUrl, gtUrl, badUrl })}`
    }
    const localDocFmt = formatDocPathList(['docs/specs/a.md'], { remoteTarget: null, ref: 'main' })
    if (localDocFmt !== '`docs/specs/a.md`') return `C1.2 local-only 未保留反引号：${localDocFmt}`

    // C1.2 + C1.3: PR 水合列表化关联工单/文档 + 故障注入待审态 -> review_passed/merged 非全量刷新自动回勾并切默认分支链接
    const dir = tmpProject({
      'docs/specs/261130-issue77-demo-spec.md': [
        '---', 'kind: spec', 'status: approved', 'issue: 77', '---', '',
        '# 协作面一致性根治 — 功能设计规范（SPEC）', '',
        '## 五、冻结的验收标准', '', '- [x] C1: 完成全部核验',
      ].join('\n'),
    })
    try {
      const ctxH1 = extractPlanDocContext(dir, ['docs/specs/261130-issue77-demo-spec.md'])
      if (ctxH1.title !== '协作面一致性根治') {
        return `C1.4 extractPlanDocContext 未从 H1 回退剥离 SPEC 后缀：${ctxH1.title}`
      }
      const ledger = {
        taskId: 'c1-t', caseType: 4, role: 'maintainer', providerId: 'github', account: 'alice',
        branch: 'feat/c1', baseBranch: 'main', prNumber: 9, linkedIssues: [77],
        specFile: 'docs/specs/261130-issue77-demo-spec.md',
        issueContext: [{ number: 77, title: '协作面一致性根治', url: 'https://github.com/acme/app/issues/77' }],
        lastVerifyExitCode: 0, verifiedHead: 'aaa1111',
      }
      const remoteTarget = { providerId: 'github', repoSlug: 'acme/app', host: 'github.com' }
      let prBody = hydratePrTemplateBody({
        repoRoot: dir, taskId: 'c1-t', ledger, remoteTarget,
        policy: { riskTier: 'high', faultInjectionRequired: true },
        profile: { hasDevProfile: true, fullTest: 'npm test', explicitNone: new Set() },
        currentHead: 'aaa1111', changedFiles: ['src/x.mjs'], criteriaStage: 'submitted', round: 1,
      })
      if (!prBody.includes('- 关联工单：Fixes #77 — [协作面一致性根治](https://github.com/acme/app/issues/77)')
        || !prBody.includes('https://github.com/acme/app/blob/feat/c1/docs/specs/261130-issue77-demo-spec.md')
        || !prBody.includes('- [ ] 高风险两阶段故障注入（待独立审查执行并自动回勾）')) {
        return `C1.2/C1.3 待审 PR 正文格式异常：\n${prBody}`
      }
      const mockBk = {
        providerId: 'github',
        async getPr() { return { ok: true, author: 'alice', body: prBody } },
        async updatePrBody({ body }) { prBody = body; return { ok: true } },
        async getIssue() { return { ok: true, body: '## 验收标准\n\n- [ ] C1: 完成全部核验' } },
        async updateIssueBody() { return { ok: true } },
      }
      // review_passed 自动回勾故障注入自查行
      await syncCollaborationSurfaces({
        stage: 'review_passed', backend: mockBk, targetRepo: 'acme/app', mainRoot: dir, implRoot: dir,
        ledger: { ...ledger, faultRecord: { restoredAt: '2026-11-30T06:00:00Z' } },
        linkedIssues: [77], prNumber: 9, round: 1, verdict: 'pass', headSha: 'aaa1111', currentLogin: 'alice',
      })
      if (!prBody.includes('- [x] 高风险两阶段故障注入（独立审查已验证必红并干净还原 @ 2026-11-30T06:00:00Z）')) {
        return `C1.3 review_passed 非全量刷新未自动回勾故障注入行：\n${prBody}`
      }
      // merged 将 blob/<branch>/ 切换至 blob/main/
      await syncCollaborationSurfaces({
        stage: 'merged', backend: mockBk, targetRepo: 'acme/app', mainRoot: dir, implRoot: dir,
        ledger: { ...ledger, faultRecord: { restoredAt: '2026-11-30T06:00:00Z' } },
        linkedIssues: [77], prNumber: 9, round: 1, verdict: 'pass', headSha: 'aaa1111', mergeCommit: 'bbb2222', currentLogin: 'alice',
      })
      if (!prBody.includes('https://github.com/acme/app/blob/main/docs/specs/261130-issue77-demo-spec.md')
        || prBody.includes('/blob/feat/c1/')) {
        return `C1.2 merged 态未将文档链接切换至默认分支 main：\n${prBody}`
      }
      // 兼容旧标签原地升级
      const legacySync = syncFaultInjectionSelfCheckLine('## 自查\n- [ ] 高风险两阶段故障注入自查（故障注入待核：待完成）\n', '2026-11-30T06:01:00Z')
      if (!legacySync.changed || !legacySync.body.includes('- [x] 高风险两阶段故障注入（独立审查已验证必红并干净还原 @ 2026-11-30T06:01:00Z）')) {
        return `C1.3 旧版故障注入标签原地升级失败：\n${legacySync.body}`
      }
    } finally {
      rmTree(dir)
    }
    return true
  }])

  // C2: render.mjs needsHuman、equip --bootstrap-empty 后移首提、formatEngineCommand 与 commandChain 去分支保护
  cases.push(['[ux-collab-deentropy][C2] render needsHuman 修复、空目录起步零未跟踪文件、formatEngineCommand 与 commandChain', async () => {
    const sampleDir = tmpProject({ 'README.md': '# demo\n', 'package.json': JSON.stringify({ name: 'demo' }) })
    let baseFacts
    try {
      baseFacts = await survey(sampleDir)
      const mdHasHuman = toMarkdown({
        ...baseFacts,
        needsHuman: { required: true, count: 2, kinds: ['license', 'remote'] },
        questions: [{ id: 'q.license', title: '确认开源协议', text: '请选择 LICENSE' }],
      })
      if (mdHasHuman.includes('无待拍板项') || !mdHasHuman.includes('待拍板 2 项') || !mdHasHuman.includes('确认开源协议')) {
        return `C2.1 render.mjs 仍误判对象形态 needsHuman 为无待拍板项：\n${mdHasHuman}`
      }
      const mdNoHuman = toMarkdown({
        ...baseFacts,
        needsHuman: { required: false, count: 0, kinds: [] },
        questions: [],
      })
      if (!mdNoHuman.includes('无待拍板项')) return `C2.1 零待拍板反例未输出无待拍板项：\n${mdNoHuman}`
    } finally {
      rmTree(sampleDir)
    }

    // C2.3: formatEngineCommand 绝对路径 + 空格引号
    const spacedCmd = formatEngineCommand('equip.mjs', [quoteCliArg('/tmp/my space dir'), '--with-hooks'])
    if (!spacedCmd.includes(resolveEngineScript('equip.mjs')) || !spacedCmd.includes('"/tmp/my space dir"')) {
      return `C2.3 formatEngineCommand 未展开绝对脚本路径或未引号空格路径：${spacedCmd}`
    }

    // C2.4: commandChain 不含 protectBranchCommand 但字段仍保留
    const qRes = computeS3NextStep({
      ...baseFacts,
      target: { path: '/tmp/my app' },
      git: {
        ...(baseFacts.git ?? {}),
        present: true,
        localMode: false,
        remotes: [{ name: 'origin', url: 'https://github.com/a/b.git' }],
        role: 'maintainer',
        providerId: 'github',
        capabilities: { branchProtection: true },
      },
      conventions: { ...(baseFacts.conventions ?? {}), defaultBranch: 'main' },
      needsHuman: { required: false, count: 0, kinds: [] },
      questions: [],
      artifactPlan: [],
      gaps: [{ id: 'branch-protection' }],
      decisions: {},
    })
    if (!qRes.protectBranchCommand || !qRes.protectBranchCommand.includes('--protect-branch')) {
      return `C2.4 protectBranchCommand 字段丢失：${JSON.stringify(qRes)}`
    }
    if (String(qRes.text ?? '').includes('--protect-branch')) {
      return `C2.4 commandChain 仍违规过早串入 protectBranchCommand：${qRes.text}`
    }

    // C2.2: equip.mjs --bootstrap-empty 后移首次提交，交付即工作区 0 未跟踪文件
    const emptyDir = tmpProject({})
    try {
      const res = await runNode('equip.mjs', [emptyDir, '--bootstrap-empty', '--stack', 'node', '--with-hooks', '--no-backup'])
      if (res.status !== 0) return `C2.2 equip --bootstrap-empty 失败：${res.stderr}`
      const st = gitSync(emptyDir, ['status', '--porcelain'], { encoding: 'utf8' }).stdout.trim()
      if (st !== '') return `C2.2 空目录起步完成后工作区仍有未提交/未跟踪文件：\n${st}`
      const tracked = gitSync(emptyDir, ['ls-files'], { encoding: 'utf8' }).stdout
      if (!tracked.includes('AGENTS.md') || !tracked.includes('.agents/skills/.pf-manifest.json') || !tracked.includes('.githooks/pre-push')) {
        return `C2.2 首次提交未一并纳入 AGENTS.md/.agents/skills/.githooks：\n${tracked}`
      }
    } finally {
      rmTree(emptyDir)
    }
    return true
  }, 15000])

  // C3: 规划穿透与主文档排序、沙箱防孤立 PoC、三权分立 merge 硬门禁与单会话终审、cleanup 标志回显与 verify-tools 提示
  cases.push(['[ux-collab-deentropy][C3] 规划 worktree 穿透、防孤立 PoC、三权分立 merge、cleanup 标志回显与 verify-tools 提示', async () => {
    const dir = tmpProject({
      '.gitignore': '.worktrees/\n',
      'README.md': '# c3-demo\n',
      'AGENTS.md': '# c3-demo\n\n## Dev Profile\n\n```yaml\nquick-test: exit 0\nfull-test: exit 0\nsmoke-verify: none\nmerge-gate: exit 0\nhigh-risk: src/core/\n```\n',
      'src/core/app.mjs': 'export const v = 1\n',
    })
    gitInit(dir, { branch: 'main', name: 'alice', email: 'alice@example.com' })
    try {
      await runNode('equip.mjs', [dir, '--no-backup'])
      gitCommitFast(dir, 'chore: equip')

      // C3.1: init --kind pair 选 spec 为主文档；主仓运行 audit/clarify 透明穿透规划 worktree；审未批准 Todo 先引导审 SPEC
      const initPair = await runAbsAsync('kit/skills/dev-plan/scripts/doc-plan.mjs', [
        'init', '--kind', 'pair', '--slug', 'pen-feat', '--title', '穿透测试', '--agent', 'planner-1', '--json',
      ], { cwd: dir })
      if (initPair.status !== 0) return `C3.1 init pair 失败：${initPair.stderr}`
      const pairJson = JSON.parse(initPair.stdout)
      if (!String(pairJson.file ?? '').includes('docs/specs/')) {
        return `C3.1 pair 主文档应优先选 spec 而非 todo：${pairJson.file}`
      }
      const todoRel = pairJson.files.find((f) => f.includes('docs/todo/'))
      const todoAbs = join(pairJson.writeRoot, todoRel)
      writeFileSync(todoAbs, readFileSync(todoAbs, 'utf8').replace(/<[^>\n]+>/g, '已完成实证检查'), 'utf8')
      const audTodo = await runAbsAsync('kit/skills/dev-plan/scripts/doc-plan.mjs', ['audit', '--file', todoRel, '--json'], { cwd: dir })
      if (audTodo.status !== 0) return `C3.1 主仓 audit 未透明穿透规划 worktree：${audTodo.stdout} ${audTodo.stderr}`
      const audTodoJson = JSON.parse(audTodo.stdout)
      const audSteps = JSON.stringify(audTodoJson.nextSteps ?? [])
      if (/(?:flow\.mjs\\"|pf-run\.mjs\\"\s+flow)\s+start/.test(audSteps) || !/(?:doc-plan\.mjs\\"|pf-run\.mjs\\"\s+plan)\s+audit/.test(audSteps)) {
        return `C3.1 关联 SPEC 未批准时审 Todo 竟直接引导 flow start 或缺少 plan audit：${audSteps}`
      }

      // C3.2: 沙箱态未传 --task 推导 effTaskId 后复用沙箱 worktree 不建孤立 impl-*；非沙箱活跃外环任务不被误复用
      const sbStart = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [
        'start', '--task', 'sb-poc', '--slug', 'sb-poc', '--sandbox', '--agent', 'impl-sb', '--no-issue', '--reason', '验证沙箱防孤立 PoC', '--json',
      ], { cwd: dir })
      if (sbStart.status !== 0) return `C3.2 sandbox start 失败：${sbStart.stderr}`
      const sbInit = await runAbsAsync('kit/skills/dev-plan/scripts/doc-plan.mjs', [
        'init', '--kind', 'pair', '--slug', 'sb-poc', '--title', '沙箱转正', '--agent', 'planner-sb', '--json',
      ], { cwd: dir })
      if (sbInit.status !== 0) return `C3.2 沙箱隐式 slug init 失败：${sbInit.stderr}`
      const sbInitJson = JSON.parse(sbInit.stdout)
      if (!String(sbInitJson.worktreePath ?? '').includes('sandbox-sb-poc') || existsSync(join(dir, '.worktrees/impl-sb-poc'))) {
        return `C3.2 未复用沙箱工作树而新建孤立 impl worktree：${JSON.stringify(sbInitJson)}`
      }

      // C3.3 / C3.4 / C3.5: helper 单源验证
      const subNext = buildSubmitNextSteps({ taskId: 't-x', role: 'maintainer', policy: { independentReviewRequired: true }, hasDevReview: true })
      if (!String(subNext[0]?.text ?? '').includes('flow.mjs" next --task t-x --handoff')) {
        return `C3.3 buildSubmitNextSteps 未收口 next --handoff：${JSON.stringify(subNext)}`
      }
      const verSandbox = buildPostVerifyNextSteps({ taskId: 'sb-1', ledger: { sandboxMode: true }, policy: { requiredGates: ['gate'] }, evidence: {} })
      if (!String(verSandbox[0]?.text ?? '').includes('promote --task sb-1')) {
        return `C3.4 沙箱 verify 下一步未引导 promote：${JSON.stringify(verSandbox)}`
      }
      const verMissingGate = buildPostVerifyNextSteps({
        taskId: 'o-1', ledger: { sandboxMode: false, claimedBy: 'impl-1' },
        policy: { requiredGates: ['gate'] }, evidence: { gates: { quick: { exitCode: 0, headSha: 'abc' } } }, currentHead: 'abc',
      })
      if (!String(verMissingGate[0]?.text ?? '').includes('--mode gate')) {
        return `C3.4 外环缺 gate 档未引导 verify --mode gate：${JSON.stringify(verMissingGate)}`
      }
      const startCmd = formatFlowStartCommand({ taskId: 't-s', caseType: 3, todo: 'docs/todo/a.md' })
      if (!startCmd.includes('--agent <implId>')) return `C3.5 formatFlowStartCommand 缺少 --agent：${startCmd}`
      const recNext = resolveRecordNextSteps({ taskId: 't-r', verdict: 'pass', round: 1, role: 'maintainer', mainRoot: dir, reviewerId: 'rev-1' })
      if (!String(recNext[0] ?? '').includes('--agent rev-1')) return `C3.6 resolveRecordNextSteps 缺少 --agent rev-1：${JSON.stringify(recNext)}`

      // C3.6: 三权分立 merge 硬门禁（匿名 exit 2 / coordinator exit 3 / 非本轮审查者 exit 3 / 审查者本人放行 / 单会话人类终审）
      const roots = await resolveRepoRoots(dir)
      await withQuietIo(() => handleStart({ task: 'm3', case: '2', slug: 'm3', agent: 'impl-m3', 'no-issue': true, reason: '三权分立门禁测试', json: true }, roots))
      await seedExploredFor(dir, 'm3')
      const wtM3 = join(dir, '.worktrees/impl-m3')
      writeFileSync(join(wtM3, 'src/core/app.mjs'), 'export const v = 2\n', 'utf8')
      gitCommitFast(wtM3, 'feat: m3')
      await withQuietIo(() => handleVerify({ task: 'm3', mode: 'gate', json: true }, roots))
      const tokM3 = await issueTokenFor(dir, 'm3', 1)
      await withQuietIo(() => handleRecord({ task: 'm3', round: '1', verdict: 'pass', 'reviewer-id': 'rev-m3', 'review-token': tokM3, evidence: 'gate exit 0', json: true }, roots))
      const mAnon = await withQuietIo(() => handleMerge({ task: 'm3', json: true }, roots))
      const mCoord = await withQuietIo(() => handleMerge({ task: 'm3', agent: 'coordinator', json: true }, roots))
      const mOther = await withQuietIo(() => handleMerge({ task: 'm3', agent: 'rev-other', json: true }, roots))
      if (mAnon.res.exitCode !== 2 || mAnon.res.code !== 'BLOCKED_MISSING_ACTOR'
        || mCoord.res.exitCode !== 3 || mCoord.res.code !== 'BLOCKED_ROLE_CANNOT_MERGE'
        || mOther.res.exitCode !== 3 || mOther.res.code !== 'BLOCKED_ROLE_CANNOT_MERGE') {
        return `C3.6 三权分立拦截异常：anon=${JSON.stringify(mAnon.res)}, coord=${JSON.stringify(mCoord.res)}, other=${JSON.stringify(mOther.res)}`
      }
      const mPass = await withQuietIo(() => handleMerge({ task: 'm3', agent: 'rev-m3', json: true }, roots))
      if (mPass.res.exitCode !== 0) return `C3.6 独立审查者 rev-m3 直合失败：${mPass.err}`

      // C3.6 单会话人类终审：空洞理由报 BLOCKED_SHALLOW_OVERRIDE_REASON(2)，实质理由放行并写 singleSessionHumanMerge
      const ssStart = await withQuietIo(() => handleStart({ task: 'ss1', case: '2', slug: 'ss1', agent: 'impl-ss', 'no-issue': true, reason: '离线回归夹具聚焦 flow.mjs merge 单会话人类终审门禁验证，退出码由单测直接实证', json: true }, roots))
      if (ssStart.res.exitCode !== 0) return `C3.6 ss1 start 失败：exit=${ssStart.res.exitCode} err=${ssStart.err} out=${ssStart.out}`
      await seedExploredFor(dir, 'ss1')
      const wtSs = join(dir, '.worktrees/impl-ss1')
      writeFileSync(join(wtSs, 'src/core/app.mjs'), 'export const v = 3\n', 'utf8')
      gitCommitFast(wtSs, 'feat: ss1')
      await withQuietIo(() => handleVerify({ task: 'ss1', mode: 'gate', json: true }, roots))
      const ssShallow = await withQuietIo(() => handleMerge({ task: 'ss1', 'host-mode': 'single-session', 'human-approved': true, reason: 'ok', json: true }, roots))
      if (ssShallow.res.exitCode !== 2 || ssShallow.res.code !== 'BLOCKED_SHALLOW_OVERRIDE_REASON') {
        return `C3.6 单会话空洞理由未拦截：${JSON.stringify(ssShallow.res)}`
      }
      const ssOk = await withQuietIo(() => handleMerge({
        task: 'ss1', 'host-mode': 'single-session', 'human-approved': true,
        reason: '单会话已完成全量门禁实证与 diff 逐行人工核验，省略独立审查的代价由维护者现场核查兜底', json: true,
      }, roots))
      if (ssOk.res.exitCode !== 0 || !readTaskLedger(dir, 'ss1')?.singleSessionHumanMerge?.reason) {
        return `C3.6 单会话人类终审放行或审计记录失败：${ssOk.err}`
      }

      // C3.7: cleanup 预演回显 --keep-branch --only-review-worktree、切换 EXIT.HUMAN(4) 无绕过 Next 且 previewHash 匹配
      const clPrev = await withQuietIo(() => handleCleanup({ task: 'm3', 'keep-branch': true, 'only-review-worktree': true, json: true }, roots))
      const clPrevJson = JSON.parse(clPrev.out)
      const clPrompt = JSON.stringify({
        preservedFlags: clPrevJson.preservedFlags ?? [],
        promptLines: clPrevJson.humanReview?.promptLines ?? [],
        previewHash: clPrevJson.previewHash ?? '',
      })
      if (clPrev.res.exitCode !== 4 || clPrevJson.waiting !== true || (clPrevJson.nextSteps ?? []).length !== 0
        || !clPrompt.includes('--only-review-worktree') || !clPrompt.includes('--keep-branch') || !clPrevJson.previewHash) {
        return `C3.7 cleanup 预演未切换 EXIT.HUMAN(4) 或未回显保留标志/previewHash：exit=${clPrev.res.exitCode} json=${clPrev.out}`
      }

      // C3.8: verify-tools run 文本模式渲染 unblockHints（先采基线再删改导出符号触发高风险过时阻断）
      mkdirSync(join(dir, 'scripts'), { recursive: true })
      mkdirSync(join(dir, 'docs'), { recursive: true })
      writeFileSync(join(dir, 'scripts/vt-ok.mjs'), 'console.log("vt-ok")\n', 'utf8')
      writeFileSync(join(dir, 'docs/feature-map.json'), JSON.stringify({
        version: 1,
        features: [{
          id: 'f-demo', domain: 'core', title: 'Demo', summary: 'Demo', entrypoints: ['src/core/app.mjs'],
          verificationTools: [{ id: 'vt-ok', kind: 'cli-e2e', script: 'scripts/vt-ok.mjs', command: 'node scripts/vt-ok.mjs', riskLevel: 'high', targets: ['src/core/app.mjs'] }],
        }],
      }, null, 2))
      await runAbsAsync('kit/skills/dev-verify-tools/scripts/verify-tools.mjs', ['run', '--all', '--refresh-baseline'], { cwd: dir })
      writeFileSync(join(dir, 'src/core/app.mjs'), 'export const renamedSymbol = 99\n', 'utf8')
      const vtRun = await runAbsAsync('kit/skills/dev-verify-tools/scripts/verify-tools.mjs', ['run', '--all'], { cwd: dir })
      if (vtRun.status === 0 || !vtRun.stdout.includes('    提示:') || vtRun.stderr.includes('请按提示处置')) {
        return `C3.8 verify-tools 文本模式未输出 unblockHints 或残留空洞提示：out=${vtRun.stdout} err=${vtRun.stderr}`
      }
    } finally {
      rmTree(dir)
    }
    return true
  }, 20000])

  // C4 + C5 + C6: 文档静态门禁三 Bug 根治、单源脱敏、终态集/watch 过滤/CRLF/锁文件/pre-edit 行数、围栏状态机收敛
  cases.push(['[ux-collab-deentropy][C4-C6] 3 Bug 根治、watch 过滤、CRLF、Rust pre-edit 有效行数与嵌套围栏状态机', async () => {
    // C4 Bug1 + Bug2 + Bug3 + 宿主机路径脱敏单源
    const dir = tmpProject({
      'AGENTS.md': '# app\r\n\r\n## Dev Profile\r\n\r\n```yaml\r\nquick-test: npm test\r\nfull-test: npm run check\r\nsmoke-verify: none\r\nmerge-gate: npm run gate\r\n```\r\n',
      'docs/.vitepress/config.mts': 'export default { title: "Demo" }\n',
      'docs/guide.md': '# Guide\n\n[ok](/intro)\n',
      'docs/intro.md': '# Intro\n',
      'docs/bugs/261130-b1.md': '# Bug\n',
      'docs/pem.md': `# Key\n\n${'-----BEGIN'} ${'PRIVATE KEY-----'}\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQ==\n${'-----END'} ${'PRIVATE KEY-----'}\n`,
      'docs/low-entropy.md': `# Low\n\ntoken=${'ghp'}_${'x'.repeat(36)}\n`,
      'package.json': JSON.stringify({ name: 'watch-app', scripts: { test: 'vitest', check: 'node -e "process.exit(0)"' } }),
    })
    try {
      const ev = discoverEvergreenDocs(dir)
      if ((ev.docs ?? []).some((d) => String(d.path ?? d).includes('docs/bugs/'))) {
        return `C4 Bug1 docs/bugs/ 未被单源 TRANSIENT_OR_EXCLUDED_DOC_RE 排除：${JSON.stringify(ev.docs)}`
      }
      const vpRes = runLowRiskDocStaticCheck(dir, ['docs/guide.md'])
      if (!vpRes.ok) return `C4 Bug3 VitePress 根相对链接 /intro 仍误报死链：${JSON.stringify(vpRes)}`
      const pemRes = runLowRiskDocStaticCheck(dir, ['docs/pem.md'])
      if (pemRes.ok || !pemRes.errors.some((e) => e.type === 'secret-leak')) {
        return `C4 Bug2 PEM 私钥起始行未被 credential-scan 单源拦截：${JSON.stringify(pemRes)}`
      }
      const lowRes = runLowRiskDocStaticCheck(dir, ['docs/low-entropy.md'])
      if (!lowRes.ok) return `C4 Bug2 低熵占位 token 未被豁免：${JSON.stringify(lowRes)}`

      const redacted = redactHostAbsolutePaths('err at /Users/alice/work/app.mjs and C:/Users/bob/p.txt keep C:/Users/...')
      if (findHostAbsolutePathLeaks(redacted).length > 0 || !redacted.includes('C:/Users/...')) {
        return `C4 redactHostAbsolutePaths 脱敏或保留占位异常：${redacted}`
      }

      // C5: 终态状态集 + plan-exit-gate 含 archived + watch 过滤 + CRLF tdd-facts + 现代锁文件 + PF_MANIFEST_REL + pre-edit .rs 有效行数
      if (!TERMINAL_DOC_STATUSES.has('archived') || !TERMINAL_TASK_STATUSES.has('cleaned')) {
        return 'C5 TERMINAL_DOC_STATUSES / TERMINAL_TASK_STATUSES 缺失核心终态'
      }
      if (!LOCKFILE_NAMES.has('deno.lock') || !LOCKFILE_NAMES.has('pixi.lock') || PF_MANIFEST_REL !== '.agents/skills/.pf-manifest.json') {
        return 'C5 LOCKFILE_NAMES 现代锁文件或 PF_MANIFEST_REL 缺失'
      }
      const sniffed = sniffLayeredCommands(dir, { kinds: ['node'] })
      if (sniffed.quickTest) {
        return `C5 profile-sniffer 未过滤交互监听脚本 vitest（误返回 quickTest）：${JSON.stringify(sniffed)}`
      }
      const tddFacts = await collectTddFacts(dir)
      if (!tddFacts?.commands?.test?.includes('npm test')) {
        return `C5 tdd-facts CRLF Dev Profile 解析失败：${JSON.stringify(tddFacts?.commands)}`
      }
      // plan-exit-gate archived SPEC 应被视作惰性并拒绝作为新开工依据
      mkdirSync(join(dir, 'docs/specs'), { recursive: true })
      writeFileSync(join(dir, 'docs/specs/261130-arch-spec.md'), '---\nkind: spec\ntitle: Arch\nstatus: archived\n---\n# Arch\n- [ ] C1: x\n')
      const pegArch = evaluatePlanExitGate(dir, { caseType: 4, docs: { spec: 'docs/specs/261130-arch-spec.md' } })
      if (!pegArch.blocked || !String(pegArch.message ?? '').includes('status: archived')) {
        return `C5 plan-exit-gate 未按 INERT_PLAN_STATUSES 拦截 archived 文档：${JSON.stringify(pegArch)}`
      }

      // pre-edit .rs 末尾 #[cfg(test)] 有效行数对齐（生产 10 行 + 750 行 #[cfg(test)] 不应报 nearLimitFiles）
      mkdirSync(join(dir, 'src'), { recursive: true })
      const rsCode = ['pub fn add(a: i32, b: i32) -> i32 { a + b }', '', '#[cfg(test)]', 'mod tests {', ...Array.from({ length: 750 }, (_, i) => `  #[test] fn t${i}() { assert_eq!(1, 1); }`), '}'].join('\n')
      writeFileSync(join(dir, 'src/lib.rs'), rsCode, 'utf8')
      const preRs = await runEditGate({ mode: 'pre-edit', dir, files: ['src/lib.rs'] })
      if ((preRs.nearLimitFiles?.length ?? 0) > 0) {
        return `C5 pre-edit 对含 #[cfg(test)] 的 .rs 误报紧文件：${JSON.stringify(preRs.nearLimitFiles)}`
      }

      // C6: 4 反引号嵌套 3 反引号时 stripHtmlCommentsOutsideFences 零状态翻转
      const nestedMd = [
        '````md',
        '```js',
        '<!-- keep-inside-4-fence -->',
        '```',
        '<!-- still-inside-4-fence -->',
        '````',
        '<!-- remove-outside-fence -->',
      ].join('\n')
      const stripped = stripHtmlCommentsOutsideFences(nestedMd)
      if (!stripped.includes('<!-- keep-inside-4-fence -->')
        || !stripped.includes('<!-- still-inside-4-fence -->')
        || stripped.includes('<!-- remove-outside-fence -->')) {
        return `C6 嵌套 4 反引号围栏发生状态翻转：\n${stripped}`
      }
    } finally {
      rmTree(dir)
    }
    return true
  }])
}
