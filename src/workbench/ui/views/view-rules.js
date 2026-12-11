// View 2: Rules & Dry-Run (#rules) — Guided rule builder, 1-click Skill->Doc->Check
// chain wizard, phase-aware scope-grouped rules list, and workspace Dry-Run simulator.
import { fld, h, icon, selOpts } from '../core/dom.js';
import { formatRuleSentence, resolveMeta, scopeLabel, statusPill } from '../core/display.js';
import { RULE_KINDS, RULE_PRESETS } from '../core/i18n.js';

const outcomeItems = (lang) => [['deny', lang === 'zh' ? '硬拦截' : 'Hard Block'], ['require_approval', lang === 'zh' ? '暂停问人' : 'Require Approval'], ['warn', lang === 'zh' ? '只提醒' : 'Warn Only']];

function phaseItems(state) {
  const phases = state.manifest?.rulePhases || ['any', 'before_edit', 'before_verify', 'before_land', 'on_stop'];
  return phases.map((p) => [p, resolveMeta(`phase:${p}`, state.lang).title]);
}

function renderDatalists(state) {
  const skillIds = [...new Set([...(state.assets || []).filter((a) => a.kind === 'skill').map((a) => a.metadata?.skillId || a.title), ...(state.studioAssets?.skills || []).map((s) => s.id)].filter(Boolean))];
  const docPaths = [...new Set(['docs/TDD.md', 'AGENTS.md', 'README.md', ...(state.assets || []).filter((a) => a.kind === 'doc').map((a) => a.metadata?.docPath || a.target)].filter(Boolean))];
  const slotRefs = [...new Set(['slot:test', 'slot:lint', 'slot:build', ...(state.wsConfigDraft?.slotsList || []).map((s) => `slot:${s.name}`)])];
  const dl = (id, vals) => h('datalist', { id }, ...vals.map((v) => h('option', { value: v })));
  return h('div', { hidden: true },
    dl('dl-rule-targets', ['src/**', 'src/api/**', 'docs/**', '**/.env*', 'secrets/**', '*.mjs', 'pf.git.land', '*']),
    dl('dl-rule-reqs', [...slotRefs, ...docPaths, ...skillIds, 'pf.verify.run', 'pf.review.gate', '5', '3']),
    dl('dl-skills', skillIds),
    dl('dl-docs', docPaths),
    dl('dl-paths', ['src/billing/refund.js', 'src/api/orders.ts', 'src/app.mjs', 'docs/TDD.md', '.env.local'])
  );
}

