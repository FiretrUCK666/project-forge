/**
 * fixtures-wave-d-runtime-telemetry.mjs —— Wave D（C1–C5）正反双向行为断言：
 *   - C1：3 级外部锁版本运行时（vendored -> PF_RUNTIME_DIR -> 全局缓存）+ SHA-256 离线 fail-closed + 自举/外部仓分轨
 *   - C2：多语 SCC=0（observe|ratchet|strict）、遥测压缩 Diff 提案 + rejected-findings.json、多 CI 模板、白名单偏好与 release-prep 适配
 *   - C3：CommandSpec 替代旧警察自检 + 离线 Eval 回归
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { EXIT, SKILL_ROOT, gitInit, gitSync, rmTree, runAbsAsync, runNode, tmpProject, trackTempDir } from './fixtures-helpers.mjs'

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
    const isoEnv = { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome, PF_RUNTIME_DIR: '' }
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
      const l2Env = { ...process.env, HOME: emptyHome, USERPROFILE: emptyHome, PF_RUNTIME_DIR: cacheDir }
      const guardL2 = runDirectNode(join(dir, '.agents/skills/pf-run.mjs'), ['guard', '--stage', 'stop-check', '--dir', dir, '--json'], { cwd: dir, env: l2Env })
      if (guardL2.status !== 0) return `Level 2 PF_RUNTIME_DIR pf-run stop-check 失败：status=${guardL2.status} out=${guardL2.stdout} err=${guardL2.stderr}`

      // 5. 反面：缺失外部运行时 -> 离线 fail-closed EXIT.FACT (3)，绝不联网
      const missEnv = { ...process.env, HOME: emptyHome, USERPROFILE: emptyHome, PF_RUNTIME_DIR: '' }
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
    const isoEnv = { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome }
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

  // ── C2-1: 多语 SCC=0 环检测 + observe/ratchet/strict 治理档位 ────────────
  cases.push(['[WaveD-C2-1] import-graph-scc 多语 Tarjan 环检测与 observe/ratchet/strict 分档守卫（正反双向）', async () => {
    const { detectMultiLangImportCycles, evaluateImportSccGate } = await import('../../kit/skills/lib/import-graph.mjs')
    const dir = tmpProject({
      'src/a.py': 'from src.b import b_fn\ndef a_fn(): return b_fn()\n',
      'src/b.py': 'from src.a import a_fn\ndef b_fn(): return a_fn()\n',
      'src/clean.py': 'def ok(): return 1\n',
      'web/x.ts': "import { y } from './y'\nexport const x = () => y()\n",
      'web/y.ts': "import { z } from './z'\nexport const y = () => z()\n",
      'web/z.ts': "import { x } from './x'\nexport const z = () => x()\n",
      'web/dag.ts': "export const leaf = 1\n",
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

  // ── C2-4: 白名单 ~/.project-forge/preferences.md + 真实消费 ──────────────
  cases.push(['[WaveD-C2-4] user-preferences 白名单解析硬拒策略键，且被 cli-envelope 与 flow-batch 消费', async () => {
    const { loadUserPreferences } = await import('../../kit/skills/lib/user-preferences.mjs')
    const { buildCliEnvelope } = await import('../../kit/skills/lib/cli-envelope.mjs')
    const prefHome = trackTempDir(mkdtempSync(join(tmpdir(), 'pf-wd-pref-')))
    const prefDir = join(prefHome, '.project-forge')
    mkdirSync(prefDir, { recursive: true })
    try {
      // 正面：合法白名单
      writeFileSync(join(prefDir, 'preferences.md'), '# Preferences\n\n- locale: en\n- maxConcurrency: 2\n- color: never\n', 'utf8')
      const okPref = loadUserPreferences({ env: { HOME: prefHome, USERPROFILE: prefHome } })
      if (!okPref.ok || okPref.preferences.locale !== 'en' || okPref.preferences.maxConcurrency !== 2 || okPref.preferences.color !== 'never') {
        return `合法 preferences.md 解析异常：${JSON.stringify(okPref)}`
      }
      const envl = buildCliEnvelope({ ok: true, summary: 'ready', env: { HOME: prefHome, USERPROFILE: prefHome } })
      if (envl.preferences?.locale !== 'en' || envl.preferences?.color !== 'never') {
        return `cli-envelope 未消费 user-preferences：${JSON.stringify(envl.preferences)}`
      }

      // 反面：夹带门禁/策略覆写字段必须硬拒
      writeFileSync(join(prefDir, 'preferences.md'), '- locale: zh\n- governanceTier: observe\n- skipEditGate: true\n', 'utf8')
      const badPref = loadUserPreferences({ env: { HOME: prefHome, USERPROFILE: prefHome } })
      if (badPref.ok || badPref.code !== 'BLOCKED_PREFERENCES_POLICY_KEY' || !badPref.rejectedKeys.includes('governanceTier')) {
        return `策略覆写键未被硬拒：${JSON.stringify(badPref)}`
      }
      return true
    } finally {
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
