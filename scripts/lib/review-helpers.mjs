/**
 * review-helpers.mjs —— 交付体检的 CLI 参数解析、渲染辅助与治理 PRD 产物计划覆盖检查。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），由 scripts/review.mjs 调用。
 */

import { existsSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'

import { formatBoundedList, readTextSafe } from './text.mjs'
import { hasDecision } from './survey-questions.mjs'
import { AGENTS_MANAGED_MAX_BYTES, AGENTS_MAX_BYTES, measureAgentsBytes, parseMarkers } from './protocol.mjs'
import { detectTrackedBuildArtifacts } from './agents-defaults.mjs'
import { COMMAND_DISPLAY_MAX_BYTES, splitCommandSegments, truncateCommandForDisplay } from '../../kit/skills/lib/command-lex.mjs'
import { parseDocFrontmatter } from '../../kit/skills/lib/doc-frontmatter.mjs'
import { matchGlob } from '../../kit/skills/lib/git-core.mjs'
import { runBypassAudit, runBypassAuditAsync } from '../../kit/skills/lib/bypass-audit.mjs'

export const REVIEW_SCOPES = new Set([
  'git', 'agents', 'docs', 'artifacts', 'kit', 'license', 'secrets', 'ci', 'release', 'collaboration', 'ecosystem',
])

export async function inspectContract(root, facts) {
  try {
    const { contractHealth } = await import('../compose-agents.mjs')
    const health = await contractHealth(root, { facts })
    return { state: 'ok', health, error: null }
  } catch (error) {
    return {
      state: 'unavailable',
      health: null,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

/** 读目录名；读不到就返回空数组——「读不到」由别的判据报，这里不制造第二个报错。 */
export function readdirSyncSafe(dir) {
  try { return readdirSync(dir) } catch { return [] }
}

const PLACEHOLDER_NAME = /^(?:administrator|admin|root|user|default|ubuntu|ec2-user|vagrant|runner|builder|test-[a-z0-9._-]+)$/i
const PLACEHOLDER_EMAIL_DOMAIN = /@(?:localhost|example\.(?:com|org|net)|(?:[^@\s]+\.)?(?:local|localdomain|internal|example|invalid|test))$/i

/**
 * 系统占位署名：名字是系统/测试占位值，或邮箱落在本地或 RFC 2606 保留无效域名上。
 */
export function placeholderIdentity(name, email) {
  const hits = []
  if (typeof name === 'string' && PLACEHOLDER_NAME.test(name.trim())) hits.push(`署名是占位默认值「${name.trim()}」`)
  if (typeof email === 'string' && PLACEHOLDER_EMAIL_DOMAIN.test(email.trim())) hits.push(`邮箱落在本地或 RFC 2606 保留无效域名上（${email.trim()}）`)
  return hits
}

/** 构造 S4 交棒人话摘要（精确字节归属、已纳管设施、无损保留资产、既有规范冲突与自然使用建议）。 */
export function buildReviewHandoffBrief(facts, results = [], { agentsSizeInfo = null } = {}) {
  const agentsInfo = facts?.docs?.agents ?? null
  let sizeInfo = agentsSizeInfo
  if (!sizeInfo && agentsInfo?.file && facts?.target?.root) {
    const raw = readTextSafe(join(facts.target.root, agentsInfo.file))
    if (raw !== undefined) sizeInfo = measureAgentsBytes(raw)
  }
  const bytes = Number(sizeInfo?.bytes ?? agentsInfo?.bytes ?? 0)
  const managedBytes = Number(sizeInfo?.managedBytes ?? 0)
  const unmanagedBytes = Number(sizeInfo?.unmanagedBytes ?? 0)
  const customBytes = Number(sizeInfo?.customBytes ?? Math.max(0, bytes - managedBytes))
  const managedOversize = Boolean(sizeInfo?.managedOversize ?? (managedBytes > AGENTS_MANAGED_MAX_BYTES))
  const brownfieldOversize = Boolean(sizeInfo?.brownfieldOversize ?? (!managedOversize && bytes > AGENTS_MAX_BYTES && unmanagedBytes > 0))
  const agentsSummary = !agentsInfo?.file
    ? '尚未生成根 AGENTS.md 工程契约。'
    : managedOversize
      ? `${agentsInfo.file} 受管区当前 ${managedBytes}B 已超 ${AGENTS_MANAGED_MAX_BYTES}B 上限（总长 ${bytes}B，原手写正文 ${unmanagedBytes}B），请精简受管区或外置长篇架构至 docs/TDD.md。`
      : bytes > AGENTS_MAX_BYTES
        ? `${agentsInfo.file} 当前总长 ${bytes}B（受管区 ${managedBytes}B <= ${AGENTS_MANAGED_MAX_BYTES}B，项目自定义 ${customBytes}B，原手写正文 ${unmanagedBytes}B），已完整无损保留、未裁切任何原有章节（注意部分宿主上下文在 32KB 处存在截断风险）。`
        : `${agentsInfo.file} 当前总长 ${bytes}B（受管区 ${managedBytes}B <= ${AGENTS_MANAGED_MAX_BYTES}B，原手写正文 ${unmanagedBytes}B），体积合规。`
  const agentsBudget = {
    file: agentsInfo?.file ?? null,
    bytes,
    managedBytes,
    unmanagedBytes,
    customBytes,
    managedOversize,
    brownfieldOversize,
    summary: agentsSummary,
  }

  const addedOrManaged = []
  const okIds = new Set(results.filter((r) => r.level === 'ok').map((r) => r.id))
  const skillCount = facts?.kit?.installedSkills?.length ?? 0
  if (facts?.kit?.installed || facts?.kit?.manifestExists || skillCount > 0 || okIds.has('kit.ready')) {
    addedOrManaged.push(skillCount > 0 ? `.agents/skills/ 统一研发技能套件（${skillCount} 个技能）` : '.agents/skills/ 统一研发技能套件')
  }
  const regionCount = facts?.docs?.agentsMarkers?.regions?.length ?? 0
  if (agentsInfo?.file && (regionCount > 0 || okIds.has('agents.ready'))) {
    addedOrManaged.push(regionCount > 0 ? `${agentsInfo.file} 受管区间（${regionCount} 节）` : `${agentsInfo.file} 工程契约`)
  }
  const preservedOrDeferred = []
  if (facts?.docs?.tdd) addedOrManaged.push(`${facts.docs.tdd} 常青技术设计文档`)
  const workflows = facts?.docs?.workflows ?? []
  if (workflows.length > 0) {
    const rootDir = facts?.target?.root || facts?.target?.path || null
    const managedWf = []
    const existingWf = []
    for (const w of workflows) {
      const rawWf = rootDir ? readTextSafe(join(rootDir, '.github', 'workflows', w)) : undefined
      if (rawWf !== undefined && /project-forge:\s*(?:generated|begin)\b/.test(rawWf)) {
        managedWf.push(`.github/workflows/${w}`)
      } else {
        existingWf.push(`.github/workflows/${w}`)
      }
    }
    if (managedWf.length > 0) {
      addedOrManaged.push(`CI 工作流（${formatBoundedList(managedWf, { maxItems: 6, maxChars: 360 })}）`)
    }
    if (existingWf.length > 0) {
      preservedOrDeferred.push(`存量 CI 工作流（${formatBoundedList(existingWf, { maxItems: 6, maxChars: 360 })}）`)
    }
  }
  const hooksInstalled = Boolean(facts?.git?.hooks?.installed)
  const hooksConflict = Boolean(
    facts?.git?.hooks?.hasConflict
    || results.some((r) => r.id === 'git.hooks-conflict' || r.id === 'git.hooks.conflict-preserved'),
  )
  const hooksOptedOut = hasDecision(facts, 'no-git-hooks')
  if (hooksInstalled) {
    addedOrManaged.push('.githooks/pre-push 本地推送门禁')
  } else if (hooksOptedOut) {
    preservedOrDeferred.push('本地 Git Hook（已在「取舍」豁免 no-git-hooks，未安装 .githooks/pre-push）')
  } else if (hooksConflict) {
    preservedOrDeferred.push('既有本地 Git Hook（冲突保留，未覆盖）')
  }
  if (okIds.has('git.attributes') || facts?.ignores?.hasGitattributes) addedOrManaged.push('.gitattributes 与 Git 基线配置')

  if (agentsInfo?.file && bytes > AGENTS_MAX_BYTES && !managedOversize) {
    preservedOrDeferred.push(`既有超长 ${agentsInfo.file}（${bytes}B，原手写正文 ${unmanagedBytes}B，完整无损保留未裁切）`)
  }
  if (facts?.docs?.readme) preservedOrDeferred.push(`存量文档 ${facts.docs.readme}`)
  if (facts?.docs?.license) preservedOrDeferred.push(`存量许可证 ${facts.docs.license}`)
  if ((facts?.docs?.existingDesignDocs?.length ?? 0) > 0) {
    preservedOrDeferred.push(`存量架构/设计文档（${formatBoundedList(facts.docs.existingDesignDocs, { maxItems: 8, maxChars: 360 })}）`)
  }
  if ((facts?.kit?.customSkills?.length ?? 0) > 0) {
    const names = facts.kit.customSkills.map((s) => s?.dirName ?? s?.name ?? String(s)).filter(Boolean)
    if (names.length > 0) preservedOrDeferred.push(`项目自有技能（${formatBoundedList(names, { maxItems: 8, maxChars: 360 })}）`)
  }

  const existingConflicts = []
  if ((facts?.docs?.otherAiConventions?.length ?? 0) > 0) {
    existingConflicts.push(`并存 AI 约定文件（${facts.docs.otherAiConventions.join('、')}）——需确认其与 ${agentsInfo?.file ?? 'AGENTS.md'} 规则一致`)
  }
  const conflictIds = new Set([
    'agents.commands-stale', 'agents.tradeoff-contradiction', 'agents.do-not-edit-tracked-build',
    'agents.drifted', 'agents.broken', 'agents.skipped-by-heading', 'docs.tdd-drift', 'docs.architecture-map-stale',
  ])
  for (const r of results) {
    if (r.level === 'pending') {
      existingConflicts.push(`待定取舍（${r.decision ?? r.id}）：${r.title}`)
    } else if (conflictIds.has(r.id) && r.level !== 'ok') {
      existingConflicts.push(r.title)
    }
  }

  const howToStart = '现在直接提新需求或修 bug 即可（系统会按改动规模自动走对应研发流程，无需记住任何技能名或命令）；若后续想整理留置的大文档或并存规范，随时说一句「体检」或「整理」即可自动衔接全仓梳理（整理大文档严禁删减或概括有效业务条款，仅在经你确认后执行无损外置指针）。'

  return {
    agentsBudget,
    addedOrManaged,
    preservedOrDeferred,
    existingConflicts,
    howToStart,
  }
}

export function summarizeReviewResults(facts, results, opts = {}) {
  const by = (level) => results.filter((r) => r.level === level)
  const missing = by('missing')
  const pending = by('pending')
  const notice = by('notice')
  const ok = by('ok')
  const handoffBrief = buildReviewHandoffBrief(facts, results, opts)
  return {
    target: facts.target,
    maturity: facts.maturity,
    git: {
      capabilities: facts.git?.capabilities ?? null,
    },
    facts,
    results,
    missing,
    pending,
    notice,
    ok,
    handoffBrief,
    unscanned: results.filter((r) => r.verdictBlocked === true).map((r) => r.id),
    verdict: missing.length > 0 ? 'missing'
      : pending.length > 0 ? 'pending'
        : notice.length > 0 ? 'notice' : 'ok',
  }
}

export function renderRef(ref) {
  if (!ref) return ''
  return `\n        读：\`${ref.file}\` 的「${ref.section}」`
}

export function reviewHelpText(scopesSet) {
  return [
    '用法：node scripts/review.mjs [目标目录] [选项]',
    '',
    '  --scope=git,agents,docs  只验这几面（逗号分隔）',
    `                           可用：${[...scopesSet].join(', ')}`,
    '  --strict                 把「待定」也算没通过（CI 用）',
    '  --json                   输出机器可读的结果',
    '  --out <file>             将结果以 UTF-8 无 BOM 原子写入文件（替代标准输出）',
    '',
    '三档结论：缺（会出事）/ 待定（只有使用者能定）/ 可以更好（不拦）。',
    '待定项的答案写进目标项目 AGENTS.md 的「## 取舍」节，不用记 flag。',
  ].join('\n')
}

export function parseReviewCliArgs(argv, scopesSet) {
  let target = process.cwd()
  let scopes
  let strict = false
  let asJson = false
  let help = false
  let outPath = null

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') {
      help = true
      continue
    }
    if (arg === '--strict') strict = true
    else if (arg === '--json') asJson = true
    else if (arg === '--out') {
      if (i + 1 >= argv.length) return { error: '选项 --out 缺少文件路径参数' }
      i += 1
      outPath = argv[i]
    } else if (arg.startsWith('--out=')) {
      outPath = arg.slice('--out='.length)
    } else if (arg.startsWith('--scope=')) {
      const list = arg.slice('--scope='.length).split(',').map((s) => s.trim()).filter(Boolean)
      const bad = list.filter((s) => !scopesSet.has(s))
      if (bad.length > 0) {
        return { error: `未知切面：${bad.join('、')}（可用：${[...scopesSet].join(', ')}）` }
      }
      scopes = new Set(list)
    } else if (!arg.startsWith('-')) {
      target = arg
    } else {
      return { error: `未知选项：${arg}（用 --help 看用法）` }
    }
  }
  return { target, scopes, strict, asJson, help, outPath }
}

const GOVERNANCE_PRD_TITLE_RE = /(?:项目治理|全仓治理|规范化|标准化|工程锻造|项目起步|接管项目|产物计划|governance|onboarding|project-forge-bootstrap)/i

const ARTIFACT_COVERAGE_TOKENS = Object.freeze({
  'pre-backup': ['pre-backup', 'backup', '快照', '.zip'],
  'git-baseline': ['git-baseline', '.gitattributes', '.gitignore', 'git 基线', '版本库'],
  'git-hooks': ['git-hooks', '.githooks', 'pre-push', '--with-hooks'],
  'kit-skills': ['kit-skills', '.agents/skills', '技能套件', 'equip'],
  'docs-tdd': ['docs-tdd', 'tdd.md', 'docs/tdd', '技术设计'],
  'agents-contract': ['agents-contract', 'agents.md', '工程契约', '项目契约', 'compose-agents'],
  readme: ['readme', 'readme.md'],
  contributing: ['contributing', 'contributing.md', '贡献指南'],
  license: ['license', '许可证', '授权'],
  releasing: ['releasing', 'releasing.md', '发版说明', '发布说明'],
  'ci-check': ['ci-check', 'check.yml', '检查流', '检查工作流', 'ci 检查'],
  'ci-release': ['ci-release', 'release.yml', '发布流', '发布工作流', '发版策略', '发布流水线'],
  'branch-protection': ['branch-protection', '分支保护', '--protect-branch'],
  'feature-map': ['feature-map', 'docs/feature-map.json', 'feature-map.json', '功能地图'],
  'architecture-map': ['architecture-map', 'docs/architecture-map.html', 'architecture-map.html', '架构图'],
})

function isGovernancePrd(rel, fm, text) {
  const scopeVal = String(fm.data?.scope ?? fm.data?.prd_kind ?? fm.data?.category ?? '').toLowerCase()
  if (fm.data?.governance === true || scopeVal === 'governance') return true
  const h1 = /^#\s+(.+)$/m.exec(text)?.[1] ?? ''
  const title = String(fm.data?.title ?? '')
  const base = basename(rel, '.md')
  return GOVERNANCE_PRD_TITLE_RE.test(title) || GOVERNANCE_PRD_TITLE_RE.test(h1) || GOVERNANCE_PRD_TITLE_RE.test(base)
}

function extractCriteriaLinesText(text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
  const picked = []
  for (const line of lines) {
    if (/^\s*(?:[-*]|\d+\.)\s*(?:\[[ xX]\]\s*)?(?:\*\*)?C\d+[:：]/.test(line) || /^\s*-\s*\[[ xX]\]\s+/.test(line)) {
      picked.push(line.toLowerCase())
    }
  }
  return picked.join('\n')
}

/**
 * 核对全仓治理 PRD 的 `C1..Cn` 是否逐项覆盖 `survey.artifactPlan` 中的待处置条目。
 *
 * 位于产品层 `scripts/lib/`，绝不放进随包复制给业务仓的 `kit/`。
 */
export function checkGovernancePrdCoverage(root, facts) {
  const prdDir = join(root, 'docs', 'prd')
  if (!existsSync(prdDir)) return { checked: false, prdFiles: [], missing: [] }

  const candidates = readdirSyncSafe(prdDir).filter((f) => f.endsWith('.md')).sort()
  const govPrds = []
  for (const name of candidates) {
    const rel = `docs/prd/${name}`
    const text = readTextSafe(join(root, rel)) ?? ''
    const fm = parseDocFrontmatter(text)
    if (isGovernancePrd(rel, fm, text)) govPrds.push({ rel, text })
  }
  if (govPrds.length === 0) return { checked: false, prdFiles: [], missing: [] }

  const requiredItems = (facts?.artifactPlan ?? []).filter(
    (item) => item && !['skip', 'preserve', 'optional'].includes(item.action),
  )
  const combinedCriteria = govPrds.map((p) => extractCriteriaLinesText(p.text)).join('\n')
  const missing = []
  for (const item of requiredItems) {
    const tokens = ARTIFACT_COVERAGE_TOKENS[item.id] ?? [item.id, item.artifact].filter(Boolean)
    const hit = tokens.some((tok) => combinedCriteria.includes(String(tok).toLowerCase()))
    if (!hit) missing.push({ id: item.id, artifact: item.artifact, action: item.action })
  }

  return {
    checked: true,
    prdFiles: govPrds.map((p) => p.rel),
    missing,
  }
}

export function collectSecretsSummary(facts) {
  const secretFiles = facts.risks?.secretFiles ?? []
  const secretContent = facts.risks?.secretContent ?? []
  const trackedFiles = secretFiles.filter((f) => f.status === 'tracked')
  const exposedFiles = secretFiles.filter((f) => f.status === 'exposed')
  const trackedContent = secretContent.filter((c) => c.status === 'tracked')
  const exposedContent = secretContent.filter((c) => c.status === 'exposed')
  const homePathLeaks = facts.risks?.homePathLeaks ?? []
  const leaks = homePathLeaks.filter((f) => f.category === 'leak' || f.category === undefined)
  const boundWhere = (filesList, contentList) => {
    const rawEntries = [
      ...filesList.map((f) => ({ file: f.file, text: f.file })),
      ...contentList.map((c) => ({ file: c.file, text: `${c.file}:${c.line}（${c.kind}）`, line: c.line, kind: c.kind })),
    ]
    if (rawEntries.length <= 12 && rawEntries.reduce((s, e) => s + e.text.length, 0) <= 900) {
      return rawEntries.map((e) => e.text)
    }
    const summary = formatBoundedList(rawEntries, {
      maxItems: 8,
      maxChars: 800,
      groupBy: (e) => e.file,
      formatItem: (e) => e.text,
      formatGroupSample: (e) => (e.line ? `L${e.line} ${e.kind}` : e.file),
    })
    return summary ? [summary] : []
  }
  return {
    trackedWhere: boundWhere(trackedFiles, trackedContent),
    exposedWhere: boundWhere(exposedFiles, exposedContent),
    leaks,
    benignCount: homePathLeaks.length - leaks.length,
    unverified: secretFiles.filter((f) => f.status === 'unverified-large'),
    largeFiles: facts.risks?.largeFiles ?? [],
  }
}

export function collectUnfilledReleaseNotes(root) {
  const notesDir = join(root, 'docs', 'release-notes')
  if (!existsSync(notesDir)) return []
  const empty = []
  for (const name of readdirSyncSafe(notesDir)) {
    if (!/\.md$/i.test(name)) continue
    const text = readTextSafe(join(notesDir, name)) ?? ''
    if (parseMarkers(text, name).some((m) => m.kind === 'fill')) empty.push(`docs/release-notes/${name}`)
  }
  return empty
}

function normalizeEquivalentPkgDirFlags(text) {
  return String(text ?? '')
    .replace(/\bpnpm\s+(?:-C|--dir)(?:=|\s+)(\S+)/g, 'pnpm --dir $1')
    .replace(/\bnpm\s+--prefix(?:=|\s+)(\S+)/g, 'npm --prefix $1')
    .replace(/\byarn\s+--cwd(?:=|\s+)(\S+)/g, 'yarn --cwd $1')
}

export function collectStaleCommandsInfo(agentsText, facts) {
  if (!agentsText || !facts.commands || Object.keys(facts.commands).length === 0) return null
  const agentsNorm = normalizeEquivalentPkgDirFlags(String(agentsText).replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' '))
  const declared = Object.values(facts.commands).filter((v) => typeof v === 'string' && v.trim())
  const missing = declared.filter((cmd) => {
    if (agentsText.includes(cmd)) return false
    const normCmd = normalizeEquivalentPkgDirFlags(cmd.replace(/\r\n/g, '\n').replace(/\s+/g, ' ').trim())
    if (agentsNorm.includes(normCmd)) return false
    const segments = splitCommandSegments(cmd).map((s) => normalizeEquivalentPkgDirFlags(s.replace(/\s+/g, ' ').trim())).filter(Boolean)
    if (segments.length > 1 && segments.every((seg) => agentsText.includes(seg) || agentsNorm.includes(seg))) return false
    return true
  })
  if (missing.length === 0) return null
  return {
    missingCount: missing.length,
    shown: missing.slice(0, 3).map((cmd) => truncateCommandForDisplay(cmd, COMMAND_DISPLAY_MAX_BYTES).text),
    totalBytes: missing.reduce((sum, cmd) => sum + Buffer.byteLength(cmd, 'utf8'), 0),
  }
}

export function collectReleaseTagIssues(facts) {
  const version = facts.ecosystem?.declaredVersion
  const tags = facts.git?.tags ?? []
  const kinds = facts.ecosystem?.kinds ?? []
  const isVirtualOrPrivate = Boolean(
    facts.ecosystem?.virtualWorkspace === true
    || (facts.ecosystem?.private === true && facts.ecosystem?.publishable !== true),
  )
  const needsBareTag = kinds.some((k) => k === 'obsidian-plugin')
  const bareVTags = needsBareTag ? tags.filter((t) => /^v\d/.test(t)) : []
  const numeric = tags.map((t) => t.replace(/^v/, ''))
  const tagMismatch = Boolean(!isVirtualOrPrivate && version && tags.length > 0 && !numeric.includes(version))
  const withV = tags.filter((t) => /^v/.test(t)).length
  const mixedTagShapes = Boolean(!isVirtualOrPrivate && version && tags.length > 0 && withV > 0 && withV < tags.length)
  return { version, tags, bareVTags, tagMismatch, withV, mixedTagShapes }
}

export function collectMissingRemoteCapabilities(caps) {
  if (!caps || caps.known !== true) return []
  const missing = []
  if (caps.issues === false) missing.push('Issue')
  if (caps.pullRequests === false) missing.push('PR')
  if (caps.releases === false) missing.push('发布')
  if (caps.checks === false) missing.push('CI 检查状态')
  return missing
}

const NOT_APPLICABLE_DECISION_RE = /^(?:不适用|不采用|不启用|n\/a|not\s+applicable|false|no|否)(?=$|[\s，,。；;：:（(])/i
const SKIP_LICENSE_DECISION_RE = /^(?:暂不|暂未|不放|不公开|不对外|私有|不授权|保留版权|proprietary|无|none|skip|n\/a|不适用)(?=$|[\s，,。；;：:（(])/i

/** 检查 `AGENTS.md` `do-not-edit` 是否与受 Git 跟踪的 `dist/` / `build/` 构建产物重叠。 */
export function findDoNotEditTrackedBuildOverlap(root, facts, doNotEditGlobs = []) {
  if (!Array.isArray(doNotEditGlobs) || doNotEditGlobs.length === 0) return []
  const tracked = detectTrackedBuildArtifacts(facts, root)
  if (tracked.files.length === 0) return []
  const overlaps = []
  for (const pat of doNotEditGlobs) {
    if (tracked.files.some((f) => matchGlob(f, pat))) overlaps.push(pat)
  }
  return overlaps
}

/** 核对 `AGENTS.md ## 取舍` 中的 `no-ci` 与 `license` 是否与磁盘现有 `.github/workflows/` 或 `LICENSE*` 自相矛盾。 */
export function findTradeoffContradictions(root, facts, decisionMap) {
  if (!(decisionMap instanceof Map) || decisionMap.size === 0) return []
  const issues = []
  const workflows = facts?.docs?.workflows ?? []
  if (decisionMap.has('no-ci') && workflows.length > 0) {
    const val = String(decisionMap.get('no-ci') ?? '').trim()
    if (!NOT_APPLICABLE_DECISION_RE.test(val)) {
      issues.push(`\`no-ci\`（${val || '已声明'}）与磁盘现存工作流 ${workflows.map((w) => `.github/workflows/${w}`).join('、')} 矛盾`)
    }
  }
  if (decisionMap.has('license') && facts?.docs?.license) {
    const val = String(decisionMap.get('license') ?? '').trim()
    if (SKIP_LICENSE_DECISION_RE.test(val)) {
      issues.push(`\`license: ${val}\` 与仓库根目录现存 \`${facts.docs.license}\` 矛盾`)
    } else {
      const licText = readTextSafe(join(root, facts.docs.license)) ?? ''
      const declaredMit = /^MIT(?=$|[\s，,。；;（(])/i.test(val)
      const declaredApache = /^Apache[- ]?2(?:\.0)?(?=$|[\s，,。；;（(])/i.test(val)
      const diskHasApache = /Apache License/i.test(licText)
      const diskHasMit = /MIT License|Permission is hereby granted, free of charge/i.test(licText)
      if (declaredMit && diskHasApache && !diskHasMit) {
        issues.push(`\`license\` 声明为 MIT，但 \`${facts.docs.license}\` 正文为 Apache License`)
      } else if (declaredApache && diskHasMit && !diskHasApache) {
        issues.push(`\`license\` 声明为 Apache，但 \`${facts.docs.license}\` 正文为 MIT License`)
      }
    }
  }
  return issues
}

export function renderReviewReport(result, strict) {
  const lines = []
  lines.push(`交付体检：${result.target.name}（成熟度 ${result.maturity}）`)
  lines.push('')

  const order = ['git', 'secrets', 'agents', 'docs', 'artifacts', 'kit', 'license', 'ci', 'release', 'collaboration', 'ecosystem']
  const label = { missing: '缺', pending: '待定', notice: '可以更好', ok: '齐' }

  for (const scope of order) {
    const group = result.results.filter((r) => r.scope === scope)
    if (group.length === 0) continue
    lines.push(`【${scope}】`)
    for (const r of group) {
      lines.push(`  [${label[r.level]}] ${r.title}${renderRef(r.ref)}`)
    }
    lines.push('')
  }

  if (result.missing.length > 0) {
    lines.push(`结论：${result.missing.length} 处会出事，改完重跑。`)
  } else if (result.unscanned.length > 0) {
    // 空仓不能报圆满：构建、测试、TDD、CI 这几条判据的前提不存在，它们一条都没跑。
    // 把「没查」说成「没缺」，是这类结论里最难被发现的一种假绿。
    lines.push(`结论：这一轮有几条判据的前提不存在、根本没跑起来（${result.unscanned.join('、')}），`
      + `所以这一轮不构成「查过且没问题」的结论。先把 ${result.pending.length} 项待定回答掉，重跑。`)
  } else if (result.pending.length > 0) {
    lines.push(`结论：没有会出事的缺口，但有 ${result.pending.length} 项只有使用者能定。问完把答案写进 AGENTS.md 的「## 取舍」节，重跑即可。`)
  } else if (result.notice.length > 0) {
    lines.push(`结论：可以交付。（另有 ${result.notice.length} 项「可以更好」，不拦）`)
  } else {
    lines.push('结论：可以交付。')
  }

  if (result.pending.length > 0) {
    lines.push('')
    lines.push('要问的事：')
    for (const r of result.pending) {
      lines.push(`  - ${r.title}（表态写法：\`- \\\`${r.decision}\\\`：<你的选择>\` 写进 AGENTS.md 的「## 取舍」）`)
    }
  }

  if (result.handoffBrief) {
    const hb = result.handoffBrief
    lines.push('')
    lines.push('交棒说明：')
    lines.push(`  - 契约体积与归属：${hb.agentsBudget.summary}`)
    if (hb.addedOrManaged.length > 0) lines.push(`  - 本次新增/接管：${hb.addedOrManaged.join('；')}`)
    if (hb.preservedOrDeferred.length > 0) lines.push(`  - 无损保留/暂缓：${hb.preservedOrDeferred.join('；')}`)
    lines.push(`  - 既有文档与规范现状：${hb.existingConflicts.length > 0 ? hb.existingConflicts.join('；') : '未发现既有规范冲突'}`)
    lines.push(`  - 下一步怎么用：${hb.howToStart}`)
  }

  return lines.join('\n')
}

/** 终检旁路审计桥接：暴露绕过 flow 的未批准 SPEC、未勾选/未归档 Todo 与缺失审查回执记录。 */
export function collectBypassAuditFindings(root) {
  return runBypassAudit(root)
}

export async function collectBypassAuditFindingsAsync(root) {
  return runBypassAuditAsync(root)
}

export async function runReviewCli(argv, reviewFn) {
  const parsed = parseReviewCliArgs(argv, REVIEW_SCOPES)
  if (parsed.error) {
    process.stderr.write(`${parsed.error}\n`)
    return 2
  }
  if (parsed.help) {
    process.stdout.write(`${reviewHelpText(REVIEW_SCOPES)}\n`)
    return 0
  }

  try {
    const result = await reviewFn(parsed.target, { scopes: parsed.scopes })
    const outText = parsed.asJson
      ? `${JSON.stringify({
        target: result.target,
        maturity: result.maturity,
        git: result.git,
        verdict: result.verdict,
        results: result.results,
        handoffBrief: result.handoffBrief,
      }, null, 2)}\n`
      : `${renderReviewReport(result, parsed.strict)}\n`
    if (parsed.outPath) {
      const { writeCliOutput } = await import('../../kit/skills/lib/cli.mjs')
      writeCliOutput(outText, parsed.outPath)
    } else {
      process.stdout.write(outText)
    }

    if (result.missing.length > 0) return 1
    if (parsed.strict && result.pending.length > 0) return 2
    return 0
  } catch (err) {
    process.stderr.write(`体检失败：${err instanceof Error ? err.message : String(err)}\n`)
    return 2
  }
}
