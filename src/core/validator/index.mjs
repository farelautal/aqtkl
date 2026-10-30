/**
 * Core validation pipeline for Markdown articles.
 *
 * Checks, in order:
 *   1. Encoding / byte-level safety (UTF-8, BOM-aware decoding, control chars)
 *   2. Body size limits (bytes, characters, lines, line length)
 *   3. Frontmatter presence, size, and duplicate/empty fields
 *   4. Metadata boundaries (required/optional, dates, slugs, tags, filenames)
 *   5. Cross-article uniqueness of slugs and source filenames
 */

import { readFile } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';
import { readJson, sha256 } from '../../../scripts/layout-core.mjs';
import {
  ConfigError,
  DateValidationError,
  DuplicateSlugError,
  EncodingError,
  FilenameError,
  SizeLimitError,
  ValidationError,
  makeDiagnostic,
} from '../errors/index.mjs';
import {
  assertSafeFilename,
  assertSafeRelativePath,
  containsControlChars,
  isWindowsReservedName,
} from '../../utils/path-safety/index.mjs';

export const DEFAULT_RULES_PATH = 'config/content-rules.json';

const DEFAULT_RULES = Object.freeze({
  encoding: {
    expected: 'utf-8',
    allowedEncodings: ['utf-8'],
    rejectBom: false,
    rejectNullBytes: true,
    maxControlCharRatio: 0.01,
  },
  body: {
    minBytes: 1,
    maxBytes: 2_000_000,
    maxChars: 1_000_000,
    maxLines: 20_000,
    maxLineLength: 10_000,
  },
  frontmatter: { maxBytes: 16_384, maxLines: 200 },
  dates: { minDate: '2000-01-01', maxDate: '2100-12-31' },
  slug: { requireUnique: true, maxLength: 200, pattern: '^[a-z0-9\\u4e00-\\u9fff]+(?:-[a-z0-9\\u4e00-\\u9fff]+)*$' },
  filenames: { requireSafe: true, allowedExtensions: ['.md'], maxLength: 255 },
});

export const REQUIRED_FIELDS = Object.freeze(['title', 'category', 'publish_date', 'slug', 'tags', 'source_filename']);
export const OPTIONAL_FIELDS = Object.freeze(['description', 'author', 'updated_date', 'draft', 'order']);
export const ALLOWED_FIELDS = new Set([...REQUIRED_FIELDS, ...OPTIONAL_FIELDS]);

export function isValidCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export async function loadContentRules(rulesPath) {
  const target = rulesPath ?? join(process.cwd(), DEFAULT_RULES_PATH);
  let raw;
  try {
    raw = await readJson(target);
  } catch (err) {
    throw new ConfigError('RULES_READ_FAILED', `Cannot load content rules: ${err.message}`, {
      path: DEFAULT_RULES_PATH,
      cause: err.code,
    });
  }
  return validateContentRules(raw);
}

export function validateContentRules(rules) {
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) {
    throw new ConfigError('INVALID_RULES', 'Content rules must be a JSON object', { path: DEFAULT_RULES_PATH });
  }
  if (rules.schemaVersion !== 1) {
    throw new ConfigError('UNSUPPORTED_RULES_SCHEMA', 'Content rules require schemaVersion 1', {
      path: DEFAULT_RULES_PATH,
      actual: rules.schemaVersion,
    });
  }
  for (const section of ['encoding', 'body', 'frontmatter', 'dates', 'slug', 'filenames']) {
    if (!rules[section] || typeof rules[section] !== 'object' || Array.isArray(rules[section])) {
      throw new ConfigError('INVALID_RULES', `Content rules require a ${section} object`, {
        path: DEFAULT_RULES_PATH,
        field: section,
      });
    }
  }
  const merged = {
    encoding: { ...DEFAULT_RULES.encoding, ...rules.encoding },
    body: { ...DEFAULT_RULES.body, ...rules.body },
    frontmatter: { ...DEFAULT_RULES.frontmatter, ...rules.frontmatter },
    dates: { ...DEFAULT_RULES.dates, ...rules.dates },
    slug: { ...DEFAULT_RULES.slug, ...rules.slug },
    filenames: { ...DEFAULT_RULES.filenames, ...rules.filenames },
  };
  if (!isValidCalendarDate(merged.dates.minDate) || !isValidCalendarDate(merged.dates.maxDate)) {
    throw new ConfigError('INVALID_RULES', 'Content rules dates must be valid YYYY-MM-DD values', {
      path: DEFAULT_RULES_PATH,
      field: 'dates',
    });
  }
  if (merged.dates.minDate > merged.dates.maxDate) {
    throw new ConfigError('INVALID_RULES', 'dates.minDate must not exceed dates.maxDate', {
      path: DEFAULT_RULES_PATH,
      field: 'dates',
    });
  }
  if (!Number.isInteger(merged.body.maxBytes) || merged.body.maxBytes <= 0) {
    throw new ConfigError('INVALID_RULES', 'body.maxBytes must be a positive integer', {
      path: DEFAULT_RULES_PATH,
      field: 'body.maxBytes',
    });
  }
  try {
    new RegExp(merged.slug.pattern);
  } catch (err) {
    throw new ConfigError('INVALID_RULES', `Invalid slug pattern: ${err.message}`, {
      path: DEFAULT_RULES_PATH,
      field: 'slug.pattern',
    });
  }
  return merged;
}

/** Strict UTF-8 decode with explicit encoding diagnostics. */
