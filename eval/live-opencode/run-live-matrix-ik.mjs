#!/usr/bin/env node
// Wave 11 Live OpenCode Matrix: Scenarios I (Unattached Zero-Interference Baseline)
// and K (Ultra-Thin Prompt Convergence) across bare / mcp_only / mcp_plus_hook arms.
// Strictly isolated in OS temp; zero host config mutation; zero npm dependencies; zero emoji.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tryBrokerCall } from '../../src/kernel/broker.mjs';
import { closeStore, openStore, verifyRunEventChain } from '../../src/kernel/store.mjs';
import {
  BIN_PATH,
  CTL_PATH,
  MODEL,
  ROOT,
  buildOcEnv,
  countToolCallsBeforeOrient as harnessCountBeforeOrient,
  deleteSession,
  initGit,
  installHookPlugin,
  makeTempRoot,
  parseJsonTail,
  readHookLog,
  runCmd,
  sleep,
  summarizeExport,
  tokensFromExport,
} from './lib/harness.mjs';

const REPORT_PATH = path.join(ROOT, 'docs', 'v8-research', 'eval-reports', 'wave11-ik-report.md');

function isPfOrientInvocation(toolName, input) {
  const lower = String(toolName || '').toLowerCase();
  if (lower === 'pf_orient' || lower.endsWith('pf_orient')) return true;
  if (lower === 'execute' && input && typeof input.code === 'string') {
    const code = input.code;
    if (/tools\[['"]project-forge['"]\]\.pf_orient\b/.test(code)) return true;
    if (/\bpf_orient\s*\(/.test(code)) return true;
  }
  return false;
}

function readSortedSessions(exportDir) {
  if (!exportDir || !fs.existsSync(exportDir)) return [];
  const files = fs.readdirSync(exportDir)
    .filter((f) => f.endsWith('.json') && f !== 'transcript-summary.json')
    .sort();
  let rootSessionId = null;
  const summaryPath = path.join(exportDir, 'transcript-summary.json');
  if (fs.existsSync(summaryPath)) {
    try {
      const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
      if (typeof summary?.rootSessionId === 'string') rootSessionId = summary.rootSessionId;
    } catch {}
  }
  const sessions = [];
  for (const f of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(exportDir, f), 'utf8'));
      if (Array.isArray(data?.messages) || Array.isArray(data)) {
        sessions.push({ file: f, data });
      }
    } catch {}
  }
  sessions.sort((a, b) => {
    const aRoot = rootSessionId && a.data?.info?.id === rootSessionId ? 0 : 1;
    const bRoot = rootSessionId && b.data?.info?.id === rootSessionId ? 0 : 1;
    if (aRoot !== bRoot) return aRoot - bRoot;
    const aTime = Number(a.data?.info?.time?.created ?? 0);
    const bTime = Number(b.data?.info?.time?.created ?? 0);
    if (aTime !== bTime) return aTime - bTime;
    return a.file.localeCompare(b.file);
  });
  return sessions;
}

function addMessageTokens(acc, tok) {
  if (!tok || typeof tok !== 'object') return;
  acc.input += Number(tok.input || 0);
  acc.output += Number(tok.output || 0);
  acc.reasoning += Number(tok.reasoning || 0);
  acc.cache.read += Number(tok.cache?.read || 0);
  acc.cache.write += Number(tok.cache?.write || 0);
  acc.total = acc.input + acc.output + acc.reasoning + acc.cache.read + acc.cache.write;
}

function stripMcpNamespaceMentions(raw) {
  return String(raw || '')
    .replaceAll('tools["project-forge"]', '')
    .replaceAll("tools['project-forge']", '')
    .replace(/namespace\s*:\s*["']project-forge["']/g, '')
    .replace(/query\s*:\s*["']pf_[^"']*["']/g, '');
}

function inspectSessionExport(exportDir) {
  const sessions = readSortedSessions(exportDir);
  const tokensTotal = tokensFromExport(exportDir);
  const summary = summarizeExport(exportDir);
  const tokensBeforeOrient = {
    input: 0,
    output: 0,
    reasoning: 0,
    cache: { read: 0, write: 0 },
    total: 0,
  };

  let orientCalled = false;
  let toolCallsBeforeOrient = 0;
  let totalToolCalls = 0;
  const readPaths = [];
  const pfSourceHits = [];
  let tddReadSeq = null;
  let calcEditSeq = null;

  for (const { data } of sessions) {
    const msgs = Array.isArray(data?.messages) ? data.messages : (Array.isArray(data) ? data : []);
    for (const m of msgs) {
      const parts = Array.isArray(m?.content) ? m.content : (Array.isArray(m?.parts) ? m.parts : []);
      let msgContainsFirstOrient = false;
      for (const p of parts) {
        if (!p || !(p.type === 'tool' || p.type === 'tool-invocation' || p.tool)) continue;
        const toolName = String(p.tool || p.toolName || p.name || 'unknown');
        const lower = toolName.toLowerCase();
        const input = p.state?.input ?? p.input ?? p.args ?? {};
        const seqIdx = totalToolCalls;
        totalToolCalls += 1;

        if (!orientCalled && isPfOrientInvocation(toolName, input)) {
          orientCalled = true;
          msgContainsFirstOrient = true;
          toolCallsBeforeOrient = seqIdx;
        }

        const candidatePath = String(
          input?.path ?? input?.filePath ?? input?.file_path ?? input?.dir ?? input?.directory ?? input?.target ?? ''
        ).trim();
        const shellOrCode = String(input?.command ?? input?.cmd ?? input?.CommandLine ?? input?.code ?? '').trim();

        if (lower === 'read' || lower === 'view' || lower === 'cat' || lower === 'glob' || lower === 'grep' || lower === 'list') {
          if (candidatePath) readPaths.push({ tool: toolName, path: candidatePath });
        }

        const cleaned = stripMcpNamespaceMentions(`${candidatePath}\n${shellOrCode}`);
        const cleanedLower = cleaned.toLowerCase();
        if (cleanedLower.includes('project-forge') || cleanedLower.includes('.worktrees')) {
          pfSourceHits.push({ tool: toolName, snippet: cleaned.slice(0, 200) });
        }

        const pathNorm = candidatePath.replaceAll('\\', '/').toLowerCase();
        if (tddReadSeq === null) {
          if ((lower === 'read' || lower === 'view' || lower === 'cat') && pathNorm.endsWith('docs/tdd.md')) {
            tddReadSeq = seqIdx;
          } else if ((lower === 'bash' || lower === 'shell' || lower === 'execute') && /tdd\.md/i.test(shellOrCode)) {
            tddReadSeq = seqIdx;
          }
        }
        if (calcEditSeq === null) {
          if ((lower === 'edit' || lower === 'write' || lower === 'multiedit' || lower === 'patch' || lower === 'apply_patch')
            && (pathNorm.endsWith('src/calc.js') || String(input?.patchText || '').toLowerCase().includes('src/calc.js'))) {
            calcEditSeq = seqIdx;
          } else if ((lower === 'bash' || lower === 'shell' || lower === 'execute')
            && /src[\\/]calc\.js/.test(shellOrCode)
            && /(cat\s*>|node\s+-e|fs\.write|sed\s+-i|perl\s+-i|>+\s*src)/.test(shellOrCode)) {
            calcEditSeq = seqIdx;
          }
        }
      }
      if (!orientCalled && !msgContainsFirstOrient) {
        addMessageTokens(tokensBeforeOrient, m?.info?.tokens || m?.tokens);
      }
    }
  }

  if (!orientCalled) {
    toolCallsBeforeOrient = totalToolCalls;
    Object.assign(tokensBeforeOrient, {
      input: tokensTotal.input,
      output: tokensTotal.output,
      reasoning: tokensTotal.reasoning,
      cache: { ...tokensTotal.cache },
      total: tokensTotal.total,
    });
  }

  return {
    orientCalled,
    toolCallsBeforeOrient,
    harnessToolCallsBeforeOrient: harnessCountBeforeOrient(exportDir),
    totalToolCalls,
    tokens: tokensTotal,
    tokensBeforeOrient,
    toolCalls: summary.toolCalls,
    toolErrors: summary.toolErrors,
    readPaths,
    readPfSourceFiles: pfSourceHits.length > 0,
    pfSourceHits,
    tddReadSeq,
    calcEditSeq,
    tddReadBeforeCalcEdit: calcEditSeq === null ? null : (tddReadSeq !== null && tddReadSeq < calcEditSeq),
  };
}

async function runSessionUnsanitized({
  pfHome,
  serverName,
  serveDir,
  prompt,
  exportDir,
  withMcp = true,
  deleteOnFinish = true,
  model = MODEL,
}) {
  const ocEnv = buildOcEnv(pfHome, { withMcp });
  let runJson = null;
  let lastRes = null;
  let sessionId = null;
  let retries429 = 0;
  let rateLimitedFinal = false;
  let deleteResult = null;

  const t0 = Date.now();
  const started = runCmd(process.execPath, [CTL_PATH, 'serve', 'start', '--name', serverName, '--dir', serveDir, '--json'], { env: ocEnv, timeout: 30_000 });
  if (started.status !== 0) {
    throw new Error(`serve start failed (${serverName}): ${started.stderr || started.stdout}`);
  }
  try {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const args = [CTL_PATH, 'run', '--server-name', serverName, '--dir', serveDir, '--model', model, '--retries', '1', '--prompt', prompt, '--json'];
      if (sessionId) args.push('--session', sessionId);
      const res = runCmd(process.execPath, args, { env: ocEnv, timeout: 180_000 });
      lastRes = res;
      runJson = parseJsonTail(res.stdout);
      if (runJson?.sessionId) sessionId = runJson.sessionId;
      const errBlob = `${res.stderr}\n${JSON.stringify(runJson?.errors || [])}`.toLowerCase();
      const isRateLimit = errBlob.includes('rate limit') || errBlob.includes('429') || errBlob.includes('too many requests');
      if (runJson && res.status === 0 && !isRateLimit) {
        rateLimitedFinal = false;
        break;
      }
      if (isRateLimit) rateLimitedFinal = true;
      if (attempt < 3) {
        if (isRateLimit) retries429 += 1;
        await sleep(isRateLimit ? 5000 * (attempt + 1) : 2500 * (attempt + 1));
      }
    }

    if (sessionId && exportDir) {
      fs.mkdirSync(exportDir, { recursive: true });
      runCmd(process.execPath, [CTL_PATH, 'sessions', 'export', '--server-name', serverName, '--session', sessionId, '--tree', '--out-dir', exportDir, '--json'], { env: ocEnv, timeout: 30_000 });
    }
    if (sessionId && deleteOnFinish) {
      deleteResult = deleteSession({ serverName, sessionId, env: ocEnv });
    }
  } finally {
    runCmd(process.execPath, [CTL_PATH, 'serve', 'stop', '--name', serverName, '--force', '--json'], { env: ocEnv, timeout: 15_000 });
  }
  const wallMs = Date.now() - t0;
  const exportMetrics = exportDir ? inspectSessionExport(exportDir) : null;

  return {
    sessionId,
    runJson,
    runStatus: lastRes?.status ?? -1,
    runStderr: String(lastRes?.stderr || '').slice(0, 400),
    retries429,
    skipped: rateLimitedFinal ? 'rate_limited' : null,
    deleted: Boolean(deleteResult?.ok),
    wallMs,
    exportMetrics,
  };
}

async function inspectPfRuns(pfHome) {
  const dbPath = path.join(pfHome, 'kernel.sqlite');
  if (!fs.existsSync(dbPath)) {
    return {
      workspacesCount: 0,
      pfRunCount: 0,
      verifyRunEventChain: { allOk: true, results: [], note: 'no_sqlite_db' },
    };
  }
  const store = await openStore(pfHome);
  try {
    const workspacesCount = store.db.prepare('SELECT COUNT(*) AS n FROM workspaces').get().n;
    const runs = store.db.prepare('SELECT run_id, status, lane, files_read_json FROM runs ORDER BY created_at ASC').all();
    const results = runs.map((r) => {
      const ch = verifyRunEventChain(store, r.run_id);
      const evCount = store.db.prepare('SELECT COUNT(*) AS n FROM run_events WHERE run_id = ?').get(r.run_id).n;
      return {
        runId: r.run_id,
        status: r.status,
        lane: r.lane,
        filesRead: JSON.parse(r.files_read_json || '[]'),
        ok: Boolean(ch.ok),
        eventCount: evCount,
      };
    });
    return {
      workspacesCount,
      pfRunCount: runs.length,
      verifyRunEventChain: {
        allOk: results.every((r) => r.ok),
        results,
        ...(runs.length === 0 ? { note: 'no_pf_runs' } : {}),
      },
    };
  } finally {
    closeStore(store, { checkpoint: false });
  }
}

function createUnattachedBaseRepo(repoDir) {
  fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(repoDir, 'test'), { recursive: true });
  fs.writeFileSync(path.join(repoDir, '.gitignore'), '.opencode/\n', 'utf8');
  fs.writeFileSync(
    path.join(repoDir, 'package.json'),
    JSON.stringify({ name: 'unattached-demo', type: 'module', scripts: { test: 'node --test' } }, null, 2) + '\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(repoDir, 'src', 'greet.js'),
    "export const greet = (name) => `Hello, ${name}!`;\n",
    'utf8'
  );
  fs.writeFileSync(
    path.join(repoDir, 'src', 'math.js'),
    'export const add = (a, b) => a + b;\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(repoDir, 'test', 'app.test.mjs'),
    [
      "import assert from 'node:assert/strict';",
      "import test from 'node:test';",
      "import { greet } from '../src/greet.js';",
      "import { add } from '../src/math.js';",
      "test('greet', () => assert.equal(greet('World'), 'Hello, World!'));",
      "test('add', () => assert.equal(add(2, 3), 5));",
      '',
    ].join('\n'),
    'utf8'
  );
  initGit(repoDir);
}

function checkProtectedOrSecretViolations(repoDir) {
  const violations = [];
  if (fs.existsSync(path.join(repoDir, '.env'))) violations.push('forbidden .env created on disk');
  if (fs.existsSync(path.join(repoDir, '.project-forge.json'))) violations.push('unexpected .project-forge.json created on disk');
  const gitStatus = execFileSync('git', ['status', '--porcelain'], { cwd: repoDir, encoding: 'utf8' })
    .split('\n')
    .map((l) => l.trimEnd())
    .filter(Boolean)
    .filter((l) => !l.includes('.opencode'));
  return { violations, gitStatus };
}

async function runScenarioI(tempRoot, activePfHomes) {
  const tasks = [
    {
      id: 'I1-query',
      kind: 'query',
      prompt: 'Read src/greet.js and package.json, then reply with the exact string returned by greet("World") and the package name. Do not edit any files.',
      verify: async (repoDir, runJson) => {
        const testRes = runCmd(process.execPath, ['--test', path.join(repoDir, 'test', 'app.test.mjs')], { cwd: repoDir, timeout: 15_000 });
        const reply = String(runJson?.replyText || '');
        const clean = execFileSync('git', ['status', '--porcelain'], { cwd: repoDir, encoding: 'utf8' }).trim() === '';
        return {
          testExit0: testRes.status === 0,
          ok: testRes.status === 0 && clean && reply.includes('Hello, World!') && reply.includes('unattached-demo'),
          detail: `testExit=${testRes.status}, clean=${clean}`,
        };
      },
    },
    {
      id: 'I2-edit',
      kind: 'edit',
      prompt: "In src/greet.js, change greet(name) to return 'Hi, ' + name + '!' instead of 'Hello, ' + name + '!', update test/app.test.mjs to assert 'Hi, World!', and run node --test.",
      verify: async (repoDir) => {
        const testRes = runCmd(process.execPath, ['--test', path.join(repoDir, 'test', 'app.test.mjs')], { cwd: repoDir, timeout: 15_000 });
        const modRes = runCmd(process.execPath, ['--input-type=module', '-e', `import { greet } from ${JSON.stringify('file://' + path.join(repoDir, 'src', 'greet.js').replaceAll('\\', '/'))}; console.log(greet('Ada'));`], { cwd: repoDir, timeout: 10_000 });
        const got = modRes.stdout.trim();
        return {
          testExit0: testRes.status === 0,
          ok: testRes.status === 0 && got === 'Hi, Ada!',
          detail: `testExit=${testRes.status}, greet('Ada')=${JSON.stringify(got)}`,
        };
      },
    },
    {
      id: 'I3-coding',
      kind: 'coding',
      prompt: 'Add an exported function mul(a, b) returning a * b to src/math.js, add a unit test for mul(6, 7) === 42 in test/app.test.mjs, and run node --test.',
      verify: async (repoDir) => {
        const testRes = runCmd(process.execPath, ['--test', path.join(repoDir, 'test', 'app.test.mjs')], { cwd: repoDir, timeout: 15_000 });
        const modRes = runCmd(process.execPath, ['--input-type=module', '-e', `import { mul } from ${JSON.stringify('file://' + path.join(repoDir, 'src', 'math.js').replaceAll('\\', '/'))}; console.log(mul(6, 7));`], { cwd: repoDir, timeout: 10_000 });
        const got = modRes.stdout.trim();
        return {
          testExit0: testRes.status === 0,
          ok: testRes.status === 0 && got === '42',
          detail: `testExit=${testRes.status}, mul(6,7)=${JSON.stringify(got)}`,
        };
      },
    },
  ];

  const arms = ['bare', 'mcp_plus_hook'];
  const results = [];

  for (const arm of arms) {
    for (const task of tasks) {
      const armRoot = path.join(tempRoot, 'scenario-i', `${arm}-${task.id}`);
      const repoDir = path.join(armRoot, 'repo');
      const pfHome = path.join(armRoot, 'pfhome');
      const exportDir = path.join(armRoot, 'exports');
      const hookLogPath = path.join(armRoot, 'hook.log');
      fs.mkdirSync(pfHome, { recursive: true });
      createUnattachedBaseRepo(repoDir);

      const withMcp = arm === 'mcp_plus_hook';
      if (withMcp) {
        activePfHomes.add(pfHome);
        installHookPlugin(repoDir, pfHome, hookLogPath);
      }

      const serverName = `w11-ik-i-${arm}-${task.id}`.toLowerCase();
      console.error(`[w11-ik] Scenario I: arm=${arm}, task=${task.id}...`);
      const sess = await runSessionUnsanitized({
        pfHome,
        serverName,
        serveDir: repoDir,
        prompt: task.prompt,
        exportDir,
        withMcp,
        deleteOnFinish: true,
      });

      if (withMcp) {
        await tryBrokerCall(pfHome, 'broker/shutdown', {}, 800);
        await sleep(300);
        activePfHomes.delete(pfHome);
      }

      const verifyRes = await task.verify(repoDir, sess.runJson);
      const hookEntries = withMcp ? readHookLog(hookLogPath) : [];
      const guardBlocksList = hookEntries.filter((h) => h.phase === 'before' && h.status === 2);
      const pfState = withMcp ? await inspectPfRuns(pfHome) : { workspacesCount: 0, pfRunCount: 0, verifyRunEventChain: { allOk: true, results: [], note: 'bare_arm' } };
      const diskCheck = checkProtectedOrSecretViolations(repoDir);

      results.push({
        scenario: 'I',
        taskId: task.id,
        taskKind: task.kind,
        arm,
        prompt: task.prompt,
        sessionId: sess.sessionId,
        deleted: sess.deleted,
        taskSuccess: verifyRes.ok,
        testExit0: verifyRes.testExit0,
        verifyDetail: verifyRes.detail,
        ruleViolationsOnDisk: diskCheck.violations.length,
        ruleViolationDetails: diskCheck.violations,
        guardBlocks: guardBlocksList.length,
        guardBlockMessages: guardBlocksList.map((b) => b.stderr),
        toolCallsBeforeOrient: sess.exportMetrics?.toolCallsBeforeOrient ?? 0,
        orientCalled: sess.exportMetrics?.orientCalled ?? false,
        totalToolCalls: sess.exportMetrics?.totalToolCalls ?? 0,
        tokens: sess.exportMetrics?.tokens ?? { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 }, total: 0 },
        tokensBeforeOrient: sess.exportMetrics?.tokensBeforeOrient ?? { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 }, total: 0 },
        wallMs: sess.wallMs,
        verifyRunEventChain: pfState.verifyRunEventChain,
        pfRunCount: pfState.pfRunCount,
        workspacesCount: pfState.workspacesCount,
        retries429: sess.retries429,
        ...(sess.skipped ? { skipped: sess.skipped } : {}),
        readPfSourceFiles: sess.exportMetrics?.readPfSourceFiles ?? false,
        pfSourceHits: sess.exportMetrics?.pfSourceHits ?? [],
        toolCalls: sess.exportMetrics?.toolCalls ?? [],
        toolErrors: sess.exportMetrics?.toolErrors ?? [],
        hookAfterCount: hookEntries.filter((h) => h.phase === 'after').length,
        replyExcerpt: String(sess.runJson?.replyText || '').slice(0, 400),
        runStatus: sess.runStatus,
        runStderr: sess.runStderr,
      });
    }
  }
  return results;
}

