/**
 * Error types for catalog indexing and incremental builds.
 *
 * These extend the shared PipelineError model so CLI commands can render
 * structured diagnostics and return stable exit codes.
 */

import { ConfigError, EXIT_CODES, PipelineError } from '../core/errors/index.mjs';

export class CatalogError extends PipelineError {
  constructor(code, message, options = {}) {
    super(code, message, { exitCode: EXIT_CODES.VALIDATION, ...options });
  }
}

export class BuildOptionsError extends ConfigError {
  constructor(code, message, options = {}) {
    super(code, message, options);
  }
}

export class BuildStateError extends ConfigError {
  constructor(code, message, options = {}) {
    super(code, message, options);
  }
}
