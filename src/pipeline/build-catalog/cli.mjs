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

