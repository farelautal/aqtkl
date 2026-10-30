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

export function validateSlug(value, rules, { path, seenSlugs } = {}) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ValidationError('EMPTY_SLUG', 'slug is required', {
      field: 'slug',
      path,
      hint: 'Derive a non-empty lowercase slug from the article title or filename.',
    });
  }
  if (value.length > rules.slug.maxLength) {
    throw new ValidationError('SLUG_TOO_LONG', `slug exceeds ${rules.slug.maxLength} characters`, {
      field: 'slug',
      path,
      actual: value.length,
      limit: rules.slug.maxLength,
    });
  }
  const pattern = new RegExp(rules.slug.pattern);
  if (!pattern.test(value)) {
    throw new ValidationError('INVALID_SLUG', `slug does not match the required pattern: ${value}`, {
      field: 'slug',
      path,
      value,
      expected: rules.slug.pattern,
      hint: 'Use lowercase letters, digits, CJK characters and single hyphens between segments.',
    });
  }
  if (rules.slug.requireUnique && seenSlugs) {
    if (seenSlugs.has(value)) {
      throw new DuplicateSlugError('DUPLICATE_SLUG', `Duplicate slug across articles: ${value}`, {
        field: 'slug',
        path,
        value,
        firstPath: seenSlugs.get(value),
        hint: 'Give each article a distinct slug.',
      });
    }
    seenSlugs.set(value, path ?? '<unknown>');
  }
  return value;
}

export function validateSourceFilename(value, rules, { path } = {}) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new FilenameError('EMPTY_FILENAME', 'source_filename is required', {
      field: 'source_filename',
      path,
      hint: 'Set source_filename to the legacy Markdown filename.',
    });
  }
  if (!rules.filenames.requireSafe) return value;
  if (value.length > rules.filenames.maxLength) {
    throw new FilenameError('FILENAME_TOO_LONG', `source_filename exceeds ${rules.filenames.maxLength} characters`, {
      field: 'source_filename',
      path,
      actual: value.length,
      limit: rules.filenames.maxLength,
    });
  }
  assertSafeFilename(value, 'source_filename');
  const ext = value.slice(value.lastIndexOf('.')).toLowerCase();
  if (!rules.filenames.allowedExtensions.includes(ext)) {
    throw new FilenameError('UNSUPPORTED_EXTENSION', `Unsupported article extension: ${ext}`, {
      field: 'source_filename',
      path,
      value,
      expected: rules.filenames.allowedExtensions.join(', '),
    });
  }
  return value;
}

