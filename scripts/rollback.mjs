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
  if (err instanceof LayoutError) {
    console.error(`${err.code}: ${err.message}`);
  } else {
    console.error(err);
  }
  process.exitCode = 1;
}
