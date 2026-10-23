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

/** Validate a single filename component (used for source_filename and derived names). */
export function assertSafeFilename(value, field = 'filename') {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new FilenameError('EMPTY_FILENAME', `${field} must be a non-empty filename`, {
      field,
      value,
      hint: 'Provide a filename ending in .md.',
    });
  }
  if (containsControlChars(value)) {
    throw new FilenameError('UNSAFE_FILENAME', `${field} contains control characters or a null byte`, {
      field,
      value,
      hint: 'Strip control characters from the filename.',
    });
  }
  if (value.length > MAX_FILENAME_LENGTH) {
    throw new FilenameError('FILENAME_TOO_LONG', `${field} exceeds ${MAX_FILENAME_LENGTH} characters`, {
      field,
      value,
      limit: MAX_FILENAME_LENGTH,
      actual: value.length,
      hint: 'Shorten the filename to at most 255 characters.',
    });
  }
  if (/[/\\]/.test(value)) {
    throw new FilenameError('PATH_IN_FILENAME', `${field} must be a bare filename, not a path: ${value}`, {
      field,
      value,
      hint: 'Store directories in the path field; filename must contain no slashes.',
    });
  }
  if (/^[A-Za-z]:/.test(value) || value.startsWith('~') || value === '.' || value === '..') {
    throw new FilenameError('UNSAFE_FILENAME', `${field} is not a safe filename: ${value}`, {
      field,
      value,
      hint: 'Use a plain relative filename without drive letters or dot segments.',
    });
  }
  if (value.startsWith('.') || /[. ]+$/u.test(value)) {
    throw new FilenameError('UNSAFE_FILENAME', `${field} has a hidden prefix or trailing dot/space: ${value}`, {
      field,
      value,
      hint: 'Remove leading dots and trailing dots or spaces.',
    });
  }
  if (/[<>:"|?*]/.test(value)) {
    throw new FilenameError('UNSAFE_FILENAME_CHARACTER', `${field} contains illegal filename characters: ${value}`, {
      field,
      value,
      hint: 'Remove < > : " | ? and * from the filename.',
    });
  }
  if (isWindowsReservedName(value)) {
    throw new FilenameError('RESERVED_FILENAME', `${field} uses a reserved device name: ${value}`, {
      field,
      value,
      hint: 'Choose a filename whose stem is not a Windows reserved device name.',
    });
  }
  if (!/\.md$/i.test(value)) {
    throw new FilenameError('UNSUPPORTED_EXTENSION', `${field} must end with .md: ${value}`, {
      field,
      value,
      hint: 'Only Markdown (.md) article filenames are supported.',
    });
  }
  return value;
}

/** Resolve a candidate path and guarantee it stays inside baseDir. */
export function resolveWithinRoot(baseDir, candidate, field = 'path') {
  const safe = assertSafeRelativePath(candidate, field);
  const base = resolve(baseDir);
  const target = resolve(base, ...safe.split('/'));
  const rel = relative(base, target);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel) || rel.includes(`..${sep}`)) {
    throw new PathSafetyError('PATH_ESCAPES_ROOT', `${field} escapes the content root: ${candidate}`, {
      field,
      value: candidate,
      expected: base,
      actual: target,
      hint: 'Keep the resolved path inside the designated root directory.',
    });
  }
  return target;
}

/** Derive the directory portion of a normalized POSIX relative path. */
export function safeDirname(relativePath, field = 'path') {
  return dirname(assertSafeRelativePath(relativePath, field)).replace(/\\/g, posix.sep);
}
