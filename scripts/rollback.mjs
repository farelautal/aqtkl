#!/usr/bin/env node
import { EXIT_CODES, formatDiagnostics, toPipelineError } from '../src/core/errors/index.mjs';
import { ROOT, rollback } from './layout-core.mjs';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const force = args.has('--force');

try {
  const result = await rollback(ROOT, { dryRun, force });
  const verb = dryRun ? 'Would restore' : 'Restored';
  console.log(`${verb} ${result.count} article(s) to their original root paths.`);
  for (const item of result.restored) {
    console.log(`  ${item.from} -> ${item.to} (${item.bytes} bytes)`);
  }
} catch (err) {
  const pipelineError = toPipelineError(err);
  console.error(formatDiagnostics(pipelineError));
  process.exitCode = pipelineError.exitCode || EXIT_CODES.VALIDATION;
}
