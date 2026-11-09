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

export async function auditContent({
  root = ROOT,
  rulesPath = join(ROOT, 'config', 'sanitizer-rules.json'),
  complianceRulesPath = join(ROOT, 'config', 'compliance-rules.json'),
  linkReportPath = join(root, LINK_REPORT_PATH),
  reviewQueuePath = join(root, REVIEW_QUEUE_PATH),
  generatedOn = null,
  dryRun = false,
  writeReports = true,
} = {}) {
  const [config, manifest, sanitizerRules, complianceRules] = await Promise.all([
    loadConfig(root),
    loadManifest(root, undefined),
    loadSanitizerRules(rulesPath),
    loadComplianceRules(complianceRulesPath),
  ]);
  const slugs = manifest.entries.map((entry) => entry.slug);
  const knownFiles = manifest.entries.map((entry) => entry.destinationPath);
  const articles = [];
  const sanitization = [];
  const linkResults = [];
  const diagnostics = [];

  for (const entry of manifest.entries) {
    const filePath = join(root, entry.destinationPath);
    let raw;
    try {
      raw = await readFile(filePath, 'utf8');
    } catch (err) {
      throw new ContentAuditError('ARTICLE_READ_FAILED', `Cannot read ${entry.destinationPath}: ${err.message}`, {
        details: { path: entry.destinationPath, cause: err.code },
      });
    }
    const clean = sanitizeMarkdown(raw, { rules: sanitizerRules, source: entry.destinationPath });
    const headings = extractHeadings(clean.sanitized);
    const links = checkLinks(clean.sanitized, {
      source: entry.destinationPath,
      knownSlugs: slugs,
      headings,
      knownFiles,
    });
    sanitization.push({
      source: entry.destinationPath,
      changed: clean.changed,
      counts: clean.counts,
      diagnostics: clean.diagnostics,
    });
    linkResults.push(links);
    diagnostics.push(...clean.diagnostics, ...links.diagnostics);
    articles.push({
      path: entry.destinationPath,
      slug: entry.slug,
      title: basename(entry.destinationPath, '.md'),
      body: clean.sanitized,
    });
  }

  const linkReport = makeLinkReport(linkResults, { generatedOn });
  const reviewQueue = buildReviewQueue(articles, { rules: complianceRules, generatedOn });
  diagnostics.push(...reviewQueue.diagnostics);

  const sanitizedCount = sanitization.filter((item) => item.changed).length;
  const counts = {
    articles: articles.length,
    sanitizedArticles: sanitizedCount,
    sanitizerFindings: sanitization.reduce((sum, item) => sum + Object.values(item.counts).reduce((a, b) => a + b, 0), 0),
    internalLinks: linkReport.counts.internalLinks,
    brokenInternalLinks: linkReport.counts.brokenInternalLinks,
    outboundLinks: linkReport.counts.outboundLinks,
    unsafeLinks: linkReport.counts.unsafeLinks,
    uniqueHosts: linkReport.counts.uniqueHosts,
    queuedForReview: reviewQueue.counts.queued,
    publishAllowed: reviewQueue.counts.publishAllowed,
  };

  if (writeReports && !dryRun) {
    await Promise.all([
      writeLinkReport(linkReport, linkReportPath).catch(async (err) => {
        await mkdir(join(linkReportPath, '..'), { recursive: true });
        throw new ContentAuditError('REPORT_WRITE_FAILED', `Cannot write ${linkReportPath}: ${err.message}`);
      }),
      writeReviewQueue(reviewQueue, reviewQueuePath).catch(async () => {
        await mkdir(join(reviewQueuePath, '..'), { recursive: true });
        throw new ContentAuditError('REPORT_WRITE_FAILED', `Cannot write ${reviewQueuePath}`);
      }),
    ]);
  }

  return {
    ok: linkReport.counts.brokenInternalLinks === 0 && linkReport.counts.unsafeLinks === 0,
    generatedOn,
    dryRun,
    configPath: config.configPath,
    artifacts: {
      linkReport: linkReportPath,
      reviewQueue: reviewQueuePath,
    },
    counts,
    sanitization,
    linkReport,
    reviewQueue,
    diagnostics,
  };
}
