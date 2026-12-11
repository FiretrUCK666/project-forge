// View 4: Rules & Building-Block Studio (#studio) — 4 Sub-tabs: Rules, Skills & Docs, Scripts & MCP, Loop Orchestration.

import { h, icon } from '../core/dom.js';
import { displayItem, resolveMeta, scopeLabel } from '../core/display.js';
import { RULE_KINDS } from '../core/i18n.js';
import { renderProposalCard } from '../components/drawer.js';

function field(label, control) { return h('label', { class: 'field' }, label, control); }

function renderRulesTab(state, actions) {
  const lang = state.lang;
  const f = state.ruleDraft;
  const kindInfo = RULE_KINDS.find((k) => k.id === f.kind) || RULE_KINDS[0];
  const pendingProposals = (state.proposals || []).filter((p) => !p.status || p.status === 'draft' || p.status === 'pending');
  const rules = state.rules || [];

  return h('div', { class: 'stack' },
    pendingProposals.length > 0 ? h('div', { class: 'stack' },
      h('h3', { class: 'section-title' }, lang === 'zh' ? '待你确认的草拟提案' : 'Draft Proposals'),
      ...pendingProposals.map((p) => renderProposalCard(p, state, actions))
    ) : null,
    h('div', { class: 'card-soft stack' },
      h('div', { class: 'row-between' },
        h('strong', null, lang === 'zh' ? '七句型规则生成器（零正则、零手写 JSON）' : '7-Sentence Rule Builder'),
        h('span', { class: 'muted' }, lang === 'en' ? kindInfo.descEn : kindInfo.descZh)
      ),
      h('div', { class: 'sentence-grid' },
        field(lang === 'zh' ? '1. 如果碰到（路径或动作）' : '1. If touching', h('input', { type: 'text', value: f.matchTarget, placeholder: 'src/billing/* 或 pf.git.land', onInput: (e) => actions.updateRuleDraft({ matchTarget: e.target.value }, false) })),
        field(lang === 'zh' ? '2. 规则类型（7 大白话句型）' : '2. Rule Kind', h('select', { value: f.kind, onChange: (e) => actions.updateRuleDraft({ kind: e.target.value }) }, ...RULE_KINDS.map((rk) => h('option', { value: rk.id, selected: rk.id === f.kind }, lang === 'en' ? rk.en : rk.zh)))),
        field(lang === 'en' ? kindInfo.reqLabelEn : kindInfo.reqLabelZh, h('input', { type: 'text', value: f.requirement, placeholder: 'docs/TDD.md / npm test / 3', onInput: (e) => actions.updateRuleDraft({ requirement: e.target.value }, false) })),
        field(lang === 'zh' ? '4. 生效范围' : '4. Scope', h('select', { value: f.scope, onChange: (e) => actions.updateRuleDraft({ scope: e.target.value }, false) }, ...['run', 'workspace', 'global'].map((sc) => h('option', { value: sc, selected: f.scope === sc }, scopeLabel(sc, lang))))),
        field(lang === 'zh' ? '5. 触发结果' : '5. Outcome', h('select', { value: f.outcome, onChange: (e) => actions.updateRuleDraft({ outcome: e.target.value }, false) },
          h('option', { value: 'deny', selected: f.outcome === 'deny' }, lang === 'zh' ? '阻断并拦截' : 'Deny / Block'),
          h('option', { value: 'require_approval', selected: f.outcome === 'require_approval' }, lang === 'zh' ? '暂停问人类' : 'Pause for Human'),
          h('option', { value: 'warn', selected: f.outcome === 'warn' }, lang === 'zh' ? '温和提醒并记账' : 'Warn & Log')
        )),
        field(lang === 'zh' ? '6. 人话说明（让 AI 和人都一眼看懂）' : '6. Plain Title / Note', h('input', { type: 'text', value: f.title, placeholder: lang === 'zh' ? '改账单代码前必须先读设计文档' : 'Read TDD before billing edits', onInput: (e) => actions.updateRuleDraft({ title: e.target.value }, false) }))
      ),
      h('div', { class: 'row-between' },
        h('span', { class: 'muted' }, lang === 'zh' ? '保存后会校验路径与命令，绝不悄悄放空。' : 'Targets validated on save.'),
        h('button', { class: 'btn btn-primary', onClick: () => actions.createRule() }, icon('plus', 14), lang === 'zh' ? '添加规则' : 'Add Rule')
      )
    ),
    h('h3', { class: 'section-title' }, `${lang === 'zh' ? '已生效规则' : 'Active Rules'} (${rules.length})`),
    rules.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '还没有自定义规则。用上方生成器 10 秒加一条，或在聊天里让 AI 草拟。' : 'No custom rules yet.')
      : h('div', { class: 'stack' }, ...rules.map((r) => {
        const isHard = r.outcome === 'deny' || r.outcome === 'require_approval';
        const matchVal = r.target || r.matchTarget || '*';
        return displayItem({
          id: r.kind || r.id, title: r.title || resolveMeta(r.kind, lang).title,
          description: r.description || r.sourceQuote || `${matchVal} -> ${r.requirement || ''}`,
          scope: r.scope || 'workspace', grade: r.enforcementGrade || (isHard ? 'hook_enforced' : 'advisory'),
          status: r.enabled === false ? 'pending' : (isHard ? 'blocked' : 'warn'),
          extraTags: [
            h('span', { class: isHard ? 'pill pill-accent' : 'pill pill-warn' }, isHard ? (lang === 'zh' ? '硬拦截' : 'Hard Block') : (lang === 'zh' ? '推送提醒' : 'Advisory')),
            matchVal ? h('span', { class: 'bind-tag' }, `${lang === 'zh' ? '匹配' : 'Match'}: ${matchVal}`) : null,
          ].filter(Boolean),
        }, {
          lang,
          footer: h('div', { class: 'row', style: { marginTop: '6px' } },
            h('button', { class: 'btn btn-sm', onClick: () => actions.toggleRule(r) }, r.enabled === false ? (lang === 'zh' ? '重新启用' : 'Enable') : (lang === 'zh' ? '暂时停用' : 'Disable')),
            h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.deleteRule(r.id) }, lang === 'zh' ? '删除' : 'Delete')
          ),
        });
      }))
  );
}

