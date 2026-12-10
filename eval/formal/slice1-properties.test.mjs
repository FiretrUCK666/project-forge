// Slice 1 Formal Property-Based & State-Machine Invariant Suite (P1-P6).
// Deterministic seeded execution (> 1,700 generated cases), zero mocks, real SQLite.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import {
  appendRunEvent,
  attachWorkspaceRoot,
  canonicalJson,
  closeStore,
  detachWorkspaceRoot,
  openStore,
  sha256Hex,
  verifyRunEventChain,
  withImmediateTx,
} from '../../src/kernel/store.mjs';
import {
  emitFact,
  isFactSatisfyingInvariant,
  validateFactInput,
} from '../../src/kernel/facts.mjs';
import {
  applyMergePatch,
  computeStepKey,
  makeMergePatch,
  projectCapabilityLease,
  validateAndSortGraph,
} from '../../src/kernel/graph.mjs';
import {
  checkMonotonicAiOnly,
  computeChallengeHash,
  consumeAuthorityByNonce,
  issueAuthority,
  revokeAuthority,
  verifyAuthorityToken,
} from '../../src/kernel/policy.mjs';
import {
  BLOCKER_NORMALIZERS,
  computeBlockerFingerprint,
  normalizeBlockerString,
} from '../../src/capabilities/verify-gates/blocker-normalizer.mjs';

const SEED = Number(process.env.SEED || 20261211);

function makeTempRoot(prefix) {
  const base = process.platform === 'win32' ? 'C:\\Windows\\Temp\\opencode' : os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  return fs.mkdtempSync(path.join(base, prefix));
}

function createPrng(seed) {
  let state = seed >>> 0;
  return {
    next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(min, maxInclusive) {
      return min + Math.floor(this.next() * (maxInclusive - min + 1));
    },
    pick(arr) {
      return arr[this.int(0, arr.length - 1)];
    },
    bool(p = 0.5) {
      return this.next() < p;
    },
    hex(len) {
      const chars = '0123456789abcdef';
      let out = '';
      for (let i = 0; i < len; i += 1) out += chars[this.int(0, 15)];
      return out;
    },
    shuffle(arr) {
      const copy = [...arr];
      for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = this.int(0, i);
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    },
  };
}

function genJsonObject(rng, depth = 0) {
  const keys = ['a', 'b', 'c', 'd', 'e', 'k1', 'k2', 'order', 'flag', 'meta'];
  const count = rng.int(0, depth === 0 ? 5 : 3);
  const out = {};
  for (let i = 0; i < count; i += 1) {
    const k = rng.pick(keys);
    const kind = depth >= 2 ? rng.int(0, 3) : rng.int(0, 4);
    if (kind === 0) out[k] = rng.int(-50, 50);
    else if (kind === 1) out[k] = `s_${rng.hex(4)}`;
    else if (kind === 2) out[k] = rng.bool();
    else if (kind === 3) out[k] = [rng.int(0, 9), `v_${rng.hex(2)}`];
    else out[k] = genJsonObject(rng, depth + 1);
  }
  return out;
}

