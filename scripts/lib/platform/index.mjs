/**
 * platform/index.mjs —— 引擎侧平台适配薄入口（单源委托 `kit/skills/lib/platform*.mjs`）。
 */

import { buildNonInteractiveEnv } from '../../../kit/skills/lib/exec.mjs'
import { defaultSleep, executeGitHubRestWithRetry, parseRawRemotesInput, redactPlatformTokens } from '../../../kit/skills/lib/platform-http.mjs'
import {
  DEFAULT_PROBE_TIMEOUT_MS, TOKEN_VAULT, buildOneClickPrUrl, defaultCommandRunner, defaultHttpsRequest,
  detectRemoteProtocol, normalizeGitHubRepo, parseSshConfigDetails, parseSshConfigHostMap,
  probeGitHubEnvCore, probePlatformEnvCore, probeSshTransport,
} from '../../../kit/skills/lib/platform-probe.mjs'
import {
  BUILTIN_PROVIDER_IDS, CAPABILITY_KEYS, GENERIC_GIT_PROVIDER, GITCODE_PROVIDER, GITEA_PROVIDER, GITEE_PROVIDER,
  GITHUB_PROVIDER, GITLAB_PROVIDER, NONE_CAPABILITIES, buildIssueWebUrl, getHostingProvider, listHostingProviders,
  normalizeGenericRepo, registerHostingProvider, resolveRemoteDescriptor, resolveRemoteTarget,
} from '../../../kit/skills/lib/platform-registry.mjs'
import {
  classifyWorkspaceIdentity as kitClassifyWorkspaceIdentity, createProviderClient, detectGitModeMarkers,
  hasForkModeMarker, hasLocalOnlyMarker, hasStandaloneModeMarker, normalizeDeclaredRepo,
} from '../../../kit/skills/lib/platform.mjs'

export {
  BUILTIN_PROVIDER_IDS, CAPABILITY_KEYS, DEFAULT_PROBE_TIMEOUT_MS, GENERIC_GIT_PROVIDER, GITCODE_PROVIDER,
  GITEA_PROVIDER, GITEE_PROVIDER, GITHUB_PROVIDER, GITLAB_PROVIDER, NONE_CAPABILITIES, TOKEN_VAULT,
  buildIssueWebUrl, buildNonInteractiveEnv, buildOneClickPrUrl, createProviderClient,
  defaultCommandRunner as defaultRunCommand, defaultHttpsRequest, detectGitModeMarkers, detectRemoteProtocol,
  getHostingProvider, hasForkModeMarker, hasLocalOnlyMarker, hasStandaloneModeMarker, listHostingProviders,
  normalizeDeclaredRepo, normalizeGitHubRepo, parseSshConfigHostMap, probePlatformEnvCore, probeSshTransport,
  redactPlatformTokens, registerHostingProvider, resolveRemoteDescriptor, resolveRemoteTarget,
}

/** 解析 0 / 单 / Fork / 多远端拓扑模型（兼容 `git remote -v` 文本、`{ name: url }` 与数组）。 */
export function resolveRemotesTopology(remotesInput, opts = {}) {
  const sshHostMap = opts.sshHostMap === false ? {} : (opts.sshHostMap ?? parseSshConfigHostMap(opts.sshConfig))
  const remotes = parseRawRemotesInput(remotesInput, opts.remotePushUrls).map((e) => resolveRemoteDescriptor(e, { sshHostMap }))
  const primary = remotes.find((r) => r.name === 'origin') ?? remotes.find((r) => !r.isUpstream) ?? remotes[0]
  const upstream = remotes.find((r) => r.name === 'upstream' || r.isUpstream)
  const isFork = Boolean(
    upstream && primary && upstream !== primary
    && ((upstream.repoSlug && primary.repoSlug && upstream.repoSlug.toLowerCase() !== primary.repoSlug.toLowerCase())
      || ((!upstream.repoSlug || !primary.repoSlug) && upstream.fetchUrl !== primary.fetchUrl)),
  )
  const mode = remotes.length === 0 ? 'none' : (remotes.length === 1 ? 'single' : (isFork ? 'fork' : 'multi'))
  return {
    mode, remotes, primary, upstream, isFork, hasMultiRemotes: remotes.length > 1,
    providerIds: [...new Set(remotes.map((r) => r.providerId))], primaryProviderId: primary?.providerId, sshHostMap,
  }
}