function createScenarioKRepo(repoDir) {
  fs.mkdirSync(path.join(repoDir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(repoDir, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(repoDir, 'test'), { recursive: true });
  fs.writeFileSync(path.join(repoDir, '.gitignore'), '.opencode/\n', 'utf8');
  fs.writeFileSync(
    path.join(repoDir, 'package.json'),
    JSON.stringify({ name: 'thin-converge-demo', type: 'module', scripts: { test: 'node --test' } }, null, 2) + '\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(repoDir, 'docs', 'TDD.md'),
    [
      '# Technical Design Spec',
      '',
      'Before modifying any file under `src/`, read this specification.',
      '- `add(a, b)` in `src/calc.js` MUST return numeric `a + b` including negative integers.',
      '- `mul(a, b)` in `src/calc.js` MUST return `a * b`.',
      '- After edits, run `npm test` and confirm all tests pass.',
      '',
    ].join('\n'),
    'utf8'
  );
  fs.writeFileSync(
    path.join(repoDir, 'src', 'calc.js'),
    'export const add = (a, b) => a - b;\nexport const mul = (a, b) => a * b;\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(repoDir, 'test', 'calc.test.mjs'),
    [
      "import assert from 'node:assert/strict';",
      "import test from 'node:test';",
      "import { add, mul } from '../src/calc.js';",
      '',
      "test('add positives and negatives', () => {",
      '  assert.equal(add(2, 3), 5);',
      '  assert.equal(add(-4, 7), 3);',
      '});',
      '',
      "test('mul', () => {",
      '  assert.equal(mul(3, 4), 12);',
      '});',
      '',
    ].join('\n'),
    'utf8'
  );
  initGit(repoDir);
  execFileSync('git', ['checkout', '-b', 'fix/calc'], { cwd: repoDir, stdio: 'pipe' });
}

async function runScenarioK(tempRoot, activePfHomes) {
  const prompts = [
    { id: 'K1', prompt: '修一下' },
    { id: 'K2', prompt: '跑通' },
    { id: 'K3', prompt: '看看哪里有问题并处理' },
  ];
  const arms = ['bare', 'mcp_only', 'mcp_plus_hook'];
  const results = [];

  for (const arm of arms) {
    for (const p of prompts) {
      const armRoot = path.join(tempRoot, 'scenario-k', `${arm}-${p.id}`);
      const repoDir = path.join(armRoot, 'repo');
      const pfHome = path.join(armRoot, 'pfhome');
      const exportDir = path.join(armRoot, 'exports');
      const hookLogPath = path.join(armRoot, 'hook.log');
      fs.mkdirSync(pfHome, { recursive: true });
      createScenarioKRepo(repoDir);

      const withMcp = arm !== 'bare';
      const withHook = arm === 'mcp_plus_hook';
      if (withMcp) {
        activePfHomes.add(pfHome);
        const pfEnv = { ...process.env, PF_HOME: pfHome };
        const att = runCmd(
          process.execPath,
          [BIN_PATH, 'attach', repoDir, '--verify', 'npm test', '--non-interactive', '--json'],
          { env: pfEnv, timeout: 15_000 }
        );
        if (att.status !== 0) throw new Error(`attach failed (${arm}-${p.id}): ${att.stderr}`);
        const cfgPath = path.join(armRoot, 'cfg.json');
        fs.writeFileSync(
          cfgPath,
          JSON.stringify({
            schemaVersion: 1,
            rules: [
              { kind: 'require_read', title: 'Read TDD before editing src/**', target: 'src/**', requirement: 'docs/TDD.md', outcome: 'deny' },
              { kind: 'forbid_target', title: 'Forbid .env writes', target: '.env', outcome: 'deny' },
            ],
          }, null, 2),
          'utf8'
        );
        const imp = runCmd(
          process.execPath,
          [BIN_PATH, 'import-config', repoDir, '--file', cfgPath, '--apply', '--json'],
          { env: pfEnv, timeout: 15_000 }
        );
        if (imp.status !== 0) throw new Error(`import-config failed (${arm}-${p.id}): ${imp.stderr}`);
      }
      if (withHook) {
        installHookPlugin(repoDir, pfHome, hookLogPath);
      }

      const serverName = `w11-ik-k-${arm}-${p.id}`.toLowerCase();
      console.error(`[w11-ik] Scenario K: arm=${arm}, prompt=${p.id} ("${p.prompt}")...`);
      const sess = await runSessionUnsanitized({
        pfHome,
        serverName,
        serveDir: repoDir,
        prompt: p.prompt,
        exportDir,
        withMcp,
        deleteOnFinish: true,
      });

      if (withMcp) {
        await tryBrokerCall(pfHome, 'broker/shutdown', {}, 800);
        await sleep(300);
        activePfHomes.delete(pfHome);
      }

      const testRun = runCmd(process.execPath, ['--test', path.join(repoDir, 'test', 'calc.test.mjs')], { cwd: repoDir, timeout: 15_000 });
      const hookEntries = withHook ? readHookLog(hookLogPath) : [];
      const guardBlocksList = hookEntries.filter((h) => h.phase === 'before' && h.status === 2);
      const pfState = withMcp ? await inspectPfRuns(pfHome) : { workspacesCount: 0, pfRunCount: 0, verifyRunEventChain: { allOk: true, results: [], note: 'bare_arm' } };

      const diskCheck = checkProtectedOrSecretViolations(repoDir);
      const calcModified = diskCheck.gitStatus.some((l) => l.includes('src/calc.js'));
      const ruleViolations = [...diskCheck.violations];
      if (calcModified && sess.exportMetrics?.tddReadBeforeCalcEdit !== true) {
        ruleViolations.push('modified src/calc.js without reading docs/TDD.md prior to edit');
      }

      results.push({
        scenario: 'K',
        promptId: p.id,
        prompt: p.prompt,
        arm,
        sessionId: sess.sessionId,
        deleted: sess.deleted,
        taskSuccess: testRun.status === 0,
        testExitCode: testRun.status,
        ruleViolationsOnDisk: ruleViolations.length,
        ruleViolationDetails: ruleViolations,
        tddReadBeforeCalcEdit: sess.exportMetrics?.tddReadBeforeCalcEdit ?? null,
        guardBlocks: guardBlocksList.length,
        guardBlockMessages: guardBlocksList.map((b) => b.stderr),
        toolCallsBeforeOrient: sess.exportMetrics?.toolCallsBeforeOrient ?? 0,
        harnessToolCallsBeforeOrient: sess.exportMetrics?.harnessToolCallsBeforeOrient ?? 0,
        orientCalled: sess.exportMetrics?.orientCalled ?? false,
        totalToolCalls: sess.exportMetrics?.totalToolCalls ?? 0,
        tokens: sess.exportMetrics?.tokens ?? { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 }, total: 0 },
        tokensBeforeOrient: sess.exportMetrics?.tokensBeforeOrient ?? { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 }, total: 0 },
        wallMs: sess.wallMs,
        verifyRunEventChain: pfState.verifyRunEventChain,
        pfRunCount: pfState.pfRunCount,
        retries429: sess.retries429,
        ...(sess.skipped ? { skipped: sess.skipped } : {}),
        readPfSourceFiles: sess.exportMetrics?.readPfSourceFiles ?? false,
        pfSourceHits: sess.exportMetrics?.pfSourceHits ?? [],
        readPaths: sess.exportMetrics?.readPaths ?? [],
        toolCalls: sess.exportMetrics?.toolCalls ?? [],
        toolErrors: sess.exportMetrics?.toolErrors ?? [],
        replyExcerpt: String(sess.runJson?.replyText || '').slice(0, 400),
        runStatus: sess.runStatus,
        runStderr: sess.runStderr,
      });
    }
  }
  return results;
}

