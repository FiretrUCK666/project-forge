// Connected Vertical Step Track with DOM-measured SVG spine & curved dashed rewind arcs (zero innerHTML).

import { clearAndAppend, h, icon, svg } from '../core/dom.js';
import { statusPill } from '../core/display.js';

function stepDotNode(status) {
  if (status === 'done') return icon('checkCircle', 15);
  if (status === 'awaiting_human' || status === 'waiting') return icon('alert', 15);
  if (status === 'failed') return icon('close', 14);
  if (status === 'active') return h('span', { class: 'step-dot-core', style: { background: 'var(--accent)' } });
  return h('span', { class: 'step-dot-core' });
}

export function renderFlowTrack(steps, opts = {}) {
  const lang = opts.lang || 'zh';
  const editable = Boolean(opts.editable);
  const items = [];
  let dragFromIdx = -1;

  const insertBtn = (insertIdx) => h('div', { class: 'step-insert-gap' },
    h('button', { class: 'step-insert-btn', title: lang === 'zh' ? '插入检查步骤' : 'Insert step', 'aria-label': lang === 'zh' ? '插入步骤' : 'Insert step',
      onClick: (e) => { e.stopPropagation(); if (opts.onInsertAt) opts.onInsertAt(insertIdx); } }, icon('plus', 11))
  );
  if (editable) items.push(insertBtn(0));

  steps.forEach((step, idx) => {
    const isSel = opts.selectedIdx !== undefined ? opts.selectedIdx === idx : opts.selectedId === step.id;
    const stCls = step.status === 'awaiting_human' || step.status === 'waiting' ? 'waiting'
      : step.status === 'failed' ? 'failed' : step.status === 'done' ? 'done' : step.status === 'active' ? 'active' : 'pending';
    const rowCls = ['step-row', isSel ? 'selected' : '', stCls === 'waiting' ? 'waiting' : '', stCls === 'failed' ? 'failed' : ''].filter(Boolean).join(' ');
    const rowProps = { class: rowCls, dataset: { stepId: step.id, stepIdx: String(idx) }, onClick: () => { if (opts.onSelect) opts.onSelect(step, idx); } };
    if (editable) {
      rowProps.draggable = true;
      rowProps.onDragstart = (e) => { dragFromIdx = idx; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(idx)); };
      rowProps.onDragover = (e) => { e.preventDefault(); e.currentTarget.classList.add('drag-over'); };
      rowProps.onDragleave = (e) => { e.currentTarget.classList.remove('drag-over'); };
      rowProps.onDrop = (e) => {
        e.preventDefault(); e.currentTarget.classList.remove('drag-over');
        const from = dragFromIdx >= 0 ? dragFromIdx : Number(e.dataTransfer.getData('text/plain'));
        dragFromIdx = -1;
        if (Number.isInteger(from) && from !== idx && opts.onReorder) opts.onReorder(from, idx);
      };
      rowProps.onDragend = (e) => { dragFromIdx = -1; e.currentTarget.classList.remove('drag-over'); };
    }
    items.push(h('div', rowProps,
      h('span', { class: `step-dot-anchor ${stCls}` }, stepDotNode(step.status)),
      h('div', { class: 'step-main' },
        editable ? h('span', { class: 'drag-grip', title: lang === 'zh' ? '拖拽排序' : 'Drag' }, icon('grip', 13)) : null,
        h('span', { class: 'step-num' }, String(idx + 1).padStart(2, '0')),
        h('span', { class: 'step-name' }, step.title),
        step.slot ? h('span', { class: 'slot-inline' }, step.slot) : null
      ),
      h('div', { class: 'step-right-meta' },
        editable ? h('span', { class: 'step-actions-hover' },
          h('button', { class: 'icon-btn', title: lang === 'zh' ? '上移' : 'Up', disabled: idx === 0, onClick: (e) => { e.stopPropagation(); opts.onMove(idx, -1); } }, icon('up', 13)),
          h('button', { class: 'icon-btn', title: lang === 'zh' ? '下移' : 'Down', disabled: idx === steps.length - 1, onClick: (e) => { e.stopPropagation(); opts.onMove(idx, 1); } }, icon('down', 13)),
          h('button', { class: 'icon-btn', title: lang === 'zh' ? '删除' : 'Delete', disabled: steps.length <= 1, onClick: (e) => { e.stopPropagation(); opts.onDelete(idx); } }, icon('trash', 13))
        ) : statusPill(step.status, lang)
      )
    ));
    if (editable) items.push(insertBtn(idx + 1));
  });

  const svgNode = svg('svg', { class: 'flow-svg', 'aria-hidden': 'true' });
  const badgesLayer = h('div', { class: 'rewind-badges-layer' });
  const wrap = h('div', { class: 'flow-wrap' }, svgNode, h('div', { class: 'step-list' }, ...items), badgesLayer);
  wrap._flowSpec = { steps, lang, selectedId: opts.selectedId, selectedIdx: opts.selectedIdx, onSelect: opts.onSelect, svgNode, badgesLayer };
  return wrap;
}

