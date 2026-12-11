// View 3: Flows Builder (#flows) — Manifest-driven step presets, drag-and-drop SVG track,
// primary controls + dynamic NODE_FIELD_SCHEMA inspector, inline preflight & 3-scope save.
import { fld, h, icon, selOpts } from '../core/dom.js';
import { resolveMeta, roleLabel, statusPill } from '../core/display.js';
import { renderFlowTrack } from '../components/flow-track.js';

const PRIMARY_NODE_FIELDS = new Set(['kind', 'title', 'capabilityId', 'role', 'sandboxMode', 'rejectTo', 'input']);
const parseJsonVal = (raw) => { const s = String(raw || '').trim(); if (!s) return { ok: true, val: null }; try { return { ok: true, val: JSON.parse(s) }; } catch (e) { return { ok: false, error: e.message }; } };

export function buildSpecFromBlocks(state) {
  const blocks = state.builderBlocks || [];
  const id = String(state.builderTemplateId || 'custom-team-flow').trim() || 'custom-team-flow';
  const nodes = {}, invariants = [];
  blocks.forEach((b, idx) => {
    const nodeId = b.nodeId || `${b.type || 'step'}_${idx + 1}`;
    const cap = state.capabilities?.find((c) => c.id === b.capabilityId) || { id: b.capabilityId || 'pf.verify.run', role: 'solo', sandboxMode: 'read-only', emits: [] };
    const prev = idx > 0 ? (blocks[idx - 1].nodeId || `${blocks[idx - 1].type || 'step'}_${idx}`) : null;
    const emits = b.emits?.length > 0 ? b.emits : (cap.emits || []);
    const mergedInput = { ...(b.inputExtra || (b.input && typeof b.input === 'object' ? b.input : {})) };
    if (b.slot && (b.capabilityId === 'pf.verify.run' || cap.supportsSlot)) mergedInput.slot = b.slot;
    const dependsOn = Array.isArray(b.dependsOn) ? b.dependsOn : (prev ? [prev] : []);
    const titleVal = b.customTitle || b.title;
    nodes[nodeId] = {
      ...(b.extra || {}), kind: b.kind || 'atomic', ...(titleVal ? { title: titleVal } : {}),
      capabilityId: b.capabilityId || cap.id || cap.capabilityId, order: Number(b.order) || (idx + 1) * 10,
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
    ...(state.builderSpecExtra || {}), id, version: state.builderSpecExtra?.version || '1.0.0',
    lane: state.builderLane || 'integrate', nodes,
    invariants: state.builderInvariantsCustom ? (state.builderInvariants || []) : (state.builderInvariants?.length ? state.builderInvariants : invariants),
  };
}

function renderCapSelect(selBlk, selIdx, state, actions) {
  const lang = state.lang, groups = state.capabilityGroups || [], caps = state.capabilities || [];
  return h('select', { value: selBlk.capabilityId, onChange: (e) => actions.setBuilderBlockCapability(selIdx, e.target.value) },
    ...groups.map((g) => {
      const items = caps.filter((c) => c.group === g.id);
      return items.length === 0 ? null : h('optgroup', { label: lang === 'en' ? g.en : g.zh }, ...items.map((c) => h('option', { value: c.id, selected: selBlk.capabilityId === c.id }, `${resolveMeta(c.id, lang).title} (${c.id})`)));
    }).filter(Boolean));
}

function renderAdvancedSchemaFields(selBlk, selIdx, state, actions) {
  const lang = state.lang, schema = (state.manifest?.nodeFields || state.nodeFields || []).filter((f) => !PRIMARY_NODE_FIELDS.has(f[0]));
  const errs = state.nodeJsonErrors || {};
  return h('details', { class: 'adv-details' },
    h('summary', null, lang === 'zh' ? `高级步骤字段 (${schema.length} 项全量支持)` : `Advanced Node Fields (${schema.length})`),
    h('div', { class: 'stack' }, ...schema.map(([key, kind]) => {
      const lbl = resolveMeta(`field:${key}`, lang, { title: key }).title;
      const val = key === 'input' ? (selBlk.inputExtra ?? selBlk.input) : selBlk[key];
      if (kind === 'boolean') {
        return h('label', { class: 'row muted' }, h('input', { type: 'checkbox', checked: Boolean(val), onChange: (e) => actions.updateBuilderBlock(selIdx, { [key]: e.target.checked }, true) }), `${lbl} (${key})`);
      }
      if (kind === 'number') {
        return fld(lbl, h('input', { type: 'number', value: val ?? '', onInput: (e) => actions.updateBuilderBlock(selIdx, { [key]: Number(e.target.value) || undefined }, false) }));
      }
      if (kind === 'csv') {
        return fld(lbl, h('input', { type: 'text', class: 'mono', value: Array.isArray(val) ? val.join(', ') : '', onInput: (e) => actions.updateBuilderBlock(selIdx, { [key]: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }, false) }));
      }
      if (kind === 'json') {
        return fld(lbl, h('div', { class: 'stack', style: { gap: '4px' } },
          h('input', { type: 'text', class: 'mono', value: val ? JSON.stringify(val) : '', placeholder: '{}', onChange: (e) => {
            const p = parseJsonVal(e.target.value);
            if (!p.ok) { errs[key] = p.error; state.nodeJsonErrors = { ...errs }; return actions.refreshRender(); }
            delete errs[key]; state.nodeJsonErrors = { ...errs };
            actions.updateBuilderBlock(selIdx, { [key]: p.val }, false);
          } }),
          errs[key] ? h('span', { class: 'status-text tone-bad' }, `JSON: ${errs[key]}`) : null
        ));
      }
      return fld(lbl, h('input', { type: 'text', class: 'mono', value: val ?? '', onInput: (e) => actions.updateBuilderBlock(selIdx, { [key]: e.target.value }, false) }));
    }))
  );
}

function renderPreflightStrip(state, actions) {
  const pre = state.preflightResult;
  if (!pre) return null;
  const lang = state.lang, c = pre.checks || {};
  const fix = (lbl, tab, prefill = {}) => h('button', { class: 'btn btn-sm', onClick: () => actions.openAssetTab(tab, prefill) }, lbl);
  const cell = (title, items, miss, tab, fixLbl) => h('div', { class: 'preflight-cell' },
    h('div', { class: 'row-between' }, h('strong', { class: 'sub-title' }, title), statusPill(miss.length === 0 ? 'passed' : 'missing', lang)),
    items.length === 0 ? h('span', { class: 'muted' }, lang === 'zh' ? '无引用' : 'None') : h('div', { class: 'row' }, ...items.map((x) => h('span', { class: 'inline-token' }, `${x.id}: ${x.ok ? 'OK' : 'missing'}`))),
    miss.length > 0 ? fix(fixLbl, tab, tab === 'slots' ? { newSlotName: miss[0] } : tab === 'docs' ? { docPath: miss[0] } : {}) : null
  );
  return h('section', { class: 'module-card' },
    h('div', { class: 'module-head' },
      h('div', { class: 'row' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '兼容性预检 (<15ms)' : 'Compatibility Preflight'), statusPill(pre.ok ? 'passed' : 'missing', lang), h('span', { class: 'pill' }, `${pre.elapsedMs} ms`)),
      h('button', { class: 'btn btn-sm', onClick: () => actions.runPreflight(true) }, lang === 'zh' ? '重跑预检' : 'Re-run')
    ),
    c.graph?.error ? h('div', { class: 'banner banner-bad' }, c.graph.error) : null,
    h('div', { class: 'preflight-grid' },
      cell('Slots', c.slots || [], pre.missingSlots || [], 'slots', lang === 'zh' ? '去配槽位' : 'Bind Slot'),
      cell('Skills', c.skills || [], pre.missingSkills || [], 'skills', lang === 'zh' ? '去配技能' : 'Import Skill'),
      cell('Docs', c.docs || [], pre.missingDocs || [], 'docs', lang === 'zh' ? '去配文档' : 'Import Doc'),
      cell('MCP', c.mcp || [], (c.mcp || []).filter((m) => !m.ok).map((m) => m.id), 'mcp', lang === 'zh' ? '去配 MCP' : 'Setup MCP')
    )
  );
}

export function renderFlowsView(state, actions) {
  const lang = state.lang, blocks = state.builderBlocks || [], tpls = state.templates || [];
  const selIdx = Math.min(Math.max(0, state.selectedBuilderIdx || 0), Math.max(0, blocks.length - 1)), selBlk = blocks[selIdx] || null;
  const presets = (state.capabilities || []).filter((c) => c.preset);
  const srcTpl = tpls.find((t) => t.id === state.builderSourceId);
  const trackSteps = blocks.map((b) => ({ id: b.nodeId, title: b.customTitle || resolveMeta(b.nodeId, lang).title, slot: b.slot, rejectTo: b.rejectTo, status: 'pending' }));

  const leftCard = h('section', { class: 'module-card' },
    h('div', { class: 'module-head' },
      h('h1', { class: 'module-title' }, lang === 'zh' ? '流程模板与步骤流' : 'Workflow & Steps'),
      h('select', { value: state.builderSourceId || '', onChange: (e) => actions.loadTemplateToBuilder(e.target.value) },
        ...tpls.map((t) => h('option', { value: t.id, selected: t.id === state.builderSourceId }, `${resolveMeta(t.id, lang, { title: t.spec?.title }).title} (${t.source})`)))
    ),
    srcTpl?.upstreamChanged ? h('div', { class: 'dirty-bar' },
      h('span', null, lang === 'zh' ? '上游出厂模板已更新，当前模板存在差异：' : 'Upstream factory template updated:'),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-sm', onClick: () => actions.resolveTemplateDrift(srcTpl.id, 'keep_mine') }, lang === 'zh' ? '保留本地' : 'Keep Mine'),
        h('button', { class: 'btn btn-sm btn-warn', onClick: () => actions.resolveTemplateDrift(srcTpl.id, 'reset_factory') }, lang === 'zh' ? '重置为出厂版' : 'Reset Factory')
      )
    ) : null,
    h('div', { class: 'row' },
      ...presets.map((c) => h('button', { class: 'preset-chip', onClick: () => actions.addBuilderBlock(c.preset || c.id) }, `+ ${resolveMeta(c.id, lang).title}`)),
      h('button', { class: 'preset-chip', onClick: () => actions.addBuilderBlock('blank') }, lang === 'zh' ? '+ 空白步骤' : '+ Blank Step')
    ),
    blocks.length === 0 ? h('div', { class: 'empty-box' }, lang === 'zh' ? '点击上方预设添加流程步骤。' : 'Add steps from presets above.')
      : renderFlowTrack(trackSteps, { lang, editable: true, selectedIdx: selIdx, onSelect: (_s, i) => actions.selectBuilderBlock(i), onMove: (i, d) => actions.moveBuilderBlock(i, d), onReorder: (f, t) => actions.reorderBuilderBlock(f, t), onDelete: (i) => actions.removeBuilderBlock(i), onInsertAt: (at) => actions.insertBuilderBlock(at) })
  );

  const rightCard = h('section', { class: 'module-card' },
    h('div', { class: 'module-head' },
      h('h2', { class: 'module-title' }, lang === 'zh' ? '步骤配置与保存发布' : 'Step Inspector & Publish'),
      selBlk ? h('button', { class: 'btn btn-sm', onClick: () => actions.openJsonModal('json-node') }, lang === 'zh' ? '单步 JSON' : 'Node JSON') : null
    ),
    selBlk ? h('div', { class: 'stack' },
      h('div', { class: 'form-2col' },
        fld(lang === 'zh' ? '节点 ID (nodeId)' : 'Node ID', h('input', { type: 'text', class: 'mono', value: selBlk.nodeId || '', dataset: { focusKey: `node-id-${selIdx}` }, onChange: (e) => actions.renameBuilderNodeId(selIdx, e.target.value) })),
        fld(lang === 'zh' ? '步骤标题 (title)' : 'Title', h('input', { type: 'text', value: selBlk.customTitle || '', dataset: { focusKey: `node-title-${selIdx}` }, placeholder: resolveMeta(selBlk.nodeId, lang).title, onInput: (e) => actions.updateBuilderBlockTitle(selIdx, e.target.value) }))
      ),
      h('div', { class: 'form-2col' },
        fld(lang === 'zh' ? '执行能力 (capabilityId)' : 'Capability', renderCapSelect(selBlk, selIdx, state, actions)),
        fld(lang === 'zh' ? '节点类型 (kind)' : 'Node Kind', h('select', { value: selBlk.kind || 'atomic', onChange: (e) => actions.updateBuilderBlock(selIdx, { kind: e.target.value }, true) }, ...selOpts([['atomic', 'atomic'], ['subgraph', 'subgraph']], selBlk.kind || 'atomic')))
      ),
      h('div', { class: 'form-2col' },
        fld(lang === 'zh' ? '执行角色 (role)' : 'Role', h('select', { value: selBlk.role || 'implementer', onChange: (e) => actions.updateBuilderBlock(selIdx, { role: e.target.value }, true) }, ...['coordinator', 'implementer', 'reviewer', 'solo'].map((r) => h('option', { value: r, selected: selBlk.role === r }, `${roleLabel(r, lang)} (${r})`)))),
        fld(lang === 'zh' ? '沙盒隔离 (sandboxMode)' : 'Sandbox Mode', h('select', { value: selBlk.sandboxMode || 'read-only', onChange: (e) => actions.updateBuilderBlock(selIdx, { sandboxMode: e.target.value }, true) }, ...['read-only', 'sandbox-write', 'external-oneway'].map((m) => h('option', { value: m, selected: selBlk.sandboxMode === m }, m))))
      ),
      h('div', { class: 'form-2col' },
        fld(lang === 'zh' ? '失败打回节点 (rejectTo)' : 'Reject Rewind To', h('select', { value: selBlk.rejectTo || '', onChange: (e) => actions.updateBuilderBlock(selIdx, { rejectTo: e.target.value }, true) }, h('option', { value: '' }, lang === 'zh' ? '不回退（失败直接停止）' : 'None'), ...blocks.slice(0, selIdx).map((b) => h('option', { value: b.nodeId, selected: selBlk.rejectTo === b.nodeId }, `${b.customTitle || resolveMeta(b.nodeId, lang).title} (${b.nodeId})`)))),
        selBlk.capabilityId === 'pf.verify.run'
          ? fld(lang === 'zh' ? '检查槽位 (slot)' : 'Check Slot', h('input', { type: 'text', class: 'mono', value: selBlk.slot || 'slot:test', onInput: (e) => actions.updateBuilderBlock(selIdx, { slot: e.target.value }, false) }))
          : fld(lang === 'zh' ? '默认输入 (input JSON)' : 'Input JSON', h('input', { type: 'text', class: 'mono', value: selBlk.inputExtra ? JSON.stringify(selBlk.inputExtra) : '', placeholder: '{}', onChange: (e) => { const p = parseJsonVal(e.target.value); if (p.ok) actions.updateBuilderBlock(selIdx, { inputExtra: p.val }, false); } }))
      ),
      renderAdvancedSchemaFields(selBlk, selIdx, state, actions)
    ) : h('div', { class: 'empty-box' }, lang === 'zh' ? '左侧选择一个步骤节点进行配置。' : 'Select a step node on the left.'),
    h('div', { class: 'side-divider', style: { margin: '4px 0' } }),
    h('div', { class: 'form-2col' },
      fld(lang === 'zh' ? '模板 ID' : 'Template ID', h('input', { type: 'text', class: 'mono', value: state.builderTemplateId || 'custom-team-flow', dataset: { focusKey: 'builder-tpl-id' }, onInput: (e) => { state.builderTemplateId = e.target.value; state.builderDirty = true; } })),
      fld(lang === 'zh' ? '适用车道 (Lane)' : 'Lane', h('select', { value: state.builderLane || 'integrate', onChange: (e) => { state.builderLane = e.target.value; state.builderDirty = true; } }, ...selOpts([['integrate', 'integrate'], ['draft', 'draft']], state.builderLane || 'integrate')))
    ),
    h('div', { class: 'row-between' },
      h('div', { class: 'row' },
        state.selectedWorkspaceId ? h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.applyWorkflowScope('workspace') }, lang === 'zh' ? '设为项目默认' : 'Workspace Default') : null,
        state.selectedRunId ? h('button', { class: 'btn btn-good btn-sm', onClick: () => actions.applyWorkflowScope('run') }, lang === 'zh' ? '仅用于当前会话' : 'Session Only') : null,
        h('button', { class: 'btn btn-sm', onClick: () => actions.saveTemplateSpec(buildSpecFromBlocks(state), false) }, lang === 'zh' ? '保存为模板' : 'Save Template')
      ),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-sm', onClick: () => actions.openJsonModal('json-spec') }, lang === 'zh' ? '完整 JSON' : 'Spec JSON'),
        state.selectedWorkspaceId ? h('button', { class: 'btn btn-sm', onClick: () => actions.runPreflight(true) }, lang === 'zh' ? '兼容性预检' : 'Preflight') : null
      )
    )
  );

  return h('div', { class: 'col-stack' }, h('div', { class: 'grid-builder' }, leftCard, rightCard), renderPreflightStrip(state, actions));
}