const genericRole = (role, reason, extra = {}) => ({
  role, providerId: role === 'local-only' ? 'none' : 'generic-git', capabilities: NONE_CAPABILITIES, reason, ...extra,
})

/** 通用 Git 与非 GitHub 托管远端的保守身份判定（匿名 HTTPS 缺写证明归 undetermined）。 */
export function classifyGenericIdentity({ gitFacts = {}, declaredRepo, localMode = false, forkMode = false, standaloneMode = false, sshHostMap, topology } = {}) {
  if (localMode === true) return genericRole('local-only', '存在 .git/pf-local-mode 标记：按纯本地项目处置')
  const primaryUrl = topology?.primary?.fetchUrl ?? gitFacts.remoteUrls?.origin
    ?? (gitFacts.remoteUrls && typeof gitFacts.remoteUrls === 'object' ? Object.values(gitFacts.remoteUrls).find(Boolean) : undefined) ?? gitFacts.remote
  if (gitFacts.present !== true || !primaryUrl) return genericRole('local-only', '还没有配置远端仓库：按纯本地工作区处置')
  if (forkMode === true) return genericRole('contributor-fork', '存在 .git/pf-fork-mode 标记：按贡献者 Fork 协作处置')
  const upstreamUrl = topology?.upstream?.fetchUrl ?? gitFacts.remoteUrls?.upstream
  const primarySlug = normalizeGenericRepo(primaryUrl), upstreamSlug = normalizeGenericRepo(upstreamUrl), declaredSlug = normalizeGenericRepo(declaredRepo)
  if (upstreamUrl && ((primarySlug && upstreamSlug && primarySlug !== upstreamSlug) || (!primarySlug && upstreamUrl !== primaryUrl))) {
    return genericRole('contributor-fork', `存在独立 upstream（${upstreamUrl}）与 origin（${primaryUrl}），按贡献者 Fork 协作处置`)
  }
  if (declaredSlug && primarySlug && declaredSlug.toLowerCase() !== primarySlug.toLowerCase()) {
    return genericRole('contributor-fork', `声明源仓库（${declaredSlug}）与 origin（${primarySlug}）不一致，按贡献者 Fork 协作处置`)
  }
  if (standaloneMode === true) return genericRole('maintainer', '存在 .git/pf-standalone-mode 标记：按独立个人项目维护者处置', { collaborationScope: 'owner' })
  const effHostMap = sshHostMap === false ? {} : (sshHostMap ?? parseSshConfigHostMap())
  const primaryDesc = topology?.primary ?? resolveRemoteDescriptor(primaryUrl, { sshHostMap: effHostMap })
  if (primaryDesc?.isLocal === true || /^file:\/\//i.test(primaryUrl)) {
    return genericRole('maintainer', `本地路径或 file:// 通用远端（${primaryUrl}）：按维护者处置`, { collaborationScope: 'owner' })
  }
  if (declaredSlug && primarySlug && declaredSlug.toLowerCase() === primarySlug.toLowerCase()) {
    return genericRole('maintainer', `声明源仓库（${declaredSlug}）与通用远端（${primarySlug}）匹配：按维护者处置`, { collaborationScope: 'owner' })
  }
  const pushUrl = topology?.primary?.pushUrl ?? gitFacts.remotePushUrls?.origin
  const pushDesc = pushUrl && pushUrl !== primaryUrl ? resolveRemoteDescriptor(pushUrl, { sshHostMap: effHostMap }) : null
  const hasPushOverride = Boolean(pushDesc && (pushDesc.isLocal === true || pushDesc.protocol === 'ssh' || /^https?:\/\/[^/@\s]+@/i.test(pushUrl)))
  const hasAuthCreds = Boolean(gitFacts.auth?.https?.hasToken === true || gitFacts.auth?.https?.username || gitFacts.auth?.https?.state === 'available')
  if (/^https?:\/\//i.test(primaryUrl) && !/^https?:\/\/[^/@\s]+@/i.test(primaryUrl) && !hasPushOverride && !hasAuthCreds) {
    return genericRole('undetermined', `匿名 HTTP(S) 通用 Git 远端（${primaryUrl}）缺少写权限与正本归属证据，按 undetermined 保守处置（可配 .git/pf-standalone-mode 或在 AGENTS.md「取舍」写 role）`)
  }
  return genericRole('maintainer', '未匹配特定平台适配器，已降级为通用 Git（generic-git）放行本地分支、审查与合并流程（跳过远端 REST API 自动化）', { collaborationScope: 'owner' })
}

