import { ContentSchemaError, loadContentSchema, validateMetadata } from '../schema/content-schema.mjs';
import { assertSafeRelativePath, assertSlug, ROOT } from '../../../scripts/layout-core.mjs';
import { basename } from 'node:path';

export const FRONTMATTER_FIELDS = [
  'title',
  'category',
  'publish_date',
  'slug',
  'tags',
  'source_filename',
];

export class FrontmatterParseError extends ContentSchemaError {
  constructor(code, message, details = {}) {
    super(code, message, details);
    this.name = 'FrontmatterParseError';
  }
}

export function normalizeSlug(value) {
  if (typeof value !== 'string') {
    throw new FrontmatterParseError('INVALID_SLUG', 'Slug must be a string', { slug: value });
  }
  const normalized = value
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^\p{L}\p{N}-]+/gu, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!normalized) {
    throw new FrontmatterParseError('INVALID_SLUG', `Cannot normalize empty slug from: ${value}`, { slug: value });
  }
  return normalized;
}

