// Bilingual dictionary (default: zh), 4-block pipeline catalog, 7-primitive rules, and complete status labels.

export const RULE_KINDS = [
  { id: 'require_read', zh: '先读文档', en: 'Require Read Doc', descZh: '动这片区域前，AI 必须先读完指定的必读文档，避免瞎改踩坑。', descEn: 'AI must read the specified document before modifying this area.', reqLabelZh: '必读文档路径（如 docs/TDD.md）', reqLabelEn: 'Document path (e.g. docs/TDD.md)' },
  { id: 'require_check', zh: '必过检查', en: 'Require Check', descZh: '提交或完成前，必须跑通指定的脚本或检查槽位（如 slot:test）。', descEn: 'Specified check command or slot (e.g. slot:test) must pass before finishing.', reqLabelZh: '检查槽位或命令（如 slot:test）', reqLabelEn: 'Check slot or command (e.g. slot:test)' },
  { id: 'require_skill', zh: '必用技能', en: 'Require Skill', descZh: '碰到指定目录或任务时，必须先激活并遵守对应的技能规范。', descEn: 'Matching area or action requires activating the named skill.', reqLabelZh: '技能名称（如 dev-edit）', reqLabelEn: 'Skill name (e.g. dev-edit)' },
  { id: 'forbid_target', zh: '严禁触碰', en: 'Forbid Target', descZh: '禁止修改、删除或调用敏感路径与高危工具，直接硬拦。', descEn: 'Strictly forbids editing, deleting, or invoking the matched target.', reqLabelZh: '禁止原因或替代路径', reqLabelEn: 'Reason or safe alternative' },
  { id: 'require_approval', zh: '暂停问人', en: 'Require Human Approval', descZh: '遇到高危动作或一次改动文件过多时暂停，等人类看清证据再拍板。', descEn: 'Pause and ask a human to review machine facts before continuing.', reqLabelZh: '触发阈值（如 5 表示超 5 个文件）', reqLabelEn: 'Threshold (e.g. 5 files)' },
  { id: 'warn_only', zh: '温和提醒', en: 'Gentle Reminder', descZh: '不阻断流程，但把大白话注意事项推送给 AI 并记入审计账本。', descEn: 'Injects a plain reminder and records an audit entry without blocking.', reqLabelZh: '提醒内容', reqLabelEn: 'Reminder note' },
  { id: 'bounded_loop', zh: '有界重试', en: 'Bounded Retry', descZh: '同一处失败最多自动重试 N 次，超过上限立刻停下交给人处理。', descEn: 'Cap automatic retries at N attempts before escalating to a human.', reqLabelZh: '最大重试次数（如 3）', reqLabelEn: 'Max retry count (e.g. 3)' },
];

export const BLOCK_TYPES = [
  { type: 'orient', capabilityId: 'pf.git.snapshot', role: 'coordinator', sandboxMode: 'read-only', emits: ['pf.integrate.oriented'], zh: '准备与读文档', en: 'Orient & Snapshot', descZh: '核对分支现状、推送必读文档并锁定基线。', descEn: 'Snapshot branch baseline and deliver required docs.' },
  { type: 'edit', capabilityId: 'pf.workspace.edit', role: 'implementer', sandboxMode: 'sandbox-write', emits: ['pf.impl.edited'], zh: '受控改代码', en: 'Controlled Edit', descZh: '按租约范围修改文件并核对目录边界。', descEn: 'Modify files inside lease globs and record scope.' },
  { type: 'verify', capabilityId: 'pf.verify.run', role: 'implementer', sandboxMode: 'read-only', emits: ['pf.verify.code_ok'], zh: '跑检查 / 槽位', en: 'Run Check Slot', descZh: '运行项目真实命令或逻辑槽位（slot:test/lint/build）。', descEn: 'Run real project verification command or check slot.' },
  { type: 'review', capabilityId: 'pf.review.gate', role: 'reviewer', sandboxMode: 'read-only', emits: ['pf.review.approved'], zh: '独立审查 / 拍板', en: 'Review & Gate', descZh: '要求独立审查或人工拍板核实，不通过打回重做。', descEn: 'Require independent review or human approval; rewind on reject.' },
];

