/**
 * injections-data-collab-prose-unfurl.mjs —— Slice E9 协作文案人话化、自由工程表达与 GitHub 原生工单卡片故障注入验证集（I_E9_1–I_E9_7）。
 *
 * 自动被 `scripts/dev/injections-data.mjs` 发现加载；所有 `kit/skills/` 目标同步注入 `.agents/skills/`。
 */

export const INJECTIONS_COLLAB_PROSE_UNFURL = [
  {
    id: 'I_E9_1',
    what: 'platform-registry.mjs: 将 GITHUB_PROVIDER.unfurlsBareIssueUrl 篡改为 false 破坏 GitHub 原生工单卡片',
    file: 'kit/skills/lib/platform-registry.mjs',
    alsoDropIn: ['.agents/skills/lib/platform-registry.mjs'],
    from: "  defaultWebHost: 'github.com',\n  issueWebPathSegment: '/issues/',\n  blobWebPathSegment: '/blob/',\n  selfHostedIssueWebPathSegment: null,\n  supportsAlphanumericIssueId: false,\n  unfurlsBareIssueUrl: true,",
    to: "  defaultWebHost: 'github.com',\n  issueWebPathSegment: '/issues/',\n  blobWebPathSegment: '/blob/',\n  selfHostedIssueWebPathSegment: null,\n  supportsAlphanumericIssueId: false,\n  unfurlsBareIssueUrl: false,",
    expect: '[E9-C1]',
  },
  {
    id: 'I_E9_2',
    what: 'pr-selfcheck.mjs: 将字面量换行折叠移回宿主机路径脱敏之前导致 Windows \\r/\\n 目录段逃逸',
    file: 'kit/skills/lib/pr-selfcheck.mjs',
    alsoDropIn: ['.agents/skills/lib/pr-selfcheck.mjs'],
    from: "  s = s\n    .replace(/[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f]/g, '')\n    .replace(/[\\r\\n\\t]+/g, ' ')",
    to: "  s = s\n    .replace(/[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f]/g, '')\n    .replace(/\\\\r\\\\n|\\\\r|\\\\n/g, ' ')\n    .replace(/[\\r\\n\\t]+/g, ' ')",
    expect: '[E9-C2]',
  },
  {
    id: 'I_E9_3',
    what: 'cli.mjs: 绕过 resolveTextOrFileOption 的 --note/--note-file 互斥校验',
    file: 'kit/skills/lib/cli.mjs',
    alsoDropIn: ['.agents/skills/lib/cli.mjs'],
    from: '  if (hasText && hasFile) {',
    to: '  if (false && hasText && hasFile) {',
    expect: '[E9-C3]',
  },
  {
    id: 'I_E9_4',
    what: 'collab-sync.mjs: 返工/同轮更新覆盖首提 pf:author-prose 人话块',
    file: 'kit/skills/lib/collab-sync.mjs',
    alsoDropIn: ['.agents/skills/lib/collab-sync.mjs'],
    from: "      const resolvedAuthorNote = stage === 'reworked'\n        ? existingProse\n        : (existingProse || authorNote)",
    to: '      const resolvedAuthorNote = authorNote',
    expect: '[E9-C4]',
  },
  {
    id: 'I_E9_5',
    what: 'pr-template-hydrate.mjs: 跳过围栏外 #/## 标题降级为 ### 导致撕裂 PR 节边界',
    file: 'kit/skills/lib/pr-template-hydrate.mjs',
    alsoDropIn: ['.agents/skills/lib/pr-template-hydrate.mjs'],
    from: "    out.push(stripped.replace(/^(\\s*)#{1,2}(\\s+)/, '$1###$2'))",
    to: '    out.push(stripped)',
    expect: '[E9-C4]',
  },
  {
    id: 'I_E9_6',
    what: 'collab-render.mjs: renderNarrativeField 多行退化为单行列表项',
    file: 'kit/skills/lib/collab-render.mjs',
    alsoDropIn: ['.agents/skills/lib/collab-render.mjs'],
    from: "  if (!clean.includes('\\n')) return [`- **${label}**：${clean}`]\n  const prefix = String(headingPrefix ?? '####').trim() || '####'\n  return ['', `${prefix} ${heading || label}`, '', clean]",
    to: '  return [`- **${label}**：${clean}`]',
    expect: '[E9-C5]',
  },
  {
    id: 'I_E9_7',
    what: 'review-comment-render.mjs: 遗漏 Must Fix 的 repro/impact 明细渲染',
    file: 'kit/skills/lib/review-comment-render.mjs',
    alsoDropIn: ['.agents/skills/lib/review-comment-render.mjs'],
    from: "        if (m.repro) lines.push(`   - **复现与漏测原因**：${m.repro}`)\n        if (m.rootCause) lines.push(`   - **根因**：${m.rootCause}`)\n        if (m.impact) lines.push(`   - **影响**：${m.impact}`)",
    to: "        if (m.rootCause) lines.push(`   - **根因**：${m.rootCause}`)",
    expect: '[E9-C5]',
  },
]
