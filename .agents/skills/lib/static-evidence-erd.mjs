/**
 * static-evidence-erd.mjs —— 多生态 Schema / SQL / ORM 数据实体（ERD）静态证据抽取。
 *
 * 支持 Prisma、SQL DDL、TypeORM、Java/Kotlin JPA `@Entity`、Drizzle、
 * Python SQLAlchemy / Django `models.Model`、Ruby ActiveRecord（`schema.rb`）、Go GORM 与 Rust Diesel。
 */

import { join } from 'node:path'

import { readTextSafe } from './git.mjs'
import { MAX_ANALYZE_FILE_BYTES } from './static-analyzer.mjs'
import { stripCodeCommentsLines } from './static-gates-lexer.mjs'

function stripSqlComments(text) {
  return String(text ?? '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/--[^\n]*/g, '')
}

function readCleanCode(repoRoot, rel) {
  const txt = readTextSafe(join(repoRoot, rel), MAX_ANALYZE_FILE_BYTES)
  if (!txt) return null
  const ext = rel.includes('.') ? rel.split('.').pop().toLowerCase() : ''
  return { raw: txt, ext, codeLines: stripCodeCommentsLines(txt, ext) }
}

const IRREGULAR_PLURALS = Object.freeze({
  people: 'person',
  children: 'child',
  indices: 'index',
  matrices: 'matrix',
  vertices: 'vertex',
  addresses: 'address',
  analyses: 'analysis',
  criteria: 'criterion',
  entries: 'entry',
  queries: 'query',
  taxonomies: 'taxonomy',
})

function toSnakeLower(name) {
  return String(name ?? '')
    .trim()
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[-\s]+/g, '_')
    .toLowerCase()
}

/** 无损多候选单复数词干生成：保留 `-se` 双候选防止切残 `releases`/`databases` 等复数表名。 */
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
  if (tail.length > 3 && tail.endsWith('ies')) {
    add(`${prefix}${tail.slice(0, -3)}y`)
  } else if (/(?:ss|x|z|ch|sh)es$/.test(tail)) {
    add(`${prefix}${tail.slice(0, -2)}`)
  } else if (tail.length > 3 && tail.endsWith('ses')) {
    add(`${prefix}${tail.slice(0, -1)}`)
    add(`${prefix}${tail.slice(0, -2)}`)
  } else if (tail.length > 2 && tail.endsWith('s') && !/(?:ss|us|is)$/.test(tail)) {
    add(`${prefix}${tail.slice(0, -1)}`)
  }
  return out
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
    if (explicit && explicit !== name && entities.has(explicit)) {
      targetName = explicit
    } else {
      const hits = new Set()
      for (const c of singularizeCandidates(name)) {
        for (const mName of stemToModels.get(c) ?? []) {
          if (mName !== name) hits.add(mName)
        }
      }
      if (hits.size === 1) targetName = [...hits][0]
    }
    if (!targetName) continue
    const targetEnt = entities.get(targetName)
    for (const f of ent.fields) {
      if (f && !targetEnt.fields.includes(f)) targetEnt.fields.push(f)
    }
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

