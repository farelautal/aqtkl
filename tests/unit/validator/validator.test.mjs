import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_RULES_PATH,
  REQUIRED_FIELDS,
  assertSafeEncoding,
  decodeUtf8,
  isValidCalendarDate,
  loadContentRules,
  parseFrontmatter,
  splitFrontmatterDocument,
  validateArticleBatch,
  validateArticleBytes,
  validateArticleFile,
  validateArticlePath,
  validateContentRules,
  validateDate,
  validateMetadata,
  validateSlug,
  validateSourceFilename,
} from '../../../src/core/validator/index.mjs';
import {
  ConfigError,
  DateValidationError,
  DuplicateSlugError,
  EncodingError,
  FilenameError,
  PathSafetyError,
  SizeLimitError,
  ValidationError,
  formatDiagnostics,
  isPipelineError,
  toPipelineError,
} from '../../../src/core/errors/index.mjs';
import {
  assertSafeFilename,
  assertSafeRelativePath,
  containsControlChars,
  isWindowsReservedName,
} from '../../../src/utils/path-safety/index.mjs';
import { CONFIG_PATHS, FIXTURE_FILES, LEGACY_DIR, LEGACY_FIXTURE, makeArticle, readFixtureBuffer } from '../../fixtures/index.mjs';

const rules = await loadContentRules(CONFIG_PATHS.rules);

function articleBuffer(overrides = {}) {
  return Buffer.from(makeArticle(overrides), 'utf8');
}

test('loadContentRules loads config/content-rules.json and merges defaults', () => {
  assert.equal(rules.schemaVersion, 1);
  assert.equal(rules.encoding.expected, 'utf-8');
  assert.equal(rules.dates.minDate, '2000-01-01');
  assert.equal(rules.slug.requireUnique, true);
  assert.equal(DEFAULT_RULES_PATH, 'config/content-rules.json');
});

test('validateContentRules table: bad schema, inverted dates, invalid limits and patterns', () => {
  assert.throws(() => validateContentRules([]), (err) => err instanceof ConfigError && err.code === 'INVALID_RULES');
  assert.throws(() => validateContentRules({ ...rules, schemaVersion: 9 }), (err) => err.code === 'UNSUPPORTED_RULES_SCHEMA');
  assert.throws(() => validateContentRules({ schemaVersion: 1 }), (err) => err.code === 'INVALID_RULES');
  assert.throws(
    () => validateContentRules({ ...rules, dates: { minDate: '2026-02-30', maxDate: '2030-01-01' } }),
    (err) => err.code === 'INVALID_RULES',
  );
  assert.throws(
    () => validateContentRules({ ...rules, dates: { minDate: '2030-01-01', maxDate: '2020-01-01' } }),
    (err) => err.code === 'INVALID_RULES',
  );
  assert.throws(
    () => validateContentRules({ ...rules, body: { maxBytes: 0 } }),
    (err) => err.code === 'INVALID_RULES',
  );
  assert.throws(
    () => validateContentRules({ ...rules, slug: { pattern: '[' } }),
    (err) => err.code === 'INVALID_RULES',
  );
});

test('decodeUtf8 and assertSafeEncoding reject invalid UTF-8, null bytes, and control-heavy text', () => {
  assert.equal(decodeUtf8(Buffer.from('正文', 'utf8')), '正文');
  assert.equal(decodeUtf8(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('正文')])), '正文');
  assert.throws(() => decodeUtf8('string'), (err) => err instanceof EncodingError && err.code === 'INVALID_INPUT_TYPE');
  assert.throws(() => decodeUtf8(123), (err) => err.code === 'INVALID_INPUT_TYPE');
  assert.throws(() => decodeUtf8(Buffer.from([0xff, 0xfe])), (err) => err.code === 'INVALID_UTF8');
  assert.throws(() => decodeUtf8(Buffer.from('a'), { encoding: 'gbk' }), (err) => err.code === 'UNSUPPORTED_ENCODING');
  assert.throws(() => assertSafeEncoding('a\0b', rules), (err) => err.code === 'NULL_BYTE');
  assert.throws(() => assertSafeEncoding('\x01'.repeat(50) + 'a'.repeat(50), rules), (err) => err.code === 'CONTROL_CHAR_RATIO');
  assert.equal(assertSafeEncoding('normal text', rules), 'normal text');
});

test('validateArticleBytes table: valid fixtures, invalid dates, missing frontmatter, size and type errors', async () => {
  for (const filename of FIXTURE_FILES) {
    const buffer = await readFixtureBuffer(filename);
    const result = validateArticleBytes(buffer, { path: filename, rules, requireFrontmatter: true });
    assert.equal(result.ok, true);
    assert.equal(result.metadata.source_filename, filename);
    assert.equal(result.stats.sha256.length, 64);
    assert.ok(result.stats.bodyBytes > 0);
  }

  const cases = [
    [Buffer.from('无 frontmatter 正文\n'), 'MISSING_FRONTMATTER', {}],
    [Buffer.from('---\ntitle: "x"\n无结束分隔符'), 'UNCLOSED_FRONTMATTER', {}],
    [articleBuffer({ publish_date: '2026-02-30' }), 'INVALID_DATE', { requireFrontmatter: true }],
    [articleBuffer({ publish_date: '1999-12-31' }), 'DATE_OUT_OF_RANGE', { requireFrontmatter: true }],
    [articleBuffer({ publish_date: '2101-01-01' }), 'DATE_OUT_OF_RANGE', { requireFrontmatter: true }],
    [articleBuffer({ slug: 'Invalid_Slug' }), 'INVALID_SLUG', { requireFrontmatter: true }],
    [articleBuffer({ source_filename: '../escape.md' }), 'UNSAFE_PATH', { requireFrontmatter: true }],
    [articleBuffer({ tags: ['甲', '甲'] }), 'DUPLICATE_TAG', { requireFrontmatter: true }],
    [articleBuffer({ tags: [''] }), 'INVALID_TAG', { requireFrontmatter: true }],
    [articleBuffer({ extraLines: ['unknown: "x"'] }), 'UNKNOWN_FIELD', { requireFrontmatter: true }],
    [articleBuffer({ title: 'x'.repeat(201) }), 'INVALID_TITLE', { requireFrontmatter: true }],
    [Buffer.from('---\ntitle: "一"\ntitle: "二"\n---\n正文'), 'DUPLICATE_FIELD', { requireFrontmatter: true }],
  ];
  for (const [buffer, code, opts] of cases) {
    assert.throws(
      () => validateArticleBytes(buffer, { path: 'tests/fixture.md', rules, ...opts }),
      (err) => err instanceof ValidationError && err.code === code && err.diagnostics.length > 0,
      `expected ${code}`,
    );
  }

  assert.throws(
    () => validateArticleBytes(Buffer.alloc(0), { rules }),
    (err) => err instanceof SizeLimitError && err.code === 'BODY_TOO_SMALL',
  );
  const tightRules = validateContentRules({ ...rules, body: { maxBytes: 10 } });
  assert.throws(
    () => validateArticleBytes(Buffer.from('a'.repeat(20)), { rules: tightRules }),
    (err) => err.code === 'BODY_TOO_LARGE',
  );
});
