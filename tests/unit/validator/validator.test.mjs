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

test('validateDate and isValidCalendarDate table: leap years, bounds, and malformed strings', () => {
  assert.deepEqual(REQUIRED_FIELDS, ['title', 'category', 'publish_date', 'slug', 'tags', 'source_filename']);
  for (const value of ['2024-02-29', '2000-01-01', '2100-12-31']) {
    assert.equal(isValidCalendarDate(value), true);
    assert.equal(validateDate(value, rules), value);
  }
  const invalid = [
    ['2026-02-29', 'INVALID_DATE'],
    ['2026-4-1', 'INVALID_FORMAT'],
    ['1999-01-01', 'DATE_OUT_OF_RANGE'],
    ['2101-01-01', 'DATE_OUT_OF_RANGE'],
    ['', 'EMPTY_DATE'],
    [null, 'EMPTY_DATE'],
  ];
  for (const [value, code] of invalid) {
    assert.throws(() => validateDate(value, rules), (err) => err.code === code, `${value} -> ${code}`);
  }
  assert.throws(() => validateDate('2026-01-01', rules, { field: 'updated_date' }), () => true);
  assert.equal(validateDate('2026-01-01', rules, { field: 'updated_date' }), '2026-01-01');
});

test('validateSlug detects duplicates via seenSlugs and enforces pattern and length', () => {
  const seenSlugs = new Map();
  assert.equal(validateSlug('2026发展规划-基础示例-曼波专栏', rules, { seenSlugs }), '2026发展规划-基础示例-曼波专栏');
  assert.throws(
    () => validateSlug('2026发展规划-基础示例-曼波专栏', rules, { seenSlugs }),
    (err) => err instanceof DuplicateSlugError && err.code === 'DUPLICATE_SLUG',
  );
  assert.throws(() => validateSlug('', rules), (err) => err.code === 'EMPTY_SLUG');
  assert.throws(() => validateSlug('A'.repeat(201), rules), (err) => err.code === 'SLUG_TOO_LONG');
  assert.throws(() => validateSlug('bad_slug', rules), (err) => err.code === 'INVALID_SLUG');
});

test('validateMetadata aggregates multiple diagnostics with field/path context', () => {
  const metadata = {
    title: '',
    category: '栏目',
    publish_date: '2026-02-30',
    slug: 'bad_slug',
    tags: ['甲', '甲'],
    source_filename: '../outside.md',
    draft: 'yes',
    order: -1,
    extra: 'x',
  };
  const result = validateMetadata(metadata, rules, { path: 'content/articles/sample.md' });
  assert.equal(result.ok, false);
  const codes = result.issues.map((issue) => issue.code);
  for (const expected of [
    'UNKNOWN_FIELD', 'EMPTY_FIELD', 'INVALID_DATE', 'INVALID_SLUG',
    'DUPLICATE_TAG', 'UNSAFE_PATH', 'INVALID_TYPE', 'INVALID_TYPE',
  ]) {
    assert.ok(codes.includes(expected), `missing ${expected} in ${codes.join(',')}`);
  }
  assert.ok(result.issues.every((issue) => issue.path === 'content/articles/sample.md' || issue.field));
  assert.throws(() => validateMetadata(null, rules), (err) => err.code === 'INVALID_METADATA');
});

test('splitFrontmatterDocument and parseFrontmatter report precise boundary errors', () => {
  const doc = splitFrontmatterDocument('---\ntitle: "标题"\n---\n正文\n', { path: 'a.md', rules });
  assert.equal(doc.body, '正文\n');
  assert.equal(doc.bodyStartLine, 4);
  assert.deepEqual(parseFrontmatter(doc.yamlLines).title, '标题');
  assert.throws(
    () => splitFrontmatterDocument('---\ntitle: "a"\n', { path: 'a.md' }),
    (err) => err.code === 'UNCLOSED_FRONTMATTER',
  );
  assert.throws(
    () => splitFrontmatterDocument('---\ntitle: "a"\n---\n', { path: 'a.md', rules: { ...rules, frontmatter: { maxLines: 1 } } }),
    (err) => err instanceof SizeLimitError && err.code === 'TOO_MANY_FRONTMATTER_LINES',
  );
  assert.throws(
    () => splitFrontmatterDocument('---\ntitle: "a"\n---\n', { path: 'a.md', rules: { ...rules, frontmatter: { maxBytes: 4 } } }),
    (err) => err.code === 'FRONTMATTER_TOO_LARGE',
  );
  assert.throws(
    () => parseFrontmatter(['broken line'], { path: 'a.md' }),
    (err) => err.code === 'INVALID_FRONTMATTER_LINE' && err.diagnostics[0].line === 2,
  );
  assert.throws(
    () => parseFrontmatter(['title: "a"', 'title: "b"']),
    (err) => err instanceof DuplicateSlugError && err.code === 'DUPLICATE_FIELD',
  );
});

