// Direction 01 Shell: 224px Workspace/Nav Sidebar, Breadcrumb Topbar, zero-banner inbox badge.
import { clearAndAppend, h, icon } from '../core/dom.js';
import { humanizeRunTitle, statusPill } from '../core/display.js';
import { ENFORCEMENT_GRADES, tr } from '../core/i18n.js';

export function deriveProtectionGrade(state) {
  const snap = state.snapshot || {};
  const run = snap.activeRun || {};
  const mode = String(run.enforcementGrade || snap.enforcementGrade || snap.protectionGrade || run.enforcement_grade || '');
  if (mode === 'sandbox_lock' || run.isolation_mode === 'hermetic-worktree' || run.isolation_mode === 'stage-sandbox') return 'sandbox_lock';
  if (mode === 'hook_enforced' || mode === 'hook_guard' || run.postHookOnline === true || snap.postHookOnline === true || snap.guardOnline === true) return 'hook_guard';
  return 'mcp_advisory';
}
const runDotTone = (s) => (s === 'awaiting_human' ? 'warn' : s === 'done' || s === 'completed' ? 'good' : s === 'aborted' || s === 'failed' ? 'bad' : 'accent');

export function renderSidebar(state, actions) {
  const host = document.getElementById('sidebar');
  if (!host) return;
  const lang = state.lang;
  const workspaces = state.snapshot?.workspaces || [];
  const allRuns = state.snapshot?.runs || [];
  const interrupts = state.snapshot?.interrupts || [];
  const wsId = state.selectedWorkspaceId || state.snapshot?.activeRun?.workspace_id || workspaces[0]?.workspace_id || '';
  const wsRuns = wsId ? allRuns.filter((r) => r.workspace_id === wsId) : allRuns;
  const pendingCount = interrupts.length;
  const draftCount = (state.proposals || []).filter((p) => !p.status || p.status === 'draft' || p.status === 'pending').length;
  const inboxCount = pendingCount + draftCount;
  const rulesCount = (state.rules || []).filter((r) => r.enabled !== false).length;
  const slotCount = (state.wsConfigDraft?.slotsList || []).length;
  const navBtn = (id, labelKey, iconName, badge = 0, tone = 'accent') => h('button', {
    class: state.view === id ? 'nav-item active' : 'nav-item', onClick: () => actions.navigate(id),
  }, h('span', { class: 'nav-item-left' }, icon(iconName, 15), h('span', { class: 'nav-item-text' }, tr(lang, labelKey))), badge > 0 ? h('span', { class: `nav-badge ${tone}` }, String(badge)) : null);
  clearAndAppend(host,
    h('div', { class: 'brand-row' }, h('div', { class: 'brand-mark' }, 'pf'), h('div', null, h('div', { class: 'brand-title' }, 'project-forge'), h('div', { class: 'brand-sub' }, tr(lang, 'brandSub')))),
    h('div', { class: 'nav-group' },
      h('div', { class: 'nav-group-head' },
        h('span', { class: 'nav-group-label' }, tr(lang, 'grpWs')),
        h('button', { class: 'btn-inline-link', onClick: () => actions.openAttachModal() }, tr(lang, 'attachBtn'))
      ),
      workspaces.length === 0 ? h('div', { class: 'muted', style: { padding: '4px 8px' } }, tr(lang, 'noWsHint'))
        : workspaces.map((w) => h('button', { class: w.workspace_id === wsId ? 'nav-item active' : 'nav-item', onClick: () => actions.selectWorkspace(w.workspace_id) },
          h('span', { class: 'nav-item-left' }, icon('folder', 14), h('span', { class: 'nav-item-text' }, w.name || w.workspace_id)),
          h('span', { class: `dot dot-${interrupts.some((it) => it.workspaceId === w.workspace_id) ? 'warn' : 'good'}` })))
    ),
    h('div', { class: 'side-divider' }),
    h('div', { class: 'nav-group' },
      h('div', { class: 'nav-group-label' }, tr(lang, 'grpView')),
      navBtn('run', 'navRun', 'terminal', inboxCount, pendingCount > 0 ? 'bad' : 'warn'),
      navBtn('rules', 'navRules', 'shield', rulesCount, 'accent'),
      navBtn('flows', 'navFlows', 'builder', null, 'accent'),
      navBtn('workspace', 'navWorkspace', 'folder', slotCount, 'accent')
    ),
    wsRuns.length > 0 ? h('div', { class: 'side-divider' }) : null,
    wsRuns.length > 0 ? h('div', { class: 'nav-group' },
      h('div', { class: 'nav-group-label' }, tr(lang, 'grpRuns')),
      ...wsRuns.slice(0, 5).map((r, idx) => h('button', {
        class: r.run_id === state.selectedRunId ? 'nav-item active' : 'nav-item',
        onClick: () => { actions.selectRun(r.run_id); if (state.view !== 'run') actions.navigate('run'); },
      }, h('span', { class: 'nav-item-left' }, h('span', { class: `dot dot-${runDotTone(r.status)}` }), h('span', { class: 'nav-item-text' }, humanizeRunTitle(r, idx, lang)))))
    ) : null,
    h('div', { class: 'sidebar-foot' }, tr(lang, 'footerNote'))
  );
}