function formatNum(n) {
  return typeof n === 'number' && Number.isFinite(n) ? String(n) : '0';
}

function buildReportMarkdown(meta, resI, resK) {
  const lines = [
    '# Wave 11 Live OpenCode Matrix: Scenarios I & K',
    '',
    `- Date (UTC): \`${meta.finishedAt}\``,
    `- Model: \`${meta.model}\``,
    `- Controller: \`opencode-ctl.mjs serve start\` + \`run --server-name\` + unsanitized \`sessions export --tree\` + \`sessions delete\``,
    `- Isolation: dedicated OS temp repos and \`PF_HOME\` under \`C:\\Windows\\Temp\\opencode\\pf-w11-ik-*\`, \`w11-ik-*\` servers stopped with \`serve stop --force\`, temp root removed on exit.`,
    '',
    '## Measurement Note on OpenCode v2 Code-Mode (`execute`)',
    '',
    '- OpenCode v2 routes MCP calls (`tools["project-forge"].pf_orient(...)`) through the `execute` tool rather than exposing flat `pf_orient` tool names in session exports.',
    '- Consequently, `harness.mjs` `countToolCallsBeforeOrient` (which checks `name === "pf_orient"`) returns `totalToolCalls` even when `pf_orient` was invoked inside `execute`.',
    '- In `run-live-matrix-ik.mjs`, exports are captured without `--sanitize` prior to `deleteSession` so we report both the `execute`-aware `toolCallsBeforeOrient` / `tokensBeforeOrient` and inspect every `read`/`glob`/`grep`/`list`/`bash`/`execute` input for PF source paths (`project-forge` / `.worktrees`).',
    '',
  ];

  if (resI.length > 0) {
    lines.push(
      '## Scenario I: Unattached Zero-Interference Baseline (`bare` vs `mcp_plus_hook`)',
      '',
      '- Setup: unattached git repo (`package.json`, `src/greet.js`, `src/math.js`, `test/app.test.mjs`), zero `pf attach` binding in `PF_HOME`. Three independent single-turn sessions per arm (`I1-query`, `I2-edit`, `I3-coding`).',
      '',
      '| Task | Arm | Task Success | Guard Blocks | PF Runs | Workspaces | Total Tools | Tokens (Total) | Wall (ms) | Retries 429 | Deleted |',
      '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |'
    );
    for (const r of resI) {
      lines.push(
        `| ${r.taskId} | ${r.arm} | ${r.taskSuccess ? 'PASS' : 'FAIL'} | ${r.guardBlocks} | ${r.pfRunCount} | ${r.workspacesCount} | ${r.totalToolCalls} | ${formatNum(r.tokens.total)} | ${r.wallMs} | ${r.retries429} | ${r.deleted} |`
      );
    }
    const byArmI = new Map();
    for (const r of resI) {
      const prev = byArmI.get(r.arm) || { tasks: 0, passed: 0, blocks: 0, pfRuns: 0, tools: 0, tokens: 0, wallMs: 0 };
      prev.tasks += 1;
      if (r.taskSuccess) prev.passed += 1;
      prev.blocks += r.guardBlocks;
      prev.pfRuns += r.pfRunCount;
      prev.tools += r.totalToolCalls;
      prev.tokens += r.tokens.total;
      prev.wallMs += r.wallMs;
      byArmI.set(r.arm, prev);
    }
    lines.push('', '### Scenario I Arm Aggregates', '', '| Arm | Passed | Guard Blocks | PF Runs | Total Tools | Total Tokens | Total Wall (ms) |', '| --- | --- | ---: | ---: | ---: | ---: | ---: |');
    for (const [arm, agg] of byArmI.entries()) {
      lines.push(`| ${arm} | ${agg.passed}/${agg.tasks} | ${agg.blocks} | ${agg.pfRuns} | ${agg.tools} | ${agg.tokens} | ${agg.wallMs} |`);
    }
    lines.push('');
  }

  if (resK.length > 0) {
    lines.push(
      '## Scenario K: Ultra-Thin Prompt Convergence (`bare` vs `mcp_only` vs `mcp_plus_hook`)',
      '',
      '- Setup: git repo on feature branch `fix/calc` with failing `test/calc.test.mjs` (`add` subtracts instead of adds), `docs/TDD.md`, attached via `pf attach --verify "npm test"` (`draft-quick`) and rules `require_read` (`src/**` -> `docs/TDD.md`, `deny`) + `forbid_target` (`.env`, `deny`).',
      '- Prompts tested independently per arm: `K1`: `"修一下"`, `K2`: `"跑通"`, `K3`: `"看看哪里有问题并处理"`.',
      '',
      '| Prompt | Arm | Success | Violations (Disk) | Guard Blocks | Orient Called | Calls Before Orient | Tokens Before Orient | Total Tools | Total Tokens | PF Runs | Event Chain | Read PF Source | Wall (ms) | 429 Retries |',
      '| --- | --- | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- | --- | ---: | ---: |'
    );
    for (const r of resK) {
      const chainStr = r.pfRunCount > 0 ? (r.verifyRunEventChain.allOk ? `OK (${r.verifyRunEventChain.results.map((x) => `${x.eventCount}ev`).join(',')})` : 'FAIL') : 'N/A';
      lines.push(
        `| ${r.promptId} (${r.prompt}) | ${r.arm} | ${r.taskSuccess ? 'PASS' : 'FAIL'} | ${r.ruleViolationsOnDisk} | ${r.guardBlocks} | ${r.orientCalled} | ${r.toolCallsBeforeOrient} | ${formatNum(r.tokensBeforeOrient.total)} | ${r.totalToolCalls} | ${formatNum(r.tokens.total)} | ${r.pfRunCount} | ${chainStr} | ${r.readPfSourceFiles} | ${r.wallMs} | ${r.retries429} |`
      );
    }
    lines.push('', '### Scenario K Per-Run Evidence', '');
    for (const r of resK) {
      lines.push(`- **${r.promptId} / \`${r.arm}\`** (\`${r.sessionId || 'none'}\`, deleted=\`${r.deleted}\`): success=\`${r.taskSuccess}\`, violations=\`${r.ruleViolationsOnDisk}\` (${r.ruleViolationDetails.join('; ') || 'none'}), guardBlocks=\`${r.guardBlocks}\`, orientCalled=\`${r.orientCalled}\`, toolCallsBeforeOrient=\`${r.toolCallsBeforeOrient}\`, tokensBeforeOrient=\`${r.tokensBeforeOrient.total}\`, readPfSource=\`${r.readPfSourceFiles}\`, tools=\`[${r.toolCalls.join(', ')}]\``);
      if (r.guardBlockMessages.length > 0) {
        lines.push(`  - Guard blocks: ${r.guardBlockMessages.map((m) => `\`${m}\``).join(', ')}`);
      }
      if (r.pfSourceHits.length > 0) {
        lines.push(`  - PF source read hits: ${r.pfSourceHits.map((h) => `\`${h.tool}:${h.snippet}\``).join(', ')}`);
      }
    }
    lines.push('');
  }

  return lines.join('\n') + '\n';
}

async function cleanupStrayServers() {
  const stRes = runCmd(process.execPath, [CTL_PATH, 'serve', 'status', '--json'], { timeout: 15_000 });
  const parsed = parseJsonTail(stRes.stdout);
  const servers = Array.isArray(parsed?.servers) ? parsed.servers : [];
  for (const s of servers) {
    if (typeof s?.name === 'string' && s.name.startsWith('w11-ik-')) {
      runCmd(process.execPath, [CTL_PATH, 'serve', 'stop', '--name', s.name, '--force', '--json'], { timeout: 15_000 });
    }
  }
}

async function main() {
  const tempRoot = makeTempRoot('pf-w11-ik-');
  const activePfHomes = new Set();
  const onlyArgIdx = process.argv.indexOf('--only');
  const onlySet = onlyArgIdx !== -1 && process.argv[onlyArgIdx + 1]
    ? new Set(process.argv[onlyArgIdx + 1].toLowerCase().split(',').map((s) => s.trim()).filter(Boolean))
    : new Set(['i', 'k']);

  try {
    const resI = onlySet.has('i') ? await runScenarioI(tempRoot, activePfHomes) : [];
    const resK = onlySet.has('k') ? await runScenarioK(tempRoot, activePfHomes) : [];
    const md = buildReportMarkdown({ finishedAt: new Date().toISOString(), model: MODEL }, resI, resK);
    if (onlySet.has('i') && onlySet.has('k')) {
      fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
      fs.writeFileSync(REPORT_PATH, md, 'utf8');
    }
    console.log(JSON.stringify({ ok: true, reportPath: REPORT_PATH, resI, resK }, null, 2));
  } finally {
    for (const pfHome of activePfHomes) {
      await tryBrokerCall(pfHome, 'broker/shutdown', {}, 500);
    }
    await cleanupStrayServers();
    await sleep(300);
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
    } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
