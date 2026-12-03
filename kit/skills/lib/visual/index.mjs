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
export {
  MAX_PROTOTYPE_SRCDOC_BYTES,
  VISUAL_HTML_BUDGET_BRIEF_BYTES,
  VISUAL_HTML_BUDGET_FULL_STUDIO_BYTES,
  renderBlueprintLandingHtml,
  renderPrototypesSectionHtml,
  renderVisualViewModelHtml,
} from './render.mjs'
export {
  VISUAL_DIFF_STATES,
  clipAtSemanticBoundary,
  computeVisualLayouts,
  escapeHtml,
  escapeJsonForScript,
  escapeXml,
  layoutArchitectureDiagram,
  layoutWorkflowDiagram,
  sanitizeVisualHref,
  sanitizeVisualImgSrc,
  toSafeRelPath,
} from './layout.mjs'
export {
  LEAF_STACK_THRESHOLD,
  MAX_ERD_LAYOUT_NODES,
  MAX_TREE_LAYOUT_NODES,
  layoutClassDiagram,
  layoutErdDiagram,
  layoutSequenceDiagram,
  layoutTreeDiagram,
} from './layout-diagrams.mjs'
export {
  MAX_DATAFLOW_LAYOUT_NODES,
  QUIET_GAP_RATIO,
  TIMELINE_MAX_EVENTS,
  layoutChurnHotspotsView,
  layoutDataflowDiagram,
  layoutLifecycleDiagram,
  layoutTimelineDiagram,
  layoutWaterfallDiagram,
  selectTimelineWindow,
} from './layout-charts.mjs'
export {
  bundleSharedTrunk,
  collectPlacedEdgeLabels,
  expandVisualBounds,
  fitVisualTextToWidth,
  kahnTopoSortWithBackEdges,
  measureTextPx,
  mergeAcyclicEdgePairs,
  normalizeOrthogonalPoints,
  roundCoord,
  routeEdgesOrthogonal,
  routeOrthogonalObstacleGrid,
  roundedOrthogonalPath,
  spreadSidePorts,
  truncateVisualLabel,
  wrapVisualText,
} from './router.mjs'
export {
  STUDIO_I18N,
  buildStudioStylesCss,
  getClientI18nPayload,
  getStudioI18n,
} from './render-styles.mjs'
export {
  buildCompactViewModelPayload,
  buildSharedSvgDefsHtml,
  compactDiagramForPayload,
  computeNodeCouplingMap,
  renderArchitectureSvg,
} from './render-svg.mjs'
export { buildClientCanvasScript } from './render-client-canvas.mjs'
export { SAFE_FROM_BRIEF_RE_SRC, buildClientStudioScript } from './render-client-studio.mjs'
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
  buildFileCycleIndex,
  buildRoleLegend,
  classifyFeatureRole,
  compactEdgeActionLabel,
  computeImpactPropagation,
  estimateEdgePillWidth,
  extractModuleStem,
  formatImportEdgeLabel,
  placeEdgeLabels,
  renderActiveRoleSymbols,
  resolveArchitectureEdgeMetadata,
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
export {
  GEOMETRY_VIOLATION_CODES,
  parseOrthogonalPathPoints,
  verifyDiagramGeometry,
  verifyVisualLayoutGeometry,
} from './geometry.mjs'
