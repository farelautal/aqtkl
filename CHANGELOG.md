# Changelog

All notable changes to this repository are documented here. Dates follow the Asia/Shanghai local calendar. Versioning follows semantic versioning for a `0.x` pre-1.0 archive toolchain: minor releases may introduce breaking layout or schema changes, and migration notes are provided below.

## [0.8.0] - 2026-12-20

### Added
- Documentation suite in `docs/`: `architecture.md` (layering, data flows, design principles), `content-schema.md` (frontmatter syntax and validation layers), `error-codes.md` (exit codes, error-code catalog, troubleshooting), and `migration-guide.md` (flat-layout migration, adoption, and rollback).
- Typed `npm run` scripts in `package.json` for validation, frontmatter migration/checking, content audit, catalog build/verify, and rollback previews.
- README sections for installation, command reference, CLI options, exit codes, content schema, compliance-review workflow, incremental indexing, troubleshooting, and further reading.

### Changed
- Expanded `README.md` from a layout/rollback-only guide into the complete user manual for the archive toolchain.
- Finalized `CHANGELOG.md` with migration notes, breaking changes, and step-by-step upgrade instructions from the original flat Markdown layout.

## [0.7.0] - 2026-12-19

### Added
- Deterministic catalog generation and incremental indexing in `src/indexer/` (`load-options.mjs`, `normalize.mjs`, `catalog.mjs`, `build-state.mjs`, `errors.mjs`) with `config/build-options.json`.
- Build pipeline `src/pipeline/build-catalog/` (`extract-metadata.mjs`, `index.mjs`, `cli.mjs`) and CLI `scripts/build-index/index.mjs` supporting `--full`, `--force`, `--dry-run`, `--verify`, `--json`, `--root`, `--generated-on`.
- NFKC normalization for titles and tags, sorted deterministic output, checksum-based incremental rebuild, and `STATE_DRIFT` / `ARTICLE_DRIFT` detection.

## [0.6.0] - 2026-12-18

### Added
- YAML frontmatter schema (`config/content-schema.json`) and `src/content/schema/content-schema.mjs`, parser (`src/content/parser/frontmatter-parser.mjs`), and `scripts/add-frontmatter/index.mjs` (`--dry-run`, `--check`, write mode that refreshes manifest checksums).
- Required fields: `title`, `category`, `publish_date`, `slug`, `tags`, `source_filename`; `additionalFields: reject`.
- Legacy metadata derivation from filenames and `MM-DD(yyyy-mm-dd) HH:MM` date lines.

### Changed
- Manifest checksums are refreshed when frontmatter is written so `npm run verify` remains valid.

## [0.5.0] - 2026-12-17

### Added
- Compliance flagging (`src/content/compliance-flags/index.mjs`, `config/compliance-rules.json`) covering `regulated_gambling`, `download_cta`, `invitation_code_cta`, and `high_risk_claims`, with `flag_for_review` / `hold_for_review` policy and `data/review-queue.json`.
- Audit orchestration (`src/content/audit/index.mjs`, `scripts/audit-content.mjs`) combining sanitization, link integrity, and compliance review; `--dry-run`, `--no-write`, and `--json` options.
- Markdown sanitizer (`src/content/sanitizer/index.mjs`, `config/sanitizer-rules.json`) and link checker (`src/content/link-checker/index.mjs`) producing `data/link-report.json`; source articles are never rewritten by inspection.

## [0.4.0] - 2026-12-16

### Added
- Core validation pipeline (`src/core/validator/index.mjs`, `config/content-rules.json`, `scripts/validate-content.mjs`): strict UTF-8 decoding, null-byte and control-character guards, body/frontmatter size limits, calendar-date and slug checks, safe filename checks, and cross-article uniqueness.
- Path safety utilities (`src/utils/path-safety/index.mjs`) rejecting absolute paths, `..` traversal, control characters, unsafe extensions, and Windows reserved names.
- `--check` (require frontmatter), `--json`, `--root`, `--rules`, and `--encoding` options.

## [0.3.0] - 2026-12-15

### Added
- Unified error model (`src/core/errors/index.mjs`): `PipelineError` hierarchy, `EXIT_CODES` (`0` OK, `1` validation, `2` config, `3` IO), `makeDiagnostic`, `formatDiagnostics`, `toPipelineError`, and `LayoutError` legacy alias.
- Structured diagnostics with `code`, `severity`, `path`, `field`, `line`, `expected`, `actual`, `limit`, and `hint`.

## [0.2.0] - 2026-12-14

### Added
- Fixture-based tests in `tests/fixtures/articles/` and expanded `test/layout-core.test.mjs` covering path/slug guards, malformed manifests, integrity drift, and rollback behavior.

### Changed
- Hardened `scripts/layout-core.mjs` validation of config/manifest schema, path safety, slug uniqueness, orphan detection, and rollback destination checks.

## [0.1.0] - 2026-10-20

### Added
- Baseline layout configuration in `config/layout.json` defining `content/articles/`, stable slug rules, and root documentation paths.
- Migration manifest `config/migration-manifest.json` mapping all 10 legacy root Markdown articles to stable slugs with SHA-256, byte size, and line count checksums.
- Core layout library `scripts/layout-core.mjs` with schema/path/slug validation, integrity verification, and safe rollback planning.
- CLI tools `scripts/verify-layout.mjs` and `scripts/rollback.mjs` (supporting `--dry-run` and `--force`).
- Unit test suite `test/layout-core.test.mjs` covering baseline verification, path/slug guards, malformed manifests, integrity drift detection, and rollback behavior.
- `package.json` with `verify`, `test`, `rollback`, and `rollback:dry-run` scripts.
- `README.md` documenting layout, manifest fields, usage, and rollback steps; this `CHANGELOG.md`.

### Changed
- Moved all 10 root `2026*曼波专栏.md` articles into `content/articles/` using stable slugs, preserving file contents byte-for-byte.
