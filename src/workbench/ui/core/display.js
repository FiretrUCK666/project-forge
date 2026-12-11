// Plain-Chinese metadata resolver, natural-language rule formatter, and trace noise-reduction helpers.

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
  if (hit) return { title: fallback.title || (lang === 'en' ? hit.en : hit.zh), desc: fallback.desc || (lang === 'en' ? hit.descEn : hit.descZh), id: key };
  const clean = stripTechnicalPrefix(key);
  return {
    title: fallback.title || clean,
    desc: fallback.desc || (lang === 'en' ? 'Kernel-tracked step or rule.' : '内核跟踪的工程步骤或规则。'),
    id: key,
  };
}

export function statusPill(status, lang = 'zh') {
  const key = String(status || 'pending').toLowerCase();
  const meta = STATUS_LABELS[key] || { zh: key, en: key, tone: 'muted' };
  return h('span', { class: `status-text tone-${meta.tone}` }, lang === 'en' ? meta.en : meta.zh);
}

export function gradePill(grade, lang = 'zh') {
  const norm = grade === 'hook_guard' ? 'hook_enforced' : grade === 'mcp_advisory' ? 'tool_guardrail' : grade;
  const info = ENFORCEMENT_GRADES[norm] || ENFORCEMENT_GRADES.tool_guardrail;
  return h('span', { class: `status-text tone-${info.tone}`, title: lang === 'en' ? info.descEn : info.descZh },
    lang === 'en' ? info.en : info.zh);
}

export function scopeLabel(scope, lang = 'zh') {
  const s = String(scope || 'workspace').toLowerCase();
  if (s === 'run') return lang === 'en' ? 'This Run' : '仅本次';
  if (s === 'global') return lang === 'en' ? 'Global' : '全局';
  return lang === 'en' ? 'Project' : '本项目';
}

export function outcomeLabel(outcome, lang = 'zh') {
  if (outcome === 'require_approval') return lang === 'en' ? 'Require Approval' : '暂停问人';
  if (outcome === 'warn') return lang === 'en' ? 'Warn Only' : '只提醒';
  return lang === 'en' ? 'Hard Block' : '硬拦截';
}

export function roleLabel(role, lang = 'zh') {
  const map = {
    coordinator: lang === 'en' ? 'Coordinator' : '主控',
    implementer: lang === 'en' ? 'Implementer' : '实施者',
    reviewer: lang === 'en' ? 'Reviewer' : '审查者',
    solo: lang === 'en' ? 'Solo' : '单兵',
  };
  return map[role] || role;
}

export function formatRuleSentence(rule, lang = 'zh') {
  const target = rule.target || '*';
  const req = rule.requirement || '';
  const out = outcomeLabel(rule.outcome, lang);
  if (lang === 'en') {
    const verb = rule.kind === 'require_read' ? `Read ${req}`
      : rule.kind === 'require_check' ? `Pass ${req}`
        : rule.kind === 'require_skill' ? `Use skill ${req}`
          : rule.kind === 'forbid_target' ? 'Forbid access'
            : rule.kind === 'require_approval' ? (req ? `Over ${req} files` : 'Human confirm')
              : rule.kind === 'bounded_loop' ? `Max ${req || 3} retries`
                : (req || 'Notify');
    return { cond: target, req: verb, act: out };
  }
  const verb = rule.kind === 'require_read' ? `读 ${req}`
    : rule.kind === 'require_check' ? `过 ${req}`
      : rule.kind === 'require_skill' ? `用 ${req}`
        : rule.kind === 'forbid_target' ? '严禁触碰'
          : rule.kind === 'require_approval' ? (req ? `超 ${req} 个文件` : '人工核验')
            : rule.kind === 'bounded_loop' ? `最多重试 ${req || 3} 次`
              : (req || '推送提醒');
  return { cond: target, req: verb, act: out };
}

export function humanizeRunTitle(run, idx = 0, lang = 'zh') {
  if (!run) return lang === 'en' ? 'No Run' : '暂无任务';
  const label = run.title || run.summary || resolveMeta(run.workflow_id || run.workflowId || 'integrate-feature', lang).title;
  return lang === 'en' ? `#${idx + 1} · ${label}` : `#${idx + 1} · ${label}`;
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
    if (kind === 'interrupt_denied') return { verb: '已拒绝', text: `已打回 ${p.shortCode || ''}`.trim(), failed: true, approval: false };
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
