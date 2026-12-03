/**
 * fixtures-cross-layer-guards.mjs —— 跨层去重瘦身、接入面输出预算、工具链边界与防漂移守卫正反双向断言。
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { readGitConfigScopedMap } from '../../kit/skills/lib/git-fast.mjs'
import { readDecisions } from '../../kit/skills/lib/profile.mjs'
import { parseAgentsDocLists, readDecisionMap } from '../../kit/skills/lib/tool-owned.mjs'
import { NEUTRAL_COMMIT_STYLE_HINT, commitStyleHint } from '../lib/agents-defaults.mjs'
import { formatBoundedList, toMarkdown } from '../lib/render.mjs'
import { buildReviewHandoffBrief, collectSecretsSummary } from '../lib/review-helpers.mjs'
import { parsePorcelainV2, parseTagsAndOriginHead, readGitIndexFast, readUserScopeConfigFast } from '../lib/survey-git-fast.mjs'
import { computeS3NextStep } from '../lib/survey-questions.mjs'
import { survey } from '../survey.mjs'
import { SKILL_ROOT, gitCommitFast, gitInit, rmTree, runAbsAsync, runNode, tmpProject } from './fixtures-helpers.mjs'
import {
  runKernelParityChecks,
  scanDocBudgetViolations,
  scanMultiEcoRegexViolations,
} from './preflight-kernel-parity.mjs'

export function registerCrossLayerGuardsCases(cases) {
  cases.push(['跨层去重、visual 隔离目录、docs/TDD.md 结构完整性与 compose-agents 预警常量校验', async () => {
    const countL = (rel) => readFileSync(join(SKILL_ROOT, rel), 'utf8').split('\n').length
    const platformL = countL('scripts/lib/platform/index.mjs')
    const wsL = countL('scripts/lib/survey-workspace.mjs')
    const docsL = countL('scripts/lib/survey-docs.mjs')
    const equipL = countL('scripts/equip.mjs')
    const govStateL = countL('kit/skills/dev-govern/scripts/govern-state.mjs')
    if (platformL > 280) return `scripts/lib/platform/index.mjs 行数超标：${platformL} > 280`
    if (wsL >= 500) return `scripts/lib/survey-workspace.mjs 行数超标：${wsL} >= 500`
    if (docsL >= 745) return `scripts/lib/survey-docs.mjs 行数超标：${docsL} >= 745`
    if (equipL >= 795) return `scripts/equip.mjs 行数超标：${equipL} >= 795`
    if (govStateL >= 795) return `govern-state.mjs 行数超标：${govStateL} >= 795`

    const flatVisual = readdirSync(join(SKILL_ROOT, 'kit', 'skills', 'lib'))
      .filter((f) => f.startsWith('visual-') && f.endsWith('.mjs')).sort()
    if (flatVisual.length > 0) return `kit/skills/lib/ 仍残留平铺 visual-*.mjs：${flatVisual.join(', ')}`
    const visualDir = join(SKILL_ROOT, 'kit', 'skills', 'lib', 'visual')
    if (!existsSync(visualDir)) return '缺少独立视觉隔离目录 kit/skills/lib/visual/'
    const visualMods = readdirSync(visualDir).filter((f) => f.endsWith('.mjs')).sort()
    if (visualMods.length === 0) return 'kit/skills/lib/visual/ 无模块'
    for (const vf of visualMods) {
      const vl = countL(`kit/skills/lib/visual/${vf}`)
      if (vl > 800) return `kit/skills/lib/visual/${vf} 行数超 800L 硬上限：${vl}`
    }

    // 经用户显式授权移除历史 35KB 字节硬锁：大型仓库 TDD 应按结构完整性而非固定字节上限门禁（保留单行文字墙与锚点校验）
    const tddText = readFileSync(join(SKILL_ROOT, 'docs', 'TDD.md'), 'utf8')
    if (!tddText.trim() || !tddText.includes('## 目录') || !/\barch-rules\s*:/.test(tddText) || !tddText.includes('Feature Map')) {
      return 'docs/TDD.md 缺失核心结构章节（目录 / arch-rules / Feature Map）'
    }

    const composeSrc = readFileSync(join(SKILL_ROOT, 'scripts', 'compose-agents.mjs'), 'utf8')
    if (/\b22528\b/.test(composeSrc) || !composeSrc.includes('AGENTS_MANAGED_WARN_BYTES')) {
      return 'scripts/compose-agents.mjs 仍残留字面量 22528 或未引用 AGENTS_MANAGED_WARN_BYTES'
    }

    const sniffPkgSrc = readFileSync(join(SKILL_ROOT, 'kit', 'skills', 'lib', 'profile-sniffer-packages.mjs'), 'utf8')
    if (/\bfunction\s+(?:readDecisionMap|parseAgentsDocLists)\b/.test(sniffPkgSrc)) {
      return 'profile-sniffer-packages.mjs 仍残留 readDecisionMap/parseAgentsDocLists'
    }
    const parsedLists = parseAgentsDocLists('evergreen-docs: docs/GUIDE.md\nnon-governed-docs: notes/draft.md\n')
    if (!parsedLists.evergreenDocs.includes('docs/GUIDE.md')) return `tool-owned parseAgentsDocLists 异常：${JSON.stringify(parsedLists)}`

    if (typeof parsePorcelainV2 !== 'function' || typeof readGitIndexFast !== 'function' || typeof parseTagsAndOriginHead !== 'function') {
      return 'survey-git-fast.mjs 丢失 porcelain v2/index/tags 导出契约'
    }
    const dir = tmpProject({ 'a.txt': 'ok\n' })
    try {
      gitInit(dir, { branch: 'main', name: 'Scoped Tester', email: 'scoped@example.dev' })
      const scoped = readGitConfigScopedMap(join(dir, '.git'), { systemMap: false })
      if (!scoped || scoped.get('user.name')?.value !== 'Scoped Tester' || scoped.get('user.name')?.scope !== 'local') {
        return `readGitConfigScopedMap 未返回 local scope 映射：${JSON.stringify(scoped ? [...scoped.entries()] : null)}`
      }
      const userScoped = readUserScopeConfigFast(join(dir, '.git'))
      if (!userScoped || userScoped.get('user.email')?.value !== 'scoped@example.dev') {
        return 'readUserScopeConfigFast 委托 readGitConfigScopedMap 失败'
      }
    } finally {
      rmTree(dir)
    }
    return true
  }])

  cases.push(['formatBoundedList 输出预算：500 条凭据与 45 个工作流不撑爆 stdout，NEEDS_HUMAN 稳居首屏 4KB', async () => {
    const small = formatBoundedList(['a.js', 'b.js'], { maxItems: 5, maxChars: 200 })
    if (small !== 'a.js、b.js') return `短列表不应被误截断：${small}`

    const secretContent = Array.from({ length: 500 }, (_, i) => ({
      file: `src/mod-${i % 25}/secrets.js`,
      line: i + 1,
      kind: 'api-key',
      status: 'tracked',
    }))
    const workflows = Array.from({ length: 45 }, (_, i) => `ci-job-${String(i + 1).padStart(2, '0')}.yml`)
    const fakeFacts = {
      target: { name: 'mega-repo', path: '/tmp/mega-repo', root: '/tmp/mega-repo' },
      maturity: 'partial',
      ecosystem: { kinds: ['node'], publishable: false, private: true },
      git: { available: true, present: true, isRepoRoot: true, branch: 'main', remote: 'https://github.com/acme/mega-repo.git', remotes: ['origin'], role: 'maintainer', commits: 40, auth: { https: 'undetermined', probed: false } },
      docs: { readme: 'README.md', readmes: ['README.md'], agents: 'AGENTS.md', contributing: null, license: null, prTemplate: false, issueTemplates: false, workflows, workflowFacts: { hasCheck: true, hasRelease: false, checkWorkflows: workflows, releaseWorkflows: [] }, existingDesignDocs: [], otherAiConventions: [] },
      scale: { totalFiles: 200, codeFiles: 180, docFiles: 10 },
      workspace: { declared: false, packages: [] },
      commands: { test: 'npm test' },
      conventions: { defaultBranch: 'main', commitStyle: 'conventional' },
      gaps: [{ id: 'secrets.tracked', text: 'tracked secrets' }],
      questions: [{ id: 'q.license', text: '请选择许可证' }],
      needsHuman: { required: true, count: 1, kinds: ['q.license'], marker: 'NEEDS_HUMAN' },
      risks: { secretFiles: [], secretContent, largeFiles: [], homePathLeaks: [], scanCoverage: {} },
      navigation: [],
    }
    const md = toMarkdown(fakeFacts)
    const nhPos = md.indexOf('NEEDS_HUMAN')
    if (nhPos < 0 || Buffer.byteLength(md.slice(0, nhPos), 'utf8') > 4096) {
      return `NEEDS_HUMAN 未落在首屏 4KB 内（pos=${nhPos}）`
    }
    const secretLine = md.split('\n').find((l) => l.includes('凭据形状的文本：')) ?? ''
    if (!secretLine || secretLine.length > 1200 || !secretLine.includes('500')) {
      return `500 条 secretContent 未分组截断或缺少总数汇总：len=${secretLine.length}, line=${secretLine.slice(0, 120)}`
    }
    const secSum = collectSecretsSummary(fakeFacts)
    const joinedWhere = secSum.trackedWhere.join('、')
    if (joinedWhere.length > 1200 || !joinedWhere.includes('500')) {
      return `collectSecretsSummary 500 条 trackedWhere 未受界截断：len=${joinedWhere.length}`
    }
    const smallSec = collectSecretsSummary({ risks: { secretFiles: [{ file: '.env', status: 'tracked' }], secretContent: [{ file: 'a.js', line: 3, kind: 'tok', status: 'tracked' }] } })
    if (smallSec.trackedWhere.length !== 2) return `少量 trackedWhere 不应折叠：${JSON.stringify(smallSec.trackedWhere)}`
    return true
  }])

  cases.push(['buildReviewHandoffBrief 事实直读：no-git-hooks 不再反转误报，45 个存量工作流归入 preservedOrDeferred', async () => {
    const dir = tmpProject({
      '.github/workflows/ci-existing-1.yml': 'name: existing\non: [push]\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo 1\n',
      '.github/workflows/pf-managed.yml': '# project-forge: generated\nname: check\non: [push]\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo 2\n',
    })
    try {
      const existing45 = ['ci-existing-1.yml', ...Array.from({ length: 44 }, (_, i) => `legacy-${i + 2}.yml`)]
      const briefOptOut = buildReviewHandoffBrief({
        target: { root: dir, path: dir },
        decisions: { 'no-git-hooks': '本地豁免' },
        git: { hooks: { installed: false, hasConflict: false } },
        docs: { workflows: [...existing45, 'pf-managed.yml'], agents: null },
      }, [{ id: 'git.hooks', level: 'ok', title: '已豁免' }])
      if (briefOptOut.addedOrManaged.some((x) => x.includes('.githooks/pre-push'))) {
        return `no-git-hooks 豁免仓仍反转误报已安装 .githooks/pre-push：${JSON.stringify(briefOptOut.addedOrManaged)}`
      }
      if (!briefOptOut.preservedOrDeferred.some((x) => x.includes('no-git-hooks'))) {
        return `no-git-hooks 未记录在 preservedOrDeferred：${JSON.stringify(briefOptOut.preservedOrDeferred)}`
      }
      if (!briefOptOut.addedOrManaged.some((x) => x.includes('pf-managed.yml')) || briefOptOut.addedOrManaged.some((x) => x.includes('ci-existing-1.yml'))) {
        return `存量与托管工作流归类错位：added=${JSON.stringify(briefOptOut.addedOrManaged)}`
      }
      const presWf = briefOptOut.preservedOrDeferred.find((x) => x.includes('存量 CI 工作流')) ?? ''
      if (!presWf || presWf.length > 500 || !presWf.includes('45')) {
        return `45 个存量工作流未归入 preservedOrDeferred 或未截断：${presWf}`
      }
      const briefInstalled = buildReviewHandoffBrief({
        target: { root: dir, path: dir },
        decisions: {},
        git: { hooks: { installed: true, hasConflict: false } },
        docs: { workflows: [], agents: null },
      }, [{ id: 'git.hooks.ok', level: 'ok', title: '已安装' }])
      if (!briefInstalled.addedOrManaged.some((x) => x.includes('.githooks/pre-push'))) {
        return `真实安装 .githooks/pre-push 未出现在 addedOrManaged：${JSON.stringify(briefInstalled.addedOrManaged)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['低提交仓 commitStyleHint 稳定化、成熟仓不盲写 docs/prd/.gitkeep、空仓 q.git-identity、无远端不推 hooks 与 readDecisions 兼容', async () => {
    // 1. commitStyleHint 低提交保稳 + 成熟仓识别 conventional
    const h1 = commitStyleHint({ conventions: { commitStyle: 'plain' }, git: { commits: 1 } })
    const h5 = commitStyleHint({ conventions: { commitStyle: 'conventional' }, git: { commits: 5 } })
    const h12 = commitStyleHint({ conventions: { commitStyle: 'conventional' }, git: { commits: 12 }, docs: { agentsText: NEUTRAL_COMMIT_STYLE_HINT } })
    const h25 = commitStyleHint({ conventions: { commitStyle: 'conventional' }, git: { commits: 25 } })
    if (h1 !== NEUTRAL_COMMIT_STYLE_HINT || h5 !== NEUTRAL_COMMIT_STYLE_HINT || h12 !== NEUTRAL_COMMIT_STYLE_HINT) {
      return `低提交过渡期 commitStyleHint 发生跳变：h1=${h1}, h5=${h5}, h12=${h12}`
    }
    if (!h25.includes('约定式格式')) return `成熟仓 conventional 未正确识别：${h25}`

    // 2. readDecisions 兼容 - git-hooks: no-git-hooks 与 - ci: none（正反双向）
    const decPos = readDecisions('# AGENTS\n\n## 取舍\n\n- git-hooks: no-git-hooks\n- ci: none\n')
    if (!decPos.has('no-git-hooks') || !decPos.has('no-ci')) {
      return `readDecisions 未兼容键值对豁免写法：${JSON.stringify([...decPos])}`
    }
    const decMapPos = readDecisionMap('# AGENTS\n\n## 取舍\n\n- git-hooks: no-git-hooks\n- ci: none\n')
    if (!decMapPos.has('no-git-hooks') || !decMapPos.has('no-ci')) {
      return `readDecisionMap 未兼容键值对豁免写法：${JSON.stringify([...decMapPos.entries()])}`
    }
    const decNeg = readDecisions('# AGENTS\n\n## 取舍\n\n- git-hooks: custom-enabled\n- ci: github-actions\n')
    if (decNeg.has('no-git-hooks') || decNeg.has('no-ci')) {
      return `readDecisions 误将非豁免值归一为豁免键：${JSON.stringify([...decNeg])}`
    }

    // 3. 无远端不推 --with-hooks，有远端推荐 --with-hooks
    const localStep = computeS3NextStep({
      maturity: 'partial',
      scale: { totalFiles: 5 },
      git: { available: true, present: true, remotes: [], hooks: {} },
      target: { path: '/tmp/local-only-demo' },
      needsHuman: { required: false, count: 0, kinds: [] },
    })
    if (localStep.withHooks !== false || localStep.equipCommand?.includes('--with-hooks')) {
      return `无远端仓不应推荐 --with-hooks：${JSON.stringify(localStep)}`
    }
    const remoteStep = computeS3NextStep({
      maturity: 'partial',
      scale: { totalFiles: 5 },
      git: { available: true, present: true, remotes: ['origin'], hooks: {} },
      target: { path: '/tmp/remote-demo' },
      needsHuman: { required: false, count: 0, kinds: [] },
    })
    if (remoteStep.withHooks !== true || !remoteStep.equipCommand?.includes('--with-hooks')) {
      return `有远端无冲突仓应推荐 --with-hooks：${JSON.stringify(remoteStep)}`
    }

    // 4. 成熟仓 equip 不盲写 docs/prd/.gitkeep；空仓起步与新仓补建 .gitkeep
    const matureDir = tmpProject({
      'README.md': '# mature-app\n',
      'AGENTS.md': '# AGENTS\n\nExisting rules.\n',
      'docs/guide.md': '# Guide\n',
      'src/app.mjs': 'export const ok = 1\n',
    })
    const emptyDir = tmpProject({})
    try {
      gitInit(matureDir, { branch: 'main', name: 'Dev', email: 'dev@mature.dev' })
      const eqMature = await runNode('equip.mjs', [matureDir, '--no-backup'])
      if (eqMature.status !== 0) return `成熟仓 equip 失败：${eqMature.stderr}`
      if (existsSync(join(matureDir, 'docs', 'prd', '.gitkeep'))) {
        return '成熟仓不应被盲写 docs/prd/.gitkeep'
      }

      // 5. 空目录缺全局署名时触发 q.git-identity（隔离宿主机全局配置）
      const prevGlobal = process.env.GIT_CONFIG_GLOBAL
      const prevNoSys = process.env.GIT_CONFIG_NOSYSTEM
      const emptyCfgFile = join(matureDir, '.empty-gitconfig')
      writeFileSync(emptyCfgFile, '', 'utf8')
      process.env.GIT_CONFIG_GLOBAL = emptyCfgFile
      process.env.GIT_CONFIG_NOSYSTEM = '1'
      try {
        const fEmptyNoId = await survey(emptyDir)
        if (!fEmptyNoId.questions.some((q) => q.id === 'q.git-identity')) {
          return `空目录缺 Git 署名未触发 q.git-identity：${JSON.stringify(fEmptyNoId.questions)}`
        }
        writeFileSync(emptyCfgFile, '[user]\n\tname = Empty Dev\n\temail = empty@example.dev\n', 'utf8')
        const fEmptyWithId = await survey(emptyDir)
        if (fEmptyWithId.questions.some((q) => q.id === 'q.git-identity')) {
          return `空目录已配全局署名仍误报 q.git-identity：${JSON.stringify(fEmptyWithId.questions)}`
        }
      } finally {
        if (prevGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL
        else process.env.GIT_CONFIG_GLOBAL = prevGlobal
        if (prevNoSys === undefined) delete process.env.GIT_CONFIG_NOSYSTEM
        else process.env.GIT_CONFIG_NOSYSTEM = prevNoSys
      }

      const eqBoot = await runNode('equip.mjs', [emptyDir, '--bootstrap-empty', '--no-backup'])
      if (eqBoot.status !== 0) return `空仓 --bootstrap-empty 失败：${eqBoot.stderr}`
      if (!existsSync(join(emptyDir, 'docs', 'prd', '.gitkeep'))) {
        return '空仓 --bootstrap-empty 应生成 docs/prd/.gitkeep'
      }
      return true
    } finally {
      rmTree(matureDir)
      rmTree(emptyDir)
    }
  }])

  cases.push(['verify-tools sync stdout 报 HTML 路径、audit blindSpots 非零退出、govern sample --out 与模板 arch-rules 语法说明', async () => {
    const dir = tmpProject({
      'package.json': JSON.stringify({ name: 'vt-polish', version: '1.0.0', private: true }),
      'README.md': '# vt-polish\n',
      'src/index.mjs': 'export function main() { return 1 }\n',
      'src/extra-entry.mjs': 'export function run() { return 2 }\n',
    })
    gitInit(dir, { branch: 'main', name: 'Dev', email: 'dev@vt.dev' })
    try {
      const syncRes = await runAbsAsync('kit/skills/dev-verify-tools/scripts/verify-tools.mjs', ['sync'], { cwd: dir })
      if (syncRes.status !== 0 || !syncRes.stdout.includes('docs/feature-map.json') || syncRes.stdout.includes('docs/architecture-map.html')) {
        return `verify-tools sync 文本输出应聚焦 feature-map.json 且不含 docs/architecture-map.html：exit=${syncRes.status} out=${syncRes.stdout}`
      }
      // 写入含 blindSpot（无 verificationTools 且无 testRefs）的 feature-map 验证 audit 非零退出
      writeFileSync(join(dir, 'docs', 'feature-map.json'), JSON.stringify({
        version: 2,
        domains: [{ id: 'core', title: 'Core' }],
        features: [{
          id: 'core-main', name: 'Core Main', domain: 'core', description: 'Main entrypoint module',
          entrypoints: ['src/index.mjs'], modules: ['src/index.mjs'], testRefs: [], verificationTools: [],
        }],
        flows: [],
      }, null, 2), 'utf8')
      const auditRes = await runAbsAsync('kit/skills/dev-verify-tools/scripts/verify-tools.mjs', ['audit', '--json'], { cwd: dir })
      const auditJson = JSON.parse(auditRes.stdout || '{}')
      if (auditRes.status === 0 || auditJson.ok !== false || (auditJson.blindSpots?.length ?? 0) === 0) {
        return `verify-tools audit 未因 blindSpots 返回非零码：exit=${auditRes.status} payload=${auditRes.stdout}`
      }

      // govern-audit sample --out <file>（JSON 与文本双向验证）
      const outJsonPath = join(dir, 'tmp-sample.json')
      const outTxtPath = join(dir, 'tmp-sample.txt')
      const sampleJsonRes = await runAbsAsync('kit/skills/dev-govern/scripts/govern-audit.mjs', ['sample', dir, '--json', '--out', outJsonPath], { cwd: dir })
      if (sampleJsonRes.status !== 0 || !existsSync(outJsonPath)) {
        return `govern-audit sample --json --out 失败：exit=${sampleJsonRes.status} err=${sampleJsonRes.stderr}`
      }
      const parsedSample = JSON.parse(readFileSync(outJsonPath, 'utf8'))
      if (parsedSample.mode !== 'sample') return `sample --out JSON 内容异常：${JSON.stringify(parsedSample)}`
      const sampleTxtRes = await runAbsAsync('kit/skills/dev-govern/scripts/govern-audit.mjs', ['sample', dir, '--out', outTxtPath], { cwd: dir })
      if (sampleTxtRes.status !== 0 || !existsSync(outTxtPath) || !readFileSync(outTxtPath, 'utf8').includes('DEV-GOVERN (SAMPLE)')) {
        return `govern-audit sample --out 文本写入失败：exit=${sampleTxtRes.status}`
      }

      // templates/agents-project.md 与 AGENTS.md 明确 arch-rules 仅填静态 from -> to
      const tpl = readFileSync(join(SKILL_ROOT, 'templates', 'agents-project.md'), 'utf8')
      if (!tpl.includes('from -> to') || !tpl.includes('merge-gate')) {
        return 'templates/agents-project.md 缺少 arch-rules 仅填静态 from -> to 与 merge-gate 指引'
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['preflight-kernel-parity 三项新防漂移守卫正反双向验证（15 非导出原语 + 跨生态大正则 + 文档字节与 600 字符单行上限）', async () => {
    // 1. 正向：本仓全量通过
    const selfRes = runKernelParityChecks({ ROOT: SKILL_ROOT })
    if (!selfRes.ok) return `本仓未通过 kernel-parity 三项新守卫：${selfRes.failures.join(' | ')}`

    // 2. 守卫 2（跨生态多语言大正则）：反向命中 + 正向放行单生态与 ecosystem-registry.mjs
    const badEco = scanMultiEcoRegexViolations([
      { rel: 'kit/skills/lib/fake-consumer.mjs', codeText: 'const BAD = /\\.(?:js|ts|py|rs|go|java|rb|php)$/i\n' },
    ])
    if (badEco.length === 0) return 'scanMultiEcoRegexViolations 未拦截跨 >=3 生态且 >=6 扩展名硬编码大正则'
    const okEco = scanMultiEcoRegexViolations([
      { rel: 'kit/skills/lib/ecosystem-registry.mjs', codeText: 'const OK = /\\.(?:js|ts|py|rs|go|java|rb|php)$/i\n' },
      { rel: 'kit/skills/lib/single-eco.mjs', codeText: 'const JS_ONLY = /\\.(?:js|mjs|cjs|ts|tsx|jsx)$/i\n' },
    ])
    if (okEco.length > 0) return `scanMultiEcoRegexViolations 误杀合法单生态或 registry：${JSON.stringify(okEco)}`

    // 3. 守卫 3（文档字节上限 + 600 字符单行上限）：正反双向（排除代码块/纯 URL/表分隔线）
    const docDir = tmpProject({})
    try {
      mkdirSync(join(docDir, 'references'), { recursive: true })
      mkdirSync(join(docDir, 'kit', 'skills', 'demo'), { recursive: true })
      const longUrl = `https://example.com/${'a'.repeat(620)}`
      const longSep = `| ${'-'.repeat(620)} |`
      const longCode = '```js\n' + 'x'.repeat(650) + '\n```'
      writeFileSync(join(docDir, 'references', 'ok.md'), `# OK\n\n${longUrl}\n${longSep}\n${longCode}\n`, 'utf8')
      const okDocs = scanDocBudgetViolations(docDir)
      if (okDocs.violations.length > 0) return `scanDocBudgetViolations 误杀代码块/URL/分隔线：${JSON.stringify(okDocs.violations)}`

      writeFileSync(join(docDir, 'references', 'bad-line.md'), `# Bad\n\n${'长'.repeat(605)}\n`, 'utf8')
      writeFileSync(join(docDir, 'references', 'bad-bytes.md'), `# Big\n\n${`${'b'.repeat(200)}\n`.repeat(180)}`, 'utf8')
      writeFileSync(join(docDir, 'kit', 'skills', 'demo', 'SKILL.md'), `# Demo\n\n${'词'.repeat(610)}\n`, 'utf8')
      const badDocs = scanDocBudgetViolations(docDir)
      const kinds = new Set(badDocs.violations.map((v) => v.kind))
      if (!kinds.has('doc-line-too-long') || !kinds.has('ref-max-bytes')) {
        return `scanDocBudgetViolations 未捕获超长行或超字节参考文档：${JSON.stringify(badDocs.violations)}`
      }
      if (!badDocs.violations.some((v) => v.rel === 'kit/skills/demo/SKILL.md')) {
        return `scanDocBudgetViolations 未校验 kit/skills/*/SKILL.md 单行上限：${JSON.stringify(badDocs.violations)}`
      }

      // 4. 守卫 1（Slice 1 15 组非导出核心原语私拷贝拦截）
      const fakeRepo = tmpProject({
        'kit/skills/lib/copycat.mjs': 'function defaultSleep(ms) { return ms }\nexport const x = defaultSleep(1)\n',
      })
      try {
        const dupRes = runKernelParityChecks({ ROOT: fakeRepo })
        if (!dupRes.failures.some((m) => m.includes('defaultSleep'))) {
          return `守卫 1 未拦截非导出核心原语私拷贝 defaultSleep：${JSON.stringify(dupRes.failures)}`
        }
      } finally {
        rmTree(fakeRepo)
      }
      return true
    } finally {
      rmTree(docDir)
    }
  }])
}
