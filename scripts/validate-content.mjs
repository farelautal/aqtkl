#!/usr/bin/env node
/**
 * CLI for the core article validation pipeline.
 *
 * Usage:
 *   node scripts/validate-content.mjs [--check] [--json] [--root <dir>] [--rules <file>] [--encoding <name>]
 *
 * --check  validates existing frontmatter (default: allow legacy articles without frontmatter)
 * --json   emits machine-readable diagnostics
 */

import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  EXIT_CODES,
  formatDiagnostics,
  toPipelineError,
} from '../src/core/errors/index.mjs';
import {
  loadContentRules,
  validateArticleBatch,
  validateArticlePath,
} from '../src/core/validator/index.mjs';
import { ROOT, loadConfig, loadManifest } from './layout-core.mjs';

export function parseArgs(argv) {
  const options = {
    check: false,
    json: false,
    root: ROOT,
    rulesPath: undefined,
    encoding: undefined,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check') options.check = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--root' || arg === '--rules' || arg === '--encoding') {
      const value = argv[++i];
      if (!value) {
        throw toPipelineError(new Error(`Missing value for ${arg}`));
      }
      if (arg === '--root') options.root = resolve(value);
      else if (arg === '--rules') options.rulesPath = resolve(value);
      else options.encoding = value;
    } else {
      throw toPipelineError(new Error(`Unknown option: ${arg}`));
    }
  }
  return options;
}
