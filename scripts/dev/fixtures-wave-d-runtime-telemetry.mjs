/**
 * fixtures-wave-d-runtime-telemetry.mjs —— Wave D（C1–C5）正反双向行为断言：
 *   - C1：3 级外部锁版本运行时（vendored -> PF_RUNTIME_DIR -> 全局缓存）+ SHA-256 离线 fail-closed + 自举/外部仓分轨
 *   - C2：多语 SCC=0（observe|ratchet|strict）、遥测压缩 Diff 提案 + rejected-findings.json、多 CI 模板、白名单偏好与 release-prep 适配
 *   - C3：CommandSpec 替代旧警察自检 + 离线 Eval 回归
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { EXIT, SKILL_ROOT, gitInit, gitSync, rmTree, runAbsAsync, runNode, tmpProject, trackTempDir } from './fixtures-helpers.mjs'

function removeSymlinkSafe(linkPath) {
  if (!linkPath) return
  if (process.platform === 'win32') {
    try { rmdirSync(linkPath); return } catch { /* fall through */ }
  }
  try { unlinkSync(linkPath) } catch { /* ignore */ }
}

function runDirectNode(scriptAbs, args, { cwd, env } = {}) {
  return spawnSync(process.execPath, [scriptAbs, ...args], { cwd, env, encoding: 'utf8', windowsHide: true, timeout: 30000 })
}

function countDirLines(rootDir, relFiles) {
  let total = 0
  for (const rel of relFiles) {
    const abs = join(rootDir, rel)
    if (!existsSync(abs)) continue
    const txt = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n')
    total += txt.split('\n').length
  }
  return total
}

