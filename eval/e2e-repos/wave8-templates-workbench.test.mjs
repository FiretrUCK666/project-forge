// Wave 8.1b Cross-Project Templates, Check Slots, Config Import & Broker-Hosted Workbench Suite

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { attachWorkspaceRoot, closeStore, openStore } from '../../src/kernel/store.mjs';
import { ensureBrokerConnected, tryBrokerCall } from '../../src/kernel/broker.mjs';
import { importWorkspaceConfig } from '../../src/kernel/rules.mjs';
import { createCapabilityRegistry } from '../../src/kernel/sandbox-contract.mjs';
import { createMcpHandler } from '../../src/kernel/mcp-server.mjs';
import { registerGitSandboxCapabilities } from '../../src/capabilities/git-sandbox/index.mjs';
import { registerVerifyGatesCapabilities } from '../../src/capabilities/verify-gates/index.mjs';
import { createWorkbenchServer } from '../../src/workbench/server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BIN_PATH = path.join(ROOT, 'bin', 'pf.mjs');
const DEFAULTS_DIR = path.join(ROOT, 'src', 'defaults');
const cleanupDirs = [];
const cleanupBrokers = [];

function makeTempDir(prefix) {
  const base = process.platform === 'win32' && fs.existsSync('C:\\Windows\\Temp\\opencode')
    ? 'C:\\Windows\\Temp\\opencode'
    : os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, prefix));
  cleanupDirs.push(dir);
  return dir;
}

function runPf(pfHome, args, cwd = ROOT) {
  return execFileSync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    env: { ...process.env, PF_HOME: pfHome },
    encoding: 'utf8',
    timeout: 15_000,
  });
}

