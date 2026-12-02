/**
 * injections-data-deentropy-visual-freshness.mjs —— Slice E2 (`deentropy-visual-freshness`, Issue #272)
 * 10 条专属故障注入复验数据表（I1201..I1210，自动由 injections-data.mjs 发现加载）。
 */

export const INJECTIONS_DEENTROPY_VISUAL_FRESHNESS = [
  {
    id: 'I1201',
    what: 'C1 static-analyzer-git: 破坏 >30 文件大批量提交过滤导致噪声污染 churn/coChanges',
    file: 'kit/skills/lib/static-analyzer-git.mjs',
    alsoDropIn: ['.agents/skills/lib/static-analyzer-git.mjs'],
    from: '      if (curFiles.size > MAX_COCHANGE_COMMIT_FILES) {',
    to: '      if (curFiles.size > 999999) {',
    expect: '[SliceE2-C1]',
  },
  {
    id: 'I1202',
    what: 'C1 static-analyzer: 破坏 shouldWriteCache gitMeta 缺失升级触发',
    file: 'kit/skills/lib/static-analyzer.mjs',
    alsoDropIn: ['.agents/skills/lib/static-analyzer.mjs'],
    from: '  const needGitMetaWrite = Boolean(nextGitMeta && (!cacheState.gitMeta || cacheState.gitMeta.headSha !== currentHeadSha))',
    to: '  const needGitMetaWrite = false',
    expect: '[SliceE2-C1]',
  },
  {
    id: 'I1203',
    what: 'C2 entropy-signals: 破坏 activity < 2 稳定老代码跳过守卫导致误报',
    file: 'kit/skills/lib/entropy-signals.mjs',
    alsoDropIn: ['.agents/skills/lib/entropy-signals.mjs'],
    from: '  if (activity < 2) return { score: 0, active: false, activity }',
    to: '  if (activity < 0) return { score: 0, active: false, activity }',
    expect: '[SliceE2-C2]',
  },
  {
    id: 'I1204',
    what: 'C3 static-gates-comment-hygiene: 恢复 changedFilesMap.size < 2 早退漏检单文件闭合 3 节点环',
    file: 'kit/skills/lib/static-gates-comment-hygiene.mjs',
    alsoDropIn: ['.agents/skills/lib/static-gates-comment-hygiene.mjs'],
    from: '  if (!repoRoot && changedFilesMap.size < 2) return []',
    to: '  if (changedFilesMap.size < 2) return []',
    expect: '[SliceE2-C3]',
  },
  {
    id: 'I1210',
    what: 'C10 flow-lifecycle-hooks: 绕过外环 verify 高风险过时验证工具阻断',
    file: 'kit/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs',
    alsoDropIn: ['.agents/skills/dev-flow/scripts/flow-lifecycle-hooks.mjs'],
    from: '  if (staleHigh.length === 0) return { ok: true, skipped: false, checked: highTools.length, staleTools: [] }',
    to: '  if (staleHigh.length >= 0) return { ok: true, skipped: false, checked: highTools.length, staleTools: [] }',
    expect: '[SliceE2-C10]',
  },
]
