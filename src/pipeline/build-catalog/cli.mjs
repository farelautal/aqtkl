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

