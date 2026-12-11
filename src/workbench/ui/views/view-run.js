// View 1: Run Overview (#run) — 3-step live onboarding, active run telemetry,
// SVG flow track, stagnation/deadEnds, localized ledger, and Human Inbox with machineTruth.
import { h, icon } from '../core/dom.js';
import { formatTime, resolveMeta, roleLabel, statusPill } from '../core/display.js';
import { renderFlowTrack } from '../components/flow-track.js';
import { renderProposalCard } from '../components/drawer.js';

function renderOnboarding(state, actions) {
  const lang = state.lang, wsCount = (state.snapshot?.workspaces || []).length, probe = state.hookProbeResult;
  const step = (num, title, desc, btnLbl, done, disabled, onClick) => h('div', { class: 'hero-step' },
    h('div', { class: 'row-between', style: { width: '100%' } }, h('span', { class: 'hero-num' }, String(num)), done ? statusPill('passed', lang) : null),
    h('strong', null, title), h('p', { class: 'muted' }, desc),
    h('button', { class: 'btn btn-sm ' + (done ? '' : 'btn-primary'), disabled, onClick }, btnLbl)
  );
  return h('section', { class: 'module-card' },
    h('div', { class: 'module-head' },
      h('h1', { class: 'page-title' }, lang === 'zh' ? '开始使用 project-forge 确定性工作流' : 'Get Started with project-forge'),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-sm', onClick: () => actions.openModal('mcp-config') }, icon('terminal', 13), 'MCP'),
        h('button', { class: 'btn btn-sm', onClick: () => actions.openModal('guard-config') }, icon('shield', 13), 'pf guard')
      )
    ),
    h('div', { class: 'hero-steps' },
      step(1, lang === 'zh' ? '1. 绑定项目目录' : '1. Attach Folder', lang === 'zh' ? '关联本地仓库并探测测试槽位。' : 'Attach local repository without modifying files.', lang === 'zh' ? '绑定目录' : 'Attach Folder', wsCount > 0, false, () => actions.openAttachModal()),
      step(2, lang === 'zh' ? '2. 探针自检钩子' : '2. Probe Hook', probe ? `${probe.code} (${probe.enforcementGrade})` : (lang === 'zh' ? '验证 pf guard 硬拦截钩子在线。' : 'Verify pf guard hook block & heartbeat.'), lang === 'zh' ? '探针自检' : 'Probe Hook', Boolean(probe?.ok), wsCount === 0, () => actions.probeGuardHook()),
      step(3, lang === 'zh' ? '3. 启动运行或规则' : '3. Start Run', lang === 'zh' ? '按默认流程开启运行，或先配规则。' : 'Start governed run with default template.', lang === 'zh' ? '启动任务' : 'Start Run', false, wsCount === 0, () => actions.startNewRun())
    )
  );
}

function renderTruthKv(obj) {
  const entries = obj && typeof obj === 'object' ? Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== '') : [];
  if (entries.length === 0) return null;
  return h('div', { class: 'truth-grid' }, ...entries.slice(0, 8).map(([k, v]) => h('div', { class: 'truth-cell' },
    h('span', { class: 'truth-k mono' }, k),
    h('span', { class: 'truth-v mono' }, typeof v === 'string' ? v : JSON.stringify(v))
  )));
}

