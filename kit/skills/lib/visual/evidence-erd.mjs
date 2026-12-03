/**
 * visual/evidence-erd.mjs —— 跨生态 Schema / SQL DDL / ORM 实体关系（ERD）静态证据提取器。
 *
 * 覆盖 Prisma、SQL DDL、TypeORM、Drizzle、Java/Kotlin JPA、Python SQLAlchemy、Django、
 * Ruby ActiveRecord、Go GORM 与 Rust Diesel，使用括号与缩进块扫描替代脆弱换行正则。
 * 严格零第三方依赖、单源消费 `ecosystem-registry.mjs`、严守 `checkPlatformLock`。
 */

import { join } from 'node:path'

import { ERD_SOURCE_EXT_RE, ORM_MODEL_EXT_RE } from '../ecosystem-registry.mjs'
import { readTextSafe } from '../git-core.mjs'
import { stripCodeCommentsLines } from '../static-gates-lexer.mjs'
import { isTestOrFixtureFile } from '../static-gates-comment-hygiene.mjs'
import { isNonRuntimeArtifactPath } from '../tool-owned.mjs'

export const MAX_ERD_ENTITY_FIELDS = 48
const MAX_ERD_FILE_BYTES = 512 * 1024

const ERD_TIER0_RE = /(?:^|\/)(?:schema\.prisma|schema\.rb)$|(?:^|\/)(?:migrations?|schema|schemas|models?|entities|db)\//i
const ERD_MIGRATION_DIR_RE = /(?:^|\/)migrations?\//i
const ERD_TIER2_RE = /(?:^|\/)(?:deploy|docker|infra|helm|k8s|charts|initdb)\//i

const IRREGULAR_PLURALS = Object.freeze({
  people: 'person', children: 'child', indices: 'index', matrices: 'matrix',
  vertices: 'vertex', addresses: 'address', analyses: 'analysis', criteria: 'criterion',
  entries: 'entry', queries: 'query', taxonomies: 'taxonomy',
})

const GO_PRIMITIVES = new Set([
  'bool', 'string', 'int', 'int8', 'int16', 'int32', 'int64',
  'uint', 'uint8', 'uint16', 'uint32', 'uint64', 'uintptr',
  'byte', 'rune', 'float32', 'float64', 'any', 'Time', 'DeletedAt', 'Model',
])

function erdSourcePriorityTier(rel) {
  const p = String(rel ?? '').replace(/\\/g, '/').replace(/^\.\//, '')
  if (ERD_TIER2_RE.test(p)) return 2
  if (ERD_TIER0_RE.test(p)) return 0
  return 1
}

function sortErdCandidateFiles(repoFiles) {
  return [...(repoFiles ?? [])].sort((a, b) => {
    const ta = erdSourcePriorityTier(a)
    const tb = erdSourcePriorityTier(b)
    if (ta !== tb) return ta - tb
    if (ta === 0 && ERD_MIGRATION_DIR_RE.test(a) && ERD_MIGRATION_DIR_RE.test(b)) {
      return b.localeCompare(a)
    }
    return a.localeCompare(b)
  })
}

function toSnakeLower(name) {
  return String(name ?? '').trim()
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[-\s]+/g, '_').toLowerCase()
}

function fieldKeyLower(field) {
  const s = String(field ?? '').trim()
  if (!s) return ''
  const colon = s.indexOf(':')
  return (colon >= 0 ? s.slice(0, colon) : s).trim().toLowerCase()
}

function appendUniqueField(ent, rawField) {
  const f = String(rawField ?? '').trim()
  const key = fieldKeyLower(f)
  if (!key || ent.fieldKeys.has(key)) return
  ent.fieldKeys.add(key)
  ent.fields.push(f)
}

