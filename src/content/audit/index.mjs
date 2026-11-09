/**
 * Markdown sanitization + link integrity + compliance audit pipeline.
 *
 * Runs sanitization in memory, validates internal references, reports outbound
 * hosts, and evaluates compliance flags. Never modifies article files; emits
 * data/link-report.json and data/review-queue.json as structured artifacts.
 */

import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { loadConfig, loadManifest, ROOT } from '../../../scripts/layout-core.mjs';
import { loadSanitizerRules, sanitizeMarkdown } from '../sanitizer/index.mjs';
import { checkLinks, extractHeadings, makeLinkReport, writeLinkReport, LINK_REPORT_PATH } from '../link-checker/index.mjs';
import { buildReviewQueue, loadComplianceRules, writeReviewQueue, REVIEW_QUEUE_PATH } from '../compliance-flags/index.mjs';
import { PipelineError, makeDiagnostic } from '../../core/errors/index.mjs';

export class ContentAuditError extends PipelineError {
  constructor(code, message, options = {}) {
    super(code, message, options);
  }
}