function renderInterrupts(interrupts, state, actions) {
  if (interrupts.length === 0) return null;
  const lang = state.lang, hw = state.snapshot?.hardwareAuth;
  const needHw = Boolean(hw?.required || (hw?.webauthnRegistered && Number(hw?.credentialCount || 0) > 0));
  return h('section', { class: 'module-card' },
    h('div', { class: 'module-head' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '人工裁决收件箱 (Human Inbox)' : 'Human Inbox'), h('span', { class: 'pill pill-warn' }, String(interrupts.length))),
    ...interrupts.map((intr) => h('div', { class: 'card-soft stack' },
      h('div', { class: 'row-between' },
        h('div', { class: 'row' }, h('strong', null, resolveMeta(intr.kind, lang).title), h('span', { class: 'tech-id' }, intr.kind), intr.shortCode ? h('span', { class: 'approval-code' }, intr.shortCode) : null),
        statusPill(intr.status || 'pending', lang)
      ),
      intr.reason ? h('p', { class: 'muted' }, intr.reason) : null,
      renderTruthKv(intr.machineTruth),
      intr.aiClaim ? h('details', { class: 'quarantine-box' }, h('summary', null, 'aiClaim'), h('pre', null, JSON.stringify(intr.aiClaim, null, 2))) : null,
      h('div', { class: 'row' },
        h('input', { type: 'text', class: 'mono', placeholder: intr.shortCode || 'PF-XXXXXX', value: state.shortCodeDrafts[intr.interruptId] ?? intr.shortCode ?? '', dataset: { focusKey: `intr-code-${intr.interruptId}` }, onInput: (e) => { state.shortCodeDrafts[intr.interruptId] = e.target.value; } }),
        h('button', { class: 'btn btn-good btn-sm', onClick: () => actions.resolveInterrupt(intr, true, { shortCode: state.shortCodeDrafts[intr.interruptId] || intr.shortCode, useWebAuthn: needHw }) }, icon('check', 13), lang === 'zh' ? '批准放行' : 'Approve'),
        h('button', { class: 'btn btn-danger btn-sm', onClick: () => actions.resolveInterrupt(intr, false, { shortCode: state.shortCodeDrafts[intr.interruptId] || intr.shortCode, useWebAuthn: needHw }) }, icon('close', 13), lang === 'zh' ? '打回修改' : 'Reject')
      )
    ))
  );
}

