/**
 * injections-data-criteria-projection.mjs —— 协作面统一状态投影与门禁抵扣核心判据故障注入验证集（I_CP_1–I_CP_6）。
 *
 * 自动被 `scripts/dev/injections-data.mjs` 发现加载；所有 `kit/skills/` 目标同步注入 `.agents/skills/`。
 */

export const INJECTIONS_CRITERIA_PROJECTION = [
  {
    id: 'I_CP_1',
    what: 'collab-render.mjs: 错置 submitted/reworked 未审态勾选为 selfChecked 或破坏纯全局阻塞 PENDING 守卫',
    file: 'kit/skills/lib/collab-render.mjs',
    alsoDropIn: ['.agents/skills/lib/collab-render.mjs'],
    from: "    return {\n      id: c.id,\n      text: c.text,\n      checkboxChecked: false,\n      reviewStatus: 'PENDING',\n      blockers: [],\n      note: sanitizeLosslessCell(c.text || '-'),\n    }",
    to: "    return {\n      id: c.id,\n      text: c.text,\n      checkboxChecked: c.selfChecked,\n      reviewStatus: 'PENDING',\n      blockers: [],\n      note: sanitizeLosslessCell(c.text || '-'),\n    }",
    expect: '[CP-C2]',
  },
  {
    id: 'I_CP_2',
    what: 'collab-sync.mjs: 跳过 refreshIssueSurface 在 changes_requested/review_passed 阶段的刷新',
    file: 'kit/skills/lib/collab-sync.mjs',
    alsoDropIn: ['.agents/skills/lib/collab-sync.mjs'],
    from: '  if (ledger?.planBootstrap === true || !backend || uniqueIssues.length === 0) {',
    to: "  if (ledger?.planBootstrap === true || !backend || uniqueIssues.length === 0 || stage === 'changes_requested' || stage === 'review_passed') {",
    expect: '[CP-C4]',
  },
  {
    id: 'I_CP_3',
    what: 'collab-sync.mjs: 绕过 refreshPrSurface 的外部/他人 PR 归属守卫 canRefreshPrBodyByOwnership',
    file: 'kit/skills/lib/collab-sync.mjs',
    alsoDropIn: ['.agents/skills/lib/collab-sync.mjs'],
    from: '    const owner = canRefreshPrBodyByOwnership({ ledger, pr: curPr, currentLogin, targetRepo })\n    if (!owner.allowed) return { ok: true, skipped: true, reason: owner.reason }',
    to: '    const owner = { allowed: true, reason: null }\n    if (!owner.allowed) return { ok: true, skipped: true, reason: owner.reason }',
    expect: '[CP-C3]',
  },
  {
    id: 'I_CP_4',
    what: 'flow-merge.mjs: 跳过合并后 PR 正文终态刷新（MERGED）',
    file: 'kit/skills/dev-flow/scripts/flow-merge.mjs',
    alsoDropIn: ['.agents/skills/dev-flow/scripts/flow-merge.mjs'],
    from: "      const prSurface = await syncCollaborationSurfaces({\n        stage: 'merged',",
    to: "      const prSurface = { ok: true, prBodyRefresh: { ok: true, skipped: true } }; if (false) await syncCollaborationSurfaces({\n        stage: 'merged',",
    expect: '[CP-C4]',
  },
  {
    id: 'I_CP_5',
    what: 'gate-receipt.mjs: 放宽 resolveMergeGateDeduction 的 dirty/headSha/inner 硬前提校验',
    file: 'kit/skills/lib/gate-receipt.mjs',
    alsoDropIn: ['.agents/skills/lib/gate-receipt.mjs'],
    from: "  if (dirty === true || !currentHead || currentHead === 'UNBORN' || isInner === true || hasExplicitCmd === true || hasTarget === true) {",
    to: "  if (false && (dirty === true || !currentHead || currentHead === 'UNBORN' || isInner === true || hasExplicitCmd === true || hasTarget === true)) {",
    expect: '[CP-C5]',
  },
  {
    id: 'I_CP_6',
    what: 'collab-sync.mjs: 非终态 1:N 总控 PRD 聚合改为 includeSelf: true 导致未合入切片误勾总控 Issue',
    file: 'kit/skills/lib/collab-sync.mjs',
    alsoDropIn: ['.agents/skills/lib/collab-sync.mjs'],
    from: "        const includeSelfOnMaster = stage === 'merged'",
    to: '        const includeSelfOnMaster = true',
    expect: '[CP-C3]',
  },
]
