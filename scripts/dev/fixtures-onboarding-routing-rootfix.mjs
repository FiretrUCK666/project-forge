/**
 * fixtures-onboarding-routing-rootfix.mjs —— E10B（C1..C11）正反双向行为断言。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { renderAgentsTemplate } from '../compose-agents.mjs'
import { scan as scanHandoff, toText as handoffToText } from '../handoff.mjs'
import { hasIntentRoutingEntry } from '../lib/agents-sections.mjs'
import { measureAgentsBytes } from '../lib/protocol.mjs'
import { toMarkdown } from '../lib/render.mjs'
import { isInteractiveWatchTestScript, resolveNodeTestCommand } from '../lib/survey-ecosystem.mjs'
import { reviewProject } from '../review.mjs'
import { computeArtifactPlan } from '../survey.mjs'
import { buildFeatureMap } from '../../kit/skills/dev-explore/scripts/repo-map-helpers.mjs'
import { extractLinePathCandidates } from '../../kit/skills/dev-plan/scripts/doc-audit-helpers.mjs'
import { handleEmpiricalE2eFailure, runCommandList } from '../../kit/skills/dev-review/scripts/review-empirical-state.mjs'
import { checkDocCodeParity } from '../../kit/skills/dev-review/scripts/review-gates.mjs'
import { isManagedPlanDoc } from '../../kit/skills/lib/doc-frontmatter.mjs'
import { discoverContextDocs } from '../../kit/skills/lib/doc-locator.mjs'
import {
  buildSafeReviewExecEnv, classifyEmpiricalEnvFailure, diffTouchesTddStructuralContract,
  hasMissingNodeModulesForCmd, isPureTextStructuralDocChange,
} from '../../kit/skills/lib/evidence-substance.mjs'
import { blockedExitOf, EXIT } from '../../kit/skills/lib/exit-codes.mjs'
import { collectImplementerHistory, readTaskLedger } from '../../kit/skills/lib/ledger.mjs'
import { indexPlanDocs } from '../../kit/skills/lib/plan-index.mjs'
import { determineWorkflowPolicy } from '../../kit/skills/lib/workflow-policy.mjs'
import {
  gitCommitFast, gitInit, gitSync, rmTree, runAbsAsync, runNode, seedEquippedSkills, SKILL_ROOT, survey, tmpProject,
} from './fixtures-helpers.mjs'

const FLOW_SCRIPT = 'kit/skills/dev-flow/scripts/flow.mjs'
const DOC_PLAN_SCRIPT = 'kit/skills/dev-plan/scripts/doc-plan.mjs'
const GOVERN_SCRIPT = 'kit/skills/dev-govern/scripts/govern-audit.mjs'

function makeCleanHandwrittenAgents({ withRouting = false, withGitIdentity = false } = {}) {
  return [
    '# Demo Project',
    '',
    '## 项目定位',
    '',
    '用于验证存量仓接入与契约门禁的示例项目，覆盖路由检查与工程边界约定。',
    '',
    '## Dev Profile',
    '',
    '```yaml',
    'quick-test: node --version',
    'full-test: node --version',
    'smoke-verify: none',
    'merge-gate: none',
    'arch-rules: none',
    'high-risk: AGENTS.md',
    'do-not-edit: none',
    '```',
    '',
    '## 构建与验证',
    '',
    '运行 `node --version` 验证环境。',
    '',
    '## 修改守则',
    '',
    '禁止无故压制检查与死代码注释，遵守高风险路径边界。',
    ...(withRouting ? ['', '## 路由', '', '- 开发流入口：`.agents/skills/dev-flow/SKILL.md`'] : []),
    ...(withGitIdentity ? ['', '## 取舍', '', '- `git-identity`：沿用本机开发容器占位署名'] : []),
    '',
  ].join('\n')
}

export function registerOnboardingRoutingRootfixCases(cases) {
  cases.push(['[E10B-C1] AGENTS 模板瘦身 <= 14500B、常规有远端仓渲染 <= 14500B 且本仓 AGENTS.md <= 19500B', async () => {
    const tplPath = join(SKILL_ROOT, 'templates', 'agents-project.md')
    const tplText = readFileSync(tplPath, 'utf8').replace(/\r\n/g, '\n')
    const tplBytes = Buffer.byteLength(tplText, 'utf8')
    if (tplBytes > 14500) return `源模板字节超标：${tplBytes} > 14500`

    const repoAgentsPath = join(SKILL_ROOT, 'AGENTS.md')
    const repoAgentsBytes = Buffer.byteLength(readFileSync(repoAgentsPath, 'utf8'), 'utf8')
    if (repoAgentsBytes > 19500) return `本仓 AGENTS.md 超标：${repoAgentsBytes} > 19500`

    const remoteDir = tmpProject({
      'package.json': JSON.stringify({ name: 'demo-remote', version: '1.0.0', scripts: { test: 'node --version' } }),
      'README.md': '# demo-remote\n\n典型有远端项目用于验证受管字节压缩。\n',
      'src/index.mjs': 'export const ok = true\n',
    })
    try {
      gitInit(remoteDir)
      gitSync(remoteDir, ['remote', 'add', 'origin', 'https://github.com/example/demo-remote.git'])
      const facts = await survey(remoteDir)
      const rendered = renderAgentsTemplate(facts, tplText, remoteDir)
      const m = measureAgentsBytes(rendered, 'AGENTS.md')
      if (m.managedBytes > 14500) {
        return `常规有远端仓受管字节超标：${m.managedBytes} > 14500`
      }
      const chk = await runNode('compose-agents.mjs', [SKILL_ROOT, '--check'])
      if (chk.status !== 0) return `本仓 compose-agents --check 失败：${chk.stderr}`
      return true
    } finally {
      rmTree(remoteDir)
    }
  }])

  cases.push(['[E10B-C2] 路由完整性硬门禁与全角色 git-identity 署名分级（正反双向）', async () => {
    const dir = tmpProject({
      'README.md': '# routing-gate-demo\n\n验证路由完整性门禁与署名分级。\n',
      'AGENTS.md': makeCleanHandwrittenAgents({ withRouting: false }),
      'src/app.mjs': 'export const v = 1\n',
    })
    try {
      gitInit(dir)
      seedEquippedSkills(dir)
      if (hasIntentRoutingEntry(readFileSync(join(dir, 'AGENTS.md'), 'utf8'))) {
        return '无路由手写 AGENTS.md 不应判为 hasIntentRoutingEntry=true'
      }
      const allOf = (rev) => [...(rev.missing ?? []), ...(rev.pending ?? []), ...(rev.notice ?? []), ...(rev.ok ?? [])]
      const revMiss = await reviewProject(dir)
      if (!allOf(revMiss).some((r) => r.id === 'agents.missing-intent-routing' && r.level === 'missing')) {
        return `缺意图路由未被 review 拦截：${JSON.stringify(allOf(revMiss).filter((r) => r.scope === 'agents'))}`
      }
      const chkMiss = await runNode('compose-agents.mjs', [dir, '--check'])
      if (chkMiss.status !== 1) return `缺意图路由时 compose-agents --check 应返回 1，实为 ${chkMiss.status}`

      // 正面：补齐紧凑 .agents/skills/ 路由入口后双绿
      writeFileSync(join(dir, 'AGENTS.md'), makeCleanHandwrittenAgents({ withRouting: true }), 'utf8')
      if (!hasIntentRoutingEntry(readFileSync(join(dir, 'AGENTS.md'), 'utf8'))) {
        return '补入 .agents/skills/ 入口后 hasIntentRoutingEntry 应为 true'
      }
      const revOk = await reviewProject(dir)
      if (allOf(revOk).some((r) => r.id === 'agents.missing-intent-routing')) {
        return '补齐路由后仍误报 agents.missing-intent-routing'
      }
      const chkOk = await runNode('compose-agents.mjs', [dir, '--check'])
      if (chkOk.status !== 0) return `补齐路由后 compose-agents --check 应返回 0，实为 ${chkOk.status}: ${chkOk.stderr}`

      // 署名分级：刚加远端未首推（无 upstream）占位署名仍报 missing；有 upstream 且 ahead=0 降级为 notice；取舍 git-identity 消解为 ok
      gitSync(dir, ['config', 'user.name', 'Test User'])
      gitSync(dir, ['config', 'user.email', 'test@example.com'])
      gitSync(dir, ['remote', 'add', 'origin', 'https://github.com/example/routing-gate-demo.git'])
      const factsBase = await survey(dir)
      const revNoUpstream = await reviewProject(dir, {
        facts: { ...factsBase, git: { ...factsBase.git, role: 'maintainer', remote: 'https://github.com/example/routing-gate-demo.git', upstream: null, commits: 1, ahead: 0 } },
      })
      const idNoUp = allOf(revNoUpstream).find((r) => r.id === 'git.identity.placeholder')
      if (!idNoUp || idNoUp.level !== 'missing') return `无 upstream 占位署名应为 missing，实为 ${JSON.stringify(idNoUp)}`

      const revCleanUpstream = await reviewProject(dir, {
        facts: { ...factsBase, git: { ...factsBase.git, role: 'maintainer', remote: 'https://github.com/example/routing-gate-demo.git', upstream: 'origin/main', commits: 2, ahead: 0 } },
      })
      const idCleanUp = allOf(revCleanUpstream).find((r) => r.id === 'git.identity.placeholder')
      if (!idCleanUp || idCleanUp.level !== 'notice') return `已有 upstream 且 ahead=0 应降级 notice，实为 ${JSON.stringify(idCleanUp)}`

      const revAhead = await reviewProject(dir, {
        facts: { ...factsBase, git: { ...factsBase.git, role: 'maintainer', remote: 'https://github.com/example/routing-gate-demo.git', upstream: 'origin/main', commits: 2, ahead: 1 } },
      })
      const idAhead = allOf(revAhead).find((r) => r.id === 'git.identity.placeholder')
      if (!idAhead || idAhead.level !== 'missing') return `ahead>0 占位署名应保持 missing，实为 ${JSON.stringify(idAhead)}`

      const revReadonly = await reviewProject(dir, {
        facts: { ...factsBase, git: { ...factsBase.git, role: 'clone-readonly', remote: 'https://github.com/example/routing-gate-demo.git', upstream: null, commits: 1, ahead: 0 } },
      })
      const idRo = allOf(revReadonly).find((r) => r.id === 'git.identity.placeholder')
      if (!idRo || idRo.level !== 'notice') return `clone-readonly 应降级 notice，实为 ${JSON.stringify(idRo)}`

      writeFileSync(join(dir, 'AGENTS.md'), makeCleanHandwrittenAgents({ withRouting: true, withGitIdentity: true }), 'utf8')
      const revDecided = await reviewProject(dir, {
        facts: { ...factsBase, git: { ...factsBase.git, role: 'maintainer', remote: 'https://github.com/example/routing-gate-demo.git', upstream: null, commits: 1, ahead: 1 } },
      })
      const idDec = allOf(revDecided).find((r) => r.id === 'git.identity.placeholder')
      if (!idDec || idDec.level !== 'ok') return `有远端仓登记 git-identity 后应消解为 ok，实为 ${JSON.stringify(idDec)}`
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[E10B-C3] handoff 64KB 流式扫描大文本与精确 unscannedFiles（正反双向）', async () => {
    const handoffSrc = readFileSync(join(SKILL_ROOT, 'scripts', 'handoff.mjs'), 'utf8')
    if (handoffSrc.includes('isNonEngineeringLargeAsset')) {
      return 'scripts/handoff.mjs 仍残留脆弱白名单 isNonEngineeringLargeAsset'
    }
    const dir = tmpProject({
      'README.md': '# stream-scan-demo\n\n测试大文件流式扫描。\n',
      'docs/big-clean.md': `${'中文字段与正文行内容验证跨块编码安全。\n'.repeat(6000)}`,
      'config/big.yaml': `${'service:\n  enabled: true\n'.repeat(13000)}`,
    })
    try {
      const cleanRes = scanHandoff(dir)
      if (cleanRes.truncated || (cleanRes.scanCoverage?.streamScannedLarge ?? 0) < 2) {
        return `300KB 干净大文本应走流式实扫：${JSON.stringify(cleanRes.scanCoverage)}`
      }
      const verClean = await runNode('handoff.mjs', [dir, '--verify'])
      if (verClean.status !== 0) return `300KB 干净大文本 --verify 应返回 0，实为 ${verClean.status}`

      // 尾部 280KB 处埋入受管占位标记 -> 必须被流式检出且 --verify 返回 1
      const bigMdPath = join(dir, 'docs/big-clean.md')
      writeFileSync(bigMdPath, `${'中文跨块测试行内容。\n'.repeat(9500)}\n<!-- project-forge: fill 尾部埋点 -->\n`, 'utf8')
      const dirtyRes = scanHandoff(dir)
      if (!(dirtyRes.placeholders ?? []).some((p) => p.file === 'docs/big-clean.md' && p.line > 9000)) {
        return `300KB 文件尾部标记未被流式检出：${JSON.stringify(dirtyRes.placeholders)}`
      }
      const verDirty = await runNode('handoff.mjs', [dir, '--verify'])
      if (verDirty.status !== 1) return `300KB 尾部埋点 --verify 应返回 1，实为 ${verDirty.status}`

      // 超过流式上限时 truncated=true 且 unscannedFiles 与文本输出含精确文件名
      const truncRes = scanHandoff(dir, { streamScanMaxBytes: 260 * 1024 })
      if (!truncRes.truncated || !(truncRes.scanCoverage?.unscannedFiles ?? []).some((u) => u.file === 'docs/big-clean.md')) {
        return `超流式上限未记录精确 unscannedFiles：${JSON.stringify(truncRes.scanCoverage)}`
      }
      const txt = handoffToText(truncRes)
      if (!txt.includes('docs/big-clean.md')) return `handoff toText 未输出未扫全文件名：\n${txt}`
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[E10B-C4] survey 缺口摘要 g.text、320 自有技能折叠与 --watch 脚本过滤（正反双向）', async () => {
    const fakeCustom = Array.from({ length: 320 }, (_, i) => ({
      name: `custom-skill-${String(i).padStart(3, '0')}`,
      path: `${i % 2 === 0 ? 'skills' : '.agents/skills'}/custom-skill-${String(i).padStart(3, '0')}`,
      summary: '用于验证海量自有技能折叠摘要不撑爆输出',
      valid: true,
    }))
    const fakeFacts = {
      target: { name: 'mega-skills', path: '/tmp/mega-skills' },
      maturity: 'partial',
      git: { present: true, isRepoRoot: true, branch: 'main', commits: 10, role: 'maintainer', remote: 'https://github.com/example/mega-skills' },
      scale: { totalFiles: 400, codeFiles: 50, codeLines: 2000, docFiles: 350, largestDir: { path: 'skills', files: 320 } },
      ecosystem: { kinds: ['node'], detected: [], manifests: [], commands: {} },
      commands: {},
      workspace: { declared: false, packages: [] },
      docs: { readme: 'README.md', readmes: ['README.md'], agents: null, tdd: null, existingDesignDocs: [], otherAiConventions: [], workflows: [], workflowFacts: { hasCheck: false, hasRelease: false } },
      kit: { manifestExists: false, customSkills: fakeCustom, managedSkills: [] },
      localSkills: fakeCustom,
      ignores: { hasGitignore: true, hasGitattributes: true, unignoredOutputDirs: [], ignoredButTracked: [], ignoredGovernancePaths: [] },
      risks: { secrets: [], secretFiles: [], secretContent: [], homePathLeaks: [], exposedEnv: [], homePaths: [], largeFiles: [], unverifiedLarge: [] },
      gaps: [{ id: 'git.shallow', level: 'notice', text: '这是浅克隆仓库，缺少完整提交历史' }],
      questions: [],
      needsHuman: [],
    }
    fakeFacts.artifactPlan = computeArtifactPlan(fakeFacts)
    const md = toMarkdown(fakeFacts)
    if (!md.includes('这是浅克隆仓库，缺少完整提交历史')) {
      return `render.mjs 缺口摘要漏读 g.text：\n${md.slice(0, 1200)}`
    }
    const mdBytes = Buffer.byteLength(md, 'utf8')
    if (mdBytes >= 20 * 1024) {
      return `320 自有技能渲染 Markdown 超 20KB（实为 ${mdBytes}B）`
    }
    if (!md.includes('共 320 个')) return 'render.mjs / survey.mjs 未按单源 summarizeCustomSkills 折叠 320 个自有技能'

    if (!isInteractiveWatchTestScript('jest --watch') || !isInteractiveWatchTestScript('vitest')) {
      return '未识别 jest --watch / vitest 为交互监听脚本'
    }
    if (isInteractiveWatchTestScript('vitest run') || isInteractiveWatchTestScript('jest --ci')) {
      return '非交互脚本 vitest run / jest --ci 被误判为监听模式'
    }
    const pickCi = resolveNodeTestCommand({ test: 'jest --watch', 'test:ci': 'jest --ci' }, 'npm', 'npm run')
    if (pickCi !== 'npm run test:ci') return `应回退选择 npm run test:ci，实得 ${pickCi}`
    const pickNone = resolveNodeTestCommand({ test: 'vitest --watch' }, 'pnpm', 'pnpm')
    if (pickNone !== null) return `无非交互备选时应返回 null，实得 ${pickNone}`
    const pickNormal = resolveNodeTestCommand({ test: 'vitest run' }, 'pnpm', 'pnpm')
    if (pickNormal !== 'pnpm test') return `正常非交互 test 应返回 pnpm test，实得 ${pickNormal}`
    return true
  }])

  cases.push(['[E10B-C5] flow.mjs start --case 1 --worktree 参数注册与隔离/原地双态', async () => {
    const helpRes = await runAbsAsync(FLOW_SCRIPT, ['--help'])
    if (helpRes.status !== 0 || !helpRes.stdout.includes('[--worktree]')) {
      return `flow.mjs --help 缺少 [--worktree]：${helpRes.stdout.slice(0, 600)}`
    }
    const dir = tmpProject({
      'README.md': '# c5-wt-demo\n\n测试 --worktree 开关。\n',
      'AGENTS.md': makeCleanHandwrittenAgents({ withRouting: true }),
    })
    try {
      gitInit(dir)
      seedEquippedSkills(dir)
      const wtRes = await runAbsAsync(FLOW_SCRIPT, ['start', '--task', 'c5-wt', '--slug', 'c5-wt', '--case', '1', '--worktree', '--agent', 'impl-c5', '--json'], { cwd: dir })
      if (wtRes.status !== 0) return `--case 1 --worktree 启动失败：${wtRes.stderr}`
      const wtJson = JSON.parse(wtRes.stdout)
      if (wtJson.isolation !== 'worktree' || !wtJson.worktreePath || !existsSync(join(dir, wtJson.worktreePath))) {
        return `--case 1 --worktree 未创建隔离 worktree：${JSON.stringify(wtJson)}`
      }
      const inPlaceRes = await runAbsAsync(FLOW_SCRIPT, ['start', '--task', 'c5-inplace', '--slug', 'c5-inplace', '--case', '1', '--agent', 'impl-c5', '--json'], { cwd: dir })
      if (inPlaceRes.status !== 0) return `不传 --worktree 的 Case 1 失败：${inPlaceRes.stderr}`
      const ipJson = JSON.parse(inPlaceRes.stdout)
      if (ipJson.isolation !== 'in-place') return `不传 --worktree 的 Case 1 应原地微调，实得 ${ipJson.isolation}`
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[E10B-C6] 纯文本 docs/TDD.md 低风险通路、无 diffText fail-closed 与 sandbox promote Case 1 出口', async () => {
    const pureDiff = [
      'diff --git a/docs/TDD.md b/docs/TDD.md',
      '--- a/docs/TDD.md',
      '+++ b/docs/TDD.md',
      '@@ -1,3 +1,3 @@',
      ' # TDD',
      '-旧的段落说明文字。',
      '+澄清后的段落说明文字。',
    ].join('\n')
    const contractDiff = [
      'diff --git a/docs/TDD.md b/docs/TDD.md',
      '--- a/docs/TDD.md',
      '+++ b/docs/TDD.md',
      '@@ -10,2 +10,2 @@',
      '-arch-rules: a/** -> b/**',
      '+arch-rules: none',
    ].join('\n')

    if (diffTouchesTddStructuralContract(pureDiff) !== false) return '纯文本 TDD diff 误判触及结构契约'
    if (diffTouchesTddStructuralContract(contractDiff) !== true) return '篡改 arch-rules: 未判触及结构契约'
    if (isPureTextStructuralDocChange('docs/TDD.md', null) !== false) return '缺少 diffText 未 fail-closed'

    const polPure = determineWorkflowPolicy({ changedFiles: ['docs/TDD.md'], caseType: 2, diffText: pureDiff })
    if (polPure.riskTier !== 'low' || polPure.requiredGates.length !== 0) {
      return `纯文本 TDD 澄清应判 low 且无运行门禁，实得 ${JSON.stringify(polPure)}`
    }
    const polNoDiff = determineWorkflowPolicy({ changedFiles: ['docs/TDD.md'], caseType: 2 })
    if (polNoDiff.riskTier === 'low') return '未传 diffText 时应 fail-closed 非 low'
    const polContract = determineWorkflowPolicy({ changedFiles: ['docs/TDD.md'], caseType: 2, diffText: contractDiff })
    if (polContract.riskTier === 'low') return '触及 arch-rules: 时绝不能判 low'

    // 校验 6 处运行时调用方全量透传 diffText
    const sixCallers = [
      'kit/skills/dev-flow/scripts/flow-sandbox.mjs',
      'kit/skills/dev-flow/scripts/flow-lifecycle.mjs',
      'kit/skills/dev-flow/scripts/flow-lifecycle-helpers.mjs',
      'kit/skills/dev-review/scripts/review-empirical.mjs',
      'kit/skills/dev-review/scripts/review-locks.mjs',
    ]
    for (const rel of sixCallers) {
      const txt = readFileSync(join(SKILL_ROOT, rel), 'utf8')
      if (!/diffText/.test(txt)) return `运行时调用方 ${rel} 未透传 diffText`
    }

    // 沙箱内仅改纯文档 -> promote 保留 Case 1 / low；改源码 -> 升 Case >= 2
    const dir = tmpProject({
      'README.md': '# c6-sandbox\n\n初始文档。\n',
      'AGENTS.md': makeCleanHandwrittenAgents({ withRouting: true }),
      'src/a.mjs': 'export const a = 1\n',
    })
    try {
      gitInit(dir)
      seedEquippedSkills(dir)
      const sb1 = await runAbsAsync(FLOW_SCRIPT, ['start', '--sandbox', '--task', 'c6-doc', '--slug', 'c6-doc', '--agent', 'impl-c6', '--json'], { cwd: dir })
      if (sb1.status !== 0) return `c6-doc 沙箱启动失败：${sb1.stderr}`
      const sb1Path = join(dir, JSON.parse(sb1.stdout).worktreePath)
      writeFileSync(join(sb1Path, 'README.md'), '# c6-sandbox\n\n更新纯文档说明。\n', 'utf8')
      gitCommitFast(sb1Path, 'docs: clarify readme')
      const pr1 = await runAbsAsync(FLOW_SCRIPT, ['promote', '--task', 'c6-doc', '--json'], { cwd: sb1Path })
      if (pr1.status !== 0) return `纯文档 promote 失败：${pr1.stderr}`
      const pr1Json = JSON.parse(pr1.stdout)
      if (pr1Json.caseType !== 1 || pr1Json.policy?.riskTier !== 'low') {
        return `纯文档 promote 应保留 Case 1 / low，实得 case=${pr1Json.caseType}, risk=${pr1Json.policy?.riskTier}`
      }

      const sb2 = await runAbsAsync(FLOW_SCRIPT, ['start', '--sandbox', '--task', 'c6-code', '--slug', 'c6-code', '--agent', 'impl-c6', '--json'], { cwd: dir })
      const sb2Path = join(dir, JSON.parse(sb2.stdout).worktreePath)
      writeFileSync(join(sb2Path, 'src/a.mjs'), 'export const a = 2\n', 'utf8')
      gitCommitFast(sb2Path, 'fix: bump a')
      const pr2 = await runAbsAsync(FLOW_SCRIPT, ['promote', '--task', 'c6-code', '--json'], { cwd: sb2Path })
      if (pr2.status !== 0) return `源码 promote 失败：${pr2.stderr}`
      const pr2Json = JSON.parse(pr2.stdout)
      if (pr2Json.caseType < 2 || pr2Json.policy?.riskTier === 'low') {
        return `源码 promote 应升 Case >= 2 非 low，实得 ${JSON.stringify(pr2Json)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[E10B-C7] finalize 架构图零误污：文档与源码变更均不改写仓内 architecture-map.html', async () => {
    const sentinelHtml = '<!-- sentinel-arch-map --><html><body>UNCHANGED</body></html>\n'
    const featureMap = JSON.stringify({
      schemaVersion: 2,
      features: [{ id: 'core', name: 'Core', domain: 'core', entrypoint: 'src/app.mjs', docAnchor: 'docs/TDD.md#core' }],
      businessFlows: [],
    }, null, 2)
    const dir = tmpProject({
      'README.md': '# c7-arch\n\n初始。\n',
      'AGENTS.md': makeCleanHandwrittenAgents({ withRouting: true }),
      'docs/TDD.md': '# TDD\n\n## core\n\n说明。\n',
      'docs/feature-map.json': featureMap,
      'docs/architecture-map.html': sentinelHtml,
      'src/app.mjs': 'export const app = 1\n',
    })
    try {
      gitInit(dir)
      seedEquippedSkills(dir)
      const s1 = await runAbsAsync(FLOW_SCRIPT, ['start', '--task', 'c7-doc', '--slug', 'c7-doc', '--case', '1', '--worktree', '--agent', 'impl-c7', '--json'], { cwd: dir })
      if (s1.status !== 0) return `c7-doc start 失败：${s1.stderr}`
      const wt1 = join(dir, JSON.parse(s1.stdout).worktreePath)
      writeFileSync(join(wt1, 'README.md'), '# c7-arch\n\n仅改文档。\n', 'utf8')
      gitCommitFast(wt1, 'docs: update readme')
      const beforeHtml = readFileSync(join(wt1, 'docs/architecture-map.html'), 'utf8').replace(/\r\n/g, '\n')
      const f1 = await runAbsAsync(FLOW_SCRIPT, ['finalize', '--task', 'c7-doc', '--skip-govern', '--reason', '测试聚焦 finalize 纯文档不误重渲架构图，跳过全仓治理巡检', '--json'], { cwd: wt1 })
      if (f1.status !== 0) return `c7-doc finalize 失败：${f1.stderr}`
      const afterDocHtml = readFileSync(join(wt1, 'docs/architecture-map.html'), 'utf8').replace(/\r\n/g, '\n')
      if (afterDocHtml !== beforeHtml) {
        return '仅改 README.md 时 finalize 误重渲了 docs/architecture-map.html'
      }

      // 修改 src/app.mjs 后 finalize 同样不应写回仓内 docs/architecture-map.html（改为仓外按需渲染）
      writeFileSync(join(wt1, 'src/app.mjs'), 'export const app = 2\n', 'utf8')
      gitCommitFast(wt1, 'feat: update app')
      const f2 = await runAbsAsync(FLOW_SCRIPT, ['finalize', '--task', 'c7-doc', '--skip-govern', '--reason', '测试聚焦 finalize 源码变更不写回仓内架构图，跳过全仓治理巡检', '--no-tdd', '--json'], { cwd: wt1 })
      if (f2.status !== 0) return `c7-doc 源码改动 finalize 失败：${f2.stderr}`
      if (readFileSync(join(wt1, 'docs/architecture-map.html'), 'utf8').replace(/\r\n/g, '\n') !== beforeHtml) {
        return '修改 src/app.mjs 后 finalize 不应改写仓内 docs/architecture-map.html'
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[E10B-C8] 环境缺失归类 BLOCKED_ENV_UNAVAILABLE、不建高优单且 pnpm 零污染（正反双向）', async () => {
    if (blockedExitOf('BLOCKED_ENV_UNAVAILABLE') !== EXIT.FACT) {
      return `BLOCKED_ENV_UNAVAILABLE 退出码应为 EXIT.FACT(3)，实为 ${blockedExitOf('BLOCKED_ENV_UNAVAILABLE')}`
    }
    const safeEnv = buildSafeReviewExecEnv({ PATH: process.env.PATH })
    if (safeEnv.PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN !== 'false') {
      return 'buildSafeReviewExecEnv 未注入 PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false'
    }
    const binErr = classifyEmpiricalEnvFailure({ exitCode: 127, stderr: 'sh: vitest: command not found' })
    if (!binErr || binErr.kind !== 'env-missing-binary') return `exit 127 应归类 env-missing-binary：${JSON.stringify(binErr)}`
    const depErr = classifyEmpiricalEnvFailure({ exitCode: 1, stderr: 'Error [ERR_MODULE_NOT_FOUND]: Cannot find module "foo"' })
    if (!depErr || depErr.kind !== 'env-missing-deps') return `ERR_MODULE_NOT_FOUND 应归类 env-missing-deps：${JSON.stringify(depErr)}`
    const realFail = classifyEmpiricalEnvFailure({ exitCode: 1, stderr: 'AssertionError [ERR_ASSERTION]: expected 1 to equal 2' })
    if (realFail !== null) return `真实断言失败不应误归类为环境缺失：${JSON.stringify(realFail)}`

    const dir = tmpProject({
      'package.json': JSON.stringify({ name: 'c8-no-nm', scripts: { test: 'vitest run' }, devDependencies: { vitest: '^1.0.0' } }),
      'README.md': '# c8-no-nm\n\n缺 node_modules 零污染测试。\n',
    })
    try {
      gitInit(dir)
      if (!hasMissingNodeModulesForCmd('pnpm test', dir)) return '缺 node_modules 的 pnpm test 应触发前置短路'
      if (hasMissingNodeModulesForCmd('node --version', dir)) return 'node --version 不应误判缺 node_modules'
      const cmdRes = await runCommandList(['pnpm test'], { cwd: dir, env: process.env, stopOnFail: true })
      if (cmdRes[0]?.executed !== false || cmdRes[0]?.envFailure?.kind !== 'env-missing-deps') {
        return `runCommandList 缺 node_modules 未短路：${JSON.stringify(cmdRes)}`
      }
      if (existsSync(join(dir, 'node_modules'))) return 'runCommandList 污染了只读目录生成 node_modules'

      let escalateCalls = 0
      const fakeClient = { createIssue: async () => { escalateCalls += 1; return { ok: true, number: 999 } } }
      const repEnv = await handleEmpiricalE2eFailure({
        mainRoot: dir, gitDir: join(dir, '.git'), task: { taskId: 'c8-env', role: 'maintainer', caseType: 3 },
        mode: 'task', failedCmdRes: cmdRes[0], headSha: 'abc1234', changedFiles: ['src/a.mjs'],
        opts: { _ghClient: fakeClient },
      })
      if (escalateCalls !== 0 || repEnv.escalation?.skipped !== true || repEnv.envFailure?.kind !== 'env-missing-deps') {
        return `环境缺失不应触发 escalateToBackend：calls=${escalateCalls}, rep=${JSON.stringify(repEnv)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[E10B-C9] 沙箱待认领态 pendingClaim、claim 保活与 submit 三出口防自审自合闭环', async () => {
    const dir = tmpProject({
      'README.md': '# c9-pending\n\n多代理沙箱待认领闭环。\n',
      'AGENTS.md': makeCleanHandwrittenAgents({ withRouting: true }),
      'src/a.mjs': 'export const a = 1\n',
    })
    try {
      gitInit(dir)
      seedEquippedSkills(dir)
      // 1. 不传 --agent 启动沙箱 -> pendingClaim=true, implementerId=null, implementers=[]
      const sb = await runAbsAsync(FLOW_SCRIPT, ['start', '--sandbox', '--task', 'c9-claim', '--slug', 'c9-claim', '--json'], { cwd: dir })
      if (sb.status !== 0) return `无 --agent 建沙箱失败：${sb.stderr}`
      const sbJson = JSON.parse(sb.stdout)
      if (sbJson.pendingClaim !== true || sbJson.implementerId !== null || (sbJson.implementers ?? []).length !== 0) {
        return `无 --agent 建沙箱应进入 pendingClaim：${JSON.stringify(sbJson)}`
      }

      // 2. 沙箱态执行 claim --agent impl-worker -> 清零 pendingClaim、写 implementers[] 且保活 sandbox-iterating
      const cl = await runAbsAsync(FLOW_SCRIPT, ['claim', '--task', 'c9-claim', '--agent', 'impl-worker', '--json'], { cwd: dir })
      if (cl.status !== 0) return `沙箱 claim 失败：${cl.stderr}`
      const afterClaim = readTaskLedger(dir, 'c9-claim')
      if (afterClaim.pendingClaim !== false || afterClaim.status !== 'sandbox-iterating' || !collectImplementerHistory(afterClaim).includes('impl-worker')) {
        return `沙箱 claim 状态异常：${JSON.stringify(afterClaim)}`
      }

      // 3. 另一沙箱无 --agent -> 改纯文档 -> promote 不传 --agent（不写伪实施者）-> verify -> submit --agent impl-low 回写实施者
      const sb2 = await runAbsAsync(FLOW_SCRIPT, ['start', '--sandbox', '--task', 'c9-low', '--slug', 'c9-low', '--json'], { cwd: dir })
      const sb2Path = join(dir, JSON.parse(sb2.stdout).worktreePath)
      writeFileSync(join(sb2Path, 'README.md'), '# c9-pending\n\n低风险纯文档更新。\n', 'utf8')
      gitCommitFast(sb2Path, 'docs: update readme')
      const pr2 = await runAbsAsync(FLOW_SCRIPT, ['promote', '--task', 'c9-low', '--json'], { cwd: sb2Path })
      if (pr2.status !== 0) return `c9-low promote 失败：${pr2.stderr}`
      const afterPromote = readTaskLedger(dir, 'c9-low')
      if (afterPromote.pendingClaim !== true || afterPromote.implementerId !== null) {
        return `pendingClaim promote 不传 --agent 不应回写伪实施者：${JSON.stringify(afterPromote)}`
      }
      const ver2 = await runAbsAsync(FLOW_SCRIPT, ['verify', '--task', 'c9-low', '--mode', 'quick', '--json'], { cwd: sb2Path })
      if (ver2.status !== 0) return `c9-low verify 失败：${ver2.stderr}`

      // 反面：coordinator 代提必须被硬阻断
      const badCoord = await runAbsAsync(FLOW_SCRIPT, ['submit', '--task', 'c9-low', '--agent', 'coordinator-main', '--json'], { cwd: sb2Path })
      if (badCoord.status === 0 || !badCoord.stderr.includes('BLOCKED_SUBMIT_OWNERSHIP_MISMATCH')) {
        return `coordinator 代提未被拦：status=${badCoord.status} stderr=${badCoord.stderr}`
      }
      const sub2 = await runAbsAsync(FLOW_SCRIPT, ['submit', '--task', 'c9-low', '--agent', 'impl-low', '--json'], { cwd: sb2Path })
      if (sub2.status !== 0) return `低风险直提 submit 失败：${sub2.stderr}`
      const afterSubmit = readTaskLedger(dir, 'c9-low')
      if (afterSubmit.pendingClaim !== false || afterSubmit.implementerId !== 'impl-low' || !collectImplementerHistory(afterSubmit).includes('impl-low')) {
        return `低风险直提未持久化 implementerId/implementers[]：${JSON.stringify(afterSubmit)}`
      }
      // 反面：已持久化 impl-low 后，impl-other 无 --takeover 提交必须被硬阻断
      const badOther = await runAbsAsync(FLOW_SCRIPT, ['submit', '--task', 'c9-low', '--agent', 'impl-other', '--json'], { cwd: sb2Path })
      if (badOther.status === 0 || !badOther.stderr.includes('BLOCKED_SUBMIT_OWNERSHIP_MISMATCH')) {
        return `他人无 --takeover 提交未被拦：status=${badOther.status} stderr=${badOther.stderr}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[E10B-C10] 存量历史文档原样 preserve 与反引号裸单段目录去误报（正反双向）', async () => {
    const legacyText = '# Legacy API Spec\n\n这是接入前就存在的历史文档，无受管 frontmatter。\n'
    if (isManagedPlanDoc('docs/specs/240101-legacy-api-spec.md', legacyText) !== false) {
      return '无受管 frontmatter 的历史 240101-legacy-api-spec.md 仍被误判为受管规划文档'
    }
    if (isManagedPlanDoc('docs/specs/240101-managed-spec.md', '---\nkind: spec\n---\n# Broken\n') !== true) {
      return '带 kind: spec 的受损受管文档应判为 true'
    }

    const bareCands = extractLinePathCandidates('| 模块 | `internal/` 与 `pkg/` 目录说明 |')
    if (bareCands.length !== 0) return `反引号裸单段目录字面量不应被抽为候选路径：${JSON.stringify(bareCands)}`
    const multiCands = extractLinePathCandidates('参考不存在的两段路径 `internal/nonexistent.go` 进行核对。')
    if (!multiCands.includes('internal/nonexistent.go')) {
      return `两段路径 internal/nonexistent.go 应被抽为候选路径：${JSON.stringify(multiCands)}`
    }

    const dir = tmpProject({
      'README.md': '# c10-legacy\n\n测试存量文档不炸裂。\n',
      'AGENTS.md': makeCleanHandwrittenAgents({ withRouting: true }),
      'docs/specs/240101-legacy-api-spec.md': legacyText,
    })
    try {
      gitInit(dir)
      seedEquippedSkills(dir)
      const aud = await runAbsAsync(DOC_PLAN_SCRIPT, ['audit', '.', '--json'], { cwd: dir })
      const audJson = JSON.parse(aud.stdout || '{}')
      if (audJson.ok !== true || audJson.failedCount !== 0 || audJson.preservedCount !== 1
        || !(audJson.preservedForeignPlanDocs ?? []).includes('docs/specs/240101-legacy-api-spec.md')) {
        return `含存量历史 spec 文档时 doc-plan audit 应原样 preserve 且 0 error：${aud.stdout}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[E10B-C11] 5 处硬编码 docs/TDD.md 全部收敛至 resolveAuthoritativeTddPath', async () => {
    const archContent = [
      '# Architecture Authority',
      '',
      '## Feature Map',
      '',
      '| 功能 | 入口 | 验证 |',
      '| --- | --- | --- |',
      '| Core | `src/core.mjs` | `node --version` |',
      '',
    ].join('\n')
    const dir = tmpProject({
      'README.md': '# c11-tdd\n\n测试 tdd-authority 收敛。\n',
      'AGENTS.md': `${makeCleanHandwrittenAgents({ withRouting: true })}\n## 取舍\n\n- \`tdd-authority\`：\`ARCHITECTURE.md\`\n`,
      'ARCHITECTURE.md': archContent,
      'src/core.mjs': 'export function runCore() { return 1 }\n',
    })
    const noTddDir = tmpProject({
      'README.md': '# c11-notdd\n\n测试 no-tdd。\n',
      'AGENTS.md': `${makeCleanHandwrittenAgents({ withRouting: true })}\n## 取舍\n\n- \`no-tdd\`：无长青 TDD\n`,
      'docs/TDD.md': '# Stale TDD\n',
      'src/core.mjs': 'export function runCore() { return 1 }\n',
    })
    try {
      gitInit(dir)
      gitInit(noTddDir)
      // 1. plan-index.mjs
      const idx = indexPlanDocs(dir, { includeTdd: true })
      if (!idx.some((d) => d.kind === 'tdd' && d.rel === 'ARCHITECTURE.md')) {
        return `plan-index 未解析 tdd-authority ARCHITECTURE.md：${JSON.stringify(idx.map((d) => [d.kind, d.rel]))}`
      }
      const idxNone = indexPlanDocs(noTddDir, { includeTdd: true })
      if (idxNone.some((d) => d.kind === 'tdd')) return `no-tdd 仓不应索引 docs/TDD.md：${JSON.stringify(idxNone)}`

      // 2. doc-locator.mjs
      const loc = discoverContextDocs(dir)
      if (!loc.docLocateHints.some((h) => h.includes('ARCHITECTURE.md') && h.includes('--section'))) {
        return `doc-locator 未生成 ARCHITECTURE.md --section 提示：${JSON.stringify(loc.docLocateHints)}`
      }
      const locNone = discoverContextDocs(noTddDir)
      if (locNone.docLocateHints.some((h) => h.includes('docs/TDD.md'))) {
        return `no-tdd 仓 doc-locator 误提示 docs/TDD.md：${JSON.stringify(locNone.docLocateHints)}`
      }

      // 3. repo-map-helpers.mjs
      const fm = buildFeatureMap(dir, ['src/core.mjs'], [], {}, [], [], ['src/core.mjs'])
      if (!fm.some((f) => f.origin === 'ARCHITECTURE.md' && f.source === 'src/core.mjs')) {
        return `repo-map-helpers 未从 ARCHITECTURE.md 读取 Feature Map：${JSON.stringify(fm)}`
      }

      // 4. review-gates.mjs
      const parity = checkDocCodeParity(dir, dir, {
        files: [{ file: 'src/core.mjs', status: 'M' }, { file: 'ARCHITECTURE.md', status: 'M' }],
        untracked: [],
        text: 'diff --git a/src/core.mjs b/src/core.mjs\n+export function nextCore() { return 2 }\n',
      }, {}, {})
      if (!parity.docsTouched.includes('ARCHITECTURE.md')) {
        return `review-gates 未将 ARCHITECTURE.md 计入 docsTouched：${JSON.stringify(parity)}`
      }

      // 5. govern-audit.mjs reconcile
      const gov = await runAbsAsync(GOVERN_SCRIPT, ['reconcile', dir, '--json'], { cwd: dir })
      if (gov.status !== 0 && gov.status !== 1) return `govern-audit reconcile 异常退出 ${gov.status}: ${gov.stderr}`
      const govJson = JSON.parse(gov.stdout)
      if (govJson.reconcileSummary?.tddPresent !== true) {
        return `govern-audit reconcile 未识别 tdd-authority ARCHITECTURE.md：${JSON.stringify(govJson.reconcileSummary)}`
      }
      return true
    } finally {
      rmTree(dir)
      rmTree(noTddDir)
    }
  }])
}
