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
  {
    id: 'I1272',
    what: 'C2 visual-layout-charts: 将保标签有界窗口篡改为无脑 slice(-24) 导致历史版本标签被静默砍没',
    file: 'kit/skills/lib/visual-layout-charts.mjs',
    alsoDropIn: ['.agents/skills/lib/visual-layout-charts.mjs'],
    from: '    kept = [...tagEvents, ...keptMilestones].sort(compareTimelineEvents)',
    to: '    kept = list.slice(-24)',
    expect: '[TimelineMainline-C2]',
  },
  {
    id: 'I1273',
    what: 'C3 visual-render-client-camera: 禁用 cOf(timeline) 舞台宽度自适应聚焦逻辑导致首屏文字微缩或窄画布畸变',
    file: 'kit/skills/lib/visual-render-client-camera.mjs',
    alsoDropIn: ['.agents/skills/lib/visual-render-client-camera.mjs'],
    from: "if(i==='timeline'){const r=getRc(s),rw=r&&r.width>40?r.width:1120,",
    to: "if(false&&i==='timeline'){const r=getRc(s),rw=r&&r.width>40?r.width:1120,",
    expect: '[TimelineMainline-C3]',
  },
]
