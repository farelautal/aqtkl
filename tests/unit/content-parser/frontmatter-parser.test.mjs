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