/** 单复数词干多候选生成，保留 `-se` 双候选防止切残复数表名。 */
export function singularizeCandidates(name) {
  const s = toSnakeLower(name)
  if (!s) return []
  const out = [s]
  const add = (v) => { if (v && !out.includes(v)) out.push(v) }
  const lastSep = s.lastIndexOf('_')
  const prefix = lastSep >= 0 ? s.slice(0, lastSep + 1) : ''
  const tail = lastSep >= 0 ? s.slice(lastSep + 1) : s
  if (IRREGULAR_PLURALS[tail]) {
    add(`${prefix}${IRREGULAR_PLURALS[tail]}`)
    return out
  }
  if (tail.length > 3 && tail.endsWith('ies')) add(`${prefix}${tail.slice(0, -3)}y`)
  else if (/(?:ss|x|z|ch|sh)es$/.test(tail)) add(`${prefix}${tail.slice(0, -2)}`)
  else if (tail.length > 3 && tail.endsWith('ses')) {
    add(`${prefix}${tail.slice(0, -1)}`)
    add(`${prefix}${tail.slice(0, -2)}`)
  } else if (tail.length > 2 && tail.endsWith('s') && !/(?:ss|us|is)$/.test(tail)) {
    add(`${prefix}${tail.slice(0, -1)}`)
  }
  return out
}

const RUST_CHAR_LIT_RE = /^'(?:[^'\\\r\n]|\\(?:x[0-9a-fA-F]{2}|u\{[0-9a-fA-F_]+\}|.))'/
const RUST_LIFETIME_IDENT_RE = /^'([A-Za-z_][A-Za-z0-9_]*)/

function isRustLifetimeQuote(src, idx, rustLifetimes) {
  if (rustLifetimes) return !RUST_CHAR_LIT_RE.test(src.slice(idx, idx + 16))
  const m = RUST_LIFETIME_IDENT_RE.exec(src.slice(idx, idx + 48))
  if (!m) return false
  const nextCh = src[idx + m[0].length] || ''
  if (nextCh === '\'' || nextCh === '\\') return false
  let p = idx - 1
  while (p >= 0 && (src[p] === ' ' || src[p] === '\t')) p -= 1
  const prev = p >= 0 ? src[p] : ''
  if (prev === '&' && /[\s,>+:)\];}]/.test(nextCh)) return true
  if ((prev === '<' || prev === ',') && /^\s*[,>+:]/.test(src.slice(idx + m[0].length, idx + m[0].length + 8))) return true
  if ((prev === '+' || prev === ':') && /[,>+{;)]/.test(nextCh)) return true
  return false
}

/** 跳过引号字符串扫描匹配 `{...}` 块（兼容 Rust `'a`/`'static` 生命周期单引号），返回 `{ body, endIdx }`（未闭合返回 null）。 */
export function scanBraceBlock(text, openBraceIdx, { rustLifetimes = false } = {}) {
  const src = String(text ?? '')
  if (openBraceIdx < 0 || src[openBraceIdx] !== '{') return null
  let depth = 1
  let quote = ''
  for (let i = openBraceIdx + 1; i < src.length; i += 1) {
    const ch = src[i]
    if (quote) {
      if (ch === '\\' && quote !== '`') { i += 1; continue }
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '\'') {
      if (isRustLifetimeQuote(src, i, rustLifetimes)) continue
      quote = ch
      continue
    }
    if (ch === '"' || ch === '`') { quote = ch; continue }
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return { body: src.slice(openBraceIdx + 1, i), endIdx: i }
    }
  }
  return null
}

/** 扫描 Python 缩进块：从 `headerLineIdx` 下一行起收集更深缩进的实体正文。 */
function scanIndentBlock(lines, headerLineIdx) {
  const hdr = lines[headerLineIdx] ?? ''
  const baseIndent = hdr.length - hdr.trimStart().length
  const collected = []
  let endLine = headerLineIdx
  for (let i = headerLineIdx + 1; i < lines.length; i += 1) {
    const raw = lines[i]
    if (!raw.trim()) { collected.push(''); endLine = i; continue }
    const ind = raw.length - raw.trimStart().length
    if (ind <= baseIndent) break
    collected.push(raw)
    endLine = i
  }
  return { body: collected.join('\n'), endLine }
}

