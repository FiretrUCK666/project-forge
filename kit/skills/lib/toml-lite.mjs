/**
 * toml-lite.mjs —— 零依赖 `[section]` 作用域感知 TOML 轻量解析单源内核。
 *
 * 严格零第三方依赖（仅纯 ECMAScript），核心不变量：
 * 1. 所有键值归属当前活动 `[section]` 作用域，绝不跨段穿透（例如 `[workspace.dependencies.*]`
 *    中的 `version` 绝不污染 `[package]` 或 `[workspace.package]`）；
 * 2. 区分 inline table（`{ workspace = true }`）与字符串字面量，不把表/布尔误读为版本号；
 * 3. 支持基本字符串、字面量字符串、布尔值、单行与多行字符串数组及行尾 `#` 注释剥离。
 */

/** 剥离行内引号外的 `#` 注释。 */
function stripTomlComment(line) {
  let quote = ''
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (quote) {
      if (quote === '"' && ch === '\\') { i += 1; continue }
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === '\'') { quote = ch; continue }
    if (ch === '#') return line.slice(0, i)
  }
  return line
}

function unquoteTomlString(raw) {
  const s = String(raw ?? '').trim()
  if (s.length >= 2 && s.startsWith('\'') && s.endsWith('\'')) {
    return s.slice(1, -1)
  }
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return s.slice(1, -1).replace(/\\(["\\ntr])/g, (_, ch) => {
      if (ch === 'n') return '\n'
      if (ch === 't') return '\t'
      if (ch === 'r') return '\r'
      return ch
    })
  }
  return undefined
}

function parseTomlArrayItems(inner) {
  const items = []
  let cur = ''
  let quote = ''
  let depth = 0
  const flush = () => {
    const t = cur.trim()
    cur = ''
    if (!t) return
    items.push(parseTomlValue(t))
  }
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]
    if (quote) {
      cur += ch
      if (quote === '"' && ch === '\\' && i + 1 < inner.length) {
        cur += inner[i + 1]
        i += 1
        continue
      }
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === '\'') { quote = ch; cur += ch; continue }
    if (ch === '[' || ch === '{') { depth += 1; cur += ch; continue }
    if (ch === ']' || ch === '}') { depth = Math.max(0, depth - 1); cur += ch; continue }
    if (ch === ',' && depth === 0) { flush(); continue }
    cur += ch
  }
  flush()
  return items
}

function parseInlineTable(raw) {
  const inner = raw.slice(1, -1).trim()
  const obj = {}
  if (!inner) return obj
  let cur = ''
  let quote = ''
  let depth = 0
  const pairs = []
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]
    if (quote) {
      cur += ch
      if (quote === '"' && ch === '\\' && i + 1 < inner.length) { cur += inner[i + 1]; i += 1; continue }
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === '\'') { quote = ch; cur += ch; continue }
    if (ch === '[' || ch === '{') { depth += 1; cur += ch; continue }
    if (ch === ']' || ch === '}') { depth = Math.max(0, depth - 1); cur += ch; continue }
    if (ch === ',' && depth === 0) { pairs.push(cur); cur = ''; continue }
    cur += ch
  }
  if (cur.trim()) pairs.push(cur)
  for (const pair of pairs) {
    const eq = pair.indexOf('=')
    if (eq <= 0) continue
    const k = pair.slice(0, eq).trim().replace(/^["']|["']$/g, '')
    const v = pair.slice(eq + 1).trim()
    if (k) obj[k] = parseTomlValue(v)
  }
  return obj
}

function parseTomlValue(rawVal) {
  const v = String(rawVal ?? '').trim()
  if (!v) return undefined
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith('\'') && v.endsWith('\''))) {
    return unquoteTomlString(v)
  }
  if (v === 'true') return true
  if (v === 'false') return false
  if (v.startsWith('[') && v.endsWith(']')) {
    return parseTomlArrayItems(v.slice(1, -1))
  }
  if (v.startsWith('{') && v.endsWith('}')) {
    return parseInlineTable(v)
  }
  if (/^[+-]?\d+(?:\.\d+)?$/.test(v)) return Number(v)
  return v
}

function countUnquotedBracketDelta(str, openCh, closeCh) {
  let quote = ''
  let delta = 0
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i]
    if (quote) {
      if (quote === '"' && ch === '\\') { i += 1; continue }
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === '\'') { quote = ch; continue }
    if (ch === openCh) delta += 1
    else if (ch === closeCh) delta -= 1
  }
  return delta
}

function normalizeSectionHeader(raw) {
  return String(raw ?? '')
    .trim()
    .split('.')
    .map((seg) => seg.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean)
    .join('.')
}

/**
 * 按 `[section]` 作用域解析 TOML 文本，返回 `{ [sectionName]: { [key]: value } }`。
 * 顶层无段键值归属 `""`；`[[array.table]]` 归属独立数组表键，不与 `[package]` 混淆。
 */
