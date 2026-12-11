// View 6: History & Audit Ledger (#audit) — Workspace Objects & Dead-Ends + Temporal 3-Tier Zoom Timeline.

import { h } from '../core/dom.js';
import { displayItem, formatTime, formatTraceLine, humanizeRunTitle, resolveMeta, statusPill } from '../core/display.js';

function renderObjectsTab(state, actions) {
  const lang = state.lang;
  const audit = state.auditData || {};
  const objs = audit.objects || audit;
  const runs = objs.runs || state.snapshot?.runs || [];
  const facts = objs.facts || [];
  const artifacts = objs.artifacts || state.snapshot?.focus?.slots || [];
  const deadEnds = objs.deadEnds || [];

  return h('div', { class: 'stack' },
    h('h3', { class: 'section-title' }, `${lang === 'zh' ? '踩坑记录（Dead Ends · 防止 AI 重复撞墙）' : 'Dead Ends'} (${deadEnds.length})`),
    deadEnds.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '暂无踩坑记录。走不通的路线被实证后会记在这里提醒后续对话避开。' : 'No recorded dead ends yet.')
      : h('div', { class: 'stack' }, ...deadEnds.map((de) => h('div', { class: 'banner banner-warn' },
        h('div', null, h('strong', null, de.title || de.summary || resolveMeta(de.kind || 'dead_end', lang).title), de.reason ? h('div', { class: 'muted' }, de.reason) : null),
        de.target ? h('span', { class: 'bind-tag' }, de.target) : null
      ))),
    h('h3', { class: 'section-title' }, `${lang === 'zh' ? '内核核实事实（点击查 /api/why 溯源）' : 'Verified Facts (/api/why)'} (${facts.length})`),
    facts.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '暂无实证事实记录。' : 'No verified facts yet.')
      : h('div', { class: 'stack' }, ...facts.map((f) => displayItem({
        id: f.type || f.subject, tool: f.proof?.capabilityId || '', status: f.verdict || 'verified',
        extraTags: f.createdAt ? [h('span', { class: 'tech-id' }, formatTime(f.createdAt))] : [],
      }, { lang, clickable: true, onClick: () => actions.inspectWhy(f.runId || state.selectedRunId, f.type || f.subject) }))),
    h('h3', { class: 'section-title' }, `${lang === 'zh' ? '历史对话任务' : 'Conversation Runs'} (${runs.length})`),
    runs.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '暂无对话记录。' : 'No runs recorded.')
      : h('table', { class: 'data-table' },
        h('thead', null, h('tr', null, h('th', null, lang === 'zh' ? '对话任务' : 'Run'), h('th', null, lang === 'zh' ? '车道' : 'Lane'), h('th', null, lang === 'zh' ? '状态' : 'Status'), h('th', null, lang === 'zh' ? '操作' : 'Action'))),
        h('tbody', null, ...runs.map((r, idx) => h('tr', null,
          h('td', null, h('strong', null, humanizeRunTitle(r, idx, lang)), h('div', { class: 'tech-id' }, r.run_id)),
          h('td', null, r.lane === 'integrate' ? (lang === 'zh' ? '正式合入' : 'Integrate') : (lang === 'zh' ? '草稿试改' : 'Draft')),
          h('td', null, statusPill(r.status, lang)),
          h('td', null, h('button', { class: 'btn btn-sm', onClick: () => actions.selectRun(r.run_id, true) }, lang === 'zh' ? '切到此对话' : 'Focus'))
        )))
      ),
    artifacts.length > 0 ? h('div', { class: 'stack' },
      h('h3', { class: 'section-title' }, `${lang === 'zh' ? '证据附件' : 'Artifacts'} (${artifacts.length})`),
      ...artifacts.map((a) => h('div', { class: 'card-soft row-between' }, h('strong', null, a.title || a.factType || a.kind || 'Artifact'), h('span', { class: 'tech-id' }, a.blobSha256 || a.path || (typeof a.ref === 'string' ? a.ref : '') || '')))
    ) : null
  );
}

