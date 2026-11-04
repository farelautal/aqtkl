#!/usr/bin/env node
/**
 * Reproducible catalog build entry point.
 *
 * Usage:
 *   node scripts/build-index/index.mjs [--full] [--force] [--dry-run] [--verify] [--json] [--root <dir>]
 */

import { runBuildCli } from '../../src/pipeline/build-catalog/cli.mjs';

const exitCode = await runBuildCli(process.argv.slice(2));
if (typeof exitCode === 'number') process.exitCode = exitCode;
