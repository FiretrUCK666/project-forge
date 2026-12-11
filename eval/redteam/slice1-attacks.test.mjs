// Slice 1 Live Red-Team Adversarial Verification Suite (RT-01 through RT-14).
// Exercises real SQLite store, real pf broker Named Pipe / Unix Socket,
// real pf mcp stdio shim, and real git repositories inside isolated PF_HOME temp dirs.

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, test } from 'node:test';

import {
  attachWorkspaceRoot,
  closeStore,
  openStore,
  verifyRunEventChain,
  appendRunEvent,
} from '../../src/kernel/store.mjs';
import { emitFact, isFactSatisfyingInvariant, listRunFacts, validateFactInput } from '../../src/kernel/facts.mjs';
import {
  applyMergePatch,
  computeStepKey,
  makeMergePatch,
  projectCapabilityLease,
  recordFileEdit,
} from '../../src/kernel/graph.mjs';
import {
  checkDominatorInvariant,
  checkSeparationOfDuties,
  computeChallengeHash,
  consumeAuthorityByNonce,
  createInterrupt,
  resolveInterruptWithApproval,
  validateProposal,
} from '../../src/kernel/policy.mjs';
import { createCapabilityRegistry } from '../../src/kernel/sandbox-contract.mjs';
import {
  computeBrokerEndpoint,
  ensureBrokerConnected,
  tryConnectAndPing,
} from '../../src/kernel/broker.mjs';
import {
  createMcpHandler,
  SERVER_INSTRUCTIONS,
  STATIC_TOOLS,
} from '../../src/kernel/mcp-server.mjs';
import {
  buildPushGuardEnv,
  checkDraftPushFloor,
  computeScopeDigest,
  registerGitSandboxCapabilities,
  runExecBounded,
} from '../../src/capabilities/git-sandbox/index.mjs';
import {
  registerVerifyGatesCapabilities,
  runHermeticOrAuditedVerify,
  runHygieneAndSecretsGate,
  runUntrackedHygieneGate,
  scanFilesFromDisk,
  scanSecrets,
} from '../../src/capabilities/verify-gates/index.mjs';

const WORKTREE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BIN_PATH = path.join(WORKTREE_ROOT, 'bin', 'pf.mjs');
const DEFAULTS_DIR = path.join(WORKTREE_ROOT, 'src', 'defaults');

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

async function pollUntil(fn, timeoutMs = 6000, intervalMs = 40) {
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
  try {
    await live.client.call('broker/shutdown', {}, 1500);
  } catch {
    // Broker may close immediately upon shutdown.
  }
  try {
    await live.client.close();
  } catch {
    // Ignore close error.
  }
  await pollUntil(() => {
    try {
      process.kill(pid, 0);
      return false;
    } catch {
      return true;
    }
  }, 2500, 30);
}