export function drawFlowSvg(wrap) {
  const spec = wrap?._flowSpec;
  if (!spec) return;
  const { steps, lang, selectedId, selectedIdx, onSelect, svgNode, badgesLayer } = spec;
  const rows = [...wrap.querySelectorAll('.step-row')];
  const dots = [...wrap.querySelectorAll('.step-dot-anchor')];
  if (rows.length === 0) { clearAndAppend(svgNode); clearAndAppend(badgesLayer); return; }

  const rewinds = [];
  steps.forEach((s, idx) => {
    if (!s.rejectTo) return;
    const targetIdx = steps.findIndex((t) => t.id === s.rejectTo);
    if (targetIdx >= 0 && targetIdx < idx) rewinds.push({ step: s, fromIdx: idx, toIdx: targetIdx, span: idx - targetIdx });
  });
  rewinds.sort((a, b) => a.span - b.span);
  wrap.style.paddingRight = rewinds.length > 0 ? `${Math.min(210, 114 + (rewinds.length - 1) * 28)}px` : '8px';

  const wrapRect = wrap.getBoundingClientRect();
  if (wrapRect.width === 0) return;
  const cs = getComputedStyle(document.documentElement);
  const okCol = cs.getPropertyValue('--good').trim() || '#15803d';
  const warnCol = cs.getPropertyValue('--warn').trim() || '#b45309';
  const accCol = cs.getPropertyValue('--accent').trim() || '#2563eb';
  const lineCol = cs.getPropertyValue('--line-strong').trim() || '#94a3b8';

  const mkMarker = (id, fill) => svg('marker', { id, viewBox: '0 0 10 10', refX: '8', refY: '5', markerWidth: '6', markerHeight: '6', orient: 'auto' }, svg('path', { d: 'M 0 1.5 L 8.5 5 L 0 8.5 z', fill }));
  const svgKids = [svg('defs', null, mkMarker('arr-warn', warnCol), mkMarker('arr-accent', accCol), mkMarker('arr-muted', lineCol))];

  for (let i = 0; i < dots.length - 1; i += 1) {
    const r1 = dots[i].getBoundingClientRect();
    const r2 = dots[i + 1].getBoundingClientRect();
    const x = r1.left - wrapRect.left + r1.width / 2;
    const y1 = r1.top - wrapRect.top + r1.height / 2 + 10;
    const y2 = r2.top - wrapRect.top + r2.height / 2 - 10;
    if (y2 > y1) svgKids.push(svg('line', { x1: x, y1, x2: x, y2, stroke: steps[i].status === 'done' ? okCol : lineCol, 'stroke-width': '1.6' }));
  }

  const placedBadges = [];
  const badgeNodes = [];
  const hasExplicitSel = rewinds.some((r) => (selectedIdx !== undefined ? r.fromIdx === selectedIdx : r.step.id === selectedId));

  rewinds.forEach((rw, lane) => {
    const srcRect = rows[rw.fromIdx].getBoundingClientRect();
    const dstRect = rows[rw.toIdx].getBoundingClientRect();
    const x0 = srcRect.right - wrapRect.left + 4;
    const y0 = srcRect.top - wrapRect.top + srcRect.height / 2;
    const targetOff = (lane - (rewinds.length - 1) / 2) * 10;
    const x1 = dstRect.right - wrapRect.left + 8;
    const y1 = dstRect.top - wrapRect.top + dstRect.height / 2 + targetOff;
    const peakX = Math.max(x0, x1) + 22 + lane * 28;
    const rad = Math.min(12, Math.abs(y0 - y1) / 2);

    const isWaiting = rw.step.status === 'awaiting_human' || rw.step.status === 'waiting' || rw.step.status === 'failed';
    const isSel = selectedIdx !== undefined ? rw.fromIdx === selectedIdx : rw.step.id === selectedId;
    const isFocal = isSel || (!hasExplicitSel && isWaiting);
    const color = isWaiting ? warnCol : isFocal ? accCol : lineCol;
    const marker = isWaiting ? 'url(#arr-warn)' : isFocal ? 'url(#arr-accent)' : 'url(#arr-muted)';

    const d = `M ${x0},${y0} L ${peakX - rad},${y0} Q ${peakX},${y0} ${peakX},${y0 - rad} L ${peakX},${y1 + rad} Q ${peakX},${y1} ${peakX - rad},${y1} L ${x1},${y1}`;
    svgKids.push(svg('circle', { cx: x0, cy: y0, r: '2.5', fill: color, opacity: isFocal ? '1' : '0.72' }));
    svgKids.push(svg('path', { d, fill: 'none', stroke: color, 'stroke-width': isFocal ? '1.8' : '1.3', 'stroke-dasharray': '4 3', opacity: isFocal ? '1' : '0.72', 'marker-end': marker }));

    const midY = (y0 + y1) / 2;
    const showBadge = hasExplicitSel ? isSel : (isWaiting || (!rewinds.some((r) => r.step.status === 'awaiting_human' || r.step.status === 'waiting' || r.step.status === 'failed') && lane === rewinds.length - 1));
    const collides = placedBadges.some((b) => Math.abs(b.y - midY) < 26 && Math.abs(b.x - peakX) < 76);
    if (showBadge && !collides) {
      placedBadges.push({ x: peakX, y: midY });
      const maxR = Number(rw.step.maxRetries) || 0;
      badgeNodes.push(h('button', {
        class: isWaiting ? 'rewind-badge waiting' : isFocal ? 'rewind-badge focal' : 'rewind-badge',
        style: { left: `${peakX}px`, top: `${midY}px` },
        title: `${rw.step.title} -> ${steps[rw.toIdx].title}`,
        onClick: (e) => { e.stopPropagation(); if (onSelect) onSelect(rw.step, rw.fromIdx); },
      }, icon('rewind', 12), h('span', null, lang === 'en' ? (maxR > 0 ? `Max ${maxR}` : 'Rewind') : (maxR > 0 ? `最多 ${maxR} 次` : '回退'))));
    }
  });

  clearAndAppend(svgNode, ...svgKids);
  clearAndAppend(badgesLayer, ...badgeNodes);
}

export function drawAllFlowSvgs() {
  if (typeof document === 'undefined') return;
  for (const wrap of document.querySelectorAll('.flow-wrap')) drawFlowSvg(wrap);
}
