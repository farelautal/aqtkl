#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ContentSchemaError,
  loadContentSchema,
  validateMetadata,
} from '../../src/content/schema/content-schema.mjs';
import {
  FrontmatterParseError,
  deriveFrontmatterFromLegacy,
  loadArticleSchema,
  parseArticle,
  serializeFrontmatter,
} from '../../src/content/parser/frontmatter-parser.mjs';
import { ROOT, loadConfig, loadManifest, sha256 } from '../layout-core.mjs';

export class FrontmatterMigrationError extends ContentSchemaError {
  constructor(code, message, details = {}) {
    super(code, message, details);
    this.name = 'FrontmatterMigrationError';
  }
}

export function detectLineEnding(text) {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

export function extractPublishDate(body) {
  for (const line of body.split(/\r?\n/)) {
    const match = /^\d{2}-\d{2}(\d{4}-\d{2}-\d{2})\s+\d{2}:\d{2}\s*$/.exec(line.trim());
    if (match) return match[1];
  }
  return null;
}

export function countLines(text) {
  const normalized = text.replace(/\r\n/g, '\n');
  return normalized.split('\n').length - (normalized.endsWith('\n') ? 1 : 0);
}

