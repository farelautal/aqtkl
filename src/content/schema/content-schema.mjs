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
