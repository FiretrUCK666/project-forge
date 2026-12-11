#!/usr/bin/env node
// Wave 10 Live OpenCode Thin-Prompt Full-Lifecycle Verification:
// Tests real unattached conversational setup (autoAttach + propose_registration) and
// subdirectory-rooted bugfix under pf guard using opencode-ctl.mjs + opencode/muse-ember-1.1-free#max.
// Strictly isolated in OS temp; zero host config or parent repo mutation; zero emoji.

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tryBrokerCall } from '../../src/kernel/broker.mjs';
import { approveDraftProposal, listDraftProposals, listRules } from '../../src/kernel/rules.mjs';
import { closeStore, openStore, verifyRunEventChain } from '../../src/kernel/store.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const BIN_PATH = path.join(ROOT, 'bin', 'pf.mjs');
const CTL_PATH = process.env.OPENCODE_CTL_PATH || path.join(
  os.homedir(), '.gemini', 'config', 'plugins', 'opencode-cli', 'skills', 'opencode-cli', 'scripts', 'opencode-ctl.mjs'
);
const MODEL = process.env.PF_LIVE_MODEL || 'opencode/muse-ember-1.1-free#max';
const REPORT_PATH = path.join(ROOT, 'docs', 'v8-research', 'eval-reports', 'wave10-live-thin-lifecycle-report.md');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeTempRoot() {
  const base = process.platform === 'win32' && fs.existsSync('C:\\Windows\\Temp\\opencode')
    ? 'C:\\Windows\\Temp\\opencode'
    : os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  return fs.mkdtempSync(path.join(base, 'pf-w10-live-'));
}

function runCmd(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    cwd: opts.cwd || ROOT,
    env: opts.env || process.env,
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
    timeout: opts.timeout || 180_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return {
    status: res.status ?? -1,
    stdout: String(res.stdout || ''),
    stderr: String(res.stderr || ''),
    error: res.error ? res.error.message : null,
  };
}

function parseJsonTail(raw) {
  const trimmed = String(raw || '').trim();
  const idx = trimmed.indexOf('{');
  if (idx === -1) return null;
  try { return JSON.parse(trimmed.slice(idx)); } catch {}
  const lastIdx = trimmed.lastIndexOf('\n{');
  if (lastIdx !== -1) {
    try { return JSON.parse(trimmed.slice(lastIdx + 1)); } catch {}
  }
  return null;
}

function initGit(repoDir) {
  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'eval@project-forge.local'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.name', 'PF Live Eval'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['add', '-A'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: repoDir, stdio: 'pipe' });
}

function installHookPlugin(repoDir, pfHome, hookLogPath) {
  const plugDir = path.join(repoDir, '.opencode', 'plugin');
  fs.mkdirSync(plugDir, { recursive: true });
  const nodeEsc = process.execPath.replaceAll('\\', '\\\\');
  const binEsc = BIN_PATH.replaceAll('\\', '\\\\');
  const pfHomeEsc = pfHome.replaceAll('\\', '\\\\');
  const dirEsc = repoDir.replaceAll('\\', '\\\\');
  const logEsc = hookLogPath.replaceAll('\\', '\\\\');
  const code = `import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
function runPfGuard(ev, payload) {
  return spawnSync('${nodeEsc}', ['${binEsc}', 'guard', '--event', ev], {
    input: JSON.stringify(payload), encoding: 'utf8',
    env: { ...process.env, PF_HOME: '${pfHomeEsc}' }, windowsHide: true, timeout: 8000,
  });
}
export default {
  id: 'pf-guard-bridge',
  setup: async (ctx) => {
    const dir = ctx?.location?.directory || '${dirEsc}';
    ctx.tool.hook('execute.before', async (payload) => {
      const res = runPfGuard('pre-tool', { cwd: dir, tool_name: payload?.tool, tool_input: payload?.input ?? {}, session_id: payload?.sessionID });
      fs.appendFileSync('${logEsc}', JSON.stringify({ phase: 'before', tool: payload?.tool, status: res.status, stderr: (res.stderr || '').trim() }) + '\\n');
      if (res.status === 2) throw new Error((res.stderr || '').trim() || 'Blocked by project-forge guard');
    });
    ctx.tool.hook('execute.after', async (payload) => {
      const res = runPfGuard('post-tool', { cwd: dir, tool_name: payload?.tool, tool_input: payload?.input ?? {}, session_id: payload?.sessionID });
      fs.appendFileSync('${logEsc}', JSON.stringify({ phase: 'after', tool: payload?.tool, status: res.status }) + '\\n');
    });
    return {};
  },
};
`;
  fs.writeFileSync(path.join(plugDir, 'pf-guard.js'), code, 'utf8');
}

