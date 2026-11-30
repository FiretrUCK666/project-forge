/**
 * static-evidence-extractors.mjs —— 单文件纯静态证据抽取器（class / lifecycle / erd 叶子单源）。
 *
 * 供 `static-analyzer.mjs`（v3 单遍增量缓存）、`static-evidence.mjs` 与 `static-evidence-erd.mjs` 共用，
 * 彻底消除热渲染阶段对业务源码的 3 遍重复读盘；严格仅依赖 `./static-gates-lexer.mjs`（SCC = 0）。
 */

import { ORM_MODEL_EXT_RE } from './ecosystem-registry.mjs'
import { stripCodeCommentsLines } from './static-gates-lexer.mjs'

/** Rust 标准库与 serde 通用派生/标记 trait 噪音集合（保留领域 trait）。 */
export const RUST_NOISE_TRAITS = Object.freeze(new Set([
  'Debug', 'Clone', 'Copy', 'Default', 'Drop',
  'Eq', 'PartialEq', 'Ord', 'PartialOrd', 'Hash', 'Display',
  'From', 'Into', 'TryFrom', 'TryInto', 'AsRef', 'AsMut', 'Deref', 'DerefMut',
  'Serialize', 'Deserialize', 'Send', 'Sync', 'Sized',
  'Add', 'AddAssign', 'Sub', 'SubAssign', 'Mul', 'Div',
  'Borrow', 'BorrowMut', 'Error', 'Iterator', 'IntoIterator', 'FromIterator',
  'FromStr', 'Index', 'IndexMut', 'Future', 'Read', 'Write', 'ToOwned', 'ToString',
]))

const JS_TS_CLASS_EXTS = new Set(['ts', 'tsx', 'js', 'mjs', 'cjs', 'jsx', 'mts', 'cts'])

export function stripSqlComments(text) {
  return String(text ?? '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/--[^\n]*/g, '')
}

/**
 * 跳过 SQL 字符串/标识符引号的括号深度配对切分器：
 * 精准切分每个 `CREATE TABLE (...)` 顶层逗号项，杜绝 `NUMERIC(10,2)`/`CHECK (...)` 嵌套括号引发跨表吞并。
 */
export function extractSqlCreateTableBlocks(sqlText) {
  const clean = stripSqlComments(sqlText)
  const headerRe = /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:[A-Za-z0-9_"`]+\.)?([A-Za-z0-9_"`]+)\s*\(/gi
  const blocks = []
  let m
  while ((m = headerRe.exec(clean)) !== null) {
    const tableName = m[1].replace(/["`]/g, '')
    const bodyStart = headerRe.lastIndex
    let depth = 1
    let quote = ''
    let inDollar = false
    let itemStart = bodyStart
    const items = []
    let idx = bodyStart

    for (; idx < clean.length && depth > 0; idx += 1) {
      const ch = clean[idx]
      const next = clean[idx + 1]
      if (inDollar) {
        if (ch === '$' && next === '$') { inDollar = false; idx += 1 }
        continue
      }
      if (quote) {
        if (ch === quote) {
          if (next === quote) { idx += 1; continue }
          quote = ''
        } else if (ch === '\\' && quote === '\'') {
          idx += 1
        }
        continue
      }
      if (ch === '$' && next === '$') { inDollar = true; idx += 1; continue }
      if (ch === '\'' || ch === '"' || ch === '`') { quote = ch; continue }
      if (ch === '(') {
        depth += 1
      } else if (ch === ')') {
        depth -= 1
        if (depth === 0) {
          const piece = clean.slice(itemStart, idx).trim()
          if (piece) items.push(piece)
          break
        }
      } else if (ch === ',' && depth === 1) {
        const piece = clean.slice(itemStart, idx).trim()
        if (piece) items.push(piece)
        itemStart = idx + 1
      }
    }

    if (depth === 0) {
      blocks.push({ tableName, items })
      headerRe.lastIndex = idx + 1
    }
  }
  return blocks
}

