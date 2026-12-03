/**
 * fixtures-living-brief.mjs —— VisualViewModel v1 显式按需 Brief（`doc-plan brief`）与安全边界正反双向断言。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Script } from 'node:vm'

import { EXIT } from '../../kit/skills/lib/exit-codes.mjs'
import { gitRun } from '../../kit/skills/lib/git.mjs'
import {
  projectVisualBriefViewModel,
  pruneStaleBriefs,
  readBriefSidecar,
  resolveBriefPaths,
  resolveBriefsDir,
  upsertVisualBrief,
} from '../../kit/skills/lib/visual/index.mjs'
import { gitCommitFast, gitInit, rmTree, runAbsAsync, tmpProject } from './fixtures-helpers.mjs'

const DOC_PLAN = 'kit/skills/dev-plan/scripts/doc-plan.mjs'
const DOC_LOCATE = 'kit/skills/dev-explore/scripts/doc-locate.mjs'

function makeRepoWithFeatureMap(name = 'lb-demo') {
  const dir = tmpProject({
    'package.json': JSON.stringify({ name, version: '1.0.0' }, null, 2) + '\n',
    'src/auth.mjs': 'export function login(u) { return Boolean(u) }\n',
    'src/export.mjs': 'export function exportCsv(rows) { return rows.join(",") }\n',
    'docs/feature-map.json': JSON.stringify({
      version: 2,
      domains: [{ id: 'core', name: 'Core Domain', entrypoints: ['src/auth.mjs'] }],
      features: [
        { id: 'auth', name: 'Auth', domain: 'core', entrypoints: ['src/auth.mjs'], modules: ['src/auth.mjs'], tests: [], dependsOn: [] },
        { id: 'export', name: 'Export', domain: 'core', entrypoints: ['src/export.mjs'], modules: ['src/export.mjs'], tests: [], dependsOn: ['auth'] },
      ],
      flows: [{ id: 'auth-export', name: 'Auth to Export', actors: ['user'], features: ['auth', 'export'], steps: [{ feature: 'auth', actor: 'user', action: 'sign in' }, { feature: 'export', actor: 'user', action: 'download' }] }],
    }, null, 2) + '\n',
  })
  gitInit(dir)
  gitCommitFast(dir, 'chore: init')
  return dir
}

function assertScriptsParse(htmlText, label) {
  const blocks = [...htmlText.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)]
  let jsCount = 0
  for (const m of blocks) {
    if (/type=["']application\/json["']/i.test(m[0])) continue
    jsCount += 1
    try { new Script(m[1]) } catch (err) { return `${label} 内联 <script> 语法错误：${err.message}` }
  }
  return jsCount > 0 ? null : `${label} 缺少可执行 <script> 块`
}

export function registerLivingBriefCases(cases) {
  cases.push(['Living Brief C9/C10：核心命令零自动触发、显式 doc-plan brief 仓外生成与工作区零污染', async () => {
    const dir = makeRepoWithFeatureMap('lb-triage')
    try {
      const c1 = await runAbsAsync(DOC_PLAN, ['triage', '--summary', 'fix typo in comment', '--doc-only', '--json'], { cwd: dir })
      if (c1.status !== 0 || JSON.parse(c1.stdout).visualBrief) return `Case 1 triage 异常：${c1.stdout} ${c1.stderr}`
      const c2 = await runAbsAsync(DOC_PLAN, ['triage', '--summary', 'fix null login bug', '--bugfix', '--files', '1', '--json'], { cwd: dir })
      if (c2.status !== 0 || JSON.parse(c2.stdout).visualBrief) return `Case 2 triage 异常：${c2.stdout}`
      const c4 = await runAbsAsync(DOC_PLAN, ['triage', '--summary', 'cross-module export pipeline', '--topic', 'export-pipe', '--touches-contract', '--files', '5', '--json'], { cwd: dir })
      if (c4.status !== 0 || JSON.parse(c4.stdout).briefRecommended !== true) return `Case 4 triage 未推荐按需 Brief：${c4.stdout}`
      const loc = await runAbsAsync(DOC_LOCATE, ['--query', 'login', '--json'], { cwd: dir })
      if (loc.status !== 0) return `doc-locate 失败：${loc.stderr}`
      if (existsSync(resolveBriefsDir(dir))) return '核心只读/规划命令未显式调用 brief 时不得自动创建仓外 briefs 目录'

      const br = await runAbsAsync(DOC_PLAN, [
        'brief', '--topic', 'export-pipe', '--title', 'Export Pipeline', '--verdict', 'Upgrade export pipeline',
        '--decision', 'Support streaming CSV export', '--affected-feature', 'export', '--json',
      ], { cwd: dir })
      if (br.status !== 0) return `显式 doc-plan brief 失败：${br.stderr || br.stdout}`
      const jBr = JSON.parse(br.stdout)
      if (!jBr.visualBrief || !existsSync(jBr.visualBrief.htmlPath)) return `显式 brief 未产出 HTML：${br.stdout}`
      const html = readFileSync(jBr.visualBrief.htmlPath, 'utf8')
      const htmlBytes = Buffer.byteLength(html, 'utf8')
      if (htmlBytes >= 320 * 1024) return `Brief HTML 超出 320KB 分层预算：${htmlBytes} B`
      const parseErr = assertScriptsParse(html, 'visual-brief')
      if (parseErr) return parseErr
      const home = homedir().replace(/\\/g, '/')
      if (home.length >= 4 && html.includes(home)) return 'Brief HTML 泄露了宿主机 homedir'

      const st = await gitRun(dir, ['status', '--porcelain'])
      if (!st.ok || st.stdout.trim() !== '') return `仓外 Brief 不应污染 git status：${st.stdout}`
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['Living Brief C9：--prototype 多方向暂存、选中、XSS 转义、>512KB 与危险协议负向拦截、confirm -> stale', async () => {
    const dir = makeRepoWithFeatureMap('lb-proto')
    try {
      const protoDir = join(dir, '.tmp-protos')
      mkdirSync(protoDir, { recursive: true })
      const protoA = join(protoDir, 'dir-a.html')
      const protoB = join(protoDir, 'dir-b.png')
      const huge = join(protoDir, 'huge.html')
      writeFileSync(protoA, '<!doctype html><div>Direction A Safe Layout</div>\n', 'utf8')
      writeFileSync(protoB, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      writeFileSync(huge, 'x'.repeat(520 * 1024), 'utf8')

      const xss = '<script>alert("xss")</script>'
      const res = await runAbsAsync(DOC_PLAN, [
        'brief', '--topic', 'ui-shell', '--title', `Shell ${xss}`, '--verdict', 'Compare two layouts',
        '--affected-feature', 'export', '--flow-delta', 'Add preview drawer',
        '--prototype', `DirA=${protoA}`,
        '--prototype', `DirB=${protoB}`,
        '--prototype', 'LivePreview=https://example.com/preview',
        '--source-skill', 'ui-proto-gen', '--json',
      ], { cwd: dir })
      if (res.status !== 0) return `brief 挂载原型失败：${res.stderr || res.stdout}`
      const j = JSON.parse(res.stdout)
      if (j.visualBrief.prototypeCount !== 3) return `原型数量不符：${j.visualBrief.prototypeCount}`
      const paths = resolveBriefPaths(dir, 'ui-shell')
      const html = readFileSync(paths.htmlPath, 'utf8')
      if (html.includes(xss)) return 'Brief HTML 未对标题 XSS payload 做转义'
      if (!html.includes('sandbox="allow-scripts"') || !html.includes('ui-shell-prototypes/')) return '原型沙盒 iframe 或相对图片路径缺失'

      const sel = await runAbsAsync(DOC_PLAN, ['brief', '--topic', 'ui-shell', '--select-prototype', 'dira', '--confirm', '--json'], { cwd: dir })
      if (sel.status !== 0) return `select+confirm 失败：${sel.stderr}`
      const jsel = JSON.parse(sel.stdout)
      if (jsel.visualBrief.selectedPrototypeId !== 'dira' || jsel.visualBrief.confirmedState !== 'confirmed') {
        return `确认态或选中原型异常：${JSON.stringify(jsel.visualBrief)}`
      }

      const mut = await runAbsAsync(DOC_PLAN, ['brief', '--topic', 'ui-shell', '--verdict', 'Scope expanded after confirm', '--json'], { cwd: dir })
      if (mut.status !== 0 || JSON.parse(mut.stdout).visualBrief.confirmedState !== 'stale') {
        return `确认后修改未自动降级为 stale：${mut.stdout}`
      }

      const big = await runAbsAsync(DOC_PLAN, ['brief', '--topic', 'ui-shell', '--prototype', `Huge=${huge}`, '--json'], { cwd: dir })
      if (big.status !== EXIT.FACT || !big.stdout.includes('BLOCKED_PROTOTYPE_TOO_LARGE')) {
        return `超 512KB 原型未以 BLOCKED_PROTOTYPE_TOO_LARGE 拦截：status=${big.status}, out=${big.stdout}`
      }

      const jsUri = await runAbsAsync(DOC_PLAN, ['brief', '--topic', 'ui-shell', '--prototype', 'Evil=javascript:alert(1)', '--json'], { cwd: dir })
      if (jsUri.status !== EXIT.USAGE || !jsUri.stdout.includes('BLOCKED_UNSAFE_PROTOTYPE_URI')) {
        return `javascript: 原型未拦截：status=${jsUri.status}, out=${jsUri.stdout}`
      }
      const dataUri = await runAbsAsync(DOC_PLAN, ['brief', '--topic', 'ui-shell', '--prototype', 'Evil2=data:text/html,<b>x</b>', '--json'], { cwd: dir })
      if (dataUri.status !== EXIT.USAGE || !dataUri.stdout.includes('BLOCKED_UNSAFE_PROTOTYPE_URI')) {
        return `data: 原型未拦截：status=${dataUri.status}, out=${dataUri.stdout}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['Living Brief C2：四态 --affected-feature 改前改后语法、--add-feature/--remove-feature 双向校验、workRoot 优先与 pruneStaleBriefs', async () => {
    const dir = makeRepoWithFeatureMap('lb-4state')
    try {
      const okRes = await runAbsAsync(DOC_PLAN, [
        'brief', '--topic', 'bp-v2', '--title', '4-State Blueprint', '--verdict', 'Upgrade to 4-state blueprint',
        '--affected-feature', 'auth=旧版Cookie单轨 -> Token与Cookie双轨',
        '--affected-feature', 'export=优化流式输出',
        '--affected-feature', 'plain-mod',
        '--add-feature', 'cache|infra|缓存层|Redis加速鉴权|auth',
        '--remove-feature', 'legacy-sync|由异步队列替代|cache',
        '--confirm', '--json',
      ], { cwd: dir })
      if (okRes.status !== 0) return `四态 brief 执行失败：${okRes.stderr || okRes.stdout}`
      const sc = readBriefSidecar(dir, 'bp-v2')
      if (!sc || !sc.affectedFeatures.includes('auth') || !sc.affectedFeatures.includes('plain-mod') || sc.affectedFeatures.some((x) => x.includes('->'))) {
        return `affectedFeatures 归一化异常：${JSON.stringify(sc?.affectedFeatures)}`
      }
      if (sc.featureChanges?.auth?.before !== '旧版Cookie单轨' || sc.featureChanges?.auth?.after !== 'Token与Cookie双轨') {
        return `改前改后解析异常：${JSON.stringify(sc.featureChanges)}`
      }
      if (sc.featureChanges?.export?.note !== '优化流式输出') {
        return `说明形态解析异常：${JSON.stringify(sc.featureChanges?.export)}`
      }
      if (!sc.addedFeatures?.some((a) => a.id === 'cache' && a.domain === 'infra' && a.dependsOn?.includes('auth'))) {
        return `addedFeatures 归一化异常：${JSON.stringify(sc.addedFeatures)}`
      }
      if (!sc.removedFeatures?.some((r) => r.id === 'legacy-sync' && r.replacementId === 'cache')) {
        return `removedFeatures 归一化异常：${JSON.stringify(sc.removedFeatures)}`
      }
      const html = readFileSync(resolveBriefPaths(dir, 'bp-v2').htmlPath, 'utf8')
      if (!html.includes('旧版Cookie单轨') || !html.includes('Token与Cookie双轨') || !html.includes('缓存层')) {
        return '生成的简报 HTML 缺少四态详情文本'
      }

      const staleRes = await runAbsAsync(DOC_PLAN, [
        'brief', '--topic', 'bp-v2', '--affected-feature', 'auth=旧版Cookie单轨 -> 仅JWT单轨', '--json',
      ], { cwd: dir })
      if (staleRes.status !== 0 || JSON.parse(staleRes.stdout).visualBrief.confirmedState !== 'stale') {
        return `修改改前改后详情后未触发 confirmed -> stale：${staleRes.stdout}`
      }

      for (const badArgs of [
        ['brief', '--topic', 'bp-bad', '--add-feature', 'onlyone', '--json'],
        ['brief', '--topic', 'bp-bad', '--add-feature', '../bad|dom|title', '--json'],
        ['brief', '--topic', 'bp-bad', '--remove-feature', '../bad|reason', '--json'],
      ]) {
        const bad = await runAbsAsync(DOC_PLAN, badArgs, { cwd: dir })
        if (bad.status !== EXIT.USAGE) {
          return `非法参数 ${badArgs.join(' ')} 应返回 EXIT.USAGE(2)，实得 ${bad.status}: ${bad.stdout}`
        }
      }

      // workRoot > mainRoot 优先级实证
      const wtDir = join(dir, '.worktrees', 'impl-override')
      mkdirSync(join(wtDir, 'docs'), { recursive: true })
      writeFileSync(join(wtDir, 'docs', 'feature-map.json'), JSON.stringify({
        version: 2,
        domains: [{ id: 'wt-dom', name: 'Worktree Domain' }],
        features: [{ id: 'wt-only-feat', name: 'Worktree Feature', domain: 'wt-dom', entrypoints: ['src/wt.mjs'], modules: ['src/wt.mjs'], tests: [] }],
      }, null, 2), 'utf8')
      const projWt = projectVisualBriefViewModel({ mainRoot: dir, workRoot: wtDir, sidecar: sc })
      if (projWt.featureMapSource !== 'workRoot' || !projWt.viewModel.views.dependencyGraph.nodes.some((n) => n.id === 'wt-only-feat')) {
        return `workRoot 优先投影失败：source=${projWt.featureMapSource}`
      }
      const emptyWt = join(dir, '.worktrees', 'impl-empty-wt')
      mkdirSync(emptyWt, { recursive: true })
      const projFb = projectVisualBriefViewModel({ mainRoot: dir, workRoot: emptyWt, sidecar: sc })
      if (projFb.featureMapSource !== 'mainRoot' || !projFb.viewModel.views.dependencyGraph.nodes.some((n) => n.id === 'auth')) {
        return `workRoot 缺 feature-map 时回退 mainRoot 失败：source=${projFb.featureMapSource}`
      }

      // pruneStaleBriefs 清理指定任务而不误删活跃 Master PRD
      upsertVisualBrief(dir, { briefKey: 'solo-task', kind: 'task', taskId: 'solo-task', title: 'Solo Task' })
      upsertVisualBrief(dir, { briefKey: 'mega-master', kind: 'master-prd', title: 'Mega Master' })
      const pruned = pruneStaleBriefs(dir, { taskId: 'solo-task' })
      if (!pruned.pruned.includes('solo-task') || !readBriefSidecar(dir, 'mega-master')) {
        return `pruneStaleBriefs 行为异常：${JSON.stringify(pruned)}`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])
}