function renderChainWizard(state, actions) {
  const lang = state.lang;
  const cw = state.chainWizardDraft || { target: 'src/**', scope: 'workspace', skillId: '', docPath: 'docs/TDD.md', checkRef: 'slot:test', titlePrefix: '' };
  return h('div', { class: 'card-soft stack' },
    h('div', { class: 'row-between' },
      h('strong', null, lang === 'zh' ? '向导：一键生成 Skill -> Doc -> Check 联动规则链' : 'Wizard: Skill -> Doc -> Check Chain'),
      h('button', { class: 'btn btn-sm btn-ghost', onClick: () => actions.toggleChainWizard(false) }, icon('close', 13))
    ),
    h('div', { class: 'form-2col' },
      fld(lang === 'zh' ? '触发路径 / 目标' : 'Target Glob', h('input', { type: 'text', class: 'mono', list: 'dl-rule-targets', value: cw.target || 'src/**', onInput: (e) => { cw.target = e.target.value; } })),
      fld(lang === 'zh' ? '作用范围 (Scope)' : 'Scope', h('select', { value: cw.scope || 'workspace', onChange: (e) => { cw.scope = e.target.value; } }, ...selOpts([['workspace', lang === 'zh' ? '本项目' : 'Project'], ['global', lang === 'zh' ? '全局默认' : 'Global'], ['run', lang === 'zh' ? '仅当前会话' : 'Session']], cw.scope || 'workspace')))
    ),
    h('div', { class: 'grid-3' },
      fld(lang === 'zh' ? '1. 必载技能 (Skill)' : '1. Skill ID', h('input', { type: 'text', class: 'mono', list: 'dl-skills', value: cw.skillId || '', placeholder: 'e.g. strict-impl', onInput: (e) => { cw.skillId = e.target.value; } })),
      fld(lang === 'zh' ? '2. 编辑前必读 (before_edit)' : '2. Doc (before_edit)', h('input', { type: 'text', class: 'mono', list: 'dl-docs', value: cw.docPath || '', placeholder: 'docs/TDD.md', onInput: (e) => { cw.docPath = e.target.value; } })),
      fld(lang === 'zh' ? '3. 合入前必过 (before_land)' : '3. Check (before_land)', h('input', { type: 'text', class: 'mono', list: 'dl-rule-reqs', value: cw.checkRef || '', placeholder: 'slot:test', onInput: (e) => { cw.checkRef = e.target.value; } }))
    ),
    h('div', { class: 'row-between' },
      fld(lang === 'zh' ? '链名称前缀（可选）' : 'Title Prefix (Optional)', h('input', { type: 'text', value: cw.titlePrefix || '', placeholder: lang === 'zh' ? '例如：核心模块发布链路' : 'Core Release Chain', onInput: (e) => { cw.titlePrefix = e.target.value; } })),
      h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.createChainRuleWizard(cw) }, lang === 'zh' ? '生成联动规则链' : 'Create Rule Chain')
    )
  );
}

function renderRuleEditor(r, state, actions) {
  const lang = state.lang, ed = state.ruleEditDraft || {};
  return h('div', { class: 'inline-editor', onClick: (e) => e.stopPropagation() },
    h('div', { class: 'form-2col' },
      fld(lang === 'zh' ? '规则标题' : 'Title', h('input', { type: 'text', value: ed.title || '', dataset: { focusKey: `rule-ed-title-${r.id}` }, onInput: (e) => actions.updateRuleEditDraft({ title: e.target.value }) })),
      fld(lang === 'zh' ? '匹配目标' : 'Target', h('input', { type: 'text', class: 'mono', list: 'dl-rule-targets', value: ed.target || '', onInput: (e) => actions.updateRuleEditDraft({ target: e.target.value }) }))
    ),
    h('div', { class: 'grid-3' },
      fld(lang === 'zh' ? '前置要求' : 'Requirement', h('input', { type: 'text', list: 'dl-rule-reqs', value: ed.requirement || '', onInput: (e) => actions.updateRuleEditDraft({ requirement: e.target.value }) })),
      fld(lang === 'zh' ? '执行阶段 (Phase)' : 'Phase', h('select', { value: ed.phase || 'any', onChange: (e) => actions.updateRuleEditDraft({ phase: e.target.value }) }, ...selOpts(phaseItems(state), ed.phase || 'any'))),
      fld(lang === 'zh' ? '命中动作' : 'Outcome', h('select', { value: ed.outcome || 'deny', onChange: (e) => actions.updateRuleEditDraft({ outcome: e.target.value }) }, ...selOpts(outcomeItems(lang), ed.outcome || 'deny')))
    ),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.saveRuleEdit(r.id) }, lang === 'zh' ? '保存修改' : 'Save'),
      h('button', { class: 'btn btn-sm btn-ghost', onClick: () => actions.cancelEditRule() }, lang === 'zh' ? '取消' : 'Cancel')
    )
  );
}

