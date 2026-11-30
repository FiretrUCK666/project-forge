/**
 * fixtures-streaming-gate.mjs —— 流式大文件计行、语言作用域静态门禁、edit-gate 契约与自解释报错正反双向断言。
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { auditDoc } from '../../kit/skills/dev-plan/scripts/doc-audit.mjs'
import { summarizeTargetEntropy } from '../../kit/skills/lib/entropy-signals.mjs'
import { writeTaskLedger } from '../../kit/skills/lib/ledger.mjs'
import { analyzeRepoStaticSync, measureFileMetricsStreaming } from '../../kit/skills/lib/static-analyzer.mjs'
import {
  buildLexedViews, detectCommentedDeadCodeBlocks, detectGateWeakeningInEntry,
  hasBehavioralAssertion, looksLikeCommentedCode,
} from '../../kit/skills/lib/static-gates.mjs'
import {
  gitCommitFast, gitInit, gitSync, rmTree, runAbsAsync, seedEquippedSkills, tmpProject,
} from './fixtures-helpers.mjs'

const EDIT_GATE_SCRIPT = 'kit/skills/dev-edit/scripts/edit-gate.mjs'
const GOVERN_SCRIPT = 'kit/skills/dev-govern/scripts/govern-audit.mjs'

function makeLargeSourceText(targetBytes = 600 * 1024) {
  const line = 'export function fn_row_padding_item(v) { return v + 1 }\n'
  const count = Math.ceil(targetBytes / Buffer.byteLength(line, 'utf8'))
  return { text: line.repeat(count), lines: count }
}

function makeLargeTestText(targetBytes = 600 * 1024) {
  const header = "import assert from 'node:assert/strict'\nimport test from 'node:test'\n"
  const line = "test('bulk case padding item', () => { assert.equal(1 + 1, 2) })\n"
  const count = Math.ceil(targetBytes / Buffer.byteLength(line, 'utf8'))
  return { text: header + line.repeat(count), lines: count + 2 }
}

function makeLargeBinaryBuffer(targetBytes = 600 * 1024) {
  const buf = Buffer.alloc(targetBytes, 0x41)
  buf[128] = 0x00
  buf[256] = 0x00
  return buf
}

function makeMiniGitRepo(extraFiles = {}) {
  const dir = tmpProject({
    '.gitignore': '.worktrees/\n',
    'package.json': JSON.stringify({ name: 'sg-demo', version: '1.0.0', scripts: { test: 'node --test' } }, null, 2),
    'README.md': '# sg-demo\n\nDemo.\n',
    'src/index.mjs': 'export const ok = true\n',
    ...extraFiles,
  })
  gitInit(dir)
  gitCommitFast(dir, 'chore: init')
  return dir
}

export function registerStreamingGateCases(cases) {
  cases.push(['[SG-C1] >512KB 大文件流式计行解耦：四端零静默跳过与二进制大文件防误报', async () => {
    const bigSrc = makeLargeSourceText(600 * 1024)
    const bigTest = makeLargeTestText(600 * 1024)
    const dir = makeMiniGitRepo({
      'AGENTS.md': '# sg-demo\n\n## Dev Profile\n```yaml\nquick-test: node --test\nfull-test: node --test\nsmoke-verify: none\nmerge-gate: none\narch-rules: none\nhigh-risk: none\ndo-not-edit: none\n```\n',
    })
    try {
      const bigSrcPath = join(dir, 'src', 'huge.mjs')
      const bigTestPath = join(dir, 'tests', 'huge.test.mjs')
      const binCodePath = join(dir, 'src', 'blob.mjs')
      mkdirSync(join(dir, 'tests'), { recursive: true })
      writeFileSync(bigSrcPath, bigSrc.text, 'utf8')
      writeFileSync(bigTestPath, bigTest.text, 'utf8')
      writeFileSync(binCodePath, makeLargeBinaryBuffer(600 * 1024))

      // 1. measureFileMetricsStreaming 直接断言（大源码、常规小文件、大二进制）
      if (typeof measureFileMetricsStreaming !== 'function') {
        return 'static-analyzer.mjs 未导出 measureFileMetricsStreaming'
      }
      const mBig = measureFileMetricsStreaming(bigSrcPath)
      if (!mBig || mBig.isBinary || !mBig.truncatedAnalysis || mBig.lineCount !== bigSrc.lines || mBig.bytes <= 512 * 1024) {
        return `measureFileMetricsStreaming 大源码计量异常：${JSON.stringify({ ...mBig, text: mBig?.text?.length })}`
      }
      const mSmall = measureFileMetricsStreaming(join(dir, 'src', 'index.mjs'))
      if (!mSmall || mSmall.isBinary || mSmall.truncatedAnalysis || mSmall.lineCount !== 1) {
        return `measureFileMetricsStreaming 小文件快路径异常：${JSON.stringify(mSmall)}`
      }
      const mBin = measureFileMetricsStreaming(binCodePath)
      if (!mBin || !mBin.isBinary) {
        return `measureFileMetricsStreaming 未探测二进制大文件：${JSON.stringify(mBin)}`
      }

      // 2. static-analyzer.mjs：超大源码进入 nodes 并准确带真实行数与 truncatedAnalysis: true，二进制文件不误报
      const analysis = analyzeRepoStaticSync(dir, { useCache: false, includeGitChurn: false })
      const hugeNode = analysis.nodes.find((n) => n.relPath === 'src/huge.mjs')
      if (!hugeNode || hugeNode.lines !== bigSrc.lines || hugeNode.truncatedAnalysis !== true) {
        return `static-analyzer 漏检或误算 >512KB 源码：${JSON.stringify(hugeNode)}`
      }
      if (analysis.nodes.some((n) => n.relPath === 'src/blob.mjs')) {
        return 'static-analyzer 将二进制大文件误收入源码节点'
      }

      // 3. entropy-signals.mjs：未入图/直接回退时仍准确计出 >512KB 真实行数
      const ent = summarizeTargetEntropy(dir, ['src/huge.mjs'], {
        analysis: { nodes: [], edges: [], coupling: {}, cycles: [], churn: {}, coChanges: [] },
      })
      if ((ent.coordsByFile['src/huge.mjs']?.[0] ?? 0) !== bigSrc.lines) {
        return `entropy-signals 对 >512KB 文件仍静默返回 0/截断行：${JSON.stringify(ent.coordsByFile)}`
      }

      // 4. govern-checks.mjs + govern-tests.mjs：分别检出超大源码与超大测试并标 truncatedAnalysis: true
      const gov = await runAbsAsync(GOVERN_SCRIPT, ['audit', dir, '--categories', 'hygiene,tests', '--json'])
      const govJson = JSON.parse(gov.stdout)
      const godHit = (govJson.findings ?? []).find((f) => f.id === 'hygiene.god-file.src/huge.mjs')
      if (!godHit || !godHit.title.includes(String(bigSrc.lines)) || godHit.truncatedAnalysis !== true) {
        return `govern-checks 未检出 >512KB 超大源码或缺少 truncatedAnalysis：${JSON.stringify(godHit)}`
      }
      if ((govJson.findings ?? []).some((f) => f.id === 'hygiene.god-file.src/blob.mjs')) {
        return 'govern-checks 对二进制大文件误报源码 god-file'
      }
      const testHit = (govJson.findings ?? []).find((f) => f.id === 'tests.oversized-file.tests/huge.test.mjs')
      if (!testHit || !testHit.title.includes(String(bigTest.lines)) || testHit.truncatedAnalysis !== true) {
        return `govern-tests 未检出 >512KB 超大测试或缺少 truncatedAnalysis：${JSON.stringify(testHit)}`
      }

      // 5. edit-gate.mjs：verify 与 pre-edit 均不静默跳过 >512KB 变更文件
      const egVer = await runAbsAsync(EDIT_GATE_SCRIPT, ['--mode', 'standalone', '--files', 'src/huge.mjs', '--json'], { cwd: dir })
      const egVerJson = JSON.parse(egVer.stdout)
      const oversizedBlocker = (egVerJson.blockers ?? []).find((b) => b.ruleId === 'edit.file-oversized')
      if (egVer.status === 0 || !oversizedBlocker || oversizedBlocker.lines !== bigSrc.lines) {
        return `edit-gate verify 静默跳过 >512KB 源码：${egVer.stdout}`
      }
      if (!(egVerJson.warnings ?? []).some((w) => w.ruleId === 'edit.truncated-analysis')) {
        return `edit-gate verify 缺少 edit.truncated-analysis 提示：${egVer.stdout}`
      }
      const egPre = await runAbsAsync(EDIT_GATE_SCRIPT, ['--mode', 'pre-edit', '--files', 'src/huge.mjs', '--json'], { cwd: dir })
      const egPreJson = JSON.parse(egPre.stdout)
      if (!(egPreJson.warnings ?? []).some((w) => w.ruleId === 'edit.existing-oversized' && w.lines === bigSrc.lines)) {
        return `edit-gate pre-edit 静默跳过 >512KB 源码：${egPre.stdout}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[SG-C2] 语言作用域规则、Rust/Shell 断言族、无 CI orphan-suite、注释围栏、媒体大资产与统计语境正反实测', async () => {
    // 2a. DISABLED_* 仅限 C/C++ GoogleTest 上下文，绝不误伤 Rust 常量/枚举
    const rustConstHits = detectGateWeakeningInEntry({
      file: 'crates/app/tests/server_test.rs',
      status: 'M',
      added: ['const DISABLED_SERVER_ID: usize = 0;', 'assert_eq!(DISABLED_SERVER_ID, 0);'],
      removed: [],
    })
    if (rustConstHits.some((h) => h.type === 'test-skip-or-only')) {
      return `Rust const DISABLED_SERVER_ID 被误报为 test-skip-or-only：${JSON.stringify(rustConstHits)}`
    }
    const cppGtestHits = detectGateWeakeningInEntry({
      file: 'tests/server_unittest.cpp',
      status: 'M',
      added: ['TEST(ServerSuite, DISABLED_Reconnect) {', '  EXPECT_EQ(1, 1);', '}'],
      removed: [],
    })
    if (!cppGtestHits.some((h) => h.type === 'test-skip-or-only')) {
      return `C++ GoogleTest TEST(Suite, DISABLED_Reconnect) 未被拦截：${JSON.stringify(cppGtestHits)}`
    }

    // 2b. Rust & Shell 断言族正反验证
    if (!hasBehavioralAssertion('prop_assert_eq!(a, b);', { ext: 'rs' })) return 'Rust prop_assert_eq! 未识别为断言'
    if (!hasBehavioralAssertion('#[should_panic]\nfn bad() { panic!(); }', { ext: 'rs' })) return 'Rust #[should_panic] 未识别为断言'
    if (!hasBehavioralAssertion('let t = trybuild::TestCases::new(); t.pass("a.rs");', { ext: 'rs' })) return 'Rust trybuild 未识别为断言'
    if (!hasBehavioralAssertion('set -euo pipefail\ncmd || exit 1\n', { ext: 'sh' })) return 'Shell set -e / exit 1 未识别为断言'
    if (hasBehavioralAssertion('echo "hello world"\n', { ext: 'sh' })) return 'Shell 无断言 echo 误判为有断言'

    // 2c. static-gates-lexer: 跳过 SAFETY:/Example:/Note: 与注释内围栏代码块，真实注释死代码仍拦截
    if (looksLikeCommentedCode('SAFETY: ptr = buf.as_ptr();')) return 'SAFETY: 注释行被误判为死代码'
    if (looksLikeCommentedCode('Example: run_task(ctx);')) return 'Example: 注释行被误判为死代码'
    if (looksLikeCommentedCode('Note: value = compute();')) return 'Note: 注释行被误判为死代码'
    const safetyBlock = [
      '// SAFETY: caller ensures buffer is valid',
      '//   let ptr = buf.as_ptr();',
      '//   let len = buf.len();',
      '//   slice::from_raw_parts(ptr, len);',
      'unsafe { foo(); }',
    ].join('\n')
    if (detectCommentedDeadCodeBlocks(buildLexedViews(safetyBlock, 'rs')).length !== 0) {
      return 'SAFETY: 注释段落被误报为注释死代码块'
    }
    const fencedCommentBlock = [
      '// Usage example:',
      '// ```rs',
      '// fn demo() {',
      '//   let x = 1;',
      '//   return x;',
      '// }',
      '// ```',
      'pub fn real() {}',
    ].join('\n')
    if (detectCommentedDeadCodeBlocks(buildLexedViews(fencedCommentBlock, 'rs')).length !== 0) {
      return '注释内 Markdown 围栏代码块被误报为死代码块'
    }
    const realDeadCode = [
      '// fn old_handler() {',
      '//   let x = compute();',
      '//   if (x > 0) {',
      '//     return x;',
      '//   }',
      '// }',
    ].join('\n')
    if (detectCommentedDeadCodeBlocks(buildLexedViews(realDeadCode, 'js')).length === 0) {
      return '真实注释死代码块漏报'
    }

    // 2d. govern-tests: Rust mod/proptest/xtask 放行 vs 含 #[test] 零断言拦截 + 无 CI 仓 package.json test 不误标 orphan-suite
    const rustAndNoCiDir = makeMiniGitRepo({
      'Cargo.toml': '[package]\nname = "r"\nversion = "0.1.0"\nedition = "2021"\n',
      'src/lib.rs': 'pub fn a() -> i32 { 1 }\n',
      'tests/mod.rs': 'pub mod common;\npub const DISABLED_MODE: bool = false;\n',
      'tests/strategies.rs': 'pub fn arb_id() -> u32 { 42 }\n',
      'tests/xtask_gen.rs': 'pub fn generate() { println!("gen"); }\n',
      'tests/prop_ok.rs': 'proptest! {\n  #[test]\n  fn prop_holds(x in 0..10i32) { prop_assert_eq!(x, x); }\n}\n',
      'tests/empty_test.rs': '#[test]\nfn empty_case() {\n  let _ = 1 + 1;\n}\n',
      'tests/unit.test.mjs': "import assert from 'node:assert/strict'\nimport test from 'node:test'\ntest('ok', () => { assert.equal(1, 1) })\n",
      'AGENTS.md': [
        '# r',
        '',
        '## Dev Profile',
        '```yaml',
        'quick-test: node --version',
        'full-test: none',
        'smoke-verify: none',
        'merge-gate: none',
        'arch-rules: none',
        'high-risk: none',
        'do-not-edit: none',
        '```',
        '',
        '## 取舍',
        '- `ignore-tracked-legacy`：保留历史媒体示例文件',
        '',
      ].join('\n'),
    })
    try {
      // 写入 >1MB 历史媒体资产与 >1MB 非媒体二进制产物
      mkdirSync(join(rustAndNoCiDir, 'assets'), { recursive: true })
      writeFileSync(join(rustAndNoCiDir, 'assets', 'hero.png'), Buffer.alloc(1100 * 1024, 0x89))
      writeFileSync(join(rustAndNoCiDir, 'dump.bin'), Buffer.alloc(1100 * 1024, 0x00))
      gitCommitFast(rustAndNoCiDir, 'chore: add media and bin')

      const gov = await runAbsAsync(GOVERN_SCRIPT, ['audit', rustAndNoCiDir, '--categories', 'tests,hygiene', '--json'])
      const govJson = JSON.parse(gov.stdout)
      const findings = govJson.findings ?? []

      if (findings.some((f) => f.id === 'tests.skip.tests/mod.rs:2')) {
        return 'govern-tests 误报 Rust DISABLED_MODE 为 tests.skip'
      }
      for (const safe of ['tests/mod.rs', 'tests/strategies.rs', 'tests/xtask_gen.rs', 'tests/prop_ok.rs']) {
        if (findings.some((f) => f.id === `tests.zero-assertion.${safe}`)) {
          return `Rust 支撑/proptest 文件被误报 tests.zero-assertion: ${safe}`
        }
      }
      if (!findings.some((f) => f.id === 'tests.zero-assertion.tests/empty_test.rs')) {
        return `含 #[test] 但零断言的 tests/empty_test.rs 漏报：${JSON.stringify(findings.filter((f) => f.category === 'tests'))}`
      }
      if (findings.some((f) => f.id === 'tests.orphan-suite.tests/unit.test.mjs')) {
        return `无 CI 仓 package.json scripts.test 已覆盖 tests/unit.test.mjs，不应误报 orphan-suite：${JSON.stringify(findings)}`
      }
      const mediaHit = findings.find((f) => f.id === 'hygiene.large-file.assets/hero.png')
      if (mediaHit && mediaHit.severity !== 'info') {
        return `ignore-tracked-legacy 下的媒体大资产应降级为 info/放行，实际：${JSON.stringify(mediaHit)}`
      }
      const binHit = findings.find((f) => f.id === 'hygiene.large-file.dump.bin')
      if (!binHit) {
        return '非媒体大文件 dump.bin 未报告 hygiene.large-file'
      }
    } finally {
      rmTree(rustAndNoCiDir)
    }

    // 2e. doc-audit-helpers: 排除零计数/统计语境占位词，真实未决占位仍硬阻断
    const docDir = makeMiniGitRepo()
    try {
      mkdirSync(join(docDir, 'docs', 'todo'), { recursive: true })
      const baseTodo = (bodyLine) => [
        '---',
        'kind: todo',
        'title: 占位语境测试',
        'status: active',
        'created: 2026-12-01',
        'updated: 2026-12-01',
        'issue: null',
        'pr: null',
        'branch: feat/demo',
        'owner: planner-a',
        'plan_mode: autonomous',
        'approved: false',
        'done_at: null',
        '---',
        '# 占位语境测试',
        '',
        '## 任务范围与验证基准',
        '- **要改什么**：修改 `src/index.mjs` 实现校验。',
        '- **本期不做**：不修改外部 CLI 契约。',
        '- **复用既有模块**：复用 `src/index.mjs`。',
        `- **实测记录**：${bodyLine}`,
        '',
        '## 验收标准与执行清单',
        '- [ ] C1: 运行 `node --test` 返回退出码 0。',
        '',
        '## 门型与回滚路径',
        '- `two-way`，直接 `git revert`。',
        '',
      ].join('\n')

      const okPath = 'docs/todo/261201-count-ok-todo.md'
      writeFileSync(join(docDir, okPath), baseTodo('扫描全仓确认剩余 0 处 FIXME、零处 TBD、no remaining TBD。'), 'utf8')
      const resOk = auditDoc({ repoRoot: docDir, file: okPath })
      if (resOk.errors.some((e) => e.code === 'UNRESOLVED_PLACEHOLDER')) {
        return `零计数/统计语境被误报 UNRESOLVED_PLACEHOLDER：${JSON.stringify(resOk.errors)}`
      }

      const badPath = 'docs/todo/261201-real-tbd-todo.md'
      writeFileSync(join(docDir, badPath), baseTodo('具体错误码与返回结构 TBD，后续再补。'), 'utf8')
      const resBad = auditDoc({ repoRoot: docDir, file: badPath })
      const phErr = resBad.errors.find((e) => e.code === 'UNRESOLVED_PLACEHOLDER')
      if (!phErr || !phErr.trigger || !String(phErr.message).includes('TBD')) {
        return `真实 TBD 未被阻断或报错未含精确命中词：${JSON.stringify(resBad.errors)}`
      }
    } finally {
      rmTree(docDir)
    }
    return true
  }])

  cases.push(['[SG-C3] edit-gate baseSha 优先、.pf-manifest 跳过与 AGENTS.md 棘轮封堵 + (24KB,30KB] 提醒', async () => {
    const dir = makeMiniGitRepo({
      'AGENTS.md': '# sg-c3\n\n## Dev Profile\n```yaml\nquick-test: node --test\nfull-test: node --test\nsmoke-verify: none\nmerge-gate: none\narch-rules: none\nhigh-risk: none\ndo-not-edit: none\n```\n\n## 取舍\n```text\n```\n',
    })
    try {
      // 3a. 模拟过期 origin/main 与滞后 main（落后并夹带旧超长违规文件），当前分支 taskLedger.baseSha 指向最新基线
      const oldHead = gitSync(dir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      gitSync(dir, ['update-ref', 'refs/remotes/origin/main', oldHead])
      gitSync(dir, ['checkout', '-b', 'feat/c3-scope'])
      const oldBig = Array.from({ length: 850 }, (_, i) => `export const old_${i} = ${i}`).join('\n') + '\n'
      writeFileSync(join(dir, 'src/legacy-big.mjs'), oldBig, 'utf8')
      gitCommitFast(dir, 'chore: legacy big file')
      const latestBase = gitSync(dir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()

      // 写入真实任务账本，baseSha = latestBase（严苛测试 baseSha 优先于滞后的 main / origin/main）
      writeTaskLedger(dir, {
        taskId: 'c3-scope',
        branch: 'feat/c3-scope',
        baseSha: latestBase,
        status: 'started',
      })
      writeFileSync(join(dir, 'src/small-change.mjs'), 'export const s = 1\n', 'utf8')
      gitCommitFast(dir, 'feat: small change')

      const egBase = await runAbsAsync(EDIT_GATE_SCRIPT, ['--mode', 'verify', '--changed', '--task', 'c3-scope', '--json'], { cwd: dir })
      const egBaseJson = JSON.parse(egBase.stdout)
      if (egBase.status !== 0 || egBaseJson.checkedFiles.includes('src/legacy-big.mjs')) {
        return `resolveCompareBaseSha 未优先 taskLedger.baseSha 而吞入过期分支历史文件：${egBase.stdout}`
      }

      // 3b. 目标仓 .pf-manifest.json 一致托管文件跳过，被篡改文件照常拦截
      await seedEquippedSkills(dir)
      gitCommitFast(dir, 'chore: equip skills')
      const egManaged = await runAbsAsync(EDIT_GATE_SCRIPT, ['--mode', 'standalone', '--files', '.agents/skills/dev-edit/scripts/edit-gate.mjs', '--json'], { cwd: dir })
      const egManagedJson = JSON.parse(egManaged.stdout)
      if (egManaged.status !== 0 || !(egManagedJson.skippedManagedFiles ?? []).includes('.agents/skills/dev-edit/scripts/edit-gate.mjs')) {
        return `未改动的托管技能文件未跳过重复扫描：${egManaged.stdout}`
      }
      // 篡改该托管文件注入压制注释 -> 校验和漂移 -> 必须照常拦截
      const skillFile = join(dir, '.agents', 'skills', 'dev-edit', 'scripts', 'edit-gate.mjs')
      const origSkill = readFileSync(skillFile, 'utf8')
      writeFileSync(skillFile, `// @ts-ignore\n${origSkill}`, 'utf8')
      const egTampered = await runAbsAsync(EDIT_GATE_SCRIPT, ['--mode', 'standalone', '--files', '.agents/skills/dev-edit/scripts/edit-gate.mjs', '--json'], { cwd: dir })
      const egTamperedJson = JSON.parse(egTampered.stdout)
      if (egTampered.status === 0 || !egTamperedJson.blockers.some((b) => b.ruleId === 'edit.suppression-bypass')) {
        return `被手工篡改的 .agents/skills/** 未照常拦截：${egTampered.stdout}`
      }
      writeFileSync(skillFile, origSkill, 'utf8')

      // 3c. (24KB, 30KB] 净增提醒 edit.agents-approaching-cap
      const pad26kb = '项目域说明条目：保持核心边界与契约同步，不写流水账。\n'.repeat(350)
      writeFileSync(join(dir, 'AGENTS.md'), `# sg-c3\n\n${pad26kb}\n## 取舍\n\`\`\`text\n\`\`\`\n`, 'utf8')
      const egWarn = await runAbsAsync(EDIT_GATE_SCRIPT, ['--files', 'AGENTS.md', '--json'], { cwd: dir })
      const egWarnJson = JSON.parse(egWarn.stdout)
      if (egWarn.status !== 0 || !egWarnJson.warnings.some((w) => w.ruleId === 'edit.agents-approaching-cap')) {
        return `(24KB, 30KB] 净增未产出 edit.agents-approaching-cap 提醒：${egWarn.stdout}`
      }

      // 3d. >30KB AGENTS.md + oversized-allow: AGENTS.md 仍拦截净增；净增 <= 0 放行；显式 max=<bytes> 未超放行
      const pad33kb = '存量领域规范条款：交易幂等键与灰度回滚要求。\n'.repeat(550)
      const base33 = `# sg-c3\n\n${pad33kb}\n## 取舍\n\`\`\`text\n- \`oversized-allow\`: AGENTS.md\n\`\`\`\n`
      writeFileSync(join(dir, 'AGENTS.md'), base33, 'utf8')
      gitCommitFast(dir, 'chore: oversized agents baseline')
      const oversizedBaseSha = gitSync(dir, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      writeTaskLedger(dir, {
        taskId: 'c3-scope',
        branch: 'feat/c3-scope',
        baseSha: oversizedBaseSha,
        status: 'started',
      })

      writeFileSync(join(dir, 'AGENTS.md'), `${base33}\n新增未授权正文。\n`, 'utf8')
      const egBlockGrow = await runAbsAsync(EDIT_GATE_SCRIPT, ['--files', 'AGENTS.md', '--json'], { cwd: dir })
      const egBlockGrowJson = JSON.parse(egBlockGrow.stdout)
      const growBlocker = (egBlockGrowJson.blockers ?? []).find((b) => b.ruleId === 'edit.agents-oversized-growth')
      if (egBlockGrow.status === 0 || !growBlocker) {
        return `普通 oversized-allow: AGENTS.md 绕过了净增棘轮：${egBlockGrow.stdout}`
      }
      if (!growBlocker.fixHint || growBlocker.fixHint.includes('登记 `oversized-allow`: AGENTS.md。')) {
        return `edit.agents-oversized-growth fixHint 仍含旧误导文案：${growBlocker.fixHint}`
      }

      // 净增 <= 0（删掉一行旧条款，总正文缩小）-> 降级放行
      const shrunk = base33.replace('存量领域规范条款：交易幂等键与灰度回滚要求。\n', '')
      writeFileSync(join(dir, 'AGENTS.md'), shrunk, 'utf8')
      const egShrinkOk = await runAbsAsync(EDIT_GATE_SCRIPT, ['--files', 'AGENTS.md', '--json'], { cwd: dir })
      const egShrinkOkJson = JSON.parse(egShrinkOk.stdout)
      if (egShrinkOk.status !== 0 || !egShrinkOkJson.warnings.some((w) => w.ruleId === 'edit.oversized-exempt')) {
        return `oversized-allow: AGENTS.md 净增 <= 0 未降级放行：${egShrinkOk.stdout}`
      }

      // 显式 max=<bytes> 未超放行
      const withMax = base33.replace('- `oversized-allow`: AGENTS.md', '- `oversized-allow`: AGENTS.md max=50000') + '\n受控新增。\n'
      writeFileSync(join(dir, 'AGENTS.md'), withMax, 'utf8')
      const egMaxOk = await runAbsAsync(EDIT_GATE_SCRIPT, ['--files', 'AGENTS.md', '--json'], { cwd: dir })
      if (egMaxOk.status !== 0) {
        return `oversized-allow: AGENTS.md max=50000 未超时被误阻断：${egMaxOk.stdout}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[SG-C4] edit-gate 与 doc-audit 高频阻断报错自解释实测', async () => {
    const dir = makeMiniGitRepo()
    try {
      // edit-gate: 压制注释给出稳定 code、trigger 与 fixHint
      writeFileSync(join(dir, 'src/bad.mjs'), '// @ts-ignore\nexport const x = 1\n', 'utf8')
      const eg = await runAbsAsync(EDIT_GATE_SCRIPT, ['--files', 'src/bad.mjs', '--json'], { cwd: dir })
      const egJson = JSON.parse(eg.stdout)
      const sup = (egJson.blockers ?? []).find((b) => b.ruleId === 'edit.suppression-bypass')
      if (!sup || !sup.code || !sup.trigger || !sup.fixHint) {
        return `edit-gate suppression blocker 缺少自解释字段(code/trigger/fixHint)：${JSON.stringify(sup)}`
      }

      // doc-audit: 幻觉路径与缺失字段均给出稳定 code、trigger 与 fixCmd/fixHint
      mkdirSync(join(docDirOr(dir), 'docs', 'specs'), { recursive: true })
      const badSpec = 'docs/specs/261201-bad-spec.md'
      writeFileSync(join(dir, badSpec), [
        '---',
        'kind: spec',
        'title: 自解释测试',
        'status: draft',
        'created: 2026-12-01',
        'updated: 2026-12-01',
        'owner: null',
        '---',
        '# 自解释测试',
        '',
        '修改 `src/nonexistent-file.mjs` 完成任务。',
        '',
      ].join('\n'), 'utf8')
      const docRes = auditDoc({ repoRoot: dir, file: badSpec })
      const ownerErr = docRes.errors.find((e) => e.code === 'INVALID_OWNER')
      const pathErr = docRes.errors.find((e) => e.code === 'HALLUCINATED_PATH')
      if (!ownerErr?.fixCmd || !pathErr?.trigger || !pathErr?.fixHint?.includes('(new)')) {
        return `doc-audit 阻断报错缺少自解释字段：${JSON.stringify({ ownerErr, pathErr })}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])
}

function docDirOr(d) { return d }
