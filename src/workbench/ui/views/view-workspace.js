// View 4: Workspace, Assets, Hook Probe & Trust Authorities (#workspace).
import { fld, h, icon, selOpts } from '../core/dom.js';
import { formatTime, resolveMeta, statusPill } from '../core/display.js';

export function renderWorkspaceView(state, actions) {
  const lang = state.lang;
  const workspaces = state.snapshot?.workspaces || [];
  const ws = workspaces.find((w) => w.workspace_id === state.selectedWorkspaceId) || workspaces[0] || null;
  const wsDraft = state.wsConfigDraft || { workflowId: '', defaultLane: 'draft', slotsList: [] };
  const tpls = state.templates || [];
  const assets = state.assets || [];
  const studioSkills = state.studioAssets?.skills || [];
  const authList = state.authorities || [];
  const probe = state.hookProbeResult;
  const imp = state.assetImportDraft || {};
  const tabs = state.manifest?.assetKinds || ['skill', 'doc', 'script', 'mcp'];
  const activeTab = tabs.includes(state.assetTab) ? state.assetTab : 'skill';

  const wsModule = h('section', { class: 'module-card' },
    h('div', { class: 'module-head' },
      h('h1', { class: 'module-title' }, lang === 'zh' ? '项目配置与导入导出' : 'Workspace Config & Export'),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.openAttachModal() }, icon('plus', 13), lang === 'zh' ? '绑定目录' : 'Attach Folder'),
        ws ? h('button', { class: 'btn btn-sm', onClick: () => actions.exportWorkspaceJson(ws.workspace_id) }, lang === 'zh' ? '导出配置' : 'Export JSON') : null,
        ws ? (state.confirmDetachWsId === ws.workspace_id
          ? h('button', { class: 'btn btn-danger btn-sm', onClick: () => actions.detachWorkspace(ws.workspace_id) }, lang === 'zh' ? '确认解绑' : 'Confirm Detach')
          : h('button', { class: 'btn btn-sm', onClick: () => actions.toggleDetachConfirm(ws.workspace_id) }, lang === 'zh' ? '解绑' : 'Detach')) : null
      )
    ),
    !ws ? h('div', { class: 'empty-box' }, lang === 'zh' ? '尚未绑定项目目录，点击右上角「绑定目录」。' : 'No attached workspace.')
      : h('div', { class: 'stack' },
        h('div', { class: 'row-between' },
          h('strong', null, ws.name || ws.workspace_id),
          h('span', { class: 'tech-id' }, ws.root_realpath || ws.workspace_id)
        ),
        h('div', { class: 'form-2col' },
          fld(lang === 'zh' ? '默认流程模板' : 'Default Workflow', h('select', { value: wsDraft.workflowId || '', onChange: (e) => { wsDraft.workflowId = e.target.value; actions.markWsConfigDirty(); } },
            h('option', { value: '' }, lang === 'zh' ? '按车道默认' : 'Lane Default'),
            ...tpls.map((t) => h('option', { value: t.id, selected: wsDraft.workflowId === t.id }, resolveMeta(t.id, lang, { title: t.spec?.title }).title)))),
          fld(lang === 'zh' ? '默认车道 (Default Lane)' : 'Default Lane', h('select', { value: wsDraft.defaultLane || 'draft', onChange: (e) => { wsDraft.defaultLane = e.target.value; actions.markWsConfigDirty(); } },
            ...selOpts([['draft', 'draft'], ['integrate', 'integrate']], wsDraft.defaultLane || 'draft')))
        ),
        h('div', { class: 'stack' },
          h('div', { class: 'row-between' },
            h('strong', { class: 'sub-title' }, lang === 'zh' ? '检查命令槽位 (Slots)' : 'Command Slots'),
            h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.saveWorkspaceConfig(ws.workspace_id) }, lang === 'zh' ? '保存项目配置' : 'Save Config')
          ),
          ...(wsDraft.slotsList || []).map((sl, idx) => h('div', { class: 'attach-slot-row' },
            h('span', { class: 'slot-inline' }, `slot:${sl.name}`),
            h('input', { type: 'text', class: 'mono', value: sl.command || '', onInput: (e) => actions.updateSlotRow(idx, e.target.value) }),
            h('button', { class: 'icon-btn', onClick: () => actions.removeSlotRow(idx) }, icon('trash', 13))
          )),
          h('div', { class: 'slot-add-row' },
            h('input', { type: 'text', class: 'mono', placeholder: 'test / lint / build', value: wsDraft.newSlotName || '', onInput: (e) => { wsDraft.newSlotName = e.target.value; } }),
            h('input', { type: 'text', class: 'mono', placeholder: 'npm test', value: wsDraft.newSlotCmd || '', onInput: (e) => { wsDraft.newSlotCmd = e.target.value; } }),
            h('button', { class: 'btn btn-sm', onClick: () => actions.addSlotRow() }, icon('plus', 13), lang === 'zh' ? '添加槽位' : 'Add')
          )
        ),
        state.wsConfigDirty ? h('div', { class: 'dirty-bar' }, h('span', null, lang === 'zh' ? '有未保存的配置修改' : 'Unsaved changes'), h('button', { class: 'btn btn-sm', onClick: () => actions.reloadWsConfigFromServer() }, lang === 'zh' ? '丢弃并重载' : 'Reload')) : null
      ),
    h('details', { class: 'adv-details' },
      h('summary', null, lang === 'zh' ? '导入配置快照 (JSON)' : 'Import Config JSON'),
      h('div', { class: 'stack' },
        h('textarea', { class: 'mono', placeholder: '{ "workflow": ..., "rules": ... }', value: state.importConfigText || '', onInput: (e) => { state.importConfigText = e.target.value; } }),
        h('button', { class: 'btn btn-sm btn-primary', onClick: () => actions.importConfigText(state.importConfigText) }, lang === 'zh' ? '提交导入提案' : 'Queue Import')
      )
    )
  );

  const trustModule = h('section', { class: 'module-card' },
    h('div', { class: 'module-head' },
      h('h2', { class: 'module-title' }, lang === 'zh' ? '钩子探针、双标准挂载与授权凭证' : 'Guard Probe, Setup & Authorities'),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-sm btn-primary', disabled: !ws, onClick: () => actions.probeGuardHook() }, icon('shield', 13), lang === 'zh' ? '钩子探针自检' : 'Probe Hook'),
        h('button', { class: 'btn btn-sm', onClick: () => actions.openModal('guard-config') }, lang === 'zh' ? '双标准接入指引' : 'Hook Setup'),
        h('button', { class: 'btn btn-sm', onClick: () => actions.registerHardwareKey() }, icon('lock', 13), lang === 'zh' ? '注册硬件密钥' : 'Register WebAuthn')
      )
    ),
    probe ? h('div', { class: probe.ok ? 'banner banner-good' : 'banner banner-bad' },
      h('span', { class: 'mono' }, `${probe.code} · exit=${probe.exitCode} · postHook=${probe.postHookOnline} · grade=${probe.enforcementGrade}`)
    ) : null,
    h('div', { class: 'stack' },
      h('div', { class: 'row-between' }, h('strong', { class: 'sub-title' }, lang === 'zh' ? '当前有效人类授权 / 豁免凭证 (Authorities)' : 'Active Authorities'), h('span', { class: 'pill' }, String(authList.length))),
      authList.length === 0 ? h('div', { class: 'empty-box' }, lang === 'zh' ? '暂无未过期的审批或豁免凭证。' : 'No active authorities.')
        : h('div', { class: 'stack' }, ...authList.map((a) => h('div', { class: 'asset-card' },
          h('div', { class: 'stack', style: { gap: '2px' } },
            h('div', { class: 'row' }, h('span', { class: 'inline-token' }, a.kind), h('strong', { class: 'mono' }, a.authorityId || a.authority_id)),
            h('span', { class: 'muted' }, `${lang === 'zh' ? '签发时间' : 'Issued'}: ${formatTime(a.created_at || a.createdAt)} · ${a.issued_by || a.actor || 'human'}`)
          ),
          h('button', { class: 'btn btn-danger btn-sm', onClick: () => actions.revokeAuthority(a.authorityId || a.authority_id) }, lang === 'zh' ? '吊销' : 'Revoke')
        )))
    )
  );

  const tabAssets = assets.filter((a) => a.kind === activeTab);
  const assetsModule = h('section', { class: 'module-card' },
    h('div', { class: 'module-head' },
      h('h2', { class: 'module-title' }, lang === 'zh' ? '4 类显式资产库' : 'Explicit Asset Library'),
      h('div', { class: 'subtabs' }, ...tabs.map((tb) => h('button', { class: `subtab ${activeTab === tb ? 'active' : ''}`, onClick: () => actions.setAssetTab(tb) }, tb)))
    ),
    (activeTab === 'skill' || activeTab === 'doc') ? h('div', { class: 'asset-add-row' },
      h('input', { type: 'text', class: 'mono', placeholder: activeTab === 'skill' ? '技能目录或 SKILL.md 路径' : '文档文件路径', value: activeTab === 'skill' ? (imp.skillPath || '') : (imp.docPath || ''), onInput: (e) => { if (activeTab === 'skill') imp.skillPath = e.target.value; else imp.docPath = e.target.value; } }),
      activeTab === 'skill'
        ? h('select', { value: imp.skillScope || 'workspace', onChange: (e) => { imp.skillScope = e.target.value; } }, ...selOpts([['workspace', 'workspace'], ['global', 'global']], imp.skillScope || 'workspace'))
        : h('input', { type: 'text', placeholder: lang === 'zh' ? '文档标题（可选）' : 'Title', value: imp.docTitle || '', onInput: (e) => { imp.docTitle = e.target.value; } }),
      h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.importAsset(activeTab) }, lang === 'zh' ? '导入' : 'Import')
    ) : null,
    activeTab === 'mcp' ? h('div', { class: 'asset-add-row' },
      h('input', { type: 'text', class: 'mono', placeholder: 'mcp server id', value: state.mcpDraft?.id || '', onInput: (e) => actions.updateMcpDraft({ id: e.target.value }, false) }),
      h('input', { type: 'text', class: 'mono', placeholder: 'npx my-mcp-server', value: state.mcpDraft?.command || '', onInput: (e) => actions.updateMcpDraft({ command: e.target.value }, false) }),
      h('button', { class: 'btn btn-primary btn-sm', onClick: () => actions.allowMcp(state.mcpDraft?.id, state.mcpDraft?.command) }, lang === 'zh' ? '加白名单' : 'Allowlist')
    ) : null,
    activeTab === 'skill' && studioSkills.length > 0 ? h('div', { class: 'row' }, ...studioSkills.map((s) => h('span', { class: 'inline-token' }, `studio:${s.id}`))) : null,
    tabAssets.length === 0 ? h('div', { class: 'empty-box' }, lang === 'zh' ? `当前分类 (${activeTab}) 暂无显式资产。` : `No ${activeTab} assets yet.`)
      : h('div', { class: 'stack' }, ...tabAssets.map((a) => h('div', { class: 'asset-card' },
        h('div', { class: 'stack', style: { gap: '2px' } },
          h('strong', null, a.title || a.assetId || a.id),
          h('span', { class: 'tech-id' }, a.target || a.id)
        ),
        h('div', { class: 'row' },
          statusPill(a.enabled !== false ? 'passed' : 'pending', lang),
          h('button', { class: 'btn btn-sm', onClick: () => actions.probeAsset(a.assetId || a.id) }, lang === 'zh' ? '连通自检' : 'Probe'),
          h('button', { class: 'icon-btn', onClick: () => actions.deleteAsset(a.kind, a.assetId || a.id) }, icon('trash', 13))
        )
      )))
  );

  return h('div', { class: 'col-stack' }, h('div', { class: 'grid-2' }, wsModule, trustModule), assetsModule);
}
