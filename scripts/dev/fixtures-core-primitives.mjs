/**
 * fixtures-core-primitives.mjs —— Slice 1 核心原语（生态注册表、路径意图内核、
 * 单调 AGENTS.md 三分预算、customized Dev Profile 与宿主目录清理）正反双向行为断言。
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { parseAgentsProfile } from '../../kit/skills/lib/profile.mjs'
import { collectConfiguredTestEntries } from '../../kit/skills/lib/suite-inventory.mjs'
import { auditDoc, triageTask } from '../../kit/skills/dev-plan/scripts/doc-audit.mjs'
import { isPureDocPath as triageIsPureDocPath } from '../../kit/skills/dev-plan/scripts/triage-rules.mjs'
import { measureAgentsBytes } from '../lib/protocol.mjs'
import { rmTree, runAbsAsync, SKILL_ROOT, tmpProject } from './fixtures-helpers.mjs'

const GOVERN_SCRIPT = 'kit/skills/dev-govern/scripts/govern-audit.mjs'

function buildAgentsWithSizes({ managedPayload = '', customPayload = '', devProfileCustomized = false } = {}) {
  const dpTag = devProfileCustomized ? 'Dev Profile customized' : 'Dev Profile'
  return [
    '# Demo — 项目工程契约（每次会话自动读）',
    '',
    'AI 新会话先读本文件，只写现状。',
    '',
    '<!-- project-forge: begin 意图路由 -->',
    '## 意图路由',
    managedPayload || '- 默认路由说明。',
    '<!-- project-forge: end 意图路由 -->',
    '',
    `<!-- project-forge: begin ${dpTag} -->`,
    '## Dev Profile',
    '```yaml',
    'quick-test: node --version',
    'full-test: node --version',
    'smoke-verify: none',
    'merge-gate: none',
    'arch-rules: none',
    'high-risk: AGENTS.md',
    'do-not-edit: none',
    '```',
    `<!-- project-forge: end Dev Profile -->`,
    '',
    '<!-- project-forge: begin 项目定位 -->',
    '## 项目定位',
    customPayload || '示例项目定位说明。',
    '<!-- project-forge: end 项目定位 -->',
    '',
  ].join('\n')
}

export function registerCorePrimitivesCases(cases) {
  cases.push(['[S1-C1] ecosystem-registry 唯一声明源与未知语言回退 null', async () => {
    const eco = await import('../../kit/skills/lib/ecosystem-registry.mjs')
    if (eco.classifyEcosystemByExt('src/app.rs') !== 'rust') {
      return `预期 .rs -> rust，实际 ${eco.classifyEcosystemByExt('src/app.rs')}`
    }
    if (eco.classifyEcosystemByExt('src/index.tsx') !== 'node') {
      return `预期 .tsx -> node，实际 ${eco.classifyEcosystemByExt('src/index.tsx')}`
    }
    if (eco.classifyEcosystemByExt('src/custom.xyz') !== null) {
      return `未知扩展名必须返回 null，实际 ${eco.classifyEcosystemByExt('src/custom.xyz')}`
    }
    if (eco.classifyEcosystemByManifest('Cargo.toml') !== 'rust') {
      return `预期 Cargo.toml -> rust，实际 ${eco.classifyEcosystemByManifest('Cargo.toml')}`
    }
    if (eco.classifyEcosystemByManifest('Unknown.manifest') !== null) {
      return `未知清单必须返回 null，实际 ${eco.classifyEcosystemByManifest('Unknown.manifest')}`
    }
    if (!eco.isTestFilePath('tests/core_test.go') || !eco.isTestFilePath('src/foo.test.ts')) {
      return '标准测试路径未被 isTestFilePath 识别'
    }
    if (eco.isTestFilePath('src/core.go') || eco.isTestFilePath('docs/specs/261201-demo-spec.md')) {
      return '普通源码或 docs/specs 规划文档被误判为测试文件'
    }
    if (!eco.PURE_DOC_EXT_RE.test('README.md') || eco.PURE_DOC_EXT_RE.test('src/app.mjs')) {
      return 'PURE_DOC_EXT_RE 正反判定异常'
    }
    if (!eco.IMAGE_EXT_RE.test('shot.webp') || eco.IMAGE_EXT_RE.test('src/app.ts')) {
      return 'IMAGE_EXT_RE 正反判定异常'
    }
    const rustProf = eco.getLangProfile('rs')
    if (!rustProf || rustProf.id !== 'rust') {
      return `getLangProfile("rs") 异常：${JSON.stringify(rustProf)}`
    }
    if (eco.getLangProfile('unknown_lang_xyz') !== null) {
      return '未知语言 getLangProfile 必须返回 null'
    }
    return true
  }])

  cases.push(['[S1-C2a] 中英文否定语境预处理覆盖 triage 与转折保留', async () => {
    const { stripNegatedClauses } = await import('../../kit/skills/lib/path-intent.mjs')
    const strippedZh = stripNegatedClauses('仅改 README 文档，不改外部契约')
    if (/外部契约/.test(strippedZh)) return `中文否定子句未剥离：${strippedZh}`
    const keptContrastZh = stripNegatedClauses('不改旧接口，但新增公开 API 外部契约')
    if (!/外部契约/.test(keptContrastZh)) return `中文转折后实质内容被误吞：${keptContrastZh}`

    const strippedEn = stripNegatedClauses('Update README docs without changing external contract')
    if (/external contract/i.test(strippedEn)) return `英文否定子句未剥离：${strippedEn}`
    const keptContrastEn = stripNegatedClauses('no contract change for legacy, but breaking change in v2 schema')
    if (!/breaking change/i.test(keptContrastEn)) return `英文转折后实质内容被误吞：${keptContrastEn}`

    const negResZh = triageTask({ summary: '仅改 README.md 错别字，不改外部契约', paths: ['README.md'] })
    if (negResZh.caseType === 4 || negResZh.caseType === 5) {
      return `否定语境被误升 Case ${negResZh.caseType}：${JSON.stringify(negResZh)}`
    }
    const negResEn = triageTask({ summary: 'Update README.md phrasing without changing external contract', paths: ['README.md'] })
    if (negResEn.caseType === 4 || negResEn.caseType === 5) {
      return `英文否定语境被误升 Case ${negResEn.caseType}`
    }
    const contrastRes = triageTask({ summary: '不改旧接口，但新增公开外部契约与跨模块协议变更', paths: ['src/api.mjs'] })
    if (contrastRes.caseType !== 4) {
      return `含转折的新增外部契约必须判 Case 4，实际 Case ${contrastRes.caseType}`
    }
    return true
  }])

  cases.push(['[S1-C2b-e] URI/Windows盘符/monorepo回退/(new)父目录闭包/纯文档目录/测试命令意图', async () => {
    const pi = await import('../../kit/skills/lib/path-intent.mjs')
    const { isTestCommandIntent } = await import('../../kit/skills/lib/command-lex.mjs')

    if (!pi.isUriWithScheme('classpath:application.yml') || !pi.isUriWithScheme('jar:file:///a.jar!/b') || !pi.isUriWithScheme('urn:isbn:123456')) {
      return 'RFC 3986 URI 未被 isUriWithScheme 识别'
    }
    if (pi.isUriWithScheme('C:\\work\\app.mjs') || pi.isUriWithScheme('D:/work/app.mjs') || pi.isUriWithScheme('src/app.mjs')) {
      return 'Windows 盘符或普通相对路径被误判为 URI'
    }
    if (!pi.isPureDocPath('docs/todo') || !triageIsPureDocPath('docs/todo')) {
      return 'isPureDocPath("docs/todo") 必须返回 true（含 triage-rules 重导出）'
    }
    if (pi.isPureDocPath('src/index.mjs') || pi.isPureDocPath('AGENTS.md')) {
      return 'isPureDocPath 误放行代码或 AGENTS.md'
    }

    const closure = pi.buildImplicitNewDirClosure(['src/core/nested/engine.mjs', '../escape/evil.mjs'])
    if (!closure.has('src') || !closure.has('src/core') || !closure.has('src/core/nested')) {
      return `隐式新建父目录闭包缺失：${JSON.stringify([...closure])}`
    }
    if ([...closure].some((d) => d.includes('..') || d.includes('escape'))) {
      return `隐式父目录闭包越界放行了路径穿越：${JSON.stringify([...closure])}`
    }

    const dir = tmpProject({
      'package.json': JSON.stringify({ name: 'mono-demo', workspaces: ['packages/*'] }),
      'packages/web/package.json': JSON.stringify({ name: '@mono/web' }),
      'packages/web/src/app.ts': 'export const app = 1\n',
      'scripts/bundle-windows.ps1': 'Write-Host "bundle"\n',
      'scripts/install.sh': '#!/bin/sh\necho install\n',
      'scripts/welcome-first-contribution.py': 'print("hi")\n',
      'scripts/run-tests.mjs': 'import assert from "node:assert/strict"\nassert.equal(1, 1)\n',
      'docs/todo/261201-demo-todo.md': [
        '---',
        'kind: todo',
        'title: 路径意图验证',
        'status: active',
        'created: 2026-12-01',
        'updated: 2026-12-01',
        'issue: null',
        'owner: tester',
        'plan_mode: autonomous',
        'task_id: demo-todo',
        '---',
        '# 路径意图验证',
        '',
        '## 任务范围与验证基准',
        '- 影响路径：`src/brand-new/sub/engine.mjs (new)`、`src/app.ts`',
        '- 参考协议：`classpath:application.yml`、`jar:file:///app.jar!/boot.yml`、`urn:isbn:9780131103627`',
        '- 后续复用：`src/brand-new/sub/engine.mjs`',
        '- 门型与回滚路径：`two-way`，通过 `git revert` 回滚。',
        '',
        '## 验收标准与执行清单',
        '<!-- criteria:start -->',
        '- [ ] C1: 运行 `node scripts/run-tests.mjs` 退出码 0。',
        '<!-- criteria:end -->',
        '',
        '## 执行步骤',
        '| 步骤 | 做什么 | 怎么验 |',
        '| --- | --- | --- |',
        '| 1 | 实现 `src/brand-new/sub/engine.mjs` | 运行 `node scripts/run-tests.mjs` |',
        '',
      ].join('\n'),
    })
    try {
      const okAudit = auditDoc({ repoRoot: dir, file: 'docs/todo/261201-demo-todo.md' })
      const badCodes = okAudit.errors.filter((e) => ['NEW_PATH_MISSING_PARENT', 'HALLUCINATED_PATH'].includes(e.code))
      if (badCodes.length > 0) {
        return `合法 URI/monorepo/(new) 嵌套路径误报：${JSON.stringify(badCodes)}`
      }

      const badDoc = join(dir, 'docs/todo/261201-bad-todo.md')
      const badContent = readFileSync(join(dir, 'docs/todo/261201-demo-todo.md'), 'utf8')
        + '\n- 坏路径引用：`src/does-not-exist-anywhere.mjs`\n- 越界新建：`../outside/evil.mjs (new)`\n'
      const { writeFileSync } = await import('node:fs')
      writeFileSync(badDoc, badContent, 'utf8')
      const badAudit = auditDoc({ repoRoot: dir, file: 'docs/todo/261201-bad-todo.md' })
      if (!badAudit.errors.some((e) => e.code === 'HALLUCINATED_PATH' && e.path === 'src/does-not-exist-anywhere.mjs')) {
        return `真实坏路径未被拦截：${JSON.stringify(badAudit.errors)}`
      }
      if (!badAudit.errors.some((e) => e.code === 'NEW_PATH_MISSING_PARENT' && String(e.path).includes('outside'))) {
        return `越界新建路径未被拦截：${JSON.stringify(badAudit.errors)}`
      }

      if (isTestCommandIntent('pwsh scripts/bundle-windows.ps1')) return 'bundle-windows.ps1 不应判为测试命令'
      if (isTestCommandIntent('bash scripts/install.sh')) return 'install.sh 不应判为测试命令'
      if (isTestCommandIntent('python3 scripts/welcome-first-contribution.py')) return 'welcome-first-contribution.py 不应判为测试命令'
      if (!isTestCommandIntent('node scripts/run-tests.mjs')) return 'node scripts/run-tests.mjs 应判为测试命令'

      const files = [
        { rel: 'scripts/bundle-windows.ps1', name: 'bundle-windows.ps1' },
        { rel: 'scripts/install.sh', name: 'install.sh' },
        { rel: 'scripts/welcome-first-contribution.py', name: 'welcome-first-contribution.py' },
        { rel: 'scripts/run-tests.mjs', name: 'run-tests.mjs' },
      ]
      const { configuredTestEntries } = collectConfiguredTestEntries(dir, files, [
        'pwsh scripts/bundle-windows.ps1',
        'bash scripts/install.sh',
        'python3 scripts/welcome-first-contribution.py',
        'node scripts/run-tests.mjs',
      ])
      if (configuredTestEntries.includes('scripts/bundle-windows.ps1')
        || configuredTestEntries.includes('scripts/install.sh')
        || configuredTestEntries.includes('scripts/welcome-first-contribution.py')) {
        return `非测试脚本被误纳入 configuredTestEntries：${JSON.stringify(configuredTestEntries)}`
      }
      if (!configuredTestEntries.includes('scripts/run-tests.mjs')) {
        return `真实测试脚本未纳入 configuredTestEntries：${JSON.stringify(configuredTestEntries)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[S1-C3] 单调 assessAgentsBudget、无反转分级与 customized Dev Profile', async () => {
    const toolOwned = await import('../../kit/skills/lib/tool-owned.mjs')
    if (toolOwned.AGENTS_MANAGED_WARN_BYTES !== 22 * 1024) {
      return `AGENTS_MANAGED_WARN_BYTES 应为 22528，实际 ${toolOwned.AGENTS_MANAGED_WARN_BYTES}`
    }

    const text297 = buildAgentsWithSizes({ customPayload: 'A'.repeat(29400) })
    const b297 = toolOwned.assessAgentsBudget(text297)
    if (b297.level !== 'info' || b297.code !== 'total-near-30kb') {
      return `29.7KB 应为 info/total-near-30kb，实际 ${JSON.stringify(b297)}`
    }

    const text31 = buildAgentsWithSizes({ customPayload: 'B'.repeat(31200) })
    const b31 = toolOwned.assessAgentsBudget(text31)
    if (b31.level !== 'info' || b31.code !== 'total-over-30kb-brownfield') {
      return `31KB 应为 info/total-over-30kb-brownfield，实际 ${JSON.stringify(b31)}`
    }

    const textNearManaged = buildAgentsWithSizes({ managedPayload: 'M'.repeat(23000) })
    const bNear = toolOwned.assessAgentsBudget(textNearManaged)
    if (bNear.level !== 'medium' || bNear.code !== 'managed-near-24kb') {
      return `managed 23KB 应为 medium/managed-near-24kb，实际 ${JSON.stringify(bNear)}`
    }
    const szNear = measureAgentsBytes(textNearManaged)
    if (!szNear.warn || szNear.oversize) {
      return `measureAgentsBytes near-24kb 口径异常：${JSON.stringify(szNear)}`
    }

    const textOverManaged = buildAgentsWithSizes({ managedPayload: 'X'.repeat(25200) })
    const bOver = toolOwned.assessAgentsBudget(textOverManaged)
    if (bOver.level !== 'critical' || bOver.code !== 'managed-over-24kb') {
      return `managed >24KB 应为 critical/managed-over-24kb，实际 ${JSON.stringify(bOver)}`
    }

    // 端到端验证 govern-docs 对 29.7KB 报 info（消除反转）且 customized Dev Profile 正常解析
    const dir = tmpProject({
      'README.md': '# Demo\n\nSimple demo repository for budget verification.\n',
      'AGENTS.md': buildAgentsWithSizes({ customPayload: 'A'.repeat(29400), devProfileCustomized: true }),
    })
    try {
      const prof = parseAgentsProfile(dir)
      if (!prof.hasDevProfile || prof.quickTest !== 'node --version') {
        return `customized Dev Profile 解析失败：${JSON.stringify(prof)}`
      }
      const gov = await runAbsAsync(GOVERN_SCRIPT, ['audit', dir, '--categories', 'docs', '--json'])
      const govJson = JSON.parse(gov.stdout)
      const nearF = (govJson.findings ?? []).find((f) => f.id === 'docs.agents-near-24kb')
      if (!nearF || nearF.severity !== 'info') {
        return `govern-docs 对 29.7KB 应报 info 而非 medium：${JSON.stringify(nearF)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[S1-C4] doc-graph 零宿主目录名硬编码且通用隐藏目录仍忽略', async () => {
    const docGraphPath = join(SKILL_ROOT, 'kit', 'skills', 'lib', 'doc-graph.mjs')
    const src = readFileSync(docGraphPath, 'utf8')
    const forbiddenTokens = ['clau' + 'de', 'cur' + 'sor', 'co' + 'dex', 'wind' + 'surf', 'gem' + 'ini']
    for (const tok of forbiddenTokens) {
      if (new RegExp(`\\b${tok}\\b`, 'i').test(src)) {
        return `doc-graph.mjs 仍包含硬编码宿主名：${tok}`
      }
    }
    const { markdownTargetExists } = await import('../../kit/skills/lib/doc-graph.mjs')
    const dir = tmpProject({ 'README.md': '# Demo\n' })
    try {
      const hiddenProbe = `.${'clau' + 'de'}/rules.md`
      if (!markdownTargetExists(dir, join(dir, 'README.md'), hiddenProbe)) {
        return '通用隐藏目录链接未被 markdownTargetExists 豁免'
      }
      if (markdownTargetExists(dir, join(dir, 'README.md'), 'docs/missing-real-doc.md')) {
        return '真实断链被误放行'
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])
}
