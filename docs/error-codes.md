# Error Code Reference

All pipeline failures use the typed error model in `src/core/errors/index.mjs`. Errors extend `PipelineError`, carry a stable `code`, optional `details`, and an array of structured `diagnostics` (each with `code`, `severity`, `message`, and optional `path`, `field`, `line`, `value`, `expected`, `actual`, `limit`, `hint`).

## Exit Codes

| Exit code | Constant | Meaning |
| --- | --- | --- |
| `0` | `EXIT_CODES.OK` | Command succeeded (or audit passed with no broken/unsafe links) |
| `1` | `EXIT_CODES.VALIDATION` | Input validation, integrity, schema, or audit failure |
| `2` | `EXIT_CODES.CONFIG` | Configuration file missing, unreadable, or invalid (`ConfigError`) |
| `3` | `EXIT_CODES.IO` | Filesystem I/O failure |

Diagnostic rendering is handled by `formatDiagnostics(err)` and `toPipelineError(err)`. Legacy `LayoutError` is retained as an alias of `ValidationError` for `scripts/layout-core.mjs` consumers.

