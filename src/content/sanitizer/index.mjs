/**
 * Deterministic Markdown sanitizer.
 *
 * Removes unsafe HTML constructs, repairs malformed link syntax, and de-duplicates
 * Markdown headings by appending stable numeric anchors. Fenced code blocks and
 * inline code spans are preserved verbatim. Article source files are never
 * rewritten by inspection: sanitization operates on in-memory strings.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from '../../../scripts/layout-core.mjs';
import { PipelineError, makeDiagnostic } from '../../core/errors/index.mjs';

export const SANITIZER_RULES_PATH = 'config/sanitizer-rules.json';

const DEFAULT_RULES = Object.freeze({
  schemaVersion: 1,
  maxChars: 1_000_000,
  blockTags: [
    'script', 'style', 'iframe', 'object', 'embed', 'applet', 'svg', 'math',
    'form', 'template', 'noscript', 'frame', 'frameset', 'textarea', 'title',
  ],
  inlineAllowlist: ['a', 'br', 'b', 'i', 'em', 'strong', 'code', 'del', 's', 'sub', 'sup', 'span', 'p', 'blockquote'],
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  blockedSchemes: ['javascript', 'vbscript', 'data', 'file', 'blob'],
  headingAnchorMaxLength: 96,
});

export class SanitizerError extends PipelineError {
  constructor(code, message, options = {}) {
    super(code, message, options);
  }
}

export async function loadSanitizerRules(rulesPath = join(ROOT, SANITIZER_RULES_PATH)) {
  let parsed;
  try {
    parsed = JSON.parse(await readFile(rulesPath, 'utf8'));
  } catch (err) {
    throw new SanitizerError('SANITIZER_RULES_READ_FAILED', `Cannot load sanitizer rules: ${err.message}`, {
      details: { path: rulesPath },
    });
  }
  return validateSanitizerRules(parsed);
}

export function validateSanitizerRules(rules) {
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) {
    throw new SanitizerError('INVALID_SANITIZER_RULES', 'Sanitizer rules must be a JSON object');
  }
  if (rules.schemaVersion !== 1) {
    throw new SanitizerError('UNSUPPORTED_SANITIZER_SCHEMA', 'Sanitizer rules require schemaVersion 1', {
      details: { schemaVersion: rules.schemaVersion },
    });
  }
  const merged = { ...DEFAULT_RULES, ...rules };
  for (const key of ['blockTags', 'inlineAllowlist', 'allowedSchemes', 'blockedSchemes']) {
    if (!Array.isArray(merged[key]) || merged[key].some((item) => typeof item !== 'string')) {
      throw new SanitizerError('INVALID_SANITIZER_RULES', `Sanitizer rules.${key} must be a string array`);
    }
  }
  if (!Number.isInteger(merged.maxChars) || merged.maxChars < 1) {
    throw new SanitizerError('INVALID_SANITIZER_RULES', 'Sanitizer rules.maxChars must be a positive integer');
  }
  return merged;
}

