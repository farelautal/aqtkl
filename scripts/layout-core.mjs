import { createHash } from 'node:crypto';
import { readFile, writeFile, stat, readdir } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { LayoutError } from '../src/core/errors/index.mjs';
import { assertSafeRelativePath as safePathCheck } from '../src/utils/path-safety/index.mjs';

export { LayoutError } from '../src/core/errors/index.mjs';

export const ROOT = resolve(import.meta.dirname, '..');

export class LayoutError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'LayoutError';
    this.code = code;
    this.details = details;
  }
}

export async function readJson(filePath) {
  let raw;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch (err) {
    throw new LayoutError('IO_READ_FAILED', `Cannot read ${relative(ROOT, filePath)}: ${err.message}`, {
      path: filePath,
      cause: err.code,
    });
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new LayoutError('INVALID_JSON', `Invalid JSON in ${relative(ROOT, filePath)}: ${err.message}`, {
      path: filePath,
    });
  }
}

export function assertSafeRelativePath(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new LayoutError('INVALID_PATH', `${field} must be a non-empty string`, { field, value });
  }
  const normalized = value.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized) || normalized.includes('\0')) {
    throw new LayoutError('UNSAFE_PATH', `${field} must be a relative path: ${value}`, { field, value });
  }
  const parts = normalized.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..')) {
    throw new LayoutError('UNSAFE_PATH', `${field} must not contain empty or traversal segments: ${value}`, {
      field,
      value,
    });
  }
  return normalized;
}

export function assertSlug(slug, pattern) {
  if (typeof slug !== 'string' || !pattern.test(slug)) {
    throw new LayoutError('INVALID_SLUG', `Invalid article slug: ${String(slug)}`, { slug });
  }
  return slug;
}

export function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

export async function loadConfig(root = ROOT) {
  const config = await readJson(join(root, 'config', 'layout.json'));
  if (config?.schemaVersion !== 1) {
    throw new LayoutError('UNSUPPORTED_SCHEMA', 'config/layout.json requires schemaVersion 1', {
      schemaVersion: config?.schemaVersion,
    });
  }
  assertSafeRelativePath(config.contentDir, 'config.contentDir');
  assertSafeRelativePath(config.articlesDir, 'config.articlesDir');
  assertSafeRelativePath(config.manifestPath, 'config.manifestPath');
  if (!Array.isArray(config.rootDocs)) {
    throw new LayoutError('INVALID_CONFIG', 'config.rootDocs must be an array');
  }
  let slugPattern;
  try {
    slugPattern = new RegExp(config.slugPattern);
  } catch (err) {
    throw new LayoutError('INVALID_CONFIG', `Invalid config.slugPattern: ${err.message}`);
  }
  return { ...config, slugRegExp: slugPattern };
}

export async function loadManifest(root = ROOT, config) {
  const resolvedConfig = config ?? (await loadConfig(root));
  const manifest = await readJson(join(root, resolvedConfig.manifestPath));
  if (manifest?.schemaVersion !== 1) {
    throw new LayoutError('UNSUPPORTED_SCHEMA', 'Migration manifest requires schemaVersion 1', {
      schemaVersion: manifest?.schemaVersion,
    });
  }
  if (!Array.isArray(manifest.entries) || manifest.entries.length === 0) {
    throw new LayoutError('EMPTY_MANIFEST', 'Migration manifest must contain at least one entry');
  }
  if (manifest.entryCount !== manifest.entries.length) {
    throw new LayoutError('COUNT_MISMATCH', 'manifest.entryCount does not match entries.length', {
      declared: manifest.entryCount,
      actual: manifest.entries.length,
    });
  }
  const seenSlugs = new Set();
  const seenOrigins = new Set();
  for (const [index, entry] of manifest.entries.entries()) {
    const label = `manifest.entries[${index}]`;
    assertSafeRelativePath(entry.originalPath, `${label}.originalPath`);
    assertSafeRelativePath(entry.destinationPath, `${label}.destinationPath`);
    assertSlug(entry.slug, resolvedConfig.slugRegExp);
    if (!/^[a-f0-9]{64}$/.test(entry.sha256 ?? '')) {
      throw new LayoutError('INVALID_CHECKSUM', `${label}.sha256 must be a 64-char hex digest`, {
        entry: label,
      });
    }
    if (!Number.isInteger(entry.bytes) || entry.bytes < 0) {
      throw new LayoutError('INVALID_SIZE', `${label}.bytes must be a non-negative integer`, { entry: label });
    }
    if (seenSlugs.has(entry.slug)) {
      throw new LayoutError('DUPLICATE_SLUG', `Duplicate slug in manifest: ${entry.slug}`, { slug: entry.slug });
    }
    if (seenOrigins.has(entry.originalPath)) {
      throw new LayoutError('DUPLICATE_PATH', `Duplicate originalPath in manifest: ${entry.originalPath}`, {
        originalPath: entry.originalPath,
      });
    }
    seenSlugs.add(entry.slug);
    seenOrigins.add(entry.originalPath);
    const expectedDest = `${resolvedConfig.articlesDir}/${entry.slug}${resolvedConfig.articleExtension}`;
    if (entry.destinationPath !== expectedDest) {
      throw new LayoutError('PATH_MISMATCH', `${label}.destinationPath must be ${expectedDest}`, {
        expected: expectedDest,
        actual: entry.destinationPath,
      });
    }
  }
  return manifest;
}

