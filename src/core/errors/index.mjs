/**
 * Typed error model and actionable diagnostics for the content processing pipeline.
 *
 * All pipeline failures share a common base so CLIs can render structured
 * diagnostics and exit with a deterministic non-zero status code.
 */

export const EXIT_CODES = Object.freeze({
  OK: 0,
  VALIDATION: 1,
  CONFIG: 2,
  IO: 3,
});

export class PipelineError extends Error {
  constructor(code, message, { details = {}, diagnostics = [], exitCode = EXIT_CODES.VALIDATION } = {}) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.details = details;
    this.exitCode = exitCode;
    this.diagnostics = diagnostics.length > 0
      ? diagnostics
      : [makeDiagnostic({ code, message, ...details })];
  }
}

export function makeDiagnostic({
  code = 'VALIDATION_ERROR',
  message,
  severity = 'error',
  field,
  path,
  value,
  expected,
  actual,
  hint,
  line,
  limit,
}) {
  const diagnostic = { code, severity, message };
  if (field !== undefined) diagnostic.field = field;
  if (path !== undefined) diagnostic.path = path;
  if (line !== undefined) diagnostic.line = line;
  if (value !== undefined) diagnostic.value = value;
  if (expected !== undefined) diagnostic.expected = expected;
  if (actual !== undefined) diagnostic.actual = actual;
  if (limit !== undefined) diagnostic.limit = limit;
  if (hint !== undefined) diagnostic.hint = hint;
  return diagnostic;
}

export class ValidationError extends PipelineError {
  constructor(code, message, options = {}) {
    super(code, message, options);
  }
}

/** Legacy alias retained for layout-core consumers. */
export class LayoutError extends ValidationError {
  constructor(code, message, details = {}) {
    super(code, message, { details });
  }
}

export class ConfigError extends ValidationError {
  constructor(code, message, options = {}) {
    super(code, message, { ...options, exitCode: EXIT_CODES.CONFIG });
  }
}

export class EncodingError extends ValidationError {
  constructor(code, message, options = {}) {
    super(code, message, options);
  }
}

export class PathSafetyError extends ValidationError {
  constructor(code, message, options = {}) {
    super(code, message, options);
  }
}

export class FilenameError extends PathSafetyError {
  constructor(code, message, options = {}) {
    super(code, message, options);
  }
}

export class DateValidationError extends ValidationError {
  constructor(code, message, options = {}) {
    super(code, message, options);
  }
}

export class SizeLimitError extends ValidationError {
  constructor(code, message, options = {}) {
    super(code, message, options);
  }
}

export class DuplicateSlugError extends ValidationError {
  constructor(code, message, options = {}) {
    super(code, message, options);
  }
}

export function isPipelineError(err) {
  return err instanceof PipelineError ||
    typeof err?.code === 'string' && Array.isArray(err?.diagnostics);
}

/** Render human-readable diagnostics with remediation hints for CLI consumers. */
export function formatDiagnostics(err) {
  const code = err?.code ?? 'UNEXPECTED_ERROR';
  const message = err?.message ?? String(err);
  const lines = [`${code}: ${message}`];
  const diagnostics = Array.isArray(err?.diagnostics) ? err.diagnostics : [];
  const shown = diagnostics.length > 1 ? diagnostics : [];
  for (const item of shown) {
    const location = [item.path, item.field, item.line != null ? `line ${item.line}` : null]
      .filter(Boolean)
      .join(' :: ');
    lines.push(`  - ${item.code}${location ? ` (${location})` : ''}: ${item.message}${item.hint ? ` | Hint: ${item.hint}` : ''}`);
  }
  if (err?.details?.issues && Array.isArray(err.details.issues)) {
    for (const issue of err.details.issues) {
      lines.push(`  - ${issue.code}: ${issue.field}${issue.hint ? ` | Hint: ${issue.hint}` : ''}`);
    }
  }
  return lines.join('\n');
}

/** Map legacy error instances into a PipelineError carrying diagnostics. */
export function toPipelineError(err, fallbackCode = 'PIPELINE_FAILED') {
  if (err instanceof PipelineError) return err;
  if (isPipelineError(err)) return err;
  const code = typeof err?.code === 'string' ? err.code : fallbackCode;
  return new PipelineError(code, err?.message ?? String(err), {
    details: err?.details ?? {},
    diagnostics: [makeDiagnostic({
      code,
      message: err?.message ?? String(err),
      hint: 'Fix the reported input or configuration and re-run the command.',
    })],
  });
}