/** 按注册表与多远端拓扑分发工作区身份判定（单源委托 `kit/skills/lib/platform.mjs`）。 */
export function classifyTopologyIdentity(opts = {}) {
  const gitFacts = opts.gitFacts ?? {}
  const sshHostMap = opts.sshHostMap === false ? {} : (opts.sshHostMap ?? gitFacts.topology?.sshHostMap ?? parseSshConfigHostMap())
  const topology = gitFacts.topology ?? resolveRemotesTopology(gitFacts.remoteUrls ?? gitFacts.remote, { sshHostMap })
  if (opts.localMode === true || topology.mode === 'none') {
    return genericRole('local-only', opts.localMode === true ? '存在 .git/pf-local-mode 标记：按纯本地项目处置' : '还没有配置远端仓库：按纯本地工作区处置')
  }
  const provider = getHostingProvider(topology.primaryProviderId) ?? GENERIC_GIT_PROVIDER
  const res = provider.id === 'github'
    ? kitClassifyWorkspaceIdentity({ ...opts, sshHostMap })
    : classifyGenericIdentity({ ...opts, sshHostMap, topology })
  return { ...res, providerId: res.role === 'local-only' ? 'none' : (provider.id ?? res.providerId), capabilities: res.role === 'local-only' ? NONE_CAPABILITIES : provider.capabilities }
}

/** 按注册表与多远端拓扑解析工作区身份（含 `.git/pf-*-mode` 与按需 GitHub API 权限查询）。 */
export async function resolveTopologyIdentity(opts = {}) {
  const { cwd, gitFacts = {}, declaredRepo, probeApi, probeEnvResult, client, localIdentity, localMode, forkMode, standaloneMode, sshHostMap, fetchApi = false } = opts
  const effectiveHostMap = sshHostMap === false ? {} : (sshHostMap ?? gitFacts.topology?.sshHostMap ?? parseSshConfigHostMap())
  const topology = gitFacts.topology ?? resolveRemotesTopology(gitFacts.remoteUrls ?? gitFacts.remote, { sshHostMap: effectiveHostMap })
  const markers = cwd ? detectGitModeMarkers(cwd) : { localMode: false, forkMode: false, standaloneMode: false }
  const effLocal = typeof localMode === 'boolean' ? localMode : markers.localMode
  const effFork = typeof forkMode === 'boolean' ? forkMode : markers.forkMode
  const effStandalone = typeof standaloneMode === 'boolean' ? standaloneMode : markers.standaloneMode
  if (effLocal || topology.mode === 'none') {
    return genericRole('local-only', effLocal ? '存在 .git/pf-local-mode 标记：按纯本地项目处置' : '还没有配置远端仓库：按纯本地工作区处置')
  }
  const provider = getHostingProvider(topology.primaryProviderId) ?? GENERIC_GIT_PROVIDER
  let resolvedProbeApi = probeApi
  if (provider.id === 'github' && !resolvedProbeApi && fetchApi && !effFork && !effStandalone) {
    const originRepo = normalizeGitHubRepo(topology.primary?.fetchUrl ?? gitFacts.remoteUrls?.origin ?? gitFacts.remote, effectiveHostMap)
    const ghClient = originRepo ? (client || createEngineGitHubClient({ cwd, probeResult: probeEnvResult })) : null
    if (ghClient && ghClient.channel !== 'none') {
      try { resolvedProbeApi = await ghClient.getRepoPermissions(originRepo) } catch { resolvedProbeApi = undefined }
    }
  }
  return classifyTopologyIdentity({
    gitFacts: probeEnvResult && !gitFacts.auth ? { ...gitFacts, auth: probeEnvResult } : gitFacts,
    declaredRepo, probeApi: resolvedProbeApi, localIdentity, localMode: effLocal, forkMode: effFork, standaloneMode: effStandalone, sshHostMap: effectiveHostMap, topology,
  })
}

