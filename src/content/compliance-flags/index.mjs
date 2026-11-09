/**
 * Compliance flagging for regulated gambling / lottery content and
 * download / invitation-code calls to action.
 *
 * Matching articles are placed in a review queue rather than silently published.
 * This module only classifies and reports; it never deletes or rewrites articles.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT, sha256 } from '../../../scripts/layout-core.mjs';
import { PipelineError, makeDiagnostic } from '../../core/errors/index.mjs';

export const COMPLIANCE_RULES_PATH = 'config/compliance-rules.json';
export const REVIEW_QUEUE_PATH = 'data/review-queue.json';

export class ComplianceError extends PipelineError {
  constructor(code, message, options = {}) {
    super(code, message, options);
  }
}

export async function loadComplianceRules(rulesPath = join(ROOT, COMPLIANCE_RULES_PATH)) {
  let parsed;
  try {
    parsed = JSON.parse(await readFile(rulesPath, 'utf8'));
  } catch (err) {
    throw new ComplianceError('COMPLIANCE_RULES_READ_FAILED', `Cannot load compliance rules: ${err.message}`, {
      details: { path: rulesPath },
    });
  }
  return validateComplianceRules(parsed);
}

