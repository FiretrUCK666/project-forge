// Workspace 1: Run Monitor (#run) — Onboarding or Active Run Strip + Causal/Audit Drawers + Focused Approvals Inbox.

import { h, icon } from '../core/dom.js';
import { displayItem, foldCompletedTurn, formatTime, formatTraceLine, gradePill, resolveMeta, shouldPierceCollapse, statusPill } from '../core/display.js';
import { renderBlobSlotFrame } from '../core/api.js';
import { deriveProtectionGrade } from '../components/shell.js';
import { renderProposalCard } from '../components/drawer.js';

function renderOnboarding(state, actions) {
  const lang = state.lang;
  const ws = (state.snapshot?.workspaces || []).find((w) => w.workspace_id === state.selectedWorkspaceId) || (state.snapshot?.workspaces || [])[0];
  const wsName = ws ? (ws.name || ws.root_realpath || ws.workspace_id) : (lang === 'zh' ? '尚未绑定，请先在项目目录运行 pf attach' : 'Not attached yet; run pf attach inside your project');

  return h('div', { class: 'card stack' },
    h('div', { class: 'row-between' },
      h('div', null,
        h('h1', { class: 'page-title' }, lang === 'zh' ? '欢迎来到 project-forge 运行台' : 'Welcome to project-forge Run Monitor'),
        h('p', { class: 'muted' }, lang === 'zh' ? '当前项目暂无活跃对话。先完成下面 3 步，让 AI 在确定性流程内工作：' : 'No active run yet. Complete 3 quick steps:')
      ),
      gradePill(deriveProtectionGrade(state), lang)
    ),
    h('div', { class: 'hero-steps' },
      h('div', { class: 'hero-step' },
        h('span', { class: 'hero-num' }, '1'),
        h('strong', null, lang === 'zh' ? '绑定项目与检查命令' : 'Attach Project & Check Slot'),
        h('div', { class: 'id-card-desc' }, wsName),
        h('button', { class: 'btn btn-sm', onClick: () => actions.navigate('templates') }, lang === 'zh' ? '去配置检查槽位与模板' : 'Configure Slots & Template')
      ),
      h('div', { class: 'hero-step' },
        h('span', { class: 'hero-num' }, '2'),
        h('strong', null, lang === 'zh' ? '安全试跑一条规则' : 'Simulate a Rule in Dry-Run'),
        h('div', { class: 'id-card-desc' }, lang === 'zh' ? '不改仓库文件，提前看清规则何时拦截、何时要求人类拍板。' : 'Test rules safely without touching repository files.'),
        h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.startSampleDryrun() }, icon('dryrun', 14), lang === 'zh' ? '去流程工坊试跑' : 'Try Dry-Run')
      ),
      h('div', { class: 'hero-step' },
        h('span', { class: 'hero-num' }, '3'),
        h('strong', null, lang === 'zh' ? '接入你的 AI 客户端' : 'Connect Your AI Client'),
        h('div', { class: 'id-card-desc' }, lang === 'zh' ? '复制标准 MCP 与 pf guard 钩子配置即可自动拦截违规操作。' : 'Copy standard MCP & pf guard hook config.'),
        h('button', { class: 'btn btn-sm', onClick: () => actions.openModal('mcp-config') }, icon('copy', 14), lang === 'zh' ? '复制 MCP 连接配置' : 'Copy MCP Config')
      )
    )
  );
}

