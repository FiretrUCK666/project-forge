// Bilingual dictionary (default: zh), pipeline capabilities, 7-primitive rules, and clean Chinese labels.

export const RULE_KINDS = [
  { id: 'require_read', zh: '先读文档', en: 'Require Read Doc', descZh: '修改匹配路径前必须先读取指定文档。', descEn: 'Must read the specified document before editing.', reqLabelZh: '必读文档路径', reqLabelEn: 'Document path' },
  { id: 'require_check', zh: '必过检查', en: 'Require Check', descZh: '完成前必须跑通指定检查槽位或命令。', descEn: 'Specified check slot or command must pass.', reqLabelZh: '检查槽位或命令', reqLabelEn: 'Check slot or command' },
  { id: 'require_skill', zh: '必用技能', en: 'Require Skill', descZh: '进入匹配任务前必须激活指定技能。', descEn: 'Must activate the named skill.', reqLabelZh: '技能名称', reqLabelEn: 'Skill name' },
  { id: 'forbid_target', zh: '严禁触碰', en: 'Forbid Target', descZh: '禁止读写或调用敏感路径与高危命令。', descEn: 'Strictly forbids accessing matched target.', reqLabelZh: '禁止原因', reqLabelEn: 'Reason' },
  { id: 'require_approval', zh: '暂停问人', en: 'Require Approval', descZh: '命中敏感范围或超出文件阈值时暂停待拍板。', descEn: 'Pause for human approval on match or threshold.', reqLabelZh: '文件数阈值', reqLabelEn: 'Threshold' },
  { id: 'warn_only', zh: '温和提醒', en: 'Gentle Reminder', descZh: '推送提醒并写入审计账本，不阻断流程。', descEn: 'Advisory reminder and audit entry.', reqLabelZh: '提醒内容', reqLabelEn: 'Reminder note' },
  { id: 'bounded_loop', zh: '有界重试', en: 'Bounded Retry', descZh: '同一处失败达到上限后暂停交人处理。', descEn: 'Escalate to human after N retries.', reqLabelZh: '最大重试次数', reqLabelEn: 'Max retries' },
];

export const RULE_PRESETS = [
  { labelZh: '+ 改前读 TDD', labelEn: '+ Read TDD', kind: 'require_read', matchTarget: 'src/**', requirement: 'docs/TDD.md', outcome: 'deny', scope: 'workspace', title: '改码前必读设计文档' },
  { labelZh: '+ 禁碰 .env', labelEn: '+ Forbid .env', kind: 'forbid_target', matchTarget: '**/.env*', requirement: '严禁写入密钥文件', outcome: 'deny', scope: 'global', title: '严禁触碰敏感凭证文件' },
  { labelZh: '+ 必跑测试', labelEn: '+ Require Test', kind: 'require_check', matchTarget: 'src/**', requirement: 'slot:test', outcome: 'deny', scope: 'workspace', title: '改动前必须跑通测试槽位' },
  { labelZh: '+ 超 5 文件拍板', labelEn: '+ >5 Files Approval', kind: 'require_approval', matchTarget: 'src/**', requirement: '5', outcome: 'require_approval', scope: 'workspace', title: '单次修改超 5 个文件需人工拍板' },
];

