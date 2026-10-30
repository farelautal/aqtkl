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
export function decodeUtf8(buffer, { path, encoding } = {}) {
  if (typeof buffer === 'string') {
    throw new EncodingError('INVALID_INPUT_TYPE', 'Article input must be a Buffer or Uint8Array', {
      path,
      hint: 'Pass raw bytes so encoding can be verified strictly.',
    });
  }
  if (!Buffer.isBuffer(buffer) && !(buffer instanceof Uint8Array)) {
    throw new EncodingError('INVALID_INPUT_TYPE', 'Article input must be a Buffer or Uint8Array', { path });
  }
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let expected = encoding ?? 'utf-8';
  expected = expected.toLowerCase().replace(/[-_\s]/g, '');
  if (!['utf8', 'utf-8', 'utf8bom'].includes(expected)) {
    throw new EncodingError('UNSUPPORTED_ENCODING', `Unsupported encoding: ${encoding}`, {
      path,
      value: encoding,
      expected: 'utf-8',
      hint: 'Convert the article to UTF-8 before processing.',
    });
  }
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let text;
  try {
    text = decoder.decode(bytes);
  } catch (err) {
    throw new EncodingError('INVALID_UTF8', `Article is not valid UTF-8${path ? ` (${path})` : ''}`, {
      path,
      hint: 'Re-encode the file as UTF-8 without lossy byte sequences.',
      cause: err.message,
    });
  }
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    if (encoding && expected === 'utf8') {
      throw new EncodingError('UNSUPPORTED_ENCODING', 'BOM present while strict UTF-8 (no BOM) was requested', {
        path,
        hint: 'Remove the UTF-8 BOM or allow utf-8-sig explicitly.',
      });
    }
    text = text.replace(/^\uFEFF/, '');
  }
  return text;
}

export function assertSafeEncoding(text, rules, { path } = {}) {
  const cfg = rules.encoding;
  if (cfg.rejectNullBytes && text.includes('\0')) {
    throw new EncodingError('NULL_BYTE', `Article contains a null byte${path ? ` (${path})` : ''}`, {
      path,
      hint: 'Remove null bytes; they indicate binary or corrupted content.',
    });
  }
  if (cfg.maxControlCharRatio != null) {
    const controlCount = (text.match(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu) ?? []).length;
    if (controlCount > 0 && controlCount / Math.max(text.length, 1) > cfg.maxControlCharRatio) {
      throw new EncodingError('CONTROL_CHARACTERS', `Article contains excessive control characters${path ? ` (${path})` : ''}`, {
        path,
        actual: controlCount,
        limit: cfg.maxControlCharRatio,
        hint: 'Strip binary control characters and keep only printable text plus tab, LF and CR.',
      });
    }
  }
  return text;
}

export function assertBodyLimits(text, buffer, rules, { path } = {}) {
  const cfg = rules.body;
  const bytes = buffer.length;
  if (bytes < cfg.minBytes) {
    throw new SizeLimitError('EMPTY_BODY', `Article body is empty${path ? ` (${path})` : ''}`, {
      path,
      actual: bytes,
      limit: cfg.minBytes,
      hint: 'Add article content before running the pipeline.',
    });
  }
  if (bytes > cfg.maxBytes) {
    throw new SizeLimitError('BODY_TOO_LARGE', `Article exceeds ${cfg.maxBytes} bytes${path ? ` (${path})` : ''}`, {
      path,
      actual: bytes,
      limit: cfg.maxBytes,
      hint: 'Split or trim the article so it stays within the configured byte limit.',
    });
  }
  const lines = text.split(/\r?\n/);
  if (text.length > cfg.maxChars) {
    throw new SizeLimitError('BODY_TOO_LONG', `Article exceeds ${cfg.maxChars} characters${path ? ` (${path})` : ''}`, {
      path,
      actual: text.length,
      limit: cfg.maxChars,
      hint: 'Reduce the article length to fit the character limit.',
    });
  }
  if (lines.length > cfg.maxLines) {
    throw new SizeLimitError('TOO_MANY_LINES', `Article exceeds ${cfg.maxLines} lines${path ? ` (${path})` : ''}`, {
      path,
      actual: lines.length,
      limit: cfg.maxLines,
      hint: 'Reduce the number of lines in the article.',
    });
  }
  const longest = lines.reduce((max, line) => Math.max(max, line.length), 0);
  if (longest > cfg.maxLineLength) {
    throw new SizeLimitError('LINE_TOO_LONG', `Article contains a line of ${longest} characters${path ? ` (${path})` : ''}`, {
      path,
      actual: longest,
      limit: cfg.maxLineLength,
      hint: 'Wrap overly long lines before processing.',
    });
  }
  return { bytes, chars: text.length, lines: lines.length };
}

export function validateDate(value, rules, { field = 'publish_date', path } = {}) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new DateValidationError('EMPTY_DATE', `${field} is required`, {
      field,
      path,
      hint: 'Provide a publish_date in YYYY-MM-DD format.',
    });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new DateValidationError('INVALID_DATE_FORMAT', `${field} must use YYYY-MM-DD: ${value}`, {
      field,
      path,
      value,
      expected: 'YYYY-MM-DD',
      hint: 'Use a four-digit year, two-digit month and two-digit day separated by hyphens.',
    });
  }
  if (!isValidCalendarDate(value)) {
    throw new DateValidationError('INVALID_DATE', `${field} is not a valid calendar date: ${value}`, {
      field,
      path,
      value,
      hint: 'Check the month and day against the calendar (including leap years).',
    });
  }
  if (value < rules.dates.minDate || value > rules.dates.maxDate) {
    throw new DateValidationError(
      value < rules.dates.minDate ? 'DATE_TOO_EARLY' : 'DATE_TOO_LATE',
      `${field} ${value} is outside the allowed range ${rules.dates.minDate}..${rules.dates.maxDate}`,
      {
        field,
        path,
        value,
        expected: `${rules.dates.minDate}..${rules.dates.maxDate}`,
        hint: 'Set a publication date inside the configured range.',
      },
    );
  }
  return value;
}
