/**
 * injections-data-gate-orchestration-closure.mjs —— 切片 B（C1–C8）高风险门禁与并发编排故障注入验证表（I991-I996）。
 */

export const INJECTIONS_GATE_ORCHESTRATION_CLOSURE = [
  {
    id: 'I991',
    what: 'C1 review-empirical: 恢复 && !policy.smokeExplicitNone 导致高风险 + smoke-verify: none + 有测试命令时静默豁免故障注入',
    file: 'kit/skills/dev-review/scripts/review-empirical.mjs',
    alsoDropIn: ['.agents/skills/dev-review/scripts/review-empirical.mjs'],
    from: '  const faultRequired = !isEmptyDiff && !isLowRiskPureDoc && Boolean(policy.faultInjectionRequired) && (runtimeTouched || smokeRequired) && (!policy.smokeExplicitNone || hasTestableRuntimeChecks)',
    to: '  const faultRequired = !isEmptyDiff && !isLowRiskPureDoc && Boolean(policy.faultInjectionRequired) && (runtimeTouched || smokeRequired) && !policy.smokeExplicitNone',
    expect: '[GOC-C1]',
  },
  {
    id: 'I992',
    what: 'C1 review-locks: 恢复 evaluatePassBlockers 的 !isProfileExplicitNone 导致终审漏拦高风险故障注入',
    file: 'kit/skills/dev-review/scripts/review-locks.mjs',
    alsoDropIn: ['.agents/skills/dev-review/scripts/review-locks.mjs'],
    from: "    && (!isProfileExplicitNone(profile, 'smoke-verify') || hasRealTestCommandsInProfile(profile))",
    to: "    && !isProfileExplicitNone(profile, 'smoke-verify')",
    expect: '[GOC-C1]',
  },
  {
    id: 'I993',
    what: 'C3 concurrency-radar: 关闭兄弟 worktree 脏文件探测导致未声明 writeScope 并行改动重叠假阴性',
    file: 'kit/skills/lib/concurrency-radar.mjs',
    alsoDropIn: ['.agents/skills/lib/concurrency-radar.mjs'],
    from: '    const sibChangedFiles = sibExists ? collectWorktreeChangedFilesSync(sibAbs, ldg.baseSha ?? null) : []',
    to: '    const sibChangedFiles = []',
    expect: '[GOC-C3]',
  },
  {
    id: 'I994',
    what: 'C4 cli: emitBlockedOutput 跳过 --json 输出导致编排器 stdout 为空',
    file: 'kit/skills/lib/cli.mjs',
    alsoDropIn: ['.agents/skills/lib/cli.mjs'],
    from: '  if (opts?.json) {\n    const payload = steps.length > 0 ? withNextSteps(basePayload, steps, { repoRoot }) : basePayload',
    to: '  if (false && opts?.json) {\n    const payload = steps.length > 0 ? withNextSteps(basePayload, steps, { repoRoot }) : basePayload',
    expect: '[GOC-C4]',
  },
  {
    id: 'I995',
    what: 'C6 credential-scan: 移除 PEM_END_RE 护栏导致单测内真实完整多行 PEM 私钥被误豁免',
    file: 'kit/skills/lib/credential-scan.mjs',
    alsoDropIn: ['.agents/skills/lib/credential-scan.mjs'],
    from: '  if (PEM_END_RE.test(contentText)) return false',
    to: '  if (false && PEM_END_RE.test(contentText)) return false',
    expect: '[GOC-C6]',
  },
  {
    id: 'I996',
    what: 'C6 doc-frontmatter: stripDocFrontmatter 退化为危险 /m 正则误删正文水平线',
    file: 'kit/skills/lib/doc-frontmatter.mjs',
    alsoDropIn: ['.agents/skills/lib/doc-frontmatter.mjs'],
    from: 'export function stripDocFrontmatter(text) {\n  const norm = String(text ?? \'\').replace(/\\r\\n/g, \'\\n\')\n  const fm = parseDocFrontmatter(norm)\n  return fm.hasFrontmatter ? String(fm.body ?? \'\').replace(/^\\n+/, \'\') : norm\n}',
    to: 'export function stripDocFrontmatter(text) {\n  return String(text ?? \'\').replace(/\\r\\n/g, \'\\n\').replace(/^---\\n[\\s\\S]*?\\n---\\n*/gm, \'\')\n}',
    expect: '[GOC-C6]',
  },
]
