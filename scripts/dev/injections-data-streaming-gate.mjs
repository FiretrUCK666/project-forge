/**
 * injections-data-streaming-gate.mjs —— 流式大文件计量、语言作用域门禁与 edit-gate 契约故障注入（I1351–I1356）。
 */

export const INJECTIONS_STREAMING_GATE = [
  {
    id: 'I1351',
    what: 'C1 static-analyzer: 恢复 >512KB 源码静默丢弃分支导致超大文件漏报',
    file: 'kit/skills/lib/static-analyzer.mjs',
    alsoDropIn: ['.agents/skills/lib/static-analyzer.mjs'],
    from: '  const validTextFiles = listedFiles.filter((f) => !f.isBinary && !isStaticAnalysisExcludedPath(f.rel))',
    to: '  const validTextFiles = listedFiles.filter((f) => !f.isBinary && f.size <= MAX_ANALYZE_FILE_BYTES && !isStaticAnalysisExcludedPath(f.rel))',
    expect: '[SG-C1]',
  },
  {
    id: 'I1352',
    what: 'C1 entropy-signals: 破坏流式计行回退导致 >512KB 源码行数归零',
    file: 'kit/skills/lib/entropy-signals.mjs',
    alsoDropIn: ['.agents/skills/lib/entropy-signals.mjs'],
    from: '  if (!m || m.isBinary) return { lines: 0, truncatedAnalysis: false }',
    to: '  if (!m || m.isBinary || m.truncatedAnalysis) return { lines: 0, truncatedAnalysis: false }',
    expect: '[SG-C1]',
  },
  {
    id: 'I1353',
    what: 'C2 static-gates: 放宽 matchesTestSkipRule 的 C/C++ GoogleTest 作用域导致跨语言失准',
    file: 'kit/skills/lib/static-gates.mjs',
    alsoDropIn: ['.agents/skills/lib/static-gates.mjs'],
    from: '  const langRule = prof?.langScope ? LANG_STATIC_RULES[prof.langScope] : null',
    to: '  const langRule = null',
    expect: '[SG-C2]',
  },
  {
    id: 'I1354',
    what: 'C2 static-gates-lexer: 关闭注释内 Markdown 围栏代码块跳过导致示例代码误报死代码',
    file: 'kit/skills/lib/static-gates-lexer.mjs',
    alsoDropIn: ['.agents/skills/lib/static-gates-lexer.mjs'],
    from: '          if (COMMENT_FENCE_RE.test(trimmed)) { inFence = !inFence; continue }',
    to: '          if (false && COMMENT_FENCE_RE.test(trimmed)) { inFence = !inFence; continue }',
    expect: '[SG-C2]',
  },
  {
    id: 'I1355',
    what: 'C3 edit-gate-scope: 关闭 taskLedger.baseSha 优先分支导致吞入过期分支历史',
    file: 'kit/skills/dev-edit/scripts/edit-gate-scope.mjs',
    alsoDropIn: ['.agents/skills/dev-edit/scripts/edit-gate-scope.mjs'],
    from: '  if (taskLedger?.baseSha) {',
    to: '  if (false && taskLedger?.baseSha) {',
    expect: '[SG-C3]',
  },
  {
    id: 'I1356',
    what: 'C3 edit-gate: 恢复 oversized-allow: AGENTS.md 绕过净增棘轮漏洞',
    file: 'kit/skills/dev-edit/scripts/edit-gate.mjs',
    alsoDropIn: ['.agents/skills/dev-edit/scripts/edit-gate.mjs'],
    from: '            const withinExplicitMax = Boolean(exempt.exempt && Number.isFinite(exempt.maxBytes) && growth.cur.bytes <= exempt.maxBytes)',
    to: '            const withinExplicitMax = Boolean(exempt.exempt)',
    expect: '[SG-C3]',
  },
]
