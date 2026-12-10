// Core 30-line proof.json contract validator: rejects fake-green results,
// deleted artifacts, invalid soundness witnesses, and missing comprehension fields. Zero regex.

export const PROOF_SCHEMA_VERSION = 1;

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function isLowerHex64(v) {
  if (typeof v !== 'string' || v.length !== 64) return false;
  for (let i = 0; i < 64; i += 1) {
    const c = v.charCodeAt(i);
    if (!((c >= 48 && c <= 57) || (c >= 97 && c <= 102))) return false;
  }
  return true;
}

export function validateProofBundle(proof, ctx = {}) {
  const errors = [];
  if (!isPlainObject(proof)) {
    return { ok: false, errors: ['proof must be a plain object'] };
  }

  if (Object.hasOwn(proof, 'schemaVersion')) {
    if (proof.schemaVersion !== PROOF_SCHEMA_VERSION) {
      errors.push(`schemaVersion must equal ${PROOF_SCHEMA_VERSION}`);
    }
  } else if (ctx.requireSchemaVersion === true) {
    errors.push('schemaVersion is required');
  }

  if (!Object.hasOwn(proof, 'headSha') || !isNonEmptyString(proof.headSha)) {
    errors.push('headSha must be a non-empty string');
  } else if (isNonEmptyString(ctx.expectedHeadSha) && proof.headSha !== ctx.expectedHeadSha) {
    errors.push(`headSha mismatch: expected ${ctx.expectedHeadSha}, got ${proof.headSha}`);
  }

  if (!Object.hasOwn(proof, 'doctor') || !isPlainObject(proof.doctor) || proof.doctor.exitCode !== 0) {
    errors.push('doctor.exitCode must be 0');
  }

  if (!Object.hasOwn(proof, 'checks') || !Array.isArray(proof.checks) || proof.checks.length === 0) {
    errors.push('checks must be a non-empty array');
  } else {
    for (let i = 0; i < proof.checks.length; i += 1) {
      const c = proof.checks[i];
      if (!isPlainObject(c) || c.exitCode !== 0) {
        errors.push(`checks[${i}].exitCode must be 0`);
      }
    }
  }

  if (!Object.hasOwn(proof, 'secondViewConfirmed') || proof.secondViewConfirmed !== true) {
    errors.push('secondViewConfirmed must be true (second-view persistence readback required)');
  }

  if (!Object.hasOwn(proof, 'artifactsSurvived') || proof.artifactsSurvived !== true) {
    errors.push('artifactsSurvived must be true');
  }

  if (Object.hasOwn(proof, 'artifactRefs') && proof.artifactRefs !== undefined) {
    if (!Array.isArray(proof.artifactRefs)) {
      errors.push('artifactRefs must be an array');
    } else {
      for (let i = 0; i < proof.artifactRefs.length; i += 1) {
        const ref = proof.artifactRefs[i];
        if (!isNonEmptyString(ref)) {
          errors.push(`artifactRefs[${i}] must be a non-empty string`);
        } else if (typeof ctx.blobExistsFn === 'function' && !ctx.blobExistsFn(ref)) {
          errors.push(`artifactRefs[${i}] blob missing: ${ref}`);
        }
      }
    }
  } else if (ctx.requireArtifactRefs === true) {
    errors.push('artifactRefs must be provided');
  }

  const hasSoundness = Object.hasOwn(proof, 'soundness') && proof.soundness !== undefined && proof.soundness !== null;
  if (ctx.requireSoundness === true || ctx.requireCanItFail === true || hasSoundness) {
    if (!isPlainObject(proof.soundness)) {
      errors.push('soundness must be a plain object');
    } else {
      const s = proof.soundness;
      if (!Object.hasOwn(s, 'axiomsAllowedOnly') || s.axiomsAllowedOnly !== true) {
        errors.push('soundness.axiomsAllowedOnly must be true');
      }
      if (!Object.hasOwn(s, 'specSignatureSha256') || !isLowerHex64(s.specSignatureSha256)) {
        errors.push('soundness.specSignatureSha256 must be a 64-character lowercase hex SHA-256');
      }
      const w = Object.hasOwn(s, 'canItFailWitness') ? s.canItFailWitness : null;
      if (!isPlainObject(w)) {
        errors.push('soundness.canItFailWitness must be a plain object');
      } else {
        const hasVerifiedFlag = Object.hasOwn(w, 'verified');
        const hasExitCodes = Object.hasOwn(w, 'failExitCode') || Object.hasOwn(w, 'restoredExitCode');
        if (ctx.requireCanItFail === true && w.verified !== true) {
          errors.push('soundness.canItFailWitness.verified must be true');
        } else if (hasVerifiedFlag && w.verified !== true) {
          errors.push('soundness.canItFailWitness.verified must be true');
        }
        if (hasExitCodes) {
          if (typeof w.failExitCode !== 'number' || !Number.isInteger(w.failExitCode) || w.failExitCode === 0) {
            errors.push('soundness.canItFailWitness.failExitCode must be a non-zero integer');
          }
          if (w.restoredExitCode !== 0) {
            errors.push('soundness.canItFailWitness.restoredExitCode must be 0');
          }
        }
        if (!hasVerifiedFlag && !hasExitCodes) {
          errors.push('soundness.canItFailWitness must include verified=true or fail/restored exit codes');
        }
      }
    }
  }

  const hasComp = Object.hasOwn(proof, 'humanComprehension') && proof.humanComprehension !== undefined && proof.humanComprehension !== null;
  if (ctx.requireHumanComprehension === true || hasSoundness || hasComp) {
    if (!isPlainObject(proof.humanComprehension)) {
      errors.push('humanComprehension must be a plain object');
    } else {
      const h = proof.humanComprehension;
      if (!Object.hasOwn(h, 'propertyPlain') || !isNonEmptyString(h.propertyPlain)) {
        errors.push('humanComprehension.propertyPlain must be a non-empty string');
      }
      if (!Object.hasOwn(h, 'harmIfBroken') || !isNonEmptyString(h.harmIfBroken)) {
        errors.push('humanComprehension.harmIfBroken must be a non-empty string');
      }
      if (!Object.hasOwn(h, 'scopeAndBounds') || !isNonEmptyString(h.scopeAndBounds)) {
        errors.push('humanComprehension.scopeAndBounds must be a non-empty string');
      }
      if (!Object.hasOwn(h, 'counterexampleSteps') || !Array.isArray(h.counterexampleSteps)) {
        errors.push('humanComprehension.counterexampleSteps must be an array');
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

export function assertValidProofBundle(proof, ctx = {}) {
  const res = validateProofBundle(proof, ctx);
  if (!res.ok) {
    const err = new Error(`Invalid proof bundle: ${res.errors.join('; ')}`);
    err.code = 'PF_E_INVALID_PROOF_BUNDLE';
    err.errors = res.errors;
    throw err;
  }
  return proof;
}