/** 引擎侧 GitHub 双轨探测适配（单源复用 `kit/skills/lib/platform-probe.mjs`）。 */
export async function probeEngineGitHubEnv(opts = {}) {
  const { cwd = process.cwd(), remoteUrls = {}, branch, defaultBranch = 'main', timeoutMs = DEFAULT_PROBE_TIMEOUT_MS, mcpAvailable, verifyToken = false, offline, probeNetwork = true, runner, httpRequest = defaultHttpsRequest, env = process.env, sshHostMap } = opts
  const effectiveHostMap = sshHostMap === false ? {} : (sshHostMap ?? parseSshConfigHostMap())
  const core = await probeGitHubEnvCore({
    cwd, remoteUrls, branch, defaultBranch, timeoutMs, probeNetwork, mcpAvailable, verifyToken, offline,
    runner: runner ?? defaultCommandRunner, httpRequest, env, sshHostMap: effectiveHostMap,
    sshDetails: sshHostMap === undefined ? parseSshConfigDetails(undefined, env) : undefined,
  })
  const result = {
    probed: true, hasRemote: Boolean(core.originUrl || core.upstreamUrl),
    https: core.httpsPublic, ssh: core.ssh, ghBridge: core.ghBridge,
    ghCli: { installed: core.ghCli.installed, authenticated: core.ghCli.authenticated, ...(core.ghCli.login ? { login: core.ghCli.login } : {}), reason: core.ghCli.reason },
    originProtocol: detectRemoteProtocol(core.originUrl), protocolMismatch: core.mismatch, remediationCmd: core.remediationCmd, apiChannel: core.apiChannel,
    details: {
      hasRemote: Boolean(core.originUrl || core.upstreamUrl), originRepo: core.originRepo, upstreamRepo: core.upstreamRepo, targetRepo: core.targetRepo,
      ...(core.sshTargetHost !== 'github.com' ? { sshAlias: core.sshTargetHost } : {}),
      tokenStatus: core.tokenStatus, mcpAvailable: core.resolvedMcpAvailable, canPushSsh: core.sshWorks,
      canPushHttps: (core.httpsPublic.state === 'available' && core.httpsPublic.tokenValid !== false) || (core.ghCli.authenticated && core.ghBridge.configured),
    },
  }
  if (core.memoryToken && core.tokenVerified) TOKEN_VAULT.set(result, core.memoryToken)
  return result
}

