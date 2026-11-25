import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ARTICLES_DIR,
  FRONTMATTER_FIELDS,
  FrontmatterParseError,
  deriveFrontmatterFromLegacy,
  loadArticleSchema,
  normalizeSlug,
  parseArticle,
  parseFrontmatterYaml,
  parseScalarToken,
  serializeFrontmatter,
  splitFrontmatter,
  withFrontmatter,
} from '../../../src/content/parser/frontmatter-parser.mjs';
import {
  ContentSchemaError,
  isValidCalendarDate,
  loadContentSchema,
  validateMetadata,
  validateSchemaDefinition,
} from '../../../src/content/schema/content-schema.mjs';
import { CONFIG_PATHS, FIXTURE_FILES, makeArticle, readFixture } from '../../fixtures/index.mjs';

const schema = await loadArticleSchema(CONFIG_PATHS.schema);

test('loadArticleSchema loads the real config and exposes required fields', () => {
  assert.equal(schema.schemaVersion, 1);
  assert.equal(schema.frontmatterDelimiter, '---');
  assert.equal(schema.additionalFields, 'reject');
  assert.deepEqual(Object.keys(schema.fields), FRONTMATTER_FIELDS);
  assert.equal(DEFAULT_ARTICLES_DIR, 'content/articles');
});

