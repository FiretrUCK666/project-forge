/**
 * pr-selfcheck.mjs —— PR/MR 动态场景自查投影、围栏感知合并与跨平台 E3 富链接工单格式化叶模块。
 *
 * 严格 L2 叶模块约束：
 * - 零第三方依赖（仅 Node 18+ 内置模块）；
 * - 严格无环（`SCC = 0`）：不导入 `local-issues.mjs`、`doc-comments.mjs` 或 `pr-template-hydrate.mjs`；
 * - 遵循平台锁定边界：不含任何非 GitHub 平台品牌字面量，跨平台 URL 规则单源委托 `platform-registry.mjs`。
 */

import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { truncateAtSemanticBoundary } from './collab-render.mjs'
import { parseDocFrontmatter } from './doc-frontmatter.mjs'
import { containsHomedirLeak, posixPath, readTextSafe } from './git-core.mjs'
import { readGitConfigFast, resolveCommonGitDir, resolveGitDirFast } from './git-fast.mjs'
import { findHostAbsolutePathLeaks, redactHostAbsolutePaths, scanLines, splitSections } from './markdown-scan.mjs'
import { buildIssueWebUrl, getHostingProvider, resolveRemoteTarget } from './platform-registry.mjs'
import { isProfileExplicitNone, parseAgentsProfile } from './profile.mjs'

export const DOC_SYNC_FILE_RE = /^(?:README(?:\.[A-Za-z0-9_-]+)?\.md|AGENTS\.md|CONTRIBUTING\.md|RELEASING\.md|CHANGELOG\.md|ARCHITECTURE\.md|SKILL\.md|docs\/.*\.md|references\/.*\.md)$/i
export const FIXTURE_OR_TEST_FILE_RE = /(?:^|\/)(?:fixtures(?:-[^/]+)?\.[^/]+|injections-data(?:-[^/]+)?\.[^/]+|[^/]*coverage[^/]*\.[^/]+|[^/]+\.(?:test|spec)\.[^/]+|[^/]+_test\.[^/]+|test_[^/]+\.[^/]+)$/i

