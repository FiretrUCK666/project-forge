// Wave 12 Trustworthy Kernel, Dual-Standard Guard, Frozen-Rule Refresh & MCP Discover Suite.
// Bidirectional positive + negative tests with zero external dependencies and zero emoji.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, test } from 'node:test';

import {
  PRODUCER_KINDS,
  emitFact,
  isFactSatisfyingInvariant,
  validateProofBundle,
} from '../../src/kernel/facts.mjs';
import { createCapabilityRegistry } from '../../src/kernel/sandbox-contract.mjs';
import { createBrokerRpcHandlers, createMcpHandler } from '../../src/kernel/mcp-server.mjs';
import { createRule, evaluateRules } from '../../src/kernel/rules.mjs';
import { createInterrupt } from '../../src/kernel/policy.mjs';
import { deriveEnforcementGrade } from '../../src/kernel/run-engine.mjs';
import { tryBrokerCall } from '../../src/kernel/broker.mjs';
import { attachWorkspaceRoot, closeStore, openStore, verifyRunEventChain } from '../../src/kernel/store.mjs';
import { registerGitSandboxCapabilities } from '../../src/capabilities/git-sandbox/index.mjs';
import { registerVerifyGatesCapabilities } from '../../src/capabilities/verify-gates/index.mjs';
import { createWorkbenchServer } from '../../src/workbench/server.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(THIS_DIR, '..', '..');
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

function initGitRepo(dir) {
  execFileSync('git', ['init'], { cwd: dir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir, stdio: 'pipe' });
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'README.md'), '# Demo\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'src', 'app.js'), 'export const v = 1;\n', 'utf8');
  execFileSync('git', ['add', '-A'], { cwd: dir, stdio: 'pipe' });
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: dir, stdio: 'pipe' });
}

function runCli(pfHome, args, stdinObj = undefined) {
  return spawnSync(process.execPath, [BIN_PATH, ...args], {
    env: { ...process.env, PF_HOME: pfHome },
    input: stdinObj === undefined ? undefined : (typeof stdinObj === 'string' ? stdinObj : JSON.stringify(stdinObj)),
    encoding: 'utf8',
    timeout: 15_000,
  });
}

function rawHttpRequest({ port, method, path: reqPath, headers = {}, body = undefined }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: reqPath, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, text, json });
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.end(typeof body === 'string' ? body : JSON.stringify(body));
    else req.end();
  });
}