function rawHttpRequest({ port, method = 'GET', path: reqPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const payload = body !== null && body !== undefined
      ? (typeof body === 'string' ? body : JSON.stringify(body))
      : null;
    const reqHeaders = { ...headers };
    if (payload !== null && !Object.hasOwn(reqHeaders, 'Content-Length')) {
      reqHeaders['Content-Length'] = Buffer.byteLength(payload, 'utf8');
    }
    const req = http.request({ host: '127.0.0.1', port, method, path: reqPath, headers: reqHeaders }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

after(async () => {
  for (const h of cleanupBrokers) {
    try { await tryBrokerCall(h, 'broker/shutdown', {}, 400); } catch {}
  }
  await new Promise((r) => setTimeout(r, 100));
  for (const d of cleanupDirs) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
  }
});

describe('Wave 8.1b Templates, Check Slots, Import-Config & Broker Workbench DI', () => {
  test('W8-TPL-1: pf attach --workflow --verify, slot:test execution, export-config & trust-confirmed import-config', async () => {
    const pfHome = makeTempDir('pf-w8-tpl1-home-');
    const repoDir = makeTempDir('pf-w8-tpl1-repo-');
    cleanupBrokers.push(pfHome);

    fs.mkdirSync(path.join(pfHome, 'workflows'), { recursive: true });
    fs.writeFileSync(path.join(pfHome, 'workflows', 'custom-slot-loop.loop.json'), JSON.stringify({
      id: 'custom-slot-loop',
      version: '8.0.0',
      lane: 'integrate',
      nodes: {
        orient: { kind: 'atomic', capabilityId: 'pf.git.snapshot', order: 10, role: 'coordinator', sandboxMode: 'read-only', writableGlobs: [], dependsOn: [], emits: ['pf.integrate.oriented'] },
        check: { kind: 'atomic', capabilityId: 'pf.verify.run', order: 20, role: 'implementer', sandboxMode: 'read-only', writableGlobs: [], dependsOn: ['orient'], emits: ['pf.verify.code_ok'] },
      },
      invariants: [{ id: 'slot_check', factType: 'pf.verify.code_ok', capabilityId: 'pf.verify.run', waivable: false }],
    }, null, 2), 'utf8');

    const att = JSON.parse(runPf(pfHome, ['attach', repoDir, '--workflow', 'custom-slot-loop', '--verify', `${process.execPath} -e process.exit(0)`, '--non-interactive', '--json']));
    assert.equal(att.attached, true);

    const store = await openStore(pfHome);
    try {
      const reg = createCapabilityRegistry();
      const gp = registerGitSandboxCapabilities(reg);
      registerVerifyGatesCapabilities(reg, gp);
      const mcp = createMcpHandler({ store, pfHome, registry: reg, defaultsDir: DEFAULTS_DIR });

      // pf_orient resolves custom-slot-loop automatically from workspace config_json
      const o = await mcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'pf_orient', arguments: { workspacePath: repoDir, role: 'coordinator' } } });
      const runId = o.result.structuredContent.runId;
      assert.equal(o.result.structuredContent.activeNodeIds[0], 'orient');

      // Run slot:test verifier bound via --verify
      await mcp({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'pf_run', arguments: { runId, capabilityId: 'pf.git.snapshot', role: 'coordinator' } } });
      const ver = await mcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'pf_run', arguments: { runId, capabilityId: 'pf.verify.run', role: 'implementer', input: { slot: 'slot:test' } } } });
      assert.equal(ver.result.structuredContent.verdict, 'verified');

      // Reject unsafe shell injection in slot import
      assert.throws(() => importWorkspaceConfig(store, fs.realpathSync(repoDir), {
        schemaVersion: 1,
        workspace: { name: 'bad', slots: { test: 'npm test; rm -rf /' } },
      }), /Unsafe shell token/);

      // pf_propose abort_run works
      const o2 = await mcp({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'pf_orient', arguments: { workspacePath: repoDir, sessionKey: 'ab1' } } });
      const ab = await mcp({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'pf_propose', arguments: { runId: o2.result.structuredContent.runId, action: 'abort_run', reason: 'superseded' } } });
      assert.equal(ab.result.structuredContent.status, 'aborted');
    } finally {
      closeStore(store, { checkpoint: true });
    }

    // Export & import-config default creates draft proposal, --yes direct applies cleanly
    const exp = JSON.parse(runPf(pfHome, ['export-config', repoDir, '--json']));
    assert.equal(exp.ok, true);
    const repoDir2 = makeTempDir('pf-w8-tpl1-repo2-');
    runPf(pfHome, ['attach', repoDir2, '--non-interactive', '--json']);
    const impDraft = JSON.parse(runPf(pfHome, ['import-config', repoDir2, '--file', exp.outPath, '--json']));
    assert.equal(impDraft.mode, 'draft');
    assert.equal(impDraft.proposal.kind, 'team_config');
    const impApply = JSON.parse(runPf(pfHome, ['import-config', repoDir2, '--file', exp.outPath, '--yes', '--json']));
    assert.equal(impApply.mode, 'applied');
  });

  test('W8-WB-1: RFC7396 override merge, proposal approve auth, local unlock, epoch-aware rewind projection, templates & abort API', async () => {
    const pfHome = makeTempDir('pf-w8-wb1-home-');
    const repoDir = makeTempDir('pf-w8-wb1-repo-');
    const store = await openStore(pfHome);
    const ws = attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repoDir), name: 'wb-app', isGitRepo: false, defaultLane: 'integrate' });
    const reg = createCapabilityRegistry();
    const gp = registerGitSandboxCapabilities(reg);
    registerVerifyGatesCapabilities(reg, gp);
    const srv = createWorkbenchServer({ store, pfHome, defaultsDir: DEFAULTS_DIR, registry: reg, port: 0 });
    const { port } = await srv.start();
    try {
      const boot = srv.mintBootstrapToken();
      const ex = await rawHttpRequest({ port, method: 'POST', path: '/api/auth/exchange', headers: { Host: `localhost:${port}`, Origin: `http://localhost:${port}` }, body: { token: boot.bootstrapToken } });
      assert.equal(ex.status, 200);
      assert.ok(ex.json.unlockCode);
      const auth = { Host: `localhost:${port}`, Origin: `http://localhost:${port}`, Authorization: `Bearer ${ex.json.sessionToken}` };

      // 1. Sequential /api/overrides combine cleanly via RFC 7396 (no overwrite of prior node patches!)
      const ov1 = await rawHttpRequest({ port, method: 'POST', path: '/api/overrides/draft-quick', headers: auth, body: { patch: { nodes: { orient_draft: { description: 'Step A' } } } } });
      assert.equal(ov1.status, 200);
      const ov2 = await rawHttpRequest({ port, method: 'POST', path: '/api/overrides/draft-quick', headers: auth, body: { patch: { nodes: { edit_draft: { description: 'Step B' } } } } });
      assert.equal(ov2.status, 200);
      assert.equal(ov2.json.merged.nodes.orient_draft.description, 'Step A');
      assert.equal(ov2.json.merged.nodes.edit_draft.description, 'Step B');

      // 2. Template CRUD + Factory overwrite protection + Workspace config API
      const tplCreate = await rawHttpRequest({
        port, method: 'POST', path: '/api/templates', headers: auth,
        body: { id: 'my-tdd-tpl', spec: { id: 'my-tdd-tpl', version: '8.0.0', lane: 'integrate', nodes: { orient: { capabilityId: 'pf.git.snapshot', order: 10, role: 'coordinator', sandboxMode: 'read-only', emits: ['pf.integrate.oriented'] }, check: { capabilityId: 'pf.verify.run', order: 20, role: 'implementer', sandboxMode: 'read-only', dependsOn: ['orient'], rejectTo: 'orient', emits: ['pf.verify.code_ok'] } }, invariants: [] } },
      });
      assert.equal(tplCreate.status, 200);
      const tplList = await rawHttpRequest({ port, method: 'GET', path: '/api/templates', headers: auth });
      assert.ok(tplList.json.templates.some((t) => t.id === 'my-tdd-tpl'));
      const factoryGuard = await rawHttpRequest({ port, method: 'DELETE', path: '/api/templates/integrate-feature', headers: auth });
      assert.equal(factoryGuard.status, 403);

      const cfgPut = await rawHttpRequest({ port, method: 'PUT', path: `/api/workspaces/${ws.workspaceId}/config`, headers: auth, body: { workflowId: 'my-tdd-tpl', slots: { test: 'npm test', lint: 'npm run lint' } } });
      assert.equal(cfgPut.status, 200);
      assert.equal(cfgPut.json.workflowId, 'my-tdd-tpl');

      // 3. Import template creates team_config draft; approving requires human auth (403 without -> 200 via /api/auth/unlock)!
      const imp = await rawHttpRequest({
        port, method: 'POST', path: '/api/templates/import', headers: auth,
        body: { workspaceId: ws.workspaceId, config: { schemaVersion: 1, workspace: { workflowId: 'my-tdd-tpl', slots: { test: `${process.execPath} -e process.exit(1)` } }, rules: [{ kind: 'warn_only', title: 'Notice', target: '*', outcome: 'warn' }], assets: [] } },
      });
      assert.equal(imp.status, 200);
      assert.equal(imp.json.mode, 'draft');
      const pid = imp.json.proposal.proposalId;
      const appDeny = await rawHttpRequest({ port, method: 'POST', path: `/api/proposals/${pid}/approve`, headers: auth, body: {} });
      assert.equal(appDeny.status, 403);
      assert.equal(appDeny.json.error, 'HUMAN_AUTH_REQUIRED');

      const unlock = await rawHttpRequest({ port, method: 'POST', path: '/api/auth/unlock', headers: auth, body: { unlockCode: ex.json.unlockCode } });
      assert.equal(unlock.status, 200);
      const appOk = await rawHttpRequest({ port, method: 'POST', path: `/api/proposals/${pid}/approve`, headers: auth, body: { authorityToken: unlock.json.authorityToken } });
      assert.equal(appOk.status, 200);

      // 4. Epoch-aware rewind projection & run abort API
      const mcp = createMcpHandler({ store, pfHome, registry: reg, defaultsDir: DEFAULTS_DIR });
      const or1 = await mcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'pf_orient', arguments: { workspacePath: repoDir, role: 'coordinator' } } });
      const runId = or1.result.structuredContent.runId;
      await mcp({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'pf_run', arguments: { runId, capabilityId: 'pf.git.snapshot', role: 'coordinator' } } });
      // Fail verify -> triggers rejectTo: 'orient' -> rewindEpoch=1 & pf.integrate.oriented invalidated in focus + causal + plan!
      await mcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'pf_run', arguments: { runId, capabilityId: 'pf.verify.run', role: 'implementer', nodeId: 'check' } } });

      const focusRes = await rawHttpRequest({ port, method: 'GET', path: `/api/runs/${runId}/focus`, headers: auth });
      assert.equal(focusRes.json.steps.find((s) => s.nodeId === 'orient').status, 'pending');
      const causalRes = await rawHttpRequest({ port, method: 'GET', path: `/api/causal?workspaceId=${ws.workspaceId}&runId=${runId}`, headers: auth });
      assert.equal(causalRes.json.columns.actions.find((a) => a.nodeId === 'orient').status, 'pending');

      const abortRes = await rawHttpRequest({ port, method: 'POST', path: `/api/runs/${runId}/abort`, headers: auth, body: { reason: 'done testing' } });
      assert.equal(abortRes.status, 200);
      assert.equal(abortRes.json.status, 'aborted');
    } finally {
      await srv.stop();
      closeStore(store, { checkpoint: false });
    }
  });

  test('W8-BROKER-WB: Broker hosts Workbench via DI and pushes live SSE mutation events', async () => {
    const pfHome = makeTempDir('pf-w8-bwb-home-');
    const repoDir = makeTempDir('pf-w8-bwb-repo-');
    cleanupBrokers.push(pfHome);
    const client = await ensureBrokerConnected(pfHome, BIN_PATH);
    try {
      await client.call('workspace/attach', { rootRealpath: fs.realpathSync(repoDir), name: 'di-demo', isGitRepo: false });
      const wb = await client.call('workbench/ensure', { port: 0 });
      assert.ok(wb.port > 0 && wb.url.includes(`http://localhost:${wb.port}/#token=`));
      const bootToken = wb.url.split('#token=')[1];
      const ex = await rawHttpRequest({ port: wb.port, method: 'POST', path: '/api/auth/exchange', headers: { Host: `localhost:${wb.port}`, Origin: `http://localhost:${wb.port}` }, body: { token: bootToken } });
      assert.equal(ex.status, 200);
      const auth = { Host: `localhost:${wb.port}`, Origin: `http://localhost:${wb.port}`, Authorization: `Bearer ${ex.json.sessionToken}` };

      // Open SSE stream, trigger broker run/orient mutation, verify live mutation frame arrives!
      let gotMutation = false;
      await new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: wb.port, path: '/api/events', headers: auth }, (res) => {
          res.on('data', (buf) => {
            if (buf.toString('utf8').includes('event: mutation')) {
              gotMutation = true;
              res.destroy();
              resolve();
            }
          });
          client.call('run/orient', { workspacePath: repoDir, role: 'solo' }).catch(reject);
        });
        req.on('error', (err) => { if (!gotMutation) reject(err); });
        req.end();
        setTimeout(() => { if (!gotMutation) { req.destroy(); reject(new Error('SSE mutation timeout')); } }, 4000);
      });
      assert.equal(gotMutation, true);
    } finally {
      await client.close();
    }
  });
});
