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
