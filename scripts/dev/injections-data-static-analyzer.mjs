/**
 * injections-data-static-analyzer.mjs —— Milestone B Slice 1 (`zero-token-static-analyzer`, C1..C4)
 * 故障注入复验数据表（I1001-I1006）。
 */

export const INJECTIONS_STATIC_ANALYZER = [
  {
    id: 'I1001',
    what: 'C1 static-analyzer: 破坏 isCacheEntryFresh 使变更文件错误复用旧缓存而不失效',
    file: 'kit/skills/lib/static-analyzer.mjs',
    alsoDropIn: ['.agents/skills/lib/static-analyzer.mjs'],
    from: 'function isCacheEntryFresh(cached, { blobSha, mtimeMs, size }) {\n  if (!cached || typeof cached !== \'object\') return false\n  if (cached.size !== size) return false\n  if (blobSha) return cached.blobSha === blobSha\n  return !cached.blobSha && cached.mtimeMs === mtimeMs\n}',
    to: 'function isCacheEntryFresh(cached) {\n  return Boolean(cached && typeof cached === \'object\')\n}',
    expect: '[StaticAnalyzer-C1]',
  },
  {
    id: 'I1004',
    what: 'C3 diff-materiality: 绕过 SCHEMA_MIGRATION_RE 必触发门控导致 Schema 迁移未标记 mandatory',
    file: 'kit/skills/lib/diff-materiality.mjs',
    alsoDropIn: ['.agents/skills/lib/diff-materiality.mjs'],
    from: '    if (SCHEMA_MIGRATION_RE.test(file)) {',
    to: '    if (false && SCHEMA_MIGRATION_RE.test(file)) {',
    expect: '[StaticAnalyzer-C3]',
  },
  {
    id: 'I1005',
    what: 'C3 diff-materiality: 绕过 LOCKFILE_NAMES 过滤导致纯锁文件改动被误判为实质变更',
    file: 'kit/skills/lib/diff-materiality.mjs',
    alsoDropIn: ['.agents/skills/lib/diff-materiality.mjs'],
    from: '    if (LOCKFILE_NAMES.has(baseName)) {',
    to: '    if (false && LOCKFILE_NAMES.has(baseName)) {',
    expect: '[StaticAnalyzer-C3]',
  },
]
