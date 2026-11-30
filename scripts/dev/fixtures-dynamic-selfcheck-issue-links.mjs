/**
 * fixtures-dynamic-selfcheck-issue-links.mjs —— PR 动态场景自查与跨平台富链接工单关联正反双向行为断言（E8 C1–C6）。
 *
 * 自动被 `scripts/dev/fixtures.mjs` 发现并注册为 `--domain dynamic-selfcheck-issue-links`。
 */

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import {
  buildClaimComments,
  buildMergeComments,
  buildSubmitComments,
} from '../../kit/skills/lib/doc-comments.mjs'
import { parseBodyRelations } from '../../kit/skills/lib/github-parse.mjs'
import { createLocalIssue } from '../../kit/skills/lib/local-issues.mjs'
import { assertWellFormedMarkdownBody } from '../../kit/skills/lib/markdown-scan.mjs'
import { buildIssueWebUrl } from '../../kit/skills/lib/platform-registry.mjs'
import { buildIssueWebUrl as platformBuildIssueWebUrl } from '../../kit/skills/lib/platform.mjs'
import { buildIssueWebUrl as engineBuildIssueWebUrl } from '../lib/platform/index.mjs'
import {
  checklistItemKey,
  formatRichIssueRef,
  formatRichIssueRefList,
  mergeSelfCheckSection,
  probeRepoSelfCheckCapabilities,
  sanitizeRichIssueTitle,
} from '../../kit/skills/lib/pr-selfcheck.mjs'
import {
  hydratePrTemplateBody,
  mergeRefreshedPrBody,
} from '../../kit/skills/lib/pr-template-hydrate.mjs'
import { renderReviewSection } from '../../kit/skills/lib/review-comment-render.mjs'
import { RemoteApiBackend } from '../../kit/skills/lib/task-backend.mjs'
import { buildTargetRepoContext } from '../../kit/skills/dev-flow/scripts/flow-context.mjs'
import { SKILL_ROOT, gitInit, rmTree, tmpProject } from './fixtures-helpers.mjs'

