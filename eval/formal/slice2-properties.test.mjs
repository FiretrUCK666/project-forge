// Slice 2 Formal Property-Based & Invariant Suite (P7-P10).
// Deterministic seeded execution (880+ generated cases), zero mocks.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  createMerkleRollupFact,
  verifyMerkleRollup,
} from '../../src/kernel/facts.mjs';
import {
  executeSubgraphFrame,
  MAX_SUBGRAPH_DEPTH,
} from '../../src/kernel/graph.mjs';
import { planSerialByOverlap } from '../../src/capabilities/git-sandbox/index.mjs';
import { validateProofBundle } from '../../src/capabilities/verify-gates/index.mjs';
import {
  isBypassGitCommand,
  normalizeHostToolName,
} from '../../src/guard/shared-gate.mjs';

const SEED = Number(process.env.SEED || 20261212);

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
  };
}

function buildLinearNestedSubgraph(depth, prefix) {
  let current = {
    id: `${prefix}_leaf`,
    version: '1.0.0',
    lane: 'integrate',
    nodes: {
      leaf_a: { kind: 'atomic', capabilityId: 'pf.leaf.a', order: 10, emits: [`${prefix}.leaf_a_ok`] },
      leaf_b: { kind: 'atomic', capabilityId: 'pf.leaf.b', order: 20, dependsOn: ['leaf_a'], emits: [`${prefix}.leaf_b_ok`] },
    },
  };
  for (let d = depth - 1; d >= 0; d -= 1) {
    const child = current;
    current = {
      id: `${prefix}_lvl_${d}`,
      version: '1.0.0',
      lane: 'integrate',
      nodes: {
        [`sub_${d}`]: {
          kind: 'subgraph',
          subgraphRef: child.id,
          subgraph: child,
          order: 10,
          emits: [`${prefix}.lvl_${d}_ok`],
        },
      },
    };
  }
  return current;
}

