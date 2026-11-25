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
