#!/usr/bin/env node
/**
 * CLI for deterministic catalog generation and incremental indexing.
 *
 * Usage:
 *   node scripts/build-index/index.mjs [--full] [--force] [--dry-run] [--verify] [--root <dir>] [--json] [--generated-on <YYYY-MM-DD>]
 */

import { join, resolve } from 'node:path';
import { EXIT_CODES, formatDiagnostics, toPipelineError } from '../../core/errors/index.mjs';
import { ROOT } from '../../../scripts/layout-core.mjs';

export function parseBuildArgs(argv) {
  const options = {
    full: false,
    force: false,
    dryRun: false,
    verify: false,
    json: false,
    root: ROOT,
    generatedOn: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--full') options.full = true;
    else if (arg === '--force') options.force = true;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--verify') options.verify = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--root' || arg === '--generated-on') {
      const value = argv[++i];
      if (!value) throw toPipelineError(new Error(`Missing value for ${arg}`));
      if (arg === '--root') options.root = resolve(value);
      else options.generatedOn = value;
    } else {
      throw toPipelineError(new Error(`Unknown option: ${arg}`));
    }
  }
  return options;
}

export function renderBuildReport(result) {
  const lines = [
    `Catalog build (${result.mode}${result.dryRun ? ', dry-run' : ''}): ${result.entryCount} article(s) indexed.`,
    `  checksum: ${result.catalogChecksum}`,
    `  reprocessed: ${result.changes.reprocessed} | reused: ${result.changes.reused} | added: ${result.changes.added.length} | changed: ${result.changes.changed.length} | removed: ${result.changes.removed.length}`,
  ];
  const written = Object.entries(result.written)
    .filter(([, changed]) => changed)
    .map(([name]) => name);
  lines.push(`  written: ${written.length > 0 ? written.join(', ') : 'none (up to date)'}`);
  if (result.changes.optionsChanged) lines.push('  note: build options changed; catalog regenerated deterministically.');
  return lines.join('\n');
}

export async function runBuildCli(argv = process.argv.slice(2)) {
  const options = parseBuildArgs(argv);
  try {
    if (options.verify) {
      const { verifyCatalog } = await import('./index.mjs');
      const { join } = await import('node:path');
      const { loadBuildOptions } = await import('../../indexer/load-options.mjs');
      const result = await verifyCatalog({
        root: options.root,
        optionsPath: join(options.root, 'config', 'build-options.json'),
      });
      if (options.json) {
        console.log(JSON.stringify({ ok: result.ok, issues: result.issues, entryCount: result.entryCount ?? 0 }, null, 2));
      } else if (!result.ok) {
        console.error('Catalog verification failed:');
        for (const issue of result.issues) console.error(`  - ${issue.code}: ${issue.message}${issue.path ? ` (${issue.path})` : ''}`);
      } else {
        console.log(`Catalog OK: ${result.entryCount} article(s), checksum ${result.checksum}.`);
      }
      return result.ok ? EXIT_CODES.OK : EXIT_CODES.VALIDATION;
    }
    const { buildCatalog } = await import('./index.mjs');
    const result = await buildCatalog({
      root: options.root,
      generatedOn: options.generatedOn,
      incremental: !options.full,
      force: options.force,
      dryRun: options.dryRun,
    });
    if (options.json) {
      console.log(JSON.stringify({
        ok: result.ok,
        mode: result.mode,
        dryRun: result.dryRun,
        entryCount: result.entryCount,
        catalogChecksum: result.catalogChecksum,
        written: result.written,
        changes: result.changes,
      }, null, 2));
    } else {
      console.log(renderBuildReport(result));
    }
    return EXIT_CODES.OK;
  } catch (err) {
    const pipelineError = toPipelineError(err);
    console.error(formatDiagnostics(pipelineError));
    return pipelineError.exitCode || EXIT_CODES.VALIDATION;
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href) {
  const code = await runBuildCli(process.argv.slice(2));
  if (typeof code === 'number') process.exitCode = code;
}
