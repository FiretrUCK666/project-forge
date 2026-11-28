/**
 * injections-data-collab-sync.mjs —— Issue #256 PR/MR/Issue 单源协同投影、无损条款表、
 * 五远端 PR 正文幂等刷新、实证阶段对比与 Frontmatter 结构化审计故障注入表。
 *
 * 自动被 `scripts/dev/injections-data.mjs` 发现加载；所有 `kit/skills/` 目标同步注入 `.agents/skills/`。
 */

export const INJECTIONS_COLLAB_SYNC = [
  {
    id: 'I_CS1',
    what: 'collab-render.mjs: formatChangeRef 退化输出 PR #N 导致跨平台错链',
    file: 'kit/skills/lib/collab-render.mjs',
    alsoDropIn: ['.agents/skills/lib/collab-render.mjs'],
    from: '    const prefix = String(prRefPrefix ?? \'#\').trim() || \'#\'\n    return `${prefix}${num}`',
    to: '    return `PR #${num}`',
    expect: 'C1：formatChangeRef 单源收敛五远端引用、claimTask 透传 prUrl 并消除全部 PR #N 与 Fixes #self',
  },
  {
    id: 'I_CS2',
    what: 'collab-render.mjs: sanitizeLosslessCell 恢复 120 字硬截断砍断反引号',
    file: 'kit/skills/lib/collab-render.mjs',
    alsoDropIn: ['.agents/skills/lib/collab-render.mjs'],
    from: 'export function sanitizeLosslessCell(raw) {\n  return String(raw ?? \'\')\n    .replace(/\\r?\\n/g, \' \')\n    .replace(/(?<!\\\\)\\|/g, \'\\\\|\')\n    .trim()\n}',
    to: 'export function sanitizeLosslessCell(raw) {\n  return String(raw ?? \'\').replace(/\\r?\\n/g, \' \').slice(0, 120).trim()\n}',
    expect: 'C2：renderLosslessCriteriaTable 两态表头无损渲染、零截断反引号与长清单原生折叠（FAIL 永顶置）',
  },
  {
    id: 'I_CS3',
    what: 'collab-render.mjs: renderLosslessCriteriaTable 在长 review 清单把 FAIL 一并折入 <details>',
    file: 'kit/skills/lib/collab-render.mjs',
    alsoDropIn: ['.agents/skills/lib/collab-render.mjs'],
    from: '  if (failList.length > 0) {\n    parts.push([...headerLines, ...failList.map(toRow)].join(\'\\n\'))',
    to: '  if (false && failList.length > 0) {\n    parts.push([...headerLines, ...failList.map(toRow)].join(\'\\n\'))',
    expect: 'C2：renderLosslessCriteriaTable 两态表头无损渲染、零截断反引号与长清单原生折叠（FAIL 永顶置）',
  },
  {
    id: 'I_CS4',
    what: 'plan-sync.mjs: 无轮次事件退回输出 Round 0',
    file: 'kit/skills/lib/plan-sync.mjs',
    alsoDropIn: ['.agents/skills/lib/plan-sync.mjs'],
    from: '  const roundNum = Number(round)\n  if (Number.isInteger(roundNum) && roundNum > 0) lines.push(`- 轮次：Round ${roundNum}`)',
    to: '  if (round != null) lines.push(`- 轮次：Round ${round}`)',
    expect: 'C3：plan-sync 去 Round 0、结构化 plan_critique、三态 role 推导、worktree 共享目录与陈旧 local-only 自愈',
  },
  {
    id: 'I_CS5',
    what: 'plan-sync.mjs: 禁用陈旧 local-only 账本自愈写回',
    file: 'kit/skills/lib/plan-sync.mjs',
    alsoDropIn: ['.agents/skills/lib/plan-sync.mjs'],
    from: '    if (derived.healedStaleLocalOnly && taskId && ledger) {',
    to: '    if (false && derived.healedStaleLocalOnly && taskId && ledger) {',
    expect: 'C3：plan-sync 去 Round 0、结构化 plan_critique、三态 role 推导、worktree 共享目录与陈旧 local-only 自愈',
  },
  {
    id: 'I_CS6',
    what: 'pr-template-hydrate.mjs: mergeRefreshedPrBody 覆盖纯手写无受管标题的 PR 正文',
    file: 'kit/skills/lib/pr-template-hydrate.mjs',
    alsoDropIn: ['.agents/skills/lib/pr-template-hydrate.mjs'],
    from: '  if (!hasManagedHeading && !hasPfState) {\n    return { body: normExisting, changed: false, skippedReason: \'unmanaged-custom-body\' }\n  }',
    to: '  if (false && !hasManagedHeading && !hasPfState) {\n    return { body: normExisting, changed: false, skippedReason: \'unmanaged-custom-body\' }\n  }',
    expect: 'C5：mergeRefreshedPrBody 围栏感知幂等刷新、保护手写段与自查勾选、纯手写零覆盖与 submit 自动刷新',
  },
  {
    id: 'I_CS7',
    what: 'pr-template-hydrate.mjs: mergeSelfCheckSection 重置人类已勾选 [x] 条目',
    file: 'kit/skills/lib/pr-template-hydrate.mjs',
    alsoDropIn: ['.agents/skills/lib/pr-template-hydrate.mjs'],
    from: '    if (parsed && !parsed.checked && existingChecked.has(parsed.label)) {',
    to: '    if (false && parsed && !parsed.checked && existingChecked.has(parsed.label)) {',
    expect: 'C5：mergeRefreshedPrBody 围栏感知幂等刷新、保护手写段与自查勾选、纯手写零覆盖与 submit 自动刷新',
  },
  {
    id: 'I_CS8',
    what: 'workflow-policy.mjs: 无 repoRoot/manifest 校验时盲目放行 .agents/skills/',
    file: 'kit/skills/lib/workflow-policy.mjs',
    alsoDropIn: ['.agents/skills/lib/workflow-policy.mjs'],
    from: '  if (rel.startsWith(\'.agents/skills/\') && !isManagedSkillsMirrorFile(rel, repoRoot)) return true',
    to: '  if (false && rel.startsWith(\'.agents/skills/\')) return true',
    expect: 'C6：PR 模板多目录探测、formatFileSample、去重关联文档、语义截断与 isOneWayBoundaryFile manifest 校验',
  },
  {
    id: 'I_CS9',
    what: 'empirical-artifacts.mjs: 丢失改前/改后双列并排对比表渲染',
    file: 'kit/skills/lib/empirical-artifacts.mjs',
    alsoDropIn: ['.agents/skills/lib/empirical-artifacts.mjs'],
    from: '    if (beforeImages.length > 0 && afterImages.length > 0) {\n      lines.push(\'\', \'| 改前实证 | 改后实证 |\', \'| --- | --- |\')',
    to: '    if (false && beforeImages.length > 0 && afterImages.length > 0) {\n      lines.push(\'\', \'| 改前实证 | 改后实证 |\', \'| --- | --- |\')',
    expect: 'C7：empirical-artifacts 支持 before:/after: 阶段前缀（护 Windows 盘符）、保留 5 列表与下方大图/双列并排对比',
  },
  {
    id: 'I_CS10',
    what: 'doc-audit-helpers.mjs: 放开机器字段 plan_critique 进入占位检查导致误报',
    file: 'kit/skills/dev-plan/scripts/doc-audit-helpers.mjs',
    alsoDropIn: ['.agents/skills/dev-plan/scripts/doc-audit-helpers.mjs'],
    from: '    if (MACHINE_FRONTMATTER_KEYS.has(k)) continue',
    to: '    if (false && MACHINE_FRONTMATTER_KEYS.has(k)) continue',
    expect: 'C8：doc-audit 结构化剥离 Frontmatter 机器字段与正文数学比较防误报，同时严拦真实尖括号占位',
  },
]
