// Workspace 2: Flow & Rules Builder (#builder) — 4-Block Pipeline Editor + 7-Primitive Rules + Dry-Run Simulator.

import { h, icon } from '../core/dom.js';
import { resolveMeta, statusPill } from '../core/display.js';
import { BLOCK_TYPES, RULE_KINDS } from '../core/i18n.js';

function renderBlockEditor(state, actions) {
  const lang = state.lang;
  const blocks = state.builderBlocks || [];
  const tpls = state.templates || [];

  const toSpec = () => {
    const id = String(state.builderTemplateId || 'custom-loop').trim() || 'custom-loop';
    const nodes = {};
    const invariants = [];
    blocks.forEach((b, idx) => {
      const nodeId = b.nodeId || `${b.type}_${idx + 1}`;
      const meta = BLOCK_TYPES.find((t) => t.type === b.type) || BLOCK_TYPES[0];
      const prev = idx > 0 ? (blocks[idx - 1].nodeId || `${blocks[idx - 1].type}_${idx}`) : null;
      nodes[nodeId] = {
        kind: 'atomic',
        capabilityId: b.capabilityId || meta.capabilityId,
        order: (idx + 1) * 10,
        role: b.role || meta.role,
        sandboxMode: meta.sandboxMode,
        dependsOn: prev ? [prev] : [],
        emits: b.emits && b.emits.length > 0 ? b.emits : meta.emits,
        ...(b.slot ? { input: { slot: b.slot } } : {}),
        ...(b.rejectTo ? { rejectTo: b.rejectTo, maxRetries: Math.max(1, Number(b.maxRetries) || 3) } : {}),
      };
      if (b.type === 'verify' || b.type === 'review') {
        invariants.push({ id: `inv_${nodeId}`, factType: nodes[nodeId].emits[0], capabilityId: nodes[nodeId].capabilityId, waivable: b.type === 'review' });
      }
    });
    return { id, version: '8.0.0', lane: state.builderLane || 'integrate', nodes, invariants };
  };

  return h('div', { class: 'stack' },
    h('div', { class: 'card stack' },
      h('div', { class: 'row-between' },
        h('div', null,
          h('div', { class: 'section-title' }, lang === 'zh' ? '4 种标准积木拼装流程链路' : '4-Block Pipeline Builder'),
          h('p', { class: 'muted' }, lang === 'zh' ? '按顺序拼出确定性流程；为检查/审查步骤设置打回目标与重试上限，保存后可复用到任意项目。' : 'Compose deterministic blocks, set rejectTo rewind targets and maxRetries, and save as a reusable template.')
        ),
        h('select', {
          value: state.builderSourceId || '',
          onChange: (e) => actions.loadTemplateIntoBuilder(e.target.value),
        },
          h('option', { value: '' }, lang === 'zh' ? '从已有模板载入...' : 'Load template...'),
          ...tpls.map((t) => h('option', { value: t.id, selected: state.builderSourceId === t.id }, `${t.id} (${t.source})`))
        )
      ),
      h('div', { class: 'row' },
        ...BLOCK_TYPES.map((bt) => h('button', {
          class: 'btn btn-sm',
          onClick: () => actions.addBuilderBlock(bt.type),
        }, icon('plus', 13), lang === 'en' ? bt.en : bt.zh))
      ),
      blocks.length === 0
        ? h('div', { class: 'empty-box' }, lang === 'zh' ? '上方点击积木或载入已有模板开始拼装。' : 'Click a block above or load a template to begin.')
        : h('div', { class: 'stack' }, ...blocks.map((b, idx) => {
          const btMeta = BLOCK_TYPES.find((t) => t.type === b.type) || BLOCK_TYPES[0];
          const ancestors = blocks.slice(0, idx).map((x, j) => x.nodeId || `${x.type}_${j + 1}`);
          return h('div', { class: 'block-card' },
            h('div', { class: 'row-between' },
              h('div', { class: 'row' },
                h('span', { class: 'hero-num', style: { width: '22px', height: '22px', fontSize: '12px' } }, String(idx + 1)),
                h('strong', null, lang === 'en' ? btMeta.en : btMeta.zh),
                h('span', { class: 'tech-id' }, `${b.nodeId} · ${b.capabilityId}`)
              ),
              h('div', { class: 'row' },
                idx > 0 ? h('button', { class: 'btn btn-sm', onClick: () => actions.moveBuilderBlock(idx, -1), title: 'Up' }, icon('up', 13)) : null,
                idx < blocks.length - 1 ? h('button', { class: 'btn btn-sm', onClick: () => actions.moveBuilderBlock(idx, 1), title: 'Down' }, icon('down', 13)) : null,
                h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.removeBuilderBlock(idx), title: 'Remove' }, icon('trash', 13))
              )
            ),
            h('div', { class: 'block-controls' },
              h('label', { class: 'field' }, lang === 'zh' ? '节点 ID' : 'Node ID',
                h('input', { type: 'text', value: b.nodeId, dataset: { focusKey: `blk-id-${idx}` }, onInput: (e) => actions.updateBuilderBlock(idx, { nodeId: e.target.value }) })
              ),
              h('label', { class: 'field' }, lang === 'zh' ? '执行角色' : 'Role',
                h('select', { value: b.role, onChange: (e) => actions.updateBuilderBlock(idx, { role: e.target.value }) },
                  ...['solo', 'coordinator', 'implementer', 'reviewer'].map((r) => h('option', { value: r, selected: b.role === r }, r))
                )
              ),
              b.type === 'verify' ? h('label', { class: 'field' }, lang === 'zh' ? '检查槽位' : 'Check Slot',
                h('select', { value: b.slot || 'slot:test', onChange: (e) => actions.updateBuilderBlock(idx, { slot: e.target.value }) },
                  ...['slot:test', 'slot:lint', 'slot:build'].map((s) => h('option', { value: s, selected: (b.slot || 'slot:test') === s }, s))
                )
              ) : null,
              idx > 0 ? h('label', { class: 'field' }, lang === 'zh' ? '失败打回 (rejectTo)' : 'Rewind On Failure',
                h('select', { value: b.rejectTo || '', onChange: (e) => actions.updateBuilderBlock(idx, { rejectTo: e.target.value }) },
                  h('option', { value: '' }, lang === 'zh' ? '不打回' : 'None'),
                  ...ancestors.map((a) => h('option', { value: a, selected: b.rejectTo === a }, a))
                )
              ) : null,
              b.rejectTo ? h('label', { class: 'field' }, lang === 'zh' ? '最多重试' : 'Max Retries',
                h('input', { type: 'number', value: String(b.maxRetries ?? 3), min: '1', max: '10', style: { width: '80px' }, onInput: (e) => actions.updateBuilderBlock(idx, { maxRetries: Number(e.target.value) || 3 }) })
              ) : null
            )
          );
        })),
      h('div', { class: 'row-between', style: { marginTop: '6px' } },
        h('div', { class: 'row' },
          h('input', {
            type: 'text', value: state.builderTemplateId || 'my-custom-flow',
            dataset: { focusKey: 'builder-tpl-id' },
            placeholder: lang === 'zh' ? '模板英文 ID（如 team-tdd）' : 'Template ID',
            onInput: (e) => { state.builderTemplateId = e.target.value; },
          }),
          h('select', { value: state.builderLane || 'integrate', onChange: (e) => { state.builderLane = e.target.value; } },
            h('option', { value: 'integrate', selected: (state.builderLane || 'integrate') === 'integrate' }, 'integrate'),
            h('option', { value: 'draft', selected: state.builderLane === 'draft' }, 'draft')
          )
        ),
        h('div', { class: 'row' },
          h('button', { class: 'btn btn-primary', onClick: () => actions.saveTemplateSpec(toSpec(), false) }, lang === 'zh' ? '保存为模板' : 'Save Template'),
          state.selectedWorkspaceId ? h('button', { class: 'btn btn-good', onClick: () => actions.saveTemplateSpec(toSpec(), true) }, lang === 'zh' ? '保存并绑定到当前项目' : 'Save & Bind') : null
        )
      )
    )
  );
}