export function stripSqlComments(text) {
  return String(text ?? '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '')
}

/** 括号配对切分每个 `CREATE TABLE (...)` 顶层逗号项，兼容 `NUMERIC(10,2)` 与 `CHECK (...)`。 */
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
      if (inDollar) { if (ch === '$' && next === '$') { inDollar = false; idx += 1 } continue }
      if (quote) {
        if (ch === quote) { if (next === quote) { idx += 1; continue } quote = '' }
        else if (ch === '\\' && quote === '\'') idx += 1
        continue
      }
      if (ch === '$' && next === '$') { inDollar = true; idx += 1; continue }
      if (ch === '\'' || ch === '"' || ch === '`') { quote = ch; continue }
      if (ch === '(') depth += 1
      else if (ch === ')') {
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

function extractPrismaErd(rawText, addEntity, addRelation, addAlias) {
  const clean = stripCodeCommentsLines(rawText, 'ts').join('\n')
  const re = /\bmodel\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/g
  let m
  while ((m = re.exec(clean)) !== null) {
    const blk = scanBraceBlock(clean, m.index + m[0].length - 1)
    if (!blk) continue
    re.lastIndex = blk.endIdx + 1
    const modelName = m[1]
    const fields = []
    for (const mapM of blk.body.matchAll(/@@map\s*\(\s*['"]([A-Za-z0-9_]+)['"]\s*\)/g)) addAlias(mapM[1], modelName)
    for (const rawLine of blk.body.split('\n')) {
      const line = rawLine.trim()
      if (!line || line.startsWith('@@')) continue
      const fm = /^([A-Za-z_][A-Za-z0-9_]*)\s+([A-Za-z_][A-Za-z0-9_?[\]]*)/.exec(line)
      if (!fm) continue
      fields.push(`${fm[1]}:${fm[2]}`)
      const targetType = fm[2].replace(/[?[\]]+$/g, '')
      if (/@relation\b/.test(line) && /^[A-Z]/.test(targetType)) addRelation(modelName, targetType, fm[1])
    }
    addEntity(modelName, fields, 'model')
  }
}

function extractSqlErd(rawText, addEntity, addRelation) {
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
}

function extractJsTsOrmErd(text, addEntity, addRelation, addAlias) {
  if (/@(?:Entity|Table)\b/.test(text)) {
    const re = /((?:@[A-Za-z_][A-Za-z0-9_]*(?:\s*\([^)]*\))?\s*)+)(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_][A-Za-z0-9_]*)[^{]*\{/g
    let m
    while ((m = re.exec(text)) !== null) {
      if (!/@(?:Entity|Table)\b/.test(m[1])) continue
      const blk = scanBraceBlock(text, m.index + m[0].length - 1)
      if (!blk) continue
      re.lastIndex = blk.endIdx + 1
      const cols = [...blk.body.matchAll(/@(?:PrimaryGeneratedColumn|PrimaryColumn|Column|ForeignKey|Field|Prop)\s*(?:\([^)]*\))?(?:\s*@[A-Za-z_][A-Za-z0-9_]*(?:\s*\([^)]*\))?)*\s*(?:(?:public|private|protected|readonly|declare)\s+)*([A-Za-z_][A-Za-z0-9_]*)/g)].map((c) => c[1])
      addEntity(m[2], cols, 'model')
      for (const tn of extractDecoratorTableNames(m[1])) addAlias(tn, m[2])
      for (const rm of blk.body.matchAll(/@(?:ManyToOne|OneToMany|OneToOne|ManyToMany|BelongsTo|HasMany|HasOne|ForeignKey)\s*\(\s*(?:\(\)\s*=>\s*([A-Za-z_][A-Za-z0-9_]*)|['"]([A-Za-z_][A-Za-z0-9_]*)['"])/g)) {
        addRelation(m[2], rm[1] || rm[2], 'orm')
      }
    }
  }
  if (/\b(?:pgTable|mysqlTable|sqliteTable)\s*\(/.test(text)) {
    const re = /\b(?:pgTable|mysqlTable|sqliteTable)\s*\(\s*['"]([A-Za-z0-9_]+)['"]\s*,\s*\{/g
    let m
    while ((m = re.exec(text)) !== null) {
      const blk = scanBraceBlock(text, m.index + m[0].length - 1)
      if (!blk) continue
      re.lastIndex = blk.endIdx + 1
      const cols = [...blk.body.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/gm)].map((c) => c[1])
      addEntity(m[1], cols, 'table')
      for (const rm of blk.body.matchAll(/\.references\s*\(\s*\(\)\s*=>\s*([A-Za-z_][A-Za-z0-9_]*)\./g)) {
        addRelation(m[1], rm[1], 'fk')
      }
    }
  }
}

function extractJvmJpaErd(text, addEntity, addRelation, addAlias) {
  if (!/@(?:Entity|Table)\b/.test(text)) return
  const re = /((?:@[A-Za-z_][A-Za-z0-9_]*(?:\s*\([^)]*\))?\s*)+)(?:(?:public|internal|open|data|abstract|final)\s+)*class\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*\(([\s\S]*?)\))?[^{;\n]*(\{)?/g
  let m
  while ((m = re.exec(text)) !== null) {
    if (!/@(?:Entity|Table)\b/.test(m[1])) continue
    let body = ''
    if (m[4] === '{') {
      const blk = scanBraceBlock(text, m.index + m[0].length - 1)
      if (blk) { body = blk.body; re.lastIndex = blk.endIdx + 1 }
    }
    const entityName = m[2]
    const combined = `${m[3] || ''}\n${body}`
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

function extractPythonOrmErd(lines, text, addEntity, addRelation, addAlias) {
  const hasSa = /__tablename__\s*=/.test(text)
  const hasDjango = /\bmodels\.Model\b/.test(text)
  if (!hasSa && !hasDjango) return
  for (let i = 0; i < lines.length; i += 1) {
    const cm = /^(\s*)class\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*:/.exec(lines[i])
    if (!cm) continue
    const modelName = cm[2]
    const bases = cm[3]
    const { body, endLine } = scanIndentBlock(lines, i)
    i = endLine
    if (hasSa) {
      const tnM = /__tablename__\s*=\s*['"]([A-Za-z0-9_]+)['"]/.exec(body)
      if (tnM) {
        const cols = [
          ...[...body.matchAll(/^\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*[^\n=]+)?\s*=\s*(?:[A-Za-z_][A-Za-z0-9_]*\.)?(?:Column|mapped_column)\s*\(/gm)].map((c) => c[1]),
          ...[...body.matchAll(/^\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*Mapped\s*\[/gm)].map((c) => c[1]),
        ]
        addEntity(modelName, cols, 'model')
        addAlias(tnM[1], modelName)
        for (const rm of body.matchAll(/ForeignKey\s*\(\s*['"](?:[A-Za-z0-9_]+\.)?([A-Za-z0-9_]+)\.[A-Za-z0-9_]+['"]/g)) addRelation(modelName, rm[1], 'fk')
        for (const rm of body.matchAll(/\brelationship\s*\(\s*['"]([A-Z][A-Za-z0-9_]*)['"]/g)) addRelation(modelName, rm[1], 'orm')
      }
    }
    if (hasDjango && /\bmodels\.Model\b/.test(bases)) {
      const cols = [...body.matchAll(/^\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*models\.([A-Za-z_][A-Za-z0-9_]*(?:Field|Key))\s*\(/gm)].map((c) => `${c[1]}:${c[2]}`)
      addEntity(modelName, cols, 'model')
      const dbTbl = /\bdb_table\s*=\s*['"]([A-Za-z0-9_]+)['"]/.exec(body)
      if (dbTbl) addAlias(dbTbl[1], modelName)
      for (const rm of body.matchAll(/^\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*models\.(?:ForeignKey|OneToOneField|ManyToManyField)\s*\(\s*(?:['"]([A-Za-z0-9_.]+)['"]|([A-Z][A-Za-z0-9_]*))/gm)) {
        const target = (rm[2] || rm[3] || '').split('.').pop()
        if (target && target !== 'self') addRelation(modelName, target, rm[1])
      }
    }
  }
}

function extractRubyActiveRecordErd(text, addEntity, addRelation) {
  if (/\bcreate_table\b|\badd_foreign_key\b/.test(text)) {
    for (const m of text.matchAll(/\bcreate_table\s+["':]([A-Za-z0-9_]+)["']?[^\n]*\bdo\s*\|\s*([A-Za-z_][A-Za-z0-9_]*)\s*\|([\s\S]*?)\n\s*end\b/g)) {
      const tbl = m[1]
      const colRe = new RegExp(`\\b${m[2]}\\.([a-z_][a-z0-9_]*)\\s+["':]([A-Za-z0-9_]+)`, 'g')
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
  if (/\bApplicationRecord\b|\bActiveRecord::Base\b/.test(text)) {
    for (const m of text.matchAll(/\bclass\s+([A-Z][A-Za-z0-9_]*)\s*<\s*(?:ApplicationRecord|ActiveRecord::Base)([\s\S]*?)\nend\b/g)) {
      const modelName = m[1]
      const cols = []
      for (const am of m[2].matchAll(/\b(belongs_to|has_many|has_one)\s+:([a-z0-9_]+)/g)) {
        cols.push(`${am[2]}:${am[1]}`)
        addRelation(modelName, am[2], am[1])
      }
      addEntity(modelName, cols, 'model')
    }
  }
}

function extractGoGormErd(text, addEntity, addRelation, addAlias) {
  if (!/gorm:"/.test(text)) return
  const structs = []
  const re = /\btype\s+([A-Z][A-Za-z0-9_]*)\s+struct\s*\{/g
  let m
  while ((m = re.exec(text)) !== null) {
    const blk = scanBraceBlock(text, m.index + m[0].length - 1)
    if (!blk) continue
    re.lastIndex = blk.endIdx + 1
    if (!/gorm:"/.test(blk.body)) continue
    structs.push({ name: m[1], body: blk.body })
  }
  const gormNames = new Set(structs.map((s) => s.name))
  for (const tm of text.matchAll(/\bfunc\s*\([^)]*\*?([A-Z][A-Za-z0-9_]*)\)\s*TableName\s*\(\s*\)\s*string\s*\{\s*return\s+["'`]([A-Za-z0-9_]+)["'`]/g)) {
    addAlias(tm[2], tm[1])
  }
  for (const st of structs) {
    const cols = []
    for (const rawLine of st.body.split('\n')) {
      const line = rawLine.trim()
      if (!line) continue
      const fm = /^([A-Z][A-Za-z0-9_]*)\s+(\[\]\*?[A-Za-z0-9_.]+|\*?[A-Za-z0-9_.]+)(?:\s+`([^`]*)`)?/.exec(line)
      if (!fm) continue
      const fieldName = fm[1]
      const rawType = fm[2]
      const tag = fm[3] || ''
      const baseType = rawType.replace(/^\[\]/, '').replace(/^\*/, '').split('.').pop()
      cols.push(`${fieldName}:${rawType}`)
      const gormTag = /gorm:"([^"]*)"/.exec(tag)?.[1] || ''
      const hasFkTag = /(?:foreignKey|references|many2many|joinForeignKey)\s*:/i.test(gormTag)
      if (hasFkTag && baseType && !GO_PRIMITIVES.has(baseType) && /^[A-Z]/.test(baseType)) {
        const fkName = /foreignKey\s*:\s*([A-Za-z0-9_]+)/i.exec(gormTag)?.[1] || fieldName
        addRelation(st.name, baseType, fkName)
      } else if (gormNames.has(baseType) && baseType !== st.name) {
        addRelation(st.name, baseType, fieldName)
      } else if (/ID$/.test(fieldName) && fieldName.length > 2) {
        const stem = fieldName.slice(0, -2)
        if (gormNames.has(stem) && stem !== st.name) addRelation(st.name, stem, fieldName)
      }
    }
    addEntity(st.name, cols, 'model')
  }
}

function extractRustDieselErd(text, addEntity, addRelation, addAlias) {
  if (/\btable!\s*\{/.test(text)) {
    const re = /\b(?:diesel::)?table!\s*\{/g
    let m
    while ((m = re.exec(text)) !== null) {
      const outer = scanBraceBlock(text, m.index + m[0].length - 1)
      if (!outer) continue
      re.lastIndex = outer.endIdx + 1
      const hdr = /(?:[A-Za-z0-9_]+::)?([A-Za-z_][A-Za-z0-9_]*)\s*\([^)]*\)\s*\{/.exec(outer.body)
      if (!hdr) continue
      const inner = scanBraceBlock(outer.body, hdr.index + hdr[0].length - 1)
      if (!inner) continue
      const cols = [...inner.body.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*->\s*([A-Za-z0-9_<>]+)/gm)].map((c) => `${c[1]}:${c[2]}`)
      addEntity(hdr[1], cols, 'table')
    }
  }
  for (const jm of text.matchAll(/\b(?:diesel::)?joinable!\s*\(\s*(?:[A-Za-z0-9_]+::)?([A-Za-z_][A-Za-z0-9_]*)\s*->\s*(?:[A-Za-z0-9_]+::)?([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)\s*\)/g)) {
    addEntity(jm[1], [], 'table')
    addEntity(jm[2], [], 'table')
    addRelation(jm[1], jm[2], jm[3] || 'fk')
  }
  for (const dm of text.matchAll(/((?:#\[[^\]]+\]\s*)+)(?:pub(?:\([^)]*\))?\s+)?struct\s+([A-Z][A-Za-z0-9_]*)(?:\s*<[^>]*>)?\s*\{/g)) {
    if (!/\b(?:Queryable|Identifiable|Associations|diesel)\b/.test(dm[1])) continue
    const blk = scanBraceBlock(text, dm.index + dm[0].length - 1, { rustLifetimes: true })
    if (!blk) continue
    const structName = dm[2]
    const cols = [...blk.body.matchAll(/^\s*(?:pub(?:\([^)]*\))?\s+)?([a-z_][a-z0-9_]*)\s*:\s*([A-Za-z0-9_<>:]+)/gm)].map((c) => `${c[1]}:${c[2]}`)
    addEntity(structName, cols, 'model')
    const tnM = /table_name\s*=\s*(?:[A-Za-z0-9_]+::)?([a-z_][a-z0-9_]*)/i.exec(dm[1])
    if (tnM) addAlias(tnM[1], structName)
    for (const bt of dm[1].matchAll(/belongs_to\s*\(\s*([A-Z][A-Za-z0-9_]*)/g)) {
      addRelation(structName, bt[1], 'belongs_to')
    }
  }
}

/** 单文件纯提取：Prisma / SQL DDL / 跨语言 ORM 实体、字段、外键关系与表别名。 */
export function extractFileErdEvidence(rel, rawText, extArg = null) {
  if (!rawText) return null
  const low = String(rel ?? '').toLowerCase()
  const ext = (extArg || (low.includes('.') ? low.split('.').pop() : '')).toLowerCase()
  const entities = []
  const relations = []
  const tableAliases = []
  const addEntity = (name, fields = [], originKind = 'table') => {
    const clean = String(name ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    if (clean) entities.push({ name: clean, fields, originKind })
  }
  const addRelation = (from, to, label = 'references') => {
    const f = String(from ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    const t = String(to ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    if (f && t && f !== t) relations.push({ from: f, to: t, label })
  }
  const addAlias = (tbl, ent) => {
    const a = String(tbl ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    const b = String(ent ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    if (a && b) tableAliases.push([a, b])
  }

  if (ext === 'prisma') extractPrismaErd(rawText, addEntity, addRelation, addAlias)
  else if (ext === 'sql') extractSqlErd(rawText, addEntity, addRelation)
  else if (ORM_MODEL_EXT_RE.test(ext)) {
    const lines = stripCodeCommentsLines(rawText, ext)
    const text = lines.join('\n')
    if (ext === 'ts' || ext === 'tsx' || ext === 'js' || ext === 'mjs') extractJsTsOrmErd(text, addEntity, addRelation, addAlias)
    else if (ext === 'java' || ext === 'kt' || ext === 'kts') extractJvmJpaErd(text, addEntity, addRelation, addAlias)
    else if (ext === 'py') extractPythonOrmErd(lines, text, addEntity, addRelation, addAlias)
    else if (ext === 'rb') extractRubyActiveRecordErd(text, addEntity, addRelation)
    else if (ext === 'go') extractGoGormErd(text, addEntity, addRelation, addAlias)
    else if (ext === 'rs') extractRustDieselErd(text, addEntity, addRelation, addAlias)
  }

  if (entities.length === 0 && relations.length === 0 && tableAliases.length === 0) return null
  return { entities, relations, tableAliases }
}

function reconcileErdEntitiesAndRelations(entities, relations, tableToEntity) {
  const stemToModels = new Map()
  const addStem = (map, stem, entName) => {
    if (!stem) return
    if (!map.has(stem)) map.set(stem, new Set())
    map.get(stem).add(entName)
  }
  for (const ent of entities.values()) {
    if (ent.originKind === 'model') {
      for (const c of singularizeCandidates(ent.name)) addStem(stemToModels, c, ent.name)
    }
  }
  const mergedTo = new Map()
  for (const [name, ent] of [...entities.entries()]) {
    if (ent.originKind !== 'table') continue
    let targetName = null
    const explicit = tableToEntity.get(name.toLowerCase())
    if (explicit && explicit !== name && entities.has(explicit)) targetName = explicit
    else {
      const hits = new Set()
      for (const c of singularizeCandidates(name)) {
        for (const mName of stemToModels.get(c) ?? []) if (mName !== name) hits.add(mName)
      }
      if (hits.size === 1) targetName = [...hits][0]
    }
    if (!targetName) continue
    const targetEnt = entities.get(targetName)
    for (const f of ent.fields) appendUniqueField(targetEnt, f)
    entities.delete(name)
    mergedTo.set(name, targetName)
  }
  const stemToAll = new Map()
  for (const ent of entities.values()) {
    for (const c of singularizeCandidates(ent.name)) addStem(stemToAll, c, ent.name)
  }
  const resolveName = (raw) => {
    const clean = String(raw ?? '').trim()
    if (!clean) return clean
    if (mergedTo.has(clean)) return mergedTo.get(clean)
    if (entities.has(clean)) return clean
    const byAlias = tableToEntity.get(clean.toLowerCase())
    if (byAlias && entities.has(byAlias)) return byAlias
    const ciHits = [...entities.keys()].filter((k) => k.toLowerCase() === clean.toLowerCase())
    if (ciHits.length === 1) return ciHits[0]
    const cands = singularizeCandidates(clean)
    const modelHits = new Set()
    const allHits = new Set()
    for (const c of cands) {
      for (const mName of stemToModels.get(c) ?? []) modelHits.add(mName)
      for (const eName of stemToAll.get(c) ?? []) allHits.add(eName)
    }
    if (modelHits.size === 1) return [...modelHits][0]
    if (modelHits.size === 0 && allHits.size === 1) return [...allHits][0]
    return clean
  }
  const finalRelations = []
  const seenFinal = new Set()
  for (const r of relations) {
    const from = resolveName(r.from)
    const to = resolveName(r.to)
    if (!from || !to || from === to) continue
    const key = `${from}->${to}:${r.label}`
    if (seenFinal.has(key)) continue
    seenFinal.add(key)
    finalRelations.push({ from, to, label: r.label })
  }
  return finalRelations
}

/** 聚合仓库 ERD 实体与关系（支持外部预算读取回调 `readCachedFile`）。 */
export function extractErdEvidence(repoRoot, repoFiles, { evidenceCache = null, readFileEntry = null } = {}) {
  const entities = new Map()
  const tableToEntity = new Map()
  const relations = []
  const seenRel = new Set()
  const registerTableAlias = (tableName, entityName) => {
    const tbl = String(tableName ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    const ent = String(entityName ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    if (tbl && ent) tableToEntity.set(tbl.toLowerCase(), ent)
  }
  const addEntity = (name, source, fields = [], { originKind = 'table', sourceTier = 1 } = {}) => {
    const clean = String(name ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    if (!clean) return null
    if (!entities.has(clean)) entities.set(clean, { name: clean, source, sourceTier, fields: [], fieldKeys: new Set(), originKind })
    const ent = entities.get(clean)
    if (ent.sourceTier <= 1 && sourceTier === 2) return ent
    if (sourceTier < ent.sourceTier) { ent.source = source; ent.sourceTier = sourceTier }
    if (originKind === 'model' && ent.originKind !== 'model') ent.originKind = 'model'
    for (const f of fields) appendUniqueField(ent, f)
    return ent
  }
  const addRelation = (from, to, label = 'references') => {
    const f = String(from ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    const t = String(to ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    if (!f || !t || f === t) return
    const key = `${f}->${t}:${label}`
    if (seenRel.has(key)) return
    seenRel.add(key)
    relations.push({ from: f, to: t, label })
  }

  for (const rel of sortErdCandidateFiles(repoFiles)) {
    if (!ERD_SOURCE_EXT_RE.test(rel)) continue
    if (isNonRuntimeArtifactPath(rel) || isTestOrFixtureFile(rel)) continue
    let extracted
    if (evidenceCache && Object.prototype.hasOwnProperty.call(evidenceCache, rel)) {
      extracted = evidenceCache[rel]?.erd ?? null
    } else if (typeof readFileEntry === 'function') {
      const entry = readFileEntry(rel)
      extracted = entry ? (entry.erd !== undefined ? entry.erd : (entry.text ? extractFileErdEvidence(rel, entry.text) : null)) : null
    } else {
      const raw = readTextSafe(join(repoRoot, rel), MAX_ERD_FILE_BYTES)
      extracted = raw ? extractFileErdEvidence(rel, raw) : null
    }
    if (!extracted) continue
    const sourceTier = erdSourcePriorityTier(rel)
    for (const [tbl, entName] of extracted.tableAliases ?? []) registerTableAlias(tbl, entName)
    for (const ent of extracted.entities ?? []) addEntity(ent.name, rel, ent.fields ?? [], { originKind: ent.originKind || 'table', sourceTier })
    for (const r of extracted.relations ?? []) addRelation(r.from, r.to, r.label)
  }

  const finalRelations = reconcileErdEntitiesAndRelations(entities, relations, tableToEntity)
  const list = [...entities.values()]
    .map(({ name, source, fields }) => ({ name, source, fields: fields.slice(0, MAX_ERD_ENTITY_FIELDS), totalFieldCount: fields.length }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const totalFields = list.reduce((sum, e) => sum + e.totalFieldCount, 0)
  const active = list.length >= 1 && finalRelations.length >= 1
  return {
    active,
    reason: active
      ? `发现 ${list.length} 个实体、${totalFields} 个字段与 ${finalRelations.length} 条关系`
      : (list.length > 0 ? `仅发现 ${list.length} 个孤立实体且关系边为 0（低于阈值 >=1 条关系）` : '未发现有效 Schema/SQL/ORM 实体定义'),
    threshold: '>=1 entity and >=1 relation edge',
    data: { id: 'erd', tier: 2, entities: list, relations: finalRelations },
  }
}
