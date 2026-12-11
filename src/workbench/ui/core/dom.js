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
  run: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18Zm0 5a4 4 0 1 0 0 8a4 4 0 0 0 0-8Z',
  terminal: 'M4 17l6-6-6-6M12 19h8',
  builder: 'M4 7h16M4 12h16M4 17h16M9 5v4M15 10v4M11 15v4',
  templates: 'M12 2L2 7l10 5 10-5-10-5ZM2 12l10 5 10-5M2 17l10 5 10-5',
  folder: 'M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  shield: 'M12 3l7 3v6c0 4.5-3 7.5-7 9c-4-1.5-7-4.5-7-9V6l7-3Z',
  dryrun: 'M8 5v14l11-7L8 5Z',
  close: 'M6 6l12 12M18 6L6 18',
  copy: 'M9 9h10v11H9V9ZM5 5h10v2M5 5v11h2',
  plus: 'M12 5v14M5 12h14',
  up: 'M18 15l-6-6-6 6',
  down: 'M6 9l6 6 6-6',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  check: 'M5 13l4 4L19 7',
  checkCircle: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM9 12l2 2 4-4',
  alert: 'M10.3 3.9 2.3 18a2 2 0 0 0 1.7 3h16a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0ZM12 9v4M12 17h.01',
  rewind: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  grip: 'M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z',
  abort: 'M6 6h12v12H6z',
};

export function icon(name, size = 15) {
  const d = ICON_PATHS[name] || ICON_PATHS.run;
  return svg('svg', {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', 'stroke-width': '1.85', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  }, svg('path', { d }));
}

export function fld(label, ctrl) {
  return h('label', { class: 'field' }, label, ctrl);
}

export function selOpts(items, current) {
  return items.map((item) => {
    const v = Array.isArray(item) ? item[0] : (item.value ?? item.id);
    const lbl = Array.isArray(item) ? item[1] : (item.label ?? item.title ?? v);
    return h('option', { value: v, selected: current === v }, lbl);
  });
}

export function clearAndAppend(container, ...nodes) {
  if (!container) return;
  while (container.firstChild) container.removeChild(container.firstChild);
  for (const n of nodes.flat(Infinity)) {
    if (n != null && n !== false) container.appendChild(n);
  }
}