export async function fileExists(filePath) {
  try {
    const info = await stat(filePath);
    return info.isFile();
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw new LayoutError('IO_STAT_FAILED', `Cannot stat ${relative(ROOT, filePath)}: ${err.message}`, {
      path: filePath,
      cause: err.code,
    });
  }
}

export async function verifyLayout(root = ROOT) {
  const config = await loadConfig(root);
  const manifest = await loadManifest(root, config);
  const issues = [];
  const articlesDir = join(root, config.articlesDir);
  let actualFiles;
  try {
    actualFiles = (await readdir(articlesDir)).filter((name) => name.endsWith(config.articleExtension));
  } catch (err) {
    throw new LayoutError('MISSING_ARTICLES_DIR', `Cannot read ${config.articlesDir}: ${err.message}`, {
      cause: err.code,
    });
  }
  const expectedNames = new Set(manifest.entries.map((entry) => `${entry.slug}${config.articleExtension}`));
  for (const name of actualFiles) {
    if (!expectedNames.has(name)) {
      issues.push({ code: 'UNMANAGED_ARTICLE', path: `${config.articlesDir}/${name}` });
    }
  }
  const verified = [];
  for (const entry of manifest.entries) {
    const dest = join(root, entry.destinationPath);
    if (!(await fileExists(dest))) {
      issues.push({ code: 'MISSING_ARTICLE', path: entry.destinationPath, slug: entry.slug });
      continue;
    }
    const buffer = await readFile(dest);
    const digest = sha256(buffer);
    const lineCount = buffer.toString('utf8').split(/\r?\n/).length - (buffer.toString('utf8').endsWith('\n') ? 1 : 0);
    if (digest !== entry.sha256) {
      issues.push({ code: 'CHECKSUM_MISMATCH', path: entry.destinationPath, expected: entry.sha256, actual: digest });
    }
    if (buffer.length !== entry.bytes) {
      issues.push({ code: 'SIZE_MISMATCH', path: entry.destinationPath, expected: entry.bytes, actual: buffer.length });
    }
    if (lineCount !== entry.lineCount) {
      issues.push({ code: 'LINE_MISMATCH', path: entry.destinationPath, expected: entry.lineCount, actual: lineCount });
    }
    if (dirname(entry.originalPath) !== '.') {
      issues.push({ code: 'NON_ROOT_ORIGIN', path: entry.originalPath });
    }
    verified.push(entry.slug);
  }
  for (const doc of config.rootDocs) {
    assertSafeRelativePath(doc, 'config.rootDocs[]');
    if (!(await fileExists(join(root, doc)))) {
      issues.push({ code: 'MISSING_ROOT_DOC', path: doc });
    }
  }
  return { ok: issues.length === 0, issues, verified, entryCount: manifest.entries.length };
}

export async function rollback(root = ROOT, { dryRun = false, force = false } = {}) {
  const config = await loadConfig(root);
  const manifest = await loadManifest(root, config);
  const plan = [];
  for (const entry of manifest.entries) {
    const dest = join(root, entry.destinationPath);
    const origin = join(root, entry.originalPath);
    if (!(await fileExists(dest))) {
      throw new LayoutError('MISSING_ARTICLE', `Cannot restore ${entry.originalPath}: ${entry.destinationPath} is missing`, {
        destinationPath: entry.destinationPath,
      });
    }
    const buffer = await readFile(dest);
    const digest = sha256(buffer);
    if (digest !== entry.sha256) {
      throw new LayoutError('CHECKSUM_MISMATCH', `Refusing to restore modified article ${entry.destinationPath}`, {
        expected: entry.sha256,
        actual: digest,
      });
    }
    const originExists = await fileExists(origin);
    if (originExists && !force) {
      throw new LayoutError('DESTINATION_EXISTS', `Refusing to overwrite ${entry.originalPath} (use --force)`, {
        originalPath: entry.originalPath,
      });
    }
    plan.push({ from: entry.destinationPath, to: entry.originalPath, bytes: buffer.length, sha256: digest });
  }
  if (!dryRun) {
    for (const entry of manifest.entries) {
      const buffer = await readFile(join(root, entry.destinationPath));
      await writeFile(join(root, entry.originalPath), buffer);
    }
  }
  return { dryRun, restored: plan, count: plan.length };
}
