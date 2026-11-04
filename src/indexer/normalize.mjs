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

/** Compact canonical JSON used for checksums (key order independent). */
export function canonicalJson(value) {
  return JSON.stringify(sortKeysDeep(value));
}

/** Pretty, deterministic JSON used for written artifacts. */
export function prettyJson(value) {
  return `${JSON.stringify(sortKeysDeep(value), null, 2)}\n`;
}

export function normalizeText(value, {
  unicodeNormalization = 'NFKC',
  collapseWhitespace = true,
  stripControlChars = true,
} = {}) {
  if (typeof value !== 'string') {
    throw new CatalogError('INVALID_TEXT', 'Expected a string for normalization', {
      value,
      hint: 'Provide a UTF-8 string value from validated article metadata.',
    });
  }
  let result = unicodeNormalization ? value.normalize(unicodeNormalization) : value;
  if (stripControlChars) {
    result = result.replace(/[\u0000-\u001f\u007f]+/gu, ' ');
  }
  if (collapseWhitespace) {
    result = result.replace(/\s+/gu, ' ');
  }
  return result.trim();
}

export function normalizeTitle(title, options = {}) {
  const maxLength = options.maxLength ?? 200;
  const normalized = normalizeText(title, options);
  if (normalized.length === 0) {
    throw new CatalogError('EMPTY_TITLE', 'Normalized article title must not be empty', {
      value: title,
      hint: 'Set a non-empty title in article frontmatter or the legacy heading.',
    });
  }
  if (normalized.length > maxLength) {
    throw new CatalogError('TITLE_TOO_LONG', `Normalized title exceeds ${maxLength} characters`, {
      actual: normalized.length,
      limit: maxLength,
    });
  }
  return normalized;
}

export function normalizeTitleKey(title, options = {}) {
  return normalizeTitle(title, options).toLowerCase();
}

export function normalizeTags(tags, options = {}) {
  const maxItems = options.maxItems ?? 20;
  const maxLength = options.maxLength ?? 60;
  if (!Array.isArray(tags) || tags.length === 0) {
    throw new CatalogError('INVALID_TAGS', 'Article tags must be a non-empty array', {
      value: tags,
      hint: 'Provide at least one tag in article metadata.',
    });
  }
  if (tags.length > maxItems) {
    throw new CatalogError('TOO_MANY_TAGS', `Article has more than ${maxItems} tags`, {
      actual: tags.length,
      limit: maxItems,
    });
  }
  const seen = new Set();
  const normalized = [];
  for (const tag of tags) {
    const value = normalizeText(tag, options);
    if (value.length === 0) {
      throw new CatalogError('EMPTY_TAG', 'Normalized tag must not be empty', { value: tag });
    }
    if (value.length > maxLength) {
      throw new CatalogError('TAG_TOO_LONG', `Normalized tag exceeds ${maxLength} characters`, {
        value,
        actual: value.length,
        limit: maxLength,
      });
    }
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(value);
  }
  return options.sort === false ? normalized : normalized.sort(codepointCompare);
}

export function sortByCodepoint(items, keyFn = (item) => item) {
  return [...items].sort((a, b) => codepointCompare(keyFn(a), keyFn(b)));
}
