/**
 * verify-tools-render.mjs —— `verify-tools.mjs` 的 `sync` 与 `render` 子命令处理器。
 *
 * `sync` 仅维护 `docs/feature-map.json`；`render` 消费单向只读 `VisualViewModel v1`
 * 按需仓外输出单文件离线 HTML（零仓内 HTML 入库）。
 */

import { existsSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'

import { EXIT } from '../../lib/exit-codes.mjs'
import {
  FEATURE_MAP_REL, prefillFeatureMapFromRepoMap, pruneDanglingFeatureDependsOn, writeFeatureMap,
} from '../../lib/feature-map.mjs'
import { gitRun, posixPath, readJsonSafe } from '../../lib/git.mjs'
import { generateRepoMap } from '../../dev-explore/scripts/repo-map.mjs'
import { guardExistingFeatureMapForWrite } from './verify-tools-audit.mjs'

export { splitCsv } from '../../lib/cli.mjs'

export function normRelFile(repoRoot, raw) {
  const s = String(raw ?? '').trim()
  if (!s) return ''
  const rel = isAbsolute(s) ? relative(repoRoot, s) : s
  return posixPath(rel).replace(/^\.\//, '').replace(/^\/+/, '')
}

export async function resolveCurrentHead(repoRoot) {
  const res = await gitRun(repoRoot, ['rev-parse', 'HEAD'])
  return res.ok ? res.stdout.trim() : null
}

function emitRenderOut(opts, payload, lines) {
  if (opts.json) process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`)
  else process.stdout.write(`${lines.join('\n')}\n`)
}

export async function handleSync(opts, roots) {
  const workRoot = roots.workTreeRoot
  if (!opts['dry-run']) {
    const guard = guardExistingFeatureMapForWrite(workRoot, opts)
    if (!guard.ok) return { exitCode: guard.exitCode, ok: false, code: 'BLOCKED_CORRUPT_FEATURE_MAP' }
  }
  const map = await generateRepoMap(workRoot, { writeFeatureMap: !opts['dry-run'] })
  const rawRes = map.featureMapSync ?? prefillFeatureMapFromRepoMap(workRoot, map, { write: !opts['dry-run'] })
  const cleanedMap = pruneDanglingFeatureDependsOn(rawRes.featureMap)
  if (!opts['dry-run'] && JSON.stringify(cleanedMap) !== JSON.stringify(rawRes.featureMap)) {
    writeFeatureMap(workRoot, cleanedMap)
  }
  const res = { ...rawRes, featureMap: cleanedMap }
  const payload = {
    ok: true,
    action: opts['dry-run'] ? 'sync-dry-run' : 'synced',
    path: FEATURE_MAP_REL,
    existed: res.existed,
    written: res.written,
    featureCount: res.featureMap.features.length,
    addedFeatures: res.addedFeatures,
    updatedFeatures: res.updatedFeatures,
    featureMap: res.featureMap,
  }
  emitRenderOut(opts, payload, [
    `[verify-tools sync] ${FEATURE_MAP_REL}: features=${payload.featureCount} (added=${res.addedFeatures}, updated=${res.updatedFeatures}, written=${res.written})`,
  ])
  return { exitCode: EXIT.OK, ...payload }
}

function validateOptionalTelemetrySpans(workRoot, rawPath) {
  const p = String(rawPath ?? '').trim()
  if (!p) return { ok: true, spans: null }
  const abs = isAbsolute(p) ? p : resolve(workRoot, p)
  if (!existsSync(abs)) {
    return { ok: false, exitCode: EXIT.ACTION, code: 'FILE_NOT_FOUND', message: `找不到 --telemetry-spans 文件：${p}` }
  }
  const parsed = readJsonSafe(abs, 8 * 1024 * 1024)
  if (!parsed || (!Array.isArray(parsed) && !Array.isArray(parsed.spans))) {
    return { ok: false, exitCode: EXIT.USAGE, code: 'INVALID_FACT_FORMAT', message: `--telemetry-spans 不是合法 JSON span 列表：${p}` }
  }
  return { ok: true, spans: Array.isArray(parsed) ? parsed : parsed.spans }
}

export async function handleRender(opts, roots) {
  const workRoot = roots.workTreeRoot
  const mainRoot = roots.mainRoot ?? workRoot
  const spansChk = validateOptionalTelemetrySpans(workRoot, opts['telemetry-spans'])
  if (!spansChk.ok) {
    emitRenderOut(opts, spansChk, [`[verify-tools render] FAILED (${spansChk.code}): ${spansChk.message}`])
    process.stderr.write(`${spansChk.code}: ${spansChk.message}\n`)
    return { exitCode: spansChk.exitCode, ...spansChk }
  }

  const {
    emitShowUserNotice,
    formatShowUserNotice,
    renderOutOfRepoArchitectureView,
  } = await import('../../lib/visual/index.mjs')
  const explicitOut = typeof opts.out === 'string' && opts.out.trim() ? opts.out.trim() : null
  const res = renderOutOfRepoArchitectureView(workRoot, {
    mainRoot,
    outPath: explicitOut,
    write: !opts.check,
    telemetrySpans: spansChk.spans ?? null,
  })
  if (!res.ok) {
    emitRenderOut(opts, res, [`[verify-tools render] FAILED: ${res.message}`])
    return { exitCode: EXIT.FACT, ...res }
  }

  const showUserNotice = !opts.check ? formatShowUserNotice({ stage: 'render', visual: res }) : null
  const outPayload = showUserNotice ? { ...res, showUserNotice } : res
  emitRenderOut(opts, outPayload, [
    opts.check
      ? `[verify-tools render --check] OK (VisualViewModel v${res.schemaVersion}, tabs=${(res.activeTabs || []).map((t) => t.id).join(',')})`
      : `[verify-tools render] ${res.outPath} (${res.bytes} bytes, written=${res.written}, tabs=${(res.activeTabs || []).map((t) => t.id).join(',')})`,
  ])
  if (showUserNotice) emitShowUserNotice(showUserNotice, { json: Boolean(opts.json) })
  return { exitCode: EXIT.OK, ...outPayload }
}