function extractDecoratorTableNames(decBlock) {
  const names = []
  for (const dm of String(decBlock ?? '').matchAll(/@(?:Table|Entity)\s*\(([^)]*)\)/g)) {
    const args = dm[1]
    const named = /\b(?:tableName|name)\s*[:=]\s*['"]([A-Za-z0-9_]+)['"]/.exec(args)
    if (named) { names.push(named[1]); continue }
    const firstStr = /^\s*['"]([A-Za-z0-9_]+)['"]/.exec(args)
    if (firstStr) names.push(firstStr[1])
  }
  return names
}

/** 单文件纯提取：类/接口/trait 继承与实现边（含 Rust 噪音 trait 过滤）。 */
export function extractFileClassEvidence(rel, rawText, extArg = null) {
  if (!rawText) return []
  const ext = (extArg || (rel.includes('.') ? rel.split('.').pop() : '')).toLowerCase()
  const codeLines = stripCodeCommentsLines(rawText, ext)
  const text = codeLines.join('\n')
  const edges = []
  const seen = new Set()
  const addEdge = (from, to, kind) => {
    const f = String(from ?? '').trim()
    const t = String(to ?? '').trim()
    if (!f || !t || f === t || t === 'object' || t === 'Object') return
    const key = `${f}\0${t}\0${kind}`
    if (seen.has(key)) return
    seen.add(key)
    edges.push({ from: f, to: t, kind })
  }

  if (JS_TS_CLASS_EXTS.has(ext)) {
    for (const m of text.matchAll(/\bclass\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:<[^>]*>)?\s+extends\s+([A-Za-z_$][A-Za-z0-9_$.]*)/g)) {
      addEdge(m[1], m[2].split('.').pop(), 'extends')
    }
    for (const m of text.matchAll(/\bclass\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:<[^>]*>)?(?:\s+extends\s+[A-Za-z_$][A-Za-z0-9_$.]*(?:<[^>]*>)?)?\s+implements\s+([A-Za-z0-9_$,\s.<>]+?)\s*\{/g)) {
      for (const iface of m[2].split(',')) {
        const clean = iface.replace(/<[^>]*>/g, '').trim().split('.').pop()
        if (clean) addEdge(m[1], clean, 'implements')
      }
    }
    for (const m of text.matchAll(/\binterface\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:<[^>]*>)?\s+extends\s+([A-Za-z0-9_$,\s.<>]+?)\s*\{/g)) {
      for (const base of m[2].split(',')) {
        const clean = base.replace(/<[^>]*>/g, '').trim().split('.').pop()
        if (clean) addEdge(m[1], clean, 'extends')
      }
    }
  } else if (ext === 'py') {
    for (const line of codeLines) {
      const m = /^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]+)\)\s*:/.exec(line)
      if (!m) continue
      for (const base of m[2].split(',')) {
        const clean = base.replace(/\[[^\]]*\]/g, '').trim().split('.').pop()
        if (clean && !/^(?:object|Enum|IntEnum|StrEnum|ABC|Protocol|TypedDict)$/.test(clean) && !clean.includes('=')) {
          addEdge(m[1], clean, 'extends')
        }
      }
    }
  } else if (ext === 'go') {
    for (const m of text.matchAll(/\btype\s+([A-Za-z_][A-Za-z0-9_]*)\s+(struct|interface)\s*\{([\s\S]*?)\}/g)) {
      for (const rawLine of m[3].split('\n')) {
        const line = rawLine.trim()
        if (!line || line.includes('(') || line.includes('`')) continue
        const emb = /^\*?([A-Za-z_][A-Za-z0-9_.]*)$/.exec(line)
        if (emb) addEdge(m[1], emb[1].split('.').pop(), 'embeds')
      }
    }
  } else if (ext === 'rs') {
    for (const line of codeLines) {
      const im = /^\s*impl(?:<[^>]*>)?\s+([A-Za-z_][A-Za-z0-9_:]*)(?:<[^>]*>)?\s+for\s+([A-Za-z_][A-Za-z0-9_:]*)/.exec(line)
      if (im) {
        const traitName = im[1].split('::').pop()
        const targetType = im[2].split('::').pop()
        if (traitName && !RUST_NOISE_TRAITS.has(traitName)) addEdge(targetType, traitName, 'implements')
      }
      const tr = /^\s*(?:pub(?:\([^)]*\))?\s+)?trait\s+([A-Za-z_][A-Za-z0-9_]*)(?:<[^>]*>)?\s*:\s*([A-Za-z0-9_+\s:]+)/.exec(line)
      if (tr) {
        for (const base of tr[2].split('+')) {
          const clean = base.trim().split('::').pop()
          if (clean && !RUST_NOISE_TRAITS.has(clean)) addEdge(tr[1], clean, 'extends')
        }
      }
    }
  } else if (ext === 'java' || ext === 'kt' || ext === 'kts') {
    for (const m of text.matchAll(/\b(?:class|interface)\s+([A-Za-z_][A-Za-z0-9_]*)(?:<[^>]*>)?\s+extends\s+([A-Za-z_][A-Za-z0-9_.]*)/g)) {
      addEdge(m[1], m[2].split('.').pop(), 'extends')
    }
    for (const m of text.matchAll(/\bclass\s+([A-Za-z_][A-Za-z0-9_]*)(?:<[^>]*>)?(?:\s+extends\s+[A-Za-z_][A-Za-z0-9_.]*)?\s+implements\s+([A-Za-z0-9_,\s.<>]+?)\s*\{/g)) {
      for (const iface of m[2].split(',')) {
        const clean = iface.replace(/<[^>]*>/g, '').trim().split('.').pop()
        if (clean) addEdge(m[1], clean, 'implements')
      }
    }
    if (ext === 'kt' || ext === 'kts') {
      for (const m of text.matchAll(/\b(?:class|interface)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*\([^)]*\))?\s*:\s*([A-Za-z0-9_,\s().<>]+?)\s*\{/g)) {
        for (const base of m[2].split(',')) {
          const clean = base.replace(/\([^)]*\)/g, '').replace(/<[^>]*>/g, '').trim().split('.').pop()
          if (clean) addEdge(m[1], clean, 'extends')
        }
      }
    }
  }
  return edges
}

