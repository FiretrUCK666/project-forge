/**
 * architecture-map-verify.mjs —— 轻量只读架构图同步校验叶子内核（零渲染/静态分析重型依赖）。
 *
 * 供 `scripts/lib/survey-docs.mjs` 与 `kit/skills/lib/architecture-map.mjs` 单源共用，
 * 避免勘察/体检/契约生成热路径在仅核对同步签名时加载整套视觉渲染与静态分析管线。
 */

import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { EXIT } from './exit-codes.mjs'
import { verifyArchitectureMapHeader } from './feature-map-graph.mjs'
import { containsHomedirLeak, posixPath, readTextSafe } from './git-core.mjs'
import { readDecisions } from './profile.mjs'

export { containsHomedirLeak }
export const DEFAULT_FEATURE_MAP_REL = 'docs/feature-map.json'
export const ARCHITECTURE_MAP_REL = 'docs/architecture-map.html'
export const ARCHITECTURE_MAP_OPT_OUT_DECISION = 'no-architecture-html'

export function resolveArchitectureMapOutRel(outRel) {
  const norm = posixPath(String(outRel || ARCHITECTURE_MAP_REL).trim()).replace(/^\.\//, '')
  return norm || ARCHITECTURE_MAP_REL
}

export function isArchitectureMapOptedOut(repoRoot) {
  const root = resolve(repoRoot)
  const agentsText = readTextSafe(join(root, 'AGENTS.md'))
  if (!agentsText) return false
  return readDecisions(agentsText).has(ARCHITECTURE_MAP_OPT_OUT_DECISION)
}

const DIRTY_DIFF_CLASS_RE = /\bpf-diff-(?:added|modified|removed|impacted)\b/
const DIRTY_DIFF_ATTR_RE = /\bdata-diff-state\s*=\s*["'](?:added|modified|removed|impacted)["']/i
const VISUAL_DATA_SCRIPT_RE = /<script\b[^>]*\bid=["']pf-visual-data["'][^>]*>([\s\S]*?)<\/script>/i

/**
 * 校验常青 `docs/architecture-map.html` 是否残留临时 diff 脏态（两层校验，免疫 `<style>` 静态 CSS 声明）：
 * 1. 解析 `pf-visual-data` JSON，阻断 `hasActiveDiff === true` 或任意非 `context` 的 `diffState` 节点；
 * 2. 剥离全部 `<style>` 与 `<script>` 块后扫描 DOM 是否残留 `pf-diff-*` 或 `data-diff-state` 脏态。
 */
export function detectDirtyDiffOverlay(html) {
  const raw = String(html || '')
  if (!raw) return { dirty: false, detail: null }

  const dataMatch = VISUAL_DATA_SCRIPT_RE.exec(raw)
  if (dataMatch) {
    try {
      const payload = JSON.parse(dataMatch[1])
      if (payload?.hasActiveDiff === true) {
        return { dirty: true, detail: 'pf-visual-data hasActiveDiff=true' }
      }
      const nodeLists = [
        Array.isArray(payload?.tree?.nodes) ? payload.tree.nodes : [],
        Array.isArray(payload?.diagrams?.architecture?.nodes) ? payload.diagrams.architecture.nodes : [],
      ]
      for (const list of nodeLists) {
        const hit = list.find((n) => n?.diffState && n.diffState !== 'context')
        if (hit) {
          return { dirty: true, detail: `pf-visual-data node "${hit.id || 'unknown'}" diffState=${hit.diffState}` }
        }
      }
    } catch { /* ignore unparseable script block; fall through to DOM strip check */ }
  }

  const strippedDom = raw
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  const classHit = DIRTY_DIFF_CLASS_RE.exec(strippedDom)
  if (classHit) return { dirty: true, detail: `DOM class ${classHit[0]}` }
  const attrHit = DIRTY_DIFF_ATTR_RE.exec(strippedDom)
  if (attrHit) return { dirty: true, detail: `DOM attr ${attrHit[0]}` }

  return { dirty: false, detail: null }
}

/** 轻量只读前置校验（豁免、feature-map 存在性、签名头与本机路径泄露），返回 `{ done, result, html, relPath, headerCheck }`。 */
export function verifyArchitectureMapPrecheck(repoRoot, {
  outRel = ARCHITECTURE_MAP_REL,
  featureMapRel = DEFAULT_FEATURE_MAP_REL,
  ignoreOptOut = false,
} = {}) {
  const root = resolve(repoRoot)
  const relPath = resolveArchitectureMapOutRel(outRel)

  if (!ignoreOptOut && isArchitectureMapOptedOut(root)) {
    return {
      done: true,
      result: { ok: true, optedOut: true, reason: 'opted-out', relPath },
    }
  }

  const fmAbs = join(root, featureMapRel)
  if (!existsSync(fmAbs)) {
    return {
      done: true,
      result: {
        ok: false,
        code: 'BLOCKED_ARCHITECTURE_MAP_DRIFT',
        exitCode: EXIT.FACT,
        reason: 'missing-feature-map',
        message: `${featureMapRel} does not exist`,
        relPath,
      },
    }
  }

  const headerCheck = verifyArchitectureMapHeader(root, relPath, featureMapRel)
  if (!headerCheck.ok) {
    return {
      done: true,
      result: {
        ok: false,
        code: 'BLOCKED_ARCHITECTURE_MAP_DRIFT',
        exitCode: EXIT.FACT,
        reason: headerCheck.reason || 'header-mismatch',
        message: `${relPath} is missing or out of sync with ${featureMapRel} (${headerCheck.reason || 'drift'})`,
        expectedSha256: headerCheck.expectedSha || null,
        actualSha256: headerCheck.actualSha || null,
        relPath,
      },
    }
  }

  const html = readTextSafe(join(root, relPath), 4 * 1024 * 1024)
  if (containsHomedirLeak(html)) {
    return {
      done: true,
      result: {
        ok: false,
        code: 'BLOCKED_ARCHITECTURE_MAP_DRIFT',
        exitCode: EXIT.FACT,
        reason: 'homedir-leak',
        message: `${relPath} contains a machine-specific home directory path`,
        relPath,
      },
    }
  }

  return { done: false, html, relPath, headerCheck }
}

export function verifyArchitectureMapFast(repoRoot, opts = {}) {
  const pre = verifyArchitectureMapPrecheck(repoRoot, opts)
  if (pre.done) return pre.result
  const { html, relPath, headerCheck } = pre
  const dirtyCheck = detectDirtyDiffOverlay(html)
  if (dirtyCheck.dirty) {
    return {
      ok: false,
      code: 'BLOCKED_ARCHITECTURE_MAP_DRIFT',
      exitCode: EXIT.FACT,
      reason: 'dirty-diff-overlay',
      message: `${relPath} contains temporary diff overlay state (${dirtyCheck.detail})`,
      relPath,
    }
  }
  return {
    ok: true,
    optedOut: false,
    reason: 'synced',
    relPath,
    expectedSha256: headerCheck.expectedSha,
    actualSha256: headerCheck.actualSha,
  }
}
