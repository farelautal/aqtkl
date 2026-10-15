# Changelog

All notable changes to this repository are documented here. Dates follow the Asia/Shanghai local calendar.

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
