/**
 * visual/evidence-code.mjs —— 跨语言代码结构证据提取器（class / lifecycle / sequence / dataflow）。
 *
 * 覆盖 12 种语言的类型继承关系（明确标注 `kind: class|interface|trait|struct` 与 60 节点度数裁剪）、
 * 两遍跨文件状态机分组解析、多入口 + 真实符号调用链、以及基于 `ci-manifest-parser.mjs` 平台中性 DAG
 * 与多阶段 Dockerfile 的分泳道流水线提取。严守零第三方依赖与 `checkPlatformLock`。
 */

import { basename, dirname, join } from 'node:path'

import { extractCiPipelineDags } from '../ci-manifest-parser.mjs'
import { ECO_BY_EXT } from '../ecosystem-registry.mjs'
import { posixPath, readTextSafe } from '../git-core.mjs'
import { isTestOrFixtureFile } from '../static-gates-comment-hygiene.mjs'
import { stripCodeCommentsLines } from '../static-gates-lexer.mjs'
import { extractSymbols } from '../symbol-index.mjs'
import { isNonRuntimeArtifactPath } from '../tool-owned.mjs'

export const MAX_CLASS_NODES = 60
const MAX_CODE_FILE_BYTES = 512 * 1024
const STORYBOOK_FILE_RE = /\.(?:stories|story)\.[^/]+$/i

export const RUST_NOISE_TRAITS = Object.freeze(new Set([
  'Debug', 'Clone', 'Copy', 'Default', 'Drop', 'Eq', 'PartialEq', 'Ord', 'PartialOrd', 'Hash', 'Display', 'From', 'Into',
  'TryFrom', 'TryInto', 'AsRef', 'AsMut', 'Deref', 'DerefMut', 'Serialize', 'Deserialize', 'Send', 'Sync', 'Sized', 'Add',
  'AddAssign', 'Sub', 'SubAssign', 'Mul', 'Div', 'Borrow', 'BorrowMut', 'Error', 'Iterator', 'IntoIterator', 'FromIterator',
  'FromStr', 'Index', 'IndexMut', 'Future', 'Read', 'Write', 'ToOwned', 'ToString',
]))
const PY_NOISE_BASES = new Set(['object', 'Enum', 'IntEnum', 'StrEnum', 'ABC', 'Protocol', 'TypedDict', 'Generic', 'Exception'])
const CPP_ACCESS_RE = /\b(?:public|private|protected|virtual)\b/g
const SWIFT_NOISE_PROTOS = new Set(['Sendable', 'Equatable', 'Hashable', 'Codable', 'Encodable', 'Decodable', 'Identifiable', 'Error'])

function isSkipEvidencePath(rel) {
  const p = posixPath(String(rel || '')).replace(/^\.\//, '')
  return !p || isTestOrFixtureFile(p) || STORYBOOK_FILE_RE.test(p)
    || /(?:^|\/)fixtures[^/]*(?:\/|$)/i.test(p) || isNonRuntimeArtifactPath(p)
}

function extOf(rel) {
  const p = String(rel ?? '').toLowerCase()
  const idx = p.lastIndexOf('.')
  return idx >= 0 ? p.slice(idx + 1) : ''
}

function stripBalancedAngles(raw) {
  let out = ''
  let depth = 0
  for (const ch of String(raw ?? '')) {
    if (ch === '<') depth += 1
    else if (ch === '>') depth = Math.max(0, depth - 1)
    else if (depth === 0) out += ch
  }
  return out
}

function cleanTypeIdent(raw) {
  const tail = stripBalancedAngles(raw).replace(/\([^)]*\)/g, '').replace(/\[[^\]]*\]/g, '').trim().split(/::|\./).pop()?.trim() || ''
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(tail) ? tail : ''
}

