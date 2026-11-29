/**
 * fixtures-timeline-mainline.mjs —— Slice E7 (`timeline-mainline-history-truth`, Issue #282)
 * C1..C3 正反双向行为断言 + 真实 Headless Chrome CDP 多视口浅深色与交互实证。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Script } from 'node:vm'

import {
  ANALYSIS_CACHE_SCHEMA_VERSION,
  MAX_COCHANGE_COMMIT_FILES,
  analyzeRepoStatic,
  analyzeRepoStaticSync,
  readAnalysisCacheOnlySync,
  resolveAnalysisCachePath,
} from '../../kit/skills/lib/static-analyzer.mjs'
import { extractMultiDiagramEvidence, extractMultiDiagramEvidenceSync } from '../../kit/skills/lib/static-evidence.mjs'
import { projectVisualBriefViewModel, upsertVisualBrief } from '../../kit/skills/lib/visual-brief.mjs'
import { verifyDiagramGeometry } from '../../kit/skills/lib/visual-geometry-check.mjs'
import { buildVisualModel } from '../../kit/skills/lib/visual-layout.mjs'
import { QUIET_GAP_RATIO, layoutTimelineDiagram } from '../../kit/skills/lib/visual-layout-charts.mjs'
import { renderVisualHtml } from '../../kit/skills/lib/visual-render.mjs'
import { buildClientCameraScript } from '../../kit/skills/lib/visual-render-client-camera.mjs'
import { withHeadlessChromeCdp } from './cdp-helper.mjs'
import { SKILL_ROOT, gitCommitFast, gitInit, gitSync, rmTree, tmpProject } from './fixtures-helpers.mjs'

function gitEnvTimed(isoDate) {
  return {
    ...process.env,
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@t.local',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@t.local',
    GIT_AUTHOR_DATE: isoDate,
    GIT_COMMITTER_DATE: isoDate,
  }
}

function gitCommitTimed(dir, message, isoDate) {
  gitSync(dir, ['add', '-A'])
  const r = gitSync(dir, ['commit', '-qm', message], { env: gitEnvTimed(isoDate) })
  if (r.status !== 0) throw new Error(`gitCommitTimed failed (${r.status}): ${message}`)
}

function gitMergeTimed(dir, branch, message, isoDate) {
  const r = gitSync(dir, ['merge', '--no-ff', '-q', branch, '-m', message], { env: gitEnvTimed(isoDate) })
  if (r.status !== 0) throw new Error(`gitMergeTimed failed (${r.status}): ${message}`)
}

function gitTagAnnotated(dir, name, message, isoDate) {
  const r = gitSync(dir, ['tag', '-a', name, '-m', message], { env: gitEnvTimed(isoDate) })
  if (r.status !== 0) throw new Error(`gitTagAnnotated failed (${r.status}): ${name}`)
}

function makeRichMainlineRepo() {
  const dir = tmpProject({
    'prisma/schema.prisma': 'model Account {\n  id Int @id\n  orders Order[]\n}\nmodel Order {\n  id Int @id\n  accountId Int\n  account Account @relation(fields: [accountId], references: [id])\n}\n',
    'src/canvas.mjs': "import { runOrder } from './order.mjs'\nexport const renderCanvas = () => runOrder()\n",
    'src/order.mjs': [
      "import { saveOrder } from './store.mjs'",
      "export type OrderStatus = 'draft' | 'paid' | 'done'",
      "export const ORDER_TRANSITIONS = { draft: ['paid'], paid: ['done'] }",
      "export function runOrder(cur = 'draft') { if (cur === 'draft') return saveOrder(); return 'done' }",
    ].join('\n') + '\n',
    'src/store.mjs': "import { writeAudit } from './audit.mjs'\nexport class BaseRepo {}\nexport class OrderRepo extends BaseRepo {}\nexport class AuditRepo extends BaseRepo {}\nexport class RefundRepo extends BaseRepo {}\nexport const saveOrder = () => writeAudit(new OrderRepo())\n",
    'src/audit.mjs': 'export function writeAudit(x) { return Boolean(x) }\n',
    '.github/workflows/ci.yml': 'name: CI\non: [push]\njobs:\n  lint:\n    runs-on: ubuntu-latest\n    steps: [{ run: echo lint }]\n  test:\n    needs: lint\n    runs-on: ubuntu-latest\n    steps: [{ run: echo test }]\n',
    'docs/feature-map.json': JSON.stringify({
      version: 2,
      repoName: 'tl-demo',
      domains: [
        { id: 'ui', name: '视图' },
        { id: 'core', name: '核心' },
      ],
      features: [
        { id: 'canvas-ui', name: '画布', domain: 'ui', entrypoints: ['src/canvas.mjs'], modules: ['src/canvas.mjs'], dependsOn: ['order-svc'] },
        { id: 'order-svc', name: '订单', domain: 'core', entrypoints: ['src/order.mjs'], modules: ['src/order.mjs'], dependsOn: ['order-repo'] },
        { id: 'order-repo', name: '仓储', domain: 'core', entrypoints: ['src/store.mjs'], modules: ['src/store.mjs', 'prisma/schema.prisma'], dependsOn: ['audit-log'] },
        { id: 'audit-log', name: '审计', domain: 'core', entrypoints: ['src/audit.mjs'], modules: ['src/audit.mjs'], dependsOn: [] },
      ],
    }, null, 2) + '\n',
  })
  gitInit(dir, { branch: 'main', message: 'feat: initial repo' })
  gitTagAnnotated(dir, 'v0.1.0', 'Release v0.1.0', '2026-01-01T10:00:00Z')

  const orderPath = join(dir, 'src/order.mjs')
  const auditPath = join(dir, 'src/audit.mjs')
  const orderBase = readFileSync(orderPath, 'utf8')
  const auditBase = readFileSync(auditPath, 'utf8')

  // 制造侧枝回合并噪声：在 feat/side 上回合并 main 后再合回 main
  gitSync(dir, ['checkout', '-b', 'feat/side-one'])
  writeFileSync(orderPath, orderBase + '// side-one-1\n', 'utf8')
  gitCommitTimed(dir, 'feat: side branch work 1', '2026-01-02T10:00:00Z')

  gitSync(dir, ['checkout', 'main'])
  writeFileSync(auditPath, auditBase + '// main-advance-1\n', 'utf8')
  gitCommitTimed(dir, 'chore: main advance 1', '2026-01-03T10:00:00Z')

  gitSync(dir, ['checkout', 'feat/side-one'])
  gitMergeTimed(dir, 'main', "Merge branch 'main' into feat/side-one", '2026-01-04T10:00:00Z')
  writeFileSync(orderPath, orderBase + '// side-one-2\n', 'utf8')
  gitCommitTimed(dir, 'feat: side branch work 2', '2026-01-05T10:00:00Z')

  gitSync(dir, ['checkout', 'main'])
  gitMergeTimed(dir, 'feat/side-one', 'Merge pull request #10 from org/feat/side-one', '2026-01-06T10:00:00Z')
  gitTagAnnotated(dir, 'v0.2.0', 'Release v0.2.0', '2026-01-06T10:05:00Z')

  // 再合并 30 个特性分支到 main，制造超过 24 条的真实主线历史（其中 2 个含侧枝回合并）
  for (let i = 1; i <= 30; i += 1) {
    const br = `feat/pr-${i}`
    const day = String(7 + Math.floor(i / 2)).padStart(2, '0')
    const hr = String(10 + (i % 2) * 4).padStart(2, '0')
    const baseIso = `2026-01-${day}T${hr}:00:00Z`
    gitSync(dir, ['checkout', '-b', br])
    writeFileSync(orderPath, orderBase + `// pr-${i}\n`, 'utf8')
    gitCommitTimed(dir, `feat: implement item ${i}`, baseIso)
    if (i === 5 || i === 15) {
      gitSync(dir, ['checkout', 'main'])
      writeFileSync(auditPath, auditBase + `// hotfix-${i}\n`, 'utf8')
      gitCommitTimed(dir, `fix: hotfix ${i}`, `2026-01-${day}T${hr}:10:00Z`)
      gitSync(dir, ['checkout', br])
      gitMergeTimed(dir, 'main', `Merge branch 'main' into ${br}`, `2026-01-${day}T${hr}:20:00Z`)
    }
    gitSync(dir, ['checkout', 'main'])
    gitMergeTimed(dir, br, `Merge pull request #${10 + i} from org/${br}`, `2026-01-${day}T${hr}:30:00Z`)
    if (i === 10) gitTagAnnotated(dir, 'v0.3.0', 'Release v0.3.0', `2026-01-${day}T${hr}:35:00Z`)
  }
  return dir
}

async function evalCdp(cdp, expression) {
  const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (res.exceptionDetails) {
    throw new Error(`CDP eval error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`)
  }
  return res.result?.value
}

const pauseMs = (ms) => new Promise((r) => setTimeout(r, ms))

export function registerTimelineMainlineCases(cases) {
  cases.push(['[TimelineMainline-C1] --first-parent 零正则主线拓扑采集、侧枝回合并剔除、squash/rebase 切换、附注标签剥离、哨兵截断精确计数与 v4 缓存热复用', async () => {
    const gitModPath = join(SKILL_ROOT, 'kit', 'skills', 'lib', 'static-analyzer-git.mjs')
    if (!existsSync(gitModPath)) {
      return '缺少新增叶模块 kit/skills/lib/static-analyzer-git.mjs'
    }
    const gitModSrc = readFileSync(gitModPath, 'utf8')
    if (/['"]\.\/static-analyzer\.mjs['"]/.test(gitModSrc)) {
      return 'static-analyzer-git.mjs 违规反向导入 static-analyzer.mjs（破坏 SCC=0）'
    }
    const gitMod = await import(pathToFileURL(gitModPath).href)
    if (gitMod.MAX_COCHANGE_COMMIT_FILES !== MAX_COCHANGE_COMMIT_FILES) {
      return `MAX_COCHANGE_COMMIT_FILES 未从 static-analyzer-git.mjs 转发一致导出：${gitMod.MAX_COCHANGE_COMMIT_FILES} vs ${MAX_COCHANGE_COMMIT_FILES}`
    }
    if (ANALYSIS_CACHE_SCHEMA_VERSION !== 4) {
      return `期望 ANALYSIS_CACHE_SCHEMA_VERSION === 4，实际：${ANALYSIS_CACHE_SCHEMA_VERSION}`
    }

    const mergeDir = makeRichMainlineRepo()
    const squashDir = tmpProject({ 'src/a.mjs': 'export const a = 1\n' })
    const emptyDir = tmpProject({ 'README.md': '# empty\n' })
    try {
      // 1. merge-commit 仓：零侧枝回合并噪声 + 附注标签剥离 SHA
      const mergeAnalysis = await analyzeRepoStatic(mergeDir, { useCache: true })
      if (!mergeAnalysis.mainline || mergeAnalysis.mainline.mode !== 'merge') {
        return `merge-commit 仓应识别 mode='merge'，实际：${JSON.stringify(mergeAnalysis.mainline)}`
      }
      const badMergeNoise = [
        ...(mergeAnalysis.merges || []),
        ...(mergeAnalysis.mainline.milestones || []),
      ].filter((m) => /Merge branch 'main' into/i.test(m.subject || ''))
      if (badMergeNoise.length > 0) {
        return `主线采集混入了侧枝回合并噪声：${JSON.stringify(badMergeNoise)}`
      }
      if (mergeAnalysis.mainline.totalMerges !== 31 || mergeAnalysis.mainline.totalMilestones !== 31) {
        return `merge-commit 仓主线合并总数不准确（期望 31）：${JSON.stringify(mergeAnalysis.mainline)}`
      }
      const v020Tag = (mergeAnalysis.tags || []).find((t) => t.name === 'v0.2.0')
      const pr10Merge = (mergeAnalysis.mainline.milestones || []).find((m) => /#10 /.test(m.subject))
      if (!v020Tag || !pr10Merge || !v020Tag.sha || v020Tag.sha.length !== 12 || v020Tag.sha !== pr10Merge.sha) {
        return `附注标签 v0.2.0 未正确剥离 12 位提交哈希与 PR #10 对齐：tag=${JSON.stringify(v020Tag)} merge=${JSON.stringify(pr10Merge)}`
      }

      // 2. squash/rebase 线性仓（<2 merge）：自动切换 mode='first-parent'
      gitInit(squashDir, { branch: 'main', message: 'feat: init linear 1' })
      for (let i = 2; i <= 6; i += 1) {
        writeFileSync(join(squashDir, 'src/a.mjs'), `export const a = ${i}\n`, 'utf8')
        gitCommitTimed(squashDir, `feat: squash pr #${i}`, `2026-02-0${i}T10:00:00Z`)
      }
      gitSync(squashDir, ['tag', 'v0.1.0'])
      const squashAnalysis = await analyzeRepoStatic(squashDir, { useCache: true })
      if (squashAnalysis.mainline?.mode !== 'first-parent' || squashAnalysis.mainline.milestones.length !== 6) {
        return `线性/squash 仓未自动切换 first-parent 或里程碑数不符：${JSON.stringify(squashAnalysis.mainline)}`
      }
      const lwTag = squashAnalysis.tags.find((t) => t.name === 'v0.1.0')
      if (!lwTag || !lwTag.sha || lwTag.sha.length !== 12 || lwTag.sha !== squashAnalysis.mainline.milestones[0].sha) {
        return `轻量标签未回退 12 位提交哈希：tag=${JSON.stringify(lwTag)} head=${JSON.stringify(squashAnalysis.mainline.milestones[0])}`
      }

      // 3. 超扫描上限哨兵行截断 + rev-list 精确计数
      const truncAnalysis = await analyzeRepoStatic(squashDir, { useCache: false, maxMainlineCommits: 3 })
      if (!truncAnalysis.mainline?.truncated || truncAnalysis.mainline.scannedCount !== 3 || truncAnalysis.mainline.totalCommits !== 6 || truncAnalysis.mainline.totalMilestones !== 6) {
        return `超扫描上限未正确截断哨兵行或未按 rev-list 保持真实总数：${JSON.stringify(truncAnalysis.mainline)}`
      }

      // 4. v3 -> v4 自动恢复、热缓存 headSha + scanLimit 校验、tags 实时刷新与 cacheOnly 透传
      const cachePath = resolveAnalysisCachePath(squashDir)
      mkdirSync(join(cachePath, '..'), { recursive: true })
      writeFileSync(cachePath, JSON.stringify({ schemaVersion: 3, files: { 'src/a.mjs': { size: 1 } } }), 'utf8')
      const rec = await analyzeRepoStatic(squashDir, { useCache: true, maxMainlineCommits: 2000 })
      if (!rec.cacheStats?.recovered) {
        return `旧 v3 缓存未触发 recovered=true 自动重建：${JSON.stringify(rec.cacheStats)}`
      }
      const cacheJson = JSON.parse(readFileSync(cachePath, 'utf8'))
      if (cacheJson.schemaVersion !== 4 || cacheJson.gitMeta?.mainline?.scanLimit !== 2000) {
        return `重建后的缓存未写入 v4 与 mainline.scanLimit：${JSON.stringify(cacheJson.gitMeta?.mainline)}`
      }
      // 不改 HEAD 新增一个 tag：热路径应复用 mainline 且实时刷出新 tag
      gitSync(squashDir, ['tag', 'v0.2.0'])
      const hot = analyzeRepoStaticSync(squashDir, { useCache: true, maxMainlineCommits: 2000 })
      if (!hot.tags.some((t) => t.name === 'v0.2.0') || hot.mainline?.totalCommits !== 6) {
        return `热命中未实时刷新 refs/tags 或丢失缓存 mainline：tags=${JSON.stringify(hot.tags)}`
      }
      // 变更 scanLimit 必须触发重扫而非误用旧 scanLimit=2000 缓存
      const hotSmall = analyzeRepoStaticSync(squashDir, { useCache: true, maxMainlineCommits: 3 })
      if (hotSmall.mainline?.scanLimit !== 3 || !hotSmall.mainline.truncated || hotSmall.mainline.scannedCount !== 3) {
        return `scanLimit 变化时错误复用了旧 mainline 缓存：${JSON.stringify(hotSmall.mainline)}`
      }
      const cacheOnly = readAnalysisCacheOnlySync(squashDir)
      if (!cacheOnly.cacheHit || !cacheOnly.mainline || !Array.isArray(cacheOnly.tags)) {
        return `readAnalysisCacheOnlySync 未透出 mainline/tags：${JSON.stringify(cacheOnly)}`
      }

      // 5. buildEmptyAnalysis 与非 Git 仓合法空 mainline
      const missingRes = await analyzeRepoStatic(join(emptyDir, '__does_not_exist__'), { useCache: false })
      if (!missingRes.mainline || !Array.isArray(missingRes.mainline.milestones) || missingRes.mainline.totalMilestones !== 0) {
        return `buildEmptyAnalysis 缺失合法空 mainline：${JSON.stringify(missingRes.mainline)}`
      }
      const nonGitRes = await analyzeRepoStatic(emptyDir, { useCache: false })
      if (!nonGitRes.mainline || nonGitRes.mainline.totalMilestones !== 0) {
        return `非 Git 仓缺失合法空 mainline：${JSON.stringify(nonGitRes.mainline)}`
      }
      return true
    } finally {
      rmTree(mergeDir)
      rmTree(squashDir)
      rmTree(emptyDir)
    }
  }])

  cases.push(['[TimelineMainline-C2] 废除静默 slice(-24)、同 SHA 去重、全量保标签有界窗口(32)、maxEvents>=2 防除零与 M===0 去零文案', async () => {
    const layoutSrc = readFileSync(join(SKILL_ROOT, 'kit', 'skills', 'lib', 'visual-layout.mjs'), 'utf8')
    if (layoutSrc.includes('events.slice(-24)')) {
      return 'kit/skills/lib/visual-layout.mjs 仍残留静默 events.slice(-24) 截断'
    }
    const charts = await import(pathToFileURL(join(SKILL_ROOT, 'kit', 'skills', 'lib', 'visual-layout-charts.mjs')).href)
    if (charts.TIMELINE_MAX_EVENTS !== 32 || typeof charts.selectTimelineWindow !== 'function') {
      return `visual-layout-charts.mjs 未导出 TIMELINE_MAX_EVENTS=32 或 selectTimelineWindow`
    }
    if (QUIET_GAP_RATIO !== 4) {
      return `QUIET_GAP_RATIO 被意外篡改：${QUIET_GAP_RATIO}`
    }

    // 1. 同 SHA 去重 + 多标签共 SHA + 单提交单标签去重后 <2 保持 inactive
    const singleShaEv = extractMultiDiagramEvidenceSync(SKILL_ROOT, {
      analysis: {
        repoRoot: SKILL_ROOT, isGit: true, repoFiles: ['src/a.mjs'], nodes: [], edges: [], coupling: {}, cycles: [], churn: {}, coChanges: [],
        tags: [{ name: 'v1.0.0', date: '2026-01-01T00:00:00Z', sha: 'abcdef123456', subject: 'Release 1.0' }],
        merges: [],
        mainline: {
          mode: 'first-parent', scanLimit: 2000, totalCommits: 1, totalMerges: 0, totalMilestones: 1, scannedCount: 1, truncated: false,
          milestones: [{ sha: 'abcdef123456', date: '2026-01-01T00:00:00Z', subject: 'feat: init', parents: [] }],
        },
      },
      featureMap: { version: 2, features: [] },
    })
    if (singleShaEv.diagrams.timeline) {
      return `单提交与同 SHA 单标签去重后仅 1 条，不应激活 timeline：${JSON.stringify(singleShaEv.diagrams.timeline)}`
    }

    const dedupEv = extractMultiDiagramEvidenceSync(SKILL_ROOT, {
      analysis: {
        repoRoot: SKILL_ROOT, isGit: true, repoFiles: ['src/a.mjs'], nodes: [], edges: [], coupling: {}, cycles: [], churn: {}, coChanges: [],
        tags: [
          { name: 'v1.0.0', date: '2026-01-02T00:00:00Z', sha: 'aaaa11112222', subject: 'Release 1.0' },
          { name: 'latest', date: '2026-01-02T00:01:00Z', sha: 'aaaa11112222', subject: '' },
        ],
        merges: [],
        mainline: {
          mode: 'merge', scanLimit: 2000, totalCommits: 3, totalMerges: 2, totalMilestones: 2, scannedCount: 3, truncated: false,
          milestones: [
            { sha: 'aaaa11112222', date: '2026-01-02T00:00:00Z', subject: 'Merge pull request #1 from org/feat/a', parents: ['p1', 'p2'] },
            { sha: 'bbbb33334444', date: '2026-01-05T00:00:00Z', subject: 'Merge pull request #2 from org/feat/b', parents: ['p2', 'p3'] },
          ],
        },
      },
      featureMap: { version: 2, features: [] },
    })
    const tlEv = dedupEv.diagrams.timeline
    if (!tlEv || tlEv.events.length !== 3 || tlEv.stats?.mergedSameShaCount !== 1) {
      return `同 SHA 多标签去重合并结果不符（期望 3 条事件、吸收 1 次里程碑）：${JSON.stringify(tlEv)}`
    }
    const v1Ev = tlEv.events.find((e) => e.id === 'v1.0.0')
    if (!v1Ev || v1Ev.kind !== 'tag' || !v1Ev.label.includes('v1.0.0') || !v1Ev.commitSubject?.includes('#1')) {
      return `合并后的标签事件缺少标签名或 commitSubject：${JSON.stringify(v1Ev)}`
    }

    // 2. 40 条事件（3 个早期标签 + 37 个最新 merge）经 buildVisualModel 必须全保 3 个标签 + 29 个最新里程碑
    const fortyEvents = [
      { kind: 'tag', id: 'v0.1.0', date: '2026-01-01T00:00:00Z', sha: '000000000001', label: 'v0.1.0 · First' },
      { kind: 'tag', id: 'v0.2.0', date: '2026-01-02T00:00:00Z', sha: '000000000002', label: 'v0.2.0 · Second' },
      { kind: 'tag', id: 'v0.3.0', date: '2026-01-03T00:00:00Z', sha: '000000000003', label: 'v0.3.0 · Third' },
    ]
    for (let i = 1; i <= 37; i += 1) {
      const day = String(4 + Math.floor(i / 2)).padStart(2, '0')
      const hr = String(10 + (i % 2) * 6).padStart(2, '0')
      fortyEvents.push({ kind: 'merge', id: `m-${i}`, date: `2026-01-${day}T${hr}:00:00Z`, sha: `1111111111${String(i).padStart(2, '0')}`, label: `PR #${i} feature` })
    }
    const model = buildVisualModel({
      featureMap: { version: 2, repoName: 'win-test', features: [{ id: 'a', name: 'A', domain: 'd', entrypoints: ['src/a.mjs'], modules: ['src/a.mjs'] }] },
      evidence: {
        activeTabs: [{ id: 'architecture', tier: 1, title: '架构全景' }, { id: 'timeline', tier: 2, title: '演进时间线' }],
        diagrams: { timeline: { id: 'timeline', tier: 2, sourceMode: 'merge', stats: { totalEvents: 40 }, events: fortyEvents } },
      },
    })
    const tlDiag = model.diagrams.timeline
    const renderedIds = new Set(tlDiag.nodes.map((n) => n.id))
    if (tlDiag.nodes.length !== 32 || !renderedIds.has('v0.1.0') || !renderedIds.has('v0.2.0') || !renderedIds.has('v0.3.0')) {
      return `保标签窗口丢失了版本标签或节点数不为 32：count=${tlDiag.nodes.length} hasV010=${renderedIds.has('v0.1.0')}`
    }
    if (!renderedIds.has('m-37') || renderedIds.has('m-1')) {
      return `保标签窗口未保留最新里程碑或未省略早期里程碑`
    }
    if (!String(tlDiag.meta?.windowSummary || '').includes('主线共 40 条') || tlDiag.meta?.omittedCount !== 8) {
      return `windowSummary 或 omittedCount 不诚实：${JSON.stringify(tlDiag.meta)}`
    }
    const geo = verifyDiagramGeometry(tlDiag)
    if (!geo.ok) {
      return `32 节点紧凑时间线几何校验未通过：${JSON.stringify(geo.violations?.slice(0, 3))}`
    }

    // 3. 边界守卫：maxEvents=1 防除零、标签 > 32 首尾等距抽样、M===0 去零文案
    const fortyTags = Array.from({ length: 40 }, (_, i) => ({
      kind: 'tag', id: `v0.${i}.0`, date: `2026-01-${String(1 + Math.floor(i / 2)).padStart(2, '0')}T${String(10 + (i % 2) * 4).padStart(2, '0')}:00:00Z`, label: `v0.${i}.0`,
    }))
    const sampled = charts.selectTimelineWindow(fortyTags, { totalEvents: 45 }, 32)
    if (sampled.events.length !== 32 || sampled.events[0].id !== 'v0.0.0' || sampled.events[31].id !== 'v0.39.0') {
      return `标签超 32 时首尾等距抽样异常：first=${sampled.events[0]?.id} last=${sampled.events[31]?.id} len=${sampled.events.length}`
    }
    if (sampled.windowSummary.includes('0 条') || sampled.windowSummary.includes('最近 0')) {
      return `M===0 抽样文案违规出现 0 条冗余项：${sampled.windowSummary}`
    }
    const guardMax1 = charts.selectTimelineWindow(fortyTags, { totalEvents: 40 }, 1)
    if (guardMax1.events.length !== 2 || guardMax1.events.some((e) => !e)) {
      return `maxEvents=1 未守卫 >=2 导致除零或空项：${JSON.stringify(guardMax1)}`
    }
    const exact32Tags = charts.selectTimelineWindow([...fortyTags.slice(0, 32), { kind: 'merge', id: 'm-tail', date: '2026-03-01T00:00:00Z', label: 'tail' }], { totalEvents: 33 }, 32)
    if (exact32Tags.displayedMilestones !== 0 || exact32Tags.windowSummary.includes('最近 0')) {
      return `32 标签 + 0 里程碑文案违规出现最近 0 条：${exact32Tags.windowSummary}`
    }

    // 4. 向后兼容旧 { tags, merges } 输入与无 stats 的 layoutTimelineDiagram
    const legacyEv = extractMultiDiagramEvidenceSync(SKILL_ROOT, {
      analysis: {
        repoRoot: SKILL_ROOT, isGit: true, repoFiles: ['src/a.mjs'], nodes: [], edges: [], coupling: {}, cycles: [], churn: {}, coChanges: [],
        tags: [{ name: 'v1', date: '2026-01-01T00:00:00Z', sha: '1111111', subject: 'v1' }],
        merges: [{ sha: '2222222', date: '2026-01-02T00:00:00Z', subject: 'm2' }],
      },
      featureMap: { version: 2, features: [] },
    })
    if (!legacyEv.diagrams.timeline || legacyEv.diagrams.timeline.events.length !== 2) {
      return `旧 { tags, merges } 无 mainline 输入向后兼容失败：${JSON.stringify(legacyEv.diagrams.timeline)}`
    }
    const directTl = layoutTimelineDiagram({ events: legacyEv.diagrams.timeline.events })
    if (!directTl.meta?.windowSummary || directTl.meta.totalCount !== 2) {
      return `无 stats 直接调用 layoutTimelineDiagram 未自动推导 windowSummary：${JSON.stringify(directTl.meta)}`
    }
    return true
  }])

  cases.push(['[TimelineMainline-C3] 首屏可读相机(窄画布居中/未测尺寸兜底/宽屏右对齐)、HUD st.title 零残留、HTML 体积红线与真实 Headless Chrome CDP 实证', async () => {
    // 1. VM 验证 cOf('timeline') 的未测尺寸兜底、窄画布 sc<=1.25 居中与宽画布右对齐
    const camJs = buildClientCameraScript()
    const runCamProbe = (vbStr, rect) => {
      const box = { result: null }
      const harness = `
        const M = Math, RN = Math.round, PI = 'pf-inspector', IC = 'is-collapsed',
          W = { innerWidth: ${rect.width || 1280}, requestAnimationFrame: () => 0, cancelAnimationFrame: () => {}, addEventListener: () => {} };
        const svgEl = { parentElement: null, getAttribute: (k) => (k === 'data-base-vb' || k === 'viewBox') ? ${JSON.stringify(vbStr)} : '', getBoundingClientRect: () => (${JSON.stringify(rect)}) };
        const D = { documentElement: {}, body: {}, getElementById: (id) => id === 'svg-timeline' ? svgEl : null, addEventListener: () => {} };
        const G = (i) => D.getElementById(i), A = (e, k) => e && e.getAttribute ? e.getAttribute(k) : '', SA = () => {}, T = () => {}, H = () => {}, ON = () => {}, CC = () => false, CL = () => null;
        const S = { d: 'timeline', cm: {}, sel: { tab: '', id: '' }, hov: { tab: '', id: '' }, hovEdge: '', selEdge: null };
        const nRc = () => null;
        ${camJs}
        __out.result = cOf('timeline');
      `
      new Script(harness).runInNewContext({ __out: box })
      return box.result
    }

    const unmeasured = runCamProbe('-24 -76 6000 440', { width: 0, height: 0, left: 0, top: 0 })
    if (!unmeasured || unmeasured.vb.w < 900 || unmeasured.vb.w > 1300) {
      return `r.width===0 未测舞台未兜底 rw=1120（误落入窄屏 340px）：${JSON.stringify(unmeasured?.vb)}`
    }
    const narrowDesk = runCamProbe('-24 -76 580 440', { width: 1280, height: 740, left: 0, top: 0 })
    const narrowSc = 1280 / narrowDesk.vb.w
    const narrowMid = narrowDesk.vb.x + narrowDesk.vb.w / 2
    const baseMid = -24 + 580 / 2
    if (narrowSc > 1.251 || Math.abs(narrowMid - baseMid) > 2) {
      return `窄画布(580px)在 1280 屏未守住 sc<=1.25 或未水平居中：sc=${narrowSc.toFixed(3)} vb=${JSON.stringify(narrowDesk.vb)}`
    }
    const wideDesk = runCamProbe('-24 -76 6000 440', { width: 1280, height: 740, left: 0, top: 0 })
    const wideRight = wideDesk.vb.x + wideDesk.vb.w
    const baseRight = -24 + 6000
    if (Math.abs(wideRight - baseRight) > 2 || wideDesk.vb.w > 1250 || wideDesk.vb.w < 900) {
      return `宽画布(6000px)在 1280 屏未右对齐最新可读窗口：vb=${JSON.stringify(wideDesk.vb)}`
    }
    const wideMob = runCamProbe('-24 -76 6000 440', { width: 390, height: 720, left: 0, top: 0 })
    if (wideMob.vb.w > 460 || wideMob.vb.w < 340) {
      return `宽画布(6000px)在 390 移动屏视口异常：vb=${JSON.stringify(wideMob.vb)}`
    }

    // 2. 构建真实多图仓库，校验 4 功能全 10 图体积预算 + 真实 Headless Chrome CDP 端到端实测
    const dir = makeRichMainlineRepo()
    const narrowDir = tmpProject({ 'src/a.mjs': 'export const a = 1\n' })
    try {
      const analysis = await analyzeRepoStatic(dir, { useCache: false })
      const fm = JSON.parse(readFileSync(join(dir, 'docs/feature-map.json'), 'utf8'))
      const spans = [
        { id: 'sp-1', label: 'analyze', startMs: 0, durationMs: 25 },
        { id: 'sp-2', label: 'render', startMs: 25, durationMs: 15 },
      ]
      const ev = await extractMultiDiagramEvidence(dir, { analysis, featureMap: fm, telemetrySpans: spans })
      const archModel = buildVisualModel({ featureMap: fm, mode: 'architecture-map', evidence: ev, analysis })
      const { html: archHtml, bytes: archBytes } = renderVisualHtml({ visualModel: archModel, mode: 'architecture-map' })
      // 4 功能全 10 图（标准规模 4 节点时间线）<= 90 KB，且满窗 32 节点时间线亦不膨胀（<= 95 KB）
      const stdEv = { ...ev, diagrams: { ...ev.diagrams, timeline: { ...ev.diagrams.timeline, events: ev.diagrams.timeline.events.slice(-4), stats: { totalEvents: 4 } } } }
      const stdModel = buildVisualModel({ featureMap: fm, mode: 'architecture-map', evidence: stdEv, analysis })
      const { bytes: stdArchBytes } = renderVisualHtml({ visualModel: stdModel, mode: 'architecture-map' })
      if (stdEv.activeTabs.length !== 10 || stdArchBytes > 90 * 1024) {
        return `4 功能全 10 图 architecture-map 体积超 90KB 红线：tabs=${stdEv.activeTabs.length} bytes=${(stdArchBytes / 1024).toFixed(1)} KB`
      }
      if (archBytes > 95 * 1024) {
        return `满窗 32 节点全 10 图 architecture-map 体积膨胀异常：${(archBytes / 1024).toFixed(1)} KB`
      }

      const sc = upsertVisualBrief(dir, {
        briefKey: 'tl-cdp-brief',
        kind: 'task',
        title: 'Timeline 主线实证简报',
        verdict: '验证 timeline <-> architecture <-> brief 切换与可读性',
        affectedFeatures: ['order-svc'],
        goals: ['验证首屏卡片可读与 HUD 零残留'],
      })
      const proj = projectVisualBriefViewModel({ mainRoot: dir, workRoot: dir, sidecar: sc.sidecar, telemetrySpans: spans })
      const { html: briefHtml, bytes: briefBytes } = renderVisualHtml({ visualModel: proj.visualModel, mode: 'visual-brief' })
      if (briefBytes > 180 * 1024) {
        return `4 功能全 10 图 Living Visual Brief 体积超 180KB 红线：${(briefBytes / 1024).toFixed(1)} KB`
      }

      // 窄画布 2 节点时间线 HTML
      gitInit(narrowDir, { branch: 'main', message: 'feat: first commit' })
      writeFileSync(join(narrowDir, 'src/a.mjs'), 'export const a = 2\n', 'utf8')
      gitCommitTimed(narrowDir, 'feat: second commit', '2026-01-02T10:00:00Z')
      const narrowEv = await extractMultiDiagramEvidence(narrowDir, { featureMap: { version: 2, repoName: 'narrow-demo', features: [{ id: 'a', name: 'A', domain: 'd', entrypoints: ['src/a.mjs'], modules: ['src/a.mjs'] }] } })
      const narrowModel = buildVisualModel({ featureMap: { version: 2, repoName: 'narrow-demo', features: [{ id: 'a', name: 'A', domain: 'd', entrypoints: ['src/a.mjs'], modules: ['src/a.mjs'] }] }, mode: 'architecture-map', evidence: narrowEv })
      const { html: narrowHtml } = renderVisualHtml({ visualModel: narrowModel, mode: 'architecture-map' })

      const archPath = join(dir, '_arch.html')
      const briefPath = join(dir, '_brief.html')
      const narrowPath = join(narrowDir, '_narrow.html')
      writeFileSync(archPath, archHtml, 'utf8')
      writeFileSync(briefPath, briefHtml, 'utf8')
      writeFileSync(narrowPath, narrowHtml, 'utf8')

      const cdpRes = await withHeadlessChromeCdp(async (cdp) => {
        const errors = []
        const collectErrors = () => {
          for (const evItem of cdp.events) {
            if (evItem.method === 'Runtime.exceptionThrown') {
              errors.push(evItem.params?.exceptionDetails?.text || 'Runtime.exceptionThrown')
            } else if (evItem.method === 'Runtime.consoleAPICalled' && evItem.params?.type === 'error') {
              errors.push(JSON.stringify(evItem.params.args))
            }
          }
        }
        let navSeq = 0
        const navigateAndWaitReady = async (filePath, readySelector, timeoutMs = 8000) => {
          navSeq += 1
          const url = `${pathToFileURL(filePath).href}?v=${navSeq}`
          const startIdx = cdp.events.length
          await cdp.send('Page.navigate', { url })
          const deadline = Date.now() + timeoutMs
          let loaded = false
          while (Date.now() < deadline) {
            if (!loaded) {
              loaded = cdp.events.slice(startIdx).some((e) => e.method === 'Page.loadEventFired')
            }
            const ok = await evalCdp(cdp, `Boolean(document.readyState === 'complete' && document.querySelector(${JSON.stringify(readySelector)}))`).catch(() => false)
            if (loaded && ok) {
              await evalCdp(cdp, 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))').catch(() => {})
              return true
            }
            await pauseMs(30)
          }
          return false
        }
        await cdp.send('Page.enable')

        // A. 桌面 1280x800 打开 architecture-map 并切至 timeline
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
        if (!(await navigateAndWaitReady(archPath, '[data-diagram-tab="timeline"]'))) {
          return 'CDP 加载 architecture-map 超时，未等到 timeline 页签就绪'
        }
        const deskRes = await evalCdp(cdp, `(async () => {
          const btn = document.querySelector('[data-diagram-tab="timeline"]');
          if (!btn) return { err: 'missing timeline tab' };
          btn.click();
          await new Promise(r => setTimeout(r, 80));
          const svg = document.getElementById('svg-timeline');
          const st = document.getElementById('route-status-text');
          const nodes = [...svg.querySelectorAll('.svg-node[data-node-id]')];
          const titles = nodes.map(n => n.getAttribute('data-diag-title') || '');
          const tagNodes = nodes.filter(n => n.getAttribute('data-role') === 'external');
          const hasNoise = titles.some(t => /Merge branch 'main' into/i.test(t));
          const sampleTxt = svg.querySelector('.svg-node-title');
          const ctm = sampleTxt ? sampleTxt.getScreenCTM() : null;
          const compFs = sampleTxt ? parseFloat(getComputedStyle(sampleTxt).fontSize) : 0;
          const renderedFs = ctm ? compFs * Math.hypot(ctm.a, ctm.b) : 0;
          const initialVb = svg.getAttribute('viewBox');
          const baseVb = svg.getAttribute('data-base-vb');
          const hudText = st ? st.textContent : '';
          const hudTitle = st ? st.getAttribute('title') : null;
          const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
          const cardRects = [...svg.querySelectorAll('.svg-node .svg-node-box')].map(el => ({ r: el.getBoundingClientRect(), b: el.getBBox() }));
          const breakEls = [...svg.querySelectorAll('text.svg-node-meta')];
          const breakOverlaps = [];
          let minBreakGapSvg = Infinity;
          for (const el of breakEls) {
            const br = el.getBoundingClientRect();
            const bb = el.getBBox();
            for (const c of cardRects) {
              const ox = Math.min(br.right, c.r.right) - Math.max(br.left, c.r.left);
              const oy = Math.min(br.bottom, c.r.bottom) - Math.max(br.top, c.r.top);
              if (ox > 0.5 && oy > 0.5) {
                breakOverlaps.push({ text: el.textContent, ox: Number(ox.toFixed(1)), oy: Number(oy.toFixed(1)) });
              }
              const gapY = bb.y >= c.b.y + c.b.height ? bb.y - (c.b.y + c.b.height) : (c.b.y >= bb.y + bb.height ? c.b.y - (bb.y + bb.height) : -1);
              if (gapY < minBreakGapSvg) minBreakGapSvg = gapY;
            }
          }

          // 点击标签节点验证 Inspector 与 st.title 清除
          const firstTag = tagNodes[0] || nodes[0];
          firstTag.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          await new Promise(r => setTimeout(r, 60));
          const titleAfterSelect = st ? st.getAttribute('title') : null;
          const inspText = (document.getElementById('passport-content') || {}).textContent || '';

          // 切回 architecture 验证 st.title 零残留
          document.querySelector('[data-diagram-tab="architecture"]').click();
          await new Promise(r => setTimeout(r, 60));
          const titleOnArch = st ? st.getAttribute('title') : null;

          // 切回 timeline，测试「适配全图」与 E4 导览协同
          btn.click();
          await new Promise(r => setTimeout(r, 60));
          document.querySelector('[data-act="zoom-fit"]').click();
          await new Promise(r => setTimeout(r, 260));
          const fitVb = svg.getAttribute('viewBox');
          const hostTf = (svg.parentElement && svg.parentElement.style.transform) || '';

          const wkBtn = document.getElementById('btn-walk-start');
          if (wkBtn) wkBtn.click();
          await new Promise(r => setTimeout(r, 80));
          const wkBadge = (document.getElementById('walk-step-badge') || {}).textContent || '';
          const wkActiveTab = (document.querySelector('[data-diagram-tab].is-active') || {}).getAttribute?.('data-diagram-tab') || '';

          // 暗色主题检查
          document.documentElement.setAttribute('data-theme', 'dark');
          await new Promise(r => setTimeout(r, 40));
          const darkOverflowX = document.documentElement.scrollWidth > window.innerWidth + 1;

          return {
            nodeCount: nodes.length, tagCount: tagNodes.length, hasNoise, renderedFs,
            initialVb, baseVb, fitVb, hostTf, hudText, hudTitle, titleAfterSelect,
            inspText, titleOnArch, overflowX, darkOverflowX, wkBadge, wkActiveTab,
            breakCount: breakEls.length, breakOverlaps, minBreakGapSvg: Number.isFinite(minBreakGapSvg) ? Number(minBreakGapSvg.toFixed(1)) : null,
          };
        })()`)
        if (deskRes.err) return deskRes.err
        if (deskRes.hasNoise) return 'CDP 实测时间线仍含侧枝回合并噪声'
        if (deskRes.tagCount < 3) return `CDP 实测版本标签未完整保留（期望 >=3）：${deskRes.tagCount}`
        if (deskRes.renderedFs < 12) return `桌面 1280x800 时间线渲染标题字号低于 12px：${deskRes.renderedFs.toFixed(2)}px`
        if (deskRes.breakCount < 1 || deskRes.breakOverlaps.length > 0 || (deskRes.minBreakGapSvg ?? 0) < 4) {
          return `静默断口文案与卡片发生重叠或净空不足 4px：count=${deskRes.breakCount} minGap=${deskRes.minBreakGapSvg} overlaps=${JSON.stringify(deskRes.breakOverlaps)}`
        }
        if (!deskRes.hudText.includes('主线共') || deskRes.hudTitle !== deskRes.hudText) {
          return `时间线默认态 HUD 未展示诚实 windowSummary 或 title：text=${deskRes.hudText} title=${deskRes.hudTitle}`
        }
        if (deskRes.titleAfterSelect !== null || deskRes.titleOnArch !== null) {
          return `选中节点或切回 architecture 后 #route-status-text 残留 title：select=${deskRes.titleAfterSelect} arch=${deskRes.titleOnArch}`
        }
        if (!deskRes.inspText.includes('主线总') || !deskRes.inspText.includes('窗口范围')) {
          return `Inspector 未展示主线总数或窗口范围：${deskRes.inspText.slice(0, 200)}`
        }
        if (deskRes.overflowX || deskRes.darkOverflowX) return '桌面 1280x800 存在横向溢出'
        if (!deskRes.wkBadge.includes('/ 32') || deskRes.wkActiveTab !== 'timeline') {
          return `E4 导览在 timeline 视图未就地协同：badge=${deskRes.wkBadge} tab=${deskRes.wkActiveTab}`
        }

        // B. 移动端 390x844 验证可读字号 >= 11px 与零溢出
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
        if (!(await navigateAndWaitReady(archPath, '[data-diagram-tab="timeline"]'))) {
          return 'CDP 移动视口加载 architecture-map 超时，未等到 timeline 页签就绪'
        }
        const mobRes = await evalCdp(cdp, `(async () => {
          document.querySelector('[data-diagram-tab="timeline"]').click();
          await new Promise(r => setTimeout(r, 80));
          const svg = document.getElementById('svg-timeline');
          const sampleTxt = svg.querySelector('.svg-node-title');
          const ctm = sampleTxt ? sampleTxt.getScreenCTM() : null;
          const compFs = sampleTxt ? parseFloat(getComputedStyle(sampleTxt).fontSize) : 0;
          const renderedFs = ctm ? compFs * Math.hypot(ctm.a, ctm.b) : 0;
          const st = document.getElementById('route-status-text');
          const stRect = st ? st.getBoundingClientRect() : null;
          const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
          return { renderedFs, stRight: stRect ? stRect.right : 0, innerW: window.innerWidth, overflowX };
        })()`)
        if (mobRes.renderedFs < 11) return `移动 390x844 时间线渲染标题字号低于 11px：${mobRes.renderedFs.toFixed(2)}px`
        if (mobRes.overflowX || mobRes.stRight > mobRes.innerW + 2) {
          return `移动 390x844 存在横向溢出或 HUD 越界：${JSON.stringify(mobRes)}`
        }

        // C. Living Visual Brief: timeline <-> brief <-> architecture 跨页 st.title 零残留
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
        if (!(await navigateAndWaitReady(briefPath, '[data-tab-target="architecture"]'))) {
          return 'CDP 加载 Living Visual Brief 超时，未等到视图切换按钮就绪'
        }
        const briefRes = await evalCdp(cdp, `(async () => {
          const st = document.getElementById('route-status-text');
          document.querySelector('[data-tab-target="architecture"]').click();
          await new Promise(r => setTimeout(r, 60));
          document.querySelector('[data-diagram-tab="timeline"]').click();
          await new Promise(r => setTimeout(r, 60));
          const onTl = st ? st.getAttribute('title') : null;
          document.querySelector('[data-tab-target="brief"]').click();
          await new Promise(r => setTimeout(r, 60));
          const onBrief = st ? st.getAttribute('title') : null;
          document.querySelector('[data-tab-target="architecture"]').click();
          await new Promise(r => setTimeout(r, 60));
          document.querySelector('[data-diagram-tab="architecture"]').click();
          await new Promise(r => setTimeout(r, 60));
          const onArch = st ? st.getAttribute('title') : null;
          return { onTl, onBrief, onArch };
        })()`)
        if (!briefRes.onTl || briefRes.onBrief !== null || briefRes.onArch !== null) {
          return `Brief 跨页切换 timeline <-> brief <-> architecture 存在 title 残留：${JSON.stringify(briefRes)}`
        }

        // D. 窄画布 (2 卡片) 桌面 1280x800 实测不放大畸变（sc <= 1.25）且水平居中
        if (!(await navigateAndWaitReady(narrowPath, '[data-diagram-tab="timeline"]'))) {
          return 'CDP 加载窄画布时间线超时，未等到 timeline 页签就绪'
        }
        const narrowCdp = await evalCdp(cdp, `(async () => {
          document.querySelector('[data-diagram-tab="timeline"]').click();
          await new Promise(r => setTimeout(r, 80));
          const svg = document.getElementById('svg-timeline');
          const sampleTxt = svg.querySelector('.svg-node-title');
          const ctm = sampleTxt ? sampleTxt.getScreenCTM() : null;
          const sc = ctm ? Math.hypot(ctm.a, ctm.b) : 0;
          const boxes = [...svg.querySelectorAll('.svg-node')].map(n => n.getBoundingClientRect());
          const minX = Math.min(...boxes.map(b => b.left));
          const maxX = Math.max(...boxes.map(b => b.right));
          const stage = document.getElementById('pf-canvas-stage').getBoundingClientRect();
          const leftGap = minX - stage.left;
          const rightGap = stage.right - maxX;
          return { sc, leftGap, rightGap, count: boxes.length };
        })()`)
        if (narrowCdp.count !== 2 || narrowCdp.sc > 1.27 || Math.abs(narrowCdp.leftGap - narrowCdp.rightGap) > 24) {
          return `窄画布 2 卡片在 1280x800 下过度放大或未居中：${JSON.stringify(narrowCdp)}`
        }

        collectErrors()
        if (errors.length > 0) return `CDP 控制台或页面报错：${errors.join(' | ')}`
        return true
      })
      if (cdpRes !== true && !cdpRes?.skipped) return String(cdpRes)
      return true
    } finally {
      rmTree(dir)
      rmTree(narrowDir)
    }
  }])
}
