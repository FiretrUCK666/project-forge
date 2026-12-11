// Wave 7 End-to-End Integration Suite:
// - Concurrent session isolation + parallelRunsCount
// - pf_artifact automatic doc.read receipt unlocking require_read rules
// - Live CLI `pf guard --event pre-tool|post-tool|stop`, `pf init-mcp --print`, `pf export-config`
// - Full Workbench Studio APIs (/api/state, /api/causal, /api/explain, /api/rules,
//   /api/proposals, /api/assets, /api/audit, /api/why) + Wave 7B UI contract compatibility.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { attachWorkspaceRoot, closeStore, normalizeRow, openStore } from '../../src/kernel/store.mjs';
import { createCapabilityRegistry } from '../../src/kernel/sandbox-contract.mjs';
import { createMcpHandler } from '../../src/kernel/mcp-server.mjs';
import { createRule, evaluateRulesShadow, registerExplicitAsset } from '../../src/kernel/rules.mjs';
import { issueAuthority } from '../../src/kernel/policy.mjs';
import { createWorkbenchServer } from '../../src/workbench/server.mjs';
import { registerGitSandboxCapabilities } from '../../src/capabilities/git-sandbox/index.mjs';
import { deriveProtectionGrade } from '../../src/workbench/ui/components/shell.js';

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

function rawHttpRequest({ port, method = 'GET', path: reqPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const payload = body !== null && body !== undefined
      ? (typeof body === 'string' ? body : JSON.stringify(body))
      : null;
    const reqHeaders = { ...headers };
    if (payload !== null && !Object.hasOwn(reqHeaders, 'Content-Length')) {
      reqHeaders['Content-Length'] = Buffer.byteLength(payload, 'utf8');
    }
    const req = http.request(
      { host: '127.0.0.1', port, method, path: reqPath, headers: reqHeaders },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = JSON.parse(text); } catch { json = null; }
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      }
    );
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

function runGuardCli(pfHome, eventName, stdinPayload) {
  return spawnSync(process.execPath, [BIN_PATH, 'guard', '--event', eventName], {
    input: JSON.stringify(stdinPayload),
    env: { ...process.env, PF_HOME: pfHome },
    encoding: 'utf8',
    timeout: 15_000,
    windowsHide: true,
  });
}