/** 按注册表与多远端拓扑调度平台环境探测；无远端时工作区能力忠实报告 none。 */
export async function probeTopologyEnv(opts = {}) {
  const effectiveHostMap = opts.sshHostMap === false ? {} : (opts.sshHostMap ?? parseSshConfigHostMap())
  const topology = opts.topology ?? resolveRemotesTopology(opts.remoteUrls, { sshHostMap: effectiveHostMap })
  if (topology.mode === 'none') {
    const res = await probeEngineGitHubEnv({ ...opts, sshHostMap: effectiveHostMap })
    return { ...res, providerId: 'none', capabilities: NONE_CAPABILITIES }
  }
  const provider = getHostingProvider(topology.primaryProviderId) ?? GENERIC_GIT_PROVIDER
  if (provider.id === 'github') return { ...(await probeEngineGitHubEnv({ ...opts, sshHostMap: effectiveHostMap })), providerId: 'github', capabilities: provider.capabilities }
  if (provider.id === 'generic-git') {
    return {
      probed: true, providerId: 'generic-git', capabilities: NONE_CAPABILITIES,
      https: { state: 'n/a', hasToken: false, reason: '通用 Git 远端' }, ssh: { state: 'generic-git', reason: '通用 Git 远端' },
      apiChannel: { tier: 'offline', delegateToHostMcp: false, reason: '通用 Git 远端无平台 API 通道，支持纯 Git 推送与本地合流' },
    }
  }
  const core = await probePlatformEnvCore({
    ...opts, providerId: provider.id, apiBaseUrl: opts.apiBaseUrl ?? provider.defaultApiBase,
    repoSlug: opts.repoSlug ?? topology.primary?.repoSlug ?? null, host: opts.host ?? topology.primary?.resolvedHost ?? topology.primary?.host ?? null,
  })
  return { probed: true, providerId: provider.id, capabilities: provider.capabilities, https: core.httpsPublic, ssh: core.ssh, apiChannel: core.apiChannel }
}

/** 构造仅开启「开关 A」（禁直推/强推/删分支 + 要求 PR 与 Checks）的分支保护载荷。 */
export function buildSwitchABranchProtectionPayload({ requiredChecks = [], strictStatusChecks = true, enforceAdmins = true, requiredApprovingReviewCount = 0 } = {}) {
  const reviewCount = Number(requiredApprovingReviewCount ?? 0)
  if (!Number.isFinite(reviewCount) || reviewCount < 0 || reviewCount >= 1) {
    throw new Error('开关 A 分支保护禁止设置 required_approving_review_count >= 1（仅阻断直推/强推/删分支并接入 PR 与 Checks）')
  }
  const contexts = Array.isArray(requiredChecks) ? [...new Set(requiredChecks.map((i) => String(i ?? '').trim()).filter(Boolean))] : []
  return {
    required_status_checks: { strict: Boolean(strictStatusChecks), contexts }, enforce_admins: Boolean(enforceAdmins),
    required_pull_request_reviews: { dismiss_stale_reviews: false, require_code_owner_reviews: false, required_approving_review_count: 0 },
    restrictions: null, required_linear_history: false, allow_force_pushes: false, allow_deletions: false,
    block_creations: false, required_conversation_resolution: false, lock_branch: false, allow_fork_syncing: false,
  }
}

const isPermissionError = (err) => Boolean(err && (err.status === 403 || err.status === 401 || /403|forbidden|resource not accessible|must have (?:triage|write|admin) access|permission|upgrade to github pro/i.test(String(err.message ?? ''))))

