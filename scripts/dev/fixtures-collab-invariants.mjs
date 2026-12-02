/**
 * fixtures-collab-invariants.mjs —— 切片 E3（Issue #275，C1–C6）对外协作产物单出口四不变量、
 * 路径隐私脱敏、渲染畸形根治、提审态静默分治刷新、新建单去噪与全生命周期逐阶回读集成断言。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

import { truncateAtSemanticBoundary } from '../../kit/skills/lib/collab-render.mjs'
import {
  formatArtifactEvidenceLines,
  formatPublicArtifactPath,
  precheckVisualAndArtifacts,
  sanitizePublicPathText,
} from '../../kit/skills/lib/empirical-artifacts.mjs'
import { buildEscalationIssuePayload } from '../../kit/skills/lib/escalation.mjs'
import { resolveRepoRoots, writeJsonAtomic } from '../../kit/skills/lib/git.mjs'
import { createGitHubClient } from '../../kit/skills/lib/github-client.mjs'
import { extractPlanDocContext } from '../../kit/skills/lib/doc-snapshot.mjs'
import { hydrateIssueBody, normalizeBulletLines } from '../../kit/skills/lib/issue-template-hydrate.mjs'
import { createDefaultLedger, createExploredEvidence, ensureReviewToken, issueReviewToken, readTaskLedger, updateTaskLedger } from '../../kit/skills/lib/ledger.mjs'
import {
  addLocalIssueComment,
  closeLocalPr,
  createLocalIssue,
  getLocalIssue,
  listLocalIssues,
  updateLocalIssue,
} from '../../kit/skills/lib/local-issues.mjs'
import { assertWellFormedMarkdownBody, findHostAbsolutePathLeaks } from '../../kit/skills/lib/markdown-scan.mjs'
import { collectMasterIssueCriteriaState } from '../../kit/skills/lib/master-criteria-sync.mjs'
import { createProviderClient } from '../../kit/skills/lib/platform.mjs'
import { hydratePrTemplateBody } from '../../kit/skills/lib/pr-template-hydrate.mjs'
import { verificationEvidencePath } from '../../kit/skills/lib/workflow-policy.mjs'
import { syncIssuePlanSummaryOnSubmit, syncTaskDocsSafe } from '../../kit/skills/dev-flow/scripts/flow-context.mjs'
import { handleFinalize } from '../../kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs'
import { handleSubmit } from '../../kit/skills/dev-flow/scripts/flow-lifecycle.mjs'
import { handleRecord } from '../../kit/skills/dev-review/scripts/review-ledger.mjs'
import { gitInit, gitSync, rmTree, runAbsAsync, tmpProject } from './fixtures-helpers.mjs'

const PNG_1X1_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

function gitHead(cwd) {
  return gitSync(cwd, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
}

function gitCommitAll(cwd, msg) {
  gitSync(cwd, ['add', '-A'])
  const r = gitSync(cwd, ['-c', 'user.name=Dev', '-c', 'user.email=dev@local.dev', 'commit', '-qm', msg], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git commit 失败 (${cwd}): ${r.stderr || r.stdout}`)
}

/** 统一校验本地工单正文与全部评论均满足单出口四不变量。 */
export function assertLocalIssuesWellFormed(mainRoot, label = 'local-issues') {
  const listed = listLocalIssues({ mainRoot, state: 'all' })
  if (!listed?.ok) throw new Error(`${label}: listLocalIssues 失败`)
  for (const iss of listed.issues ?? []) {
    assertWellFormedMarkdownBody(iss.body, `${label} Issue #${iss.number} 正文`)
    for (const c of iss.comments ?? []) {
      assertWellFormedMarkdownBody(c.body, `${label} Issue #${iss.number} 评论 #${c.id}`)
    }
  }
}

function expectMalformedBlocked(fn, desc) {
  try {
    fn()
  } catch (err) {
    if (err?.code === 'BLOCKED_MALFORMED_MARKDOWN_BODY' && err?.exitCode === 3) return null
    return `${desc} 抛出了非预期错误：code=${err?.code}, exit=${err?.exitCode}, msg=${err?.message}`
  }
  return `${desc} 应被 BLOCKED_MALFORMED_MARKDOWN_BODY 拦截却放行`
}

async function expectAsyncMalformedBlocked(fn, desc) {
  try {
    await fn()
  } catch (err) {
    if (err?.code === 'BLOCKED_MALFORMED_MARKDOWN_BODY' && err?.exitCode === 3) return null
    return `${desc} 抛出了非预期错误：code=${err?.code}, exit=${err?.exitCode}, msg=${err?.message}`
  }
  return `${desc} 应被 BLOCKED_MALFORMED_MARKDOWN_BODY 拦截却放行`
}

