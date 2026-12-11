// Wave 8.1a Real-Repo Loop Closure & Guard End-to-End Suite:
// - Live scopeDigests invalidation on edit + PRE_EDIT_ORIENT_FACTS preservation
// - Inline pushedDocs automatic doc.read receipt
// - Real integrate-feature full closure -> runs.status === 'completed'
// - pf.verify.run Windows shim & non-shell validation
// - Stagnation hard brake (PF_E_HYPOTHESIS_REQUIRED) & rejectTo append-only rewind
// - Live pf.policy.consume_waiver (valid consume + replay/drift rejection)
// - split_run scoped_paths_json & PF_E_AMBIGUOUS_SESSION & live pf guard pre/post/stop

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { attachWorkspaceRoot, closeStore, normalizeRow, openStore, verifyRunEventChain } from '../../src/kernel/store.mjs';
import { createCapabilityRegistry } from '../../src/kernel/sandbox-contract.mjs';
import { createMcpHandler } from '../../src/kernel/mcp-server.mjs';
import { createRule } from '../../src/kernel/rules.mjs';
import { resolveInterruptWithApproval } from '../../src/kernel/policy.mjs';
import { registerGitSandboxCapabilities } from '../../src/capabilities/git-sandbox/index.mjs';
import { registerVerifyGatesCapabilities } from '../../src/capabilities/verify-gates/index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BIN_PATH = path.join(ROOT, 'bin', 'pf.mjs');
const DEFAULTS_DIR = path.join(ROOT, 'src', 'defaults');
const cleanupDirs = [];

function makeTempDir(prefix) {
  const base = process.platform === 'win32' && fs.existsSync('C:\\Windows\\Temp\\opencode')
    ? 'C:\\Windows\\Temp\\opencode'
    : os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, prefix));
  cleanupDirs.push(dir);
  return dir;
}

function initGitRepo(repoDir) {
  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: repoDir, stdio: 'pipe' });
  fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(repoDir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(repoDir, 'src', 'index.js'), 'export const val = 1;\n', 'utf8');
  fs.writeFileSync(path.join(repoDir, 'docs', 'GUIDE.md'), '# Guide\nKeep changes tested.\n', 'utf8');
  execFileSync('git', ['add', '-A'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['checkout', '-b', 'feat/work'], { cwd: repoDir, stdio: 'pipe' });
}

function runGuardCli(pfHome, eventName, stdinPayload) {
  return spawnSync(process.execPath, [BIN_PATH, 'guard', '--event', eventName], {
    input: JSON.stringify(stdinPayload),
    env: { ...process.env, PF_HOME: pfHome },
    encoding: 'utf8',
    timeout: 8000,
  });
}

async function callMcp(handler, name, args) {
  return handler({ jsonrpc: '2.0', id: Math.random(), method: 'tools/call', params: { name, arguments: args } });
}

after(() => {
  for (const d of cleanupDirs) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
  }
});

