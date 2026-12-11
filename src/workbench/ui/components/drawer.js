// Proposal Card (clean plain-Chinese preview), On-Demand 3-Tab Step/Fact Drawer, and Hook/MCP Modals.
import { clearAndAppend, h, icon } from '../core/dom.js';
import { formatRuleSentence, resolveMeta, scopeLabel, statusPill } from '../core/display.js';
import { RULE_KINDS } from '../core/i18n.js';

export function renderProposalCard(proposal, state, actions) {
  const lang = state.lang;
  const pid = proposal.proposalId || proposal.id;
  let chosenScope = proposal.scope || 'workspace';
  const kindMeta = RULE_KINDS.find((k) => k.id === proposal.kind);
  const title = proposal.title || (kindMeta ? (lang === 'en' ? kindMeta.en : kindMeta.zh) : (proposal.assetId || (lang === 'zh' ? '待确认提案' : 'Draft Proposal')));
  const needsAuth = proposal.kind === 'asset' || proposal.kind === 'team_config';
  const payload = proposal.payload || {};
  const ruleLike = payload.kind && payload.target ? formatRuleSentence({ kind: payload.kind, target: payload.target, requirement: payload.requirement, outcome: payload.outcome }, lang) : null;
  return h('div', { class: 'proposal-item' },
    h('div', { class: 'row-between' },
      h('h3', { class: 'sub-title' }, title),
      h('span', { class: 'pill' }, proposal.kind === 'team_config' ? (lang === 'zh' ? '配置导入' : 'Team Config') : (lang === 'zh' ? '规则提案' : 'Proposal'))
    ),
    ruleLike ? h('div', { class: 'rule-sentence' },
      h('span', null, lang === 'zh' ? '当' : 'When'), h('span', { class: 'inline-token' }, ruleLike.cond),
      h('span', null, lang === 'zh' ? '，先' : ', First'), h('span', { class: 'inline-token' }, ruleLike.req),
      h('span', null, lang === 'zh' ? '，否则' : ', Else'), h('span', { class: 'inline-token' }, ruleLike.act))
      : (proposal.description || proposal.summary ? h('div', { class: 'muted' }, proposal.description || proposal.summary) : null),
    proposal.sourceQuote ? h('div', { class: 'muted' }, `“${proposal.sourceQuote}”`) : null,
    h('div', { class: 'row-between' },
      h('select', { value: chosenScope, 'aria-label': lang === 'zh' ? '作用域' : 'Scope', onChange: (e) => { chosenScope = e.target.value; } },
        ...['run', 'workspace', 'global'].map((sc) => h('option', { value: sc, selected: chosenScope === sc }, scopeLabel(sc, lang)))),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.approveProposal(pid, chosenScope, needsAuth) }, lang === 'zh' ? (needsAuth ? '确认启用' : '批准启用') : 'Approve'),
        h('button', { class: 'btn btn-sm btn-ghost', onClick: () => actions.discardProposal(pid) }, lang === 'zh' ? '暂不采纳' : 'Dismiss')
      )
    )
  );
}

export function renderDrawer(state, actions) {
  const root = document.getElementById('drawer-root');
  if (!root) return;
  const item = state.drawerItem;
  if (!item) { root.hidden = true; return clearAndAppend(root); }
  root.hidden = false;
  const lang = state.lang;
  const tab = state.drawerTab || 'rules';
  const meta = resolveMeta(item.id || item.nodeId || item.capabilityId, lang, { title: item.title, desc: item.description });
  const tabBtn = (id, zh, en) => h('button', { class: tab === id ? 'subtab active' : 'subtab', onClick: () => actions.setDrawerTab(id) }, lang === 'en' ? en : zh);
  let body;
  if (tab === 'input') {
    const inputs = Array.isArray(item.inputs) ? item.inputs : (item.requiredFacts || []);
    const deps = Array.isArray(item.dependsOn) ? item.dependsOn : [];
    body = h('div', { class: 'stack' },
      h('div', { class: 'section-title' }, lang === 'zh' ? '前置依赖步骤' : 'Upstream Dependencies'),
      deps.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '无前置步骤。' : 'None.') : h('div', { class: 'row' }, ...deps.map((d) => h('span', { class: 'pill' }, resolveMeta(d, lang).title))),
      h('div', { class: 'section-title' }, lang === 'zh' ? '所需前置事实' : 'Required Facts'),
      inputs.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '无额外前置凭证。' : 'None.')
        : h('div', { class: 'stack' }, ...inputs.map((inp) => {
          const id = typeof inp === 'string' ? inp : (inp.fact || inp.type || JSON.stringify(inp));
          return h('div', { class: 'card-soft' }, h('strong', null, resolveMeta(id, lang).title), h('div', { class: 'tech-id' }, id));
        }))
    );
  } else if (tab === 'output') {
    const emits = Array.isArray(item.outputs) ? item.outputs : (item.emits || []);
    const facts = Array.isArray(item.facts) ? item.facts : [];
    body = h('div', { class: 'stack' },
      h('div', { class: 'section-title' }, lang === 'zh' ? '签发凭证' : 'Emitted Proofs'),
      emits.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '无直接签发事实。' : 'None.')
        : h('div', { class: 'stack' }, ...emits.map((em) => h('div', { class: 'card-soft' }, h('strong', null, resolveMeta(em, lang).title), h('div', { class: 'tech-id' }, em)))),
      facts.length > 0 ? h('div', { class: 'section-title' }, lang === 'zh' ? '关联机器证据' : 'Recorded Evidence') : null,
      ...facts.map((f) => h('div', { class: 'card-soft' },
        h('div', { class: 'row-between' }, h('strong', null, resolveMeta(f.type || f.subject, lang).title), statusPill(f.verdict || 'verified', lang)),
        f.proof ? h('pre', null, JSON.stringify(f.proof, null, 2)) : null))
    );
  } else {
    body = h('div', { class: 'stack' },
      item.capabilityId ? h('div', { class: 'card-soft' }, h('div', { class: 'muted' }, lang === 'zh' ? '绑定执行能力' : 'Capability'), h('strong', null, resolveMeta(item.capabilityId, lang).title), h('div', { class: 'tech-id' }, item.capabilityId)) : null,
      item.sandboxMode ? h('div', { class: 'card-soft' }, h('div', { class: 'muted' }, lang === 'zh' ? '沙盒模式' : 'Sandbox Mode'), h('strong', null, item.sandboxMode)) : null,
      item.rejectTo ? h('div', { class: 'card-soft' }, h('div', { class: 'muted' }, lang === 'zh' ? '打回策略' : 'Rewind Policy'), h('strong', null, `${resolveMeta(item.rejectTo, lang).title} (${item.rejectTo})`), h('div', { class: 'muted' }, `${lang === 'zh' ? '最多重试：' : 'Max retries: '}${item.maxRetries ?? 3}`)) : null,
      item.raw ? h('details', null, h('summary', { class: 'muted' }, lang === 'zh' ? '原始结构详情' : 'Raw JSON'), h('pre', null, JSON.stringify(item.raw, null, 2))) : null
    );
  }
  root.onclick = () => actions.closeDrawer();
  clearAndAppend(root, h('div', { class: 'drawer-panel', onClick: (e) => e.stopPropagation() },
    h('div', { class: 'row-between' },
      h('div', null, h('div', { class: 'page-title' }, item.title || meta.title), h('div', { class: 'tech-id' }, item.id || item.nodeId || '')),
      h('button', { class: 'btn btn-sm', onClick: () => actions.closeDrawer(), 'aria-label': 'Close' }, icon('close', 14))
    ),
    h('p', { class: 'muted' }, item.description || meta.desc),
    h('div', { class: 'row' }, item.status ? statusPill(item.status, lang) : null, h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.openInDryrun(item) }, lang === 'zh' ? '带入试跑查拦截' : 'Test in Dry-Run')),
    h('div', { class: 'subtabs' }, tabBtn('input', '前置输入', 'Input'), tabBtn('rules', '参数与打回', 'Rules & Rewind'), tabBtn('output', '产出证据', 'Output')),
    body
  ));
}

