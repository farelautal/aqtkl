/**
 * Deterministic catalog build with checksum-based incremental reprocessing.
 *
 * Given a workspace root, validates all articles referenced by the migration
 * manifest, extracts catalog metadata, reuses unchanged entries from the
 * previous build state, and writes the catalog, machine-readable index, and
 * build state atomically (only when content actually changes).
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadConfig, loadManifest, ROOT, sha256 } from '../../../scripts/layout-core.mjs';
import { loadContentRules } from '../../core/validator/index.mjs';
import { loadContentSchema } from '../../content/schema/content-schema.mjs';
import {
  BuildOptionsError,
  CatalogError,
} from '../../indexer/errors.mjs';
import { buildCatalogEntry, buildCatalogIndex } from '../../indexer/catalog.mjs';
import {
  classifyChanges,
  fileDigest,
  loadBuildState,
  makeBuildState,
  writeJsonArtifact,
} from '../../indexer/build-state.mjs';
import { loadBuildOptions, mergeBuildOptions } from '../../indexer/load-options.mjs';
import { prettyJson } from '../../indexer/normalize.mjs';
import { extractArticleMetadata } from './extract-metadata.mjs';

export { parseBuildArgs } from './cli.mjs';

function optionsFingerprint(options, config, manifestPath) {
  return sha256(Buffer.from(prettyJson({
    normalize: options.normalize,
    index: options.index,
    sortBy: options.sortBy,
    sortDirection: options.sortDirection,
    checksumAlgorithm: options.checksumAlgorithm,
    articlesDir: config.articlesDir,
    manifestPath,
  }), 'utf8'));
}

function makeReadOps(read = readFile) {
  return read;
}