function renderInterruptCard(intr, state, actions) {
  const lang = state.lang;
  const truth = intr.machineTruth || {};
  const comp = truth.humanComprehension || {};
  const hwReady = Boolean(state.snapshot?.hardwareStatus?.webauthnRegistered);
  const draftVal = state.shortCodeDrafts[intr.interruptId] ?? '';
  const cell = (k, v) => v ? h('div', { class: 'truth-cell' }, h('strong', null, k), String(v)) : null;

  return h('div', { class: 'approval-card' },
    h('div', { class: 'row-between' },
      h('strong', null, lang === 'zh' ? '机器实证（待人类拍板）' : 'Machine Truth (Approval Required)'),
      statusPill('awaiting_human', lang)
    ),
    h('div', { class: 'truth-grid' },
      cell(lang === 'zh' ? '确认码：' : 'Code: ', intr.shortCode),
      cell(lang === 'zh' ? '拦截类型：' : 'Kind: ', resolveMeta(intr.kind, lang).title),
      cell(lang === 'zh' ? '改动摘要：' : 'Diff: ', truth.diffSummary || (truth.touchedPaths || []).join(', ')),
      cell(lang === 'zh' ? '测试/失败：' : 'Checks: ', truth.testSummary || (truth.nodeId ? `${truth.nodeId} (${truth.retries || 0})` : '')),
      cell(lang === 'zh' ? '约束说明：' : 'Guarantee: ', comp.propertyPlain),
      cell(lang === 'zh' ? '放行影响：' : 'Risk: ', comp.harmIfBroken)
    ),
    h('details', { class: 'quarantine-box' },
      h('summary', { class: 'muted' }, lang === 'zh' ? 'AI 原始申诉（已隔离，不作依据）' : 'Quarantined AI Claim'),
      h('pre', null, JSON.stringify(intr.aiClaim || {}, null, 2))
    ),
    h('div', { class: 'row' },
      h('input', {
        type: 'text',
        value: draftVal,
        dataset: { focusKey: `intr-${intr.interruptId}` },
        placeholder: lang === 'zh' ? `输入确认码 ${intr.shortCode || ''}` : 'Short code',
        onInput: (e) => { state.shortCodeDrafts[intr.interruptId] = e.target.value; },
      }),
      h('button', { class: 'btn btn-primary', onClick: () => actions.resolveInterrupt(intr, true, { shortCode: state.shortCodeDrafts[intr.interruptId] || '' }) }, lang === 'zh' ? '批准放行' : 'Approve'),
      hwReady ? h('button', { class: 'btn btn-good', onClick: () => actions.resolveInterrupt(intr, true, { useWebAuthn: true }) }, lang === 'zh' ? '硬件密钥' : 'WebAuthn') : null,
      h('button', { class: 'btn btn-danger', onClick: () => actions.resolveInterrupt(intr, false, { shortCode: state.shortCodeDrafts[intr.interruptId] || '' }) }, lang === 'zh' ? '拒绝继续' : 'Reject')
    )
  );
}