/** 创建引擎侧精简 GitHub 双通道客户端（权限探测与开关 A 分支保护，单源委托 kit/skills/lib/platform-http.mjs）。 */
export function createEngineGitHubClient({
  cwd = process.cwd(), probeResult, channel, env = process.env, timeoutMs = DEFAULT_PROBE_TIMEOUT_MS,
  maxRetries = 2, retryBaseDelayMs = 80, sleep = defaultSleep, runner = defaultCommandRunner, httpRequest = defaultHttpsRequest,
} = {}) {
  const safeEnv = buildNonInteractiveEnv(env)
  const token = (probeResult && TOKEN_VAULT.has(probeResult) ? TOKEN_VAULT.get(probeResult) : undefined)
    || (typeof safeEnv?.GH_TOKEN === 'string' && safeEnv.GH_TOKEN.trim())
    || (typeof safeEnv?.GITHUB_TOKEN === 'string' && safeEnv.GITHUB_TOKEN.trim()) || undefined
  const tier = probeResult?.apiChannel?.tier
  const resolvedChannel = channel
    || (tier === 'gh-cli' ? 'gh-cli' : (tier === 'node-https-token' || token ? 'node-https-token' : (['mcp-delegate', 'half-duplex', 'offline', 'none'].includes(tier) ? 'none' : 'gh-cli')))

  const rest = (method, path, opts = {}) => executeGitHubRestWithRetry({
    channel: resolvedChannel, method, path, ...opts, token, cwd, safeEnv, timeoutMs,
    maxRetries, retryBaseDelayMs, sleep, runner, httpRequest,
  })

  const reqRB = (repo, branch) => {
    const norm = normalizeGitHubRepo(repo)
    if (!norm) throw new Error(`无效的 GitHub 仓库名：${repo}`)
    const branchName = branch === undefined ? undefined : String(branch ?? '').trim()
    if (branch !== undefined && !branchName) throw new Error('分支名不能为空')
    return { norm, branchName }
  }
  const wrapBpErr = (err, repo, branchName, extra = {}) => {
    if (isPermissionError(err)) return { ok: false, fallbackToHooks: true, status: err?.status || 403, reason: err?.message || 'HTTP 403/权限受限，无法操作分支保护，请降级改用本地 .githooks/pre-push', repo, branch: branchName, ...extra }
    throw err
  }

  return {
    channel: resolvedChannel, rest,
    async getRepoPermissions(repo) {
      const { norm } = reqRB(repo), data = await rest('GET', `/repos/${norm}`), p = data?.permissions ?? {}
      let login = probeResult?.apiChannel?.login
      if (!login) { try { login = (await rest('GET', '/user'))?.login } catch {} }
      return {
        repo: norm, viewerPermission: p.admin ? 'ADMIN' : (p.maintain ? 'MAINTAIN' : (p.push ? 'WRITE' : (p.pull ? 'READ' : 'NONE'))),
        canPush: Boolean(p.push || p.maintain || p.admin), isFork: data?.fork === true, parent: data?.parent?.full_name,
        defaultBranch: data?.default_branch, private: data?.private === true, owner: data?.owner?.login, login,
      }
    },
    async getBranchProtection(repo, branch) {
      const { norm, branchName } = reqRB(repo, branch)
      try { return { ok: true, protected: true, repo: norm, branch: branchName, protection: await rest('GET', `/repos/${norm}/branches/${encodeURIComponent(branchName)}/protection`) } } catch (err) {
        if (err?.status === 404) return { ok: true, protected: false, status: 404, repo: norm, branch: branchName, protection: null }
        return wrapBpErr(err, norm, branchName, { protected: null })
      }
    },
    async applyBranchProtectionSwitchA(repo, branch, opts = {}) {
      const { norm, branchName } = reqRB(repo, branch), payload = buildSwitchABranchProtectionPayload(opts)
      try { return { ok: true, repo: norm, branch: branchName, mode: 'switch-a', payload, protection: await rest('PUT', `/repos/${norm}/branches/${encodeURIComponent(branchName)}/protection`, { body: payload }) } } catch (err) {
        return wrapBpErr(err, norm, branchName, { payload })
      }
    },
  }
}

export {
  classifyTopologyIdentity as classifyWorkspaceIdentity, createEngineGitHubClient as createGitHubClient,
  createEngineGitHubClient as createPlatformClient, probeEngineGitHubEnv as probeGitHubEnv,
  probeTopologyEnv as probePlatformEnv, resolveTopologyIdentity as resolveWorkspaceIdentity,
}
