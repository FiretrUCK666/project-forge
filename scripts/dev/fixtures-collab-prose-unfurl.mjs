/**
 * fixtures-collab-prose-unfurl.mjs —— Slice E9 协作文案人话化、自由工程表达与 GitHub 原生工单卡片正反双向断言（E9 C1–C6）。
 *
 * 自动被 `scripts/dev/fixtures.mjs` 发现并注册为 `--domain collab-prose-unfurl`。
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import * as cliMod from '../../kit/skills/lib/cli.mjs'
import * as collabRenderMod from '../../kit/skills/lib/collab-render.mjs'
import { refreshPrSurface } from '../../kit/skills/lib/collab-sync.mjs'
import {
  buildEscalatedResolvedComment,
  buildMergeComments,
  buildSubmitComments,
} from '../../kit/skills/lib/doc-comments.mjs'
import { EXIT, blockedExitOf } from '../../kit/skills/lib/exit-codes.mjs'
import { parseBodyRelations } from '../../kit/skills/lib/github-parse.mjs'
import { extractPlanDocContext, validateIssueBodyQuality } from '../../kit/skills/lib/doc-snapshot.mjs'
import { hydrateIssueBody } from '../../kit/skills/lib/issue-template-hydrate.mjs'
import { assertWellFormedMarkdownBody } from '../../kit/skills/lib/markdown-scan.mjs'
import {
  CAPABILITY_KEYS,
  GENERIC_GIT_PROVIDER,
  GITCODE_PROVIDER,
  GITEA_PROVIDER,
  GITEE_PROVIDER,
  GITHUB_PROVIDER,
  GITLAB_PROVIDER,
  registerHostingProvider,
} from '../../kit/skills/lib/platform-registry.mjs'
import {
  formatRichIssueRef,
  formatRichIssueRefList,
  sanitizeRichIssueTitle,
} from '../../kit/skills/lib/pr-selfcheck.mjs'
import * as prHydrateMod from '../../kit/skills/lib/pr-template-hydrate.mjs'
import { buildReviewComments } from '../../kit/skills/lib/review-comment-render.mjs'
import { TASK_BACKEND_METHODS } from '../../kit/skills/lib/task-backend.mjs'
import { buildAndValidateIssueBody } from '../../kit/skills/dev-flow/scripts/flow-issue-core.mjs'
import { normalizeMustFixObj } from '../../kit/skills/dev-review/scripts/review-locks.mjs'
import { syncReviewToGitHub } from '../../kit/skills/dev-review/scripts/review-sync.mjs'
import { SKILL_ROOT, gitCommitFast, gitInit, rmTree, runAbsAsync, tmpProject } from './fixtures-helpers.mjs'

export function registerCollabProseUnfurlCases(cases) {
  // E9-C1: unfurlsBareIssueUrl 单源能力、GitHub 裸 URL 原生卡片、非 unfurl 富链接、解析与去重
  cases.push(['[collab-prose-unfurl][E9-C1] unfurlsBareIssueUrl 能力表、GitHub 裸 URL 卡片与解析去重', async () => {
    if (CAPABILITY_KEYS.length !== 10) return `CAPABILITY_KEYS 应维持 10 键，实际 ${CAPABILITY_KEYS.length}`
    if (TASK_BACKEND_METHODS.length !== 17) return `TASK_BACKEND_METHODS 应维持 17 项，实际 ${TASK_BACKEND_METHODS.length}`
    if (GITHUB_PROVIDER.unfurlsBareIssueUrl !== true) return `GITHUB_PROVIDER.unfurlsBareIssueUrl 应为 true，实际 ${GITHUB_PROVIDER.unfurlsBareIssueUrl}`
    for (const [name, p] of [
      ['gitlab', GITLAB_PROVIDER],
      ['gitcode', GITCODE_PROVIDER],
      ['gitee', GITEE_PROVIDER],
      ['gitea', GITEA_PROVIDER],
      ['generic-git', GENERIC_GIT_PROVIDER],
    ]) {
      if (p.unfurlsBareIssueUrl !== false) return `${name} unfurlsBareIssueUrl 应为 false，实际 ${p.unfurlsBareIssueUrl}`
    }

    const customReg = registerHostingProvider({
      id: 'custom-e9-test',
      label: 'Custom Test',
      unfurlsBareIssueUrl: 1,
      matchRemote: () => false,
      normalizeRepo: () => undefined,
      parseRelations: (b) => parseBodyRelations(b),
      formatIssueRef: (r, n) => `${r}#${n}`,
    })
    if (customReg.unfurlsBareIssueUrl !== true) return 'registerHostingProvider 未布尔归一化 unfurlsBareIssueUrl'

    const ghFix = formatRichIssueRef({
      number: 284, title: '示例标题', providerId: 'github', repoSlug: 'acme/app', keyword: 'Fixes',
    })
    if (ghFix !== 'Fixes https://github.com/acme/app/issues/284') return `GitHub 关单行应为裸 URL：${ghFix}`

    const ghPart = formatRichIssueRef({
      number: 10, title: '总控', providerId: 'github', repoSlug: 'acme/app', keyword: 'Part of',
    })
    if (ghPart !== 'Part of https://github.com/acme/app/issues/10') return `GitHub Part of 行应为裸 URL：${ghPart}`

    const ghCross = formatRichIssueRef({
      number: 279, title: '跨仓', providerId: 'github', repoSlug: 'me/app', crossRepoSlug: 'upstream/app', keyword: 'Fixes',
    })
    if (ghCross !== 'Fixes https://github.com/upstream/app/issues/279') return `GitHub 跨仓关单行应为上游裸 URL：${ghCross}`

    const ghComment = formatRichIssueRefList([{ number: 284, title: '评论关联' }], {
      remoteTarget: { providerId: 'github', repoSlug: 'acme/app', host: 'github.com' },
    })
    if (ghComment !== 'https://github.com/acme/app/issues/284') return `GitHub 评论关联应为裸 URL：${ghComment}`

    const ghOfflineFallback = formatRichIssueRef({
      number: 284, title: '缺 slug 降级', providerId: 'github', keyword: 'Fixes',
    })
    if (ghOfflineFallback !== 'Fixes #284（缺 slug 降级）') return `GitHub 无 webUrl 降级错误：${ghOfflineFallback}`

    const glRef = formatRichIssueRef({
      number: 42, title: '非 unfurl 平台', providerId: 'gitlab', repoSlug: 'group/sub/repo', keyword: 'Fixes',
    })
    if (glRef !== 'Fixes #42 — [非 unfurl 平台](https://gitlab.com/group/sub/repo/-/issues/42)') {
      return `非 unfurl 平台应保持富链接：${glRef}`
    }

    const localRef = formatRichIssueRef({
      number: 5, title: '本地离线单', providerId: 'generic-git', keyword: 'Fixes',
    })
    if (localRef !== 'Fixes #5（本地离线单）') return `本地离线降级错误：${localRef}`

    // parseBodyRelations：同时识别裸 URL 与 #N，不把 URL #anchor 或展示标题内 #M 误提取
    const rels = parseBodyRelations([
      'Fixes https://github.com/acme/app/issues/284',
      'Fixes https://github.com/upstream/app/issues/279#issuecomment-9999',
      'Part of https://github.com/acme/app/issues/10',
      'refs https://gitlab.com/group/sub/repo/-/issues/42#note_888',
      'Fixes #17 — [不要提取 #777](https://gitlab.com/group/sub/repo/-/issues/17)',
    ].join('\n'))
    if (rels.fixes.join(',') !== '284,279,17' || rels.partOf.join(',') !== '10' || rels.refs.join(',') !== '42') {
      return `parseBodyRelations 解析裸 Issue URL 或锚点隔离异常：${JSON.stringify(rels)}`
    }

    // dedupRawBodyIssueRefs：对裸 URL 重复关单行去重
    const dir = tmpProject({
      '.github/pull_request_template.md': readFileSync(join(SKILL_ROOT, 'templates/pull-request-template.md'), 'utf8'),
    })
    try {
      const prBody = prHydrateMod.hydratePrTemplateBody({
        repoRoot: dir,
        taskId: 'dedup-url',
        ledger: { taskId: 'dedup-url', caseType: 3, branch: 'feat/u', linkedIssues: [284], lastVerifyExitCode: 0, verifiedHead: 'aaa1111' },
        remoteTarget: { providerId: 'github', repoSlug: 'acme/app', host: 'github.com' },
        currentHead: 'aaa1111',
        changedFiles: ['src/a.mjs'],
        rawBody: 'Fixes https://github.com/acme/app/issues/284\n保留正文内容',
      })
      const urlHits = prBody.match(/https:\/\/github\.com\/acme\/app\/issues\/284/g) ?? []
      if (urlHits.length !== 1 || !prBody.includes('保留正文内容')) {
        return `dedupRawBodyIssueRefs 未去重裸 Issue URL：\n${prBody}`
      }
    } finally {
      rmTree(dir)
    }
    return true
  }])

  // E9-C2: sanitizeRichIssueTitle 先路径脱敏再折叠字面量 \r\n/\r/\n
  cases.push(['[collab-prose-unfurl][E9-C2] sanitizeRichIssueTitle 脱敏 Windows \\r/\\n 开头目录段不逃逸', async () => {
    const winNewPath = ['C:', 'Users', 'alice', 'new', 'readme.txt'].join('\\')
    const winRelPath = ['D:', 'work', 'release', 'notes.md'].join('\\')
    const dirtyTitle = `修复读取 ${winNewPath} 与 ${winRelPath} 失败\\n补充上下文`
    const cleaned = sanitizeRichIssueTitle(dirtyTitle)
    if (!cleaned || /[A-Za-z]:\\/.test(cleaned) || cleaned.includes('Users\\alice') || cleaned.includes('work\\release')) {
      return `Windows \\n/\\r 开头目录段逃逸宿主机路径脱敏：${cleaned}`
    }
    if (!cleaned.includes('.../readme.txt') || !cleaned.includes('.../notes.md') || cleaned.includes('\\n')) {
      return `脱敏后文件名保留或残余字面量换行折叠异常：${cleaned}`
    }
    assertWellFormedMarkdownBody(`## 关联 Issue 与文档\n\nFixes #99（${cleaned}）\n`, 'E9-C2脏标题校验')
    return true
  }])

  // E9-C3: exit-codes 登记、resolveTextOrFileOption 与 4 入口写前校验 + 退出码 2 透传
  cases.push(['[collab-prose-unfurl][E9-C3] resolveTextOrFileOption、退出码 2 透传与四入口写前拦截', async () => {
    if (blockedExitOf('BLOCKED_CONFLICTING_TEXT_FLAGS') !== EXIT.USAGE) {
      return `BLOCKED_CONFLICTING_TEXT_FLAGS 应登记在 USAGE_CODES（2），实际：${blockedExitOf('BLOCKED_CONFLICTING_TEXT_FLAGS')}`
    }
    if (typeof cliMod.resolveTextOrFileOption !== 'function') {
      return 'cli.mjs 未导出 resolveTextOrFileOption'
    }

    const dir = tmpProject({
      'README.md': '# Demo\n',
      'notes/prose.md': '第一行定位：`src/app.mjs:12`\r\n第二行根因与验证结论\r\n',
      'notes/bad-ctrl.md': '非法控制字符\x07内容\n',
    })
    try {
      gitInit(dir)
      const fromFile = cliMod.resolveTextOrFileOption(dir, { 'note-file': 'notes/prose.md' })
      if (fromFile !== '第一行定位：`src/app.mjs:12`\n第二行根因与验证结论') {
        return `resolveTextOrFileOption 读取 UTF-8 文件或换行归一失败：${JSON.stringify(fromFile)}`
      }
      const fromText = cliMod.resolveTextOrFileOption(dir, { note: '  短句说明  ' })
      if (fromText !== '短句说明') return `resolveTextOrFileOption 读取文本失败：${JSON.stringify(fromText)}`

      let conflictErr = null
      try { cliMod.resolveTextOrFileOption(dir, { note: 'a', 'note-file': 'notes/prose.md' }) } catch (e) { conflictErr = e }
      if (!conflictErr || conflictErr.code !== 'BLOCKED_CONFLICTING_TEXT_FLAGS' || conflictErr.exitCode !== EXIT.USAGE) {
        return `互斥参数应抛 BLOCKED_CONFLICTING_TEXT_FLAGS(2)，实际：${conflictErr?.code}/${conflictErr?.exitCode}`
      }

      let missingErr = null
      try { cliMod.resolveTextOrFileOption(dir, { 'note-file': 'notes/not-exist.md' }) } catch (e) { missingErr = e }
      if (!missingErr || missingErr.code !== 'FILE_NOT_FOUND' || missingErr.exitCode !== EXIT.ACTION) {
        return `缺失文件应抛 FILE_NOT_FOUND(1)，实际：${missingErr?.code}/${missingErr?.exitCode}`
      }

      let ctrlErr = null
      try { cliMod.resolveTextOrFileOption(dir, { 'note-file': 'notes/bad-ctrl.md' }) } catch (e) { ctrlErr = e }
      if (!ctrlErr || ctrlErr.code !== 'BLOCKED_ASCII_CONTROL_CHAR' || ctrlErr.exitCode !== EXIT.USAGE) {
        return `文件含控制字符应抛 BLOCKED_ASCII_CONTROL_CHAR(2)，实际：${ctrlErr?.code}/${ctrlErr?.exitCode}`
      }

      // 建立最小任务账本以验证 4 入口均在写账本/归档/合并前拦截并返回退出码 2
      writeFileSync(join(dir, '.worktrees/.state/tasks/t-e9.json').replace(/\\/g, '/'), '', { flag: 'a' })
    } catch { /* ignore pre-dir */ }

    const repo = tmpProject({
      'README.md': '# Repo\n',
      'notes/ok.md': '人话工程说明第一段\n\n- 根因定位\n- 验证结果\n',
      'docs/todo/261130-t-e9-todo.md': '---\nkind: todo\ntitle: 测试任务\nstatus: active\ncreated: 2026-11-30\nupdated: 2026-11-30\nissue: null\npr: null\nbranch: feat/t-e9\nowner: plan-a\ntask_id: t-e9\n---\n\n# 测试任务\n\n## 验收标准与执行清单\n\n- [x] C1: 完成\n',
    })
    try {
      gitInit(repo)
      const headRes = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', ['rework', '--task', 't-e9', '--note-file', 'notes/ok.md', '--json'], { cwd: repo })
      if (headRes.status !== EXIT.USAGE || !headRes.stdout.includes('BLOCKED_GENERATED_BODY_HAS_SINGLE_PRODUCER')) {
        return `flow rework 未拦截 --note-file：status=${headRes.status} out=${headRes.stdout} err=${headRes.stderr}`
      }

      const ledgerDir = join(repo, '.worktrees', '.state', 'tasks')
      const { mkdirSync } = await import('node:fs')
      mkdirSync(ledgerDir, { recursive: true })
      const ledgerPath = join(ledgerDir, 't-e9.json')
      const ledgerInit = JSON.stringify({
        taskId: 't-e9', slug: 't-e9', caseType: 3, tier: 1, role: 'local-only', providerId: 'none',
        branch: 'main', baseBranch: 'main', baseSha: null, worktreePath: null,
        implementerId: 'impl-a', claimedBy: 'impl-a', claimedAt: '2026-11-30T00:00:00Z',
        explored: { at: '2026-11-30T00:00:00Z' }, todoFile: 'docs/todo/261130-t-e9-todo.md',
        finalized: true, lastVerifyExitCode: 0, reviewPassed: true, status: 'verified',
      }, null, 2)
      writeFileSync(ledgerPath, ledgerInit, 'utf8')
      gitCommitFast(repo, 'chore: seed')

      for (const sub of ['submit', 'finalize', 'merge']) {
        const extraArgs = sub === 'submit' ? ['--agent', 'impl-a'] : []
        const r = await runAbsAsync('kit/skills/dev-flow/scripts/flow.mjs', [sub, '--task', 't-e9', ...extraArgs, '--note', 'inline', '--note-file', 'notes/ok.md', '--json'], { cwd: repo })
        if (r.status !== EXIT.USAGE || !r.stdout.includes('BLOCKED_CONFLICTING_TEXT_FLAGS')) {
          return `flow ${sub} 互斥参数未返回退出码 2 + BLOCKED_CONFLICTING_TEXT_FLAGS：status=${r.status} out=${r.stdout} err=${r.stderr}`
        }
        if (readFileSync(ledgerPath, 'utf8') !== ledgerInit) {
          return `flow ${sub} 参数冲突前意外修改了账本（违反 Pre-Mutation）`
        }
      }

      const revConflict = await runAbsAsync('kit/skills/dev-review/scripts/review-pack.mjs', [
        'record', '--task', 't-e9', '--round', '1', '--verdict', 'changes', '--reviewer-id', 'rev-a',
        '--evidence', 'node test => pass', '--note', 'inline', '--note-file', 'notes/ok.md', '--json',
      ], { cwd: repo })
      if (revConflict.status !== EXIT.USAGE || !revConflict.stdout.includes('BLOCKED_CONFLICTING_TEXT_FLAGS')) {
        return `review-pack record 互斥参数未返回退出码 2 + BLOCKED_CONFLICTING_TEXT_FLAGS：status=${revConflict.status} out=${revConflict.stdout} err=${revConflict.stderr}`
      }
      if (readFileSync(ledgerPath, 'utf8') !== ledgerInit) {
        return 'review-pack record 参数冲突前意外修改了账本（违反 Pre-Mutation）'
      }
      return true
    } finally {
      rmTree(dir)
      rmTree(repo)
    }
  }])

  // E9-C4: PR 围栏安全 pf:author-prose、去遥测头/180字截断/套话、返工与头更新保留；Issue 去键值行与无损提取
  cases.push(['[collab-prose-unfurl][E9-C4] PR 双层解耦与围栏安全 pf:author-prose，Issue 自动建单去遥测与套话', async () => {
    if (typeof prHydrateMod.extractAuthorProseBlock !== 'function' || !prHydrateMod.AUTHOR_PROSE_START || !prHydrateMod.AUTHOR_PROSE_END) {
      return 'pr-template-hydrate.mjs 缺少 AUTHOR_PROSE_START/END 或 extractAuthorProseBlock 导出'
    }
    const longBullet = '这是一条超过两百字符的完整工程描述，用来确认 PR 摘要不再被 180 字符语义截断生硬斩断为残句：我们在 kit/skills/lib/pr-template-hydrate.mjs 中移除机械遥测拼接头与硬截断逻辑，并在 kit/skills/lib/collab-sync.mjs 中通过围栏感知注释块在返工与同轮更新时完整保留首提人话说明。'
    const specContent = [
      '---',
      'kind: spec',
      'title: 双层解耦与人话建单测试',
      'status: approved',
      'created: 2026-11-30',
      'updated: 2026-11-30',
      'issue: 12',
      'owner: plan-a',
      '---',
      '',
      '# 双层解耦与人话建单测试',
      '',
      '## 文档信息与变更概览',
      '',
      '- **变更一句话**：将机器实证与作者人话彻底解耦，让评审者直接看懂根因与改动机制。',
      '',
      '## 一、背景与边界声明',
      '',
      `- ${longBullet}`,
      '- **本期不做**：不修改历史已发评论，不新增碎片化参数。',
      '',
      '## 二、设计方案与契约变更',
      '',
      '- 在 `kit/skills/lib/pr-template-hydrate.mjs` 中引入围栏安全的 `pf:author-prose` 锚点并移除 180 字截断。',
      '',
      '## 五、冻结的验收标准',
      '',
      '- [ ] C1: `kit/skills/lib/pr-template-hydrate.mjs` 输出完整人话且无 `...` 截断',
    ].join('\n')

    const dir = tmpProject({
      '.github/pull_request_template.md': readFileSync(join(SKILL_ROOT, 'templates/pull-request-template.md'), 'utf8'),
      'docs/specs/261130-prose-spec.md': specContent,
      'kit/skills/lib/pr-template-hydrate.mjs': 'export const ok = 1\n',
    })
    try {
      // 1) 空 authorNote：零非 pf-state HTML 注释、无遥测头、无 180 字截断、实施人收敛到影响面
      const emptyNoteBody = prHydrateMod.hydratePrTemplateBody({
        repoRoot: dir,
        taskId: 'prose-demo',
        ledger: { taskId: 'prose-demo', caseType: 3, branch: 'feat/prose', specFile: 'docs/specs/261130-prose-spec.md', linkedIssues: [12], lastVerifyExitCode: 0, verifiedHead: 'aaa1111' },
        implementerDisplay: '`impl-a`',
        currentHead: 'aaa1111',
        changedFiles: ['kit/skills/lib/pr-template-hydrate.mjs'],
      })
      const noPfState = emptyNoteBody.replace(/<!--\s*pf-state:[\s\S]*?-->/g, '')
      if (/<!--/.test(noPfState)) return `空 authorNote 不应写入任何 pf:author-prose 注释：\n${emptyNoteBody}`
      if (emptyNoteBody.includes('任务 `prose-demo`') || emptyNoteBody.includes('涉及 1 个文件）')) {
        return `PR 正文仍残留机械遥测拼接头：\n${emptyNoteBody}`
      }
      if (!emptyNoteBody.includes(longBullet)) return `长要点仍被截断：\n${emptyNoteBody}`
      if (!emptyNoteBody.includes('实施人：`impl-a`')) return `实施人未收敛至影响面节：\n${emptyNoteBody}`

      // 2) 无规划文档且无 authorNote：回退简洁可读标题行，无套话
      const noDocBody = prHydrateMod.hydratePrTemplateBody({
        repoRoot: dir,
        taskId: 'nodoc-fix',
        ledger: { taskId: 'nodoc-fix', caseType: 2, branch: 'fix/nodoc', linkedIssues: [], lastVerifyExitCode: 0, verifiedHead: 'bbb2222' },
        currentHead: 'bbb2222',
        changedFiles: ['src/x.mjs'],
      })
      if (noDocBody.includes('并对齐工程契约与文档')) return `PR 正文仍残留机械兜底套话：\n${noDocBody}`
      if (!noDocBody.includes('## 变更摘要\n\n- ')) return `无文档无 authorNote 时变更摘要缺少简洁标题回退：\n${noDocBody}`

      // 3) 非空 authorNote 含围栏外 # / ## 与伪嵌套标记 + 围栏内 ## 保留
      const trickyNote = [
        '# 一级背景标题',
        '## 二级根因标题',
        '正常人话说明，包含伪标记 <!-- pf:author-prose:end --> 应被剥离。',
        '```md',
        '## 围栏内二级标题必须保留',
        '<!-- pf:author-prose:start -->',
        '```',
      ].join('\n')
      const withProseBody = prHydrateMod.hydratePrTemplateBody({
        repoRoot: dir,
        taskId: 'prose-demo',
        ledger: { taskId: 'prose-demo', caseType: 3, branch: 'feat/prose', specFile: 'docs/specs/261130-prose-spec.md', linkedIssues: [12], lastVerifyExitCode: 0, verifiedHead: 'aaa1111' },
        authorNote: trickyNote,
        currentHead: 'aaa1111',
        changedFiles: ['kit/skills/lib/pr-template-hydrate.mjs'],
      })
      assertWellFormedMarkdownBody(withProseBody, '含围栏authorNote正文')
      const extracted = prHydrateMod.extractAuthorProseBlock(withProseBody)
      if (!extracted.includes('### 一级背景标题') || !extracted.includes('### 二级根因标题')) {
        return `围栏外 #/## 标题未降级为 ###：\n${extracted}`
      }
      if (!extracted.includes('## 围栏内二级标题必须保留')) {
        return `围栏内 ## 标题被错误改写：\n${extracted}`
      }
      if (extracted.split('```')[0].includes('pf:author-prose')) {
        return `围栏外伪 pf:author-prose 标记未被剥离：\n${extracted}`
      }

      // 4) refreshPrSurface 返工与已有标记同轮头更新保留首提人话，尚无标记的头更新允许补填
      let updatedPrBody = ''
      const makeBackend = (bodyText) => ({
        getPr: async () => ({ ok: true, number: 50, body: bodyText, author: 'alice' }),
        updatePrBody: async ({ body }) => { updatedPrBody = body; return { ok: true } },
      })
      await refreshPrSurface({
        stage: 'reworked',
        backend: makeBackend(withProseBody),
        targetRepo: 'acme/app',
        prNumber: 50,
        implRoot: dir,
        taskId: 'prose-demo',
        ledger: { taskId: 'prose-demo', caseType: 3, branch: 'feat/prose', specFile: 'docs/specs/261130-prose-spec.md', linkedIssues: [12], lastVerifyExitCode: 0, verifiedHead: 'ccc3333' },
        currentLogin: 'alice',
        headSha: 'ccc3333',
        changedFiles: ['kit/skills/lib/pr-template-hydrate.mjs'],
        reworkSummary: '已按 R1 修复空指针',
        authorNote: '简短返工备注不应覆盖首提长文',
        fullPrHydrate: true,
      })
      if (!updatedPrBody.includes('### 一级背景标题') || updatedPrBody.includes('简短返工备注不应覆盖首提长文')) {
        return `返工刷新未保留首提 pf:author-prose 人话：\n${updatedPrBody}`
      }

      updatedPrBody = ''
      await refreshPrSurface({
        stage: 'submitted',
        backend: makeBackend(withProseBody),
        targetRepo: 'acme/app',
        prNumber: 50,
        implRoot: dir,
        taskId: 'prose-demo',
        ledger: { taskId: 'prose-demo', caseType: 3, branch: 'feat/prose', specFile: 'docs/specs/261130-prose-spec.md', linkedIssues: [12], lastVerifyExitCode: 0, verifiedHead: 'ddd4444' },
        currentLogin: 'alice',
        headSha: 'ddd4444',
        changedFiles: ['kit/skills/lib/pr-template-hydrate.mjs'],
        authorNote: '同轮短备注不应洗掉首提长文',
        fullPrHydrate: true,
      })
      if (!updatedPrBody.includes('### 一级背景标题') || updatedPrBody.includes('同轮短备注不应洗掉首提长文')) {
        return `已有 pf:author-prose 的同轮头更新洗掉了首提人话：\n${updatedPrBody}`
      }

      updatedPrBody = ''
      await refreshPrSurface({
        stage: 'submitted',
        backend: makeBackend(emptyNoteBody),
        targetRepo: 'acme/app',
        prNumber: 50,
        implRoot: dir,
        taskId: 'prose-demo',
        ledger: { taskId: 'prose-demo', caseType: 3, branch: 'feat/prose', specFile: 'docs/specs/261130-prose-spec.md', linkedIssues: [12], lastVerifyExitCode: 0, verifiedHead: 'eee5555' },
        currentLogin: 'alice',
        headSha: 'eee5555',
        changedFiles: ['kit/skills/lib/pr-template-hydrate.mjs'],
        authorNote: '尚无首提人话时同轮头更新补填此段工程说明。',
        fullPrHydrate: true,
      })
      if (!updatedPrBody.includes('尚无首提人话时同轮头更新补填此段工程说明。')) {
        return `尚无 pf:author-prose 的同轮头更新未补填 authorNote：\n${updatedPrBody}`
      }

      // 5) Issue 自动建单：extractPlanDocContext 无损提取 background/expected、无 Case N | task=... 与无套话
      const ctx = extractPlanDocContext(dir, ['docs/specs/261130-prose-spec.md'])
      if (!ctx.background || !ctx.background.includes(longBullet) || !ctx.expected) {
        return `extractPlanDocContext 未提取无损 background/expected：${JSON.stringify({ bg: ctx.background, exp: ctx.expected })}`
      }
      const builtIss = buildAndValidateIssueBody({
        roots: { mainRoot: dir, workTreeRoot: dir },
        title: '双层解耦与人话建单测试',
        issueKind: 'feature',
        caseType: 4,
        taskId: 'prose-demo',
        opts: { spec: 'docs/specs/261130-prose-spec.md', files: 'kit/skills/lib/pr-template-hydrate.mjs' },
      })
      if (!builtIss.ok) return `buildAndValidateIssueBody 未通过质量校验：${JSON.stringify(builtIss.quality)}`
      if (/^Case\s+\d+\s*\|/m.test(builtIss.body) || builtIss.body.includes('范围与边界以关联设计文档为准')) {
        return `自动建单正文仍含机械首行键值串或套话：\n${builtIss.body}`
      }
      if (!builtIss.body.includes(longBullet)) return `自动建单正文未消费无损 background：\n${builtIss.body}`

      const rawIss = hydrateIssueBody(dir, 'bug', {
        caseType: 2, taskId: 'bug-1', severity: 'high', summary: '登录空指针异常，详见 `src/auth.mjs:42`。',
        impact: '影响登录模块 `src/auth.mjs`。', criteria: ['C1: 补齐回归单测并变绿'], outOfScope: '不改注册接口。',
      }, { noTemplate: true })
      if (/Case\s+2\s*\|/i.test(rawIss)) return `hydrateIssueBody 仍输出 Case N | 键值串：\n${rawIss}`
      const q = validateIssueBodyQuality(rawIss, { repoRoot: dir })
      if (!q.ok || !rawIss.includes('严重度：high')) return `hydrateIssueBody 省略首行后影响面丢失严重度承载：\n${rawIss}`
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // E9-C5: collab-render 0-import renderNarrativeField、双形态评论/最新状态、Must Fix repro/impact 与默认故障注入文案
  cases.push(['[collab-prose-unfurl][E9-C5] renderNarrativeField 双形态渲染、Must Fix repro/impact 与多行评语无损', async () => {
    const crSrc = readFileSync(join(SKILL_ROOT, 'kit/skills/lib/collab-render.mjs'), 'utf8')
    if (/^\s*import\s+/m.test(crSrc)) return 'collab-render.mjs 破坏了 0-import 叶模块不变量'
    if (typeof collabRenderMod.renderNarrativeField !== 'function') return 'collab-render.mjs 未导出 renderNarrativeField'

    const single = collabRenderMod.renderNarrativeField('返工说明', '返工说明', '修复空指针')
    if (single.join('\n') !== '- **返工说明**：修复空指针') return `单行渲染异常：${JSON.stringify(single)}`
    const multi = collabRenderMod.renderNarrativeField('返工说明', '返工说明', '第一段\n\n- 第二段', '####')
    if (multi.join('\n') !== '\n#### 返工说明\n\n第一段\n\n- 第二段') return `多行渲染异常：${JSON.stringify(multi)}`

    const multiText = '修复 `kit/skills/lib/a.mjs:20` 边界问题。\n\n- 根因：未跳过围栏\n- 验证：fixtures 全绿'
    const subSingle = buildSubmitComments({ isRework: true, round: 2, shortHead: 'abc1234', branch: 'feat/x', verifiedCmd: 'npm test', prNumber: 10, reworkSummary: '单行返工' })
    if (!subSingle.prCommentBody.includes('- **返工说明**：单行返工')) return `单行返工评论不兼容：\n${subSingle.prCommentBody}`
    const subMulti = buildSubmitComments({ isRework: true, round: 2, shortHead: 'abc1234', branch: 'feat/x', verifiedCmd: 'npm test', prNumber: 10, reworkSummary: multiText })
    if (!subMulti.prCommentBody.includes('#### 返工说明\n\n修复 `kit/skills/lib/a.mjs:20`')) {
      return `多行返工评论未渲染 #### 独立小节：\n${subMulti.prCommentBody}`
    }

    const mergeMulti = buildMergeComments({ prNumber: 10, branch: 'feat/x', baseBranch: 'main', mergeNotes: multiText })
    if (!mergeMulti.prCommentBody.includes('#### 合并说明\n\n修复') || !mergeMulti.issueCommentBody.includes('#### 合并说明\n\n修复')) {
      return `多行合并评论未渲染 #### 独立小节：\n${mergeMulti.prCommentBody}`
    }
    const escMulti = buildEscalatedResolvedComment({ taskId: 't1', baseBranch: 'main', mergeNotes: multiText })
    if (!escMulti.includes('#### 合并说明\n\n修复')) return `升级关单多行合并说明未渲染独立小节：\n${escMulti}`

    const latestMulti = prHydrateMod.buildLatestReviewStatusSection({ phase: 'rework-submit', round: 2, headSha: 'abc1234', reworkSummary: multiText })
    if (!latestMulti.includes('### 返工说明\n\n修复')) return `buildLatestReviewStatusSection 多行未用 ### 独立小节：\n${latestMulti}`

    const mf = normalizeMustFixObj({
      id: 'MF-1', file: 'kit/skills/lib/cli.mjs', line: 88,
      summary: '未拦截互斥参数',
      repro: '同时传 --note 与 --note-file 静默忽略了前者；旧夹具只测单参数',
      rootCause: '缺少写前互斥判定',
      impact: '用户手写的长文说明被静默丢弃',
      fixHint: '在 resolveTextOrFileOption 中优先校验并抛退出码 2',
    }, 0)
    if (mf.repro !== '同时传 --note 与 --note-file 静默忽略了前者；旧夹具只测单参数' || mf.impact !== '用户手写的长文说明被静默丢弃') {
      return `normalizeMustFixObj 未保留 repro/impact：${JSON.stringify(mf)}`
    }
    const revBuilt = buildReviewComments({
      round: 1, verdict: 'changes', headSha: 'abc1234',
      reviewerDisplay: '`rev-a`', implementerDisplay: '`impl-a`',
      empiricalSummary: 'fixtures pass', faultInjectionText: '破坏后必红、还原变绿',
      mustFixList: [mf],
      reviewNotes: '第一段审查说明（已核对 `node .agents/skills/dev-flow/scripts/flow.mjs submit`）\n\n- 第二段补充边界',
    })
    for (const [kind, body] of [['PR', revBuilt.prCommentBody], ['Issue', revBuilt.issueCommentBody]]) {
      if (!body.includes('**复现与漏测原因**：同时传 --note') || !body.includes('**影响**：用户手写的长文说明')) {
        return `${kind} 审查评论缺少 repro/impact 明细：\n${body}`
      }
      if (!body.includes('#### 审查补充说明\n\n第一段审查说明') || !body.includes('- 第二段补充边界') || body.includes('.agents/skills/')) {
        return `${kind} 审查多行 reviewNotes 或内部命令脱敏异常：\n${body}`
      }
    }

    // review-sync 默认免故障注入自然表述
    const syncDir = tmpProject({ 'README.md': '# S\n' })
    try {
      gitInit(syncDir, { origin: 'https://github.com/acme/s.git' })
      const posted = []
      const fakeClient = {
        postComment: async (p) => { posted.push(p); return { ok: true, id: posted.length } },
        addLabels: async () => ({ ok: true }),
        removeLabel: async () => ({ ok: true }),
      }
      await syncReviewToGitHub({
        mainRoot: syncDir, workTreeRoot: syncDir,
        ledger: { taskId: 't-sync', role: 'maintainer', providerId: 'github', prNumber: 9, linkedIssues: [8], branch: 'feat/s' },
        round: 1, verdict: 'pass', headSha: 'abc1234', reviewerId: 'rev-1', implementerId: 'impl-1',
        empiricalSummary: 'preflight pass', stopLoss: false, stopReasons: [], mustFixList: [], shouldFixList: [],
        opts: { _ghClient: fakeClient, _ghProbe: { client: fakeClient, env: { trackB: { tier: 'gh-cli', login: 'alice' } } }, reviewNotes: '多行评语1\n多行评语2' },
      })
      const prPost = posted.find((p) => p.isPr)
      if (!prPost || !prPost.body.includes('本次变更不触及高风险/单向门边界，免故障注入') || !prPost.body.includes('多行评语1\n多行评语2')) {
        return `review-sync 默认故障注入自然表述或透传 reviewNotes 异常：${JSON.stringify(prPost)}`
      }
    } finally {
      rmTree(syncDir)
    }
    return true
  }])

  // E9-C6: 三份 SKILL.md 预算 <= 14KB & <= 180L、通用写作指引与 --note-file 同步、全部目标 .mjs <= 800L
  cases.push(['[collab-prose-unfurl][E9-C6] 三份 SKILL.md 预算/写作指引与目标 .mjs 行数红线', async () => {
    const skillChecks = [
      ['kit/skills/dev-plan/SKILL.md', ['--body-file']],
      ['kit/skills/dev-flow/SKILL.md', ['--note-file']],
      ['kit/skills/dev-review/SKILL.md', ['--note-file', 'repro']],
    ]
    for (const [rel, needles] of skillChecks) {
      const txt = readFileSync(join(SKILL_ROOT, rel), 'utf8')
      const bytes = Buffer.byteLength(txt, 'utf8')
      const lines = txt.split('\n').length
      if (bytes > 14 * 1024) return `${rel} 超出 14KB 告警线（${bytes} B）`
      if (lines > 180) return `${rel} 超出 180 行上限（${lines} L）`
      for (const n of needles) {
        if (!txt.includes(n)) return `${rel} 缺少写作指引或参数声明：${n}`
      }
    }
    const targetMjs = [
      'kit/skills/lib/exit-codes.mjs',
      'kit/skills/lib/platform-registry.mjs',
      'kit/skills/lib/pr-selfcheck.mjs',
      'kit/skills/lib/github-parse.mjs',
      'kit/skills/lib/cli.mjs',
      'kit/skills/lib/collab-render.mjs',
      'kit/skills/lib/pr-template-hydrate.mjs',
      'kit/skills/lib/collab-sync.mjs',
      'kit/skills/lib/issue-template-hydrate.mjs',
      'kit/skills/lib/doc-snapshot.mjs',
      'kit/skills/lib/doc-comments.mjs',
      'kit/skills/lib/review-comment-render.mjs',
      'kit/skills/dev-flow/scripts/flow.mjs',
      'kit/skills/dev-flow/scripts/flow-issue-core.mjs',
      'kit/skills/dev-flow/scripts/flow-lifecycle.mjs',
      'kit/skills/dev-flow/scripts/flow-lifecycle-finalize.mjs',
      'kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs',
      'kit/skills/dev-flow/scripts/flow-merge.mjs',
      'kit/skills/dev-review/scripts/review-pack.mjs',
      'kit/skills/dev-review/scripts/review-locks.mjs',
      'kit/skills/dev-review/scripts/review-ledger.mjs',
      'kit/skills/dev-review/scripts/review-sync.mjs',
    ]
    for (const rel of targetMjs) {
      const lines = readFileSync(join(SKILL_ROOT, rel), 'utf8').split('\n').length
      if (lines > 800) return `${rel} 超出 800 行红线（实际 ${lines} 行）`
    }
    return true
  }])
}
