/**
 * user-preferences.mjs —— 纯叶白名单个人偏好解析器（`~/.project-forge/preferences.md`）。
 *
 * 严格零内部导入、零第三方依赖（仅 Node 18+ `node:*` 内置模块）：
 *   - 仅允许白名单呈现/并发偏好键：`locale`、`maxConcurrency`、`color`；
 *   - 命中任何门禁、策略或越权字段一律 fail-closed 硬拒（`BLOCKED_PREFERENCES_POLICY_KEY`），绝不覆写仓库门禁。
 */

import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const EXIT = Object.freeze({ OK: 0, ACTION: 1, USAGE: 2, FACT: 3, HUMAN: 4 })

export const ALLOWED_PREFERENCE_KEYS = Object.freeze(['locale', 'maxConcurrency', 'color'])
const ALLOWED_KEY_SET = new Set(ALLOWED_PREFERENCE_KEYS)
const ALLOWED_LOCALES = new Set(['zh', 'en'])
const ALLOWED_COLORS = new Set(['auto', 'always', 'never'])

export const DEFAULT_USER_PREFERENCES = Object.freeze({
  locale: 'zh',
  maxConcurrency: null,
  color: 'auto',
})

/** 解析用户级个人偏好文件路径（支持 `PF_PREFERENCES_PATH` 测试覆盖，默认 `~/.project-forge/preferences.md`）。 */
export function resolvePreferencesPath({ env = process.env } = {}) {
  const explicit = String(env?.PF_PREFERENCES_PATH ?? '').trim()
  if (explicit) return resolve(explicit)
  const home = String(env?.HOME || env?.USERPROFILE || '').trim() || homedir()
  return join(resolve(home), '.project-forge', 'preferences.md')
}

/**
 * 解析 `preferences.md` 中的 `key: value` 条目，强制执行白名单隔离并硬拒任何未允许/策略键。
 */
export function parsePreferencesMarkdown(rawText) {
  const preferences = { ...DEFAULT_USER_PREFERENCES }
  const rejectedKeys = []
  const invalidValues = []
  const lines = String(rawText ?? '').replace(/\r\n/g, '\n').split('\n')
  let inFence = false

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (/^```/.test(trimmed)) {
      inFence = !inFence
      continue
    }
    if (inFence || !trimmed || trimmed.startsWith('#') || trimmed.startsWith('<!--')) continue
    const clean = trimmed.replace(/^[-*]\s+/, '').trim()
    const kv = /^`?([A-Za-z][A-Za-z0-9_-]*)`?\s*[:=]\s*(.+?)\s*$/.exec(clean)
    if (!kv) continue
    const key = kv[1].trim()
    const rawVal = kv[2].replace(/\s+#.*$/, '').replace(/^["'`]|["'`]$/g, '').trim()

    if (!ALLOWED_KEY_SET.has(key)) {
      if (!rejectedKeys.includes(key)) rejectedKeys.push(key)
      continue
    }
    if (key === 'locale') {
      const v = rawVal.toLowerCase()
      if (ALLOWED_LOCALES.has(v)) preferences.locale = v
      else invalidValues.push(`locale=${rawVal}`)
    } else if (key === 'color') {
      const v = rawVal.toLowerCase()
      if (ALLOWED_COLORS.has(v)) preferences.color = v
      else invalidValues.push(`color=${rawVal}`)
    } else if (key === 'maxConcurrency') {
      const n = Number(rawVal)
      if (Number.isInteger(n) && n >= 1 && n <= 16) preferences.maxConcurrency = n
      else invalidValues.push(`maxConcurrency=${rawVal}`)
    }
  }

  if (rejectedKeys.length > 0) {
    return {
      ok: false,
      code: 'BLOCKED_PREFERENCES_POLICY_KEY',
      exitCode: EXIT.FACT,
      rejectedKeys,
      invalidValues,
      preferences: { ...DEFAULT_USER_PREFERENCES },
      reason: `BLOCKED_PREFERENCES_POLICY_KEY: preferences.md 仅允许白名单键（${ALLOWED_PREFERENCE_KEYS.join(', ')}），拒绝策略/未知键：${rejectedKeys.join(', ')}`,
    }
  }

  return {
    ok: true,
    code: null,
    exitCode: EXIT.OK,
    rejectedKeys: [],
    invalidValues,
    preferences,
    reason: null,
  }
}

/** 读取并校验 `~/.project-forge/preferences.md`（文件不存在时静默返回默认值）。 */
export function loadUserPreferences({ env = process.env, filePath = null } = {}) {
  const prefPath = filePath ? resolve(filePath) : resolvePreferencesPath({ env })
  if (!existsSync(prefPath)) {
    return {
      ok: true,
      exists: false,
      path: prefPath,
      code: null,
      exitCode: EXIT.OK,
      rejectedKeys: [],
      invalidValues: [],
      preferences: { ...DEFAULT_USER_PREFERENCES },
      reason: null,
    }
  }
  try {
    const parsed = parsePreferencesMarkdown(readFileSync(prefPath, 'utf8'))
    return { ...parsed, exists: true, path: prefPath }
  } catch {
    return {
      ok: true,
      exists: false,
      path: prefPath,
      code: null,
      exitCode: EXIT.OK,
      rejectedKeys: [],
      invalidValues: [],
      preferences: { ...DEFAULT_USER_PREFERENCES },
      reason: null,
    }
  }
}