/** 单文件纯提取：状态枚举与显式状态迁移边。 */
export function extractFileLifecycleEvidence(rel, rawText, extArg = null) {
  if (!rawText) return null
  const ext = (extArg || (rel.includes('.') ? rel.split('.').pop() : '')).toLowerCase()
  const text = stripCodeCommentsLines(rawText, ext).join('\n')
  const localStates = new Set()

  for (const m of text.matchAll(/\btype\s+[A-Za-z_][A-Za-z0-9_]*(?:Status|State|Phase|Stage)\s*=\s*([^\n;]+)/g)) {
    for (const sm of m[1].matchAll(/['"]([A-Za-z0-9_-]{2,32})['"]/g)) localStates.add(sm[1])
  }
  for (const m of text.matchAll(/\benum\s+[A-Za-z_][A-Za-z0-9_]*(?:Status|State|Phase|Stage)\s*\{([\s\S]*?)\}/g)) {
    for (const sm of m[1].matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)/gm)) localStates.add(sm[1])
  }
  for (const m of text.matchAll(/\b(?:const|let|var)\s+[A-Z0-9_]*(?:STATES|STATUSES|PHASES)\s*=\s*(?:Object\.freeze\s*\()?\s*\[([^\]]+)\]/g)) {
    for (const sm of m[1].matchAll(/['"]([A-Za-z0-9_-]{2,32})['"]/g)) localStates.add(sm[1])
  }
  for (const m of text.matchAll(/class\s+[A-Za-z_][A-Za-z0-9_]*(?:Status|State)\s*\([^)]*Enum[^)]*\)\s*:([\s\S]*?)(?=\nclass\s|\ndef\s|$)/g)) {
    for (const sm of m[1].matchAll(/^\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)) localStates.add(sm[1])
  }

  if (localStates.size < 2) return null

  const transitions = []
  const seen = new Set()
  const addTrans = (from, to) => {
    const f = String(from ?? '').trim()
    const t = String(to ?? '').trim()
    if (!f || !t || f === t) return
    const key = `${f}->${t}`
    if (seen.has(key)) return
    seen.add(key)
    transitions.push({ from: f, to: t })
  }

  for (const m of text.matchAll(/\b[A-Za-z0-9_]*(?:TRANSITIONS?|STATE_MAP|NEXT_STATES?)\s*=\s*(?:Object\.freeze\s*\()?\s*\{([\s\S]*?)\}/gi)) {
    for (const row of m[1].matchAll(/['"]?([A-Za-z0-9_-]+)['"]?\s*:\s*\[([^\]]*)\]/g)) {
      const from = row[1]
      if (!localStates.has(from)) continue
      for (const tm of row[2].matchAll(/['"]([A-Za-z0-9_-]+)['"]/g)) {
        if (localStates.has(tm[1])) addTrans(from, tm[1])
      }
    }
  }
  for (const m of text.matchAll(/\{\s*from\s*:\s*['"]([A-Za-z0-9_-]+)['"]\s*,\s*to\s*:\s*['"]([A-Za-z0-9_-]+)['"]/g)) {
    if (localStates.has(m[1]) && localStates.has(m[2])) addTrans(m[1], m[2])
  }
  for (const m of text.matchAll(/\btransition\s*\(\s*['"]([A-Za-z0-9_-]+)['"]\s*,\s*['"]([A-Za-z0-9_-]+)['"]/g)) {
    if (localStates.has(m[1]) && localStates.has(m[2])) addTrans(m[1], m[2])
  }
  return { states: [...localStates].sort(), transitions }
}

/** 单文件纯提取：Prisma / SQL DDL / ORM 实体、字段、外键关系与表别名。 */
export function extractFileErdEvidence(rel, rawText, extArg = null) {
  if (!rawText) return null
  const low = String(rel ?? '').toLowerCase()
  const ext = (extArg || (low.includes('.') ? low.split('.').pop() : '')).toLowerCase()
  const entities = []
  const relations = []
  const tableAliases = []
  const addEntity = (name, fields = [], originKind = 'table') => {
    const clean = String(name ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    if (!clean) return
    entities.push({ name: clean, fields, originKind })
  }
  const addRelation = (from, to, label = 'references') => {
    const f = String(from ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    const t = String(to ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    if (!f || !t || f === t) return
    relations.push({ from: f, to: t, label })
  }
  const addAlias = (tbl, ent) => {
    const a = String(tbl ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    const b = String(ent ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    if (a && b) tableAliases.push([a, b])
  }

  if (ext === 'prisma') {
    const clean = stripCodeCommentsLines(rawText, 'ts').join('\n')
    for (const m of clean.matchAll(/\bmodel\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{([\s\S]*?)\}/g)) {
      const modelName = m[1]
      const fields = []
      for (const mapM of m[2].matchAll(/@@map\s*\(\s*['"]([A-Za-z0-9_]+)['"]\s*\)/g)) {
        addAlias(mapM[1], modelName)
      }
      for (const rawLine of m[2].split('\n')) {
        const line = rawLine.trim()
        if (!line || line.startsWith('@@')) continue
        const fm = /^([A-Za-z_][A-Za-z0-9_]*)\s+([A-Za-z_][A-Za-z0-9_?[\]]*)/.exec(line)
        if (!fm) continue
        fields.push(`${fm[1]}:${fm[2]}`)
        const targetType = fm[2].replace(/[?[\]]+$/g, '')
        if (/@relation\b/.test(line) && /^[A-Z]/.test(targetType)) {
          addRelation(modelName, targetType, fm[1])
        }
      }
      addEntity(modelName, fields, 'model')
    }
  } else if (ext === 'sql') {
    const clean = stripSqlComments(rawText)
    for (const blk of extractSqlCreateTableBlocks(clean)) {
      const tbl = blk.tableName
      const fields = []
      for (const line of blk.items) {
        if (!line) continue
        const fk = /\bFOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES\s+(?:[A-Za-z0-9_"`]+\.)?([A-Za-z0-9_"`]+)/i.exec(line)
        if (fk) { addRelation(tbl, fk[2].replace(/["`]/g, ''), fk[1].trim()); continue }
        if (/^(?:PRIMARY\s+KEY|UNIQUE|CONSTRAINT|CHECK|INDEX|KEY)\b/i.test(line)) {
          const refM = /\bREFERENCES\s+(?:[A-Za-z0-9_"`]+\.)?([A-Za-z0-9_"`]+)/i.exec(line)
          if (refM) addRelation(tbl, refM[1].replace(/["`]/g, ''), 'fk')
          continue
        }
        const col = /^["`]?([A-Za-z_][A-Za-z0-9_]*)["`]?\s+([A-Za-z0-9_]+(?:\([^)]*\))?)/.exec(line)
        if (col) {
          fields.push(`${col[1]}:${col[2]}`)
          const inlineRef = /\bREFERENCES\s+(?:[A-Za-z0-9_"`]+\.)?([A-Za-z0-9_"`]+)/i.exec(line)
          if (inlineRef) addRelation(tbl, inlineRef[1].replace(/["`]/g, ''), col[1])
        }
      }
      addEntity(tbl, fields, 'table')
    }
    for (const am of clean.matchAll(/\bALTER\s+TABLE\s+(?:ONLY\s+)?(?:[A-Za-z0-9_"`]+\.)?([A-Za-z0-9_"`]+)\s+ADD\s+(?:CONSTRAINT\s+[A-Za-z0-9_"`]+\s+)?FOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES\s+(?:[A-Za-z0-9_"`]+\.)?([A-Za-z0-9_"`]+)/gi)) {
      const fromTbl = am[1].replace(/["`]/g, '')
      const fkCol = am[2].replace(/["`\s]/g, '')
      const toTbl = am[3].replace(/["`]/g, '')
      addEntity(fromTbl, fkCol ? [fkCol] : [], 'table')
      addEntity(toTbl, [], 'table')
      addRelation(fromTbl, toTbl, fkCol || 'fk')
    }
  } else if (ORM_MODEL_EXT_RE.test(ext)) {
    const text = stripCodeCommentsLines(rawText, ext).join('\n')
    if (/^(?:ts|tsx|js|mjs)$/.test(ext) && /@(?:Entity|Table)\b/.test(text)) {
      for (const m of text.matchAll(/((?:@[A-Za-z_][A-Za-z0-9_]*(?:\s*\([^)]*\))?\s*)+)(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_][A-Za-z0-9_]*)[^{]*\{([\s\S]*?)\n\}/g)) {
        if (!/@(?:Entity|Table)\b/.test(m[1])) continue
        const cols = [...m[3].matchAll(/@(?:PrimaryGeneratedColumn|PrimaryColumn|Column|ForeignKey|Field|Prop)\s*(?:\([^)]*\))?(?:\s*@[A-Za-z_][A-Za-z0-9_]*(?:\s*\([^)]*\))?)*\s*(?:(?:public|private|protected|readonly|declare)\s+)*([A-Za-z_][A-Za-z0-9_]*)/g)].map((c) => c[1])
        addEntity(m[2], cols, 'model')
        for (const tn of extractDecoratorTableNames(m[1])) addAlias(tn, m[2])
        for (const rm of m[3].matchAll(/@(?:ManyToOne|OneToMany|OneToOne|ManyToMany|BelongsTo|HasMany|HasOne|ForeignKey)\s*\(\s*\(\)\s*=>\s*([A-Za-z_][A-Za-z0-9_]*)/g)) {
          addRelation(m[2], rm[1], 'orm')
        }
      }
    }
    if (/^(?:java|kt|kts)$/.test(ext) && /@(?:Entity|Table)\b/.test(text)) {
      for (const m of text.matchAll(/((?:@[A-Za-z_][A-Za-z0-9_]*(?:\s*\([^)]*\))?\s*)+)(?:(?:public|internal|open|data|abstract|final)\s+)*class\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*\(([\s\S]*?)\))?[^{;\n]*(?:\{([\s\S]*?)\n\})?/g)) {
        if (!/@(?:Entity|Table)\b/.test(m[1])) continue
        const entityName = m[2]
        const combined = `${m[3] || ''}\n${m[4] || ''}`
        const cols = []
        for (const cm of combined.matchAll(/\b(?:private|protected|public)\s+(?:final\s+)?([A-Za-z0-9_<>, ?]+?)\s+([a-z_][A-Za-z0-9_]*)\s*(?:=|;)/g)) {
          cols.push(`${cm[2]}:${cm[1].trim()}`)
        }
        for (const km of combined.matchAll(/\b(?:val|var)\s+([a-z_][A-Za-z0-9_]*)\s*:\s*([A-Za-z0-9_<>?]+)/g)) {
          cols.push(`${km[1]}:${km[2]}`)
        }
        addEntity(entityName, cols, 'model')
        for (const tn of extractDecoratorTableNames(m[1])) addAlias(tn, entityName)
        for (const rm of combined.matchAll(/@(?:ManyToOne|OneToMany|OneToOne|ManyToMany)(?:\s*\([^)]*\))?(?:\s*@[A-Za-z_][A-Za-z0-9_]*(?:\s*\([^)]*\))?)*\s*(?:(?:private|protected|public|val|var)\s+)+(?:[a-z_][A-Za-z0-9_]*\s*:\s*)?(?:(?:List|Set|Collection|MutableList|MutableSet)\s*<\s*)?([A-Z][A-Za-z0-9_]*)/g)) {
          addRelation(entityName, rm[1], 'jpa')
        }
      }
    }
    if (/^(?:ts|tsx|js|mjs)$/.test(ext) && /\b(?:pgTable|mysqlTable|sqliteTable)\s*\(/.test(text)) {
      for (const m of text.matchAll(/\b(?:pgTable|mysqlTable|sqliteTable)\s*\(\s*['"]([A-Za-z0-9_]+)['"]\s*,\s*\{([\s\S]*?)\}\s*\)/g)) {
        const cols = [...m[2].matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/gm)].map((c) => c[1])
        addEntity(m[1], cols, 'table')
        for (const rm of m[2].matchAll(/\.references\s*\(\s*\(\)\s*=>\s*([A-Za-z_][A-Za-z0-9_]*)\./g)) {
          addRelation(m[1], rm[1], 'fk')
        }
      }
    }
    if (ext === 'py' && /__tablename__\s*=/.test(text)) {
      for (const m of text.matchAll(/class\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^)]*\)\s*:([\s\S]*?)(?=\nclass\s|\n[^\s]|$)/g)) {
        const tnM = /__tablename__\s*=\s*['"]([A-Za-z0-9_]+)['"]/.exec(m[2])
        if (!tnM) continue
        const cols = [
          ...[...m[2].matchAll(/^\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*[^\n=]+)?\s*=\s*(?:[A-Za-z_][A-Za-z0-9_]*\.)?(?:Column|mapped_column)\s*\(/gm)].map((c) => c[1]),
          ...[...m[2].matchAll(/^\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*Mapped\s*\[/gm)].map((c) => c[1]),
        ]
        addEntity(m[1], cols, 'model')
        addAlias(tnM[1], m[1])
        for (const rm of m[2].matchAll(/ForeignKey\s*\(\s*['"](?:[A-Za-z0-9_]+\.)?([A-Za-z0-9_]+)\.[A-Za-z0-9_]+['"]/g)) addRelation(m[1], rm[1], 'fk')
      }
    }
    if (ext === 'py' && /\bmodels\.Model\b/.test(text)) {
      for (const m of text.matchAll(/class\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^)]*\bmodels\.Model\b[^)]*\)\s*:([\s\S]*?)(?=\nclass\s|\n[^\s]|$)/g)) {
        const modelName = m[1]
        const cols = [...m[2].matchAll(/^\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*models\.([A-Za-z_][A-Za-z0-9_]*(?:Field|Key))\s*\(/gm)].map((c) => `${c[1]}:${c[2]}`)
        addEntity(modelName, cols, 'model')
        const dbTbl = /\bdb_table\s*=\s*['"]([A-Za-z0-9_]+)['"]/.exec(m[2])
        if (dbTbl) addAlias(dbTbl[1], modelName)
        for (const rm of m[2].matchAll(/^\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*models\.(?:ForeignKey|OneToOneField|ManyToManyField)\s*\(\s*(?:['"]([A-Za-z0-9_.]+)['"]|([A-Z][A-Za-z0-9_]*))/gm)) {
          const target = (rm[2] || rm[3] || '').split('.').pop()
          if (target && target !== 'self') addRelation(modelName, target, rm[1])
        }
      }
    }
    if (ext === 'rb' && /\bcreate_table\b|\badd_foreign_key\b/.test(text)) {
      for (const m of text.matchAll(/\bcreate_table\s+["':]([A-Za-z0-9_]+)["']?[^\n]*\bdo\s*\|\s*([A-Za-z_][A-Za-z0-9_]*)\s*\|([\s\S]*?)\n\s*end\b/g)) {
        const tbl = m[1]
        const varName = m[2]
        const colRe = new RegExp(`\\b${varName}\\.([a-z_][a-z0-9_]*)\\s+["':]([A-Za-z0-9_]+)`, 'g')
        const cols = []
        for (const cm of m[3].matchAll(colRe)) {
          if (cm[1] === 'index') continue
          cols.push(`${cm[2]}:${cm[1]}`)
          if (cm[1] === 'references' || cm[1] === 'belongs_to') addRelation(tbl, cm[2], 'fk')
        }
        addEntity(tbl, cols, 'table')
      }
      for (const fm of text.matchAll(/\badd_foreign_key\s+["':]([A-Za-z0-9_]+)["']?\s*,\s*["':]([A-Za-z0-9_]+)["']?/g)) {
        addRelation(fm[1], fm[2], 'fk')
      }
    }
    if (ext === 'go' && /gorm:"/.test(text)) {
      for (const m of text.matchAll(/type\s+([A-Za-z_][A-Za-z0-9_]*)\s+struct\s*\{([\s\S]*?)\}/g)) {
        if (!/gorm:"/.test(m[2])) continue
        const cols = [...m[2].matchAll(/^\s*([A-Z][A-Za-z0-9_]*)\s+[^\n]*gorm:"/gm)].map((c) => c[1])
        addEntity(m[1], cols, 'model')
      }
    }
    if (ext === 'rs' && /\btable!\s*\{/.test(text)) {
      for (const m of text.matchAll(/\btable!\s*\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\([^)]*\)\s*\{([\s\S]*?)\}\s*\}/g)) {
        const cols = [...m[2].matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*->/gm)].map((c) => c[1])
        addEntity(m[1], cols, 'table')
      }
    }
  }

  if (entities.length === 0 && relations.length === 0 && tableAliases.length === 0) return null
  return { entities, relations, tableAliases }
}
