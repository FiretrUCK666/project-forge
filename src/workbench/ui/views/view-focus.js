// View 1: Today Focus (#focus) — First-Run 3-Step Hero OR Active Run Step Strip + Denoised Feed + Machine-Truth Proof Card.

import { attachSmartScroll, h, icon } from '../core/dom.js';
import { displayItem, foldCompletedTurn, formatTime, formatTraceLine, gradePill, resolveMeta, shouldPierceCollapse, statusPill } from '../core/display.js';
import { renderBlobSlotFrame } from '../core/api.js';
import { deriveProtectionGrade } from '../components/shell.js';

function renderFirstRunHero(state, actions) {
  const lang = state.lang;
  const ws = (state.snapshot?.workspaces || [])[0];
  const wsName = ws ? (ws.name || ws.root_realpath || ws.workspace_id) : (lang === 'zh' ? '尚未绑定，可在项目目录运行 pf init' : 'Run pf init inside a repo');

  return h('div', { class: 'card' },
    h('div', { class: 'row-between' },
      h('div', null,
        h('h1', { class: 'page-title' }, lang === 'zh' ? '欢迎使用 project-forge 工作台' : 'Welcome to project-forge Workbench'),
        h('p', { class: 'muted' }, lang === 'zh' ? '暂无进行中的 AI 对话。先按下面 3 步花 30 秒体验确定性护栏：' : 'No active run yet. Follow these 3 quick steps:')
      ),
      gradePill(deriveProtectionGrade(state), lang)
    ),
    h('div', { class: 'hero-steps' },
      h('div', { class: 'hero-step' },
        h('span', { class: 'hero-num' }, '1'),
        h('strong', null, lang === 'zh' ? '已绑定项目文件夹' : 'Project Folder Bound'),
        h('div', { class: 'id-card-desc' }, wsName),
        h('span', { class: 'muted' }, lang === 'zh' ? '全部状态存在 ~/.project-forge，绝不污染项目仓库。' : 'State stays in ~/.project-forge with zero repo clutter.')
      ),
      h('div', { class: 'hero-step' },
        h('span', { class: 'hero-num' }, '2'),
        h('strong', null, lang === 'zh' ? '零风险模拟一条规则' : 'Try a Safe Dry-Run'),
        h('div', { class: 'id-card-desc' }, lang === 'zh' ? '假装改一个受保护文件，看看规则怎么逐条核对并指路。' : 'Simulate an edit and inspect every rule verdict.'),
        h('button', { class: 'btn btn-primary', onClick: () => actions.startSampleDryrun() }, icon('dryrun', 14), lang === 'zh' ? '点我直接试跑体验一条规则' : 'Try a Sample Dry-Run')
      ),
      h('div', { class: 'hero-step' },
        h('span', { class: 'hero-num' }, '3'),
        h('strong', null, lang === 'zh' ? '接入你的 AI 工具' : 'Connect Your AI Client'),
        h('div', { class: 'id-card-desc' }, lang === 'zh' ? '复制标准 5 行 MCP 配置给任意 AI 客户端即可护航。' : 'Copy the standard 5-line MCP config into any AI client.'),
        h('button', { class: 'btn', onClick: () => actions.openModal('mcp-config') }, icon('copy', 14), lang === 'zh' ? '复制给 AI 的连接配置' : 'Copy AI Connection Config')
      )
    )
  );
}

function renderInlineApproval(intr, state, actions) {
  const lang = state.lang;
  const truth = intr.machineTruth || {};
  const comp = truth.humanComprehension || {};
  let codeVal = '';
  const hwReady = Boolean(state.snapshot?.hardwareStatus?.webauthnRegistered);
  const cell = (k, v) => v ? h('div', { class: 'truth-cell' }, h('strong', null, k), String(v)) : null;

  return h('div', { class: 'approval-card' },
    h('div', { class: 'row-between' },
      h('strong', null, lang === 'zh' ? '内核已核实事实（待你拍板）' : 'Verified Machine Truth'),
      statusPill('awaiting_human', lang)
    ),
    h('div', { class: 'truth-grid' },
      cell(lang === 'zh' ? '确认码：' : 'Code: ', intr.shortCode),
      cell(lang === 'zh' ? '拦截原因：' : 'Reason: ', resolveMeta(intr.kind, lang).title),
      cell(lang === 'zh' ? '改动范围：' : 'Diff: ', truth.diffSummary),
      cell(lang === 'zh' ? '实跑验证：' : 'Checks: ', truth.testSummary),
      cell(lang === 'zh' ? '保障目标：' : 'Guarantee: ', comp.propertyPlain),
      cell(lang === 'zh' ? '放行风险：' : 'Risk: ', comp.harmIfBroken)
    ),
    h('details', { class: 'quarantine-box' },
      h('summary', { class: 'muted' }, lang === 'zh' ? 'AI 声明（未经验证，已隔离）' : 'AI Claim (Unverified, Quarantined)'),
      h('pre', null, JSON.stringify(intr.aiClaim || {}, null, 2))
    ),
    h('div', { class: 'row' },
      h('input', { type: 'text', placeholder: lang === 'zh' ? `输入确认码（如 ${intr.shortCode || 'PF-XXXXXX'}）` : 'Short code', onInput: (e) => { codeVal = e.target.value; } }),
      h('button', { class: 'btn btn-primary', onClick: () => actions.resolveInterrupt(intr, true, { shortCode: codeVal }) }, lang === 'zh' ? '批准放行' : 'Approve'),
      hwReady ? h('button', { class: 'btn btn-good', onClick: () => actions.resolveInterrupt(intr, true, { useWebAuthn: true }) }, lang === 'zh' ? '硬件密钥批准' : 'Hardware Key') : null,
      h('button', { class: 'btn btn-danger', onClick: () => actions.resolveInterrupt(intr, false, { shortCode: codeVal }) }, lang === 'zh' ? '拒绝继续' : 'Reject')
    )
  );
}