function renderRuleCreator(state, actions) {
  const lang = state.lang, d = state.ruleDraft, kMeta = RULE_KINDS.find((k) => k.id === d.kind) || RULE_KINDS[0];
  const needsReq = d.kind !== 'forbid_target';
  return h('div', { class: 'card-soft stack' },
    h('div', { class: 'row-between' }, h('strong', null, lang === 'zh' ? '新建确定性规则' : 'New Deterministic Rule'), h('button', { class: 'btn btn-sm btn-ghost', onClick: () => actions.toggleRuleCreator(false) }, icon('close', 13))),
    h('div', { class: 'grid-3' },
      fld(lang === 'zh' ? '规则类型' : 'Kind', h('select', { value: d.kind, onChange: (e) => actions.updateRuleDraft({ kind: e.target.value }) }, ...RULE_KINDS.map((k) => h('option', { value: k.id, selected: d.kind === k.id }, lang === 'en' ? k.en : k.zh)))),
      fld(lang === 'zh' ? '执行阶段 (Phase)' : 'Phase', h('select', { value: d.phase || 'any', onChange: (e) => actions.updateRuleDraft({ phase: e.target.value }) }, ...selOpts(phaseItems(state), d.phase || 'any'))),
      fld(lang === 'zh' ? '作用范围' : 'Scope', h('select', { value: d.scope, onChange: (e) => actions.updateRuleDraft({ scope: e.target.value }) }, ...selOpts([['workspace', lang === 'zh' ? '本项目' : 'Project'], ['global', lang === 'zh' ? '全局' : 'Global'], ['run', lang === 'zh' ? '仅本次' : 'Run']], d.scope)))
    ),
    h('div', { class: 'form-2col' },
      fld(lang === 'zh' ? '规则标题' : 'Title', h('input', { type: 'text', value: d.title, dataset: { focusKey: 'rule-title' }, placeholder: lang === 'en' ? kMeta.en : kMeta.zh, onInput: (e) => actions.updateRuleDraft({ title: e.target.value }, false) })),
      fld(lang === 'zh' ? '匹配目标' : 'Target', h('input', { type: 'text', class: 'mono', list: 'dl-rule-targets', value: d.matchTarget, dataset: { focusKey: 'rule-target' }, onInput: (e) => actions.updateRuleDraft({ matchTarget: e.target.value }, false) }))
    ),
    h('div', { class: 'form-2col' },
      needsReq
        ? fld(lang === 'en' ? kMeta.reqLabelEn : kMeta.reqLabelZh, h('input', { type: 'text', list: d.kind === 'require_skill' ? 'dl-skills' : d.kind === 'require_read' ? 'dl-docs' : 'dl-rule-reqs', value: d.requirement, dataset: { focusKey: 'rule-req' }, onInput: (e) => actions.updateRuleDraft({ requirement: e.target.value }, false) }))
        : fld(lang === 'zh' ? '要求参数' : 'Requirement', h('span', { class: 'muted' }, lang === 'zh' ? 'forbid_target 直接禁止触碰目标' : 'Blocks target directly')),
      fld(lang === 'zh' ? '命中动作' : 'Outcome', h('select', { value: d.outcome, onChange: (e) => actions.updateRuleDraft({ outcome: e.target.value }) }, ...selOpts(outcomeItems(lang), d.outcome)))
    ),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.createRule() }, lang === 'zh' ? '保存规则' : 'Create Rule'),
      h('button', { class: 'btn btn-sm btn-ghost', onClick: () => actions.toggleRuleCreator(false) }, lang === 'zh' ? '取消' : 'Cancel')
    )
  );
}

