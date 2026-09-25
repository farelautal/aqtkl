import { createHash } from 'node:crypto';
import { readFile, writeFile, stat, readdir } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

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

