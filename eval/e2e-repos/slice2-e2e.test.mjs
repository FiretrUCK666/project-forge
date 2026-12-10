// Slice 2 Live Real-Repo End-to-End Verification Suite (E2E #4 & E2E #5).
// Uses real git repos, real SQLite, real Windows Named Pipe / Unix Socket broker,
// real pf CLI & pf mcp stdio shim, and real child mock stdio MCP servers
// inside isolated C:\Windows\Temp\opencode\pf-s2-test-* temp directories.

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, test } from 'node:test';

import {
  closeStore,
  openStore,
} from '../../src/kernel/store.mjs';
import {
  emitFact,
  listRunFacts,
  putBlob,
  verifyMerkleRollup,
} from '../../src/kernel/facts.mjs';
import {
  executeSubgraphFrame,
  recordFailureAndCheckStagnation,
} from '../../src/kernel/graph.mjs';
import { createInterrupt } from '../../src/kernel/policy.mjs';
import {
  computeBrokerEndpoint,
  tryConnectAndPing,
} from '../../src/kernel/broker.mjs';
import { runCli } from '../../src/cli/commands.mjs';
import {
  ControlledMcpSubBackend,
  discoverSkills,
  prepareSkillPayload,
  readSkillContent,
} from '../../src/capabilities/verify-gates/index.mjs';
import {
  createLocalForgeDriver,
  createSqliteTaskStore,
} from '../../src/capabilities/forge-core/index.mjs';

const WORKTREE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BIN_PATH = path.join(WORKTREE_ROOT, 'bin', 'pf.mjs');

const cleanupDirs = [];
const cleanupBrokers = [];

function makeTempDir(prefix) {
  const base = process.platform === 'win32' ? 'C:\\Windows\\Temp\\opencode' : os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, prefix));
  cleanupDirs.push(dir);
  return dir;
}

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function pollUntil(fn, timeoutMs = 5000, intervalMs = 35) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val) return val;
    await delay(intervalMs);
  }
  return null;
}

async function shutdownBrokerForHome(pfHome) {
  const ep = computeBrokerEndpoint(pfHome);
  const live = await tryConnectAndPing(ep.endpoint, 400);
  if (!live) return;
  const pid = live.pong.pid;
  try { await live.client.call('broker/shutdown', {}, 1500); } catch {}
  try { await live.client.close(); } catch {}
  await pollUntil(() => {
    try { process.kill(pid, 0); return false; } catch { return true; }
  }, 2500, 30);
}

function gitEnv() {
  return {
    ...process.env,
    GIT_AUTHOR_NAME: 'pf-e2e2',
    GIT_AUTHOR_EMAIL: 'pf-e2e2@example.com',
    GIT_COMMITTER_NAME: 'pf-e2e2',
    GIT_COMMITTER_EMAIL: 'pf-e2e2@example.com',
  };
}

function runGit(cwd, args) {
  return execFileSync('git', args, { cwd, env: gitEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function initGitRepo(dir, files = {}) {
  runGit(dir, ['init', '-b', 'main']);
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body, 'utf8');
  }
  runGit(dir, ['add', '-A']);
  runGit(dir, ['commit', '-m', 'initial commit']);
  return runGit(dir, ['rev-parse', 'HEAD']);
}

function runPf(pfHome, args, cwd = WORKTREE_ROOT) {
  return execFileSync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    env: { ...process.env, PF_HOME: pfHome, PF_BROKER_IDLE_MS: '60000' },
    encoding: 'utf8',
    timeout: 20_000,
  });
}