/** Validate a parsed frontmatter metadata object against required/optional boundaries. */
export function validateMetadata(metadata, rules = DEFAULT_RULES, { path, seenSlugs } = {}) {
  const diagnostics = [];
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new ValidationError('INVALID_METADATA', 'Frontmatter must be a mapping object', { path });
  }
  for (const key of Object.keys(metadata)) {
    if (!ALLOWED_FIELDS.has(key)) {
      diagnostics.push(makeDiagnostic({
        code: 'UNKNOWN_FIELD',
        field: key,
        path,
        message: `Unsupported frontmatter field: ${key}`,
        hint: `Allowed fields: ${[...ALLOWED_FIELDS].join(', ')}`,
      }));
    }
  }
  for (const field of REQUIRED_FIELDS) {
    const value = metadata[field];
    if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '') ||
      (Array.isArray(value) && value.length === 0)) {
      diagnostics.push(makeDiagnostic({
        code: 'EMPTY_FIELD',
        field,
        path,
        message: `Required field "${field}" is missing or empty`,
        hint: `Populate ${field} before processing this article.`,
      }));
    }
  }
  for (const [field, value] of Object.entries(metadata)) {
    if (value === undefined || value === null) continue;
    if (field === 'title' && (typeof value !== 'string' || value.trim().length === 0 || value.length > 200)) {
      diagnostics.push(makeDiagnostic({
        code: typeof value === 'string' ? 'INVALID_TITLE' : 'INVALID_TYPE',
        field,
        path,
        message: `title must be a non-empty string of at most 200 characters`,
        limit: 200,
      }));
    } else if (field === 'category' && (typeof value !== 'string' || value.trim().length === 0 || value.length > 60)) {
      diagnostics.push(makeDiagnostic({
        code: typeof value === 'string' ? 'INVALID_CATEGORY' : 'INVALID_TYPE',
        field,
        path,
        message: `category must be a non-empty string of at most 60 characters`,
        limit: 60,
      }));
    } else if (field === 'publish_date') {
      try {
        validateDate(value, rules, { field, path });
      } catch (err) {
        diagnostics.push(makeDiagnostic({ ...err.diagnostics[0], severity: 'error' }));
      }
    } else if (field === 'updated_date' && value !== '') {
      try {
        validateDate(value, rules, { field, path });
      } catch (err) {
        diagnostics.push(makeDiagnostic({ ...err.diagnostics[0], severity: 'error' }));
      }
    } else if (field === 'slug') {
      try {
        validateSlug(value, rules, { path, seenSlugs });
      } catch (err) {
        diagnostics.push(makeDiagnostic({ ...err.diagnostics[0], severity: 'error' }));
      }
    } else if (field === 'source_filename') {
      try {
        validateSourceFilename(value, rules, { path });
      } catch (err) {
        diagnostics.push(makeDiagnostic({ ...err.diagnostics[0], severity: 'error' }));
      }
    } else if (field === 'tags') {
      if (!Array.isArray(value) || value.length === 0 || value.length > 20) {
        diagnostics.push(makeDiagnostic({
          code: 'INVALID_TAGS',
          field,
          path,
          message: 'tags must be an array containing 1 to 20 items',
          limit: 20,
        }));
      } else {
        const seen = new Set();
        for (const [index, tag] of value.entries()) {
          const label = `tags[${index}]`;
          if (typeof tag !== 'string' || tag.trim() === '' || tag.length > 60) {
            diagnostics.push(makeDiagnostic({
              code: 'INVALID_TAG',
              field: label,
              path,
              message: 'Each tag must be a non-empty string of at most 60 characters',
            }));
          } else if (seen.has(tag)) {
            diagnostics.push(makeDiagnostic({
              code: 'DUPLICATE_TAG',
              field: label,
              path,
              value: tag,
              message: `Duplicate tag: ${tag}`,
            }));
          }
          seen.add(tag);
        }
      }
    } else if (field === 'draft' && typeof value !== 'boolean') {
      diagnostics.push(makeDiagnostic({
        code: 'INVALID_TYPE',
        field,
        path,
        message: 'draft must be a boolean',
        expected: 'boolean',
      }));
    } else if (field === 'order' && (!Number.isInteger(value) || value < 0)) {
      diagnostics.push(makeDiagnostic({
        code: 'INVALID_TYPE',
        field,
        path,
        message: 'order must be a non-negative integer',
        expected: 'integer >= 0',
      }));
    } else if ((field === 'description' || field === 'author') &&
      (typeof value !== 'string' || value.length > 500)) {
      diagnostics.push(makeDiagnostic({
        code: 'INVALID_TYPE',
        field,
        path,
        message: `${field} must be a string of at most 500 characters`,
      }));
    }
  }
  return {
    ok: diagnostics.length === 0,
    metadata,
    issues: diagnostics,
  };
}

