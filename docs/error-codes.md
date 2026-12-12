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

## Layout & Migration (`scripts/layout-core.mjs`, `verify-layout`, `rollback`)

| Code | Cause | Remediation |
| --- | --- | --- |
| `INVALID_CONFIG` | `config/layout.json` fails schema validation | Restore `schemaVersion: 1` and required keys |
| `UNSUPPORTED_SCHEMA` | Config/manifest `schemaVersion` is not `1` | Upgrade config or use a compatible tool version |
| `INVALID_JSON` / `INVALID_PATH` | Malformed JSON or unsafe path in config/manifest | Fix JSON syntax; use safe relative paths without `..` |
| `UNSAFE_PATH` / `PATH_ESCAPES_ROOT` | Absolute path or `..` traversal | Restrict paths to inside the repository root |
| `EMPTY_MANIFEST` | Manifest has no entries | Restore the 10 baseline entries |
| `COUNT_MISMATCH` | `entryCount` differs from `entries.length` | Update `entryCount` |
| `DUPLICATE_PATH` / `DUPLICATE_SLUG` | Two entries share a destination path or slug | Assign unique slugs |
| `INVALID_CHECKSUM` / `INVALID_SIZE` / `INVALID_SLUG` | Manifest field fails format validation | Regenerate the manifest field from the file |
| `PATH_MISMATCH` / `SLUG_MISMATCH` | `destinationPath` or `slug` disagrees with layout rules | Align path with `content/articles/<slug>.md` |
| `MISSING_ARTICLE` / `MISSING_ARTICLES_DIR` | Article file or `content/articles/` directory not found | Restore file from rollback or manifest |
| `CHECKSUM_MISMATCH` / `SIZE_MISMATCH` / `LINE_MISMATCH` | On-disk SHA-256, bytes, or line count differs from manifest | Restore original content, or intentionally update the manifest |
| `UNMANAGED_ARTICLE` | Extra `.md` file under `content/articles/` not in manifest | Register the file in the manifest or remove it |
| `MISSING_ROOT_DOC` | `README.md` or `CHANGELOG.md` missing | Restore required root documentation |
| `DESTINATION_EXISTS` | Rollback target already exists at repo root | Remove/backup the root file, or pass `--force` explicitly |
| `IO_READ_FAILED` / `IO_STAT_FAILED` | File unreadable or stat failed | Check permissions and path existence |

