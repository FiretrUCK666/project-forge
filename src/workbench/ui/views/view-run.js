// Workspace 1: Run Monitor (#run) — Modular Two-Column Execution Track, Ledger, Approvals & Proposals.
import { h, icon } from '../core/dom.js';
import { foldCompletedTurn, formatTime, formatTraceLine, gradePill, resolveMeta, shouldPierceCollapse, statusPill } from '../core/display.js';
import { renderBlobSlotFrame } from '../core/api.js';
import { deriveProtectionGrade } from '../components/shell.js';
import { renderProposalCard } from '../components/drawer.js';
import { renderFlowTrack } from '../components/flow-track.js';

function renderOnboarding(state, actions) {
  const lang = state.lang;
  const workspaces = state.snapshot?.workspaces || [];
  const ws = workspaces.find((w) => w.workspace_id === state.selectedWorkspaceId) || workspaces[0];
  const wsName = ws ? (ws.name || ws.root_realpath || ws.workspace_id) : (lang === 'zh' ? '选择本地目录并探测校验槽位' : 'Select a local folder to bind');
  const stepBox = (n, title, sub, btn) => h('div', { class: 'hero-step' }, h('span', { class: 'hero-num' }, String(n)), h('strong', null, title), h('div', { class: 'muted' }, sub), btn);
  const step1Btn = workspaces.length === 0
    ? h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.openAttachModal() }, lang === 'zh' ? '+ 绑定目录' : '+ Bind Folder')
    : h('button', { class: 'btn btn-sm', onClick: () => actions.navigate('templates') }, lang === 'zh' ? '去配置' : 'Open Templates');
  return h('div', { class: 'module-card' },
    h('div', { class: 'module-head' }, h('h1', { class: 'page-title' }, lang === 'zh' ? 'project-forge 运行台' : 'project-forge Run Monitor'), gradePill(deriveProtectionGrade(state), lang)),
    h('div', { class: 'hero-steps' },
      stepBox(1, workspaces.length === 0 ? (lang === 'zh' ? '绑定本地项目目录' : 'Bind Local Folder') : (lang === 'zh' ? '配置槽位与模板' : 'Configure Slots & Template'), wsName, step1Btn),
      stepBox(2, lang === 'zh' ? '规则试跑判定' : 'Simulate Rules', lang === 'zh' ? '先看清命中与拦截结果' : 'Preview rule verdicts safely', h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.startSampleDryrun() }, icon('dryrun', 13), lang === 'zh' ? '试跑一条规则' : 'Try Dry-Run')),
      stepBox(3, lang === 'zh' ? '接入 AI 客户端' : 'Connect AI Client', 'MCP + pf guard', h('button', { class: 'btn btn-sm', onClick: () => actions.openModal('mcp-config') }, icon('copy', 13), lang === 'zh' ? '复制连接配置' : 'Copy MCP Config'))
    )
  );
}

function renderInterruptCard(intr, state, actions) {
  const lang = state.lang;
  const truth = intr.machineTruth || {};
  const comp = truth.humanComprehension || {};
  const hwReady = Boolean(state.snapshot?.hardwareStatus?.webauthnRegistered);
  const draftVal = state.shortCodeDrafts[intr.interruptId] ?? '';
  const cell = (k, v) => (v ? h('div', { class: 'truth-cell' }, h('span', { class: 'truth-k' }, k), h('span', { class: 'truth-v' }, String(v))) : null);
  return h('div', { class: 'stack' },
    h('div', { class: 'row-between' },
      h('div', { class: 'row' }, h('h3', { class: 'sub-title' }, resolveMeta(intr.kind, lang).title), statusPill('awaiting_human', lang)),
      intr.shortCode ? h('span', { class: 'approval-code' }, intr.shortCode) : null
    ),
    h('div', { class: 'truth-grid' },
      cell(lang === 'zh' ? '改动摘要' : 'Diff', truth.diffSummary || (truth.touchedPaths || []).join(', ')),
      cell(lang === 'zh' ? '检查结果' : 'Checks', truth.testSummary || (truth.nodeId ? resolveMeta(truth.nodeId, lang).title : '')),
      cell(lang === 'zh' ? '约束说明' : 'Guarantee', comp.propertyPlain),
      cell(lang === 'zh' ? '放行影响' : 'Risk', comp.harmIfBroken)
    ),
    h('details', { class: 'quarantine-box' },
      h('summary', null, lang === 'zh' ? 'AI 自述（已隔离，不作依据）' : 'Quarantined AI Claim'),
      h('pre', null, typeof intr.aiClaim?.explanation === 'string' ? intr.aiClaim.explanation : JSON.stringify(intr.aiClaim || {}, null, 2))
    ),
    h('div', { class: 'row' },
      h('input', { type: 'text', style: { width: '116px' }, value: draftVal, dataset: { focusKey: `intr-${intr.interruptId}` }, placeholder: intr.shortCode || (lang === 'zh' ? '确认码' : 'Code'), onInput: (e) => { state.shortCodeDrafts[intr.interruptId] = e.target.value; } }),
      intr.shortCode ? h('button', { class: 'btn btn-sm', onClick: () => actions.fillShortCode(intr.interruptId, intr.shortCode) }, lang === 'zh' ? '一键填入确认码' : 'Fill Code') : null,
      h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.resolveInterrupt(intr, true, { shortCode: state.shortCodeDrafts[intr.interruptId] || '' }) }, lang === 'zh' ? '批准放行' : 'Approve'),
      hwReady ? h('button', { class: 'btn btn-good btn-sm', onClick: () => actions.resolveInterrupt(intr, true, { useWebAuthn: true }) }, lang === 'zh' ? '硬件密钥' : 'WebAuthn') : null,
      h('button', { class: 'btn btn-danger btn-sm', onClick: () => actions.resolveInterrupt(intr, false, { shortCode: state.shortCodeDrafts[intr.interruptId] || '' }) }, icon('rewind', 13), lang === 'zh' ? '打回修改' : 'Reject')
    )
  );
}

