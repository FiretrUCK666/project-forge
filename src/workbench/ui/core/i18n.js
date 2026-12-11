// Bilingual dictionary (default: zh) + complete plain-Chinese catalog for workflows, steps, rules, and grades.

export const RULE_KINDS = [
  { id: 'require_read', zh: '先读文档', en: 'Require Read Doc', descZh: '动这片区域前，AI 必须先读完指定的必读文档，避免瞎改踩坑。', descEn: 'AI must read the specified document before modifying this area.', reqLabelZh: '必读文档路径（如 docs/TDD.md）', reqLabelEn: 'Document path (e.g. docs/TDD.md)' },
  { id: 'require_check', zh: '必过检查', en: 'Require Check', descZh: '提交或完成前，必须跑通指定的脚本或测试，不靠口头保证。', descEn: 'Specified verification command or test must pass before finishing.', reqLabelZh: '检查脚本/命令（如 npm test）', reqLabelEn: 'Check command (e.g. npm test)' },
  { id: 'require_skill', zh: '必用技能', en: 'Require Skill', descZh: '碰到指定目录或任务时，必须先激活并遵守对应的技能规范。', descEn: 'Matching area or action requires activating the named skill.', reqLabelZh: '技能名称（如 dev-edit）', reqLabelEn: 'Skill name (e.g. dev-edit)' },
  { id: 'forbid_target', zh: '严禁触碰', en: 'Forbid Target', descZh: '禁止修改、删除或调用敏感路径与高危工具，直接硬拦。', descEn: 'Strictly forbids editing, deleting, or invoking the matched target.', reqLabelZh: '禁止原因或替代路径', reqLabelEn: 'Reason or safe alternative' },
  { id: 'require_approval', zh: '暂停问人', en: 'Require Human Approval', descZh: '遇到高危动作或一次改动文件过多时暂停，等人类看清证据再拍板。', descEn: 'Pause and ask a human to review machine facts before continuing.', reqLabelZh: '触发阈值（如改动超 5 个文件）', reqLabelEn: 'Trigger threshold (e.g. > 5 files)' },
  { id: 'warn_only', zh: '温和提醒', en: 'Gentle Reminder', descZh: '不阻断流程，但把大白话注意事项推送给 AI 并记入审计账本。', descEn: 'Injects a plain reminder and records an audit entry without blocking.', reqLabelZh: '提醒内容', reqLabelEn: 'Reminder note' },
  { id: 'bounded_loop', zh: '有界重试', en: 'Bounded Retry', descZh: '同一处失败最多自动重试 N 次，超过上限立刻停下交给人处理。', descEn: 'Cap automatic retries at N attempts before escalating to a human.', reqLabelZh: '最大重试次数（如 3）', reqLabelEn: 'Max retry count (e.g. 3)' },
];

export const ENFORCEMENT_GRADES = {
  sandbox_lock: { zh: '物理沙盒锁', en: 'Sandbox Lock', tone: 'good', descZh: '在隔离阶段沙盒内运行，物理上无法绕过规则与安全出口。', descEn: 'Running inside an isolated stage sandbox with non-bypassable exits.' },
  hook_enforced: { zh: '钩子硬拦截', en: 'Hook Enforced', tone: 'accent', descZh: '已收到 pf guard 钩子心跳，能直接拦截编辑、写入和危险命令。', descEn: 'pf guard hook heartbeat detected; native edit and shell actions are enforced.' },
  tool_guardrail: { zh: '仅工具护栏（编辑器直改暂未拦住）', en: 'Tool Guardrail Only (Direct edits unguarded)', tone: 'warn', descZh: '纯 MCP 模式下可守住工作流与合入出口，但编辑器内置直改尚未挂载 pf guard 钩子。', descEn: 'Pure MCP guards workflow exits, but native editor edits need the 5-line pf guard hook.' },
  advisory: { zh: '推送提醒', en: 'Advisory Push', tone: 'warn', descZh: '以主动推送方式提醒 AI 并记录审计，不物理阻断。', descEn: 'Pushes guidance and logs to audit without hard blocking.' },
};

