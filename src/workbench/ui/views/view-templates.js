// Workspace 3: Unified 4-Tab Asset Shelf + Template Library + Config Import (#templates / #assets).
import { fld, h, icon, selOpts } from '../core/dom.js';
import { resolveMeta } from '../core/display.js';
const SLOT_PRESETS = [
  { name: 'test', cmd: 'npm test' },
  { name: 'lint', cmd: 'npm run lint' },
  { name: 'build', cmd: 'npm run build' },
  { name: 'e2e', cmd: 'npx playwright test' },
  { name: 'typecheck', cmd: 'npx tsc --noEmit' },
];
const ASSET_TABS = [
  ['slots', '检查槽位', 'Check Slots'],
  ['skills', '技能库', 'Skills'],
  ['docs', '文档库', 'Docs'],
  ['mcp', 'MCP 与硬件密钥', 'MCP & Hardware'],
];

function renderAssetList(items, lang, actions, emptyMsg) {
  if (items.length === 0) return h('div', { class: 'empty-box' }, emptyMsg);
  return h('div', { class: 'stack' }, ...items.map((a) => {
    const fmName = a.metadata?.skillId || a.metadata?.name;
    const sha = a.metadata?.sha256 ? String(a.metadata.sha256).slice(0, 8) : '';
    const diskBadge = a.kind === 'skill' || a.kind === 'doc'
      ? h('span', { class: a.diskAvailable === false ? 'status-text tone-bad' : 'status-text tone-good' }, a.diskAvailable === false ? (lang === 'zh' ? '磁盘缺失' : 'Missing') : (lang === 'zh' ? '磁盘就绪' : 'On Disk'))
      : null;
    const sb = a.metadata?.scriptBindings;
    const scriptBadge = sb ? h('span', { class: sb.bindingsValid ? 'pill' : 'status-text tone-warn' }, sb.bindingsValid ? (lang === 'zh' ? '脚本绑定有效' : 'Scripts OK') : (lang === 'zh' ? '缺绑定脚本' : 'Missing Scripts')) : null;
    return h('div', { class: 'asset-card' },
      h('div', { class: 'stack', style: { gap: '3px', minWidth: '0' } },
        h('div', { class: 'row' }, h('strong', null, a.title), fmName && fmName !== a.title ? h('span', { class: 'inline-token' }, fmName) : null, sha ? h('span', { class: 'tech-id' }, `#${sha}`) : null, diskBadge, scriptBadge),
        h('div', { class: 'tech-id', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, a.metadata?.docPath || a.target)
      ),
      h('div', { class: 'row', style: { flexShrink: '0' } },
        h('button', { class: 'btn btn-sm', onClick: () => actions.probeAsset(a.assetId) }, lang === 'zh' ? '探测' : 'Probe'),
        h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.deleteAsset(a.kind, a.assetId) }, icon('trash', 12))
      )
    );
  }));
}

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
  const tab = state.assetTab || 'slots';
  const impDraft = state.assetImportDraft || {};
  let shelfBody;
  if (tab === 'slots') {
    shelfBody = !ws ? h('div', { class: 'empty-box' }, lang === 'zh' ? '请先在项目目录运行 pf attach' : 'Run pf attach first') : h('div', { class: 'stack' },
      h('div', { class: 'form-2col' },
        fld(lang === 'zh' ? '默认流程模板' : 'Default Template', h('select', { value: cfg.workflowId || '', onChange: (e) => { cfg.workflowId = e.target.value; actions.markWsConfigDirty(); } },
          h('option', { value: '' }, lang === 'zh' ? '按车道默认' : 'Lane Default'),
          ...tpls.map((t) => h('option', { value: t.id, selected: cfg.workflowId === t.id }, resolveMeta(t.id, lang, { title: t.spec?.title }).title)))),
        fld(lang === 'zh' ? '默认车道' : 'Default Lane', h('select', { value: cfg.defaultLane || ws.default_lane || 'draft', onChange: (e) => { cfg.defaultLane = e.target.value; actions.markWsConfigDirty(); } },
          ...selOpts([['draft', lang === 'zh' ? '草稿探索 (draft)' : 'draft'], ['integrate', lang === 'zh' ? '正式合入 (integrate)' : 'integrate']], cfg.defaultLane || ws.default_lane || 'draft')))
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
        h('input', { type: 'text', class: 'mono', value: cfg.newSlotName || '', dataset: { focusKey: 'slot-new-name' }, placeholder: lang === 'zh' ? '槽位名（如 e2e）' : 'Slot name', onInput: (e) => { cfg.newSlotName = e.target.value; actions.markWsConfigDirty(); } }),
        h('input', { type: 'text', class: 'mono', value: cfg.newSlotCmd || '', dataset: { focusKey: 'slot-new-cmd' }, placeholder: lang === 'zh' ? '执行命令（如 npx playwright test）' : 'Command', onInput: (e) => { cfg.newSlotCmd = e.target.value; actions.markWsConfigDirty(); } }),
        h('button', { class: 'btn btn-sm', onClick: () => actions.addSlotRow() }, icon('plus', 13), lang === 'zh' ? '自定义槽位' : 'Add Slot')
      ),
      h('div', { class: 'row-between' },
        h('div', { class: 'row' }, ...missingPresets.map((p) => h('button', { class: 'preset-chip', onClick: () => actions.addSlotRow(p.name, p.cmd) }, `+ slot:${p.name}`))),
        h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.saveWorkspaceConfig(ws.workspace_id) }, lang === 'zh' ? '保存项目配置' : 'Save Workspace Config')
      )
    );
  } else if (tab === 'skills') {
    const skillAssets = assets.filter((a) => a.kind === 'skill');
    const studioSkills = state.studioAssets?.skills || [];
    shelfBody = h('div', { class: 'stack' },
      h('div', { class: 'asset-add-row' },
        h('input', { type: 'text', class: 'mono', value: impDraft.skillPath || '', dataset: { focusKey: 'imp-skill-path' }, placeholder: lang === 'zh' ? '本地技能目录或父目录（如 kit/skills）' : 'Local skill dir or parent folder', onInput: (e) => { impDraft.skillPath = e.target.value; } }),
        h('select', { value: impDraft.skillScope || 'workspace', onChange: (e) => { impDraft.skillScope = e.target.value; } },
          ...selOpts([['workspace', lang === 'zh' ? '本项目' : 'Workspace'], ['global', lang === 'zh' ? '全局 PF_HOME' : 'Global']], impDraft.skillScope || 'workspace')),
        h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.importAsset('skill') }, icon('plus', 13), lang === 'zh' ? '一键导入技能' : 'Import Skills')
      ),
      renderAssetList(skillAssets, lang, actions, lang === 'zh' ? '尚未导入受管技能，支持单个目录或父目录批量导入。' : 'No imported skills yet.'),
      studioSkills.length > 0 ? h('div', { class: 'row' }, h('span', { class: 'muted' }, lang === 'zh' ? 'PF_HOME 全局技能：' : 'PF_HOME Skills:'), ...studioSkills.map((s) => h('span', { class: 'inline-token' }, s.id))) : null
    );
  } else if (tab === 'docs') {
    shelfBody = h('div', { class: 'stack' },
      h('div', { class: 'asset-add-row' },
        h('input', { type: 'text', class: 'mono', value: impDraft.docPath || '', dataset: { focusKey: 'imp-doc-path' }, placeholder: lang === 'zh' ? '文档路径（如 docs/TDD.md）' : 'Doc file path', onInput: (e) => { impDraft.docPath = e.target.value; } }),
        h('input', { type: 'text', value: impDraft.docTitle || '', dataset: { focusKey: 'imp-doc-title' }, placeholder: lang === 'zh' ? '可选标题' : 'Optional title', onInput: (e) => { impDraft.docTitle = e.target.value; } }),
        h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.importAsset('doc') }, icon('plus', 13), lang === 'zh' ? '导入文档' : 'Import Doc')
      ),
      renderAssetList(assets.filter((a) => a.kind === 'doc'), lang, actions, lang === 'zh' ? '暂无已导入受管文档。' : 'No imported docs yet.')
    );
  } else {
    shelfBody = h('div', { class: 'stack' },
      h('div', { class: 'row-between' },
        h('span', { class: 'muted' }, hw.webauthnRegistered ? (lang === 'zh' ? `已注册 ${hw.credentialCount || 1} 枚硬件密钥` : 'Hardware key ready') : (lang === 'zh' ? '尚未注册 WebAuthn 硬件密钥（可用终端解锁码认证）' : 'No hardware key registered')),
        h('button', { class: 'btn btn-sm', onClick: () => actions.registerHardwareKey() }, hw.webauthnRegistered ? (lang === 'zh' ? '新增硬件密钥' : 'Add Key') : (lang === 'zh' ? '注册硬件密钥' : 'Register Key'))
      ),
      h('div', { class: 'row' },
        h('input', { type: 'text', style: { flex: '1' }, value: state.mcpDraft.id, dataset: { focusKey: 'mcp-id' }, placeholder: 'MCP ID', onInput: (e) => actions.updateMcpDraft({ id: e.target.value }, false) }),
        h('input', { type: 'text', style: { flex: '1.4' }, value: state.mcpDraft.command, dataset: { focusKey: 'mcp-cmd' }, placeholder: 'Command', onInput: (e) => actions.updateMcpDraft({ command: e.target.value }, false) }),
        h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.allowMcp(state.mcpDraft.id, state.mcpDraft.command) }, lang === 'zh' ? '加入白名单' : 'Allow MCP')
      ),
      allowlist.length > 0 ? h('div', { class: 'row' }, ...allowlist.map((m) => h('span', { class: 'inline-token' }, `MCP: ${m.id}`))) : null,
      renderAssetList(assets.filter((a) => a.kind === 'mcp' || a.kind === 'script'), lang, actions, lang === 'zh' ? '暂无额外外部 MCP 或脚本资产。' : 'No MCP or script assets.')
    );
  }
  return h('div', { class: 'col-stack' },
    h('section', { class: 'module-card' },
      h('div', { class: 'module-head' },
        h('div', { class: 'row' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '资产与检查槽位架' : 'Unified Asset Shelf'), ws ? h('span', { class: 'pill' }, ws.name || ws.workspace_id) : null),
        ws ? h('div', { class: 'row' },
          h('span', { class: 'tech-id' }, ws.root_realpath || ''),
          state.confirmDetachWsId === ws.workspace_id
            ? h('div', { class: 'row' },
              h('button', { class: 'btn btn-sm', onClick: () => actions.toggleDetachConfirm('') }, lang === 'zh' ? '取消' : 'Cancel'),
              h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.detachWorkspace(ws.workspace_id) }, lang === 'zh' ? '确认解绑' : 'Confirm Detach'))
            : h('button', { class: 'btn btn-sm btn-ghost', onClick: () => actions.toggleDetachConfirm(ws.workspace_id) }, lang === 'zh' ? '解除绑定' : 'Detach')
        ) : null
      ),
      state.wsConfigDirty ? h('div', { class: 'dirty-bar' },
        h('span', null, state.wsConfigServerChanged ? (lang === 'zh' ? '服务器配置已变更，且存在未保存编辑（已拦截 SSE 覆盖）。' : 'Server config changed while editing.') : (lang === 'zh' ? '存在未保存的项目配置更改（已开启 SSE 防覆盖保护）。' : 'Unsaved edits protected from SSE overwrite.')),
        h('button', { class: 'btn btn-sm', onClick: () => actions.reloadWsConfigFromServer() }, lang === 'zh' ? '放弃并重载' : 'Reload Server')
      ) : null,
      h('div', { class: 'subtabs' }, ...ASSET_TABS.map(([id, zh, en]) => h('button', { class: tab === id ? 'subtab active' : 'subtab', onClick: () => actions.setAssetTab(id) }, lang === 'en' ? en : zh))),
      shelfBody
    ),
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
            ws ? h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.bindWorkspaceTemplate(ws.workspace_id, t.id) }, lang === 'zh' ? '设为项目默认' : 'Set Default') : null,
            state.selectedRunId ? h('button', { class: 'btn btn-sm', onClick: () => actions.applyTemplateToRun(t.id) }, lang === 'zh' ? '仅用于当前会话' : 'Session Only') : null,
            h('button', { class: 'btn btn-sm', onClick: () => { actions.loadTemplateIntoBuilder(t.id); actions.navigate('builder'); } }, lang === 'zh' ? '载入编排' : 'Edit'),
            t.source !== 'factory' ? h('button', { class: 'btn btn-sm btn-danger', onClick: () => actions.deleteTemplate(t.id) }, icon('trash', 12)) : null
          )
        );
      }))
    ),
    h('section', { class: 'module-card' },
      h('div', { class: 'module-head' }, h('h2', { class: 'module-title' }, lang === 'zh' ? '配置导入 / 导出' : 'Config Import & Export'), h('span', { class: 'tech-id' }, 'pf export-config')),
      h('textarea', { value: state.importConfigText || '', dataset: { focusKey: 'tpl-import-json' }, placeholder: '{"schemaVersion":1,"workspace":{"workflowId":"integrate-feature","slots":{"test":"npm test"}},"rules":[]}', onInput: (e) => { state.importConfigText = e.target.value; } }),
      h('div', { class: 'row' }, h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.importConfigText(state.importConfigText) }, lang === 'zh' ? '提交导入提案' : 'Submit Import Proposal'))
    )
  );
}