const PURE_DOC_EXT_RE = /\.(?:md|mdx|txt|rst|adoc|asciidoc)$/i
const VALID_ALNUM_IDENT_RE = /^[A-Za-z0-9_-]{3,24}$/
const ISSUE_WEB_URL_SLUG_RE = /^https?:\/\/[^/\s]+\/(.+?)\/(?:-\/)?issues\/([A-Za-z0-9_-]+)(?:[/?#]|$)/i

/** 冻结无嵌套系统附注前缀表（覆写与多轮幂等合并的唯一剥离契约，严禁包含敏感占位词）。 */
export const SELFCHECK_NOTE_PREFIX_RE = /（(?:已实证|已同步|已补\/更新|已归档|静态扫描|检出疑似|Case\s+\d+|已完成|待归档|本次纯文档改动|当前仓库|当前场景不适用|静态卫生校验|视觉实证已附|视觉实证已录|视觉实证阻塞|视觉实证待核|故障注入不适用|故障注入已完成|故障注入待核|待独立审查执行并自动回勾|独立审查已验证必红并干净还原|单向门已核|单向门待核)[^）]*）\s*$/

/** 截断展示文件列表并标注总数（单源供 PR 正文与自查复用）。 */
export function formatFileSample(list, limit = 3, unit = '项') {
  const shown = list.slice(0, limit).map((f) => `\`${f}\``).join('、')
  return list.length > limit ? `${shown} 等 ${list.length} ${unit}` : shown
}

function balanceInlineBackticks(str) {
  const src = String(str ?? '')
  if (!src.includes('`')) return src
  const len = src.length
  let out = ''
  let i = 0
  while (i < len) {
    if (src[i] === '\\' && i + 1 < len && (src[i + 1] === '`' || src[i + 1] === '\\')) {
      out += src.slice(i, i + 2)
      i += 2
      continue
    }
    if (src[i] === '`') {
      let tickEnd = i
      while (tickEnd < len && src[tickEnd] === '`') tickEnd += 1
      const tickLen = tickEnd - i
      let closeStart = -1
      let j = tickEnd
      while (j < len) {
        if (src[j] === '`') {
          let cEnd = j
          while (cEnd < len && src[cEnd] === '`') cEnd += 1
          if (cEnd - j === tickLen) { closeStart = j; break }
          j = cEnd
        } else {
          j += 1
        }
      }
      if (closeStart >= 0) {
        out += src.slice(i, closeStart + tickLen)
        i = closeStart + tickLen
      } else {
        i = tickEnd
      }
      continue
    }
    out += src[i]
    i += 1
  }
  return out
}

/**
 * 外部工单标题 E3 全量卫生清洗（防御宿主机路径、孤立反引号、控制字符、HTML 注释与未闭合标签）：
 * - 无论长短一律配平行内反引号；
 * - 宿主机绝对路径泄漏先脱敏再复核，仍泄漏或为空时返回 `''` 触发安全降级。
 */
export function sanitizeRichIssueTitle(rawTitle, { maxTitleLen = 80 } = {}) {
  let s = String(rawTitle ?? '')
  if (!s.trim()) return ''
  s = s
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/<!--|-->/g, ' ')
    .replace(/<\/?(?:details|summary)\b[^>]*>/gi, ' ')
    .replace(/`{3,}|~{3,}/g, ' ')
    .replace(/(?:^|\s)#{1,6}\s+/g, ' ')
    .replace(/(?:^|\s)-\s+-\s+/g, ' - ')
    .replace(/\[/g, '【')
    .replace(/\]/g, '】')
    .replace(/\|/g, '｜')
    .replace(/\s+/g, ' ')
    .trim()
  if (!s) return ''

  s = redactHostAbsolutePaths(s, { includeAnyWinDrive: true }).replace(/\s+/g, ' ').trim()
  if (!s || containsHomedirLeak(s) || findHostAbsolutePathLeaks(s).length > 0) {
    return ''
  }

  // 路径脱敏完成后再折叠残余字面量换行，防止 Windows 盘符路径内以 \r/\n 开头的目录段被提前拆碎。
  s = s.replace(/\\r\\n|\\r|\\n/g, ' ').replace(/\s+/g, ' ').trim()
  if (!s) return ''

  s = balanceInlineBackticks(s).replace(/\s+/g, ' ').trim()
  if (!s) return ''

  const cap = Number.isInteger(Number(maxTitleLen)) && Number(maxTitleLen) > 0 ? Number(maxTitleLen) : 80
  if (s.length > cap) {
    s = balanceInlineBackticks(truncateAtSemanticBoundary(s, cap)).replace(/\s+/g, ' ').trim()
  }
  if (!s || containsHomedirLeak(s) || findHostAbsolutePathLeaks(s).length > 0) return ''
  return s
}

/**
 * 单源渲染单条工单富引用（100% 保留裸写原生关单前缀与四态优雅降级）：
 * ① 有标题+URL -> `${prefix} — [${safeTitle}](${webUrl})`；
 * ② 无标题+URL -> `${prefix} — ${webUrl}`；
 * ③ 有标题无URL -> `${prefix}（${safeTitle}）`；
 * ④ 无标题无URL -> `${prefix}`。
 */
export function formatRichIssueRef({
  number,
  ident = null,
  title = '',
  url = null,
  providerId = null,
  repoSlug = null,
  targetRepo = null,
  host = null,
  port = null,
  targetUrl = null,
  apiBaseUrl = null,
  keyword = '',
  crossRepoSlug = null,
  maxTitleLen = 80,
  preferExplicitTitle = false,
} = {}) {
  const num = Number(number)
  const hasNum = Number.isInteger(num) && num > 0
  const cleanIdent = typeof ident === 'string' ? ident.trim() : ''
  const hasIdent = VALID_ALNUM_IDENT_RE.test(cleanIdent)
  if (!hasNum && !hasIdent) return ''

  const idVal = hasNum ? num : cleanIdent
  const provider = providerId ? getHostingProvider(providerId) : null
  const cleanCross = String(crossRepoSlug ?? '').trim().replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '')
  const rawToken = cleanCross
    ? ((provider && typeof provider.formatIssueRef === 'function' ? provider.formatIssueRef(cleanCross, idVal) : '') || `${cleanCross}#${idVal}`)
    : `#${idVal}`
  const cleanKw = String(keyword ?? '').trim()
  const prefix = cleanKw ? `${cleanKw} ${rawToken}` : rawToken

  const webUrl = buildIssueWebUrl({
    providerId,
    repoSlug: cleanCross || repoSlug,
    targetRepo,
    number: hasNum ? num : null,
    ident: hasIdent ? cleanIdent : null,
    host,
    port,
    targetUrl,
    apiBaseUrl,
    explicitUrl: url,
  })
  const safeTitle = sanitizeRichIssueTitle(title, { maxTitleLen })

  if (provider?.unfurlsBareIssueUrl === true && !preferExplicitTitle) {
    if (webUrl) return cleanKw ? `${cleanKw} ${webUrl}` : webUrl
    if (safeTitle) return `${prefix}（${safeTitle}）`
    return prefix
  }

  if (safeTitle && webUrl) return `${prefix} — [${safeTitle}](${webUrl})`
  if (webUrl) return `${prefix} — ${webUrl}`
  if (safeTitle) return `${prefix}（${safeTitle}）`
  return prefix
}

/** 批量渲染工单富引用列表（支持纯编号数组或元数据对象数组，缺上下文时向后兼容输出 `#N`）。 */
export function formatRichIssueRefList(issues = [], {
  issueContext = [],
  remoteTarget = null,
  providerId = null,
  repoSlug = null,
  targetRepo = null,
  host = null,
  port = null,
  targetUrl = null,
  apiBaseUrl = null,
  crossRepoSlug = null,
  keyword = '',
  separator = ', ',
  maxTitleLen = 80,
  preferExplicitTitle = false,
} = {}) {
  if (!Array.isArray(issues) || issues.length === 0) return ''
  const ctxMap = new Map()
  for (const item of Array.isArray(issueContext) ? issueContext : []) {
    const n = Number(item?.number)
    if (Number.isInteger(n) && n > 0 && !ctxMap.has(n)) ctxMap.set(n, item)
  }
  const rt = remoteTarget && typeof remoteTarget === 'object' ? remoteTarget : {}
  const effProviderId = providerId ?? rt.providerId ?? null
  const effRepoSlug = repoSlug ?? rt.repoSlug ?? rt.targetRepo ?? null
  const effTargetRepo = targetRepo ?? rt.targetRepo ?? rt.repoSlug ?? null
  const effHost = host ?? rt.host ?? null
  const effPort = port ?? rt.port ?? null
  const effTargetUrl = targetUrl ?? rt.targetUrl ?? null
  const effApiBase = apiBaseUrl ?? rt.apiBaseUrl ?? null

  const seen = new Set()
  const out = []
  for (const raw of issues) {
    const obj = (raw && typeof raw === 'object') ? raw : { number: Number(raw) }
    const num = Number(obj.number)
    const hasNum = Number.isInteger(num) && num > 0
    const cleanIdent = typeof obj.ident === 'string' ? obj.ident.trim() : ''
    const dedupKey = hasNum ? `n:${num}` : (cleanIdent ? `i:${cleanIdent}` : '')
    if (!dedupKey || seen.has(dedupKey)) continue
    seen.add(dedupKey)

    const ctx = hasNum ? ctxMap.get(num) : null
    const merged = {
      number: hasNum ? num : null,
      ident: obj.ident ?? ctx?.ident ?? null,
      title: obj.title ?? ctx?.title ?? '',
      url: obj.url ?? ctx?.url ?? null,
      crossRepoSlug: obj.crossRepoSlug ?? ctx?.crossRepoSlug ?? crossRepoSlug ?? rt.crossRepoSlug ?? null,
    }
    const kw = typeof keyword === 'function' ? keyword(merged) : keyword
    const formatted = formatRichIssueRef({
      ...merged,
      providerId: obj.providerId ?? effProviderId,
      repoSlug: obj.repoSlug ?? effRepoSlug,
      targetRepo: obj.targetRepo ?? effTargetRepo,
      host: obj.host ?? effHost,
      port: obj.port ?? effPort,
      targetUrl: obj.targetUrl ?? effTargetUrl,
      apiBaseUrl: obj.apiBaseUrl ?? effApiBase,
      keyword: kw,
      maxTitleLen,
      preferExplicitTitle,
    })
    if (formatted) out.push(formatted)
  }
  return out.join(separator)
}

function parseRemoteUrlsLite(remoteText) {
  const urls = {}
  for (const line of String(remoteText ?? '').split('\n')) {
    const m = /^(\S+)\s+(\S+)\s+\(fetch\)$/.exec(line.trim())
    if (m) urls[m[1]] = m[2]
  }
  return urls
}

function extractDocHeadingAndIssue(text) {
  if (!text) return { issue: null, title: '' }
  const fm = parseDocFrontmatter(text)
  const fmIssue = Number(fm.data?.issue)
  const fmTitle = typeof fm.data?.title === 'string' ? fm.data.title.trim() : ''
  const h1 = /^#\s+(.+)$/m.exec(fm.body || text)?.[1]?.trim() ?? ''
  const raw = fmTitle || h1
  const clean = raw
    .replace(/^(?:SPEC|PRD|Todo|TODO|规范|规格|任务)\s*[:：]\s*/i, '')
    .replace(/\s*[—-]\s*(?:功能设计规范|产品需求文档|任务清单|SPEC|PRD|Todo).*$/i, '')
    .trim()
  return { issue: Number.isInteger(fmIssue) && fmIssue > 0 ? fmIssue : null, title: clean }
}

/**
 * 零慢网络聚合工单富链接元数据（`issueContext` > `readLocalIssue` 回调 > 关联规划文档标题），
 * 缺 `remoteTarget` 时经 `readGitConfigFast` 零子进程推导，并自动识别 Fork 跨仓或异仓 URL。
 */
export function resolveIssueLinkMetadata({
  repoRoot = null,
  gitDir = null,
  ledger = null,
  issueContext = null,
  remoteTarget = null,
  linkedIssues = null,
  specText = '',
  todoText = '',
  prdText = '',
  readLocalIssue = null,
} = {}) {
  const nums = [...new Set(
    (linkedIssues ?? ledger?.linkedIssues ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0),
  )]
  let effRemote = remoteTarget && typeof remoteTarget === 'object' ? { ...remoteTarget } : null
  const effGitDir = gitDir || (repoRoot ? (resolveCommonGitDir(repoRoot) ?? resolveGitDirFast(repoRoot)) : null)

  if ((!effRemote || !effRemote.providerId || !effRemote.repoSlug) && effGitDir) {
    const cfg = readGitConfigFast(effGitDir)
    if (cfg?.remoteText) {
      const urls = parseRemoteUrlsLite(cfg.remoteText)
      const derived = resolveRemoteTarget(urls, {
        role: ledger?.role ?? null,
        providerHint: ledger?.providerId ?? null,
        cwd: repoRoot,
      })
      effRemote = { ...derived, ...(effRemote ?? {}) }
      if (!effRemote.repoSlug && derived.repoSlug) effRemote.repoSlug = derived.repoSlug
      if ((!effRemote.providerId || effRemote.providerId === 'none') && derived.providerId) effRemote.providerId = derived.providerId
      if (!effRemote.host && derived.host) effRemote.host = derived.host
      if (!effRemote.targetUrl && derived.targetUrl) effRemote.targetUrl = derived.targetUrl
      if (!effRemote.apiBaseUrl && derived.apiBaseUrl) effRemote.apiBaseUrl = derived.apiBaseUrl
    }
  }

  const ctxMap = new Map()
  for (const item of [
    ...(Array.isArray(issueContext) ? issueContext : []),
    ...(Array.isArray(ledger?.issueContext) ? ledger.issueContext : []),
  ]) {
    const n = Number(item?.number)
    if (Number.isInteger(n) && n > 0 && !ctxMap.has(n)) ctxMap.set(n, item)
  }

  const docTitleByIssue = new Map()
  let singleDocFallback = ''
  for (const docTxt of [specText, todoText, prdText]) {
    if (!docTxt) continue
    const info = extractDocHeadingAndIssue(docTxt)
    if (!info.title) continue
    if (info.issue && !docTitleByIssue.has(info.issue)) docTitleByIssue.set(info.issue, info.title)
    if (!singleDocFallback && (!info.issue || (nums.length === 1 && info.issue === nums[0]))) {
      singleDocFallback = info.title
    }
  }

  const targetSlug = String(effRemote?.repoSlug ?? effRemote?.targetRepo ?? '').trim()
  const forkCrossSlug = (() => {
    if (ledger?.role !== 'contributor-fork') return null
    const up = String(effRemote?.upstreamFull ?? '').trim()
    const orig = String(effRemote?.originFull ?? '').trim()
    if (up && orig && up.toLowerCase() !== orig.toLowerCase()) return up
    if (effRemote?.upstreamUrl && effRemote?.originUrl && effRemote.upstreamUrl !== effRemote.originUrl && targetSlug) {
      return targetSlug
    }
    return null
  })()

  const items = nums.map((num) => {
    const ctx = ctxMap.get(num) ?? null
    let title = String(ctx?.title ?? '').trim()
    let url = typeof ctx?.url === 'string' ? ctx.url.trim() : null
    let ident = typeof ctx?.ident === 'string' ? ctx.ident.trim() : null

    if ((!title || !url) && typeof readLocalIssue === 'function' && (repoRoot || effGitDir)) {
      try {
        const local = readLocalIssue({ mainRoot: repoRoot, gitDir: effGitDir, number: num })
        if (local?.ok) {
          if (!title && local.title) title = String(local.title).trim()
          if (!url && local.url) url = String(local.url).trim()
        }
      } catch { /* ignore local issue store read errors */ }
    }
    if (!title) {
      title = docTitleByIssue.get(num) ?? (nums.length === 1 ? singleDocFallback : '')
    }

    let crossRepoSlug = ctx?.crossRepoSlug ?? null
    if (!crossRepoSlug && url) {
      const m = ISSUE_WEB_URL_SLUG_RE.exec(url)
      if (m) {
        const urlSlug = m[1].replace(/\/-$/, '').replace(/^\/+|\/+$/g, '')
        if (!ident && VALID_ALNUM_IDENT_RE.test(m[2]) && !/^\d+$/.test(m[2])) ident = m[2]
        if (urlSlug && targetSlug && urlSlug.toLowerCase() !== targetSlug.toLowerCase()) {
          crossRepoSlug = urlSlug
        }
      }
    }
    if (!crossRepoSlug && forkCrossSlug) crossRepoSlug = forkCrossSlug
    return { number: num, ident, title, url, crossRepoSlug }
  })

  return { items, remoteTarget: effRemote }
}

/** 只读同步探测目标仓真实文档与测试配置能力（零外部写操作、零特定仓库硬编码）。 */
export function probeRepoSelfCheckCapabilities(repoRoot, { profile = null, policy = null } = {}) {
  const readmeVariants = []
  if (repoRoot && existsSync(repoRoot)) {
    try {
      for (const name of readdirSync(repoRoot)) {
        if (/^README(?:\.[A-Za-z0-9_-]+)?\.md$/i.test(name)) readmeVariants.push(name)
      }
      readmeVariants.sort((a, b) => a.localeCompare(b))
    } catch { /* ignore unreadable repo root */ }
  }
  const hasReadme = readmeVariants.length > 0
  const hasBilingualReadme = readmeVariants.length >= 2
  const hasTdd = Boolean(repoRoot && existsSync(join(repoRoot, 'docs', 'TDD.md')))
  const hasAgents = Boolean(repoRoot && existsSync(join(repoRoot, 'AGENTS.md')))
  const hasChangelog = Boolean(repoRoot && (existsSync(join(repoRoot, 'CHANGELOG.md')) || existsSync(join(repoRoot, 'changelog.md'))))
  const effProfile = profile ?? (repoRoot ? parseAgentsProfile(repoRoot) : null)
  const smokeExplicitNone = Boolean(policy?.smokeExplicitNone ?? isProfileExplicitNone(effProfile, 'smoke-verify'))
  const hasTestSuiteConfigured = Boolean(
    (effProfile?.quickTest && !isProfileExplicitNone(effProfile, 'quick-test'))
    || (effProfile?.fullTest && !isProfileExplicitNone(effProfile, 'full-test'))
    || (effProfile?.mergeGate && !isProfileExplicitNone(effProfile, 'merge-gate'))
    || (effProfile?.smokeVerify && !smokeExplicitNone)
    || (!effProfile?.hasDevProfile && (policy?.smokeConfigured || (Array.isArray(policy?.requiredGates) && policy.requiredGates.length > 0))),
  )
  return {
    hasReadme,
    readmeVariants,
    hasBilingualReadme,
    hasTdd,
    hasAgents,
    hasChangelog,
    smokeExplicitNone,
    hasTestSuiteConfigured,
  }
}

function flattenNoteBody(raw) {
  return String(raw ?? '')
    .replace(/（/g, '，')
    .replace(/）/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[，；、\s]+|[，；、\s]+$/g, '')
    .replace(/，{2,}/g, '，')
}

function appendSystemNote(label, noteBody) {
  const cleanLabel = String(label ?? '').replace(SELFCHECK_NOTE_PREFIX_RE, '').trim()
  const flat = flattenNoteBody(noteBody)
  return flat ? `${cleanLabel}（${flat}）` : cleanLabel
}

/** 提取自查条款归一化键（剥离冻结无嵌套系统附注前缀，防多轮刷新重复追加）。 */
export function checklistItemKey(line) {
  const m = /^(\s*[-*]\s+)\[([ xX])\]\s+(.+)$/.exec(line)
  if (!m) return null
  const rawLabel = m[3].replace(SELFCHECK_NOTE_PREFIX_RE, '').trim()
  const label = rawLabel === '高风险两阶段故障注入自查' ? '高风险两阶段故障注入' : rawLabel
  return { prefix: m[1], checked: m[2].toLowerCase() === 'x', label, raw: line }
}

function collectPassedGateLabels(evidence, ledger, verifyPassed) {
  const gates = evidence?.gates && typeof evidence.gates === 'object' ? evidence.gates : null
  const labelMap = { gate: 'merge-gate', full: 'full-test', smoke: 'smoke-verify', quick: 'quick-test', docStatic: 'doc-static' }
  const out = []
  if (gates) {
    for (const key of ['gate', 'full', 'smoke', 'quick', 'docStatic']) {
      const g = gates[key]
      if (!g || g.status === 'skipped-explicit-none') continue
      if (g.exitCode === 0 && g.ok !== false && g.succeeded !== false) out.push(labelMap[key] ?? key)
    }
  }
  if (out.length === 0 && verifyPassed) {
    const mode = String(ledger?.verifiedMode ?? '').trim()
    out.push(labelMap[mode] ?? (mode || 'verify'))
  }
  return out
}

function deriveSelfCheckContext({
  repoRoot = null, verifyPassed = false, finalized = false, hasNoSecrets = false,
  shortHead = 'HEAD', changedFiles = [], evidence = null, policy = null, ledger = null,
  profile = null, visualView = null, specText = '', todoText = '', prdText = '',
}) {
  const normFiles = (Array.isArray(changedFiles) ? changedFiles : [])
    .map((f) => posixPath(String(f ?? '')).trim()).filter(Boolean)
  const repoCaps = probeRepoSelfCheckCapabilities(repoRoot, { profile, policy })
  const isDocsOnlyChange = normFiles.length > 0 && normFiles.every((f) => DOC_SYNC_FILE_RE.test(f) || PURE_DOC_EXT_RE.test(f))
  const passedGates = collectPassedGateLabels(evidence, ledger, verifyPassed)
  const gateWeakened = Boolean(
    policy?.gateWeakened
    || (Array.isArray(policy?.gateWeakeningFindings) && policy.gateWeakeningFindings.length > 0),
  )
  const touchedDocs = normFiles.filter((f) => DOC_SYNC_FILE_RE.test(f))
  const touchedFixtures = normFiles.filter((f) => FIXTURE_OR_TEST_FILE_RE.test(f))
  const archivedDocs = [...new Set([
    ledger?.archivedPrdFile,
    ledger?.archivedSpecFile,
    ledger?.archivedTodoFile,
    ...normFiles.filter((f) => f.startsWith('docs/archive/')),
  ].filter(Boolean))]
  const caseType = Number(ledger?.caseType ?? 3)
  const isOneWay = Boolean(
    ledger?.doorType === 'one-way'
    || policy?.doorType === 'one-way'
    || (Array.isArray(policy?.oneWayBoundaryHits) && policy.oneWayBoundaryHits.length > 0),
  )
  const visualRequired = Boolean(policy?.visualCheckRequired || visualView?.required)
  const faultRequired = Boolean(policy?.faultInjectionRequired || policy?.riskTier === 'high')
  const hasRollbackDoc = Boolean(
    ledger?.rollbackVerified
    || /回滚(?:方案|路径|方式)|兼容(?:策略|与回滚)/.test(`${specText ?? ''}\n${todoText ?? ''}\n${prdText ?? ''}`),
  )
  return {
    normFiles, repoCaps, isDocsOnlyChange, passedGates, gateWeakened,
    touchedDocs, touchedFixtures, archivedDocs, caseType,
    verifyPassed, finalized, hasNoSecrets, shortHead,
    evidence, policy, ledger, visualView, isOneWay, visualRequired, faultRequired, hasRollbackDoc,
  }
}

function buildDynamicAxisItems(s) {
  const items = []
  if (s.visualRequired) {
    const label = 'UI 交互与浅深色真浏览器实证'
    const artCount = Array.isArray(s.evidence?.artifacts) ? s.evidence.artifacts.length : 0
    if (s.visualView?.satisfiedBy === 'artifacts') {
      items.push(`- [x] ${appendSystemNote(label, `视觉实证已附：${artCount > 0 ? `${artCount} 个非空附件` : '实证附件已归档'}`)}`)
    } else if (s.visualView?.satisfiedBy === 'observation') {
      items.push(`- [x] ${appendSystemNote(label, `视觉实证已录：${truncateAtSemanticBoundary(s.visualView.observation, 60)}`)}`)
    } else if (s.visualView?.satisfiedBy === 'blocked') {
      items.push(`- [ ] ${appendSystemNote(label, `视觉实证阻塞：${truncateAtSemanticBoundary(s.visualView.blockedReason, 60)}`)}`)
    } else {
      items.push(`- [ ] ${appendSystemNote(label, '视觉实证待核：请附浅深色实证附件或实质观察记录')}`)
    }
  }
  if (s.faultRequired) {
    const label = '高风险两阶段故障注入'
    if (s.isDocsOnlyChange || (s.repoCaps.smokeExplicitNone && !s.repoCaps.hasTestSuiteConfigured)) {
      const reason = s.isDocsOnlyChange ? '本次纯文档改动无运行态注入点' : 'smoke-verify 为 none 且未配置测试套件'
      items.push(`- [x] ${appendSystemNote(label, `故障注入不适用：${reason}`)}`)
    } else if (s.ledger?.faultRecord?.restoredAt) {
      items.push(`- [x] ${appendSystemNote(label, `独立审查已验证必红并干净还原 @ ${s.ledger.faultRecord.restoredAt}`)}`)
    } else {
      items.push(`- [ ] ${appendSystemNote(label, '待独立审查执行并自动回勾')}`)
    }
  }
  if (s.isOneWay) {
    const label = '单向门（one-way）兼容与回滚方案自查'
    if (s.hasRollbackDoc) {
      const detail = s.ledger?.rollbackVerified ? '已验证回滚路径' : '规划文档已载明兼容与回滚方案'
      items.push(`- [x] ${appendSystemNote(label, `单向门已核：${detail}`)}`)
    } else {
      items.push(`- [ ] ${appendSystemNote(label, '单向门待核：请在规划文档或 PR 说明中载明兼容与回滚方案')}`)
    }
  }
  return items
}

function rewriteSelfCheckClause(full, label, s) {
  const t = String(label).trim()
  if (/(?:弱化.*门禁|跳过测试|weaken.*gate|skip.*test)/i.test(t)) {
    if (s.gateWeakened) return `- [ ] ${appendSystemNote(t, '检出疑似弱化门禁或跳过测试项，须人工审阅确认')}`
    if (s.verifyPassed) return `- [x] ${appendSystemNote(t, '静态扫描未检出弱化门禁或跳过测试')}`
    return full
  }
  if (/(?:敏感|凭据|密钥|本机路径|\b(?:secrets?|credentials?|tokens?|keys?)\b)/i.test(t)) {
    if (!s.hasNoSecrets) return full
    const mentionsTests = /(?:双向夹具|正反双向|双向用例|fixtures|coverage|单测|单元测试|回归测试|test\s+cases?)/i.test(t)
    const mentionsArchive = /(?:归档|docs\/archive|archived?)/i.test(t)
    if (mentionsTests) {
      if (s.touchedFixtures.length > 0) {
        return `- [x] ${appendSystemNote(t, `已补/更新：${formatFileSample(s.touchedFixtures, 3, '项')}；静态卫生校验 0 阻塞`)}`
      }
      if (s.isDocsOnlyChange) {
        return `- [x] ${appendSystemNote(t, '本次纯文档改动用例不适用；静态卫生校验 0 阻塞')}`
      }
      return full
    }
    if (mentionsArchive) {
      const archNote = s.archivedDocs.length > 0
        ? `已归档：${formatFileSample(s.archivedDocs, 3, '份')}`
        : (s.caseType <= 2 ? `Case ${s.caseType} 无规划文档归档` : (s.finalized ? '已完成归档同步' : '待归档同步'))
      const checked = s.archivedDocs.length > 0 || s.caseType <= 2 || s.finalized
      return `${checked ? '- [x]' : '- [ ]'} ${appendSystemNote(t, `${archNote}；静态卫生校验 0 阻塞`)}`
    }
    return `- [x] ${appendSystemNote(t, '静态卫生校验 0 阻塞')}`
  }
  if (/(?:双向夹具|正反双向|双向用例|fixtures|coverage|单测|单元测试|回归测试|test\s+cases?)/i.test(t)) {
    if (s.touchedFixtures.length > 0) return `- [x] ${appendSystemNote(t, `已补/更新：${formatFileSample(s.touchedFixtures, 3, '项')}`)}`
    if (s.isDocsOnlyChange) return `- [x] ${appendSystemNote(t, '本次纯文档改动，不适用')}`
    if (s.repoCaps.smokeExplicitNone && !s.repoCaps.hasTestSuiteConfigured) {
      return `- [x] ${appendSystemNote(t, '当前仓库未配置测试套件，不适用')}`
    }
    return full
  }
  if (/(?:双语\s*README|README\.en\.md|中英文\s*README|bilingual\s+readme)/i.test(t) && !/\b(?:TDD|AGENTS|CHANGELOG)\b|docs\/TDD\.md/i.test(t)) {
    if (!s.repoCaps.hasBilingualReadme) return `- [x] ${appendSystemNote(t, '当前仓库无双语 README，不适用')}`
    const readmeTouched = s.touchedDocs.filter((f) => /^README/i.test(f))
    if (readmeTouched.length > 0) return `- [x] ${appendSystemNote(t, `已同步：${formatFileSample(readmeTouched, 4, '份')}`)}`
    return full
  }
  if (/(?:归档|docs\/archive|成对归档|archived?)/i.test(t)) {
    if (s.archivedDocs.length > 0) return `- [x] ${appendSystemNote(t, `已归档：${formatFileSample(s.archivedDocs, 3, '份')}`)}`
    if (s.caseType <= 2) return `- [x] ${appendSystemNote(t, `Case ${s.caseType} 无规划文档归档，不适用`)}`
    if (s.finalized) return `- [x] ${appendSystemNote(t, '已完成归档同步')}`
    return full
  }
  if (/(?:验证|测试|门禁|构建|全绿|通过|\b(?:test|tests|verify|verified|check|checks|gate|build|ci|lint|pass|passed|green)\b)/i.test(t)) {
    if (!s.verifyPassed) return full
    return `- [x] ${appendSystemNote(t, `已实证：${s.passedGates.join(' / ')} 退出码 0 @ \`${s.shortHead}\``)}`
  }
  if (/(?:文档|Todo|SPEC|README|TDD|AGENTS|CHANGELOG|\b(?:docs?|documentation|spec|todo|readme|tdd|agents|changelog)\b)/i.test(t)) {
    const mentioned = []
    if (/\bTDD\b|docs\/TDD\.md/i.test(t)) mentioned.push({ exists: s.repoCaps.hasTdd, re: /^docs\/TDD\.md$/i })
    if (/\bREADME\b/i.test(t)) mentioned.push({ exists: s.repoCaps.hasReadme, re: /^README(?:\.[A-Za-z0-9_-]+)?\.md$/i })
    if (/\bAGENTS(?:\.md)?\b/i.test(t)) mentioned.push({ exists: s.repoCaps.hasAgents, re: /^AGENTS\.md$/i })
    if (/\bCHANGELOG(?:\.md)?\b/i.test(t)) mentioned.push({ exists: s.repoCaps.hasChangelog, re: /^CHANGELOG\.md$/i })
    if (s.touchedDocs.length > 0) {
      const relevantTouched = mentioned.length > 0
        ? s.touchedDocs.filter((f) => mentioned.some((m) => m.re.test(f)))
        : s.touchedDocs
      if (relevantTouched.length > 0) {
        return `- [x] ${appendSystemNote(t, `已同步：${formatFileSample(relevantTouched, 4, '份')}`)}`
      }
    }
    if (mentioned.length > 0 && mentioned.every((m) => !m.exists)) {
      return `- [x] ${appendSystemNote(t, '当前仓库无对应文档文件，不适用')}`
    }
    if (s.caseType <= 2) return `- [x] ${appendSystemNote(t, `Case ${s.caseType} 局部改动不改对外契约，不适用`)}`
    if (s.finalized && s.archivedDocs.length > 0) return `- [x] ${appendSystemNote(t, `已归档：${formatFileSample(s.archivedDocs, 3, '份')}`)}`
    if (s.finalized) return `- [x] ${appendSystemNote(t, '已完成核对与归档')}`
    return full
  }
  return full
}

/** 按目标仓能力与三轴策略动态投影 `## 自查` 节（严守节边界、围栏保护、复合条款与人工勾选保留）。 */
export function projectDynamicSelfCheckSection({
  md,
  classifyHeading,
  ...rest
} = {}) {
  const { head, sections } = splitSections(md)
  if (sections.length === 0) return md
  const s = deriveSelfCheckContext(rest)
  const axisItems = buildDynamicAxisItems(s)

  const nextSections = sections.map((sec) => {
    if (classifyHeading(sec.heading) !== 'selfCheck') return sec.text
    const existingLabels = new Set()
    const lines = scanLines(sec.text).map((info) => {
      if (info.inFence) return info.raw
      const parsed = checklistItemKey(info.line)
      if (parsed) existingLabels.add(parsed.label)
      const m = /^- \[ \] (.+)$/.exec(info.line)
      if (!m) return info.raw
      const rewritten = rewriteSelfCheckClause(info.line, m[1], s)
      const nextParsed = checklistItemKey(rewritten)
      if (nextParsed) existingLabels.add(nextParsed.label)
      return rewritten
    })
    const toAppend = axisItems.filter((item) => {
      const k = checklistItemKey(item)
      return k && !existingLabels.has(k.label)
    })
    if (toAppend.length > 0) {
      while (lines.length > 1 && lines[lines.length - 1].trim() === '') lines.pop()
      lines.push(...toAppend)
    }
    return lines.join('\n')
  })
  return (sections[0].start > 0 ? [head, ...nextSections] : nextSections).join('\n')
}

/** 目标仓无自定义 PR 模板时的兜底 `## 自查` 节（按当次场景裁剪基础项与三轴必查项）。 */
export function buildFallbackSelfCheckSection({ headingTitle = '自查', ...rest } = {}) {
  const s = deriveSelfCheckContext(rest)
  const lines = [`## ${headingTitle}`, '']
  lines.push(s.verifyPassed
    ? `- [x] ${appendSystemNote('门禁验证通过', `已实证：${s.passedGates.join(' / ')} 退出码 0 @ \`${s.shortHead}\``)}`
    : '- [ ] 门禁验证通过')
  lines.push(s.gateWeakened
    ? `- [ ] ${appendSystemNote('没有弱化任何门禁或跳过测试', '检出疑似弱化门禁或跳过测试项，须人工审阅确认')}`
    : (s.verifyPassed
        ? `- [x] ${appendSystemNote('没有弱化任何门禁或跳过测试', '静态扫描未检出弱化门禁或跳过测试')}`
        : '- [ ] 没有弱化任何门禁或跳过测试'))
  lines.push(s.hasNoSecrets
    ? `- [x] ${appendSystemNote('无硬编码本机路径或凭据', '静态卫生校验 0 阻塞')}`
    : '- [ ] 无硬编码本机路径或凭据')

  if (!s.isDocsOnlyChange && (s.touchedFixtures.length > 0 || s.repoCaps.hasTestSuiteConfigured)) {
    lines.push(s.touchedFixtures.length > 0
      ? `- [x] ${appendSystemNote('新增或修改逻辑已补正反双向测试', `已补/更新：${formatFileSample(s.touchedFixtures, 3, '项')}`)}`
      : '- [ ] 新增或修改逻辑已补正反双向测试')
  }
  if (s.caseType >= 3 && (s.repoCaps.hasTdd || s.repoCaps.hasReadme || s.repoCaps.hasAgents)) {
    lines.push(s.touchedDocs.length > 0
      ? `- [x] ${appendSystemNote('对外行为或架构变更已同步对应文档', `已同步：${formatFileSample(s.touchedDocs, 4, '份')}`)}`
      : (s.finalized
          ? `- [x] ${appendSystemNote('对外行为或架构变更已同步对应文档', '已完成核对与归档')}`
          : '- [ ] 对外行为或架构变更已同步对应文档'))
  }
  if (s.caseType >= 3 && (s.archivedDocs.length > 0 || s.ledger?.specFile || s.ledger?.todoFile || s.ledger?.prdFile)) {
    lines.push(s.archivedDocs.length > 0
      ? `- [x] ${appendSystemNote('关联规划文档已于合并前成对归档', `已归档：${formatFileSample(s.archivedDocs, 3, '份')}`)}`
      : (s.finalized
          ? `- [x] ${appendSystemNote('关联规划文档已于合并前成对归档', '已完成归档同步')}`
          : '- [ ] 关联规划文档已于合并前成对归档'))
  }
  lines.push(...buildDynamicAxisItems(s))
  return lines.join('\n')
}

/** 围栏感知幂等合并 `## 自查` 节（跳过围栏内伪复选框，保留人类已勾选 `[x]` 与自定义业务项，0 重复追加）。 */
export function mergeSelfCheckSection(existingSecText, freshSecText) {
  const exScanned = scanLines(String(existingSecText ?? '').replace(/\r\n/g, '\n'))
  const frScanned = scanLines(String(freshSecText ?? '').replace(/\r\n/g, '\n'))
  const exHeading = exScanned[0]?.raw || frScanned[0]?.raw || '## 自查'
  const existingChecked = new Map()
  const existingExtras = []
  const existingExtraKeys = new Set()
  const freshKeys = new Set()

  for (const info of frScanned.slice(1)) {
    if (info.inFence) continue
    const parsed = checklistItemKey(info.line)
    if (parsed) freshKeys.add(parsed.label)
  }
  for (const info of exScanned.slice(1)) {
    if (info.inFence) continue
    const parsed = checklistItemKey(info.line)
    if (!parsed) continue
    if (parsed.checked) existingChecked.set(parsed.label, info.raw)
    if (!freshKeys.has(parsed.label) && !existingExtraKeys.has(parsed.label)) {
      existingExtraKeys.add(parsed.label)
      existingExtras.push(info.raw)
    }
  }
  const out = [exHeading]
  for (const info of frScanned.slice(1)) {
    if (info.inFence) {
      out.push(info.raw)
      continue
    }
    const parsed = checklistItemKey(info.line)
    if (parsed && !parsed.checked && existingChecked.has(parsed.label)) {
      out.push(existingChecked.get(parsed.label))
    } else {
      out.push(info.raw)
    }
  }
  if (existingExtras.length > 0) {
    while (out.length > 1 && out[out.length - 1].trim() === '') out.pop()
    out.push(...existingExtras)
  }
  return out.join('\n').trimEnd()
}

/** 独立审查完成故障注入还原后，原地回勾 PR `## 自查` 节中的故障注入条目（围栏感知，不触碰其他自查项）。 */
export function syncFaultInjectionSelfCheckLine(existingBody, restoredAt) {
  const src = String(existingBody ?? '')
  const ts = String(restoredAt ?? '').trim()
  if (!src || !ts) return { body: src, changed: false }
  const { head, sections } = splitSections(src)
  if (sections.length === 0) return { body: src, changed: false }
  let changed = false
  const targetLine = `- [x] ${appendSystemNote('高风险两阶段故障注入', `独立审查已验证必红并干净还原 @ ${ts}`)}`
  const nextSections = sections.map((sec) => {
    const title = sec.heading.replace(/^##\s+/, '').trim()
    if (!/^(?:自查|提交前自查|self[- ]?check|checklist)$/i.test(title)) return sec.text
    const lines = scanLines(sec.text).map((info) => {
      if (info.inFence) return info.raw
      const parsed = checklistItemKey(info.line)
      if (!parsed || parsed.label !== '高风险两阶段故障注入' || parsed.checked) return info.raw
      changed = true
      return targetLine
    })
    return lines.join('\n')
  })
  if (!changed) return { body: src, changed: false }
  return { body: [head.trimEnd(), ...nextSections.map((s) => s.trimEnd())].filter(Boolean).join('\n\n'), changed: true }
}
