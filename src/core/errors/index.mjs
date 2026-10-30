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

