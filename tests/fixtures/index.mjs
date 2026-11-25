/**
 * Small, deterministic fixtures mirroring the legacy `2026<栏目>-<标题>-曼波专栏.md`
 * naming pattern without reproducing volatile external article content.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256 } from '../../scripts/layout-core.mjs';

export const FIXTURES_DIR = import.meta.dirname;
export const ARTICLES_DIR = join(FIXTURES_DIR, 'articles');
export const LEGACY_DIR = join(FIXTURES_DIR, 'legacy');

export const FIXTURE_FILES = Object.freeze([
  '2026发展规划-基础示例-曼波专栏.md',
  '2026观察精选-重复标识-曼波专栏.md',
  '2026科普看点-校验样本-曼波专栏.md',
]);

export const LEGACY_FIXTURE = '2026今日盘点-无头信息-曼波专栏.md';

export const CONFIG_PATHS = Object.freeze({
  schema: join(FIXTURES_DIR, '..', '..', 'config', 'content-schema.json'),
  rules: join(FIXTURES_DIR, '..', '..', 'config', 'content-rules.json'),
  sanitizer: join(FIXTURES_DIR, '..', '..', 'config', 'sanitizer-rules.json'),
  buildOptions: join(FIXTURES_DIR, '..', '..', 'config', 'build-options.json'),
});

export function fixturePath(filename) {
  return join(ARTICLES_DIR, filename);
}

export async function readFixture(filename) {
  return readFile(fixturePath(filename), 'utf8');
}

export async function readFixtureBuffer(filename) {
  return readFile(fixturePath(filename));
}

export async function readAllFixtures() {
  return Promise.all(FIXTURE_FILES.map(async (filename) => ({
    filename,
    path: fixturePath(filename),
    text: await readFixture(filename),
    buffer: await readFixtureBuffer(filename),
  })));
}

/** Build a minimal valid frontmatter document, optionally overriding field lines. */
export function makeArticle({
  title = '测试标题',
  category = '发展规划',
  publish_date = '2026-06-15',
  slug = '2026发展规划-基础示例-曼波专栏',
  tags = ['发展规划', '曼波专栏'],
  source_filename = '2026发展规划-基础示例-曼波专栏.md',
  body = '稳定示例正文。',
  extraLines = [],
} = {}) {
  const tagLines = Array.isArray(tags)
    ? (tags.length === 1 && tags[0].trim() === '[inline]'
      ? ['tags: ["发展规划", "曼波专栏"]']
      : ['tags:', ...tags.map((tag) => `  - "${tag}"`)])
    : [`tags: ${tags}`];
  const lines = [
    '---',
    `title: "${title}"`,
    `category: "${category}"`,
    `publish_date: "${publish_date}"`,
    `slug: "${slug}"`,
    ...tagLines,
    `source_filename: "${source_filename}"`,
    ...extraLines,
    '---',
    '',
    body,
    '',
  ];
  return lines.join('\n');
}

export function makeChecksum(seed = 'fixture-seed') {
  return sha256(Buffer.from(seed, 'utf8'));
}
