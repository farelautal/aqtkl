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
