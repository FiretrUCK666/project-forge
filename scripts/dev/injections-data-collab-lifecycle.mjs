/**
 * injections-data-collab-lifecycle.mjs —— 切片 E1（Issue #271，C1–C8）核心判据故障注入验证集（I_E1_1–I_E1_8）。
 *
 * 自动被 `scripts/dev/injections-data.mjs` 发现加载；所有 `kit/skills/` 目标同步注入 `.agents/skills/`。
 */

export const INJECTIONS_COLLAB_LIFECYCLE = [
  {
    id: 'I_E1_1',
    what: 'plan-sync.mjs: 恢复在 pf:plan-summary 中输出重复假表或关闭围栏感知路径替换',
    file: 'kit/skills/lib/plan-sync.mjs',
    alsoDropIn: ['.agents/skills/lib/plan-sync.mjs'],
    from: "    `- **验收进度**：${criteriaText}`,\n  ].join('\\n')",
    to: "    `- **验收进度**：${criteriaText}`,\n    '',\n    '| 条款 | 状态 | 说明 |',\n  ].join('\\n')",
    expect: '[E1-C1]',
  },
  {
    id: 'I_E1_2',
    what: 'issue-quality.mjs: 恢复 criteria.slice(0, 8) 静默截断第 9 条起验收标准',
    file: 'kit/skills/lib/issue-quality.mjs',
    alsoDropIn: ['.agents/skills/lib/issue-quality.mjs'],
    from: '    criteria: [...criteria],',
    to: '    criteria: criteria.slice(0, 8),',
    expect: '[E1-C2]',
  },
  {
    id: 'I_E1_3',
    what: 'markdown-scan.mjs: normalizeEscapedNewlinesSafe 退化为全局正则破坏行内反引号与代码围栏',
    file: 'kit/skills/lib/markdown-scan.mjs',
    alsoDropIn: ['.agents/skills/lib/markdown-scan.mjs'],
    from: '  return scanLines(src)\n    .map((info) => (info.inFence ? info.line : expandEscapedNewlinesOutsideInlineCode(info.line)))\n    .join(\'\\n\')',
    to: '  return src.replace(/(?<![A-Za-z]:)\\\\n/g, \'\\n\')',
    expect: '[E1-C2]',
  },
  {
    id: 'I_E1_4',
    what: 'flow-merge.mjs: 丢弃 ledger.archivedDocRenames 与归档路径推导导致 renamedPaths 为空',
    file: 'kit/skills/dev-flow/scripts/flow-merge.mjs',
    alsoDropIn: ['.agents/skills/dev-flow/scripts/flow-merge.mjs'],
    from: '  const renamedPaths = collectMergedArchivedRenames(ledger, terminalFiles)',
    to: '  const renamedPaths = []',
    expect: '[E1-C3]',
  },
  {
    id: 'I_E1_5',
    what: 'pr-template-hydrate.mjs: updateChecklistByEvidence 解除 ## 自查 节限定误勾 ## 验收标准 复选框',
    file: 'kit/skills/lib/pr-template-hydrate.mjs',
    alsoDropIn: ['.agents/skills/lib/pr-template-hydrate.mjs'],
    from: "    if (classifyManagedHeading(sec.heading) !== 'selfCheck') return sec.text",
    to: "    if (false && classifyManagedHeading(sec.heading) !== 'selfCheck') return sec.text",
    expect: '[E1-C4]',
  },
  {
    id: 'I_E1_6',
    what: 'review-sync.mjs: 在双编号空间平台无条件过滤 n !== prNum 导致同号 Issue #1 丢评论',
    file: 'kit/skills/dev-review/scripts/review-sync.mjs',
    alsoDropIn: ['.agents/skills/dev-review/scripts/review-sync.mjs'],
    from: '      ...issueNums.filter((n) => !sharedNumberSpace || n !== prNum).map((n) => ({ kind: \'issue\', number: n })),',
    to: '      ...issueNums.filter((n) => n !== prNum).map((n) => ({ kind: \'issue\', number: n })),',
    expect: '[E1-C6]',
  },
  {
    id: 'I_E1_7',
    what: 'platform-providers.mjs: 写入口绕过 assertWellFormedMarkdownBody 熔断校验',
    file: 'kit/skills/lib/platform-providers.mjs',
    alsoDropIn: ['.agents/skills/lib/platform-providers.mjs'],
    from: '  assertWellFormedMarkdownBody(out, label)',
    to: '  if (false) assertWellFormedMarkdownBody(out, label)',
    expect: '[E1-C6]',
  },
  {
    id: 'I_E1_8',
    what: 'cli.mjs: 关闭 REPEATABLE_JOIN_FLAGS 导致重复 --decision/--note 静默覆盖前值',
    file: 'kit/skills/lib/cli.mjs',
    alsoDropIn: ['.agents/skills/lib/cli.mjs'],
    from: '    const isRepeatableJoin = hasCustomJoin || REPEATABLE_JOIN_FLAGS.has(key)',
    to: '    const isRepeatableJoin = false',
    expect: '[E1-C8]',
  },
]
