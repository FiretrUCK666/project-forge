// Workspace 2: Flow & Rules Builder (#builder) — Connected Step Track + Drag/Insert/Inspector + Inline Rule Edit + Dry-Run.

import { h, icon } from '../core/dom.js';
import { formatRuleSentence, resolveMeta, roleLabel, scopeLabel, statusPill } from '../core/display.js';
import { BLOCK_PRESET_TYPES, CAPABILITY_OPTIONS, RULE_KINDS, RULE_PRESETS } from '../core/i18n.js';
import { renderFlowTrack } from '../components/flow-track.js';

const fld = (label, ctrl) => h('label', { class: 'field' }, label, ctrl);

function buildSpecFromBlocks(state) {
  const blocks = state.builderBlocks || [];
  const id = String(state.builderTemplateId || 'custom-team-flow').trim() || 'custom-team-flow';
  const nodes = {};
  const invariants = [];
  blocks.forEach((b, idx) => {
    const nodeId = b.nodeId || `${b.type}_${idx + 1}`;
    const cap = CAPABILITY_OPTIONS.find((c) => c.capabilityId === b.capabilityId) || CAPABILITY_OPTIONS[0];
    const prev = idx > 0 ? (blocks[idx - 1].nodeId || `${blocks[idx - 1].type}_${idx}`) : null;
    const emits = b.emits?.length > 0 ? b.emits : cap.emits;
    nodes[nodeId] = {
      kind: 'atomic', ...(b.customTitle ? { title: b.customTitle } : {}), capabilityId: b.capabilityId || cap.capabilityId,
      order: (idx + 1) * 10, role: b.role || cap.role, sandboxMode: b.sandboxMode || cap.sandboxMode,
      dependsOn: prev ? [prev] : [], emits,
      ...(b.slot && (b.capabilityId === 'pf.verify.run' || b.type === 'verify') ? { input: { slot: b.slot } } : {}),
      ...(b.rejectTo ? { rejectTo: b.rejectTo, maxRetries: Math.max(1, Number(b.maxRetries) || 3) } : {}),
    };
    if (b.capabilityId === 'pf.verify.run' || b.capabilityId === 'pf.verify.hygiene_and_secrets' || b.capabilityId === 'pf.review.gate') {
      invariants.push({ id: `inv_${nodeId}`, factType: emits[0], capabilityId: nodes[nodeId].capabilityId, waivable: b.capabilityId === 'pf.review.gate' });
    }
  });
  return { id, version: '8.0.0', lane: state.builderLane || 'integrate', nodes, invariants };
}

function outcomeOpts(val, lang) {
  return [
    ['deny', lang === 'zh' ? '硬拦截' : 'Hard Block'],
    ['require_approval', lang === 'zh' ? '暂停问人' : 'Require Approval'],
    ['warn', lang === 'zh' ? '只提醒' : 'Warn Only'],
  ].map(([v, lbl]) => h('option', { value: v, selected: val === v }, lbl));
}

function renderRuleEditor(r, state, actions) {
  const lang = state.lang;
  const ed = state.ruleEditDraft || {};
  return h('div', { class: 'inline-editor', onClick: (e) => e.stopPropagation() },
    h('div', { class: 'form-2col' },
      fld(lang === 'zh' ? '规则标题' : 'Title', h('input', { type: 'text', value: ed.title || '', dataset: { focusKey: `rule-ed-title-${r.id}` }, onInput: (e) => actions.updateRuleEditDraft({ title: e.target.value }) })),
      fld(lang === 'zh' ? '匹配目标' : 'Target', h('input', { type: 'text', class: 'mono', value: ed.target || '', dataset: { focusKey: `rule-ed-target-${r.id}` }, onInput: (e) => actions.updateRuleEditDraft({ target: e.target.value }) }))
    ),
    h('div', { class: 'form-2col' },
      fld(lang === 'zh' ? '前置要求' : 'Requirement', h('input', { type: 'text', value: ed.requirement || '', dataset: { focusKey: `rule-ed-req-${r.id}` }, onInput: (e) => actions.updateRuleEditDraft({ requirement: e.target.value }) })),
      fld(lang === 'zh' ? '命中动作' : 'Outcome', h('select', { value: ed.outcome || 'deny', onChange: (e) => actions.updateRuleEditDraft({ outcome: e.target.value }) }, ...outcomeOpts(ed.outcome, lang)))
    ),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.saveRuleEdit(r.id) }, lang === 'zh' ? '保存修改' : 'Save'),
      h('button', { class: 'btn btn-sm btn-ghost', onClick: () => actions.cancelEditRule() }, lang === 'zh' ? '取消' : 'Cancel')
    )
  );
}

