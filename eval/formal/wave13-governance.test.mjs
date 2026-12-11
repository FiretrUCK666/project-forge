// Wave 13 Governance & De-Entropy Verification Suite:
// Multi-session role binding & SoD, RULE_PHASES & lastHostWriteAt staleness,
// zero-regex skill:// containment & BFS chain expansion, cold-start gate,
// compaction-resilient pf_orient, pf_artifact anti-gaming, and Workbench APIs.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { attachWorkspaceRoot, closeStore, openStore } from '../../src/kernel/store.mjs';
import { createCapabilityRegistry } from '../../src/kernel/sandbox-contract.mjs';
import { registerGitSandboxCapabilities } from '../../src/capabilities/git-sandbox/index.mjs';
import { registerVerifyGatesCapabilities } from '../../src/capabilities/verify-gates/index.mjs';
import { createMcpHandler } from '../../src/kernel/mcp-server.mjs';
import { createRule } from '../../src/kernel/rules.mjs';
import { issueAuthority } from '../../src/kernel/policy.mjs';
import { runGuardEvent } from '../../src/guard/pf-guard.mjs';
import { createWorkbenchServer } from '../../src/workbench/server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULTS_DIR = path.join(ROOT, 'src', 'defaults');
const cleanupDirs = [];
const cleanupServers = [];

function makeTempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanupDirs.push(dir);
  return dir;
}

function initGitRepo(repoDir) {
  fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repoDir });
  fs.writeFileSync(path.join(repoDir, 'src', 'app.js'), 'export const x = 1;\n', 'utf8');
  fs.writeFileSync(path.join(repoDir, 'package.json'), JSON.stringify({ name: 'w13-repo', type: 'module', scripts: { test: 'node -e "process.exit(0)"' } }), 'utf8');
  execFileSync('git', ['add', '.'], { cwd: repoDir });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir });
}