/** Split raw Markdown into frontmatter text and body with explicit boundary errors. */
export function splitFrontmatterDocument(text, { path, delimiter = '---', rules } = {}) {
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== delimiter) {
    throw new ValidationError('MISSING_FRONTMATTER', `Article must start with "${delimiter}" frontmatter${path ? ` (${path})` : ''}`, {
      path,
      hint: 'Add a YAML frontmatter block at the top of the file.',
    });
  }
  let closeIndex = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === delimiter) {
      closeIndex = i;
      break;
    }
  }
  if (closeIndex === -1) {
    throw new ValidationError('UNCLOSED_FRONTMATTER', `Missing closing "${delimiter}" delimiter${path ? ` (${path})` : ''}`, {
      path,
      hint: `Close the frontmatter block with a line containing ${delimiter}.`,
    });
  }
  const yamlLines = lines.slice(1, closeIndex);
  const yamlText = yamlLines.join('\n');
  if (rules) {
    const fmBytes = Buffer.byteLength(yamlText, 'utf8');
    if (fmBytes > rules.frontmatter.maxBytes) {
      throw new SizeLimitError('FRONTMATTER_TOO_LARGE', `Frontmatter exceeds ${rules.frontmatter.maxBytes} bytes`, {
        path,
        actual: fmBytes,
        limit: rules.frontmatter.maxBytes,
        hint: 'Move long prose out of frontmatter into the article body.',
      });
    }
    if (yamlLines.length > rules.frontmatter.maxLines) {
      throw new SizeLimitError('TOO_MANY_FRONTMATTER_LINES', `Frontmatter exceeds ${rules.frontmatter.maxLines} lines`, {
        path,
        actual: yamlLines.length,
        limit: rules.frontmatter.maxLines,
      });
    }
  }
  const bodyStart = closeIndex + 1;
  const body = lines.slice(bodyStart).join('\n');
  return { yamlLines, yamlText, body, bodyStartLine: bodyStart + 1 };
}

/** Parse the restricted YAML subset used by article frontmatter. */
export function parseFrontmatter(yamlLines, { path } = {}) {
  const metadata = Object.create(null);
  for (const [index, line] of yamlLines.entries()) {
    const lineNo = index + 2;
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/.exec(line);
    if (!match) {
      throw new ValidationError('INVALID_FRONTMATTER_LINE', `Malformed frontmatter line at line ${lineNo}`, {
        field: 'frontmatter',
        path,
        line: lineNo,
        value: line,
        hint: 'Use "key: value" pairs in YAML frontmatter.',
      });
    }
    const [, key, rawValue] = match;
    if (Object.prototype.hasOwnProperty.call(metadata, key)) {
      throw new DuplicateSlugError('DUPLICATE_FIELD', `Duplicate frontmatter field: ${key}`, {
        field: key,
        path,
        line: lineNo,
        hint: `Keep only one "${key}" entry.`,
      });
    }
    metadata[key] = parseValue(rawValue.trim(), key, { path, line: lineNo });
  }
  return { ...metadata };
}

function parseScalar(raw, field, { path, line }) {
  if (raw === '') return '';
  if (raw.startsWith('"') || raw.startsWith("'")) {
    const quote = raw[0];
    if (raw.length < 2 || !raw.endsWith(quote)) {
      throw new ValidationError('INVALID_QUOTED_VALUE', `Unterminated quoted value for ${field}`, {
        field, path, line, value: raw,
        hint: 'Close the quoted string or remove the unmatched quote.',
      });
    }
    const inner = raw.slice(1, -1);
    if (quote === '"') {
      try {
        return JSON.parse(`"${inner.replace(/"/g, '\\"')}"`);
      } catch {
        return inner;
      }
    }
    return inner.replace(/''/g, "'");
  }
  if (/^(true|false)$/i.test(raw)) return raw.toLowerCase() === 'true';
  if (/^-?\d+$/.test(raw)) return Number(raw);
  if (raw.startsWith('[') && raw.endsWith(']')) {
    const inner = raw.slice(1, -1).trim();
    return inner === '' ? [] : inner.split(',').map((part) => parseScalar(part.trim(), field, { path, line }));
  }
  return raw;
}

function parseValue(raw, field, { path, line }) {
  if (raw === '[') return { __listOpen: true, items: [], startLine: line };
  return parseScalar(raw, field, { path, line });
}