export const CAPABILITY_OPTIONS = [
  { type: 'snapshot', capabilityId: 'pf.git.snapshot', role: 'coordinator', sandboxMode: 'read-only', emits: ['pf.integrate.oriented'], zh: '核对快照', en: 'Git Snapshot', defaultTitleZh: '核对现状与分工', defaultTitleEn: 'Orient & Snapshot' },
  { type: 'edit', capabilityId: 'pf.workspace.edit', role: 'implementer', sandboxMode: 'sandbox-write', emits: ['pf.impl.edited'], zh: '受控改码', en: 'Controlled Edit', defaultTitleZh: '受控修改代码', defaultTitleEn: 'Controlled Edit' },
  { type: 'hygiene', capabilityId: 'pf.verify.hygiene_and_secrets', role: 'implementer', sandboxMode: 'read-only', emits: ['pf.verify.hygiene_ok', 'pf.verify.secrets_ok'], zh: '密钥扫描', en: 'Secret & Hygiene Scan', defaultTitleZh: '密钥与目录卫士', defaultTitleEn: 'Hygiene & Secret Gate' },
  { type: 'verify', capabilityId: 'pf.verify.run', role: 'implementer', sandboxMode: 'read-only', emits: ['pf.verify.code_ok'], zh: '检查槽位', en: 'Check Slot', defaultTitleZh: '运行验证', defaultTitleEn: 'Run Check Slot', defaultSlot: 'slot:test' },
  { type: 'review', capabilityId: 'pf.review.gate', role: 'reviewer', sandboxMode: 'read-only', emits: ['pf.review.approved'], zh: '审查拍板', en: 'Review & Gate', defaultTitleZh: '独立审查与拍板', defaultTitleEn: 'Review & Gate' },
  { type: 'land', capabilityId: 'pf.git.land', role: 'coordinator', sandboxMode: 'external-oneway', emits: ['pf.integrate.landed'], zh: '安全合入', en: 'Safe Land', defaultTitleZh: '安全合入目标分支', defaultTitleEn: 'Safe Land' },
  { type: 'draft_floor', capabilityId: 'pf.verify.draft_floor', role: 'solo', sandboxMode: 'read-only', emits: ['pf.draft.floor_ok'], zh: '草稿底线', en: 'Draft Floor', defaultTitleZh: '草稿密钥与误推底线', defaultTitleEn: 'Draft Floor Guard' },
  { type: 'untrusted', capabilityId: 'pf.verify.untrusted_scan', role: 'reviewer', sandboxMode: 'read-only', emits: ['pf.verify.untrusted_scan_ok'], zh: '供应链扫描', en: 'Untrusted Scan', defaultTitleZh: '外部 PR 安全扫描', defaultTitleEn: 'Untrusted Static Scan' },
  { type: 'behavior', capabilityId: 'pf.review.behavior', role: 'reviewer', sandboxMode: 'read-only', emits: ['pf.review.behavior'], zh: '行为门审查', en: 'Behavior Review', defaultTitleZh: '行为门审查', defaultTitleEn: 'Behavior Review' },
  { type: 'structure', capabilityId: 'pf.review.structure', role: 'reviewer', sandboxMode: 'read-only', emits: ['pf.review.structure'], zh: '结构门审查', en: 'Structure Review', defaultTitleZh: '结构门审查', defaultTitleEn: 'Structure Review' },
];

export const BLOCK_PRESET_TYPES = ['snapshot', 'edit', 'hygiene', 'verify', 'review', 'land'];

export const ENFORCEMENT_GRADES = {
  sandbox_lock: { zh: '物理沙盒锁', en: 'Sandbox Lock', tone: 'good', descZh: '隔离阶段沙盒运行，不可绕过。', descEn: 'Isolated sandbox with non-bypassable exits.' },
  hook_enforced: { zh: '钩子硬拦截', en: 'Hook Enforced', tone: 'accent', descZh: 'pf guard 钩子心跳在线。', descEn: 'pf guard hook active.' },
  tool_guardrail: { zh: '仅工具护栏', en: 'Tool Guardrail', tone: 'warn', descZh: '纯 MCP 护栏；挂载钩子可升级硬拦截。', descEn: 'MCP guardrail active; add hook for hard blocks.' },
  advisory: { zh: '推送提醒', en: 'Advisory', tone: 'warn', descZh: '提醒并记入审计账本。', descEn: 'Advisory push and audit recording.' },
};

