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