export const ITEM_CATALOG = {
  'integrate-feature': { zh: '正式合入代码到主分支', en: 'Integrate Feature to Main', descZh: '带完整安全扫描、真跑测试与人工审查的标准交付主流程。', descEn: 'Full delivery loop with secret scan, real test verification, and review.' },
  'draft-quick': { zh: '草稿快车道试改', en: 'Draft Fast-Lane Edit', descZh: '轻量试验分支，只保留密钥与危险推送底线，方便快速验证想法。', descEn: 'Lightweight draft flow keeping only secret and push safety floors.' },
  'external-pr-review': { zh: '外部 PR 安全审查', en: 'External PR Security Review', descZh: '先做静态供应链扫描，再分行为和结构双门审阅，最后维护者拍板。', descEn: 'Untrusted static scan followed by behavior/structure review and maintainer decision.' },
  orient_integrate: { zh: '核对项目现状与分工', en: 'Orient & Snapshot', descZh: '盘点当前分支、变更范围和必读规则，防止盲目下手。', descEn: 'Capture repository snapshot, risk scope, and mandatory rules.' },
  orient_draft: { zh: '记录草稿起点快照', en: 'Draft Baseline Snapshot', descZh: '记下开改前的仓库基线，方便随时回滚对比。', descEn: 'Record baseline repository state before draft edits.' },
  orient_external_pr: { zh: '盘点外部 PR 基本面', en: 'Inspect External PR Scope', descZh: '核查外部提交来源、改动路径和潜在高危触点。', descEn: 'Inspect PR origin, touched paths, and elevated risk surfaces.' },
  edit_impl: { zh: '在隔离区编写与修改代码', en: 'Implement in Sandbox', descZh: '在允许范围内完成代码修改，不污染主分支工作区。', descEn: 'Apply code edits within allowed boundaries.' },
  edit_draft: { zh: '快速试验修改', en: 'Draft Code Edit', descZh: '在草稿车道中快速调整文件与验证思路。', descEn: 'Iterate quickly inside the draft lane.' },
  hygiene_and_secret_gate: { zh: '隐私与密钥防泄漏门禁', en: 'Privacy & Secret Gate', descZh: '拦截 .env、真实密钥前缀与杂乱临时文件，防止泄密进仓库。', descEn: 'Blocks secrets, .env files, and untracked clutter before verification.' },
  secret_and_push_guard: { zh: '草稿密钥与误推底线', en: 'Draft Secret & Push Floor', descZh: '即使在草稿模式也严防密钥外泄或误推主分支。', descEn: 'Keeps secret leak and unsafe push blocks active even in draft lane.' },
  verify_code: { zh: '真实运行验证', en: 'Real Verification Run', descZh: '真实执行项目测试与构建检查，拿到内核签发的可信通过凭证。', descEn: 'Executes real tests and checks to emit kernel-verified proof.' },
  human_or_review_gate: { zh: '人工审查与拍板', en: 'Review & Human Decision', descZh: '由独立审查者或你本人对照机器事实做最终把关。', descEn: 'Independent reviewer or human confirms machine-verified evidence.' },
  land_integrate: { zh: '安全合入目标分支', en: 'Land Change Safely', descZh: '集齐所有必需凭证后，通过安全出口提交并合入主分支。', descEn: 'Lands verified work once every mandatory invariant is satisfied.' },
  untrusted_static_scan: { zh: '不可信代码静态扫描', en: 'Untrusted Static Scan', descZh: '在运行任何脚本前，先扫恶意钩子、供应链后门和异常权限。', descEn: 'Scans external PR diffs for supply-chain traps before execution.' },
  sandboxed_or_ci_verify: { zh: '隔离沙盒或 CI 验证', en: 'Sandboxed / CI Check', descZh: '只在隔离环境跑外部代码验证，绝不污染本机环境。', descEn: 'Runs untrusted verification strictly inside isolated environments.' },
  review_behavior_b1: { zh: '行为与边界审查', en: 'Behavior Review (B1)', descZh: '核对改动是否真解决需求、有没有破坏已有功能。', descEn: 'Checks functional correctness and regressions.' },
  review_structure_b2: { zh: '结构与规范审查', en: 'Structure Review (B2)', descZh: '检查模块边界、复杂度与项目工程约定，不通过自动打回。', descEn: 'Checks architecture boundaries and cleanliness.' },
  maintainer_decision: { zh: '维护者最终拍板', en: 'Maintainer Final Decision', descZh: '汇总扫描和双门审阅证据，由维护者确认合入或退回。', descEn: 'Maintainer makes the final merge or reject decision.' },
  untracked_hygiene: { zh: '工作区整洁度检查', en: 'Workspace Hygiene Check', descZh: '确保没有误夹带的构建垃圾或未跟踪临时文件。', descEn: 'Ensures no stray build or temporary files leak into commits.' },
  review_approval: { zh: '独立审查通过凭证', en: 'Review Approval Proof', descZh: '必须拿到有效审查通过事实才允许进入合入阶段。', descEn: 'Requires a valid review approval fact before landing.' },
  draft_secret_and_push_floor: { zh: '草稿安全底线门禁', en: 'Draft Safety Floor', descZh: '草稿车道不可豁免的最低密钥与推送防线。', descEn: 'Non-waivable minimum secret and push protection for draft runs.' },
  'pf.git.snapshot': { zh: '读取仓库快照', en: 'Git Snapshot', descZh: '采集分支、文件改动和基线指纹。', descEn: 'Collects branch, diff, and baseline digest.' },
  'pf.workspace.edit': { zh: '工作区编辑能力', en: 'Workspace Edit', descZh: '记录受控范围内的代码修改动作。', descEn: 'Tracks controlled code modifications.' },
  'pf.verify.hygiene_and_secrets': { zh: '隐私与密钥扫描器', en: 'Hygiene & Secret Scanner', descZh: '扫描密钥模式与工作区残留文件。', descEn: 'Scans secrets and workspace hygiene.' },
  'pf.verify.run': { zh: '真实测试执行器', en: 'Verification Runner', descZh: '在受限命令边界内真实运行测试。', descEn: 'Executes bounded verification commands.' },
  'pf.review.gate': { zh: '审查与拍板门卫', en: 'Review Gate', descZh: '核验审查结论或发起人类拍板请求。', descEn: 'Checks review evidence or opens human interrupt.' },
  'pf.git.land': { zh: '安全合入出口', en: 'Safe Land Exit', descZh: '校验全部凭证后执行合入动作。', descEn: 'Verifies all proofs before landing.' },
  'pf.verify.draft_floor': { zh: '草稿底线扫描器', en: 'Draft Floor Scanner', descZh: '检查密钥泄漏与禁止直推主干。', descEn: 'Checks secret leaks and protected pushes.' },
};