export const ITEM_CATALOG = {
  'integrate-feature': { zh: '正式合入代码到主分支', en: 'Integrate Feature to Main', descZh: '完整扫描、真实检查与独立审查交付闭环。', descEn: 'Full delivery loop with scan, check, and review.' },
  'draft-quick': { zh: '草稿快车道试改', en: 'Draft Fast-Lane Edit', descZh: '轻量试验模式，守住密钥与禁止直推底线。', descEn: 'Lightweight draft flow with secret and push guards.' },
  'external-pr-review': { zh: '外部 PR 安全审查', en: 'External PR Review', descZh: '供应链扫描、隔离验证与双门审阅。', descEn: 'Untrusted scan, sandbox verify, and dual-gate review.' },
  orient_integrate: { zh: '核对项目现状与分工', en: 'Orient & Snapshot', descZh: '盘点分支基线并推送必读规则。', descEn: 'Capture baseline and deliver mandatory rules.' },
  orient_draft: { zh: '记录草稿起点快照', en: 'Draft Snapshot', descZh: '记下开改前的仓库基线。', descEn: 'Record baseline state before draft edits.' },
  orient_external_pr: { zh: '外部 PR 状态核对', en: 'External PR Snapshot', descZh: '核对外部 PR 基线与隔离状态。', descEn: 'Capture external PR baseline.' },
  edit_impl: { zh: '受控修改代码', en: 'Implement in Lease', descZh: '在允许范围内完成代码修改。', descEn: 'Edit code inside allowed scope.' },
  edit_draft: { zh: '快速试验修改', en: 'Draft Code Edit', descZh: '在草稿车道中验证思路。', descEn: 'Iterate quickly in draft lane.' },
  hygiene_and_secret_gate: { zh: '密钥与目录卫士', en: 'Hygiene & Secret Gate', descZh: '拦截 .env、密钥前缀与未跟踪杂乱文件。', descEn: 'Blocks secrets, .env files, and untracked clutter.' },
  untracked_hygiene: { zh: '工作区整洁度门禁', en: 'Workspace Hygiene Gate', descZh: '检查是否存在未清理的临时杂乱文件。', descEn: 'Checks for untracked workspace clutter.' },
  secret_and_push_guard: { zh: '草稿密钥与误推底线', en: 'Draft Secret & Push Floor', descZh: '严防密钥泄漏与误推保护分支。', descEn: 'Blocks secret leaks and protected pushes.' },
  verify_code: { zh: '运行验证', en: 'Real Verification Run', descZh: '执行已登记测试或槽位命令并签发凭证。', descEn: 'Executes configured check slot and emits proof.' },
  human_or_review_gate: { zh: '独立审查与拍板', en: 'Review & Human Decision', descZh: '对照机器实证把关，未通过打回修改。', descEn: 'Review or human approval; rewinds on failure.' },
  review_approval: { zh: '独立审查与拍板门禁', en: 'Review Approval Gate', descZh: '需要独立审查或人类确认。', descEn: 'Requires review or human approval.' },
  land_integrate: { zh: '安全合入目标分支', en: 'Land Safely', descZh: '集齐凭证后通过安全出口合入。', descEn: 'Lands verified changes after invariants pass.' },
  untrusted_static_scan: { zh: '外部 PR 安全扫描', en: 'Untrusted Static Scan', descZh: '扫描外部 PR 中的可疑脚本与依赖风险。', descEn: 'Scans untrusted PR changes for risks.' },
  sandboxed_or_ci_verify: { zh: '隔离环境检查', en: 'Sandboxed Check', descZh: '在隔离环境或 CI 核验外部改动。', descEn: 'Verifies external PR in sandbox or CI.' },
  review_behavior_b1: { zh: '行为门审查', en: 'Behavior Review', descZh: '核对外部 PR 行为边界与测试覆盖。', descEn: 'Checks behavioral correctness.' },
  review_structure_b2: { zh: '结构门审查', en: 'Structure Review', descZh: '核对代码结构、复杂度与依赖约束。', descEn: 'Checks structural quality.' },
  maintainer_decision: { zh: '维护者最终裁决', en: 'Maintainer Decision', descZh: '确认合入或打回外部 PR。', descEn: 'Final maintainer decision.' },
  waiver: { zh: '申请豁免门禁', en: 'Gate Waiver', descZh: '人工核查机器证据后决定放行或打回。', descEn: 'Human review for gate waiver.' },
  approval: { zh: '高风险人工拍板', en: 'Human Approval', descZh: '高风险动作等待人类拍板确认。', descEn: 'High-risk action awaiting approval.' },
  'pf.git.snapshot': { zh: '读取仓库快照', en: 'Git Snapshot', descZh: '采集分支与范围摘要。', descEn: 'Captures branch and scope digest.' },
  'pf.workspace.edit': { zh: '工作区编辑', en: 'Workspace Edit', descZh: '核对改动边界并记录编辑次数。', descEn: 'Validates boundaries and records edits.' },
  'pf.verify.hygiene_and_secrets': { zh: '密钥与目录扫描', en: 'Hygiene & Secret Scan', descZh: '扫描密钥模式与工作区整洁度。', descEn: 'Scans secrets and hygiene.' },
  'pf.verify.run': { zh: '检查槽位执行', en: 'Check Slot Runner', descZh: '安全运行已绑定的测试槽位或命令。', descEn: 'Executes bound slot or command safely.' },
  'pf.review.gate': { zh: '审查与拍板门卫', en: 'Review Gate', descZh: '核验独立审查证据或发起人类拍板。', descEn: 'Checks review or opens approval.' },
  'pf.git.land': { zh: '安全合入出口', en: 'Safe Land Exit', descZh: '校验全套凭证后合入。', descEn: 'Verifies all proofs before landing.' },
  'pf.verify.draft_floor': { zh: '草稿底线扫描', en: 'Draft Floor Scanner', descZh: '检查密钥泄漏与保护分支推送。', descEn: 'Checks secrets and protected pushes.' },
};