export function registerCollabInvariantsCases(cases) {
  cases.push(['[collab-invariants][E3-C1] formatPublicArtifactPath 脱敏仓外路径、保留 evidence.json 本地路径与 review-ledger 同步收敛', async () => {
    const hostHome = homedir().replace(/\\/g, '/')
    const samples = [
      [{ relPath: 'C:/Users/alice/shots/after.png', external: true }, 'after.png'],
      [{ relPath: 'C:\\WINDOWS\\TEMP\\pf-e2e\\shot-1.png', external: true }, 'shot-1.png'],
      ['/Users/secretdev/work/ui.png', 'ui.png'],
      ['/home/dev/tmp/view.png', 'view.png'],
      ['/tmp/e2e-1/shot.png', 'shot.png'],
      ['file:///C:/Users/alice/win-uri.png', 'win-uri.png'],
      ['file:///tmp/e2e-1/posix-uri.png', 'posix-uri.png'],
      [`${hostHome}/Desktop/private.png`, 'private.png'],
      [{ relPath: 'docs/shots/after.png', external: false }, 'docs/shots/after.png'],
      ['shots/before.png', 'shots/before.png'],
      ['', 'artifact'],
    ]
    for (const [input, want] of samples) {
      const got = formatPublicArtifactPath(input)
      if (got !== want) return `formatPublicArtifactPath(${JSON.stringify(input)}) 期望 ${want} 实际 ${got}`
    }
    const sanUri = sanitizePublicPathText('见 file:///C:/Users/alice/win-uri.png 与 file:///tmp/e2e/posix-uri.png')
    if (sanUri !== '见 win-uri.png 与 posix-uri.png') return `sanitizePublicPathText 残留 file:/// URI：${sanUri}`
    const escPayload = buildEscalationIssuePayload({
      title: 'structured', body: '## Evidence\n\n细节',
      criteria: ['修复 file:///tmp/e2e-1/broken.mjs:4:2 报错'],
    })
    if (findHostAbsolutePathLeaks(escPayload.body).length > 0) return `escalation enrichStructuredEscalationBody criteria 仍泄漏路径：\n${escPayload.body}`

    const dir = tmpProject({ 'README.md': '# c1\n', 'src/app.mjs': 'export const x = 1\n' })
    gitInit(dir, { branch: 'main' })
    const extDir = join(tmpdir(), `pf-e3-c1-${process.pid}-${Date.now()}`)
    mkdirSync(extDir, { recursive: true })
    const extPng = join(extDir, 'ext-shot-c1.png')
    writeFileSync(extPng, Buffer.from(PNG_1X1_BASE64, 'base64'))
    try {
      const roots = await resolveRepoRoots(dir)
      const head = gitHead(dir)
      const evPath = verificationEvidencePath(roots.gitDir, 't-c1')
      const recRes = precheckVisualAndArtifacts({
        repoRoot: dir, evidencePath: evPath, headSha: head,
        artifacts: [extPng], observationSummary: `已验 ${extPng} 渲染清晰`,
      })
      if (!recRes.ok || recRes.records.length !== 1) return `登记仓外附件失败：${JSON.stringify(recRes)}`
      const persisted = JSON.parse(readFileSync(evPath, 'utf8'))
      if (!String(persisted.artifacts?.[0]?.relPath ?? '').includes('ext-shot-c1.png') || persisted.artifacts?.[0]?.external !== true) {
        return `evidence.json 未保留仓外完整路径契约：${JSON.stringify(persisted.artifacts)}`
      }
      const tableMd = formatArtifactEvidenceLines({ records: persisted.artifacts, visual: recRes.visual }).join('\n')
      if (!tableMd.includes('`ext-shot-c1.png`')) return `PR 实证表未收敛为安全 basename：\n${tableMd}`
      const leaks = findHostAbsolutePathLeaks(tableMd)
      if (leaks.length > 0) return `PR 实证表仍泄漏宿主机路径（${leaks.join(', ')}）：\n${tableMd}`

      // review-ledger handleRecord 传入仓外 PNG，验证 reviewEmpirical 仅含 basename 零路径泄漏
      const tok = issueReviewToken(1, { headSha: head, reviewerId: 'rev-c1' })
      await updateTaskLedger(dir, 't-c1', () => createDefaultLedger({
        taskId: 't-c1', slug: 'c1', caseType: 2, role: 'local-only', branch: 'main', baseBranch: 'main',
        baseSha: head, worktreePath: '.', implementerId: 'impl-c1', verifiedHead: head,
        reviewTokens: [tok],
      }), { createIfMissing: true })
      const code = await handleRecord({
        task: 't-c1', round: '1', verdict: 'pass', 'reviewer-id': 'rev-c1',
        'review-token': tok.token, evidence: 'preflight ok', artifact: extPng, json: true,
      }, roots)
      if (code !== 0) return `review-ledger handleRecord 失败：exit=${code}`
      const ledger = readTaskLedger(dir, 't-c1')
      const emp = ledger.rounds?.[0]?.reviewEmpirical ?? ''
      if (!emp.includes('ext-shot-c1.png(') || findHostAbsolutePathLeaks(emp).length > 0) {
        return `review-ledger artifactText 泄漏宿主机路径：${emp}`
      }
      return true
    } finally {
      rmTree(dir)
      rmTree(extDir)
    }
  }])

  cases.push(['[collab-invariants][E3-C2] 单出口四不变量硬拦（含三写出口）与零误报边界', async () => {
    const hostHome = homedir().replace(/\\/g, '/')
    const badBodies = [
      ['真实 homedir（围栏外）', `路径：${hostHome}/secret/a.png`],
      ['真实 homedir（围栏内零豁免）', `\`\`\`sh\necho ${hostHome}/secret/a.png\n\`\`\``],
      ['真实 homedir（HTML注释内零豁免）', `<!-- pf-state:{"p":"${hostHome}/secret/a.png"} -->\n正文`],
      ['Windows 真实路径', '截图位于 `C:/Users/alice/a.png`'],
      ['Windows TEMP 真实路径', '见 C:\\WINDOWS\\TEMP\\shot.png'],
      ['POSIX home 真实路径', '文件 /home/dev/app.png'],
      ['POSIX Users 真实路径', '目录 /Users/secretdev/proj'],
      ['POSIX tmp 真实路径', '附件 `/tmp/e2e-1/shot.png`'],
      ['POSIX file:///tmp URI', '见 file:///tmp/e2e-1/shot.png'],
      ['POSIX file:///Users URI', '见 file:///Users/alice/shot.png'],
      ['Windows file:/// URI', '见 file:///C:/Users/alice/shot.png'],
      ['含真实用户名尾段省略号 Windows', '见 C:/Users/alice/...'],
      ['含真实用户名尾段省略号 POSIX', '见 /Users/alice/...'],
      ['含真实子目录尾段省略号 tmp', '见 /tmp/e2e-1/...'],
      ['围栏外双列表前缀', '## 不在本次范围\n\n- - 不改旧接口'],
      ['围栏外未闭合单反引号', '修改 `kit/skills/lib/a.mjs 后验证'],
      ['围栏外未闭合双反引号', '示例 ``a`b 未闭合'],
      ['围栏外字面量 \\n', '第一行\\n第二行'],
      ['未闭合 <details>', '<details>\n<summary>折叠</summary>\n\n内容'],
      ['多余 </details>', '正文\n</details>'],
      ['未闭合代码围栏', '```js\nconst a = 1'],
    ]
    for (const [desc, body] of badBodies) {
      const err = expectMalformedBlocked(() => assertWellFormedMarkdownBody(body, desc), desc)
      if (err) return err
    }

    // 零误报正例：占位路径、pf-state JSON、行内代码注释、双反引号、转义反引号、HR、URL、围栏示例与真实 E3 Todo 原文
    const e3TodoPath = join(process.cwd(), 'docs/todo/261129-issue275-collab-output-invariants-and-submit-sync-todo.md')
    const e3ArchivedTodo = join(process.cwd(), 'docs/archive/todo/261129-issue275-collab-output-invariants-and-submit-sync-todo.md')
    const realE3Todo = existsSync(e3TodoPath)
      ? readFileSync(e3TodoPath, 'utf8')
      : (existsSync(e3ArchivedTodo) ? readFileSync(e3ArchivedTodo, 'utf8') : '')
    const goodBodies = [
      '占位写法：`C:/Users/...`、`C:/WINDOWS/TEMP/...`、`/Users/...`、`/home/...`、`/tmp/...`、`C:/Users/<user>/a.png`',
      '正文内容。\n\n<!-- pf-state:{"note":"line1\\nline2","raw":"`tick","b":"- - x"} -->',
      '行内注释字面量：`<!-- pf-state:... -->` 与双反引号 ``a`\\n`b`` 以及转义 \\` 与 `\\n`',
      '## 分节\n\n- - -\n\n段落与 URL https://example.com/home/a/b 及 https://cdn.example.com/tmp/x.png',
      '```sh\ncp /tmp/example-demo/out.png ./out.png\n```\n\n<details>\n<summary>详情</summary>\n\n- 正常项\n\n</details>',
      'Windows 示例 `C:\\new` 与单反斜杠 `\\` 及双反引号 `` \\` `` 合法',
    ]
    if (realE3Todo) goodBodies.push(realE3Todo)
    for (const body of goodBodies) {
      try {
        assertWellFormedMarkdownBody(body, '合法正例')
      } catch (err) {
        return `合法正例被误拦：${err.message}\n---\n${body.slice(0, 200)}`
      }
    }

    // 全三大写出口拦截实证：platform-providers / github-client / local-issues
    const badPayload = '## 变更\n\n- - 畸形双前缀\n见 /tmp/e2e-1/shot.png'
    const provClient = createProviderClient({ providerId: 'gitea', token: 'tok', host: 'gitea.example.com' })
    const pErr = await expectAsyncMalformedBlocked(
      () => provClient.createIssue({ repo: 'acme/demo', title: 't', body: badPayload }),
      'platform-providers createIssue',
    )
    if (pErr) return pErr

    const ghClient = createGitHubClient({ tier: 'rest-token', token: 'tok' })
    const gErr = await expectAsyncMalformedBlocked(
      () => ghClient.createIssue({ repo: 'acme/demo', title: 't', body: badPayload }),
      'github-client createIssue',
    )
    if (gErr) return gErr

    const dir = tmpProject({ 'README.md': '# c2\n' })
    gitInit(dir, { branch: 'main' })
    try {
      const l1 = await expectAsyncMalformedBlocked(
        () => createLocalIssue({ mainRoot: dir, title: 'bad', body: badPayload }),
        'local-issues createLocalIssue',
      )
      if (l1) return l1
      const okIss = await createLocalIssue({ mainRoot: dir, title: 'good', body: '## 背景\n\n正常正文。' })
      if (!okIss.ok) return 'createLocalIssue 正常正文失败'
      const l2 = await expectAsyncMalformedBlocked(
        () => updateLocalIssue({ mainRoot: dir, number: okIss.number, patch: { body: '未闭合 `code' } }),
        'local-issues updateLocalIssue',
      )
      if (l2) return l2
      const l3 = await expectAsyncMalformedBlocked(
        () => addLocalIssueComment({ mainRoot: dir, number: okIss.number, body: '见 C:/Users/alice/a.png' }),
        'local-issues addLocalIssueComment',
      )
      if (l3) return l3
      const l4 = await expectAsyncMalformedBlocked(
        () => closeLocalPr({ mainRoot: dir, number: 1, comment: '<details><summary>s</summary>unclosed' }),
        'local-issues closeLocalPr',
      )
      if (l4) return l4
      const okCmt = await addLocalIssueComment({
        mainRoot: dir, number: okIss.number, body: '正常评论',
        statePayload: { taskId: 't-c2', action: 'note', reason: 'line1\nline2' },
      })
      if (!okCmt.ok) return 'addLocalIssueComment 带含换行 pf-state 评论被误拦'

      // MF-1 增量校验：历史旧单含未改动的旧 `- - ` 与旧反引号（含仅翻 `[ ]` -> `[x]` 的历史验收行）时不阻断托管刷新；但新增畸形或 homedir 仍硬拦
      const legacyBase = '## 背景\n\n历史遗留 `unclosed\n\n## 不在本次范围\n\n- - 历史双横杠\n\n## 验收标准\n\n- [ ] C1: 项一\n- [ ] C2: 历史反引号 `` 注释、`` ``a`\\n`b`` `` 校验'
      const legacyNext = `${legacyBase.replace(/- \[ \]/g, '- [x]')}\n\n<!-- pf:plan-summary:start -->\n### 规划摘要（自动同步）\n- **验收进度**：2/2 已完成\n<!-- pf:plan-summary:end -->`
      assertWellFormedMarkdownBody(legacyNext, 'MF-1 历史增量刷新', { baselineBody: legacyBase })
      const m1Err1 = expectMalformedBlocked(
        () => assertWellFormedMarkdownBody(`${legacyBase}\n- - 新增畸形`, 'MF-1 新增双横杠', { baselineBody: legacyBase }),
        'MF-1 baseline 新增双横杠',
      )
      if (m1Err1) return m1Err1
      const m1Err2 = expectMalformedBlocked(
        () => assertWellFormedMarkdownBody(`${legacyBase}\n<!-- pf:plan-summary:start -->\n见 /tmp/e2e/leak.png\n<!-- pf:plan-summary:end -->`, 'MF-1 托管块泄漏', { baselineBody: legacyBase }),
        'MF-1 baseline 托管块路径泄漏',
      )
      if (m1Err2) return m1Err2
      const m1Err3 = expectMalformedBlocked(
        () => assertWellFormedMarkdownBody(`${legacyBase}\n${hostHome}/secret.png`, 'MF-1 homedir 零豁免', { baselineBody: `${legacyBase}\n${hostHome}/secret.png` }),
        'MF-1 baseline homedir 零豁免',
      )
      if (m1Err3) return m1Err3
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[collab-invariants][E3-C3] 根治双横杠、PR 跳过空父标题 bullet 与截断全路径反引号配平', async () => {
    const dir = tmpProject({
      'docs/specs/261129-issue33-render-spec.md': [
        '---', 'kind: spec', 'title: 渲染修复', 'status: approved', 'issue: 33', '---', '',
        '# 渲染修复', '',
        '## 一、背景与边界声明', '',
        '- **影响路径**：`src/app.mjs`、`test/smoke.mjs`（严重度 medium，无安全或数据破坏）',
        '- **要改什么**：',
        '  - 修复 PR 摘要空父标题与截断断反引号。',
        '- **实际验证命令与结果**：',
        '  - 运行 preflight 全部通过。',
        '- **本期不做**：- 不改现有远端 API 签名',
        '- **不在本次范围**：- - 不引入第三方依赖', '',
        '## 五、冻结的验收标准', '',
        '- [ ] C1: 验证渲染零畸形',
      ].join('\n'),
    })
    try {
      const ctx = extractPlanDocContext(dir, ['docs/specs/261129-issue33-render-spec.md'])
      if (ctx.outOfScope.includes('- - ')) return `extractPlanDocContext 仍产出双横杠：\n${ctx.outOfScope}`
      if (!ctx.outOfScope.includes('- 不改现有远端 API 签名') || !ctx.outOfScope.includes('- 不引入第三方依赖')) {
        return `extractPlanDocContext 丢失非目标项：\n${ctx.outOfScope}`
      }

      const cleanedBullets = normalizeBulletLines('- - 冗余一\n- - -\n- [ ] 复选框\n```md\n- - 围栏内保留\n```')
      if (!cleanedBullets.includes('- 冗余一') || cleanedBullets.includes('- - 冗余一')
        || !cleanedBullets.includes('- - -') || !cleanedBullets.includes('- - 围栏内保留')) {
        return `normalizeBulletLines 处理异常：\n${cleanedBullets}`
      }
      const issBody = hydrateIssueBody(dir, 'feature', {
        summary: '修复渲染问题',
        outOfScope: '- - 不改 A\n- - -\n- 不改 B',
        criteria: ['- [ ] C1: 测试'],
      })
      if (/^- - [^-]/m.test(issBody) || !issBody.includes('- - -')) return `hydrateIssueBody 未清洗双横杠或误删分隔线：\n${issBody}`
      assertWellFormedMarkdownBody(issBody, 'C3 hydrated issue')

      const prBody = hydratePrTemplateBody({
        repoRoot: dir, taskId: 't-c3',
        ledger: { taskId: 't-c3', specFile: 'docs/specs/261129-issue33-render-spec.md', branch: 'feat/c3', baseBranch: 'main', linkedIssues: [33] },
        policy: { riskTier: 'medium', visualCheckRequired: false, faultInjectionRequired: false },
        changedFiles: ['kit/skills/lib/collab-render.mjs'],
      })
      if (/^-\s+\*\*要改什么\*\*\s*[:：]\s*$/m.test(prBody) || /^-\s+\*\*实际验证命令与结果\*\*\s*[:：]\s*$/m.test(prBody)) {
        return `PR 正文仍提取了空父标题 bullet：\n${prBody}`
      }
      assertWellFormedMarkdownBody(prBody, 'C3 hydrated PR')

      const truncSamples = [
        ['`very_long_leading_identifier_that_exceeds_limit_greatly` 后续说明', 24],
        ['前缀说明 ``multi`backtick`span_very_long_segment`` 后半句说明', 28],
        ['第一句包含未配对前的 `code_one`。第二句还有 ``code`two`` 以及很长说明内容。', 36],
        ['包含超长链接 [项目规范文档地址](https://example.com/a/b/c/d/e/f) 与 `inline_code_tail`', 30],
      ]
      for (const [txt, maxLen] of truncSamples) {
        const cut = truncateAtSemanticBoundary(txt, maxLen)
        try {
          assertWellFormedMarkdownBody(cut, `truncate(${maxLen})`)
        } catch (err) {
          return `truncateAtSemanticBoundary(${maxLen}) 产出畸形反引号：${cut} -> ${err.message}`
        }
      }
      // MF-2 + SF-1 回归：行内代码 "[E3-" 与正文 foo[0] 绝不被 lastIndexOf('[') 误切；句中 ） 后接正文不主语后断句
      const todoL89 = '**实际验证命令与结果**：`fixtures.mjs --only "[E3-"` 6/6、`fixtures.mjs --only "trace-sync-C1b"` 1/1、`fixtures.mjs --domain collab-lifecycle` 8/8、`verify-injections.mjs --only "I_E3_1..6,I416,I904,I_E1_4"` 9/9、`equip.mjs . --check` 0 错。'
      const cutL89 = truncateAtSemanticBoundary(todoL89, 180)
      if (!cutL89.includes('`fixtures.mjs --only "[E3-"`') || cutL89.length < 80) {
        return `MF-2 回归失败：Todo L89 被截成残缺标题：${cutL89}`
      }
      assertWellFormedMarkdownBody(cutL89, 'MF-2 Todo L89')
      const cutArr = truncateAtSemanticBoundary('处理数组边界 foo[0] 越界与空值回退逻辑并在多平台写出口验证零回归测试覆盖场景补充说明', 26)
      if (!cutArr.includes('foo[0]')) return `MF-2 回归失败：foo[0] 被误切：${cutArr}`
      const cutParen = truncateAtSemanticBoundary('review-ledger.mjs（L406）在 artifactText 直接拼接 r.relPath，导致仓外临时路径与用户名写入公开评论', 48)
      if (cutParen.endsWith('（L406）...')) return `SF-1 回归失败：句中 ） 导致主语后断句：${cutParen}`
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[collab-invariants][E3-C4] submit 提审态静默分治刷新切片与 1:N 总控 PRD Issue（幂等且不误勾未合并切片）', async () => {
    const dir = tmpProject({
      '.gitignore': '.worktrees/\n',
      'README.md': '# c4\n',
      'docs/prd/261129-issue100-master-prd.md': [
        '---', 'kind: prd', 'title: 总控需求', 'status: approved', 'issue: 100', 'multi_spec: true', '---', '',
        '# 总控需求', '', '## 五、验收标准', '',
        '- [ ] C1: 切片一完成', '- [ ] C2: 切片二完成',
      ].join('\n'),
      'docs/specs/261129-issue101-s1-spec.md': [
        '---', 'kind: spec', 'title: 切片一', 'status: approved', 'issue: 101', 'task_id: s1',
        'related_prd: ../prd/261129-issue100-master-prd.md', '---', '',
        '# 切片一', '', '## 五、冻结的验收标准', '', '- [ ] C1: 切片一完成',
      ].join('\n'),
      'docs/todo/261129-issue101-s1-todo.md': [
        '---', 'kind: todo', 'title: 切片一', 'status: active', 'issue: 101', 'task_id: s1',
        'related_prd: ../prd/261129-issue100-master-prd.md',
        'related_spec: ../specs/261129-issue101-s1-spec.md', '---', '',
        '# 切片一', '', '## 验收标准与执行清单', '', '- [ ] C1: 切片一完成',
      ].join('\n'),
    })
    gitInit(dir, { branch: 'main' })
    const implDir = join(dir, '.worktrees', 'impl-s1')
    try {
      gitSync(dir, ['worktree', 'add', '-b', 'feat/s1', implDir, 'HEAD'])
      // 在 impl worktree 中勾选 Todo 并归档（模拟 finalize 后尚未合并至 main）
      mkdirSync(join(implDir, 'docs/archive/specs'), { recursive: true })
      mkdirSync(join(implDir, 'docs/archive/todo'), { recursive: true })
      writeFileSync(join(implDir, 'docs/archive/specs/261129-issue101-s1-spec.md'), [
        '---', 'kind: spec', 'title: 切片一', 'status: implemented', 'issue: 101', 'task_id: s1', 'implemented: true',
        'related_prd: ../../prd/261129-issue100-master-prd.md', '---', '',
        '# 切片一', '', '## 五、冻结的验收标准', '', '- [ ] C1: 切片一完成',
      ].join('\n'), 'utf8')
      writeFileSync(join(implDir, 'docs/archive/todo/261129-issue101-s1-todo.md'), [
        '---', 'kind: todo', 'title: 切片一', 'status: archived', 'issue: 101', 'task_id: s1',
        'related_prd: ../../prd/261129-issue100-master-prd.md',
        'related_spec: ../specs/261129-issue101-s1-spec.md', '---', '',
        '# 切片一', '', '## 验收标准与执行清单', '', '- [x] C1: 切片一完成',
      ].join('\n'), 'utf8')
      rmTree(join(implDir, 'docs/specs/261129-issue101-s1-spec.md'))
      rmTree(join(implDir, 'docs/todo/261129-issue101-s1-todo.md'))
      gitCommitAll(implDir, 'chore: finalize s1')

      const ledger = {
        taskId: 's1',
        prdFile: 'docs/prd/261129-issue100-master-prd.md',
        specFile: 'docs/specs/261129-issue101-s1-spec.md',
        todoFile: 'docs/todo/261129-issue101-s1-todo.md',
        archivedSpecFile: 'docs/archive/specs/261129-issue101-s1-spec.md',
        archivedTodoFile: 'docs/archive/todo/261129-issue101-s1-todo.md',
        archivedDocRenames: [
          { from: 'docs/specs/261129-issue101-s1-spec.md', to: 'docs/archive/specs/261129-issue101-s1-spec.md' },
          { from: 'docs/todo/261129-issue101-s1-todo.md', to: 'docs/archive/todo/261129-issue101-s1-todo.md' },
        ],
      }

      // 1) master-criteria-sync 隔离：includeSelf=false 时绝不采信 implRoot 中未合并的 finalize 归档终态
      const masterCrit = collectMasterIssueCriteriaState({
        mainRoot: dir, implRoot: implDir, masterPrdRel: 'docs/prd/261129-issue100-master-prd.md',
        ledger, taskId: 's1', includeSelf: false,
      })
      if (masterCrit.some((c) => c.checked)) {
        return `master-criteria-sync 在 includeSelf=false 时误勾了未合并切片条款：${JSON.stringify(masterCrit)}`
      }

      // 2) syncIssuePlanSummaryOnSubmit 分治刷新：切片 #101 刷归档+勾选，总控 #100 保持 0/2 且不覆写路径
      const bodies = new Map([
        [100, '## 验收标准\n\n- [ ] C1: 切片一完成\n- [ ] C2: 切片二完成\n\n## 关联的设计产物\n\n- `docs/prd/261129-issue100-master-prd.md`'],
        [101, '## 验收标准\n\n- [ ] C1: 切片一完成\n\n## 关联的设计产物\n\n- `docs/specs/261129-issue101-s1-spec.md`\n- `docs/todo/261129-issue101-s1-todo.md`'],
      ])
      const updates = new Map([[100, 0], [101, 0]])
      let commentCalls = 0
      const mockBackend = {
        async getIssue({ number }) { return { ok: true, body: bodies.get(number) } },
        async updateIssueBody({ number, body }) { updates.set(number, (updates.get(number) ?? 0) + 1); bodies.set(number, body); return { ok: true } },
        async postComment() { commentCalls += 1; return { ok: true } },
      }
      const r1 = await syncIssuePlanSummaryOnSubmit({
        backend: mockBackend, targetRepo: 'acme/demo', mainRoot: dir, implRoot: implDir, ledger, linkedIssues: [100, 101], round: 1,
      })
      if (!r1.ok || commentCalls !== 0) return `submit 刷新异常或发了多余评论：r1=${JSON.stringify(r1)}, comments=${commentCalls}`
      const sliceBody = bodies.get(101)
      const masterBody = bodies.get(100)
      if (!sliceBody.includes('- [ ] C1: 切片一完成') || sliceBody.includes('- [x] C1: 切片一完成')
        || !sliceBody.includes('docs/archive/specs/261129-issue101-s1-spec.md')
        || !sliceBody.includes('独立审查待验 0/1（实施自检已完成，审查通过后自动勾选）') || sliceBody.includes('`docs/specs/261129-issue101-s1-spec.md`')) {
        return `切片 Issue #101 未在 submit 阶段正确刷新归档路径并保持待审态：\n${sliceBody}`
      }
      if (masterBody.includes('- [x] C1') || masterBody.includes('261129-issue101-s1') || !masterBody.includes('0/2 已完成')) {
        return `1:N 总控 PRD Issue #100 被单切片覆写或误勾：\n${masterBody}`
      }
      assertWellFormedMarkdownBody(sliceBody, 'C4 slice issue')
      assertWellFormedMarkdownBody(masterBody, 'C4 master issue')

      // 3) 重复提审幂等：零冗余写回
      const u100 = updates.get(100)
      const u101 = updates.get(101)
      await syncIssuePlanSummaryOnSubmit({
        backend: mockBackend, targetRepo: 'acme/demo', mainRoot: dir, implRoot: implDir, ledger, linkedIssues: [100, 101], round: 1,
      })
      if (updates.get(100) !== u100 || updates.get(101) !== u101) {
        return `重复 submit 触发了冗余写回：100(${u100}->${updates.get(100)}), 101(${u101}->${updates.get(101)})`
      }

      // 4) handleSubmit 本地端到端挂载实证（保证 I_E3_5 注入能精准抓红）
      const roots = await resolveRepoRoots(dir)
      const head = gitHead(implDir)
      const baseHead = gitHead(dir)
      const locIss = await createLocalIssue({
        mainRoot: dir, title: '切片本地单',
        body: '## 验收标准\n\n- [ ] C1: 切片一完成\n\n## 关联的设计产物\n\n- `docs/specs/261129-issue101-s1-spec.md`\n- `docs/todo/261129-issue101-s1-todo.md`',
      })
      await updateTaskLedger(dir, 's1', () => createDefaultLedger({
        ...ledger, caseType: 1, role: 'local-only', branch: 'feat/s1', baseBranch: 'main',
        baseSha: baseHead, worktreePath: '.worktrees/impl-s1',
        linkedIssues: [locIss.number], implementerId: 'impl-s1', finalized: true, finalizedHead: head,
        verifiedHead: head, verifiedCmd: 'exit 0', verifiedMode: 'gate', lastVerifyExitCode: 0,
        explored: createExploredEvidence({ mode: 'targeted', scope: 's1' }),
      }), { createIfMissing: true })
      writeJsonAtomic(verificationEvidencePath(roots.gitDir, 's1'), {
        taskId: 's1', headSha: head, exitCode: 0, mode: 'gate',
        gates: {
          docStatic: { cmd: 'doc-static', headSha: head, exitCode: 0, ok: true, succeeded: true },
          quick: { cmd: 'exit 0', headSha: head, exitCode: 0, ok: true, succeeded: true },
          full: { cmd: 'exit 0', headSha: head, exitCode: 0, ok: true, succeeded: true },
          gate: { cmd: 'exit 0', headSha: head, exitCode: 0, ok: true, succeeded: true },
        },
      })
      const subRes = await handleSubmit({ task: 's1', agent: 'impl-s1', json: true }, { ...roots, workTreeRoot: implDir })
      const afterLoc = getLocalIssue({ mainRoot: dir, number: locIss.number })
      if (subRes.exitCode !== 0 || !afterLoc.body.includes('- [ ] C1: 切片一完成')
        || !afterLoc.body.includes('独立审查待验 0/1（实施自检已完成，审查通过后自动勾选）')
        || !afterLoc.body.includes('docs/archive/specs/261129-issue101-s1-spec.md')) {
        return `handleSubmit 本地模式未同步更新 Issue 正文：\nexit=${subRes.exitCode}\n${afterLoc.body}`
      }
      if (afterLoc.comments.some((c) => c.body.includes('<!-- pf:plan-sync'))) {
        return `handleSubmit 不应额外发送 plan-sync 评论：${JSON.stringify(afterLoc.comments)}`
      }
      assertLocalIssuesWellFormed(dir, 'C4 handleSubmit')
      return true
    } finally {
      try { gitSync(dir, ['worktree', 'remove', '--force', implDir]) } catch { /* ignore */ }
      rmTree(dir)
    }
  }])

  cases.push(['[collab-invariants][E3-C5] syncTaskDocsSafe 抑制新建单多余 plan-backfill 评论并保留旧单回补', async () => {
    const dir = tmpProject({
      'README.md': '# c5\n',
      'docs/specs/261129-c5-new-spec.md': '---\nkind: spec\ntitle: 新建单测试\nstatus: approved\nissue: null\n---\n\n# 新建单\n\n## 五、冻结的验收标准\n\n- [ ] C1: 项一\n',
      'docs/todo/261129-c5-new-todo.md': '---\nkind: todo\ntitle: 新建单测试\nstatus: active\nissue: null\n---\n\n# 新建单\n\n## 验收标准与执行清单\n\n- [ ] C1: 项一\n',
      'docs/specs/261129-c5-old-spec.md': '---\nkind: spec\ntitle: 旧单测试\nstatus: approved\nissue: null\n---\n\n# 旧单\n\n## 五、冻结的验收标准\n\n- [ ] C1: 旧项一\n',
    })
    gitInit(dir, { branch: 'main' })
    try {
      const roots = await resolveRepoRoots(dir)
      // 1) 自动新建单（issueBinding.mode === 'created'）：0 条 plan-backfill 评论 + 静默刷新路径与 4 行摘要
      const createdIss = await createLocalIssue({
        mainRoot: dir, title: '自动新建单',
        body: '## 验收标准\n\n- [ ] C1: 项一\n\n## 关联的设计产物\n\n- `docs/specs/261129-c5-new-spec.md`',
      })
      const createdLedger = {
        taskId: 'c5-new', slug: 'c5-new', role: 'local-only', providerId: 'none', branch: 'feat/c5-new',
        specFile: 'docs/specs/261129-c5-new-spec.md', todoFile: 'docs/todo/261129-c5-new-todo.md',
        linkedIssues: [createdIss.number],
        issueBinding: { mode: 'created', source: 'plan-doc', issues: [createdIss.number] },
      }
      const resNew = await syncTaskDocsSafe(dir, createdLedger, { mainRoot: dir, gitDir: roots.gitDir })
      const afterNew = getLocalIssue({ mainRoot: dir, number: createdIss.number })
      if ((afterNew.comments ?? []).some((c) => c.body.includes('<!-- pf:plan-sync'))) {
        return `新建单不应产生 plan-sync 补录评论：${JSON.stringify(afterNew.comments)}`
      }
      if (!afterNew.body.includes('<!-- pf:plan-summary:start -->') || !afterNew.body.includes(`issue${createdIss.number}-c5-new-spec.md`)) {
        return `新建单未静默刷新重命名路径或 4 行摘要块（res=${JSON.stringify(resNew)}）：\n${afterNew.body}`
      }

      // 2) 绑定既有旧单（issueBinding.mode === 'reused'）：保持发送 1 条 plan-backfill 评论
      const oldIss = await createLocalIssue({
        mainRoot: dir, title: '既有旧单', body: '## 背景\n\n手工建立的旧工单。',
      })
      const oldLedger = {
        taskId: 'c5-old', slug: 'c5-old', role: 'local-only', providerId: 'none', branch: 'feat/c5-old',
        specFile: 'docs/specs/261129-c5-old-spec.md',
        linkedIssues: [oldIss.number],
        issueBinding: { mode: 'reused', source: 'args', issues: [oldIss.number] },
      }
      await syncTaskDocsSafe(dir, oldLedger, { mainRoot: dir, gitDir: roots.gitDir })
      const afterOld = getLocalIssue({ mainRoot: dir, number: oldIss.number })
      const backfillCmts = (afterOld.comments ?? []).filter((c) => c.body.includes('规划摘要补录'))
      if (backfillCmts.length !== 1) {
        return `既有旧单期望 1 条 plan-backfill 评论，实际 ${backfillCmts.length} 条`
      }
      assertLocalIssuesWellFormed(dir, 'C5 syncTaskDocsSafe')
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[collab-invariants][E3-C6] 全生命周期逐阶回读 E2E 集成门禁（init->approve->start->claim->finalize->verify->submit->record->merge）', async () => {
    const dir = tmpProject({
      '.gitignore': '.worktrees/\n',
      'README.md': '# e3-c6\n',
      'AGENTS.md': [
        '# e3-c6', '', '```yaml',
        'quick-test: node test/smoke.mjs',
        'full-test: node test/smoke.mjs',
        'smoke-verify: node test/smoke.mjs',
        'merge-gate: node test/smoke.mjs',
        'high-risk: none',
        'do-not-edit: docs/archive/',
        '```',
      ].join('\n'),
      '.github/ISSUE_TEMPLATE/feature_request.md': [
        '---', 'name: Feature', '---', '',
        '## 想解决什么问题', '', '<!-- desc -->', '',
        '## 影响面与严重度', '', '<!-- impact -->', '',
        '## 期望的用法与结果', '', '<!-- exp -->', '',
        '## 验收标准', '', '<!-- criteria -->', '',
        '## 不在本次范围', '', '<!-- oos -->', '',
        '## 关联的设计产物', '', '<!-- docs -->',
      ].join('\n'),
      '.github/pull_request_template.md': [
        '## 变更摘要', '', '## 关联 Issue 与文档', '', '## 改动理由', '',
        '## 验证证据', '', '## 影响面、风险与回滚方式', '', '## 合并授权', '', '## 自查', '',
        '- [ ] 已通过本地验证',
      ].join('\n'),
      'src/app.mjs': 'export const val = () => 1\n',
      'test/smoke.mjs': "import { val } from '../src/app.mjs'\nif (val() !== 2) process.exit(1)\nconsole.log('E3_C6_OK')\n",
      'docs/specs/261129-e3flow-spec.md': [
        '---', 'kind: spec', 'title: E3 全链路实证', 'status: draft', 'tier: L3',
        'created: 2026-11-29', 'updated: 2026-11-29', 'issue: null', 'pr: null',
        'branch: feat/e3flow', 'owner: planner-e3', 'plan_mode: interactive', 'approved: false', 'implemented: false',
        'related_todo: ../todo/261129-e3flow-todo.md', '---', '',
        '# E3 全链路实证', '',
        '## 一、背景与边界声明', '',
        '- **影响路径**：`src/app.mjs`、`test/smoke.mjs`（严重度 medium，无安全或数据破坏）',
        '- **要改什么**：',
        '  - 将 `src/app.mjs` 返回值更新为 2 并实证全链路输出不变量。',
        '- **不改什么**：不改动 `README.md` 与外部协议。',
        '- **本期不做**：- 不改动 `README.md`', '',
        '## 二、设计方案与契约变更', '',
        '- 将 `src/app.mjs` 导出函数返回值调整为 `2`，并让 `test/smoke.mjs` 断言退出码 0。', '',
        '## 三、备选方案与否决理由', '',
        '| 方案 | 怎么做的 | 为什么没选 | 什么情况下该改回它 |',
        '| --- | --- | --- | --- |',
        '| 直接返回常量 2（已选） | 修改 `src/app.mjs` 导出实现 | 已选方案 | 需要动态配置时改用环境变量 |',
        '| 外部配置文件（备选） | 增加 JSON 配置读取 | 过度设计 | 多环境差异化参数需求出现时 |', '',
        '## 四、改动清单与影响面', '',
        '| 文件 / 目录 | 改动性质 | 改什么 | 谁会被影响 |',
        '| --- | --- | --- | --- |',
        '| `src/app.mjs` | 修改 | 返回值改为 2 | `test/smoke.mjs` |', '',
        '## 五、冻结的验收标准', '',
        '- [ ] C1: 运行 `node test/smoke.mjs` 输出 `E3_C6_OK` 且退出码 0',
        '- [ ] C2: 全生命周期 Issue 与 PR 正文及评论均通过 `assertWellFormedMarkdownBody` 校验', '',
        '## 六、高风险点、门型与回滚路径', '',
        '- **门型与回滚路径**：`two-way`；直接 `git revert` 即可恢复 `src/app.mjs`。',
      ].join('\n'),
      'docs/todo/261129-e3flow-todo.md': [
        '---', 'kind: todo', 'title: E3 全链路实证', 'status: active',
        'created: 2026-11-29', 'updated: 2026-11-29', 'issue: null', 'pr: null',
        'branch: feat/e3flow', 'owner: planner-e3', 'plan_mode: autonomous', 'approved: false',
        'task_id: e3flow', 'related_spec: ../specs/261129-e3flow-spec.md', '---', '',
        '# E3 全链路实证', '',
        '## 验收标准与执行清单', '',
        '- [ ] C1: 运行 `node test/smoke.mjs` 输出 `E3_C6_OK` 且退出码 0',
        '- [ ] C2: 全生命周期 Issue 与 PR 正文及评论均通过 `assertWellFormedMarkdownBody` 校验', '',
        '## 完成后的记录', '',
        '- **实际验证命令与结果**：',
        '  - 运行 `node test/smoke.mjs` 退出码 0。',
      ].join('\n'),
    })
    gitInit(dir, { branch: 'main' })
    gitSync(dir, ['config', 'user.name', 'Dev'])
    gitSync(dir, ['config', 'user.email', 'dev@local.dev'])
    const { recordAuthGrant } = await import('../../kit/skills/lib/doc-approval.mjs')
    recordAuthGrant(dir, { scope: 'repo-autonomous', userQuote: '维护者显式授予 E3 全链路回归测试仓级常规方案审批权限' })
    const extDir = join(tmpdir(), `pf-e3-c6-${process.pid}-${Date.now()}`)
    mkdirSync(extDir, { recursive: true })
    const extPng = join(extDir, 'e3-c6-proof.png')
    writeFileSync(extPng, Buffer.from(PNG_1X1_BASE64, 'base64'))
    const docPlanScript = 'kit/skills/dev-plan/scripts/doc-plan.mjs'
    const flowScript = 'kit/skills/dev-flow/scripts/flow.mjs'
    const reviewScript = 'kit/skills/dev-review/scripts/review-pack.mjs'
    const implWt = join(dir, '.worktrees', 'impl-e3flow')
    try {
      // 0) critique-pass + approve（真实过审并绑定正文 SHA）
      const cp = await runAbsAsync(docPlanScript, [
        'critique-pass', '--file', 'docs/specs/261129-e3flow-spec.md', '--reviewer', 'crit-e3', '--round', '1', '--summary', '结构完整',
      ], { cwd: dir })
      if (cp.status !== 0) return `critique-pass 失败：${cp.stderr || cp.stdout}`
      const ap = await runAbsAsync(docPlanScript, ['approve', '--file', 'docs/specs/261129-e3flow-spec.md'], { cwd: dir })
      if (ap.status !== 0) return `approve 失败：${ap.stderr || ap.stdout}`
      gitCommitAll(dir, 'docs: approve e3flow spec')

      // 1) flow start（自动建单）
      const st = await runAbsAsync(flowScript, [
        'start', '--task', 'e3flow', '--case', '4', '--spec', 'docs/specs/261129-e3flow-spec.md',
        '--todo', 'docs/todo/261129-e3flow-todo.md', '--implementer', 'impl-e3', '--json',
      ], { cwd: dir })
      if (st.status !== 0) return `start 失败：${st.stderr || st.stdout}`
      const stObj = JSON.parse(st.stdout)
      const issNum = stObj.linkedIssues?.[0]
      if (!issNum) return `start 未自动建单：${st.stdout}`
      const afterStart = getLocalIssue({ mainRoot: dir, number: issNum })
      if ((afterStart.comments ?? []).some((c) => c.body.includes('<!-- pf:plan-sync'))) {
        return `start 新建单多发了 plan-backfill 评论：${JSON.stringify(afterStart.comments)}`
      }
      assertLocalIssuesWellFormed(dir, 'C6 after-start')

      // 2) claim + explore
      const cl = await runAbsAsync(flowScript, ['claim', '--task', 'e3flow', '--agent', 'impl-e3'], { cwd: implWt })
      if (cl.status !== 0) return `claim 失败：${cl.stderr || cl.stdout}`
      assertLocalIssuesWellFormed(dir, 'C6 after-claim')
      const ex = await runAbsAsync(flowScript, ['explore', '--task', 'e3flow'], { cwd: implWt })
      if (ex.status !== 0) return `explore 失败：${ex.stderr || ex.stdout}`

      // 3) 实施代码 + 勾选 Todo 与 SPEC + finalize
      writeFileSync(join(implWt, 'src/app.mjs'), 'export const val = () => 2\n', 'utf8')
      const wtLedger = readTaskLedger(dir, 'e3flow')
      for (const rel of [wtLedger.todoFile, wtLedger.specFile].filter(Boolean)) {
        const abs = join(implWt, rel)
        writeFileSync(abs, readFileSync(abs, 'utf8').replace(/- \[ \]/g, '- [x]'), 'utf8')
      }
      gitCommitAll(implWt, 'feat: implement e3flow')
      const fin = await runAbsAsync(flowScript, ['finalize', '--task', 'e3flow', '--no-tdd'], { cwd: implWt })
      if (fin.status !== 0) return `finalize 失败：${fin.stderr || fin.stdout}`
      gitCommitAll(implWt, 'chore: archive e3flow docs')

      // 4) verify（附仓外临时 PNG）
      const ver = await runAbsAsync(flowScript, [
        'verify', '--task', 'e3flow', '--mode', 'gate', '--artifact', extPng, '--e2e-evidence', 'E3_C6_OK exit=0',
      ], { cwd: implWt })
      if (ver.status !== 0) return `verify 失败：${ver.stderr || ver.stdout}`
      const roots = await resolveRepoRoots(dir)
      const evObj = JSON.parse(readFileSync(verificationEvidencePath(roots.gitDir, 'e3flow'), 'utf8'))
      if (!evObj.artifacts?.[0]?.external || !String(evObj.artifacts?.[0]?.relPath).includes('e3-c6-proof.png')) {
        return `verify evidence.json 未保留仓外本地路径：${JSON.stringify(evObj.artifacts)}`
      }

      // 5) submit + 逐阶回读 Issue 与水合 PR 正文
      const sub = await runAbsAsync(flowScript, ['submit', '--task', 'e3flow', '--agent', 'impl-e3'], { cwd: implWt })
      if (sub.status !== 0) return `submit 失败：${sub.stderr || sub.stdout}`
      assertLocalIssuesWellFormed(dir, 'C6 after-submit')
      const afterSubmit = getLocalIssue({ mainRoot: dir, number: issNum })
      if (!afterSubmit.body.includes('- [ ] C1:') || !afterSubmit.body.includes('- [ ] C2:')
        || !afterSubmit.body.includes('独立审查待验 0/2（实施自检已完成，审查通过后自动勾选）')
        || !afterSubmit.body.includes('docs/archive/specs/')) {
        return `submit 后 Issue 正文未立即同步归档路径与待审态：\n${afterSubmit.body}`
      }
      const postLedger = readTaskLedger(dir, 'e3flow')
      const prBody = hydratePrTemplateBody({
        repoRoot: implWt, taskId: 'e3flow', ledger: postLedger,
        policy: { riskTier: 'medium', visualCheckRequired: false, faultInjectionRequired: false },
        evidence: evObj, actorDisplay: 'impl-e3', implementerDisplay: 'impl-e3',
        currentHead: postLedger.lastSubmittedHead, changedFiles: ['src/app.mjs'],
      })
      assertWellFormedMarkdownBody(prBody, 'C6 hydrated PR')
      if (!prBody.includes('`e3-c6-proof.png`') || findHostAbsolutePathLeaks(prBody).length > 0) {
        return `PR 正文附件未脱敏或泄漏宿主机路径：\n${prBody}`
      }
      if (/^-\s+\*\*要改什么\*\*\s*[:：]\s*$/m.test(prBody) || /^-\s+\*\*实际验证命令与结果\*\*\s*[:：]\s*$/m.test(prBody)) {
        return `PR 正文包含空父标题 bullet：\n${prBody}`
      }
      if ((prBody.match(/\| 实证附件 \|/g) ?? []).length !== 1) {
        return `PR 正文存在重复附件表：\n${prBody}`
      }

      // 6) review-pack record（附仓外临时 PNG）
      const tok = ensureReviewToken(dir, postLedger, 1, { headSha: postLedger.lastSubmittedHead, reviewerId: 'rev-e3' })
      const rec = await runAbsAsync(reviewScript, [
        'record', '--task', 'e3flow', '--round', '1', '--verdict', 'pass', '--reviewer-id', 'rev-e3',
        '--review-token', tok.token, '--evidence', 'node test/smoke.mjs ok', '--artifact', extPng,
      ], { cwd: dir })
      if (rec.status !== 0) return `review-pack record 失败：${rec.stderr || rec.stdout}`
      const revLedger = readTaskLedger(dir, 'e3flow')
      const revEmp = revLedger.rounds?.[0]?.reviewEmpirical ?? ''
      if (!revEmp.includes('e3-c6-proof.png(') || findHostAbsolutePathLeaks(revEmp).length > 0) {
        return `review-pack record 泄漏宿主机路径：${revEmp}`
      }
      const afterRecord = getLocalIssue({ mainRoot: dir, number: issNum })
      if (!afterRecord.body.includes('- [x] C1:') || !afterRecord.body.includes('- [x] C2:')
        || !afterRecord.body.includes('独立审查通过 2/2 · 待合入')) {
        return `review-pack record pass 后 Issue 正文未同步变 [x] 与审核通过态：\n${afterRecord.body}`
      }
      assertLocalIssuesWellFormed(dir, 'C6 after-review-record')

      // 7) flow merge + 最终全量回读
      const mrg = await runAbsAsync(flowScript, ['merge', '--task', 'e3flow', '--reviewer-id', 'rev-e3'], { cwd: dir })
      if (mrg.status !== 0) return `merge 失败：${mrg.stderr || mrg.stdout}`
      const afterMerge = getLocalIssue({ mainRoot: dir, number: issNum })
      if (afterMerge.state !== 'CLOSED' || !afterMerge.body.includes('- [x] C1:') || !afterMerge.body.includes('已验收合入 2/2')) {
        return `merge 后本地工单未关闭或终态未同步：state=${afterMerge.state}\n${afterMerge.body}`
      }
      assertLocalIssuesWellFormed(dir, 'C6 after-merge')
      return true
    } finally {
      try { gitSync(dir, ['worktree', 'remove', '--force', implWt]) } catch { /* ignore */ }
      try { gitSync(dir, ['worktree', 'remove', '--force', join(dir, '.worktrees', 'review-e3flow')]) } catch { /* ignore */ }
      rmTree(dir)
      rmTree(extDir)
    }
  }, 14000])
}
