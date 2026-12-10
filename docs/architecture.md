# Architecture

This repository is a zero-dependency Node.js ESM project (>=20, developed on 22) that turns a flat set of legacy Markdown articles into a verifiable, schedulable content pipeline. Modules are pure where possible; CLIs are thin wrappers that parse arguments, render diagnostics, and set exit codes.

## Layered Overview

```text
                      CLI entry points (scripts/, src/pipeline/*/cli.mjs)
                                         |
        +--------------------+-----------+------------+------------------+
        |                    |                        |                  |
  scripts/layout-core   src/core/validator      src/content/*      src/indexer/*
  verify/rollback       encoding & bounds      schema/parser/      options/catalog/
                                               sanitizer/links/    normalize/state
                                               compliance/audit    build-catalog
        |                    |                        |                  |
        +--------------------+-----------+------------+------------------+
                                         |
                   src/core/errors (PipelineError, diagnostics, exit codes)
                   src/utils/path-safety (relative path & filename guards)
                                         |
                  config/*.json ( declarative rules & manifest )
```

## Directory Responsibilities

| Directory | Responsibility |
| --- | --- |
| `config/` | Declarative, versioned (`schemaVersion: 1`) configuration: `layout.json`, `migration-manifest.json`, `content-rules.json`, `content-schema.json`, `compliance-rules.json`, `sanitizer-rules.json`, `build-options.json` |
| `content/articles/` | Article corpus with stable slugs; each file must match its manifest checksum |
| `scripts/` | User-facing CLIs: `verify-layout.mjs`, `rollback.mjs`, `validate-content.mjs`, `audit-content.mjs`, `add-frontmatter/index.mjs`, `build-index/index.mjs`; plus `layout-core.mjs` (shared config/manifest/integrity/rollback library) |
| `src/core/errors/` | `PipelineError` hierarchy, `EXIT_CODES`, `makeDiagnostic`, `formatDiagnostics`, `toPipelineError` |
| `src/core/validator/` | Ordered validation pipeline: UTF-8 decode → control bytes → body limits → frontmatter limits → metadata/dates/slugs/filenames → cross-article uniqueness |
| `src/utils/path-safety/` | `assertSafeRelativePath`, `assertSafeFilename`, reserved-name and control-character guards; prevents absolute paths and `..` traversal |
| `src/content/schema/` | Loads `config/content-schema.json` and validates frontmatter metadata (`validateMetadata`) |
| `src/content/parser/` | Delimiter splitting, scalar/tag parsing, `deriveFrontmatterFromLegacy`, `serializeFrontmatter`, `parseArticle` |
| `src/content/sanitizer/` | In-memory Markdown sanitization: strips blocked HTML blocks/attributes, repairs links, deduplicates headings with numeric anchors; preserves fenced/inline code |
| `src/content/link-checker/` | Extracts headings and links; validates internal slug/file/anchor targets; collects outbound hosts and unsafe schemes |
| `src/content/compliance-flags/` | Scans sanitized bodies against `config/compliance-rules.json`; emits `data/review-queue.json` (`flag_for_review` policy) |
| `src/content/audit/` | Orchestrates sanitizer + link checker + compliance queue into one audit report |
| `src/indexer/` | `load-options.mjs` (strict `build-options.json`), `normalize.mjs` (NFKC title/tags), `catalog.mjs` (deterministic catalog), `build-state.mjs` (checksum-based incremental state), `errors.mjs` |
| `src/pipeline/build-catalog/` | `extract-metadata.mjs`, `index.mjs` (build & verify catalog), `cli.mjs` (argument parsing & report rendering) |
| `data/` | Generated artifacts: `link-report.json`, `review-queue.json`, and (when built) `catalog.json`, `build-index.json`, `build-state.json` |
| `test/`, `tests/fixtures/` | Core unit tests and sample articles for validation scenarios |

## Data Flows

### 1. Verify & Rollback (baseline integrity)

`verify-layout.mjs` → `verifyLayout(ROOT)` → load `layout.json` + `migration-manifest.json` → assert safe relative paths, slug pattern/uniqueness, entry count → for each entry compute SHA-256, bytes, line count and compare → assert no unregistered `.md` files and root docs exist.

`rollback.mjs` → `rollback(ROOT, { dryRun, force })` → verify manifest checksums → refuse if root destination exists unless `--force` → copy `content/articles/<slug>.md` back to `originalPath`. Non-destructive: never deletes articles or edits config.

### 2. Content Validation

`validate-content.mjs` → `loadContentRules` + `loadConfig` + `loadManifest` → `validateArticleBatch` on manifest entries → decode bytes strictly as UTF-8, check control characters and body/frontmatter limits, parse optional frontmatter (required with `--check`), validate metadata and uniqueness. `--json` emits structured diagnostics.

### 3. Frontmatter Migration

`add-frontmatter/index.mjs` → `loadContentSchema` → for each article, parse existing frontmatter or derive it from legacy filename + first-line title + `MM-DD(yyyy-mm-dd) HH:MM` date line → `validateMetadata` → `--dry-run`/`--check` report without writing; otherwise write frontmatter and refresh `sha256`/`bytes`/`lineCount` in `config/migration-manifest.json`.

### 4. Content Audit & Compliance Review

`audit-content.mjs` → `auditContent` → load sanitizer and compliance rules + manifest → for each article: `sanitizeMarkdown` (in memory only) → `extractHeadings` → `checkLinks` (known slugs/files/headings) → `buildReviewQueue` → write `data/link-report.json` and `data/review-queue.json` (unless `--dry-run`/`--no-write`). `ok` is true when there are zero broken internal links and zero unsafe links; compliance review items are warnings, not build failures.

### 5. Deterministic Catalog & Incremental Build

`build-index/index.mjs` → `parseBuildArgs` → `buildCatalog` → `loadBuildOptions` (strict `build-options.json`) → `extractMetadata` → `normalize` titles/tags (NFKC, whitespace/control cleanup, dedupe, sort) → deterministic ordering (`sortBy: slug`, `asc`) → compute `catalogChecksum` (sha256) → compare with `build-state.json` checksums → reprocess only added/changed/removed entries unless `--full`, `--force`, or `--dry-run` → write `data/catalog.json`, `data/build-index.json`, `data/build-state.json`. `--verify` checks artifact presence and checksums.

## Design Principles

- **Declarative rules**: thresholds, patterns, and allowlists live in `config/*.json` with `schemaVersion: 1`; changing policy does not require code edits.
- **Fail closed on paths**: `src/utils/path-safety` rejects absolute paths, `..` segments, reserved Windows device names, control chars, and non-`.md` extensions before any filesystem write.
- **Diagnostics over stack traces**: every error carries a stable code and actionable hint; CLIs exit with `EXIT_CODES` (`0` OK, `1` validation, `2` config, `3` IO).
- **Non-destructive inspection**: `audit-content` and `add-frontmatter --dry-run` never rewrite articles; rollback only copies.
- **Determinism**: SHA-256 checksums, sorted keys/collections, NFKC normalization, and fixed ordering make outputs reproducible across platforms.
