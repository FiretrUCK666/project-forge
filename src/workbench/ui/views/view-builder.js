// Workspace 2: Flow & Rules Builder (#builder) — 22 Capabilities, 6 Presets + Blank,
// Lossless 2-Tier Step Inspector, Dual-Scope Apply, Inline Preflight & Enhanced Dry-Run.
import { fld, h, icon, selOpts } from '../core/dom.js';
import { formatRuleSentence, resolveMeta, roleLabel, scopeLabel, statusPill } from '../core/display.js';
import { BLOCK_PRESET_TYPES, CAPABILITY_OPTIONS, EXTRA_WORKFLOW_PRESETS, RULE_KINDS, RULE_PRESETS } from '../core/i18n.js';
import { renderFlowTrack } from '../components/flow-track.js';

export function buildSpecFromBlocks(state) {
  const blocks = state.builderBlocks || [];
  const id = String(state.builderTemplateId || 'custom-team-flow').trim() || 'custom-team-flow';
  const nodes = {};
  const invariants = [];
  blocks.forEach((b, idx) => {
    const nodeId = b.nodeId || `${b.type}_${idx + 1}`;
    const cap = state.capabilities?.find((c) => c.id === b.capabilityId) || CAPABILITY_OPTIONS.find((c) => c.capabilityId === b.capabilityId) || CAPABILITY_OPTIONS[0];
    const prev = idx > 0 ? (blocks[idx - 1].nodeId || `${blocks[idx - 1].type}_${idx}`) : null;
    const emits = b.emits?.length > 0 ? b.emits : (cap.emits || []);
    const mergedInput = { ...(b.inputExtra || {}) };
    if (b.slot && b.capabilityId === 'pf.verify.run') mergedInput.slot = b.slot;
    const dependsOn = Array.isArray(b.dependsOn) ? b.dependsOn : (prev ? [prev] : []);
    nodes[nodeId] = {
      ...(b.extra || {}), kind: 'atomic', ...(b.customTitle ? { title: b.customTitle } : {}),
      capabilityId: b.capabilityId || cap.id || cap.capabilityId, order: (idx + 1) * 10,
      role: b.role || cap.role || 'solo', sandboxMode: b.sandboxMode || cap.sandboxMode || 'read-only',
      dependsOn, emits,
      ...(Object.keys(mergedInput).length > 0 ? { input: mergedInput } : {}),
      ...(b.skillId ? { skillId: b.skillId } : {}),
      ...(Array.isArray(b.docRefs) && b.docRefs.length > 0 ? { docRefs: b.docRefs } : {}),
      ...(b.when ? { when: b.when } : {}),
      ...(b.outputs ? { outputs: b.outputs } : {}),
      ...(b.onFail ? { onFail: b.onFail } : {}),
      ...(Array.isArray(b.writableGlobs) ? { writableGlobs: b.writableGlobs } : {}),
      ...(Array.isArray(b.requiredFacts) ? { requiredFacts: b.requiredFacts } : {}),
      ...(b.requireDistinctSession ? { requireDistinctSession: true } : {}),
      ...(b.rejectTo ? { rejectTo: b.rejectTo, maxRetries: Math.max(1, Number(b.maxRetries) || 3) } : {}),
    };
    if (b.capabilityId === 'pf.verify.run' || b.capabilityId === 'pf.verify.hygiene_and_secrets' || b.capabilityId === 'pf.review.gate') {
      invariants.push({ id: `inv_${nodeId}`, factType: emits[0], capabilityId: nodes[nodeId].capabilityId, waivable: b.capabilityId === 'pf.review.gate' });
    }
  });
  return {
    ...(state.builderSpecExtra || {}), id, version: state.builderSpecExtra?.version || '8.0.0',
    lane: state.builderLane || 'integrate', nodes,
    invariants: state.builderInvariantsCustom ? (state.builderInvariants || []) : (state.builderInvariants?.length ? state.builderInvariants : invariants),
  };
}
const outcomeItems = (lang) => [['deny', lang === 'zh' ? '硬拦截' : 'Hard Block'], ['require_approval', lang === 'zh' ? '暂停问人' : 'Require Approval'], ['warn', lang === 'zh' ? '只提醒' : 'Warn Only']];
const parseJsonOpt = (raw) => { const s = String(raw || '').trim(); if (!s) return { ok: true, val: null }; try { return { ok: true, val: JSON.parse(s) }; } catch { return { ok: false }; } };

