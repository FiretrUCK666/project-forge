// Slide-in 3-Tab Inspector Drawer (Input | Rules & Params | Outputs), Draft Proposal Card, and 5-Line Hook Guide Modal.

import { clearAndAppend, h, icon } from '../core/dom.js';
import { resolveMeta, scopeLabel, statusPill } from '../core/display.js';
import { RULE_KINDS } from '../core/i18n.js';

export function renderProposalCard(proposal, state, actions) {
  const lang = state.lang;
  let chosenScope = proposal.scope || 'workspace';
  const kindMeta = RULE_KINDS.find((k) => k.id === proposal.kind);
  const title = proposal.title || (kindMeta ? (lang === 'en' ? kindMeta.en : kindMeta.zh) : (proposal.assetId || proposal.id));
  const desc = proposal.description || proposal.summary || (kindMeta ? (lang === 'en' ? kindMeta.descEn : kindMeta.descZh) : '');

  return h('div', { class: 'proposal-card' },
    h('div', { class: 'row-between' },
      h('div', { class: 'row' }, h('span', { class: 'pill pill-accent' }, lang === 'zh' ? '草拟提案 · 待确认' : 'Draft Proposal'), h('strong', null, title)),
      proposal.id ? h('span', { class: 'tech-id' }, proposal.id) : null
    ),
    desc ? h('div', { class: 'id-card-desc' }, desc) : null,
    proposal.sourceQuote ? h('div', { class: 'muted' }, `${lang === 'zh' ? '你的原话依据：' : 'Source quote: '}“${proposal.sourceQuote}”`) : null,
    h('div', { class: 'row-between' },
      h('div', { class: 'row' },
        h('span', { class: 'muted' }, lang === 'zh' ? '生效范围：' : 'Scope:'),
        h('select', { value: chosenScope, onChange: (e) => { chosenScope = e.target.value; } },
          ...['run', 'workspace', 'global'].map((sc) => h('option', { value: sc, selected: chosenScope === sc }, scopeLabel(sc, lang)))
        )
      ),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.approveProposal(proposal.id, chosenScope) }, lang === 'zh' ? '批准启用' : 'Approve'),
        h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.discardProposal(proposal.id) }, lang === 'zh' ? '丢弃' : 'Discard')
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
      deps.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '无前置步骤，可直接开始。' : 'No upstream step dependencies.')
        : h('div', { class: 'row' }, ...deps.map((d) => h('span', { class: 'pill' }, resolveMeta(d, lang).title))),
      h('div', { class: 'section-title' }, lang === 'zh' ? '所需事实与输入' : 'Required Facts & Inputs'),
      inputs.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '无需额外前置凭证。' : 'No extra input facts required.')
        : h('div', { class: 'stack' }, ...inputs.map((inp) => {
          const id = typeof inp === 'string' ? inp : (inp.fact || inp.type || JSON.stringify(inp));
          return h('div', { class: 'card-soft' }, h('strong', null, resolveMeta(id, lang).title), h('div', { class: 'tech-id' }, id));
        }))
    );
  } else if (tab === 'output') {
    const emits = Array.isArray(item.outputs) ? item.outputs : (item.emits || []);
    const facts = Array.isArray(item.facts) ? item.facts : [];
    body = h('div', { class: 'stack' },
      h('div', { class: 'section-title' }, lang === 'zh' ? '完成后签发的凭证' : 'Emitted Proofs'),
      emits.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '该项不直接签发新事实。' : 'No direct fact emitted.')
        : h('div', { class: 'stack' }, ...emits.map((em) => h('div', { class: 'card-soft' }, h('strong', null, resolveMeta(em, lang).title), h('div', { class: 'tech-id' }, em)))),
      facts.length > 0 ? h('div', { class: 'section-title' }, lang === 'zh' ? '历史实证记录' : 'Recorded Evidence') : null,
      ...facts.map((f) => h('div', { class: 'card-soft' },
        h('div', { class: 'row-between' }, h('strong', null, resolveMeta(f.type || f.subject, lang).title), statusPill(f.verdict || 'verified', lang)),
        f.proof ? h('pre', null, JSON.stringify(f.proof, null, 2)) : null
      ))
    );
  } else {
    body = h('div', { class: 'stack' },
      item.capabilityId ? h('div', { class: 'card-soft' }, h('div', { class: 'muted' }, lang === 'zh' ? '绑定工具 / 能力' : 'Bound Capability'), h('strong', null, resolveMeta(item.capabilityId, lang).title), h('div', { class: 'tech-id' }, item.capabilityId)) : null,
      item.doc ? h('div', { class: 'card-soft' }, h('div', { class: 'muted' }, lang === 'zh' ? '绑定必读文档' : 'Bound Document'), h('strong', null, item.doc)) : null,
      item.rejectTo ? h('div', { class: 'card-soft' }, h('div', { class: 'muted' }, lang === 'zh' ? '失败打回策略' : 'Rework Target'), h('strong', null, `${lang === 'zh' ? '不通过时打回：' : 'Reject -> '}${resolveMeta(item.rejectTo, lang).title}`), item.maxRetries ? h('div', { class: 'muted' }, `${lang === 'zh' ? '最多重试：' : 'Max retries: '}${item.maxRetries}`) : null) : null,
      item.sourceQuote ? h('div', { class: 'card-soft' }, h('div', { class: 'muted' }, lang === 'zh' ? '规则原话出处' : 'Rule Source Quote'), h('div', null, `“${item.sourceQuote}”`)) : null,
      item.raw ? h('details', null, h('summary', { class: 'muted' }, lang === 'zh' ? '技术详情（原始配置）' : 'Technical Details'), h('pre', null, JSON.stringify(item.raw, null, 2))) : null
    );
  }

  root.onclick = () => actions.closeDrawer();
  clearAndAppend(root, h('div', { class: 'drawer-panel', onClick: (e) => e.stopPropagation() },
    h('div', { class: 'row-between' },
      h('div', null, h('div', { class: 'page-title' }, item.title || meta.title), h('div', { class: 'tech-id' }, item.id || item.nodeId || '')),
      h('button', { class: 'btn btn-sm', onClick: () => actions.closeDrawer(), 'aria-label': 'Close' }, icon('close', 14))
    ),
    h('p', { class: 'id-card-desc' }, item.description || meta.desc),
    h('div', { class: 'row' },
      item.status ? statusPill(item.status, lang) : null,
      h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.openInDryrun(item) }, lang === 'zh' ? '带入试跑查原因' : 'Inspect in Dry-Run')
    ),
    h('div', { class: 'subtabs' }, tabBtn('input', '输入', 'Input'), tabBtn('rules', '规则与参数', 'Rules & Params'), tabBtn('output', '产出', 'Output')),
    body
  ));
}

