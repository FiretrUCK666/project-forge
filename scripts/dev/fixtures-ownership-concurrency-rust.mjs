/**
 * fixtures-ownership-concurrency-rust.mjs —— Slice E11（C1..C8）正反双向行为与双进程并发断言。
 */

import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { contractHealth } from '../compose-agents.mjs'
import { measureAgentsBytes } from '../lib/protocol.mjs'
import { toMarkdown } from '../lib/render.mjs'
import { reviewProject } from '../review.mjs'
import { buildMockHelperLineMask } from '../../kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs'
import { checkSameHeadRereview } from '../../kit/skills/dev-review/scripts/review-locks.mjs'
import { blockedExitOf, EXIT } from '../../kit/skills/lib/exit-codes.mjs'
import { classifyTaskLiveness, readTaskLedger } from '../../kit/skills/lib/ledger.mjs'
import { syncPlanPhaseToBackend } from '../../kit/skills/lib/plan-sync.mjs'
import { RUST_NOISE_TRAITS } from '../../kit/skills/lib/static-evidence-extractors.mjs'
import {
  TEST_CASE_RE, buildLexedViews, countEffectiveSourceLines, detectCommentedDeadCodeBlocks,
  evaluateArchRules, evaluateFileHygiene, isExplicitTestFileName, isTestOrFixtureFile,
} from '../../kit/skills/lib/static-gates.mjs'
import { measureAgentsManagedBreakdown } from '../../kit/skills/lib/tool-owned.mjs'
import { detectMilestoneGovernOpportunity } from '../../kit/skills/lib/workflow-helpers.mjs'
import {
  gitCommitFast, gitInit, gitSync, rmTree, runAbsAsync, runNode, seedEquippedSkills, SKILL_ROOT, survey, tmpProject,
} from './fixtures-helpers.mjs'

const FLOW_SCRIPT = 'kit/skills/dev-flow/scripts/flow.mjs'
const EDIT_GATE_SCRIPT = 'kit/skills/dev-edit/scripts/edit-gate.mjs'
const REVIEW_PACK_SCRIPT = 'kit/skills/dev-review/scripts/review-pack.mjs'
const GOVERN_SCRIPT = 'kit/skills/dev-govern/scripts/govern-audit.mjs'

function spawnNodeAsync(scriptRel, args, { cwd } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(SKILL_ROOT, scriptRel), ...args], {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => { stdout += d.toString('utf8') })
    child.stderr.on('data', (d) => { stderr += d.toString('utf8') })
    child.on('close', (code) => resolve({ status: code ?? 1, stdout, stderr }))
  })
}

function makeBrownfieldHandwrittenAgents(extraKb = 34) {
  const proseLine = '本项目核心业务域约定与历史兼容条款：订单状态机、账务幂等键与风控灰度策略须保持向后兼容。\n'
  const repeat = Math.ceil((extraKb * 1024) / Buffer.byteLength(proseLine, 'utf8'))
  return [
    '# Legacy Repo Engineering Guide',
    '',
    '## 项目定位',
    '',
    '存量业务仓库，包含大量既有手写领域规范。',
    '',
    '## 历史领域条款',
    '',
    proseLine.repeat(repeat),
    '## 构建与验证',
    '',
    '运行 `node --version` 验证。',
    '',
    '## 改动边界',
    '',
    '严禁删除存量合规条款。',
    '',
  ].join('\n')
}

function makeCleanMiniRepo(extraFiles = {}) {
  const dir = tmpProject({
    '.gitignore': '.worktrees/\n',
    'package.json': JSON.stringify({ name: 'e11-demo', version: '1.0.0', scripts: { test: 'node --version' } }, null, 2),
    'README.md': '# e11-demo\n\nDemo project.\n',
    'src/index.mjs': 'export const ok = true\n',
    ...extraFiles,
  })
  gitInit(dir)
  seedEquippedSkills(dir)
  gitCommitFast(dir, 'chore: init')
  return dir
}