function renderRulesTab(state, actions) {
  const lang = state.lang;
  const d = state.ruleDraft;
  const rules = state.rules || [];
  const kMeta = RULE_KINDS.find((k) => k.id === d.kind) || RULE_KINDS[0];

  return h('div', { class: 'grid-2' },
    h('div', { class: 'card stack' },
      h('div', { class: 'section-title' }, lang === 'zh' ? '用 7 条简单规则守护底线' : 'Add Plain-Language Rule'),
      h('label', { class: 'field' }, lang === 'zh' ? '规则类型' : 'Rule Kind',
        h('select', { value: d.kind, onChange: (e) => actions.updateRuleDraft({ kind: e.target.value }) },
          ...RULE_KINDS.map((k) => h('option', { value: k.id, selected: d.kind === k.id }, lang === 'en' ? k.en : k.zh))
        )
      ),
      h('p', { class: 'muted' }, lang === 'en' ? kMeta.descEn : kMeta.descZh),
      h('label', { class: 'field' }, lang === 'zh' ? '匹配路径或动作（如 src/** 或 *）' : 'Target Pattern',
        h('input', { type: 'text', value: d.matchTarget, dataset: { focusKey: 'rule-target' }, onInput: (e) => actions.updateRuleDraft({ matchTarget: e.target.value }, false) })
      ),
      h('label', { class: 'field' }, lang === 'en' ? kMeta.reqLabelEn : kMeta.reqLabelZh,
        h('input', { type: 'text', value: d.requirement, dataset: { focusKey: 'rule-req' }, onInput: (e) => actions.updateRuleDraft({ requirement: e.target.value }, false) })
      ),
      h('div', { class: 'pre-pair' },
        h('label', { class: 'field' }, lang === 'zh' ? '命中时动作' : 'Outcome',
          h('select', { value: d.outcome, onChange: (e) => actions.updateRuleDraft({ outcome: e.target.value }) },
            h('option', { value: 'deny', selected: d.outcome === 'deny' }, lang === 'zh' ? '硬拦截' : 'Deny'),
            h('option', { value: 'require_approval', selected: d.outcome === 'require_approval' }, lang === 'zh' ? '暂停问人' : 'Require Approval'),
            h('option', { value: 'warn', selected: d.outcome === 'warn' }, lang === 'zh' ? '只提醒' : 'Warn Only')
          )
        ),
        h('label', { class: 'field' }, lang === 'zh' ? '作用范围' : 'Scope',
          h('select', { value: d.scope, onChange: (e) => actions.updateRuleDraft({ scope: e.target.value }) },
            h('option', { value: 'workspace', selected: d.scope === 'workspace' }, lang === 'zh' ? '本项目' : 'Workspace'),
            h('option', { value: 'global', selected: d.scope === 'global' }, lang === 'zh' ? '全局默认' : 'Global'),
            h('option', { value: 'run', selected: d.scope === 'run' }, lang === 'zh' ? '仅本次对话' : 'This Run')
          )
        )
      ),
      h('label', { class: 'field' }, lang === 'zh' ? '人话标题（可选）' : 'Rule Title (optional)',
        h('input', { type: 'text', value: d.title, dataset: { focusKey: 'rule-title' }, placeholder: lang === 'en' ? kMeta.en : kMeta.zh, onInput: (e) => actions.updateRuleDraft({ title: e.target.value }, false) })
      ),
      h('button', { class: 'btn btn-primary', onClick: () => actions.createRule() }, lang === 'zh' ? '立即添加规则' : 'Save Rule')
    ),

    h('div', { class: 'card stack' },
      h('div', { class: 'row-between' },
        h('div', { class: 'section-title' }, lang === 'zh' ? `当前已生效规则 (${rules.length})` : `Active Rules (${rules.length})`),
        h('button', { class: 'btn btn-sm', onClick: () => actions.setBuilderTab('dryrun') }, lang === 'zh' ? '去试跑验证 →' : 'Test in Dry-Run ->')
      ),
      rules.length === 0
        ? h('div', { class: 'empty-box' }, lang === 'zh' ? '暂未自定义规则，可在左侧添加先读文档/必过检查/禁改目录规则。' : 'No custom rules yet.')
        : h('div', { class: 'stack' }, ...rules.map((r) => h('div', { class: 'id-card' },
          h('div', { class: 'row-between' },
            h('strong', null, r.title || resolveMeta(r.kind, lang).title),
            h('div', { class: 'row' },
              statusPill(r.enabled === false ? 'disabled' : 'active', lang),
              h('button', { class: 'btn btn-sm', onClick: () => actions.toggleRule(r) }, r.enabled === false ? (lang === 'zh' ? '启用' : 'Enable') : (lang === 'zh' ? '停用' : 'Disable')),
              h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.deleteRule(r.id) }, icon('trash', 12))
            )
          ),
          h('div', { class: 'id-card-meta' },
            h('span', { class: 'bind-tag' }, r.kind),
            h('span', { class: 'bind-tag' }, r.target || '*'),
            r.requirement ? h('span', { class: 'bind-tag' }, r.requirement) : null
          )
        )))
    )
  );
}