function renderSkillsDocsTab(state, actions) {
  const lang = state.lang;
  const f = state.importDraft;
  const regAssets = (state.assets || []).filter((a) => !a.kind || a.kind === 'skill' || a.kind === 'doc');
  const combined = [...regAssets, ...(state.studioAssets?.skills || []).filter((s) => !regAssets.some((a) => a.id === s.id)).map((s) => ({ id: s.id, kind: 'skill', title: s.id, path: s.path, trustLevel: s.trustLevel }))];

  return h('div', { class: 'stack' },
    h('div', { class: 'card-soft stack' },
      h('strong', null, lang === 'zh' ? '+ 接入技能文件夹 / 必读文档（显式登记，绝不后台偷扫）' : '+ Register Skill Folder / Required Doc'),
      h('div', { class: 'sentence-grid' },
        field(lang === 'zh' ? '资产类型' : 'Kind', h('select', { value: f.kind, onChange: (e) => actions.updateImportDraft({ kind: e.target.value }, false) },
          h('option', { value: 'skill', selected: f.kind === 'skill' }, lang === 'zh' ? '技能文件夹（含 SKILL.md）' : 'Skill Folder (SKILL.md)'),
          h('option', { value: 'doc', selected: f.kind === 'doc' }, lang === 'zh' ? '项目必读文档（Markdown）' : 'Required Document')
        )),
        field(lang === 'zh' ? '中文名称' : 'Title', h('input', { type: 'text', value: f.title, placeholder: lang === 'zh' ? '如：改码门禁技能 / 设计文档' : 'e.g. Architecture Spec', onInput: (e) => actions.updateImportDraft({ title: e.target.value }, false) })),
        field(lang === 'zh' ? '文件或文件夹路径' : 'Path', h('input', { type: 'text', value: f.path, placeholder: 'docs/TDD.md 或 .agents/skills/dev-edit', onInput: (e) => actions.updateImportDraft({ path: e.target.value }, false) }))
      ),
      h('div', { class: 'row' }, h('button', { class: 'btn btn-primary', onClick: () => actions.importAsset({ kind: f.kind, title: f.title, path: f.path }) }, icon('plus', 14), lang === 'zh' ? '显式接入' : 'Register Asset'))
    ),
    combined.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '尚未接入技能或必读文档。请通过上方表单手动添加。' : 'No skills or documents registered yet.')
      : h('div', { class: 'stack' }, ...combined.map((item) => displayItem({
        id: item.id, title: item.title || item.id, doc: item.path || item.target,
        description: item.description || (item.kind === 'doc' ? (lang === 'zh' ? '已登记必读文档，可供规则引用与主动推送。' : 'Registered required document.') : (lang === 'zh' ? '已显式登记的本地技能。' : 'Explicitly registered local skill.')),
        status: item.probeOk === false ? 'failed' : item.trustLevel === 'verified' ? 'verified' : 'active',
      }, {
        lang,
        footer: h('div', { class: 'row', style: { marginTop: '6px' } },
          h('button', { class: 'btn btn-sm', onClick: () => actions.probeAsset(item.id) }, lang === 'zh' ? '测试连通' : 'Test Connection'),
          h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.deleteAsset('skill', item.id) }, lang === 'zh' ? '删除' : 'Delete')
        ),
      })))
  );
}