export function renderFocusView(state, actions) {
  const runs = state.snapshot?.runs || [];
  const focus = state.snapshot?.focus;
  if (runs.length === 0 || !focus) return renderFirstRunHero(state, actions);

  const lang = state.lang;
  const wfMeta = resolveMeta(focus.workflowId, lang);
  const steps = Array.isArray(focus.steps) ? focus.steps : [];
  const events = Array.isArray(focus.events) ? focus.events : [];
  const pending = Array.isArray(focus.pendingInterrupts) ? focus.pendingInterrupts : [];
  const pierced = events.filter(shouldPierceCollapse);
  const summaryMsg = pending.length > 0
    ? (lang === 'zh' ? '流程已安全暂停，正在等你对照右侧机器事实拍板。' : 'Paused safely awaiting your decision.')
    : focus.status === 'completed'
      ? (lang === 'zh' ? '本轮所有必需检查均已拿到可信回执。' : 'All required checks passed.')
      : (lang === 'zh' ? 'AI 正在规则护栏内推进，点任意步骤查看输入、规则与产出。' : 'Running within guardrails. Click any step to inspect.');

  const stepStrip = h('div', { class: 'step-strip' }, ...steps.map((s) => {
    const isActive = focus.activeStep && focus.activeStep.nodeId === s.nodeId && s.status !== 'done';
    const cls = `step-chip ${s.status === 'done' ? 'done' : s.status === 'failed' ? 'failed' : isActive ? 'active' : ''}`;
    return h('button', {
      class: cls,
      onClick: () => actions.openDrawer({ id: s.nodeId, nodeId: s.nodeId, capabilityId: s.capabilityId, status: s.status, rejectTo: s.rejectTo, raw: s }),
    },
      h('div', { class: 'row-between' }, h('strong', null, resolveMeta(s.nodeId, lang).title), statusPill(s.status, lang)),
      h('span', { class: 'tech-id' }, s.capabilityId ? `${lang === 'zh' ? '工具' : 'Tool'}: ${s.capabilityId}` : s.nodeId)
    );
  }));

  const traceBox = h('div', { class: 'trace-box' },
    events.length === 0 ? h('div', { class: 'muted' }, lang === 'zh' ? '暂无过程事件。' : 'No trace events yet.')
      : events.map((ev) => {
        const line = formatTraceLine(ev, lang);
        return h('div', { class: 'trace-row' },
          h('div', { class: 'row-between' },
            h('span', { class: line.failed ? 'pill pill-bad' : line.approval ? 'pill pill-warn' : '' }, line.text),
            h('span', { class: 'tech-id' }, formatTime(ev.createdAt))
          ),
          h('details', null, h('summary', { class: 'muted' }, lang === 'zh' ? '查看技术详情' : 'Details'), h('pre', null, JSON.stringify(ev.payload || {}, null, 2)))
        );
      })
  );
  attachSmartScroll(traceBox, state);

  const leftCol = h('div', { class: 'stack' },
    h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        h('div', null, h('h1', { class: 'page-title' }, wfMeta.title), h('p', { class: 'muted' }, summaryMsg)),
        h('div', { class: 'row' },
          statusPill(focus.status || 'active', lang),
          h('button', { class: 'btn btn-sm', onClick: () => actions.navigate('pipeline') }, lang === 'zh' ? '查看因果全景图' : 'Causal Graph')
        )
      ),
      stepStrip
    ),
    h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        h('h2', { class: 'section-title' }, lang === 'zh' ? '降噪实时动态' : 'Denoised Activity Feed'),
        h('span', { class: 'muted' }, `${lang === 'zh' ? '已核实事实：' : 'Verified facts: '}${focus.factsCount ?? 0}`)
      ),
      ...pierced.map((ev) => h('div', { class: 'banner banner-warn', style: { marginBottom: '8px' } }, formatTraceLine(ev, lang).text)),
      h('details', { open: events.length <= 6 },
        h('summary', { class: 'muted', style: { cursor: 'pointer', marginBottom: '6px' } }, `${lang === 'zh' ? '本轮摘要：' : 'Turn summary: '}${foldCompletedTurn(events, lang)}`),
        traceBox
      )
    )
  );

  const rightCol = h('div', { class: 'stack' },
    pending.length > 0
      ? h('div', { class: 'stack' }, ...pending.map((intr) => renderInlineApproval(intr, state, actions)))
      : h('div', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', { class: 'section-title' }, lang === 'zh' ? '内核核实与证据卡' : 'Machine-Truth Proof Card'), gradePill(deriveProtectionGrade(state), lang)),
        displayItem({ id: focus.activeStep?.nodeId || focus.workflowId, tool: focus.activeStep?.capabilityId || '', status: focus.activeStep?.status || focus.status }, {
          lang, clickable: true,
          onClick: () => actions.openDrawer({ id: focus.activeStep?.nodeId || focus.workflowId, capabilityId: focus.activeStep?.capabilityId, status: focus.activeStep?.status || focus.status, raw: focus.activeStep || focus }),
        }),
        h('div', { class: 'row', style: { marginTop: '12px' } },
          h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.navigate('dryrun') }, lang === 'zh' ? '试跑检查下一步会不会被拦' : 'Dry-Run Next Step'),
          h('button', { class: 'btn btn-sm', onClick: () => actions.navigate('audit') }, lang === 'zh' ? '查看历史实证账本' : 'Audit Ledger')
        )
      ),
    ...(focus.slots || []).map((slot) => renderBlobSlotFrame(state, slot))
  );

  return h('div', { class: 'grid-2' }, leftCol, rightCol);
}