function renderRuleCreator(state, actions) {
  const lang = state.lang;
  const d = state.ruleDraft;
  const kMeta = RULE_KINDS.find((k) => k.id === d.kind) || RULE_KINDS[0];
  return h('div', { class: 'card-soft stack' },
    h('div', { class: 'row-between' }, h('strong', null, lang === 'zh' ? '新建规则' : 'New Rule'), h('button', { class: 'btn btn-sm btn-ghost', onClick: () => actions.toggleRuleCreator(false) }, icon('close', 13))),
    h('div', { class: 'form-2col' },
      fld(lang === 'zh' ? '规则类型' : 'Kind', h('select', { value: d.kind, onChange: (e) => actions.updateRuleDraft({ kind: e.target.value }) }, ...RULE_KINDS.map((k) => h('option', { value: k.id, selected: d.kind === k.id }, lang === 'en' ? k.en : k.zh)))),
      fld(lang === 'zh' ? '作用范围' : 'Scope', h('select', { value: d.scope, onChange: (e) => actions.updateRuleDraft({ scope: e.target.value }) },
        ...[['workspace', lang === 'zh' ? '本项目' : 'Project'], ['global', lang === 'zh' ? '全局' : 'Global'], ['run', lang === 'zh' ? '仅本次' : 'Run']].map(([v, l]) => h('option', { value: v, selected: d.scope === v }, l))))
    ),
    h('div', { class: 'form-2col' },
      fld(lang === 'zh' ? '匹配目标' : 'Target', h('input', { type: 'text', class: 'mono', value: d.matchTarget, dataset: { focusKey: 'rule-target' }, onInput: (e) => actions.updateRuleDraft({ matchTarget: e.target.value }, false) })),
      fld(lang === 'en' ? kMeta.reqLabelEn : kMeta.reqLabelZh, h('input', { type: 'text', value: d.requirement, dataset: { focusKey: 'rule-req' }, onInput: (e) => actions.updateRuleDraft({ requirement: e.target.value }, false) }))
    ),
    h('div', { class: 'form-2col' },
      fld(lang === 'zh' ? '命中动作' : 'Outcome', h('select', { value: d.outcome, onChange: (e) => actions.updateRuleDraft({ outcome: e.target.value }) }, ...outcomeOpts(d.outcome, lang))),
      fld(lang === 'zh' ? '规则标题' : 'Title', h('input', { type: 'text', value: d.title, dataset: { focusKey: 'rule-title' }, placeholder: lang === 'en' ? kMeta.en : kMeta.zh, onInput: (e) => actions.updateRuleDraft({ title: e.target.value }, false) }))
    ),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.createRule() }, lang === 'zh' ? '保存规则' : 'Create Rule'),
      h('button', { class: 'btn btn-sm btn-ghost', onClick: () => actions.toggleRuleCreator(false) }, lang === 'zh' ? '取消' : 'Cancel')
    )
  );
}