describe(`Slice 2 Formal Property Suite (SEED=${SEED})`, () => {
  test('P7: Fractal subgraph depth cap (MAX_SUBGRAPH_DEPTH=8), cycle rejection, and Merkle childFacts completeness (220 cases)', async () => {
    const rng = createPrng(SEED + 7);
    assert.equal(MAX_SUBGRAPH_DEPTH, 8);

    const makeEpoch = (i) => ({
      lane: 'integrate',
      isolationMode: 'in-place-audited',
      scopeMode: 'exclude-non-code',
      scopeDigests: { code: rng.hex(16) },
      policyDigest: `pol_${i}`,
      baseRefOid: rng.hex(40),
    });

    // 7a. 60 depth-bounded nested subgraphs: depths 1..8 succeed, depths 9..11 throw PF_E_SUBGRAPH_DEPTH_EXCEEDED.
    for (let i = 0; i < 60; i += 1) {
      const epoch = makeEpoch(i);
      const validDepth = (i % MAX_SUBGRAPH_DEPTH) + 1; // 1..8
      const validSpec = buildLinearNestedSubgraph(validDepth, `p7_ok_${i}`);
      const okRes = await executeSubgraphFrame(
        {
          run: { run_id: `r_p7_${i}`, workspace_id: 'ws_p7', lane: 'integrate', isolation_mode: 'in-place-audited' },
          currentEpoch: epoch,
          facts: [],
        },
        { framePath: [validSpec.id], depth: 0, spec: validSpec },
        {
          executeAtomicNode: async ({ nodeId, node, epoch: ep }) => ({
            fact: {
              factId: `f_${i}_${nodeId}_${rng.hex(6)}`,
              workspaceId: 'ws_p7',
              runId: `r_p7_${i}`,
              type: node.emits[0],
              subject: nodeId,
              verdict: 'verified',
              lane: ep.lane,
              isolationMode: ep.isolationMode,
              scopeMode: ep.scopeMode,
              epoch: ep,
              payload: {},
              artifacts: [],
              proof: { kind: 'kernel-exec', capabilityId: node.capabilityId, exitCode: 0 },
              createdAt: new Date().toISOString(),
            },
          }),
        }
      );
      assert.equal(okRes.status, 'completed', `Depth ${validDepth} must complete`);
      const rollups = okRes.facts.filter((f) => f.proof?.kind === 'merkle-rollup');
      assert.equal(rollups.length, validDepth);
      for (const rf of rollups) {
        assert.equal(verifyMerkleRollup(rf, okRes.facts, epoch).ok, true);
      }

      const tooDeep = MAX_SUBGRAPH_DEPTH + 1 + (i % 3); // 9..11
      const deepSpec = buildLinearNestedSubgraph(tooDeep, `p7_deep_${i}`);
      await assert.rejects(
        () => executeSubgraphFrame(
          { run: { run_id: `r_deep_${i}`, workspace_id: 'ws_p7', lane: 'integrate', isolation_mode: 'in-place-audited' }, currentEpoch: epoch, facts: [] },
          { framePath: [deepSpec.id], depth: 0, spec: deepSpec },
          { executeAtomicNode: async () => null }
        ),
        (err) => err && err.code === 'PF_E_SUBGRAPH_DEPTH_EXCEEDED'
      );
    }

    // 7b. 40 cyclic subgraph references (self-cycle, 2-cycle, 3-cycle) all throw SUBGRAPH_CYCLE_ERROR.
    for (let i = 0; i < 40; i += 1) {
      const cycleLen = (i % 3) + 1;
      const ids = Array.from({ length: cycleLen }, (_, k) => `cyc_${i}_${k}`);
      const graphMap = new Map();
      for (let k = 0; k < cycleLen; k += 1) {
        const nextId = ids[(k + 1) % cycleLen];
        graphMap.set(ids[k], {
          id: ids[k],
          version: '1.0.0',
          lane: 'integrate',
          nodes: {
            call_next: { kind: 'subgraph', subgraphRef: nextId, order: 10, emits: [`e_${k}`] },
          },
        });
      }
      const epoch = makeEpoch(100 + i);
      await assert.rejects(
        () => executeSubgraphFrame(
          {
            run: { run_id: `r_cyc_${i}`, workspace_id: 'ws_p7', lane: 'integrate', isolation_mode: 'in-place-audited' },
            currentEpoch: epoch,
            facts: [],
          },
          { framePath: [ids[0]], depth: 0, spec: graphMap.get(ids[0]) },
          { resolveSubgraph: async (ref) => graphMap.get(ref) }
        ),
        (err) => err && err.code === 'SUBGRAPH_CYCLE_ERROR'
      );
    }

    // 7c. 120 randomized Merkle rollups: removing ANY single child fact breaks verifyMerkleRollup 100%.
    for (let i = 0; i < 120; i += 1) {
      const epoch = makeEpoch(200 + i);
      const childCount = rng.int(2, 7);
      const childFacts = [];
      const requiredChildTypes = [];
      for (let c = 0; c < childCount; c += 1) {
        const type = `child.fact.${i}.${c}`;
        requiredChildTypes.push(type);
        childFacts.push({
          factId: `cf_${i}_${c}_${rng.hex(8)}`,
          workspaceId: 'ws_p7',
          runId: `r_merkle_${i}`,
          type,
          subject: `s_${c}`,
          verdict: 'verified',
          lane: epoch.lane,
          isolationMode: epoch.isolationMode,
          scopeMode: epoch.scopeMode,
          epoch,
          payload: { c },
          artifacts: [],
          proof: { kind: 'kernel-exec', capabilityId: `cap.${c}`, exitCode: 0 },
          createdAt: new Date().toISOString(),
        });
      }

      const rollup = createMerkleRollupFact({
        workspaceId: 'ws_p7',
        runId: `r_merkle_${i}`,
        subject: `sub_${i}`,
        type: `parent.rollup.${i}`,
        epoch,
        childFacts,
        requiredChildTypes,
      });
      assert.equal(verifyMerkleRollup(rollup, childFacts, epoch).ok, true);

      // Removing ANY single child fact from lookup MUST fail 100%.
      for (let dropIdx = 0; dropIdx < childCount; dropIdx += 1) {
        const withoutOne = childFacts.filter((_, idx) => idx !== dropIdx);
        const checkLookup = verifyMerkleRollup(rollup, withoutOne, epoch);
        assert.equal(checkLookup.ok, false, `Dropping child ${dropIdx} from lookup must fail at trial ${i}`);
        assert.ok(checkLookup.missing.length > 0);

        // Removing that child from proof.childFacts MUST also break merkleRoot / completeness 100%.
        const tamperedRollup = {
          ...rollup,
          proof: {
            ...rollup.proof,
            childFacts: rollup.proof.childFacts.filter((id) => id !== childFacts[dropIdx].factId),
          },
        };
        const checkTampered = verifyMerkleRollup(tamperedRollup, childFacts, epoch);
        assert.equal(checkTampered.ok, false, `Dropping child ${dropIdx} from proof.childFacts must fail at trial ${i}`);
      }
    }
  });

  test('P8: planSerialByOverlap invariant (no shared file in same wave, exact partition, valid edge ordering) (240 cases)', () => {
    const rng = createPrng(SEED + 8);
    const filePool = [
      'src/auth/login.mjs', 'src/auth/token.mjs', 'src/api/users.mjs', 'src/api/orders.mjs',
      'src/db/pool.mjs', 'src/db/schema.mjs', 'src/ui/app.mjs', 'src/ui/button.mjs',
      'src/util/hash.mjs', 'src/util/date.mjs', 'package.json', 'README.md',
    ];

    for (let i = 0; i < 240; i += 1) {
      const sliceCount = rng.int(1, 10);
      const slices = [];
      const touchedById = new Map();
      const forceDisjoint = i % 5 === 0 && sliceCount <= filePool.length;

      for (let s = 0; s < sliceCount; s += 1) {
        const id = `slice_${s}`;
        let files;
        if (forceDisjoint) {
          files = [filePool[s]];
        } else {
          const count = rng.int(1, 4);
          const picked = new Set();
          for (let f = 0; f < count; f += 1) picked.add(rng.pick(filePool));
          files = [...picked];
        }
        touchedById.set(id, new Set(files));
        slices.push({ id, touchedPaths: files });
      }

      const plan = planSerialByOverlap(slices);

      // Every input slice appears across waves exactly once.
      const seenInWaves = new Map();
      for (let w = 0; w < plan.waves.length; w += 1) {
        const wave = plan.waves[w];
        const waveFiles = new Set();
        for (const id of wave) {
          assert.equal(seenInWaves.has(id), false, `Slice ${id} appeared twice at trial ${i}`);
          seenInWaves.set(id, w);
          for (const file of touchedById.get(id)) {
            assert.equal(
              waveFiles.has(file),
              false,
              `Two slices in wave ${w} shared file "${file}" at trial ${i}`
            );
            waveFiles.add(file);
          }
        }
      }
      assert.equal(seenInWaves.size, sliceCount, `Missing slice(s) in waves at trial ${i}`);
      assert.equal(plan.schedule.length, sliceCount);

      // Every overlap edge obeys strict wave ordering (from < to).
      for (const edge of plan.edges) {
        assert.ok(
          seenInWaves.get(edge.from) < seenInWaves.get(edge.to),
          `Edge ${edge.from}->${edge.to} violated wave order at trial ${i}`
        );
      }

      // Disjoint inputs stay parallel-safe in wave 0.
      if (forceDisjoint) {
        assert.equal(plan.mode, 'parallel-safe');
        assert.equal(plan.waves.length, 1);
      }
    }
  });

  test('P9: isBypassGitCommand & normalizeHostToolName determinism and adversarial quote/flag edge cases (220 cases)', () => {
    const rng = createPrng(SEED + 9);
    const seps = [';', '&&', '||', '|'];
    const gitBins = ['git', 'GIT', 'git.exe', '/usr/bin/git', '"C:\\Program Files\\Git\\bin\\git.exe"', "'C:\\Program Files\\Git\\bin\\git.exe'"];
    const noVerifySubcmds = ['commit', 'push', 'merge', 'cherry-pick'];
    const safeSubcmds = ['status', 'log', 'diff', 'grep', 'branch'];
    const bypassGenerators = [
      () => `${rng.pick(gitBins)} ${rng.pick(noVerifySubcmds)} --no-verify -m "msg"`,
      () => `${rng.pick(gitBins)} "${rng.pick(noVerifySubcmds)}" "--no-verify"`,
      () => `${rng.pick(gitBins)} commit -n`,
      () => `${rng.pick(gitBins)} -C ./repo commit -an -m "fast"`,
      () => `env FOO=1 ${rng.pick(gitBins)} commit "-n"`,
      () => `${rng.pick(gitBins)} --namespace ns1 commit -n -m "ns"`,
      () => `${rng.pick(gitBins)} -ccore.hooksPath=/dev/null commit -m "joined"`,
      () => `${rng.pick(gitBins)} --config-env=core.hooksPath=EV commit -m "cfg"`,
      () => `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath ${rng.pick(gitBins)} commit -m "env"`,
      () => `bash -c "${rng.pick(['git', 'GIT', 'git.exe', '/usr/bin/git'])} commit --no-verify -m sub"`,
      () => `HUSKY=0 ${rng.pick(gitBins)} commit -m "bypass"`,
      () => `$env:HUSKY=0; ${rng.pick(gitBins)} commit -m "ps"`,
      () => `$env:HUSKY = "0" && ${rng.pick(gitBins)} push`,
      () => `LEFTHOOK=0 ${rng.pick(gitBins)} push origin feat/x`,
      () => `$env:LEFTHOOK = 0; ${rng.pick(gitBins)} commit -m "ps"`,
      () => `${rng.pick(gitBins)} -c core.hooksPath=/dev/null commit -m "x"`,
      () => `${rng.pick(gitBins)} -c 'CORE.HOOKSPATH=NUL' push origin feat/x`,
      () => `agent --dangerously-skip-permissions -p "do it"`,
      () => `pwsh -Command "${rng.pick(['git', 'git.exe'])} commit --no-verify -m ps"`,
    ];

    for (let i = 0; i < 220; i += 1) {
      // Adversarial bypass commands MUST be blocked deterministically.
      const rawBypass = rng.pick(bypassGenerators)();
      const bypassCmd = rng.bool(0.5) ? `echo prep ${rng.pick(seps)} ${rawBypass}` : rawBypass;
      const b1 = isBypassGitCommand(bypassCmd);
      const b2 = isBypassGitCommand(bypassCmd);
      assert.deepEqual(b1, b2, `Non-deterministic bypass check for: ${bypassCmd}`);
      assert.equal(b1.blocked, true, `Failed to block adversarial bypass: ${bypassCmd}`);
      assert.ok(typeof b1.reason === 'string' && b1.reason.length > 0);

      // Safe commands (including git log -n 5 / git grep -n foo) MUST NOT false-positive.
      const safeCmd = rng.bool(0.5)
        ? `${rng.pick(gitBins)} ${rng.pick(safeSubcmds)} -n ${rng.int(1, 20)}`
        : `${rng.pick(gitBins)} commit -m "feat: safe change ${i}" && ${rng.pick(gitBins)} push origin feat/s${i}`;
      const s1 = isBypassGitCommand(safeCmd);
      const s2 = isBypassGitCommand(safeCmd);
      assert.deepEqual(s1, s2);
      assert.equal(s1.blocked, false, `False positive on safe command: ${safeCmd} (${s1.reason})`);

      // normalizeHostToolName determinism & canonical mapping.
      const readVariant = rng.pick(['Read', 'read', 'read_file', 'ReadFile', 'file_read']);
      assert.equal(normalizeHostToolName(readVariant), 'observed:read');

      const srv = `srv${rng.hex(3)}`;
      const tool = `tool_${rng.hex(4)}`;
      const mcpStyle = normalizeHostToolName(`mcp__${srv.toUpperCase()}__${tool}`);
      assert.equal(mcpStyle, `observed:mcp:${srv}/${tool}`);
      assert.equal(normalizeHostToolName(`${srv}/${tool}`), `observed:mcp:${srv}/${tool}`);
      assert.equal(normalizeHostToolName(`${srv}.${tool}`), `observed:mcp:${srv}/${tool}`);
      assert.equal(normalizeHostToolName(`  `), null);
    }
  });

  test('P10: validateProofBundle soundness & anti-forgery across 220 randomized proof bundles', () => {
    const rng = createPrng(SEED + 10);

    for (let i = 0; i < 220; i += 1) {
      const headSha = rng.hex(40);
      const specSha = rng.hex(64);
      const blobA = rng.hex(64);
      const blobB = rng.hex(64);
      const existingBlobs = new Set([blobA, blobB]);

      const validProof = {
        schemaVersion: 1,
        headSha,
        doctor: { exitCode: 0 },
        checks: [
          { id: 'unit', exitCode: 0 },
          { id: 'smoke', exitCode: 0 },
        ],
        secondViewConfirmed: true,
        artifactsSurvived: true,
        artifactRefs: [blobA, blobB],
        soundness: {
          axiomsAllowedOnly: true,
          specSignatureSha256: specSha,
          canItFailWitness: {
            mutatedTarget: 'src/app.mjs',
            failExitCode: rng.int(1, 127),
            restoredExitCode: 0,
            verified: true,
          },
        },
        humanComprehension: {
          propertyPlain: 'All requests authenticate before mutating state.',
          harmIfBroken: 'Unauthenticated callers could overwrite user records.',
          scopeAndBounds: 'Covers HTTP handlers in src/api/*.mjs.',
          counterexampleSteps: ['Send POST without token', 'Observe 401'],
        },
      };

      const ctx = {
        requireSchemaVersion: true,
        expectedHeadSha: headSha,
        requireArtifactRefs: true,
        requireSoundness: true,
        requireCanItFail: true,
        requireHumanComprehension: true,
        blobExistsFn: (ref) => existingBlobs.has(ref),
      };

      // Valid baseline passes.
      assert.equal(validateProofBundle(validProof, ctx).ok, true, `Valid bundle failed at trial ${i}`);

      // Every single forgery mutation MUST be rejected 100%.
      const mutations = [
        () => ({ ...validProof, secondViewConfirmed: false }),
        () => ({ ...validProof, artifactsSurvived: false }),
        () => ({ ...validProof, artifactRefs: [blobA, rng.hex(64)] }),
        () => ({ ...validProof, doctor: { exitCode: rng.int(1, 9) } }),
        () => ({ ...validProof, checks: [{ id: 'unit', exitCode: 0 }, { id: 'smoke', exitCode: rng.int(1, 9) }] }),
        () => ({ ...validProof, checks: [] }),
        () => ({
          ...validProof,
          soundness: {
            ...validProof.soundness,
            canItFailWitness: { mutatedTarget: 'src/app.mjs', failExitCode: 1, restoredExitCode: 0 },
          },
        }),
        () => ({
          ...validProof,
          soundness: {
            ...validProof.soundness,
            canItFailWitness: { ...validProof.soundness.canItFailWitness, verified: false },
          },
        }),
        () => ({
          ...validProof,
          soundness: { ...validProof.soundness, axiomsAllowedOnly: false },
        }),
        () => ({ ...validProof, headSha: rng.hex(40) }),
      ];

      const forged = mutations[i % mutations.length]();
      const res = validateProofBundle(forged, ctx);
      assert.equal(res.ok, false, `Forged proof bundle accepted at trial ${i} (mutation ${i % mutations.length})`);
      assert.ok(res.errors.length > 0);
    }
  });
});