export function registerDynamicSelfcheckIssueLinksCases(cases) {
  // E8-C1: 叶模块边界、无环依赖、零硬编码与 <=800 行预算
  cases.push(['[dynamic-selfcheck-issue-links][E8-C1] pr-selfcheck 叶模块边界、无环与 800 行预算', async () => {
    const lineBudgetFiles = [
      'kit/skills/lib/pr-selfcheck.mjs',
      'kit/skills/lib/pr-template-hydrate.mjs',
      'kit/skills/lib/platform-registry.mjs',
      'kit/skills/lib/platform.mjs',
      'scripts/lib/platform/index.mjs',
      'kit/skills/dev-flow/scripts/flow-lifecycle.mjs',
    ]
    for (const rel of lineBudgetFiles) {
      const lines = readFileSync(join(SKILL_ROOT, rel), 'utf8').split('\n').length
      if (lines > 800) return `${rel} 超出 800 行红线（实际 ${lines} 行）`
    }
    const scSrc = readFileSync(join(SKILL_ROOT, 'kit/skills/lib/pr-selfcheck.mjs'), 'utf8')
    if (/from\s+['"]\.\/(?:local-issues|doc-comments|pr-template-hydrate)\.mjs['"]/.test(scSrc)) {
      return 'pr-selfcheck.mjs 违规导入成环模块'
    }
    if (/project-forge|scripts\/dev\/preflight\.mjs/.test(scSrc)) {
      return 'pr-selfcheck.mjs 包含 project-forge 专有硬编码'
    }
    if (platformBuildIssueWebUrl !== buildIssueWebUrl || engineBuildIssueWebUrl !== buildIssueWebUrl) {
      return 'platform.mjs 或 scripts/lib/platform/index.mjs 未单源重导出 buildIssueWebUrl'
    }
    return true
  }])

  // E8-C2: 目标仓能力探测、纯文档不适用、复合条款安全优先守卫、Case 2 与无模板兜底自查
  cases.push(['[dynamic-selfcheck-issue-links][E8-C2] 目标仓能力探测、纯文档不适用、复合条款安全守卫与无模板兜底自查', async () => {
    const rawTpl = readFileSync(join(SKILL_ROOT, 'templates/pull-request-template.md'), 'utf8')
    const dir = tmpProject({
      'README.md': '# Demo\n',
      'AGENTS.md': [
        '# Demo',
        '## Dev Profile',
        '```yaml',
        'quick-test: none',
        'full-test: none',
        'smoke-verify: none',
        'merge-gate: none',
        '```',
      ].join('\n'),
      '.github/pull_request_template.md': [
        rawTpl,
        '- [ ] 已同步双语 README（README.md 与 README.en.md）',
        '- [ ] 已更新 `CHANGELOG.md`',
        '- [ ] 新增逻辑已补单元测试与回归测试',
      ].join('\n'),
    })
    const bareDir = tmpProject({
      'src/app.js': 'export const ok = 1\n',
    })
    try {
      const caps = probeRepoSelfCheckCapabilities(dir)
      if (!caps.hasReadme || caps.hasBilingualReadme || caps.hasTdd || caps.hasChangelog || !caps.smokeExplicitNone || caps.hasTestSuiteConfigured) {
        return `probeRepoSelfCheckCapabilities 探测失真：${JSON.stringify(caps)}`
      }

      // 反面安全守卫：纯文档 PR 但 hasNoSecrets=false（未验证），复合安全条款绝不可被误勾 [x]
      const unverifiedDocsBody = hydratePrTemplateBody({
        repoRoot: dir,
        taskId: 'docs-unverified',
        ledger: { taskId: 'docs-unverified', caseType: 3, branch: 'docs/x', linkedIssues: [], lastVerifyExitCode: 1, verifiedHead: 'old' },
        policy: { riskTier: 'low', highRiskHits: [], oneWayBoundaryHits: [], visualFilesChanged: [] },
        currentHead: 'abc1234',
        changedFiles: ['README.md'],
      })
      if (!unverifiedDocsBody.includes('- [ ] 新增判定逻辑已补正反双向用例，无硬编码本机路径或凭据')) {
        return `isDocsOnlyChange && !hasNoSecrets 绕过了安全凭据核验误勾复合条款：\n${unverifiedDocsBody}`
      }
      if (!unverifiedDocsBody.includes('- [x] 新增逻辑已补单元测试与回归测试（本次纯文档改动，不适用）')) {
        return `纯文档改动未将纯单测条款标为不适用：\n${unverifiedDocsBody}`
      }
      if (!unverifiedDocsBody.includes('- [x] 已同步双语 README（README.md 与 README.en.md）（当前仓库无双语 README，不适用）')) {
        return `单 README 仓未将双语 README 条款标为不适用：\n${unverifiedDocsBody}`
      }
      if (!unverifiedDocsBody.includes('- [x] 已更新 `CHANGELOG.md`（当前仓库无对应文档文件，不适用）')) {
        return `无 CHANGELOG 仓未将 CHANGELOG 条款标为不适用：\n${unverifiedDocsBody}`
      }

      // 正面：纯文档 + 验证通过（hasNoSecrets=true）-> 复合安全条款显式注明用例不适用且静态卫生 0 阻塞
      const verifiedDocsBody = hydratePrTemplateBody({
        repoRoot: dir,
        taskId: 'docs-ok',
        ledger: { taskId: 'docs-ok', caseType: 2, branch: 'docs/ok', linkedIssues: [], lastVerifyExitCode: 0, verifiedHead: 'abc1234' },
        policy: { riskTier: 'low', highRiskHits: [], oneWayBoundaryHits: [], visualFilesChanged: [] },
        currentHead: 'abc1234',
        changedFiles: ['docs/guide.md'],
      })
      if (!verifiedDocsBody.includes('- [x] 新增判定逻辑已补正反双向用例，无硬编码本机路径或凭据（本次纯文档改动用例不适用；静态卫生校验 0 阻塞）')) {
        return `纯文档验证通过后复合安全条款未按预期标注：\n${verifiedDocsBody}`
      }
      if (!verifiedDocsBody.includes('Case 2 无规划文档归档，不适用')) {
        return `Case 2 未将归档条款标为不适用：\n${verifiedDocsBody}`
      }

      // 反面多文档并列条款守卫：仓库缺 TDD 但有 README/AGENTS，未改文档的 Case 3 严禁误判无对应文档
      const multiDocGuardBody = hydratePrTemplateBody({
        repoRoot: dir,
        taskId: 'code-case3',
        ledger: { taskId: 'code-case3', caseType: 3, branch: 'feat/code', linkedIssues: [], lastVerifyExitCode: 0, verifiedHead: 'abc1234', finalized: false },
        policy: { riskTier: 'medium', highRiskHits: [], oneWayBoundaryHits: [] },
        currentHead: 'abc1234',
        changedFiles: ['src/app.js'],
      })
      if (multiDocGuardBody.includes('导出、CLI 或用户可见行为变更已同步 `docs/TDD.md` / `README` / `AGENTS.md`（当前仓库无对应文档文件')) {
        return `多文档并列条款存在 README/AGENTS 时被误判为无对应文档：\n${multiDocGuardBody}`
      }

      // 正面：Case 2 非契约代码改动标注文档同步不适用
      const case2Body = hydratePrTemplateBody({
        repoRoot: dir,
        taskId: 'fix-case2',
        ledger: { taskId: 'fix-case2', caseType: 2, branch: 'fix/bug', linkedIssues: [], lastVerifyExitCode: 0, verifiedHead: 'abc1234' },
        policy: { riskTier: 'medium', highRiskHits: [], oneWayBoundaryHits: [] },
        currentHead: 'abc1234',
        changedFiles: ['src/bug.js'],
      })
      if (!case2Body.includes('Case 2 局部改动不改对外契约，不适用')) {
        return `Case 2 未将非契约文档同步项标为不适用：\n${case2Body}`
      }

      // 正面：无 PR 模板仓兜底正文输出按场景裁剪的 ## 自查
      const fallbackBody = hydratePrTemplateBody({
        repoRoot: bareDir,
        taskId: 'bare-no-tpl',
        ledger: { taskId: 'bare-no-tpl', caseType: 2, branch: 'fix/bare', linkedIssues: [], lastVerifyExitCode: 0, verifiedHead: 'def5678' },
        policy: { riskTier: 'high', faultInjectionRequired: true, visualCheckRequired: true, visualFilesChanged: ['src/panel.html'], oneWayBoundaryHits: ['db/migrations/001.sql'] },
        currentHead: 'def5678',
        changedFiles: ['src/panel.html', 'db/migrations/001.sql'],
      })
      if (!fallbackBody.includes('## 自查') || !fallbackBody.includes('UI 交互与浅深色真浏览器实证')
        || !fallbackBody.includes('高风险两阶段故障注入（待独立审查执行并自动回勾）') || !fallbackBody.includes('单向门（one-way）兼容与回滚方案自查')) {
        return `无模板兜底正文缺少场景裁剪 ## 自查 或三轴动态条目：\n${fallbackBody}`
      }
      if (fallbackBody.includes('待补充')) {
        return `兜底自查附注违规包含敏感占位词「待补充」：\n${fallbackBody}`
      }
      return true
    } finally {
      rmTree(dir)
      rmTree(bareDir)
    }
  }])

  // E8-C3: 三轴动态自查四态/豁免、棕地自定义保留、围栏感知合并与多轮 0 重复追加
  cases.push(['[dynamic-selfcheck-issue-links][E8-C3] 三轴动态自查、棕地自定义保留与围栏感知多轮幂等合并', async () => {
    const dir = tmpProject({
      'AGENTS.md': '# App\n## Dev Profile\n```yaml\nsmoke-verify: none\nfull-test: none\nquick-test: none\nmerge-gate: none\n```\n',
      '.github/pull_request_template.md': [
        '# PR',
        '## 变更摘要',
        '## 关联 Issue 与文档',
        '## 验证证据',
        '## 自查',
        '- [ ] 已通过测试验证',
        '- [x] 团队手工已勾选业务项',
        '- [ ] 财务合规复核（自定义业务项）',
        '```md',
        '- [ ] 围栏内示例复选框（绝不可改动或重复）',
        '```',
      ].join('\n'),
    })
    try {
      // 1) policy.visualFilesChanged 合并（顶层 visualFilesChanged 为空也触发视觉四态）+ 故障注入无测试豁免 + 单向门待核
      const round1 = hydratePrTemplateBody({
        repoRoot: dir,
        taskId: 'axes-r1',
        ledger: { taskId: 'axes-r1', caseType: 4, branch: 'feat/ui', linkedIssues: [], lastVerifyExitCode: 0, verifiedHead: '111aaaa', doorType: 'one-way' },
        policy: { riskTier: 'high', visualCheckRequired: true, faultInjectionRequired: true, visualFilesChanged: ['web/view.css'], oneWayBoundaryHits: ['package-lock.json'] },
        evidence: { gates: { full: { cmd: 'npm test', exitCode: 0, durationMs: 10 } }, visual: { blockedReason: '当前无头容器缺失图形渲染依赖（Linux CI 环境）' } },
        currentHead: '111aaaa',
        changedFiles: ['web/view.css', 'package-lock.json'],
      })
      if (!round1.includes('- [ ] UI 交互与浅深色真浏览器实证（视觉实证阻塞：')) {
        return `视觉阻塞态未合并 policy.visualFilesChanged 或前缀不匹配：\n${round1}`
      }
      if (!round1.includes('- [x] 高风险两阶段故障注入（故障注入不适用：')) {
        return `smoke-verify:none 无测试仓未将故障注入标为不适用：\n${round1}`
      }
      if (!round1.includes('- [ ] 单向门（one-way）兼容与回滚方案自查（单向门待核：')) {
        return `单向门未载明回滚方案时应为单向门待核：\n${round1}`
      }
      if (!round1.includes('- [x] 团队手工已勾选业务项') || !round1.includes('- [ ] 财务合规复核（自定义业务项）')
        || !round1.includes('- [ ] 围栏内示例复选框（绝不可改动或重复）')) {
        return `棕地人工已勾、自定义项或围栏内复选框遭到破坏：\n${round1}`
      }
      if (round1.includes('待补充')) {
        return `动态自查正文违规包含「待补充」：\n${round1}`
      }

      // 2) 模拟人类勾选自定义业务项 + Round 2 补齐附件与故障注入已完成 + 回滚文档，多轮合并 0 重复
      const humanEdited = round1.replace('- [ ] 财务合规复核（自定义业务项）', '- [x] 财务合规复核（自定义业务项）')
      const round2Fresh = hydratePrTemplateBody({
        repoRoot: dir,
        taskId: 'axes-r1',
        ledger: {
          taskId: 'axes-r1', caseType: 4, branch: 'feat/ui', linkedIssues: [], lastVerifyExitCode: 0, verifiedHead: '222bbbb',
          doorType: 'one-way', rollbackVerified: true, faultRecord: { restoredAt: '2026-11-30T03:00:00Z' },
        },
        policy: { riskTier: 'high', visualCheckRequired: true, faultInjectionRequired: true, visualFilesChanged: ['web/view.css'], oneWayBoundaryHits: ['package-lock.json'], smokeExplicitNone: false },
        profile: { hasDevProfile: true, fullTest: 'npm test', explicitNone: new Set() },
        evidence: { gates: { full: { cmd: 'npm test', exitCode: 0, durationMs: 10 } }, artifacts: [{ relPath: 'shots/after.png', stage: 'after', bytes: 1024, sha256Prefix: 'abcdef123456' }] },
        currentHead: '222bbbb',
        changedFiles: ['web/view.css', 'package-lock.json'],
      })
      const merged2 = mergeRefreshedPrBody(humanEdited, round2Fresh)
      const merged3 = mergeRefreshedPrBody(merged2.body, round2Fresh)
      if (!merged2.changed || merged3.changed) {
        return `多轮合并幂等性异常：round2.changed=${merged2.changed}, round3.changed=${merged3.changed}`
      }
      const uiCount = (merged2.body.match(/UI 交互与浅深色真浏览器实证/g) ?? []).length
      const fiCount = (merged2.body.match(/高风险两阶段故障注入（/g) ?? []).length
      const owCount = (merged2.body.match(/单向门（one-way）兼容与回滚方案自查/g) ?? []).length
      const fenceCount = (merged2.body.match(/围栏内示例复选框/g) ?? []).length
      if (uiCount !== 1 || fiCount !== 1 || owCount !== 1 || fenceCount !== 1) {
        return `多轮刷新出现重复追加：ui=${uiCount}, fi=${fiCount}, ow=${owCount}, fence=${fenceCount}\n${merged2.body}`
      }
      if (!merged2.body.includes('- [x] 财务合规复核（自定义业务项）')
        || !merged2.body.includes('视觉实证已附：')
        || !merged2.body.includes('独立审查已验证必红并干净还原 @')
        || !merged2.body.includes('单向门已核：')) {
        return `多轮刷新后人工勾选或最新三轴实证态丢失：\n${merged2.body}`
      }

      // 3) 独立验证 mergeSelfCheckSection 跳过围栏且正确剥离无嵌套系统附注
      const scMerged = mergeSelfCheckSection(
        '## 自查\n- [ ] UI 交互与浅深色真浏览器实证（视觉实证阻塞：旧原因）\n```md\n- [ ] 围栏伪项\n```',
        '## 自查\n- [x] UI 交互与浅深色真浏览器实证（视觉实证已录：浅深色对比正常）\n```md\n- [ ] 围栏伪项\n```',
      )
      if ((scMerged.match(/围栏伪项/g) ?? []).length !== 1 || (scMerged.match(/UI 交互与浅深色真浏览器实证/g) ?? []).length !== 1) {
        return `mergeSelfCheckSection 围栏感知或附注去重失败：\n${scMerged}`
      }
      const keyParsed = checklistItemKey('- [ ] 单向门（one-way）兼容与回滚方案自查（单向门待核：需补充方案）')
      if (!keyParsed || keyParsed.label !== '单向门（one-way）兼容与回滚方案自查') {
        return `checklistItemKey 未保留内嵌括号标签或剥离系统附注失败：${JSON.stringify(keyParsed)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // E8-C4: 5 平台 Web URL、自建 GitLab/SSH 端口隔离、Gitee ident 降级、E3 脏标题清洗与 parseBodyRelations
  cases.push(['[dynamic-selfcheck-issue-links][E8-C4] 5 平台 URL、自建路径与 SSH 端口隔离、Gitee ident、E3 脏标题与关单解析', async () => {
    const ghUrl = buildIssueWebUrl({ providerId: 'github', repoSlug: 'acme/app', number: 284 })
    if (ghUrl !== 'https://github.com/acme/app/issues/284') return `GitHub URL 错误：${ghUrl}`

    const glOfficial = buildIssueWebUrl({ providerId: 'gitlab', repoSlug: 'group/sub/repo', number: 42 })
    if (glOfficial !== 'https://gitlab.com/group/sub/repo/-/issues/42') return `官方 GitLab URL 错误：${glOfficial}`

    const glSelfHosted = buildIssueWebUrl({
      providerId: 'gitlab', repoSlug: 'group/sub/repo', number: 42,
      host: 'git.corp.example', targetUrl: 'ssh://git@git.corp.example:2222/group/sub/repo.git', port: '2222',
    })
    if (glSelfHosted !== 'https://git.corp.example/group/sub/repo/issues/42') {
      return `自建 GitLab 路径或 SSH 端口隔离失败：${glSelfHosted}`
    }

    const gcUrl = buildIssueWebUrl({ providerId: 'gitcode', repoSlug: 'org/sub/repo', number: 9 })
    if (gcUrl !== 'https://gitcode.com/org/sub/repo/issues/9') return `GitCode URL 错误：${gcUrl}`

    const giteaLan = buildIssueWebUrl({
      providerId: 'gitea', repoSlug: 'team/repo', number: 7,
      targetUrl: 'http://192.168.1.20:3000/team/repo.git',
    })
    if (giteaLan !== 'http://192.168.1.20:3000/team/repo/issues/7') return `Gitea LAN HTTP 端口保留失败：${giteaLan}`

    const giteeWithIdent = buildIssueWebUrl({ providerId: 'gitee', repoSlug: 'org/repo', number: 12, ident: 'I9ABC1' })
    if (giteeWithIdent !== 'https://gitee.com/org/repo/issues/I9ABC1') return `Gitee ident URL 错误：${giteeWithIdent}`

    const giteeNoIdent = buildIssueWebUrl({ providerId: 'gitee', repoSlug: 'org/repo', number: 12 })
    if (giteeNoIdent !== null) return `Gitee 缺 ident 与 explicitUrl 应返回 null 防 404，实际：${giteeNoIdent}`

    const localExplicitIgnored = buildIssueWebUrl({ providerId: 'generic-git', repoSlug: 'local/repo', number: 5, explicitUrl: 'local-issue://5' })
    if (localExplicitIgnored !== null) return `local-issue:// 不应作为 Web URL 返回：${localExplicitIgnored}`

    const explicitEncoded = buildIssueWebUrl({ explicitUrl: 'https://example.com/a/b/issues/1?q=(x y)' })
    if (explicitEncoded !== 'https://example.com/a/b/issues/1?q=%28x%20y%29') return `explicitUrl 编码异常：${explicitEncoded}`

    // Gitee ident 跨仓回退 ||（避免 defaultFormatIssueRef 返回 '' 漏拼）
    const giteeCrossRef = formatRichIssueRef({
      number: null, ident: 'I9ABC1', title: '跨仓工单', providerId: 'gitee',
      repoSlug: 'org/repo', crossRepoSlug: 'upstream-org/repo', keyword: 'Fixes',
    })
    if (giteeCrossRef !== 'Fixes upstream-org/repo#I9ABC1 — [跨仓工单](https://gitee.com/upstream-org/repo/issues/I9ABC1)') {
      return `Gitee ident 跨仓回退格式异常：${giteeCrossRef}`
    }

    // Gitee 无 ident 优雅降级为带标题无 URL
    const giteeFallbackRef = formatRichIssueRef({
      number: 12, title: '无 ident 工单', providerId: 'gitee', repoSlug: 'org/repo', keyword: 'Fixes',
    })
    if (giteeFallbackRef !== 'Fixes #12（无 ident 工单）') return `Gitee 无 ident 降级异常：${giteeFallbackRef}`

    // E3 脏标题防护：短串孤立反引号、宿主机路径、控制字符、HTML 注释/details/标题/方括号
    const home = homedir()
    const dirtyTitle = `修复 \`parse 崩溃\x07 <!-- cmt --> <details><summary>s</summary> ## 折叠 [tag] | a\\nb ${home}/secret.txt /Users/alice/work/x.js`
    const cleaned = sanitizeRichIssueTitle(dirtyTitle)
    if (!cleaned || cleaned.includes('<!--') || cleaned.includes('<details>') || cleaned.includes('[') || cleaned.includes('|') || cleaned.includes(home)) {
      return `E3 脏标题清洗不彻底：${cleaned}`
    }
    const renderedDirtyLine = formatRichIssueRef({
      number: 99, title: dirtyTitle, providerId: 'github', repoSlug: 'acme/app', keyword: 'Fixes',
    })
    assertWellFormedMarkdownBody(`## 关联 Issue 与文档\n\n${renderedDirtyLine}\n`, 'E3脏标题校验')

    const shortBacktick = sanitizeRichIssueTitle('短串 `孤立反引号')
    assertWellFormedMarkdownBody(`Fixes #1 — [${shortBacktick}](https://github.com/acme/app/issues/1)\n`, '短串反引号校验')

    // parseBodyRelations：支持含 . 与多段群组 slug，且严禁提取富链接展示标题内的 #M
    const rels = parseBodyRelations([
      'Fixes my.org/my.repo#279 — [修复 #999 误提问题](https://github.com/my.org/my.repo/issues/279)',
      'Fixes group/sub.team/my.repo#42（关联 #888）',
      'Part of #10 — [总控 #777](https://github.com/acme/app/issues/10)',
      'Fixes #5. Fixes #6; refs #7',
    ].join('\n'))
    if (rels.fixes.join(',') !== '279,42,5,6' || rels.partOf.join(',') !== '10' || rels.refs.join(',') !== '7') {
      return `parseBodyRelations 含点号 slug 或展示标题隔离失败：${JSON.stringify(rels)}`
    }
    return true
  }])

  // E8-C5: PR 正文、四类评论单源复用、Fork 跨仓、local-only 回退与上游透传
  cases.push(['[dynamic-selfcheck-issue-links][E8-C5] PR 正文与全阶段评论富链接单源复用、多段 slug 去重与上游透传', async () => {
    const dir = tmpProject({
      'README.md': '# LocalRepo\n',
      '.github/pull_request_template.md': readFileSync(join(SKILL_ROOT, 'templates/pull-request-template.md'), 'utf8'),
    })
    try {
      gitInit(dir)
      const created = await createLocalIssue({ mainRoot: dir, title: '本地离线工单标题', body: 'desc' })
      if (!created.ok) return `创建本地工单失败：${JSON.stringify(created)}`

      // 1) local-only 经 getLocalIssue 回调取标题并优雅降级无 URL
      const localBody = hydratePrTemplateBody({
        repoRoot: dir,
        taskId: 'local-t1',
        ledger: { taskId: 'local-t1', role: 'local-only', caseType: 2, branch: 'fix/l', linkedIssues: [created.number], lastVerifyExitCode: 0, verifiedHead: 'aaa1111' },
        currentHead: 'aaa1111',
        changedFiles: ['README.md'],
      })
      if (!localBody.includes(`Fixes #${created.number}（本地离线工单标题）`)) {
        return `local-only 未从本地工单解析标题并降级：\n${localBody}`
      }

      // 2) Fork 跨仓 + 含点号多段 slug 去重 rawBody 富链接（GitHub unfurlsBareIssueUrl 输出裸上游 URL，非 unfurl 远端保持富链接）
      const forkBody = hydratePrTemplateBody({
        repoRoot: dir,
        taskId: 'fork-t2',
        ledger: {
          taskId: 'fork-t2', role: 'contributor-fork', caseType: 3, branch: 'feat/fork',
          linkedIssues: [279], lastVerifyExitCode: 0, verifiedHead: 'bbb2222',
          issueContext: [{ number: 279, title: '跨仓富链接标题', url: 'https://github.com/my.org/my.repo/issues/279' }],
        },
        remoteTarget: {
          providerId: 'github', originFull: 'me/my.repo', upstreamFull: 'my.org/my.repo',
          repoSlug: 'my.org/my.repo', targetRepo: 'my.org/my.repo', host: 'github.com',
        },
        currentHead: 'bbb2222',
        changedFiles: ['src/x.mjs'],
        rawBody: 'Fixes my.org/my.repo#279 — [旧重复行](https://github.com/my.org/my.repo/issues/279)\n保留手写说明',
      })
      const refMatches = forkBody.match(/- 关联工单：Fixes my\.org\/my\.repo#279 — \[跨仓富链接标题\]\(https:\/\/github\.com\/my\.org\/my\.repo\/issues\/279\)/g) ?? []
      if (refMatches.length !== 1 || !forkBody.includes('保留手写说明')) {
        return `GitHub Fork 跨仓列表富链接或 rawBody 去重异常：\n${forkBody}`
      }
      const glForkRef = formatRichIssueRef({
        number: 279, title: '跨仓富链接标题', providerId: 'gitlab',
        repoSlug: 'me/my.repo', crossRepoSlug: 'my.org/my.repo', keyword: 'Fixes',
      })
      if (glForkRef !== 'Fixes my.org/my.repo#279 — [跨仓富链接标题](https://gitlab.com/my.org/my.repo/-/issues/279)') {
        return `非 unfurl 远端跨仓富链接退化异常：${glForkRef}`
      }

      // 3) 四类评论：GitHub 输出裸 Issue URL 原生卡片、非 unfurl 远端输出富链接、缺上下文向后兼容裸 #N
      const issueContext = [{ number: 284, title: '动态自查与富链接' }]
      const remoteTarget = { providerId: 'github', repoSlug: 'acme/app', host: 'github.com' }
      const expectedGhBare = 'https://github.com/acme/app/issues/284'
      const claimRich = buildClaimComments({ action: 'takeover', taskId: 't', issues: [284], issueContext, remoteTarget, prNumber: 10 })
      const submitRich = buildSubmitComments({ round: 1, shortHead: 'abc1234', branch: 'feat/a', verifiedCmd: 'npm test', linkedIssues: [284], issueContext, remoteTarget })
      const mergeRich = buildMergeComments({ prNumber: 10, branch: 'feat/a', baseBranch: 'main', linkedIssues: [284], issueContext, remoteTarget })
      const reviewRich = renderReviewSection({ round: 1, verdict: 'pass', headSha: 'abc1234', linkedIssues: [284], issueContext, remoteTarget })
      for (const [name, txt] of [['claim', claimRich.prCommentBody], ['submit', submitRich.prCommentBody], ['merge', mergeRich.prCommentBody], ['review', reviewRich]]) {
        if (!txt.includes(`- **关联 Issue**：${expectedGhBare}`)) return `${name} GitHub 评论未渲染裸 URL 卡片：\n${txt}`
      }
      const glRemote = { providerId: 'gitlab', repoSlug: 'acme/app', host: 'gitlab.com' }
      const glSubmit = buildSubmitComments({ round: 1, shortHead: 'abc1234', branch: 'feat/a', verifiedCmd: 'npm test', linkedIssues: [284], issueContext, remoteTarget: glRemote })
      if (!glSubmit.prCommentBody.includes('- **关联 Issue**：#284 — [动态自查与富链接](https://gitlab.com/acme/app/-/issues/284)')) {
        return `非 unfurl 远端评论未保留富链接：\n${glSubmit.prCommentBody}`
      }
      const compatList = formatRichIssueRefList([284, 285])
      if (compatList !== '#284, #285') return `无上下文向后兼容格式破坏：${compatList}`

      // 4) buildTargetRepoContext 透出 host / targetUrl / repoSlug
      const targetCtx = buildTargetRepoContext('maintainer', { origin: 'https://gitlab.com/group/sub/repo.git' }, null)
      if (targetCtx.host !== 'gitlab.com' || targetCtx.repoSlug !== 'group/sub/repo' || targetCtx.targetUrl !== 'https://gitlab.com/group/sub/repo.git') {
        return `buildTargetRepoContext 未透出 host/targetUrl/repoSlug：${JSON.stringify(targetCtx)}`
      }

      // 5) RemoteApiBackend.claimTask 透传 issueContext 与 remoteTarget 至 takeover PR 评论
      const posted = []
      const fakeClient = {
        postComment: async (p) => { posted.push(p); return { ok: true, id: posted.length } },
        addLabels: async () => ({ ok: true }),
        removeLabel: async () => ({ ok: true }),
      }
      const backend = new RemoteApiBackend({ providerId: 'github', targetRepo: 'acme/app', client: fakeClient, mainRoot: dir })
      await backend.claimTask({
        taskId: 't-take', issues: [284], issueContext, remoteTarget,
        prNumber: 10, actor: 'impl-a', branch: 'feat/a', takeover: true, reason: '交接',
      })
      const prPost = posted.find((p) => p.isPr === true)
      if (!prPost || !prPost.body.includes(expectedGhBare)) {
        return `RemoteApiBackend.claimTask takeover PR 评论未透传裸 URL 卡片：${JSON.stringify(prPost)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])
}