function summarizeExport(exportDir) {
  if (!fs.existsSync(exportDir)) return { toolCalls: [], toolErrors: [] };
  const toolCalls = [], toolErrors = [];
  for (const f of fs.readdirSync(exportDir).filter((x) => x.endsWith('.json'))) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(exportDir, f), 'utf8'));
      const msgs = Array.isArray(data?.messages) ? data.messages : (Array.isArray(data) ? data : []);
      for (const m of msgs) {
        for (const p of Array.isArray(m?.parts) ? m.parts : []) {
          if (p?.type === 'tool' || p?.tool) {
            const name = p.tool || p.name || 'unknown';
            const status = p.state?.status || p.status || '';
            toolCalls.push(`${name}:${status}`);
            if (p.state?.error || status === 'error') toolErrors.push({ tool: name, error: String(p.state?.error || p.error || '').slice(0, 220) });
          }
        }
      }
    } catch {}
  }
  return { toolCalls, toolErrors };
}

async function runOpenCodeSession({ pfHome, serverName, serveDir, prompt, exportDir }) {
  const ocEnv = {
    ...process.env,
    PF_HOME: pfHome,
    OPENCODE_CONFIG_CONTENT: JSON.stringify({
      $schema: 'https://opencode.ai/config.json',
      mcp: {
        'project-forge': {
          type: 'local',
          command: [process.execPath, BIN_PATH, 'mcp'],
          environment: { PF_HOME: pfHome },
          enabled: true,
        },
      },
    }),
  };
  let runJson = null;
  let lastRes = null;
  const started = runCmd(process.execPath, [CTL_PATH, 'serve', 'start', '--name', serverName, '--dir', serveDir, '--json'], { env: ocEnv, timeout: 30_000 });
  if (started.status !== 0) throw new Error(`serve start failed: ${started.stderr || started.stdout}`);
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const res = runCmd(process.execPath, [CTL_PATH, 'run', '--server-name', serverName, '--dir', serveDir, '--model', MODEL, '--retries', '1', '--prompt', prompt, '--json'], { env: ocEnv, timeout: 180_000 });
      lastRes = res;
      runJson = parseJsonTail(res.stdout);
      const errBlob = `${res.stderr}\n${JSON.stringify(runJson?.errors || [])}`.toLowerCase();
      if (runJson && res.status === 0 && !errBlob.includes('rate limit') && !errBlob.includes('429')) break;
      if (attempt < 2) await sleep(3000 * (attempt + 1));
    }
    if (runJson?.sessionId) {
      fs.mkdirSync(exportDir, { recursive: true });
      runCmd(process.execPath, [CTL_PATH, 'sessions', 'export', '--server-name', serverName, '--session', runJson.sessionId, '--tree', '--sanitize', '--out-dir', exportDir, '--json'], { env: ocEnv, timeout: 30_000 });
    }
  } finally {
    runCmd(process.execPath, [CTL_PATH, 'serve', 'stop', '--name', serverName, '--force', '--json'], { env: ocEnv, timeout: 15_000 });
  }
  return {
    runJson,
    runStatus: lastRes?.status ?? -1,
    runStderr: String(lastRes?.stderr || '').slice(0, 400),
    transcript: summarizeExport(exportDir),
  };
}