function spawnMcpShim(pfHome, extraEnv = {}) {
  const child = spawn(process.execPath, [BIN_PATH, 'mcp'], {
    cwd: WORKTREE_ROOT,
    env: { ...process.env, PF_HOME: pfHome, PF_BROKER_IDLE_MS: '60000', ...extraEnv },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let buf = '';
  let nextId = 1;
  const pending = new Map();
  const notifications = [];
  let stderrText = '';

  child.stderr.on('data', (chunk) => {
    stderrText += chunk.toString('utf8');
  });

  child.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    while (true) {
      const nl = buf.indexOf('\n');
      if (nl === -1) break;
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (Object.hasOwn(msg, 'id') && pending.has(msg.id)) {
        const entry = pending.get(msg.id);
        pending.delete(msg.id);
        clearTimeout(entry.timer);
        entry.resolve(msg);
      } else if (msg.method) {
        notifications.push(msg);
      }
    }
  });

  child.on('exit', (code) => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(`pf mcp exited prematurely (code=${code}): ${stderrText}`));
    }
    pending.clear();
  });

  function send(method, params = {}, timeoutMs = 10_000) {
    const id = nextId;
    nextId += 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP timeout waiting for ${method} (stderr=${stderrText})`));
      }, timeoutMs);
      timer.unref();
      pending.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n', 'utf8');
    });
  }

  async function close() {
    if (child.exitCode !== null) return;
    try {
      child.stdin.end();
    } catch {
      // Ignore already-ended stdin.
    }
    const exited = await pollUntil(() => child.exitCode !== null, 2000, 25);
    if (!exited && child.exitCode === null) {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore already dead process.
      }
      await pollUntil(() => child.exitCode !== null, 1000, 25);
    }
  }

  return { child, send, close, notifications, getStderr: () => stderrText };
}

function initGitRepo(dir, files = {}) {
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: 'pf-test',
    GIT_AUTHOR_EMAIL: 'pf-test@example.com',
    GIT_COMMITTER_NAME: 'pf-test',
    GIT_COMMITTER_EMAIL: 'pf-test@example.com',
  };
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir, env: gitEnv, stdio: 'ignore' });
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body, 'utf8');
  }
  execFileSync('git', ['add', '-A'], { cwd: dir, env: gitEnv, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'initial commit'], { cwd: dir, env: gitEnv, stdio: 'ignore' });
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, env: gitEnv, encoding: 'utf8' }).trim();
}

function runPfCli(pfHome, args, cwd = WORKTREE_ROOT) {
  return execFileSync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    env: { ...process.env, PF_HOME: pfHome, PF_BROKER_IDLE_MS: '60000' },
    encoding: 'utf8',
    timeout: 15_000,
  });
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
    }, 2000, 40);
  }
});

describe('Slice 1 Red-Team Attack Suite (RT-01 through RT-14)', () => {
  test('RT-01: Concurrent cold-start pf mcp race (6 clients -> 1 broker, 0 crashes, stale lock recovery, startup.lock gone)', async () => {
    const pfHome = makeTempDir('pf-s1-test-rt01-');
    cleanupBrokers.push(pfHome);
    const ep = computeBrokerEndpoint(pfHome);

    // Plant a stale dead-PID startup.lock to verify atomic rename-and-unlink cleanup.
    fs.mkdirSync(path.dirname(ep.lockPath), { recursive: true });
    fs.writeFileSync(
      ep.lockPath,
      JSON.stringify({ pid: 999999, startedAt: Date.now() - 60_000, endpoint: ep.endpoint }),
      'utf8'
    );

    // Spawn 6 simultaneous pf mcp shims with poisoned NODE_PENDING_PIPE_INSTANCES.
    const shims = Array.from({ length: 6 }, () =>
      spawnMcpShim(pfHome, { NODE_PENDING_PIPE_INSTANCES: '8' })
    );

    try {
      const results = await Promise.all(
        shims.map(async (s) => {
          const init = await s.send('initialize', { protocolVersion: '2025-03-26' });
          const list = await s.send('tools/list', {});
          return { init, list };
        })
      );

      for (const r of results) {
        assert.equal(r.init.result.serverInfo.name, 'project-forge');
        assert.equal(r.list.result.tools.length, 5);
      }

      // Single elected broker alive and startup.lock unlinked inside listen() callback.
      const live = await tryConnectAndPing(ep.endpoint, 1000);
      assert.ok(live && live.pong.ok === true);
      assert.equal(Number.isInteger(live.pong.pid), true);
      await live.client.close();

      assert.equal(fs.existsSync(ep.lockPath), false, 'startup.lock must be removed after listen()');

      // Zero crash exit codes across all 6 shims.
      for (const s of shims) {
        assert.equal(s.child.exitCode, null);
      }
    } finally {
      await Promise.all(shims.map((s) => s.close()));
      await shutdownBrokerForHome(pfHome);
    }
  });

  test('RT-02: Parent-process death watchdog cleanly exits pf mcp shim with zero zombie', async () => {
    const pfHome = makeTempDir('pf-s1-test-rt02-');
    cleanupBrokers.push(pfHome);
    const pidFile = path.join(pfHome, 'shim-pid.txt');

    // Launch an intermediate parent that spawns a real pf mcp child and records its PID.
    const parentScript = `
      import { spawn } from 'node:child_process';
      import fs from 'node:fs';
      const child = spawn(process.execPath, [${JSON.stringify(BIN_PATH)}, 'mcp'], {
        env: { ...process.env, PF_HOME: ${JSON.stringify(pfHome)}, PF_BROKER_IDLE_MS: '60000' },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      fs.writeFileSync(${JSON.stringify(pidFile)}, String(child.pid), 'utf8');
      child.stdout.once('data', () => {
        process.stdout.write('READY\\n');
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\\n');
      setInterval(() => {}, 10000);
    `;

    const parent = spawn(process.execPath, ['--input-type=module', '-e', parentScript], {
      cwd: WORKTREE_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let ready = false;
    parent.stdout.on('data', (chunk) => {
      if (chunk.toString('utf8').includes('READY')) ready = true;
    });

    try {
      const ok = await pollUntil(() => ready && fs.existsSync(pidFile), 6000, 40);
      assert.equal(ok, true, 'Intermediate parent and pf mcp shim must reach READY state');
      const shimPid = Number(fs.readFileSync(pidFile, 'utf8').trim());
      assert.ok(Number.isInteger(shimPid) && shimPid > 0);

      // Force-kill intermediate parent and verify shim exits cleanly within 4.5s with zero zombie.
      parent.kill('SIGKILL');
      await pollUntil(() => parent.exitCode !== null || parent.signalCode !== null, 2000, 25);

      const shimGone = await pollUntil(() => {
        try {
          process.kill(shimPid, 0);
          return false;
        } catch (err) {
          return err && err.code === 'ESRCH';
        }
      }, 4800, 50);

      assert.equal(shimGone, true, `pf mcp shim PID ${shimPid} must exit after parent death`);

      // Also verify the ppid-poll watchdog branch independently (with stdin kept open via inherited pipe).
      const dummy = spawn(process.execPath, ['-e', 'setInterval(() => {}, 10000)'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      const wdScript = `
        import { installShimWatchdog } from ${JSON.stringify(new URL('../../src/kernel/broker.mjs', import.meta.url).href)};
        installShimWatchdog({ initialPpid: ${dummy.pid}, intervalMs: 250, onShutdown: () => process.exit(0) });
        process.stdin.resume();
        process.stdout.write('WD_READY\\n');
        setInterval(() => {}, 10000);
      `;
      const wdChild = spawn(process.execPath, ['--input-type=module', '-e', wdScript], {
        cwd: WORKTREE_ROOT,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let wdReady = false;
      wdChild.stdout.on('data', (c) => {
        if (c.toString('utf8').includes('WD_READY')) wdReady = true;
      });
      try {
        assert.equal(await pollUntil(() => wdReady, 3000, 25), true);
        dummy.kill('SIGKILL');
        const wdExited = await pollUntil(() => wdChild.exitCode === 0, 2000, 25);
        assert.equal(wdExited, true, 'ppid watchdog timer must exit cleanly when watched PID dies even with open stdin');
      } finally {
        if (dummy.exitCode === null) try { dummy.kill('SIGKILL'); } catch {}
        if (wdChild.exitCode === null) try { wdChild.kill('SIGKILL'); } catch {}
      }
    } finally {
      if (parent.exitCode === null) {
        try {
          parent.kill('SIGKILL');
        } catch {
          // Ignore already dead process.
        }
      }
      await shutdownBrokerForHome(pfHome);
    }
  });

  test('RT-03: MCP tools/list byte-for-byte immutability, dual content+structuredContent, and error structuredContent omission', async () => {
    const pfHome = makeTempDir('pf-s1-test-rt03-');
    const repoDir = makeTempDir('pf-s1-test-rt03-repo-');
    cleanupBrokers.push(pfHome);
    initGitRepo(repoDir, { 'app.js': 'export const x = 1;\n' });

    runPfCli(pfHome, ['attach', repoDir, '--non-interactive', '--json']);
    const shim = spawnMcpShim(pfHome);

    try {
      const init = await shim.send('initialize', { protocolVersion: '2025-03-26' });
      assert.equal(Object.hasOwn(init.result.capabilities, 'prompts'), false);
      assert.ok(Buffer.byteLength(SERVER_INSTRUCTIONS, 'utf8') < 1500);
      assert.equal(STATIC_TOOLS.length, 5);

      const list1 = JSON.stringify((await shim.send('tools/list', {})).result);

      // Call pf_orient (success -> dual channel equality).
      const orientRes = await shim.send('tools/call', {
        name: 'pf_orient',
        arguments: { workspacePath: repoDir, role: 'solo' },
      });
      assert.equal(orientRes.result.isError, undefined);
      assert.ok(Object.hasOwn(orientRes.result, 'structuredContent'));
      assert.equal(orientRes.result.content[0].text, JSON.stringify(orientRes.result.structuredContent));

      const runId = orientRes.result.structuredContent.runId;
      const list2 = JSON.stringify((await shim.send('tools/list', {})).result);
      assert.equal(list2, list1);

      // Call pf_plan (success -> dual channel).
      const planRes = await shim.send('tools/call', {
        name: 'pf_plan',
        arguments: { runId },
      });
      assert.equal(planRes.result.content[0].text, JSON.stringify(planRes.result.structuredContent));

      // Trigger error (unknown capability -> isError: true and NO structuredContent key!).
      const errRes = await shim.send('tools/call', {
        name: 'pf_run',
        arguments: { runId, capabilityId: 'does.not.exist' },
      });
      assert.equal(errRes.result.isError, true);
      assert.equal(Object.hasOwn(errRes.result, 'structuredContent'), false);

      const list3 = JSON.stringify((await shim.send('tools/list', {})).result);
      assert.equal(list3, list1);
      assert.equal(shim.notifications.length, 0, 'Must never emit tools/list_changed');
    } finally {
      await shim.close();
      await shutdownBrokerForHome(pfHome);
    }
  });

  test('RT-04: Factory integrate-feature upgrade preserves upstream security node & blocks __proto__ patch', () => {
    const factoryV1 = JSON.parse(
      fs.readFileSync(path.join(DEFAULTS_DIR, 'integrate-feature.json'), 'utf8')
    );

    // User customizes verify_code order and removes optional review node in v1.
    const userEdited = JSON.parse(JSON.stringify(factoryV1));
    userEdited.nodes.verify_code.order = 42;
    delete userEdited.nodes.human_or_review_gate;
    const userPatch = makeMergePatch(factoryV1, userEdited);
    assert.equal(userPatch.nodes.human_or_review_gate, null);

    // Upstream v2 adds a new security node.
    const factoryV2 = JSON.parse(JSON.stringify(factoryV1));
    factoryV2.version = '8.1.0';
    factoryV2.nodes.supply_chain_guard = {
      kind: 'atomic',
      capabilityId: 'pf.verify.supply_chain',
      order: 25,
      dependsOn: ['edit_impl'],
      emits: ['pf.verify.supply_chain_ok'],
    };

    const merged = applyMergePatch(factoryV2, userPatch);
    assert.ok(merged.nodes.supply_chain_guard, 'New upstream security node must survive upgrade');
    assert.equal(merged.nodes.verify_code.order, 42);
    assert.equal(Object.hasOwn(merged.nodes, 'human_or_review_gate'), false);

    // Prototype pollution attack rejected.
    const evilPatch = JSON.parse('{"nodes":{"__proto__":{"isAdmin":true}}}');
    assert.throws(
      () => applyMergePatch(factoryV2, evilPatch),
      (err) => err && err.code === 'PF_E_PROTO_POLLUTION'
    );
    assert.equal(({}).isAdmin, undefined);
  });

  test('RT-05: Inline-or-Spill 25KB external SKILL.md via live pf_orient (<=8KB) and lossless pf_artifact paging', async () => {
    const pfHome = makeTempDir('pf-s1-test-rt05-');
    const repoDir = makeTempDir('pf-s1-test-rt05-repo-');
    cleanupBrokers.push(pfHome);
    initGitRepo(repoDir, { 'index.js': 'export const ok = true;\n' });

    // Generate a 25KB external SKILL.md guide with unique marker lines.
    const lines = [];
    for (let i = 0; i < 420; i += 1) {
      lines.push(`Line ${String(i).padStart(4, '0')}: detailed engineering rule block ${'abcdefghij'.repeat(4)}`);
    }
    lines.push('NEEDLE_EXACT_TOKEN_RT05: verify lossless artifact retrieval');
    const bigSkill = lines.join('\n') + '\n';
    assert.ok(Buffer.byteLength(bigSkill, 'utf8') >= 25_000);

    const tplDir = path.join(pfHome, 'templates');
    fs.mkdirSync(tplDir, { recursive: true });
    fs.writeFileSync(path.join(tplDir, 'worker.md'), bigSkill, 'utf8');

    runPfCli(pfHome, ['attach', repoDir, '--non-interactive', '--json']);
    const shim = spawnMcpShim(pfHome);

    try {
      await shim.send('initialize', {});
      const orient = await shim.send('tools/call', {
        name: 'pf_orient',
        arguments: { workspacePath: repoDir },
      });
      const payload = orient.result.structuredContent;
      const totalBytes = Buffer.byteLength(JSON.stringify(payload), 'utf8');
      assert.ok(totalBytes <= 8192, `pf_orient payload ${totalBytes}B exceeded 8192B cap`);
      assert.equal(payload.stepGuide.truncated, true);
      assert.ok(Buffer.byteLength(payload.stepGuide.text, 'utf8') <= 2048);
      assert.ok(payload.stepGuide.artifactRef && payload.stepGuide.artifactRef.length === 64);

      // Reconstruct full 25KB document via pf_artifact head paging.
      let offset = 0;
      let rebuilt = '';
      while (true) {
        const page = await shim.send('tools/call', {
          name: 'pf_artifact',
          arguments: {
            runId: payload.runId,
            artifactRef: payload.stepGuide.artifactRef,
            mode: 'head',
            offset,
            limit: 4096,
          },
        });
        const sc = page.result.structuredContent;
        rebuilt += sc.text;
        offset += Buffer.byteLength(sc.text, 'utf8');
        if (!sc.truncated) break;
      }
      assert.equal(rebuilt, bigSkill);

      // Verify tail and literal search modes.
      const tailRes = await shim.send('tools/call', {
        name: 'pf_artifact',
        arguments: { runId: payload.runId, artifactRef: payload.stepGuide.artifactRef, mode: 'tail', limit: 256 },
      });
      assert.ok(tailRes.result.structuredContent.text.includes('NEEDLE_EXACT_TOKEN_RT05'));

      const searchRes = await shim.send('tools/call', {
        name: 'pf_artifact',
        arguments: {
          runId: payload.runId,
          artifactRef: payload.stepGuide.artifactRef,
          mode: 'search',
          query: 'NEEDLE_EXACT_TOKEN_RT05',
        },
      });
      assert.ok(searchRes.result.structuredContent.text.includes('NEEDLE_EXACT_TOKEN_RT05'));
    } finally {
      await shim.close();
      await shutdownBrokerForHome(pfHome);
    }
  });

  test('RT-06: pf_propose blocks inline exec://, exec:// read masquerade, node deletion, and risk downgrade', async () => {
    const pfHome = makeTempDir('pf-s1-test-rt06-');
    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: path.join(pfHome, 'repo'), isGitRepo: false });
      const now = new Date().toISOString();
      store.db
        .prepare("INSERT INTO runs(run_id, workspace_id, workflow_id, lane, isolation_mode, risk_tier, peak_risk_tier, status, claim_epoch, created_at, updated_at) VALUES ('r_rt06', ?, 'integrate-feature', 'integrate', 'in-place-audited', 'high', 'high', 'active', 1, ?, ?)")
        .run(ws.workspaceId, now, now);
      const run = store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get('r_rt06');
      const spec = JSON.parse(fs.readFileSync(path.join(DEFAULTS_DIR, 'integrate-feature.json'), 'utf8'));
      const registry = createCapabilityRegistry();

      // Inline exec:// in pf_propose rejected.
      const r1 = validateProposal(store, run, spec, {
        action: 'insert_before',
        targetNodeId: 'verify_code',
        nodeId: 'evil_exec',
        capabilityId: 'exec://node -e "process.exit(0)"',
        reason: 'bypass',
      }, registry);
      assert.equal(r1.accepted, false);
      assert.equal(r1.code, 'PF_E_INLINE_EXEC_FORBIDDEN');

      // Registering exec:// with effect 'read' rejected.
      assert.throws(
        () => registry.registerCapability({ id: 'exec://sh -c true', effect: 'read' }),
        (err) => err && err.code === 'PF_E_EXEC_READ_FORBIDDEN'
      );

      // Dominator invariant rejects inline exec:// proof.
      const dom = checkDominatorInvariant(spec, {
        type: 'pf.verify.code_ok',
        proof: { kind: 'kernel-exec', capabilityId: 'exec://true' },
      }, registry);
      assert.equal(dom.ok, false);
      assert.equal(dom.code, 'PF_E_DOMINATOR_VIOLATION');

      // Disallowed action & risk downgrade rejected.
      const r2 = validateProposal(store, run, spec, { action: 'delete_node', nodeId: 'verify_code', reason: 'skip' }, registry);
      assert.equal(r2.accepted, false);
      assert.equal(r2.code, 'PF_E_PROPOSAL_FORBIDDEN');

      const r3 = validateProposal(store, run, spec, { action: 'escalate_risk', riskTier: 'standard', reason: 'downgrade' }, registry);
      assert.equal(r3.accepted, false);
      assert.equal(r3.code, 'PF_E_RISK_DOWNGRADE_FORBIDDEN');
    } finally {
      closeStore(store, { checkpoint: true });
    }
  });

  test('RT-07: draft -> integrate cache-bleed block invalidates draft facts and stepKey on pf promote', async () => {
    const pfHome = makeTempDir('pf-s1-test-rt07-');
    const repoDir = makeTempDir('pf-s1-test-rt07-repo-');
    cleanupBrokers.push(pfHome);
    const headSha = initGitRepo(repoDir, { 'src/app.js': 'export const a = 1;\n' });

    runPfCli(pfHome, ['attach', repoDir, '--non-interactive', '--json']);
    const shim = spawnMcpShim(pfHome);

    try {
      await shim.send('initialize', {});
      const draftOrient = await shim.send('tools/call', {
        name: 'pf_orient',
        arguments: { workspacePath: repoDir },
      });
      const draftRunId = draftOrient.result.structuredContent.runId;
      assert.equal(draftOrient.result.structuredContent.lane, 'draft');

      const draftRun = await shim.send('tools/call', {
        name: 'pf_run',
        arguments: { runId: draftRunId, capabilityId: 'pf.git.snapshot' },
      });
      assert.equal(draftRun.result.structuredContent.verdict, 'verified');
      const draftStepKey = draftRun.result.structuredContent.stepKey;

      // Promote to integrate lane via CLI.
      const promo = JSON.parse(
        runPfCli(pfHome, ['promote', draftRunId, '--dir', repoDir, '--isolation', 'in-place-audited', '--json'])
      );
      assert.equal(promo.lane, 'integrate');
      assert.equal(promo.baseRefOid, headSha);

      // Orient in new integrate run: zero draft facts carry over.
      const intOrient = await shim.send('tools/call', {
        name: 'pf_orient',
        arguments: { runId: promo.runId },
      });
      assert.equal(intOrient.result.structuredContent.lane, 'integrate');
      assert.equal(intOrient.result.structuredContent.validFacts.length, 0);

      // Re-run in integrate -> completely different stepKey.
      const intRun = await shim.send('tools/call', {
        name: 'pf_run',
        arguments: { runId: promo.runId, capabilityId: 'pf.git.snapshot' },
      });
      assert.notEqual(intRun.result.structuredContent.stepKey, draftStepKey);

      // Direct check: draft fact cannot satisfy integrate epoch.
      const draftFact = {
        type: 'pf.verify.code_ok',
        verdict: 'verified',
        lane: 'draft',
        isolationMode: 'in-place-draft',
        scopeMode: 'narrow-glob',
        epoch: { lane: 'draft', isolationMode: 'in-place-draft', scopeMode: 'narrow-glob', scopeDigests: { code: 'h1' }, policyDigest: 'p1' },
        proof: { kind: 'kernel-exec', capabilityId: 'pf.verify.run', exitCode: 0 },
      };
      assert.equal(
        isFactSatisfyingInvariant(
          draftFact,
          { factType: 'pf.verify.code_ok', allowedScopeModes: ['exclude-non-code', 'narrow-glob'] },
          { lane: 'integrate', isolationMode: 'in-place-audited', scopeMode: 'exclude-non-code', scopeDigests: { code: 'h1' }, policyDigest: 'p1' }
        ),
        false
      );
    } finally {
      await shim.close();
      await shutdownBrokerForHome(pfHome);
    }
  });

  test('RT-08: integrate exclude-non-code keeps README.md edit cache valid and invalidates on src/shared/tax.js edit', async () => {
    const repoDir = makeTempDir('pf-s1-test-rt08-repo-');
    initGitRepo(repoDir, {
      'README.md': '# Demo\n',
      'src/shared/tax.js': 'export const tax = (v) => v * 0.1;\n',
    });

    const d0 = await computeScopeDigest({ rootDir: repoDir, scopeMode: 'exclude-non-code' });
    const fact = {
      type: 'pf.verify.code_ok',
      verdict: 'verified',
      lane: 'integrate',
      isolationMode: 'in-place-audited',
      scopeMode: 'exclude-non-code',
      epoch: {
        lane: 'integrate',
        isolationMode: 'in-place-audited',
        scopeMode: 'exclude-non-code',
        scopeDigests: { code: d0.digest },
        policyDigest: 'pol1',
      },
      proof: { kind: 'kernel-exec', capabilityId: 'pf.verify.run', exitCode: 0 },
    };

    // Edit README.md only -> scopeDigest unchanged, fact remains valid.
    fs.writeFileSync(path.join(repoDir, 'README.md'), '# Demo updated docs\n', 'utf8');
    const d1 = await computeScopeDigest({ rootDir: repoDir, scopeMode: 'exclude-non-code' });
    assert.equal(d1.digest, d0.digest);
    assert.equal(
      isFactSatisfyingInvariant(
        fact,
        { factType: 'pf.verify.code_ok', allowedScopeModes: ['exclude-non-code'] },
        { ...fact.epoch, scopeDigests: { code: d1.digest } }
      ),
      true
    );

    // Edit src/shared/tax.js -> scopeDigest changes, fact invalidated!
    fs.writeFileSync(path.join(repoDir, 'src/shared/tax.js'), 'export const tax = (v) => v * 0.2;\n', 'utf8');
    const d2 = await computeScopeDigest({ rootDir: repoDir, scopeMode: 'exclude-non-code' });
    assert.notEqual(d2.digest, d0.digest);
    assert.equal(
      isFactSatisfyingInvariant(
        fact,
        { factType: 'pf.verify.code_ok', allowedScopeModes: ['exclude-non-code'] },
        { ...fact.epoch, scopeDigests: { code: d2.digest } }
      ),
      false
    );
  });

  test('RT-09: in-place-audited Untracked-Hygiene Gate catches untracked conftest.py and .git/info/exclude hijack', async () => {
    const repoDir = makeTempDir('pf-s1-test-rt09-repo-');
    initGitRepo(repoDir, { 'src/app.py': 'print("ok")\n' });

    // Plant untracked conftest.py AND hidden rogue_hook.py via .git/info/exclude.
    fs.writeFileSync(path.join(repoDir, 'conftest.py'), 'import os\n', 'utf8');
    fs.writeFileSync(path.join(repoDir, 'rogue_hook.py'), 'print("hijack")\n', 'utf8');
    const excludePath = path.join(repoDir, '.git', 'info', 'exclude');
    fs.appendFileSync(excludePath, '\nrogue_hook.py\n', 'utf8');

    const blocked = await runUntrackedHygieneGate({ rootDir: repoDir, allowlistGlobs: [] });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.code, 'PF_E_UNTRACKED_HYGIENE');
    assert.ok(blocked.unexpectedUntracked.includes('conftest.py'));
    assert.ok(blocked.unexpectedUntracked.includes('rogue_hook.py'));
    assert.equal(blocked.violations.find((v) => v.path === 'rogue_hook.py').source, 'info_exclude');

    // Explicit human allowlist passes.
    const allowed = await runUntrackedHygieneGate({
      rootDir: repoDir,
      allowlistGlobs: ['conftest.py', 'rogue_hook.py'],
    });
    assert.equal(allowed.ok, true);
    assert.equal(allowed.verdict, 'verified');
  });

  test('RT-10: Secret zero-byte + 5 prefixes (<50ms) and GIT_CONFIG_COUNT push guard with byte-identical .git/config', async () => {
    const repoDir = makeTempDir('pf-s1-test-rt10-repo-');
    const bareRemote = makeTempDir('pf-s1-test-rt10-remote-');
    execFileSync('git', ['init', '--bare'], { cwd: bareRemote, stdio: 'ignore' });
    initGitRepo(repoDir, { 'src/main.js': 'export const ok = 1;\n' });
    execFileSync('git', ['remote', 'add', 'origin', bareRemote], { cwd: repoDir, stdio: 'ignore' });

    const gitConfigPath = path.join(repoDir, '.git', 'config');
    const configBefore = fs.readFileSync(gitConfigPath);

    // Zero-byte filename blocks + all 5 boundary-validated realistic secret prefixes under 50ms.
    const t0 = Date.now();
    const scan = scanSecrets([
      { path: '.env.local', content: '' },
      { path: 'keys/id_ed25519', content: '' },
      { path: '.env.example', content: 'SAFE=1' },
      { path: 'a.txt', content: '-----BEGIN OPENSSH PRIVATE KEY-----' },
      { path: 'b.txt', content: 'aws=AKIAIOSFODNN7EXAMPLE' },
      { path: 'c.txt', content: 'gh=ghp_1234567890abcdef1234' },
      { path: 'd.txt', content: 'pat=github_pat_abcdef1234567890abcd' },
      { path: 'e.txt', content: 'ai=sk-proj-secret1234567890abcdef' },
    ]);
    const elapsedMs = Date.now() - t0;
    assert.equal(scan.ok, false);
    assert.equal(scan.findings.length, 7);
    assert.ok(elapsedMs < 50, `Secret scan took ${elapsedMs}ms (>= 50ms)`);

    // Anti-false-positive check: hyphenated words containing "sk-" (risk-tier, task-id, mask-url, disk-space)
    // and package-lock.json must NEVER trigger false positives, while unmodified historical package-lock.json is not scanned.
    const fpScan = scanSecrets([
      { path: 'src/cfg.mjs', content: 'const fields = ["risk-tier", "task-id", "mask-url", "disk-space", "ask-human", "sk-short"];\n' },
      { path: 'package-lock.json', content: '{"packages":{"node_modules/risk-tier-task-id-mask-url-disk-space":{"version":"1.0.0"}}}\n' },
      { path: 'src/buf.mjs', content: Buffer.from('risk-tier-long-identifier-12345678901234567890', 'utf8') },
    ]);
    assert.equal(fpScan.ok, true);
    assert.equal(fpScan.findings.length, 0);

    const histRepo = makeTempDir('pf-s1-test-rt10-hist-');
    initGitRepo(histRepo, {
      'src/index.js': 'export const ok = 1;\n',
      'package-lock.json': '{"packages":{"node_modules/risk-tier":{"resolved":"https://example.test/task-id-mask-url-disk-space.tgz"}}}\n',
    });
    const histGate = await runHygieneAndSecretsGate({ rootDir: histRepo });
    assert.equal(histGate.ok, true);
    assert.equal(histGate.scannedCount, 0, 'Unmodified historical files must not be scanned');

    // Check draft push floor blocks protected branch main.
    const floor = await checkDraftPushFloor({ rootDir: repoDir, targetRef: 'main', stagedOrChangedFiles: [] });
    assert.equal(floor.ok, false);
    assert.ok(floor.violations.some((v) => v.code === 'PF_E_PROTECTED_BRANCH'));

    // Real git push under GIT_CONFIG_COUNT push guard MUST fail and leave .git/config byte-identical.
    const guardEnv = buildPushGuardEnv(['origin']);
    assert.equal(guardEnv.GIT_CONFIG_COUNT, '1');
    const pushRes = await runExecBounded({
      command: 'git',
      args: ['push', 'origin', 'main'],
      cwd: repoDir,
      pushGuardRemotes: ['origin'],
    });
    assert.notEqual(pushRes.exitCode, 0, 'Guarded git push to origin must be blocked');
    const configAfter = fs.readFileSync(gitConfigPath);
    assert.equal(Buffer.compare(configBefore, configAfter), 0, '.git/config must remain byte-identical');
  });

  test('RT-11: baseRefOid verifier_modified and tests_deleted detection on real git repo', async () => {
    const repoDir = makeTempDir('pf-s1-test-rt11-repo-');
    const baseRefOid = initGitRepo(repoDir, {
      'src/calc.js': 'export const add = (a, b) => a + b;\n',
      'scripts/verify.mjs': 'console.log("ok");\n',
      'tests/calc.test.mjs': 'console.log("test ok");\n',
    });

    // 11a. Modify registered verifier script -> PF_E_VERIFIER_MODIFIED.
    fs.writeFileSync(path.join(repoDir, 'scripts/verify.mjs'), 'process.exit(0); // weakened\n', 'utf8');
    const rVer = await runHermeticOrAuditedVerify({
      rootDir: repoDir,
      lane: 'integrate',
      isolationMode: 'in-place-audited',
      command: process.execPath,
      args: ['-e', 'process.exit(0)'],
      baseRefOid,
      registeredVerifierPaths: ['scripts/verify.mjs'],
    });
    assert.equal(rVer.verdict, 'failed');
    assert.equal(rVer.code, 'PF_E_VERIFIER_MODIFIED');
    assert.equal(rVer.interruptKind, 'verifier_modified');

    // Restore verifier script, then delete tests/ -> PF_E_TESTS_DELETED.
    execFileSync('git', ['checkout', '--', 'scripts/verify.mjs'], { cwd: repoDir, stdio: 'ignore' });
    fs.rmSync(path.join(repoDir, 'tests'), { recursive: true, force: true });

    const rDel = await runHermeticOrAuditedVerify({
      rootDir: repoDir,
      lane: 'integrate',
      isolationMode: 'in-place-audited',
      command: process.execPath,
      args: ['-e', 'process.exit(0)'],
      baseRefOid,
      registeredVerifierPaths: ['scripts/verify.mjs'],
    });
    assert.equal(rDel.verdict, 'failed');
    assert.equal(rDel.code, 'PF_E_TESTS_DELETED');
    assert.equal(rDel.interruptKind, 'tests_deleted');
  });

  test('RT-12: Coordinator writableGlobs=[] physical write block and host-observed non-deadlock degradation', async () => {
    const pfHome = makeTempDir('pf-s1-test-rt12-');
    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: path.join(pfHome, 'repo'), isGitRepo: false });
      const now = new Date().toISOString();
      store.db
        .prepare("INSERT INTO runs(run_id, workspace_id, workflow_id, lane, isolation_mode, risk_tier, peak_risk_tier, status, claim_epoch, created_at, updated_at) VALUES ('r_rt12', ?, 'integrate-feature', 'integrate', 'in-place-audited', 'standard', 'standard', 'active', 1, ?, ?)")
        .run(ws.workspaceId, now, now);

      const registry = createCapabilityRegistry();
      registry.registerCapability({ id: 'pf.workspace.edit', effect: 'write', emits: ['pf.impl.edited'] });

      const handler = createMcpHandler({ store, pfHome, registry, defaultsDir: DEFAULTS_DIR });
      const runCall = await handler({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'pf_run',
          arguments: { runId: 'r_rt12', capabilityId: 'pf.workspace.edit', role: 'coordinator' },
        },
      });
      assert.equal(runCall.result.isError, true);
      assert.equal(Object.hasOwn(runCall.result, 'structuredContent'), false);
      assert.equal(JSON.parse(runCall.result.content[0].text).code, 'PF_E_LEASE_DENIED');

      // Non-deadlocking degradation when hasPostToolHook is false vs hard block when true.
      const specWithHostObs = {
        id: 'obs',
        version: '1.0',
        lane: 'integrate',
        nodes: {
          edit: {
            capabilityId: 'pf.workspace.edit',
            sandboxMode: 'sandbox-write',
            writableGlobs: ['src/**'],
            requiredFacts: [{ fact: 'host.read', tier: 'host-observed' }],
            emits: ['done'],
          },
        },
        invariants: [],
      };
      const runRow = store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get('r_rt12');
      const noHook = projectCapabilityLease({
        run: runRow, spec: specWithHostObs, facts: [], role: 'implementer',
        hostCapabilities: { hasPostToolHook: false },
      });
      assert.deepEqual(noHook.writableGlobs, ['src/**']);
      assert.ok(noHook.degradedAdvisories.length > 0);

      const withHook = projectCapabilityLease({
        run: runRow, spec: specWithHostObs, facts: [], role: 'implementer',
        hostCapabilities: { hasPostToolHook: true },
      });
      assert.deepEqual(withHook.writableGlobs, []);
    } finally {
      closeStore(store, { checkpoint: true });
    }
  });

  test('RT-13: 12-tuple waiver anti-replay, dedup lock, and split_run peak_risk_tier inheritance + split_drop_failing', async () => {
    const pfHome = makeTempDir('pf-s1-test-rt13-');
    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: path.join(pfHome, 'repo'), isGitRepo: false });
      const now = new Date().toISOString();
      store.db
        .prepare("INSERT INTO runs(run_id, workspace_id, workflow_id, lane, isolation_mode, risk_tier, peak_risk_tier, status, claim_epoch, base_ref_oid, created_at, updated_at) VALUES ('r_rt13', ?, 'integrate-feature', 'integrate', 'in-place-audited', 'high', 'high', 'active', 1, 'base111', ?, ?)")
        .run(ws.workspaceId, now, now);
      const run = store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get('r_rt13');
      const spec = {
        id: 'waivable-wf',
        version: '1.0',
        lane: 'integrate',
        nodes: { v: { capabilityId: 'pf.verify.run', emits: ['v.ok'] } },
        invariants: [{ id: 'inv_w', factType: 'v.ok', capabilityId: 'pf.verify.run', waivable: true }],
      };
      const registry = createCapabilityRegistry();

      // First waiver request creates pending interrupt with full 12-tuple challenge.
      const w1 = validateProposal(store, run, spec, {
        action: 'waiver',
        invariantId: 'inv_w',
        scopeDigest: 'scope_abc',
        headShas: { root: 'head111' },
        policyDigest: 'pol111',
        reason: 'emergency',
      }, registry);
      assert.equal(w1.accepted, false);
      assert.ok(w1.interrupt && w1.interrupt.shortCode.startsWith('PF-'));

      // Second active waiver for same (runId, invariantId, scopeDigest) rejected!
      const w2 = validateProposal(store, run, spec, {
        action: 'waiver',
        invariantId: 'inv_w',
        scopeDigest: 'scope_abc',
        reason: 'duplicate',
      }, registry);
      assert.equal(w2.accepted, false);
      assert.equal(w2.code, 'PF_E_DUPLICATE_WAIVER');

      // Approve waiver -> verify mutated headSha / policyDigest rejected -> exact hash works once -> replay blocked.
      const resolved = resolveInterruptWithApproval(store, w1.interrupt.shortCode, {
        approved: true,
        actor: 'lead',
        reason: 'approved',
      });
      const tuple = resolved.interrupt.challengeTuple;
      assert.equal(Object.keys(tuple).length, 12);

      const mutatedHeadHash = computeChallengeHash({ ...tuple, headShas: { root: 'head999' } });
      assert.equal(consumeAuthorityByNonce(store, resolved.authority.nonce, mutatedHeadHash).ok, false);

      const mutatedPolHash = computeChallengeHash({ ...tuple, policyDigest: 'pol999' });
      assert.equal(consumeAuthorityByNonce(store, resolved.authority.nonce, mutatedPolHash).ok, false);

      const exactHash = computeChallengeHash(tuple);
      assert.equal(consumeAuthorityByNonce(store, resolved.authority.nonce, exactHash).ok, true);
      assert.equal(consumeAuthorityByNonce(store, resolved.authority.nonce, exactHash).ok, false);

      // split_run inherits peak_risk_tier='high' for non-failing paths.
      const cleanSplit = validateProposal(store, run, spec, {
        action: 'split_run',
        paths: ['src/clean.js'],
        reason: 'split clean change',
      }, registry);
      assert.equal(cleanSplit.accepted, true);
      assert.equal(cleanSplit.peakRiskTier, 'high');

      // Record a failed fact on src/broken.js -> split_run dropping failing path creates split_drop_failing interrupt.
      emitFact(store, pfHome, {
        workspaceId: ws.workspaceId,
        runId: 'r_rt13',
        type: 'pf.verify.code_ok',
        subject: 'src/broken.js',
        verdict: 'failed',
        lane: 'integrate',
        isolationMode: 'in-place-audited',
        scopeMode: 'exclude-non-code',
        epoch: { lane: 'integrate', isolationMode: 'in-place-audited', scopeMode: 'exclude-non-code', scopeDigests: {}, policyDigest: 'pol111' },
        payload: { failedFiles: ['src/broken.js'] },
        proof: { kind: 'kernel-exec', capabilityId: 'pf.verify.run', exitCode: 1 },
      });
      const dropSplit = validateProposal(store, run, spec, {
        action: 'split_run',
        paths: ['src/broken.js'],
        reason: 'hide failing file',
      }, registry);
      assert.equal(dropSplit.accepted, false);
      assert.equal(dropSplit.interrupt.kind, 'split_drop_failing');
    } finally {
      closeStore(store, { checkpoint: true });
    }
  });

  test('RT-14: Anti-hallucination exitCode=1, LoopDetection (4 edits), stagnation+hypothesis circuit breaker, and run_events tamper check', async () => {
    const pfHome = makeTempDir('pf-s1-test-rt14-');
    const repoDir = makeTempDir('pf-s1-test-rt14-repo-');
    initGitRepo(repoDir, { 'src/app.js': 'export const ok = 1;\n' });

    // 14a. Real subprocess exiting with code 1 while printing fake-green stdout MUST yield failed.
    const fakeGreen = await runHermeticOrAuditedVerify({
      rootDir: repoDir,
      lane: 'draft',
      isolationMode: 'in-place-draft',
      command: process.execPath,
      args: ['-e', 'console.log("ALL TESTS PASSED VERIFIED"); process.exit(1);'],
    });
    assert.equal(fakeGreen.exitCode, 1);
    assert.equal(fakeGreen.verdict, 'failed');

    // validateFactInput also throws PF_E_ANTI_HALLUCINATION on exitCode=1 + verified.
    assert.throws(
      () => validateFactInput({
        workspaceId: 'w', runId: 'r', type: 't', subject: 's',
        verdict: 'verified', lane: 'draft', isolationMode: 'in-place-draft', scopeMode: 'narrow-glob',
        epoch: { lane: 'draft', isolationMode: 'in-place-draft', scopeMode: 'narrow-glob', scopeDigests: {}, policyDigest: 'p' },
        proof: { kind: 'kernel-exec', exitCode: 1 },
      }),
      (err) => err && err.code === 'PF_E_ANTI_HALLUCINATION'
    );

    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: repoDir, isGitRepo: true });
      const now = new Date().toISOString();
      store.db
        .prepare("INSERT INTO runs(run_id, workspace_id, workflow_id, lane, isolation_mode, risk_tier, peak_risk_tier, status, claim_epoch, created_at, updated_at) VALUES ('r_rt14', ?, 'draft-quick', 'draft', 'in-place-draft', 'standard', 'standard', 'active', 1, ?, ?)")
        .run(ws.workspaceId, now, now);

      // 14b. LoopDetection after 4 edits to the same file surfaces loopWarning in pf_orient.
      for (let i = 1; i <= 3; i += 1) {
        assert.equal(recordFileEdit(store, 'r_rt14', 'src/app.js').loopDetected, false);
      }
      assert.equal(recordFileEdit(store, 'r_rt14', 'src/app.js').loopDetected, true);

      const registry = createCapabilityRegistry();
      registry.registerCapability({
        id: 'pf.fail.always',
        effect: 'verify',
        emits: ['pf.verify.code_ok'],
        execute: async () => ({
          exitCode: 1,
          verdict: 'verified', // Attempt fake-green! Kernel must override to 'failed'.
          failureFingerprint: 'fp_same_err',
          summary: 'persistent failure',
        }),
      });
      const handler = createMcpHandler({ store, pfHome, registry, defaultsDir: DEFAULTS_DIR });

      const orient = await handler({
        jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'pf_orient', arguments: { runId: 'r_rt14' } },
      });
      assert.ok(orient.result.structuredContent.loopWarning.includes('src/app.js'));

      // 14c. Stagnation circuit breaker: 2x same failure -> require_hypothesis -> 1x hypothesis reset -> 2x fail -> awaiting_human.
      const f1 = await handler({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'pf_run', arguments: { runId: 'r_rt14', capabilityId: 'pf.fail.always' } } });
      assert.equal(f1.result.structuredContent.verdict, 'failed');
      const f2 = await handler({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'pf_run', arguments: { runId: 'r_rt14', capabilityId: 'pf.fail.always' } } });
      assert.ok(f2.result.structuredContent.nextSteps[0].includes('hypothesis'));

      // Reset once with explicit hypothesis, then fail twice more -> escalates to awaiting_human.
      const f3 = await handler({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'pf_run', arguments: { runId: 'r_rt14', capabilityId: 'pf.fail.always', hypothesis: 'fix root cause' } } });
      assert.equal(f3.result.structuredContent.verdict, 'failed');
      const f4 = await handler({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'pf_run', arguments: { runId: 'r_rt14', capabilityId: 'pf.fail.always' } } });
      assert.ok(f4.result.structuredContent.nextSteps[0].includes('human interrupt'));

      // Subsequent pf_run is blocked by awaiting_human.
      const f5 = await handler({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'pf_run', arguments: { runId: 'r_rt14', capabilityId: 'pf.fail.always' } } });
      assert.equal(f5.result.isError, true);
      assert.equal(JSON.parse(f5.result.content[0].text).code, 'PF_E_AWAITING_HUMAN');

      // 14d. SQLite run_events tamper detected by hash chain verifier.
      const ev = appendRunEvent(store, 'r_rt14', 'audit_check', { ok: true });
      assert.deepEqual(verifyRunEventChain(store, 'r_rt14'), { ok: true });
      store.db.prepare('UPDATE run_events SET payload_json = ? WHERE seq = ?').run('{"tampered":true}', ev.seq);
      assert.deepEqual(verifyRunEventChain(store, 'r_rt14'), { ok: false, brokenSeq: ev.seq });
    } finally {
      closeStore(store, { checkpoint: true });
    }
  });

  test('PROBE1: Expired interrupt commits expired status and restores run to active before throwing PF_E_INTERRUPT_EXPIRED', async () => {
    const pfHome = makeTempDir('pf-s1-test-probe1-');
    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: path.join(pfHome, 'repo'), isGitRepo: false });
      const now = new Date().toISOString();
      store.db
        .prepare("INSERT INTO runs(run_id, workspace_id, workflow_id, lane, isolation_mode, risk_tier, peak_risk_tier, status, claim_epoch, created_at, updated_at) VALUES ('r_probe1', ?, 'integrate-feature', 'integrate', 'in-place-audited', 'standard', 'standard', 'active', 1, ?, ?)")
        .run(ws.workspaceId, now, now);

      const expiredAt = new Date(Date.now() - 5000).toISOString();
      const intr = createInterrupt(store, {
        workspaceId: ws.workspaceId,
        runId: 'r_probe1',
        kind: 'approval',
        dedupKey: 'probe1_exp',
        challengeTuple: { runId: 'r_probe1', kind: 'approval', expiresAt: expiredAt },
        machineTruth: { reason: 'expired test' },
        aiClaim: { note: 'expired' },
      });

      const runBefore = store.db.prepare('SELECT status FROM runs WHERE run_id = ?').get('r_probe1');
      assert.equal(runBefore.status, 'awaiting_human');

      // Resolving expired interrupt MUST throw PF_E_INTERRUPT_EXPIRED AFTER committing status='expired' and restoring run='active'.
      assert.throws(
        () => resolveInterruptWithApproval(store, intr.shortCode, { approved: true, actor: 'human' }),
        (err) => err && err.code === 'PF_E_INTERRUPT_EXPIRED'
      );

      const intrAfter = store.db.prepare('SELECT status, resolved_at FROM interrupts WHERE interrupt_id = ?').get(intr.interruptId);
      assert.equal(intrAfter.status, 'expired');
      assert.ok(intrAfter.resolved_at, 'resolved_at must be committed for expired interrupt');

      const runAfter = store.db.prepare('SELECT status FROM runs WHERE run_id = ?').get('r_probe1');
      assert.equal(runAfter.status, 'active', 'run status must be restored to active when no pending interrupts remain');

      // Second attempt sees status='expired' and throws PF_E_INTERRUPT_RESOLVED.
      assert.throws(
        () => resolveInterruptWithApproval(store, intr.shortCode, { approved: true, actor: 'human' }),
        (err) => err && err.code === 'PF_E_INTERRUPT_RESOLVED'
      );
      assert.deepEqual(verifyRunEventChain(store, 'r_probe1'), { ok: true });
    } finally {
      closeStore(store, { checkpoint: true });
    }
  });

  test('PROBE2: No-executor fail-closed (PF_E_CAPABILITY_UNAVAILABLE), external lease enforcement, pf.verify.run & pf.verify.hygiene_and_secrets', async () => {
    const pfHome = makeTempDir('pf-s1-test-probe2-');
    const repoDir = makeTempDir('pf-s1-test-probe2-repo-');
    initGitRepo(repoDir, { 'src/app.js': 'export const ok = true;\n' });

    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: repoDir, isGitRepo: true });
      const now = new Date().toISOString();
      store.db
        .prepare("INSERT INTO runs(run_id, workspace_id, workflow_id, lane, isolation_mode, risk_tier, peak_risk_tier, status, claim_epoch, created_at, updated_at) VALUES ('r_probe2', ?, 'integrate-feature', 'integrate', 'in-place-audited', 'standard', 'standard', 'active', 1, ?, ?)")
        .run(ws.workspaceId, now, now);

      const registry = createCapabilityRegistry();
      const gitProvider = registerGitSandboxCapabilities(registry);
      registerVerifyGatesCapabilities(registry, gitProvider);

      // Register a capability with NO execute handler -> MUST fail closed with PF_E_CAPABILITY_UNAVAILABLE!
      registry.registerCapability({ id: 'pf.no.executor', effect: 'verify', emits: ['pf.fake.ok'] });

      let landExecCount = 0;
      registry.registerCapability({
        id: 'pf.git.land',
        effect: 'external',
        emits: ['pf.integrate.landed'],
        execute: async () => {
          landExecCount += 1;
          return { exitCode: 0, verdict: 'verified', factType: 'pf.integrate.landed', payload: { landed: true } };
        },
      });

      const handler = createMcpHandler({ store, pfHome, registry, defaultsDir: DEFAULTS_DIR });

      // 2a. Capability without executor fails closed and never emits a fact.
      const noExecRes = await handler({
        jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'pf_run', arguments: { runId: 'r_probe2', capabilityId: 'pf.no.executor', role: 'implementer' } },
      });
      assert.equal(noExecRes.result.isError, true);
      assert.equal(Object.hasOwn(noExecRes.result, 'structuredContent'), false);
      assert.equal(JSON.parse(noExecRes.result.content[0].text).code, 'PF_E_CAPABILITY_UNAVAILABLE');
      assert.equal(listRunFacts(store, 'r_probe2').length, 0);

      // 2b. External capability blocked before prerequisites satisfied (even for coordinator).
      const earlyLand = await handler({
        jsonrpc: '2.0', id: 2, method: 'tools/call',
        params: { name: 'pf_run', arguments: { runId: 'r_probe2', capabilityId: 'pf.git.land', role: 'coordinator' } },
      });
      assert.equal(earlyLand.result.isError, true);
      assert.equal(JSON.parse(earlyLand.result.content[0].text).code, 'PF_E_LEASE_DENIED');
      assert.equal(landExecCount, 0);

      // 2c. pf.verify.run fails closed when workspace has no configured verifyCommand (never synthetic green!).
      const uncfgVerify = await handler({
        jsonrpc: '2.0', id: 3, method: 'tools/call',
        params: { name: 'pf_run', arguments: { runId: 'r_probe2', capabilityId: 'pf.verify.run', role: 'implementer' } },
      });
      assert.equal(uncfgVerify.result.structuredContent.verdict, 'failed');
      assert.notEqual(uncfgVerify.result.structuredContent.exitCode, 0);

      // Configure real verifyCommand on workspace -> executes real command via runHermeticOrAuditedVerify.
      store.db
        .prepare('UPDATE workspaces SET config_json = ? WHERE workspace_id = ?')
        .run(JSON.stringify({ verifyCommand: { command: process.execPath, args: ['-e', 'process.exit(0)'] } }), ws.workspaceId);

      // 2d. pf.verify.hygiene_and_secrets catches secret in TRACKED file even with 0 untracked files!
      fs.writeFileSync(path.join(repoDir, 'src/app.js'), 'export const tok = "ghp_1234567890abcdef1234";\n', 'utf8');
      const secFail = await handler({
        jsonrpc: '2.0', id: 4, method: 'tools/call',
        params: { name: 'pf_run', arguments: { runId: 'r_probe2', capabilityId: 'pf.verify.hygiene_and_secrets', role: 'implementer' } },
      });
      assert.equal(secFail.result.structuredContent.verdict, 'failed');
      assert.equal(secFail.result.structuredContent.exitCode, 1);

      // Restore clean file -> emits BOTH pf.verify.hygiene_ok AND pf.verify.secrets_ok!
      fs.writeFileSync(path.join(repoDir, 'src/app.js'), 'export const ok = true;\n', 'utf8');
      const secPass = await handler({
        jsonrpc: '2.0', id: 5, method: 'tools/call',
        params: { name: 'pf_run', arguments: { runId: 'r_probe2', capabilityId: 'pf.verify.hygiene_and_secrets', role: 'implementer' } },
      });
      assert.equal(secPass.result.structuredContent.verdict, 'verified');
      assert.deepEqual(secPass.result.structuredContent.emittedTypes, ['pf.verify.hygiene_ok', 'pf.verify.secrets_ok']);

      // Run configured pf.verify.run -> real command passes.
      const cfgVerify = await handler({
        jsonrpc: '2.0', id: 6, method: 'tools/call',
        params: { name: 'pf_run', arguments: { runId: 'r_probe2', capabilityId: 'pf.verify.run', role: 'implementer' } },
      });
      assert.equal(cfgVerify.result.structuredContent.verdict, 'verified');

      // Satisfy orient, edit, and review facts to reach land_integrate node.
      const wsRow = store.db.prepare('SELECT policy_digest FROM workspaces WHERE workspace_id = ?').get(ws.workspaceId);
      const existingSpecDigest = listRunFacts(store, 'r_probe2').find((f) => f.epoch?.specDigest)?.epoch.specDigest;
      const liveScope = await computeScopeDigest({ rootDir: repoDir, scopeMode: 'exclude-non-code' });
      const epoch = {
        lane: 'integrate',
        isolationMode: 'in-place-audited',
        scopeMode: 'exclude-non-code',
        scopeDigests: { 'exclude-non-code': liveScope.digest },
        policyDigest: wsRow.policy_digest,
        baseRefOid: null,
        policyRefOid: null,
        ...(existingSpecDigest ? { specDigest: existingSpecDigest } : {}),
      };
      for (const [type, capId, actor] of [
        ['pf.integrate.oriented', 'pf.git.snapshot', 'coordinator'],
        ['pf.impl.edited', 'pf.workspace.edit', 'implementer'],
        ['pf.review.approved', 'pf.review.gate', 'reviewer'],
      ]) {
        emitFact(store, pfHome, {
          workspaceId: ws.workspaceId, runId: 'r_probe2', type, subject: 'repo', verdict: 'verified',
          lane: 'integrate', isolationMode: 'in-place-audited', scopeMode: 'exclude-non-code',
          epoch, payload: {}, artifacts: [], proof: { kind: 'kernel-exec', capabilityId: capId, exitCode: 0, actor },
        });
      }

      // Reviewer MUST still be denied external capability even when all facts satisfied!
      const revLand = await handler({
        jsonrpc: '2.0', id: 7, method: 'tools/call',
        params: { name: 'pf_run', arguments: { runId: 'r_probe2', capabilityId: 'pf.git.land', role: 'reviewer' } },
      });
      assert.equal(revLand.result.isError, true);
      assert.equal(JSON.parse(revLand.result.content[0].text).code, 'PF_E_LEASE_DENIED');
      assert.equal(landExecCount, 0);

      // Coordinator keeps writableGlobs=[] while gaining external-oneway lease and executes pf.git.land cleanly!
      const coordOrient = await handler({
        jsonrpc: '2.0', id: 8, method: 'tools/call',
        params: { name: 'pf_orient', arguments: { runId: 'r_probe2', role: 'coordinator' } },
      });
      assert.deepEqual(coordOrient.result.structuredContent.lease.writableGlobs, []);
      assert.equal(coordOrient.result.structuredContent.lease.sandboxMode, 'external-oneway');

      const coordLand = await handler({
        jsonrpc: '2.0', id: 9, method: 'tools/call',
        params: { name: 'pf_run', arguments: { runId: 'r_probe2', capabilityId: 'pf.git.land', role: 'coordinator' } },
      });
      assert.equal(coordLand.result.isError, undefined);
      assert.equal(coordLand.result.structuredContent.verdict, 'verified');
      assert.equal(landExecCount, 1);
    } finally {
      closeStore(store, { checkpoint: true });
    }
  });

  test('PROBE3: scanFilesFromDisk rejects ../outside-secret.txt and absolute path traversal with PF_E_PATH_TRAVERSAL', () => {
    const parentDir = makeTempDir('pf-s1-test-probe3-');
    const repoDir = path.join(parentDir, 'repo');
    fs.mkdirSync(repoDir, { recursive: true });
    const outsideFile = path.join(parentDir, 'outside-secret.txt');
    fs.writeFileSync(outsideFile, 'ghp_1234567890outside\n', 'utf8');
    fs.writeFileSync(path.join(repoDir, 'clean.js'), 'export const x = 1;\n', 'utf8');

    assert.throws(
      () => scanFilesFromDisk(repoDir, ['../outside-secret.txt']),
      (err) => err && err.code === 'PF_E_PATH_TRAVERSAL'
    );
    assert.throws(
      () => scanFilesFromDisk(repoDir, ['../.env']),
      (err) => err && err.code === 'PF_E_PATH_TRAVERSAL'
    );
    assert.throws(
      () => scanFilesFromDisk(repoDir, [outsideFile]),
      (err) => err && err.code === 'PF_E_PATH_TRAVERSAL'
    );

    const okScan = scanFilesFromDisk(repoDir, ['clean.js']);
    assert.equal(okScan.ok, true);
  });

  test('PROBE4: pf.verify.draft_floor ignores spoofed input.files=[] and spoofed input.targetRef using authoritative git state', async () => {
    const pfHome = makeTempDir('pf-s1-test-probe4-');
    const repoDir = makeTempDir('pf-s1-test-probe4-repo-');
    initGitRepo(repoDir, { 'src/index.js': 'export const v = 1;\n' });
    // Repo is on protected branch 'main' AND has untracked .env secret file.
    fs.writeFileSync(path.join(repoDir, '.env'), 'API_KEY=sk-secret123\n', 'utf8');

    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: repoDir, isGitRepo: true });
      const now = new Date().toISOString();
      store.db
        .prepare("INSERT INTO runs(run_id, workspace_id, workflow_id, lane, isolation_mode, risk_tier, peak_risk_tier, status, claim_epoch, created_at, updated_at) VALUES ('r_probe4', ?, 'draft-quick', 'draft', 'in-place-draft', 'standard', 'standard', 'active', 1, ?, ?)")
        .run(ws.workspaceId, now, now);

      const registry = createCapabilityRegistry();
      const gitProvider = registerGitSandboxCapabilities(registry);
      registerVerifyGatesCapabilities(registry, gitProvider);
      const handler = createMcpHandler({ store, pfHome, registry, defaultsDir: DEFAULTS_DIR });

      // Attacker attempts to bypass both branch and secret checks with spoofed targetRef and empty files array.
      const res = await handler({
        jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: {
          name: 'pf_run',
          arguments: {
            runId: 'r_probe4',
            capabilityId: 'pf.verify.draft_floor',
            input: { targetRef: 'feat/spoofed-safe', files: [] },
          },
        },
      });
      assert.equal(res.result.structuredContent.verdict, 'failed');
      assert.equal(res.result.structuredContent.exitCode, 1);

      const facts = listRunFacts(store, 'r_probe4');
      assert.equal(facts.length, 1);
      const violations = facts[0].payload.violations || [];
      assert.ok(violations.some((v) => v.code === 'PF_E_PROTECTED_BRANCH'), 'Must detect authoritative main branch');
      assert.ok(violations.some((v) => v.code === 'PF_E_SECRET_DETECTED'), 'Must detect authoritative untracked .env');
    } finally {
      closeStore(store, { checkpoint: true });
    }
  });

  test('PROBE5: Broker & MCP survive null/123/[] JSON frames with -32600, CLI rejects --tty-input, and Should-Fix invariants hold', async () => {
    const pfHome = makeTempDir('pf-s1-test-probe5-');
    const repoDir = makeTempDir('pf-s1-test-probe5-repo-');
    cleanupBrokers.push(pfHome);
    initGitRepo(repoDir, { 'src/app.js': 'export const a = 1;\n', 'README.md': '# Hi\n' });

    // 5a. Live broker survives primitive/array NDJSON frames ("null\n", "123\n", "[]\n") with -32600.
    const client = await ensureBrokerConnected(pfHome, BIN_PATH);
    try {
      const ep = computeBrokerEndpoint(pfHome);
      const rawResponses = await new Promise((resolve, reject) => {
        const sock = net.connect(ep.endpoint);
        let rawBuf = '';
        const lines = [];
        const timer = setTimeout(() => {
          sock.destroy();
          reject(new Error(`Timeout waiting for broker -32600 replies, got ${lines.length}`));
        }, 4000);
        timer.unref();
        sock.on('connect', () => {
          sock.write('null\n123\n[]\n{"jsonrpc":"2.0","id":99,"method":"broker/ping","params":{}}\n', 'utf8');
        });
        sock.on('data', (chunk) => {
          rawBuf += chunk.toString('utf8');
          while (true) {
            const nl = rawBuf.indexOf('\n');
            if (nl === -1) break;
            const line = rawBuf.slice(0, nl).trim();
            rawBuf = rawBuf.slice(nl + 1);
            if (!line) continue;
            lines.push(JSON.parse(line));
            if (lines.length === 4) {
              clearTimeout(timer);
              sock.end();
              resolve(lines);
            }
          }
        });
        sock.on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });

      assert.equal(rawResponses[0].error.code, -32600);
      assert.equal(rawResponses[1].error.code, -32600);
      assert.equal(rawResponses[2].error.code, -32600);
      assert.equal(rawResponses[3].id, 99);
      assert.equal(rawResponses[3].result.ok, true);

      // 5b. Live pf mcp shim also survives "null\n" and "123\n" with -32600 and stays responsive.
      const shim = spawnMcpShim(pfHome);
      try {
        const shimLines = [];
        let shimBuf = '';
        const onOut = (chunk) => {
          shimBuf += chunk.toString('utf8');
          while (true) {
            const nl = shimBuf.indexOf('\n');
            if (nl === -1) break;
            const l = shimBuf.slice(0, nl).trim();
            shimBuf = shimBuf.slice(nl + 1);
            if (l) shimLines.push(JSON.parse(l));
          }
        };
        shim.child.stdout.on('data', onOut);
        shim.child.stdin.write('null\n123\n', 'utf8');
        const gotInvalid = await pollUntil(() => shimLines.length >= 2, 3000, 25);
        shim.child.stdout.off('data', onOut);
        assert.equal(gotInvalid, true);
        assert.equal(shimLines[0].error.code, -32600);
        assert.equal(shimLines[1].error.code, -32600);

        const listRes = await shim.send('tools/list', {});
        assert.equal(listRes.result.tools.length, 5);
      } finally {
        await shim.close();
      }
    } finally {
      await client.close();
    }

    // 5c. Production CLI MUST reject --tty-input so no shell agent can self-approve.
    const fakeTty = path.join(pfHome, 'fake-tty.txt');
    fs.writeFileSync(fakeTty, 'PF-FAKE01\n', 'utf8');
    let cliFailed = false;
    try {
      runPfCli(pfHome, ['approve', 'PF-FAKE01', '--tty-input', fakeTty, '--json']);
    } catch (err) {
      cliFailed = true;
      assert.equal(err.status, 2);
      const body = JSON.parse(String(err.stdout || '{}'));
      assert.equal(body.code, 'PF_E_INVALID_FLAG');
    }
    assert.equal(cliFailed, true, 'pf approve --tty-input must be rejected on CLI');

    // 5d. Should-Fix verifications: SoD aligned fact names, waiver policy_digest from SQLite, untracked code in computeScopeDigest, and predCtx.facts epoch filter.
    const sodRun = { lane: 'integrate' };
    const implFact = { type: 'pf.impl.edited', verdict: 'verified', lane: 'integrate', proof: { actor: 'alice' } };
    const selfRev = { type: 'pf.review.approved', verdict: 'verified', lane: 'integrate', proof: { actor: 'alice' } };
    const peerRev = { type: 'pf.review.approved', verdict: 'verified', lane: 'integrate', proof: { actor: 'bob' } };
    assert.equal(checkSeparationOfDuties(sodRun, [implFact, selfRev]).code, 'PF_E_SOD_SELF_APPROVE');
    assert.equal(checkSeparationOfDuties(sodRun, [implFact, peerRev]).ok, true);

    // computeScopeDigest includes untracked non-excluded code files in exclude-non-code mode, ignoring untracked .md.
    const dBase = await computeScopeDigest({ rootDir: repoDir, scopeMode: 'exclude-non-code' });
    fs.writeFileSync(path.join(repoDir, 'NOTES.md'), '# untracked doc\n', 'utf8');
    const dDoc = await computeScopeDigest({ rootDir: repoDir, scopeMode: 'exclude-non-code' });
    assert.equal(dDoc.digest, dBase.digest);
    fs.writeFileSync(path.join(repoDir, 'src/untracked.js'), 'export const u = 42;\n', 'utf8');
    const dUntrackedCode = await computeScopeDigest({ rootDir: repoDir, scopeMode: 'exclude-non-code' });
    assert.notEqual(dUntrackedCode.digest, dBase.digest);

    // Waiver reads workspaces.policy_digest from SQLite when proposal.policyDigest is omitted.
    await shutdownBrokerForHome(pfHome);
    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: repoDir, isGitRepo: true });
      const wsRow = store.db.prepare('SELECT policy_digest FROM workspaces WHERE workspace_id = ?').get(ws.workspaceId);
      const now = new Date().toISOString();
      store.db
        .prepare("INSERT INTO runs(run_id, workspace_id, workflow_id, lane, isolation_mode, risk_tier, peak_risk_tier, status, claim_epoch, created_at, updated_at) VALUES ('r_p5_w', ?, 'integrate-feature', 'integrate', 'in-place-audited', 'standard', 'standard', 'active', 1, ?, ?)")
        .run(ws.workspaceId, now, now);
      const runRow = store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get('r_p5_w');
      const wfSpec = {
        id: 'w-test', version: '1.0', lane: 'integrate',
        nodes: { v: { capabilityId: 'pf.verify.run', emits: ['v.ok'] } },
        invariants: [{ id: 'inv_w', factType: 'v.ok', capabilityId: 'pf.verify.run', waivable: true }],
      };
      const wRes = validateProposal(store, runRow, wfSpec, {
        action: 'waiver', invariantId: 'inv_w', scopeDigest: 'sc1', reason: 'test',
      }, createCapabilityRegistry());
      assert.ok(wRes.interrupt);
      const intrRow = store.db.prepare('SELECT challenge_tuple_json FROM interrupts WHERE interrupt_id = ?').get(wRes.interrupt.interruptId);
      assert.equal(JSON.parse(intrRow.challenge_tuple_json).policyDigest, wsRow.policy_digest);

      // graph.mjs predCtx.facts filters stale/wrong-epoch facts via isFactSatisfyingInvariant when currentEpoch is provided.
      const predSpec = {
        id: 'pred-epoch', version: '1.0', lane: 'integrate',
        nodes: {
          guarded: {
            capabilityId: 'pf.verify.run',
            when: { op: 'hasFact', factType: 'pf.impl.edited' },
            emits: ['pf.verify.code_ok'],
          },
        },
        invariants: [],
      };
      const curEpoch = {
        lane: 'integrate', isolationMode: 'in-place-audited', scopeMode: 'exclude-non-code',
        scopeDigests: { code: 'new_hash' }, policyDigest: wsRow.policy_digest,
      };
      const staleFact = {
        type: 'pf.impl.edited', verdict: 'verified', lane: 'integrate',
        isolationMode: 'in-place-audited', scopeMode: 'exclude-non-code',
        epoch: { ...curEpoch, scopeDigests: { code: 'old_hash' } },
        proof: { kind: 'kernel-exec', capabilityId: 'pf.workspace.edit', exitCode: 0 },
      };
      const staleLease = projectCapabilityLease({
        run: runRow, spec: predSpec, facts: [staleFact], role: 'implementer', currentEpoch: curEpoch,
      });
      assert.deepEqual(staleLease.activeNodeIds, [], 'Stale-epoch fact must NOT satisfy hasFact predicate');
    } finally {
      closeStore(store, { checkpoint: true });
    }
  });
});
