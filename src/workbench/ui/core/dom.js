// Zero-dependency DOM & SVG builder (strictly textNode-based, zero raw HTML parsing).

const SVG_NS = 'http://www.w3.org/2000/svg';

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'class') el.className = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'value') el.value = String(v);
      else if (k === 'checked') el.checked = Boolean(v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
  }
  return el;
}

export function svg(tag, props, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else el.setAttribute(k, String(v));
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
  }
  return el;
}

const ICON_PATHS = {
  focus: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18Zm0 5a4 4 0 1 0 0 8a4 4 0 0 0 0-8Z',
  approvals: 'M9 12l2 2l4-4M12 3l7 4v5c0 4.5-3 7.8-7 9c-4-1.2-7-4.5-7-9V7l7-4Z',
  pipeline: 'M5 6h5v4H5V6Zm9 0h5v4h-5V6ZM5 14h5v4H5v-4Zm9 0h5v4h-5v-4ZM10 8h4M10 16h4M12 8v8',
  studio: 'M4 7h16M4 12h16M4 17h16M9 5v4M15 10v4M11 15v4',
  dryrun: 'M8 5v14l11-7L8 5Z',
  audit: 'M5 4h14v16H5V4Zm3 4h8M8 12h8M8 16h5',
  shield: 'M12 3l7 3v6c0 4.5-3 7.5-7 9c-4-1.5-7-4.5-7-9V6l7-3Z',
  close: 'M6 6l12 12M18 6L6 18',
  copy: 'M9 9h10v11H9V9ZM5 5h10v2M5 5v11h2',
  plus: 'M12 5v14M5 12h14',
};

export function icon(name, size = 15) {
  const d = ICON_PATHS[name] || ICON_PATHS.focus;
  return svg('svg', {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  }, svg('path', { d }));
}

export function clearAndAppend(container, ...nodes) {
  if (!container) return;
  while (container.firstChild) container.removeChild(container.firstChild);
  for (const n of nodes.flat(Infinity)) {
    if (n != null && n !== false) container.appendChild(n);
  }
}

export function attachSmartScroll(el, stateRef) {
  if (!el) return;
  el.addEventListener('scroll', () => {
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    stateRef.autoScrollPinned = dist < 24;
  });
  queueMicrotask(() => {
    if (stateRef.autoScrollPinned) el.scrollTop = el.scrollHeight;
  });
}
