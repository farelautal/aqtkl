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

## Core Validation (`src/core/validator`, `scripts/validate-content.mjs`)

| Code | Cause | Remediation |
| --- | --- | --- |
| `RULES_READ_FAILED` / `INVALID_RULES` | `config/content-rules.json` missing or malformed | Fix the rules file |
| `UNSUPPORTED_RULES_SCHEMA` | Rules `schemaVersion` is not `1` | Use schema version 1 |
| `INVALID_INPUT_TYPE` | Non-Buffer/Uint8Array input passed to `decodeUtf8` | Pass raw bytes |
| `UNSUPPORTED_ENCODING` | Encoding other than UTF-8 (or BOM with strict UTF-8) | Convert to UTF-8 |
| `INVALID_UTF8` | Invalid UTF-8 byte sequence | Re-encode without lossy bytes |
| `NULL_BYTE` | Null byte in article body | Remove binary/corrupt bytes |
| `CONTROL_CHARACTERS` | Control character ratio exceeds `maxControlCharRatio` (0.01) | Strip control characters |
| `EMPTY_BODY` / `BODY_TOO_LARGE` / `BODY_TOO_LONG` | Body bytes/chars outside configured limits | Add content or split/trim article |
| `TOO_MANY_LINES` / `LINE_TOO_LONG` | Exceeds `maxLines` (20000) or `maxLineLength` (10000) | Wrap or split lines |
| `FRONTMATTER_TOO_LARGE` / `TOO_MANY_FRONTMATTER_LINES` | Frontmatter exceeds 16384 bytes or 200 lines | Shorten frontmatter |
| `INVALID_DATE` / `DATE_TOO_EARLY` / `DATE_TOO_LATE` / `INVALID_DATE_FORMAT` | Invalid calendar date or outside `2000-01-01`..`2100-12-31` | Use a valid `YYYY-MM-DD` date |
| `INVALID_SLUG` / `EMPTY_SLUG` / `SLUG_TOO_LONG` / `DUPLICATE_SLUG` | Slug format, length (>200), or uniqueness failure | Use a unique lowercase slug matching `slugPattern` |
| `UNSAFE_FILENAME` / `UNSAFE_FILENAME_CHARACTER` / `EMPTY_FILENAME` / `FILENAME_TOO_LONG` / `UNSUPPORTED_EXTENSION` / `RESERVED_FILENAME` | Filename path separator, control char, length (>255), wrong extension, or Windows reserved name | Rename to a safe `.md` filename |
| `PATH_IN_FILENAME` / `PATH_ESCAPES_ROOT` / `INVALID_PATH` | Path segment misuse or traversal | Use relative paths inside the archive |
| `DUPLICATE_FIELD` / `DUPLICATE_SOURCE_FILENAME` | Duplicate YAML key or repeated `source_filename` | Deduplicate |
| `EMPTY_TITLE` / `EMPTY_TAG` / `DUPLICATE_TAG` / `INVALID_TAGS` | Empty title/tags or duplicate tag | Provide valid non-empty metadata |

## Frontmatter Schema & Parser (`src/content/schema`, `src/content/parser`, `add-frontmatter`)

| Code | Cause | Remediation |
| --- | --- | --- |
| `SCHEMA_READ_FAILED` / `INVALID_SCHEMA_JSON` / `INVALID_SCHEMA` | `config/content-schema.json` unreadable or invalid | Fix schema file |
| `UNSUPPORTED_SCHEMA` | Schema `schemaVersion` is not `1` | Upgrade to schema version 1 |
| `INVALID_METADATA` | Parsed frontmatter is not a mapping object | Fix YAML mapping |
| `MISSING_FIELD` / `UNKNOWN_FIELD` | Required field absent (`title`, `category`, `publish_date`, `slug`, `tags`, `source_filename`) or extra field present (`additionalFields: reject`) | Add required fields; remove unknown keys |
| `INVALID_TYPE` / `TOO_SHORT` / `TOO_LONG` | Field type or length bound violation | Match `config/content-schema.json` bounds |
| `PATTERN_MISMATCH` / `INVALID_DATE` | Value fails regex or calendar-date validation | Correct format |
| `TOO_FEW_ITEMS` / `TOO_MANY_ITEMS` / `DUPLICATE_ITEM` | `tags` must have 1..20 unique strings | Fix tag list |
| `MISSING_FRONTMATTER` / `UNCLOSED_FRONTMATTER` | Missing opening or closing `---` delimiter | Wrap frontmatter in `---` lines |
| `INVALID_FRONTMATTER_LINE` / `INVALID_SCALAR` / `INVALID_QUOTED_VALUE` | Malformed YAML-like key/value line or unterminated quote | Quote strings properly |
| `UNCLOSED_TAG_LIST` / `INVALID_TAG_LINE` | Malformed `[...]` tag list | Use `[tag1, tag2]` syntax |
| `FILENAME_MISMATCH` / `INVALID_FILENAME` / `INVALID_SLUG` | Derived metadata disagrees with file path | Update `slug` / `source_filename` |
| `MISSING_PUBLISH_DATE` | `add-frontmatter` cannot derive a date from legacy body | Add a `MM-DD(yyyy-mm-dd) HH:MM` line or manual frontmatter |
| `IO_READ_FAILED` / `SCHEMA_NOT_LOADED` | Article/schema read error | Check path and load schema first |

## Sanitizer, Link Checker & Compliance (`scripts/audit-content.mjs`)

