// Workspace 3: Templates, Cross-Project Slots & .project-forge.json Import/Export (#templates).

import { h, icon } from '../core/dom.js';
import { resolveMeta } from '../core/display.js';

export function renderTemplatesView(state, actions) {
  const lang = state.lang;
  const ws = (state.snapshot?.workspaces || []).find((w) => w.workspace_id === state.selectedWorkspaceId) || (state.snapshot?.workspaces || [])[0] || null;
  const tpls = state.templates || state.snapshot?.workflows || [];
  const cfg = state.wsConfigDraft || {};
  const slots = cfg.slots || {};
  const assets = state.assets || [];
  const allowlist = state.studioAssets?.mcpAllowlist || [];
  const hw = state.snapshot?.hardwareStatus || {};

  return h('div', { class: 'stack' },
    ws ? h('div', { class: 'card stack' },
      h('div', { class: 'row-between' },
        h('div', null,
          h('h2', { class: 'section-title' }, lang === 'zh' ? `当前项目绑定与检查槽位 (${ws.name || ws.workspace_id})` : `Workspace Binding & Slots (${ws.name || ws.workspace_id})`),
          h('p', { class: 'muted' }, lang === 'zh' ? '把抽象槽位（slot:test/lint/build）映射到本仓库真实命令，同一套流程模板即可跨任意语言仓库复用。' : 'Map slot:test / slot:lint / slot:build to real commands in this repository.')
        ),
        h('span', { class: 'tech-id' }, ws.root_realpath || ws.workspace_id)
      ),
      h('div', { class: 'grid-3' },
        h('label', { class: 'field' }, lang === 'zh' ? '默认绑定模板 (workflowId)' : 'Default Template',
          h('select', { value: cfg.workflowId || '', onChange: (e) => { cfg.workflowId = e.target.value; } },
            h('option', { value: '' }, lang === 'zh' ? '按车道默认 (draft-quick / integrate-feature)' : 'Lane Default'),
            ...tpls.map((t) => h('option', { value: t.id, selected: cfg.workflowId === t.id }, `${t.id} (${t.source})`))
          )
        ),
        h('label', { class: 'field' }, lang === 'zh' ? '默认车道 (defaultLane)' : 'Default Lane',
          h('select', { value: cfg.defaultLane || ws.default_lane || 'draft', onChange: (e) => { cfg.defaultLane = e.target.value; } },
            h('option', { value: 'draft', selected: (cfg.defaultLane || ws.default_lane) === 'draft' }, 'draft'),
            h('option', { value: 'integrate', selected: (cfg.defaultLane || ws.default_lane) === 'integrate' }, 'integrate')
          )
        ),
        h('label', { class: 'field' }, 'slot:test',
          h('input', { type: 'text', value: slots.test || '', dataset: { focusKey: 'slot-test' }, placeholder: 'npm test / pytest / cargo test', onInput: (e) => { slots.test = e.target.value; } })
        ),
        h('label', { class: 'field' }, 'slot:lint',
          h('input', { type: 'text', value: slots.lint || '', dataset: { focusKey: 'slot-lint' }, placeholder: 'npm run lint', onInput: (e) => { slots.lint = e.target.value; } })
        ),
        h('label', { class: 'field' }, 'slot:build',
          h('input', { type: 'text', value: slots.build || '', dataset: { focusKey: 'slot-build' }, placeholder: 'npm run build', onInput: (e) => { slots.build = e.target.value; } })
        )
      ),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-primary', onClick: () => actions.saveWorkspaceConfig(ws.workspace_id, { workflowId: cfg.workflowId, defaultLane: cfg.defaultLane, slots }) }, lang === 'zh' ? '保存项目槽位与模板绑定' : 'Save Workspace Config')
      )
    ) : h('div', { class: 'empty-box' }, lang === 'zh' ? '尚未绑定项目目录，请先在项目下运行 pf attach。' : 'No attached workspace yet; run pf attach first.'),

    h('div', { class: 'card stack' },
      h('div', { class: 'row-between' },
        h('h2', { class: 'section-title' }, lang === 'zh' ? `跨项目模板库 (${tpls.length})` : `Template Library (${tpls.length})`),
        h('button', { class: 'btn btn-sm', onClick: () => { actions.setBuilderTab('flow'); actions.navigate('builder'); } }, icon('plus', 13), lang === 'zh' ? '去积木工坊新建模板' : 'New Template in Builder')
      ),
      h('div', { class: 'grid-3' }, ...tpls.map((t) => {
        const meta = resolveMeta(t.id, lang);
        const nodeCount = Object.keys(t.spec?.nodes || {}).length;
        return h('div', { class: 'id-card' },
          h('div', { class: 'row-between' },
            h('strong', null, meta.title),
            h('span', { class: t.source === 'factory' ? 'pill' : 'pill pill-accent' }, t.source)
          ),
          h('div', { class: 'id-card-desc' }, `${t.id} · ${nodeCount} ${lang === 'zh' ? '个步骤' : 'steps'} · ${t.spec?.lane || 'draft'}`),
          h('div', { class: 'row' },
            ws ? h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.saveWorkspaceConfig(ws.workspace_id, { workflowId: t.id, defaultLane: cfg.defaultLane, slots }) }, lang === 'zh' ? '设为当前项目' : 'Bind') : null,
            h('button', { class: 'btn btn-sm', onClick: () => { actions.loadTemplateIntoBuilder(t.id); actions.setBuilderTab('flow'); actions.navigate('builder'); } }, lang === 'zh' ? '载入编排' : 'Edit'),
            t.source !== 'factory' ? h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.deleteTemplate(t.id) }, icon('trash', 12)) : null
          )
        );
      }))
    ),

    h('div', { class: 'grid-2' },
      h('div', { class: 'card stack' },
        h('h2', { class: 'section-title' }, lang === 'zh' ? '.project-forge.json 安全导入 / 导出' : '.project-forge.json Import & Export'),
        h('p', { class: 'muted' }, lang === 'zh' ? '导入的配置默认作为待确认提案进入运行台审批箱，必须经过人类确认才生效。CLI 导出：pf export-config' : 'Imported configs queue a trust-confirmed draft proposal. CLI export: pf export-config'),
        h('textarea', {
          value: state.importConfigText || '',
          dataset: { focusKey: 'tpl-import-json' },
          placeholder: '{"schemaVersion":1,"workspace":{"workflowId":"integrate-feature","slots":{"test":"npm test"}},"rules":[]}',
          onInput: (e) => { state.importConfigText = e.target.value; },
        }),
        h('button', { class: 'btn btn-primary', onClick: () => actions.importConfigText(state.importConfigText) }, lang === 'zh' ? '提交导入提案（需人类确认）' : 'Submit Import Proposal')
      ),

      h('div', { class: 'card stack' },
        h('div', { class: 'row-between' },
          h('h2', { class: 'section-title' }, lang === 'zh' ? '信任工具、硬件密钥与 MCP 白名单' : 'Assets, Hardware Auth & MCP Allowlist'),
          h('button', { class: 'btn btn-sm', onClick: () => actions.registerHardwareKey() }, hw.webauthnRegistered ? (lang === 'zh' ? '已注册硬件密钥' : 'Key Registered') : (lang === 'zh' ? '注册硬件密钥' : 'Register Hardware Key'))
        ),
        h('div', { class: 'row' },
          h('input', { type: 'text', value: state.mcpDraft.id, dataset: { focusKey: 'mcp-id' }, placeholder: 'MCP ID', onInput: (e) => actions.updateMcpDraft({ id: e.target.value }, false) }),
          h('input', { type: 'text', value: state.mcpDraft.command, dataset: { focusKey: 'mcp-cmd' }, placeholder: 'Command', onInput: (e) => actions.updateMcpDraft({ command: e.target.value }, false) }),
          h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.allowMcp(state.mcpDraft.id, state.mcpDraft.command) }, lang === 'zh' ? '授权加入白名单' : 'Allow MCP')
        ),
        allowlist.length > 0 ? h('div', { class: 'row' }, ...allowlist.map((m) => h('span', { class: 'bind-tag' }, `MCP: ${m.id}`))) : null,
        assets.length > 0 ? h('div', { class: 'stack' }, ...assets.map((a) => h('div', { class: 'card-soft row-between' },
          h('span', null, `${a.kind}: ${a.title} (${a.target})`),
          h('div', { class: 'row' },
            h('button', { class: 'btn btn-sm', onClick: () => actions.probeAsset(a.assetId) }, lang === 'zh' ? '探测' : 'Probe'),
            h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.deleteAsset(a.kind, a.assetId) }, icon('trash', 12))
          )
        ))) : h('p', { class: 'muted' }, lang === 'zh' ? '当前项目尚未登记额外受管资产。' : 'No explicit assets registered yet.')
      )
    )
  );
}