export function renderModal(state, actions) {
  const root = document.getElementById('modal-root');
  if (!root) return;
  if (!state.modal) { root.hidden = true; return clearAndAppend(root); }
  root.hidden = false;
  const lang = state.lang;
  const isJson = state.modal === 'json-node' || state.modal === 'json-spec';
  if (isJson) {
    const title = state.modal === 'json-node'
      ? (lang === 'zh' ? '编辑步骤原始 JSON（无损保留自定义键）' : 'Edit Node JSON (Lossless)')
      : (lang === 'zh' ? '编辑完整流程 Spec JSON（无损双向编辑）' : 'Edit Full Workflow Spec JSON');
    root.onclick = () => actions.closeModal();
    return clearAndAppend(root, h('div', { class: 'modal-card modal-wide', onClick: (e) => e.stopPropagation() },
      h('div', { class: 'row-between' },
        h('h3', { class: 'page-title' }, title),
        h('button', { class: 'btn btn-sm', onClick: () => actions.closeModal() }, icon('close', 14))
      ),
      state.jsonModalError ? h('div', { class: 'banner banner-bad' }, state.jsonModalError) : null,
      h('textarea', {
        class: 'mono json-textarea', value: state.jsonModalDraft || '', dataset: { focusKey: 'json-modal-editor' },
        onInput: (e) => { state.jsonModalDraft = e.target.value; },
      }),
      h('div', { class: 'row-between' },
        h('span', { class: 'muted' }, lang === 'zh' ? '支持任意自定义字段、when 谓词、docRefs、onFail 与 outputs。' : 'Preserves arbitrary custom fields.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn btn-sm', onClick: () => actions.closeModal() }, lang === 'zh' ? '取消' : 'Cancel'),
          h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.applyJsonModal() }, lang === 'zh' ? '应用 JSON' : 'Apply JSON')
        )
      )
    ));
  }
  const isMcp = state.modal === 'mcp-config';
  const snippet = JSON.stringify(isMcp
    ? { mcpServers: { 'project-forge': { command: 'pf', args: ['mcp'] } } }
    : { hooks: { PreToolUse: [{ command: 'pf guard --event pre-tool', onFailure: 'block' }], PostToolUse: [{ command: 'pf guard --event post-tool' }], Stop: [{ command: 'pf guard --event stop', onFailure: 'block' }] } }, null, 2);
  root.onclick = () => actions.closeModal();
  clearAndAppend(root, h('div', { class: 'modal-card', onClick: (e) => e.stopPropagation() },
    h('div', { class: 'row-between' },
      h('h3', { class: 'page-title' }, isMcp ? (lang === 'zh' ? '标准 MCP 连接配置' : 'Standard MCP Config') : (lang === 'zh' ? '挂载 pf guard 硬拦截钩子' : 'pf guard Hook Setup')),
      h('button', { class: 'btn btn-sm', onClick: () => actions.closeModal() }, icon('close', 14))
    ),
    h('pre', null, snippet),
    h('div', { class: 'row-between' },
      h('span', { class: 'tech-id' }, 'pf init-mcp --print'),
      h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.copyText(snippet) }, icon('copy', 14), lang === 'zh' ? '一键复制' : 'Copy')
    )
  ));
}