/**
 * survey-workspace-git.mjs —— 引擎侧 Git 工作区快速探测与命令执行辅助模块。
 *
 * 从 `survey-workspace.mjs` 拆出以控制单文件体量并清晰分离 Git 探测与目录扫描职责。
 */

import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { prepareExecInvocation, resolveExecutable } from '../../kit/skills/lib/exec.mjs'
import { hasDotGitInAncestors, readHeadFast, readLooseCommitLogFast } from '../../kit/skills/lib/git-fast.mjs'
import { inspectSurveyStatusFast } from '../../kit/skills/lib/git-status-fast.mjs'
import { detectGitModeMarkers, probeGitHubEnv, probePlatformEnv, resolveRemotesTopology } from './platform/index.mjs'
import * as protocol from './protocol.mjs'
import { parseSshConfigHostMap, readTextSafe, samePath } from './text.mjs'
import {
  detectCommitStyle,
  getSystemGitConfigEntriesAsync,
  hasIgnoredTrackedImpossibleFast,
  inspectDotGitFast,
  mapProbeToAuth,
  mergeScopeConfigFast,
  parseConfigList,
  parsePorcelainV2,
  parseTagsAndOriginHead,
  readGitIndexFast,
  readUserScopeConfigFast,
} from './survey-git-fast.mjs'

const { LIKELY_DEFAULT_BRANCHES } = protocol