function renderToolsMcpTab(state, actions) {
  const lang = state.lang;
  const f = state.mcpDraft;
  const regTools = (state.assets || []).filter((a) => a.kind === 'script' || a.kind === 'mcp');
  const allowlist = state.studioAssets?.mcpAllowlist || [];
  const caps = state.studioAssets?.tools || [];

  return h('div', { class: 'stack' },
    h('div', { class: 'card-soft stack' },
      h('strong', null, lang === 'zh' ? '+ 接入检查脚本 / 本地 MCP 工具' : '+ Register Script / Local MCP'),
      h('div', { class: 'sentence-grid' },
        field(lang === 'zh' ? '类型' : 'Kind', h('select', { value: f.kind, onChange: (e) => actions.updateMcpDraft({ kind: e.target.value }, false) },
          h('option', { value: 'script', selected: f.kind === 'script' }, lang === 'zh' ? '仓库检查脚本（如 npm test）' : 'Verification Script'),
          h('option', { value: 'mcp', selected: f.kind === 'mcp' }, lang === 'zh' ? '本地 MCP 服务' : 'Local MCP Server')
        )),
        field(lang === 'zh' ? '标识名称' : 'ID / Name', h('input', { type: 'text', value: f.id, placeholder: 'test-unit 或 local-db-mcp', onInput: (e) => actions.updateMcpDraft({ id: e.target.value }, false) })),
        field(lang === 'zh' ? '启动或执行命令' : 'Command', h('input', { type: 'text', value: f.command, placeholder: 'npm test 或 node server.mjs', onInput: (e) => actions.updateMcpDraft({ command: e.target.value }, false) }))
      ),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-primary', onClick: () => actions.importAsset({ kind: f.kind, id: f.id, title: f.id, command: f.command }) }, icon('plus', 14), lang === 'zh' ? '接入登记' : 'Register'),
        h('button', { class: 'btn', onClick: () => actions.allowMcp(f.id, f.command) }, lang === 'zh' ? '加入人工信任白名单（需人确认）' : 'Add to Human-Trusted Allowlist')
      )
    ),
    regTools.length > 0 ? h('div', { class: 'stack' },
      h('h3', { class: 'section-title' }, lang === 'zh' ? '已接入脚本与 MCP' : 'Registered Scripts & MCP'),
      ...regTools.map((t) => displayItem({ id: t.id, title: t.title || t.id, command: t.command || t.target || t.path, status: t.probeOk === false ? 'failed' : 'active' }, {
        lang,
        footer: h('div', { class: 'row', style: { marginTop: '6px' } },
          h('button', { class: 'btn btn-sm', onClick: () => actions.probeAsset(t.id) }, lang === 'zh' ? '测试连通' : 'Probe'),
          h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.deleteAsset(t.kind || 'tool', t.id) }, lang === 'zh' ? '删除' : 'Delete')
        ),
      }))
    ) : null,
    h('h3', { class: 'section-title' }, `${lang === 'zh' ? '人工信任 MCP 白名单' : 'Human-Trusted MCP Allowlist'} (${allowlist.length})`),
    allowlist.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '白名单为空。任何外部 MCP 必须经人工确认后才会放行。' : 'Allowlist is empty.')
      : h('div', { class: 'stack' }, ...allowlist.map((m) => displayItem({ id: m.id, title: m.id, command: m.command, status: 'verified', description: `${lang === 'zh' ? '批准人：' : 'Approved by: '}${m.approvedBy || 'human'}` }, { lang }))),
    h('h3', { class: 'section-title' }, `${lang === 'zh' ? '内核内置确定性能力' : 'Built-in Kernel Capabilities'} (${caps.length})`),
    h('div', { class: 'stack' }, ...caps.map((c) => displayItem({ id: c.id, tool: c.id, status: 'verified', extraTags: [h('span', { class: 'pill' }, c.effect || 'read-only')] }, { lang })))
  );
}

