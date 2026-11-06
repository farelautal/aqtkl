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

export async function buildCatalog({
  root = ROOT,
  generatedOn = null,
  incremental = true,
  force = false,
  dryRun = false,
  options: optionOverrides = {},
  optionsPath,
  read = makeReadOps(),
} = {}) {
  const config = await loadConfig(root);
  const manifest = await loadManifest(root, config);
  const baseOptions = await loadBuildOptions(
    optionsPath ?? join(root, 'config', 'build-options.json'),
  );
  const options = Object.keys(optionOverrides).length > 0
    ? mergeBuildOptions(baseOptions, optionOverrides)
    : baseOptions;

  const rules = await loadContentRules(join(root, 'config', 'content-rules.json'));
  const schema = await loadContentSchema(join(root, 'config', 'content-schema.json'));
  const fingerprint = optionsFingerprint(options, config, config.manifestPath);
  const manifestFingerprint = sha256(Buffer.from(prettyJson(manifest.entries), 'utf8'));

  const statePath = join(root, options.statePath);
  const previousState = incremental && options.incremental.enabled
    ? await loadBuildState(statePath)
    : null;

  const inputs = [];
  for (const entry of manifest.entries) {
    const filePath = join(root, entry.destinationPath);
    let buffer;
    try {
      buffer = await read(filePath);
    } catch (err) {
      throw new CatalogError('IO_READ_FAILED', `Cannot read article ${entry.destinationPath}: ${err.message}`, {
        path: entry.destinationPath,
        cause: err.code,
      });
    }
    if (sha256(buffer) !== entry.sha256) {
      throw new CatalogError('CHECKSUM_MISMATCH', `Article checksum differs from manifest: ${entry.destinationPath}`, {
        path: entry.destinationPath,
        expected: entry.sha256,
        actual: sha256(buffer),
        hint: 'Run npm run validate:content (or update the migration manifest) before indexing.',
      });
    }
    const { metadata } = await extractArticleMetadata(buffer, {
      path: entry.destinationPath,
      sourceFilename: entry.originalPath.split('/').pop(),
      expectedSlug: entry.slug,
      buildOptions: options,
      rules,
      schema,
    });
    const catalogEntry = buildCatalogEntry({
      metadata,
      path: entry.destinationPath,
      source: entry.originalPath,
      bytes: buffer.length,
      checksum: entry.sha256,
      buildOptions: options,
    });
    inputs.push(catalogEntry);
  }

  const changes = classifyChanges(previousState, inputs, {
    optionsFingerprint: fingerprint,
    verifyUnchangedChecksum: options.incremental.verifyUnchangedChecksum,
  });
  const mustRebuild = force || !previousState || changes.reprocessed > 0 ||
    changes.removed.length > 0 || changes.optionsChanged ||
    previousState.manifestFingerprint !== manifestFingerprint;

  const { catalog, index } = buildCatalogIndex(inputs, { options, generatedOn });
  catalog.indexPath = options.indexPath;
  catalog.statePath = options.statePath;
  catalog.buildOptionsPath = 'config/build-options.json';
  index.catalogPath = options.catalogPath;
  index.statePath = options.statePath;

  const state = makeBuildState({
    entries: catalog.entries,
    index,
    optionsFingerprint: fingerprint,
    generatedOn,
  });
  state.manifestFingerprint = manifestFingerprint;

  const catalogJson = prettyJson(catalog);
  const indexJson = prettyJson(index);
  const stateJson = prettyJson(state);
  const maxCatalogBytes = options.index.maxCatalogBytes;
  if (Buffer.byteLength(catalogJson, 'utf8') > maxCatalogBytes) {
    throw new BuildOptionsError('CATALOG_TOO_LARGE', 'Generated catalog exceeds index.maxCatalogBytes', {
      actual: Buffer.byteLength(catalogJson, 'utf8'),
      limit: maxCatalogBytes,
    });
  }

  const previousCatalog = previousState
    ? await loadExistingJson(join(root, options.catalogPath))
    : null;
  const catalogChanged = !previousCatalog ||
    previousCatalog.catalogChecksum !== catalog.catalogChecksum ||
    previousCatalog.indexPath !== catalog.indexPath ||
    previousCatalog.statePath !== catalog.statePath ||
    previousCatalog.buildOptionsPath !== catalog.buildOptionsPath;
  const indexChanged = catalogChanged || !await fileMatches(join(root, options.indexPath), indexJson);
  const stateChanged = !previousState ||
    previousState.catalogChecksum !== state.catalogChecksum ||
    previousState.optionsFingerprint !== state.optionsFingerprint ||
    previousState.manifestFingerprint !== state.manifestFingerprint;

  if (!dryRun && catalogChanged) await writeJsonArtifact(join(root, options.catalogPath), catalog);
  if (!dryRun && indexChanged) await writeJsonArtifact(join(root, options.indexPath), index);
  if (!dryRun && stateChanged) await writeJsonArtifact(statePath, state);

  return {
    ok: true,
    mode: mustRebuild ? (previousState ? 'incremental' : 'full') : 'incremental',
    dryRun,
    generatedOn,
    entryCount: catalog.entryCount,
    catalogChecksum: catalog.catalogChecksum,
    written: {
      catalog: !dryRun && catalogChanged,
      index: !dryRun && indexChanged,
      state: !dryRun && stateChanged,
    },
    changes: {
      mode: changes.mode,
      added: changes.added.map((e) => e.slug),
      changed: changes.changed.map((e) => e.slug),
      unchanged: changes.unchanged.map((e) => e.slug),
      removed: changes.removed,
      optionsChanged: changes.optionsChanged,
      reprocessed: changes.reprocessed,
      reused: changes.reused,
      total: changes.total,
    },
    catalog,
    index,
    state,
  };
}

async function loadExistingJson(filePath) {
  try {
    const raw = await readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function fileMatches(filePath, expectedJson) {
  try {
    const raw = await readFile(filePath, 'utf8');
    return raw === expectedJson;
  } catch {
    return false;
  }
}

export async function verifyCatalog({ root = ROOT, optionsPath } = {}) {
  const options = await loadBuildOptions(optionsPath ?? join(root, 'config', 'build-options.json'));
  const [catalog, index, state] = await Promise.all([
    loadExistingJson(join(root, options.catalogPath)),
    loadExistingJson(join(root, options.indexPath)),
    loadBuildState(join(root, options.statePath)),
  ]);
  const issues = [];
  if (!catalog || !index || !state) {
    issues.push({ code: 'MISSING_ARTIFACT', message: 'Run npm run build:index to generate catalog artifacts' });
    return { ok: false, issues };
  }
  if (catalog.catalogChecksum !== index.checksum || catalog.catalogChecksum !== state.catalogChecksum) {
    issues.push({ code: 'CATALOG_CHECKSUM_MISMATCH', message: 'Catalog, index, and state checksums disagree' });
  }
  for (const entry of catalog.entries ?? []) {
    const info = await fileDigest(join(root, entry.path));
    if (info.checksum !== entry.sha256 || info.bytes !== entry.bytes) {
      issues.push({ code: 'ARTICLE_DRIFT', path: entry.path, message: 'Article changed since indexing' });
    }
    const stateRecord = state.files?.[entry.path];
    if (!stateRecord || stateRecord.entryChecksum !== entry.entryChecksum) {
      issues.push({ code: 'STATE_DRIFT', path: entry.path, message: 'Catalog entry differs from build state' });
    }
  }
  return { ok: issues.length === 0, issues, entryCount: catalog.entryCount, checksum: catalog.catalogChecksum };
}
