// Wave 9 End-to-End Unification, Cross-Host Skill Delivery, Per-Run Templates & Preflight Suite.
// Covers all 6 Wave 9.1 runtime bugfixes plus all Wave 9.2 capabilities with zero mocks.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { attachWorkspaceRoot, closeStore, normalizeRow, openStore } from '../../src/kernel/store.mjs';
import { ensureBrokerConnected, tryBrokerCall } from '../../src/kernel/broker.mjs';
import { parseSkillFrontmatter, resolvePortableSkill } from '../../src/kernel/doc-delivery.mjs';
import { NODE_SCHEMA_FIELDS } from '../../src/kernel/graph.mjs';
import { createMcpHandler, SERVER_INSTRUCTIONS, STATIC_TOOLS } from '../../src/kernel/mcp-server.mjs';
import { createInterrupt, issueAuthority, listActiveApprovals, resolveInterruptWithApproval } from '../../src/kernel/policy.mjs';
import { createRule, deleteExplicitAsset, evaluateRules, listExplicitAssets, registerExplicitAsset } from '../../src/kernel/rules.mjs';
import { createCapabilityRegistry } from '../../src/kernel/sandbox-contract.mjs';
import { registerGitSandboxCapabilities } from '../../src/capabilities/git-sandbox/index.mjs';
import { registerVerifyGatesCapabilities } from '../../src/capabilities/verify-gates/index.mjs';
import { mapObservedTool, matchesWritableGlobs } from '../../src/guard/shared-gate.mjs';
import { createWorkbenchServer } from '../../src/workbench/server.mjs';
import { buildSpecFromBlocks } from '../../src/workbench/ui/views/view-builder.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BIN_PATH = path.join(ROOT, 'bin', 'pf.mjs');
const DEFAULTS_DIR = path.join(ROOT, 'src', 'defaults');
const V7_KIT_SKILLS = path.resolve(ROOT, '..', '..', 'kit', 'skills');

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

function initGitRepo(repoDir) {
  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.email', 'w9@example.com'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['config', 'user.name', 'Wave9 Tester'], { cwd: repoDir, stdio: 'pipe' });
  fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(repoDir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(repoDir, 'src', 'app.mjs'), 'export const x = 1;\n', 'utf8');
  fs.writeFileSync(path.join(repoDir, 'docs', 'GUIDE.md'), '# Guide\nRead carefully.\n', 'utf8');
  execFileSync('git', ['add', '-A'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: repoDir, stdio: 'pipe' });
  execFileSync('git', ['checkout', '-b', 'feat/w9'], { cwd: repoDir, stdio: 'pipe' });
}

function runPf(pfHome, args, cwd = ROOT) {
  return execFileSync(process.execPath, [BIN_PATH, ...args], {
    cwd, env: { ...process.env, PF_HOME: pfHome, PF_BROKER_IDLE_MS: '60000' }, encoding: 'utf8', timeout: 20_000,
  });
}

function runGuardCli(pfHome, eventName, stdinPayload) {
  return spawnSync(process.execPath, [BIN_PATH, 'guard', '--event', eventName], {
    input: JSON.stringify(stdinPayload),
    env: { ...process.env, PF_HOME: pfHome, PF_BROKER_IDLE_MS: '60000' },
    encoding: 'utf8', timeout: 10_000, windowsHide: true,
  });
}

