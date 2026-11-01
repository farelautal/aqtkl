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

export function buildCatalogEntry({ metadata, path, sourcePath = null, bytes, checksum, buildOptions }) {
  const title = normalizeTitle(requireMetadataField(metadata, 'title', path), buildOptions.normalize.title);
  const titleKey = normalizeTitleKey(title, buildOptions.normalize.title);
  const tags = normalizeTags(requireMetadataField(metadata, 'tags', path), buildOptions.normalize.tags);
  const slug = String(requireMetadataField(metadata, 'slug', path));
  const category = normalizeTitle(requireMetadataField(metadata, 'category', path), buildOptions.normalize.title);
  const publishDate = String(requireMetadataField(metadata, 'publish_date', path));
  const sourceFilename = String(requireMetadataField(metadata, 'source_filename', path));
  const source = sourcePath ?? sourceFilename;

  if (!/^[a-f0-9]{64}$/.test(checksum ?? '')) {
    throw new CatalogError('INVALID_CHECKSUM', `Invalid sha256 checksum for ${path}`, { path, value: checksum });
  }
  if (!Number.isInteger(bytes) || bytes < 0) {
    throw new CatalogError('INVALID_SIZE', `Invalid byte size for ${path}`, { path, value: bytes });
  }

  const entry = {
    slug,
    path,
    source,
    sourceFilename,
    title,
    titleKey,
    category,
    publish_date: publishDate,
    tags,
    bytes,
    sha256: checksum,
  };

  const payloadChecksum = sha256(Buffer.from(canonicalJson({
    slug: entry.slug,
    path: entry.path,
    source: entry.source,
    sourceFilename: entry.sourceFilename,
    title: entry.title,
    titleKey: entry.titleKey,
    category: entry.category,
    publish_date: entry.publish_date,
    tags: entry.tags,
    bytes: entry.bytes,
    sha256: entry.sha256,
  }), 'utf8'));

  return { ...entry, entryChecksum: payloadChecksum };
}

