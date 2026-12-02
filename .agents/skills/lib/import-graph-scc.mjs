/**
 * import-graph-scc.mjs —— 多语言导入图强连通分量（Tarjan SCC = 0）环依赖守卫。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），复用 `doc-graph.mjs` 的 `findSccs` 单源实现；
 * 作为 `import-graph.mjs` 下层纯算法模块保持严格无环 DAG（SCC = 0）。
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { findSccs } from './doc-graph.mjs'
import { EXIT } from './exit-codes.mjs'
import { posixPath } from './git.mjs'

/** 计算循环节点集合的规范化去重键（与遍历起点无关）。 */
export function sccCycleKey(nodes) {
  return [...new Set((nodes ?? []).map((n) => posixPath(String(n))))].sort().join(' <-> ')
}

function stripTypeOnlyJsTsImports(text) {
  return String(text ?? '')
    .replace(/^\s*import\s+type\b[\s\S]*?\bfrom\s*['"][^'"]+['"]\s*;?/gm, '')
    .replace(/^\s*export\s+type\s*(?:\*|\{[\s\S]*?\})\s*from\s*['"][^'"]+['"]\s*;?/gm, '')
    .replace(/^\s*import\s*\{([\s\S]*?)\}\s*from\s*['"][^'"]+['"]\s*;?/gm, (full, body) => {
      const specs = body.split(',').map((s) => s.trim()).filter(Boolean)
      if (specs.length > 0 && specs.every((s) => /^type\s+/.test(s))) return ''
      return full
    })
}

/**
 * 基于外部注入的语言感知导入提取与索引解析原语，构建多语言有向导入图并计算全部环依赖（SCC >= 2）。
 */
export function detectImportCyclesWithResolver({
  repoRoot,
  files = [],
  fileTexts = null,
  extractImports,
  buildIndex,
  resolveImport,
  workspaceCtx = null,
} = {}) {
  const normFiles = [...new Set((files ?? []).map((f) => posixPath(String(f)).replace(/^\.\//, '')).filter(Boolean))].sort()
  if (normFiles.length < 2 || typeof extractImports !== 'function' || typeof buildIndex !== 'function' || typeof resolveImport !== 'function') {
    return []
  }

  const fileSet = new Set(normFiles)
  const moduleIndex = buildIndex(fileSet, workspaceCtx)
  const adj = new Map()
  for (const rel of normFiles) adj.set(rel, new Set())

  for (const rel of normFiles) {
    let text = null
    if (fileTexts instanceof Map && fileTexts.has(rel)) {
      text = fileTexts.get(rel)
    } else if (fileTexts && typeof fileTexts === 'object' && Object.prototype.hasOwnProperty.call(fileTexts, rel)) {
      text = fileTexts[rel]
    } else if (repoRoot) {
      const abs = join(repoRoot, rel)
      if (existsSync(abs)) {
        try { text = readFileSync(abs, 'utf8') } catch { text = null }
      }
    }
    if (typeof text !== 'string' || !text) continue
    const isJsTs = /\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/i.test(rel)
    const runtimeText = isJsTs ? stripTypeOnlyJsTsImports(text) : text
    const imps = extractImports(rel, runtimeText)
    for (const imp of imps) {
      const target = resolveImport(rel, imp, moduleIndex, workspaceCtx)
      if (!target || target === rel || !fileSet.has(target)) continue
      adj.get(rel).add(target)
    }
  }

  const sccs = findSccs(normFiles, adj)
  return sccs
    .map((nodes) => ({
      key: sccCycleKey(nodes),
      nodes,
      cycleNodes: nodes,
      file: nodes[0],
      line: 1,
      cycleText: `${nodes.join(' -> ')} -> ${nodes[0]}`,
    }))
    .sort((a, b) => a.key.localeCompare(b.key))
}

/**
 * 按仓库治理档位（`observe` | `ratchet` | `strict`）裁定多语言 SCC 环依赖守卫结果：
 *   - `observe`: 全部环依赖仅作警告放行；
 *   - `ratchet`: 存量基线环降级警告，新增环硬阻断（`BLOCKED_CIRCULAR_IMPORT`）；
 *   - `strict` : 全部环依赖硬阻断（`BLOCKED_CIRCULAR_IMPORT`）。
 */
export function evaluateImportSccGate({ cycles = [], baselineCycles = [], tier = 'ratchet' } = {}) {
  const normTier = ['observe', 'ratchet', 'strict'].includes(String(tier ?? '').toLowerCase())
    ? String(tier).toLowerCase()
    : 'ratchet'
  const baseKeys = new Set((baselineCycles ?? []).map((c) => c?.key || sccCycleKey(c?.nodes ?? c?.cycleNodes ?? [])))
  const blockers = []
  const warnings = []

  for (const cyc of cycles ?? []) {
    const key = cyc.key || sccCycleKey(cyc.nodes ?? cyc.cycleNodes ?? [])
    const nodes = cyc.nodes ?? cyc.cycleNodes ?? []
    const cycleText = cyc.cycleText || `${nodes.join(' -> ')} -> ${nodes[0] ?? ''}`
    const isBaseline = baseKeys.has(key)
    const shouldBlock = normTier === 'strict' || (normTier === 'ratchet' && !isBaseline)
    if (shouldBlock) {
      blockers.push({
        ruleId: 'edit.circular-import',
        code: 'BLOCKED_CIRCULAR_IMPORT',
        exitCode: EXIT.FACT,
        defectClass: 'arch-boundary',
        severity: 'high',
        file: nodes[0] ?? '',
        line: 1,
        key,
        cycleNodes: nodes,
        trigger: cycleText,
        message: `多语言导入图存在循环依赖（SCC=${nodes.length}，tier=${normTier}）：${cycleText}`,
        fixHint: '打破模块双向/多跳循环依赖（抽离共享下层叶模块或倒置依赖），保持严格无环 DAG（SCC = 0）。',
      })
    } else {
      warnings.push({
        ruleId: 'edit.circular-import-observe',
        severity: normTier === 'observe' ? 'low' : 'medium',
        file: nodes[0] ?? '',
        line: 1,
        key,
        cycleNodes: nodes,
        message: normTier === 'observe'
          ? `多语言导入图存在循环依赖（observe 仅预警）：${cycleText}`
          : `多语言导入图存量基线循环依赖（ratchet 放行，禁新增）：${cycleText}`,
      })
    }
  }

  return {
    ok: blockers.length === 0,
    tier: normTier,
    cycleCount: (cycles ?? []).length,
    blockers,
    warnings,
  }
}
