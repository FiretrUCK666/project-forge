/**
 * fixtures-concurrency-stress.mjs —— Slice 5（C1-C8 + 单源原则）多进程真实并发压测与正反双向断言集。
 */

import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { analyzeRepoStatic, analyzeRepoStaticSync } from '../../kit/skills/lib/static-analyzer.mjs'
import { readGitIndexEntriesFast, resolveGitDirFast } from '../../kit/skills/lib/git-fast.mjs'
import { resolveRepoRoots, withMergeLock } from '../../kit/skills/lib/git.mjs'
import { buildHandoff } from '../../kit/skills/lib/handoff-package.mjs'
import { buildSessionOrientation } from '../../kit/skills/lib/session-orient.mjs'
import { readTaskLedger, writeTaskLedger } from '../../kit/skills/lib/ledger.mjs'
import { readVerificationEvidence } from '../../kit/skills/lib/workflow-policy.mjs'
import { readVerifyCache } from '../../kit/skills/lib/verify-state.mjs'
import { extractCriteriaFromBodyText } from '../../kit/skills/lib/plan-sync.mjs'
import { analyzePendingDecisions } from '../../kit/skills/lib/pending-decisions.mjs'
import { checkCoreSubstantiveness } from '../../kit/skills/lib/doc-substantive.mjs'
import { buildModuleNeighbors } from '../../kit/skills/dev-review/scripts/review-context.mjs'
import { handleStart } from '../../kit/skills/dev-flow/scripts/flow-inspect.mjs'
import { handleVerify } from '../../kit/skills/dev-flow/scripts/flow-lifecycle.mjs'
import { isHostArtifactSmokeVerified } from '../../kit/skills/lib/empirical-artifacts.mjs'
import { extractPfArtifactsFromStdout } from '../../kit/skills/dev-verify-tools/scripts/verify-tools.mjs'
import { scanConcurrencyViolations } from './write-probe-audit.mjs'
import { SKILL_ROOT, gitCommitFast, gitInit, gitSync, rmTree, runAbsAsync, seedExploredFor, tmpProject } from './fixtures-helpers.mjs'

function spawnInlineWorker(code, env = {}) {
  return new Promise((resolveDone) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
      cwd: SKILL_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...process.env, PF_NO_REAL_AUTH_PROBE: '1', ...env },
    })
    let out = ''
    let err = ''
    child.stdout?.on('data', (c) => { out += c })
    child.stderr?.on('data', (c) => { err += c })
    child.on('close', (status) => resolveDone({ status: status ?? 1, stdout: out, stderr: err }))
    child.on('error', (e) => resolveDone({ status: 1, stdout: out, stderr: `${err}\n${e.message}` }))
  })
}

const u = (rel) => pathToFileURL(join(SKILL_ROOT, rel)).href

