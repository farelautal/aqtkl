# Migration Guide: Flat Markdown Layout → Structured Archive

This guide explains how the original flat repository layout (10 legacy `2026*曼波专栏.md` files at the repository root) was migrated into the verifiable, structured layout used today, and how to move forward or back safely.

## 1. Baseline (v0.1.0)

The original layout had all articles directly at the repository root:

```text
2026专家指南：娱乐中心-大厅welcome-曼波专栏.md
2026今日盘点：大发最高直属邀请码平台-曼波专栏.md
...
```

Problems with the flat layout:

- No stable machine-readable identifier; filenames contained full-width colons (`：`) and punctuation that are awkward in URLs and shell tooling.
- No integrity record: accidental edits or truncation could not be detected.
- No deterministic rollback path.
- No frontmatter, so no metadata validation, catalog generation, or compliance routing was possible.

## 2. Target Layout (v0.2.0+)

```text
.
├── config/
│   ├── layout.json                 # articlesDir, slugPattern, root docs
│   ├── migration-manifest.json     # original -> destination + SHA-256 baseline
│   ├── content-rules.json          # encoding / size / slug / filename guards
│   ├── content-schema.json         # required YAML frontmatter schema
│   ├── compliance-rules.json       # regulated-topic / CTA patterns
│   ├── sanitizer-rules.json        # HTML/Markdown sanitization allowlists
│   └── build-options.json          # deterministic catalog options
├── content/articles/<slug>.md      # 10 articles with stable slugs
├── scripts/                        # CLI entry points
├── src/                            # core, content, indexer, pipeline, utils
├── data/                           # generated reports and build state
└── test/, tests/                   # unit tests and fixtures
```

## 3. Slug Derivation Rules

Each original filename (without `.md`) is converted to a stable slug:

1. Replace the full-width Chinese colon `：` with `-`.
2. Remove other punctuation and whitespace.
3. Keep ASCII letters, digits, Chinese characters (`\u4e00-\u9fff`), and hyphens; lowercase ASCII letters.
4. Validate against `slugPattern` in `config/layout.json` and `config/content-rules.json`, and ensure uniqueness in the manifest.

Example:

```text
2026专家指南：娱乐中心-大厅welcome-曼波专栏.md
  -> 2026专家指南-娱乐中心-大厅welcome-曼波专栏
  -> content/articles/2026专家指南-娱乐中心-大厅welcome-曼波专栏.md
```

**Breaking change:** article paths are no longer at the repository root. Any external link, script, or bookmark pointing to `./2026*.md` must be updated to `content/articles/<slug>.md`.

## 4. Integrity Manifest

`config/migration-manifest.json` records `originalPath`, `destinationPath`, `slug`, `sha256`, `bytes`, `lineCount`, and `status` for every migrated article. `npm run verify` checks that each destination file still matches the recorded SHA-256, byte count, and line count, and that no unregistered `.md` files exist under `content/articles/`.

