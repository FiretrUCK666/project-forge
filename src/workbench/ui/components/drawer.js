// Proposal Card (clean plain-Chinese preview), On-Demand 3-Tab Step/Fact Drawer, and Hook/MCP/Attach Modals.
import { clearAndAppend, fld, h, icon, selOpts } from '../core/dom.js';
import { scopeLabel, statusPill } from '../core/display.js';
import { formatRuleSentence, resolveMeta } from '../core/display.js';

function renderTeamConfigPreview(payload, lang) {
  const wf = payload.workflow && typeof payload.workflow === 'object' ? payload.workflow : null;
  const ws = payload.workspace && typeof payload.workspace === 'object' ? payload.workspace : {};
  const wfId = wf?.id || ws.workflowId || '';
  const wfSteps = wf?.nodes && typeof wf.nodes === 'object' ? Object.keys(wf.nodes).length : 0;
  const slots = Object.entries(ws.slots || {}).filter(([, v]) => Boolean(v));
  const rules = Array.isArray(payload.rules) ? payload.rules : [];
  const assets = Array.isArray(payload.assets) ? payload.assets : [];
  const pills = [];
  if (wfId || wfSteps > 0) pills.push(h('span', { class: 'pill pill-accent' }, wfSteps > 0 ? (lang === 'zh' ? `流程: ${wfId || '自定义'} (${wfSteps} 步)` : `Flow: ${wfId || 'custom'} (${wfSteps})`) : (lang === 'zh' ? `模板: ${wfId}` : `Template: ${wfId}`)));
  if (ws.defaultLane) pills.push(h('span', { class: 'pill' }, lang === 'zh' ? `车道: ${ws.defaultLane === 'integrate' ? '正式合入' : '草稿探索'}` : `Lane: ${ws.defaultLane}`));
  if (slots.length > 0) pills.push(h('span', { class: 'pill pill-good' }, lang === 'zh' ? `槽位 ${slots.length} 个 (${slots.map(([k]) => `slot:${k}`).join(', ')})` : `${slots.length} slots`));
  if (rules.length > 0) pills.push(h('span', { class: 'pill pill-warn' }, lang === 'zh' ? `规则 ${rules.length} 条` : `${rules.length} rules`));
  if (assets.length > 0) pills.push(h('span', { class: 'pill' }, lang === 'zh' ? `资产 ${assets.length} 项` : `${assets.length} assets`));
  if (pills.length === 0) return null;
  return h('div', { class: 'stack', style: { gap: '6px' } },
    h('div', { class: 'row proposal-meta' }, ...pills),
    rules.length > 0 ? h('div', { class: 'muted' }, rules.map((r) => r.title || r.kind).filter(Boolean).slice(0, 3).join(' · ')) : null
  );
}

