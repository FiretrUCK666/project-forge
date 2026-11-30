/**
 * injections-data-ownership-concurrency-rust.mjs —— Slice E11 故障注入复验数据表（I1321..I1330）。
 *
 * 覆盖 C1..C8 核心门禁与 edit.agents-oversized-growth 棘轮；所有涉及 `kit/` 的注入项均配 `alsoDropIn`
 * 指向 `.agents/skills/...` 双路径镜像，确保注入严格命中。
 */

export const INJECTIONS_OWNERSHIP_CONCURRENCY_RUST = [
  {
    id: 'I1321',
    what: 'C1 tool-owned.mjs: 将 oversize 退回绑定 totalOversize 导致存量手写超 30KB 误阻断',
    file: 'kit/skills/lib/tool-owned.mjs',
    alsoDropIn: ['.agents/skills/lib/tool-owned.mjs'],
    from: '    oversize: managedOversize,',
    to: '    oversize: totalOversize,',
    expect: '[E11-C1]',
  },
  {
    id: 'I1322',
    what: 'C2 review-helpers.mjs: 关闭 summarizeReviewResults 的 handoffBrief 组装',
    file: 'scripts/lib/review-helpers.mjs',
    from: '  const handoffBrief = buildReviewHandoffBrief(facts, results, opts)',
    to: '  const handoffBrief = null',
    expect: '[E11-C2]',
  },
  {
    id: 'I1323',
    what: 'C3 flow-next.mjs: 关闭 idle 态自然节点治理信号挂载',
    file: 'kit/skills/dev-flow/scripts/flow-next.mjs',
    alsoDropIn: ['.agents/skills/dev-flow/scripts/flow-next.mjs'],
    from: "  if (out.phase === 'idle') {",
    to: "  if (false && out.phase === 'idle') {",
    expect: '[E11-C3]',
  },
  {
    id: 'I1324',
    what: 'C4 flow-start-helpers.mjs: 关闭 admitStartTaskLocked 锁内同分支冲突拦截',
    file: 'kit/skills/dev-flow/scripts/flow-start-helpers.mjs',
    alsoDropIn: ['.agents/skills/dev-flow/scripts/flow-start-helpers.mjs'],
    from: '    if (!skipBranchConflictCheck && branch) {',
    to: '    if (false && !skipBranchConflictCheck && branch) {',
    expect: '[E11-C4]',
  },
  {
    id: 'I1325',
    what: 'C5 review-locks.mjs: 关闭任意轮次（含 Round 1）同 HEAD 重复记账拦截',
    file: 'kit/skills/dev-review/scripts/review-locks.mjs',
    alsoDropIn: ['.agents/skills/dev-review/scripts/review-locks.mjs'],
    from: '  if (validHead && Array.isArray(prevRounds)) {',
    to: '  if (false && validHead && Array.isArray(prevRounds)) {',
    expect: '[E11-C5]',
  },
  {
    id: 'I1326',
    what: 'C6 survey-ecosystem.mjs: 关闭根 workspace 覆盖 member crate 的跳过分支导致报告爆炸',
    file: 'scripts/lib/survey-ecosystem.mjs',
    from: '    if (coveredByRootWorkspace) continue',
    to: '    if (false && coveredByRootWorkspace) continue',
    expect: '[E11-C6]',
  },
  {
    id: 'I1327',
    what: 'C7 static-gates-lexer.mjs: 关闭 Rust 末尾 #[cfg(test)] 行数扣减导致 god-file 误报',
    file: 'kit/skills/lib/static-gates-lexer.mjs',
    alsoDropIn: ['.agents/skills/lib/static-gates-lexer.mjs'],
    from: "  if (/\\.rs$/i.test(String(fileRel ?? ''))) return countRustProductionLines(text)",
    to: "  if (false && /\\.rs$/i.test(String(fileRel ?? ''))) return countRustProductionLines(text)",
    expect: '[E11-C7]',
  },
  {
    id: 'I1328',
    what: 'C7 govern-checks-hygiene.mjs: 恢复 buildMockHelperLineMask 单行箭头函数提前置位多标瑕疵',
    file: 'kit/skills/dev-govern/scripts/govern-checks-hygiene.mjs',
    alsoDropIn: ['.agents/skills/dev-govern/scripts/govern-checks-hygiene.mjs'],
    from: "      if (j > i && !seenOpen && !cur.includes('{')) {",
    to: "      if (false && j > i && !seenOpen && !cur.includes('{')) {",
    expect: '[E11-C7]',
  },
  {
    id: 'I1329',
    what: 'C8 flow-lifecycle.mjs: 关闭沙箱纯文档 verify --inner 的 inner-low-risk-doc 分流',
    file: 'kit/skills/dev-flow/scripts/flow-lifecycle.mjs',
    alsoDropIn: ['.agents/skills/dev-flow/scripts/flow-lifecycle.mjs'],
    from: "    if (preRunSnap.policy?.riskTier === 'low') {",
    to: "    if (false && preRunSnap.policy?.riskTier === 'low') {",
    expect: '[E11-C8]',
  },
  {
    id: 'I1330',
    what: 'C1 edit-gate.mjs: 关闭根 AGENTS.md 超 30KB 只减不增棘轮 edit.agents-oversized-growth',
    file: 'kit/skills/dev-edit/scripts/edit-gate.mjs',
    alsoDropIn: ['.agents/skills/dev-edit/scripts/edit-gate.mjs'],
    from: '            if (growth.grew && !withinExplicitMax) {',
    to: '            if (false && growth.grew && !withinExplicitMax) {',
    expect: '[E11-C1]',
  },
]
