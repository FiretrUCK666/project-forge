/**
 * handoff-package.mjs —— 角色边界单一真源（ROLE_BOUNDARY）与 `--handoff` 薄兼容交接锚点生成器。
 */

import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { buildContextBrief, extractDocPaths } from './context-brief.mjs'
import { formatConcurrencyRadarLines, projectConcurrencyRadar } from './concurrency-radar.mjs'
import { extractCriteria } from './criteria-lock.mjs'
import { parseDocFrontmatter } from './docs.mjs'
import { posixPath, readTextSafe } from './git.mjs'
import { nextReviewRound } from './ledger.mjs'
import { scanLines } from './markdown-scan.mjs'
import { resolvePlanBootstrapDirOrder, resolvePrimaryPlanDocOrder } from './master-criteria-sync.mjs'
import { parseAgentsProfile, readAgentsPrincipleLines } from './profile.mjs'
import { readPreInitState, trimHandoffProjectionBlocks } from './session-state.mjs'
import { getVisualBriefSummary } from './visual-brief.mjs'

const RECEIPT_LINES = Object.freeze([
  'conclusion: <pass | fail | blocked>',
  'head_sha: <7~40 位提交哈希>',
  'key_evidence: <核心验证命令与通过摘要>',
  'remaining_risks: <无 | 遗留风险与影响范围>',
  'next_action: <建议下一步动作>',
])

const ROLE_ALIASES = Object.freeze({ impl: 'implementer', review: 'reviewer', planner: 'plan', critic: 'critique' })
export const ORIENT_CANONICAL_ROLES = Object.freeze(['implementer', 'reviewer', 'critique', 'plan', 'explore'])

/** 将 `--role` 规范化为权威角色名（兼容 `impl`/`review`/`planner`/`critic` 别名），非法值返回 null。 */
export function normalizeOrientRole(rawRole) {
  const clean = String(rawRole ?? '').trim().toLowerCase()
  if (!clean) return null
  const mapped = ROLE_ALIASES[clean] ?? clean
  return ORIENT_CANONICAL_ROLES.includes(mapped) ? mapped : null
}

/** 各角色的权威边界定义（供 `flow orient` 与 `--handoff` 共享单一真源）。 */
export const ROLE_BOUNDARY = Object.freeze(Object.fromEntries([
  ['explore', '只读探索者', 'dev-explore', ['dev-explore'], '只负责按需测绘仓库架构、模块边界与文档切片。', ['在探索阶段修改源码、配置或规划文档', '用主观猜想替代实际定位结果'], '**交回来要说清**：核心入口与可复用模块、依赖边界与影响面。'],
  ['plan', '规划设计者', 'dev-plan', ['dev-plan'], '只负责收敛需求、冻结 C1..Cn 验收标准与编写 PRD/SPEC/Todo，不参与实现。', ['多代理模式下兼任同一任务实施者', '保留未清空待拍板或 `<待填>` 强行过审'], '**交回来要说清**：文档路径、冻结 `C1..Cn`、门型与待 Critique 清单。'],
  ['critique', '规划内审者', 'dev-plan', ['dev-plan'], '只负责独立只读挑规划缺陷（`critique-scope` + 事实核对），不替规划者改文档。', ['与规划作者同一主体或 Round 2+ 复用上下文', '直接修改待审 SPEC/PRD/Todo 正文'], '**交回来要说清**：逐条结论（`pass`/`reject`）、隐患与停损状态。'],
  ['implementer', '实现者', 'dev-edit', ['dev-edit', 'dev-flow'], '只负责把认领的验收标准落进代码，并在隔离实施位跑绿门禁。', ['自己合并或替自己做独立审查', '在主工作区直接改源码', '为了门禁变绿弱化判据'], '**交回来要说清**：验收标准落实情况、实测输出与提交 SHA。'],
  ['reviewer', '审查者', 'dev-review', ['dev-review', 'dev-flow'], '只负责对着冻结验收标准独立判断，不替实现者修代码。', ['复用上一轮上下文（Round 2+ 必换新子代理）', '在实现位里改文件', '拿不到实证就默认通过'], '**交回来要说清**：逐条判据结论、实跑验证输出与 Must/Should Fix 分列。'],
  ['coordinator', '协调者', 'dev-flow', ['dev-flow'], '只负责调度与验收，不代实现者提交、不代审查者下结论。', ['自己改业务代码', '替子代理补跑漏掉的流程', '把多个任务混进同一实施位'], '**汇报要说清**：任务阶段、卡点与下一步派发对象。'],
  ['human', '需要人拍板', 'dev-flow', ['dev-flow'], '涉及门禁弱化、停损解锁或外部凭据，须由人类裁决。', ['替人做决定', '绕过这一步继续往下走'], '**交回来要说清**：卡点选项、各自代价与推荐方案。'],
  ['default', '执行者', 'dev-flow', ['dev-flow'], '只做这一轮被交代的那一段，其余交给状态机驱动。', ['越过当前阶段做后面步骤', '未拿到实证就声称做完'], '**交回来要说清**：做了什么、实测输出、还剩什么。'],
].map(([k, label, sk, requiredSkills, scope, mustNot, report]) => [k, Object.freeze({
  label,
  skillPath: `.agents/skills/${sk}/SKILL.md`,
  requiredSkills: Object.freeze(requiredSkills),
  scope,
  mustNot: Object.freeze(mustNot),
  report,
})])))

