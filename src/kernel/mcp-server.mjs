// Static 5-tool MCP protocol layer: byte-frozen tool definitions, dual-channel
// success mirroring (omitting structuredContent on isError), and facade exports.

import { isPlainObj, parseJson, toPosix } from './primitives.mjs';
import { appendRunEvent, canonicalJson, normalizeRow, withImmediateTx } from './store.mjs';
import { emitFact, isFactSatisfyingInvariant, listRunFacts, readBlobSlice } from './facts.mjs';
import { getAllowedScopeModesForLane, projectCapabilityLease } from './graph.mjs';
import { validateProposal } from './policy.mjs';
import { createDraftProposal, evaluateRules } from './rules.mjs';
import {
  collectRequiredReadDocs,
  collectRequiredSkills,
  DEFAULT_INLINE_BUDGET,
  enforceOrientSizeLimit,
  fenceOrientUntrustedData,
  formatSkillInlineOrSpill,
  loadStepGuideText,
  preparePushedDocs,
  preparePushedSkills,
  spillDocToStub,
} from './doc-delivery.mjs';
import {
  buildCurrentEpoch,
  deriveEnforcementGrade,
  derivePostHookOnline,
  executeCapabilityRun,
  findOrCreateRun,
  getEffectiveSnapshotRules,
  planShortestPath,
  resolveEffectiveRoot,
  specForRun,
  toolError,
  toolOk,
} from './run-engine.mjs';
import { createBrokerRpcHandlers as buildBrokerRpcHandlers } from './broker-rpc.mjs';

export {
  deriveEnforcementGrade,
  derivePostHookOnline,
  fenceOrientUntrustedData,
  formatSkillInlineOrSpill,
  planShortestPath,
};

export const SERVER_INSTRUCTIONS =
  'Before editing or executing tasks, call pf_orient to fetch your run ticket, active step guide, and capability lease. Stay strictly inside minimal change boundaries and active node permissions. Run registered capabilities via pf_run to produce verifiable facts. When blocked or failing, call pf_plan to inspect the shortest compliant path; never bypass gates. Use pf_propose only for typed escalations, waivers, or draft registrations, and pf_artifact to page spilled blobs.';

function deepFreeze(obj) {
  if (obj && typeof obj === 'object') {
    Object.freeze(obj);
    for (const key of Object.keys(obj)) deepFreeze(obj[key]);
  }
  return obj;
}

export const STATIC_TOOLS = deepFreeze([
  {
    name: 'pf_orient',
    description: 'Fetch run ticket, active step guide, capability lease, valid/missing facts, and loop warnings.',
    inputSchema: {
      type: 'object',
      properties: {
        workspacePath: { type: 'string' },
        runId: { type: 'string' },
        sessionKey: { type: 'string' },
        role: { type: 'string', enum: ['coordinator', 'implementer', 'reviewer', 'solo'] },
        workflowId: { type: 'string' },
        lane: { type: 'string', enum: ['draft', 'integrate'] },
        forceNewRun: { type: 'boolean' },
        activeSkills: { type: 'array', items: { type: 'string' } },
        targetPaths: { type: 'array', items: { type: 'string' } },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'pf_run',
    description: 'Execute a registered capability under call-time CapabilityLease enforcement and emit a verifiable fact.',
    inputSchema: {
      type: 'object',
      properties: {
        runId: { type: 'string' },
        capabilityId: { type: 'string' },
        nodeId: { type: 'string' },
        role: { type: 'string', enum: ['coordinator', 'implementer', 'reviewer', 'solo'] },
        input: { type: 'object' },
        hypothesis: { type: 'string' },
      },
      required: ['runId', 'capabilityId'],
      additionalProperties: false,
    },
  },
  {
    name: 'pf_plan',
    description: 'Read-only backward search from target node to compute shortest compliant fact path and blockers.',
    inputSchema: {
      type: 'object',
      properties: { runId: { type: 'string' }, targetNodeId: { type: 'string' } },
      required: ['runId'],
      additionalProperties: false,
    },
  },
  {
    name: 'pf_propose',
    description: 'Submit a typed workflow proposal (insert_before, escalate_risk, split_run, waiver, abort_run, or propose_registration).',
    inputSchema: {
      type: 'object',
      properties: {
        runId: { type: 'string' },
        action: { type: 'string', enum: ['insert_before', 'escalate_risk', 'split_run', 'waiver', 'propose_registration', 'abort_run'] },
        targetNodeId: { type: 'string' },
        nodeId: { type: 'string' },
        capabilityId: { type: 'string' },
        riskTier: { type: 'string', enum: ['standard', 'high'] },
        paths: { type: 'array', items: { type: 'string' } },
        invariantId: { type: 'string' },
        scopeDigest: { type: 'string' },
        reason: { type: 'string' },
        proposalKind: { type: 'string', enum: ['rule', 'asset', 'team_config'] },
        scope: { type: 'string', enum: ['global', 'workspace', 'run'] },
        title: { type: 'string' },
        description: { type: 'string' },
        sourceQuote: { type: 'string' },
        payload: { type: 'object' },
      },
      required: ['runId', 'action', 'reason'],
      additionalProperties: false,
    },
  },
  {
    name: 'pf_artifact',
    description: 'Page or literally search a content-addressed spilled artifact blob.',
    inputSchema: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        runId: { type: 'string' },
        artifactRef: { type: 'string' },
        mode: { type: 'string', enum: ['head', 'tail', 'search'] },
        offset: { type: 'integer' },
        limit: { type: 'integer' },
        query: { type: 'string' },
      },
      required: ['artifactRef', 'mode'],
      additionalProperties: false,
    },
  },
]);