export function runCmd(cmd, args, opts = {}) {
  return new Promise((done) => {
    const baseEnv = opts.env === undefined ? process.env : { ...process.env, ...opts.env }
    const inv = process.platform === 'win32'
      ? prepareExecInvocation(cmd, args, { cwd: opts.cwd, env: baseEnv })
      : { cmd, args, env: baseEnv, windowsVerbatimArguments: false }
    const child = execFile(inv.cmd, inv.args, {
      cwd: opts.cwd,
      encoding: 'utf8',
      timeout: opts.timeout ?? 15000,
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
      env: inv.env,
      ...(inv.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
    }, (error, stdout, stderr) => {
      done({
        ok: error === null,
        status: error?.code ?? 0,
        missing: error?.code === 'ENOENT',
        stdout: opts.rawStdout ? (stdout ?? '') : (stdout ?? '').trim(),
        stderr: (stderr ?? '').trim(),
      })
    })
    if (child.stdin) child.stdin.on('error', () => {})
    if (opts.input !== undefined && child.stdin) child.stdin.end(opts.input)
    else if (child.stdin) child.stdin.end()
  })
}

export function git(cwd, args, opts = {}) {
  return runCmd('git', ['-c', 'core.quotepath=false', '--no-optional-locks', ...args], { ...opts, cwd })
}

export async function detectGit(root, opts = {}) {
  const { probeAuth = false, verifyToken = false, sshHostMap, mcpAvailable, offline, fastUnbornStatus = false } = opts
  const effectiveHostMap = sshHostMap === false ? {} : (sshHostMap ?? parseSshConfigHostMap())
  const dotFast = inspectDotGitFast(root)

  // 非根目录且无直属 .git 时先纯本地核查祖先是否存在 .git，避免非 Git 目录空跑 `git rev-parse`
  // 注意：不可将 --show-toplevel 与裸仓检测合并，否则裸仓会直接报错退出 128
  let top
  let isBare = false
  let isShallow = false
  let insideFlag = 'false'
  let workTreeRoot = root
  if (dotFast) {
    insideFlag = 'true'
    isShallow = dotFast.isShallow
    workTreeRoot = dotFast.workTreeRoot
  } else if (!hasDotGitInAncestors(root)) {
    if (!resolveExecutable('git')) {
      return { available: false, present: false, auth: { https: 'n/a', network: 'n/a' } }
    }
    const nonGitUserMap = readUserScopeConfigFast(null)
    const nonGitCfg = nonGitUserMap
      ? mergeScopeConfigFast(await getSystemGitConfigEntriesAsync(), nonGitUserMap)
      : parseConfigList((await git(root, ['config', '--list', '--show-scope', '--show-origin'])).stdout)
    const idName = nonGitCfg.get('user.name')
    const idEmail = nonGitCfg.get('user.email')
    const identity = {
      name: idName?.value,
      email: idEmail?.value,
      scope: idName?.scope ?? idEmail?.scope ?? 'unset',
    }
    let auth = { https: 'n/a', network: 'n/a' }
    if (probeAuth) {
      const probe = await probeGitHubEnv({
        cwd: root, remoteUrls: {}, verifyToken, mcpAvailable, offline, sshHostMap: effectiveHostMap,
      })
      auth = mapProbeToAuth(probe)
    }
    return { available: true, present: false, identity, auth }
  } else {
    top = await git(root, ['rev-parse', '--is-inside-work-tree', '--is-bare-repository', '--is-shallow-repository', '--git-dir'])
    if (top.missing) {
      return { available: false, present: false, auth: { https: 'n/a', network: 'n/a' } }
    }
    if (!top.ok || !top.stdout) {
      let auth = { https: 'n/a', network: 'n/a' }
      if (probeAuth) {
        const probe = await probeGitHubEnv({
          cwd: root, remoteUrls: {}, verifyToken, mcpAvailable, offline, sshHostMap: effectiveHostMap,
        })
        auth = mapProbeToAuth(probe)
      }
      return { available: true, present: false, auth }
    }
    const topLines = top.stdout.split('\n').map((l) => l.trim())
    insideFlag = topLines[0] || 'false'
    isBare = topLines[1] === 'true'
    isShallow = topLines[2] === 'true'
    if (!isBare && insideFlag === 'true') {
      const toplevelRes = await git(root, ['rev-parse', '--show-toplevel'])
      workTreeRoot = toplevelRes.ok && toplevelRes.stdout ? toplevelRes.stdout : root
    }
  }
  if (isBare) {
    return {
      available: true, present: true, isBare: true, isShallow: false, isRepoRoot: true,
      workTreeRoot: root, barePath: root, branch: undefined, remote: undefined, remotes: [],
      remoteUrls: {}, identity: { name: undefined, email: undefined, scope: 'unset' },
      commits: undefined, commitsState: 'unreadable', trackedPaths: [], trackedFiles: 0,
      nestedRepos: [], auth: { https: 'n/a', network: 'n/a', reason: '裸仓库没有工作区' },
    }
  }

  const userScopeMap = dotFast ? readUserScopeConfigFast(dotFast.commonDir) : null
  const fastIndexAbsent = Boolean(dotFast && !dotFast.useReftable && !existsSync(join(dotFast.workGitDir, 'index')))
  const fastTrackedPaths = dotFast ? (fastIndexAbsent ? [] : readGitIndexFast(dotFast.workGitDir, dotFast.isSha256)) : null
  const fastHeadInfo = (() => {
    if (!dotFast || dotFast.useReftable) return null
    const ht = readTextSafe(join(dotFast.workGitDir, 'HEAD'))?.trim()
    if (!ht) return null
    if (!ht.startsWith('ref:')) return { unborn: false, branch: '(detached)' }
    const refRel = ht.slice(4).trim().replace(/^\/+/, '')
    const branch = refRel.startsWith('refs/heads/') ? refRel.slice(11) : refRel
    if (existsSync(join(dotFast.commonDir, ...refRel.split('/')))) return { unborn: false, branch }
    const packed = readTextSafe(join(dotFast.commonDir, 'packed-refs')) ?? ''
    const hasPacked = packed.split('\n').some((l) => l && !l.startsWith('#') && !l.startsWith('^') && l.slice(l.indexOf(' ') + 1).trim() === refRel)
    return { unborn: !hasPacked, branch }
  })()
  const fastHeadUnborn = Boolean(fastHeadInfo?.unborn)
  const fastHeadOid = (dotFast && !dotFast.useReftable && !fastHeadUnborn) ? readHeadFast(dotFast.workGitDir, dotFast.commonDir)?.oid : null
  const skipUnbornStatus = Boolean(fastUnbornStatus && fastHeadUnborn && fastIndexAbsent)
  const fastSurveyStatus = (!skipUnbornStatus && dotFast && !dotFast.useReftable)
    ? inspectSurveyStatusFast(workTreeRoot)
    : null
  const stPromise = skipUnbornStatus
    ? Promise.resolve({ ok: true, stdout: `# branch.oid (initial)\n# branch.head ${fastHeadInfo.branch}\n` })
    : (fastSurveyStatus?.ok
        ? Promise.resolve({
            ok: true,
            stdout: [
              `# branch.oid ${fastSurveyStatus.headInfo.oid || '(initial)'}`,
              `# branch.head ${fastSurveyStatus.headInfo.detached ? '(detached)' : fastSurveyStatus.headInfo.branch}`,
              ...Array.from({ length: fastSurveyStatus.dirty }, (_, idx) => `? fast-dirty-${idx}`),
              ...fastSurveyStatus.ignored.map((p) => `! ${p}`),
            ].join('\n'),
          })
        : git(root, ['status', '--porcelain=v2', '--branch', '--ignored=matching', '--untracked-files=normal']))
  const sysEntriesPromise = userScopeMap ? getSystemGitConfigEntriesAsync() : null
  const lsIgnoredPromise = (dotFast && !dotFast.useReftable && userScopeMap)
    ? sysEntriesPromise.then((sysEntries) => (
      hasIgnoredTrackedImpossibleFast(workTreeRoot, dotFast.commonDir, fastTrackedPaths, mergeScopeConfigFast(sysEntries, userScopeMap))
        ? { ok: true, stdout: '' }
        : git(root, ['ls-files', '-i', '-c', '--exclude-standard', '-z'])
    ))
    : git(root, ['ls-files', '-i', '-c', '--exclude-standard', '-z'])
  const fastCommitLog = (fastHeadOid && !dotFast?.isShallow) ? readLooseCommitLogFast(workTreeRoot, dotFast.commonDir, fastHeadOid, 500) : null
  const logPromise = fastHeadUnborn
    ? Promise.resolve({ ok: true, stdout: '' })
    : (fastCommitLog?.complete && fastCommitLog.entries.length < 500
        ? Promise.resolve({ ok: true, stdout: fastCommitLog.entries.map((e) => `${e.author}\x1f${e.parents}\x1f${e.subject}`).join('\n') })
        : git(root, ['log', '--format=%an <%ae>\x1f%P%x1f%s', '-n', '5000']))
  const [sysEntries, cfg, st, remotes, refsRes, logRes, lsFiles, lsIgnoredRes] = await Promise.all([
    sysEntriesPromise ?? Promise.resolve(null),
    userScopeMap ? Promise.resolve(null) : git(root, ['config', '--list', '--show-scope', '--show-origin']),
    stPromise,
    dotFast && dotFast.remoteText !== null ? Promise.resolve({ ok: true, stdout: dotFast.remoteText }) : git(root, ['remote', '-v']),
    dotFast && !dotFast.useReftable && dotFast.fastTags !== null
      ? Promise.resolve(null)
      : git(root, ['for-each-ref', '--sort=-creatordate', '--format=%(refname)\t%(symref:short)', 'refs/tags', 'refs/heads', 'refs/remotes/origin']),
    logPromise,
    fastTrackedPaths !== null ? Promise.resolve(null) : git(root, ['ls-files', '-z']),
    lsIgnoredPromise,
  ])

  const isRepoRoot = dotFast ? dotFast.isRepoRoot : samePath(root, workTreeRoot)
  const config = userScopeMap ? mergeScopeConfigFast(sysEntries, userScopeMap) : parseConfigList(cfg?.ok ? cfg.stdout : '')
  const statusInfo = parsePorcelainV2(st.ok ? st.stdout : '')

  const topology = resolveRemotesTopology(remotes.stdout || '', { sshHostMap: effectiveHostMap })
  const remoteUrls = {}
  const remotePushUrls = {}
  for (const desc of topology.remotes) {
    if (desc.name && desc.fetchUrl) remoteUrls[desc.name] = desc.fetchUrl
    if (desc.name && desc.pushUrl) remotePushUrls[desc.name] = desc.pushUrl
  }
  const remoteNames = topology.remotes.map((r) => r.name).filter(Boolean)
  const remote = topology.primary?.fetchUrl
  const modeMarkers = detectGitModeMarkers(root)

  const parsedRefs = refsRes
    ? parseTagsAndOriginHead(refsRes.ok ? refsRes.stdout : '')
    : {
        tags: dotFast?.fastTags ?? [],
        originHeadBranch: dotFast?.originHeadBranch,
        localBranches: dotFast?.fastLocalBranches ?? [],
        remoteOriginBranches: dotFast?.fastRemoteOriginBranches ?? [],
      }
  const tags = parsedRefs.tags
  const originHeadBranch = parsedRefs.originHeadBranch
  const localBranches = parsedRefs.localBranches ?? []
  const remoteOriginBranches = parsedRefs.remoteOriginBranches ?? []
  const rawLogLines = logRes.ok && logRes.stdout ? logRes.stdout.split('\n').filter(Boolean) : []
  const historyAuthorsSet = new Set()
  const recentSubjects = []
  const logSlice = rawLogLines.length > 500 ? rawLogLines.slice(0, 500) : rawLogLines
  for (const line of logSlice) {
    const parts = line.split('\x1f')
    const author = parts[0] ?? ''
    const parents = (parts[1] ?? '').trim()
    const subj = parts[2] ?? ''
    if (!parents.includes(' ') && author) historyAuthorsSet.add(author)
    if (subj && recentSubjects.length < 20) recentSubjects.push(subj)
  }
  const historyAuthors = [...historyAuthorsSet]
  const commitStyle = detectCommitStyle(recentSubjects)
  const trackedPaths = fastTrackedPaths ?? (lsFiles?.ok && lsFiles.stdout ? lsFiles.stdout.split('\0').filter(Boolean) : [])
  const ignoredTracked = lsIgnoredRes.ok && lsIgnoredRes.stdout ? lsIgnoredRes.stdout.split('\0').filter(Boolean) : []

  const head = statusInfo.oid && statusInfo.oid !== '(initial)' ? statusInfo.oid : undefined
  let commits = 0
  let commitsState = 'ok'
  if (head !== undefined) {
    if (rawLogLines.length < 5000) {
      commits = rawLogLines.length
    } else {
      const count = await git(root, ['rev-list', '--count', 'HEAD'])
      if (count.ok && /^\d+$/.test(count.stdout)) commits = Number(count.stdout)
      else commitsState = 'unreadable'
    }
  }

  const currentLikelyBranch = statusInfo.head && statusInfo.head !== '(detached)' && LIKELY_DEFAULT_BRANCHES.includes(statusInfo.head)
    ? statusInfo.head
    : undefined
  const existingLikelyBranch = LIKELY_DEFAULT_BRANCHES.find((b) => localBranches.includes(b) || remoteOriginBranches.includes(b))
  let auth = { https: 'undetermined', network: 'undetermined', reason: '默认不联网、不问凭据助手' }
  if (!remote && !probeAuth) {
    auth = { https: 'n/a', network: 'n/a', reason: '没有远端（需探测本机建仓凭据可加 --probe-auth）' }
  } else if (probeAuth) {
    const probe = await probePlatformEnv({
      cwd: root,
      remoteUrls,
      topology,
      branch: statusInfo.head,
      defaultBranch: originHeadBranch || currentLikelyBranch || existingLikelyBranch || 'main',
      verifyToken,
      mcpAvailable,
      offline,
      sshHostMap: effectiveHostMap,
    })
    auth = mapProbeToAuth(probe)
  }

  return {
    available: true,
    present: true,
    isRepoRoot,
    isBare: false,
    isShallow,
    workTreeRoot,
    insideWorkTree: insideFlag === 'true',
    branch: statusInfo.head,
    originHeadBranch: originHeadBranch ?? dotFast?.originHeadBranch,
    localBranches,
    remoteOriginBranches,
    commitStyle,
    upstream: statusInfo.upstream,
    ahead: statusInfo.ahead,
    behind: statusInfo.behind,
    dirty: statusInfo.dirty,
    remote,
    remotes: remoteNames,
    remoteUrls,
    remotePushUrls,
    remoteProtocol: topology.primary?.protocol,
    providerId: topology.primaryProviderId,
    topology: {
      mode: topology.mode,
      remotes: topology.remotes,
      primary: topology.primary,
      upstream: topology.upstream,
      isFork: topology.isFork,
      hasMultiRemotes: topology.hasMultiRemotes,
      providerIds: topology.providerIds,
      primaryProviderId: topology.primaryProviderId,
    },
    localMode: modeMarkers.localMode,
    forkMode: modeMarkers.forkMode,
    standaloneMode: modeMarkers.standaloneMode,
    reachableRoot: workTreeRoot,
    identity: {
      name: config.get('user.name')?.value,
      email: config.get('user.email')?.value,
      scope: config.get('user.name')?.scope ?? 'unset',
      credentialHelper: config.get('credential.helper')?.value,
      credentialHelperScope: config.get('credential.helper')?.scope,
    },
    tags,
    historyAuthors,
    commits,
    commitsState,
    trackedPaths,
    trackedFiles: trackedPaths.length,
    head,
    initDefaultBranch: config.get('init.defaultbranch')?.value,
    hooksPath: config.get('core.hookspath')?.value,
    hooksPathScope: config.get('core.hookspath')?.scope,
    auth,
    _sshHostMap: effectiveHostMap,
    _hasGit: true,
    _ignoredTracked: ignoredTracked,
    _statusIgnored: statusInfo.ignored,
  }
}
