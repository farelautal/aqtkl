/**
 * Deterministic normalization and canonical serialization for catalog data.
 *
 * All sorting uses Unicode codepoint order rather than locale-aware comparison
 * so that catalog checksums are reproducible across platforms and locales.
 */

import { CatalogError } from './errors.mjs';

export function codepointCompare(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function sortKeysDeep(value) {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort(codepointCompare)) {
      sorted[key] = sortKeysDeep(value[key]);
    }
    return sorted;
  }
  return value;
}
