// View 5: Approvals Inbox (#approvals) — Machine Truth vs Quarantined AI Claim, Short-Code / WebAuthn / SSH Auth, History.

import { h } from '../core/dom.js';
import { formatTime, gradePill, resolveMeta, statusPill } from '../core/display.js';
import { deriveProtectionGrade } from '../components/shell.js';

function renderDecisionCard(intr, state, actions) {
  const lang = state.lang;
  const truth = intr.machineTruth || {};
  const comp = truth.humanComprehension || {};
  const hw = state.snapshot?.hardwareStatus || {};
  let codeVal = '', reasonVal = '', sshPrincipal = '', sshSig = '', sshChallenge = null;
  const cell = (k, v) => v ? h('div', { class: 'truth-cell' }, h('strong', null, k), String(v)) : null;
  const sshStatusNode = h('div', { class: 'muted' });

  return h('div', { class: 'approval-card' },
    h('div', { class: 'row-between' },
      h('div', { class: 'row' }, h('strong', null, lang === 'zh' ? '待你拍板（先看内核事实，不轻信口头总结）' : 'Awaiting Your Decision'), statusPill('awaiting_human', lang)),
      h('span', { class: 'tech-id' }, intr.interruptId)
    ),
    h('div', { class: 'truth-grid' },
      cell(lang === 'zh' ? '确认短码：' : 'Short Code: ', intr.shortCode),
      cell(lang === 'zh' ? '触发原因：' : 'Kind: ', resolveMeta(intr.kind, lang).title),
      cell(lang === 'zh' ? '所属对话：' : 'Run: ', intr.runId),
      cell(lang === 'zh' ? '内核核实改动：' : 'Diff: ', truth.diffSummary),
      cell(lang === 'zh' ? '实跑测试结果：' : 'Checks: ', truth.testSummary),
      cell(lang === 'zh' ? '保护的属性：' : 'Guarantee: ', comp.propertyPlain),
      cell(lang === 'zh' ? '放行潜在后果：' : 'Potential Harm: ', comp.harmIfBroken)
    ),
    h('details', { class: 'quarantine-box' },
      h('summary', { class: 'muted', style: { cursor: 'pointer' } }, lang === 'zh' ? 'AI 声明（未经验证，已隔离）' : 'AI Claim (Unverified, Quarantined)'),
      h('pre', null, JSON.stringify(intr.aiClaim || {}, null, 2))
    ),
    h('div', { class: 'sentence-grid' },
      h('label', { class: 'field' }, lang === 'zh' ? '输入确认码放行或拒绝' : 'Short Code', h('input', { type: 'text', placeholder: intr.shortCode || 'PF-XXXXXX', onInput: (e) => { codeVal = e.target.value; } })),
      h('label', { class: 'field' }, lang === 'zh' ? '审批说明或拒绝理由（可选）' : 'Decision Reason', h('input', { type: 'text', placeholder: lang === 'zh' ? '如：已核对测试通过' : 'e.g. Verified machine proof', onInput: (e) => { reasonVal = e.target.value; } }))
    ),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-primary', onClick: () => actions.resolveInterrupt(intr, true, { shortCode: codeVal, reason: reasonVal }) }, lang === 'zh' ? '用确认码批准' : 'Approve with Code'),
      hw.webauthnRegistered ? h('button', { class: 'btn btn-good', onClick: () => actions.resolveInterrupt(intr, true, { useWebAuthn: true, reason: reasonVal }) }, lang === 'zh' ? '使用硬件密钥批准 (WebAuthn)' : 'Approve with WebAuthn') : null,
      h('button', { class: 'btn btn-danger', onClick: () => actions.resolveInterrupt(intr, false, { shortCode: codeVal, reason: reasonVal }) }, lang === 'zh' ? '拒绝并退回' : 'Reject')
    ),
    h('details', { class: 'card-soft' },
      h('summary', { class: 'muted', style: { cursor: 'pointer' } }, lang === 'zh' ? '使用 SSH 密钥签名批准（可选高安全模式）' : 'Approve with SSH Signature'),
      h('div', { class: 'stack', style: { marginTop: '8px' } },
        h('div', { class: 'row' }, h('button', {
          class: 'btn btn-sm',
          onClick: async () => {
            const res = await actions.requestSshChallenge('approve', intr.interruptId);
            if (res && res.challengeCanonicalJson) { sshChallenge = res; sshStatusNode.textContent = `${lang === 'zh' ? '待签名挑战：' : 'Challenge: '}${res.challengeCanonicalJson}`; }
          },
        }, lang === 'zh' ? '生成一次性 SSH 挑战' : 'Generate SSH Challenge')),
        sshStatusNode,
        h('input', { type: 'text', placeholder: lang === 'zh' ? 'SSH Principal（如 alice@local）' : 'SSH Principal', onInput: (e) => { sshPrincipal = e.target.value; } }),
        h('textarea', { placeholder: '-----BEGIN SSH SIGNATURE-----', onInput: (e) => { sshSig = e.target.value; } }),
        h('button', {
          class: 'btn btn-sm btn-primary',
          onClick: () => sshChallenge && actions.resolveInterrupt(intr, true, {
            reason: reasonVal, ssh: { challengeId: sshChallenge.challengeId, challengeCanonicalJson: sshChallenge.challengeCanonicalJson, principal: sshPrincipal.trim(), signatureArmored: sshSig.trim() },
          }),
        }, lang === 'zh' ? '提交 SSH 签名批准' : 'Submit SSH Approval')
      )
    )
  );
}