const tempDirs = [];
after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe(`Slice 1 Formal Property Suite (SEED=${SEED})`, () => {
  test('P1: RFC 7396 merge-patch round-trip, upstream node preservation, null deletion, and proto-pollution guard (300 cases)', () => {
    const rng = createPrng(SEED + 1);
    let checks = 0;

    for (let i = 0; i < 300; i += 1) {
      // 1a. Round-trip on random non-null JSON trees.
      const base = genJsonObject(rng, 0);
      const edited = genJsonObject(rng, 0);
      const patch = makeMergePatch(base, edited);
      const applied = applyMergePatch(base, patch);
      assert.equal(
        canonicalJson(applied),
        canonicalJson(edited),
        `Round-trip mismatch at trial ${i}`
      );

      // 1b. Upstream new security node preservation on id-keyed nodes + null single-node delete.
      const userNodeCount = rng.int(2, 5);
      const factoryV1 = { id: 'wf', version: '1.0', lane: 'integrate', nodes: {} };
      const nodeIds = [];
      for (let n = 0; n < userNodeCount; n += 1) {
        const id = `step_${n}`;
        nodeIds.push(id);
        factoryV1.nodes[id] = { capabilityId: `cap.${n}`, order: (n + 1) * 10, maxRetries: 2 };
      }

      const deletedId = rng.pick(nodeIds);
      const tweakedId = nodeIds.find((id) => id !== deletedId) || nodeIds[0];
      const userEdited = JSON.parse(JSON.stringify(factoryV1));
      delete userEdited.nodes[deletedId];
      userEdited.nodes[tweakedId].order = rng.int(100, 999);
      const userPatch = makeMergePatch(factoryV1, userEdited);
      assert.equal(userPatch.nodes[deletedId], null);

      const secId = `upstream_security_${i}`;
      const factoryV2 = JSON.parse(JSON.stringify(factoryV1));
      factoryV2.version = '2.0';
      factoryV2.nodes[secId] = { capabilityId: 'pf.verify.security', order: 25 };

      const upgraded = applyMergePatch(factoryV2, userPatch);
      assert.ok(Object.hasOwn(upgraded.nodes, secId), `Upstream node ${secId} lost at trial ${i}`);
      assert.equal(upgraded.nodes[secId].capabilityId, 'pf.verify.security');
      assert.equal(Object.hasOwn(upgraded.nodes, deletedId), false, `Deleted node ${deletedId} survived`);
      assert.equal(upgraded.nodes[tweakedId].order, userEdited.nodes[tweakedId].order);

      // 1c. Prototype-pollution rejection across __proto__, constructor, prototype.
      const poisonKey = rng.pick(['__proto__', 'constructor', 'prototype']);
      const nested = rng.bool();
      const rawJson = nested
        ? `{"nodes":{"a":{"${poisonKey}":{"polluted":true}}}}`
        : `{"${poisonKey}":{"polluted":true}}`;
      const poisonPatch = JSON.parse(rawJson);
      assert.throws(
        () => applyMergePatch(factoryV2, poisonPatch),
        (err) => err && err.code === 'PF_E_PROTO_POLLUTION'
      );
      assert.equal(({}).polluted, undefined);
      checks += 1;
    }

    assert.equal(checks, 300);
  });

  test('P2: validateAndSortGraph DAG determinism, cycle detection, and strict-ancestor rejectTo (320 graphs)', () => {
    const rng = createPrng(SEED + 2);
    let dagChecks = 0;
    let cycleChecks = 0;
    let rejectChecks = 0;

    // Non-map nodes rejected.
    assert.throws(
      () => validateAndSortGraph({ id: 'bad', nodes: [{ id: 'a', capabilityId: 'c' }] }),
      (err) => err && err.code === 'PF_E_NODES_MUST_BE_MAP'
    );

    // 160 random DAGs: order invariance & dependency ordering & valid strict-ancestor rejectTo.
    for (let i = 0; i < 160; i += 1) {
      const n = rng.int(3, 10);
      const ids = Array.from({ length: n }, (_, idx) => `n_${idx}`);
      const nodes = {};
      const ancestors = new Map();

      for (let idx = 0; idx < n; idx += 1) {
        const id = ids[idx];
        const deps = [];
        const anc = new Set();
        for (let prev = 0; prev < idx; prev += 1) {
          if (rng.bool(0.45)) {
            deps.push(ids[prev]);
            anc.add(ids[prev]);
            for (const a of ancestors.get(ids[prev])) anc.add(a);
          }
        }
        ancestors.set(id, anc);
        const node = {
          capabilityId: `cap.${idx}`,
          order: rng.int(1, 50),
          dependsOn: deps,
        };
        if (anc.size > 0 && rng.bool(0.5)) {
          node.rejectTo = rng.pick([...anc]);
        }
        nodes[id] = node;
      }

      // Shuffle insertion order and assert identical topological sort output.
      const shuffledIds = rng.shuffle(ids);
      const shuffledNodes = {};
      for (const id of shuffledIds) shuffledNodes[id] = nodes[id];

      const sorted1 = validateAndSortGraph({ id: `dag_${i}`, nodes });
      const sorted2 = validateAndSortGraph({ id: `dag_${i}`, nodes: shuffledNodes });
      assert.deepEqual(sorted1, sorted2, `Non-deterministic sort at trial ${i}`);
      assert.equal(sorted1.length, n);

      const pos = new Map(sorted1.map((id, p) => [id, p]));
      for (const id of sorted1) {
        for (const dep of nodes[id].dependsOn) {
          assert.ok(pos.get(dep) < pos.get(id), `Dependency ${dep} not before ${id}`);
        }
      }
      dagChecks += 1;
    }

    // 80 random cyclic graphs: 100% throw PF_E_GRAPH_CYCLE.
    for (let i = 0; i < 80; i += 1) {
      const n = rng.int(2, 7);
      const ids = Array.from({ length: n }, (_, idx) => `c_${idx}`);
      const nodes = {};
      for (let idx = 0; idx < n; idx += 1) {
        nodes[ids[idx]] = {
          capabilityId: `cap.${idx}`,
          dependsOn: idx > 0 ? [ids[idx - 1]] : [],
        };
      }
      if (rng.bool(0.25)) {
        const selfId = rng.pick(ids);
        nodes[selfId].dependsOn.push(selfId);
      } else {
        const hi = rng.int(1, n - 1);
        const lo = rng.int(0, hi - 1);
        nodes[ids[lo]].dependsOn.push(ids[hi]);
      }
      assert.throws(
        () => validateAndSortGraph({ id: `cyc_${i}`, nodes }),
        (err) => err && err.code === 'PF_E_GRAPH_CYCLE'
      );
      cycleChecks += 1;
    }

    // 80 random invalid rejectTo graphs (self, descendant, sibling, missing): 100% throw PF_E_INVALID_REJECT_TO.
    for (let i = 0; i < 80; i += 1) {
      const kind = i % 4;
      const nodes = {
        a: { capabilityId: 'c.a', dependsOn: [] },
        b: { capabilityId: 'c.b', dependsOn: ['a'] },
        c: { capabilityId: 'c.c', dependsOn: ['b'] },
        sib: { capabilityId: 'c.s', dependsOn: ['a'] },
      };
      if (kind === 0) nodes.b.rejectTo = 'b'; // self
      else if (kind === 1) nodes.a.rejectTo = 'c'; // descendant
      else if (kind === 2) nodes.b.rejectTo = 'sib'; // sibling (incomparable)
      else nodes.c.rejectTo = 'nonexistent'; // missing
      assert.throws(
        () => validateAndSortGraph({ id: `rej_${i}`, nodes }),
        (err) => err && err.code === 'PF_E_INVALID_REJECT_TO'
      );
      rejectChecks += 1;
    }

    assert.equal(dagChecks + cycleChecks + rejectChecks, 320);
  });

  test('P3: Fact lattice monotonicity, unverified-claim rejection, 14-field stepKey sensitivity, and lease invariants (300 cases)', () => {
    const rng = createPrng(SEED + 3);
    const nonVerified = ['degraded', 'failed', 'unavailable'];
    const allScopes = ['exclude-non-code', 'transitive-cone', 'narrow-glob'];
    const stepKeyFields = [
      'runId', 'lane', 'isolationMode', 'capId', 'capVersion', 'verifierDigest',
      'inputHash', 'scopeMode', 'scopeDigests', 'baseRefOid', 'policyRefOid',
      'treeDigests', 'policyDigest', 'envFingerprint',
    ];
    assert.equal(stepKeyFields.length, 14);

    for (let i = 0; i < 300; i += 1) {
      const scopeHash = rng.hex(16);
      const policyDigest = rng.hex(16);
      const baseRefOid = rng.hex(40);
      const policyRefOid = rng.hex(40);
      const verifierDigest = rng.hex(16);

      const integrateEpoch = {
        lane: 'integrate',
        isolationMode: 'in-place-audited',
        scopeMode: 'exclude-non-code',
        scopeDigests: { code: scopeHash },
        policyDigest,
        baseRefOid,
        policyRefOid,
        verifierDigest,
      };

      const validFact = {
        workspaceId: 'ws_1',
        runId: `run_${i}`,
        type: 'pf.verify.code_ok',
        subject: 'repo',
        verdict: 'verified',
        lane: 'integrate',
        isolationMode: 'in-place-audited',
        scopeMode: 'exclude-non-code',
        epoch: { ...integrateEpoch },
        payload: {},
        artifacts: [],
        proof: { kind: 'kernel-exec', capabilityId: 'pf.verify.run', exitCode: 0 },
      };

      const expected = {
        factType: 'pf.verify.code_ok',
        capabilityId: 'pf.verify.run',
        verifierDigest,
        allowedScopeModes: ['exclude-non-code', 'transitive-cone'],
      };

      // Positive baseline.
      assert.equal(isFactSatisfyingInvariant(validFact, expected, integrateEpoch), true);

      // 3a. Non-verified lattice verdicts NEVER satisfy invariants.
      const badVerdict = rng.pick(nonVerified);
      assert.equal(
        isFactSatisfyingInvariant({ ...validFact, verdict: badVerdict }, expected, integrateEpoch),
        false
      );

      // 3b. draft NEVER satisfies integrate.
      const draftFact = {
        ...validFact,
        lane: 'draft',
        isolationMode: 'in-place-draft',
        scopeMode: 'narrow-glob',
        epoch: { ...integrateEpoch, lane: 'draft', isolationMode: 'in-place-draft', scopeMode: 'narrow-glob' },
      };
      assert.equal(
        isFactSatisfyingInvariant(draftFact, { ...expected, allowedScopeModes: allScopes }, integrateEpoch),
        false
      );

      // 3c. unverified-claim NEVER satisfies verified (both validateFactInput and isFactSatisfyingInvariant).
      const claimFact = { ...validFact, proof: { kind: 'unverified-claim', capabilityId: 'pf.verify.run', exitCode: 0 } };
      assert.equal(isFactSatisfyingInvariant(claimFact, expected, integrateEpoch), false);
      assert.throws(
        () => validateFactInput(claimFact),
        (err) => err && err.code === 'PF_E_ANTI_HALLUCINATION'
      );

      // 3d. Mutating ANY of the 14 epoch fields changes computeStepKey.
      const baseStepInput = {
        runId: `run_${i}`,
        lane: 'integrate',
        isolationMode: 'in-place-audited',
        capId: 'pf.verify.run',
        capVersion: '1.0.0',
        verifierDigest,
        inputHash: rng.hex(16),
        scopeMode: 'exclude-non-code',
        scopeDigests: { code: scopeHash },
        baseRefOid,
        policyRefOid,
        treeDigests: { root: rng.hex(16) },
        policyDigest,
        envFingerprint: 'win32-x64',
      };
      const baseKey = computeStepKey(baseStepInput);
      const fieldToMutate = stepKeyFields[i % stepKeyFields.length];
      const mutated = { ...baseStepInput };
      if (fieldToMutate === 'scopeDigests' || fieldToMutate === 'treeDigests') {
        mutated[fieldToMutate] = { mutated: rng.hex(16) };
      } else {
        mutated[fieldToMutate] = `${String(baseStepInput[fieldToMutate])}_mut_${rng.hex(4)}`;
      }
      assert.notEqual(
        computeStepKey(mutated),
        baseKey,
        `Mutating stepKey field "${fieldToMutate}" failed to change stepKey`
      );

      // 3e. CapabilityLease coordinator write lock + non-deadlocking host-observed degradation + AI monotonicity.
      const miniSpec = {
        id: 'mini',
        version: '1.0',
        lane: 'integrate',
        nodes: {
          edit: {
            capabilityId: 'pf.workspace.edit',
            sandboxMode: 'sandbox-write',
            writableGlobs: ['src/**'],
            requiredFacts: [{ fact: 'host.read', tier: 'host-observed' }],
            emits: ['edited'],
          },
        },
        invariants: [],
      };
      const coordLease = projectCapabilityLease({
        run: { run_id: `run_${i}`, lane: 'integrate', isolation_mode: 'in-place-audited', risk_tier: 'standard' },
        spec: miniSpec,
        facts: [],
        role: 'coordinator',
        hostCapabilities: { hasPostToolHook: rng.bool() },
        currentEpoch: integrateEpoch,
      });
      assert.equal(coordLease.writableGlobs.length, 0);
      assert.equal(coordLease.sandboxMode, 'read-only');

      const implNoHookLease = projectCapabilityLease({
        run: { run_id: `run_${i}`, lane: 'integrate', isolation_mode: 'in-place-audited', risk_tier: 'standard' },
        spec: miniSpec,
        facts: [],
        role: 'implementer',
        hostCapabilities: { hasPostToolHook: false },
        currentEpoch: integrateEpoch,
      });
      assert.ok(implNoHookLease.writableGlobs.length > 0);
      assert.ok(implNoHookLease.degradedAdvisories.length > 0);

      const badAction = rng.pick(['delete_node', 'disable_node', 'downgrade_risk', 'replace_graph', 'exec_inline']);
      assert.equal(checkMonotonicAiOnly({ action: badAction }).ok, false);
    }
  });

  test('P4: run_events SHA-256 hash-chain tamper sensitivity & withImmediateTx rollback atomicity (250 cases)', async () => {
    const rng = createPrng(SEED + 4);
    const pfHome = makeTempRoot('pf-s1-test-p4-');
    tempDirs.push(pfHome);
    const store = await openStore(pfHome);

    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: path.join(pfHome, 'repo'), isGitRepo: false });

      for (let i = 0; i < 250; i += 1) {
        const runId = `run_p4_${i}`;
        const now = new Date().toISOString();
        store.db
          .prepare(
            "INSERT INTO runs(run_id, workspace_id, workflow_id, lane, isolation_mode, risk_tier, peak_risk_tier, status, claim_epoch, created_at, updated_at) VALUES (?, ?, 'draft-quick', 'draft', 'in-place-draft', 'standard', 'standard', 'active', 1, ?, ?)"
          )
          .run(runId, ws.workspaceId, now, now);

        const len = rng.int(3, 8);
        const seqs = [];
        for (let e = 0; e < len; e += 1) {
          const ev = appendRunEvent(store, runId, `ev_${e}`, { idx: e, token: rng.hex(8) });
          seqs.push(ev.seq);
        }
        assert.deepEqual(verifyRunEventChain(store, runId), { ok: true });

        // Randomly tamper one column on one random row and verify exact brokenSeq detection.
        const targetSeq = rng.pick(seqs);
        const col = rng.pick(['payload_json', 'kind', 'prev_hash', 'event_hash', 'created_at']);
        store.db
          .prepare(`UPDATE run_events SET ${col} = ? WHERE seq = ?`)
          .run(`tampered_${rng.hex(6)}`, targetSeq);

        const check = verifyRunEventChain(store, runId);
        assert.equal(check.ok, false, `Tamper on ${col} seq=${targetSeq} missed at trial ${i}`);
        assert.equal(check.brokenSeq, targetSeq);

        // Nested SAVEPOINT rollback + top-level rollback atomicity every 10th trial.
        if (i % 10 === 0) {
          assert.throws(() => {
            withImmediateTx(store, () => {
              store.db
                .prepare("INSERT INTO signals(signal_key, workspace_id, category, count, updated_at) VALUES (?, ?, 'test', 1, ?)")
                .run(`sig_abort_${i}`, ws.workspaceId, now);
              throw new Error('force_rollback');
            });
          });
          const leaked = store.db.prepare('SELECT signal_key FROM signals WHERE signal_key = ?').get(`sig_abort_${i}`);
          assert.equal(leaked, undefined);

          withImmediateTx(store, () => {
            store.db
              .prepare("INSERT INTO signals(signal_key, workspace_id, category, count, updated_at) VALUES (?, ?, 'test', 1, ?)")
              .run(`sig_outer_${i}`, ws.workspaceId, now);
            assert.throws(() => {
              withImmediateTx(store, () => {
                store.db
                  .prepare("INSERT INTO signals(signal_key, workspace_id, category, count, updated_at) VALUES (?, ?, 'test', 1, ?)")
                  .run(`sig_inner_${i}`, ws.workspaceId, now);
                throw new Error('inner_abort');
              });
            });
          });
          assert.ok(store.db.prepare('SELECT signal_key FROM signals WHERE signal_key = ?').get(`sig_outer_${i}`));
          assert.equal(store.db.prepare('SELECT signal_key FROM signals WHERE signal_key = ?').get(`sig_inner_${i}`), undefined);
        }
      }
    } finally {
      closeStore(store, { checkpoint: true });
    }
  });

  test('P5: authorities single-use nonce anti-replay, O(1) revocation, and nullable global session surviving detach (250 cases)', async () => {
    const rng = createPrng(SEED + 5);
    const pfHome = makeTempRoot('pf-s1-test-p5-');
    tempDirs.push(pfHome);
    const store = await openStore(pfHome);

    try {
      const rootPath = path.join(pfHome, 'repo_p5');
      const ws = attachWorkspaceRoot(store, { rootRealpath: rootPath, isGitRepo: false });

      // Nullable global session with workspaceId = null must be accepted; non-session without workspaceId rejected.
      assert.throws(
        () => issueAuthority(store, { kind: 'approval', workspaceId: null, issuedBy: 'human' }),
        (err) => err && err.code === 'PF_E_WORKSPACE_REQUIRED'
      );
      const globalSession = issueAuthority(store, {
        kind: 'session',
        workspaceId: null,
        issuedBy: 'workbench',
        ttlMs: 300_000,
      });
      assert.equal(verifyAuthorityToken(store, globalSession.rawToken).ok, true);

      const wsScoped = issueAuthority(store, {
        kind: 'approval',
        workspaceId: ws.workspaceId,
        issuedBy: 'human',
        ttlMs: 300_000,
      });

      // Randomized state-machine transitions across 250 tokens.
      for (let i = 0; i < 250; i += 1) {
        const tupleHash = computeChallengeHash({ trial: i, rand: rng.hex(12) });
        const kind = rng.pick(['waiver', 'approval', 'policy_edit']);
        const issued = issueAuthority(store, {
          kind,
          workspaceId: ws.workspaceId,
          scope: { challengeHash: tupleHash },
          issuedBy: 'human',
          ttlMs: 60_000,
        });

        assert.equal(verifyAuthorityToken(store, issued.rawToken).ok, true);

        const pathChoice = rng.int(0, 2);
        if (pathChoice === 0) {
          // Wrong challenge hash fails and does NOT consume; exact hash succeeds once; replay fails.
          const badHash = sha256Hex(`wrong_${i}`);
          assert.equal(consumeAuthorityByNonce(store, issued.nonce, badHash).ok, false);
          assert.equal(consumeAuthorityByNonce(store, issued.nonce, tupleHash).ok, true);
          assert.equal(consumeAuthorityByNonce(store, issued.nonce, tupleHash).ok, false);
        } else if (pathChoice === 1) {
          // O(1) revocation blocks both token verification and nonce consumption; second revoke returns false.
          assert.equal(revokeAuthority(store, issued.authorityId), true);
          assert.equal(revokeAuthority(store, issued.authorityId), false);
          assert.equal(verifyAuthorityToken(store, issued.rawToken).ok, false);
          assert.equal(consumeAuthorityByNonce(store, issued.nonce, tupleHash).ok, false);
        } else {
          // Consume first, then revoke still flips revoked_at and blocks token verify.
          assert.equal(consumeAuthorityByNonce(store, issued.nonce, tupleHash).ok, true);
          assert.equal(consumeAuthorityByNonce(store, issued.nonce, tupleHash).ok, false);
          assert.equal(revokeAuthority(store, issued.authorityId), true);
          assert.equal(verifyAuthorityToken(store, issued.rawToken).ok, false);
        }
      }

      // Detach workspace -> workspace-scoped authority cascades away, global nullable session survives!
      const detached = detachWorkspaceRoot(store, rootPath);
      assert.equal(detached.detached, true);
      assert.equal(verifyAuthorityToken(store, wsScoped.rawToken).ok, false);
      const survived = verifyAuthorityToken(store, globalSession.rawToken);
      assert.equal(survived.ok, true);
      assert.equal(survived.authority.workspaceId, null);
    } finally {
      closeStore(store, { checkpoint: true });
    }
  });

  test('P6: normalizeBlockerString idempotence, noise invariance, and BLOCKER_NORMALIZERS.length === 6 (350 cases)', () => {
    const rng = createPrng(SEED + 6);
    assert.equal(BLOCKER_NORMALIZERS.length, 6);

    const ansiChoices = ['\x1b[31m', '\x1b[0m', '\x1b[1;33m', '\x1b]0;title\x07'];
    const tmpChoices = [
      'C:\\Windows\\Temp\\pf-run-',
      'C:/Windows/Temp/pf-run-',
      '/tmp/pf-run-',
      '/private/var/folders/ab/cd/T/pf-',
    ];

    for (let i = 0; i < 350; i += 1) {
      const errCode = `ERR_${rng.pick(['ASSERT', 'SYNTAX', 'TYPE', 'LINT'])}_${i % 17}`;
      const makeNoisy = () => {
        const ts = `202${rng.int(0, 9)}-${String(rng.int(1, 12)).padStart(2, '0')}-${String(rng.int(1, 28)).padStart(2, '0')}T${String(rng.int(0, 23)).padStart(2, '0')}:${String(rng.int(0, 59)).padStart(2, '0')}:${String(rng.int(0, 59)).padStart(2, '0')}.${String(rng.int(0, 999)).padStart(3, '0')}Z`;
        const uuid = `${rng.hex(8)}-${rng.hex(4)}-${rng.hex(4)}-${rng.hex(4)}-${rng.hex(12)}`;
        const pid = rng.int(100, 99999);
        const port = rng.int(1024, 65000);
        const tmp = `${rng.pick(tmpChoices)}${rng.hex(8)}/file.mjs`;
        const line = rng.int(1, 9999);
        const col = rng.int(1, 200);
        const a1 = rng.pick(ansiChoices);
        const a2 = rng.pick(ansiChoices);
        return `${a1}${errCode}${a2} at ${ts} id=${uuid} pid=${pid} localhost:${port} file=${tmp}:${line}:${col}`;
      };

      const noisyA = makeNoisy();
      const noisyB = makeNoisy();

      const normA = normalizeBlockerString(noisyA);
      const normA2 = normalizeBlockerString(normA);
      const normB = normalizeBlockerString(noisyB);

      // Idempotence: f(f(x)) === f(x).
      assert.equal(normA2, normA, `Not idempotent at trial ${i}: "${normA}" -> "${normA2}"`);
      // Noise invariance: two differently-noised instances of the same error normalize identically.
      assert.equal(normA, normB, `Noise invariance broken at trial ${i}: "${normA}" !== "${normB}"`);
      assert.equal(computeBlockerFingerprint(noisyA), computeBlockerFingerprint(noisyB));
    }
  });
});