export function registerOwnershipConcurrencyRustCases(cases) {
  cases.push(['[E11-C1] 统一归属权口径与 edit-gate 只减不增棘轮正反实测', async () => {
    const dir = makeCleanMiniRepo({
      'AGENTS.md': makeBrownfieldHandwrittenAgents(34),
    })
    try {
      // 1. 首次接入 compose-agents --upgrade 绝不阻断存量超 30KB，且精确区分 unmanagedBytes
      const up = await runNode('compose-agents.mjs', [dir, '--upgrade', '--no-backup'])
      if (up.status !== 0) return `存量超 30KB AGENTS.md --upgrade 意外阻断：status=${up.status}\n${up.stderr}`
      const upgradedText = readFileSync(join(dir, 'AGENTS.md'), 'utf8')
      const bd = measureAgentsManagedBreakdown(upgradedText)
      const sz = measureAgentsBytes(upgradedText)
      if (bd.unmanagedBytes < 30 * 1024 || bd.managedBytes <= 0 || bd.userFillBytes <= 0) {
        return `归属字节拆分异常：${JSON.stringify(bd)}`
      }
      if (!sz.brownfieldOversize || !sz.customOversize || sz.oversize) {
        return `measureAgentsBytes 归属口径异常：${JSON.stringify(sz)}`
      }

      // 2. 新仓仅 userFillBytes 超 30KB（unmanagedBytes === 0）同样不硬阻断，受管区 >24KB 才硬阻断
      const bigFill = `# Demo — 项目工程契约（每次会话自动读）\n\nAI 新会话先读本文件，只写现状。\n\n<!-- project-forge: begin 意图路由 -->\n## 意图路由\n<!-- project-forge: end 意图路由 -->\n\n<!-- project-forge: begin 项目定位 -->\n## 项目定位\n${'业务说明。'.repeat(2500)}\n<!-- project-forge: end 项目定位 -->\n`
      const fillSz = measureAgentsBytes(bigFill)
      if (fillSz.unmanagedBytes !== 0 || !fillSz.customOversize || fillSz.brownfieldOversize || fillSz.oversize) {
        return `纯 userFill 超 30KB 判定异常：${JSON.stringify(fillSz)}`
      }
      const bigManaged = `<!-- project-forge: begin 意图路由 -->\n${'受管规则条目。'.repeat(1600)}\n<!-- project-forge: end 意图路由 -->\n`
      const managedSz = measureAgentsBytes(bigManaged)
      if (!managedSz.managedOversize || !managedSz.oversize) {
        return `受管区超 24KB 必须硬阻断：${JSON.stringify(managedSz)}`
      }

      // 3. review 与 govern-docs 均不阻断存量超 30KB
      const health = await contractHealth(dir)
      if (health.oversize !== false || !health.brownfieldOversize || health.unmanagedBytes < 30 * 1024) {
        return `contractHealth 未同步归属字段：${JSON.stringify(health)}`
      }
      const rev = await reviewProject(dir)
      if (rev.missing.some((m) => m.id === 'agents.oversize')) {
        return `review 不应将存量超 30KB 判为 missing：${JSON.stringify(rev.missing)}`
      }
      if (!rev.notice.some((n) => n.id === 'agents.custom-oversize' && n.title.includes('32KB'))) {
        return `review 缺少 agents.custom-oversize 32KB 风险提示：${JSON.stringify(rev.notice)}`
      }
      const gov = await runAbsAsync(GOVERN_SCRIPT, ['audit', dir, '--categories', 'docs', '--json'])
      const govJson = JSON.parse(gov.stdout)
      const govOver = (govJson.findings ?? []).find((f) => f.id === 'docs.agents-over-30kb')
      if (!govOver || govOver.severity !== 'info') {
        return `govern-docs 存量超 30KB 应为 info：${JSON.stringify(govOver)}`
      }

      // 4. edit-gate 棘轮：首次接入加受管块（unmanagedBytes 未增）放行
      const egOnboardOk = await runAbsAsync(EDIT_GATE_SCRIPT, ['--files', 'AGENTS.md', '--json'], { cwd: dir })
      const egOnboardOkJson = JSON.parse(egOnboardOk.stdout)
      if (egOnboardOk.status !== 0 || egOnboardOkJson.blockers.some((b) => b.ruleId === 'edit.agents-oversized-growth')) {
        return `首次接入纯追加受管区被 edit-gate 误拦：${egOnboardOk.stdout}`
      }

      // 5. edit-gate 棘轮：首次接入同时往原手写区堆新内容 -> 拦截
      writeFileSync(join(dir, 'AGENTS.md'), `新增手写杂项内容。\n${upgradedText}`, 'utf8')
      const egOnboardGrow = await runAbsAsync(EDIT_GATE_SCRIPT, ['--files', 'AGENTS.md', '--json'], { cwd: dir })
      const egOnboardGrowJson = JSON.parse(egOnboardGrow.stdout)
      if (egOnboardGrow.status === 0 || !egOnboardGrowJson.blockers.some((b) => b.ruleId === 'edit.agents-oversized-growth')) {
        return `首次接入净增原手写内容未被 edit.agents-oversized-growth 拦截：${egOnboardGrow.stdout}`
      }

      // 6. 提交接入基线后进入日常态（base.managedBytes > 0）
      writeFileSync(join(dir, 'AGENTS.md'), upgradedText, 'utf8')
      gitCommitFast(dir, 'chore: onboard agents')

      // 6a. 日常仅追加新受管块 + \n\n 分隔符 -> 放行（零 +2B 误报）
      const withExtraManaged = `${upgradedText}\n\n<!-- project-forge: begin 附加受管节 -->\n## 附加受管节\n规则内容。\n<!-- project-forge: end 附加受管节 -->\n`
      writeFileSync(join(dir, 'AGENTS.md'), withExtraManaged, 'utf8')
      const egManagedAdd = await runAbsAsync(EDIT_GATE_SCRIPT, ['--files', 'AGENTS.md', '--json'], { cwd: dir })
      if (egManagedAdd.status !== 0) {
        return `日常刷新插入新受管节被 edit-gate 误拦：${egManagedAdd.stdout}`
      }

      // 6b. 日常往手写区或用户填充区净增 -> 拦截
      writeFileSync(join(dir, 'AGENTS.md'), `${upgradedText}\n额外堆肥正文。\n`, 'utf8')
      const egDailyGrow = await runAbsAsync(EDIT_GATE_SCRIPT, ['--files', 'AGENTS.md', '--json'], { cwd: dir })
      const egDailyGrowJson = JSON.parse(egDailyGrow.stdout)
      if (egDailyGrow.status === 0 || !egDailyGrowJson.blockers.some((b) => b.ruleId === 'edit.agents-oversized-growth')) {
        return `日常向超 30KB AGENTS.md 净增正文未被拦截：${egDailyGrow.stdout}`
      }

      // 6c. 在 ## 取舍 登记 oversized-allow: AGENTS.md 时：净增正文仍触发硬阻断，仅净增 <= 0 降级放行
      const withExemptGrow = upgradedText.replace(
        '```text\n```',
        '```text\n- `oversized-allow`: AGENTS.md（保留完整历史业务条款）\n```',
      ) + '\n额外堆肥正文。\n'
      writeFileSync(join(dir, 'AGENTS.md'), withExemptGrow, 'utf8')
      const egExemptGrow = await runAbsAsync(EDIT_GATE_SCRIPT, ['--files', 'AGENTS.md', '--json'], { cwd: dir })
      const egExemptGrowJson = JSON.parse(egExemptGrow.stdout)
      if (egExemptGrow.status === 0 || !egExemptGrowJson.blockers.some((b) => b.ruleId === 'edit.agents-oversized-growth')) {
        return `oversized-allow: AGENTS.md 不应绕过净增棘轮：${egExemptGrow.stdout}`
      }
      // 删减存量条款使净增 <= 0 后，oversized-allow: AGENTS.md 降级放行
      const proseLine = '本项目核心业务域约定与历史兼容条款：订单状态机、账务幂等键与风控灰度策略须保持向后兼容。\n'
      const withExemptShrink = upgradedText
        .replace(proseLine + proseLine, '')
        .replace(
          '```text\n```',
          '```text\n- `oversized-allow`: AGENTS.md（保留完整历史业务条款）\n```',
        )
      writeFileSync(join(dir, 'AGENTS.md'), withExemptShrink, 'utf8')
      const egExempt = await runAbsAsync(EDIT_GATE_SCRIPT, ['--files', 'AGENTS.md', '--json'], { cwd: dir })
      const egExemptJson = JSON.parse(egExempt.stdout)
      if (egExempt.status !== 0 || !egExemptJson.warnings.some((w) => w.ruleId === 'edit.oversized-exempt')) {
        return `oversized-allow: AGENTS.md 净增 <= 0 降级放行未生效：${egExempt.stdout}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[E11-C2] S4 交棒清单 handoffBrief 正反实测', async () => {
    const dirtyDir = makeCleanMiniRepo({
      'AGENTS.md': makeBrownfieldHandwrittenAgents(34),
      'CLAUDE.md': '# Claude rules\nUse npm test.\n',
    })
    const cleanDir = makeCleanMiniRepo({
      LICENSE: 'MIT License\n',
      'AGENTS.md': [
        '# clean-demo — 项目工程契约（每次会话自动读）',
        '',
        'AI 新会话先读本文件。',
        '',
        '## 项目定位',
        '简洁示例仓库，提供纯函数工具。',
        '',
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
        '',
        '## 构建与验证',
        '运行 `node --version` 与 `npm test`。',
        '',
        '## 改动边界',
        '保持零依赖。',
        '',
        '## 取舍',
        '- `no-ci`：不适用',
        '- `no-tdd`：小型示例免 TDD',
        '- `no-collab-templates`：单人仓',
        '- `private`：公开示例',
        '',
      ].join('\n'),
    })
    try {
      const cliJson = await runNode('review.mjs', [dirtyDir, '--json'])
      const parsed = JSON.parse(cliJson.stdout)
      const hb = parsed.handoffBrief
      if (!hb || !hb.agentsBudget || !Array.isArray(hb.addedOrManaged) || !Array.isArray(hb.preservedOrDeferred) || !Array.isArray(hb.existingConflicts) || !hb.howToStart) {
        return `review --json 缺少完整 handoffBrief：${JSON.stringify(hb)}`
      }
      if (!hb.agentsBudget.brownfieldOversize || !hb.agentsBudget.summary.includes('无损保留')) {
        return `handoffBrief.agentsBudget 未交代无损保留与字节分布：${JSON.stringify(hb.agentsBudget)}`
      }
      if (!hb.existingConflicts.some((c) => c.includes('CLAUDE.md'))) {
        return `handoffBrief.existingConflicts 未具名列出 CLAUDE.md：${JSON.stringify(hb.existingConflicts)}`
      }
      const cliText = await runNode('review.mjs', [dirtyDir])
      if (!cliText.stdout.includes('交棒说明：') || !cliText.stdout.includes('CLAUDE.md')) {
        return `review 文本报告缺少交棒说明或 CLAUDE.md：${cliText.stdout}`
      }

      const cleanRes = await reviewProject(cleanDir)
      const cleanText = await runNode('review.mjs', [cleanDir])
      if (!cleanRes.handoffBrief || cleanRes.handoffBrief.agentsBudget.brownfieldOversize) {
        return `干净仓 handoffBrief 误报超长：${JSON.stringify(cleanRes.handoffBrief)}`
      }
      if (cleanRes.handoffBrief.existingConflicts.some((c) => c.includes('CLAUDE.md'))) {
        return `干净仓不应报告并存规范冲突：${JSON.stringify(cleanRes.handoffBrief.existingConflicts)}`
      }
      if (!cleanText.stdout.includes('交棒说明：')) {
        return `干净仓文本报告缺少交棒说明：${cleanText.stdout}`
      }
      return true
    } finally {
      rmTree(dirtyDir)
      rmTree(cleanDir)
    }
  }])

  cases.push(['[E11-C3] 自然里程碑无感衔接 dev-govern 正反实测', async () => {
    const cleanDir = makeCleanMiniRepo()
    const sigDir = makeCleanMiniRepo({
      'CLAUDE.md': '# Coexisting AI instructions\n',
    })
    try {
      // 1. 干净仓 idle 绝不产出 WARN_GOVERN_OPPORTUNITY
      const cleanIdle = await runAbsAsync(FLOW_SCRIPT, ['next', '--json'], { cwd: cleanDir })
      const cleanIdleJson = JSON.parse(cleanIdle.stdout)
      if (cleanIdleJson.phase !== 'idle') return `干净仓预期 idle，实际：${cleanIdleJson.phase}`
      if ((cleanIdleJson.warnings ?? []).some((w) => w.code === 'WARN_GOVERN_OPPORTUNITY')) {
        return `干净仓 idle 误出 WARN_GOVERN_OPPORTUNITY：${JSON.stringify(cleanIdleJson.warnings)}`
      }

      // 2. 命中并存 CLAUDE.md 信号的仓库在 idle 态产出 WARN_GOVERN_OPPORTUNITY
      const sigIdle = await runAbsAsync(FLOW_SCRIPT, ['next', '--json'], { cwd: sigDir })
      const sigIdleJson = JSON.parse(sigIdle.stdout)
      if (sigIdleJson.phase !== 'idle' || !(sigIdleJson.warnings ?? []).some((w) => w.code === 'WARN_GOVERN_OPPORTUNITY')) {
        return `信号仓 idle 未产出 WARN_GOVERN_OPPORTUNITY：${sigIdle.stdout}`
      }

      // 3. 活跃开发态（非 idle）绝不打扰
      const st = await runAbsAsync(FLOW_SCRIPT, ['start', '--sandbox', '--task', 'c3-active', '--agent', 'impl-a', '--json'], { cwd: sigDir })
      if (st.status !== 0) return `启动沙箱任务失败：${st.stderr}`
      const activeNext = await runAbsAsync(FLOW_SCRIPT, ['next', '--task', 'c3-active', '--json'], { cwd: sigDir })
      const activeNextJson = JSON.parse(activeNext.stdout)
      if (activeNextJson.phase === 'idle') return '活跃任务不应为 idle'
      if ((activeNextJson.warnings ?? []).some((w) => w.code === 'WARN_GOVERN_OPPORTUNITY')) {
        return `活跃开发态误出 WARN_GOVERN_OPPORTUNITY：${JSON.stringify(activeNextJson.warnings)}`
      }

      // 4. 真实 flow merge 端到端实测：有信号仓合入后挂出 WARN_GOVERN_OPPORTUNITY，干净仓不输出
      const mergeProfile = '# demo\n\n## Dev Profile\n```yaml\nquick-test: node --version\nfull-test: node --version\nsmoke-verify: none\nmerge-gate: none\narch-rules: none\nhigh-risk: none\ndo-not-edit: none\n```\n'
      const runMergeCase = async (withSignal) => {
        const mDir = makeCleanMiniRepo({
          '.gitignore': '.worktrees/\n.agents/\n',
          'AGENTS.md': mergeProfile,
          ...(withSignal ? { 'CLAUDE.md': '# Coexisting AI instructions\n' } : {}),
        })
        gitSync(mDir, ['config', 'user.name', 'Test User'])
        gitSync(mDir, ['config', 'user.email', 'test@example.com'])
        try {
          const stM = await runAbsAsync(FLOW_SCRIPT, ['start', '--task', 'c3-merge-opp', '--case', '2', '--no-issue', '--reason', 'local merge test', '--agent', 'impl-m', '--json'], { cwd: mDir })
          if (stM.status !== 0) return { err: `merge start 失败：${stM.stderr}` }
          const wtM = join(mDir, '.worktrees', 'impl-c3-merge-opp')
          writeFileSync(join(wtM, 'README.md'), '# e11-demo\n\nMerge test doc.\n', 'utf8')
          gitCommitFast(wtM, 'docs: update readme for merge')
          const verM = await runAbsAsync(FLOW_SCRIPT, ['verify', '--task', 'c3-merge-opp', '--json'], { cwd: wtM })
          if (verM.status !== 0) return { err: `merge verify 失败：${verM.stdout}${verM.stderr}` }
          const subM = await runAbsAsync(FLOW_SCRIPT, ['submit', '--task', 'c3-merge-opp', '--agent', 'impl-m', '--json'], { cwd: wtM })
          if (subM.status !== 0) return { err: `merge submit 失败：${subM.stdout}${subM.stderr}` }
          const mg = await runAbsAsync(FLOW_SCRIPT, ['merge', '--task', 'c3-merge-opp', '--agent', 'coord-m', '--json'], { cwd: mDir })
          if (mg.status !== 0) return { err: `flow merge 失败：${mg.stdout}${mg.stderr}` }
          return { json: JSON.parse(mg.stdout) }
        } finally {
          rmTree(mDir)
        }
      }
      const sigMerge = await runMergeCase(true)
      if (sigMerge.err) return sigMerge.err
      if (!(sigMerge.json.warnings ?? []).some((w) => w.code === 'WARN_GOVERN_OPPORTUNITY')) {
        return `信号仓 flow merge 未输出 WARN_GOVERN_OPPORTUNITY：${JSON.stringify(sigMerge.json)}`
      }
      const cleanMerge = await runMergeCase(false)
      if (cleanMerge.err) return cleanMerge.err
      if ((cleanMerge.json.warnings ?? []).some((w) => w.code === 'WARN_GOVERN_OPPORTUNITY')) {
        return `干净仓 flow merge 误出 WARN_GOVERN_OPPORTUNITY：${JSON.stringify(cleanMerge.json.warnings)}`
      }

      // 5. 探测器单源直测：零信号返回 null，活跃文档断链返回信号
      if (detectMilestoneGovernOpportunity({ mainRoot: cleanDir, isGit: true }) !== null) {
        return '干净仓 detectMilestoneGovernOpportunity 应返回 null'
      }
      mkdirSync(join(cleanDir, 'docs', 'todo'), { recursive: true })
      writeFileSync(join(cleanDir, 'docs', 'todo', '261130-broken-todo.md'), '---\nkind: todo\ntitle: broken\nstatus: active\nrelated_spec: ../specs/missing-spec.md\n---\n# broken\n', 'utf8')
      const docOpp = detectMilestoneGovernOpportunity({ mainRoot: cleanDir, isGit: true })
      if (!docOpp || docOpp.code !== 'WARN_GOVERN_OPPORTUNITY' || !docOpp.signals.some((s) => s.kind === 'doc-graph-broken')) {
        return `活跃文档断链未触发 WARN_GOVERN_OPPORTUNITY：${JSON.stringify(docOpp)}`
      }
      return true
    } finally {
      rmTree(cleanDir)
      rmTree(sigDir)
    }
  }])

  cases.push(['[E11-C4] 并发开工仓级原子锁与短时 starting 活性双进程实测', async () => {
    if (blockedExitOf('BLOCKED_BRANCH_IN_USE') !== EXIT.FACT) {
      return `BLOCKED_BRANCH_IN_USE 退出码未登记为 EXIT.FACT(3)：${blockedExitOf('BLOCKED_BRANCH_IN_USE')}`
    }
    const dir = makeCleanMiniRepo()
    try {
      // 1. classifyTaskLiveness 短时 starting (<60s) 判 active，超 60s 僵尸占位判 terminal-pending-cleanup
      const freshStarting = {
        taskId: 't-fresh', status: 'starting', worktreePath: '.worktrees/nonexistent-fresh',
        updatedAt: new Date().toISOString(),
      }
      const staleStarting = {
        taskId: 't-stale', status: 'starting', worktreePath: '.worktrees/nonexistent-stale',
        updatedAt: new Date(Date.now() - 120_000).toISOString(),
      }
      if (classifyTaskLiveness(freshStarting, { repoRoot: dir }) !== 'active') {
        return '短时 starting 占位应判为 active'
      }
      if (classifyTaskLiveness(staleStarting, { repoRoot: dir }) !== 'terminal-pending-cleanup') {
        return '超时 starting 僵尸占位应判为 terminal-pending-cleanup'
      }

      // 2. 双独立 OS 子进程并发同写域开工：后进者 100% 看到 WARN_CONCURRENT_SCOPE_OVERLAP
      const [p1, p2] = await Promise.all([
        spawnNodeAsync(FLOW_SCRIPT, ['start', '--sandbox', '--task', 'race-scope-a', '--write-scope', 'src/core/**', '--agent', 'impl-a', '--json'], { cwd: dir }),
        spawnNodeAsync(FLOW_SCRIPT, ['start', '--sandbox', '--task', 'race-scope-b', '--write-scope', 'src/core/**', '--agent', 'impl-b', '--json'], { cwd: dir }),
      ])
      if (p1.status !== 0 || p2.status !== 0) {
        return `双进程同写域并发开工失败：p1=${p1.status}(${p1.stderr}), p2=${p2.status}(${p2.stderr})`
      }
      const j1 = JSON.parse(p1.stdout)
      const j2 = JSON.parse(p2.stdout)
      const overlapSeen = [j1, j2].some((j) => (j.concurrencyRadar?.warnings ?? []).some((w) => w.code === 'WARN_CONCURRENT_SCOPE_OVERLAP'))
      if (!overlapSeen) {
        return `双进程并发同写域未观测到 WARN_CONCURRENT_SCOPE_OVERLAP：\nj1=${JSON.stringify(j1.concurrencyRadar)}\nj2=${JSON.stringify(j2.concurrencyRadar)}`
      }

      // 3. 双独立 OS 子进程并发抢占同一分支：恰好 1 成功 1 阻断 BLOCKED_BRANCH_IN_USE，且无残留脏账本
      const [b1, b2] = await Promise.all([
        spawnNodeAsync(FLOW_SCRIPT, ['start', '--sandbox', '--task', 'race-br-a', '--branch', 'sandbox/shared-race', '--agent', 'impl-a', '--json'], { cwd: dir }),
        spawnNodeAsync(FLOW_SCRIPT, ['start', '--sandbox', '--task', 'race-br-b', '--branch', 'sandbox/shared-race', '--agent', 'impl-b', '--json'], { cwd: dir }),
      ])
      const statuses = [b1.status, b2.status].sort((a, b) => a - b)
      if (statuses[0] !== 0 || statuses[1] !== EXIT.FACT) {
        return `同分支双进程并发预期 [0, 3]，实际 ${JSON.stringify(statuses)}\nb1=${b1.stdout}${b1.stderr}\nb2=${b2.stdout}${b2.stderr}`
      }
      const blockedRes = b1.status === EXIT.FACT ? b1 : b2
      const blockedJson = JSON.parse(blockedRes.stdout)
      if (blockedJson.code !== 'BLOCKED_BRANCH_IN_USE') {
        return `同分支并发阻断码预期 BLOCKED_BRANCH_IN_USE，实际：${blockedRes.stdout}`
      }
      const blockedTaskId = b1.status === EXIT.FACT ? 'race-br-a' : 'race-br-b'
      if (readTaskLedger(dir, blockedTaskId)) {
        return `被阻断并发任务 ${blockedTaskId} 残留脏账本`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[E11-C5] 审查 Round 1 同 HEAD 防重与 Round 2 推进正反实测', async () => {
    const shaA = 'a'.repeat(40)
    const shaB = 'b'.repeat(40)
    const r1Dup = checkSameHeadRereview({
      round: 1,
      prevRound: null,
      prevRounds: [{ round: 1, headSha: shaA, verdict: 'changes' }],
      headSha: shaA,
    })
    if (!r1Dup.blocked || r1Dup.code !== 'BLOCKED_SAME_HEAD_REREVIEW' || r1Dup.exitCode !== EXIT.FACT) {
      return `checkSameHeadRereview 未拦截 Round 1 同 HEAD 重入：${JSON.stringify(r1Dup)}`
    }
    const r2New = checkSameHeadRereview({
      round: 2,
      prevRound: { round: 1, headSha: shaA, verdict: 'changes' },
      prevRounds: [{ round: 1, headSha: shaA, verdict: 'changes' }],
      headSha: shaB,
    })
    if (r2New.blocked) return `新 commit 推进 Round 2 被误拦：${JSON.stringify(r2New)}`

    // 端到端 review-pack record 实测（低风险纯文档路径）
    const dir = makeCleanMiniRepo({
      'AGENTS.md': [
        '# e11-c5',
        '',
        '## Dev Profile',
        '```yaml',
        'quick-test: node --version',
        'full-test: node --version',
        'smoke-verify: none',
        'merge-gate: none',
        'arch-rules: none',
        'high-risk: none',
        'do-not-edit: none',
        '```',
      ].join('\n'),
    })
    try {
      const st = await runAbsAsync(FLOW_SCRIPT, ['start', '--task', 'c5-r1-dup', '--case', '2', '--no-issue', '--reason', 'local test', '--agent', 'impl-a', '--json'], { cwd: dir })
      if (st.status !== 0) return `start 失败：${st.stderr}`
      const wt = join(dir, '.worktrees', 'impl-c5-r1-dup')
      writeFileSync(join(wt, 'README.md'), '# e11-c5\n\nDoc tweak.\n', 'utf8')
      gitCommitFast(wt, 'docs: tweak readme')
      const ver = await runAbsAsync(FLOW_SCRIPT, ['verify', '--task', 'c5-r1-dup', '--json'], { cwd: wt })
      if (ver.status !== 0) return `verify 失败：${ver.stdout}${ver.stderr}`
      const sub = await runAbsAsync(FLOW_SCRIPT, ['submit', '--task', 'c5-r1-dup', '--agent', 'impl-a', '--json'], { cwd: wt })
      if (sub.status !== 0) return `submit 失败：${sub.stdout}${sub.stderr}`

      const rec1 = await runAbsAsync(REVIEW_PACK_SCRIPT, ['record', '--task', 'c5-r1-dup', '--round', '1', '--verdict', 'pass', '--reviewer-id', 'rev-a', '--evidence', 'node --version => ok', '--summary', 'ok', '--json'], { cwd: dir })
      if (rec1.status !== 0) return `首次 Round 1 record 失败：${rec1.stdout}${rec1.stderr}`
      const recDup = await runAbsAsync(REVIEW_PACK_SCRIPT, ['record', '--task', 'c5-r1-dup', '--round', '1', '--verdict', 'pass', '--reviewer-id', 'rev-b', '--evidence', 'node --version => ok', '--summary', 'dup', '--json'], { cwd: dir })
      if (recDup.status !== EXIT.FACT || !recDup.stdout.includes('BLOCKED_SAME_HEAD_REREVIEW')) {
        return `重复 Round 1 同 HEAD record 未返回 BLOCKED_SAME_HEAD_REREVIEW(3)：status=${recDup.status}\n${recDup.stdout}${recDup.stderr}`
      }
      const afterLedger = readTaskLedger(dir, 'c5-r1-dup')
      if ((afterLedger?.rounds ?? []).length !== 1) {
        return `重复 Round 1 不应写入第二条 round 记录：${JSON.stringify(afterLedger?.rounds)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[E11-C6] Cargo/Monorepo 勘察报告收敛与异构子包保留正反实测', async () => {
    const cargoFiles = {
      'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\nresolver = "2"\n',
      'README.md': '# mega-rust\n',
      LICENSE: 'MIT License\n',
      '.gitattributes': '* text=auto eol=lf\n',
      '.gitignore': 'target/\n.worktrees/\n',
      'web/package.json': JSON.stringify({ name: 'web', scripts: { test: 'node --version', build: 'node --version' } }),
    }
    for (let i = 1; i <= 60; i += 1) {
      const name = `crate-${String(i).padStart(2, '0')}`
      cargoFiles[`crates/${name}/Cargo.toml`] = `[package]\nname = "${name}"\nversion = "0.1.0"\nedition = "2021"\n`
      cargoFiles[`crates/${name}/src/lib.rs`] = `pub fn f_${i}() -> usize { ${i} }\n`
    }
    const cargoDir = tmpProject(cargoFiles)
    gitInit(cargoDir)
    gitSync(cargoDir, ['remote', 'add', 'origin', 'https://github.com/demo/mega-rust.git'])
    gitCommitFast(cargoDir, 'chore: init cargo workspace')
    const splitDir = tmpProject({
      'README.md': '# split-repo\n',
      'frontend/package.json': JSON.stringify({ name: 'fe', scripts: { test: 'node --version', build: 'node --version' } }),
      'backend/pyproject.toml': '[project]\nname = "be"\nversion = "0.1.0"\n[tool.pytest.ini_options]\ntestpaths = ["tests"]\n',
      'backend/tests/test_ok.py': 'def test_ok():\n    assert True\n',
    })
    try {
      const facts = await survey(cargoDir)
      const md = toMarkdown(facts)
      const mdBytes = Buffer.byteLength(md, 'utf8')
      if (mdBytes >= 12 * 1024) {
        return `60 crate Cargo workspace 报告体积超标：${mdBytes}B >= 12288B`
      }
      if ((facts.workspace?.packages?.length ?? 0) < 60) {
        return `facts.workspace.packages 丢失 member crate：${facts.workspace?.packages?.length}`
      }
      if (Object.keys(facts.commandsByEcosystem ?? {}).some((k) => k.startsWith('crates/'))) {
        return `根已声明 Rust workspace 不应把 member crate 写入 commandsByEcosystem：${Object.keys(facts.commandsByEcosystem).slice(0, 5)}`
      }
      if (!facts.commandsByEcosystem?.web) {
        return `Rust workspace 下异构 web/ Node 子包命令应保留：${JSON.stringify(facts.commandsByEcosystem)}`
      }

      // 反例：无根清单双目录仓保留 frontend & backend
      const splitFacts = await survey(splitDir)
      if (!splitFacts.commandsByEcosystem?.frontend || !splitFacts.commandsByEcosystem?.backend) {
        return `无根清单双目录仓命令丢失：${JSON.stringify(splitFacts.commandsByEcosystem)}`
      }

      // 超过 8 个生态桶在 render.mjs 自动折叠
      const fakeManyEco = {
        ...splitFacts,
        commandsByEcosystem: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`pkg-${i + 1}`, { test: `echo ${i + 1}` }])),
      }
      const foldedMd = toMarkdown(fakeManyEco)
      if (!foldedMd.includes('另有 4 个子包/生态命令桶已折叠')) {
        return `render.mjs 超 8 生态桶未折叠：${foldedMd}`
      }
      return true
    } finally {
      rmTree(cargoDir)
      rmTree(splitDir)
    }
  }])

  cases.push(['[E11-C7] Rust 体检 4 类误报、20 个 std trait 与 buildMockHelperLineMask 实测', async () => {
    if (!isTestOrFixtureFile('crates/gpui/src/window_tests.rs') || !isExplicitTestFileName('window_tests.rs')) {
      return '_tests.rs 未识别为测试文件'
    }
    if (!isTestOrFixtureFile('crates/gpui/src/window_test.rs') || !isExplicitTestFileName('window_test.rs')) {
      return '_test.rs 未识别为测试文件'
    }

    const prod400 = Array.from({ length: 400 }, (_, i) => `pub fn p${i}() -> usize { ${i} }`).join('\n')
    const test500 = ['#[cfg(test)]', 'mod tests {', ...Array.from({ length: 497 }, (_, i) => `  #[test] fn t${i}() { assert_eq!(1, 1); }`), '}'].join('\n')
    const rsTrailingOk = `${prod400}\n\n${test500}\n`
    const effOk = countEffectiveSourceLines(rsTrailingOk, 'crates/core/src/lib.rs')
    if (effOk > 800 || effOk < 395) return `末尾 #[cfg(test)] 剥离后行数异常：${effOk}`
    const hygOk = evaluateFileHygiene({ fileRel: 'crates/core/src/lib.rs', fullText: rsTrailingOk, fullLineCount: 902, warnLines: 800 })
    if (hygOk.godFile) return `剥离末尾 #[cfg(test)] 后 <=800 仍误报 godFile：${JSON.stringify(hygOk.godFile)}`

    const prod820 = Array.from({ length: 820 }, (_, i) => `pub fn p${i}() -> usize { ${i} }`).join('\n')
    const hygProdOver = evaluateFileHygiene({ fileRel: 'crates/core/src/big.rs', fullText: `${prod820}\n${test500}\n`, fullLineCount: 1320, warnLines: 800 })
    if (!hygProdOver.godFile) return '生产代码本身 >800 行的 .rs 必须报 godFile'

    const rsLeadingBypass = `${test500}\n\n${prod400}\n`
    if (countEffectiveSourceLines(rsLeadingBypass, 'crates/core/src/cheat.rs') <= 800) {
      return '头部放置 #[cfg(test)] 不可绕过有效行数统计'
    }

    if (!TEST_CASE_RE.test('#[tokio::test]') || !TEST_CASE_RE.test('#[gpui::test]') || !TEST_CASE_RE.test('#[sqlx::test(fixtures("a"))]')) {
      return 'TEST_CASE_RE 未识别 Rust 路径属性测试宏'
    }
    if (TEST_CASE_RE.test('#[cfg(test)]')) {
      return 'TEST_CASE_RE 误匹配了 #[cfg(test)]'
    }

    const docLines = ['//! let x = 1;', '//! fn helper() {', '//!   return x;', '//! }', '//! pub struct A;']
    if (detectCommentedDeadCodeBlocks(buildLexedViews(docLines.join('\n'), 'rs')).length !== 0) {
      return 'Rust //! 模块文档注释误报为注释死代码'
    }
    const deadLines = ['// fn old_a() {', '//   let x = 1;', '//   return x;', '// }']
    if (detectCommentedDeadCodeBlocks(buildLexedViews(deadLines.join('\n'), 'rs')).length === 0) {
      return 'Rust 普通 // 死代码块应被拦截'
    }

    const archDir = tmpProject({
      'examples/demo.mjs': "import { x } from '../internal/secret.mjs'\nexport const d = x\n",
      'internal/secret.mjs': 'export const x = 1\n',
    })
    try {
      const skipRes = evaluateArchRules(archDir, ['examples/demo.mjs'], ['** -> internal/**'])
      if (skipRes.violations.length !== 0) return `examples/ 应默认跳过泛规则：${JSON.stringify(skipRes.violations)}`
      const explicitRes = evaluateArchRules(archDir, ['examples/demo.mjs'], ['examples/** -> internal/**'])
      if (explicitRes.violations.length === 0) return '显式约束 examples/** 必须拦截'
    } finally {
      rmTree(archDir)
    }

    const rustDir = tmpProject({
      'Cargo.toml': '[package]\nname = "demo"\nversion = "0.1.0"\nedition = "2021"\n',
      'src/lib.rs': 'pub fn a() -> i32 { 1 }\n',
      'tests/int_test.rs': '#[tokio::test]\nasync fn it_works() { assert_eq!(1, 1); }\n',
      'AGENTS.md': '## Dev Profile\n```yaml\nquick-test: cargo test -p demo\nfull-test: cargo test --workspace\nsmoke-verify: none\nmerge-gate: none\narch-rules: none\nhigh-risk: none\ndo-not-edit: none\n```\n',
    })
    try {
      const govRust = await runAbsAsync(GOVERN_SCRIPT, ['audit', rustDir, '--categories', 'tests', '--json'])
      const govRustJson = JSON.parse(govRust.stdout)
      if ((govRustJson.findings ?? []).some((f) => f.id === 'tests.unfiltered-quick-test')) {
        return `cargo test -p demo 不应误报 tests.unfiltered-quick-test：${JSON.stringify(govRustJson.findings)}`
      }
    } finally {
      rmTree(rustDir)
    }

    const expected20 = [
      'Add', 'AddAssign', 'Sub', 'SubAssign', 'Mul', 'Div',
      'Borrow', 'BorrowMut', 'Error', 'Iterator', 'IntoIterator', 'FromIterator',
      'FromStr', 'Index', 'IndexMut', 'Future', 'Read', 'Write', 'ToOwned', 'ToString',
    ]
    for (const tr of expected20) {
      if (!RUST_NOISE_TRAITS.has(tr)) return `RUST_NOISE_TRAITS 缺少 std trait: ${tr}`
    }
    if (RUST_NOISE_TRAITS.has('PaymentProcessor')) return 'RUST_NOISE_TRAITS 不应包含领域 trait'

    const mask = buildMockHelperLineMask([
      "const mock_user = () => 'u1'",
      'const prodToken = dangerousCall()',
    ], 'mjs')
    if (mask[0] !== true || mask[1] !== false) {
      return `buildMockHelperLineMask 单行箭头函数多标了生产行：${JSON.stringify(mask)}`
    }
    return true
  }])

  cases.push(['[E11-C8] 纯文档沙箱 verify --inner 分流与 Plan Sync 标题去方括号实测', async () => {
    const dir = makeCleanMiniRepo({
      '.github/workflows/check.yml': 'name: check\non: [push]\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - run: node --version\n',
      'AGENTS.md': [
        '# e11-c8',
        '',
        '## Dev Profile',
        '```yaml',
        'quick-test: node -e "process.exit(1)"',
        'full-test: node --version',
        'smoke-verify: none',
        'merge-gate: none',
        'arch-rules: none',
        'high-risk: none',
        'do-not-edit: none',
        '```',
      ].join('\n'),
    })
    try {
      const st = await runAbsAsync(FLOW_SCRIPT, ['start', '--sandbox', '--task', 'c8-doc-sb', '--agent', 'impl-a', '--json'], { cwd: dir })
      if (st.status !== 0) return `start --sandbox 失败：${st.stderr}`
      const sbRoot = join(dir, '.worktrees', 'sandbox-c8-doc-sb')
      writeFileSync(join(sbRoot, 'README.md'), '# e11-c8\n\nUpdated guide.\n', 'utf8')
      gitCommitFast(sbRoot, 'docs: update readme')
      const verDoc = await runAbsAsync(FLOW_SCRIPT, ['verify', '--task', 'c8-doc-sb', '--inner', '--json'], { cwd: sbRoot })
      if (verDoc.status !== 0) return `纯文档沙箱 verify --inner 失败：${verDoc.stdout}${verDoc.stderr}`
      const verDocJson = JSON.parse(verDoc.stdout)
      if (verDocJson.skippedReason !== 'inner-low-risk-doc' || verDocJson.inner !== true) {
        return `纯文档沙箱 verify --inner 未命中 inner-low-risk-doc：${verDoc.stdout}`
      }
      const nextText = JSON.stringify(verDocJson.nextSteps ?? [])
      if (!nextText.includes('promote') || nextText.includes('submit')) {
        return `沙箱 verify --inner nextSteps 应指向 promote 而非 submit：${nextText}`
      }

      writeFileSync(join(sbRoot, 'src/index.mjs'), 'export const ok = 2\n', 'utf8')
      gitCommitFast(sbRoot, 'feat: modify code')
      const verCode = await runAbsAsync(FLOW_SCRIPT, ['verify', '--task', 'c8-doc-sb', '--inner', '--json'], { cwd: sbRoot })
      if (verCode.status === 0) return `含代码改动的沙箱 verify --inner 不应跳过 quick-test：${verCode.stdout}`

      const comments = []
      const fakeBackend = {
        kind: 'github',
        capabilities: { api: true, issues: true },
        async postComment(args) { comments.push(args.body); return { ok: true } },
        async getIssue() { return { ok: true, number: 1, title: 'demo', body: 'body', state: 'open' } },
        async updateIssueBody() { return { ok: true } },
        async addLabels() { return { ok: true } },
        async removeLabel() { return { ok: true } },
      }
      const specPath = 'docs/specs/261130-c8-spec.md'
      mkdirSync(join(dir, 'docs', 'specs'), { recursive: true })
      writeFileSync(join(dir, specPath), '---\nkind: spec\ntitle: C8 Spec\nstatus: draft\nissue: 1\n---\n# C8 Spec\n', 'utf8')
      const gitDir = join(dir, '.git')
      await syncPlanPhaseToBackend({
        repoRoot: dir,
        mainRoot: dir,
        gitDir,
        backend: fakeBackend,
        targetRepo: 'demo/repo',
        issueNumber: 1,
        phase: 'critique-pass',
        file: specPath,
        round: 1,
        actor: 'crit-a',
        summary: '通过审核',
      })
      if (comments.length === 0) return 'plan-sync 未发出评论'
      if (comments[0].includes('[Plan Sync]') || !comments[0].includes('<!-- pf:plan-sync') || !/^###\s+/m.test(comments[0])) {
        return `plan-sync 评论格式不符合无方括号约定：${comments[0]}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])
}