export const ENFORCEMENT_GRADES = {
  sandbox_lock: { zh: '物理沙盒锁', en: 'Sandbox Lock', tone: 'good', descZh: '在隔离阶段沙盒内运行，物理上无法绕过规则与安全出口。', descEn: 'Running inside an isolated sandbox with non-bypassable exits.' },
  hook_enforced: { zh: '钩子硬拦截', en: 'Hook Enforced', tone: 'accent', descZh: '已收到 pf guard 钩子心跳，能直接拦截编辑、写入和危险命令。', descEn: 'pf guard hook heartbeat active; edit and shell actions enforced.' },
  tool_guardrail: { zh: '仅工具护栏', en: 'Tool Guardrail', tone: 'warn', descZh: '纯 MCP 护栏生效中；挂载 5 行 pf guard 钩子即可升级为硬拦截。', descEn: 'MCP guardrails active; add 5-line pf guard hook for hard blocks.' },
  advisory: { zh: '推送提醒', en: 'Advisory Push', tone: 'warn', descZh: '以主动推送方式提醒 AI 并记录审计，不物理阻断。', descEn: 'Advisory push and audit recording.' },
};

export const ITEM_CATALOG = {
  'integrate-feature': { zh: '正式合入代码到主分支', en: 'Integrate Feature to Main', descZh: '完整安全扫描、真跑测试与独立审查的标准交付闭环。', descEn: 'Full delivery loop with secret scan, real verification, and review.' },
  'draft-quick': { zh: '草稿快车道试改', en: 'Draft Fast-Lane Edit', descZh: '轻量试验模式，只守密钥泄漏与禁止直推主分支底线。', descEn: 'Lightweight draft flow keeping secret and push safety floors.' },
  'external-pr-review': { zh: '外部 PR 安全审查', en: 'External PR Review', descZh: '静态供应链扫描 -> 隔离验证 -> 行为与结构双门审阅。', descEn: 'Untrusted static scan -> sandboxed verify -> behavior/structure review.' },
  orient_integrate: { zh: '核对项目现状与分工', en: 'Orient & Snapshot', descZh: '盘点分支基线并推送必读规则，防止盲目下手。', descEn: 'Capture repository snapshot and deliver mandatory rules.' },
  orient_draft: { zh: '记录草稿起点快照', en: 'Draft Snapshot', descZh: '记下开改前的仓库基线。', descEn: 'Record baseline state before draft edits.' },
  edit_impl: { zh: '受控编写与修改代码', en: 'Implement in Lease', descZh: '仅在允许范围内完成代码修改。', descEn: 'Edit code inside allowed scope.' },
  edit_draft: { zh: '快速试验修改', en: 'Draft Code Edit', descZh: '在草稿车道中快速验证思路。', descEn: 'Iterate quickly in draft lane.' },
  hygiene_and_secret_gate: { zh: '隐私与密钥防泄漏门禁', en: 'Hygiene & Secret Gate', descZh: '拦截 .env、真实密钥前缀与未跟踪杂乱文件。', descEn: 'Blocks secrets, .env files, and untracked clutter.' },
  secret_and_push_guard: { zh: '草稿密钥与误推底线', en: 'Draft Secret & Push Floor', descZh: '严防密钥泄漏与误推保护分支。', descEn: 'Blocks secret leaks and protected pushes.' },
  verify_code: { zh: '真实运行验证', en: 'Real Verification Run', descZh: '真实执行已登记测试或槽位命令并签发凭证。', descEn: 'Executes configured test command/slot and emits proof.' },
  human_or_review_gate: { zh: '独立审查与拍板', en: 'Review & Human Decision', descZh: '对照机器实证做最终把关，未通过打回修改。', descEn: 'Independent review or human approval; rewinds on failure.' },
  land_integrate: { zh: '安全合入目标分支', en: 'Land Safely', descZh: '集齐所有必需凭证后通过安全出口合入。', descEn: 'Lands verified changes after all invariants pass.' },
  'pf.git.snapshot': { zh: '读取仓库快照', en: 'Git Snapshot', descZh: '采集分支、改动与代码范围哈希。', descEn: 'Captures branch, diff, and scope digest.' },
  'pf.workspace.edit': { zh: '工作区编辑能力', en: 'Workspace Edit', descZh: '核对改动边界并记录编辑次数。', descEn: 'Validates boundaries and records edits.' },
  'pf.verify.hygiene_and_secrets': { zh: '隐私与密钥扫描器', en: 'Hygiene & Secret Scan', descZh: '扫描密钥模式与工作区整洁度。', descEn: 'Scans secrets and workspace hygiene.' },
  'pf.verify.run': { zh: '真实检查执行器', en: 'Check Slot Runner', descZh: '无 shell 注入地运行已绑定的测试槽位或命令。', descEn: 'Executes bound slot or verify command safely.' },
  'pf.review.gate': { zh: '审查与拍板门卫', en: 'Review Gate', descZh: '核验独立审查证据或发起人类拍板。', descEn: 'Checks independent review or opens interrupt.' },
  'pf.git.land': { zh: '安全合入出口', en: 'Safe Land Exit', descZh: '校验全套凭证后执行提交合入。', descEn: 'Verifies all proofs before landing.' },
  'pf.verify.draft_floor': { zh: '草稿底线扫描器', en: 'Draft Floor Scanner', descZh: '检查密钥泄漏与保护分支推送。', descEn: 'Checks secrets and protected pushes.' },
};

