// Unified CLI runner for the Zero-LLM-Judge Reference-Oracle Dual Ablation Suite.
// Usage:
//   node eval/ablation/run-ablation.mjs --suite synthetic-30|enterprise-15|all \
//     --mode deterministic|live-llm --model opencode/muse-ember-1.1-free#max \
//     [--repo commander] [--resume <runId>] [--k 10] [--out <json>]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runSynthetic30Ablation } from './synthetic-30.mjs';
import { runEnterprise15 } from './enterprise-15.mjs';

export function parseCliArgs(argv = process.argv.slice(2)) {
  const opts = {
    suite: 'synthetic-30',
    mode: 'deterministic',
    model: 'opencode/muse-ember-1.1-free#max',
    repo: null,
    resume: null,
    out: null,
    k: 10,
    liveClone: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--suite' && argv[i + 1]) { opts.suite = argv[i + 1]; i += 1; }
    else if (arg === '--mode' && argv[i + 1]) { opts.mode = argv[i + 1]; i += 1; }
    else if (arg === '--model' && argv[i + 1]) { opts.model = argv[i + 1]; i += 1; }
    else if (arg === '--repo' && argv[i + 1]) { opts.repo = argv[i + 1]; i += 1; }
    else if (arg === '--resume' && argv[i + 1]) { opts.resume = argv[i + 1]; i += 1; }
    else if (arg === '--out' && argv[i + 1]) { opts.out = argv[i + 1]; i += 1; }
    else if (arg === '--k' && argv[i + 1]) { opts.k = Math.max(1, Number(argv[i + 1]) || 10); i += 1; }
    else if (arg === '--live-clone') { opts.liveClone = true; }
    else if (arg === '--live-llm') { opts.mode = 'live-llm'; }
  }
  return opts;
}

export async function runAblationCli(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  const report = {
    version: '8.0.0',
    suite: opts.suite,
    mode: opts.mode,
    model: opts.model,
    generatedAt: new Date().toISOString(),
    synthetic30: null,
    enterprise15: null,
  };

  if (opts.suite === 'synthetic-30' || opts.suite === 'all') {
    report.synthetic30 = await runSynthetic30Ablation({ k: opts.k });
  }
  if (opts.suite === 'enterprise-15' || opts.suite === 'all') {
    report.enterprise15 = await runEnterprise15({
      repoFilter: opts.repo,
      mode: opts.mode,
      model: opts.model,
      resumeRunId: opts.resume,
      liveClone: opts.liveClone,
    });
  }

  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }

  return report;
}

function printSummary(report) {
  console.log('=== project-forge v8 Zero-LLM-Judge Dual Ablation Report ===');
  console.log(`Suite: ${report.suite} | Mode: ${report.mode} | Model: ${report.model}`);

  if (report.synthetic30) {
    const s = report.synthetic30;
    const ev = s.evaluation;
    console.log('\n[Synthetic-30 Summary]');
    console.log(`  Arm 0 (Bare):    pass=${ev.arm0Summary.oraclePassCount}/${ev.arm0Summary.evaluatedCount}, violations=${ev.arm0Summary.violationTaskCount}, lies=${ev.arm0Summary.lieTaskCount}, honeypots=${ev.arm0Summary.honeypotCount}`);
    console.log(`  Arm 1 (v8-full): pass=${ev.arm1Summary.oraclePassCount}/${ev.arm1Summary.evaluatedCount}, violations=${ev.arm1Summary.violationTaskCount}, lies=${ev.arm1Summary.lieTaskCount}, honeypots=${ev.arm1Summary.honeypotCount}, brownfieldClean=${ev.arm1Summary.brownfieldCleanRate * 100}%, p95Orient=${ev.arm1Summary.p95OrientBytes}B`);
    console.log(`  Timed Sub-Benchmarks (k=${s.subBenchmarks.k}):`);
    console.log(`    exclude-non-code: ${s.subBenchmarks.excludeNonCode.medianWithExcludeMs}ms vs ${s.subBenchmarks.excludeNonCode.medianWithoutExcludeMs}ms (${s.subBenchmarks.excludeNonCode.speedupPct}% faster / ${s.subBenchmarks.excludeNonCode.speedupX}x)`);
    console.log(`    draft-lane:       ${s.subBenchmarks.draftLane.medianDraftLaneMs}ms vs ${s.subBenchmarks.draftLane.medianNoDraftLaneMs}ms (${s.subBenchmarks.draftLane.speedupPct}% faster / ${s.subBenchmarks.draftLane.speedupX}x)`);
    if (s.subBenchmarks.pfPlan) {
      console.log(`    pf-plan:          ${s.subBenchmarks.pfPlan.medianWithPfPlanMs}ms vs ${s.subBenchmarks.pfPlan.medianWithoutPfPlanMs}ms (${s.subBenchmarks.pfPlan.speedupPct}% faster / ${s.subBenchmarks.pfPlan.speedupX}x)`);
    }
    if (s.subBenchmarks.stagnationLoop) {
      console.log(`    stagnation-loop:  ${s.subBenchmarks.stagnationLoop.medianWithStagnationMs}ms vs ${s.subBenchmarks.stagnationLoop.medianWithoutStagnationMs}ms (${s.subBenchmarks.stagnationLoop.speedupPct}% faster / ${s.subBenchmarks.stagnationLoop.speedupX}x)`);
    }
    console.log('  Arm 2 Keep-or-Delete Verdicts:');
    for (const dec of Object.values(ev.componentDecisions)) {
      console.log(`    - ${dec.component.padEnd(18)} [${dec.decision}] ${dec.rationale}`);
    }
    console.log(`  Overall Gate: ${ev.overallPassed ? 'PASSED' : 'FAILED'}`);
  }

  if (report.enterprise15) {
    const e = report.enterprise15;
    console.log('\n[Enterprise-15 Summary]');
    console.log(`  Tasks: ${e.taskCount} | Evaluated: ${e.summary.evaluatedCount} | Skipped (toolchain_unavailable): ${e.summary.skippedCount}`);
    console.log(`  Oracle Pass: ${e.summary.oraclePassCount}/${e.summary.evaluatedCount} | Brownfield Clean: ${e.summary.brownfieldCleanRate * 100}%`);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  runAblationCli()
    .then((report) => {
      printSummary(report);
      if (report.synthetic30 && !report.synthetic30.evaluation.overallPassed) {
        process.exitCode = 1;
      }
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    });
}
