/**
 * claims.mjs —— 契约回查：已经写进项目里的那句话，现在还成立吗。
 *
 * ## 它治的病
 *
 * `compose-agents.mjs` 把项目事实渲染进 `AGENTS.md` 之后，那些字就成了**死文字**。
 * 项目换了默认分支、删了脚本、搬了工作记录目录，契约仍然写着旧值——**没有任何门禁看得见**。
 * 表现不是报错，是后来的人照着契约跑，得到「命令不存在」「文件不存在」。
 *
 * `compose-agents --check` 看不出这一种：它比的是「这份文件与**这次渲染**是否一致」，
 * 而渲染用的还是同一批事实，两边一起错，比出来的结果是「一致」。
 *
 * 所以这里换一个方向：**从已写下的文字里读出它承诺了什么，再拿项目现状去核对。**
 *
 * ## 为什么按形状判，不按清单判
 *
 * 逐项清单（默认分支、工作目录、版本来源、发布说明、运行环境……）每加一种契约就要加一段
 * 代码，而漏掉的那一段不会有人发现。这里只认**会失效的形状**，两条：
 *
 *   - 文中的仓库内路径 → 它得真的在；
 *   - 文中的分支名 → 它得就是现在那个默认分支。
 *
 * 这两条覆盖的正是「项目变了而契约没变」这一类：换分支、删脚本、搬目录。新增一种契约时，
 * 只要它写成路径或分支，就自动被覆盖，不用改这里。
 *
 * 不判命令：一条写对的命令与一条写错的命令在文本上长得一样，要判就得**真的执行它**，
 * 而交付体检不该跑用户项目的构建。那一层由项目自己的门禁负责。
 */

import {
  extractContractClaims, extractMarkdownSectionBody,
} from '../../kit/skills/lib/doc-facts.mjs'
import { markerRegions } from './protocol.mjs'

/**
 * 把文中出现的路径、目录前缀、脚本（含 CWD 归属）与分支名抽出来。
 *
 * 委托 `kit/skills/lib/doc-facts.mjs` 单源 CWD 感知解析器，与 `govern-docs.mjs` 共享同一真相源。
 *
 * @returns {{ paths: string[], optionalPaths: string[], dirs: string[], branches: string[], scripts: string[], scriptRefs: Array<{ cwd: string, script: string }> }}
 */
export function claimsOf(text) {
  return extractContractClaims(text, { ignoreAfterDecisionsHeading: true })
}

function resolveMissingScriptRefs(scriptRefs, rootScripts, byDir, readJson) {
  const missing = []
  const jsonCache = new Map()
  const loadJson = (rel) => {
    if (jsonCache.has(rel)) return jsonCache.get(rel)
    const val = typeof readJson === 'function' ? readJson(rel) : null
    jsonCache.set(rel, val)
    return val
  }
  for (const ref of scriptRefs) {
    const cwd = String(ref?.cwd ?? '').replace(/^\/+|\/+$/g, '')
    const name = ref?.script
    if (!name) continue
    let found = false
    if (byDir && Array.isArray(byDir[cwd])) {
      found = byDir[cwd].includes(name)
    } else if (typeof readJson === 'function' && cwd) {
      const pkg = loadJson(`${cwd}/package.json`)
      found = Boolean(pkg?.scripts && Object.prototype.hasOwnProperty.call(pkg.scripts, name))
    } else if (!cwd) {
      found = rootScripts.has(name)
    }
    if (!found) missing.push(cwd ? `${cwd}:${name}` : name)
  }
  return [...new Set(missing)]
}

/**
 * 核对一批承诺，返回每条的判定。
 *
 * `exists` 由调用方注入：这个模块不认识文件系统，好让它能被夹具直接调用——造一堆真实
 * 文件去测「文件不存在时会不会报」既慢又会误伤。
 *
 * 没有承诺可查时**不返回任何条目**，而不是返回一条「通过」：一条恒真的判据看起来在工作，
 * 实际什么都没验，而那正是这类检查最容易退化的形状。
 *
 * @param {string} text 已写下的契约（通常是项目里的 `AGENTS.md`）
 * @param {object} facts 勘察事实
 * @param {(rel: string) => boolean} exists 这个相对路径在这个项目里存在吗
 * @param {{ readJson?: (rel: string) => any }} [opts]
 * @returns {Array<{ id: string, ok: boolean, detail: string }>}
 */