export const STATUS_LABELS = {
  done: { zh: '已完成', en: 'Done', tone: 'good' },
  passed: { zh: '已通过', en: 'Passed', tone: 'good' },
  verified: { zh: '已核实', en: 'Verified', tone: 'good' },
  approved: { zh: '已批准', en: 'Approved', tone: 'good' },
  completed: { zh: '已全部完成', en: 'Completed', tone: 'good' },
  ok: { zh: '正常', en: 'OK', tone: 'good' },
  satisfied: { zh: '已满足', en: 'Satisfied', tone: 'good' },
  active: { zh: '生效中', en: 'Active', tone: 'accent' },
  pending: { zh: '待执行', en: 'Pending', tone: 'muted' },
  disabled: { zh: '已停用', en: 'Disabled', tone: 'muted' },
  discarded: { zh: '已丢弃', en: 'Discarded', tone: 'muted' },
  expired: { zh: '已过期', en: 'Expired', tone: 'muted' },
  aborted: { zh: '已中止', en: 'Aborted', tone: 'bad' },
  awaiting_human: { zh: '等你拍板', en: 'Awaiting You', tone: 'warn' },
  missing: { zh: '待满足', en: 'Missing', tone: 'warn' },
  warn: { zh: '提醒', en: 'Warning', tone: 'warn' },
  failed: { zh: '未通过', en: 'Failed', tone: 'bad' },
  denied: { zh: '已拒绝', en: 'Rejected', tone: 'bad' },
  blocked: { zh: '已拦截', en: 'Blocked', tone: 'bad' },
  allow: { zh: '预计放行', en: 'Would Allow', tone: 'good' },
  require_approval: { zh: '需要拍板', en: 'Needs Approval', tone: 'warn' },
};

export const UI_TEXT = {
  zh: {
    brandSub: '确定性执行工作台', grpWork: '工作区',
    navRun: '运行台', navBuilder: '流程与规则', navTemplates: '模板与复用',
    sseLive: '实时同步', sseOff: '重连中', hookGuideBtn: '挂载 5 行钩子',
    themeDark: '深色', themeLight: '浅色', urgentPending: '待处理：', urgentAction: '去拍板 →',
    parallelWarn: '另有 {n} 个平行任务', signInTitle: '需要通过终端链接进入工作台',
    signInDesc: '在终端运行 `pf ui` 并打开带 #token= 的本地链接即可安全进入（零持久化 Cookie）。',
    allWorkspaces: '选择项目', allRuns: '切换任务', noRunsOpt: '暂无任务记录',
    footerNote: '状态存 ~/.project-forge · 零侵入项目',
  },
  en: {
    brandSub: 'Deterministic Workbench', grpWork: 'Workspaces',
    navRun: 'Run Monitor', navBuilder: 'Flow & Rules', navTemplates: 'Templates & Slots',
    sseLive: 'Live SSE', sseOff: 'Reconnecting', hookGuideBtn: '5-Line Hook Setup',
    themeDark: 'Dark', themeLight: 'Light', urgentPending: 'Action needed: ', urgentAction: 'Handle now ->',
    parallelWarn: '{n} other active runs', signInTitle: 'Signed terminal link required',
    signInDesc: 'Run `pf ui` in your terminal and open the generated #token= URL.',
    allWorkspaces: 'Workspace', allRuns: 'Run', noRunsOpt: 'No runs yet',
    footerNote: 'Local ~/.project-forge · Zero repo clutter',
  },
};

export function tr(lang, key, vars = null) {
  let s = (UI_TEXT[lang] || UI_TEXT.zh)[key] || UI_TEXT.zh[key] || key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