export function renderModal(state, actions) {
  const root = document.getElementById('modal-root');
  if (!root) return;
  if (!state.modal) { root.hidden = true; return clearAndAppend(root); }
  root.hidden = false;
  const lang = state.lang;
  const isMcp = state.modal === 'mcp-config';
  const snippet = JSON.stringify(isMcp
    ? { mcpServers: { 'project-forge': { command: 'pf', args: ['mcp'] } } }
    : { hooks: { PreToolUse: [{ command: 'pf guard --event pre-tool', onFailure: 'block' }], PostToolUse: [{ command: 'pf guard --event post-tool' }] } }, null, 2);

  root.onclick = () => actions.closeModal();
  clearAndAppend(root, h('div', { class: 'modal-card', onClick: (e) => e.stopPropagation() },
    h('div', { class: 'row-between' },
      h('h3', { class: 'page-title' }, isMcp ? (lang === 'zh' ? '复制给 AI 客户端的标准 MCP 配置' : 'Standard MCP Config') : (lang === 'zh' ? '5 行接入 pf guard 钩子，升级为硬拦截' : '5-Line pf guard Hook Setup')),
      h('button', { class: 'btn btn-sm', onClick: () => actions.closeModal() }, icon('close', 14))
    ),
    h('p', { class: 'id-card-desc' }, isMcp
      ? (lang === 'zh' ? 'project-forge 不会私改任何 AI 客户端的配置文件。把下面标准配置粘贴到你的 AI 工具里即可：' : 'Paste this standard MCP config into your AI client:')
      : (lang === 'zh' ? '在客户端钩子配置里加上下面 5 行命令后，工作台收到心跳就会自动升级为「钩子硬拦截」：' : 'Add these 5 lines to your hook config to upgrade to Hook Enforced:')),
    h('pre', null, snippet),
    h('div', { class: 'row-between' },
      h('span', { class: 'muted' }, lang === 'zh' ? '终端也可运行：pf init-mcp --print' : 'CLI: pf init-mcp --print'),
      h('button', { class: 'btn btn-primary', onClick: () => actions.copyText(snippet) }, icon('copy', 14), lang === 'zh' ? '一键复制' : 'Copy')
    )
  ));
}
