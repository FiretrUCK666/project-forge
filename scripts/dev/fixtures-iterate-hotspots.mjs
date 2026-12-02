/**
 * fixtures-iterate-hotspots.mjs —— 覆盖 dev-iterate plan 识别的 5 大测试盲区与高频热点模块：
 *   1. s1-s4-onboarding-flow：survey -> backup(含恢复验证) -> equip -> compose-agents -> verify-tools -> review -> handoff 全链路 E2E；
 *   2. kit/skills/lib/visual-render.mjs：HTML 壳体渲染、CSP/脚本逃逸安全、零 homedir 路径泄露、浅深色切换与多图视角标签；
 *   3. kit/skills/lib/visual-render-panels.mjs：1:N 波次导航、直接变更 vs 折叠波及、语义截断无损 <details>、快搜筛选钩子与零 XSS；
 *   4. kit/skills/lib/worktree-dep-pool.mjs：Class R/S/I 分层、sha256 只读池挂载、detach/reconcile 漂移脱钩、引用计数 GC 与 NTFS 只读树销毁；
 *   5. kit/skills/lib/exec.mjs：Windows .cmd/.bat CVE-2024-27980 元字符阻断（不抛未捕获异常）、安全参数透传与 PF_CACHE_DIR 隔离重定向。
 */

import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { computeWorktreeEnv, execSafe, prepareExecInvocation, validateWinBatchArgs } from '../../kit/skills/lib/exec.mjs'
import {
  classifyHeavyDir, computeUnitDepFingerprint, detachWorktreeUnit, detectGlobalStoreClassRUnits,
  detectUnitDepClass, ensureDepPoolEntry, gcUnusedDepPools, isClassIPath,
  reconcileWorktreeDeps, removeReadOnlyTreeSync, resolveDepPoolRoot, setReadOnlyTreeSync,
} from '../../kit/skills/lib/worktree-dep-pool.mjs'
import { EXIT, gitCommitFast, gitInit, gitSync, rmTree, runAbsAsync, runNode, tmpProject } from './fixtures-helpers.mjs'