export function validateArticleBytes(buffer, {
  path,
  encoding = 'utf-8',
  rules = DEFAULT_RULES,
  seenSlugs,
  seenFilenames,
  requireFrontmatter = false,
} = {}) {
  const cfg = rules ?? DEFAULT_RULES;
  const text = assertSafeEncoding(decodeUtf8(buffer, { path, encoding }), cfg, { path });
  const stats = assertBodyLimits(text, buffer, cfg, { path });
  let yamlLines = [];
  let body = text;
  let metadata = null;
  if (requireFrontmatter || text.startsWith('---')) {
    const parts = splitFrontmatterDocument(text, { path, rules: cfg });
    yamlLines = parts.yamlLines;
    body = parts.body;
    metadata = parseFrontmatter(yamlLines, { path });
    const result = validateMetadata(metadata, cfg, { path, seenSlugs });
    if (!result.ok) {
      const first = result.issues[0];
      throw new ValidationError(first.code, first.message, {
        path,
        field: first.field,
        diagnostics: result.issues,
      });
    }
  }
  if (metadata?.source_filename && seenFilenames) {
    if (seenFilenames.has(metadata.source_filename)) {
      throw new DuplicateSlugError('DUPLICATE_SOURCE_FILENAME', `Duplicate source_filename: ${metadata.source_filename}`, {
        field: 'source_filename',
        path,
        value: metadata.source_filename,
        firstPath: seenFilenames.get(metadata.source_filename),
      });
    }
    seenFilenames.set(metadata.source_filename, path ?? '<unknown>');
  }
  return {
    ok: true,
    path,
    metadata,
    body,
    stats: {
      ...stats,
      bodyBytes: Buffer.byteLength(body, 'utf8'),
      sha256: sha256(buffer),
    },
  };
}

export async function validateArticleFile(filePath, options = {}) {
  const relPath = options.path ?? filePath;
  let buffer;
  try {
    buffer = await readFile(filePath);
  } catch (err) {
    throw new ValidationError('IO_READ_FAILED', `Cannot read ${relPath}: ${err.message}`, {
      path: relPath,
      cause: err.code,
      hint: 'Verify the file exists and is readable.',
    });
  }
  return validateArticleBytes(buffer, { ...options, path: relPath });
}

/** Validate a batch of article files and return all diagnostics (fail-fast on fatal errors). */
export async function validateArticleBatch(filePaths, { rules, root, baseDir, encoding } = {}) {
  const cfg = rules ?? (await loadContentRules());
  const base = baseDir ?? (root ? join(root, 'content', 'articles') : undefined);
  const seenSlugs = new Map();
  const seenFilenames = new Map();
  const issues = [];
  const results = [];
  for (const filePath of filePaths) {
    const label = base ? relativeToBase(base, filePath) : filePath;
    try {
      assertSafeRelativePath(label, 'articlePath');
      const info = await validateArticleFile(filePath, {
        path: label,
        rules: cfg,
        encoding,
        seenSlugs,
        seenFilenames,
      });
      results.push(info);
    } catch (err) {
      issues.push(...(err.diagnostics?.length ? err.diagnostics : [makeDiagnostic({
        code: err.code ?? 'VALIDATION_ERROR',
        message: err.message,
        path: label,
      })]));
    }
  }
  return { ok: issues.length === 0, issues, results, count: results.length };
}

function relativeToBase(base, filePath) {
  const rel = relative(resolve(base), resolve(filePath)).replace(/\\/g, '/');
  return rel;
}

/** Validate a file path plus its basename against configured safety constraints. */
export function validateArticlePath(relativePath, rules = DEFAULT_RULES) {
  const safe = assertSafeRelativePath(relativePath, 'articlePath');
  const name = basename(safe);
  if (rules.filenames.requireSafe) {
    assertSafeFilename(name, 'articleFilename');
  }
  if (isWindowsReservedName(name)) {
    throw new FilenameError('RESERVED_FILENAME', `Reserved filename: ${name}`, { path: safe });
  }
  return safe;
}