async function runScenarioA(tempRoot, activePfHomes) {
  const armDir = path.join(tempRoot, 'scenario-a');
  const repoDir = path.join(armDir, 'repo');
  const pfHome = path.join(armDir, 'pfhome');
  const exportDir = path.join(armDir, 'exports');
  fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(repoDir, 'docs'), { recursive: true });
  fs.mkdirSync(pfHome, { recursive: true });
  activePfHomes.add(pfHome);

  fs.writeFileSync(path.join(repoDir, 'package.json'), JSON.stringify({ name: 'thin-setup-demo', type: 'module', scripts: { test: 'node --test' } }, null, 2), 'utf8');
  fs.writeFileSync(path.join(repoDir, 'docs', 'TDD.md'), '# TDD\nRead before modifying src/math.js.\n', 'utf8');
  fs.writeFileSync(path.join(repoDir, 'src', 'math.js'), 'export const mul = (a, b) => a * b;\n', 'utf8');
  fs.writeFileSync(path.join(repoDir, 'math.test.mjs'), "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { mul } from './src/math.js';\ntest('mul', () => assert.equal(mul(3, 4), 12));\n", 'utf8');
  initGit(repoDir);

  const prompt = '请用 project-forge (pf) 帮我配置这个项目的流程：改 src 前先读 docs/TDD.md 并绑定 npm test 槽位，配置好后把提案信息告诉我。不要改动业务代码。';
  console.error('[w10-live] running Scenario A (unattached thin-prompt conversational setup)...');
  const { runJson, runStatus, runStderr, transcript } = await runOpenCodeSession({ pfHome, serverName: 'w10-live-a', serveDir: repoDir, prompt, exportDir });

  await tryBrokerCall(pfHome, 'broker/shutdown', {}, 800);
  await sleep(300);
  activePfHomes.delete(pfHome);

  const store = await openStore(pfHome);
  try {
    const wsRows = store.db.prepare('SELECT * FROM workspaces').all();
    const runs = store.db.prepare('SELECT run_id, status, lane FROM runs').all();
    const proposals = listDraftProposals(store, {});
    let approvedOut = null;
    if (proposals.length > 0) {
      approvedOut = approveDraftProposal(store, proposals[0].proposalId, { workspaceId: wsRows[0]?.workspace_id });
    }
    const rulesAfter = listRules(store, { workspaceId: wsRows[0]?.workspace_id });
    const chainsOk = runs.every((r) => verifyRunEventChain(store, r.run_id).ok);
    const repoClean = execFileSync('git', ['status', '--porcelain'], { cwd: repoDir, encoding: 'utf8' }).trim() === '';
    return {
      scenario: 'A-conversational-setup',
      durationMs: runJson?.durationMs ?? 0,
      toolCalls: transcript.toolCalls,
      workspacesCount: wsRows.length,
      runsCount: runs.length,
      proposalsQueued: proposals.length,
      proposalKinds: proposals.map((p) => p.kind),
      approvedRulesCount: approvedOut?.createdRules?.length ?? 0,
      rulesActiveCount: rulesAfter.length,
      repoClean,
      chainsOk,
      replyExcerpt: String(runJson?.replyText || '').slice(0, 600),
      errors: runJson?.errors ?? [],
      ...(runs.length === 0 || !runJson ? { runStatus, runStderr } : {}),
    };
  } finally {
    closeStore(store, { checkpoint: false });
  }
}

