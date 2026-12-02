/**
 * fixtures-schema-compat.mjs —— 跨代 Schema 向后兼容金丝雀（v0 / v1 / v2 / v3）。
 *
 * 覆盖 `.pf-manifest.json`（v1/v2/v3 + thin-runtime/vendored + 损坏拒收）、
 * `.project-forge/adapter.json`（无文件回退 AGENTS.md / v1 / v2 / 越权阻断）、
 * `task ledger`（旧字段归一化）、`signals.jsonl`（无指纹 v0 补全 + 2 域兼容读取）与 `docs/feature-map.json`。
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { normalizePfManifest } from '../lib/protocol.mjs'
import { resolveRepoAdapter } from '../../kit/skills/lib/repo-adapter.mjs'
import { enrichSignalEvent, readSignalsJsonl } from '../../kit/skills/lib/signals.mjs'
import { readTaskLedger, writeTaskLedger } from '../../kit/skills/lib/ledger.mjs'
import { readFeatureMapStatus } from '../../kit/skills/lib/feature-map.mjs'
import { gitInit, rmTree, tmpProject } from './fixtures-helpers.mjs'

export function registerSchemaCompatCases(cases) {
  cases.push(['[SchemaCompat-1] .pf-manifest.json v1/v2/v3（vendored 与 thin-runtime）向后兼容与非法 schema 拒收', async () => {
    const v1 = normalizePfManifest({ schemaVersion: 1, forgeVersion: '5.0.0', files: { 'dev-flow/SKILL.md': 'abc' } })
    if (!v1.valid || v1.data.schemaVersion !== 1 || v1.data.normalizedSchemaVersion !== 3) {
      return `v1 manifest 未正确归一化：${JSON.stringify(v1)}`
    }
    const v2 = normalizePfManifest({
      schemaVersion: 2, forgeVersion: '8.0.0', files: { 'dev-flow/SKILL.md': { sha256: 'abc' } },
      disabledSkills: ['dev-iterate'], removedFiles: ['dev-plan/SKILL.md'],
    })
    if (!v2.valid || !v2.data.disabledSkills.includes('dev-iterate')) {
      return `v2 manifest 未正确归一化：${JSON.stringify(v2)}`
    }
    const v3Thin = normalizePfManifest({
      schemaVersion: 3, mode: 'thin-runtime', runtimeVersion: '10.0.0', runtimeSha256: 'a'.repeat(64),
      forgeVersion: '10.0.0', files: { 'pf-run.mjs': { sha256: 'def' } },
    })
    if (!v3Thin.valid || v3Thin.data.mode !== 'thin-runtime' || v3Thin.data.runtimeVersion !== '10.0.0') {
      return `v3 thin-runtime manifest 未保留 mode/runtimeVersion：${JSON.stringify(v3Thin)}`
    }
    const badV0 = normalizePfManifest({ schemaVersion: 0, files: {} })
    const badNoFiles = normalizePfManifest({ schemaVersion: 3 })
    if (badV0.valid || badNoFiles.valid) {
      return `非法 v0 或缺 files manifest 未被拒收：v0=${badV0.valid}, noFiles=${badNoFiles.valid}`
    }
    return true
  }])

  cases.push(['[SchemaCompat-2] adapter.json v0(AGENTS 回退)/v1/v2 与子目录越权放宽 fail-closed 兼容矩阵', async () => {
    const d0 = tmpProject({
      'AGENTS.md': '# v0\n\n```yaml\nquick-test: node test.mjs\nfull-test: node test.mjs\nsmoke-verify: none\nmerge-gate: node test.mjs\nhigh-risk: src/core/\ndo-not-edit: docs/archive/\n```\n',
    })
    const d1 = tmpProject({
      '.project-forge/adapter.json': JSON.stringify({ schemaVersion: 1, governanceTier: 'observe', commands: { quickTest: 'npm test' } }, null, 2),
    })
    const d2 = tmpProject({
      '.project-forge/adapter.json': JSON.stringify({
        schemaVersion: 2, governanceTier: 'strict', docs: { architecture: 'ARCHITECTURE.md', releaseNotes: 'CHANGELOG.md' },
        highRisk: ['src/sec/**'], doNotEdit: ['docs/archive/**'],
      }, null, 2),
      'ARCHITECTURE.md': '# Arch\n',
      'sub/.project-forge/adapter.json': JSON.stringify({ schemaVersion: 2, governanceTier: 'observe' }, null, 2),
    })
    try {
      const a0 = resolveRepoAdapter(d0)
      if (a0.hasAdapterJson || a0.source !== 'agents-profile' || a0.commands.quickTest !== 'node test.mjs') {
        return `v0 AGENTS 回退异常：${JSON.stringify(a0)}`
      }
      const a1 = resolveRepoAdapter(d1)
      if (!a1.hasAdapterJson || a1.governanceTier !== 'observe' || a1.commands.quickTest !== 'npm test') {
        return `v1 adapter 解析异常：${JSON.stringify(a1)}`
      }
      const a2 = resolveRepoAdapter(d2)
      if (a2.governanceTier !== 'strict' || a2.docs.architecture !== 'ARCHITECTURE.md' || a2.docs.releaseNotes !== 'CHANGELOG.md') {
        return `v2 adapter 解析异常：${JSON.stringify(a2)}`
      }
      const subRelax = resolveRepoAdapter(d2, { subdir: 'sub' })
      if (subRelax.ok || !subRelax.blocked || subRelax.code !== 'BLOCKED_ADAPTER_PRIVILEGE_RELAXATION') {
        return `子目录越权放宽未被 fail-closed 拦截：${JSON.stringify(subRelax)}`
      }
      return true
    } finally {
      rmTree(d0)
      rmTree(d1)
      rmTree(d2)
    }
  }])

  cases.push(['[SchemaCompat-3] signals.jsonl v0 无指纹补全 + 双域合并读取、ledger 与 feature-map 兼容', async () => {
    const dir = tmpProject({
      'README.md': '# compat\n',
      'docs/feature-map.json': JSON.stringify({
        schemaVersion: 1,
        features: [{ id: 'core', entryFiles: ['src/core.mjs'], businessFlows: ['run'], testRefs: [] }],
      }, null, 2),
    })
    gitInit(dir, { branch: 'main' })
    try {
      // v0 无指纹信号补全
      const enriched = enrichSignalEvent({ pattern: 'edit.suppression-bypass', file: 'src/a.mjs', message: 'legacy signal' })
      if (!enriched.fingerprint || !enriched.virtualFingerprint || enriched.defectClass !== 'suppression-bypass') {
        return `v0 无指纹信号未补全结构化字段：${JSON.stringify(enriched)}`
      }

      // 2 域 telemetry/signals.jsonl + 旧 project-forge-govern/signals.jsonl 合并读取
      const legacyDir = join(dir, '.git', 'project-forge-govern')
      const telDir = join(dir, '.git', 'project-forge', 'telemetry')
      mkdirSync(legacyDir, { recursive: true })
      mkdirSync(telDir, { recursive: true })
      writeFileSync(join(legacyDir, 'signals.jsonl'), `${JSON.stringify({ pattern: 'legacy.hit', file: 'src/a.mjs' })}\n`, 'utf8')
      writeFileSync(join(telDir, 'signals.jsonl'), `${JSON.stringify({ pattern: 'new.hit', file: 'src/b.mjs' })}\n`, 'utf8')
      const readRes = readSignalsJsonl({ mainRoot: dir, gitDir: join(dir, '.git'), isGit: true })
      const patterns = readRes.events.map((e) => e.pattern)
      if (!patterns.includes('legacy.hit') || !patterns.includes('new.hit')) {
        return `双域 signals.jsonl 合并读取遗漏：${JSON.stringify(patterns)}`
      }

      // ledger 读写往返与 feature-map 读取
      writeTaskLedger(dir, { taskId: 'compat-t1', status: 'active', caseType: 2, branch: 'fix/compat-t1' })
      const led = readTaskLedger(dir, 'compat-t1')
      if (!led || led.taskId !== 'compat-t1') return `ledger 读写往返失败：${JSON.stringify(led)}`

      const fm = readFeatureMapStatus(dir)
      if (!fm.exists || fm.corrupt || (fm.featureMap?.features?.length ?? 0) !== 1) return `feature-map v1 读取失败：${JSON.stringify(fm)}`
      return true
    } finally {
      rmTree(dir)
    }
  }])
}