/** 单文件跨语言类型声明与继承/实现边提取（12 语言，明确输出 `kinds` 与 `edges`）。 */
export function extractFileClassEvidence(rel, rawText, extArg = null) {
  if (!rawText) return { edges: [], kinds: {} }
  const ext = (extArg || extOf(rel)).toLowerCase()
  const langScope = ECO_BY_EXT.get(ext) || ''
  const codeLines = stripCodeCommentsLines(rawText, ext)
  const text = codeLines.join('\n')
  const edges = []
  const kinds = {}
  const seen = new Set()

  const setKind = (name, kind) => {
    const clean = cleanTypeIdent(name)
    if (clean && (!kinds[clean] || kinds[clean] === 'class')) kinds[clean] = kind
  }
  const addEdge = (from, to, kind, fk = null, tk = null) => {
    const f = cleanTypeIdent(from)
    const t = cleanTypeIdent(to)
    if (!f || !t || f === t || t === 'object' || t === 'Object') return
    if (fk) setKind(f, fk)
    if (tk) setKind(t, tk)
    const key = `${f}\0${t}\0${kind}`
    if (!seen.has(key)) { seen.add(key); edges.push({ from: f, to: t, kind }) }
  }

  if (langScope === 'jsts') {
    for (const m of text.matchAll(/\b(interface|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g)) setKind(m[2], m[1])
    for (const m of text.matchAll(/\bclass\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:<[^>]*>)?\s+extends\s+([A-Za-z_$][A-Za-z0-9_$.]*)/g)) addEdge(m[1], m[2], 'extends', 'class', 'class')
    for (const m of text.matchAll(/\bclass\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:<[^>]*>)?(?:\s+extends\s+[A-Za-z_$][A-Za-z0-9_$.]*(?:<[^>]*>)?)?\s+implements\s+([A-Za-z0-9_$,\s.<>]+?)\s*\{/g)) {
      for (const iface of stripBalancedAngles(m[2]).split(',')) addEdge(m[1], iface, 'implements', 'class', 'interface')
    }
    for (const m of text.matchAll(/\binterface\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:<[^>]*>)?\s+extends\s+([A-Za-z0-9_$,\s.<>]+?)\s*\{/g)) {
      for (const base of stripBalancedAngles(m[2]).split(',')) addEdge(m[1], base, 'extends', 'interface', 'interface')
    }
  } else if (langScope === 'python') {
    for (const line of codeLines) {
      const m = /^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]+)\)\s*:/.exec(line)
      if (!m) continue
      const fk = /\b(?:Protocol|ABC)\b/.test(m[2]) ? 'interface' : 'class'
      setKind(m[1], fk)
      for (const base of m[2].split(',')) {
        const clean = cleanTypeIdent(base)
        if (clean && !PY_NOISE_BASES.has(clean) && !base.includes('=')) addEdge(m[1], clean, 'extends', fk, 'class')
      }
    }
  } else if (langScope === 'go') {
    for (const m of text.matchAll(/\btype\s+([A-Za-z_][A-Za-z0-9_]*)\s+(struct|interface)\s*\{([\s\S]*?)\}/g)) {
      setKind(m[1], m[2])
      for (const rawLine of m[3].split('\n')) {
        const line = rawLine.trim()
        const emb = !line.includes('(') && !line.includes('`') && /^\*?([A-Za-z_][A-Za-z0-9_.]*)$/.exec(line)
        if (emb) addEdge(m[1], emb[1], 'embeds', m[2], m[2])
      }
    }
  } else if (langScope === 'rust') {
    for (const m of text.matchAll(/\b(?:pub(?:\([^)]*\))?\s+)?(struct|trait|enum)\s+([A-Za-z_][A-Za-z0-9_]*)/g)) setKind(m[2], m[1] === 'trait' ? 'trait' : 'struct')
    const implRe = /\bimpl\b/g
    let im
    while ((im = implRe.exec(text)) !== null) {
      const bracePos = text.indexOf('{', im.index)
      if (bracePos < 0 || bracePos - im.index > 320) continue
      const whereCut = stripBalancedAngles(text.slice(im.index + 4, bracePos).replace(/\s+/g, ' ')).split(/\bwhere\b/)[0].trim()
      const forMatch = /^([A-Za-z_][A-Za-z0-9_:]*)\s+for\s+([A-Za-z_][A-Za-z0-9_:]*)/.exec(whereCut)
      if (!forMatch) continue
      const tr = cleanTypeIdent(forMatch[1])
      const target = cleanTypeIdent(forMatch[2])
      if (tr && target && !RUST_NOISE_TRAITS.has(tr)) addEdge(target, tr, 'implements', kinds[target] || 'struct', 'trait')
    }
    for (const tr of text.matchAll(/\b(?:pub(?:\([^)]*\))?\s+)?trait\s+([A-Za-z_][A-Za-z0-9_]*)(?:<[^>]*>)?\s*:\s*([A-Za-z0-9_+\s:<>]+?)(?:\bwhere\b|\{)/g)) {
      setKind(tr[1], 'trait')
      for (const base of stripBalancedAngles(tr[2]).split('+')) {
        const clean = cleanTypeIdent(base)
        if (clean && !RUST_NOISE_TRAITS.has(clean)) addEdge(tr[1], clean, 'extends', 'trait', 'trait')
      }
    }
  } else if (langScope === 'jvm') {
    for (const m of text.matchAll(/\b(class|interface|record)\s+([A-Za-z_][A-Za-z0-9_]*)/g)) setKind(m[2], m[1] === 'interface' ? 'interface' : 'class')
    for (const m of text.matchAll(/\b(class|interface)\s+([A-Za-z_][A-Za-z0-9_]*)(?:<[^>]*>)?\s+extends\s+([A-Za-z0-9_.,\s<>]+?)(?:\bimplements\b|\{)/g)) {
      for (const b of stripBalancedAngles(m[3]).split(',')) addEdge(m[2], b, 'extends', m[1], m[1])
    }
    for (const m of text.matchAll(/\bclass\s+([A-Za-z_][A-Za-z0-9_]*)(?:<[^>]*>)?(?:\s+extends\s+[A-Za-z_][A-Za-z0-9_.<>]*)?\s+implements\s+([A-Za-z0-9_,\s.<>]+?)\s*\{/g)) {
      for (const iface of stripBalancedAngles(m[2]).split(',')) addEdge(m[1], iface, 'implements', 'class', 'interface')
    }
    if (ext === 'kt' || ext === 'kts') {
      for (const m of text.matchAll(/\b(class|interface)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*\([^)]*\))?\s*:\s*([A-Za-z0-9_,\s().<>]+?)\s*\{/g)) {
        for (const b of stripBalancedAngles(m[3]).split(',')) addEdge(m[2], b, 'extends', m[1], 'class')
      }
    }
  } else if (langScope === 'dotnet') {
    for (const m of text.matchAll(/\b(class|interface|struct|record)\s+([A-Za-z_][A-Za-z0-9_]*)(?:<[^>]*>)?(?:\s*\([^)]*\))?(?:\s*:\s*([A-Za-z0-9_.,\s<>]+?))?(?:\bwhere\b|\{|;)/g)) {
      const k = m[1] === 'interface' ? 'interface' : (m[1] === 'struct' ? 'struct' : 'class')
      setKind(m[2], k)
      for (const base of stripBalancedAngles(m[3] || '').split(',')) {
        const clean = cleanTypeIdent(base)
        if (!clean) continue
        const isIface = /^I[A-Z]/.test(clean) || kinds[clean] === 'interface'
        addEdge(m[2], clean, isIface && k !== 'interface' ? 'implements' : 'extends', k, isIface ? 'interface' : 'class')
      }
    }
  } else if (langScope === 'php') {
    for (const m of text.matchAll(/\b(class|interface|trait)\s+([A-Za-z_][A-Za-z0-9_]*)/g)) setKind(m[2], m[1])
    for (const m of text.matchAll(/\b(class|interface)\s+([A-Za-z_][A-Za-z0-9_]*)\s+extends\s+([A-Za-z0-9_\\,\s]+?)(?:\bimplements\b|\{)/g)) {
      for (const b of m[3].split(',')) addEdge(m[2], b.split('\\').pop(), 'extends', m[1], m[1])
    }
    for (const m of text.matchAll(/\bclass\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+extends\s+[A-Za-z0-9_\\]+)?\s+implements\s+([A-Za-z0-9_\\,\s]+?)\s*\{/g)) {
      for (const iface of m[2].split(',')) addEdge(m[1], iface.split('\\').pop(), 'implements', 'class', 'interface')
    }
  } else if (langScope === 'ruby') {
    for (const m of text.matchAll(/^\s*module\s+([A-Z][A-Za-z0-9_:]*)/gm)) setKind(m[1], 'trait')
    for (const m of text.matchAll(/^\s*class\s+([A-Z][A-Za-z0-9_:]*)\s*<\s*([A-Z][A-Za-z0-9_:]*)/gm)) addEdge(m[1], m[2], 'extends', 'class', 'class')
    let curClass = null
    for (const line of codeLines) {
      const cm = /^\s*class\s+([A-Z][A-Za-z0-9_:]*)/.exec(line)
      if (cm) { curClass = cleanTypeIdent(cm[1]); setKind(curClass, 'class'); continue }
      if (/^\s*end\b/.test(line)) { curClass = null; continue }
      const inc = curClass && /^\s*(?:include|extend|prepend)\s+([A-Z][A-Za-z0-9_:]*)/.exec(line)
      if (inc) addEdge(curClass, inc[1], 'implements', 'class', 'trait')
    }
  } else if (langScope === 'cpp') {
    for (const m of text.matchAll(/\b(class|struct)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+final)?\s*:\s*([A-Za-z0-9_:,<>\s]+?)\s*\{/g)) {
      setKind(m[2], m[1])
      for (const rawBase of stripBalancedAngles(m[3]).split(',')) {
        const clean = cleanTypeIdent(rawBase.replace(CPP_ACCESS_RE, ''))
        if (clean) addEdge(m[2], clean, 'extends', m[1], 'class')
      }
    }
  } else if (langScope === 'swift') {
    for (const m of text.matchAll(/\b(class|struct|protocol|actor)\s+([A-Za-z_][A-Za-z0-9_]*)(?:<[^>]*>)?(?:\s*:\s*([A-Za-z0-9_.,\s<>]+?))?(?:\bwhere\b|\{)/g)) {
      const k = m[1] === 'protocol' ? 'interface' : (m[1] === 'struct' ? 'struct' : 'class')
      setKind(m[2], k)
      for (const base of stripBalancedAngles(m[3] || '').split(',')) {
        const clean = cleanTypeIdent(base)
        if (!clean || SWIFT_NOISE_PROTOS.has(clean)) continue
        const isProto = kinds[clean] === 'interface' || /(?:able|ible|Delegate|Protocol|Provider)$/.test(clean)
        addEdge(m[2], clean, isProto && k !== 'interface' ? 'implements' : 'extends', k, isProto ? 'interface' : 'class')
      }
    }
  } else if (langScope === 'dart') {
    for (const m of text.matchAll(/\b(class|mixin)\s+([A-Za-z_][A-Za-z0-9_]*)(?:<[^>]*>)?([^{]*)\{/g)) {
      const k = m[1] === 'mixin' ? 'trait' : 'class'
      setKind(m[2], k)
      const tail = stripBalancedAngles(m[3])
      const extM = /\b(?:extends|on)\s+([A-Za-z_][A-Za-z0-9_.]*)/.exec(tail)
      if (extM) addEdge(m[2], extM[1], 'extends', k, 'class')
      const withM = /\bwith\s+([A-Za-z0-9_.,\s]+?)(?:\bimplements\b|$)/.exec(tail)
      if (withM) for (const mx of withM[1].split(',')) addEdge(m[2], mx, 'embeds', k, 'trait')
      const impM = /\bimplements\s+([A-Za-z0-9_.,\s]+)$/.exec(tail)
      if (impM) for (const im of impM[1].split(',')) addEdge(m[2], im, 'implements', k, 'interface')
    }
  }
  return { edges, kinds }
}

/** 聚合跨语言 Class/Interface/Trait/Struct 图，超 60 节点按度数裁剪并标注 `truncated`/`coverage`。 */
export function extractClassEvidence(repoRoot, nodes, { evidenceCache = null, readFileEntry = null, maxNodes = MAX_CLASS_NODES } = {}) {
  const rawEdges = []
  const seenEdge = new Set()
  const kindByName = new Map()
  const fileByName = new Map()
  const recordKind = (name, kind, file) => {
    if (!name) return
    if (!kindByName.has(name) || (kindByName.get(name) === 'class' && kind && kind !== 'class')) kindByName.set(name, kind || 'class')
    if (file && !fileByName.has(name)) fileByName.set(name, file)
  }

  for (const n of Array.isArray(nodes) ? nodes : []) {
    if (!n?.id || isSkipEvidencePath(n.id)) continue
    let info = null
    if (evidenceCache && Object.prototype.hasOwnProperty.call(evidenceCache, n.id)) info = evidenceCache[n.id]?.classInfo ?? null
    else if (typeof readFileEntry === 'function') {
      const ent = readFileEntry(n.id)
      info = ent ? (ent.classInfo !== undefined ? ent.classInfo : (ent.text ? extractFileClassEvidence(n.id, ent.text) : null)) : null
    } else {
      const txt = readTextSafe(join(repoRoot, n.id), MAX_CODE_FILE_BYTES)
      info = txt ? extractFileClassEvidence(n.id, txt) : null
    }
    if (!info) continue
    for (const [nm, k] of Object.entries(info.kinds ?? {})) recordKind(nm, k, n.id)
    for (const e of info.edges ?? []) {
      const key = `${e.from}\0${e.to}\0${e.kind}`
      if (seenEdge.has(key)) continue
      seenEdge.add(key)
      rawEdges.push({ from: e.from, to: e.to, kind: e.kind, file: n.id })
      if (!kindByName.has(e.from)) recordKind(e.from, 'class', n.id)
      if (!kindByName.has(e.to)) recordKind(e.to, e.kind === 'implements' ? 'interface' : 'class', null)
    }
  }

  const degMap = new Map()
  for (const e of rawEdges) { degMap.set(e.from, (degMap.get(e.from) || 0) + 1); degMap.set(e.to, (degMap.get(e.to) || 0) + 1) }
  const allNames = [...degMap.keys()].sort((a, b) => (degMap.get(b) - degMap.get(a)) || a.localeCompare(b))
  const totalClasses = allNames.length
  const cap = Math.max(10, Number(maxNodes) || MAX_CLASS_NODES)
  const truncated = totalClasses > cap
  const keptNames = truncated ? allNames.slice(0, cap) : allNames
  const keptSet = new Set(keptNames)
  const edges = truncated ? rawEdges.filter((e) => keptSet.has(e.from) && keptSet.has(e.to)) : rawEdges
  const classNodes = keptNames.map((id) => ({ id, name: id, kind: kindByName.get(id) || 'class', file: fileByName.get(id) || null, degree: degMap.get(id) || 0 }))
  const coverage = totalClasses > 0 ? Number((keptNames.length / totalClasses).toFixed(3)) : 1
  const active = edges.length >= 3
  return {
    active, threshold: '>=3 inheritance/interface edges',
    reason: active ? `发现 ${edges.length} 条类型继承/实现边（${classNodes.length}/${totalClasses} 个类型）` : `仅发现 ${edges.length} 条类型边（低于阈值 >=3）`,
    data: { id: 'class', tier: 2, classes: keptNames.sort(), nodes: classNodes, edges, truncated, totalClasses, coverage },
  }
}

/** Pass 1 单文件状态机定义收集（带归属名，支持 TS/JS/Py/Rust/Go/Java/Kotlin）。 */
export function extractFileStateMachineDefs(rel, rawText, extArg = null) {
  if (!rawText) return []
  const ext = (extArg || extOf(rel)).toLowerCase()
  const langScope = ECO_BY_EXT.get(ext) || ''
  const text = stripCodeCommentsLines(rawText, ext).join('\n')
  const machines = []
  const push = (name, states) => {
    const clean = [...new Set(states.map((s) => String(s || '').trim()).filter((s) => s.length >= 2 && s.length <= 40))]
    if (clean.length >= 2) machines.push({ id: `${rel}::${name}`, name, file: rel, states: clean })
  }
  for (const m of text.matchAll(/\btype\s+([A-Za-z_][A-Za-z0-9_]*(?:Status|State|Phase|Stage))\s*=\s*([^\n;]+)/g)) {
    push(m[1], [...m[2].matchAll(/['"]([A-Za-z0-9_-]{2,32})['"]/g)].map((x) => x[1]))
  }
  for (const m of text.matchAll(/\benum(?:\s+class)?\s+([A-Za-z_][A-Za-z0-9_]*(?:Status|State|Phase|Stage))\s*\{([\s\S]*?)\}/g)) {
    const body = m[2].split(';')[0]
    push(m[1], langScope === 'jvm'
      ? [...body.matchAll(/\b([A-Z][A-Z0-9_]{1,32})\b/g)].map((x) => x[1])
      : [...body.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)(?:\s*(?:=|,|\(|\{|$))/gm)].map((x) => x[1]))
  }
  for (const m of text.matchAll(/\b(?:const|let|var)\s+([A-Z0-9_]*(?:STATES|STATUSES|PHASES))\s*=\s*(?:Object\.freeze\s*\()?\s*\[([^\]]+)\]/g)) {
    push(m[1], [...m[2].matchAll(/['"]([A-Za-z0-9_-]{2,32})['"]/g)].map((x) => x[1]))
  }
  if (langScope === 'python') {
    for (const m of text.matchAll(/class\s+([A-Za-z_][A-Za-z0-9_]*(?:Status|State|Phase|Stage))\s*\([^)]*Enum[^)]*\)\s*:([\s\S]*?)(?=\nclass\s|\ndef\s|$)/g)) {
      push(m[1], [...m[2].matchAll(/^\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)].map((x) => x[1]))
    }
  }
  if (langScope === 'go') {
    for (const m of text.matchAll(/\btype\s+([A-Za-z_][A-Za-z0-9_]*(?:Status|State|Phase|Stage))\s+(?:string|int\d*|uint\d*)\b/g)) {
      const vals = [...text.matchAll(new RegExp(`^\\s*([A-Za-z_][A-Za-z0-9_]*)\\s+${m[1]}\\s*=\\s*(?:["']([A-Za-z0-9_-]+)["']|iota)?`, 'gm'))].map((cm) => cm[2] || cm[1])
      push(m[1], vals)
    }
  }
  return machines
}

function extractTransitionsForMachines(fileRel, text, candidateMachines) {
  const hits = []
  if (candidateMachines.length === 0) return hits
  const stateLookup = new Map()
  for (const m of candidateMachines) {
    for (const s of m.states) { if (!stateLookup.has(s)) stateLookup.set(s, []); stateLookup.get(s).push(m) }
  }
  const recordPair = (from, to, preferredHint = '') => {
    const f = String(from ?? '').trim()
    const t = String(to ?? '').trim()
    if (!f || !t || f === t) return
    const tSet = new Set(stateLookup.get(t) ?? [])
    const shared = (stateLookup.get(f) ?? []).filter((m) => tSet.has(m))
    if (shared.length === 0) return
    const hintLow = preferredHint.toLowerCase()
    const chosen = shared.find((m) => hintLow && m.name.toLowerCase().includes(hintLow)) || shared.find((m) => m.file === fileRel) || shared[0]
    hits.push({ machineId: chosen.id, from: f, to: t, file: fileRel })
  }
  for (const m of text.matchAll(/\b([A-Za-z0-9_]*(?:TRANSITIONS?|STATE_MAP|NEXT_STATES?))\s*(?::[^=]+)?=\s*(?:Object\.freeze\s*\()?\s*\{([\s\S]*?)\}/gi)) {
    const hint = m[1].replace(/(?:TRANSITIONS?|STATE_MAP|NEXT_STATES?)/i, '').replace(/_+$/, '')
    for (const row of m[2].matchAll(/['"]?([A-Za-z0-9_-]+)['"]?\s*:\s*\[([^\]]*)\]/g)) {
      for (const tm of row[2].matchAll(/['"]([A-Za-z0-9_-]+)['"]/g)) recordPair(row[1], tm[1], hint)
    }
  }
  for (const m of text.matchAll(/\{\s*from\s*:\s*['"]([A-Za-z0-9_-]+)['"]\s*,\s*to\s*:\s*['"]([A-Za-z0-9_-]+)['"]/g)) recordPair(m[1], m[2])
  for (const m of text.matchAll(/\b(?:can)?[Tt]ransition\s*\(\s*['"]([A-Za-z0-9_-]+)['"]\s*,\s*['"]([A-Za-z0-9_-]+)['"]/g)) recordPair(m[1], m[2])
  for (const m of text.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*(?:Status|State|Phase|Stage))(?:::|\.)([A-Za-z_][A-Za-z0-9_]*)\b[^;\n]{0,80}=>[^;\n]{0,80}\1(?:::|\.)([A-Za-z_][A-Za-z0-9_]*)/g)) recordPair(m[2], m[3], m[1])
  for (const m of text.matchAll(/\bcase\s+(?:[A-Za-z_][A-Za-z0-9_]*\.)?([A-Za-z_][A-Za-z0-9_]*)\s*:[^\n]{0,80}\breturn\s+(?:[A-Za-z_][A-Za-z0-9_]*\.)?([A-Za-z_][A-Za-z0-9_]*)/g)) recordPair(m[1], m[2])
  return hits
}

/** 两遍跨文件 Lifecycle 状态机提取：Pass 1 收集带归属名状态集，Pass 2 沿导入邻域解转移并按状态机分组不混叠。 */
export function extractLifecycleEvidence(repoRoot, analysis, { evidenceCache = null, readFileEntry = null } = {}) {
  const nodes = Array.isArray(analysis?.nodes) ? analysis.nodes : []
  const edges = Array.isArray(analysis?.edges) ? analysis.edges : []
  const defsByFile = new Map()
  const machinesById = new Map()
  const textByFile = new Map()

  for (const n of nodes) {
    if (!n?.id || isSkipEvidencePath(n.id)) continue
    let defs = null
    if (evidenceCache && Object.prototype.hasOwnProperty.call(evidenceCache, n.id) && Array.isArray(evidenceCache[n.id]?.lifecycleDefs)) {
      defs = evidenceCache[n.id].lifecycleDefs
    } else {
      const ent = typeof readFileEntry === 'function' ? readFileEntry(n.id) : null
      const raw = ent ? ent.text : readTextSafe(join(repoRoot, n.id), MAX_CODE_FILE_BYTES)
      if (raw) {
        const ext = extOf(n.id)
        textByFile.set(n.id, stripCodeCommentsLines(raw, ext).join('\n'))
        defs = Array.isArray(ent?.lifecycleDefs) ? ent.lifecycleDefs : extractFileStateMachineDefs(n.id, raw, ext)
      }
    }
    if (!Array.isArray(defs) || defs.length === 0) continue
    defsByFile.set(n.id, defs)
    for (const d of defs) machinesById.set(d.id, { id: d.id, name: d.name, file: d.file, states: [...d.states], transitions: [], seen: new Set() })
  }
  if (machinesById.size === 0) {
    return { active: false, reason: '未发现有效状态枚举定义', threshold: '>=2 states and >=1 transition', data: { id: 'lifecycle', tier: 2, machines: [], states: [], transitions: [] } }
  }

  const importsByFile = new Map()
  for (const e of edges) {
    if (!e?.from || !e?.to) continue
    if (!importsByFile.has(e.from)) importsByFile.set(e.from, new Set())
    importsByFile.get(e.from).add(e.to)
  }
  const filesByDir = new Map()
  for (const f of defsByFile.keys()) {
    const dir = posixPath(dirname(f))
    if (!filesByDir.has(dir)) filesByDir.set(dir, [])
    filesByDir.get(dir).push(f)
  }

  for (const n of nodes) {
    if (!n?.id || isSkipEvidencePath(n.id)) continue
    const neighborFiles = new Set([n.id, ...(importsByFile.get(n.id) ?? [])])
    if (extOf(n.id) === 'go') for (const peer of filesByDir.get(posixPath(dirname(n.id))) ?? []) neighborFiles.add(peer)
    const candidates = [...neighborFiles].flatMap((nf) => defsByFile.get(nf) ?? [])
    if (candidates.length === 0) continue
    let cleanText = textByFile.get(n.id)
    if (cleanText === undefined) {
      const raw = typeof readFileEntry === 'function' ? readFileEntry(n.id)?.text : readTextSafe(join(repoRoot, n.id), MAX_CODE_FILE_BYTES)
      cleanText = raw ? stripCodeCommentsLines(raw, extOf(n.id)).join('\n') : ''
    }
    if (!cleanText) continue
    for (const hit of extractTransitionsForMachines(n.id, cleanText, candidates)) {
      const mach = machinesById.get(hit.machineId)
      const key = `${hit.from}->${hit.to}`
      if (!mach || mach.seen.has(key)) continue
      mach.seen.add(key)
      mach.transitions.push({ from: hit.from, to: hit.to, file: hit.file })
    }
  }

  const machines = [...machinesById.values()]
    .filter((m) => m.states.length >= 2 && m.transitions.length >= 1)
    .map(({ id, name, file, states, transitions }) => ({ id, name, file, states: [...states].sort(), transitions }))
    .sort((a, b) => b.transitions.length - a.transitions.length || a.name.localeCompare(b.name))
  const primary = machines[0] ?? null
  const active = machines.length >= 1
  return {
    active, threshold: '>=2 states and >=1 transition',
    reason: active ? `发现 ${machines.length} 组独立状态机（共 ${machines.reduce((s, m) => s + m.transitions.length, 0)} 条状态迁移边）` : '未发现满足 >=2 状态且 >=1 迁移边的独立状态机',
    data: { id: 'lifecycle', tier: 2, machines, activeMachineId: primary?.id ?? null, states: primary?.states ?? [], transitions: primary?.transitions ?? [] },
  }
}

function extractImportedSymbolsForStep(repoRoot, fromFile, toFile, targetSymbols, readFileEntry) {
  const syms = Array.isArray(targetSymbols) ? targetSymbols : []
  if (syms.length === 0) return []
  const raw = typeof readFileEntry === 'function' ? readFileEntry(fromFile)?.text : readTextSafe(join(repoRoot, fromFile), MAX_CODE_FILE_BYTES)
  if (!raw) return syms.slice(0, 2)
  const symSet = new Set(syms)
  const matched = []
  const stem = basename(toFile).replace(/\.[^.]+$/, '')
  const pushFromList = (listText) => {
    for (const part of listText.split(',')) {
      const orig = part.trim().split(/\s+as\s+/)[0].trim()
      if (orig && symSet.has(orig) && !matched.includes(orig)) matched.push(orig)
    }
  }
  for (const m of raw.matchAll(/import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"]/g)) if (m[2].includes(stem)) pushFromList(m[1])
  for (const m of raw.matchAll(/from\s+[A-Za-z0-9_.]+\s+import\s+([A-Za-z0-9_,\s]+)/g)) pushFromList(m[1])
  if (matched.length > 0) return matched.slice(0, 4)
  for (const s of syms) { if (s.length >= 3 && raw.includes(s) && !matched.includes(s)) matched.push(s); if (matched.length >= 3) break }
  return matched
}

/** 多入口 Top-K 静态导入调用链 + `symbol-index.mjs` 真实导出符号标注。 */
export function extractSequenceEvidence(repoRoot, analysis, featureMap = null, { readFileEntry = null } = {}) {
  const isSeqSkip = (rel) => {
    const p = posixPath(String(rel || '')).replace(/^\.\//, '')
    return !p || /^\.github(?:\/|$)/i.test(p) || isSkipEvidencePath(p)
  }
  const adj = new Map()
  for (const e of Array.isArray(analysis?.edges) ? analysis.edges : []) {
    if (isSeqSkip(e.from) || isSeqSkip(e.to)) continue
    if (!adj.has(e.from)) adj.set(e.from, [])
    adj.get(e.from).push(e.to)
  }
  for (const list of adj.values()) list.sort()

  const nodeById = new Map((analysis?.nodes ?? []).map((n) => [n.id, n]))
  const symbolCache = new Map()
  const getSymbolsOf = (rel) => {
    if (symbolCache.has(rel)) return symbolCache.get(rel)
    const fromNode = nodeById.get(rel)?.symbols
    if (Array.isArray(fromNode) && fromNode.length > 0) { symbolCache.set(rel, fromNode); return fromNode }
    const raw = typeof readFileEntry === 'function' ? readFileEntry(rel)?.text : readTextSafe(join(repoRoot, rel), MAX_CODE_FILE_BYTES)
    const extracted = raw ? extractSymbols(raw, extOf(rel)).symbols : []
    symbolCache.set(rel, extracted)
    return extracted
  }

  const fmEntries = new Set((featureMap?.features ?? []).flatMap((f) => (f?.entrypoints ?? []).map((ep) => posixPath(String(ep ?? '')).replace(/^\.\//, ''))).filter(Boolean))
  const entryScore = (id) => (fmEntries.has(id) ? 0 : 1) * 10 + (/(?:route|router|controller|handler|cli|main|index|page|app|entry)/i.test(id) ? 0 : 1)
  const starts = [...(analysis?.nodes ?? [])]
    .filter((n) => !isSeqSkip(n.id) && (adj.get(n.id)?.length ?? 0) > 0)
    .sort((a, b) => (entryScore(a.id) - entryScore(b.id)) || (a.fanIn - b.fanIn) || (b.fanOut - a.fanOut) || a.id.localeCompare(b.id))
    .slice(0, 24)

  const chains = []
  const seenSignatures = new Set()
  for (const s of starts) {
    let bestForRoot = [s.id]
    let budget = 400
    const dfs = (cur, path, visited) => {
      if (budget <= 0) return
      budget -= 1
      if (path.length > bestForRoot.length) bestForRoot = [...path]
      if (path.length >= 8) return
      for (const nxt of adj.get(cur) ?? []) {
        if (visited.has(nxt)) continue
        visited.add(nxt); path.push(nxt); dfs(nxt, path, visited); path.pop(); visited.delete(nxt)
      }
    }
    dfs(s.id, [s.id], new Set([s.id]))
    const hops = bestForRoot.length - 1
    const sig = bestForRoot.join('->')
    if (hops >= 3 && !seenSignatures.has(sig)) {
      seenSignatures.add(sig)
      const steps = bestForRoot.slice(0, -1).map((from, i) => {
        const to = bestForRoot[i + 1]
        const syms = extractImportedSymbolsForStep(repoRoot, from, to, getSymbolsOf(to), readFileEntry)
        return { hop: i + 1, from, to, symbols: syms, label: syms.length > 0 ? `${syms.slice(0, 2).join(', ')}()` : basename(to) }
      })
      chains.push({ id: `seq-${chains.length + 1}`, entry: s.id, label: basename(s.id), maxHops: hops, participants: bestForRoot, steps })
      if (chains.length >= 5) break
    }
  }
  chains.sort((a, b) => b.maxHops - a.maxHops || a.entry.localeCompare(b.entry))
  const primary = chains[0] ?? { maxHops: 0, participants: [], steps: [] }
  const active = primary.maxHops >= 3
  return {
    active, threshold: '>=3 cross-participant hops',
    reason: active ? `发现 ${chains.length} 条多入口模块调用链（最长 ${primary.maxHops} 跳）` : `最长调用链不足 3 跳（当前 ${primary.maxHops} 跳）`,
    data: {
      id: 'sequence', tier: 2, subtitle: '模块调用链（静态导入）', subtitleEn: 'Module Call Chain (Static Imports)',
      maxHops: primary.maxHops, participants: primary.participants, steps: primary.steps, chains,
    },
  }
}

/** 消费平台中性 `extractCiPipelineDags` 与多阶段 Dockerfile，按流水线分泳道生成 CI 与构建 DAG。 */
export function extractDataflowEvidence(repoRoot, repoFiles) {
  const lanes = []
  const stageMap = new Map()
  const edges = []
  const seenEdge = new Set()

  for (const pipe of extractCiPipelineDags(repoRoot, repoFiles).pipelines ?? []) {
    if (pipe.stages.length === 0) continue
    lanes.push({ id: pipe.id, name: pipe.name, source: pipe.source, kind: 'ci-pipeline', stages: pipe.stages, edges: pipe.edges })
    for (const st of pipe.stages) if (!stageMap.has(st.id)) stageMap.set(st.id, { ...st, laneId: pipe.id })
    for (const e of pipe.edges) {
      const k = `${e.from}->${e.to}`
      if (!seenEdge.has(k)) { seenEdge.add(k); edges.push({ ...e, laneId: pipe.id }) }
    }
  }

  for (const rel of (Array.isArray(repoFiles) ? repoFiles : []).filter((r) => /(?:^|\/)Dockerfile(?:\.[A-Za-z0-9_-]+)?$/i.test(r)).sort()) {
    const txt = readTextSafe(join(repoRoot, rel), MAX_CODE_FILE_BYTES)
    if (!txt) continue
    const laneStages = []
    const laneEdges = []
    const knownStages = new Set()
    let curStage = null
    const pendingRefs = []
    for (const rawLine of txt.replace(/\r\n/g, '\n').split('\n')) {
      const trimmed = rawLine.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const fromM = /^FROM\s+(?:--\S+\s+)*\S+(?:\s+AS\s+([A-Za-z0-9_.-]+))?/i.exec(trimmed)
      if (fromM) {
        curStage = fromM[1] || `stage-${laneStages.length}`
        knownStages.add(curStage)
        const stObj = { id: `${rel}:${curStage}`, label: curStage, stage: 'container', kind: 'docker-stage', needs: [], laneId: rel }
        laneStages.push(stObj)
        if (!stageMap.has(stObj.id)) stageMap.set(stObj.id, stObj)
      } else if (curStage) {
        for (const cm of trimmed.matchAll(/--from=([A-Za-z0-9_.-]+)/gi)) pendingRefs.push({ from: cm[1], to: curStage })
      }
    }
    for (const ref of pendingRefs) {
      if (!knownStages.has(ref.from) || ref.from === ref.to) continue
      const edgeObj = { from: `${rel}:${ref.from}`, to: `${rel}:${ref.to}`, source: rel, laneId: rel }
      const k = `${edgeObj.from}->${edgeObj.to}`
      if (!seenEdge.has(k)) { seenEdge.add(k); laneEdges.push(edgeObj); edges.push(edgeObj) }
    }
    if (laneStages.length > 0) lanes.push({ id: rel, name: basename(rel), source: rel, kind: 'docker-build', stages: laneStages, edges: laneEdges })
  }

  const stageList = [...stageMap.values()]
  const active = stageList.length >= 2 && edges.length >= 1
  return {
    active, threshold: '>=2 stages and >=1 dependency edge',
    reason: active ? `发现 ${lanes.length} 条流水线泳道、${stageList.length} 个阶段与 ${edges.length} 条依赖边` : `仅发现 ${stageList.length} 个阶段与 ${edges.length} 条依赖边（低于阈值）`,
    data: { id: 'dataflow', tier: 2, subtitle: 'CI 与构建流水线 DAG', subtitleEn: 'CI & Build Pipeline DAG', lanes, stages: stageList, edges },
  }
}
