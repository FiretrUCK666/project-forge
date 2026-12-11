// 3-Part Plain-Chinese Identity Card renderer + trace noise-reduction helpers.

import { h } from './dom.js';
import { ENFORCEMENT_GRADES, ITEM_CATALOG, RULE_KINDS, STATUS_LABELS } from './i18n.js';

export function stripTechnicalPrefix(raw) {
  let s = String(raw || '').trim();
  for (const p of ['mcp__', 'pf_verify_', 'pf.verify.', 'pf.git.', 'pf.workspace.', 'pf.review.', 'pf_', 'pf.']) {
    if (s.startsWith(p)) s = s.slice(p.length);
  }
  return s.replaceAll('_', ' ').replaceAll('.', ' ').trim() || 'step';
}

export function resolveMeta(id, lang = 'zh', fallback = {}) {
  const key = String(id || '').trim();
  const hit = ITEM_CATALOG[key] || RULE_KINDS.find((r) => r.id === key);
  if (hit) return { title: lang === 'en' ? hit.en : hit.zh, desc: lang === 'en' ? hit.descEn : hit.descZh, id: key };
  const clean = stripTechnicalPrefix(key);
  return {
    title: fallback.title || (lang === 'en' ? clean : `步骤：${clean}`),
    desc: fallback.desc || (lang === 'en' ? 'Kernel-tracked step or asset.' : '内核跟踪的工程步骤或受管对象。'),
    id: key,
  };
}

export function statusPill(status, lang = 'zh') {
  const key = String(status || 'pending').toLowerCase();
  const meta = STATUS_LABELS[key] || { zh: key, en: key, tone: 'muted' };
  const cls = meta.tone === 'muted' ? 'pill' : `pill pill-${meta.tone}`;
  return h('span', { class: cls }, h('span', { class: `dot dot-${meta.tone}` }), lang === 'en' ? meta.en : meta.zh);
}

export function gradePill(grade, lang = 'zh') {
  const norm = grade === 'hook_guard' ? 'hook_enforced' : grade === 'mcp_advisory' ? 'tool_guardrail' : grade;
  const info = ENFORCEMENT_GRADES[norm] || ENFORCEMENT_GRADES.tool_guardrail;
  return h('span', { class: `pill pill-${info.tone}`, title: lang === 'en' ? info.descEn : info.descZh },
    h('span', { class: `dot dot-${info.tone}` }), lang === 'en' ? info.en : info.zh);
}

export function scopeLabel(scope, lang = 'zh') {
  const s = String(scope || 'workspace').toLowerCase();
  if (s === 'run') return lang === 'en' ? 'This Run' : '仅本次对话';
  if (s === 'global') return lang === 'en' ? 'Global' : '全局';
  return lang === 'en' ? 'This Project' : '本项目';
}

// 3-Part Identity Card: (1) Plain-Chinese headline, (2) 1-sentence explanation, (3) bound tag + status + muted tech ID.
export function displayItem(item, opts = {}) {
  const lang = opts.lang || 'zh';
  const meta = resolveMeta(item.id || item.nodeId || item.workflowId || item.capabilityId, lang, { title: item.title, desc: item.description || item.desc });
  const tags = [
    item.tool ? h('span', { class: 'bind-tag' }, `${lang === 'en' ? 'Tool' : '工具'}: ${item.tool}`) : null,
    item.doc ? h('span', { class: 'bind-tag' }, `${lang === 'en' ? 'Doc' : '文档'}: ${item.doc}`) : null,
    item.command ? h('span', { class: 'bind-tag' }, `${lang === 'en' ? 'Cmd' : '命令'}: ${item.command}`) : null,
    item.scope ? h('span', { class: 'bind-tag' }, `${lang === 'en' ? 'Scope' : '范围'}: ${scopeLabel(item.scope, lang)}`) : null,
    ...(item.extraTags || []),
  ].filter(Boolean);

  const cls = ['id-card', opts.clickable ? 'clickable' : '', opts.selected ? 'selected' : '', opts.className || ''].filter(Boolean).join(' ');
  return h('div', { class: cls, dataset: opts.dataset, onClick: opts.onClick, onMouseenter: opts.onMouseenter, onMouseleave: opts.onMouseleave },
    h('div', { class: 'row-between' },
      h('div', { class: 'id-card-title' }, item.title || meta.title),
      h('div', { class: 'row' }, item.grade ? gradePill(item.grade, lang) : null, item.status ? statusPill(item.status, lang) : null)
    ),
    h('div', { class: 'id-card-desc' }, item.description || item.desc || meta.desc),
    h('div', { class: 'id-card-meta' }, ...tags, meta.id ? h('span', { class: 'tech-id' }, meta.id) : null),
    opts.footer || null
  );
}

