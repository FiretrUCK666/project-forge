/**
 * injections-data-timeline-mainline.mjs —— Slice E7 (`timeline-mainline-history-truth`, Issue #282)
 * 3 项专属故障注入复验数据表（I1271..I1273，自动由 injections-data.mjs 发现加载）。
 */

export const INJECTIONS_TIMELINE_MAINLINE = [
  {
    id: 'I1271',
    what: 'C1 static-analyzer-git: 移除 --first-parent 拓扑过滤导致侧枝回合并噪声混入主线里程碑',
    file: 'kit/skills/lib/static-analyzer-git.mjs',
    alsoDropIn: ['.agents/skills/lib/static-analyzer-git.mjs'],
    from: "    mainlineArgs: ['--no-optional-locks', 'log', '--first-parent', '-n', String(scanLimit + 1), '--format=%H%x1f%cI%x1f%P%x1f%s'],",
    to: "    mainlineArgs: ['--no-optional-locks', 'log', '-n', String(scanLimit + 1), '--format=%H%x1f%cI%x1f%P%x1f%s'],",
    expect: '[TimelineMainline-C1]',
  },
]
