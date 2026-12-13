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

## 5. Upgrade / Adoption Steps

For a checkout that already contains the new layout:

```bash
npm test
npm run verify
npm run validate
npm run build-index:verify
```

If you are applying the migration to a copy of the original flat layout:

1. Move each root `2026*曼波专栏.md` to `content/articles/<slug>.md` according to `config/migration-manifest.json`.
2. Confirm byte-for-byte integrity with `npm run verify` (SHA-256 must match the manifest, proving body content was not altered).
3. Run `npm run validate` to check encoding, size, path, and slug boundaries.
4. Optionally add frontmatter with `node scripts/add-frontmatter/index.mjs --dry-run` first, then without `--dry-run`; run `npm run validate -- --check` to enforce schema compliance.
5. Generate derived artifacts: `npm run build-index`, `npm run audit`, and `npm run audit:dry-run` for a preview.

## 6. Rolling Back to the Original Flat Layout

Rollback is non-destructive (it copies files back to the root; it does not delete `content/articles/` or modify configs):

```bash
npm run rollback:dry-run     # preview
npm run rollback             # restore the 10 original filenames at repo root
```

- If a root file already exists, rollback refuses to overwrite it with `DESTINATION_EXISTS`. Use `node scripts/rollback.mjs --force` only when you explicitly want to overwrite.
- Rollback verifies each article's SHA-256 against the manifest before copying, refusing to restore modified content.
- To return to the structured layout, move the restored root files back to their `destinationPath` entries and run `npm run verify`.

## 7. Breaking Changes Summary

| Area | Before | After | Action |
| --- | --- | --- | --- |
| Article location | `./<original-name>.md` | `content/articles/<slug>.md` | Update references to slugs |
| Filename punctuation | Full-width colon `：` | Hyphen `-` | Use manifest slug mapping |
| Integrity | None | SHA-256 manifest + `npm run verify` | Keep manifest in sync when intentionally editing |
| Metadata | None | YAML frontmatter schema (opt-in `--check`) | Run `add-frontmatter` before `--check` |
| Tooling | `verify` / `rollback` | `validate`, `build-index`, `audit`, `test`, `verify` | Use `npm run` scripts |