export function humanizeRunTitle(run, idx = 0, lang = 'zh') {
  if (!run) return lang === 'en' ? 'No Run' : '暂无对话';
  const label = run.title || run.summary || resolveMeta(run.workflow_id || run.workflowId || 'integrate-feature', lang).title;
  return lang === 'en' ? `Run #${idx + 1} · ${label}` : `对话 #${idx + 1} · ${label}`;
}

export function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatTraceLine(ev, lang = 'en') {
  const kind = String(ev?.kind || '');
  const p = ev?.payload || {};
  if (lang === 'zh') {
    if (kind === 'capability_executed') {
      const failed = p.verdict === 'failed';
      return { verb: failed ? '未通过' : '已完成', text: `${failed ? '未通过' : '已核验'}：${resolveMeta(p.nodeId || p.capabilityId, 'zh').title}`, failed, approval: false };
    }
    if (kind === 'interrupt_created') return { verb: '等你拍板', text: `暂停等待确认（${p.shortCode || '门禁'}）`, failed: false, approval: true };
    if (kind === 'interrupt_approved') return { verb: '已批准', text: `已批准放行 ${p.shortCode || ''}`.trim(), failed: false, approval: false };
    if (kind === 'interrupt_denied') return { verb: '已拒绝', text: `已拒绝继续 ${p.shortCode || ''}`.trim(), failed: true, approval: false };
    if (kind === 'run_created' || kind === 'run_promoted') return { verb: '已启动', text: `启动任务（${p.lane === 'integrate' ? '正式合入' : '草稿试改'}）`, failed: false, approval: false };
    return { verb: '已更新', text: `状态更新：${resolveMeta(kind, 'zh').title}`, failed: false, approval: false };
  }
  if (kind === 'capability_executed') {
    const subj = p.nodeId ? stripTechnicalPrefix(p.nodeId) : stripTechnicalPrefix(p.capabilityId);
    const verb = p.verdict === 'failed' ? 'Failed' : 'Checked';
    return { verb, text: `${verb} ${subj}`, failed: p.verdict === 'failed', approval: false };
  }
  if (kind === 'interrupt_created') return { verb: 'Paused', text: `Waiting approval for ${p.kind || 'gate'} (${p.shortCode || ''})`, failed: false, approval: true };
  if (kind === 'interrupt_approved') return { verb: 'Confirmed', text: `Approved ${p.shortCode || 'request'}`, failed: false, approval: false };
  if (kind === 'interrupt_denied') return { verb: 'Rejected', text: `Rejected ${p.shortCode || 'request'}`, failed: true, approval: false };
  if (kind === 'run_created' || kind === 'run_promoted') return { verb: 'Started', text: `Started ${p.lane || 'draft'} task`, failed: false, approval: false };
  return { verb: 'Updated', text: `Updated ${stripTechnicalPrefix(kind)}`, failed: false, approval: false };
}

export function shouldPierceCollapse(ev) {
  const line = formatTraceLine(ev, 'en');
  return line.failed || line.approval;
}

export function foldCompletedTurn(events, lang = 'en') {
  if (!Array.isArray(events) || events.length === 0) return lang === 'zh' ? '暂无活动记录。' : 'No activity yet.';
  const verbs = [];
  const seen = new Set();
  for (const ev of events) {
    const info = formatTraceLine(ev, lang);
    const key = info.verb.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      verbs.push(info.text);
      if (verbs.length === 3) break;
    }
  }
  return verbs.join(lang === 'zh' ? '；' : ', ');
}