function spawnMcp(pfHome) {
  const child = spawn(process.execPath, [BIN_PATH, 'mcp'], {
    cwd: WORKTREE_ROOT,
    env: { ...process.env, PF_HOME: pfHome, PF_BROKER_IDLE_MS: '60000' },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let buf = '';
  let nextId = 1;
  const pending = new Map();

  child.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    while (true) {
      const nl = buf.indexOf('\n');
      if (nl === -1) break;
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (Object.hasOwn(msg, 'id') && pending.has(msg.id)) {
        const entry = pending.get(msg.id);
        pending.delete(msg.id);
        clearTimeout(entry.timer);
        entry.resolve(msg);
      }
    }
  });

  function send(method, params = {}, timeoutMs = 10_000) {
    const id = nextId;
    nextId += 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP timeout on ${method}`));
      }, timeoutMs);
      timer.unref();
      pending.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n', 'utf8');
    });
  }

  async function killHard() {
    if (child.exitCode === null) {
      try { child.kill('SIGKILL'); } catch {}
      await pollUntil(() => child.exitCode !== null || child.signalCode !== null, 2000, 25);
    }
  }

  async function close() {
    if (child.exitCode !== null) return;
    try { child.stdin.end(); } catch {}
    await pollUntil(() => child.exitCode !== null, 2000, 25);
    if (child.exitCode === null) {
      try { child.kill('SIGKILL'); } catch {}
    }
  }

  return { child, send, close, killHard };
}

after(async () => {
  for (const home of cleanupBrokers) {
    await shutdownBrokerForHome(home);
  }
  for (const dir of cleanupDirs) {
    await pollUntil(() => {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
        return !fs.existsSync(dir);
      } catch {
        return false;
      }
    }, 2500, 40);
  }
});

describe('Slice 2 Real Sandbox Repo E2E Suite (E2E #4 & E2E #5)', () => {
  test('E2E #4: Multi-repo workspace (api + web) + >3KB zero-YAML SKILL.md via PF_SKILL_DIRS + live ControlledMcpSubBackend + composite subgraph Merkle rollup + SQLite local-driver postWorkpad & atomic mergePR', async () => {
    const pfHome = makeTempDir('pf-s2-test-e2e4-home-');
    const apiRepo = makeTempDir('pf-s2-test-e2e4-api-');
    const webRepo = makeTempDir('pf-s2-test-e2e4-web-');
    const globalSkillsRoot = makeTempDir('pf-s2-test-e2e4-skills-');
    cleanupBrokers.push(pfHome);

    const apiHead = initGitRepo(apiRepo, {
      'package.json': JSON.stringify({ name: 'svc-api', scripts: { test: 'node -e "process.exit(0)"' } }),
      'src/server.mjs': 'export const apiVersion = 2;\n',
    });
    const webHead = initGitRepo(webRepo, {
      'package.json': JSON.stringify({ name: 'svc-web', scripts: { test: 'node -e "process.exit(0)"' } }),
      'src/app.mjs': 'export const webVersion = 2;\n',
    });

    // 1. Attach both real git repos into the SAME multi-repo workspaceId.
    const attApi = JSON.parse(runPf(pfHome, ['attach', apiRepo, '--non-interactive', '--json']));
    assert.equal(attApi.attached, true);
    const attWeb = JSON.parse(
      runPf(pfHome, ['attach', webRepo, '--workspace', attApi.workspaceId, '--non-interactive', '--json'])
    );
    assert.equal(attWeb.attached, true);
    assert.equal(attWeb.workspaceId, attApi.workspaceId);

    const attachedIdx = JSON.parse(fs.readFileSync(path.join(pfHome, 'attached-roots.json'), 'utf8'));
    const wsRoots = attachedIdx.roots.filter((r) => r.workspaceId === attApi.workspaceId);
    assert.equal(wsRoots.length, 2);

    // 2. Global zero-YAML SKILL.md (>3KB) discovered via PF_SKILL_DIRS & Inline-or-Spill into real blob store.
    const skillDir = path.join(globalSkillsRoot, 'multi-service-check');
    fs.mkdirSync(skillDir, { recursive: true });
    const skillLines = ['# Multi-Service Verification Guide', ''];
    for (let i = 0; i < 80; i += 1) {
      skillLines.push(`Rule ${String(i + 1).padStart(2, '0')}: verify cross-repo contract parity between api and web (${'payload'.repeat(5)})`);
    }
    skillLines.push('E2E4_SKILL_TAIL_MARKER: end-of-guide');
    const skillBody = skillLines.join('\n') + '\n';
    assert.ok(Buffer.byteLength(skillBody, 'utf8') > 3072, 'SKILL.md must exceed 3KB inline budget');
    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), skillBody, 'utf8');

    const discovered = await discoverSkills({
      repoRoot: apiRepo,
      baseRefOid: apiHead,
      env: { PF_SKILL_DIRS: globalSkillsRoot },
    });
    const targetSkill = discovered.find((s) => s.skillId === 'multi-service-check');
    assert.ok(targetSkill, 'Global zero-YAML SKILL.md must be discovered via PF_SKILL_DIRS');
    assert.equal(targetSkill.title, 'Multi-Service Verification Guide');
    assert.equal(targetSkill.trustLevel, 'advisory');

    const rawSkill = await readSkillContent(targetSkill);
    const spilled = prepareSkillPayload(targetSkill, rawSkill.bytes, { pfHome, workspaceId: attApi.workspaceId });
    assert.equal(spilled.truncated, true);
    assert.ok(Buffer.byteLength(spilled.text, 'utf8') <= 2048);
    assert.equal(spilled.artifactRef.length, 64);

    // Verify lossless retrieval of spilled SKILL.md via live pf_artifact MCP tool!
    const mcp = spawnMcp(pfHome);
    try {
      await mcp.send('initialize', {});
      const searchRes = await mcp.send('tools/call', {
        name: 'pf_artifact',
        arguments: {
          workspaceId: attApi.workspaceId,
          artifactRef: spilled.artifactRef,
          mode: 'search',
          query: 'E2E4_SKILL_TAIL_MARKER',
        },
      });
      assert.ok(searchRes.result.structuredContent.text.includes('E2E4_SKILL_TAIL_MARKER'));
    } finally {
      await mcp.close();
      await shutdownBrokerForHome(pfHome);
    }

    // 3. Live mock stdio verification MCP via ControlledMcpSubBackend.
    const mockMcpScript = path.join(pfHome, 'e2e4-verify-mcp.mjs');
    fs.writeFileSync(
      mockMcpScript,
      [
        "import readline from 'node:readline';",
        'const rl = readline.createInterface({ input: process.stdin });',
        'rl.on("line", (line) => {',
        '  const s = line.trim(); if (!s) return;',
        '  const req = JSON.parse(s);',
        '  if (req.method === "tools/call") {',
        '    process.stderr.write("e2e4-mcp verified: " + req.params.name + "\\n");',
        '    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { verified: true, target: req.params.arguments.repo } }) + "\\n");',
        '  }',
        '});',
      ].join('\n'),
      'utf8'
    );

    const subBackend = new ControlledMcpSubBackend({
      workbenchPort: 49123,
      backends: {
        contractCheck: {
          command: process.execPath,
          args: [mockMcpScript],
          cwd: pfHome,
          prefixes: ['contract_'],
          timeoutMs: 10_000,
        },
      },
    });

    // 4. Composite subgraph Merkle rollup + forge-core SQLite local-driver postWorkpad & atomic mergePR.
    const store = await openStore(pfHome);
    try {
      const now = new Date().toISOString();
      const runId = 'run_e2e4_multi';
      store.db
        .prepare("INSERT INTO runs(run_id, workspace_id, workflow_id, lane, isolation_mode, risk_tier, peak_risk_tier, status, claim_epoch, base_ref_oid, created_at, updated_at) VALUES (?, ?, 'integrate-feature', 'integrate', 'in-place-audited', 'standard', 'standard', 'active', 1, ?, ?, ?)")
        .run(runId, attApi.workspaceId, apiHead, now, now);

      const epoch = {
        lane: 'integrate',
        isolationMode: 'in-place-audited',
        scopeMode: 'exclude-non-code',
        scopeDigests: { api: apiHead, web: webHead },
        policyDigest: 'pol_e2e4',
        baseRefOid: apiHead,
      };

      const childSubgraph = {
        id: 'multi_repo_verify',
        version: '1.0.0',
        lane: 'integrate',
        nodes: {
          verify_api: { kind: 'atomic', capabilityId: 'pf.verify.api', order: 10, emits: ['api.verified'] },
          verify_web: { kind: 'atomic', capabilityId: 'pf.verify.web', order: 20, dependsOn: ['verify_api'], emits: ['web.verified'] },
        },
      };
      const rootGraph = {
        id: 'e2e4_composite',
        version: '1.0.0',
        lane: 'integrate',
        nodes: {
          verify_services: {
            kind: 'subgraph',
            subgraphRef: 'multi_repo_verify',
            subgraph: childSubgraph,
            order: 10,
            emits: ['services.all_verified'],
          },
        },
      };

      const execRes = await executeSubgraphFrame(
        {
          store,
          pfHome,
          run: { run_id: runId, workspace_id: attApi.workspaceId, lane: 'integrate', isolation_mode: 'in-place-audited', base_ref_oid: apiHead },
          currentEpoch: epoch,
        },
        { framePath: ['e2e4_composite'], depth: 0, spec: rootGraph },
        {
          executeAtomicNode: async ({ nodeId, node, epoch: ep }) => {
            const repoLabel = nodeId === 'verify_api' ? 'api' : 'web';
            const mcpRes = await subBackend.callTool(null, `contract_verify_${repoLabel}`, { repo: repoLabel });
            assert.equal(mcpRes.ok, true);
            assert.equal(mcpRes.result.verified, true);
            return {
              factInput: {
                workspaceId: attApi.workspaceId,
                runId,
                type: node.emits[0],
                subject: repoLabel,
                verdict: 'verified',
                lane: ep.lane,
                isolationMode: ep.isolationMode,
                scopeMode: ep.scopeMode,
                epoch: ep,
                payload: mcpRes.result,
                artifacts: [],
                proof: { kind: 'kernel-exec', capabilityId: node.capabilityId, exitCode: 0 },
              },
            };
          },
        }
      );

      assert.equal(execRes.status, 'completed');
      const allFacts = listRunFacts(store, runId);
      const rollup = allFacts.find((f) => f.type === 'services.all_verified');
      assert.ok(rollup && rollup.proof.kind === 'merkle-rollup');
      assert.equal(rollup.proof.childFacts.length, 2);
      assert.equal(verifyMerkleRollup(rollup, allFacts, epoch).ok, true);

      // forge-core local-driver with real SQLite LocalTaskStore: postWorkpad + openPR + mergePR atomically closing item!
      const sqliteTaskStore = createSqliteTaskStore(store);
      sqliteTaskStore.createItem({ id: 'ISSUE-42', title: 'Sync api & web v2', state: 'open' });
      const forge = createLocalForgeDriver({ localTaskStore: sqliteTaskStore, mode: 'git-only' });

      const wp1 = await forge.postWorkpad('ISSUE-42', 'pf-workpad', 'Initial verification progress');
      assert.equal(wp1.updated, false);
      const wp2 = await forge.postWorkpad('ISSUE-42', 'pf-workpad', `Rollup verified: ${rollup.factId}`);
      assert.equal(wp2.updated, true);
      assert.equal(wp2.commentId, wp1.commentId);

      const pr = await forge.openPR({
        head: 'feat/sync-v2',
        base: 'main',
        title: 'Sync api & web v2',
        headSha: apiHead,
        linkedItemIds: ['ISSUE-42'],
      });
      assert.equal(pr.number, 1);

      const merged = await forge.mergePR(pr.number, { strategy: 'squash', expectedHeadSha: apiHead });
      assert.equal(merged.merged, true);
      assert.deepEqual(merged.closedItemIds, ['ISSUE-42']);

      const itemAfter = await forge.getItem('ISSUE-42');
      assert.equal(itemAfter.state, 'closed');
      const prAfter = await forge.getPRStatus(pr.number);
      assert.equal(prAfter.merged, true);
      assert.equal(prAfter.state, 'merged');
    } finally {
      await subBackend.shutdownAll();
      closeStore(store, { checkpoint: true });
    }
  });

  test('E2E #5: Cross-platform pf approve + simulated kill/restart + pf_orient resume (<=4KB, deadEnds preserved, memoized stepKeys skipped) + clean pf detach on all roots', async () => {
    const pfHome = makeTempDir('pf-s2-test-e2e5-home-');
    const apiRepo = makeTempDir('pf-s2-test-e2e5-api-');
    const webRepo = makeTempDir('pf-s2-test-e2e5-web-');
    cleanupBrokers.push(pfHome);

    const apiHead = initGitRepo(apiRepo, { 'src/api.mjs': 'export const ok = 1;\n' });
    initGitRepo(webRepo, { 'src/web.mjs': 'export const ok = 1;\n' });

    const apiStatusBefore = runGit(apiRepo, ['status', '--porcelain']);
    const webStatusBefore = runGit(webRepo, ['status', '--porcelain']);
    const apiConfigBefore = fs.readFileSync(path.join(apiRepo, '.git', 'config'));
    const webConfigBefore = fs.readFileSync(path.join(webRepo, '.git', 'config'));

    // 1. Attach both roots and promote to integrate lane.
    const attApi = JSON.parse(runPf(pfHome, ['attach', apiRepo, '--non-interactive', '--json']));
    const attWeb = JSON.parse(
      runPf(pfHome, ['attach', webRepo, '--workspace', attApi.workspaceId, '--non-interactive', '--json'])
    );
    const promo = JSON.parse(
      runPf(pfHome, ['promote', '--dir', apiRepo, '--isolation', 'in-place-audited', '--json'])
    );
    assert.equal(promo.ok, true);
    const runId = promo.runId;

    // 2. Run first step via live MCP shim, then create pending interrupt, deadEnd, and memoized subgraph step_receipt.
    const shim1 = spawnMcp(pfHome);
    let firstSnapStepKey;
    try {
      await shim1.send('initialize', {});
      const runRes = await shim1.send('tools/call', {
        name: 'pf_run',
        arguments: { runId, capabilityId: 'pf.git.snapshot', role: 'coordinator' },
      });
      assert.equal(runRes.result.structuredContent.verdict, 'verified');
      firstSnapStepKey = runRes.result.structuredContent.stepKey;
      assert.ok(firstSnapStepKey && firstSnapStepKey.length === 64);
    } finally {
      // Simulate sudden session crash (SIGKILL shim1) AND broker shutdown!
      await shim1.killHard();
      await shutdownBrokerForHome(pfHome);
    }

    // Plant a deadEnd, a memoized subgraph receipt, and a pending human approval interrupt in SQLite.
    let shortCode;
    const epoch = {
      lane: 'integrate',
      isolationMode: 'in-place-audited',
      scopeMode: 'exclude-non-code',
      scopeDigests: {},
      policyDigest: 'pol_e2e5',
      baseRefOid: apiHead,
    };
    const memoSpec = {
      id: 'e2e5_memo_wf',
      version: '1.0.0',
      lane: 'integrate',
      nodes: {
        step_one: { kind: 'atomic', capabilityId: 'pf.memo.one', order: 10, emits: ['memo.one.ok'] },
        step_two: { kind: 'atomic', capabilityId: 'pf.memo.two', order: 20, dependsOn: ['step_one'], emits: ['memo.two.ok'] },
      },
    };

    const store1 = await openStore(pfHome);
    try {
      recordFailureAndCheckStagnation(store1, runId, {
        fingerprint: 'fp_e2e5_deadend',
        summary: 'Previous attempt failed with port collision',
        capabilityId: 'pf.verify.run',
      });
      // Execute step_one once (memoized into step_receipts), leave step_two unexecuted by returning awaiting_human on step_two.
      let phase1Execs = [];
      const firstPass = await executeSubgraphFrame(
        {
          store: store1,
          pfHome,
          run: { run_id: runId, workspace_id: attApi.workspaceId, lane: 'integrate', isolation_mode: 'in-place-audited', base_ref_oid: apiHead },
          currentEpoch: epoch,
        },
        { framePath: ['e2e5_memo_wf'], depth: 0, spec: memoSpec },
        {
          executeAtomicNode: async ({ nodeId, node, epoch: ep }) => {
            phase1Execs.push(nodeId);
            if (nodeId === 'step_two') return { status: 'awaiting_human' };
            return {
              factInput: {
                workspaceId: attApi.workspaceId,
                runId,
                type: node.emits[0],
                subject: nodeId,
                verdict: 'verified',
                lane: ep.lane,
                isolationMode: ep.isolationMode,
                scopeMode: ep.scopeMode,
                epoch: ep,
                payload: { step: 1 },
                artifacts: [],
                proof: { kind: 'kernel-exec', capabilityId: node.capabilityId, exitCode: 0 },
              },
            };
          },
        }
      );
      assert.equal(firstPass.status, 'awaiting_human');
      assert.deepEqual(phase1Execs, ['step_one', 'step_two']);

      const intr = createInterrupt(store1, {
        workspaceId: attApi.workspaceId,
        runId,
        kind: 'approval',
        dedupKey: 'e2e5_resume_gate',
        machineTruth: { reason: 'approve continuation after crash' },
        aiClaim: { note: 'resuming cleanly' },
      });
      shortCode = intr.shortCode;
    } finally {
      closeStore(store1, { checkpoint: true });
    }

    // 3. Cross-platform `pf approve <shortCode>` (programmatic TTY injection, no --tty-input flag).
    let approveOut = '';
    const origWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = (chunk) => {
      approveOut += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
      return true;
    };
    let approveCode;
    try {
      approveCode = await runCli(['approve', shortCode, '--json'], {
        pfHome,
        binPath: BIN_PATH,
        pkgRoot: WORKTREE_ROOT,
        readConfirmation: () => shortCode,
      });
    } finally {
      process.stdout.write = origWrite;
    }
    assert.equal(approveCode, 0);
    const approveJson = JSON.parse(approveOut);
    assert.equal(approveJson.ok, true);
    assert.equal(approveJson.interrupt.status, 'approved');

    // 4. Cold-start fresh pf mcp shim after simulated crash & resume via pf_orient!
    const shim2 = spawnMcp(pfHome);
    try {
      await shim2.send('initialize', {});
      const orientRes = await shim2.send('tools/call', {
        name: 'pf_orient',
        arguments: { runId, role: 'implementer' },
      });
      const payload = orientRes.result.structuredContent;
      const bytes = Buffer.byteLength(JSON.stringify(payload), 'utf8');

      // <= 4KB orient budget, deadEnds preserved, and orient_integrate already satisfied (skipped in activeNodeIds)!
      assert.ok(bytes <= 4096, `Resumed pf_orient payload ${bytes}B exceeded 4096B`);
      assert.equal(payload.runId, runId);
      assert.ok(
        payload.deadEnds.some((d) => d.fingerprint === 'fp_e2e5_deadend'),
        'deadEnds[] must be preserved across session kill/restart'
      );
      assert.equal(payload.activeNodeIds.includes('orient_integrate'), false, 'Completed node must be skipped on resume');
      assert.ok(payload.activeNodeIds.includes('edit_impl'));
    } finally {
      await shim2.close();
      await shutdownBrokerForHome(pfHome);
    }

    // Verify memoized stepKey skip on resumed executeSubgraphFrame: step_one MUST NOT re-execute!
    const store2 = await openStore(pfHome);
    try {
      const resumedExecs = [];
      const secondPass = await executeSubgraphFrame(
        {
          store: store2,
          pfHome,
          run: { run_id: runId, workspace_id: attApi.workspaceId, lane: 'integrate', isolation_mode: 'in-place-audited', base_ref_oid: apiHead },
          currentEpoch: epoch,
        },
        { framePath: ['e2e5_memo_wf'], depth: 0, spec: memoSpec },
        {
          executeAtomicNode: async ({ nodeId, node, epoch: ep }) => {
            resumedExecs.push(nodeId);
            return {
              factInput: {
                workspaceId: attApi.workspaceId,
                runId,
                type: node.emits[0],
                subject: nodeId,
                verdict: 'verified',
                lane: ep.lane,
                isolationMode: ep.isolationMode,
                scopeMode: ep.scopeMode,
                epoch: ep,
                payload: { step: 2 },
                artifacts: [],
                proof: { kind: 'kernel-exec', capabilityId: node.capabilityId, exitCode: 0 },
              },
            };
          },
        }
      );
      assert.equal(secondPass.status, 'completed');
      assert.deepEqual(resumedExecs, ['step_two'], 'Completed memoized step_one must be skipped on resume');
    } finally {
      closeStore(store2, { checkpoint: true });
    }

    // 5. Detach ALL roots (`api` and `web`) and confirm byte-identical git status & .git/config + zero leaks!
    const detApi = JSON.parse(runPf(pfHome, ['detach', apiRepo, '--json']));
    assert.equal(detApi.detached, true);
    const detWeb = JSON.parse(runPf(pfHome, ['detach', webRepo, '--json']));
    assert.equal(detWeb.detached, true);

    await shutdownBrokerForHome(pfHome);

    assert.equal(runGit(apiRepo, ['status', '--porcelain']), apiStatusBefore);
    assert.equal(runGit(webRepo, ['status', '--porcelain']), webStatusBefore);
    assert.equal(Buffer.compare(fs.readFileSync(path.join(apiRepo, '.git', 'config')), apiConfigBefore), 0);
    assert.equal(Buffer.compare(fs.readFileSync(path.join(webRepo, '.git', 'config')), webConfigBefore), 0);

    // Verify zero WAL/SHM locks remain and PF_HOME deletes cleanly immediately!
    assert.equal(fs.existsSync(path.join(pfHome, 'kernel.sqlite-wal')), false);
    assert.equal(fs.existsSync(path.join(pfHome, 'kernel.sqlite-shm')), false);
    fs.rmSync(pfHome, { recursive: true, force: false });
    assert.equal(fs.existsSync(pfHome), false);
  });
});
