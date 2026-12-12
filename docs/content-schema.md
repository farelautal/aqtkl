# Content Schema Reference

Articles under `content/articles/` are described by YAML frontmatter delimited by `---` lines (`config/content-schema.json`, `schemaVersion: 1`). The parser is a deterministic, dependency-free subset of YAML implemented in `src/content/parser/frontmatter-parser.mjs`; validation lives in `src/content/schema/content-schema.mjs`.

## Required Frontmatter Fields

| Field | Type | Constraints |
| --- | --- | --- |
| `title` | string | 1..200 characters |
| `category` | string | 1..60 characters |
| `publish_date` | string | Valid calendar date matching `^\d{4}-\d{2}-\d{2}$` (validator range `2000-01-01`..`2100-12-31`) |
| `slug` | string | `^[a-z0-9\u4e00-\u9fff]+(?:-[a-z0-9\u4e00-\u9fff]+)*$`, max 200 characters, unique across articles |
| `tags` | array of string | 1..20 items; each 1..60 characters; unique values |
| `source_filename` | string | 1..255 characters, matching `^[^/\\]+\.md$` (no path separators) |

`additionalFields: "reject"` — any unknown field produces `UNKNOWN_FIELD`.

## Example

```markdown
---
title: "示例文章标题"
category: "专栏"
publish_date: "2026-10-20"
slug: "2026 Beispiel-示例"
tags: [示例, 归档]
source_filename: "2026示例：归档-曼波专栏.md"
---

# 正文标题

文章正文...
```

> Note: the slug above is illustrative only; actual slugs must match `slugPattern` (ASCII letters/digits, Chinese characters, and single hyphens only, lowercase).

## Syntax Rules

- The first non-BOM line must be exactly `---`; the closing delimiter is the next `---` line.
- `key: value` pairs; leading/trailing whitespace is trimmed.
- Quoted values use `"..."` (JSON-style escapes) or `'...'` (`''` for a literal apostrophe).
- Unquoted numeric scalars are rejected (`INVALID_SCALAR`) so all metadata stays string-typed.
- Tags may be written as `[tag1, tag2, tag3]` or one `- tag` bullet per line; duplicates are rejected (`DUPLICATE_ITEM`).
- Duplicate keys are rejected (`DUPLICATE_FIELD`).
- Fenced code blocks and inline code spans in the body are preserved verbatim by the sanitizer.

## Relating Frontmatter to File Paths

- File path must be `content/articles/<slug>.md`, where `<slug>` matches the `slug` field and `config/layout.json`'s `slugPattern`.
- `source_filename` records the original flat-layout filename (used for traceability and rollback) without any directory separators.
- `scripts/add-frontmatter/index.mjs` derives `slug`, `title`, `category`, `publish_date`, `tags`, and `source_filename` from legacy filenames and the `MM-DD(yyyy-mm-dd) HH:MM` date line in the body, then updates `config/migration-manifest.json` checksums when writing.

## Validation Layers

| Layer | Config | Enforces |
| --- | --- | --- |
| Core article rules | `config/content-rules.json` | UTF-8, null bytes, control-char ratio, body size (2,000,000 bytes / 1,000,000 chars / 20,000 lines / 10,000 chars per line), frontmatter size (16,384 bytes / 200 lines), dates, slug, filename safety |
| Frontmatter schema | `config/content-schema.json` | Required/optional fields, types, lengths, patterns, tag uniqueness, no unknown fields |
| Layout manifest | `config/layout.json`, `config/migration-manifest.json` | Path/slug consistency and SHA-256 / byte / line integrity |
| Build options | `config/build-options.json` | NFKC normalization, whitespace/control-char stripping, tag deduplication and sorting, deterministic catalog ordering |

## Commands

```bash
node scripts/add-frontmatter/index.mjs --dry-run   # preview derived metadata
node scripts/add-frontmatter/index.mjs             # write frontmatter + refresh manifest checksums
node scripts/add-frontmatter/index.mjs --check     # validate existing frontmatter without writing
node scripts/validate-content.mjs --check --json   # strict core validation with frontmatter required
```

See `docs/error-codes.md` for all validation codes and `docs/migration-guide.md` for the frontmatter adoption procedure.
