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

export function validateBuildOptions(raw) {
  asObject(raw, 'Build options', 'root');
  if (raw.schemaVersion !== 1) {
    throw new BuildOptionsError('UNSUPPORTED_BUILD_OPTIONS', 'Build options require schemaVersion 1', {
      path: DEFAULT_BUILD_OPTIONS_PATH,
      actual: raw.schemaVersion,
    });
  }
  if (raw.checksumAlgorithm !== 'sha256') {
    throw new BuildOptionsError('UNSUPPORTED_CHECKSUM', 'Only sha256 checksumAlgorithm is supported', {
      path: DEFAULT_BUILD_OPTIONS_PATH,
      actual: raw.checksumAlgorithm,
    });
  }
  for (const field of ['catalogPath', 'indexPath', 'statePath']) {
    assertSafeRelativePath(raw[field], `buildOptions.${field}`);
  }
  const allowedSortBy = new Set(['slug', 'title', 'titleKey', 'publish_date', 'path', 'source_filename']);
  if (!allowedSortBy.has(raw.sortBy)) {
    throw new BuildOptionsError('INVALID_SORT_FIELD', `Unsupported sortBy: ${raw.sortBy}`, {
      path: DEFAULT_BUILD_OPTIONS_PATH,
      field: 'sortBy',
      expected: [...allowedSortBy].sort(),
    });
  }
  if (!['asc', 'desc'].includes(raw.sortDirection)) {
    throw new BuildOptionsError('INVALID_SORT_DIRECTION', `Unsupported sortDirection: ${raw.sortDirection}`, {
      path: DEFAULT_BUILD_OPTIONS_PATH,
      field: 'sortDirection',
    });
  }

  const normalize = asObject(raw.normalize, 'buildOptions.normalize', 'normalize');
  const title = asObject(normalize.title, 'buildOptions.normalize.title', 'normalize.title');
  const tags = asObject(normalize.tags, 'buildOptions.normalize.tags', 'normalize.tags');
  if (!['NFKC', 'NFC', 'NFD', 'NFKD'].includes(title.unicodeNormalization)) {
    throw new BuildOptionsError('INVALID_NORMALIZATION', 'Invalid title.unicodeNormalization', {
      path: DEFAULT_BUILD_OPTIONS_PATH,
      field: 'normalize.title.unicodeNormalization',
    });
  }
  positiveInt(title.maxLength, 'normalize.title.maxLength', 'normalize.title.maxLength');
  booleanOption(title.collapseWhitespace, 'normalize.title.collapseWhitespace', 'normalize.title.collapseWhitespace');
  booleanOption(title.stripControlChars, 'normalize.title.stripControlChars', 'normalize.title.stripControlChars');

  if (!['NFKC', 'NFC', 'NFD', 'NFKD'].includes(tags.unicodeNormalization)) {
    throw new BuildOptionsError('INVALID_NORMALIZATION', 'Invalid tags.unicodeNormalization', {
      path: DEFAULT_BUILD_OPTIONS_PATH,
      field: 'normalize.tags.unicodeNormalization',
    });
  }
  positiveInt(tags.maxItems, 'normalize.tags.maxItems', 'normalize.tags.maxItems');
  positiveInt(tags.maxLength, 'normalize.tags.maxLength', 'normalize.tags.maxLength');
  for (const key of ['collapseWhitespace', 'stripControlChars', 'deduplicate', 'sort']) {
    booleanOption(tags[key], `normalize.tags.${key}`, `normalize.tags.${key}`);
  }

  const index = asObject(raw.index, 'buildOptions.index', 'index');
  for (const key of ['includeTagIndex', 'includeCategoryIndex', 'includeSourceMap', 'includeSlugMap', 'includeFileChecksums']) {
    booleanOption(index[key], `index.${key}`, `index.${key}`);
  }
  positiveInt(index.maxCatalogBytes, 'index.maxCatalogBytes', 'index.maxCatalogBytes');

  const incremental = asObject(raw.incremental, 'buildOptions.incremental', 'incremental');
  booleanOption(incremental.enabled, 'incremental.enabled', 'incremental.enabled');
  booleanOption(incremental.verifyUnchangedChecksum, 'incremental.verifyUnchangedChecksum', 'incremental.verifyUnchangedChecksum');

  return {
    ...raw,
    catalogPath: raw.catalogPath,
    indexPath: raw.indexPath,
    statePath: raw.statePath,
  };
}

export async function loadBuildOptions(optionsPath = join(ROOT, DEFAULT_BUILD_OPTIONS_PATH)) {
  let raw;
  try {
    raw = await readJson(optionsPath);
  } catch (err) {
    throw new BuildOptionsError('BUILD_OPTIONS_READ_FAILED', `Cannot load ${DEFAULT_BUILD_OPTIONS_PATH}: ${err.message}`, {
      path: DEFAULT_BUILD_OPTIONS_PATH,
      cause: err.code,
    });
  }
  return validateBuildOptions(raw);
}

export function mergeBuildOptions(base, overrides = {}) {
  const merged = {
    ...base,
    ...overrides,
    normalize: {
      title: { ...base.normalize.title, ...overrides.normalize?.title },
      tags: { ...base.normalize.tags, ...overrides.normalize?.tags },
    },
    index: { ...base.index, ...overrides.index },
    incremental: { ...base.incremental, ...overrides.incremental },
  };
  return validateBuildOptions(merged);
}