export function renderRulesView(state, actions) {
  const lang = state.lang, rules = state.rules || [], f = state.dryrunForm, dryRes = state.dryrunResult;
  const groups = [['global', lang === 'zh' ? '全局规则 (Global)' : 'Global Rules'], ['workspace', lang === 'zh' ? '当前项目规则 (Workspace)' : 'Workspace Rules'], ['run', lang === 'zh' ? '当前会话规则 (Session)' : 'Session Rules']];

  const rulesCol = h('section', { class: 'module-card' },
    renderDatalists(state),
    h('div', { class: 'module-head' },
      h('div', { class: 'row' }, h('h1', { class: 'module-title' }, lang === 'zh' ? '规则引擎与链路向导' : 'Rules & Chain Wizard'), h('span', { class: 'pill' }, String(rules.length))),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-sm', onClick: () => actions.toggleChainWizard(!state.chainWizardOpen) }, lang === 'zh' ? 'Skill->Doc->Check 向导' : 'Chain Wizard'),
        h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.toggleRuleCreator(!state.creatingRule) }, icon('plus', 12), lang === 'zh' ? '新建规则' : 'New Rule')
      )
    ),
    h('div', { class: 'row' }, ...RULE_PRESETS.map((pr) => h('button', { class: 'preset-chip', onClick: () => actions.applyRulePreset(pr) }, lang === 'en' ? pr.labelEn : pr.labelZh))),
    state.chainWizardOpen ? renderChainWizard(state, actions) : null,
    state.creatingRule ? renderRuleCreator(state, actions) : null,
    rules.length === 0 ? h('div', { class: 'empty-box' }, lang === 'zh' ? '暂无自定义规则，可使用上方预设或向导快速创建。' : 'No rules yet.')
      : h('div', { class: 'stack' }, ...groups.map(([sc, lbl]) => {
        const list = rules.filter((r) => (r.scope || 'workspace') === sc);
        if (list.length === 0) return null;
        return h('div', { class: 'stack' },
          h('div', { class: 'row-between' }, h('strong', { class: 'sub-title' }, lbl), h('span', { class: 'pill' }, String(list.length))),
          ...list.map((r) => {
            const isEdit = state.editingRuleId === r.id, sent = formatRuleSentence(r, lang);
            return h('div', { class: ['rule-row', isEdit ? 'editing' : '', r.enabled === false ? 'disabled' : ''].filter(Boolean).join(' ') },
              h('div', { class: 'rule-head', onClick: () => actions.startEditRule(r) },
                h('div', { class: 'row' },
                  h('h3', { class: 'sub-title' }, r.title || resolveMeta(r.kind, lang).title),
                  h('span', { class: 'pill' }, scopeLabel(r.scope, lang)),
                  h('span', { class: 'inline-token' }, resolveMeta(`phase:${r.phase || 'any'}`, lang).title),
                  r.guarantee ? statusPill(r.guarantee === 'hard' ? 'passed' : 'warn', lang) : null
                ),
                h('div', { class: 'row', onClick: (e) => e.stopPropagation() },
                  h('button', { class: r.enabled !== false ? 'switch-btn on' : 'switch-btn', role: 'switch', 'aria-checked': String(r.enabled !== false), 'aria-label': r.title || r.kind, onClick: () => actions.toggleRule(r) }, h('span', { class: 'switch-knob' })),
                  h('button', { class: 'icon-btn', title: lang === 'zh' ? '删除规则' : 'Delete rule', onClick: () => actions.deleteRule(r.id) }, icon('trash', 13))
                )
              ),
              h('div', { class: 'rule-sentence', onClick: () => actions.startEditRule(r) },
                h('span', null, lang === 'zh' ? '当' : 'When'), h('span', { class: 'inline-token' }, sent.cond),
                h('span', null, lang === 'zh' ? '，先' : ', First'), h('span', { class: 'inline-token' }, sent.req),
                h('span', null, lang === 'zh' ? '，否则' : ', Else'), h('span', { class: 'inline-token' }, sent.act)
              ),
              isEdit ? renderRuleEditor(r, state, actions) : null
            );
          })
        );
      }).filter(Boolean))
  );

  const simCol = h('section', { class: 'module-card' },
    h('div', { class: 'module-head' },
      h('h2', { class: 'module-title' }, lang === 'zh' ? '试跑判定 (Dry-Run)' : 'Dry-Run Simulator'),
      h('div', { class: 'row' }, ...['src/billing/refund.js', 'docs/TDD.md', '.env.local'].map((p) => h('button', { class: 'preset-chip', onClick: () => { actions.updateDryrunForm({ targetPath: p }, false); actions.runDryrun(); } }, p)))
    ),
    h('div', { class: 'form-2col' },
      fld(lang === 'zh' ? '模拟动作' : 'Action', h('select', { value: f.actionId, onChange: (e) => actions.updateDryrunForm({ actionId: e.target.value }) }, ...['edit_impl', 'pf.workspace.edit', 'pf.verify.run', 'pf.git.land', 'edit'].map((a) => h('option', { value: a, selected: f.actionId === a }, a)))),
      fld(lang === 'zh' ? '模拟车道 (Lane)' : 'Lane', h('select', { value: f.lane || '', onChange: (e) => actions.updateDryrunForm({ lane: e.target.value }) }, ...selOpts([['', lang === 'zh' ? '当前流程默认' : 'Current Default'], ['draft', 'draft'], ['integrate', 'integrate']], f.lane || '')))
    ),
    h('div', { class: 'form-2col' },
      fld(lang === 'zh' ? '目标路径' : 'Target Paths', h('input', { type: 'text', class: 'mono', list: 'dl-paths', value: f.targetPath, dataset: { focusKey: 'dry-target' }, onInput: (e) => actions.updateDryrunForm({ targetPath: e.target.value }, false) })),
      fld(lang === 'zh' ? '改动文件数' : 'Files', h('input', { type: 'number', value: String(f.changedFiles), min: '0', onInput: (e) => actions.updateDryrunForm({ changedFiles: Number(e.target.value) || 0 }, false) }))
    ),
    fld(lang === 'zh' ? '激活技能' : 'Active Skills', h('input', { type: 'text', class: 'mono', list: 'dl-skills', value: f.activeSkills || '', placeholder: 'dev-explore, dev-edit', dataset: { focusKey: 'dry-skills' }, onInput: (e) => actions.updateDryrunForm({ activeSkills: e.target.value }, false) })),
    h('div', { class: 'form-2col' },
      fld(lang === 'zh' ? '模拟已读文档' : 'Mock Read Docs', h('input', { type: 'text', value: (f.mockReadDocs || []).join(', '), dataset: { focusKey: 'dry-docs' }, onInput: (e) => actions.updateDryrunForm({ mockReadDocs: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }, false) })),
      fld(lang === 'zh' ? '模拟已过检查' : 'Mock Passed Checks', h('input', { type: 'text', value: (f.mockChecks || []).join(', '), dataset: { focusKey: 'dry-checks' }, onInput: (e) => actions.updateDryrunForm({ mockChecks: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }, false) }))
    ),
    h('div', { class: 'row-between' },
      h('label', { class: 'row muted' }, h('input', { type: 'checkbox', checked: f.useDraftSpec !== false, onChange: (e) => actions.updateDryrunForm({ useDraftSpec: e.target.checked }) }), lang === 'zh' ? '叠加当前流程草稿' : 'Include Draft Flow'),
      h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.runDryrun() }, icon('dryrun', 13), lang === 'zh' ? '运行判定' : 'Run Explain')
    ),
    dryRes ? h('div', { class: 'stack' },
      h('div', { class: 'row-between' }, h('strong', null, dryRes.headline), statusPill(dryRes.verdict, lang)),
      ...(dryRes.ruleTrace || []).map((t) => h('div', { class: 'ledger-row' }, h('div', null, h('strong', null, t.title || resolveMeta(t.kind, lang).title), h('div', { class: 'muted' }, t.message)), statusPill(t.status || (t.passed ? 'passed' : 'blocked'), lang))),
      ...(dryRes.pushedSkills || []).map((s) => h('div', { class: 'ledger-row' }, h('span', null, `Skill: ${s.skillId}`), statusPill(s.deliveryStatus, lang))),
      ...(dryRes.pushedDocs || []).map((d) => h('div', { class: 'ledger-row' }, h('span', null, `Doc: ${d.docPath}`), statusPill(d.deliveryStatus, lang)))
    ) : null
  );

  return h('div', { class: 'grid-rules' }, rulesCol, simCol);
}
