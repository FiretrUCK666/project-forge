/**
 * fixtures-collab-lifecycle.mjs —— 切片 E1（Issue #271，C1–C8）全生命周期 Issue/PR/MR 正文与评论单源统一、
 * 人话补充位、归档路径刷新、跨平台写入口守卫、双编号空间审查与 CLI 多值参数正反双向行为断言。
 */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { getRepeatedFlagValues, parseStandardCli } from '../../kit/skills/lib/cli.mjs'
import { renderCriteriaProgressChecklist } from '../../kit/skills/lib/collab-render.mjs'
import {
  buildClaimComments,
  buildEscalatedResolvedComment,
  buildMergeComments,
  buildReviewComments,
  buildSubmitComments,
} from '../../kit/skills/lib/doc-comments.mjs'
import { formatArtifactEvidenceLines } from '../../kit/skills/lib/empirical-artifacts.mjs'
import { createGitHubClient } from '../../kit/skills/lib/github-client.mjs'
import { extractPlanDocContext } from '../../kit/skills/lib/doc-snapshot.mjs'
import { hydrateIssueBody, normalizeEscapedNewlines } from '../../kit/skills/lib/issue-template-hydrate.mjs'
import { createDefaultLedger, createExploredEvidence, readTaskLedger, updateTaskLedger } from '../../kit/skills/lib/ledger.mjs'
import { claimLocalIssue, createLocalIssue, getLocalIssue, releaseLocalIssue } from '../../kit/skills/lib/local-issues.mjs'
import { normalizeEscapedNewlinesSafe } from '../../kit/skills/lib/markdown-scan.mjs'
import { collectPlanSummaryMeta, hasNativeCriteriaInBody, syncIssueSummaryBody } from '../../kit/skills/lib/plan-sync.mjs'
import {
  CAPABILITY_KEYS,
  GITCODE_PROVIDER,
  GITEA_PROVIDER,
  GITEE_PROVIDER,
  GITHUB_PROVIDER,
  GITLAB_PROVIDER,
  createProviderClient,
} from '../../kit/skills/lib/platform.mjs'
import { buildLatestReviewStatusSection, hydratePrTemplateBody } from '../../kit/skills/lib/pr-template-hydrate.mjs'
import { appendPreInitNote } from '../../kit/skills/lib/session-state.mjs'
import { RemoteApiBackend, TASK_BACKEND_METHODS } from '../../kit/skills/lib/task-backend.mjs'
import { handleFinalize } from '../../kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs'
import { handleSubmit } from '../../kit/skills/dev-flow/scripts/flow-lifecycle.mjs'
import { syncMergedIssuesAndEscalations, syncPostMergeTargets } from '../../kit/skills/dev-flow/scripts/flow-merge.mjs'
import { ackInboundExternalPr } from '../../kit/skills/dev-flow/scripts/flow-start-helpers.mjs'
import { syncReviewToGitHub } from '../../kit/skills/dev-review/scripts/review-sync.mjs'
import { resolveRepoRoots, writeJsonAtomic } from '../../kit/skills/lib/git.mjs'
import { verificationEvidencePath } from '../../kit/skills/lib/workflow-policy.mjs'
import { assertLocalIssuesWellFormed } from './fixtures-collab-invariants.mjs'
import { gitInit, gitSync, rmTree, runAbsAsync, tmpProject } from './fixtures-helpers.mjs'