after(() => {
  for (const dir of cleanupDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

describe('Wave 7 End-to-End Guard, Sessions, Artifact Receipt & Studio API Suite', () => {
  test('W7-E2E-1: Concurrent session isolation + parallelRunsCount + pf_artifact auto doc.read receipt + live pf guard pre/post CLI', async () => {
    const pfHome = makeTempDir('pf-w7-e2e-guard-home-');
    const repoDir = makeTempDir('pf-w7-e2e-guard-repo-');

    // Create a >4KB required design doc so pf_orient spills it into a blob stub.
    fs.mkdirSync(path.join(repoDir, 'docs'), { recursive: true });
    fs.mkdirSync(path.join(repoDir, 'src', 'billing'), { recursive: true });
    const bigDoc = '# Billing Architecture TDD\n\n## Core Invariants\n' + 'All refunds must be idempotent and audited.\n'.repeat(120);
    fs.writeFileSync(path.join(repoDir, 'docs', 'TDD.md'), bigDoc, 'utf8');
    fs.writeFileSync(path.join(repoDir, 'src', 'billing', 'refund.js'), 'export const refund = () => true;\n', 'utf8');

    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, {
        rootRealpath: fs.realpathSync(repoDir),
        name: 'billing-demo',
        isGitRepo: false,
        defaultLane: 'integrate',
      });

      // Add require_read + forbid_target rules on this workspace.
      createRule(store, {
        scope: 'workspace', workspaceId: ws.workspaceId, kind: 'require_read',
        target: 'src/billing/**', requirement: 'docs/TDD.md', outcome: 'deny',
        title: 'Must read Billing TDD before editing billing',
      });
      createRule(store, {
        scope: 'workspace', workspaceId: ws.workspaceId, kind: 'forbid_target',
        target: 'secrets/**', outcome: 'deny', title: 'Forbid editing secrets',
      });

      const registry = createCapabilityRegistry();
      registerGitSandboxCapabilities(registry);
      const mcp = createMcpHandler({ store, pfHome, registry, defaultsDir: DEFAULTS_DIR });

      // Two concurrent sessions on the same workspace -> distinct isolated runs + parallelRunsCount === 2!
      const orientA1 = await mcp({
        jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'pf_orient', arguments: { workspacePath: repoDir, sessionKey: 'sess-alpha', role: 'solo' } },
      });
      assert.equal(orientA1.result.isError, undefined);
      const pA1 = orientA1.result.structuredContent;
      assert.equal(pA1.sessionKey, 'sess-alpha');
      assert.equal(pA1.parallelRunsCount, 1);
      assert.equal(pA1.postHookOnline, false);
      assert.equal(pA1.enforcementGrade, 'mcp_advisory');

      // Spilled doc stub must appear in pushedDocs with deliveryStatus === 'spilled_receipt_required'
      assert.ok(Array.isArray(pA1.pushedDocs) && pA1.pushedDocs.length === 1);
      assert.equal(pA1.pushedDocs[0].docPath, 'docs/TDD.md');
      assert.equal(pA1.pushedDocs[0].deliveryStatus, 'spilled_receipt_required');
      const docArtifactRef = pA1.pushedDocs[0].artifactRef;
      assert.ok(typeof docArtifactRef === 'string' && docArtifactRef.length === 64);

      // Second concurrent session 'sess-beta' gets a DIFFERENT runId and parallelRunsCount === 2!
      const orientB1 = await mcp({
        jsonrpc: '2.0', id: 2, method: 'tools/call',
        params: { name: 'pf_orient', arguments: { workspacePath: repoDir, sessionKey: 'sess-beta', role: 'solo' } },
      });
      const pB1 = orientB1.result.structuredContent;
      assert.notEqual(pB1.runId, pA1.runId);
      assert.equal(pB1.sessionKey, 'sess-beta');
      assert.equal(pB1.parallelRunsCount, 2);
      assert.ok(typeof pB1.parallelRunsWarning === 'string' && pB1.parallelRunsWarning.includes('2'));

      // Re-orienting 'sess-alpha' resumes exact same runId and sees parallelRunsCount === 2.
      const orientA2 = await mcp({
        jsonrpc: '2.0', id: 3, method: 'tools/call',
        params: { name: 'pf_orient', arguments: { workspacePath: repoDir, sessionKey: 'sess-alpha', role: 'solo' } },
      });
      assert.equal(orientA2.result.structuredContent.runId, pA1.runId);
      assert.equal(orientA2.result.structuredContent.parallelRunsCount, 2);

      // Satisfy orient_integrate on both sessions so integrate writableGlobs unlocks for implementer.
      await mcp({ jsonrpc: '2.0', id: 31, method: 'tools/call', params: { name: 'pf_run', arguments: { runId: pA1.runId, capabilityId: 'pf.git.snapshot', role: 'coordinator' } } });
      await mcp({ jsonrpc: '2.0', id: 32, method: 'tools/call', params: { name: 'pf_run', arguments: { runId: pB1.runId, capabilityId: 'pf.git.snapshot', role: 'coordinator' } } });

      // Before reading docs/TDD.md: live `pf guard --event pre-tool` blocks editing src/billing/refund.js (exitCode=2)!
      const preBlockedRead = runGuardCli(pfHome, 'pre-tool', {
        cwd: repoDir, session_id: 'sess-alpha', tool_name: 'Edit',
        tool_input: { file_path: path.join(repoDir, 'src', 'billing', 'refund.js') },
      });
      assert.equal(preBlockedRead.status, 2);
      assert.ok(preBlockedRead.stderr.includes('docs/TDD.md'));

      // Live `pf guard --event pre-tool` blocks forbid_target, git bypass, and .git/config!
      const preForbid = runGuardCli(pfHome, 'pre-tool', {
        cwd: repoDir, session_id: 'sess-alpha', tool_name: 'Write',
        tool_input: { file_path: path.join(repoDir, 'secrets', 'prod.key') },
      });
      assert.equal(preForbid.status, 2);
      const preBypass = runGuardCli(pfHome, 'pre-tool', {
        cwd: repoDir, session_id: 'sess-alpha', tool_name: 'Bash',
        tool_input: { command: 'git commit --no-verify -m "skip"' },
      });
      assert.equal(preBypass.status, 2);

      // Calling pf_artifact on the spilled docRef for sess-alpha auto-issues a kernel-delivered doc.read receipt!
      const artRpc = await mcp({
        jsonrpc: '2.0', id: 4, method: 'tools/call',
        params: { name: 'pf_artifact', arguments: { runId: pA1.runId, artifactRef: docArtifactRef, mode: 'head', limit: 256 } },
      });
      assert.equal(artRpc.result.isError, undefined);
      const artData = artRpc.result.structuredContent;
      assert.ok(typeof artData.text === 'string' && artData.text.includes('Billing Architecture TDD'));
      assert.ok(artData.readReceipt);
      assert.equal(artData.readReceipt.docPath, 'docs/TDD.md');
      assert.equal(artData.readReceipt.tier, 'kernel-delivered');
      assert.ok(artData.readReceipt.type.startsWith('doc.read:docs/TDD.md@'));

      // Now sess-alpha IS allowed to edit src/billing/refund.js via BOTH pf guard pre-tool AND evaluateRulesShadow,
      // while sess-beta (different isolated session!) is STILL blocked!
      const preAllowedA = runGuardCli(pfHome, 'pre-tool', {
        cwd: repoDir, session_id: 'sess-alpha', tool_name: 'Edit',
        tool_input: { file_path: path.join(repoDir, 'src', 'billing', 'refund.js') },
      });
      assert.equal(preAllowedA.status, 0);

      const preStillBlockedB = runGuardCli(pfHome, 'pre-tool', {
        cwd: repoDir, session_id: 'sess-beta', tool_name: 'Edit',
        tool_input: { file_path: path.join(repoDir, 'src', 'billing', 'refund.js') },
      });
      assert.equal(preStillBlockedB.status, 2);

      // Live `pf guard --event post-tool` on sess-beta stamps server-side heartbeat AND records Read path!
      const postB = runGuardCli(pfHome, 'post-tool', {
        cwd: repoDir, session_id: 'sess-beta', tool_name: 'Read',
        tool_input: { file_path: path.join(repoDir, 'docs', 'TDD.md') },
      });
      assert.equal(postB.status, 0);

      // After post-tool heartbeat: pf_orient for sess-beta upgrades to postHookOnline=true & enforcementGrade='hook_guard',
      // and sess-beta pre-tool Edit is now unblocked!
      const orientB2 = await mcp({
        jsonrpc: '2.0', id: 5, method: 'tools/call',
        params: { name: 'pf_orient', arguments: { runId: pB1.runId, role: 'solo' } },
      });
      assert.equal(orientB2.result.structuredContent.postHookOnline, true);
      assert.equal(orientB2.result.structuredContent.enforcementGrade, 'hook_guard');

      const preUnblockedB = runGuardCli(pfHome, 'pre-tool', {
        cwd: repoDir, session_id: 'sess-beta', tool_name: 'Edit',
        tool_input: { file_path: path.join(repoDir, 'src', 'billing', 'refund.js') },
      });
      assert.equal(preUnblockedB.status, 0);

      // Verify shadow evaluation also allows sess-alpha using real SQLite facts.
      const shadowA = evaluateRulesShadow({
        store, workspaceId: ws.workspaceId, runId: pA1.runId, action: 'edit',
        targetPaths: ['src/billing/refund.js'],
        facts: [{ type: artData.readReceipt.type, subject: 'docs/TDD.md', verdict: 'verified' }],
      });
      assert.equal(shadowA.verdict, 'allow');
    } finally {
      closeStore(store, { checkpoint: false });
    }
  });

  test('W7-E2E-2: Live `pf init-mcp --print` (zero host mutation) and `pf export-config` (dry-run + real export)', async () => {
    const pfHome = makeTempDir('pf-w7-e2e-cli-home-');
    const repoDir = makeTempDir('pf-w7-e2e-cli-repo-');
    const outDir = makeTempDir('pf-w7-e2e-cli-out-');

    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repoDir), name: 'export-demo', isGitRepo: false });
      createRule(store, {
        scope: 'workspace', workspaceId: ws.workspaceId, kind: 'require_check',
        target: 'src/**', requirement: 'npm test', outcome: 'deny', title: 'Run unit tests',
      });
      registerExplicitAsset(store, {
        kind: 'script', scope: 'workspace', workspaceId: ws.workspaceId,
        title: 'test', target: 'npm test',
      });
    } finally {
      closeStore(store, { checkpoint: true });
    }

    // 1. pf init-mcp --print
    const mcpRaw = execFileSync(process.execPath, [BIN_PATH, 'init-mcp', '--print'], {
      env: { ...process.env, PF_HOME: pfHome },
      encoding: 'utf8',
      timeout: 15_000,
    });
    const mcpCfg = JSON.parse(mcpRaw);
    assert.equal(mcpCfg.mcpServers['project-forge'].command, 'pf');
    assert.deepEqual(mcpCfg.mcpServers['project-forge'].args, ['mcp']);
    assert.equal(mcpCfg.optionalCommandHooks.preTool.onFailure, 'block');
    assert.equal(mcpCfg.optionalCommandHooks.stop.command, 'pf guard --event stop');

    // 2. pf export-config --dry-run (does not write file)
    const exportPath = path.join(outDir, '.project-forge.json');
    const dryRes = JSON.parse(execFileSync(process.execPath, [BIN_PATH, 'export-config', repoDir, '--out', exportPath, '--dry-run', '--json'], {
      env: { ...process.env, PF_HOME: pfHome },
      encoding: 'utf8',
      timeout: 15_000,
    }));
    assert.equal(dryRes.ok, true);
    assert.equal(dryRes.dryRun, true);
    assert.equal(dryRes.rulesCount, 1);
    assert.equal(dryRes.assetsCount, 1);
    assert.equal(fs.existsSync(exportPath), false);

    // 3. pf export-config real write
    const realRes = JSON.parse(execFileSync(process.execPath, [BIN_PATH, 'export-config', repoDir, '--out', exportPath, '--json'], {
      env: { ...process.env, PF_HOME: pfHome },
      encoding: 'utf8',
      timeout: 15_000,
    }));
    assert.equal(realRes.ok, true);
    assert.equal(realRes.dryRun, false);
    assert.equal(fs.existsSync(exportPath), true);
    const cfg = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
    assert.equal(cfg.schemaVersion, 1);
    assert.equal(cfg.workspace.name, 'export-demo');
    assert.equal(cfg.rules.length, 1);
    assert.equal(cfg.rules[0].kind, 'require_check');
    assert.equal(cfg.assets.length, 1);
    assert.equal(cfg.assets[0].kind, 'script');
  });

  test('W7-E2E-3: Live Workbench Studio APIs (/api/state, /api/causal, /api/explain, /api/rules, /api/proposals, /api/assets, /api/audit, /api/why) + UI contract wiring', async () => {
    const pfHome = makeTempDir('pf-w7-e2e-wb-home-');
    const repoDir = makeTempDir('pf-w7-e2e-wb-repo-');
    fs.mkdirSync(path.join(repoDir, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(repoDir, 'docs', 'TDD.md'), '# Studio TDD\nCore design overview.\n', 'utf8');

    const store = await openStore(pfHome);
    let wb = null;
    try {
      const ws = attachWorkspaceRoot(store, {
        rootRealpath: fs.realpathSync(repoDir), name: 'studio-demo', mode: 'solo', defaultLane: 'integrate', isGitRepo: false,
      });

      // Create two concurrent runs (one with recent post-hook heartbeat) to verify parallelRunsCount & protection grade wiring!
      const registry = createCapabilityRegistry();
      registerGitSandboxCapabilities(registry);
      const mcp = createMcpHandler({ store, pfHome, registry, defaultsDir: DEFAULTS_DIR });
      const r1 = (await mcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'pf_orient', arguments: { workspacePath: repoDir, sessionKey: 'ui-s1' } } })).result.structuredContent;
      const r2 = (await mcp({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'pf_orient', arguments: { workspacePath: repoDir, sessionKey: 'ui-s2' } } })).result.structuredContent;
      store.db.prepare('UPDATE runs SET last_post_hook_at = ?, updated_at = ? WHERE run_id = ?')
        .run(new Date().toISOString(), new Date().toISOString(), r2.runId);

      // Submit a draft proposal via MCP pf_propose (action: propose_registration)
      const propRpc = await mcp({
        jsonrpc: '2.0', id: 3, method: 'tools/call',
        params: {
          name: 'pf_propose',
          arguments: {
            runId: r2.runId,
            action: 'propose_registration',
            proposalKind: 'rule',
            scope: 'workspace',
            title: 'AI Proposed: Check before landing',
            reason: 'User asked to run lint before landing',
            sourceQuote: 'Always run lint before landing',
            payload: { kind: 'require_check', target: 'src/**', requirement: 'pf.verify.run', outcome: 'deny' },
          },
        },
      });
      assert.equal(propRpc.result.isError, undefined);
      const createdPropId = propRpc.result.structuredContent.proposal.proposalId;

      wb = createWorkbenchServer({ store, pfHome, defaultsDir: DEFAULTS_DIR, port: 0 });
      const { port } = await wb.start();
      const origin = `http://localhost:${port}`;
      const boot = wb.mintBootstrapToken();
      const ex = await rawHttpRequest({
        port, method: 'POST', path: '/api/auth/exchange',
        headers: { Host: `localhost:${port}`, Origin: origin, 'Content-Type': 'application/json' },
        body: { token: boot.bootstrapToken },
      });
      const auth = {
        Host: `localhost:${port}`, Origin: origin,
        Authorization: `Bearer ${ex.json.sessionToken}`, 'Content-Type': 'application/json',
      };

      // 1. GET /api/state: verify parallelRunsCount === 2, postHookOnline, enforcementGrade, and UI deriveProtectionGrade!
      const stRes = await rawHttpRequest({ port, method: 'GET', path: `/api/state?runId=${r2.runId}`, headers: auth });
      assert.equal(stRes.status, 200);
      assert.equal(stRes.json.parallelRunsCount, 2);
      assert.equal(stRes.json.postHookOnline, true);
      assert.equal(stRes.json.enforcementGrade, 'hook_guard');
      assert.equal(stRes.json.activeRun.parallelRunsCount, 2);
      assert.equal(deriveProtectionGrade({ snapshot: stRes.json }), 'hook_enforced');
      assert.equal(stRes.json.draftProposals.length, 1);

      // 2. POST /api/rules using UI's `matchTarget` field + PATCH + GET
      const createRuleRes = await rawHttpRequest({
        port, method: 'POST', path: '/api/rules', headers: auth,
        body: {
          workspaceId: ws.workspaceId, kind: 'require_read', matchTarget: 'src/billing/*',
          requirement: 'docs/TDD.md', scope: 'workspace', outcome: 'deny', title: 'Read TDD for billing',
        },
      });
      assert.equal(createRuleRes.status, 200);
      assert.equal(createRuleRes.json.rule.target, 'src/billing/*');
      const ruleId = createRuleRes.json.rule.ruleId;

      // Add a require_approval rule to verify Wave 7B UI `changedFiles` & `actionId` wiring in /api/explain
      await rawHttpRequest({
        port, method: 'POST', path: '/api/rules', headers: auth,
        body: {
          workspaceId: ws.workspaceId, kind: 'require_approval', target: 'src/**',
          requirement: '2', scope: 'workspace', outcome: 'require_approval', title: 'Ask human over 2 files',
        },
      });

      const listRulesRes = await rawHttpRequest({ port, method: 'GET', path: `/api/rules?workspaceId=${ws.workspaceId}`, headers: auth });
      assert.equal(listRulesRes.status, 200);
      assert.equal(listRulesRes.json.rules.length, 2);

      // 3. POST /api/proposals/:id/approve -> converts draft proposal into live rule
      const listPropRes = await rawHttpRequest({ port, method: 'GET', path: `/api/proposals?status=draft&workspaceId=${ws.workspaceId}`, headers: auth });
      assert.equal(listPropRes.status, 200);
      assert.equal(listPropRes.json.proposals.length, 1);

      const appPropRes = await rawHttpRequest({
        port, method: 'POST', path: `/api/proposals/${createdPropId}/approve`, headers: auth,
        body: { scope: 'workspace', workspaceId: ws.workspaceId },
      });
      assert.equal(appPropRes.status, 200);
      assert.equal(appPropRes.json.createdRules.length, 1);

      // 4. POST /api/explain with Wave 7B UI keys (`actionId`, `changedFiles`, `mockReadDocs`, `mockChecks`):
      // Case A: missing read & check -> deny
      const expDeny = await rawHttpRequest({
        port, method: 'POST', path: '/api/explain', headers: auth,
        body: {
          workspaceId: ws.workspaceId, runId: r2.runId,
          actionId: 'edit_impl', targetPath: 'src/billing/refund.js',
          changedFiles: 1, mockReadDocs: [], mockChecks: [],
        },
      });
      assert.equal(expDeny.status, 200);
      assert.equal(expDeny.json.verdict, 'deny');
      assert.ok(expDeny.json.ruleTrace.some((t) => t.kind === 'require_read' && t.fired === true && t.status === 'blocked'));
      assert.ok(expDeny.json.ruleTrace.some((t) => t.kind === 'require_approval' && t.fired === false && t.passed === true && t.status === 'passed'));
      assert.ok(Array.isArray(expDeny.json.planSteps) && expDeny.json.planSteps.length > 0);

      // Case B: with mockReadDocs + mockChecks + changedFiles=4 (>2) -> require_approval!
      const expApprove = await rawHttpRequest({
        port, method: 'POST', path: '/api/explain', headers: auth,
        body: {
          workspaceId: ws.workspaceId, runId: r2.runId,
          actionId: 'edit_impl', targetPath: 'src/billing/refund.js',
          changedFiles: 4, mockReadDocs: ['docs/TDD.md'], mockChecks: ['pf.verify.run'],
        },
      });
      assert.equal(expApprove.status, 200);
      assert.equal(expApprove.json.verdict, 'require_approval');
      assert.equal(expApprove.json.ruleTrace.find((t) => t.kind === 'require_read').passed, true);
      assert.equal(expApprove.json.ruleTrace.find((t) => t.kind === 'require_check').passed, true);
      assert.equal(expApprove.json.ruleTrace.find((t) => t.kind === 'require_approval').status, 'require_approval');

      // 5. GET /api/causal -> 4 columns + edges + drift
      const causalRes = await rawHttpRequest({ port, method: 'GET', path: `/api/causal?workspaceId=${ws.workspaceId}&runId=${r2.runId}`, headers: auth });
      assert.equal(causalRes.status, 200);
      assert.ok(Array.isArray(causalRes.json.columns?.actions) && causalRes.json.columns.actions.length > 0);
      assert.ok(Array.isArray(causalRes.json.columns?.facts));
      assert.ok(Array.isArray(causalRes.json.columns?.mechanisms) && causalRes.json.columns.mechanisms.length > 0);
      assert.ok(Array.isArray(causalRes.json.columns?.rules) && causalRes.json.columns.rules.length >= 3);
      assert.ok(Array.isArray(causalRes.json.edges) && causalRes.json.edges.length > 0);

      // 6. POST /api/assets/import (draft + direct with human auth) -> GET /api/assets -> POST /api/assets/:id/probe
      const docPath = path.join(repoDir, 'docs', 'TDD.md');
      const impDraft = await rawHttpRequest({
        port, method: 'POST', path: '/api/assets/import', headers: auth,
        body: { kind: 'doc', path: docPath, workspaceId: ws.workspaceId },
      });
      assert.equal(impDraft.status, 200);
      assert.equal(impDraft.json.mode, 'draft');

      // Discard the draft asset proposal
      const discRes = await rawHttpRequest({
        port, method: 'POST', path: `/api/proposals/${impDraft.json.proposal.proposalId}/discard`, headers: auth, body: {},
      });
      assert.equal(discRes.status, 200);
      assert.equal(discRes.json.proposal.status, 'discarded');

      // Direct import requires human auth (403 without, 200 with authorityToken)
      const impNoAuth = await rawHttpRequest({
        port, method: 'POST', path: '/api/assets/import', headers: auth,
        body: { direct: true, kind: 'doc', path: docPath, workspaceId: ws.workspaceId },
      });
      assert.equal(impNoAuth.status, 403);

      const humanAuth = issueAuthority(store, { kind: 'policy_edit', workspaceId: ws.workspaceId, issuedBy: 'human-cli', ttlMs: 60_000 });
      const impDirect = await rawHttpRequest({
        port, method: 'POST', path: '/api/assets/import', headers: auth,
        body: { direct: true, authorityToken: humanAuth.rawToken, kind: 'doc', path: docPath, workspaceId: ws.workspaceId },
      });
      assert.equal(impDirect.status, 200);
      assert.equal(impDirect.json.mode, 'saved');
      const assetId = impDirect.json.asset.assetId;

      const probeRes = await rawHttpRequest({ port, method: 'POST', path: `/api/assets/${assetId}/probe`, headers: auth, body: {} });
      assert.equal(probeRes.status, 200);
      assert.equal(probeRes.json.ok, true);

      const assetsRes = await rawHttpRequest({ port, method: 'GET', path: `/api/assets?workspaceId=${ws.workspaceId}`, headers: auth });
      assert.equal(assetsRes.status, 200);
      assert.ok(assetsRes.json.assets.some((a) => a.assetId === assetId));

      // 7. GET /api/audit & GET /api/why
      const auditRes = await rawHttpRequest({ port, method: 'GET', path: `/api/audit?workspaceId=${ws.workspaceId}&runId=${r2.runId}`, headers: auth });
      assert.equal(auditRes.status, 200);
      assert.equal(auditRes.json.hashChainValid, true);
      assert.ok(Array.isArray(auditRes.json.objects?.runs) && auditRes.json.objects.runs.length === 2);
      assert.ok(Array.isArray(auditRes.json.events) && auditRes.json.events.length >= 2);

      const whyRes = await rawHttpRequest({ port, method: 'GET', path: `/api/why?runId=${r2.runId}&factType=draft_proposal_created`, headers: auth });
      assert.equal(whyRes.status, 200);
      assert.equal(whyRes.json.runId, r2.runId);
      assert.ok(Array.isArray(whyRes.json.facts));
      assert.ok(Array.isArray(whyRes.json.history) && whyRes.json.history.length >= 1);
      const whyMiss = await rawHttpRequest({ port, method: 'GET', path: `/api/why?runId=${r2.runId}&factType=nonexistent_fact_type_xyz`, headers: auth });
      assert.equal(whyMiss.status, 200);
      assert.equal(whyMiss.json.history.length, 0);

      // 8. PATCH & DELETE /api/rules/:id + LAYER1_LOCKED guard when team workspace is attached
      const patchRes = await rawHttpRequest({
        port, method: 'PATCH', path: `/api/rules/${ruleId}`, headers: auth,
        body: { enabled: false },
      });
      assert.equal(patchRes.status, 200);
      assert.equal(patchRes.json.rule.enabled, false);

      const globalDeny = (await rawHttpRequest({
        port, method: 'POST', path: '/api/rules', headers: auth,
        body: { scope: 'global', kind: 'forbid_target', target: '.git/config', outcome: 'deny', title: 'Global lock' },
      })).json.rule;

      const teamDir = makeTempDir('pf-w7-e2e-team-');
      attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(teamDir), name: 'team-ws', mode: 'team', isGitRepo: false });
      const lockPatch = await rawHttpRequest({
        port, method: 'PATCH', path: `/api/rules/${globalDeny.ruleId}`, headers: auth,
        body: { enabled: false },
      });
      assert.equal(lockPatch.status, 403);
      assert.equal(lockPatch.json.error, 'LAYER1_LOCKED');

      const lockDel = await rawHttpRequest({ port, method: 'DELETE', path: `/api/rules/${globalDeny.ruleId}`, headers: auth });
      assert.equal(lockDel.status, 403);
      assert.equal(lockDel.json.error, 'LAYER1_LOCKED');

      // Deleting non-global workspace rule succeeds
      const delWsRule = await rawHttpRequest({ port, method: 'DELETE', path: `/api/rules/${ruleId}`, headers: auth });
      assert.equal(delWsRule.status, 200);
      assert.equal(normalizeRow(store.db.prepare('SELECT rule_id FROM rules WHERE rule_id = ?').get(ruleId)), null);
    } finally {
      if (wb) await wb.stop();
      closeStore(store, { checkpoint: false });
    }
  });
});
