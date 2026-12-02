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
