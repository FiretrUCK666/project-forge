/**
 * injections-data-scale-analyzer-govern.mjs —— Slice E10A（`scale-analyzer-govern-deentropy`）核心防线故障注入点。
 */

export const INJECTIONS_SCALE_ANALYZER_GOVERN = [
  {
    id: 'I1301',
    what: '恢复 TEST_FILE_RE 全局 /i 标志导致 RateLimit.java 等生产类误判为测试文件',
    file: 'kit/skills/lib/ecosystem-registry.mjs',
    alsoDropIn: ['.agents/skills/lib/ecosystem-registry.mjs'],
    from: '(?:.*(?:${TEST_PATH_CORE_SOURCE}))`,\n)',
    to: "(?:.*(?:${TEST_PATH_CORE_SOURCE}))`,\n  'i',\n)",
    expect: 'TEST_FILE_RE false positive on',
    domain: 'scale-analyzer-govern',
  },
  {
    id: 'I1302',
    what: '将 static-gates-lexer.mjs 的 require.[A-Z] 放宽为 require.\\w+ 导致误放行 JS require.resolve/require.context',
    file: 'kit/skills/lib/static-gates-lexer.mjs',
    alsoDropIn: ['.agents/skills/lib/static-gates-lexer.mjs'],
    from: '|\\brequire\\.[A-Z]\\w*\\s*\\(|',
    to: '|\\brequire\\.\\w+\\s*\\(|',
    expect: 'hasBehavioralAssertion false positive on:',
    domain: 'scale-analyzer-govern',
  },
  {
    id: 'I1304',
    what: '破坏 doc-facts.mjs findCommandMissingNodeScripts 的 seg.cwd 工作目录拼接导致 cd <subdir> && node 误报缺失',
    file: 'kit/skills/lib/doc-facts.mjs',
    alsoDropIn: ['.agents/skills/lib/doc-facts.mjs'],
    from: "      : (seg.cwd ? posix.normalize(`${seg.cwd}/${cleanTok}`) : posix.normalize(cleanTok)).replace(/^\\.\\//, '')",
    to: "      : posix.normalize(cleanTok).replace(/^\\.\\//, '')",
    expect: 'valid cd+node script flagged missing',
    domain: 'scale-analyzer-govern',
  },
  {
    id: 'I1305',
    what: '破坏 preflight.mjs checkKitTrailingBlankLines 的 CRLF 检测正则导致 Windows 尾空行逃逸',
    file: 'scripts/dev/preflight.mjs',
    from: 'const TRAILING_BLANK_LINE_RE = /\\r?\\n[ \\t]*\\r?\\n+$/',
    to: 'const TRAILING_BLANK_LINE_RE = /\\n[ \\t]*\\n+$/',
    expect: 'CRLF trailing blank line not caught',
    domain: 'scale-analyzer-govern',
  },
  {
    id: 'I1306',
    what: '破坏 static-analyzer.mjs readAnalysisCacheOnlySync includeGraph:false 零建图直读路径',
    file: 'kit/skills/lib/static-analyzer.mjs',
    alsoDropIn: ['.agents/skills/lib/static-analyzer.mjs'],
    from: '  if (!includeGraph) {',
    to: '  if (false && !includeGraph) {',
    expect: 'includeGraph:false mismatch',
    domain: 'scale-analyzer-govern',
  },
]
