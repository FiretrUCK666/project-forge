/**
 * fixtures-criteria-projection.mjs —— 协作面统一状态投影、多端实时同步与受检 merge-gate 抵扣行为断言（C1–C6）。
 *
 * 自动被 `scripts/dev/fixtures.mjs` 发现并注册为 `--domain criteria-projection`。
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  CRITERIA_LIFECYCLE_STAGES,
  normalizeMustFixCriteria,
  parseStructuredCriterionIds,
  projectCriteriaLifecycleState,
} from '../../kit/skills/lib/collab-render.mjs'
import {
  patchPrSummaryCriteriaBlock,
  syncCollaborationSurfaces,
} from '../../kit/skills/lib/collab-sync.mjs'
import {
  cmdContainsSubcommand,
  computeMergeGateConfigHash,
  gateCoversCommand,
  resolveMergeGateDeduction,
  verifyMergeGateRunsDerivedPipeline,
} from '../../kit/skills/lib/gate-receipt.mjs'
import { extractCriteria } from '../../kit/skills/lib/criteria-lock.mjs'
import { createDefaultLedger, createExploredEvidence, updateTaskLedger } from '../../kit/skills/lib/ledger.mjs'
import { createLocalIssue, getLocalIssue } from '../../kit/skills/lib/local-issues.mjs'
import { assertWellFormedMarkdownBody } from '../../kit/skills/lib/markdown-scan.mjs'
import { hydratePrTemplateBody } from '../../kit/skills/lib/pr-template-hydrate.mjs'
import { renderReviewSection } from '../../kit/skills/lib/review-comment-render.mjs'
import { resolveRepoRoots } from '../../kit/skills/lib/git.mjs'
import { verificationEvidencePath } from '../../kit/skills/lib/workflow-policy.mjs'
import { handleVerify } from '../../kit/skills/dev-flow/scripts/flow-lifecycle.mjs'
import { refreshExistingPrBodyForSubmit } from '../../kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs'
import { syncPostMergeTargets } from '../../kit/skills/dev-flow/scripts/flow-merge.mjs'
import { normalizeMustFixObj, parseMustFixItem } from '../../kit/skills/dev-review/scripts/review-locks.mjs'
import { buildCriteriaStatusSummary, syncReviewToGitHub } from '../../kit/skills/dev-review/scripts/review-sync.mjs'
import { gitInit, gitSync, rmTree, tmpProject } from './fixtures-helpers.mjs'

function gitHead(cwd) {
  return gitSync(cwd, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
}

function gitCommitAll(cwd, msg) {
  gitSync(cwd, ['add', '-A'])
  gitSync(cwd, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', msg])
}

const THREE_CRITERIA = [
  { id: 'C1', checked: true, text: '单源状态投影零正则且评论上下一致' },
  { id: 'C2', checked: true, text: '全生命周期同步刷新 Issue 与 PR 上下两节' },
  { id: 'C3', checked: true, text: '受检 merge-gate 同干净 HEAD 安全抵扣' },
]

export function registerCriteriaProjectionCases(cases) {
  // C1: 结构化 Must-Fix 入账 + 零正文正则 + 五类边界下评论上行与下表 100% 同源一致
  cases.push(['[criteria-projection][CP-C1] 结构化条款入账、零正文正则与五类边界同源评论一致性', async () => {
    const rcrSrc = readFileSync('kit/skills/lib/review-comment-render.mjs', 'utf8')
    const rsSrc = readFileSync('kit/skills/dev-review/scripts/review-sync.mjs', 'utf8')
    if (rcrSrc.includes('blockerMatchesCriterion') || /\\b\(C\\d\+\)\\b/.test(rcrSrc) || /\\b\(C\\d\+\)\\b/.test(rsSrc)) {
      return 'review-comment-render.mjs 或 review-sync.mjs 仍残留渲染期正文猜条款正则'
    }

    const multi = parseMustFixItem('C3, C1: 缺少边界断言 src/a.mjs:10', 0)
    if (JSON.stringify(multi.criteria) !== '["C1","C3"]' || multi.criterion !== 'C1') {
      return `行首多条款前缀解析异常：${JSON.stringify(multi)}`
    }
    const freeform = parseMustFixItem('C1 关联逻辑触发 C2 失败 src/a.mjs:12', 1)
    if (freeform.criteria.length !== 0 || freeform.criterion !== undefined) {
      return `自由正文不应被正则猜条款：${JSON.stringify(freeform)}`
    }
    const objItem = normalizeMustFixObj({ criterion: 'C2', summary: 'C1 关联逻辑触发 C2 失败' }, 0)
    if (JSON.stringify(objItem.criteria) !== '["C2"]' || JSON.stringify(parseStructuredCriterionIds('C1 关联逻辑')) !== '[]') {
      return `结构化对象或自由串归一化异常：${JSON.stringify(objItem)}`
    }

    // 1) 正反交叉用例：criterion=C2 且 summary 提及 C1，绝不误伤 C1，且拒收 explicitCriteriaStatus 覆盖
    const sec1 = renderReviewSection({
      isFull: true, isIssue: false, round: 1, verdict: 'changes', headSha: 'aaaa111',
      criteria: THREE_CRITERIA,
      criteriaStatusText: 'fail: C1 / pass: C2, C3',
      mustFixList: [objItem],
    })
    if (!sec1.includes('- **逐条标准状态**：fail: C2 / pass: C1, C3')
      || !sec1.includes('| C1 | PASS |') || !sec1.includes('| C2 | FAIL |') || !sec1.includes('| C3 | PASS |')) {
      return `评论上行与下表不一致或误伤 C1：\n${sec1}`
    }

    // 2) 纯全局无条款阻塞：全置 PENDING（[ ]），绝不误判为 PASS
    const globalMf = normalizeMustFixObj({ id: 'MF-GLOBAL', summary: 'CI 构建脚本缺少只读权限声明' }, 0)
    const secGlobal = renderReviewSection({
      isFull: true, isIssue: false, round: 1, verdict: 'changes', headSha: 'aaaa111',
      criteria: THREE_CRITERIA, mustFixList: [globalMf],
    })
    if (!secGlobal.includes('- **逐条标准状态**：fail: MF-GLOBAL / pending: C1, C2, C3')
      || secGlobal.includes('| PASS |') || !secGlobal.includes('| C1 | PENDING |')) {
      return `纯全局阻塞误判为 PASS 或状态行异常：\n${secGlobal}`
    }

    // 3) 条款阻塞 + 全局阻塞并存：合并输出全部阻塞，绝不丢弃 MF-GLOBAL
    const secMixed = renderReviewSection({
      isFull: true, isIssue: false, round: 1, verdict: 'changes', headSha: 'aaaa111',
      criteria: THREE_CRITERIA, mustFixList: [objItem, globalMf],
    })
    if (!secMixed.includes('- **逐条标准状态**：fail: C2, MF-GLOBAL / pass: C1, C3')
      || !secMixed.includes('| C2 | FAIL |') || !secMixed.includes('| C1 | PASS |')) {
      return `混合阻塞丢弃了全局阻塞或表格不一致：\n${secMixed}`
    }

    // 4) 越界 C99：记入 unmappedIds 且纯越界不误勾 C1..C3
    const oobMf = normalizeMustFixObj({ criterion: 'C99', summary: '越界编号核验' }, 0)
    const projOob = projectCriteriaLifecycleState({
      stage: 'changes_requested', criteria: THREE_CRITERIA, mustFixList: [oobMf], round: 1, headSha: 'aaaa111',
    })
    if (!projOob.unmappedIds.includes('C99') || projOob.rows.some((r) => r.reviewStatus === 'PASS' || r.checkboxChecked)
      || projOob.criteriaStatusText !== 'fail: C99 / pending: C1, C2, C3') {
      return `越界 C99 语义异常：${JSON.stringify(projOob)}`
    }

    // 5) criteria.length === 0 时允许 explicitCriteriaStatus 兜底；无 explicit 时确定性输出
    const emptyExplicit = buildCriteriaStatusSummary({
      verdict: 'pass', headSha: '1234567', parsedCriteria: [], explicitStatus: 'custom-empty-status',
    })
    const emptyDefault = projectCriteriaLifecycleState({
      stage: 'changes_requested', criteria: [], mustFixList: [globalMf], headSha: '1234567',
    })
    if (emptyExplicit !== 'custom-empty-status' || emptyDefault.criteriaStatusText !== 'fail: MF-GLOBAL' || emptyDefault.summaryLine !== '未定义 C1..Cn') {
      return `空条款兜底语义异常：explicit=${emptyExplicit}, default=${JSON.stringify(emptyDefault)}`
    }
    if (JSON.stringify(normalizeMustFixCriteria({ id: 'C4' })) !== '["C4"]') {
      return 'id=C4 兜底归一化失败'
    }

    // 6) extractCriteria 行首锚定回归：正文含 `[x]`、arr[x]、matrix[X] 绝不误判 checked=true，行首 [x]/[X] 才判 checked=true
    const parsedLock = extractCriteria([
      '- [ ] C1: 正文含 `[x]` 与 arr[x] 和 matrix[X] 绝不误判为已完成',
      '- [x] C2: 行首小写 x 应判定为 checked=true',
      '- [X] C3: 行首大写 X 应判定为 checked=true',
    ].join('\n'))
    if (parsedLock.length !== 3 || parsedLock[0].checked !== false || parsedLock[1].checked !== true || parsedLock[2].checked !== true) {
      return `extractCriteria 行首复选框锚定回归失败：${JSON.stringify(parsedLock)}`
    }
    return true
  }])

  // C2: 单切片七态确定性投影矩阵 + 1:N 总控 PRD 模式
  cases.push(['[criteria-projection][CP-C2] 七态单切片确定性投影与 1:N 总控 PRD 模式', async () => {
    if (CRITERIA_LIFECYCLE_STAGES.length !== 7) return `阶段枚举数异常：${CRITERIA_LIFECYCLE_STAGES.join(',')}`
    const byStage = Object.fromEntries(
      CRITERIA_LIFECYCLE_STAGES.map((stage) => [
        stage,
        projectCriteriaLifecycleState({
          stage,
          criteria: THREE_CRITERIA,
          mustFixList: stage === 'changes_requested' ? [{ id: 'MF-1', criterion: 'C2', summary: 'C2 待修' }] : [],
          round: 2,
          headSha: 'abc1234567',
          mergeCommit: 'def5678901',
        }),
      ]),
    )

    for (const st of ['planning', 'implementing', 'submitted', 'reworked']) {
      if (byStage[st].rows.some((r) => r.checkboxChecked || r.reviewStatus !== 'PENDING')) {
        return `${st} 态未审先勾或非 PENDING：${JSON.stringify(byStage[st].rows)}`
      }
      if (/(?<!实施自检)已完成/.test(byStage[st].summaryLine)) {
        return `${st} 态不应宣称条款「已完成」：${byStage[st].summaryLine}`
      }
    }
    if (byStage.submitted.summaryLine !== '独立审查待验 0/3（实施自检已完成，审查通过后自动勾选）'
      || byStage.reworked.summaryLine !== '独立审查待验 0/3（Round 2，实施自检已完成，审查通过后自动勾选）') {
      return `submitted/reworked 口径不符：${byStage.submitted.summaryLine} | ${byStage.reworked.summaryLine}`
    }
    const chg = byStage.changes_requested
    if (!chg.rows.find((r) => r.id === 'C1')?.checkboxChecked
      || chg.rows.find((r) => r.id === 'C2')?.checkboxChecked
      || !chg.summaryLine.includes('独立审查退回（Round 2：2/3 通过，1 项待修：C2）')) {
      return `changes_requested 命中条款态异常：${JSON.stringify(chg)}`
    }
    const chgGlobal = projectCriteriaLifecycleState({
      stage: 'changes_requested', criteria: THREE_CRITERIA,
      mustFixList: [{ id: 'MF-G1', summary: '全局阻塞' }], round: 1, headSha: 'abc1234',
    })
    if (chgGlobal.rows.some((r) => r.checkboxChecked || r.reviewStatus !== 'PENDING')
      || !chgGlobal.summaryLine.includes('待全局阻塞修复（1 项阻塞：MF-G1）')) {
      return `changes_requested 纯全局阻塞态异常：${JSON.stringify(chgGlobal)}`
    }
    if (!byStage.review_passed.rows.every((r) => r.checkboxChecked && r.reviewStatus === 'PASS')
      || byStage.review_passed.summaryLine !== '独立审查通过 3/3 · 待合入') {
      return `review_passed 态异常：${JSON.stringify(byStage.review_passed)}`
    }
    if (!byStage.merged.rows.every((r) => r.checkboxChecked && r.reviewStatus === 'PASS')
      || !byStage.merged.summaryLine.includes('已验收合入 3/3（3/3 已完成：[x] C1、[x] C2、[x] C3）')
      || !byStage.merged.latestStatusText.includes('已合并（MERGED @ `def5678`）')) {
      return `merged 终态口径不兼容既有断言：${byStage.merged.summaryLine} | ${byStage.merged.latestStatusText}`
    }

    const masterProj = projectCriteriaLifecycleState({
      stage: 'submitted',
      criteria: [{ id: 'C1', checked: true, text: '已合入切片一' }, { id: 'C2', checked: false, text: '未合入切片二' }],
      isMasterPrd: true,
    })
    if (masterProj.summaryLine !== '1/2 已完成（[x] C1、[ ] C2）'
      || !masterProj.rows[0].checkboxChecked || masterProj.rows[1].checkboxChecked) {
      return `1:N 总控 PRD 投影异常：${JSON.stringify(masterProj)}`
    }
    return true
  }])

  // C3: collab-sync 围栏安全局部替换、renamedPaths=[] 守卫、外部 PR 归属守卫与 1:N 总控隔离
  cases.push(['[criteria-projection][CP-C3] collab-sync 局部替换、外部 PR 只读守卫与 1:N 总控隔离', async () => {
    const dir = tmpProject({
      'docs/prd/261130-issue200-master-prd.md': '---\nkind: prd\ntitle: 总控\nstatus: approved\nissue: 200\nmulti_spec: true\n---\n\n## 验收标准\n\n- [ ] C1: 切片一完成\n- [ ] C2: 切片二完成\n',
      'docs/specs/261130-issue201-s1-spec.md': '---\nkind: spec\ntitle: 切片一\nstatus: approved\nissue: 201\nrelated_prd: ../prd/261130-issue200-master-prd.md\n---\n\n## 五、冻结的验收标准\n\n- [ ] C1: 切片一完成\n',
    })
    const implDir = tmpProject({
      'docs/archive/specs/261130-issue201-s1-spec.md': '---\nkind: spec\ntitle: 切片一\nstatus: implemented\nissue: 201\nrelated_prd: ../../prd/261130-issue200-master-prd.md\n---\n\n## 五、冻结的验收标准\n\n- [x] C1: 切片一完成\n',
      'docs/archive/todo/261130-issue201-s1-todo.md': '---\nkind: todo\ntitle: 切片一\nstatus: done\nissue: 201\n---\n\n## 验收标准与执行清单\n\n- [x] C1: 切片一完成\n',
    })
    try {
      // 1) patchPrSummaryCriteriaBlock：保护围栏代码块、手写章节与 ## 自查 人工勾选
      const origPr = [
        '## 变更摘要', '',
        '- 标题摘要行', '',
        '```md',
        '- **验收进度**：围栏内示例绝不可改',
        '```', '',
        '- **验收进度**：独立审查待验 0/3（实施自检已完成，审查通过后自动勾选）', '',
        '- [ ] C1: 项一', '- [ ] C2: 项二', '- [ ] C3: 项三', '',
        '## 人类手写设计说明', '', '保留此段不动。', '',
        '## 自查', '', '- [x] 人工已核对生产回滚预案', '',
        '<!-- pf-state:{"taskId":"t1"} -->',
      ].join('\n')
      const chgProj = projectCriteriaLifecycleState({
        stage: 'changes_requested', criteria: THREE_CRITERIA,
        mustFixList: [{ id: 'MF-1', criterion: 'C2', summary: 'C2 需补边界' }], round: 1, headSha: '1111111',
      })
      const patched = patchPrSummaryCriteriaBlock(origPr, chgProj)
      if (!patched.changed || !patched.body.includes('- **验收进度**：围栏内示例绝不可改')
        || !patched.body.includes('独立审查退回（Round 1：2/3 通过，1 项待修：C2）')
        || !patched.body.includes('- [x] C1:') || !patched.body.includes('- [ ] C2:')
        || !patched.body.includes('保留此段不动。') || !patched.body.includes('- [x] 人工已核对生产回滚预案')) {
        return `patchPrSummaryCriteriaBlock 局部替换或围栏/手写保护异常：\n${patched.body}`
      }

      // 2) 显式 renamedPaths: [] 保 I_E1_4 不被自动重算覆盖
      const ledger = {
        taskId: 's1', role: 'maintainer', account: 'alice', prNumber: 88,
        prdFile: 'docs/prd/261130-issue200-master-prd.md',
        specFile: 'docs/specs/261130-issue201-s1-spec.md',
        archivedSpecFile: 'docs/archive/specs/261130-issue201-s1-spec.md',
        archivedTodoFile: 'docs/archive/todo/261130-issue201-s1-todo.md',
        archivedDocRenames: [{ from: 'docs/specs/261130-issue201-s1-spec.md', to: 'docs/archive/specs/261130-issue201-s1-spec.md' }],
        linkedIssues: [200, 201],
      }
      const bodies = new Map([
        [200, '## 验收标准\n\n- [ ] C1: 切片一完成\n- [ ] C2: 切片二完成'],
        [201, '## 验收标准\n\n- [ ] C1: 切片一完成\n\n## 关联的设计产物\n\n- `docs/specs/261130-issue201-s1-spec.md`'],
      ])
      let prUpdates = 0
      const mockBackend = {
        async getIssue({ number }) { return { ok: true, body: bodies.get(number) } },
        async updateIssueBody({ number, body }) { bodies.set(number, body); return { ok: true } },
        async getPr() { return { ok: true, author: 'external-bob', body: origPr } },
        async updatePrBody() { prUpdates += 1; return { ok: true } },
      }
      const resExplicitEmpty = await syncCollaborationSurfaces({
        stage: 'review_passed', backend: mockBackend, targetRepo: 'acme/demo',
        mainRoot: dir, implRoot: implDir, ledger, linkedIssues: [200, 201], prNumber: 88,
        round: 1, verdict: 'pass', headSha: '2222222', currentLogin: 'alice', renamedPaths: [],
      })
      // (a) 外部 PR 归属守卫（pr.author=external-bob !== alice）：updatePrBody 必须为 0
      if (prUpdates !== 0 || !resExplicitEmpty.prBodyRefresh?.skipped || resExplicitEmpty.prBodyRefresh.reason !== 'pr-author-mismatch') {
        return `外部 PR 归属守卫失效：prUpdates=${prUpdates}, res=${JSON.stringify(resExplicitEmpty.prBodyRefresh)}`
      }
      // (b) 显式 renamedPaths: [] 保留原路径不替换
      if (!bodies.get(201).includes('- `docs/specs/261130-issue201-s1-spec.md`')) {
        return `显式 renamedPaths=[] 被意外自动重算覆盖：\n${bodies.get(201)}`
      }
      // (c) 非终态 1:N 总控 Issue #200 绝不因未合并切片变 [x]（保护 I_CP_6）
      if (bodies.get(200).includes('- [x] C1') || !bodies.get(200).includes('0/2 已完成')) {
        return `1:N 总控 Issue #200 在非终态被未合并切片误勾：\n${bodies.get(200)}`
      }
      return true
    } finally {
      rmTree(dir)
      rmTree(implDir)
    }
  }])

  // C4 + C6: 全生命周期逐阶回读 E2E（submit -> review(changes) -> rework -> submit -> review(pass) -> merge）
  cases.push(['[criteria-projection][CP-C4][CP-C6] 全生命周期逐阶回读 E2E（模拟远端与 local-only）', async () => {
    const dir = tmpProject({
      'README.md': '# e5-e2e\n',
      '.github/pull_request_template.md': [
        '## 变更摘要', '', '<!-- fill -->', '',
        '## 关联 Issue 与文档', '', '<!-- fill -->', '',
        '## 改动理由', '', '<!-- fill -->', '',
        '## 影响面、风险与回滚方式', '', '<!-- fill -->', '',
        '## 验证证据', '', '<!-- fill -->', '',
        '## 合并授权', '', '<!-- fill -->', '',
        '## 自查', '', '- [ ] 全部门禁测试通过', '- [x] 人工已核对迁移边界',
      ].join('\n'),
      'docs/archive/specs/261130-issue301-demo-spec.md': [
        '---', 'kind: spec', 'title: E5 全周期测试', 'status: implemented', 'issue: 301', '---', '',
        '# E5 全周期测试', '', '## 五、冻结的验收标准', '',
        '- [x] C1: 单源状态投影零正则且评论上下一致',
        '- [x] C2: 全生命周期同步刷新 Issue 与 PR 上下两节',
        '- [x] C3: 受检 merge-gate 同干净 HEAD 安全抵扣',
      ].join('\n'),
      'docs/archive/todo/261130-issue301-demo-todo.md': [
        '---', 'kind: todo', 'title: E5 全周期测试', 'status: done', 'issue: 301', '---', '',
        '# E5 全周期测试', '', '## 验收标准与执行清单', '',
        '- [x] C1: 单源状态投影零正则且评论上下一致',
        '- [x] C2: 全生命周期同步刷新 Issue 与 PR 上下两节',
        '- [x] C3: 受检 merge-gate 同干净 HEAD 安全抵扣',
      ].join('\n'),
    })
    gitInit(dir, { branch: 'main' })
    gitSync(dir, ['remote', 'add', 'origin', 'https://github.com/acme/demo.git'])
    try {
      let issueBody = [
        '## 验收标准', '',
        '- [ ] C1: 单源状态投影零正则且评论上下一致',
        '- [ ] C2: 全生命周期同步刷新 Issue 与 PR 上下两节',
        '- [ ] C3: 受检 merge-gate 同干净 HEAD 安全抵扣', '',
        '## 关联的设计产物', '',
        '- `docs/specs/261130-issue301-demo-spec.md`',
        '- `docs/todo/261130-issue301-demo-todo.md`',
      ].join('\n')
      let issueClosed = false
      let prBody = ''
      const postedComments = []

      const mockClient = {
        tier: 'gh-cli',
        async getIssue() { return { ok: true, number: 301, state: issueClosed ? 'CLOSED' : 'OPEN', body: issueBody } },
        async updateIssueBody({ body }) { issueBody = body; return { ok: true } },
        async closeIssue() { issueClosed = true; return { ok: true } },
        async getPr() { return { ok: true, number: 77, author: 'alice', body: prBody } },
        async updatePrBody({ body }) { prBody = body; return { ok: true } },
        async postComment(p) { postedComments.push(p); return { ok: true, id: postedComments.length } },
        async addLabels() { return { ok: true } },
        async removeLabel() { return { ok: true } },
      }
      const probe = { env: { providerId: 'github', trackB: { tier: 'gh-cli', login: 'alice' } }, client: mockClient }
      const ledger = {
        taskId: 'e5-demo', slug: 'demo', caseType: 4, role: 'maintainer', providerId: 'github',
        account: 'alice', branch: 'feat/demo', baseBranch: 'main', baseSha: '0000000',
        prNumber: 77, linkedIssues: [301], implementerId: 'impl-e5', verifiedCmd: 'node scripts/dev/preflight.mjs',
        specFile: 'docs/archive/specs/261130-issue301-demo-spec.md',
        todoFile: 'docs/archive/todo/261130-issue301-demo-todo.md',
        archivedSpecFile: 'docs/archive/specs/261130-issue301-demo-spec.md',
        archivedTodoFile: 'docs/archive/todo/261130-issue301-demo-todo.md',
        archivedDocRenames: [
          { from: 'docs/specs/261130-issue301-demo-spec.md', to: 'docs/archive/specs/261130-issue301-demo-spec.md' },
          { from: 'docs/todo/261130-issue301-demo-todo.md', to: 'docs/archive/todo/261130-issue301-demo-todo.md' },
        ],
        lastVerifyExitCode: 0, verifiedHead: '1111111', finalized: true,
      }

      // 阶 1: submit（创建 PR + 刷新 Issue）
      prBody = hydratePrTemplateBody({
        repoRoot: dir, taskId: 'e5-demo', ledger,
        policy: { riskTier: 'medium', highRiskHits: [], oneWayBoundaryHits: [] },
        evidence: { gates: { gate: { cmd: 'node scripts/dev/merge-gate.mjs', exitCode: 0, durationMs: 10 } } },
        actorDisplay: 'impl-e5', implementerDisplay: 'impl-e5', currentHead: '1111111', changedFiles: ['README.md'],
        criteriaStage: 'submitted', round: 1,
      })
      prBody = prBody.replace('## 合并授权', '## 人类手写备注\n\n手写内容不可丢失。\n\n## 合并授权')
      await syncCollaborationSurfaces({
        stage: 'submitted', backend: mockClient, targetRepo: 'acme/demo',
        mainRoot: dir, implRoot: dir, ledger, linkedIssues: [301], round: 1, headSha: '1111111',
      })
      if (!prBody.includes('独立审查待验 0/3（实施自检已完成，审查通过后自动勾选）') || prBody.includes('3/3 已完成') || prBody.includes('- [x] C1:')) {
        return `阶 1 submit PR 顶部未审先全勾或标已完成：\n${prBody}`
      }
      if (!issueBody.includes('独立审查待验 0/3（实施自检已完成，审查通过后自动勾选）') || issueBody.includes('- [x] C1:') || !issueBody.includes('docs/archive/specs/261130-issue301-demo-spec.md')) {
        return `阶 1 submit Issue 正文状态或归档路径异常：\n${issueBody}`
      }
      assertWellFormedMarkdownBody(prBody, 'E5-S1 PR')
      assertWellFormedMarkdownBody(issueBody, 'E5-S1 Issue')

      // 阶 2: review(changes) Round 1（C2 失败且摘要提及 C1）
      const mfC2 = normalizeMustFixObj({ criterion: 'C2', file: 'kit/skills/lib/collab-sync.mjs', line: 12, summary: 'C1 关联状态引起 C2 刷新失败' }, 0)
      const rev1 = await syncReviewToGitHub({
        mainRoot: dir, workTreeRoot: dir, ledger, round: 1, verdict: 'changes', headSha: '1111111',
        reviewerId: 'rev-e5-1', implementerId: 'impl-e5', empiricalSummary: 'fixtures 实测退回', summary: 'C2 需修复',
        stopLoss: false, stopReasons: [], mustFixList: [mfC2], shouldFixList: [],
        opts: { _ghClient: mockClient, _ghProbe: probe },
      })
      const prCmt1 = postedComments.find((c) => c.number === 77)?.body ?? ''
      if (!rev1.synced || !rev1.prBodyRefresh?.updated || !rev1.issueBodyRefresh?.ok
        || !prCmt1.includes('fail: C2 / pass: C1, C3') || !prCmt1.includes('| C1 | PASS |') || !prCmt1.includes('| C2 | FAIL |')) {
        return `阶 2 review(changes) 评论或刷新返回异常：rev1=${JSON.stringify(rev1)}\n${prCmt1}`
      }
      if (!prBody.includes('独立审查退回（Round 1：2/3 通过，1 项待修：C2）')
        || !prBody.includes('- [x] C1:') || !prBody.includes('- [ ] C2:') || !prBody.includes('- [x] C3:')
        || !prBody.includes('Round 1 退回修改（CHANGES_REQUESTED）') || !prBody.includes('手写内容不可丢失。')
        || !prBody.includes('- [x] 人工已核对迁移边界')) {
        return `阶 2 review(changes) PR 上下两节未同步或丢失手写内容：\n${prBody}`
      }
      if (!issueBody.includes('独立审查退回（Round 1：2/3 通过，1 项待修：C2）')
        || !issueBody.includes('- **最新审查**：Round 1 退回修改（CHANGES_REQUESTED）')
        || !issueBody.includes('- [x] C1:') || !issueBody.includes('- [ ] C2:') || !issueBody.includes('- [x] C3:')) {
        return `阶 2 review(changes) Issue 正文漏刷（I_CP_2）：\n${issueBody}`
      }
      assertWellFormedMarkdownBody(prBody, 'E5-S2 PR')
      assertWellFormedMarkdownBody(issueBody, 'E5-S2 Issue')

      // 阶 3: rework -> submit Round 2（重置上下两节与 Issue 为 reworked 待复审态）
      const reworkPr = await refreshExistingPrBodyForSubmit({
        backend: mockClient, targetRepo: 'acme/demo', prNumber: 77, implRoot: dir, taskId: 'e5-demo',
        ledger, policy: { riskTier: 'medium' }, evidence: { gates: { gate: { cmd: 'node scripts/dev/merge-gate.mjs', exitCode: 0 } } },
        submitDisplay: 'impl-e5', currentLogin: 'alice', currentHead: '2222222', changedFiles: ['README.md'],
        isRework: true, round: 2, reworkSummary: '已修复 C2',
      })
      await syncCollaborationSurfaces({
        stage: 'reworked', backend: mockClient, targetRepo: 'acme/demo',
        mainRoot: dir, implRoot: dir, ledger, linkedIssues: [301], round: 2, headSha: '2222222',
      })
      if (!reworkPr.ok || !reworkPr.updated
        || !prBody.includes('独立审查待验 0/3（Round 2，实施自检已完成，审查通过后自动勾选）') || prBody.includes('- [x] C1:')
        || !prBody.includes('Round 2 返工待审') || !prBody.includes('手写内容不可丢失。')
        || !issueBody.includes('独立审查待验 0/3（Round 2，实施自检已完成，审查通过后自动勾选）') || issueBody.includes('- [x] C1:')) {
        return `阶 3 rework->submit 未重置 PR 上下两节与 Issue：\nPR:\n${prBody}\nISS:\n${issueBody}`
      }

      // 阶 4: review(pass) Round 2
      const rev2 = await syncReviewToGitHub({
        mainRoot: dir, workTreeRoot: dir, ledger, round: 2, verdict: 'pass', headSha: '2222222',
        reviewerId: 'rev-e5-2', implementerId: 'impl-e5', empiricalSummary: '全部通过', summary: 'Round 2 PASS',
        stopLoss: false, stopReasons: [], mustFixList: [], shouldFixList: [],
        opts: { _ghClient: mockClient, _ghProbe: probe },
      })
      if (!rev2.synced
        || !prBody.includes('独立审查通过 3/3 · 待合入') || !prBody.includes('- [x] C1:') || !prBody.includes('- [x] C2:') || !prBody.includes('- [x] C3:')
        || !prBody.includes('Round 2 审核通过（PASS）')
        || !issueBody.includes('独立审查通过 3/3 · 待合入') || !issueBody.includes('- **最新审查**：Round 2 审核通过（PASS）')
        || !issueBody.includes('- [x] C2:')) {
        return `阶 4 review(pass) PR 或 Issue 未同步通过态：\nPR:\n${prBody}\nISS:\n${issueBody}`
      }

      // 阶 5: flow merge（syncPostMergeTargets 刷新 PR 为 MERGED + 终态全勾，并刷新关单 Issue）
      const mergeComments = []
      const syncFailures = []
      const issueCloseDecisions = []
      await syncPostMergeTargets({
        backend: mockClient, repo: 'acme/demo', mainRoot: dir, implRoot: dir, ledger, taskId: 'e5-demo',
        baseBranch: 'main', currentHead: '2222222', mergeRes: { ok: true, merged: true, mergeCommit: '9999999abcdef' },
        effectiveReviewer: 'rev-e5-2', ghLogin: 'alice', ghTier: 'gh-cli',
        includePrComment: true, mergeComments, syncFailures, issueCloseDecisions, mergeNotes: '已合入主干',
      })
      if (!issueClosed || !prBody.includes('已合并（MERGED @ `9999999`）')
        || !prBody.includes('已验收合入 3/3（3/3 已完成：[x] C1、[x] C2、[x] C3）')
        || !prBody.includes('手写内容不可丢失。')
        || !issueBody.includes('已验收合入 3/3（3/3 已完成：[x] C1、[x] C2、[x] C3）')
        || !issueBody.includes('已合并（MERGED @ `9999999`）')) {
        return `阶 5 merge 未刷新 PR MERGED 终态或 Issue 终态（I_CP_4）：\nPR:\n${prBody}\nISS:\n${issueBody}`
      }
      assertWellFormedMarkdownBody(prBody, 'E5-S5 PR')
      assertWellFormedMarkdownBody(issueBody, 'E5-S5 Issue')

      // 阶 6: local-only 降级逐阶同步（submit -> review changes -> review pass -> merge）
      const locDir = tmpProject({
        'README.md': '# local-e5\n',
        'docs/archive/specs/261130-issue1-loc-spec.md': '---\nkind: spec\ntitle: 本地全周期\nstatus: implemented\nissue: 1\n---\n\n## 五、冻结的验收标准\n\n- [x] C1: 本地项一\n- [x] C2: 本地项二\n',
      })
      gitInit(locDir, { branch: 'main' })
      try {
        const locIss = await createLocalIssue({
          mainRoot: locDir, title: '本地全周期单',
          body: '## 验收标准\n\n- [ ] C1: 本地项一\n- [ ] C2: 本地项二\n',
        })
        const locLedger = {
          taskId: 'loc-e5', slug: 'loc', caseType: 3, role: 'local-only', providerId: 'none',
          branch: 'feat/loc', baseBranch: 'main', baseSha: gitHead(locDir),
          archivedSpecFile: 'docs/archive/specs/261130-issue1-loc-spec.md',
          linkedIssues: [locIss.number], implementerId: 'impl-loc',
        }
        const locRev1 = await syncReviewToGitHub({
          mainRoot: locDir, workTreeRoot: locDir, ledger: locLedger, round: 1, verdict: 'changes', headSha: gitHead(locDir),
          reviewerId: 'rev-loc-1', implementerId: 'impl-loc', empiricalSummary: 'local check',
          stopLoss: false, stopReasons: [], mustFixList: [{ id: 'MF-1', criterion: 'C2', summary: '修复 C2' }], shouldFixList: [],
        })
        const afterLocChg = getLocalIssue({ mainRoot: locDir, number: locIss.number })
        if (!locRev1.synced || !afterLocChg.body.includes('- [x] C1: 本地项一') || !afterLocChg.body.includes('- [ ] C2: 本地项二')
          || !afterLocChg.body.includes('Round 1 退回修改（CHANGES_REQUESTED）')) {
          return `local-only review(changes) 未同步刷新本地 Issue 正文：\n${afterLocChg.body}`
        }
        await syncReviewToGitHub({
          mainRoot: locDir, workTreeRoot: locDir, ledger: locLedger, round: 2, verdict: 'pass', headSha: gitHead(locDir),
          reviewerId: 'rev-loc-2', implementerId: 'impl-loc', empiricalSummary: 'local pass',
          stopLoss: false, stopReasons: [], mustFixList: [], shouldFixList: [],
        })
        const afterLocPass = getLocalIssue({ mainRoot: locDir, number: locIss.number })
        if (!afterLocPass.body.includes('- [x] C1: 本地项一') || !afterLocPass.body.includes('- [x] C2: 本地项二')
          || !afterLocPass.body.includes('独立审查通过 2/2 · 待合入')) {
          return `local-only review(pass) 未同步刷新本地 Issue 正文：\n${afterLocPass.body}`
        }
        assertWellFormedMarkdownBody(afterLocPass.body, 'E5 local-only Issue')
      } finally {
        rmTree(locDir)
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // C5: 受检 merge-gate 干净 HEAD 同源抵扣正反双向 + 防绕过断言（含 -h/--dir 白名单与无 mergeGate 复用）
  cases.push(['[criteria-projection][CP-C5] merge-gate 受检脚本验真、同 HEAD 抵扣与防绕过反面用例', async () => {
    const logDir = tmpProject({})
    const counterPath = join(logDir, 'verify-counter.log')
    const counterJsPath = counterPath.replace(/\\/g, '/')
    const dir = tmpProject({
      '.gitignore': '.worktrees/\n',
      'AGENTS.md': [
        '# demo', '', '## Dev Profile', '', '```yaml',
        'quick-test: node scripts/run-check.mjs quick',
        'full-test: node scripts/run-check.mjs full',
        'smoke-verify: node scripts/run-check.mjs smoke',
        'merge-gate: node scripts/local-merge-gate.mjs',
        'arch-rules: none',
        'high-risk: none',
        'do-not-edit: none',
        '```',
      ].join('\n'),
      '.github/workflows/check.yml': [
        'name: check',
        'on:', '  pull_request:',
        'permissions:', '  contents: read',
        'env:', '  CI: true',
        'jobs:', '  check:', '    runs-on: ubuntu-latest', '    steps:',
        '      - run: node scripts/run-check.mjs smoke',
        '      - run: node scripts/run-check.mjs full',
      ].join('\n'),
      'kit/skills/lib/gate-truth.mjs': "export function deriveMergeGate() { return { blocking: false, steps: [{ cmd: 'node scripts/run-check.mjs smoke' }, { cmd: 'node scripts/run-check.mjs full' }] } }\n",
      'scripts/run-check.mjs': [
        "import { appendFileSync } from 'node:fs'",
        `appendFileSync(${JSON.stringify(counterJsPath)}, \`\${process.argv[2] ?? 'run'}\\n\`, 'utf8')`,
        "console.log('CHECK_OK', process.argv[2] ?? 'run')",
      ].join('\n'),
      'scripts/local-merge-gate.mjs': [
        "import { appendFileSync } from 'node:fs'",
        "import { deriveMergeGate } from '../kit/skills/lib/gate-truth.mjs'",
        'const g = deriveMergeGate(process.cwd())',
        'if (g.blocking) process.exit(1)',
        `appendFileSync(${JSON.stringify(counterJsPath)}, 'gate\\n', 'utf8')`,
        "console.log('GATE_OK', g.steps.length)",
      ].join('\n'),
      'scripts/fake-comment-only.mjs': [
        "// import { deriveMergeGate } from '../kit/skills/lib/gate-truth.mjs'",
        '// deriveMergeGate(process.cwd())',
        "console.log('deriveMergeGate(fake)')",
      ].join('\n'),
      'scripts/fake-lint.mjs': "console.log('LINT_ONLY')\n",
      'src/app.mjs': 'export const n = 1\n',
    })
    gitInit(dir, { branch: 'main' })
    const baseHead = gitHead(dir)
    writeFileSync(join(dir, 'src/app.mjs'), 'export const n = 2\n', 'utf8')
    gitCommitAll(dir, 'feat: bump n')
    const head1 = gitHead(dir)
    const readRuns = () => (existsSync(counterPath) ? readFileSync(counterPath, 'utf8').trim().split('\n').filter(Boolean) : [])

    try {
      // 1) verifyMergeGateRunsDerivedPipeline 白名单与反绕过
      const vOk = verifyMergeGateRunsDerivedPipeline(dir, 'node scripts/local-merge-gate.mjs')
      const vJsonOk = verifyMergeGateRunsDerivedPipeline(dir, 'node scripts/local-merge-gate.mjs --json --jobs 2')
      if (!vOk.ok || !vOk.scriptSha256 || !vJsonOk.ok) {
        return `合法受检 merge-gate 脚本验真失败：${JSON.stringify({ vOk, vJsonOk })}`
      }
      for (const badCmd of [
        'node scripts/local-merge-gate.mjs --only preflight',
        'node scripts/local-merge-gate.mjs --dry-run',
        'node scripts/local-merge-gate.mjs --skip fixtures',
        'node scripts/local-merge-gate.mjs -h',
        'node scripts/local-merge-gate.mjs --help',
        'node scripts/local-merge-gate.mjs --dir /tmp',
        'node scripts/local-merge-gate.mjs --dir=other',
        'node scripts/local-merge-gate.mjs other-dir',
        'node scripts/local-merge-gate.mjs && echo hi',
        'node scripts/fake-comment-only.mjs',
        'node scripts/fake-lint.mjs',
        'npm run lint',
      ]) {
        const vr = verifyMergeGateRunsDerivedPipeline(dir, badCmd)
        if (vr.ok) return `恶意或非白名单命令未被拦截：${badCmd} -> ${JSON.stringify(vr)}`
      }
      if (gateCoversCommand({ implRoot: dir, mergeGateCmd: 'npm run lint', targetCmd: 'node scripts/run-check.mjs full' })) {
        return 'merge-gate: npm run lint 存在借 CI 流水线白嫖抵扣漏洞'
      }
      if (!cmdContainsSubcommand('node a.mjs && node b.mjs', 'node b.mjs')) {
        return 'cmdContainsSubcommand 链式识别失败'
      }

      // 2) handleVerify E2E：mode=gate 实跑 1 次不重跑 smoke-verify，同 HEAD 后续 full/smoke/gate 全抵扣
      const roots = await resolveRepoRoots(dir)
      await updateTaskLedger(dir, 'cp-c5', () => createDefaultLedger({
        taskId: 'cp-c5', slug: 'cp-c5', caseType: 1, tier: 1, role: 'local-only', branch: 'main',
        baseBranch: 'main', baseSha: baseHead, worktreePath: '.', implementerId: 'impl-c5',
        claimedBy: 'impl-c5', claimedAt: new Date().toISOString(),
        explored: createExploredEvidence({ mode: 'targeted', scope: 'cp-c5' }),
      }), { createIfMissing: true })

      const g1 = await handleVerify({ task: 'cp-c5', mode: 'gate', 'e2e-evidence': 'GATE_OK exit=0 smoke+full covered', json: true }, roots)
      const runsAfterGate = readRuns()
      const ev1 = JSON.parse(readFileSync(verificationEvidencePath(roots.gitDir, 'cp-c5'), 'utf8'))
      if (g1.exitCode !== 0 || runsAfterGate.length !== 1 || runsAfterGate[0] !== 'gate'
        || !ev1.gates?.gate?.gateConfigHash || !ev1.gates?.smoke?.deductedFromGate || !ev1.gates?.full?.deductedFromGate) {
        return `首次 gate 未免重跑 smoke 或未落账 gateConfigHash/deductedFromGate：exit=${g1.exitCode}, runs=${JSON.stringify(runsAfterGate)}, ev=${JSON.stringify(ev1.gates)}`
      }

      // 同干净 HEAD 连续 full / smoke / gate 均自动抵扣，不再增加执行次数
      const f1 = await handleVerify({ task: 'cp-c5', mode: 'full', json: true }, roots)
      const s1 = await handleVerify({ task: 'cp-c5', mode: 'smoke', 'e2e-evidence': 'GATE_OK exit=0 smoke deducted', json: true }, roots)
      const g2 = await handleVerify({ task: 'cp-c5', mode: 'gate', json: true }, roots)
      if (f1.exitCode !== 0 || s1.exitCode !== 0 || g2.exitCode !== 0 || readRuns().length !== 1) {
        return `同干净 HEAD 后续 full/smoke/gate 未抵扣：exits=${[f1.exitCode, s1.exitCode, g2.exitCode]}, runs=${JSON.stringify(readRuns())}`
      }

      // 3) 反面用例：脏工作区、HEAD 变化、脚本/evidenceEnv 哈希漂移、内环 inner:true、显式 --cmd 一律失效
      const profileObj = {
        mergeGate: 'node scripts/local-merge-gate.mjs',
        fullTest: 'node scripts/run-check.mjs full',
        smokeVerify: 'node scripts/run-check.mjs smoke',
      }
      const dDirty = resolveMergeGateDeduction({ implRoot: dir, profile: profileObj, mode: 'full', prevEvidence: ev1, currentHead: head1, dirty: true })
      const dHead = resolveMergeGateDeduction({ implRoot: dir, profile: profileObj, mode: 'full', prevEvidence: ev1, currentHead: 'deadbeef'.repeat(5), dirty: false })
      const dInner = resolveMergeGateDeduction({ implRoot: dir, profile: profileObj, mode: 'full', prevEvidence: ev1, currentHead: head1, dirty: false, isInner: true })
      const dCmd = resolveMergeGateDeduction({ implRoot: dir, profile: profileObj, mode: 'full', prevEvidence: ev1, currentHead: head1, dirty: false, hasExplicitCmd: true })
      if (dDirty.deduct || dHead.deduct || dInner.deduct || dCmd.deduct) {
        return `反面用例未失效抵扣（I_CP_5）：${JSON.stringify({ dDirty: dDirty.deduct, dHead: dHead.deduct, dInner: dInner.deduct, dCmd: dCmd.deduct })}`
      }

      // 校验脚本内容变化导致 gateConfigHash 漂移即刻失效
      const hashBefore = computeMergeGateConfigHash({ implRoot: dir, profile: profileObj, verifiedGateScript: vOk, derivedGate: { steps: [{ cmd: 'node scripts/run-check.mjs full' }], evidenceEnv: { CI: 'true' } } })
      const hashEnvChanged = computeMergeGateConfigHash({ implRoot: dir, profile: profileObj, verifiedGateScript: vOk, derivedGate: { steps: [{ cmd: 'node scripts/run-check.mjs full' }], evidenceEnv: { CI: 'false' } } })
      if (hashBefore === hashEnvChanged) return 'evidenceEnv 变化未触发 gateConfigHash 漂移'

      // 无 mergeGate 场景下 mode=smoke && hasVisualCheckFlag 保留同 HEAD 复用（crit-slice-e5-r2）
      const dNoMgSmoke = resolveMergeGateDeduction({
        implRoot: dir,
        profile: { smokeVerify: 'node scripts/run-check.mjs smoke' },
        mode: 'smoke',
        prevEvidence: { headSha: head1, dirty: false, inner: false, smokeVerifiedOnHead: true, gates: { smoke: { exitCode: 0, succeeded: true, cmd: 'node scripts/run-check.mjs smoke' } } },
        currentHead: head1,
        dirty: false,
        hasVisualCheckFlag: true,
      })
      if (!dNoMgSmoke.deduct || dNoMgSmoke.reusedFrom !== 'smoke') {
        return `无 mergeGate 场景下 mode=smoke && hasVisualCheckFlag 复用丢失：${JSON.stringify(dNoMgSmoke)}`
      }

      // 零弱化底线：抵扣态下浅薄 --e2e-evidence 仍被硬拦截
      const shallow = await handleVerify({ task: 'cp-c5', mode: 'smoke', 'e2e-evidence': 'ok', json: true }, roots)
      if (shallow.exitCode === 0) return '抵扣态下浅薄 e2e-evidence 被意外放行'
      return true
    } finally {
      rmTree(dir)
      rmTree(logDir)
    }
  }])
}
