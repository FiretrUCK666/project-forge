// Slice 1 Live End-to-End Verification Suite (E2E #1, #2, #3).
// Runs real pf CLI, real pf broker, real pf mcp stdio shim, and real git repos
// in fully isolated temp directories under C:\Windows\Temp\opencode\pf-s1-test-*.

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, test } from 'node:test';

import {
  computeBrokerEndpoint,
  tryConnectAndPing,
} from '../../src/kernel/broker.mjs';
import {
  attachWorkspaceRoot,
  closeStore,
  openStore,
} from '../../src/kernel/store.mjs';
import { createInterrupt } from '../../src/kernel/policy.mjs';
import { runCli } from '../../src/cli/commands.mjs';
import {
  checkDraftPushFloor,
  computeScopeDigest,
} from '../../src/capabilities/git-sandbox/index.mjs';
import {
  detectTestsDeleted,
  hasAutomatedTestsAtBase,
  runUntrackedHygieneGate,
} from '../../src/capabilities/verify-gates/index.mjs';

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
  try {
    await live.client.call('broker/shutdown', {}, 1500);
  } catch {
    // Broker closes IPC on shutdown.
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

function gitEnv() {
  return {
    ...process.env,
    GIT_AUTHOR_NAME: 'pf-e2e',
    GIT_AUTHOR_EMAIL: 'pf-e2e@example.com',
    GIT_COMMITTER_NAME: 'pf-e2e',
    GIT_COMMITTER_EMAIL: 'pf-e2e@example.com',
  };
}

function runGit(cwd, args) {
  return execFileSync('git', args, { cwd, env: gitEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function runPf(pfHome, args, cwd = WORKTREE_ROOT) {
  return execFileSync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    env: { ...process.env, PF_HOME: pfHome, PF_BROKER_IDLE_MS: '60000' },
    encoding: 'utf8',
    timeout: 15_000,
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

  async function close() {
    if (child.exitCode !== null) return;
    try {
      child.stdin.end();
    } catch {
      // Ignore ended stdin.
    }
    await pollUntil(() => child.exitCode !== null, 2000, 25);
    if (child.exitCode === null) {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore already dead process.
      }
    }
  }

  return { send, close };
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

describe('Slice 1 Real Sandbox Repo E2E Suite (E2E #1-#3)', () => {
  test('E2E #1: 0-file empty dir -> pf attach -> create files -> git init && commit -> pf promote -> survives cleanly -> pf detach', async () => {
    const pfHome = makeTempDir('pf-s1-test-e2e1-home-');
    const repoDir = makeTempDir('pf-s1-test-e2e1-dir-');
    cleanupBrokers.push(pfHome);

    // 1. Verify directory starts with 0 files.
    assert.deepEqual(fs.readdirSync(repoDir), []);

    // 2. pf attach on 0-file non-git directory -> zero files created inside target dir.
    const attached = JSON.parse(runPf(pfHome, ['attach', repoDir, '--non-interactive', '--json']));
    assert.equal(attached.attached, true);
    assert.equal(attached.isGitRepo, false);
    assert.deepEqual(fs.readdirSync(repoDir), [], 'pf attach must leave 0 files in target dir');

    // 3. Create files and run git init && git commit.
    fs.writeFileSync(path.join(repoDir, 'index.js'), 'export const hello = () => "world";\n', 'utf8');
    fs.writeFileSync(path.join(repoDir, 'README.md'), '# Empty Start\n', 'utf8');
    runGit(repoDir, ['init', '-b', 'main']);
    runGit(repoDir, ['add', '-A']);
    runGit(repoDir, ['commit', '-m', 'initial commit']);
    const headSha = runGit(repoDir, ['rev-parse', 'HEAD']).trim();
    const gitConfigBefore = fs.readFileSync(path.join(repoDir, '.git', 'config'));

    // 4. pf promote -> workspace state survives git init with same workspaceId & baseRefOid = HEAD.
    const promoted = JSON.parse(
      runPf(pfHome, ['promote', '--dir', repoDir, '--isolation', 'in-place-audited', '--json'])
    );
    assert.equal(promoted.ok, true);
    assert.equal(promoted.workspaceId, attached.workspaceId);
    assert.equal(promoted.lane, 'integrate');
    assert.equal(promoted.baseRefOid, headSha);

    // 5. pf orient confirms live integrate ticket for the surviving workspace.
    const oriented = JSON.parse(runPf(pfHome, ['orient', repoDir, '--json']));
    assert.equal(oriented.workspaceId, attached.workspaceId);
    assert.equal(oriented.lane, 'integrate');
    assert.equal(oriented.runId, promoted.runId);

    // 6. pf detach -> byte-identical .git/config and zero engine files in target repo.
    const detached = JSON.parse(runPf(pfHome, ['detach', repoDir, '--json']));
    assert.equal(detached.detached, true);

    const gitConfigAfter = fs.readFileSync(path.join(repoDir, '.git', 'config'));
    assert.equal(Buffer.compare(gitConfigBefore, gitConfigAfter), 0);
    assert.deepEqual(fs.readdirSync(repoDir).sort(), ['.git', 'README.md', 'index.js']);

    await shutdownBrokerForHome(pfHome);
  });

  test('E2E #2: 3-line CSS draft lane (0 worktrees, 0 interrupts, pf_orient <= 4096B, draft push floor blocks main & .env)', async () => {
    const pfHome = makeTempDir('pf-s1-test-e2e2-home-');
    const repoDir = makeTempDir('pf-s1-test-e2e2-repo-');
    cleanupBrokers.push(pfHome);

    fs.writeFileSync(path.join(repoDir, 'styles.css'), 'body {\n  color: #111;\n  margin: 0;\n}\n', 'utf8');
    runGit(repoDir, ['init', '-b', 'main']);
    runGit(repoDir, ['add', '-A']);
    runGit(repoDir, ['commit', '-m', 'init css']);

    runPf(pfHome, ['attach', repoDir, '--non-interactive', '--json']);

    // Edit 3 lines in styles.css.
    fs.writeFileSync(
      path.join(repoDir, 'styles.css'),
      'body {\n  color: #222;\n  margin: 8px;\n  padding: 4px;\n}\n',
      'utf8'
    );

    const mcp = spawnMcp(pfHome);
    try {
      await mcp.send('initialize', {});
      const t0 = Date.now();
      const orientRes = await mcp.send('tools/call', {
        name: 'pf_orient',
        arguments: { workspacePath: repoDir, role: 'solo' },
      });
      const orientMs = Date.now() - t0;
      const payload = orientRes.result.structuredContent;
      const bytes = Buffer.byteLength(JSON.stringify(payload), 'utf8');

      assert.equal(payload.lane, 'draft');
      assert.equal(payload.isolationMode, 'in-place-draft');
      assert.ok(bytes <= 4096, `draft pf_orient payload ${bytes}B exceeded 4096B`);
      assert.ok(orientMs < 3000, `draft pf_orient latency ${orientMs}ms too slow`);

      // Zero extra git worktrees created.
      const wtList = runGit(repoDir, ['worktree', 'list', '--porcelain']);
      const wtCount = wtList.split('\n').filter((l) => l.startsWith('worktree ')).length;
      assert.equal(wtCount, 1);

      // Zero approval interrupts pending.
      const ep = computeBrokerEndpoint(pfHome);
      const live = await tryConnectAndPing(ep.endpoint, 800);
      const intrList = await live.client.call('interrupt/list', {});
      assert.equal(intrList.interrupts.length, 0);
      await live.client.close();

      // Draft push floor blocks protected main AND .env, passes clean feature branch.
      const floorMain = await checkDraftPushFloor({
        rootDir: repoDir,
        targetRef: 'main',
        stagedOrChangedFiles: ['styles.css'],
      });
      assert.equal(floorMain.ok, false);
      assert.ok(floorMain.violations.some((v) => v.code === 'PF_E_PROTECTED_BRANCH'));

      const floorEnv = await checkDraftPushFloor({
        rootDir: repoDir,
        targetRef: 'feat/css-tweak',
        stagedOrChangedFiles: [{ path: '.env', content: '' }, { path: 'styles.css', content: 'body{}' }],
      });
      assert.equal(floorEnv.ok, false);
      assert.ok(floorEnv.violations.some((v) => v.code === 'PF_E_SECRET_DETECTED'));

      const floorClean = await checkDraftPushFloor({
        rootDir: repoDir,
        targetRef: 'feat/css-tweak',
        stagedOrChangedFiles: ['styles.css'],
      });
      assert.equal(floorClean.ok, true);
      assert.ok(floorClean.elapsedMs < 50);
    } finally {
      await mcp.close();
      await shutdownBrokerForHome(pfHome);
    }
  });

  test('E2E #3: Multi-language repo (JS+Py+README+.env.local) -> in-place-audited, exclude-non-code, legacy-untested, pf approve, zero-lock detach', async () => {
    const pfHome = makeTempDir('pf-s1-test-e2e3-home-');
    const repoDir = makeTempDir('pf-s1-test-e2e3-repo-');
    cleanupBrokers.push(pfHome);

    fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(repoDir, 'py'), { recursive: true });
    fs.writeFileSync(path.join(repoDir, 'package.json'), JSON.stringify({ name: 'poly', scripts: { build: 'node -v' } }), 'utf8');
    fs.writeFileSync(path.join(repoDir, 'pyproject.toml'), '[project]\nname = "poly"\n', 'utf8');
    fs.writeFileSync(path.join(repoDir, 'src', 'app.js'), 'export const val = 42;\n', 'utf8');
    fs.writeFileSync(path.join(repoDir, 'py', 'calc.py'), 'def add(a, b): return a + b\n', 'utf8');
    fs.writeFileSync(path.join(repoDir, 'README.md'), '# Polyglot Repo\n', 'utf8');

    runGit(repoDir, ['init', '-b', 'main']);
    runGit(repoDir, ['add', '-A']);
    runGit(repoDir, ['commit', '-m', 'init polyglot']);
    const baseRefOid = runGit(repoDir, ['rev-parse', 'HEAD']).trim();

    // Plant untracked .env.local before attach.
    fs.writeFileSync(path.join(repoDir, '.env.local'), 'SECRET=1\n', 'utf8');
    const statusBefore = runGit(repoDir, ['status', '--porcelain']);
    const gitConfigBefore = fs.readFileSync(path.join(repoDir, '.git', 'config'));

    // 1. Attach & promote to in-place-audited.
    const attached = JSON.parse(runPf(pfHome, ['attach', repoDir, '--non-interactive', '--json']));
    assert.ok(attached.ecosystems.includes('node'));
    assert.ok(attached.ecosystems.includes('python'));

    const promoted = JSON.parse(
      runPf(pfHome, ['promote', '--dir', repoDir, '--isolation', 'in-place-audited', '--json'])
    );
    assert.equal(promoted.isolationMode, 'in-place-audited');

    // 2. Untracked-Hygiene Gate blocks .env.local unless allowlisted.
    const hygieneBlocked = await runUntrackedHygieneGate({ rootDir: repoDir, allowlistGlobs: [] });
    assert.equal(hygieneBlocked.ok, false);
    assert.ok(hygieneBlocked.unexpectedUntracked.includes('.env.local'));

    // 3. exclude-non-code: README.md edit keeps scopeDigest identical; src/app.js edit invalidates it!
    const d0 = await computeScopeDigest({ rootDir: repoDir, scopeMode: 'exclude-non-code' });
    fs.writeFileSync(path.join(repoDir, 'README.md'), '# Polyglot Repo v2\n', 'utf8');
    const dReadme = await computeScopeDigest({ rootDir: repoDir, scopeMode: 'exclude-non-code' });
    assert.equal(dReadme.digest, d0.digest);

    fs.writeFileSync(path.join(repoDir, 'src', 'app.js'), 'export const val = 99;\n', 'utf8');
    const dCode = await computeScopeDigest({ rootDir: repoDir, scopeMode: 'exclude-non-code' });
    assert.notEqual(dCode.digest, d0.digest);

    // 4. hasAutomatedTestsAtBase === false (legitimate legacy-untested skip, not tests_deleted).
    const baseTests = await hasAutomatedTestsAtBase({ rootDir: repoDir, baseRefOid });
    assert.equal(baseTests.hasTests, false);
    const delCheck = await detectTestsDeleted({ rootDir: repoDir, baseRefOid });
    assert.equal(delCheck.testsDeleted, false);
    assert.equal(delCheck.hasBaseTests, false);
    assert.equal(delCheck.skipReason, 'legacy-untested');

    // 5. Programmatic runCli approve round-trip via injected readConfirmation (no --tty-input CLI flag).
    await shutdownBrokerForHome(pfHome);
    const store = await openStore(pfHome);
    let shortCode;
    try {
      const intr = createInterrupt(store, {
        workspaceId: attached.workspaceId,
        runId: promoted.runId,
        kind: 'approval',
        dedupKey: 'e2e3_approval',
        machineTruth: { reason: 'human gate check' },
        aiClaim: { note: 'ready' },
      });
      shortCode = intr.shortCode;
    } finally {
      closeStore(store, { checkpoint: true });
    }
    let approveOut = '';
    const origStdoutWrite = process.stdout.write.bind(process.stdout);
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
      process.stdout.write = origStdoutWrite;
    }
    assert.equal(approveCode, 0);
    const approved = JSON.parse(approveOut);
    assert.equal(approved.ok, true);
    assert.equal(approved.interrupt.status, 'approved');

    // 6. Restore README.md and src/app.js, detach, shutdown broker -> byte-identical git status & .git/config + zero WAL/SHM lock on Windows!
    runGit(repoDir, ['checkout', '--', 'README.md', 'src/app.js']);
    const detached = JSON.parse(runPf(pfHome, ['detach', repoDir, '--json']));
    assert.equal(detached.detached, true);

    await shutdownBrokerForHome(pfHome);

    const statusAfter = runGit(repoDir, ['status', '--porcelain']);
    const gitConfigAfter = fs.readFileSync(path.join(repoDir, '.git', 'config'));
    assert.equal(statusAfter, statusBefore);
    assert.equal(Buffer.compare(gitConfigBefore, gitConfigAfter), 0);

    // Verify zero -wal / -shm files remain and PF_HOME can be removed immediately with zero EBUSY on Windows.
    assert.equal(fs.existsSync(path.join(pfHome, 'kernel.sqlite-wal')), false);
    assert.equal(fs.existsSync(path.join(pfHome, 'kernel.sqlite-shm')), false);
    fs.rmSync(pfHome, { recursive: true, force: false });
    assert.equal(fs.existsSync(pfHome), false);
  });
});
