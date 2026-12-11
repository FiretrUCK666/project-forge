// View 3: Dry-Run Simulator (#dryrun) — Safe Simulation, Rule-by-Rule Trace, Before->After Impact, and Find a Way.

import { h, icon } from '../core/dom.js';
import { displayItem, gradePill, resolveMeta, statusPill } from '../core/display.js';

const DRYRUN_ACTIONS = [
  { id: 'edit_impl', tool: 'pf.workspace.edit', defaultPath: 'src/billing/refund.js' },
  { id: 'hygiene_and_secret_gate', tool: 'pf.verify.hygiene_and_secrets', defaultPath: '.env.local' },
  { id: 'verify_code', tool: 'pf.verify.run', defaultPath: 'src/kernel/store.mjs' },
  { id: 'human_or_review_gate', tool: 'pf.review.gate', defaultPath: 'src/kernel/policy.mjs' },
  { id: 'land_integrate', tool: 'pf.git.land', defaultPath: 'src/workbench/server.mjs' },
];

export function renderDryrunView(state, actions) {
  const lang = state.lang;
  const form = state.dryrunForm;
  const res = state.dryrunResult;
  const plan = state.planResult;
  const toggleArr = (arr, item) => (arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item]);

  const leftList = h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', { class: 'section-title' }, lang === 'zh' ? '选择要模拟的动作' : 'Choose Action')),
    h('div', { class: 'stack' }, ...DRYRUN_ACTIONS.map((act) => displayItem({ id: act.id, tool: act.tool }, {
      lang, clickable: true, selected: form.actionId === act.id,
      onClick: () => actions.updateDryrunForm({ actionId: act.id, targetPath: act.defaultPath }),
    })))
  );

  const paramForm = h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('div', null,
      h('h1', { class: 'page-title' }, lang === 'zh' ? '先试跑看看（只模拟，绝不改文件）' : 'Dry-Run Simulator (Read-Only)'),
      h('p', { class: 'muted' }, lang === 'zh' ? '填写假设条件，提前查看每条规则如何判定、为何拦截及合规路径。' : 'Safely simulate edits and inspect every rule verdict.')
    )),
    h('div', { class: 'sentence-grid' },
      h('label', { class: 'field' }, lang === 'zh' ? '假设要触碰的文件路径' : 'Target File Path',
        h('input', { type: 'text', value: form.targetPath, placeholder: 'src/billing/refund.js', onInput: (e) => actions.updateDryrunForm({ targetPath: e.target.value }, false) })),
      h('label', { class: 'field' }, lang === 'zh' ? '假设本次改动文件数' : 'Changed Files Count',
        h('input', { type: 'number', min: '1', value: String(form.changedFiles), onInput: (e) => actions.updateDryrunForm({ changedFiles: Math.max(1, Number(e.target.value) || 1) }, false) }))
    ),
    h('div', { class: 'stack', style: { marginTop: '12px' } },
      h('div', { class: 'muted' }, lang === 'zh' ? '假设 AI 已经读过的文档：' : 'Mock documents already read:'),
      h('div', { class: 'row' }, ...['docs/TDD.md', 'AGENTS.md', 'README.md'].map((doc) => h('label', { class: 'check-row' },
        h('input', { type: 'checkbox', checked: form.mockReadDocs.includes(doc), onChange: () => actions.updateDryrunForm({ mockReadDocs: toggleArr(form.mockReadDocs, doc) }) }), doc))),
      h('div', { class: 'muted' }, lang === 'zh' ? '假设已经通过的检查：' : 'Mock checks already passed:'),
      h('div', { class: 'row' }, ...['pf.verify.hygiene_and_secrets', 'pf.verify.run', 'pf.review.gate'].map((chk) => h('label', { class: 'check-row' },
        h('input', { type: 'checkbox', checked: form.mockChecks.includes(chk), onChange: () => actions.updateDryrunForm({ mockChecks: toggleArr(form.mockChecks, chk) }) }), resolveMeta(chk, lang).title)))
    ),
    h('div', { class: 'row', style: { marginTop: '14px' } },
      h('button', { class: 'btn btn-primary', onClick: () => actions.runDryrun() }, icon('dryrun', 14), lang === 'zh' ? '先试跑看看（只模拟不改文件）' : 'Run Dry-Run'),
      h('button', { class: 'btn', onClick: () => actions.runFindWay() }, lang === 'zh' ? '给我一条能通过的路 (Find a way)' : 'Find a Way')
    )
  );

  let resultBlock = null;
  if (res) {
    const verdict = String(res.verdict || res.decision || (res.allowed ? 'allow' : 'blocked')).toLowerCase();
    const bannerCls = verdict === 'allow' || verdict === 'passed' ? 'banner banner-good' : verdict === 'warn' || verdict === 'require_approval' ? 'banner banner-warn' : 'banner banner-bad';
    const verdictText = verdict === 'allow' || verdict === 'passed'
      ? (lang === 'zh' ? '模拟结论：预计放行，所有适用规则均已满足。' : 'Verdict: Allowed.')
      : verdict === 'require_approval'
        ? (lang === 'zh' ? '模拟结论：会暂停并请你拍板，请查看下方逐条原因。' : 'Verdict: Requires Human Approval.')
        : (lang === 'zh' ? '模拟结论：会被规则拦截，请查看下方缺失条件或一键找路。' : 'Verdict: Blocked by active rules.');
    const ruleTraces = Array.isArray(res.ruleTrace) ? res.ruleTrace : Array.isArray(res.rules) ? res.rules : (res.invariants || []);
    const impacts = Array.isArray(res.impact) ? res.impact : [
      { field: lang === 'zh' ? '目标路径' : 'Target Path', before: lang === 'zh' ? '未修改' : 'Unchanged', after: `${form.targetPath} (${verdict === 'allow' ? (lang === 'zh' ? '允许变更' : 'Allowed') : (lang === 'zh' ? '保持拦截不动' : 'Protected')})` },
      { field: lang === 'zh' ? '任务状态' : 'Run Status', before: state.snapshot?.activeRun?.status || 'active', after: verdict === 'require_approval' ? 'awaiting_human' : verdict === 'allow' ? 'active' : 'blocked' },
    ];

    resultBlock = h('div', { class: 'card stack' },
      h('div', { class: bannerCls }, h('strong', null, verdictText), h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.runFindWay() }, lang === 'zh' ? '给我一条能通过的路' : 'Find a way')),
      h('h3', { class: 'section-title' }, lang === 'zh' ? '规则逐条核对' : 'Rule-by-Rule Trace'),
      ruleTraces.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '当前没有命中的额外阻断规则。' : 'No extra blocking rules matched.')
        : h('div', { class: 'stack' }, ...ruleTraces.map((rt) => {
          const st = rt.status || (rt.passed ? 'passed' : 'blocked');
          const dot = st === 'passed' || st === 'allow' ? 'good' : st === 'warn' || st === 'require_approval' ? 'warn' : 'bad';
          const rm = resolveMeta(rt.id || rt.ruleId || rt.kind, lang, { title: rt.title, desc: rt.reason || rt.message });
          return h('div', { class: 'card-soft stack' },
            h('div', { class: 'row-between' },
              h('div', { class: 'row' }, h('span', { class: `dot dot-${dot}` }), h('strong', null, rt.title || rm.title)),
              h('div', { class: 'row' }, rt.enforcementGrade ? gradePill(rt.enforcementGrade, lang) : null, statusPill(st, lang))
            ),
            h('div', { class: 'id-card-desc' }, rt.reason || rt.message || rm.desc),
            rt.sourceQuote ? h('div', { class: 'muted' }, `${lang === 'zh' ? '规则出处：' : 'Policy quote: '}“${rt.sourceQuote}”`) : null
          );
        })),
      h('h3', { class: 'section-title' }, lang === 'zh' ? '变更前 → 变更后影响对比' : 'Before -> After Impact'),
      h('table', { class: 'data-table' },
        h('thead', null, h('tr', null, h('th', null, lang === 'zh' ? '影响项' : 'Aspect'), h('th', null, lang === 'zh' ? '变更前' : 'Before'), h('th', null, lang === 'zh' ? '模拟变更后' : 'After'))),
        h('tbody', null, ...impacts.map((imp) => h('tr', null, h('td', null, h('strong', null, imp.field || imp.aspect || '')), h('td', null, String(imp.before ?? '')), h('td', null, String(imp.after ?? '')))))
      )
    );
  }

  const planBlock = plan ? h('div', { class: 'card stack' },
    h('h3', { class: 'section-title' }, lang === 'zh' ? '最短合规通过路径 (Find a way)' : 'Shortest Compliant Path'),
    (plan.steps || []).length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '当前已满足全部必需条件，可直接继续。' : 'All requirements satisfied.')
      : h('div', { class: 'stack' }, ...(plan.steps || []).map((step, i) => h('div', { class: 'card-soft row-between' },
        h('div', null, h('strong', null, `${i + 1}. ${step.action || resolveMeta(step.nodeId || step.capabilityId, lang).title}`), step.capabilityId ? h('div', { class: 'tech-id' }, `${lang === 'zh' ? '工具' : 'Tool'}: ${step.capabilityId}`) : null),
        h('span', { class: step.actor === 'human' ? 'pill pill-warn' : 'pill pill-accent' }, step.actor === 'human' ? (lang === 'zh' ? '需要你确认' : 'Human') : (lang === 'zh' ? 'AI 自动执行' : 'AI Step'))
      )))
  ) : null;

  return h('div', { class: 'grid-dryrun' }, leftList, h('div', { class: 'stack' }, paramForm, resultBlock, planBlock));
}