function renderTimelineTab(state, actions) {
  const lang = state.lang;
  const zoom = state.auditZoom || 'summary';
  const rawEvents = state.auditData?.events || state.snapshot?.focus?.events || [];
  const zoomBtn = (id, zh, en) => h('button', { class: zoom === id ? 'btn btn-sm btn-primary' : 'btn btn-sm', onClick: () => actions.setAuditZoom(id) }, lang === 'en' ? en : zh);
  const times = rawEvents.map((e) => Date.parse(e.createdAt || e.created_at || '') || 0).filter((n) => n > 0);
  const minT = times.length > 0 ? Math.min(...times) : 0;
  const span = Math.max(1, (times.length > 0 ? Math.max(...times) : minT + 1000) - minT);

  let body;
  if (rawEvents.length === 0) {
    body = h('p', { class: 'muted' }, lang === 'zh' ? '暂无审计时间线事件。' : 'No timeline events yet.');
  } else if (zoom === 'waterfall') {
    body = h('table', { class: 'data-table' },
      h('thead', null, h('tr', null, h('th', null, lang === 'zh' ? '事件' : 'Event'), h('th', null, lang === 'zh' ? '时间轴分布' : 'Timeline'), h('th', null, lang === 'zh' ? '时间' : 'Time'), h('th', null, lang === 'zh' ? '复现' : 'Replay'))),
      h('tbody', null, ...rawEvents.map((ev, idx) => {
        const line = formatTraceLine(ev, lang);
        const ts = Date.parse(ev.createdAt || ev.created_at || '') || minT;
        const leftPct = Math.min(86, Math.max(0, Math.round(((ts - minT) * 100) / span)));
        const durMs = Number(ev.durationMs || ev.payload?.durationMs || 0);
        const widthPct = durMs > 0 ? Math.min(100 - leftPct, Math.max(10, Math.round((durMs * 100) / span))) : Math.max(12, Math.min(28, 100 - leftPct));
        return h('tr', null,
          h('td', null, h('strong', null, line.text), h('div', { class: 'tech-id' }, `#${ev.seq ?? idx + 1}`)),
          h('td', null, h('div', { class: 'bar-track' }, h('div', { class: `bar-fill ${line.failed ? 'bad' : 'good'}`, style: { left: `${leftPct}%`, width: `${widthPct}%` } }))),
          h('td', { class: 'tech-id' }, formatTime(ev.createdAt || ev.created_at)),
          h('td', null, h('button', { class: 'btn btn-sm', onClick: () => actions.openInDryrun({ id: ev.payload?.nodeId || 'edit_impl', targetPath: ev.payload?.path || 'src/index.js' }) }, lang === 'zh' ? '在试跑中复现' : 'Reproduce'))
        );
      }))
    );
  } else {
    const visible = zoom === 'summary' ? rawEvents.slice(-15) : rawEvents;
    body = h('div', { class: 'stack' }, ...visible.map((ev, idx) => {
      const line = formatTraceLine(ev, lang);
      return h('div', { class: 'card-soft stack' },
        h('div', { class: 'row-between' },
          h('div', { class: 'row' }, h('span', { class: line.failed ? 'dot dot-bad' : line.approval ? 'dot dot-warn' : 'dot dot-good' }), h('strong', null, line.text), h('span', { class: 'tech-id' }, `#${ev.seq ?? idx + 1} · ${formatTime(ev.createdAt || ev.created_at)}`)),
          h('button', { class: 'btn btn-sm', onClick: () => actions.openInDryrun({ id: ev.payload?.nodeId || 'edit_impl', targetPath: ev.payload?.path || 'src/index.js' }) }, lang === 'zh' ? '在试跑中复现' : 'Reproduce')
        ),
        zoom === 'full' ? h('pre', null, JSON.stringify(ev, null, 2))
          : h('details', null, h('summary', { class: 'muted', style: { cursor: 'pointer' } }, lang === 'zh' ? '展开完整事件 JSON' : 'Expand JSON'), h('pre', null, JSON.stringify(ev.payload || {}, null, 2)))
      );
    }));
  }

  return h('div', { class: 'stack' },
    h('div', { class: 'row-between' },
      h('span', { class: 'muted' }, lang === 'zh' ? '三档缩放：默认看清爽摘要，排错切耗时轴或完整 JSON。' : '3-tier zoom: Summary, Waterfall, or Full JSON.'),
      h('div', { class: 'row' }, zoomBtn('summary', '摘要', 'Summary'), zoomBtn('waterfall', '耗时轴', 'Waterfall'), zoomBtn('full', '完整', 'Full'))
    ),
    body
  );
}

export function renderAuditView(state, actions) {
  const lang = state.lang;
  const tab = state.auditTab || 'objects';
  const subBtn = (id, zh, en) => h('button', { class: tab === id ? 'subtab active' : 'subtab', onClick: () => actions.setAuditTab(id) }, lang === 'en' ? en : zh);
  return h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('div', null,
      h('h1', { class: 'page-title' }, lang === 'zh' ? '历史与账本' : 'History & Audit Ledger'),
      h('p', { class: 'muted' }, lang === 'zh' ? '查清核验凭证来龙去脉、避开历史踩坑，并把任意事件带回试跑复现。' : 'Inspect facts, dead ends, /api/why provenance, and replay events.')
    )),
    h('div', { class: 'subtabs' }, subBtn('objects', '工作区对象与踩坑记录', 'Objects & Dead-Ends'), subBtn('timeline', '审计时间线', 'Audit Timeline')),
    tab === 'timeline' ? renderTimelineTab(state, actions) : renderObjectsTab(state, actions)
  );
}