export function registerConcurrencyStressCases(cases) {
  cases.push(['S5-C3 并发压测 1：6 独立子进程并发写 .git/info/exclude（0 丢行 0 重复 0 损坏）', async () => {
    const dir = tmpProject({ 'README.md': '# conc-exclude\n' })
    gitInit(dir, { branch: 'main' })
    const gitCoreUrl = u('kit/skills/lib/git-core.mjs')
    try {
      const gitDir = resolveGitDirFast(dir)
      const workers = Array.from({ length: 6 }, (_, i) => spawnInlineWorker(
        `import { ensureGitInfoExcludeLines } from ${JSON.stringify(gitCoreUrl)};
         ensureGitInfoExcludeLines(${JSON.stringify(gitDir)}, ['/.worktrees/', '/node_modules/', '/pkg-${i}/dist/'], { mainRoot: ${JSON.stringify(dir)} });`,
      ))
      const results = await Promise.all(workers)
      const failed = results.find((r) => r.status !== 0)
      if (failed) return `子进程写 info/exclude 失败：${failed.stderr}`
      const lines = readFileSync(join(dir, '.git', 'info', 'exclude'), 'utf8').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
      for (let i = 0; i < 6; i += 1) {
        if (!lines.includes(`/pkg-${i}/dist/`)) return `并发写丢失条目 /pkg-${i}/dist/：${lines.join(', ')}`
      }
      if (lines.filter((l) => l === '/.worktrees/').length !== 1) return `/.worktrees/ 出现重复行：${lines.join(', ')}`
      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['S5-C3 并发压测 2：6 独立子进程并发写 verify-cache 与 evidence.json（0 丢写 0 JSON 损坏）', async () => {
    const dir = tmpProject({ 'README.md': '# conc-verify\n' })
    gitInit(dir, { branch: 'main' })
    const gitDir = resolveGitDirFast(dir)
    const verifyUrl = u('kit/skills/lib/verify-state.mjs')
    const policyUrl = u('kit/skills/lib/workflow-policy.mjs')
    try {
      const workers = Array.from({ length: 6 }, (_, i) => spawnInlineWorker(
        `import { writeVerifyCacheEntry } from ${JSON.stringify(verifyUrl)};
         import { writeVerificationEvidence } from ${JSON.stringify(policyUrl)};
         writeVerifyCacheEntry(${JSON.stringify(gitDir)}, ${JSON.stringify(dir)}, 'tool-${i}', { featureId: 'f-${i}', symbolHash: 's${i}', moduleTreeHash: 't${i}', slotKey: 'main' });
         writeVerificationEvidence(${JSON.stringify(gitDir)}, 'shared-task', (prev) => ({ ...(prev ?? { taskId: 'shared-task', gates: {} }), gates: { ...(prev?.gates ?? {}), ['g${i}']: { exitCode: 0 } } }));`,
      ))
      const results = await Promise.all(workers)
      const failed = results.find((r) => r.status !== 0)
      if (failed) return `子进程并发写 verify-cache/evidence 失败：${failed.stderr}`
      const cache = readVerifyCache(gitDir, dir)
      for (let i = 0; i < 6; i += 1) {
        if (!cache.slots?.main?.[`tool-${i}`]) return `verify-cache 丢失 tool-${i}：${JSON.stringify(Object.keys(cache.slots?.main ?? {}))}`
      }
      const ev = readVerificationEvidence(gitDir, 'shared-task')
      for (let i = 0; i < 6; i += 1) {
        if (ev?.gates?.[`g${i}`]?.exitCode !== 0) return `evidence.json 丢失 gate g${i}：${JSON.stringify(Object.keys(ev?.gates ?? {}))}`
      }
      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['S5-C3 并发压测 3：5 独立子进程同 briefKey 并发 upsertVisualBrief（0 损坏 0 丢失原型）', async () => {
    const dir = tmpProject({ 'README.md': '# conc-brief\n' })
    gitInit(dir, { branch: 'main' })
    const briefUrl = u('kit/skills/lib/visual-brief.mjs')
    try {
      const workers = Array.from({ length: 5 }, (_, i) => spawnInlineWorker(
        `import { upsertVisualBrief } from ${JSON.stringify(briefUrl)};
         upsertVisualBrief(${JSON.stringify(dir)}, { briefKey: 'shared-brief', kind: 'topic', topicId: 'shared-brief', title: 'Concurrent Brief', goals: ['goal-${i}'], prototypesToAdd: ['p-${i}=https://example.test/p-${i}'] });`,
      ))
      const results = await Promise.all(workers)
      const failed = results.find((r) => r.status !== 0)
      if (failed) return `子进程并发 upsertVisualBrief 失败：${failed.stderr}`
      const sidecar = JSON.parse(readFileSync(join(dir, '.git', 'project-forge-flow', 'briefs', 'shared-brief.json'), 'utf8'))
      const ids = (sidecar.prototypes ?? []).map((p) => p.id)
      for (let i = 0; i < 5; i += 1) {
        if (!ids.includes(`p-${i}`) || !(sidecar.goals ?? []).includes(`goal-${i}`)) {
          return `visual-brief 并发丢写 p-${i}：ids=${JSON.stringify(ids)} goals=${JSON.stringify(sidecar.goals)}`
        }
      }
      if (!existsSync(join(dir, '.git', 'project-forge-flow', 'briefs', 'shared-brief.html'))) return '缺少渲染后的 brief HTML'
      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['S5-C3 并发压测 4：5 独立子进程 withMergeLock 严格互斥 + alreadyHeld 嵌套防自死锁', async () => {
    const dir = tmpProject({ 'README.md': '# conc-merge\n' })
    gitInit(dir, { branch: 'main' })
    const gitDir = resolveGitDirFast(dir)
    const counterPath = join(dir, 'counter.txt')
    writeFileSync(counterPath, '0', 'utf8')
    const gitCoreUrl = u('kit/skills/lib/git-core.mjs')
    try {
      const workers = Array.from({ length: 5 }, () => spawnInlineWorker(
        `import { readFileSync, writeFileSync } from 'node:fs';
         import { withMergeLock } from ${JSON.stringify(gitCoreUrl)};
         await withMergeLock(${JSON.stringify(gitDir)}, ${JSON.stringify(dir)}, async () => {
           const n = Number(readFileSync(${JSON.stringify(counterPath)}, 'utf8').trim());
           await new Promise((r) => setTimeout(r, 25));
           writeFileSync(${JSON.stringify(counterPath)}, String(n + 1), 'utf8');
         });`,
      ))
      const results = await Promise.all(workers)
      const failed = results.find((r) => r.status !== 0)
      if (failed) return `子进程 withMergeLock 失败：${failed.stderr}`
      const finalCount = Number(readFileSync(counterPath, 'utf8').trim())
      if (finalCount !== 5) return `withMergeLock 未串行化临界区：预期 5，实际 ${finalCount}`
      // 验证嵌套 alreadyHeld: true 不自死锁
      let nestedRan = false
      await withMergeLock(gitDir, dir, async () => {
        await withMergeLock(gitDir, dir, async () => { nestedRan = true }, { alreadyHeld: true })
      })
      if (!nestedRan) return 'withMergeLock alreadyHeld: true 嵌套调用未执行'
      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['S5-C3 并发压测 5：5 独立子进程并发 backup create（index.json 零损坏零丢项）', async () => {
    const dir = tmpProject({
      'a0.txt': '0\n', 'a1.txt': '1\n', 'a2.txt': '2\n', 'a3.txt': '3\n', 'a4.txt': '4\n',
    })
    const bkDir = tmpProject({})
    const backupUrl = u('scripts/backup.mjs')
    try {
      const workers = Array.from({ length: 5 }, (_, i) => spawnInlineWorker(
        `import { createBackup } from ${JSON.stringify(backupUrl)};
         createBackup(${JSON.stringify(dir)}, { label: 'stress-${i}', force: true });`,
        { PF_BACKUP_DIR: bkDir },
      ))
      const results = await Promise.all(workers)
      const failed = results.find((r) => r.status !== 0)
      if (failed) return `并发 backup create 失败：${failed.stderr}`
      const { resolveBackupDir } = await import('../backup.mjs')
      const bucketDir = resolveBackupDir(dir, { env: { PF_BACKUP_DIR: bkDir } })
      const idxPath = join(bucketDir, 'index.json')
      if (!existsSync(idxPath)) return `backup index.json 未生成：${idxPath}`
      const parsed = JSON.parse(readFileSync(idxPath, 'utf8'))
      if (!Array.isArray(parsed.backups) || parsed.backups.length < 5) {
        return `backup index.json 并发丢项：len=${parsed.backups?.length}`
      }
      return true
    } finally { rmTree(dir); rmTree(bkDir) }
  }])

  cases.push(['S5-C3 并发压测 6：6 独立子进程同 taskId 并发签发令牌/写评审/局部更新账本（0 覆盖丢写）', async () => {
    const dir = tmpProject({ 'README.md': '# conc-ledger\n' })
    gitInit(dir, { branch: 'main' })
    writeTaskLedger(dir, { taskId: 'conc-t1', slug: 'conc-t1', status: 'started', linkedIssues: [], rounds: [], reviewTokens: [] })
    const ledgerUrl = u('kit/skills/lib/ledger.mjs')
    try {
      const workers = Array.from({ length: 6 }, (_, i) => spawnInlineWorker(
        `import { ensureReviewToken, readTaskLedger, updateTaskLedger } from ${JSON.stringify(ledgerUrl)};
         const cur = readTaskLedger(${JSON.stringify(dir)}, 'conc-t1');
         ensureReviewToken(${JSON.stringify(dir)}, cur, ${i + 1}, { reviewerId: 'rev-${i}' });
         await updateTaskLedger(${JSON.stringify(dir)}, 'conc-t1', (c) => ({
           ...c,
           linkedIssues: [...new Set([...(c.linkedIssues ?? []), ${100 + i}])],
         }));`,
      ))
      const results = await Promise.all(workers)
      const failed = results.find((r) => r.status !== 0)
      if (failed) return `并发写账本失败：${failed.stderr}`
      const finalL = readTaskLedger(dir, 'conc-t1')
      for (let i = 0; i < 6; i += 1) {
        if (!(finalL.linkedIssues ?? []).includes(100 + i)) return `并发账本丢失 linkedIssue ${100 + i}：${JSON.stringify(finalL.linkedIssues)}`
        if (!(finalL.reviewTokens ?? []).some((t) => Number(t.round) === i + 1)) return `并发账本丢失 round ${i + 1} 令牌`
      }
      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['S5-C3 静态并发门禁 4 条规则正反双向断言（零误报、全捕获）', async () => {
    const posSamples = [
      {
        file: 'kit/skills/lib/fake-unlocked.mjs',
        rule: 'unlocked-shared-state-write',
        text: "export function bad(gitDir) {\n  const p = verificationEvidencePath(gitDir, 't1')\n  writeJsonAtomic(p, { ok: true })\n}\n",
      },
      {
        file: 'kit/skills/dev-flow/scripts/fake-stale.mjs',
        rule: 'stale-ledger-spread',
        text: "export async function bad(r, id, ledger) {\n  await updateTaskLedger(r, id, (cur) => ({ ...(cur ?? ledger), ...ledger }))\n}\n",
      },
      {
        file: 'kit/skills/dev-flow/scripts/fake-stale-async.mjs',
        rule: 'stale-ledger-spread',
        text: "export async function bad(r, id, ledger) {\n  await updateTaskLedger(r, id, async (cur) => ({ ...(cur ?? ledger), ...ledger }))\n}\n",
      },
      {
        file: 'kit/skills/lib/fake-pid.mjs',
        rule: 'naked-pid-temp',
        text: "export function bad(p) {\n  const tmp = `${p}.tmp-${process.pid}`\n  return tmp\n}\n",
      },
      {
        file: 'kit/skills/lib/fake-exclude.mjs',
        rule: 'dual-exclude-writer',
        text: "import { join } from 'node:path'\nexport function bad(g) {\n  writeFileSync(join(g, 'info', 'exclude'), '.worktrees/\\n')\n}\n",
      },
    ]
    for (const sample of posSamples) {
      const hits = scanConcurrencyViolations([{ file: sample.file, text: sample.text }])
      if (!hits.some((h) => h.rule === sample.rule)) {
        return `静态并发门禁未捕获 ${sample.rule}：hits=${JSON.stringify(hits)}`
      }
    }
    const negSamples = [
      {
        file: 'kit/skills/lib/good-locked.mjs',
        text: "export function ok(gitDir) {\n  const p = verificationEvidencePath(gitDir, 't1')\n  withFileLockSync(`${p}.lock`, () => { writeJsonAtomic(p, { ok: true }) })\n}\n",
      },
      {
        file: 'kit/skills/dev-flow/scripts/good-patch.mjs',
        text: "export async function ok(r, id) {\n  await updateTaskLedger(r, id, (cur) => ({ ...cur, status: 'verified' }))\n}\n",
      },
      {
        file: 'kit/skills/dev-verify-tools/scripts/good-scratch.mjs',
        text: "export function ok(scratchDir) {\n  const draftAbs = join(scratchDir, 'probe-a.mjs')\n  writeFileSync(draftAbs, 'console.log(1)\\n')\n}\n",
      },
      {
        file: 'kit/skills/lib/good-comment.mjs',
        text: "// writeJsonAtomic(verificationEvidencePath(g, 't1'), {})\n// `${p}.tmp-${process.pid}`\nexport const x = 1\n",
      },
    ]
    const negHits = scanConcurrencyViolations(negSamples)
    if (negHits.length > 0) return `静态并发门禁误报合法样本：${JSON.stringify(negHits)}`
    return true
  }])

  cases.push(['S5-C6 零子进程 DIRC 20B blob SHA1 字节等价 + 0 git spawn + 脏/sha256 安全回退', async () => {
    const dir = tmpProject({
      'src/a.mjs': 'export const a = 1\n',
      'src/b.mjs': 'import { a } from "./a.mjs"\nexport const b = a + 1\n',
    })
    gitInit(dir, { branch: 'main', name: 'dev', email: 'dev@c6.test' })
    try {
      const fastMap = readGitIndexEntriesFast(dir)
      if (!fastMap || fastMap.size < 2) return `readGitIndexEntriesFast 失败：size=${fastMap?.size}`
      const lsOut = gitSync(dir, ['ls-files', '-s', '-z'], { encoding: 'utf8' }).stdout
      const cliMap = new Map()
      for (const tok of lsOut.split('\0').filter(Boolean)) {
        const tab = tok.indexOf('\t')
        const sha = tok.slice(0, tab).trim().split(/\s+/)[1]
        cliMap.set(tok.slice(tab + 1), sha)
      }
      if (fastMap.size !== cliMap.size) return `DIRC 条目数不等：fast=${fastMap.size} cli=${cliMap.size}`
      for (const [k, v] of cliMap.entries()) {
        if (fastMap.get(k) !== v) return `DIRC blob SHA1 不一致 (${k})：fast=${fastMap.get(k)} cli=${v}`
      }
      const statRes = analyzeRepoStaticSync(dir, { includeGitChurn: false })
      if (!Array.isArray(statRes?.nodes) || statRes.nodes.length < 2) return `analyzeRepoStaticSync 结果异常：${JSON.stringify(statRes?.nodes?.length)}`
      // 跨平台 racy/stat 陈旧回归：清空 .git/index stat 字节（ctime/mtime/dev/ino/uid/gid/size）后仅改单文件，必须精确 hits=N-1, misses=1
      const run1 = await analyzeRepoStatic(dir, { includeGitChurn: false })
      const totalNodes = run1.nodes.length
      const idxPath = join(dir, '.git', 'index')
      const idxBuf = Buffer.from(readFileSync(idxPath))
      const entryCount = idxBuf.readUInt32BE(8)
      let off = 12
      for (let i = 0; i < entryCount; i += 1) {
        idxBuf.fill(0, off, off + 24)
        idxBuf.fill(0, off + 28, off + 40)
        const nul = idxBuf.indexOf(0, off + 62)
        off += ((nul - off + 1) + 7) & ~7
      }
      const body = idxBuf.subarray(0, idxBuf.length - 20)
      writeFileSync(idxPath, Buffer.concat([body, createHash('sha1').update(body).digest()]))
      writeFileSync(join(dir, 'src/a.mjs'), 'export const a = 42\nexport const extra = 1\n', 'utf8')
      const run2 = await analyzeRepoStatic(dir, { includeGitChurn: false })
      if (run2.cacheStats.hits !== totalNodes - 1 || run2.cacheStats.misses !== 1) {
        return `清空 index stat 后改单文件触发误全量失效 (async)：${JSON.stringify(run2.cacheStats)}`
      }
      writeFileSync(join(dir, 'src/a.mjs'), 'export const a = 43\nexport const extra = 2\n', 'utf8')
      const run2Sync = analyzeRepoStaticSync(dir, { includeGitChurn: false })
      if (run2Sync.cacheStats.hits !== totalNodes - 1 || run2Sync.cacheStats.misses !== 1) {
        return `清空 index stat 后改单文件触发误全量失效 (sync)：${JSON.stringify(run2Sync.cacheStats)}`
      }
      // 独立调用 fixtures.mjs --fixture-files（不带 --only）必须只运行目标文件，不得退化为 688 全量池
      const ffRes = await runAbsAsync('scripts/dev/fixtures.mjs', ['--fixture-files', 'fixtures-repo-alignment.mjs'])
      if (ffRes.status !== 0 || /隔离子进程动态并发/.test(ffRes.stdout) || !/行为断言：\d+ 项通过，0 项失败/.test(ffRes.stdout)) {
        return `独立 --fixture-files 绕过过滤或失败：status=${ffRes.status} out=${ffRes.stdout} err=${ffRes.stderr}`
      }
      const mCnt = /行为断言：(\d+) 项通过/.exec(ffRes.stdout)
      if (!mCnt || Number(mCnt[1]) >= 20) {
        return `独立 --fixture-files 疑似跑了全量池：count=${mCnt?.[1]} out=${ffRes.stdout}`
      }
      // 反面：sha256 或 reftable 必须安全返回 null
      if (readGitIndexEntriesFast(dir, { isSha256: true }) !== null) return 'isSha256=true 时未返回 null 回退'
      mkdirSync(join(dir, '.git', 'reftable'), { recursive: true })
      if (readGitIndexEntriesFast(dir) !== null) return 'reftable 仓未返回 null 回退'
      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['S5-C7 宿主实证产物通道（flow verify + review-pack --include-diff 零死锁 + PF_ARTIFACT= + 反向拦截）', async () => {
    const dir = tmpProject({
      '.gitignore': '.worktrees/\n',
      'AGENTS.md': '# c7-host\n\n```yaml\nquick-test: none\nfull-test: none\nsmoke-verify:\nmerge-gate: none\n```\n',
      'src/app.mjs': 'export const app = 1\n',
      'shots/screen.png': 'fake-png-content-bytes\n',
      'shots/empty.png': '',
    })
    gitInit(dir, { branch: 'main', name: 'alice', email: 'alice@c7.test' })
    try {
      const roots = await resolveRepoRoots(dir)
      const st = await handleStart({ task: 'c7-art', case: '2', slug: 'c7-art', implementer: 'alice', 'no-issue': true, reason: 'C7 宿主实证产物通道双向验证' }, roots)
      if (st.exitCode !== 0) return `start 失败：${st.exitCode}`
      await seedExploredFor(dir, 'c7-art')
      const implAbs = join(dir, '.worktrees', 'impl-c7-art')
      writeFileSync(join(implAbs, 'src/app.mjs'), 'export const app = 2\n', 'utf8')
      gitCommitFast(implAbs, 'feat: update app')

      // 反面 1：空文件、无产物或水话证据不得放行（含单源判据直测）
      if (isHostArtifactSmokeVerified({ artifactRecords: [], e2eEvidence: '渲染首页并核对核心按钮交互正常输出 exit=0' })) {
        return 'isHostArtifactSmokeVerified 竟放行空产物列表'
      }
      const badEmpty = await handleVerify({
        task: 'c7-art', mode: 'smoke', artifact: ['shots/empty.png'], 'e2e-evidence': '渲染首页并核对核心按钮交互正常输出 exit=0',
      }, roots)
      if (badEmpty.exitCode === 0) return '0 字节产物竟绕过 smoke-verify 未配置阻断'
      const badNoArt = await handleVerify({
        task: 'c7-art', mode: 'smoke', 'e2e-evidence': '渲染首页并核对核心按钮交互正常输出 exit=0',
      }, roots)
      if (badNoArt.exitCode === 0) return '缺少真实非空产物竟绕过 smoke-verify 未配置阻断'
      const badShallow = await handleVerify({
        task: 'c7-art', mode: 'smoke', artifact: ['shots/screen.png'], 'e2e-evidence': 'ok',
      }, roots)
      if (badShallow.exitCode === 0) return '水话 e2e-evidence 竟绕过 smoke-verify 未配置阻断'

      // 正面：先验证无前置 flow verify 时 review-pack check-empirical 凭非空产物 + 实质观察即可闭环 --include-diff
      const pack0 = await runAbsAsync('kit/skills/dev-review/scripts/review-pack.mjs', ['--task', 'c7-art', '--round', '1', '--worktree', implAbs], { cwd: dir })
      if (pack0.status !== 0) return `review-pack 基线失败：${pack0.stderr}`
      const emp = await runAbsAsync('kit/skills/dev-review/scripts/review-pack.mjs', [
        'check-empirical', '--task', 'c7-art', '--round', '1', '--worktree', implAbs,
        '--artifact', 'shots/screen.png', '--e2e-evidence', '审查侧复核 shots/screen.png 页面渲染与主按钮交互状态全部正常', '--json',
      ], { cwd: dir })
      if (emp.status !== 0) return `C7 review-pack check-empirical 失败：${emp.status} ${emp.stderr} ${emp.stdout}`
      const empJson = JSON.parse(emp.stdout)
      if (!empJson?.empiricalGate?.readyForDiff) return `C7 check-empirical 后 empiricalGate 未就绪：${JSON.stringify(empJson?.empiricalGate?.missingSteps)}`
      const inc = await runAbsAsync('kit/skills/dev-review/scripts/review-pack.mjs', ['--task', 'c7-art', '--round', '1', '--worktree', implAbs, '--include-diff'], { cwd: dir })
      if (inc.status !== 0) return `C7 review-pack --include-diff 发生自死锁：${inc.status} ${inc.stderr}`

      // 正面：真实非空产物 + 实质观察通过 flow verify --mode smoke
      const okVerify = await handleVerify({
        task: 'c7-art', mode: 'smoke', artifact: ['shots/screen.png'],
        'e2e-evidence': '宿主无头渲染 shots/screen.png，核验 app=2 页面主流程与按钮状态正常',
      }, roots)
      if (okVerify.exitCode !== 0) return `C7 合法宿主产物 smoke verify 失败：exit=${okVerify.exitCode}`
      const ev = readVerificationEvidence(roots.gitDir, 'c7-art')
      if (!ev?.smokeVerifiedOnHead || ev?.gates?.smoke?.cmd !== 'host-artifact-verified') {
        return `C7 evidence 未写入 host-artifact-verified：${JSON.stringify(ev?.gates?.smoke)}`
      }

      // PF_ARTIFACT= 约定正反双向验证
      const parsedArts = extractPfArtifactsFromStdout(
        'hello\nPF_ARTIFACT=shots/screen.png\nPF_ARTIFACT=shots/empty.png\nPF_ARTIFACT=shots/missing.png\nPF_ARTIFACT=shots\nPF_ARTIFACT=shots/screen.png\n',
        dir,
      )
      if (parsedArts.length !== 1 || !parsedArts[0].endsWith('/shots/screen.png')) {
        return `PF_ARTIFACT= 过滤异常：${JSON.stringify(parsedArts)}`
      }
      return true
    } finally { rmTree(dir) }
  }])

  cases.push(['S5-C8 + 单源原则：注释导入不误判、4 反引号嵌套围栏、AGENTS.md 动态透传子代理交接包', async () => {
    const dir = tmpProject({
      'AGENTS.md': '<!-- project-forge: begin 行事总纲 -->\n## 行事总纲与决策准则\n\n- **先例与反证研究**：非平凡架构先查成熟开源先例与反证优先。\n<!-- project-forge: end 行事总纲 -->\n',
      'src/real.mjs': 'export const r = 1\n',
      'src/ghost.mjs': 'export const g = 2\n',
      'src/main.mjs': '// import { g } from "./ghost.mjs"\n/* import "./ghost.mjs" */\nimport { r } from "./real.mjs"\nexport const m = r\n',
    })
    gitInit(dir, { branch: 'main' })
    try {
      const nb = await buildModuleNeighbors(dir, ['src/main.mjs'])
      const outFiles = nb.outgoing.map((x) => x.file)
      if (!outFiles.includes('src/real.mjs') || outFiles.includes('src/ghost.mjs')) {
        return `buildModuleNeighbors 注释导入误判：${JSON.stringify(outFiles)}`
      }
      const nestedMd = '````md\n```js\n- [ ] C99: fake inside 4-backtick fence\n```\n待拍板: fake\n````\n\n- [ ] C1: real criterion\n'
      const crits = extractCriteriaFromBodyText(nestedMd)
      if (crits.length !== 1 || crits[0].id !== 'C1') return `plan-sync 4 反引号围栏穿透：${JSON.stringify(crits)}`
      const decs = analyzePendingDecisions(nestedMd)
      if ((decs.unresolved ?? []).length !== 0) return `pending-decisions 4 反引号围栏穿透：${JSON.stringify(decs.unresolved)}`
      const subErrs = checkCoreSubstantiveness('## 目标\n\n实现模块 `src/main.mjs` 的零误判围栏解析。\n\n````md\n```txt\n## 本期不做\nTBD\n```\n````\n', 'spec')
      if (subErrs.length !== 0) {
        return `doc-substantive 误判 4 反引号嵌套围栏：${JSON.stringify(subErrs)}`
      }
      const ho = buildHandoff({ mainRoot: dir, ledger: { taskId: 't-p', slug: 't-p' }, ownerRole: 'implementer' })
      if (!ho.prompt.includes('先例与反证研究')) {
        return `handoff 未从 AGENTS.md 单源动态透传高维原则：\n${ho.prompt.slice(0, 600)}`
      }
      const orient = buildSessionOrientation(dir)
      if (!orient.text.includes('先例与反证研究') || !(orient.principleLines ?? []).some((l) => l.includes('先例与反证研究'))) {
        return `session-orient 未从 AGENTS.md 单源动态透传高维原则：\n${orient.text.slice(0, 600)}`
      }
      return true
    } finally { rmTree(dir) }
  }])
}