| Code | Cause | Remediation |
| --- | --- | --- |
| `SANITIZER_RULES_READ_FAILED` / `INVALID_SANITIZER_RULES` / `UNSUPPORTED_SANITIZER_SCHEMA` | `config/sanitizer-rules.json` invalid | Fix rules file (`schemaVersion: 1`) |
| `INPUT_TOO_LARGE` | Input exceeds `maxChars` (1000000) | Split the article |
| `UNSAFE_HTML_BLOCK` / `UNSAFE_HTML_INLINE` / `UNSAFE_HTML_ATTRIBUTE` | Disallowed HTML tag or attribute (e.g. `onerror=`) | Remove unsafe HTML; see `blockTags` / `inlineAllowlist` |
| `UNSAFE_LINK_SCHEME` | Blocked scheme (`javascript:`, `vbscript:`, `data:`, `file:`, `blob:`) | Use `http`, `https`, `mailto`, or `tel` |
| `BROKEN_INTERNAL_LINK` / `BROKEN_ANCHOR` / `EMPTY_LINK` / `MALFORMED_LINK` | Internal link to unknown slug, file, or heading anchor | Fix link target or add the destination |
| `DUPLICATE_HEADING` | Repeated heading text (auto-anchored with numeric suffix) | Make headings unique or accept generated anchor |
| `COMPLIANCE_RULES_READ_FAILED` / `INVALID_COMPLIANCE_RULES` / `UNSUPPORTED_COMPLIANCE_SCHEMA` | `config/compliance-rules.json` invalid | Fix rules file; ensure unique rule ids and non-empty patterns |
| `COMPLIANCE_REVIEW_REQUIRED` | Warning diagnostic: article matched regulated-topic / CTA rules | Inspect `data/review-queue.json`; keep `pending_review` until approved |
| `ARTICLE_READ_FAILED` / `REPORT_WRITE_FAILED` | Cannot read article or write `data/*.json` | Check permissions and disk space |

## Catalog & Incremental Build (`scripts/build-index/index.mjs`)

| Code | Cause | Remediation |
| --- | --- | --- |
| `BUILD_OPTIONS_READ_FAILED` / `INVALID_BUILD_OPTIONS` / `UNSUPPORTED_BUILD_OPTIONS` | `config/build-options.json` unreadable or invalid | Fix options (`schemaVersion: 1`) |
| `UNSUPPORTED_CHECKSUM` | `checksumAlgorithm` other than `sha256` | Set `checksumAlgorithm: "sha256"` |
| `INVALID_SORT_FIELD` / `INVALID_SORT_DIRECTION` | Unsupported `sortBy` or `sortDirection` | Use allowed sort fields with `asc`/`desc` |
| `INVALID_NORMALIZATION` | Invalid Unicode normalization form | Use `NFKC`, `NFC`, `NFD`, or `NFKD` |
| `CATALOG_TOO_LARGE` | Generated catalog exceeds `index.maxCatalogBytes` (20 MB) | Increase limit or reduce indexed content |
| `INVALID_LEGACY_FILENAME` / `MISSING_METADATA` / `MISSING_PUBLISH_DATE` / `SLUG_MISMATCH` | Extracted metadata invalid or inconsistent with slug | Fix frontmatter or filename |
| `EMPTY_TITLE` / `TITLE_TOO_LONG` / `EMPTY_TAG` / `TAG_TOO_LONG` / `INVALID_TAGS` / `TOO_MANY_TAGS` | Normalized title/tag boundary violation | Shorten or fix title/tags |
| `DUPLICATE_PATH` / `DUPLICATE_SLUG` / `DUPLICATE_SOURCE` | Duplicate entries in catalog build | Deduplicate slugs and source filenames |
| `CHECKSUM_MISMATCH` / `INVALID_CHECKSUM` / `INVALID_SIZE` / `INVALID_TEXT` | Catalog/artifact checksum or size invalid | Rebuild with `--full --force` |
| `INVALID_STATE` / `INVALID_STATE_CHECKSUM` / `INVALID_STATE_FILE` / `INVALID_STATE_FILES` / `INVALID_STATE_JSON` / `INVALID_STATE_SIZE` / `UNSUPPORTED_STATE_SCHEMA` / `STATE_DRIFT` / `ARTICLE_DRIFT` | Incremental build state corrupt or article changed outside recorded checksum | Run `node scripts/build-index/index.mjs --full --force` |
| `MISSING_ARTIFACT` / `CATALOG_CHECKSUM_MISMATCH` | `--verify` found a missing or altered generated artifact | Regenerate the catalog and index |
| `NON_ROOT_ORIGIN` | Path origin is outside the repository root | Use a path inside `--root` |

## Troubleshooting Checklist

1. **Run with `--json`** (where supported) to inspect machine-readable diagnostics with `field`, `line`, `expected`, `actual`, and `hint`.
2. **`CHECKSUM_MISMATCH` after editing an article**: intentionally edited articles must have `sha256`, `bytes`, and `lineCount` updated in `config/migration-manifest.json`; otherwise restore the original bytes with `npm run rollback:dry-run` / `npm run rollback`.
3. **`STATE_DRIFT` or `ARTICLE_DRIFT` in catalog builds**: rerun `node scripts/build-index/index.mjs --full --force` to regenerate state from current article checksums.
4. **`DESTINATION_EXISTS` during rollback**: back up or remove the conflicting root file before rollback, or use `--force` deliberately.
5. **Compliance queue is non-empty**: this is expected for the archived legacy corpus; it is a review gate, not a build failure. See the compliance-review workflow in `README.md`.