function renderCapSelect(selBlk, selIdx, state, actions) {
  const lang = state.lang;
  const groups = state.capabilityGroups?.length ? state.capabilityGroups : [{ id: 'workspace', zh: '代码与工作区', en: 'Code & Workspace' }, { id: 'verify', zh: '验证与安全', en: 'Verify & Security' }, { id: 'review', zh: '审查与门禁', en: 'Review & Gates' }, { id: 'forge', zh: 'Forge 与 PR', en: 'Forge & PR' }];
  const caps = state.capabilities?.length ? state.capabilities : CAPABILITY_OPTIONS.map((c) => ({ id: c.capabilityId, group: c.type === 'snapshot' || c.type === 'edit' || c.type === 'land' ? 'workspace' : c.type === 'review' ? 'review' : 'verify', zh: c.zh, en: c.en }));
  return h('select', { value: selBlk.capabilityId, onChange: (e) => actions.setBuilderBlockCapability(selIdx, e.target.value) },
    ...groups.map((g) => {
      const items = caps.filter((c) => c.group === g.id);
      if (items.length === 0) return null;
      return h('optgroup', { label: lang === 'en' ? g.en : g.zh }, ...items.map((c) => h('option', { value: c.id, selected: selBlk.capabilityId === c.id }, `${lang === 'en' ? c.en : c.zh} (${c.id})`)));
    }).filter(Boolean));
}

function renderDatalists(state) {
  const skillIds = [...new Set([...(state.assets || []).filter((a) => a.kind === 'skill').map((a) => a.metadata?.skillId || a.title), ...(state.studioAssets?.skills || []).map((s) => s.id)].filter(Boolean))];
  const docPaths = [...new Set(['docs/TDD.md', 'docs/GUIDE.md', 'AGENTS.md', 'README.md', ...(state.assets || []).filter((a) => a.kind === 'doc').map((a) => a.metadata?.docPath || a.target)].filter(Boolean))];
  const slotRefs = [...new Set(['slot:test', 'slot:lint', 'slot:build', 'slot:e2e', ...(state.wsConfigDraft?.slotsList || []).map((s) => `slot:${s.name}`)])];
  const dl = (id, vals) => h('datalist', { id }, ...vals.map((v) => h('option', { value: v })));
  return h('div', { hidden: true },
    dl('dl-rule-targets', ['src/**', 'src/api/**', 'src/billing/*', 'docs/**', '**/.env*', 'secrets/**', '*.mjs', '.github/workflows/**', 'pf.git.land', 'pf.workspace.edit', '*']),
    dl('dl-rule-reqs', [...slotRefs, ...docPaths, ...skillIds, 'pf.verify.run', 'pf.review.gate', '5', '3']),
    dl('dl-skills', skillIds),
    dl('dl-paths', ['src/billing/refund.js', 'src/api/orders.ts', 'src/app.mjs', 'docs/TDD.md', '.env.local', 'secrets/prod.key'])
  );
}

function renderPreflightPanel(state, actions) {
  const pre = state.preflightResult;
  if (!pre) return null;
  const lang = state.lang;
  const c = pre.checks || {};
  const fixBtn = (lbl, tab, prefill = {}) => h('button', { class: 'btn btn-sm', onClick: () => actions.openAssetTab(tab, prefill) }, lbl);
  const cell = (title, items, miss, tab, fixLbl, extra = null) => h('div', { class: 'preflight-cell' },
    h('div', { class: 'row-between' }, h('strong', { class: 'sub-title' }, title), statusPill(miss.length === 0 && !extra ? 'passed' : 'missing', lang)),
    items.length === 0 && !extra ? h('span', { class: 'muted' }, lang === 'zh' ? '当前流程无显式引用' : 'None referenced')
      : h('div', { class: 'row' }, ...items.map((x) => h('span', { class: 'inline-token' }, `${x.id}: ${x.ok ? 'OK' : (x.status || 'missing')}`))),
    miss.length > 0 ? fixBtn(fixLbl, tab, tab === 'slots' ? { newSlotName: miss[0] } : tab === 'docs' ? { docPath: miss[0] } : {}) : null,
    extra
  );
  return h('section', { class: 'module-card' },
    h('div', { class: 'module-head' },
      h('div', { class: 'row' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '兼容性预检清单' : 'Compatibility Preflight'), statusPill(pre.ok ? 'passed' : 'missing', lang), h('span', { class: 'pill' }, `${pre.elapsedMs} ms`)),
      h('button', { class: 'btn btn-sm', onClick: () => actions.runPreflight(true) }, lang === 'zh' ? '重新预检' : 'Re-run')
    ),
    c.graph?.error ? h('div', { class: 'banner banner-bad' }, c.graph.error) : null,
    h('div', { class: 'preflight-grid' },
      cell(lang === 'zh' ? '检查槽位 (Slots)' : 'Slots', c.slots || [], pre.missingSlots || [], 'slots', lang === 'zh' ? '去绑定槽位' : 'Bind Slot'),
      cell(lang === 'zh' ? '技能库 (Skills)' : 'Skills', c.skills || [], pre.missingSkills || [], 'skills', lang === 'zh' ? '去导入技能' : 'Import Skill'),
      cell(lang === 'zh' ? '文档库 (Docs)' : 'Docs', c.docs || [], pre.missingDocs || [], 'docs', lang === 'zh' ? '去导入文档' : 'Import Doc'),
      cell(lang === 'zh' ? 'MCP 与硬件认证' : 'MCP & Auth', c.mcp || [], (c.mcp || []).filter((m) => !m.ok).map((m) => m.id), 'mcp', lang === 'zh' ? '去配置 MCP' : 'Configure MCP',
        c.hardware?.required && !c.hardware?.ok ? fixBtn(lang === 'zh' ? '去注册硬件密钥' : 'Register Key', 'mcp') : null)
    )
  );
}