function extractDesignSectionWithHeading(text) {
  const body = String(text ?? '').replace(/\r\n/g, '\n')
  const matches = [...body.matchAll(/^##\s*([^\n]*(?:设计方案|方案与契约|设计说明|技术方案|技术设计|接口契约)[^\n]*)\n([\s\S]*?)(?=^##\s|$(?![\s\S]))/gm)]
  if (matches.length === 0) return { text: '', heading: null }
  const content = matches.map((m) => m[2].replace(/<!--[\s\S]*?-->/g, '').replace(/\n{3,}/g, '\n\n').trim()).filter(Boolean).join('\n\n')
  return { text: content, heading: String(matches[0][1] ?? '').trim() || null }
}

function extractNonGoals(text) {
  const body = String(text ?? '').replace(/\r\n/g, '\n')
  const out = []
  const sec = /^#{2,3}\s+(?:[一二三四五六七八九十\d]+[、.]\s*)?(?:本期不做|明确不做|非目标|Non-Goals|明确边界与非目标)[^\n]*\n([\s\S]*?)(?=^#{2,3}\s|$(?![\s\S]))/mi.exec(body)?.[1]
  if (sec) {
    for (const line of sec.split('\n')) {
      const item = line.replace(/^\s*[-*]\s*/, '').trim()
      if (item && !item.startsWith('<!--') && !/^无$/.test(item)) out.push(item)
    }
  }
  for (const m of body.matchAll(/^-\s*\*\*(?:本期不做|明确不做|非目标|Non-Goals)\*\*\s*[:：]\s*(.+)$/gim)) {
    const item = m[1].trim()
    if (item && !out.includes(item)) out.push(item)
  }
  return out
}

function dedupNonGoals(rawGoals) {
  const seen = new Set()
  const out = []
  for (const g of rawGoals) {
    const frags = g.split(/[；;。、]|\s+and\s+/)
      .map((s) => s.replace(/^(?:不引入|不新增|不做|不改|不|勿|别)/, '').replace(/[（）()\s、，,。.]/g, ''))
      .filter((s) => s.length >= 3)
    const fresh = frags.filter((f) => ![...seen].some((k) => k.includes(f) || f.includes(k)))
    if (fresh.length === 0) continue
    for (const f of fresh) seen.add(f)
    out.push(g)
  }
  return out
}

function extractChecklistFallback(txt) {
  const strict = extractCriteria(txt)
  if (strict.length > 0) return strict
  const out = []
  for (const info of scanLines(String(txt ?? '').replace(/\r\n/g, '\n'))) {
    if (info.inFence) continue
    const m = /^- \[([ xX])\]\s+(.+)$/.exec(info.line.trim())
    if (m) out.push({ id: `C${out.length + 1}`, text: m[2].trim(), checked: m[1].toLowerCase() === 'x' })
  }
  return out
}

function resolveTaskCriteriaAndDocs(mainRoot, ledger) {
  const docRoots = mainRoot ? [mainRoot, ledger?.worktreePath ? join(mainRoot, ledger.worktreePath) : null].filter(Boolean) : []
  const pickDoc = (...cands) => cands.find((rel) => rel && docRoots.some((r) => existsSync(join(r, rel)))) ?? null
  const readDoc = (rel) => {
    if (!rel) return ''
    for (const r of docRoots) {
      if (existsSync(join(r, rel))) return readTextSafe(join(r, rel)) ?? ''
    }
    return ''
  }
  const prdRel = pickDoc(ledger?.prdFile, ledger?.archivedPrdFile, ledger?.privatePrdFile)
  const specRel = pickDoc(ledger?.specFile, ledger?.archivedSpecFile, ledger?.privateSpecFile)
  const todoRel = pickDoc(ledger?.todoFile, ledger?.archivedTodoFile, ledger?.privateTodoFile)
  const [prdText, specText, todoText] = [readDoc(prdRel), readDoc(specRel), readDoc(todoRel)]
  const pairs = { spec: [specText, specRel], todo: [todoText, todoRel], prd: [prdText, prdRel] }
  let criteria = []
  let sourceDoc = null
  for (const kind of resolvePrimaryPlanDocOrder(ledger)) {
    const [txt, rel] = pairs[kind]
    if (!txt) continue
    const list = extractCriteria(txt)
    if (list.length > 0) {
      criteria = list
      sourceDoc = rel
      break
    }
  }
  if (criteria.length === 0 && ledger?.planBootstrap === true) {
    const dirOrder = resolvePlanBootstrapDirOrder(ledger)
    const cands = (Array.isArray(ledger?.files) ? ledger.files : []).map((f) => posixPath(f).replace(/^\.\//, '')).filter((nf) => /^docs\/(?:specs|todo|prd)\/.*\.md$/.test(nf))
    for (const dirRel of dirOrder) {
      for (const r of docRoots) {
        if (!existsSync(join(r, dirRel))) continue
        try {
          for (const n of readdirSync(join(r, dirRel)).sort()) {
            if (n.endsWith('.md')) cands.push(`${dirRel}/${n}`)
          }
        } catch { /* ignore */ }
      }
    }
    for (const cand of [...new Set(dirOrder.flatMap((d) => cands.filter((p) => p.startsWith(`${d}/`))))]) {
      const list = extractCriteria(readDoc(cand))
      if (list.length > 0) {
        criteria = list
        sourceDoc = cand
        break
      }
    }
  }
  if (criteria.length === 0) {
    const remoteSources = [
      ...(Array.isArray(ledger?.issueContext) ? ledger.issueContext.map((i) => ({ text: i?.body || i?.summary || '', label: i?.number ? `issue#${i.number}` : 'issueContext' })) : []),
      ...(ledger?.prContext && typeof ledger.prContext === 'object' ? [{ text: ledger.prContext.body || ledger.prContext.summary || '', label: (ledger.prNumber ?? ledger.prContext.number) ? `pr#${ledger.prNumber ?? ledger.prContext.number}` : 'prContext' }] : []),
    ]
    for (const src of remoteSources) {
      const list = extractChecklistFallback(src.text)
      if (list.length > 0) {
        criteria = list
        sourceDoc = src.label
        break
      }
    }
  }
  if (!sourceDoc) sourceDoc = resolvePrimaryPlanDocOrder(ledger).map((k) => pairs[k]).find(([txt]) => txt)?.[1] ?? null
  return { prdRel, specRel, todoRel, prdText, specText, todoText, criteria, sourceDoc }
}

export function buildHandoff({ mainRoot = null, ledger = null, role: explicitRole = null, policy = null, headSha = null, ownerRole = null, profile = null, current = null } = {}) {
  const { prdRel, specRel, todoRel, prdText, specText, todoText, criteria, sourceDoc } = resolveTaskCriteriaAndDocs(mainRoot, ledger)
  const fmScopeFiles = [specText, todoText, prdText].flatMap((t) => {
    const sf = t ? parseDocFrontmatter(t)?.data?.scope_files : null
    return Array.isArray(sf) ? sf : []
  }).map((s) => String(s ?? '').trim()).filter(Boolean)
  const paths = [...new Set([...fmScopeFiles, ...extractDocPaths(specText), ...extractDocPaths(todoText), ...extractDocPaths(prdText)])]
  const nonGoals = dedupNonGoals([...extractNonGoals(specText), ...extractNonGoals(todoText), ...extractNonGoals(prdText)])
  const role = String(explicitRole ?? ownerRole ?? ledger?.ownerRole ?? ledger?.role ?? 'implementer')
  const taskId = ledger?.taskId ?? null
  const wtCand = mainRoot && ledger?.worktreePath ? join(mainRoot, ledger.worktreePath) : null
  const locateRoot = wtCand && existsSync(wtCand) ? wtCand : mainRoot
  const contextBrief = buildContextBrief(locateRoot, {
    paths,
    keywords: [taskId, parseDocFrontmatter(specText || todoText || prdText)?.data?.title, ...criteria.slice(0, 6).map((c) => c.text)].filter(Boolean),
    excludeFiles: [specRel, todoRel, prdRel, 'AGENTS.md'].filter(Boolean),
    limit: 3,
    budgetLines: 48,
    role,
  })
  const devProfile = mainRoot ? parseAgentsProfile(mainRoot) : null
  const commands = { quick: devProfile?.quickTest ?? null, smoke: devProfile?.smokeVerify ?? null, full: devProfile?.fullTest ?? null, mergeGate: devProfile?.mergeGate ?? null }
  const boundary = ROLE_BOUNDARY[role] ?? ROLE_BOUNDARY.default
  const orientRole = normalizeOrientRole(role) ?? 'implementer'
  const lines = [`# 交接锚点：${taskId ?? '(未知任务)'}`, '', `> 首步拉取实时状态：\`node ".agents/skills/dev-flow/scripts/flow.mjs" orient --task ${taskId ?? '<id>'} --role ${orientRole} --json\``, '']
  if (current?.phase) {
    lines.push('## 现在这一步', '', `阶段：\`${current.phase}\`${current.ownerRole ? `　由 \`${current.ownerRole}\` 负责` : ''}`)
    if (current.nextAction) lines.push('', current.nextAction)
    if (current.command) lines.push('', '```', current.command, '```')
    if (current.recordCommand) lines.push('', '```', current.recordCommand, '```')
    if ((current.blockingReasons ?? []).length > 0) lines.push('', `挡住它的原因：\`${current.blockingReasons.join('、')}\``)
    lines.push('', `**做完这一步，再跑一次 \`flow next --task ${taskId ?? '<任务号>'}\` 拿下一步。**`, '')
  }
  lines.push('## 你在做什么', '')
  if (criteria.length > 0) {
    lines.push(`认领 ${criteria.length} 条验收标准（来源：\`${sourceDoc}\`）：`, '', ...criteria.map((c) => `- [ ] **${c.id}**：${c.text}`))
  } else {
    lines.push('**没有登记验收标准。** 这不等于「随便做」——先把 SPEC 或 Todo 里的 `C1..Cn` 写出来再动手；')
  }
  lines.push('', '## 能改哪里', '', ...(paths.length > 0 ? paths.map((p) => `- \`${p}\``) : ['没有登记影响路径，动手前先定位。']))
  lines.push(`- 工作位：\`${role === 'reviewer' || role === 'human' ? (ledger?.reviewWorktreePath ?? `.worktrees/review-${taskId}`) : (ledger?.worktreePath ?? '(分支模式)')}\`（只准在隔离位改）| 分支 \`${ledger?.branch ?? '-'}\` @ \`${headSha ?? ledger?.baseSha ?? '-'}\``, '')
  const refNotes = [
    ...(Array.isArray(ledger?.issueContext) ? ledger.issueContext.filter((i) => i?.number).map((i) => `- Issue #${i.number}: ${i.title || i.summary || ''}`) : []),
    ...(ledger?.prContext?.number ? [`- PR #${ledger.prContext.number}: ${ledger.prContext.title || ledger.prContext.summary || ''}`] : []),
  ]
  if (refNotes.length > 0) lines.push('## 关联单据上下文', ...refNotes, '')

  const { text: design, heading: designHeading } = extractDesignSectionWithHeading(specText)
  const visibleDesign = ['explore', 'critic', 'critique'].includes(role) ? '' : design
  const designPointer = (visibleDesign && specRel && designHeading) ? `node .agents/skills/dev-explore/scripts/doc-locate.mjs --file "${specRel}" --section "${designHeading}"` : null
  if (visibleDesign) lines.push('## 怎么做（来自 SPEC 的设计方案）', '', (visibleDesign.split('\n').length > 24 || visibleDesign.length > 1500) && designPointer ? `- \`${designPointer}\`` : visibleDesign, '')
  if (contextBrief.evergreenToc.length > 0) lines.push('## 常青文档锚点', ...contextBrief.evergreenToc.map((d) => `- \`${d.path}\`: \`${d.locateCommand}\``), '')
  const fm = contextBrief.featureMap
  if (fm?.exists && !fm.corrupt) {
    const isArchRole = ['explore', 'plan', 'critique', 'critic'].includes(role)
    const fmLines = [
      ...(isArchRole && (fm.domainSummary?.length ?? 0) > 0 ? [`- 域总览：${fm.domainSummary.map((d) => `${d.id}(${d.featureCount})`).join('、')}`] : []),
      ...(!isArchRole && (fm.downstream?.length ?? 0) > 0 ? [`- 下游波及（1-hop）：${fm.downstream.map((n) => n.id).join('、')}`] : []),
      ...(fm.businessFlows?.length > 0 ? [`- 业务流：${fm.businessFlows.slice(0, 4).join('；')}`] : []),
      ...(fm.verificationTools?.length > 0 ? [`- 验证工具：${fm.verificationTools.slice(0, 4).map((t) => `[${t.id}] ${t.command || t.scriptPath || ''}`).join('；')}`] : []),
    ]
    if (fmLines.length > 0) lines.push('## 功能地图与验证工具', ...fmLines, '')
  }
  const cmdEntries = Object.entries(commands).filter(([, v]) => v && v !== 'none')
  if (cmdEntries.length > 0) lines.push('## 怎么算做完', ...cmdEntries.map(([k, v]) => `- \`${k}\`：\`${v}\``), '')
  if (nonGoals.length > 0) lines.push('## 不许顺手做什么', ...nonGoals.map((g) => `- ${g}`), '')

  const activeTopic = mainRoot ? readPreInitState(mainRoot, { taskId, slug: ledger?.slug, branch: ledger?.branch, worktreePath: ledger?.worktreePath }) : null
  const concurrencyRadar = mainRoot ? projectConcurrencyRadar(mainRoot, { currentTaskId: taskId, currentWorkRoot: locateRoot, currentFiles: paths, baseBranch: ledger?.baseBranch, baseSha: ledger?.baseSha }) : null
  const trimmedProjection = trimHandoffProjectionBlocks({
    skillLines: [`- 必读技能：\`${boundary.skillPath}\``, ...readAgentsPrincipleLines(mainRoot)],
    decisions: activeTopic?.decisions ?? [], deadEnds: activeTopic?.deadEnds ?? [], radarLines: formatConcurrencyRadarLines(concurrencyRadar),
  })
  lines.push('## 你的角色与边界', '', `**${boundary.label}**。${boundary.scope}`, ...trimmedProjection.lines, '', ...boundary.mustNot.map((n) => `- 不要${n}`), '', `下一步从账本查：\`node .agents/skills/dev-flow/scripts/flow.mjs next --task ${taskId ?? '<任务号>'}\`（状态在账本里，不在上下文里）。`, boundary.report, '')

  const rounds = Array.isArray(ledger?.rounds) ? ledger.rounds : []
  const last = rounds.length > 0 ? rounds[rounds.length - 1] : null
  const mustFix = Array.isArray(last?.mustFix) ? last.mustFix : []
  const shouldFix = Array.isArray(last?.shouldFix) ? last.shouldFix : []
  const blockers = Array.isArray(last?.blockers) ? last.blockers : []
  const legacyFindings = Array.isArray(last?.findings) ? last.findings : []
  const fmt = (f) => (typeof f === 'string' ? f : (f?.summary ?? f?.text ?? f?.message ?? f?.title ?? (f ? JSON.stringify(f) : '')))
  const reworkItems = [
    ...mustFix.map((f) => ({ severity: 'must', text: fmt(f) })),
    ...blockers.map((f) => ({ severity: 'blocker', text: fmt(f) })),
    ...shouldFix.map((f) => ({ severity: 'should', text: fmt(f) })),
    ...legacyFindings.map((f) => ({ severity: f?.severity === 'must' ? 'must' : 'should', text: fmt(f) })),
  ].filter((it) => it.text)
  const reworkFeedback = last ? { round: last.round ?? null, verdict: last.verdict ?? null, summary: last.summary ?? null, mustFix, shouldFix, blockers, totalCount: reworkItems.length } : null
  const fmtRework = (i) => `- [${i.severity === 'must' ? '必修' : (i.severity === 'blocker' ? '阻断' : '建议')}] ${i.text}`
  if (role === 'implementer' && last && (reworkItems.length > 0 || last.verdict === 'changes')) {
    lines.push(`## 上一轮返工意见（Round ${last.round ?? '?'}）`, ...reworkItems.slice(0, 20).map(fmtRework), '')
  }
  if (role === 'reviewer' || role === 'human') {
    const nextRound = nextReviewRound(ledger)
    lines.push('## 这一轮该看什么', '', `Round ${nextRound}。${nextRound >= 2 ? '**必须新建独立子代理**，严禁复用上一轮上下文。' : '首轮按冻结判据审。'}`)
    if (last?.headSha && headSha && last.headSha === headSha) lines.push('**当前 HEAD 与上一轮审查时相同**——先等实现者修复后再审。')
    if (reworkItems.length > 0) lines.push(...reworkItems.slice(0, 20).map(fmtRework))
    lines.push('**只对着判据判断**：验收标准是冻结的；先跑实证再按需 `--include-diff`。', '')
  }
  const gates = policy?.requiredGates ?? []
  if (gates.length > 0) {
    const map = { gate: 'mergeGate', full: 'fullTest', smoke: 'smokeVerify', quick: 'quickTest' }
    lines.push('## 这门改动的必过门', '', ...gates.map((g) => (profile?.[map[g]] && String(profile[map[g]]).trim() && String(profile[map[g]]).trim() !== 'none' ? `- \`${g}\` 档：\`${String(profile[map[g]]).trim()}\`` : `- \`${g}\` 档（没有对应命令，按验收基线跑）`)), '')
  }
  lines.push('> **CLI 可机械实证边界**：脚本仅证明状态机与命令实证，独立会话隔离与客观结论依赖**协调器调度前提**。', '', '## 回执格式（<= 15 行）', '```text', ...RECEIPT_LINES, '```', '')

  const visualBrief = mainRoot ? getVisualBriefSummary(mainRoot, { briefKey: ledger?.briefKey ?? null, taskId, masterPrdRel: prdRel }) : null
  const fields = {
    taskId, skillPath: boundary.skillPath, requiredSkills: [...(boundary.requiredSkills ?? ['dev-flow'])],
    sourceDoc, criteriaCount: criteria.length, criteria, paths, scopeFiles: fmScopeFiles, nonGoals, design: visibleDesign,
    ...(designPointer ? { designPointer } : {}), contextBrief, concurrencyRadar,
    activeTopic: activeTopic ? { topicId: activeTopic.topicId, decisions: activeTopic.decisions, deadEnds: activeTopic.deadEnds } : null,
    projectionBytes: trimmedProjection.bytes, visualBrief, explored: ledger?.explored ?? null, reworkFeedback,
    receiptTemplate: RECEIPT_LINES.join('\n'), commands, requiredGates: gates,
  }
  for (const [k, v] of [['relatedSlices', contextBrief.relatedSlices], ['evergreenToc', contextBrief.evergreenToc], ['otherEvergreenDocs', contextBrief.otherEvergreenDocs], ['totalEvergreenDocs', contextBrief.totalEvergreenDocs], ['featureMapContext', contextBrief.featureMap]]) {
    Object.defineProperty(fields, k, { value: v, enumerable: false, configurable: true })
  }
  return { role, prompt: `${lines.join('\n').trimEnd()}\n`, fields }
}