function renderLoopsTab(state, actions) {
  const lang = state.lang;
  const loops = state.studioAssets?.loops || [];
  const preview = state.upstreamPreview;

  return h('div', { class: 'stack' },
    loops.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '暂无流程模板。' : 'No workflows available.')
      : loops.map((loop) => {
        const nodes = Object.entries(loop.spec?.nodes || {}).filter(([, n]) => n).sort((a, b) => (a[1].order || 0) - (b[1].order || 0));
        const loopMeta = resolveMeta(loop.id, lang);
        return h('div', { class: 'card-soft stack' },
          h('div', { class: 'row-between' },
            h('div', null, h('strong', null, loopMeta.title), ' ', h('span', { class: 'pill' }, loop.source === 'factory' ? (lang === 'zh' ? '出厂模板' : 'Factory') : (lang === 'zh' ? '自定义流程' : 'Custom')), h('div', { class: 'muted' }, loopMeta.desc)),
            h('span', { class: 'tech-id' }, loop.id)
          ),
          loop.upstreamChanged ? h('div', { class: 'banner banner-warn' },
            h('span', null, lang === 'zh' ? '官方默认模板已更新，可先并排对照再决定：' : 'Upstream default changed:'),
            h('div', { class: 'row' },
              h('button', { class: 'btn btn-sm', onClick: () => actions.upstreamAction(loop.id, 'inspect') }, lang === 'zh' ? '并排对比' : 'Compare'),
              h('button', { class: 'btn btn-sm', onClick: () => actions.upstreamAction(loop.id, 'keep_mine') }, lang === 'zh' ? '保留我的' : 'Keep mine'),
              h('button', { class: 'btn btn-sm btn-warn', onClick: () => actions.upstreamAction(loop.id, 'reset_factory') }, lang === 'zh' ? '恢复出厂' : 'Reset factory')
            )
          ) : null,
          ...nodes.map(([nid, node]) => {
            const askHuman = node.role === 'reviewer' || node.sandboxMode === 'external-oneway';
            return h('div', { class: 'id-card' },
              h('div', { class: 'row-between' },
                h('div', null, h('strong', null, resolveMeta(nid, lang).title), ' ', h('span', { class: 'bind-tag' }, `${lang === 'zh' ? '工具' : 'Tool'}: ${node.capabilityId || nid}`)),
                h('span', { class: 'tech-id' }, nid)
              ),
              h('div', { class: 'row', style: { marginTop: '4px' } },
                h('label', { class: 'check-row' },
                  h('input', { type: 'checkbox', checked: Number(node.maxRetries || 0) > 0, onChange: (e) => actions.patchLoopNode(loop.id, nid, { maxRetries: e.target.checked ? 3 : 0 }) }),
                  lang === 'zh' ? '做不对自动重来（最多 3 次）' : 'Auto-retry (max 3)'
                ),
                h('label', { class: 'row' },
                  h('span', { class: 'muted' }, lang === 'zh' ? '失败打回哪步：' : 'Reject to:'),
                  h('select', { value: node.rejectTo || '', onChange: (e) => actions.patchLoopNode(loop.id, nid, { rejectTo: e.target.value || null }) },
                    h('option', { value: '' }, lang === 'zh' ? '不打回' : 'None'),
                    ...nodes.filter(([other]) => other !== nid).map(([other]) => h('option', { value: other, selected: node.rejectTo === other }, resolveMeta(other, lang).title))
                  )
                ),
                h('span', { class: askHuman ? 'pill pill-warn' : 'pill' }, askHuman ? (lang === 'zh' ? '要不要人看一眼：需要' : 'Human eyes: Required') : (lang === 'zh' ? '要不要人看一眼：自动' : 'Human eyes: Auto'))
              )
            );
          }),
          h('div', { class: 'row' },
            loop.source !== 'factory' ? h('button', { class: 'btn btn-sm', onClick: () => actions.saveLoop(loop.id, loop.spec) }, lang === 'zh' ? '保存为 .loop.json' : 'Save .loop.json') : null,
            h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.deleteAsset('loop', loop.id) }, lang === 'zh' ? '删除流程' : 'Delete Loop')
          )
        );
      }),
    preview ? h('div', { class: 'card-soft stack' },
      h('div', { class: 'row-between' }, h('strong', null, `${lang === 'zh' ? '官方模板 vs 我的定制：' : 'Factory vs Override: '}${preview.id}`), h('button', { class: 'btn btn-sm', onClick: () => actions.clearUpstreamPreview() }, lang === 'zh' ? '收起对比' : 'Close')),
      h('div', { class: 'pre-pair' },
        h('div', null, h('strong', null, lang === 'zh' ? '官方最新默认' : 'Factory Default'), h('pre', null, preview.factoryText || '')),
        h('div', null, h('strong', null, lang === 'zh' ? '我当前的配置' : 'Your Current'), h('pre', null, preview.userText || ''))
      )
    ) : null
  );
}

export function renderStudioView(state, actions) {
  const lang = state.lang;
  const tab = state.studioTab || 'rules';
  const subBtn = (id, zh, en) => h('button', { class: tab === id ? 'subtab active' : 'subtab', onClick: () => actions.setStudioTab(id) }, lang === 'en' ? en : zh);
  const content = tab === 'skills' ? renderSkillsDocsTab(state, actions) : tab === 'tools' ? renderToolsMcpTab(state, actions) : tab === 'loops' ? renderLoopsTab(state, actions) : renderRulesTab(state, actions);

  return h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('div', null,
      h('h1', { class: 'page-title' }, lang === 'zh' ? '规则与积木工坊' : 'Rules & Studio'),
      h('p', { class: 'muted' }, lang === 'zh' ? '像拼句子一样给 AI 定规矩、手动接入技能文档或检查脚本、调整流程打回策略。' : 'Build rules, register skills/docs/scripts, and tune loop switches.')
    )),
    h('div', { class: 'subtabs' }, subBtn('rules', '规则中心', 'Rules'), subBtn('skills', '技能与文档', 'Skills & Docs'), subBtn('tools', '脚本与 MCP', 'Scripts & MCP'), subBtn('loops', '流程编排', 'Loops')),
    content
  );
}
