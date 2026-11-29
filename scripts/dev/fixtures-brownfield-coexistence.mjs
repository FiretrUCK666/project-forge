/**
 * fixtures-brownfield-coexistence.mjs —— 存量项目共存去噪、流式审计、多平台模板水合与协调者全量重注入（Issue #267 C1–C7）正反双向断言。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { customSkillsBlock } from '../lib/agents-defaults.mjs'
import { headingLines, sectionAlreadyPresent } from '../lib/agents-sections.mjs'
import { verifyClaims } from '../lib/claims.mjs'
import { AGENTS_MANAGED_MAX_BYTES, measureAgentsBytes } from '../lib/protocol.mjs'
import { toMarkdown } from '../lib/render.mjs'
import { buildGitignoreAnchorAdvice } from '../lib/survey-workspace.mjs'
import { isMainModule } from '../lib/text.mjs'
import { resolveAvailableSkills, resolveNextSteps } from '../../kit/skills/lib/cli.mjs'
import { isSensitiveSecretFile, matchSecretContentLine } from '../../kit/skills/lib/credential-scan.mjs'
import { extractContractClaims } from '../../kit/skills/lib/doc-facts.mjs'
import { buildDocGraph } from '../../kit/skills/lib/doc-graph.mjs'
import { buildMultiTaskWavePlan, collectPlanDocs, isGeneratedMirrorScopePath } from '../../kit/skills/lib/doc-slice-graph.mjs'
import { createIssueWithLabelFallback } from '../../kit/skills/lib/escalation.mjs'
import { parseYamlIssueFormToMarkdown, resolveIssueTemplate } from '../../kit/skills/lib/issue-template-hydrate.mjs'
import { ISSUE_TEMPLATE_DIRS, PR_TEMPLATE_DIRS } from '../../kit/skills/lib/platform-registry.mjs'
import { resolvePrTemplatePath } from '../../kit/skills/lib/pr-template-hydrate.mjs'
import { parseAgentsProfile } from '../../kit/skills/lib/profile.mjs'
import { buildCoordinatorRehydration, formatCoordinatorRehydrationBlock } from '../../kit/skills/lib/session-orient.mjs'
import { appendGovernSignal } from '../../kit/skills/lib/signals.mjs'
import { hasSubstantiveBriefContent, legacySanitizeBriefKey, readBriefSidecar, resolveBriefPaths, sanitizeBriefKey } from '../../kit/skills/lib/visual-brief-store.mjs'
import { resolveCoordinatorNextStepCommand } from '../../kit/skills/lib/workflow-policy-next.mjs'
import { auditFilesStreaming } from '../../kit/skills/dev-govern/scripts/govern-checks.mjs'
import { inspectManifest } from '../../kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs'
import { gitInit, rmTree, runAbsAsync, runNode, SKILL_ROOT, survey, tmpProject } from './fixtures-helpers.mjs'

export function registerBrownfieldCoexistenceCases(cases) {
  cases.push(['Coexistence C1：协调者全态全量重注入、--handoff 派发与多 worktree 波次排重（正反双向）', async () => {
    const mkTask = (id, file) => JSON.stringify({
      taskId: id, slug: id, status: 'claimed', claimedAt: '2026-11-29T01:00:00Z', caseType: 3,
      explored: { at: '2026-11-29T01:05:00Z', tier: 'fast' }, branch: `feat/${id}`, baseBranch: 'main',
      files: [file], scopeFiles: [file], rounds: [],
    })
    const dir = tmpProject({
      'package.json': '{"name":"c1-rehydrate","version":"1.0.0","private":true}',
      'AGENTS.md': '# c1-rehydrate\n\n## 行事总纲与决策准则\n- 治本不治标：锚定业务目标先质疑前提。\n- 融入结构：优先单源收口。\n\n## Dev Profile\n```yaml\nquick-test: none\nfull-test: none\nsmoke-verify: none\nmerge-gate: none\n```\n',
      'docs/TDD.md': '# TDD\n\n## 核心模块\n\n`src/a.mjs` 与 `src/b.mjs`。\n',
      'docs/specs/261129-draft-stuck-spec.md': '---\nkind: spec\nstatus: draft\ntask_id: stuck-x\n---\n# Draft Stuck\n',
      'docs/todo/261129-retro-fix-todo.md': '---\nkind: todo\nstatus: active\nsource: retro\n---\n# Retro Fix\n- [ ] R1: fix\n',
      'docs/specs/261129-slice-c-spec.md': '---\nkind: spec\nstatus: draft\nupdated: 2026-11-28\ntask_id: slice-c\nscope_files:\n  - src/c.mjs\ndepends_on: []\n---\n# Slice C (stale main copy)\n',
      'src/a.mjs': 'export const a = 1\n',
      'src/b.mjs': 'export const b = 2\n',
      'src/c.mjs': 'export const c = 3\n',
      '.worktrees/.state/session-state.json': JSON.stringify({
        version: 2, activeTopicId: 'auth-rework',
        topics: {
          'auth-rework': {
            topicId: 'auth-rework', topic: 'auth-rework', facts: { gateway: 'envoy', authMode: 'jwt' },
            decisions: ['统一走单源会话重注入'], nonGoals: ['本期不改外部 API'],
            deadEnds: ['局部截断拼接会导致原则丢失'], anchors: ['src/a.mjs'],
            open: [{ id: 'Q1', status: 'open', text: '是否开启审计采样' }],
          },
        },
      }),
      '.worktrees/.state/tasks/task-a.json': mkTask('task-a', 'src/a.mjs'),
      '.worktrees/.state/tasks/task-b.json': mkTask('task-b', 'src/b.mjs'),
      '.worktrees/impl-slice-c/docs/specs/261129-slice-c-spec.md': '---\nkind: spec\nstatus: approved\nupdated: 2026-11-29\ntask_id: slice-c\nscope_files:\n  - src/c.mjs\ndepends_on: []\n---\n# Slice C (fresh worktree copy)\n',
    })
    gitInit(dir)
    try {
      const reh = buildCoordinatorRehydration(dir, {
        retroHint: { code: 'WARN_RETRO_PENDING', message: '存在未消化复盘聚簇', command: 'govern-audit.mjs retro --auto --json' },
      })
      if ((reh.principleLines?.length ?? 0) === 0) return 'C1 buildCoordinatorRehydration 缺少 principleLines'
      const topic = reh.activeTopics?.[0]
      if (!topic || !topic.decisions?.includes('统一走单源会话重注入') || !topic.nonGoals?.includes('本期不改外部 API') || !topic.deadEnds?.includes('局部截断拼接会导致原则丢失')) {
        return `C1 working brief 信息被精简丢失：${JSON.stringify(topic)}`
      }
      if (!reh.stuck?.some((s) => s.file.includes('draft-stuck'))) return `C1 缺少 stuck 卡点：${JSON.stringify(reh.stuck)}`
      if (!reh.remediationTodos?.some((f) => f.includes('retro-fix'))) return `C1 缺少 remediationTodos：${JSON.stringify(reh.remediationTodos)}`
      const block = formatCoordinatorRehydrationBlock(reh, dir)
      for (const must of ['预初始化讨论缓冲', '统一走单源会话重注入', '本期不改外部 API', '局部截断拼接会导致原则丢失', '高维原则锚点', '规划文档卡点', '待消化治理提醒']) {
        if (!block.includes(must)) return `C1 重注入块缺失关键片段 "${must}"`
      }

      const flowRel = 'kit/skills/dev-flow/scripts/flow.mjs'
      const ambJson = await runAbsAsync(flowRel, ['next', '--json'], { cwd: dir })
      if (ambJson.status !== 0) return `C1 ambiguous flow next --json 失败：${ambJson.stderr}`
      const amb = JSON.parse(ambJson.stdout)
      if (amb.phase !== 'ambiguous' || !amb.rehydration?.principleLines?.length || !amb.rehydration?.activeTopics?.length) {
        return `C1 ambiguous 未注入完整 rehydration：${JSON.stringify(amb.rehydration)}`
      }
      if (!String(amb.command ?? '').includes('batch plan') || !String(amb.command ?? '').includes('--handoff')) {
        return `C1 ambiguous 并行波次未默认指向 batch plan --handoff：${amb.command}`
      }
      const ambTxt = await runAbsAsync(flowRel, ['next'], { cwd: dir })
      if (!ambTxt.stdout.includes('高维原则锚点') || !ambTxt.stdout.includes('预初始化讨论缓冲')) {
        return `C1 ambiguous 文本输出缺失重注入块：${ambTxt.stdout.slice(0, 400)}`
      }

      const singleJson = await runAbsAsync(flowRel, ['next', '--task', 'task-a', '--json'], { cwd: dir })
      if (singleJson.status !== 0) return `C1 单活跃任务 flow next --json 失败：${singleJson.stderr}`
      const single = JSON.parse(singleJson.stdout)
      if (!single.rehydration?.principleLines?.length || !single.rehydration?.stuck?.length) {
        return `C1 单活跃任务未注入完整 rehydration：${JSON.stringify(single.rehydration)}`
      }
      if (!String(single.command ?? '').includes('flow.mjs" next --task task-a --handoff')) {
        return `C1 单活跃派发阶段未使用 next --task --handoff：${single.command}`
      }
      const singleHandoffRun = await runAbsAsync(flowRel, ['next', '--task', 'task-a', '--handoff', '--json'], { cwd: dir })
      const singleHandoff = JSON.parse(singleHandoffRun.stdout)
      if (String(singleHandoff.command ?? '').includes('--handoff')) {
        return `C1 已带 --handoff 时不应重复输出 --handoff：${singleHandoff.command}`
      }

      const inspJson = JSON.parse((await runAbsAsync(flowRel, ['inspect', '--json'], { cwd: dir })).stdout)
      if (!inspJson.rehydration?.principleLines?.length || !inspJson.rehydration?.activeTopics?.length) {
        return `C1 flow inspect --json 未附带完整 rehydration：${JSON.stringify(inspJson.rehydration)}`
      }
      const inspTxt = (await runAbsAsync(flowRel, ['inspect'], { cwd: dir })).stdout
      if (!inspTxt.includes('高维原则锚点') || !inspTxt.includes('预初始化讨论缓冲')) {
        return 'C1 flow inspect 文本输出未渲染重注入块'
      }

      const planDocs = collectPlanDocs(dir)
      const sliceCDoc = planDocs.find((d) => d.rel === 'docs/specs/261129-slice-c-spec.md')
      if (!sliceCDoc || sliceCDoc.status !== 'approved') {
        return `C1 collectPlanDocs 未优先读取 worktree 最新 SPEC：${JSON.stringify(sliceCDoc?.status)}`
      }

      if (!isGeneratedMirrorScopePath('.agents/skills/dev-flow/scripts/flow.mjs') || !isGeneratedMirrorScopePath('.agents/skills/.pf-manifest.json')) {
        return 'C1 isGeneratedMirrorScopePath 未匹配 .agents/ 生成镜像'
      }
      const wavePar = buildMultiTaskWavePlan(
        [
          { taskId: 'task-a', scopeFiles: ['src/a.mjs', '.agents/skills/dev-flow/scripts/flow.mjs'] },
          { taskId: 'task-b', scopeFiles: ['src/b.mjs', '.agents/skills/.pf-manifest.json'] },
        ],
        { 'task-a': [], 'task-b': ['.agents/skills/dev-flow/scripts/flow.mjs'] },
      )
      if (!wavePar.parallelDispatch || wavePar.waves[0]?.tasks?.length !== 2) {
        return `C1 互不重叠切片（含空 filesByTask 与 .agents/ 镜像）未并入 Wave 1 并行：${JSON.stringify(wavePar)}`
      }

      // 反向断言：真实写域重叠必须串行拆波；非派发阶段（needs-verify）不改写为 --handoff
      const waveOverlap = buildMultiTaskWavePlan([
        { taskId: 'ov-a', scopeFiles: ['src/shared.mjs'] },
        { taskId: 'ov-b', scopeFiles: ['src/shared.mjs'] },
      ])
      if (waveOverlap.parallelDispatch || waveOverlap.waves.length < 2) {
        return `C1 反向失败：真实写域重叠未串行拆波：${JSON.stringify(waveOverlap)}`
      }
      const verifyCmd = resolveCoordinatorNextStepCommand(
        { taskId: 'task-a', phase: 'needs-verify', command: 'node ".agents/skills/dev-flow/scripts/flow.mjs" verify --task task-a --mode full' },
        { handoff: false },
      )
      if (verifyCmd.includes('--handoff')) {
        return `C1 反向失败：needs-verify 非派发阶段被误改为 --handoff：${verifyCmd}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['Coexistence C2：短 ASCII Brief 键与旧名兼容、只读调研直通、--files 0、兄弟套件自感知与 --out（正反双向）', async () => {
    const zhKey = sanitizeBriefKey('多租户脱敏日志与权限边界核对超级长中文主题名')
    if (!/^[a-z0-9-]+-[a-f0-9]{6}$/.test(zhKey) || zhKey.length > 48) {
      return `C2 sanitizeBriefKey 未生成纯 ASCII 短哈希键：${zhKey}`
    }
    const asciiShort = sanitizeBriefKey('tenant-mask-v2')
    if (asciiShort !== 'tenant-mask-v2') return `C2 短 ASCII 键被无故改写：${asciiShort}`
    if (hasSubstantiveBriefContent({ goals: [], affectedDomains: [], decisions: [], openQuestions: [] })) {
      return 'C2 hasSubstantiveBriefContent 对空壳简报误返回 true'
    }
    if (!hasSubstantiveBriefContent({ goals: ['核对多租户边界'] })) {
      return 'C2 hasSubstantiveBriefContent 对含 goals 简报误返回 false'
    }

    const dir = tmpProject({
      'package.json': JSON.stringify({ name: 'c2-brief', version: '1.0.0', private: true }),
      'README.md': '# c2-brief\n',
      'src/auth.mjs': 'export const auth = 1\n',
    })
    gitInit(dir)
    try {
      // 旧未哈希中文简报文件兼容读盘
      const rawTopic = '旧中文主题兼容'
      const legacyKey = legacySanitizeBriefKey(rawTopic)
      const briefDir = resolveBriefPaths(dir, rawTopic).dir
      mkdirSync(briefDir, { recursive: true })
      writeFileSync(join(briefDir, `${legacyKey}.json`), JSON.stringify({
        briefKey: legacyKey,
        title: rawTopic,
        goals: ['保留旧简报可读'],
        revisions: [],
      }), 'utf8')
      const legacyRead = readBriefSidecar(dir, rawTopic)
      if (!legacyRead?.goals?.includes('保留旧简报可读')) {
        return `C2 readBriefSidecar 未兼容旧中文文件名：${JSON.stringify(legacyRead)}`
      }

      // 工作区制造未提交脏文件，验证 --files 0 跳过脏采集且只读调研直通 Case 1
      writeFileSync(join(dir, 'src/dirty-unrelated.mjs'), 'export const d = 1\n')
      const docPlanRel = 'kit/skills/dev-plan/scripts/doc-plan.mjs'
      const docPlanAbs = join(SKILL_ROOT, docPlanRel)
      const roOutFile = join(dir, 'triage-ro.json')
      const roRes = await runAbsAsync(docPlanRel, ['triage', '只读调研 auth 模块是否需要重构', '--files', '0', '--json', '--out', roOutFile], { cwd: dir })
      if (roRes.status !== 0 || !existsSync(roOutFile)) {
        return `C2 只读调研 triage --out 失败：${roRes.stderr}`
      }
      const roBuf = readFileSync(roOutFile)
      if (roBuf[0] === 0xef && roBuf[1] === 0xbb && roBuf[2] === 0xbf) return 'C2 --out 写入了 UTF-8 BOM'
      const roJson = JSON.parse(roBuf.toString('utf8'))
      if (roJson.caseType !== 1 || roJson.recommendedEntry !== 'direct' || roJson.pureDocCheck?.kind !== 'read-only-research') {
        return `C2 只读调研 + --files 0 未直通 Case 1：${JSON.stringify({ caseType: roJson.caseType, entry: roJson.recommendedEntry, pure: roJson.pureDocCheck })}`
      }

      // 反向断言：带改码动词或 --touches-contract 绝不放行 Case 1
      const editRes = await runAbsAsync(docPlanRel, ['triage', '修改 auth 登录接口并重构 token', '--files', '0', '--json'], { cwd: dir })
      const editJson = JSON.parse(editRes.stdout)
      if (editJson.caseType === 1 || editJson.pureDocCheck?.kind === 'read-only-research') {
        return `C2 反向失败：含修改动词的诉求被误判为 Case 1 只读调研：${JSON.stringify(editJson)}`
      }
      const contractRes = await runAbsAsync(docPlanRel, ['triage', '只读调研接口契约', '--files', '0', '--touches-contract', '--json'], { cwd: dir })
      const contractJson = JSON.parse(contractRes.stdout)
      if (contractJson.caseType === 1) {
        return `C2 反向失败：带 --touches-contract 被误判为 Case 1：${JSON.stringify(contractJson)}`
      }

      // 兄弟套件自感知（正向）+ C10 保护（反向：非技能入口不误探测）
      const sib = resolveAvailableSkills(dir, { scriptPath: docPlanAbs })
      if (!sib.hasSkillsDir || sib.resolvedFrom !== 'sibling-kit' || !sib.available.has('dev-plan')) {
        return `C2 兄弟套件自感知失败：${JSON.stringify(sib)}`
      }
      const steps = resolveNextSteps([{ skill: 'dev-plan', text: 'node ".agents/skills/dev-plan/scripts/doc-plan.mjs" triage "x"' }], { repoRoot: dir, scriptPath: docPlanAbs })
      if (!steps[0]?.includes('kit/skills/dev-plan/scripts/doc-plan.mjs')) {
        return `C2 sibling-kit 未重写为可执行兄弟路径：${JSON.stringify(steps)}`
      }
      const nonSkill = resolveAvailableSkills(dir, { scriptPath: join(SKILL_ROOT, 'scripts/dev/fixtures.mjs') })
      if (nonSkill.hasSkillsDir || nonSkill.resolvedFrom !== 'none') {
        return `C2 反向失败（击穿 C10）：非技能脚本触发了兄弟套件回退：${JSON.stringify(nonSkill)}`
      }

      // --out 覆盖 survey / review / govern-audit
      const surveyOut = join(dir, 'survey-out.md')
      const survRes = await runNode('survey.mjs', [dir, '--markdown', '--out', surveyOut], { cwd: dir })
      if (survRes.status !== 0 || !existsSync(surveyOut) || !readFileSync(surveyOut, 'utf8').includes('执行摘要')) {
        return `C2 survey --out 写盘失败：${survRes.stderr}`
      }
      const revOut = join(dir, 'review-out.txt')
      await runNode('review.mjs', [dir, '--out', revOut], { cwd: dir })
      if (!existsSync(revOut)) return 'C2 review --out 未落盘'
      const govOut = join(dir, 'gov-out.json')
      await runAbsAsync('kit/skills/dev-govern/scripts/govern-audit.mjs', ['audit', dir, '--json', '--out', govOut], { cwd: dir })
      if (!existsSync(govOut)) return 'C2 govern-audit --out 未落盘'
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['Coexistence C3：gitignore 4 行解锁、遮蔽折叠、百级技能摘要、24KB 预警、Build 关键字、4KB 摘要头与多保护分支（正反双向）', async () => {
    const parentAdv = buildGitignoreAnchorAdvice('.agents/', '.agents/skills/dev-flow/SKILL.md', '.gitignore')
    for (const ln of ['!.agents/', '.agents/*', '!.agents/skills/', '!.agents/skills/**']) {
      if (!parentAdv.includes(ln)) return `C3 父目录 .agents/ 解锁缺少 ${ln}：${parentAdv}`
    }
    const childAdv = buildGitignoreAnchorAdvice('.agents/skills/', '.agents/skills/dev-flow/SKILL.md', '.gitignore')
    if (childAdv.includes('.agents/*')) return `C3 反向失败：子目录规则不应强塞 .agents/*：${childAdv}`

    const manySkills = Array.from({ length: 18 }, (_, i) => ({
      name: `custom-skill-${i}`,
      path: `${i < 10 ? '.agents/skills' : '.claude/skills'}/custom-skill-${i}`,
      description: `Custom skill ${i}`,
    }))
    const compactSkills = customSkillsBlock({ kit: { customSkills: manySkills } })
    if (!compactSkills.includes('**18**') || !compactSkills.includes('.agents/skills/') || !compactSkills.includes('.claude/skills/') || Buffer.byteLength(compactSkills, 'utf8') > 2048) {
      return `C3 百级技能未切换紧凑摘要：len=${Buffer.byteLength(compactSkills, 'utf8')} text=${compactSkills}`
    }

    const customProse = 'a'.repeat(16000)
    const managedBody = '<!-- project-forge: begin 意图路由 -->\n' + 'b'.repeat(12000) + '\n<!-- project-forge: end 意图路由 -->\n'
    const okSize = measureAgentsBytes(`# BigRepo\n\n${customProse}\n\n${managedBody}`)
    if (okSize.warn || okSize.oversize || okSize.managedOversize) {
      return `C3 自定义正文导致 28KB 总长不应触发受管预警：${JSON.stringify(okSize)}`
    }
    const nearManaged = measureAgentsBytes(`<!-- project-forge: begin a -->\n${'x'.repeat(23000)}\n<!-- project-forge: end a -->\n`)
    if (!nearManaged.warn || nearManaged.managedOversize) {
      return `C3 受管区 23KB 应触发 warn 且不超限：${JSON.stringify(nearManaged)}`
    }
    const overManaged = measureAgentsBytes(`<!-- project-forge: begin a -->\n${'x'.repeat(AGENTS_MANAGED_MAX_BYTES + 200)}\n<!-- project-forge: end a -->\n`)
    if (!overManaged.managedOversize || !overManaged.oversize) {
      return `C3 反向失败：受管区超 24KB 未硬阻断：${JSON.stringify(overManaged)}`
    }

    const stubAgents = '# App\n\n## Build guidelines\nSee docs.\n'
    if (sectionAlreadyPresent('构建与验证', headingLines(stubAgents), '', stubAgents)) {
      return 'C3 单行 Build guidelines 误吞了「构建与验证」整节'
    }

    const monoFiles = {
      'package.json': JSON.stringify({
        name: 'mono-root',
        version: '1.0.0',
        private: true,
        workspaces: ['packages/*'],
        scripts: { test: 'node --test', build: 'node scripts/build.mjs' },
      }),
      'README.md': '# mono-root\n',
      '.gitignore': '.agents/\nnode_modules/\n',
      'scripts/build.mjs': 'console.log(1)\n',
    }
    for (let i = 0; i < 84; i += 1) {
      monoFiles[`packages/pkg-${String(i).padStart(2, '0')}/package.json`] = JSON.stringify({ name: `pkg-${i}`, scripts: { dev: 'vite', test: 'vitest run' } })
    }
    const dir = tmpProject(monoFiles)
    gitInit(dir)
    try {
      const facts = await survey(dir)
      const ws = facts.workspace
      if (ws?.totalCount !== 84 || ws?.packages?.length !== 80) {
        return `C3 survey workspace.totalCount 异常：${JSON.stringify({ totalCount: ws?.totalCount, len: ws?.packages?.length })}`
      }
      if (facts.commands?.dev || !facts.ecosystem?.packageScriptsByDir?.['packages/pkg-00']?.includes('dev')) {
        return `C3 子包命令污染根 commands 或缺失 packageScriptsByDir：${JSON.stringify({ cmds: facts.commands, byDir: facts.ecosystem?.packageScriptsByDir?.['packages/pkg-00'] })}`
      }
      const md = toMarkdown(facts)
      const head4k = md.slice(0, 4096)
      if (!head4k.includes('## 执行摘要') || !head4k.includes('探索策略') || !head4k.includes('serial-fallback')) {
        return `C3 survey --markdown 前 4KB 缺少执行摘要或 serial-fallback：${head4k.slice(0, 400)}`
      }
      const eqRes = await runNode('equip.mjs', [dir, '--dry-run'], { cwd: dir })
      if (eqRes.status !== 0) return `C3 equip --dry-run 失败：${eqRes.stderr}`
      const eqJson = JSON.parse(eqRes.stdout)
      const igWarns = (eqJson.equip?.warnings ?? []).filter((w) => w.includes('关键治理路径被'))
      if (igWarns.length !== 1 || !igWarns[0].includes('共 ')) {
        return `C3 equip 遮蔽告警未按 (source, pattern) 折叠：${JSON.stringify(igWarns)}`
      }
      const prePushTpl = readFileSync(join(SKILL_ROOT, 'templates/githooks-pre-push.sh'), 'utf8')
      if (!prePushTpl.includes('PF_PROTECTED_BRANCHES') || !prePushTpl.includes('project-forge.protectedBranches')) {
        return 'C3 templates/githooks-pre-push.sh 缺少可配置多保护分支逻辑'
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['Coexistence C4：单源 CWD 感知路径与脚本解析（cd <subdir> / --prefix / mvn -f 正反双向）', async () => {
    const dir = tmpProject({
      'package.json': JSON.stringify({ name: 'c4-mono', version: '1.0.0', private: true, scripts: { lint: 'echo ok' } }),
      'web/package.json': JSON.stringify({ name: 'web', scripts: { build: 'vite build', lint: 'eslint .' } }),
      'packages/api/package.json': JSON.stringify({ name: 'api', scripts: { test: 'node --test' } }),
      'backend/pom.xml': '<project></project>\n',
      'README.md': '# c4-mono\n',
      'AGENTS.md': [
        '# c4-mono',
        '',
        '## 环境与构建验证',
        '```sh',
        'cd web && npm run build',
        '(cd packages/api && pnpm test)',
        'npm --prefix web run lint',
        'mvn -f backend/pom.xml test',
        '```',
        '',
        '## Dev Profile',
        '```yaml',
        'quick-test: cd packages/api && pnpm test',
        'full-test: cd web && npm run build',
        'smoke-verify: none',
        'merge-gate: none',
        '```',
      ].join('\n'),
    })
    gitInit(dir)
    try {
      const agentsText = readFileSync(join(dir, 'AGENTS.md'), 'utf8')
      const claims = extractContractClaims(agentsText)
      const webBuild = claims.scriptRefs.find((r) => r.cwd === 'web' && r.script === 'build')
      const apiTest = claims.scriptRefs.find((r) => r.cwd === 'packages/api' && r.script === 'test')
      if (!webBuild || !apiTest) return `C4 extractContractClaims 未记录子目录 scriptRefs：${JSON.stringify(claims.scriptRefs)}`

      const facts = await survey(dir)
      const readJson = (p) => (existsSync(join(dir, p)) ? JSON.parse(readFileSync(join(dir, p), 'utf8')) : null)
      const verified = verifyClaims(agentsText, facts, (p) => existsSync(join(dir, p)), { readJson })
      const failedClaims = verified.filter((c) => !c.ok)
      if (failedClaims.length > 0) return `C4 合法子目录命令误报：${JSON.stringify(failedClaims)}`

      const govOk = JSON.parse((await runAbsAsync('kit/skills/dev-govern/scripts/govern-audit.mjs', ['audit', dir, '--category', 'docs', '--json'], { cwd: dir })).stdout)
      const scriptOrPathErr = (govOk.findings ?? []).filter((f) => /^docs\.(?:agents-stale-path|devprofile-missing-script)/.test(f.id))
      if (scriptOrPathErr.length > 0) {
        return `C4 govern-docs 对合法 cd <subdir> 误报：${JSON.stringify(scriptOrPathErr)}`
      }

      // 反向断言：子目录里不存在的脚本与不存在的目录必须被抓出
      const badAgents = [
        '# c4-mono',
        '',
        '## 环境与构建验证',
        '```sh',
        'cd web && npm run nonexistent-script',
        'cd ghost-dir && node index.mjs',
        '```',
        '',
        '## Dev Profile',
        '```yaml',
        'quick-test: cd web && npm run nonexistent-script',
        'full-test: none',
        'smoke-verify: none',
        'merge-gate: none',
        '```',
      ].join('\n')
      writeFileSync(join(dir, 'AGENTS.md'), badAgents, 'utf8')
      const badVerify = verifyClaims(badAgents, facts, (p) => existsSync(join(dir, p)), { readJson })
      const badScript = badVerify.find((c) => c.id === 'claim.script')
      const badPath = badVerify.find((c) => c.id === 'claim.path')
      if (!badScript || badScript.ok || !badScript.detail.includes('web:nonexistent-script') || !badPath || badPath.ok || !badPath.detail.includes('ghost-dir')) {
        return `C4 反向失败：verifyClaims 漏报子目录缺失脚本或目录：${JSON.stringify(badVerify)}`
      }
      const govBad = JSON.parse((await runAbsAsync('kit/skills/dev-govern/scripts/govern-audit.mjs', ['audit', dir, '--category', 'docs', '--json'], { cwd: dir })).stdout)
      if (!(govBad.findings ?? []).some((f) => f.id.includes('devprofile-missing-script') && f.title.includes('nonexistent-script'))) {
        return `C4 反向失败：govern-docs 漏报子目录不存在脚本：${JSON.stringify(govBad.findings)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['Coexistence C5：存量文档去噪、流式审计、步级 pull_request_target、自有技能与 byRule（正反双向）', async () => {
    const dir = tmpProject({
      'package.json': JSON.stringify({ name: 'c5-govern', version: '1.0.0', private: true }),
      'README.md': '# c5-govern\n\n容器路径 `/app/config.yaml`、`/etc/hosts`、`classpath:application.yml` 与 [锚点](#foo-bar)。\n\n## foo_bar\n\n细节。\n',
      'packages/a/README.md': '# A\n',
      'packages/b/README.md': '# B\n',
      '.agents/skills/my-own/SKILL.md': '---\nname: my-own\ndescription: Custom\n---\n# Custom\n',
      'docs/prd/261129-root-prd.md': '---\nkind: prd\nstatus: active\n---\n# Root PRD\n',
      'docs/specs/261129-managed-spec.md': '---\nkind: spec\nstatus: approved\nrelated_prd: docs/prd/261129-root-prd.md\n---\n# Managed Spec\n',
      'docs/specs/legacy-brownfield-notes.md': '# Legacy Notes\n\n无 PF frontmatter 的存量说明，含 [旧死链](./missing-legacy.md)。\n',
      '.github/workflows/safe.yml': [
        'name: safe',
        'on:',
        '  # pull_request_target is avoided here',
        '  pull_request:',
        '    types: [opened]',
        'jobs:',
        '  t:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - uses: actions/checkout@v4',
      ].join('\n'),
      '.github/workflows/safe-prt.yml': [
        'name: safe-prt',
        'on:',
        '  pull_request_target:',
        '    types: [labeled]',
        'jobs:',
        '  label:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - run: echo labeled',
      ].join('\n'),
    })
    gitInit(dir)
    try {
      const dg = buildDocGraph(dir)
      if ((dg.duplicateGroups ?? []).length > 0) {
        return `C5 目录级 README.md 仍误报 duplicateGroups：${JSON.stringify(dg.duplicateGroups)}`
      }
      const govRel = 'kit/skills/dev-govern/scripts/govern-audit.mjs'
      const govDef = JSON.parse((await runAbsAsync(govRel, ['audit', dir, '--category', 'docs', '--json'], { cwd: dir })).stdout)
      const docFindings = govDef.findings ?? []
      if (docFindings.some((f) => f.id.startsWith('docs.broken-related-link'))) {
        return `C5 repoRoot 相对 related_prd 误报：${JSON.stringify(docFindings)}`
      }
      if (docFindings.some((f) => f.id.startsWith('docs.dead-link') && /\/app\/|\/etc\/|classpath:|foo-bar|missing-legacy/.test(`${f.id} ${f.title}`))) {
        return `C5 容器路径 / GFM 锚点 / 非长青存量文档误报死链：${JSON.stringify(docFindings)}`
      }
      if (!docFindings.some((f) => f.id.startsWith('docs.brownfield-unmanaged-docs') && f.severity === 'info')) {
        return `C5 存量无 frontmatter 文档未汇总为 info：${JSON.stringify(docFindings)}`
      }
      const govAll = JSON.parse((await runAbsAsync(govRel, ['audit', dir, '--category', 'docs', '--all-docs', '--json'], { cwd: dir })).stdout)
      if (!(govAll.findings ?? []).some((f) => f.id.startsWith('docs.dead-link') && String(f.file ?? '').includes('legacy-brownfield-notes'))) {
        return `C5 --all-docs 未展开全仓死链扫描：${JSON.stringify(govAll.findings)}`
      }

      const hy = inspectManifest(dir)
      if (hy.status !== 'custom-skills-only' || hy.issues.length > 0) {
        return `C5 仅含自有技能目录误报 manifest.missing：${JSON.stringify(hy)}`
      }

      const safeFindings = []
      await auditFilesStreaming({
        workRoot: dir,
        mainRoot: dir,
        isGit: true,
        files: [
          { rel: '.github/workflows/safe.yml', full: join(dir, '.github/workflows/safe.yml'), name: 'safe.yml', ext: '.yml' },
          { rel: '.github/workflows/safe-prt.yml', full: join(dir, '.github/workflows/safe-prt.yml'), name: 'safe-prt.yml', ext: '.yml' },
        ],
        categories: new Set(['security']),
        trackedSet: new Set(['.github/workflows/safe.yml', '.github/workflows/safe-prt.yml']),
        findings: safeFindings,
      })
      if (safeFindings.some((f) => f.id.startsWith('sec.workflow-pr-target'))) {
        return `C5 注释或无 head checkout 的 workflow 误报 critical：${JSON.stringify(safeFindings)}`
      }

      // 反向断言：真实危险 pull_request_target + 同 step checkout PR head 必须报 critical
      const dangerRel = '.github/workflows/danger-prt.yml'
      writeFileSync(join(dir, dangerRel), [
        'name: danger',
        'on:',
        '  pull_request_target:',
        '    types: [opened]',
        'jobs:',
        '  bad:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - uses: actions/checkout@v4',
        '        with:',
        '          ref: ${{ github.event.pull_request.head.sha }}',
      ].join('\n'), 'utf8')
      const dangerFindings = []
      await auditFilesStreaming({
        workRoot: dir,
        mainRoot: dir,
        isGit: true,
        files: [{ rel: dangerRel, full: join(dir, dangerRel), name: 'danger-prt.yml', ext: '.yml' }],
        categories: new Set(['security']),
        trackedSet: new Set([dangerRel]),
        findings: dangerFindings,
      })
      if (!dangerFindings.some((f) => f.id.startsWith('sec.workflow-pr-target') && f.severity === 'critical')) {
        return `C5 反向失败：真实危险 pull_request_target + checkout head 漏报 critical：${JSON.stringify(dangerFindings)}`
      }

      // govern-audit --max-findings 与 byRule 聚合
      const auditRun = await runAbsAsync(govRel, ['audit', dir, '--max-findings', '1', '--json'], { cwd: dir })
      const auditJson = JSON.parse(auditRun.stdout)
      if (!Array.isArray(auditJson.byRule) || auditJson.maxFindings !== 1 || auditJson.findings.length > 1) {
        return `C5 govern-audit --max-findings / byRule 输出异常：${JSON.stringify({ byRule: auditJson.byRule, max: auditJson.maxFindings, len: auditJson.findings?.length })}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['Coexistence C6：PEM 公私钥区分、低熵占位、报告降级、arch-rules 分号与 blindSpots 聚合（正反双向）', async () => {
    const pubPem = '-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A\n-----END PUBLIC KEY-----\n'
    const certPem = '-----BEGIN CERTIFICATE-----\nMIIDXTCCAkWgAwIBAgIJAJC1HiIAZAiU\n-----END CERTIFICATE-----\n'
    const privPem = `${'-----BEGIN RSA ' + 'PRIVATE KEY-----'}\nMIIEowIBAAKCAQEAn0fakekeycontent\n${'-----END RSA ' + 'PRIVATE KEY-----'}\n`
    const mixedPem = `${certPem}\n${privPem}`
    const sampleTok = `ghp_${'abcdefghijklmnopqrstuvwxyz0123456789'}`

    if (isSensitiveSecretFile('certs/ca.pem', certPem) || isSensitiveSecretFile('certs/id.pub.pem', pubPem)) {
      return 'C6 合法公钥/证书 PEM 被误判为私钥'
    }
    // 反向断言：恶意伪装 *.pub.pem 或混合 PEM 含 PRIVATE KEY 必须 fail-closed 拦住
    if (!isSensitiveSecretFile('certs/fake.pub.pem', privPem) || !isSensitiveSecretFile('certs/bundle.pem', mixedPem)) {
      return 'C6 反向失败：含 PRIVATE KEY 的 .pub.pem 或混合 PEM 逃逸拦截'
    }
    if (matchSecretContentLine('const k = "AKIA0000000000000000"').length > 0 || matchSecretContentLine(`const t = "ghp_${'x'.repeat(36)}"`).length > 0) {
      return 'C6 低熵重复占位符未被过滤'
    }
    if (matchSecretContentLine(`const t = "${sampleTok}"`).length === 0) {
      return 'C6 反向失败：高熵真实 token 被误滤'
    }

    const dir = tmpProject({
      'package.json': JSON.stringify({ name: 'c6-sec', version: '1.0.0', private: true }),
      'README.md': '# c6-sec\n',
      'certs/ca.pem': certPem,
      'reports/trivy-scan.json': JSON.stringify({ token: sampleTok }),
      'src/leak.mjs': `export const tok = "${sampleTok}"\n`,
      'AGENTS.md': [
        '# c6-sec',
        '',
        '## Dev Profile',
        '```yaml',
        'quick-test: none',
        'full-test: none',
        'smoke-verify: none',
        'merge-gate: none',
        'arch-rules: a/** -> b/**; c/** -> d/**; invalid-rule-no-arrow',
        '```',
      ].join('\n'),
    })
    gitInit(dir)
    try {
      const prof = parseAgentsProfile(dir)
      if (prof.archRules.length !== 2 || (prof.archRuleDiagnostics?.length ?? 0) !== 1) {
        return `C6 arch-rules 分号解析或诊断告警异常：${JSON.stringify({ rules: prof.archRules, diag: prof.archRuleDiagnostics })}`
      }
      const govDocs = JSON.parse((await runAbsAsync('kit/skills/dev-govern/scripts/govern-audit.mjs', ['audit', dir, '--category', 'docs', '--json'], { cwd: dir })).stdout)
      if (!(govDocs.findings ?? []).some((f) => f.id.startsWith('docs.devprofile-invalid-arch-rule'))) {
        return `C6 无效 arch-rules 未在 govern-docs 告警：${JSON.stringify(govDocs.findings)}`
      }
      const streamFindings = []
      await auditFilesStreaming({
        workRoot: dir,
        mainRoot: dir,
        isGit: true,
        files: [
          { rel: 'certs/ca.pem', full: join(dir, 'certs/ca.pem'), name: 'ca.pem', ext: '.pem' },
          { rel: 'reports/trivy-scan.json', full: join(dir, 'reports/trivy-scan.json'), name: 'trivy-scan.json', ext: '.json' },
          { rel: 'src/leak.mjs', full: join(dir, 'src/leak.mjs'), name: 'leak.mjs', ext: '.mjs' },
        ],
        categories: new Set(['security']),
        trackedSet: new Set(['certs/ca.pem', 'reports/trivy-scan.json', 'src/leak.mjs']),
        findings: streamFindings,
      })
      if (streamFindings.some((f) => f.file === 'certs/ca.pem')) {
        return `C6 流式审计对证书 PEM 误报：${JSON.stringify(streamFindings)}`
      }
      const repHit = streamFindings.find((f) => f.file === 'reports/trivy-scan.json')
      if (!repHit || repHit.severity !== 'info') {
        return `C6 扫描报告中的命中未降级 info：${JSON.stringify(repHit)}`
      }
      const srcHit = streamFindings.find((f) => f.file === 'src/leak.mjs')
      if (!srcHit || srcHit.severity !== 'critical') {
        return `C6 反向失败：源码真实凭据未报 critical：${JSON.stringify(srcHit)}`
      }

      const vtDir = tmpProject({
        'package.json': JSON.stringify({ name: 'vt-cluster', version: '1.0.0', private: true }),
        'docs/feature-map.json': JSON.stringify({ schemaVersion: 1, features: [] }),
        'src/routes/index.mjs': 'export const idx = 1\n',
        'src/routes/main.mjs': 'export const m = 2\n',
        'src/routes/server.mjs': 'export const s = 3\n',
      })
      gitInit(vtDir)
      try {
        const vtRes = await runAbsAsync('kit/skills/dev-verify-tools/scripts/verify-tools.mjs', ['audit', '--json'], { cwd: vtDir })
        const cov = JSON.parse(vtRes.stdout)
        const unmapped = (cov.blindSpots ?? []).filter((b) => b.kind === 'unmapped-entrypoint')
        if (unmapped.length !== 1 || unmapped[0].count < 2 || (unmapped[0].samplePaths?.length ?? 0) < 2) {
          return `C6 blindSpots 未按 cluster 聚合：${JSON.stringify(unmapped)}`
        }
      } finally {
        rmTree(vtDir)
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['Coexistence C7：多平台 Issue/MR 模板与 YAML Issue Forms、缺标签降级、retro 槽位修复与 CI 去重（正反双向）', async () => {
    const yamlForm = [
      'name: Bug Report',
      'description: File a bug',
      'body:',
      '  - type: markdown',
      '    attributes:',
      '      value: Welcome',
      '  - type: textarea',
      '    id: repro',
      '    attributes:',
      '      label: Steps to Reproduce',
      '      placeholder: Run command X',
      '  - type: dropdown',
      '    id: env',
      '    attributes:',
      '      label: OS',
      '      options:',
      '        - Linux',
      '        - Windows',
    ].join('\n')
    const mdForm = parseYamlIssueFormToMarkdown(yamlForm)
    if (!mdForm.includes('## Steps to Reproduce') || !mdForm.includes('## OS') || !mdForm.includes('Linux')) {
      return `C7 YAML Issue Form 解析异常：${mdForm}`
    }

    const dir = tmpProject({
      '.github/ISSUE_TEMPLATE/config.yml': 'blank_issues_enabled: false\n',
      '.github/ISSUE_TEMPLATE/bug_report.yml': yamlForm,
    })
    const altTemplateDir = ISSUE_TEMPLATE_DIRS.find((d) => !d.startsWith('.github'))
    const altPrDir = PR_TEMPLATE_DIRS.find((d) => !d.startsWith('.github'))
    const altDir = tmpProject({
      [`${altTemplateDir}/Feature.md`]: '# Feature Template\n\n## 背景\n',
      [`${altPrDir}/Default.md`]: '# Default MR\n\n## Summary\n',
    })
    try {
      const ghTpl = resolveIssueTemplate(dir, 'bug')
      if (!ghTpl || ghTpl.path !== '.github/ISSUE_TEMPLATE/bug_report.yml' || !ghTpl.raw.includes('## Steps to Reproduce')) {
        return `C7 resolveIssueTemplate 未解析 YAML Issue Form 或误选 config.yml：${JSON.stringify(ghTpl)}`
      }
      const altTpl = resolveIssueTemplate(altDir, 'feature')
      if (!altTpl || !altTpl.path.endsWith('/Feature.md')) {
        return `C7 多平台 Issue 模板发现失败：${JSON.stringify(altTpl)}`
      }
      const altPr = resolvePrTemplatePath(altDir)
      if (!altPr || !altPr.replace(/\\/g, '/').endsWith('/Default.md')) {
        return `C7 多平台 PR/MR 模板（大小写不敏感 Default.md）发现失败：${JSON.stringify(altPr)}`
      }

      // 缺标签降级重试（正向）
      const calls = []
      const labelOk = await createIssueWithLabelFallback({
        createIssue: async (payload) => {
          calls.push(payload.labels ?? [])
          if ((payload.labels ?? []).includes('missing-lbl')) {
            return { ok: false, error: 'Validation Failed: label "missing-lbl" not found' }
          }
          return { ok: true, number: 88, url: 'https://example.test/issues/88' }
        },
      }, { title: 't', body: 'b', labels: ['bug', 'missing-lbl'] })
      if (!labelOk.res?.ok || !labelOk.labelDegraded || !labelOk.droppedLabels?.includes('missing-lbl') || calls.length !== 2) {
        return `C7 缺标签降级重试失败：${JSON.stringify({ labelOk, calls })}`
      }

      // 反向断言：401 / 403 / 网络错误绝不静默丢标签重试
      let authCalls = 0
      const authFail = await createIssueWithLabelFallback({
        createIssue: async () => {
          authCalls += 1
          return { ok: false, error: 'HTTP 403 Forbidden: Resource not accessible by integration' }
        },
      }, { title: 't', body: 'b', labels: ['bug'] })
      if (authFail.res?.ok || authFail.labelDegraded || authCalls !== 1) {
        return `C7 反向失败：403 权限错误被误降级重试：${JSON.stringify({ authFail, authCalls })}`
      }

      // retro 热点排除 .agents/skills/ 与 .pf-manifest.json，且 module 不重复拼接 defectClass
      const retroDir = tmpProject({
        'package.json': JSON.stringify({ name: 'c7-retro', version: '1.0.0', private: true }),
        'AGENTS.md': '# c7-retro\n\n## Dev Profile\n```yaml\nquick-test: none\nfull-test: none\nsmoke-verify: none\nmerge-gate: none\n```\n',
        'src/billing/calc.mjs': 'export const calc = 1\n',
      })
      gitInit(retroDir)
      try {
        await appendGovernSignal({ mainRoot: retroDir, gitDir: join(retroDir, '.git'), isGit: true, source: 'review', pattern: 'arch.boundary', ruleId: 'arch.boundary', defectClass: 'arch-boundary', module: 'arch-boundary', severity: 'high', file: 'src/billing/calc.mjs' })
        await appendGovernSignal({ mainRoot: retroDir, gitDir: join(retroDir, '.git'), isGit: true, source: 'review', pattern: 'arch.boundary', ruleId: 'arch.boundary', defectClass: 'arch-boundary', module: 'arch-boundary', severity: 'high', file: 'src/billing/calc.mjs' })
        await appendGovernSignal({ mainRoot: retroDir, gitDir: join(retroDir, '.git'), isGit: true, source: 'review', pattern: 'kit.mirror', ruleId: 'kit.mirror', defectClass: 'general', module: 'kit', severity: 'low', file: '.agents/skills/.pf-manifest.json' })
        const retroRun = await runAbsAsync('kit/skills/dev-govern/scripts/govern-audit.mjs', ['retro', retroDir, '--json'], { cwd: retroDir })
        if (retroRun.status !== 0) return `C7 govern-audit retro 失败：${retroRun.stderr}`
        const retroJson = JSON.parse(retroRun.stdout)
        const hotFiles = (retroJson.fileHotspots ?? []).map((h) => h.file)
        if (hotFiles.some((f) => f.startsWith('.agents/skills/') || f.endsWith('.pf-manifest.json'))) {
          return `C7 retro 热点未排除 .agents/skills/ 或 .pf-manifest.json：${JSON.stringify(hotFiles)}`
        }
        const firstEsc = retroJson.tier1Escalations?.[0] ?? retroJson.tier2Proposals?.[0]
        const combinedTxt = `${firstEsc?.escalationItem?.title ?? ''} ${firstEsc?.reason ?? ''} ${firstEsc?.patchPreview ?? ''}`
        if (!firstEsc || /arch-boundary.*arch-boundary/.test(firstEsc?.escalationItem?.title ?? '') || !combinedTxt.includes('src/billing')) {
          return `C7 retro module 槽位未从 files[0] 派生或重复拼接 defectClass：${JSON.stringify(firstEsc)}`
        }
      } finally {
        rmTree(retroDir)
      }

      const checkYml = readFileSync(join(SKILL_ROOT, '.github/workflows/check.yml'), 'utf8')
      const prBlock = /pull_request:\s*\n(?:\s+.*\n){1,4}/.exec(checkYml)?.[0] ?? ''
      if (!prBlock.includes('opened') || /\bedited\b/.test(prBlock)) {
        return `C7 .github/workflows/check.yml pull_request.types 仍含 edited：${prBlock}`
      }
      return true
    } finally {
      rmTree(dir)
      rmTree(altDir)
    }
  }])
}

if (isMainModule(import.meta.url, process.argv[1])) {
  const cases = []
  registerBrownfieldCoexistenceCases(cases)
  let failed = 0
  for (const [name, fn] of cases) {
    try {
      const res = await fn()
      if (res === true) process.stdout.write(`PASS: ${name}\n`)
      else {
        failed += 1
        process.stderr.write(`FAIL: ${name}\n  ${res}\n`)
      }
    } catch (err) {
      failed += 1
      process.stderr.write(`FAIL: ${name}\n  ${err?.stack || err}\n`)
    }
  }
  process.stdout.write(`\nTotal: ${cases.length}, Failed: ${failed}\n`)
  process.exit(failed === 0 ? 0 : 1)
}
