/**
 * Build state persistence for checksum-based incremental catalog builds.
 *
 * State records the exact file digest of each indexed article and the
 * resulting catalog checksum, enabling fast change detection and
 * tamper-evident verification of skipped (unchanged) files.
 */

import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { readJson, ROOT, sha256 } from '../../scripts/layout-core.mjs';
import { BuildStateError } from './errors.mjs';

export const BUILD_STATE_SCHEMA_VERSION = 1;

export async function loadBuildState(filePath) {
  let raw;
  try {
    raw = await readJson(filePath);
  } catch (err) {
    if (err.code === 'IO_READ_FAILED') return null;
    throw new BuildStateError('INVALID_STATE_JSON', `Cannot parse build state: ${err.message}`, {
      path: filePath,
    });
  }
  return validateBuildState(raw, filePath);
}

export function validateBuildState(raw, label = 'build state') {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new BuildStateError('INVALID_STATE', `${label} must be a JSON object`);
  }
  if (raw.schemaVersion !== BUILD_STATE_SCHEMA_VERSION) {
    throw new BuildStateError('UNSUPPORTED_STATE_SCHEMA', `${label} requires schemaVersion ${BUILD_STATE_SCHEMA_VERSION}`, {
      actual: raw.schemaVersion,
    });
  }
  if (typeof raw.catalogChecksum !== 'string' || !/^[a-f0-9]{64}$/.test(raw.catalogChecksum)) {
    throw new BuildStateError('INVALID_STATE_CHECKSUM', `${label} requires a valid catalogChecksum`);
  }
  if (!raw.files || typeof raw.files !== 'object' || Array.isArray(raw.files)) {
    throw new BuildStateError('INVALID_STATE_FILES', `${label} requires a files mapping`);
  }
  for (const [filePath, record] of Object.entries(raw.files)) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      throw new BuildStateError('INVALID_STATE_FILE', `Invalid state record for ${filePath}`);
    }
    if (typeof record.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(record.sha256)) {
      throw new BuildStateError('INVALID_STATE_CHECKSUM', `Invalid checksum in state record for ${filePath}`);
    }
    if (!Number.isInteger(record.bytes) || record.bytes < 0) {
      throw new BuildStateError('INVALID_STATE_SIZE', `Invalid byte count in state record for ${filePath}`);
    }
    if (typeof record.entryChecksum !== 'string' || !/^[a-f0-9]{64}$/.test(record.entryChecksum)) {
      throw new BuildStateError('INVALID_STATE_CHECKSUM', `Invalid entryChecksum in state record for ${filePath}`);
    }
  }
  return raw;
}

export function makeBuildState({ entries, index, optionsFingerprint, generatedOn }) {
  const files = {};
  for (const entry of entries) {
    files[entry.path] = {
      sha256: entry.sha256,
      bytes: entry.bytes,
      entryChecksum: entry.entryChecksum,
      slug: entry.slug,
      source: entry.source,
    };
  }
  return {
    schemaVersion: BUILD_STATE_SCHEMA_VERSION,
    generatedOn,
    checksumAlgorithm: 'sha256',
    catalogChecksum: index.checksum,
    entryCount: entries.length,
    optionsFingerprint,
    files,
  };
}

export function classifyChanges(previousState, inputs, { optionsFingerprint, verifyUnchangedChecksum = true } = {}) {
  const previous = previousState?.files ?? {};
  const currentPaths = new Set(inputs.map((item) => item.path));
  const added = [];
  const changed = [];
  const unchanged = [];
  const removed = Object.keys(previous).filter((path) => !currentPaths.has(path)).sort();

  for (const item of inputs) {
    const old = previous[item.path];
    if (!old) {
      added.push(item);
    } else if (
      old.sha256 !== item.sha256 ||
      old.bytes !== item.bytes ||
      old.entryChecksum !== item.entryChecksum ||
      old.slug !== item.slug ||
      old.source !== item.source
    ) {
      changed.push(item);
    } else {
      unchanged.push(item);
    }
  }

  const optionsChanged = Boolean(
    previousState &&
    optionsFingerprint !== undefined &&
    previousState.optionsFingerprint !== optionsFingerprint
  );

  return {
    mode: previousState ? 'incremental' : 'full',
    added,
    changed,
    unchanged,
    removed,
    optionsChanged,
    reprocessed: added.length + changed.length,
    reused: unchanged.length,
    total: inputs.length,
    verifyUnchangedChecksum,
  };
}

export async function writeJsonArtifact(filePath, data) {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

export async function fileDigest(filePath) {
  const [info, buffer] = await Promise.all([stat(filePath), readFile(filePath)]);
  return { bytes: info.size, checksum: sha256(buffer) };
}

export function defaultStatePath(root = ROOT, relativePath = 'data/build-state.json') {
  return join(root, relativePath);
}