export function renderProposalCard(proposal, state, actions) {
  const lang = state.lang;
  const pid = proposal.proposalId || proposal.id;
  if (!state.proposalScopes) state.proposalScopes = {};
  const chosenScope = state.proposalScopes[pid] || proposal.scope || 'workspace';
  state.proposalScopes[pid] = chosenScope;
  const kindLabelMap = {
    rule: lang === 'en' ? 'Rule Proposal' : '规则提案',
    asset: lang === 'en' ? 'Asset Proposal' : '资产提案',
    team_config: lang === 'en' ? 'Team Config' : '团队配置',
  };
  const title = proposal.title || proposal.assetId || kindLabelMap[proposal.kind] || (lang === 'zh' ? '待确认提案' : 'Draft Proposal');
  const needsAuth = proposal.kind === 'asset' || proposal.kind === 'team_config';
  const payload = proposal.payload || {};
  const ruleLike = payload.kind && payload.target ? formatRuleSentence({ kind: payload.kind, target: payload.target, requirement: payload.requirement, outcome: payload.outcome }, lang) : null;
  const teamPreview = proposal.kind === 'team_config' ? renderTeamConfigPreview(payload, lang) : null;
  return h('div', { class: 'proposal-item' },
    h('div', { class: 'row-between' },
      h('h3', { class: 'sub-title' }, title),
      h('span', { class: 'pill' }, proposal.kind === 'team_config' ? (lang === 'zh' ? '团队配置' : 'Team Config') : proposal.kind === 'asset' ? (lang === 'zh' ? '资产提案' : 'Asset Proposal') : proposal.kind === 'rule' ? (lang === 'zh' ? '规则提案' : 'Rule Proposal') : (lang === 'zh' ? '待审提案' : 'Proposal'))
    ),
    teamPreview,
    ruleLike ? h('div', { class: 'rule-sentence' },
      h('span', null, lang === 'zh' ? '当' : 'When'), h('span', { class: 'inline-token' }, ruleLike.cond),
      h('span', null, lang === 'zh' ? '，先' : ', First'), h('span', { class: 'inline-token' }, ruleLike.req),
      h('span', null, lang === 'zh' ? '，否则' : ', Else'), h('span', { class: 'inline-token' }, ruleLike.act))
      : (proposal.description || proposal.summary ? h('div', { class: 'muted' }, proposal.description || proposal.summary) : null),
    proposal.sourceQuote ? h('div', { class: 'muted' }, `“${proposal.sourceQuote}”`) : null,
    h('div', { class: 'row-between' },
      h('select', { value: chosenScope, 'aria-label': lang === 'zh' ? '作用域' : 'Scope', onChange: (e) => { state.proposalScopes[pid] = e.target.value; } },
        ...['run', 'workspace', 'global'].map((sc) => h('option', { value: sc, selected: chosenScope === sc }, scopeLabel(sc, lang)))),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.approveProposal(pid, state.proposalScopes[pid] || chosenScope, needsAuth) }, lang === 'zh' ? (needsAuth ? '确认启用' : '批准启用') : 'Approve'),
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
  const isJson = state.modal === 'json-node' || state.modal === 'json-spec' || state.modal === 'json-export';
  if (isJson) {
    const isExport = state.modal === 'json-export';
    const title = isExport
      ? (lang === 'zh' ? '工作区配置导出 (.project-forge.json)' : 'Workspace Export JSON')
      : state.modal === 'json-node'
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
        class: 'mono json-textarea', value: state.jsonModalDraft || '', dataset: { focusKey: 'json-modal-editor' }, readOnly: isExport,
        onInput: (e) => { if (!isExport) state.jsonModalDraft = e.target.value; },
      }),
      h('div', { class: 'row-between' },
        h('span', { class: 'muted' }, isExport ? (lang === 'zh' ? '可直接复制保存为项目便携配置文件。' : 'Portable workspace config JSON.') : (lang === 'zh' ? '支持任意自定义字段、when 谓词、docRefs、onFail 与 outputs。' : 'Preserves arbitrary custom fields.')),
        h('div', { class: 'row' },
          h('button', { class: 'btn btn-sm', onClick: () => actions.closeModal() }, lang === 'zh' ? '关闭' : 'Close'),
          isExport
            ? h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.copyText(state.jsonModalDraft || '') }, icon('copy', 13), lang === 'zh' ? '复制 JSON' : 'Copy JSON')
            : h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.applyJsonModal() }, lang === 'zh' ? '应用 JSON' : 'Apply JSON')
        )
      )
    ));
  }
  if (state.modal === 'attach-workspace') {
    const d = state.attachDraft || { path: '', name: '', workflowId: '', defaultLane: 'draft', slotsList: [], probing: false, error: '', probe: null };
    const tpls = state.templates || state.snapshot?.workflows || [];
    root.onclick = () => actions.closeModal();
    return clearAndAppend(root, h('div', { class: 'modal-card', onClick: (e) => e.stopPropagation() },
      h('div', { class: 'row-between' },
        h('h3', { class: 'page-title' }, lang === 'zh' ? '绑定本地项目目录' : 'Bind Local Folder'),
        h('button', { class: 'btn btn-sm', onClick: () => actions.closeModal() }, icon('close', 14))
      ),
      d.error ? h('div', { class: 'banner banner-bad' }, d.error) : null,
      h('div', { class: 'attach-probe-row' },
        h('input', { type: 'text', class: 'mono', value: d.path || '', dataset: { focusKey: 'attach-path' }, placeholder: lang === 'zh' ? '本地项目路径，如 D:\\repo\\my-app' : 'Local folder path', onInput: (e) => { d.path = e.target.value; } }),
        h('button', { class: 'btn btn-sm', disabled: d.probing, onClick: () => actions.probeAttachDir() }, d.probing ? (lang === 'zh' ? '探测中...' : 'Probing...') : (lang === 'zh' ? '探测目录' : 'Probe'))
      ),
      d.probe ? h('div', { class: 'card-soft stack', style: { gap: '6px' } },
        h('div', { class: 'row' },
          h('span', { class: d.probe.isGitRepo ? 'pill pill-good' : 'pill' }, d.probe.isGitRepo ? (lang === 'zh' ? 'Git 仓库' : 'Git Repo') : (lang === 'zh' ? '普通目录' : 'Plain Folder')),
          ...(d.probe.ecosystems?.length ? d.probe.ecosystems.map((ec) => h('span', { class: 'inline-token' }, ec)) : [h('span', { class: 'muted' }, lang === 'zh' ? '未检测到项目清单' : 'No manifest')]),
          d.probe.alreadyAttachedWorkspaceId ? h('span', { class: 'pill pill-warn' }, lang === 'zh' ? '已绑定，提交将更新' : 'Already bound') : null
        ),
        h('div', { class: 'tech-id' }, d.probe.rootRealpath)
      ) : null,
      fld(lang === 'zh' ? '工作区名称' : 'Workspace Name', h('input', { type: 'text', value: d.name || '', placeholder: d.probe?.name || (lang === 'zh' ? '留空自动使用目录名' : 'Auto from directory'), onInput: (e) => { d.name = e.target.value; } })),
      h('div', { class: 'form-2col' },
        fld(lang === 'zh' ? '默认流程模板' : 'Workflow Template', h('select', { value: d.workflowId || '', onChange: (e) => { d.workflowId = e.target.value; } },
          h('option', { value: '' }, lang === 'zh' ? '按车道默认' : 'Lane Default'),
          ...tpls.map((t) => h('option', { value: t.id, selected: d.workflowId === t.id }, resolveMeta(t.id, lang, { title: t.spec?.title }).title)))),
        fld(lang === 'zh' ? '默认车道' : 'Default Lane', h('select', { value: d.defaultLane || 'draft', onChange: (e) => { d.defaultLane = e.target.value; } },
          ...selOpts([['draft', lang === 'zh' ? '草稿探索 (draft)' : 'draft'], ['integrate', lang === 'zh' ? '正式合入 (integrate)' : 'integrate']], d.defaultLane || 'draft')))
      ),
      h('div', { class: 'stack', style: { gap: '6px' } },
        h('div', { class: 'row-between' },
          h('span', { class: 'muted' }, lang === 'zh' ? '检查槽位（可编辑）' : 'Check Slots (editable)'),
          h('div', { class: 'row' }, ...['test', 'lint', 'build'].filter((n) => !(d.slotsList || []).some((s) => s.name === n)).map((n) =>
            h('button', { class: 'preset-chip', onClick: () => actions.addAttachSlot(n, n === 'test' ? 'npm test' : `npm run ${n}`) }, `+ slot:${n}`)))
        ),
        (d.slotsList || []).length === 0 ? h('div', { class: 'muted' }, lang === 'zh' ? '暂未检测到脚本，可点击上方标签或探测目录自动识别。' : 'No detected slots yet.')
          : h('div', { class: 'stack', style: { gap: '6px' } }, ...(d.slotsList || []).map((sl, idx) => h('div', { class: 'attach-slot-row' },
            h('span', { class: 'slot-inline' }, `slot:${sl.name}`),
            h('input', { type: 'text', class: 'mono', value: sl.command || '', onInput: (e) => { sl.command = e.target.value; } }),
            h('button', { class: 'icon-btn', onClick: () => actions.removeAttachSlot(idx) }, icon('trash', 14))
          )))
      ),
      h('div', { class: 'row-between' },
        h('span', { class: 'muted' }, lang === 'zh' ? '只读探测，零仓库写入' : 'Read-only probe'),
        h('div', { class: 'row' },
          h('button', { class: 'btn btn-sm', onClick: () => actions.closeModal() }, lang === 'zh' ? '取消' : 'Cancel'),
          h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.attachWorkspaceFromModal() }, lang === 'zh' ? '绑定项目目录' : 'Bind Folder')
        )
      )
    ));
  }
  const isMcp = state.modal === 'mcp-config';
  const snippet = JSON.stringify(isMcp
    ? { mcpServers: { 'project-forge': { command: 'pf', args: ['mcp'] } } }
    : { exit2Standard: { hooks: { PreToolUse: [{ command: 'pf guard --event pre-tool', onFailure: 'block' }], PostToolUse: [{ command: 'pf guard --event post-tool' }], Stop: [{ command: 'pf guard --event stop', onFailure: 'block' }] } }, agentPluginStandard: { hooks: { PreToolUse: [{ command: 'pf', args: ['guard', '--event', 'pre-tool', '--protocol', 'json-decision'] }], PostToolUse: [{ command: 'pf', args: ['guard', '--event', 'post-tool', '--protocol', 'json-decision'] }], Stop: [{ command: 'pf', args: ['guard', '--event', 'stop', '--protocol', 'json-decision'] }] } } }, null, 2);
  root.onclick = () => actions.closeModal();
  clearAndAppend(root, h('div', { class: 'modal-card', onClick: (e) => e.stopPropagation() },
    h('div', { class: 'row-between' },
      h('h3', { class: 'page-title' }, isMcp ? (lang === 'zh' ? '标准 MCP 连接配置' : 'Standard MCP Config') : (lang === 'zh' ? '挂载 pf guard 硬拦截钩子（双标准）' : 'pf guard Dual-Standard Hook Setup')),
      h('button', { class: 'btn btn-sm', onClick: () => actions.closeModal() }, icon('close', 14))
    ),
    h('pre', null, snippet),
    h('div', { class: 'row-between' },
      h('span', { class: 'tech-id' }, 'pf init-mcp --format prompt | --format agent-plugin'),
      h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.copyText(snippet) }, icon('copy', 14), lang === 'zh' ? '一键复制' : 'Copy')
    )
  ));
}