/**
 * fixtures-static-analyzer.mjs —— Milestone B Slice 1 (`zero-token-static-analyzer`, C1..C4)
 * 覆盖 7 类异构仓库栈（空仓、Node/TS 单仓与 Monorepo、Python/Go/Rust、Prisma/SQL、前端 UI、
 * CI 密集、非 JS 无清单）的正反双向行为断言。
 */

import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { EXIT, gitCommitFast, gitInit, gitSync, rmTree, tmpProject } from './fixtures-helpers.mjs'
import { findSccs } from '../../kit/skills/lib/doc-graph.mjs'
import { extractImportsForArch, resolveGoModules, resolveLocalImportTarget } from '../../kit/skills/lib/import-graph.mjs'
import { scanCircularImports, scanDeadProdLibModules, scanDuplicateExportDefs } from './preflight-kernel-parity.mjs'

async function loadAnalyzerMods() {
  const analyzer = await import('../../kit/skills/lib/static-analyzer.mjs')
  const materiality = await import('../../kit/skills/lib/diff-materiality.mjs')
  return { analyzer, materiality }
}

export function registerStaticAnalyzerCases(cases) {
  cases.push(['[StaticAnalyzer-C1] import-graph 复用与 doc-graph findSccs 导出保持正反语义一致', async () => {
    const dir = tmpProject({
      'go.mod': 'module example.com/acme\n\ngo 1.22\n',
      'internal/a/a.go': 'package a\nimport "example.com/acme/internal/b"\nfunc A() { _ = b.B }\n',
      'internal/b/b.go': 'package b\nfunc B() {}\n',
      'src/app.ts': 'import { run } from "./svc.js"\n// import { ghost } from "./ghost.js"\nexport const x = run()\n',
      'src/svc.ts': 'export function run() { return 1 }\n',
    })
    try {
      const goMods = resolveGoModules(dir)
      if (goMods.length !== 1 || goMods[0].mod !== 'example.com/acme') {
        return `resolveGoModules 结果异常: ${JSON.stringify(goMods)}`
      }
      const goImps = extractImportsForArch('internal/a/a.go', readFileSync(join(dir, 'internal/a/a.go'), 'utf8'), goMods)
      const fileSet = new Set(['internal/a/a.go', 'internal/b/b.go', 'src/app.ts', 'src/svc.ts'])
      const goTarget = resolveLocalImportTarget(goImps[0]?.candidates ?? [], fileSet)
      if (goTarget !== 'internal/b/b.go') return `Go 本地包映射失败: ${goTarget}`

      const tsImps = extractImportsForArch('src/app.ts', readFileSync(join(dir, 'src/app.ts'), 'utf8'), goMods)
      if (tsImps.length !== 1) return `注释中伪 import 未被剥离: ${JSON.stringify(tsImps)}`
      const tsTarget = resolveLocalImportTarget(tsImps[0].candidates, fileSet)
      if (tsTarget !== 'src/svc.ts') return `TS .js -> .ts 解析失败: ${tsTarget}`

      const sccs = findSccs(new Set(['a', 'b', 'c']), new Map([['a', new Set(['b'])], ['b', new Set(['a'])], ['c', new Set()]]))
      if (sccs.length !== 1 || sccs[0].join(',') !== 'a,b') return `findSccs 异常: ${JSON.stringify(sccs)}`
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[StaticAnalyzer-C1] 栈2 Node/TS Monorepo：耦合/SCC环/Git热度/仓外增量缓存命中失效与损坏自愈且工作区零污染', async () => {
    const dir = tmpProject({
      'package.json': JSON.stringify({ name: 'mono', workspaces: ['packages/*'] }, null, 2),
      'packages/core/a.ts': 'import { b } from "./b.js"\nexport function a() { return b() }\n',
      'packages/core/b.ts': 'import { a } from "./a.js"\nexport function b() { return a() }\n',
      'packages/api/routes.ts': 'import { handle } from "./controller.js"\nexport const route = () => handle()\n',
      'packages/api/controller.ts': 'import { runService } from "./service.js"\nexport const handle = () => runService()\n',
      'packages/api/service.ts': 'import { queryRepo } from "./repo.js"\nexport const runService = () => queryRepo()\n',
      'packages/api/repo.ts': 'import { a } from "../core/a.js"\nexport const queryRepo = () => a()\n',
    })
    try {
      gitInit(dir, { branch: 'main', message: 'feat: initial monorepo' })
      writeFileSync(join(dir, 'packages/api/service.ts'), 'import { queryRepo } from "./repo.js"\nexport const runService = () => queryRepo() + 1\n')
      gitCommitFast(dir, 'fix: bump service')

      const { analyzer } = await loadAnalyzerMods()
      const cachePath = analyzer.resolveAnalysisCachePath(dir)
      if (!cachePath.replace(/\\/g, '/').includes('/.git/project-forge-flow/analysis-cache.json')) {
        return `Git 仓缓存路径未落在 gitCommonDir 仓外目录: ${cachePath}`
      }

      const first = await analyzer.analyzeRepoStatic(dir)
      if (first.cycles.length !== 1 || first.cycles[0].nodes.length !== 2) {
        return `应识别 packages/core 双向环，实际: ${JSON.stringify(first.cycles)}`
      }
      if (!first.coupling['packages/core/a.ts']?.inCycle || first.coupling['packages/core/a.ts'].fanIn < 2) {
        return `耦合指标异常: ${JSON.stringify(first.coupling['packages/core/a.ts'])}`
      }
      if ((first.churn['packages/api/service.ts']?.commits ?? 0) < 2) {
        return `Git 热度统计异常: ${JSON.stringify(first.churn['packages/api/service.ts'])}`
      }
      if (first.cacheStats.misses < 6 || first.cacheStats.hits !== 0 || !existsSync(cachePath)) {
        return `首次分析缓存统计异常: ${JSON.stringify(first.cacheStats)}`
      }

      const second = await analyzer.analyzeRepoStatic(dir)
      if (second.cacheStats.misses !== 0 || second.cacheStats.hits < 6) {
        return `二次分析应全量命中缓存，实际: ${JSON.stringify(second.cacheStats)}`
      }

      // 修改单个文件触发局部失效（blobSha/mtime 变更）
      writeFileSync(join(dir, 'packages/api/repo.ts'), 'import { a } from "../core/a.js"\nexport const queryRepo = () => a() + 2\nexport const extraSym = 42\n')
      const third = await analyzer.analyzeRepoStatic(dir)
      if (third.cacheStats.misses !== 1 || third.cacheStats.hits < 5) {
        return `单文件修改应精确触发 1 次局部失效，实际: ${JSON.stringify(third.cacheStats)}`
      }
      const repoNode = third.nodes.find((n) => n.id === 'packages/api/repo.ts')
      if (!repoNode?.symbols?.includes('extraSym')) return '缓存失效后未重新解析新增符号 extraSym'

      // 恢复工作区后验证损坏缓存自愈 + 工作区 git status 为空
      gitSync(dir, ['checkout', '--', 'packages/api/repo.ts'])
      writeFileSync(cachePath, '{corrupt json', 'utf8')
      const healed = await analyzer.analyzeRepoStatic(dir)
      if (!healed.cacheStats.recovered || healed.cacheStats.misses < 6) {
        return `损坏缓存未自动忽略并重建: ${JSON.stringify(healed.cacheStats)}`
      }
      const st = gitSync(dir, ['status', '--porcelain'], { encoding: 'utf8' })
      if ((st.stdout ?? '').trim() !== '') return `仓外缓存污染了工作区: ${st.stdout}`
      return true
    } finally {
      rmTree(dir)
    }
  }])

  cases.push(['[StaticAnalyzer-C3] 栈7 非JS无清单与3-dot Materiality：Schema必触发、文档/锁/R100跳过、1-hop邻域与有界hunk', async () => {
    const nonJsDir = tmpProject({
      'Makefile': 'build:\n\t@echo ok\n',
      'bin/run.sh': '#!/bin/sh\necho hi\n',
    })
    const gitDir = tmpProject({
      'src/core.js': 'export const core = () => 1\n',
      'src/caller.js': 'import { core } from "./core.js"\nexport const call = () => core()\n',
      'src/unrelated.js': 'export const u = 0\n',
      'src/move_me.js': 'export const stable = "exact-same-content-for-r100"\n',
      'README.md': '# Hello\n',
      'package-lock.json': '{"lockfileVersion": 3}\n',
      'prisma/schema.prisma': 'model Item { id Int @id }\n',
    })
    try {
      const { analyzer, materiality } = await loadAnalyzerMods()
      const nonJsCache = analyzer.resolveAnalysisCachePath(nonJsDir)
      if (!nonJsCache.replace(/\\/g, '/').endsWith('/.worktrees/.state/analysis-cache.json')) {
        return `非 Git 仓缓存回退路径异常: ${nonJsCache}`
      }
      const nonJsDiff = await materiality.computePrDiffContext(nonJsDir)
      if (!nonJsDiff.degraded || nonJsDiff.hasMaterialChanges) {
        return `非 Git 仓 3-dot 差异应优雅降级: ${JSON.stringify(nonJsDiff)}`
      }

      gitInit(gitDir, { branch: 'main', message: 'init' })
      gitSync(gitDir, ['checkout', '-b', 'feat/pr-check'])
      // 先仅做非实质改动（文档 + 锁文件 + R100 纯重命名）
      writeFileSync(join(gitDir, 'README.md'), '# Updated docs\n')
      writeFileSync(join(gitDir, 'package-lock.json'), '{"lockfileVersion": 3, "name": "x"}\n')
      gitSync(gitDir, ['mv', 'src/move_me.js', 'src/moved_exact.js'])
      gitCommitFast(gitDir, 'docs: non-material edits')

      // 在 main 上新增无关提交，验证 3-dot merge-base...HEAD 不误把 main 改动算进来
      gitSync(gitDir, ['checkout', 'main'])
      writeFileSync(join(gitDir, 'src/unrelated.js'), 'export const u = 999\n')
      gitCommitFast(gitDir, 'chore: main moved ahead')
      gitSync(gitDir, ['checkout', 'feat/pr-check'])

      const skipCtx = await materiality.computePrDiffContext(gitDir, { baseRef: 'main', headRef: 'HEAD' })
      if (skipCtx.hasMaterialChanges || skipCtx.materialFiles.length !== 0) {
        return `纯文档/锁文件/R100 且 main 独立提交不应触发实质变更: ${JSON.stringify(skipCtx)}`
      }
      if (skipCtx.skippedFiles.length < 3) {
        return `应记录 3 个被跳过非实质文件，实际: ${JSON.stringify(skipCtx.skippedFiles)}`
      }

      // 追加 Schema 迁移与核心模块变更 -> 验证 Schema 必触发 + 1-hop 邻域 + 有界 hunk
      const bigBody = ['export const core = () => 2', ...Array.from({ length: 60 }, (_, i) => `export const line${i} = ${i}`)].join('\n') + '\n'
      writeFileSync(join(gitDir, 'src/core.js'), bigBody)
      writeFileSync(join(gitDir, 'prisma/schema.prisma'), 'model Item { id Int @id\n name String }\n')
      gitCommitFast(gitDir, 'feat: schema and core update')

      const analysis = await analyzer.analyzeRepoStatic(gitDir)
      const matCtx = await materiality.computePrDiffContext(gitDir, {
        baseRef: 'main', headRef: 'HEAD', analysis, maxLinesPerFile: 12, maxTotalLines: 20,
      })
      if (!matCtx.hasMaterialChanges || !matCtx.mandatoryFiles.includes('prisma/schema.prisma')) {
        return `Schema 文件应作为 mandatory 必触发: ${JSON.stringify(matCtx)}`
      }
      if (matCtx.materialFiles.includes('src/unrelated.js')) {
        return '3-dot merge-base...HEAD 误包含了 main 分支独立提交的文件'
      }
      if (!matCtx.impactedOneHop.includes('src/caller.js')) {
        return `1-hop 邻域应包含引用方 src/caller.js，实际: ${JSON.stringify(matCtx.impactedOneHop)}`
      }
      if (matCtx.hunks.totalLines > 20 || !matCtx.hunks.truncated) {
        return `有界 hunk 截断未生效: ${JSON.stringify(matCtx.hunks)}`
      }
      return true
    } finally {
      rmTree(nonJsDir)
      rmTree(gitDir)
    }
  }])
}

