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
