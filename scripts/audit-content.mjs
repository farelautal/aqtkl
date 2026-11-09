#!/usr/bin/env node
/**
 * CLI entry point for the Markdown sanitization, link integrity, and
 * compliance review-queue audit.
 *
 * Usage: node scripts/audit-content.mjs [--dry-run] [--no-write] [--json]
 */

import { auditContent } from '../src/content/audit/index.mjs';
import { formatDiagnostics } from '../src/core/errors/index.mjs';
import { EXIT_CODES } from '../src/core/errors/index.mjs';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const noWrite = args.has('--no-write') || dryRun;
const json = args.has('--json');

try {
  const result = await auditContent({ dryRun, writeReports: !noWrite });
  if (json) {
    process.stdout.write(`${JSON.stringify({
      ok: result.ok,
      counts: result.counts,
      artifacts: result.artifacts,
      diagnostics: result.diagnostics,
    }, null, 2)}\n`);
  } else {
    const lines = [
      `Content audit: ${result.ok ? 'OK' : 'ISSUES FOUND'}`,
      `  articles:              ${result.counts.articles}`,
      `  sanitized articles:    ${result.counts.sanitizedArticles}`,
      `  sanitizer findings:    ${result.counts.sanitizerFindings}`,
      `  internal links:        ${result.counts.internalLinks} (broken: ${result.counts.brokenInternalLinks})`,
      `  outbound links:        ${result.counts.outboundLinks} (hosts: ${result.counts.uniqueHosts})`,
      `  unsafe links:          ${result.counts.unsafeLinks}`,
      `  held for review:       ${result.counts.queuedForReview} (publish allowed: ${result.counts.publishAllowed})`,
    ];
    if (noWrite) lines.push('  reports:               not written (dry-run / --no-write)');
    else lines.push(`  link report:           ${result.artifacts.linkReport}`, `  review queue:          ${result.artifacts.reviewQueue}`);
    process.stdout.write(`${lines.join('\n')}\n`);
  }
  process.exitCode = result.ok ? EXIT_CODES.OK : EXIT_CODES.VALIDATION;
} catch (err) {
  process.stderr.write(`${formatDiagnostics(err)}\n`);
  process.exitCode = err.exitCode ?? EXIT_CODES.VALIDATION;
}