export function createMcpHandler(ctx) {
  const { store, pfHome, registry } = ctx;

  async function handleOrient(args = {}, meta = {}) {
    const found = findOrCreateRun(store, args, meta, ctx);
    if (found.error) return toolError(...found.error);
    const { run } = found;
    const spec = specForRun(ctx, run);
    const facts = listRunFacts(store, run.run_id);
    const wsRoot = resolveEffectiveRoot(store, run);
    const currentEpoch = await buildCurrentEpoch(store, run, registry, wsRoot);
    const postHookOnline = derivePostHookOnline(run);
    const enforcementGrade = deriveEnforcementGrade(run);
    const lease = projectCapabilityLease({
      run, spec, facts, role: args.role || 'solo',
      hostCapabilities: { hasPostToolHook: postHookOnline }, currentEpoch,
    });
    const stepGuide = formatSkillInlineOrSpill(pfHome, run.workspace_id, loadStepGuideText(ctx, spec, lease.activeNodeIds));
    const allowedScopes = getAllowedScopeModesForLane(run.lane);
    const editCounts = parseJson(run.edit_counts_json, {});
    const loopedFiles = Object.keys(editCounts).filter((k) => Number(editCounts[k]) >= 4);
    const parallelRow = normalizeRow(
      store.db.prepare('SELECT COUNT(*) AS cnt FROM runs WHERE workspace_id = ? AND status IN (?, ?)').get(run.workspace_id, 'active', 'awaiting_human')
    );
    const parallelRunsCount = parallelRow ? Number(parallelRow.cnt) : 1;

    const { frozenSnap, rules: effRules } = getEffectiveSnapshotRules(store, run);
    const spilledRegistry = isPlainObj(frozenSnap.spilledDocs) ? { ...frozenSnap.spilledDocs } : {};
    const spilledSkillRegistry = isPlainObj(frozenSnap.spilledSkills) ? { ...frozenSnap.spilledSkills } : {};
    const targetPaths = Array.isArray(args.targetPaths) ? args.targetPaths : [];
    const evalOrientRules = (factArr) => evaluateRules({
      store, workspaceId: run.workspace_id, runId: run.run_id, action: 'orient',
      targetPaths, facts: factArr, changedFilesCount: Object.keys(editCounts).length,
      activeSkills: [], enforcementGrade, frozenSnapshot: frozenSnap,
    });
    const computeFactsView = (factArr) => {
      const valid = factArr.filter((f) => isFactSatisfyingInvariant(f, { factType: f.type, allowedScopeModes: allowedScopes }, currentEpoch))
        .map((f) => ({ factId: f.factId, type: f.type, verdict: f.verdict }));
      const validTypes = new Set(valid.map((f) => f.type));
      return { validFacts: valid, missingFacts: lease.requiredFacts.filter((r) => !validTypes.has(r.fact)).map((r) => r.fact) };
    };
    const initialEval = evalOrientRules(facts);
    const initialView = computeFactsView(facts);
    const rawPushedDocs = collectRequiredReadDocs(effRules, wsRoot);
    const skillBundle = collectRequiredSkills({
      store, pfHome, wsRoot, workspaceId: run.workspace_id, spec, lease, effRules, activeSkillsHint: args.activeSkills,
    });
    const payload = {
      workspaceId: run.workspace_id, runId: run.run_id, workflowId: run.workflow_id, sessionKey: run.session_key ?? null,
      lane: run.lane, isolationMode: run.isolation_mode, riskTier: run.risk_tier,
      postHookOnline, enforcementGrade, parallelRunsCount,
      activeNodeIds: lease.activeNodeIds, stepGuide, lease,
      validFacts: initialView.validFacts, missingFacts: initialView.missingFacts,
      ruleWarnings: initialEval.warnings, missingRuleRequirements: initialEval.missingRequirements,
      deadEnds: parseJson(run.dead_ends_json, []),
      workerRules: [
        'Stay inside lease.writableGlobs and activeNodeIds.',
        'Never bypass verification gates; use pf_run for registered checks.',
        'Call pf_plan if blocked or unsure of next required fact.',
      ],
      nextSteps: lease.activeNodeIds.length > 0 ? [`Execute active node "${lease.activeNodeIds[0]}" via pf_run`] : ['All active workflow nodes satisfied.'],
    };
    if (parallelRunsCount > 1) {
      payload.parallelRunsWarning = `Detected ${parallelRunsCount} concurrent active runs in this workspace; stay inside your assigned session/runId.`;
    }
    if (loopedFiles.length > 0) payload.loopWarning = `Repeated edits without new verified fact on: ${loopedFiles.join(', ')}`;
    if (rawPushedDocs.length > 0) {
      payload.pushedDocs = preparePushedDocs(pfHome, run.workspace_id, rawPushedDocs, spilledRegistry, DEFAULT_INLINE_BUDGET);
    }
    if (skillBundle.resolved.length > 0) {
      payload.pushedSkills = preparePushedSkills(pfHome, run.workspace_id, skillBundle.resolved, spilledSkillRegistry, DEFAULT_INLINE_BUDGET);
    }
    if (typeof ctx.resolveUntrustedDocs === 'function') {
      const docs = await ctx.resolveUntrustedDocs(run, lease);
      if (Array.isArray(docs) && docs.length > 0) {
        payload.fencedDocs = docs.map((d) => {
          const content = String(d?.content ?? '');
          const docPath = toPosix(d?.sourceRef || d?.label || 'doc.md');
          if (Buffer.byteLength(content, 'utf8') > DEFAULT_INLINE_BUDGET) {
            return spillDocToStub(pfHome, run.workspace_id, docPath, content, spilledRegistry);
          }
          return fenceOrientUntrustedData(d?.label, content, d?.sourceRef);
        });
      }
    }

    const finalPayload = enforceOrientSizeLimit(payload, pfHome, run.workspace_id, spilledRegistry, spilledSkillRegistry);
    const inlineDocs = (Array.isArray(finalPayload.pushedDocs) ? finalPayload.pushedDocs : []).filter(
      (d) => d && d.deliveryStatus === 'inline_delivered' && d.docPath && d.sha256
    );
    const inlineSkills = (Array.isArray(finalPayload.pushedSkills) ? finalPayload.pushedSkills : []).filter(
      (s) => s && s.deliveryStatus === 'inline_delivered' && s.skillId && s.sha256
    );
    const filesRead = parseJson(run.files_read_json, []);
    let emittedInline = false;
    const emitInline = (subject, type, capId, pl) => {
      if (facts.some((f) => f && f.verdict === 'verified' && f.type === type)) return;
      facts.push(emitFact(store, pfHome, { workspaceId: run.workspace_id, runId: run.run_id, subject, type, verdict: 'verified', lane: run.lane, isolationMode: run.isolation_mode, scopeMode: currentEpoch.scopeMode, epoch: currentEpoch, payload: pl, proof: { kind: 'inline-push', capabilityId: capId, actor: args.role || 'solo' } }));
      emittedInline = true;
    };
    for (const doc of inlineDocs) { emitInline(doc.docPath, `doc.read:${doc.docPath}@${doc.sha256}`, 'pf.doc.inline_push', { docPath: doc.docPath, sha256: doc.sha256, inlinePush: true }); if (!filesRead.includes(doc.docPath)) filesRead.push(doc.docPath); }
    for (const sk of inlineSkills) emitInline(sk.skillId, `skill.loaded:${sk.skillId}@${sk.sha256}`, 'pf.skill.inline_push', { skillId: sk.skillId, sha256: sk.sha256, source: sk.source, inlinePush: true });
    if (emittedInline) {
      const postEval = evalOrientRules(facts), postView = computeFactsView(facts);
      finalPayload.validFacts = postView.validFacts.slice(-16);
      finalPayload.missingFacts = postView.missingFacts;
      finalPayload.ruleWarnings = postEval.warnings;
      finalPayload.missingRuleRequirements = postEval.missingRequirements;
      if (Buffer.byteLength(JSON.stringify(finalPayload), 'utf8') > 8192) finalPayload.validFacts = postView.validFacts.slice(-6);
    }
    if (Object.keys(spilledRegistry).length > 0 || Object.keys(spilledSkillRegistry).length > 0 || inlineDocs.length > 0 || inlineSkills.length > 0) {
      const nextSnap = { ...frozenSnap, spilledDocs: spilledRegistry, spilledSkills: spilledSkillRegistry };
      withImmediateTx(store, () => {
        store.db.prepare('UPDATE runs SET frozen_snapshot_json = ?, files_read_json = ?, updated_at = ? WHERE run_id = ?')
          .run(canonicalJson(nextSnap), canonicalJson(filesRead), new Date().toISOString(), run.run_id);
      });
    }
    return toolOk(finalPayload);
  }

  async function handlePlan(args = {}) {
    const found = findOrCreateRun(store, { runId: args.runId });
    if (found.error) return toolError(...found.error);
    const { run } = found;
    const spec = specForRun(ctx, run);
    const currentEpoch = await buildCurrentEpoch(store, run, registry, resolveEffectiveRoot(store, run));
    const allowedScopes = getAllowedScopeModesForLane(run.lane);
    const satisfied = new Set(
      listRunFacts(store, run.run_id)
        .filter((f) => isFactSatisfyingInvariant(f, { factType: f.type, allowedScopeModes: allowedScopes }, currentEpoch))
        .map((f) => f.type)
    );
    return toolOk(planShortestPath(spec, registry, satisfied, args.targetNodeId));
  }

  async function handlePropose(args = {}) {
    const found = findOrCreateRun(store, { runId: args.runId });
    if (found.error) return toolError(...found.error);
    const { run } = found;
    if (args.action === 'propose_registration') {
      try {
        const prop = createDraftProposal(store, {
          kind: args.proposalKind || 'rule', scope: args.scope || 'workspace',
          workspaceId: run.workspace_id, runId: run.run_id,
          title: args.title || args.reason || 'Draft registration', description: args.description || args.reason || '',
          payload: isPlainObj(args.payload) ? args.payload : {}, sourceQuote: args.sourceQuote || args.reason || '',
        });
        appendRunEvent(store, run.run_id, 'draft_proposal_created', { proposalId: prop.proposalId, kind: prop.kind, title: prop.title });
        return toolOk({ accepted: true, status: 'draft', proposal: prop, message: 'Draft proposal queued for human approval.' });
      } catch (err) {
        return toolError(err?.code || 'PF_E_INVALID_PROPOSAL', err instanceof Error ? err.message : String(err), 'Provide valid registration proposal fields.');
      }
    }
    const decision = validateProposal(store, run, specForRun(ctx, run), args, registry);
    if (!decision.accepted && !decision.interrupt) {
      return toolError(decision.code || 'PF_E_PROPOSAL_REJECTED', decision.reason || 'Proposal rejected', 'Adjust proposal to comply with workflow invariants.');
    }
    return toolOk(decision);
  }

  async function handleArtifact(args = {}) {
    let workspaceId = args.workspaceId;
    let runRow = null;
    if (args.runId) {
      runRow = normalizeRow(store.db.prepare('SELECT * FROM runs WHERE run_id = ?').get(args.runId));
      if (!runRow) return toolError('PF_E_RUN_NOT_FOUND', `Run not found: ${args.runId}`, 'Provide a valid workspaceId or runId.');
      if (!workspaceId) workspaceId = runRow.workspace_id;
    }
    if (!workspaceId) return toolError('PF_E_WORKSPACE_REQUIRED', 'pf_artifact requires either workspaceId or runId', 'Pass workspaceId or runId.');
    try {
      const slice = readBlobSlice(pfHome, workspaceId, args.artifactRef, { mode: args.mode, offset: args.offset, limit: args.limit, query: args.query });
      let readReceipt = null, skillReceipt = null;
      if (runRow) {
        const frozenSnap = parseJson(runRow.frozen_snapshot_json, {});
        const spilledMeta = frozenSnap.spilledDocs?.[args.artifactRef] || null;
        const spilledSkillMeta = frozenSnap.spilledSkills?.[args.artifactRef] || null;
        if (spilledMeta?.docPath || spilledSkillMeta?.skillId) {
          const currentEpoch = await buildCurrentEpoch(store, runRow, registry, resolveEffectiveRoot(store, runRow));
          const emitReceipt = (type, subject, payload) => emitFact(store, pfHome, {
            workspaceId: runRow.workspace_id, runId: runRow.run_id, type, subject, verdict: 'verified',
            lane: runRow.lane, isolationMode: runRow.isolation_mode, scopeMode: currentEpoch.scopeMode, epoch: currentEpoch,
            payload: { ...payload, artifactRef: args.artifactRef }, artifacts: [args.artifactRef],
            proof: { kind: 'kernel-exec', tier: 'kernel-exec', capabilityId: 'pf_artifact', exitCode: 0, artifactRef: args.artifactRef },
          });
          if (spilledMeta?.docPath) {
            const docSha = spilledMeta.sha256 || args.artifactRef, factType = `doc.read:${spilledMeta.docPath}@${docSha}`;
            const emitted = emitReceipt(factType, spilledMeta.docPath, { docPath: spilledMeta.docPath, sha256: docSha });
            withImmediateTx(store, () => {
              const filesRead = parseJson(runRow.files_read_json, []);
              if (!filesRead.includes(spilledMeta.docPath)) filesRead.push(spilledMeta.docPath);
              store.db.prepare('UPDATE runs SET files_read_json = ?, updated_at = ? WHERE run_id = ?').run(canonicalJson(filesRead), new Date().toISOString(), runRow.run_id);
              appendRunEvent(store, runRow.run_id, 'doc_read_receipt', { docPath: spilledMeta.docPath, sha256: docSha, factId: emitted.factId });
            });
            readReceipt = { factId: emitted.factId, type: factType, docPath: spilledMeta.docPath, sha256: docSha, tier: 'kernel-exec' };
          }
          if (spilledSkillMeta?.skillId) {
            const skillSha = spilledSkillMeta.sha256 || args.artifactRef, factType = `skill.loaded:${spilledSkillMeta.skillId}@${skillSha}`;
            const emitted = emitReceipt(factType, spilledSkillMeta.skillId, { skillId: spilledSkillMeta.skillId, sha256: skillSha, source: spilledSkillMeta.source || 'spilled' });
            appendRunEvent(store, runRow.run_id, 'skill_loaded_receipt', { skillId: spilledSkillMeta.skillId, sha256: skillSha, factId: emitted.factId });
            skillReceipt = { factId: emitted.factId, type: factType, skillId: spilledSkillMeta.skillId, sha256: skillSha, tier: 'kernel-exec' };
          }
        }
      }
      const out = { artifactRef: args.artifactRef, mode: args.mode, ...slice };
      if (readReceipt) out.readReceipt = readReceipt;
      if (skillReceipt) out.skillReceipt = skillReceipt;
      return toolOk(out);
    } catch (err) {
      return toolError(err?.code || 'PF_E_ARTIFACT', err instanceof Error ? err.message : String(err), 'Verify artifactRef and workspaceId.');
    }
  }

  return async function handleMcpRequest(jsonRpcReq) {
    if (!isPlainObj(jsonRpcReq)) return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
    const id = Object.hasOwn(jsonRpcReq, 'id') ? jsonRpcReq.id : undefined;
    const method = jsonRpcReq?.method;
    const params = jsonRpcReq?.params || {};
    const pfMeta = isPlainObj(jsonRpcReq._pfMeta) ? jsonRpcReq._pfMeta : {};
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0', id,
        result: {
          protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : '2025-03-26',
          capabilities: { tools: {} }, serverInfo: { name: 'project-forge', version: '8.0.0-alpha.1' }, instructions: SERVER_INSTRUCTIONS,
        },
      };
    }
    if (method === 'notifications/initialized') return null;
    if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
    if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: STATIC_TOOLS } };
    if (method === 'tools/call') {
      const name = params?.name;
      const args = isPlainObj(params?.arguments) ? params.arguments : {};
      let result;
      if (name === 'pf_orient') result = await handleOrient(args, pfMeta);
      else if (name === 'pf_run') result = await executeCapabilityRun(ctx, args);
      else if (name === 'pf_plan') result = await handlePlan(args);
      else if (name === 'pf_propose') result = await handlePropose(args);
      else if (name === 'pf_artifact') result = await handleArtifact(args);
      else result = toolError('PF_E_UNKNOWN_TOOL', `Unknown static MCP tool: ${String(name)}`, 'Use one of the 5 static tools from tools/list.');
      return { jsonrpc: '2.0', id, result };
    }
    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unsupported MCP method: ${String(method)}` } };
  };
}

export function createBrokerRpcHandlers(ctx) {
  return buildBrokerRpcHandlers({ ...ctx, mcpHandler: createMcpHandler(ctx) });
}
