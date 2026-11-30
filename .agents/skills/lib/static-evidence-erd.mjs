/**
 * static-evidence-erd.mjs —— 多生态 Schema / SQL / ORM 数据实体（ERD）静态证据聚合与对账引擎。
 *
 * 复用 `static-evidence-extractors.mjs` 单文件纯抽取器与 v3 `evidenceCache`，
 * 支持 Prisma、SQL DDL、TypeORM、Java/Kotlin JPA `@Entity`、Drizzle、
 * Python SQLAlchemy / Django `models.Model`、Ruby ActiveRecord（`schema.rb`）、Go GORM 与 Rust Diesel。
 */

import { join } from 'node:path'

import { readTextSafe } from './git.mjs'
import { MAX_ANALYZE_FILE_BYTES } from './static-analyzer.mjs'
import { extractFileErdEvidence } from './static-evidence-extractors.mjs'
import { isTestOrFixtureFile } from './static-gates-comment-hygiene.mjs'
import { isNonRuntimeArtifactPath } from './tool-owned.mjs'

export const MAX_ERD_ENTITY_FIELDS = 48

const ERD_EXT_RE = /\.(?:prisma|sql|ts|tsx|js|mjs|py|go|rs|java|kt|kts|rb)$/i
const ERD_TIER0_RE = /(?:^|\/)(?:schema\.prisma|schema\.rb)$|(?:^|\/)(?:migrations?|schema|schemas|models?|entities|db)\//i
const ERD_MIGRATION_DIR_RE = /(?:^|\/)migrations?\//i
const ERD_TIER2_RE = /(?:^|\/)(?:deploy|docker|infra|helm|k8s|charts|initdb)\//i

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

function fieldKeyLower(field) {
  const s = String(field ?? '').trim()
  if (!s) return ''
  const colon = s.indexOf(':')
  return (colon >= 0 ? s.slice(0, colon) : s).trim().toLowerCase()
}

function appendUniqueField(ent, rawField) {
  const f = String(rawField ?? '').trim()
  const key = fieldKeyLower(f)
  if (!key) return
  if (ent.fieldKeys.has(key)) return
  ent.fieldKeys.add(key)
  ent.fields.push(f)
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

/**
 * 聚合仓库 ERD 实体与关系（向后兼容 2 参调用，第 3 参可选传 `{ evidenceCache }` 实现热渲染零读盘）。
 */
export function extractErdEvidence(repoRoot, repoFiles, { evidenceCache = null } = {}) {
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
    if (!entities.has(clean)) {
      entities.set(clean, { name: clean, source, sourceTier, fields: [], fieldKeys: new Set(), originKind })
    }
    const ent = entities.get(clean)
    if (ent.sourceTier <= 1 && sourceTier === 2) return ent
    if (sourceTier < ent.sourceTier) {
      ent.source = source
      ent.sourceTier = sourceTier
    }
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
    if (!ERD_EXT_RE.test(rel)) continue
    if (isNonRuntimeArtifactPath(rel) || isTestOrFixtureFile(rel)) continue

    let extracted
    if (evidenceCache && Object.prototype.hasOwnProperty.call(evidenceCache, rel)) {
      extracted = evidenceCache[rel]?.erd ?? null
    } else {
      const raw = readTextSafe(join(repoRoot, rel), MAX_ANALYZE_FILE_BYTES)
      extracted = raw ? extractFileErdEvidence(rel, raw) : null
    }
    if (!extracted) continue

    const sourceTier = erdSourcePriorityTier(rel)
    for (const [tbl, entName] of extracted.tableAliases ?? []) {
      registerTableAlias(tbl, entName)
    }
    for (const ent of extracted.entities ?? []) {
      addEntity(ent.name, rel, ent.fields ?? [], { originKind: ent.originKind || 'table', sourceTier })
    }
    for (const r of extracted.relations ?? []) {
      addRelation(r.from, r.to, r.label)
    }
  }

  const finalRelations = reconcileErdEntitiesAndRelations(entities, relations, tableToEntity)
  const list = [...entities.values()]
    .map(({ name, source, fields }) => ({
      name,
      source,
      fields: fields.slice(0, MAX_ERD_ENTITY_FIELDS),
      totalFieldCount: fields.length,
    }))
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