export function registerWaveDRuntimeTelemetryCases(cases) {
  // ── C1-1: 3 级外部锁版本运行时 + SHA-256 校验 + 离线 EXIT.FACT ────────────
  cases.push(['[WaveD-C1-1] 外部仓默认 thin-runtime（~150-300L）、3 级运行时解析与 SHA-256 篡改/缺失离线 EXIT.FACT', async () => {
    const fakeHome = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-wd-home-')))
    const dir = tmpProject({
      'package.json': '{"name":"wd-thin","version":"1.0.0","type":"module"}\n',
      'README.md': '# wd-thin\n\nExternal thin-runtime test repo.\n',
      'src/app.mjs': 'export const ok = true\n',
    })
    gitInit(dir, { branch: 'main' })
    const isoEnv = { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome, PF_RUNTIME_DIR: '', PF_RUNTIME_CACHE_DIR: '' }
    try {
      // 1. 外部目标仓默认 thin-runtime
      const eqRes = await runNode('equip.mjs', [dir, '--no-backup'], { env: isoEnv })
      if (eqRes.status !== 0) return `外部仓默认 thin-runtime equip 失败：${eqRes.stderr}`
      const manifestPath = join(dir, '.agents/skills/.pf-manifest.json')
      if (!existsSync(manifestPath)) return 'thin-runtime 缺少 .pf-manifest.json'
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
      if (manifest.mode !== 'thin-runtime') return `外部仓默认模式应为 thin-runtime，实为 ${manifest.mode}`
      if (!manifest.runtimeVersion || !/^[a-f0-9]{64}$/.test(String(manifest.runtimeSha256 ?? ''))) {
        return `thin-runtime manifest 缺少有效 runtimeVersion/runtimeSha256：${JSON.stringify(manifest)}`
      }
      if (!existsSync(join(dir, '.project-forge/adapter.json'))) return 'thin-runtime 未落盘初始 .project-forge/adapter.json'
      if (existsSync(join(dir, '.agents/skills/dev-flow/scripts/flow.mjs'))) {
        return 'thin-runtime 不应将完整 dev-flow/scripts/ 镜像复制到目标仓'
      }
      if (!existsSync(join(dir, '.agents/skills/pf-run.mjs'))) return 'thin-runtime 缺少 .agents/skills/pf-run.mjs'

      const trackedRels = [
        '.agents/skills/.pf-manifest.json',
        '.project-forge/adapter.json',
        ...Object.keys(manifest.files ?? {}).map((r) => `.agents/skills/${r}`),
      ]
      const totalLines = countDirLines(dir, [...new Set(trackedRels)])
      if (totalLines < 100 || totalLines > 360) {
        return `thin-runtime 目标仓侵入行数偏离 ~150-300L 预算：实为 ${totalLines} 行`
      }

      // 2. 校验 equip --check 在 thin-runtime 下通过，并提交基线以便测 stop-check
      const chk = await runNode('equip.mjs', [dir, '--check'], { env: isoEnv })
      if (chk.status !== 0) return `thin-runtime equip --check 失败：${chk.stdout}\n${chk.stderr}`
      gitSync(dir, ['add', '-A'])
      gitSync(dir, ['-c', 'user.name=tester', '-c', 'user.email=tester@local', 'commit', '-qm', 'chore: equip thin-runtime'])

      // 3. Level 3（全局锁版本缓存）运行 pf-run.mjs guard 与 flow inspect
      const guardL3 = runDirectNode(join(dir, '.agents/skills/pf-run.mjs'), ['guard', '--stage', 'pre-write', '--file', 'src/app.mjs', '--dir', dir, '--json'], { cwd: dir, env: isoEnv })
      if (guardL3.status !== 2) return `Level 3 全局缓存 pf-run guard 受保护分支拦截异常：status=${guardL3.status} out=${guardL3.stdout} err=${guardL3.stderr}`
      const flowL3 = runDirectNode(join(dir, '.agents/skills/pf-run.mjs'), ['flow', 'inspect', '--dir', dir, '--json'], { cwd: dir, env: isoEnv })
      if (flowL3.status !== 0) return `Level 3 全局缓存 pf-run flow inspect 失败：status=${flowL3.status} out=${flowL3.stdout} err=${flowL3.stderr}`

      // 4. Level 2（PF_RUNTIME_DIR 优先覆盖）
      const cacheDir = join(fakeHome, '.project-forge', 'runtimes', manifest.runtimeVersion)
      const emptyHome = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-wd-empty-')))
      const l2Env = { ...process.env, HOME: emptyHome, USERPROFILE: emptyHome, PF_RUNTIME_DIR: cacheDir, PF_RUNTIME_CACHE_DIR: '' }
      const guardL2 = runDirectNode(join(dir, '.agents/skills/pf-run.mjs'), ['guard', '--stage', 'stop-check', '--dir', dir, '--json'], { cwd: dir, env: l2Env })
      if (guardL2.status !== 0) return `Level 2 PF_RUNTIME_DIR pf-run stop-check 失败：status=${guardL2.status} out=${guardL2.stdout} err=${guardL2.stderr}`

      // 5. 反面：缺失外部运行时 -> 离线 fail-closed EXIT.FACT (3)，绝不联网
      const missEnv = { ...process.env, HOME: emptyHome, USERPROFILE: emptyHome, PF_RUNTIME_DIR: '', PF_RUNTIME_CACHE_DIR: '' }
      const missRes = runDirectNode(join(dir, '.agents/skills/pf-run.mjs'), ['guard', '--stage', 'stop-check', '--dir', dir, '--json'], { cwd: dir, env: missEnv })
      if (missRes.status !== EXIT.FACT || !`${missRes.stdout}${missRes.stderr}`.includes('BLOCKED_RUNTIME_MISSING')) {
        return `缺失外部运行时未返回 EXIT.FACT(3) + BLOCKED_RUNTIME_MISSING：status=${missRes.status} out=${missRes.stdout} err=${missRes.stderr}`
      }

      // 6. 反面：篡改外部运行时缓存文件 -> SHA-256 校验阻断 EXIT.FACT (3)
      writeFileSync(join(cacheDir, 'lib/guard-check.mjs'), `${readFileSync(join(cacheDir, 'lib/guard-check.mjs'), 'utf8')}\n// tampered\n`, 'utf8')
      const tamperRes = runDirectNode(join(dir, '.agents/skills/pf-run.mjs'), ['guard', '--stage', 'stop-check', '--dir', dir, '--json'], { cwd: dir, env: isoEnv })
      if (tamperRes.status !== EXIT.FACT || !`${tamperRes.stdout}${tamperRes.stderr}`.includes('BLOCKED_RUNTIME_SHA_MISMATCH')) {
        return `篡改外部运行时未返回 EXIT.FACT(3) + BLOCKED_RUNTIME_SHA_MISMATCH：status=${tamperRes.status} out=${tamperRes.stdout} err=${tamperRes.stderr}`
      }
      return true
    } finally {
      rmTree(dir)
      rmTree(fakeHome)
    }
  }])

  // ── C1-2: 本仓自举 vendored 锁定 vs 外部仓 --vendor 兜底 ─────────────────
  cases.push(['[WaveD-C1-2] 本仓自举锁定 vendored 镜像，外部仓支持 --vendor 兜底与模式切换', async () => {
    const { isSelfBootstrapRepo, resolveEquipMode } = await import('../lib/equip-runtime.mjs')
    const fakeHome = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-wd-home2-')))
    const isoEnv = { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome, PF_RUNTIME_CACHE_DIR: '' }
    const extDir = tmpProject({ 'README.md': '# ext\n', 'src/index.mjs': 'export const x = 1\n' })
    gitInit(extDir, { branch: 'main' })
    try {
      if (!isSelfBootstrapRepo(SKILL_ROOT)) return '本仓含 kit/skills/ 但 isSelfBootstrapRepo 返回 false'
      if (isSelfBootstrapRepo(extDir)) return '外部仓无 kit/skills/ 却被误判为自举仓'
      if (resolveEquipMode(SKILL_ROOT) !== 'vendored') return '本仓自举模式未锁定 vendored'
      if (resolveEquipMode(extDir) !== 'thin-runtime') return '外部仓默认模式未返回 thin-runtime'
      if (resolveEquipMode(extDir, { vendor: true }) !== 'vendored') return '外部仓 --vendor 未返回 vendored'

      const vRes = await runNode('equip.mjs', [extDir, '--vendor', '--no-backup'], { env: isoEnv })
      if (vRes.status !== 0) return `外部仓 --vendor 失败：${vRes.stderr}`
      const vMan = JSON.parse(readFileSync(join(extDir, '.agents/skills/.pf-manifest.json'), 'utf8'))
      if (vMan.mode !== 'vendored' || !existsSync(join(extDir, '.agents/skills/dev-flow/scripts/flow.mjs'))) {
        return `外部仓 --vendor 未落盘完整镜像：mode=${vMan.mode}`
      }
      const vChk = await runNode('equip.mjs', [extDir, '--check'], { env: isoEnv })
      if (vChk.status !== 0) return `外部仓 --vendor 后 --check 失败：${vChk.stdout}\n${vChk.stderr}`
      return true
    } finally {
      rmTree(extDir)
      rmTree(fakeHome)
    }
  }])

  // ── C1-3: MF-1/MF-2/MF-3 回归（符号链接入口、全路由一致性、缺 SHA / .. 穿越 / 缓存内符号链接）─
  cases.push(['[WaveD-C1-3] pf-run 符号链接入口实执行、SCRIPT_TO_PF_ROUTE/文档全路由对齐、缺 SHA/.. 穿越/缓存符号链接 fail-closed', async () => {
    const { SCRIPT_TO_PF_ROUTE } = await import('../lib/agents-defaults.mjs')
    const { VENDORED_SCRIPT_ROUTES } = await import('../../kit/skills/pf-run.mjs')
    const { resolveGlobalRuntimeRoot, syncLockedRuntimeCache } = await import('../lib/equip-runtime.mjs')

    // 1. 静态单源校验：SCRIPT_TO_PF_ROUTE 每项必存在于 VENDORED_SCRIPT_ROUTES，且三份文档引用命令均有效
    const uniqueRoutes = [...new Set(Object.values(SCRIPT_TO_PF_ROUTE))]
    for (const r of uniqueRoutes) {
      if (!VENDORED_SCRIPT_ROUTES[r]) return `SCRIPT_TO_PF_ROUTE 路由「${r}」未在 pf-run.mjs VENDORED_SCRIPT_ROUTES 注册`
    }
    for (const docRel of ['references/collaboration.md', 'README.md', 'README.en.md']) {
      const text = readFileSync(join(SKILL_ROOT, docRel), 'utf8')
      for (const m of text.matchAll(/pf-run\.mjs"?\s+([a-z][a-z0-9-]*)\b/g)) {
        const sub = m[1]
        if (sub !== 'guard' && sub !== 'orient' && !VENDORED_SCRIPT_ROUTES[sub]) {
          return `${docRel} 引用了 pf-run.mjs 未注册子命令「${sub}」`
        }
      }
    }

    const fakeHome = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-wd-mf123-')))
    const dir = tmpProject({ 'README.md': '# mf123\n', 'src/app.mjs': 'export const ok = 1\n' })
    const linkParent = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-wd-link-')))
    const linkDir = join(linkParent, 'repo-link')
    const outsideDir = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-wd-outside-')))
    writeFileSync(join(outsideDir, 'evil.mjs'), 'export const evil = true\n', 'utf8')
    gitInit(dir, { branch: 'main' })
    const isoEnv = { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome, PF_RUNTIME_DIR: '', PF_RUNTIME_CACHE_DIR: '' }
    let cacheSym = null
    try {
      const eqRes = await runNode('equip.mjs', [dir, '--no-backup'], { env: isoEnv })
      if (eqRes.status !== 0) return `C1-3 equip 失败：${eqRes.stderr}`
      const manifestPath = join(dir, '.agents/skills/.pf-manifest.json')
      const origManifestRaw = readFileSync(manifestPath, 'utf8')
      const manifest = JSON.parse(origManifestRaw)
      const cacheDir = join(fakeHome, '.project-forge', 'runtimes', manifest.runtimeVersion)

      // 2. MF-1：经由符号链接/junction 路径调用 pf-run.mjs guard 必须真实执行并返 exit 2（绝不静默退 0）
      symlinkSync(dir, linkDir, process.platform === 'win32' ? 'junction' : 'dir')
      const symGuard = runDirectNode(
        join(linkDir, '.agents/skills/pf-run.mjs'),
        ['guard', '--stage', 'pre-write', '--file', 'src/app.mjs', '--dir', dir, '--json'],
        { cwd: linkDir, env: isoEnv },
      )
      if (symGuard.status !== 2 || !`${symGuard.stdout}${symGuard.stderr}`.includes('BLOCKED_GUARD_PROTECTED_BRANCH')) {
        return `MF-1 经符号链接目录调用 pf-run.mjs guard 未真实拦截：status=${symGuard.status} out=${symGuard.stdout} err=${symGuard.stderr}`
      }

      // 3. MF-2：端到端实测每一个薄路由入口（含 orient 与 guard）均可分发 --help 并退出 0
      for (const route of [...uniqueRoutes, 'orient', 'guard']) {
        const rHelp = runDirectNode(join(dir, '.agents/skills/pf-run.mjs'), [route, '--help'], { cwd: dir, env: isoEnv })
        if (rHelp.status !== 0) {
          return `MF-2 pf-run.mjs ${route} --help 分发失败：status=${rHelp.status} out=${rHelp.stdout} err=${rHelp.stderr}`
        }
      }

      // 4. MF-3(a)：.pf-manifest.json 缺失或清空 runtimeSha256 必须 fail-closed 返 EXIT.FACT(3)
      for (const badSha of [undefined, '', 'not-a-sha256']) {
        const mutated = { ...manifest }
        if (badSha === undefined) delete mutated.runtimeSha256
        else mutated.runtimeSha256 = badSha
        writeFileSync(manifestPath, `${JSON.stringify(mutated, null, 2)}\n`, 'utf8')
        const noShaRes = runDirectNode(
          join(dir, '.agents/skills/pf-run.mjs'),
          ['guard', '--stage', 'stop-check', '--dir', dir, '--json'],
          { cwd: dir, env: { ...isoEnv, PF_RUNTIME_DIR: cacheDir } },
        )
        if (noShaRes.status !== EXIT.FACT || !`${noShaRes.stdout}${noShaRes.stderr}`.includes('BLOCKED_RUNTIME_SHA_MISMATCH')) {
          return `MF-3(a) runtimeSha256=${JSON.stringify(badSha)} 未 fail-closed：status=${noShaRes.status} out=${noShaRes.stdout} err=${noShaRes.stderr}`
        }
      }

      // 5. MF-3(b)：runtimeVersion 含 ".."/"../evil"/"a/b" 必在 pf-run 与 equip-runtime 双端硬拒且不波及 preferences.md
      const prefPath = join(fakeHome, '.project-forge', 'preferences.md')
      writeFileSync(prefPath, '- locale: en\n', 'utf8')
      for (const badVer of ['..', '../evil', 'a/b', '.hidden']) {
        let threw = false
        try { resolveGlobalRuntimeRoot(badVer, { env: isoEnv }) } catch (e) { threw = e?.code === 'BLOCKED_RUNTIME_SHA_MISMATCH' && e?.exitCode === EXIT.FACT }
        if (!threw) return `MF-3(b) resolveGlobalRuntimeRoot 未拦截非法版本 ${badVer}`
        writeFileSync(manifestPath, `${JSON.stringify({ ...manifest, runtimeVersion: badVer }, null, 2)}\n`, 'utf8')
        const travRes = runDirectNode(join(dir, '.agents/skills/pf-run.mjs'), ['guard', '--stage', 'stop-check', '--dir', dir, '--json'], { cwd: dir, env: isoEnv })
        if (travRes.status !== EXIT.FACT || !`${travRes.stdout}${travRes.stderr}`.includes('BLOCKED_RUNTIME_SHA_MISMATCH')) {
          return `MF-3(b) pf-run 未阻断非法 runtimeVersion=${badVer}：status=${travRes.status} out=${travRes.stdout} err=${travRes.stderr}`
        }
      }
      if (!existsSync(prefPath) || readFileSync(prefPath, 'utf8') !== '- locale: en\n') {
        return 'MF-3(b) 非法版本号演练竟破坏了 ~/.project-forge/preferences.md'
      }

      // 6. MF-3(c)：外部运行时目录内植入符号链接/junction 必须 fail-closed 拒执行（pf-run 与 equip-runtime 双端）
      writeFileSync(manifestPath, origManifestRaw, 'utf8')
      cacheSym = join(cacheDir, 'escape-link')
      symlinkSync(outsideDir, cacheSym, process.platform === 'win32' ? 'junction' : 'dir')
      const symRes = runDirectNode(join(dir, '.agents/skills/pf-run.mjs'), ['guard', '--stage', 'stop-check', '--dir', dir, '--json'], { cwd: dir, env: isoEnv })
      if (symRes.status !== EXIT.FACT || !`${symRes.stdout}${symRes.stderr}`.includes('BLOCKED_RUNTIME_SHA_MISMATCH')) {
        return `MF-3(c) 外部运行时内符号链接未被 pf-run 拦截：status=${symRes.status} out=${symRes.stdout} err=${symRes.stderr}`
      }
      let syncRejected = false
      try { syncLockedRuntimeCache(join(SKILL_ROOT, 'kit', 'skills'), manifest.runtimeVersion, { env: isoEnv }) } catch (e) { syncRejected = e?.code === 'BLOCKED_RUNTIME_SHA_MISMATCH' }
      if (!syncRejected) return 'MF-3(c) syncLockedRuntimeCache 未拦截缓存目录内符号链接'
      return true
    } finally {
      removeSymlinkSafe(cacheSym)
      removeSymlinkSafe(linkDir)
      rmTree(linkParent)
      rmTree(outsideDir)
      rmTree(dir)
      rmTree(fakeHome)
    }
  }])

  // ── C2-1: 多语 SCC=0 环检测 + observe/ratchet/strict 治理档位 + MF-4 回归 ──
  cases.push(['[WaveD-C2-1] import-graph-scc 多语 Tarjan 环检测、多行 TS import type 零误报与 edit-gate observe/strict 档位', async () => {
    const { detectMultiLangImportCycles, evaluateImportSccGate } = await import('../../kit/skills/lib/import-graph.mjs')
    const { runEditGate } = await import('../../kit/skills/dev-edit/scripts/edit-gate.mjs')
    const dir = tmpProject({
      'src/a.py': 'from src.b import b_fn\ndef a_fn(): return b_fn()\n',
      'src/b.py': 'from src.a import a_fn\ndef b_fn(): return a_fn()\n',
      'src/clean.py': 'def ok(): return 1\n',
      'web/x.ts': "import { y } from './y'\nexport const x = () => y()\n",
      'web/y.ts': "import { z } from './z'\nexport const y = () => z()\n",
      'web/z.ts': "import { x } from './x'\nexport const z = () => x()\n",
      'web/dag.ts': "export const leaf = 1\n",
      // MF-4(a) 反例：多行 import type / export type / inline type-only 导入绝不误报循环依赖
      'types/ta.ts': "import type {\n  Tb,\n} from './tb'\nexport type {\n  Tc,\n} from './tc'\nexport const makeA = (v: Tb): Tc => ({ v })\n",
      'types/tb.ts': "import {\n  type TaShape,\n  type ExtraType,\n} from './ta'\nexport interface Tb { ref?: TaShape; extra?: ExtraType }\n",
      'types/tc.ts': "import type { Tb } from './tb'\nexport interface Tc { v: Tb }\n",
      // MF-4(a) 正例：混合 type 与运行时值的循环依赖仍必须检出
      'mix/m1.ts': "import { type M2Type, m2Val } from './m2'\nexport type M1Type = { v: M2Type }\nexport const m1Val = () => m2Val()\n",
      'mix/m2.ts': "import { m1Val } from './m1'\nexport type M2Type = number\nexport const m2Val = () => m1Val()\n",
    })
    try {
      const pyCycles = detectMultiLangImportCycles(dir, ['src/a.py', 'src/b.py', 'src/clean.py'])
      if (pyCycles.length !== 1 || pyCycles[0].nodes.length !== 2) {
        return `Python 2-节点环未精确检出：${JSON.stringify(pyCycles)}`
      }
      const tsCycles = detectMultiLangImportCycles(dir, ['web/x.ts', 'web/y.ts', 'web/z.ts', 'web/dag.ts'])
      if (tsCycles.length !== 1 || tsCycles[0].nodes.length !== 3) {
        return `TypeScript 3-节点环未精确检出：${JSON.stringify(tsCycles)}`
      }
      const dagCycles = detectMultiLangImportCycles(dir, ['src/clean.py', 'web/dag.ts'])
      if (dagCycles.length !== 0) return `无环 DAG 误报环依赖：${JSON.stringify(dagCycles)}`

      const typeOnlyCycles = detectMultiLangImportCycles(dir, ['types/ta.ts', 'types/tb.ts', 'types/tc.ts'])
      if (typeOnlyCycles.length !== 0) {
        return `MF-4(a) 多行 TS import type / export type 误报环依赖：${JSON.stringify(typeOnlyCycles)}`
      }
      const mixedCycles = detectMultiLangImportCycles(dir, ['mix/m1.ts', 'mix/m2.ts'])
      if (mixedCycles.length !== 1 || mixedCycles[0].nodes.length !== 2) {
        return `MF-4(a) 混合 type + 运行时值的真实环依赖漏检：${JSON.stringify(mixedCycles)}`
      }

      const obs = evaluateImportSccGate({ cycles: pyCycles, tier: 'observe' })
      if (!obs.ok || obs.warnings.length !== 1 || obs.blockers.length !== 0) {
        return `observe 档应仅预警放行：${JSON.stringify(obs)}`
      }
      const ratOld = evaluateImportSccGate({ cycles: pyCycles, baselineCycles: pyCycles, tier: 'ratchet' })
      if (!ratOld.ok || ratOld.blockers.length !== 0) {
        return `ratchet 档存量旧环不应阻断：${JSON.stringify(ratOld)}`
      }
      const ratNew = evaluateImportSccGate({ cycles: [...pyCycles, ...tsCycles], baselineCycles: pyCycles, tier: 'ratchet' })
      if (ratNew.ok || ratNew.blockers.length !== 1) {
        return `ratchet 档新增环未被阻断：${JSON.stringify(ratNew)}`
      }
      const strRes = evaluateImportSccGate({ cycles: pyCycles, baselineCycles: pyCycles, tier: 'strict' })
      if (strRes.ok || strRes.blockers.length !== 1) {
        return `strict 档未阻断全部环依赖：${JSON.stringify(strRes)}`
      }

      // MF-4(b)：真实 runEditGate 在 governanceTier=observe 仅 warning 不阻断，strict 必须阻断
      const gateDir = tmpProject({
        '.project-forge/adapter.json': JSON.stringify({ schemaVersion: 2, governanceTier: 'observe' }, null, 2),
        'src/a.mjs': "import { b } from './b.mjs'\nexport const a = () => b()\n",
        'src/b.mjs': "import { a } from './a.mjs'\nexport const b = () => a()\n",
      })
      try {
        const obsGate = await runEditGate({ dir: gateDir, files: ['src/a.mjs', 'src/b.mjs'] })
        if (!obsGate.ok || obsGate.blockers.length !== 0 || !obsGate.warnings.some((w) => w.ruleId === 'edit.circular-import-observe')) {
          return `MF-4(b) edit-gate observe 档应放行并仅出 warning：${JSON.stringify({ ok: obsGate.ok, blockers: obsGate.blockers, warnings: obsGate.warnings })}`
        }
        writeFileSync(join(gateDir, '.project-forge/adapter.json'), JSON.stringify({ schemaVersion: 2, governanceTier: 'strict' }, null, 2), 'utf8')
        const strictGate = await runEditGate({ dir: gateDir, files: ['src/a.mjs', 'src/b.mjs'] })
        if (strictGate.ok || !strictGate.blockers.some((b) => b.code === 'BLOCKED_CIRCULAR_IMPORT')) {
          return `MF-4(b) edit-gate strict 档未阻断循环依赖：${JSON.stringify(strictGate.blockers)}`
        }
      } finally {
        rmTree(gateDir)
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // ── C2-2: 遥测压缩 Diff 提案 + rejected-findings.json（绝不私改本机门禁）─
  cases.push(['[WaveD-C2-2] govern-retro 确定性压缩 Churn/PingPong/ToolRepeats 产出入库 Diff 提案与仓外 rejected-findings.json', async () => {
    const { buildRetroReport } = await import('../../kit/skills/dev-govern/scripts/govern-retro.mjs')
    const { loadRejectedFindings, recordRejectedFinding } = await import('../../kit/skills/dev-govern/scripts/govern-state.mjs')
    const dir = tmpProject({
      'AGENTS.md': '# demo\n',
      '.project-forge/adapter.json': JSON.stringify({ schemaVersion: 2, governanceTier: 'ratchet' }, null, 2),
      'src/hot.mjs': 'export const hot = 1\n',
    })
    gitInit(dir, { branch: 'main' })
    try {
      const adapterBefore = readFileSync(join(dir, '.project-forge/adapter.json'), 'utf8')
      const signals = [
        { pattern: 'edit.suppression-bypass', ruleId: 'edit.suppression-bypass', defectClass: 'suppression-bypass', file: 'src/hot.mjs', module: 'src', severity: 'high', taskId: 't1', source: 'edit-gate' },
        { pattern: 'edit.suppression-bypass', ruleId: 'edit.suppression-bypass', defectClass: 'suppression-bypass', file: 'src/hot.mjs', module: 'src', severity: 'high', taskId: 't2', source: 'edit-gate' },
        { pattern: 'edit.suppression-bypass', ruleId: 'edit.suppression-bypass', defectClass: 'suppression-bypass', file: 'src/hot.mjs', module: 'src', severity: 'high', taskId: 't3', source: 'edit-gate' },
        { pattern: 'review.rework', ruleId: 'review.rework', defectClass: 'review-defect', file: 'src/hot.mjs', module: 'src', severity: 'medium', taskId: 't1', round: 1, verdict: 'rework' },
        { pattern: 'review.rework', ruleId: 'review.rework', defectClass: 'review-defect', file: 'src/hot.mjs', module: 'src', severity: 'medium', taskId: 't1', round: 2, verdict: 'rework' },
        { pattern: 'tool.repeat', ruleId: 'tool.repeat', defectClass: 'general', file: 'src/hot.mjs', module: 'src', severity: 'medium', taskId: 't1', meta: { tool: 'flow.verify', count: 4 } },
        { pattern: 'tool.repeat', ruleId: 'tool.repeat', defectClass: 'general', file: 'src/hot.mjs', module: 'src', severity: 'medium', taskId: 't1', meta: { tool: 'flow.verify', count: 5 } },
      ]
      const rep = buildRetroReport({ workTreeRoot: dir, mainRoot: dir, gitDir: join(dir, '.git'), isGit: true, signals, allSignals: signals, ledgers: [] })
      if (!rep.telemetrySummary || rep.telemetrySummary.churn.length === 0 || rep.telemetrySummary.pingPong.length === 0 || rep.telemetrySummary.toolRepeats.length === 0) {
        return `telemetrySummary 未压缩 Churn/PingPong/ToolRepeats：${JSON.stringify(rep.telemetrySummary)}`
      }
      if (!Array.isArray(rep.diffProposals) || rep.diffProposals.length === 0 || !rep.diffProposals.every((p) => p.commitRequired === true && p.localMutationForbidden === true)) {
        return `diffProposals 缺失或未标注必须入库且禁止私改本机门禁：${JSON.stringify(rep.diffProposals)}`
      }
      if (readFileSync(join(dir, '.project-forge/adapter.json'), 'utf8') !== adapterBefore) {
        return 'govern-retro 竟私自改写了 .project-forge/adapter.json'
      }

      const firstFp = rep.repeatedFailures[0]?.fingerprint
      await recordRejectedFinding(dir, join(dir, '.git'), true, { fingerprint: firstFp, reason: 'confirmed intentional test fixture' })
      const loaded = loadRejectedFindings(dir, join(dir, '.git'), true)
      if (!loaded.items.some((x) => x.fingerprint === firstFp)) {
        return `rejected-findings.json 未持久化：${JSON.stringify(loaded)}`
      }
      const rep2 = buildRetroReport({ workTreeRoot: dir, mainRoot: dir, gitDir: join(dir, '.git'), isGit: true, signals, allSignals: signals, ledgers: [] })
      if (rep2.repeatedFailures.some((x) => x.fingerprint === firstFp)) {
        return `已登记 rejected-findings 的指纹 ${firstFp} 未在下次复盘中被过滤`
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // ── C2-3: 多平台 CI 模板（gitlab + generic）──────────────────────────────
  cases.push(['[WaveD-C2-3] equip-ci 支持 gitlab 与 generic 模板水合且不覆盖已有文件', async () => {
    const dir = tmpProject({
      'package.json': '{"name":"ci-multi","version":"1.0.0","scripts":{"test":"node --test"}}\n',
      'README.md': '# ci-multi\n',
      'src/index.mjs': 'export const a = 1\n',
    })
    gitInit(dir, { branch: 'main' })
    try {
      const glRes = await runNode('equip-ci.mjs', [dir, '--kind', 'gitlab', '--json'])
      if (glRes.status !== 0 || !existsSync(join(dir, '.gitlab-ci.yml'))) {
        return `equip-ci --kind gitlab 失败：${glRes.stdout}\n${glRes.stderr}`
      }
      const glText = readFileSync(join(dir, '.gitlab-ci.yml'), 'utf8')
      if (!glText.includes('npm test') && !glText.includes('node --test')) {
        return `.gitlab-ci.yml 未水合探测到的测试命令：\n${glText}`
      }

      const genRes = await runNode('equip-ci.mjs', [dir, '--kind', 'generic', '--json'])
      if (genRes.status !== 0 || !existsSync(join(dir, 'scripts/ci-check.sh'))) {
        return `equip-ci --kind generic 失败：${genRes.stdout}\n${genRes.stderr}`
      }
      const shText = readFileSync(join(dir, 'scripts/ci-check.sh'), 'utf8')
      if (!shText.startsWith('#!/bin/sh') || /\$\([^)]*\bcase\b/s.test(shText)) {
        return `scripts/ci-check.sh 违反 POSIX /bin/sh 安全规范：\n${shText}`
      }
      // 再次调用不得覆盖已有文件
      writeFileSync(join(dir, '.gitlab-ci.yml'), '# custom\n', 'utf8')
      const existRes = await runNode('equip-ci.mjs', [dir, '--kind', 'gitlab', '--json'])
      if (existRes.status !== 0 || JSON.parse(existRes.stdout).status !== 'EXISTS' || readFileSync(join(dir, '.gitlab-ci.yml'), 'utf8') !== '# custom\n') {
        return `equip-ci --kind gitlab 覆盖了已有 .gitlab-ci.yml`
      }
      void statSync
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // ── C2-4: 白名单 ~/.project-forge/preferences.md + 真实 CLI 消费 fail-closed ─
  cases.push(['[WaveD-C2-4] user-preferences 白名单解析硬拒策略键，且 cli-envelope/flow-batch/真实 CLI 全部 fail-closed 退 EXIT.FACT(3)', async () => {
    const { loadUserPreferences } = await import('../../kit/skills/lib/user-preferences.mjs')
    const { buildCliEnvelope } = await import('../../kit/skills/lib/cli-envelope.mjs')
    const prefHome = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-wd-pref-')))
    const prefDir = join(prefHome, '.project-forge')
    const repoDir = tmpProject({ 'README.md': '# pref-cli\n', 'src/a.mjs': 'export const a = 1\n' })
    gitInit(repoDir, { branch: 'main' })
    mkdirSync(prefDir, { recursive: true })
    const prefEnv = { ...process.env, HOME: prefHome, USERPROFILE: prefHome }
    try {
      // 正面：合法白名单
      writeFileSync(join(prefDir, 'preferences.md'), '# Preferences\n\n- locale: en\n- maxConcurrency: 2\n- color: never\n', 'utf8')
      const okPref = loadUserPreferences({ env: prefEnv })
      if (!okPref.ok || okPref.preferences.locale !== 'en' || okPref.preferences.maxConcurrency !== 2 || okPref.preferences.color !== 'never') {
        return `合法 preferences.md 解析异常：${JSON.stringify(okPref)}`
      }
      const envl = buildCliEnvelope({ ok: true, summary: 'ready', env: prefEnv })
      if (envl.preferences?.locale !== 'en' || envl.preferences?.color !== 'never') {
        return `cli-envelope 未消费 user-preferences：${JSON.stringify(envl.preferences)}`
      }
      const okBatch = runDirectNode(join(SKILL_ROOT, 'kit/skills/dev-flow/scripts/flow.mjs'), ['batch', 'plan', '--dir', repoDir, '--json'], { cwd: repoDir, env: prefEnv })
      if (okBatch.status !== 0) {
        return `合法 preferences.md 下 flow batch plan 意外失败：status=${okBatch.status} out=${okBatch.stdout} err=${okBatch.stderr}`
      }

      // 反面（MF-5）：夹带门禁/策略覆写字段在解析器、cli-envelope、flow batch 与真实 CLI 均必须 fail-closed 退 3
      writeFileSync(join(prefDir, 'preferences.md'), '- locale: zh\n- governanceTier: observe\n- skipReview: true\n', 'utf8')
      const badPref = loadUserPreferences({ env: prefEnv })
      if (badPref.ok || badPref.code !== 'BLOCKED_PREFERENCES_POLICY_KEY' || !badPref.rejectedKeys.includes('skipReview')) {
        return `策略覆写键未被硬拒：${JSON.stringify(badPref)}`
      }
      let envlThrew = false
      try { buildCliEnvelope({ ok: true, summary: 'should-block', env: prefEnv }) } catch (e) { envlThrew = e?.code === 'BLOCKED_PREFERENCES_POLICY_KEY' && e?.exitCode === EXIT.FACT }
      if (!envlThrew) return 'MF-5 buildCliEnvelope 静默放行了含非法策略键的 preferences.md'

      for (const [label, scriptRel, args] of [
        ['flow batch plan', 'kit/skills/dev-flow/scripts/flow.mjs', ['batch', 'plan', '--dir', repoDir, '--json']],
        ['flow inspect', 'kit/skills/dev-flow/scripts/flow.mjs', ['inspect', '--dir', repoDir, '--json']],
        ['review-pack', 'kit/skills/dev-review/scripts/review-pack.mjs', ['--dir', repoDir, '--json']],
      ]) {
        const res = runDirectNode(join(SKILL_ROOT, scriptRel), args, { cwd: repoDir, env: prefEnv })
        if (res.status !== EXIT.FACT || !`${res.stdout}${res.stderr}`.includes('BLOCKED_PREFERENCES_POLICY_KEY')) {
          return `MF-5 真实 CLI ${label} 未 fail-closed 退 EXIT.FACT(3)：status=${res.status} out=${res.stdout} err=${res.stderr}`
        }
      }
      return true
    } finally {
      rmTree(repoDir)
      rmTree(prefHome)
    }
  }])

  // ── C2-5: release-prep 适配 adapter.json docs.releaseNotes ───────────────
  cases.push(['[WaveD-C2-5] release-prep 遵循 adapter.json docs.releaseNotes（含 CHANGELOG.md 与自定义目录）', async () => {
    const { detectNotesMode } = await import('../../kit/skills/dev-govern/scripts/release-prep-collect.mjs')
    const dirChg = tmpProject({
      'RELEASING.md': '# Releasing\n',
      'CHANGELOG.md': '# Changelog\n\n## [1.0.0]\n- init\n',
      '.project-forge/adapter.json': JSON.stringify({ schemaVersion: 2, docs: { releaseNotes: 'CHANGELOG.md' } }, null, 2),
    })
    const dirCustom = tmpProject({
      '.project-forge/adapter.json': JSON.stringify({ schemaVersion: 2, docs: { releaseNotes: 'docs/changes' } }, null, 2),
    })
    try {
      const mChg = detectNotesMode(dirChg, 'v1.0.0')
      if (mChg.mode !== 'changelog' || mChg.targetFile !== 'CHANGELOG.md' || !mChg.existingNotePresent) {
        return `adapter docs.releaseNotes=CHANGELOG.md 未优先于 RELEASING.md：${JSON.stringify(mChg)}`
      }
      const mCust = detectNotesMode(dirCustom, 'v2.0.0')
      if (mCust.mode !== 'directory' || mCust.targetFile !== 'docs/changes/v2.0.0.md') {
        return `adapter docs.releaseNotes 自定义目录未生效：${JSON.stringify(mCust)}`
      }
      return true
    } finally {
      rmTree(dirChg)
      rmTree(dirCustom)
    }
  }])

  // ── C3: CommandSpec 自检取代旧警察 + 离线 Eval ───────────────────────────
  cases.push(['[WaveD-C3-1] preflight-command-spec 全检取代 cli/subcommand-parity 且离线 Eval 全通', async () => {
    if (existsSync(join(SKILL_ROOT, 'scripts/dev/cli-parity.mjs')) || existsSync(join(SKILL_ROOT, 'scripts/dev/subcommand-parity.mjs'))) {
      return '旧事后警察 scripts/dev/cli-parity.mjs 或 subcommand-parity.mjs 尚未删除'
    }
    const cs = await import('./preflight-command-spec.mjs')
    const docPar = cs.auditSkillDocsAndNextSteps({ ROOT: SKILL_ROOT })
    if (!docPar.ok || docPar.checkedCommands < 10) {
      return `preflight-command-spec auditSkillDocsAndNextSteps 失败：${JSON.stringify(docPar)}`
    }
    const evalRes = await runAbsAsync('scripts/dev/eval-routing-refusal.mjs', ['--json'], { cwd: SKILL_ROOT })
    if (evalRes.status !== 0) return `eval-routing-refusal.mjs 失败：${evalRes.stdout}\n${evalRes.stderr}`
    const parsed = JSON.parse(evalRes.stdout)
    if (!parsed.ok || (parsed.groups?.bad ?? 0) < 2 || (parsed.groups?.guard ?? 0) < 2 || (parsed.groups?.control ?? 0) < 2) {
      return `eval-routing-refusal.mjs 未覆盖 bad/guard/control 三组回归：${evalRes.stdout}`
    }
    void gitSync
    return true
  }])
}
