// Standard v8 pack entry for @project-forge/pack-static-audit.
// Registers pack://static-audit/scc, pack://static-audit/hygiene, and pack://static-audit/staleness.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildImportGraph,
  evaluateArchRules,
  extractExportedSymbols,
  extractModuleSpecifiers,
  findTarjanSccs,
  runImportGraphScc,
  tokenizeSource,
} from './tarjan-scc.mjs';
import {
  DEFAULT_MAX_FILE_LINES,
  detectNativeLinters,
  extractComments,
  isForbiddenSecretFilename,
  runFallbackStructuralHygiene,
  runNativeFirstHygiene,
} from './hygiene.mjs';
import {
  computeFilesTreeHash,
  computeSymbolSignatureHash,
  runStalenessCheck,
  snapshotFeatureBaseline,
} from './staleness.mjs';

const PACK_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST_JSON = JSON.parse(fs.readFileSync(path.join(PACK_DIR, 'pf-pack.json'), 'utf8'));

export const packManifest = Object.freeze({
  ...MANIFEST_JSON,
  capabilityIds: Object.freeze([
    'pack://static-audit/scc',
    'pack://static-audit/hygiene',
    'pack://static-audit/staleness',
  ]),
});

export {
  buildImportGraph,
  computeFilesTreeHash,
  computeSymbolSignatureHash,
  DEFAULT_MAX_FILE_LINES,
  detectNativeLinters,
  evaluateArchRules,
  extractComments,
  extractExportedSymbols,
  extractModuleSpecifiers,
  findTarjanSccs,
  isForbiddenSecretFilename,
  runFallbackStructuralHygiene,
  runImportGraphScc,
  runNativeFirstHygiene,
  runStalenessCheck,
  snapshotFeatureBaseline,
  tokenizeSource,
};

function makeCapabilitySpecs() {
  const sccExec = async ({ workspaceRoot, input = {} }) => {
    const repoRoot = input.repoRoot || workspaceRoot;
    const result = await runImportGraphScc({
      repoRoot,
      entryGlobs: input.entryGlobs || [],
      archRules: input.archRules || [],
      files: input.files || null,
      headSha: input.headSha || 'uncommitted',
    });
    return {
      exitCode: result.ok ? 0 : 1,
      verdict: result.verdict,
      factType: 'pack.static_audit.scc_ok',
      proofKind: 'native-proof',
      payload: {
        sccCount: result.sccCount,
        cycles: result.cycles,
        boundaryViolations: result.boundaryViolations,
        nodeCount: result.nodeCount,
        edgeCount: result.edgeCount,
        proof: result.proof,
      },
      summary: result.ok ? '' : result.proof.humanComprehension.counterexampleSteps.join('; '),
    };
  };

  const hygieneExec = async ({ workspaceRoot, input = {} }) => {
    const repoRoot = input.repoRoot || workspaceRoot;
    const result = await runNativeFirstHygiene({
      repoRoot,
      changedFiles: input.changedFiles || null,
      detectedLinters: input.detectedLinters || null,
      sandboxExec: input.sandboxExec || null,
      maxFileLines: input.maxFileLines || DEFAULT_MAX_FILE_LINES,
      headSha: input.headSha || 'uncommitted',
    });
    return {
      exitCode: result.ok ? 0 : 1,
      verdict: result.verdict,
      factType: 'pack.static_audit.hygiene_ok',
      proofKind: 'native-proof',
      payload: {
        delegatedTool: result.delegatedTool,
        findings: result.findings,
        filesScanned: result.filesScanned,
        proof: result.proof,
      },
      summary: result.ok ? '' : result.findings.map((f) => f.message).join('; '),
    };
  };

  const stalenessExec = async ({ workspaceRoot, input = {} }) => {
    const repoRoot = input.repoRoot || workspaceRoot;
    const result = await runStalenessCheck({
      repoRoot,
      overlay: input.overlay || null,
      overlayPath: input.overlayPath || null,
      featureMap: input.featureMap || null,
      toolRegistry: input.toolRegistry || null,
      headTreeDigest: input.headTreeDigest || null,
      headSha: input.headSha || 'uncommitted',
    });
    return {
      exitCode: result.verdict === 'failed' ? 1 : 0,
      verdict: result.verdict,
      factType: 'pack.static_audit.staleness_ok',
      proofKind: 'native-proof',
      payload: {
        staleItems: result.staleItems,
        checkedCount: result.checkedCount,
        proof: result.proof,
      },
      summary: result.ok ? '' : result.staleItems.map((s) => `${s.id}: ${s.reason}`).join('; '),
    };
  };

  return [
    {
      id: 'pack://static-audit/scc',
      alias: 'pack.static_audit.scc',
      version: packManifest.version,
      effect: 'verify',
      emits: ['pack.static_audit.scc_ok'],
      execute: sccExec,
      metadata: { packId: packManifest.id },
    },
    {
      id: 'pack://static-audit/hygiene',
      alias: 'pack.static_audit.hygiene',
      version: packManifest.version,
      effect: 'verify',
      emits: ['pack.static_audit.hygiene_ok'],
      execute: hygieneExec,
      metadata: { packId: packManifest.id },
    },
    {
      id: 'pack://static-audit/staleness',
      alias: 'pack.static_audit.staleness',
      version: packManifest.version,
      effect: 'verify',
      emits: ['pack.static_audit.staleness_ok'],
      execute: stalenessExec,
      metadata: { packId: packManifest.id },
    },
  ];
}

export function registerPack(registry, opts = {}) {
  if (!registry || typeof registry.registerCapability !== 'function') {
    throw new Error('registerPack requires a valid CapabilityRegistry');
  }
  const specs = makeCapabilitySpecs();
  const registered = [];

  for (let i = 0; i < specs.length; i += 1) {
    const spec = specs[i];
    registry.registerCapability({
      id: spec.id,
      version: spec.version,
      effect: spec.effect,
      emits: spec.emits,
      execute: spec.execute,
      metadata: spec.metadata,
    });
    registered.push(spec.id);

    if (opts.registerAliases !== false && spec.alias) {
      registry.registerCapability({
        id: spec.alias,
        version: spec.version,
        effect: spec.effect,
        emits: spec.emits,
        execute: spec.execute,
        metadata: { ...spec.metadata, canonicalId: spec.id },
      });
    }
  }

  return {
    packId: packManifest.id,
    version: packManifest.version,
    registered,
  };
}

export default {
  packManifest,
  registerPack,
  runImportGraphScc,
  runNativeFirstHygiene,
  runStalenessCheck,
};
