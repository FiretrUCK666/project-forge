/**
 * injections-data-visual-walkthrough-sync.mjs —— Slice E4 (`visual-walkthrough-context-sync`, Issue #276)
 * 6 条专属故障注入复验数据表（I1241..I1246，自动由 injections-data.mjs 发现加载）。
 */

export const INJECTIONS_VISUAL_WALKTHROUGH_SYNC = [
  {
    id: 'I1241',
    what: 'C1 visual-layout: 丢弃 briefSpec.walkthrough[].tab 元信息导致全步退化为 architecture',
    file: 'kit/skills/lib/visual-layout.mjs',
    alsoDropIn: ['.agents/skills/lib/visual-layout.mjs'],
    from: "        const tab = String(step?.tab || 'architecture').trim() || 'architecture'",
    to: "        const tab = 'architecture'",
    expect: '[WalkSync-C1]',
  },
  {
    id: 'I1242',
    what: 'C2/C4/C6 visual-render-client: rWk 绕过当前视图上下文强行切回 architecture 劫持页签',
    file: 'kit/skills/lib/visual-render-client.mjs',
    alsoDropIn: ['.agents/skills/lib/visual-render-client.mjs'],
    from: "clrWkF();if(st.mode==='node'){if(st.targetId)slN(st.tab,st.targetId,{focus:1});}else if(st.el){",
    to: "clrWkF();if(st.targetId||st.el){slN(AR,st.targetId||(nodes[0]&&nodes[0].id),{focus:1});}else if(false){",
    expect: '[WalkSync-C6]',
  },
  {
    id: 'I1243',
    what: 'C5/C6 visual-render-client: 关闭 sUi 末尾切页/切图/S.od 联动 syncWk() 重算导致导览条残留旧页签步骤',
    file: 'kit/skills/lib/visual-render-client.mjs',
    alsoDropIn: ['.agents/skills/lib/visual-render-client.mjs'],
    from: 'if(S.wo&&!inWk&&wkK()!==S.wkKey)syncWk();',
    to: 'if(false&&S.wo&&!inWk&&wkK()!==S.wkKey)syncWk();',
    expect: '[WalkSync-C6]',
  },
  {
    id: 'I1244',
    what: 'C3 visual-render-client-camera: 去除 fCm 有限数与空 rc 守卫导致 NaN 坐标透传进 aTo',
    file: 'kit/skills/lib/visual-render-client-camera.mjs',
    alsoDropIn: ['.agents/skills/lib/visual-render-client-camera.mjs'],
    from: 'ok=(v)=>Number.isFinite(v);if(!s||!c||!r||![r.x,r.y,r.w,r.h,r.cx,r.cy,c.base.w,c.base.h].every(ok)||c.base.w<=0||c.base.h<=0)return;',
    to: 'ok=()=>true;if(!s||!c||!r)return;',
    expect: '[WalkSync-C3]',
  },
  {
    id: 'I1245',
    what: 'C4/C5 visual-render-assets: 移除 .pf-chrome-top 统一吸顶容器样式规则导致蓝图滚动遮挡',
    file: 'kit/skills/lib/visual-render-assets.mjs',
    alsoDropIn: ['.agents/skills/lib/visual-render-assets.mjs'],
    from: "'.pf-chrome-top{position:sticky;top:0;z-index:30;flex-shrink:0;width:100%}",
    to: "'.pf-chrome-disabled{width:100%}",
    expect: '[WalkSync-C4]',
  },
  {
    id: 'I1246',
    what: 'C4/C5 visual-render: 收窄 hasWalkthrough 仅看 model.walkthrough 导致仅含图节点的页面丢失导览按钮',
    file: 'kit/skills/lib/visual-render.mjs',
    alsoDropIn: ['.agents/skills/lib/visual-render.mjs'],
    from: `  const hasWalkthrough = (Array.isArray(model.walkthrough) && model.walkthrough.length > 0)\n    || isBrief\n    || showProtoTab\n    || Object.values(model.diagrams || {}).some((d) => Array.isArray(d?.nodes) && d.nodes.length > 0)`,
    to: '  const hasWalkthrough = Array.isArray(model.walkthrough) && model.walkthrough.length > 0',
    expect: '[WalkSync-C4]',
  },
]
