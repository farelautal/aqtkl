/**
 * Path and filename safety guards shared by the validation pipeline.
 *
 * Every guard rejects traversal, absolute paths, null bytes, control
 * characters, and Windows-specific reserved device names before any filesystem
 * lookup occurs.
 */

import { dirname, isAbsolute, posix, relative, resolve, sep } from 'node:path';
import { PathSafetyError, FilenameError } from '../../core/errors/index.mjs';

const WINDOWS_RESERVED_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`),
]);

export const MAX_FILENAME_LENGTH = 255;

export function containsControlChars(value) {
  return /[\u0000-\u001f\u007f]/u.test(value);
}

export function isWindowsReservedName(name) {
  const stem = name.split('.')[0].toUpperCase();
  return WINDOWS_RESERVED_NAMES.has(stem);
}

/** Normalize separators and detect hostile relative paths; returns POSIX-style path. */
export function assertSafeRelativePath(value, field = 'path') {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new PathSafetyError('INVALID_PATH', `${field} must be a non-empty string`, {
      field,
      value,
      hint: 'Provide a relative path with at least one segment.',
    });
  }
  if (containsControlChars(value)) {
    throw new PathSafetyError('UNSAFE_PATH', `${field} contains control characters or a null byte`, {
      field,
      value,
      hint: 'Remove control characters and null bytes from the path.',
    });
  }
  const normalized = value.replace(/\\/g, '/');
  if (
    normalized.startsWith('/') ||
    normalized.startsWith('//') ||
    /^[A-Za-z]:/.test(normalized) ||
    isAbsolute(value) ||
    isAbsolute(normalized)
  ) {
    throw new PathSafetyError('UNSAFE_PATH', `${field} must be a relative path: ${value}`, {
      field,
      value,
      hint: 'Use a repository-relative path such as content/articles/example.md.',
    });
  }
  const parts = normalized.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..')) {
    throw new PathSafetyError('UNSAFE_PATH', `${field} must not contain empty or traversal segments: ${value}`, {
      field,
      value,
      hint: 'Remove "..", "." and duplicate slashes from the path.',
    });
  }
  for (const part of parts) {
    if (isWindowsReservedName(part)) {
      throw new PathSafetyError('RESERVED_FILENAME', `${field} uses a reserved device name: ${part}`, {
        field,
        value,
        hint: 'Rename the segment so its stem is not CON, PRN, AUX, NUL, COM1-9 or LPT1-9.',
      });
    }
    if (/[<>:"|?*]/.test(part)) {
      throw new PathSafetyError('UNSAFE_PATH_CHARACTER', `${field} contains illegal characters in: ${part}`, {
        field,
        value,
        hint: 'Remove < > : " | ? and * from path segments.',
      });
    }
  }
  return normalized;
}