export function parseTomlSections(text) {
  const sections = {}
  if (typeof text !== 'string' || !text.trim()) return sections
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  let curSection = ''
  let curArrayTable = null

  for (let i = 0; i < lines.length; i += 1) {
    const clean = stripTomlComment(lines[i]).trim()
    if (!clean) continue

    const arrHdr = /^\[\[([^\]]+)\]\]$/.exec(clean)
    if (arrHdr) {
      const name = normalizeSectionHeader(arrHdr[1])
      curSection = null
      curArrayTable = name ? `[[${name}]]` : null
      if (curArrayTable && !sections[curArrayTable]) sections[curArrayTable] = {}
      continue
    }

    const secHdr = /^\[([^\[\]]+)\]$/.exec(clean)
    if (secHdr) {
      curArrayTable = null
      curSection = normalizeSectionHeader(secHdr[1])
      if (curSection && !sections[curSection]) sections[curSection] = {}
      continue
    }

    const eq = clean.indexOf('=')
    if (eq <= 0) continue
    const rawKey = clean.slice(0, eq).trim()
    const key = rawKey.split('.').map((p) => p.trim().replace(/^["']|["']$/g, '')).filter(Boolean).join('.')
    if (!key) continue

    let rawVal = clean.slice(eq + 1).trim()
    if (rawVal.startsWith('[')) {
      let depth = countUnquotedBracketDelta(rawVal, '[', ']')
      while (depth > 0 && i + 1 < lines.length) {
        i += 1
        const nextClean = stripTomlComment(lines[i]).trim()
        if (!nextClean) continue
        rawVal += ` ${nextClean}`
        depth += countUnquotedBracketDelta(nextClean, '[', ']')
      }
    } else if (rawVal.startsWith('{')) {
      let depth = countUnquotedBracketDelta(rawVal, '{', '}')
      while (depth > 0 && i + 1 < lines.length) {
        i += 1
        const nextClean = stripTomlComment(lines[i]).trim()
        if (!nextClean) continue
        rawVal += ` ${nextClean}`
        depth += countUnquotedBracketDelta(nextClean, '{', '}')
      }
    }

    const targetKey = curSection !== null ? curSection : curArrayTable
    if (targetKey === null) continue
    if (!sections[targetKey]) sections[targetKey] = {}
    sections[targetKey][key] = parseTomlValue(rawVal)
  }

  return sections
}

/** 从已解析段映射或原始 TOML 文本中按精确段名读取单个字段（绝不跨段穿透）。 */
export function getTomlSectionField(textOrSections, sectionName, key) {
  const sections = typeof textOrSections === 'string'
    ? parseTomlSections(textOrSections)
    : (textOrSections && typeof textOrSections === 'object' ? textOrSections : {})
  const sec = sections[sectionName]
  if (!sec || typeof sec !== 'object') return undefined
  return Object.prototype.hasOwnProperty.call(sec, key) ? sec[key] : undefined
}

/** 按优先级段名列表读取首个非空字符串字段。 */
export function getTomlString(textOrSections, sectionOrSections, key) {
  const sections = typeof textOrSections === 'string' ? parseTomlSections(textOrSections) : textOrSections
  const names = Array.isArray(sectionOrSections) ? sectionOrSections : [sectionOrSections]
  for (const name of names) {
    const val = getTomlSectionField(sections, name, key)
    if (typeof val === 'string' && val.trim()) return val.trim()
  }
  return undefined
}

/** 按优先级段名列表读取首个布尔字段。 */
export function getTomlBoolean(textOrSections, sectionOrSections, key) {
  const sections = typeof textOrSections === 'string' ? parseTomlSections(textOrSections) : textOrSections
  const names = Array.isArray(sectionOrSections) ? sectionOrSections : [sectionOrSections]
  for (const name of names) {
    const val = getTomlSectionField(sections, name, key)
    if (typeof val === 'boolean') return val
  }
  return undefined
}

/**
 * 解析 `Cargo.toml` 关键元数据：严格限定于 `[package]` 与 `[workspace.package]`，
 * 区分虚拟 workspace（无 `[package]`）与私有应用包（`publish = false` / `publish = []`），
 * 绝不穿透至 `[dependencies.*]` 或 `[workspace.dependencies.*]`。
 */
export function parseCargoTomlMeta(text) {
  const sections = parseTomlSections(text)
  const keys = Object.keys(sections)
  const hasPackage = Object.prototype.hasOwnProperty.call(sections, 'package')
  const hasWorkspace = Object.prototype.hasOwnProperty.call(sections, 'workspace')
    || keys.some((k) => k.startsWith('workspace.'))
  const isVirtualWorkspace = hasWorkspace && !hasPackage

  const name = getTomlString(sections, 'package', 'name')
  const version = getTomlString(sections, ['package', 'workspace.package'], 'version')
  const rustVersion = getTomlString(sections, ['package', 'workspace.package'], 'rust-version')
  const repository = getTomlString(sections, ['package', 'workspace.package'], 'repository')

  let publish
  for (const secName of ['package', 'workspace.package']) {
    const rawPub = getTomlSectionField(sections, secName, 'publish')
    if (typeof rawPub === 'boolean') { publish = rawPub; break }
    if (Array.isArray(rawPub)) { publish = rawPub.length > 0; break }
  }

  const rawMembers = getTomlSectionField(sections, 'workspace', 'members')
  const workspaceMembers = Array.isArray(rawMembers)
    ? rawMembers.filter((m) => typeof m === 'string' && m.trim()).map((m) => m.trim())
    : []

  return {
    hasPackage,
    hasWorkspace,
    isVirtualWorkspace,
    name,
    version,
    publish,
    rustVersion,
    repository,
    workspaceMembers,
  }
}

/** 解析 `rust-toolchain.toml`（`[toolchain].channel`）或纯文本 `rust-toolchain` 的 channel。 */
export function parseRustToolchainChannel(text) {
  if (typeof text !== 'string' || !text.trim()) return undefined
  if (/^\s*\[toolchain\]/m.test(text) || /^\s*channel\s*=/m.test(text)) {
    return getTomlString(text, ['toolchain', ''], 'channel')
  }
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = stripTomlComment(raw).trim()
    if (!line) continue
    if (line.includes('=') || line.startsWith('[')) return undefined
    return line
  }
  return undefined
}
