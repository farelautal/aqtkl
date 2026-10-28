#!/usr/bin/env node
import { EXIT_CODES, formatDiagnostics, toPipelineError } from '../src/core/errors/index.mjs';
import { ROOT, verifyLayout } from './layout-core.mjs';

try {
  const result = await verifyLayout(ROOT);
  if (!result.ok) {
    for (const issue of result.issues) {
      console.error(`${issue.code}: ${issue.path ?? ''}`);
    }
    console.error(`Layout verification failed with ${result.issues.length} issue(s).`);
    process.exitCode = EXIT_CODES.VALIDATION;
  } else {
    console.log(`Layout OK: ${result.verified.length} articles verified against config/migration-manifest.json.`);
  }
} catch (err) {
  if (err instanceof LayoutError) {
    console.error(`${err.code}: ${err.message}`);
  } else {
    console.error(err);
  }
  process.exitCode = 1;
}