async function callMcp(handler, name, args = {}, id = 1) {
  return handler({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
}

after(async () => {
  for (const s of cleanupServers) { try { await s.stop(); } catch {} }
  for (const d of cleanupDirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} }
});

describe('Wave 13 Deterministic Governance & Workbench Contracts', () => {
  test('W13-1: Cold-start attached workspace blocks edits/mutating git while allowing reads/status', async () => {
    const tmp = makeTempDir('pf-w13-cold-');
    const pfHome = path.join(tmp, 'home'), repoDir = path.join(tmp, 'repo');
    initGitRepo(repoDir);
    const store = await openStore(pfHome);
    attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repoDir), name: 'cold', isGitRepo: true, defaultLane: 'draft' });
    closeStore(store, { checkpoint: true });

    const rRead = await runGuardEvent('pre-tool', { cwd: repoDir, tool_name: 'read_file', tool_input: { path: 'src/app.js' } }, { pfHome, defaultsDir: DEFAULTS_DIR });
    assert.equal(rRead.exitCode, 0);
    const rStatus = await runGuardEvent('pre-tool', { cwd: repoDir, tool_name: 'shell', tool_input: { command: 'git status' } }, { pfHome, defaultsDir: DEFAULTS_DIR });
    assert.equal(rStatus.exitCode, 0);
    const rWrite = await runGuardEvent('pre-tool', { cwd: repoDir, tool_name: 'write_file', tool_input: { file_path: path.join(repoDir, 'src', 'app.js'), content: 'x' } }, { pfHome, defaultsDir: DEFAULTS_DIR });
    assert.equal(rWrite.exitCode, 2);
    assert.equal(rWrite.code, 'PF_E_RUN_NOT_ORIENTED');
    const rGitCommit = await runGuardEvent('pre-tool', { cwd: repoDir, tool_name: 'shell', tool_input: { command: 'git commit -m test' } }, { pfHome, defaultsDir: DEFAULTS_DIR });
    assert.equal(rGitCommit.exitCode, 2);
    assert.equal(rGitCommit.code, 'PF_E_RUN_NOT_ORIENTED');
    const rChained = await runGuardEvent('pre-tool', { cwd: repoDir, tool_name: 'shell', tool_input: { command: 'git status && git commit -m chain-bypass' } }, { pfHome, defaultsDir: DEFAULTS_DIR });
    assert.equal(rChained.exitCode, 2);
    assert.equal(rChained.code, 'PF_E_RUN_NOT_ORIENTED');
  });

  test('W13-2: Multi-session binding, PF_E_ROLE_REBIND_DENIED, coordinator isolation, and generalized SoD', async () => {
    const tmp = makeTempDir('pf-w13-sod-');
    const pfHome = path.join(tmp, 'home'), repoDir = path.join(tmp, 'repo');
    initGitRepo(repoDir);
    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repoDir), name: 'sod', isGitRepo: true, defaultLane: 'integrate' });
      const spec = {
        id: 'sod-wf', version: '1.0.0', lane: 'integrate', strictRoleIsolation: true,
        nodes: {
          orient: { kind: 'atomic', capabilityId: 'pf.git.snapshot', order: 10, role: 'coordinator', sandboxMode: 'read-only', writableGlobs: [], dependsOn: [], emits: ['pf.integrate.oriented'] },
          edit: { kind: 'atomic', capabilityId: 'pf.workspace.edit', order: 20, role: 'implementer', sandboxMode: 'sandbox-write', dependsOn: ['orient'], emits: ['pf.impl.edited'] },
          check: { kind: 'atomic', capabilityId: 'pf.verify.run', order: 30, role: 'reviewer', sandboxMode: 'read-only', requireDistinctSession: true, dependsOn: ['edit'], emits: ['pf.verify.code_ok'] },
        },
        invariants: [{ id: 'v', factType: 'pf.verify.code_ok', capabilityId: 'pf.verify.run', waivable: false }],
      };
      fs.mkdirSync(path.join(pfHome, 'workflows'), { recursive: true });
      fs.writeFileSync(path.join(pfHome, 'workflows', 'sod-wf.loop.json'), JSON.stringify(spec), 'utf8');
      store.db.prepare('UPDATE workspaces SET config_json = ? WHERE workspace_id = ?').run(JSON.stringify({ workflowId: 'sod-wf' }), ws.workspaceId);

      const registry = createCapabilityRegistry();
      const gp = registerGitSandboxCapabilities(registry);
      registerVerifyGatesCapabilities(registry, gp);
      const mcp = createMcpHandler({ store, pfHome, registry, defaultsDir: DEFAULTS_DIR });

      const oCoord = await callMcp(mcp, 'pf_orient', { workspacePath: repoDir, sessionKey: 'coord-s', role: 'coordinator' });
      const runId = oCoord.result.structuredContent.runId;
      await callMcp(mcp, 'pf_run', { runId, capabilityId: 'pf.git.snapshot', sessionKey: 'coord-s', role: 'coordinator' });

      // Coordinator is isolated (strictRoleIsolation: true) -> edit blocked in guard
      const coordEdit = await runGuardEvent('pre-tool', { cwd: repoDir, session_id: 'coord-s', tool_name: 'edit_file', tool_input: { file_path: path.join(repoDir, 'src', 'app.js'), content: 'b' } }, { pfHome, defaultsDir: DEFAULTS_DIR });
      assert.equal(coordEdit.exitCode, 2);
      assert.equal(coordEdit.code, 'PF_E_WRITE_OUTSIDE_LEASE');

      // Implementer joins same run and can edit
      const oImpl = await callMcp(mcp, 'pf_orient', { runId, sessionKey: 'impl-s', role: 'implementer' });
      assert.equal(oImpl.result.isError, undefined);
      const implEdit = await runGuardEvent('pre-tool', { cwd: repoDir, session_id: 'impl-s', tool_name: 'edit_file', tool_input: { file_path: path.join(repoDir, 'src', 'app.js'), content: 'b' } }, { pfHome, defaultsDir: DEFAULTS_DIR });
      assert.equal(implEdit.exitCode, 0);
      await callMcp(mcp, 'pf_run', { runId, capabilityId: 'pf.workspace.edit', sessionKey: 'impl-s', role: 'implementer', input: { relPath: 'src/app.js' } });

      // Generalized SoD blocks null session and same implementer session on check (requireDistinctSession: true)
      const sodNull = await callMcp(mcp, 'pf_run', { runId, capabilityId: 'pf.verify.run', input: { slot: 'slot:test' } });
      assert.equal(sodNull.result.isError, true);
      assert.equal(JSON.parse(sodNull.result.content[0].text).code, 'PF_E_SOD_SAME_SESSION');
      const sodSame = await callMcp(mcp, 'pf_run', { runId, capabilityId: 'pf.verify.run', sessionKey: 'impl-s', input: { slot: 'slot:test' } });
      assert.equal(sodSame.result.isError, true);
      assert.equal(JSON.parse(sodSame.result.content[0].text).code, 'PF_E_SOD_SAME_SESSION');
      // Role-override spoof cannot bypass SoD or rebind implementer -> reviewer
      const sodSpoofRole = await callMcp(mcp, 'pf_run', { runId, capabilityId: 'pf.verify.run', sessionKey: 'impl-s', role: 'implementer', input: { slot: 'slot:test' } });
      assert.equal(sodSpoofRole.result.isError, true);
      assert.equal(JSON.parse(sodSpoofRole.result.content[0].text).code, 'PF_E_SOD_SAME_SESSION');
      const implToRev = await callMcp(mcp, 'pf_orient', { runId, sessionKey: 'impl-s', role: 'reviewer' });
      assert.equal(implToRev.result.isError, true);
      assert.equal(JSON.parse(implToRev.result.content[0].text).code, 'PF_E_ROLE_REBIND_DENIED');

      // Reviewer joins run cleanly; cannot rebind back to implementer; passes check
      const oRev = await callMcp(mcp, 'pf_orient', { workspacePath: repoDir, sessionKey: 'rev-s', role: 'reviewer' });
      assert.equal(oRev.result.structuredContent.runId, runId);
      const rebind = await callMcp(mcp, 'pf_orient', { runId, sessionKey: 'rev-s', role: 'implementer' });
      assert.equal(rebind.result.isError, true);
      assert.equal(JSON.parse(rebind.result.content[0].text).code, 'PF_E_ROLE_REBIND_DENIED');
      const revCheck = await callMcp(mcp, 'pf_run', { runId, capabilityId: 'pf.verify.run', sessionKey: 'rev-s', role: 'reviewer', input: { slot: 'slot:test' } });
      assert.equal(revCheck.result.isError, undefined);
    } finally {
      closeStore(store, { checkpoint: true });
    }
  });

  test('W13-3: Skill:// containment, bounded BFS chain expansion, RULE_PHASES & lastHostWriteAt staleness', async () => {
    const tmp = makeTempDir('pf-w13-chain-');
    const pfHome = path.join(tmp, 'home'), repoDir = path.join(tmp, 'repo');
    initGitRepo(repoDir);
    fs.mkdirSync(path.join(repoDir, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(repoDir, 'docs', 'GUIDE.md'), '# Guide\nAlways validate inputs and preserve invariants cleanly across boundaries.\n'.repeat(8), 'utf8');
    const skillDir = path.join(tmp, 'skills', 'chain-skill');
    fs.mkdirSync(path.join(skillDir, 'refs'), { recursive: true });
    fs.writeFileSync(path.join(skillDir, 'refs', 'sub.md'), '# SubRef\nMust read safely before modifying module logic.\n'.repeat(8), 'utf8');
    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: chain-skill\nrequiresDocs:\n  - skill://chain-skill/refs/sub.md\n  - skill://chain-skill/../escape.md\nrequiresChecks:\n  - slot:test\n---\n# Chain Skill\nFollow guide.\n', 'utf8');

    const prevSkillDirs = process.env.PF_SKILL_DIRS;
    process.env.PF_SKILL_DIRS = path.join(tmp, 'skills');
    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repoDir), name: 'chain', isGitRepo: true, defaultLane: 'draft', config: { slots: { test: 'node -e "process.exit(0)"' } } });
      createRule(store, { workspaceId: ws.workspaceId, scope: 'workspace', kind: 'require_skill', phase: 'before_edit', target: '**/*', requirement: 'chain-skill', outcome: 'deny', title: 'Require chain skill' });

      const registry = createCapabilityRegistry();
      const gp = registerGitSandboxCapabilities(registry);
      registerVerifyGatesCapabilities(registry, gp);
      const mcp = createMcpHandler({ store, pfHome, registry, defaultsDir: DEFAULTS_DIR });

      const orient = await callMcp(mcp, 'pf_orient', { workspacePath: repoDir, sessionKey: 'chain-s', activeSkills: ['chain-skill'] });
      assert.equal(orient.result.isError, undefined);
      const sc = orient.result.structuredContent;
      const runRow = store.db.prepare('SELECT frozen_snapshot_json FROM runs WHERE run_id = ?').get(sc.runId);
      const snapJson = JSON.parse(runRow.frozen_snapshot_json);
      assert.ok(snapJson.derivedRules.some((r) => r.kind === 'require_read' && r.requirement === 'skill://chain-skill/refs/sub.md'));
      assert.ok(snapJson.derivedRules.some((r) => r.kind === 'require_check' && r.requirement === 'slot:test'));
      assert.ok(sc.derivedChainViolations.some((v) => v.code === 'PF_E_PATH_TRAVERSAL'));

      // Edit passes before_edit (skill + safe doc delivered inline by pf_orient); land fails before_land check
      const preEdit = await runGuardEvent('pre-tool', { cwd: repoDir, session_id: 'chain-s', tool_name: 'edit_file', tool_input: { file_path: path.join(repoDir, 'src', 'app.js'), content: 'x' } }, { pfHome, defaultsDir: DEFAULTS_DIR });
      assert.equal(preEdit.exitCode, 0);
      const preCommit1 = await runGuardEvent('pre-tool', { cwd: repoDir, session_id: 'chain-s', tool_name: 'shell', tool_input: { command: 'git commit -m wip' } }, { pfHome, defaultsDir: DEFAULTS_DIR });
      assert.equal(preCommit1.exitCode, 2);
      assert.equal(preCommit1.code, 'PF_E_REQUIRE_CHECK');

      // Run check -> passes commit; then post-tool write advances lastHostWriteAt -> check becomes stale (PF_E_STALE_CHECK)
      await callMcp(mcp, 'pf_run', { runId: sc.runId, capabilityId: 'pf.verify.run', sessionKey: 'chain-s', input: { slot: 'slot:test' } });
      const preCommit2 = await runGuardEvent('pre-tool', { cwd: repoDir, session_id: 'chain-s', tool_name: 'shell', tool_input: { command: 'git commit -m ok' } }, { pfHome, defaultsDir: DEFAULTS_DIR });
      assert.equal(preCommit2.exitCode, 0);

      fs.writeFileSync(path.join(repoDir, 'src', 'app.js'), 'export const x = 2;\n', 'utf8');
      await runGuardEvent('post-tool', { cwd: repoDir, session_id: 'chain-s', tool_name: 'write_file', tool_input: { file_path: path.join(repoDir, 'src', 'app.js'), content: 'export const x = 2;\n' } }, { pfHome, defaultsDir: DEFAULTS_DIR });
      const staleCommit = await runGuardEvent('pre-tool', { cwd: repoDir, session_id: 'chain-s', tool_name: 'shell', tool_input: { command: 'git commit -m stale' } }, { pfHome, defaultsDir: DEFAULTS_DIR });
      assert.equal(staleCommit.exitCode, 2);
      assert.equal(staleCommit.code, 'PF_E_STALE_CHECK');

      // Re-running pf.verify.run after host write (even on same step/content hash) stamps fresh lastCheckAt and unblocks commit
      await new Promise((r) => setTimeout(r, 15));
      await callMcp(mcp, 'pf_run', { runId: sc.runId, capabilityId: 'pf.verify.run', sessionKey: 'chain-s', input: { slot: 'slot:test' } });
      const freshCommit = await runGuardEvent('pre-tool', { cwd: repoDir, session_id: 'chain-s', tool_name: 'shell', tool_input: { command: 'git commit -m fresh' } }, { pfHome, defaultsDir: DEFAULTS_DIR });
      assert.equal(freshCommit.exitCode, 0);
    } finally {
      if (prevSkillDirs === undefined) delete process.env.PF_SKILL_DIRS;
      else process.env.PF_SKILL_DIRS = prevSkillDirs;
      closeStore(store, { checkpoint: true });
    }
  });

  test('W13-4: Compaction-resilient pf_orient & pf_artifact anti-gaming (empty search, 1B peek, #full)', async () => {
    const tmp = makeTempDir('pf-w13-comp-');
    const pfHome = path.join(tmp, 'home'), repoDir = path.join(tmp, 'repo');
    initGitRepo(repoDir);
    fs.mkdirSync(path.join(repoDir, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(repoDir, 'docs', 'BIG.md'), `${'# Header\n'}${'Large specification line for testing paging and byte coverage.\n'.repeat(200)}`, 'utf8');
    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repoDir), name: 'comp', isGitRepo: true, defaultLane: 'draft' });
      createRule(store, { workspaceId: ws.workspaceId, scope: 'workspace', kind: 'require_read', phase: 'before_edit', target: 'src/**', requirement: 'docs/BIG.md#full', outcome: 'deny', title: 'Full read spec' });

      const registry = createCapabilityRegistry();
      const gp = registerGitSandboxCapabilities(registry);
      registerVerifyGatesCapabilities(registry, gp);
      const mcp = createMcpHandler({ store, pfHome, registry, defaultsDir: DEFAULTS_DIR });

      const o1 = await callMcp(mcp, 'pf_orient', { workspacePath: repoDir, sessionKey: 'c1' });
      const runId = o1.result.structuredContent.runId;
      const spilled = o1.result.structuredContent.pushedDocs.find((d) => d.docPath === 'docs/BIG.md');
      assert.ok(spilled?.artifactRef);
      const artifactRef = spilled.artifactRef;

      // Rapid re-orient returns compact stub; compact event forces fresh full re-delivery
      const o2 = await callMcp(mcp, 'pf_orient', { runId, sessionKey: 'c1' });
      assert.equal(o2.result.structuredContent.pushedDocs[0].deliveryStatus, 'already_delivered_compact');
      await runGuardEvent('compact', { cwd: repoDir, session_id: 'c1' }, { pfHome, defaultsDir: DEFAULTS_DIR });
      const o3 = await callMcp(mcp, 'pf_orient', { runId, sessionKey: 'c1' });
      assert.notEqual(o3.result.structuredContent.pushedDocs[0].deliveryStatus, 'already_delivered_compact');
      assert.ok(o3.result.structuredContent.pushedDocs[0].artifactRef);

      // Empty search denied; 1B peek denied receipt
      const emptySearch = await callMcp(mcp, 'pf_artifact', { runId, artifactRef, mode: 'search', query: 'ZZZ_NON_EXISTENT_TOKEN_ZZZ' });
      assert.equal(emptySearch.result.structuredContent.readReceipt, undefined);
      assert.equal(emptySearch.result.structuredContent.receiptPendingReason, 'empty_search_result');
      const tinyPeek = await callMcp(mcp, 'pf_artifact', { runId, artifactRef, mode: 'head', offset: 0, limit: 32 });
      assert.equal(tinyPeek.result.structuredContent.readReceipt, undefined);
      assert.ok(tinyPeek.result.structuredContent.coverage.bytesRead < 256);

      // Partial >=256B issues doc.read receipt (fullRead=false), fails #full check until all bytes covered
      const partRead = await callMcp(mcp, 'pf_artifact', { runId, artifactRef, mode: 'head', offset: 0, limit: 400 });
      assert.ok(partRead.result.structuredContent.readReceipt?.factId);
      assert.equal(partRead.result.structuredContent.coverage.fullRead, false);
      const blockedBeforeFull = await runGuardEvent('pre-tool', { cwd: repoDir, session_id: 'c1', tool_name: 'edit_file', tool_input: { file_path: path.join(repoDir, 'src', 'app.js'), content: 'z' } }, { pfHome, defaultsDir: DEFAULTS_DIR });
      assert.equal(blockedBeforeFull.exitCode, 2);

      // Read remainder -> fullRead=true -> edit allowed!
      const totalBytes = partRead.result.structuredContent.coverage.totalBytes;
      const restRead = await callMcp(mcp, 'pf_artifact', { runId, artifactRef, mode: 'head', offset: 400, limit: totalBytes });
      assert.equal(restRead.result.structuredContent.coverage.fullRead, true);
      assert.equal(restRead.result.structuredContent.readReceipt.fullRead, true);
      const allowAfterFull = await runGuardEvent('pre-tool', { cwd: repoDir, session_id: 'c1', tool_name: 'edit_file', tool_input: { file_path: path.join(repoDir, 'src', 'app.js'), content: 'z' } }, { pfHome, defaultsDir: DEFAULTS_DIR });
      assert.equal(allowAfterFull.exitCode, 0);
    } finally {
      closeStore(store, { checkpoint: true });
    }
  });

  test('W13-5: Workbench /api/manifest, /api/guard/probe, export, run start/promote, and authority revoke', async () => {
    const tmp = makeTempDir('pf-w13-wb-');
    const pfHome = path.join(tmp, 'home'), repoDir = path.join(tmp, 'repo');
    initGitRepo(repoDir);
    const store = await openStore(pfHome);
    const ws = attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repoDir), name: 'wb13', isGitRepo: true, defaultLane: 'draft' });
    const registry = createCapabilityRegistry();
    const gp = registerGitSandboxCapabilities(registry);
    registerVerifyGatesCapabilities(registry, gp);
    const auth = issueAuthority(store, { workspaceId: ws.workspaceId, kind: 'approval', actor: 'lead', scope: { kind: 'approval' } });

    const wb = createWorkbenchServer({ store, pfHome, defaultsDir: DEFAULTS_DIR, registry, port: 0 });
    cleanupServers.push(wb);
    const { port } = await wb.start();
    const base = `http://localhost:${port}`;
    const boot = wb.mintBootstrapToken();

    // Unauthenticated rejected
    assert.equal((await fetch(`${base}/api/manifest`)).status, 401);
    const ex = await (await fetch(`${base}/api/auth/exchange`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ token: boot.bootstrapToken }) })).json();
    const hdr = { Authorization: `Bearer ${ex.sessionToken}`, 'Content-Type': 'application/json', Origin: base };

    const man = await (await fetch(`${base}/api/manifest`, { headers: hdr })).json();
    assert.equal(man.nodeFields.length, 19);
    assert.ok(man.rulePhases.includes('before_land'));
    assert.ok(man.capabilities.length >= 10);

    const probe = await (await fetch(`${base}/api/guard/probe`, { method: 'POST', headers: hdr, body: JSON.stringify({ workspaceId: ws.workspaceId }) })).json();
    assert.equal(probe.ok, true);
    assert.equal(probe.code, 'PF_PROBE_BLOCK_OK');

    const exp = await (await fetch(`${base}/api/workspaces/${ws.workspaceId}/export`, { headers: hdr })).json();
    assert.ok(exp.workflow !== undefined || exp.slots !== undefined || exp.rules !== undefined);

    const started = await (await fetch(`${base}/api/runs/start`, { method: 'POST', headers: hdr, body: JSON.stringify({ workspaceId: ws.workspaceId, lane: 'draft' }) })).json();
    assert.equal(started.ok, true);
    assert.ok(started.runId);

    const promoted = await (await fetch(`${base}/api/runs/${started.runId}/promote`, { method: 'POST', headers: hdr, body: JSON.stringify({ isolationMode: 'in-place-audited' }) })).json();
    assert.equal(promoted.ok, true);
    assert.equal(promoted.lane, 'integrate');
    // Unknown workspaceId fails 404 cleanly instead of falling back to another workspace
    const missingWsStart = await fetch(`${base}/api/runs/start`, { method: 'POST', headers: hdr, body: JSON.stringify({ workspaceId: 'ws_nonexistent_999' }) });
    assert.equal(missingWsStart.status, 404);

    const authRes = await (await fetch(`${base}/api/authorities?workspaceId=${ws.workspaceId}`, { headers: hdr })).json();
    assert.equal(authRes.authorities.length, 1);
    assert.equal(authRes.authorities[0].token_hash, undefined);
    assert.equal(authRes.authorities[0].nonce, undefined);

    const rev = await (await fetch(`${base}/api/authorities/${auth.authorityId}/revoke`, { method: 'POST', headers: hdr, body: '{}' })).json();
    assert.equal(rev.revoked, true);
    const afterRev = await (await fetch(`${base}/api/authorities?workspaceId=${ws.workspaceId}`, { headers: hdr })).json();
    assert.equal(afterRev.authorities.length, 0);

    await wb.stop();
    closeStore(store, { checkpoint: true });
  });

  test('W13-6: pf_run with ad-hoc capabilityId does not hijack unrelated activeNodeId (orient_draft)', async () => {
    const tmp = makeTempDir('pf-w13-nohijack-');
    const pfHome = path.join(tmp, 'home'), repoDir = path.join(tmp, 'repo');
    initGitRepo(repoDir);
    fs.mkdirSync(path.join(repoDir, 'test'), { recursive: true });
    fs.writeFileSync(path.join(repoDir, 'package.json'), JSON.stringify({ name: 'nh', type: 'module' }), 'utf8');
    fs.writeFileSync(path.join(repoDir, 'test', 'ok.test.js'), "import test from 'node:test'; test('ok', () => {});\n", 'utf8');
    const store = await openStore(pfHome);
    try {
      attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repoDir), name: 'nh', isGitRepo: true, defaultLane: 'draft', config: { verifyCommand: 'node --test test/ok.test.js', slots: { test: 'node --test test/ok.test.js' } } });
      const registry = createCapabilityRegistry();
      const gp = registerGitSandboxCapabilities(registry);
      registerVerifyGatesCapabilities(registry, gp);
      const mcp = createMcpHandler({ store, pfHome, registry, defaultsDir: DEFAULTS_DIR });
      const o1 = await callMcp(mcp, 'pf_orient', { workspacePath: repoDir, sessionKey: 'nh-s' });
      const runId = o1.result.structuredContent.runId;
      const runRes = await callMcp(mcp, 'pf_run', { runId, capabilityId: 'pf.verify.run', sessionKey: 'nh-s' });
      assert.ok(!runRes.result.isError);
      const facts = store.db.prepare('SELECT type, subject, verdict FROM facts WHERE run_id = ?').all(runId);
      assert.ok(facts.some((f) => f.type === 'pf.verify.code_ok' && f.verdict === 'verified'));
      assert.equal(facts.some((f) => f.type === 'pf.draft.oriented'), false);
    } finally {
      closeStore(store, { checkpoint: true });
    }
  });
});