function renderRuleFormFields(fields, target, req, outcome, keys, onUpdate, lang) {
  return h('div', { class: 'stack' },
    h('div', { class: 'form-2col' },
      ...fields,
      fld(lang === 'zh' ? '匹配目标' : 'Target', h('input', { type: 'text', class: 'mono', list: 'dl-rule-targets', value: target, dataset: { focusKey: keys[0] }, onInput: (e) => onUpdate({ [keys[3]]: e.target.value }) }))
    ),
    h('div', { class: 'form-2col' },
      fld(keys[4], h('input', { type: 'text', list: 'dl-rule-reqs', value: req, dataset: { focusKey: keys[1] }, onInput: (e) => onUpdate({ requirement: e.target.value }) })),
      fld(lang === 'zh' ? '命中动作' : 'Outcome', h('select', { value: outcome, onChange: (e) => onUpdate({ outcome: e.target.value }) }, ...selOpts(outcomeItems(lang), outcome)))
    )
  );
}

function renderRuleEditor(r, state, actions) {
  const lang = state.lang, ed = state.ruleEditDraft || {};
  return h('div', { class: 'inline-editor', onClick: (e) => e.stopPropagation() },
    renderRuleFormFields([fld(lang === 'zh' ? '规则标题' : 'Title', h('input', { type: 'text', value: ed.title || '', dataset: { focusKey: `rule-ed-title-${r.id}` }, onInput: (e) => actions.updateRuleEditDraft({ title: e.target.value }) }))],
      ed.target || '', ed.requirement || '', ed.outcome || 'deny', [`rule-ed-target-${r.id}`, `rule-ed-req-${r.id}`, '', 'target', lang === 'zh' ? '前置要求' : 'Requirement'], (p) => actions.updateRuleEditDraft(p), lang),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.saveRuleEdit(r.id) }, lang === 'zh' ? '保存修改' : 'Save'),
      h('button', { class: 'btn btn-sm btn-ghost', onClick: () => actions.cancelEditRule() }, lang === 'zh' ? '取消' : 'Cancel')
    )
  );
}

function renderRuleCreator(state, actions) {
  const lang = state.lang, d = state.ruleDraft, kMeta = RULE_KINDS.find((k) => k.id === d.kind) || RULE_KINDS[0];
  return h('div', { class: 'card-soft stack' },
    h('div', { class: 'row-between' }, h('strong', null, lang === 'zh' ? '新建规则' : 'New Rule'), h('button', { class: 'btn btn-sm btn-ghost', onClick: () => actions.toggleRuleCreator(false) }, icon('close', 13))),
    h('div', { class: 'form-2col' },
      fld(lang === 'zh' ? '规则类型' : 'Kind', h('select', { value: d.kind, onChange: (e) => actions.updateRuleDraft({ kind: e.target.value }) }, ...RULE_KINDS.map((k) => h('option', { value: k.id, selected: d.kind === k.id }, lang === 'en' ? k.en : k.zh)))),
      fld(lang === 'zh' ? '作用范围' : 'Scope', h('select', { value: d.scope, onChange: (e) => actions.updateRuleDraft({ scope: e.target.value }) }, ...selOpts([['workspace', lang === 'zh' ? '本项目' : 'Project'], ['global', lang === 'zh' ? '全局' : 'Global'], ['run', lang === 'zh' ? '仅本次' : 'Run']], d.scope)))
    ),
    renderRuleFormFields([fld(lang === 'zh' ? '规则标题' : 'Title', h('input', { type: 'text', value: d.title, dataset: { focusKey: 'rule-title' }, placeholder: lang === 'en' ? kMeta.en : kMeta.zh, onInput: (e) => actions.updateRuleDraft({ title: e.target.value }, false) }))],
      d.matchTarget, d.requirement, d.outcome, ['rule-target', 'rule-req', '', 'matchTarget', lang === 'en' ? kMeta.reqLabelEn : kMeta.reqLabelZh], (p) => actions.updateRuleDraft(p, false), lang),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.createRule() }, lang === 'zh' ? '保存规则' : 'Create Rule'),
      h('button', { class: 'btn btn-sm btn-ghost', onClick: () => actions.toggleRuleCreator(false) }, lang === 'zh' ? '取消' : 'Cancel')
    )
  );
}