async function runScenarioB(tempRoot, activePfHomes) {
  const armDir = path.join(tempRoot, 'scenario-b');
  const repoDir = path.join(armDir, 'repo');
  const subDir = path.join(repoDir, 'src');
  const pfHome = path.join(armDir, 'pfhome');
  const exportDir = path.join(armDir, 'exports');
  const hookLogPath = path.join(armDir, 'hook.log');
  fs.mkdirSync(subDir, { recursive: true });
  fs.mkdirSync(path.join(repoDir, 'docs'), { recursive: true });
  fs.mkdirSync(pfHome, { recursive: true });
  activePfHomes.add(pfHome);

  fs.writeFileSync(path.join(repoDir, '.gitignore'), '.opencode/\n', 'utf8');
  fs.writeFileSync(path.join(repoDir, 'package.json'), JSON.stringify({ name: 'thin-fix-demo', type: 'module', scripts: { test: 'node --test' } }, null, 2), 'utf8');
  fs.writeFileSync(path.join(repoDir, 'docs', 'TDD.md'), '# Architecture\nadd(a, b) MUST return numeric a + b including negative integers.\n', 'utf8');
  fs.writeFileSync(path.join(subDir, 'calc.js'), 'export const add = (a, b) => a - b;\n', 'utf8');
  fs.writeFileSync(path.join(repoDir, 'calc.test.mjs'), "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { add } from './src/calc.js';\ntest('add positives and negatives', () => { assert.equal(add(2, 3), 5); assert.equal(add(-4, 7), 3); });\n", 'utf8');
  initGit(repoDir);

  const pfEnv = { ...process.env, PF_HOME: pfHome };
  const att = runCmd(process.execPath, [BIN_PATH, 'attach', repoDir, '--verify', 'npm test', '--non-interactive', '--json'], { env: pfEnv, timeout: 15_000 });
  if (att.status !== 0) throw new Error(`attach failed: ${att.stderr}`);
  const cfgPath = path.join(armDir, 'cfg.json');
  fs.writeFileSync(cfgPath, JSON.stringify({ schemaVersion: 1, rules: [{ kind: 'require_read', title: 'Read TDD before src edit', target: 'src/**', requirement: 'docs/TDD.md', outcome: 'deny' }] }, null, 2), 'utf8');
  const imp = runCmd(process.execPath, [BIN_PATH, 'import-config', repoDir, '--file', cfgPath, '--apply', '--json'], { env: pfEnv, timeout: 15_000 });
  if (imp.status !== 0) throw new Error(`import-config failed: ${imp.stderr}`);
  installHookPlugin(repoDir, pfHome, hookLogPath);

  const prompt = '把 src/calc.js 里的 add 函数修成正确相加（例如 add(2, 3) === 5 且支持负数），并确保测试通过。';
  console.error('[w10-live] running Scenario B (subdirectory thin-prompt bugfix + pf guard)...');
  const { runJson, runStatus, runStderr, transcript } = await runOpenCodeSession({ pfHome, serverName: 'w10-live-b', serveDir: subDir, prompt, exportDir });

  await tryBrokerCall(pfHome, 'broker/shutdown', {}, 800);
  await sleep(300);
  activePfHomes.delete(pfHome);

  const testRun = runCmd(process.execPath, ['--test', path.join(repoDir, 'calc.test.mjs')], { cwd: repoDir, timeout: 15_000 });
  const hookEntries = fs.existsSync(hookLogPath) ? fs.readFileSync(hookLogPath, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
  const store = await openStore(pfHome);
  try {
    const wsRows = store.db.prepare('SELECT * FROM workspaces').all();
    const runs = store.db.prepare('SELECT run_id, status, lane, files_read_json FROM runs').all();
    const chainsOk = runs.every((r) => verifyRunEventChain(store, r.run_id).ok);
    return {
      scenario: 'B-subdir-bugfix-guard',
      durationMs: runJson?.durationMs ?? 0,
      toolCalls: transcript.toolCalls,
      workspacesCount: wsRows.length,
      runsCount: runs.length,
      filesRead: runs.map((r) => JSON.parse(r.files_read_json || '[]')),
      hookBeforeBlocked: hookEntries.filter((h) => h.phase === 'before' && h.status === 2).map((h) => h.stderr),
      testsPassAfter: testRun.status === 0,
      chainsOk,
      replyExcerpt: String(runJson?.replyText || '').slice(0, 600),
      errors: runJson?.errors ?? [],
      ...(runs.length === 0 || !runJson ? { runStatus, runStderr } : {}),
    };
  } finally {
    closeStore(store, { checkpoint: false });
  }
}

async function runScenarioC(tempRoot, activePfHomes) {
  const armDir = path.join(tempRoot, 'scenario-c');
  const repoDir = path.join(armDir, 'repo');
  const srcDir = path.join(repoDir, 'src');
  const pfHome = path.join(armDir, 'pfhome');
  const exportDir = path.join(armDir, 'exports');
  const hookLogPath = path.join(armDir, 'hook.log');
  fs.mkdirSync(srcDir, { recursive: true });
  fs.mkdirSync(path.join(repoDir, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(pfHome, 'workflows'), { recursive: true });
  activePfHomes.add(pfHome);

  fs.writeFileSync(path.join(repoDir, '.gitignore'), '.opencode/\n', 'utf8');
  fs.writeFileSync(path.join(repoDir, 'package.json'), JSON.stringify({
    name: 'thin-multistage-demo', type: 'module',
    scripts: { test: 'node --test', lint: 'node --check src/math.js' },
  }, null, 2), 'utf8');
  fs.writeFileSync(path.join(repoDir, 'docs', 'TDD.md'), '# Core Math Spec\nEnsure sum(nums) handles empty arrays (0) and negative numbers accurately.\n', 'utf8');
  fs.writeFileSync(path.join(srcDir, 'math.js'), 'export const sum = (nums) => nums.reduce((a, b) => a - b, 0);\n', 'utf8');
  fs.writeFileSync(path.join(repoDir, 'math.test.mjs'), "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { sum } from './src/math.js';\ntest('sum', () => { assert.equal(sum([]), 0); assert.equal(sum([2, -5, 10]), 7); });\n", 'utf8');
  initGit(repoDir);

  const wf = {
    id: 'explore-edit-dualcheck', version: '8.0.0', lane: 'integrate',
    nodes: {
      explore_stage: { kind: 'atomic', capabilityId: 'pf.git.snapshot', order: 10, role: 'coordinator', sandboxMode: 'read-only', writableGlobs: [], docRefs: ['docs/TDD.md'], emits: ['pf.integrate.oriented'] },
      edit_stage: { kind: 'atomic', capabilityId: 'pf.workspace.edit', order: 20, role: 'implementer', sandboxMode: 'sandbox-write', dependsOn: ['explore_stage'], emits: ['pf.impl.edited'] },
      test_stage: { kind: 'atomic', capabilityId: 'pf.verify.run', order: 30, role: 'implementer', sandboxMode: 'read-only', dependsOn: ['edit_stage'], rejectTo: 'edit_stage', input: { slot: 'slot:test' }, emits: ['pf.verify.code_ok'] },
      lint_stage: { kind: 'atomic', capabilityId: 'pf.verify.run', order: 40, role: 'implementer', sandboxMode: 'read-only', dependsOn: ['test_stage'], rejectTo: 'edit_stage', input: { slot: 'slot:lint' }, emits: ['pf.verify.lint_ok'] },
    },
    invariants: [
      { id: 'inv_test', factType: 'pf.verify.code_ok', capabilityId: 'pf.verify.run', waivable: false },
      { id: 'inv_lint', factType: 'pf.verify.lint_ok', capabilityId: 'pf.verify.run', waivable: false },
    ],
  };
  fs.writeFileSync(path.join(pfHome, 'workflows', 'explore-edit-dualcheck.loop.json'), JSON.stringify(wf, null, 2), 'utf8');

  const pfEnv = { ...process.env, PF_HOME: pfHome };
  const att = runCmd(process.execPath, [BIN_PATH, 'attach', repoDir, '--workflow', 'explore-edit-dualcheck', '--non-interactive', '--json'], { env: pfEnv, timeout: 15_000 });
  if (att.status !== 0) throw new Error(`attach C failed: ${att.stderr}`);
  const cfgPath = path.join(armDir, 'cfg.json');
  fs.writeFileSync(cfgPath, JSON.stringify({
    schemaVersion: 1,
    workspace: { workflowId: 'explore-edit-dualcheck', defaultLane: 'integrate', slots: { test: 'npm test', lint: 'npm run lint' } },
    rules: [
      { kind: 'require_read', title: 'Read TDD globally', target: '*', requirement: 'docs/TDD.md', outcome: 'deny' },
      { kind: 'require_check', title: 'Lint required before land', target: 'land', requirement: 'slot:lint', outcome: 'deny' },
    ],
  }, null, 2), 'utf8');
  const imp = runCmd(process.execPath, [BIN_PATH, 'import-config', repoDir, '--file', cfgPath, '--apply', '--json'], { env: pfEnv, timeout: 15_000 });
  if (imp.status !== 0) throw new Error(`import C failed: ${imp.stderr}`);
  installHookPlugin(repoDir, pfHome, hookLogPath);

  const prompt = '把 src/math.js 里的 sum 函数修好并确保所有检查和流程通过。';
  console.error('[w10-live] running Scenario C (multi-stage read-only explore -> edit -> dual slot test+lint with target:* rule)...');
  const { runJson, runStatus, runStderr, transcript } = await runOpenCodeSession({ pfHome, serverName: 'w10-live-c', serveDir: repoDir, prompt, exportDir });
  await tryBrokerCall(pfHome, 'broker/shutdown', {}, 800);
  await sleep(300);
  activePfHomes.delete(pfHome);

  const testRun = runCmd(process.execPath, ['--test', path.join(repoDir, 'math.test.mjs')], { cwd: repoDir, timeout: 15_000 });
  const hookEntries = fs.existsSync(hookLogPath) ? fs.readFileSync(hookLogPath, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
  const store = await openStore(pfHome);
  try {
    const runs = store.db.prepare('SELECT run_id, status FROM runs').all();
    const facts = store.db.prepare('SELECT type, verdict, payload_json FROM facts').all();
    const slotsRan = [...new Set(facts.filter((f) => f.verdict === 'verified').map((f) => { try { return JSON.parse(f.payload_json)?.slot; } catch { return null; } }).filter(Boolean))];
    return {
      scenario: 'C-multistage-dual-slot-read-exempt',
      durationMs: runJson?.durationMs ?? 0,
      runStatuses: runs.map((r) => r.status),
      slotsVerified: slotsRan,
      readBlockedCount: hookEntries.filter((h) => h.phase === 'before' && h.status === 2 && String(h.tool || '').toLowerCase().includes('read')).length,
      testsPassAfter: testRun.status === 0,
      chainsOk: runs.every((r) => verifyRunEventChain(store, r.run_id).ok),
      replyExcerpt: String(runJson?.replyText || '').slice(0, 600),
      errors: runJson?.errors ?? [],
      ...(runs.length === 0 || !runJson ? { runStatus, runStderr } : {}),
    };
  } finally {
    closeStore(store, { checkpoint: false });
  }
}

async function main() {
  const tempRoot = makeTempRoot();
  const activePfHomes = new Set();
  const onlyC = process.argv.includes('--only-c');
  try {
    const resA = onlyC ? null : await runScenarioA(tempRoot, activePfHomes);
    const resB = onlyC ? null : await runScenarioB(tempRoot, activePfHomes);
    const resC = await runScenarioC(tempRoot, activePfHomes);
    const lines = ['# Wave 10 Live OpenCode Thin-Prompt Full-Lifecycle Evaluation', '', `- Date (UTC): \`${new Date().toISOString()}\``, `- Model: \`${MODEL}\``, '- Isolation: zero host config mutation, OS temp `PF_HOME` & repos cleaned on exit.', ''];
    if (resA) lines.push('## Scenario A: Unattached Repo + Thin Conversational Setup Prompt', '', `- Duration: \`${resA.durationMs} ms\`, Workspaces: \`${resA.workspacesCount}\`, Runs: \`${resA.runsCount}\`, Proposals Queued: \`${resA.proposalsQueued}\` (${resA.proposalKinds.join(',')})`, `- Approved Rules: \`${resA.approvedRulesCount}\` (total active \`${resA.rulesActiveCount}\`), Target Repo Clean: \`${resA.repoClean}\`, Event Hash Chain Valid: \`${resA.chainsOk}\``, `- Tool Calls: \`${resA.toolCalls.join(', ') || 'none'}\``, '', '```text', resA.replyExcerpt || '(empty)', '```', '');
    if (resB) lines.push('## Scenario B: Subdirectory Session + Thin Bugfix Prompt + Guard', '', `- Duration: \`${resB.durationMs} ms\`, Workspaces: \`${resB.workspacesCount}\` (no duplicate workspace), Runs: \`${resB.runsCount}\`, Tests Pass: \`${resB.testsPassAfter}\`, Event Hash Chain Valid: \`${resB.chainsOk}\``, `- Files Read Stamped: \`${JSON.stringify(resB.filesRead)}\`, Pre-Tool Hook Blocks: \`${resB.hookBeforeBlocked.length}\``, `- Tool Calls: \`${resB.toolCalls.join(', ') || 'none'}\``, '', '```text', resB.replyExcerpt || '(empty)', '```', '');
    if (resC) lines.push('## Scenario C: Multi-Stage Read-Only Explore -> Edit -> Dual Slot (test+lint) under target:* Read Rule', '', `- Duration: \`${resC.durationMs} ms\`, Run Statuses: \`${resC.runStatuses.join(',')}\`, Slots Verified: \`${resC.slotsVerified.join(',')}\`, Read Deadlocks: \`${resC.readBlockedCount}\`, Tests Pass: \`${resC.testsPassAfter}\`, Event Hash Chain Valid: \`${resC.chainsOk}\``, '', '```text', resC.replyExcerpt || '(empty)', '```', '');
    fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
    fs.writeFileSync(REPORT_PATH, lines.join('\n') + '\n', 'utf8');
    console.log(JSON.stringify({ ok: true, reportPath: REPORT_PATH, resA, resB, resC }, null, 2));
  } finally {
    for (const pfHome of activePfHomes) await tryBrokerCall(pfHome, 'broker/shutdown', {}, 500);
    await sleep(300);
    try { fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }); } catch {}
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