export const STATUS_LABELS = {
  done: { zh: '已完成', en: 'Done', tone: 'good' },
  passed: { zh: '已通过', en: 'Passed', tone: 'good' },
  verified: { zh: '已核实', en: 'Verified', tone: 'good' },
  approved: { zh: '已批准', en: 'Approved', tone: 'good' },
  completed: { zh: '已全部完成', en: 'Completed', tone: 'good' },
  active: { zh: '进行中', en: 'Running', tone: 'accent' },
  pending: { zh: '待执行', en: 'Pending', tone: 'muted' },
  awaiting_human: { zh: '等你拍板', en: 'Awaiting You', tone: 'warn' },
  missing: { zh: '尚未通过', en: 'Missing', tone: 'warn' },
  warn: { zh: '需提醒', en: 'Warning', tone: 'warn' },
  failed: { zh: '未通过', en: 'Failed', tone: 'bad' },
  denied: { zh: '已拒绝', en: 'Rejected', tone: 'bad' },
  blocked: { zh: '已拦截', en: 'Blocked', tone: 'bad' },
  allow: { zh: '预计放行', en: 'Would Allow', tone: 'good' },
  require_approval: { zh: '需要你拍板', en: 'Needs Approval', tone: 'warn' },
};

export const UI_TEXT = {
  zh: {
    brandSub: '确定性治理工作台', grpNow: '现在在干嘛', grpManage: '怎么管 AI', grpCheck: '试一试与查账',
    navFocus: '今日聚焦', navApprovals: '待我拍板', navPipeline: '流程与因果图',
    navStudio: '规则与积木工坊', navDryrun: '先试跑看看', navAudit: '历史与账本',
    sseLive: '实时同步中', sseOff: '重连中', hookGuideBtn: '查看 5 行接入法',
    themeDark: '深色', themeLight: '浅色', urgentPending: '有事项等你处理：', urgentAction: '立即去处理 →',
    parallelWarn: '注意：另有 {n} 个平行对话', signInTitle: '需要验证链接才能进入工作台',
    signInDesc: '为保护本地安全，工作台不存放长期会话，请在终端运行 `pf ui` 并用生成的带令牌链接打开。',
    allWorkspaces: '选择项目文件夹', allRuns: '切换对话任务', noRunsOpt: '暂无进行中的对话',
    footerNote: '零暗箱扫描 · 状态存本机 ~/.project-forge',
  },
  en: {
    brandSub: 'Deterministic Governance', grpNow: 'Right Now', grpManage: 'Govern AI', grpCheck: 'Simulate & Audit',
    navFocus: 'Today Focus', navApprovals: 'Approvals', navPipeline: 'Flow & Causal Graph',
    navStudio: 'Rules & Studio', navDryrun: 'Dry-Run Simulator', navAudit: 'History & Audit',
    sseLive: 'Live Sync', sseOff: 'Reconnecting', hookGuideBtn: '5-Line Hook Setup',
    themeDark: 'Dark', themeLight: 'Light', urgentPending: 'Action needed: ', urgentAction: 'Handle now ->',
    parallelWarn: 'Note: {n} other parallel runs', signInTitle: 'Verified launch link required',
    signInDesc: 'Run `pf ui` in your terminal and open the generated one-time link.',
    allWorkspaces: 'Workspace', allRuns: 'Conversation Run', noRunsOpt: 'No active runs yet',
    footerNote: 'Zero hidden scans · Local ~/.project-forge',
  },
};

export function tr(lang, key, vars = null) {
  let s = (UI_TEXT[lang] || UI_TEXT.zh)[key] || UI_TEXT.zh[key] || key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
