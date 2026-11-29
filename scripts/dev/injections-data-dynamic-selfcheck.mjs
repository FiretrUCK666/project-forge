/**
 * injections-data-dynamic-selfcheck.mjs —— PR 动态场景自查与跨平台富链接工单关联故障注入验证集（I1281–I1284）。
 *
 * 自动被 `scripts/dev/injections-data.mjs` 发现加载；所有 `kit/skills/` 目标同步注入 `.agents/skills/`。
 */

export const INJECTIONS_DYNAMIC_SELFCHECK = [
  {
    id: 'I1281',
    what: 'pr-selfcheck.mjs: 复合安全/凭据条款绕过 !hasNoSecrets 门禁导致未验证纯文档 PR 误勾 [x]',
    file: 'kit/skills/lib/pr-selfcheck.mjs',
    alsoDropIn: ['.agents/skills/lib/pr-selfcheck.mjs'],
    from: "  if (/(?:敏感|凭据|密钥|本机路径|\\b(?:secrets?|credentials?|tokens?|keys?)\\b)/i.test(t)) {\n    if (!s.hasNoSecrets) return full",
    to: "  if (/(?:敏感|凭据|密钥|本机路径|\\b(?:secrets?|credentials?|tokens?|keys?)\\b)/i.test(t)) {\n    if (false && !s.hasNoSecrets) return full",
    expect: '[E8-C2]',
  },
  {
    id: 'I1282',
    what: 'pr-selfcheck.mjs: 破坏三轴动态自查追加导致 UI 视觉/故障注入/单向门条款丢失',
    file: 'kit/skills/lib/pr-selfcheck.mjs',
    alsoDropIn: ['.agents/skills/lib/pr-selfcheck.mjs'],
    from: '  const axisItems = buildDynamicAxisItems(s)',
    to: '  const axisItems = []',
    expect: '[E8-C3]',
  },
  {
    id: 'I1283',
    what: 'platform-registry.mjs: buildIssueWebUrl 忽略自建路径或继承 ssh:// 端口导致 404/非法端口 URL',
    file: 'kit/skills/lib/platform-registry.mjs',
    alsoDropIn: ['.agents/skills/lib/platform-registry.mjs'],
    from: '  const isHttpTarget = /^https?:\\/\\//i.test(rawTargetUrl)',
    to: '  const isHttpTarget = true',
    expect: '[E8-C4]',
  },
  {
    id: 'I1284',
    what: 'github-parse.mjs: parseBodyRelations 未隔离富链接展示标题段导致误提取标题内 #M 为关单号',
    file: 'kit/skills/lib/github-parse.mjs',
    alsoDropIn: ['.agents/skills/lib/github-parse.mjs'],
    from: '      const splitIdx = m[1].search(displaySplitRe)\n      const refSeg = splitIdx >= 0 ? m[1].slice(0, splitIdx) : m[1]',
    to: '      const splitIdx = -1\n      const refSeg = splitIdx >= 0 ? m[1].slice(0, splitIdx) : m[1]',
    expect: '[E8-C4]',
  },
]