function renderDryrunTab(state, actions) {
  const lang = state.lang;
  const f = state.dryrunForm;
  const res = state.dryrunResult;

  return h('div', { class: 'grid-dryrun' },
    h('div', { class: 'card stack' },
      h('div', { class: 'section-title' }, lang === 'zh' ? '安全试跑参数' : 'Dry-Run Inputs'),
      h('label', { class: 'field' }, lang === 'zh' ? '模拟动作' : 'Action',
        h('select', { value: f.actionId, onChange: (e) => actions.updateDryrunForm({ actionId: e.target.value }) },
          ...['edit_impl', 'pf.workspace.edit', 'pf.verify.run', 'pf.git.land', 'edit'].map((a) => h('option', { value: a, selected: f.actionId === a }, a))
        )
      ),
      h('label', { class: 'field' }, lang === 'zh' ? '目标文件路径' : 'Target File Path',
        h('input', { type: 'text', value: f.targetPath, dataset: { focusKey: 'dry-target' }, onInput: (e) => actions.updateDryrunForm({ targetPath: e.target.value }, false) })
      ),
      h('label', { class: 'field' }, lang === 'zh' ? '假定本次改动文件数' : 'Changed Files Count',
        h('input', { type: 'number', value: String(f.changedFiles), min: '0', onInput: (e) => actions.updateDryrunForm({ changedFiles: Number(e.target.value) || 0 }, false) })
      ),
      h('label', { class: 'field' }, lang === 'zh' ? '假定已读文档（逗号分隔）' : 'Mock Read Docs (comma separated)',
        h('input', { type: 'text', value: (f.mockReadDocs || []).join(', '), dataset: { focusKey: 'dry-docs' }, onInput: (e) => actions.updateDryrunForm({ mockReadDocs: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }, false) })
      ),
      h('label', { class: 'field' }, lang === 'zh' ? '假定已过检查（逗号分隔）' : 'Mock Passed Checks',
        h('input', { type: 'text', value: (f.mockChecks || []).join(', '), dataset: { focusKey: 'dry-checks' }, onInput: (e) => actions.updateDryrunForm({ mockChecks: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }, false) })
      ),
      h('button', { class: 'btn btn-primary', onClick: () => actions.runDryrun() }, icon('dryrun', 14), lang === 'zh' ? '运行规则推演' : 'Run Dry-Run')
    ),

    h('div', { class: 'card stack' },
      !res ? h('div', { class: 'empty-box' }, lang === 'zh' ? '点击左侧「运行规则推演」查看统一规则引擎判定结果。' : 'Click Run Dry-Run to evaluate rules.') : h('div', { class: 'stack' },
        h('div', { class: 'row-between' }, h('strong', { class: 'section-title' }, res.headline), statusPill(res.verdict, lang)),
        ...(res.ruleTrace || []).map((t) => h('div', { class: 'card-soft row-between' },
          h('div', null, h('strong', null, t.title || t.kind), h('div', { class: 'muted' }, t.message)),
          statusPill(t.status || (t.passed ? 'passed' : 'blocked'), lang)
        )),
        Array.isArray(res.planSteps) && res.planSteps.length > 0 ? h('div', { class: 'card-soft stack' },
          h('strong', null, lang === 'zh' ? '下一步建议' : 'Next Steps'),
          ...res.planSteps.map((s) => h('div', { class: 'muted' }, `${s.step}. [${s.actor}] ${s.title} — ${s.detail || ''}`))
        ) : null
      )
    )
  );
}

export function renderBuilderView(state, actions) {
  const lang = state.lang;
  const tab = state.builderTab || 'flow';
  const tabBtn = (id, zh, en) => h('button', {
    class: tab === id ? 'subtab active' : 'subtab',
    onClick: () => actions.setBuilderTab(id),
  }, lang === 'en' ? en : zh);

  return h('div', { class: 'stack' },
    h('div', { class: 'subtabs' },
      tabBtn('flow', '流程积木编排', '4-Block Pipeline'),
      tabBtn('rules', `7 条规则守护 (${(state.rules || []).length})`, `7 Rules (${(state.rules || []).length})`),
      tabBtn('dryrun', '先试跑 Dry-Run', 'Dry-Run Simulator')
    ),
    tab === 'rules' ? renderRulesTab(state, actions)
      : tab === 'dryrun' ? renderDryrunTab(state, actions)
        : renderBlockEditor(state, actions)
  );
}