export function renderRunView(state, actions) {
  const lang = state.lang, snap = state.snapshot, run = snap?.activeRun || null, focus = snap?.focus || null;
  const interrupts = snap?.interrupts || [], proposals = (state.proposals || []).filter((p) => !p.status || p.status === 'draft' || p.status === 'pending');
  const propBox = proposals.length > 0 ? h('section', { class: 'module-card' },
    h('div', { class: 'module-head' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '待审提案 (Proposals)' : 'Pending Proposals'), h('span', { class: 'pill pill-accent' }, String(proposals.length))),
    ...proposals.map((p) => renderProposalCard(p, state, actions))
  ) : null;
  if (!run || !focus) return h('div', { class: 'col-stack' }, renderOnboarding(state, actions), renderInterrupts(interrupts, state, actions), propBox);

  const deadEnds = focus.deadEnds || [], facts = snap.facts || [];
  const nodes = (focus.steps || []).map((n) => ({ ...n, id: n.nodeId || n.id, title: resolveMeta(n.nodeId || n.id, lang, { title: n.title }).title }));
  const headerCard = h('section', { class: 'module-card' },
    h('div', { class: 'module-head' },
      h('div', { class: 'row' },
        h('h1', { class: 'page-title' }, resolveMeta(run.workflow_id, lang).title), statusPill(run.status, lang),
        h('span', { class: 'pill' }, run.lane === 'integrate' ? 'integrate' : 'draft'),
        h('span', { class: snap.postHookOnline ? 'pill pill-good' : 'pill' }, resolveMeta(snap.enforcementGrade || 'mcp_advisory', lang).title),
        (snap.parallelRunsCount || 0) > 1 ? h('span', { class: 'pill pill-warn' }, `${snap.parallelRunsCount} ${lang === 'zh' ? '并发' : 'parallel'}`) : null
      ),
      h('div', { class: 'row' },
        run.lane === 'draft' ? h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.promoteRun(run.run_id) }, lang === 'zh' ? '升格为正式合入' : 'Promote to Integrate') : null,
        h('button', { class: 'btn btn-sm', onClick: () => actions.probeGuardHook() }, lang === 'zh' ? '钩子自检' : 'Probe Hook'),
        h('button', { class: 'btn btn-sm', onClick: () => actions.startNewRun() }, lang === 'zh' ? '新开会话' : 'New Run'),
        state.confirmAbort
          ? h('button', { class: 'btn btn-danger btn-sm', onClick: () => actions.abortRun(run.run_id) }, lang === 'zh' ? '确认中止' : 'Confirm Abort')
          : h('button', { class: 'btn btn-sm', onClick: () => actions.toggleAbortConfirm(true) }, lang === 'zh' ? '中止' : 'Abort')
      )
    ),
    h('div', { class: 'truth-grid' },
      h('div', { class: 'truth-cell' }, h('span', { class: 'truth-k' }, 'Run ID'), h('span', { class: 'truth-v mono' }, run.run_id)),
      h('div', { class: 'truth-cell' }, h('span', { class: 'truth-k' }, lang === 'zh' ? '会话 / 隔离' : 'Session / Isolation'), h('span', { class: 'truth-v mono' }, `${run.session_key || 'unbound'} / ${run.isolation_mode || 'in-place-audited'}`)),
      h('div', { class: 'truth-cell' }, h('span', { class: 'truth-k' }, lang === 'zh' ? '风险等级' : 'Risk'), h('span', { class: 'truth-v mono' }, `${run.risk_tier} (peak ${run.peak_risk_tier || run.risk_tier})`)),
      h('div', { class: 'truth-cell' }, h('span', { class: 'truth-k' }, lang === 'zh' ? '停滞 / 假设' : 'Stagnation'), h('span', { class: 'truth-v mono' }, `${run.stagnation_count || 0} / ${run.active_hypothesis || '-'}`))
    )
  );
  const trackCard = h('section', { class: 'module-card' },
    h('div', { class: 'module-head' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '执行链路图谱' : 'Execution Graph'), h('button', { class: 'btn btn-sm', onClick: () => actions.navigate('flows') }, lang === 'zh' ? '在流程编排器中调整' : 'Edit Flow')),
    renderFlowTrack(nodes, { lang, selectedId: state.drawerItem?.id, onSelect: (node) => actions.openDrawer(node) })
  );
  const sideCol = h('div', { class: 'col-stack' },
    deadEnds.length > 0 ? h('section', { class: 'module-card' },
      h('div', { class: 'module-head' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '死路与停滞诊断' : 'Dead-Ends'), h('span', { class: 'pill pill-bad' }, String(deadEnds.length))),
      ...deadEnds.map((de) => h('div', { class: 'card-soft' }, h('div', { class: 'row-between' }, h('strong', { class: 'mono' }, de.capabilityId || de.fingerprint), h('span', { class: 'muted' }, formatTime(de.at))), h('div', { class: 'muted' }, de.summary || de.fingerprint)))
    ) : null,
    h('section', { class: 'module-card' },
      h('div', { class: 'module-head' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '机器证据台账' : 'Evidence Ledger'), h('span', { class: 'pill' }, String(facts.length))),
      facts.length === 0 ? h('div', { class: 'empty-box' }, lang === 'zh' ? '尚无产出事实验证。' : 'No facts recorded yet.')
        : h('div', { class: 'stack' }, ...facts.slice(-14).reverse().map((f) => h('div', { class: 'ledger-row' },
          h('div', { class: 'stack', style: { gap: '2px' } },
            h('div', { class: 'row' }, h('strong', null, resolveMeta(f.type, lang).title), h('span', { class: 'inline-token' }, resolveMeta(f.proof?.kind || f.producerKind || 'kernel-exec', lang).title)),
            h('span', { class: 'tech-id' }, `${f.subject || f.type} · ${roleLabel(f.proof?.actor || f.role || 'solo', lang)}`)
          ),
          h('div', { class: 'row' }, statusPill(f.verdict, lang), h('button', { class: 'btn btn-sm', onClick: () => actions.inspectWhy(run.run_id, f.type) }, lang === 'zh' ? '溯源' : 'Why'))
        )))
    )
  );
  return h('div', { class: 'col-stack' }, headerCard, renderInterrupts(interrupts, state, actions), propBox, h('div', { class: 'grid-run' }, trackCard, sideCol));
}
