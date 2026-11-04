/**
 * Metadata extraction for catalog indexing.
 *
 * Articles with validated YAML frontmatter use the strict schema parser.
 * Legacy articles without frontmatter derive deterministic metadata from
 * their heading, body date stamp, filename, and manifest slug.
 */

import { basename } from 'node:path';
import { loadContentRules, validateArticleBytes } from '../../core/validator/index.mjs';
import { loadContentSchema, validateMetadata } from '../../content/schema/content-schema.mjs';
import { parseArticle } from '../../content/parser/frontmatter-parser.mjs';
import { isValidCalendarDate } from '../../content/schema/content-schema.mjs';
import { CatalogError } from '../../indexer/errors.mjs';
import { normalizeTags, normalizeTitle } from '../../indexer/normalize.mjs';

export const LEGACY_TAG_SUFFIX = '曼波专栏';

export function extractPublishDate(body) {
  for (const line of body.split(/\r?\n/)) {
    const stamp = /^\d{2}-\d{2}\s*\(?(\d{4}-\d{2}-\d{2})\)?\s*\d{2}:\d{2}\s*$/.exec(line.trim());
    if (stamp && isValidCalendarDate(stamp[1])) return stamp[1];
    const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(line);
    if (iso && isValidCalendarDate(iso[1])) return iso[1];
  }
  return null;
}

export function deriveLegacyMetadata({ raw, body, sourceFilename, expectedSlug, buildOptions }) {
  const stem = basename(sourceFilename).replace(/\.md$/i, '');
  const parts = stem.split('-');
  const yearMatch = /^(\d{4})(.+)$/.exec(parts[0] ?? '');
  if (!yearMatch) {
    throw new CatalogError('INVALID_LEGACY_FILENAME', `Cannot derive year from ${sourceFilename}`, {
      sourceFilename,
      hint: 'Legacy article names must start with a four-digit year.',
    });
  }
  const [, year, categoryPart] = yearMatch;
  const category = categoryPart || parts[1] || year;
  const firstLine = (raw.replace(/^\uFEFF/, '').split(/\r?\n/)[0] ?? '').trim();
  const titleMatch = /^【网:\s*[^】]+】(.+?)【网:\s*[^】]+】\s*$/.exec(firstLine);
  const fallbackTitle = parts.length >= 3 ? parts.slice(1, -1).join('-') : stem;
  const title = normalizeTitle(titleMatch?.[1] ?? fallbackTitle, buildOptions.normalize.title);
  const publishDate = extractPublishDate(body);
  if (!publishDate) {
    throw new CatalogError('MISSING_PUBLISH_DATE', `Cannot derive publish_date for ${sourceFilename}`, {
      sourceFilename,
      hint: 'Add a date stamp to the legacy body or provide YAML frontmatter.',
    });
  }
  const tags = normalizeTags([category, year, LEGACY_TAG_SUFFIX], buildOptions.normalize.tags);
  return {
    title,
    category,
    publish_date: publishDate,
    slug: expectedSlug,
    tags,
    source_filename: basename(sourceFilename),
  };
}

export async function extractArticleMetadata(buffer, {
  path,
  sourceFilename,
  expectedSlug,
  buildOptions,
  rules,
  schema,
}) {
  const activeRules = rules ?? (await loadContentRules());
  const activeSchema = schema ?? (await loadContentSchema());
  const validated = validateArticleBytes(buffer, {
    path,
    rules: activeRules,
    requireFrontmatter: false,
  });
  const raw = validated.body === buffer.toString('utf8')
    ? buffer.toString('utf8')
    : buffer.toString('utf8').replace(/^\uFEFF/, '');
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const hasFrontmatter = text.startsWith(`${activeSchema.frontmatterDelimiter}\n`) ||
    text.startsWith(`${activeSchema.frontmatterDelimiter}\r\n`) ||
    text.trimStart().startsWith(`${activeSchema.frontmatterDelimiter}\n`);

  let metadata;
  if (hasFrontmatter) {
    const parsed = parseArticle(text, { schema: activeSchema, sourceFilename });
    metadata = parsed.metadata;
    if (metadata.slug !== expectedSlug) {
      throw new CatalogError('SLUG_MISMATCH', `Frontmatter slug ${metadata.slug} does not match manifest slug ${expectedSlug}`, {
        path,
        expected: expectedSlug,
        actual: metadata.slug,
      });
    }
  } else {
    metadata = deriveLegacyMetadata({
      raw,
      body: validated.body,
      sourceFilename,
      expectedSlug,
      buildOptions,
    });
    const result = validateMetadata(metadata, activeSchema);
    if (!result.ok) {
      const first = result.issues[0];
      throw new CatalogError(first.code, `Derived metadata for ${path} is invalid: ${first.field}`, {
        path,
        issues: result.issues,
      });
    }
  }
  return { metadata, body: validated.body, stats: validated.stats };
}