export function renderRunView(state, actions) {
  const runs = state.snapshot?.runs || [];
  const focus = state.snapshot?.focus;
  if (runs.length === 0 || !focus) return renderOnboarding(state, actions);

  const lang = state.lang;
  const wfMeta = resolveMeta(focus.workflowId, lang);
  const steps = Array.isArray(focus.steps) ? focus.steps : [];
  const events = Array.isArray(focus.events) ? focus.events : [];
  const pending = Array.isArray(focus.pendingInterrupts) ? focus.pendingInterrupts : [];
  const drafts = (state.proposals || []).filter((p) => !p.status || p.status === 'draft' || p.status === 'pending');
  const invariants = state.causalData?.columns?.rules || [];
  const pierced = events.filter(shouldPierceCollapse);
  const chainValid = state.auditData?.hashChainValid !== false;
  const isStoppable = focus.status === 'active' || focus.status === 'awaiting_human';

  const stepStrip = h('div', { class: 'step-strip' }, ...steps.map((s) => {
    const isActive = focus.activeStep && focus.activeStep.nodeId === s.nodeId && s.status !== 'done';
    const cls = `step-chip ${s.status === 'done' ? 'done' : s.status === 'failed' ? 'failed' : isActive ? 'active' : ''}`;
    return h('button', {
      class: cls,
      onClick: () => actions.openDrawer({
        id: s.nodeId, nodeId: s.nodeId, capabilityId: s.capabilityId, status: s.status,
        rejectTo: s.rejectTo, dependsOn: s.dependsOn, requiredFacts: s.requiredFacts,
        emits: s.emits, maxRetries: s.maxRetries, sandboxMode: s.sandboxMode, raw: s,
      }),
    },
      h('div', { class: 'row-between' }, h('strong', null, resolveMeta(s.nodeId, lang).title), statusPill(s.status, lang)),
      h('span', { class: 'tech-id' }, s.capabilityId || s.nodeId),
      s.rejectTo ? h('span', { class: 'muted', style: { fontSize: '11px' } }, `${lang === 'zh' ? '打回' : 'Rewind'} -> ${s.rejectTo}`) : null
    );
  }));

  const leftCol = h('div', { class: 'stack' },
    h('div', { class: 'card stack' },
      h('div', { class: 'card-head', style: { marginBottom: 0 } },
        h('div', null,
          h('h1', { class: 'page-title' }, wfMeta.title),
          h('div', { class: 'muted' }, `${wfMeta.desc} (${focus.workflowId} · ${focus.lane})`)
        ),
        h('div', { class: 'row' },
          statusPill(focus.status, lang),
          isStoppable ? h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.abortRun(focus.runId) }, icon('abort', 13), lang === 'zh' ? '中止任务' : 'Abort') : null
        )
      ),
      stepStrip,
      h('div', { class: 'row-between' },
        h('span', { class: 'muted' }, `${lang === 'zh' ? '已验证事实数：' : 'Facts: '}${focus.factsCount || 0} · ${lang === 'zh' ? '点击任意步骤查看依赖与打回链路' : 'Click any step to inspect dependencies & rewind'}`),
        h('button', { class: 'btn btn-sm', onClick: () => actions.runFindWay() }, lang === 'zh' ? '查看最短通关路径' : 'Shortest Path')
      ),
      state.planResult ? h('div', { class: 'card-soft stack' },
        h('strong', null, lang === 'zh' ? '内核计算最短合规路径' : 'Kernel Shortest Compliant Path'),
        ...(state.planResult.steps || []).map((st, idx) => h('div', { class: 'muted' }, `${idx + 1}. [${st.actor}] ${st.action || resolveMeta(st.nodeId, lang).title}`))
      ) : null
    ),

    invariants.length > 0 ? h('details', { class: 'card', open: true },
      h('summary', { class: 'section-title', style: { cursor: 'pointer' } }, lang === 'zh' ? `前置事实与核心门禁 (${invariants.length})` : `Core Invariants (${invariants.length})`),
      h('div', { class: 'stack', style: { marginTop: '10px' } },
        ...invariants.slice(0, 8).map((inv) => displayItem({
          id: inv.id, title: inv.title || resolveMeta(inv.ruleId, lang).title,
          description: inv.sourceQuote || inv.kind, status: inv.status,
          extraTags: [h('span', { class: 'bind-tag' }, inv.enforcementGrade || 'kernel')],
        }, { lang, clickable: true, onClick: () => actions.inspectWhy(focus.runId, inv.ruleId) }))
      )
    ) : null,

    h('details', { class: 'card' },
      h('summary', { class: 'row-between', style: { cursor: 'pointer' } },
        h('span', { class: 'section-title' }, lang === 'zh' ? `执行轨迹与哈希账本 (${events.length} 条)` : `Execution Trace & Ledger (${events.length})`),
        h('span', { class: chainValid ? 'pill pill-good' : 'pill pill-bad' }, chainValid ? (lang === 'zh' ? 'SHA-256 哈希链完整' : 'Hash Chain Valid') : (lang === 'zh' ? '哈希链异常' : 'Hash Chain Broken'))
      ),
      h('div', { class: 'stack', style: { marginTop: '10px' } },
        h('div', { class: 'card-soft' }, h('strong', null, lang === 'zh' ? '摘要：' : 'Summary: '), foldCompletedTurn(events, lang)),
        ...((pierced.length > 0 ? pierced : events.slice(-10)).map((ev) => {
          const line = formatTraceLine(ev, lang);
          return h('div', { class: 'trace-row row-between' },
            h('span', null, h('strong', null, `[${line.verb}] `), line.text),
            h('span', { class: 'tech-id' }, formatTime(ev.createdAt))
          );
        }))
      )
    ),
    ...(Array.isArray(focus.slots) ? focus.slots : []).map((sl) => renderBlobSlotFrame(state, sl))
  );

  const rightCol = h('div', { class: 'card stack' },
    h('div', { class: 'row-between' },
      h('h2', { class: 'section-title' }, lang === 'zh' ? '待我拍板与配置确认' : 'Approvals & Proposals'),
      h('span', { class: pending.length + drafts.length > 0 ? 'pill pill-warn' : 'pill pill-good' }, String(pending.length + drafts.length))
    ),
    pending.length === 0 && drafts.length === 0
      ? h('div', { class: 'empty-box' }, lang === 'zh' ? '当前无阻塞项，AI 正按流程护栏自动推进。' : 'Inbox clear. AI is running cleanly within guardrails.')
      : null,
    ...pending.map((intr) => renderInterruptCard(intr, state, actions)),
    ...drafts.map((p) => renderProposalCard(p, state, actions))
  );

  return h('div', { class: 'grid-2' }, leftCol, rightCol);
}
