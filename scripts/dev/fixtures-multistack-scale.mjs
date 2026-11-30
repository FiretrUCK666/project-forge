/**
 * fixtures-multistack-scale.mjs —— 切片 C（`multistack-scale-analyzer-engine`）C1–C7 全量正反双向行为断言。
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'

import { createBackup, resolveBackupFormatDecision, restoreBackup } from '../backup.mjs'
import {
  packTar, packTarGzipStream, packTarGzipToFileSync, unpackTarGzipFileSync, unpackTarGzipStream,
} from '../lib/tar.mjs'
import { ZIP32_MAX_BYTES, ZIP32_MAX_ENTRIES, writeZip } from '../zip.mjs'
import { locateDocuments } from '../../kit/skills/lib/doc-locator.mjs'
import {
  deriveFeatureId, findAffectedFeatures, isCommandScopedToFeature, matchTestsForSourceFile,
} from '../../kit/skills/lib/feature-map.mjs'
import {
  buildDirFileIndex, expandImportCandidates, extractImportsForArch,
  resolveLocalImportTarget, resolveWorkspaceImportContext,
} from '../../kit/skills/lib/import-graph.mjs'
import {
  VENDOR_OR_EXAMPLE_SKIP_DIRS, classifyCiCommand, discoverWorkspacePackages,
  extractStructuredCiSteps, extractYamlRunBlocks, sniffLayeredCommands,
} from '../../kit/skills/lib/profile-sniffer.mjs'
import {
  ANALYSIS_CACHE_SCHEMA_VERSION, analyzeRepoStatic, analyzeRepoStaticSync,
  isStaticAnalysisExcludedPath, resolveAnalysisCachePath,
} from '../../kit/skills/lib/static-analyzer.mjs'
import { extractMultiDiagramEvidence, extractMultiDiagramEvidenceSync, isTestFixturePath } from '../../kit/skills/lib/static-evidence.mjs'
import { MAX_ERD_ENTITY_FIELDS, extractErdEvidence } from '../../kit/skills/lib/static-evidence-erd.mjs'
import { evaluateArchRules } from '../../kit/skills/lib/static-gates.mjs'
import { isNonRuntimeArtifactPath } from '../../kit/skills/lib/tool-owned.mjs'
import { layoutErdDiagram } from '../../kit/skills/lib/visual-layout-diagrams.mjs'
import { buildIndexedVisualPayload } from '../../kit/skills/lib/visual-render-svg.mjs'
import { generateRepoMap, parseCargoTomlEntrypoints } from '../../kit/skills/dev-explore/scripts/repo-map.mjs'
import { buildBusinessFlows } from '../../kit/skills/dev-explore/scripts/repo-map-helpers.mjs'
import { gitCommitFast, gitInit, rmTree, tmpProject } from './fixtures-helpers.mjs'

function writeFiles(root, map) {
  for (const [rel, content] of Object.entries(map)) {
    const abs = join(root, rel)
    mkdirSync(join(abs, '..'), { recursive: true })
    writeFileSync(abs, content, 'utf8')
  }
}

export function registerMultistackScaleCases(cases) {
  // C1: ZIP32 自动降级 tar.gz、流式 multi-member 往返与两遍原子恢复防半覆盖
  cases.push(['multistack-scale-c1: ZIP32 自动降级 tar.gz、流式打包解包与两遍原子恢复双向断言', async () => {
    const d1 = resolveBackupFormatDecision({ entryCount: 100, totalBytes: 1024 })
    if (d1.format !== 'zip' || d1.autoFallbackReason !== null) {
      throw new Error(`small repo should stay zip: ${JSON.stringify(d1)}`)
    }
    const d2 = resolveBackupFormatDecision({ entryCount: ZIP32_MAX_ENTRIES, totalBytes: 1024 })
    if (d2.format !== 'tar.gz' || d2.autoFallbackReason !== 'entries-exceed-zip32') {
      throw new Error(`entry overflow should fallback tar.gz: ${JSON.stringify(d2)}`)
    }
    const d3 = resolveBackupFormatDecision({ entryCount: 10, totalBytes: ZIP32_MAX_BYTES })
    if (d3.format !== 'tar.gz' || d3.autoFallbackReason !== 'bytes-exceed-zip32') {
      throw new Error(`byte overflow should fallback tar.gz: ${JSON.stringify(d3)}`)
    }
    const d4 = resolveBackupFormatDecision({ format: 'zip', entryCount: ZIP32_MAX_ENTRIES + 5, totalBytes: 1024 })
    if (d4.format !== 'zip' || d4.autoFallbackReason !== null) {
      throw new Error(`explicit format=zip must not auto-fallback: ${JSON.stringify(d4)}`)
    }

    const dir = tmpProject({
      'a.txt': 'alpha-v1\n',
      'b.txt': 'beta-v1\n',
      'c.txt': 'gamma-v1\n',
      'sub/d.txt': 'delta-v1\n',
    })
    const bkBase = tmpProject({})
    try {
      const env = { ...process.env, PF_BACKUP_DIR: bkBase }
      const bk = createBackup(dir, { label: 'scale', env, maxZipEntries: 3 })
      if (!bk.created || bk.format !== 'tar.gz' || bk.autoFallbackReason !== 'entries-exceed-zip32') {
        throw new Error(`createBackup did not auto-fallback to tar.gz: ${JSON.stringify(bk)}`)
      }
      const idx = JSON.parse(readFileSync(join(bk.backupDir, 'index.json'), 'utf8'))
      if (idx.backups[0]?.autoFallbackReason !== 'entries-exceed-zip32') {
        throw new Error(`index.json missing autoFallbackReason: ${JSON.stringify(idx.backups[0])}`)
      }

      // 篡改工作区并新增孤儿文件，验证流式 tar.gz 两遍恢复一致
      writeFileSync(join(dir, 'a.txt'), 'corrupted\n', 'utf8')
      writeFileSync(join(dir, 'orphan.txt'), 'extra\n', 'utf8')
      const res = restoreBackup(dir, { id: bk.id, env })
      if (!res.ok || readFileSync(join(dir, 'a.txt'), 'utf8') !== 'alpha-v1\n' || !res.removedOrphans.includes('orphan.txt')) {
        throw new Error(`streaming tar.gz restore mismatch: ${JSON.stringify(res)}`)
      }

      // 显式 format: 'zip' 超 ZIP32 上限必须抛错（用超小模拟校验 writeZip 显式边界）
      let zipErr = false
      try { writeZip(new Array(ZIP32_MAX_ENTRIES)) } catch { zipErr = true }
      if (!zipErr) throw new Error('writeZip did not reject ZIP32_MAX_ENTRIES')

      // 多块 RFC 1952 multi-member gzip (PF FEXTRA) + 异步流双向往返
      const multiPath = join(bkBase, 'multi.tar.gz')
      const bigEntries = Array.from({ length: 6 }, (_, i) => ({
        relPath: `dir/f${i}.txt`,
        data: Buffer.from(`chunk-${i}-`.repeat(2000)),
      }))
      packTarGzipToFileSync(bigEntries, multiPath, { chunkTargetBytes: 64 * 1024 })
      const syncOut = []
      unpackTarGzipFileSync(multiPath, (e) => syncOut.push([e.relPath, e.data.toString('utf8')]))
      if (syncOut.length !== 6 || syncOut[5][1] !== bigEntries[5].data.toString('utf8')) {
        throw new Error('unpackTarGzipFileSync multi-member round-trip failed')
      }
      const stdUnzipped = gunzipSync(readFileSync(multiPath))
      if (stdUnzipped.length % 512 !== 0) throw new Error('multi-member tar.gz not compatible with standard gunzipSync')

      const streamPath = join(bkBase, 'async.tar.gz')
      await packTarGzipStream(bigEntries, streamPath)
      const asyncOut = []
      await unpackTarGzipStream(streamPath, (e) => asyncOut.push(e.relPath))
      if (asyncOut.length !== 6) throw new Error(`unpackTarGzipStream mismatch: ${asyncOut.length}`)

      // 反向故障注入：后段恶意路径穿越条目 `../escape.txt` 必须阻断且零半覆盖工作区
      const goodHdrAndBody = packTar([{ relPath: 'a.txt', data: Buffer.from('SHOULD_NOT_WRITE\n') }]).subarray(0, 1024)
      const evilHdr = Buffer.alloc(512, 0)
      evilHdr.write('../escape.txt', 0, 'ascii')
      evilHdr.write('0000644\0', 100, 'ascii')
      evilHdr.write('0000000\0', 108, 'ascii')
      evilHdr.write('0000000\0', 116, 'ascii')
      evilHdr.write('00000000004\0', 124, 'ascii')
      evilHdr.write('00000000000\0', 136, 'ascii')
      evilHdr.fill(0x20, 148, 156)
      evilHdr.write('0', 156, 'ascii')
      evilHdr.write('ustar\0', 257, 'ascii')
      evilHdr.write('00', 263, 'ascii')
      let sum = 0
      for (let i = 0; i < 512; i += 1) sum += evilHdr[i]
      evilHdr.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii')
      const evilBody = Buffer.alloc(512, 0)
      evilBody.write('evil', 0, 'ascii')
      const evilTar = Buffer.concat([goodHdrAndBody, evilHdr, evilBody, Buffer.alloc(1024, 0)])
      writeFileSync(bk.archivePath, gzipSync(evilTar))

      let blockedTraversal = false
      try { restoreBackup(dir, { id: bk.id, env }) } catch { blockedTraversal = true }
      if (!blockedTraversal) throw new Error('restoreBackup did not reject ../escape.txt traversal')
      if (readFileSync(join(dir, 'a.txt'), 'utf8') !== 'alpha-v1\n') {
        throw new Error('restoreBackup partially overwrote workspace before rejecting later bad entry')
      }

      // 反向故障注入：超 20MB 单文件头必须被流式解析器拦截
      const hugeHdr = Buffer.alloc(512, 0)
      hugeHdr.write('big.bin', 0, 'ascii')
      hugeHdr.write('0000644\0', 100, 'ascii')
      hugeHdr.write('0000000\0', 108, 'ascii')
      hugeHdr.write('0000000\0', 116, 'ascii')
      hugeHdr.write(`${(21 * 1024 * 1024).toString(8).padStart(11, '0')}\0`, 124, 'ascii')
      hugeHdr.write('00000000000\0', 136, 'ascii')
      hugeHdr.fill(0x20, 148, 156)
      hugeHdr.write('0', 156, 'ascii')
      hugeHdr.write('ustar\0', 257, 'ascii')
      hugeHdr.write('00', 263, 'ascii')
      let hSum = 0
      for (let i = 0; i < 512; i += 1) hSum += hugeHdr[i]
      hugeHdr.write(`${hSum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii')
      const hugeTarGz = join(bkBase, 'huge.tar.gz')
      writeFileSync(hugeTarGz, gzipSync(Buffer.concat([hugeHdr, Buffer.alloc(1024, 0)])))
      let blockedHuge = false
      try { unpackTarGzipFileSync(hugeTarGz, () => {}, { maxEntryBytes: 20 * 1024 * 1024 }) } catch { blockedHuge = true }
      if (!blockedHuge) throw new Error('unpackTarGzipFileSync did not reject >20MB entry')
      return true
    } finally {
      rmTree(dir)
      rmTree(bkBase)
    }
  }])

  // C2: 跨多栈工作区导入图（Java/Kotlin、Python、Rust Cargo Workspace、TS Monorepo）正反双向断言
  cases.push(['multistack-scale-c2: Java/Kotlin、Python、Rust Workspace 与 TS Monorepo 多栈导入图正反断言', () => {
    const dir = tmpProject({
      'services/order/pom.xml': '<project/>',
      'services/order/src/main/java/com/acme/Repo.java': 'package com.acme;\npublic class Repo {}\n',
      'services/order/src/main/java/com/acme/OrderSvc.java': [
        'package com.acme;',
        '// import com.acme.FakeComment;',
        'import java.util.List;',
        'import com.acme.Repo;',
        'public class OrderSvc {}',
      ].join('\n'),
      'services/kt/build.gradle.kts': 'plugins {}\n',
      'services/kt/src/main/kotlin/com/acme/Model.kt': 'package com.acme\nclass Model\n',
      'services/kt/src/main/kotlin/com/acme/Api.kt': 'package com.acme\nimport com.acme.Model\nclass Api\n',
      'py/worker/pyproject.toml': '[project]\nname = "worker"\n',
      'py/worker/src/worker/util.py': 'def run(): return 1\n',
      'py/worker/src/worker/runner.py': '# import worker.fake\nimport requests\nfrom worker.util import run\n',
      'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n',
      'crates/core-lib/Cargo.toml': '[package]\nname = "core-lib"\nversion = "0.1.0"\n',
      'crates/core-lib/src/lib.rs': 'pub mod net;\n',
      'crates/core-lib/src/net.rs': 'pub mod http;\n',
      'crates/core-lib/src/net/http.rs': 'use super::super::lib;\npub struct Client;\n',
      'crates/app/Cargo.toml': '[package]\nname = "app"\nversion = "0.1.0"\n',
      'crates/app/src/cfg.rs': 'pub const X: i32 = 1;\n',
      'crates/app/src/main.rs': [
        'mod cfg;',
        'use crate::cfg::X;',
        'use core_lib::{self, net::http::Client};',
        'use serde::Serialize;',
        '// use core_lib::fake;',
        'fn main() {}',
      ].join('\n'),
      'packages/shared/package.json': JSON.stringify({ name: '@acme/shared', main: 'dist/index.js' }),
      'packages/shared/src/index.ts': 'export const shared = 1\n',
      'packages/web/package.json': JSON.stringify({ name: '@acme/web' }),
      'packages/web/tsconfig.json': '// comment\n{"compilerOptions":{"baseUrl":".","paths":{"@web/*":["src/*"]}},}\n',
      'packages/web/src/ui/btn.ts': 'export const Btn = 1\n',
      'packages/web/src/util/fmt.ts': 'export const fmt = 1\n',
      'packages/web/src/app.ts': [
        `import { shared } ${'from'} '@acme/shared'`,
        `import { Btn } ${'from'} '@web/ui/btn'`,
        `import { fmt } ${'from'} '@/util/fmt'`,
        `import _ ${'from'} 'lodash'`,
      ].join('\n'),
    })
    try {
      const allFiles = [
        'services/order/pom.xml',
        'services/order/src/main/java/com/acme/Repo.java',
        'services/order/src/main/java/com/acme/OrderSvc.java',
        'services/kt/build.gradle.kts',
        'services/kt/src/main/kotlin/com/acme/Model.kt',
        'services/kt/src/main/kotlin/com/acme/Api.kt',
        'py/worker/pyproject.toml',
        'py/worker/src/worker/util.py',
        'py/worker/src/worker/runner.py',
        'Cargo.toml',
        'crates/core-lib/Cargo.toml',
        'crates/core-lib/src/lib.rs',
        'crates/core-lib/src/net.rs',
        'crates/core-lib/src/net/http.rs',
        'crates/app/Cargo.toml',
        'crates/app/src/cfg.rs',
        'crates/app/src/main.rs',
        'packages/shared/package.json',
        'packages/shared/src/index.ts',
        'packages/web/package.json',
        'packages/web/tsconfig.json',
        'packages/web/src/ui/btn.ts',
        'packages/web/src/util/fmt.ts',
        'packages/web/src/app.ts',
      ]
      const fileSet = new Set(allFiles)
      const dirIndex = buildDirFileIndex(fileSet)
      const ws = resolveWorkspaceImportContext(dir, allFiles)

      const resolveEdges = (rel) => {
        const txt = readFileSync(join(dir, rel), 'utf8')
        const imps = extractImportsForArch(rel, txt, ws)
        return imps.map((i) => ({
          spec: i.specifier,
          target: resolveLocalImportTarget(i.candidates, fileSet, { dirIndex }),
        }))
      }

      const javaEdges = resolveEdges('services/order/src/main/java/com/acme/OrderSvc.java')
      if (!javaEdges.some((e) => e.target === 'services/order/src/main/java/com/acme/Repo.java')) {
        throw new Error(`Java subpackage edge missing: ${JSON.stringify(javaEdges)}`)
      }
      if (javaEdges.some((e) => e.spec === 'com.acme.FakeComment')) throw new Error('commented Java import leaked')
      if (javaEdges.find((e) => e.spec === 'java.util.List')?.target !== null) throw new Error('external Java pkg must be null')

      const ktEdges = resolveEdges('services/kt/src/main/kotlin/com/acme/Api.kt')
      if (!ktEdges.some((e) => e.target === 'services/kt/src/main/kotlin/com/acme/Model.kt')) {
        throw new Error(`Kotlin subpackage edge missing: ${JSON.stringify(ktEdges)}`)
      }

      const pyEdges = resolveEdges('py/worker/src/worker/runner.py')
      if (!pyEdges.some((e) => e.target === 'py/worker/src/worker/util.py')) {
        throw new Error(`Python subpackage edge missing: ${JSON.stringify(pyEdges)}`)
      }
      if (pyEdges.find((e) => e.spec === 'requests')?.target !== null) throw new Error('external Python pkg must be null')

      const rustNetEdges = resolveEdges('crates/core-lib/src/net.rs')
      if (!rustNetEdges.some((e) => e.target === 'crates/core-lib/src/net/http.rs')) {
        throw new Error(`Rust 2018 <stem>/<submod>.rs edge missing: ${JSON.stringify(rustNetEdges)}`)
      }
      const rustAppEdges = resolveEdges('crates/app/src/main.rs')
      const rustTargets = rustAppEdges.map((e) => e.target)
      for (const req of ['crates/app/src/cfg.rs', 'crates/core-lib/src/lib.rs', 'crates/core-lib/src/net/http.rs']) {
        if (!rustTargets.includes(req)) throw new Error(`Rust workspace target ${req} missing: ${JSON.stringify(rustAppEdges)}`)
      }
      if (rustAppEdges.find((e) => e.spec === 'serde::Serialize')?.target !== null) {
        throw new Error('external Rust crate must resolve to null')
      }

      const tsEdges = resolveEdges('packages/web/src/app.ts')
      const tsTargets = tsEdges.map((e) => e.target)
      for (const req of ['packages/shared/src/index.ts', 'packages/web/src/ui/btn.ts', 'packages/web/src/util/fmt.ts']) {
        if (!tsTargets.includes(req)) throw new Error(`TS monorepo target ${req} missing: ${JSON.stringify(tsEdges)}`)
      }
      if (tsEdges.find((e) => e.spec === 'lodash')?.target !== null) throw new Error('external npm pkg must resolve to null')

      // 向后兼容旧 goModules[] 3 参调用
      const legacyCands = expandImportCandidates('src/a.go', 'example.com/app/pkg', [{ mod: 'example.com/app', dirRel: '' }])
      if (!legacyCands.includes('pkg')) throw new Error(`legacy goModules expand failed: ${JSON.stringify(legacyCands)}`)

      // evaluateArchRules 集成多栈上下文拦截跨包禁引
      const archRes = evaluateArchRules(dir, ['packages/web/src/app.ts'], ['packages/web/** -> packages/shared/**'])
      if (archRes.ok || archRes.violations.length === 0) {
        throw new Error(`evaluateArchRules missed workspace violation: ${JSON.stringify(archRes)}`)
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // C3: 单源非运行时过滤、无截断与 v3 缓存单遍摘要（.prisma 不污染 analysis.nodes）
  cases.push(['multistack-scale-c3: 单源非运行时过滤、v3 缓存单遍摘要与零重读盘正反断言', async () => {
    const mustExclude = [
      '.agents/skills/dev-flow/scripts/flow.mjs',
      '.semgrep/rules.yml',
      '.depot/build.sh',
      '.flox/env.toml',
      '.vscode/settings.json',
      '.vim/init.vim',
      '.zed/settings.json',
      '.github/actions/setup/index.js',
      '.custom-hidden/helper.ts',
      'devenv/shell.sh',
      'e2e-playwright/login.spec.ts',
      'testdata/sample.sql',
      'fixtures/seed.mjs',
      'src/__mocks__/db.js',
      'vendored/lib/foo.py',
      'docs/schema.sql',
      'test-case/a.sql',
      'test-cases/b.sql',
      'qa-repro/c.ts',
    ]
    for (const p of mustExclude) {
      if (!isNonRuntimeArtifactPath(p)) throw new Error(`isNonRuntimeArtifactPath missed: ${p}`)
    }
    if (isNonRuntimeArtifactPath('.github/workflows/ci.yml')) throw new Error('.github/workflows/ci.yml must be preserved')
    if (isStaticAnalysisExcludedPath('.github/workflows/ci.yml')) throw new Error('workflows must stay in static analysis')
    if (isStaticAnalysisExcludedPath('.agents/skills/my-custom/index.mjs')) throw new Error('custom skill must be preserved')
    if (isStaticAnalysisExcludedPath('.agents/forge-overlays/extra.mjs')) throw new Error('user extension slot must be preserved')
    if (!isTestFixturePath('src/Button.stories.tsx') || !isTestFixturePath('src/Card.story.jsx')) {
      throw new Error('isTestFixturePath must exclude *.stories.* / *.story.*')
    }
    if (isTestFixturePath('src/Button.tsx')) throw new Error('isTestFixturePath must not exclude src/Button.tsx')
    if (ANALYSIS_CACHE_SCHEMA_VERSION !== 4) throw new Error(`expected v4 cache schema, got ${ANALYSIS_CACHE_SCHEMA_VERSION}`)

    const dir = tmpProject({
      'src/base.ts': 'export class BaseRepo {}\nexport class OrderRepo extends BaseRepo {}\nexport class UserRepo extends BaseRepo {}\nexport class CartRepo extends BaseRepo {}\n',
      'src/state.ts': 'export type JobStatus = "idle" | "running" | "done"\nexport const JOB_TRANSITIONS = { idle: ["running"], running: ["done"] }\n',
      'prisma/schema.prisma': [
        'model Account {',
        '  id Int @id',
        '  email String',
        '}',
        'model Session {',
        '  id Int @id',
        '  accountId Int',
        '  account Account @relation(fields: [accountId], references: [id])',
        '}',
      ].join('\n') + '\n',
      'testdata/fake.sql': 'CREATE TABLE fake_tbl (id INT);\n',
      '.github/workflows/ci.yml': 'name: ci\njobs:\n  build:\n    runs-on: ubuntu-latest\n  test:\n    needs: build\n    runs-on: ubuntu-latest\n',
    })
    gitInit(dir)
    gitCommitFast(dir, 'chore: init c3')
    try {
      const cachePath = resolveAnalysisCachePath(dir)
      mkdirSync(join(cachePath, '..'), { recursive: true })
      writeFileSync(cachePath, JSON.stringify({ schemaVersion: 3, files: { 'src/base.ts': { size: 1 } } }), 'utf8')

      const cold = await analyzeRepoStatic(dir, { useCache: true })
      if (!cold.cacheStats.recovered) throw new Error('v3 cache should trigger recovered=true upgrade to v4')
      if (cold.nodes.some((n) => n.id.endsWith('.prisma'))) {
        throw new Error('.prisma must NOT pollute analysis.nodes')
      }
      if (!cold.evidenceCache?.['prisma/schema.prisma']?.erd) {
        throw new Error('.prisma ERD summary missing from analysis.evidenceCache')
      }
      if (cold.repoFiles.some((f) => f.startsWith('testdata/'))) {
        throw new Error('testdata/ leaked into repoFiles')
      }
      if (!cold.repoFiles.includes('.github/workflows/ci.yml')) {
        throw new Error('.github/workflows/ci.yml should remain in repoFiles for dataflow')
      }

      // 二次热渲染：misses === 0 且使用无效目录根传入 evidenceCache 证明零业务源码重读
      const hot = analyzeRepoStaticSync(dir, { useCache: true })
      if (hot.cacheStats.misses !== 0 || hot.cacheStats.hits < 3) {
        throw new Error(`hot render expected misses=0, got ${JSON.stringify(hot.cacheStats)}`)
      }
      const evHot = extractMultiDiagramEvidenceSync(join(dir, '__nonexistent_root_guard__'), {
        analysis: hot,
        featureMap: { version: 2, features: [] },
      })
      if (!evHot.diagrams.class || !evHot.diagrams.lifecycle || !evHot.diagrams.erd) {
        throw new Error(`hot zero-read evidence missing diagrams: ${Object.keys(evHot.diagrams).join(', ')}`)
      }
      // 保留 2 参 extractErdEvidence 向后兼容，并校验 0 关系孤立表不激活 ERD
      const erd2Arg = extractErdEvidence(dir, hot.repoFiles)
      if (!erd2Arg.active || !erd2Arg.data.entities.some((e) => e.name === 'Account')) {
        throw new Error(`2-arg extractErdEvidence failed: ${JSON.stringify(erd2Arg)}`)
      }
      const soloDir = tmpProject({ 'prisma/solo.prisma': 'model Solo {\n  id Int @id\n}\n' })
      try {
        const soloErd = extractErdEvidence(soloDir, ['prisma/solo.prisma'])
        if (soloErd.active) throw new Error(`0-relation solo ERD must stay inactive: ${JSON.stringify(soloErd)}`)
      } finally {
        rmTree(soloDir)
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // C4: 时序入口优先、Rust 噪音过滤、括号配对 SQL、列去重与 totalFieldCount/aflds 全链路对齐
  cases.push(['multistack-scale-c4: 时序优先入口、Rust 噪音过滤、SQL 括号配对与 ERD 48 列透传对齐', async () => {
    const wideCols = Array.from({ length: 60 }, (_, i) => `  col_${i} VARCHAR(64)`).join(',\n')
    const dir = tmpProject({
      '.github/scripts/a.mjs': "import { b } from './b.mjs'\nexport const a = b\n",
      '.github/scripts/b.mjs': "import { c } from './c.mjs'\nexport const b = c\n",
      '.github/scripts/c.mjs': "import { d } from './d.mjs'\nexport const c = d\n",
      '.github/scripts/d.mjs': 'export const d = 1\n',
      'src/z-entry.mjs': "import { s1 } from './step1.mjs'\nexport const start = s1\n",
      'src/step1.mjs': "import { s2 } from './step2.mjs'\nexport const s1 = s2\n",
      'src/step2.mjs': "import { s3 } from './step3.mjs'\nexport const s2 = s3\n",
      'src/step3.mjs': 'export const s3 = 1\n',
      'src/domain.rs': [
        'impl Debug for Order {}',
        'impl Clone for Order {}',
        'impl Serialize for Order {}',
        'impl Deserialize for Order {}',
        'impl Display for Order {}',
        'impl PaymentGateway for StripeGateway {}',
        'impl LedgerStore for SqlLedger {}',
        'impl EventBus for KafkaBus {}',
      ].join('\n'),
      'db/schema.sql': [
        'CREATE TABLE IF NOT EXISTS public.orders (',
        '  id BIGINT PRIMARY KEY,',
        '  ID BIGINT,',
        '  amount NUMERIC(10, 2) NOT NULL DEFAULT COALESCE(0, 1),',
        "  status VARCHAR(32) CHECK (status IN ('open', 'closed,archived')),",
        '  user_id BIGINT REFERENCES users(id)',
        ');',
        'CREATE TABLE items (',
        '  item_id INT PRIMARY KEY,',
        '  order_id BIGINT REFERENCES orders(id)',
        ');',
        `CREATE TABLE wide_metrics (\n${wideCols}\n);`,
      ].join('\n'),
      'testdata/bad.sql': 'CREATE TABLE leaked_fixture (id INT);\n',
      'docs/sample.sql': 'CREATE TABLE leaked_doc (id INT);\n',
    })
    try {
      const ev = await extractMultiDiagramEvidence(dir, {
        useCache: false,
        featureMap: {
          version: 2,
          features: [{ id: 'orders', name: 'Orders', entrypoints: ['src/z-entry.mjs'], modules: ['src/z-entry.mjs'], verificationTools: [] }],
        },
      })
      const seqParts = ev.diagrams.sequence?.participants ?? []
      if (seqParts[0] !== 'src/z-entry.mjs' || seqParts.some((p) => p.startsWith('.github/'))) {
        throw new Error(`sequence should prioritize feature-map entrypoint and exclude .github/: ${JSON.stringify(seqParts)}`)
      }
      const clsEdges = ev.diagrams.class?.edges ?? []
      if (clsEdges.some((e) => ['Debug', 'Clone', 'Serialize', 'Deserialize', 'Display'].includes(e.to))) {
        throw new Error(`Rust stdlib/serde noise trait leaked: ${JSON.stringify(clsEdges)}`)
      }
      if (clsEdges.length !== 3 || !clsEdges.some((e) => e.to === 'PaymentGateway')) {
        throw new Error(`Rust domain traits missing: ${JSON.stringify(clsEdges)}`)
      }

      const erdEnts = ev.diagrams.erd?.entities ?? []
      if (erdEnts.some((e) => e.name === 'leaked_fixture' || e.name === 'leaked_doc')) {
        throw new Error(`ERD leaked non-runtime fixture/doc table: ${JSON.stringify(erdEnts.map((e) => e.name))}`)
      }
      const ordersEnt = erdEnts.find((e) => e.name === 'orders')
      const itemsEnt = erdEnts.find((e) => e.name === 'items')
      if (!ordersEnt || !itemsEnt || ordersEnt.fields.some((f) => f.startsWith('item_id')) || ordersEnt.fields.filter((f) => /^id:/i.test(f)).length !== 1) {
        throw new Error(`SQL nested paren split or case-insensitive dedup failed: orders=${JSON.stringify(ordersEnt)}, items=${JSON.stringify(itemsEnt)}`)
      }
      const wideEnt = erdEnts.find((e) => e.name === 'wide_metrics')
      if (!wideEnt || wideEnt.fields.length !== MAX_ERD_ENTITY_FIELDS || wideEnt.totalFieldCount !== 60) {
        throw new Error(`wide_metrics cap/totalFieldCount mismatch: len=${wideEnt?.fields?.length}, total=${wideEnt?.totalFieldCount}`)
      }
      const layout = layoutErdDiagram(ev.diagrams.erd)
      const wideNode = layout.nodes.find((n) => n.id === 'wide_metrics')
      if (!wideNode || wideNode.extraFieldCount !== 48) {
        throw new Error(`layoutErdDiagram extraFieldCount expected 48 (60-12), got ${wideNode?.extraFieldCount}`)
      }
      const payload = buildIndexedVisualPayload({
        activeTabs: [{ id: 'architecture', tier: 1, title: '架构' }, { id: 'erd', tier: 2, title: 'ERD' }],
        diagrams: { erd: layout },
      })
      const pWide = payload.diagrams.erd.nodes.find((n) => n.id === 'wide_metrics')
      if (!pWide || pWide.aflds?.length !== 48 || pWide.ex !== 48) {
        throw new Error(`visual-render-svg aflds/ex mismatch: aflds=${pWide?.aflds?.length}, ex=${pWide?.ex}`)
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // C5: vendored 排除、jobs.run: 跳过、POSIX 内置与裸单词拦截、workingDirectory 隔离与根清单生态优先
  cases.push(['multistack-scale-c5: vendored 排除、jobs.run 跳过、POSIX/裸词拦截、workingDirectory 隔离与根生态优先', () => {
    if (!VENDOR_OR_EXAMPLE_SKIP_DIRS.has('vendored')) throw new Error('VENDOR_OR_EXAMPLE_SKIP_DIRS must include vendored')

    const yamlWithJobsRun = [
      'name: ci',
      'jobs:',
      '  run:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - run: cargo test',
    ].join('\n')
    const parsedSteps = extractYamlRunBlocks('.github/workflows/ci.yml', yamlWithJobsRun)
    if (parsedSteps.length !== 1 || parsedSteps[0].cmd !== 'cargo test') {
      throw new Error(`jobs.run: misparsed as shell step: ${JSON.stringify(parsedSteps)}`)
    }

    for (const bad of ['test -f actionlint', '[ -d dist ]', 'echo "running test"', 'mkdir -p build', 'cd tests', 'build', 'test', 'lint']) {
      if (classifyCiCommand(bad) !== undefined) throw new Error(`classifyCiCommand must reject "${bad}"`)
    }
    if (classifyCiCommand('cargo test') !== 'test' || classifyCiCommand('pytest') !== 'test' || classifyCiCommand('npm run lint') !== 'lint') {
      throw new Error('classifyCiCommand rejected valid test/lint command')
    }

    const dir = tmpProject({
      'Cargo.toml': '[package]\nname = "demo"\nversion = "0.1.0"\n',
      'src/lib.rs': 'pub fn ok() -> bool { true }\n',
      'vendored/third/package.json': JSON.stringify({ name: 'vendored-pkg', scripts: { test: 'jest' } }),
      '.github/workflows/a-docs.yml': [
        'name: docs',
        'jobs:',
        '  docs:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - working-directory: website',
        '        run: npm run build',
        '      - run: npm test',
      ].join('\n'),
      '.github/workflows/z-rust.yml': [
        'name: rust',
        'jobs:',
        '  check:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - run: test -f Cargo.toml',
        '      - run: cargo test --workspace',
        '      - run: cargo build --release',
      ].join('\n'),
    })
    try {
      const disc = discoverWorkspacePackages(dir)
      if (disc.packages.some((p) => p.dirRel.startsWith('vendored'))) {
        throw new Error(`discoverWorkspacePackages leaked vendored pkg: ${JSON.stringify(disc.packages)}`)
      }
      const ci = extractStructuredCiSteps(dir)
      if (ci.verifyCommands.includes('npm run build') || ci.commands.build === 'npm run build') {
        throw new Error(`workingDirectory step promoted to root ciCommands: ${JSON.stringify(ci)}`)
      }
      if (!ci.steps.some((s) => s.workingDirectory === 'website' && s.cmd === 'npm run build')) {
        throw new Error('workingDirectory step should still be kept in steps[]')
      }
      const sniffed = sniffLayeredCommands(dir)
      if (sniffed.quickTest !== 'cargo test --workspace' || sniffed.build !== 'cargo build --release') {
        throw new Error(`root Rust ecosystem command should beat alphabetically-first Node workflow: ${JSON.stringify(sniffed)}`)
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // C6: Cargo 入口、去误提级、CJK 唯一 ID、生态亲和、分层测试邻近与双向最深前缀匹配
  cases.push(['multistack-scale-c6: Cargo 入口、去误提级、CJK ID、生态亲和、测试邻近与最深前缀匹配', async () => {
    const idZh1 = deriveFeatureId('订单管理', 'src/orders/index.ts')
    const idZh2 = deriveFeatureId('用户权限', 'src/auth/index.ts')
    const idZhNoPath1 = deriveFeatureId('订单管理', '')
    const idZhNoPath2 = deriveFeatureId('用户权限', '')
    if (idZh1 === 'feature' || idZh2 === 'feature' || idZh1 === idZh2 || idZhNoPath1 === idZhNoPath2) {
      throw new Error(`CJK deriveFeatureId collided: ${idZh1}, ${idZh2}, ${idZhNoPath1}, ${idZhNoPath2}`)
    }
    const idIdx1 = deriveFeatureId('index', 'src/auth/index.ts')
    const idIdx2 = deriveFeatureId('index', 'src/billing/index.ts')
    if (idIdx1 === 'index' || idIdx2 === 'index' || idIdx1 === idIdx2) {
      throw new Error(`generic stem deriveFeatureId collided: ${idIdx1}, ${idIdx2}`)
    }

    // 分层目录邻近约束
    const genericHits = matchTestsForSourceFile('packages/a/src/index.ts', [
      'packages/a/src/index.test.ts',
      'packages/a/tests/index.test.ts',
      'packages/b/tests/index.test.ts',
      'src/other/index.test.ts',
    ])
    if (genericHits.length !== 2 || genericHits.some((t) => t.startsWith('packages/b') || t.startsWith('src/other'))) {
      throw new Error(`generic stem proximity mismatch: ${JSON.stringify(genericHits)}`)
    }
    const regularHits = matchTestsForSourceFile('src/App.tsx', [
      'tests/app.test.tsx',
      'packages/other/tests/app.test.tsx',
      'app_test.go',
    ])
    if (regularHits.length !== 1 || regularHits[0] !== 'tests/app.test.tsx') {
      throw new Error(`regular stem proximity mismatch: ${JSON.stringify(regularHits)}`)
    }

    // 命令生态亲和
    if (isCommandScopedToFeature('cargo test', { modules: ['src/app.ts'] })) {
      throw new Error('cargo test must not bind to TypeScript feature')
    }
    if (!isCommandScopedToFeature('npm test', { modules: ['src/app.ts'] })) {
      throw new Error('npm test should bind to TypeScript feature')
    }

    // 最深专属目录前缀匹配（消除 20 文件截断漏配，不跨包误归属）
    const fm = {
      version: 2,
      features: [
        { id: 'auth', name: 'Auth', entrypoints: ['packages/auth/src/index.ts'], modules: ['packages/auth/src/a.ts'], verificationTools: [], testRefs: [] },
        { id: 'billing', name: 'Billing', entrypoints: ['packages/billing/src/index.ts'], modules: ['packages/billing/src/b.ts'], verificationTools: [], testRefs: [] },
      ],
    }
    const aff = findAffectedFeatures(fm, ['packages/auth/src/extra-25.ts', 'docs/unrelated.md'])
    if (aff.matchedFeatures.length !== 1 || aff.matchedFeatures[0].id !== 'auth' || !aff.unmatchedFiles.includes('docs/unrelated.md')) {
      throw new Error(`deepest prefix match failed: ${JSON.stringify(aff)}`)
    }

    // Cargo.toml [lib].path / [[bin]].path 与 buildBusinessFlows 去误提级
    const dir = tmpProject({
      'Cargo.toml': '[package]\nname = "forge-rs"\nversion = "0.1.0"\n\n[lib]\npath = "src/core_lib.rs"\n\n[[bin]]\nname = "forge-cli"\npath = "src/bin/cli.rs"\n',
      'src/core_lib.rs': 'pub fn run() {}\n',
      'src/bin/cli.rs': 'fn main() {}\n',
      'src/pipelines/etl.ts': 'export const etl = 1\n',
      'src/workers/sync.ts': 'export const sync = 1\n',
      'src/components/Button.tsx': 'export const Button = () => null\n',
      'src/pages/index.tsx': 'export default function Home() { return null }\n',
    })
    try {
      const cargoEnt = parseCargoTomlEntrypoints(readFileSync(join(dir, 'Cargo.toml'), 'utf8'), '', dir)
      if (!cargoEnt.libs.includes('src/core_lib.rs') || !cargoEnt.bins.some((b) => b.name === 'forge-cli' && b.file === 'src/bin/cli.rs')) {
        throw new Error(`parseCargoTomlEntrypoints failed: ${JSON.stringify(cargoEnt)}`)
      }
      const map = await generateRepoMap(dir)
      if (!map.entrypoints.includes('src/core_lib.rs') || !map.cliEntrypoints.some((c) => c.name === 'forge-cli')) {
        throw new Error(`repo-map missed Cargo entrypoints: ${JSON.stringify({ ep: map.entrypoints, cli: map.cliEntrypoints })}`)
      }
      const bf = buildBusinessFlows(dir, [
        { rel: 'src/pipelines/etl.ts' },
        { rel: 'src/workers/sync.ts' },
        { rel: 'src/components/Button.tsx' },
        { rel: 'src/pages/index.tsx' },
      ], [], [])
      if (bf.surfaces.jobs.includes('src/pipelines/etl.ts') || !bf.surfaces.jobs.includes('src/workers/sync.ts')) {
        throw new Error(`pipelines/ should not be misclassified as job: ${JSON.stringify(bf.surfaces.jobs)}`)
      }
      if (bf.surfaces.ui.includes('src/components/Button.tsx') || !bf.surfaces.ui.includes('src/pages/index.tsx')) {
        throw new Error(`scattered UI component should not be promoted over page entry: ${JSON.stringify(bf.surfaces.ui)}`)
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])

  // C7: Git 索引合并未跟踪、两阶段有界预算报 truncated、测试/夹具 0.45x 降权与必出 totalRepoFiles
  cases.push(['multistack-scale-c7: doc-locator 无截断索引合并未跟踪、两阶段有界预算与夹具降权双向断言', () => {
    const files = {
      'src/billing/invoice.ts': 'export function calcInvoiceTotal(x: number) { return x * 2 }\n',
      'tests/billing/invoice.test.ts': 'export function calcInvoiceTotal(x: number) { return x * 2 }\n',
      'fixtures/billing/invoice.ts': 'export function calcInvoiceTotal(x: number) { return x * 2 }\n',
      'docs/billing.md': '# Billing Guide\n\nDetailed calcInvoiceTotal specification.\n',
    }
    for (let i = 0; i < 12; i += 1) {
      files[`src/mod${i}/alpha${i}.ts`] = `export function helper_${i}() { return ${i} }\n`
    }
    const dir = tmpProject(files)
    gitInit(dir)
    gitCommitFast(dir, 'chore: init c7')
    try {
      // 合并未跟踪新建文件（零子进程）
      writeFiles(dir, {
        'docs/specs/261129-untracked-demo-spec.md': '# Untracked Spec\n\nUnique untracked token ZYX_UNTRACKED_99.\n',
      })
      const untrackedRes = locateDocuments(dir, { query: 'ZYX_UNTRACKED_99', scope: 'all', limit: 5 })
      if (typeof untrackedRes.truncated !== 'boolean' || typeof untrackedRes.totalRepoFiles !== 'number' || untrackedRes.totalRepoFiles < 17) {
        throw new Error(`missing truncated/totalRepoFiles: ${JSON.stringify({ t: untrackedRes.truncated, n: untrackedRes.totalRepoFiles })}`)
      }
      if (!untrackedRes.slices.some((s) => s.relPath === 'docs/specs/261129-untracked-demo-spec.md')) {
        throw new Error(`failed to locate untracked file in git repo: ${JSON.stringify(untrackedRes.slices)}`)
      }

      // 测试/夹具 0.45x 降权：真实源码 src/billing/invoice.ts 排在 test 与 fixture 前面
      const rankRes = locateDocuments(dir, { symbol: 'calcInvoiceTotal', scope: 'src', limit: 5 })
      if (rankRes.slices.length < 2 || rankRes.slices[0].relPath !== 'src/billing/invoice.ts') {
        throw new Error(`source file should outrank test/fixture: ${JSON.stringify(rankRes.slices.map((s) => [s.relPath, s.score]))}`)
      }
      const testSlice = rankRes.slices.find((s) => s.relPath === 'tests/billing/invoice.test.ts')
      if (testSlice && testSlice.score >= rankRes.slices[0].score) {
        throw new Error(`test file was not downweighted: src=${rankRes.slices[0].score}, test=${testSlice.score}`)
      }

      // 两阶段有界预算：非路径命中全文回退受 maxContentFallbackFiles 限制时必须诚实报告 truncated: true
      const boundedRes = locateDocuments(dir, {
        symbol: 'calcInvoiceTotal',
        scope: 'src',
        maxContentFallbackFiles: 3,
      })
      if (boundedRes.truncated !== true) {
        throw new Error(`expected truncated=true when phase2 exceeds budget: ${JSON.stringify({ truncated: boundedRes.truncated, scanned: boundedRes.scannedFiles })}`)
      }
      return true
    } finally {
      rmTree(dir)
    }
  }])
}
