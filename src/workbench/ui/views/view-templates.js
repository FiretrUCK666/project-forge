// Workspace 3: Templates & Dynamic Check Slots (#templates) + Config Import/Export + Assets & MCP Allowlist.

import { h, icon } from '../core/dom.js';
import { resolveMeta } from '../core/display.js';

const SLOT_PRESETS = [
  { name: 'test', cmd: 'npm test' },
  { name: 'lint', cmd: 'npm run lint' },
  { name: 'build', cmd: 'npm run build' },
  { name: 'e2e', cmd: 'npx playwright test' },
  { name: 'typecheck', cmd: 'npx tsc --noEmit' },
];

export function renderTemplatesView(state, actions) {
  const lang = state.lang;
  const ws = (state.snapshot?.workspaces || []).find((w) => w.workspace_id === state.selectedWorkspaceId) || (state.snapshot?.workspaces || [])[0] || null;
  const tpls = state.templates || state.snapshot?.workflows || [];
  const cfg = state.wsConfigDraft || { slotsList: [] };
  const slotsList = Array.isArray(cfg.slotsList) ? cfg.slotsList : [];
  const assets = state.assets || [];
  const allowlist = state.studioAssets?.mcpAllowlist || [];
  const hw = state.snapshot?.hardwareStatus || {};
  const missingPresets = SLOT_PRESETS.filter((p) => !slotsList.some((s) => s.name === p.name));

  return h('div', { class: 'col-stack' },
    ws ? h('section', { class: 'module-card' },
      h('div', { class: 'module-head' },
        h('div', { class: 'row' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '检查槽位 (slot:*)' : 'Check Slots (slot:*)'), h('span', { class: 'pill' }, ws.name || ws.workspace_id)),
        h('span', { class: 'tech-id' }, ws.root_realpath || '')
      ),
      h('div', { class: 'form-2col' },
        h('label', { class: 'field' }, lang === 'zh' ? '默认流程模板' : 'Default Template',
          h('select', { value: cfg.workflowId || '', onChange: (e) => { cfg.workflowId = e.target.value; } },
            h('option', { value: '' }, lang === 'zh' ? '按车道默认' : 'Lane Default'),
            ...tpls.map((t) => h('option', { value: t.id, selected: cfg.workflowId === t.id }, resolveMeta(t.id, lang, { title: t.spec?.title }).title)))),
        h('label', { class: 'field' }, lang === 'zh' ? '默认车道' : 'Default Lane',
          h('select', { value: cfg.defaultLane || ws.default_lane || 'draft', onChange: (e) => { cfg.defaultLane = e.target.value; } },
            h('option', { value: 'draft', selected: (cfg.defaultLane || ws.default_lane) === 'draft' }, lang === 'zh' ? '草稿探索 (draft)' : 'draft'),
            h('option', { value: 'integrate', selected: (cfg.defaultLane || ws.default_lane) === 'integrate' }, lang === 'zh' ? '正式合入 (integrate)' : 'integrate')))
      ),
      slotsList.length === 0 ? h('div', { class: 'empty-box' }, lang === 'zh' ? '尚未配置检查槽位，可在下方新增任意自定义槽位。' : 'No slots configured yet.')
        : h('table', { class: 'slot-table' },
          h('thead', null, h('tr', null, h('th', { style: { width: '170px' } }, lang === 'zh' ? '槽位标识' : 'Slot'), h('th', null, lang === 'zh' ? '本地执行命令' : 'Command'), h('th', { style: { width: '44px' } }, ''))),
          h('tbody', null, ...slotsList.map((sl, idx) => h('tr', null,
            h('td', null, h('span', { class: 'slot-inline' }, `slot:${sl.name}`)),
            h('td', null, h('input', { type: 'text', class: 'mono', style: { width: '100%' }, value: sl.command, dataset: { focusKey: `slot-cmd-${sl.name}` }, placeholder: 'npm test / pytest', onInput: (e) => actions.updateSlotRow(idx, e.target.value) })),
            h('td', null, h('button', { class: 'icon-btn', title: lang === 'zh' ? '移除槽位' : 'Remove', onClick: () => actions.removeSlotRow(idx) }, icon('trash', 14)))
          )))
        ),
      h('div', { class: 'slot-add-row' },
        h('input', { type: 'text', class: 'mono', value: cfg.newSlotName || '', dataset: { focusKey: 'slot-new-name' }, placeholder: lang === 'zh' ? '槽位名（如 e2e）' : 'Slot name', onInput: (e) => { cfg.newSlotName = e.target.value; } }),
        h('input', { type: 'text', class: 'mono', value: cfg.newSlotCmd || '', dataset: { focusKey: 'slot-new-cmd' }, placeholder: lang === 'zh' ? '执行命令（如 npx playwright test）' : 'Command', onInput: (e) => { cfg.newSlotCmd = e.target.value; } }),
        h('button', { class: 'btn btn-sm', onClick: () => actions.addSlotRow() }, icon('plus', 13), lang === 'zh' ? '自定义槽位' : 'Add Slot')
      ),
      h('div', { class: 'row-between' },
        h('div', { class: 'row' }, ...missingPresets.map((p) => h('button', { class: 'preset-chip', onClick: () => actions.addSlotRow(p.name, p.cmd) }, `+ slot:${p.name}`))),
        h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.saveWorkspaceConfig(ws.workspace_id) }, lang === 'zh' ? '保存项目配置' : 'Save Workspace Config')
      )
    ) : h('section', { class: 'module-card' }, h('div', { class: 'empty-box' }, lang === 'zh' ? '请先在项目目录运行 pf attach' : 'Run pf attach first')),

    h('section', { class: 'module-card' },
      h('div', { class: 'module-head' },
        h('div', { class: 'row' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '跨项目模板库' : 'Template Library'), h('span', { class: 'pill' }, String(tpls.length))),
        h('button', { class: 'btn btn-sm', onClick: () => actions.navigate('builder') }, icon('plus', 13), lang === 'zh' ? '去编排新建' : 'New in Builder')
      ),
      h('div', { class: 'grid-3' }, ...tpls.map((t) => {
        const meta = resolveMeta(t.id, lang, { title: t.spec?.title });
        const nodeList = Object.entries(t.spec?.nodes || {}).sort((a, b) => Number(a[1]?.order ?? 999) - Number(b[1]?.order ?? 999));
        return h('div', { class: 'tpl-card' },
          h('div', { class: 'row-between' }, h('h3', { class: 'sub-title' }, meta.title), h('span', { class: 'pill' }, t.source === 'factory' ? (lang === 'zh' ? '内置' : 'Built-in') : (lang === 'zh' ? '自定义' : 'Custom'))),
          h('div', { class: 'muted' }, `${nodeList.length} ${lang === 'zh' ? '步' : 'steps'} · ${t.spec?.lane === 'integrate' ? (lang === 'zh' ? '正式合入' : 'integrate') : (lang === 'zh' ? '草稿' : 'draft')}`),
          h('div', { class: 'muted' }, nodeList.slice(0, 4).map(([nid, n]) => resolveMeta(nid, lang, { title: n?.title }).title).join(' -> ')),
          h('div', { class: 'row' },
            ws ? h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.bindWorkspaceTemplate(ws.workspace_id, t.id) }, lang === 'zh' ? '设为当前项目' : 'Bind') : null,
            h('button', { class: 'btn btn-sm', onClick: () => { actions.loadTemplateIntoBuilder(t.id); actions.navigate('builder'); } }, lang === 'zh' ? '载入编排' : 'Edit'),
            t.source !== 'factory' ? h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.deleteTemplate(t.id) }, icon('trash', 12)) : null
          )
        );
      }))
    ),

    h('div', { class: 'grid-2' },
      h('aside', { class: 'module-card' },
        h('div', { class: 'module-head' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '配置导入 / 导出' : 'Config Import & Export'), h('span', { class: 'tech-id' }, 'pf export-config')),
        h('textarea', { value: state.importConfigText || '', dataset: { focusKey: 'tpl-import-json' }, placeholder: '{"schemaVersion":1,"workspace":{"workflowId":"integrate-feature","slots":{"test":"npm test"}},"rules":[]}', onInput: (e) => { state.importConfigText = e.target.value; } }),
        h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.importConfigText(state.importConfigText) }, lang === 'zh' ? '提交导入提案' : 'Submit Import Proposal')
      ),
      h('aside', { class: 'module-card' },
        h('div', { class: 'module-head' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '硬件密钥、受管资产与 MCP' : 'Hardware Auth, Assets & MCP'),
          h('button', { class: 'btn btn-sm', onClick: () => actions.registerHardwareKey() }, hw.webauthnRegistered ? (lang === 'zh' ? '已注册硬件密钥' : 'Key Ready') : (lang === 'zh' ? '注册硬件密钥' : 'Register Key'))),
        h('div', { class: 'row' },
          h('input', { type: 'text', style: { flex: '1' }, value: state.mcpDraft.id, dataset: { focusKey: 'mcp-id' }, placeholder: 'MCP ID', onInput: (e) => actions.updateMcpDraft({ id: e.target.value }, false) }),
          h('input', { type: 'text', style: { flex: '1.4' }, value: state.mcpDraft.command, dataset: { focusKey: 'mcp-cmd' }, placeholder: 'Command', onInput: (e) => actions.updateMcpDraft({ command: e.target.value }, false) }),
          h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.allowMcp(state.mcpDraft.id, state.mcpDraft.command) }, lang === 'zh' ? '加入白名单' : 'Allow MCP')
        ),
        allowlist.length > 0 ? h('div', { class: 'row' }, ...allowlist.map((m) => h('span', { class: 'inline-token' }, `MCP: ${m.id}`))) : null,
        assets.length > 0 ? h('div', { class: 'stack' }, ...assets.map((a) => h('div', { class: 'ledger-row' },
          h('span', null, `${a.kind}: ${a.title}`),
          h('div', { class: 'row' }, h('button', { class: 'btn btn-sm', onClick: () => actions.probeAsset(a.assetId) }, lang === 'zh' ? '探测' : 'Probe'), h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.deleteAsset(a.kind, a.assetId) }, icon('trash', 12)))
        ))) : h('div', { class: 'empty-box' }, lang === 'zh' ? '暂无额外受管资产' : 'No explicit assets')
      )
    )
  );
}
