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
