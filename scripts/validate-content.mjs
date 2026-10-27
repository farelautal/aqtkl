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