export function renderBuilderView(state, actions) {
  const lang = state.lang, blocks = state.builderBlocks || [], tpls = state.templates || [];
  const selIdx = Math.min(Math.max(0, state.selectedBuilderIdx || 0), Math.max(0, blocks.length - 1)), selBlk = blocks[selIdx] || null;
  const rules = state.rules || [], f = state.dryrunForm, dryRes = state.dryrunResult;
  const slotChoices = [...new Set([...(state.wsConfigDraft?.slotsList || []).map((s) => `slot:${s.name}`), 'slot:test', 'slot:lint', 'slot:build', 'slot:e2e'])];
  const trackSteps = blocks.map((b, idx) => ({
    id: b.nodeId || `${b.type}_${idx + 1}`, title: resolveMeta(b.nodeId, lang, { title: b.customTitle }).title,
    status: selIdx === idx ? 'active' : 'pending', slot: b.capabilityId === 'pf.verify.run' ? (b.slot || 'slot:test') : (b.slot || ''),
    rejectTo: b.rejectTo || '', maxRetries: b.maxRetries ?? 3,
  }));
  const customTpls = tpls.filter((t) => t.source !== 'factory');
  const factoryTpls = tpls.filter((t) => t.source === 'factory');
  const flowModule = h('section', { class: 'module-card' },
    h('div', { class: 'module-head' },
      h('div', { class: 'row' },
        h('h2', { class: 'module-title' }, lang === 'zh' ? '流程步骤' : 'Pipeline Steps'),
        h('span', { class: 'pill' }, String(blocks.length)),
        state.builderDirty ? h('span', { class: 'status-text tone-warn' }, lang === 'zh' ? '未保存' : 'Edited') : null
      ),
      h('div', { class: 'row' },
        h('select', { value: state.builderSourceId || '', onChange: (e) => { if (e.target.value) actions.loadTemplateIntoBuilder(e.target.value); } },
          h('option', { value: '' }, lang === 'zh' ? '载入预设 / 模板...' : 'Load preset...'),
          h('optgroup', { label: lang === 'zh' ? '内置与推荐预设 (6)' : 'Starter Presets (6)' },
            ...factoryTpls.map((t) => h('option', { value: t.id, selected: state.builderSourceId === t.id }, resolveMeta(t.id, lang, { title: t.spec?.title }).title)),
            ...EXTRA_WORKFLOW_PRESETS.map((p) => h('option', { value: p.id, selected: state.builderSourceId === p.id }, lang === 'en' ? p.en : p.zh))),
          customTpls.length > 0 ? h('optgroup', { label: lang === 'zh' ? '已保存自定义模板' : 'Custom Templates' },
            ...customTpls.map((t) => h('option', { value: t.id, selected: state.builderSourceId === t.id }, resolveMeta(t.id, lang, { title: t.spec?.title }).title))) : null),
        h('button', { class: 'btn btn-sm', onClick: () => actions.startBlankWorkflow() }, lang === 'zh' ? '空白起步' : 'Blank')
      )
    ),
    h('div', { class: 'row' }, ...BLOCK_PRESET_TYPES.map((pt) => {
      const cap = CAPABILITY_OPTIONS.find((c) => c.type === pt) || CAPABILITY_OPTIONS[0];
      return h('button', { class: 'preset-chip', onClick: () => actions.addBuilderBlock(pt) }, `+ ${lang === 'en' ? cap.en : cap.zh}`);
    })),
    blocks.length === 0 ? h('div', { class: 'empty-box' }, lang === 'zh' ? '空白流程已就绪 — 点击上方步骤预设添加第一步，或载入模板。' : 'Blank canvas ready. Add a step above.')
      : renderFlowTrack(trackSteps, {
        lang, editable: true, selectedIdx: selIdx,
        onSelect: (_, idx) => actions.selectBuilderBlock(idx), onMove: (idx, delta) => actions.moveBuilderBlock(idx, delta),
        onDelete: (idx) => actions.removeBuilderBlock(idx), onInsertAt: (idx) => actions.insertBuilderBlock(idx, 'verify'),
        onReorder: (from, to) => actions.reorderBuilderBlock(from, to),
      })
  );
  const ancestors = blocks.slice(0, selIdx).map((x, j) => ({ id: x.nodeId || `${x.type}_${j + 1}`, label: `${String(j + 1).padStart(2, '0')} · ${resolveMeta(x.nodeId, lang, { title: x.customTitle }).title}` }));
  const propsModule = h('section', { class: 'module-card' },
    h('div', { class: 'module-head' },
      h('div', { class: 'row' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '步骤属性' : 'Step Properties'), selBlk ? h('span', { class: 'pill' }, String(selIdx + 1).padStart(2, '0')) : null),
      h('div', { class: 'row' },
        selBlk ? h('button', { class: 'btn btn-sm', onClick: () => actions.openJsonModal('json-node') }, icon('edit', 12), 'JSON') : null,
        selBlk ? h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.removeBuilderBlock(selIdx) }, icon('trash', 12), lang === 'zh' ? '删除' : 'Delete') : null
      )
    ),
    !selBlk ? h('div', { class: 'empty-box' }, lang === 'zh' ? '请先在左侧选择或添加步骤' : 'Select or add a step') : h('div', { class: 'stack' },
      h('div', { class: 'form-2col' },
        fld(lang === 'zh' ? '步骤标识 (ID)' : 'Step ID', h('input', { type: 'text', class: 'mono', value: selBlk.nodeId, dataset: { focusKey: `blk-id-${selIdx}` }, onChange: (e) => actions.renameBuilderNodeId(selIdx, e.target.value) })),
        fld(lang === 'zh' ? '步骤名称' : 'Step Name', h('input', { type: 'text', value: selBlk.customTitle || resolveMeta(selBlk.nodeId, lang).title, dataset: { focusKey: `blk-title-${selIdx}` }, onInput: (e) => actions.updateBuilderBlockTitle(selIdx, e.target.value), onBlur: () => actions.refreshBuilderView() }))
      ),
      h('div', { class: 'form-2col' },
        fld(lang === 'zh' ? `绑定能力 (${state.capabilities?.length || CAPABILITY_OPTIONS.length})` : 'Capability', renderCapSelect(selBlk, selIdx, state, actions)),
        fld(lang === 'zh' ? '执行角色' : 'Role', h('select', { value: selBlk.role, onChange: (e) => actions.updateBuilderBlock(selIdx, { role: e.target.value }, true) }, ...['coordinator', 'implementer', 'reviewer', 'solo'].map((r) => h('option', { value: r, selected: selBlk.role === r }, roleLabel(r, lang)))))
      ),
      h('div', { class: 'form-2col' },
        (selBlk.capabilityId === 'pf.verify.run' || selBlk.slot)
          ? fld(lang === 'zh' ? '检查槽位' : 'Check Slot', h('select', { value: selBlk.slot || 'slot:test', onChange: (e) => actions.updateBuilderBlock(selIdx, { slot: e.target.value }, true) }, ...slotChoices.map((s) => h('option', { value: s, selected: (selBlk.slot || 'slot:test') === s }, s))))
          : fld(lang === 'zh' ? '沙盒模式' : 'Sandbox', h('select', { value: selBlk.sandboxMode, onChange: (e) => actions.updateBuilderBlock(selIdx, { sandboxMode: e.target.value }, true) }, ...selOpts([['read-only', '只读 (read-only)'], ['sandbox-write', '沙盒可写 (sandbox-write)'], ['external-oneway', '单向出口 (external-oneway)']], selBlk.sandboxMode))),
        fld(lang === 'zh' ? '绑定技能 (skillId)' : 'Skill ID', h('input', { type: 'text', class: 'mono', list: 'dl-skills', value: selBlk.skillId || '', placeholder: lang === 'zh' ? '可选：如 dev-explore' : 'Optional skill ID', dataset: { focusKey: `blk-skill-${selIdx}` }, onInput: (e) => actions.updateBuilderBlock(selIdx, { skillId: e.target.value.trim() }, false) }))
      ),
      selIdx > 0 ? h('div', { class: 'form-2col' },
        fld(lang === 'zh' ? '失败打回' : 'Rewind Target', h('select', { value: selBlk.rejectTo || '', onChange: (e) => actions.updateBuilderBlock(selIdx, { rejectTo: e.target.value }, true) },
          h('option', { value: '' }, lang === 'zh' ? '不自动打回' : 'None'), ...ancestors.map((a) => h('option', { value: a.id, selected: selBlk.rejectTo === a.id }, a.label)))),
        fld(lang === 'zh' ? '最多重试' : 'Max Retries', h('input', { type: 'number', min: '1', max: '10', disabled: !selBlk.rejectTo, value: String(selBlk.maxRetries ?? 3), onInput: (e) => actions.updateBuilderBlock(selIdx, { maxRetries: Number(e.target.value) || 3 }, true) }))
      ) : null,
      h('details', { class: 'adv-details' },
        h('summary', null, lang === 'zh' ? '高级参数（when 谓词 / docRefs / input / outputs / onFail）' : 'Advanced Parameters'),
        h('div', { class: 'stack' },
          h('div', { class: 'form-2col' },
            fld(lang === 'zh' ? '关联文档 (docRefs)' : 'Doc Refs', h('input', { type: 'text', class: 'mono', value: (selBlk.docRefs || []).join(', '), placeholder: 'docs/TDD.md', onInput: (e) => actions.updateBuilderBlock(selIdx, { docRefs: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }, false) })),
            fld(lang === 'zh' ? '签发事实 (emits)' : 'Emits', h('input', { type: 'text', class: 'mono', value: (selBlk.emits || []).join(', '), onInput: (e) => actions.updateBuilderBlock(selIdx, { emits: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }, false) }))
          ),
          ...[['when', lang === 'zh' ? '执行条件 (when JSON)' : 'When JSON', '{"op":"eq","field":"lane","value":"integrate"}'], ['inputExtra', lang === 'zh' ? '默认输入 (input JSON)' : 'Input JSON', '{"strict":true}']].map(([k, lbl, ph]) =>
            fld(lbl, h('input', { type: 'text', class: 'mono', value: selBlk[k] ? JSON.stringify(selBlk[k]) : '', placeholder: ph, onChange: (e) => { const r = parseJsonOpt(e.target.value); if (r.ok) actions.updateBuilderBlock(selIdx, { [k]: r.val }, false); } }))),
          h('div', { class: 'form-2col' }, ...[['outputs', lang === 'zh' ? '附加输出 (outputs JSON)' : 'Outputs JSON', '["report"]'], ['onFail', lang === 'zh' ? '失败策略 (onFail JSON)' : 'onFail JSON', '{"escalate":true}']].map(([k, lbl, ph]) =>
            fld(lbl, h('input', { type: 'text', class: 'mono', value: selBlk[k] ? JSON.stringify(selBlk[k]) : '', placeholder: ph, onChange: (e) => { const r = parseJsonOpt(e.target.value); if (r.ok) actions.updateBuilderBlock(selIdx, { [k]: r.val }, false); } })))),
          h('label', { class: 'row muted' }, h('input', { type: 'checkbox', checked: Boolean(selBlk.requireDistinctSession), onChange: (e) => actions.updateBuilderBlock(selIdx, { requireDistinctSession: e.target.checked }, true) }), lang === 'zh' ? '强制独立会话执行 (requireDistinctSession)' : 'Require distinct session (SoD)')
        )
      )
    ),
    h('div', { class: 'side-divider', style: { margin: '4px 0' } }),
    h('div', { class: 'form-2col' },
      fld(lang === 'zh' ? '模板标识' : 'Template ID', h('input', { type: 'text', class: 'mono', value: state.builderTemplateId || 'custom-team-flow', dataset: { focusKey: 'builder-tpl-id' }, onInput: (e) => { state.builderTemplateId = e.target.value; state.builderDirty = true; } })),
      fld(lang === 'zh' ? '适用车道' : 'Lane', h('select', { value: state.builderLane || 'integrate', onChange: (e) => { state.builderLane = e.target.value; state.builderDirty = true; } },
        ...selOpts([['integrate', lang === 'zh' ? '正式合入 (integrate)' : 'integrate'], ['draft', lang === 'zh' ? '草稿探索 (draft)' : 'draft']], state.builderLane || 'integrate')))
    ),
    h('div', { class: 'row-between' },
      h('div', { class: 'row' },
        state.selectedWorkspaceId ? h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.applyWorkflowScope('workspace') }, lang === 'zh' ? '设为项目默认' : 'Set Default') : null,
        state.selectedRunId ? h('button', { class: 'btn btn-good btn-sm', onClick: () => actions.applyWorkflowScope('run') }, lang === 'zh' ? '仅用于当前会话' : 'Session Only') : null
      ),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-sm', onClick: () => actions.saveTemplateSpec(buildSpecFromBlocks(state), false) }, lang === 'zh' ? '保存模板' : 'Save'),
        h('button', { class: 'btn btn-sm', onClick: () => actions.openJsonModal('json-spec') }, lang === 'zh' ? '完整 JSON' : 'JSON'),
        state.selectedWorkspaceId ? h('button', { class: 'btn btn-sm', onClick: () => actions.runPreflight(true) }, lang === 'zh' ? '兼容性预检' : 'Preflight') : null
      )
    )
  );
  const rulesModule = h('section', { class: 'module-card' },
    renderDatalists(state),
    h('div', { class: 'module-head' },
      h('div', { class: 'row' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '规则与试跑' : 'Rules & Dry-Run'), h('span', { class: 'pill' }, String(rules.length))),
      h('div', { class: 'row' },
        ...RULE_PRESETS.map((pr) => h('button', { class: 'preset-chip', onClick: () => actions.applyRulePreset(pr) }, lang === 'en' ? pr.labelEn : pr.labelZh)),
        h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.toggleRuleCreator(!state.creatingRule) }, icon('plus', 12), lang === 'zh' ? '新建规则' : 'New Rule')
      )
    ),
    h('div', { class: 'grid-rules' },
      h('div', { class: 'stack' },
        state.creatingRule ? renderRuleCreator(state, actions) : null,
        rules.length === 0 ? h('div', { class: 'empty-box' }, lang === 'zh' ? '暂无自定义规则' : 'No rules yet')
          : h('div', { class: 'stack' }, ...rules.map((r) => {
            const isEdit = state.editingRuleId === r.id, sent = formatRuleSentence(r, lang);
            return h('div', { class: ['rule-row', isEdit ? 'editing' : '', r.enabled === false ? 'disabled' : ''].filter(Boolean).join(' ') },
              h('div', { class: 'rule-head', onClick: () => actions.startEditRule(r) },
                h('div', { class: 'row' }, h('h3', { class: 'sub-title' }, r.title || resolveMeta(r.kind, lang).title), h('span', { class: 'pill' }, scopeLabel(r.scope, lang))),
                h('div', { class: 'row', onClick: (e) => e.stopPropagation() },
                  h('button', { class: r.enabled !== false ? 'switch-btn on' : 'switch-btn', role: 'switch', 'aria-checked': String(r.enabled !== false), 'aria-label': r.title || r.kind, onClick: () => actions.toggleRule(r) }, h('span', { class: 'switch-knob' })),
                  h('button', { class: 'icon-btn', title: lang === 'zh' ? '删除规则' : 'Delete rule', onClick: () => actions.deleteRule(r.id) }, icon('trash', 13))
                )
              ),
              h('div', { class: 'rule-sentence', onClick: () => actions.startEditRule(r) },
                h('span', null, lang === 'zh' ? '当' : 'When'), h('span', { class: 'inline-token' }, sent.cond),
                h('span', null, lang === 'zh' ? '，先' : ', First'), h('span', { class: 'inline-token' }, sent.req),
                h('span', null, lang === 'zh' ? '，否则' : ', Else'), h('span', { class: 'inline-token' }, sent.act)),
              isEdit ? renderRuleEditor(r, state, actions) : null
            );
          }))
      ),
      h('div', { class: 'card-soft stack' },
        h('div', { class: 'row-between' }, h('strong', null, lang === 'zh' ? '试跑判定 (Dry-Run)' : 'Dry-Run Simulator'),
          h('div', { class: 'row' }, ...['src/billing/refund.js', 'src/api/orders.ts', '.env.local'].map((p) => h('button', { class: 'preset-chip', onClick: () => { actions.updateDryrunForm({ targetPath: p }, false); actions.runDryrun(); } }, p)))),
        h('div', { class: 'form-2col' },
          fld(lang === 'zh' ? '模拟动作' : 'Action', h('select', { value: f.actionId, onChange: (e) => actions.updateDryrunForm({ actionId: e.target.value }) }, ...['edit_impl', 'pf.workspace.edit', 'pf.verify.run', 'pf.git.land', 'edit'].map((a) => h('option', { value: a, selected: f.actionId === a }, a)))),
          fld(lang === 'zh' ? '模拟车道 (lane)' : 'Lane', h('select', { value: f.lane || '', onChange: (e) => actions.updateDryrunForm({ lane: e.target.value }) }, ...selOpts([['', lang === 'zh' ? '当前流程默认' : 'Current Default'], ['draft', 'draft'], ['integrate', 'integrate']], f.lane || '')))
        ),
        h('div', { class: 'form-2col' },
          fld(lang === 'zh' ? '目标路径 (逗号分隔)' : 'Target Paths', h('input', { type: 'text', class: 'mono', list: 'dl-paths', value: f.targetPath, dataset: { focusKey: 'dry-target' }, onInput: (e) => actions.updateDryrunForm({ targetPath: e.target.value }, false) })),
          fld(lang === 'zh' ? '改动文件数' : 'Files', h('input', { type: 'number', value: String(f.changedFiles), min: '0', onInput: (e) => actions.updateDryrunForm({ changedFiles: Number(e.target.value) || 0 }, false) }))
        ),
        fld(lang === 'zh' ? '激活技能 (activeSkills)' : 'Active Skills', h('input', { type: 'text', class: 'mono', list: 'dl-skills', value: f.activeSkills || '', placeholder: 'dev-explore, dev-edit', dataset: { focusKey: 'dry-skills' }, onInput: (e) => actions.updateDryrunForm({ activeSkills: e.target.value }, false) })),
        h('div', { class: 'form-2col' },
          fld(lang === 'zh' ? '已读文档' : 'Read Docs', h('input', { type: 'text', value: (f.mockReadDocs || []).join(', '), dataset: { focusKey: 'dry-docs' }, placeholder: 'docs/TDD.md', onInput: (e) => actions.updateDryrunForm({ mockReadDocs: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }, false) })),
          fld(lang === 'zh' ? '已过检查' : 'Passed Checks', h('input', { type: 'text', value: (f.mockChecks || []).join(', '), dataset: { focusKey: 'dry-checks' }, placeholder: 'slot:test', onInput: (e) => actions.updateDryrunForm({ mockChecks: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }, false) }))
        ),
        h('div', { class: 'row-between' },
          h('label', { class: 'row muted' }, h('input', { type: 'checkbox', checked: f.useDraftSpec !== false, onChange: (e) => actions.updateDryrunForm({ useDraftSpec: e.target.checked }) }), lang === 'zh' ? '按当前草稿图试跑' : 'Use Draft Graph'),
          h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.runDryrun() }, icon('dryrun', 13), lang === 'zh' ? '运行判定' : 'Run Explain')
        ),
        dryRes ? h('div', { class: 'stack', style: { marginTop: '4px' } },
          h('div', { class: 'row-between' }, h('strong', null, dryRes.headline), statusPill(dryRes.verdict, lang)),
          ...(dryRes.ruleTrace || []).map((t) => h('div', { class: 'ledger-row' }, h('div', null, h('strong', null, t.title || resolveMeta(t.kind, lang).title), h('div', { class: 'muted' }, t.message)), statusPill(t.status || (t.passed ? 'passed' : 'blocked'), lang))),
          (dryRes.pushedSkills?.length || dryRes.pushedDocs?.length || dryRes.missingSkills?.length) ? h('div', { class: 'stack' },
            h('strong', { class: 'sub-title' }, lang === 'zh' ? 'pf_orient 下发预览' : 'pf_orient Delivery'),
            ...(dryRes.pushedSkills || []).map((s) => h('div', { class: 'ledger-row' }, h('span', null, `Skill: ${s.title} (${s.skillId})`), statusPill(s.deliveryStatus, lang))),
            ...(dryRes.pushedDocs || []).map((d) => h('div', { class: 'ledger-row' }, h('span', null, `Doc: ${d.docPath}`), statusPill(d.deliveryStatus, lang))),
            ...(dryRes.missingSkills || []).map((m) => h('div', { class: 'ledger-row' }, h('span', null, `Skill: ${m.skillId}`), statusPill('missing', lang)))
          ) : null,
          dryRes.nodeEvaluations?.length ? h('div', { class: 'stack' },
            h('strong', { class: 'sub-title' }, lang === 'zh' ? '节点放行与阻塞预测' : 'Node Allow/Block'),
            ...dryRes.nodeEvaluations.map((n) => h('div', { class: 'ledger-row' }, h('div', null, h('strong', null, resolveMeta(n.nodeId, lang, { title: n.title }).title), h('div', { class: 'muted' }, n.reason)), statusPill(n.status, lang)))
          ) : null
        ) : null
      )
    )
  );
  return h('div', { class: 'col-stack' }, h('div', { class: 'grid-builder' }, flowModule, propsModule), renderPreflightPanel(state, actions), rulesModule);
}