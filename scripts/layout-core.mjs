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
