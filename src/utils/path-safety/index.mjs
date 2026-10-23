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
