/**
 * Deterministic catalog construction from validated article metadata.
 *
 * Catalog entries carry normalized titles/tags, source-to-slug mappings,
 * content checksums, and a checksum of each entry's canonical payload so
 * incremental builds can detect semantic changes reliably.
 */

import { basename } from 'node:path';
import { sha256 } from '../../scripts/layout-core.mjs';
import { canonicalJson, codepointCompare, normalizeTags, normalizeTitle, normalizeTitleKey, sortByCodepoint } from './normalize.mjs';
import { CatalogError } from './errors.mjs';

export const CATALOG_SCHEMA_VERSION = 1;
export const INDEX_SCHEMA_VERSION = 1;

function requireMetadataField(metadata, field, path) {
  const value = metadata?.[field];
  if (value === undefined || value === null || value === '') {
    throw new CatalogError('MISSING_METADATA', `Missing required metadata field ${field}`, {
      path,
      field,
      hint: 'Index only articles that passed frontmatter validation.',
    });
  }
  return value;
}

