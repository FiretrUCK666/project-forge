/**
 * injections-data.mjs —— 逐字源码替换注入归零棘轮注册表（只降不增，永久锁零 0/0）。
 *
 * Wave D 已将旧 628/671 条逐字 `from -> to` 注入收敛为语义级故障矩阵（`fixtures-semantic-faults.mjs`）、
 * 跨代兼容金丝雀（`fixtures-schema-compat.mjs`）与跨层契约矩阵（`fixtures-cross-layer-contract.mjs`），
 * 由 `verify-injections.mjs` 统一调度执行；此处扫描任何残余或新增 `injections-data-*.mjs` 并锁死上限为 0。
 */

import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const dataFiles = readdirSync(HERE)
  .filter((n) => /^injections-data-[^/]+\.mjs$/.test(n))
  .sort()

const collected = []
for (const file of dataFiles) {
  const mod = await import(pathToFileURL(join(HERE, file)).href)
  for (const [key, val] of Object.entries(mod)) {
    if (Array.isArray(val) && (key.startsWith('INJECTIONS') || key === 'default')) {
      collected.push(...val)
    }
  }
}

export const INJECTIONS = collected

/** 逐字源码替换注入（`from -> to`）数量只降不增棘轮上限：Wave D 收敛后永久锁零（0）。 */
export const VERBATIM_INJECTION_RATCHET_MAX = 0

/** 校验逐字 `from -> to` 源码替换注入条目数不超过只降不增棘轮上限。 */
export function evaluateVerbatimInjectionRatchet(injections = INJECTIONS, maxAllowed = VERBATIM_INJECTION_RATCHET_MAX) {
  const list = Array.isArray(injections) ? injections : []
  let verbatimCount = 0
  for (const inj of list) {
    if (!inj || typeof inj !== 'object') continue
    const hasMain = typeof inj.from === 'string' && typeof inj.to === 'string'
    const hasPatch = Array.isArray(inj.alsoPatches) && inj.alsoPatches.some((p) => typeof p?.from === 'string' && typeof p?.to === 'string')
    if (hasMain || hasPatch) verbatimCount += 1
  }
  const ok = verbatimCount <= maxAllowed
  return {
    ok,
    totalCount: list.length,
    verbatimCount,
    maxAllowed,
    excess: Math.max(0, verbatimCount - maxAllowed),
    reason: ok
      ? null
      : `逐字替换注入数量超棘轮上限：当前 ${verbatimCount} 条 > 上限 ${maxAllowed} 条（已全面收敛为语义故障/兼容/跨层契约矩阵，禁止新增 from -> to 逐字替换注入）`,
  }
}