export function extractErdEvidence(repoRoot, repoFiles) {
  const entities = new Map()
  const tableToEntity = new Map()
  const relations = []
  const seenRel = new Set()
  const registerTableAlias = (tableName, entityName) => {
    const tbl = String(tableName ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    const ent = String(entityName ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    if (tbl && ent) tableToEntity.set(tbl.toLowerCase(), ent)
  }
  const addEntity = (name, source, fields = [], { originKind = 'table' } = {}) => {
    const clean = String(name ?? '').trim().replace(/^["'`]|["'`]$/g, '')
    if (!clean) return null
    if (!entities.has(clean)) entities.set(clean, { name: clean, source, fields: [], originKind })
    const ent = entities.get(clean)
    if (originKind === 'model' && ent.originKind !== 'model') ent.originKind = 'model'
    for (const f of fields) {
      if (f && !ent.fields.includes(f)) ent.fields.push(f)
    }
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

  for (const rel of repoFiles) {
    const low = rel.toLowerCase()
    if (low.endsWith('.prisma')) {
      const raw = readTextSafe(join(repoRoot, rel), MAX_ANALYZE_FILE_BYTES)
      if (!raw) continue
      const clean = stripCodeCommentsLines(raw, 'ts').join('\n')
      for (const m of clean.matchAll(/\bmodel\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{([\s\S]*?)\}/g)) {
        const modelName = m[1]
        const fields = []
        for (const mapM of m[2].matchAll(/@@map\s*\(\s*['"]([A-Za-z0-9_]+)['"]\s*\)/g)) {
          registerTableAlias(mapM[1], modelName)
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
        addEntity(modelName, rel, fields, { originKind: 'model' })
      }
      continue
    }

    if (low.endsWith('.sql')) {
      const raw = readTextSafe(join(repoRoot, rel), MAX_ANALYZE_FILE_BYTES)
      if (!raw) continue
      const clean = stripSqlComments(raw)
      for (const m of clean.matchAll(/\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:[A-Za-z0-9_"`]+\.)?([A-Za-z0-9_"`]+)\s*\(([\s\S]*?)\)\s*;/gi)) {
        const tbl = m[1].replace(/["`]/g, '')
        const body = m[2]
        const fields = []
        for (const seg of body.split(/,\s*\n|,\s*(?=[A-Za-z_"`])/)) {
          const line = seg.trim()
          if (!line) continue
          const fk = /\bFOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES\s+(?:[A-Za-z0-9_"`]+\.)?([A-Za-z0-9_"`]+)/i.exec(line)
          if (fk) { addRelation(tbl, fk[2].replace(/["`]/g, ''), fk[1].trim()); continue }
          if (/^(?:PRIMARY\s+KEY|UNIQUE|CONSTRAINT|CHECK|INDEX|KEY)\b/i.test(line)) {
            const refM = /\bREFERENCES\s+(?:[A-Za-z0-9_"`]+\.)?([A-Za-z0-9_"`]+)/i.exec(line)
            if (refM) addRelation(tbl, refM[1].replace(/["`]/g, ''), 'fk')
            continue
          }
          const col = /^["`]?([A-Za-z_][A-Za-z0-9_]*)["`]?\s+([A-Za-z0-9_()]+)/.exec(line)
          if (col) {
            fields.push(`${col[1]}:${col[2]}`)
            const inlineRef = /\bREFERENCES\s+(?:[A-Za-z0-9_"`]+\.)?([A-Za-z0-9_"`]+)/i.exec(line)
            if (inlineRef) addRelation(tbl, inlineRef[1].replace(/["`]/g, ''), col[1])
          }
        }
        addEntity(tbl, rel, fields, { originKind: 'table' })
      }
      for (const am of clean.matchAll(/\bALTER\s+TABLE\s+(?:ONLY\s+)?(?:[A-Za-z0-9_"`]+\.)?([A-Za-z0-9_"`]+)\s+ADD\s+(?:CONSTRAINT\s+[A-Za-z0-9_"`]+\s+)?FOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES\s+(?:[A-Za-z0-9_"`]+\.)?([A-Za-z0-9_"`]+)/gi)) {
        const fromTbl = am[1].replace(/["`]/g, '')
        const fkCol = am[2].replace(/["`\s]/g, '')
        const toTbl = am[3].replace(/["`]/g, '')
        addEntity(fromTbl, rel, fkCol ? [fkCol] : [], { originKind: 'table' })
        addEntity(toTbl, rel, [], { originKind: 'table' })
        addRelation(fromTbl, toTbl, fkCol || 'fk')
      }
      continue
    }

    if (/\.(?:ts|tsx|js|mjs|py|go|rs|java|kt|kts|rb)$/i.test(low)) {
      const cleaned = readCleanCode(repoRoot, rel)
      if (!cleaned) continue
      const text = cleaned.codeLines.join('\n')
      if (/\.(?:ts|tsx|js|mjs)$/i.test(low) && /@(?:Entity|Table)\b/.test(text)) {
        for (const m of text.matchAll(/((?:@[A-Za-z_][A-Za-z0-9_]*(?:\s*\([^)]*\))?\s*)+)(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_][A-Za-z0-9_]*)[^{]*\{([\s\S]*?)\n\}/g)) {
          if (!/@(?:Entity|Table)\b/.test(m[1])) continue
          const cols = [...m[3].matchAll(/@(?:PrimaryGeneratedColumn|PrimaryColumn|Column|ForeignKey|Field|Prop)\s*(?:\([^)]*\))?(?:\s*@[A-Za-z_][A-Za-z0-9_]*(?:\s*\([^)]*\))?)*\s*(?:(?:public|private|protected|readonly|declare)\s+)*([A-Za-z_][A-Za-z0-9_]*)/g)].map((c) => c[1])
          addEntity(m[2], rel, cols, { originKind: 'model' })
          for (const tn of extractDecoratorTableNames(m[1])) registerTableAlias(tn, m[2])
          for (const rm of m[3].matchAll(/@(?:ManyToOne|OneToMany|OneToOne|ManyToMany|BelongsTo|HasMany|HasOne|ForeignKey)\s*\(\s*\(\)\s*=>\s*([A-Za-z_][A-Za-z0-9_]*)/g)) {
            addRelation(m[2], rm[1], 'orm')
          }
        }
      }
      if (/\.(?:java|kt|kts)$/i.test(low) && /@(?:Entity|Table)\b/.test(text)) {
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
          addEntity(entityName, rel, cols, { originKind: 'model' })
          for (const tn of extractDecoratorTableNames(m[1])) registerTableAlias(tn, entityName)
          for (const rm of combined.matchAll(/@(?:ManyToOne|OneToMany|OneToOne|ManyToMany)(?:\s*\([^)]*\))?(?:\s*@[A-Za-z_][A-Za-z0-9_]*(?:\s*\([^)]*\))?)*\s*(?:(?:private|protected|public|val|var)\s+)+(?:[a-z_][A-Za-z0-9_]*\s*:\s*)?(?:(?:List|Set|Collection|MutableList|MutableSet)\s*<\s*)?([A-Z][A-Za-z0-9_]*)/g)) {
            addRelation(entityName, rm[1], 'jpa')
          }
        }
      }
      if (/\.(?:ts|tsx|js|mjs)$/i.test(low) && /\b(?:pgTable|mysqlTable|sqliteTable)\s*\(/.test(text)) {
        for (const m of text.matchAll(/\b(?:pgTable|mysqlTable|sqliteTable)\s*\(\s*['"]([A-Za-z0-9_]+)['"]\s*,\s*\{([\s\S]*?)\}\s*\)/g)) {
          const cols = [...m[2].matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/gm)].map((c) => c[1])
          addEntity(m[1], rel, cols, { originKind: 'table' })
          for (const rm of m[2].matchAll(/\.references\s*\(\s*\(\)\s*=>\s*([A-Za-z_][A-Za-z0-9_]*)\./g)) {
            addRelation(m[1], rm[1], 'fk')
          }
        }
      }
      if (low.endsWith('.py') && /__tablename__\s*=/.test(text)) {
        for (const m of text.matchAll(/class\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^)]*\)\s*:([\s\S]*?)(?=\nclass\s|\n[^\s]|$)/g)) {
          const tnM = /__tablename__\s*=\s*['"]([A-Za-z0-9_]+)['"]/.exec(m[2])
          if (!tnM) continue
          const cols = [
            ...[...m[2].matchAll(/^\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*[^\n=]+)?\s*=\s*(?:[A-Za-z_][A-Za-z0-9_]*\.)?(?:Column|mapped_column)\s*\(/gm)].map((c) => c[1]),
            ...[...m[2].matchAll(/^\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*Mapped\s*\[/gm)].map((c) => c[1]),
          ]
          addEntity(m[1], rel, cols, { originKind: 'model' })
          registerTableAlias(tnM[1], m[1])
          for (const rm of m[2].matchAll(/ForeignKey\s*\(\s*['"](?:[A-Za-z0-9_]+\.)?([A-Za-z0-9_]+)\.[A-Za-z0-9_]+['"]/g)) addRelation(m[1], rm[1], 'fk')
        }
      }
      if (low.endsWith('.py') && /\bmodels\.Model\b/.test(text)) {
        for (const m of text.matchAll(/class\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^)]*\bmodels\.Model\b[^)]*\)\s*:([\s\S]*?)(?=\nclass\s|\n[^\s]|$)/g)) {
          const modelName = m[1]
          const cols = [...m[2].matchAll(/^\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*models\.([A-Za-z_][A-Za-z0-9_]*(?:Field|Key))\s*\(/gm)].map((c) => `${c[1]}:${c[2]}`)
          addEntity(modelName, rel, cols, { originKind: 'model' })
          const dbTbl = /\bdb_table\s*=\s*['"]([A-Za-z0-9_]+)['"]/.exec(m[2])
          if (dbTbl) registerTableAlias(dbTbl[1], modelName)
          for (const rm of m[2].matchAll(/^\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*models\.(?:ForeignKey|OneToOneField|ManyToManyField)\s*\(\s*(?:['"]([A-Za-z0-9_.]+)['"]|([A-Z][A-Za-z0-9_]*))/gm)) {
            const target = (rm[2] || rm[3] || '').split('.').pop()
            if (target && target !== 'self') addRelation(modelName, target, rm[1])
          }
        }
      }
      if (low.endsWith('.rb') && /\bcreate_table\b|\badd_foreign_key\b/.test(text)) {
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
          addEntity(tbl, rel, cols, { originKind: 'table' })
        }
        for (const fm of text.matchAll(/\badd_foreign_key\s+["':]([A-Za-z0-9_]+)["']?\s*,\s*["':]([A-Za-z0-9_]+)["']?/g)) {
          addRelation(fm[1], fm[2], 'fk')
        }
      }
      if (low.endsWith('.go') && /gorm:"/.test(text)) {
        for (const m of text.matchAll(/type\s+([A-Za-z_][A-Za-z0-9_]*)\s+struct\s*\{([\s\S]*?)\}/g)) {
          if (!/gorm:"/.test(m[2])) continue
          const cols = [...m[2].matchAll(/^\s*([A-Z][A-Za-z0-9_]*)\s+[^\n]*gorm:"/gm)].map((c) => c[1])
          addEntity(m[1], rel, cols, { originKind: 'model' })
        }
      }
      if (low.endsWith('.rs') && /\btable!\s*\{/.test(text)) {
        for (const m of text.matchAll(/\btable!\s*\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\([^)]*\)\s*\{([\s\S]*?)\}\s*\}/g)) {
          const cols = [...m[2].matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*->/gm)].map((c) => c[1])
          addEntity(m[1], rel, cols, { originKind: 'table' })
        }
      }
    }
  }

  const finalRelations = reconcileErdEntitiesAndRelations(entities, relations, tableToEntity)
  const list = [...entities.values()]
    .map(({ name, source, fields }) => ({ name, source, fields }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const totalFields = list.reduce((sum, e) => sum + e.fields.length, 0)
  const active = list.length >= 1 && (totalFields > 0 || finalRelations.length > 0)
  return {
    active,
    reason: active ? `发现 ${list.length} 个实体、${totalFields} 个字段与 ${finalRelations.length} 条关系` : '未发现有效 Schema/SQL/ORM 实体定义',
    threshold: '>=1 entity with fields or relations',
    data: { id: 'erd', tier: 2, entities: list, relations: finalRelations },
  }
}