export function renderRunView(state, actions) {
  const runs = state.snapshot?.runs || [];
  const focus = state.snapshot?.focus;
  if (runs.length === 0 || !focus) return renderOnboarding(state, actions);
  const lang = state.lang;
  const specNodes = (state.templates || []).find((t) => t.id === focus.workflowId)?.spec?.nodes || {};
  const steps = Array.isArray(focus.steps) ? focus.steps : [];
  const events = Array.isArray(focus.events) ? focus.events : [];
  const pending = Array.isArray(focus.pendingInterrupts) ? focus.pendingInterrupts : [];
  const drafts = (state.proposals || []).filter((p) => !p.status || p.status === 'draft' || p.status === 'pending');
  const invariants = state.causalData?.columns?.rules || [];
  const pierced = events.filter(shouldPierceCollapse);
  const chainValid = state.auditData?.hashChainValid !== false;
  const isStoppable = focus.status === 'active' || focus.status === 'awaiting_human';
  const doneCount = steps.filter((s) => s.status === 'done').length;
  const trackSteps = steps.map((s) => {
    const specNode = specNodes[s.nodeId];
    const isCur = focus.activeStep && focus.activeStep.nodeId === s.nodeId && s.status !== 'done';
    const status = s.status === 'done' ? 'done' : s.status === 'failed' ? 'failed' : isCur ? (pending.length > 0 || focus.status === 'awaiting_human' ? 'awaiting_human' : 'active') : 'pending';
    return { id: s.nodeId, title: resolveMeta(s.nodeId, lang, { title: specNode?.title }).title, status, slot: specNode?.input?.slot || (s.capabilityId === 'pf.verify.run' ? 'slot:test' : ''), rejectTo: s.rejectTo || '', maxRetries: s.maxRetries ?? 0, raw: s };
  });
  const openStepDrawer = (step) => {
    const s = step.raw;
    actions.openDrawer({ id: s.nodeId, nodeId: s.nodeId, title: step.title, capabilityId: s.capabilityId, status: step.status, rejectTo: s.rejectTo, dependsOn: s.dependsOn, requiredFacts: s.requiredFacts, emits: s.emits, maxRetries: s.maxRetries, sandboxMode: s.sandboxMode, raw: s });
  };
  const leftCol = h('div', { class: 'col-stack' },
    h('section', { class: 'module-card' },
      h('div', { class: 'module-head' },
        h('div', { class: 'row' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '执行链路' : 'Execution Pipeline'), h('span', { class: 'pill' }, lang === 'zh' ? `${doneCount} / ${steps.length} 步` : `${doneCount} / ${steps.length}`), focus.guarantee?.weakestKind ? h('span', { class: 'pill' }, focus.guarantee.weakestKind) : null),
        h('button', { class: state.planResult ? 'btn btn-sm btn-primary' : 'btn btn-sm', onClick: () => actions.toggleFindWay() }, lang === 'zh' ? '最短路径' : 'Shortest Path')
      ),
      focus.rulesDrifted ? h('div', { class: 'banner banner-warn row-between' },
        h('span', null, lang === 'zh' ? `工作区规则已变更（冻结 ${focus.frozenRulesCount ?? 0} 条 / 最新 ${focus.liveRulesCount ?? 0} 条），默认沿用启动快照。` : `Workspace rules changed (${focus.frozenRulesCount ?? 0} frozen / ${focus.liveRulesCount ?? 0} live).`),
        h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.refreshRunRules(focus.runId) }, lang === 'zh' ? '应用最新规则到当前任务' : 'Apply Latest Rules')
      ) : null,
      state.planResult ? h('div', { class: 'card-soft stack' },
        h('div', { class: 'row-between' }, h('strong', null, lang === 'zh' ? '最短合规路径' : 'Shortest Path'), h('button', { class: 'btn btn-sm btn-ghost', onClick: () => actions.toggleFindWay(true) }, icon('close', 13))),
        ...(state.planResult.steps || []).map((st, idx) => h('div', { class: 'row' },
          h('span', { class: 'step-num' }, String(idx + 1).padStart(2, '0')),
          h('span', { class: st.actor === 'human' ? 'pill pill-warn' : 'pill pill-accent' }, st.actor === 'human' ? (lang === 'zh' ? '人类' : 'Human') : 'AI'),
          h('span', null, st.nodeId ? resolveMeta(st.nodeId, lang, { title: specNodes[st.nodeId]?.title }).title : (st.action || ''))
        ))
      ) : null,
      renderFlowTrack(trackSteps, { lang, editable: false, onSelect: openStepDrawer })
    ),
    h('section', { class: 'module-card' },
      h('details', { open: pierced.length > 0 || !chainValid },
        h('summary', { class: 'ledger-summary' },
          h('div', { class: 'row' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '凭证与账本' : 'Proofs & Ledger'), h('span', { class: 'pill' }, `${focus.factsCount || 0} · ${events.length}`)),
          h('span', { class: chainValid ? 'pill pill-good' : 'pill pill-bad' }, chainValid ? (lang === 'zh' ? 'SHA-256 完整' : 'SHA-256 Valid') : (lang === 'zh' ? '哈希异常' : 'Chain Broken'))
        ),
        h('div', { class: 'stack', style: { marginTop: '12px' } },
          ...invariants.slice(0, 6).map((inv) => {
            const okInv = inv.status === 'satisfied' || inv.status === 'passed' || inv.status === 'verified';
            return h('div', { class: 'ledger-row clickable', onClick: () => actions.inspectWhy(focus.runId, inv.ruleId) },
              h('span', { class: 'row' }, icon(okInv ? 'checkCircle' : 'alert', 14), h('span', null, resolveMeta(inv.ruleId, lang, { title: inv.title && inv.title !== inv.ruleId ? inv.title : '' }).title), inv.guaranteeKind ? h('span', { class: 'pill' }, inv.guaranteeKind) : null),
              statusPill(inv.status === 'active' ? 'missing' : inv.status, lang));
          }),
          h('div', { class: 'card-soft' }, foldCompletedTurn(events, lang)),
          ...((pierced.length > 0 ? pierced : events.slice(-6)).map((ev) => {
            const line = formatTraceLine(ev, lang);
            return h('div', { class: 'ledger-row' }, h('span', null, h('strong', null, `${line.verb} · `), line.text), h('span', { class: 'tech-id' }, formatTime(ev.createdAt)));
          }))
        )
      )
    ),
    ...(Array.isArray(focus.slots) ? focus.slots : []).map((sl) => renderBlobSlotFrame(state, sl))
  );
  const rightCol = h('div', { class: 'col-stack' },
    h('section', { class: 'module-card' },
      h('div', { class: 'module-head' },
        h('div', { class: 'row' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '待你拍板' : 'Approvals'), h('span', { class: pending.length > 0 ? 'pill pill-warn' : 'pill pill-good' }, String(pending.length))),
        isStoppable ? h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.toggleAbortConfirm() }, icon('abort', 12), lang === 'zh' ? '中止任务' : 'Abort') : null
      ),
      state.confirmAbort ? h('div', { class: 'card-soft row-between' },
        h('span', null, lang === 'zh' ? '确认中止当前运行？' : 'Abort active run?'),
        h('div', { class: 'row' }, h('button', { class: 'btn btn-sm', onClick: () => actions.toggleAbortConfirm(false) }, lang === 'zh' ? '取消' : 'Cancel'), h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.abortRun(focus.runId) }, lang === 'zh' ? '确认中止' : 'Confirm'))
      ) : null,
      pending.length === 0 ? h('div', { class: 'empty-box' }, focus.status === 'aborted' ? (lang === 'zh' ? '当前任务已中止' : 'Run aborted') : (lang === 'zh' ? '当前无待拍板项' : 'No pending approvals'))
        : h('div', { class: 'stack' }, ...pending.map((intr) => renderInterruptCard(intr, state, actions)))
    ),
    h('aside', { class: 'module-card' },
      h('div', { class: 'module-head' }, h('div', { class: 'row' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '待确认提案' : 'Proposals'), h('span', { class: 'pill' }, String(drafts.length)))),
      drafts.length === 0 ? h('div', { class: 'empty-box' }, lang === 'zh' ? '暂无待确认提案' : 'No pending proposals')
        : h('div', { class: 'stack' }, ...drafts.map((p) => renderProposalCard(p, state, actions)))
    )
  );
  return h('div', { class: 'grid-run' }, leftCol, rightCol);
}