test('parseArticle parses all fixture articles and round-trips serialization', async () => {
  for (const filename of FIXTURE_FILES) {
    const raw = await readFixture(filename);
    const parsed = parseArticle(raw, { schema, sourceFilename: filename });
    assert.equal(parsed.metadata.source_filename, filename);
    assert.equal(parsed.metadata.slug, filename.replace(/\.md$/, ''));
    assert.match(parsed.body, /^# /);
    assert.ok(!parsed.body.includes('publish_date:'));

    const restored = withFrontmatter(parsed.body, parsed.metadata);
    assert.deepEqual(parseArticle(restored, { schema, sourceFilename: filename }), parsed);
  }
});

test('splitFrontmatter handles BOM, CRLF, and custom delimiters', () => {
  const raw = `\uFEFF---\r\ntitle: "标题"\r\n---\r\n正文\r\n第二行\r\n`;
  const parts = splitFrontmatter(raw);
  assert.deepEqual(parts.yamlLines, ['title: "标题"']);
  assert.equal(parts.body, '正文\r\n第二行\r\n');

  const custom = splitFrontmatter('+++\ntitle: "标题"\n+++\n正文\n', '+++');
  assert.deepEqual(custom.yamlLines, ['title: "标题"']);
  assert.equal(custom.body, '正文\n');
});

test('parseScalarToken table: quoted, escaped, plain, and rejected scalars', () => {
  const cases = [
    ['"标题 \\"引号\\""', '标题 "引号"'],
    ["'it''s ok'", "it's ok"],
    ['  plain text  ', 'plain text'],
    ['', ''],
    ['"unterminated', 'INVALID_QUOTED_VALUE'],
    ["'unterminated", 'INVALID_QUOTED_VALUE'],
    ['42', 'INVALID_SCALAR'],
    ['-3.5', 'INVALID_SCALAR'],
    ['true', 'INVALID_SCALAR'],
    ['NULL', 'INVALID_SCALAR'],
    ['~', 'INVALID_SCALAR'],
  ];
  for (const [input, expected] of cases) {
    if (typeof expected === 'string' && expected.startsWith('INVALID_')) {
      assert.throws(() => parseScalarToken(input), (err) => err instanceof FrontmatterParseError && err.code === expected);
    } else {
      assert.equal(parseScalarToken(input), expected);
    }
  }
});

test('parseFrontmatterYaml table: comments, inline lists, block lists, and syntax errors', () => {
  const parsed = parseFrontmatterYaml([
    '# 注释行',
    '',
    'title: "标题"',
    'tags: ["甲", "乙"]',
    'empty: []',
    'block:',
    '  - "第一"',
    "  - '第二'",
  ]);
  assert.equal(parsed.title, '标题');
  assert.deepEqual(parsed.tags, ['甲', '乙']);
  assert.deepEqual(parsed.empty, []);
  assert.deepEqual(parsed.block, ['第一', '第二']);

  const errors = [
    [['bad line without colon'], 'INVALID_FRONTMATTER_LINE'],
    [['title: "一"', 'title: "二"'], 'DUPLICATE_FIELD'],
    [['tags:', 'not-an-item'], 'INVALID_TAG_LINE'],
    [['tags:', '  - "甲"'], 'UNCLOSED_TAG_LIST'],
    [['title: "unterminated'], 'INVALID_QUOTED_VALUE'],
  ];
  for (const [lines, code] of errors) {
    assert.throws(() => parseFrontmatterYaml(lines), (err) => err instanceof FrontmatterParseError && err.code === code);
  }
});

test('parseArticle table: missing frontmatter, unclosed delimiter, invalid schema, and filename mismatch', () => {
  const filename = FIXTURE_FILES[0];
  const cases = [
    ['正文先行\n---\ntitle: "x"\n---\n', 'MISSING_FRONTMATTER'],
    ['---\ntitle: "x"\n正文没有结束分隔符', 'UNCLOSED_FRONTMATTER'],
    ['---\ntitle: "x"\nunknown_field: "y"\n---\n正文', 'UNKNOWN_FIELD'],
    ['---\ntitle: "x"\n---\n正文', 'MISSING_FIELD'],
    [makeArticle({ title: 42 }), 'INVALID_TYPE'],
    [makeArticle({ tags: ['重复', '重复'] }), 'DUPLICATE_ITEM'],
    [makeArticle({ tags: [] }), 'TOO_FEW_ITEMS'],
    [makeArticle({ extraLines: ['extra: "字段"'] }), 'UNKNOWN_FIELD'],
    [makeArticle({ source_filename: '../escape.md' }), 'UNSAFE_PATH'],
    [makeArticle({ slug: 'Bad_Slug!' }), 'INVALID_SLUG'],
    [makeArticle({ publish_date: '2026-02-30' }), 'INVALID_DATE'],
  ];

  for (const [raw, code] of cases) {
    assert.throws(
      () => parseArticle(raw, { schema, sourceFilename: filename }),
      (err) => err instanceof FrontmatterParseError && err.code === code,
      `expected ${code} for ${raw.slice(0, 60)}`,
    );
  }

  assert.throws(
    () => parseArticle(makeArticle({ source_filename: 'other.md' }), { schema, sourceFilename: filename }),
    (err) => err instanceof FrontmatterParseError && err.code === 'FILENAME_MISMATCH',
  );
  assert.throws(
    () => parseArticle(makeArticle(), {}),
    (err) => err instanceof FrontmatterParseError && err.code === 'SCHEMA_NOT_LOADED',
  );
  assert.throws(() => splitFrontmatter(null), (err) => err.code === 'INVALID_INPUT');
});

test('normalizeSlug table: NFKC, whitespace, punctuation and empty rejection', () => {
  const cases = [
    ['  2026 观察精选--Sample_Name!  ', '2026-观察精选-sample-name'],
    ['ＡＢＣ１２３', 'abc123'],
    ['曼波：专栏', '曼波专栏'],
    ['中文-标题', '中文-标题'],
  ];
  for (const [input, expected] of cases) assert.equal(normalizeSlug(input), expected);
  for (const input of ['', '---', '!!!', 42]) {
    assert.throws(() => normalizeSlug(input), (err) => err.code === 'INVALID_SLUG');
  }
});

test('isValidCalendarDate and validateMetadata enforce strict calendar dates and schema bounds', () => {
  const valid = ['2026-01-01', '2024-02-29', '2100-12-31'];
  const invalid = ['2026-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '2026-1-1', 'not-a-date', '', null];
  for (const value of valid) assert.equal(isValidCalendarDate(value), true, value);
  for (const value of invalid) assert.equal(isValidCalendarDate(value), false, String(value));

  const base = {
    title: '标题',
    category: '栏目',
    publish_date: '2026-06-15',
    slug: '2026-test',
    tags: ['甲'],
    source_filename: '2026-test.md',
  };
  assert.equal(validateMetadata(base, schema).ok, true);

  const bad = validateMetadata({
    ...base,
    publish_date: '2026-02-30',
    title: '',
    tags: ['甲', '甲'],
    unknown: 'x',
  }, schema);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.issues.map((issue) => issue.code), [
    'UNKNOWN_FIELD',
    'MISSING_FIELD',
    'INVALID_DATE',
    'DUPLICATE_ITEM',
  ]);
});

test('validateSchemaDefinition and loadContentSchema reject malformed schemas', async () => {
  assert.throws(() => validateSchemaDefinition(null), (err) => err instanceof ContentSchemaError && err.code === 'INVALID_SCHEMA');
  assert.throws(() => validateSchemaDefinition({ ...schema, schemaVersion: 2 }), (err) => err.code === 'UNSUPPORTED_SCHEMA');
  assert.throws(() => validateSchemaDefinition({ ...schema, frontmatterDelimiter: '' }), (err) => err.code === 'INVALID_SCHEMA');
  assert.throws(
    () => validateSchemaDefinition({ ...schema, fields: { ...schema.fields, title: { type: 'string', pattern: '[' } } }),
    (err) => err.code === 'INVALID_SCHEMA',
  );
  assert.throws(
    () => validateSchemaDefinition({ ...schema, fields: { tags: { type: 'array' } } }),
    (err) => err.code === 'INVALID_SCHEMA',
  );
  await assert.rejects(() => loadContentSchema('does-not-exist.json'), (err) => err.code === 'SCHEMA_READ_FAILED');
});

test('deriveFrontmatterFromLegacy and serializeFrontmatter cover legacy naming and field guards', () => {
  const derived = deriveFrontmatterFromLegacy(
    '2026观察精选：示例标题-曼波专栏.md',
    '【网:示例站点】观察标题【网:示例站点】',
    '2026-07-20',
  );
  assert.deepEqual(derived, {
    title: '观察标题',
    category: '观察精选',
    publish_date: '2026-07-20',
    slug: '2026观察精选-示例标题-曼波专栏',
    tags: ['观察精选', '2026', '曼波专栏'],
    source_filename: '2026观察精选：示例标题-曼波专栏.md',
  });
  assert.equal(parseArticle(withFrontmatter('正文。\n', derived), { schema }).metadata.title, '观察标题');

  assert.throws(
    () => deriveFrontmatterFromLegacy('short.md', '', '2026-01-01'),
    (err) => err.code === 'INVALID_FILENAME',
  );
  assert.throws(
    () => deriveFrontmatterFromLegacy('abcd-栏目-标题-曼波专栏.md', '', '2026-01-01'),
    (err) => err.code === 'INVALID_FILENAME',
  );
  const serialized = serializeFrontmatter(derived);
  assert.ok(serialized.startsWith('---\ntitle: "观察标题"'));
  const { title, ...incomplete } = derived;
  assert.throws(() => serializeFrontmatter(incomplete), (err) => err.code === 'MISSING_FIELD');
});