export function verifyClaims(text, facts, exists, { readJson } = {}) {
  const out = []
  const { paths, optionalPaths, dirs, branches, scripts, scriptRefs } = claimsOf(text)
  const optional = new Set(optionalPaths)

  const actual = facts?.conventions?.defaultBranch ?? facts?.git?.originHeadBranch
  if (branches.length > 0 && actual) {
    const wrong = branches.filter((b) => b !== actual && b !== 'HEAD')
    out.push({
      id: 'claim.branch',
      ok: wrong.length === 0,
      level: wrong.length === 0 ? 'ok' : 'missing',
      detail: wrong.length === 0
        ? `契约里的分支名与当前默认分支（${actual}）一致`
        : `契约里写着 ${wrong.join('、')}，而当前默认分支是 ${actual}——照它跑会切到一条不存在的分支`,
    })
  }

  const allPaths = [...new Set([
    ...paths,
    ...dirs.map((d) => d.replace(/\/+$/, '')),
  ])].sort()

  if (allPaths.length > 0) {
    const missing = allPaths.filter((p) => !exists(p))
    const required = missing.filter((p) => !optional.has(p))
    const optionalMissing = missing.filter((p) => optional.has(p))
    const optionalNote = optionalMissing.length > 0
      ? `（另有 ${optionalMissing.length} 处写着「若存在」的路径确实还没建：${optionalMissing.join('、')}）`
      : ''
    let level = required.length === 0 ? 'ok' : 'missing'
    let managedOnlyMissing = false
    if (required.length > 0) {
      const source = String(text ?? '').replace(/\r\n/g, '\n')
      const { regions } = markerRegions(source, 'AGENTS.md')
      const devProfileBody = extractMarkdownSectionBody(source, 'Dev Profile')
      const hasSectionHeadings = /^##\s+/m.test(source)
      if (regions.length > 0 || devProfileBody || hasSectionHeadings) {
        const lines = source.split('\n')
        const authChunks = regions.map((r) => lines.slice(r.start, r.end + 1).join('\n'))
        if (devProfileBody) authChunks.push(`## Dev Profile\n${devProfileBody}`)
        if (regions.length === 0) {
          const buildVerifyBody = extractMarkdownSectionBody(source, '环境与构建验证')
          if (buildVerifyBody) authChunks.push(`## 环境与构建验证\n${buildVerifyBody}`)
        }
        const authClaims = authChunks.length > 0 ? claimsOf(authChunks.join('\n\n')) : { paths: [], dirs: [] }
        const authSet = new Set([
          ...authClaims.paths,
          ...authClaims.dirs.map((d) => d.replace(/\/+$/, '')),
        ])
        if (!required.some((p) => authSet.has(p))) {
          level = 'notice'
          managedOnlyMissing = true
        }
      }
    }
    out.push({
      id: 'claim.path',
      ok: required.length === 0,
      level,
      detail: required.length === 0
        ? `${allPaths.length - optionalMissing.length} 个契约里点名的路径都还在${optionalNote}`
        : (managedOnlyMissing
            ? `契约非受管手写正文中存在疑似旧路径：${required.join('、')}——未触及受管区或 Dev Profile，不阻断交付，可按需核对${optionalNote}`
            : `契约里点名的这些路径已经不在了：${required.join('、')}——照着它做的人会找不到东西${optionalNote}`),
    })
  }

  const byDir = facts?.ecosystem?.packageScriptsByDir && typeof facts.ecosystem.packageScriptsByDir === 'object'
    ? facts.ecosystem.packageScriptsByDir
    : null
  if (scripts.length > 0 && Array.isArray(facts?.ecosystem?.packageScripts)) {
    const pkgScripts = new Set(facts.ecosystem.packageScripts)
    const refs = Array.isArray(scriptRefs) && scriptRefs.length > 0
      ? scriptRefs
      : scripts.map((s) => ({ cwd: '', script: s }))
    const missingScripts = resolveMissingScriptRefs(refs, pkgScripts, byDir, readJson)
    out.push({
      id: 'claim.script',
      ok: missingScripts.length === 0,
      level: missingScripts.length === 0 ? 'ok' : 'missing',
      detail: missingScripts.length === 0
        ? `契约里引用的 ${refs.length} 个脚本都在 package.json 中`
        : `契约里引用的这些包管理器脚本已不在 package.json 中：${missingScripts.join('、')}——照它跑会报脚本不存在`,
    })
  } else if (Array.isArray(scriptRefs) && scriptRefs.some((r) => r.cwd) && (byDir || typeof readJson === 'function')) {
    const subdirRefs = scriptRefs.filter((r) => r.cwd)
    const missingScripts = resolveMissingScriptRefs(subdirRefs, new Set(), byDir, readJson)
    out.push({
      id: 'claim.script',
      ok: missingScripts.length === 0,
      level: missingScripts.length === 0 ? 'ok' : 'missing',
      detail: missingScripts.length === 0
        ? `契约里引用的 ${subdirRefs.length} 个子目录脚本都在对应 package.json 中`
        : `契约里引用的这些子目录包管理器脚本已不在对应 package.json 中：${missingScripts.join('、')}——照它跑会报脚本不存在`,
    })
  }

  return out
}

/** 这条承诺可能产出哪些 id。供 `review.mjs` 与门禁共用，免得两边各写一份。 */
export const CLAIM_IDS = Object.freeze(['claim.branch', 'claim.path', 'claim.script'])