export function registerCollabLifecycleCases(cases) {
  cases.push(['[collab-lifecycle][E1-C1] pf:plan-summary 瘦身为 4 行状态栏、外部无验收节 Issue 折叠兜底与 trimEnd 判等', async () => {
    const dir = tmpProject({
      'docs/specs/261129-issue10-demo-spec.md': [
        '---', 'kind: spec', 'title: 示例规范', 'status: approved', 'issue: 10',
        'plan_critique: "passed (reviewer=crit-1, round=1, sha=abc1234, summary=结构通过)"',
        '---', '', '# 示例', '', '## 五、冻结的验收标准', '',
        '- [x] C1: 条款一', '- [ ] C2: 条款二',
      ].join('\n'),
    })
    try {
      const meta = collectPlanSummaryMeta({
        repoRoot: dir, mainRoot: dir, ledger: { specFile: 'docs/specs/261129-issue10-demo-spec.md' },
        files: ['docs/specs/261129-issue10-demo-spec.md'], phase: 'approve', round: 1, metaLabel: 'approved',
      })
      if (meta.summaryBlock.includes('| 条款 | 状态 | 说明 |')) {
        return `pf:plan-summary 仍包含重复假表：\n${meta.summaryBlock}`
      }
      if (!meta.summaryBlock.includes('- **当前状态**：') || !meta.summaryBlock.includes('- **验收进度**：1/2 已完成')
        || !meta.summaryBlock.includes('- **内审摘要**：结构通过')) {
        return `pf:plan-summary 4 行状态栏或结构化 Critique 摘要缺失：\n${meta.summaryBlock}`
      }

      // 正例：已有 ## 验收标准 的 Issue 不重复追加折叠清单
      let nativeBody = '## 验收标准\n\n- [ ] C1: 条款一\n- [ ] C2: 条款二\n'
      let nativeUpdates = 0
      const mkBackend = (getBody, setBody) => ({
        async getIssue() { return { ok: true, body: getBody() } },
        async updateIssueBody({ body }) { setBody(body); return { ok: true, body } },
      })
      await syncIssueSummaryBody(mkBackend(() => nativeBody, (b) => { nativeUpdates += 1; nativeBody = b }), {
        repo: 'acme/demo', number: 10, summaryBlock: meta.summaryBlock, criteria: meta.critList,
      })
      if (!hasNativeCriteriaInBody(nativeBody) || nativeBody.includes('<details>') || !nativeBody.includes('- [x] C1: 条款一')) {
        return `已含原生验收节的 Issue 不应追加折叠清单且应同步勾选：\n${nativeBody}`
      }

      // trimEnd 判等：local-only 去掉尾换行再同步不触发冗余写入
      const updatesBeforeTrim = nativeUpdates
      nativeBody = nativeBody.trimEnd()
      await syncIssueSummaryBody(mkBackend(() => nativeBody, (b) => { nativeUpdates += 1; nativeBody = b }), {
        repo: 'acme/demo', number: 10, summaryBlock: meta.summaryBlock, criteria: meta.critList,
      })
      if (nativeUpdates !== updatesBeforeTrim) {
        return `trimEnd 尾换行差异仍触发了冗余写入（updates=${nativeUpdates} vs ${updatesBeforeTrim}）`
      }

      // 反例：外部人工 Issue 缺少 ## 验收标准（代码块内的伪标题不计），应折叠兜底原生复选框
      let extBody = '## 问题描述\n\n手工建单。\n\n```md\n## 验收标准\n- [ ] C1: 示例\n```\n'
      if (hasNativeCriteriaInBody(extBody)) return '代码围栏内的伪 ## 验收标准 不应判为原生验收节'
      await syncIssueSummaryBody(mkBackend(() => extBody, (b) => { extBody = b }), {
        repo: 'acme/demo', number: 11, summaryBlock: meta.summaryBlock, criteria: meta.critList,
      })
      if (!extBody.includes('<details>\n<summary>查看全部 2 条验收标准</summary>\n\n- [x] C1: 条款一')) {
        return `外部无验收节 Issue 缺少折叠原生复选框兜底：\n${extBody}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[collab-lifecycle][E1-C2] 全量提取 >=10 条验收标准、docRefs 唯一收敛（含 bug_report.md 补节）与围栏反引号安全换行', async () => {
    const tenCriteria = Array.from({ length: 10 }, (_, i) => `- [ ] C${i + 1}: 验收标准第 ${i + 1} 项`).join('\n')
    const dir = tmpProject({
      'docs/specs/261129-issue20-ten-spec.md': `---\nkind: spec\ntitle: 十条款\nstatus: draft\n---\n\n# 十条款\n\n## 五、冻结的验收标准\n\n${tenCriteria}\n`,
      '.github/ISSUE_TEMPLATE/bug_report.md': [
        '---', 'name: Bug report', '---', '',
        '## 实际发生什么', '', '<!-- desc -->', '',
        '## 期望发生什么', '', '<!-- exp -->', '',
        '## 影响面与严重度', '', '<!-- impact -->', '',
        '## 验收标准', '', '<!-- criteria -->', '',
        '## 不在本次范围', '', '<!-- oos -->',
      ].join('\n'),
    })
    try {
      const ctx = extractPlanDocContext(dir, ['docs/specs/261129-issue20-ten-spec.md'])
      if (ctx.criteria.length !== 10 || !ctx.criteria.some((c) => c.includes('C10:'))) {
        return `extractPlanDocContext 仍截断验收标准：count=${ctx.criteria.length}`
      }

      // 1) 无模板 fallback：docRefs 仅在 ## 关联的设计产物 出现 1 次，且不生成多余 ## 范围与依据
      const fbBody = hydrateIssueBody(null, 'feature', {
        summary: '背景现象说明',
        impact: '影响 `kit/skills/lib/cli.mjs`（severity=medium）',
        files: ['kit/skills/lib/cli.mjs'],
        docRefs: ['docs/specs/261129-issue20-ten-spec.md'],
        criteria: ['C1: 校验 `cli.mjs`'],
        outOfScope: '不动 Slice E2',
      }, { noTemplate: true })
      const fbHits = (fbBody.match(/docs\/specs\/261129-issue20-ten-spec\.md/g) ?? []).length
      if (fbHits !== 1 || fbBody.includes('## 范围与依据') || fbBody.includes('- 关联文档：')) {
        return `fallback Issue 正文重复输出 docRefs 或生成多余范围节（hits=${fbHits}）：\n${fbBody}`
      }

      // 2) bug_report.md 模板不含 ## 关联的设计产物，必须在 ## [NEXT STEP] 前自动补节且不重复
      const bugBody = hydrateIssueBody(dir, 'bug', {
        summary: '线上出现空指针异常',
        expected: '安全返回错误码',
        impact: '影响 `kit/skills/lib/plan-sync.mjs`（severity=high）',
        docRefs: ['docs/specs/261129-issue20-ten-spec.md'],
        criteria: ['C1: 运行单测通过'],
        outOfScope: '不改动其他模块',
        nextStep: 'node ".agents/skills/dev-flow/scripts/flow.mjs" start --issue 20',
      })
      const bugDocHits = (bugBody.match(/docs\/specs\/261129-issue20-ten-spec\.md/g) ?? []).length
      const docSecIdx = bugBody.indexOf('## 关联的设计产物')
      const nextIdx = bugBody.indexOf('## [NEXT STEP]')
      if (bugDocHits !== 1 || docSecIdx < 0 || nextIdx < 0 || !(docSecIdx < nextIdx)) {
        return `bug_report.md 缺节补录失败或顺序错误（hits=${bugDocHits}, docSec=${docSecIdx}, next=${nextIdx}）：\n${bugBody}`
      }
      // 反例：无 docRefs 时不追加空 ## 关联的设计产物
      const bugNoDoc = hydrateIssueBody(dir, 'bug', {
        summary: '纯缺陷', expected: '修复', impact: '局部（low）', criteria: ['C1: ok'], outOfScope: '无其他改动',
      })
      if (bugNoDoc.includes('## 关联的设计产物')) {
        return `无 docRefs 时不应追加 ## 关联的设计产物：\n${bugNoDoc}`
      }

      // 3) normalizeEscapedNewlinesSafe：保护代码围栏、行内反引号（单/双反引号）与 Windows 盘符路径，展开围栏外 \n
      const rawMixed = [
        '第一行\\n第二行与行内 `\\n` 以及双反引号 ``a`\\n`b`` 还有路径 C:\\new\\file.txt',
        '```js',
        'const escaped = "keep\\ninside\\nfence"',
        '```',
        '尾行\\n展开',
      ].join('\n')
      const safeNorm = normalizeEscapedNewlinesSafe(rawMixed)
      const aliasNorm = normalizeEscapedNewlines(rawMixed)
      if (safeNorm !== aliasNorm) return 'normalizeEscapedNewlines 未委托给 normalizeEscapedNewlinesSafe'
      if (!safeNorm.includes('第一行\n第二行') || !safeNorm.includes('尾行\n展开')) {
        return `围栏外 \\n 未展开：\n${safeNorm}`
      }
      if (!safeNorm.includes('`\\n`') || !safeNorm.includes('``a`\\n`b``')
        || !safeNorm.includes('C:\\new\\file.txt')
        || !safeNorm.includes('const escaped = "keep\\ninside\\nfence"')) {
        return `normalizeEscapedNewlinesSafe 破坏了反引号/围栏/Windows 路径：\n${safeNorm}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[collab-lifecycle][E1-C3] finalize 持久化 archivedDocRenames + merge 三源构造 renamedPaths 并围栏感知刷新归档路径', async () => {
    const dir = tmpProject({
      '.gitignore': '.worktrees/\n',
      'README.md': '# archive-refresh\n',
      'AGENTS.md': '# app\n\n```yaml\nquick-test: exit 0\nfull-test: exit 0\nsmoke-verify: none\nmerge-gate: exit 0\n```\n',
      'docs/specs/261129-issue30-arch-spec.md': [
        '---', 'kind: spec', 'title: 归档路径刷新', 'status: approved', 'tier: L3', 'created: 2026-11-29', 'updated: 2026-11-29',
        'issue: 30', 'branch: feat/arch', 'owner: plan-1', 'approved: true', 'implemented: false',
        'plan_critique: passed',
        'related_todo: ../todo/261129-issue30-arch-todo.md', '---', '', '# 归档路径刷新', '',
        '## 五、冻结的验收标准', '', '- [x] C1: 完成归档刷新',
      ].join('\n'),
      'docs/todo/261129-issue30-arch-todo.md': [
        '---', 'kind: todo', 'title: 归档路径刷新', 'status: active', 'created: 2026-11-29', 'updated: 2026-11-29',
        'issue: 30', 'branch: feat/arch', 'owner: plan-1', 'task_id: arch-task',
        'related_spec: ../specs/261129-issue30-arch-spec.md', '---', '', '# Todo', '',
        '- [x] C1: 完成归档刷新', '', '## 完成后的记录', '', '- **实际验证命令与结果**：已通过',
      ].join('\n'),
    })
    gitInit(dir, { branch: 'main' })
    const { recordAuthGrant } = await import('../../kit/skills/lib/doc-approval.mjs')
    recordAuthGrant(dir, { scope: 'repo-autonomous', userQuote: '维护者显式授予归档路径刷新测试仓级常规方案审批权限' })
    try {
      const baseSha = gitSync(dir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      const roots = await resolveRepoRoots(dir)
      await updateTaskLedger(dir, 'arch-task', createDefaultLedger({
        taskId: 'arch-task', slug: 'arch', caseType: 4, tier: 1, role: 'local-only', status: 'claimed',
        claimedAt: new Date().toISOString(), claimedBy: 'impl-1', implementerId: 'impl-1',
        branch: 'main', baseBranch: 'main', baseSha, worktreePath: '.',
        linkedIssues: [30],
        specFile: 'docs/specs/261129-issue30-arch-spec.md',
        todoFile: 'docs/todo/261129-issue30-arch-todo.md',
        explored: createExploredEvidence({ at: new Date().toISOString(), source: 'repo-map', tier: 'single-pass', symbolCount: 1, by: 'impl-1' }),
      }), { createIfMissing: true })

      const fin = await handleFinalize({
        task: 'arch-task',
        'no-tdd': true,
        'skip-govern': true,
        reason: '离线夹具聚焦验证 finalize 归档迁移对持久化与 merge 归档路径刷新，跳过治理巡检的代价是不扫描其余非变更目录',
        json: true,
      }, roots)
      if (fin.exitCode !== 0) return `finalize 失败：exitCode=${fin.exitCode}`
      const ledAfterFin = readTaskLedger(dir, 'arch-task')
      const renames = ledAfterFin?.archivedDocRenames ?? []
      if (!renames.some((r) => r.from === 'docs/specs/261129-issue30-arch-spec.md' && r.to === 'docs/archive/specs/261129-issue30-arch-spec.md')
        || !renames.some((r) => r.from === 'docs/todo/261129-issue30-arch-todo.md' && r.to === 'docs/archive/todo/261129-issue30-arch-todo.md')) {
        return `finalize 未将迁移对持久化至 ledger.archivedDocRenames：${JSON.stringify(renames)}`
      }

      // 端到端 merge 同步：刷新 ## 关联的设计产物 且绝不改写代码围栏内的旧路径
      let issueBody = [
        '## 背景与现象', '', '测试归档刷新。', '',
        '## 验收标准', '', '- [ ] C1: 完成归档刷新', '',
        '## 关联的设计产物', '',
        '- `docs/specs/261129-issue30-arch-spec.md`',
        '- `docs/todo/261129-issue30-arch-todo.md`', '',
        '```sh',
        'cat docs/specs/261129-issue30-arch-spec.md',
        '```', '',
      ].join('\n')
      const mockBk = {
        prRefPrefix: '#',
        capabilities: { api: true },
        async postComment() { return { ok: true } },
        async removeLabel() { return { ok: true } },
        async getIssue() { return { ok: true, body: issueBody, state: 'OPEN' } },
        async updateIssueBody({ body }) { issueBody = body; return { ok: true, body } },
        async closeIssue() { return { ok: true } },
      }
      await syncMergedIssuesAndEscalations({
        backend: mockBk, repo: 'acme/demo', mainRoot: dir, implRoot: dir, ledger: ledAfterFin,
        taskId: 'arch-task', baseBranch: 'main', issueCommentBody: '### 已合并', statePayload: { action: 'merged' },
        mergeComments: [], syncFailures: [], issueCloseDecisions: [],
      })
      if (!issueBody.includes('- `docs/archive/specs/261129-issue30-arch-spec.md`')
        || !issueBody.includes('- `docs/archive/todo/261129-issue30-arch-todo.md`')) {
        return `merge 未刷新 Issue 中关联的设计产物为归档路径：\n${issueBody}`
      }
      if (!issueBody.includes('cat docs/specs/261129-issue30-arch-spec.md')) {
        return `围栏内示例代码路径被误改写：\n${issueBody}`
      }

      // 旧账本回退推导：无 archivedDocRenames 且 specFile === archivedSpecFile 时仍可推导旧路径
      let legacyBody = '## 关联的设计产物\n\n- `docs/specs/261129-issue30-arch-spec.md`\n'
      const legacyLedger = { ...ledAfterFin, archivedDocRenames: undefined }
      await syncMergedIssuesAndEscalations({
        backend: { ...mockBk, async getIssue() { return { ok: true, body: legacyBody, state: 'OPEN' } }, async updateIssueBody({ body }) { legacyBody = body; return { ok: true, body } } },
        repo: 'acme/demo', mainRoot: dir, implRoot: dir, ledger: legacyLedger,
        taskId: 'arch-task', baseBranch: 'main', issueCommentBody: '### 已合并', statePayload: { action: 'merged' },
        mergeComments: [], syncFailures: [], issueCloseDecisions: [],
      })
      if (!legacyBody.includes('docs/archive/specs/261129-issue30-arch-spec.md')) {
        return `旧账本回退推导未能刷新归档路径：\n${legacyBody}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[collab-lifecycle][E1-C4] renderCriteriaProgressChecklist、PR 摘要原生复选框、updateChecklistByEvidence 仅限自查与精简最新审查状态', async () => {
    const shortList = renderCriteriaProgressChecklist([
      { id: 'C2', checked: false, text: '第二条\n多行折叠' },
      { id: 'C1', checked: true, text: '第一条' },
    ])
    if (shortList.folded || shortList.lines[0] !== '- [x] C1: 第一条' || shortList.lines[1] !== '- [ ] C2: 第二条 多行折叠') {
      return `renderCriteriaProgressChecklist 短清单渲染异常：${JSON.stringify(shortList)}`
    }
    const longList = renderCriteriaProgressChecklist({
      criteria: Array.from({ length: 6 }, (_, i) => ({ id: `C${i + 1}`, checked: i < 2, text: `条款 ${i + 1}` })),
    })
    if (!longList.folded || !longList.block.includes('<details>\n<summary>查看全部 6 条验收标准</summary>\n\n- [x] C1:')) {
      return `renderCriteriaProgressChecklist 长清单折叠格式异常：\n${longList.block}`
    }

    const dir = tmpProject({
      '.github/pull_request_template.md': [
        '## 变更摘要', '', '<!-- sum -->', '',
        '## 验收标准', '', '- [ ] C99: 运行测试门禁与文档同步（未完成绝不可误勾）', '',
        '## 关联 Issue 与文档', '', '<!-- iss -->', '',
        '## 验证证据', '', '<!-- ver -->', '',
        '## 自查', '',
        '- [ ] 已跑完验证门禁',
        '```md',
        '- [ ] 已跑完验证门禁（围栏内绝不可误勾）',
        '```',
      ].join('\n'),
      'docs/specs/261129-issue40-pr-spec.md': [
        '---', 'kind: spec', 'title: PR单源', 'status: approved', '---', '',
        '## 五、冻结的验收标准', '',
        '- [ ] C1: 测试门禁未完成条目（绝不可被 updateChecklistByEvidence 误勾）',
        '- [x] C2: 已完成条目',
      ].join('\n'),
    })
    try {
      const arts = [{ relPath: 'shots/demo.png', stage: 'after', bytes: 2048, sha256Prefix: '1234567890ab' }]
      const prBody = hydratePrTemplateBody({
        repoRoot: dir, taskId: 'pr-c4',
        ledger: {
          taskId: 'pr-c4', caseType: 4, branch: 'feat/pr-c4', baseBranch: 'main',
          specFile: 'docs/specs/261129-issue40-pr-spec.md', linkedIssues: [40],
          lastVerifyExitCode: 0, verifiedHead: 'abcdef1', verifiedCmd: 'node scripts/dev/preflight.mjs',
        },
        policy: { riskTier: 'medium', highRiskHits: [], oneWayBoundaryHits: [] },
        evidence: { gates: { full: { cmd: 'node t.mjs', exitCode: 0, durationMs: 12 } }, artifacts: arts },
        currentHead: 'abcdef1', changedFiles: ['kit/skills/lib/pr-template-hydrate.mjs'],
        includeLatestStatus: true, latestStatusPhase: 'review-pass', round: 1,
      })
      if (!prBody.includes('- [ ] C1: 测试门禁未完成条目（绝不可被 updateChecklistByEvidence 误勾）')) {
        return `updateChecklistByEvidence 误勾了 ## 变更摘要 中的未完成 C1 复选框：\n${prBody}`
      }
      if (!prBody.includes('- [ ] C99: 运行测试门禁与文档同步（未完成绝不可误勾）')) {
        return `updateChecklistByEvidence 误勾了 ## 验收标准 节复选框：\n${prBody}`
      }
      if (!prBody.includes('- [x] 已跑完验证门禁（已实证：') || !prBody.includes('- [ ] 已跑完验证门禁（围栏内绝不可误勾）')) {
        return `## 自查 节正常勾选或围栏保护异常：\n${prBody}`
      }
      const tblCount = (prBody.match(/\| 实证附件 \| 字节数 \| 校验指纹 \| 实证观察摘要 \| 附件展示 \|/g) ?? []).length
      if (tblCount !== 1) return `5 列实证附件表应仅在验证证据节出现 1 次，实际=${tblCount}：\n${prBody}`

      const latestOnly = buildLatestReviewStatusSection({
        phase: 'review-pass', round: 1, headSha: 'abcdef1', artifacts: arts,
        visual: { required: true, uiFiles: ['ui.html'], satisfiedBy: 'artifacts' },
      })
      if (latestOnly.includes('| 实证附件 |') || !latestOnly.includes('- **实证附件**：1 个（详见「验证证据」节）')
        || !latestOnly.includes('- **视觉与交互核验**：已附真实非空实证附件')) {
        return `buildLatestReviewStatusSection 未精简为单行摘要：\n${latestOnly}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[collab-lifecycle][E1-C5] 全阶段评论去自指 URL、人话补充位（--note / mergeNotes）、结构化升级关单与 flow --help', async () => {
    const prUrl = 'https://github.com/acme/demo/pull/51'
    const firstWithNote = buildSubmitComments({
      isRework: false, isHeadUpdate: false, round: 1, shortHead: '1111111', actorDisplay: '`impl-a`',
      branch: 'feat/c5', verifiedCmd: 'node t.mjs', prNumber: 51, prUrl, linkedIssues: [50],
      note: '补充边界保护，已跑 `node .agents/skills/dev-flow/scripts/flow.mjs verify`',
    })
    if (firstWithNote.prCommentBody.includes(prUrl) || !firstWithNote.prCommentBody.includes('- **补充说明**：补充边界保护，已跑 对应工作流命令')
      || !firstWithNote.issueCommentBodyFor(50).includes('- **补充说明**：补充边界保护，已跑 对应工作流命令')
      || !firstWithNote.issueCommentBodyFor(50).includes(`- **关联 PR**：${prUrl}`)) {
      return `首次提审 note 透传、脱敏或去自指异常：\nPR:\n${firstWithNote.prCommentBody}\nISS:\n${firstWithNote.issueCommentBodyFor(50)}`
    }
    const firstNoNote = buildSubmitComments({
      isRework: false, isHeadUpdate: false, round: 1, shortHead: '1111111', actorDisplay: '`impl-a`',
      branch: 'feat/c5', verifiedCmd: 'node t.mjs', prNumber: 51, prUrl, linkedIssues: [50],
    })
    if (firstNoNote.prCommentBody.includes('补充说明') || firstNoNote.prCommentBody.includes('\n\n\n')) {
      return `未传 note 时不应输出补充说明或空行：\n${firstNoNote.prCommentBody}`
    }
    const rewBoth = buildSubmitComments({
      isRework: true, round: 2, shortHead: '2222222', branch: 'feat/c5', verifiedCmd: 'node t.mjs',
      prNumber: 51, prUrl, linkedIssues: [50], reworkSummary: '修复边界', note: '附额外说明',
    })
    if (!rewBoth.prCommentBody.includes('- **返工说明**：修复边界') || !rewBoth.prCommentBody.includes('- **补充说明**：附额外说明')) {
      return `返工分支同时传 reworkSummary 与独立 note 渲染异常：\n${rewBoth.prCommentBody}`
    }

    const mrgWithNote = buildMergeComments({
      prNumber: 51, prUrl, branch: 'feat/c5', baseBranch: 'main', headSha: '2222222', mergeCommit: '3333333',
      reviewerId: 'rev-1', linkedIssues: [50], mergeNotes: '低风险收尾合入',
    })
    if (mrgWithNote.prCommentBody.includes(prUrl) || !mrgWithNote.prCommentBody.includes('- **合并说明**：低风险收尾合入')
      || !mrgWithNote.issueCommentBody.includes('- **合并说明**：低风险收尾合入')
      || !mrgWithNote.issueCommentBody.includes(`- **关联 PR**：${prUrl}`)) {
      return `buildMergeComments 合并说明或去自指异常：\nPR:\n${mrgWithNote.prCommentBody}\nISS:\n${mrgWithNote.issueCommentBody}`
    }
    const mrgNoNote = buildMergeComments({
      prNumber: 51, prUrl, branch: 'feat/c5', baseBranch: 'main', reviewerId: 'rev-1', linkedIssues: [50],
    })
    if (mrgNoNote.prCommentBody.includes('合并说明') || mrgNoNote.issueCommentBody.includes('合并说明')) {
      return `未传 mergeNotes 时不应输出合并说明`
    }

    const escBody = buildEscalatedResolvedComment({
      taskId: 't-51', baseBranch: 'main', prNumber: 51, prUrl, prRefPrefix: '#', branch: 'feat/c5', mergeNotes: '已闭环',
    })
    if (!escBody.includes('### 升级工单已随合并解决') || !escBody.includes(`- **关联 PR**：${prUrl}`) || !escBody.includes('- **合并说明**：已闭环')) {
      return `buildEscalatedResolvedComment 格式异常：\n${escBody}`
    }

    // syncPostMergeTargets 透传 mergeNotes 到 PR/Issue/升级单
    const posted = []
    await syncPostMergeTargets({
      backend: {
        prRefPrefix: '#', capabilities: { api: true },
        async postComment(p) { posted.push(p); return { ok: true } },
        async removeLabel() { return { ok: true } },
        async getIssue() { return { ok: true, state: 'OPEN', body: '## 验收标准\n- [ ] C1: ok' } },
        async updateIssueBody() { return { ok: true } },
        async closeIssue() { return { ok: true } },
      },
      repo: 'acme/demo', mainRoot: process.cwd(), implRoot: process.cwd(),
      ledger: { taskId: 't-51', branch: 'feat/c5', prNumber: 51, prUrl, linkedIssues: [50], escalatedIssues: [52] },
      taskId: 't-51', baseBranch: 'main', currentHead: '2222222', mergeRes: { mergeCommit: '3333333' },
      effectiveReviewer: 'rev-1', includePrComment: true, mergeNotes: '人工核对已通过',
    })
    const escPost = posted.find((p) => p.number === 52)
    if (!escPost?.body?.includes('### 升级工单已随合并解决') || !escPost?.body?.includes('- **合并说明**：人工核对已通过')) {
      return `syncPostMergeTargets 未将 mergeNotes 透传到结构化升级关单评论：\n${JSON.stringify(posted)}`
    }

    // 仅视觉核验无附件时，review 评论标题与列表间必须有空行
    const revVisOnly = buildReviewComments({
      round: 1, verdict: 'pass', headSha: '2222222', criteriaStatusText: 'pass: C1',
      faultInjectionText: '已验', prNum: 51, prUrl, linkedIssues: [50],
      artifacts: [], visual: { required: true, uiFiles: ['app.css'], satisfiedBy: 'observation', observation: '已核浅深色渲染正常' },
    })
    if (!revVisOnly.prCommentBody.includes('#### 实证附件与对比\n\n- **视觉与交互核验**：')) {
      return `仅视觉核验无附件时标题后缺少空行：\n${revVisOnly.prCommentBody}`
    }
    if (revVisOnly.prCommentBody.includes(prUrl) || !revVisOnly.prCommentBody.includes('- **关联 Issue**：#50')) {
      return `review PR 评论未去自指 URL 或缺少关联 Issue：\n${revVisOnly.prCommentBody}`
    }

    const helpRes = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['--help'])
    if (helpRes.status !== 0 || !/^\s*merge\b.*--note\s+<text>/m.test(helpRes.stdout)) {
      return `flow.mjs --help merge 帮助行缺少 [--note <text>]：\n${helpRes.stdout}`
    }
    return true
  }])

  cases.push(['[collab-lifecycle][E1-C6] 双编号空间同号 Issue/MR 审查双写 + 全 5 平台写入口换行与格式熔断 + 契约不变', async () => {
    if (CAPABILITY_KEYS.length !== 10 || TASK_BACKEND_METHODS.length !== 17) {
      return `契约数量变更：CAPABILITY_KEYS=${CAPABILITY_KEYS.length}, TASK_BACKEND_METHODS=${TASK_BACKEND_METHODS.length}`
    }
    if (GITLAB_PROVIDER.sharedIssuePrNumberSpace !== false || GITCODE_PROVIDER.sharedIssuePrNumberSpace !== false
      || GITHUB_PROVIDER.sharedIssuePrNumberSpace !== true || GITEE_PROVIDER.sharedIssuePrNumberSpace !== true
      || GITEA_PROVIDER.sharedIssuePrNumberSpace !== true) {
      return '5 平台 sharedIssuePrNumberSpace 声明不符合预期'
    }
    const glBk = new RemoteApiBackend({ providerId: 'gitlab', targetRepo: 'org/repo', client: {} })
    const gcBk = new RemoteApiBackend({ providerId: 'gitcode', targetRepo: 'org/repo', client: {} })
    const ghBk = new RemoteApiBackend({ providerId: 'github', targetRepo: 'org/repo', client: {} })
    if (glBk.sharedIssuePrNumberSpace !== false || gcBk.sharedIssuePrNumberSpace !== false || ghBk.sharedIssuePrNumberSpace !== true) {
      return 'RemoteApiBackend 未正确透传 sharedIssuePrNumberSpace'
    }

    // 双编号空间（Issue #1 + MR !1）同时双写两个目标；单编号空间（GitHub Issue #1 + PR #1）仅写 PR #1 不重复
    const dir = tmpProject({ 'README.md': '# dual-ns\n' })
    gitInit(dir, { branch: 'main' })
    const { recordAuthGrant } = await import('../../kit/skills/lib/doc-approval.mjs')
    recordAuthGrant(dir, { scope: 'repo-autonomous', userQuote: '维护者显式授予归档路径刷新测试仓级常规方案审批权限' })
    try {
      gitSync(dir, ['remote', 'add', 'origin', 'https://gitlab.com/org/repo.git'])
      const glPosted = []
      const mkClient = (sink) => ({
        tier: 'provider-api',
        async postComment(p) { sink.push(p); return { ok: true, id: sink.length } },
        async addLabels() { return { ok: true } },
        async removeLabel() { return { ok: true } },
        async listLabels() { return { ok: true, labels: [] } },
        async getIssue() { return { ok: true, body: '- [ ] C1: 条款一' } },
        async getPr() { return { ok: true, number: 1, author: 'alice', body: '## 变更摘要\n\n<!-- pf-state:{"taskId":"t-ns"} -->\n' } },
        async updatePrBody() { return { ok: true } },
      })
      const glCli = mkClient(glPosted)
      const rGl = await syncReviewToGitHub({
        mainRoot: dir, workTreeRoot: dir,
        ledger: { taskId: 't-ns', role: 'maintainer', providerId: 'gitlab', account: 'alice', prNumber: 1, linkedIssues: [1], baseSha: '0000000' },
        round: 1, verdict: 'pass', headSha: '1111111', reviewerId: 'rev-1', implementerId: 'impl-1',
        empiricalSummary: 'ok', summary: 'pass',
        opts: { _ghClient: glCli, _ghProbe: { env: { providerId: 'gitlab', trackB: { tier: 'provider-api', login: 'alice' } }, client: glCli } },
      })
      if (!rGl.synced || !glPosted.some((p) => p.isPr === true && p.number === 1) || !glPosted.some((p) => p.isPr === false && p.number === 1)) {
        return `双编号空间同号 Issue #1 + MR !1 丢弃了 Issue 审查评论：${JSON.stringify(glPosted)}`
      }

      const ghPosted = []
      const ghCli = mkClient(ghPosted)
      await syncReviewToGitHub({
        mainRoot: dir, workTreeRoot: dir,
        ledger: { taskId: 't-ns-gh', role: 'maintainer', providerId: 'github', account: 'alice', prNumber: 1, linkedIssues: [1], baseSha: '0000000' },
        round: 1, verdict: 'pass', headSha: '1111111', reviewerId: 'rev-1', implementerId: 'impl-1',
        empiricalSummary: 'ok', summary: 'pass',
        opts: { _ghClient: ghCli, _ghProbe: { env: { providerId: 'github', trackB: { tier: 'provider-api', login: 'alice' } }, client: ghCli } },
      })
      if (ghPosted.length !== 1 || ghPosted[0].isPr !== true) {
        return `单编号空间同号 PR/Issue #1 不应重复双写：${JSON.stringify(ghPosted)}`
      }
    } finally {
      rmTree(dir)
    }

    // platform-providers 与 github-client 写入口统一安全换行 + 折叠多节标题熔断
    const sentBodies = []
    const provCli = createProviderClient({
      providerId: 'gitlab', apiBaseUrl: 'https://gitlab.example/api/v4', repoSlug: 'org/repo', token: 'tok',
      httpRequest: async ({ body }) => { sentBodies.push(body?.description ?? body?.body ?? ''); return { ok: true, status: 200, data: { iid: 1, id: 1, body: body?.body, description: body?.description } } },
    })
    await provCli.createIssue({ repo: 'org/repo', title: 'T', body: '## 节一\\n\\n正文与 `\\n` 保留\\n\\n## 节二\\n\\n行二' })
    if (!sentBodies[0].includes('## 节一\n\n正文与 `\\n` 保留\n\n## 节二')) {
      return `platform-providers createIssue 未安全展开换行或破坏反引号：${sentBodies[0]}`
    }
    let provBlocked = false
    try {
      await provCli.postComment({ repo: 'org/repo', number: 1, body: '## 标题一 ## 标题二 折叠单行' })
    } catch (err) {
      provBlocked = err?.code === 'BLOCKED_MALFORMED_MARKDOWN_BODY'
    }
    if (!provBlocked) return 'platform-providers postComment 未拦截折叠单行多标题正文'

    const ghSent = []
    const ghClient = createGitHubClient({
      tier: 'node-https-token', repo: 'acme/demo', token: 'tok',
      httpsRequest: async (_m, _p, _t, bodyObj) => { ghSent.push(bodyObj?.body ?? ''); return { ok: true, status: 200, data: { number: 1, id: 1, body: bodyObj?.body } } },
    })
    await ghClient.createPr({ targetRepo: 'acme/demo', head: 'feat/x', base: 'main', title: 'T', body: '## 摘要\\n\\n内容 `\\n`\\n\\n## 证据\\n\\n绿灯' })
    if (!ghSent[0].includes('## 摘要\n\n内容 `\\n`\n\n## 证据')) {
      return `github-client createPr 未走 normalizeEscapedNewlinesSafe：${ghSent[0]}`
    }
    return true
  }])

  cases.push(['[collab-lifecycle][E1-C7] local-issues claim/release 幂等去重、ackInboundExternalPr statePayload 与实证附件视觉空行', async () => {
    const dir = tmpProject({
      '.gitignore': '.worktrees/\n',
      'README.md': '# local-dedup\n',
      'AGENTS.md': '# loc\n\n```yaml\nquick-test: exit 0\nfull-test: exit 0\nsmoke-verify: none\nmerge-gate: exit 0\n```\n',
    })
    gitInit(dir, { branch: 'main' })
    const { recordAuthGrant } = await import('../../kit/skills/lib/doc-approval.mjs')
    recordAuthGrant(dir, { scope: 'repo-autonomous', userQuote: '维护者显式授予归档路径刷新测试仓级常规方案审批权限' })
    try {
      const created = await createLocalIssue({ mainRoot: dir, title: '本地工单', body: '## 背景\n\n测试' })
      const c1 = await claimLocalIssue({ mainRoot: dir, number: created.number, taskId: 't-loc', agent: 'impl-1', branch: 'feat/loc' })
      const c2 = await claimLocalIssue({ mainRoot: dir, number: created.number, taskId: 't-loc', agent: 'impl-1', branch: 'feat/loc' })
      if (!c1.ok || !c2.ok || c2.deduplicated !== true || c2.skipped !== true) {
        return `claimLocalIssue 重复调用未幂等去重：c2=${JSON.stringify(c2)}`
      }
      const afterClaim = getLocalIssue({ mainRoot: dir, number: created.number })
      if (afterClaim.comments.length !== 1) return `claimLocalIssue 写入了重复评论：count=${afterClaim.comments.length}`

      const r1 = await releaseLocalIssue({ mainRoot: dir, number: created.number, taskId: 't-loc', agent: 'impl-1', branch: 'feat/loc', reason: '交接' })
      const r2 = await releaseLocalIssue({ mainRoot: dir, number: created.number, taskId: 't-loc', agent: 'impl-1', branch: 'feat/loc', reason: '交接' })
      if (!r1.ok || !r2.ok || r2.deduplicated !== true || r2.skipped !== true) {
        return `releaseLocalIssue 重复调用未幂等去重：r2=${JSON.stringify(r2)}`
      }
      const afterRel = getLocalIssue({ mainRoot: dir, number: created.number })
      if (afterRel.comments.length !== 2) return `releaseLocalIssue 写入了重复评论：count=${afterRel.comments.length}`

      // ackInboundExternalPr 补 statePayload
      const ackCalls = []
      await ackInboundExternalPr(
        { mainRoot: dir, gitDir: join(dir, '.git') },
        { remoteUrls: {}, declaredRepo: 'acme/demo' },
        88,
        {
          _backend: {
            prRefPrefix: '#', capabilities: { api: true },
            async postComment(p) { ackCalls.push(p); return { ok: true } },
            async addLabels() { return { ok: true } },
          },
        },
      )
      if (ackCalls[0]?.statePayload?.kind !== 'inbound-external-pr' || ackCalls[0]?.statePayload?.action !== 'ack' || ackCalls[0]?.statePayload?.prNumber !== 88) {
        return `ackInboundExternalPr 缺少 statePayload：${JSON.stringify(ackCalls[0])}`
      }

      // flow-lifecycle.mjs 本地模式透传 isHeadUpdate 与 note
      const roots = await resolveRepoRoots(dir)
      const head1 = gitSync(dir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      writeFileSync(join(dir, 'README.md'), '# local-dedup v2\n', 'utf8')
      gitSync(dir, ['add', 'README.md'])
      gitSync(dir, ['-c', 'user.name=Dev', '-c', 'user.email=dev@local.dev', 'commit', '-m', 'docs: update readme'])
      const head2 = gitSync(dir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      await updateTaskLedger(dir, 't-loc-sub', createDefaultLedger({
        taskId: 't-loc-sub', slug: 'loc-sub', caseType: 1, tier: 1, role: 'local-only', status: 'claimed',
        claimedAt: new Date().toISOString(), claimedBy: 'impl-loc', implementerId: 'impl-loc',
        branch: 'main', baseBranch: 'main', baseSha: head1, worktreePath: '.',
        linkedIssues: [created.number], verifiedHead: head2, verifiedCmd: 'exit 0', lastVerifyExitCode: 0,
        lastSubmittedHead: head1,
      }), { createIfMissing: true })
      writeJsonAtomic(verificationEvidencePath(roots.gitDir, 't-loc-sub'), {
        taskId: 't-loc-sub', headSha: head2, exitCode: 0, mode: 'full',
        gates: {
          docStatic: { cmd: 'doc-static', headSha: head2, exitCode: 0, ok: true, succeeded: true },
          quick: { cmd: 'exit 0', headSha: head2, exitCode: 0, ok: true, succeeded: true },
          full: { cmd: 'exit 0', headSha: head2, exitCode: 0, ok: true, succeeded: true },
          gate: { cmd: 'exit 0', headSha: head2, exitCode: 0, ok: true, succeeded: true },
        },
      })
      const subRes = await handleSubmit({ task: 't-loc-sub', agent: 'impl-loc', note: '本地同轮补充说明', json: true }, roots)
      const afterSub = getLocalIssue({ mainRoot: dir, number: created.number })
      const lastCmt = afterSub.comments[afterSub.comments.length - 1]?.body ?? ''
      if (subRes.exitCode !== 0 || !lastCmt.includes('HEAD 更新') || !lastCmt.includes('- **补充说明**：本地同轮补充说明')) {
        return `flow-lifecycle 本地模式未透传 isHeadUpdate 或 note：exit=${subRes.exitCode}, body=\n${lastCmt}`
      }
      assertLocalIssuesWellFormed(dir, 'E1-C7 local-submit')
    } finally {
      rmTree(dir)
    }

    // empirical-artifacts 附件大图/对比表后自动补空行，防止粘连视觉核验列表
    const imgVisLines = formatArtifactEvidenceLines({
      records: [{ relPath: 'shots/after.png', stage: 'after', bytes: 120, sha256Prefix: 'aaaaaaaaaaaa', uploaded: { url: '/up/after.png', markdown: '![after.png](/up/after.png)' } }],
      visual: { required: true, uiFiles: ['ui.css'], satisfiedBy: 'artifacts' },
    }).join('\n')
    if (!imgVisLines.includes('![after.png](/up/after.png)\n\n- **视觉与交互核验**：')) {
      return `实证大图与视觉核验列表之间缺少空行：\n${imgVisLines}`
    }
    return true
  }])

  cases.push(['[collab-lifecycle][E1-C8] cli.mjs 多值参数确定性收集、标量别名兼容与 session-state 多行 decision 落盘', async () => {
    const parsed = parseStandardCli(
      ['note', '--decision', '结论一', '--decision', '结论二', '--note', '说明A', '--note', '说明B', '--by', 'b1', '--actor', 'b2', '--tag', 't1', '--tag', 't2'],
      {
        subcommands: ['note'],
        valueFlags: ['decision', 'note', 'agent', 'tag'],
        multiFlags: ['tag'],
        aliases: { by: 'agent', actor: 'agent' },
      },
    )
    if (parsed.opts.decision !== '结论一\n结论二' || parsed.opts.note !== '说明A\n说明B') {
      return `可重复文本参数拼接失败：decision=${JSON.stringify(parsed.opts.decision)}, note=${JSON.stringify(parsed.opts.note)}`
    }
    if (parsed.opts.agent !== 'b2') {
      return `标量别名 --by/--actor 末值兼容被破坏：agent=${JSON.stringify(parsed.opts.agent)}`
    }
    if (JSON.stringify(parsed.multiValues.agent) !== JSON.stringify(['b1', 'b2'])
      || JSON.stringify(getRepeatedFlagValues(parsed.opts, 'decision')) !== JSON.stringify(['结论一', '结论二'])) {
      return `multiValues 或 getRepeatedFlagValues 异常：${JSON.stringify(parsed.multiValues)}`
    }
    if (JSON.stringify(parsed.opts.tag) !== JSON.stringify(['t1', 't2'])) {
      return `multiFlags 冲突优先失效：tag=${JSON.stringify(parsed.opts.tag)}`
    }
    // 单次传参保持原始字符串零破坏
    const single = parseStandardCli(['note', '--decision', '单条'], { subcommands: ['note'], valueFlags: ['decision'] })
    if (single.opts.decision !== '单条') return `单次 --decision 应保持标量字符串：${JSON.stringify(single.opts.decision)}`

    // session-state appendPreInitNote 将多行 decision 拆分为独立条目
    const dir = tmpProject({ 'README.md': '# sess\n' })
    gitInit(dir, { branch: 'main' })
    const { recordAuthGrant } = await import('../../kit/skills/lib/doc-approval.mjs')
    recordAuthGrant(dir, { scope: 'repo-autonomous', userQuote: '维护者显式授予归档路径刷新测试仓级常规方案审批权限' })
    try {
      const res = appendPreInitNote(dir, { topic: 'multi-dec', decision: parsed.opts.decision })
      const decs = res?.topicState?.decisions ?? []
      if (decs.length !== 2 || !decs.includes('结论一') || !decs.includes('结论二')) {
        return `appendPreInitNote 未将多行 decision 拆为两条独立记录：${JSON.stringify(decs)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])
}