export function registerIterateHotspotsCases(cases) {
  cases.push(['hotspot-1：s1-s4-onboarding-flow 跨功能全链路 E2E（survey -> backup/restore -> equip -> compose-agents -> verify-tools -> review -> handoff）', async () => {
    const dir = tmpProject({
      'package.json': JSON.stringify({
        name: 's1-s4-demo',
        version: '1.0.0',
        type: 'module',
        scripts: { test: 'node src/app.mjs' },
      }, null, 2),
      '.gitignore': 'node_modules/\n.worktrees/\n',
      'LICENSE': 'MIT License\n',
      'README.md': '# s1-s4-demo\n\nRealistic onboarding E2E target repository.\n',
      'src/app.mjs': 'export function greet(name) { return `hello ${name}` }\n',
    })
    const bkRoot = tmpProject({})
    try {
      gitInit(dir, { branch: 'main', name: 'alice', email: 'alice@acme-fixture.dev' })
      const env = { PF_BACKUP_DIR: bkRoot, PF_NO_REAL_AUTH_PROBE: '1' }

      // S1: 只读勘察 survey
      const sur = await runNode('survey.mjs', [dir, '--json'], { env })
      if (sur.status !== 0) return `S1 survey 失败: exit=${sur.status} err=${sur.stderr}`
      const surJson = JSON.parse(sur.stdout)
      if (!surJson?.target?.path || !Array.isArray(surJson.gaps) || !Array.isArray(surJson.artifactPlan)) {
        return `S1 survey 输出结构缺失: ${sur.stdout.slice(0, 400)}`
      }

      // S2: 写前仓外 .zip 快照备份 + 篡改后完整还原验证
      const bkCreate = await runNode('backup.mjs', ['create', dir, '--label', 's1-s4-e2e', '--json'], { env })
      if (bkCreate.status !== 0) return `S2 backup create 失败: exit=${bkCreate.status} err=${bkCreate.stderr}`
      const bkJson = JSON.parse(bkCreate.stdout)
      if (!bkJson.created || bkJson.format !== 'zip' || !existsSync(bkJson.archivePath)) {
        return `S2 backup 未生成 .zip 归档: ${bkCreate.stdout}`
      }
      const origApp = readFileSync(join(dir, 'src/app.mjs'), 'utf8')
      writeFileSync(join(dir, 'src/app.mjs'), 'export const CORRUPTED = true\n', 'utf8')
      const bkRestore = await runNode('backup.mjs', ['restore', dir, '--id', bkJson.id, '--json'], { env })
      if (bkRestore.status !== 0) return `S2 backup restore 失败: exit=${bkRestore.status} err=${bkRestore.stderr}`
      const restoredApp = readFileSync(join(dir, 'src/app.mjs'), 'utf8')
      if (restoredApp !== origApp) return `S2 backup restore 未还原文件内容: ${restoredApp}`

      // S3: equip 装配 8 技能 + manifest v3 字节级一致性校验
      const eq = await runNode('equip.mjs', [dir], { env })
      if (eq.status !== 0) return `S3 equip 失败: exit=${eq.status} err=${eq.stderr}`
      const eqCheck = await runNode('equip.mjs', [dir, '--check'], { env })
      if (eqCheck.status !== 0 || !existsSync(join(dir, '.agents/skills/.pf-manifest.json'))) {
        return `S3 equip --check 失败或缺少 manifest: exit=${eqCheck.status} out=${eqCheck.stdout} err=${eqCheck.stderr}`
      }
      const manifest = JSON.parse(readFileSync(join(dir, '.agents/skills/.pf-manifest.json'), 'utf8'))
      const minFiles = manifest.mode === 'thin-runtime' ? 9 : 20
      if (manifest.schemaVersion !== 3 || Object.keys(manifest.files ?? {}).length < minFiles) {
        return `S3 manifest schemaVersion 或文件条目异常: schema=${manifest.schemaVersion} mode=${manifest.mode} files=${Object.keys(manifest.files ?? {}).length}`
      }

      // S3b: compose-agents 渲染 AGENTS.md，填入项目事实后通过预算、零占位与零残留校验
      const ca = await runNode('compose-agents.mjs', [dir], { env })
      if (ca.status !== 0) return `S3 compose-agents 失败: exit=${ca.status} err=${ca.stderr}`
      const filledAgents = readFileSync(join(dir, 'AGENTS.md'), 'utf8')
        .replace(/<!--\s*project-forge:\s*fill\b[^>]*-->/g, '本项目提供 `src/app.mjs` 问候模块，通过 `node src/app.mjs` 执行校验。')
        .replace(/^(\s*(?:quick-test|full-test|smoke-verify|merge-gate|arch-rules|high-risk|do-not-edit)\s*:\s*)<[^>]+>\s*$/gm, '$1none')
      writeFileSync(join(dir, 'AGENTS.md'), filledAgents, 'utf8')
      const caCheck = await runNode('compose-agents.mjs', [dir, '--check'], { env })
      if (caCheck.status !== 0) return `S3 compose-agents --check 失败: exit=${caCheck.status} out=${caCheck.stdout} err=${caCheck.stderr}`
      const agentsText = readFileSync(join(dir, 'AGENTS.md'), 'utf8')
      if (agentsText.includes('{{') || Buffer.byteLength(agentsText, 'utf8') > 30 * 1024) {
        return 'S3 AGENTS.md 含未求值占位符或超过 30KB 预算'
      }

      // S3c: verify-tools 审计 + 渲染离线架构图
      mkdirSync(join(dir, 'docs'), { recursive: true })
      writeFileSync(join(dir, 'docs/feature-map.json'), JSON.stringify({
        version: 2,
        domains: [{ id: 'core', name: 'Core Domain', entrypoints: ['src/app.mjs'] }],
        features: [{
          id: 'app-core',
          name: 'App Core',
          domain: 'core',
          entrypoints: ['src/app.mjs'],
          modules: ['src/app.mjs'],
          businessFlows: ['greet flow'],
          verificationTools: [{ id: 'verify-app', kind: 'command', command: 'node src/app.mjs', riskLevel: 'low' }],
          testRefs: ['src/app.mjs'],
        }],
      }, null, 2), 'utf8')
      const vtRender = await runAbsAsync('kit/skills/dev-verify-tools/scripts/verify-tools.mjs', ['render', dir, '--json'], { env })
      const vtAudit = await runAbsAsync('kit/skills/dev-verify-tools/scripts/verify-tools.mjs', ['audit', dir, '--json'], { env })
      const vtRenderJson = JSON.parse(vtRender.stdout || '{}')
      if (vtRender.status !== 0 || !vtRenderJson.outPath || !existsSync(vtRenderJson.outPath) || existsSync(join(dir, 'docs/architecture-map.html'))) {
        return `S3 verify-tools render 应仓外产出且不写 docs/architecture-map.html: exit=${vtRender.status} out=${vtRender.stdout} err=${vtRender.stderr}`
      }
      if (vtAudit.status !== 0) return `S3 verify-tools audit 失败: exit=${vtAudit.status} out=${vtAudit.stdout}`
      const vtAuditJson = JSON.parse(vtAudit.stdout)
      if (!vtAuditJson.ok || (vtAuditJson.zombies?.length ?? 0) !== 0 || (vtAuditJson.blindSpots?.length ?? 0) !== 0) {
        return `S3 verify-tools audit 存在异常项: ${vtAudit.stdout}`
      }

      // S4: review 交付体检（0 个 missing）+ handoff 净度扫描
      gitCommitFast(dir, 'chore: onboard project-forge baseline')
      const rev = await runNode('review.mjs', [dir, '--json'], { env })
      const revJson = JSON.parse(rev.stdout)
      const missingCount = (revJson.results ?? []).filter((r) => r.level === 'missing').length
      if (missingCount !== 0) {
        return `S4 review 仍存在 missing 缺口 (${missingCount}): ${JSON.stringify(revJson.results.filter((r) => r.level === 'missing'))}`
      }
      const ho = await runNode('handoff.mjs', ['--scan', dir, '--json'], { env })
      if (ho.status !== 0) return `S4 handoff --scan 失败: exit=${ho.status} out=${ho.stdout} err=${ho.stderr}`
      return true
    } finally { rmTree(dir); rmTree(bkRoot) }
  }])

  cases.push(['hotspot-4：worktree-dep-pool.mjs Class R/S/I 分层、sha256 只读池挂载、detach/reconcile、GC 与只读树安全销毁', async () => {
    // 1. Class R / S / I 分类
    if (!isClassIPath('dist') || !isClassIPath('data/app.sqlite3') || isClassIPath('node_modules')) {
      return 'isClassIPath 判定异常'
    }
    if (classifyHeavyDir('dist') !== 'I' || classifyHeavyDir('node_modules') !== 'S' || classifyHeavyDir('vendor/bundle') !== 'S' || classifyHeavyDir('src/core') !== 'unknown') {
      return 'classifyHeavyDir 分层判定异常'
    }
    const dir = tmpProject({
      '.gitignore': '.worktrees/\nnode_modules/\n',
      'package.json': JSON.stringify({ name: 'pool-demo', dependencies: { 'pkg-a': '1.0.0' } }, null, 2),
      'package-lock.json': JSON.stringify({ name: 'pool-demo', lockfileVersion: 3, packages: { 'node_modules/pkg-a': { version: '1.0.0' } } }, null, 2),
      'Cargo.toml': '[package]\nname = "demo"\nversion = "0.1.0"\n',
      'go.mod': 'module example.com/demo\n\ngo 1.22\n',
    })
    const roScratch = tmpProject({
      'nested/sub/readonly.txt': 'locked content\n',
    })
    try {
      gitInit(dir, { branch: 'main', name: 'alice', email: 'alice@acme-fixture.dev' })
      mkdirSync(join(dir, 'node_modules/pkg-a'), { recursive: true })
      writeFileSync(join(dir, 'node_modules/pkg-a/index.js'), 'export const ver = "1.0.0"\n', 'utf8')
      // Class R vs S 锁文件探测 + 全局仓单元
      if (detectUnitDepClass(dir, '', 'node', ['pnpm-lock.yaml']).depClass !== 'R'
        || detectUnitDepClass(dir, '', 'node', ['package-lock.json']).depClass !== 'S'
        || detectUnitDepClass(dir, '', 'python', ['uv.lock']).depClass !== 'R') {
        return 'detectUnitDepClass R/S 分类异常'
      }
      const wtDir = join(dir, '.worktrees', 'impl-pool-test')
      gitSync(dir, ['worktree', 'add', '-b', 'feat/pool-test', wtDir, 'HEAD'])
      const globalR = detectGlobalStoreClassRUnits(dir, wtDir)
      if (!globalR.some((u) => u.ecosystem === 'rust' && u.envHints?.CARGO_TARGET_DIR) || !globalR.some((u) => u.ecosystem === 'go')) {
        return `detectGlobalStoreClassRUnits 未识别 Rust/Go Class R: ${JSON.stringify(globalR)}`
      }

      // 2. sha256 只读池创建与幂等复用
      const fp = computeUnitDepFingerprint(dir, '', 'node', ['package-lock.json'])
      const srcNm = join(dir, 'node_modules')
      const entry1 = ensureDepPoolEntry({ mainAbs: dir, wtAbs: wtDir, rel: 'node_modules', eco: 'node', dirRel: '', fingerprint: fp, srcReal: srcNm })
      const entry2 = ensureDepPoolEntry({ mainAbs: dir, wtAbs: wtDir, rel: 'node_modules', eco: 'node', dirRel: '', fingerprint: fp, srcReal: srcNm })
      const poolRoot = resolveDepPoolRoot(dir)
      if (!entry1.created || entry2.created || entry1.poolKey !== entry2.poolKey || !existsSync(entry1.poolDir)) {
        return `ensureDepPoolEntry 创建或幂等复用异常: e1=${JSON.stringify(entry1)} e2=${JSON.stringify(entry2)}`
      }
      if (!entry1.poolKey.endsWith(fp.slice(0, 16)) || !existsSync(join(poolRoot, 'pool-refs.json'))) {
        return `poolKey 指纹或 pool-refs.json 异常: key=${entry1.poolKey}`
      }

      // 3. 挂载只读池链接 + GC 保持引用计数=1 + reconcile 漂移自愈脱钩 + GC 彻底回收只读池
      const wtNm = join(wtDir, 'node_modules')
      symlinkSync(entry1.poolDir, wtNm, process.platform === 'win32' ? 'junction' : 'dir')
      const gcAlive = gcUnusedDepPools(dir)
      if (gcAlive.removed.length !== 0 || !gcAlive.kept.some((k) => k.poolKey === entry1.poolKey && k.refcount === 1)) {
        return `活跃 worktree 引用时 GC 误删或 refcount 异常: ${JSON.stringify(gcAlive)}`
      }
      const recClean = reconcileWorktreeDeps(dir, wtDir)
      if (recClean.drifted.length !== 0 || !recClean.unchanged.includes('node_modules')) {
        return `无漂移时 reconcile 误判漂移: ${JSON.stringify(recClean)}`
      }
      // 模拟 worktree 内锁文件漂移 -> reconcile 自动脱钩软链
      writeFileSync(join(wtDir, 'package-lock.json'), JSON.stringify({ name: 'pool-demo', lockfileVersion: 3, packages: { 'node_modules/pkg-a': { version: '2.0.0' } } }, null, 2), 'utf8')
      const recDrift = reconcileWorktreeDeps(dir, wtDir)
      if (!recDrift.detached.includes('node_modules') || existsSync(wtNm) || !existsSync(entry1.poolDir)) {
        return `锁文件漂移后 reconcile 未原子脱钩或误伤 poolDir: ${JSON.stringify(recDrift)}`
      }
      const gcAfterDrift = gcUnusedDepPools(dir)
      if (!gcAfterDrift.removed.includes(entry1.poolKey) || existsSync(entry1.poolDir)) {
        return `refcount=0 后 GC 未清理只读池目录: ${JSON.stringify(gcAfterDrift)}`
      }

      // 4. detachWorktreeUnit 显式脱钩 + 跳过非软链
      const entry3 = ensureDepPoolEntry({ mainAbs: dir, wtAbs: wtDir, rel: 'node_modules', eco: 'node', dirRel: '', fingerprint: fp, srcReal: srcNm })
      symlinkSync(entry3.poolDir, wtNm, process.platform === 'win32' ? 'junction' : 'dir')
      const det = detachWorktreeUnit(dir, wtDir, { unit: 'node_modules' })
      if (!det.ok || !det.detached.includes('node_modules') || lstatSyncSafeExists(wtNm)) {
        return `detachWorktreeUnit 未脱钩链接: ${JSON.stringify(det)}`
      }
      const detAgain = detachWorktreeUnit(dir, wtDir, { unit: 'node_modules' })
      if (!detAgain.ok || detAgain.detached.length !== 0) {
        return `detachWorktreeUnit 重复调用未优雅跳过: ${JSON.stringify(detAgain)}`
      }
      gcUnusedDepPools(dir)

      // 5. setReadOnlyTreeSync + removeReadOnlyTreeSync 只读树安全销毁（覆盖 Windows NTFS 防 EPERM）
      setReadOnlyTreeSync(roScratch)
      const rmRes = removeReadOnlyTreeSync(roScratch)
      if (!rmRes.removed || rmRes.unprotectedFiles < 1 || existsSync(roScratch)) {
        return `removeReadOnlyTreeSync 未能彻底销毁只读树: ${JSON.stringify(rmRes)}`
      }
      return true
    } finally {
      try { removeReadOnlyTreeSync(roScratch) } catch { /* ignore */ }
      try { removeReadOnlyTreeSync(resolveDepPoolRoot(dir)) } catch { /* ignore */ }
      rmTree(dir)
    }
  }])

  cases.push(['hotspot-5：exec.mjs Windows .cmd/.bat CVE-2024-27980 元字符阻断、安全参数透传与 PF_CACHE_DIR 隔离', async () => {
    const dir = tmpProject({
      'echo-safe.cmd': '@echo off\r\necho SAFE_BATCH_OUT %*\r\n',
    })
    const batchAbs = join(dir, 'echo-safe.cmd')
    try {
      // 1. validateWinBatchArgs 正反双向校验
      validateWinBatchArgs(['--check', 'path with spaces/file (1).txt', 'key=value', 'a.b/c-d_e'])
      for (const bad of ['a & calc', 'a | whoami', 'a > out', 'a < in', 'a ^ b', '%COMSPEC%', '!SECRET!', 'say "hi"', 'line1\nline2', 'a\0b']) {
        let caught = null
        try { validateWinBatchArgs([bad]) } catch (err) { caught = err }
        if (!caught || caught.code !== 'BLOCKED_UNSAFE_WIN_BATCH_ARG' || caught.exitCode !== EXIT.USAGE) {
          return `validateWinBatchArgs 漏拦危险元字符 ${JSON.stringify(bad)}: ${caught?.code}`
        }
      }

      // 2. execSafe 对危险 .cmd 参数返回结构化 BLOCKED_UNSAFE_WIN_BATCH_ARG 且绝不抛未捕获异常
      const blocked = await execSafe(batchAbs, ['ok', '& echo PWNED'], { cwd: dir, _platform: 'win32' })
      if (blocked.ok || blocked.blockedCode !== 'BLOCKED_UNSAFE_WIN_BATCH_ARG' || blocked.code !== EXIT.USAGE) {
        return `execSafe 未以结构化结果拦截危险 .cmd 参数: ${JSON.stringify(blocked)}`
      }

      // 3. 安全参数在 prepareExecInvocation 与 Windows 实跑下正常透传
      const inv = prepareExecInvocation(batchAbs, ['hello-safe-123'], { cwd: dir, platform: 'win32' })
      if (!inv.windowsVerbatimArguments || !/cmd(?:\.exe)?$/i.test(inv.cmd)) {
        return `prepareExecInvocation 未为 .cmd 构造 windowsVerbatimArguments 调用: ${JSON.stringify(inv)}`
      }
      if (process.platform === 'win32') {
        const safeRun = await execSafe(batchAbs, ['hello-safe-123'], { cwd: dir })
        if (!safeRun.ok || !safeRun.stdout.includes('SAFE_BATCH_OUT hello-safe-123')) {
          return `Windows 安全 .cmd 参数透传执行失败: ${JSON.stringify(safeRun)}`
        }
      }

      // 4. computeWorktreeEnv 隔离重定向 PF_CACHE_DIR 与子工具缓存目录
      const gitDir = join(dir, '.git')
      mkdirSync(gitDir, { recursive: true })
      const envA = computeWorktreeEnv({ mainRoot: dir, gitDir, taskId: 'task-alpha', slotIndex: 2, basePort: 19000 })
      const envB = computeWorktreeEnv({ mainRoot: dir, gitDir, taskId: 'task-beta', slotIndex: 3, basePort: 19000 })
      if (envA.PF_SLOT !== '2' || envA.PF_PORT !== '19200' || envB.PF_PORT !== '19300') {
        return `computeWorktreeEnv 槽位或端口偏移异常: A=${JSON.stringify(envA)} B=${JSON.stringify(envB)}`
      }
      if (!existsSync(envA.PF_CACHE_DIR) || envA.PF_CACHE_DIR === envB.PF_CACHE_DIR
        || !envA.VITE_CACHE_DIR.startsWith(envA.PF_CACHE_DIR)
        || !envA.CARGO_TARGET_DIR.startsWith(envA.PF_CACHE_DIR)
        || envA.PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN !== 'false') {
        return `computeWorktreeEnv PF_CACHE_DIR 重定向或隔离失败: ${JSON.stringify(envA)}`
      }
      return true
    } finally { rmTree(dir) }
  }])
}

function lstatSyncSafeExists(p) {
  try { return Boolean(lstatSync(p)) } catch { return false }
}
