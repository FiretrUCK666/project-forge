// Wave 7 Formal Property & Invariant Suite:
// 7-Primitive Zero-Regex Rule Engine, Monotonic Safety Union (Global U Team U Workspace U Run),
// Explicit Asset Registry, Draft Proposals, and Shadow Dry-Run Evaluator.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';

import { attachWorkspaceRoot, closeStore, openStore } from '../../src/kernel/store.mjs';
import {
  approveDraftProposal,
  createDraftProposal,
  createRule,
  deleteExplicitAsset,
  deleteRule,
  discardDraftProposal,
  evaluateRulesShadow,
  listDraftProposals,
  listExplicitAssets,
  listRules,
  matchesTargetPattern,
  registerExplicitAsset,
  resolveEffectiveRules,
  RULE_KINDS,
  updateRule,
} from '../../src/kernel/rules.mjs';

const SEED = Number(process.env.SEED || 20261217);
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
  };
}

after(() => {
  for (const dir of cleanupDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});

describe(`Wave 7 Formal Rules & Monotonic Union Suite (SEED=${SEED})`, () => {
  test('W7-P1: All 7 rule primitives fire accurately, pass when satisfied, and emit accurate status/passed traces', async () => {
    assert.deepEqual(RULE_KINDS, [
      'require_read',
      'require_check',
      'require_skill',
      'forbid_target',
      'require_approval',
      'warn_only',
      'bounded_loop',
    ]);

    const pfHome = makeTempDir('pf-w7-rules-p1-');
    const repoDir = makeTempDir('pf-w7-rules-repo-');
    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repoDir), isGitRepo: false });
      const wsId = ws.workspaceId;

      // 1. require_read (also verify matchTarget alias works in createRule/updateRule)
      const rRead = createRule(store, {
        scope: 'workspace', workspaceId: wsId, kind: 'require_read',
        matchTarget: 'src/billing/**', requirement: 'docs/TDD.md', outcome: 'deny',
        title: 'Read TDD before billing edits', sourceQuote: 'Always read docs/TDD.md first',
      });
      assert.equal(rRead.target, 'src/billing/**');
      const rReadUpdated = updateRule(store, rRead.ruleId, { matchTarget: 'src/billing/*' });
      assert.equal(rReadUpdated.target, 'src/billing/*');

      // 2. require_check
      createRule(store, {
        scope: 'workspace', workspaceId: wsId, kind: 'require_check',
        target: 'src/billing/*', requirement: 'pf.verify.run', outcome: 'deny',
        title: 'Must pass verify run',
      });

      // 3. require_skill
      createRule(store, {
        scope: 'workspace', workspaceId: wsId, kind: 'require_skill',
        target: 'src/billing/*', requirement: 'dev-edit', outcome: 'deny',
        title: 'Activate dev-edit skill',
      });

      // 4. forbid_target (always forced to deny even if caller passes warn)
      const rForbid = createRule(store, {
        scope: 'workspace', workspaceId: wsId, kind: 'forbid_target',
        target: 'secrets/**', outcome: 'warn', title: 'Never touch secrets folder',
      });
      assert.equal(rForbid.outcome, 'deny');

      // 5. require_approval (threshold > 3 files)
      createRule(store, {
        scope: 'workspace', workspaceId: wsId, kind: 'require_approval',
        target: 'src/**', requirement: 'maxFiles=3', outcome: 'require_approval',
        title: 'Human review above 3 files',
      });

      // 6. warn_only (always forced to warn)
      const rWarn = createRule(store, {
        scope: 'workspace', workspaceId: wsId, kind: 'warn_only',
        target: 'src/ui/*', description: 'Double-check contrast ratios', title: 'UI contrast reminder',
      });
      assert.equal(rWarn.outcome, 'warn');

      // 7. bounded_loop (maxRetries=3)
      createRule(store, {
        scope: 'workspace', workspaceId: wsId, kind: 'bounded_loop',
        target: '*', requirement: '3', outcome: 'require_approval', title: 'Stop after 3 retries',
      });

      // Case A: Billing edit missing read, check, skill -> deny with 3 missing requirements
      const resBillingBlocked = evaluateRulesShadow({
        store, workspaceId: wsId, action: 'edit_impl', targetPaths: ['src/billing/refund.js'],
        facts: [], changedFilesCount: 1, retryCount: 0, activeSkills: [],
      });
      assert.equal(resBillingBlocked.verdict, 'deny');
      assert.equal(resBillingBlocked.missingRequirements.length, 3);
      const readTraceBlocked = resBillingBlocked.ruleTrace.find((t) => t.kind === 'require_read');
      assert.equal(readTraceBlocked.fired, true);
      assert.equal(readTraceBlocked.passed, false);
      assert.equal(readTraceBlocked.status, 'blocked');

      // Case B: Billing edit WITH doc.read, pf.verify.run, and dev-edit skill -> allow, every ruleTrace passed!
      const resBillingOk = evaluateRulesShadow({
        store, workspaceId: wsId, action: 'edit_impl', targetPaths: ['src/billing/refund.js'],
        facts: [
          { type: 'doc.read:docs/TDD.md@abc123', subject: 'docs/TDD.md', verdict: 'verified', proof: { kind: 'kernel-delivered' } },
          { type: 'pf.verify.run', subject: 'pf.verify.run', verdict: 'verified', payload: { check: 'pf.verify.run' }, proof: { kind: 'kernel-exec' } },
        ],
        changedFilesCount: 2, retryCount: 1, activeSkills: ['dev-edit'],
      });
      assert.equal(resBillingOk.verdict, 'allow');
      assert.equal(resBillingOk.missingRequirements.length, 0);
      for (const tr of resBillingOk.ruleTrace) {
        assert.equal(tr.fired, false);
        assert.equal(tr.passed, true);
        assert.equal(tr.status, 'passed');
      }

      // Case C: forbid_target on secrets/key.pem -> deny
      const resForbid = evaluateRulesShadow({
        store, workspaceId: wsId, action: 'edit', targetPaths: ['secrets/key.pem'],
      });
      assert.equal(resForbid.verdict, 'deny');
      assert.equal(resForbid.ruleTrace.find((t) => t.kind === 'forbid_target').fired, true);

      // Case D: require_approval triggered by changedFilesCount=5 > 3 -> require_approval
      const resApproval = evaluateRulesShadow({
        store, workspaceId: wsId, action: 'edit', targetPaths: ['src/core/app.mjs'], changedFilesCount: 5,
      });
      assert.equal(resApproval.verdict, 'require_approval');
      assert.equal(resApproval.ruleTrace.find((t) => t.kind === 'require_approval').status, 'require_approval');

      // Case E: warn_only on src/ui/button.js -> warn (not blocked!)
      const resWarn = evaluateRulesShadow({
        store, workspaceId: wsId, action: 'edit', targetPaths: ['src/ui/button.js'], changedFilesCount: 1,
      });
      assert.equal(resWarn.verdict, 'warn');
      assert.equal(resWarn.ruleTrace.find((t) => t.kind === 'warn_only').status, 'warn');

      // Case F: bounded_loop at retryCount=3 -> require_approval
      const resBounded = evaluateRulesShadow({
        store, workspaceId: wsId, action: 'edit', targetPaths: ['README.md'], retryCount: 3,
      });
      assert.equal(resBounded.verdict, 'require_approval');
      assert.equal(resBounded.ruleTrace.find((t) => t.kind === 'bounded_loop').fired, true);

      // matchesTargetPattern edge cases
      assert.equal(matchesTargetPattern('./src/billing/a.js', 'src/billing/*'), true);
      assert.equal(matchesTargetPattern('src/billing/sub/a.js', 'src/billing/'), true);
      assert.equal(matchesTargetPattern('src/other/a.js', 'src/billing/*'), false);

      // Delete rule cleanly
      assert.equal(deleteRule(store, rWarn.ruleId), true);
      assert.equal(listRules(store, { workspaceId: wsId }).some((r) => r.ruleId === rWarn.ruleId), false);
    } finally {
      closeStore(store, { checkpoint: false });
    }
  });

  test('W7-P2: Monotonic safety union property (120 randomized trials): downstream scope can tighten, NEVER weaken upstream deny', async () => {
    const rng = createPrng(SEED + 2);
    const outcomes = ['warn', 'require_approval', 'deny'];
    const rank = { warn: 1, require_approval: 2, deny: 3 };
    const kinds = ['require_read', 'require_check', 'require_skill', 'require_approval'];

    for (let i = 0; i < 120; i += 1) {
      const kind = rng.pick(kinds);
      const target = `src/mod_${i % 5}/*`;
      const requirement = `req_${i % 7}`;

      const gOutcome = rng.pick(outcomes);
      const tOutcome = rng.pick(outcomes);
      const wOutcome = rng.pick(outcomes);
      const rOutcome = rng.pick(outcomes);

      const frozenRules = [
        { ruleId: `g_${i}`, scope: 'global', origin: 'local', kind, target, requirement, outcome: gOutcome, enabled: true, title: 'Global' },
        { ruleId: `t_${i}`, scope: 'workspace', origin: 'team', kind, target, requirement, outcome: tOutcome, enabled: true, title: 'Team' },
        { ruleId: `w_${i}`, scope: 'workspace', origin: 'local', kind, target, requirement, outcome: wOutcome, enabled: true, title: 'Workspace' },
        { ruleId: `r_${i}`, scope: 'run', origin: 'local', kind, target, requirement, outcome: rOutcome, enabled: true, title: 'Run' },
      ];

      const effective = resolveEffectiveRules(null, { frozenSnapshot: { rules: frozenRules } });
      assert.equal(effective.length, 1);

      const maxRank = Math.max(rank[gOutcome], rank[tOutcome], rank[wOutcome], rank[rOutcome]);
      assert.equal(
        rank[effective[0].outcome],
        maxRank,
        `Trial ${i}: expected monotonic max outcome rank ${maxRank}, got ${effective[0].outcome}`
      );
      if (gOutcome === 'deny' || tOutcome === 'deny') {
        assert.equal(effective[0].outcome, 'deny', `Trial ${i}: upstream deny must NEVER be weakened`);
      }
    }
  });

  test('W7-P3: Explicit asset registry and draft proposal lifecycle (approve rule/asset/team_config & discard)', async () => {
    const pfHome = makeTempDir('pf-w7-prop-');
    const repoDir = makeTempDir('pf-w7-prop-repo-');
    const store = await openStore(pfHome);
    try {
      const ws = attachWorkspaceRoot(store, { rootRealpath: fs.realpathSync(repoDir), isGitRepo: false });
      const wsId = ws.workspaceId;

      // Register & delete explicit asset
      const ast = registerExplicitAsset(store, {
        kind: 'doc', scope: 'workspace', workspaceId: wsId,
        title: 'Design Spec', target: 'docs/TDD.md', metadata: { bytes: 1200 },
      });
      assert.equal(listExplicitAssets(store, { workspaceId: wsId }).length, 1);
      assert.equal(deleteExplicitAsset(store, ast.assetId), true);
      assert.equal(listExplicitAssets(store, { workspaceId: wsId }).length, 0);

      // Draft rule proposal -> approve -> materializes rule
      const pRule = createDraftProposal(store, {
        kind: 'rule', scope: 'workspace', workspaceId: wsId, title: 'Guard migrations',
        payload: { kind: 'require_approval', target: 'migrations/**', requirement: '1', outcome: 'require_approval' },
        sourceQuote: 'Always ask me before editing SQL migrations',
      });
      assert.equal(listDraftProposals(store, { status: 'draft', workspaceId: wsId }).length, 1);
      const approved = approveDraftProposal(store, pRule.proposalId, { scope: 'workspace' });
      assert.equal(approved.proposal.status, 'approved');
      assert.equal(approved.createdRules.length, 1);
      assert.equal(approved.createdRules[0].target, 'migrations/**');

      // Re-approving resolved proposal must reject with PF_E_PROPOSAL_RESOLVED
      assert.throws(() => approveDraftProposal(store, pRule.proposalId), (err) => err?.code === 'PF_E_PROPOSAL_RESOLVED');

      // Team config proposal -> approve -> materializes team-origin rules + assets
      const pTeam = createDraftProposal(store, {
        kind: 'team_config', scope: 'workspace', workspaceId: wsId, title: 'Import .project-forge.json',
        payload: {
          rules: [{ kind: 'forbid_target', target: '.env*', title: 'Team no .env edits' }],
          assets: [{ kind: 'script', title: 'unit-test', target: 'npm test' }],
        },
      });
      const teamOut = approveDraftProposal(store, pTeam.proposalId);
      assert.equal(teamOut.createdRules.length, 1);
      assert.equal(teamOut.createdRules[0].origin, 'team');
      assert.equal(teamOut.createdAssets.length, 1);

      // Discard proposal
      const pDiscard = createDraftProposal(store, {
        kind: 'asset', scope: 'workspace', workspaceId: wsId, title: 'Unused script',
        payload: { kind: 'script', target: 'echo noop' },
      });
      const discarded = discardDraftProposal(store, pDiscard.proposalId);
      assert.equal(discarded.status, 'discarded');
    } finally {
      closeStore(store, { checkpoint: false });
    }
  });
});
