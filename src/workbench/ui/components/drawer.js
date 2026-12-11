// Slide-in 3-Tab Step/Fact Inspector Drawer, Draft Proposal Card (with team_config summary), and MCP/Hook Modal.

import { clearAndAppend, h, icon } from '../core/dom.js';
import { resolveMeta, scopeLabel, statusPill } from '../core/display.js';
import { RULE_KINDS } from '../core/i18n.js';

export function renderProposalCard(proposal, state, actions) {
  const lang = state.lang;
  const pid = proposal.proposalId || proposal.id;
  let chosenScope = proposal.scope || 'workspace';
  const kindMeta = RULE_KINDS.find((k) => k.id === proposal.kind);
  const title = proposal.title || (kindMeta ? (lang === 'en' ? kindMeta.en : kindMeta.zh) : (proposal.assetId || pid));
  const desc = proposal.description || proposal.summary || (kindMeta ? (lang === 'en' ? kindMeta.descEn : kindMeta.descZh) : '');
  const needsAuth = proposal.kind === 'asset' || proposal.kind === 'team_config';

  return h('div', { class: 'proposal-card' },
    h('div', { class: 'row-between' },
      h('div', { class: 'row' },
        h('span', { class: 'pill pill-accent' }, proposal.kind === 'team_config' ? (lang === 'zh' ? '项目配置导入 · 待确认' : 'Team Config') : (lang === 'zh' ? '草拟提案 · 待确认' : 'Draft Proposal')),
        h('strong', null, title)
      ),
      pid ? h('span', { class: 'tech-id' }, pid) : null
    ),
    desc ? h('div', { class: 'id-card-desc' }, desc) : null,
    proposal.sourceQuote ? h('div', { class: 'muted' }, `${lang === 'zh' ? '依据：' : 'Source: '}“${proposal.sourceQuote}”`) : null,
    h('div', { class: 'row-between' },
      h('div', { class: 'row' },
        h('span', { class: 'muted' }, lang === 'zh' ? '范围：' : 'Scope:'),
        h('select', { value: chosenScope, onChange: (e) => { chosenScope = e.target.value; } },
          ...['run', 'workspace', 'global'].map((sc) => h('option', { value: sc, selected: chosenScope === sc }, scopeLabel(sc, lang)))
        )
      ),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.approveProposal(pid, chosenScope, needsAuth) }, lang === 'zh' ? (needsAuth ? '人类确认并启用' : '批准启用') : 'Approve'),
        h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.discardProposal(pid) }, lang === 'zh' ? '丢弃' : 'Discard')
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
      h('div', { class: 'section-title' }, lang === 'zh' ? '前置依赖步骤 (dependsOn)' : 'Upstream Dependencies'),
      deps.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '无前置步骤，可直接开始。' : 'No upstream dependencies.')
        : h('div', { class: 'row' }, ...deps.map((d) => h('span', { class: 'pill' }, resolveMeta(d, lang).title))),
      h('div', { class: 'section-title' }, lang === 'zh' ? '所需前置事实 (requiredFacts)' : 'Required Facts'),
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
      h('div', { class: 'section-title' }, lang === 'zh' ? '成功后签发凭证 (emits)' : 'Emitted Proofs'),
      emits.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '无直接签发事实。' : 'No direct fact emitted.')
        : h('div', { class: 'stack' }, ...emits.map((em) => h('div', { class: 'card-soft' }, h('strong', null, resolveMeta(em, lang).title), h('div', { class: 'tech-id' }, em)))),
      facts.length > 0 ? h('div', { class: 'section-title' }, lang === 'zh' ? '关联机器证据' : 'Recorded Evidence') : null,
      ...facts.map((f) => h('div', { class: 'card-soft' },
        h('div', { class: 'row-between' }, h('strong', null, resolveMeta(f.type || f.subject, lang).title), statusPill(f.verdict || 'verified', lang)),
        f.proof ? h('pre', null, JSON.stringify(f.proof, null, 2)) : null
      ))
    );
  } else {
    body = h('div', { class: 'stack' },
      item.capabilityId ? h('div', { class: 'card-soft' }, h('div', { class: 'muted' }, lang === 'zh' ? '绑定执行能力' : 'Bound Capability'), h('strong', null, resolveMeta(item.capabilityId, lang).title), h('div', { class: 'tech-id' }, item.capabilityId)) : null,
      item.sandboxMode ? h('div', { class: 'card-soft' }, h('div', { class: 'muted' }, lang === 'zh' ? '隔离等级 (sandboxMode)' : 'Sandbox Mode'), h('strong', null, item.sandboxMode)) : null,
      item.rejectTo ? h('div', { class: 'card-soft' }, h('div', { class: 'muted' }, lang === 'zh' ? '失败打回策略 (rejectTo / maxRetries)' : 'Rewind & Retry Cap'), h('strong', null, `${lang === 'zh' ? '不通过时打回：' : 'Rewind -> '}${resolveMeta(item.rejectTo, lang).title} (${item.rejectTo})`), h('div', { class: 'muted' }, `${lang === 'zh' ? '最大重试次数：' : 'Max retries: '}${item.maxRetries ?? 3}`)) : null,
      item.raw ? h('details', null, h('summary', { class: 'muted' }, lang === 'zh' ? '原始结构详情' : 'Raw JSON'), h('pre', null, JSON.stringify(item.raw, null, 2))) : null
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
      h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.openInDryrun(item) }, lang === 'zh' ? '带入试跑查拦截' : 'Test in Dry-Run')
    ),
    h('div', { class: 'subtabs' }, tabBtn('input', '前置与输入', 'Input'), tabBtn('rules', '参数与打回', 'Rules & Rewind'), tabBtn('output', '产出证据', 'Output')),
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
    : { hooks: { PreToolUse: [{ command: 'pf guard --event pre-tool', onFailure: 'block' }], PostToolUse: [{ command: 'pf guard --event post-tool' }], Stop: [{ command: 'pf guard --event stop', onFailure: 'block' }] } }, null, 2);

  root.onclick = () => actions.closeModal();
  clearAndAppend(root, h('div', { class: 'modal-card', onClick: (e) => e.stopPropagation() },
    h('div', { class: 'row-between' },
      h('h3', { class: 'page-title' }, isMcp ? (lang === 'zh' ? '复制给 AI 客户端的标准 MCP 配置' : 'Standard MCP Config') : (lang === 'zh' ? '挂载 pf guard 钩子，升级为硬拦截' : 'pf guard Hook Setup')),
      h('button', { class: 'btn btn-sm', onClick: () => actions.closeModal() }, icon('close', 14))
    ),
    h('p', { class: 'id-card-desc' }, isMcp
      ? (lang === 'zh' ? 'project-forge 绝不私改 AI 客户端配置。将下面 5 行 MCP 配置接入即可使用：' : 'Paste this MCP config into your AI client:')
      : (lang === 'zh' ? '配置好 PreToolUse / PostToolUse / Stop 钩子后，工作台收到心跳立即升级为「钩子硬拦截」：' : 'Add PreToolUse / PostToolUse / Stop hooks to enable Hook Enforced mode:')),
    h('pre', null, snippet),
    h('div', { class: 'row-between' },
      h('span', { class: 'muted' }, lang === 'zh' ? '终端输出完整指令：pf init-mcp --print' : 'CLI: pf init-mcp --print'),
      h('button', { class: 'btn btn-primary', onClick: () => actions.copyText(snippet) }, icon('copy', 14), lang === 'zh' ? '一键复制' : 'Copy')
    )
  ));
}
