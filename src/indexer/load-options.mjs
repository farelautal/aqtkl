/**
 * Loading and strict validation of config/build-options.json.
 */

import { join } from 'node:path';
import { readJson, ROOT } from '../../scripts/layout-core.mjs';
import { assertSafeRelativePath } from '../utils/path-safety/index.mjs';
import { BuildOptionsError } from './errors.mjs';

export const DEFAULT_BUILD_OPTIONS_PATH = 'config/build-options.json';

export const DEFAULT_BUILD_OPTIONS = Object.freeze({
  schemaVersion: 1,
  checksumAlgorithm: 'sha256',
  catalogPath: 'data/catalog.json',
  indexPath: 'data/build-index.json',
  statePath: 'data/build-state.json',
  sortBy: 'slug',
  sortDirection: 'asc',
  normalize: {
    title: {
      unicodeNormalization: 'NFKC',
      collapseWhitespace: true,
      stripControlChars: true,
      maxLength: 200,
    },
    tags: {
      unicodeNormalization: 'NFKC',
      collapseWhitespace: true,
      stripControlChars: true,
      deduplicate: true,
      sort: true,
      maxItems: 20,
      maxLength: 60,
    },
  },
  index: {
    includeTagIndex: true,
    includeCategoryIndex: true,
    includeSourceMap: true,
    includeSlugMap: true,
    includeFileChecksums: true,
    maxCatalogBytes: 20_000_000,
  },
  incremental: {
    enabled: true,
    verifyUnchangedChecksum: true,
  },
});

function asObject(value, label, section) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BuildOptionsError('INVALID_BUILD_OPTIONS', `${label} must be a JSON object`, {
      path: DEFAULT_BUILD_OPTIONS_PATH,
      field: section,
    });
  }
  return value;
}

function positiveInt(value, label, field) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new BuildOptionsError('INVALID_BUILD_OPTIONS', `${label} must be a positive integer`, {
      path: DEFAULT_BUILD_OPTIONS_PATH,
      field,
      value,
    });
  }
  return value;
}

function booleanOption(value, label, field) {
  if (typeof value !== 'boolean') {
    throw new BuildOptionsError('INVALID_BUILD_OPTIONS', `${label} must be a boolean`, {
      path: DEFAULT_BUILD_OPTIONS_PATH,
      field,
      value,
    });
  }
  return value;
}