export function renderApprovalsView(state, actions) {
  const lang = state.lang;
  const pending = state.snapshot?.interrupts || [];
  const hw = state.snapshot?.hardwareStatus || {};
  const resolved = (state.auditData?.events || state.snapshot?.focus?.events || []).filter((ev) => ev.kind === 'interrupt_approved' || ev.kind === 'interrupt_denied');

  return h('div', { class: 'stack' },
    h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        h('div', null,
          h('h1', { class: 'page-title' }, lang === 'zh' ? '待我拍板（人工审批箱）' : 'Approvals Inbox'),
          h('p', { class: 'muted' }, lang === 'zh' ? '所有需要人工确认的高危动作、规则豁免与合入放行都会汇总在这里。' : 'All paused gates and sign-off requests appear here.')
        ),
        h('div', { class: 'row' },
          gradePill(deriveProtectionGrade(state), lang),
          h('button', { class: 'btn btn-sm', onClick: () => actions.registerHardwareKey() }, hw.webauthnRegistered ? (lang === 'zh' ? '已绑硬件密钥 · 再添一把' : 'Add Another Key') : (lang === 'zh' ? '注册硬件密钥 (WebAuthn)' : 'Register Hardware Key'))
        )
      ),
      pending.length === 0
        ? h('div', { class: 'banner banner-good' }, h('strong', null, lang === 'zh' ? '目前没有待你拍板的暂停事项，所有流程都在安全护栏内。' : 'All clear. No pending approvals.'))
        : h('div', { class: 'stack' }, ...pending.map((intr) => renderDecisionCard(intr, state, actions)))
    ),
    h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', { class: 'section-title' }, lang === 'zh' ? '历史审批决定记录' : 'Resolved Decision History')),
      resolved.length === 0 ? h('p', { class: 'muted' }, lang === 'zh' ? '暂无已处理的审批记录。' : 'No resolved decisions yet.')
        : h('table', { class: 'data-table' },
          h('thead', null, h('tr', null, h('th', null, lang === 'zh' ? '时间' : 'Time'), h('th', null, lang === 'zh' ? '结果' : 'Decision'), h('th', null, lang === 'zh' ? '确认码' : 'Code'), h('th', null, lang === 'zh' ? '备注' : 'Note'))),
          h('tbody', null, ...resolved.map((ev) => h('tr', null,
            h('td', { class: 'tech-id' }, formatTime(ev.createdAt || ev.created_at)),
            h('td', null, statusPill(ev.kind === 'interrupt_approved' ? 'approved' : 'denied', lang)),
            h('td', { class: 'tech-id' }, ev.payload?.shortCode || '-'),
            h('td', null, ev.payload?.reason || '-')
          )))
        )
    )
  );
}
