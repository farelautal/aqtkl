/**
 * Build state persistence for checksum-based incremental catalog builds.
 *
 * State records the exact file digest of each indexed article and the
 * resulting catalog checksum, enabling fast change detection and
 * tamper-evident verification of skipped (unchanged) files.
 */

import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { readJson, ROOT, sha256 } from '../../scripts/layout-core.mjs';
import { BuildStateError } from './errors.mjs';

export const BUILD_STATE_SCHEMA_VERSION = 1;

export async function loadBuildState(filePath) {
  let raw;
  try {
    raw = await readJson(filePath);
  } catch (err) {
    if (err.code === 'IO_READ_FAILED') return null;
    throw new BuildStateError('INVALID_STATE_JSON', `Cannot parse build state: ${err.message}`, {
      path: filePath,
    });
  }
  return validateBuildState(raw, filePath);
}

