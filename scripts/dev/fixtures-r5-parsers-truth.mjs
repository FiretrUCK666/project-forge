/**
 * fixtures-r5-parsers-truth.mjs —— R5-2 8 项解析、初始化、Visual Brief 真相源、审计与 CI 嗅探根因正反双向断言。
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { stripLeadingDocDatePrefix } from '../../kit/skills/lib/doc-frontmatter.mjs'
import { extractContractClaims, stripOuterYamlQuotes } from '../../kit/skills/lib/doc-facts.mjs'
import { buildDocFilename as buildDocFilenameFromDocs } from '../../kit/skills/lib/docs.mjs'
import { parseAgentsProfile } from '../../kit/skills/lib/profile.mjs'
import { extractStructuredCiSteps, scanNeutralCiSteps } from '../../kit/skills/lib/profile-sniffer-ci.mjs'
import { computeChildSlicesWithWaves, projectVisualBriefViewModel, resolveFileDiffStatuses } from '../../kit/skills/lib/visual/index.mjs'
import { collectPlaceholderErrors } from '../../kit/skills/dev-plan/scripts/doc-audit-helpers.mjs'
import { initDoc } from '../../kit/skills/dev-plan/scripts/doc-plan-ops.mjs'
import { claimsOf, verifyClaims } from '../lib/claims.mjs'
import { ensureInitialRepoAdapter } from '../lib/equip-runtime.mjs'
import { gitCommitFast, gitInit, rmTree, runAbsAsync, tmpProject } from './fixtures-helpers.mjs'

const DOC_PLAN = 'kit/skills/dev-plan/scripts/doc-plan.mjs'

export function registerR5ParsersTruthCases(cases) {
  // 1. Dev Profile 带引号 YAML 命令解析
  cases.push(['[R5-2-1] Dev Profile 带引号 YAML 命令剥离、转义反转义与 CWD/scriptRefs 提取（正反双向）', async () => {
    // 正面：成对双/单引号与安全反转义
    if (stripOuterYamlQuotes('"cd trust-gateway-be && node tools/lint/check.mjs"') !== 'cd trust-gateway-be && node tools/lint/check.mjs') {
      return `双引号剥离失败：${stripOuterYamlQuotes('"cd trust-gateway-be && node tools/lint/check.mjs"')}`
    }
    if (stripOuterYamlQuotes("'cd web && npm run test:ci'") !== 'cd web && npm run test:ci') {
      return `单引号剥离失败：${stripOuterYamlQuotes("'cd web && npm run test:ci'")}`
    }
    const dqEscaped = stripOuterYamlQuotes('"node -e \\"console.log(\'a\\\\\\\\b\')\\""')
    if (dqEscaped !== 'node -e "console.log(\'a\\\\b\')"') {
      return `双引号反转义异常：${dqEscaped}`
    }
    if (stripOuterYamlQuotes("'echo ''hello'''") !== "echo 'hello'") {
      return `单引号 '' 反转义异常：${stripOuterYamlQuotes("'echo ''hello'''")}`
    }

    // 反面：非成对外层引号（两个独立带引号片段）严禁剥首尾
    const unpairedDq = '"cd a" && "cd b"'
    if (stripOuterYamlQuotes(unpairedDq) !== unpairedDq) {
      return `非成对双引号被错误剥除：${stripOuterYamlQuotes(unpairedDq)}`
    }
    const unpairedSq = "'a' && 'b'"
    if (stripOuterYamlQuotes(unpairedSq) !== unpairedSq) {
      return `非成对单引号被错误剥除：${stripOuterYamlQuotes(unpairedSq)}`
    }

    const dir = tmpProject({
      'trust-gateway-be/tools/lint/check.mjs': 'console.log("ok")\n',
      'web/package.json': JSON.stringify({ name: 'web', scripts: { 'test:ci': 'node -e "process.exit(0)"' } }),
      'AGENTS.md': [
        '# quoted-profile',
        '',
        '## Dev Profile',
        '```yaml',
        'quick-test: "cd trust-gateway-be && node tools/lint/check.mjs"',
        "full-test: 'cd web && npm run test:ci'",
        'smoke-verify: "none"',
        'merge-gate: "node -e \\"process.exit(0)\\""',
        '```',
      ].join('\n'),
    })
    try {
      const agentsText = readFileSync(join(dir, 'AGENTS.md'), 'utf8')
      const claims = extractContractClaims(agentsText)
      if (!claims.paths.includes('trust-gateway-be/tools/lint/check.mjs')) {
        return `extractContractClaims 未拆出带引号命令路径：${JSON.stringify(claims)}`
      }
      if (!claims.scriptRefs.some((r) => r.cwd === 'web' && r.script === 'test:ci')) {
        return `extractContractClaims 未拆出带引号命令 scriptRef：${JSON.stringify(claims.scriptRefs)}`
      }
      const prof = parseAgentsProfile(dir)
      if (prof.quickTest !== 'cd trust-gateway-be && node tools/lint/check.mjs'
        || prof.fullTest !== 'cd web && npm run test:ci'
        || !prof.explicitNone.has('smoke-verify')
        || prof.mergeGate !== 'node -e "process.exit(0)"') {
        return `parseAgentsProfile 带引号命令解析异常：${JSON.stringify(prof)}`
      }

      // 反面：带引号命令引用了不存在的脚本路径时 verifyClaims 必须报 missing
      const badText = '## Dev Profile\n```yaml\nquick-test: "cd trust-gateway-be && node tools/lint/missing.mjs"\n```\n'
      const badRes = verifyClaims(badText, { conventions: { defaultBranch: 'main' } }, (rel) => existsSync(join(dir, rel)))
      const pathRes = badRes.find((r) => r.id === 'claim.path')
      if (!pathRes || pathRes.ok || pathRes.level !== 'missing') {
        return `带引号 Dev Profile 缺失路径未报 missing：${JSON.stringify(pathRes)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // 2. 纯手写 0 受管区 AGENTS.md 契约降级与占位路径过滤
  cases.push(['[R5-2-2] 纯手写 0 受管区 AGENTS.md 非权威节降级 notice、权威节保持阻断与占位路径过滤（正反双向）', async () => {
    // 正面一：占位示例路径过滤
    const placeholderDoc = [
      '# Handwritten Project',
      '',
      '## Architecture',
      'Add modules like `src/some_module.rs`, `src/some_module/mod.rs`, `path/to/file.rs`, `foo/bar.ts`.',
    ].join('\n')
    const phClaims = claimsOf(placeholderDoc)
    if (phClaims.paths.length > 0) {
      return `占位示例路径未被过滤：${JSON.stringify(phClaims.paths)}`
    }

    // 正面二：0 受管区手写 AGENTS.md（含 ## Dev Profile 或 ## 节标题），散文里的旧路径降级为 notice
    const proseOnlyMissing = [
      '# Handwritten Project',
      '',
      '## Dev Profile',
      '```yaml',
      'quick-test: node scripts/ok.mjs',
      '```',
      '',
      '## Historical Notes',
      'Legacy entrypoint was `src/legacy_removed_handler.rs` before refactor.',
    ].join('\n')
    const existsFn = (rel) => rel === 'scripts/ok.mjs'
    const downgraded = verifyClaims(proseOnlyMissing, { conventions: { defaultBranch: 'main' } }, existsFn)
    const downgradedPath = downgraded.find((r) => r.id === 'claim.path')
    if (!downgradedPath || downgradedPath.level !== 'notice') {
      return `0 受管区手写 AGENTS.md 非权威散文旧路径未降级为 notice：${JSON.stringify(downgradedPath)}`
    }

    const noProfileSections = [
      '# Pure Handwritten Handbook',
      '',
      '## Overview',
      'See `src/old_example_entry.rs` for how handlers used to look.',
    ].join('\n')
    const downgradedNoProf = verifyClaims(noProfileSections, {}, () => false)
    const npPath = downgradedNoProf.find((r) => r.id === 'claim.path')
    if (!npPath || npPath.level !== 'notice') {
      return `无 Dev Profile 的纯手写分节 AGENTS.md 未降级为 notice：${JSON.stringify(npPath)}`
    }

    // 反面一：缺失路径位于权威 ## Dev Profile 或 ## 环境与构建验证 时必须维持 missing
    const badProfileDoc = [
      '# Handwritten Project',
      '',
      '## Dev Profile',
      '```yaml',
      'quick-test: node scripts/missing-check.mjs',
      '```',
    ].join('\n')
    const badProfRes = verifyClaims(badProfileDoc, {}, existsFn).find((r) => r.id === 'claim.path')
    if (!badProfRes || badProfRes.ok || badProfRes.level !== 'missing') {
      return `权威 Dev Profile 缺失路径误降级为 notice：${JSON.stringify(badProfRes)}`
    }

    // 反面二：无 ## 节标题的裸片段维持 missing（保护既有契约）
    const bareDoc = '# Pure\n\nRun `src/nonexistent.mjs`.\n'
    const bareRes = verifyClaims(bareDoc, {}, () => false).find((r) => r.id === 'claim.path')
    if (!bareRes || bareRes.ok || bareRes.level !== 'missing') {
      return `无 ## 节标题的裸片段不应降级：${JSON.stringify(bareRes)}`
    }
    return true
  }])

  // 3. 初始 adapter.json 权威根 TDD 识别
  cases.push(['[R5-2-3] ensureInitialRepoAdapter 按权威优先级探测根 TDD 并保护已有配置（正反双向）', async () => {
    const scenarios = [
      { files: { 'docs/TDD.md': '# tdd', 'ARCHITECTURE.md': '# arch', 'Trust-Gateway-TDD.md': '# gw' }, expected: 'docs/TDD.md' },
      { files: { 'ARCHITECTURE.md': '# arch', 'docs/ARCHITECTURE.md': '# da', 'Trust-Gateway-TDD.md': '# gw' }, expected: 'ARCHITECTURE.md' },
      { files: { 'docs/ARCHITECTURE.md': '# da', 'Trust-Gateway-TDD.md': '# gw' }, expected: 'docs/ARCHITECTURE.md' },
      { files: { 'README.md': '# r', 'Trust-Gateway-TDD.md': '# gw' }, expected: 'Trust-Gateway-TDD.md' },
      { files: { 'README.md': '# r', 'SystemTDDGuide.md': '# g' }, expected: 'SystemTDDGuide.md' },
      { files: { 'README.md': '# r' }, expected: 'docs/TDD.md' },
    ]
    for (const sc of scenarios) {
      const dir = tmpProject(sc.files)
      try {
        const res = ensureInitialRepoAdapter(dir)
        if (!res.created) return `首次创建 adapter.json 返回 created=false：${JSON.stringify(res)}`
        const adp = JSON.parse(readFileSync(join(dir, '.project-forge', 'adapter.json'), 'utf8'))
        if (adp?.docs?.architecture !== sc.expected) {
          return `docs.architecture 识别优先级错误：expected=${sc.expected}, actual=${adp?.docs?.architecture}`
        }
      } finally {
        rmTree(dir)
      }
    }

    // 反面：已有 adapter.json 绝不覆盖
    const existingDir = tmpProject({
      'Trust-Gateway-TDD.md': '# gw',
      '.project-forge/adapter.json': JSON.stringify({ schemaVersion: 2, docs: { architecture: 'CUSTOM.md' } }),
    })
    try {
      const second = ensureInitialRepoAdapter(existingDir)
      if (second.created !== false) return `已有 adapter.json 却被标记 created=true`
      const adp = JSON.parse(readFileSync(join(existingDir, '.project-forge', 'adapter.json'), 'utf8'))
      if (adp.docs.architecture !== 'CUSTOM.md') return `已有 adapter.json 被覆盖：${JSON.stringify(adp)}`
    } finally {
      rmTree(existingDir)
    }
    return true
  }])

  // 4. 双重 YYMMDD-YYMMDD- 与 C1: C1: 去重
  cases.push(['[R5-2-4] stripLeadingDocDatePrefix 剥离重复日期前缀与 C1: C1: 验收标准去重（正反双向）', async () => {
    if (stripLeadingDocDatePrefix('261203-auth') !== 'auth' || stripLeadingDocDatePrefix('261203-261203-auth') !== 'auth') {
      return `stripLeadingDocDatePrefix 剥离失败`
    }
    if (stripLeadingDocDatePrefix('261203') !== '261203' || stripLeadingDocDatePrefix('261203-') !== '261203-') {
      return `stripLeadingDocDatePrefix 空余保护失效`
    }
    const fn = buildDocFilenameFromDocs({ date: '261203', slug: '261203-261203-auth-spec', kind: 'spec' })
    if (fn !== '261203-auth-spec.md') return `buildDocFilename 仍残留重复日期或后缀：${fn}`

    const dir = tmpProject({ 'README.md': '# dup-test\n\n测试文档文件名与标准编号去重。\n' })
    gitInit(dir)
    gitCommitFast(dir, 'chore: init')
    try {
      const initRes = await initDoc({
        repoRoot: dir, mainRoot: dir, gitDir: join(dir, '.git'), isGit: true,
        kind: 'pair', slug: '261203-261203-auth', title: 'Auth Fix', owner: 'tester',
        inPlace: true, criteria: ['C1: 剥离重复前缀', 'C2：保留中间 C1 描述', '保留纯文本条目'],
      })
      if (initRes.files.some((f) => /\d{6}-\d{6}-/.test(f))) {
        return `initDoc 仍生成双重日期前缀：${JSON.stringify(initRes.files)}`
      }
      const specText = readFileSync(join(dir, initRes.files[0]), 'utf8')
      if (/C\d+:\s*C\d+[:：]/.test(specText)) {
        return `initDoc 仍生成双重 C1: C1: 前缀：\n${specText}`
      }
      if (!specText.includes('- [ ] C1: 剥离重复前缀') || !specText.includes('- [ ] C2: 保留中间 C1 描述') || !specText.includes('- [ ] C3: 保留纯文本条目')) {
        return `criteria 渲染异常：\n${specText}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // 5. --decision 改归 multiFlags
  cases.push(['[R5-2-5] doc-plan --decision 多值累加（note/triage/brief/clarify）与空值阻断（正反双向）', async () => {
    const dir = tmpProject({
      'README.md': '# dec-multi\n\n多决策参数测试仓。\n',
      'docs/todo/261203-demo-todo.md': [
        '---',
        'kind: todo',
        'title: Demo Todo',
        'status: draft',
        'created: 2026-12-03',
        'updated: 2026-12-03',
        'owner: tester',
        'approved: false',
        '---',
        '# Demo Todo',
        '- [ ] C1: 验证基础行为',
        '## 待拍板问题',
        '- 待确认：策略待定',
      ].join('\n'),
    })
    gitInit(dir)
    gitCommitFast(dir, 'chore: init')
    try {
      const noteRes = await runAbsAsync(DOC_PLAN, ['note', '--topic', 'multi-dec', '--decision', 'D1: use sqlite', '--decision', 'D2: zero deps', '--json'], { cwd: dir })
      if (noteRes.status !== 0) return `note 失败：${noteRes.stderr}`
      const noteJson = JSON.parse(noteRes.stdout)
      if (!noteJson.preInit.decisions.includes('D1: use sqlite') || !noteJson.preInit.decisions.includes('D2: zero deps')) {
        return `note --decision 多值未全部保留：${JSON.stringify(noteJson.preInit.decisions)}`
      }

      const triRes = await runAbsAsync(DOC_PLAN, ['triage', '--summary', 'multi decision test', '--topic', 'tri-dec', '--decision', 'T1', '--decision', 'T2', '--json'], { cwd: dir })
      if (triRes.status !== 0) return `triage 失败：${triRes.stderr}`
      const triJson = JSON.parse(triRes.stdout)
      if (!triJson.activeTopic?.decisions?.includes('T1') || !triJson.activeTopic?.decisions?.includes('T2')) {
        return `triage --decision 多值丢失：${JSON.stringify(triJson.activeTopic)}`
      }

      const brRes = await runAbsAsync(DOC_PLAN, ['brief', '--topic', 'br-dec', '--title', 'Brief Dec', '--decision', 'B1', '--decision', 'B2', '--json'], { cwd: dir })
      if (brRes.status !== 0) return `brief 失败：${brRes.stderr}`
      const brJson = JSON.parse(brRes.stdout)
      if (!brJson.sidecar.decisions.includes('B1') || !brJson.sidecar.decisions.includes('B2')) {
        return `brief --decision 多值丢失：${JSON.stringify(brJson.sidecar.decisions)}`
      }

      const clRes = await runAbsAsync(DOC_PLAN, ['clarify', '--file', 'docs/todo/261203-demo-todo.md', '--decision', '采用策略 A', '--decision', '保留回退钩子', '--by', 'user', '--json'], { cwd: dir })
      if (clRes.status !== 0) return `clarify 多 --decision 失败：${clRes.stderr || clRes.stdout}`
      const clJson = JSON.parse(clRes.stdout)
      if (!clJson.entry.includes('采用策略 A') || !clJson.entry.includes('保留回退钩子')) {
        return `clarify 多 --decision 收敛异常：${JSON.stringify(clJson)}`
      }

      // 反面：clarify 省略 --decision 时不能把空数组 [] 当真放行
      const emptyCl = await runAbsAsync(DOC_PLAN, ['clarify', '--file', 'docs/todo/261203-demo-todo.md', '--json'], { cwd: dir })
      if (emptyCl.status === 0) return 'clarify 缺失 --decision 却退出 0（[] 被误判为真）'
      const emptyNote = await runAbsAsync(DOC_PLAN, ['note', '--json'], { cwd: dir })
      if (emptyNote.status === 0) return 'note 传入空参数却退出 0'
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // 6. Visual Brief 规划文件状态、scoped sliceGraphErrors 与 childSlices 1:1 去重
  cases.push(['[R5-2-6] Visual Brief 规划文件 planned 状态、scoped sliceGraphErrors 与 childSlices 1:1 去重（正反双向）', async () => {
    // Part A: resolveFileDiffStatuses 区分未改动规划文件与真实 Git diff
    const diffDir = tmpProject({
      'src/existing.mjs': 'export const x = 1\n',
      'src/to_delete.mjs': 'export const y = 2\n',
    })
    gitInit(diffDir)
    gitCommitFast(diffDir, 'chore: base')
    try {
      const plannedTruth = resolveFileDiffStatuses({
        repoRoot: diffDir,
        scopeFiles: ['src/existing.mjs', 'src/new_planned.mjs'],
      })
      if (plannedTruth['src/existing.mjs'] !== 'planned' || plannedTruth['src/new_planned.mjs'] !== 'planned-add') {
        return `纯规划未改动文件被误标为已修改/已新增：${JSON.stringify(plannedTruth)}`
      }
      // 真实修改后必须切为 modified / added / removed
      writeFileSync(join(diffDir, 'src/existing.mjs'), 'export const x = 2\n', 'utf8')
      writeFileSync(join(diffDir, 'src/new_planned.mjs'), 'export const z = 3\n', 'utf8')
      rmSync(join(diffDir, 'src/to_delete.mjs'))
      const realTruth = resolveFileDiffStatuses({
        repoRoot: diffDir,
        scopeFiles: ['src/existing.mjs', 'src/new_planned.mjs', 'src/to_delete.mjs'],
      })
      if (realTruth['src/existing.mjs'] !== 'modified' || realTruth['src/new_planned.mjs'] !== 'added' || realTruth['src/to_delete.mjs'] !== 'removed') {
        return `真实 Git Diff 状态识别异常：${JSON.stringify(realTruth)}`
      }
    } finally {
      rmTree(diffDir)
    }

    // Part B: scoped sliceGraphErrors + childSlices 1:1 去重
    const briefDir = tmpProject({
      'package.json': '{"name":"scoped-brief","version":"1.0.0"}\n',
      'src/auth.mjs': 'export const auth = 1\n',
      'src/billing.mjs': 'export const billing = 1\n',
      'docs/prd/261203-clean-master-prd.md': [
        '---', 'kind: prd', 'title: Clean Master', 'status: active', 'multi_spec: true', 'approved: true', '---',
        '# Clean Master', '- [ ] C1: 认证改造', '- [ ] C2: 计费改造',
      ].join('\n'),
      'docs/specs/261203-auth-spec.md': [
        '---', 'kind: spec', 'title: Auth Spec', 'status: approved', 'approved: true', 'task_id: auth',
        'related_prd: ../prd/261203-clean-master-prd.md', 'scope_files: [src/auth.mjs]', 'depends_on: []', '---',
        '# Auth Spec', '- [ ] C1: 认证改造',
      ].join('\n'),
      'docs/todo/261203-auth-todo.md': [
        '---', 'kind: todo', 'title: Auth Todo', 'status: active', 'approved: true', 'task_id: 261203-auth',
        'related_prd: ../prd/261203-clean-master-prd.md', 'related_spec: ../specs/261203-auth-spec.md', '---',
        '# Auth Todo', '- [ ] C1: 认证改造',
      ].join('\n'),
      'docs/specs/261203-billing-spec.md': [
        '---', 'kind: spec', 'title: Billing Spec', 'status: approved', 'approved: true', 'task_id: billing',
        'related_prd: ../prd/261203-clean-master-prd.md', 'scope_files: [src/billing.mjs]', 'depends_on: [auth]', '---',
        '# Billing Spec', '- [ ] C2: 计费改造',
      ].join('\n'),
      // 无关历史坏 PRD（缺少 scope_files / depends_on）
      'docs/prd/261101-unrelated-dirty-prd.md': [
        '---', 'kind: prd', 'title: Old Dirty PRD', 'status: active', 'multi_spec: true', '---',
        '# Old Dirty PRD', '- [ ] C1: 老问题',
      ].join('\n'),
      'docs/specs/261101-dirty-slice-spec.md': [
        '---', 'kind: spec', 'title: Old Dirty Slice', 'status: draft', 'task_id: old-dirty',
        'related_prd: ../prd/261101-unrelated-dirty-prd.md', '---',
        '# Old Dirty Slice', '- [ ] C1: 老问题',
      ].join('\n'),
    })
    gitInit(briefDir)
    gitCommitFast(briefDir, 'chore: init')
    try {
      const cleanProj = projectVisualBriefViewModel({
        mainRoot: briefDir,
        workRoot: briefDir,
        sidecar: { briefKey: 'clean-master', kind: 'master-prd', title: 'Clean Master', masterPrdRel: 'docs/prd/261203-clean-master-prd.md' },
      })
      if (cleanProj.liveProjection.childSlices.length !== 2) {
        return `SPEC+Todo 未稳定折叠为 2 条切片（含重复 Todo）：${JSON.stringify(cleanProj.liveProjection.childSlices)}`
      }
      if (!cleanProj.liveProjection.sliceGraphOk || cleanProj.liveProjection.sliceGraphErrors !== 0) {
        return `无关历史 PRD 误差污染了 clean-master 简报：errors=${cleanProj.liveProjection.sliceGraphErrors}`
      }
      // 规划态未修改文件在 fileDiffTruth 中应为 planned
      if (cleanProj.liveProjection.fileDiffTruth['src/auth.mjs'] !== 'planned') {
        return `clean-master 中未改动规划文件未标 planned：${JSON.stringify(cleanProj.liveProjection.fileDiffTruth)}`
      }

      // 反面一：自身所属子切片存在元数据缺失时，scoped sliceGraphErrors 必须报错
      const dirtyProj = projectVisualBriefViewModel({
        mainRoot: briefDir,
        workRoot: briefDir,
        sidecar: { briefKey: 'unrelated-dirty', kind: 'master-prd', title: 'Old Dirty PRD', masterPrdRel: 'docs/prd/261101-unrelated-dirty-prd.md' },
      })
      if (dirtyProj.liveProjection.sliceGraphOk || dirtyProj.liveProjection.sliceGraphErrors === 0) {
        return `自身子切片有错时 scoped sliceGraphErrors 漏报`
      }

      // 反面二：无绑定主文档/master 时兜底全仓 errors
      const unboundProj = projectVisualBriefViewModel({
        mainRoot: briefDir,
        workRoot: briefDir,
        sidecar: { briefKey: 'brand-new-topic', kind: 'topic', topicId: 'brand-new-topic', title: 'Brand New Topic' },
      })
      if (unboundProj.liveProjection.sliceGraphOk || unboundProj.liveProjection.sliceGraphErrors === 0) {
        return `无绑定文档的简报应兜底全仓 sliceEval.errors`
      }

      // 单独单元验证 computeChildSlicesWithWaves 归并带 date 前缀与 relatedSpec
      const collapsed = computeChildSlicesWithWaves({
        masterRel: 'docs/prd/m.md',
        sliceGraph: {
          slices: [
            { kind: 'spec', key: 'auth', rel: 'docs/specs/261203-auth-spec.md', masterRel: 'docs/prd/m.md', dependsOn: [] },
            { kind: 'todo', key: '261203-auth', rel: 'docs/todo/261203-auth-todo.md', masterRel: 'docs/prd/m.md', relatedSpec: 'docs/specs/261203-auth-spec.md', dependsOn: [] },
          ],
        },
      })
      if (collapsed.length !== 1 || collapsed[0].key !== 'auth') {
        return `computeChildSlicesWithWaves 1:1 折叠失败：${JSON.stringify(collapsed)}`
      }
      return true
    } finally {
      rmTree(briefDir)
    }
  }])

  // 7. 零计数与审计统计语境占位词豁免
  cases.push(['[R5-2-7] doc-audit-helpers 零计数与审计统计语境 FIXME/TBD 放行与真实占位阻断（正反双向）', async () => {
    const allowedLines = [
      '| FIXME | 0 处 |',
      '| TBD | 0 |',
      'FIXME 0',
      'TBD 0',
      'FIXME: 0',
      'FIXME：0 处',
      '## 统计 FIXME',
      '- 核验 FIXME 与代码一致性',
      '- 排查 FIXME 残留',
      '- 扫描 FIXME 列表',
      '- FIXME 统计已完成',
      '- FIXME 核验通过',
      '- FIXME 数量为 0',
    ]
    for (const line of allowedLines) {
      const errs = []
      collectPlaceholderErrors(line, line, 1, errs)
      if (errs.some((e) => e.code === 'UNRESOLVED_PLACEHOLDER')) {
        return `合法零计数/审计统计语境被误报 UNRESOLVED_PLACEHOLDER：${line} -> ${JSON.stringify(errs)}`
      }
    }

    const forbiddenLines = [
      'FIXME: 待处理登录鉴权',
      'TBD',
      '待补齐',
      '| FIXME | 3 处 |',
      '排查 FIXME: 待处理边界',
    ]
    for (const line of forbiddenLines) {
      const errs = []
      collectPlaceholderErrors(line, line, 1, errs)
      if (!errs.some((e) => e.code === 'UNRESOLVED_PLACEHOLDER')) {
        return `真实未清理占位漏报 UNRESOLVED_PLACEHOLDER：${line}`
      }
    }
    return true
  }])

  // 8. CI 嗅探排除 Bot 工作流与写操作命令
  cases.push(['[R5-2-8] scanNeutralCiSteps 跳过 bot/ops 工作流并前置主验证工作流，过滤写操作 cargo fmt 与孤立安装命令（正反双向）', async () => {
    const dir = tmpProject({
      'Cargo.toml': '[package]\nname = "ci-filter-demo"\nversion = "0.1.0"\n',
      '.github/workflows/autofix_pr.yml': [
        'name: Autofix PR',
        'on: pull_request',
        'jobs:',
        '  fmt:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - run: cargo fmt --all',
        '      - run: cargo test --doc',
      ].join('\n'),
      '.github/workflows/release.yml': [
        'name: Release',
        'on: push',
        'jobs:',
        '  rel:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - run: cargo test --release',
      ].join('\n'),
      '.github/workflows/a-extra.yml': [
        'name: Extra Checks',
        'on: push',
        'jobs:',
        '  extra:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - run: pip install -r requirements.txt',
        '      - run: pip3 install pytest',
        '      - run: npm install',
        '      - run: apt-get install -y jq',
        '      - run: brew install ripgrep',
        '      - run: cargo fmt',
        '      - run: cargo fmt --all -- --check',
        '      - run: cargo clippy --all-targets',
      ].join('\n'),
      '.github/workflows/ci.yml': [
        'name: CI',
        'on: push',
        'jobs:',
        '  check:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - run: cargo fmt --check',
        '      - run: cargo test --workspace',
        '      - run: pip install -e . && pytest -q',
      ].join('\n'),
    })
    try {
      const scanned = scanNeutralCiSteps(dir)
      if (!scanned.ciConfigFiles.includes('.github/workflows/autofix_pr.yml') || !scanned.ciConfigFiles.includes('.github/workflows/release.yml')) {
        return `ciConfigFiles 未保留 bot/release 工作流以维持 hasCiConfig：${JSON.stringify(scanned.ciConfigFiles)}`
      }
      if (scanned.steps.some((s) => s.file.endsWith('autofix_pr.yml') || s.file.endsWith('release.yml'))) {
        return `bot/release 工作流步骤被误嗅探：${JSON.stringify(scanned.steps)}`
      }
      const firstCiIdx = scanned.steps.findIndex((s) => s.file.endsWith('ci.yml'))
      const firstExtraIdx = scanned.steps.findIndex((s) => s.file.endsWith('a-extra.yml'))
      if (firstCiIdx < 0 || firstExtraIdx < 0 || firstCiIdx > firstExtraIdx) {
        return `主验证工作流 ci.yml 未排在 a-extra.yml 之前：firstCi=${firstCiIdx}, firstExtra=${firstExtraIdx}`
      }

      const ci = extractStructuredCiSteps(dir)
      const cmds = ci.steps.map((s) => s.cmd)
      if (cmds.some((c) => /^cargo\s+fmt(?:\s+--all)?$/.test(c))) {
        return `写操作 cargo fmt 未被过滤：${JSON.stringify(cmds)}`
      }
      for (const badInstall of ['pip install -r requirements.txt', 'pip3 install pytest', 'npm install', 'apt-get install -y jq', 'brew install ripgrep']) {
        if (cmds.includes(badInstall)) {
          return `孤立依赖安装命令未被过滤（${badInstall}）：${JSON.stringify(cmds)}`
        }
      }
      if (!cmds.includes('cargo fmt --check') || !cmds.includes('cargo fmt --all -- --check')) {
        return `合法只读 cargo fmt --check 被误杀：${JSON.stringify(cmds)}`
      }
      if (ci.commands.test !== 'cargo test --workspace') {
        return `主 CI 测试命令识别异常：${JSON.stringify(ci.commands)}`
      }
      // 反面：非孤立的复合命令（含测试意图）不被误当成孤立安装命令拦截
      if (!cmds.includes('pip install -e . && pytest -q')) {
        return `含 pytest 的复合命令被误当孤立安装命令过滤：${JSON.stringify(cmds)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])
}
