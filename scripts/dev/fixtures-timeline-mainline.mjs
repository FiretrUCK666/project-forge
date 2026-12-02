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
}

