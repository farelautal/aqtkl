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

export function splitFrontmatter(raw, delimiter = '---') {
  if (typeof raw !== 'string') {
    throw new FrontmatterParseError('INVALID_INPUT', 'Article content must be a string');
  }
  const text = raw.replace(/^\uFEFF/, '');
  const lineEnding = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== delimiter) {
    throw new FrontmatterParseError(
      'MISSING_FRONTMATTER',
      `Article must start with a "${delimiter}" frontmatter delimiter`,
    );
  }
  const closeIndex = lines.findIndex((line, index) => index > 0 && line.trim() === delimiter);
  if (closeIndex === -1) {
    throw new FrontmatterParseError('UNCLOSED_FRONTMATTER', `Missing closing "${delimiter}" delimiter`);
  }
  const yamlLines = lines.slice(1, closeIndex);
  const body = lines.slice(closeIndex + 1).join(lineEnding);
  return { yamlLines, body };
}

export function parseScalarToken(raw) {
  const token = raw.trim();
  if (token === '') return '';
  if (token.startsWith('"') || token.startsWith("'")) {
    const quote = token[0];
    if (token.length < 2 || !token.endsWith(quote)) {
      throw new FrontmatterParseError('INVALID_QUOTED_VALUE', `Unterminated ${quote} quoted value: ${token}`);
    }
    const inner = token.slice(1, -1);
    if (quote === '"') {
      try {
        return JSON.parse(`"${inner.replace(/"/g, '\\"')}"`);
      } catch {
        return inner;
      }
    }
    return inner.replace(/''/g, "'");
  }
  if (/^[+-]?\d+(?:\.\d+)?$/.test(token)) {
    throw new FrontmatterParseError('INVALID_SCALAR', `Expected a string value, got number: ${token}`);
  }
  if (['true', 'false', 'null', '~'].includes(token.toLowerCase())) {
    throw new FrontmatterParseError('INVALID_SCALAR', `Expected a string value, got keyword: ${token}`);
  }
  return token;
}

export function parseFrontmatterYaml(yamlLines) {
  const metadata = Object.create(null);
  let index = 0;
  while (index < yamlLines.length) {
    const line = yamlLines[index];
    if (line.trim() === '' || line.trim().startsWith('#')) {
      index += 1;
      continue;
    }
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/.exec(line);
    if (!match) {
      throw new FrontmatterParseError('INVALID_FRONTMATTER_LINE', `Malformed frontmatter line: ${line}`, {
        line: index + 2,
      });
    }
    const [, key, rawValue] = match;
    if (Object.prototype.hasOwnProperty.call(metadata, key)) {
      throw new FrontmatterParseError('DUPLICATE_FIELD', `Duplicate frontmatter field: ${key}`, { field: key });
    }
    if (rawValue.trim() === '[]') {
      metadata[key] = [];
    } else if (rawValue.trim() === '[') {
      const items = [];
      index += 1;
      while (index < yamlLines.length && yamlLines[index].trim() !== ']') {
        const itemLine = yamlLines[index].trim();
        const itemMatch = /^-\s*(.*)$/.exec(itemLine);
        if (!itemMatch) {
          throw new FrontmatterParseError('INVALID_TAG_LINE', `Malformed array item in ${key}: ${itemLine}`, {
            field: key,
            line: index + 2,
          });
        }
        items.push(parseScalarToken(itemMatch[1]));
        index += 1;
      }
      if (index >= yamlLines.length) {
        throw new FrontmatterParseError('UNCLOSED_TAG_LIST', `Missing closing "]" for ${key}`, { field: key });
      }
      metadata[key] = items;
      index += 1;
      continue;
    } else if (rawValue.trim().startsWith('[') && rawValue.trim().endsWith(']')) {
      const inner = rawValue.trim().slice(1, -1).trim();
      metadata[key] = inner === '' ? [] : inner.split(',').map((part) => parseScalarToken(part));
    } else {
      metadata[key] = parseScalarToken(rawValue);
    }
    index += 1;
  }
  return { ...metadata };
}