export const STATUS_LABELS = {
  done: { zh: '已通过', en: 'Done', tone: 'good' },
  passed: { zh: '已通过', en: 'Passed', tone: 'good' },
  verified: { zh: '已核实', en: 'Verified', tone: 'good' },
  approved: { zh: '已批准', en: 'Approved', tone: 'good' },
  completed: { zh: '已完成', en: 'Completed', tone: 'good' },
  ok: { zh: '正常', en: 'OK', tone: 'good' },
  satisfied: { zh: '已满足', en: 'Satisfied', tone: 'good' },
  active: { zh: '执行中', en: 'Active', tone: 'accent' },
  pending: { zh: '待执行', en: 'Pending', tone: 'muted' },
  disabled: { zh: '已停用', en: 'Disabled', tone: 'muted' },
  discarded: { zh: '已丢弃', en: 'Discarded', tone: 'muted' },
  expired: { zh: '已过期', en: 'Expired', tone: 'muted' },
  aborted: { zh: '已中止', en: 'Aborted', tone: 'bad' },
  awaiting_human: { zh: '等待拍板', en: 'Awaiting You', tone: 'warn' },
  missing: { zh: '待满足', en: 'Missing', tone: 'warn' },
  warn: { zh: '提醒', en: 'Warning', tone: 'warn' },
  failed: { zh: '未通过', en: 'Failed', tone: 'bad' },
  denied: { zh: '已拒绝', en: 'Rejected', tone: 'bad' },
  blocked: { zh: '硬拦截', en: 'Blocked', tone: 'bad' },
  allow: { zh: '放行', en: 'Allow', tone: 'good' },
  require_approval: { zh: '需拍板', en: 'Needs Approval', tone: 'warn' },
};

export const UI_TEXT = {
  zh: {
    brandSub: '工程流工作台', grpWs: '工作区', grpView: '视图', grpRuns: '运行任务',
    navRun: '运行台', navBuilder: '流程与规则', navTemplates: '模板与槽位',
    sseLive: '实时同步', sseOff: '重连中', hookGuideBtn: '挂载钩子', mcpBtn: 'MCP',
    themeDark: '深色', themeLight: '浅色', parallelWarn: '另有 {n} 个平行任务',
    signInTitle: '需要通过终端链接进入工作台',
    signInDesc: '在终端运行 pf ui 并打开带 #token= 的本地链接。',
    noRunsOpt: '暂无任务', footerNote: '~/.project-forge · 零侵入',
  },
  en: {
    brandSub: 'Engineering Workbench', grpWs: 'Workspaces', grpView: 'Views', grpRuns: 'Runs',
    navRun: 'Run Monitor', navBuilder: 'Flow & Rules', navTemplates: 'Templates & Slots',
    sseLive: 'Live SSE', sseOff: 'Reconnecting', hookGuideBtn: 'Hook Setup', mcpBtn: 'MCP',
    themeDark: 'Dark', themeLight: 'Light', parallelWarn: '{n} parallel runs',
    signInTitle: 'Terminal link required',
    signInDesc: 'Run pf ui in your terminal and open the #token= URL.',
    noRunsOpt: 'No runs yet', footerNote: '~/.project-forge · Zero clutter',
  },
};

export function tr(lang, key, vars = null) {
  let s = (UI_TEXT[lang] || UI_TEXT.zh)[key] || UI_TEXT.zh[key] || key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
