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

export function buildCatalogIndex(inputs, { options, generatedOn } = {}) {
  if (!Array.isArray(inputs)) {
    throw new CatalogError('INVALID_INPUT', 'Catalog inputs must be an array');
  }
  const seenSlugs = new Map();
  const seenPaths = new Map();
  const seenSources = new Map();
  const entries = [];

  for (const input of inputs) {
    const entry = input.entryChecksum
      ? input
      : buildCatalogEntry({ ...input, buildOptions: options });
    if (seenSlugs.has(entry.slug)) {
      throw new CatalogError('DUPLICATE_SLUG', `Duplicate catalog slug: ${entry.slug}`, {
        slug: entry.slug,
        paths: [seenSlugs.get(entry.slug), entry.path],
      });
    }
    if (seenPaths.has(entry.path)) {
      throw new CatalogError('DUPLICATE_PATH', `Duplicate article path: ${entry.path}`, {
        path: entry.path,
      });
    }
    if (seenSources.has(entry.source)) {
      throw new CatalogError('DUPLICATE_SOURCE', `Duplicate source mapping: ${entry.source}`, {
        source: entry.source,
        slugs: [seenSources.get(entry.source), entry.slug],
      });
    }
    seenSlugs.set(entry.slug, entry.path);
    seenPaths.set(entry.path, entry.slug);
    seenSources.set(entry.source, entry.slug);
    entries.push(entry);
  }

  const sorted = sortEntries(entries, options);
  const sourceToSlug = {};
  const slugToSource = {};
  const tagIndex = {};
  const categoryIndex = {};
  const titleIndex = {};

  for (const entry of sorted) {
    const origin = entry.sourceFilename || basename(entry.source);
    sourceToSlug[entry.source] = entry.slug;
    sourceToSlug[origin] = entry.slug;
    slugToSource[entry.slug] = entry.source;
    titleIndex[entry.titleKey] = entry.slug;
    for (const tag of entry.tags) {
      if (!tagIndex[tag]) tagIndex[tag] = [];
      tagIndex[tag].push(entry.slug);
    }
    if (!categoryIndex[entry.category]) categoryIndex[entry.category] = [];
    categoryIndex[entry.category].push(entry.slug);
  }

  const index = {
    schemaVersion: INDEX_SCHEMA_VERSION,
    entryCount: sorted.length,
    generatedOn: generatedOn ?? null,
    checksumAlgorithm: options.checksumAlgorithm,
    entries: sorted,
  };
  if (options.index.includeSourceMap) {
    index.sourceToSlug = sourceToSlug;
    index.slugToSource = slugToSource;
  }
  if (options.index.includeSlugMap) {
    index.titleToSlug = titleIndex;
  }
  if (options.index.includeTagIndex) {
    index.tagIndex = Object.fromEntries(
      sortByCodepoint(Object.entries(tagIndex)).map(([tag, slugs]) => [tag, sortByCodepoint(slugs)]),
    );
  }
  if (options.index.includeCategoryIndex) {
    index.categoryIndex = Object.fromEntries(
      sortByCodepoint(Object.entries(categoryIndex)).map(([category, slugs]) => [category, sortByCodepoint(slugs)]),
    );
  }

  index.checksum = sha256(Buffer.from(canonicalJson({
    schemaVersion: index.schemaVersion,
    checksumAlgorithm: index.checksumAlgorithm,
    entries: sorted,
    sourceToSlug: options.index.includeSourceMap ? sourceToSlug : null,
    slugToSource: options.index.includeSourceMap ? slugToSource : null,
    titleToSlug: options.index.includeSlugMap ? titleIndex : null,
    tagIndex: options.index.includeTagIndex ? index.tagIndex : null,
    categoryIndex: options.index.includeCategoryIndex ? index.categoryIndex : null,
  }), 'utf8'));

  return {
    catalog: {
      schemaVersion: CATALOG_SCHEMA_VERSION,
      generatedOn: index.generatedOn,
      checksumAlgorithm: index.checksumAlgorithm,
      catalogChecksum: index.checksum,
      entryCount: sorted.length,
      entries: sorted,
    },
    index,
  };
}

export function sortEntries(entries, options) {
  const field = options?.sortBy ?? 'slug';
  const direction = options?.sortDirection === 'desc' ? -1 : 1;
  return [...entries].sort((a, b) => {
    const av = String(a[field] ?? '');
    const bv = String(b[field] ?? '');
    return direction * (av === bv ? codepointCompare(a.path, b.path) : codepointCompare(av, bv));
  });
}