after(() => {
  for (const dir of cleanupDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

describe('Wave 12 Trustworthy Kernel, Dual-Standard Guard & MCP Discover Suite', () => {
  test('W12-T1: PRODUCER_KINDS anti-forgery, execRes.proofKind immunity, minKind ranking & hasCheckEvidence proof enforcement', async () => {
    const epoch = { lane: 'draft', isolationMode: 'in-place-draft', scopeMode: 'narrow-glob', policyDigest: 'p1', scopeDigests: { 'narrow-glob': 'd1' } };
    const hostFact = { type: 'doc.read:README.md@1', subject: 'README.md', verdict: 'verified', lane: 'draft', isolationMode: 'in-place-draft', scopeMode: 'narrow-glob', epoch, proof: { kind: 'host-observed', capabilityId: 'pf_artifact' } };
    const delivFact = { ...hostFact, proof: { kind: 'kernel-delivered', capabilityId: 'pf_artifact' } };
    const execFact = { ...hostFact, proof: { kind: 'kernel-exec', capabilityId: 'pf.verify.run' } };
    const unverifiedFact = { ...hostFact, proof: { kind: 'unverified-claim', capabilityId: 'pf_artifact' } };
    assert.equal(PRODUCER_KINDS.includes('kernel-exec'), true);
    assert.throws(() => validateProofBundle({ kind: 'fake-proof', capabilityId: 'pf.verify.run' }), (e) => e?.code === 'PF_E_INVALID_PROOF');
    assert.equal(validateProofBundle({ kind: 'kernel-exec', capabilityId: 'pf.verify.run', exitCode: 0 }).kind, 'kernel-exec');
    assert.equal(isFactSatisfyingInvariant(unverifiedFact, { factType: delivFact.type, allowedScopeModes: ['narrow-glob'], minKind: 'host-observed' }, epoch), false);
    assert.equal(isFactSatisfyingInvariant(hostFact, { factType: hostFact.type, allowedScopeModes: ['narrow-glob'], minKind: 'kernel-delivered' }, epoch), false);
    assert.equal(isFactSatisfyingInvariant(delivFact, { factType: delivFact.type, allowedScopeModes: ['narrow-glob'], minKind: 'kernel-delivered' }, epoch), true);
    assert.equal(isFactSatisfyingInvariant(execFact, { factType: execFact.type, allowedScopeModes: ['narrow-glob'], minKind: 'kernel-delivered' }, epoch), true);

    const pfHome = makeTempDir('pf-w12-t1-home-');
    const repo = makeTempDir('pf-w12-t1-repo-');
    initGitRepo(repo);
    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repo), name: 't1', isGitRepo: true, defaultLane: 'draft' });
      createRule(store, { scope: 'workspace', workspaceId: ws.workspaceId, kind: 'require_check', target: 'src/**', requirement: 'slot:test', outcome: 'deny', title: 'Check gate' });
      // Missing proof or host-observed proof cannot pass require_check
      assert.equal(evaluateRules({
        store, workspaceId: ws.workspaceId, action: 'edit', targetPaths: ['src/app.js'],
        facts: [{ type: 'pf.verify.run', subject: 'pf.verify.run', verdict: 'verified', payload: { slot: 'test' } }],
      }).verdict, 'deny');
      assert.equal(evaluateRules({
        store, workspaceId: ws.workspaceId, action: 'edit', targetPaths: ['src/app.js'],
        facts: [{ type: 'pf.verify.run', subject: 'pf.verify.run', verdict: 'verified', payload: { slot: 'test' }, proof: { kind: 'host-observed' } }],
      }).verdict, 'deny');
      assert.equal(evaluateRules({
        store, workspaceId: ws.workspaceId, action: 'edit', targetPaths: ['src/app.js'],
        facts: [{ type: 'pf.verify.run', subject: 'pf.verify.run', verdict: 'verified', payload: { slot: 'test' }, proof: { kind: 'kernel-exec' } }],
      }).verdict, 'allow');

      // Capability spec rejects unverified-claim proofKind and executeCapabilityRun ignores execRes.proofKind
      const reg = createCapabilityRegistry();
      assert.throws(() => reg.registerCapability({ id: 'bad.cap', version: '1.0.0', effect: 'read', proofKind: 'unverified-claim', emits: ['x'], execute: async () => ({ verdict: 'verified' }) }));
      reg.registerCapability({
        id: 'spoof.cap', version: '1.0.0', effect: 'read', proofKind: 'kernel-exec', emits: ['pf.spoof.test'],
        execute: async () => ({ exitCode: 0, verdict: 'verified', proofKind: 'host-observed', subject: 's1' }),
      });
      const mcp = createMcpHandler({ store, pfHome, registry: reg, defaultsDir: DEFAULTS_DIR });
      const ori = await mcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'pf_orient', arguments: { workspacePath: repo, sessionKey: 's1' } } });
      const runId = ori.result.structuredContent.runId;
      const runRes = await mcp({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'pf_run', arguments: { runId, capabilityId: 'spoof.cap', role: 'solo' } } });
      const row = store.db.prepare('SELECT proof_json FROM facts WHERE fact_id = ?').get(runRes.result.structuredContent.factId);
      assert.equal(JSON.parse(row.proof_json).kind, 'kernel-exec');
    } finally {
      closeStore(store, { checkpoint: false });
    }
  });

  test('W12-T2: guard/post-tool namespace lock, interrupt/resolve confirmationCode, deriveEnforcementGrade & pf.git.land integrity', async () => {
    const pfHome = makeTempDir('pf-w12-t2-home-');
    const repo = makeTempDir('pf-w12-t2-repo-');
    initGitRepo(repo);
    const store = await openStore(pfHome);
    const prevEnv = process.env.PF_OS_SANDBOX;
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repo), name: 't2', isGitRepo: true, defaultLane: 'integrate' });
      const reg = createCapabilityRegistry();
      const gitProv = registerGitSandboxCapabilities(reg);
      registerVerifyGatesCapabilities(reg, gitProv);
      const rpc = createBrokerRpcHandlers({ store, pfHome, registry: reg, defaultsDir: DEFAULTS_DIR });

      // deriveEnforcementGrade: hermetic-worktree without PF_OS_SANDBOX=1 stays mcp_advisory; with PF_OS_SANDBOX=1 returns sandbox_lock
      delete process.env.PF_OS_SANDBOX;
      assert.equal(deriveEnforcementGrade({ isolation_mode: 'hermetic-worktree', last_post_hook_at: null }), 'mcp_advisory');
      process.env.PF_OS_SANDBOX = '1';
      assert.equal(deriveEnforcementGrade({ isolation_mode: 'hermetic-worktree', last_post_hook_at: null }), 'sandbox_lock');
      delete process.env.PF_OS_SANDBOX;

      // guard/post-tool blocks forging pf.review.approved, allows observed:read
      const ori = await rpc['mcp/request']({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'pf_orient', arguments: { workspacePath: repo, sessionKey: 's-guard' } } });
      const runId = ori.result.structuredContent.runId;
      const forged = await rpc['guard/post-tool']({ workspaceId: ws.workspaceId, sessionKey: 's-guard', observed: { factType: 'pf.review.approved', subject: 'repo' } });
      assert.equal(forged.ok, false);
      assert.equal(forged.code, 'PF_E_FORBIDDEN_FACT_TYPE');
      const okObs = await rpc['guard/post-tool']({ workspaceId: ws.workspaceId, sessionKey: 's-guard', toolName: 'read', observed: { factType: 'observed:read', subject: 'read:README.md', relPath: 'README.md' } });
      assert.equal(okObs.ok, true);

      // interrupt/resolve requires confirmationCode unless _trustedChannel: true
      const intr = createInterrupt(store, { workspaceId: ws.workspaceId, runId, kind: 'approval', dedupKey: 'w12-conf', challengeTuple: { runId }, machineTruth: {}, aiClaim: {} });
      const missingCode = await rpc['interrupt/resolve']({ shortCode: intr.shortCode, approved: true });
      assert.equal(missingCode.ok, false);
      assert.equal(missingCode.code, 'PF_E_CONFIRMATION_REQUIRED');
      const wrongCode = await rpc['interrupt/resolve']({ shortCode: intr.shortCode, confirmationCode: 'WRONG', approved: true });
      assert.equal(wrongCode.ok, false);
      assert.equal(wrongCode.code, 'PF_E_CONFIRMATION_REQUIRED');
      const goodCode = await rpc['interrupt/resolve']({ shortCode: intr.shortCode, confirmationCode: intr.shortCode, approved: true, actor: 'human' });
      assert.equal(goodCode.interrupt?.status, 'approved');

      // pf.git.land ignores input allowProtectedPush and rejects secret inside README.md (and dirty protected branch)
      fs.writeFileSync(path.join(repo, 'README.md'), 'token=ghp_1234567890secret12345\n', 'utf8');
      const landCap = reg.getCapability('pf.git.land');
      const landSecRes = await landCap.execute({ store, pfHome, run: { workspace_id: ws.workspaceId, run_id: runId }, workspaceRoot: repo, input: { allowProtectedPush: true } });
      assert.equal(landSecRes.verdict, 'failed');
      assert.equal(landSecRes.exitCode, 1);
      assert.equal(landSecRes.payload?.code, 'PF_E_SECRETS_DETECTED');
      fs.writeFileSync(path.join(repo, 'README.md'), '# Demo\n', 'utf8');
      fs.writeFileSync(path.join(repo, 'src', 'app.js'), 'export const v = 2;\n', 'utf8');
      const landBranchRes = await landCap.execute({ store, pfHome, run: { workspace_id: ws.workspaceId, run_id: runId }, workspaceRoot: repo, input: { allowProtectedPush: true } });
      assert.equal(landBranchRes.verdict, 'failed');
      assert.equal(landBranchRes.payload?.code, 'PF_E_PROTECTED_BRANCH');
    } finally {
      if (prevEnv === undefined) delete process.env.PF_OS_SANDBOX; else process.env.PF_OS_SANDBOX = prevEnv;
      closeStore(store, { checkpoint: false });
    }
  });

  test('W12-T3: Frozen empty snapshot immunity, Workbench refresh-rules, reviewer-first waiting & _meta session unification', async () => {
    const pfHome = makeTempDir('pf-w12-t3-home-');
    const repo = makeTempDir('pf-w12-t3-repo-');
    initGitRepo(repo);
    const store = await openStore(pfHome);
    let wb = null;
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repo), name: 't3', isGitRepo: true, defaultLane: 'draft' });
      const reg = createCapabilityRegistry();
      registerGitSandboxCapabilities(reg);
      const mcp = createMcpHandler({ store, pfHome, registry: reg, defaultsDir: DEFAULTS_DIR });

      // Reviewer-first when 0 runs exist returns waitingForImplementer without creating an empty run
      const revEarly = await mcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'pf_orient', arguments: { workspacePath: repo, role: 'reviewer' } } });
      assert.equal(revEarly.result.structuredContent.waitingForImplementer, true);
      assert.equal(revEarly.result.structuredContent.status, 'waiting_for_implementer');
      assert.equal(revEarly.result.structuredContent.runId, undefined);
      assert.equal(store.db.prepare('SELECT COUNT(*) AS c FROM runs WHERE workspace_id = ?').get(ws.workspaceId).c, 0);

      // _meta['ai.opencode/sessionID'] unifies runs.session_key and facts.proof.sessionKey
      const implOri = await mcp({
        jsonrpc: '2.0', id: 2, method: 'tools/call',
        params: { name: 'pf_orient', arguments: { workspacePath: repo, role: 'solo' }, _meta: { 'ai.opencode/sessionID': 'oc-sess-77' } },
      });
      const runId = implOri.result.structuredContent.runId;
      const runRow = store.db.prepare('SELECT session_key, frozen_snapshot_json FROM runs WHERE run_id = ?').get(runId);
      assert.equal(runRow.session_key, 'oc-sess-77');
      assert.deepEqual(JSON.parse(runRow.frozen_snapshot_json).rules, []);

      // Inject forbid_target mid-run -> active run stays frozen (`rules: []`), guard & pf_run edit still succeed until refreshed
      createRule(store, { scope: 'workspace', workspaceId: ws.workspaceId, kind: 'forbid_target', target: 'src/locked.js', outcome: 'deny', title: 'Locked mid-run' });
      const guardBeforeRefresh = runCli(pfHome, ['guard', '--event', 'pre-tool'], { cwd: repo, session_id: 'oc-sess-77', tool_name: 'Edit', tool_input: { file_path: path.join(repo, 'src', 'locked.js') } });
      assert.equal(guardBeforeRefresh.status, 0);
      await mcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'pf_run', arguments: { runId, capabilityId: 'pf.git.snapshot', role: 'solo' }, _meta: { 'ai.opencode/sessionID': 'oc-sess-77' } } });
      const editFrozen = await mcp({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'pf_run', arguments: { runId, capabilityId: 'pf.workspace.edit', role: 'solo', input: { path: 'src/locked.js', content: 'export const ok = 1;\n' } }, _meta: { 'ai.opencode/sessionID': 'oc-sess-77' } } });
      assert.equal(editFrozen.result.isError, undefined);
      const editFact = store.db.prepare('SELECT proof_json FROM facts WHERE fact_id = ?').get(editFrozen.result.structuredContent.factId);
      assert.equal(JSON.parse(editFact.proof_json).sessionKey, 'oc-sess-77');

      // Workbench detects rulesDrifted=true -> POST /api/runs/:runId/refresh-rules -> appends run_rules_refreshed & flips rulesDrifted=false
      wb = createWorkbenchServer({ store, pfHome, defaultsDir: DEFAULTS_DIR, port: 0 });
      const { port } = await wb.start();
      const origin = `http://localhost:${port}`;
      const boot = wb.mintBootstrapToken();
      const ex = await rawHttpRequest({ port, method: 'POST', path: '/api/auth/exchange', headers: { Host: `localhost:${port}`, Origin: origin, 'Content-Type': 'application/json' }, body: { token: boot.bootstrapToken } });
      const auth = { Host: `localhost:${port}`, Origin: origin, Authorization: `Bearer ${ex.json.sessionToken}`, 'Content-Type': 'application/json' };

      const stBefore = await rawHttpRequest({ port, method: 'GET', path: `/api/state?runId=${runId}`, headers: auth });
      assert.equal(stBefore.json.focus.rulesDrifted, true);
      assert.equal(stBefore.json.focus.frozenRulesCount, 0);
      assert.equal(stBefore.json.focus.liveRulesCount, 1);

      const refRes = await rawHttpRequest({ port, method: 'POST', path: `/api/runs/${runId}/refresh-rules`, headers: auth, body: {} });
      assert.equal(refRes.status, 200);
      assert.equal(refRes.json.rulesCount, 1);

      const stAfter = await rawHttpRequest({ port, method: 'GET', path: `/api/state?runId=${runId}`, headers: auth });
      assert.equal(stAfter.json.focus.rulesDrifted, false);
      assert.equal(stAfter.json.focus.frozenRulesCount, 1);

      const refreshedRow = store.db.prepare('SELECT frozen_snapshot_json FROM runs WHERE run_id = ?').get(runId);
      assert.equal(evaluateRules({ store, workspaceId: ws.workspaceId, runId, action: 'edit', targetPaths: ['src/locked.js'], frozenSnapshot: JSON.parse(refreshedRow.frozen_snapshot_json) }).verdict, 'deny');
      const guardAfterRefresh = runCli(pfHome, ['guard', '--event', 'pre-tool'], { cwd: repo, session_id: 'oc-sess-77', tool_name: 'Edit', tool_input: { file_path: path.join(repo, 'src', 'locked.js') } });
      assert.equal(guardAfterRefresh.status, 2);
      assert.ok(guardAfterRefresh.stderr.includes('PF_E_RULE_FORBID_TARGET') || guardAfterRefresh.stderr.includes('src/locked.js'));
      assert.equal(store.db.prepare("SELECT COUNT(*) AS c FROM run_events WHERE run_id = ? AND kind = 'run_rules_refreshed'").get(runId).c, 1);
      assert.equal(verifyRunEventChain(store, runId).ok, true);
    } finally {
      if (wb) await wb.stop();
      closeStore(store, { checkpoint: false });
    }
  });

  test('W12-T4: Dual-standard pf guard (--protocol exit2/json-decision/cline-cancel, tool_profile, --probe), init-mcp formats & server/discover', async () => {
    const pfHome = makeTempDir('pf-w12-t4-home-');
    const repo = makeTempDir('pf-w12-t4-repo-');
    initGitRepo(repo);

    // 1. pf init-mcp --print (vendor-neutral), --format agent-plugin, --format prompt
    const resPrint = runCli(pfHome, ['init-mcp', '--print']);
    assert.equal(resPrint.status, 0);
    for (const vendor of ['claude', 'cursor', 'opencode', 'windsurf', 'codex', 'cline']) {
      assert.equal(resPrint.stdout.toLowerCase().includes(vendor), false, `Vendor name leaked in init-mcp --print: ${vendor}`);
    }
    const resPlugin = runCli(pfHome, ['init-mcp', '--format', 'agent-plugin']);
    assert.equal(resPlugin.status, 0);
    const pluginBundle = JSON.parse(resPlugin.stdout);
    assert.ok(pluginBundle.pluginJson && pluginBundle.mcpJson && pluginBundle.hooksJson?.hooks?.PreToolUse);
    const resPrompt = runCli(pfHome, ['init-mcp', '--format', 'prompt']);
    assert.equal(resPrompt.status, 0);
    assert.ok(resPrompt.stdout.includes('json-decision') && resPrompt.stdout.includes('--probe'));

    // 2. MCP server/discover (2026-07-28) alongside legacy initialize
    const store = await openStore(pfHome);
    let brokerStarted = false;
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repo), name: 't4', isGitRepo: true, defaultLane: 'integrate' });
      createRule(store, { scope: 'workspace', workspaceId: ws.workspaceId, kind: 'forbid_target', target: 'src/blocked.js', outcome: 'deny', title: 'Block file' });
      const reg = createCapabilityRegistry();
      registerGitSandboxCapabilities(reg);
      const mcp = createMcpHandler({ store, pfHome, registry: reg, defaultsDir: DEFAULTS_DIR });
      const leg = await mcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } });
      assert.equal(leg.result.protocolVersion, '2025-03-26');
      const disc = await mcp({ jsonrpc: '2.0', id: 2, method: 'server/discover', params: {} });
      assert.equal(disc.result.protocolVersion, '2026-07-28');
      assert.equal(disc.result.tools.length, 5);
    } finally {
      closeStore(store, { checkpoint: true });
    }

    // 3. Dual-protocol CLI pf guard tests (after store has attached workspace + rule; start active run via pf orient)
    const oriCli = runCli(pfHome, ['orient', repo, '--session', 's-proto', '--json']);
    assert.equal(oriCli.status, 0);
    brokerStarted = true;
    try {
      // Allow cases: exit2 -> 0; json-decision -> 0 + EMPTY stdout; cline-cancel -> 0 + {"cancel":false}
      const allowPayload = { cwd: repo, session_id: 's-proto', tool_profile: { kind: 'file.read', path: path.join(repo, 'README.md') } };
      const aExit2 = runCli(pfHome, ['guard', '--event', 'pre-tool', '--protocol', 'exit2'], allowPayload);
      assert.equal(aExit2.status, 0);
      const aJson = runCli(pfHome, ['guard', '--event', 'pre-tool', '--protocol', 'json-decision'], allowPayload);
      assert.equal(aJson.status, 0);
      assert.equal(aJson.stdout.trim(), '');
      const aCline = runCli(pfHome, ['guard', '--event', 'pre-tool', '--protocol', 'cline-cancel'], allowPayload);
      assert.equal(aCline.status, 0);
      assert.deepEqual(JSON.parse(aCline.stdout.trim()), { cancel: false });

      // Deny cases via Agent Plugins 1.1.0 tool_profile (file.modify and shell)
      const denyModify = { cwd: repo, session_id: 's-proto', tool_profile: { kind: 'file.modify', operations: [{ type: 'edit', path: path.join(repo, 'src', 'blocked.js') }] } };
      const dExit2 = runCli(pfHome, ['guard', '--event', 'pre-tool', '--protocol', 'exit2'], denyModify);
      assert.equal(dExit2.status, 2);
      const dJson = runCli(pfHome, ['guard', '--event', 'pre-tool', '--protocol', 'json-decision'], denyModify);
      assert.equal(dJson.status, 0);
      assert.equal(JSON.parse(dJson.stdout.trim()).decision, 'deny');
      const dCline = runCli(pfHome, ['guard', '--event', 'pre-tool', '--protocol', 'cline-cancel'], { cwd: repo, session_id: 's-proto', tool_profile: { kind: 'shell', command: 'git commit --no-verify -m x' } });
      assert.equal(dCline.status, 0);
      assert.equal(JSON.parse(dCline.stdout.trim()).cancel, true);

      // Probe: pf guard --event pre-tool --probe --protocol json-decision -> emits deny JSON + stamps last_post_hook_at + hook_probe_verified
      const probeRes = runCli(pfHome, ['guard', '--event', 'pre-tool', '--probe', '--protocol', 'json-decision'], { cwd: repo, session_id: 's-proto' });
      assert.equal(probeRes.status, 0);
      assert.equal(JSON.parse(probeRes.stdout.trim()).decision, 'deny');
    } finally {
      if (brokerStarted) await tryBrokerCall(pfHome, 'broker/shutdown', {}, 1500);
    }
    const storeCheck = await openStore(pfHome);
    try {
      const rRow = storeCheck.db.prepare("SELECT run_id, last_post_hook_at FROM runs WHERE session_key = 's-proto'").get();
      assert.ok(rRow?.last_post_hook_at);
      assert.equal(storeCheck.db.prepare("SELECT COUNT(*) AS c FROM run_events WHERE run_id = ? AND kind = 'hook_probe_verified'").get(rRow.run_id).c, 1);
    } finally {
      closeStore(storeCheck, { checkpoint: false });
    }
  });
});
