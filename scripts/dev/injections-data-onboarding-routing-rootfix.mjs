/**
 * injections-data-onboarding-routing-rootfix.mjs —— E10B 六类核心门禁故障注入复验数据表（I1311-I1316，与 E10A I1301-I1306 错开）。
 */

export const INJECTIONS_ONBOARDING_ROUTING_ROOTFIX = [
  {
    id: 'I1311',
    what: 'C2 review.mjs: 关闭 agents.missing-intent-routing 路由完整性门禁',
    file: 'scripts/review.mjs',
    from: "    if (kitPresentForRouting && !decisions.has('no-kit') && !hasIntentRoutingEntry(agentsText)) {",
    to: "    if (false && kitPresentForRouting && !decisions.has('no-kit') && !hasIntentRoutingEntry(agentsText)) {",
    expect: '[E10B-C2]',
  },
  {
    id: 'I1312',
    what: 'C3 handoff.mjs: 破坏 64KB 流式扫描大文件标记检出',
    file: 'scripts/handoff.mjs',
    from: '      else if (size <= streamScanMaxBytes) largeFiles.push({ rel, full, size })',
    to: '      else if (false && size <= streamScanMaxBytes) largeFiles.push({ rel, full, size })',
    expect: '[E10B-C3]',
  },
  {
    id: 'I1313',
    what: 'C6 evidence-substance.mjs: 放宽 diffTouchesTddStructuralContract 使篡改 arch-rules 落入 low',
    file: 'kit/skills/lib/evidence-substance.mjs',
    alsoDropIn: ['.agents/skills/lib/evidence-substance.mjs'],
    from: '  return changedLines.some((l) => TDD_STRUCTURAL_CONTRACT_RE.test(l.slice(1)))',
    to: '  return false',
    expect: '[E10B-C6]',
  },
  {
    id: 'I1314',
    what: 'C8 review-empirical-state.mjs: 关闭环境缺失跳过 escalateToBackend 拦截导致误建高优单',
    file: 'kit/skills/dev-review/scripts/review-empirical-state.mjs',
    alsoDropIn: ['.agents/skills/dev-review/scripts/review-empirical-state.mjs'],
    from: '  } else if (envFailure) {\n    escalation = { ok: true, skipped: true, reason: envFailure.kind }',
    to: '  } else if (false && envFailure) {\n    escalation = { ok: true, skipped: true, reason: envFailure.kind }',
    expect: '[E10B-C8]',
  },
  {
    id: 'I1315',
    what: 'C10 doc-frontmatter.mjs: 恢复纯文件名正则兜底导致存量 YYMMDD-*-spec.md 误判受管',
    file: 'kit/skills/lib/doc-frontmatter.mjs',
    alsoDropIn: ['.agents/skills/lib/doc-frontmatter.mjs'],
    from: '  if (/<!--\\s*(?:project-forge:|section:)/i.test(normText)) return true\n  return false',
    to: '  if (/<!--\\s*(?:project-forge:|section:)/i.test(normText)) return true\n  if (/^\\d{6}-.*-(?:prd|spec|todo)\\.md$/i.test(normRel.split("/").pop() ?? "")) return true\n  return false',
    expect: '[E10B-C10]',
  },
  {
    id: 'I1316',
    what: 'C11 plan-index.mjs: 退回硬编码 docs/TDD.md 破坏 tdd-authority 单源收敛',
    file: 'kit/skills/lib/plan-index.mjs',
    alsoDropIn: ['.agents/skills/lib/plan-index.mjs'],
    from: '      const tddRel = resolveAuthoritativeTddPath(r.dir)',
    to: "      const tddRel = 'docs/TDD.md'",
    expect: '[E10B-C11]',
  },
]
