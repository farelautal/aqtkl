import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from '../../../scripts/layout-core.mjs';

export const CONTENT_SCHEMA_PATH = 'config/content-schema.json';

export class ContentSchemaError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'ContentSchemaError';
    this.code = code;
    this.details = details;
  }
}

export async function loadContentSchema(schemaPath = join(ROOT, CONTENT_SCHEMA_PATH)) {
  let raw;
  try {
    raw = await readFile(schemaPath, 'utf8');
  } catch (err) {
    throw new ContentSchemaError('SCHEMA_READ_FAILED', `Cannot read ${CONTENT_SCHEMA_PATH}: ${err.message}`, {
      cause: err.code,
    });
  }
  let schema;
  try {
    schema = JSON.parse(raw);
  } catch (err) {
    throw new ContentSchemaError('INVALID_SCHEMA_JSON', `Invalid JSON in ${CONTENT_SCHEMA_PATH}: ${err.message}`);
  }
  validateSchemaDefinition(schema);
  return schema;
}

export function validateSchemaDefinition(schema) {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    throw new ContentSchemaError('INVALID_SCHEMA', 'Content schema must be a JSON object');
  }
  if (schema.schemaVersion !== 1) {
    throw new ContentSchemaError('UNSUPPORTED_SCHEMA', 'Content schema requires schemaVersion 1', {
      schemaVersion: schema?.schemaVersion,
    });
  }
  if (typeof schema.frontmatterDelimiter !== 'string' || schema.frontmatterDelimiter.length === 0) {
    throw new ContentSchemaError('INVALID_SCHEMA', 'Content schema requires a non-empty frontmatterDelimiter');
  }
  if (!schema.fields || typeof schema.fields !== 'object' || Array.isArray(schema.fields)) {
    throw new ContentSchemaError('INVALID_SCHEMA', 'Content schema requires a fields object');
  }
  for (const [name, rule] of Object.entries(schema.fields)) {
    if (!rule || typeof rule !== 'object' || !['string', 'array'].includes(rule.type)) {
      throw new ContentSchemaError('INVALID_SCHEMA', `Invalid rule for schema field ${name}`);
    }
    if (rule.pattern) {
      try {
        new RegExp(rule.pattern);
      } catch (err) {
        throw new ContentSchemaError('INVALID_SCHEMA', `Invalid pattern for ${name}: ${err.message}`);
      }
    }
    if (rule.type === 'array' && (!rule.items || typeof rule.items !== 'object')) {
      throw new ContentSchemaError('INVALID_SCHEMA', `Array field ${name} requires an items rule`);
    }
  }
  return schema;
}

export function isValidCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function validateScalar(value, rule, field, issues) {
  if (typeof value !== 'string') {
    issues.push({ code: 'INVALID_TYPE', field, expected: rule.type });
    return;
  }
  if (rule.minLength != null && value.length < rule.minLength) {
    issues.push({ code: 'TOO_SHORT', field, minLength: rule.minLength });
  }
  if (rule.maxLength != null && value.length > rule.maxLength) {
    issues.push({ code: 'TOO_LONG', field, maxLength: rule.maxLength });
  }
  if (rule.pattern && !new RegExp(rule.pattern).test(value)) {
    issues.push({ code: 'PATTERN_MISMATCH', field, pattern: rule.pattern });
  }
  if (rule.format === 'date' && !isValidCalendarDate(value)) {
    issues.push({ code: 'INVALID_DATE', field, value });
  }
}

export function validateMetadata(metadata, schema) {
  const issues = [];
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new ContentSchemaError('INVALID_METADATA', 'Frontmatter must deserialize to a mapping object');
  }
  const rules = schema.fields;
  const known = new Set(Object.keys(rules));
  for (const key of Object.keys(metadata)) {
    if (!known.has(key)) {
      issues.push({ code: 'UNKNOWN_FIELD', field: key });
    }
  }
  for (const [name, rule] of Object.entries(rules)) {
    const value = metadata[name];
    if (value === undefined || value === null || value === '') {
      if (rule.required) issues.push({ code: 'MISSING_FIELD', field: name });
      continue;
    }
    if (rule.type === 'string') {
      validateScalar(value, rule, name, issues);
      continue;
    }
    if (!Array.isArray(value)) {
      issues.push({ code: 'INVALID_TYPE', field: name, expected: 'array' });
      continue;
    }
    if (rule.minItems != null && value.length < rule.minItems) {
      issues.push({ code: 'TOO_FEW_ITEMS', field: name, minItems: rule.minItems });
    }
    if (rule.maxItems != null && value.length > rule.maxItems) {
      issues.push({ code: 'TOO_MANY_ITEMS', field: name, maxItems: rule.maxItems });
    }
    const seen = new Set();
    for (const [index, item] of value.entries()) {
      const label = `${name}[${index}]`;
      validateScalar(item, rule.items, label, issues);
      if (rule.items.unique && typeof item === 'string') {
        if (seen.has(item)) issues.push({ code: 'DUPLICATE_ITEM', field: label, value: item });
        seen.add(item);
      }
    }
  }
  return { ok: issues.length === 0, metadata, issues };
}