test('path-safety guards table: traversal, absolute paths, null bytes, reserved names, and valid paths', () => {
  const unsafePaths = [
    '',
    '../escape.md',
    'content/../secret.md',
    'content//articles/a.md',
    '/etc/passwd',
    'C:\\Windows\\system32\\a.md',
    'a\0b.md',
    'CON.md',
    'content/articles/NUL.md',
    'a<b>.md',
    'content/./a.md',
  ];
  for (const value of unsafePaths) {
    assert.throws(() => assertSafeRelativePath(value, 'articlePath'), (err) => err instanceof PathSafetyError, value);
  }
  assert.equal(assertSafeRelativePath('content\\articles\\sample.md'), 'content/articles/sample.md');
  assert.equal(assertSafeRelativePath('content/articles/2026示例.md'), 'content/articles/2026示例.md');

  assert.equal(containsControlChars('a\tb'), true);
  assert.equal(containsControlChars('普通标题'), false);
  assert.equal(isWindowsReservedName('com1.md'), true);
  assert.equal(isWindowsReservedName('sample.md'), false);

  assert.throws(() => assertSafeFilename(''), (err) => err instanceof FilenameError && err.code === 'EMPTY_FILENAME');
  assert.throws(() => assertSafeFilename('a'.repeat(256)), (err) => err.code === 'FILENAME_TOO_LONG');
  assert.throws(() => assertSafeFilename('a\0.md'), (err) => err.code === 'UNSAFE_FILENAME');
  assert.equal(assertSafeFilename('2026示例.md'), '2026示例.md');

  assert.equal(validateArticlePath('content/articles/2026示例.md', rules), 'content/articles/2026示例.md');
  assert.throws(() => validateArticlePath('content/articles/CON.md', rules), (err) => err.code === 'RESERVED_FILENAME');
  assert.throws(() => validateArticlePath('../secret.md', rules), (err) => err.code === 'UNSAFE_PATH');
  assert.throws(() => validateSourceFilename('notes.txt', rules), (err) => err.code === 'INVALID_EXTENSION');
  assert.equal(validateSourceFilename('2026示例.md', rules), '2026示例.md');
});

test('validateArticleBatch detects duplicate slugs and source filenames across files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'validator-fixture-'));
  try {
    const first = join(dir, 'first.md');
    const second = join(dir, 'second.md');
    const third = join(dir, 'third.md');
    await writeFile(first, articleBuffer(), 'utf8');
    await writeFile(second, articleBuffer(), 'utf8');
    await writeFile(third, articleBuffer({ source_filename: '2026观察精选-重复标识-曼波专栏.md', slug: '2026观察精选-重复标识-曼波专栏' }), 'utf8');
    await writeFile(join(dir, 'legacy.md'), await readFile(join(LEGACY_DIR, LEGACY_FIXTURE), 'utf8'));

    const all = await validateArticleBatch([first, second, third, join(dir, 'legacy.md')], { rules, baseDir: dir });
    assert.equal(all.ok, false);
    assert.equal(all.results.length, 1);
    assert.ok(all.issues.some((issue) => issue.code === 'DUPLICATE_SLUG'));
    assert.ok(all.issues.some((issue) => issue.code === 'DUPLICATE_SOURCE_FILENAME'));
    assert.ok(all.issues.some((issue) => issue.code === 'MISSING_FRONTMATTER'));
    assert.ok(all.issues.every((issue) => issue.severity === 'error' || issue.severity === 'warning'));

    const single = await validateArticleFile(first, { rules });
    assert.equal(single.ok, true);
    await assert.rejects(
      () => validateArticleFile(join(dir, 'missing.md'), { rules }),
      (err) => err instanceof ValidationError && err.code === 'IO_READ_FAILED',
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('error helpers format diagnostics and normalize unknown errors', () => {
  const err = new ValidationError('INVALID_DATE', '日期不合法', {
    diagnostics: [
      { code: 'INVALID_DATE', severity: 'error', message: '日期不合法', path: 'a.md', field: 'publish_date', hint: '使用 YYYY-MM-DD' },
      { code: 'EMPTY_FIELD', severity: 'error', message: '缺少字段', field: 'title' },
    ],
  });
  assert.equal(isPipelineError(err), true);
  assert.equal(isPipelineError({ code: 'X', diagnostics: [] }), true);
  assert.equal(isPipelineError(new Error('plain')), false);
  const rendered = formatDiagnostics(err);
  assert.match(rendered, /INVALID_DATE: 日期不合法/);
  assert.match(rendered, /INVALID_DATE \(a\.md :: publish_date\)/);
  assert.match(rendered, /Hint: 使用 YYYY-MM-DD/);
  assert.match(rendered, /EMPTY_FIELD \(title\)/);

  const wrapped = toPipelineError(new Error('boom'), 'FALLBACK');
  assert.equal(wrapped.code, 'FALLBACK');
  assert.equal(wrapped.exitCode, 1);
  assert.equal(toPipelineError(err), err);
});