export function renderBuilderView(state, actions) {
  const lang = state.lang;
  const blocks = state.builderBlocks || [];
  const tpls = state.templates || [];
  const selIdx = Math.min(Math.max(0, state.selectedBuilderIdx || 0), Math.max(0, blocks.length - 1));
  const selBlk = blocks[selIdx] || null;
  const rules = state.rules || [];
  const f = state.dryrunForm;
  const dryRes = state.dryrunResult;
  const slotChoices = [...new Set([...(state.wsConfigDraft?.slotsList || []).map((s) => `slot:${s.name}`), 'slot:test', 'slot:lint', 'slot:build'])];
  const trackSteps = blocks.map((b, idx) => ({
    id: b.nodeId || `${b.type}_${idx + 1}`, title: resolveMeta(b.nodeId, lang, { title: b.customTitle }).title,
    status: selIdx === idx ? 'active' : 'pending', slot: b.capabilityId === 'pf.verify.run' || b.type === 'verify' ? (b.slot || 'slot:test') : '',
    rejectTo: b.rejectTo || '', maxRetries: b.maxRetries ?? 3,
  }));

  const flowModule = h('section', { class: 'module-card' },
    h('div', { class: 'module-head' },
      h('div', { class: 'row' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '流程步骤' : 'Pipeline Steps'), h('span', { class: 'pill' }, String(blocks.length))),
      h('select', { value: state.builderSourceId || '', onChange: (e) => actions.loadTemplateIntoBuilder(e.target.value) },
        h('option', { value: '' }, lang === 'zh' ? '载入模板...' : 'Load template...'),
        ...tpls.map((t) => h('option', { value: t.id, selected: state.builderSourceId === t.id }, resolveMeta(t.id, lang, { title: t.spec?.title }).title)))
    ),
    h('div', { class: 'row' }, ...BLOCK_PRESET_TYPES.map((pt) => {
      const cap = CAPABILITY_OPTIONS.find((c) => c.type === pt) || CAPABILITY_OPTIONS[0];
      return h('button', { class: 'preset-chip', onClick: () => actions.addBuilderBlock(pt) }, `+ ${lang === 'en' ? cap.en : cap.zh}`);
    })),
    blocks.length === 0 ? h('div', { class: 'empty-box' }, lang === 'zh' ? '点击上方预设添加步骤' : 'Add a step above')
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
      selBlk && blocks.length > 1 ? h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.removeBuilderBlock(selIdx) }, icon('trash', 12), lang === 'zh' ? '删除' : 'Delete') : null
    ),
    !selBlk ? h('div', { class: 'empty-box' }, lang === 'zh' ? '选择左侧步骤进行配置' : 'Select a step') : h('div', { class: 'stack' },
      fld(lang === 'zh' ? '步骤名称' : 'Step Name', h('input', {
        type: 'text', value: selBlk.customTitle || resolveMeta(selBlk.nodeId, lang).title, dataset: { focusKey: `blk-title-${selIdx}` },
        onInput: (e) => actions.updateBuilderBlockTitle(selIdx, e.target.value), onBlur: () => actions.refreshBuilderView(),
      })),
      h('div', { class: 'form-2col' },
        fld(lang === 'zh' ? '绑定能力' : 'Capability', h('select', { value: selBlk.capabilityId, onChange: (e) => actions.setBuilderBlockCapability(selIdx, e.target.value) },
          ...CAPABILITY_OPTIONS.map((c) => h('option', { value: c.capabilityId, selected: selBlk.capabilityId === c.capabilityId }, lang === 'en' ? c.en : c.zh)))),
        fld(lang === 'zh' ? '执行角色' : 'Role', h('select', { value: selBlk.role, onChange: (e) => actions.updateBuilderBlock(selIdx, { role: e.target.value }, true) },
          ...['coordinator', 'implementer', 'reviewer', 'solo'].map((r) => h('option', { value: r, selected: selBlk.role === r }, roleLabel(r, lang)))))
      ),
      (selBlk.capabilityId === 'pf.verify.run' || selBlk.type === 'verify' || selBlk.slot)
        ? fld(lang === 'zh' ? '绑定检查槽位' : 'Check Slot', h('select', { value: selBlk.slot || 'slot:test', onChange: (e) => actions.updateBuilderBlock(selIdx, { slot: e.target.value }, true) }, ...slotChoices.map((s) => h('option', { value: s, selected: (selBlk.slot || 'slot:test') === s }, s)))) : null,
      selIdx > 0 ? h('div', { class: 'form-2col' },
        fld(lang === 'zh' ? '失败打回' : 'Rewind Target', h('select', { value: selBlk.rejectTo || '', onChange: (e) => actions.updateBuilderBlock(selIdx, { rejectTo: e.target.value }, true) },
          h('option', { value: '' }, lang === 'zh' ? '不自动打回' : 'None'), ...ancestors.map((a) => h('option', { value: a.id, selected: selBlk.rejectTo === a.id }, a.label)))),
        fld(lang === 'zh' ? '最多重试' : 'Max Retries', h('input', { type: 'number', min: '1', max: '10', disabled: !selBlk.rejectTo, value: String(selBlk.maxRetries ?? 3), onInput: (e) => actions.updateBuilderBlock(selIdx, { maxRetries: Number(e.target.value) || 3 }, true) }))
      ) : null
    ),
    h('div', { class: 'side-divider', style: { margin: '4px 0' } }),
    h('div', { class: 'form-2col' },
      fld(lang === 'zh' ? '模板标识' : 'Template ID', h('input', { type: 'text', class: 'mono', value: state.builderTemplateId || 'custom-team-flow', dataset: { focusKey: 'builder-tpl-id' }, onInput: (e) => { state.builderTemplateId = e.target.value; } })),
      fld(lang === 'zh' ? '适用车道' : 'Lane', h('select', { value: state.builderLane || 'integrate', onChange: (e) => { state.builderLane = e.target.value; } },
        h('option', { value: 'integrate', selected: (state.builderLane || 'integrate') === 'integrate' }, lang === 'zh' ? '正式合入 (integrate)' : 'integrate'),
        h('option', { value: 'draft', selected: state.builderLane === 'draft' }, lang === 'zh' ? '草稿探索 (draft)' : 'draft')))
    ),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.saveTemplateSpec(buildSpecFromBlocks(state), false) }, lang === 'zh' ? '保存为模板' : 'Save Template'),
      state.selectedWorkspaceId ? h('button', { class: 'btn btn-good btn-sm', onClick: () => actions.saveTemplateSpec(buildSpecFromBlocks(state), true) }, lang === 'zh' ? '保存并绑定当前项目' : 'Save & Bind') : null
    )
  );

  const rulesModule = h('section', { class: 'module-card' },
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
            const isEdit = state.editingRuleId === r.id;
            const sent = formatRuleSentence(r, lang);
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
        h('div', { class: 'row-between' }, h('strong', null, lang === 'zh' ? '试跑判定' : 'Dry-Run Simulator'),
          h('div', { class: 'row' }, ...['src/billing/refund.js', 'src/api/orders.ts', '.env.local'].map((p) => h('button', { class: 'preset-chip', onClick: () => { actions.updateDryrunForm({ targetPath: p }, false); actions.runDryrun(); } }, p)))),
        h('div', { class: 'form-2col' },
          fld(lang === 'zh' ? '模拟动作' : 'Action', h('select', { value: f.actionId, onChange: (e) => actions.updateDryrunForm({ actionId: e.target.value }) }, ...['edit_impl', 'pf.workspace.edit', 'pf.verify.run', 'pf.git.land', 'edit'].map((a) => h('option', { value: a, selected: f.actionId === a }, a)))),
          fld(lang === 'zh' ? '改动文件数' : 'Files', h('input', { type: 'number', value: String(f.changedFiles), min: '0', onInput: (e) => actions.updateDryrunForm({ changedFiles: Number(e.target.value) || 0 }, false) }))
        ),
        fld(lang === 'zh' ? '目标路径' : 'Target Path', h('input', { type: 'text', class: 'mono', value: f.targetPath, dataset: { focusKey: 'dry-target' }, onInput: (e) => actions.updateDryrunForm({ targetPath: e.target.value }, false) })),
        h('div', { class: 'form-2col' },
          fld(lang === 'zh' ? '已读文档' : 'Read Docs', h('input', { type: 'text', value: (f.mockReadDocs || []).join(', '), dataset: { focusKey: 'dry-docs' }, placeholder: 'docs/TDD.md', onInput: (e) => actions.updateDryrunForm({ mockReadDocs: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }, false) })),
          fld(lang === 'zh' ? '已过检查' : 'Passed Checks', h('input', { type: 'text', value: (f.mockChecks || []).join(', '), dataset: { focusKey: 'dry-checks' }, placeholder: 'slot:test', onInput: (e) => actions.updateDryrunForm({ mockChecks: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }, false) }))
        ),
        h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.runDryrun() }, icon('dryrun', 13), lang === 'zh' ? '运行判定' : 'Run Explain'),
        dryRes ? h('div', { class: 'stack', style: { marginTop: '4px' } },
          h('div', { class: 'row-between' }, h('strong', null, dryRes.headline), statusPill(dryRes.verdict, lang)),
          ...(dryRes.ruleTrace || []).map((t) => h('div', { class: 'ledger-row' }, h('div', null, h('strong', null, t.title || resolveMeta(t.kind, lang).title), h('div', { class: 'muted' }, t.message)), statusPill(t.status || (t.passed ? 'passed' : 'blocked'), lang)))
        ) : null
      )
    )
  );

  return h('div', { class: 'col-stack' }, h('div', { class: 'grid-builder' }, flowModule, propsModule), rulesModule);
}
