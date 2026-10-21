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

export function parseArticle(raw, { schema, sourceFilename } = {}) {
  const activeSchema = schema ?? contentSchemaCache;
  if (!activeSchema) {
    throw new FrontmatterParseError('SCHEMA_NOT_LOADED', 'Call loadArticleSchema() or pass a schema to parseArticle');
  }
  let parts;
  try {
    parts = splitFrontmatter(raw, activeSchema.frontmatterDelimiter);
  } catch (err) {
    if (err instanceof FrontmatterParseError) throw err;
    throw new FrontmatterParseError('PARSE_FAILED', err.message);
  }
  const metadata = parseFrontmatterYaml(parts.yamlLines);
  const result = validateMetadata(metadata, activeSchema);
  if (!result.ok) {
    const first = result.issues[0];
    throw new FrontmatterParseError(
      first.code,
      `Invalid frontmatter ${first.field}: ${first.code}`,
      { issues: result.issues },
    );
  }
  assertSlug(metadata.slug, new RegExp(activeSchema.fields.slug.pattern));
  assertSafeRelativePath(metadata.source_filename, 'source_filename');
  if (sourceFilename && basename(sourceFilename) !== metadata.source_filename) {
    throw new FrontmatterParseError('FILENAME_MISMATCH', `source_filename does not match ${sourceFilename}`, {
      expected: basename(sourceFilename),
      actual: metadata.source_filename,
    });
  }
  return {
    metadata: {
      title: metadata.title,
      category: metadata.category,
      publish_date: metadata.publish_date,
      slug: metadata.slug,
      tags: [...metadata.tags],
      source_filename: metadata.source_filename,
    },
    body: parts.body,
  };
}

let contentSchemaCache = null;

export async function loadArticleSchema(schemaPath) {
  contentSchemaCache = await loadContentSchema(schemaPath);
  return contentSchemaCache;
}

export function deriveFrontmatterFromLegacy(sourceFilename, firstLine, publishDate) {
  const stem = sourceFilename.replace(/\.md$/, '').replace(/：/g, '-');
  const parts = stem.split('-');
  if (parts.length < 3) {
    throw new FrontmatterParseError('INVALID_FILENAME', `Cannot derive metadata from ${sourceFilename}`);
  }
  const [yearPart, category, ...rest] = parts;
  if (!/^\d{4}$/.test(yearPart)) {
    throw new FrontmatterParseError('INVALID_FILENAME', `Filename must start with a 4-digit year: ${sourceFilename}`);
  }
  const titleMatch = /^【网:\s*[^】]+】(.+?)【网:\s*[^】]+】\s*$/.exec(firstLine ?? '');
  const title = titleMatch?.[1] ?? rest.slice(0, -1).join('-');
  const slug = normalizeSlug(stem);
  const tags = [category, yearPart, '曼波专栏'];
  return {
    title,
    category,
    publish_date: publishDate,
    slug,
    tags,
    source_filename: sourceFilename,
  };
}

export function serializeFrontmatter(metadata, delimiter = '---') {
  const fields = {};
  for (const key of FRONTMATTER_FIELDS) {
    if (metadata[key] === undefined) {
      throw new FrontmatterParseError('MISSING_FIELD', `Cannot serialize frontmatter without ${key}`, { field: key });
    }
    fields[key] = metadata[key];
  }
  const quote = (value) => `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const lines = [delimiter];
  lines.push(`title: ${quote(fields.title)}`);
  lines.push(`category: ${quote(fields.category)}`);
  lines.push(`publish_date: ${quote(fields.publish_date)}`);
  lines.push(`slug: ${quote(fields.slug)}`);
  lines.push('tags:');
  for (const tag of fields.tags) lines.push(`  - ${quote(tag)}`);
  lines.push(`source_filename: ${quote(fields.source_filename)}`);
  lines.push(delimiter);
  return lines.join('\n');
}

export function withFrontmatter(raw, metadata, delimiter = '---') {
  return `${serializeFrontmatter(metadata, delimiter)}\n${raw.replace(/^\uFEFF/, '')}`;
}

export const DEFAULT_ARTICLES_DIR = 'content/articles';

export { ROOT };