function rawHttpRequest({ port, method = 'GET', path: reqPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const payload = body !== null && body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : null;
    const reqHeaders = { ...headers };
    if (payload !== null && !Object.hasOwn(reqHeaders, 'Content-Length')) reqHeaders['Content-Length'] = Buffer.byteLength(payload, 'utf8');
    if (payload !== null && !Object.hasOwn(reqHeaders, 'Content-Type')) reqHeaders['Content-Type'] = 'application/json';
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

async function startAuthedWorkbench(store, pfHome, registry) {
  const srv = createWorkbenchServer({ store, pfHome, defaultsDir: DEFAULTS_DIR, registry, port: 0 });
  const { port } = await srv.start();
  const boot = srv.mintBootstrapToken();
  const ex = await rawHttpRequest({
    port, method: 'POST', path: '/api/auth/exchange',
    headers: { Host: `localhost:${port}`, Origin: `http://localhost:${port}` },
    body: { token: boot.bootstrapToken },
  });
  assert.equal(ex.status, 200);
  const auth = { Host: `localhost:${port}`, Origin: `http://localhost:${port}`, Authorization: `Bearer ${ex.json.sessionToken}` };
  return { srv, port, auth, unlockCode: ex.json.unlockCode };
}

async function callMcp(handler, name, args) {
  return handler({ jsonrpc: '2.0', id: Math.random(), method: 'tools/call', params: { name, arguments: args } });
}

after(async () => {
  for (const h of cleanupBrokers) {
    try { await tryBrokerCall(h, 'broker/shutdown', {}, 400); } catch {}
  }
  await new Promise((r) => setTimeout(r, 120));
  for (const d of cleanupDirs) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
  }
});

describe('Wave 9.1 Fixes + Wave 9.2 Skill Delivery, Per-Run Templates & Preflight E2E', () => {
  test('W9-1: All 6 Wave 9.1 runtime bugfixes end-to-end', async () => {
    const pfHome = makeTempDir('pf-w9-1-home-');
    const repoDir = makeTempDir('pf-w9-1-repo-');
    cleanupBrokers.push(pfHome);
    initGitRepo(repoDir);

    // 1. Live broker RPC guard/post-tool + guard/stop-check via pf guard CLI
    const client = await ensureBrokerConnected(pfHome, BIN_PATH);
    let wsId;
    let runId;
    try {
      const att = await client.call('workspace/attach', { rootRealpath: fs.realpathSync(repoDir), name: 'w9-1', defaultLane: 'integrate', isGitRepo: true });
      wsId = att.workspaceId;
      const o = await client.call('run/orient', { workspacePath: repoDir, sessionKey: 'w9-s1', role: 'coordinator' });
      runId = o.structuredContent.runId;
    } finally {
      await client.close();
    }

    const postRes = runGuardCli(pfHome, 'post-tool', {
      cwd: repoDir, session_id: 'w9-s1', tool_name: 'Read',
      tool_input: { file_path: path.join(repoDir, 'docs', 'GUIDE.md') },
    });
    assert.equal(postRes.status, 0);

    const stopBlocked = runGuardCli(pfHome, 'stop', { cwd: repoDir, session_id: 'w9-s1' });
    assert.equal(stopBlocked.status, 2);

    // Verify broker guard/post-tool emitted observed:read & last_post_hook_at
    const store = await openStore(pfHome);
    try {
      const runRow = normalizeRow(store.db.prepare('SELECT last_post_hook_at, files_read_json FROM runs WHERE run_id = ?').get(runId));
      assert.ok(runRow.last_post_hook_at);
      assert.ok(JSON.parse(runRow.files_read_json).includes('docs/GUIDE.md'));

      // 2. listActiveApprovals includes parsed scope (allowing split_drop_failing approval matching)
      const intr = createInterrupt(store, {
        workspaceId: wsId, runId, kind: 'split_drop_failing', dedupKey: 'split:w9',
        challengeTuple: { runId, action: 'split_run', droppedFailing: ['src/bad.mjs'] },
        machineTruth: { droppedFailing: ['src/bad.mjs'] }, aiClaim: { reason: 'split' },
      });
      resolveInterruptWithApproval(store, intr.shortCode, { approved: true, actor: 'human-lead', reason: 'ok' });
      const activeApps = listActiveApprovals(store, runId);
      assert.equal(activeApps.length, 1);
      assert.equal(activeApps[0].scope.kind, 'split_drop_failing');
      assert.deepEqual(activeApps[0].scope.challengeTuple.droppedFailing, ['src/bad.mjs']);

      // 3. Partial override preserves base factory nodes in pf-guard & workbench sequential patches
      const reg = createCapabilityRegistry();
      const gp = registerGitSandboxCapabilities(reg);
      registerVerifyGatesCapabilities(reg, gp);
      const wb = await startAuthedWorkbench(store, pfHome, reg);
      try {
        const p1 = await rawHttpRequest({
          port: wb.port, method: 'POST', path: '/api/overrides/integrate-feature', headers: wb.auth,
          body: { patch: { nodes: { orient_integrate: { description: 'Step 1 custom' } } } },
        });
        assert.equal(p1.status, 200);
        const p2 = await rawHttpRequest({
          port: wb.port, method: 'POST', path: '/api/overrides/integrate-feature', headers: wb.auth,
          body: { patch: { nodes: { edit_impl: { description: 'Step 2 custom' } } } },
        });
        assert.equal(p2.status, 200);
        assert.equal(p2.json.merged.nodes.orient_integrate.description, 'Step 1 custom');
        assert.equal(p2.json.merged.nodes.edit_impl.description, 'Step 2 custom');
        assert.ok(p2.json.merged.nodes.verify_code, 'Base node verify_code must be preserved');
      } finally {
        await wb.srv.stop();
      }

      // pf-guard must still enforce unoriented edit against integrate-feature base graph with partial override
      const preGuardBlocked = runGuardCli(pfHome, 'pre-tool', {
        cwd: repoDir, session_id: 'w9-s1', tool_name: 'Edit',
        tool_input: { file_path: path.join(repoDir, 'src', 'app.mjs') },
      });
      assert.equal(preGuardBlocked.status, 2);

      // 4. checkRunSatisfied honors n.when + 5. pf_run node.input merge + 6. explicit unbound slot -> PF_E_SLOT_UNBOUND
      fs.mkdirSync(path.join(pfHome, 'workflows'), { recursive: true });
      const whenSlotSpec = {
        id: 'w9-when-slot', version: '8.0.0', lane: 'draft',
        nodes: {
          orient: { kind: 'atomic', capabilityId: 'pf.git.snapshot', order: 10, role: 'solo', sandboxMode: 'read-only', emits: ['pf.draft.oriented'] },
          lint_check: {
            kind: 'atomic', capabilityId: 'pf.verify.run', order: 20, role: 'solo', sandboxMode: 'read-only',
            dependsOn: ['orient'], input: { slot: 'slot:lint' }, emits: ['pf.verify.code_ok'],
          },
          high_risk_only: {
            kind: 'atomic', capabilityId: 'pf.verify.hygiene_and_secrets', order: 30, role: 'solo', sandboxMode: 'read-only',
            dependsOn: ['lint_check'], when: { op: 'eq', field: 'riskTier', value: 'high' }, emits: ['pf.verify.hygiene_ok'],
          },
        },
        invariants: [{ id: 'inv_code', factType: 'pf.verify.code_ok', capabilityId: 'pf.verify.run', waivable: false }],
      };
      fs.writeFileSync(path.join(pfHome, 'workflows', 'w9-when-slot.loop.json'), JSON.stringify(whenSlotSpec, null, 2), 'utf8');
      store.db.prepare('UPDATE workspaces SET config_json = ? WHERE workspace_id = ?')
        .run(JSON.stringify({ slots: { test: `${process.execPath} -e process.exit(0)` } }), wsId);

      const mcp = createMcpHandler({ store, pfHome, registry: reg, defaultsDir: DEFAULTS_DIR });
      const ow = await callMcp(mcp, 'pf_orient', { workspacePath: repoDir, sessionKey: 'w9-when', workflowId: 'w9-when-slot', lane: 'draft', role: 'solo' });
      const wRunId = ow.result.structuredContent.runId;
      await callMcp(mcp, 'pf_run', { runId: wRunId, capabilityId: 'pf.git.snapshot', role: 'solo' });

      // Explicit unbound slot:lint MUST fail with PF_E_SLOT_UNBOUND even though slots.test is bound!
      const unboundRes = await callMcp(mcp, 'pf_run', { runId: wRunId, capabilityId: 'pf.verify.run', nodeId: 'lint_check', role: 'solo' });
      assert.equal(unboundRes.result.structuredContent.verdict, 'failed');
      const factsAfterFail = store.db.prepare('SELECT payload_json FROM facts WHERE run_id = ? AND verdict = ? ORDER BY created_at DESC LIMIT 1').get(wRunId, 'failed');
      assert.equal(JSON.parse(factsAfterFail.payload_json).code, 'PF_E_SLOT_UNBOUND');

      // Bind slots.lint -> pf_run merges node.input.slot automatically & checkRunSatisfied skips false n.when -> completed!
      store.db.prepare('UPDATE workspaces SET config_json = ? WHERE workspace_id = ?')
        .run(JSON.stringify({ slots: { test: `${process.execPath} -e process.exit(0)`, lint: `${process.execPath} -e process.exit(0)` } }), wsId);
      const boundRes = await callMcp(mcp, 'pf_run', { runId: wRunId, capabilityId: 'pf.verify.run', role: 'solo' });
      assert.equal(boundRes.result.structuredContent.verdict, 'verified');
      const doneRow = normalizeRow(store.db.prepare('SELECT status FROM runs WHERE run_id = ?').get(wRunId));
      assert.equal(doneRow.status, 'completed');
    } finally {
      closeStore(store, { checkpoint: false });
    }
  });

  test('W9-2A: YAML --- frontmatter parser + POST /api/assets/import bulk (v7 kit/skills) & single skill idempotency', async () => {
    const crlfSkill = '---\r\nname: sample-crlf\r\ndescription: |\r\n  Line one\r\n  Line two\r\nmetadata:\r\n  script: "node .agents/skills/sample-crlf/scripts/run.mjs"\r\n  order: 15\r\n---\r\n\r\n# Sample CRLF Skill\r\n\r\nBody text.\r\n';
    const parsedCrlf = parseSkillFrontmatter(crlfSkill, 'fallback');
    assert.equal(parsedCrlf.hasFrontmatter, true);
    assert.equal(parsedCrlf.name, 'sample-crlf');
    assert.equal(parsedCrlf.title, 'Sample CRLF Skill');
    assert.equal(parsedCrlf.description, 'Line one\nLine two');
    assert.equal(parsedCrlf.frontmatter.metadata.order, 15);
    assert.ok(parsedCrlf.body.startsWith('# Sample CRLF Skill'));

    const pfHome = makeTempDir('pf-w9-2a-home-');
    const repoDir = makeTempDir('pf-w9-2a-repo-');
    const singleSkillDir = makeTempDir('pf-w9-single-skill-');
    const skillSub = path.join(singleSkillDir, 'custom-crlf');
    fs.mkdirSync(path.join(skillSub, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(skillSub, 'SKILL.md'), crlfSkill.replaceAll('sample-crlf', 'custom-crlf'), 'utf8');
    fs.writeFileSync(path.join(skillSub, 'scripts', 'run.mjs'), 'console.log("ok");\n', 'utf8');

    const store = await openStore(pfHome);
    const ws = attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repoDir), name: 'import-ws', isGitRepo: false });
    const reg = createCapabilityRegistry();
    const wb = await startAuthedWorkbench(store, pfHome, reg);
    try {
      // 1. Single skill directory import with CRLF + script binding check
      const hum1 = issueAuthority(store, { kind: 'policy_edit', workspaceId: ws.workspaceId, issuedBy: 'human-cli', ttlMs: 60_000 });
      const impSingle = await rawHttpRequest({
        port: wb.port, method: 'POST', path: '/api/assets/import', headers: wb.auth,
        body: { direct: true, authorityToken: hum1.rawToken, kind: 'skill', path: skillSub, workspaceId: ws.workspaceId },
      });
      assert.equal(impSingle.status, 200);
      assert.equal(impSingle.json.mode, 'saved');
      assert.equal(impSingle.json.asset.metadata.skillId, 'custom-crlf');
      assert.equal(impSingle.json.asset.metadata.scriptBindings.bindingsValid, true);
      const probeSingle = await rawHttpRequest({ port: wb.port, method: 'POST', path: `/api/assets/${impSingle.json.asset.assetId}/probe`, headers: wb.auth, body: {} });
      assert.equal(probeSingle.status, 200);
      assert.equal(probeSingle.json.ok, true);
      assert.equal(probeSingle.json.drifted, false);

      // 2. Self-contained bulk parent directory import (3 realistic skills with SKILL.md + scripts/*.mjs)
      const bulkSkillsDir = path.join(makeTempDir('pf-w9-bulk-'), 'skills');
      for (const sk of ['bulk-alpha', 'bulk-beta', 'bulk-gamma']) {
        const sdir = path.join(bulkSkillsDir, sk);
        fs.mkdirSync(path.join(sdir, 'scripts'), { recursive: true });
        fs.writeFileSync(path.join(sdir, 'scripts', 'run.mjs'), 'console.log("ok");\n', 'utf8');
        fs.writeFileSync(path.join(sdir, 'SKILL.md'), `---\nname: ${sk}\ndescription: Bulk ${sk}\nmetadata:\n  script: node scripts/run.mjs\n---\n# ${sk}\n`, 'utf8');
      }
      const draftBulk = await rawHttpRequest({
        port: wb.port, method: 'POST', path: '/api/assets/import', headers: wb.auth,
        body: { kind: 'skill', path: bulkSkillsDir, workspaceId: ws.workspaceId },
      });
      assert.equal(draftBulk.status, 200);
      assert.equal(draftBulk.json.mode, 'draft');
      assert.equal(draftBulk.json.count, 3);
      const hum2 = issueAuthority(store, { kind: 'policy_edit', workspaceId: ws.workspaceId, issuedBy: 'human-cli', ttlMs: 60_000 });
      const appBulk = await rawHttpRequest({
        port: wb.port, method: 'POST', path: `/api/proposals/${draftBulk.json.proposal.proposalId}/approve`,
        headers: wb.auth, body: { authorityToken: hum2.rawToken, workspaceId: ws.workspaceId },
      });
      assert.equal(appBulk.status, 200);
      assert.equal(appBulk.json.createdAssets.length, 3);

      // Re-import directly -> strictly idempotent (still 3 bulk + 1 single = 4 total, same assetIds!)
      const hum3 = issueAuthority(store, { kind: 'policy_edit', workspaceId: ws.workspaceId, issuedBy: 'human-cli', ttlMs: 60_000 });
      const directBulk = await rawHttpRequest({
        port: wb.port, method: 'POST', path: '/api/assets/import', headers: wb.auth,
        body: { direct: true, authorityToken: hum3.rawToken, kind: 'skill', path: bulkSkillsDir, workspaceId: ws.workspaceId, copyToPfHome: true },
      });
      assert.equal(directBulk.status, 200);
      assert.equal(directBulk.json.count, 3);
      for (const a of directBulk.json.assets) {
        assert.equal(a.metadata.scriptBindings.bindingsValid, true, `Expected valid script binding for ${a.metadata.skillId}`);
        assert.ok(a.metadata.sha256 && a.metadata.sha256.length === 64);
      }
      const allSkills = listExplicitAssets(store, { kind: 'skill', workspaceId: ws.workspaceId });
      assert.equal(allSkills.length, 4);
      assert.equal(fs.existsSync(path.join(pfHome, 'skills', 'bulk-alpha', 'SKILL.md')), true);

      // Also verify relative path import resolves against workspace root and unsafe skillId fails
      fs.mkdirSync(path.join(repoDir, 'docs'), { recursive: true });
      fs.writeFileSync(path.join(repoDir, 'docs', 'REL_NOTE.md'), '# Relative Doc\n', 'utf8');
      const hum4 = issueAuthority(store, { kind: 'policy_edit', workspaceId: ws.workspaceId, issuedBy: 'human-cli', ttlMs: 60_000 });
      const relDoc = await rawHttpRequest({
        port: wb.port, method: 'POST', path: '/api/assets/import', headers: wb.auth,
        body: { direct: true, authorityToken: hum4.rawToken, kind: 'doc', path: 'docs/REL_NOTE.md', workspaceId: ws.workspaceId },
      });
      assert.equal(relDoc.status, 200);
      assert.equal(relDoc.json.asset.target, fs.realpathSync(path.join(repoDir, 'docs', 'REL_NOTE.md')));

      if (fs.existsSync(V7_KIT_SKILLS)) {
        const probeKit = await rawHttpRequest({
          port: wb.port, method: 'POST', path: '/api/assets/import', headers: wb.auth,
          body: { kind: 'skill', path: V7_KIT_SKILLS, workspaceId: ws.workspaceId },
        });
        assert.equal(probeKit.status, 200);
        assert.equal(probeKit.json.count, 8);
      }
    } finally {
      await wb.srv.stop();
      closeStore(store, { checkpoint: false });
    }
  });

  test('W9-2B: Unified pf_orient + pf_artifact inline & spill skill.loaded + require_skill @sha + STATIC_TOOLS schema', async () => {
    assert.equal(STATIC_TOOLS.length, 5);
    assert.ok(STATIC_TOOLS[0].inputSchema.properties.workflowId);
    assert.ok(STATIC_TOOLS[0].inputSchema.properties.forceNewRun);
    assert.ok(STATIC_TOOLS[0].inputSchema.properties.activeSkills);
    assert.ok(STATIC_TOOLS[0].inputSchema.properties.targetPaths);
    assert.ok(STATIC_TOOLS[3].inputSchema.properties.action.enum.includes('abort_run'));

    const pfHome = makeTempDir('pf-w9-2b-home-');
    const repoDir = makeTempDir('pf-w9-2b-repo-');
    initGitRepo(repoDir);

    // Tiered skill precedence test: explicit_asset -> PF_HOME/skills -> .agents/skills
    const wsTierDir = path.join(repoDir, '.agents', 'skills', 'tiered-sk');
    fs.mkdirSync(wsTierDir, { recursive: true });
    fs.writeFileSync(path.join(wsTierDir, 'SKILL.md'), '---\nname: tiered-sk\n---\n# Workspace Tier\n', 'utf8');
    const pfTierDir = path.join(pfHome, 'skills', 'tiered-sk');
    fs.mkdirSync(pfTierDir, { recursive: true });
    fs.writeFileSync(path.join(pfTierDir, 'SKILL.md'), '---\nname: tiered-sk\n---\n# PF_HOME Tier\n', 'utf8');

    // Inline skill (<3KB) in PF_HOME & Spilled skill (>3KB) in workspace .agents/skills
    fs.mkdirSync(path.join(pfHome, 'skills', 'inline-sk'), { recursive: true });
    const inlineBody = '---\nname: inline-sk\ndescription: Small skill\n---\n# Inline Skill\nShort guide.\n';
    fs.writeFileSync(path.join(pfHome, 'skills', 'inline-sk', 'SKILL.md'), inlineBody, 'utf8');
    const inlineSha = crypto.createHash('sha256').update(inlineBody, 'utf8').digest('hex');

    fs.mkdirSync(path.join(repoDir, '.agents', 'skills', 'big-sk'), { recursive: true });
    const bigBody = '---\nname: big-sk\ndescription: Large spilled skill\n---\n# Big Spilled Skill\n' + 'Strict verification rule line.\n'.repeat(160);
    assert.ok(Buffer.byteLength(bigBody, 'utf8') > 3072);
    fs.writeFileSync(path.join(repoDir, '.agents', 'skills', 'big-sk', 'SKILL.md'), bigBody, 'utf8');
    const bigSha = crypto.createHash('sha256').update(bigBody, 'utf8').digest('hex');

    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repoDir), isGitRepo: true, defaultLane: 'draft' });

      // Check resolution precedence: explicit_asset -> PF_HOME/skills -> .agents/skills
      const expAst = registerExplicitAsset(store, { kind: 'skill', scope: 'workspace', workspaceId: ws.workspaceId, title: 'tiered-sk', target: 'tiered-sk', metadata: { skillId: 'tiered-sk', content: '---\nname: tiered-sk\n---\n# Explicit Tier\n' } });
      assert.equal(resolvePortableSkill(store, pfHome, repoDir, 'tiered-sk', ws.workspaceId).source, 'explicit_asset');
      deleteExplicitAsset(store, expAst.assetId);
      assert.equal(resolvePortableSkill(store, pfHome, repoDir, 'tiered-sk', ws.workspaceId).source, 'pf_home');
      fs.rmSync(pfTierDir, { recursive: true, force: true });
      assert.equal(resolvePortableSkill(store, pfHome, repoDir, 'tiered-sk', ws.workspaceId).source, 'workspace');

      // Also verify node.skillId + args.activeSkills deliver skills via pf_orient
      fs.mkdirSync(path.join(pfHome, 'workflows'), { recursive: true });
      fs.writeFileSync(path.join(pfHome, 'workflows', 'skill-node-wf.loop.json'), JSON.stringify({
        id: 'skill-node-wf', version: '8.0.0', lane: 'draft',
        nodes: { step1: { kind: 'atomic', capabilityId: 'pf.git.snapshot', order: 10, role: 'solo', skillId: 'tiered-sk', emits: ['pf.draft.oriented'] } },
        invariants: [],
      }), 'utf8');

      // Add require_skill rules with @sha pinning
      createRule(store, { scope: 'workspace', workspaceId: ws.workspaceId, kind: 'require_skill', target: 'src/**', requirement: `inline-sk@${inlineSha}`, outcome: 'deny', title: 'Require inline-sk' });
      createRule(store, { scope: 'workspace', workspaceId: ws.workspaceId, kind: 'require_skill', target: 'src/**', requirement: `big-sk@${bigSha}`, outcome: 'deny', title: 'Require big-sk' });

      const reg = createCapabilityRegistry();
      const gp = registerGitSandboxCapabilities(reg);
      registerVerifyGatesCapabilities(reg, gp);
      const mcp = createMcpHandler({ store, pfHome, registry: reg, defaultsDir: DEFAULTS_DIR });

      // First pf_orient delivers inline-sk immediately (emits skill.loaded:inline-sk@sha) and spills big-sk
      const o1 = await callMcp(mcp, 'pf_orient', { workspacePath: repoDir, sessionKey: 'sk1', role: 'solo', workflowId: 'skill-node-wf', targetPaths: ['src/app.mjs'] });
      const d1 = o1.result.structuredContent;
      assert.ok(d1.pushedSkills.some((s) => s.skillId === 'tiered-sk' && s.deliveryStatus === 'inline_delivered'));
      const inEntry = d1.pushedSkills.find((s) => s.skillId === 'inline-sk');
      const bigEntry = d1.pushedSkills.find((s) => s.skillId === 'big-sk');
      assert.equal(inEntry.deliveryStatus, 'inline_delivered');
      assert.equal(bigEntry.deliveryStatus, 'spilled_receipt_required');
      assert.ok(d1.validFacts.some((f) => f.type === `skill.loaded:inline-sk@${inlineSha}`));
      assert.equal(d1.missingRuleRequirements.length, 1);
      assert.equal(d1.missingRuleRequirements[0].requirement, `big-sk@${bigSha}`);

      // Guard blocks src/app.mjs edit until big-sk spilled artifact is read
      const blockedGuard = runGuardCli(pfHome, 'pre-tool', { cwd: repoDir, session_id: 'sk1', tool_name: 'Edit', tool_input: { file_path: path.join(repoDir, 'src', 'app.mjs') } });
      assert.equal(blockedGuard.status, 2);

      // pf_artifact on spilled big-sk emits skill.loaded:big-sk@sha & unblocks guard!
      const art = await callMcp(mcp, 'pf_artifact', { runId: d1.runId, artifactRef: bigEntry.artifactRef, mode: 'head', limit: 512 });
      assert.equal(art.result.isError, undefined);
      assert.ok(art.result.structuredContent.skillReceipt);
      assert.equal(art.result.structuredContent.skillReceipt.type, `skill.loaded:big-sk@${bigSha}`);

      const unblockedGuard = runGuardCli(pfHome, 'pre-tool', { cwd: repoDir, session_id: 'sk1', tool_name: 'Edit', tool_input: { file_path: path.join(repoDir, 'src', 'app.mjs') } });
      assert.equal(unblockedGuard.status, 0);

      // Verify rules.mjs handles skill.loaded:@<sha256> and rejects mismatched @sha
      const evAtSha = evaluateRules({
        store, workspaceId: ws.workspaceId, runId: d1.runId, action: 'edit', targetPaths: ['src/app.mjs'],
        facts: [
          { type: `skill.loaded:@${inlineSha}`, subject: 'inline-sk', verdict: 'verified' },
          { type: `skill.loaded:@${bigSha}`, subject: 'big-sk', verdict: 'verified' },
        ],
      });
      assert.equal(evAtSha.verdict, 'allow');

      const evBadSha = evaluateRules({
        store, workspaceId: ws.workspaceId, runId: d1.runId, action: 'edit', targetPaths: ['src/app.mjs'],
        facts: [{ type: 'skill.loaded:inline-sk@00000000deadbeef', subject: 'inline-sk', verdict: 'verified' }],
      });
      assert.equal(evBadSha.verdict, 'deny');
    } finally {
      closeStore(store, { checkpoint: false });
    }
  });

  test('W9-2C: Per-session template switching, CLI orient flags, PATCH/PUT run overrides & <15ms preflight', async () => {
    const pfHome = makeTempDir('pf-w9-2c-home-');
    const repoDir = makeTempDir('pf-w9-2c-repo-');
    cleanupBrokers.push(pfHome);
    initGitRepo(repoDir);

    fs.mkdirSync(path.join(pfHome, 'workflows'), { recursive: true });
    const tplAlpha = {
      id: 'tpl-alpha', version: '8.0.0', lane: 'draft',
      nodes: {
        orient: { kind: 'atomic', capabilityId: 'pf.git.snapshot', order: 10, role: 'solo', sandboxMode: 'read-only', skillId: 'alpha-skill', docRefs: ['docs/ALPHA.md'], emits: ['pf.draft.oriented'] },
        lint_step: { kind: 'atomic', capabilityId: 'pf.verify.run', order: 20, role: 'solo', sandboxMode: 'read-only', dependsOn: ['orient'], input: { slot: 'slot:lint' }, emits: ['pf.verify.code_ok'] },
      },
      invariants: [],
    };
    const tplBeta = {
      id: 'tpl-beta', version: '8.0.0', lane: 'draft',
      nodes: {
        orient: { kind: 'atomic', capabilityId: 'pf.git.snapshot', order: 10, role: 'solo', sandboxMode: 'read-only', docRefs: ['docs/GUIDE.md'], emits: ['pf.draft.oriented'] },
      },
      invariants: [],
    };
    fs.writeFileSync(path.join(pfHome, 'workflows', 'tpl-alpha.loop.json'), JSON.stringify(tplAlpha, null, 2), 'utf8');
    fs.writeFileSync(path.join(pfHome, 'workflows', 'tpl-beta.loop.json'), JSON.stringify(tplBeta, null, 2), 'utf8');

    const att = JSON.parse(runPf(pfHome, ['attach', repoDir, '--non-interactive', '--json']));
    assert.equal(att.attached, true);

    // CLI pf orient --workflow --lane --new-run --session
    const cli1 = JSON.parse(runPf(pfHome, ['orient', repoDir, '--workflow', 'tpl-alpha', '--lane', 'draft', '--session', 'cli-s1', '--json']));
    const cli2 = JSON.parse(runPf(pfHome, ['orient', repoDir, '--workflow', 'tpl-beta', '--lane', 'draft', '--session', 'cli-s1', '--new-run', '--json']));
    assert.equal(cli1.workflowId, 'tpl-alpha');
    assert.equal(cli2.workflowId, 'tpl-beta');
    assert.notEqual(cli1.runId, cli2.runId);

    // Shutdown broker before opening store directly for Workbench tests, or test Workbench APIs cleanly
    await tryBrokerCall(pfHome, 'broker/shutdown', {}, 400);
    await new Promise((r) => setTimeout(r, 120));

    const store = await openStore(pfHome);
    const reg = createCapabilityRegistry();
    const gp = registerGitSandboxCapabilities(reg);
    registerVerifyGatesCapabilities(reg, gp);
    const wb = await startAuthedWorkbench(store, pfHome, reg);
    try {
      // Workspace default remains unset/draft-quick while run switches via PATCH /api/runs/:runId/workflow
      const swRes = await rawHttpRequest({
        port: wb.port, method: 'PATCH', path: `/api/runs/${cli1.runId}/workflow`, headers: wb.auth,
        body: { workflowId: 'tpl-beta' },
      });
      assert.equal(swRes.status, 200);
      assert.equal(swRes.json.workflowId, 'tpl-beta');
      const wsCfgAfter = JSON.parse(normalizeRow(store.db.prepare('SELECT config_json FROM workspaces WHERE workspace_id = ?').get(att.workspaceId)).config_json);
      assert.equal(wsCfgAfter.workflowId, undefined);

      // PUT /api/runs/:runId/override supports merge-patch AND lossless full custom spec replacement
      const ovPatch = await rawHttpRequest({
        port: wb.port, method: 'PUT', path: `/api/runs/${cli1.runId}/override`, headers: wb.auth,
        body: { patch: { nodes: { extra_node: { kind: 'atomic', capabilityId: 'pf.verify.hygiene_and_secrets', order: 20, role: 'solo', dependsOn: ['orient'], emits: ['pf.verify.hygiene_ok'] } } } },
      });
      assert.equal(ovPatch.status, 200);
      assert.ok(ovPatch.json.spec.nodes.orient && ovPatch.json.spec.nodes.extra_node);

      const fullSpec = {
        id: 'tpl-beta', version: '8.0.1', lane: 'draft',
        nodes: { custom_only: { kind: 'atomic', capabilityId: 'pf.git.snapshot', order: 10, role: 'solo', emits: ['pf.draft.oriented'] } },
        invariants: [],
      };
      // Dropping base node 'orient' without human auth returns 403 HUMAN_AUTH_REQUIRED
      const ovDeny = await rawHttpRequest({
        port: wb.port, method: 'PUT', path: `/api/runs/${cli1.runId}/override`, headers: wb.auth,
        body: { mode: 'replace', spec: fullSpec },
      });
      assert.equal(ovDeny.status, 403);
      assert.equal(ovDeny.json.error, 'HUMAN_AUTH_REQUIRED');

      // With human unlock authorityToken, lossless full custom spec replacement succeeds
      const unlockRes = await rawHttpRequest({
        port: wb.port, method: 'POST', path: '/api/auth/unlock', headers: wb.auth,
        body: { unlockCode: wb.unlockCode },
      });
      assert.equal(unlockRes.status, 200);
      const ovReplace = await rawHttpRequest({
        port: wb.port, method: 'PUT', path: `/api/runs/${cli1.runId}/override`, headers: wb.auth,
        body: { mode: 'replace', spec: fullSpec, authorityToken: unlockRes.json.authorityToken },
      });
      assert.equal(ovReplace.status, 200);
      assert.deepEqual(Object.keys(ovReplace.json.spec.nodes), ['custom_only']);
      const focusAfter = await rawHttpRequest({ port: wb.port, method: 'GET', path: `/api/runs/${cli1.runId}/focus`, headers: wb.auth });
      assert.deepEqual(focusAfter.json.steps.map((s) => s.nodeId), ['custom_only']);

      // <15ms Workspace Preflight: detects missing slot, skill & doc cleanly, then passes when resolved!
      const preFail = await rawHttpRequest({
        port: wb.port, method: 'POST', path: `/api/workspaces/${att.workspaceId}/preflight`, headers: wb.auth,
        body: { workflowId: 'tpl-alpha' },
      });
      assert.equal(preFail.status, 200);
      assert.equal(preFail.json.ok, false);
      assert.ok(preFail.json.elapsedMs < 15, `Preflight took ${preFail.json.elapsedMs}ms (expected <15ms)`);
      assert.deepEqual(preFail.json.missingSlots, ['lint']);
      assert.deepEqual(preFail.json.missingSkills, ['alpha-skill']);
      assert.deepEqual(preFail.json.missingDocs, ['docs/ALPHA.md']);

      // Verify non-weakening full spec replacement succeeds without human auth
      const nonWeakSpec = {
        id: 'tpl-beta', version: '8.0.2', lane: 'draft',
        nodes: {
          orient: { kind: 'atomic', capabilityId: 'pf.git.snapshot', order: 10, role: 'solo', emits: ['pf.draft.oriented'] },
          added_check: { kind: 'atomic', capabilityId: 'pf.verify.hygiene_and_secrets', order: 20, role: 'solo', dependsOn: ['orient'], emits: ['pf.verify.hygiene_ok'] },
        },
        invariants: [],
      };
      const ovNonWeak = await rawHttpRequest({
        port: wb.port, method: 'PUT', path: `/api/runs/${cli2.runId}/override`, headers: wb.auth,
        body: { mode: 'replace', spec: nonWeakSpec },
      });
      assert.equal(ovNonWeak.status, 200);
      assert.equal(ovNonWeak.json.weakening, false);

      // Resolve slot, skill, and doc -> preflight passes in <15ms!
      await rawHttpRequest({ port: wb.port, method: 'PUT', path: `/api/workspaces/${att.workspaceId}/config`, headers: wb.auth, body: { slots: { lint: `${process.execPath} -e process.exit(0)` } } });
      fs.mkdirSync(path.join(pfHome, 'skills', 'alpha-skill'), { recursive: true });
      fs.writeFileSync(path.join(pfHome, 'skills', 'alpha-skill', 'SKILL.md'), '---\nname: alpha-skill\n---\n# Alpha\n', 'utf8');
      fs.writeFileSync(path.join(repoDir, 'docs', 'ALPHA.md'), '# Alpha Doc\n', 'utf8');

      const prePass = await rawHttpRequest({
        port: wb.port, method: 'POST', path: `/api/workspaces/${att.workspaceId}/preflight`, headers: wb.auth,
        body: { workflowId: 'tpl-alpha' },
      });
      assert.equal(prePass.status, 200);
      assert.equal(prePass.json.ok, true);
      assert.ok(prePass.json.elapsedMs < 15, `Preflight took ${prePass.json.elapsedMs}ms (expected <15ms)`);
      assert.deepEqual(prePass.json.missingSlots, []);
      assert.deepEqual(prePass.json.missingSkills, []);
      assert.deepEqual(prePass.json.missingDocs, []);
      assert.deepEqual(prePass.json.items, []);

      // Security checks: pf_orient cannot downgrade active integrate run to draft-quick, and spoofed pf_run input.activeSkills cannot bypass require_skill
      const regSec = createCapabilityRegistry();
      registerGitSandboxCapabilities(regSec);
      registerVerifyGatesCapabilities(regSec);
      const mcp = createMcpHandler({ store, pfHome, defaultsDir: DEFAULTS_DIR, registry: regSec });
      const intOrient = await callMcp(mcp, 'pf_orient', { workspacePath: repoDir, sessionKey: 'sec-int', lane: 'integrate', workflowId: 'integrate-feature', role: 'coordinator', forceNewRun: true });
      assert.ok(intOrient.result?.structuredContent?.runId);
      const dwg = await callMcp(mcp, 'pf_orient', { workspacePath: repoDir, sessionKey: 'sec-int', workflowId: 'draft-quick' });
      assert.equal(dwg.result?.isError, true);
      assert.ok(JSON.stringify(dwg.result).includes('PF_E_WORKFLOW_DOWNGRADE'));
      const unk = await callMcp(mcp, 'pf_orient', { workspacePath: repoDir, sessionKey: 'sec-int', workflowId: 'nonexistent-wf-id' });
      assert.equal(unk.result?.isError, true);
      assert.ok(JSON.stringify(unk.result).includes('PF_E_WORKFLOW_NOT_FOUND'));

      createRule(store, { workspaceId: att.workspaceId, kind: 'require_skill', scope: 'workspace', target: 'src/**', requirement: 'unloaded-sec-skill', outcome: 'deny', title: 'Need sec skill' });
      const secDraft = await callMcp(mcp, 'pf_orient', { workspacePath: repoDir, sessionKey: 'sec-skill', lane: 'draft', workflowId: 'draft-quick', role: 'solo', forceNewRun: true });
      const secRunId = secDraft.result?.structuredContent?.runId;
      assert.ok(secRunId);
      await callMcp(mcp, 'pf_run', { runId: secRunId, capabilityId: 'pf.git.snapshot', role: 'solo', input: {} });
      const spoofRun = await callMcp(mcp, 'pf_run', { runId: secRunId, capabilityId: 'pf.workspace.edit', role: 'solo', input: { activeSkills: ['unloaded-sec-skill'], targetPaths: ['src/a.js'], edits: [{ path: 'src/a.js', content: '// x\n' }] } });
      assert.equal(spoofRun.result?.isError, true);
      assert.ok(JSON.stringify(spoofRun.result).includes('PF_E_RULE_DENIED'));

      createRule(store, { workspaceId: att.workspaceId, kind: 'require_check', scope: 'workspace', target: 'src/**', requirement: 'slot:test', outcome: 'deny', title: 'Need slot:test' });
      const expSlot = await rawHttpRequest({
        port: wb.port, method: 'POST', path: '/api/explain', headers: wb.auth,
        body: { workspaceId: att.workspaceId, runId: secRunId, action: 'edit', targetPaths: ['src/a.js'], activeSkills: ['unloaded-sec-skill'], mockPassedChecks: ['slot:test'] },
      });
      assert.equal(expSlot.status, 200);
      assert.equal(expSlot.json.verdict, 'allow');
    } finally {
      await wb.srv.stop();
      closeStore(store, { checkpoint: false });
    }
  });

  test('W10-LIFECYCLE: Direct folder probe/attach/detach + MCP autoAttach + validated team_config proposal approval', async () => {
    assert.equal(STATIC_TOOLS.length, 5);
    assert.equal(STATIC_TOOLS[0].inputSchema.properties.autoAttach.type, 'boolean');
    assert.ok(SERVER_INSTRUCTIONS.includes('autoAttach') && SERVER_INSTRUCTIONS.includes('propose_registration'));

    const pfHome = makeTempDir('pf-w10-home-');
    const repoA = makeTempDir('pf-w10-repoA-');
    const repoB = makeTempDir('pf-w10-repoB-');
    initGitRepo(repoA);
    fs.writeFileSync(path.join(repoA, 'package.json'), JSON.stringify({ name: 'alpha-app', scripts: { test: 'node --test', lint: 'eslint .', build: 'tsc' } }, null, 2), 'utf8');
    execFileSync('git', ['add', '-A'], { cwd: repoA, stdio: 'pipe' });
    execFileSync('git', ['commit', '-m', 'chore: pkg'], { cwd: repoA, stdio: 'pipe' });

    initGitRepo(repoB);
    fs.writeFileSync(path.join(repoB, 'package.json'), JSON.stringify({ name: 'beta-app', scripts: { test: 'node --test', lint: 'echo lint' } }, null, 2), 'utf8');
    fs.writeFileSync(path.join(repoB, 'docs', 'SPEC.md'), '# Beta Spec\nFollow strict rules.\n', 'utf8');
    fs.mkdirSync(path.join(repoB, '.agents', 'skills', 'team-guide'), { recursive: true });
    fs.writeFileSync(path.join(repoB, '.agents', 'skills', 'team-guide', 'SKILL.md'), '---\nname: team-guide\ndescription: Team guide\n---\n# Team Guide\nAlways test.\n', 'utf8');
    execFileSync('git', ['add', '-A'], { cwd: repoB, stdio: 'pipe' });
    execFileSync('git', ['commit', '-m', 'chore: init beta'], { cwd: repoB, stdio: 'pipe' });
    const repoBStatusBefore = execFileSync('git', ['status', '--porcelain'], { cwd: repoB, encoding: 'utf8' });

    const store = await openStore(pfHome);
    const reg = createCapabilityRegistry();
    const gp = registerGitSandboxCapabilities(reg);
    registerVerifyGatesCapabilities(reg, gp);
    const wb = await startAuthedWorkbench(store, pfHome, reg);
    try {
      // 1. Workbench API: probe -> attach -> delete
      const badProbe = await rawHttpRequest({ port: wb.port, method: 'POST', path: '/api/workspaces/probe', headers: wb.auth, body: { path: path.join(repoA, 'nope') } });
      assert.equal(badProbe.status, 400);
      assert.equal(badProbe.json.error, 'PF_E_DIR_NOT_FOUND');

      const probeA = await rawHttpRequest({ port: wb.port, method: 'POST', path: '/api/workspaces/probe', headers: wb.auth, body: { path: repoA } });
      assert.equal(probeA.status, 200);
      assert.equal(probeA.json.ok, true);
      assert.equal(probeA.json.isGitRepo, true);
      assert.deepEqual(probeA.json.ecosystems, ['node']);
      assert.equal(probeA.json.suggestedSlots.test, 'npm test');
      assert.equal(probeA.json.suggestedSlots.lint, 'npm run lint');
      assert.equal(probeA.json.suggestedSlots.build, 'npm run build');
      assert.equal(probeA.json.alreadyAttachedWorkspaceId, null);

      const unsafeAttach = await rawHttpRequest({ port: wb.port, method: 'POST', path: '/api/workspaces/attach', headers: wb.auth, body: { path: repoA, slots: { test: 'npm test; rm -rf /' } } });
      assert.equal(unsafeAttach.status, 400);

      const attA = await rawHttpRequest({
        port: wb.port, method: 'POST', path: '/api/workspaces/attach', headers: wb.auth,
        body: { path: repoA, name: 'alpha-custom', defaultLane: 'integrate', workflowId: 'integrate-feature', slots: { test: 'npm test', lint: 'npm run lint' } },
      });
      assert.equal(attA.status, 200);
      assert.equal(attA.json.ok, true);
      assert.equal(attA.json.name, 'alpha-custom');
      assert.equal(attA.json.isGitRepo, true);
      const wsA = attA.json.workspaceId;

      const probeA2 = await rawHttpRequest({ port: wb.port, method: 'POST', path: '/api/workspaces/probe', headers: wb.auth, body: { path: repoA } });
      assert.equal(probeA2.json.alreadyAttachedWorkspaceId, wsA);

      const cfgA = await rawHttpRequest({ port: wb.port, method: 'GET', path: `/api/workspaces/${wsA}/config`, headers: wb.auth });
      assert.equal(cfgA.status, 200);
      assert.equal(cfgA.json.defaultLane, 'integrate');
      assert.equal(cfgA.json.workflowId, 'integrate-feature');
      assert.deepEqual(cfgA.json.slots, { test: 'npm test', lint: 'npm run lint' });

      const delA = await rawHttpRequest({ port: wb.port, method: 'DELETE', path: `/api/workspaces/${wsA}`, headers: wb.auth });
      assert.equal(delA.status, 200);
      assert.equal(delA.json.detached, true);
      const listAfterDel = await rawHttpRequest({ port: wb.port, method: 'GET', path: '/api/workspaces', headers: wb.auth });
      assert.equal(listAfterDel.json.workspaces.some((w) => w.workspace_id === wsA), false);

      // 2. Conversational AI MCP autoAttach + validated team_config proposal -> approve
      const mcp = createMcpHandler({ store, pfHome, registry: reg, defaultsDir: DEFAULTS_DIR });
      const missOrient = await callMcp(mcp, 'pf_orient', { workspacePath: path.join(repoB, 'missing-folder'), autoAttach: true });
      assert.equal(missOrient.result.isError, true);
      assert.ok(missOrient.result.content[0].text.includes('PF_E_DIR_NOT_FOUND'));

      const oB = await callMcp(mcp, 'pf_orient', { workspacePath: repoB, autoAttach: true, sessionKey: 'w10-conv-1', role: 'solo' });
      assert.equal(oB.result.isError, undefined);
      const scB = oB.result.structuredContent;
      assert.ok(scB.runId && scB.workspaceId);
      assert.equal(scB.workspaceProbe.newlyAttached, true);
      assert.equal(scB.workspaceProbe.isGitRepo, true);
      assert.deepEqual(scB.workspaceProbe.ecosystems, ['node']);
      assert.equal(scB.workspaceProbe.suggestedSlots.test, 'npm test');
      assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: repoB, encoding: 'utf8' }), repoBStatusBefore);

      // Reject invalid workflow graph & unsafe slot commands & invalid rule kind
      const badGraphProp = await callMcp(mcp, 'pf_propose', {
        runId: scB.runId, action: 'propose_registration', proposalKind: 'team_config', title: 'Bad flow', reason: 'Cycle test',
        payload: { workflow: { id: 'bad-cycle', lane: 'integrate', nodes: { a: { kind: 'atomic', capabilityId: 'pf.git.snapshot', dependsOn: ['b'] }, b: { kind: 'atomic', capabilityId: 'pf.verify.run', dependsOn: ['a'] } } } },
      });
      assert.equal(badGraphProp.result.isError, true);
      assert.equal(JSON.parse(badGraphProp.result.content[0].text).code, 'PF_E_INVALID_PROPOSAL');

      const badSlotProp = await callMcp(mcp, 'pf_propose', {
        runId: scB.runId, action: 'propose_registration', proposalKind: 'team_config', title: 'Bad slot', reason: 'Injection test',
        payload: { workspace: { slots: { test: 'npm test && echo pwn' } } },
      });
      assert.equal(badSlotProp.result.isError, true);
      assert.equal(JSON.parse(badSlotProp.result.content[0].text).code, 'PF_E_INVALID_PROPOSAL');

      const badRuleProp = await callMcp(mcp, 'pf_propose', {
        runId: scB.runId, action: 'propose_registration', proposalKind: 'team_config', title: 'Bad rule', reason: 'Rule kind test',
        payload: { rules: [{ kind: 'invalid_kind', title: 'Nope' }] },
      });
      assert.equal(badRuleProp.result.isError, true);
      assert.equal(JSON.parse(badRuleProp.result.content[0].text).code, 'PF_E_INVALID_PROPOSAL');

      // Valid team_config proposal -> queued -> approved via Workbench API
      const validProp = await callMcp(mcp, 'pf_propose', {
        runId: scB.runId, action: 'propose_registration', proposalKind: 'team_config',
        title: 'Beta Team Workflow & Guardrails', reason: 'User requested integrate flow with SPEC and team-guide',
        payload: {
          workflow: {
            id: 'w10-custom-flow', version: '8.0.0', lane: 'integrate',
            nodes: {
              orient: { kind: 'atomic', capabilityId: 'pf.git.snapshot', order: 10, role: 'coordinator', emits: ['pf.integrate.oriented'] },
              edit_code: { kind: 'atomic', capabilityId: 'pf.workspace.edit', order: 20, role: 'implementer', dependsOn: ['orient'], emits: ['pf.impl.edited'] },
              verify_code: { kind: 'atomic', capabilityId: 'pf.verify.run', order: 30, role: 'implementer', dependsOn: ['edit_code'], input: { slot: 'slot:test' }, emits: ['pf.verify.code_ok'] },
            },
            invariants: [{ id: 'inv_w10', factType: 'pf.verify.code_ok', capabilityId: 'pf.verify.run', waivable: false }],
          },
          workspace: { workflowId: 'w10-custom-flow', defaultLane: 'integrate', slots: { test: `${process.execPath} -e process.exit(0)`, lint: `${process.execPath} -e process.exit(0)` } },
          rules: [
            { kind: 'require_read', target: 'src/**', requirement: 'docs/SPEC.md', outcome: 'deny', title: 'Read SPEC before editing src' },
            { kind: 'require_skill', target: 'src/**', requirement: 'team-guide', outcome: 'deny', title: 'Load team-guide skill' },
          ],
          assets: [
            { kind: 'skill', title: 'Team Guide', target: path.join(repoB, '.agents', 'skills', 'team-guide') },
            { kind: 'doc', title: 'Beta Spec', target: 'docs/SPEC.md' },
          ],
        },
      });
      assert.equal(validProp.result.isError, undefined);
      const propOut = validProp.result.structuredContent;
      assert.equal(propOut.accepted, true);
      assert.ok(Array.isArray(propOut.nextSteps) && propOut.nextSteps.length > 0);

      const unlockRes = await rawHttpRequest({ port: wb.port, method: 'POST', path: '/api/auth/unlock', headers: wb.auth, body: { unlockCode: wb.unlockCode, workspaceId: scB.workspaceId } });
      assert.equal(unlockRes.status, 200);
      const appRes = await rawHttpRequest({
        port: wb.port, method: 'POST', path: `/api/proposals/${propOut.proposal.proposalId}/approve`,
        headers: wb.auth, body: { authorityToken: unlockRes.json.authorityToken, workspaceId: scB.workspaceId },
      });
      assert.equal(appRes.status, 200);
      assert.equal(appRes.json.proposal.status, 'approved');
      assert.equal(appRes.json.createdRules.length, 2);
      assert.equal(appRes.json.createdAssets.length, 2);
      assert.ok(fs.existsSync(path.join(pfHome, 'workflows', 'w10-custom-flow.loop.json')));
      const skillAsset = appRes.json.createdAssets.find((a) => a.kind === 'skill');
      assert.equal(skillAsset.metadata.skillId, 'team-guide');
      assert.ok(skillAsset.metadata.skillMdPath.endsWith('SKILL.md'));
      assert.equal(skillAsset.metadata.sha256.length, 64);

      const wsRowB = normalizeRow(store.db.prepare('SELECT default_lane, config_json FROM workspaces WHERE workspace_id = ?').get(scB.workspaceId));
      assert.equal(wsRowB.default_lane, 'integrate');
      const wsCfgB = JSON.parse(wsRowB.config_json);
      assert.equal(wsCfgB.workflowId, 'w10-custom-flow');
      assert.ok(wsCfgB.slots.test && wsCfgB.slots.lint);

      // Next pf_orient picks up approved custom workflow, integrate lane, rules, and inline skill/doc!
      const oB2 = await callMcp(mcp, 'pf_orient', { workspacePath: repoB, sessionKey: 'w10-conv-2', forceNewRun: true, role: 'coordinator', targetPaths: ['src/app.mjs'] });
      assert.equal(oB2.result.isError, undefined);
      const scB2 = oB2.result.structuredContent;
      assert.equal(scB2.workflowId, 'w10-custom-flow');
      assert.equal(scB2.lane, 'integrate');
      assert.ok(scB2.pushedDocs.some((d) => d.docPath === 'docs/SPEC.md' && d.deliveryStatus === 'inline_delivered'));
      assert.ok(scB2.pushedSkills.some((s) => s.skillId === 'team-guide' && s.deliveryStatus === 'inline_delivered'));

      // 3. Subdirectory & sibling git worktree sessions resolve cleanly to parent workspace without creating duplicates, while keeping sessions isolated
      const subDir = path.join(repoB, 'packages', 'subpkg');
      fs.mkdirSync(subDir, { recursive: true });
      const oSub = await callMcp(mcp, 'pf_orient', { workspacePath: subDir, autoAttach: true, sessionKey: 'w10-sub-conv', role: 'coordinator' });
      assert.equal(oSub.result.isError, undefined);
      assert.equal(oSub.result.structuredContent.workspaceId, scB.workspaceId);
      assert.notEqual(oSub.result.structuredContent.runId, scB2.runId);
      assert.equal(oSub.result.structuredContent.workspaceProbe, undefined);

      const wtDir = path.join(makeTempDir('pf-w10-wt-'), 'wt-feat');
      execFileSync('git', ['worktree', 'add', '-b', 'feat/wt-route', wtDir], { cwd: repoB, stdio: 'pipe' });
      const oWt = await callMcp(mcp, 'pf_orient', { workspacePath: wtDir, autoAttach: true, sessionKey: 'w10-wt-conv', role: 'coordinator' });
      assert.equal(oWt.result.isError, undefined);
      assert.equal(oWt.result.structuredContent.workspaceId, scB.workspaceId);
      assert.notEqual(oWt.result.structuredContent.runId, oSub.result.structuredContent.runId);
      execFileSync('git', ['worktree', 'remove', '--force', wtDir], { cwd: repoB, stdio: 'pipe' });
      const wsCnt = store.db.prepare('SELECT COUNT(*) AS n FROM workspaces').get().n;
      assert.equal(wsCnt, 1);
    } finally {
      await wb.srv.stop();
      closeStore(store, { checkpoint: false });
    }
  });

  test('W10-HARDENING: Guard read exemption, exact slot:*, non-empty review gate, pathMatches, stage-scoped docs & distinct session', async () => {
    const pfHome = makeTempDir('pf-w10-hard-home-');
    const repo = makeTempDir('pf-w10-hard-repo-');
    cleanupBrokers.push(pfHome);
    initGitRepo(repo);
    fs.mkdirSync(path.join(repo, 'src', 'core'), { recursive: true });
    fs.mkdirSync(path.join(repo, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'docs', 'TDD.md'), '# Core TDD\n', 'utf8');
    fs.writeFileSync(path.join(repo, 'docs', 'API.md'), '# API Doc\n', 'utf8');
    fs.writeFileSync(path.join(repo, 'docs', 'STAGE.md'), '# Stage Only Doc\n', 'utf8');
    fs.writeFileSync(path.join(repo, 'src', 'core', 'engine.js'), 'export const x = 1;\n', 'utf8');
    fs.writeFileSync(path.join(repo, '.env'), 'SECRET=1\n', 'utf8');
    execFileSync('git', ['add', 'docs', 'src'], { cwd: repo, stdio: 'pipe' });
    execFileSync('git', ['commit', '-m', 'chore: files'], { cwd: repo, stdio: 'pipe' });

    fs.mkdirSync(path.join(pfHome, 'workflows'), { recursive: true });
    const hardWf = {
      id: 'w10-hard-wf', version: '8.0.0', lane: 'integrate',
      nodes: {
        orient: { kind: 'atomic', capabilityId: 'pf.git.snapshot', order: 10, role: 'coordinator', docRefs: ['docs/STAGE.md'], emits: ['pf.integrate.oriented'] },
        core_pre: { kind: 'atomic', capabilityId: 'pf.verify.hygiene_and_secrets', order: 15, role: 'coordinator', dependsOn: ['orient'], when: { op: 'pathMatches', glob: 'src/core/**' }, emits: ['pf.verify.hygiene_ok', 'pf.verify.secrets_ok'] },
        edit: { kind: 'atomic', capabilityId: 'pf.workspace.edit', order: 20, role: 'implementer', sandboxMode: 'sandbox-write', dependsOn: ['orient'], emits: ['pf.impl.edited'] },
        verify_test: { kind: 'atomic', capabilityId: 'pf.verify.run', order: 30, role: 'implementer', dependsOn: ['edit', 'core_pre'], input: { slot: 'slot:test' }, emits: ['pf.verify.code_ok'] },
        verify_lint: { kind: 'atomic', capabilityId: 'pf.verify.run', order: 35, role: 'implementer', dependsOn: ['verify_test'], input: { slot: 'slot:lint' }, emits: ['pf.verify.lint_ok'] },
        review: { kind: 'atomic', capabilityId: 'pf.review.gate', order: 40, role: 'reviewer', dependsOn: ['verify_lint'], requireDistinctSession: true, emits: ['pf.review.approved'] },
      },
      invariants: [{ id: 'inv_code', factType: 'pf.verify.code_ok', capabilityId: 'pf.verify.run', waivable: false }],
    };
    fs.writeFileSync(path.join(pfHome, 'workflows', 'w10-hard-wf.loop.json'), JSON.stringify(hardWf, null, 2), 'utf8');

    const store = await openStore(pfHome);
    const reg = createCapabilityRegistry();
    const gp = registerGitSandboxCapabilities(reg);
    registerVerifyGatesCapabilities(reg, gp);
    try {
      const att = attachWorkspaceRoot(store, {
        rootRealpath: fs.realpathSync(repo), gitCommonDirRealpath: fs.realpathSync(path.join(repo, '.git')),
        isGitRepo: true, name: 'hard-repo', defaultLane: 'integrate',
        config: { workflowId: 'w10-hard-wf', slots: { test: `${process.execPath} -e process.exit(0)`, lint: `${process.execPath} -e process.exit(0)` } },
      });
      createRule(store, { workspaceId: att.workspaceId, kind: 'require_read', scope: 'workspace', target: '*', requirement: 'docs/TDD.md', outcome: 'deny', title: 'Read TDD for everything' });
      createRule(store, { workspaceId: att.workspaceId, kind: 'require_read', scope: 'workspace', target: 'api/**', requirement: 'docs/API.md', outcome: 'deny', title: 'Read API for api/' });
      createRule(store, { workspaceId: att.workspaceId, kind: 'forbid_target', scope: 'workspace', target: '.env', outcome: 'deny', title: 'Forbid .env' });
      createRule(store, { workspaceId: att.workspaceId, kind: 'forbid_target', scope: 'workspace', target: 'forbid_custom_tool', outcome: 'deny', title: 'Forbid custom tool' });
      createRule(store, { workspaceId: att.workspaceId, kind: 'require_check', scope: 'workspace', target: 'land', requirement: 'slot:lint', outcome: 'deny', title: 'Must run slot:lint before land' });

      const mcp = createMcpHandler({ store, pfHome, defaultsDir: DEFAULTS_DIR, registry: reg });
      // 1. Stage-scoped docs & live pathMatches
      const oDocsOnly = await callMcp(mcp, 'pf_orient', { workspacePath: repo, sessionKey: 's-docs', role: 'coordinator', targetPaths: ['docs/README.md'], forceNewRun: true });
      const scDocs = oDocsOnly.result.structuredContent;
      assert.equal(scDocs.pushedDocs.some((d) => d.docPath === 'docs/STAGE.md'), true);
      assert.equal(scDocs.pushedDocs.some((d) => d.docPath === 'docs/API.md'), false);
      assert.equal(scDocs.pushedDocs.some((d) => d.docPath === 'docs/TDD.md'), true);

      // 2. Read tool Catch-22 exemption in pf guard vs forbid_target
      const oCore = await callMcp(mcp, 'pf_orient', { workspacePath: repo, sessionKey: 's-core', role: 'coordinator', targetPaths: ['src/core/engine.js'], forceNewRun: true });
      const scCore = oCore.result.structuredContent;
      assert.equal(runGuardCli(pfHome, 'pre-tool', { cwd: repo, session_id: 's-core', tool_name: 'Read', tool_input: { file_path: path.join(repo, 'docs', 'TDD.md') } }).status, 0);
      assert.equal(runGuardCli(pfHome, 'pre-tool', { cwd: repo, session_id: 's-core', tool_name: 'Read', tool_input: { file_path: path.join(repo, '.env') } }).status, 2);
      fs.unlinkSync(path.join(repo, '.env'));

      // Advance stage, test slot:test does NOT satisfy require_check: slot:lint, and review requires non-empty verdict + distinct sessionKey
      await callMcp(mcp, 'pf_run', { runId: scCore.runId, capabilityId: 'pf.git.snapshot', role: 'coordinator', input: { targetPaths: ['src/core/engine.js'] } });
      await callMcp(mcp, 'pf_run', { runId: scCore.runId, capabilityId: 'pf.verify.hygiene_and_secrets', role: 'coordinator', input: {} });
      const ed = await mcp({ jsonrpc: '2.0', id: 91, method: 'tools/call', _pfMeta: { envSessionId: 'impl-sess' }, params: { name: 'pf_run', arguments: { runId: scCore.runId, capabilityId: 'pf.workspace.edit', role: 'implementer', input: { edits: [{ path: 'src/core/engine.js', content: 'export const x = 2;\n' }], targetPaths: ['src/core/engine.js'] } } } });
      assert.equal(ed.result.isError, undefined, JSON.stringify(ed.result));
      const tRes = await mcp({ jsonrpc: '2.0', id: 92, method: 'tools/call', _pfMeta: { envSessionId: 'impl-sess' }, params: { name: 'pf_run', arguments: { runId: scCore.runId, capabilityId: 'pf.verify.run', role: 'implementer', input: { slot: 'slot:test', targetPaths: ['src/core/engine.js'] } } } });
      assert.equal(tRes.result.structuredContent?.verdict, 'verified', JSON.stringify(tRes.result));

      // slot:lint check still missing -> evalRules must deny on land until slot:lint actually passes!
      const lintDeny = evaluateRules({ store, workspaceId: att.workspaceId, runId: scCore.runId, action: 'land', targetPaths: ['src/core/engine.js'], facts: store.db.prepare('SELECT * FROM facts WHERE run_id = ?').all(scCore.runId).map((r) => ({ ...normalizeRow(r), payload: JSON.parse(r.payload_json) })) });
      assert.equal(lintDeny.verdict, 'deny');
      assert.equal(lintDeny.missingRequirements[0].requirement, 'slot:lint');

      // Run slot:lint
      const lRes = await mcp({ jsonrpc: '2.0', id: 93, method: 'tools/call', _pfMeta: { envSessionId: 'impl-sess' }, params: { name: 'pf_run', arguments: { runId: scCore.runId, capabilityId: 'pf.verify.run', role: 'implementer', input: { slot: 'slot:lint', targetPaths: ['src/core/engine.js'] } } } });
      assert.equal(lRes.result.structuredContent.verdict, 'verified');
      const lintOk = evaluateRules({ store, workspaceId: att.workspaceId, runId: scCore.runId, action: 'land', targetPaths: ['src/core/engine.js'], facts: store.db.prepare('SELECT * FROM facts WHERE run_id = ?').all(scCore.runId).map((r) => ({ ...normalizeRow(r), payload: JSON.parse(r.payload_json) })) });
      assert.equal(lintOk.verdict, 'allow');

      // Same session reviewer blocked when requireDistinctSession: true
      const sameSessRev = await mcp({ jsonrpc: '2.0', id: 94, method: 'tools/call', _pfMeta: { envSessionId: 'impl-sess' }, params: { name: 'pf_run', arguments: { runId: scCore.runId, capabilityId: 'pf.review.gate', role: 'reviewer', input: { actor: 'reviewer-2', reviewVerdict: { verdict: 'approved', findings: [] } } } } });
      assert.equal(sameSessRev.result.isError, true);
      assert.ok(sameSessRev.result.content[0].text.includes('PF_E_SOD_SAME_SESSION'));

      // Empty {} review in distinct session blocked with PF_E_REVIEW_VERDICT_REQUIRED
      const emptyRev = await mcp({ jsonrpc: '2.0', id: 95, method: 'tools/call', _pfMeta: { envSessionId: 'rev-sess' }, params: { name: 'pf_run', arguments: { runId: scCore.runId, capabilityId: 'pf.review.gate', role: 'reviewer', input: { actor: 'reviewer-2' } } } });
      assert.equal(emptyRev.result.structuredContent.verdict, 'failed');
      const emptyFactRow = store.db.prepare('SELECT payload_json FROM facts WHERE fact_id = ?').get(emptyRev.result.structuredContent.factId);
      assert.equal(JSON.parse(emptyFactRow.payload_json).code, 'PF_E_REVIEW_VERDICT_REQUIRED');

      // Distinct session with explicit reviewVerdict passes
      const okRev = await mcp({ jsonrpc: '2.0', id: 96, method: 'tools/call', _pfMeta: { envSessionId: 'rev-sess' }, params: { name: 'pf_run', arguments: { runId: scCore.runId, capabilityId: 'pf.review.gate', role: 'reviewer', input: { actor: 'reviewer-2', reviewVerdict: { verdict: 'approved', findings: [] } } } } });
      assert.equal(okRev.result.structuredContent.verdict, 'verified');

      // Failed pf_run surfaces failureCode + summary; side-effect guard exempts non-mutating tools while keeping explicit forbid_target; dotfile globs & string workflow normalize cleanly
      assert.equal(emptyRev.result.structuredContent.failureCode, 'PF_E_REVIEW_VERDICT_REQUIRED');
      assert.ok(String(emptyRev.result.structuredContent.summary || '').length > 0);
      assert.equal(runGuardCli(pfHome, 'pre-tool', { cwd: repo, tool_name: 'project-forge_pf_orient', tool_input: {} }).status, 0);
      assert.equal(runGuardCli(pfHome, 'pre-tool', { cwd: repo, tool_name: 'skill', tool_input: { name: 'dev-edit' } }).status, 0);
      assert.equal(runGuardCli(pfHome, 'pre-tool', { cwd: repo, tool_name: 'mcp__custom__query', tool_input: {} }).status, 0);
      assert.equal(runGuardCli(pfHome, 'pre-tool', { cwd: repo, tool_name: 'execute', tool_input: { code: 'pf_orient()' } }).status, 0);
      assert.equal(runGuardCli(pfHome, 'pre-tool', { cwd: repo, tool_name: 'forbid_custom_tool', tool_input: {} }).status, 2);

      const unorientedRepo = makeTempDir('pf-w10-unoriented-');
      initGitRepo(unorientedRepo);
      const attUn = attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(unorientedRepo), gitCommonDirRealpath: fs.realpathSync(path.join(unorientedRepo, '.git')), isGitRepo: true, name: 'unoriented' });
      createRule(store, { workspaceId: attUn.workspaceId, kind: 'require_read', scope: 'workspace', target: '*', requirement: 'docs/GUIDE.md', outcome: 'deny', title: 'Read GUIDE' });
      const unorientedBlock = runGuardCli(pfHome, 'pre-tool', { cwd: unorientedRepo, tool_name: 'Write', tool_input: { file_path: path.join(unorientedRepo, 'src', 'a.mjs') } });
      assert.equal(unorientedBlock.status, 2);
      assert.ok(unorientedBlock.stderr.includes('pf_orient'), unorientedBlock.stderr);
      assert.equal(runGuardCli(pfHome, 'pre-tool', { cwd: unorientedRepo, tool_name: 'shell', tool_input: { command: 'echo hi' } }).status, 2);
      // Payload-shape guard catches arbitrary host write/shell tools while leaving non-FS tools exempt
      assert.equal(runGuardCli(pfHome, 'pre-tool', { cwd: unorientedRepo, tool_name: 'replace_file_content', tool_input: { TargetFile: path.join(unorientedRepo, 'src', 'a.mjs'), ReplacementContent: 'export const a = 1;' } }).status, 2);
      assert.equal(runGuardCli(pfHome, 'pre-tool', { cwd: unorientedRepo, tool_name: 'run_shell', tool_input: { CommandLine: 'git commit --no-verify -m x' } }).status, 2);
      assert.equal(runGuardCli(pfHome, 'pre-tool', { cwd: unorientedRepo, tool_name: 'post_note', tool_input: { channel: 'dev', content: 'hi' } }).status, 0);

      // Kernel NODE_SCHEMA_FIELDS <-> Workbench Builder round-trip preserves requireDistinctSession
      assert.equal(NODE_SCHEMA_FIELDS.includes('requireDistinctSession'), true);
      const builtSpec = buildSpecFromBlocks({ builderTemplateId: 'rt-sod', builderLane: 'integrate', builderBlocks: [{ nodeId: 'rev_sod', capabilityId: 'pf.review.gate', role: 'reviewer', sandboxMode: 'read-only', emits: ['pf.review.approved'], requireDistinctSession: true }] });
      assert.equal(builtSpec.nodes.rev_sod.requireDistinctSession, true);

      // Configured integrate workflow auto-infers integrate lane on pf_orient even if default_lane=draft; reviewer role joins active run without duplicate
      const wfLaneRepo = makeTempDir('pf-w10-wflane-');
      initGitRepo(wfLaneRepo);
      attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(wfLaneRepo), gitCommonDirRealpath: fs.realpathSync(path.join(wfLaneRepo, '.git')), isGitRepo: true, name: 'wflane', defaultLane: 'draft', config: { workflowId: 'w10-hard-wf' } });
      const oImplWf = await callMcp(mcp, 'pf_orient', { workspacePath: wfLaneRepo, sessionKey: 'impl-wf-sess', role: 'coordinator' });
      assert.equal(oImplWf.result.isError, undefined, JSON.stringify(oImplWf.result));
      assert.equal(oImplWf.result.structuredContent.lane, 'integrate');
      const oRevJoin = await callMcp(mcp, 'pf_orient', { workspacePath: wfLaneRepo, sessionKey: 'rev-auto-sess', role: 'reviewer' });
      assert.equal(oRevJoin.result.isError, undefined, JSON.stringify(oRevJoin.result));
      assert.equal(oRevJoin.result.structuredContent.runId, oImplWf.result.structuredContent.runId);

      // Custom workflow without hygiene node derives Phase A prerequisites from spec instead of hardcoding hygiene/secrets
      const customSodWf = {
        id: 'w10-nohyg-sod', version: '8.0.0', lane: 'integrate',
        nodes: {
          orient: { kind: 'atomic', capabilityId: 'pf.git.snapshot', order: 10, role: 'coordinator', emits: ['pf.integrate.oriented'] },
          edit: { kind: 'atomic', capabilityId: 'pf.workspace.edit', order: 20, role: 'implementer', sandboxMode: 'sandbox-write', dependsOn: ['orient'], emits: ['pf.impl.edited'] },
          verify_test: { kind: 'atomic', capabilityId: 'pf.verify.run', order: 30, role: 'implementer', dependsOn: ['edit'], input: { slot: 'slot:test' }, emits: ['pf.verify.code_ok'] },
          review: { kind: 'atomic', capabilityId: 'pf.review.gate', order: 40, role: 'reviewer', dependsOn: ['verify_test'], requireDistinctSession: true, emits: ['pf.review.approved'] },
        },
        invariants: [
          { id: 'inv_c', factType: 'pf.verify.code_ok', capabilityId: 'pf.verify.run', waivable: false },
          { id: 'inv_r', factType: 'pf.review.approved', capabilityId: 'pf.review.gate', waivable: false },
        ],
      };
      fs.writeFileSync(path.join(pfHome, 'workflows', 'w10-nohyg-sod.loop.json'), JSON.stringify(customSodWf, null, 2), 'utf8');
      const noHygRepo = makeTempDir('pf-w10-nohyg-');
      initGitRepo(noHygRepo);
      attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(noHygRepo), gitCommonDirRealpath: fs.realpathSync(path.join(noHygRepo, '.git')), isGitRepo: true, name: 'nohyg', config: { workflowId: 'w10-nohyg-sod', slots: { test: `${process.execPath} -e process.exit(0)` } } });
      const oNh = await mcp({ jsonrpc: '2.0', id: 97, method: 'tools/call', _pfMeta: { envSessionId: 'nh-impl' }, params: { name: 'pf_orient', arguments: { workspacePath: noHygRepo, role: 'coordinator' } } });
      const nhRunId = oNh.result.structuredContent.runId;
      await mcp({ jsonrpc: '2.0', id: 98, method: 'tools/call', _pfMeta: { envSessionId: 'nh-impl' }, params: { name: 'pf_run', arguments: { runId: nhRunId, capabilityId: 'pf.git.snapshot', role: 'coordinator' } } });
      await mcp({ jsonrpc: '2.0', id: 99, method: 'tools/call', _pfMeta: { envSessionId: 'nh-impl' }, params: { name: 'pf_run', arguments: { runId: nhRunId, capabilityId: 'pf.workspace.edit', role: 'implementer', input: { targetPaths: ['src/app.mjs'] } } } });
      const preTestRev = await mcp({ jsonrpc: '2.0', id: 100, method: 'tools/call', _pfMeta: { envSessionId: 'nh-rev' }, params: { name: 'pf_run', arguments: { runId: nhRunId, capabilityId: 'pf.review.gate', role: 'reviewer', input: { actor: 'reviewer-2', reviewVerdict: { verdict: 'approved', findings: [] } } } } });
      assert.equal(preTestRev.result.structuredContent.failureCode, 'PF_E_PHASE_A_INCOMPLETE');
      await mcp({ jsonrpc: '2.0', id: 101, method: 'tools/call', _pfMeta: { envSessionId: 'nh-impl' }, params: { name: 'pf_run', arguments: { runId: nhRunId, capabilityId: 'pf.verify.run', role: 'implementer', input: { slot: 'slot:test' } } } });
      const sameNhRev = await mcp({ jsonrpc: '2.0', id: 102, method: 'tools/call', _pfMeta: { envSessionId: 'nh-impl' }, params: { name: 'pf_run', arguments: { runId: nhRunId, capabilityId: 'pf.review.gate', role: 'reviewer', input: { actor: 'reviewer-2', reviewVerdict: { verdict: 'approved', findings: [] } } } } });
      assert.equal(sameNhRev.result.isError, true);
      assert.ok(sameNhRev.result.content[0].text.includes('PF_E_SOD_SAME_SESSION'));
      const okNhRev = await mcp({ jsonrpc: '2.0', id: 103, method: 'tools/call', _pfMeta: { envSessionId: 'nh-rev' }, params: { name: 'pf_run', arguments: { runId: nhRunId, capabilityId: 'pf.review.gate', role: 'reviewer', input: { actor: 'reviewer-2', reviewVerdict: { verdict: 'approved', findings: [] } } } } });
      assert.equal(okNhRev.result.structuredContent.verdict, 'verified');
      assert.equal(store.db.prepare('SELECT status FROM runs WHERE run_id = ?').get(nhRunId).status, 'completed');

      assert.equal(matchesWritableGlobs('.gitignore', ['**/*'], repo), true);
      assert.equal(mapObservedTool('generic', 'read', { file_path: '../outside.js' }, repo).relPath, undefined);
      assert.equal(mapObservedTool('generic', 'read', { file_path: path.join(repo, 'src') }, repo).relPath, undefined);
      assert.equal(mapObservedTool('generic', 'read', { file_path: path.join(repo, 'src', 'core', 'engine.js') }, repo).relPath, 'src/core/engine.js');

      const propStrWf = await callMcp(mcp, 'pf_propose', { runId: scCore.runId, action: 'propose_registration', proposalKind: 'team_config', title: 'String wf alias', reason: 'normalize string workflow', payload: { workflow: 'w10-hard-wf' } });
      assert.equal(propStrWf.result.isError, undefined, JSON.stringify(propStrWf.result));
      assert.equal(propStrWf.result.structuredContent.proposal.payload.workspace.workflowId, 'w10-hard-wf');
    } finally {
      closeStore(store, { checkpoint: false });
    }
  });
});