describe('Wave 8.1a Real-Repo Loop Closure & Guard', () => {
  test('W8-LOOP-1: real integrate-feature closure with live scopeDigests invalidation, inline doc.read, pf guard pre/post/stop', async () => {
    const pfHome = makeTempDir('pf-w8-loop1-home-');
    const repoDir = makeTempDir('pf-w8-loop1-repo-');
    initGitRepo(repoDir);
    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, {
        rootRealpath: fs.realpathSync(repoDir),
        name: 'loop1',
        isGitRepo: true,
        defaultLane: 'integrate',
      });
      store.db.prepare('UPDATE workspaces SET config_json = ? WHERE workspace_id = ?')
        .run(JSON.stringify({ verifyCommand: { command: process.execPath, args: ['-e', 'process.exit(0)'] } }), ws.workspaceId);
      createRule(store, {
        scope: 'workspace', workspaceId: ws.workspaceId, kind: 'require_read',
        target: 'src/**', requirement: 'docs/GUIDE.md', outcome: 'deny', title: 'Read guide first',
      });
      createRule(store, {
        scope: 'workspace', workspaceId: ws.workspaceId, kind: 'warn_only',
        target: '*', requirement: '', outcome: 'warn', title: 'Audit trail notice',
      });

      const registry = createCapabilityRegistry();
      const gitProvider = registerGitSandboxCapabilities(registry);
      registerVerifyGatesCapabilities(registry, gitProvider);
      const handler = createMcpHandler({ store, pfHome, registry, defaultsDir: DEFAULTS_DIR });

      // 1. pf_orient creates integrate run and auto-issues doc.read receipt for inline GUIDE.md (<3KB)
      const o1 = await callMcp(handler, 'pf_orient', { workspacePath: repoDir, sessionKey: 's1', role: 'coordinator' });
      const d1 = o1.result.structuredContent;
      assert.equal(d1.lane, 'integrate');
      assert.ok(Array.isArray(d1.ruleWarnings) && d1.ruleWarnings.length >= 1);
      assert.equal(d1.pushedDocs[0].deliveryStatus, 'inline_delivered');
      assert.deepEqual(d1.lease.writableGlobs, []);

      // 2. Unoriented edit blocked by pf guard pre-tool
      const preBlocked = runGuardCli(pfHome, 'pre-tool', {
        cwd: repoDir, session_id: 's1', tool_name: 'Edit',
        tool_input: { file_path: path.join(repoDir, 'src', 'index.js') },
      });
      assert.equal(preBlocked.status, 2);

      // 3. Orient snapshot unlocks edit_impl + post-tool keeps heartbeat online
      const snap = await callMcp(handler, 'pf_run', { runId: d1.runId, capabilityId: 'pf.git.snapshot', role: 'coordinator' });
      assert.equal(snap.result.structuredContent.verdict, 'verified');

      const preEditOk = runGuardCli(pfHome, 'pre-tool', {
        cwd: repoDir, session_id: 's1', tool_name: 'Edit',
        tool_input: { file_path: path.join(repoDir, 'src', 'index.js') },
      });
      assert.equal(preEditOk.status, 0);

      // Stop blocked while integrate run incomplete
      const stopBlocked = runGuardCli(pfHome, 'stop', { cwd: repoDir, session_id: 's1' });
      assert.equal(stopBlocked.status, 2);

      // 4. Implementer edits & verifies first pass
      const ed1 = await callMcp(handler, 'pf_run', {
        runId: d1.runId, capabilityId: 'pf.workspace.edit', role: 'implementer',
        input: { path: 'src/index.js', content: 'export const val = 2;\n' },
      });
      assert.equal(ed1.result.structuredContent.verdict, 'verified');
      const hyg1 = await callMcp(handler, 'pf_run', { runId: d1.runId, capabilityId: 'pf.verify.hygiene_and_secrets', role: 'implementer' });
      assert.equal(hyg1.result.structuredContent.verdict, 'verified');
      const ver1 = await callMcp(handler, 'pf_run', { runId: d1.runId, capabilityId: 'pf.verify.run', role: 'implementer' });
      assert.equal(ver1.result.structuredContent.verdict, 'verified');

      // 5. Code changes invalidate prior verify/hygiene scopeDigests, while pf.integrate.oriented stays valid!
      fs.writeFileSync(path.join(repoDir, 'src', 'index.js'), 'export const val = 3;\n', 'utf8');
      const oAfterEdit = await callMcp(handler, 'pf_orient', { runId: d1.runId, role: 'implementer' });
      const validTypes = new Set(oAfterEdit.result.structuredContent.validFacts.map((f) => f.type));
      assert.equal(validTypes.has('pf.integrate.oriented'), true);
      assert.equal(validTypes.has('pf.verify.code_ok'), false);

      // Re-acknowledge edit via pf.workspace.edit & re-verify on new code epoch
      assert.equal((await callMcp(handler, 'pf_run', { runId: d1.runId, capabilityId: 'pf.workspace.edit', role: 'implementer', input: { path: 'src/index.js', content: 'export const val = 3;\n' } })).result.structuredContent.verdict, 'verified');
      assert.equal((await callMcp(handler, 'pf_run', { runId: d1.runId, capabilityId: 'pf.verify.hygiene_and_secrets', role: 'implementer' })).result.structuredContent.verdict, 'verified');
      assert.equal((await callMcp(handler, 'pf_run', { runId: d1.runId, capabilityId: 'pf.verify.run', role: 'implementer' })).result.structuredContent.verdict, 'verified');

      // 6. Self-review rejected (SoD); independent reviewer succeeds; coordinator lands -> completed!
      const selfRev = await callMcp(handler, 'pf_run', {
        runId: d1.runId, capabilityId: 'pf.review.gate', role: 'reviewer', input: { actor: 'implementer', diffFiles: ['src/index.js'] },
      });
      assert.equal(selfRev.result.isError, true);
      assert.equal(JSON.parse(selfRev.result.content[0].text).code, 'PF_E_SOD_SELF_APPROVE');

      const revOk = await callMcp(handler, 'pf_run', {
        runId: d1.runId, capabilityId: 'pf.review.gate', role: 'reviewer', input: { actor: 'reviewer-ind', diffFiles: ['src/index.js'] },
      });
      assert.equal(revOk.result.structuredContent.verdict, 'verified');

      const land = await callMcp(handler, 'pf_run', {
        runId: d1.runId, capabilityId: 'pf.git.land', role: 'coordinator', input: { commitMessage: 'feat: val 3' },
      });
      assert.equal(land.result.structuredContent.verdict, 'verified');

      const runRow = normalizeRow(store.db.prepare('SELECT status FROM runs WHERE run_id = ?').get(d1.runId));
      assert.equal(runRow.status, 'completed');
      const stopPass = runGuardCli(pfHome, 'stop', { cwd: repoDir, session_id: 's1' });
      assert.equal(stopPass.status, 0);
      assert.equal(verifyRunEventChain(store, d1.runId).ok, true);
    } finally {
      closeStore(store, { checkpoint: true });
    }
  });

  test('W8-LOOP-2: stagnation hypothesis brake, rejectTo append-only rewind, and maxRetries interrupt', async () => {
    const pfHome = makeTempDir('pf-w8-loop2-home-');
    const repoDir = makeTempDir('pf-w8-loop2-repo-');
    initGitRepo(repoDir);
    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, {
        rootRealpath: fs.realpathSync(repoDir),
        name: 'loop2',
        isGitRepo: true,
        defaultLane: 'integrate',
      });
      store.db.prepare('UPDATE workspaces SET config_json = ? WHERE workspace_id = ?')
        .run(JSON.stringify({ verifyCommand: { command: process.execPath, args: ['-e', 'process.exit(1)'] } }), ws.workspaceId);

      const registry = createCapabilityRegistry();
      const gitProvider = registerGitSandboxCapabilities(registry);
      registerVerifyGatesCapabilities(registry, gitProvider);
      const handler = createMcpHandler({ store, pfHome, registry, defaultsDir: DEFAULTS_DIR });

      const o = await callMcp(handler, 'pf_orient', { workspacePath: repoDir, sessionKey: 's2', role: 'coordinator' });
      const runId = o.result.structuredContent.runId;
      await callMcp(handler, 'pf_run', { runId, capabilityId: 'pf.git.snapshot', role: 'coordinator' });
      await callMcp(handler, 'pf_run', { runId, capabilityId: 'pf.workspace.edit', role: 'implementer', input: { path: 'src/index.js', content: 'export const val = 9;\n' } });
      await callMcp(handler, 'pf_run', { runId, capabilityId: 'pf.verify.hygiene_and_secrets', role: 'implementer' });

      // Attempt 1 fail -> triggers rejectTo edit_impl -> bumps rewindEpoch=1 & invalidates pf.impl.edited
      const f1 = await callMcp(handler, 'pf_run', { runId, capabilityId: 'pf.verify.run', role: 'implementer', nodeId: 'verify_code' });
      assert.equal(f1.result.structuredContent.verdict, 'failed');
      const rAfter1 = normalizeRow(store.db.prepare('SELECT rewind_epoch, fact_epoch_floors_json FROM runs WHERE run_id = ?').get(runId));
      assert.equal(Number(rAfter1.rewind_epoch), 1);
      assert.equal(JSON.parse(rAfter1.fact_epoch_floors_json)['pf.impl.edited'], 1);
      const oRewind = await callMcp(handler, 'pf_orient', { runId, role: 'implementer' });
      assert.equal(oRewind.result.structuredContent.activeNodeIds.includes('edit_impl'), true);

      // Re-satisfy rewound downstream nodes, then fail a second time -> stagnation_count reaches 2 -> hard brake!
      await callMcp(handler, 'pf_run', { runId, capabilityId: 'pf.workspace.edit', role: 'implementer', input: { path: 'src/index.js', content: 'export const val = 10;\n' } });
      await callMcp(handler, 'pf_run', { runId, capabilityId: 'pf.verify.hygiene_and_secrets', role: 'implementer' });
      const f2 = await callMcp(handler, 'pf_run', { runId, capabilityId: 'pf.verify.run', role: 'implementer', nodeId: 'verify_code' });
      assert.equal(f2.result.structuredContent.verdict, 'failed');

      const blockedNoHyp = await callMcp(handler, 'pf_run', { runId, capabilityId: 'pf.verify.run', role: 'implementer', nodeId: 'verify_code' });
      assert.equal(blockedNoHyp.result.isError, true);
      assert.equal(JSON.parse(blockedNoHyp.result.content[0].text).code, 'PF_E_HYPOTHESIS_REQUIRED');

      const blockedShortHyp = await callMcp(handler, 'pf_run', { runId, capabilityId: 'pf.verify.run', role: 'implementer', hypothesis: 'short' });
      assert.equal(blockedShortHyp.result.isError, true);
      assert.equal(JSON.parse(blockedShortHyp.result.content[0].text).code, 'PF_E_HYPOTHESIS_REJECTED');

      // Provide >=10 char hypothesis -> re-satisfies edit/hygiene, then executes attempt 3 (reaches maxRetries=3 -> awaiting_human interrupt!)
      store.db.prepare("UPDATE runs SET status = 'active' WHERE run_id = ?").run(runId);
      await callMcp(handler, 'pf_run', {
        runId, capabilityId: 'pf.workspace.edit', role: 'implementer',
        hypothesis: 'Test script exited non-zero because mock test requires fix in index.js',
        input: { path: 'src/index.js', content: 'export const val = 11;\n' },
      });
      await callMcp(handler, 'pf_run', { runId, capabilityId: 'pf.verify.hygiene_and_secrets', role: 'implementer' });
      const f3 = await callMcp(handler, 'pf_run', {
        runId, capabilityId: 'pf.verify.run', role: 'implementer', nodeId: 'verify_code',
      });
      assert.equal(f3.result.structuredContent.verdict, 'failed');
      const rAfter3 = normalizeRow(store.db.prepare('SELECT status FROM runs WHERE run_id = ?').get(runId));
      assert.equal(rAfter3.status, 'awaiting_human');
    } finally {
      closeStore(store, { checkpoint: true });
    }
  });

  test('W8-LOOP-3: live consume_waiver, split_run scopedPaths, and ambiguous multi-run guard', async () => {
    const pfHome = makeTempDir('pf-w8-loop3-home-');
    const repoDir = makeTempDir('pf-w8-loop3-repo-');
    initGitRepo(repoDir);
    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repoDir), name: 'loop3', isGitRepo: true, defaultLane: 'integrate' });
      const registry = createCapabilityRegistry();
      const gitProvider = registerGitSandboxCapabilities(registry);
      registerVerifyGatesCapabilities(registry, gitProvider);
      const specWithWaiver = {
        id: 'waivable-test', version: '8.0.0', lane: 'integrate',
        nodes: {
          orient: { kind: 'atomic', capabilityId: 'pf.git.snapshot', order: 10, role: 'coordinator', sandboxMode: 'read-only', writableGlobs: [], dependsOn: [], emits: ['pf.integrate.oriented'] },
          edit: { kind: 'atomic', capabilityId: 'pf.workspace.edit', order: 15, role: 'implementer', sandboxMode: 'sandbox-write', dependsOn: ['orient'], emits: ['pf.impl.edited'] },
          check: { kind: 'atomic', capabilityId: 'pf.verify.run', order: 20, role: 'implementer', sandboxMode: 'read-only', writableGlobs: [], dependsOn: ['edit'], emits: ['pf.verify.code_ok'] },
        },
        invariants: [{ id: 'verify_code', factType: 'pf.verify.code_ok', capabilityId: 'pf.verify.run', waivable: true }],
      };
      fs.mkdirSync(path.join(pfHome, 'workflows'), { recursive: true });
      fs.writeFileSync(path.join(pfHome, 'workflows', 'waivable-test.loop.json'), JSON.stringify(specWithWaiver), 'utf8');
      store.db.prepare('UPDATE workspaces SET config_json = ? WHERE workspace_id = ?').run(JSON.stringify({ workflowId: 'waivable-test' }), ws.workspaceId);
      const handler = createMcpHandler({ store, pfHome, registry, defaultsDir: DEFAULTS_DIR });

      const o = await callMcp(handler, 'pf_orient', { workspacePath: repoDir, sessionKey: 's3', role: 'coordinator' });
      const runId = o.result.structuredContent.runId;
      store.db.prepare('UPDATE runs SET workflow_id = ?, graph_override_json = ? WHERE run_id = ?').run('waivable-test', JSON.stringify(specWithWaiver), runId);

      // Propose waiver -> human approves -> consume_waiver emits human-waiver + pf.verify.code_ok; replay denied!
      const prop = await callMcp(handler, 'pf_propose', { runId, action: 'waiver', invariantId: 'verify_code', scopeDigest: 'abc123', reason: 'hotfix waiver' });
      const shortCode = prop.result.structuredContent.interrupt.shortCode;
      const approved = resolveInterruptWithApproval(store, shortCode, { approved: true, actor: 'human-lead', reason: 'approved' });
      const nonce = approved.authority.nonce;

      const consumed = await callMcp(handler, 'pf_run', { runId, capabilityId: 'pf.policy.consume_waiver', input: { nonce, invariantId: 'verify_code' } });
      assert.equal(consumed.result.isError, undefined);
      assert.ok(consumed.result.structuredContent.emittedTypes.includes('human-waiver'));
      assert.ok(consumed.result.structuredContent.emittedTypes.includes('pf.verify.code_ok'));

      const replay = await callMcp(handler, 'pf_run', { runId, capabilityId: 'pf.policy.consume_waiver', input: { nonce, invariantId: 'verify_code' } });
      assert.equal(replay.result.isError, true);
      assert.equal(JSON.parse(replay.result.content[0].text).code, 'PF_E_WAIVER_DENIED');

      // split_run narrows scopedPaths -> child run denies writes outside src/a.js
      const splitRes = await callMcp(handler, 'pf_propose', { runId, action: 'split_run', paths: ['src/a.js'], reason: 'isolate' });
      assert.equal(splitRes.result.structuredContent.accepted, true);
      const childRunId = splitRes.result.structuredContent.newRunId;
      await callMcp(handler, 'pf_run', { runId: childRunId, capabilityId: 'pf.git.snapshot', role: 'coordinator' });
      const childOrient = await callMcp(handler, 'pf_orient', { runId: childRunId, role: 'implementer' });
      assert.deepEqual(childOrient.result.structuredContent.lease.writableGlobs, ['src/a.js']);

      // Unkeyed pf guard pre-tool fails closed with PF_E_AMBIGUOUS_SESSION when >1 active run exists
      const ambigGuard = runGuardCli(pfHome, 'pre-tool', { cwd: repoDir, tool_name: 'Edit', tool_input: { file_path: path.join(repoDir, 'src', 'index.js') } });
      assert.equal(ambigGuard.status, 2);

      // apply_patch targeting protected .git/config or outside lease writableGlobs is blocked
      const patchProt = runGuardCli(pfHome, 'pre-tool', {
        cwd: repoDir, session_id: 's3', tool_name: 'apply_patch',
        tool_input: { patchText: '*** Begin Patch\n*** Update File: .git/config\n*** End Patch' },
      });
      assert.equal(patchProt.status, 2);
      const traversalProt = runGuardCli(pfHome, 'pre-tool', {
        cwd: repoDir, session_id: 's3', tool_name: 'shell',
        tool_input: { command: 'cat .git/refs/../config' },
      });
      assert.equal(traversalProt.status, 2);
      const patchOut = runGuardCli(pfHome, 'pre-tool', {
        cwd: repoDir, session_id: 's3', tool_name: 'apply_patch',
        tool_input: { patchText: '*** Begin Patch\n*** Update File: src/other.js\n*** End Patch' },
      });
      assert.equal(patchOut.status, 2);
      await callMcp(handler, 'pf_run', { runId, capabilityId: 'pf.git.snapshot', role: 'coordinator' });
      const patchOk = runGuardCli(pfHome, 'pre-tool', {
        cwd: repoDir, session_id: 's3', tool_name: 'apply_patch',
        tool_input: { patchText: '*** Begin Patch\n*** Update File: src/index.js\n*** End Patch' },
      });
      assert.equal(patchOk.status, 0);
    } finally {
      closeStore(store, { checkpoint: true });
    }
  });
});
