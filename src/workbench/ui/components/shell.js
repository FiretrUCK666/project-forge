// Clean 3-workspace sidebar (#run, #builder, #templates), compact single-line topbar, urgent banner.

import { clearAndAppend, h, icon } from '../core/dom.js';
import { humanizeRunTitle } from '../core/display.js';
import { ENFORCEMENT_GRADES, tr } from '../core/i18n.js';

export function deriveProtectionGrade(state) {
  const snap = state.snapshot || {};
  const run = snap.activeRun || {};
  const mode = String(run.enforcementGrade || snap.enforcementGrade || snap.protectionGrade || run.enforcement_grade || '');
  if (mode === 'sandbox_lock' || run.isolation_mode === 'hermetic-worktree' || run.isolation_mode === 'stage-sandbox') return 'sandbox_lock';
  if (mode === 'hook_enforced' || mode === 'hook_guard' || run.postHookOnline === true || snap.postHookOnline === true || snap.guardOnline === true) return 'hook_enforced';
  return 'tool_guardrail';
}

export function renderSidebar(state, actions) {
  const host = document.getElementById('sidebar');
  if (!host) return;
  const lang = state.lang;
  const pendingCount = (state.snapshot?.interrupts || []).length;
  const draftCount = (state.proposals || []).filter((p) => !p.status || p.status === 'draft' || p.status === 'pending').length;
  const inboxCount = pendingCount + draftCount;
  const rulesCount = (state.rules || []).filter((r) => r.enabled !== false).length;
  const tplCount = (state.templates || state.snapshot?.workflows || []).length;

  const navBtn = (id, labelKey, iconName, badge = 0, tone = 'bad') => h('button', {
    class: state.view === id ? 'nav-item active' : 'nav-item',
    onClick: () => actions.navigate(id),
  },
    h('span', { class: 'nav-item-left' }, icon(iconName, 15), h('span', null, tr(lang, labelKey))),
    badge > 0 ? h('span', { class: `nav-badge ${tone}` }, String(badge)) : null
  );

  clearAndAppend(host,
    h('div', { class: 'brand-row' },
      h('div', { class: 'brand-mark' }, 'pf'),
      h('div', null, h('div', { class: 'brand-title' }, 'project-forge'), h('div', { class: 'brand-sub' }, tr(lang, 'brandSub')))
    ),
    h('div', { class: 'nav-group' },
      h('div', { class: 'nav-group-label' }, tr(lang, 'grpWork')),
      navBtn('run', 'navRun', 'run', inboxCount, pendingCount > 0 ? 'bad' : 'warn'),
      navBtn('builder', 'navBuilder', 'builder', rulesCount, 'accent'),
      navBtn('templates', 'navTemplates', 'templates', tplCount, 'accent')
    ),
    h('div', { class: 'sidebar-foot' },
      h('div', null, tr(lang, 'footerNote')),
      h('div', { class: 'tech-id', style: { marginTop: '4px' } }, 'pf attach · pf ui')
    )
  );
}

export function renderTopbar(state, actions) {
  const bar = document.getElementById('topbar');
  if (!bar) return;
  const lang = state.lang;
  const workspaces = state.snapshot?.workspaces || [];
  const allRuns = state.snapshot?.runs || [];
  const wsId = state.selectedWorkspaceId || state.snapshot?.activeRun?.workspace_id || workspaces[0]?.workspace_id || '';
  const wsRuns = wsId ? allRuns.filter((r) => r.workspace_id === wsId) : allRuns;
  const parallelCount = Number(state.snapshot?.parallelRunsCount || wsRuns.filter((r) => r.status === 'active' || r.status === 'awaiting_human').length || 0);

  const wsSelect = h('select', { 'aria-label': tr(lang, 'allWorkspaces'), value: wsId, onChange: (e) => actions.selectWorkspace(e.target.value) },
    workspaces.length === 0
      ? h('option', { value: '' }, lang === 'zh' ? '尚未绑定项目（运行 pf attach）' : 'No workspace yet (run pf attach)')
      : workspaces.map((w) => h('option', { value: w.workspace_id, selected: w.workspace_id === wsId }, w.name || w.root_realpath || w.workspace_id))
  );

  const runSelect = h('select', { 'aria-label': tr(lang, 'allRuns'), value: state.selectedRunId || '', onChange: (e) => actions.selectRun(e.target.value) },
    wsRuns.length === 0
      ? h('option', { value: '' }, tr(lang, 'noRunsOpt'))
      : wsRuns.map((r, idx) => h('option', { value: r.run_id, selected: r.run_id === state.selectedRunId }, humanizeRunTitle(r, idx, lang)))
  );

  const gradeKey = deriveProtectionGrade(state);
  const gInfo = ENFORCEMENT_GRADES[gradeKey] || ENFORCEMENT_GRADES.tool_guardrail;

  clearAndAppend(bar,
    h('div', { class: 'topbar-group' },
      wsSelect, runSelect,
      parallelCount > 1 ? h('span', { class: 'pill pill-warn' }, tr(lang, 'parallelWarn', { n: parallelCount - 1 })) : null
    ),
    h('div', { class: 'topbar-group' },
      h('span', { class: `pill pill-${gInfo.tone}`, title: lang === 'en' ? gInfo.descEn : gInfo.descZh },
        h('span', { class: `dot dot-${gInfo.tone}` }), lang === 'en' ? gInfo.en : gInfo.zh),
      gradeKey === 'tool_guardrail' ? h('button', { class: 'btn btn-sm btn-warn', onClick: () => actions.openModal('hook-guide') }, tr(lang, 'hookGuideBtn')) : null,
      h('span', { class: 'sse-pill', title: 'SSE' },
        h('span', { class: state.sseConnected ? 'dot dot-good' : 'dot dot-warn' }),
        state.sseConnected ? tr(lang, 'sseLive') : tr(lang, 'sseOff')),
      h('button', { class: 'btn btn-sm', onClick: () => actions.toggleTheme() }, state.theme === 'dark' ? tr(lang, 'themeLight') : tr(lang, 'themeDark')),
      h('button', { class: 'btn btn-sm', onClick: () => actions.toggleLang() }, lang === 'zh' ? 'EN' : '中文')
    )
  );
}

export function renderUrgentBanner(state, actions) {
  const slot = document.getElementById('urgent-bar');
  if (!slot) return;
  const lang = state.lang;
  const pending = (state.snapshot?.interrupts || []).length;
  const drafts = (state.proposals || []).filter((p) => !p.status || p.status === 'draft' || p.status === 'pending').length;
  if (pending === 0 && drafts === 0) return clearAndAppend(slot);
  const parts = [];
  if (pending > 0) parts.push(lang === 'zh' ? `${pending} 项暂停等你拍板` : `${pending} approval(s)`);
  if (drafts > 0) parts.push(lang === 'zh' ? `${drafts} 条提案待确认` : `${drafts} draft(s)`);
  clearAndAppend(slot, h('div', { class: 'urgent-bar' },
    h('span', null, `${tr(lang, 'urgentPending')}${parts.join(lang === 'zh' ? '，' : ' · ')}`),
    h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.navigate('run') }, tr(lang, 'urgentAction'))
  ));
}
