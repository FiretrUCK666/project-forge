/**
 * visual/index.mjs —— 视觉子系统统一动态懒加载入口（`await import("../../lib/visual/index.mjs")`）。
 *
 * 严格零第三方依赖（仅 Node 18+ 内置模块），禁止核心热路径静态导入。
 */

export * from './brief-controller.mjs'
export {
  VISUAL_STATE_PRIORITY,
  buildVisualViewModel,
  extractCompactPlanProjection,
  renderOutOfRepoArchitectureView,
  resolveOutOfRepoVisualPath,
  resolveVisualLocale,
} from './viewmodel.mjs'
export { renderVisualViewModelHtml } from './render.mjs'
export {
  ALL_DIAGRAM_IDS,
  DEFAULT_EVIDENCE_BUDGET,
  DIAGRAM_TIERS,
  DIAGRAM_TITLES,
  DIAGRAM_TITLES_EN,
  VISUAL_EXTRACTOR_VERSION,
  extractMultiDiagramEvidence,
  extractMultiDiagramEvidenceSync,
  extractTimelineEvidence,
  extractWaterfallEvidence,
  isEvidenceTestFixturePath,
} from './evidence.mjs'
export {
  EDGE_LABEL_DENSE_THRESHOLD,
  ROLE_DEFINITIONS,
  ROLE_ICON_SYMBOLS,
  buildFeatureDependencyEdges,
  buildRoleLegend,
  classifyFeatureRole,
  compactEdgeActionLabel,
  computeImpactPropagation,
  estimateEdgePillWidth,
  placeEdgeLabels,
  renderActiveRoleSymbols,
  resolveDomainTitle,
  resolveFileDiffStatuses,
} from './semantics.mjs'
export {
  buildBriefNavLinks,
  computeChildSlicesWithWaves,
  extractPlanDocProjection,
  extractStructuredDocFields,
  isNonSubstantiveBriefText,
  selectRelevantPlanDocs,
} from './brief-extract.mjs'
export {
  MAX_ERD_ENTITY_FIELDS,
  extractErdEvidence,
  extractFileErdEvidence,
  extractSqlCreateTableBlocks,
  scanBraceBlock,
  singularizeCandidates,
  stripSqlComments,
} from './evidence-erd.mjs'
export {
  MAX_CLASS_NODES,
  RUST_NOISE_TRAITS,
  extractClassEvidence,
  extractDataflowEvidence,
  extractFileClassEvidence,
  extractFileStateMachineDefs,
  extractLifecycleEvidence,
  extractSequenceEvidence,
} from './evidence-code.mjs'
