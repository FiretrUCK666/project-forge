/**
 * fixtures-collab-sync.mjs —— Issue #256 PR/MR/Issue 单源协同投影、无损验收条款、
 * 五远端 PR 正文幂等刷新、实证附件阶段对比与 Frontmatter 结构化审计正反双向夹具。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），自动被 `scripts/dev/fixtures.mjs` 发现（域 `collab-sync`）。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  formatChangeRef,
  formatStructuredCritique,
  renderLosslessCriteriaTable,
  sanitizeLosslessCell,
  truncateAtSemanticBoundary,
} from '../../kit/skills/lib/collab-render.mjs'
import {
  buildClaimComments,
  buildIntakeDecisionComments,
  buildMergeComments,
  buildReviewComments,
  buildSubmitComments,
  renderReviewSection,
} from '../../kit/skills/lib/doc-comments.mjs'
import {
  formatArtifactEvidenceLines,
  mergeArtifactRecords,
  normalizeArtifactRecords,
  parseArtifactStageInput,
} from '../../kit/skills/lib/empirical-artifacts.mjs'
import { createGitHubClient } from '../../kit/skills/lib/github-client.mjs'
import { gitRun } from '../../kit/skills/lib/git.mjs'
import { createDefaultLedger, readTaskLedger, writeTaskLedger } from '../../kit/skills/lib/ledger.mjs'
import { renderCriteriaProgressTable } from '../../kit/skills/lib/master-criteria-sync.mjs'
import {
  collectPlanSummaryMeta,
  deriveEffectivePlanRemoteRole,
  syncPlanPhaseToBackend,
} from '../../kit/skills/lib/plan-sync.mjs'
import { createProviderClient } from '../../kit/skills/lib/platform-providers.mjs'
import { CAPABILITY_KEYS } from '../../kit/skills/lib/platform-registry.mjs'
import {
  canRefreshPrBodyByOwnership,
  hydratePrTemplateBody,
  mergeRefreshedPrBody,
  resolvePrTemplatePath,
} from '../../kit/skills/lib/pr-template-hydrate.mjs'
import {
  GenericRemoteBackend,
  LocalOnlyBackend,
  RemoteApiBackend,
  TASK_BACKEND_METHODS,
} from '../../kit/skills/lib/task-backend.mjs'
import { determineWorkflowPolicy, isOneWayBoundaryFile } from '../../kit/skills/lib/workflow-policy.mjs'
import { refreshExistingPrBodyForSubmit } from '../../kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs'
import { ackInboundExternalPr } from '../../kit/skills/dev-flow/scripts/flow-start-helpers.mjs'
import { auditDoc } from '../../kit/skills/dev-plan/scripts/doc-audit.mjs'
import { initDoc } from '../../kit/skills/dev-plan/scripts/doc-plan-ops.mjs'
import { resolveEmpiricalReceiptPath, writeReceipt } from '../../kit/skills/dev-review/scripts/review-empirical-state.mjs'
import { syncReviewToGitHub } from '../../kit/skills/dev-review/scripts/review-sync.mjs'
import { gitInit, rmTree, runAbsAsync, tmpProject } from './fixtures-helpers.mjs'
import { startMockRemoteServer } from './mock-remote-server.mjs'

export function registerCollabSyncCases(cases) {
  cases.push(['C1：formatChangeRef 单源收敛五远端引用、claimTask 透传 prUrl 并消除全部 PR #N 与 Fixes #self', async () => {
    const ghUrl = 'https://github.com/acme/demo/pull/42'
    if (formatChangeRef({ prNumber: 42, prUrl: ghUrl, prRefPrefix: '#' }) !== ghUrl) {
      return 'formatChangeRef 未优先输出裸 prUrl'
    }
    if (formatChangeRef({ prNumber: 42, prRefPrefix: '!' }) !== '!42') {
      return 'formatChangeRef 未按 GitLab 前缀输出 !42'
    }
    if (formatChangeRef({ prNumber: null, branch: 'feat/demo' }) !== '分支 `feat/demo`') {
      return 'formatChangeRef 无 PR 时未回退分支名'
    }
    if (formatChangeRef({ prNumber: null }) !== '') {
      return 'formatChangeRef 全空时应返回空串'
    }

    const claim = buildClaimComments({
      action: 'takeover', taskId: 't1', agent: 'impl-a', branch: 'feat/t1',
      prNumber: 42, prUrl: ghUrl, prRefPrefix: '#', issues: [10],
    })
    if (!claim.issueCommentBody.includes(ghUrl) || claim.issueCommentBody.includes('PR #42')) {
      return `buildClaimComments 未输出裸 URL 或仍含 PR #42：\n${claim.issueCommentBody}`
    }

    const subFirst = buildSubmitComments({
      isRework: false, isHeadUpdate: false, round: 1, shortHead: 'abc1234',
      branch: 'feat/t1', verifiedCmd: 'node test.mjs', prNumber: 42, prUrl: ghUrl, linkedIssues: [10],
    })
    const subFirstIss = subFirst.issueCommentBodyFor(10)
    if (subFirstIss.includes('Fixes #10') || subFirstIss.includes('PR #42') || !subFirstIss.includes(ghUrl)) {
      return `buildSubmitComments 首提 Issue 评论含自引用 Fixes #10 或缺 URL：\n${subFirstIss}`
    }
    const subUpd = buildSubmitComments({
      isRework: false, isHeadUpdate: true, round: 1, shortHead: 'def5678',
      branch: 'feat/t1', verifiedCmd: 'node test.mjs', prNumber: 42, prRefPrefix: '!', linkedIssues: [10],
    })
    const subUpdIss = subUpd.issueCommentBodyFor(10)
    if (subUpdIss.includes('Fixes #10') || subUpdIss.includes('PR #42') || !subUpdIss.includes('!42')) {
      return `buildSubmitComments 同轮更新评论含自引用或未用 !42：\n${subUpdIss}`
    }

    const mergeCom = buildMergeComments({
      prNumber: 42, prRefPrefix: '!', branch: 'feat/t1', baseBranch: 'main', headSha: 'abc1234', reviewerId: 'rev-1',
    })
    if (mergeCom.issueCommentBody.includes('PR #42') || !mergeCom.issueCommentBody.includes('!42')) {
      return `buildMergeComments 仍含 PR #42 或缺少 !42：\n${mergeCom.issueCommentBody}`
    }

    const intakePr = buildIntakeDecisionComments({
      targetType: 'pr', targetNumber: 42, prRefPrefix: '!', decision: 'accept', reason: 'ok',
    })
    if (intakePr.commentBody.includes('PR #42') || !intakePr.commentBody.includes('!42')) {
      return `buildIntakeDecisionComments PR 仍含 PR #42：\n${intakePr.commentBody}`
    }

    const revBuilt = buildReviewComments({
      round: 1, verdict: 'pass', baseSha: '1111111', headSha: '2222222',
      criteria: [{ id: 'C1', text: '条款一' }], criteriaStatusText: 'fail: 无 / pass: C1',
      faultInjectionText: '已注入并复绿', empiricalSummary: 'exit 0',
      prNum: 42, prUrl: ghUrl, prRefPrefix: '#',
    })
    const urlCount = (revBuilt.issueCommentBody.match(/https:\/\/github\.com\/acme\/demo\/pull\/42/g) ?? []).length
    if (urlCount !== 1 || !revBuilt.issueCommentBody.includes(`- **关联 PR**：${ghUrl}`) || revBuilt.issueCommentBody.includes('PR #42')) {
      return `review Issue 评论应仅在关联 PR 行单次输出 URL 且零 PR #42（count=${urlCount}）：\n${revBuilt.issueCommentBody}`
    }
    const revCompact = renderReviewSection({
      isFull: false, isIssue: true, round: 1, verdict: 'pass', headSha: '2222222',
      criteriaStatusText: 'pass: C1', prNum: 42, prRefPrefix: '!',
    })
    if (revCompact.includes('PR #42') || !revCompact.includes('详见 !42')) {
      return `review 紧凑模式未收口方言前缀：\n${revCompact}`
    }

    // RemoteApiBackend.claimTask & LocalOnlyBackend.claimTask 透传 prUrl
    const posted = []
    const mockClient = {
      async postComment(p) { posted.push(p); return { ok: true, id: 1 } },
      async addLabels() { return { ok: true } },
      async removeLabel() { return { ok: true } },
      async listLabels() { return { ok: true, labels: [] } },
    }
    const remoteBk = new RemoteApiBackend({ providerId: 'github', targetRepo: 'acme/demo', client: mockClient })
    await remoteBk.claimTask({
      taskId: 't1', issues: [10], prNumber: 42, prUrl: ghUrl, agent: 'impl-a', branch: 'feat/t1', takeover: true, reason: '交接',
    })
    if (!posted.some((p) => p.number === 10 && p.body.includes(ghUrl)) || posted.some((p) => p.body.includes('PR #42'))) {
      return `RemoteApiBackend.claimTask 未透传 prUrl：\n${JSON.stringify(posted)}`
    }

    const dir = tmpProject({})
    try {
      gitInit(dir)
      const localBk = new LocalOnlyBackend({ mainRoot: dir, gitDir: join(dir, '.git') })
      const locRes = await localBk.claimTask({
        taskId: 't-loc', issues: [], prNumber: 42, prUrl: ghUrl, agent: 'impl-a', branch: 'feat/t1',
      })
      const evContent = locRes.eventPath && existsSync(locRes.eventPath) ? readFileSync(locRes.eventPath, 'utf8') : ''
      if (!evContent.includes(ghUrl)) return `LocalOnlyBackend.claimTask 未记录 prUrl：${evContent}`

      const extPosted = []
      const extBk = {
        prRefPrefix: '!',
        capabilities: { api: true },
        async postComment(p) { extPosted.push(p); return { ok: true } },
        async addLabels() { return { ok: true } },
      }
      await ackInboundExternalPr({ mainRoot: dir, gitDir: join(dir, '.git') }, { remoteUrls: {}, declaredRepo: 'acme/demo' }, 77, { _backend: extBk })
      if (!extPosted[0]?.body?.includes('!77') || extPosted[0]?.body?.includes('PR #77')) {
        return `ackInboundExternalPr 仍硬编码 PR #77：${extPosted[0]?.body}`
      }
    } finally { rmTree(dir) }
    return true
  }])

  cases.push(['C2：renderLosslessCriteriaTable 两态表头无损渲染、零截断反引号与长清单原生折叠（FAIL 永顶置）', async () => {
    const longCriterion = '验证 `kit/skills/lib/collab-render.mjs` 导出 `formatChangeRef` 与 `renderLosslessCriteriaTable`，完整保留管道符 a|b、已转义 c\\|d 与超过一百四十个字符的整段验收契约原文且绝不从中间截断任何反引号代码片段 `node scripts/dev/fixtures.mjs --domain collab-sync` 退出码 0'
    const safeCell = sanitizeLosslessCell(longCriterion)
    if (!safeCell.includes('a\\|b') || !safeCell.includes('c\\|d') || safeCell.includes('c\\\\|d') || !safeCell.includes('--domain collab-sync`')) {
      return `sanitizeLosslessCell 破坏转义或截断：${safeCell}`
    }

    // progress 短清单：直接展开，表头 | 条款 | 状态 | 说明 |，首列带反引号，零截断
    const shortProg = renderCriteriaProgressTable([
      { id: 'C1', checked: true, text: longCriterion },
      { id: 'C2', checked: false, text: '短条款' },
    ])
    if (shortProg.folded || !shortProg.block.includes('| 条款 | 状态 | 说明 |') || !shortProg.block.includes('| `C1` | [x] |') || !shortProg.block.includes('--domain collab-sync`')) {
      return `progress 短清单格式错误或截断：\n${shortProg.block}`
    }

    // progress 长清单（> 5 行）：原生 <details> 折叠且表前后留空行，零截断
    const longList = Array.from({ length: 7 }, (_, i) => ({
      id: `C${i + 1}`, checked: i < 5, text: i === 0 ? longCriterion : `条款 ${i + 1} 完整内容`,
    }))
    const longProg = renderLosslessCriteriaTable({ criteria: longList, mode: 'progress' })
    if (!longProg.folded || !longProg.block.includes('<details>\n<summary>') || !longProg.block.includes('</summary>\n\n| 条款 | 状态 | 说明 |') || !longProg.block.includes('\n\n</details>') || !longProg.block.includes('--domain collab-sync`')) {
      return `progress 长清单未正确折叠或丢空行/截断：\n${longProg.block}`
    }

    // review 短清单：表头 | 标准 | 状态 | 核对内容与阻塞定位 |，首列无反引号
    const shortRev = renderLosslessCriteriaTable({
      mode: 'review',
      criteria: [
        { id: 'C1', status: 'FAIL', note: '[M1] `a.mjs:1`: 阻塞详情' },
        { id: 'C2', status: 'PASS', note: '已通过' },
      ],
    })
    if (shortRev.folded || !shortRev.block.includes('| 标准 | 状态 | 核对内容与阻塞定位 |') || !shortRev.block.includes('| C1 | FAIL |') || shortRev.block.includes('| `C1` |')) {
      return `review 短清单表头或首列格式异常：\n${shortRev.block}`
    }

    // review 长清单含 FAIL + PASS：FAIL 永远顶置展开在 <details> 之前，PASS 折入 <details>
    const longRevCriteria = [
      { id: 'C1', status: 'FAIL', note: '[M1] `src/x.mjs:9`: 必改阻塞项' },
      ...Array.from({ length: 6 }, (_, i) => ({ id: `C${i + 2}`, status: 'PASS', note: `已通过条款 ${i + 2}` })),
    ]
    const longRev = renderLosslessCriteriaTable({ criteria: longRevCriteria, mode: 'review' })
    const failIdx = longRev.block.indexOf('| C1 | FAIL |')
    const detailsIdx = longRev.block.indexOf('<details>')
    const passIdx = longRev.block.indexOf('| C2 | PASS |')
    if (!longRev.folded || failIdx < 0 || detailsIdx < 0 || !(failIdx < detailsIdx && detailsIdx < passIdx) || !longRev.block.includes('</summary>\n\n| 标准 | 状态 | 核对内容与阻塞定位 |')) {
      return `review 长清单 FAIL 未顶置展开或 PASS 未折叠：\n${longRev.block}`
    }
    return true
  }])

  cases.push(['C3：plan-sync 去 Round 0、结构化 plan_critique、三态 role 推导、worktree 共享目录与陈旧 local-only 自愈', async () => {
    const longSummary = '独立盲审结论：'.concat('全部关键边界已完成源码逐行验真并核对无漏项。'.repeat(10))
    const parsedCrit = formatStructuredCritique(`passed (reviewer=critic-s4, round=2, sha=07ed7f6c718b, summary=${longSummary})`)
    if (!parsedCrit.parsed || !parsedCrit.statusLine.includes('Round 2') || !parsedCrit.statusLine.includes('`critic-s4`') || !parsedCrit.detailsBlock.includes('<details>')) {
      return `formatStructuredCritique 未结构化折叠长摘要：${JSON.stringify(parsedCrit)}`
    }
    const shortCrit = formatStructuredCritique('rejected (reviewer=critic-1, round=1, sha=abc1234, summary=需补全测试)')
    if (!shortCrit.parsed || shortCrit.detailsBlock !== '' || !shortCrit.formatted.includes('- **内审摘要**：需补全测试')) {
      return `formatStructuredCritique 短摘要格式异常：${JSON.stringify(shortCrit)}`
    }

    const dir = tmpProject({})
    try {
      gitInit(dir)
      // 1) 无远端 -> local-only
      const noRem = deriveEffectivePlanRemoteRole({ repoRoot: dir, mainRoot: dir })
      if (noRem.role !== 'local-only' || noRem.providerId !== 'none') {
        return `无远端应判 local-only：${JSON.stringify(noRem)}`
      }

      // 2) 配置 GitHub origin，验证三态推导 & initDoc 落真实 role/providerId
      await gitRun(dir, ['remote', 'add', 'origin', 'https://github.com/acme/demo.git'])
      const ghRole = deriveEffectivePlanRemoteRole({ repoRoot: dir, mainRoot: dir })
      if (ghRole.role !== 'maintainer' || ghRole.providerId !== 'github') {
        return `GitHub 远端应推导 maintainer/github：${JSON.stringify(ghRole)}`
      }
      const forkRole = deriveEffectivePlanRemoteRole({
        repoRoot: dir, mainRoot: dir,
        remoteUrls: { origin: 'https://github.com/bob/demo.git', upstream: 'https://github.com/acme/demo.git' },
      })
      if (forkRole.role !== 'contributor-fork' || forkRole.providerId !== 'github') {
        return `Fork 远端应推导 contributor-fork：${JSON.stringify(forkRole)}`
      }
      const genRole = deriveEffectivePlanRemoteRole({
        repoRoot: dir, mainRoot: dir,
        remoteUrls: { origin: '/tmp/bare-repo.git' },
      })
      if (genRole.role !== 'generic-git') {
        return `本地 bare 远端应推导 generic-git：${JSON.stringify(genRole)}`
      }
      const preservedFork = deriveEffectivePlanRemoteRole({
        repoRoot: dir, mainRoot: dir, ledgerRole: 'contributor-fork', ledgerProviderId: 'github',
      })
      if (preservedFork.role !== 'contributor-fork') {
        return `不应覆盖已有 contributor-fork：${JSON.stringify(preservedFork)}`
      }

      // 3) initDoc 写入真实 role/providerId
      const initRes = await initDoc({
        repoRoot: dir, mainRoot: dir, gitDir: join(dir, '.git'), isGit: true,
        kind: 'spec', slug: 's4-demo', taskId: 's4-demo', title: 'S4 演示', issue: 91, worktree: false,
      })
      const initLed = readTaskLedger(dir, initRes.taskId)
      if (!initLed || initLed.role !== 'maintainer' || initLed.providerId !== 'github') {
        return `initDoc 建账未写入真实 role/providerId：${JSON.stringify(initLed)}`
      }

      // 4) linked worktree + 陈旧 local-only 账本自愈 + 去 Round 0 + 结构化 plan_critique
      const wtDir = join(dir, '.worktrees', 'impl-s4-wt')
      const wtAdd = await gitRun(dir, ['worktree', 'add', '-b', 'feat/s4-wt', wtDir])
      if (!wtAdd.ok) return `创建 worktree 失败：${wtAdd.stderr}`

      const specRel = 'docs/specs/261129-issue92-wt-spec.md'
      mkdirSync(join(wtDir, 'docs', 'specs'), { recursive: true })
      writeFileSync(join(wtDir, specRel), [
        '---', 'kind: spec', 'title: WT Spec', 'status: approved', 'issue: 92', 'owner: planner',
        `plan_critique: "passed (reviewer=critic-wt, round=2, sha=1234567, summary=${longSummary})"`,
        '---', '', '# WT Spec', '', '- [ ] C1: 第一条验收标准',
      ].join('\n'))

      writeTaskLedger(dir, {
        ...createDefaultLedger({ taskId: 'wt-task', slug: 'wt-task', branch: 'feat/s4-wt' }),
        role: 'local-only',
        providerId: 'none',
        specFile: specRel,
        linkedIssues: [92],
      })

      const postedComments = []
      let updatedIssueBody = ''
      const fakeClient = {
        tier: 'gh-cli',
        async postComment(p) { postedComments.push(p); return { ok: true, id: 1 } },
        async addLabels() { return { ok: true } },
        async removeLabel() { return { ok: true } },
        async getIssue() { return { ok: true, body: '原始正文\n\n- [ ] C1: 第一条验收标准' } },
        async updateIssueBody({ body }) { updatedIssueBody = body; return { ok: true, body } },
      }

      const syncInit = await syncPlanPhaseToBackend({
        repoRoot: wtDir, taskId: 'wt-task', file: specRel, issueNumber: 92, phase: 'init', round: 0,
        _ghClient: fakeClient,
      })
      if (!syncInit.synced || syncInit.status !== 'SYNCED') {
        return `陈旧 local-only 账本在有效远端 worktree 未自愈同步：${JSON.stringify(syncInit)}`
      }
      const healedLed = readTaskLedger(dir, 'wt-task')
      if (healedLed?.role !== 'maintainer' || healedLed?.providerId !== 'github') {
        return `账本未自愈写回 role/providerId：${JSON.stringify(healedLed)}`
      }
      if (postedComments[0]?.body?.includes('Round 0')) {
        return `round=0 时不应输出 Round 0：\n${postedComments[0]?.body}`
      }
      if (!updatedIssueBody.includes('通过（passed） · Round 2') || !updatedIssueBody.includes('<details>')) {
        return `Issue 摘要未结构化展示 plan_critique：\n${updatedIssueBody}`
      }

      // round > 0 正常输出 Round 2
      const syncCrit = await syncPlanPhaseToBackend({
        repoRoot: wtDir, taskId: 'wt-task', file: specRel, issueNumber: 92, phase: 'critique-pass', round: 2,
        _ghClient: fakeClient,
      })
      if (!syncCrit.synced || !postedComments[1]?.body?.includes('- 轮次：Round 2')) {
        return `round=2 未输出轮次行：\n${postedComments[1]?.body}`
      }

      // 5) 反面用例：存在 pf-local-mode 标记时保持 local-only（绝不强行远端升级），且无账本场景共享 plan-sync-keys.json 落在主仓 .git
      writeFileSync(join(dir, '.git', 'pf-local-mode'), 'explicit\n')
      const noLedRel = 'docs/specs/261129-issue93-noled-spec.md'
      writeFileSync(join(wtDir, noLedRel), '---\nkind: spec\ntitle: NoLed\nstatus: draft\nissue: 93\nowner: planner\n---\n\n# NoLed\n')
      const lockedLocal = await syncPlanPhaseToBackend({
        repoRoot: wtDir, file: noLedRel, issueNumber: 93, phase: 'approve', round: 0,
      })
      if (lockedLocal.status !== 'NOT_APPLICABLE' || lockedLocal.synced !== false) {
        return `pf-local-mode 存在时应维持 local-only 降级：${JSON.stringify(lockedLocal)}`
      }
      const sharedKeysPath = join(dir, '.git', 'project-forge-flow', 'events', 'plan-sync-keys.json')
      if (!existsSync(sharedKeysPath)) {
        return `linked worktree 的 plan-sync-keys.json 未归一化至主仓共享目录：${sharedKeysPath}`
      }
    } finally { rmTree(dir) }
    return true
  }])

  cases.push(['C4：五远端 updatePrBody（GitHub/GitLab/GitCode/Gitee/Gitea）与不支持/本地后端安全降级且不改 17 项接口', async () => {
    if (TASK_BACKEND_METHODS.length !== 17) return `TASK_BACKEND_METHODS 契约被篡改：len=${TASK_BACKEND_METHODS.length}`
    if (CAPABILITY_KEYS.length !== 10) return `CAPABILITY_KEYS 契约被篡改：len=${CAPABILITY_KEYS.length}`

    // 1) GitHub node-https-token 真实走 MockRemoteServer PATCH /pulls/:n
    const mock = await startMockRemoteServer()
    try {
      const gh = createGitHubClient({ tier: 'node-https-token', token: 'tok-test', repo: 'acme/mock', httpsRequest: mock.createHttpsRequest() })
      const created = await gh.createPr({
        targetRepo: 'acme/mock', head: 'feat/u', base: 'main', title: 'Demo PR', body: '## 变更摘要\n\n旧内容\n',
      })
      if (!created.ok || !created.number) return `Mock createPr 失败：${JSON.stringify(created)}`
      const upd = await gh.updatePrBody({ repo: 'acme/mock', number: created.number, body: '## 变更摘要\n\n已刷新正文\n' })
      if (!upd.ok) return `GitHub updatePrBody 失败：${JSON.stringify(upd)}`
      const readback = await gh.getPr('acme/mock', created.number)
      if (!readback.ok || !String(readback.body ?? '').includes('已刷新正文')) {
        return `GitHub updatePrBody 回读未更新：${JSON.stringify(readback)}`
      }

      // mcp-delegate 降级载荷
      const ghDel = createGitHubClient({ tier: 'mcp-delegate', repo: 'acme/mock' })
      const delRes = await ghDel.updatePrBody({ repo: 'acme/mock', number: 5, body: '## 变更摘要\n\n内容\n' })
      if (!delRes.delegated || delRes.action !== 'update_pr_body') {
        return `GitHub mcp-delegate 载荷异常：${JSON.stringify(delRes)}`
      }
    } finally { await mock.close() }

    // 2) GitLab / GitCode (PUT + description + 4 字节净化) / Gitee / Gitea (PATCH + body)
    const calls = []
    const fakeHttp = async ({ method, url, body }) => {
      calls.push({ method, url, body })
      return { ok: true, status: 200, data: { iid: 12, number: 12, description: body?.description, body: body?.body } }
    }
    const gl = createProviderClient({ providerId: 'gitlab', apiBaseUrl: 'https://gitlab.example/api/v4', repoSlug: 'grp/sub/app', token: 't', httpRequest: fakeHttp })
    await gl.updatePrBody({ repo: 'grp/sub/app', number: 12, body: 'gitlab body' })
    const gc = createProviderClient({ providerId: 'gitcode', apiBaseUrl: 'https://api.gitcode.com/api/v5', repoSlug: 'grp/app', token: 't', httpRequest: fakeHttp })
    await gc.updatePrBody({ repo: 'grp/app', number: 12, body: `gitcode ${String.fromCodePoint(0x1f680)} body` })
    const gitee = createProviderClient({ providerId: 'gitee', apiBaseUrl: 'https://gitee.com/api/v5', repoSlug: 'u/r', token: 't', httpRequest: fakeHttp })
    await gitee.updatePrBody({ repo: 'u/r', number: 12, body: 'gitee body' })
    const gitea = createProviderClient({ providerId: 'gitea', apiBaseUrl: 'https://gitea.example/api/v1', repoSlug: 'u/r', token: 't', httpRequest: fakeHttp })
    await gitea.updatePrBody({ repo: 'u/r', number: 12, body: 'gitea body' })

    if (calls[0].method !== 'PUT' || !calls[0].url.includes('/merge_requests/12') || calls[0].body?.description !== 'gitlab body') {
      return `GitLab updatePrBody 协议错误：${JSON.stringify(calls[0])}`
    }
    if (calls[1].method !== 'PUT' || calls[1].body?.description.includes(String.fromCodePoint(0x1f680))) {
      return `GitCode updatePrBody 未净化 4 字节字符：${JSON.stringify(calls[1])}`
    }
    if (calls[2].method !== 'PATCH' || !calls[2].url.includes('/pulls/12') || calls[2].body?.body !== 'gitee body') {
      return `Gitee updatePrBody 协议错误：${JSON.stringify(calls[2])}`
    }
    if (calls[3].method !== 'PATCH' || !calls[3].url.includes('/pulls/12') || calls[3].body?.body !== 'gitea body') {
      return `Gitea updatePrBody 协议错误：${JSON.stringify(calls[3])}`
    }

    // 3) 不支持 / generic-git / local-only 安全降级
    const unsupportedBk = new RemoteApiBackend({ providerId: 'github', targetRepo: 'a/b', client: {} })
    const uRes = await unsupportedBk.updatePrBody({ number: 1, body: 'x' })
    const gRes = await new GenericRemoteBackend().updatePrBody({ number: 1, body: 'x' })
    const lRes = await new LocalOnlyBackend().updatePrBody({ number: 1, body: 'x' })
    if (!uRes.skipped || uRes.reason !== 'client-unsupported' || !gRes.skipped || gRes.reason !== 'generic-git' || !lRes.skipped || lRes.reason !== 'local-only') {
      return `降级语义不符：u=${JSON.stringify(uRes)} g=${JSON.stringify(gRes)} l=${JSON.stringify(lRes)}`
    }
    return true
  }])

  cases.push(['C5：mergeRefreshedPrBody 围栏感知幂等刷新、保护手写段与自查勾选、纯手写零覆盖与 submit 自动刷新', async () => {
    const existingManaged = [
      '人工导语说明。\n\n## 变更摘要\n\n- 旧摘要\n\n## 架构补充说明\n\n人工手写设计权衡，包含代码块：',
      '```md\n## 验证证据\n代码块内的假标题绝不能被切分\n```',
      '\n## 验证证据\n\n- 旧证据 HEAD `1111111`\n\n## 自查\n\n- [x] 已完成人工部署核对\n- [ ] 全部门禁测试通过\n- [x] 人工新增自定义检查项',
      '\n<!-- pf-state:{"taskId":"t5","headSha":"1111111"} -->',
    ].join('\n')

    const freshBody = [
      '## 变更摘要\n\n- 新摘要（Round 2 返工）\n\n## 验证证据\n\n- 新证据 HEAD `2222222`',
      '\n## 自查\n\n- [ ] 已完成人工部署核对\n- [x] 全部门禁测试通过（已实证：full-test 退出码 0 @ `2222222`）',
      '\n<!-- pf-state:{"taskId":"t5","headSha":"2222222"} -->',
    ].join('\n')

    const merged = mergeRefreshedPrBody(existingManaged, freshBody)
    if (!merged.changed) return '托管节变化时应返回 changed=true'
    if (!merged.body.includes('人工导语说明。')
      || !merged.body.includes('- 新摘要（Round 2 返工）')
      || !merged.body.includes('## 架构补充说明')
      || !merged.body.includes('代码块内的假标题绝不能被切分')
      || !merged.body.includes('- 新证据 HEAD `2222222`')
      || !merged.body.includes('- [x] 已完成人工部署核对')
      || !merged.body.includes('- [x] 全部门禁测试通过（已实证：full-test 退出码 0 @ `2222222`）')
      || !merged.body.includes('- [x] 人工新增自定义检查项')
      || !merged.body.includes('"headSha":"2222222"')) {
      return `mergeRefreshedPrBody 合并结果丢失手写段/勾选或未刷新：\n${merged.body}`
    }

    // 幂等性：再次合并相同 freshBody -> changed=false
    const second = mergeRefreshedPrBody(merged.body, freshBody)
    if (second.changed !== false || second.skippedReason !== 'unchanged') {
      return `二次幂等合并应返回 changed=false/unchanged：${JSON.stringify(second)}`
    }

    // 反面用例：纯手写无受管标题与 pf-state 的 PR -> 零覆盖
    const pureHuman = '# 自定义提案\n\n## 背景故事\n\n完全人工手写正文。\n'
    const guardRes = mergeRefreshedPrBody(pureHuman, freshBody)
    if (guardRes.changed !== false || guardRes.skippedReason !== 'unmanaged-custom-body' || guardRes.body !== pureHuman) {
      return `纯手写 PR 被误覆盖：${JSON.stringify(guardRes)}`
    }

    // refreshExistingPrBodyForSubmit：正常刷新 + 异常 fail-soft
    let patchCount = 0
    let storedBody = existingManaged
    const okBackend = {
      async getPr() { return { ok: true, body: storedBody } },
      async updatePrBody({ body }) { patchCount += 1; storedBody = body; return { ok: true, body } },
    }
    const r1 = await refreshExistingPrBodyForSubmit({
      backend: okBackend, targetRepo: 'acme/demo', prNumber: 5, implRoot: null, taskId: 't5',
      ledger: { taskId: 't5', branch: 'feat/t5', baseBranch: 'main', lastVerifyExitCode: 0, verifiedHead: '2222222' },
      policy: { riskTier: 'medium', highRiskHits: [], oneWayBoundaryHits: [] },
      evidence: { gates: { full: { cmd: 'node t.mjs', exitCode: 0, durationMs: 5 } } },
      currentHead: '2222222', changedFiles: ['src/a.mjs'],
    })
    if (!r1.ok || !r1.updated || patchCount !== 1 || !storedBody.includes('## 架构补充说明')) {
      return `refreshExistingPrBodyForSubmit 首次刷新失败：${JSON.stringify(r1)}`
    }
    const failBackend = {
      async getPr() { throw new Error('HTTP 503') },
      async updatePrBody() { return { ok: false } },
    }
    const rFail = await refreshExistingPrBodyForSubmit({
      backend: failBackend, targetRepo: 'acme/demo', prNumber: 5, implRoot: null, taskId: 't5', ledger: {},
    })
    if (!rFail.skipped || !rFail.warning?.includes('503')) {
      return `refreshExistingPrBodyForSubmit 未 fail-soft：${JSON.stringify(rFail)}`
    }
    return true
  }])

  cases.push(['C6：PR 模板多目录探测、formatFileSample、去重关联文档、语义截断与 isOneWayBoundaryFile manifest 校验', async () => {
    // 1) 语义截断：句末切分且绝不破坏反引号与链接
    const sentence = '第一句已完整表述核心背景。第二句包含关键命令 `node scripts/dev/preflight.mjs --package list.txt` 以及链接 [设计文档](docs/TDD.md) 用于验证语义截断绝不砍断行内代码或链接。'
    const cut1 = truncateAtSemanticBoundary(sentence, 65)
    if ((cut1.match(/`/g) ?? []).length % 2 !== 0 || cut1.includes('[设计文档](docs/TDD') && !cut1.includes(')')) {
      return `truncateAtSemanticBoundary 截断了反引号或链接：${cut1}`
    }

    const dir = tmpProject({})
    try {
      // 2) 多模板目录探测：优先 default.md，否则字典序首份
      const glDir = join(dir, '.gitlab', 'merge_request_templates')
      mkdirSync(glDir, { recursive: true })
      writeFileSync(join(glDir, 'b_feature.md'), '## 变更摘要\n\n## 关联 Issue 与文档\n\n## 改动理由\n\n## 影响面、风险与回滚方式\n\n## 验证证据\n')
      writeFileSync(join(glDir, 'a_bug.md'), '## 变更摘要\n\n## 关联 Issue 与文档\n\n## 改动理由\n\n## 影响面、风险与回滚方式\n\n## 验证证据\n')
      if (!resolvePrTemplatePath(dir).endsWith('a_bug.md')) {
        return `多模板目录未按字典序选首份 .md：${resolvePrTemplatePath(dir)}`
      }
      writeFileSync(join(glDir, 'default.md'), '## 变更摘要\n\n## 关联 Issue 与文档\n\n## 改动理由\n\n## 影响面、风险与回滚方式\n\n## 验证证据\n')
      if (!resolvePrTemplatePath(dir).toLowerCase().endsWith('default.md')) {
        return `多模板目录未优先选 default.md：${resolvePrTemplatePath(dir)}`
      }

      // 3) hydratePrTemplateBody：formatFileSample 输出 等 N 项 且不重复输出 关联文档
      const highHits = Array.from({ length: 8 }, (_, i) => `kit/skills/lib/m${i}.mjs`)
      const body = hydratePrTemplateBody({
        repoRoot: dir, taskId: 't6',
        ledger: { taskId: 't6', caseType: 3, branch: 'feat/t6', baseBranch: 'main', linkedIssues: [66], specFile: 'docs/specs/s.md' },
        policy: { riskTier: 'high', highRiskHits: highHits, oneWayBoundaryHits: highHits },
        evidence: { gates: { full: { cmd: 'node t.mjs', exitCode: 0, durationMs: 5 } } },
        currentHead: 'abcdef1', changedFiles: highHits,
      })
      if (!body.includes('等 8 项')) return `高风险/one-way 路径超 6 项未标注 等 8 项：\n${body}`
      const docRefCount = (body.match(/- 关联文档：/g) ?? []).length
      if (docRefCount !== 1) return `关联文档应仅在「关联 Issue 与文档」出现 1 次，实际=${docRefCount}：\n${body}`

      // 4) isOneWayBoundaryFile：无 repoRoot 保守拦截；有 manifest 证实派生镜像才排除；外部未登记与 .husky/锁文件仍拦截
      if (!isOneWayBoundaryFile('.agents/skills/dev-flow/scripts/flow.mjs')) {
        return '单参无 repoRoot 时必须保守拦截 .agents/skills/*'
      }
      mkdirSync(join(dir, '.agents', 'skills'), { recursive: true })
      writeFileSync(join(dir, '.agents', 'skills', '.pf-manifest.json'), JSON.stringify({
        schemaVersion: 3,
        files: { 'dev-flow/scripts/flow.mjs': { sha256: 'abc' } },
      }))
      if (isOneWayBoundaryFile('.agents/skills/dev-flow/scripts/flow.mjs', { repoRoot: dir }) !== false) {
        return '已在 .pf-manifest.json 登记的派生镜像应排除出 oneWayBoundaryHits'
      }
      if (isOneWayBoundaryFile('.agents/skills/custom/untracked.mjs', { repoRoot: dir }) !== true) {
        return '未在 .pf-manifest.json 登记的自建脚本必须继续拦截'
      }
      if (!isOneWayBoundaryFile('.husky/pre-commit', { repoRoot: dir }) || !isOneWayBoundaryFile('package-lock.json', { repoRoot: dir }) || !isOneWayBoundaryFile('db/migrations/001.sql', { repoRoot: dir })) {
        return '.husky / lockfile / migrations 必须始终保持 one-way 拦截'
      }
      const pol = determineWorkflowPolicy({
        changedFiles: ['.agents/skills/dev-flow/scripts/flow.mjs', 'src/app.mjs'],
        repoRoot: dir,
      })
      if (pol.oneWayBoundaryHits.length !== 0) {
        return `determineWorkflowPolicy 未透传 repoRoot 排除托管镜像：${JSON.stringify(pol.oneWayBoundaryHits)}`
      }
    } finally { rmTree(dir) }
    return true
  }])

  cases.push(['C7：empirical-artifacts 支持 before:/after: 阶段前缀（护 Windows 盘符）、保留 5 列表与下方大图/双列并排对比', async () => {
    const pBefore = parseArtifactStageInput('before:shots/old.png')
    const pAfter = parseArtifactStageInput('after:shots/new.png')
    const pPlain = parseArtifactStageInput('shots/plain.png')
    const pWin = parseArtifactStageInput('C:\\Users\\demo\\shots\\win.png')
    const pWinBefore = parseArtifactStageInput('before:C:\\Users\\demo\\shots\\old.png')
    if (pBefore.stage !== 'before' || pBefore.path !== 'shots/old.png'
      || pAfter.stage !== 'after' || pAfter.path !== 'shots/new.png'
      || pPlain.stage !== 'after' || pPlain.path !== 'shots/plain.png'
      || pWin.stage !== 'after' || pWin.path !== 'C:\\Users\\demo\\shots\\win.png'
      || pWinBefore.stage !== 'before' || pWinBefore.path !== 'C:\\Users\\demo\\shots\\old.png') {
      return `parseArtifactStageInput 解析异常：${JSON.stringify({ pBefore, pAfter, pPlain, pWin, pWinBefore })}`
    }

    const dir = tmpProject({})
    try {
      mkdirSync(join(dir, 'shots'), { recursive: true })
      writeFileSync(join(dir, 'shots', 'old.png'), 'PNG_OLD_DATA')
      writeFileSync(join(dir, 'shots', 'new.png'), 'PNG_NEW_DATA')
      writeFileSync(join(dir, 'shots', 'bench.json'), '{"p95":12}')
      const norm = normalizeArtifactRecords({
        repoRoot: dir,
        artifacts: ['before:shots/old.png', 'after:shots/new.png', 'shots/bench.json'],
      })
      if (!norm.ok || norm.records.length !== 3) return `normalizeArtifactRecords 失败：${JSON.stringify(norm)}`

      // 1) 无上传平台：5 列表保留且标明 仅本地元数据 + 改前/改后
      const localMd = formatArtifactEvidenceLines({ records: norm.records }).join('\n')
      if (!localMd.includes('| 实证附件 | 字节数 | 校验指纹 | 实证观察摘要 | 附件展示 |')
        || !localMd.includes('仅本地元数据（改前')
        || !localMd.includes('仅本地元数据（改后')) {
        return `非上传平台 5 列表或阶段标注异常：\n${localMd}`
      }

      // 2) 仅改后上传图：表末列写精炼状态，表下方整宽直显大图
      const afterOnlyRecs = mergeArtifactRecords([], [
        { ...norm.records.find((r) => r.relPath.endsWith('new.png')), uploaded: { providerId: 'gitlab', url: '/uploads/new.png', markdown: '![new.png](/uploads/new.png)' } },
      ])
      const afterOnlyMd = formatArtifactEvidenceLines({ records: afterOnlyRecs }).join('\n')
      if (!afterOnlyMd.includes('已上传（改后，见下方实证大图）') || !afterOnlyMd.includes('**改后实证大图展示**\n\n![new.png](/uploads/new.png)') || afterOnlyMd.includes('| 改前实证 | 改后实证 |')) {
        return `仅改后上传图未整宽直显大图：\n${afterOnlyMd}`
      }

      // 3) 改前 + 改后双图已上传：表下方输出双列并排对比表 | 改前实证 | 改后实证 |
      const pairRecs = [
        { ...norm.records.find((r) => r.relPath.endsWith('old.png')), uploaded: { providerId: 'gitlab', url: '/uploads/old.png', markdown: '![old.png](/uploads/old.png)' } },
        { ...norm.records.find((r) => r.relPath.endsWith('new.png')), uploaded: { providerId: 'gitlab', url: '/uploads/new.png', markdown: '![new.png](/uploads/new.png)' } },
      ]
      const pairMd = formatArtifactEvidenceLines({ records: pairRecs }).join('\n')
      if (!pairMd.includes('| 改前实证 | 改后实证 |') || !pairMd.includes('| ![old.png](/uploads/old.png) | ![new.png](/uploads/new.png) |')) {
        return `改前+改后双图未输出并排对比表：\n${pairMd}`
      }
    } finally { rmTree(dir) }
    return true
  }])

  cases.push(['C8：doc-audit 结构化剥离 Frontmatter 机器字段与正文数学比较防误报，同时严拦真实尖括号占位', async () => {
    const dir = tmpProject({})
    try {
      mkdirSync(join(dir, 'docs', 'specs'), { recursive: true })
      const okSpec = join(dir, 'docs', 'specs', '261129-issue256-clean-spec.md')
      writeFileSync(okSpec, [
        '---\nkind: spec\ntitle: 清洁规范\nstatus: draft\nissue: 256\nowner: planner-1',
        'plan_critique: "passed (reviewer=critic-1, round=2, sha=07ed7f6c718b, summary=全文件 <= 788L 且 > 18 项校验通过，无 <占位> 误报)"',
        'owner_changed_reason: "交接原因：行数 <= 800 且 > 0"\n---\n\n# 清洁规范',
        '\n## 一、背景与边界声明\n\n- 边界约束：单文件 <= 788L 且覆盖 > 18 个用例，同时要求 fileCount < 10 且 count >= 2。\n- 复用现成模块：无外部依赖。',
        '\n## 二、设计方案与契约变更\n\n- 设计正文清晰完整，无任何未填占位符。\n\n## 三、备选方案与否决理由\n\n- 备选方案说明与否决理由。',
        '\n## 四、改动清单与影响面\n\n- 改动范围明确。\n\n## 五、冻结的验收标准\n\n- [ ] C1: 运行 `node -e "process.exit(0)"` 退出码 0。',
        '\n## 六、高风险点、门型与回滚路径\n\n- 门型：two-way，回滚方式明确。\n\n## 七、上线与兼容策略\n\n- 向后兼容。',
      ].join('\n'))
      const okRes = auditDoc({ repoRoot: dir, file: 'docs/specs/261129-issue256-clean-spec.md' })
      const angleErrs = okRes.errors.filter((e) => e.code === 'UNRESOLVED_ANGLE_PLACEHOLDER')
      if (angleErrs.length > 0) {
        return `Frontmatter 机器字段或正文数学比较触发误报：${JSON.stringify(angleErrs)}`
      }

      // 反面用例 1：Frontmatter 手写 title 含真实尖括号占位必须阻断
      const badFm = join(dir, 'docs', 'specs', '261129-issue256-badfm-spec.md')
      writeFileSync(badFm, readFileSync(okSpec, 'utf8').replace('title: 清洁规范', 'title: <请填写标题>'))
      const badFmRes = auditDoc({ repoRoot: dir, file: 'docs/specs/261129-issue256-badfm-spec.md' })
      if (!badFmRes.errors.some((e) => e.code === 'UNRESOLVED_ANGLE_PLACEHOLDER')) {
        return `Frontmatter 手写字段真实尖括号占位未被拦截：${JSON.stringify(badFmRes.errors)}`
      }

      // 反面用例 2：正文含真实尖括号占位必须阻断
      const badBody = join(dir, 'docs', 'specs', '261129-issue256-badbody-spec.md')
      writeFileSync(badBody, readFileSync(okSpec, 'utf8').replace('门型：two-way', '门型：<two-way | one-way>'))
      const badBodyRes = auditDoc({ repoRoot: dir, file: 'docs/specs/261129-issue256-badbody-spec.md' })
      if (!badBodyRes.errors.some((e) => e.code === 'UNRESOLVED_ANGLE_PLACEHOLDER')) {
        return `正文真实尖括号占位未被拦截：${JSON.stringify(badBodyRes.errors)}`
      }
    } finally { rmTree(dir) }
    return true
  }])

  cases.push(['C9 扩展：审查评论内联实证/安全扫描/人话补充、返工实证提交、PR 最新状态轮转与外部他人 PR 正文零篡改', async () => {
    const pairArts = [
      { relPath: 'shots/old.png', stage: 'before', bytes: 120, sha256Prefix: '111111111111', uploaded: { providerId: 'gitlab', url: '/up/old.png', markdown: '![old.png](/up/old.png)' } },
      { relPath: 'shots/new.png', stage: 'after', bytes: 140, sha256Prefix: '222222222222', uploaded: { providerId: 'gitlab', url: '/up/new.png', markdown: '![new.png](/up/new.png)' } },
    ]
    const ghArts = [{ relPath: 'shots/new.png', stage: 'after', bytes: 140, sha256Prefix: '222222222222' }]

    // 1) 返工 submit 评论带返工说明与最新实证附件（GitLab 双图 + GitHub 元数据回退）
    const rewGl = buildSubmitComments({
      isRework: true, round: 2, shortHead: 'bbbbbbb', branch: 'feat/r2', verifiedCmd: 'node t.mjs',
      prNumber: 33, prRefPrefix: '!', linkedIssues: [11], reworkSummary: '已修复空指针并更新深色对比图', artifacts: pairArts,
    })
    if (!rewGl.prCommentBody.includes('- **返工说明**：已修复空指针并更新深色对比图')
      || !rewGl.prCommentBody.includes('| 改前实证 | 改后实证 |')
      || !rewGl.prCommentBody.includes('\n\n- **下一步**：')
      || !rewGl.issueCommentBodyFor(11).includes('![new.png](/up/new.png)')) {
      return `返工 submit 评论缺少返工说明、双列实证对比或下一步前空行：\n${rewGl.prCommentBody}`
    }

    // 2) Round 1 退回 -> Round 2 返工 submit -> Round 2 审核通过 全周期 PR 正文受管刷新且保留手写节
    const dir = tmpProject({})
    try {
      gitInit(dir)
      await gitRun(dir, ['remote', 'add', 'origin', 'https://github.com/acme/demo.git'])
      let prBody = '## 变更摘要\n\n- 初始摘要\n\n## 人工架构备忘\n\n人类手写设计说明绝不可被覆盖。\n\n## 自查\n\n- [x] 人工已核对部署手册\n\n<!-- pf-state:{"taskId":"t-cyc"} -->\n'
      const posted = []
      let bodyPatchCount = 0
      const mkClient = (prAuthor = 'alice') => ({
        tier: 'gh-cli',
        async postComment(p) { posted.push(p); return { ok: true, id: posted.length } },
        async addLabels() { return { ok: true } },
        async removeLabel() { return { ok: true } },
        async listLabels() { return { ok: true, labels: [] } },
        async getIssue() { return { ok: true, body: '- [ ] C1: 验收条款一' } },
        async getPr() { return { ok: true, number: 55, author: prAuthor, body: prBody } },
        async updatePrBody({ body }) { bodyPatchCount += 1; prBody = body; return { ok: true, body } },
      })

      // Round 1 退回（真实写入 review-empirical.json 回执 + 透传 record 附件，不传 mock opts.artifacts）
      const ownCli = mkClient('alice')
      const receiptPath = resolveEmpiricalReceiptPath({
        gitDir: join(dir, '.git'), mode: 'task', task: { taskId: 't-cyc', prNumber: 55 }, prNo: 55, reviewRoot: dir, baseRef: 'main',
      })
      writeReceipt(receiptPath, { mode: 'task', round: 1, headSha: '1111111', artifacts: [pairArts[0]] })
      const r1 = await syncReviewToGitHub({
        mainRoot: dir, workTreeRoot: dir,
        ledger: { taskId: 't-cyc', role: 'maintainer', providerId: 'github', account: 'alice', prNumber: 55, linkedIssues: [66], baseSha: '0000000', baseBranch: 'main', verifiedCmd: 'node t.mjs', untrustedScan: { clean: true, warnings: [] } },
        round: 1, verdict: 'changes', headSha: '1111111', reviewerId: 'rev-1', implementerId: 'impl-1',
        empiricalSummary: '复现失败', summary: '需补空值保护', stopLoss: false, stopReasons: [],
        mustFixList: [{ id: 'M1', fingerprint: 'fp1', criterion: 'C1', file: 'a.mjs', line: 3, summary: 'C1 空值崩溃' }],
        shouldFixList: [], artifacts: [pairArts[1]],
        opts: { _ghClient: ownCli, _ghProbe: { env: { providerId: 'github', trackB: { tier: 'gh-cli', login: 'alice' } }, client: ownCli }, note: '整体结构清晰，补齐边界守卫后即可放行。' },
      })
      const r1PrCmt = posted.find((c) => c.number === 55)?.body ?? ''
      const r1IssCmt = posted.find((c) => c.number === 66)?.body ?? ''
      if (!r1.synced || !r1PrCmt.includes('- **安全与供应链扫描**：已通过静态供应链与安全扫描')
        || !r1PrCmt.includes('#### 实证附件与对比') || !r1PrCmt.includes('| 改前实证 | 改后实证 |')
        || !r1PrCmt.includes('#### 审查补充说明\n\n整体结构清晰') || !r1IssCmt.includes('#### 审查补充说明')
        || !prBody.includes('## 最新审查与实证状态') || !prBody.includes('Round 1 退回修改（CHANGES_REQUESTED）')
        || !prBody.includes('人类手写设计说明绝不可被覆盖。') || !prBody.includes('- [x] 人工已核对部署手册')) {
        return `Round 1 审查双写或 PR 状态刷新失败：\nCMT:\n${r1PrCmt}\nPR:\n${prBody}`
      }

      // Round 2 返工 submit 刷新 PR 正文
      const subRefresh = await refreshExistingPrBodyForSubmit({
        backend: ownCli, targetRepo: 'acme/demo', prNumber: 55, implRoot: null, taskId: 't-cyc',
        ledger: { taskId: 't-cyc', account: 'alice', branch: 'feat/r2', baseBranch: 'main', lastVerifyExitCode: 0, verifiedHead: '2222222', verifiedCmd: 'node t.mjs' },
        policy: { riskTier: 'medium', highRiskHits: [], oneWayBoundaryHits: [] },
        evidence: { gates: { full: { cmd: 'node t.mjs', exitCode: 0, durationMs: 5 } }, artifacts: ghArts },
        currentLogin: 'alice', currentHead: '2222222', changedFiles: ['a.mjs'], isRework: true, round: 2, reworkSummary: '已补空值保护',
      })
      if (!subRefresh.ok || !subRefresh.updated || !prBody.includes('Round 2 返工待审') || !prBody.includes('仅本地元数据（改后') || !prBody.includes('人类手写设计说明绝不可被覆盖。')) {
        return `Round 2 返工 submit 未刷新最新状态或破坏手写节：\n${prBody}`
      }

      // Round 2 审核通过刷新 PR 正文
      const r2 = await syncReviewToGitHub({
        mainRoot: dir, workTreeRoot: dir,
        ledger: { taskId: 't-cyc', role: 'maintainer', providerId: 'github', account: 'alice', prNumber: 55, linkedIssues: [66], baseSha: '0000000', verifiedCmd: 'node t.mjs' },
        round: 2, verdict: 'pass', headSha: '2222222', reviewerId: 'rev-2', implementerId: 'impl-1',
        empiricalSummary: '全绿通过', summary: '全部阻塞项已闭合', stopLoss: false, stopReasons: [], mustFixList: [], shouldFixList: [],
        opts: { _ghClient: ownCli, _ghProbe: { env: { providerId: 'github', trackB: { tier: 'gh-cli', login: 'alice' } }, client: ownCli }, artifacts: ghArts },
      })
      if (!r2.synced || !prBody.includes('Round 2 审核通过（PASS）') || !prBody.includes('人类手写设计说明绝不可被覆盖。')) {
        return `Round 2 审核通过未刷新 PR 正文最新状态：\n${prBody}`
      }

      // 3) 安全归属反面用例（#1243）：外部贡献者/他人 PR 正文即便含受管标题，updatePrBody 调用次数严格为 0，仅追加评论！
      const beforeExtPatches = bodyPatchCount
      prBody = '## 验证证据\n\n外部贡献者自己写的验证内容。\n'
      const extCli = mkClient('external-bob')
      const extRev = await syncReviewToGitHub({
        mainRoot: dir, workTreeRoot: dir,
        ledger: { taskId: 'review-pr-99', role: 'maintainer', providerId: 'github', externalPr: 99, prNumber: 99, linkedIssues: [], baseSha: '0000000', untrustedScan: { warnings: [{ ruleId: 'workflow-touch' }] } },
        round: 1, verdict: 'changes', headSha: '3333333', reviewerId: 'rev-ext', implementerId: 'external-bob',
        empiricalSummary: '仅静态扫描', summary: '请移除工作流改动', stopLoss: false, stopReasons: [], mustFixList: [], shouldFixList: [],
        opts: { _ghClient: extCli, _ghProbe: { env: { providerId: 'github', trackB: { tier: 'gh-cli', login: 'maintainer-alice' } }, client: extCli }, note: '感谢贡献，麻烦将 CI 修改拆分。' },
      })
      const extSub = await refreshExistingPrBodyForSubmit({
        backend: extCli, targetRepo: 'acme/demo', prNumber: 99, implRoot: null, taskId: 'other-pr',
        ledger: { taskId: 'other-pr', account: 'maintainer-alice' }, policy: { riskTier: 'low' }, currentLogin: 'maintainer-alice',
      })
      const extCmt = posted.find((c) => c.number === 99)?.body ?? ''
      if (bodyPatchCount !== beforeExtPatches || !extRev.prBodyRefresh?.skipped || !extSub.skipped
        || !extCmt.includes('安全与供应链扫描') || !extCmt.includes('感谢贡献，麻烦将 CI 修改拆分。')) {
        return `外部/他人 PR 正文归属守卫失效：patches=${bodyPatchCount - beforeExtPatches}, rev=${JSON.stringify(extRev.prBodyRefresh)}, sub=${JSON.stringify(extSub)}`
      }
      // 4) SF1 归属补充：pr.headRepo 与 targetRepo 不一致或 role=inbound-external-pr 严格拒绝改写
      if (canRefreshPrBodyByOwnership({ ledger: { taskId: 't-fk', role: 'maintainer' }, pr: { headRepo: 'forker/demo', author: 'alice' }, currentLogin: 'alice', targetRepo: 'acme/demo' }).allowed
        || canRefreshPrBodyByOwnership({ ledger: { taskId: 't-inb', role: 'inbound-external-pr' }, pr: { author: 'alice' }, currentLogin: 'alice', targetRepo: 'acme/demo' }).allowed) {
        return 'pr.headRepo 外部 fork 或 inbound-external-pr 角色未拦截 PR 正文改写'
      }
      // 5) M1 CLI 回归：flow submit 放行 --note，同时继续硬拦 submit --body 与 rework --note
      const [cliNoteOk, cliBodyBlk, cliReworkNoteBlk] = await Promise.all([
        runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['submit', '--task', 'nonexistent-cli-m1', '--note', '返工说明测试'], { cwd: dir }),
        runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['submit', '--task', 'nonexistent-cli-m1', '--body', 'override'], { cwd: dir }),
        runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['rework', '--task', 'nonexistent-cli-m1', '--note', 'bad'], { cwd: dir }),
      ])
      if (cliNoteOk.stderr.includes('BLOCKED_GENERATED_BODY_HAS_SINGLE_PRODUCER')
        || cliBodyBlk.status !== 2 || !cliBodyBlk.stderr.includes('BLOCKED_GENERATED_BODY_HAS_SINGLE_PRODUCER')
        || cliReworkNoteBlk.status !== 2 || !cliReworkNoteBlk.stderr.includes('BLOCKED_GENERATED_BODY_HAS_SINGLE_PRODUCER')) {
        return `M1 CLI 门禁回归异常：note=${cliNoteOk.stderr} body=${cliBodyBlk.stderr} rework=${cliReworkNoteBlk.stderr}`
      }
    } finally { rmTree(dir) }
    return true
  }])
}
