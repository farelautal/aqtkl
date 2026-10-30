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
