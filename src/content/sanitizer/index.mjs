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

function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Split text into alternating plain segments and fenced-code / inline-code spans. */
function splitCodeSegments(text) {
  const segments = [];
  const fence = /(^|\n)([ \t]*)(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)(?:\n[ \t]*\3[ \t]*(?=\n|$)|$)/g;
  let cursor = 0;
  let match;
  while ((match = fence.exec(text)) !== null) {
    const start = match.index + match[1].length;
    if (start > cursor) segments.push({ protected: false, text: text.slice(cursor, start) });
    segments.push({ protected: true, text: text.slice(start, fence.lastIndex - (fence.lastIndex < text.length ? match[1].length : 0)) });
    cursor = fence.lastIndex;
  }
  if (cursor < text.length) segments.push({ protected: false, text: text.slice(cursor) });

  const result = [];
  for (const segment of segments) {
    if (segment.protected) {
      result.push(segment);
      continue;
    }
    const inline = /(`+)([^`\n]*?)\1/g;
    let last = 0;
    let inlineMatch;
    while ((inlineMatch = inline.exec(segment.text)) !== null) {
      if (inlineMatch.index > last) {
        result.push({ protected: false, text: segment.text.slice(last, inlineMatch.index) });
      }
      result.push({ protected: true, text: inlineMatch[0] });
      last = inline.lastIndex;
    }
    if (last < segment.text.length) result.push({ protected: false, text: segment.text.slice(last) });
  }
  return result;
}

function stripBlockHtml(text, blockTags, diagnostics, lineOffset) {
  const tagList = blockTags.map(escapeRegExp).join('|');
  const pattern = new RegExp(
    `<\\s*(/?)\\s*(${tagList})(?=[\\s/>])([^>]*)>`, 'gi',
  );
  let depth = 0;
  return text.replace(pattern, (full, closing, tagName, attrs) => {
    const tag = tagName.toLowerCase();
    const line = lineOffset + countLines(text.slice(0, pattern.lastIndex));
    if (!closing) {
      if (/\/>\s*$/.test(attrs) || tag === 'br') return '';
      depth += 1;
      diagnostics.push(makeDiagnostic({
        code: 'UNSAFE_HTML_BLOCK',
        message: `Removed unsafe <${tag}> block element`,
        severity: 'warning',
        line,
        value: `<${tag}>`,
        hint: 'Replace executable or embedded HTML with plain Markdown.',
      }));
      return '';
    }
    depth = Math.max(0, depth - 1);
    return '';
  });
}

