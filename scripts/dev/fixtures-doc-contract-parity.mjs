/**
 * fixtures-doc-contract-parity.mjs —— 文档模板契约对齐、退出码单源、入口预算瘦身与静态门禁正反双向夹具。
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { blockedExitOf, EXIT } from '../../kit/skills/lib/exit-codes.mjs'
import { DARK_BASELINE } from './cli-parity.mjs'
import { evaluateExitCodeParity } from './exit-code-parity.mjs'
import { rmTree, runAbsAsync, SKILL_ROOT, tmpProject } from './fixtures-helpers.mjs'
import { evergreenFreshnessErrors } from './preflight-suite-checks.mjs'
import { evaluateSkillSubcommandCoverage, evaluateSubcommandParity } from './subcommand-parity.mjs'

const THREE_POWERS_DOCS = [
  'SKILL.md',
  'AGENTS.md',
  'templates/agents-project.md',
  'references/collaboration.md',
  'README.md',
  'README.en.md',
  'CONTRIBUTING.md',
  'templates/contributing.md',
  'RELEASING.md',
  'templates/pull-request-template.md',
  '.github/pull_request_template.md',
  'kit/skills/dev-flow/SKILL.md',
  'kit/skills/dev-review/SKILL.md',
  'docs/TDD.md',
]

function readRepoFile(rel) {
  return readFileSync(join(SKILL_ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
}

export function registerDocContractParityCases(cases) {
  cases.push(['doc-contract-parity C1：事实反转校准与跨 14 份文档三权分立零例外对齐', async () => {
    for (const rel of THREE_POWERS_DOCS) {
      const text = readRepoFile(rel)
      if (/审查者或调度者|允许调度者/.test(text)) {
        return `${rel} 仍残留「审查者或调度者 / 允许调度者」旧口径`
      }
      if (/\bA[34]\b/.test(text)) {
        return `${rel} 仍残留内部编号 A3/A4`
      }
    }

    const tplRel = readRepoFile('templates/releasing.md')
    if (!tplRel.includes('git show "$TAG:$VERSION_MANIFEST"') || tplRel.includes('改清单、提交、推送，再手动重跑')) {
      return 'templates/releasing.md 未修正标签树版本不匹配排障事实反转'
    }
    if (tplRel.includes('安装方会自己构建、宿主直接从仓库或制品库加载产物')) {
      return 'templates/releasing.md 仍残留产物入库条件事实反转'
    }
    if (!tplRel.includes('安装方**不**会自己构建') && !tplRel.includes('安装方不会自己构建')) {
      return 'templates/releasing.md 缺少「安装方不会自己构建」产物入库校准表述'
    }

    const collab = readRepoFile('references/collaboration.md')
    if (collab.includes('且非 `smoke-verify: none`') || !collab.includes('smoke-verify: none` 仅在全仓无真实测试命令时豁免')) {
      return 'references/collaboration.md 未校准 smoke-verify: none 豁免口径'
    }
    if (collab.includes('紧凑摘要单') || !collab.includes('renderReviewSection({ isFull: true })')) {
      return 'references/collaboration.md 未对齐全量对等审查单 renderReviewSection({ isFull: true })'
    }

    const handoff = readRepoFile('references/handoff.md')
    if (!handoff.includes('## 四、交棒前四步清单') || !handoff.includes('pendingConflicts') || !handoff.includes('--preview-hash')) {
      return 'references/handoff.md 缺少 v3 pendingConflicts / --preview-hash 或破坏了「## 四、交棒前四步清单」标题'
    }
    const sec4 = handoff.split('## 四、交棒前四步清单')[1] ?? ''
    if (/^\s*5\.\s+/m.test(sec4) || !sec4.includes('Day-2')) {
      return 'references/handoff.md 四步清单仍有第 5 编号项或丢失 Day-2 补充说明'
    }

    const surveyRef = readRepoFile('references/survey.md')
    if (!surveyRef.includes('15 项') || surveyRef.includes('13 项') || surveyRef.includes('2–4 个')) {
      return 'references/survey.md 未将产物数与并行分片数校准为 15 项与 2–5 个'
    }

    const contrib = readRepoFile('CONTRIBUTING.md')
    if (contrib.includes('核心五条') || !contrib.includes('node scripts/dev/merge-gate.mjs')) {
      return 'CONTRIBUTING.md 未修正「核心五条」或未指向 merge-gate.mjs'
    }
    if ((contrib.match(/verify-injections\.mjs/g) ?? []).length > 1) {
      return 'CONTRIBUTING.md 仍重复列出 verify-injections.mjs'
    }

    const readmeZh = readRepoFile('README.md')
    const readmeEn = readRepoFile('README.en.md')
    if (!readmeZh.includes('里程碑') || !readmeZh.includes('宿主中立') || !readmeZh.includes('backup.mjs') || !readmeZh.includes('update.mjs')) {
      return 'README.md 未补齐与 README.en.md 的三处细节差异（里程碑、宿主中立、backup.mjs/update.mjs 共用）'
    }
    if (readmeZh.includes('合并默认分支、发版、改历史与**弱化门禁**必须人点头')
      || readmeEn.includes('merging into default branches, tagging releases, rewriting history, and weakening a gate require human sign-off')) {
      return 'README.md 或 README.en.md 仍存在合并权限句内矛盾'
    }

    return true
  }])

  cases.push(['doc-contract-parity C2/C3：退出码单源、review-pack --help 与入口/技能预算瘦身', async () => {
    if (blockedExitOf('SELF_REVIEW_REJECTED') !== EXIT.FACT) {
      return `SELF_REVIEW_REJECTED 未登记为 EXIT.FACT：actual=${blockedExitOf('SELF_REVIEW_REJECTED')}`
    }
    if (blockedExitOf('BLOCKED_VISUAL_EVIDENCE_PLACEHOLDER') !== EXIT.FACT) {
      return `BLOCKED_VISUAL_EVIDENCE_PLACEHOLDER 未登记为 EXIT.FACT：actual=${blockedExitOf('BLOCKED_VISUAL_EVIDENCE_PLACEHOLDER')}`
    }
    if ((DARK_BASELINE['审查入口'] ?? []).includes('escalate')) {
      return 'scripts/dev/cli-parity.mjs DARK_BASELINE[审查入口] 仍保留已公开参数 escalate'
    }

    const helpRes = await runAbsAsync('kit/skills/dev-review/scripts/review-pack.mjs', ['--help'], { cwd: SKILL_ROOT })
    if (helpRes.status !== 0 || helpRes.stdout.includes('2=usage/self-review') || !helpRes.stdout.includes('2=usage') || !helpRes.stdout.includes('--escalate')) {
      return `review-pack --help 未修正 2=usage 或缺 --escalate：\n${helpRes.stdout}`
    }

    const agentsMd = readRepoFile('AGENTS.md')
    if (agentsMd.includes('异常自动脱敏建单')) {
      return 'AGENTS.md 定制段仍残留旧口径「异常自动脱敏建单」'
    }
    const agentsBytes = statSync(join(SKILL_ROOT, 'AGENTS.md')).size
    const tplAgentsBytes = statSync(join(SKILL_ROOT, 'templates/agents-project.md')).size
    const rootSkillBytes = statSync(join(SKILL_ROOT, 'SKILL.md')).size
    if (agentsBytes > 19500) return `AGENTS.md 超预算：${agentsBytes} B > 19500 B`
    if (tplAgentsBytes > 14500) return `templates/agents-project.md 超预算：${tplAgentsBytes} B > 14500 B`
    if (rootSkillBytes > 13824) return `SKILL.md 超 13.5KB 目标：${rootSkillBytes} B > 13824 B`

    const skillDirs = readdirSync(join(SKILL_ROOT, 'kit/skills'), { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.startsWith('dev-'))
      .map((d) => d.name)
      .sort()
    for (const dir of skillDirs) {
      const sz = statSync(join(SKILL_ROOT, 'kit/skills', dir, 'SKILL.md')).size
      if (sz >= 12800) return `kit/skills/${dir}/SKILL.md 超 12.5KB 目标：${sz} B >= 12800 B`
    }

    const remoteGh = readRepoFile('references/remote-github.md')
    if (!remoteGh.includes('`references/publish.md`「一、该不该发」') || remoteGh.includes('1. **不配置发版流水线**')) {
      return 'references/remote-github.md 未去重 5 选 1 菜单或未指向 H2 标题 `references/publish.md`「一、该不该发」'
    }

    const planSkill = readRepoFile('kit/skills/dev-plan/SKILL.md')
    const flowSkill = readRepoFile('kit/skills/dev-flow/SKILL.md')
    const reviewSkill = readRepoFile('kit/skills/dev-review/SKILL.md')
    const exploreSkill = readRepoFile('kit/skills/dev-explore/SKILL.md')
    const vtSkill = readRepoFile('kit/skills/dev-verify-tools/SKILL.md')
    const govSkill = readRepoFile('kit/skills/dev-govern/SKILL.md')
    if (!planSkill.includes('--pr-diff-base') || !planSkill.includes('--parent-brief')) {
      return 'kit/skills/dev-plan/SKILL.md 缺少 brief 的 --pr-diff-base / --parent-brief'
    }
    if (!flowSkill.includes('--reopen') || !flowSkill.includes('--worktree') || !flowSkill.includes('--reviewer-id')) {
      return 'kit/skills/dev-flow/SKILL.md 缺少 rework --reopen / start --worktree / merge --reviewer-id'
    }
    if (!reviewSkill.includes('--summary') || !reviewSkill.includes('--visual-blocked-reason') || !reviewSkill.includes('--no-escalate')) {
      return 'kit/skills/dev-review/SKILL.md 缺少 record 参数说明'
    }
    if (!exploreSkill.includes('--topic')) return 'kit/skills/dev-explore/SKILL.md 命令块缺少 --topic'
    if (!vtSkill.includes('--telemetry-spans')) return 'kit/skills/dev-verify-tools/SKILL.md 缺少 --telemetry-spans'
    if (!govSkill.includes('--strict') || govSkill.includes('--audit-only')) {
      return 'kit/skills/dev-govern/SKILL.md 缺少 audit --strict 或仍残留旧 --audit-only 标志'
    }
    return true
  }])

  cases.push(['doc-contract-parity C4/C5：功能地图与 TDD 刷新及 SKILL 子命令/内部编号门禁（正反双向）', async () => {
    // 正面：真实仓库通过 SKILL 子命令覆盖与常青文档检查
    const cov = evaluateSkillSubcommandCoverage(SKILL_ROOT)
    if (!cov.ok) return `真实仓库 SKILL 子命令覆盖失败：${cov.failures.join('；')}`
    const fullParity = evaluateSubcommandParity(SKILL_ROOT)
    if (!fullParity.ok || fullParity.notes.filter((n) => n.includes('full:')).length !== 6) {
      return `subcommand-parity notes 契约漂移：${JSON.stringify(fullParity)}`
    }

    const fm = JSON.parse(readRepoFile('docs/feature-map.json'))
    const vtFeature = fm.features.find((f) => f.id === 'dev-verify-tools')
    if (!vtFeature?.modules?.includes('kit/skills/lib/architecture-map-verify.mjs')
      || !vtFeature?.modules?.includes('kit/skills/lib/static-analyzer-git.mjs')) {
      return 'docs/feature-map.json dev-verify-tools 缺少 architecture-map-verify.mjs 或 static-analyzer-git.mjs'
    }
    const exitFeature = fm.features.find((f) => f.id === 'flow-truth-exit')
    if (/\b136\b/.test(exitFeature?.description ?? '')) {
      return `docs/feature-map.json flow-truth-exit 仍含硬编码数字 136：${exitFeature?.description}`
    }
    const allRefs = new Set(fm.features.flatMap((f) => f.testRefs ?? []))
    for (const requiredRef of [
      'scripts/dev/fixtures-doc-contract-parity.mjs',
      'scripts/dev/fixtures-ownership-concurrency-rust.mjs',
      'scripts/dev/fixtures-scale-analyzer-govern.mjs',
      'scripts/dev/fixtures-timeline-mainline.mjs',
    ]) {
      if (!allRefs.has(requiredRef)) return `docs/feature-map.json 缺少 testRef：${requiredRef}`
    }

    const tdd = readRepoFile('docs/TDD.md')
    const overLines = tdd.split('\n')
      .map((line, i) => ({ lineNo: i + 1, bytes: Buffer.byteLength(line, 'utf8') }))
      .filter((x) => x.bytes > 2500)
    if (overLines.length > 0) {
      return `docs/TDD.md 存在超过 2500 B 的单行文字墙：${JSON.stringify(overLines)}`
    }
    if (!tdd.includes('project-forge-{cache,conflicts,backups}') || !tdd.includes('fixtures-conv-s3.mjs')) {
      return 'docs/TDD.md 缺少仓外 cache/conflicts/backups 目录说明或丢失 fixtures-conv-s3.mjs 锚点'
    }

    // 反面 1：仅含 review-pack.mjs（缺独立 pack）和 doc-slice-graph.mjs（缺独立 slice）必须被非连字符词边界拦截
    const fakeRoot = tmpProject({
      'kit/skills/dev-flow/SKILL.md': 'inspect next explore intake start promote issue close milestone claim release finalize verify submit rework sync merge cleanup status abort batch\n',
      'kit/skills/dev-plan/SKILL.md': 'next note brief triage init clarify link audit critique-scope critique-pass critique-reject critique-continue critique-override approve archive supersede list doc-slice-graph.mjs\n',
      'kit/skills/dev-govern/SKILL.md': 'audit reconcile plan issues record cluster sample retro release-prep\n',
      'kit/skills/dev-review/SKILL.md': 'review-pack.mjs record override check-empirical check-fault\n',
      'kit/skills/dev-verify-tools/SKILL.md': 'sync create run audit clean render\n',
      'kit/skills/dev-iterate/SKILL.md': 'plan generate run cycle\n',
    })
    try {
      const negCov = evaluateSkillSubcommandCoverage(fakeRoot)
      const joined = negCov.failures.join('\n')
      if (negCov.ok || !joined.includes('missing=[slice]') || !joined.includes('missing=[pack]')) {
        return `非连字符词边界未能拦截 doc-slice-graph.mjs / review-pack.mjs 假命中：${JSON.stringify(negCov)}`
      }
    } finally {
      rmTree(fakeRoot)
    }

    // 反面 2：注入 A3/A4 到模板与常青文档必须被 evergreenFreshnessErrors 拦截
    const leakErrs = evergreenFreshnessErrors({
      skillVersion: '7.0.0',
      docs: [
        { name: 'templates/agents-project.md', text: '测试 A3 泄漏' },
        { name: 'references/collaboration.md', text: '测试 A4 泄漏' },
      ],
    })
    if (leakErrs.length !== 2) {
      return `evergreenFreshnessErrors 未同时拦截 A3/A4 泄漏：${JSON.stringify(leakErrs)}`
    }

    // 反面 3：未登记退出码必须被 evaluateExitCodeParity 拦截
    const unregistered = evaluateExitCodeParity(
      [{ file: 'kit/skills/lib/fake.mjs', text: "return { code: 'UNREGISTERED_FAKE_CODE', exitCode: EXIT.FACT }" }],
      blockedExitOf,
    )
    if (unregistered.ok) return 'evaluateExitCodeParity 未拦截未登记的阻断码'

    return true
  }])
}