export function renderTopbar(state, actions) {
  const bar = document.getElementById('topbar');
  if (!bar) return;
  const lang = state.lang;
  const workspaces = state.snapshot?.workspaces || [];
  const allRuns = state.snapshot?.runs || [];
  const wsId = state.selectedWorkspaceId || state.snapshot?.activeRun?.workspace_id || workspaces[0]?.workspace_id || '';
  const wsObj = workspaces.find((w) => w.workspace_id === wsId);
  const wsRuns = wsId ? allRuns.filter((r) => r.workspace_id === wsId) : allRuns;
  const activeRun = wsRuns.find((r) => r.run_id === state.selectedRunId) || state.snapshot?.activeRun || null;
  const parallelCount = Number(state.snapshot?.parallelRunsCount || wsRuns.filter((r) => r.status === 'active' || r.status === 'awaiting_human').length || 0);
  const viewTitle = state.view === 'rules' ? tr(lang, 'navRules')
    : state.view === 'flows' ? tr(lang, 'navFlows')
      : state.view === 'workspace' ? tr(lang, 'navWorkspace')
        : (activeRun ? humanizeRunTitle(activeRun, Math.max(0, wsRuns.findIndex((r) => r.run_id === activeRun.run_id)), lang) : tr(lang, 'navRun'));
  const gradeKey = deriveProtectionGrade(state);
  const gInfo = ENFORCEMENT_GRADES[gradeKey] || ENFORCEMENT_GRADES.mcp_advisory;
  clearAndAppend(bar,
    h('div', { class: 'topbar-group' },
      h('span', { class: 'crumb-ws' }, wsObj?.name || 'project-forge'),
      h('span', { class: 'crumb-sep' }, '/'),
      h('span', { class: 'crumb-title' }, viewTitle),
      activeRun && state.view === 'run' ? statusPill(activeRun.status, lang) : null,
      wsRuns.length > 1 ? h('select', { 'aria-label': tr(lang, 'grpRuns'), value: state.selectedRunId || '', onChange: (e) => actions.selectRun(e.target.value) },
        ...wsRuns.map((r, idx) => h('option', { value: r.run_id, selected: r.run_id === state.selectedRunId }, humanizeRunTitle(r, idx, lang)))) : null,
      parallelCount > 1 ? h('span', { class: 'pill pill-warn' }, tr(lang, 'parallelWarn', { n: parallelCount - 1 })) : null
    ),
    h('div', { class: 'topbar-group' },
      h('span', { class: `status-text tone-${gInfo.tone}`, title: lang === 'en' ? gInfo.descEn : gInfo.descZh }, lang === 'en' ? gInfo.en : gInfo.zh),
      gradeKey === 'mcp_advisory' ? h('button', { class: 'btn btn-sm btn-warn', onClick: () => actions.openModal('hook-guide') }, tr(lang, 'hookGuideBtn')) : null,
      h('button', { class: 'btn btn-sm', onClick: () => actions.openModal('mcp-config') }, tr(lang, 'mcpBtn')),
      h('span', { class: 'sse-pill', title: 'SSE' }, state.sseConnected ? tr(lang, 'sseLive') : tr(lang, 'sseOff')),
      h('button', { class: 'btn btn-sm', onClick: () => actions.toggleTheme() }, state.theme === 'dark' ? tr(lang, 'themeLight') : tr(lang, 'themeDark')),
      h('button', { class: 'btn btn-sm', onClick: () => actions.toggleLang() }, lang === 'zh' ? 'EN' : '中文')
    )
  );
}